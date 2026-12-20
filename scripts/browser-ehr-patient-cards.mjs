// Patient-card workflows in English and Estonian, using an isolated database.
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
import { demoNow, tallinnDate } from '../ehr/model.js';
import { clickChartControl, selectStaff } from './browser-ehr-controls.mjs';

const directory = await createTestSite(path.join(tmpdir(), 'ehr-patient-cards-'));
assert.equal(path.dirname(directory), path.resolve(tmpdir()));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '', browser;
server.stderr.on('data', chunk => { output += chunk; });
const errors = [], leo = 'DEMO-2051', maya = 'DEMO-2048';
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 15000);
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', code => { clearTimeout(timer); reject(new Error(`Server exited: ${code}\n${output}`)); });
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  await mkdir(new URL('../artifacts/', import.meta.url), { recursive: true });
  const fixtures = await browser.newContext();
  assert.equal((await fixtures.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
  const post = async (route, data) => {
    const response = await fixtures.request.post(url + '/api/ehr/' + route, { headers: { 'X-Demo-Role': 'clinician' }, data });
    const result = await response.json();
    assert.equal(response.status(), 200, result.error);
    return result;
  };
  // Leo has no screening due after this recent invitation. Maya alone has a home-nutrition service.
  await post('specialties', { patientId: leo, encounterId: null, kind: 'screening', values: { programmeId: 'colorectal', invited: tallinnDate(demoNow) } });
  const seeded = await post('specialties', { patientId: maya, encounterId: null, kind: 'homeNutrition', values: { service: 'Home enteral nutrition', responsibleId: 'demo-jaana', nextContact: tallinnDate(demoNow), note: 'Patient-specific nutrition check' } });
  const homeId = seeded.records.find(record => record.patient.id === maya).specialties.find(item => item.kind === 'homeNutrition').id;
  const studyId = seeded.records.find(record => record.patient.id === leo).specialties.find(item => item.kind === 'studyEnrolment').id;
  await fixtures.close();

  for (const language of ['en', 'et']) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    assert.equal((await context.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(`${language}: ${error.message}`));
    const dialog = page.locator('#detail-dialog');
    const specialtyPage = page.locator('#workspace');
    const close = async () => { await dialog.locator('.dialog-header .close-button').click(); await dialog.waitFor({ state: 'hidden' }); };
    const workspace = async () => (await context.request.get(url + '/api/ehr/workspace')).json();
    const work = async view => {
      const opener = page.locator('[data-action="open-sidebar"]');
      if (await opener.isVisible()) await opener.click();
      await page.locator(`.workarea-nav [data-care="${view}"]`).click();
    };
    const chart = async patientId => {
      await work('patients');
      await clickChartControl(page.locator('[data-patient-scope="all"]'));
      await page.locator(`[data-patient="${patientId}"]`).first().click();
      await page.locator(`.header-patient[data-patient-context="${patientId}"]`).waitFor();
      await page.locator('.care-nav [data-care="chart"]').click();
    };
    const nutrition = async () => {
      await page.locator('.care-nav [data-care="specialties"]').click();
      await specialtyPage.locator('[data-spc-hub="nutrition"]').click();
      assert.equal(await specialtyPage.locator('[data-spc-hub="screening"]').count(), 0, 'Nutrition has no unrelated specialty tabs');
      assert.equal(await dialog.isVisible(), false, 'Specialty care is a full patient page');
    };
    const fits = async (surface = dialog) => {
      const bounds = await surface.boundingBox(), viewport = page.viewportSize();
      assert.ok(bounds.x >= -1 && bounds.x + bounds.width <= viewport.width + 1, 'Dialog fits the viewport');
      assert.ok(await surface.evaluate(element => element.scrollWidth <= element.clientWidth + 1), 'The page or dialog has no horizontal overflow');
    };
    const shot = async (name, surface = dialog) => {
      await fits(surface);
      await page.screenshot({ path: fileURLToPath(new URL(`../artifacts/ehr-patient-cards-${name}-${language}.png`, import.meta.url)), animations: 'disabled' });
    };
    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor();
    await chart(maya);
    await nutrition();
    await specialtyPage.locator('[data-spc-record="SPC-MAYA-PLAN"]').click();
    const checkEntryButton = async () => {
      const entry = dialog.locator('[data-spc-entry]');
      await entry.waitFor();
      assert.equal(await entry.innerText(), language === 'et' ? 'Lisa kirje' : 'Add entry');
      const lines = await entry.evaluate(button => {
        const range = document.createRange();
        range.selectNodeContents(button.lastChild);
        return range.getClientRects().length;
      });
      assert.equal(lines, 1, `${language} at ${page.viewportSize().width}px should keep the add-entry label on one line`);
      await fits();
    };
    for (const width of [1440, 820, 481, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await checkEntryButton();
    }
    await dialog.locator('[data-spc-entry]').click();
    await dialog.locator('#spc-entry-form').waitFor();
    await close();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      await chart(leo);
      assert.equal(await page.locator('.header-patient [data-spc-hub="screening"]').count(), 0, 'No screening alert appears when nothing is due');
      const screening = page.locator('.chart-actions [data-spc-hub="screening"]');
      assert.equal(await screening.count(), 1, 'Screening records remain available as patient navigation');
      assert.equal(await screening.textContent(), language === 'et' ? 'Sõeluuringute andmed' : 'Screening records');
      await clickChartControl(screening);
      assert.equal(await specialtyPage.locator('h1').innerText(), language === 'et' ? 'Sõeluuringute andmed' : 'Screening records');
      assert.equal(await specialtyPage.locator('[data-spc-hub="nutrition"]').count(), 0, 'The screening page has no unrelated specialty tabs');
      assert.equal(await specialtyPage.locator('[data-spc-new="screening"]').count(), 1, 'A record can be created without an outstanding screening');
      assert.equal(await dialog.isVisible(), false, 'Screening opens as a patient page');
      await shot(`screening-${width}`, specialtyPage);
      await specialtyPage.locator('[data-spc-hub="all"]').click();
      await specialtyPage.locator('[data-spc-hub="nutrition"]').click();
      await page.goBack();
      await specialtyPage.locator('.specialty-choices').waitFor();
      await page.goBack();
      await specialtyPage.locator('[data-spc-new="screening"]').waitFor();
      assert.equal(await specialtyPage.locator('h1').innerText(), language === 'et' ? 'Sõeluuringute andmed' : 'Screening records', 'Browser Back restores the selected specialty page');
      await specialtyPage.locator('[data-spc-new="screening"]').click();
      assert.equal(await dialog.locator('#spc-form').count(), 1, 'Only the individual record editor opens as a dialog');
      await close();
      await page.locator('.care-nav [data-care="chart"]').click();

      await page.locator('.patient-name[data-action="patient-details"]').click();
      const studyLabel = language === 'et' ? 'Kliinilised uuringud' : 'Clinical studies';
      const studies = dialog.locator('dt').filter({ hasText: new RegExp(`^${studyLabel}$`) }).locator('xpath=following-sibling::dd[1]');
      assert.match(await studies.innerText(), /HEART-EE/);
      assert.match(await studies.innerText(), language === 'et' ? /Kaasatud/ : /Enrolled/);
      assert.doesNotMatch(await dialog.innerText(), /Planned observation times|Planeeritud jälgimise ajad/);
      await shot(`details-${width}`);
      await studies.locator(`[data-spc-record="${studyId}"]`).click();
      assert.match(await dialog.innerText(), /HEART-EE/);
      await close();

      await page.locator('.patient-name[data-action="patient-details"]').click();
      await dialog.locator('[data-action="grant-access"]').click();
      assert.equal(await dialog.locator('select#grant-user').count(), 0, 'Colleague selection uses the reusable personnel search');
      assert.equal(await dialog.locator('#grant-user-search').count(), 1);
      await selectStaff(page, 'grant-user', 'demo-piret');
      await dialog.locator('#grant-hours').fill('2.5');
      await dialog.locator('#grant-unit').selectOption('24');
      await dialog.locator('#grant-reason').fill('Clinical consultation during the coming days');
      assert.ok((await dialog.locator('#grant-expiry').innerText()).trim(), 'An expiry preview is visible');
      await shot(`access-${width}`);
      const granted = page.waitForResponse(response => response.url().endsWith(`/patients/${leo}/access-grants`) && response.request().method() === 'POST');
      await dialog.locator('button[form="grant-access-form"]').click();
      assert.equal((await granted).status(), 200);
      await dialog.waitFor({ state: 'hidden' });

      await page.locator('.care-nav [data-care="nursing-care"]').click();
      await page.locator('[data-nu-tab="plan"]').click();
      await page.locator(`[data-pc-observation-times="${leo}"]:visible`).click();
      const time = width === 1440 ? '08:00' : '09:00';
      await dialog.locator('[data-col="time"]').first().fill(time);
      await shot(`monitoring-${width}`);
      const schedule = page.waitForResponse(response => response.url().endsWith(`/patients/${leo}/details/observationTimes`) && response.request().method() === 'PUT');
      await dialog.locator('button[form="pc-observation-times-form"]').click();
      assert.equal((await schedule).status(), 200);
      await dialog.waitFor({ state: 'hidden' });
      assert.equal((await workspace()).records.find(record => record.patient.id === leo).patient.observationTimes[0].time, time);
      await page.locator('.care-nav [data-care="chart"]').click();

      await nutrition();
      await specialtyPage.locator('[data-spc-home]').click();
      assert.doesNotMatch(await dialog.innerText(), /Maya Bennett|Nora Williams/);
      assert.equal(await dialog.locator('[data-spc-record]').count(), 0, 'Other patients’ home services are absent');
      await fits();
      await close();
      await nutrition();
      await specialtyPage.locator('[data-spc-kitchen]').click();
      assert.match(await page.locator('.header-patient-line').innerText(), /Leo Anders/);
      assert.doesNotMatch(await dialog.innerText(), /Maya Bennett|Nora Williams/);
      assert.equal(await dialog.locator('[data-spc-kitchen-send], #spc-k-group').count(), 0, 'Patient meal orders have no whole-ward action');
      await shot(`nutrition-${width}`);
      await close();

      await chart(maya);
      assert.match(await page.locator('.header-patient [data-spc-hub="screening"]').getAttribute('class'), /neutral/, 'Due screening is a reminder, not a warning');
      await nutrition();
      await specialtyPage.locator('[data-spc-home]').click();
      assert.equal(await dialog.locator(`[data-spc-record="${homeId}"]`).count(), 1, 'The selected patient’s home service is reachable');
      await dialog.locator(`[data-spc-record="${homeId}"]`).click();
      assert.match(await dialog.innerText(), /Patient-specific nutrition check/);
      await checkEntryButton();
      await close();
      const current = (await workspace()).records.find(record => record.patient.id === maya);
      assert.equal(current.specialties.some(item => item.id === homeId), true);
      process.stdout.write(`${language} ${width}px: screening, studies, temporary access, observation schedule and patient-specific nutrition PASS\n`);
    }
    await context.close();
  }
  assert.deepEqual(errors, [], 'No browser script errors');
} catch (error) {
  console.error(error);
  throw error;
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) { const exited = once(server, 'exit'); server.kill('SIGKILL'); await exited; }
  await removeTestSite(directory);
}
