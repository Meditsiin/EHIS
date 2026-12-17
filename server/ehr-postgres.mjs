import { databaseCall } from './ehr-profile.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';
import path from 'node:path';
import pg from 'pg';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';

const setup = readFileSync(new URL('./ehr-functions.sql', import.meta.url), 'utf8');
const needsTransaction = Symbol('needs transaction');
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
// The primary key is the signed sequence. Legacy rowid values are still exported.
function snapshotOrder(table) {
  if (table === 'sync_events') return 'seq';
  return ['audit', 'chart_access', 'security_events'].includes(table) ? 'id' : 'rowid';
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
  const execute = (args, action) => {
    let params;
    if (keys.some(key => typeof key === 'string')) params = args.shift();
    const values = keys.map(key => typeof key === 'string' ? params?.[key] : args[key]);
    if (values.includes(undefined)) throw Error('Missing PostgreSQL statement parameter for ' + text);
    return db.query(text, values, action);
  };
  return {
    text,
    read: async (...args) => (await execute(args, 'read')).rows,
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
  #pending = new Map();
  #nextRequest = 0;
  #reservation;
  #detached = false;
  #waiting = false;
  isOpen = true;
  isTransaction = false;
  dirtyLogs = false;
  constructor(location, { connectionString = postgresUrl(), schema = schemaFor(location), readOnly = false } = {}) {
    const max = Number(process.env.EHR_POOL_SIZE || 4);
    this.canReserve = max > 1;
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
    this.worker.on('message', ({ id, result, error }) => {
      const request = this.#pending.get(id);
      this.#pending.delete(id);
      if (!this.#pending.size) this.worker.unref();
      if (error) request.reject(Object.assign(Error(error.message), { code: error.code }));
      else request.resolve(result);
    });
    this.worker.on('exit', () => {
      this.isOpen = false;
      for (const request of this.#pending.values()) request.reject(Error('PostgreSQL worker stopped.'));
      this.#pending.clear();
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
    if (this.#detached) throw needsTransaction;
    return databaseCall(action, () => this.#execute(text, values, action));
  }
  configureAccessLog(key, path) {
    this.worker.postMessage({ action: 'configureLog', key, path });
  }
  // Try a pure build from one snapshot. A legacy query or a rule that
  // creates follow-up work must restart inside a regular transaction.
  detached(build) {
    if (this.isTransaction || this.#detached) throw Error('Invalid detached read');
    this.#detached = true;
    try { return build(); }
    catch (error) { if (error !== needsTransaction) throw error; }
    finally { this.#detached = false; }
  }
  #execute(text, values, action) {
    if (!this.isOpen) throw Error('PostgreSQL database closed.');
    if (action === 'read' || action === 'reserve' || action === 'opening') {
      if (this.isTransaction) throw Error('Cannot suspend a pinned transaction.');
      return new Promise((resolve, reject) => {
        const id = ++this.#nextRequest;
        this.worker.postMessage({ id, text, values, action });
        this.#pending.set(id, { resolve, reject });
        this.worker.ref();
      });
    }
    Atomics.store(this.wake, 0, 0);
    this.port.postMessage({ text, values, action, reservation: this.#reservation });
    this.#reservation = undefined;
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
  // Wait for PostgreSQL outside the synchronous clinical rules. Keep at least
  // one connection free for short reads and never let another request inherit
  // the reserved client while its owner is still awaiting the reply.
  async reserveWrite(text, values) {
    if (!this.canReserve || this.#waiting) return null;
    this.#waiting = true;
    try {
      const { reservation } = await this.query(text, values, 'reserve');
      let used = false;
      return () => {
        if (used || this.isTransaction || !this.#waiting) throw Error('Invalid transaction reservation');
        used = true;
        this.#reservation = reservation;
        this.isTransaction = true;
        this.#waiting = false;
      };
    } catch (error) {
      this.#waiting = false;
      throw error;
    }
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
  // Workspace assembly is synchronous. Limit clinical reads to the requested
  // patients for the duration of a chart build, including nested module reads.
  #patients;
  forPatients(ids, build) {
    const previous = this.#patients;
    this.#patients = ids;
    try { return build(); } finally { this.#patients = previous; }
  }
  #inputs = new Map();
  #batch;
  // Register the original query once. Outside the matching build (or for
  // a different argument) callers still execute the ordinary statement.
  input(key, sql, bind = 'none', dataOnly = false) {
    const read = this.prepare(sql);
    const previous = this.#inputs.get(key);
    if (previous && (previous.text !== read.text || previous.bind !== bind)) throw Error('Conflicting clinical input: ' + key);
    this.#inputs.set(key, { text: read.text, bind, dataOnly });
    const all = (...args) => {
      const batch = this.#batch;
      if (batch && batch.ids === this.#patients && batch.rows.has(key) &&
          (bind === 'none' || args[0] === (bind === 'id' ? batch.ids[0] : batch.ids))) return batch.rows.get(key);
      return read.all(...args);
    };
    return { all, get: (...args) => all(...args)[0] };
  }
  #plans = [];
  // A new backend first loads the catalogue entries of each table it plans for,
  // which takes seconds for the workspace reads. Plan them before the first user.
  async warmUp() {
    for (const plan of this.#plans) {
      try { await plan(); } catch { /* The first request plans it instead. */ }
    }
  }
  // One PostgreSQL snapshot for a fixed set of read-only inputs. Keep the
  // high-volume data column as text to avoid another JSON encoding pass.
  inputReader(keys, { single = false, whole = false, watermark, projections = {}, label = 'scope', asOf } = {}) {
    // Small demo workspaces already read these tables in full. Batch those
    // exact statements only when no patient scope is in effect.
    if (whole) keys = keys.map(key => this.#inputs.get(key)?.bind === 'ids' ? key + '_all' : key);
    const params = target => whole ? [] : asOf ? [target, asOf()] : [target];
    const branches = keys.map(key => {
      identifier(key);
      const { text, bind, dataOnly } = this.#inputs.get(key);
      if (whole && bind !== 'none') throw Error('Expected unbound input for ' + key);
      if (!single && bind === 'id') throw Error('Expected single patient for ' + key);
      const param = single && bind === 'ids' ? 'ARRAY[$1::text]' : '$1';
      const source = (projections[key] ?? text).replaceAll('$1', param);
      return `SELECT '${key}' AS source, ${dataOnly ? 'r.data' : 'NULL::text'} AS data,
        ${dataOnly ? 'NULL::json' : 'row_to_json(r)'} AS detail, row_number() OVER () AS ordinal FROM (${source}) r`;
    });
    if (watermark) branches.push(`SELECT 'watermark', NULL::text, row_to_json(r), 0 FROM (${watermark.text}) r`);
    const sql = '/* ehr:' + identifier(label) + ' */ ' + branches.join(' UNION ALL ') + ' ORDER BY source, ordinal';
    this.#plans.push(() => this.query('EXPLAIN ' + sql, params(null), 'read'));
    const decode = result => {
      const rows = new Map(keys.map(key => [key, []]));
      let version;
      for (const { source, data, detail } of result.rows) {
        if (source === 'watermark') version = detail;
        else rows.get(source).push(detail ?? { data });
      }
      return { rows, version };
    };
    return {
      prefetch: async id => ({ id, ...decode(await this.query(sql, params(id), 'read')) }),
      build: (target, build, prefetched) => {
        const ids = this.#patients;
        if (whole ? ids !== undefined || target !== undefined :
          !ids || (single ? ids.length !== 1 || ids[0] !== target || !(this.isTransaction || this.#detached) : ids !== target)) {
          throw Error('Invalid clinical read scope');
        }
        const batch = prefetched && prefetched.id === target ? prefetched : decode(this.query(sql, params(target)));
        const previous = this.#batch;
        const rows = new Map(batch.rows);
        // A medication review can add tasks during a mutable chart build.
        if (single && !this.#detached) rows.delete('task_updates');
        this.#batch = { ids, rows };
        try { return build(); } finally { this.#batch = previous; }
      },
    };
  }
  chartOwners = new Map([['patients', 'patient'], ['encounters', 'column'], ['audit', 'column']]);
  patientRows(table, { columns = ['data'], key, ordered = true, includeShared = false, name = table } = {}) {
    this.chartOwners.set(table, key ? 'column' : 'json');
    const select = 'SELECT ' + columns.map(identifier).join(',') + ' FROM ' + identifier(table);
    const order = ordered ? ' ORDER BY rowid' : '';
    const patient = key ? identifier(key) : "ehr_text(data,'$.patientId')";
    const shared = includeShared ? ' OR ' + patient + ' IS NULL' : '';
    const dataOnly = columns.length === 1 && columns[0] === 'data';
    const all = this.input(name + '_all', select + order, 'none', dataOnly);
    const some = this.input(name, select + ' WHERE ' + patient + ' = ANY(?::text[])' + shared + order, 'ids', dataOnly);
    return { all: () => this.#patients ? some.all(this.#patients) : all.all() };
  }
  // A statement iterator receives a complete worker response. Keyset pages
  // bound memory while retaining a consistent snapshot during verification.
  *logRows(table, columns) {
    const key = table === 'sync_events' ? 'seq' : 'id';
    const page = this.prepare(`SELECT ${columns} FROM ${identifier(table)} WHERE ${key}>? ORDER BY ${key} LIMIT 1000`);
    const own = !this.isTransaction;
    if (own) this.exec('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
      let last = Number.MIN_SAFE_INTEGER;
      for (;;) {
        const rows = page.all(last);
        yield* rows;
        if (rows.length < 1000) break;
        last = rows.at(-1)[key];
      }
    } finally { if (own) this.exec('ROLLBACK'); }
  }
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
  // First delivery of a ward page records one event per patient. Reserve
  // sequence values and insert in bulk, signing each event in ID order.
  appendDeliveries(entries) {
    if (!entries.length) return;
    if (!this.isTransaction) throw Error('Delivery logging requires a transaction');
    this.exec("SELECT pg_advisory_xact_lock(hashtext(current_schema()),hashtext('chart_access'))");
    const head = this.prepare(`SELECT coalesce((SELECT hash FROM chart_access ORDER BY id DESC LIMIT 1),
      (SELECT hash FROM log_anchors WHERE tbl='chart_access')) AS previous,
      ARRAY(SELECT nextval(pg_get_serial_sequence('chart_access','id'))::text FROM generate_series(1,?::int)) AS ids`).get(entries.length);
    let previous = head.previous;
    const rows = entries.map(({ patientId, data }, i) => {
      const id = Number(head.ids[i]);
      if (!Number.isSafeInteger(id)) throw Error('Invalid delivery sequence');
      previous = this.seal(previous, id, patientId, data);
      return { id, patient_id: patientId, data, hash: previous };
    });
    this.prepare(`INSERT INTO chart_access (id,patient_id,data,hash)
      SELECT id,patient_id,data,hash FROM jsonb_to_recordset(?::jsonb) AS a(id bigint,patient_id text,data text,hash text)
      ORDER BY id`).run(JSON.stringify(rows));
    this.dirtyLogs = true;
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
      tables[tablename] = (await client.query('SELECT row_to_json(t) AS data FROM ' + identifier(tablename) + ' t ORDER BY ' + snapshotOrder(tablename))).rows.map(row => row.data);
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
      tables[name] = this.query('SELECT row_to_json(t) AS data FROM ' + identifier(name) + ' t ORDER BY ' + snapshotOrder(name)).rows.map(row => row.data);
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
