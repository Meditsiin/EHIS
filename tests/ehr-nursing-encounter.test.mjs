import test from 'node:test';
import assert from 'node:assert/strict';
import { startEhr } from '../scripts/clinical-review/harness.mjs';
import { nursingEncounterRecord, installNursing, renderNursingCare, renderFlowsheet, nursingTaskSection } from '../ehr/nursing-view.js';
import { assessmentItems, seedNursingEntries, seedNursingConfig, fluidBalance } from '../ehr/nursing.js';
import { patientRecords, demoNow } from '../ehr/model.js';

const patientId = 'DEMO-2048';

test('nursing chart copies isolate visit observations, medicines and dialysis without changing safety source records', () => {
  const rows = [{ id: 'legacy' }, { id: 'ward', encounterId: 'current' }, { id: 'clinic', encounterId: 'ONC' }, { id: 'unlinked', encounterId: null }];
  const source = { patient: { id: patientId }, vitals: rows, observations: rows, notes: rows, medications: rows, specialties: rows, events: rows };
  const scoped = nursingEncounterRecord(source, 'ONC');
  for (const key of ['vitals', 'observations', 'notes', 'medications', 'specialties', 'events']) {
    assert.deepEqual(scoped[key], [rows[2]], key);
    assert.equal(source[key].length, 4, 'The patient-wide source remains intact');
  }
  assert.deepEqual(nursingEncounterRecord(source, 'current').vitals, rows.slice(0, 2));
  assert.equal(nursingEncounterRecord(source).vitals, rows);
  const dialysis = { kind: 'dialysisSession', encounterId: 'current', values: { start: '2026-12-04T06:00:00Z', minutes: 60, ufMl: 1700 } };
  const record = { patient: source.patient, medications: [], specialties: [dialysis] };
  const from = '2026-12-04T00:00:00Z', to = '2026-12-05T00:00:00Z';
  assert.equal(fluidBalance(record, [], from, to).output, 1700);
  assert.equal(fluidBalance(nursingEncounterRecord(record, 'ONC'), [], from, to).output, 0, 'Another visit does not inherit ward dialysis output');
});

test('new clinic nursing care and flowsheet remain empty while the ward record stays available', () => {
  const record = structuredClone(patientRecords.find(item => item.patient.id === patientId));
  record.encounters.push({ id: 'ONC', type: 'Outpatient', status: 'Active', start: demoNow, reason: 'Oncology treatment', label: 'Oncology visit' });
  const state = { module: 'care', careView: 'nursing-care', patientId, encounterId: 'ONC', currentUser: { role: 'doctor' }, tasks: [], nursing: { entries: seedNursingEntries, config: seedNursingConfig } };
  const surface = { addEventListener() {} };
  const previousDocument = globalThis.document;
  const previousAddEventListener = globalThis.addEventListener;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  globalThis.addEventListener = () => {};
  try {
    installNursing({ state, root: surface, dialog: surface, record: () => record, records: () => [record], stamp: String, date: String, time: String, patientIdentity: () => '' });
    const care = renderNursingCare();
    assert.ok(care.includes('Oncology treatment'));
    assert.ok(care.includes('No nursing assessment recorded.'));
    assert.ok(care.includes('No nursing diagnoses on the care plan.'));
    assert.ok(!care.includes('NRS 4, paracetamol given'));
    assert.ok(nursingTaskSection(record).includes('NUR-SEED-2'), 'Ward Tasks remain independent of the selected chart encounter');
    state.careView = 'flowsheet';
    assert.ok(renderFlowsheet().includes('No readings in this period.'));
    state.orders = [{ id: 'L1', encounterId: 'current', patientId, scheduledAt: '2026-12-04T11:30:00+02:00', status: 'ordered', testIds: ['sodium'], tests: ['Sodium'] }];
    state.nursingUi.ahead = true;
    assert.ok(renderFlowsheet().includes('No readings in this period.'), 'The plan does not pull upcoming collections from a different visit');
    state.staffUpdates = [{ id: 'order:' + patientId + ':L1', patientId, role: 'laboratory', status: 'Collected', collectedAt: demoNow }];
    assert.ok(renderFlowsheet().includes('No readings in this period.'), 'Pending samples stay in their visit');
    state.encounterId = 'current';
    assert.ok(!renderFlowsheet().includes('No readings in this period.'));
    assert.ok(renderFlowsheet().includes('Result pending'));
    assert.equal(state.nursingUi.ahead, false);
    state.nursingUi.offset = -1;
    assert.ok(!renderFlowsheet().includes('data-nu-plan-ahead'));
    state.encounterId = 'all';
    state.careView = 'nursing-care';
    const all = renderNursingCare();
    assert.ok(all.includes('NRS 4, paracetamol given'));
    assert.ok(all.includes('Select an encounter before recording nursing care.'));
    assert.ok(!all.includes('data-nu-assess'));
    assert.ok(!all.includes('data-nu-problem'));
  } finally {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousAddEventListener === undefined) delete globalThis.addEventListener; else globalThis.addEventListener = previousAddEventListener;
  }
});

test('nursing writes use the chosen visit, preserve task defaults and retain parent encounter links', async () => {
  const ehr = await startEhr();
  try {
    const doctor = ehr.client();
    let response = await doctor(`/patients/${patientId}/encounters`, 'POST', { type: 'Outpatient', clinic: 'Cardiology', room: 'Echocardiography room', reason: 'Treatment review', responsibleUserId: 'demo-andres' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const encounter = response.data.records.find(item => item.patient.id === patientId).encounters.find(item => item.type === 'Outpatient' && item.status === 'Active');
    const path = `/nursing/patients/${patientId}`, latest = data => data.nursing.entries.at(-1);
    const fluid = { direction: 'in', route: 'Oral', volume: 125, time: demoNow, note: 'Clinic intake' };
    response = await doctor(`${path}/fluids`, 'POST', { ...fluid, encounterId: encounter.id });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(latest(response.data).encounterId, encounter.id);
    response = await doctor(`${path}/fluids`, 'POST', fluid);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(latest(response.data).encounterId, 'current', 'Tasks retain the omitted encounter default');
    for (const encounterId of ['foreign-visit', 'previous', null, 'all']) {
      assert.equal((await doctor(`${path}/fluids`, 'POST', { ...fluid, encounterId })).status, 400, String(encounterId));
    }
    response = await doctor(`${path}/assessment`, 'POST', { encounterId: encounter.id, answers: Object.fromEntries(assessmentItems.map(item => [item.id, item.options[0][0]])), note: 'Clinic assessment' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(latest(response.data).encounterId, encounter.id);
    const plan = { encounterId: encounter.id, diagnosisId: 'ND-PAI', goal: 'Clinic comfort', interventions: [{ id: 'pain-check', everyHours: 4 }], outcomes: ['pain-controlled'] };
    response = await doctor(`${path}/problems`, 'POST', plan);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const problem = latest(response.data);
    assert.equal(problem.encounterId, encounter.id, 'A ward diagnosis does not prevent the same diagnosis in a separate visit');
    assert.equal((await doctor(`${path}/problems`, 'POST', plan)).status, 409, 'Duplicate diagnoses in the same visit still fail');
    response = await doctor(`${path}/interventions`, 'POST', { problemId: problem.id, interventionId: 'pain-check', time: problem.startedAt, note: 'Clinic pain check' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(latest(response.data).encounterId, encounter.id, 'The parent care plan determines the intervention encounter');
  } finally { await ehr.close(); }
});

test('observation rounds are independent for concurrent oncology and inpatient encounters', async () => {
  const ehr = await startEhr();
  try {
    const doctor = ehr.client(), recordOf = data => data.records.find(item => item.patient.id === patientId);
    const visit = { type: 'Outpatient', clinic: 'Oncology', room: 'Oncology consultation', reason: 'Oncology review', responsibleUserId: 'demo-andres' };
    let response = await doctor(`/patients/${patientId}/encounters`, 'POST', visit);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const oncology = recordOf(response.data).encounters.find(item => item.type === 'Outpatient' && item.status === 'Active');
    const routine = recordOf(response.data).patient.observationTimes;
    const round = new Date(Date.parse(demoNow) + 15 * 60000).toISOString();
    const laterRound = new Date(Date.parse(round) + 15 * 60000).toISOString();
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit' });
    response = await doctor(`/patients/${patientId}/details/observationTimes`, 'PUT', { value: [...routine, ...[round, laterRound].map(at => ({ time: clock.format(new Date(at)) }))] });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const observations = { patientId, round, time: demoNow, values: { heartRate: 81 } };
    response = await doctor('/vitals', 'POST', { ...observations, encounterId: 'current' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const wardSet = recordOf(response.data).vitals.at(-1);
    assert.equal(wardSet.encounterId, 'current');
    response = await doctor('/vitals', 'POST', { ...observations, encounterId: oncology.id });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const oncologySet = recordOf(response.data).vitals.at(-1);
    assert.equal(oncologySet.encounterId, oncology.id);
    assert.equal(oncologySet.round, wardSet.round, 'Both encounters can record their own observations for the same planned time');
    for (const encounterId of ['current', oncology.id]) {
      const duplicate = await doctor('/vitals', 'POST', { ...observations, encounterId });
      assert.equal(duplicate.status, 400, JSON.stringify(duplicate.data));
      assert.match(duplicate.data.error, /already recorded/);
    }
    response = await doctor('/vitals', 'POST', { ...observations, round: null });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(recordOf(response.data).vitals.at(-1).encounterId, 'current', 'Omitted encounter preserves the ward task default');
    response = await doctor('/vitals', 'POST', { ...observations, round: laterRound, encounterId: oncology.id });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await doctor('/vitals', 'POST', { ...observations, round: laterRound });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(recordOf(response.data).vitals.at(-1).encounterId, 'current', 'A task without an explicit encounter does not mistake a clinic observation for the ward round');

    response = await doctor(`/nursing/patients/${patientId}/escalation`, 'POST', { vitalsId: oncologySet.id, called: 'Oncology doctor', calledAt: demoNow, response: 'Reviewed', frequency: '' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.nursing.entries.at(-1).encounterId, oncology.id, 'Escalation belongs to its observation set even while an inpatient stay is first');
    response = await doctor(`/nursing/patients/${patientId}/dismissal`, 'POST', { vitalsId: oncologySet.id, alert: 'news2', reason: 'Reviewed with the oncology team' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.nursing.entries.at(-1).encounterId, oncology.id, 'Dismissal retains the observation encounter');

    response = await doctor('/patients/DEMO-2051/encounters', 'POST', visit);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const otherVisit = response.data.records.find(item => item.patient.id === 'DEMO-2051').encounters.find(item => item.type === 'Outpatient' && item.status === 'Active');
    const beforeInvalid = recordOf(response.data).vitals.length;
    for (const encounterId of ['', null, 'all', 'missing-visit', 'previous', otherVisit.id]) {
      const invalid = await doctor('/vitals', 'POST', { ...observations, round: null, encounterId });
      assert.equal(invalid.status, 400, `${String(encounterId)}: ${JSON.stringify(invalid.data)}`);
    }
    const history = (await doctor(`/patients/${patientId}/history`)).data.history;
    const opened = history.find(item => item.entityId === oncology.id && item.action === 'encounter.started');
    response = await doctor(`/revisions/${opened.id}/revert`, 'POST', {});
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(recordOf(response.data).encounters.find(item => item.id === oncology.id).status, 'Cancelled');
    const cancelled = await doctor('/vitals', 'POST', { ...observations, round: null, encounterId: oncology.id });
    assert.equal(cancelled.status, 400, JSON.stringify(cancelled.data));
    assert.equal(recordOf((await doctor('/workspace')).data).vitals.length, beforeInvalid, 'Rejected targets create no observations');
  } finally { await ehr.close(); }
});
