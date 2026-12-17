import test from 'node:test';
import assert from 'node:assert/strict';
import { availabilityIndex, availabilityDays } from '../ehr/portal-availability.js';
import { startEhr } from '../scripts/clinical-review/harness.mjs';
import { patientRecords, tallinnTimeToISO } from '../ehr/model.js';
import { cutoff, defaultPolicies, exchangeCycle, fitsWindow } from '../ehr/reservations.js';
import { freeTimes, studiesOf, bookOf } from '../ehr/orders.js';

const patients = ['DEMO-2048', 'DEMO-2051', 'DEMO-2062'];
const when = day => tallinnTimeToISO(day + 'T09:00');
const days = ['2026-12-14', '2026-12-15', '2026-12-16'];
const request = day => ({ expectedVersion: 1, auto: true, exchange: true, notice: 24,
  windows: [{ from: day, to: day, after: '09:00', before: '09:30', days: [1, 2, 3, 4, 5] }] });
function ok(result) {
  assert.equal(result.status, 200, result.data.error);
  return result.data;
}
async function portal(app, patientId) {
  const call = app.client();
  ok(await call('/portal/session', 'POST', { personalCode: patientRecords.find(r => r.patient.id === patientId).patient.personalCode }));
  return (path = 'me', body) => call('/portal/' + path, body ? 'POST' : 'GET', body);
}
async function book(call, patientId, day) {
  const result = ok(await call('/appointments', 'POST', { patientId, templateId: 'TPL-ELENA-IM', start: when(day),
    priority: 'Routine', reason: 'Follow-up', visitType: 'Follow-up visit', confirmWarnings: true }));
  return result.outpatient.appointments.find(row => row.start === when(day) && row.templateId === 'TPL-ELENA-IM');
}

test('Tallinn windows include the entire visit and three-way exchanges require a closed cycle', () => {
  assert.equal(fitsWindow(request(days[0]).windows, when(days[0]), 30), true);
  assert.equal(fitsWindow(request(days[0]).windows, when(days[0]), 31), false);
  assert.equal(new Date(cutoff(when(days[0]), 2, true)).toISOString(), tallinnTimeToISO('2026-12-11T16:00'));
  const rows = patients.map((patientId, i) => ({ patientId, i }));
  const accepts = (a, b) => (a.i + 1) % 3 === b.i;
  assert.equal(exchangeCycle(rows[0], rows, accepts, 2), undefined);
  assert.deepEqual(exchangeCycle(rows[0], rows, accepts, 3), rows);
});

test('three patients exchange original appointments atomically, privately and only once', async t => {
  const app = await startEhr(); t.after(app.close);
  const staff = app.client(), portals = [], bookings = [];
  for (const [i, patient] of patients.entries()) {
    bookings.push(await book(staff, patient, days[i]));
    portals.push(await portal(app, patient));
  }
  const route = i => 'appointments/' + bookings[i].id + '/request';
  assert.equal((await portals[1](route(0), request(days[1]))).status, 404);
  assert.equal((await portals[0](route(0), { ...request(days[1]), windows: [] })).status, 400);
  const slots = ok(await portals[0]('appointments/' + bookings[0].id + '/slots?from=' + days[0])).slots;
  assert.ok(slots.length && slots.every(slot => !slot.patientId && !days.some(day => slot.start === when(day))));
  for (let i = 0; i < 3; i++) {
    const view = ok(await portals[i](route(i), request(days[(i + 1) % 3])));
    assert.equal(JSON.stringify(view.reservationNotices).includes(patients[(i + 1) % 3]), false);
    if (i < 2) assert.equal(view.appointments.find(row => row.id === bookings[i].id).start, when(days[i]));
  }
  for (let i = 0; i < 3; i++) {
    const view = ok(await portals[i]()), row = view.appointments.find(row => row.id === bookings[i].id);
    assert.equal(row.start, when(days[(i + 1) % 3]));
    assert.equal(row.version, 2);
    assert.equal(row.reservation.request, undefined);
    assert.equal(view.reservationNotices[0].event, 'Moved');
  }
  assert.equal((await portals[0](route(0), request(days[1]))).status, 409);
});

test('late cancellation becomes a report, policies are versioned and restricted, offers need consent', async t => {
  const app = await startEhr(); t.after(app.close);
  const staff = app.client(), call = await portal(app, patients[2]);
  const late = { expectedVersion: 1, reason: 'Cannot travel' };
  assert.equal((await call('appointments/APT-NORA/cancel', late)).status, 409);
  const reported = ok(await call('appointments/APT-NORA/report', late)).appointments.find(row => row.id === 'APT-NORA');
  assert.equal(reported.status, 'Booked');
  assert.equal(reported.reservation.request.status, 'Reported');
  const resolution = { patientId: patients[2], bookingId: reported.id, revision: reported.reservation.request.revision };
  const denied = app.client('demo-kai');
  assert.equal((await denied('/reservations/resolve', 'POST', resolution)).status, 403);
  ok(await staff('/patients/' + patients[2] + '/access', 'POST', { reason: { kind: 'treatment' } }));
  ok(await staff('/reservations/resolve', 'POST', resolution));
  assert.equal((await staff('/reservations/resolve', 'POST', resolution)).status, 409);
  assert.equal(ok(await call()).reservationNotices[0].event, 'Resolved');
  assert.equal((await app.client('demo-eleri')('/admin/reservations', 'POST', defaultPolicies)).status, 403);
  assert.equal((await staff('/admin/reservations', 'POST', { ...defaultPolicies, maxCycle: 4 })).status, 400);
  ok(await staff('/admin/reservations', 'POST', defaultPolicies));
  assert.equal((await staff('/admin/reservations', 'POST', defaultPolicies)).status, 409);
  const visit = await book(staff, patients[2], days[0]), route = 'appointments/' + visit.id + '/';
  const submitted = ok(await call(route + 'request', { ...request(days[1]), auto: false, exchange: false }));
  const offer = submitted.appointments.find(row => row.id === visit.id).reservation.request;
  assert.equal(offer.status, 'Offered');
  assert.equal(offer.offer, when(days[1]));
  const moved = ok(await call(route + 'accept', { expectedVersion: 1, revision: offer.revision }));
  assert.equal(moved.appointments.find(row => row.id === visit.id).start, offer.offer);
});

test('patient moves gastroscopy to a free time and releases the slot without cancelling the order', async t => {
  const app = await startEhr(); t.after(app.close);
  const staff = app.client(), data = ok(await staff('/workspace'));
  const study = studiesOf(data.orderConfig).find(row => row.label === 'Gastroscopy');
  const plannedAt = freeTimes(study, days[0], bookOf(data))[0];
  const order = ok(await staff('/service-orders', 'POST', { patientId: patients[0], encounterId: 'current', serviceId: study.id, priority: 'Routine',
    plannedAt, fields: { 'Anticoagulant or antiplatelet medicine in use': false } })).serviceOrders.at(-1);
  const call = await portal(app, patients[0]), path = 'appointments/' + order.id + '/';
  const slots = ok(await call(path + 'slots?from=' + days[0])).slots;
  assert.ok(slots.length && slots.every(slot => slot.start !== plannedAt));
  const result = ok(await call(path + 'move', { expectedVersion: 1, ...slots[0] }));
  assert.equal(result.appointments.find(row => row.id === order.id).start, slots[0].start);
  ok(await call(path + 'cancel', { expectedVersion: 2, reason: 'Unable to attend' }));
  const changed = ok(await staff('/workspace')).serviceOrders.find(row => row.id === order.id);
  assert.equal(changed.plannedAt, null);
  assert.equal(changed.status, order.status);
});

test('Leo may transfer an existing staff-booked dialysis session anywhere in the shared week, without an extra booking', async t => {
  const app = await startEhr(); t.after(app.close);
  const staff = app.client(), patientId = patients[1], call = await portal(app, patientId);
  const start = tallinnTimeToISO(days[0] + 'T07:30');
  const template = { userId: null, clinic: 'Dialysis', room: 'Keila station 5', deviceId: null, weekdays: [1, 2, 3], from: '07:30', to: '11:30', slotMinutes: 240, validFrom: days[0], validTo: '2027-01-31', restriction: null, ruleMode: 'block' };
  const external = ok(await staff('/calendar/templates', 'POST', template)).outpatient.templates.at(-1);
  for (const day of [days[0], days[2]]) ok(await staff('/appointments', 'POST', { patientId, templateId: 'TPL-RILEY-HD1', start: tallinnTimeToISO(day + 'T07:30'), priority: 'Routine', reason: 'Haemodialysis session', visitType: 'Procedure', confirmWarnings: true }));
  const original = ok(await call()).appointments.find(item => item.start === start);
  const path = 'appointments/' + original.id + '/';
  assert.ok(original.reservation.canMove && original.reservation.existingWeek);
  const slots = ok(await call(path + 'slots?from=' + days[0])).slots;
  assert.ok(slots.some(slot => slot.start === start && slot.templateId === external.id));
  assert.ok(slots.some(slot => slot.room.includes('Pärnu')));
  assert.ok(slots.every(slot => slot.start < '2026-12-21' && !slot.start.startsWith(days[2])));
  const transfer = { expectedVersion: 1, start, templateId: external.id };
  assert.equal((await call(path + 'move', { ...transfer, start: '2026-12-21T05:30:00.000Z' })).status, 409);
  assert.equal((await call(path + 'move', { ...transfer, templateId: 'TPL-ELENA-IM' })).status, 409);
  const result = ok(await call(path + 'move', transfer));
  const moved = result.appointments.find(item => item.id === original.id);
  assert.deepEqual([moved.start, moved.room, moved.deviceId, moved.version], [start, template.room, null, 2]);
  assert.equal(result.appointments.filter(item => item.clinic === 'Dialysis').length, 2);
  assert.equal((await call('dialysis-bookings', { templateId: 'TPL-RILEY-HD1', start })).status, 409);
  const preference = { ...request(days[1]), expectedVersion: 2, location: 'Uku General Hospital' };
  preference.windows[0].after = '07:30';
  preference.windows[0].before = '11:30';
  const changed = ok(await call(path + 'request', preference));
  assert.equal(changed.appointments.find(item => item.id === original.id).room, preference.location);
  assert.equal(changed.reservationNotices[0].room, preference.location);
});

test('vacancies are filled on cancellation, stale edits fail and two matching requests can swap', async t => {
  const app = await startEhr(); t.after(app.close);
  const staff = app.client();
  const a = await book(staff, patients[0], days[0]), b = await book(staff, patients[1], days[1]);
  const first = await portal(app, patients[0]), second = await portal(app, patients[1]);
  const route = id => 'appointments/' + id + '/request';
  ok(await first(route(a.id), request(days[1])));
  assert.equal((await first(route(a.id), request(days[1]))).status, 409);
  ok(await second(route(b.id), request(days[0])));
  assert.equal(ok(await first()).appointments.find(item => item.id === a.id).start, when(days[1]));
  ok(await first(route(a.id), { ...request(days[0]), expectedVersion: 2 }));
  ok(await staff('/appointments/' + b.id + '/cancel', 'POST', { expectedVersion: 2, reason: 'Change of plans' }));
  assert.equal(ok(await first()).appointments.find(item => item.id === a.id).start, when(days[0]));
});

async function imagingBooking(staff, patientId, modality, day) {
  ok(await staff('/patients/' + patientId + '/access', 'POST', { reason: { kind: 'treatment' } }));
  const body = { patientId, encounterId: 'current', studyId: 'imaging-' + modality, modality, region: 'head', contrast: false, priority: 'Routine',
    question: 'Demo follow-up.', fields: {}, scheduledAt: when(day) };
  return ok(await staff('/imaging-orders', 'POST', body)).imagingOrders.at(-1);
}

test('a CT can change hospitals at the same time and return to its scanner without changing the order', async t => {
  const app = await startEhr(); t.after(app.close);
  const staff = app.client(), call = await portal(app, patients[0]);
  const order = await imagingBooking(staff, patients[0], 'ct', days[0]);
  const path = 'appointments/' + order.id + '/';
  const slots = ok(await call(path + 'slots?from=' + days[0])).slots;
  assert.deepEqual([...new Set(slots.map(slot => slot.hospitalId))].sort(), ['central', 'lakeside', 'north-coast']);
  const target = slots.find(slot => slot.start === order.scheduledAt && slot.hospitalId === 'lakeside');
  assert.equal(target.room, 'Uku General Hospital');
  assert.equal((await call(path + 'move', { expectedVersion: 1, start: target.start, hospitalId: 'harbour-rehab' })).status, 409);
  assert.equal((await call(path + 'move', { expectedVersion: 1, ...target, room: 'Wrong site' })).status, 409);
  const moved = ok(await call(path + 'move', { expectedVersion: 1, ...target }));
  assert.equal(moved.appointments.find(item => item.id === order.id).room, target.room);
  assert.equal(moved.reservationNotices[0].room, target.room);
  assert.ok(moved.access.some(entry => entry.action === 'record.interface' && entry.recipient === target.room));
  const overlap = await staff('/imaging-orders', 'POST', { patientId: patients[0], encounterId: 'current', studyId: order.studyId,
    modality: 'ct', destinationId: target.hospitalId, region: 'head', contrast: false, priority: 'Routine',
    question: 'Demo follow-up.', fields: {}, scheduledAt: tallinnTimeToISO(days[0] + 'T09:05') });
  assert.equal(overlap.status, 409);
  const saved = async () => ok(await staff('/workspace')).imagingOrders.find(row => row.id === order.id);
  const away = await saved();
  assert.equal(away.machineId, undefined);
  assert.equal(away.destinationId, 'lakeside');
  assert.equal(away.accession, order.accession);
  assert.equal(away.question, order.question);
  const back = ok(await call(path + 'slots?from=' + days[0])).slots.find(slot => slot.start === order.scheduledAt && slot.hospitalId === 'central');
  ok(await call(path + 'move', { expectedVersion: 2, ...back }));
  const restored = await saved();
  assert.equal(restored.machineId, order.machineId);
  assert.equal(restored.destinationId, undefined);
  assert.equal(restored.portalOrigin, undefined);
});

test('two matching CT requests can exchange hospitals while keeping the same start', async t => {
  const app = await startEhr(); t.after(app.close);
  const staff = app.client(), [a, b] = await Promise.all(patients.slice(0, 2).map(p => portal(app, p)));
  const first = await imagingBooking(staff, patients[0], 'ct', days[0]);
  const path = 'appointments/' + first.id + '/';
  const away = { start: first.scheduledAt, hospitalId: 'lakeside', expectedVersion: 1 };
  ok(await a(path + 'move', away));
  const second = await imagingBooking(staff, patients[1], 'ct', days[0]);
  const other = 'appointments/' + second.id + '/';
  assert.equal((await b(other + 'move', away)).status, 409);
  const preference = request(days[0]);
  preference.windows[0].before = '09:20';
  const waiting = ok(await a(path + 'request', { ...preference, expectedVersion: 2, location: 'Taara Regional Hospital' }));
  assert.equal(waiting.appointments.find(item => item.id === first.id).reservation.request.status, 'Waiting');
  const moved = ok(await b(other + 'request', { ...preference, location: 'Uku General Hospital' }));
  assert.equal(moved.appointments.find(item => item.id === second.id).hospitalId, 'lakeside');
  const back = ok(await a()).appointments.find(item => item.id === first.id);
  assert.equal(back.hospitalId, 'central');
  assert.equal(back.start, first.scheduledAt);
  assert.equal(back.reservation.request, undefined);
});

test('X-ray offers reserve partner capacity and closing partner hours invalidates unaccepted offers', async t => {
  const app = await startEhr(); t.after(app.close);
  const staff = app.client(), [a, b] = await Promise.all(patients.slice(0, 2).map(p => portal(app, p)));
  const first = await imagingBooking(staff, patients[0], 'xr', days[0]);
  const second = await imagingBooking(staff, patients[1], 'xr', days[1]);
  const path = 'appointments/' + first.id + '/', other = 'appointments/' + second.id + '/';
  const window = { ...request(days[2]), auto: false, exchange: false, location: 'Koit General Hospital' };
  const away = { start: when(days[2]), hospitalId: 'harbour-rehab', expectedVersion: 1 };
  assert.equal((await b(path + 'move', away)).status, 404);
  assert.equal((await a(path + 'request', { ...window, location: 'Unknown' })).status, 400);
  const find = view => ok(view).appointments.find(row => row.id === first.id);
  const offer = find(await a(path + 'request', window)).reservation.request;
  assert.equal(offer.offer, away.start);
  assert.equal((await b(other + 'move', { ...away, start: tallinnTimeToISO(days[2] + 'T09:05') })).status, 409);
  const config = ok(await staff('/workspace')).orderConfig;
  const hours = portalHours => staff('/order-config/imagingSites', 'POST', { expectedVersion: config.versions.imagingSites,
    items: config.imagingSites.map(site => site.label === window.location ? { ...site, portalHours } : site) });
  assert.equal((await hours('17:00-10:00')).status, 400);
  ok(await hours(''));
  assert.equal(find(await a()).reservation.request, undefined);
  assert.equal((await a(path + 'accept', { expectedVersion: 1, revision: offer.revision })).status, 409);
  assert.equal((await b(other + 'move', away)).status, 409);
  assert.equal(find(await a()).start, first.scheduledAt);
});

test('MRI rescheduling retains the protocol and scanner and rejects short notice', async t => {
  const app = await startEhr(); t.after(app.close);
  const staff = app.client(), patientId = patients[0], data = ok(await staff('/workspace'));
  const study = studiesOf(data.orderConfig).find(row => row.id === 'imaging-mr'), machineId = 'machine-mr-15';
  const scheduledAt = freeTimes(study, days[1], bookOf(data), null, machineId)[0];
  const body = { patientId, encounterId: 'current', studyId: study.id, modality: 'mr', region: 'head', contrast: false, priority: 'Routine',
    question: 'Scanner-specific MRI protocol.', fields: { 'Pacemaker or ICD': false, 'Other implants': false, 'Metal fragments': false, Claustrophobia: false }, machineId, scheduledAt };
  const order = ok(await staff('/imaging-orders', 'POST', body)).imagingOrders.at(-1);
  const call = await portal(app, patientId), route = 'appointments/' + order.id + '/';
  const appointment = ok(await call()).appointments.find(item => item.id === order.id);
  assert.ok(appointment.reservation.canMove);
  assert.equal(appointment.reservation.move, 72);
  assert.equal((await call(route + 'move', { expectedVersion: 1, start: when('2026-12-05') })).status, 409);
  const slots = ok(await call(route + 'slots?from=' + days[0])).slots;
  ok(await call(route + 'move', { expectedVersion: 1, start: slots[0].start }));
  const updated = ok(await staff('/workspace')).imagingOrders.find(item => item.id === order.id);
  assert.deepEqual([updated.machineId, updated.studyId, updated.scheduledAt], [machineId, study.id, slots[0].start]);
});

test('edits, withdrawals and clock-driven expiry keep the original appointment', async t => {
  const app = await startEhr(); t.after(app.close);
  const staff = app.client(), call = await portal(app, patients[0]);
  const visit = await book(staff, patients[0], days[0]), route = 'appointments/' + visit.id + '/';
  const row = view => ok(view).appointments.find(item => item.id === visit.id);
  const preferences = request(days[1]);
  preferences.windows[0].after = '17:00';
  preferences.windows[0].before = '18:00';
  const original = row(await call(route + 'request', preferences)).reservation.request;
  const edited = row(await call(route + 'request', { ...preferences, revision: original.revision, notice: 96 })).reservation.request;
  assert.equal(edited.notice, 96);
  assert.equal((await call(route + 'withdraw', { revision: original.revision, expectedVersion: 1 })).status, 409);
  assert.equal(row(await call(route + 'withdraw', { revision: edited.revision, expectedVersion: 1 })).reservation.request, undefined);
  const fresh = row(await call(route + 'request', preferences)).reservation.request;
  assert.equal(fresh.expires, when('2026-12-11'));
  const clock = ok(await staff('/clock'));
  ok(await staff('/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-11T09:00', expectedVersion: clock.version }));
  const view = await call();
  assert.equal(row(view).start, visit.start);
  assert.equal(row(view).reservation.request, undefined);
  assert.equal(view.data.reservationNotices[0].event, 'Expired');
  assert.equal((await call(route + 'request', preferences)).status, 409);
});

test('dialysis availability groups hundreds of slots by local day and location before rendering', () => {
  const slots = Array.from({ length: 25 }, (_, n) => Array.from({ length: 10 }, (_, hour) => ({
    room: 'Pärnu station ' + (n + 1), start: new Date(Date.UTC(2026, 11, 15, hour + 5)).toISOString(),
  }))).flat();
  const index = availabilityIndex(slots);
  assert.equal(availabilityDays(index, '', '').get(days[1]).size, 25);
  assert.equal(availabilityDays(index, 'parnu 25', 'am').get(days[1]).get('Pärnu station 25').length, 5);
  assert.equal(availabilityDays(index, 'station 25', 'pm').get(days[1]).get('Pärnu station 25')[0].time, '12:00');
});
