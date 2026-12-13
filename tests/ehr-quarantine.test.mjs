import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';

const outside = '/patients/DEMO-2048/outside-records', request = { reason: { kind: 'consultation' } };
const note = body => ({ patientId: 'DEMO-2048', encounterId: 'current', kind: 'clinical', body });
const isolation = peer => '/admin/sync/peers/' + peer.id + '/quarantine';
const clearance = peer => '/admin/sync/peers/' + peer.id + '/clearance';

async function hospital(t, code) {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-quarantine-'));
  const databasePath = path.join(directory, 'ehr');
  let api = createEhrApi({ databasePath });
  const traffic = [];
  const server = http.createServer(async (req, res) => {
    if (req.url.startsWith('/api/ehr/sync/')) traffic.push(req.url);
    if (!await api.handle(req, res)) res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    api.close();
    await rm(directory, { recursive: true, force: true });
  });
  const url = 'http://127.0.0.1:' + server.address().port;
  const headers = { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician' };
  const admin = async (route, body, expected = 200) => {
    const response = await fetch(url + '/api/ehr' + route, { headers, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
    const result = await response.text();
    assert.equal(response.status, expected, code + ' ' + route + ' ' + result.slice(0, 250));
    if (route === '/session') headers.Cookie = response.headers.get('set-cookie').split(';')[0];
    return JSON.parse(result);
  };
  await admin('/session', { userId: 'demo-andres', password: demoPassword });
  await admin('/patients/DEMO-2048/access', { reason: { kind: 'treatment' } });
  const member = (action, body) => admin('/admin/sync/membership/' + action, body);
  const details = { name: 'Hospital ' + code, registryCode: code, licence: 'TEST-' + code, level: code === 'C' ? 'Regional hospital' : 'General hospital', url };
  const application = await member('request', details);
  const peer = async other => (await admin('/admin/sync')).peers.find(item => item.id === other.id);
  return { admin, id: application.member.id, details, member, application, traffic, peer, pull: () => api.ops.runJob('sync'),
    restart() { api.close(); api = createEhrApi({ databasePath }); } };
}

async function review(site, action) {
  const incident = (await site.admin('/admin/hospital-incidents')).incidents[0];
  const record = (action, details) => site.admin('/admin/hospital-incidents/' + incident.id, { action, reference: 'TEST-' + action, ...details });
  for (const contact of incident.contacts) {
    await record('notify', { contactId: contact.id });
    await record('acknowledge', { contactId: contact.id });
  }
  await record('review');
  await record(action);
  return record;
}

test('A and B independently isolate their regional hospital, keep exchanging records and review the new identity', async t => {
  const c = await hospital(t, 'C'), a = await hospital(t, 'A'), b = await hospital(t, 'B');
  const { genesis } = await c.member('bootstrap', { hospital: c.details, evidence: 'Test network' });
  const via = site => ({ id: site.id, url: site.details.url, genesis });
  const proposal = site => ({ action: 'add', request: site.application, evidence: 'Test enrolment' });
  await c.member('propose', proposal(a));
  await a.member('join', via(c));
  const { pending } = await c.member('propose', proposal(b));
  await a.pull();
  await a.member('approve', { hash: pending[0].hash });
  await c.pull();
  await b.member('join', via(c));
  await c.pull();
  await a.pull();
  await b.pull();
  // A core relay can still be healthy when one of the general hospitals is offline.
  // Skip updates attributed to B while it is isolated, then catch up after clearance.
  await a.admin(isolation(b), { reference: 'Temporary hold' });
  const patient = { name: 'Fictional example', personalCode: '38001085718', contact: { address: null, phone: null, email: null, nextOfKin: null } };
  const local = await a.admin('/patients', patient);
  await a.admin('/patients/' + local.registeredPatientId + '/access', { reason: { kind: 'treatment' } });
  await b.admin('/patients', patient);
  const known = async () => (await a.admin('/patients/' + local.registeredPatientId + '/outside-records?overview=1')).holders;
  await c.pull();
  await a.pull();
  assert.deepEqual(await known(), []);
  await review(a, 'dismiss');
  await a.admin(clearance(b), { reference: 'Resumed', quarantinedAt: (await a.peer(b)).quarantine.at });
  await a.pull();
  assert.deepEqual((await known()).map(holder => holder.id), [b.id]);

  await c.admin('/notes', note('Before isolation.'));
  const cached = await a.admin(outside, request);
  assert.ok(cached.rows.some(row => row.origin === c.id && row.data.body === 'Before isolation.'), JSON.stringify(cached.results));
  await a.admin(isolation(c), { reference: 'Case A' });
  assert.equal((await b.peer(c)).quarantined, false);
  await b.admin(isolation(c), { reference: 'Case B' });
  const count = c.traffic.length;
  a.restart();
  await a.admin('/notes', note('Local care continues.'));
  await c.admin('/notes', note('After isolation.'));
  assert.equal((await a.peer(c)).quarantine.reference, 'Case A');
  await a.pull();
  await b.pull();
  assert.equal((await a.admin('/admin/sync')).routing.mode, 'everyone');
  for (const [site, healthy] of [[a, b], [b, a]]) {
    const response = await site.admin(outside, request);
    assert.equal(response.results.find(item => item.id === c.id).status, 'quarantined');
    assert.equal(response.results.find(item => item.id === healthy.id).status, 'received');
    if (site === b) assert.ok(response.rows.some(row => row.origin === a.id && row.data.body === 'Local care continues.'));
    const backups = await site.admin('/admin/sync/backups');
    assert.deepEqual(backups.partners.map(item => item.id), [healthy.id]);
  }
  assert.equal(c.traffic.length, count, 'No requests to the isolated regional hospital');
  const view = await a.admin(outside);
  assert.deepEqual(view.rows.filter(row => row.origin === c.id), cached.rows.filter(row => row.origin === c.id));
  assert.equal(view.sources.find(item => item.id === c.id).quarantined, true);
  assert.ok((await c.admin(outside, request)).results.every(item => item.status === 'unreachable'));
  assert.ok((await c.admin('/admin/sync/backups')).partners.every(item => item.error));
  const approve = await review(a, 'confirm');
  const old = await a.peer(c);
  await a.admin(clearance(c), { reference: 'Original identity', quarantinedAt: old.quarantine.at }, 409);

  const next = await hospital(t, 'C');
  const replacement = await a.member('propose', { action: 'replace', request: next.application, target: c.id, evidence: 'Test replacement' });
  await b.pull();
  await b.member('approve', { hash: replacement.pending[0].hash });
  await a.pull();
  assert.equal((await a.peer(next)).quarantine.originalPeerId, c.id, 'A signed roster cannot clear a local decision');
  await approve('recover', { replacementId: next.id });
  await approve('approve', { replacementId: next.id });
  assert.equal((await a.peer(next)).quarantined, false);
  assert.equal((await b.peer(next)).quarantined, true, 'Other sites retain independent decisions');
  await next.member('join', via(a));
  assert.equal((await next.peer(a)).quarantined, false);
});

test('manual pair isolation survives clinical restore, suspends backups and requires review for a false alarm', async t => {
  const prior = process.env.EHR_LOCATOR_KEY;
  process.env.EHR_LOCATOR_KEY = 'local-configuration-for-two-fictional-hospitals';
  t.after(() => { if (prior === undefined) delete process.env.EHR_LOCATOR_KEY; else process.env.EHR_LOCATOR_KEY = prior; });
  const a = await hospital(t, 'A'), b = await hospital(t, 'B');
  const { result } = await a.admin('/ops/backups', {});
  const pair = site => ({ id: site.id, url: site.details.url, name: site.details.name });
  await a.admin('/admin/sync/peers', pair(b));
  await b.admin('/admin/sync/peers', pair(a));
  await a.admin(isolation(b), { reference: ' ' }, 400);
  await a.admin(isolation(b), { reference: 'Test incident' });
  const quarantinedAt = (await a.peer(b)).quarantine.at;
  const decision = { reference: 'Cleared', quarantinedAt };
  await a.admin(isolation(b), { reference: 'Duplicate' }, 409);
  await a.admin(clearance(b), decision, 409);
  const count = b.traffic.length;
  await a.admin('/ops/backups/' + result.name + '/restore', { confirm: result.name });
  await a.admin('/ops/backups', {});
  await a.admin('/admin/sync/backups', { peer: b.id, name: result.name }, 403);
  await a.admin('/admin/sync/peers', pair(b), 403);
  await a.pull();
  assert.equal(b.traffic.length, count);
  assert.equal((await a.peer(b)).quarantine.at, quarantinedAt);
  await review(a, 'dismiss');
  await a.admin(clearance(b), { ...decision, quarantinedAt: quarantinedAt - 1 }, 409);
  await a.admin(clearance(b), decision);
  assert.equal((await a.peer(b)).quarantined, false);
  await a.pull();
  assert.ok(b.traffic.length > count);
  assert.equal((await a.admin(outside, request)).results[0].status, 'received');
});

test('startup hold keeps an enrolled site local through charting and recovery until it restarts', async t => {
  const a = await hospital(t, 'A'), b = await hospital(t, 'B');
  const { genesis } = await a.member('bootstrap', { hospital: a.details, evidence: 'Fictional network' });
  await a.member('propose', { action: 'add', request: b.application, evidence: 'Test admission' });
  await b.member('join', { genesis, id: a.id, url: a.details.url });
  await b.admin('/notes', note('Cached partner entry.'));
  await a.pull();
  await a.admin(outside, request);
  const prior = process.env.EHR_EXCHANGE_HOLD;
  try {
    process.env.EHR_EXCHANGE_HOLD = '1';
    a.restart();
  } finally {
    if (prior === undefined) delete process.env.EHR_EXCHANGE_HOLD;
    else process.env.EHR_EXCHANGE_HOLD = prior;
  }
  const calls = b.traffic.length;
  assert.equal((await a.admin('/admin/sync')).exchangeHeld, true);
  assert.equal((await a.admin('/admin/sync/membership')).members.length, 2);
  assert.equal(await a.pull(), 'Hospital exchange is on hold.');
  assert.equal((await a.admin(outside + '?overview=1')).exchangeHeld, true);
  const local = await a.admin(outside + '?review=1');
  assert.equal(local.exchangeHeld, true);
  assert.ok(local.rows.some(row => row.data.body === 'Cached partner entry.'));
  await a.admin(outside, request, 503);
  await a.admin('/admin/sync/backups', undefined, 503);
  await a.admin('/sync/identity', undefined, 503);
  await a.admin('/notes', note('Local note during recovery.'));
  const { result } = await a.admin('/ops/backups', {});
  await a.admin('/admin/sync/backups', { peer: b.id, name: result.name }, 503);
  await a.admin('/ops/backups/' + result.name + '/restore', { confirm: result.name });
  assert.equal(b.traffic.length, calls, 'No requests to another installation during hold');
  await b.pull();
  assert.match((await b.peer(a)).lastError, /503/);
  await a.admin(isolation(b), { reference: 'Case before reconnection' });
  a.restart();
  assert.equal((await a.admin('/admin/sync')).exchangeHeld, false);
  assert.equal((await a.peer(b)).quarantined, true);
  assert.equal((await a.admin('/sync/identity')).id, a.id);
});
