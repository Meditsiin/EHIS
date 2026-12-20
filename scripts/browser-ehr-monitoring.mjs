// Fictional ward stay with regular rounds and a separate hourly urine chart.
import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { tallinnMinute } from '../ehr/model.js';
import { clickChartControl } from './browser-ehr-controls.mjs';

process.env.EHR_SIMULATION = '1';
await withEhrBrowser(async ({ browser, url }) => {
  const patientId = 'DEMO-2048', encounterId = 'current';
  const seed = await browser.newContext({ extraHTTPHeaders: { 'X-Demo-Role': 'clinician' } });
  async function post(route, data) {
    const response = await seed.request.post(url + '/api/ehr/' + route, { data });
    if (!response.ok()) throw new Error(route + ' ' + response.status() + ' ' + (await response.text()).slice(0, 200));
    return response.json();
  }
  await post('session', { userId: 'demo-andres', password: demoPassword });
  const at = hours => new Date(Date.parse('2026-12-07T10:00:00+02:00') + hours * 3600000).toISOString();
  for (let i = -48; i <= 0; i += 4) {
    if (i % 12 === 0) await post('simulation/clock', { now: tallinnMinute(at(Math.min(0, i + 8))) });
    await post('vitals', { patientId, encounterId, time: at(i), round: at(i), values: {
      heartRate: 74, systolic: 120, diastolic: 74, respiratoryRate: 16, spo2: 98, temperature: 36.5,
      consciousness: 'A', oxygen: false, pain: 1, capillaryGlucose: 5.3,
    } });
  }
  for (let i = -8; i <= 0; i++) await post('nursing/patients/' + patientId + '/fluids', {
    encounterId, direction: 'out', route: 'Catheter urine', volume: 65, time: at(i), note: '',
  });
  await post('service-orders', { patientId, encounterId, serviceId: 'services-urine-monitor', priority: 'Routine',
    plannedAt: at(1), repeat: { count: 4, everyHours: 1 } });
  await seed.close();
  const errors = [];
  for (const language of ['en', 'et']) for (const width of [1440, 820, 390]) {
    const context = await browser.newContext({ timezoneId: 'Europe/Tallinn', viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    await context.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    const userId = width === 820 ? 'demo-jaana' : 'demo-andres';
    const session = await context.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } });
    assert.ok(session.ok());
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(12000);
    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor();
    if (await page.locator('[data-action="open-sidebar"]').isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('[data-patient="' + patientId + '"]').first().click();
    const care = id => page.locator('.care-nav [data-care="' + id + '"]').click();
    await care('flowsheet');
    const review = page.locator('.monitoring-review');
    await review.waitFor();
    assert.equal(await review.getAttribute('open'), null);
    await review.locator('summary').click();
    const summary = await review.innerText();
    assert.match(summary, language === 'et' ? /Jälgimissageduse ülevaatus/ : /Monitoring review/);
    assert.ok(summary.includes(language === 'et' ? '5,3 mmol/L' : '5.3 mmol/L'), summary);
    assert.equal(await review.locator('li').count(), 4, summary);
    assert.ok(await review.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1));
    await review.locator('[data-pc-observation-times]').click();
    await page.locator('#pc-observation-times-form').waitFor();
    await page.keyboard.press('Escape');
    await review.locator('[data-review-kind="pain"] [data-nu-plan]').click();
    await page.locator('#nu-problem-form[data-problem="NUR-SEED-2"]').waitFor();
    await page.keyboard.press('Escape');
    await review.locator('[data-review-kind="capillaryGlucose"] [data-pc-task-new]').click();
    assert.match(await page.locator('#pc-task-label').inputValue(), language === 'et' ? /Kapillaarne glükoos/ : /Capillary glucose/);
    await page.keyboard.press('Escape');
    await care('nursing-care');
    await page.locator('[data-nu-tab="plan"]').click();
    await review.waitFor();
    await page.locator('[data-nu-tab="fluids"]').click();
    await review.locator('summary').click();
    assert.equal(await review.locator('li').count(), 1);
    await review.locator('[data-order-detail]').click();
    await page.locator('dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('[data-nu-fluid-day="-1"]').click();
    assert.equal(await review.count(), 0);
    if (language === 'et' && width === 390) {
      await care('flowsheet');
      await review.locator('summary').click();
      await review.locator('[data-pc-observation-times]').click();
      await page.locator('#pc-observation-every').selectOption('6');
      const saved = page.waitForResponse(response => response.url().endsWith('/details/observationTimes') && response.request().method() === 'PUT');
      await page.locator('[form="pc-observation-times-form"]').click();
      const result = await saved;
      assert.equal(result.status(), 200);
      const snapshot = await result.json();
      assert.equal(snapshot.records.find(row => row.patient.id === patientId).patient.observationTimes.length, 4);
      assert.equal(snapshot.serviceOrders.filter(row => row.patientId === patientId && row.serviceId === 'services-urine-monitor' && row.status === 'Requested').length, 4);
      await review.waitFor({ state: 'detached' });
    }
    await context.close();
    console.log('PASS', language, width, userId);
  }
  assert.deepEqual(errors, []);
}, { startupTimeout: 120000 });
