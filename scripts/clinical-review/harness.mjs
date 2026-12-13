// Shared harness for the clinical-task simulations: an isolated EHR API on a temporary database.
// Usage: const ehr = await startEhr(); const alex = ehr.client('demo-andres'); const r = await alex('/workspace');
import { createTestSite, removeTestSite } from '../test-site.mjs';
import http from 'node:http';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const repo = fileURLToPath(new URL('../../', import.meta.url));
export const load = file => import(pathToFileURL(path.join(repo, file)).href);

export async function startEhr() {
  const { createEhrApi } = await load('server/ehr-api.mjs');
  const { demoPassword } = await load('server/ehr-security.mjs');
  const directory = await createTestSite(path.join(tmpdir(), 'ehr-sim-'));
  const databasePath = path.join(directory, 'ehr');
  const api = createEhrApi({ databasePath });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  // One signed-in session per call. role is the X-Demo-Role workspace header ('clinician', 'laboratory', 'radiology', ...).
  function client(userId = 'demo-andres', role = 'clinician', password = demoPassword) {
    let cookie;
    return async function request(route = '/workspace', method = 'GET', body, headers = {}) {
      if (!cookie && route !== '/session') {
        const signIn = await request('/session', 'POST', { userId, password });
        if (signIn.status >= 400) throw new Error(`Sign-in as ${userId} failed: ${JSON.stringify(signIn.data)}`);
      }
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': role, ...(cookie ? { Cookie: cookie } : {}), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      const text = await response.text();
      let data; try { data = JSON.parse(text); } catch { data = text; }
      return { status: response.status, data };
    };
  }
  async function close() {
    await new Promise(resolve => server.close(resolve));
    server.closeAllConnections?.();
    api.close();
    assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith('ehr-sim-'));
    await removeTestSite(directory);
  }
  return { origin, client, close, demoPassword, databasePath };
}

// Collects step outcomes per task and prints one line per step, then a JSON summary.
export function recorder() {
  const tasks = new Map();
  const step = (taskId, name, ok, evidence = '') => {
    if (!tasks.has(taskId)) tasks.set(taskId, []);
    tasks.get(taskId).push({ name, ok: Boolean(ok), evidence: String(evidence).slice(0, 300) });
    console.log(`#${taskId} ${ok ? 'OK  ' : 'FAIL'} ${name}${evidence ? ' — ' + String(evidence).slice(0, 200) : ''}`);
  };
  // Runs one task; a thrown error becomes a failed step instead of ending the whole run.
  const task = async (taskId, run) => { try { await run((name, ok, evidence) => step(taskId, name, ok, evidence)); } catch (error) { step(taskId, 'unexpected error', false, error.message); } };
  const summary = () => Object.fromEntries([...tasks].map(([id, steps]) => [id, { passed: steps.filter(s => s.ok).length, failed: steps.filter(s => !s.ok).map(s => s.name) }]));
  return { step, task, summary, details: () => Object.fromEntries(tasks) };
}
