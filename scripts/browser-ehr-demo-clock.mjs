// Shared demo time: admin-only settings, Tallinn wall times, live updates and preserved drafts.
import { openAdminView, clickChartControl } from './browser-ehr-controls.mjs';
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';
import { parseDateInput, parseDateTimeInput } from '../ehr/date-input.js';

const directory = await createTestSite(path.join(tmpdir(), 'ehr-demo-clock-browser-'));
assert.equal(path.dirname(directory), path.resolve(tmpdir()));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  env: { ...process.env, EHR_DB_PATH: path.join(directory, 'ehr'), EHR_CLOCK_MODE: 'fixed' },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '', browser;
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 15000);
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', code => { clearTimeout(timer); reject(new Error('Server exited: ' + code + output)); });
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  await mkdir(new URL('../artifacts/', import.meta.url), { recursive: true });
  const errors = [], expected409 = new Set();
  const workspace = async page => (await page.request.get(url + '/api/ehr/workspace')).json();
  const settings = async page => {
    const target = page.locator('[data-action="administration"]');
    await target.waitFor({ state: 'attached' });
    if (!await target.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await target.click();
    await openAdminView(page, 'settings');
  };
  const chart = async (page, care) => {
    const target = page.locator('.workarea-nav [data-care="patients"]');
    if (!await target.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await target.click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('[data-patient="DEMO-2048"]').first().click();
    if (await page.locator('#access-form').count()) {
      await page.locator('[name="access-reason"][value="treatment"]').check();
      await page.locator('button[form="access-form"]').click();
      await page.locator('#access-form').waitFor({ state: 'hidden' });
    }
    await page.locator(`.care-nav [data-care="${care}"]`).click();
  };
  const fits = async page => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'No page overflow');
    if (await page.locator('dialog[open]').count()) assert.equal(await page.locator('dialog[open]').evaluate(node => node.scrollWidth <= node.clientWidth + 1), true, 'No dialog overflow');
  };
  const person = async (userId, language) => {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(value => { if (location.protocol === 'http:' || location.protocol === 'https:') localStorage.setItem('ehis.language', value); }, language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() !== 'error') return;
      if (expected409.has(page) && /\b409\b/.test(message.text())) { expected409.delete(page); return; }
      errors.push(`${message.text()} (${message.location().url || page.url()})`);
    });
    assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } })).status(), 200);
    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor();
    return { context, page };
  };
  const readClock = async page => (await page.request.get(url + '/api/ehr/clock')).json();
  const setClock = async (page, values) => {
    const before = await readClock(page);
    const response = await page.request.put(url + '/api/ehr/admin/clock', { data: { expectedVersion: before.version, ...values } });
    const data = await response.json();
    assert.equal(response.status(), 200, data.error);
    return data.clock;
  };
  const refreshClock = async (page, now) => {
    await page.bringToFront();
    await page.evaluate(() => dispatchEvent(new Event('focus')));
    await page.waitForFunction(value => document.querySelector('.clock')?.dataset.now === value, now);
  };
  const save = async page => {
    const pending = page.waitForResponse(response => response.url().endsWith('/api/ehr/admin/clock') && response.request().method() === 'PUT');
    await page.locator('button[form="demo-clock-form"], #demo-clock-form button[type="submit"]').first().click();
    const response = await pending, data = await response.json();
    assert.equal(response.status(), 200, data.error);
    return data.clock;
  };
  for (const language of ['en', 'et']) {
    const { context: adminContext, page: admin } = await person('demo-andres', language);
    const initial = await setClock(admin, { mode: 'fixed', now: '2026-12-04T10:30' });
    await admin.reload();
    await settings(admin);
    await admin.locator('#demo-clock-form').waitFor();
    assert.equal(new Date(initial.now).toISOString(), '2026-12-04T08:30:00.000Z', 'Fixed wall time is interpreted in Tallinn');
    await admin.locator('#demo-clock-mode').selectOption('fixed');
    const time = admin.locator('#demo-clock-time'), native = time.locator('..').locator('[data-native-picker]');
    assert.equal(await time.getAttribute('type'), 'text');
    assert.notEqual(await time.getAttribute('data-calendar-datetime'), null, 'The clock uses the shared localized date/time control');
    assert.equal(await native.getAttribute('type'), 'datetime-local');
    await time.fill(language === 'et' ? '01.07.2027 10:30' : '01/07/2027 10:30');
    const timeButton = time.locator('..').locator('.date-time-picker-button');
    await timeButton.click();
    const timePopup = admin.locator('#' + await timeButton.getAttribute('aria-controls'));
    assert.equal(await timePopup.evaluate(node => node.matches(':popover-open')), true, 'The shared button opens its localized date/time popup');
    await timePopup.locator('[data-calendar-day="2027-07-15"]').click();
    await timePopup.locator('[data-picker-time]').fill('1215');
    await timePopup.locator('[data-picker-apply]').click();
    assert.equal(parseDateTimeInput(await time.inputValue()), '2027-07-15T12:15');
    const summer = await save(admin);
    assert.equal(new Date(summer.now).toISOString(), '2027-07-15T09:15:00.000Z', 'Summer time uses Tallinn UTC+03');
    await admin.reload();
    await settings(admin);
    assert.equal(await admin.locator('#demo-clock-mode').inputValue(), 'fixed');
    assert.equal(parseDateTimeInput(await time.inputValue()), '2027-07-15T12:15', 'The saved fixed clock persists after reload');
    assert.match(await admin.locator('.clock').innerText(), /12:15\b/, 'The header displays Tallinn time');
    for (const invalid of ['2027-03-28T03:30', '2027-10-31T03:30']) {
      await time.fill(invalid);
      await admin.locator('button[form="demo-clock-form"], #demo-clock-form button[type="submit"]').first().click();
      await admin.locator('#demo-clock-error:not([hidden])').waitFor();
      assert.equal((await readClock(admin)).version, summer.version, 'A missing or repeated DST wall time cannot change the clock');
    }
    await time.fill('2026-12-05T12:45');
    let winter = await save(admin);
    assert.equal(new Date(winter.now).toISOString(), '2026-12-05T10:45:00.000Z', 'Winter time uses Tallinn UTC+02 and an administrator may move backwards');
    await fits(admin);
    await admin.locator('#demo-clock-form').scrollIntoViewIfNeeded();
    await admin.screenshot({ path: fileURLToPath(new URL(`../artifacts/ehr-demo-clock-${language}-desktop.png`, import.meta.url)), animations: 'disabled' });
    await admin.setViewportSize({ width: 390, height: 844 });
    await fits(admin);
    await admin.locator('#demo-clock-form').scrollIntoViewIfNeeded();
    await admin.screenshot({ path: fileURLToPath(new URL(`../artifacts/ehr-demo-clock-${language}-mobile.png`, import.meta.url)), animations: 'disabled' });
    await admin.setViewportSize({ width: 1440, height: 1000 });

    const { context: otherAdminContext, page: otherAdmin } = await person('demo-andres', language);
    await time.fill('2026-12-05T13:30');
    winter = await setClock(otherAdmin, { mode: 'fixed', now: '2026-12-05T14:00' });
    await refreshClock(admin, winter.now);
    await admin.locator('[data-demo-clock-reload]:not([hidden])').waitFor();
    assert.equal(parseDateTimeInput(await time.inputValue()), '2026-12-05T13:30', 'A remote clock change preserves the typed settings draft');
    const staleResponse = admin.waitForResponse(response => response.url().endsWith('/api/ehr/admin/clock') && response.request().method() === 'PUT');
    expected409.add(admin);
    await admin.locator('#demo-clock-form button[type="submit"]').click();
    const stale = await staleResponse;
    assert.equal(stale.status(), 409, 'An outdated clock editor cannot overwrite another session');
    assert.equal((await stale.json()).clock.version, winter.version);
    await admin.locator('#demo-clock-error:not([hidden])').waitFor();
    assert.equal(parseDateTimeInput(await time.inputValue()), '2026-12-05T13:30', 'A rejected stale save retains the typed time');
    assert.equal((await readClock(admin)).now, winter.now);
    await admin.locator('[data-demo-clock-reload]').click();
    assert.equal(parseDateTimeInput(await time.inputValue()), '2026-12-05T14:00', 'Reload adopts the current settings explicitly');
    assert.equal(Number(await admin.locator('#demo-clock-form').getAttribute('data-version')), winter.version);
    await otherAdminContext.close();

    const { context: clinicianContext, page: notePage } = await person('demo-rasmus', language);
    assert.equal((await readClock(notePage)).now, winter.now, 'A second authenticated session reads the shared clock');
    assert.equal((await notePage.request.put(url + '/api/ehr/admin/clock', { data: { mode: 'live', expectedVersion: winter.version } })).status(), 403, 'A non-administrator cannot change the clock');
    assert.equal((await readClock(admin)).version, winter.version);
    assert.equal(await notePage.locator('[data-action="administration"]').count(), 0, 'This clinician has no Administration navigation');
    assert.equal(await notePage.locator('[data-admin-group="settings"]').count(), 0, 'Non-administrators cannot open organization settings');
    assert.equal(await notePage.locator('#demo-clock-form').count(), 0, 'Non-administrators have no clock editor');
    await chart(notePage, 'documentation');
    await notePage.locator('[data-action="new-document"]').click();
    const noteText = `Unfinished ${language} clinical note survives the shared clock.`;
    await notePage.locator('.rich-text-editor:has(#note-body) .rich-text-surface').fill(noteText);
    await notePage.locator('#note-form').evaluate(node => { globalThis.clockDraftForm = node; });

    const orderPage = await clinicianContext.newPage();
    orderPage.on('pageerror', error => errors.push(error.message));
    orderPage.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await orderPage.goto(url + '/');
    await orderPage.locator('.user-menu').waitFor();
    await chart(orderPage, 'imaging');
    await orderPage.locator('[data-img-new]').click();
    const question = `Unfinished ${language} radiology question survives the shared clock.`;
    await orderPage.locator('.rich-text-editor:has(#img-question) .rich-text-surface').fill(question);
    await orderPage.locator('#img-form').evaluate(node => { globalThis.clockDraftForm = node; });
    const selectedStudy = await orderPage.locator('#img-study').inputValue();

    await admin.locator('#demo-clock-mode').selectOption('live');
    const live = await save(admin);
    assert.equal(live.mode, 'live');
    assert.ok(Math.abs(Date.parse(live.now) - Date.now()) < 10000, 'Live time follows the server wall clock');
    for (const page of [notePage, orderPage]) {
      await page.bringToFront();
      await page.evaluate(() => dispatchEvent(new Event('focus')));
      await page.waitForFunction(() => document.querySelector('.clock')?.dataset.mode === 'live');
      const start = await page.locator('.clock').getAttribute('data-now');
      const visibleStart = await page.locator('.clock').innerText();
      await page.waitForFunction(value => Date.parse(document.querySelector('.clock')?.dataset.now) > Date.parse(value) + 1000, start);
      // The compact header changes at minute boundaries.
      await page.waitForFunction(value => document.querySelector('.clock').innerText !== value, visibleStart, { timeout: 65000 });
      assert.equal(await page.evaluate(() => globalThis.clockDraftForm?.isConnected && globalThis.clockDraftForm === document.querySelector('#note-form, #img-form')), true, 'Clock ticks preserve the existing unfinished form node');
    }
    assert.ok((await notePage.locator('#note-body').inputValue()).includes(noteText));
    assert.equal(await orderPage.locator('#img-question').inputValue(), question);
    assert.equal(await orderPage.locator('#img-study').inputValue(), selectedStudy);
    await orderPage.setViewportSize({ width: 390, height: 844 });
    await fits(orderPage);

    const changed = await setClock(admin, { mode: 'fixed', now: '2026-12-06T09:00' });
    for (const page of [notePage, orderPage]) await refreshClock(page, changed.now);
    assert.ok((await notePage.locator('#note-body').inputValue()).includes(noteText), 'A changed clock received from another session preserves the note');
    assert.equal(await orderPage.locator('#img-question').inputValue(), question, 'A changed clock received from another session preserves the order');
    // The test intentionally left a question unfinished. Confirm discarding the draft.
    const closeOrder = orderPage.locator('dialog[open] .dialog-header .close-button');
    await closeOrder.click();
    await closeOrder.click();
    await orderPage.locator('[data-img-new]').click();
    assert.equal(await orderPage.locator('#img-slot-day').getAttribute('min'), '2026-12-06', 'A newly opened calendar follows the changed shared day');
    assert.equal(await orderPage.locator('[data-scheduling-date-choice="2026-12-05"]').isDisabled(), true, 'The previous day is disabled in the appointment calendar');
    assert.ok(parseDateInput(await orderPage.locator('#img-slot-day').inputValue()) >= '2026-12-06');
    assert.equal((await workspace(orderPage)).clock.mode, 'fixed');
    await clinicianContext.close();
    await adminContext.close();
    process.stdout.write(language + ': admin fixed/live clock, Tallinn DST validation, shared session updates, preserved drafts and calendar dates PASS\n');
  }
  assert.deepEqual(errors, [], 'No script or console errors');
  process.stdout.write('No script or console errors PASS\n');
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  await removeTestSite(directory);
}
