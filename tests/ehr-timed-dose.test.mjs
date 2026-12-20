import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { demoNow, setDemoNow, doseEnd, timedDose, nextTimedOverlap, timedDoseConflict, onceStatus, updateDose, doseSchedule } from '../ehr/model.js';
import { medicationRows } from '../ehr/nursing.js';
import { fhirMedicationBundle } from '../ehr/medication-chart.js';

const patientId = 'DEMO-2048', date = '2026-12-04';
const at = hhmm => new Date(date + 'T' + hhmm + ':00+02:00').toISOString();
const order = { id: 'TEST', patientId, route: 'IV', frequency: 'Once', status: 'Active', start: at('09:15'), infuseOverMinutes: 120 };
const start = { id: 'TEST@2026-12-04T09:15', medicationId: order.id, action: 'given', time: order.start, patientId, by: 'Test nurse', timingVersion: '1' };

test('only running time counts on an intermittent IV dose, including multiple interruptions', () => {
  const change = (dose, action, time, medication = order, reason = 'Line check') => updateDose(
    { patient: { id: patientId }, medications: [medication], doseRecords: [dose] },
    { medicationId: order.id, doseId: dose.id, action, timingVersion: dose.timingVersion, time, reason });
  assert.equal(doseEnd(order, start), at('11:15'));
  for (const patch of [{ elsewhere: 'Ambulance' }, { source: true }, { action: 'skipped' }, { endTime: at('09:45') }]) {
    assert.throws(() => change({ ...start, ...patch }, 'pause', at('09:30')), /cannot be paused/);
  }
  for (const patch of [{ route: 'Oral' }, { infusion: {} }, { infuseOverMinutes: undefined }]) {
    assert.throws(() => change(start, 'pause', at('09:30'), { ...order, ...patch }), /cannot be paused/);
  }
  for (const time of [start.time, at('09:12'), at('10:31'), '2026-02-30T09:30:00+02:00', '09:30']) assert.throws(() => change(start, 'pause', time));
  assert.throws(() => change(start, 'pause', at('10:10'), order, '  '), /reason/);
  assert.throws(() => change(start, 'pause', at('09:45'), { ...order, infuseOverMinutes: 30 }), /expected end/);
  const paused = change(start, 'pause', at('10:10'));
  assert.equal(doseEnd(order, paused), null);
  const resumed = change(paused, 'resume', at('10:20'));
  const detail = fhirMedicationBundle({ patient: {}, medications: [order], doseRecords: [resumed] }).entry.at(-1).resource;
  assert.deepEqual(detail.effectivePeriod, { start: start.time });
  assert.equal(detail.effectiveDateTime, undefined);
  assert.deepEqual(detail.note.map(note => note.time), [at('10:10'), at('10:20'), undefined]);
  assert.match(detail.note.at(-1).text, /Expected end/);
  assert.equal(timedDose(order, paused).remainingMinutes, 65);
  const exported = dose => fhirMedicationBundle({ patient: {}, medications: [order], doseRecords: [dose] }).entry.at(-1).resource.status;
  assert.equal(exported(paused), 'on-hold');
  assert.equal(exported(change(paused, 'resume', at('10:20'))), 'in-progress');
  assert.equal(onceStatus(order, [paused], at('15:00')), 'Active');
  assert.throws(() => change(paused, 'pause', at('10:20')), /cannot be paused/);
  assert.throws(() => change(paused, 'resume', at('10:10')), /after/);
  assert.throws(() => change(paused, 'resume', at('10:35')), /future/);
  for (const patch of [{ status: 'Stopped' }, { status: 'Paused' }, { status: 'Replaced' }, { status: 'Entered in error' }, { end: at('10:18') }, { holds: [{ from: at('10:16'), until: at('10:22') }] }]) {
    assert.throws(() => change(paused, 'resume', at('10:20'), { ...order, ...patch }), { code: 'prescription_closed' });
  }
  const again = change(change(paused, 'resume', at('10:14')), 'pause', at('10:18'));
  assert.equal(timedDose(order, again).remainingMinutes, 61);
  const completed = change(resumed, 'complete', at('10:29'), order, '');
  assert.equal(exported(completed), 'completed');
  assert.equal(timedDose(order, completed).segments.at(-1).to, at('10:29'));
  assert.equal(timedDose({ ...order, infuseOverMinutes: undefined }, { ...start, endTime: at('10:30') }).endTime, at('10:30'));
  assert.equal(onceStatus(order, [completed], at('10:30')), 'Completed');
  assert.equal(doseEnd(order, change(again, 'resume', at('10:24'))), at('11:25'));
});

test('FHIR preserves an unconfirmed timed IV dose after its projected end', () => {
  const previous = demoNow;
  setDemoNow(at('11:15'));
  try {
    const resource = fhirMedicationBundle({ patient: {}, medications: [order], doseRecords: [start] }).entry.at(-1).resource;
    assert.equal(resource.status, 'unknown');
    assert.deepEqual(resource.effectivePeriod, { start: start.time });
    assert.deepEqual(resource.note, [{ text: 'Expected end: ' + at('11:15') }]);
  } finally { setDemoNow(previous); }
});

test('timed IV overlap checks use actual segments, outstanding pauses and the next open slot', () => {
  const first = { ...order, drugId: 'acetylcysteine' };
  const second = { ...first, id: 'NEXT', start: at('11:15'), infuseOverMinutes: 600 };
  const paused = { ...start, interruptions: [{ action: 'pause', time: at('10:10') }] };
  const chart = { patient: { id: patientId }, medications: [first, second], doseRecords: [paused] };
  assert.deepEqual(nextTimedOverlap(chart, first, paused, Date.parse(at('10:35'))), { next: at('11:15'), end: at('11:40') });
  const conflicts = (time, patch = {}) => timedDoseConflict(chart, { ...second, ...patch }, Date.parse(at(time)));
  assert.equal(conflicts('11:16').paused, true);
  assert.equal(conflicts('11:16', { route: 'Oral' }), null);
  assert.equal(conflicts('11:16', { drugId: 'thiamine' }), null);
  assert.equal(conflicts('09:00', { infuseOverMinutes: 15 }), null);
  assert.ok(conflicts('09:00', { infuseOverMinutes: 16 }));
  chart.doseRecords.push({ id: 'NEXT@' + date + 'T11:15', medicationId: second.id, action: 'rescheduled', time: at('11:40') });
  assert.equal(nextTimedOverlap(chart, first, paused, Date.parse(at('10:35'))), null);
  chart.doseRecords[0] = { ...paused, interruptions: [...paused.interruptions, { action: 'resume', time: at('10:35') }] };
  assert.equal(conflicts('10:11', { infuseOverMinutes: 24 }), null);
  assert.equal(conflicts('11:39').endTime, at('11:40'));
  assert.equal(conflicts('11:40'), null);
  const completed = { ...chart.doseRecords[0], endTime: at('11:46') };
  chart.doseRecords[0] = completed;
  assert.equal(conflicts('11:45').endTime, at('11:46'));
  assert.equal(conflicts('11:46'), null);
  assert.equal(conflicts('10:11', { infuseOverMinutes: 24 }), null);
  assert.equal(timedDoseConflict(chart, second, Date.parse(at('09:00')), null, at('09:15')), null);
  assert.ok(timedDoseConflict(chart, { ...second, infuseOverMinutes: 5 }, Date.parse(at('09:00')), null, at('09:16')));
  chart.doseRecords[0] = start;
  chart.medications[0] = { ...first, status: 'Stopped', end: at('10:10') };
  assert.equal(conflicts('10:10'), null);
  assert.equal(conflicts('10:09').outcome, 'closed');
});

test('a replaced one-time order keeps its signed first dose alongside repeats', () => {
  const prior = { ...order, status: 'Replaced', repeat: { count: 2, afterMinutes: 10 } };
  const initial = { ...start, plannedAt: start.time };
  const repeated = { ...start, id: 'TEST@repeat@2026-12-04T10:00', repeat: true, time: at('10:00') };
  const chart = { patient: {}, medications: [prior], doseRecords: [initial, repeated] };
  assert.deepEqual(doseSchedule(chart, date, 1)[0].doses.map(d => d.record), chart.doseRecords);
  const stopped = { ...order, status: 'Stopped', end: at('09:10') };
  const early = { ...initial, time: at('09:05') };
  assert.equal(doseSchedule({ ...chart, medications: [stopped], doseRecords: [early] }, date, 1)[0].doses[0].record, early);
  assert.deepEqual(doseSchedule({ ...chart, doseRecords: [] }, date, 1)[0].doses, []);
  assert.throws(() => updateDose(chart, { medicationId: prior.id, doseId: initial.id, action: 'given', time: initial.time }), { code: 'dose_changed' });
});

test('one timed dose across pause and restart with a fresh checker, wristband, audit and concurrent-edit checks', async t => {
  const initial = demoNow;
  setDemoNow(date + 'T10:40:00+02:00');
  t.after(() => setDemoNow(initial));
  const app = await fixture();
  t.after(() => app.close());
  const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), pharmacy = await app.as('demo-apteek');
  // Flag the medicine for an independent second check, which the restart must repeat.
  const { versions } = (await doctor('/workspace')).data.medication.config;
  assert.equal((await doctor('/medication/config/formulary', 'POST', { items: { acetylcysteine: { restricted: false, inStock: true, instructions: '', doubleCheck: true } }, expectedVersion: versions.formulary })).status, 200);
  const chart = response => {
    assert.equal(response.status, 200, response.data.error);
    return response.data.records.find(record => record.patient.id === patientId);
  };
  const rx = { patientId, encounterId: 'current', drugId: 'acetylcysteine', route: 'IV', dose: '', dosePerKg: 100, frequency: 'Once', infuseOverMinutes: 120, startAt: order.start };
  const prescribed = chart(await doctor('/medications', 'POST', rx));
  const medication = prescribed.medications.find(item => item.drugId === rx.drugId);
  const second = chart(await doctor('/medications', 'POST', { ...rx, dosePerKg: 200, infuseOverMinutes: 600, startAt: at('11:15') }))
    .medications.find(item => item.drugId === rx.drugId && item.id !== medication.id);
  const medicationId = medication.id, doseId = medicationId + '@' + date + 'T09:15';
  const base = { patientId, medicationId, doseId };
  const post = (body, person = nurse) => person('/doses', 'POST', { ...base, ...body });
  const read = record => record.doseRecords.find(item => item.id === doseId);
  const checks = { wristband: patientId, secondCheckerId: 'demo-andres', secondPassword: demoPassword };
  const original = read(chart(await post({ action: 'given', time: order.start, ...checks })));
  const pause = { action: 'pause', time: at('10:10'), reason: 'Cannula lost', timingVersion: original.timingVersion };
  assert.equal((await post(pause, pharmacy)).status, 403);
  assert.equal((await post(pause, await app.as('demo-kertu'))).status, 403, 'a nurse without chart access cannot change a dose');
  assert.equal((await post({ ...pause, givenById: 'demo-andres' })).status, 400);
  assert.equal((await post({ ...pause, timingVersion: undefined })).status, 409);
  const responses = await Promise.all([post(pause), post(pause)]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const paused = read(chart(responses.find(r => r.status === 200)));
  assert.equal(doseEnd(medication, paused), null);
  assert.equal((await post({ ...pause, medicationId: second.id })).status, 409);
  assert.equal((await post({ ...pause, action: 'planned' })).status, 409);
  const resume = { action: 'resume', time: at('10:35'), reason: 'New cannula', timingVersion: paused.timingVersion, ...checks };
  for (const patch of [{ secondCheckerId: undefined }, { secondCheckerId: 'demo-jaana' }, { secondPassword: 'wrong' }, { wristband: undefined }, { wristband: [patientId] }, { wristband: 'DEMO-2051' }, { timingVersion: original.timingVersion }]) {
    assert.equal((await post({ ...resume, ...patch })).status, 409);
  }
  assert.equal((await post({ ...resume, quantity: 1 })).status, 400);
  const restarted = chart(await post(resume, await app.as('demo-nightnurse')));
  assert.equal(restarted.medications.find(item => item.id === second.id).start, second.start, 'the next prescription does not move automatically');
  const { interruptions, timingVersion, ...saved } = read(restarted);
  assert.deepEqual({ ...saved, timingVersion: original.timingVersion }, original);
  assert.notEqual(timingVersion, paused.timingVersion);
  assert.deepEqual(interruptions.map(e => [e.action, e.time, e.byId, e.reason]), [
    ['pause', pause.time, 'demo-jaana', pause.reason], ['resume', resume.time, 'demo-nightnurse', resume.reason],
  ]);
  assert.notEqual(interruptions[1].by, saved.by);
  assert.ok(interruptions.every(event => event.recordedAt && event.by));
  assert.equal(interruptions[1].secondChecker.id, checks.secondCheckerId);
  assert.notEqual(interruptions[1].secondChecker.at, original.secondChecker.at);
  assert.equal(interruptions[1].wristband, patientId);
  assert.ok(!JSON.stringify(interruptions).includes(demoPassword));
  assert.equal(restarted.doseRecords.filter(item => item.medicationId === medicationId).length, 1);
  assert.equal(doseSchedule(restarted, date, 1).find(row => row.medication.id === medicationId).doses[0].status, 'Given');
  assert.equal(doseEnd(medication, read(restarted)), at('11:40'));
  assert.equal(onceStatus(medication, [read(restarted)], at('11:40')), 'Completed');
  const row = medicationRows({ record: restarted }, at('09:00'), at('12:00')).find(item => item.id === medicationId);
  assert.equal(row.marks.length, 1);
  assert.equal(row.marks[0].endTime, at('11:40'));
  assert.deepEqual(row.marks[0].segments, [{ from: order.start, to: pause.time }, { from: resume.time, to: at('11:40') }]);
  const history = (await doctor('/patients/' + patientId + '/history')).data.history;
  assert.deepEqual(history.filter(item => item.entityId === doseId).map(item => item.action), ['dose.resume', 'dose.pause', 'dose.given']);
  assert.equal((await post({ ...pause, time: at('10:36') })).status, 409, 'an old form is stale even after the dose resumes');
  const changeOrder = (id, startAt) => doctor('/medications/' + id, 'PUT', { ...rx, dosePerKg: 200, infuseOverMinutes: 600, startAt });
  assert.equal((await changeOrder(medicationId, at('12:00'))).status, 409, 'an active timed infusion cannot be replaced');
  const giveNext = { action: 'given', ...checks, medicationId: second.id, doseId: second.id + '@' + date + 'T11:15', time: at('10:40') };
  const conflict = await post(giveNext);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.code, 'dose_overlap');
  const moved = chart(await changeOrder(second.id, at('11:40')));
  const successor = moved.medications.find(item => item.replaces === second.id);
  assert.equal(successor.start, at('11:40'));
  assert.deepEqual(doseSchedule(moved, date, 1).find(row => row.medication.id === second.id).doses, []);
  assert.equal((await post(giveNext)).status, 409, 'stale original order cannot be given');
  const finish = { action: 'complete', time: at('10:39'), timingVersion };
  assert.equal((await post(finish, pharmacy)).status, 403);
  assert.equal((await post(finish, await app.as('demo-kertu'))).status, 403);
  assert.equal((await post({ ...finish, time: at('10:35') })).status, 400);
  assert.equal((await post({ ...finish, time: at('11:40') })).status, 400);
  const pausedAgain = read(chart(await post({ ...pause, time: at('10:36'), timingVersion })));
  chart(await doctor('/medications/' + medicationId + '/pause', 'POST', { reason: 'Review' }));
  assert.equal((await post({ ...resume, time: at('10:38'), timingVersion: pausedAgain.timingVersion })).status, 409);
  const closed = chart(await doctor('/medications/' + medicationId + '/stop', 'POST', { reason: 'Change course' }));
  const exported = record => fhirMedicationBundle(record).entry.map(item => item.resource).find(resource =>
    resource.resourceType === 'MedicationAdministration' && resource.request.reference === 'MedicationRequest/' + medicationId);
  assert.equal(exported(closed).status, 'stopped');
  assert.equal(exported(closed).effectivePeriod.end, undefined);
  assert.equal((await post(finish)).status, 409);
  const stop = { ...finish, action: 'stop', timingVersion: pausedAgain.timingVersion };
  assert.equal((await post(stop)).status, 400);
  const ended = chart(await post({ ...stop, reason: 'Line removed' }));
  assert.equal(read(ended).finish.byId, 'demo-jaana');
  assert.equal(read(ended).endTime, stop.time);
  assert.deepEqual(read(ended).interruptions, pausedAgain.interruptions);
  assert.equal(exported(ended).status, 'stopped');
  assert.equal(exported(ended).effectivePeriod.end, stop.time);
  assert.equal(timedDose(medication, read(ended)).segments.at(-1).to, at('10:36'));
  assert.equal((await post({ ...finish, timingVersion: read(ended).timingVersion })).status, 409);
  assert.ok((await doctor('/patients/' + patientId + '/history')).data.history.some(item => item.entityId === doseId && item.action === 'dose.stop'));
});
