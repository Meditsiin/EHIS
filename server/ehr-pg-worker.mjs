import { workerData } from 'node:worker_threads';
import pg from 'pg';

const { port, signal, connectionString, schema, max, readOnly } = workerData;
const wake = new Int32Array(signal);
pg.types.setTypeParser(20, value => {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw Error('Integer exceeds safe range');
  return number;
});
pg.types.setTypeParser(1700, Number);
const pool = new pg.Pool({ connectionString, max, connectionTimeoutMillis: 10000, statement_timeout: 120000,
  options: '-c search_path=' + schema + ' -c timezone=UTC -c lock_timeout=10000' + (readOnly ? ' -c default_transaction_read_only=on' : '') });
pool.on('error', error => console.error('PostgreSQL connection error', error.code));
// Reuse plans for parameterized statements and repeated reads. pg prepares
// a named query on each connection that actually uses it.
const plans = new Map();
let tx;
async function execute({ action, text, values }) {
  if (action === 'close') {
    if (tx) tx.release(true);
    return pool.end();
  }
  if (action === 'begin') tx = await pool.connect();
  const client = tx || pool;
  try {
    let name = plans.get(text);
    if (!name && plans.size < 512 && (values.length || (/^SELECT /i.test(text) && !text.includes(';')))) {
      name = 'ehr_' + plans.size;
      plans.set(text, name);
    }
    const reply = await client.query({ name, text, values });
    const result = Array.isArray(reply) ? reply.at(-1) : reply;
    return { rows: result.rows, changes: result.rowCount ?? 0 };
  } catch (error) {
    if (action === 'begin') { tx.release(true); tx = null; }
    throw error;
  } finally {
    if (action === 'end') { tx.release(); tx = null; }
  }
}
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
