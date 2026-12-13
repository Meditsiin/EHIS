// Synthetic only. Use an isolated PostgreSQL schema.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { cpus, tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase, schemaFor, postgresUrl } from '../server/ehr-postgres.mjs';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { staff } from '../ehr/care-teams.js';
import { timingStats } from '../ehr/load-report.js';
import { generateData } from './ehr-generate.mjs';

const defaults = { users: 2000, patients: 3000, concurrency: 32, instances: 4, seconds: 120 };
const { values } = parseArgs({ options: Object.fromEntries(Object.entries(defaults).map(([key, n]) => [key, { type: 'string', default: String(n) }])) });
for (const [key, value] of Object.entries(values)) {
  assert(/^\d+$/.test(value) && Number.isSafeInteger(+value) && +value > 0, 'Invalid --' + key);
  values[key] = Number(value);
}
const { users, patients, instances, concurrency, seconds } = values;
assert(instances >= 2 && instances <= 16 && users >= concurrency, 'Use 2–16 instances and concurrency <= users.');
const userId = index => 'load-doctor-' + index;
if (process.env.EHR_MIXED_CHILD === '1' && process.send) {
  for (let i = 0; i < users; i++) staff.push({ id: userId(i), name: 'Load Doctor ' + i, role: 'doctor' });
  await import('./serve.mjs');
} else {
  await run();
}

function cpuTimes() {
  let total = 0, idle = 0;
  for (const { times } of cpus()) {
    total += Object.values(times).reduce((a,b) => a + b, 0);
    idle += times.idle;
  }
  return { total, idle };
}
async function run() {
  const url = new URL(postgresUrl());
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();

  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-mixed-'));
  const databasePath = path.join(directory, 'mixed'), workers = [], bases = [];
  const schema = schemaFor(databasePath);
  try {
    await admin.query('CREATE SCHEMA ' + schema);

    Object.assign(process.env, {
      EHR_ENVIRONMENT: 'test', EHR_RATE_LIMIT: String(10000000), EHR_DB_PATH: databasePath,
      EHR_BACKUP_DIR: path.join(directory, 'backups'), EHR_POSTGRES_URL: url.href,
      EHR_CLOCK_MODE: 'fixed', HOST: '127.0.0.1', PORT: '0', EHR_TLS_KEY: '', EHR_TLS_CERT: '', EHR_SYSLOG: '',
    });
    const { createEhrApi } = await import('../server/ehr-api.mjs');
    const api = createEhrApi({ databasePath });
    const db = new PostgresDatabase(databasePath);
    try {
      generateData(db, { patients });
    } finally { db.close(); api.close(); }
    console.log(JSON.stringify({ ...values, node: process.version }));
    const ready = [];
    for (let i = 0; i < instances; i++) {
      const worker = fork(new URL(import.meta.url), process.argv.slice(2), {
        env: { ...process.env, EHR_WORKER_INDEX: String(i), EHR_MIXED_CHILD: '1' }, windowsHide: true,
      });
      workers.push(worker);
      const message = () => Promise.race([once(worker, 'message').then(([value]) => value),
        once(worker, 'exit').then(() => { throw Error('Load worker exited during startup.'); })]);
      assert.equal(await message(), 'ready');
      ready.push(message());
    }
    for (const worker of workers) worker.send('listen');
    for (const { port } of await Promise.all(ready)) bases.push('http://127.0.0.1:' + port + '/api/ehr');
    const clients = Array.from({ length: users }, (_, i) => ({ id: userId(i), worker: i % instances, index: i % patients + 1 }));
    async function request(client, route, body, headers = {}) {
      const base = bases[client.worker++ % instances];
      const response = await fetch(base + route, {
        method: body ? 'POST' : 'GET', body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...headers,
          ...(client.cookie ? { Cookie: client.cookie, 'X-EHIS-Session': client.session } : {}) },
      });
      const result = await response.json();
      assert.equal(response.status, 200, route + ' returned ' + response.status + ' ' + (result.error || ''));
      if (!client.cookie) {
        client.cookie = response.headers.get('set-cookie').split(';')[0];
        client.session = result.session.sessionId;
        assert.equal(result.userId, client.id);
      }
      return result;
    }
    const lanes = Array.from({ length: concurrency }, (_, i) => clients.filter((_, n) => n % concurrency === i));
    await Promise.all(lanes.map(async lane => {
      for (const client of lane) await request(client, '/session/id-card', { userId: client.id }, { 'X-EHR-Session-Only': '1' });
    }));
    const patient = client => 'GEN-' + String(client.index).padStart(6, '0');
    // Prime the directory on each worker before the timed traffic.
    for (let i = 0; i < instances; i++) await request(clients[0], '/patients?q=GEN-000001');
    const targets = { open: 500, search: 250, save: 1000, background: 500 };
    const samples = { open: [], search: [], save: [], background: [] };
    const operator = { id: 'demo-andres', worker: 0 };
    await request(operator, '/session/id-card', { userId: operator.id }, { 'X-EHR-Session-Only': '1' });
    const cpu = cpuTimes(), start = performance.now(), end = start + seconds * 1000;
    let backup;
    await Promise.all(lanes.map(async (lane, i) => {
      let n = 0;
      do {
        const client = lane[n % lane.length], id = patient(client);
        const slot = (Math.floor(n / lane.length) + i + n % lane.length) % 10;
        if (!backup && performance.now() >= start + seconds * 500) {
          const began = performance.now();
          backup = request(operator, '/ops/backups', {}).then(result => {
            assert(result.result.name);
            return Math.round(performance.now() - began);
          }).catch(error => ({ error: error.message }));
        }
        const task = slot < 4 ? 'open' : slot < 7 ? 'search' : slot < 9 ? 'save' : 'background';
        if (task === 'save' && !client.opened) {
          await request(client, '/patients/' + id + '/access', { reason: { kind: 'treatment' } });
          client.opened = true;
        }
        const begin = performance.now();
        if (task === 'open') {
          const { record } = await request(client, '/patients/' + id + '/access', { reason: { kind: 'treatment' } }, { 'X-EHR-Chart-Only': '1' });
          assert.equal(record.patient.id, id);
          if (client.last) assert(record.notes.some(note => note.body === client.last));
          client.opened = true;
        } else if (task === 'search') {
          const result = await request(client, '/patients?limit=20&q=' + id);
          assert.equal(result.patients[0].id, id);
        } else if (task === 'save') {
          client.last = 'Synthetic note ' + client.id + ' ' + n;
          const result = await request(client, '/notes', { patientId: id, encounterId: 'ENC-GEN-' + client.index + '-1',
            kind: 'clinical', body: client.last }, { 'X-EHR-Chart-Only': '1' });
          assert(result.record.notes.some(note => note.body === client.last));
        } else {
          assert.equal((await request(client, '/session/status')).userId, client.id);
        }
        samples[task].push(performance.now() - begin);
        n++;
      } while (n < lane.length || performance.now() < end);
    }));
    const elapsedMs = Math.round(performance.now() - start), final = cpuTimes();
    const hostBusyPercent = Math.round(100 * (1 - (final.idle - cpu.idle) / (final.total - cpu.total)));
    const backupMs = await backup;
    assert.equal(typeof backupMs, 'number', backupMs?.error || 'No backup completed.');
    const { rows: [persisted] } = await admin.query(`SELECT
      (SELECT count(*)::int FROM ${schema}.patients) AS patients,
      (SELECT count(DISTINCT patient_id)::int FROM ${schema}.chart_access) AS charts`);
    assert(persisted.patients >= patients && persisted.charts > 0, 'PostgreSQL patient or access data is missing.');
    const results = Object.fromEntries(Object.entries(samples).map(([key, rows]) => [key, timingStats(rows, targets[key])]));
    console.log(JSON.stringify({ elapsedMs, hostBusyPercent, backupMs, persisted, results }, null, 2));
    if (Object.values(results).some(result => result.pass !== true)) process.exitCode = 1;
  } finally {
    await Promise.all(workers.filter(worker => worker.exitCode === null && !worker.signalCode).map(async worker => {
      const exited = once(worker, 'exit'); worker.kill(); await exited;
    }));
    await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await admin.end();
    await rm(directory, { recursive: true, force: true, maxRetries: 5 });
  }
}
