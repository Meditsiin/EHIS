import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { cpus } from 'node:os';
import { timingStats } from '../ehr/load-report.js';
import { postgresUrl } from '../server/ehr-postgres.mjs';
import { dispatcher } from '../server/ehr-request-pool.mjs';

export const targets = { search: 150, open: 300, save: 300, ward: 300, session: 100, order: 500 };

export function summarize(samples, target) {
  const metrics = timingStats(samples, target);
  const p99 = samples.toSorted((a, b) => a - b)[Math.ceil(samples.length * .99) - 1];
  return { n: metrics.samples, median: metrics.medianMs, p95: metrics.p95Ms, p99: metrics.samples ? Math.round(p99) : null,
    ...(target === undefined ? {} : { target, passed: metrics.pass }) };
}

const cpu = () => cpus().reduce(({ idle, total }, { times }) => ({
  idle: idle + times.idle, total: total + Object.values(times).reduce((a,b) => a + b, 0)
}), { idle: 0, total: 0 });

function exchange(worker, command) {
  return new Promise((resolve, reject) => {
    const done = message => { clear(); resolve(message); };
    const fail = () => { clear(); reject(Error('Hospital worker unavailable')); };
    const timeout = setTimeout(fail, 150000);
    function clear() {
      clearTimeout(timeout);
      worker.off('exit', fail).off('error', fail).off('message', done);
    }
    worker.once('exit', fail).once('error', fail).once('message', done);
    if (command) worker.send(command);
  });
}

async function stage(client, workers, lanes, work) {
  const sample = async () => (await client.query(`SELECT count(*) FILTER(WHERE wait_event_type='Lock')::int AS waiting,
    count(*) FILTER(WHERE state='active')::int AS active FROM pg_stat_activity
    WHERE datname=current_database() AND pid<>pg_backend_pid()`)).rows[0];
  const sizes = async () => (await client.query(`SELECT pg_database_size(current_database())::bigint AS bytes,
    pg_wal_lsn_diff(pg_current_wal_insert_lsn(),'0/0') AS wal,
    deadlocks FROM pg_stat_database WHERE datname=current_database()`)).rows[0];
  const before = await sizes(), initial = cpu();
  await Promise.all(workers.map(w => exchange(w, 'start')));
  let running = true, peakWait = 0, peakActive = 0, waiting = 0, polls = 0, peak = 0, pending = 0;
  let samplingError;
  const monitor = (async () => {
    while (running) {
      const row = await sample();
      peakWait = Math.max(peakWait, row.waiting);
      peakActive = Math.max(peakActive, row.active);
      if (row.waiting) waiting++;
      polls++;
      await pause(250);
    }
  })().catch(error => { samplingError = error; });
  const times = {}, errors = {};
  async function measure(op, callback) {
    const start = performance.now();
    peak = Math.max(peak, ++pending);
    try {
      const result = await callback();
      (times[op] ??= []).push(performance.now() - start);
      return result;
    } catch (e) {
      const label = op + '/' + (e.status || e.cause?.code || e.code || e.name);
      errors[label] = (errors[label] || 0) + 1;
      if (errors[label] === 1) console.error('First failure', label, e.message.slice(0, 120));
      return null;
    } finally { pending--; }
  }
  const start = performance.now();
  try { await Promise.all(Array.from({ length: lanes }, (_, lane) => work(measure, lane, start))); }
  finally { running = false; }
  const ms = performance.now() - start, final = cpu();
  const profiles = await Promise.all(workers.map(w => exchange(w, 'stats')));
  await monitor;
  if (samplingError) throw samplingError;
  const end = await sizes();
  const queries = {};
  const routes = {};
  for (const worker of profiles) for (const [key, metrics] of Object.entries(worker.routes)) {
    const row = routes[key] ??= {};
    for (const [field, value] of Object.entries(metrics)) row[field] = (row[field] || 0) + value;
  }
  for (const row of Object.values(routes)) for (const field of Object.keys(row)) {
    if (field !== 'requests') row[field] = +(row[field] / row.requests).toFixed(2);
  }
  for (const profile of profiles) for (const [label, { calls, ms }] of Object.entries(profile.stats)) {
    const entry = queries[label] ??= { label, calls: 0, ms: 0 };
    entry.ms += Math.round(ms);
    entry.calls += calls;
  }
  const requests = Object.values(times).reduce((n, rows) => n + rows.length, 0);
  const statements = Object.values(queries).reduce((n, s) => n + s.calls, 0);
  const failures = Object.values(errors).reduce((n, value) => n + value, 0);
  return { lanes, peak, requests, failures, errors, seconds: +(ms / 1000).toFixed(2), rps: +(requests * 1000 / ms).toFixed(1),
    latency: Object.fromEntries(Object.entries(times).map(([op, samples]) => [op, summarize(samples, targets[op])])),
    db: { bytes: Number(end.bytes), growth: end.bytes - before.bytes, clusterWalBytes: end.wal - before.wal,
      deadlocks: end.deadlocks - before.deadlocks, polls, waiting, peakWait, peakActive,
      callsPerRequest: +(statements / (requests + failures)).toFixed(1), slowest: Object.values(queries).sort((a,b) => b.ms - a.ms).slice(0, 8) },
    hostCpuPct: Math.round(100 * (1 - (final.idle - initial.idle) / (final.total - initial.total))),
    workerPeakMiB: Math.round(profiles.reduce((n, p) => n + p.peak, 0) / 1048576),
    workerBusyPct: profiles.map(p => Math.round(p.utilization * 100)), routes };
}

export async function hospitalLoad({ client, databasePath, log, patients, users, instances, stages, seconds, think }) {
  assert.match(new URL(postgresUrl()).pathname, /^\/ehis_test_[a-f0-9]{32}$/);
  const workers = [], bases = [], reports = [];
  try {
    for (let i = 0; i < instances; i++) {
      const worker = fork(new URL('./ehr-hospital-worker.mjs', import.meta.url), [], {
        windowsHide: true, execArgv: [], env: { ...process.env, EHR_WORKER_INDEX: String(i + 1), EHR_DB_PATH: databasePath,
          EHR_CLOCK_MODE: 'fixed', EHR_ENVIRONMENT: 'test', EHR_LOAD_STAFF: String(users),
          HOST: '127.0.0.1', PORT: '0', EHR_TLS_KEY: '', EHR_TLS_CERT: '', EHR_SYSLOG: '', EHR_RATE_LIMIT: '10000000' },
      });
      workers.push(worker);
      assert.equal(await exchange(worker), 'ready');
      const { port } = await exchange(worker, 'listen');
      bases.push('http://127.0.0.1:' + port + '/api/ehr');
    }
    const people = Array.from({ length: users }, (_, i) => ({ id: 'load-' + i, index: i }));
    const select = dispatcher(bases.map(base => ({ base, pending: 0 })));
    async function request(u, route, body, sections = 'summary') {
      const executor = select();
      executor.pending++;
      try { return await send(executor.base, u, route, body, sections); }
      finally { executor.pending--; }
    }
    async function send(base, u, route, body, sections) {
      const res = await fetch(base + route, {
        method: body ? 'POST' : 'GET', body: JSON.stringify(body), signal: AbortSignal.timeout(60000),
        headers: { 'Content-Type': 'application/json', 'X-Demo-Role': u.index % 10 === 8 ? 'laboratory' : 'clinician',
          'X-EHR-Session-Only': '1', 'X-EHR-Chart-Only': '1', 'X-EHR-Compact-Directory': '1', 'X-EHR-Chart-Sections': sections,
          ...(u.cookie ? { Cookie: u.cookie, 'X-EHIS-Session': u.token } : {}) },
      });
      const result = await res.json();
      if (!res.ok) throw Object.assign(Error(result.error || 'HTTP failure'), { status: res.status });
      if (!u.cookie) {
        assert.equal(result.userId, u.id);
        u.cookie = res.headers.get('set-cookie').split(';')[0];
        u.token = result.session.sessionId;
      }
      return result;
    }
    for (let i = 0; i < users; i += 16) {
      await Promise.all(people.slice(i, i + 16).map(u => request(u, '/session/id-card', { userId: u.id })));
    }
    log({ signedIn: people.length, instances });
    const idOf = n => 'SYN-' + String(n).padStart(7, '0');
    const chart = id => '/patients/' + id;
    const access = (u, id) => request(u, chart(id) + '/access', { reason: { kind: 'treatment' } });
    const order = (u, id) => request(u, '/orders', { patientId: id, testIds: ['crp'], priority: 'routine', timing: 'now' });
    const labPatient = 'REG-1000001';
    await access(people[0], labPatient);
    const placed = await order(people[0], labPatient);
    assert(placed.orders.some(row => row.patientId === labPatient));
    const lab = await request(people[8], chart(labPatient) + '/chart');
    assert.equal(lab.record.patient.id, labPatient);
    let nextOrder = 2;
    const directory = async (u, term, id, field = '') => {
      const page = await request(u, '/patients?q=' + encodeURIComponent(term) + (field ? '&field=' + field : ''));
      assert(page.patients.some(row => row.id === id));
    };
    const reader = people[0], long = 'GEN-000001';
    const opening = await access(reader, long);
    assert.equal(opening.record.encounters.length, 10);
    assert.equal(opening.record.notes.length, 12);
    const history = await request(reader, chart(long) + '/chart', undefined, 'notes,visits,labs,imaging');
    assert.equal(history.record.encounters.length, 100);
    assert.equal(history.record.notes.length, 200);
    const size = ({ record, labResults, imagingReports }) => Buffer.byteLength(JSON.stringify({ record, labResults, imagingReports }));
    log({ openingBytes: size(opening), expandedBytes: size(history) });
    assert(size(opening) < size(history));
    let before;
    const probes = await stage(client, workers, 1, async measure => {
      for (let i = 0; i < 5; i++) {
        const n = patients - 100 - i, id = idOf(n);
        await measure('partialName', () => directory(reader, 'raining ' + n, id, 'name'));
        await measure('code', () => directory(reader, '98' + String(n).padStart(9, '0'), id));
        await measure('dob', async () => assert((await request(reader, '/patients?field=dob&q=19.03.1988')).patients.length));
        await measure('encounter', () => directory(reader, 'VIS-21', idOf(21), 'encounter'));
        await measure('history', async () => {
          const rows = await request(reader, chart(long) + '/notes?limit=20' + (i ? '&before=' + before : ''));
          assert.equal(rows.notes.length, 20);
          before = rows.nextBefore;
        });
      }
    });
    reports.push(probes);
    log({ probes });
    let cursor = 0;
    for (const lanes of stages) {
      const active = new Set();
      const report = await stage(client, workers, lanes, async (measure, lane, start) => {
        let round = 0;
        const wait = async () => { if (think) await pause(Math.round(think * (.5 + (lane * 7 + round) % 11 / 10))); };
        do {
          const u = people[cursor++ % users], role = u.index % 10, step = round++ + lane;
          active.add(u.index);
          if (role === 9) {
            await measure('audit', async () => assert(Array.isArray((await request(u, '/admin/audit?types=access')).entries)));
          } else if (role === 8) {
            await measure('lab', async () => assert.equal((await request(u, chart(labPatient) + '/chart')).record.patient.id, labPatient));
          } else if (role >= 5 && step % 2 === 0) {
            await measure('ward', async () => {
              const page = await request(u, '/wards/4b/patients?limit=20');
              assert.equal(page.patients.length, 20);
            });
          } else {
            const placing = role < 5 && step % 5 === 0 && nextOrder <= users;
            const n = patients - (u.index % Math.min(patients - 120, 12000));
            const id = placing ? 'REG-' + (1000000 + nextOrder++) : idOf(n);
            await measure('search', () => directory(u, id, id));
            await wait();
            const opened = await measure('open', async () => {
              const result = await access(u, id);
              assert.equal(result.record.patient.id, id);
              return result;
            });
            if (opened && (placing || (role < 8 && step % 2 === 0))) {
              await wait();
              if (placing) await measure('order', async () => {
                const placed = await order(u, id);
                assert(placed.orders.some(row => row.patientId === id));
              });
              else await measure('save', async () => {
                const body = 'Training note ' + cursor + '/' + lane + '/' + round;
                const saved = await request(u, '/notes', { patientId: id, encounterId: 'VIS-' + n, kind: role >= 5 ? 'nursing' : 'clinical', body });
                assert(saved.record.notes.some(item => item.body === body));
              });
            }
          }
          await wait();
          await measure('session', async () => assert.equal((await request(u, '/session/status')).userId, u.id));
          await wait();
        } while (performance.now() < start + seconds * 1000);
      });
      report.users = active.size;
      reports.push(report);
      log(report);
    }
    return reports;
  } finally {
    await Promise.all(workers.filter(w => w.exitCode === null && !w.signalCode).map(w => new Promise(resolve => {
      w.once('exit', resolve);
      w.kill();
    })));
  }
}
