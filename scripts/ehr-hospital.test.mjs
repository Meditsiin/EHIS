// Opt-in via npm run test:capacity. Only the test runner can supply this database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { PostgresDatabase, postgresUrl } from '../server/ehr-postgres.mjs';
import { seedDirectory } from './ehr-directory-fixture.mjs';
import { seedHospital, profiles, storageCheck } from './ehr-hospital-fixture.mjs';
import { sealedLogs } from '../server/ehr-security.mjs';
import { comparePartitions } from './ehr-access-partitions.mjs';
import { hospitalLoad, targets } from './ehr-hospital.mjs';

test('hospital capacity, signed history and concurrent clinical work', async t => {
  const name = process.env.EHR_CAPACITY || 'smoke';
  assert(Object.hasOwn(profiles, name), 'Choose smoke, clinic, rehearsal, directory or hospital');
  const profile = profiles[name];
  const connectionString = postgresUrl();
  assert.match(new URL(connectionString).pathname, /^\/ehis_test_[a-f0-9]{32}$/);
  const client = new pg.Client({ connectionString });
  await client.connect();
  t.after(() => client.end());
  assert.equal('/' + (await client.query('SELECT current_database() AS name')).rows[0].name, new URL(connectionString).pathname);
  await storageCheck(client, name);
  const dir = await mkdtemp(path.join(tmpdir(), 'ehis-hospital-')), databasePath = path.join(dir,'ehr');
  Object.assign(process.env, { EHR_ENVIRONMENT: 'test', EHR_BACKUP_DIR: path.join(dir,'backups'), EHR_SYSLOG: '' });
  const { createEhrApi } = await import('../server/ehr-api.mjs');
  const api = createEhrApi({ databasePath, background: false, deferStartup: true });
  const db = new PostgresDatabase(databasePath);
  t.after(async () => {
    db.close();
    api.close();
    assert.equal(path.dirname(dir), path.resolve(tmpdir()));
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  const log = entry => console.log(JSON.stringify(entry));
  log({ name, profile, node: process.version });
  await client.query('SET search_path TO ' + db.schema);
  const ctx = { client, db, databasePath, log };
  await seedDirectory(client, db, true, log, profile.patients);
  await seedHospital(ctx, profile);
  if (name !== 'hospital') log({ partitions: await comparePartitions(client) });
  const results = await hospitalLoad({ ...ctx, ...profile });
  const logs = api.integrity();
  const heads = JSON.parse(await readFile(databasePath + '.log-heads', 'utf8'));
  for (const table of sealedLogs) {
    assert(logs[table].intact, table);
    const { rows } = await client.query('SELECT id,hash FROM ' + table + ' ORDER BY id DESC LIMIT 1');
    assert(rows.length && Number(rows[0].id) === heads[table]?.id && rows[0].hash === heads[table]?.hash, 'Checkpoint behind ' + table);
  }
  assert(logs.chart_access.rows >= profile.accesses);
  log({ intact: true, accessRows: logs.chart_access.rows });
  const missed = [];
  for (const result of results) {
    assert.equal(result.failures, 0, JSON.stringify(result.errors));
    assert.equal(result.db.deadlocks, 0);
    for (const [op, timing] of Object.entries(result.latency)) if (timing.passed === false) missed.push([result.lanes, op, timing.p95]);
  }
  for (const result of results.slice(1)) {
    for (const op of Object.keys(targets)) assert(result.latency[op], 'Missing measurements for ' + op + ' at ' + result.lanes + ' clients');
  }
  log({ missed });
  if (process.env.EHR_ENFORCE_LATENCY === '1') assert.deepEqual(missed, []);
});
