// Discharge and follow-up for a hip-fracture stay: discharge medicines from the home medication list,
// the ED visit's rows in the summary, open-item checks, departure details, ending prescriptions and follow-up items.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { caseItems, draftSections, epicrisisCandidates, documentSections, defaultSelection, dischargeStopReason, medicationRows, medicationLine, medicationTable } from '../ehr/discharge.js';
import { dischargeOpenItems } from '../ehr/adt.js';
import { patientRecords, getDemoNow, homeListReview, isCurrentMedication } from '../ehr/model.js';
// The summary's medicines as the viewer lists them.
const medicineText = record => medicationRows(record, 'current', 'epicrisis').map(medicationLine).join('\n');

const maya = 'DEMO-2048';

const recordOf = (data, id = maya) => data.records.find(item => item.patient.id === id);

test('the discharge summary lists the home medication list, which the doctor fixes against the hospital prescriptions; copied notes name their source', () => {
  const record = structuredClone(patientRecords[0]), stay = record.encounters.find(item => item.id === 'current'), during = '2026-11-20T10:00:00+02:00';
  const base = { route: 'Oral', frequency: 'Once daily', start: '2026-11-10T08:00:00+02:00', encounterId: 'current' };
  record.homeMedications.push({ id: 'H-BIS', drugId: 'bisoprolol', name: 'Bisoprolol', dose: '5 mg', route: 'Oral', frequency: 'Once daily', status: 'Taking', source: 'Patient' },
    { id: 'H-RAM', drugId: 'ramipril', name: 'Ramipril', dose: '5 mg', route: 'Oral', frequency: 'Once daily', status: 'Taking', source: 'Patient', hold: { reason: 'Low blood pressure' } });
  record.medications.push({ ...base, id: 'RX-BIS', drugId: 'bisoprolol', name: 'Bisoprolol', dose: '7.5 mg', status: 'Active' },
    { ...base, id: 'RX-OXY', drugId: 'oxycodone', name: 'Oxycodone', dose: '5 mg', status: 'Stopped', end: '2026-11-20T08:00:00+02:00', stopReason: 'Pain controlled' });
  record.notes.push({ id: 'N-ADM', kind: 'admission', encounterId: 'current', title: 'Admission note', author: 'Mari Kask', time: '2026-11-09T09:00:00+02:00', status: 'Signed', body: 'Fell at home.' });
  const open = () => homeListReview(record, stay).filter(row => row.kind !== 'new').map(row => [row.kind, row.home.id]);
  assert.deepEqual(open(), [['stopped', 'home-maya-ibuprofen'], ['change', 'H-BIS'], ['withheld', 'H-RAM']]);
  assert.ok(homeListReview(record, stay).some(row => row.kind === 'new' && row.medication.id === 'med-enoxaparin'), 'A hospital medicine not on the home list is offered');
  assert.match(medicineText(record), /Ramipril 5 mg · Oral · Once daily · Withheld in hospital: Low blood pressure/);
  // The doctor fixes the home list itself: the hospital dose, a stop, a restart and a new medicine. Nothing is left to settle.
  const home = id => record.homeMedications.find(item => item.id === id);
  Object.assign(home('H-BIS'), { dose: '7.5 mg', updatedAt: during, changeReason: 'Changed in hospital' });
  Object.assign(home('home-maya-ibuprofen'), { status: 'Stopped', end: during, stopReason: 'Kidney function' });
  delete home('H-RAM').hold;
  home('H-RAM').confirmed = { at: during, by: 'Andres Mägi' };
  record.homeMedications.push({ id: 'H-ENOX', drugId: 'enoxaparin', name: 'Enoxaparin', dose: '40 mg', route: 'Subcutaneous', frequency: 'Once daily', status: 'Taking', source: 'New prescription', recordedAt: during });
  assert.deepEqual(open(), []);
  const sections = draftSections(caseItems(record, 'current'));
  assert.match(medicineText(record), /Bisoprolol 7\.5 mg · Oral · Once daily \(changed: Changed in hospital\)/);
  assert.match(medicineText(record), /Enoxaparin 40 mg · Subcutaneous · Once daily \(new\)/);
  assert.match(medicineText(record), /^Ibuprofen · Oral: Stopped · Kidney function$/m);
  assert.match(medicineText(record), /^Ramipril 5 mg · Oral · Once daily$/m);
  assert.doesNotMatch(medicineText(record), /Bisoprolol 5 mg|Oxycodone/, 'Only the home list, not old doses or hospital-only medicines');
  // A hospital prescription paused now is a withheld home medicine to settle.
  Object.assign(record.medications.find(item => item.id === 'med-omeprazole'), { status: 'Paused', holds: [{ reason: 'Bleeding risk' }] });
  assert.deepEqual(open(), [['withheld', 'home-maya-omeprazole']]);
  assert.match(sections.anamnesis, /^Fell at home\./);
  // The summary shows the medicines as a table, changes as badges with their reason.
  const table = medicationTable(medicationRows(record, 'current', 'epicrisis'));
  assert.match(table, /<th scope="row">Enoxaparin<\/th><td>40 mg<\/td><td>Subcutaneous<\/td><td>Once daily<\/td><td><span class="badge teal">new<\/span><\/td>/);
  assert.match(table, /<tr class="epi-stopped"><th scope="row">Ibuprofen<\/th>.*<span class="badge neutral">Stopped<\/span> Kidney function/);
  assert.match(table, /<span class="badge amber">changed<\/span> Changed in hospital/);
});

test('a doctor confirms a home medicine for after discharge (a withheld one restarts); a nurse cannot', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    let response = await doctor('/home-medications/home-maya-ibuprofen/hold', 'POST', { expectedVersion: 1, reason: 'Kidney function' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal((await nurse('/home-medications/home-maya-ibuprofen/confirm', 'POST', { expectedVersion: 2 })).status, 403);
    response = await doctor('/home-medications/home-maya-ibuprofen/confirm', 'POST', { expectedVersion: 2 });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const record = recordOf(response.data), item = record.homeMedications.find(entry => entry.id === 'home-maya-ibuprofen');
    assert.equal(item.hold, undefined);
    assert.equal(item.confirmed.by, 'Andres Mägi');
    assert.ok(!homeListReview(record, record.encounters.find(entry => entry.id === 'current')).some(row => row.home?.id === 'home-maya-ibuprofen'));
  } finally { await app.close(); }
});

test('an admission from the ED lists the ED visit’s imaging and diagnoses in the summary', () => {
  const record = structuredClone(patientRecords[0]);
  record.emergency = [{ encounterId: 'ED-1', transfer: { admissionId: 'current' } }];
  record.encounters.push({ id: 'ED-1', type: 'Emergency', status: 'Completed', label: 'Emergency visit', start: '2026-11-09T06:00:00+02:00', end: '2026-11-09T08:00:00+02:00' });
  record.imaging = [...(record.imaging || []), { id: 'IMG-ED', encounterId: 'ED-1', status: 'Final', title: 'Hip X-ray', modality: 'X-ray', time: '2026-11-09T06:30:00+02:00', impression: 'Femoral neck fracture.' }];
  record.diagnoses = [...(record.diagnoses || []), { id: 'DX-ED', encounterId: 'ED-1', code: 'S72.0', kind: 'Main', certainty: 'Confirmed', status: 'Active', time: '2026-11-09T06:40:00+02:00' }];
  const candidates = epicrisisCandidates(record, 'current');
  assert.ok(candidates.imaging.some(row => row.id === 'IMG-ED'));
  assert.ok(candidates.diagnoses.some(row => row.code === 'S72.0'));
  assert.ok(defaultSelection(candidates).imagingIds.includes('IMG-ED'));
  record.emergency[0].transfer.cancelledAt = '2026-11-09T07:00:00+02:00';
  assert.ok(!epicrisisCandidates(record, 'current').imaging.some(row => row.id === 'IMG-ED'), 'A cancelled transfer does not link the visit');
});

test('the discharge check lists open items: critical results first, tasks, pending orders, then booked follow-up', () => {
  const record = structuredClone(patientRecords[0]), later = new Date(Date.parse(getDemoNow()) + 30 * 86400000).toISOString();
  const state = {
    labResults: [{ id: 'R1', patientId: maya, status: 'Released', version: 1, label: 'Sodium', values: { sodium: 140 } }, { id: 'R2', patientId: maya, status: 'Released', version: 1, label: 'Potassium', values: { potassium: 7.1 } }, { id: 'R3', patientId: maya, status: 'Released', version: 1, label: 'CRP', values: {} }],
    acknowledgements: [{ sourceType: 'lab', sourceId: 'R3', sourceVersion: 1 }],
    imagingReports: [], tasks: [{ id: 'T1', patientId: maya, status: 'open', label: 'Wound check' }], orders: [], imagingOrders: [], staffUpdates: [],
    outpatient: { appointments: [{ id: 'APT-1', patientId: maya, status: 'Booked', start: later, visitType: 'Orthopaedics' }] },
  };
  state.labResults.push({ id: 'R4', patientId: maya, status: 'Amended', version: 2, label: 'Blood culture', critical: true });
  const items = dischargeOpenItems(record, state);
  assert.deepEqual(items.map(item => item.text.split(':')[0]), ['Critical result not acknowledged', 'Critical result not acknowledged', 'Result not acknowledged', 'Open task', 'Booked after discharge']);
  assert.equal(items.at(-1).info, true, 'Future appointments are informational');
  state.orders.push({ id: 'ORD-H', patientId: maya, label: 'Histology', status: 'ordered', tests: ['Histology'], testIds: ['histology'], scheduledAt: record.encounters[0].start });
  const pending = () => dischargeOpenItems(record, state).find(item => item.order === 'laboratory|ORD-H').text;
  const owner = { kind: 'Pending result', orderId: 'ORD-H', patientId: maya, responsible: 'Mart Kask', status: 'Active', dueAt: later };
  record.careTransitions = [{ ...owner, status: 'Completed' }, { ...owner, patientId: 'DEMO-2051' }, { ...owner, orderId: 'OTHER' }];
  assert.match(pending(), /orderer/, 'Only an active assignment for this patient and order counts');
  record.careTransitions.push(owner);
  assert.equal(pending(), `Pending result: Histology · Mart Kask · ${later}`);
  // Two unacknowledged reports of the same test: the newest comes first.
  state.labResults.push({ id: 'R5', patientId: maya, status: 'Released', version: 1, label: 'ALT', releasedAt: '2026-11-08T08:00:00Z', values: {} }, { id: 'R6', patientId: maya, status: 'Released', version: 1, label: 'ALT', releasedAt: '2026-11-10T08:00:00Z', values: {} });
  assert.deepEqual(dischargeOpenItems(record, state).filter(item => item.acknowledge && !item.critical).map(item => item.acknowledge), ['lab|R6', 'lab|R5', 'lab|R1']);
});

test('discharge to inpatient rehabilitation records the receiving unit and departure, ends prescriptions and the planned discharge', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const soon = new Date(Date.parse(getDemoNow()) + 60000).toISOString();
    let response = await doctor(`/patients/${maya}/bed-plan`, 'PUT', { encounterId: 'current', profile: null, plannedDischarge: soon });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.ok(response.data.careTransitions.flow.today.some(item => item.patientId === maya));
    const active = recordOf(response.data).medications.filter(item => ['Active', 'Scheduled', 'Paused'].includes(item.status)).map(item => item.id);
    assert.ok(active.length);
    response = await doctor(`/patients/${maya}/encounters/current/discharge`, 'POST', { time: '2026-12-04T08:00:00Z', destination: 'Inpatient rehabilitation', receivingHospital: 'Haapsalu Hospital, rehabilitation unit', transport: 'Ambulance', escort: 'Daughter', stopMedications: true, confirmWarnings: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const record = recordOf(response.data), stay = record.encounters.find(item => item.id === 'current');
    assert.deepEqual([stay.dischargeDestination, stay.receivingHospital, stay.departureTransport, stay.escort], ['Inpatient rehabilitation', 'Haapsalu Hospital, rehabilitation unit', 'Ambulance', 'Daughter']);
    assert.ok(active.every(id => { const item = record.medications.find(med => med.id === id); return item.status === 'Stopped' && item.stopReason === dischargeStopReason; }), 'Hospital prescriptions end with the stay');
    for (const item of record.medications.filter(row => active.includes(row.id))) {
      assert.equal(item.stoppedAt, stay.end);
      assert.equal(Date.parse(item.end), Math.max(Date.parse(item.start), Date.parse(stay.end)));
    }
    assert.match(medicineText(record), /Amlodipine 5 mg · Oral · Once daily/, 'The summary lists the home medication list');
    assert.ok(!response.data.careTransitions.flow.today.some(item => item.patientId === maya), 'A discharged stay leaves the planned discharges');
    assert.equal((await doctor(`/patients/${maya}/encounters/current/discharge`, 'POST', { destination: 'Home', stopMedications: 'yes', confirmWarnings: true })).status, 409, 'Only an active stay is discharged');
  } finally { await app.close(); }
});

test('a follow-up instruction joins the summary recommendations; a resident signs the discharge summary', async () => {
  const app = await fixture();
  try {
    const resident = await app.as('demo-rasmus');
    let response = await resident('/care-transitions', 'POST', { patientId: maya, kind: 'Follow-up', reason: 'Clip removal 19 Dec at the receiving unit' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const record = recordOf(response.data);
    assert.equal(record.careTransitions.find(item => item.kind === 'Follow-up').status, 'Active');
    const sections = draftSections(caseItems(record, 'current'));
    assert.match(sections.recommendations, /Clip removal 19 Dec at the receiving unit/);
    // a nurse records the departure only after a doctor has signed the discharge summary.
    const nurse = await app.as('demo-jaana'), depart = body => nurse(`/patients/${maya}/encounters/current/discharge`, 'POST', { destination: 'Nursing care', confirmWarnings: true, stopMedications: true, ...body });
    assert.equal((await depart({})).status, 403, 'no signed summary yet');
    for (const [key] of documentSections.epicrisis) sections[key] ||= 'Reviewed.';
    response = await resident('/discharge-documents', 'POST', { patientId: maya, encounterId: 'current', kind: 'epicrisis', sections, ...defaultSelection(epicrisisCandidates(record, 'current')), sign: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(recordOf(response.data).dischargeDocuments.find(doc => !doc.external && doc.kind === 'epicrisis').signedBy, 'Rasmus Kuusk');
    assert.equal((await depart({ destination: 'Deceased' })).status, 403, 'a death is recorded by a doctor');
    response = await depart({});
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const departed = recordOf(response.data);
    assert.deepEqual([departed.encounters.find(item => item.id === 'current').dischargedBy, departed.medications.some(item => item.status === 'Active')], ['Jaana Ilves', false]);
  } finally { await app.close(); }
});

test('the summary starts from current data: one main diagnosis plus the problem list, the first admission note, current limitations, booked follow-up', () => {
  const record = structuredClone(patientRecords[0]);
  record.emergency = [{ encounterId: 'ED-2', transfer: { admissionId: 'current' } }];
  record.encounters.push({ id: 'ED-2', type: 'Emergency', status: 'Completed', label: 'Emergency visit', start: '2026-11-09T05:00:00+02:00', end: '2026-11-09T06:00:00+02:00' }, { id: 'OP-1', type: 'Outpatient', status: 'Completed', label: 'Outpatient visit', start: '2026-10-01T08:00:00+02:00' });
  const dx = (id, encounterId, code, kind, onProblemList = false) => ({ id, encounterId, code, kind, certainty: 'Confirmed', status: 'Active', onProblemList, time: '2026-11-09T06:40:00+02:00' });
  record.diagnoses = [dx('D-ED', 'ED-2', 'A41.9', 'Main'), dx('D-IN', 'current', 'K65.0', 'Main'), dx('D-AF', 'OP-1', 'I48.9', 'Secondary', true)];
  const rows = epicrisisCandidates(record, 'current').diagnoses;
  assert.deepEqual(rows.map(row => [row.code, row.kind]), [['K65.0', 'Main'], ['A41.9', 'Secondary'], ['I48.9', 'Secondary']]);
  record.notes.push({ id: 'N-ICU', kind: 'admission', encounterId: 'current', title: 'Admission note', author: 'ICU', time: '2026-11-12T01:00:00+02:00', status: 'Signed', body: 'Full escalation.' },
    { id: 'N-WARD', kind: 'admission', encounterId: 'current', title: 'Admission note', author: 'Ward', time: '2026-11-09T09:00:00+02:00', status: 'Signed', body: 'Fever and abdominal pain.' });
  record.patient.directives = { resuscitation: 'Do not attempt resuscitation', limitations: [], organDonor: 'Not recorded', decidedAt: '2026-11-18T10:00:00+02:00', decidedBy: 'Dr' };
  const later = new Date(Date.parse(getDemoNow()) + 7 * 86400000).toISOString();
  const appointments = [{ patientId: record.patient.id, status: 'Booked', start: later, visitType: 'Outpatient visit', clinic: 'Internal medicine', doctor: 'Mihkel Teder' }, { patientId: 'other', status: 'Booked', start: later, visitType: 'X' }];
  const sections = draftSections(caseItems(record, 'current', 'epicrisis', appointments));
  assert.equal(sections.anamnesis, 'Fever and abdominal pain.', 'The first admission note');
  assert.match(sections.condition, /Treatment limitations: DNR/);
  assert.match(sections.recommendations, /Outpatient visit · Internal medicine · Mihkel Teder: \d/);
  assert.doesNotMatch(sections.recommendations, /X:/);
});

test('a high-priority request is completed with its outcome; discharge ends only the ticked prescriptions and leaves the request open', async () => {
  const app = await fixture();
  try {
    const ok = response => { assert.equal(response.status, 200, JSON.stringify(response.data).slice(0, 300)); return response.data; };
    const nurse = await app.as('demo-jaana'), doctor = await app.as('demo-andres');
    const dueAt = new Date(Date.parse(getDemoNow()) - 3600000).toISOString();
    let data = ok(await nurse('/tasks', 'POST', { patientId: maya, assignedTo: 'demo-andres', label: 'Glucose 2.4 mmol/L at 06:00, needs assessment', body: 'Fictional test alert', priority: 'High', dueAt }));
    const high = data.tasks.at(-1), taskOf = id => data.tasks.find(row => row.id === id);
    assert.equal((await doctor(`/tasks/${high.id}/complete`, 'POST', { expectedVersion: 1, outcome: '  ' })).status, 400);
    assert.equal((await doctor('/tasks/complete', 'POST', { items: [{ id: high.id, expectedVersion: 1 }] })).status, 400, 'Batch completion needs the outcome too');
    assert.equal((await nurse(`/tasks/${high.id}/complete`, 'POST', { expectedVersion: 1, outcome: 'Seen' })).status, 403, 'Only the assignee completes it');
    data = ok(await doctor(`/tasks/${high.id}/complete`, 'POST', { expectedVersion: 1, outcome: 'Glucose infusion increased.' }));
    assert.deepEqual([taskOf(high.id).status, taskOf(high.id).outcome], ['done', 'Glucose infusion increased.']);
    data = ok(await doctor(`/tasks/${high.id}/reopen`, 'POST', { expectedVersion: 2 }));
    assert.equal(taskOf(high.id).outcome, undefined, 'A reopened task has no outcome');
    data = ok(await doctor('/tasks', 'POST', { patientId: maya, assignedTo: 'demo-jaana', label: 'Old infusion check', dueAt, priority: 'Normal' }));
    const routine = data.tasks.at(-1), medicines = recordOf(data).medications.filter(isCurrentMedication);
    assert.ok(medicines.length > 1);
    const discharge = body => doctor(`/patients/${maya}/encounters/current/discharge`, 'POST', { destination: 'Home', confirmWarnings: true, ...body });
    assert.equal((await discharge({ stopMedications: 'all' })).status, 400);
    data = ok(await discharge({ stopMedications: [medicines[0].id], closeTasks: true }));
    const meds = recordOf(data).medications;
    assert.equal(meds.find(item => item.id === medicines[0].id).status, 'Stopped');
    assert.ok(medicines.slice(1).every(med => isCurrentMedication(meds.find(item => item.id === med.id))), 'Unticked prescriptions stay');
    assert.equal(taskOf(routine.id).status, 'Cancelled');
    assert.equal(taskOf(high.id).status, 'open', 'Closing all leaves the high-priority request to its owner');
  } finally { await app.close(); }
});

test('home medicines: a confirmed one is not "changed" but a change with a reason is; only a prescriber adds one, at a listed frequency', async () => {
  const stay = { id: 'S1', type: 'Inpatient', status: 'Active', start: '2027-02-08T10:00:00Z', label: 'Hospital admission' };
  const record = { encounters: [stay], medications: [], homeMedications: [{ id: 'H1', name: 'Bisoprolol', dose: '5 mg', route: 'Oral', frequency: 'Once daily', status: 'Taking', source: 'Patient', recordedAt: '2026-01-01T10:00:00Z', updatedAt: '2027-02-10T09:00:00Z', confirmed: { at: '2027-02-10T09:00:00Z' } }] };
  assert.equal(medicationRows(record, 'S1', 'epicrisis')[0].change, undefined);
  record.homeMedications[0].changeReason = 'Heart rate 50';
  assert.deepEqual((({ change, reason }) => [change, reason])(medicationRows(record, 'S1', 'epicrisis')[0]), ['changed', 'Heart rate 50']);
  record.homeMedications[0].updatedAt = '2026-12-01T09:00:00Z';
  assert.equal(medicationRows(record, 'S1', 'epicrisis')[0].change, undefined, 'A change before the stay is not this stay’s change');
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const add = (who, frequency) => who('/home-medications', 'POST', { patientId: 'DEMO-2051', drugId: 'ibuprofen', route: 'Oral', dose: '400 mg', frequency, source: 'New prescription' });
    assert.equal((await add(nurse, 'Every 8 hours as needed')).status, 403, 'Only a prescriber adds a new prescription');
    assert.equal((await add(doctor, 'Every 2 hours')).status, 400);
    const response = await add(doctor, 'Every 8 hours as needed');
    assert.equal(response.status, 200, response.data.error);
  } finally { await app.close(); }
});
