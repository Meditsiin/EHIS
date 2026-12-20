import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { diagnosisById, handoverSections, interventionSlots } from '../ehr/nursing.js';
import { patientRecords } from '../ehr/model.js';
import { matchingChoices } from '../ehr/search-select.js';

const dueAt = '2026-12-04T15:45:00.000Z';
const interventionId = 'safety-reassessment';
const patientId = 'DEMO-2048';
const route = `/nursing/patients/${patientId}`;

test('English and Estonian search terms find the same nursing diagnosis', () => {
  const { id, label, search } = diagnosisById('ND-SUI');
  const choices = [{ value: id, label, aliases: search }];
  for (const phrase of ['ND-SUI', 'self harm', 'enesetapu risk', 'enesevigastuse risk']) {
    assert.equal(matchingChoices(choices, phrase)[0]?.value, id);
  }
});

test('one-time nursing reassessment generates one slot and accepts only one completion', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), student = await app.as('demo-kai');
    const plan = { diagnosisId: 'ND-SUI', outcomes: ['kept-safe'], interventions: [{ id: interventionId, dueAt }] };
    assert.equal((await student(`${route}/problems`, 'POST', plan)).status, 403);
    for (const intervention of [{ id: interventionId, everyHours: 0.5 }, { id: interventionId, dueAt: '' }, { id: interventionId, dueAt, everyHours: 0.5 }]) {
      assert.equal((await nurse(`${route}/problems`, 'POST', { ...plan, interventions: [intervention] })).status, 400);
    }
    assert.equal((await nurse(`${route}/problems`, 'POST', plan)).status, 200);
    const entries = async () => (await nurse('/workspace')).data.nursing.entries;
    const problem = (await entries()).find(item => item.patientId === patientId && item.diagnosisId === 'ND-SUI');
    const slots = (rows, from = '2026-12-04T00:00:00Z', includeOverdue = false) => interventionSlots(problem, rows, from, '2026-12-06T00:00:00Z', [], { includeOverdue });
    assert.deepEqual(slots([]), [{ problemId: problem.id, interventionId, at: dueAt, done: false }]);
    assert.equal(slots([], '2026-12-05T00:00:00Z').length, 0);
    assert.equal(slots([], '2026-12-05T00:00:00Z', true).length, 1);
    const record = patientRecords.find(item => item.patient.id === patientId);
    const handover = (rows, now) => handoverSections(record, { entries: rows, since: '2026-12-04T05:00:00Z', now })
      .find(section => section.id === 'plan').lines.filter(line => line.params?.time === dueAt);
    assert.equal(handover(await entries(), '2026-12-04T14:30:00Z').length, 1);
    assert.equal(handover(await entries(), '2026-12-04T16:30:00Z').length, 1);
    const performed = { problemId: problem.id, interventionId, time: '2026-12-04T08:30:00Z', note: 'Fictional reassessment recorded.' };
    const results = await Promise.all([nurse(`${route}/interventions`, 'POST', performed), nurse(`${route}/interventions`, 'POST', performed)]);
    assert.deepEqual(results.map(item => item.status).sort(), [200, 409]);
    assert.equal(slots(await entries())[0].done, true);
    assert.equal(slots(await entries(), '2026-12-05T00:00:00Z', true).length, 0);
    assert.equal(handover(await entries(), '2026-12-04T16:30:00Z').length, 0);
  } finally { await app.close(); }
});
