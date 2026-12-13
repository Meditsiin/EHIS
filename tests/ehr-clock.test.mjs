import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createDemoClock, clockTime } from '../server/ehr-clock.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoNow, getDemoNow, draftOrder } from '../ehr/model.js';
import { demoPassword } from '../server/ehr-security.mjs';

const note = body => ({ patientId: 'DEMO-2048', encounterId: 'current', kind: 'clinical', body });
async function fixture(options = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehr-admin-clock-')), databasePath = path.join(directory, 'ehr');
  let api, server, origin;
  async function start() {
    api = createEhrApi({ databasePath, ...options });
    server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    origin = `http://127.0.0.1:${server.address().port}/api/ehr`;
  }
  async function stop() { await new Promise(resolve => server.close(resolve)); api.close(); }
  async function as(userId = 'demo-andres', signIn = true) {
    let cookie;
    const request = async (route = '/workspace', method = 'GET', body) => {
      const response = await fetch(origin + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    if (signIn) assert.equal((await request('/session', 'POST', { userId, password: demoPassword })).status, 200);
    return request;
  }
  await start();
  return { as, databasePath, get api() { return api; }, async restart() { await stop(); await start(); }, async close() { await stop(); await rm(directory, { recursive: true, force: true }); } };
}

test('clock scopes isolate API instances and keep one instant across asynchronous request work', async () => {
  const firstDb = new PostgresDatabase(':memory:'), secondDb = new PostgresDatabase(':memory:');
  let wall = Date.parse('2027-03-28T00:59:59.125Z');
  const first = createDemoClock(firstDb, { mode: 'live', wallNow: () => wall }), second = createDemoClock(secondDb);
  try {
    second.update({ mode: 'fixed', now: '2028-07-14T09:05', expectedVersion: 0 });
    const original = first.snapshot().now;
    await Promise.all([
      first.run(async () => {
        assert.equal(getDemoNow(), original);
        wall += 120000;
        await Promise.resolve();
        assert.equal(getDemoNow(), original, 'Time cannot move during a request');
        assert.equal(draftOrder({ panelId: 'fbc', timing: 'now', priority: 'routine' }).scheduledAt, original, 'Shared validation reads the request clock');
      }),
      second.run(async () => {
        await Promise.resolve();
        assert.equal(getDemoNow(), '2028-07-14T09:05:00+03:00');
      }),
    ]);
    assert.equal(first.run(getDemoNow), '2027-03-28T04:01:59.125+03:00', 'A new request advances and follows Tallinn daylight saving');
    assert.equal(getDemoNow(), demoNow, 'Server requests never mutate the global fixture clock');
    assert.equal(clockTime(Date.parse('2027-10-31T01:00:00Z')), '2027-10-31T03:00:00+02:00');
  } finally { firstDb.close(); secondDb.close(); }
});

test('clock updates reject stale versions, invalid Tallinn times and fixed values in live mode', () => {
  const db = new PostgresDatabase(':memory:'), clock = createDemoClock(db);
  try {
    for (const now of ['tomorrow', '2027-02-30T12:00', '2027-03-28T03:30', '2027-10-31T03:30']) {
      assert.throws(() => clock.update({ mode: 'fixed', now, expectedVersion: 0 }), /valid, unambiguous/);
    }
    assert.throws(() => clock.update({ mode: 'live', now: '2027-01-01T10:00', expectedVersion: 0 }), /does not accept/);
    clock.update({ mode: 'fixed', now: '2026-01-01T08:00', expectedVersion: 0 });
    assert.equal(clock.current().now, '2026-01-01T08:00:00+02:00', 'Administrators may deliberately move a fixed clock backwards');
    assert.throws(() => clock.update({ mode: 'live', expectedVersion: 0 }), error => error.status === 409 && error.details.clock.version === 1);
  } finally { db.close(); }
});

test('administrator clock changes persist, reach other users and audit without rewriting historical records', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), nurse = await app.as('demo-jaana'), anonymous = await app.as(undefined, false);
    assert.equal((await anonymous('/clock')).status, 401);
    const initial = (await admin()).data, originalNotes = initial.records.find(record => record.patient.id === 'DEMO-2048').notes;
    assert.deepEqual(initial.clock, { mode: 'fixed', now: demoNow, version: 0 });
    const body = { mode: 'fixed', now: '2027-07-14T09:05', expectedVersion: 0 };
    assert.equal((await nurse('/admin/clock', 'PUT', body)).status, 403);
    let response = await admin('/admin/clock', 'PUT', body);
    assert.equal(response.status, 200);
    assert.deepEqual(response.data.clock, { mode: 'fixed', now: '2027-07-14T09:05:00+03:00', version: 1 });
    assert.equal(response.data.now, response.data.clock.now);
    assert.deepEqual(response.data.records.find(record => record.patient.id === 'DEMO-2048').notes, originalNotes);
    assert.deepEqual((await nurse('/clock')).data, response.data.clock);
    assert.equal((await admin('/admin/clock', 'PUT', body)).status, 409);
    response = await admin('/notes', 'POST', note('Fictional note at the selected demo time.'));
    assert.equal(response.status, 200);
    const created = response.data.records.find(record => record.patient.id === 'DEMO-2048').notes.find(item => item.body === 'Fictional note at the selected demo time.');
    assert.ok(Date.parse(created.time) >= Date.parse(response.data.now));
    const audit = (await admin('/admin/audit?types=clock')).data.entries;
    assert.ok(audit.some(entry => entry.action === 'clock.updated' && entry.userId === 'demo-andres' && entry.before.mode === 'fixed' && entry.after.now === '2027-07-14T09:05:00+03:00'));
    await app.restart();
    const restarted = await app.as();
    assert.deepEqual((await restarted('/clock')).data, { mode: 'fixed', now: '2027-07-14T09:05:00+03:00', version: 1 });
  } finally { await app.close(); }
});

test('live time uses the wall clock without old sequence drift and clock polls preserve real inactivity expiry', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), nurse = await app.as('demo-jaana');
    const db = new PostgresDatabase(app.databasePath);
    try { db.prepare("INSERT INTO sequences(name,value) VALUES ('clock',9000000) ON CONFLICT(name) DO UPDATE SET value=excluded.value").run(); } finally { db.close(); }
    let response = await admin('/admin/clock', 'PUT', { mode: 'live', expectedVersion: 0 });
    assert.equal(response.status, 200);
    assert.equal(response.data.clock.mode, 'live');
    response = await admin('/notes', 'POST', note('Fictional live-clock note.'));
    assert.equal(response.status, 200);
    const created = response.data.records.find(record => record.patient.id === 'DEMO-2048').notes.find(item => item.body === 'Fictional live-clock note.');
    assert.equal(created.time, response.data.now, 'Live timestamps use the fixed request instant, without accumulated deterministic offsets');
    assert.ok(Math.abs(Date.parse(created.time) - Date.now()) < 10000);
    const securityDb = new PostgresDatabase(app.databasePath);
    try {
      const before = Date.now() - 60000;
      securityDb.prepare('UPDATE sessions SET last_seen=? WHERE user_id=?').run(before, 'demo-jaana');
      assert.equal((await nurse('/clock')).status, 200);
      assert.equal(securityDb.prepare('SELECT last_seen FROM sessions WHERE user_id=?').get('demo-jaana').last_seen, before, 'Background polls do not extend the signed-in session');
      securityDb.prepare('UPDATE sessions SET last_seen=? WHERE user_id=?').run(Date.now() - 31 * 60000, 'demo-jaana');
      const expired = await nurse('/clock');
      assert.equal(expired.status, 401);
      assert.equal(expired.data.code, 'signed_out');
    } finally { securityDb.close(); }
  } finally { await app.close(); }
});

test('another API connection observes persisted clock edits and invalidates its workspace cache', async () => {
  const app = await fixture();
  const other = createEhrApi({ databasePath: app.databasePath });
  try {
    const admin = await app.as();
    other.workspace(); // The first build can initialise persisted seed catalogues.
    const before = other.workspace();
    assert.ok(other.workspace() === before, 'Unchanged workspace data is cached');
    const response = await admin('/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-10T10:30', expectedVersion: 0 });
    assert.equal(response.status, 200);
    assert.notEqual(other.workspace(), before, 'A time jump rebuilds computed workspace state on the other connection');
    const plainFixture = getDemoNow();
    assert.equal(plainFixture, demoNow, 'The independent process-wide fixture clock was not changed');
  } finally { other.close(); await app.close(); }
});
