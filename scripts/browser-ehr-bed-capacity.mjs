import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

process.env.EHR_ENVIRONMENT = 'development';
process.env.EHR_CATALOGUES = 'sample';
await withEhrBrowser(async ({ browser, url }) => {
  const errors = [];
  async function signIn(userId, language) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 980 }, timezoneId: 'Europe/Tallinn' });
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(30000);
    await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    const login = await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } });
    assert.equal(login.status(), 200);
    await page.goto(url);
    await page.locator('.user-menu').waitFor();
    return page;
  }
  async function fit(page, view) {
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 980 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), view + ' at ' + width);
      assert.ok(await page.locator('.capacity-scroll:visible').evaluateAll(tables => tables.every(el => el.scrollWidth <= el.clientWidth + 1)), view + ' table at ' + width);
    }
    await page.setViewportSize({ width: 1440, height: 980 });
  }
  const admin = await signIn('demo-andres', 'en');
  await admin.locator('[data-care="ward"]').first().click();
  await admin.locator('#ward-filter').selectOption('4b');
  await admin.locator('[data-ward-service="rheumatology"]').click();
  assert.ok(await admin.locator('.bed.service-muted').count() > 0);
  await admin.locator('[data-ward-service=""]').click();
  await fit(admin, 'shared');
  await admin.locator('[data-allocation="4b"]').click();
  await fit(admin, 'allocation');
  await admin.locator('#allocation-form [name=temporary]').check();
  await admin.locator('#allocation-form fieldset fieldset [data-count=general]').first().fill('23');
  await admin.locator('#allocation-form fieldset fieldset [data-count=general]').last().fill('6');
  await admin.locator('button[form=allocation-form]').click();
  await admin.locator('#allocation-form').waitFor({ state: 'hidden', timeout: 10000 });
  assert.match(await admin.locator('.ward-capacity').innerText(), /Temporary allocation/);
  await admin.locator('.bed[data-patient="DEMO-2048"]').click();
  await clickChartControl(admin.locator('[data-adt="ward-transfer"]').first());
  await admin.locator('#adt-ward').selectOption('Nephrology ward');
  await admin.locator('#adt-bed').selectOption('1');
  assert.equal(await admin.locator('#treating-unit').inputValue(), 'nephrology', 'The receiving ward sets the default department');
  assert.equal(await admin.locator('#adt-responsible').inputValue(), '', 'A doctor of another department is not the default');
  await admin.locator('#treating-unit').selectOption('medicine', { force: true });
  assert.notEqual(await admin.locator('#adt-responsible').inputValue(), '', 'Keeping the department keeps the responsible doctor');
  assert.match(await admin.locator('[data-placement-note]').innerText(), /Outside allocation/);
  await admin.locator('#adt-reason').fill('Overflow');
  await admin.locator('button[form=adt-transfer-form]').click();
  await admin.locator('#adt-transfer-form').waitFor({ state: 'hidden', timeout: 10000 });
  const nurse = await signIn('demo-renal-nurse', 'et');
  await nurse.locator('[data-care="ward"]').first().click();
  await nurse.locator('#ward-filter').selectOption('renal');
  await nurse.locator('.bed[data-patient="DEMO-2048"]').waitFor();
  assert.match(await nurse.locator('.ward-capacity').innerText(), /Väljaspool jaotust/);
  assert.equal(await nurse.locator('[data-allocation]').count(), 0);
  await fit(nurse, 'renal');
  await nurse.locator('.bed[data-patient="DEMO-2048"]').click();
  await nurse.locator('.header-patient[data-patient-context="DEMO-2048"]').waitFor();
  await admin.locator('[data-care="ward"]').first().click();
  await admin.locator('#ward-filter').selectOption('4b');
  await admin.locator('.capacity-away summary').click();
  await admin.locator('.capacity-away [data-patient="DEMO-2048"]').waitFor();
  await admin.locator('[data-ops-module=reports]').click();
  await admin.locator('[data-rep-tab=capacity]').click();
  await admin.getByText('Capacity history · last 100 changes').waitFor();
  await fit(admin, 'report');
  await admin.locator('[data-care="ward"]').first().click();
  await admin.locator('#ward-filter').selectOption('4b');
  await admin.locator('[data-allocation="4b"]').click();
  await admin.locator('#allocation-form [name=automatic]').check();
  await admin.locator('button[form=allocation-form]').click();
  await admin.locator('#allocation-form').waitFor({ state: 'hidden' });
  assert.doesNotMatch(await admin.locator('.ward-capacity').innerText(), /Temporary allocation/);
  assert.deepEqual(errors, []);
  console.log('Shared ward, temporary allocations, overflow, nurse access and reports passed.');
});
