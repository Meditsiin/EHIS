// Nursing assessments: GCS and pupils with the observations, the swallow screen, wound measurements and who may chart them. All data is fictional.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords, draftVitals, hasVitalSigns, setDemoNow } from '../ehr/model.js';
import { rowPoints } from '../ehr/nursing.js';
import { findScore, calculateScore, scoreAdvice } from '../ehr/scores.js';

const maya = 'DEMO-2048';
const local = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();
const neuro = { gcsEye: 3, gcsVerbal: 4, gcsMotor: 6, pupilRight: 3, pupilLeft: 4, pupilReactionRight: 'brisk', pupilReactionLeft: 'sluggish' };

test('neuro observations warn on a low GCS or unequal pupils; GUSS stops at the first failed subtest', () => {
  setDemoNow(local('10:30'));
  const record = patientRecords.find(item => item.patient.id === maya);
  assert.deepEqual(draftVitals(record, { time: local('10:00'), values: { heartRate: 80, ...neuro } }).values, { heartRate: 80, ...neuro });
  assert.throws(() => draftVitals(record, { time: local('10:00'), values: { gcsEye: 4, gcsVerbal: 5 } }), /all three GCS/);
  assert.throws(() => draftVitals(record, { time: local('10:00'), values: { pupilRight: 9 } }), /Pupil size/);
  assert.ok(!hasVitalSigns({ gcsEye: 4, gcsVerbal: 5, gcsMotor: 6 }), 'a neuro check alone is not the latest set of vital signs');
  const charted = { record: { patient: { id: maya }, vitals: [{ id: 'V1', time: local('09:05'), values: neuro }, { id: 'V2', time: local('10:00'), values: { heartRate: 80 } }], observations: [] }, entries: [] };
  assert.deepEqual(rowPoints('gcs', charted, local('08:00'), local('11:00')).map(point => [point.text, point.warning]), [['13 (E3V4M6)', 'GCS below 15']]);
  assert.deepEqual(rowPoints('pupils', charted, local('08:00'), local('11:00')).map(point => point.warning), ['Unequal or sluggish']);
  const guss = findScore({}, 'guss');
  const failedWater = calculateScore(guss, { indirect: 5, semisolid: 5, liquid: 0, solid: 5 });
  assert.deepEqual([failedWater.total, failedWater.band], [10, 'Moderate dysphagia, aspiration risk']);
  assert.match(scoreAdvice('guss', failedWater.band), /^Nil by mouth/);
  assert.equal(calculateScore(guss, { indirect: 3, semisolid: 5, liquid: 5, solid: 5 }).total, 3);
});

test('API: nurses chart neuro checks and wounds; other roles are refused where the rule says so', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), pharmacist = await app.as('demo-apteek'), assistant = await app.as('demo-hooldaja');
    const social = await app.as('demo-social'), physio = await app.as('demo-katrin');
    let response = await nurse('/vitals', 'POST', { patientId: maya, time: local('10:20'), values: neuro });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.records.find(record => record.patient.id === maya).vitals.at(-1).values, neuro);
    assert.equal((await nurse('/vitals', 'POST', { patientId: maya, time: local('10:21'), values: { gcsEye: 4 } })).status, 400);
    assert.equal((await pharmacist('/vitals', 'POST', { patientId: maya, time: local('10:22'), values: neuro })).status, 403);

    // The social worker places no body diagram markers and assesses no wounds; the care assistant does not assess wounds.
    assert.equal((await social(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    const mark = { patientId: maya, encounterId: 'current', view: 'Back', x: 100, y: 200, kind: 'Pressure ulcer', comment: 'Sacrum' };
    assert.equal((await social('/body-marks', 'POST', mark)).status, 403);
    response = await nurse('/body-marks', 'POST', mark);
    assert.equal(response.status, 200, response.data.error);
    const id = response.data.records.find(record => record.patient.id === maya).bodyMarks.at(-1).id, route = `/body-marks/${id}/measurement`;
    const measurement = { expectedVersion: 1, lengthCm: 3, widthCm: 3, depthCm: 0, time: local('10:00'), note: '', category: 'Category 2', woundBed: 'Slough', exudate: 'Low exudate' };
    assert.equal((await nurse(route, 'POST', { ...measurement, woundBed: 'Purple' })).status, 400);
    assert.equal((await assistant(route, 'POST', measurement)).status, 403);
    response = await nurse(route, 'POST', measurement);
    assert.equal(response.status, 200, response.data.error);
    const saved = response.data.records.find(record => record.patient.id === maya).bodyMarks.find(item => item.id === id).measurements.at(-1);
    assert.deepEqual([saved.woundBed, saved.exudate], ['Slough', 'Low exudate']);
    assert.equal((await social(`/body-marks/${id}/remove`, 'POST', { reason: 'Not mine' })).status, 403);

    // The social worker adds no mobility plan; the physiotherapist does.
    const plan = { encounterId: 'current', diagnosisId: 'ND-MOB', goal: 'Walks to the toilet', interventions: [{ id: 'mobilise', everyHours: 8 }], outcomes: ['mobility-kept'] };
    assert.equal((await social(`/nursing/patients/${maya}/problems`, 'POST', plan)).status, 403);
    assert.equal((await physio(`/nursing/patients/${maya}/problems`, 'POST', plan)).status, 200);

  } finally { await app.close(); }
});
