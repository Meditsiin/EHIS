import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { generateData } from '../scripts/ehr-generate.mjs';

test('paged search, scoped chart reads and incremental note delivery across workers', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehr-pages-'));
  const databasePath = path.join(directory, 'clinic');
  const workers = [];
  t.after(async () => {
    for (const { server, api } of workers) {
      await new Promise(resolve => server.close(resolve));
      api.close();
    }
    await rm(directory, { recursive: true, force: true, maxRetries: 5 });
  });
  for (let i = 0; i < 2; i++) {
    const api = createEhrApi({ databasePath, deferStartup: true, background: i === 0 });
    const server = createServer((req, res) => api.handle(req, res));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    workers.push({ api, server });
  }
  for (const { api } of workers) api.start();
  const db = new PostgresDatabase(databasePath);
  try { generateData(db, { patients: 5 }); } finally { db.close(); }
  const id = 'GEN-000001', route = '/patients/' + id, chart = route + '/chart';
  const base = workers[0].api.workspace().records.find(record => record.patient.id === id);
  const code = base.patient.personalCode;
  function client() {
    let cookie;
    return async (worker, url, body, status = 200, headers = {}) => {
      const port = workers[worker].server.address().port;
      const response = await fetch('http://127.0.0.1:' + port + '/api/ehr' + url, {
        method: body ? 'POST' : 'GET', body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...headers, ...(cookie ? { Cookie: cookie } : {}) },
      });
      const data = await response.json();
      assert.equal(response.status, status, url + ' ' + (data.error || ''));
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      return data;
    };
  }
  const doctor = client(), colleague = client();
  await doctor(0, chart, undefined, 401);
  for (const [request, userId] of [[doctor, 'demo-andres'], [colleague, 'demo-siim']]) {
    const session = await request(0, '/session/id-card', { userId }, 200, { 'X-EHR-Session-Only': '1' });
    assert.equal(session.userId, userId);
    assert(!session.records);
  }
  await doctor(1, '/patients?limit=101', undefined, 400);
  await doctor(1, '/patients?offset=-1', undefined, 400);
  const first = await doctor(0, '/patients?q=GEN-*&limit=3');
  assert.equal(first.nextOffset, 3);
  assert.deepEqual(Object.keys(first.patients[0]).sort(), ['id','initials','name']);
  const next = await doctor(1, '/patients?q=GEN-*&limit=3&offset=3');
  assert.equal(next.nextOffset, null);
  assert.equal(new Set([...first.patients, ...next.patients].map(item => item.id)).size, 5);
  const before = await doctor(1, '/workspace');
  const poll = { 'X-EHR-Workspace-Version': before.workspaceTag };
  const checked = await doctor(0, '/workspace', undefined, 200, poll);
  // A minute boundary can legitimately expire the first validator.
  if (!checked.unchanged) {
    poll['X-EHR-Workspace-Version'] = checked.workspaceTag;
    assert((await doctor(1, '/workspace', undefined, 200, poll)).unchanged);
  }
  await doctor(1, chart, undefined, 403);
  // SIM13 0E1: a whole personal code finds the directory row (name only, chart still 403); a partial code finds nothing.
  assert.deepEqual((await doctor(1, '/patients?q=' + code)).patients.map(item => item.id), [id]);
  assert.deepEqual((await doctor(1, '/patients?q=' + code.slice(0, 7))).patients, []);
  // A queued access log entry must not stall unrelated reads on this worker.
  const writer = new PostgresDatabase(databasePath);
  writer.exec('BEGIN');
  writer.prepare('SELECT pg_advisory_xact_lock(hashtext(?),hashtext(?))').get('demo-andres', id);
  const received = once(workers[1].server, 'request');
  const pending = doctor(1, route + '/access', { reason: { kind: 'treatment' } });
  try {
    await received;
    const search = await doctor(1, '/patients?q=' + code);
    assert.deepEqual(search.patients.map(item => Object.keys(item).sort()), [['id', 'initials', 'name']], 'An uncommitted opening grants no access beyond the directory row');
  } finally { writer.exec('ROLLBACK'); writer.close(); }
  assert.equal((await pending).repeat, false);
  assert.equal((await doctor(0, '/patients?q=' + code)).patients[0].id, id);
  const granted = await doctor(1, '/workspace', undefined, 200, poll);
  assert.notEqual(granted.workspaceTag, before.workspaceTag);
  const opened = await doctor(1, chart);
  assert.equal(opened.record.patient.id, id);
  const reopened = await doctor(0, route + '/access', { reason: { kind: 'treatment' } }, 200, { 'X-EHR-Chart-Only': '1' });
  assert.equal(reopened.repeat, true);
  assert.deepEqual(reopened.record, opened.record);
  assert(!opened.records);
  const known = { 'X-EHR-Chart-Version': opened.version };
  const unchanged = await doctor(0, chart, undefined, 200, known);
  assert(unchanged.unchanged && !unchanged.record);
  const privateText = 'Fictional private note.';
  const note = { patientId: id, encounterId: base.encounters[0].id, kind: 'clinical', body: privateText, audience: 'author-and-named', allowedUserIds: [] };
  const saved = await doctor(0, '/notes', note, 200, { 'X-EHR-Chart-Only': '1' });
  assert(!saved.records);
  const fresh = await doctor(1, chart, undefined, 200, known);
  assert.notEqual(fresh.version, opened.version);
  assert.deepEqual(fresh.record, saved.record);
  const added = fresh.record.notes.find(item => item.body === privateText);
  assert(added && fresh.record.events.some(item => item.noteId === added.id));
  const workspace = await doctor(1, '/workspace', undefined, 200, { 'X-EHR-Workspace-Version': granted.workspaceTag });
  assert.notEqual(workspace.workspaceTag, granted.workspaceTag);
  assert.deepEqual(fresh.record, workspace.records.find(record => record.patient.id === id));
  await colleague(1, chart, undefined, 403, known);
  await colleague(1, route + '/access', { reason: { kind: 'treatment' } });
  const scoped = await colleague(0, chart);
  assert(!JSON.stringify(scoped).includes(privateText));
  assert(!scoped.record.events.some(item => item.noteId === added.id));
  await doctor(0, '/session/end', {});
  await doctor(1, chart, undefined, 401, known);
});
