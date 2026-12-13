import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

function serverUrl(server) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('EHR startup timed out: ' + output)), 30000);
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', code => { clearTimeout(timer); reject(new Error(`EHR exited ${code}: ${output}`)); });
    server.stderr.on('data', chunk => { output += chunk; });
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (Number(match?.[1])) { clearTimeout(timer); resolve(match[0]); }
    });
  });
}

// Each check owns a fixed-clock server, a disposable database and one Edge instance.
export async function withEhrBrowser(check) {
  const directory = await createTestSite(path.join(tmpdir(), 'ehr-browser-'));
  assert.equal(path.dirname(directory), path.resolve(tmpdir()));
  const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
    cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, HOST: '127.0.0.1', EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') },
  });
  try {
    const url = await serverUrl(server);
    const browser = await chromium.launch({ channel: 'msedge', headless: true });
    try { await check({ browser, url, directory }); }
    finally { await browser.close(); }
  } finally {
    if (server.pid && server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
    await removeTestSite(directory);
  }
}
