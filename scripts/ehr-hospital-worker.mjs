// Profile the same server entry point and keep-alive settings as the cluster.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { staff } from '../ehr/care-teams.js';
import { PostgresDatabase, postgresUrl } from '../server/ehr-postgres.mjs';
import { completed } from '../server/ehr-profile.mjs';

assert(process.send && process.env.EHR_ENVIRONMENT === 'test');
assert.match(new URL(postgresUrl()).pathname, /^\/ehis_test_[a-f0-9]{32}$/);
const users = Number(process.env.EHR_LOAD_STAFF);
for (let i = 0; i < users; i++) {
  const role = i % 10 === 8 ? 'laboratory' : i % 10 >= 5 && i % 10 < 8 ? 'nurse' : 'doctor';
  staff.push({ id: 'load-' + i, name: 'Training staff ' + i, role, wardId: '4b', admin: i % 10 === 9 });
}
let started, stats, peak, routes;
completed.subscribe(({ key, status, ...values }) => {
  if (!stats) return;
  const row = routes[key] ??= { requests: 0 };
  row.requests++;
  for (const [field, value] of Object.entries(values)) row[field] = (row[field] || 0) + value;
});
const query = PostgresDatabase.prototype.query;
// Only count the SQL verb and table. Parameters and session data stay private.
const labels = new Map();
PostgresDatabase.prototype.query = function (text, ...args) {
  const start = performance.now();
  const stage = stats;
  function record(calls = 1) {
    if (stage) {
      const batch = text.match(/^\/\* ehr:"(\w+)"/)?.[1];
      if (!labels.has(text)) labels.set(text, batch ? 'batch ' + batch : text.includes('pg_advisory') ? 'advisory lock' :
        (text.match(/^\s*(\w+)/)?.[1] || '') + ' ' + (text.match(/\b(?:FROM|UPDATE|INTO)\s+"?(\w+)/i)?.[1] || ''));
      const label = labels.get(text);
      const entry = stage[label] ??= { calls: 0, ms: 0 };
      entry.calls += calls;
      entry.ms += performance.now() - start;
    }
  }
  if (args[1] === 'opening') return query.call(this, text, ...args).then(result => { record(result.calls); return result; }, error => { record(); throw error; });
  if (['read', 'reserve'].includes(args[1])) return query.call(this, text, ...args).finally(record);
  try { return query.call(this, text, ...args); } finally { record(); }
};
setInterval(() => { peak = Math.max(peak, process.memoryUsage.rss()); }, 500).unref();
process.on('message', message => {
  if (message === 'start') {
    started = performance.eventLoopUtilization();
    stats = {};
    routes = {};
    peak = process.memoryUsage.rss();
    process.send('started');
  } else if (message === 'stats') {
    process.send({ stats, routes, peak, utilization: performance.eventLoopUtilization(started).utilization });
    stats = null;
  }
});
process.on('disconnect', () => process.exit());
await import('./serve.mjs');
