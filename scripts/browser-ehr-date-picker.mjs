import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { demoPassword } from '../server/ehr-security.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(() => localStorage.setItem('ehis.language', 'et'));
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
  await page.goto(url + '/');
  assert.equal(await page.evaluate(() => navigator.language), 'en-US');
  assert.equal(await page.locator('html').getAttribute('lang'), 'et');
  const openComposer = async () => {
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('[data-patient="DEMO-2048"]').first().click();
    await page.locator('[data-action="new-document"]').first().click();
  };
  await openComposer();
  const form = page.locator('#note-form'), input = form.locator('#note-time');
  const pencil = form.locator('[data-note-time-edit]'), timeEditor = form.locator('#note-time-editor');
  const button = input.locator('..').locator('.date-time-picker-button');
  const popup = page.locator('.date-picker-popover:popover-open');
  const time = popup.locator('[data-picker-time]'), options = popup.locator('[data-clock-toggle]');
  const openPicker = async () => {
    await pencil.click();
    assert.ok(await input.evaluate(node => document.activeElement === node), 'The pencil leaves focus in the field for typing');
    await button.click();
  };
  const compact = async () => {
    assert.equal(await timeEditor.isVisible(), false);
    assert.equal(await input.isDisabled(), true);
    assert.equal(await pencil.isVisible(), true);
  };
  assert.equal(await form.locator('[data-note-time-apply],[data-note-time-cancel]').count(), 0, 'Only the calendar owns Save/Cancel buttons');
  const metadataBefore = await form.locator('.note-author-line').evaluate(line => [...line.children].map(node => ({ text: node.textContent, x: node.getBoundingClientRect().x, y: node.getBoundingClientRect().y, right: node.getBoundingClientRect().right })));
  await openPicker();
  await popup.waitFor({ state: 'visible' });
  assert.equal(await form.locator('[data-note-time-label]').isVisible(), false, 'The displayed timestamp is replaced while editing');
  assert.equal(await pencil.isVisible(), false);
  assert.equal(await input.isVisible(), true);
  const metadataAfter = await form.locator('.note-author-line').evaluate(line => [...line.children].map(node => ({ text: node.textContent, x: node.getBoundingClientRect().x, y: node.getBoundingClientRect().y, right: node.getBoundingClientRect().right })));
  assert.deepEqual(metadataAfter.slice(0, -1), metadataBefore.slice(0, -1), 'Patient and author stay at their existing metadata positions');
  assert.ok(Math.abs(metadataAfter.at(-1).right - metadataBefore.at(-1).right) <= 1 && Math.abs(metadataAfter.at(-1).y - metadataBefore.at(-1).y) <= 1, 'The editing control keeps the timestamp metadata anchor');
  assert.equal(await popup.getAttribute('id'), await button.getAttribute('aria-controls'));
  assert.equal(await popup.getAttribute('role'), 'dialog');
  assert.doesNotMatch(await popup.innerText(), /\b(?:AM|PM)\b/, 'The clock never follows the browser 12-hour locale');
  assert.equal(await popup.locator('.date-picker-clock select').count(), 0);
  assert.equal(await time.getAttribute('inputmode'), 'numeric');
  assert.equal(await options.getAttribute('aria-expanded'), 'false');
  await time.fill('23:59');
  await time.press('End');
  await time.press('ArrowUp');
  assert.equal(await time.inputValue(), '23:00');
  await time.press('Shift+ArrowUp');
  assert.equal(await time.inputValue(), '00:00');
  await time.fill('0947');
  await options.click();
  assert.equal(await time.inputValue(), '09:47');
  assert.equal(await options.getAttribute('aria-expanded'), 'true');
  assert.equal(await popup.locator('[data-clock-hour]').count(), 24);
  assert.equal(await popup.locator('[data-clock-minute]').count(), 12);
  await popup.locator('[data-clock-hour="14"]').click();
  await popup.locator('[data-clock-minute="35"]').click();
  assert.equal(await time.inputValue(), '14:35');
  assert.equal(await popup.locator('[data-clock-minute="35"]').getAttribute('aria-pressed'), 'true');
  await time.fill('2535');
  await popup.locator('[data-picker-apply]').click();
  assert.ok(await popup.locator('[data-picker-error]').isVisible());
  assert.equal(await popup.locator('input[type="time"],input[type="datetime-local"]').count(), 0, 'Popup clock controls are independent of native browser formatting');
  await popup.locator('[data-picker-cancel]').click();
  await compact();

  for (const clock of ['00:00', '12:00', '23:59']) {
    await openPicker();
    await popup.waitFor({ state: 'visible' });
    assert.equal(await form.locator('[data-note-time-label]').isVisible(), false);
    await popup.locator('[data-calendar-day="2026-12-03"]').click();
    await time.fill(clock);
    await popup.locator('[data-picker-apply]').click();
    await popup.waitFor({ state: 'hidden' });
    assert.equal(await input.inputValue(), '03.12.2026 ' + clock, 'Picker roundtrips the displayed day and 24-hour time');
    await compact();
    assert.equal(await form.locator('#note-time-value').inputValue(), new Date('2026-12-03T' + clock + ':00+02:00').toISOString());
    assert.equal(await form.locator('[data-note-time-label]').innerText(), '03.12.2026 ' + clock);
  }

  await page.reload();
  await openComposer();
  await compact();
  assert.equal(await form.locator('[data-note-time-label]').innerText(), '03.12.2026 23:59');
  assert.equal(await form.locator('#note-time-value').inputValue(), '2026-12-03T21:59:00.000Z');
  await openPicker();
  await popup.waitFor({ state: 'visible' });

  const committedText = await input.inputValue();
  await time.fill('0830');
  await time.press('Escape');
  await popup.waitFor({ state: 'hidden' });
  assert.equal(await input.inputValue(), committedText, 'Escape cancels uncommitted picker changes');
  await compact();
  assert.equal(await page.locator('#detail-dialog').evaluate(dialog => dialog.open), true);
  assert.equal(await pencil.evaluate(button => document.activeElement === button), true, 'Escape returns focus to the timestamp pencil');
  await openPicker();
  await time.fill('0945');
  await popup.locator('[data-picker-cancel]').click();
  assert.equal(await input.inputValue(), committedText, 'Cancel leaves the field unchanged');
  await compact();

  // Constraints and availability remain attached to the original form control.
  await input.evaluate(input => { input.min = '2026-12-03T09:00'; input.max = '2026-12-03T17:00'; });
  await openPicker();
  await options.click();
  assert.ok(await popup.locator('[data-clock-hour="08"]').isDisabled());
  await popup.locator('[data-clock-hour="17"]').click();
  assert.ok(await popup.locator('[data-clock-minute="05"]').isDisabled());
  assert.ok(await popup.locator('[data-clock-minute="00"]').isEnabled());
  await time.fill('0859');
  await popup.locator('[data-picker-apply]').click();
  assert.equal(await popup.isVisible(), true);
  assert.ok((await popup.locator('[data-picker-error]:visible').innerText()).trim(), 'Out-of-range clock choices have visible feedback');
  assert.equal(await input.inputValue(), committedText);
  await time.fill('8');
  await time.press('Enter');
  assert.ok(await popup.locator('[data-picker-error]').isVisible(), 'A shorthand hour respects the minimum time');
  await popup.locator('[data-clock-hour="09"]').click();
  await popup.locator('[data-clock-minute="00"]').click();
  await popup.locator('[data-picker-apply]').click();
  assert.equal(await input.inputValue(), '03.12.2026 09:00');
  await compact();
  await input.evaluate(input => { input.removeAttribute('min'); input.removeAttribute('max'); });
  for (const [digits, expected] of [['9', '09:00'], ['12', '12:00'], ['947', '09:47']]) {
    await openPicker();
    await page.keyboard.type(digits);
    assert.equal(await time.inputValue(), digits, 'A partial entry stays editable');
    if (digits === '12') await popup.locator('[data-picker-apply]').click();
    else await time.press('Enter');
    assert.equal(await input.inputValue(), '03.12.2026 ' + expected);
    await compact();
  }
  await openPicker();
  await popup.locator('[data-calendar-day="2026-12-03"]').click();
  await page.keyboard.type('1347');
  await time.press('Enter');
  assert.equal(await input.inputValue(), '03.12.2026 13:47', 'Four digits set an exact time');
  await compact();
  await openPicker();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('0906');
  await page.keyboard.press('Enter');
  assert.equal(await input.inputValue(), '02.12.2026 09:06', 'Typing uses the day reached by keyboard navigation');
  await compact();
  await openPicker();
  await popup.locator('[data-picker-now]').click();
  assert.equal(await input.inputValue(), '04.12.2026 10:30', 'Now uses the shared fixed Tallinn clock');
  await compact();

  await pencil.click();
  const manualText = '03.12.2026 10:45';
  await input.fill('03122026 1045');
  await input.press('Enter');
  await compact();
  assert.equal(await form.locator('#note-time-value').inputValue(), '2026-12-03T08:45:00.000Z');
  assert.equal(await form.locator('[data-note-time-label]').innerText(), manualText);
  await pencil.click();
  await input.fill('03.12.2026 11:20');
  await input.press('Escape');
  await compact();
  assert.equal(await form.locator('[data-note-time-label]').innerText(), manualText, 'Escape cancels a typed edit');

  for (const attribute of ['disabled', 'readOnly']) {
    await openPicker();
    await input.evaluate((input, attribute) => { input[attribute] = true; }, attribute);
    await popup.waitFor({ state: 'hidden' });
    assert.equal(await button.isDisabled(), true, `The picker follows ${attribute} changes`);
    assert.equal(await input.inputValue(), manualText);
    await input.evaluate((input, attribute) => { input[attribute] = false; }, attribute);
    await page.waitForFunction(() => !document.querySelector('#note-time').parentElement.querySelector('.date-time-picker-button').disabled);
    if (await input.isVisible()) await input.press('Escape');
    await compact();
  }

  for (const width of [1440, 820, 390, 320]) {
    const height = width === 320 ? 568 : 800;
    await page.setViewportSize({ width, height });
    await openPicker();
    await popup.waitFor({ state: 'visible' });
    assert.ok(await popup.locator('.clock-choices').isHidden());
    assert.ok((await popup.locator('.date-picker-clock').boundingBox()).height <= 40, 'Time entry fits a single row');
    assert.ok(await popup.evaluate(node => node.offsetWidth <= 21 * parseFloat(getComputedStyle(document.documentElement).fontSize) + 1), 'Default picker stays as narrow as the calendar');
    await options.click();
    const bounds = await popup.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1, `${width}px picker stays inside the viewport: ${JSON.stringify(bounds)}`);
    assert.ok(await popup.evaluate(node => node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1), 'Date, time and actions fit without scrolling');
    const clock = await popup.locator('.clock-choices').boundingBox();
    assert.ok(width >= 560 ? clock.width <= 170 : clock.height <= 200, 'The clock stays compact beside or below the calendar');
    assert.ok(await popup.locator('.clock-options button').evaluateAll(buttons =>
      buttons.length === 36 && buttons.every(button => button.offsetWidth >= 24 && button.offsetHeight >= 24)), 'All time shortcuts retain usable targets');
    assert.doesNotMatch(await popup.innerText(), /\b(?:AM|PM)\b/);
    await popup.locator('[data-picker-cancel]').click();
    await compact();
  }
  // A partial time must not propagate to individual doses or submit a round.
  const nurse = await browser.newPage({ locale: 'et-EE', timezoneId: 'Europe/Tallinn' });
  nurse.on('pageerror', error => errors.push(error.message));
  assert.equal((await nurse.request.post(url + '/api/ehr/session', { data: { userId: 'demo-jaana', password: demoPassword } })).status(), 200);
  await nurse.goto(url + '/');
  await nurse.locator('.workarea-nav [data-care="tasks"]').click();
  await nurse.locator('[data-give-slot]').first().click();
  const round = nurse.locator('#give-time'), dose = nurse.locator('.give-row-time').first();
  const before = await dose.inputValue(), date = (await round.inputValue()).split(' ')[0];
  await round.fill(date + ' 9');
  assert.equal(await dose.inputValue(), before);
  await round.press('Enter');
  assert.equal(await dose.inputValue(), '09:00');
  await round.fill(date + ' 947');
  assert.equal(await dose.inputValue(), '09:00');
  await round.press('Tab');
  assert.equal(await dose.inputValue(), '09:47');
  await dose.fill('8');
  await dose.press('Enter');
  await round.fill(date + ' 10');
  await round.press('Tab');
  assert.equal(await dose.inputValue(), '08:00', 'An edited dose keeps its own time');
  await nurse.close();
  assert.deepEqual(errors, []);
  console.log('PASS Estonian 24-hour picker under en-US browser locale, midnight/noon/end-day, constraints, cancellation, disabled/read-only, and responsive layout');
});
