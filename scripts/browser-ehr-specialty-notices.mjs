import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  for (const language of ['en', 'et']) {
    const page = await browser.newPage({ timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 900 } });
    const patientId = 'DEMO-2048';
    const click = selector => page.locator(selector).first().click();
    const pending = language === 'et' ? 'Saatmata (demo)' : 'Not sent (demo)';
    try {
      await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
      await page.goto(url);
      await click('.signin-accounts [data-user="demo-social"]');
      await click('#signin-submit');
      await page.locator('.user-menu').waitFor();
      await click('.workarea-nav [data-care="patients"]');
      await click('[data-patient-scope="all"]');
      await click(`[data-patient="${patientId}"]`);
      if (await page.locator('#access-form').isVisible()) {
        await page.locator('[name="access-reason"][value="treatment"]').check();
        await click('button[form="access-form"]');
      }
      await click('[data-care="specialties"]');
      await click('[data-spc-hub="social"]');
      await click('[data-spc-new="childProtection"]');
      for (const [field, value] of Object.entries({
        children: 'Fictional child, age 9', carer: 'Fictional guardian', municipality: 'Taara (demo)',
        concern: 'Fictional concern for workflow testing', notifiedAt: '04.12.2026 10:00',
      })) {
        const input = page.locator(`#spc-${field}`);
        if (await input.isVisible()) await input.fill(value);
        else await input.locator('..').locator('[contenteditable="true"]').fill(value);
      }
      const saved = page.waitForResponse(response => response.url().endsWith('/api/ehr/specialties') && response.request().method() === 'POST');
      await click('button[form="spc-form"]');
      const createResponse = await saved;
      assert.equal(createResponse.status(), 200, await createResponse.text());
      const dialog = page.locator('dialog[open]');
      const send = dialog.locator('[data-spc-send="childProtectionNotice"]');
      await send.waitFor();
      const pendingLabel = dialog.getByText(pending, { exact: true });
      await pendingLabel.waitFor();
      for (const width of [1440, 820, 390]) {
        await page.setViewportSize({ width, height: 900 });
        for (const locator of [pendingLabel, send]) {
          const box = await locator.boundingBox();
          assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, JSON.stringify({ width, box }));
        }
      }
      const sent = page.waitForResponse(response => /\/api\/ehr\/specialties\/[^/]+\/send$/.test(response.url()));
      await send.click();
      const sendResponse = await sent;
      assert.equal(sendResponse.status(), 200, await sendResponse.text());
      await send.waitFor({ state: 'detached' });
      assert.equal(await pendingLabel.count(), 0);
      await dialog.getByText(language === 'et' ? 'Saadetud (demo)' : 'Sent (demo)', { exact: true }).waitFor();
      const recipient = language === 'et' ? 'Kohaliku omavalitsuse lastekaitse (demo)' : 'Local government child protection (demo)';
      await dialog.getByText(recipient, { exact: false }).waitFor();
    } finally { await page.close(); }
  }
});
