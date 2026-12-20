import test from 'node:test';
import assert from 'node:assert/strict';
import { startEhr } from '../scripts/clinical-review/harness.mjs';
import { nursingEncounterRecord, installNursing, renderNursingCare, renderFlowsheet, nursingTaskSection, removeDialog, offerTubeRemoval } from '../ehr/nursing-view.js';
import { assessmentItems, seedNursingEntries, seedNursingConfig, fluidBalance } from '../ehr/nursing.js';
import { patientRecords, demoNow } from '../ehr/model.js';
import { inLanguage } from '../ehr/i18n.js';
import { installPatientCase } from '../ehr/patient-case-view.js';

const patientId = 'DEMO-2048';

test('active admission handover and nursing note carry ongoing ED treatment in English and Estonian', t => {
  const record = structuredClone(patientRecords.find(item => item.patient.id === patientId));
  const start = '2026-12-04T04:00:00+02:00';
  record.encounters = [{ id: 'ward', status: 'Active', type: 'Inpatient' }, { id: 'old', status: 'Discharged' }];
  record.emergency = [{ encounterId: 'ED', transfer: { admissionId: 'ward' } }];
  record.medications = [
    { id: 'timed', encounterId: 'ED', route: 'IV', infuseOverMinutes: 600, frequency: 'Once', name: 'Fictional timed IV', status: 'Active', start },
    { id: 'pump', encounterId: 'ED', route: 'IV', infusion: { unit: 'mL/h' }, frequency: 'Continuous', name: 'Fictional pump', status: 'Active', start },
  ];
  record.doseRecords = [{ medicationId: 'timed', action: 'given', time: start }];
  record.infusionEvents = [{ medicationId: 'pump', action: 'started', time: start, rate: 25 }];
  const check = { time: '2026-12-04T10:00:00+02:00', observation: 'Latest fictional check' };
  const observation = { id: 'ED-watch', patientId, kind: 'observation', status: 'Active', encounterId: 'ED',
    values: { start, observationLevel: 'Continuous 1:1', observationMinutes: 15, nurseId: 'observer' }, entries: [check] };
  record.specialties = [observation, { ...observation, id: 'other-watch', encounterId: 'unrelated', entries: [{ ...check, observation: 'Unrelated check' }] }];
  const state = { module: 'care', careView: 'nursing-care', role: 'clinician', patientId, encounterId: 'ward', currentUser: { role: 'nurse' },
    nursing: { entries: [], config: seedNursingConfig }, demoUsers: [{ id: 'observer', name: 'Fictional Observer' }] };
  const events = {}, editor = {};
  const root = { addEventListener(type, handler) { events[type] = handler; } };
  const dialog = { addEventListener() {}, querySelector: () => editor, querySelectorAll: () =>
    ['observations', 'infusions'].map(id => ({ dataset: { nuSection: id } })) };
  const previousDocument = globalThis.document, previousAddEventListener = globalThis.addEventListener;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  globalThis.addEventListener = () => {};
  try {
    const context = { state, root, dialog, record: () => record, records: () => [record], stamp: String, date: String,
      time: String, additiveText: item => item.name, patientIdentity: () => '', openDialog() {} };
    const interval = t.mock.method(globalThis, 'setInterval', () => {});
    try { installPatientCase(context); } finally { interval.mock.restore(); }
    installNursing(context);
    renderNursingCare('Loading');
    state.nursingUi.tab = 'handover';
    for (const [language, phrase] of [['en', 'running, expected to end'], ['et', 'infusioon käib, eeldatav lõpp']]) {
      inLanguage(language, () => {
        const html = renderNursingCare();
        events.click({ target: { closest: selector => selector.includes('[data-nu-summary]') ? { dataset: { nuSummary: 'handover' }, closest: () => null } : null } });
        for (const output of [html, editor.value]) {
          for (const expected of [phrase, 'Fictional timed IV', 'Fictional pump', 'Fictional Observer', 'Latest fictional check']) {
            assert.ok(output.includes(expected), expected);
          }
          assert.ok(!output.includes('Unrelated check'));
        }
      });
    }
    const problem = { kind: 'problem', id: 'safety', patientId, encounterId: 'ward', status: 'Active', diagnosisId: 'ND-SUI',
      startedAt: check.time, interventions: [{ id: 'text:Close observation', everyHours: 0.5 }], outcomes: ['kept-safe'], evaluations: [] };
    state.nursing.entries = [problem, { kind: 'intervention', patientId, encounterId: 'ward', problemId: problem.id,
      interventionId: problem.interventions[0].id, time: '2026-12-04T10:27:00+02:00', by: 'Fictional nurse' }];
    for (const tab of ['plan', 'handover']) {
      state.nursingUi.tab = tab;
      const html = inLanguage('en', () => renderNursingCare());
      assert.match(html, /Record observation checks separately from nursing interventions/);
      assert.match(html, /data-spc-record="ED-watch"/);
      assert.equal(html.split('data-spc-entry="ED-watch"').length - 1, 1);
      assert.doesNotMatch(html, /other-watch/);
      assert.ok(html.includes('Last check ' + check.time));
      assert.ok(html.includes('Observation check overdue · 2026-12-04T08:15:00.000Z'));
      assert.match(inLanguage('et', () => renderNursingCare()), /Dokumenteeri jälgimiskontrollid õendussekkumistest eraldi/);
    }
    const sheet = inLanguage('en', () => renderFlowsheet());
    assert.ok(sheet.includes('data-spc-entry="ED-watch"') && sheet.includes('Last check ' + check.time), 'The flowsheet shows the running observation checks');
    state.currentUser = { role: 'physiotherapist' };
    assert.doesNotMatch(renderNursingCare(), /data-spc-entry/);
    state.currentUser = { role: 'nurse' };
    state.encounterId = 'old';
    const historical = renderNursingCare();
    assert.ok(!historical.includes('Fictional timed IV'));
    assert.ok(!historical.includes('Latest fictional check'));
    state.encounterId = 'ward';
    record.doseRecords[0].interruptions = [{ action: 'pause', time: '2026-12-04T09:00:00+02:00' }];
    inLanguage('en', () => assert.ok(renderNursingCare().includes('Fictional timed IV paused with 300 min remaining')));
    record.doseRecords[0].endTime = '2026-12-04T10:00:00+02:00';
    assert.ok(!renderNursingCare().includes('Fictional timed IV'));
    observation.status = 'Ended';
    assert.ok(!renderNursingCare().includes('Latest fictional check'));
    assert.doesNotMatch(renderNursingCare(), /data-spc-record="ED-watch"/);
  } finally {
    globalThis.document = previousDocument;
    globalThis.addEventListener = previousAddEventListener;
  }
});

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

test('new clinic nursing care and flowsheet remain empty while the ward record stays available', t => {
  const record = structuredClone(patientRecords.find(item => item.patient.id === patientId));
  record.encounters.push({ id: 'ONC', type: 'Outpatient', status: 'Active', start: demoNow, reason: 'Oncology treatment', label: 'Oncology visit' });
  const state = { module: 'care', careView: 'nursing-care', patientId, encounterId: 'ONC', currentUser: { role: 'doctor' }, tasks: [], nursing: { entries: seedNursingEntries, config: seedNursingConfig } };
  const surface = { addEventListener() {} };
  const previousDocument = globalThis.document;
  const previousAddEventListener = globalThis.addEventListener;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  globalThis.addEventListener = () => {};
  try {
    const context = { state, root: surface, dialog: surface, record: () => record, records: () => [record], stamp: String, date: String, time: String, patientIdentity: () => '' };
    installNursing(context);
    const interval = t.mock.method(globalThis, 'setInterval', () => {});
    try { installPatientCase(context); } finally { interval.mock.restore(); }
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

    state.encounterId = 'current';
    state.currentUser = { role: 'nurse' };
    const start = '2026-12-04T07:00:00+02:00';
    state.nursing.entries = [{
      id: 'frequent-care', patientId, encounterId: 'current', kind: 'problem', status: 'Active',
      startedAt: start, diagnosisId: 'ND-PRS', evaluations: [], outcomes: [],
      interventions: [{ id: 'reposition', everyHours: 0.5 }, { id: 'skin-check', dueAt: '2026-12-04T11:00:00+02:00' }],
    }, {
      kind: 'intervention', patientId, problemId: 'frequent-care', interventionId: 'reposition', time: '2026-12-04T09:00:00+02:00',
    }];
    inLanguage('en', () => {
      state.tasks = [
        { source: { problemId: 'frequent-care', interventionId: 'reposition', at: '2026-12-04T06:30:00.000Z' }, status: 'open', assignedTo: 'nurse-a' },
        { source: { problemId: 'other', interventionId: 'reposition', at: '2026-12-04T06:30:00.000Z' }, status: 'open', assignedTo: 'nurse-b' },
      ];
      const plan = renderNursingCare();
      const tasks = nursingTaskSection(record);
      state.nursingUi.tab = 'handover';
      const handover = renderNursingCare();
      for (const html of [plan, tasks, handover]) {
        assert.equal((html.match(/class="nu-slot-group"/g) || []).length, 1);
        assert.match(html, /<details class="nu-details"><summary>/);
        assert.match(html, /<summary>.*Handed over · nurse-a \(1\).*<\/summary>/);
        assert.doesNotMatch(html, /nurse-b/);
        assert.match(html, /Record intervention now/);
        assert.match(html, /frequent-care/);
        assert.match(html, /Inspect skin/);
      }
      assert.ok(plan.includes('6 overdue'));
      assert.ok(tasks.includes('6 overdue'));
      assert.ok(handover.includes('4 overdue'));
      assert.match(plan, /Hand over overdue care/);
      assert.match(handover, /next due 2026-12-04T08:30:00.000Z/);
      assert.match(handover, /Hand over overdue care/);
      assert.match(handover, /frequent-care\|reposition\|2026-12-04T06:30:00.000Z/);
    });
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

test('removing a nerve block catheter warns while its infusion runs; ending ventilation offers to remove the tube', () => {
  const inserted = new Date(Date.parse(demoNow) - 86400000).toISOString(), at = new Date(Date.parse(demoNow) - 600000).toISOString();
  const device = (id, typeId) => ({ id, kind: 'device', patientId, typeId, site: 'Left', insertedAt: inserted, checks: [], status: 'Recorded' });
  const block = { id: 'RX-BLOCK', name: 'Ropivacaine', route: 'Perineural infusion', frequency: 'Continuous', status: 'Active', dose: '400 mg in 200 mL', infusion: { unit: 'mg/h', rate: 8, unitsPerMl: 2 } };
  const started = { medicationId: 'RX-BLOCK', action: 'started', time: inserted, rate: 8 };
  const record = { patient: { id: patientId }, encounters: [], medications: [block], infusionEvents: [started] };
  const entries = [device('D-BLOCK', 'regional'), device('D-ETT', 'ett')], opened = [], surface = { addEventListener() {} };
  const previous = { document: globalThis.document, addEventListener: globalThis.addEventListener };
  Object.assign(globalThis, { document: { head: { append() {} }, createElement: () => ({}), addEventListener() {} }, addEventListener: () => {} });
  try {
    installNursing({ state: { patientId, nursing: { entries, config: seedNursingConfig }, currentUser: { role: 'nurse' }, settings: {} }, root: surface, dialog: surface,
      record: () => record, records: () => [record], stamp: String, time: String, patientIdentity: () => '', timeField: (id, label, value) => `<input id="${id}" value="${value}"/>`, openDialog: (title, body) => opened.push(body) });
    removeDialog('D-BLOCK');
    assert.match(opened.at(-1), /Ropivacaine is still running\. Stop the infusion\./);
    record.infusionEvents = [started, { medicationId: 'RX-BLOCK', action: 'stopped', time: demoNow }];
    removeDialog('D-BLOCK');
    assert.doesNotMatch(opened.at(-1), /still running/);
    assert.equal(offerTubeRemoval(patientId, at), true);
    assert.match(opened.at(-1), new RegExp(`data-device="D-ETT".*value="${at}"`));
    entries[1].removedAt = at;
    assert.equal(offerTubeRemoval(patientId, at), false, 'no tube, no dialog');
  } finally {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
  }
});
