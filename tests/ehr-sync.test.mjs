import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { sharedTables, chainHash } from '../server/ehr-sync.mjs';
import { generateData } from '../scripts/ehr-generate.mjs';

test('maintenance retires old payloads while retaining signed heads and protecting pending subscriptions', async () => {
  const app = await fixture();
  try {
    const { db } = app;
    for (const id of ['one', 'two', 'held']) app.put('vitals', id, vitals(id, 74));
    db.exec("UPDATE sync_events SET at='2020-01-01T00:00:00.000Z' WHERE tbl='vitals' AND hash IS NULL");
    db.prepare("INSERT INTO sync_subscriptions VALUES ('peer','in','two',?)").run(JSON.stringify({ fromSeq: 0, until: Date.now() + 60000 }));
    db.exec("INSERT INTO retention_decisions VALUES ('held','e','hold')");
    await app.admin('/workspace');
    const before = await app.check();
    assert.equal(before.intact, true);
    assert.equal(app.api.ops.maintenance().syncPayloads, 1);
    assert.deepEqual(await app.check(), before);
    assert.equal(db.prepare("SELECT count(*) AS n FROM sync_events WHERE tbl='retired' AND patient_id='' AND key='[]' AND data IS NULL").get().n, 1);
    db.exec("UPDATE sync_subscriptions SET data=jsonb_set(data::jsonb,'{until}',to_jsonb(1))::text; DELETE FROM retention_decisions");
    assert.equal(app.api.ops.maintenance().syncPayloads, 2);
    assert.deepEqual(await app.check(), before);
    app.put('vitals', 'new', vitals('one', 76));
    await app.admin('/workspace');
    assert.equal((await app.check()).intact, true);
    assert.equal(app.api.ops.maintenance().syncPayloads, 0);
  } finally { await app.close(); }
});

const vitals = (patientId, heartRate) => ({ patientId, time: 1, by: 'Test', values: { heartRate } });
async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-sync-'));
  const databasePath = path.join(directory, 'ehr');
  let api = createEhrApi({ databasePath });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  // Creating another hospital or restoring the demo can block this test process.
  // Match the server's idle limit so the next request can reuse the connection.
  server.keepAliveTimeout = 65000;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}/api/ehr`, headers = { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician' };
  const session = await fetch(origin + '/session', { method: 'POST', headers, body: JSON.stringify({ userId: 'demo-andres', password: demoPassword }) });
  // Requests as an administrator. Every request also seals the events written before it.
  const admin = async (route, body, method = body ? 'POST' : 'GET') => {
    const response = await fetch(origin + route, { method, headers: { ...headers, Cookie: session.headers.get('set-cookie').split(';')[0] }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await response.text();
    assert.equal(response.status, 200, text);
    return JSON.parse(text);
  };
  // A second connection, as an import script would use: the triggers are plain SQL, so its writes are logged too.
  const db = new PostgresDatabase(databasePath);
  return {
    get api() { return api; }, db, admin, databasePath, base: `http://127.0.0.1:${server.address().port}`,
    restart() { api.close(); api = createEhrApi({ databasePath }); },
    // The hospital stops answering, as when its server or its network is down.
    down: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
    put: (table, id, data) => db.prepare(`INSERT INTO ${table}(id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data`).run(id, JSON.stringify({ id, ...data })),
    // The seeded patients' locator entries are in the log from the start; events() lists everything else.
    events: () => db.prepare("SELECT epoch, tbl, key, patient_id AS patient, data FROM sync_events WHERE tbl <> 'locator' ORDER BY seq").all().map(row => ({ ...row, data: row.data && JSON.parse(row.data) })),
    located: () => db.prepare("SELECT epoch, key, patient_id AS patient, data FROM sync_events WHERE tbl = 'locator' ORDER BY seq").all().map(row => ({ ...row })),
    state: () => ({ ...db.prepare('SELECT epoch, paused FROM sync_state').get() }),
    check: async () => (await admin('/admin/audit/verify')).sync_events,
    async close() { db.close(); await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); },
  };
}

test('membership is majority signed, survives restore and governs the locator, revocation and replacement', async t => {
  const sites = [];
  async function hospital(code) {
    const h = await fixture();
    sites.push(h);
    const details = { name: 'Hospital ' + code, registryCode: code, licence: 'L-' + code, level: code === 'C' ? 'General hospital' : 'Regional hospital', url: h.base };
    const member = (action = '', body) => h.admin('/admin/sync/membership' + action, body);
    await assert.rejects(member('/request', { ...details, level: 'University hospital' }), /hospital level/);
    const request = await member('/request', details);
    return Object.assign(h, { details, member, request, id: request.member.id, pull: () => h.api.ops.runJob('sync'),
      identity: async () => (await h.admin('/admin/sync')).identity,
      propose: body => member('/propose', { ...body, evidence: 'Reviewed test agreement 42' }),
      approve: hash => member('/approve', { hash }) });
  }
  t.after(async () => { for (const h of sites) await h.close(); });
  const a = await hospital('A'), b = await hospital('B'), c = await hospital('C');
  // More than one locator page, including patients present before enrolment.
  generateData(a.db, { patients: 550, encountersPerPatient: 0 });
  const { genesis, height } = await a.member('/bootstrap', { hospital: a.details, evidence: 'Founding agreement' });
  assert.equal(height, 1);
  assert.equal((await a.member()).members[0].level, 'Regional hospital', 'The signed member list carries the level');
  const via =site => ({ genesis, id: site.id, url: site.base });
  assert.equal((await fetch(a.base + '/api/ehr/admin/sync/membership')).status, 401);
  await assert.rejects(a.admin('/admin/sync/peers', b.details), /signed member list/);
  await assert.rejects(a.propose({ action: 'add', request: { ...b.request, member: { ...b.request.member, licence: 'changed' } } }), /not signed/);
  assert.equal((await a.propose({ action: 'add', request: b.request })).height, 2);
  await assert.rejects(b.member('/join', { ...via(a), genesis: '0'.repeat(64) }), /does not match/);
  assert.equal((await b.member()).height, 0);
  assert.equal((await b.member('/join', via(a))).height, 2);
  const firstKey = (await a.identity()).locatorKey;
  assert.equal((await b.identity()).locatorKey, firstKey);
  b.restart();
  assert.equal((await b.identity()).locatorKey, firstKey, 'B reopens its envelope at startup');
  const backup = (await a.admin('/ops/backups', {})).result;
  const pending = await a.propose({ action: 'add', request: c.request });
  assert.equal(pending.height, 2);
  assert.equal(pending.pending[0].approvals.length, 1);
  await assert.rejects(c.member('/join', via(a)), /403/);
  await a.admin(`/ops/backups/${backup.name}/restore`, { confirm: backup.name });
  await assert.rejects(a.propose({ action: 'remove', target: b.id }), /already voted/);
  await b.pull();
  const hash = pending.pending[0].hash;
  assert.equal((await b.member()).pending[0].hash, hash);
  await assert.rejects(b.approve('0'.repeat(64)), /No such pending/);
  assert.equal((await b.approve(hash)).height, 3);
  // Even the trusted contact's signed transport response is insufficient without
  // a majority of distinct member signatures on the exact change.
  const committed = b.db.prepare('SELECT entry FROM sync_membership WHERE height=3').get().entry;
  const write = b.db.prepare('UPDATE sync_membership SET entry=? WHERE height=3');
  const entry = JSON.parse(committed);
  write.run(JSON.stringify({ ...entry, votes: entry.votes.slice(0, 1) }));
  await assert.rejects(c.member('/join', via(b)), /lacks a majority/);
  write.run(JSON.stringify({ ...entry, votes: [entry.votes[0], entry.votes[0]] }));
  await assert.rejects(c.member('/join', via(b)), /Invalid membership vote/);
  write.run(JSON.stringify({ ...entry, change: { ...entry.change, evidence: 'altered' } }));
  await assert.rejects(c.member('/join', via(b)), /Invalid membership vote/);
  assert.equal((await c.member()).height, 0);
  write.run(committed);
  await c.member('/join', via(b));
  await a.pull();
  assert.equal((await a.member()).head, (await c.member()).head);
  assert.equal((await c.identity()).locatorKey, firstKey);
  const minute = () => Math.floor(Date.now() / 60000);
  const start = minute(), cached = c.api.workspace();
  assert.doesNotMatch(await c.pull(), /not reached/, JSON.stringify((await c.admin('/admin/sync')).peers));
  const count = (site, id) => site.db.prepare('SELECT count(*) AS n FROM locator WHERE hospital=?').get(id).n;
  assert.ok(count(a, '') > 500);
  assert.equal(count(c, a.id), count(a, ''));
  if (minute() === start) assert.ok(cached === c.api.workspace(), 'Copying membership and locator pages leaves the patient workspace cached');
  const patient = 'DEMO-2048';
  await c.admin('/patients/' + patient + '/access', { reason: { kind: 'treatment' } });
  await c.admin('/patients/' + patient + '/outside-records', { reason: { kind: 'consultation' } });
  assert.ok(a.db.prepare('SELECT 1 FROM sync_subscriptions WHERE peer=?').get(c.id));
  const removal = await a.propose({ action: 'remove', target: c.id });
  await b.pull();
  await b.approve(removal.pending[0].hash);
  await a.pull();
  const rotated = (await b.identity()).locatorKey;
  assert.notEqual(rotated, firstKey);
  assert.equal((await a.identity()).locatorKey, rotated);
  assert.equal(a.db.prepare('SELECT 1 FROM sync_subscriptions WHERE peer=?').get(c.id), undefined);
  assert.equal(a.db.prepare('SELECT 1 FROM locator WHERE hospital=?').get(c.id), undefined);
  const refused = await fetch(a.base + '/api/ehr/sync/events', { headers: { 'X-EHIS-Peer': c.id } });
  assert.equal(refused.status, 403);
  await c.pull();
  assert.equal((await c.member()).active, false);
  assert.deepEqual((await c.admin('/admin/sync')).peers, []);
  await b.pull();
  assert.ok(b.db.prepare('SELECT 1 FROM locator WHERE hospital=?').get(a.id), 'Remaining members rebuilt their indexes');
  await a.admin(`/ops/backups/${backup.name}/restore`, { confirm: backup.name });
  assert.equal((await a.member()).height, 4, 'Restore cannot rewind trust');
  const replacement = await hospital('B');
  const replace = await a.propose({ action: 'replace', target: b.id, request: replacement.request });
  await b.pull();
  await b.approve(replace.pending[0].hash);
  await a.pull();
  assert.deepEqual((await a.admin('/admin/sync')).peers.map(p => p.id), [replacement.id]);
  await replacement.member('/join', via(a));
  assert.equal((await replacement.identity()).locatorKey, (await a.identity()).locatorKey);
  assert.notEqual((await a.identity()).locatorKey, rotated);
});

test('core routing: general hospitals learn the locator from the regional hospital, and ask every member when it is down', async t => {
  const sites = [];
  async function hospital(code, level) {
    const h = await fixture();
    sites.push(h);
    const member = (action = '', body) => h.admin('/admin/sync/membership' + action, body);
    const details = { name: 'Hospital ' + code, registryCode: code, licence: 'L-' + code, level, url: h.base }, request = await member('/request', details);
    const sync = async () => await h.admin('/admin/sync');
    return Object.assign(h, { details, member, request, id: request.member.id, pull: () => h.api.ops.runJob('sync'), sync,
      // When this hospital last pulled from another one itself, or undefined when it never did.
      pulledFrom: async other => (await sync()).peers.find(peer => peer.id === other.id).lastPullAt,
      registered: async body => { await h.admin('/patients', body); const { id } = h.db.prepare("SELECT id FROM patients WHERE ehr_text(data,'$.personalCode')=?").get(body.personalCode); await h.admin(`/patients/${id}/access`, { reason: { kind: 'treatment' } }); return id; },
      holders: async id => (await h.admin(`/patients/${id}/outside-records`)).holders.map(holder => holder.name) });
  }
  t.after(async () => { for (const h of sites) await h.close(); });
  const a = await hospital('A', 'Regional hospital'), b = await hospital('B', 'General hospital'), c = await hospital('C', 'General hospital');
  const { genesis } = await a.member('/bootstrap', { hospital: a.details, evidence: 'Founding agreement' });
  const via = site => ({ genesis, id: site.id, url: site.base });
  await a.member('/propose', { action: 'add', request: b.request, evidence: 'Decision 1' });
  await b.member('/join', via(a));
  // One core hospital does not decide alone (that rule starts at three), so A and B both sign C's admission.
  const admission = await a.member('/propose', { action: 'add', request: c.request, evidence: 'Decision 2' });
  assert.deepEqual([admission.height, admission.required, admission.voters.length], [2, 2, 2]);
  await b.pull();
  await b.member('/approve', { hash: admission.pending[0].hash });
  await a.pull();
  await c.member('/join', via(a));
  await b.pull();
  assert.deepEqual((await c.sync()).peers.map(peer => peer.level).sort(), ['General hospital', 'Regional hospital'], 'Every member is known with its level');

  const person = (name, personalCode) => ({ name, personalCode, contact: { address: null, phone: null, email: null, nextOfKin: null } });
  const first = person('First Patient', '38001085718'), second = person('Second Patient', '49403136515');
  // Hospitals B and C both treat the first patient. Neither general hospital asks the other: the regional hospital pulls
  // from both and passes their entries on.
  const firstAtB = await b.registered(first), firstAtC = await c.registered(first);
  await a.pull();
  assert.match(await b.pull(), /^\d+ events received\.$/);
  await c.pull();
  assert.equal((await b.sync()).routing.mode, 'core');
  assert.equal((await a.sync()).routing.mode, 'everyone', 'The regional hospital pulls from every member');
  assert.deepEqual(await b.holders(firstAtB), ['Hospital C']);
  assert.deepEqual(await c.holders(firstAtC), ['Hospital B']);
  assert.equal(await b.pulledFrom(c), undefined, 'B never asked C');
  assert.equal(await c.pulledFrom(b), undefined, 'C never asked B');
  assert.ok(a.db.prepare("SELECT count(*) AS n FROM sync_events WHERE tbl='locator' AND jsonb_array_length(key::jsonb)=4").get().n > 0, 'The regional hospital passes entries on in its own signed log');
  assert.equal(b.db.prepare("SELECT count(*) AS n FROM sync_events WHERE tbl='locator' AND jsonb_array_length(key::jsonb)>1").get().n, 0, 'A general hospital passes nothing on');
  assert.equal((await a.check()).intact, true);

  // A later entry and a withdrawn one travel the same way.
  const secondAtC = await c.registered(second), secondAtB = await b.registered(second);
  await a.pull(); await b.pull();
  assert.deepEqual(await b.holders(secondAtB), ['Hospital C']);
  c.db.prepare('DELETE FROM patients WHERE id=?').run(secondAtC);
  await c.check(); await c.check(); // the first request seals the patient's removal and withdraws the entry, the second seals that
  await a.pull(); await b.pull();
  assert.deepEqual(await b.holders(secondAtB), [], 'A withdrawn entry is withdrawn everywhere');
  assert.equal(await b.pulledFrom(c), undefined);
  // Entries about one hospital can arrive from several hospitals in any order: an older withdrawal that arrives late
  // does not remove an entry published after it.
  const { token } = b.db.prepare('SELECT token FROM locator WHERE hospital=?').get(c.id), entriesOfC = b.db.prepare('SELECT count(*) AS n FROM locator WHERE hospital=?');
  const before = entriesOfC.get(c.id).n;
  a.db.prepare("INSERT INTO sync_events(epoch,tbl,key,patient_id,data) SELECT epoch,'locator',json_build_array(?::text,?::text,0,0)::text,'',NULL FROM sync_state").run(token, c.id);
  await a.check();
  assert.match(await b.pull(), /^1 events received\.$/);
  assert.equal(entriesOfC.get(c.id).n, before);

  // The records themselves travel directly between the two general hospitals, and changes follow by pull from the holder.
  const received = await b.admin(`/patients/${firstAtB}/outside-records`, { reason: { kind: 'consultation' } });
  assert.deepEqual(received.results.map(result => [result.name, result.status]), [['Hospital C', 'received']]);
  c.put('vitals', 'V1', vitals(firstAtC, 70));
  await c.check();
  await b.pull();
  assert.ok((await b.admin(`/patients/${firstAtB}/outside-records`)).rows.some(row => row.table === 'vitals'));
  assert.ok(await b.pulledFrom(c) > 0, 'B pulls from C only now that it follows a patient there');

  // The regional hospital goes down: C asks every member itself, as before core routing, and still learns what B publishes.
  await a.down();
  const third = person('Third Patient', '39912310174');
  await b.registered(third);
  const thirdAtC = await c.registered(third);
  assert.match(await c.pull(), /1 hospitals not reached; no core hospital answered, so every hospital was asked\.$/);
  assert.equal((await c.sync()).routing.mode, 'fallback');
  assert.ok(await c.pulledFrom(b) > 0);
  assert.deepEqual(await c.holders(thirdAtC), ['Hospital B']);
  assert.deepEqual(await c.holders(firstAtC), ['Hospital B'], 'What the regional hospital passed on earlier is kept');
});

test('three core hospitals admit members, a removal also needs most of all members, and a hospital leaves on its own signature', async t => {
  const sites = [];
  async function hospital(code, level) {
    const h = await fixture();
    sites.push(h);
    const member = (action = '', body) => h.admin('/admin/sync/membership' + action, body);
    const details = { name: 'Hospital ' + code, registryCode: code, licence: 'L-' + code, level, url: h.base }, request = await member('/request', details);
    return Object.assign(h, { details, member, request, id: request.member.id, pull: () => h.api.ops.runJob('sync'),
      propose: body => member('/propose', { ...body, evidence: 'Decision ' + code }), approve: hash => member('/approve', { hash }) });
  }
  t.after(async () => { for (const h of sites) await h.close(); });
  const a = await hospital('A', 'Regional hospital'), b = await hospital('B', 'Central hospital'), c = await hospital('C', 'Central hospital');
  const d = await hospital('D', 'General hospital'), e = await hospital('E', 'General hospital');
  const { genesis } = await a.member('/bootstrap', { hospital: a.details, evidence: 'Founding agreement' });
  // A proposes, B signs too, A learns the outcome and the new hospital joins.
  const admit = async site => {
    const { pending } = await a.propose({ action: 'add', request: site.request });
    if (pending.length) { await b.pull(); await b.approve(pending[0].hash); await a.pull(); }
    await site.member('/join', { genesis, id: a.id, url: a.base });
  };
  await admit(b); await admit(c); await admit(d); await admit(e);
  await c.pull(); await d.pull();
  const list = await d.member();
  assert.deepEqual([list.height, list.voters.sort(), list.required, list.requiredOfAll], [5, [a.id, b.id, c.id].sort(), 2, 3]);
  // Admissions: two of the three core hospitals decided D and E above, and a general hospital has no vote on them.
  await assert.rejects(d.propose({ action: 'add', request: e.request }), /regional or central hospital votes on admitting/);

  // Removal: two core hospitals are a majority of the core but not of the five members, so E stays until D signs too.
  const removal = (await a.propose({ action: 'remove', target: e.id })).pending[0].hash;
  await b.pull();
  const undecided = await b.approve(removal);
  assert.deepEqual([undecided.height, undecided.pending[0].approvals.length], [5, 2]);
  await d.pull();
  assert.equal((await d.approve(removal)).height, 6);
  await a.pull(); await c.pull();
  assert.equal((await c.member()).height, 6);

  // Leaving: D cannot draft its own removal, because the draft carries the next locator key. One member drafts it,
  // and D's signature decides it without a majority of anyone.
  await assert.rejects(d.propose({ action: 'remove', target: d.id }), /Ask another member/);
  const leave = (await c.propose({ action: 'remove', target: d.id })).pending[0].hash;
  await d.pull();
  const left = await d.approve(leave);
  assert.deepEqual([left.height, left.active], [7, false]);
  await c.pull();
  const after = await c.member();
  assert.deepEqual([after.height, after.members.map(member => member.name).sort()], [7, ['Hospital A', 'Hospital B', 'Hospital C']]);
});

test('a member list with fewer than three regional or central hospitals is decided by all its members', async t => {
  const sites = [];
  async function hospital(code) {
    const h = await fixture();
    sites.push(h);
    const member = (action = '', body) => h.admin('/admin/sync/membership' + action, body);
    const details = { name: 'Hospital ' + code, registryCode: code, licence: 'L-' + code, level: 'General hospital', url: h.base };
    return Object.assign(h, { details, member, request: await member('/request', details) });
  }
  t.after(async () => { for (const h of sites) await h.close(); });
  const a = await hospital('A'), b = await hospital('B');
  const { genesis } = await a.member('/bootstrap', { hospital: a.details, evidence: 'Founding agreement' });
  assert.equal((await a.member('/propose', { action: 'add', request: b.request, evidence: 'Decision 1' })).height, 2);
  await b.member('/join', { genesis, id: a.request.member.id, url: a.base });
  // Both must sign the next change: one vote leaves it pending.
  const proposed = await b.member('/propose', { action: 'remove', target: a.request.member.id, evidence: 'Decision 2' });
  assert.deepEqual([proposed.height, proposed.required, proposed.voters.length, proposed.pending[0].approvals.length], [2, 2, 2, 1]);
});

test('changes to shared clinical rows are logged for sharing, and a bulk rewrite starts a new epoch', async () => {
  const { db, admin, put, events, located, state, check, close } = await fixture();
  try {
    // The patients this hospital has are published at start as locator entries: a token, no patient id, no content.
    const published = located();
    assert.ok(published.length > 0 && published.every(entry => entry.epoch === 1 && /^\["[a-f0-9]{64}"\]$/.test(entry.key) && entry.patient === '' && entry.data === '{}'));
    assert.equal(new Set(published.map(entry => entry.key)).size, published.length);
    put('vitals', 'V1', { patientId: 'NOBODY-1', pulse: 70 });
    assert.deepEqual(events(), [{ epoch: 1, tbl: 'vitals', key: '["V1"]', patient: 'NOBODY-1', data: { id: 'V1', patientId: 'NOBODY-1', pulse: 70 } }]);
    put('vitals', 'V1', { patientId: 'NOBODY-1', pulse: 70 });
    assert.equal(events().length, 1, 'Saving the same content again logs nothing');
    put('vitals', 'V1', { patientId: 'NOBODY-1', pulse: 80 });
    assert.equal(events().at(-1).data.pulse, 80);

    // A row that moves to another patient (a patient merge) leaves the first patient and arrives at the second.
    put('vitals', 'V1', { patientId: 'NOBODY-2', pulse: 80 });
    assert.deepEqual(events().slice(-2).map(({ patient, data }) => [patient, data && data.patientId]), [['NOBODY-1', null], ['NOBODY-2', 'NOBODY-2']]);
    db.prepare('DELETE FROM vitals WHERE id=?').run('V1');
    assert.deepEqual(events().at(-1), { epoch: 1, tbl: 'vitals', key: '["V1"]', patient: 'NOBODY-2', data: null });

    // Keys of several columns, and the patient's own row.
    db.prepare('INSERT INTO patient_details(patient_id,field,data) VALUES (?,?,?)').run('NOBODY-1', 'allergies', '[]');
    assert.deepEqual(events().at(-1), { epoch: 1, tbl: 'patient_details', key: '["NOBODY-1","allergies"]', patient: 'NOBODY-1', data: [] });
    db.prepare('DELETE FROM patient_details WHERE patient_id=?').run('NOBODY-1');

    // Rows of no patient, and tables that stay in this hospital, are not logged.
    const logged = events().length;
    put('orders', 'NO-PATIENT', { label: 'A row of no patient' });
    db.prepare('DELETE FROM orders WHERE id=?').run('NO-PATIENT');
    assert.ok(!sharedTables.includes('task_updates'));
    put('task_updates', 'T1', { patientId: 'NOBODY-1' });
    db.prepare('DELETE FROM task_updates WHERE id=?').run('T1');
    assert.equal(events().length, logged);

    // Restore rewinds the log with the records, without logging the rewrite itself, and continues in a new epoch.
    const backup = (await admin('/ops/backups', {})).result;
    put('vitals', 'V2', { patientId: 'NOBODY-1' });
    assert.equal(events().length, logged + 1);
    await admin(`/ops/backups/${backup.name}/restore`, { confirm: backup.name });
    assert.equal(events().length, logged, 'The log is the one in the backup');
    assert.deepEqual(state(), { epoch: 2, paused: 0 });
    put('vitals', 'V3', { patientId: 'NOBODY-1' });
    assert.equal(events().at(-1).epoch, 2);
    db.prepare('DELETE FROM vitals WHERE id=?').run('V3');
    await check();
    assert.deepEqual(await check(), { rows: published.length + logged + 2, intact: true, brokenAt: null, head: db.prepare('SELECT hash FROM sync_events ORDER BY seq DESC LIMIT 1').get().hash }, 'The chain goes on from the restored log');

    // Reset demo empties the log and starts a new epoch; the chain starts again with the next event.
    await admin('/reset', { reason: 'Test' });
    assert.deepEqual(events(), []);
    assert.deepEqual(state(), { epoch: 3, paused: 0 });
    assert.deepEqual(located(), published.map(entry => ({ ...entry, epoch: 3 })), 'The locator entries are published again in the new epoch');
    put('vitals', 'V4', { patientId: 'NOBODY-1' });
    await check();
    assert.equal((await check()).intact, true);

    // A backlog (a bulk import by another connection) is sealed in batches between requests, not all while one request waits.
    db.exec('BEGIN');
    for (let index = 0; index < 1200; index++) put('vitals', `BULK-${index}`, { patientId: 'NOBODY-1' });
    db.exec('COMMIT');
    const unsealed = () => db.prepare('SELECT count(*) AS n FROM sync_events WHERE hash IS NULL').get().n;
    await check();
    for (let waited = 0; unsealed() && waited < 200; waited++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(unsealed(), 0, 'One request starts the sealing and the rest follows without another');
    assert.equal(db.prepare("SELECT count(*) AS n FROM sync_events WHERE key LIKE '[\"BULK-%' AND sig IS NOT NULL").get().n, 3, 'in batches of 500, each signed');
    assert.equal((await check()).intact, true);
  } finally { await close(); }
});

test('the change log is hash-chained and signed, and a changed or rewritten log is noticed', async () => {
  const { api, db, databasePath, put, check, close } = await fixture();
  // The locator entries published at start are sealed already; the test's own events follow them.
  const { base, start } = db.prepare('SELECT seq AS base, hash AS start FROM sync_events ORDER BY seq DESC LIMIT 1').get();
  const entries = () => db.prepare('SELECT seq, epoch, tbl, key, patient_id, data, at, hash, sig FROM sync_events WHERE seq > ? ORDER BY seq').all(base);
  try {
    for (const key of ['.sync-key', '.locator-key']) {
      assert.ok(existsSync(databasePath + key), 'The keys are files next to the database');
      assert.ok(api.isDatabaseFile(databasePath + key), 'and are never served');
    }
    assert.ok(start);

    // An event written by another connection is sealed after the next request.
    put('vitals', 'V1', { patientId: 'NOBODY-1', pulse: 70 });
    assert.equal(entries()[0].hash, null);
    assert.deepEqual(await check(), { rows: base + 1, intact: true, brokenAt: null, head: start }, 'Unsealed events at the end are in order');
    put('vitals', 'V2', { patientId: 'NOBODY-1', pulse: 71 });
    put('vitals', 'V3', { patientId: 'NOBODY-1', pulse: 72 });
    await check();
    const sealed = entries();
    assert.equal(sealed[0].hash, chainHash(start, sealed[0]));
    assert.equal(sealed[2].hash, chainHash(chainHash(sealed[0].hash, sealed[1]), sealed[2]), 'Each hash covers the one before it');
    assert.deepEqual(sealed.map(row => row.sig !== null), [true, false, true], 'The latest entry of each sealing is signed');
    assert.deepEqual(await check(), { rows: base + 3, intact: true, brokenAt: null, head: sealed[2].hash });

    // A changed entry no longer matches its hash.
    db.prepare("UPDATE sync_events SET data = jsonb_set(data::jsonb,'{pulse}',to_jsonb(999))::text WHERE seq = ?").run(base + 2);
    assert.deepEqual(await check(), { rows: base + 3, intact: false, brokenAt: base + 2, head: sealed[2].hash });

    // Someone without the key rewrites the entry and every hash after it. They cannot sign the result.
    const rewritten = entries();
    rewritten[1].hash = chainHash(rewritten[0].hash, rewritten[1]);
    rewritten[2].hash = chainHash(rewritten[1].hash, rewritten[2]);
    for (const row of rewritten.slice(1)) db.prepare('UPDATE sync_events SET hash=?, sig=? WHERE seq=?').run(row.hash, row.seq === base + 3 ? 'AAAA' : null, row.seq);
    assert.equal((await check()).brokenAt, base + 3, 'The latest entry does not carry this hospital\'s signature');
    // The next event does not vouch for the rewritten log: the entry it follows is marked, and the security log records it.
    put('vitals', 'V4', { patientId: 'NOBODY-1', pulse: 73 });
    await check();
    const after = await check();
    assert.deepEqual([after.rows, after.intact, after.brokenAt], [base + 4, false, base + 3]);
    assert.deepEqual(db.prepare("SELECT ehr_text(data,'$.seq')::bigint AS seq FROM security_events WHERE kind='sync.unverified'").all().map(row => row.seq), [base + 3]);
  } finally { await close(); }
});

test('partner hospitals: the locator finds who holds a patient, a clinician requests the records with a reason, and later changes follow by pull', async () => {
  // Hospital C keeps the locator key it made for itself; A, B and D share one, as hospitals of one network do.
  const c = await fixture();
  process.env.EHR_LOCATOR_KEY = 'a-locator-key-shared-by-the-test-hospitals';
  const a = await fixture(), b = await fixture(), d = await fixture();
  delete process.env.EHR_LOCATOR_KEY;
  const person = { name: 'Shared Patient', personalCode: '38001085718', contact: { address: null, phone: null, email: null, nextOfKin: null } };
  const registered = async (hospital, body) => { await hospital.admin('/patients', body); return hospital.db.prepare("SELECT id FROM patients WHERE ehr_text(data,'$.personalCode')=?").get(body.personalCode).id; };
  const pull = () => b.api.ops.runJob('sync');
  try {
    // Hospital A holds the patient. Hospital B registers someone else first, so the two hospitals' ids for the patient differ.
    const seeded = a.located().length;
    const atA = await registered(a, person);
    assert.equal(a.located().length, seeded + 1, 'A registered patient is published in the locator');
    await registered(b, { ...person, name: 'Someone Else', personalCode: '49403136515' });
    const atB = await registered(b, person);
    assert.notEqual(atA, atB);
    a.put('vitals', 'V1', vitals(atA, 70));
    a.put('notes', 'N-OPEN', { patientId: atA, title: 'Visit', body: 'Seen in clinic.', authorId: 'demo-andres' });
    a.put('notes', 'N-PRIVATE', { patientId: atA, title: 'Private', body: 'For named people only.', authorId: 'demo-andres', audience: 'author-and-named', allowedUserIds: [] });
    assert.ok(!a.events().some(event => event.key === '["N-PRIVATE"]'), 'A note for named people only never enters the change log');

    // Pairing: each administrator gives the other hospital's address and its id, learned through another channel.
    const [idA, idB, idC, idD] = await Promise.all([a, b, c, d].map(async hospital => (await hospital.admin('/admin/sync')).identity.id));
    const refused = await fetch(a.base + '/api/ehr/sync/events?after=0&epoch=1', { headers: { 'X-EHIS-Peer': idB, 'X-EHIS-Time': String(Date.now()), 'X-EHIS-Signature': 'AAAA' } });
    assert.equal(refused.status, 403, 'A hospital that is not a partner gets nothing');
    await assert.rejects(b.admin('/admin/sync/peers', { name: 'Hospital A', url: a.base, id: idB.replace(/.$/, idB.endsWith('0') ? '1' : '0') }), /different id/);
    await assert.rejects(b.admin('/admin/sync/peers', { name: 'Hospital C', url: c.base, id: idC }), /different locator key/, 'Hospitals with different locator keys could never find each other\'s patients');
    assert.deepEqual((await b.admin('/admin/sync/peers', { name: 'Hospital A', url: a.base, id: idA })).peers.map(peer => [peer.id, peer.name, peer.following]), [[idA, 'Hospital A', 0]]);
    await b.admin('/admin/sync/peers', { name: 'Hospital D', url: d.base, id: idD });
    await a.admin('/admin/sync/peers', { name: 'Hospital B', url: b.base, id: idB });
    await d.admin('/admin/sync/peers', { name: 'Hospital B', url: b.base, id: idB });
    const forged = await fetch(a.base + '/api/ehr/sync/events?after=0&epoch=1', { headers: { 'X-EHIS-Peer': idB, 'X-EHIS-Time': String(Date.now()), 'X-EHIS-Signature': 'AAAA' } });
    assert.equal(forged.status, 401, 'A partner\'s id without its signature gets nothing');

    // The locator: before the first pull B knows of no holder and asks nobody; after it, B's own copy names A and not D.
    await b.admin(`/patients/${atB}/access`, { reason: { kind: 'treatment' } });
    assert.deepEqual((await b.admin(`/patients/${atB}/outside-records`)).holders, []);
    assert.deepEqual((await b.admin(`/patients/${atB}/outside-records`, { reason: { kind: 'consultation' } })).results, []);
    await pull();
    assert.deepEqual((await b.admin(`/patients/${atB}/outside-records`)).holders, [{ id: idA, name: 'Hospital A' }]);
    assert.equal(b.db.prepare('SELECT count(*) AS n FROM locator WHERE hospital=?').get(idA).n, seeded + 1, 'B copied every entry A published');
    assert.ok(b.db.prepare('SELECT count(*) AS n FROM locator WHERE hospital=?').get(idD).n > 0);
    assert.equal(b.db.prepare("SELECT count(*) AS n FROM sync_events WHERE tbl='locator' AND key LIKE '%38001085718%'").get().n, 0, 'The log names a patient by a token, never by the personal code');

    // The request needs a reason; only the hospital the locator names is asked, and it logs who received the record and why.
    await assert.rejects(b.admin(`/patients/${atB}/outside-records`, {}), /reason/);
    const first = await b.admin(`/patients/${atB}/outside-records`, { reason: { kind: 'consultation' } });
    assert.deepEqual(first.results, [{ id: idA, name: 'Hospital A', status: 'received', rows: first.rows.length }]);
    assert.equal(d.db.prepare("SELECT count(*) AS n FROM sync_subscriptions").get().n, 0, 'Hospital D was not asked about the patient');
    const keys = view => view.rows.map(row => `${row.origin === idA ? 'A' : '?'}:${row.table}:${row.key.join('/')}`).sort();
    assert.deepEqual(keys(first), [`A:notes:N-OPEN`, `A:patients:${atA}`, 'A:vitals:V1']);
    assert.equal(first.rows.find(row => row.table === 'vitals').data.values.heartRate, 70);
    assert.deepEqual(first.sources.map(source => source.name), ['Hospital A']);
    const disclosed = JSON.parse(a.db.prepare("SELECT data FROM chart_access WHERE patient_id=? AND ehr_text(data,'$.action')='record.shared'").get(atA).data);
    assert.deepEqual([disclosed.userId, disclosed.userName.replace(/^.* \(/, '('), disclosed.after], [`${idB}:demo-andres`, '(Hospital B)', { reason: 'consultation', disclosure: 'shared', recipient: 'Hospital B' }]);
    assert.ok(b.db.prepare("SELECT 1 FROM audit WHERE patient_id=? AND ehr_text(data,'$.action')='outside.requested'").get(atB), 'The request is in the requesting hospital\'s audit log');
    assert.equal(b.events().filter(event => event.patient === atB && event.tbl !== 'patients').length, 0, 'Received rows are kept apart and are not logged as this hospital\'s own changes');

    // Later changes at A arrive with the pull: a new row, a changed row, and a note that became private.
    a.put('vitals', 'V2', vitals(atA, 88));
    a.put('vitals', 'V1', vitals(atA, 71));
    a.put('notes', 'N-OPEN', { patientId: atA, title: 'Visit', body: 'Seen in clinic.', authorId: 'demo-andres', audience: 'author-and-named', allowedUserIds: [] });
    a.put('vitals', 'V9', vitals('NOBODY-1', 1));
    await a.check();
    assert.match(await pull(), /^3 events received\.$/, 'Only the followed patient\'s events are sent');
    let now = await b.admin(`/patients/${atB}/outside-records`);
    assert.deepEqual(keys(now), [`A:patients:${atA}`, 'A:vitals:V1', 'A:vitals:V2']);
    assert.equal(now.rows.find(row => row.key[0] === 'V1').data.values.heartRate, 71);
    assert.ok(now.sources[0].lastPullAt > 0 && now.sources[0].lastError === null);
    assert.match(await pull(), /^0 events/, 'Nothing is sent twice');

    // A restore at A starts a new epoch there; B notices at the next pull and takes the patient's rows and A's locator entries again.
    const backup = (await a.admin('/ops/backups', {})).result;
    a.put('vitals', 'V3', vitals(atA, 99));
    await a.check();
    await pull();
    assert.ok(keys(await b.admin(`/patients/${atB}/outside-records`)).includes('A:vitals:V3'));
    await a.admin(`/ops/backups/${backup.name}/restore`, { confirm: backup.name });
    await pull();
    now = await b.admin(`/patients/${atB}/outside-records`);
    assert.deepEqual(keys(now), [`A:patients:${atA}`, 'A:vitals:V1', 'A:vitals:V2'], 'B holds what A holds after the restore');
    assert.deepEqual(now.holders, [{ id: idA, name: 'Hospital A' }]);
    assert.equal(b.db.prepare('SELECT count(*) AS n FROM locator WHERE hospital=?').get(idA).n, seeded + 1);
    a.put('vitals', 'V4', vitals(atA, 60));
    await a.check();
    await pull();
    assert.ok(keys(await b.admin(`/patients/${atB}/outside-records`)).includes('A:vitals:V4'), 'and follows the changes of the new epoch');

    // An unreachable partner is reported, and what was received stays.
    b.db.prepare("UPDATE sync_peers SET data = jsonb_set(data::jsonb,'{url}',to_jsonb('http://127.0.0.1:9'::text))::text WHERE id=?").run(idA);
    assert.match(await pull(), /1 hospitals not reached/);
    now = await b.admin(`/patients/${atB}/outside-records`);
    assert.ok(now.sources[0].lastError && now.rows.length === 4);
    b.db.prepare("UPDATE sync_peers SET data = jsonb_set(data::jsonb,'{url}',to_jsonb(?::text))::text WHERE id=?").run(a.base, idA);

    // When the subscription ends, what was received goes; the locator still names the holder.
    b.db.prepare("UPDATE sync_subscriptions SET data = jsonb_set(data::jsonb,'{until}',to_jsonb(1))::text WHERE direction='out'").run();
    await pull();
    assert.deepEqual(await b.admin(`/patients/${atB}/outside-records`), { holders: [{ id: idA, name: 'Hospital A' }], sources: [], rows: [] });

    // A patient A no longer has leaves its locator entries, and B's copy at the next pull.
    a.db.prepare('DELETE FROM patients WHERE id=?').run(atA);
    await a.check();
    assert.equal(a.located().at(-1).data, null);
    await pull();
    assert.deepEqual((await b.admin(`/patients/${atB}/outside-records`)).holders, []);

    // Removing a partner removes everything kept from it, its locator entries too.
    assert.deepEqual((await b.admin(`/admin/sync/peers/${idA}/remove`, {})).peers.map(peer => peer.name), ['Hospital D']);
    assert.equal(b.db.prepare('SELECT count(*) AS n FROM locator WHERE hospital=?').get(idA).n, 0);
  } finally { for (const hospital of [a, b, c, d]) await hospital.close(); }
});

test('staff settings follow a person between the hospitals that linked the account to the same personal code', async t => {
  process.env.EHR_LOCATOR_KEY = 'a-locator-key-shared-by-the-test-hospitals';
  const a = await fixture(), b = await fixture();
  delete process.env.EHR_LOCATOR_KEY;
  t.after(async () => { await a.close(); await b.close(); });
  const id = async h => (await h.admin('/admin/sync')).identity.id;
  await a.admin('/admin/sync/peers', { name: 'Hospital B', url: b.base, id: await id(b) });
  await b.admin('/admin/sync/peers', { name: 'Hospital A', url: a.base, id: await id(a) });
  const link = (h, user, personalCode) => h.admin('/admin/users/' + user, { role: 'doctor', admin: user === 'demo-andres', headOf: null, personalCode }, 'PUT');
  const save = (h, part, body) => h.admin('/profile' + part, body, 'PUT');
  const profile = h => JSON.parse(h.db.prepare("SELECT data FROM profiles WHERE user_id='demo-andres'").get()?.data ?? '{}');
  // The sender's entries are sealed by its next request, then the receiver pulls.
  const pull = async (to, from) => { await from.check(); return to.api.ops.runJob('sync'); };

  // Only an administrator links an account, with a valid code that no other account has.
  await assert.rejects(link(a, 'demo-andres', '38001085719'), /valid personal code/);
  await link(a, 'demo-andres', '38001085718');
  await assert.rejects(link(a, 'demo-eleri', '38001085718'), /Another account/);
  const phrases = [{ code: 'nad', text: 'No acute distress.' }];
  await save(a, '/phrases', { phrases });
  await pull(b, a);
  assert.equal(profile(b).phrases, undefined, 'Nothing arrives while the account at B is not linked');
  await link(b, 'demo-andres', '38001085718');
  await pull(b, a);
  assert.deepEqual(profile(b).phrases, phrases);

  // Section by section: B's views reach A and A's phrases stay. A favourite patient and the chosen hospital stay where they were set.
  await save(b, '/preferences', { favourites: [{ kind: 'view', id: 'ward' }, { kind: 'patient', id: 'DEMO-2048' }] });
  await save(b, '', { hospitalId: 'lakeside', avatar: null });
  await save(a, '/preferences', { favourites: [{ kind: 'patient', id: 'DEMO-2049' }] });
  await pull(a, b);
  assert.deepEqual(profile(a).preferences.favourites, [{ kind: 'view', id: 'ward' }, { kind: 'patient', id: 'DEMO-2049' }]);
  assert.deepEqual([profile(a).phrases, profile(a).hospitalId], [phrases, undefined]);
  await pull(b, a);
  assert.deepEqual(profile(b).preferences.favourites, [{ kind: 'view', id: 'ward' }, { kind: 'patient', id: 'DEMO-2048' }]);

  // The newest change wins, from either hospital.
  const later = [{ code: 'nad', text: 'No acute distress, afebrile.' }];
  await save(b, '/phrases', { phrases: later });
  await pull(a, b);
  assert.deepEqual(profile(a).phrases, later);

  // What another hospital sends is checked like the person's own save, and a time in the future is not believed.
  const forge = sent => b.db.prepare("UPDATE profiles SET data=? WHERE user_id='demo-andres'").run(JSON.stringify({ ...profile(b), ...sent }));
  forge({ phrases: [{ code: 'not a code!', text: 'x' }], sharedAt: { ...profile(b).sharedAt, phrases: Date.now() + 1000 } });
  await pull(a, b);
  assert.deepEqual(profile(a).phrases, later);
  forge({ phrases, sharedAt: { ...profile(b).sharedAt, phrases: Date.now() + 3600e3 } });
  await pull(a, b);
  assert.deepEqual(profile(a).phrases, later);
  assert.ok(!(await a.admin('/admin/sync')).peers[0].staffSettingsError, 'A refused section is not an exchange error');

  // Unlinking withdraws the entry, and nothing more is exchanged.
  await link(b, 'demo-andres', null);
  forge({ phrases, sharedAt: { ...profile(b).sharedAt, phrases: Date.now() + 1000 } });
  await pull(a, b);
  assert.deepEqual(profile(a).phrases, later);
});

test('partner hospitals witness each other\'s change logs and keep each other\'s encrypted backups', async () => {
  process.env.EHR_LOCATOR_KEY = 'a-locator-key-shared-by-the-test-hospitals';
  const a = await fixture(), b = await fixture();
  delete process.env.EHR_LOCATOR_KEY;
  const pull = hospital => hospital.api.ops.runJob('sync');
  const partner = async hospital => (await hospital.admin('/admin/sync')).peers[0];
  const backups = hospital => path.join(path.dirname(hospital.databasePath), 'backups');
  const securityEvents = (hospital, kind) => hospital.db.prepare('SELECT count(*) AS n FROM security_events WHERE kind=?').get(kind).n;
  const headOf = hospital => hospital.db.prepare('SELECT seq FROM sync_events WHERE hash IS NOT NULL ORDER BY seq DESC LIMIT 1').get().seq;
  // A backup, and its copy arrived at the partner (the copy is sent after the backup, without making it wait).
  const backedUp = async () => {
    const { result } = await a.admin('/ops/backups', {});
    for (let waited = 0; (await partner(a)).backup?.name !== result.name && waited < 200; waited++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.deepEqual([(await partner(a)).backup.name, (await partner(a)).backup.error], [result.name, null]);
    return result;
  };
  try {
    const idA = (await a.admin('/admin/sync')).identity.id, idB = (await b.admin('/admin/sync')).identity.id;
    await a.admin('/admin/sync/peers', { name: 'Hospital B', url: b.base, id: idB });
    await b.admin('/admin/sync/peers', { name: 'Hospital A', url: a.base, id: idA });

    // Witnessing: B keeps the head of A's log it saw; A learns of it at its own pull and finds the entry in its log.
    a.put('vitals', 'V1', vitals('NOBODY-1', 70));
    await a.check();
    await pull(b);
    await pull(a);
    const seenFirst = headOf(a);
    assert.deepEqual((await partner(a)).witness.map(({ seq, held }) => [seq, held]), [[seenFirst, true]]);

    // A backup of A is kept at B as a file B cannot read, and A sees it there.
    const backup = await backedUp(), local = path.join(backups(a), backup.name), copy = path.join(backups(b), 'partners', idA, backup.name);
    assert.ok(!readFileSync(local).includes('NOBODY-1'));
    assert.equal(readFileSync(copy).subarray(0, 7).toString(), 'EHISBK1');
    assert.ok(!readFileSync(copy).includes('NOBODY-1'), 'The copy at the partner is not readable');
    assert.equal((await partner(b)).holding, 1);
    const listed = (await a.admin('/admin/sync/backups')).partners;
    assert.deepEqual(listed.map(item => [item.name, item.copies.map(entry => [entry.name, entry.createdAt, entry.reason])]), [['Hospital B', [[backup.name, backup.createdAt, 'Manual']]]]);
    assert.deepEqual((await b.admin('/admin/sync/backups')).partners[0].copies, [], 'A keeps nothing for B, and B cannot list A\'s copies as its own');

    // A goes on working after the backup, and B sees the log grow.
    a.put('vitals', 'V2', vitals('NOBODY-1', 71));
    await a.check();
    await pull(b);
    const seenLast = headOf(a);
    assert.ok(seenLast > seenFirst);

    // A loses its backups. A changed copy does not open; the copy as stored comes back byte for byte and can be restored.
    rmSync(local); rmSync(local + '.json');
    const stored = readFileSync(copy), changed = Buffer.from(stored);
    changed[changed.length >> 1] ^= 1;
    writeFileSync(copy, changed);
    await assert.rejects(a.admin('/admin/sync/backups', { peer: idB, name: backup.name }), /could not be opened/);
    assert.deepEqual(readdirSync(backups(a)).filter(name => name.startsWith(backup.name)), [], 'Nothing of a copy that did not open is kept');
    writeFileSync(copy, stored);
    assert.deepEqual(await a.admin('/admin/sync/backups', { peer: idB, name: backup.name }), { name: backup.name, from: 'Hospital B' });
    assert.equal(createHash('sha256').update(readFileSync(local)).digest('hex'), backup.sha256);
    await assert.rejects(a.admin('/admin/sync/backups', { peer: idB, name: backup.name }), /already here/);
    await a.admin(`/ops/backups/${backup.name}/restore`, { confirm: backup.name });
    assert.equal(a.db.prepare("SELECT count(*) AS n FROM vitals WHERE id='V2'").get().n, 0, 'A is back at the backup');

    // The restored log ends before what B saw: B kept the last head of the epoch that ended, and A is told.
    await pull(b);
    await pull(a);
    assert.deepEqual((await partner(a)).witness.filter(head => !head.held).map(head => head.seq), [seenLast]);
    assert.equal(securityEvents(a, 'sync.missing'), 1);
    await pull(b); await pull(a);
    assert.equal(securityEvents(a, 'sync.missing'), 1, 'It is reported once');

    // A partner keeps the two newest copies. (The restore made a safety backup, which went to B as well.)
    await backedUp();
    await backedUp();
    assert.equal(readdirSync(path.join(backups(b), 'partners', idA)).length, 2);
    assert.equal((await partner(b)).holding, 2);

    // A log that loses an entry B saw (rewritten or shortened without a new epoch) is noticed by B.
    await pull(b);
    assert.equal((await partner(b)).lastError, null);
    a.db.prepare('DELETE FROM sync_events WHERE seq = (SELECT max(seq) FROM sync_events)').run();
    assert.match(await pull(b), /1 hospitals not reached/);
    assert.match((await partner(b)).lastError, /rewritten or shortened/);
    await pull(b);
    assert.equal(securityEvents(b, 'sync.rewritten'), 1);

    // Removing a partner removes the copies kept for it.
    await b.admin(`/admin/sync/peers/${idA}/remove`, {});
    assert.ok(!existsSync(path.join(backups(b), 'partners', idA)));
  } finally { await a.close(); await b.close(); }
});
