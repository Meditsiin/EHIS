import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { getStaffItems } from '../ehr/staff.js';
import { orderCatalogue, orderSection, orderCatalogues, searchCatalogue, defaultOrderConfig, patientOrders, studiesOf, bookOf, freeTimes, orderSetPlan, repeatOffsets, studyHoursRows, studyHoursVersion, draftServiceOrders } from '../ehr/orders.js';
import { checkCatalogue } from '../ehr/or-icu.js';
import { bedRestriction } from '../ehr/beds.js';
import { addDays, tallinnDate, tallinnTimeToISO, demoNow, setDemoNow, plannedDoses, patientRecords, draftOrder, addOnTests, isCurrentMedication, infusionState, hospitalStop, draftOrderSeries, splitOrderCommand } from '../ehr/model.js';
import { demoPassword } from '../server/ehr-security.mjs';
import { specialtyTasks } from '../ehr/specialties.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';
const today = tallinnDate(demoNow), tomorrow = addDays(today, 1);
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-orders-'));
  const databasePath = path.join(directory, 'ehr');
  let api = createEhrApi({ databasePath });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function as(userId) {
    let cookie;
    const request = async (route, method = 'GET', body, role = 'clinician') => {
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': role, ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    await request('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
    if (userId !== 'demo-andres') assert.equal((await request('/session', 'POST', { userId, password: demoPassword })).status, 200);
    return request;
  }
  return { as, databasePath, restart() { api.close(); api = createEhrApi({ databasePath }); }, async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}
const service = (data, label) => data.orderConfig.services.find(item => item.label === label);
const slot = (data, label, day = tomorrow) => freeTimes(studiesOf(data.orderConfig).find(item => item.label === label), day, bookOf(data))[0];
const orderData = data => ({ records: data.records, orders: data.orders, staffUpdates: data.staffUpdates, imagingOrders: data.imagingOrders, referrals: data.referrals, operations: data.orIcu.operations, appointments: data.outpatient.appointments, serviceOrders: data.serviceOrders, consilia: data.consilia, bedBookings: data.bedBookings });

test('CVC insertion is an operating-room request even with an older saved port study', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), radiologist = await app.as('demo-indrek');
    const { orderConfig: config, orIcu } = (await doctor('/workspace')).data;
    const services = orIcu.config.services.map(item => item.id === 'cvc' ? { ...item, category: 'Anaesthesia procedure' } : item);
    const oldList = await doctor('/or/config/services', 'POST', { items: services, expectedVersion: orIcu.config.versions.services });
    assert.equal(oldList.status, 200, oldList.data.error);
    const items = config.imaging.map(item => item.id === 'imaging-port-insertion'
      ? { ...item, label: 'Implanted port or central venous catheter insertion', minutes: 50 } : item);
    const saved = await radiologist('/order-config/imaging', 'POST', { items, expectedVersion: config.versions.imaging }, 'radiology');
    assert.equal(saved.status, 200, saved.data.error);
    app.restart();
    const data = (await doctor('/workspace')).data;
    const port = data.orderConfig.imaging.find(item => item.id === 'imaging-port-insertion');
    assert.equal(port.label, 'Implanted port insertion');
    assert.equal(port.minutes, 50);
    const request = { patientId: maya, encounterId: 'current', serviceId: 'cvc', priority: 'Elective', urgency: null,
      surgeonId: null, desiredDate: tomorrow, indication: 'Demo', isolation: false, diagnosisCode: null };
    const result = await doctor('/operations', 'POST', request);
    assert.equal(result.status, 200, result.data.error);
    const op = result.data.orIcu.operations.find(item => item.serviceId === 'cvc' && item.patientId === maya);
    assert.equal(op.category, 'Operation');
    assert.equal(result.data.imagingOrders.length, data.imagingOrders.length);
  } finally { await app.close(); }
});

test('shared room scheduling enforces mixed durations, gaps and day exceptions across orders', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const data = (await doctor('/workspace')).data, config = data.orderConfig;
    const target = { roomId: 'room-endoscopy', date: tomorrow };
    const at = clock => new Date(tallinnTimeToISO(`${tomorrow}T${clock}`)).toISOString();
    const settings = { items: config.rooms.map(room => ({ ...room, gap: 10 })), expectedVersion: config.versions.rooms };
    assert.equal((await nurse('/order-config/rooms', 'POST', settings)).status, 403);
    assert.equal((await doctor('/order-config/rooms', 'POST', { ...settings, items: [{ ...settings.items[0], gap: -1 }] })).status, 400);
    const updated = await doctor('/order-config/rooms', 'POST', settings);
    assert.equal(updated.status, 200, updated.data.error);
    const services = [...config.services, { label: 'Short demo procedure', specialty: 'Internal medicine', filler: 'Doctor', minutes: 15, approval: 'Not needed', roomId: target.roomId }];
    const saved = await doctor('/order-config/services', 'POST', { items: services, expectedVersion: config.versions.services });
    assert.equal(saved.status, 200, saved.data.error);
    const serviceId = saved.data.orderConfig.services.at(-1).id;
    const periods = [{ from: '08:00', to: '12:00' }, { from: '17:00', to: '18:00' }];
    const blocks = [{ from: '10:00', to: '10:15' }];
    const hours = { ...target, periods, blocks, expectedVersion: studyHoursVersion(data.studySlots, target) };
    assert.equal((await nurse('/study-hours', 'POST', hours)).status, 403);
    for (const invalid of [{ studyId: serviceId }, { roomId: 'missing' }, { blocks: [{ from: '11:00', to: '10:00' }] }, { blocks: null }]) {
      assert.equal((await doctor('/study-hours', 'POST', { ...hours, ...invalid })).status, 400);
    }
    assert.equal((await doctor('/study-hours', 'POST', { ...hours, blocks: [...blocks, ...blocks] })).status, 409);
    const opened = await doctor('/study-hours', 'POST', hours);
    assert.equal(opened.status, 200, opened.data.error);
    const stale = await doctor('/study-hours', 'POST', hours);
    assert.equal(stale.status, 409);
    assert.deepEqual(stale.data.current.blocks, blocks);
    const base = { patientId: maya, encounterId: 'current', priority: 'Routine' };
    const exam = { ...base, serviceId: 'services-gastroscopy', fields: { 'Anticoagulant or antiplatelet medicine in use': false } };
    const short = await doctor('/service-orders', 'POST', { ...base, serviceId, plannedAt: at('08:00'), fields: {} });
    assert.equal(short.status, 200, short.data.error);
    const roomTimes = (workspace, id) => freeTimes(studiesOf(workspace.orderConfig).find(row => row.id === id), tomorrow, bookOf(workspace));
    assert.equal(roomTimes(short.data, exam.serviceId)[0], at('08:25'));
    assert.equal((await doctor('/service-orders', 'POST', { ...exam, plannedAt: at('08:20') })).status, 409);
    const booked = await doctor('/service-orders', 'POST', { ...exam, plannedAt: at('08:25') });
    assert.equal(booked.status, 200, booked.data.error);
    assert.equal((await doctor('/service-orders', 'POST', { ...exam, plannedAt: at('09:35') })).status, 400);
    assert.equal((await doctor('/service-orders', 'POST', { ...exam, priority: 'Urgent', plannedAt: at('09:35') })).status, 409);
    app.restart();
    const restored = (await doctor('/workspace')).data;
    const starts = roomTimes(restored, exam.serviceId);
    assert.equal(starts[0], at('09:05'));
    assert.ok(starts.includes(at('09:30')) && starts.includes(at('10:15')) && starts.includes(at('17:30')));
    assert.equal(roomTimes(restored, 'services-colonoscopy')[0], at('10:15'));
    const moved = await doctor('/order-config/services', 'POST', { items: restored.orderConfig.services.map(item => item.id === serviceId ? { ...item, roomId: '' } : item), expectedVersion: restored.orderConfig.versions.services });
    assert.equal(moved.status, 409);
  } finally { await app.close(); }
});

test('ward fasting confirmation belongs to the booked endoscopy and is cleared by rescheduling', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), student = await app.as('demo-kai'), other = await app.as('demo-toomas');
    const data = (await doctor('/workspace')).data;
    const base = { patientId: maya, encounterId: 'current', priority: 'Routine' };
    const times = freeTimes(studiesOf(data.orderConfig).find(item => item.id === 'services-gastroscopy'), tomorrow, bookOf(data));
    const requested = await doctor('/service-orders', 'POST', { ...base, serviceId: 'services-gastroscopy', plannedAt: times[1], fields: { 'Anticoagulant or antiplatelet medicine in use': false } });
    assert.equal(requested.status, 200);
    const order = requested.data.serviceOrders.at(-1), url = '/service-orders/' + order.id;
    const confirm = { done: true, expectedVersion: 1 };
    for (const denied of [student, other]) assert.equal((await denied(url + '/fasting', 'POST', confirm)).status, 403);
    assert.equal((await nurse(url + '/fasting', 'POST', { ...confirm, done: 'true' })).status, 400);
    const saved = await nurse(url + '/fasting', 'POST', confirm);
    assert.equal(saved.status, 200, saved.data.error);
    assert.equal(saved.data.serviceOrders.find(item => item.id === order.id).fasting.userId, 'demo-jaana');
    assert.equal((await nurse(url + '/fasting', 'POST', confirm)).status, 409);
    const moved = await doctor(url + '/schedule', 'POST', { expectedVersion: 2, plannedAt: times[2] });
    assert.equal(moved.status, 200);
    assert.equal(moved.data.serviceOrders.find(item => item.id === order.id).fasting, null);
    const ecg = await doctor('/service-orders', 'POST', { ...base, serviceId: service(data, 'ECG').id, plannedAt: null, fields: {} });
    assert.equal((await nurse('/service-orders/' + ecg.data.serviceOrders.at(-1).id + '/fasting', 'POST', confirm)).status, 400);
  } finally { await app.close(); }
});

test('national study, procedure and operation requests survive a restart without expanding local catalogues', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const data = (await doctor('/workspace')).data;
    const base = { patientId: maya, encounterId: 'current', fields: {} };
    const study = studiesOf(data.orderConfig).find(item => item.id === 'tk-6301');
    const plannedAt = freeTimes(study, tomorrow, bookOf(data))[0];
    assert.ok(plannedAt);
    const service = await doctor('/service-orders', 'POST', { ...base, serviceId: study.id, priority: 'Routine', plannedAt });
    assert.equal(service.status, 200, service.data.error);
    assert.ok(!freeTimes(study, tomorrow, bookOf(service.data)).includes(plannedAt));
    const exam = { ...base, studyId: 'tehik-MPG.AI.DG.JD', priority: 'Routine', contrast: false, scheduledAt: null, question: 'Demo' };
    assert.equal((await doctor('/imaging-orders', 'POST', { ...exam, contrast: true })).status, 400);
    const image = await doctor('/imaging-orders', 'POST', exam);
    assert.equal(image.status, 200, image.data.error);
    assert.equal(image.data.imagingOrders.at(-1).procedureCode, 'MPG.AI.DG.JD');
    const request = { ...base, priority: 'Elective', urgency: null, surgeonId: null, desiredDate: tomorrow, indication: 'Demo', isolation: false, diagnosisCode: null };
    for (const serviceId of ['ncsp-JEA10', 'tk-10901']) {
      const response = await doctor('/operations', 'POST', { ...request, serviceId });
      assert.equal(response.status, 200, response.data.error);
    }
    const billed = await doctor('/billing/services', 'POST', { patientId: maya, encounterId: 'current', serviceId: 'tk-7551', date: today, quantity: 1, minutes: 30, site: 'central', study: false, data: {}, comment: '' });
    assert.equal(billed.status, 200, billed.data.error);
    assert.ok(billed.data.billing.stored.some(row => row.codes[0] === '7551' && row.price === 75.76));
    app.restart();
    const saved = (await doctor('/workspace')).data;
    assert.ok(saved.orIcu.operations.some(item => item.ncsp === 'JEA10' && !item.hif));
    assert.ok(saved.orIcu.operations.some(item => item.hif === '10901' && !item.ncsp));
    assert.ok(saved.serviceOrders.some(item => item.serviceId === study.id));
    assert.ok(saved.imagingOrders.some(item => item.studyId === exam.studyId));
    assert.equal(saved.orderConfig.services.length, defaultOrderConfig.services.length);
  } finally { await app.close(); }
});

test('daily machine hours atomically replace intervals, keep breaks and bookings, and reject stale edits', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres'), rad = await app.as('demo-indrek'), nurse = await app.as('demo-jaana');
    const date = addDays(today, 2), machineId = 'machine-mr-15', target = { machineId, date };
    const at = clock => new Date(tallinnTimeToISO(`${date}T${clock}`)).toISOString();
    let data = (await admin('/workspace')).data;
    const study = studiesOf(data.orderConfig).find(item => item.id === 'imaging-mr');
    const expectedVersion = studyHoursVersion(data.studySlots, target);
    const periods = [{ from: '08:00', to: '10:00' }, { from: '14:00', to: '16:00' }];
    const original = studyHoursRows(data.studySlots, target);
    assert.ok(original.some(row => row.status === 'Open' && row.from === '08:00' && row.to === '16:00'));
    let response = await admin('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', studyId: study.id, modality: 'mr', region: 'head', contrast: false, priority: 'Routine', question: 'Existing scanner booking before changing hours.', scheduledAt: at('11:00'), machineId, fields: { 'Pacemaker or ICD': false, 'Other implants': false, 'Metal fragments': false, Claustrophobia: false } });
    assert.equal(response.status, 200);
    const booked = response.data.imagingOrders.at(-1);
    const body = { ...target, periods, expectedVersion };
    assert.equal((await nurse('/study-hours', 'POST', body)).status, 403);
    assert.equal((await admin('/study-hours', 'POST', { ...body, periods: [periods[0], { from: '14:00', to: '13:00' }] })).status, 400);
    assert.deepEqual(studyHoursRows((await admin('/workspace')).data.studySlots, target), original, 'An invalid later interval does not close or partially replace the day');
    assert.equal((await rad('/study-hours', 'POST', { ...body, periods: [{ from: '08:00', to: '11:00' }, { from: '10:00', to: '12:00' }] }, 'radiology')).status, 409);
    response = await admin('/study-hours', 'POST', body);
    assert.equal(response.status, 200, response.data.error);
    data = response.data;
    assert.equal(data.currentUser.baseRoles.includes('radiologist'), false, 'An administrator configures hours without acquiring a clinical workspace');
    assert.deepEqual(studyHoursRows(data.studySlots, target).filter(row => row.status === 'Open').map(({ from, to }) => ({ from, to })), periods);
    assert.equal(data.imagingOrders.find(row => row.id === booked.id).scheduledAt, at('11:00'), 'Hours changes preserve existing appointments in the new break');
    const times = freeTimes(study, date, bookOf(data), null, machineId);
    assert.ok(times.includes(at('09:20')) && times.includes(at('14:00')) && times.includes(at('15:20')));
    assert.ok(!times.includes(at('09:25')) && !times.includes(at('10:00')) && !times.includes(at('12:00')), 'An examination cannot span or start inside the break');
    assert.ok(freeTimes(study, date, bookOf(data), null, 'machine-mr-3').includes(at('12:00')), 'Other scanners retain their hours');
    response = await rad('/study-hours', 'POST', { ...body, periods: [{ from: '08:00', to: '16:00' }] }, 'radiology');
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'version_conflict');
    assert.deepEqual(response.data.current.periods, periods);
    assert.equal(response.data.current.expectedVersion, studyHoursVersion(data.studySlots, target));
    const savedVersion = response.data.current.expectedVersion;
    response = await rad('/study-hours', 'POST', { ...target, periods: [], expectedVersion: savedVersion }, 'radiology');
    assert.equal(response.status, 200);
    assert.deepEqual(freeTimes(study, date, bookOf(response.data), null, machineId), []);
    assert.equal(response.data.imagingOrders.find(row => row.id === booked.id).scheduledAt, at('11:00'));

    const fallbackDate = addDays(today, 60), fallback = { machineId, date: fallbackDate };
    response = await rad('/study-slots', 'POST', { studyId: study.id, date: fallbackDate, from: '08:00', to: '16:00' }, 'radiology');
    assert.equal(response.status, 200);
    assert.ok(freeTimes(study, fallbackDate, bookOf(response.data), null, machineId).length, 'Legacy study hours remain usable before an explicit machine exception');
    response = await admin('/study-hours', 'POST', { ...fallback, periods: [], expectedVersion: studyHoursVersion(response.data.studySlots, fallback) });
    assert.equal(response.status, 200);
    assert.deepEqual(freeTimes(study, fallbackDate, bookOf(response.data), null, machineId), [], 'A newly closed machine day cannot reopen through the legacy fallback');
    app.restart();
    data = (await admin('/workspace')).data;
    assert.deepEqual(freeTimes(study, fallbackDate, bookOf(data), null, machineId), [], 'Closed-day exceptions survive restart');
  } finally { await app.close(); }
});

test('preparation sheets retain order and template provenance in the local demo outbox', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    let response = await doctor('/orders', 'POST', { patientId: maya, panelId: 'crp', timing: 'now', priority: 'routine' });
    const order = response.data.orders.at(-1), template = response.data.orderConfig.forms.find(item => item.signer === 'Not signed');
    const body = { patientId: maya, kind: 'laboratory', orderId: order.id, templateId: template.id };
    response = await doctor('/order-instructions/send', 'POST', body);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const guide = response.data.outbox.at(-1);
    assert.equal(guide.orderId, order.id);
    assert.equal(guide.templateId, template.id);
    assert.equal(guide.status, 'Not sent (demo)');
    assert.match(guide.text, /Maya Bennett/);
    assert.equal(response.data.orderGuides.at(-1).version, 1);
    assert.equal(response.data.orderGuides.at(-1).instructions, guide.instructions);
    response = await doctor('/order-instructions/send', 'POST', { ...body, label: 'Forged label', instructions: 'Reviewed for Maya: drink clear water.\nBring the current medicine list.' });
    const reviewed = response.data.orderGuides.at(-1);
    assert.equal(reviewed.label, order.label, 'The order label is server-derived even for reviewed text');
    assert.equal(reviewed.guideLabel, template.label);
    assert.equal(reviewed.instructions, 'Reviewed for Maya: drink clear water.\nBring the current medicine list.');
    assert.equal(reviewed.text, `${order.label}: ${reviewed.instructions}`);
    for (const instructions of ['', null, 42, 'x'.repeat(4001), 'unsafe\u0000text']) assert.equal((await doctor('/order-instructions/send', 'POST', { ...body, instructions })).status, 400);
    assert.equal((await doctor('/order-instructions/send', 'POST', { ...body, patientId: leo })).status, 404);
    assert.equal((await doctor('/order-instructions/send', 'POST', { ...body, templateId: 'forms-refusal-of-treatment' })).status, 400);
  } finally { await app.close(); }
});

test('preparation guides retain reviewed revisions and soft removal across restarts, rejecting stale edits', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    let response = await doctor('/orders', 'POST', { patientId: maya, panelId: 'crp', timing: 'now', priority: 'routine' });
    const order = response.data.orders.at(-1), template = response.data.orderConfig.forms.find(item => item.signer === 'Not signed');
    response = await doctor('/order-instructions/send', 'POST', { patientId: maya, kind: 'laboratory', orderId: order.id, templateId: template.id, instructions: 'Original reviewed instructions.' });
    const original = response.data.orderGuides.at(-1), route = `/order-instructions/${original.id}`;
    assert.equal((await doctor(`${route}/update`, 'POST', { patientId: leo, expectedVersion: 1, instructions: 'Wrong patient.' })).status, 404);
    assert.equal((await doctor(`${route}/update`, 'POST', { patientId: maya, expectedVersion: 1, instructions: 'Move guide.', orderId: 'other' })).status, 400);
    assert.equal((await doctor(`${route}/update`, 'POST', { patientId: maya, instructions: 'No reviewed version.' })).status, 409);
    for (const instructions of ['', null, 'x'.repeat(4001)]) assert.equal((await doctor(`${route}/update`, 'POST', { patientId: maya, expectedVersion: 1, instructions })).status, 400);
    response = await doctor(`${route}/update`, 'POST', { patientId: maya, expectedVersion: 1, instructions: 'Amended reviewed instructions.' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const updated = response.data.orderGuides.find(item => item.id === original.id);
    assert.equal(updated.version, 2);
    assert.equal(updated.instructions, 'Amended reviewed instructions.');
    assert.equal(updated.updatedBy, response.data.currentUser.name);
    assert.deepEqual(updated.history.map(item => [item.version, item.action, item.instructions]), [[1, 'Attached', original.instructions], [2, 'Updated', updated.instructions]]);
    const stale = await doctor(`${route}/update`, 'POST', { patientId: maya, expectedVersion: 1, instructions: 'Stale edit.' });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.currentVersion, 2);
    assert.equal((await doctor(`${route}/remove`, 'POST', { patientId: maya, expectedVersion: 1 })).status, 409);
    app.restart();
    assert.deepEqual((await doctor('/workspace')).data.orderGuides.find(item => item.id === original.id), updated);
    response = await doctor(`${route}/remove`, 'POST', { patientId: maya, expectedVersion: 2 });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const removed = response.data.orderGuides.find(item => item.id === original.id);
    assert.equal(removed.version, 3);
    assert.ok(removed.removedAt);
    assert.equal(removed.removedBy, response.data.currentUser.name);
    assert.equal(removed.instructions, updated.instructions);
    assert.equal(removed.history.at(-1).action, 'Removed');
    assert.equal(response.data.outbox.find(item => item.id === original.id).status, 'Cancelled', 'Removal retains and cancels the queued notification');
    assert.equal(removed.history[0].status, 'Not sent (demo)');
    assert.equal(removed.history.at(-1).status, 'Cancelled');
    assert.equal((await doctor(`${route}/update`, 'POST', { patientId: maya, expectedVersion: 3, instructions: 'Resurrect removed guide.' })).status, 409);
    assert.equal((await doctor(`${route}/remove`, 'POST', { patientId: maya, expectedVersion: 3 })).status, 409);
    app.restart();
    assert.deepEqual((await doctor('/workspace')).data.orderGuides.find(item => item.id === original.id), removed);
    const audit = (await doctor(`/admin/audit?patient=${maya}`)).data.entries;
    assert.ok(audit.some(entry => entry.action === 'order-guide.updated' && entry.before.instructions === original.instructions && entry.after.instructions === updated.instructions));
    assert.ok(audit.some(entry => entry.action === 'order-guide.removed' && entry.after.removedAt));
  } finally { await app.close(); }
});

test('preparation guide projection is chart-scoped without exposing the notification outbox', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), noraDoctor = await app.as('demo-eleri'), nurse = await app.as('demo-jaana'), resident = await app.as('demo-rasmus');
    const create = async (request, patientId) => {
      const { data } = await request('/orders', 'POST', { patientId, panelId: 'crp', timing: 'now', priority: 'routine' });
      const order = data.orders.at(-1), template = data.orderConfig.forms.find(item => item.signer === 'Not signed');
      const response = await request('/order-instructions/send', 'POST', { patientId, kind: 'laboratory', orderId: order.id, templateId: template.id, instructions: `Private instructions for ${patientId}.` });
      assert.equal(response.status, 200, JSON.stringify(response.data));
      return response.data.orderGuides.at(-1);
    };
    const own = await create(doctor, maya), hidden = await create(noraDoctor, nora);
    assert.equal((await doctor('/order-instructions/send', 'POST', { patientId: maya, label: 'Catalogue instruction', instructions: 'Unlinked notification only.' })).status, 200);
    const data = (await nurse('/workspace')).data;
    assert.equal(data.outbox, undefined);
    assert.deepEqual(data.orderGuides.map(item => item.id), [own.id], 'Only attached guides of readable charts are projected');
    assert.equal((await doctor('/workspace')).data.orderGuides.some(item => item.id === hidden.id), false);
    assert.equal((await doctor(`/order-instructions/${hidden.id}/update`, 'POST', { patientId: nora, expectedVersion: 1, instructions: 'Unreadable chart.' })).status, 403);
    assert.equal((await doctor(`/order-instructions/${hidden.id}/remove`, 'POST', { patientId: maya, expectedVersion: 1 })).status, 404, 'A readable patient cannot be used to address another chart guide');
    assert.equal((await nurse('/order-instructions/send', 'POST', { patientId: maya, kind: own.kind, orderId: own.orderId, templateId: own.templateId, instructions: 'Unauthorized.' })).status, 403);
    for (const action of ['update', 'remove']) assert.equal((await nurse(`/order-instructions/${own.id}/${action}`, 'POST', { patientId: maya, expectedVersion: 1, ...(action === 'update' ? { instructions: 'Unauthorized.' } : {}) })).status, 403);
    assert.equal((await resident(`/order-instructions/${own.id}/update`, 'POST', { patientId: maya, expectedVersion: 1, instructions: 'Reviewed by a resident.' })).status, 200);
  } finally { await app.close(); }
});

test('legacy preparation guides recover the exact body and retain the original revision on editing', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    let response = await doctor('/orders', 'POST', { patientId: maya, panelId: 'crp', timing: 'now', priority: 'routine' });
    const order = response.data.orders.at(-1), template = response.data.orderConfig.forms.find(item => item.signer === 'Not signed');
    response = await doctor('/order-instructions/send', 'POST', { patientId: maya, kind: 'laboratory', orderId: order.id, templateId: template.id, instructions: 'Original legacy body: keep this colon.' });
    const guide = response.data.orderGuides.at(-1), { label, instructions, version, history, ...legacy } = guide;
    const legacyLabel = 'Custom order: CRP';
    legacy.text = `${legacyLabel}: ${instructions}`;
    const db = new PostgresDatabase(app.databasePath);
    try {
      db.prepare('UPDATE notification_outbox SET data=? WHERE id=?').run(JSON.stringify(legacy), guide.id);
      db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify({ ...order, label: legacyLabel }), order.id);
    } finally { db.close(); }
    app.restart();
    const loaded = (await doctor('/workspace')).data.orderGuides.find(item => item.id === guide.id);
    assert.equal(loaded.instructions, instructions);
    assert.equal(loaded.version, 1);
    response = await doctor(`/order-instructions/${guide.id}/update`, 'POST', { patientId: maya, expectedVersion: 1, instructions: 'New body.' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const updated = response.data.orderGuides.find(item => item.id === guide.id);
    assert.equal(updated.history[0].instructions, instructions);
    assert.equal(updated.history[0].text, legacy.text);
  } finally { await app.close(); }
});

test('reused orders keep server-derived patient-scoped provenance and recorded workflow history', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    let response = await doctor('/orders', 'POST', { patientId: maya, testIds: ['crp'], timing: 'now', priority: 'routine' });
    const source = response.data.orders.at(-1), body = { patientId: maya, testIds: ['creatinine'], timing: 'tomorrow', priority: 'routine', sourceOrderId: source.id, reuseReviewed: true };
    assert.equal((await doctor('/orders', 'POST', { ...body, patientId: leo })).status, 400);
    assert.equal((await doctor('/orders', 'POST', { ...body, sourceOrderId: 'missing' })).status, 400);
    assert.equal((await doctor('/orders', 'POST', { ...body, reuseReviewed: false })).status, 400);
    response = await doctor('/orders', 'POST', body);
    assert.equal(response.status, 200);
    const copied = response.data.orders.at(-1);
    assert.deepEqual(copied.reusedFrom, { kind: 'laboratory', id: source.id, label: source.label, at: source.createdAt, by: source.requester });
    assert.equal(copied.reuseReviewedBy, 'Andres Mägi');
    const workId = `order:${maya}:${source.id}`;
    await doctor('/staff', 'POST', { id: workId, patientId: maya, role: 'laboratory', status: 'Collected' });
    for (const status of ['Specimen received', 'In progress']) assert.equal((await lab('/staff', 'POST', { id: workId, patientId: maya, role: 'laboratory', status }, 'laboratory')).status, 200);
    response = await lab(`/lab-results/${encodeURIComponent(workId)}/release`, 'POST', { patientId: maya, values: { crp: 4 }, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.staffUpdates.find(item => item.id === workId).history.map(item => item.status), ['Collected', 'Specimen received', 'In progress', 'Released']);
    const initial = (await doctor('/workspace')).data;
    const study = studiesOf(initial.orderConfig).find(item => item.kind === 'imaging' && item.modality === 'Ultrasound');
    const imagingRequest = { patientId: maya, encounterId: 'current', studyId: study.id, region: 'abdomen', contrast: false, priority: 'Routine', question: 'Review the prior imaging indication.', scheduledAt: null, fields: {} };
    const firstImaging = await doctor('/imaging-orders', 'POST', imagingRequest);
    assert.equal(firstImaging.status, 200, firstImaging.data.error);
    const imagingSource = firstImaging.data.imagingOrders.at(-1), imagingBody = { ...imagingRequest, sourceOrderId: imagingSource.id, reuseReviewed: true };
    assert.equal((await doctor('/imaging-orders', 'POST', { ...imagingBody, patientId: leo })).status, 400);
    response = await doctor('/imaging-orders', 'POST', imagingBody);
    assert.equal(response.status, 200, response.data.error);
    const imagingCopy = response.data.imagingOrders.at(-1);
    assert.deepEqual(imagingCopy.reusedFrom, { kind: 'imaging', id: imagingSource.id, label: imagingSource.label, at: imagingSource.createdAt || null, by: imagingSource.requester });
    app.restart();
    const reloaded = (await doctor('/workspace')).data;
    assert.deepEqual(reloaded.orders.find(item => item.id === copied.id).reusedFrom, copied.reusedFrom);
    assert.deepEqual(reloaded.imagingOrders.find(item => item.id === imagingCopy.id).reusedFrom, imagingCopy.reusedFrom);
  } finally { await app.close(); }
});

test('performing staff schedule waiting procedures, prevent races, and manage persistent daily slots', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jamie = await app.as('demo-jaana');
    let data = (await alex('/workspace')).data;
    const study = studiesOf(data.orderConfig).find(item => item.label === 'Gastroscopy');
    const body = { patientId: maya, encounterId: 'current', serviceId: study.id, priority: 'Routine', plannedAt: null, fields: { 'Anticoagulant or antiplatelet medicine in use': false } };
    assert.equal((await alex('/service-orders', 'POST', { ...body, fields: {} })).status, 400);
    assert.equal((await alex('/service-orders', 'POST', { ...body, plannedAt: undefined })).status, 400, 'Untimed requests use explicit null');
    const first = await alex('/service-orders', 'POST', body), second = await alex('/service-orders', 'POST', body);
    assert.equal(first.status, 200);
    const ids = second.data.serviceOrders.map(item => item.id);
    assert.equal(second.data.serviceOrders[0].fields['Anticoagulant or antiplatelet medicine in use'], false);
    assert.equal((await jamie(`/service-orders/${ids[0]}/schedule`, 'POST', { expectedVersion: 1, plannedAt: slot(data, 'Gastroscopy') })).status, 403);
    assert.equal((await alex(`/service-orders/${ids[0]}/accept`, 'POST', { expectedVersion: 1 })).status, 200);
    assert.equal((await alex(`/service-orders/${ids[0]}/done`, 'POST', { expectedVersion: 2 })).status, 409, 'Untimed procedures cannot be completed');
    assert.equal((await alex(`/service-orders/${ids[0]}/status`, 'POST', { expectedVersion: 2, status: 'In progress' })).status, 409);
    const time = slot(data, 'Gastroscopy');
    const raced = await Promise.all(ids.map((id, index) => alex(`/service-orders/${id}/schedule`, 'POST', { expectedVersion: index ? 1 : 2, plannedAt: time })));
    assert.deepEqual(raced.map(item => item.status).sort(), [200, 409], 'A free time can be assigned only once');
    data = (await alex('/workspace')).data;
    const scheduled = data.serviceOrders.find(item => item.plannedAt === time), waiting = data.serviceOrders.find(item => !item.plannedAt);
    assert.equal((await alex(`/service-orders/${scheduled.id}/schedule`, 'POST', { expectedVersion: 1, plannedAt: null })).data.code, 'version_conflict');
    const seedSlot = data.studySlots.find(item => item.studyId === study.id && item.date === tomorrow && item.status === 'Open');
    assert.equal((await alex(`/study-slots/${seedSlot.id}/close`, 'POST', {})).status, 200);
    assert.equal((await alex('/service-orders', 'POST', { ...body, plannedAt: time })).status, 400, 'Closed hours accept no new bookings');
    assert.equal((await alex('/workspace')).data.serviceOrders.find(item => item.id === scheduled.id).plannedAt, time, 'Closing hours preserves booked orders');
    app.restart();
    data = (await alex('/workspace')).data;
    assert.equal(data.studySlots.find(item => item.id === seedSlot.id).status, 'Closed');
    assert.equal(data.serviceOrders.find(item => item.id === scheduled.id).version, scheduled.version);
    const laterDay = addDays(today, 50), opening = { studyId: study.id, date: laterDay, from: '08:00', to: '10:00' };
    assert.equal((await jamie('/study-slots', 'POST', opening)).status, 403);
    const opened = await alex('/study-slots', 'POST', opening);
    assert.equal(opened.status, 200);
    assert.equal((await alex('/study-slots', 'POST', opening)).status, 409, 'Opening hours cannot overlap');
    const next = slot(opened.data, 'Gastroscopy', laterDay);
    assert.equal((await alex(`/service-orders/${waiting.id}/schedule`, 'POST', { expectedVersion: waiting.version, plannedAt: next })).status, 200);
    let config = (await alex('/workspace')).data.orderConfig;
    assert.equal((await alex('/order-config/services', 'POST', { expectedVersion: config.versions.services, items: config.services.map(item => item.id === study.id ? { ...item, minutes: 45 } : item) })).status, 409, 'Existing orders keep their duration and identity');
    assert.equal((await alex(`/service-orders/${scheduled.id}/schedule`, 'POST', { expectedVersion: scheduled.version, plannedAt: null })).status, 200, 'A scheduled order can return to the waiting list');
    const cancelled = await alex(`/service-orders/${waiting.id}/cancel`, 'POST', { expectedVersion: waiting.version + 1, reason: 'No longer needed' });
    assert.equal(cancelled.status, 200);
    assert.ok(freeTimes(study, laterDay, bookOf(cancelled.data)).includes(next), 'Cancellation frees the booked time');
    assert.equal((await alex(`/service-orders/${waiting.id}/schedule`, 'POST', { expectedVersion: waiting.version + 2, plannedAt: next })).status, 409, 'Closed requests cannot be rescheduled');
    const reset = await alex('/reset', 'POST', { reason: 'Restore study scheduling fixtures' });
    assert.equal(reset.data.studySlots.find(item => item.id === seedSlot.id).status, 'Open');
    assert.equal(reset.data.studySlots.some(item => item.date === laterDay), false);
    assert.deepEqual(reset.data.serviceOrders, []);
  } finally { await app.close(); }
});

test('performing units edit their study catalogues and questions without modifying another unit', async () => {
  const app = await fixture();
  try {
    const jordan = await app.as('demo-indrek'), sam = await app.as('demo-siim'), jamie = await app.as('demo-jaana');
    let config = (await jordan('/workspace')).data.orderConfig;
    const images = [...config.imaging, { label: 'CT-guided drainage', modality: 'CT', minutes: 60 }];
    assert.equal((await jamie('/order-config/imaging', 'POST', { expectedVersion: 0, items: images })).status, 403);
    let response = await jordan('/order-config/imaging', 'POST', { expectedVersion: 0, items: images }, 'radiology');
    assert.equal(response.status, 200);
    config = response.data.orderConfig;
    const question = { label: 'Drainage site', form: 'CT-guided drainage', type: 'Text', required: 'Yes' };
    assert.equal((await jordan('/order-config/fields', 'POST', { expectedVersion: 0, items: [...config.fields, question] }, 'radiology')).status, 200);
    config = (await jordan('/workspace')).data.orderConfig;
    const foreign = config.fields.find(item => item.form === 'Haemodialysis');
    assert.equal((await jordan('/order-config/fields', 'POST', { expectedVersion: config.versions.fields, items: config.fields.map(item => item.id === foreign.id ? { ...item, form: 'Radiology · all studies' } : item) }, 'radiology')).status, 403, 'Reparenting cannot remove another unit’s prerequisite');
    assert.equal((await jordan('/order-config/imaging', 'POST', { expectedVersion: config.versions.imaging, items: [...config.imaging, { id: config.services[0].id, label: 'Forged study', modality: 'CT', minutes: 20 }] }, 'radiology')).status, 400, 'Study ids cannot impersonate another catalogue');
    const services = [...config.services, { label: 'Sigmoidoscopy', specialty: 'Endoscopy', filler: 'Doctor', minutes: 30, approval: 'Not needed', instructions: '' }];
    response = await sam('/order-config/services', 'POST', { expectedVersion: config.versions.services, items: services });
    assert.equal(response.status, 200, 'The performing department head maintains the procedure catalogue');
    config = response.data.orderConfig;
    assert.equal((await sam('/order-config/services', 'POST', { expectedVersion: config.versions.services, items: config.services.map(item => item.label === 'ECG' ? { ...item, label: 'Electrocardiogram' } : item) })).status, 409, 'Order-set dependencies survive catalogue edits');
    assert.equal((await sam('/order-config/services', 'POST', { expectedVersion: config.versions.services, items: config.services.map(item => item.label === 'Gastroscopy' ? { ...item, label: 'Upper endoscopy' } : item) })).status, 200, 'Unit-wide questions survive a study rename');
  } finally { await app.close(); }
});

test('imaging catalogues accept hundreds of studies while other catalogue limits stay unchanged', async () => {
  const rows = Array.from({ length: 501 }, (_, index) => ({ label: `Imaging study ${index + 1}`, modality: 'CT', minutes: 20 }));
  const schemas = orderCatalogues(defaultOrderConfig);
  assert.equal(checkCatalogue('imaging', rows.slice(0, 150), schemas).length, 150, 'The shared browser validation accepts a large catalogue');
  assert.equal(checkCatalogue('imaging', rows.slice(0, 500), schemas).length, 500);
  assert.throws(() => checkCatalogue('imaging', rows, schemas), /1 to 500/);
  assert.throws(() => checkCatalogue('statuses', rows.slice(0, 61).map(({ label }) => ({ label })), schemas), /1 to 60/);
  assert.throws(() => checkCatalogue('services', rows.slice(0, 61)), /1 to 60/, 'Operating-room catalogue limits remain unchanged');

  const app = await fixture();
  try {
    const radiologist = await app.as('demo-indrek');
    const config = (await radiologist('/workspace', 'GET', undefined, 'radiology')).data.orderConfig;
    const items = [...config.imaging, ...rows.slice(0, 150 - config.imaging.length)];
    let response = await radiologist('/order-config/imaging', 'POST', { expectedVersion: config.versions.imaging, items }, 'radiology');
    assert.equal(response.status, 200);
    assert.equal(response.data.orderConfig.imaging.length, 150, 'The API saves the same large catalogue');
    const saved = response.data.orderConfig;
    response = await radiologist('/order-config/imaging', 'POST', { expectedVersion: saved.versions.imaging, items: [...saved.imaging, ...rows.slice(150 - config.imaging.length, 501 - config.imaging.length)] }, 'radiology');
    assert.equal(response.status, 400);
    assert.match(response.data.error, /1 to 500/);
    assert.equal((await radiologist('/workspace', 'GET', undefined, 'radiology')).data.orderConfig.imaging.length, 150, 'A refused save retains the current catalogue');
  } finally { await app.close(); }
});

test('the unified catalogue lists every order type, searchable in both languages and grouped by specialty', () => {
  const entries = orderCatalogue(defaultOrderConfig, [{ id: 'lap-chole', label: 'Laparoscopic cholecystectomy', category: 'Operation' }]);
  for (const type of ['laboratory', 'imaging', 'consultation', 'consilium', 'surgery', 'service']) assert.ok(entries.some(entry => entry.type === type), type);
  const section = name => entries.filter(item => orderSection(item) === name);
  assert.equal(section('consultations').filter(item => item.open.target?.startsWith('specialty:')).length, 24, 'obstetrics, neonatology, four allied health referrals, oncology, paediatrics, psychiatry, psychology and addiction counselling');
  assert.ok(section('consultations').some(item => item.open.target === 'colleague'));
  assert.ok(section('consultations').some(item => item.label === 'Wound nurse consultation'));
  assert.ok(section('endoscopy').some(item => item.label === 'Gastroscopy'));
  assert.ok(section('radiology').some(item => item.group === 'Diagnostic imaging' && item.label === 'CT'));
  assert.ok(section('radiology').some(item => item.group === 'Interventional radiology' && item.label === 'CT-guided biopsy'));
  assert.deepEqual(searchCatalogue(entries, 'ecg').map(entry => entry.label), ['ECG']);
  assert.ok(searchCatalogue(entries, 'liver').some(entry => entry.id === 'lab:panel:liver'));
  assert.ok(searchCatalogue(entries, 'cholecyst').some(entry => entry.type === 'surgery'));
  assert.ok(entries.find(entry => entry.id === 'lab:panel:liver').children.includes('ALT'), 'Panels expand to their tests');
  assert.match(entries.find(entry => entry.label === 'ECG').instructions, /jewellery/);
});

test('urgent laboratory orders are highlighted and sorted before routine ones', () => {
  const orders = [
    { id: 'ORD-1', patientId: maya, label: 'Renal panel', tests: ['Na'], specimen: 'Serum', scheduledAt: '2026-12-04T10:00:00Z', priority: 'routine', status: 'ordered' },
    { id: 'ORD-2', patientId: maya, label: 'Full blood count', tests: ['Hb'], specimen: 'EDTA', scheduledAt: '2026-12-04T07:00:00Z', priority: 'urgent', status: 'ordered' },
  ];
  const items = getStaffItems({ role: 'laboratory', records: patientRecords, orders }).filter(item => item.orderId);
  assert.deepEqual(items.map(item => [item.orderId, item.priority]), [['ORD-2', 'Urgent'], ['ORD-1', 'Routine']]);
  // A routine order with one cito test is handled as urgent and names the test.
  const cito = draftOrder({ testIds: ['crp', 'troponin'], timing: 'now', priority: 'routine', urgentTestIds: ['troponin'] }, maya);
  assert.deepEqual(cito.urgentTestIds, ['troponin']);
  assert.throws(() => draftOrder({ testIds: ['crp'], timing: 'now', priority: 'routine', urgentTestIds: ['hb'] }, maya), /only ordered tests/);
  // Every test marked cito makes the order urgent rather than a routine order with cito tests.
  const allCito = draftOrder({ testIds: ['crp', 'troponin'], timing: 'now', priority: 'routine', urgentTestIds: ['crp', 'troponin'] }, maya);
  assert.deepEqual([allCito.priority, allCito.urgentTestIds], ['urgent', undefined]);
  const [citoItem] = getStaffItems({ role: 'laboratory', records: patientRecords, orders: [{ ...cito, id: 'ORD-3', status: 'ordered' }] }).filter(item => item.orderId);
  assert.deepEqual([citoItem.priority, citoItem.urgentTests], ['Urgent', ['hs-TnT']]);
});

test('order sets hold panels, single tests (repeated or later), imaging studies and services', () => {
  const plan = orderSetPlan({ items: 'Full blood count; Lactate; Bacterial culture and susceptibility ×2; High-sensitivity troponin T +1 h; Radiograph · Chest; ECG' }, defaultOrderConfig);
  assert.deepEqual(plan.map(item => [item.kind, item.panelId || item.testIds?.[0] || item.region || item.serviceId?.slice(0, 8), item.count ?? null, item.hours ?? null]), [['laboratory', 'fbc', 1, 0], ['laboratory', 'lactate', 1, 0], ['laboratory', 'culture', 2, 0], ['laboratory', 'troponin', 1, 1], ['imaging', 'chest', null, null], ['service', 'services', null, null]]);
  assert.throws(() => orderSetPlan({ items: 'Unicorn scan' }, defaultOrderConfig), /not a laboratory panel/);
  assert.throws(() => orderSetPlan({ items: 'ECG ×2' }, defaultOrderConfig), /laboratory tests only/);
  for (const set of defaultOrderConfig.sets) assert.ok(orderSetPlan(set, defaultOrderConfig).length);
});

test('bed profiles restrict beds by sex, age and the patient’s required profile', () => {
  const women = { label: 'Women’s room', sex: 'Female', ages: 'Adults' }, general = { label: 'General', sex: 'Any', ages: 'All ages' };
  assert.match(bedRestriction(women, { sex: 'Male', age: 60 }), /women/);
  assert.match(bedRestriction({ ...general, ages: 'Children' }, { sex: 'Male', age: 60 }), /children/);
  assert.match(bedRestriction(general, { sex: 'Male', age: 60 }, { profile: 'Isolation room' }), /Isolation room/);
  assert.equal(bedRestriction(general, { sex: 'Male', age: 60 }), null);
});

test('service orders: required fields, approval, filler statuses, notifications and comments', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jamie = await app.as('demo-jaana'), sam = await app.as('demo-siim');
    let { data } = await alex('/workspace');
    const ecg = { patientId: maya, encounterId: 'current', serviceId: service(data, 'ECG').id, priority: 'Urgent', plannedAt: slot(data, 'ECG'), fields: { 'Mobility and transport needs': 'Wheelchair' } };
    assert.equal((await jamie('/service-orders', 'POST', { ...ecg, serviceId: service(data, 'Haemodialysis').id, plannedAt: slot(data, 'Haemodialysis') })).status, 403, 'Nurses place no service orders except an ECG');
    for (const body of [{ ...ecg, serviceId: 'nope' }, { ...ecg, plannedAt: '2020-01-01T08:00:00Z' }, { ...ecg, fields: { Unknown: 'x' } }, { ...ecg, repeat: { count: 11, everyDays: 1 } }]) assert.equal((await alex('/service-orders', 'POST', body)).status, 400, JSON.stringify(body));
    let response = await alex('/service-orders', 'POST', ecg);
    assert.equal(response.status, 200);
    let order = response.data.serviceOrders[0];
    assert.equal(order.status, 'Requested');
    assert.equal(order.requester, 'Andres Mägi');
    assert.ok(response.data.records.find(item => item.patient.id === maya).events.some(event => event.serviceOrderId === order.id), 'The order is on the chart');
    assert.ok(response.data.outbox.some(item => item.event === 'Service order requested' && item.status === 'Not sent (demo)'), 'A demo SMS is queued');
    assert.ok(response.data.outbox.some(item => item.orderId === order.id && item.orderKind === 'service'), 'Notifications identify their exact source order');
    assert.equal((await alex('/service-orders', 'POST', ecg)).status, 409, 'The same slot cannot be booked twice');
    assert.equal((await alex(`/service-orders/${order.id}/accept`, 'POST', { expectedVersion: 1 })).status, 403, 'A doctor does not perform ECGs');
    response = await jamie(`/service-orders/${order.id}/accept`, 'POST', { expectedVersion: 1 });
    assert.equal(response.status, 200);
    response = await jamie(`/service-orders/${order.id}/status`, 'POST', { expectedVersion: 2, status: 'In progress' });
    assert.equal(response.data.serviceOrders[0].status, 'In progress');
    assert.equal((await jamie(`/service-orders/${order.id}/add`, 'POST', { expectedVersion: 3, serviceId: 'services-gastroscopy' })).status, 400, 'Adding a service cannot bypass the procedure questions');
    response = await jamie(`/service-orders/${order.id}/add`, 'POST', { expectedVersion: 3, serviceId: service(data, 'Wound nurse consultation').id });
    assert.equal(response.data.serviceOrders[0].additions[0].label, 'Wound nurse consultation', 'The filler expands the order');
    assert.equal((await jamie(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 4 })).status, 400, 'An ECG is completed with its recording');
    response = await jamie(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 4, ecg: { performedAt: demoNow, rhythm: 'Sinus rhythm', rate: 72, interpretation: 'Normal ECG.' } });
    assert.equal(response.data.serviceOrders[0].status, 'Done');
    assert.deepEqual([response.data.serviceOrders[0].ecg.rate, response.data.serviceOrders[0].ecg.by], [72, 'Jaana Ilves']);
    assert.ok(response.data.outbox?.length === undefined, 'Only administrators see the outbox');
    response = await jamie('/order-comments', 'POST', { patientId: maya, kind: 'service', orderId: order.id, text: 'Recording attached to the chart.' });
    assert.equal(response.status, 200);
    assert.equal(response.data.orderComments[0].comments[0].by, 'Jaana Ilves');

    // Haemodialysis needs the configured access field.
    ({ data } = await alex('/workspace'));
    const dialysis = { patientId: maya, encounterId: 'current', serviceId: service(data, 'Haemodialysis').id, priority: 'Routine', plannedAt: slot(data, 'Haemodialysis') };
    assert.equal((await alex('/service-orders', 'POST', dialysis)).status, 400, 'Dialysis access is required');
    response = await alex('/service-orders', 'POST', { ...dialysis, fields: { 'Dialysis access': 'Left forearm fistula' }, repeat: { count: 3, everyDays: 2 } });
    assert.equal(response.status, 200);
    const series = response.data.serviceOrders.filter(item => item.label === 'Haemodialysis');
    assert.equal(series.length, 3);
    assert.equal(Date.parse(series[1].plannedAt) - Date.parse(series[0].plannedAt), 2 * 86400000, 'Repeats every second day');
    order = series[0];
    // The nephrology team orders its own dialysis: no approval step (approval chains are covered by the EEG test).
    assert.equal(order.status, 'Requested');
    assert.equal((await jamie(`/service-orders/${order.id}/decline`, 'POST', { expectedVersion: 1 })).status, 400, 'Declining needs a reason');
    response = await jamie(`/service-orders/${order.id}/decline`, 'POST', { expectedVersion: 1, reason: 'Patient not available' });
    assert.equal(response.data.serviceOrders.find(item => item.id === order.id).status, 'Declined');
    const declineNotices = (await alex('/workspace')).data.outbox.filter(item => item.orderId === order.id && item.orderKind === 'service' && item.event === 'Order cancelled');
    assert.ok(declineNotices.length && declineNotices.every(item => item.status === 'Not sent (demo)'));
  } finally { await app.close(); }
});

test('administrators configure order catalogues; required fields apply to consultation requests', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), riley = await app.as('demo-rasmus');
    let { data } = await alex('/workspace');
    const fields = [...data.orderConfig.fields, { label: 'Clinical summary', form: 'Consultation', type: 'Text', required: 'Yes' }];
    assert.equal((await riley('/order-config/fields', 'POST', { items: fields, expectedVersion: 0 })).status, 403);
    assert.equal((await alex('/order-config/fields', 'POST', { items: [...fields, { label: 'X', form: 'Nope', type: 'Text', required: 'No' }], expectedVersion: 0 })).status, 400);
    assert.equal((await alex('/order-config/sets', 'POST', { items: [{ label: 'Bad', items: 'Unknown test', dayOffset: 0, bedNights: 0, ward: 'None' }], expectedVersion: 0 })).status, 400, 'Order sets name catalogue items');
    let response = await alex('/order-config/fields', 'POST', { items: fields, expectedVersion: 0 });
    assert.equal(response.status, 200);
    assert.equal(response.data.orderConfig.versions.fields, 1);
    const consult = { patientId: maya, encounterId: 'current', targetType: 'specialty', targetId: 'cardiology', priority: 'Routine', question: 'Rate control?' };
    assert.equal((await riley('/referrals', 'POST', consult)).status, 400, 'The required consultation field is enforced');
    response = await riley('/referrals', 'POST', { ...consult, fields: { 'Clinical summary': 'AF since admission', 'Interpreter needed': true } });
    assert.equal(response.status, 200);
    assert.deepEqual(response.data.referrals[0].fields, { 'Clinical summary': 'AF since admission', 'Interpreter needed': true });
    // Statuses and reasons are catalogues too.
    response = await alex('/order-config/statuses', 'POST', { items: [...response.data.orderConfig.statuses, { label: 'Report written' }], expectedVersion: 0 });
    assert.ok(response.data.orderConfig.statuses.some(item => item.label === 'Report written'));
  } finally { await app.close(); }
});

test('consultation requests are forwarded, sent to external institutions and answered through the demo exchange', async () => {
  const app = await fixture();
  try {
    const riley = await app.as('demo-rasmus'), elena = await app.as('demo-eleri');
    let response = await riley('/referrals', 'POST', { patientId: maya, encounterId: 'current', targetType: 'specialty', targetId: 'cardiology', priority: 'Urgent', question: 'Rate control?' });
    const referral = response.data.referrals[0];
    assert.equal((await (await app.as('demo-siim'))(`/referrals/${referral.id}/forward`, 'POST', { expectedVersion: 1, targetType: 'specialty', targetId: 'gastroenterology', reason: 'x' })).status, 403, 'Only a recipient, or the requester before acceptance, forwards');
    response = await elena(`/referrals/${referral.id}/forward`, 'POST', { expectedVersion: 1, targetType: 'specialty', targetId: 'gastroenterology', reason: 'Mainly a GI question' });
    assert.equal(response.status, 200);
    const forwarded = response.data.referrals[0];
    assert.equal(forwarded.targetId, 'gastroenterology');
    assert.equal(forwarded.forwards[0].from.targetId, 'cardiology');
    response = await riley('/referrals', 'POST', { patientId: maya, encounterId: 'current', targetType: 'external', targetId: 'north-coast', priority: 'Routine', question: 'Second opinion on imaging' });
    const external = response.data.referrals.find(item => item.targetType === 'external');
    assert.equal(external.exchange.status, 'Delivered');
    response = await riley(`/referrals/${external.id}/external-answer`, 'POST', { expectedVersion: 1, text: 'Agree with the plan.' });
    assert.equal(response.data.referrals.find(item => item.id === external.id).status, 'Answered');
  } finally { await app.close(); }
});

test('an order set creates every order in one save and books a bed automatically', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres');
    let { data } = await alex('/workspace');
    const set = data.orderConfig.sets.find(item => item.label === 'Elective surgery work-up');
    await alex(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    assert.equal((await alex(`/order-sets/${set.id}/apply`, 'POST', { patientId: nora, encounterId: 'current', startDate: '2020-01-01' })).status, 400);
    const response = await alex(`/order-sets/${set.id}/apply`, 'POST', { patientId: nora, encounterId: 'current', startDate: tomorrow });
    assert.equal(response.status, 200, JSON.stringify(response.data.error));
    data = response.data;
    assert.equal(data.orders.filter(item => item.patientId === nora).length, 3, 'Three laboratory panels');
    assert.ok(data.orders.every(item => item.requester === 'Andres Mägi'), 'Lab orders record the placer');
    const ecg = data.serviceOrders.find(item => item.patientId === nora);
    assert.equal(ecg.label, 'ECG');
    assert.equal(ecg.orderSet, 'Elective surgery work-up');
    const booking = data.bedBookings.find(item => item.patientId === nora);
    assert.deepEqual([booking.ward, booking.from, booking.nights, booking.status], ['Ward 3A', tomorrow, 2, 'Booked']);
    const all = patientOrders(nora, orderData(data));
    for (const kind of ['laboratory', 'service', 'bed', 'appointment']) assert.ok(all.some(item => item.kind === kind), kind);
  } finally { await app.close(); }
});

test('an order set can be applied without some of its orders when a reason is given', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres');
    const { data } = await alex('/workspace');
    const set = data.orderConfig.sets.find(item => item.label === 'Elective surgery work-up'), items = set.items.split('; '), [left, ...kept] = items.filter(item => item !== 'ECG').concat('ECG');
    await alex(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    const apply = body => alex(`/order-sets/${set.id}/apply`, 'POST', { patientId: nora, encounterId: 'current', startDate: tomorrow, ...body });
    assert.equal((await apply({ items: kept })).status, 400, 'Leaving an order out needs a reason');
    assert.equal((await apply({ items: ['Unknown panel'] })).status, 400);
    const response = await apply({ items: kept, deviationReason: 'Done last week' });
    assert.equal(response.status, 200, JSON.stringify(response.data.error));
    assert.equal(response.data.orders.filter(item => item.patientId === nora).length, kept.length - 1);
    assert.deepEqual(response.data.serviceOrders.find(item => item.patientId === nora).orderSetDeviation, { omitted: [left], reason: 'Done last week' });
  } finally { await app.close(); }
});

test('bed bookings, planned discharge, restrictions and admission from a booking', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jamie = await app.as('demo-jaana'), kai = await app.as('demo-kai');
    const book = { patientId: nora, ward: 'Ward 4B', bed: '11', from: today, nights: 2, reason: 'Planned colonoscopy' };
    assert.equal((await kai('/bed-bookings', 'POST', book)).status, 403);
    assert.equal((await alex('/bed-bookings', 'POST', { ...book, bed: '16' })).status, 409, 'A closed bed cannot be booked');
    const restricted = await alex('/bed-bookings', 'POST', { ...book, ward: 'Ward 4A', bed: '25' });
    assert.equal(restricted.status, 409);
    assert.equal(restricted.data.error, 'This bed is in a men’s room.', 'The profile restriction is checked before occupancy');
    assert.equal((await alex('/bed-bookings', 'POST', { ...book, bed: '12' })).status, 409, 'Maya occupies bed 12 with no planned discharge');
    assert.equal((await alex('/bed-bookings', 'POST', { ...book, patientId: leo })).status, 409, 'Leo is already admitted');
    let response = await alex('/bed-bookings', 'POST', book);
    assert.equal(response.status, 200);
    const booking = response.data.bedBookings[0];
    assert.equal((await alex('/bed-bookings', 'POST', { ...book, from: tomorrow })).status, 409, 'Overlapping booking refused');
    // Planned discharge frees Maya's bed for bookings from that day.
    assert.equal((await jamie(`/patients/${maya}/bed-plan`, 'PUT', { encounterId: 'current', profile: null, plannedDischarge: `${addDays(today, 3)}T09:00:00.000Z` })).status, 200);
    assert.equal((await alex('/bed-bookings', 'POST', { ...book, patientId: 'REG', bed: '12', from: addDays(today, 2) })).status, 400, 'Unknown patient');
    // A required profile on the plan must fit the current bed; Leo cannot move into a bed booked for Nora today.
    assert.equal((await jamie(`/patients/${maya}/bed-plan`, 'PUT', { encounterId: 'current', profile: 'Isolation room', plannedDischarge: null })).status, 409);
    assert.equal((await alex(`/patients/${leo}/details/location`, 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 4B', bed: '11' } })).status, 409, 'Booked for another patient today');
    const early = (await alex('/orders', 'POST', { patientId: nora, panelId: 'crp', timing: 'now', priority: 'routine', encounterId: null })).data.orders.at(-1);
    response = await alex(`/bed-bookings/${booking.id}/admit`, 'POST', { expectedVersion: 1 });
    assert.equal(response.status, 200, JSON.stringify(response.data.error));
    const record = response.data.records.find(item => item.patient.id === nora);
    assert.equal(response.data.orders.find(item => item.id === early.id).encounterId, record.encounters.find(item => item.status === 'Active' && item.type === 'Inpatient').id, 'A test ordered before the admission joins its case');
    assert.deepEqual(record.patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: '11' });
    assert.equal(response.data.bedBookings[0].status, 'Admitted');
    const plan = response.data.bedPlans.find(item => item.patientId === nora);
    assert.equal(tallinnDate(plan.plannedDischarge), addDays(today, 2), 'Planned discharge from the booking');
    response = await alex('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual([response.data.bedBookings, response.data.bedPlans, response.data.serviceOrders], [[], [], []]);
  } finally { await app.close(); }
});

test('cancelling a bed booking requires a reason and keeps it with the booking', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres');
    let response = await alex('/bed-bookings', 'POST', { patientId: nora, ward: 'Ward 4B', bed: '11', from: today, nights: 2, reason: 'Planned admission' });
    const booking = response.data.bedBookings[0], route = `/bed-bookings/${booking.id}/cancel`;
    for (const reason of [undefined, '', '   ']) assert.equal((await alex(route, 'POST', { expectedVersion: 1, ...(reason === undefined ? {} : { reason }) })).status, 400);
    assert.equal((await alex('/workspace')).data.bedBookings[0].status, 'Booked', 'Invalid cancellation never changes the booking');
    assert.equal((await alex(route, 'POST', { expectedVersion: 0, reason: 'No longer needed' })).status, 409);
    response = await alex(route, 'POST', { expectedVersion: 1, reason: '  Admission postponed  ' });
    assert.equal(response.status, 200);
    assert.deepEqual(['status', 'cancelReason', 'version'].map(key => response.data.bedBookings[0][key]), ['Cancelled', 'Admission postponed', 2]);
    const revision = (await alex(`/patients/${nora}/history`)).data.history.find(item => item.action === 'bed.booking-cancelled');
    assert.equal(revision.after.cancelReason, 'Admission postponed');
  } finally { await app.close(); }
});

test('recording a death cancels open orders, referrals, appointments, operations and bookings in the same save', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    let { data } = await alex('/workspace');
    const renal = (await alex('/orders', 'POST', { patientId: maya, panelId: 'renal', timing: 'now', priority: 'urgent' })).data.orders.at(-1), work = `order:${maya}:${renal.id}`;
    assert.equal((await alex('/staff', 'POST', { id: work, patientId: maya, role: 'laboratory', status: 'Collected' })).status, 200);
    assert.equal((await lab('/staff', 'POST', { id: work, patientId: maya, role: 'laboratory', status: 'Specimen received' }, 'laboratory')).status, 200);
    assert.equal((await lab(`/lab-results/${encodeURIComponent(work)}/release`, 'POST', { patientId: maya, expectedVersion: 0, values: { sodium: 138 }, pending: ['potassium'], notDone: ['urea'] }, 'laboratory')).status, 200);
    assert.equal((await alex('/orders', 'POST', { patientId: maya, testIds: ['crp'], timing: 'now', priority: 'routine' })).status, 200);
    await alex('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: service(data, 'ECG').id, priority: 'Routine', plannedAt: slot(data, 'ECG') });
    await alex('/referrals', 'POST', { patientId: maya, encounterId: 'current', targetType: 'specialty', targetId: 'cardiology', priority: 'Routine', question: 'Review' });
    ({ data } = await alex('/workspace'));
    const open = patientOrders(maya, orderData(data)).filter(item => item.open);
    assert.ok(open.some(item => item.kind === 'surgery'), 'Maya has a requested operation in the seed');
    const discharge = { time: demoNow, destination: 'Deceased', confirmWarnings: false };
    let response = await alex(`/patients/${maya}/encounters/current/discharge`, 'POST', discharge);
    assert.equal(response.status, 409);
    response = await alex(`/patients/${maya}/encounters/current/discharge`, 'POST', { ...discharge, confirmWarnings: true });
    assert.equal(response.status, 200, JSON.stringify(response.data.error));
    const after = patientOrders(maya, orderData(response.data));
    assert.deepEqual(after.filter(item => item.open), [], 'Nothing stays open');
    for (const item of open) assert.ok(['Cancelled'].includes(after.find(entry => entry.kind === item.kind && entry.id === item.id).status), `${item.kind} ${item.id}`);
    const history = (await alex(`/patients/${maya}/history`)).data.history;
    assert.equal(history.filter(entry => entry.action === 'order.cancelled-on-death').length, open.length);
    const panel = response.data.labResults.find(row => row.id === work);
    assert.deepEqual(panel.values, { sodium: 138 });
    assert.deepEqual(panel.notDone, ['urea']);
    assert.equal(panel.pending, undefined);
    assert.deepEqual(panel.cancelledAnalyses, { ids: ['potassium'], reason: 'Patient deceased' });
    assert.deepEqual(panel.amendments[0].pending, ['potassium']);
    assert.ok(history.some(entry => entry.action === 'result.pending-cancelled' && entry.entityId === work));
    const record = response.data.records.find(item => item.patient.id === maya);
    assert.ok(data.records.find(item => item.patient.id === maya).medications.some(isCurrentMedication), 'Maya has current prescriptions in the seed');
    assert.deepEqual(record.medications.filter(isCurrentMedication), [], 'The death stops every current prescription');
    assert.ok(record.medications.filter(item => item.stopReason === 'Patient died').every(item => item.stoppedBy));
    assert.ok(record.medications.every(item => !infusionState(record, item).running), 'No infusion keeps running');
  } finally { await app.close(); }
});

test('retrospective death stops care at its actual time without cancelling later administrative work', async () => {
  const previous = demoNow;
  setDemoNow('2026-12-04T10:00:00+02:00');
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    let response = await doctor('/medications', 'POST', { patientId: maya, drugId: 'ceftriaxone', route: 'IV', dose: '1 g', frequency: 'Once daily', indication: 'Test', startAt: '2026-12-05T06:00:00.000Z', supportOverride: 'Separate line' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const scheduled = response.data.records.find(row => row.patient.id === maya).medications.at(-1);
    assert.equal(scheduled.status, 'Scheduled');
    response = await nurse('/specialties', 'POST', { patientId: maya, encounterId: 'current', kind: 'respiratorySupport', values: { changedAt: '2026-12-04T09:30:00+02:00', mode: 'Nasal cannula', flow: 2 } });
    assert.equal(response.status, 200);
    const support = response.data.records.find(row => row.patient.id === maya).specialties.find(row => row.kind === 'respiratorySupport');
    response = await nurse('/specialties', 'POST', { patientId: maya, encounterId: 'current', kind: 'respiratorySupport', values: { changedAt: '2026-12-04T09:30:00+02:00', mode: 'Invasive mechanical ventilation', ventilatorMode: 'VCV', tidalVolume: 420, setRate: 16, peep: 8, fio2: 45 } });
    assert.equal(response.status, 200);
    const ventilation = response.data.records.find(row => row.patient.id === maya).specialties.filter(row => row.kind === 'respiratorySupport').at(-1);
    response = await doctor('/tasks', 'POST', { patientId: maya, assignedTo: 'demo-jaana', label: 'Review observations', body: 'Review', dueAt: '2026-12-04T10:30:00+02:00', priority: 'Normal' });
    assert.equal(response.status, 200);
    const task = response.data.tasks.find(row => row.patientId === maya && row.label === 'Review observations');
    const actual = '2026-12-04T07:45:00.000Z';
    response = await doctor(`/patients/${maya}/encounters/current/discharge`, 'POST', { time: actual, destination: 'Deceased', confirmWarnings: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const record = response.data.records.find(row => row.patient.id === maya);
    assert.equal(record.encounters.find(row => row.id === 'current').end, actual);
    const future = record.medications.find(row => row.id === scheduled.id);
    assert.deepEqual([future.status, future.stoppedAt, future.end], ['Stopped', actual, future.start]);
    assert.deepEqual(plannedDoses(future, '2026-12-05', 1), []);
    const infusion = { id: 'TEST-INF', dose: '1,000 mL', infusion: { unit: 'mL/h', rate: 10 }, status: 'Stopped', stopReason: 'Patient died', stoppedAt: actual };
    const infusionEvents = [{ medicationId: infusion.id, action: 'started', time: '2026-12-04T07:30:00Z', rate: 10 }, { medicationId: infusion.id, action: 'stopped', time: actual, rate: null }, { medicationId: infusion.id, action: 'started', time: '2026-12-04T07:50:00Z', rate: 10 }];
    const state = infusionState({ patient: record.patient, infusionEvents }, infusion);
    assert.equal(state.running, false);
    assert.equal(state.events.length, 3, 'Later event remains in history');
    const active = record.medications.find(row => row.id === 'med-amlodipine');
    assert.deepEqual([active.status, active.end, active.stoppedAt], ['Stopped', actual, actual]);
    const stopped = record.specialties.find(row => row.id === support.id);
    assert.deepEqual([stopped.status, stopped.stoppedAt, stopped.values.flow], ['Stopped', actual, 2]);
    const ventilator = record.specialties.find(row => row.id === ventilation.id);
    assert.deepEqual([ventilator.status, ventilator.stoppedAt, ventilator.values.tidalVolume], ['Stopped', actual, 420]);
    assert.equal(response.data.tasks.find(row => row.id === task.id).status, 'Cancelled');
    assert.equal((await nurse(`/tasks/${task.id}/reopen`, 'POST', { expectedVersion: 2 })).status, 409);
    assert.equal(specialtyTasks([record], { id: 'demo-andres' }).some(row => row.text === 'Nutrition reassessment due'), false);
    assert.equal(response.data.tasks.find(row => row.id === 'TASK-CONSULT-MAYA').status, 'open', 'Ambiguous follow-up work remains');
    response = await doctor('/discharge-documents', 'POST', { patientId: maya, encounterId: 'current', kind: 'death-certificate', sections: { timeOfDeath: '04.12.2026 09:45', causeA: 'Cause', causeB: '', causeC: '', causeD: 'Underlying cause', otherConditions: '', manner: 'Natural' }, sign: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await nurse('/transports', 'POST', { patientId: maya, mode: 'Mortuary vehicle', from: 'Ward 4B', to: 'Mortuary', time: '2026-12-04T11:00:00+02:00' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
  } finally { await app.close(); setDemoNow(previous); }
});

test('retrospective death closes therapy and a pump stopped after the actual death', async () => {
  const previous = demoNow;
  setDemoNow('2026-12-04T10:00:00+02:00');
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const pump = { patientId: leo, medicationId: 'leo-fluids' };
    assert.equal((await nurse('/infusions', 'POST', { ...pump, action: 'started', time: '2026-12-04T07:40:00Z' })).status, 200);
    assert.equal((await nurse('/infusions', 'POST', { ...pump, action: 'stopped', time: '2026-12-04T07:50:00Z' })).status, 200);
    assert.equal((await doctor('/medications/leo-fluids/stop', 'POST', { reason: 'Previously stopped' })).status, 200);
    const death = '2026-12-04T07:45:00.000Z';
    const response = await doctor(`/patients/${leo}/encounters/current/discharge`, 'POST', { time: death, destination: 'Deceased', confirmWarnings: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const record = response.data.records.find(row => row.patient.id === leo), medication = record.medications.find(item => item.id === 'leo-fluids');
    assert.equal(medication.end, death);
    assert.equal(medication.stoppedAt, death);
    assert.equal(record.medications.find(item => item.id === 'leo-ramipril').stopReason, 'Held after dizziness on admission', 'Earlier cessation stays unchanged');
    const state = infusionState(record, medication);
    assert.equal(state.running, false);
    assert.ok(state.events.some(event => event.action === 'stopped' && event.time === death && event.reason === 'Patient died'));
    assert.ok(state.events.some(event => event.action === 'stopped' && Date.parse(event.time) === Date.parse('2026-12-04T07:50:00Z')), 'Later stop remains in history');
  } finally { await app.close(); setDemoNow(previous); }
});

test('consilia collect every participant’s answer; forms are signed, scanned or issued; filler cancellations keep a reason', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), sam = await app.as('demo-siim'), lab = await app.as('demo-anneli');
    let response = await alex('/consilia', 'POST', { patientId: maya, encounterId: 'current', participantIds: ['demo-andres', 'demo-siim'], at: `${tomorrow}T12:00:00.000Z`, place: 'Room 2', question: 'Surgery or ERCP first?' });
    assert.equal(response.status, 200);
    const item = response.data.consilia[0];
    assert.equal(response.data.outbox.filter(entry => entry.event === 'Consilium invitation').length, 2, 'One invitation per participant');
    response = await alex(`/consilia/${item.id}/answer`, 'POST', { expectedVersion: 1, text: 'ERCP first.' });
    assert.equal(response.data.consilia[0].status, 'Invited');
    response = await sam(`/consilia/${item.id}/answer`, 'POST', { expectedVersion: 2, text: 'Agree.' });
    assert.equal(response.data.consilia[0].status, 'Completed');

    const { data } = await alex('/workspace');
    const consent = data.orderConfig.forms.find(form => form.label === 'General consent to a procedure'), leaflet = data.orderConfig.forms.find(form => form.kind === 'Leaflet');
    assert.equal((await alex('/patient-forms', 'POST', { patientId: maya, templateId: consent.id, signer: 'Maya Bennett' })).status, 400, 'A consent needs a signature');
    assert.equal((await alex('/patient-forms', 'POST', { patientId: maya, templateId: consent.id, signer: 'Maya Bennett', signature: 'data:text/html;base64,AAAA' })).status, 400);
    response = await alex('/patient-forms', 'POST', { patientId: maya, templateId: consent.id, signer: 'Daniel Bennett', relation: 'Spouse', signature: pixel });
    assert.equal(response.status, 200);
    assert.match(response.data.patientForms[0].paragraphs[0], /Maya Bennett \(99000002048\)/);
    await alex(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    response = await alex('/patient-forms', 'POST', { patientId: nora, templateId: leaflet.id, values: { appointment: '05 Dec 10:00', place: 'Internal medicine · Consultation 2' } });
    assert.equal(response.data.patientForms.at(-1).status, 'Issued');
    // The hospital-stay confirmation fills the stay dates and diagnoses from the latest inpatient stay.
    response = await alex('/patient-forms', 'POST', { patientId: maya, templateId: 'forms-stay-confirmation' });
    const stay = response.data.patientForms.at(-1).paragraphs.join(' / ');
    assert.doesNotMatch(stay, /\{/);
    assert.match(stay, /from \d{2}\.\d{2}\.\d{4} to –.*Diagnoses: K80\.2/);
    // A preset leaflet is adapted for the patient before issuing; a consent keeps its library text.
    response = await alex('/patient-forms', 'POST', { patientId: maya, templateId: 'forms-home-abdominal-pain', text: 'Dear {patient}\nRest; Family doctor in 3 days' });
    assert.deepEqual(response.data.patientForms.at(-1).paragraphs, ['Dear Maya Bennett', 'Rest', 'Family doctor in 3 days']);
    assert.equal((await alex('/patient-forms', 'POST', { patientId: maya, templateId: consent.id, signer: 'Maya Bennett', signature: pixel, text: 'Edited' })).status, 400);

    await alex('/orders', 'POST', { patientId: leo, panelId: 'crp', timing: 'now', priority: 'routine' });
    const work = getStaffItems({ role: 'laboratory', ...(await lab('/workspace', 'GET', undefined, 'laboratory')).data }).find(entry => entry.patientId === leo && entry.orderId);
    response = await lab('/staff', 'POST', { id: work.id, patientId: leo, role: 'laboratory', status: 'Cancelled', reason: 'Sample unsuitable (haemolysed)' }, 'laboratory');
    assert.equal(response.status, 200);
    assert.equal(getStaffItems({ role: 'laboratory', ...response.data }).find(entry => entry.id === work.id).reason, 'Sample unsuitable (haemolysed)');
    assert.equal(response.data.orders.find(order => order.id === work.orderId).cancelReason, 'Sample unsuitable (haemolysed)');
  } finally { await app.close(); }
});

test('monitoring occurrences record their measurement and finish; future occurrences cannot be recorded early', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    let response = await doctor('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: 'services-weight-monitor', priority: 'Routine', plannedAt: '2026-12-04T10:30:00+02:00', repeat: { count: 6, everyHours: 12 } });
    assert.equal(response.status, 200);
    const orders = response.data.serviceOrders;
    assert.equal(orders.length, 6);
    assert.equal(Date.parse(orders[1].plannedAt) - Date.parse(orders[0].plannedAt), 12 * 3600000);
    assert.equal((await nurse(`/service-orders/${orders[1].id}/measurement`, 'POST', { expectedVersion: 1, value: 70 })).status, 409);
    assert.equal((await nurse(`/service-orders/${orders[0].id}/measurement`, 'POST', { expectedVersion: 1, value: -1 })).status, 400);
    response = await nurse(`/service-orders/${orders[0].id}/measurement`, 'POST', { expectedVersion: 1, value: 71.5 });
    assert.equal(response.status, 200);
    assert.equal(response.data.serviceOrders.find(order => order.id === orders[0].id).status, 'Done');
    const record = response.data.records.find(record => record.patient.id === maya);
    assert.equal(record.patient.weightKg, 71.5);
    assert.ok(record.vitals.some(entry => entry.values.weight === 71.5));
    assert.equal((await nurse(`/service-orders/${orders[0].id}/measurement`, 'POST', { expectedVersion: 2, value: 72 })).status, 409);
    response = await doctor('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: 'services-urine-monitor', priority: 'Routine', plannedAt: '2026-12-04T10:30:00+02:00' });
    const urine = response.data.serviceOrders.find(order => order.serviceId === 'services-urine-monitor');
    response = await nurse(`/service-orders/${urine.id}/measurement`, 'POST', { expectedVersion: 1, value: 450 });
    assert.equal(response.status, 200);
    assert.ok(response.data.nursing.entries.some(entry => entry.kind === 'fluid' && entry.route === 'Urine' && entry.volume === 450));
  } finally { await app.close(); }
});

test('short monitoring intervals are limited to authorised urine orders', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const request = (as, everyHours, serviceId = 'services-urine-monitor') => as('/service-orders', 'POST', {
      patientId: maya, encounterId: 'current', serviceId, priority: 'Routine',
      plannedAt: '2026-12-04T10:30:00+02:00', repeat: { count: 3, everyHours },
    });
    assert.equal((await request(nurse, 1)).status, 403);
    assert.equal((await request(doctor, 1, 'services-weight-monitor')).status, 400);
    assert.equal((await request(doctor, 0.5)).status, 400);
    for (const hours of [1, 2, 4, 6]) {
      const { status, data } = await request(doctor, hours);
      assert.equal(status, 200);
      const orders = data.serviceOrders.filter(row => row.repeat?.everyHours === hours);
      assert.equal(orders.length, 3);
      assert.equal(Date.parse(orders[2].plannedAt) - Date.parse(orders[0].plannedAt), 2 * hours * 3600000);
    }
  } finally { await app.close(); }
});

test('service approval chains advance in order and notify the next specialty', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), siim = await app.as('demo-siim'), eleri = await app.as('demo-eleri');
    let data = (await doctor('/workspace')).data;
    const eeg = data.orderConfig.services.find(item => item.label === 'EEG');
    let response = await doctor('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: eeg.id, priority: 'Routine', plannedAt: null });
    assert.equal(response.status, 200);
    const id = response.data.serviceOrders.at(-1).id;
    assert.equal((await doctor(`/service-orders/${id}/approve`, 'POST', { expectedVersion: 1 })).status, 403);
    response = await siim(`/service-orders/${id}/approve`, 'POST', { expectedVersion: 1 });
    assert.equal(response.status, 200);
    assert.equal(response.data.serviceOrders.find(order => order.id === id).status, 'Awaiting approval');
    assert.equal((await siim(`/service-orders/${id}/approve`, 'POST', { expectedVersion: 2 })).status, 403);
    response = await eleri(`/service-orders/${id}/approve`, 'POST', { expectedVersion: 2 });
    assert.equal(response.status, 200);
    const order = response.data.serviceOrders.find(order => order.id === id);
    assert.equal(order.status, 'Requested');
    assert.deepEqual(order.approvals.map(row => row.specialty), ['Internal medicine', 'Cardiology']);
    data = (await doctor('/workspace')).data;
    assert.ok(data.outbox.some(entry => entry.event === 'Order approval recorded' && entry.to === 'Eleri Raud'));
  } finally { await app.close(); }
});
test('configured medication and nursing kits reuse prescription safeguards and roll back all earlier items on refusal', async () => {
 const app = await fixture();
 try {
  const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
  let data=(await doctor('/workspace')).data;
  let result=await doctor('/order-config/medicationOrders','POST',{expectedVersion:0,items:[{label:'Demo kit ondansetron',drugId:'ondansetron',dose:'4 mg',route:'Oral',frequency:'Every 8 hours as needed'},{label:'Invalid kit dose',drugId:'ondansetron',dose:'99999 mg',route:'Oral',frequency:'Every 8 hours as needed'},{label:'Interaction kit drug',drugId:'telmisartan',dose:'20 mg',route:'Oral',frequency:'Once daily'}]});
  assert.equal(result.status,200,result.data.error);
  const task='Post-procedure puncture site checks';
  result=await doctor('/order-config/sets','POST',{expectedVersion:0,items:[...data.orderConfig.sets,{label:'Safe kit',items:task+'; Demo kit ondansetron',dayOffset:0,bedNights:0,ward:'None'},{label:'Unsafe kit',items:task+'; Invalid kit dose',dayOffset:0,bedNights:0,ward:'None'},{label:'Interaction kit',items:task+'; Interaction kit drug',dayOffset:0,bedNights:0,ward:'None'}]});
  assert.equal(result.status,200,result.data.error);
  const safe=result.data.orderConfig.sets.find(item=>item.label==='Safe kit'),bad=result.data.orderConfig.sets.find(item=>item.label==='Unsafe kit');
  const body={patientId:leo,encounterId:'current',startDate:today,nurseId:'demo-jaana',priority:'Routine'};
  assert.equal((await nurse(`/order-sets/${safe.id}/apply`,'POST',body)).status,403);
  assert.equal((await doctor('/medications','POST',{patientId:leo,drugId:'ramipril',dose:'5 mg',route:'Oral',frequency:'Once daily'})).status,200);
  const before=(await doctor('/workspace')).data;
  assert.equal((await doctor(`/order-sets/${bad.id}/apply`,'POST',body)).status,400);
  const warningKit=result.data.orderConfig.sets.find(item=>item.label==='Interaction kit');
  const warning=await doctor(`/order-sets/${warningKit.id}/apply`,'POST',body);assert.equal(warning.status,409,'Normal ACE inhibitor plus ARB decision support still blocks the kit');
  const after=(await doctor('/workspace')).data;
  assert.equal(after.tasks.length,before.tasks.length,'The earlier nursing task is rolled back with the refused dose');
  assert.deepEqual(after.records.find(item=>item.patient.id===leo).medications,before.records.find(item=>item.patient.id===leo).medications);
  result=await doctor(`/order-sets/${safe.id}/apply`,'POST',body);assert.equal(result.status,200,result.data.error);
  assert.equal(result.data.tasks.length,before.tasks.length+6,'The seeded puncture site checks repeat 15 min ×4; 30 min ×2');
  assert.ok(result.data.tasks.slice(-6).every(item=>item.kind==='score'&&item.scoreId==='puncture'),'each check is a recorded puncture check, not a task closed by one click');
  assert.ok(result.data.records.find(item=>item.patient.id===leo).medications.some(item=>item.drugId==='ondansetron'&&item.authorId==='demo-andres'));
  assert.equal((await doctor('/order-config/medicationOrders','POST',{expectedVersion:1,items:[]})).status,400,'Cannot remove a drug still referenced by a configured kit');
 } finally {await app.close();}
});

test('order sets reuse required study fields and roll back earlier nursing tasks when a field is missing', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), config = (await doctor('/workspace')).data.orderConfig;
    const fields = [...config.fields, { label: 'Kit clinical question', form: 'ECG', type: 'Text', required: 'Yes' }];
    assert.equal((await doctor('/order-config/fields', 'POST', { items: fields, expectedVersion: config.versions.fields })).status, 200);
    let response = await doctor('/order-config/sets', 'POST', { items: [...config.sets, { label: 'Required field kit', items: 'Post-procedure puncture site checks; ECG', dayOffset: 0, bedNights: 0, ward: 'None' }], expectedVersion: config.versions.sets });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const set = response.data.orderConfig.sets.find(item => item.label === 'Required field kit'), ecg = config.services.find(item => item.label === 'ECG');
    const before = response.data.tasks.length, body = { patientId: leo, encounterId: 'current', startDate: today, nurseId: 'demo-jaana' };
    response = await doctor(`/order-sets/${set.id}/apply`, 'POST', body);
    assert.equal(response.status, 400);
    assert.equal((await doctor('/workspace')).data.tasks.length, before, 'The earlier nursing task is rolled back with the missing study field');
    assert.equal((await doctor(`/order-sets/${set.id}/apply`, 'POST', { ...body, studyFields: { unknown: {} } })).status, 400);
    response = await doctor(`/order-sets/${set.id}/apply`, 'POST', { ...body, studyFields: { [ecg.id]: { 'Kit clinical question': 'Review before treatment' } } });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.serviceOrders.at(-1).fields['Kit clinical question'], 'Review before treatment');
    response = await doctor(`/order-sets/${set.id}/apply`, 'POST', { ...body, items: ['Post-procedure puncture site checks'], deviationReason: 'ECG already ordered' });
    assert.equal(response.status, 200, 'Omitted studies do not require irrelevant answers');
  } finally { await app.close(); }
});

test('separate pathology containers allow same-time histology while duplicate containers remain protected', async () => {
 const app=await fixture();
 try {
  const doctor=await app.as('demo-andres');const body={patientId:leo,testIds:['histology'],timing:'now',priority:'routine'};
  const a={site:'Sigmoid colon',side:'Not applicable',container:'A',material:'Biopsy'},b={site:'Liver',side:'Right',container:'B',material:'Biopsy'};
  assert.equal((await doctor('/orders','POST',{...body,surgicalSpecimen:a})).status,200);
  const result=await doctor('/orders','POST',{...body,surgicalSpecimen:b});assert.equal(result.status,200,result.data.error);
  assert.equal((await doctor('/orders','POST',{...body,surgicalSpecimen:a})).status,409);
  const items=getStaffItems({role:'laboratory',records:result.data.records,orders:result.data.orders,staffUpdates:result.data.staffUpdates});
  assert.ok(items.some(item=>item.surgicalSpecimen?.container==='B'&&item.specimen.includes('Liver')));
 } finally {await app.close();}
});

test('add-on tests share the collected specimen and its stability window', () => {
  const order = { testIds: ['sodium'], tests: ['Na'] };
  assert.deepEqual(addOnTests(order, ['potassium'], '2026-06-15T08:00:00Z', '2026-06-15T10:00:00Z').testIds, ['sodium', 'potassium']);
  assert.throws(() => addOnTests(order, ['sodium'], '2026-06-15T08:00:00Z', '2026-06-15T10:00:00Z'), /not yet on/);
  assert.throws(() => addOnTests(order, ['hb'], '2026-06-15T08:00:00Z', '2026-06-15T10:00:00Z'), /another specimen/);
  assert.throws(() => addOnTests(order, ['potassium'], '2026-06-14T08:00:00Z', '2026-06-15T10:00:00Z'), /stability window/);
});

test('a repeating nursing order lists each check after the previous one', async () => {
  assert.deepEqual(repeatOffsets('15 min ×4; 30 min ×2'), [15, 30, 45, 60, 90, 120]);
  assert.deepEqual(repeatOffsets('2 h ×2'), [120, 240]);
  assert.deepEqual(repeatOffsets(''), [0]);
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), config = (await doctor('/workspace')).data.orderConfig;
    let response = await doctor('/order-config/nursingOrders', 'POST', { items: config.nursingOrders, expectedVersion: config.versions.nursingOrders });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.orderConfig.nursingOrders[0].repeat, '15 min ×4; 30 min ×2');
    response = await doctor('/order-config/nursingOrders', 'POST', { items: config.nursingOrders.map((item, index) => index ? item : { ...item, repeat: '15 min ×4; invalid' }), expectedVersion: response.data.orderConfig.versions.nursingOrders });
    assert.equal(response.status, 400, 'Every phase must match the repetition pattern');
  } finally { await app.close(); }
});

test('discharge instructions are written in the patient language and leave out medicines stopped in hospital', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres');
    const issue = async language => (await alex('/patient-forms', 'POST', { patientId: maya, templateId: 'forms-discharge-instructions', language, reviewed: true })).data.patientForms.at(-1);
    const estonian = await issue('et'), english = await issue('en');
    assert.match(estonian.paragraphs.join(' / '), /^Lugupeetud .* \/ Ravimid: .*Suukaudne · Üks kord päevas/);
    assert.match(english.paragraphs.join(' / '), /^Dear .* \/ Medicines: .*Oral · Once daily/);
    const record = (await alex('/workspace')).data.records.find(item => item.patient.id === maya);
    for (const form of [estonian, english]) assert.ok(form.medicationPlan.every(item => !hospitalStop(record, record.homeMedications.find(entry => entry.id === item.id))), 'No medicine stopped in hospital is in the plan');
  } finally { await app.close(); }
});

test('mixed laboratory request keeps blood gas, serum and culture specimens and urgency separate', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const order = { patientId: maya, timing: 'now', priority: 'routine', testIds: ['glucose', 'ph', 'hco3', 'lactate', 'culture'], material: 'Urine', gasMaterial: 'Venous blood', urgentTestIds: ['ph', 'hco3', 'lactate'] };
    const send = patch => doctor('/orders', 'POST', { ...order, ...patch });
    assert.equal((await send({ gasMaterial: 'Urine' })).status, 400);
    assert.equal((await send({ gasMaterial: undefined })).status, 400);
    assert.equal((await send({ testIds: ['ph'], material: undefined, gasMaterial: undefined })).status, 400);
    assert.equal((await send({ testIds: ['ph', 'glucose'], material: undefined, gasMaterial: undefined })).status, 400);
    assert.equal((await send({ material: 'Venous blood' })).status, 400);
    assert.equal((await send({ testIds: ['glucose', 'culture'] })).status, 400);
    const saved = await send({});
    assert.equal(saved.status, 200, saved.data.error);
    const [serum, gas, culture] = saved.data.orders.slice(-3);
    assert.deepEqual([serum.testIds, serum.priority, serum.material], [['glucose'], 'routine', undefined]);
    assert.deepEqual([gas.specimen, gas.material, gas.priority], ['Venous blood · blood gas syringe', 'Venous blood', 'urgent']);
    assert.deepEqual([culture.material, culture.priority], ['Urine', 'routine']);
    const mixed = splitOrderCommand({ testIds: ['ph', 'glucose'], timing: 'now', priority: 'urgent', material: 'Capillary blood', pointOfCare: true });
    const drafts = mixed.map(group => draftOrder(group, maya));
    const bedside = drafts.find(item => item.testIds.includes('ph')), tube = drafts.find(item => item.testIds.includes('glucose'));
    assert.deepEqual([bedside.material, bedside.pointOfCare, tube.material, tube.pointOfCare], ['Capillary blood', true, undefined, undefined]);
  } finally { await app.close(); }
});

test('an urgent procedure keeps its agreed time, meal-time collections repeat, and a urine test is its own order', () => {
  const record = { patient: { id: 'P1' }, encounters: [{ id: 'current' }] }, book = { config: defaultOrderConfig, slots: [], serviceOrders: [], imagingOrders: [] };
  const fields = { 'Anticoagulant or antiplatelet medicine in use': false }, agreed = tallinnTimeToISO(`${tomorrow}T06:30`);
  const urgent = plannedAt => draftServiceOrders({ serviceId: 'services-gastroscopy', encounterId: 'current', priority: 'Urgent', plannedAt, fields }, { record, book });
  assert.equal(urgent(agreed)[0].plannedAt, new Date(agreed).toISOString(), 'outside the open slots');
  assert.throws(() => urgent('2020-01-01T06:30:00Z'), /urgent order/);
  const series = draftOrderSeries({ testIds: ['pocglucose'], timing: 'now', priority: 'routine', repeat: { every: 'meals', count: 6 } }, maya);
  assert.deepEqual(series.map(item => new Date(item.scheduledAt).toLocaleString('sv-SE', { timeZone: 'Europe/Tallinn' }).slice(11, 16)), ['11:30', '17:30', '21:30', '07:30', '11:30', '17:30']);
  assert.throws(() => draftOrderSeries({ testIds: ['hb'], timing: 'now', priority: 'routine', repeat: { every: 24, count: 15 } }, maya));
  const drafts = splitOrderCommand({ testIds: ['creatinine', 'egfr', 'urate', 'upcr'], timing: 'now', priority: 'routine', urgentTestIds: ['upcr'] }).map(group => draftOrderSeries(group, maya)[0]);
  assert.deepEqual(drafts.map(item => [item.testIds.join(), item.specimen, item.priority]), [['creatinine,urate,egfr', 'Blood · serum', 'routine'], ['upcr', 'Urine · spot sample', 'urgent']]);
  assert.equal(draftOrder({ panelId: 'gas', material: 'Venous blood', timing: 'now', priority: 'urgent' }, maya).specimen, 'Venous blood · blood gas syringe');
  assert.throws(() => draftOrder({ testIds: ['crp'], material: 'Venous blood', timing: 'now', priority: 'routine' }, maya), 'a blood gas sample type only for blood gases');
});

test('a procedure is completed with its protocol and specimen order; a nurse may start an ECG but no other service', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const minutesAgo = minutes => new Date(Date.parse(demoNow) - minutes * 60000).toISOString();
    let response = await doctor('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: 'services-gastroscopy', priority: 'Urgent', plannedAt: minutesAgo(-60), fields: { 'Anticoagulant or antiplatelet medicine in use': false } });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const order = response.data.serviceOrders.at(-1);
    assert.equal((await doctor(`/service-orders/${order.id}/accept`, 'POST', { expectedVersion: 1 })).status, 200);
    const protocol = { endAt: minutesAgo(10), operator: 'Andres Tamm', sedation: 'Conscious sedation', specimen: 'Gastric antrum biopsy ×2', device: '' };
    const done = body => doctor(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 2, performedAt: minutesAgo(40), findings: 'Antral gastritis.', ...body });
    assert.equal((await done({ protocol: { ...protocol, sedation: 'Hypnosis' } })).status, 400);
    assert.equal((await done({ protocol: { ...protocol, endAt: minutesAgo(50) } })).status, 400, 'the end is not before the start');
    response = await done({ protocol });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const saved = response.data.serviceOrders.find(item => item.id === order.id), histology = response.data.orders.find(item => item.id === saved.protocol.specimenOrderId);
    assert.deepEqual([saved.status, saved.protocol.endAt, histology.testIds, histology.surgicalSpecimen.site], ['Done', minutesAgo(10), ['histology'], 'Gastric antrum biopsy ×2']);

    const services = (await doctor('/workspace')).data.orderConfig.services, ecg = services.find(item => item.label === 'ECG'), other = services.find(item => item.label !== 'ECG');
    const start = serviceId => nurse('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId, priority: 'Urgent', plannedAt: null });
    assert.equal((await start(other.id)).status, 403);
    assert.equal((await start(ecg.id)).status, 200);
  } finally { await app.close(); }
});
