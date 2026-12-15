// Open medication findings from the SIM10 simulation: early doses (F99), times from the first dose (F100), the anticoagulant
// switch (F174), a repeat rule for a single dose (F15/F37), a pre-dose pain score (F38) and stale blood orders (F140).
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoNow, draftPrescription, patientRecords, plannedDoses, doseSchedule, updateDose, unrecordedDoses, repeatDue } from '../ehr/model.js';
import { switchTime, canSwitch, painScored, bloodOrderStale } from '../ehr/medication-chart.js';

const maya = 'DEMO-2048';
const base = patientRecords.find(record => record.patient.id === maya);
const record = (medications = [], doseRecords = []) => ({ ...base, patient: { ...base.patient, allergies: [], allergyDetails: [], location: { setting: 'Outpatient' } }, medications, doseRecords });
const at = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();
const bisoprolol = { drugId: 'bisoprolol', name: 'Bisoprolol', dose: '5 mg', route: 'Oral', frequency: 'Once daily', times: ['08:00'], authorId: 'demo-andres' };

test('F99: a dose given up to 2 hours early satisfies the planned time instead of leaving it not recorded', () => {
  // The dose was recorded on the old prescription, which a dose change then ended at 08:00.
  const old = { ...bisoprolol, id: 'RX-OLD', status: 'Replaced', start: '2026-12-01T06:00:00.000Z', end: at('08:00') };
  const current = { ...bisoprolol, id: 'RX-NEW', dose: '2.5 mg', status: 'Active', start: at('08:00') };
  const early = { id: 'RX-OLD@2026-12-04T08:00', medicationId: 'RX-OLD', action: 'given', time: at('07:00'), by: 'Nurse' };
  let chart = record([old, current], [early]);
  const slot = doseSchedule(chart, '2026-12-04', 1).find(row => row.medication.id === 'RX-NEW').doses[0];
  assert.deepEqual([slot.status, slot.record.id], ['Given', early.id]);
  assert.equal(unrecordedDoses(chart).filter(dose => dose.medicationId === 'RX-NEW').length, 0, 'no missed-dose prompt');
  assert.throws(() => updateDose(chart, { medicationId: 'RX-NEW', doseId: slot.id, action: 'given', time: at('08:05') }), /earlier dose of this medicine covers/, 'not given twice');
  // A documented one-time pre-operative dose covers the regular dose as well.
  const preop = { ...bisoprolol, id: 'RX-PRE', frequency: 'Once', times: null, status: 'Stopped', start: at('07:00'), end: at('07:30') };
  chart = record([preop, { ...current, start: '2026-12-01T06:00:00.000Z' }], [{ id: 'RX-PRE@2026-12-04T07:00', medicationId: 'RX-PRE', action: 'given', time: at('07:00') }]);
  assert.equal(doseSchedule(chart, '2026-12-04', 1).find(row => row.medication.id === 'RX-NEW').doses[0].status, 'Given');
  // Three hours early is a different dose: the planned one stays open.
  chart = record([old, current], [{ ...early, time: at('05:00') }]);
  assert.equal(doseSchedule(chart, '2026-12-04', 1).find(row => row.medication.id === 'RX-NEW').doses[0].status, 'Not recorded');
  // A dose given early on its own slot is unchanged, and does not also cover the next day.
  chart = record([{ ...current, start: '2026-12-01T06:00:00.000Z' }], [{ id: 'RX-NEW@2026-12-04T08:00', medicationId: 'RX-NEW', action: 'given', time: at('07:00') }]);
  assert.deepEqual(doseSchedule(chart, '2026-12-04', 2)[0].doses.map(dose => dose.status), ['Given', 'Planned']);
});

test('F100: every-N-hours doses can follow the first dose instead of the standard times', () => {
  const standard = draftPrescription({ drugId: 'cefazolin', route: 'IV', dose: '2 g', frequency: 'Every 8 hours', startAt: at('14:22') }, record());
  assert.deepEqual(standard.times, ['06:00', '14:00', '22:00'], 'standard times stay the default');
  const draft = draftPrescription({ drugId: 'cefazolin', route: 'IV', dose: '2 g', frequency: 'Every 8 hours', startAt: at('14:22'), timesFromStart: true, times: ['06:00', '14:00', '22:00'] }, record());
  assert.deepEqual([draft.times, draft.timesFromStart], [['06:22', '14:22', '22:22'], true]);
  // Started now (with seconds), the first dose is the start minute itself.
  const course = { id: 'RX-C', ...draft, start: new Date(Date.parse(at('14:22')) + 35000).toISOString(), status: 'Active' };
  assert.deepEqual(plannedDoses(course, '2026-12-04', 2).slice(0, 3).map(dose => dose.id.slice(5)), ['2026-12-04T14:22', '2026-12-04T22:22', '2026-12-05T06:22']);
  // SIM14 1O2: once daily may follow the start (every 24 hours); a clock-time frequency such as at night may not.
  assert.deepEqual(draftPrescription({ drugId: 'bisoprolol', route: 'Oral', dose: '5 mg', frequency: 'Once daily', startAt: at('14:22'), timesFromStart: true }, record()).times, ['14:22']);
  assert.throws(() => draftPrescription({ drugId: 'atorvastatin', route: 'Oral', dose: '20 mg', frequency: 'At night', timesFromStart: true }, record()), /every 2 to 24 hours/);
  assert.throws(() => draftPrescription({ drugId: 'cefazolin', route: 'IV', dose: '2 g', frequency: 'Every 8 hours', timesFromStart: 'yes' }, record()), /follow the first dose/);
});

test('F15/F37: a one-time dose may be repeated after an interval, as often as the rule allows', () => {
  const rule = { count: 1, afterMinutes: 10, criterion: 'pain score above 6' };
  const draft = draftPrescription({ drugId: 'paracetamol', route: 'IV', dose: '1 g', frequency: 'Once', repeat: rule }, record());
  assert.deepEqual([draft.repeat, draft.dailyMg], [rule, 2000], 'the repeat counts towards the daily amount');
  assert.throws(() => draftPrescription({ drugId: 'paracetamol', route: 'IV', dose: '1 g', frequency: 'Every 6 hours', repeat: rule }, record()), /one-time dose only/);
  assert.throws(() => draftPrescription({ drugId: 'paracetamol', route: 'IV', dose: '1 g', frequency: 'Once', repeat: { ...rule, afterMinutes: 2 } }, record()), /5 to 240 minutes/);
  const once = { id: 'RX-ONCE', ...draft, start: at('09:00'), status: 'Active', authorId: 'demo-andres' };
  let chart = record([once]);
  assert.throws(() => updateDose(chart, { medicationId: 'RX-ONCE', action: 'given', time: at('09:15') }), /first dose before a repeat/);
  assert.equal(repeatDue(chart, once), null);
  chart = { ...chart, doseRecords: [updateDose(chart, { medicationId: 'RX-ONCE', doseId: 'RX-ONCE@2026-12-04T09:00', action: 'given', time: at('09:00') })] };
  assert.deepEqual(repeatDue(chart, once), { left: 1, from: at('09:10') });
  assert.throws(() => updateDose(chart, { medicationId: 'RX-ONCE', action: 'given', time: at('09:05') }), /no sooner than 10 minutes/);
  const repeat = updateDose(chart, { medicationId: 'RX-ONCE', action: 'given', time: at('09:12') });
  chart = { ...chart, doseRecords: [...chart.doseRecords, repeat] };
  assert.deepEqual(doseSchedule(chart, '2026-12-04', 1)[0].doses.map(dose => [dose.status, Boolean(dose.repeat)]), [['Given', false], ['Given', true]]);
  assert.throws(() => updateDose(chart, { medicationId: 'RX-ONCE', action: 'given', time: at('09:30') }), /All repeats/);
  assert.equal(repeatDue(chart, once), null);
  assert.equal(updateDose(chart, { medicationId: 'RX-ONCE', doseId: repeat.id, action: 'planned', reason: 'Recorded on the wrong patient' }), null, 'a repeat can be removed with a reason');
});

test('F174 and F38: switch helpers and pain-scored medicines', () => {
  const enoxaparin = base.medications.find(item => item.id === 'med-enoxaparin');
  assert.equal(switchTime(enoxaparin, demoNow), at('21:00'), 'the next evening dose');
  assert.ok(canSwitch(enoxaparin, 'apixaban'));
  assert.ok(!canSwitch(enoxaparin, 'ibuprofen'));
  assert.deepEqual(['morphine', 'oxycodone', 'paracetamol', 'ibuprofen', 'bisoprolol'].map(painScored), [true, true, true, true, false]);
});

test('F140: an open blood order with no transfusion a day after it was needed is stale until confirmed', () => {
  const order = { status: 'Ordered', orderedAt: '2026-12-01T08:00:00.000Z', neededAt: '2026-12-01T10:00:00.000Z', unitsIssued: [] };
  assert.ok(bloodOrderStale(order, demoNow));
  assert.ok(!bloodOrderStale({ ...order, confirmed: { at: at('09:00') } }, demoNow));
  assert.ok(!bloodOrderStale({ ...order, status: 'Cancelled' }, demoNow));
  assert.ok(!bloodOrderStale({ ...order, unitsIssued: [{ start: { at: '2026-12-01T11:00:00.000Z' } }] }, demoNow));
  assert.ok(!bloodOrderStale({ ...order, neededAt: at('08:00') }, demoNow));
});

const recordOf = (response, id = maya) => response.data.records.find(item => item.patient.id === id);

test('API: an anticoagulant switch ends the current one at its next dose; pain scores and blood confirmations are saved', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const apixaban = { patientId: maya, encounterId: 'current', drugId: 'apixaban', route: 'Oral', dose: '5 mg', frequency: 'Twice daily' };
    let response = await doctor('/medications', 'POST', { ...apixaban, startAt: at('20:00'), switchFrom: 'med-enoxaparin' });
    assert.equal(response.status, 409, 'the switch starts at the next enoxaparin dose');
    response = await doctor('/medications', 'POST', { ...apixaban, startAt: at('21:00'), switchFrom: 'med-enoxaparin' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const medications = recordOf(response).medications, started = medications.find(item => item.drugId === 'apixaban'), ended = medications.find(item => item.id === 'med-enoxaparin');
    assert.deepEqual([started.status, started.start, started.switchedFrom, started.supportOverride], ['Scheduled', at('21:00'), 'med-enoxaparin', undefined], 'no override needed: they do not overlap');
    assert.deepEqual([ended.end, ended.stopReason], [at('21:00'), 'Switched to Apixaban']);
    assert.equal(plannedDoses(ended, '2026-12-04', 1).length, 0, 'tonight’s enoxaparin dose is no longer planned');

    response = await doctor('/medications', 'POST', { patientId: maya, encounterId: 'current', drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours as needed' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const paracetamol = recordOf(response).medications.find(item => item.drugId === 'paracetamol' && item.patientId), given = new Date(Math.floor(Date.parse(paracetamol.start) / 60000) * 60000).toISOString();
    response = await nurse('/doses', 'POST', { patientId: maya, medicationId: paracetamol.id, action: 'given', time: given, painScore: 11 });
    assert.equal(response.status, 400);
    response = await nurse('/doses', 'POST', { patientId: maya, medicationId: paracetamol.id, action: 'given', time: given, painScore: 7 });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(recordOf(response).doseRecords.find(item => item.medicationId === paracetamol.id).painScore, 7);
    response = await nurse('/doses', 'POST', { patientId: maya, medicationId: 'med-amlodipine', doseId: 'med-amlodipine@2026-12-04T08:00', action: 'given', time: at('08:00'), painScore: 3 });
    assert.equal(response.status, 400, 'only analgesics take a pain score');

    response = await doctor('/blood-orders', 'POST', { patientId: maya, encounterId: 'current', productId: 'rbc', units: 1, urgency: 'Routine', attributes: [], neededAt: at('12:00'), operationId: null, indication: 'Hb 68 g/L' });
    const order = recordOf(response).bloodOrders[0];
    assert.equal((await nurse(`/blood-orders/${order.id}/confirm`, 'POST', { expectedVersion: 1 })).status, 403, 'the prescriber confirms');
    response = await doctor(`/blood-orders/${order.id}/confirm`, 'POST', { expectedVersion: 1 });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(recordOf(response).bloodOrders[0].confirmed.by, 'Andres Mägi');
  } finally { await app.close(); }
});
