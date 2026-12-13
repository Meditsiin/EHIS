import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoNow, setDemoNow, draftOrder, tomorrowMorning } from '../ehr/model.js';
import { demoPassword } from '../server/ehr-security.mjs';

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

test('a simulation server moves the demo clock forward only, stamps new entries with it and keeps it after a restart', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-clock-'));
  const databasePath = path.join(directory, 'ehr'), start = demoNow;
  try {
    let app = await serve({ databasePath, simulation: false });
    assert.equal((await app.request('/simulation/clock', 'POST', { now: '2026-12-04T14:00' })).status, 401, 'No clock route outside a simulation');
    await app.stop();

    app = await serve({ databasePath, simulation: true });
    assert.equal((await app.request('/simulation/clock', 'POST', { now: 'tomorrow' })).status, 400);
    assert.equal((await app.request('/simulation/clock', 'POST', { now: '2026-12-04T09:00' })).status, 409, 'Never backwards');
    assert.equal((await app.request('/simulation/clock', 'POST', { now: '2026-12-04T14:00' })).data.now, '2026-12-04T14:00:00+02:00');
    await app.request('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
    assert.equal((await app.request('/workspace')).data.now, '2026-12-04T14:00:00+02:00', 'The browser gets the clock with the workspace');
    const body = 'Seen after lunch. This is a fictional note.';
    assert.equal((await app.request('/notes', 'POST', { patientId: 'DEMO-2048', encounterId: 'current', kind: 'clinical', body })).status, 200);
    const note = (await app.request('/workspace')).data.records.find(record => record.patient.id === 'DEMO-2048').notes.find(item => item.body === body);
    assert.ok(Date.parse(note.time) >= Date.parse('2026-12-04T14:00:00+02:00'), 'New entries carry the moved time');
    await app.stop();

    setDemoNow(start);
    app = await serve({ databasePath, simulation: true });
    assert.equal((await app.request('/simulation/clock')).data.now, '2026-12-04T14:00:00+02:00', 'The clock survives a restart');
    await app.stop();
  } finally {
    setDemoNow(start);
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});


test('tomorrow blood collection follows the moved clock and Tallinn daylight saving', () => {
  const start = demoNow;
  try {
    for (const [now, expected] of [['2026-12-07T08:00:00+02:00', '2026-12-08T04:00:00.000Z'], ['2027-03-27T23:00:00+02:00', '2027-03-28T03:00:00.000Z'], ['2027-10-30T23:00:00+03:00', '2027-10-31T04:00:00.000Z']]) {
      setDemoNow(now);
      assert.equal(tomorrowMorning(), expected);
      assert.equal(draftOrder({ panelId: 'fbc', timing: 'tomorrow', priority: 'routine' }).scheduledAt, expected);
    }
  } finally { setDemoNow(start); }
});

test('a prescription written during the minute a dose is due plans that dose', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-clock-'));
  const databasePath = path.join(directory, 'ehr'), start = demoNow;
  const app = await serve({ databasePath, simulation: true });
  try {
    await app.request('/simulation/clock', 'POST', { now: '2026-12-04T14:00' });
    await app.request('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
    const saved = await app.request('/medications', 'POST', { patientId: 'DEMO-2048', drugId: 'atorvastatin', dose: '40 mg', route: 'Oral', frequency: 'At night', times: ['14:00'] });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    const medication = saved.data.records.find(record => record.patient.id === 'DEMO-2048').medications.find(item => item.drugId === 'atorvastatin');
    assert.equal(medication.start, '2026-12-04T12:00:00.000Z', 'Starts on the minute, not seconds after the due time');
  } finally {
    await app.stop();
    setDemoNow(start);
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
