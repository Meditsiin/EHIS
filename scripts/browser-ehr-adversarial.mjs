// Shared navigation, nested windows, failed saves and portal recovery against a disposable database.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { clickChartControl } from './browser-ehr-controls.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-adversarial-shared-'));
const evidence = path.join(root, '.local-preview', 'ehr-adversarial');
await mkdir(evidence, { recursive: true });
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  cwd: root, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '', browser;
server.stderr.on('data', chunk => { output += chunk; });
const results = [], errors = [];
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'EHR startup timed out')), 15000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('error', reject);
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const [language, width] of [['en', 1440], ['et', 1440], ['en', 390], ['et', 390], ['et', 320]]) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: 844 }, reducedMotion: 'reduce' });
    await context.addInitScript(language => localStorage.setItem('ehis.language', language), language);
    const page = await context.newPage(); page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    const check = async name => {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `${language} ${width}px ${name}: page fits viewport`);
      if (await page.locator('dialog[open]').count()) {
        assert.equal(await page.evaluate(() => document.querySelector('dialog').contains(document.activeElement)), true, `${name}: focus stays in window`);
        assert.equal(await page.locator('dialog').evaluate(node => node.scrollWidth <= node.clientWidth + 1), true, `${name}: window has no horizontal clipping`);
      }
      results.push({ language, width, component: name, status: 'pass' });
    };
    const close = async () => { if (await page.locator('dialog[open]').count()) await page.locator('#detail-dialog .close-button').click(); };
    const navigation = async selector => {
      const target = page.locator(selector);
      if (!await target.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
      await target.click();
    };
    await page.goto(url + '/'); await page.locator('#signin-form').waitFor(); await check('Sign-in');
    await page.locator('.signin-accounts [data-user="demo-andres"]').click(); await page.locator('#signin-submit').click(); await page.locator('.user-menu').waitFor();
    const destinations = await page.locator('.workarea-nav [data-care]').evaluateAll(nodes => nodes.map(node => node.dataset.care));
    for (const id of destinations) {
      await navigation(`.workarea-nav [data-care="${id}"]`); await check(id);
      if (width > 780) assert.equal(await page.locator(`.workarea-nav [data-care="${id}"]`).evaluate(node => node === document.activeElement), true, 'Navigation retains keyboard position');
    }
    if (width <= 780) {
      await page.locator('[data-action="open-sidebar"]').click();
      assert.equal(await page.locator('main').getAttribute('inert'), '');
      await page.keyboard.press('Shift+Tab');
      assert.equal(await page.locator('#workarea-sidebar').evaluate(node => node.contains(document.activeElement)), true, 'Drawer traps keyboard focus');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('[data-action="open-sidebar"]').evaluate(node => node === document.activeElement), true);
    }
    await navigation('.workarea-nav [data-care="patients"]'); await clickChartControl(page.locator('[data-patient-scope="all"]')); await page.locator('[data-patient="DEMO-2048"]').first().click();
    const tabs = await page.locator('.care-nav [data-care]').evaluateAll(nodes => nodes.map(node => node.dataset.care));
    for (const id of tabs) { await page.locator(`.care-nav [data-care="${id}"]`).click(); await check('Chart: ' + id); }
    await page.locator('.care-nav [data-care="chart"]').click();
    await page.keyboard.press('/');
    assert.equal(await page.locator('#command-input, [data-action="open-command"], #chat-launcher').count(), 0, 'No command bar or chat when AI is off');
    await check('Patient navigation');
    await page.locator('[data-action="patient-details"]').first().click(); await check('Patient details');
    await page.locator('#detail-dialog [data-history]').click(); await check('Patient details → revision history');
    await close();
    await page.locator('[data-action="patient-details"]').first().click(); await page.locator('[data-edit-detail="address"]').click();
    await page.locator('#detail-address').fill('Review address retained after refusal');
    const route = '**/api/ehr/patients/DEMO-2048/details/contact';
    await page.route(route, handler => handler.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'The change could not be saved.' }) }));
    await page.locator('#detail-form button[type="submit"]').click(); await page.locator('#detail-error').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#detail-address').inputValue(), 'Review address retained after refusal');
    await check('Patient details: refused save preserves input'); await page.unroute(route); await close();
    await clickChartControl(page.locator('[data-orders="forms"]')); await check('Patient form library');
    await page.locator('[data-form-new]').first().click(); await check('Patient form and print identity');
    await page.evaluate(() => document.body.classList.add('printing-document'));
    await page.emulateMedia({ media: 'print' });
    assert.match(await page.locator('.print-only .dialog-patient').innerText(), /Maya Bennett/);
    assert.match(await page.locator('.print-only .dialog-patient').innerText(), /99000002048/);
    assert.equal(await page.locator('.print-only .dialog-patient').isVisible(), true);
    await page.emulateMedia({ media: 'screen' }); await page.evaluate(() => document.body.classList.remove('printing-document')); await close();
    await page.locator('[data-action="profile"]').click(); await check('Profile and language');
    assert.equal(await page.locator('[data-action="user-switch"]').count(), 0, 'Account switching uses sign-out'); await close();
    await navigation('[data-action="choose-unit"]'); await check('Hospital and unit picker'); await close();
    if (width <= 780) await page.keyboard.press('Escape');
    await page.locator('.care-nav [data-care="documentation"]').click();
    for (const dismiss of ['close', 'cancel', 'escape']) {
      await page.locator('[data-action="new-document"]').first().click();
      const surface = page.locator('.rich-text-editor:has(#note-body) .rich-text-surface');
      await surface.fill('Unsaved adversarial review entry');
      const dismissEntry = () => dismiss === 'escape' ? page.keyboard.press('Escape') : page.locator(dismiss === 'close' ? '#detail-dialog .close-button' : '#detail-dialog .dialog-footer [data-action="close-dialog"]').click();
      await dismissEntry();
      assert.equal(await page.locator('#note-form').isVisible(), true, dismiss + ' warns before losing text');
      assert.equal(await page.locator('#note-error').isVisible(), true);
      await surface.fill('Continued editing after the warning'); await dismissEntry();
      assert.equal(await page.locator('#note-form').isVisible(), true, 'Further edits require a fresh warning');
      await dismissEntry(); await page.locator('#note-form').waitFor({ state: 'hidden' });
      results.push({ language, width, component: 'Note dismissal: ' + dismiss, status: 'pass' });
    }
    // Both shared error paths must reveal refusals even above a sticky footer in a long mobile window.
    await page.locator('[data-action="new-document"]').first().click();
    const formRoute = '**/api/ehr/notes';
    await page.route(formRoute, handler => handler.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'The change could not be saved.' }) }));
    await page.locator('.rich-text-editor:has(#note-body) .rich-text-surface').fill('Retained after refusal');
    await page.locator('[data-note-save-final]').click(); await page.locator('#note-error').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#note-body').inputValue(), 'Retained after refusal');
    const fits = await page.locator('#note-error').evaluate(node => { const box = node.getBoundingClientRect(), footer = document.querySelector('.dialog-footer').getBoundingClientRect(); return box.top >= 0 && box.bottom <= footer.top; });
    assert.equal(fits, true, 'Save refusal is visible above the footer');
    await page.evaluate(async () => { const { showError } = await import('/views.js'); document.querySelector('dialog').scrollTop = 0; showError('The change could not be saved.', 'note-error'); });
    assert.equal(await page.locator('#note-error').evaluate(node => { const box = node.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; }), true);
    await page.screenshot({ path: path.join(evidence, `${language}-${width}-refused-note.png`) });
    await page.unroute(formRoute); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');

    const portal = await context.newPage(); portal.on('pageerror', error => errors.push(error.message));
    await portal.goto(url + '/portal/'); await portal.locator('[data-code="99000002048"]').click(); await portal.locator('#portal-sign-in button[type="submit"]').click(); await portal.locator('.portal-tabs').waitFor();
    const portalTabs = await portal.locator('[data-tab]').evaluateAll(nodes => nodes.map(node => node.dataset.tab));
    for (const id of portalTabs) { await portal.locator(`[data-tab="${id}"]`).click(); assert.equal(await portal.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'Portal ' + id + ' fits viewport'); results.push({ language, width, component: 'Portal: ' + id, status: 'pass' }); }
    await portal.locator('[data-tab="messages"]').click();
    await portal.locator('.rich-text-surface').fill('Please retain this message after a network error');
    await portal.locator('.portal-user').click();
    await portal.locator(`[data-language="${language === 'en' ? 'et' : 'en'}"]`).click();
    assert.equal(await portal.locator('#portal-message-text').inputValue(), 'Please retain this message after a network error', 'Changing language keeps the message');
    await portal.locator('.portal-user').click();
    await portal.locator(`[data-language="${language}"]`).click();
    let release, submissions = 0;
    const pending = new Promise(resolve => { release = resolve; });
    await portal.route('**/api/ehr/portal/messages', async handler => { submissions++; await pending; await handler.abort('failed'); });
    try { await portal.locator('#portal-message button[type="submit"]').dblclick(); assert.equal(submissions, 1, 'Repeated Send does not create duplicate submissions'); assert.equal(await portal.locator('[data-action="sign-out"]').isDisabled(), true, 'Sign-out waits for the pending change'); assert.equal(await portal.locator('[data-tab="health"]').isDisabled(), true, 'Navigation waits for the pending change'); }
    finally { release(); }
    await portal.locator('.dialog-error[role="alert"]').waitFor();
    assert.equal(await portal.locator('#portal-message button[type="submit"]').evaluate(node => node === document.activeElement), true, 'A refused portal action restores keyboard focus');
    assert.equal(await portal.locator('#portal-message-text').inputValue(), 'Please retain this message after a network error');
    await portal.locator('[data-tab="measurements"]').click(); await portal.locator('[data-value]').first().fill('123');
    await portal.locator('.portal-user').click();
    await portal.locator(`[data-language="${language === 'en' ? 'et' : 'en'}"]`).click();
    assert.equal(await portal.locator('[data-value]').first().inputValue(), '123', 'Changing language keeps measurements');
    await portal.locator('.portal-user').click();
    await portal.locator(`[data-language="${language}"]`).click();
    await portal.route('**/api/ehr/portal/measurements', handler => handler.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'The change could not be saved.' }) }));
    await portal.locator('#portal-measurement button[type="submit"]').click(); await portal.locator('.dialog-error[role="alert"]').waitFor();
    assert.equal(await portal.locator('[data-value]').first().inputValue(), '123');
    const networkMessage = await portal.evaluate(async () => (await import('/i18n.js')).t('The local demo server could not be reached. Your changes have not been saved.'));
    await portal.route('**/api/ehr/portal/logout', handler => handler.abort('failed'));
    await portal.locator('[data-action="sign-out"]').click(); await portal.locator('.dialog-error[role="alert"]').filter({ hasText: networkMessage }).waitFor();
    assert.equal(await portal.locator('.portal-tabs').isVisible(), true, 'Failed sign-out does not pretend the session ended');
    results.push({ language, width, component: 'Portal: refused messages/measurements and failed sign-out', status: 'pass' });
    console.log(`PASS shared EHR review: ${language}, ${width}px`);
    await context.close();
  }
  assert.deepEqual(errors, []);
  await writeFile(path.join(evidence, 'shared-review.json'), JSON.stringify(results, null, 2));
  console.log(`PASS ${results.length} component and recovery checks`);
} finally {
  await browser?.close();
  const stopped = once(server, 'exit'); server.kill(); await stopped;
  assert.equal(path.dirname(directory), path.resolve(tmpdir()));
  await removeTestSite(directory);
}
