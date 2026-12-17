import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { findPatient } from './browser-ehr-controls.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { demoNow } from '../ehr/model.js';
import { formatDateTimeInput } from '../ehr/date-input.js';

for (const language of ['et', 'en']) await withEhrBrowser(async ({ browser, url }) => {
  const errors = [], patient = 'DEMO-2048';
  async function login(userId) {
    const page = await browser.newPage({ timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } })).status(), 200);
    await page.goto(url);
    await page.locator('.user-menu').waitFor();
    return page;
  }
  async function chart(page) {
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await findPatient(page, patient);
    await page.locator('.care-nav [data-care="lab"]').click();
    await page.locator('#orders-panel').waitFor();
    assert.equal(await page.locator('[data-lab-external]').count(), 0);
  }
  const lab = await login('demo-anneli');
  async function entry(kind) {
    await lab.locator('[data-lab-external]').click();
    const search = lab.locator('#lab-external-patient-search');
    await search.fill(patient);
    await lab.locator('[data-choice-value="DEMO-2048"]').first().waitFor();
    await search.press('Enter');
    assert.equal(await lab.locator('#lab-external-patient').inputValue(), patient);
    await lab.locator('#lab-external-kind').selectOption(kind);
    await lab.locator('[data-lab-external-next]').click();
    await lab.locator('#lab-external-time').waitFor();
    assert.equal(await lab.locator('[data-lab-external-save]').getAttribute('data-external-patient'), patient);
  }
  for (const width of [1440, 820, 390]) {
    await lab.setViewportSize({ width, height: 844 });
    await entry('fbc');
    const time = lab.locator('#lab-external-time'), source = lab.locator('#lab-external-lab');
    const before = await time.boundingBox();
    await source.click();
    assert.equal(await lab.locator('#lab-external-lab + .char-count').innerText(), '0 / 120');
    const counter = await lab.locator('#lab-external-lab + .char-count').boundingBox();
    const box = await source.boundingBox();
    assert.ok(counter && counter.x >= box.x && counter.x + counter.width <= box.x + box.width && counter.y >= box.y && counter.y + counter.height <= box.y + box.height);
    assert.deepEqual(await time.boundingBox(), before);
    await source.fill('Demo lab');
    assert.deepEqual(await time.boundingBox(), before);
    assert.ok(await lab.locator('.dialog-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    const close = lab.locator('#detail-dialog .close-button');
    await close.click();
    if (await lab.locator('dialog[open] .dialog-error[data-validation]:visible').count()) await close.click();
  }
  await entry('custom');
  await lab.locator('#lab-external-lab').fill('Demo lab');
  await lab.locator('#lab-external-time').fill(formatDateTimeInput(demoNow.slice(0, 16), language));
  await lab.locator('#lab-external-name').fill('Demo marker <A> ' + language);
  await lab.locator('[data-lab-external-save]').click();
  await lab.locator('#lab-external-error:not([hidden])').waitFor();
  await lab.locator('#lab-external-value').fill('< 2,1');
  await lab.locator('#lab-external-unit').fill('U/L');
  await lab.locator('#lab-external-reference').fill('0–3');
  await lab.locator('[data-lab-external-save]').click();
  await lab.locator('#lab-external-name').waitFor({ state: 'hidden' });
  await lab.close();
  const doctor = await login('demo-andres');
  await chart(doctor);
  await doctor.locator('[data-order="fbc"]').click();
  await doctor.locator('[data-action="confirm-order"]').click();
  await doctor.locator('#draft-components').waitFor({ state: 'hidden' });
  const order = doctor.locator('#orders-panel .order-item:has([data-collect]):has([data-cancel-order])').first();
  for (const width of [1440, 820, 320, 390]) {
    await doctor.setViewportSize({ width, height: 844 });
    const collect = await order.locator('[data-collect]').boundingBox();
    const cancel = await order.locator('[data-cancel-order]').boundingBox();
    assert.ok(cancel.x >= collect.x + collect.width + 12 || cancel.y >= collect.y + collect.height,
      `${language} lab actions need horizontal spacing or separate rows at ${width}px`);
    assert.ok(await order.locator('.order-details').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.EHR_PREVIEW) await order.screenshot({ path: `artifacts/lab-order-${language}-${width}.png` });
    const report = doctor.locator('[data-text-result]').filter({ hasText: 'Demo marker <A> ' + language });
    assert.ok(await report.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  }
  await doctor.locator('[data-text-result]').filter({ hasText: 'Demo marker <A> ' + language }).click();
  const detail = await doctor.locator('.lab-result-detail').innerText();
  for (const value of ['Demo lab', '< 2,1 U/L', '0–3']) assert.ok(detail.includes(value), detail);
  await doctor.close();
  const nurse = await login('demo-jaana');
  await nurse.locator('.workarea-nav [data-care="tasks"]').click();
  await nurse.locator(`[data-vitals="now"][data-dose-patient="${patient}"]`).first().click();
  await nurse.locator('#vital-capillaryGlucose').fill('5,9');
  if (await nurse.locator('#vitals-round').count()) await nurse.locator('#vitals-round').selectOption('');
  await nurse.locator('button[form="vitals-form"]').click();
  await nurse.locator('#vitals-form').waitFor({ state: 'hidden' });
  await chart(nurse);
  await nurse.locator('[data-order="new"]').click();
  await nurse.locator('#order-search').fill('CBG');
  await nurse.locator('[data-order-test="pocglucose"]').check();
  await nurse.locator('[data-action="confirm-order"]').click();
  await nurse.locator('#draft-components').waitFor({ state: 'hidden' });
  const record = language === 'et' ? 'Salvesta tulemus' : 'Record result';
  await nurse.locator('#orders-panel [data-collect]').filter({ hasText: record }).first().click();
  await nurse.locator('#detail-dialog .close-button').click();
  await nurse.locator('.workarea-nav [data-care="tasks"]').click();
  await nurse.setViewportSize({ width: 390, height: 844 });
  const bedside = nurse.locator('.task-section li').filter({ hasText: language === 'et' ? 'Vooditest' : 'Bedside test' });
  await bedside.locator(`[data-collect][data-dose-patient="${patient}"]`).first().click();
  await nurse.locator('#poc-wristband').fill('DEMO-2051');
  await nurse.locator('#poc-value').fill('5,8');
  await nurse.locator('[data-poc-record]').click();
  await nurse.locator('#collect-error:not([hidden])').waitFor();
  await nurse.locator('#poc-wristband').fill(patient);
  assert.equal(await nurse.locator('#poc-value').inputValue(), '5,8');
  await nurse.locator('[data-poc-record]').click();
  await nurse.locator('#poc-form').waitFor({ state: 'hidden' });
  await nurse.setViewportSize({ width: 1440, height: 900 });
  await chart(nurse);
  await nurse.locator('[data-lab-trend="pocglucose"]').waitFor();
  await nurse.close();
  assert.deepEqual(errors, []);
  console.log(language, 'External laboratory entry, clinical review and nursing glucose workflows passed');
});
