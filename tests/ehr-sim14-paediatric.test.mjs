import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { bedsidePews, earlyWarningScore, news2, draftVitals, getDemoNow } from '../ehr/model.js';
import { doctorAlerts, urineHours, urinePlan, urineThreshold, rowPoints, suggestUrineMonitoring } from '../ehr/nursing.js';
import { latestScoredVitals, news2Alert, sepsisScreen } from '../ehr/deterioration.js';

const now = '2026-12-04T10:30:00+02:00', ago = hours => new Date(Date.parse(now) - hours * 3600000).toISOString();
const baseline = { respiratoryEffort: 'normal', capillaryRefill: 1.5, spo2: 96, oxygen: false };
test('Bedside PEWS uses the five age bands at measurement time and never applies adult NEWS2 under 16', () => {
  for (const [dob, hr, bp, rr, highHr, highBp, lowRr] of [
    ['2026-12-03', 140, 70, 50, 190, 130, 15],
    ['2026-09-04', 120, 90, 40, 180, 150, 15],
    ['2025-12-04', 95, 100, 25, 170, 160, 12],
    ['2021-12-04', 80, 110, 22, 150, 170, 10],
    ['2013-12-04', 75, 120, 14, 140, 190, 9],
  ]) {
    const patient = { dob };
    const values = { ...baseline, heartRate: hr, systolic: bp, respiratoryRate: rr, consciousness: 'A', temperature: 36.8 };
    assert.equal(news2(values, patient, now), null);
    assert.equal(earlyWarningScore(values, patient, now).score, 0, dob);
    assert.equal(bedsidePews({ ...values, heartRate: highHr, systolic: highBp, respiratoryRate: lowRr }, patient, now).score, 12, dob);
    assert.equal(bedsidePews({ ...values, respiratoryEffort: 'mild', capillaryRefill: 3, spo2: 90 }, patient, now).score, 7);
    assert.equal(news2Alert({ ...values, respiratoryEffort: 'mild', capillaryRefill: 3, spo2: 90 }, { news2Trigger: 1 }, patient, now), null);
    const sick = { ...values, respiratoryEffort: 'severe', oxygen: true, fio2: 50 };
    assert.equal(news2Alert(sick, { news2Trigger: 20 }, patient, now).score, 8);
    const record = { patient, vitals: [{ id: 'OBS-4', time: ago(0), values: sick }], diagnoses: [{ code: 'A41' }] };
    assert.equal(latestScoredVitals(record, now).news.name, 'Bedside PEWS');
    assert.equal(sepsisScreen(record, undefined, now), null, 'the adult sepsis screen must not read PEWS as NEWS2');
    assert.equal(rowPoints('news2', { record }, ago(1), ago(-1))[0].value, 8);
    assert.equal(bedsidePews({ ...sick, fio2: undefined }, patient, now), null, 'no dose of oxygen known');
    assert.equal(bedsidePews({ ...sick, fio2: undefined, oxygenFlow: 3.9 }, patient, now).score, 6);
  }
  assert.equal(bedsidePews(baseline, { dob: '2010-12-04' }, now), null);
});

test('PEWS only accepts paediatric observations with valid values and a compatible oxygen answer', () => {
  const patient = { age: 5 }, time = getDemoNow();
  for (const values of [{ respiratoryEffort: 'none' }, { capillaryRefill: -1 }, { capillaryRefill: '3' }, { fio2: 60, oxygen: false }, { fio2: 150, oxygen: true }]) {
    assert.throws(() => draftVitals({ patient }, { values, time }));
  }
  assert.throws(() => draftVitals({ patient: { age: 16 } }, { values: baseline, time }), /under age 16/);
  assert.deepEqual(draftVitals({ patient }, { values: baseline, time }).values, baseline);
  const extreme = { respiratoryRate: 91, systolic: 44, diastolic: 22 };
  assert.deepEqual(draftVitals({ patient: { age: 0 } }, { values: extreme, time }).values, extreme);
  assert.throws(() => draftVitals({ patient: { age: 17 } }, { values: extreme, time }), /must be between/);
});

const patient = { id: 'U1', dob: '1997-01-03', weightKg: 80 };
const record = { patient, encounters: [{ id: 'current', type: 'Inpatient', status: 'Active' }] };
const monitor = { patientId: 'U1', kind: 'urineMonitoring', enabled: true, encounterId: 'current', time: ago(3) };
const sample = (hours, volume, route = 'Urine') => ({ id: 'NUR-' + hours, kind: 'fluid', patientId: 'U1', direction: 'out', time: ago(hours), route, volume });
test('hourly urine output distinguishes missing entries from zero and alerts on consecutive complete hours', () => {
  assert.equal(urineThreshold(record, now), 40);
  assert.equal(urineThreshold({ patient: { id: 'U1' } }, now), 30);
  assert.equal(urineThreshold({ patient: { dob: '2025-12-05', weightKg: 7 } }, now), 7);
  assert.equal(urineThreshold({ patient: { dob: '2025-12-04', weightKg: 7 } }, now), 3.5);
  const entries = [monitor, sample(1, 39, 'Catheter urine'), sample(0, 0, 'Not passed urine'), sample(0, 40, 'Blood loss'), { ...sample(0, 45), status: 'Entered in error' }, { ...sample(2, 45), patientId: 'U2' }];
  const rows = urineHours(record, entries, ago(4), now);
  assert.deepEqual(rows.map(row => row.volume), [undefined, 39, 0]);
  assert.deepEqual(rows.map(row => row.warning), ['Missing urine entry', '', 'Low urine output for two hours']);
  assert.deepEqual(doctorAlerts(record, entries, now).map(item => item.key), ['urine']);
  assert.deepEqual(doctorAlerts(record, [...entries, { kind: 'escalation', vitalsId: 'NUR-0' }], now), []);
  assert.deepEqual(doctorAlerts(record, [...entries, sample(1.2, 1)], now), [], 'exact threshold is not low');
  assert.deepEqual(doctorAlerts(record, [monitor, sample(0, 20)], now), [], 'missing is not zero');
  assert.deepEqual(doctorAlerts(record, [monitor, sample(1, 20), sample(0.1, 20)], ago(0.1)), [], 'unfinished hour is not scored');
  assert.equal(urinePlan({ patient, encounters: [] }, entries), null);
  assert.equal(urinePlan(record, [...entries, { ...monitor, enabled: false }]), null);
  assert.equal(suggestUrineMonitoring({ diagnoses: [{ code: 'O14.1' }] }), true);
  assert.equal(suggestUrineMonitoring({ diagnoses: [{ code: 'O14.1', status: 'Resolved' }] }), false);
});

test('hourly urine monitoring is audited and shared between doctor targets and the nursing plan', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), pharmacist = await app.as('demo-apteek');
    const id = 'DEMO-2048', route = '/nursing/patients/' + id + '/urine-monitoring';
    const toggle = (request, enabled) => request(route, 'POST', { enabled, encounterId: 'current' });
    const targets = (request, hourlyUrine) => request('/patients/' + id + '/details/observationTargets', 'PUT', { value: null, hourlyUrine, encounterId: 'current' });
    assert.equal((await targets(nurse, true)).status, 403);
    assert.equal((await toggle(pharmacist, true)).status, 403);
    assert.equal((await targets(doctor, 'yes')).status, 400);
    const response = await targets(doctor, true);
    assert.equal(response.status, 200, response.data.error);
    const chart = response.data.records.find(row => row.patient.id === id);
    assert.equal(urinePlan(chart, response.data.nursing.entries).enabled, true);
    assert.equal((await toggle(nurse, true)).status, 409);
    assert.equal((await toggle(nurse, false)).status, 200);
    assert.equal((await toggle(nurse, true)).status, 200);
    assert.equal((await targets(doctor, false)).status, 200);
    const log = await doctor('/admin/audit?patient=' + id);
    assert.equal(log.data.entries.filter(item => item.action === 'nursing.urineMonitoring').length, 4);
  } finally { await app.close(); }
});
