// Nephrology and dialysis records in both languages and layouts, against a disposable database.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

const repository = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-nephrology-browser-'));
const screenshots = path.join(repository, '.local-preview', 'nephrology');
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  cwd: repository, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '', browser;
server.stderr.on('data', chunk => { output += chunk; });
const patientId = 'DEMO-2051', errors = [];

try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Nephrology test server did not start')), 30000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('exit', status => { clearTimeout(timer); reject(new Error(`Nephrology test server exited ${status}: ${output}`)); });
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  await mkdir(screenshots, { recursive: true });
  for (const language of ['en', 'et']) for (const width of [1440, 390]) {
    const label = `${language}-${width === 390 ? 'mobile' : 'desktop'}`;
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(`${label}: ${error.message}`));
    const call = async (route, data, method = 'POST') => {
      const response = await page.request.fetch(url + '/api/ehr/' + route, { method, headers: { 'X-Demo-Role': 'clinician' }, ...(data === undefined ? {} : { data }) });
      const body = await response.json();
      assert.equal(response.status(), 200, route + ': ' + JSON.stringify(body));
      return body;
    };
    const fits = async name => {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `${label} ${name} fits the page`);
      await page.screenshot({ path: path.join(screenshots, `${label}-${name}.png`), fullPage: true, animations: 'disabled' });
    };
    const close = () => page.locator('dialog[open] .dialog-header .close-button').click();
    const hub = async group => {
      const target = page.locator('.workarea-nav [data-care="patients"]');
      if (!await target.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
      await target.click();
      await clickChartControl(page.locator('[data-patient-scope="all"]'));
      await page.locator(`[data-patient="${patientId}"]`).first().click();
      await page.locator('.care-nav [data-care="specialties"]').click();
      await page.locator(`[data-spc-hub="${group}"]`).first().click();
    };

    await call('session', { userId: 'demo-andres', password: demoPassword });
    await call('reset', { reason: 'Nephrology browser regression' });
    const created = await call('specialties', { patientId, encounterId: null, kind: 'transplantFollowUp', values: { transplantedOn: '2026-10-01', organ: 'Kidney', responsibleId: 'demo-andres', monitoringTests: ['creatinine', 'tacrolimus'], monitoringDays: 14, immunosuppression: 'Tacrolimus, target 5–8 µg/L' } });
    const plan = created.records.find(item => item.patient.id === patientId).specialties.find(item => item.kind === 'transplantFollowUp');
    await call(`specialties/${plan.id}/entry`, { expectedVersion: plan.version, entry: { due: '2026-12-20', event: 'Protocol graft biopsy', detail: null } });
    await call('specialties', { patientId, encounterId: null, kind: 'kidneyReplacement', values: { plan: 'Peritoneal dialysis', responsibleId: 'demo-andres', dialysisStart: '2026-01-05', dialysisMethod: 'Peritoneal dialysis (APD)' } });

    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor();
    await hub('nephrology');
    assert.equal(await page.locator('[data-spc-new="kidneyReplacement"]').count(), 1, 'the kidney replacement form is offered');
    await fits('nephrology-hub');
    await page.locator(`[data-spc-record="${plan.id}"]`).first().click();
    await page.locator('[data-spc-done="0"]').waitFor();
    await fits('transplant-plan');
    await page.locator('[data-spc-done="0"]').click();
    await page.locator('[data-spc-done="0"]').waitFor({ state: 'detached' });
    await close();

    await page.locator('[data-spc-hub="all"]').click();
    await page.locator('[data-spc-hub="dialysis"]').click();
    const accessTitle = language === 'et' ? 'Dialüüsi juurdepääs' : 'Dialysis access';
    const addAccess = page.locator('.specialty-care [data-spc-new="dialysisAccess"]');
    assert.equal(await addAccess.innerText(), accessTitle);
    await addAccess.click();
    await page.locator('#spc-type').selectOption('Arteriovenous fistula');
    await page.locator('#spc-site').fill('Left radiocephalic');
    await fits('access-form');
    await page.locator('button[form="spc-form"]').click();
    await page.locator('#spc-form').waitFor({ state: 'hidden' });
    await page.locator('.specialty-care [data-spc-record]').filter({ hasText: accessTitle }).first().click();
    const shortcut = page.locator('dialog[open] [data-spc-new="dialysisAccess"]');
    assert.equal(await shortcut.innerText(), accessTitle);
    assert.equal(await shortcut.locator('svg').isVisible(), true);
    await close();
    await page.locator('[data-spc-new="accessComplication"]').click();
    await page.locator('#spc-complication').selectOption('avf-stenosis');
    await page.locator('button[form="spc-form"]').click();
    await page.locator('#spc-form').waitFor({ state: 'hidden' });
    await page.locator('.specialty-shared-tools summary').click();
    await page.locator('[data-spc-report]').click();
    await page.locator('dialog[open] table').first().waitFor();
    assert.match(await page.locator('dialog[open]').innerText(), language === 'et' ? /AVF stenoos/ : /AVF stenosis/);
    await fits('dialysis-report');
    await close();
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('Nephrology browser checks passed.');
} finally {
  await browser?.close();
  server.kill();
  await once(server, 'exit').catch(() => {});
  await removeTestSite(directory);
}
