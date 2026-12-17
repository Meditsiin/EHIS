import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { PostgresDatabase, postgresUrl, schemaFor } from '../server/ehr-postgres.mjs';
import { createTestSite, removeTestSite } from '../scripts/test-site.mjs';
import fs, { existsSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('workspace batches use the same rows as individual reads and cannot cross a patient scope', () => {
  const db = new PostgresDatabase(':memory:');
  try {
    db.exec('CREATE TABLE batches (rowid bigint, patient_id text, data text)');
    db.exec("INSERT INTO batches VALUES (2,'A','second'),(1,'B','first')");
    const rows = db.patientRows('batches', { key: 'patient_id' });
    const demo = db.inputReader(['batches'], { whole: true });
    const scoped = db.inputReader(['batches']);
    assert.deepEqual(demo.build(undefined, rows.all), rows.all());
    const one = ['A'];
    db.forPatients(one, () => {
      assert.deepEqual(scoped.build(one, rows.all), [{ data: 'second' }]);
      assert.throws(() => demo.build(undefined, rows.all), /Invalid clinical read scope/);
    });
    assert.throws(() => scoped.build(one, rows.all), /Invalid clinical read scope/);
    assert.deepEqual(demo.build(undefined, () => db.forPatients(one, rows.all)), [{ data: 'second' }]);
  } finally { db.close(); }
});

test('a late wake-up from the previous query cannot consume the next PostgreSQL reply', t => {
  const db = new PostgresDatabase(':memory:');
  try {
    // Simulate the previous notify arriving while the worker is still running this query.
    t.mock.method(Atomics, 'wait', () => 'ok', { times: 1 });
    assert.equal(db.prepare('SELECT 1 AS n FROM pg_sleep(0.05)').get().n, 1);
    assert.equal(db.prepare('SELECT 2 AS n').get().n, 2);
  } finally { db.close(); }
});

test('independent reads cannot inherit a reserved writer and a reservation is single-use', async () => {
  const db = new PostgresDatabase(':memory:');
  try {
    if (!db.canReserve) return;
    db.exec('CREATE TABLE reservation_test (n integer)');
    const reserve = () => db.reserveWrite('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))', [db.schema, 'test']);
    const enter = await reserve();
    assert.equal(db.isTransaction, false);
    db.prepare('INSERT INTO reservation_test VALUES (1)').run();
    enter();
    db.prepare('INSERT INTO reservation_test VALUES (2)').run();
    db.exec('ROLLBACK');
    const next = await reserve();
    assert.throws(enter, /Invalid transaction reservation/);
    next();
    db.exec('COMMIT');
    assert.deepEqual(db.prepare('SELECT n FROM reservation_test').all(), [{ n: 1 }]);
  } finally { db.close(); }
});

test('independent reads yield the event loop and never consume pinned transaction replies', async () => {
  const db = new PostgresDatabase(':memory:');
  try {
    const order = [];
    const slow = db.query('SELECT 1 AS n FROM pg_sleep(0.1)', [], 'read').then(reply => {
      order.push('read');
      return reply.rows[0].n;
    });
    await new Promise(resolve => setImmediate(resolve));
    order.push('event');
    const quick = db.query('SELECT $1::integer AS n', [2], 'read');
    assert.equal(db.prepare('SELECT 3 AS n').get().n, 3);
    assert.deepEqual(await Promise.all([slow, quick.then(reply => reply.rows[0].n)]), [1, 2]);
    assert.deepEqual(order, ['event', 'read']);
    await assert.rejects(db.query('SELECT 1/0', [], 'read'), { code: '22012' });
    db.exec('BEGIN');
    assert.throws(() => db.query('SELECT 1', [], 'read'), /pinned transaction/);
    db.exec('ROLLBACK');
  } finally { db.close(); }
});

test('browser teardown removes only the owned PostgreSQL schema and temporary files', async () => {
  const directory = await createTestSite(path.join(tmpdir(), 'ehr-cleanup-'));
  const prefix = path.join(directory, 'ehr');
  try {
    const db = new PostgresDatabase(prefix);
    db.close();
    await assert.rejects(removeTestSite(tmpdir()), /temporary EHIS test site/);
    const reopened = new PostgresDatabase(prefix, { readOnly: true });
    reopened.close();
  } finally { await removeTestSite(directory); }
  assert.equal(existsSync(directory), false);
  assert.throws(() => new PostgresDatabase(prefix, { readOnly: true }), { code: '3F000' });
});

test('a new browser test site removes sites of killed runs and keeps live sites and other schemas', async () => {
  const live = await createTestSite(path.join(tmpdir(), 'ehr-live-'));
  const liveSchema = schemaFor(path.join(live, 'ehr'));
  const client = new pg.Client({ connectionString: postgresUrl() });
  await client.connect();
  try {
    await client.query("CREATE SCHEMA ehr_killed_site; COMMENT ON SCHEMA ehr_killed_site IS 'EHIS browser test site'; CREATE SCHEMA ehr_unmarked_site");
    await removeTestSite(await createTestSite(path.join(tmpdir(), 'ehr-next-')));
    const { rows } = await client.query("SELECT nspname FROM pg_namespace WHERE nspname IN ($1, 'ehr_killed_site', 'ehr_unmarked_site') ORDER BY nspname", [liveSchema]);
    assert.deepEqual(rows.map(row => row.nspname), [liveSchema, 'ehr_unmarked_site'].sort());
  } finally {
    await client.query('DROP SCHEMA IF EXISTS ehr_killed_site, ehr_unmarked_site');
    await client.end();
    await removeTestSite(live);
  }
});

test('PostgreSQL isolates concurrent sessions, snapshots committed data and drops temporary schemas', async () => {
  const writer = new PostgresDatabase(':memory:');
  const schema = writer.schema;
  try {
    writer.exec(`CREATE TABLE example (
      rowid bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      label text NOT NULL, payload bytea NOT NULL)`);
    const insert = writer.prepare('INSERT INTO example(label,payload) VALUES (?,?)');
    insert.run('first', Buffer.from([0, 127, 255]));
    const reader = new PostgresDatabase('reader', { schema, readOnly: true });
    try {
      assert.equal(reader.prepare('SELECT current_schema() AS name').get().name, schema);
      assert.throws(() => reader.exec('DELETE FROM example'), { code: '25006' });
      writer.exec('BEGIN');
      insert.run('not committed', Buffer.alloc(0));
      const count = 'SELECT count(*) AS n FROM example';
      assert.equal(writer.prepare(count).get().n, 2);
      assert.equal(reader.prepare(count).get().n, 1);
      const snapshot = await writer.snapshot(() => false);
      assert.deepEqual(snapshot.tables.example, [{ rowid: 1, label: 'first', payload: '\\x007fff' }]);
      writer.exec('ROLLBACK');
      writer.exec('DELETE FROM example');
      writer.loadRows('example', snapshot.tables.example);
      insert.run('next', Buffer.alloc(0));
      const rows = reader.prepare('SELECT * FROM example ORDER BY rowid').all();
      assert.equal(rows[1].label, 'next');
      assert.ok(rows[1].rowid > rows[0].rowid);
      assert.deepEqual([...rows[0].payload], [0, 127, 255]);
    } finally { reader.close(); }
  } finally { writer.close(); }
  assert.throws(() => new PostgresDatabase('reader', { schema, readOnly: true }), /schema not found/);
});

test('a transient Windows file lock preserves the previous audit checkpoint until replacement succeeds', { skip: process.platform !== 'win32' }, async t => {
  const { createEhrApi } = await import('../server/ehr-api.mjs');
  const directory = await createTestSite(path.join(tmpdir(), 'ehr-head-lock-'));
  const databasePath = path.join(directory, 'ehr');
  const open = () => createEhrApi({ databasePath, background: false });
  try {
    open().close();
    const target = databasePath + '.log-heads';
    const before = fs.readFileSync(target, 'utf8');
    const rename = fs.renameSync;
    let attempts = 0;
    const mock = t.mock.method(fs, 'renameSync', (source, dest) => {
      if (dest === target) {
        assert.equal(fs.readFileSync(target, 'utf8'), before);
        if (++attempts <= 5) throw Object.assign(new Error('File busy'), { code: 'EPERM' });
      }
      return rename(source, dest);
    });
    syncBuiltinESMExports();
    try { open().close(); }
    finally { mock.mock.restore(); syncBuiltinESMExports(); }
    assert.equal(attempts, 6);
    assert(!existsSync(target + '.tmp'));
  } finally { await removeTestSite(directory); }
});

test('legacy log order indexes migrate without changing signed rows or snapshot columns', async () => {
  const { createEhrApi } = await import('../server/ehr-api.mjs');
  const directory = await createTestSite(path.join(tmpdir(), 'ehr-log-order-'));
  const databasePath = path.join(directory, 'ehr');
  const open = () => createEhrApi({ databasePath, background: false });
  const logs = ['audit', 'chart_access', 'security_events', 'sync_events'];
  let api, db;
  try {
    api = open();
    db = new PostgresDatabase(databasePath);
    const snapshot = async () => {
      const { tables } = await db.snapshot(() => false);
      return Object.fromEntries(logs.map(name => [name, tables[name]]));
    };
    const before = await snapshot();
    const integrity = api.integrity();
    api.close();
    for (const table of logs) db.exec(`ALTER TABLE ${table} ADD UNIQUE (rowid)`);
    api = open();
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(api.integrity(), integrity);
    const extras = db.prepare(`SELECT indexname FROM pg_indexes WHERE schemaname=current_schema()
      AND tablename=ANY(?::text[]) AND indexname LIKE '%_rowid_key'`).all(logs);
    assert.deepEqual(extras, []);
  } finally { db?.close(); api?.close(); await removeTestSite(directory); }
});
