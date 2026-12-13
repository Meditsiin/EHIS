// A browser and two independent local installations. Only fictional records cross the loopback connection.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { startEhr, repo } from './clinical-review/harness.mjs';

export async function withStaffPage(check, { nativeHistory = false } = {}) {
  const built = process.env.EHR_TEST_DIST === '1';
  // This script runs in its own test process. Both installations must use their own generated settings.
  for (const name of Object.keys(process.env)) {
    if (name !== 'EHR_POSTGRES_URL' && /^(EHR_|ANTHROPIC_|OPENAI_)/i.test(name)) delete process.env[name];
  }
  process.env.EHR_LOCATOR_KEY = randomUUID();
  process.env.EHR_ENVIRONMENT = 'test';
  process.env.EHR_SYNC_INTERVAL = '0';
  process.env.EHR_BACKUP_COPIES = '0';
  const directory = await createTestSite(path.join(tmpdir(), 'ehr-outside-'));
  const server = spawn(process.execPath, ['scripts/serve.mjs', ...(built ? ['--dist'] : []), '--port', '0'], {
    cwd: repo, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HOST: '127.0.0.1', EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') },
  });
  let browser, output = '';
  server.stderr.on('data', chunk => { output += chunk; });
  try {
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 20000);
      server.stdout.on('data', chunk => {
        output += chunk;
        const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
        if (Number(match?.[1])) { clearTimeout(timer); resolve(match[0]); }
      });
      server.once('exit', () => { clearTimeout(timer); reject(new Error(output)); });
    });
    const { demoPassword } = await import('../server/ehr-security.mjs');
    browser = await chromium.launch({ channel: 'msedge', headless: true,
      ...(nativeHistory ? { ignoreDefaultArgs: ['--disable-back-forward-cache'] } : {}) });
    const context = await browser.newContext({ locale: 'en-GB', viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(15000);
    const local = async (route, data) => {
      const response = await page.request.fetch(url + '/api/ehr' + route, { method: data ? 'POST' : 'GET', data, headers: { 'X-Demo-Role': 'clinician' } });
      assert.equal(response.status(), 200, await response.text());
      return response.json();
    };
    await local('/session', { userId: 'demo-andres', password: demoPassword });
    await check({ page, url, local, demoPassword });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if (server.exitCode === null && server.signalCode === null) {
      const stopped = once(server, 'exit');
      server.kill();
      await stopped;
    }
    assert.equal(path.dirname(directory), path.resolve(tmpdir()));
    assert.ok(path.basename(directory).startsWith('ehr-outside-'));
    await removeTestSite(directory);
  }
}

export async function withPartner(check) {
  await withStaffPage(async ({ page, url, local }) => {
    const peer = await startEhr();
    try {
      const partner = peer.client();
      const remote = async (route, body) => {
        const response = await partner(route, body ? 'POST' : 'GET', body);
        assert.equal(response.status, 200, response.data?.error);
        return response.data;
      };
      const peerId = (await remote('/admin/sync')).identity.id;
      await local('/admin/sync/peers', { id: peerId, name: 'Fictional Hospital C', url: peer.origin });
      await remote('/admin/sync/peers', { id: (await local('/admin/sync')).identity.id, name: 'Fictional Hospital A', url });
      await check({ page, url, remote, local, peerId });
    } finally { await peer.close(); }
  });
}
