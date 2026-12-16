import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { tallinnTimeToISO } from '../ehr/model.js';

test('opening several periods validates the entire schedule before booking in time order', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as(), nurse = await app.as('demo-jaana');
    const clinic = 'Internal medicine', request = { patientId: 'DEMO-2048', clinic, channel: 'SMS' };
    const joined = await doctor('/calendar/waiting', 'POST', request);
    assert.equal(joined.status, 200);
    const initial = joined.data.outpatient;
    const common = { userId: 'demo-andres', clinic, room: 'Consultation 3' };
    const morning = { weekdays: [6], validFrom: '2026-12-05', validTo: '2026-12-06', from: '09:00', to: '10:00', slotMinutes: 30 };
    const afternoon = { ...morning, from: '14:00', to: '16:00', slotMinutes: 20 };
    const open = periods => doctor('/calendar/templates', 'POST', { ...common, periods });
    assert.equal((await nurse('/calendar/templates', 'POST', { ...common, periods: [morning] })).status, 403);
    for (const invalid of [[], null, [null], [morning, { ...afternoon, userId: 'demo-eleri' }], [{ ...morning, weekdays: [1] }]]) {
      assert.equal((await open(invalid)).status, 400);
    }
    assert.equal((await open([morning, { ...morning, from: '09:30' }])).status, 409);
    const afterConflict = (await doctor('/workspace')).data.outpatient;
    assert.equal(afterConflict.templates.length, initial.templates.length);
    assert.deepEqual(afterConflict.waiting, initial.waiting);
    assert.equal(afterConflict.appointments.length, initial.appointments.length);
    const nextWeek = { ...morning, validFrom: '2026-12-06', validTo: '2026-12-12' };
    const result = await open([nextWeek, afternoon, morning]);
    assert.equal(result.status, 200, result.data.error);
    const { outpatient, outbox } = result.data;
    assert.equal(outpatient.templates.length, initial.templates.length + 3);
    assert.deepEqual(outpatient.waiting, []);
    const booked = outpatient.appointments.filter(row => !initial.appointments.some(item => item.id === row.id));
    assert.equal(booked.length, 1);
    assert.equal(booked[0].start, tallinnTimeToISO('2026-12-05T09:00'));
    assert.equal(outbox.filter(row => row.appointmentId === booked[0].id).length, 1);
  } finally { await app.close(); }
});

test('new clinic hours fill eligible waiting requests in order and queue only the chosen demo channel', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as(), student = await app.as('demo-kai');
    const route = '/calendar/waiting', clinic = 'Internal medicine';
    const first = { patientId: 'DEMO-2048', clinic, userId: 'demo-andres', channel: 'SMS' };
    const second = { patientId: 'DEMO-2051', clinic, channel: 'E-mail' };
    const join = entry => doctor(route, 'POST', entry);
    assert.equal((await student(route, 'POST', first)).status, 403);
    assert.equal((await join({ ...first, patientId: 'DEMO-2062' })).status, 403, 'Joining requires access to the chart');
    for (const invalid of [{ channel: 'fax' }, { clinic: 'unknown' }, { userId: 'demo-kai' }, { to: 'someone@example.org' }]) {
      assert.equal((await join({ ...first, ...invalid })).status, 400);
    }
    const added = await join(first);
    assert.equal(added.status, 200, added.data.error);
    assert.equal((await join(first)).status, 409);
    assert.deepEqual((await student('/workspace')).data.outpatient.waiting, []);
    const remove = route + '/' + added.data.outpatient.waiting[0].id + '/remove';
    const reason = { patientId: first.patientId, reason: 'Changed plans' };
    assert.equal((await doctor(remove, 'POST', reason)).status, 200);
    assert.equal((await doctor(remove, 'POST', reason)).status, 409);
    assert.equal((await join(first)).status, 200);
    const another = await join(second);
    assert.equal(another.status, 200, another.data.error);
    const hours = { userId: 'demo-andres', clinic, room: 'Consultation 3', weekdays: [6], from: '09:00', to: '10:00',
      slotMinutes: 30, validFrom: '2026-12-05', validTo: '2026-12-05' };
    const restricted = await doctor('/calendar/templates', 'POST', { ...hours, from: '08:00', to: '09:00', restriction: 'referral', ruleMode: 'warn' });
    assert.equal(restricted.data.outpatient.waiting.length, 2);
    const opened = await doctor('/calendar/templates', 'POST', hours);
    assert.equal(opened.status, 200, opened.data.error);
    const { outpatient, outbox } = opened.data;
    assert.deepEqual(outpatient.waiting, []);
    const bookings = outpatient.appointments.filter(item => item.templateId === outpatient.templates.at(-1).id);
    assert.deepEqual(bookings.map(item => [item.patientId, item.start]), [
      [first.patientId, tallinnTimeToISO('2026-12-05T09:00')], [second.patientId, tallinnTimeToISO('2026-12-05T09:30')],
    ]);
    const messages = outbox.filter(row => row.event === 'Appointment booked');
    assert.deepEqual(messages.map(item => [item.appointmentId, item.channel, item.status]), [
      [bookings[0].id, 'SMS', 'Not sent (demo)'], [bookings[1].id, 'E-mail', 'Not sent (demo)'],
    ]);
    for (const message of messages) {
      const patient = opened.data.records.find(row => row.patient.id === message.patientId).patient;
      assert.equal(message.to, patient.contact[message.channel === 'SMS' ? 'phone' : 'email']);
    }
    assert.equal((await join(first)).status, 409, 'No duplicate pending visit');
    const request = { ...first, clinic: 'Nephrology', userId: 'demo-eleri' };
    assert.equal((await join(request)).status, 200);
    const otherHours = { ...hours, clinic: request.clinic, room: 'Nephrology consultation', from: '10:00', to: '11:00' };
    const wrongDoctor = await doctor('/calendar/templates', 'POST', otherHours);
    assert.equal(wrongDoctor.data.outpatient.waiting[0].userId, request.userId, 'Doctor preference is binding');
    const later = { ...otherHours, userId: request.userId, from: '11:00', to: '12:00' };
    const sameDay = await doctor('/calendar/templates', 'POST', later);
    assert.equal(sameDay.data.outpatient.waiting.length, 1, 'Same-day warning requires manual review');
    const manual = await doctor('/appointments', 'POST', {
      patientId: first.patientId, templateId: sameDay.data.outpatient.templates.at(-1).id, start: tallinnTimeToISO('2026-12-05T11:00'),
      visitType: 'Outpatient visit', priority: 'Routine', confirmWarnings: true,
    });
    assert.equal(manual.status, 200, manual.data.error);
    assert.deepEqual(manual.data.outpatient.waiting, [], 'A matching manual booking closes the request');
    assert.equal(manual.data.outbox.filter(row => row.event === 'Appointment booked').length, 2, 'Only automatic bookings trigger these messages');
  } finally { await app.close(); }
});
