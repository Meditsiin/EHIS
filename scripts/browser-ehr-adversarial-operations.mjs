import { administrationTabsFor } from '../ehr/navigation.js';
// Regression checks from the operations and teamwork usability review, with disposable patient data.
import { openAdminView } from './browser-ehr-controls.mjs';
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chromium } from 'playwright';

const directory = await createTestSite(path.join(tmpdir(), 'ehr-adversarial-operations-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let output = '', browser;
const errors = [];
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 15000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('error', reject);
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const language of ['en', 'et']) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url + '/');
    await page.locator('.signin-accounts [data-user="demo-andres"]').click();
    await page.locator('#signin-submit').click();
    await page.locator('.user-menu').waitFor();
    const close = async () => { if (await page.locator('dialog[open]').count()) await page.locator('dialog[open] .dialog-header .close-button').click(); };
    const navigate = async selector => {
      await close();
      if (!await page.locator(selector).isVisible()) await page.locator('[data-action="open-sidebar"]').click();
      await page.locator(selector).click();
    };
    const team = async tab => { await navigate('.workarea-nav [data-care="teamwork"]'); await page.locator(`[data-tw-tab="${tab}"]`).click(); };
    const submit = async id => { await page.locator(`button[form="${id}"]`).click(); await page.locator('#' + id).waitFor({ state: 'hidden' }); };

    await navigate('[data-ops-module="reports"]');
    await page.locator('[data-rep-tab="builder"]').click();
    await page.locator('#rep-spec-filterField').selectOption({ index: 1 });
    assert.equal(await page.locator('#rep-spec-filterValue').isEnabled(), true, 'Selecting a report filter enables its value');
    await page.locator('#rep-spec-filterValue').fill('Review filter');
    await page.locator('#rep-spec-filterField').selectOption('');
    assert.equal(await page.locator('#rep-spec-filterValue').isDisabled(), true);
    assert.equal(await page.locator('#rep-spec-filterValue').inputValue(), '');
    await page.locator('#rep-spec-dataset').selectOption('dischargeDelays');
    await page.locator('#rep-spec-measure').selectOption('days');
    await page.locator('#rep-spec-dataset').selectOption('admissions');
    assert.equal(await page.locator('#rep-spec-measure').inputValue(), 'count', 'A new dataset resets an incompatible measure');
    await page.locator('[data-rep-run]').click();
    await page.locator('[data-rep-run]:not([disabled])').waitFor();
    assert.equal(await page.locator('.dialog-error').count(), 0);
    await page.locator('[data-rep-tab="evaluation"]').click();
    await page.locator('#rep-period').selectOption('year');
    await page.locator('#rep-date').fill('2025');
    await page.locator('#rep-date').blur();
    await page.locator('#rep-period').selectOption('day');
    assert.match(await page.locator('#rep-date').inputValue(), language === 'et' ? /01\.01\.2025/ : /01\/01\/2025/);
    console.log(language + ': report filters, compatible measures and period switching PASS');

    await team('stock');
    await page.locator('[data-tw-stock-count="amlodipine"]').click();
    await page.locator('#tw-quantity').fill('999');
    await page.locator('#tw-drug').selectOption('ondansetron');
    const workspace = await (await page.request.get(url + '/api/ehr/workspace')).json();
    const stock = workspace.teamwork.stock.find(row => row.unitId === 'medicine' && row.drugId === 'ondansetron');
    assert.equal(await page.locator('#tw-quantity').inputValue(), String(stock?.quantity ?? ''), 'Changing stock medicine clears the previous count');
    await page.locator('#tw-drug').selectOption('amlodipine');
    const amlodipine = workspace.teamwork.stock.find(row => row.unitId === 'medicine' && row.drugId === 'amlodipine');
    assert.equal(await page.locator('#tw-quantity').inputValue(), String(amlodipine.quantity));
    await close();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Stock table scrolls within the page on mobile');
    assert.equal(await page.locator('.table-scroll table').count(), 1);
    await page.setViewportSize({ width: 1440, height: 1000 });

    await team('messages');
    await page.locator('[data-tw-message-new]').click();
    await page.locator('#tw-patient-search').fill('99000002048');
    await page.locator('#tw-patient-search').press('Enter');
    assert.equal(await page.locator('#tw-patient').inputValue(), 'DEMO-2048');
    assert.match(await page.locator('#tw-patient option:checked').innerText(), /99000002048/);
    await close();
    await team('handovers');
    await page.locator('[data-tw-handover-new]').click();
    await page.locator('#tw-handover-select').selectOption(['DEMO-2048']);
    await page.locator('[data-tw-handover-prepare]').click();
    await page.locator('[data-tw-handover-patient="DEMO-2048"] [data-isbar="recommendation"]').fill('Keep this clinical handover draft.');
    await page.locator('[data-tw-handover-prepare]').click();
    assert.equal(await page.locator('[data-isbar="recommendation"]').inputValue(), 'Keep this clinical handover draft.', 'Preparing twice preserves the draft');
    await page.locator('#tw-handover-select').selectOption(['DEMO-2048', 'DEMO-2051']);
    assert.equal(await page.locator('[data-tw-handover-patient]').count(), 2);
    assert.equal(await page.locator('[data-tw-handover-patient="DEMO-2048"] [data-isbar="recommendation"]').inputValue(), 'Keep this clinical handover draft.');
    await page.locator('#tw-handover-select').selectOption(['DEMO-2051']);
    assert.equal(await page.locator('[data-tw-handover-patient="DEMO-2048"]').count(), 0, 'Removing a selected patient removes it from the packet');
    await close();
    console.log(language + ': stock count isolation, mobile stock, patient identity and handover draft PASS');

    await navigate('[data-ops-module="system"]');
    await page.locator('[data-ops-tab="retention"]').click();
    await page.locator('#ops-ret-clinical').fill('35');
    await page.locator('[data-ops-action="add-rule"]').click();
    assert.equal(await page.locator('#ops-ret-clinical').inputValue(), '35', 'Adding an archive rule preserves edited retention values');
    await page.locator('[data-ops-action="remove-rule"]').last().click();
    assert.equal(await page.locator('#ops-ret-clinical').inputValue(), '35');
    // Visit each operations subview on desktop and a phone; data stays within its scroll container.
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      for (const tab of ['status', 'database', 'backups', 'retention', 'alerts', 'performance']) {
        await page.locator(`[data-ops-tab="${tab}"]`).click();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `System ${tab} fits ${width}px`);
      }
    }
    console.log(language + ': retention draft and all System subviews PASS');
    if (language === 'en') {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await navigate('[data-action="administration"]');
      const adminTabs = administrationTabsFor({ admin: true }).map(([id]) => id);
      assert.equal(await page.locator('[data-admin-group]').count(), 6, 'Administration keeps six tabs');
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
        for (const tab of adminTabs) {
          await openAdminView(page, tab);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Administration ${tab} fits ${width}px`);
        }
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
      await openAdminView(page, 'catalogues');
      const catalogues = await page.locator('[data-catalogue-id]').evaluateAll(nodes => nodes.map(node => node.dataset.catalogueId));
      for (const id of catalogues) {
        const catalogue = page.locator(`[data-catalogue-id="${id}"]`);
        await catalogue.locator(':scope > summary').click();
        await catalogue.locator('[data-adm-edit]').click();
        await page.setViewportSize({ width: 390, height: 844 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Catalogue editor ${id} fits mobile`);
        await close();
        await page.setViewportSize({ width: 1440, height: 1000 });
      }
      await openAdminView(page, 'roles');
      await page.locator('[data-role-edit=""]').click(); await close();
      await openAdminView(page, 'interfaces');
      for (const selector of ['[data-ix-system]', '[data-ix-device]', '[data-ix-dataset]']) {
        const controls = await page.locator(selector).all();
        for (const control of controls) { await control.click(); await close(); }
      }
      console.log(`en: ${adminTabs.length} Administration views, ${catalogues.length} catalogue editors, role and interface dialogs PASS`);
      for (const [area, attribute] of [['infection', 'data-io-tab'], ['oncology', 'data-io-onc-tab']]) {
        await navigate(`.workarea-nav [data-care="${area}"]`);
        const tabs = await page.locator(`[${attribute}]`).evaluateAll((nodes, attribute) => nodes.map(node => node.getAttribute(attribute)), attribute);
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
          for (const tab of tabs) {
            await page.locator(`[${attribute}="${tab}"]`).click();
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${area} ${tab} fits ${width}px`);
          }
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
      }
      await page.locator('[data-io-onc-tab="patient"]').click();
      await page.locator('#io-onc-patient').selectOption('DEMO-2051');
      for (const selector of ['[data-io-staging]', '[data-io-performance]', '[data-io-board]', '[data-io-course]', '[data-io-response]', '[data-io-anthracycline]']) {
        await page.locator(selector).first().click();
        assert.match(await page.locator('dialog[open]').innerText(), /DEMO-2051|Leo Anders/, selector + ' identifies the selected patient');
        await close();
      }
      console.log('en: all Infection/Oncology views and six patient subwindows PASS');
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  const stopped = once(server, 'exit'); server.kill(); await stopped;
  await removeTestSite(directory);
}
