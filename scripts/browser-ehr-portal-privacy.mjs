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
  const setHidden = hidden => first.evaluate(hidden => {
    if (hidden) Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    else delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  const refocus = () => first.evaluate(() => window.dispatchEvent(new Event('focus')));
  await signIn(first, 'DEMO-2048');
  const viewport = first.viewportSize();
  for (const [width, language] of [[1440, 'en'], [960, 'et'], [820, 'en'], [390, 'et']]) {
    await first.setViewportSize({ width, height: 480 });
    assert.equal(await first.locator('.portal-languages').isVisible(), false);
    await first.locator('.portal-user').click();
    assert.ok(await first.locator('#portal-profile .portal-languages').isVisible());
    await first.locator('[data-language="' + language + '"]').click();
    const logout = first.getByRole('button', { name: language === 'et' ? 'Logi välja' : 'Sign out', exact: true });
    const bounds = await logout.boundingBox();
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 480, 'Sign out fits on a short screen');
    await tab(first, 'access');
    const profile = first.locator('.portal-user');
    const profileBounds = await profile.boundingBox();
    await first.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    assert.deepEqual(await logout.boundingBox(), bounds, 'Sign out stays in place after scrolling and changing sections');
    assert.deepEqual(await profile.boundingBox(), profileBounds, 'The profile button stays in the header');
    await profile.click();
    await first.keyboard.press('Escape');
    assert.equal(await first.locator('#portal-profile').isVisible(), false);
    assert.ok(await first.locator('nav [aria-current="page"]').evaluate(active => {
      const nav = active.closest('nav').getBoundingClientRect(), item = active.getBoundingClientRect();
      return item.top >= nav.top - 1 && item.bottom <= nav.bottom + 1 && item.left >= nav.left - 1 && item.right <= nav.right + 1;
    }), 'The selected section stays visible in the scrolling menu');
    await tab(first, 'overview');
  }
  await first.setViewportSize(viewport);
  await tab(first, 'messages');
  const draft = 'Fictional unsent draft';
  const editor = first.locator('#portal-message .rich-text-surface');
  await editor.fill(draft);
  const statusPath = '**/api/ehr/portal/session/status';
  for (const [width, language] of [[1440, 'en'], [960, 'et'], [390, 'et']]) {
    await first.setViewportSize({ width, height: 600 });
    await first.locator('.portal-user').click();
    await first.locator('[data-language="' + language + '"]').click();
    await editor.focus();
    await first.keyboard.press('Home');
    await first.keyboard.press('ArrowRight');
    const field = await editor.elementHandle();
    const editingState = () => field.evaluate(node => ({
      connected: node.isConnected, focused: document.activeElement === node, caret: getSelection().anchorOffset,
      scroll: window.scrollY, text: node.innerText, covered: !document.querySelector('#portal-privacy').hidden,
    }));
    const before = await editingState();
    const release = Promise.withResolvers();
    await first.route(statusPath, async route => { await release.promise; await route.continue(); }, { times: 1 });
    await setHidden(true);
    assert.deepEqual(await editingState(), before, 'Hiding the tab leaves the draft in place');
    const checking = first.waitForRequest(statusPath);
    await setHidden(false);
    await checking;
    await refocus();
    await first.waitForTimeout(300);
    assert.deepEqual(await editingState(), before, 'A slow check leaves the editor usable without a privacy screen');
    const checked = first.waitForResponse(statusPath);
    release.resolve();
    await (await checked).finished();
    assert.deepEqual(await editingState(), before, 'Returning preserves the editor, caret and reading position');
    await field.dispose();
  }
  await first.setViewportSize(viewport);
  await setHidden(true);
  await first.route(statusPath, route => route.abort('failed'), { times: 2 });
  await setHidden(false);
  await first.locator('[data-retry]').waitFor();
  assert.equal(await first.locator(workspace).count(), 0, 'Failed access checks hide patient information');
  await first.locator('[data-retry]').click();
  await editor.waitFor();
  assert.equal(await first.locator('#portal-message-text').inputValue(), draft);
  console.log('Portal tab switches preserved editing on desktop, tablet and phone. Failed checks required a retry.');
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
  // Switching between visible windows can fire focus without visibilitychange.
  await signIn(first, 'DEMO-2048');
  await context.clearCookies({ name: 'ehr_portal' });
  await refocus();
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
