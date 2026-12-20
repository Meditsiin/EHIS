import test from 'node:test';
import { reminderDue, reminderTime } from '../ehr/reminders.js';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { demoNow, setDemoNow } from '../ehr/model.js';
import { calculateScore, findScore, prefillScore } from '../ehr/scores.js';
import { staffReport, replacements, reorderQuantity, stockReplacements } from '../ehr/teamwork.js';
import { serviceRows } from '../ehr/billing.js';
import { clinicalWorkItems } from '../ehr/clinical-worklist.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051';
const recordOf = (data, id = maya) => data.records.find(record => record.patient.id === id);
async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-nursing-clinical-'));
  const originalNow = demoNow;
  const api = createEhrApi({ databasePath: path.join(directory, 'ehr'), simulation: true });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}/api/ehr`;
  async function as(userId) {
    let cookie;
    const call = async (route, method = 'GET', body) => {
      const response = await fetch(origin + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    await call('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
    if (userId !== 'demo-andres') assert.equal((await call('/session', 'POST', { userId, password: demoPassword })).status, 200);
    return call;
  }
  return { as, async close() { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); api.close(); setDemoNow(originalNow); await rm(directory, { recursive: true, force: true }); } };
}
const taskBody = (more = {}) => ({ patientId: maya, assignedTo: 'demo-jaana', label: 'Nursing order', body: 'Clinical worksheet scenario', dueAt: demoNow, priority: 'Normal', repeat: { count: 1, everyHours: 24 }, ...more });
const ok = async (client, route, body, method = 'POST') => { const result = await client(route, method, body); assert.equal(result.status, 200, route + ': ' + JSON.stringify(result.data)); return result.data; };



test('follow-up shortcuts respect Tallinn calendar days, including the spring clock change', () => {
  const now = '2027-03-27T18:00:00.000Z';
  assert.equal(reminderTime(now, 1), '2027-03-28T06:00:00.000Z');
  assert.equal(reminderTime(now, 7), '2027-04-03T06:00:00.000Z');
  assert.equal(reminderTime(now, 0), '2027-03-27T19:00:00.000Z');
});

test('personal follow-up is private, access checked, versioned and brought forward by discharge', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), other = await app.as('demo-eleri');
    const path = '/teamwork/reminders';
    const body = { patientId: maya, note: 'Follow up <today>', dueAt: reminderTime(demoNow, 3) };
    assert.equal((await nurse(path, 'POST', body)).status, 403);
    for (const dueAt of ['bad', new Date(demoNow).toISOString(), null]) assert.equal((await doctor(path, 'POST', { ...body, dueAt })).status, 400);
    assert.equal((await doctor(path, 'POST', { ...body, byId: 'demo-eleri' })).status, 400);
    const hidden = (await doctor('/workspace')).data.records.find(record => record.restricted);
    assert.ok(hidden);
    assert.equal((await doctor(path, 'POST', { ...body, patientId: hidden.patient.id })).status, 403);
    const saved = await ok(doctor, path, body);
    const [row] = saved.teamwork.reminders;
    assert.equal(row.note, body.note);
    assert.equal(row.encounterId, 'current');
    assert.equal(reminderDue(row, demoNow), false);
    assert.equal(reminderDue(row, body.dueAt), true);
    assert.deepEqual((await doctor(path)).data, [row]);
    assert.deepEqual((await other('/workspace')).data.teamwork.reminders, []);
    assert.deepEqual((await other(path)).data, []);
    assert.ok(!(await other('/patients/' + maya + '/history')).data.history.some(entry => entry.entityId === row.id));
    const action = path + '/' + row.id, base = { patientId: maya, expectedVersion: 1 };
    assert.equal((await other(action + '/done', 'POST', base)).status, 404);
    assert.equal((await doctor(action + '/done', 'POST', { ...base, patientId: leo })).status, 404);
    // A personal reminder must not turn a temporary grant into continuing treatment access.
    const visitor = await app.as('demo-mari');
    await ok(doctor, '/patients/' + maya + '/access-grants', { userId: 'demo-mari', durationHours: 1, reason: { kind: 'consultation' } });
    const [temporary] = (await ok(visitor, path, body)).teamwork.reminders;
    assert.ok(temporary);
    await ok(doctor, '/patients/' + maya + '/encounters/current/discharge', { destination: 'Home', confirmWarnings: true });
    assert.deepEqual((await visitor(path)).data, []);
    assert.deepEqual((await visitor('/workspace')).data.teamwork.reminders, []);
    assert.equal((await visitor(path + '/' + temporary.id + '/done', 'POST', base)).status, 403);
    const [alert] = (await doctor(path)).data;
    assert.ok(alert.dischargedAt);
    assert.equal(reminderDue(alert, demoNow), true);
    const after = new Date(Date.parse(alert.dischargedAt) + 60000).toISOString();
    assert.equal(reminderDue(alert, after), true);
    const snoozed = await ok(doctor, action + '/snooze', { ...base, dueAt: reminderTime(demoNow, 2) });
    assert.equal(reminderDue(snoozed.teamwork.reminders[0], after), false);
    assert.equal((await doctor(action + '/done', 'POST', base)).status, 409);
    await ok(doctor, action + '/done', { ...base, expectedVersion: 2 });
    assert.deepEqual((await doctor(path)).data, []);
  } finally { await app.close(); }
});

test('patient messages are private to sender/recipient and read receipts identify the recipient', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), other = await app.as('demo-eleri');
    let data = await ok(doctor, '/teamwork/messages', { patientId: maya, recipientId: 'demo-jaana', text: 'Please review urine output' });
    const message = data.teamwork.messages.at(-1); assert.equal(message.senderId, 'demo-andres'); assert.equal(message.readAt, null);
    assert.equal((await other('/workspace')).data.teamwork.messages.length, 0);
    assert.equal((await doctor(`/teamwork/messages/${message.id}/read`, 'POST', {})).status, 403);
    data = await ok(nurse, `/teamwork/messages/${message.id}/read`, {});
    assert.equal(data.teamwork.messages.at(-1).readBy, 'Jaana Ilves');
    assert.ok((await doctor('/workspace')).data.teamwork.messages.at(-1).readAt);
    assert.equal((await nurse(`/teamwork/messages/${message.id}/read`, 'POST', {})).status, 409);
  } finally { await app.close(); }
});
test('an urgent patient message comes first in the recipient work overview', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    assert.equal((await nurse('/teamwork/messages', 'POST', { patientId: maya, recipientId: 'demo-andres', text: 'Fictional chest pain', urgent: 'yes' })).status, 400);
    await ok(nurse, '/teamwork/messages', { patientId: maya, recipientId: 'demo-andres', text: 'Fictional routine question' });
    await ok(nurse, '/teamwork/messages', { patientId: maya, recipientId: 'demo-andres', text: 'Fictional chest pain, please come', urgent: true });
    const data = (await doctor('/workspace')).data, items = clinicalWorkItems({ records: data.records, state: data, user: data.currentUser });
    assert.deepEqual([items[0].kind, items[0].critical, items[0].label], ['message', true, 'Fictional chest pain, please come']);
    assert.equal(items.find(item => item.label === 'Fictional routine question').critical, false);
  } finally { await app.close(); }
});
test('ISBAR handover crosses wards for its bounded recipient, accepts once and transfers only unchanged open tasks', async () => {
  const app = await fixture();
  try {
    // Medicine doctors retain access after the ICU move. Choose a recipient outside both departments.
    const recipientId = 'demo-mari';
    const doctor = await app.as('demo-andres'), receiver = await app.as(recipientId), other = await app.as('demo-siim');
    await ok(doctor, `/patients/${maya}/details/location`, { value: { setting: 'Inpatient', ward: 'ICU', bed: '1' } }, 'PUT');
    let data = await ok(doctor, '/tasks', taskBody({ assignedTo: 'demo-andres', label: 'Review potassium at18' })); const task = data.tasks.find(row => row.label === 'Review potassium at18');
    assert.equal(recordOf((await receiver('/workspace')).data).restricted, true);
    const body = { recipientId, endAt: '2026-12-05T08:00:00+02:00', items: [{ patientId: maya, identification: 'Maya Bennett', situation: 'Postoperative observation', background: 'Gallstones and hypertension', assessment: 'NEWS2 low, potassium review pending', recommendation: 'Review blood result at18', tasks: [{ id: task.id, expectedVersion: task.version }] }] };
    data = await ok(doctor, '/teamwork/handovers', body); const handover = data.teamwork.handovers.at(-1);
    assert.equal(recordOf((await receiver('/workspace')).data).restricted, undefined);
    assert.equal((await other(`/teamwork/handovers/${handover.id}/accept`, 'POST', { expectedVersion: 1 })).status, 403);
    data = await ok(receiver, `/teamwork/handovers/${handover.id}/accept`, { expectedVersion: 1 });
    assert.equal(data.teamwork.handovers.at(-1).status, 'Accepted'); assert.equal(data.tasks.find(row => row.id === task.id).assignedTo, recipientId);
    assert.equal((await receiver(`/teamwork/handovers/${handover.id}/accept`, 'POST', { expectedVersion: 2 })).status, 403);
    data = await ok(receiver, `/tasks/${task.id}/complete`, { expectedVersion: 2 }); assert.equal(data.tasks.find(row => row.id === task.id).status, 'done');
    const history = (await doctor(`/patients/${maya}/history`)).data.history; assert.ok(history.some(row => row.action === 'teamwork.handover-accepted'));
  } finally { await app.close(); }
});
test('department roster publication preserves a published view until edits are published and notifies staff', async () => {
  const app = await fixture();
  try {
    const manager = await app.as('demo-andres'), member = await app.as('demo-eleri'), nurse = await app.as('demo-jaana');
    const body = { unitId: 'medicine', userId: 'demo-eleri', start: '2026-12-05T08:00:00+02:00', end: '2026-12-05T20:00:00+02:00', requiredRole: 'doctor', specialty: '', note: 'Day duty' };
    assert.equal((await nurse('/teamwork/roster', 'POST', body)).status, 403);
    let data = await ok(manager, '/teamwork/roster', body); let shift = data.teamwork.shifts.at(-1); assert.equal((await member('/workspace')).data.teamwork.shifts.length, 0);
    data = await ok(manager, '/teamwork/roster/publish', { unitId: 'medicine', month: '2026-12', items: [{ id: shift.id, expectedVersion: shift.version }] }); shift = data.teamwork.shifts.at(-1);
    assert.equal(shift.status, 'Published'); assert.ok((await member('/workspace')).data.teamwork.notices.some(row => row.label === 'Staff schedule published'));
    data = await ok(manager, '/teamwork/roster', { ...body, id: shift.id, expectedVersion: shift.version, end: '2026-12-05T18:00:00+02:00' });
    assert.equal(data.teamwork.shifts.at(-1).status, 'Draft'); assert.equal((await member('/workspace')).data.teamwork.shifts.at(-1).end, shift.end);
    assert.equal((await manager('/teamwork/roster', 'POST', { ...body, start: '2026-12-05T09:00:00+02:00', end: '2026-12-05T14:00:00+02:00' })).status, 409);
  } finally { await app.close(); }
});
test('sick leave proposes a competent available substitute and changes published duty only on acceptance', async () => {
  const app = await fixture();
  try {
    const manager = await app.as('demo-andres'), member = await app.as('demo-eleri'), replacement = await app.as('demo-siim');
    let data = await ok(manager, '/teamwork/roster', { unitId: 'medicine', userId: 'demo-eleri', start: '2026-12-05T08:00:00+02:00', end: '2026-12-05T20:00:00+02:00', requiredRole: 'doctor', specialty: '', note: 'On call' }); let shift = data.teamwork.shifts.at(-1);
    data = await ok(manager, '/teamwork/roster/publish', { unitId: 'medicine', month: '2026-12', items: [{ id: shift.id, expectedVersion: 1 }] });
    data = await ok(member, '/teamwork/absences', { unitId: 'medicine', userId: 'demo-eleri', start: '2026-12-05T00:00:00+02:00', end: '2026-12-06T00:00:00+02:00', reason: 'Sick leave' }); const swap = data.teamwork.swaps.at(-1);
    assert.equal(swap.status, 'Requested');
    assert.equal((await member(`/teamwork/swaps/${swap.id}/propose`, 'POST', { expectedVersion: 1, replacementId: 'demo-jaana' })).status, 409);
    data = await ok(member, `/teamwork/swaps/${swap.id}/propose`, { expectedVersion: 1, replacementId: 'demo-siim' }); assert.equal(data.teamwork.shifts.at(-1).userId, 'demo-eleri');
    data = await ok(replacement, `/teamwork/swaps/${swap.id}/accept`, { expectedVersion: 2 });
    assert.equal(data.teamwork.shifts.at(-1).userId, 'demo-siim'); assert.equal(data.teamwork.shifts.at(-1).replacedUserId, 'demo-eleri');
    assert.equal((await replacement(`/teamwork/roster/${shift.id}/actual`, 'POST', { expectedVersion: 3, hours: 12, note: '' })).status, 409);
  } finally { await app.close(); }
});
test('staff report distinguishes planned hours, recorded actual hours, overtime and missing attendance', async () => {
  const app = await fixture();
  try {
    const manager = await app.as('demo-andres');
    let data = await ok(manager, '/teamwork/roster', { unitId: 'medicine', userId: 'demo-eleri', start: '2026-12-03T08:00:00+02:00', end: '2026-12-03T16:00:00+02:00', requiredRole: 'doctor', specialty: '', note: '' }); const shift = data.teamwork.shifts.at(-1);
    data = await ok(manager, `/teamwork/roster/${shift.id}/actual`, { expectedVersion: 1, hours: 10, note: 'Emergency cover' });
    assert.deepEqual(staffReport(data.teamwork.shifts, 'medicine', '2026-12'), [{ userId: 'demo-eleri', planned: 8, actual: 10, overtime: 2, missingActual: 0 }]);
    data = await ok(manager, '/teamwork/events', { unitId: 'medicine', label: 'Department simulation training', start: '2026-12-07T08:00:00+02:00', end: '2026-12-07T10:00:00+02:00', participantIds: ['demo-eleri'] });
    assert.equal((await manager('/teamwork/roster', 'POST', { unitId: 'medicine', userId: 'demo-eleri', start: '2026-12-07T09:00:00+02:00', end: '2026-12-07T16:00:00+02:00', requiredRole: 'doctor' })).status, 409, 'Published training blocks overlapping duty');
  } finally { await app.close(); }
});
test('counted department amlodipine supply has duplicate guards and pharmacy-only receipt', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), pharmacy = await app.as('demo-apteek');
    let data = await ok(nurse, '/teamwork/stock/orders', { unitId: 'medicine', drugId: 'amlodipine', quantity: 60, note: 'Below minimum' }); const order = data.teamwork.stockOrders.at(-1);
    assert.equal(data.teamwork.stock.find(row => row.drugId === 'amlodipine').quantity, 12);
    assert.equal((await nurse('/teamwork/stock/orders', 'POST', { unitId: 'medicine', drugId: 'amlodipine', quantity: 60 })).status, 409);
    assert.equal((await nurse(`/teamwork/stock/orders/${order.id}/receive`, 'POST', { expectedVersion: 1 })).status, 403);
    data = await ok(pharmacy, `/teamwork/stock/orders/${order.id}/receive`, { expectedVersion: 1 });
    assert.equal(data.teamwork.stock.find(row => row.drugId === 'amlodipine').quantity, 72);
    assert.equal(data.teamwork.stockOrders.at(-1).status, 'Received');
    assert.equal((await pharmacy(`/teamwork/stock/orders/${order.id}/receive`, 'POST', { expectedVersion: 2 })).status, 409);
  } finally { await app.close(); }
});
test('any formulary medicine is counted; doses take stock without blocking; refills and replacements are proposed', async () => {
  assert.deepEqual([reorderQuantity({ quantity: 12, minimum: 20 }), reorderQuantity({ quantity: 12, minimum: 20, maximum: 100 }), reorderQuantity({ quantity: 20, minimum: 20 })], [28, 88, 0]);
  const shelf = [{ unitId: 'medicine', drugId: 'heparin', quantity: 0 }, { unitId: 'medicine', drugId: 'amoxicillin', quantity: 3 }, { unitId: 'medicine', drugId: 'enoxaparin', quantity: 5 }, { unitId: 'surgery', drugId: 'enoxaparin', quantity: 9 }];
  assert.deepEqual(stockReplacements('heparin', shelf, 'medicine'), ['enoxaparin'], 'Same ATC subgroup, own department, in stock');
  assert.deepEqual(stockReplacements('co-amoxiclav', shelf, 'medicine'), ['amoxicillin'], 'Same active ingredient');
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    assert.equal((await nurse('/teamwork/stock', 'POST', { unitId: 'medicine', drugId: 'amlodipine', quantity: 1, minimum: 20, maximum: 10, expectedVersion: 1 })).status, 400, 'Maximum not below minimum');
    let data = await ok(nurse, '/teamwork/stock', { unitId: 'medicine', drugId: 'amlodipine', quantity: 1, minimum: 20, maximum: 60, expectedVersion: 1 });
    assert.deepEqual(['quantity', 'maximum', 'countedBy'].map(key => data.teamwork.stock.find(row => row.drugId === 'amlodipine')[key]), [1, 60, 'Jaana Ilves']);
    data = await ok(nurse, '/teamwork/stock', { unitId: 'medicine', drugId: 'omeprazole', quantity: 30, minimum: 10, maximum: null, expectedVersion: 0 });
    assert.equal(data.teamwork.stock.filter(row => row.unitId === 'medicine').length, 2);
    const give = doseId => ok(nurse, '/doses', { patientId: maya, medicationId: 'med-amlodipine', doseId, action: 'given', time: '2026-12-04T08:00:00.000Z' });
    data = await give('med-amlodipine@2026-12-04T08:00');
    assert.equal(data.teamwork.stock.find(row => row.drugId === 'amlodipine').quantity, 0, 'A given dose takes one unit (Maya is on ward 4B, internal medicine)');
    data = await ok(nurse, '/doses', { patientId: maya, medicationId: 'med-amlodipine', doseId: 'med-amlodipine@2026-12-04T08:00', action: 'planned', reason: 'Recorded on the wrong patient' });
    assert.equal(data.teamwork.stock.find(row => row.drugId === 'amlodipine').quantity, 1, 'Removing the administration returns the unit');
    await ok(nurse, '/teamwork/stock', { unitId: 'medicine', drugId: 'amlodipine', quantity: 0, minimum: 20, maximum: 60, expectedVersion: 4 });
    data = await give('med-amlodipine@2026-12-04T08:00');
    assert.equal(data.teamwork.stock.find(row => row.drugId === 'amlodipine').quantity, 0, 'Out of stock never blocks a dose and never goes negative');
  } finally { await app.close(); }
});


test('consilium retains named participants, configured structured outcome fields and the MDT treatment plan', async () => {
  const app = await fixture();
  try {
    const convener = await app.as('demo-andres'), invited = await app.as('demo-eleri');
    let data = await ok(convener, '/consilia', { patientId: maya, encounterId: 'current', participantIds: ['demo-andres', 'demo-eleri'], at: '2026-12-04T12:00:00+02:00', place: 'Meeting room', question: 'Agree postoperative plan' }); let meeting = data.consilia.at(-1);
    assert.equal((await convener(`/consilia/${meeting.id}/decision`, 'POST', { expectedVersion: 1, plan: 'Plan', fields: {} })).status, 403);
    data = await ok(convener, `/consilia/${meeting.id}/answer`, { expectedVersion: 1, text: 'Ready for staged discharge' });
    data = await ok(invited, `/consilia/${meeting.id}/answer`, { expectedVersion: 2, text: 'Continue wound review' }); meeting = data.consilia.find(row => row.id === meeting.id);
    assert.equal(meeting.status, 'Completed');
    assert.equal((await convener(`/consilia/${meeting.id}/decision`, 'POST', { expectedVersion: 3, plan: 'Staged discharge', fields: {} })).status, 400);
    const definitions = [...data.orderConfig.fields, { label: 'Review interval (days)', form: 'MDT decision', type: 'Number', required: 'Yes' }];
    data = await ok(convener, '/order-config/fields', { items: definitions, expectedVersion: data.orderConfig.versions.fields });
    data = await ok(convener, `/consilia/${meeting.id}/decision`, { expectedVersion: 3, plan: 'Staged discharge with wound review', fields: { 'Responsible clinical service': 'Internal medicine', 'Review interval (days)': 2 } });
    meeting = data.consilia.find(row => row.id === meeting.id); assert.equal(meeting.decision.fields['Review interval (days)'], 2); assert.equal(meeting.decision.byId, 'demo-andres'); assert.equal(meeting.participants.length, 2);
    assert.ok((await convener(`/patients/${maya}/history`)).data.history.some(row => row.action === 'consilium.decision-recorded'));
  } finally { await app.close(); }
});
test('GS1 expiry preserves lot/serial, validates dates and refuses expired sterile material', async () => {
  const { parseBarcode, draftMaterial, seedConfig } = await import('../ehr/or-icu.js');
  assert.deepEqual(parseBarcode('(01)04012345000031(17)261231(10)LOT-A(21)SER-1'), { gtin: '04012345000031', expiry: '2026-12-31', lot: 'LOT-A', serial: 'SER-1' });
  assert.throws(() => parseBarcode('(01)04012345000031(17)260200'), /calendar day/);
  assert.throws(() => parseBarcode('(01)04012345000031(17)260231'), /calendar day/);
  assert.throws(() => parseBarcode('(01)04012345000031(10)ONE(10)TWO'), /could not be read/);
  const config = seedConfig;
  assert.throws(() => draftMaterial({ source: 'scanner', barcode: '(01)04012345000031(17)251231(10)LOT-A', quantity: 1 }, config), /expired/);
  const item = draftMaterial({ source: 'scanner', barcode: '(01)04012345000031(17)261231(10)LOT-A(21)SER-1', quantity: 1 }, config);
  assert.equal(item.expiry, '2026-12-31'); assert.equal(item.kind, 'Implant'); assert.equal(item.lot, 'LOT-A');
});


test('enrolled study laboratory funding is server-derived and kept separate from insurer invoices and retries', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), outsider = await app.as('demo-rasmus');
    const body = { patientId: leo, encounterId: 'current', testIds: ['crp'], timing: 'now', priority: 'routine', studyId: 'HEART-EE' };
    assert.equal((await doctor('/orders', 'POST', { ...body, patientId: maya })).status, 400, 'No matching enrolment');
    assert.equal((await outsider('/orders', 'POST', body)).status, 403, 'Ordinary care access does not confer study funding rights');
    assert.equal((await doctor('/orders', 'POST', { ...body, sponsorPayerId: 'payer-hif' })).status, 400, 'The client cannot choose a sponsor identity');
    let data = await ok(doctor, '/orders', body); const order = data.orders.at(-1);
    assert.deepEqual([order.studyId, order.sponsorPayerId], ['HEART-EE', 'payer-heart-ee']);
    assert.equal(order.studySponsor, 'Nordic Cardiorenal Trials (demo)');
    data = await ok(doctor, '/orders', { patientId: leo, testIds: ['sodium'], timing: 'now', priority: 'routine' });
    let rows = serviceRows(recordOf(data, leo), 'current', { config: data.admin.config, orders: data.orders });
    assert.equal(rows.find(row => row.studyId).sponsorPayerId, 'payer-heart-ee');
    data = await ok(doctor, '/billing/invoices', { patientId: leo, encounterId: 'current', kind: 'Invoice', payerId: 'payer-heart-ee' });
    const sponsor = data.billing.invoices.at(-1); assert.ok(sponsor.lines.length && sponsor.lines.every(line => line.studyId === 'HEART-EE'));
    data = await ok(doctor, '/billing/invoices', { patientId: leo, encounterId: 'current', kind: 'Invoice', payerId: 'payer-hif', testChannel: true });
    const insurer = data.billing.invoices.at(-1); assert.equal(insurer.status, 'Rejected'); assert.ok(insurer.lines.every(line => !line.studyId));
    data = await ok(doctor, `/billing/invoices/${insurer.id}/retry`, { expectedVersion: insurer.version, reason: 'Correct test-only omitted code' });
    const retry = data.billing.invoices.find(row => row.id === insurer.id); assert.equal(retry.status, 'Issued'); assert.ok(retry.lines.every(line => !line.studyId)); assert.equal(retry.attempts.length, 2);
    assert.equal(data.billing.invoices.filter(row => row.kind === 'Invoice').length, 2, 'One sponsor invoice and one insurer invoice');
  } finally { await app.close(); }
});
test('additional staff calendars and maintenance blocks prevent conflicting procedure reservations', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const body = { patientId: maya, templateId: 'TPL-ELENA-ECHO', start: '2026-12-07T12:00:00+02:00', visitType: 'Procedure', priority: 'Routine', reason: 'Echo with nursing support', staffIds: ['demo-jaana'], confirmWarnings: true };
    let data = await ok(doctor, '/appointments', body); assert.deepEqual(data.outpatient.appointments.at(-1).staffIds, ['demo-jaana']);
    const template = { userId: 'demo-siim', clinic: 'Internal medicine', room: 'Consultation 3', deviceId: null, weekdays: [1], from: '12:00', to: '14:00', slotMinutes: 30, validFrom: '2026-12-07', validTo: '2026-12-07', restriction: null, ruleMode: 'block' };
    data = await ok(doctor, '/calendar/templates', template); const second = data.outpatient.templates.at(-1);
    assert.equal((await doctor('/appointments', 'POST', { ...body, patientId: leo, templateId: second.id })).status, 409, 'One nurse cannot cover two rooms at once');
    data = await ok(doctor, '/calendar/maintenance', { deviceId: 'echo', start: '2026-12-07T13:00:00+02:00', end: '2026-12-07T14:00:00+02:00', note: 'Safety service' }); const maintenance = data.outpatient.blocks.at(-1);
    const refused = await doctor('/appointments', 'POST', { ...body, patientId: leo, start: '2026-12-07T13:00:00+02:00', staffIds: [] }); assert.equal(refused.status, 409); assert.match(refused.data.error, /maintenance/);
    await ok(doctor, `/calendar/blocks/${maintenance.id}/remove`, {});
    assert.equal((await doctor('/appointments', 'POST', { ...body, patientId: leo, start: '2026-12-07T13:00:00+02:00', staffIds: [] })).status, 200);
    data = await ok(doctor, '/calendar/maintenance', { deviceId: 'echo', start: '2026-12-07T12:00:00+02:00', end: '2026-12-07T12:30:00+02:00', note: 'Probe swap' });
    assert.deepEqual(data.outpatient.blocks.at(-1).affectedAppointmentIds, [data.outpatient.appointments.find(item => Date.parse(item.start) === Date.parse(body.start)).id], 'Maintenance over a booking saves and names it for rebooking');
  } finally { await app.close(); }
});


test('linked billing for an unperformed procedure remains pending and cancellation removes it from payable rows', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'); let data = (await doctor('/workspace')).data;
    const serviceId = data.orderConfig.services.find(service => service.label === 'Wound nurse consultation').id;
    data = await ok(doctor, '/service-orders', { patientId: maya, encounterId: 'current', serviceId, priority: 'Routine', plannedAt: null, fields: { 'Wound location': 'Left shin' } }); const order = data.serviceOrders.at(-1);
    data = await ok(doctor, '/billing/services', { patientId: maya, encounterId: 'current', serviceId: 'proc-wound', serviceOrderId: order.id, date: '2026-12-04', quantity: 1, minutes: 25, site: 'central', study: false, data: { 'Wound location': 'Left shin', 'Dressing used': 'Foam' }, comment: 'Provisional procedure accounting' }); const entry = data.billing.stored.at(-1);
    assert.equal(entry.status, 'Pending performance');
    data = await ok(doctor, '/billing/invoices', { patientId: maya, encounterId: 'current', kind: 'Invoice', payerId: 'payer-hif' }); const invoice = data.billing.invoices.at(-1); assert.ok(invoice.lines.every(line => line.id !== entry.id));
    data = await ok(doctor, `/service-orders/${order.id}/cancel`, { expectedVersion: order.version, reason: 'Procedure no longer indicated' });
    const row = serviceRows(recordOf(data), 'current', { config: data.admin.config, stored: data.billing.stored }).find(row => row.id === entry.id);
    assert.equal(row.status, 'Voided'); assert.equal(row.reason, 'Linked procedure order cancelled');
    assert.ok((await doctor(`/patients/${maya}/history`)).data.history.some(row => row.entityId === order.id && row.action === 'service.cancel'));
  } finally { await app.close(); }
});

test('urgent work escalates to the duty doctor only while it is outstanding, and the escalation is their only chart access', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), duty = await app.as('demo-siim');
    // Change the treating service too, so the escalation is the duty doctor's only access.
    const stay = recordOf(await ok(doctor, '/workspace', undefined, 'GET')).encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    await ok(doctor, `/patients/${maya}/encounters/${stay.id}/transfer`, { ward: 'ICU', bed: '1', departmentId: 'intensive-care', previousDepartmentId: 'medicine', reason: 'Transfer of care' });
    await ok(nurse, `/patients/${maya}/access`, { reason: { kind: 'treatment' } });
    const send = urgent => ok(nurse, '/teamwork/messages', { patientId: maya, recipientId: 'demo-andres', text: 'Fictional alert', urgent });
    assert.ok(!(await send(false)).teamwork.messages.at(-1).escalation);
    const urgent = (await send(true)).teamwork.messages.at(-1);
    const task = (await ok(nurse, '/tasks', { patientId: maya, assignedTo: 'demo-andres', label: 'Review', dueAt: '2026-12-04T11:00:00+02:00', priority: 'High' })).tasks.at(-1);
    assert.deepEqual([urgent.escalation.userId, task.escalation.userId], ['demo-siim', 'demo-siim']);
    const load = () => ok(duty, '/workspace', undefined, 'GET');
    const escalated = data => clinicalWorkItems({ state: data, records: data.records, now: data.now }).filter(item => item.escalated).map(item => item.action.sourceId);
    const advance = (clock, expectedVersion) => ok(doctor, '/admin/clock', { mode: 'fixed', now: '2026-12-04T' + clock, expectedVersion }, 'PUT');
    assert.ok(recordOf(await load()).restricted);
    await advance('11:10', 0);
    const due = await load();
    assert.deepEqual(escalated(due), [urgent.id]);
    assert.ok(!recordOf(due).restricted, 'The escalation opens the chart');
    const read = `/teamwork/messages/${urgent.id}/read`;
    assert.equal((await duty(read, 'POST', {})).status, 403, 'Only the recipient marks it read');
    await ok(doctor, read, {});
    assert.ok(recordOf(await load()).restricted, 'Read work no longer escalates');
    await advance('11:31', 1);
    assert.deepEqual(escalated(await load()), [task.id]);
    await ok(doctor, `/tasks/${task.id}/complete`, { expectedVersion: 1, outcome: 'Reviewed' });
    assert.ok(recordOf(await load()).restricted);
  } finally { await app.close(); }
});
