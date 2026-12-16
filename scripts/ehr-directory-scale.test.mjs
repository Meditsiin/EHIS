import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fork } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { staff } from '../ehr/care-teams.js';
import { PostgresDatabase, postgresUrl } from '../server/ehr-postgres.mjs';
import { seedDirectory } from './ehr-directory-fixture.mjs';

// Opt in with npm run test:fast -- scripts/ehr-directory-scale.test.mjs.
// Use the test runner's disposable database only. Never populate a live workspace.
test('synthetic directory scale', async t => {
  const sustained = process.env.EHR_SUSTAINED === '1';
  const log = data => console.log(JSON.stringify(data));
  const connectionString = postgresUrl();
  assert.match(new URL(connectionString).pathname,/^\/ehis_test_[a-f0-9]{32}$/);
  // All simulated clients share a single loopback address in this test process.
  process.env.EHR_RATE_LIMIT = '1000000';
  for (let i = 0; i < 5000; i++) staff.push({ id: 'load-doctor-' + i, name: 'Synthetic Doctor ' + i, role: 'doctor' });
  const { createEhrApi } = await import('../server/ehr-api.mjs');
  const dir = await mkdtemp(path.join(tmpdir(), 'ehr-synthetic-probe-'));
  const databasePath = path.join(dir, 'ehr');
  process.env.EHR_ENVIRONMENT = 'test';
  process.env.EHR_BACKUP_DIR = path.join(dir,'backups');
  const api = createEhrApi({ databasePath, background: false, deferStartup: true });
  const db = new PostgresDatabase(databasePath);
  const client = new pg.Client({ connectionString });
  const server = createServer((req, res) => api.handle(req, res));
  const workers = [];
  t.after(async () => {
    await Promise.all(workers.filter(w => w.exitCode === null && !w.signalCode).map(async w => {
      const exited = once(w, 'exit');
      w.kill();
      await exited;
    }));
    server.closeAllConnections();
    server.close();
    await client.end();
    db.close();
    api.close();
    assert.equal(path.dirname(dir), path.resolve(tmpdir()));
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  await client.connect();
  assert.equal((await client.query('select current_database() as db')).rows[0].db, new URL(connectionString).pathname.slice(1));
  await client.query('set search_path to '+db.schema);
  const totals = await seedDirectory(client, db, sustained, log);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bases = ['http://127.0.0.1:' + server.address().port + '/api/ehr'];
  if (sustained) {
    assert.equal(Number(totals.visits), 10_001_800);
    for (let i = 1; i < 4; i++) {
      const worker = fork(new URL('./ehr-mixed-load.mjs', import.meta.url), ['--users', '5000'], {
        windowsHide: true, execArgv: [], env: { ...process.env, HOST: '127.0.0.1', PORT: '0',
          EHR_CLOCK_MODE: 'fixed', EHR_ENVIRONMENT: 'test', EHR_DB_PATH: databasePath, EHR_WORKER_INDEX: String(i),
          EHR_MIXED_CHILD: '1', EHR_BACKUP_DIR: path.join(dir,'backups'), EHR_TLS_KEY: '', EHR_TLS_CERT: '', EHR_SYSLOG: '' },
      });
      workers.push(worker);
      const message = () => Promise.race([once(worker, 'message', { signal: AbortSignal.timeout(90000) }).then(([msg]) => msg),
        once(worker, 'exit').then(() => { throw Error('Scale worker exited at startup'); })]);
      assert.equal(await message(), 'ready');
      const ready = message();
      worker.send('listen');
      bases.push('http://127.0.0.1:' + (await ready).port + '/api/ehr');
    }
  }
  async function call(session, route, body, expected = 200) {
    const headers = {
      'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', 'X-EHR-Compact-Directory': '1',
      'X-EHR-Session-Only': '1', 'X-EHR-Chart-Only': '1',
      ...(session.cookie ? {Cookie: session.cookie, 'X-EHIS-Session': session.token} : {}),
    };
    session.worker ??= session.index;
    const base = bases[session.worker++ % bases.length];
    const res = await fetch(base + route, {method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body)});
    const data = await res.json();
    assert.equal(res.status, expected, route + ' ' + res.status + ' ' + (data.error || ''));
    if (!session.cookie) {
      session.cookie = res.headers.get('set-cookie').split(';')[0];
      session.token = data.session.sessionId;
    }
    return data;
  }
  const users = [];
  for (let i = 0; i < 5000; i += 16) {
    await Promise.all(Array.from({ length: Math.min(16, 5000 - i) }, async (_, k) => {
      const u = { index: i + k };
      await call(u, '/session/id-card', { userId: 'load-doctor-' + u.index });
      users.push(u);
    }));
  }
  const sessions = (await client.query('select count(*)::int as sessions from sessions')).rows[0];
  assert.equal(sessions.sessions, 5000);
  log(sessions);
  const u = users[0];
  const started = performance.now();
  const page = await call(u, '/workspace');
  log({workspaceMs: Math.round(performance.now()-started), records: page.records.length});
  assert(page.directoryPaged && page.records.length < 200);
  assert(!page.records.some(r => r.patient.id === 'SYN-0000021'));
  const selected = await call(u, '/workspace?patient=SYN-0000021');
  assert(selected.records.find(r => r.patient.id === 'SYN-0000021')?.restricted);
  const id = 'GEN-000001';
  await call(u, '/patients/' + id + '/chart', null, 403);
  const chart = await call(u, '/patients/' + id + '/access', { reason: { kind: 'treatment' } });
  assert.equal(chart.record.encounters.length, 100);
  assert.equal(chart.record.notes.length, 200);
  assert.equal(chart.record.imaging.length, 100);
  assert.equal(chart.record.observations.length, 100);
  const times = {};
  async function run(person, op, route, body) {
    const start = performance.now(), reply = await call(person, route, body);
    (times[op] ??= []).push(Math.round(performance.now() - start));
    return reply;
  }
  const lanes = sustained ? 16 : 8;
  const start = performance.now(), stop = start + (sustained ? 120_000 : 0);
  let operations = 0;
  await Promise.all(Array.from({ length: lanes }, async (_, k) => {
    const clients = users.filter((_, n) => n % lanes === k);
    for (let i = 0; sustained ? (i < clients.length || performance.now() < stop) : i < 16; i++) {
      const u = clients[i % clients.length];
      const n = 1_000_000 - u.index, id = 'SYN-' + String(n).padStart(7, '0');
      assert.equal((await run(u, 'search', '/patients?q=' + id)).patients[0].id, id);
      const chart = await run(u, 'open', '/patients/' + id + '/access', { reason: { kind: 'treatment' } });
      assert.equal(chart.record.patient.id, id);
      if (k % 2 === 0) {
        const note = { patientId: id, encounterId: 'VIS-' + n, kind: 'clinical', body: 'Synthetic note' };
        const saved = await run(u, 'save', '/notes', note);
        assert(saved.record.notes.some(item => item.body === note.body));
        if (sustained && i % 20 === 0) {
          const check = await call(u, '/patients/' + id + '/chart');
          assert(check.record.notes.some(item => item.id === saved.record.notes.at(-1).id));
        }
      }
      await run(u, 'session', '/session/status');
      operations += k % 2 === 0 ? 4 : 3;
    }
  }));
  log({ workers: bases.length, lanes, operations, elapsedMs: Math.round(performance.now() - start) });
  for (const [op, samples] of Object.entries(times)) {
    samples.sort((a, b) => a - b);
    log({ op, n: samples.length, median: samples[Math.floor(samples.length / 2)], p95: samples[Math.ceil(samples.length * .95) - 1], p99: samples[Math.ceil(samples.length * .99) - 1] });
  }
  // Different authenticated viewers prevent repeat-opening coalescing.
  // Time these separately from the short-chart measurements above.
  const dense = 'SYN-0000022';
  for (let i = 0; i < 200; i += 8) {
    await Promise.all(users.slice(i, i + 8).map(person =>
      call(person, '/patients/' + dense + '/access', { reason: { kind: 'treatment' } })));
  }
  const openings = await client.query(`SELECT count(*)::int AS n FROM chart_access
    WHERE patient_id=$1 AND ehr_text(data,'$.action')='chart.opened'`, [dense]);
  assert.equal(openings.rows[0].n, 200);
  const logs = api.integrity();
  for (const table of ['chart_access', 'audit', 'security_events']) assert(logs[table].intact, table);
  log({ openingsOnOneChart: openings.rows[0].n, logsIntact: true });
});
