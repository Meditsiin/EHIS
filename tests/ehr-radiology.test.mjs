import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { sample } from '../ehr/catalogue-data.js';
import { draftImagingOrder, draftImagingReport, imagingAppropriateness, imagingWarnings, radiationHistory, interfaceMessages, seededImagingOrders, bindRadiology, filterImaging, imagingControls, imagingOrdersPanel } from '../ehr/radiology.js';
import { isAcknowledged } from '../ehr/lab-results.js';
import { allows, builtInRoles, resolveAccess } from '../ehr/permissions.js';
import { navigationFor, workspacesFor } from '../ehr/navigation.js';
import { needsAccessReason, openImagingWork } from '../ehr/access-log.js';
import { clinicalWorkItems } from '../ehr/clinical-worklist.js';
import { patientRecords, demoNow, addDays, tallinnDate, tallinnTimeToISO } from '../ehr/model.js';
import { studiesOf, bookOf, freeTimes, patientOrders } from '../ehr/orders.js';
import { getStaffItems } from '../ehr/staff.js';
import { createRadiology } from '../server/ehr-radiology.mjs';

const maya = 'DEMO-2048', nora = 'DEMO-2062';
const later = '2026-12-04T12:00:00+02:00';
const minutesAgo = minutes => new Date(Date.parse(demoNow) - minutes * 60000).toISOString();

test('deferred imaging links the order without adding an empty final report to summary evidence', () => {
  const stub = { id: 'old', patientId: maya, sourceEventId: 'scan', status: 'Released', report: {}, deferred: true };
  const db = {
    exec() {}, prepare() {},
    patientRows: table => ({ all: () => table === 'imaging_reports' ? [{ data: JSON.stringify(stub) }] : [] }),
  };
  const record = { patient: { id: maya }, events: [{ id: 'scan' }], imaging: [] };
  const { imagingReports } = createRadiology({ db }).applyTo([record]);
  assert.equal(record.events[0].reportId, stub.id);
  assert.deepEqual(imagingReports, [stub]);
  assert.deepEqual(record.imaging, []);
});

test('chart imaging scopes reports, orders and filter choices while radiation safety stays patientwide', () => {
  const record = structuredClone(patientRecords[0]);
  record.imaging = [
    { id: 'ward', encounterId: 'current', title: 'WARD-REPORT', modality: 'Ultrasound', requester: 'WARD-REQUESTER', time: demoNow },
    { id: 'visit', encounterId: 'oncology', title: 'VISIT-REPORT', modality: 'CT', requester: 'VISIT-REQUESTER', time: demoNow, doseMsv: 8 },
    { id: 'legacy', title: 'LEGACY-REPORT', modality: 'Radiograph', requester: 'LEGACY-REQUESTER', time: demoNow, doseMsv: 0.1 },
    { id: 'unlinked', encounterId: null, title: 'UNLINKED-REPORT', modality: 'MRI', requester: 'UNLINKED-REQUESTER', time: demoNow },
  ];
  const state = { role: 'radiology', encounterId: 'oncology', imagingFilter: {}, staffUpdates: [], imagingOrders: [
    { id: 'ward-order', patientId: record.patient.id, encounterId: 'current', label: 'WARD-ORDER', modality: 'us', requester: 'WARD-ORDERER', createdAt: demoNow, scheduledAt: null, accession: 'WARD' },
    { id: 'visit-order', patientId: record.patient.id, encounterId: 'oncology', label: 'VISIT-ORDER', modality: 'ct', requester: 'VISIT-ORDERER', createdAt: demoNow, scheduledAt: null, accession: 'VISIT' },
  ] };
  const surface = { addEventListener() {} };
  bindRadiology({ state, root: surface, dialog: surface, record: () => record, records: () => [record], stamp: value => value });
  assert.deepEqual(filterImaging(record.imaging, 'oncology').map(row => row.id), ['visit']);
  assert.deepEqual(filterImaging(record.imaging, 'current').map(row => row.id), ['ward', 'legacy']);
  assert.equal(filterImaging(record.imaging).length, 4, 'Existing callers without a visit retain all reports');
  const controls = imagingControls(), orders = imagingOrdersPanel();
  assert.match(controls, /VISIT-REQUESTER/);
  assert.match(controls, /VISIT-ORDERER/);
  assert.doesNotMatch(controls, /WARD-|LEGACY-|UNLINKED-/);
  assert.match(orders, /VISIT-ORDER/);
  assert.doesNotMatch(orders, /WARD-ORDER/);
  assert.equal(radiationHistory(record).totalMsv, 8.1, 'Radiation safety includes the ward and outpatient examinations');
  state.imagingFilter = { modality: 'CT', requester: 'VISIT-REQUESTER' };
  assert.deepEqual(filterImaging(record.imaging, 'oncology').map(row => row.id), ['visit']);
  state.imagingFilter = {};
  state.encounterId = 'all';
  assert.match(imagingOrdersPanel(), /WARD-ORDER/);
});

test('study-aware imaging orders wait without a time, retain prerequisite answers, and are scheduled only by radiology', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jordan = await app.as('demo-indrek');
    let data = (await alex('/workspace')).data;
    assert.equal(data.records.find(item => item.patient.id === nora).restricted, true);
    assert.ok(!data.imagingOrders.some(item => item.patientId === nora));
    const mr = studiesOf(data.orderConfig).find(item => item.id === 'imaging-mr'), publicBook = bookOf(data);
    const withoutHiddenBookings = freeTimes(mr, '2026-12-04', { ...publicBook, busy: undefined });
    const available = freeTimes(mr, '2026-12-04', publicBook);
    assert.ok(withoutHiddenBookings.some(time => !available.includes(time)), 'Restricted patients still occupy their study times');
    assert.ok(data.studyBusy.every(item => Object.keys(item).sort().join(',') === (item.kind === 'imaging' ? 'at,id,kind,machineId,minutes,studyId' : 'at,id,kind,studyId')), 'Public availability contains capacity and duration without patient details or answers');
    const study = studiesOf(data.orderConfig).find(item => item.label === 'CT-guided biopsy');
    const body = { patientId: maya, encounterId: 'current', studyId: study.id, region: 'abdomen', contrast: false, priority: 'Routine', question: 'Review biopsy referral.', scheduledAt: null, fields: { 'Anticoagulant or antiplatelet medicine in use': false, 'Arrives on a bed or in a wheelchair': false } };
    assert.equal((await alex('/imaging-orders', 'POST', { ...body, fields: {} })).status, 400, 'Required study questions apply without a time');
    assert.equal((await alex('/imaging-orders', 'POST', { ...body, scheduledAt: undefined })).status, 400, 'Untimed requests use explicit null');
    assert.equal((await alex('/imaging-orders', 'POST', { ...body, modality: 'us' })).status, 400);
    for (const studyId of ['imaging-us-pleural', 'imaging-port-insertion', 'imaging-port-removal']) {
      const missing = await alex('/imaging-orders', 'POST', { ...body, studyId, fields: {} });
      assert.equal(missing.status, 400);
      assert.match(missing.data.error, /Anticoagulant or antiplatelet medicine in use/);
    }
    const first = await alex('/imaging-orders', 'POST', body), second = await alex('/imaging-orders', 'POST', body);
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    const orders = second.data.imagingOrders.filter(item => item.studyId === study.id);
    assert.equal(orders.length, 2);
    assert.deepEqual(orders[0].fields, body.fields, 'Required and optional No answers are retained');
    assert.equal(orders[0].scheduledAt, null);
    assert.equal(orders[0].label, study.label);
    const workId = `event:${maya}:imaging-${orders[0].id}`;
    assert.equal((await jordan('/staff', 'POST', { id: workId, patientId: maya, role: 'radiology', status: 'In progress' }, 'radiology')).status, 409, 'Untimed studies stay in the scheduling queue');
    const time = freeTimes(study, '2026-12-04', bookOf(second.data))[0];
    assert.equal((await alex(`/imaging-orders/${orders[0].id}/schedule`, 'POST', { expectedVersion: 1, scheduledAt: time })).status, 403);
    const raced = await Promise.all(orders.map(order => jordan(`/imaging-orders/${order.id}/schedule`, 'POST', { expectedVersion: 1, scheduledAt: time }, 'radiology')));
    assert.deepEqual(raced.map(item => item.status).sort(), [200, 409]);
    data = (await jordan('/workspace')).data;
    const scheduled = data.imagingOrders.find(item => item.studyId === study.id && item.scheduledAt), waiting = data.imagingOrders.find(item => item.studyId === study.id && !item.scheduledAt);
    assert.equal((await jordan(`/imaging-orders/${scheduled.id}/schedule`, 'POST', { expectedVersion: 1, scheduledAt: null }, 'radiology')).data.code, 'version_conflict');
    let response = await jordan(`/imaging-orders/${scheduled.id}/schedule`, 'POST', { expectedVersion: 2, scheduledAt: null }, 'radiology');
    assert.equal(response.status, 200);
    assert.equal(response.data.imagingOrders.find(item => item.id === scheduled.id).scheduledAt, null);
    assert.equal((await jordan(`/imaging-orders/${waiting.id}/schedule`, 'POST', { expectedVersion: 1, scheduledAt: time }, 'radiology')).status, 200, 'Returning to waiting frees the earlier slot');
    const currentWorkId = `event:${maya}:imaging-${waiting.id}`;
    assert.equal((await jordan('/staff', 'POST', { id: currentWorkId, patientId: maya, role: 'radiology', status: 'In progress' }, 'radiology')).status, 200);
    assert.equal((await jordan(`/imaging-orders/${waiting.id}/schedule`, 'POST', { expectedVersion: 2, scheduledAt: null }, 'radiology')).status, 409, 'Started examinations cannot move');
    assert.equal((await alex(`/imaging-orders/${scheduled.id}/cancel`, 'POST', { expectedVersion: 3, reason: 'Duplicate order' })).status, 200, 'A waiting examination can be cancelled');
    assert.equal((await jordan('/staff', 'POST', { id: currentWorkId, patientId: maya, role: 'radiology', status: 'Performed' }, 'radiology')).status, 200);
    response = await jordan(`/imaging-reports/${encodeURIComponent(currentWorkId)}/sign`, 'POST', { patientId: maya, expectedVersion: 0, report: { technique: 'Standard protocol.', findings: 'Procedure completed.', impression: 'See procedure report.' }, measurements: [], critical: false }, 'radiology');
    assert.equal(response.status, 200);
    assert.ok(!response.data.studyBusy.some(item => item.id === waiting.id), 'A completed examination releases capacity');
    const config = response.data.orderConfig;
    assert.equal((await jordan('/order-config/imaging', 'POST', { expectedVersion: config.versions.imaging, items: config.imaging.map(item => item.id === study.id ? { ...item, minutes: 45 } : item) }, 'radiology')).status, 200, 'Completed studies no longer lock the catalogue');
    const day45 = addDays(tallinnDate(demoNow), 45);
    const opening = await jordan('/study-slots', 'POST', { studyId: study.id, date: day45, from: '08:00', to: '10:00' }, 'radiology');
    assert.equal(opening.status, 200);
    const updatedStudy = studiesOf(opening.data.orderConfig).find(item => item.id === study.id);
    const future = freeTimes(updatedStudy, day45, bookOf(opening.data))[0];
    response = await alex('/imaging-orders', 'POST', { ...body, scheduledAt: future });
    assert.equal(response.status, 200, 'Day45 slots can be booked through the imaging API');
    assert.equal(response.data.imagingOrders.at(-1).scheduledAt, future);
    const history = (await alex(`/patients/${maya}/history`)).data.history;
    assert.ok(history.some(item => item.action === 'imaging.scheduled' && item.before.scheduledAt === null && item.after.scheduledAt === time));
  } finally { await app.close(); }
});

test('orders at another hospital keep their destination and safety checks without occupying local radiology', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), radiologist = await app.as('demo-indrek');
    const initial = (await doctor('/workspace')).data;
    const study = studiesOf(initial.orderConfig).find(item => item.id === 'imaging-ct');
    const available = freeTimes(study, '2026-12-04', bookOf(initial)), at = available[0];
    const body = { patientId: maya, encounterId: 'current', studyId: study.id, modality: 'ct', region: 'chest', contrast: false, priority: 'Routine', question: 'Evaluate persistent cough.', scheduledAt: at, destinationId: 'lakeside' };
    for (const destinationId of [null, 1, {}, 'unknown']) assert.equal((await doctor('/imaging-orders', 'POST', { ...body, destinationId })).status, 400, 'Only listed destination hospitals are accepted');
    assert.equal((await doctor('/imaging-orders', 'POST', { ...body, scheduledAt: '2026-12-03T10:00:00+02:00' })).status, 400, 'External appointments still obey the time horizon');
    assert.equal((await doctor('/imaging-orders', 'POST', { ...body, studyId: 'imaging-mr', modality: 'mr', fields: {} })).status, 400, 'External MRI still requires its safety questionnaire');

    let response = await doctor('/imaging-orders', 'POST', body);
    assert.equal(response.status, 200);
    const order = response.data.imagingOrders.at(-1), workId = `event:${maya}:imaging-${order.id}`;
    assert.deepEqual([order.destinationId, order.source, order.scheduledAt], ['lakeside', 'Internal', at]);
    const externalItem = patientOrders(maya, response.data).find(item => item.id === order.id);
    assert.deepEqual([externalItem.status, externalItem.open, externalItem.destinationId, externalItem.destination, externalItem.staffItemId], ['Ordered at another hospital', true, 'lakeside', 'Uku General Hospital', undefined], 'The patient order list distinguishes an open external order from the local workflow');
    assert.ok(patientOrders(maya, response.data).filter(item => item.open && item.encounterId === 'current').some(item => item.id === order.id), 'An external order remains in the open encounter filter');
    const message = interfaceMessages(order, null, response.data.records.find(record => record.patient.id === maya).patient)[0];
    assert.equal(message.system, 'Uku General Hospital · RIS');
    assert.match(message.text, /\|RIS-PACS\|lakeside\|/);
    assert.deepEqual(freeTimes(study, '2026-12-04', bookOf(response.data)), available, 'External orders do not occupy local slots');
    assert.ok(!response.data.studyBusy.some(item => item.id === order.id));
    assert.equal(response.data.records.find(record => record.patient.id === maya).events.find(event => event.imagingOrderId === order.id).destinationId, 'lakeside', 'The destination remains visible on the patient chart event');
    const worklist = (await radiologist('/workspace', 'GET', undefined, 'radiology')).data;
    assert.ok(!getStaffItems({ role: 'radiology', ...worklist }).some(item => item.imagingOrderId === order.id), 'Outgoing orders do not enter the local worklist');
    assert.ok(getStaffItems({ role: 'radiology', ...worklist }).some(item => item.imagingOrderId === seededImagingOrders[0].id), 'Inbound external orders still enter the local worklist');
    assert.equal((await radiologist(`/imaging-orders/${order.id}/schedule`, 'POST', { expectedVersion: 1, scheduledAt: null }, 'radiology')).status, 409);
    assert.equal((await radiologist(`/imaging-orders/${order.id}/add-study`, 'POST', { studyId: 'imaging-us', region: 'chest' }, 'radiology')).status, 409);
    assert.equal((await radiologist('/staff', 'POST', { id: workId, patientId: maya, role: 'radiology', status: 'In progress' }, 'radiology')).status, 404);
    assert.equal((await radiologist(`/imaging-reports/${encodeURIComponent(workId)}/sign`, 'POST', { patientId: maya, expectedVersion: 0, report: { technique: 'Standard protocol.', findings: 'Normal.', impression: 'Normal.' } }, 'radiology')).status, 404);

    response = await doctor(`/imaging-orders/${order.id}/priority`, 'POST', { expectedVersion: 1, priority: 'Urgent' });
    assert.equal(response.status, 200);
    assert.equal(response.data.imagingOrders.find(item => item.id === order.id).priority, 'Urgent');
    assert.equal((await doctor(`/imaging-orders/${order.id}/cancel`, 'POST', { expectedVersion: 1, reason: 'Duplicate order' })).status, 409, 'External orders retain version checks');
    response = await doctor(`/imaging-orders/${order.id}/cancel`, 'POST', { expectedVersion: 2, reason: 'Duplicate order' });
    assert.equal(response.status, 200);
    assert.equal(response.data.imagingOrders.find(item => item.id === order.id).status, 'cancelled');
    const cancelled = response.data.imagingOrders.find(item => item.id === order.id);
    assert.deepEqual(patientOrders(maya, response.data).filter(item => item.id === order.id).map(item => [item.status, item.open]), [['Cancelled', false]], 'Cancelled external orders leave the open list');
    assert.match(interfaceMessages(cancelled, null, response.data.records.find(record => record.patient.id === maya).patient)[0].text, /ORC\|CA\|/);
    assert.equal((await doctor(`/imaging-orders/${order.id}/cancel`, 'POST', { expectedVersion: 3, reason: 'Duplicate order' })).status, 409);

    response = await doctor('/imaging-orders', 'POST', { ...body, scheduledAt: '2026-12-05T18:17:00+02:00' });
    assert.equal(response.status, 200, 'A known external appointment does not need a local opening');
    assert.equal(response.data.imagingOrders.at(-1).scheduledAt, '2026-12-05T16:17:00.000Z');
    response = await doctor('/imaging-orders', 'POST', { ...body, scheduledAt: null });
    assert.equal(response.status, 200, 'External orders may wait for the other hospital to assign a time');
    assert.equal(response.data.imagingOrders.at(-1).scheduledAt, null);
    assert.equal((await doctor('/profile', 'PUT', { hospitalId: 'lakeside', avatar: null })).status, 200);
    response = await doctor('/imaging-orders', 'POST', { ...body, destinationId: 'central', scheduledAt: null });
    assert.equal(response.status, 200, 'A hospital from the shared hospital list can be an external destination');
    const central = response.data.imagingOrders.at(-1);
    assert.equal(central.destinationId, 'central');
    assert.equal(patientOrders(maya, response.data).find(item => item.id === central.id).destination, 'Taara Regional Hospital');
    assert.equal(interfaceMessages(central, null, response.data.records.find(record => record.patient.id === maya).patient)[0].system, 'Taara Regional Hospital · RIS');
    response = await doctor('/imaging-orders', 'POST', { ...body, destinationId: '' });
    assert.equal(response.status, 200, 'An empty destination retains local ordering');
    assert.equal(response.data.imagingOrders.at(-1).destinationId, undefined);
    assert.ok(!freeTimes(study, '2026-12-04', bookOf(response.data)).includes(at), 'Local orders still occupy local slots');
  } finally { await app.close(); }
});

test('scanner selection shares capacity across MRI protocols, validates preferences and preserves booked durations', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), rad = await app.as('demo-indrek'), nurse = await app.as('demo-jaana');
    let data = (await rad('/workspace', 'GET', undefined, 'radiology')).data;
    let response = await rad('/order-config/imaging', 'POST', { expectedVersion: data.orderConfig.versions.imaging, items: [...data.orderConfig.imaging,
      { label: 'MRI head protocol', modality: 'MRI', minutes: 30 }, { label: 'Whole-body MRI protocol', modality: 'MRI', minutes: 90 },
    ] }, 'radiology');
    assert.equal(response.status, 200);
    data = response.data;
    const head = data.orderConfig.imaging.find(item => item.label === 'MRI head protocol'), whole = data.orderConfig.imaging.find(item => item.label === 'Whole-body MRI protocol');
    const day = addDays(tallinnDate(demoNow), 50), at = clock => tallinnTimeToISO(`${day}T${clock}`);
    const answers = { 'Pacemaker or ICD': false, 'Other implants': false, 'Metal fragments': false, Claustrophobia: false };
    const body = (study, machineId, clock) => ({ patientId: maya, encounterId: 'current', studyId: study.id, modality: 'mr', region: 'head', contrast: false, priority: 'Routine', question: 'Scanner-specific MRI protocol.', fields: answers, machineId, scheduledAt: clock ? at(clock) : null });
    for (const machineId of ['machine-mr-15', 'machine-mr-3']) {
      response = await rad('/study-slots', 'POST', { studyId: head.id, machineId, date: day, from: '10:00', to: '15:00' }, 'radiology');
      assert.equal(response.status, 200);
    }
    assert.equal((await nurse('/imaging-orders', 'POST', body(head, 'machine-mr-15', '10:00'))).status, 403);
    assert.equal((await doctor('/imaging-orders', 'POST', body(head, 'machine-ct', '10:00'))).status, 400, 'A scanner must match the study modality');
    assert.equal((await doctor('/imaging-orders', 'POST', { ...body(head, 'machine-mr-15', '10:00'), fields: {} })).status, 400, 'Named MRI protocols inherit the safety questionnaire');
    response = await doctor('/imaging-orders', 'POST', body(whole, 'machine-mr-15', '10:00'));
    assert.equal(response.status, 200);
    const long = response.data.imagingOrders.at(-1);
    assert.deepEqual([long.machineId, long.fieldStrength, long.minutes], ['machine-mr-15', '1.5 T', 90]);
    assert.equal((await doctor('/imaging-orders', 'POST', body(head, 'machine-mr-15', '10:30'))).status, 409, 'Different protocols cannot overlap on one scanner');
    response = await doctor('/imaging-orders', 'POST', { ...body(head, undefined, '10:00') });
    assert.equal(response.status, 200);
    assert.equal(response.data.imagingOrders.at(-1).machineId, 'machine-mr-3', 'Older clients without a machine choice receive a genuinely free scanner');
    response = await doctor('/imaging-orders', 'POST', body(head, 'machine-mr-3', '10:30'));
    assert.equal(response.status, 200, 'A separate scanner remains available');
    response = await doctor('/imaging-orders', 'POST', body(head, 'machine-mr-15', '11:30'));
    assert.equal(response.status, 200, 'The next study can start exactly when the long study ends');
    const short = response.data.imagingOrders.at(-1);
    response = await rad(`/imaging-orders/${short.id}/schedule`, 'POST', { expectedVersion: short.version, scheduledAt: short.scheduledAt, machineId: 'machine-mr-3' }, 'radiology');
    assert.equal(response.status, 200, 'Changing the machine at the same time is a real reschedule');
    assert.equal(response.data.imagingOrders.find(item => item.id === short.id).machineId, 'machine-mr-3');
    const raced = await Promise.all([0, 1].map(() => doctor('/imaging-orders', 'POST', body(head, 'machine-mr-3', '12:30'))));
    assert.deepEqual(raced.map(item => item.status).sort(), [200, 409], 'A specific scanner is protected against concurrent booking');
    response = await doctor('/imaging-orders', 'POST', body(head, 'machine-mr-3', null));
    assert.equal(response.status, 200);
    assert.equal(response.data.imagingOrders.at(-1).machineId, 'machine-mr-3', 'Untimed requests retain a preferred scanner');
    assert.equal((await doctor('/imaging-orders', 'POST', { ...body(head, 'machine-mr-3', '14:00'), destinationId: 'lakeside' })).status, 400, 'External referrals cannot reserve local machines');
    assert.equal((await doctor('/imaging-orders', 'POST', { ...body(head, [], '14:00') })).status, 400);
    response = await rad(`/imaging-orders/${long.id}/add-study`, 'POST', { studyId: head.id, region: 'head' }, 'radiology');
    assert.equal(response.status, 200);
    const linked = response.data.imagingOrders.at(-1);
    assert.deepEqual([linked.machineId, linked.minutes, linked.fields['Pacemaker or ICD']], [long.machineId, 30, false], 'Linked MRI studies retain scanner preference and already recorded screening');
    response = await doctor('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', studyId: 'imaging-us', modality: 'us', region: 'abdomen', contrast: false, priority: 'Routine', question: 'Ultrasound without MRI screening.', scheduledAt: null });
    assert.equal(response.status, 200);
    const withoutScreening = response.data.imagingOrders.at(-1);
    response = await rad(`/imaging-orders/${withoutScreening.id}/add-study`, 'POST', { studyId: head.id, region: 'head' }, 'radiology');
    assert.equal(response.status, 400, 'Adding an MRI examination cannot bypass required screening');
    assert.match(response.data.error, /screening/);
    response = await doctor('/workspace');
    const config = response.data.orderConfig;
    assert.equal((await nurse('/order-config/machines', 'POST', { expectedVersion: config.versions.machines, items: config.machines })).status, 403, 'Unpermitted staff cannot configure scanners');
    assert.equal((await rad('/order-config/machines', 'POST', { expectedVersion: config.versions.machines, items: config.machines.map(item => item.id === long.machineId ? { ...item, fieldStrength: '3 T' } : item) }, 'radiology')).status, 409, 'A booked scanner cannot silently change field strength');
    assert.equal((await rad('/order-config/machines', 'POST', { expectedVersion: config.versions.machines, items: config.machines.filter(item => item.id !== long.machineId) }, 'radiology')).status, 409, 'A machine with open orders cannot be removed');
    data = (await doctor('/workspace')).data;
    assert.ok(data.studyBusy.some(item => item.id === long.id && item.machineId === long.machineId && item.minutes === 90));
    const opening = data.studySlots.find(slot => slot.machineId === long.machineId && slot.date === day && slot.status === 'Open');
    response = await rad(`/study-slots/${opening.id}/close`, 'POST', {}, 'radiology');
    assert.equal(response.status, 200);
    assert.equal(response.data.imagingOrders.find(item => item.id === long.id).scheduledAt, long.scheduledAt, 'Closing a machine keeps its existing bookings');
    const study = studiesOf(response.data.orderConfig).find(item => item.id === head.id);
    assert.deepEqual(freeTimes(study, day, bookOf(response.data), null, long.machineId), []);
  } finally { await app.close(); }
});

test('imaging order checks, safety warnings and report validation are shared rules', () => {
  const [mayaRecord, leoRecord, noraRecord] = patientRecords;
  const base = { encounterId: 'current', modality: 'ct', region: 'abdomen', contrast: true, priority: 'Urgent', question: 'Abdominal pain?', scheduledAt: later };
  const order = draftImagingOrder(base, mayaRecord);
  assert.deepEqual([order.label, order.procedureCode, order.doseMsv], ['CT · Abdomen · With contrast', 'CT-ABDOMEN-C', 7]);
  assert.throws(() => draftImagingOrder({ ...base, modality: 'xr' }, mayaRecord), /CT and MRI only/);
  assert.throws(() => draftImagingOrder({ ...base, scheduledAt: '2026-12-03T10:00:00+02:00' }, mayaRecord), /planned time/);
  const day90Afternoon = `${addDays(tallinnDate(demoNow), 90)}T15:00:00Z`;
  assert.equal(draftImagingOrder({ ...base, scheduledAt: day90Afternoon }, mayaRecord).scheduledAt, new Date(day90Afternoon).toISOString(), 'The whole final calendar day remains bookable');
  assert.throws(() => draftImagingOrder({ ...base, scheduledAt: `${addDays(tallinnDate(demoNow), 91)}T08:00:00Z` }, mayaRecord), /planned time/, 'The following calendar day is outside the horizon');
  assert.throws(() => draftImagingOrder({ ...base, region: 'elbow' }, mayaRecord), /body region/);
  assert.throws(() => draftImagingOrder({ ...base, priority: 'Soon' }, mayaRecord), /priority/);
  // Nora (42, female) needs a pregnancy status before ionising imaging, not before ultrasound.
  assert.throws(() => draftImagingOrder(base, noraRecord), /pregnancy status/);
  assert.equal(draftImagingOrder({ ...base, pregnancy: 'Not pregnant' }, noraRecord).pregnancy, 'Not pregnant');
  assert.equal(draftImagingOrder({ ...base, modality: 'us', contrast: false }, noraRecord).pregnancy, undefined);
  // A recorded contrast allergy blocks contrast without an override reason.
  const allergic = { ...mayaRecord, patient: { ...mayaRecord.patient, allergies: ['Iodinated contrast · urticaria'] } };
  assert.throws(() => draftImagingOrder(base, allergic), /override reason/);
  assert.deepEqual(draftImagingOrder({ ...base, allergyOverride: 'Premedicated, benefit outweighs risk' }, allergic).allergyOverride, { allergy: 'Iodinated contrast · urticaria', reason: 'Premedicated, benefit outweighs risk' });
  assert.equal(draftImagingOrder({ ...base, contrast: false }, allergic).allergyOverride, undefined, 'No contrast, no allergy check');

  // Warnings: eGFR and NSAIDs for contrast, implants for MRI, pregnancy, and the radiation history.
  const warnings = (input, record) => imagingWarnings(input, record).map(item => [item.level, item.text, item.params]);
  const mayaCt = warnings(order, { ...allergic, medications: [{ name: 'Ibuprofen', status: 'Active' }, { name: 'Metformin', status: 'Stopped' }] });
  assert.equal(mayaCt[0][0], 'stop');
  assert.ok(mayaCt.some(([, text, params]) => text.startsWith('Active medication') && params.medicine === 'Ibuprofen'), 'Active ibuprofen is flagged before iodinated contrast');
  assert.ok(!mayaCt.some(([, , params]) => params.medicine === 'Metformin'), 'Stopped medicines are not flagged');
  const leoCt = warnings({ ...base, modality: 'ct' }, leoRecord).find(([, text]) => text.startsWith('Latest eGFR'));
  assert.deepEqual([leoCt[0], leoCt[2].value], ['info', 79], 'The latest eGFR is shown; below 30 it becomes a warning');
  const paced = { ...leoRecord, patient: { ...leoRecord.patient, conditions: ['Pacemaker (MRI-conditional, dual chamber)', 'Claustrophobia'] } };
  assert.deepEqual(warnings({ modality: 'mr', region: 'head', contrast: false }, paced).map(([level, text]) => level + ':' + text.split(':')[0]), ['warn:Pacemaker or implanted device recorded', 'warn:Claustrophobia recorded']);
  assert.ok(warnings({ ...base, pregnancy: 'Possibly pregnant' }, noraRecord).some(([, text]) => text.startsWith('Pregnancy status')));
  // An active register entry with isolation reaches the radiographer as a warning.
  const carrier = { id: 'IO-1', type: 'infection', kind: 'Carrier', patientId: leoRecord.patient.id, agentId: 'mrsa', isolation: 'Contact', from: '2025-03-01T00:00:00.000Z', to: null };
  assert.deepEqual(imagingWarnings({ modality: 'us', region: 'abdomen', contrast: false }, leoRecord, [], [carrier]).map(item => [item.level, item.params.agent]), [['warn', 'MRSA']]);
  assert.deepEqual(radiationHistory(mayaRecord).rows.map(row => [row.label, row.doseMsv]), [['Chest radiograph', 0.02], ['Chest radiograph', 0.1]]);
  const angio = { patientId: mayaRecord.patient.id, label: 'Coronary angiography', start: '2026-12-04T07:00:00.000Z', procedureProtocol: { fluoroscopyDose: 25, at: '2026-12-04T07:30:00.000Z' } };
  assert.deepEqual(radiationHistory(mayaRecord, [angio]).rows.map(row => row.doseMsv), [5, 0.02, 0.1], 'The fluoroscopy dose of a procedure joins the history');

  // Reports: findings and impression to sign; lengths entered in cm are stored in mm.
  const report = { report: { technique: 'Standard protocol.', findings: 'Dilated duct.', impression: 'Choledocholithiasis?' }, measurements: [{ id: 'cbd', value: 0.9, unit: 'cm' }] };
  assert.deepEqual(draftImagingReport(report, true, 'abdomen').measurements, { cbd: 9 });
  assert.deepEqual(draftImagingReport(report, true, 'abdomen').entered, { cbd: '0.9 cm' });
  assert.throws(() => draftImagingReport({ report: { technique: 'Standard protocol.', findings: 'x' } }, true), /impression/);
  assert.throws(() => draftImagingReport({ ...report, measurements: [{ id: 'cbd', value: 9, unit: 'in' }] }), /valid number and unit/);
  assert.throws(() => draftImagingReport(report, false, 'chest'), /valid measurements/, 'Measurements belong to the examined region');

  // Mock interface: the order and the signed report become HL7 v2.5 messages with the RIS accession number.
  const messages = interfaceMessages({ ...order, id: 'IMG-1', accession: 'RIS-000001', createdAt: demoNow, status: 'ordered', requester: 'Andres Mägi' }, { id: 'r', status: 'Released', label: order.label, time: demoNow, releasedAt: demoNow, accession: 'RIS-000001', report: report.report, measurements: { cbd: 9 }, registry: true }, mayaRecord.patient);
  assert.deepEqual(messages.map(item => item.type), ['ORM^O01', 'ORU^R01', 'Consolidated report', 'Notification']);
  assert.match(messages[0].text, /^MSH\|.*\|ORM\^O01\|IMG-1\|P\|2\.5\nPID\|1\|\|99000002048/);
  assert.match(messages[1].text, /OBX\|3\|NM\|cbd\^Common bile duct diameter\|\|9\|mm\|0-6\|H/);
});

test('X-ray projection count reaches the billed encounter and the issued invoice with its lab tariffs', { skip: sample }, async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), rad = await app.as('demo-indrek');
    const order = await doctor('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', modality: 'xr', region: 'chest', contrast: false, priority: 'Routine', question: 'Chest examination', scheduledAt: later });
    assert.equal(order.status, 200);
    const id = 'event:' + maya + ':imaging-' + order.data.imagingOrders.at(-1).id;
    const route = '/imaging-reports/' + encodeURIComponent(id) + '/sign';
    const report = { patientId: maya, expectedVersion: 0, report: { technique: 'Standard protocol.', findings: 'Clear.', impression: 'Normal.' } };
    for (const status of ['In progress', 'Performed']) assert.equal((await rad('/staff', 'POST', { id, patientId: maya, role: 'radiology', status }, 'radiology')).status, 200);
    for (const acquisitionCount of [-2, 1.5, '2']) assert.equal((await rad(route, 'POST', { ...report, acquisitionCount }, 'radiology')).status, 400);
    assert.equal((await rad(route, 'POST', { ...report, acquisitionCount: 2 }, 'radiology')).status, 200);
    const placed = await doctor('/orders', 'POST', { patientId: maya, testIds: ['crp', 'elhr-ELHR-4493'], timing: 'now', priority: 'routine' });
    assert.equal(placed.status, 200);
    const workspace = (await doctor('/workspace')).data;
    const linked = workspace.catalogueSelections.tariff;
    assert.equal(workspace.records.find(r => r.patient.id === maya).events.find(e => e.reportId === id).acquisitionCount, 2);
    const invoice = await doctor('/billing/invoices', 'POST', { patientId: maya, encounterId: 'current', kind: 'Invoice', payerId: 'payer-hif' });
    assert.equal(invoice.status, 200, invoice.data.error);
    for (const code of ['7904', '66112', '66712']) {
      const rate = linked.find(row => row.codes === code);
      assert.ok(rate, code);
      const lines = invoice.data.billing.invoices.at(-1).lines.filter(line => line.codes[0] === code);
      assert.deepEqual(lines.map(line => line.unitPrice), [rate.price]);
    }
  } finally { await app.close(); }
});

test('radiology cycle: order, filler worklist, statuses, report signing, acknowledgement, amendment and cancellation', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jordan = await app.as('demo-indrek'), jamie = await app.as('demo-jaana'), kai = await app.as('demo-kai'), mari = await app.as('demo-mari');
    const body = { patientId: maya, encounterId: 'current', modality: 'ct', region: 'abdomen', contrast: true, priority: 'Urgent', question: 'Right upper quadrant pain, bile duct stone?', scheduledAt: later };

    // Only doctors and residents order; a recorded contrast allergy needs an override reason on the server too.
    assert.equal((await jamie('/imaging-orders', 'POST', body)).status, 403, 'Nurses do not order imaging');
    assert.equal((await jordan('/imaging-orders', 'POST', body, 'radiology')).status, 403);
    assert.equal((await alex(`/patients/${maya}/details/allergies`, 'PUT', { value: ['Penicillin · rash', 'Iodinated contrast · urticaria'] })).status, 200);
    let response = await alex('/imaging-orders', 'POST', body);
    assert.equal(response.status, 400);
    assert.match(response.data.error, /override reason/);
    assert.equal((await alex('/imaging-orders', 'POST', { ...body, invented: true })).status, 400);
    response = await alex('/imaging-orders', 'POST', { ...body, allergyOverride: 'Premedication given' });
    assert.equal(response.status, 200);
    const order = response.data.imagingOrders.find(item => item.id === 'IMG-000001');
    assert.deepEqual([order.accession, order.requester, order.requesterDepartment, order.source, order.allergyOverride.reason], ['RIS-000001', 'Andres Mägi', 'Internal medicine · Ward 4B', 'Internal', 'Premedication given']);
    const event = response.data.records.find(record => record.patient.id === maya).events.find(item => item.imagingOrderId === order.id);
    assert.deepEqual([event.type, event.status, event.priority], ['imaging', 'Ordered', 'Urgent']);

    // The filler sees internal and external orders, urgent ones first among open items.
    let worklist = (await jordan('/workspace', 'GET', undefined, 'radiology')).data;
    assert.ok(worklist.imagingOrders.some(item => item.id === seededImagingOrders[0].id && item.source === 'External'));
    const id = `event:${maya}:imaging-${order.id}`, route = `/imaging-reports/${encodeURIComponent(id)}`;
    const status = (caller, value, role = 'radiology') => caller('/staff', 'POST', { id, patientId: maya, role: 'radiology', status: value }, role);

    // Statuses move forward; Released only by signing; reports only by radiologists once performed.
    assert.equal((await status(jordan, 'Released')).status, 409);
    const draft = { patientId: maya, report: { technique: 'Standard protocol.', findings: 'Common bile duct dilated with a distal filling defect.', impression: 'Choledocholithiasis.' }, measurements: [{ id: 'cbd', value: 0.9, unit: 'cm' }], critical: true, expectedVersion: 0 };
    assert.equal((await jordan(`${route}/save`, 'POST', draft, 'radiology')).status, 409, 'No report before the examination is performed');
    assert.equal((await status(jordan, 'In progress')).status, 200);
    assert.equal((await status(jordan, 'Scheduled')).status, 409, 'Statuses do not move backwards');
    assert.equal((await status(jordan, 'Performed')).status, 200);
    assert.equal((await alex(`${route}/save`, 'POST', draft)).status, 403);
    assert.equal((await alex(`${route}/save`, 'POST', draft, 'radiology')).status, 403, 'A clinician cannot borrow the radiology workspace');
    assert.equal((await alex(`/imaging-orders/${order.id}/cancel`, 'POST', { expectedVersion: 1, reason: 'Duplicate order' })).status, 409, 'A performed examination cannot be cancelled');
    response = await jordan(`${route}/save`, 'POST', draft, 'radiology');
    assert.equal(response.status, 200);
    assert.equal(response.data.imagingReports[0].status, 'Entered');
    assert.equal(response.data.imagingReports[0].performedBy, 'Indrek Lill', 'The performer is recorded from the Performed status');
    let clinician = (await alex('/workspace')).data;
    assert.deepEqual(clinician.imagingReports, [], 'Drafts stay within radiology');
    assert.equal(clinician.records.find(record => record.patient.id === maya).imaging.some(item => item.resultId === id), false);
    assert.equal((await jordan(`${route}/sign`, 'POST', { ...draft, report: { technique: 'Standard protocol.', findings: 'Only findings.' }, expectedVersion: 1 }, 'radiology')).status, 400, 'Signing needs an impression');
    assert.equal((await jordan(`${route}/sign`, 'POST', draft, 'radiology')).status, 409, 'Stale versions are refused');
    response = await jordan(`${route}/sign`, 'POST', { ...draft, expectedVersion: 1 }, 'radiology');
    assert.equal(response.status, 200);
    assert.equal(response.data.staffUpdates.find(item => item.id === id).status, 'Released');

    // The signed report appears in the Imaging tab with converted measurements; the event is done.
    clinician = (await alex('/workspace')).data;
    const chart = clinician.records.find(record => record.patient.id === maya);
    const entry = chart.imaging.find(item => item.resultId === id);
    assert.deepEqual([entry.status, entry.modality, entry.measurements.cbd, entry.entered.cbd, entry.critical, entry.accession, entry.author], ['Final', 'CT', 9, '0.9 cm', true, 'RIS-000001', 'Indrek Lill · Radiologist']);
    assert.deepEqual([chart.events.find(item => item.imagingOrderId === order.id).status, chart.events.find(item => item.imagingOrderId === order.id).reportId], ['Done', id]);
    assert.equal((await jordan(`${route}/save`, 'POST', { ...draft, expectedVersion: 2 }, 'radiology')).status, 409, 'A signed report is amended, not redrafted');

    // Acknowledgement through the shared W3 endpoint.
    let row = clinician.imagingReports[0];
    const acknowledge = { sourceType: 'imaging', sourceId: id };
    assert.equal((await kai('/acknowledgements', 'POST', acknowledge)).status, 403);
    // A critical finding may be acknowledged by the doctors of the patient's ward, not by those of another unit.
    assert.equal((await mari('/acknowledgements', 'POST', acknowledge)).status, 403, 'Doctors outside the care team and the ward do not acknowledge');
    assert.equal((await jordan('/acknowledgements', 'POST', acknowledge, 'radiology')).status, 403);
    response = await alex('/acknowledgements', 'POST', { ...acknowledge, comment: 'ERCP requested.' });
    assert.equal(response.status, 200);
    assert.ok(isAcknowledged({ sourceType: 'imaging', sourceId: id, version: row.version }, response.data.acknowledgements));
    const portal = await app.as('demo-andres');
    const login = await portal('/portal/session', 'POST', { personalCode: patientRecords.find(item => item.patient.id === maya).patient.personalCode });
    assert.equal(login.status, 200);
    const visible = async impression => (await portal('/portal/me')).data.imaging.some(item => item.impression === impression);
    assert.ok(await visible(draft.report.impression));

    // Amendment keeps the earlier report and asks for a new acknowledgement.
    const amended = { ...draft, report: { ...draft.report, impression: 'Choledocholithiasis with mild duct dilatation.' }, expectedVersion: row.version };
    assert.equal((await jordan(`${route}/amend`, 'POST', amended, 'radiology')).status, 400, 'An amendment needs a reason');
    assert.equal((await jordan(`${route}/amend`, 'POST', { ...draft, reason: 'Typo', expectedVersion: row.version }, 'radiology')).status, 400, 'An amendment changes the report');
    response = await jordan(`${route}/amend`, 'POST', { ...amended, reason: 'Impression completed' }, 'radiology');
    assert.equal(response.status, 200);
    clinician = (await alex('/workspace')).data;
    row = clinician.imagingReports[0];
    assert.deepEqual([row.status, row.version, row.amendments[0].report.impression, row.amendments[0].reason], ['Amended', 3, 'Choledocholithiasis.', 'Impression completed']);
    assert.equal(isAcknowledged({ sourceType: 'imaging', sourceId: id, version: row.version }, clinician.acknowledgements), false);
    assert.equal(await visible(amended.report.impression), false);
    const history = (await alex(`/patients/${maya}/history`)).data.history;
    assert.deepEqual(history.filter(item => item.entityId === id && item.entityType === 'imagingReport').map(item => item.action), ['imaging.amended', 'imaging.signed', 'imaging.drafted']);
    const staleReview = await alex('/acknowledgements', 'POST', { ...acknowledge, expectedVersion: row.version - 1 });
    assert.equal(staleReview.status, 409, 'An imaging amendment cannot be acknowledged from an older review dialog');
    assert.equal(staleReview.data.currentVersion, row.version);
    assert.equal((await alex('/workspace')).data.acknowledgements.length, clinician.acknowledgements.length, 'A stale review records no acknowledgement');
    response = await alex('/acknowledgements', 'POST', { ...acknowledge, expectedVersion: row.version });
    assert.equal(response.status, 200);
    assert.ok(isAcknowledged({ sourceType: 'imaging', sourceId: id, version: row.version }, response.data.acknowledgements));
    assert.ok(await visible(amended.report.impression));

    // Cancellation by the clinician while scheduled; a second cancellation is refused.
    response = await alex('/imaging-orders', 'POST', { ...body, modality: 'us', contrast: false, priority: 'Routine' });
    const second = response.data.imagingOrders.find(item => item.id === 'IMG-000002');
    assert.equal((await alex(`/imaging-orders/${second.id}/cancel`, 'POST', { expectedVersion: 2, reason: 'Duplicate order' })).status, 409, 'Version checked');
    response = await alex(`/imaging-orders/${second.id}/cancel`, 'POST', { expectedVersion: 1, reason: 'Duplicate order' });
    assert.equal(response.status, 200);
    assert.equal(response.data.records.find(record => record.patient.id === maya).events.find(item => item.imagingOrderId === second.id).status, 'Cancelled');
    assert.equal((await alex(`/imaging-orders/${second.id}/cancel`, 'POST', { expectedVersion: 2, reason: 'Duplicate order' })).status, 409);

    // Reset removes orders and reports; the seeded external order (Nora's, read after a logged reason) remains.
    await alex(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    response = await alex('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual([response.data.imagingOrders.map(item => item.id), response.data.imagingReports], [[seededImagingOrders[0].id], []]);
  } finally { await app.close(); }
});

test('seeded radiology events can be reported, and nuclear medicine orders carry their radiopharmaceutical', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jordan = await app.as('demo-indrek');
    const id = `event:${maya}:event-chest-order`, route = `/imaging-reports/${encodeURIComponent(id)}`;
    for (const value of ['In progress', 'Performed']) assert.equal((await jordan('/staff', 'POST', { id, patientId: maya, role: 'radiology', status: value }, 'radiology')).status, 200);
    const response = await jordan(`${route}/sign`, 'POST', { patientId: maya, report: { technique: 'Standard protocol.', findings: 'Clear lungs.', impression: 'Normal chest radiograph.' }, measurements: [{ id: 'ctr', value: 0.46, unit: '' }], expectedVersion: 0 }, 'radiology');
    assert.equal(response.status, 200);
    const entry = (await alex('/workspace')).data.records.find(record => record.patient.id === maya).imaging.find(item => item.resultId === id);
    assert.deepEqual([entry.modality, entry.requester, entry.accession, entry.measurements.ctr], ['Radiograph', 'Andres Mägi', 'RIS-000001', 0.46]);
    const seeded = `event:${maya}:event-ultrasound`;
    assert.equal((await jordan(`/imaging-reports/${encodeURIComponent(seeded)}/save`, 'POST', { patientId: maya, report: { technique: 'Standard protocol.', findings: 'x' }, expectedVersion: 0 }, 'radiology')).status, 409, 'Seeded final reports stay read-only');

    assert.equal((await alex('/imaging-orders', 'POST', { patientId: nora, encounterId: 'current', modality: 'nm', exam: 'thyroid', contrast: false, priority: 'Routine', question: 'Thyroid nodule, hot or cold?', scheduledAt: later, pregnancy: 'Not pregnant' })).status, 403, 'Nora is outside Alex’s care relationship');
    await alex(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    const nm = await alex('/imaging-orders', 'POST', { patientId: nora, encounterId: 'current', modality: 'nm', exam: 'thyroid', contrast: false, priority: 'Routine', question: 'Thyroid nodule, hot or cold?', scheduledAt: later, pregnancy: 'Not pregnant' });
    assert.equal(nm.status, 200);
    assert.deepEqual(['label', 'procedureCode', 'doseMsv', 'pregnancy'].map(key => nm.data.imagingOrders.at(-1)[key]), ['Nuclear medicine · Thyroid scintigraphy', 'NM-THYROID', 1, 'Not pregnant']);
    assert.equal((await alex('/imaging-orders', 'POST', { patientId: nora, encounterId: 'current', modality: 'nm', exam: 'thyroid', contrast: false, priority: 'Routine', question: 'x', scheduledAt: later })).status, 400, 'The server asks for the pregnancy status too');
  } finally { await app.close(); }
});

test('PET-CT cannot be scheduled until its ordered specialty approvals are complete', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), rad = await app.as('demo-indrek'), siim = await app.as('demo-siim'), eleri = await app.as('demo-eleri');
    let response = await doctor('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', studyId: 'imaging-pet-ct', modality: 'nm', exam: 'pet', contrast: false, priority: 'Routine', question: 'Staging of cancer.', scheduledAt: null });
    assert.equal(response.status, 200);
    const order = response.data.imagingOrders.at(-1), id = order.id;
    const study = studiesOf(response.data.orderConfig).find(item => item.id === order.studyId), at = freeTimes(study, '2026-12-04', bookOf(response.data))[0];
    assert.equal(order.approvalState, 'Awaiting approval');
    assert.equal((await rad(`/imaging-orders/${id}/schedule`, 'POST', { expectedVersion: 1, scheduledAt: at }, 'radiology')).status, 409);
    assert.equal((await doctor(`/imaging-orders/${id}/approve`, 'POST', { expectedVersion: 1 })).status, 403);
    assert.equal((await eleri(`/imaging-orders/${id}/approve`, 'POST', { expectedVersion: 1 })).status, 200);
    // Eleri belongs to the first rota too; the second cardiology step still needs its own recorded decision.
    response = await eleri(`/imaging-orders/${id}/approve`, 'POST', { expectedVersion: 2 });
    assert.equal(response.status, 200);
    assert.equal(response.data.imagingOrders.find(row => row.id === id).approvalState, 'Approved');
    assert.equal((await rad(`/imaging-orders/${id}/schedule`, 'POST', { expectedVersion: 3, scheduledAt: at }, 'radiology')).status, 200);
  } finally { await app.close(); }
});

test('MRI keeps structured safety answers, pregnancy and the recorded implant compatibility', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const implant = { label: 'External pacemaker', identifier: 'AZURE-DEMO', mrStatus: 'Conditional', mrConditions: '1.5 T, device specialist review' };
    assert.equal((await doctor(`/patients/${maya}/details/implants`, 'PUT', { value: [implant] })).status, 200);
    let response = await doctor('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', studyId: 'imaging-mr', modality: 'mr', region: 'head', contrast: false, priority: 'Routine', question: 'Review headache.', scheduledAt: null, fields: { 'Pacemaker or ICD': true, 'Metal fragments': false } });
    assert.equal(response.status, 400, 'Unanswered MRI safety questions are refused');
    response = await doctor('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', studyId: 'imaging-mr', modality: 'mr', region: 'head', contrast: false, priority: 'Routine', question: 'Review headache.', scheduledAt: null, fields: { 'Pacemaker or ICD': true, 'Other implants': false, 'Metal fragments': false, Claustrophobia: false } });
    assert.equal(response.status, 200);
    const record = response.data.records.find(item => item.patient.id === maya), texts = imagingWarnings(response.data.imagingOrders.at(-1), record).map(item => item.text);
    assert.ok(texts.some(text => text.startsWith('MRI safety questionnaire')) && texts.some(text => text.startsWith('Implant {implant}')), 'A yes answer and the implant MR status reach the radiologist');
    assert.deepEqual(response.data.imagingOrders.at(-1).mriImplants, [implant]);
    assert.equal(response.data.imagingOrders.at(-1).fields['Pacemaker or ICD'], true);
  } finally { await app.close(); }
});

test('demo indication support is explicit about its matched rule and unsupported indications', () => {
  assert.equal(imagingAppropriateness({ modality: 'xr', region: 'chest', question: 'Pneumonia with fever' }).rating, 'Usually appropriate');
  assert.equal(imagingAppropriateness({ modality: 'mr', region: 'chest', question: 'Pneumonia' }).rating, 'Usually not appropriate');
  assert.equal(imagingAppropriateness({ modality: 'ct', region: 'head', question: 'Headache' }).rating, 'No demo rule for this indication');
  assert.equal(imagingAppropriateness({ modality: 'ct', region: 'extremity', contrast: true, question: 'Vahelduv lonkamine, perifeerne arterite haigus?' }).rating, 'Usually appropriate');
});

test('a radiographer performs imaging but writes no reports and reads only charts with open imaging work', () => {
  const person = roles => ({ id: 'x', roles, ...resolveAccess(roles, builtInRoles) });
  const radiographer = person(['radiographer']), radiologist = person(['radiologist']);
  assert.equal(allows(radiographer, 'reportImaging'), false);
  assert.equal(allows(radiologist, 'reportImaging'), true);
  assert.ok(workspacesFor(radiographer).some(item => item.id === 'radiology'));
  assert.deepEqual(navigationFor(radiographer, 'clinician'), [], 'no patient lists');
  assert.equal(radiographer.permissions.includes('breakGlass'), false, 'no reason opens another chart');
  const hoursAgo = hours => new Date(Date.parse(later) - hours * 3600000).toISOString();
  const record = { patient: { id: 'P1', name: 'Test Patient' }, events: [{ id: 'imaging-1', type: 'imaging', label: 'Chest radiograph', time: later, status: 'Ordered' }], imaging: [], observations: [] };
  const update = (status, at) => ({ staffUpdates: [{ id: 'event:P1:imaging-1', patientId: 'P1', role: 'radiology', status, by: 'Toivo Rebane', at }] });
  assert.equal(openImagingWork(record, {}, later), true, 'scheduled');
  assert.equal(openImagingWork(record, update('Performed', hoursAgo(23)), later), true, 'performed in the last 24 hours');
  assert.equal(openImagingWork(record, update('Performed', hoursAgo(25)), later), false);
  assert.equal(openImagingWork(record, update('Cancelled', hoursAgo(1)), later), false);
  const context = { teams: [{ id: 'T', memberIds: ['x'] }], assignments: [{ patientId: 'P1', teamIds: ['T'], staffIds: ['x'] }] };
  assert.equal(needsAccessReason(radiographer, { ...record, events: [] }, context), true, 'a care team does not open a chart for a radiographer');
  const renal = { patient: { id: 'P1', allergies: [], conditions: [] }, medications: [], imaging: [], observations: [{ testId: 'egfr', value: 36, time: demoNow }] };
  assert.ok(imagingWarnings({ modality: 'ct', region: 'cap', contrast: true }, renal, [], []).some(item => item.level === 'warn' && /below 45/.test(item.text)), 'contrast with an eGFR below 45');
});

test('radiographer and radiologist: technical fields, a phoned critical finding to a named colleague and escalation on signing', async () => {
  const app = await fixture();
  try {
    const andres = await app.as('demo-andres'), indrek = await app.as('demo-indrek'), toivo = await app.as('demo-radiographer');
    let response = await andres('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', modality: 'ct', region: 'head', contrast: true, priority: 'Urgent', question: 'Sudden weakness. Stroke?', scheduledAt: null });
    assert.equal(response.status, 200, response.data.error);
    const order = response.data.imagingOrders.at(-1), id = `event:${maya}:imaging-${order.id}`, route = `/imaging-reports/${encodeURIComponent(id)}`;
    const save = (caller, body, action = 'save') => caller(`${route}/${action}`, 'POST', { patientId: maya, ...body }, 'radiology');
    const status = value => toivo('/staff', 'POST', { id, patientId: maya, role: 'radiology', status: value }, 'radiology');
    const contrastUse = { volumeMl: 80, lot: 'LOT-7', reaction: 'None' };
    assert.equal((await save(toivo, { report: { technique: 'CT head with contrast.' }, contrastUse, expectedVersion: 0 })).status, 409, 'not before the examination starts');
    for (const value of ['In progress', 'Performed']) assert.equal((await status(value)).status, 200);

    // The radiographer records the technique and contrast; findings, flags and signing belong to radiologists.
    for (const body of [{ report: { technique: 'x', findings: 'Normal.' } }, { report: { technique: 'x' }, critical: false }]) assert.equal((await save(toivo, { ...body, expectedVersion: 0 })).status, 403, JSON.stringify(body));
    assert.equal((await save(toivo, { report: { technique: 'x', findings: 'a', impression: 'b' }, expectedVersion: 0 }, 'sign')).status, 403);
    assert.equal((await save(andres, { report: { technique: 'x' }, expectedVersion: 0 })).status, 403, 'a ward doctor writes no imaging report');
    assert.equal((await save(toivo, { report: { technique: 'x' }, contrastUse: { ...contrastUse, volumeMl: 0 }, expectedVersion: 0 })).status, 400);
    response = await save(toivo, { report: { technique: 'CT head with contrast.' }, contrastUse, expectedVersion: 0 });
    assert.equal(response.status, 200, response.data.error);

    const draft = { report: { technique: 'CT head with contrast.', findings: 'Hypodensity in the left MCA territory.', impression: 'Acute left MCA infarct.' }, measurements: [], critical: true, contrastUse };
    response = await save(indrek, { ...draft, expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    const entered = response.data.imagingReports.find(item => item.id === id);
    assert.equal(entered.performedBy, 'Toivo Rebane');
    assert.deepEqual((await toivo('/workspace', 'GET', undefined, 'radiology')).data.imagingReports.find(item => item.id === id).report, { technique: 'CT head with contrast.' }, 'the radiographer never sees the findings');

    // The phoned finding goes to a named colleague as an urgent message; the ward sees the impression, not the draft.
    const call = { recipientId: 'demo-andres', at: entered.enteredAt, readBack: true };
    assert.equal((await toivo(`${route}/phone`, 'POST', call, 'radiology')).status, 403);
    assert.equal((await indrek(`${route}/phone`, 'POST', { ...call, recipientId: 'demo-indrek' }, 'radiology')).status, 400, 'not oneself');
    assert.equal((await indrek(`${route}/phone`, 'POST', { ...call, at: '2027-01-01T00:00:00Z' }, 'radiology')).status, 400, 'not in the future');
    response = await indrek(`${route}/phone`, 'POST', call, 'radiology');
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual((({ recipient, recipientId, impression }) => [recipient, recipientId, impression])(response.data.imagingReports.find(item => item.id === id).phoneCalls[0]), ['Andres Mägi', 'demo-andres', 'Acute left MCA infarct.']);
    const data = (await andres('/workspace')).data;
    const message = clinicalWorkItems({ records: data.records, state: data, user: data.currentUser, now: data.now }).find(item => item.kind === 'message' && item.patientId === maya);
    assert.ok(message?.critical && /Acute left MCA infarct/.test(message.label), JSON.stringify(message));
    const ward = data.imagingReports.find(item => item.id === id);
    assert.deepEqual([ward.status, ward.phoneCalls[0].impression, ward.report], ['Entered', 'Acute left MCA infarct.', undefined]);

    // Signing keeps the call and escalates to the duty doctor after 30 minutes; the report is then closed to the radiographer.
    response = await save(indrek, { ...draft, expectedVersion: 2 }, 'sign');
    assert.equal(response.status, 200, response.data.error);
    const signed = response.data.imagingReports.find(item => item.id === id);
    assert.equal(signed.phoneCalls.length, 1);
    assert.notEqual(signed.escalation.userId, 'demo-andres', 'not back to the requester');
    assert.equal(Date.parse(signed.escalation.dueAt) - Date.parse(signed.releasedAt), 30 * 60000);
    assert.equal((await save(toivo, { report: { technique: 'x' }, expectedVersion: signed.version })).status, 409);
    const history = (await andres(`/patients/${maya}/history`)).data.history.map(item => item.action);
    assert.ok(history.includes('imaging.phone-notified') && history.includes('teamwork.message-sent'));

    // An amendment needs the technique; a non-critical amendment ends the escalation.
    const amend = report => save(indrek, { report, measurements: [], critical: false, reason: 'Not critical after review', expectedVersion: signed.version }, 'amend');
    const refused = await amend({ ...draft.report, technique: '  ' });
    assert.deepEqual([refused.status, refused.data.error], [400, 'Enter the technique before amending.']);
    assert.equal((await amend(draft.report)).status, 200);
    assert.equal((await andres('/workspace')).data.imagingReports.find(item => item.id === id).escalation, undefined);
  } finally { await app.close(); }
});

test('radiology staff have no patient lists; open imaging work opens a chart and an urgent performed study notifies the radiologist', async () => {
  const app = await fixture();
  try {
    const andres = await app.as('demo-andres'), indrek = await app.as('demo-indrek'), toivo = await app.as('demo-radiographer');
    for (const route of ['/patients', '/wards/4b/patients']) {
      assert.equal((await toivo(route)).status, 403, `radiographer ${route}`);
      assert.equal((await indrek(route)).status, 403, `radiologist ${route}`);
    }
    const patientId = 'DEMO-2051', chart = `/patients/${patientId}/chart`;
    assert.equal((await toivo(chart)).status, 403);
    assert.equal((await toivo(`/patients/${patientId}/access`, 'POST', { reason: 'treatment' })).status, 403);

    const response = await andres('/imaging-orders', 'POST', { patientId, encounterId: 'current', modality: 'xr', region: 'chest', contrast: false, priority: 'Urgent', question: 'Fall at night, chest pain?', scheduledAt: later });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const urgent = `event:${patientId}:imaging-${response.data.imagingOrders.at(-1).id}`;
    assert.equal((await toivo(chart)).status, 200, 'open imaging work');
    const step = status => toivo('/staff', 'POST', { id: urgent, patientId, role: 'radiology', status }, 'radiology');
    const notices = async (caller, role = 'radiology') => (await caller('/workspace', 'GET', undefined, role)).data.teamwork.notices.filter(row => row.label === 'Urgent study performed');
    assert.equal((await step('In progress')).status, 200);
    assert.deepEqual(await notices(indrek), []);
    assert.equal((await step('Performed')).status, 200);
    const [notice, ...more] = await notices(indrek);
    assert.deepEqual([notice?.sourceId, more.length, (await notices(toivo)).length], [urgent, 0, 0]);
    assert.equal((await andres(`/teamwork/notices/${notice.id}/read`, 'POST', {})).status, 403, 'only the recipient');
    assert.equal((await indrek(`/teamwork/notices/${notice.id}/read`, 'POST', {}, 'radiology')).status, 200);

    const clock = (await andres('/clock')).data;
    assert.equal((await andres('/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-05T14:30', expectedVersion: clock.version ?? 0 })).status, 200);
    assert.equal((await toivo(chart)).status, 403, 'performed more than 24 hours ago');
    assert.equal((await indrek(chart)).status, 200, 'the radiologist keeps the imaging-work relationship');
  } finally { await app.close(); }
});

test('a report keeps the typed examination times, refuses contrast on a plain study, and a ward doctor acknowledges its critical finding', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), radiologist = await app.as('demo-indrek'), ward = await app.as('demo-siim'), ed = await app.as('demo-mari');
    const created = await doctor('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', modality: 'xr', region: 'pelvis', contrast: false, priority: 'Urgent', question: 'Fall. Fracture?', scheduledAt: null });
    assert.equal(created.status, 200, created.data.error);
    const xr = `event:${maya}:imaging-${created.data.imagingOrders.at(-1).id}`;
    assert.equal((await radiologist('/staff', 'POST', { id: xr, patientId: maya, role: 'radiology', status: 'In progress', at: minutesAgo(30) }, 'radiology')).status, 200);
    const sign = (id, body) => radiologist(`/imaging-reports/${encodeURIComponent(id)}/sign`, 'POST', { patientId: maya, report: { technique: 'Standard protocol.', findings: 'Displaced left femoral neck fracture.', impression: 'Left femoral neck fracture.' }, expectedVersion: 0, ...body }, 'radiology');
    assert.equal((await sign(xr, { contrastUse: { volumeMl: 80, lot: '', reaction: 'None' } })).status, 400, 'no contrast on a plain study');
    assert.equal((await sign(xr, { critical: true, performedAt: minutesAgo(-5) })).status, 400, 'not in the future');
    const response = await sign(xr, { critical: true, performedAt: minutesAgo(20) });
    assert.equal(response.status, 200, response.data.error);
    const report = response.data.imagingReports.find(item => item.id === xr);
    assert.equal(report.time, minutesAgo(20), 'the actual acquisition time');
    assert.deepEqual(response.data.staffUpdates.find(item => item.id === xr).history.map(item => [item.status, item.status === 'Released' ? undefined : item.at]), [['In progress', minutesAgo(30)], ['Performed', minutesAgo(20)], ['Released', undefined]]);
    assert.equal((await ed('/acknowledgements', 'POST', { sourceType: 'imaging', sourceId: xr })).status, 403);
    assert.equal((await ward('/acknowledgements', 'POST', { sourceType: 'imaging', sourceId: xr, expectedVersion: report.version })).status, 200, 'a doctor of the patient\'s ward');
  } finally { await app.close(); }
});
