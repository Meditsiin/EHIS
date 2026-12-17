import { parentPort, workerData } from 'node:worker_threads';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { checkpointSql, checkpointWriter, logSigner, sealedLogs } from './ehr-log-heads.mjs';

const { port, signal, connectionString, schema, max, readOnly } = workerData;
const wake = new Int32Array(signal);
pg.types.setTypeParser(20, value => {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw Error('Integer exceeds safe range');
  return number;
});
pg.types.setTypeParser(1700, Number);
// A new PostgreSQL backend re-reads catalogues and re-plans every statement, which
// costs seconds for the workspace reads. Keep one connection open between requests.
const pool = new pg.Pool({ connectionString, max, min: 1, keepAlive: true, keepAliveInitialDelayMillis: 30000,
  connectionTimeoutMillis: 10000, statement_timeout: 120000,
  options: '-c search_path=' + schema + ' -c timezone=UTC -c lock_timeout=10000' + (readOnly ? ' -c default_transaction_read_only=on' : '') });
pool.on('error', error => console.error('PostgreSQL connection error', error.code));
// Reuse plans for parameterized statements and repeated reads. pg prepares
// a named query on each connection that actually uses it.
const plans = new Map();
function statement(text, values) {
  let name = plans.get(text);
  if (!name && plans.size < 512 && (values.length || (/^SELECT /i.test(text) && !text.includes(';')))) {
    name = 'ehr_' + plans.size;
    plans.set(text, name);
  }
  return { name, text, values };
}
let tx, held;
async function reserve({ id, text, values }) {
  const start = performance.now(), client = await pool.connect(), acquired = performance.now();
  try {
    await client.query("BEGIN; SET LOCAL lock_timeout = '100ms'");
    await client.query(text, values);
    await client.query('SET LOCAL lock_timeout = DEFAULT');
    held = { id, client };
    return { reservation: id, poolMs: acquired - start, sqlMs: performance.now() - acquired };
  } catch (error) {
    try { await client.query('ROLLBACK'); client.release(); } catch { client.release(true); }
    throw error;
  }
}
async function execute({ action, text, values, reservation }) {
  if (reservation !== undefined) {
    if (tx || held?.id !== reservation) throw Error('Missing PostgreSQL reservation');
    tx = held.client;
    held = null;
  }
  if (action === 'close') {
    if (tx) tx.release(true);
    if (held) held.client.release(true);
    return pool.end();
  }
  const started = performance.now();
  if (action === 'begin') tx = await pool.connect();
  const borrowed = action === 'read' || !tx;
  const client = borrowed ? await pool.connect() : tx;
  const acquired = performance.now();
  try {
    const reply = await client.query(statement(text, values));
    const result = Array.isArray(reply) ? reply.at(-1) : reply;
    return { rows: result.rows, changes: result.rowCount ?? 0, poolMs: acquired - started, sqlMs: performance.now() - acquired };
  } catch (error) {
    if (action === 'begin') { tx.release(true); tx = null; }
    throw error;
  } finally {
    if (borrowed) client.release();
    if (action === 'end') { tx.release(); tx = null; }
  }
}
// Run an opening end to end on one pooled client. No lock is held waiting
// for a continuation on the clinical thread. Signing stays in Node.
let sign, headsPath, saveHeads;
async function opening(text, { params, viewerKeys, accessMs, check, entries, time, fixed }) {
  const start = performance.now(), client = await pool.connect(), acquired = performance.now();
  let calls = 0, sqlMs = 0, lockMs = 0;
  const query = async (sql, args) => {
    const before = performance.now();
    calls++;
    try { return await client.query(args ? statement(sql, args) : sql); }
    finally { sqlMs += performance.now() - before; }
  };
  const result = values => ({ ...values, calls, sqlMs, lockMs, poolMs: acquired - start });
  let broken = false;
  try {
    await query('BEGIN');
    const before = performance.now();
    const [stage] = (await query('SELECT ehr_stage_opening($2,$1,$4,$5,$3,$6,$7,$8,$9,$10,$11) AS head', params)).rows;
    lockMs = performance.now() - before;
    if (!stage?.head) {
      await query('ROLLBACK');
      return result({ stale: true });
    }
    const { ids = [], tick } = stage.head;
    let previous = stage.head.previous;
    const rows = ids.map((id, i) => {
      const entry = entries[i];
      if (!entry || !Number.isSafeInteger(id)) throw Error('Invalid opening sequence');
      entry.time = fixed ? new Date(Date.parse(time) + Number(tick) - ids.length + i + 1).toISOString() : time;
      const data = JSON.stringify(entry);
      previous = sign(previous, id, entry.patientId, data);
      return { id, patient_id: entry.patientId, data, hash: previous };
    });
    const now = Date.now();
    const [verified] = (await query(text, [...viewerKeys, now - accessMs, now, ...check, JSON.stringify(rows)])).rows;
    if (!verified.valid || verified.inserted !== rows.length) {
      await query('ROLLBACK');
      return result({ stale: true });
    }
    if (!headsPath || !ids.length) await query('COMMIT');
    else {
      await query("COMMIT; BEGIN; SELECT pg_advisory_xact_lock(hashtext(current_schema()),hashtext('log-heads'))");
      try {
        const stored = JSON.parse(await readFile(headsPath, 'utf8'));
        const { rows } = await query(checkpointSql, sealedLogs.map(table => stored[table]?.id ?? null));
        saveHeads(stored, rows);
        await query('COMMIT');
      } catch (error) {
        // The opening already committed. Let the normal checkpoint retry
        // without replaying the opening or issuing another log entry.
        await query('ROLLBACK');
        return result({ id: ids[0], retryHeads: true });
      }
    }
    return result({ id: ids[0] });
  } catch (error) {
    try { await query('ROLLBACK'); } catch { broken = true; }
    throw error;
  } finally { client.release(broken); }
}
// Independent snapshots must never run on another request's pinned client.
parentPort.on('message', async ({ id, text, values, action, key, path }) => {
  if (action === 'configureLog') {
    sign = logSigner(key);
    headsPath = path;
    saveHeads = checkpointWriter(path, sign);
    return;
  }
  try {
    const result = action === 'opening' ? await opening(text, values)
      : action === 'reserve' ? await reserve({ id, text, values }) : await execute({ action: 'read', text, values });
    parentPort.postMessage({ id, result });
  } catch (error) {
    parentPort.postMessage({ id, error: { message: error.message, code: error.code } });
  }
});
port.on('message', async request => {
  try {
    const result = await execute(request);
    port.postMessage({ result });
  } catch (error) {
    port.postMessage({ error: { message: error.message, code: error.code, position: error.position } });
  } finally {
    Atomics.store(wake, 0, 1);
    Atomics.notify(wake, 0);
  }
});
