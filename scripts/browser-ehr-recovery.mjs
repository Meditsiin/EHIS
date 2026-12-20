import assert from 'node:assert/strict';
import path from 'node:path';
import { seedOperations, seedConfig } from '../ehr/or-icu.js';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { demoPassword } from '../server/ehr-security.mjs';

process.env.EHR_ENVIRONMENT = 'development';
process.env.EHR_CATALOGUES = 'sample';
await withEhrBrowser(async ({ browser, url, directory }) => {
  const op = { ...seedOperations.find(item => item.id === 'OP-MAYA-CHOLE'), status: 'In progress',
    theatreId: seedConfig.theatres[0].id, start: '2026-12-04T06:00:00.000Z', anaesthetistId: 'demo-liis' };
  const db = new PostgresDatabase(path.join(directory, 'ehr'));
  try { db.prepare('INSERT INTO operations (id,data) VALUES (?,?)').run(op.id, JSON.stringify(op)); }
  finally { db.close(); }
  for (const language of ['en', 'et']) {
    const context = await browser.newContext({ timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 960 } });
    await context.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    page.on('pageerror', error => console.error(error.message));
    const login = await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-liis', password: demoPassword } });
    assert.equal(login.status(), 200);
    await page.goto(url);
    await page.locator('.user-menu').waitFor();
    await page.locator('.workarea-nav [data-care="theatre"]').click();
    await page.locator('[data-or-tab="day"]').click();
    await page.locator('[data-or-mode="table"]').click();
    await page.locator(`[data-or-case="${op.id}"]`).first().click();
    await page.locator('[data-oc-tab="recovery"][aria-pressed]').click();
    if (language === 'en') await page.locator('[data-oc-event="recovery-arrival"]').click();
    const search = page.locator('#oc-destination-search');
    await search.waitFor();
    assert.equal(await page.locator('#oc-destination').inputValue(), '');
    assert.equal(await page.locator('#oc-destination option[value="bed:12"]').count(), 0);
    assert.equal(await search.getAttribute('placeholder'), language === 'en' ? 'Choose a destination' : 'Vali sihtkoht');
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await search.scrollIntoViewIfNeeded();
      const box = await search.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width, `${language} at ${width}px`);
    }
    await search.fill('11');
    await search.press('Enter');
    assert.equal(await page.locator('#oc-destination').inputValue(), 'bed:11');
    if (language === 'et') {
      const eventUrl = `**/api/ehr/operations/${op.id}/event`;
      const discharge = page.locator('[data-oc-event="recovery-discharge"]');
      const progress = page.locator('.dialog-save-status', { hasText: /^Salvestamine…$/ });
      let releaseSave;
      const heldSave = new Promise(resolve => { releaseSave = resolve; });
      await page.route(eventUrl, async route => {
        await heldSave;
        await route.fulfill({ status: 422, json: { error: 'Test save refusal' } });
      });
      try {
        await discharge.click();
        await progress.waitFor();
        assert.ok(await discharge.isDisabled());
      } finally {
        releaseSave();
      }
      await progress.waitFor({ state: 'hidden' });
      await page.locator('#dialog-error').waitFor();
      assert.ok(await discharge.isEnabled());
      assert.equal(await page.locator('#oc-destination').inputValue(), 'bed:11');
      await page.unroute(eventUrl);
      const saved = page.waitForResponse(response => response.url().endsWith(`/operations/${op.id}/event`) && response.request().method() === 'POST');
      await discharge.click();
      const response = await saved;
      assert.equal(response.status(), 200);
      const data = await response.json();
      assert.equal(data.records.find(item => item.patient.id === op.patientId).patient.location.bed, '11');
      assert.equal(data.bedStatuses['4b-12'], 'Cleaning');
      await page.locator('.dialog-save-status').waitFor({ state: 'detached' });
    }
    await context.close();
  }
}, { startupTimeout: 120000 });
