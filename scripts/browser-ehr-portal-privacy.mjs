// Patient portal navigation and session boundaries on a temporary fictional installation.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { patientRecords } from '../ehr/model.js';

const directory = await createTestSite(path.join(tmpdir(), 'ehr-portal-privacy-'));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key === 'EHR_POSTGRES_URL' || !/^(?:EHR_|ANTHROPIC_|OPENAI_)/i.test(key)));
const server = spawn(process.execPath, ['scripts/serve.mjs', ...(process.env.EHR_TEST_DIST === '1' ? ['--dist'] : []), '--port', '0'], {
  cwd: fileURLToPath(new URL('../', import.meta.url)), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...env, HOST: '127.0.0.1', EHR_ENVIRONMENT: 'test', EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') },
});
let browser, output = '';
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Startup timed out')), 30000);
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (Number(match?.[1])) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('exit', () => { clearTimeout(timer); reject(new Error(output)); });
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ locale: 'en-GB', serviceWorkers: 'block' });
  const errors = [], workspace = '.portal-workspace, .portal-print-header';
  const portal = async () => {
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url + '/portal/');
    return page;
  };
  const signIn = async (page, id) => {
    const patient = patientRecords.find(row => row.patient.id === id).patient;
    await page.locator('[data-signin-method="smart-id"]').click();
    await page.locator('#portal-code').fill(patient.personalCode);
    await page.locator('#portal-signin-submit').click();
    await page.locator('[data-phone-confirm]').click();
    await page.locator('.portal-user').filter({ hasText: patient.name }).waitFor();
  };
  const signOut = async page => {
    const finished = page.waitForResponse(response => response.url().endsWith('/portal/logout'));
    await page.locator('[data-action="sign-out"]:visible').first().click();
    assert.equal((await finished).status(), 200);
  };
  const signedOut = async page => {
    await page.locator('#portal-sign-in').waitFor();
    assert.equal(await page.locator(workspace).count(), 0);
  };
  const tab = async (page, name) => {
    const active = page.locator('nav [data-tab="' + name + '"]');
    await active.click();
    await page.locator('nav [data-tab="' + name + '"][aria-current="page"]').waitFor();
  };
  const first = await portal();
  await signIn(first, 'DEMO-2048');
  await tab(first, 'messages');
  const draft = 'Fictional unsent draft';
  await first.locator('#portal-message .rich-text-surface').fill(draft);
  await tab(first, 'health');

  // Hold a real response so we can inspect the document during Back navigation.
  const resume = Promise.withResolvers();
  await first.route('**/api/ehr/portal/me', async route => {
    await resume.promise;
    await route.continue();
  }, { times: 1 });
  const held = first.waitForRequest('**/api/ehr/portal/me');
  await first.goBack();
  await held;
  assert.ok(await first.locator('#portal-privacy').isVisible());
  assert.equal(await first.locator(workspace).count(), 0);
  resume.resolve();
  await first.locator('#portal-message').waitFor();
  assert.equal(await first.locator('#portal-message-text').inputValue(), draft);
  await first.goForward();
  await first.locator('#portal-health-search').waitFor();
  // Emulate the browser's page-cache lifecycle in addition to real history traversal.
  const hidden = await first.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    return document.querySelector('#portal').hidden && !document.querySelector('#portal').childElementCount;
  });
  assert.equal(hidden, true);
  await first.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await first.locator('#portal-health-search').waitFor();
  console.log('Portal restore waits for current data and restores drafts only for the same session.');
  const second = await portal();
  await second.locator('.portal-user').waitFor();
  await signOut(second);
  await signedOut(first);
  await first.goBack();
  await signedOut(first);
  await first.goForward();
  await signedOut(first);
  await signedOut(second);
  console.log('Portal logout cleared both tabs and their history views.');

  // A new sign-in on an already-open sign-in page must not transfer the new account
  // into an old document. No old draft or print view may follow the account change.
  await signIn(second, 'DEMO-2048');
  await tab(second, 'messages');
  assert.equal(await second.locator('#portal-message-text').inputValue(), '');
  await signIn(first, 'DEMO-2051');
  await signedOut(second);
  await second.goBack();
  await signedOut(second);
  await tab(first, 'messages');
  assert.equal(await first.locator('#portal-message-text').inputValue(), '');
  const active = await portal();
  await active.locator('.portal-user').waitFor();
  const timedOut = active.waitForResponse(response => response.url().endsWith('/portal/logout'));
  await active.clock.setFixedTime(new Date(Date.now() + 16 * 60000));
  await active.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.equal((await timedOut).status(), 200);
  await signedOut(first);
  await signedOut(active);
  const retry = active.locator('[data-retry-logout]');
  async function interruptLogout() {
    await signIn(active, 'DEMO-2048');
    await active.route('**/api/ehr/portal/logout', route => route.abort('failed'), { times: 1 });
    await active.locator('[data-action="sign-out"]:visible').first().click();
    await retry.waitFor();
    assert.equal(await active.locator(workspace + ', #portal-sign-in').count(), 0);
    assert.ok(await active.locator('#portal-privacy').isVisible());
  }
  // Keep the local lock across reload until retry invalidates the original session.
  await interruptLogout();
  await active.reload();
  await retry.waitFor();
  const confirmation = active.waitForResponse(response => response.url().endsWith('/portal/logout'));
  await retry.click();
  assert.equal((await confirmation).status(), 200);
  await signedOut(active);
  const status = async () => (await context.request.get(url + '/api/ehr/portal/session/status')).json();
  assert.equal((await status()).authenticated, false);
  // A different sign-in invalidates the previous session and ends the pending retry.
  await interruptLogout();
  await signIn(first, 'DEMO-2051');
  await signedOut(active);
  assert.equal(await retry.count(), 0);
  assert.equal((await status()).authenticated, true);
  await signOut(first);
  await signedOut(first);
  assert.deepEqual(errors, []);
  console.log('Portal privacy: blocked restore, draft isolation, page cache, Back/Forward, cross-tab logout, account change, idle lock and retry after interrupted logout passed.');
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
  assert.equal(path.dirname(directory), path.resolve(tmpdir()));
  assert.ok(path.basename(directory).startsWith('ehr-portal-privacy-'));
  await removeTestSite(directory);
}
