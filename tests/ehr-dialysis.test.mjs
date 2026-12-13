import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { dialysisPlanFor, dialysisBookingProblem } from '../ehr/dialysis.js';
import { checkValues } from '../ehr/specialties.js';
import { tallinnDate } from '../ehr/model.js';

const patientId = 'DEMO-2051';
const values = { sessionsPerWeek: 2, from: '2026-12-01', to: '2026-12-31', allowPatientBooking: true };
const plan = { id: 'PLAN', kind: 'dialysisPlan', status: 'Active', values };
const patient = (specialties = [plan]) => ({ patient: { id: patientId }, specialties });
const appointment = (id, start, status = 'Booked') => ({ id, patientId, start, clinic: 'Dialysis', status });

test('patient dialysis permission uses Tallinn Monday–Sunday weeks and counts all locations', () => {
  const record = patient();
  assert.equal(dialysisPlanFor(record, '2026-12-31'), plan);
  assert.equal(dialysisPlanFor(record, '2027-01-01'), null);
  assert.equal(dialysisBookingProblem(patient([]), [], '2026-12-07T08:00:00+02:00'), 'A doctor must permit patient dialysis booking for this date.');
  assert.match(dialysisBookingProblem(patient([{ ...plan, values: { ...values, allowPatientBooking: false } }]), [], '2026-12-07T08:00:00+02:00'), /doctor must permit/);
  const bookings = [appointment('MON', '2026-12-07T08:00:00+02:00', 'Completed'), appointment('WED', '2026-12-09T08:00:00+02:00')];
  assert.match(dialysisBookingProblem(record, bookings, '2026-12-11T08:00:00+02:00'), /permitted number/);
  assert.match(dialysisBookingProblem(record, bookings, '2026-12-09T14:00:00+02:00'), /on this day/);
  assert.equal(dialysisBookingProblem(record, bookings, '2026-12-13T22:30:00Z'), null, 'Monday in Tallinn starts a new week, even while UTC is Sunday');
  assert.equal(dialysisBookingProblem(record, bookings.map(item => ({ ...item, status: 'Cancelled' })), '2026-12-11T08:00:00+02:00'), null);
  assert.equal(dialysisBookingProblem(record, bookings.map(item => ({ ...item, status: 'No-show' })), '2026-12-11T08:00:00+02:00'), null);
  assert.equal(dialysisBookingProblem(record, bookings, '2026-12-11T08:00:00+02:00', { excludeAppointmentId: 'WED' }), null);
});

test('completed external dialysis consumes permission without counting a linked appointment twice', () => {
  const session = { kind: 'dialysisSession', status: 'Recorded', values: { start: '2026-12-07T08:00:00+02:00', appointmentId: 'MON', location: 'Keila' } };
  const booking = appointment('MON', session.values.start, 'Completed');
  assert.equal(dialysisBookingProblem(patient([plan, session]), [booking], '2026-12-09T08:00:00+02:00'), null);
  const external = { ...session, values: { ...session.values, appointmentId: null, start: '2026-12-09T08:00:00+02:00' } };
  assert.match(dialysisBookingProblem(patient([plan, session, external]), [booking], '2026-12-11T08:00:00+02:00'), /permitted number/);
  assert.equal(dialysisBookingProblem(patient([plan, session, { ...external, status: 'Entered in error' }]), [booking], '2026-12-11T08:00:00+02:00'), null);
  assert.equal(dialysisBookingProblem(patient([plan, session]), [booking], '2026-12-09T08:00:00+02:00', { excludeAppointmentId: 'MON' }), null);
});

test('a linked recorded session consumes its actual day and week after a time correction', () => {
  const permission = { ...plan, values: { ...values, sessionsPerWeek: 1 } };
  const session = { kind: 'dialysisSession', status: 'Recorded', values: { appointmentId: 'MON', start: '2026-12-06T08:00:00+02:00' } };
  const booking = appointment('MON', '2026-12-07T08:00:00+02:00', 'Completed');
  const record = patient([permission, session]);
  assert.match(dialysisBookingProblem(record, [booking], '2026-12-06T14:00:00+02:00'), /on this day/);
  assert.equal(dialysisBookingProblem(record, [booking], '2026-12-09T08:00:00+02:00'), null, 'the completed session belongs to its actual previous week');
  assert.equal(dialysisBookingProblem(record, [{ ...booking, status: 'Cancelled' }], '2026-12-09T08:00:00+02:00'), null);
  assert.match(dialysisBookingProblem(record, [{ ...booking, status: 'Cancelled' }], '2026-12-06T14:00:00+02:00'), /on this day/, 'cancellation cannot remove performed dialysis from the quota');
});

test('dialysis permission rejects invalid frequency, ranges and overlapping active permissions', () => {
  const context = { record: patient(), now: '2026-12-04T10:30:00+02:00' };
  for (const sessionsPerWeek of [0, 1.5, 8]) assert.throws(() => checkValues('dialysisPlan', { ...values, sessionsPerWeek }, { record: patient([]) }));
  assert.throws(() => checkValues('dialysisPlan', { ...values, from: '2026-13-01' }, context), error => error.status === 400);
  assert.throws(() => checkValues('dialysisPlan', { ...values, to: '2026-11-30' }, context), /end date/);
  assert.throws(() => checkValues('dialysisPlan', values, context), /already has/);
  assert.equal(checkValues('dialysisPlan', values, { ...context, id: 'PLAN' }).sessionsPerWeek, 2);
  assert.equal(checkValues('dialysisPlan', { ...values, from: '2027-01-01', to: '2027-02-01' }, context).sessionsPerWeek, 2);
  assert.equal(checkValues('dialysisPlan', values, { record: patient([{ ...plan, status: 'Stopped' }]) }).sessionsPerWeek, 2);
});

test('only doctors grant dialysis permission; stopping it permits replacement', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const body = { patientId, encounterId: null, kind: 'dialysisPlan', values };
    assert.equal((await nurse('/specialties', 'POST', body)).status, 403);
    let result = await doctor('/specialties', 'POST', body);
    assert.equal(result.status, 200);
    const saved = result.data.records.find(item => item.patient.id === patientId).specialties.find(item => item.kind === 'dialysisPlan');
    assert.equal((await doctor('/specialties', 'POST', body)).status, 409);
    assert.equal((await doctor(`/specialties/${saved.id}`, 'PUT', { expectedVersion: saved.version, values: { ...values, sessionsPerWeek: 3 } })).status, 200);
    assert.equal((await doctor(`/specialties/${saved.id}/status`, 'POST', { expectedVersion: 1, to: 'Stopped' })).status, 409, 'permission changes retain optimistic locking');
    assert.equal((await doctor(`/specialties/${saved.id}/status`, 'POST', { expectedVersion: 2, to: 'Stopped' })).status, 200);
    assert.equal((await doctor('/specialties', 'POST', body)).status, 200);
  } finally { await app.close(); }
});

test('dialysis series follows selected weekly days and skips patient clashes', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const series = { patientId, templateId: 'TPL-RILEY-HD1', from: '2026-12-07', sessions: 4, weekdays: [1, 5] };
    for (const weekdays of [[], [2], [1, 1], ['1']]) assert.equal((await doctor('/specialties/dialysis-series', 'POST', { ...series, weekdays })).status, 400);
    assert.equal((await doctor('/specialties/dialysis-series', 'POST', { ...series, from: '2026-13-01' })).status, 400);
    assert.equal((await doctor('/appointments', 'POST', { patientId, templateId: 'TPL-ELENA-IM', start: '2026-12-07T08:00:00+02:00', visitType: 'Procedure', priority: 'Routine', reason: 'Existing procedure', confirmWarnings: true })).status, 200);
    const expectedStarts = ['11', '14', '18', '21'].map(day => `2026-12-${day}T05:30:00.000Z`);
    assert.equal((await doctor('/specialties/dialysis-series', 'POST', { ...series, expectedStarts: ['invalid'] })).status, 400);
    const stale = await doctor('/specialties/dialysis-series', 'POST', { ...series, expectedStarts: ['2026-12-07T05:30:00.000Z', ...expectedStarts.slice(0, 3)] });
    assert.equal(stale.status, 409);
    assert.match(stale.data.error, /times have changed/);
    const result = await doctor('/specialties/dialysis-series', 'POST', { ...series, expectedStarts });
    assert.equal(result.status, 200, JSON.stringify(result.data));
    const sessions = result.data.outpatient.appointments.filter(item => item.patientId === patientId && item.clinic === 'Dialysis');
    assert.deepEqual(sessions.map(item => tallinnDate(item.start)), ['2026-12-11', '2026-12-14', '2026-12-18', '2026-12-21']);
    const second = await doctor('/specialties/dialysis-series', 'POST', { ...series, templateId: 'TPL-RILEY-HD2', from: '2026-12-11', sessions: 1 });
    assert.equal(second.status, 200);
    assert.equal(second.data.outpatient.appointments.filter(item => item.patientId === patientId && item.clinic === 'Dialysis').at(-1).start, '2026-12-25T10:00:00.000Z', 'an already booked dialysis day is skipped across stations; dialysis runs on public holidays');
  } finally { await app.close(); }
});
