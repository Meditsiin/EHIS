import { createHash, randomUUID } from 'node:crypto';
import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';
import path from 'node:path';
import pg from 'pg';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';

const setup = readFileSync(new URL('./ehr-functions.sql', import.meta.url), 'utf8');
export const defaultLocation = fileURLToPath(new URL('../.local-data/ehr', import.meta.url));
export function postgresUrl() {
  const local = new URL('../.local-data/postgres.url', import.meta.url);
  const url = process.env.EHR_POSTGRES_URL || (existsSync(local) && readFileSync(local, 'utf8').trim());
  if (!url) throw Error('Set EHR_POSTGRES_URL or run npm run postgres:start first.');
  return url;
}
export function schemaFor(location) {
  if (path.resolve(location) === defaultLocation) return 'ehis';
  if (location === ':memory:') return 'temporary_' + randomUUID().replaceAll('-', '');
  const absolute = path.resolve(location);
  return 'ehr_' + createHash('sha256').update(process.platform === 'win32' ? absolute.toLowerCase() : absolute).digest('hex').slice(0, 24);
}
export function identifier(name) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw Error('Invalid database identifier');
  return '"' + name + '"';
}

// Bind application parameters once, keeping quoted SQL strings intact.
function statement(db, sql) {
  let index = 0;
  const keys = [], named = new Map();
  const text = sql.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|\?(\d*)|\$([a-zA-Z_]\w*)/g, (token, ordinal, name) => {
    if (ordinal === undefined && !name) return token;
    const key = name ?? (ordinal ? Number(ordinal) - 1 : index++);
    if (!named.has(key)) { keys.push(key); named.set(key, '$' + keys.length); }
    return named.get(key);
  });
  const execute = args => {
    let params;
    if (keys.some(key => typeof key === 'string')) params = args.shift();
    const values = keys.map(key => typeof key === 'string' ? params?.[key] : args[key]);
    if (values.includes(undefined)) throw Error('Missing PostgreSQL statement parameter for ' + text);
    return db.query(text, values);
  };
  return {
    all: (...args) => execute(args).rows,
    get: (...args) => execute(args).rows[0],
    iterate: (...args) => execute(args).rows.values(),
    run: (...args) => execute(args),
  };
}

// The clinical rules are synchronous. A worker owns the node-postgres pool
// and pins one connection from BEGIN through COMMIT or ROLLBACK.
export class PostgresDatabase {
  #connectionString;
  isOpen = true;
  isTransaction = false;
  dirtyLogs = false;
  constructor(location, { connectionString = postgresUrl(), schema = schemaFor(location), readOnly = false } = {}) {
    const max = Number(process.env.EHR_POOL_SIZE || 4);
    if (!Number.isInteger(max) || max < 1 || max > 64) throw Error('Invalid EHR_POOL_SIZE');
    if (new URL(connectionString).searchParams.has('options')) throw Error('EHIS manages PostgreSQL connection options.');
    this.#connectionString = connectionString;
    this.schema = schema;
    this.temporary = location === ':memory:';
    this.readOnly = readOnly;
    const quoted = identifier(schema), { port1, port2 } = new MessageChannel();
    this.port = port1;
    this.wake = new Int32Array(new SharedArrayBuffer(4));
    this.worker = new Worker(new URL('./ehr-pg-worker.mjs', import.meta.url), {
      execArgv: [], workerData: { port: port2, signal: this.wake.buffer, connectionString, schema, max, readOnly }, transferList: [port2],
    });
    this.worker.unref();
    port1.unref();
    try {
      if (!readOnly) {
        this.exec('CREATE SCHEMA IF NOT EXISTS ' + quoted);
        this.exec(setup);
      } else if (!this.prepare('SELECT 1 FROM pg_namespace WHERE nspname=?').get(schema)) {
        throw Object.assign(Error('Database schema not found.'), { code: '3F000' });
      }
    } catch (error) { this.worker.terminate(); throw error; }
  }
  query(text, values = [], action = 'query') {
    if (!this.isOpen) throw Error('PostgreSQL database closed.');
    Atomics.store(this.wake, 0, 0);
    this.port.postMessage({ text, values, action });
    // We can observe the previous reply's store before its notify runs.
    // That late notify can wake this wait, so only the flag confirms a reply.
    const deadline = performance.now() + 135000;
    while (Atomics.load(this.wake, 0) === 0) {
      if (Atomics.wait(this.wake, 0, 0, deadline - performance.now()) === 'timed-out') {
        this.isOpen = false;
        this.worker.terminate();
        throw Error('PostgreSQL worker timeout.');
      }
    }
    const { error, result } = receiveMessageOnPort(this.port).message;
    if (error) {
      if (process.env.EHR_SQL_DEBUG) console.error(error.code, text.slice(0, 1200), error.position);
      throw Object.assign(new Error(error.message), { code: error.code || 'PG_ERROR' });
    }
    return result;
  }
  exec(sql) {
    if (/^BEGIN\b/i.test(sql.trim())) {
      if (this.isTransaction) throw Error('Transaction already open');
      this.query(sql, [], 'begin');
      this.isTransaction = true;
    } else if (/^(COMMIT|ROLLBACK);?$/i.test(sql.trim())) {
      try { this.query(sql, [], 'end'); } finally { this.isTransaction = false; }
    } else this.query(sql);
  }
  prepare(sql) { return statement(this, sql); }
  tables() {
    return this.prepare("SELECT tablename AS name FROM pg_tables WHERE schemaname=current_schema() ORDER BY tablename").all().map(row => row.name);
  }
  columns(table) {
    return this.prepare(`SELECT a.attname AS name, coalesce(array_position(i.indkey::smallint[],a.attnum)+1,0) AS pk,
      a.attidentity <> '' AS identity, format_type(a.atttypid,a.atttypmod) AS type
      FROM pg_attribute a LEFT JOIN pg_index i ON i.indrelid=a.attrelid AND i.indisprimary
      WHERE a.attrelid=to_regclass(?) AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`).all(identifier(table));
  }
  upsert(table, columns) {
    const keys = this.columns(table).filter(c => c.pk).map(c => c.name);
    const update = columns.filter(name => !keys.includes(name) && name !== 'rowid').map(name => identifier(name) + '=excluded.' + identifier(name));
    return this.prepare(`INSERT INTO ${identifier(table)} (${columns.map(identifier)}) VALUES (${columns.map(() => '?')})
      ON CONFLICT (${keys.map(identifier)}) DO ${update.length ? 'UPDATE SET ' + update : 'NOTHING'}`);
  }
  // Serialize only writers to this chain. The previous hash must be read
  // after the lock is acquired, in a fresh READ COMMITTED statement.
  appendLog(table, scope, data) {
    const field = table === 'security_events' ? 'kind' : 'patient_id';
    const name = identifier(table);
    const standalone = !this.isTransaction;
    if (standalone) this.exec('BEGIN');
    try {
      this.prepare('SELECT pg_advisory_xact_lock(hashtext(current_schema()),hashtext(?))').get(table);
      const { id, previous } = this.prepare(`SELECT nextval(pg_get_serial_sequence(?, 'id')) AS id,
        coalesce((SELECT hash FROM ${name} ORDER BY id DESC LIMIT 1), (SELECT hash FROM log_anchors WHERE tbl=?)) AS previous`).get(table, table);
      const hash = this.seal(previous, id, scope, data);
      this.prepare(`INSERT INTO ${name}(id,${field},data,hash) VALUES (?,?,?,?)`).run(id, scope, data, hash);
      this.dirtyLogs = true;
      if (standalone) this.exec('COMMIT');
      return { id };
    } catch (error) {
      if (standalone && this.isTransaction) this.exec('ROLLBACK');
      throw error;
    }
  }
  async withClient(work) {
    const client = new pg.Client({ connectionString: this.#connectionString, connectionTimeoutMillis: 10000 });
    await client.connect();
    try { return await work(client); } finally { await client.end(); }
  }
  async snapshot(cancelled, client) {
    // Online exports use a separate connection so normal requests can continue.
    if (!client) return this.withClient(connection => this.snapshot(cancelled, connection));
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query('SET LOCAL search_path TO ' + identifier(this.schema));
    const tables = {};
    for (const { tablename } of (await client.query('SELECT tablename FROM pg_tables WHERE schemaname=current_schema() ORDER BY tablename')).rows) {
      if (cancelled()) throw Error('The backup was cancelled.');
      tables[tablename] = (await client.query('SELECT row_to_json(t) AS data FROM ' + identifier(tablename) + ' t ORDER BY rowid')).rows.map(row => row.data);
    }
    await client.query('COMMIT');
    return { format: 'ehis-postgresql-1', tables };
  }
  // Restore runs synchronously on the pinned transaction connection. No request
  // may interleave with it, including writes that do not use the clinical lock.
  lockedSnapshot() {
    if (!this.isTransaction) throw Error('Restore requires a transaction.');
    const names = this.tables();
    this.exec('LOCK TABLE ' + names.map(identifier).join(',') + ' IN SHARE ROW EXCLUSIVE MODE');
    const tables = {};
    for (const name of names) {
      tables[name] = this.query('SELECT row_to_json(t) AS data FROM ' + identifier(name) + ' t ORDER BY rowid').rows.map(row => row.data);
    }
    return { format: 'ehis-postgresql-1', tables };
  }
  loadRows(table, rows) {
    const name = identifier(table);
    for (let index = 0; index < rows.length; index += 500) {
      this.query(`INSERT INTO ${name} SELECT * FROM json_populate_recordset(NULL::${name},$1::json)`, [JSON.stringify(rows.slice(index,index+500))]);
    }
    for (const column of this.columns(table).filter(c => c.identity)) {
      this.prepare(`SELECT setval(seq,greatest(nextval(seq),coalesce((SELECT max(${identifier(column.name)}) FROM ${name}),0)))
        FROM (SELECT pg_get_serial_sequence(?,?)::regclass AS seq) s`).get(table, column.name);
    }
  }
  close() {
    if (!this.isOpen) return;
    try {
      if (this.isTransaction) this.exec('ROLLBACK');
      if (this.temporary) this.exec('DROP SCHEMA ' + identifier(this.schema) + ' CASCADE');
      this.query('', [], 'close');
    } finally { this.isOpen = false; this.port.close(); this.worker.terminate(); }
  }
}
