import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { patientRecords } from '../ehr/model.js';
import { demoPassword } from '../server/ehr-security.mjs';

const patientId = 'DEMO-2062';
async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-dialysis-portal-'));
  const api = createEhrApi({ databasePath: path.join(directory, 'ehr') });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}/api/ehr`;
  function session() {
    let cookie;
    return async (route, body) => {
      const response = await fetch(origin + route, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
  }
  const doctor = session(), portal = session();
  assert.equal((await doctor('/session', { userId: 'demo-andres', password: demoPassword })).status, 200);
  assert.equal((await doctor(`/patients/${patientId}/access`, { reason: { kind: 'treatment' } })).status, 200);
  const personalCode = patientRecords.find(record => record.patient.id === patientId).patient.personalCode;
  assert.equal((await portal('/portal/session', { personalCode })).status, 200);
  const permission = async (values = {}) => {
    const result = await doctor('/specialties', { patientId, encounterId: null, kind: 'dialysisPlan', values: { sessionsPerWeek: 2, from: '2026-12-07', to: '2026-12-31', allowPatientBooking: true, ...values } });
    assert.equal(result.status, 200, result.data.error);
    return result.data.records.find(record => record.patient.id === patientId).specialties.findLast(item => item.kind === 'dialysisPlan');
  };
  return { doctor, portal, permission, async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}
const booking = (date, templateId = 'TPL-RILEY-HD1') => ({ templateId, start: `${date}T05:30:00.000Z` });

test('patient dialysis booking is permission-bound, private, audited and limited across a local week', async () => {
  const app = await fixture();
  try {
    assert.equal((await app.portal('/portal/dialysis-bookings', booking('2026-12-07'))).status, 409);
    const plan = await app.permission();
    const view = (await app.portal('/portal/me')).data;
    assert.equal(view.dialysis.from, '2026-12-07', 'A future permission opens its own first date');
    assert.equal(view.dialysis.permissions[0].sessionsPerWeek, 2);
    assert.ok(view.dialysis.slots.some(slot => slot.start === booking('2026-12-07').start));
    assert.ok(view.dialysis.slots.every(slot => !Object.hasOwn(slot, 'patientId')), 'Availability exposes no other patient');
    assert.equal((await app.portal('/portal/dialysis-bookings', { ...booking('2026-12-07'), patientId: 'DEMO-2048' })).status, 400);
    assert.equal((await app.portal('/portal/dialysis-bookings', { ...booking('2026-12-07'), templateId: 'TPL-ELENA-IM' })).status, 400);
    assert.equal((await app.portal('/portal/dialysis-bookings', { ...booking('2026-12-07'), start: null })).status, 400);
    assert.equal((await app.portal('/portal/me?dialysisFrom=2026-02-31')).status, 400);
    let result = await app.portal('/portal/dialysis-bookings', booking('2026-12-07'));
    assert.equal(result.status, 200, result.data.error);
    const first = result.data.appointments.find(item => item.clinic === 'Dialysis');
    assert.equal(first.patientId, patientId);
    assert.equal((await app.portal('/portal/dialysis-bookings', { ...booking('2026-12-07', 'TPL-RILEY-HD2'), start: '2026-12-07T10:00:00.000Z' })).status, 409, 'One session per day across locations/stations');
    assert.equal((await app.portal('/portal/dialysis-bookings', booking('2026-12-09'))).status, 200);
    result = await app.portal('/portal/dialysis-bookings', booking('2026-12-11'));
    assert.equal(result.status, 409); assert.match(result.data.error, /permitted number/);
    assert.equal((await app.portal('/portal/appointments/' + first.id + '/cancel', { expectedVersion: first.version, reason: 'Choose Friday instead' })).status, 200);
    assert.equal((await app.portal('/portal/dialysis-bookings', booking('2026-12-11'))).status, 200, 'Cancellation frees the weekly allowance');
    assert.equal((await app.portal('/portal/dialysis-bookings', booking('2026-12-14'))).status, 200, 'The next local week has its own allowance');
    assert.equal((await app.portal('/portal/dialysis-bookings', booking('2027-01-04'))).status, 409, 'No booking after the permission ends');
    const history = (await app.doctor(`/patients/${patientId}/history`)).data.history;
    assert.ok(history.some(item => item.role === 'portal' && item.action === 'appointment.booked'));
    assert.equal((await app.doctor(`/specialties/${plan.id}/status`, { expectedVersion: plan.version, to: 'Stopped' })).status, 200);
    assert.equal((await app.portal('/portal/dialysis-bookings', booking('2026-12-16'))).status, 409, 'Stopping permission applies to an existing portal session');
    assert.deepEqual((await app.portal('/portal/me')).data.dialysis.permissions, []);
  } finally { await app.close(); }
});

test('concurrent portal bookings recheck the weekly allowance and resource availability', async () => {
  const app = await fixture();
  try {
    await app.permission({ sessionsPerWeek: 1 });
    const results = await Promise.all(['2026-12-07', '2026-12-09'].map(date => app.portal('/portal/dialysis-bookings', booking(date))));
    assert.deepEqual(results.map(item => item.status).sort(), [200, 409]);
    const booked = (await app.portal('/portal/me')).data.appointments.filter(item => item.clinic === 'Dialysis');
    assert.equal(booked.length, 1, 'The transaction prevents simultaneous allowance overrun');
    assert.ok((await app.doctor('/workspace')).data.interop.messages.some(item => item.label === 'Dialysis appointment booked by the patient'));
  } finally { await app.close(); }
});

test('patient availability and booking respect staff reservations and another patient has no authority', async () => {
  const app = await fixture();
  try {
    await app.permission({ sessionsPerWeek: 1 });
    const cachedSlot = (await app.portal('/portal/me')).data.dialysis.slots.find(slot => slot.start === booking('2026-12-07').start);
    assert.ok(cachedSlot);
    const staffBooking = await app.doctor('/appointments', { patientId: 'DEMO-2048', ...booking('2026-12-07'), visitType: 'Procedure', priority: 'Routine', reason: 'Haemodialysis session', confirmWarnings: true });
    assert.equal(staffBooking.status, 200, staffBooking.data.error);
    assert.equal((await app.portal('/portal/dialysis-bookings', booking('2026-12-07'))).status, 409, 'A stale available time is checked again on save');
    assert.ok(!(await app.portal('/portal/me')).data.dialysis.slots.some(slot => slot.templateId === cachedSlot.templateId && slot.start === cachedSlot.start));
    assert.equal((await app.doctor('/appointments', { patientId, ...booking('2026-12-09'), visitType: 'Procedure', priority: 'Routine', reason: 'Haemodialysis session', confirmWarnings: true })).status, 200);
    assert.equal((await app.portal('/portal/dialysis-bookings', booking('2026-12-11'))).status, 409, 'Staff bookings consume the same patient allowance');
    const otherCode = patientRecords.find(record => record.patient.id === 'DEMO-2051').patient.personalCode;
    assert.equal((await app.portal('/portal/session', { personalCode: otherCode })).status, 200);
    assert.deepEqual((await app.portal('/portal/me')).data.dialysis.permissions, []);
    assert.equal((await app.portal('/portal/dialysis-bookings', booking('2026-12-14'))).status, 409);
  } finally { await app.close(); }
});
