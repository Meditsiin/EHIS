// One asynchronous HTTP listener dispatches each request to an isolated
// clinical worker, including requests sharing a keep-alive connection.
const count = Number(process.env.EHR_INSTANCES || 4);
if (!Number.isInteger(count) || count < 2 || count > 16) throw Error('EHR_INSTANCES must be 2–16.');
if (process.env.EHR_DB_PATH === ':memory:') throw Error('Workers must share a PostgreSQL schema.');
process.env.EHR_REQUEST_WORKERS = String(count);
await import('./serve.mjs');
