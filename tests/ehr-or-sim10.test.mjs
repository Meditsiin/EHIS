// Operating room fixes from the SIM10 hospital simulation: concurrent documentation, timestamp corrections,
// actual times on checklists, recovery scores, specimen removal, implants outside the catalogue and the planned block.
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
import { seedConfig, seedOperations, draftAssessment, completionMissing } from '../ehr/or-icu.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051';
const local = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehr-or-sim10-'));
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
  // A case already in progress in operating room 1 this morning.
  const op = { ...structuredClone(seedOperations[1]), id: 'OP-SIM10', status: 'In progress', theatreId: 'OR1', start: local('08:30'), anaesthetistId: 'demo-liis', nurseId: 'demo-jaana', events: [], version: 1 };
  const db = new PostgresDatabase(databasePath);
  try { db.prepare('INSERT INTO operations (id,data) VALUES (?,?)').run(op.id, JSON.stringify(op)); } finally { db.close(); }
  return { as, async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}

test('shared model: planned block, completion requirements', () => {
  const base = { asa: 'II', airway: 'II', plannedForm: 'ga-ett', risks: '', recommendations: '', fields: {} };
  assert.equal(draftAssessment({ ...base, plannedBlock: 'block' }, { config: seedConfig, sign: true }).plannedBlock, 'block', 'General anaesthesia with a regional block');
  assert.throws(() => draftAssessment({ ...base, plannedBlock: 'ga-lma' }, { config: seedConfig, sign: true }), /regional technique/);
  assert.equal(draftAssessment(base, { config: seedConfig, sign: true }).plannedBlock, undefined);
  assert.deepEqual(completionMissing({ events: [], note: null, counts: null }), ['Patient out of operating room', 'Signed operation note']);
  assert.deepEqual(completionMissing({ events: [{ key: 'out-room', time: local('10:00') }], note: { signedAt: local('10:00') }, counts: { before: { swabs: 10 }, end: { swabs: 9 } } }), ['Explanation of the count discrepancy']);
  assert.ok(seedConfig.materials.some(item => item.kind === 'Implant' && /bipolar/i.test(item.label)), 'Cemented bipolar hemiarthroplasty implants are in the catalogue');
});

test('surgeon, anaesthetist and nurse document one case at the same time; timestamps are corrected with a reason', async () => {
  const app = await fixture();
  try {
    const [mart, liis, jaana] = [await app.as('demo-mart'), await app.as('demo-liis'), await app.as('demo-jaana')];
    const route = action => `/operations/OP-SIM10/${action}`, opOf = response => response.data.orIcu.operations.find(item => item.id === 'OP-SIM10');
    const ok = async (user, action, body) => { const response = await user(route(action), 'POST', { ...body, expectedVersion: 1 }); assert.equal(response.status, 200, `${action}: ${response.data.error}`); return opOf(response); };
    // All of them opened the case at version 1: adding to it is not refused by the other saves.
    await ok(jaana, 'event', { key: 'in-room', time: local('08:40') });
    await ok(liis, 'form', { formId: 'ga-ett', time: local('08:45') });
    await ok(liis, 'drug', { drug: 'Propofol', dose: 150, unit: 'mg', time: local('08:46') });
    await ok(mart, 'event', { key: 'incision', time: local('09:10') });
    let op = await ok(jaana, 'event', { key: 'closure', time: local('10:25') });
    assert.equal(op.anaesthesia.drugs.length, 1);
    assert.deepEqual(op.events.map(item => item.key), ['in-room', 'incision', 'closure']);
    // Replacing a section still needs the current version.
    const stale = await liis(route('assess'), 'POST', { asa: 'II', airway: 'II', plannedForm: 'ga-ett', plannedBlock: 'block', risks: '', recommendations: '', fields: {}, sign: false, expectedVersion: 1 });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.code, 'version_conflict');

    // Skin closure was recorded at the wrong time: corrected with a reason, the original kept.
    assert.equal((await jaana(route('event-correct'), 'POST', { key: 'closure', time: local('09:35'), reason: '', expectedVersion: 1 })).status, 400, 'A reason is required');
    assert.equal((await jaana(route('event-correct'), 'POST', { key: 'closure', time: local('11:30'), reason: 'Typo', expectedVersion: 1 })).status, 400, 'Not in the future');
    assert.equal((await jaana(route('event-correct'), 'POST', { key: 'out-room', time: local('09:35'), reason: 'Typo', expectedVersion: 1 })).status, 409, 'Only recorded timestamps');
    op = await ok(jaana, 'event-correct', { key: 'closure', time: local('09:35'), reason: 'Entered at the end of the case' });
    const closure = op.events.find(item => item.key === 'closure');
    assert.equal(closure.time, local('09:35'));
    assert.deepEqual([closure.corrections[0].from, closure.corrections[0].reason, closure.corrections[0].by], [local('10:25'), 'Entered at the end of the case', 'Jaana Ilves']);
    const history = (await mart(`/patients/${maya}/history`)).data.history;
    assert.ok(history.some(item => item.action === 'operation.event-correct' && item.before.events.some(event => event.key === 'closure' && event.time === local('10:25'))), 'The audit keeps the original time');

    // Checklist and preparation ticks take an optional actual time.
    op = await ok(jaana, 'checklist', { checklistId: 'who', item: 0, done: true, time: local('08:41') });
    assert.equal(op.checklists.who[0].time, local('08:41'));
    assert.ok(op.checklists.who[0].at);
    assert.equal((await jaana(route('checklist'), 'POST', { checklistId: 'who', item: 1, done: true, time: local('11:30'), expectedVersion: 1 })).status, 400, 'Not in the future');
    op = await ok(mart, 'prepare', { itemId: 'site', done: true, time: local('07:50') });
    assert.equal(op.preparation.site.time, local('07:50'));

    // Recovery: Aldrete score and PONV.
    await ok(jaana, 'event', { key: 'recovery-arrival', time: local('10:26') });
    op = await ok(jaana, 'sample', { phase: 'recovery', time: local('10:28'), values: { aldrete: 9, ponv: 1 } });
    assert.deepEqual(op.anaesthesia.samples.find(item => item.phase === 'recovery' && item.time === local('10:28')).values, { aldrete: 9, ponv: 1 });
    assert.equal((await jaana(route('sample'), 'POST', { phase: 'recovery', time: local('10:28'), values: { ponv: 3 }, expectedVersion: 1 })).status, 400);
  } finally { await app.close(); }
});

test('a specimen row is removed before transfer; an implant outside the catalogue is recorded with its serial number; the desired time is kept', async () => {
  const app = await fixture();
  try {
    const [andres, jaana] = [await app.as('demo-andres'), await app.as('demo-jaana')];
    const route = action => `/operations/OP-SIM10/${action}`, opOf = response => response.data.orIcu.operations.find(item => item.id === 'OP-SIM10');
    let response = await jaana(route('specimens'), 'POST', { specimens: [{ site: 'Gallbladder', side: 'Not applicable', container: 'A1', material: 'Gallbladder' }], expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    const orderId = opOf(response).specimens[0].orderId;
    response = await jaana(route('specimen-remove'), 'POST', { container: 'A1', expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(opOf(response).specimens, []);
    assert.equal(response.data.orders.find(item => item.id === orderId).status, 'cancelled', 'The pathology order goes with the row');
    assert.equal((await jaana(route('specimen-remove'), 'POST', { container: 'A1', expectedVersion: 1 })).status, 409);
    // LQ1 (sim11): a specimen for culture becomes a microbiology order, not histology in formalin.
    response = await jaana(route('specimens'), 'POST', { specimens: [{ site: 'Drain', side: 'Not applicable', container: 'M1', material: 'Pus', examination: 'culture' }], expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.orders.find(item => item.id === opOf(response).specimens.at(-1).orderId).testIds, ['culture']);
    assert.equal((await jaana(route('specimens'), 'POST', { specimens: [{ site: 'Drain', side: 'Not applicable', container: 'M2', material: 'Pus', examination: 'cytology' }], expectedVersion: 1 })).status, 400);

    const implant = { source: 'manual', itemId: 'other', label: 'Bipolar head 48 mm (loan set)', quantity: 1, lot: '', serial: 'BH-48-0091', expiry: null };
    assert.equal((await jaana(route('material'), 'POST', { ...implant, serial: '', expectedVersion: 1 })).status, 400, 'Lot or serial number required');
    assert.equal((await jaana(route('material'), 'POST', { ...implant, itemId: 'mesh', expectedVersion: 1 })).status, 400, 'A name only for an implant outside the catalogue');
    response = await jaana(route('material'), 'POST', { ...implant, expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual((({ label, kind, serial, itemId }) => ({ label, kind, serial, itemId }))(opOf(response).materials.at(-1)), { label: 'Bipolar head 48 mm (loan set)', kind: 'Implant', serial: 'BH-48-0091', itemId: null });

    const request = { patientId: leo, encounterId: 'current', priority: 'Elective', urgency: null, serviceId: 'hip-hemi', surgeonId: 'demo-mart', desiredDate: '2026-12-05', desiredTime: '13:30', indication: 'Femoral neck fracture', isolation: false, diagnosisCode: null, fields: {} };
    assert.equal((await andres('/operations', 'POST', { ...request, desiredTime: '25:00' })).status, 400);
    response = await andres('/operations', 'POST', request);
    assert.equal(response.status, 200, response.data.error);
    const requested = response.data.orIcu.operations.at(-1);
    assert.equal(requested.desiredTime, '13:30');
    const { orderedAt, plannedAt, desiredAt } = response.data.records.find(item => item.patient.id === leo).events.find(item => item.id === `operation-${requested.id}`);
    assert.deepEqual([orderedAt, plannedAt, Date.parse(desiredAt)], [requested.requestedAt, null, Date.parse('2026-12-05T13:30:00+02:00')], 'The chart tells the requested time from a plan');
  } finally { await app.close(); }
});
