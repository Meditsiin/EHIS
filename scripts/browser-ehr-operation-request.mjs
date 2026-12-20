import assert from 'node:assert/strict';
import { demoPassword } from '../server/ehr-security.mjs';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';

process.env.EHR_ENVIRONMENT = 'development';
process.env.EHR_CATALOGUES = 'sample';
await withEhrBrowser(async ({ browser, url }) => {
  for (const { language, width, serviceId, date } of [
    { language: 'en', width: 1440, serviceId: 'hernia', date: '07/12/2026' },
    { language: 'et', width: 390, serviceId: 'appendix', date: '07.12.2026' },
  ]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/Tallinn' });
    await context.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      const login = await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } });
      assert.equal(login.status(), 200);
      await page.goto(url);
      await page.locator('.user-menu').waitFor();
      const theatre = page.locator('.workarea-nav [data-care="theatre"]');
      if (!await theatre.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
      await theatre.click();
      await page.locator('[data-or-request]').click();
      await page.locator('#or-patient').selectOption('DEMO-2051');
      await page.locator('#or-service').selectOption(serviceId);
      await page.locator('#or-desired').fill(date);
      assert.equal(await page.locator('#or-desired-time').inputValue(), '');
      assert.equal(await page.locator('#or-minutes').getAttribute('placeholder'), '60');
      await page.locator('#or-minutes').fill('120');
      await page.locator('#or-indication').fill('Fictional surgery request');
      const saved = page.waitForResponse(response => response.url().endsWith('/operations') && response.request().method() === 'POST');
      await page.locator('[form="or-request-form"]').click();
      const response = await saved;
      assert.equal(response.status(), 200, await response.text());
      const data = await response.json();
      const operation = data.orIcu.operations.find(item => item.patientId === 'DEMO-2051' && item.serviceId === serviceId);
      assert.deepEqual([operation.desiredDate, operation.desiredTime, operation.minutes, operation.start], ['2026-12-07', undefined, 120, null]);
      await page.locator(`[data-or-case="${operation.id}"]`).first().click();
      assert.equal(await page.locator('#oc-start').inputValue(), '');
      assert.equal(await page.locator('#oc-minutes').inputValue(), '120');
      console.log(`Surgery request verified in ${language} at ${width}px`);
    } finally { await context.close(); }
  }
}, { startupTimeout: 120000 });
