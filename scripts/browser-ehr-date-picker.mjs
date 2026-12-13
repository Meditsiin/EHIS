import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { demoPassword } from '../server/ehr-security.mjs';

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
    await page.locator('#patient-scope').selectOption('all');
    await page.locator('[data-patient="DEMO-2048"]').first().click();
    await page.locator('[data-action="new-document"]').first().click();
  };
  await openComposer();
  const form = page.locator('#note-form'), input = form.locator('#note-time');
  const pencil = form.locator('[data-note-time-edit]'), timeEditor = form.locator('#note-time-editor');
  const button = input.locator('..').locator('.date-time-picker-button');
  const popup = page.locator('.date-picker-popover:popover-open');
  const hour = popup.locator('[data-picker-hour]'), minute = popup.locator('[data-picker-minute]');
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
  assert.equal(await hour.getAttribute('inputmode'), 'numeric');
  assert.equal(await minute.getAttribute('inputmode'), 'numeric');
  await hour.fill('23');
  await minute.fill('59');
  await minute.press('ArrowUp');
  assert.equal(await minute.inputValue(), '00');
  await popup.locator('[data-picker-hour] + [data-clock-step]').click();
  assert.equal(await hour.inputValue(), '00');
  await hour.fill('25');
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
    const [hours, minutes] = clock.split(':');
    await hour.fill(hours);
    await minute.fill(minutes);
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
  await hour.fill('08');
  await minute.fill('30');
  await hour.press('Escape');
  await popup.waitFor({ state: 'hidden' });
  assert.equal(await input.inputValue(), committedText, 'Escape cancels uncommitted picker changes');
  await compact();
  assert.equal(await page.locator('#detail-dialog').evaluate(dialog => dialog.open), true);
  assert.equal(await pencil.evaluate(button => document.activeElement === button), true, 'Escape returns focus to the timestamp pencil');
  await openPicker();
  await hour.fill('09');
  await minute.fill('45');
  await popup.locator('[data-picker-cancel]').click();
  assert.equal(await input.inputValue(), committedText, 'Cancel leaves the field unchanged');
  await compact();

  // Constraints and availability remain attached to the original form control.
  await input.evaluate(input => { input.min = '2026-12-03T09:00'; input.max = '2026-12-03T17:00'; });
  await openPicker();
  await hour.fill('08');
  await minute.fill('59');
  await popup.locator('[data-picker-apply]').click();
  assert.equal(await popup.isVisible(), true);
  assert.ok((await popup.locator('[data-picker-error]:visible').innerText()).trim(), 'Out-of-range clock choices have visible feedback');
  assert.equal(await input.inputValue(), committedText);
  await hour.fill('09');
  await minute.fill('00');
  await popup.locator('[data-picker-apply]').click();
  assert.equal(await input.inputValue(), '03.12.2026 09:00');
  await compact();
  await input.evaluate(input => { input.removeAttribute('min'); input.removeAttribute('max'); });

  await pencil.click();
  const manualText = '03.12.2026 10:45';
  await input.fill(manualText);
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

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await openPicker();
    await popup.waitFor({ state: 'visible' });
    const bounds = await popup.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= 801, `${width}px picker stays inside the viewport: ${JSON.stringify(bounds)}`);
    assert.equal(await popup.evaluate(popup => popup.scrollWidth <= popup.clientWidth + 1), true, 'Calendar and clock do not overflow the popup');
    assert.doesNotMatch(await popup.innerText(), /\b(?:AM|PM)\b/);
    await popup.locator('[data-picker-cancel]').click();
    await compact();
  }
  assert.deepEqual(errors, []);
  console.log('PASS Estonian 24-hour picker under en-US browser locale, midnight/noon/end-day, constraints, cancellation, disabled/read-only, and responsive layout');
});
