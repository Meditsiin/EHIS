// Open operating room findings from the SIM10 simulation: in-place specimen correction (F197/F163), implants without a
// readable lot (F198), editable premedication timing and dose (F75), structured pre-anaesthesia findings (F76) and the
// readiness checklist (F78).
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
import { seedConfig, seedOperations, draftAssessment, draftMaterial, premedicationItems, readiness } from '../ehr/or-icu.js';

const local = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();
const now = local('10:40');

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehr-or-sim10-open-'));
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
  const op = { ...structuredClone(seedOperations[1]), id: 'OP-SIM10', status: 'In progress', theatreId: 'OR1', start: local('08:30'), anaesthetistId: 'demo-liis', nurseId: 'demo-jaana', events: [], version: 1 };
  const db = new PostgresDatabase(databasePath);
  try { db.prepare('INSERT INTO operations (id,data) VALUES (?,?)').run(op.id, JSON.stringify(op)); } finally { db.close(); }
  return { as, async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}
const opOf = (response, id = 'OP-SIM10') => response.data.orIcu.operations.find(item => item.id === id);

test('shared model: structured assessment findings, implants without lot, premedication lines, readiness', () => {
  const base = { asa: 'II', airway: 'II', plannedForm: 'ga-ett', risks: '', recommendations: '', fields: {} };
  const full = draftAssessment({ ...base, mouthOpening: '3 fingers or more', neckMovement: 'Reduced', dentition: 'Loose upper incisor', lastSolids: local('00:00'), lastClear: local('06:00'), anticoagulant: 'Apixaban 5 mg', anticoagulantAt: local('08:00'), morningMedicines: 'Give bisoprolol; withhold metformin' }, { config: seedConfig, sign: true, now });
  assert.deepEqual([full.neckMovement, full.lastClear, full.anticoagulant], ['Reduced', local('06:00'), 'Apixaban 5 mg']);
  assert.equal(draftAssessment({ ...base, dentition: '', lastSolids: '' }, { config: seedConfig, sign: true, now }).lastSolids, undefined, 'Empty findings stay out of the record');
  assert.throws(() => draftAssessment({ ...base, lastSolids: local('11:00') }, { config: seedConfig, sign: false, now }), /last ate/);
  assert.throws(() => draftAssessment({ ...base, anticoagulantAt: local('08:00') }, { config: seedConfig, sign: false, now }), /Name the anticoagulant/);
  assert.throws(() => draftAssessment({ ...base, mouthOpening: 'Wide' }, { config: seedConfig, sign: false, now }), /mouth opening/);

  const implant = { source: 'manual', itemId: 'mesh', quantity: 1, lot: '', serial: '', expiry: null };
  assert.throws(() => draftMaterial(implant, seedConfig), /lot or serial number of an implant/);
  assert.throws(() => draftMaterial({ ...implant, noTraceReason: '' }, seedConfig), /why the lot/);
  assert.throws(() => draftMaterial({ ...implant, lot: 'L1', noTraceReason: 'Label unreadable' }, seedConfig), /Leave lot and serial empty/);
  assert.throws(() => draftMaterial({ ...implant, itemId: 'clip', size: '10' }, seedConfig), /implants only/);
  const recorded = draftMaterial({ ...implant, noTraceReason: 'Label unreadable', size: '10 × 15 cm' }, seedConfig);
  assert.deepEqual([recorded.noTraceReason, recorded.size, recorded.lot], ['Label unreadable', '10 × 15 cm', '']);

  const set = seedConfig.premedication[0], start = local('14:00');
  assert.deepEqual(premedicationItems(set, undefined, { start, now }).map(item => item.dueAt), [local('13:00'), local('13:00')], 'Unchanged: an hour before the start');
  const edited = premedicationItems(set, [{ text: 'Midazolam 3.75 mg orally', timing: 'on-call' }, { text: 'Paracetamol 1 g orally', timing: 'time', time: local('12:15') }], { start, now });
  assert.deepEqual(edited.map(item => [item.text, item.timing, item.dueAt]), [['Midazolam 3.75 mg orally', 'on-call', start], ['Paracetamol 1 g orally', 'time', local('12:15')]]);
  assert.throws(() => premedicationItems(set, [{ text: 'Midazolam', timing: 'plan' }], { start, now }), /each line/);
  assert.throws(() => premedicationItems(set, [{ text: 'A; B', timing: 'plan' }, { text: 'C', timing: 'plan' }], { start, now }), /semicolons/);
  assert.throws(() => premedicationItems(set, [{ text: 'A', timing: 'time', time: local('06:00') }, { text: 'C', timing: 'plan' }], { start, now }), /last hour/);

  const op = { patientId: 'P1', fields: { side: 'Left' }, preparation: { consent: {}, 'anaesthesia-consent': {} }, assessment: { signedAt: now, anticoagulant: 'Apixaban' } };
  const state = items => Object.fromEntries(items.map(item => [item.label, item.done]));
  assert.deepEqual(state(readiness(op)), { 'Consent for surgery': true, 'Anaesthesia consent': true, 'Operation site marked': false, 'Anaesthetist assigned': false, 'Anaesthesia assessment signed': true, 'Approved by anaesthetist': false, 'Fasting recorded': false, 'Timing of the last anticoagulant dose': false });
  const orders = [{ id: 'O1', patientId: 'P1', status: 'ordered', testIds: ['groupscreen'] }];
  const ready = state(readiness({ ...op, fields: { side: 'Not applicable' }, assessment: { signedAt: now, lastSolids: now } }, { record: { medications: [{ drugId: 'apixaban', status: 'Active' }] }, orders, labResults: [{ orderId: 'O1', status: 'Released' }] }));
  assert.equal('Operation site marked' in ready, false, 'No site to mark');
  assert.deepEqual([ready['Fasting recorded'], ready['Group and screen available'], ready['Timing of the last anticoagulant dose']], [true, true, false], 'An anticoagulant on the chart needs its last dose timed');
});

test('a specimen is corrected in place with a reason and its pathology order follows; removal stays for a row entered by mistake', async () => {
  const app = await fixture();
  try {
    const jaana = await app.as('demo-jaana'), route = action => `/operations/OP-SIM10/${action}`;
    let response = await jaana(route('specimens'), 'POST', { specimens: [{ site: 'Gallbladder', side: 'Not applicable', container: 'A1', material: 'Gallbladder' }, { site: 'Lymph node', side: 'Right', container: 'A2', material: 'Node' }], expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    const orderId = opOf(response).specimens[0].orderId;
    const correction = { container: 'A1', specimen: { site: 'Gallbladder and cystic duct', side: 'Not applicable', container: 'A1-B', material: 'Gallbladder' }, reason: 'Wrong container label', expectedVersion: 1 };
    assert.equal((await jaana(route('specimen-correct'), 'POST', { ...correction, reason: '' })).status, 400, 'A reason is required');
    assert.equal((await jaana(route('specimen-correct'), 'POST', { ...correction, specimen: { ...correction.specimen, container: 'A2' } })).status, 400, 'Containers stay unique');
    assert.equal((await jaana(route('specimen-correct'), 'POST', { ...correction, specimen: { site: 'Gallbladder', side: 'Not applicable', container: 'A1', material: 'Gallbladder' } })).status, 400, 'No changes');
    response = await jaana(route('specimen-correct'), 'POST', correction);
    assert.equal(response.status, 200, response.data.error);
    const specimen = opOf(response).specimens[0];
    assert.deepEqual([specimen.container, specimen.site, specimen.orderId, specimen.corrections[0].from.container, specimen.corrections[0].reason], ['A1-B', 'Gallbladder and cystic duct', orderId, 'A1', 'Wrong container label']);
    const order = response.data.orders.find(item => item.id === orderId);
    assert.equal(order.status, 'ordered', 'The pathology order is not cancelled');
    assert.deepEqual(order.surgicalSpecimen, correction.specimen);
    assert.equal(order.specimenCorrections[0].from.container, 'A1');
    assert.equal(response.data.orders.filter(item => item.surgicalSpecimen).length, 2, 'No new order');

    // Once sent to pathology the row can no longer be corrected here.
    assert.equal((await jaana(route('specimen-transfer'), 'POST', { container: 'A1-B', expectedVersion: 1 })).status, 200);
    assert.equal((await jaana(route('specimen-correct'), 'POST', { ...correction, container: 'A1-B', specimen: { ...correction.specimen, site: 'Gallbladder' } })).status, 409);
    assert.equal((await jaana(`/orders/${orderId}/surgical-specimen`, 'POST', { surgicalSpecimen: correction.specimen, reason: 'Late' })).status, 409, 'The order route checks the workflow too');
    response = await jaana(route('specimen-remove'), 'POST', { container: 'A2', expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(opOf(response).specimens.map(item => item.container), ['A1-B']);
  } finally { await app.close(); }
});

test('implant without a readable lot, edited premedication and the structured assessment through the API', async () => {
  const app = await fixture();
  try {
    const [jaana, liis] = [await app.as('demo-jaana'), await app.as('demo-liis')];
    let response = await jaana('/operations/OP-SIM10/material', 'POST', { source: 'manual', itemId: 'mesh', quantity: 1, lot: '', serial: '', expiry: null, size: '15 × 15 cm', noTraceReason: 'Label torn, unreadable', expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual((({ noTraceReason, size }) => ({ noTraceReason, size }))(opOf(response).materials.at(-1)), { noTraceReason: 'Label torn, unreadable', size: '15 × 15 cm' });

    // The waiting-list cholecystectomy (Requested, no start yet): the midazolam is halved and given on call to theatre.
    const lines = [{ text: 'Midazolam 3.75 mg orally', timing: 'on-call' }, { text: 'Paracetamol 1 g orally 1 hour before surgery', timing: 'plan' }];
    assert.equal((await liis('/operations/OP-MAYA-CHOLE/premedicate', 'POST', { setId: 'standard', items: lines.slice(0, 1), expectedVersion: 1 })).status, 400);
    response = await liis('/operations/OP-MAYA-CHOLE/premedicate', 'POST', { setId: 'standard', items: lines, expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    const ordered = opOf(response, 'OP-MAYA-CHOLE').premedication[0];
    assert.equal(ordered.lines, 'Midazolam 3.75 mg orally; Paracetamol 1 g orally 1 hour before surgery');
    assert.deepEqual(ordered.items.map(item => item.timing), ['on-call', 'plan']);
    assert.ok(response.data.tasks.some(task => task.label === 'Premedication' && task.body.startsWith('Midazolam 3.75 mg orally · On call to theatre')), 'The ward task carries the edited dose and timing');

    response = await liis('/operations/OP-SIM10/assess', 'POST', { asa: 'II', airway: 'II', plannedForm: 'ga-ett', plannedBlock: '', risks: '', recommendations: '', fields: {}, sign: true, mouthOpening: 'Less than 3 fingers', neckMovement: 'Fixed', dentition: '', lastSolids: local('00:00'), lastClear: local('06:00'), anticoagulant: 'Enoxaparin 40 mg', anticoagulantAt: local('07:00'), morningMedicines: 'Withhold metformin', expectedVersion: 2 });
    assert.equal(response.status, 200, response.data.error);
    const assessment = opOf(response).assessment;
    assert.deepEqual([assessment.mouthOpening, assessment.neckMovement, assessment.lastSolids, assessment.anticoagulantAt, assessment.morningMedicines, 'dentition' in assessment], ['Less than 3 fingers', 'Fixed', local('00:00'), local('07:00'), 'Withhold metformin', false]);
    assert.ok(assessment.signedAt);
  } finally { await app.close(); }
});
