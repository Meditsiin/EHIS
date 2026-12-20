import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  for (const language of ['et', 'en']) {
    const cases = [
      ['demo-jaana', 'DEMO-2048', null, 'payer-hif'],
      ['demo-eleri', 'DEMO-2062', language === 'et' ? 'Kindlustamata' : 'Not insured', 'patient'],
    ];
    for (const [id, patient, status, payer] of cases) {
      const page = await browser.newPage({ timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 950 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(30000);
      await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
      try {
        await page.goto(url);
        await page.locator(`.signin-accounts [data-user="${id}"]`).click();
        await page.locator('#signin-submit').click();
        await page.locator('.user-menu').waitFor();
        await page.locator('.workarea-nav [data-care="patients"]').click();
        await clickChartControl(page.locator('[data-patient-scope="all"]'));
        await page.locator(`[data-patient="${patient}"]`).first().click();
        await page.locator('.care-nav [data-care="chart"]').click();
        const chip = page.locator('.pc-header-strip .pc-insurance');
        // Only a problem with the cover takes space in the header.
        assert.equal(await chip.count(), status ? 1 : 0);
        if (status) assert.equal(await chip.innerText(), status);
        if (status) for (const width of [1440, 820, 390]) {
          await page.setViewportSize({ width, height: 950 });
          await chip.waitFor({ state: 'visible' });
          const box = await chip.boundingBox();
          assert.ok(box.x >= 0 && box.x + box.width <= width + 1, JSON.stringify({ width, box }));
          console.log(language, patient, width, status);
        }
        await page.setViewportSize({ width: 1440, height: 950 });
        await clickChartControl(page.locator('[data-bil-open]').first());
        await page.locator('[data-bil-invoice]').click();
        assert.equal(await page.locator('#bil-payer').inputValue(), payer);
        if (payer === 'payer-hif') {
          await page.locator('#bil-kind').selectOption('Co-payment');
          assert.equal(await page.locator('#bil-payer-search').isVisible(), false);
          assert.equal(await page.locator('#bil-invoice-preview tbody tr').count(), 10);
          assert.match(await page.locator('#bil-invoice-preview .or-total').innerText(), /50[.,]00/);
          if (language === 'en') {
            await page.locator('#bil-kind').selectOption('Invoice');
            await page.locator('button[form="bil-invoice"]').click();
            await page.locator('#bil-services [data-bil-show]').waitFor();
            await page.locator('[data-bil-invoice]').click();
            assert.ok(await page.locator('button[form="bil-invoice"]').isDisabled());
            await page.locator('#bil-kind').selectOption('Co-payment');
            assert.ok(await page.locator('button[form="bil-invoice"]').isEnabled());
            await page.locator('button[form="bil-invoice"]').click();
            await page.locator('#bil-services [data-bil-show]').nth(1).waitFor();
          }
        } else {
          await page.locator('#bil-payer-search').click();
          await page.locator('[data-choice-value="payer-hif"]').click();
          await page.locator('#bil-funding').selectOption('ehic');
          await page.locator('#bil-reference').fill('TEST-EHIC');
          await page.locator('#bil-funding').selectOption('urgent');
          assert.equal(await page.locator('#bil-reference').isVisible(), false);
        }
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    }
  }
}, { startupTimeout: 60000 });
