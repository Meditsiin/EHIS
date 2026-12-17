import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { checkValues, specialtyTasks, specialtyBadges } from '../ehr/specialties.js';
import { dialysisReport, drugLevel, followUpState, nephrologyVisitWithin, receivingPD } from '../ehr/nephrology.js';
import { renderHeaderMeasurements } from '../ehr/patient-context.js';
import { inboundSample } from '../ehr/interop.js';
import { latestSpecialtySummary } from '../ehr/discharge.js';
import { getDemoNow, tallinnDate } from '../ehr/model.js';

const now = '2026-12-09T10:00:00+02:00';
const chart = (specialties = [], observations = [], extra = {}) => ({ patient: { id: 'P1', name: 'Test Patient', sex: 'Male', age: 60 }, specialties, observations, medications: [], doseRecords: [], encounters: [], events: [], ...extra });
const spc = (id, kind, values, extra = {}) => ({ id, patientId: 'P1', kind, status: 'Recorded', values, entries: [], ...extra });

test('home exchanges require active peritoneal dialysis, including after changes to therapy', () => {
  const active = { dialysisStart: '2025-01-01', dialysisMethod: 'Peritoneal dialysis (APD)' };
  const eligible = (values, events = [], status = 'Active') => receivingPD(chart([spc('PD', 'kidneyReplacement', values,
    { status, entries: events.map((event, i) => ({ event, time: '2026-01-0' + (i + 1) })) })]));
  assert.ok(eligible(active));
  assert.ok(eligible(active, ['Paused', 'Resumed']));
  assert.equal(eligible(active, ['Therapy stopped']), false);
  assert.equal(eligible(active, [], 'Closed'), false);
  assert.equal(eligible({ plan: 'Peritoneal dialysis', predialysis: true }), false);
  assert.equal(eligible({ ...active, dialysisMethod: 'Haemodialysis' }), false);
  assert.equal(eligible({ ...active, dialysisStart: '2099-12-01' }), false);
});
const egfr = value => ({ testId: 'egfr', value, time: '2026-12-01T08:00:00+02:00' });

test('kidney replacement therapy: dialysis start with method, predialysis only below eGFR 20, no future dates', () => {
  const base = { plan: 'Haemodialysis', responsibleId: 'demo-andres' };
  assert.throws(() => checkValues('kidneyReplacement', { ...base, dialysisStart: '2026-11-01' }, { record: chart(), now }), /together with the dialysis method/);
  assert.throws(() => checkValues('kidneyReplacement', { ...base, dialysisStart: '2026-12-20', dialysisMethod: 'Haemodialysis' }, { record: chart(), now }), /cannot be in the future/);
  assert.throws(() => checkValues('kidneyReplacement', { ...base, predialysis: true }, { record: chart([], [egfr(24)]), now }), /below 20/);
  assert.equal(checkValues('kidneyReplacement', { ...base, predialysis: true }, { record: chart([], [egfr(17)]), now }).predialysis, true);
  assert.throws(() => checkValues('kidneyReplacement', { ...base, predialysis: true, dialysisStart: '2026-11-01', dialysisMethod: 'Haemodialysis' }, { record: chart([], [egfr(9)]), now }), /no longer in the predialysis/);
  assert.throws(() => checkValues('kidneyReplacement', { ...base, waitlistedOn: '2026-06-01', transplantedOn: '2026-05-01' }, { record: chart(), now }), /waiting-list/);
  // Staying in the programme after eGFR rises is allowed: the threshold applies when the patient joins.
  const enrolled = spc('KRT', 'kidneyReplacement', { ...base, predialysis: true });
  assert.equal(checkValues('kidneyReplacement', { ...base, predialysis: true, note: 'Stable' }, { record: chart([enrolled], [egfr(23)]), id: 'KRT', now }).note, 'Stable');
});

test('eGFR below 20 adds a predialysis hint to the kidney pill until a kidney replacement record is open', () => {
  const low = chart([], [{ ...egfr(15), id: 'E1' }]);
  assert.ok(!specialtyBadges(low).some(badge => /predialysis/.test(badge.text)), 'no separate header badge');
  assert.match(renderHeaderMeasurements(low, { now }), /<button class="header-patient-renal renal-orange" type="button" data-spc-hub="nephrology"[^>]*predialysis programme[^>]*>.*header-renal-hint.*<\/button>/);
  const open = chart([spc('K', 'kidneyReplacement', { plan: 'Haemodialysis' }, { status: 'Active' })], [{ ...egfr(15), id: 'E1' }]);
  assert.doesNotMatch(renderHeaderMeasurements(open, { now }), /header-renal-hint|data-spc-hub/);
  assert.doesNotMatch(renderHeaderMeasurements(chart([], [{ ...egfr(24), id: 'E1' }]), { now }), /header-renal-hint/);
});

test('access complications match the access type; other complications need a description', () => {
  const avf = spc('AVF', 'dialysisAccess', { type: 'Arteriovenous fistula', created: '2026-03-01' }, { status: 'Active' });
  const record = chart([avf]);
  assert.equal(checkValues('accessComplication', { date: '2026-11-02', complication: 'avf-stenosis', accessId: 'AVF' }, { record, now }).accessId, 'AVF');
  assert.throws(() => checkValues('accessComplication', { date: '2026-11-02', complication: 'avg-stenosis', accessId: 'AVF' }, { record, now }), /does not match/);
  assert.throws(() => checkValues('accessComplication', { date: '2026-02-02', complication: 'avf-stenosis', accessId: 'AVF' }, { record, now }), /before the access/);
  assert.throws(() => checkValues('accessComplication', { date: '2026-11-02', complication: 'catheter-other' }, { record, now }), /Describe/);
  assert.equal(checkValues('accessComplication', { date: '2026-11-02', complication: 'catheter-infection', detail: 'Exit-site infection' }, { record, now }).detail, 'Exit-site infection');
});

test('peritonitis: follow-up episodes need an earlier one; the centre rate excludes relapses', () => {
  const first = spc('E1', 'peritonitis', { onset: '2026-03-10', episode: 'New episode', cultureId: 'C1' });
  assert.throws(() => checkValues('peritonitis', { onset: '2026-04-01', episode: 'Relapsing' }, { record: chart(), now }), /earlier episode/);
  assert.equal(checkValues('peritonitis', { onset: '2026-04-01', episode: 'Relapsing' }, { record: chart([first]), now }).episode, 'Relapsing');
  assert.throws(() => checkValues('peritonitis', { onset: '2026-04-01', episode: 'New episode', resolvedOn: '2026-03-30' }, { record: chart(), now }), /resolve before/);
  const pd = spc('K', 'kidneyReplacement', { dialysisStart: '2025-01-01', dialysisMethod: 'Peritoneal dialysis (APD)' }, { status: 'Active' });
  const relapse = spc('E2', 'peritonitis', { onset: '2026-04-01', episode: 'Relapsing', cultureId: 'C2' });
  const later = spc('E3', 'peritonitis', { onset: '2026-09-01', episode: 'Repeat', cultureId: null });
  const labRows = [{ id: 'C1', patientId: 'P1', micro: { growth: true, organisms: [{ organismId: 'saur' }] } }, { id: 'C2', patientId: 'P1', micro: { growth: false, organisms: [] } }];
  const report = dialysisReport([chart([pd, first, relapse, later, spc('X', 'accessComplication', { date: '2026-05-05', complication: 'avf-thrombosis' })])], labRows, { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(report.peritonitis.counted, 2);
  assert.equal(report.peritonitis.patientYears, 1);
  assert.equal(report.peritonitis.rate, 2);
  assert.deepEqual(report.peritonitis.organisms.map(row => row.organism).toSorted(), ['Culture negative', 'No culture linked', 'Staphylococcus aureus']);
  assert.equal(report.counts.find(row => row.id === 'avf-thrombosis').count, 1);
});

test('drug level reads the last given dose before the sample; follow-up plan flags due tests and planned items', () => {
  const medication = { id: 'M1', drugId: 'tacrolimus', name: 'Tacrolimus', dose: '2 mg', route: 'Oral', frequency: 'Twice daily', status: 'Active', start: '2026-12-01T08:00:00+02:00', times: ['08:00', '20:00'] };
  const level = { testId: 'tacrolimus', value: 7.2, time: '2026-12-08T07:30:00+02:00' };
  const record = chart([], [level, { testId: 'creatinine', value: 120, time: '2026-11-01T08:00:00+02:00' }], { medications: [medication], doseRecords: [{ id: 'M1@2026-12-07T20:00', medicationId: 'M1', action: 'given', time: '2026-12-07T20:10:00+02:00' }] });
  const result = drugLevel(record, level);
  assert.equal(result.lastDoseAt, '2026-12-07T20:10:00+02:00');
  assert.equal(result.hours, 11.3);
  assert.equal(drugLevel(chart([], [level]), level).lastDoseAt, null);
  const plan = spc('T', 'transplantFollowUp', { monitoringTests: ['creatinine', 'egfr'], monitoringDays: 30, responsibleId: 'demo-andres' }, { status: 'Active', entries: [{ due: '2026-12-12', event: 'Protocol graft biopsy' }, { due: '2026-12-01', event: 'Clinic visit', done: { by: 'x' } }] });
  const state = followUpState(plan, record, now);
  assert.deepEqual(state.controls.map(item => [item.testId, item.due, item.overdue]), [['creatinine', '2026-12-01', true], ['egfr', '2026-12-09', true]]);
  assert.deepEqual(state.planned.map(item => item.event), ['Protocol graft biopsy']);
  assert.deepEqual(specialtyTasks([{ ...record, specialties: [plan] }], { id: 'demo-andres' }, now).map(task => task.text), ['Transplant follow-up: control tests due', 'Transplant follow-up: {visit}']);
});

test('predialysis reminder when no nephrology visit in six months', () => {
  const programme = spc('K', 'kidneyReplacement', { plan: 'Peritoneal dialysis', responsibleId: 'demo-mihkel', predialysis: true }, { status: 'Active' });
  const record = chart([programme]), people = [{ id: 'demo-mihkel', specialty: 'Nephrology' }];
  const visit = start => ({ patientId: 'P1', userId: 'demo-mihkel', clinic: 'Internal medicine', start, status: 'Completed' });
  assert.equal(nephrologyVisitWithin(record, [visit('2026-09-01T09:00:00+03:00')], people, now), true);
  assert.equal(nephrologyVisitWithin(record, [visit('2026-04-01T09:00:00+03:00')], people, now), false);
  assert.equal(nephrologyVisitWithin(record, [{ ...visit('2026-09-01T09:00:00+03:00'), status: 'Cancelled' }], people, now), false);
  const tasks = (appointments) => specialtyTasks([record], { id: 'demo-mihkel' }, now, { appointments, people }).map(task => task.text);
  assert.deepEqual(tasks([]), ['Predialysis: no nephrology visit in 6 months, order control tests']);
  assert.deepEqual(tasks([visit('2026-10-01T09:00:00+03:00')]), []);
});

test('a new summary can start from the latest one by a doctor of the same specialty', () => {
  const doc = (id, authorId, signedAt, extra = {}) => ({ id, kind: 'epicrisis', status: 'Signed', encounterId: 'old', authorId, signedAt, sections: {}, ...extra });
  const record = { dischargeDocuments: [doc('A', 'demo-mihkel', '2026-05-01T10:00:00Z'), doc('B', 'demo-siim', '2026-07-01T10:00:00Z'), doc('C', 'demo-mihkel', '2026-06-01T10:00:00Z'), doc('D', null, '2026-08-01T10:00:00Z', { external: true })] };
  const people = [{ id: 'demo-mihkel', specialty: 'Nephrology' }, { id: 'demo-siim', specialty: 'Infectious diseases' }];
  assert.equal(latestSpecialtySummary(record, 'current', 'Nephrology', people).id, 'C');
  assert.equal(latestSpecialtySummary(record, 'current', undefined, people), null);
});

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehr-nephrology-'));
  const api = createEhrApi({ databasePath: path.join(directory, 'ehr') });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}/api/ehr`;
  let cookie;
  const call = async (route, method = 'GET', body) => {
    const response = await fetch(origin + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
    return { status: response.status, data: await response.json() };
  };
  assert.equal((await call('/session', 'POST', { userId: 'demo-andres', password: demoPassword })).status, 200);
  return { call, async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}

test('API: dialysis records, planned items, Nexadia patient and report into the chart and discharge course', async () => {
  const app = await fixture();
  try {
    const { call } = app, patientId = 'DEMO-2051', today = tallinnDate(getDemoNow());
    const create = (kind, values) => call('/specialties', 'POST', { patientId, encounterId: null, kind, values });
    const own = data => data.records.find(item => item.patient.id === patientId);
    // Nexadia refuses a patient without a dialysis start.
    let result = await call('/interop/exchange', 'POST', { type: 'nexadia-patient', patientId, encounterId: null, input: {}, clientRef: 'nx1' });
    assert.equal(result.status, 200);
    assert.equal(result.data.interop.messages.at(-1).status, 'Rejected');
    result = await create('kidneyReplacement', { plan: 'Haemodialysis', responsibleId: 'demo-andres', dialysisStart: today, dialysisMethod: 'Haemodialysis' });
    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.equal((await create('kidneyReplacement', { plan: 'Haemodialysis', responsibleId: 'demo-andres' })).status, 409, 'one open kidney replacement record');
    assert.equal((await create('dialysisAccess', { type: 'Arteriovenous fistula', site: 'Left radiocephalic', created: today, procedureId: 'unknown-event' })).status, 400);
    result = await create('dialysisAccess', { type: 'Arteriovenous fistula', site: 'Left radiocephalic', created: today });
    const access = own(result.data).specialties.find(item => item.kind === 'dialysisAccess');
    assert.equal((await create('accessComplication', { date: today, complication: 'avg-thrombosis', accessId: access.id })).status, 400);
    assert.equal((await create('accessComplication', { date: today, complication: 'avf-thrombosis', accessId: access.id })).status, 200);
    result = await call('/interop/exchange', 'POST', { type: 'nexadia-patient', patientId, encounterId: null, input: {}, clientRef: 'nx2' });
    const sent = result.data.interop.messages.at(-1);
    assert.equal(sent.status, 'Accepted');
    // The planned biopsy of a follow-up plan is marked done like a donation task.
    result = await create('transplantFollowUp', { transplantedOn: today, organ: 'Kidney', responsibleId: 'demo-andres', monitoringTests: ['creatinine', 'tacrolimus'], monitoringDays: 14, immunosuppression: 'Tacrolimus, target 5–8 µg/L' });
    let plan = own(result.data).specialties.find(item => item.kind === 'transplantFollowUp');
    result = await call(`/specialties/${plan.id}/entry`, 'POST', { expectedVersion: plan.version, entry: { due: '2026-12-20', event: 'Protocol graft biopsy', detail: null } });
    plan = own(result.data).specialties.find(item => item.id === plan.id);
    result = await call(`/specialties/${plan.id}/entry-done`, 'POST', { expectedVersion: plan.version, index: 0 });
    assert.equal(result.status, 200);
    assert.ok(own(result.data).specialties.find(item => item.id === plan.id).entries[0].done);
    // Nexadia's dialysis report reaches the chart as a performed procedure, so the discharge course compiles it.
    const patient = own(result.data).patient;
    result = await call('/interfaces/nexadia/messages', 'POST', { message: inboundSample('nexadia', { patient, at: new Date(Date.parse(getDemoNow()) - 3600000).toISOString() }) });
    assert.equal(result.data.interop.messages.at(-1).status, 'Processed', result.data.interop.messages.at(-1).reason);
    const event = own(result.data).events.find(item => item.label === 'Dialysis report (Nexadia)');
    assert.equal(event.type, 'procedure');
    assert.match(event.detail, /Kt\/V 1\.35/);
  } finally { await app.close(); }
});
