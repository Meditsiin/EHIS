// Focused procedure scheduling check; every mutation stays in a disposable database.
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { selectSchedulingTime, schedulingTimeValues } from './browser-ehr-controls.mjs';
import { demoNow, tallinnDate, addDays } from '../ehr/model.js';
import { parseDateInput } from '../ehr/date-input.js';
import { recordText } from '../ehr/i18n.js';

const today = tallinnDate(demoNow), tomorrow = addDays(today, 1), later = addDays(today, 49); // Beyond the six weeks of seeded opening hours.
await withEhrBrowser(async ({ browser, url }) => {
  await mkdir(new URL('../artifacts/', import.meta.url), { recursive: true });
  const errors = [];
  for (const language of ['en', 'et']) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    const workspace = async () => (await (await page.request.get(url + '/api/ehr/workspace')).json());
    const signIn = async userId => {
      if (page.url() !== 'about:blank') {
        await page.locator('.user-menu').click();
        await page.locator('[data-action="sign-out"]').click();
        await page.locator('.signin-page').waitFor();
      } else await page.goto(url + '/');
      await page.locator(`.signin-accounts [data-user="${userId}"]`).click();
      await page.locator('#signin-submit').click();
      await page.locator('.user-menu').waitFor();
    };
    const workarea = async id => {
      const opener = page.locator('[data-action="open-sidebar"]');
      if (await opener.isVisible()) await opener.click();
      await page.locator(`.workarea-nav [data-care="${id}"]`).click();
    };
    const close = () => page.getByRole('dialog').locator('.dialog-header .close-button').click();
    const openOrder = async (id, query) => {
      await page.locator('[data-orders="new"]').click();
      await page.locator('#catalogue-search').fill(query);
      await page.locator(`[data-catalogue-item="${id}"]`).click();
    };
    const selectFree = async id => {
      const values = await schedulingTimeValues(page, id);
      assert.ok(values.length, id + ' has a free time');
      await selectSchedulingTime(page, id, values[0]);
      return values[0];
    };
    const fits = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'No horizontal page overflow');
    await signIn('demo-andres');
    await workarea('patients');
    await page.locator('#patient-scope').selectOption('all');
    await page.locator('[data-patient="DEMO-2048"]').first().click();

    const before = new Set((await workspace()).serviceOrders.map(order => order.id));
    await openOrder('service:services-gastroscopy', 'Gastroscopy');
    const answer = () => page.locator('#service-fields input[type="radio"][required][value="false"]');
    assert.equal(await page.locator('#service-fields [required][value=true]').isChecked(), true);
    assert.ok(await page.locator('#service-fields .study-medication-summary').isVisible());
    await answer().check();
    await page.locator('#service-day').fill(later); await page.locator('#service-day').press('Tab');
    assert.equal(await answer().isChecked(), true, 'Changing the date keeps an explicit No');
    assert.deepEqual(await schedulingTimeValues(page, 'service-time'), [], 'A day without opened hours offers no timed appointments');
    assert.equal(await page.locator('#service-time').inputValue(), '', 'Untimed ordering remains available on a closed day');
    await page.locator('button[form="service-form"]').click();
    await page.locator('#service-form').waitFor({ state: 'hidden' });
    const untimed = (await workspace()).serviceOrders.find(order => !before.has(order.id));
    assert.equal(untimed.plannedAt, null);
    assert.equal(untimed.fields['Anticoagulant or antiplatelet medicine in use'], false);

    await openOrder('service:services-gastroscopy', 'Gastroscopy');
    await answer().check();
    await page.locator(`[data-scheduling-time-id="service-time"] [data-scheduling-date-choice="${tomorrow}"]`).click();
    const bookedAt = (await schedulingTimeValues(page, 'service-time'))[0];
    await selectSchedulingTime(page, 'service-time', bookedAt);
    assert.equal(parseDateInput(await page.locator('#service-day').inputValue()), tomorrow);
    assert.equal(await page.locator('#service-time').inputValue(), bookedAt, 'A suggested service appointment sets both date and time');
    assert.equal(await answer().isChecked(), true, 'A suggested appointment preserves the explicit prerequisite answer');
    await page.locator('button[form="service-form"]').click();
    await page.locator('#service-form').waitFor({ state: 'hidden' });
    assert.ok((await workspace()).serviceOrders.some(order => order.plannedAt === bookedAt));

    const imageBefore = new Set((await workspace()).imagingOrders.map(order => order.id));
    await openOrder('imaging:imaging-ct-biopsy', 'CT-guided biopsy');
    assert.equal(await page.locator('#img-study').inputValue(), 'imaging-ct-biopsy');
    assert.equal(await page.locator('#img-study').getAttribute('type'), 'hidden');
    assert.equal(await page.locator('#img-study-search').inputValue(), recordText('CT-guided biopsy', language), 'The catalogue commits the chosen study and its full visible name');
    await selectSchedulingTime(page, 'img-slot-time', '');
    assert.equal(await page.locator('#img-prerequisites [required][value=true]').isChecked(), true);
    await page.locator('#img-prerequisites input[type="radio"][required][value="false"]').check();
    await page.locator('.rich-text-editor:has(#img-question) .rich-text-surface').fill('Synthetic study scheduling check.');
    await page.locator('button[form="img-form"]').click();
    await page.locator('#img-form').waitFor({ state: 'hidden' });
    const imaging = (await workspace()).imagingOrders.find(order => !imageBefore.has(order.id));
    assert.equal(imaging.scheduledAt, null);
    assert.equal(imaging.fields['Anticoagulant or antiplatelet medicine in use'], false);

    await workarea('schedule');
    await page.locator('[data-schedule-mode="studies"]').click();
    await page.locator('#study-calendar-study').selectOption('services-gastroscopy');
    await page.locator(`[data-study-assign="service|${untimed.id}"]`).click();
    await page.locator('#assignment-day').fill(later); await page.locator('#assignment-day').press('Tab');
    await page.locator('button[form="study-assignment-form"]').click();
    await page.locator('#dialog-error').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#assignment-time').inputValue(), '', 'Assigning requires an actual free time');
    await page.locator('#assignment-day').fill(today);
    await page.locator('#assignment-day').press('Tab');
    await page.locator(`[data-scheduling-time-id="assignment-time"] [data-scheduling-date-choice="${tomorrow}"]`).click();
    const assigned = (await schedulingTimeValues(page, 'assignment-time'))[0];
    await selectSchedulingTime(page, 'assignment-time', assigned);
    assert.equal(parseDateInput(await page.locator('#assignment-day').inputValue()), tomorrow);
    assert.equal(await page.locator('#assignment-time').inputValue(), assigned, 'The same single-click choice works for performer assignment');
    assert.notEqual(assigned, bookedAt, 'The clinical booking is absent from the free times');
    await page.locator('button[form="study-assignment-form"]').click();
    await page.locator('#study-assignment-form').waitFor({ state: 'hidden' });
    assert.equal((await workspace()).serviceOrders.find(order => order.id === untimed.id).plannedAt, assigned);
    await page.locator('#study-calendar-day').fill('');
    await page.locator('[data-scheduling-prefix="study-calendar"] [data-scheduling-shift="1"][data-scheduling-unit="day"]').click();
    assert.equal(parseDateInput(await page.locator('#study-calendar-day').inputValue()), tomorrow, 'Clearing the date does not corrupt day navigation');

    await signIn('demo-jaana');
    await page.locator('[data-study-open]').click();
    assert.equal(await page.locator('#study-calendar-study option[value="services-gastroscopy"]').count(), 0, 'Nurses do not schedule endoscopy');

    await signIn('demo-indrek');
    assert.equal((await page.request.post(url + '/api/ehr/patients/DEMO-2048/access', { data: { reason: { kind: 'treatment' } } })).status(), 200);
    await page.reload();
    await workarea('schedule');
    await page.locator('#study-calendar-study').selectOption('imaging-ct-biopsy');
    await page.locator('#study-calendar-day').fill(later); await page.locator('#study-calendar-day').press('Tab');
    await page.locator('[data-study-action="open-slot"]').click();
    await page.locator('[data-study-hours-add]').click();
    await page.locator('#study-slot-from').fill('10:00');
    await page.locator('#study-slot-to').fill('12:00');
    const machineId = await page.locator('#study-slot-machine').inputValue();
    await page.locator('button[form="study-slot-form"]').click();
    await page.locator('#study-slot-form').waitFor({ state: 'hidden' });
    const slot = (await workspace()).studySlots.find(slot => slot.machineId === machineId && slot.date === later && slot.status === 'Open');
    await page.locator(`[data-study-assign="imaging|${imaging.id}"]`).click();
    await page.locator('#assignment-day').fill(later); await page.locator('#assignment-day').press('Tab');
    const imageAt = await selectFree('assignment-time');
    await page.locator('button[form="study-assignment-form"]').click();
    await page.locator('#study-assignment-form').waitFor({ state: 'hidden' });
    assert.equal((await workspace()).imagingOrders.find(order => order.id === imaging.id).scheduledAt, imageAt);
    await page.locator('.study-hours summary').click();
    await page.locator(`[data-study-close="${slot.id}"]`).click();
    await page.locator('button[form="study-close-form"]').click();
    await page.locator('#study-close-form').waitFor({ state: 'hidden' });
    const afterClose = await workspace();
    assert.equal(afterClose.studySlots.find(item => item.id === slot.id).status, 'Closed');
    assert.equal(afterClose.imagingOrders.find(order => order.id === imaging.id).scheduledAt, imageAt, 'Closing hours retains a booked study');
    await page.locator('.study-calendar .action-menu>button').click();
    await page.locator('[data-adm-edit="order-imaging"]').click();
    const oldMinutes = Number(await page.locator('#adm-cat-0-minutes').inputValue());
    await page.locator('#adm-cat-0-minutes').fill(String(oldMinutes + 5));
    await page.locator('button[form="adm-catalogue"]').click();
    await page.locator('#adm-catalogue').waitFor({ state: 'hidden' });
    assert.equal((await workspace()).orderConfig.imaging[0].minutes, oldMinutes + 5, 'The non-admin radiologist saves their study catalogue');
    await page.locator('.study-calendar').evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)));
    assert.equal(await page.locator('.study-calendar').evaluate(node => getComputedStyle(node).opacity), '1', 'A saved calendar remains fully opaque');
    assert.equal(await page.locator('.study-calendar').evaluate(node => Boolean(node.closest('[inert]'))), false);
    await fits();
    await page.screenshot({ path: fileURLToPath(new URL(`../artifacts/ehr-studies-${language}-desktop.png`, import.meta.url)), animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    await fits();
    await page.screenshot({ path: fileURLToPath(new URL(`../artifacts/ehr-studies-${language}-mobile.png`, import.meta.url)), animations: 'disabled' });
    await context.close();
    process.stdout.write(language + ': untimed/timed service and imaging orders, prerequisite No, performer assignment, slot close and non-admin catalogue, desktop/mobile PASS\n');
  }
  assert.deepEqual(errors, [], 'No script or console errors');
});
