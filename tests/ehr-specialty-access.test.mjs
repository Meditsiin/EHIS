import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { scopePatientValues } from '../ehr/data-access.js';
import { builtInRoles, resolveAccess } from '../ehr/permissions.js';

const assistant = resolveAccess(['care-assistant'], builtInRoles);
const office = resolveAccess(['records-office'], builtInRoles);
const patientId = 'DEMO-2048', time = '2026-12-04T10:00:00+02:00';

test('specialty copies protect social and psychiatric narratives while preserving observer and court duties', () => {
  const values = { start: time, grounds: 'Court grounds', method: 'Physical holding', reason: 'Observe at bedside', participants: 'Private roster', nurseId: 'demo-hooldaja' };
  const entries = [{ time, examinerId: 'examiner', assessment: 'Private assessment', observation: 'Check complete' }];
  const payload = { kind: 'involuntary', values, entries, restraints: [{ start: time, method: values.method }] };
  const messages = [{ key: 'relativeNotice', to: 'Private recipient' }, { key: 'courtNotice', payload }];
  const specialties = ['childProtection', 'involuntary', 'restraint', 'observation'].map(kind => ({
    id: kind, kind, status: 'Active', values, entries, messages, taskIds: ['task'], restraintDebrief: { note: 'Private discussion' },
  }));
  const tasks = [{ label: 'Review safety plan', assignedTo: 'doctor', dueAt: time, body: 'Private legacy quote' },
    { specialtySafetyPlanId: 'plan', label: 'Changed', body: 'Private review' }, { id: 'task', specialtyObservationId: 'observation', body: values.reason }];
  const source = { specialties, tasks, history: tasks.map(after => ({ entityType: 'task', after })) };
  const bedside = scopePatientValues(source, assistant);
  assert.deepEqual(bedside.specialties.map(row => row.kind), ['involuntary', 'restraint', 'observation']);
  assert.deepEqual(bedside.tasks, [tasks[2]]);
  // The sitter knows the patient is detained and until when: no basis, grounds, assessments or notices.
  assert.deepEqual([bedside.specialties[0].values, bedside.specialties[0].permittedUntil, bedside.specialties[0].entries, bedside.specialties[0].messages], [{ start: time }, '2026-12-06T08:00:00.000Z', [], []]);
  assert.equal(bedside.specialties[1].entries[0].observation, 'Check complete');
  assert.doesNotMatch(JSON.stringify(bedside), /Private|Court grounds/);
  const court = scopePatientValues({ specialties: specialties.slice(1), tasks }, office);
  assert.equal(court.specialties[0].messages[0].payload.values.grounds, 'Court grounds');
  assert.equal(court.specialties[0].entries[0].examinerId, 'examiner');
  assert.deepEqual(court.specialties[1].values, { start: time, method: values.method });
  assert.doesNotMatch(JSON.stringify(court), /Private|Observe at bedside/);
  assert.deepEqual(scopePatientValues(source, resolveAccess(['nurse'], builtInRoles)), source);
});

test('API protects specialty records, linked events, reviews and history from a ward care assistant', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), social = await app.as('demo-social'), sitter = await app.as('demo-hooldaja');
    await social('/patients/' + patientId + '/access', 'POST', { reason: { kind: 'treatment' } });
    const create = async (user, kind, values) => {
      const result = await user('/specialties', 'POST', { patientId, encounterId: 'current', kind, values });
      assert.equal(result.status, 200, result.data.error);
      return result.data.records.find(row => row.patient.id === patientId).specialties.findLast(row => row.kind === kind);
    };
    const child = await create(social, 'childProtection', { children: 'Private children', carer: 'Private carer', notifiedAt: time, municipality: 'Demo', method: 'Phone', concern: 'Private concern' });
    const plan = await create(doctor, 'safetyPlan', { time, risks: ['Self-harm'], riskLevel: 'High', concerns: 'Private formulation', warningSigns: 'Private signs', coping: 'Private strategy', support: 'Private support', contact: 'Private phone', meansSafety: 'Secure sharps', responsibleId: 'demo-andres', reviewAt: '2026-12-05T09:00:00+02:00' });
    const review = await doctor('/specialties/' + plan.id + '/entry', 'POST', { expectedVersion: plan.version, entry: { time, assessment: 'Private review', nextReview: '2026-12-06T09:00:00+02:00' } });
    assert.equal(review.status, 200, review.data.error);
    assert.equal(review.data.tasks.filter(task => task.specialtySafetyPlanId === plan.id).length, 2);
    const workspace = await sitter('/workspace'), history = await sitter('/patients/' + patientId + '/history');
    assert.equal(workspace.status, 200);
    assert.equal(history.status, 200);
    const chart = workspace.data.records.find(row => row.patient.id === patientId);
    assert.ok(!chart.events.some(event => event.specialtyId === child.id));
    assert.deepEqual(chart.specialties.find(row => row.id === plan.id).values.risks, ['Self-harm']);
    assert.equal(chart.specialties.find(row => row.id === plan.id).values.meansSafety, 'Secure sharps');
    assert.doesNotMatch(JSON.stringify([workspace.data, history.data]), /Private (children|formulation|signs|strategy|support|phone|review)|Review safety plan/);
    assert.ok(!history.data.history.some(row => [child.id, plan.id].includes(row.entityId)));
  } finally { await app.close(); }
});
