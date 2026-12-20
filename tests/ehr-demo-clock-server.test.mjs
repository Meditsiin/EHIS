import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { demoNow, setDemoNow } from '../ehr/model.js';

// Kept apart from the demo clock unit tests, whose afterEach clears the server's request clock provider.
const initial = demoNow;

async function serve(options) {
  const api = createEhrApi(options);
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let cookie = '';
  const request = async (route, method = 'GET', body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/ehr${route}`, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, body: body && JSON.stringify(body) });
    cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
    return { status: response.status, data: await response.json() };
  };
  return { request, stop: async () => { await new Promise(resolve => server.close(resolve)); api.close(); } };
}

test('a demo server moves the clock forward only, stamps new entries with it and keeps it after a restart', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-clock-'));
  const databasePath = path.join(directory, 'ehr'), moved = '2026-12-04T14:00:00+02:00';
  try {
    let app = await serve({ databasePath, simulation: false });
    assert.equal((await app.request('/simulation/clock', 'POST', { now: '2026-12-04T14:00' })).status, 401, 'Only a demo server moves the clock');
    await app.stop();
    app = await serve({ databasePath, simulation: true });
    assert.equal((await app.request('/simulation/clock', 'POST', { now: 'tomorrow' })).status, 400);
    assert.equal((await app.request('/simulation/clock', 'POST', { now: '2026-12-04T09:00' })).status, 409, 'Never backwards');
    assert.equal((await app.request('/simulation/clock', 'POST', { now: '2026-12-04T14:00' })).data.now, moved);
    await app.request('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
    assert.equal((await app.request('/workspace')).data.now, moved, 'The browser gets the clock with the workspace');
    const body = 'Seen after lunch. This is a fictional note.';
    assert.equal((await app.request('/notes', 'POST', { patientId: 'DEMO-2048', encounterId: 'current', kind: 'clinical', body })).status, 200);
    const note = (await app.request('/workspace')).data.records.find(record => record.patient.id === 'DEMO-2048').notes.find(item => item.body === body);
    assert.ok(Date.parse(note.time) >= Date.parse(moved), 'New entries carry the moved time');
    const saved = await app.request('/medications', 'POST', { patientId: 'DEMO-2048', drugId: 'atorvastatin', dose: '40 mg', route: 'Oral', frequency: 'At night', times: ['14:00'] });
    assert.equal(saved.data.records.find(record => record.patient.id === 'DEMO-2048').medications.find(item => item.drugId === 'atorvastatin').start, '2026-12-04T12:00:00.000Z', 'A dose due this minute is planned');
    await app.stop();
    setDemoNow(initial);
    app = await serve({ databasePath, simulation: true });
    assert.equal((await app.request('/simulation/clock')).data.now, moved, 'The clock survives a restart');
    await app.stop();
  } finally {
    setDemoNow(initial);
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
