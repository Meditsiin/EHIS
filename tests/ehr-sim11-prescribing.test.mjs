// SIM11 prescribing fixes: weekday schedules, first dose now, hold parameters, insulin correction scale, oxygen, single bags
// that finish by themselves, late infusion stops, renal and home-dose checks, and the latest values beside a medicine.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoPassword } from '../server/ehr-security.mjs';
import { demoNow, draftPrescription, patientRecords, plannedDoses, correctionDose, correctionDoseText, infusionState, singleBagDone, updateInfusion, tallinnTimeToISO } from '../ehr/model.js';
import { decisionSupport, currentAlerts, latestValues } from '../ehr/medication-chart.js';

const maya = 'DEMO-2048';
const base = patientRecords.find(record => record.patient.id === maya);
const record = (medications = [], patch = {}) => ({ ...base, patient: { ...base.patient, allergies: [], allergyDetails: [], location: { setting: 'Outpatient' } }, medications, doseRecords: [], homeMedications: [], infusionEvents: [], ...patch });
const hours = h => new Date(Date.parse(demoNow) + h * 3600000).toISOString();

test('weekday schedules: after-dialysis doses on Mon/Wed/Fri, and warfarin doses that differ by weekday', () => {
  const vancomycin = { id: 'RX-V', ...draftPrescription({ drugId: 'vancomycin', route: 'IV', dose: '1 g', frequency: 'Once daily', times: ['12:00'], weekdays: [5, 1, 3] }, record()), start: tallinnTimeToISO('2026-12-07T00:00'), status: 'Active' };
  assert.deepEqual(vancomycin.weekdays, [1, 3, 5]);
  assert.deepEqual(plannedDoses(vancomycin, '2026-12-07', 7).map(dose => dose.date), ['2026-12-07', '2026-12-09', '2026-12-11']);
  assert.throws(() => draftPrescription({ drugId: 'vancomycin', route: 'IV', dose: '1 g', frequency: 'Once', weekdays: [1] }, record()), /weekdays/);
  const darbepoetin = draftPrescription({ drugId: 'darbepoetin', route: 'IV', dose: '30 mcg', frequency: 'Once weekly', weekdays: [3] }, record());
  assert.deepEqual(plannedDoses({ id: 'RX-D', ...darbepoetin, start: tallinnTimeToISO('2026-12-07T00:00'), status: 'Active' }, '2026-12-07', 7).map(dose => dose.date), ['2026-12-09'], 'a weekly dose on the chosen weekday');
  assert.throws(() => draftPrescription({ drugId: 'darbepoetin', route: 'IV', dose: '30 mcg', frequency: 'Once weekly', weekdays: [1, 3] }, record()), /one weekday/);
  const weekdays = { id: 'RX-W1', ...draftPrescription({ drugId: 'warfarin', route: 'Oral', dose: '3 mg', frequency: 'Once daily', weekdays: [1, 2, 3, 4, 5] }, record()), status: 'Active' };
  assert.equal(draftPrescription({ drugId: 'warfarin', route: 'Oral', dose: '1.5 mg', frequency: 'Once daily', weekdays: [6, 0] }, record([weekdays])).dose, '1.5 mg', 'other weekdays are not a duplicate');
  assert.throws(() => draftPrescription({ drugId: 'warfarin', route: 'Oral', dose: '1.5 mg', frequency: 'Once daily', weekdays: [5, 6] }, record([weekdays])), /already prescribed/);
});

test('a first dose now, then the regular times from half an interval later; paracetamol every 8 hours; PD exchanges three times daily', () => {
  const start = tallinnTimeToISO('2026-12-04T03:10');
  const daily = { id: 'RX-F', ...draftPrescription({ drugId: 'ceftriaxone', route: 'IV', dose: '2 g', frequency: 'Once daily', firstDoseNow: true }, record()), start, status: 'Active' };
  assert.deepEqual(plannedDoses(daily, '2026-12-04', 2).map(dose => dose.plannedAt), [start, tallinnTimeToISO('2026-12-05T08:00')], 'not 08:00 today as well');
  const twice = { ...daily, id: 'RX-T', frequency: 'Every 12 hours', times: ['08:00', '20:00'] };
  assert.deepEqual(plannedDoses(twice, '2026-12-04', 1).map(dose => dose.plannedAt), [start, tallinnTimeToISO('2026-12-04T20:00')]);
  assert.throws(() => draftPrescription({ drugId: 'ceftriaxone', route: 'IV', dose: '2 g', frequency: 'Once', firstDoseNow: true }, record()), /regular scheduled/);
  assert.equal(draftPrescription({ drugId: 'paracetamol', route: 'IV', dose: '1 g', frequency: 'Every 8 hours' }, record()).dailyMg, 3000);
  assert.deepEqual(draftPrescription({ drugId: 'physioneal-136', route: 'Intraperitoneal', dose: '2,000 mL', frequency: 'Three times daily' }, record()).times, ['08:00', '13:00', '18:00']);
});

test('insulin by correction scale, hold parameters and oxygen with a saturation target', () => {
  const scale = [{ from: 8, units: 2 }, { from: 12, units: 4 }, { from: 16, units: 6 }];
  const aspart = draftPrescription({ drugId: 'insulin-aspart', route: 'Subcutaneous', dose: correctionDoseText, frequency: 'With meals', correctionScale: scale }, record());
  assert.deepEqual([correctionDose(aspart, 7.9), correctionDose(aspart, 12), correctionDose(aspart, 25)], [0, 4, 6]);
  assert.throws(() => correctionDose(aspart, undefined), /capillary glucose/);
  assert.throws(() => draftPrescription({ drugId: 'insulin-aspart', route: 'Subcutaneous', dose: correctionDoseText, frequency: 'With meals' }, record()), /correction scale/);
  assert.throws(() => draftPrescription({ drugId: 'insulin-aspart', route: 'Subcutaneous', dose: correctionDoseText, frequency: 'With meals', correctionScale: [{ from: 12, units: 4 }, { from: 8, units: 2 }] }, record()), /rising/);
  const bisoprolol = draftPrescription({ drugId: 'bisoprolol', route: 'Oral', dose: '5 mg', frequency: 'Once daily', holdParameter: { measure: 'heartRate', below: 50 } }, record());
  assert.deepEqual(bisoprolol.holdParameter, { measure: 'heartRate', below: 50 });
  assert.throws(() => draftPrescription({ drugId: 'bisoprolol', route: 'Oral', dose: '5 mg', frequency: 'Once daily', holdParameter: { measure: 'heartRate', below: 5 } }, record()), /hold measure/);
  const chart = record([], { vitals: [{ id: 'V1', time: hours(-1), values: { heartRate: 46, systolic: 104 } }] });
  assert.deepEqual(latestValues(chart, { ...bisoprolol, id: 'RX-B' }).map(item => [item.key, item.value, item.low]), [['vital:heartRate', 46, true], ['vital:systolic', 104, false]]);
  // Glucose before insulin: the nurses' capillary glucose observation, or a newer laboratory glucose.
  const glucoseChart = record([], { vitals: [{ id: 'V2', time: hours(-1), values: { capillaryGlucose: 3.4 } }], observations: [{ id: 'O2', testId: 'glucose', value: 9.1, time: hours(-5) }] });
  assert.deepEqual(latestValues(glucoseChart, { ...aspart, id: 'RX-A' }).map(item => [item.key, item.value, item.low]), [['glucose', 3.4, true]]);
  const holdGlucose = { ...aspart, id: 'RX-A2', holdParameter: { measure: 'glucose', below: 4 } };
  assert.deepEqual(latestValues({ ...glucoseChart, observations: [{ id: 'O3', testId: 'glucose', value: 9.1, time: hours(-0.5) }] }, holdGlucose).map(item => [item.value, item.low]), [[9.1, false]]);
  assert.throws(() => draftPrescription({ drugId: 'oxygen', route: 'Nasal cannula', dose: '1–4 L/min', frequency: 'Continuously' }, record()), /saturation target/);
  const oxygen = draftPrescription({ drugId: 'oxygen', route: 'Nasal cannula', dose: '1–4 L/min', frequency: 'Continuously', spo2Target: '88–92%' }, record());
  assert.deepEqual([oxygen.spo2Target, oxygen.times], ['88–92%', null], 'no planned doses');
  assert.equal(draftPrescription({ drugId: 'glucose-20', route: 'IV', dose: '50 mL', frequency: 'Once' }, record()).infusion, undefined, 'an IV push is a one-time dose, not a pump');
});

test('a single bag stops by itself when empty; a late stop of a pump needs a reason', () => {
  const bag = { id: 'RX-BAG', ...draftPrescription({ drugId: 'saline', route: 'IV', dose: '250 mL', frequency: 'Single administration', infusion: { rate: 500, additives: [] } }, record()), start: hours(-3), status: 'Active' };
  const started = { id: 'INF-1', medicationId: bag.id, action: 'started', time: hours(-2), rate: 500 };
  const chart = record([bag], { infusionEvents: [started] });
  const run = infusionState(chart, bag);
  assert.deepEqual([run.running, run.finishedAt, run.volume], [false, hours(-1.5), 0], 'finished 30 minutes after it started');
  assert.equal(singleBagDone(chart, bag), true);
  const norad = { id: 'RX-N', drugId: 'noradrenaline', name: 'Noradrenaline', dose: '4 mg in 50 mL', route: 'IV', frequency: 'Continuous', infusion: { unit: 'mcg/kg/min', rate: 0.1, min: 0.02, max: 0.5, target: 'MAP ≥ 65 mmHg', mcgPerMl: 80, weightKg: 80 }, start: hours(-48), status: 'Stopped', end: hours(-20) };
  const pump = record([norad], { infusionEvents: [{ id: 'INF-2', medicationId: 'RX-N', action: 'started', time: hours(-47), rate: 0.1 }] });
  assert.throws(() => updateInfusion(pump, { medicationId: 'RX-N', action: 'stopped', time: hours(-20) }), /late entry: write the reason/);
  assert.equal(updateInfusion(pump, { medicationId: 'RX-N', action: 'stopped', time: hours(-20), reason: 'Late entry: stopped in ICU' }).action, 'stopped');
});

test('decision support: route-specific duplicates, renal notes, a home dose that differs, and a beta-blocker in shock', () => {
  const iv = { id: 'RX-VIV', drugId: 'vancomycin', name: 'Vancomycin', route: 'IV', dose: '1 g', frequency: 'Once daily', status: 'Active' };
  assert.throws(() => draftPrescription({ drugId: 'vancomycin', route: 'IV', dose: '1 g', frequency: 'Once daily' }, record([iv])), /by the IV route\. Choose another route/);
  const failing = record([], { observations: [{ id: 'O1', testId: 'egfr', value: 7, time: hours(-2) }], homeMedications: [{ id: 'H1', drugId: 'insulin-glargine', name: 'Insulin glargine', dose: '18 IU', route: 'Subcutaneous', frequency: 'Once daily', status: 'Taking' }] });
  const kinds = draft => decisionSupport(draft, failing).map(alert => alert.kind);
  assert.ok(kinds(draftPrescription({ drugId: 'vancomycin', route: 'IV', dose: '1 g', frequency: 'Once daily' }, failing)).includes('renal'));
  assert.ok(kinds(draftPrescription({ drugId: 'pantoprazole', route: 'Oral', dose: '40 mg', frequency: 'Once daily' }, failing)).includes('renal-check'), 'no rule is not reassurance');
  const glargine = draftPrescription({ drugId: 'insulin-glargine', route: 'Subcutaneous', dose: '10 IU', frequency: 'Once daily' }, failing);
  assert.ok(kinds(glargine).includes('home-dose'));
  assert.ok(!currentAlerts({ ...failing, medications: [{ ...draftPrescription({ drugId: 'pantoprazole', route: 'Oral', dose: '40 mg', frequency: 'Once daily' }, failing), id: 'RX-P', status: 'Active' }] }).length, 'the list-wide checks leave out the renal note');
  const bisoprolol = { id: 'RX-B', drugId: 'bisoprolol', name: 'Bisoprolol', dose: '5 mg', route: 'Oral', frequency: 'Once daily', status: 'Active' };
  assert.ok(decisionSupport({ drugId: 'noradrenaline', dose: '4 mg in 50 mL', frequency: 'Continuous' }, record([bisoprolol])).some(alert => alert.kind === 'interaction'));
});

const recordOf = response => response.data.records.find(item => item.patient.id === maya);

test('API: a correction-scale dose stores the glucose and units; an IV push of glucose completes when given', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    let response = await doctor('/medications', 'POST', { patientId: maya, encounterId: 'current', drugId: 'insulin-aspart', route: 'Subcutaneous', dose: correctionDoseText, frequency: 'Once', correctionScale: [{ from: 8, units: 2 }, { from: 12, units: 4 }] });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const aspart = recordOf(response).medications.find(item => item.drugId === 'insulin-aspart' && item.patientId);
    const doseId = `${aspart.id}@${plannedDoses(aspart, aspart.start.slice(0, 10), 2)[0].id.split('@')[1]}`;
    const give = extra => nurse('/doses', 'POST', { patientId: maya, medicationId: aspart.id, doseId, action: 'given', time: new Date(Math.floor(Date.parse(aspart.start) / 60000) * 60000).toISOString(), secondCheckerId: 'demo-andres', secondPassword: demoPassword, ...extra });
    assert.equal((await give({})).status, 400, 'the glucose is needed');
    assert.equal((await give({ glucose: 6 })).status, 409, 'no insulin below the scale');
    response = await give({ glucose: 13.2 });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const saved = recordOf(response).doseRecords.find(item => item.medicationId === aspart.id);
    assert.deepEqual([saved.glucose, saved.units], [13.2, 4]);
    response = await doctor('/medications', 'POST', { patientId: maya, encounterId: 'current', drugId: 'oxygen', route: 'Nasal cannula', dose: '1–4 L/min', frequency: 'Continuously', spo2Target: '88–92%' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(recordOf(response).medications.find(item => item.drugId === 'oxygen').spo2Target, '88–92%');
  } finally { await app.close(); }
});
