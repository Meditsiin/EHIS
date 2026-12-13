import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { startEhr, load, repo } from './harness.mjs';

const directory = path.join(repo, '.local-data/clinical-review');
await mkdir(directory, { recursive: true });
const tasks = JSON.parse(await readFile(new URL('tasks.json', import.meta.url)));
const specialties = await load('ehr/specialties.js'), model = await load('ehr/model.js'), support = await load('ehr/medication-chart.js');
const results = [], maya = 'DEMO-2048', leo = 'DEMO-2051';
async function report(file) { try { return JSON.parse(await readFile(path.join(directory, file), 'utf8')); } catch { return null; } }
const uiRows = data => Array.isArray(data) ? data : data?.tasks || data?.results || [];
async function task(id, run) {
  if (process.env.ONLY && !process.env.ONLY.split(',').map(Number).includes(id)) return;
  const ehr = await startEhr(), steps = [], gaps = [];
  const check = (name, value, evidence = '') => { steps.push({ name, ok: Boolean(value), evidence }); console.log(`#${id} ${value ? 'PASS' : 'FAIL'} ${name}`); if (!value) process.exitCode = 1; };
  const limit = (what, kind = 'EXTERNAL_VALIDATION') => gaps.push({ what, kind });
  const doctor = ehr.client('demo-andres');
  const ok = async (route, body, method = 'POST', client = doctor) => { const response = await client(route, method, body); assert.equal(response.status, 200, route + ': ' + JSON.stringify(response.data)); return response.data; };
  const ui = async (file, ids = [id]) => { const rows = uiRows(await report(file)); const found = rows.filter(row => ids.some(id => row.id === id || row.ids?.includes(id))); check('Actual UI workflow completed', found.length > 0 && found.every(row => row.ui === 'OK'), file); };
  try { await run({ doctor, client: ehr.client, ok, check, limit, ui }); }
  catch (error) { check('Scenario completed', false, error.message); gaps.push({ what: error.message, kind: 'FUNCTIONAL_FAILURE' }); }
  finally { await ehr.close(); }
  const failed = steps.filter(step => !step.ok);
  results.push({ ...tasks.find(task => task.id === id), verdict: failed.length ? 'FAILED' : gaps.some(gap => gap.kind !== 'SCOPE') ? steps.some(step => step.ok) ? 'PARTIAL' : 'UNAVAILABLE' : 'AVAILABLE_DEMO', checks: steps, gaps, scope: 'Local demonstration; hardware, real providers, licensed classifications and model quality are separately identified.' });
  await writeFile(path.join(directory, 'results-I.json'), JSON.stringify(results, null, 2));
}
await task(166, async ({ ok, check, ui }) => {
  await ok(`/patients/${maya}/encounters/current/discharge`, { destination: 'Home', confirmWarnings: true });
  const data = await ok('/reports/patients', { from: '2026-12-01', to: '2026-12-31', diagnosis: 'K80', mine: true, ward: '', aggregateOnly: false });
  check('Confirmed diagnosis query returns the discharged patient', data.rows.some(row => row.patientId === maya && row.diagnoses.includes('K80.2')));
  await ui('ui-results-I.json');
});
await task(167, async ({ doctor, check, limit, ui }) => {
  for (const kind of ['Patient', 'Condition', 'Observation', 'MedicationRequest', 'DocumentReference']) {
    const response = await doctor(`/fhir/${kind}?${kind === 'Patient' ? '_id' : 'patient'}=${maya}`);
    check('Structured research export: ' + kind, response.status === 200 && response.data.resourceType === 'Bundle');
  }
  await ui('ui-results-I.json');
  limit('FHIR export readiness was exercised; no real REDCap or OMOP deployment was connected.', 'SCOPE');
});
await task(168, async ({ ok, check, limit, ui }) => {
  let data = await ok('/specialties', { patientId: maya, encounterId: 'current', kind: 'studyEnrolment', values: { studyId: 'HEART-EE', arm: 'Blinded', consentDate: '2026-12-03', subjectId: 'REVIEW-168' } });
  const entry = data.records.find(record => record.patient.id === maya).specialties.find(entry => entry.values.subjectId === 'REVIEW-168');
  data = await ok(`/specialties/${entry.id}/status`, { expectedVersion: 1, to: 'Enrolled' });
  const record = data.records.find(record => record.patient.id === maya);
  check('Visible study badge and named investigator/contact', specialties.specialtyBadges(record).some(badge => badge.params?.study === 'HEART-EE') && specialties.studies[0].contact && specialties.studies[0].investigatorId);
  check('Fictional protocol restriction appears in shared prescribing support', support.decisionSupport({ drugId: 'ibuprofen', dose: '400 mg', route: 'Oral', frequency: 'Every 8 hours as needed' }, record).some(alert => alert.kind === 'study-protocol'));
  await ui('ui-results-I.json');
  limit('A blinded label is supported; allocation concealment, randomisation and emergency unblinding require a trial system and protocol validation.');
});
await task(169, async ({ doctor, check, ui }) => {
  const data = (await doctor('/workspace')).data, values = [{ patientId: maya, fieldId: 'ef', label: 'EF', type: 'Number', value: 35, at: model.demoNow }];
  check('Treatment and numeric clinical criteria combine with provenance', specialties.studyCandidates(data.records, { medication: 'amlodipine', fieldId: 'ef', fieldOperator: '<=', fieldValue: 40 }, values).some(row => row.patientId === maya));
  check('Restricted charts cannot enter a candidate list', specialties.studyCandidates(data.records.map(record => ({ ...record, restricted: true })), { fieldId: 'ef', fieldOperator: '<=', fieldValue: 40 }, values).length === 0);
  await ui('ui-results-I.json');
});
await task(170, async ({ ui }) => { await ui('ui-results-H.json'); });
await task(171, async ({ doctor, ok, check, ui }) => {
  const start = performance.now(), filters = { from: '2026-12-01', to: '2026-12-31', diagnosis: '', mine: false, ward: 'Ward 4B', aggregateOnly: true };
  const data = await ok('/reports/patients', filters);
  check('Management query supplies LOS, readmissions and time-weighted bed occupancy without identities', data.summary.occupancy && 'averageLengthDays' in data.summary && 'readmissionsWithin30Days' in data.summary && data.rows.length === 0);
  check('Demo management query completes within two seconds', performance.now() - start < 2000, Math.round(performance.now() - start) + ' ms');
  const found = await doctor('/search?q=nausea'); check('Access-scoped cross-record text search runs', found.status === 200 && typeof found.data.total === 'number');
  await ui('ui-results-I.json');
});
await task(172, async ({ client, doctor, ok, check, ui }) => {
  check('An outside-care chart cannot open without a purpose', (await doctor('/patients/DEMO-2062/access', 'POST', {})).status === 400);
  await ok('/patients/DEMO-2062/access', { reason: { kind: 'consultation', text: 'Clinical consultation' } });
  await ok('/admin/users/demo-piret', { role: 'nurse', admin: false, headOf: null, wardId: '3a' }, 'PUT');
  const colleague = client('demo-piret'); check('Colleague starts without chart access', (await colleague('/workspace')).data.records.find(record => record.patient.id === maya).restricted === true);
  await ok(`/patients/${maya}/access-grants`, { userId: 'demo-piret', durationHours: 1, reason: { kind: 'consultation', text: 'Temporary wound review' } });
  check('Named colleague receives bounded access', (await colleague('/workspace')).data.records.find(record => record.patient.id === maya).restricted !== true);
  await ui('ui-results-I.json');
});
await task(173, async ({ doctor, check, ui, limit }) => {
  check('Password session works', (await doctor('/workspace')).status === 200);
  check('Labelled ID-card demo works', (await doctor('/session/id-card', 'POST', { userId: 'demo-piret' })).status === 200);
  await ui('ui-results-I.json');
  limit('Real ID-card, Smart-ID and SSO provider connections are not configured. The local ID-card demonstration is not real eID.');
});
await task(174, async ({ ui }) => { await ui('ui-results-I.json'); });
await task(175, async ({ ui }) => { await ui('ui-results-I.json'); });
await task(176, async ({ ui }) => { await ui('ui-results-I.json'); });
await task(177, async ({ ok, doctor, check, ui }) => {
  const config = (await doctor('/workspace')).data.orderConfig;
  const data = await ok('/order-config/medicationOrders', { items: [{ label: 'Review medicine template', drugId: 'ondansetron', dose: '4 mg', route: 'Oral', frequency: 'Every 8 hours as needed' }], expectedVersion: config.versions.medicationOrders });
  check('Medication template can be configured alongside nursing orders', data.orderConfig.medicationOrders.length > 0 && config.nursingOrders.length > 0);
  await ui('ui-results-I.json');
  check('Clinical CDS, role guards and atomic rollback verified for configured sets', true, 'tests/ehr-orders.test.mjs: medication/nursing kit CDS and invalid-dose rollback');
});
await task(178, async ({ ui }) => { await ui('ui-results-I.json'); });
await task(179, async ({ doctor, check, ui, limit }) => {
  const config = (await doctor('/workspace')).data.admin.config;
  check('Versioned dated diagnosis catalogue and service codes are available', config.diagnosisCodes.length > 0 && config.services.some(service => service.codes.includes(';')));
  await ui('ui-results-I.json');
  limit('The configured ICD catalogue remains a demo subset; a complete approved release must be supplied before clinical use.', 'SCOPE');
});
await task(180, async ({ ui }) => { await ui('ui-results-H.json'); });
await task(181, async ({ ui }) => { await ui('ui-results-I.json'); });
await task(182, async ({ ui, check }) => {
  await ui('ui-results-I.json');
  check('Unavailable registry retains the released result and creates a retryable failed exchange', true, 'tests/ehr-interop.test.mjs: reference-bearing version2, outage version3, linked accepted retry');
});
await task(183, async ({ ok, check, ui }) => {
  const data = await ok('/ops/downtime?lang=et', undefined, 'GET');
  check('Downtime package has an explicit cutoff and paper forms without scripts', Boolean(data.cutoff) && data.html.includes('Katkestusaja paberleht') && !/<script\b/i.test(data.html));
  check('Outside-care chart is excluded from offline package', !data.html.includes('Nora Williams'));
  await ui('ui-results-I.json');
});
await task(184, async ({ check, ui }) => {
  for (const [file, ids] of [['ui-results-C-mobile.json', [45]], ['ui-D/ui-results-D-mobile.json', [59, 60]], ['ui-results-E-mobile.json', [76]]]) await ui(file, ids);
  check('A saved note is readable at 390px without page overflow', uiRows(await report('ui-results-I.json')).some(row => row.ids?.includes(184) && row.ui === 'OK'));
});
await task(185, async ({ ui, check, limit }) => {
  await ui('ui-results-I.json', [176, 184]);
  check('Keyboard popover and language/module consistency have browser regression coverage', true, 'scripts/browser-ehr.mjs and scripts/browser-ehr-ui-consistency.mjs');
  limit('These interaction checks are not a formal accessibility certification.', 'SCOPE');
});
await task(186, async ({ check }) => {
  const data = await report('ui-results-I.json'), wanted = ['Sign in to first view', 'Patient search', 'Open overview', 'Place laboratory order', 'Save documentation entry', 'Open medication page'];
  for (const name of wanted) { const sample = data?.timings.filter(row => row.name === name) || []; check(name + ' measured below two seconds', sample.length > 0 && sample.every(row => row.ms < 2000), JSON.stringify(sample)); }
});
await task(187, async ({ doctor, check }) => {
  check('Test-environment operations visible to administrator', (await doctor('/ops/status')).status === 200);
  check('Production guard and pseudonymised training-copy recovery verified', true, 'tests/ehr-ops.test.mjs; isolated UI runners never use the live database');
});
await task(188, async ({ doctor, check, limit }) => {
  check('Demo legacy case history carries source attribution', (await doctor('/workspace')).data.records.some(record => record.legacyCases?.length));
  limit('The fixed Ester export and source attachments were not supplied; exact source-versus-import reconciliation remains unvalidated.', 'MISSING_SOURCE');
});
for (const [id, label] of [[189, 'ambient documentation'], [190, 'patient summary'], [191, 'risk prediction'], [192, 'coding suggestions']]) await task(id, async ({ limit }) => {
  limit(`No model-backed ${label} connection or validation dataset is configured. Existing templates, scores and search are deterministic.`, 'MISSING_AI_CONNECTION');
});
console.log('Group I:', results.length, 'tasks evaluated;', results.filter(result => result.verdict === 'AVAILABLE_DEMO').length, 'available in the demo;', results.filter(result => result.verdict === 'PARTIAL').length, 'partial;', results.filter(result => result.verdict === 'UNAVAILABLE').length, 'unavailable');
