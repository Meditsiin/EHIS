import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { clickChartControl, findPatient } from './browser-ehr-controls.mjs';
import { demoPassword } from '../server/ehr-security.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  for (const language of ['en', 'et']) {
    const context = await browser.newContext({ timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 980 } });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(45000);
    page.on('pageerror', error => errors.push(error.message));
    const api = url + '/api/ehr/';
    const setTime = async now => {
      const clock = await (await page.request.get(api + 'clock')).json();
      const response = await page.request.put(api + 'admin/clock', { data: { expectedVersion: clock.version, mode: 'fixed', now } });
      assert.equal(response.status(), 200);
    };
    const fits = async selector => {
      for (const width of [1440, 820, 390]) {
        await page.setViewportSize({ width, height: 920 });
        assert.ok(await page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${selector} overflows at ${width} in ${language}`);
      }
    };
    assert.equal((await page.request.post(api + 'session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
    await setTime('2026-12-04T10:30');
    // Exercise both a standalone note and a named consultation on another ward.
    let requestId;
    if (language === 'et') {
      const sender = await browser.newContext();
      const request = sender.request;
      assert.equal((await request.post(api + 'session', { data: { userId: 'demo-rasmus', password: demoPassword } })).status(), 200);
      const headers = { 'X-Demo-Role': 'clinician' };
      const move = await request.put(api + 'patients/DEMO-2048/details/location', { headers,
        data: { value: { setting: 'Inpatient', ward: 'Ward 3A', bed: '1' } } });
      assert.equal(move.status(), 200, (await move.json()).error);
      const sent = await request.post(api + 'referrals', { headers, data: { patientId: 'DEMO-2048', encounterId: 'current',
        targetType: 'colleague', targetId: 'demo-andres', priority: 'Routine', question: 'Fictional ward consultation' } });
      const result = await sent.json();
      assert.equal(sent.status(), 200, result.error);
      requestId = result.referrals.find(row => row.question === 'Fictional ward consultation').id;
      await sender.close();
    }
    await page.goto(url + '/');
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await findPatient(page, 'DEMO-2048');
    await clickChartControl(page.locator('.chart-actions [data-remind]'));
    await page.locator('#reminder-time').waitFor();
    await fits('#detail-dialog .dialog-body');
    await page.locator('#detail-dialog .close-button').click();
    if (requestId) {
      await page.setViewportSize({ width: 1440, height: 980 });
      await page.locator('.workarea-nav [data-care="tasks"]').click();
      await page.locator(`[data-referral="${requestId}"]`).first().click();
      await page.locator('#detail-dialog [data-remind]').click();
      await page.locator('#reminder-form').waitFor();
      await page.locator('.dialog-back').click();
      await page.locator('#detail-dialog [data-referral-answer]').click();
    } else {
      await page.locator('[data-action="new-document"]').first().click();
      await page.locator('#note-kind').selectOption('consultation');
    }
    const editor = page.locator('.rich-text-editor:has(#note-body) .rich-text-surface');
    await editor.fill('Fictional consultation in progress');
    assert.deepEqual(errors, []);
    await page.locator('#detail-dialog [data-remind]').click();
    await page.locator('[data-reminder-days="3"]').click();
    assert.match(await page.locator('#reminder-time').inputValue(), /^07[./]12[./]2026 09:00$/);
    await page.locator('#reminder-note').fill('Review <follow-up>');
    const save = page.locator('button[form="reminder-form"]');
    await save.click();
    await editor.waitFor();
    assert.match(await editor.innerText(), /Fictional consultation in progress/);
    await setTime('2026-12-07T09:00');
    await page.evaluate(() => dispatchEvent(new Event('focus')));
    const alert = page.locator('[data-reminder-alert] button');
    await alert.waitFor();
    assert.ok(Number(await page.locator('[data-team-count]').textContent()) > 0);
    assert.match(await editor.innerText(), /Fictional consultation in progress/);
    await page.locator('[data-note-save-draft]').click();
    await page.locator('#note-form').waitFor({ state: 'hidden' });
    await alert.click();
    const card = page.locator('[data-reminder]');
    assert.match(await card.innerText(), /Review <follow-up>/);
    await fits('[data-reminder]');
    await card.locator('[data-reminder-snooze]').click();
    await save.click();
    await save.waitFor({ state: 'hidden' });
    assert.equal(await card.locator('.badge').count(), 0);
    await card.locator('[data-patient]').click();
    await page.locator('[data-patient-context="DEMO-2048"]').waitFor();
    await page.setViewportSize({ width: 1440, height: 980 });
    await page.reload();
    await page.locator('.workarea-nav [data-care="teamwork"]').click();
    await card.locator('[data-reminder-done]').click();
    await card.waitFor({ state: 'hidden' });
    assert.deepEqual(await (await page.request.get(api + 'teamwork/reminders')).json(), []);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(language, 'reminder workflow passed');
  }
}, { startupTimeout: 90000 });
