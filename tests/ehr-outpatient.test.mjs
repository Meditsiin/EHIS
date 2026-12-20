import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { tallinnTimeToISO } from '../ehr/model.js';
import { openReferrals } from '../ehr/referrals.js';
import { seedTemplates, seedAppointments, seedBlocks, initialSchedule, templateSlots, slotProblem, freeSlots, bookingSlotsForDay, resourceUse, dayPlan, checkTemplate, holidayOn } from '../ehr/outpatient.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';
const at = local => tallinnTimeToISO(local);
const visit = (templateId, local, extra = {}) => ({ patientId: maya, templateId, start: at(local), visitType: 'Outpatient visit', priority: 'Routine', reason: 'Review', ...extra });

const appointment = (data, id) => data.outpatient.appointments.find(item => item.id === id);
const newest = data => data.outpatient.appointments.at(-1);

test('calendar defaults follow the clinician identity without guessing a specialty or borrowing another calendar', () => {
  const date = '2026-12-04';
  for (const [id, role] of [['demo-andres', 'doctor'], ['demo-mart', 'doctor'], ['demo-rasmus', 'resident']]) {
    assert.deepEqual(initialSchedule({ id, role }, date), { by: 'doctor', id, range: 'week', date });
  }
  for (const [id, role] of [['demo-katrin', 'physiotherapist'], ['demo-jaana', 'nurse']]) {
    assert.deepEqual(initialSchedule({ id, role }, date), { by: 'doctor', id: '', range: 'week', date }, 'Staff without a clinician calendar start with All doctors');
  }
  const calendar = { templates: seedTemplates, appointments: seedAppointments, blocks: seedBlocks };
  const surgeon = dayPlan(calendar, date, 'doctor', 'demo-mart');
  assert.deepEqual([surgeon.appointments, surgeon.free, surgeon.blocks], [[], [], []], 'A surgeon with no configured slots sees an empty personal calendar');
  const doctor = dayPlan(calendar, date, 'doctor', 'demo-eleri');
  assert.ok(doctor.appointments.some(item => item.id === 'APT-NORA'));
  assert.ok(doctor.appointments.every(item => item.userId === 'demo-eleri'));
  const other = dayPlan(calendar, date, 'doctor', 'demo-andres');
  assert.equal(other.appointments.length, 0, 'Andres does not inherit Eleri’s appointments');
  assert.equal(other.blocks.length, 0, 'An individual calendar excludes other clinicians’ blocks');
  assert.ok(dayPlan(calendar, date, 'doctor', '').blocks.some(block => block.userId === 'demo-eleri'), 'All doctors includes their blocked time');
});

test('slot templates open slots more than a year ahead, skip public holidays, and report clashes', () => {
  const elena = seedTemplates.find(item => item.id === 'TPL-ELENA-IM');
  assert.equal(templateSlots(elena, '2026-12-04').length, 8, 'Friday 08:00–12:00 in 30-minute slots');
  assert.equal(templateSlots(elena, '2026-12-04')[7].start, at('2026-12-04T11:30'));
  assert.equal(holidayOn('2026-12-24'), 'Christmas Eve');
  assert.deepEqual(templateSlots(elena, '2026-12-24'), [], 'No slots on a public holiday');
  assert.deepEqual(templateSlots(elena, '2026-12-05'), [], 'No slots on a weekday outside the template');
  assert.equal(templateSlots(elena, '2027-12-03').length, 8, 'Slots are open a year ahead');
  assert.equal(templateSlots(elena, '2027-07-01')[0].start, at('2027-07-01T08:00'), 'Summer time keeps the local clock time');
  const slot = templateSlots(seedTemplates.find(item => item.id === 'TPL-ELENA-ECHO'), '2026-12-07')[0];
  const booked = { status: 'Booked', userId: 'demo-siim', clinic: 'Other', room: 'Room', deviceId: 'echo', start: slot.start, end: slot.end };
  assert.match(slotProblem(slot, { blocks: [], appointments: [booked] }), /room or device/, 'A device is booked once at a time');
  assert.equal(slotProblem(slot, { blocks: [], appointments: [{ ...booked, status: 'Cancelled' }] }), null, 'A cancelled booking frees the slot');
  assert.match(slotProblem(slot, { blocks: [], appointments: [{ ...booked, deviceId: null, clinic: 'Cardiology', room: 'Echocardiography room' }] }), /room or device/);
  const calendar = { templates: seedTemplates, blocks: [], appointments: [] };
  assert.ok(freeSlots(calendar, { from: '2026-12-04', by: 'device', id: 'echo' }).every(item => item.deviceId === 'echo'));
  assert.equal(dayPlan({ ...calendar, blocks: [{ status: 'Active', deviceId: 'echo', start: slot.start, end: slot.end, reason: 'Maintenance' }] }, '2026-12-07', 'device', 'echo').blocks.length, 1, 'Device maintenance shows in the device day view');
  const use = resourceUse({ ...calendar, appointments: [{ ...booked, userId: 'demo-eleri', clinic: 'Cardiology', room: 'Echocardiography room' }] }, '2026-12-07', 7);
  const echo = use.find(row => row.kind === 'device' && row.id === 'echo');
  assert.deepEqual([echo.open, echo.booked], [240, 30], 'Two two-hour sessions of echo slots, one booked');
  assert.ok(echo.links.has('doctor:demo-eleri') && echo.links.has('room:Cardiology · Echocardiography room'), 'Devices are linked to their room and clinicians');
  const template = { userId: 'demo-rasmus', clinic: 'Internal medicine', room: 'Consultation 2', deviceId: null, weekdays: [6], from: '09:00', to: '11:00', slotMinutes: 30, validFrom: '2026-12-04', validTo: '2028-12-05', restriction: null, ruleMode: 'block' };
  assert.throws(() => checkTemplate(template, { user: { id: 'demo-rasmus', role: 'resident' }, calendar }), /two years/);
  assert.throws(() => checkTemplate({ ...template, validTo: '2027-13-04' }, { user: { id: 'demo-rasmus', role: 'resident' }, calendar }), /two years/);
  assert.equal(checkTemplate({ ...template, validTo: '2027-12-04' }, { user: { id: 'demo-rasmus', role: 'resident' }, calendar }).status, 'Active');
});

test('date-targeted booking exposes every slot beyond the old suggestion limit and frees only the moved appointment', () => {
  const template = { ...seedTemplates[0], id: 'dense', weekdays: [1, 2, 3, 4, 5], from: '08:00', to: '18:00', slotMinutes: 10 };
  const calendar = { templates: [template], blocks: [], appointments: [] };
  const slots = bookingSlotsForDay(calendar, { day: '2027-01-04' });
  assert.equal(slots.length, 60, 'All chosen-day slots are available, including ones after the first 40');
  assert.equal(slots.at(-1).start, at('2027-01-04T17:50'));
  assert.deepEqual(bookingSlotsForDay(calendar, { day: '2027-01-02' }), [], 'A date without opening hours stays unavailable');
  const appointment = { ...slots[0], id: 'moving', status: 'Booked', end: slots[2].end };
  const other = { ...slots[3], id: 'other', status: 'Booked' };
  const moving = bookingSlotsForDay({ ...calendar, appointments: [appointment, other] }, { day: '2027-01-04', appointment });
  assert.ok(moving.some(slot => slot.start === slots[1].start), 'Moving may reuse resources occupied by its own former time');
  assert.ok(!moving.some(slot => slot.start === appointment.start), 'The current slot is not offered as a move');
  assert.ok(!moving.some(slot => slot.start === other.start), 'Other bookings still block their resources');
  const blocked = { ...calendar, blocks: [{ status: 'Active', userId: template.userId, start: at('2027-01-08T10:00'), end: at('2027-01-11T10:00'), reason: 'Multi-day absence' }] };
  assert.equal(dayPlan(blocked, '2027-01-09', 'clinic', template.clinic).blocks.length, 1, 'Multi-day blocks remain visible on closed weekend dates');
});

test('an oncology referral can be booked only in its matching clinic', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), registrar = await app.as('demo-registrar');
    const request = { patientId: maya, encounterId: 'current', targetType: 'outpatient', targetId: 'oncology', priority: 'Routine', question: 'Review the amended pathology report.' };
    assert.equal((await registrar('/referrals', 'POST', request)).status, 403);
    const response = await doctor('/referrals', 'POST', request);
    assert.equal(response.status, 200, JSON.stringify(response.data.error));
    const [referral] = openReferrals(response.data.referrals, { specialtyId: 'oncology', patientId: maya });
    const desk = async id => (await registrar('/workspace?patient=' + id)).data;
    const listed = (await desk(maya)).referrals.find(row => row.id === referral.id);
    assert.deepEqual(Object.keys(listed).sort(), ['createdAt', 'id', 'patientId', 'priority', 'requester', 'status', 'targetId', 'targetType']);
    assert.equal(listed.targetId, 'oncology');
    assert.equal((await desk(nora)).referrals.some(row => row.id === referral.id), false);
    const details = { referralId: referral.id, confirmWarnings: true };
    assert.equal((await registrar('/appointments', 'POST', visit('TPL-ELENA-IM', '2027-05-17T09:00', details))).status, 400);
    const saved = await registrar('/appointments', 'POST', visit('TPL-SIRJE-ONC', '2027-05-17T09:00', details));
    assert.equal(saved.status, 200, JSON.stringify(saved.data.error));
    const booking = (await doctor('/workspace?patient=' + maya)).data.outpatient.appointments.find(item => item.referralId === referral.id);
    assert.deepEqual([booking.patientId, booking.clinic, booking.userId], [maya, 'Oncology', 'demo-sirje']);
    assert.equal((await desk(maya)).referrals.some(row => row.id === referral.id), false);
  } finally { await app.close(); }
});

test('appointment administration uses booking rights without granting clinical chart access', async () => {
  const app = await fixture();
  try {
    const scheduler = await app.as('demo-andres'), clinician = await app.as('demo-eleri');
    const restricted = data => {
      const record = data.records.find(item => item.patient.id === nora);
      assert.equal(record.restricted, true, 'Appointment administration is not a clinical care relationship');
      assert.deepEqual(record.notes, []);
      assert.deepEqual(record.medications, []);
    };
    restricted((await scheduler('/workspace')).data);
    const referralResponse = await clinician('/referrals', 'POST', { patientId: nora, encounterId: 'visit-referral', targetType: 'outpatient', targetId: 'internal-medicine', priority: 'Routine', question: 'Follow-up appointment' });
    assert.equal(referralResponse.status, 200);
    const referral = referralResponse.data.referrals.at(-1);
    let response = await scheduler('/appointments', 'POST', visit('TPL-ELENA-IM', '2027-01-07T09:00', { patientId: nora, referralId: referral.id, confirmWarnings: true }));
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const future = newest(response.data);
    restricted(response.data);
    for (const [expectedVersion, local] of [[1, '2026-12-04T11:00'], [2, '2027-01-04T09:00']]) {
      response = await scheduler('/appointments/APT-NORA/move', 'POST', { expectedVersion, templateId: 'TPL-ELENA-IM', start: at(local), confirmWarnings: true });
      assert.equal(response.status, 200, JSON.stringify(response.data));
      assert.equal(appointment(response.data, 'APT-NORA').start, at(local));
      restricted(response.data);
    }
    assert.equal((await scheduler('/appointments/APT-NORA/move', 'POST', { expectedVersion: 2, start: at('2027-01-04T09:30') })).data.code, 'version_conflict');
    assert.equal((await scheduler('/appointments/APT-NORA/move', 'POST', { expectedVersion: 3, start: at('2027-01-04T09:10') })).status, 400, 'Only real slot starts are accepted');
    const student = await app.as('demo-kai');
    assert.equal((await student('/appointments/APT-NORA/move', 'POST', { expectedVersion: 3, start: at('2027-01-04T09:30') })).status, 403, 'Chart access does not replace the booking right');
    for (const item of [{ id: 'APT-NORA', version: 3 }, future]) {
      response = await scheduler(`/appointments/${item.id}/cancel`, 'POST', { expectedVersion: item.version, reason: 'Patient requested another date' });
      assert.equal(response.status, 200, JSON.stringify(response.data));
      restricted(response.data);
    }
    response = await scheduler('/appointments', 'POST', visit('TPL-ELENA-IM', '2026-12-04T10:30', { patientId: nora, confirmWarnings: true }));
    assert.equal(response.status, 200);
    const missed = newest(response.data);
    response = await scheduler(`/appointments/${missed.id}/no-show`, 'POST', { expectedVersion: 1, reason: 'Patient did not arrive' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    restricted(response.data);
    assert.equal((await scheduler(`/patients/${nora}/history`)).status, 403);
    assert.equal((await scheduler(`/patients/${nora}/extract`)).status, 403);
    assert.equal((await scheduler('/notes', 'POST', { patientId: nora })).status, 403, 'Clinical writes still require chart access');
    const audit = (await scheduler(`/admin/audit?patient=${nora}`)).data.entries;
    assert.ok(audit.some(entry => entry.action === 'appointment.moved') && audit.some(entry => entry.action === 'appointment.cancelled'), 'Scheduling changes remain audited');
  } finally { await app.close(); }
});

test('booking refuses double bookings, closed time and broken rules, and asks to confirm warnings', async () => {
  const app = await fixture();
  try {
    const sam = await app.as('demo-siim'), jamie = await app.as('demo-jaana');
    for (const userId of ['demo-kai', 'demo-katrin']) assert.equal((await (await app.as(userId))('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-04T11:00'))).status, 403, userId);
    assert.equal((await jamie('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-04T11:00'), 'laboratory')).status, 403, 'The clinical workspace is required');
    let response = await jamie('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-04T11:00'));
    assert.equal(response.status, 200, 'Nurses book');
    const booked = newest(response.data);
    assert.deepEqual([booked.id, booked.status, booked.userId, booked.room, booked.end], ['APT-000001', 'Booked', 'demo-siim', 'Consultation 1', at('2026-12-04T11:30')]);
    // patient instructions are optional, checked and kept with the booking.
    assert.equal((await jamie('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-14T09:00', { patientId: leo, instructions: 'x'.repeat(501) }))).status, 400);
    response = await jamie('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-14T09:00', { patientId: leo, visitType: 'Virtual visit', instructions: 'Bring your home blood pressure readings.' }));
    assert.equal(newest(response.data).instructions, 'Bring your home blood pressure readings.');
    assert.equal((await sam('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-04T11:00', { patientId: leo }))).data.error, 'The clinician is already booked at this time.');
    assert.equal((await sam('/appointments', 'POST', visit('TPL-ELENA-IM', '2026-12-04T11:00'))).data.error, 'The patient already has an appointment at this time.');
    for (const [body, status] of [
      [visit('TPL-SAM-IM', '2026-12-04T08:00'), 400], [visit('TPL-SAM-IM', '2026-12-04T11:10'), 400], [visit('TPL-ELENA-IM', '2026-12-24T09:00'), 400],
      [visit('TPL-SAM-IM', '2026-12-21T09:00'), 409], [visit('TPL-SAM-IM', '2026-12-07T09:00', { visitType: 'Walk-in' }), 400], [visit('TPL-SAM-IM', '2026-12-07T09:00', { patientId: 'DEMO-0000' }), 400],
      [visit('TPL-SAM-IM', '2026-12-07T09:00', { extra: true }), 400], [visit('TPL-SAM-CITO', '2026-12-04T12:00'), 409], [visit('TPL-ALEX-OWN', '2026-12-08T13:00'), 409], [visit('TPL-RILEY-FU', '2026-12-08T13:00'), 409],
    ]) assert.equal((await sam('/appointments', 'POST', body)).status, status, JSON.stringify(body));
    assert.equal((await sam('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-21T09:00'))).data.error, 'The clinician has blocked this time.', 'Annual leave blocks the calendar');
    assert.equal((await sam('/appointments', 'POST', visit('TPL-SAM-CITO', '2026-12-04T12:00', { priority: 'Urgent', confirmWarnings: true }))).status, 200, 'Cito slots take urgent bookings');
    assert.equal((await (await app.as('demo-andres'))('/appointments', 'POST', visit('TPL-ALEX-OWN', '2026-12-08T13:00'))).status, 200, 'The owner books their own slot');
    assert.equal((await sam('/appointments', 'POST', visit('TPL-RILEY-FU', '2026-12-10T13:00', { visitType: 'Follow-up visit' }))).status, 200);
    // The echo slots only warn without a referral; a warning must be confirmed.
    response = await sam('/appointments', 'POST', visit('TPL-ELENA-ECHO', '2026-12-07T12:00'));
    assert.equal(response.status, 409);
    assert.deepEqual([response.data.code, response.data.warnings], ['booking_warnings', ['This slot needs a referral.']]);
    response = await sam('/appointments', 'POST', visit('TPL-ELENA-ECHO', '2026-12-07T12:00', { confirmWarnings: true }));
    assert.equal(newest(response.data).deviceId, 'echo');
    assert.deepEqual(newest(response.data).warningsConfirmed, ['This slot needs a referral.']);
    response = await sam('/appointments', 'POST', visit('TPL-ELENA-IM', '2026-12-07T08:00'));
    assert.deepEqual(response.data.warnings, ['The patient has another appointment on this day.']);
    response = await sam('/appointments', 'POST', visit('TPL-ELENA-IM', '2027-11-26T09:00'));
    assert.equal(response.status, 200, 'Bookings can be made a year ahead');
    const history = (await sam(`/patients/${maya}/history`)).data.history.filter(item => item.entityType === 'appointment');
    assert.ok(history.length >= 5 && history.every(item => item.action === 'appointment.booked' && item.canRevert === false), 'Bookings are audited and changed through their status actions');
  } finally { await app.close(); }
});

test('a referral booked into a slot leaves the booking queue until the appointment is cancelled', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), sam = await app.as('demo-siim');
    let response = await alex('/referrals', 'POST', { patientId: maya, encounterId: 'current', targetType: 'outpatient', targetId: 'cardiology', priority: 'Urgent', question: 'Echocardiography for new murmur.' });
    const referral = response.data.referrals[0];
    assert.deepEqual(openReferrals(response.data.referrals).map(item => item.id), [referral.id]);
    assert.equal((await sam('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-07T09:00', { referralId: referral.id }))).data.error, 'Book the referral in its own clinic.');
    response = await sam('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-07T09:00'));
    assert.deepEqual([response.status, response.data.warnings], [200, undefined], 'An open referral to another clinic does not warn');
    response = await sam('/appointments', 'POST', visit('TPL-ELENA-ECHO', '2026-12-11T12:00'));
    assert.ok(response.data.warnings.includes('The patient has an open referral to this clinic. Book from the referral to close it.'));
    response = await sam('/appointments', 'POST', visit('TPL-ELENA-ECHO', '2026-12-11T12:00', { referralId: referral.id, confirmWarnings: true }));
    assert.equal(response.status, 200, 'The urgent referral is due before the slot, so it warns');
    const booked = newest(response.data);
    assert.equal(booked.referralId, referral.id);
    assert.equal(response.data.referrals[0].appointmentId, booked.id);
    assert.deepEqual(openReferrals(response.data.referrals), [], 'A booked referral is no longer open for booking');
    assert.equal((await sam('/appointments', 'POST', visit('TPL-ELENA-ECHO', '2026-12-14T12:00', { referralId: referral.id }))).data.error, 'This referral is no longer open for booking.');
    assert.equal((await sam(`/appointments/${booked.id}/cancel`, 'POST', { expectedVersion: 1 })).status, 400, 'Cancelling needs a reason');
    response = await sam(`/appointments/${booked.id}/cancel`, 'POST', { expectedVersion: 1, reason: 'Patient asked for another day' });
    assert.deepEqual([appointment(response.data, booked.id).status, appointment(response.data, booked.id).cancelReason], ['Cancelled', 'Patient asked for another day']);
    assert.deepEqual(openReferrals(response.data.referrals).map(item => item.id), [referral.id], 'The referral returns to the queue');
  } finally { await app.close(); }
});

test('arrival opens the outpatient encounter, calling in feeds the queue display, finishing closes it', async () => {
  const app = await fixture();
  try {
    const jamie = await app.as('demo-jaana'), kai = await app.as('demo-kai');
    assert.equal((await kai('/appointments/APT-NORA/arrive', 'POST', { expectedVersion: 1 })).status, 403, 'Students read the schedule');
    assert.equal((await jamie('/appointments/APT-NORA/no-show', 'POST', { expectedVersion: 1 })).status, 409, 'No-show only after the appointment time');
    assert.equal((await jamie('/appointments/APT-NORA/finish', 'POST', { expectedVersion: 1 })).status, 409, 'Only an arrived patient finishes a visit');
    let response = await jamie('/appointments/APT-NORA/arrive', 'POST', { expectedVersion: 1 });
    assert.equal(response.status, 200);
    let nora_ = appointment(response.data, 'APT-NORA');
    assert.deepEqual([nora_.status, nora_.encounterId, nora_.queueNumber, nora_.version], ['Arrived', 'current', 'Q001', 2]);
    let record = response.data.records.find(item => item.patient.id === nora);
    const encounter = record.encounters.find(item => item.id === 'current');
    assert.deepEqual([encounter.status, encounter.type, encounter.label, encounter.responsibleUserId, encounter.appointmentId], ['Active', 'Outpatient', 'Follow-up visit', 'demo-eleri', 'APT-NORA'], 'The seeded scheduled visit becomes active');
    assert.deepEqual(record.patient.location, { setting: 'Outpatient', clinic: 'Internal medicine', room: 'Consultation 2' });
    assert.equal((await jamie('/appointments/APT-NORA/call', 'POST', { expectedVersion: 1 })).data.code, 'version_conflict', 'Status changes check the version');
    response = await jamie('/appointments/APT-NORA/call', 'POST', { expectedVersion: 2 });
    response = await jamie('/appointments/APT-NORA/call', 'POST', { expectedVersion: 3 });
    nora_ = appointment(response.data, 'APT-NORA');
    assert.deepEqual([nora_.status, nora_.calls], ['Called in', 2], 'A patient can be called again');
    assert.equal((await jamie('/appointments/APT-NORA/finish', 'POST', { expectedVersion: 4, destination: 'Mars' })).status, 400, 'The outcome must be a known destination');
    response = await jamie('/appointments/APT-NORA/finish', 'POST', { expectedVersion: 4, destination: 'Other hospital' });
    record = response.data.records.find(item => item.patient.id === nora);
    assert.equal(record.encounters.find(item => item.id === 'current').dischargeDestination, 'Other hospital', 'The chosen outcome is kept (CK8)');
    assert.equal(appointment(response.data, 'APT-NORA').status, 'Finished');
    assert.deepEqual([record.encounters.find(item => item.id === 'current').status, record.patient.location.setting], ['Completed', 'Not in care']);
    assert.ok(record.events.some(item => item.encounterId === 'current' && item.label === 'Visit ended'));
    const history = (await jamie(`/patients/${nora}/history`)).data.history;
    assert.deepEqual(history.filter(item => ['appointment', 'encounter'].includes(item.entityType)).map(item => item.action).reverse(), ['encounter.visit-started', 'appointment.arrived', 'appointment.called-in', 'appointment.called-in', 'encounter.visit-ended', 'appointment.finished']);
    assert.ok(history.every(item => !item.canRevert || !['appointment', 'encounter'].includes(item.entityType)), 'Visit steps are not reversed from the history');
    // A new visit in another clinic opens a new encounter in that room.
    response = await jamie('/appointments', 'POST', visit('TPL-ELENA-ECHO', '2026-12-04T13:00', { patientId: nora, visitType: 'Procedure', confirmWarnings: true }));
    const echo = newest(response.data);
    response = await jamie(`/appointments/${echo.id}/arrive`, 'POST', { expectedVersion: 1 });
    record = response.data.records.find(item => item.patient.id === nora);
    assert.match(appointment(response.data, echo.id).encounterId, /^ENC-\d{6}$/);
    assert.deepEqual([record.encounters.at(-1).label, record.encounters.at(-1).location], ['Procedure', 'Cardiology · Echocardiography room']);
    assert.deepEqual(record.patient.location, { setting: 'Outpatient', clinic: 'Cardiology', room: 'Echocardiography room' });
    assert.equal(appointment(response.data, echo.id).queueNumber, 'Q002');
    // An inpatient keeps the ward stay when arriving for an outpatient procedure.
    response = await jamie('/appointments/APT-LEO-ECHO/arrive', 'POST', { expectedVersion: 1 });
    record = response.data.records.find(item => item.patient.id === leo);
    assert.equal(appointment(response.data, 'APT-LEO-ECHO').encounterId, 'current');
    assert.equal(record.patient.location.setting, 'Inpatient');
    assert.equal(record.encounters.filter(item => item.status === 'Active').length, 1);
    // A future appointment cannot arrive today; a missed one is a no-show and frees the slot.
    response = await jamie('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-07T09:00'));
    assert.equal((await jamie(`/appointments/${newest(response.data).id}/arrive`, 'POST', { expectedVersion: 1 })).data.error, 'A patient can arrive only on the day of the appointment.');
    response = await jamie('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-04T10:30'));
    assert.equal((await jamie(`/appointments/${newest(response.data).id}/no-show`, 'POST', { expectedVersion: 1 })).status, 400, 'A no-show needs a reason');
    response = await jamie(`/appointments/${newest(response.data).id}/no-show`, 'POST', { expectedVersion: 1, reason: 'Forgot the appointment' });
    assert.equal(newest(response.data).status, 'No-show');
    assert.equal(newest(response.data).noShowReason, 'Forgot the appointment');
    assert.equal((await jamie('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-04T10:30', { patientId: leo, confirmWarnings: true }))).status, 200, 'A no-show frees the slot');
  } finally { await app.close(); }
});

test('calendar owners, department heads and administrators open slots and block time', async () => {
  const app = await fixture();
  try {
    const riley = await app.as('demo-rasmus'), sam = await app.as('demo-siim'), jamie = await app.as('demo-jaana');
    const template = { userId: 'demo-rasmus', clinic: 'Internal medicine', room: 'Consultation 2', deviceId: null, weekdays: [6], from: '09:00', to: '11:00', slotMinutes: 30, validFrom: '2026-12-04', validTo: '2027-12-03', restriction: null, ruleMode: 'block' };
    assert.equal((await jamie('/calendar/templates', 'POST', template)).status, 403, 'Nurses do not manage calendars');
    assert.equal((await sam('/calendar/templates', 'POST', { ...template, userId: 'demo-jaana' })).status, 400, 'Calendars belong to doctors and residents');
    assert.equal((await riley('/calendar/templates', 'POST', { ...template, userId: 'demo-eleri', weekdays: [7] })).status, 403, 'Residents manage only their own calendar');
    assert.equal((await riley('/calendar/templates', 'POST', { ...template, weekdays: [5], from: '11:00', to: '13:00' })).data.error, 'These hours overlap another template of the clinician, room or device.');
    assert.equal((await riley('/calendar/templates', 'POST', { ...template, deviceId: 'echo' })).status, 400, 'A device must stand in the room');
    let response = await riley('/calendar/templates', 'POST', template);
    assert.equal(response.status, 200);
    const added = response.data.outpatient.templates.at(-1);
    assert.deepEqual([added.id, added.userId, added.weekdays], ['TPL-000001', 'demo-rasmus', [6]]);
    assert.equal((await sam('/calendar/templates', 'POST', { ...template, userId: 'demo-eleri', weekdays: [7] })).status, 200, 'The department head opens slots for a colleague');
    response = await jamie('/appointments', 'POST', visit(added.id, '2026-12-05T09:00'));
    assert.equal(response.status, 200, 'The new template is bookable');
    assert.equal((await riley(`/calendar/templates/${added.id}/remove`, 'POST', {})).data.error, 'Cancel the booked appointments of this template first.');
    const block = { userId: 'demo-rasmus', start: at('2026-12-12T08:00'), end: at('2026-12-12T12:00'), reason: 'Training' };
    assert.equal((await riley('/calendar/blocks', 'POST', { ...block, start: at('2026-12-05T08:00') })).data.error, 'Cancel the booked appointments in this time first.');
    response = await riley('/calendar/blocks', 'POST', block);
    assert.equal(response.status, 200);
    const blockId = response.data.outpatient.blocks.at(-1).id;
    assert.equal((await jamie('/appointments', 'POST', visit(added.id, '2026-12-12T09:00'))).data.error, 'The clinician has blocked this time.');
    assert.equal((await jamie(`/calendar/blocks/${blockId}/remove`, 'POST', {})).status, 403);
    assert.equal((await riley(`/calendar/blocks/${blockId}/remove`, 'POST', {})).status, 200);
    assert.equal((await jamie('/appointments', 'POST', visit(added.id, '2026-12-12T09:00'))).status, 200, 'Removing the block reopens the slots');
    response = await (await app.as('demo-andres'))('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual(response.data.outpatient.appointments.map(item => item.id), ['APT-NORA', 'APT-LEO-ECHO'], 'Reset restores the seeded appointments');
    assert.equal(response.data.outpatient.templates.length, seedTemplates.length);
    assert.equal(response.data.outpatient.blocks.length, 2);
  } finally { await app.close(); }
});

test('a patient booked with the clinician today counts as a care relationship for chart access', async () => {
  const app = await fixture();
  try {
    const sam = await app.as('demo-siim');
    assert.equal((await sam(`/patients/${nora}/access`, 'POST', {})).status, 400, 'Siim is not on Nora’s care team');
    await sam('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-07T09:00', { patientId: nora }));
    assert.equal((await sam(`/patients/${nora}/access`, 'POST', {})).status, 400, 'A booking on another day does not count');
    const response = await sam('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-04T11:00', { patientId: nora, confirmWarnings: true }));
    assert.equal(response.status, 200);
    assert.equal((await sam(`/patients/${nora}/access`, 'POST', {})).status, 200, 'Booked with Siim today');
    await sam(`/appointments/${newest(response.data).id}/cancel`, 'POST', { expectedVersion: 1, reason: 'Booked in error' });
    assert.equal((await (await app.as('demo-siim'))(`/patients/${nora}/access`, 'POST', {})).status, 400, 'A cancelled booking does not count');
  } finally { await app.close(); }
});

test('the waiting list keeps procedure and risk factors, changes priority and removes with a reason', async () => {
  const app = await fixture();
  try {
    const sam = await app.as('demo-siim'), jamie = await app.as('demo-jaana');
    const body = { patientId: leo, encounterId: 'current', targetType: 'outpatient', targetId: 'gastroenterology', priority: 'Routine', question: 'Gastroscopy', procedure: 'Gastroscopy', riskFactors: ['Anticoagulant or antiplatelet treatment'] };
    assert.equal((await sam('/referrals', 'POST', { ...body, targetType: 'specialty' })).status, 400, 'Only outpatient referrals');
    assert.equal((await sam('/referrals', 'POST', { ...body, riskFactors: ['Unknown'] })).status, 400);
    let response = await sam('/referrals', 'POST', body);
    const referral = response.data.referrals.at(-1);
    assert.deepEqual([referral.procedure, referral.riskFactors], ['Gastroscopy', ['Anticoagulant or antiplatelet treatment']]);
    response = await jamie(`/referrals/${referral.id}/reprioritise`, 'POST', { expectedVersion: 1, priority: 'Urgent' });
    assert.equal(openReferrals(response.data.referrals, { specialtyId: 'gastroenterology' })[0].priority, 'Urgent');
    assert.equal((await jamie(`/referrals/${referral.id}/remove`, 'POST', { expectedVersion: 2 })).status, 400, 'A reason is required');
    response = await jamie(`/referrals/${referral.id}/remove`, 'POST', { expectedVersion: 2, reason: 'Done elsewhere' });
    assert.equal(openReferrals(response.data.referrals).some(item => item.id === referral.id), false);
    assert.equal((await jamie(`/referrals/${referral.id}/reprioritise`, 'POST', { expectedVersion: 3, priority: 'Routine' })).status, 409);
  } finally { await app.close(); }
});

test('an appointment moves to another slot with its referral, overbooking warns, and VDR logs each change', async () => {
  const app = await fixture();
  try {
    const sam = await app.as('demo-siim'), alex = await app.as('demo-andres');
    let response = await sam('/referrals', 'POST', { patientId: maya, encounterId: 'current', targetType: 'outpatient', targetId: 'internal-medicine', priority: 'Routine', question: 'Review' });
    const referral = response.data.referrals.at(-1);
    response = await sam('/appointments', 'POST', visit('TPL-SAM-IM', '2026-12-07T09:00', { referralId: referral.id }));
    const booked = newest(response.data);
    assert.equal((await sam(`/appointments/${booked.id}/move`, 'POST', { expectedVersion: 1, start: at('2026-12-07T09:10') })).status, 400, 'Only a slot start');
    response = await sam(`/appointments/${booked.id}/move`, 'POST', { expectedVersion: 1, start: at('2026-12-07T09:30') });
    const moved = appointment(response.data, booked.id);
    assert.deepEqual([moved.start, moved.referralId, moved.version, moved.moves.length], [at('2026-12-07T09:30'), referral.id, 2, 1]);
    assert.equal(response.data.referrals.find(item => item.id === referral.id).appointmentId, booked.id, 'The referral stays booked');
    response = await sam(`/appointments/${booked.id}/cancel`, 'POST', { expectedVersion: 2, reason: 'Patient asked' });
    assert.deepEqual(response.data.interop.messages.filter(item => item.system === 'vdr').map(item => item.label), ['Appointment booked', 'Appointment moved', 'Appointment cancelled']);
    // Overbooking: one extra patient per slot, with a warning to confirm.
    const template = { userId: 'demo-andres', clinic: 'Internal medicine', room: 'Consultation 3', deviceId: null, weekdays: [3], from: '08:00', to: '09:00', slotMinutes: 30, validFrom: '2026-12-04', validTo: '2027-06-30', restriction: null, ruleMode: 'block' };
    assert.equal((await alex('/calendar/templates', 'POST', { ...template, overbooking: 9 })).status, 400);
    const added = (await alex('/calendar/templates', 'POST', { ...template, overbooking: 1 })).data.outpatient.templates.at(-1);
    assert.equal((await alex('/appointments', 'POST', visit(added.id, '2026-12-09T08:00', { confirmWarnings: true }))).status, 200);
    response = await alex('/appointments', 'POST', visit(added.id, '2026-12-09T08:00', { patientId: leo }));
    assert.ok(response.data.warnings.some(item => /overbooking/.test(item)), JSON.stringify(response.data));
    assert.equal((await alex('/appointments', 'POST', visit(added.id, '2026-12-09T08:00', { patientId: leo, confirmWarnings: true }))).status, 200);
    assert.equal((await alex('/appointments', 'POST', visit(added.id, '2026-12-09T08:00', { patientId: nora, confirmWarnings: true }))).data.error, 'The clinician is already booked at this time.', 'Only one extra booking');
  } finally { await app.close(); }
});

test('moves stay in the booked clinic even without a referral', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-eleri');
    const result = await doctor('/appointments/APT-NORA/move', 'POST', { expectedVersion: 1, templateId: 'TPL-RILEY-HD1', start: at('2026-12-07T07:30'), confirmWarnings: true });
    assert.equal(result.status, 400);
    assert.match(result.data.error, /same clinic/);
    assert.equal(appointment((await doctor('/workspace')).data, 'APT-NORA').version, 1);
  } finally { await app.close(); }
});

test('finishing a booked visit keeps the same departure details as a chart discharge', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-eleri');
    assert.equal((await doctor('/appointments/APT-NORA/arrive', 'POST', { expectedVersion: 1 })).status, 200);
    const outcome = { expectedVersion: 2, destination: 'At own request', explanations: 'Risks discussed', followUp: 'Return Monday' };
    const result = await doctor('/appointments/APT-NORA/finish', 'POST', outcome);
    assert.equal(result.status, 200, result.data.error);
    const visit = result.data.records.find(row => row.patient.id === nora).encounters.find(row => row.id === 'current');
    assert.deepEqual([visit.explanations, visit.followUp, visit.end], [outcome.explanations, outcome.followUp, appointment(result.data, 'APT-NORA').finishedAt]);
  } finally { await app.close(); }
});

test('a death recorded while finishing an appointment cancels future work in the same transaction', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-eleri');
    const future = newest((await doctor('/appointments', 'POST', visit('TPL-ELENA-IM', '2026-12-07T09:00', { patientId: nora, confirmWarnings: true }))).data);
    await doctor('/appointments/APT-NORA/arrive', 'POST', { expectedVersion: 1 });
    const body = { expectedVersion: 2, destination: 'Deceased' };
    assert.equal((await doctor('/appointments/APT-NORA/finish', 'POST', body)).status, 409);
    const result = await doctor('/appointments/APT-NORA/finish', 'POST', { ...body, confirmWarnings: true });
    assert.equal(result.status, 200, result.data.error);
    assert.equal(appointment(result.data, future.id).status, 'Cancelled');
    assert.equal(appointment(result.data, 'APT-NORA').status, 'Finished');
    assert.ok(result.data.records.find(row => row.patient.id === nora).dischargeDocuments.some(item => item.kind === 'autopsy'));
  } finally { await app.close(); }
});
