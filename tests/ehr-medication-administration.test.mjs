// Recording doses and infusions: covered and missed doses, doses given elsewhere, late entries, chart flags and the API.
import { fixture } from './ehr-fixture.mjs';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { demoPassword } from '../server/ehr-security.mjs';
import { correctionDoseText, demoNow, doseSchedule, shortenedInterval, draftPrescription, infusionState, missedDose, patientRecords, plannedDoses, singleBagDone, tallinnDate, unrecordedDoses, updateDose, updateInfusion } from '../ehr/model.js';
import { bedsideChecks, medicationReport } from '../ehr/medication-chart.js';
import { controlledQuantity, doseFlag, installMedicationChart, medicationFlags, prescriptionActions } from '../ehr/medication-view.js';
import { clinicalWorkItems } from '../ehr/clinical-worklist.js';
import { staff } from '../ehr/care-teams.js';
import { h } from '../ehr/views.js';

const maya = 'DEMO-2048';
const base = patientRecords.find(record => record.patient.id === maya);
const record = (medications = [], doseRecords = [], patch = {}, more = {}) => ({ ...base, patient: { ...base.patient, allergies: [], allergyDetails: [], ...patch }, medications, doseRecords, homeMedications: [], infusionEvents: [], ...more });
const outpatient = (medications, doseRecords) => record(medications, doseRecords, { location: { setting: 'Outpatient' } });
const hours = h => new Date(Date.parse(demoNow) + h * 3600000).toISOString();
const at = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();
const bisoprolol = { drugId: 'bisoprolol', name: 'Bisoprolol', dose: '5 mg', route: 'Oral', frequency: 'Once daily', times: ['08:00'], authorId: 'demo-andres' };

test('late course entries require a real slot in the open encounter and respect stops, holds and end times', () => {
  const drug = { ...bisoprolol, id: 'RX-END', encounterId: 'current', start: at('07:30'), end: at('08:01'), status: 'Completed' };
  const entry = { medicationId: drug.id, doseId: 'RX-END@2026-12-04T08:00', time: at('08:00'), action: 'given', reason: 'Delayed documentation' };
  const submit = (changes = {}, patch = {}) => updateDose(record([{ ...drug, ...changes }]), { ...entry, ...patch });
  assert.equal(submit().time, entry.time);
  assert.throws(() => submit({}, { reason: ' ' }), /late entry reason/);
  assert.throws(() => submit({}, { time: at('08:01') }), /Stopped/);
  assert.throws(() => submit({}, { time: at('07:29') }), /Stopped/);
  assert.throws(() => submit({ status: 'Stopped' }), /Stopped/);
  assert.throws(() => submit({ encounterId: 'previous' }), /Stopped/);
  assert.throws(() => submit({ holds: [{ from: at('07:58') }] }), /paused/);
  assert.throws(() => submit({}, { doseId: 'RX-END@2026-12-04T07:59' }), /planned dose/);
  assert.throws(() => updateDose(record([drug], [submit()]), entry), /recorded as given/);
});

test('an early or pre-operative dose covers the planned dose; replaced and stopped orders leave no missed doses', () => {
  // The dose was recorded on the old prescription, which a dose change then ended at 08:00.
  const old = { ...bisoprolol, id: 'RX-OLD', status: 'Replaced', start: '2026-12-01T06:00:00.000Z', end: at('08:00') };
  const current = { ...bisoprolol, id: 'RX-NEW', dose: '2.5 mg', status: 'Active', start: at('08:00') };
  const early = { id: 'RX-OLD@2026-12-04T08:00', medicationId: 'RX-OLD', action: 'given', time: at('07:00') };
  let chart = outpatient([old, current], [early]);
  const slot = doseSchedule(chart, '2026-12-04', 1).find(row => row.medication.id === 'RX-NEW').doses[0];
  assert.deepEqual([slot.status, slot.record.id], ['Given', early.id]);
  assert.equal(unrecordedDoses(chart).filter(dose => dose.medicationId === 'RX-NEW').length, 0);
  assert.throws(() => updateDose(chart, { medicationId: 'RX-NEW', doseId: slot.id, action: 'given', time: at('08:05') }), /earlier dose of this medicine covers/, 'not given twice');
  const preop = { ...bisoprolol, id: 'RX-PRE', frequency: 'Once', times: null, status: 'Stopped', start: at('07:00'), end: at('07:30') };
  chart = outpatient([preop, { ...current, start: '2026-12-01T06:00:00.000Z' }], [{ id: 'RX-PRE@2026-12-04T07:00', medicationId: 'RX-PRE', action: 'given', time: at('07:00') }]);
  assert.equal(doseSchedule(chart, '2026-12-04', 1).find(row => row.medication.id === 'RX-NEW').doses[0].status, 'Given');
  chart = outpatient([old, current], [{ ...early, time: at('05:00') }]);
  assert.equal(doseSchedule(chart, '2026-12-04', 1).find(row => row.medication.id === 'RX-NEW').doses[0].status, 'Not recorded', 'three hours early is another dose');
  // Missed doses count only on a current order.
  const missed = { id: 'RX-X', drugId: 'paracetamol', name: 'Paracetamol', dose: '1 g', route: 'Oral', frequency: 'Every 6 hours', times: ['00:00', '06:00', '12:00', '18:00'], start: hours(-20), authorId: 'demo-andres' };
  assert.ok(unrecordedDoses(record([{ ...missed, status: 'Active' }])).length > 0);
  for (const status of ['Replaced', 'Stopped']) assert.equal(unrecordedDoses(record([{ ...missed, status, end: hours(-1) }])).length, 0, status);
  // A route change may give a missed dose now, but not when the last dose was given.
  const statin = { id: 'RX-A', ...draftPrescription({ drugId: 'atorvastatin', route: 'Oral', dose: '80 mg', frequency: 'Once daily', times: ['08:00'] }, record()), start: hours(-30), status: 'Active', authorId: 'demo-andres' };
  const change = { drugId: 'atorvastatin', route: 'Nasogastric', dose: '80 mg', frequency: 'Once daily', times: ['08:00'], firstDoseNow: true };
  assert.ok(missedDose(record([statin]), statin));
  assert.deepEqual(draftPrescription(change, record([statin]), { replacing: statin }).times, ['08:00']);
  const given = record([statin], [{ id: `RX-A@${tallinnDate(demoNow)}T08:00`, medicationId: 'RX-A', action: 'given', time: hours(-2.5) }]);
  assert.equal(missedDose(given, statin), null);
  assert.throws(() => draftPrescription(change, given, { replacing: statin }), /last dose of the current prescription was not given/);
});

test('a dose given hours before a round is not recorded on that round', () => {
  const thiamine = { id: 'RX-T', drugId: 'thiamine', name: 'Thiamine', dose: '100 mg', route: 'IV', frequency: 'Three times daily', times: ['08:00', '12:00', '20:00'], status: 'Active', start: '2026-12-03T06:00:00.000Z', authorId: 'demo-andres' };
  const chart = outpatient([thiamine], []);
  const give = (slot, clock) => ({ medicationId: 'RX-T', doseId: `RX-T@2026-12-04T${slot}`, action: 'given', time: at(clock) });
  assert.throws(() => updateDose(chart, give('20:00', '10:15')), /The 20:00 dose can be recorded from 18:00/, 'the evening round stays open');
  assert.equal(updateDose(chart, give('12:00', '10:15')).time, at('10:15'), 'up to two hours early is still that round');
  assert.equal(updateDose(chart, give('08:00', '10:15')).time, at('10:15'), 'a late dose is recorded on its own round');
});

test('a change during a recurring round offers one dose and preserves decisions on the original strength', () => {
  const date = '2026-12-04', time = at('09:00');
  const order = { drugId: 'diazepam', name: 'Diazepam', route: 'Oral', frequency: 'Every 6 hours', times: ['03:00', '09:00', '15:00', '21:00'] };
  for (const timesFromStart of [true, false]) for (const seconds of [0, 3]) {
    const change = new Date(Date.parse(time) + seconds * 1000).toISOString();
    const old = { ...order, id: 'OLD', dose: '20 mg', start: at('03:00'), status: 'Replaced', end: change, replacedBy: 'NEW' };
    const current = { ...order, id: 'NEW', dose: '15 mg', start: change, status: 'Active', replaces: old.id, timesFromStart };
    const chart = outpatient([old, current], []);
    const round = record => doseSchedule(record, date, 1).flatMap(row => row.doses).filter(dose => dose.plannedAt === time);
    const give = medicationId => ({ medicationId, doseId: medicationId + '@' + date + 'T09:00', action: 'given', time });
    assert.deepEqual(round(chart).map(item => item.medicationId), ['NEW']);
    assert.equal(updateDose(chart, give('NEW')).medicationId, 'NEW');
    assert.throws(() => updateDose(chart, { ...give('NEW'), time: at('08:55') }), /before the prescription starts/);
    const later = { ...current, timesFromStart: false, times: ['03:30', '09:30', '15:30', '21:30'] };
    assert.equal(updateDose(outpatient([old, later], []), { ...give('NEW'), doseId: 'NEW@2026-12-04T09:30' }).time, time, 'early after the new order starts');
    assert.throws(() => updateDose(chart, give('OLD')), { code: seconds ? 'dose_changed' : 'prescription_closed' });
    const early = updateDose(chart, { ...give('OLD'), time: at('08:55') });
    const move = { ...early, action: 'rescheduled', time: at('11:00') };
    const moved = { ...chart, doseRecords: [move] };
    assert.deepEqual(round(moved).map(item => [item.medicationId, item.record, item.effectiveAt]), [['OLD', move, move.time], ['NEW', null, time]]);
    assert.equal(updateDose(moved, give('NEW')).time, time);
    for (const decision of [early, { ...early, action: 'skipped', time: null }]) {
      const signed = { ...chart, doseRecords: [decision] };
      assert.deepEqual(round(signed).map(item => item.record), [decision]);
      assert.throws(() => updateDose(signed, give('NEW')), /Choose a planned dose/);
      assert.equal(doseSchedule(signed, date, 1)[1].doses[0].plannedAt, at('15:00'));
    }
    const signed = { ...chart, doseRecords: [updateDose(chart, give('NEW'))] };
    assert.throws(() => updateDose(signed, { ...give('OLD'), time: at('08:55') }), { code: 'dose_changed' });
    const middle = { ...current, id: 'MID', status: 'Replaced', dose: '17 mg', end: change, replacedBy: current.id };
    const chain = outpatient([{ ...current, replaces: middle.id }, middle, { ...old, replacedBy: middle.id }], signed.doseRecords);
    assert.throws(() => updateDose(chain, { ...give('OLD'), time: at('08:55') }), { code: 'dose_changed' });
    assert.deepEqual(round({ ...chain, doseRecords: [early] }).map(item => item.record), [early]);
    assert.equal(updateDose({ ...chain, doseRecords: [] }, { ...give('OLD'), time: at('08:55') }).medicationId, 'OLD');
    assert.equal(updateDose(chart, { ...give('OLD'), doseId: 'OLD@2026-12-04T03:00', time: at('03:05') }).medicationId, 'OLD');
  }
});

test('one signature covers the earliest linked slot across midnight and counts once on its actual day', () => {
  const drug = { drugId: 'ceftriaxone', name: 'Ceftriaxone', route: 'IV', dose: '2 g', frequency: 'Once daily', status: 'Active', encounterId: 'ward', start: at('23:40') };
  const once = { ...drug, id: 'ED', encounterId: 'emergency', frequency: 'Once', status: 'Completed', start: at('23:30') };
  const first = { ...drug, id: 'B', times: ['23:45'] }, second = { ...drug, id: 'A', times: ['00:30'] };
  const signed = { id: 'ED@2026-12-04T23:30', medicationId: once.id, action: 'given', time: at('23:30'), prescribedDose: '1 g' };
  const chart = record([second, first, once], [signed], { admission: at('23:40'), location: { setting: 'Inpatient' } }, { emergency: [] });
  const today = '2026-12-04', tomorrow = '2026-12-05';
  const slot = (order, date, days = 1) => doseSchedule(chart, date, days).find(row => row.medication === order).doses[0];
  assert.equal(slot(first, today).record, null, 'unrelated encounter');
  const transfer = { admissionId: 'ward', cancelledAt: at('23:42') };
  chart.emergency.push({ encounterId: 'emergency', transfer });
  assert.equal(slot(first, today).record, null, 'cancelled transfer');
  delete transfer.cancelledAt;
  for (let i = 0; i < 2; i++) {
    assert.equal(slot(first, today).record, signed);
    assert.equal(slot(second, today, 2).record, null);
    assert.equal(slot(second, tomorrow).record, null);
    chart.medications.reverse();
  }
  chart.medications = [once, second];
  assert.equal(slot(second, tomorrow).record, signed);
  const report = (from, to) => medicationReport([chart], { from, to });
  const both = report(today, tomorrow);
  assert.deepEqual([both.totals.given, both.rows[0].amountMg, both.antimicrobials[0].days, both.antimicrobials[0].doses], [1, 1000, 1, 1]);
  assert.equal(report(today, today).totals.given, 1);
  assert.equal(report(tomorrow, tomorrow).totals.given, 0);
  signed.time = '2026-12-04T22:05:00.000Z';
  assert.equal(report(today, today).totals.given, 0);
  assert.equal(report(tomorrow, tomorrow).rows[0].amountMg, 1000);
});

test('the interval warning includes the next weekly dose', () => {
  const drug = { ...bisoprolol, id: 'weekly', frequency: 'Once weekly', start: at('07:30'), status: 'Active' };
  const chart = outpatient([drug], []);
  const dose = doseSchedule(chart, '2026-12-04', 1)[0].doses[0];
  assert.deepEqual(shortenedInterval(chart, drug, dose, Date.parse(at('09:00'))), { next: '2026-12-11T06:00:00.000Z', given: false });
});

test('after a late dose both bedside checks show the abbreviated interval without moving the next slot', () => {
  const drug = { ...bisoprolol, id: 'RX-E', frequency: 'Three times daily', times: ['08:00', '14:00', '20:00'], start: at('07:30'), status: 'Active' };
  const chart = outpatient([drug], []);
  const [, afternoon, evening] = doseSchedule(chart, '2026-12-04', 1)[0].doses;
  assert.equal(shortenedInterval(chart, drug, afternoon, Date.parse(at('14:30'))), null);
  assert.deepEqual(shortenedInterval(chart, drug, afternoon, Date.parse(at('17:00'))), { next: at('20:00'), given: false });
  chart.doseRecords.push({ id: afternoon.id, medicationId: drug.id, action: 'given', time: at('17:00') });
  assert.deepEqual(shortenedInterval(chart, drug, evening, Date.parse(at('20:00'))), { previous: at('17:00') });
  assert.deepEqual(shortenedInterval(chart, drug, evening, Date.parse(at('23:00'))),
    { next: '2026-12-05T06:00:00.000Z', given: false }, 'delaying to 23:00 shortens the gap to tomorrow morning instead');
  assert.equal(doseSchedule(chart, '2026-12-04', 1)[0].doses.at(-1).effectiveAt, at('20:00'));
});

test('admission keeps signed emergency slots without inventing home doses or counting a regular dose twice', () => {
  const drug = { ...bisoprolol, id: 'RX-E', frequency: 'Three times daily', times: ['08:00', '14:00', '20:00'], start: at('07:30'), status: 'Active' };
  const once = { ...drug, id: 'RX-IV', frequency: 'Once', times: null, start: at('11:40'), status: 'Completed' };
  const chart = record([drug, once], [
    { id: 'RX-E@2026-12-04T08:00', medicationId: drug.id, action: 'given', time: at('12:10') },
    { id: 'RX-IV@2026-12-04T11:40', medicationId: once.id, action: 'given', time: at('11:40') },
  ], { admission: at('12:15'), location: { setting: 'Inpatient' } });
  const statuses = () => doseSchedule(chart, '2026-12-04', 1).map(row => row.doses.map(dose => dose.status));
  assert.deepEqual(statuses(), [['Given', 'Planned', 'Planned'], ['Given']]);
  chart.doseRecords[0].action = 'skipped';
  assert.equal(statuses()[0][0], 'Skipped');
  Object.assign(chart.doseRecords[0], { action: 'rescheduled', time: at('13:00') });
  assert.equal(statuses()[0].length, 3);
  chart.doseRecords.length = 0;
  assert.deepEqual(statuses(), [['Planned', 'Planned'], []]);
});

test('a dose given elsewhere requires the actual time and place and counts towards the as-needed interval', () => {
  const paracetamol = { id: 'RX-P', ...draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours as needed' }, record()), start: hours(-1), status: 'Active' };
  let chart = record([paracetamol]);
  assert.throws(() => updateDose(chart, { medicationId: 'RX-P', action: 'given', time: hours(-3), elsewhere: ' ' }), /where the dose was given/);
  assert.throws(() => updateDose(chart, { medicationId: 'RX-P', action: 'given', time: hours(-50), elsewhere: 'Ambulance' }), /48 hours/);
  assert.throws(() => updateDose(chart, { medicationId: 'RX-P', action: 'given', time: '', elsewhere: 'Ambulance' }), /valid time/);
  assert.throws(() => updateDose(chart, { medicationId: 'RX-P', action: 'given', time: hours(1), elsewhere: 'Ambulance' }), /48 hours/);
  assert.equal(updateDose(chart, { medicationId: 'RX-P', action: 'given', time: hours(-0.5), elsewhere: 'Demo hospital' }).time, hours(-0.5));
  const prior = updateDose(chart, { medicationId: 'RX-P', action: 'given', time: hours(-3), elsewhere: 'Ambulance' });
  chart = { ...chart, doseRecords: [prior] };
  assert.throws(() => updateDose(chart, { medicationId: 'RX-P', action: 'given', time: hours(0) }), /at least 6 hours apart/);
  assert.throws(() => updateDose(chart, { medicationId: 'RX-P', doseId: prior.id, action: 'planned' }), /reason/, 'removing a dose needs a reason');
  assert.equal(updateDose(chart, { medicationId: 'RX-P', doseId: prior.id, action: 'planned', reason: 'Wrong patient' }), null);
  const once = { id: 'RX-O', ...draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Once' }, record()), start: hours(-1), status: 'Active' };
  const slot = plannedDoses(once, tallinnDate(hours(-1)), 1)[0];
  assert.throws(() => updateDose(record([once]), { medicationId: 'RX-O', doseId: slot.id, action: 'given', time: hours(1) }), /The EHR time is \d{2}:\d{2}\./);
});

test('infusion entries: late entries need a reason, a stopped order takes one closed entry and single bags finish', () => {
  const glucose = { id: 'RX-G', ...draftPrescription({ drugId: 'glucose', route: 'IV', dose: '1,000 mL', frequency: 'Continuous', infusion: { rate: 80, additives: [] } }, record()), start: hours(-48), status: 'Active' };
  const chart = record([glucose]);
  assert.throws(() => updateInfusion(chart, { medicationId: 'RX-G', action: 'started', time: hours(-30) }), /late entry: write the reason/);
  assert.deepEqual(Object.values((({ time, lateEntry }) => ({ time, lateEntry }))(updateInfusion(chart, { medicationId: 'RX-G', action: 'started', time: hours(-30), reason: 'Started in theatre' }))), [hours(-30), true]);
  assert.throws(() => updateInfusion(chart, { medicationId: 'RX-G', action: 'started', time: hours(-200), reason: 'Too old' }), /up to 7 days/);
  assert.throws(() => updateInfusion(chart, { medicationId: 'RX-G', action: 'checked', time: hours(-1) }), /not running/);
  // A stopped infusion accepts one closed, reasoned entry inside the order's time and does not restart the pump.
  const stopped = { ...glucose, start: hours(-12), end: hours(-1), status: 'Stopped' };
  const body = { medicationId: 'RX-G', action: 'started', time: hours(-4), runUntil: hours(-2), reason: 'Theatre record' };
  for (const change of [{ reason: '' }, { time: hours(-13) }, { runUntil: hours(0) }, { runUntil: undefined }]) assert.throws(() => updateInfusion(record([stopped]), { ...body, ...change }), JSON.stringify(change));
  const run = updateInfusion(record([stopped]), body);
  const saved = { ...record([stopped]), infusionEvents: [run] };
  assert.deepEqual(Object.values((({ running, volume }) => ({ running, volume }))(infusionState(saved, stopped, hours(-5), demoNow))), [false, 160]);
  assert.throws(() => updateInfusion(saved, body), /previous entry/);
  // A single bag stops by itself when empty.
  const bag = { id: 'RX-BAG', ...draftPrescription({ drugId: 'saline', route: 'IV', dose: '250 mL', frequency: 'Single administration', infusion: { rate: 500, additives: [] } }, record()), start: hours(-3), status: 'Active' };
  const bagChart = record([bag], [], {}, { infusionEvents: [{ id: 'INF-1', medicationId: bag.id, action: 'started', time: hours(-2), rate: 500 }] });
  assert.deepEqual([infusionState(bagChart, bag).finishedAt, singleBagDone(bagChart, bag)], [hours(-1.5), true]);
});

test('chart flags: a never-started infusion, an allergy recorded after prescribing and controlled doses in micrograms', () => {
  const nurse = { id: 'demo-jaana', name: 'Jaana Ilves', role: 'nurse' };
  const infusion = (id, more = {}) => ({ id, encounterId: 'current', drugId: 'propofol', name: 'Propofol', dose: '1000 mg in 100 mL', route: 'IV infusion', frequency: 'Continuous',
    infusion: { unit: 'mg/kg/h', rate: 2, min: 1, max: 4, target: 'RASS -2', mcgPerMl: 10000, weightKg: 80 }, start: '2026-12-04T08:35:00+02:00', status: 'Active', ...more });
  const coAmoxiclav = { id: 'RX-20', encounterId: 'current', drugId: 'co-amoxiclav', name: 'Co-amoxiclav', dose: '1.2 g', route: 'IV', frequency: 'Every 8 hours', start: demoNow, status: 'Active', decisionSupport: { alerts: [] } };
  const chart = { patient: { id: 'P1', name: 'P1 patient', allergies: ['Penicillin · anaphylaxis (2019)'], admission: '2026-12-04T06:00:00+02:00', location: { setting: 'Inpatient', ward: 'Ward 4B' }, observationTimes: [] },
    encounters: [{ id: 'current', status: 'Active', type: 'Inpatient', start: '2026-12-04T06:00:00+02:00' }], observations: [], events: [], imaging: [], notes: [], infusionEvents: [], doseRecords: [],
    medications: [infusion('RX-1'), infusion('RX-2', { status: 'Paused' }), coAmoxiclav] };
  globalThis.document ??= { head: { append() {} }, createElement: () => ({}) };
  const surface = { querySelector: () => ({ addEventListener() {} }), addEventListener() {} };
  installMedicationChart({ state: { role: 'clinician', encounterId: 'current', currentUser: staff.find(person => person.id === 'demo-jaana'), demoUsers: staff, tasks: [] }, root: surface, dialog: surface,
    record: () => chart, records: () => [chart], h, num: String, icon: () => '', stamp: value => value, date: value => value, patientIdentity: () => '', timeField: id => `<input id="${id}"/>`, openDialog() {} });
  assert.deepEqual(doseFlag(infusion('RX-1')), ['Not started · due 2026-12-04T08:35:00+02:00', 'red']);
  assert.equal(doseFlag(infusion('RX-2', { status: 'Paused' })), null);
  const input = { records: [chart], user: nurse, now: demoNow, state: { currentUser: nurse, teams: [{ id: 'T', memberIds: [nurse.id] }], assignments: [{ patientId: 'P1', teamIds: ['T'], staffIds: [] }],
    orders: [], staffUpdates: [], acknowledgements: [], labResults: [], imagingReports: [], referrals: [], tasks: [], outpatient: { appointments: [] } } };
  assert.deepEqual(clinicalWorkItems(input).filter(row => row.kind === 'dose' && row.action.kind === 'infusion').map(row => [row.action.medicationId, row.actionLabel]), [['RX-1', 'Start infusion']]);
  assert.equal(clinicalWorkItems({ ...input, user: { id: 'demo-care', name: 'Care Assistant', role: 'careAssistant' } }).some(row => row.kind === 'dose'), false, 'not for a care assistant');
  chart.infusionEvents.push({ id: 'IE-1', medicationId: 'RX-1', action: 'started', time: '2026-12-04T09:00:00+02:00', rate: 2 });
  assert.equal(doseFlag(infusion('RX-1')), null);
  assert.match(medicationFlags(coAmoxiclav), /Decision support alert: Allergy/);
  assert.doesNotMatch(medicationFlags({ ...coAmoxiclav, allergyOverride: { allergy: 'Penicillin', reason: 'Tolerated before' } }), /Decision support alert: Allergy/);
  assert.match(controlledQuantity('45 mcg'), /data-per-mg="1000" value="45"/);
  assert.match(controlledQuantity('1 g'), /data-per-mg="1" value="1000"/);
  // The repeat of a given one-time dose is recorded from the prescription as well as from the chart.
  const once = { id: 'RX-ONCE', patientId: 'P1', encounterId: 'current', drugId: 'diazepam', name: 'Diazepam', dose: '10 mg', route: 'IV', frequency: 'Once', start: '2026-12-04T09:55:00+02:00', status: 'Active', repeat: { count: 1, afterMinutes: 10, criterion: 'agitation' } };
  chart.medications.push(once);
  chart.doseRecords.push({ id: 'RX-ONCE@2026-12-04T09:55', medicationId: 'RX-ONCE', action: 'given', time: '2026-12-04T09:55:00+02:00' });
  assert.match(prescriptionActions(once), /data-prn-med="RX-ONCE"[^>]*>\+&nbsp;Repeat dose \(1 left\)/);
  chart.doseRecords.push({ id: 'RX-ONCE@repeat@2026-12-04T10:05', medicationId: 'RX-ONCE', action: 'given', time: '2026-12-04T10:05:00+02:00', repeat: true });
  assert.doesNotMatch(prescriptionActions(once), /Repeat dose/, 'no repeat left');
});

let app;
before(async () => { app = await fixture(); });
after(async () => { await app?.close(); });
const recordOf = response => response.data.records.find(item => item.patient.id === maya);
// Replaces the formulary settings at the current version.
const formulary = async (admin, items) => admin('/medication/config/formulary', 'POST', { items, expectedVersion: (await admin('/workspace')).data.medication.config.versions.formulary });

test('API: dose rounds, correction-scale insulin, pain scores and injection sites', async () => {
  const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
  assert.equal((await nurse('/doses', 'POST', { patientId: maya, medicationId: 'med-amlodipine', doseId: 'med-amlodipine@2026-12-04T08:00', action: 'given', time: at('08:00'), painScore: 3 })).status, 400, 'only analgesics take a pain score');
  // A round is saved only when every time is valid.
  const items = ['med-amlodipine', 'med-omeprazole'].map(id => ({ medicationId: id, doseId: id + '@2026-12-04T08:00' }));
  const round = { patientId: maya, action: 'given', time: hours(-2), items };
  items[1].time = hours(1);
  assert.equal((await nurse('/doses/batch', 'POST', round)).status, 400);
  assert.ok(!recordOf(await nurse('/workspace')).doseRecords.some(dose => dose.id === items[0].doseId), 'nothing is written');
  items[1].time = hours(-1);
  let response = await nurse('/doses/batch', 'POST', round);
  assert.equal(response.status, 200, response.data.error);
  assert.deepEqual(items.map(item => recordOf(response).doseRecords.find(dose => dose.id === item.doseId).time), [hours(-2), hours(-1)]);
  // A correction-scale insulin dose needs the glucose and stores the units.
  response = await doctor('/medications', 'POST', { patientId: maya, encounterId: 'current', drugId: 'insulin-aspart', route: 'Subcutaneous', dose: correctionDoseText, frequency: 'Once', correctionScale: [{ from: 8, units: 2 }, { from: 12, units: 4 }] });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  const aspart = recordOf(response).medications.find(item => item.drugId === 'insulin-aspart' && item.patientId);
  const doseId = plannedDoses(aspart, aspart.start.slice(0, 10), 2)[0].id;
  const insulin = extra => nurse('/doses', 'POST', { patientId: maya, medicationId: aspart.id, doseId, action: 'given', time: new Date(Math.floor(Date.parse(aspart.start) / 60000) * 60000).toISOString(), secondCheckerId: 'demo-andres', secondPassword: demoPassword, ...extra });
  assert.equal((await insulin({})).status, 400, 'the glucose is needed');
  assert.equal((await insulin({ glucose: 6 })).status, 409, 'no insulin below the scale');
  response = await insulin({ glucose: 13.2 });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  const dose = recordOf(response).doseRecords.find(item => item.medicationId === aspart.id);
  assert.deepEqual([dose.glucose, dose.units], [13.2, 4]);
  // An as-needed analgesic records the pain score before the dose.
  response = await doctor('/medications', 'POST', { patientId: maya, drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours as needed' });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  const paracetamol = recordOf(response).medications.at(-1), now = { patientId: maya, medicationId: paracetamol.id, action: 'given', time: new Date(Math.floor(Date.parse(paracetamol.start) / 60000) * 60000).toISOString() };
  assert.equal((await nurse('/doses', 'POST', { ...now, painScore: 11 })).status, 400);
  response = await nurse('/doses', 'POST', { ...now, painScore: 7 });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(recordOf(response).doseRecords.find(item => item.medicationId === paracetamol.id).painScore, 7);
  // A subcutaneous dose records a valid injection site.
  response = await doctor('/medications', 'POST', { patientId: maya, drugId: 'enoxaparin', route: 'Subcutaneous', dose: '40 mg', frequency: 'Once', dosingIntent: 'prophylaxis' });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  const enoxaparin = recordOf(response).medications.at(-1), slot = plannedDoses(enoxaparin, tallinnDate(enoxaparin.start), 1)[0].id;
  const site = value => nurse('/doses', 'POST', { patientId: maya, medicationId: enoxaparin.id, doseId: slot, action: 'given', time: enoxaparin.start, site: value });
  assert.equal((await site('Left ear')).status, 400);
  response = await site('Left abdomen');
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(recordOf(response).doseRecords.find(item => item.id === slot).site, 'Left abdomen');
});

test('API: a nurse can document an earlier scheduled dose after a course expires without reopening the order', async t => {
  const standalone = await fixture();
  t.after(() => standalone.close());
  const nurse = await standalone.as('demo-jaana');
  const response = await nurse('/medications/verbal', 'POST', {
    patientId: maya, encounterId: 'current', drugId: 'paracetamol', route: 'IV', dose: '1 g', frequency: 'Every 8 hours',
    startAt: at('08:00'), times: ['00:00', '08:00', '16:00'], endAt: at('08:01'),
    orderedById: 'demo-andres', mode: 'Telephone', receivedAt: at('07:55'), readBack: true,
  });
  assert.equal(response.status, 200, response.data.error);
  const item = recordOf(response).medications.findLast(order => order.drugId === 'paracetamol' && order.verbalOrder);
  assert.equal(item.status, 'Completed');
  const give = patch => nurse('/doses', 'POST', { patientId: maya, medicationId: item.id, doseId: item.id + '@2026-12-04T08:00',
    action: 'given', time: at('08:00'), reason: 'Delayed documentation', ...patch });
  assert.equal((await give({ reason: '' })).status, 400);
  assert.equal((await give({ time: at('08:01') })).status, 409);
  const saved = await give({});
  assert.equal(saved.status, 200, saved.data.error);
  assert.equal(recordOf(saved).medications.find(order => order.id === item.id).status, 'Completed');
  assert.equal(recordOf(saved).doseRecords.find(dose => dose.medicationId === item.id).time, at('08:00'));
  assert.equal((await give({})).status, 400);
});

test('API: historical infusion entries, the doctor’s pump stop and hourly infusion checks', async () => {
  const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
  const prescribe = async body => { const response = await doctor('/medications', 'POST', { patientId: maya, ...body }); assert.equal(response.status, 200, response.data.error); return recordOf(response).medications.findLast(item => item.drugId === body.drugId); };
  const glucose = { drugId: 'glucose', route: 'IV', dose: '1,000 mL', frequency: 'Continuous', infusion: { rate: 80, additives: [] } };
  // An entry recorded after the order was stopped needs a reason and stays closed.
  const past = await prescribe({ ...glucose, startAt: hours(-5) });
  assert.equal((await doctor(`/medications/${past.id}/stop`, 'POST', { reason: 'No longer needed' })).status, 200);
  const run = { patientId: maya, medicationId: past.id, action: 'started', time: hours(-4), runUntil: hours(-3), reason: 'Theatre record' };
  assert.equal((await nurse('/infusions', 'POST', { ...run, reason: '' })).status, 400);
  let response = await nurse('/infusions', 'POST', run);
  assert.equal(response.status, 200, response.data.error);
  assert.equal(recordOf(response).infusionEvents.find(item => item.medicationId === past.id).runUntil, hours(-3));
  assert.equal(infusionState(recordOf(response), recordOf(response).medications.find(item => item.id === past.id)).running, false);
  // A prescriber stops a running infusion and records the pump stop with it.
  const fluid = await prescribe(glucose);
  assert.equal((await nurse('/infusions', 'POST', { patientId: maya, medicationId: fluid.id, action: 'started', time: demoNow })).status, 200);
  assert.equal((await doctor(`/medications/${fluid.id}/stop`, 'POST', { reason: 'Drinking well', pumpStoppedAt: 'yesterday' })).status, 400);
  assert.equal((await nurse(`/medications/${fluid.id}/stop`, 'POST', { reason: 'Drinking well', pumpStoppedAt: demoNow })).status, 403, 'only prescribers stop orders');
  response = await doctor(`/medications/${fluid.id}/stop`, 'POST', { reason: 'Drinking well', pumpStoppedAt: demoNow });
  assert.equal(response.status, 200);
  assert.equal(recordOf(response).infusionEvents.filter(item => item.medicationId === fluid.id).at(-1).action, 'stopped');
  assert.equal((await doctor(`/medications/${fluid.id}/stop`, 'POST', { reason: 'Again', pumpStoppedAt: demoNow })).status, 409);
  // Each infusion entry closes the previous hourly check task and opens the next.
  const saline = await prescribe({ ...glucose, drugId: 'saline' });
  response = await nurse('/infusions', 'POST', { patientId: maya, medicationId: saline.id, action: 'started', time: saline.start });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  const start = recordOf(response).infusionEvents.at(-1);
  assert.equal(response.data.tasks.find(task => task.id === 'TASK-INFUSION-CHECK-' + start.id)?.status, 'open');
  response = await nurse('/infusions', 'POST', { patientId: maya, medicationId: saline.id, action: 'checked', time: saline.start });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data.tasks.find(task => task.id === 'TASK-INFUSION-CHECK-' + start.id)?.status, 'done');
  assert.equal(response.data.tasks.find(task => task.id === 'TASK-INFUSION-CHECK-' + recordOf(response).infusionEvents.at(-1).id)?.status, 'open');
});

test('API: retrospective one-time doses, batch numbers, a second check for a colleague’s dose and protocol orders', async () => {
  const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
  const prescribe = async body => { const response = await doctor('/medications', 'POST', { patientId: maya, ...body }); assert.equal(response.status, 200, response.data.error); return recordOf(response).medications.filter(item => item.drugId === body.drugId).at(-1); };
  const slotOf = medication => `${medication.id}@${tallinnDate(medication.start)}T${new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(medication.start))}`;
  // Tranexamic acid given in an emergency three hours ago is ordered and recorded at that time.
  const startAt = new Date(Math.floor(Date.parse(hours(-3)) / 60000) * 60000).toISOString();
  const txa = await prescribe({ drugId: 'tranexamic-acid', route: 'IV', dose: '1 g', frequency: 'Once', startAt });
  assert.equal(txa.start, startAt);
  assert.equal((await nurse('/doses', 'POST', { patientId: maya, medicationId: txa.id, doseId: slotOf(txa), action: 'given', time: startAt })).status, 200);
  // Anti-D immunoglobulin is traced by a valid batch number.
  const antiD = await prescribe({ drugId: 'anti-d', route: 'Intramuscular', dose: '1500 IU', frequency: 'Once' });
  const give = extra => nurse('/doses', 'POST', { patientId: maya, medicationId: antiD.id, doseId: slotOf(antiD), action: 'given', time: antiD.start, ...extra });
  assert.equal((await give({})).status, 400);
  assert.equal((await give({ batch: 'x' })).status, 400);
  const batched = await give({ batch: 'ad-2026-114' });
  assert.equal(batched.status, 200);
  assert.equal(recordOf(batched).doseRecords.find(item => item.id === slotOf(antiD)).batch, 'AD-2026-114');
  // A dose flagged for a second check given by another nurse: the recorder may be its second checker, never of their own dose.
  assert.equal((await formulary(doctor, { oxytocin: { restricted: false, inStock: true, instructions: '', doubleCheck: true } })).status, 200);
  const oxytocin = await prescribe({ drugId: 'oxytocin', route: 'IV', dose: '5 IU', frequency: 'Once' });
  const oxy = extra => nurse('/doses', 'POST', { patientId: maya, medicationId: oxytocin.id, doseId: slotOf(oxytocin), action: 'given', time: oxytocin.start, secondCheckerId: 'demo-jaana', ...extra });
  assert.equal((await oxy({})).status, 409);
  assert.equal((await oxy({ givenById: 'demo-piret' })).status, 200);
  // A nurse starts the hypoglycaemia protocol as a protocol order in the doctor's name.
  const response = await nurse('/medications/verbal', 'POST', { patientId: maya, drugId: 'glucose-20', route: 'IV', dose: '100 mL', frequency: 'Once', repeat: { count: 2, afterMinutes: 15, criterion: 'Capillary glucose still below 4 mmol/L' }, indication: 'Hypoglycaemia protocol', orderedById: 'demo-andres', mode: 'Protocol order' });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  const protocol = recordOf(response).medications.at(-1);
  assert.deepEqual([protocol.verbalOrder.mode, protocol.verbalOrder.countersignedAt, protocol.author], ['Protocol order', null, 'Andres Mägi']);
});

test('a second checker is required only for flagged medicines and doses above the medicine limit', () => {
  const second = (medication, formulary = {}) => bedsideChecks(medication, { formulary }).second;
  assert.equal(second({ drugId: 'insulin-aspart', dose: '10 IU' }), false, 'a usual insulin dose');
  assert.equal(second({ drugId: 'insulin-aspart', dose: '40 IU' }), true, 'above the default 30 IU');
  assert.equal(second({ drugId: 'insulin-aspart', dose: correctionDoseText, correctionScale: [{ from: 8, units: 2 }, { from: 12, units: 20 }] }), false, 'the largest correction step counts');
  assert.equal(second({ drugId: 'magnesium-sulfate', dose: '5000 mg' }), true, 'mg compares with the 4 g limit');
  assert.equal(second({ drugId: 'magnesium-sulfate', dose: '20 g in 500 mL' }), false, 'an infusion bag is not a single dose');
  assert.equal(second({ drugId: 'heparin', dose: '25000 IU in 50 mL' }), false);
  assert.equal(second({ drugId: 'saline', dose: '1,000 mL', infusion: { additives: [{ id: 'kcl', mmol: 20 }] } }), false, 'potassium within its limits');
  assert.equal(second({ drugId: 'oxytocin', dose: '5 IU' }), false, 'high-risk alone is a warning');
  assert.equal(second({ drugId: 'oxytocin', dose: '5 IU' }, { oxytocin: { doubleCheck: true } }), true);
  assert.equal(second({ drugId: 'morphine', dose: '5 mg' }, { morphine: { doubleCheckAbove: '5 IU' } }), false, 'different units never compare');
});

test('API: an insulin dose above the configured limit needs a second checker and the limit is validated', async () => {
  const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
  const settings = doubleCheckAbove => ({ 'insulin-aspart': { restricted: false, inStock: true, instructions: '', doubleCheckAbove } });
  for (const limit of ['30', 'ten IU', '0 IU', '-5 mg', 5]) assert.equal((await formulary(doctor, settings(limit))).status, 400, String(limit));
  let response = await formulary(doctor, settings(' 8 RÜ '));
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data.medication.config.formulary['insulin-aspart'].doubleCheckAbove, '8 IU');
  response = await doctor('/medications', 'POST', { patientId: maya, drugId: 'insulin-aspart', route: 'Subcutaneous', dose: '10 IU', frequency: 'Once' });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  const aspart = recordOf(response).medications.filter(item => item.drugId === 'insulin-aspart').at(-1);
  const give = () => nurse('/doses', 'POST', { patientId: maya, medicationId: aspart.id, doseId: plannedDoses(aspart, tallinnDate(aspart.start), 1)[0].id, action: 'given', time: new Date(Math.floor(Date.parse(aspart.start) / 60000) * 60000).toISOString() });
  response = await give();
  assert.equal(response.status, 409);
  assert.match(response.data.error, /Choose the second checker/);
  assert.equal((await formulary(doctor, settings(''))).status, 200);
  response = await give();
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.ok(!recordOf(response).doseRecords.find(item => item.medicationId === aspart.id).secondChecker);
});
