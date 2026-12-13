// Fixes from the nursing workflow simulation: oxygen device and flow, overdue observations, partial assessment, 4AT,
// fluid output findings, medical response to an escalation, diet instruction, discharge summary and physiotherapy care plan.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords, draftVitals, vitalSummary, oxygenText, overdueObservations } from '../ehr/model.js';
import { checkFluid, fluidBalance, rowPoints, handoverSections, nursingDischargeSections, checkDiet, checkMedicalResponse, canPlanCare } from '../ehr/nursing.js';
import { findScore, calculateScore, partialScore } from '../ehr/scores.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051';
const local = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();

test('oxygen device and flow are recorded with the observations and shown as O₂ text', () => {
  const record = patientRecords[0], input = values => ({ round: null, time: local('10:20'), values });
  assert.deepEqual(draftVitals(record, input({ spo2: 94, oxygenDevice: 'NC', oxygenFlow: 2 })).values, { spo2: 94, oxygen: true, oxygenDevice: 'NC', oxygenFlow: 2 }, 'the device answers the NEWS2 oxygen question');
  assert.deepEqual(draftVitals(record, input({ oxygenDevice: 'none' })).values, { oxygen: false, oxygenDevice: 'none' }, 'oxygen stopped is a set of its own');
  assert.throws(() => draftVitals(record, input({ oxygen: false, oxygenDevice: 'NC' })), /disagree/);
  assert.throws(() => draftVitals(record, input({ spo2: 94, oxygenFlow: 2 })), /device for the flow/);
  assert.throws(() => draftVitals(record, input({ oxygenDevice: 'NC', oxygenFlow: 80 })), /0\.5 to 60/);
  assert.throws(() => draftVitals(record, input({ oxygenDevice: 'tent' })), /device from the list/);
  assert.equal(oxygenText({ oxygen: true, oxygenDevice: 'NC', oxygenFlow: 2 }), 'O₂ 2 L/min NC');
  assert.equal(oxygenText({ oxygen: false, oxygenDevice: 'none' }), 'O₂ stopped');
  assert.equal(oxygenText({ oxygen: false }), '');
  assert.equal(vitalSummary({ spo2: 94, oxygen: true, oxygenDevice: 'NC', oxygenFlow: 2 }), 'SpO₂ 94% · O₂ 2 L/min NC');
  const vitals = [{ id: 'o1', time: local('09:00'), values: { spo2: 93, oxygen: true, oxygenDevice: 'NC', oxygenFlow: 2 }, status: 'Recorded' }, { id: 'o2', time: local('10:00'), values: { oxygen: false, oxygenDevice: 'none' }, status: 'Recorded' }, { id: 'o3', time: local('10:10'), values: { spo2: 97, oxygen: false }, status: 'Recorded' }];
  assert.deepEqual(rowPoints('oxygen', { record: { ...record, vitals } }, local('08:00'), local('11:00')).map(point => [point.value, point.text]), [[2, 'O₂ 2 L/min NC'], [0, 'O₂ stopped']]);
});

test('a missed observation round with nothing recorded since is overdue', () => {
  const record = patientRecords[0];
  assert.deepEqual(overdueObservations(record, local('10:45')), { since: local('10:00'), count: 1 });
  assert.equal(overdueObservations(record, local('10:20')), null, 'not before 30 minutes past the round');
  assert.deepEqual(overdueObservations(record, local('14:45')), { since: local('10:00'), count: 2 });
  const recorded = { ...record, vitals: [...record.vitals, { id: 'x', time: local('09:30'), values: { heartRate: 80 }, status: 'Recorded' }] };
  assert.equal(overdueObservations(recorded, local('10:45')), null, 'observations from an hour before the round count');
});

test('4AT scores delirium; fluid output keeps bladder scans and “not passed urine” out of the total', () => {
  const fourat = findScore({}, 'fourat');
  assert.deepEqual([calculateScore(fourat, { alertness: 0, amt4: 0, attention: 0, acute: 0 }).band, calculateScore(fourat, { alertness: 0, amt4: 1, attention: 1, acute: 0 }).band, calculateScore(fourat, { alertness: 1, amt4: 2, attention: 2, acute: 1 }).total], ['Delirium or severe cognitive impairment unlikely', 'Possible cognitive impairment', 12]);
  assert.equal(checkFluid({ direction: 'out', route: 'Not passed urine', volume: 0, time: local('10:00') }, local('10:30')).volume, 0);
  assert.throws(() => checkFluid({ direction: 'out', route: 'Not passed urine', volume: 50, time: local('10:00') }, local('10:30')), /without a volume/);
  assert.throws(() => checkFluid({ direction: 'out', route: 'Urine', volume: 0, time: local('10:00') }, local('10:30')), /1 to 5000/);
  const record = { ...patientRecords[0], medications: [], specialties: [] };
  const entries = [['Catheter urine', 300], ['Bladder scan (residual)', 450], ['Not passed urine', 0]].map(([route, volume], index) => ({ id: `F${index}`, kind: 'fluid', patientId: maya, direction: 'out', route, volume, time: local('09:00'), status: 'Recorded' }));
  assert.deepEqual(fluidBalance(record, entries, local('08:00'), local('10:00')), { intake: 0, output: 300, net: -300, byRoute: { 'Catheter urine': 300 } });
});

test('diet instruction reaches the handover; the discharge summary carries notes and transfer items', () => {
  assert.throws(() => checkDiet({ diet: 'Chocolate', from: local('10:00') }, local('10:30')), /diet from the list/);
  assert.throws(() => checkDiet({ diet: 'Nil by mouth', from: '2026-12-20T00:00:00Z' }, local('10:30')), /within 7 days/);
  const diet = { id: 'D1', kind: 'diet', patientId: maya, ...checkDiet({ diet: 'Nil by mouth', from: local('22:00'), note: 'Theatre tomorrow' }, local('10:30')), recordedAt: local('10:30'), status: 'Recorded' };
  const record = patientRecords[0];
  const plan = handoverSections(record, { entries: [diet], since: local('07:00') }).find(section => section.id === 'plan');
  assert.deepEqual(plan.lines[0].params, { diet: 'Nil by mouth', time: local('22:00'), note: ' · Theatre tomorrow' });
  const notes = Array.from({ length: 4 }, (_, index) => ({ id: `N${index}`, kind: 'nursing', time: local(`0${index + 5}:00`), body: `Night note ${index + 1}`, status: 'Signed' }));
  const sections = nursingDischargeSections({ ...record, notes }, { entries: [diet, { id: 'A1', kind: 'assessment', patientId: maya, answers: { mobility: 'aid' }, time: local('09:00'), status: 'Recorded' }] });
  assert.deepEqual(sections.find(section => section.id === 'notes').lines.map(line => line.params.text ?? line.params.count), ['Night note 2', 'Night note 3', 'Night note 4', 4]);
  assert.deepEqual(sections.find(section => section.id === 'transfer').lines.slice(0, 4).map(line => line.params.answer), ['Walks with an aid', 'Not assessed', 'Not assessed', 'Nil by mouth · Theatre tomorrow']);
  // SIM11 WE1: the summary lists the assessment date and only the answered questions, not "Not assessed" filler.
  assert.deepEqual(sections.find(section => section.id === 'assessment').lines.map(line => line.params.answer ?? line.params.time), [local('09:00'), 'Walks with an aid'], 'a partial assessment lists only what was assessed');
  assert.throws(() => checkMedicalResponse({ time: local('10:00'), reviewer: 'X', plan: 'Y' }, { kind: 'escalation', calledAt: local('10:10'), status: 'Recorded' }, local('10:30')), /before the escalation/);
  assert.deepEqual([canPlanCare({ role: 'physiotherapist' }, 'ND-MOB'), canPlanCare({ role: 'physiotherapist' }, 'ND-PAI'), canPlanCare({ role: 'nurse' }, 'ND-PAI')], [true, false, true]);
});

test('API: oxygen, partial assessment, diet, medical response to an escalation and the physiotherapy mobility plan', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), physio = await app.as('demo-katrin');
    let response = await nurse('/vitals', 'POST', { patientId: leo, round: null, time: local('10:15'), values: { spo2: 94, oxygenDevice: 'NC', oxygenFlow: 2 } });
    assert.equal(response.status, 200);
    assert.deepEqual(response.data.records.find(item => item.patient.id === leo).vitals.at(-1).values, { spo2: 94, oxygen: true, oxygenDevice: 'NC', oxygenFlow: 2 });
    assert.equal((await nurse('/vitals', 'POST', { patientId: leo, round: null, time: local('10:15'), values: { oxygen: false, oxygenDevice: 'NC' } })).status, 400);
    assert.equal((await nurse(`/nursing/patients/${leo}/assessment`, 'POST', { answers: { mobility: 'aid' }, note: '' })).status, 200, 'a partial assessment is saved');
    response = await nurse(`/nursing/patients/${leo}/diet`, 'POST', { diet: 'Nil by mouth', from: local('22:00'), note: 'Theatre tomorrow' });
    assert.equal(response.status, 200);
    assert.equal(response.data.nursing.entries.at(-1).diet, 'Nil by mouth');
    assert.equal((await nurse(`/nursing/patients/${leo}/diet`, 'POST', { diet: 'Cake', from: local('22:00') })).status, 400);
    // A NEWS2 alert is escalated, then the doctor's review and plan are recorded on the escalation.
    response = await nurse('/vitals', 'POST', { patientId: leo, round: null, time: local('10:20'), values: { heartRate: 124, systolic: 88, diastolic: 52, respiratoryRate: 26, spo2: 90, temperature: 38.9, oxygen: true, consciousness: 'C' } });
    const set = response.data.records.find(item => item.patient.id === leo).vitals.at(-1);
    response = await nurse(`/nursing/patients/${leo}/escalation`, 'POST', { vitalsId: set.id, called: 'Eleri Raud', calledAt: local('10:22'), frequency: 'Hourly' });
    const escalation = response.data.nursing.entries.at(-1);
    // SIM12 2N3: the doctor called by name gets a work item; the recorded response closes it.
    assert.equal(response.data.tasks.find(task => task.escalationId === escalation.id)?.assignedTo, 'demo-eleri');
    assert.equal((await nurse(`/nursing/entries/${escalation.id}/respond`, 'POST', { time: local('10:21'), reviewer: 'Eleri Raud', plan: 'Fluids' })).status, 400, 'not before the escalation');
    assert.equal((await nurse(`/nursing/entries/${escalation.id}/respond`, 'POST', { time: local('10:28'), reviewer: 'Eleri Raud', plan: '' })).status, 400, 'a plan is needed');
    response = await nurse(`/nursing/entries/${escalation.id}/respond`, 'POST', { time: local('10:28'), reviewer: 'Eleri Raud', plan: 'IV fluids, cultures, review in 1 h' });
    assert.equal(response.status, 200);
    assert.equal((await (await app.as('demo-eleri'))('/workspace')).data.tasks.find(task => task.escalationId === escalation.id)?.status, 'done');
    assert.deepEqual((({ reviewer, plan, by }) => ({ reviewer, plan, by }))(response.data.nursing.entries.find(item => item.id === escalation.id).responses[0]), { reviewer: 'Eleri Raud', plan: 'IV fluids, cultures, review in 1 h', by: 'Jaana Ilves' });
    assert.equal((await nurse('/nursing/entries/NUR-SEED-6/respond', 'POST', { time: local('10:28'), reviewer: 'X', plan: 'Y' })).status, 404, 'only escalations get a medical response');
    // Physiotherapists add and record the mobility plan only.
    const plan = { diagnosisId: 'ND-MOB', goal: 'Walks to the toilet with a frame', interventions: [{ id: 'mobilise', everyHours: 8 }], outcomes: ['mobility-kept'] };
    assert.equal((await physio(`/nursing/patients/${maya}/problems`, 'POST', { ...plan, diagnosisId: 'ND-FAL' })).status, 403);
    response = await physio(`/nursing/patients/${maya}/problems`, 'POST', plan);
    assert.equal(response.status, 200);
    const problem = response.data.nursing.entries.at(-1);
    assert.equal((await physio(`/nursing/patients/${maya}/interventions`, 'POST', { problemId: problem.id, interventionId: 'mobilise', time: local('10:25'), note: 'Walked 20 m with a frame' })).status, 200);
    assert.equal((await physio(`/nursing/patients/${maya}/interventions`, 'POST', { problemId: 'NUR-SEED-2', interventionId: 'pain-check', time: local('10:25') })).status, 403);
    assert.equal((await physio(`/nursing/patients/${maya}/fluids`, 'POST', { direction: 'in', route: 'Oral', volume: 200, time: local('10:25') })).status, 403);
    // SIM12 4N5/3P5: a running plan is changed (intervention added, one stopped); the change is kept and new slots start from it.
    const current = (await physio('/workspace')).data.nursing.entries.find(item => item.id === problem.id);
    const changes = { goal: plan.goal, interventions: [{ id: 'physio-exercise', everyHours: 24 }], outcomes: ['mobility-kept'], expectedVersion: current.version };
    assert.equal((await physio('/nursing/entries/NUR-SEED-2/plan', 'POST', { ...changes, interventions: [{ id: 'pain-check', everyHours: 4 }], outcomes: ['pain-controlled'], expectedVersion: 1 })).status, 403, 'Not the mobility plan');
    const changed = (await physio(`/nursing/entries/${problem.id}/plan`, 'POST', changes)).data.nursing.entries.find(item => item.id === problem.id);
    assert.deepEqual([changed.interventions.map(item => item.id), changed.planChanges.length, Boolean(changed.interventions[0].from)], [['physio-exercise'], 1, true]);
    assert.equal((await physio(`/nursing/entries/${problem.id}/plan`, 'POST', changes)).status, 409, 'Version checked');
  } finally { await app.close(); }
});

test('SIM12 1N7: a points scale shows its running total before every item is answered', () => {
  const braden = findScore({}, 'braden');
  assert.deepEqual(partialScore(braden, { sensory: 1, moisture: 2 }), { sum: 5, answered: 2, count: braden.items.length });
});
