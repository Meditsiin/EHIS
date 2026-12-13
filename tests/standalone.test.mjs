import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('standalone EHIS starts with its workspace, portal, modules and Help documents', { timeout: 45000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-standalone-'));
  const child = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { ...process.env, EHR_DB_PATH: path.join(directory, 'ehr'), EHR_CLOCK_MODE: 'fixed', EHR_ENVIRONMENT: 'test', EHR_TLS_CERT: '', EHR_TLS_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let output = '';
  child.stderr.on('data', chunk => { output += chunk; });
  try {
    const origin = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('EHIS did not start: ' + output)), 15000);
      child.stdout.on('data', chunk => {
        output += chunk;
        const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) { clearTimeout(timer); resolve(match[0]); }
      });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`EHIS exited ${code}: ${output}`)); });
    });
    const request = (route, options = {}) => fetch(origin + route, { signal: AbortSignal.timeout(10000), ...options });
    assert.match(output, /EHIS local preview/);
    const workspace = await request('/', { redirect: 'manual' });
    assert.equal(workspace.status, 200);
    assert.equal(workspace.headers.get('cache-control'), 'no-store');
    assert.match(await workspace.text(), /<title>EHIS/);
    assert.match(workspace.headers.get('content-security-policy'), /script-src 'self'/);
    assert.match(workspace.headers.get('permissions-policy'), /camera=\(self\)/);
    for (const route of ['/app.js', '/i18n.js', '/language.js', '/style.css', '/portal/', '/portal.js', '/vendor/zxing.js']) {
      const response = await request(route);
      assert.match(response.headers.get('permissions-policy'), /camera=\(\)/, route);
      assert.equal(response.status, 200, route);
      if (route === '/portal/') assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.ok((await response.text()).length > 0, route);
    }
    assert.equal((await request('/src/app.js')).status, 404, 'The removed simulator is not served');
    for (const route of ['/docs/security.md', '/LICENSE', '/LICENSE-SERVICES.md', '/CHANGELOG.md']) assert.equal((await request(route)).status, 200, route);
    // Encoded separators survive URL normalisation; none may leave the public folders.
    for (const route of ['/docs/..%2fpackage.json', '/docs/..%5cpackage.json', '/docs%2f..%2fpackage.json', '/docs/..%2fserver/ehr-security.mjs', '/..%2fpackage.json', '/%2e%2e%2fpackage.json', '/docs/..%2f.git/config', '/docs/..%2f..%2fEHIS/package.json']) {
      const response = await request(route);
      assert.ok([403, 404].includes(response.status), `${route} answered ${response.status}`);
      assert.doesNotMatch(await response.text(), /"name": "ehis"|createSecurity|repositoryformatversion/, route);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff', `${route} carries the security headers`);
    }
    assert.equal((await request('/docs/security.md', { method: 'POST' })).status, 405);

    const account = await (await request('/api/ehr/session')).json();
    const signIn = await request('/api/ehr/session', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: 'demo-andres', password: account.demoPassword }),
    });
    assert.equal(signIn.status, 200);
    const headers = { Cookie: signIn.headers.get('set-cookie').split(';')[0] };
    const help = await request('/api/ehr/ops/docs', { headers });
    assert.equal(help.status, 200);
    const { documents } = await help.json();
    assert.ok(documents.length > 0, 'Help lists its documents');
    for (const document of documents) {
      const response = await request('/api/ehr/ops/docs/' + document.id, { headers });
      assert.equal(response.status, 200, document.title);
      assert.match((await response.json()).markdown, /^# /, document.title);
    }
  } finally {
    if (child.pid && child.exitCode === null) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
    assert.equal(path.dirname(directory), path.resolve(tmpdir()));
    assert.ok(path.basename(directory).startsWith('ehis-standalone-'));
    await rm(directory, { recursive: true, force: true });
  }
});
