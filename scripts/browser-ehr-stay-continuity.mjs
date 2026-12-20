// npm run test:fast -- scripts/browser-ehr-stay-continuity.mjs
import assert from 'node:assert/strict';
import { demoPassword } from '../server/ehr-security.mjs';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { clickChartControl, findPatient } from './browser-ehr-controls.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  const errors = [], patient = 'DEMO-2048', medicine = 'home-maya-ibuprofen';
  async function signIn(userId, language) {
    const page = await browser.newPage({ timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 950 } });
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(lang => {
      localStorage.setItem('ehis.language', lang);
      window.print = () => {
        if (!document.querySelector('[data-stay-certificate]')) throw Error('Unexpected print');
        window.dispatchEvent(new Event('beforeprint'));
        document.body.dataset.printed = 'yes';
      };
    }, language);
    const post = async (path, data) => {
      const response = await page.request.post(url + '/api/ehr/' + path, { data, headers: { 'X-Demo-Role': 'clinician' } });
      const result = await response.json();
      assert.equal(response.status(), 200, path + ' ' + result.error);
      return result;
    };
    await post('session', { userId, password: demoPassword });
    return { page, post };
  }
  async function open(page, tab) {
    await page.goto(url);
    await page.locator('.user-menu').waitFor();
    await page.locator('.workarea-nav [data-care="' + tab + '"]').click();
  }
  async function fits(page) {
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.locator('#detail-dialog').evaluate(dialog => [dialog, ...dialog.querySelectorAll('.dialog-body, .dialog-footer')]
        .filter(node => node.scrollWidth > node.clientWidth + 2).map(node => [node.className, node.scrollWidth, node.clientWidth,
          [...node.querySelectorAll('*')].filter(el => el.getBoundingClientRect().right > innerWidth && !el.closest('.or-case-tabs')).slice(0, 6).map(el => el.id || el.className)]));
      assert.deepEqual(overflow, [], 'Dialog overflow at ' + width + ' ' + JSON.stringify(overflow));
    }
  }
  for (const language of ['en', 'et']) {
    const { page } = await signIn('demo-records', language);
    try {
      await open(page, 'patients');
      await findPatient(page, patient);
      if (await page.locator('#access-form').count()) {
        await page.locator('[name="access-reason"][value="release"]').check();
        await page.locator('[data-stay-access]').click();
      } else {
        await page.locator('.care-nav [data-care="chart"]').click();
        await clickChartControl(page.locator('[data-security-action="stay-certificate"]').first());
      }
      await page.locator('#stay-verified').waitFor();
      assert.equal(await page.locator('#stay-certificate-form').evaluate(form => form.checkValidity()), false);
      await fits(page);
      await page.locator('#stay-verified').check();
      await page.locator('[form="stay-certificate-form"]').click();
      await page.locator('body[data-printed="yes"]').waitFor();
      await page.emulateMedia({ media: 'print' });
      const printed = await page.locator('body').innerText();
      assert.match(printed, /2026/);
      assert.doesNotMatch(printed, /DEMO-2048|Ward 4B|Ibuprofen|Ibuprofeen|K80\.2|Osakond 4B/);
      assert.equal(await page.locator('[data-release-sheet]').count(), 1);
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      assert.equal(await page.locator('[data-stay-certificate]').count(), 0);
      console.log(language, 'verified dates-only print');
    } finally { await page.close(); }
  }
  for (const language of ['en', 'et']) {
    const { page, post } = await signIn('demo-andres', language);
    try {
      if (language === 'en') {
        await post('home-medications/' + medicine + '/hold', { reason: 'Planned operation', expectedVersion: 1 });
        await post('patients/' + patient + '/encounters/current/discharge', { destination: 'Home', confirmWarnings: true });
        await post('patients/' + patient + '/encounters', { type: 'Inpatient', ward: 'Ward 4B', bed: null, reason: 'Planned surgery', responsibleUserId: 'demo-andres' });
      }
      console.log(language, 'opening readmission');
      await open(page, 'theatre');
      await page.locator('[data-or-tab="waiting"]').click();
      await page.locator('[data-or-case="OP-MAYA-CHOLE"]').first().click();
      const link = page.locator('[data-oc-action="readmit"]');
      await link.waitFor();
      await fits(page);
      if (language === 'et') {
        const saved = page.waitForResponse(response => response.url().endsWith('/OP-MAYA-CHOLE/readmit'));
        await link.click();
        const response = await saved;
        assert.equal(response.status(), 200, (await response.json()).error);
        await link.waitFor({ state: 'detached' });
      }
      console.log(language, 'opening withheld medicine');
      await page.setViewportSize({ width: 1440, height: 900 });
      await open(page, 'patients');
      await findPatient(page, patient);
      await page.locator('.care-nav [data-care="medications"]').click();
      await page.locator('[data-med-view="list"]').click();
      await page.locator('[data-home-med="' + medicine + '"]').first().click();
      await page.locator('#mc-home-from-' + medicine).fill(language === 'et' ? '04.12.2026' : '04/12/2026');
      await page.locator('#mc-home-time-' + medicine).fill('20:00');
      await fits(page);
      if (language === 'et') {
        const saved = page.waitForResponse(response => response.url().endsWith('/' + medicine + '/resume'));
        await page.locator('[data-resume-home]').click();
        const response = await saved;
        assert.equal(response.status(), 200, (await response.json()).error);
        assert.equal(response.request().postDataJSON().fromTime, '20:00');
        await page.locator('[data-home-med="' + medicine + '"]').filter({ hasText: '20:00' }).first().waitFor();
      }
      console.log(language, 'admission and restart checks passed');
      if (language === 'et') {
        await page.setViewportSize({ width: 1440, height: 900 });
        await post('home-medications/' + medicine + '/hold', { reason: 'New plan', expectedVersion: 3 });
        await open(page, 'patients');
        await findPatient(page, patient);
        await page.locator('.care-nav [data-care="chart"]').click();
        await clickChartControl(page.locator('[data-adt="discharge"]').first());
        await page.locator('[data-adt-home-review]').click();
        const timing = page.locator('#mc-home-time-' + medicine);
        await timing.waitFor();
        assert.equal(await timing.inputValue(), '20:00');
        await timing.fill('21:00');
        await fits(page);
        const confirm = page.waitForResponse(response => response.url().endsWith('/' + medicine + '/confirm'));
        await page.locator('[data-home-fix="confirm"][data-id="' + medicine + '"]').click();
        const result = await confirm;
        assert.equal(result.status(), 200, (await result.json()).error);
        assert.equal(result.request().postDataJSON().fromTime, '21:00');
        console.log('Discharge review changed a planned restart');
        await page.setViewportSize({ width: 1440, height: 900 });
        await post('tasks', { patientId: patient, assignedTo: 'demo-andres', label: 'Emergency operation: anaesthetist called',
          body: 'Fictional older call', dueAt: '2026-12-04T08:30:00Z', priority: 'High' });
        await open(page, 'tasks');
        await page.locator('[data-review-call]').first().click();
        await page.locator('#withdraw-call-reason').fill('Earlier operation completed');
        const closed = page.waitForResponse(response => response.url().endsWith('/cancel'));
        await page.locator('[form="review-call"]').click();
        const response = await closed;
        assert.equal(response.status(), 200, (await response.json()).error);
        await page.locator('[data-review-call]').waitFor({ state: 'detached' });
        console.log('Older call reviewed and withdrawn');
      }
    } finally { await page.close(); }
  }
  assert.deepEqual(errors, []);
}, { startupTimeout: 120000 });
