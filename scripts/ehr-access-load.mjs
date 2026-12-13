// Exercise the staff API with distinct active users, independently of password hashing.
// node scripts/ehr-access-load.mjs --users 2000 --patients 3000 --concurrency 32
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { parseArgs } from 'node:util';
import { staff } from '../ehr/care-teams.js';
import { expandDirectory } from '../ehr/access-log.js';
import { timingStats } from '../ehr/load-report.js';
import { generateData } from './ehr-generate.mjs';

const { values } = parseArgs({ options: {
  users: { type: 'string', default: '2000' }, patients: { type: 'string', default: '3000' },
  concurrency: { type: 'string', default: '32' },
} });
for (const [key, value] of Object.entries(values)) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(+value) || +value < 1) throw Error(`--${key} must be a positive integer.`);
}
const users = +values.users, patients = +values.patients, concurrency = Math.min(users, +values.concurrency);
// The isolated process puts all simulated staff behind one loopback address.
process.env.EHR_ENVIRONMENT = 'test';
process.env.EHR_RATE_LIMIT = String(users * 6);
const { createEhrApi } = await import('../server/ehr-api.mjs');
const clients = Array.from({ length: users }, (_, i) => {
  const id = 'load-doctor-' + i;
  staff.push({ id, name: 'Load Doctor ' + i, role: 'doctor' });
  return { id, patient: 'GEN-' + String(i % patients + 1).padStart(6, '0') };
});
const directory = await createTestSite(path.join(tmpdir(), 'ehis-access-load-'));
const databasePath = path.join(directory, 'ehr');
process.env.EHR_BACKUP_DIR = path.join(directory, 'backups');
let api, server;
try {
  api = createEhrApi({ databasePath });
  const db = new PostgresDatabase(databasePath);
  try { generateData(db, { patients }); } finally { db.close(); }
  server = createServer((req, res) => api.handle(req, res));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/ehr`;
  async function request(client, route, body, headers = {}) {
    const response = await fetch(base + route, {
      method: body ? 'POST' : 'GET', body: JSON.stringify(body),
      headers: { ...headers, 'X-EHR-Compact-Directory': '1', 'Content-Type': 'application/json', ...(client.cookie ? { Cookie: client.cookie } : {}) },
    });
    assert.equal(response.status, 200, route + ' returned ' + response.status);
    if (!client.cookie) {
      client.cookie = response.headers.get('set-cookie').split(';')[0];
      const data = expandDirectory(await response.json());
      assert.equal(data.currentUser.id, client.id);
      client.tags = { 'X-EHR-Staff-Directory': data.staffTag, 'X-EHR-Diagnosis-Catalogue': data.admin.diagnosisCodesTag };
      return;
    }
    return expandDirectory(await response.json());
  }
  async function run(label, action, parallel = concurrency, sample = clients) {
    const timings = [], start = performance.now(), queue = sample.values();
    await Promise.all(Array.from({ length: parallel }, async () => {
      for (const client of queue) {
        const begin = performance.now();
        await action(client);
        timings.push(performance.now() - begin);
      }
    }));
    console.log(JSON.stringify({ label, parallel, ...timingStats(timings), elapsedMs: Math.round(performance.now() - start) }));
  }
  console.log(JSON.stringify({ users, patients, concurrency, node: process.version }));
  await run('Warm up via demo ID card', client => request(client, '/session/id-card', { userId: client.id }), Math.min(concurrency, 4));
  const open = async (client, id, repeat) => {
    const result = await request(client, `/patients/${id}/access`, { reason: { kind: 'treatment' } });
    assert.equal(result.repeat, repeat);
  };
  await run('Check withheld chart', async client => assert.equal((await request(client, '/workspace?checkAccess=' + client.patient)).restricted, true));
  await run('Open distributed charts', client => open(client, client.patient, false));
  await run('Open same chart', client => open(client, 'DEMO-2048', false));
  await run('Repeat same chart', client => open(client, 'DEMO-2048', true));
  // One burst includes transfer and JSON parsing of the actual charts after the decisions above.
  await run('Deliver updated workspace', async client => {
    const data = await request(client, '/workspace', undefined, client.tags);
    const record = data.records.find(record => record.patient.id === client.patient);
    assert.ok(record.accessGiven && record.notes.length);
  }, concurrency, clients.slice(-concurrency));
} finally {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  api?.close();
  await removeTestSite(directory);
}
