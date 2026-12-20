import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';
import { demoPassword } from '../server/ehr-security.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  for (const [language, width] of [['en', 1440], ['et', 390]]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, timezoneId: 'Europe/Tallinn' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    const session = await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } });
    assert.equal(session.status(), 200);
    // Only the browser sees this lab result. No prescription or observation is saved.
    await page.route('**/api/ehr/workspace*', async route => {
      const response = await route.fetch(), data = await response.json();
      const chart = data.records.find(record => record.patient.id === 'DEMO-2051');
      chart.observations.filter(item => item.testId === 'egfr').forEach(item => { item.value = 25; });
      await route.fulfill({ response, json: data });
    });
    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor();
    const patients = page.locator('.workarea-nav [data-care="patients"]');
    if (!await patients.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await patients.click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('[data-patient="DEMO-2051"]').first().click();
    await page.locator('.care-nav [data-care="medications"]').click();
    await clickChartControl(page.locator('[data-action="new-prescription"]').first());
    await page.locator('#rx-search').fill('Augmentin');
    await page.locator('#rx-search').press('Enter');
    await page.locator('#rx-route').selectOption('IV');
    const adjust = page.locator('#rx-support [data-mc-adjust]');
    await adjust.waitFor();
    assert.match(await page.locator('#rx-support').innerText(), /600 mg/);
    await adjust.click();
    assert.equal(await page.locator('#rx-dose').inputValue(), '600 mg');
    assert.equal(await page.locator('#rx-frequency').inputValue(), 'Every 12 hours');
    assert.equal(await page.locator('#rx-times').inputValue(), '08:00, 20:00');
    assert.equal(await adjust.count(), 0);
    // the untouched oral default gives way to the IV product's own default; a typed dose is kept.
    // A changed entry warns once; the second close discards it.
    for (let i = 0; i < 2 && await page.locator('#detail-dialog[open]').count(); i++) await page.locator('dialog[open] .dialog-header .close-button').click();
    await clickChartControl(page.locator('[data-action="new-prescription"]').first());
    await page.locator('#rx-search').fill('Clindamycin');
    await page.locator('#rx-search').press('Enter');
    assert.equal(await page.locator('#rx-dose').inputValue(), '300 mg');
    await page.locator('#rx-route').selectOption('IV');
    assert.equal(await page.locator('#rx-dose').inputValue(), '600 mg');
    await page.locator('#rx-route').selectOption('Oral');
    await page.locator('#rx-dose').fill('300 mg');
    await page.locator('#rx-route').selectOption('IV');
    assert.equal(await page.locator('#rx-dose').inputValue(), '300 mg');
    // A changed entry warns once; the second close discards it.
    for (let i = 0; i < 2 && await page.locator('#detail-dialog[open]').count(); i++) await page.locator('dialog[open] .dialog-header .close-button').click();
    await clickChartControl(page.locator('[data-mc="eprescribe"]').first());
    await page.locator('details.mc-erx-line summary').click();
    await page.locator('#mc-erx-drug-search').fill('co-amoxiclav');
    await page.locator('#mc-erx-drug-search').press('Enter');
    const oralDose = page.locator('#mc-erx-dose');
    assert.equal(await oralDose.inputValue(), '875/125 mg');
    await oralDose.fill('500/125 mg');
    assert.equal(await page.locator('[data-erx-renal] [data-mc-adjust]').count(), 0);
    await oralDose.fill('875/125 mg');
    await page.locator('[data-erx-renal] [data-mc-adjust]').click();
    assert.equal(await oralDose.inputValue(), '500/125 mg');
    assert.equal(await page.locator('#mc-erx-frequency').inputValue(), 'Every 12 hours');
    assert.deepEqual(errors, []);
    console.log(language + ' co-amoxiclav renal options passed');
    await page.close();
  }
});
