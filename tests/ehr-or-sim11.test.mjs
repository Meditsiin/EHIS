// Operating room fixes from the SIM11 simulation (PD peritonitis): readiness needs a reason to confirm or complete, a visible
// anaesthetist approval, per-item times, site marking N/A, structured consent, ward "ready" before confirmation, late anaesthesia
// times after completion, specimen times, a nurse without an account and procedures performed by an interventional radiologist.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { seedConfig, seedOperations, readiness, readinessGaps, unmetPreconditions, draftPlan, draftRequest, lastAntimicrobial, latestLabs } from '../ehr/or-icu.js';
import { staff } from '../ehr/care-teams.js';
import { orderCatalogue, searchCatalogue, defaultOrderConfig } from '../ehr/orders.js';

const local = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();
const maya = 'DEMO-2048';

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehr-or-sim11-'));
  const databasePath = path.join(directory, 'ehr');
  const api = createEhrApi({ databasePath });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function as(userId) {
    let cookie;
    const call = async (route, method = 'GET', body) => {
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    await call('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
    if (userId !== 'demo-andres') assert.equal((await call('/session', 'POST', { userId, password: demoPassword })).status, 200);
    return call;
  }
  const base = structuredClone(seedOperations[1]);
  // An emergency planned without anaesthetist, consent or assessment, and a tunnelled catheter outside the operating centre.
  const emergency = { ...base, id: 'OP-EMERG', priority: 'Emergency', urgency: 'Within 6 hours', theatreId: 'OR3', start: local('12:00'), preparation: {}, version: 1 };
  const outside = { ...base, id: 'OP-OUT', serviceId: 'hd-catheter-tunnelled', label: 'Tunnelled haemodialysis catheter insertion', category: 'Outside operating centre', ncsp: 'PAP20', hif: '7116', minutes: 45, cleaning: 10, theatreId: 'ANGIO', preparation: {}, version: 1 };
  const db = new PostgresDatabase(databasePath);
  try { for (const op of [emergency, outside]) db.prepare('INSERT INTO operations (id,data) VALUES (?,?)').run(op.id, JSON.stringify(op)); } finally { db.close(); }
  return { as, async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}
const opOf = (response, id) => response.data.orIcu.operations.find(item => item.id === id);

test('shared model: readiness gates, outside procedures, nurse by name, full ICD list, latest results', () => {
  const op = { ...seedOperations[1], priority: 'Emergency', preparation: {}, anaesthetistId: null, approval: null, assessment: null };
  assert.deepEqual(readinessGaps(op), ['Consent for surgery', 'Anaesthesia consent', 'Anaesthetist assigned', 'Anaesthesia assessment signed', 'Approved by anaesthetist']);
  assert.deepEqual(readinessGaps(op, 'complete'), ['Consent for surgery', 'Anaesthesia consent'], 'Completing checks consent only');
  const outside = { ...op, priority: 'Elective', category: 'Outside operating centre', preparation: { indication: {}, findings: {}, consent: {} } };
  assert.deepEqual(readinessGaps(outside), [], 'Local anaesthesia by the operator: no anaesthesia items');
  const context = { record: { medications: [{ status: 'Active', drugId: 'apixaban' }] } };
  assert.ok(!readiness(outside, context).some(item => item.owner === 'Anaesthetist'));
  assert.ok(readiness({ ...outside, anaesthetistId: 'demo-liis' }, context).some(item => item.label === 'Timing of the last anticoagulant dose'));
  assert.deepEqual(unmetPreconditions(outside, seedConfig), []);
  assert.deepEqual(unmetPreconditions({ ...outside, anaesthetistId: 'demo-liis' }, seedConfig), ['Anaesthesia assessment signed', 'Approved by anaesthetist', 'Required preparations done'], 'A booked anaesthetist brings the anaesthesia preconditions back');

  const plan = { theatreId: 'ANGIO', start: local('12:00'), surgeonId: 'demo-indrek', anaesthetistId: null, nurseId: null, nurseName: 'Agency nurse Mari Mets', equipmentIds: [] };
  assert.throws(() => draftPlan(plan, { config: seedConfig, people: staff }), /operating surgeon/);
  assert.equal(draftPlan(plan, { config: seedConfig, people: staff, category: 'Outside operating centre' }).nurseName, 'Agency nurse Mari Mets');
  assert.throws(() => draftPlan({ ...plan, surgeonId: 'demo-mart', nurseId: 'demo-jaana' }, { config: seedConfig, people: staff }), /not both/);

  const record = { patient: { id: maya }, encounters: [{ id: 'current', status: 'Active' }], diagnoses: [] };
  const input = { patientId: maya, encounterId: 'current', priority: 'Elective', urgency: null, serviceId: 'pd-catheter-removal', surgeonId: 'demo-mart', desiredDate: '2026-12-05', indication: 'x'.repeat(600), isolation: false, diagnosisCode: 'T85.7', fields: {} };
  assert.equal(draftRequest(input, { record, config: seedConfig, people: staff, now: local('10:00') }).diagnosisCode, 'T85.7', 'Any catalogue code, and indications over 200 characters');
  assert.throws(() => draftRequest({ ...input, diagnosisCode: 'X00.0' }, { record, config: seedConfig, people: staff, now: local('10:00') }), /ICD-10/);
  assert.equal(draftRequest({ ...input, surgeonId: null }, { record, config: seedConfig, people: staff, now: local('10:00') }).surgeonId, null, 'The operating service may assign the surgeon later');
  const open = [{ id: 'OP-1', patientId: maya, serviceId: 'pd-catheter-removal', status: 'Requested' }];
  assert.throws(() => draftRequest(input, { record, config: seedConfig, people: staff, now: local('10:00'), operations: open }), error => error.status === 409 && error.details.duplicates[0] === 'OP-1');
  assert.equal(draftRequest({ ...input, duplicateReason: 'Second side' }, { record, config: seedConfig, people: staff, now: local('10:00'), operations: open }).duplicateReason, 'Second side');
  assert.equal(draftRequest(input, { record, config: seedConfig, people: staff, now: local('10:00'), operations: [{ ...open[0], status: 'Cancelled' }] }).duplicateReason, undefined, 'A cancelled request is no duplicate');

  const chart = { observations: [{ testId: 'inr', value: 1.9, time: local('06:00') }, { testId: 'inr', value: 1.4, time: local('09:00') }], medications: [{ id: 'm1', drugId: 'vancomycin', name: 'Vancomycin' }, { id: 'm2', drugId: 'paracetamol', name: 'Paracetamol' }], doseRecords: [{ medicationId: 'm1', action: 'given', time: local('08:00') }, { medicationId: 'm2', action: 'given', time: local('09:00') }] };
  assert.deepEqual(latestLabs(chart, ['inr']).map(item => [item.value, item.time]), [[1.4, local('09:00')]]);
  assert.deepEqual(lastAntimicrobial(chart), { name: 'Vancomycin', time: local('08:00') });
});

test('emergency: ward ready before confirmation, reason to confirm and complete without consent, late anaesthesia end', async () => {
  const app = await fixture();
  try {
    const [mart, liis, jaana] = [await app.as('demo-mart'), await app.as('demo-liis'), await app.as('demo-jaana')];
    await liis(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } }); // The anaesthetist may work outside the patient's ward.
    const request = { patientId: maya, encounterId: 'current', priority: 'Elective', urgency: null, serviceId: 'lap-chole', surgeonId: null, desiredDate: '2026-12-10', indication: 'Gallstones', isolation: false, diagnosisCode: null, fields: {} };
    let duplicate = await mart('/operations', 'POST', request);
    assert.deepEqual([duplicate.status, duplicate.data.code], [409, 'duplicate'], 'An open cholecystectomy request exists');
    duplicate = await mart('/operations', 'POST', { ...request, duplicateReason: 'Re-referral after cancelled date' });
    assert.equal(duplicate.status, 200, duplicate.data.error);
    assert.equal(duplicate.data.orIcu.operations.at(-1).surgeonId, null);
    let version = 1;
    const call = (user, action, body = {}) => user(`/operations/OP-EMERG/${action}`, 'POST', { ...body, expectedVersion: version });
    const ok = async (user, action, body) => { const response = await call(user, action, body); assert.equal(response.status, 200, `${action}: ${response.data.error}`); version++; return opOf(response, 'OP-EMERG'); };

    assert.equal((await call(jaana, 'event', { key: 'in-room', time: local('09:00') })).status, 409, 'Theatre times wait for the confirmed plan');
    let op = await ok(jaana, 'event', { key: 'ready-ward', time: local('09:00') });
    assert.equal(op.status, 'Requested', 'The ward is ready before the plan is confirmed');

    let response = await call(jaana, 'confirm');
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'readiness');
    assert.ok(response.data.gaps.includes('Consent for surgery') && response.data.gaps.includes('Anaesthetist assigned'));
    op = await ok(jaana, 'confirm', { override: 'Peritonitis with septic shock; consent being taken in ICU' });
    assert.deepEqual([op.status, op.confirmation.override.override], ['Scheduled', 'Peritonitis with septic shock; consent being taken in ICU']);
    op = await ok(liis, 'approve');
    assert.deepEqual([op.status, op.approval.by], ['Scheduled', 'Liis Saar'], 'Approval after confirmation keeps the plan');

    assert.equal((await call(jaana, 'prepare', { itemId: 'consent', done: true, na: true })).status, 400, 'Consent is never not applicable');
    op = await ok(jaana, 'prepare', { itemId: 'site', done: true, na: true });
    assert.equal(op.preparation.site.na, true);
    op = await ok(mart, 'prepare', { itemId: 'consent', done: true, time: local('09:30'), givenBy: 'Patient', interpreter: 'Russian · hospital interpreter' });
    assert.deepEqual([op.preparation.consent.givenBy, op.preparation.consent.interpreter, op.preparation.consent.time], ['Patient', 'Russian · hospital interpreter', local('09:30')]);

    for (const [key, clock] of [['in-room', '09:40'], ['incision', '09:50'], ['closure', '10:10'], ['out-room', '10:20']]) await ok(jaana, 'event', { key, time: local(clock) });
    await ok(mart, 'note', { primary: 'JKA21', secondary: [], description: 'Done.', fields: {}, sign: true });
    response = await call(mart, 'complete');
    assert.equal(response.status, 409);
    assert.deepEqual(response.data.gaps, ['Anaesthesia consent']);
    op = await ok(mart, 'complete', { override: 'Anaesthesia consent given verbally, form to follow' });
    assert.equal(op.completionOverride.reason, 'Anaesthesia consent given verbally, form to follow');
    op = await ok(liis, 'event', { key: 'anaesthesia-end', time: local('10:15') });
    assert.ok(op.events.some(item => item.key === 'anaesthesia-end'), 'Missing anaesthesia times can follow the surgeon’s completion');
  } finally { await app.close(); }
});

test('an interventional radiologist plans, confirms and documents a procedure outside the operating centre', async () => {
  const app = await fixture();
  try {
    const indrek = await app.as('demo-indrek');
    let version = 1;
    const call = (action, body = {}) => indrek(`/operations/OP-OUT/${action}`, 'POST', { ...body, expectedVersion: version });
    const ok = async (action, body) => { const response = await call(action, body); assert.equal(response.status, 200, `${action}: ${response.data.error}`); version++; return opOf(response, 'OP-OUT'); };
    assert.equal((await call('approve')).status, 403);
    await ok('plan', { theatreId: 'ANGIO', start: local('11:00'), surgeonId: 'demo-indrek', anaesthetistId: null, nurseId: null, nurseName: 'Angiography nurse', equipmentIds: [] });
    for (const itemId of ['indication', 'findings']) await ok('prepare', { itemId, done: true });
    await ok('prepare', { itemId: 'consent', done: true, givenBy: 'Patient' });
    let op = await ok('confirm');
    assert.equal(op.status, 'Scheduled', 'No anaesthesia preconditions under local anaesthesia');
    await ok('event', { key: 'in-room', time: local('10:00') });
    op = await ok('specimens', { specimens: [{ site: 'Catheter tip', side: 'Right', container: 'R1', material: 'Old catheter', takenAt: local('10:10') }] });
    assert.equal(op.specimens[0].takenAt, local('10:10'));
    op = await ok('specimen-transfer', { container: 'R1', time: local('10:20') });
    assert.equal(op.specimens[0].transferredAt, local('10:20'));
  } finally { await app.close(); }
});

test('SIM13: an emergency catheter procedure is requested without a time, calls in its team and is booked at night', async () => {
  const people = staff;
  const request = { patientId: maya, encounterId: 'current', priority: 'Emergency', urgency: 'Immediate', serviceId: 'cerebral-thrombectomy', surgeonId: 'demo-indrek', desiredDate: '2026-12-04', indication: 'M1 occlusion', isolation: false, diagnosisCode: null, fields: {} };
  const record = { patient: { id: maya }, encounters: [{ id: 'current', status: 'Active' }], diagnoses: [] };
  assert.equal(draftRequest(request, { record, config: seedConfig, people, now: local('23:00') }).surgeonId, 'demo-indrek', '3K9: an interventional radiologist operates outside the operating centre');
  assert.throws(() => draftRequest({ ...request, serviceId: 'hip' }, { record, config: seedConfig, people, now: local('23:00') }), /operating surgeon/);
  const catalogue = orderCatalogue(defaultOrderConfig, seedConfig.services);
  for (const [query, id] of [['koronar', 'surgery:coronary-angio'], ['PCI', 'surgery:pci'], ['trombektoomia', 'surgery:cerebral-thrombectomy']]) assert.ok(searchCatalogue(catalogue, query).some(entry => entry.id === id), `2C6: ${query}`);
  const app = await fixture();
  try {
    const eleri = await app.as('demo-eleri'), indrek = await app.as('demo-indrek');
    let response = await eleri('/operations', 'POST', { ...request, serviceId: 'pci', surgeonId: 'demo-mart' });
    assert.equal(response.status, 200, response.data.error);
    assert.ok(response.data.tasks.some(task => task.assignedTo === 'demo-mart' && task.label === 'Emergency procedure: you are called in'), 'the named operator is called in');
    response = await eleri('/operations', 'POST', request);
    const op = response.data.orIcu.operations.at(-1);
    assert.equal(response.data.tasks.filter(task => task.label === 'Emergency procedure: you are called in').length, 1, 'a radiologist has no task list: the radiology worklist shows the case');
    // The angiography suite is closed at night; an emergency is booked there without a conflict.
    // A radiologist cannot assign tasks: booking the team must not fail on the call-in.
    response = await indrek(`/operations/${op.id}/plan`, 'POST', { theatreId: 'ANGIO', start: local('23:30'), surgeonId: 'demo-indrek', anaesthetistId: 'demo-liis', nurseId: 'demo-jaana', nurseName: '', equipmentIds: [], expectedVersion: op.version });
    assert.equal(response.status, 200, response.data.error);
    response = await eleri(`/operations/${op.id}/plan`, 'POST', { theatreId: 'ANGIO', start: local('23:30'), surgeonId: 'demo-indrek', anaesthetistId: 'demo-liis', nurseId: 'demo-piret', nurseName: '', equipmentIds: [], expectedVersion: op.version + 1 });
    assert.ok(response.data.tasks.some(task => task.assignedTo === 'demo-piret' && task.label === 'Emergency procedure: you are called in'), 'a newly booked nurse is called in');
    response = await indrek(`/operations/${op.id}/confirm`, 'POST', { override: 'Emergency without capacity', expectedVersion: op.version + 2 });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(opOf(response, op.id).status, 'Scheduled');
  } finally { await app.close(); }
});
