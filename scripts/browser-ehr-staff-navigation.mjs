// Navigation, unsaved documentation and single-submit behavior on a fresh fictional site.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

const parent = await realpath(tmpdir());
const directory = await createTestSite(path.join(parent, 'ehr-navigation-'));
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
      const address = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (address) { clearTimeout(timer); resolve(address[0]); }
    });
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', code => { clearTimeout(timer); reject(new Error('Server exited: ' + code + output)); });
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const language of ['en', 'et']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 980 } });
    await context.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => { console.error(e.message); errors.push(e.message); });
    page.setDefaultTimeout(30000);
    assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
    await page.goto(url + '/');
    const patientList = page.locator('[data-patient-scope="all"]');
    const care = id => page.locator(`.care-nav [data-care="${id}"]`).click();
    const maya = 'DEMO-2048', leo = 'DEMO-2051';
    const checkIdentity = async id => {
      const header = page.locator(`.header-patient[data-patient-context="${id}"]`);
      await header.waitFor();
      assert.equal(await header.locator('.patient-name').textContent(), id === maya ? 'Maya Bennett' : 'Leo Anders');
      assert.equal(await header.locator('.patient-id').textContent(), '9900000' + id.slice(-4));
      assert.equal(await header.locator('.patient-name').getAttribute('aria-describedby'), 'selected-patient-identity');
    };
    const chart = async id => {
      await page.locator('.workarea-nav [data-care="patients"]').click();
      await clickChartControl(patientList);
      await page.locator(`[data-patient="${id}"]`).first().click();
      await checkIdentity(id);
    };
    await chart(maya); await chart(leo);
    await page.goBack(); await patientList.waitFor({ state: 'attached' });
    assert.equal(await page.locator('.header-patient').count(), 0);
    await page.goBack(); await checkIdentity(maya);
    await page.goForward(); await patientList.waitFor({ state: 'attached' });
    await page.goForward(); await checkIdentity(leo);

    if (language === 'en') {
      const sent = { orders: 0, medications: 0 };
      page.on('request', req => {
        const name = new URL(req.url()).pathname.split('/').at(-1);
        if (req.method() === 'POST' && Object.hasOwn(sent, name)) sent[name]++;
      });
      await care('lab');
      await page.locator('[data-order="fbc"]').click();
      assert.match(await page.locator('[data-submission-patient]').textContent(), /Leo Anders.*99000002051/);
      const submit = page.locator('[data-action="confirm-order"]');
      let release;
      const paused = new Promise(resolve => { release = resolve; });
      await page.route('**/api/ehr/orders', async route => { await paused; await route.continue(); }, { times: 1 });
      try {
        const prior = await page.evaluate(() => JSON.stringify(history.state));
        await submit.evaluate(button => { button.click(); button.click(); });
        await page.locator('#detail-dialog[aria-busy="true"]').waitFor();
        await page.goBack();
        await page.waitForFunction(expected => JSON.stringify(history.state) === expected, prior);
        assert.ok(await submit.isDisabled(), 'Back leaves the pending order in place without resubmitting it');
      } finally { release(); }
      await page.locator('#detail-dialog').waitFor({ state: 'hidden' });
      await page.goBack(); await page.locator('.care-nav [data-care="chart"][aria-current]').waitFor();
      await page.goForward(); await page.locator('.care-nav [data-care="lab"][aria-current]').waitFor();
      assert.equal(await submit.count(), 0);
      await care('medications');
      await page.locator('[data-action="new-prescription"]').click();
      await page.locator('#rx-search').fill('furosemide');
      await page.locator('[data-rx-pick="furosemide"]').click();
      await page.locator('#rx-route').selectOption('IV');
      await page.locator('#rx-dose').fill('30 mg');
      await page.locator('#rx-frequency').selectOption('Twice daily');
      assert.match(await page.locator('[data-submission-patient]').textContent(), /Leo Anders.*99000002051/);
      await page.locator('button[form="rx-form"]').evaluate(button => { button.click(); button.click(); });
      await page.locator('#rx-form').waitFor({ state: 'hidden' });
      await page.goBack(); await page.locator('.care-nav [data-care="lab"][aria-current]').waitFor();
      await page.goForward(); await page.locator('.care-nav [data-care="medications"][aria-current]').waitFor();
      assert.equal(await page.locator('#rx-form').count(), 0);
      assert.deepEqual(sent, { orders: 1, medications: 1 });
      // The service could have committed the order despite losing its response.
      await care('lab');
      await page.locator('[data-order="renal"]').click();
      await page.route('**/api/ehr/orders', route => route.fulfill({ status: 503, json: { error: 'Outcome unconfirmed' } }), { times: 1 });
      await submit.click();
      await page.locator('[data-submission-held]').waitFor();
      await submit.click();
      await page.locator('#detail-dialog .close-button').click();
      assert.equal(sent.orders, 2, 'The same dialog cannot retry an order with unknown outcome');
    }

    await care('chart');
    await care('documentation');
    const newNote = page.locator('[data-action="new-document"]').first();
    await newNote.click();
    const body = page.locator('#note-body');
    await page.locator('.rich-text-editor:has(#note-body) .rich-text-surface').fill('Unsaved fictional entry');
    assert.equal(await page.evaluate(() => dispatchEvent(new Event('beforeunload', { cancelable: true }))), false);
    const previous = await page.evaluate(() => JSON.stringify(history.state));
    const leave = async approve => {
      const dialog = page.waitForEvent('dialog');
      const navigation = page.goBack();
      const prompt = await dialog;
      assert.equal(prompt.type(), 'confirm');
      assert.match(prompt.message(), language === 'et' ? /salvestamata/ : /unsaved/);
      await (approve ? prompt.accept() : prompt.dismiss());
      await navigation;
    };
    await leave(false);
    await page.waitForFunction(expected => JSON.stringify(history.state) === expected, previous);
    assert.match(await body.inputValue(), /Unsaved fictional entry/);
    await checkIdentity(leo);
    await leave(true);
    await page.locator('.care-nav [data-care="chart"][aria-current]').waitFor();
    assert.equal(await body.count(), 0);
    await newNote.click();
    assert.match(await body.inputValue(), /Unsaved fictional entry/);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(language + ' staff chart navigation passed');
  }
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
  assert.equal(path.dirname(await realpath(directory)), parent);
  assert.ok(path.basename(directory).startsWith('ehr-navigation-'));
  await removeTestSite(directory);
}
