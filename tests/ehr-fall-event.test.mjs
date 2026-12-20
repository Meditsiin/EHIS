// A nurse records a fall once, with GCS and pupils saved as an observation set. All data is fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { currentAnticoagulants } from '../ehr/medication-chart.js';

const maya = 'DEMO-2048';
const local = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();

test('a nurse records a fall with GCS as an observation set; invalid values and other roles are refused', async () => {
  const record = { medications: [{ drugId: 'apixaban', status: 'Active' }, { drugId: 'aspirin', status: 'Active' }, { drugId: 'enoxaparin', status: 'Stopped' }] };
  assert.deepEqual(currentAnticoagulants(record).map(item => item.drugId), ['apixaban'], 'An antiplatelet or a stopped anticoagulant is not prefilled');
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), assistant = await app.as('demo-hooldaja');
    const route = `/nursing/patients/${maya}/fall`, neuro = { gcsEye: 4, gcsVerbal: 4, gcsMotor: 6, pupilRight: 3, pupilLeft: 3, pupilReactionRight: 'brisk', pupilReactionLeft: 'brisk' };
    const body = { encounterId: 'current', time: local('10:10'), found: 'Found on the floor', headStrike: 'Yes', anticoagulant: true, injuries: 'Bruise on the left temple', values: neuro };
    for (const change of [{ time: local('23:50') }, { values: { ...neuro, gcsEye: 5 } }, { values: { gcsEye: 4 } }, { headStrike: 'Maybe' }]) {
      assert.equal((await nurse(route, 'POST', { ...body, ...change })).status, 400, JSON.stringify(change));
    }
    assert.equal((await assistant(route, 'POST', body)).status, 403, 'A care assistant records observations, not the fall event');
    let response = await nurse(route, 'POST', body);
    assert.equal(response.status, 200, JSON.stringify(response.data).slice(0, 300));
    const entry = response.data.nursing.entries.findLast(item => item.kind === 'fall');
    const set = response.data.records.find(item => item.patient.id === maya).vitals.find(item => item.id === entry.vitalsId);
    assert.deepEqual([entry.headStrike, entry.anticoagulant, entry.by], ['Yes', true, 'Jaana Ilves']);
    assert.deepEqual([set.values, set.source, set.time], [neuro, 'Fall', entry.time], 'GCS and pupils are an observation set at the time of the fall');
    response = await nurse(route, 'POST', { ...body, time: local('10:12'), values: undefined, headStrike: 'No' });
    assert.equal(response.data.nursing.entries.findLast(item => item.kind === 'fall').vitalsId, undefined, 'Without GCS no observation set is saved');
  } finally { await app.close(); }
});
