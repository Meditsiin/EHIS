import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { patientRecords } from '../ehr/model.js';

async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-session-lifecycle-'));
  const databasePath = path.join(directory, 'simulation');
  const api = createEhrApi({ databasePath }), db = new PostgresDatabase(databasePath);
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    db.close();
    api.close();
    await rm(directory, { recursive: true, force: true });
  });
  const browser = () => {
    const cookies = new Map();
    return async (route, { body, method = body ? 'POST' : 'GET', label, chart, summary, expected = 200 } = {}) => {
      const portal = route.startsWith('/portal/');
      const headers = { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician',
        Cookie: [...cookies].filter(([key]) => portal || key !== 'ehr_portal').map(([, value]) => value).join('; ') };
      if (label) headers['X-EHIS-Session'] = label;
      if (chart) headers['X-EHIS-Chart'] = chart;
      if (summary) headers['X-EHIS-Summary'] = summary;
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/ehr' + route, {
        method, headers, ...(body ? { body: JSON.stringify(body) } : {}),
      });
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const cookie = response.headers.get('set-cookie');
      if (cookie) cookies.set(cookie.split('=')[0], cookie.split(';')[0]);
      const data = await response.json();
      assert.equal(response.status, expected, route + ' ' + (data.error || ''));
      return data;
    };
  };
  return { db, browser };
}
const staff = userId => ({ body: { userId, password: demoPassword } });
const patient = id => ({ body: { personalCode: patientRecords.find(record => record.patient.id === id).patient.personalCode } });
const empty = { authenticated: false };

test('staff status rechecks just the open chart and returns only a decision', async t => {
  const { browser } = await fixture(t);
  const here = browser(), chart = 'DEMO-2062';
  const status = id => here('/session/status', { chart: id });
  assert.deepEqual(await status(chart), empty);
  const { session } = await here('/session', staff('demo-andres'));
  assert.equal((await status()).chartAccess, undefined);
  assert.equal((await status('DEMO-2048')).chartAccess, true);
  assert.equal((await status('TEST-UNASSIGNED')).chartAccess, false);
  const denied = await status(chart);
  assert.equal(denied.chartAccess, false);
  const summary = encodeURIComponent(JSON.stringify(['en', 'current', '']));
  assert.equal((await here('/session/status', { chart, summary })).summary, undefined);
  await here('/session/status', { chart: 'DEMO-2048', summary: 'bad', expected: 400 });
  const checked = await here('/session/status', { chart: 'DEMO-2048', summary });
  assert.equal(checked.summary.changes, null);
  assert.deepEqual(Object.keys(checked.summary).sort(), ['changes', 'version']);
  assert.equal(checked.expiresAt, session.expiresAt);
  assert.equal(denied.expiresAt, session.expiresAt);
  assert.doesNotMatch(JSON.stringify(denied), /DEMO-2062|patient|records/);
  await here('/patients/' + chart + '/access', { body: { reason: { kind: 'treatment' } } });
  assert.equal((await status(chart)).chartAccess, true);
  const activity = await here('/session/activity', { chart, body: {}, label: session.sessionId });
  assert.equal(activity.chartAccess, true);
});

test('staff revalidation only reads session timing and rights, activity renews it, stale tabs cannot end a new sign-in', async t => {
  const { db, browser } = await fixture(t);
  const here = browser(), admin = browser(), status = '/session/status';
  assert.deepEqual(await here(status), empty);
  const first = (await here('/session', staff('demo-andres'))).session;
  assert.equal((await here(status)).sessionId, first.sessionId);
  const { session } = await here('/session', staff('demo-jaana'));
  assert.notEqual(first.sessionId, session.sessionId);
  const stale = await here('/session/end', { label: first.sessionId, body: {}, expected: 409 });
  assert.equal(stale.code, 'session_changed');
  await here('/workspace', { label: first.sessionId, expected: 409 });
  assert.equal((await here(status)).userId, 'demo-jaana');
  const seen = Date.now() - 60_000;
  db.prepare('UPDATE sessions SET last_seen=?').run(seen);
  await here('/session/activity', { body: {}, expected: 400 });
  await here('/session/activity', { body: { unknown: true }, label: session.sessionId, expected: 400 });
  await here('/session/activity', { body: {}, label: first.sessionId, expected: 409 });
  await here('/session/end', { body: { unknown: true }, label: session.sessionId, expected: 400 });
  const initial = await here(status);
  assert.equal(initial.expiresAt, seen + session.idleMinutes * 60_000);
  assert.equal(initial.accessVersion, session.accessVersion);
  assert.equal((await here('/workspace')).session.expiresAt, initial.expiresAt);
  assert.equal((await here('/session')).session.expiresAt, initial.expiresAt);
  await here('/client-log', { body: { message: 'Fictional page error' } });
  assert.equal((await here(status)).expiresAt, initial.expiresAt);
  const active = await here('/session/activity', { body: {}, label: session.sessionId });
  assert.ok(active.expiresAt > initial.expiresAt);
  await admin('/session', staff('demo-andres'));
  await admin('/admin/users/demo-jaana', { method: 'PUT', body: { roles: ['nurse'], admin: false, headOf: null, revokes: ['exchangeData'], idleMinutes: 5 } });
  const changed = await here(status);
  assert.notEqual(changed.accessVersion, active.accessVersion);
  assert.equal(changed.idleMinutes, 5);
  db.prepare('UPDATE sessions SET last_seen=? WHERE user_id=?').run(Date.now() - 5 * 60_000, 'demo-jaana');
  assert.deepEqual(await here(status), empty);
  await here('/workspace', { label: session.sessionId, expected: 401 });
  assert.equal((await admin(status)).authenticated, true);
  db.prepare('UPDATE sessions SET expires_at=?').run(Date.now());
  assert.deepEqual(await admin(status), empty);
  const next = await here('/session', staff('demo-jaana'));
  await here('/session/end', { body: {}, label: next.session.sessionId });
  assert.deepEqual(await here(status), empty);
  assert.equal(db.prepare('SELECT count(*) AS n FROM sessions').get().n, 0);
});

test('portal revalidation never extends either session and logout, switching and inactivity have independent lifetimes', async t => {
  const { db, browser } = await fixture(t);
  const here = browser(), status = '/portal/session/status', signedOut = { ...empty, defaultLanguage: 'browser' };
  assert.deepEqual(await here(status), signedOut);
  const { session } = await here('/session', staff('demo-andres'));
  const first = await here('/portal/session', patient('DEMO-2048'));
  const second = await here('/portal/session/id-card', patient('DEMO-2051'));
  assert.notEqual(second.sessionId, first.sessionId);
  assert.equal(db.prepare('SELECT count(*) AS n FROM portal_sessions').get().n, 1);
  const stale = await here('/portal/logout', { label: first.sessionId, body: {}, expected: 409 });
  assert.equal(stale.code, 'session_changed');
  const seen = Date.now() - 60_000;
  db.prepare('UPDATE portal_sessions SET last_seen=?').run(seen);
  await here('/portal/session/activity', { body: {}, expected: 400 });
  await here('/portal/session/activity', { body: { unknown: true }, label: second.sessionId, expected: 400 });
  await here('/portal/session/activity', { body: {}, label: first.sessionId, expected: 409 });
  const current = await here(status);
  assert.equal(current.sessionId, second.sessionId);
  assert.deepEqual(Object.keys(current).sort(), ['authenticated', 'defaultLanguage', 'expiresAt', 'idleExpiresAt', 'serverNow', 'sessionId']);
  assert.equal(current.idleExpiresAt, seen + 15 * 60_000);
  assert.equal((await here('/portal/me')).idleExpiresAt, current.idleExpiresAt);
  const active = await here('/portal/session/activity', { body: {}, label: current.sessionId });
  assert.ok(active.idleExpiresAt > current.idleExpiresAt);
  assert.equal(active.expiresAt, second.expiresAt);
  assert.equal((await here('/session/status')).expiresAt, session.expiresAt);
  await here('/portal/logout', { body: {}, label: current.sessionId });
  assert.deepEqual(await here(status), signedOut);
  await here('/portal/session', patient('DEMO-2048'));
  db.prepare('UPDATE portal_sessions SET last_seen=?').run(Date.now() - 15 * 60_000);
  assert.deepEqual(await here(status), signedOut);
  await here('/portal/me', { expected: 401 });
  await here('/portal/session', patient('DEMO-2048'));
  db.prepare('UPDATE portal_sessions SET expires_at=?').run(Date.now());
  assert.deepEqual(await here(status), signedOut);
  assert.equal(db.prepare('SELECT count(*) AS n FROM portal_sessions').get().n, 0);
  assert.equal((await here('/session/status')).sessionId, session.sessionId);
});
