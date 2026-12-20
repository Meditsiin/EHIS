import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { clickChartControl, findPatient } from './browser-ehr-controls.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import assert from 'node:assert/strict';

await withEhrBrowser(async ({ browser, url }) => {
  const patientId = 'DEMO-2048', values = { ph: 7.31, pco2: 6.7, po2: 4.8 };
  let sampleId;
  for (const language of ['en', 'et']) {
    const page = await browser.newPage({ timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(15000);
    await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    const post = async (path, data) => {
      const response = await page.request.post(url + '/api/ehr/' + path, { headers: { 'X-Demo-Role': 'clinician' }, data });
      assert.equal(response.status(), 200, (await response.text()).slice(0, 100));
      return response.json();
    };
    await post('session', { userId: 'demo-andres', password: demoPassword });
    if (!sampleId) {
      const order = (await post('orders', { patientId, testIds: Object.keys(values), timing: 'now', priority: 'urgent', material: 'Venous blood', pointOfCare: true })).orders.at(-1);
      sampleId = 'order:' + patientId + ':' + order.id;
      await post('lab-results/' + encodeURIComponent(sampleId) + '/poc', { patientId, wristband: patientId, values });
    }
    await page.goto(url);
    await page.locator('.workarea-nav [data-care="patients"]').first().click();
    await findPatient(page, patientId);
    await clickChartControl(page.locator('.care-nav [data-care="lab"]'));
    const material = language === 'en' ? 'Venous blood' : 'Venoosne veri';
    const unavailable = language === 'en' ? 'Reference interval unavailable' : 'Referentsvahemik puudub';
    const cell = page.locator('.lab-value [data-source="' + sampleId + ':po2"]');
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await cell.waitFor();
      assert.ok((await page.locator('.lab-time').allTextContents()).some(text => text.includes(material)));
      assert.equal(await cell.innerText(), language === 'en' ? '4.8' : '4,8');
      assert.ok((await cell.getAttribute('title')).includes(unavailable));
      assert.ok(!await cell.evaluate(button => button.parentElement.matches('.critical,.low,.high')));
      await cell.click();
      const dialog = page.locator('dialog[open]');
      assert.ok((await dialog.innerText()).includes(unavailable));
      assert.ok((await dialog.innerText()).includes(material));
      await dialog.locator('.close-button').first().click();
      await dialog.waitFor({ state: 'hidden' });
      console.log(language, width, 'venous gas chart passed');
    }
    await page.close();
  }
});
