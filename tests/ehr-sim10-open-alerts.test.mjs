// Open findings of the tenth hospital simulation: ward acknowledgement, alert owners, critical imaging notice, procedure findings,
// capillary glucose search, single electrolytes, 06:00 morning bloods, urgent imaging without a slot, ED bloods and ED diagnoses.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mayAcknowledge, resultOwner } from '../ehr/lab-results.js';
import { alertOwnership } from '../ehr/deterioration.js';
import { defaultCertainty } from '../ehr/diagnoses.js';
import { demoNow, draftOrder, parseCommand, today, addDays, tallinnDate, tallinnTimeToISO } from '../ehr/model.js';
import { orderCatalogue, searchCatalogue, defaultOrderConfig, orderSetPlan, studiesOf, freeTimes, bookOf } from '../ehr/orders.js';
import { translateCommand } from '../ehr/i18n.js';

const maya = 'DEMO-2048';

test('only an assigned ward, not the organisation default, makes a doctor the ward doctor for critical results', async () => {
  const app = await fixture();
  try {
    assert.equal((await (await app.as('demo-andres'))('/workspace')).data.currentUser.wardAssigned, false, 'Andres only has the default ward');
    assert.equal((await (await app.as('demo-mari'))('/workspace')).data.currentUser.wardAssigned, true, 'Mari is seeded to the ED');
  } finally { await app.close(); }
  const context = { teams: [], assignments: [], records: [{ patient: { id: 'P1', location: { ward: 'Ward 4B' } } }] }, critical = { patientId: 'P1', critical: true };
  assert.equal(mayAcknowledge({ id: 'x', role: 'doctor', wardId: '4b', wardAssigned: true }, 'P1', context, critical), true);
  assert.equal(mayAcknowledge({ id: 'x', role: 'doctor', wardId: '4b', wardAssigned: false }, 'P1', context, critical), false);
  assert.equal(mayAcknowledge({ id: 'x', role: 'doctor', wardId: '4b' }, 'P1', context, critical), false, 'no flag, no ward right');
});

test('banner alerts name their owner and who acknowledged them', () => {
  const records = [{ patient: { id: 'P1', clinician: 'Eleri Raud' }, encounters: [{ status: 'Active', responsible: 'Mart Kask' }] }];
  const context = { records, orders: [{ id: 'O1', requester: 'Mari Kask' }], imagingOrders: [] };
  assert.equal(resultOwner({ patientId: 'P1', orderId: 'O1' }, context), 'Mari Kask', 'the orderer');
  assert.equal(resultOwner({ patientId: 'P1' }, context), 'Mart Kask', 'the responsible clinician of the stay');
  const admitted = { ...context, records: [{ ...records[0], encounters: [{ type: 'Inpatient', status: 'Active', responsible: 'Rasmus Kuusk' }] }] };
  assert.equal(resultOwner({ patientId: 'P1', orderId: 'O1' }, admitted), 'Rasmus Kuusk', 'an admission\'s responsible doctor before the orderer');
  assert.equal(resultOwner({ patientId: 'P1', orderId: 'O1', escalation: { dueAt: '2020-01-01T00:00:00Z', userName: 'Siim Pärn' } }, context), 'Siim Pärn', 'the escalation doctor once due');
  const people = [{ id: 'nurse', name: 'Jaana Ilves', role: 'nurse' }, { id: 'doc', name: 'Siim Pärn', role: 'doctor' }];
  const task = (assignedTo, status) => ({ kind: 'deterioration', vitalsId: 'V1', assignedTo, status });
  assert.deepEqual(alertOwnership(records[0], 'V1', { tasks: [task('nurse', 'done'), task('doc', 'open')], people }), { owner: 'Mart Kask', acknowledgedBy: '' }, 'a nurse closing her item is not a medical acknowledgement');
  assert.equal(alertOwnership(records[0], 'V1', { tasks: [task('doc', 'done')], people }).acknowledgedBy, 'Siim Pärn');
  assert.equal(alertOwnership(records[0], 'V1', { entries: [{ kind: 'escalation', vitalsId: 'V1', status: 'Recorded', responses: [{ reviewer: 'Liis Saar' }] }] }).acknowledgedBy, 'Liis Saar');
  assert.equal(alertOwnership({ patient: { clinician: 'Eleri Raud' }, encounters: [] }, 'V1').owner, 'Eleri Raud');
});

test('a critical imaging finding notifies the requester; an urgent examination joins the worklist without a slot', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), radiologist = await app.as('demo-indrek');
    const base = { patientId: maya, encounterId: 'current', modality: 'xr', region: 'chest', contrast: false, question: 'Chest pain. Pneumothorax?', scheduledAt: null };
    let response = await doctor('/imaging-orders', 'POST', { ...base, priority: 'Emergency' });
    assert.equal(response.status, 200);
    const order = response.data.imagingOrders.at(-1);
    assert.equal(order.asap, true);
    assert.ok(Math.abs(Date.parse(order.scheduledAt) - Date.parse(order.createdAt)) < 1000, 'queued at the time of ordering');
    // SIM13 3R: a second emergency examination on the same machine in the same minute queues too.
    assert.equal((await doctor('/imaging-orders', 'POST', { ...base, priority: 'Emergency' })).status, 200, 'a second emergency order is not refused for a taken slot');
    const routine = (await doctor('/imaging-orders', 'POST', { ...base, priority: 'Routine' })).data.imagingOrders.at(-1);
    assert.equal(routine.scheduledAt, null, 'a routine order without a time waits for radiology to book it');
    assert.equal(routine.asap, undefined);
    const id = `event:${maya}:imaging-${order.id}`;
    assert.equal((await radiologist('/staff', 'POST', { id, patientId: maya, role: 'radiology', status: 'In progress' }, 'radiology')).status, 200, 'started without booking a slot');
    response = await radiologist(`/imaging-reports/${encodeURIComponent(id)}/sign`, 'POST', { patientId: maya, report: { findings: 'Large left pneumothorax.', impression: 'Left tension pneumothorax.' }, critical: true, expectedVersion: 0 }, 'radiology');
    assert.equal(response.status, 200);
    const notices = (await doctor('/workspace')).data.teamwork.notices;
    assert.ok(notices.some(row => row.label === 'Critical imaging finding' && row.sourceId === id && !row.readAt), 'the requesting doctor is notified');
  } finally { await app.close(); }
});

test('a general procedure is marked done with its findings, shown on the chart event', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const data = (await doctor('/workspace')).data, study = studiesOf(data.orderConfig).find(item => item.label === 'Gastroscopy');
    const plannedAt = freeTimes(study, addDays(tallinnDate(demoNow), 1), bookOf(data))[0];
    let response = await doctor('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: study.id, priority: 'Routine', plannedAt, fields: { 'Anticoagulant or antiplatelet medicine in use': false } });
    assert.equal(response.status, 200);
    const order = response.data.serviceOrders.at(-1);
    assert.equal((await doctor(`/service-orders/${order.id}/accept`, 'POST', { expectedVersion: 1 })).status, 200);
    assert.equal((await doctor(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 2, findings: 'x'.repeat(2001) })).status, 400);
    response = await doctor(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 2, findings: 'Grade A oesophagitis. No bleeding source.' });
    assert.equal(response.status, 200);
    assert.equal(response.data.serviceOrders.find(item => item.id === order.id).findings, 'Grade A oesophagitis. No bleeding source.');
    const event = response.data.records.find(record => record.patient.id === maya).events.find(item => item.serviceOrderId === order.id);
    assert.equal(event.result, 'Grade A oesophagitis. No bleeding source.');
    const ecg = data.orderConfig.services.find(item => item.label === 'ECG');
    const ecgOrder = (await doctor('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: ecg.id, priority: 'Urgent', plannedAt: null })).data.serviceOrders.at(-1);
    assert.equal((await nurse(`/service-orders/${ecgOrder.id}/done`, 'POST', { expectedVersion: 1, findings: 'Normal' })).status, 400, 'an ECG keeps its own recording');
  } finally { await app.close(); }
});

test('capillary glucose and single electrolytes are found by ward names, also from the command bar', () => {
  const catalogue = orderCatalogue(defaultOrderConfig);
  for (const query of ['glucose', 'CBG', 'capillary', 'blood sugar', 'BM']) assert.ok(searchCatalogue(catalogue, query).some(entry => entry.id === 'lab:test:pocglucose'), query);
  for (const [query, id] of [['Mg', 'magnesium'], ['magnesium', 'magnesium'], ['PO4', 'phosphate'], ['calcium', 'calcium']]) assert.ok(searchCatalogue(catalogue, query).some(entry => entry.id === `lab:test:${id}`), query);
  for (const id of ['magnesium', 'phosphate', 'calcium']) assert.deepEqual(draftOrder({ testIds: [id], timing: 'now', priority: 'routine' }, maya).testIds, [id]);
  assert.deepEqual(parseCommand('order CBG now'), { type: 'order', testIds: ['pocglucose'], timing: 'now', priority: 'routine' });
  assert.deepEqual(parseCommand('order blood sugar tomorrow morning'), { type: 'order', testIds: ['pocglucose'], timing: 'tomorrow', priority: 'routine' });
  assert.deepEqual(parseCommand(translateCommand('telli veresuhkur kohe')), { type: 'order', testIds: ['pocglucose'], timing: 'now', priority: 'routine' });
  assert.equal(parseCommand('order liver panel').panelId, 'liver', 'panels unchanged');
});

test('tomorrow\'s bloods default to the 06:00 round', () => {
  assert.equal(draftOrder({ panelId: 'renal', timing: 'tomorrow', priority: 'routine' }, maya).scheduledAt, tallinnTimeToISO(`${addDays(today(), 1)}T06:00`));
});

test('the ED bloods order set resolves every test, and ED diagnoses start as suspected', async () => {
  const set = defaultOrderConfig.sets.find(item => item.label === 'ED bloods');
  assert.deepEqual(orderSetPlan(set, defaultOrderConfig).map(item => item.panelId || item.testIds.join()), ['fbc', 'renal', 'glucose', 'crp', 'coag', 'groupscreen']);
  const app = await fixture();
  try {
    const response = await (await app.as('demo-andres'))(`/order-sets/${set.id}/apply`, 'POST', { patientId: maya, encounterId: 'current', startDate: tallinnDate(demoNow) });
    assert.equal(response.status, 200, JSON.stringify(response.data));
  } finally { await app.close(); }
  assert.equal(defaultCertainty({ type: 'Emergency' }), 'Suspected');
  assert.equal(defaultCertainty({ type: 'Inpatient' }), 'Confirmed');
  assert.equal(defaultCertainty(undefined), 'Confirmed');
});
