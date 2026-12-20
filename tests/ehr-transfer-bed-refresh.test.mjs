import assert from 'node:assert/strict';
import test from 'node:test';
import { withEhrBrowser } from '../scripts/browser-ehr-fixture.mjs';
import { clickChartControl } from '../scripts/browser-ehr-controls.mjs';
import { demoPassword } from '../server/ehr-security.mjs';

test('Edge workstations refresh transfer bed choices without replacing the draft', { timeout: 300000 }, async () => {
  process.env.EHR_ENVIRONMENT = 'development';
  process.env.EHR_CATALOGUES = 'sample';
  await withEhrBrowser(async ({ browser, url }) => {
    const errors = [];
    async function workstation(userId, language) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/Tallinn' });
      page.setDefaultTimeout(25000);
      page.on('pageerror', error => errors.push(error.message));
      assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } })).status(), 200);
      await page.addInitScript(lang => { if (!localStorage.getItem('ehis.language')) localStorage.setItem('ehis.language', lang); }, language);
      await page.goto(url);
      await page.locator('.user-menu').waitFor();
      return page;
    }
    const lead = await workstation('demo-andres', 'et');
    const api = (page, route) => page.request.get(url + '/api/ehr' + route);
    const patientId = 'DEMO-2048', transfer = '/patients/' + patientId + '/encounters/current/transfer';
    const choices = transfer + '/bed-choices?ward=Ward%204B';
    const move = await lead.request.post(url + '/api/ehr' + transfer, { headers: { 'X-Demo-Role': 'clinician' }, data: { ward: 'ICU', bed: null, responsibleUserId: 'demo-intensivist', reason: 'Fictional transfer setup' } });
    assert.equal(move.status(), 200, move.ok() ? undefined : (await move.json()).error);
    assert.equal((await api(lead, transfer + '/bed-choices?ward=Unknown')).status(), 400);
    assert.equal((await api(lead, transfer.replace('/current/', '/missing/') + '/bed-choices?ward=ICU')).status(), 409);
    const initialResponse = await api(lead, choices);
    assert.equal(initialResponse.status(), 200);
    const initial = await initialResponse.json();
    assert.ok(initial.beds.length > 0 && !initial.beds.some(bed => bed.number === '13'), 'The fixture isolation bed starts in Cleaning');
    assert.ok(initial.beds.every(bed => Object.keys(bed).sort().join() === 'cohort,current,number'));

    await lead.locator('[data-care="ward"]').first().click();
    await lead.locator('#ward-filter').selectOption('4b');
    async function setStatus(status) {
      await lead.locator('[data-bed-info="4b-13"]').click();
      await lead.locator('#bed-status').selectOption(status);
      const saved = lead.waitForResponse(response => response.url().endsWith('/beds/4b-13/layout') && response.request().method() === 'PUT');
      await lead.locator('button[form="bed-place-form"]').click();
      const response = await saved;
      assert.equal(response.status(), 200, response.ok() ? undefined : (await response.json()).error);
      await lead.locator('#bed-place-form').waitFor({ state: 'hidden' });
    }

    const dispatcher = await workstation('demo-intensivist', 'en');
    const form = dispatcher.locator('#adt-transfer-form');
    const bed = form.locator('#adt-bed'), notice = form.locator('[data-adt-bed-status]');
    const refresh = form.locator('[data-adt="refresh-transfer-beds"]');
    async function openTransfer() {
      await dispatcher.locator('[data-care="ward"]').first().click();
      await dispatcher.locator('#ward-filter').selectOption('icu');
      // The setup patient is awaiting a bed in the ICU.
      await dispatcher.locator('[data-patient="' + patientId + '"]:visible').first().click();
      await clickChartControl(dispatcher.locator('[data-adt="ward-transfer"]').first());
      await form.locator('#adt-ward').selectOption('Ward 4B');
    }
    await openTransfer();
    await form.locator('#adt-reason').fill('Fictional draft');
    const originalForm = await form.elementHandle();
    assert.equal(await bed.locator('option[value="13"]').count(), 0);
    await setStatus('Available');
    assert.equal(await bed.locator('option[value="13"]').count(), 0, 'The dispatcher has an older list');
    await refresh.click();
    await notice.filter({ hasText: 'Free beds updated.' }).waitFor();
    assert.match(await bed.locator('option[value="13"]').textContent(), /Isolation room/);
    assert.equal(await bed.inputValue(), '', 'The bedless selection survives');
    assert.ok(await originalForm.evaluate(element => element.isConnected), 'The original draft form stays mounted');
    assert.equal(await form.locator('#adt-reason').inputValue(), 'Fictional draft');
    await bed.selectOption('13');
    await refresh.click();
    await notice.filter({ hasText: 'Free beds updated.' }).waitFor();
    assert.equal(await bed.inputValue(), '13', 'A still-available choice survives');

    await setStatus('Cleaning');
    await refresh.click();
    await notice.filter({ hasText: /selected bed is no longer available/ }).waitFor();
    assert.notEqual(await bed.inputValue(), '');
    assert.notEqual(await bed.inputValue(), '13');
    await dispatcher.locator('button[form="adt-transfer-form"]').click();
    await form.locator('#dialog-error').filter({ hasText: /selected bed is no longer available/ }).waitFor();
    assert.equal(await form.locator('#adt-reason').inputValue(), 'Fictional draft');
    await bed.selectOption('');
    await setStatus('Available');

    async function checkWidths(language) {
      for (const width of [1440, 820, 390]) {
        await dispatcher.setViewportSize({ width, height: 900 });
        assert.ok(await refresh.evaluate(button => button.getBoundingClientRect().right <= innerWidth && button.scrollWidth <= button.clientWidth + 1), language + ' at ' + width);
        assert.ok(await form.evaluate(element => element.scrollWidth <= element.clientWidth + 1), language + ' form at ' + width);
      }
    }
    await checkWidths('en');
    await dispatcher.setViewportSize({ width: 1440, height: 900 });
    await dispatcher.evaluate(() => localStorage.setItem('ehis.language', 'et'));
    await dispatcher.reload();
    await openTransfer();
    assert.match(await refresh.innerText(), /V.rskenda vabade voodite loendit/);
    await refresh.click();
    await notice.filter({ hasText: /Vabade voodite loend on v.rskendatud/ }).waitFor();
    await checkWidths('et');

    const outsider = await browser.newContext();
    const login = async userId => outsider.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } });
    assert.equal((await api(outsider, choices)).status(), 401);
    assert.equal((await login('demo-apteek')).status(), 200);
    assert.equal((await api(outsider, choices)).status(), 403, 'A pharmacy role cannot read transfer choices');
    assert.equal((await login('demo-renal-nurse')).status(), 200);
    assert.equal((await api(outsider, choices)).status(), 403, 'A transfer role still needs access to the chart');
    await outsider.close();
    assert.deepEqual(errors, []);
  });
});
