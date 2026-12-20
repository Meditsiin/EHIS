// Dialysis booking workflows in both languages and layouts, against a disposable database.
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { patientRecords, tallinnDate } from '../ehr/model.js';
import { weekdayOf } from '../ehr/outpatient.js';
import { demoPassword } from '../server/ehr-security.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

const repository = fileURLToPath(new URL('../', import.meta.url));
const screenshots = path.join(repository, '.local-preview', 'dialysis');
const patientId = 'DEMO-2048', externalLocation = 'Keila dialysis centre';
const personalCode = patientRecords.find(record => record.patient.id === patientId).patient.personalCode;
const errors = [];

await withEhrBrowser(async ({ browser, url }) => {
  await mkdir(screenshots, { recursive: true });
  for (const language of ['en', 'et']) for (const width of [1440, 820, 390]) {
    const label = `${language}-${width === 390 ? 'mobile' : width === 820 ? 'tablet' : 'desktop'}`;
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(`${label}: ${error.stack}`));
    const call = async (route, data, method = 'POST') => {
      const response = await page.request.fetch(url + '/api/ehr/' + route, { method, headers: { 'X-Demo-Role': 'clinician' }, ...(data === undefined ? {} : { data }) });
      const body = await response.json();
      assert.equal(response.status(), 200, route + ': ' + JSON.stringify(body));
      return body;
    };
    const workspace = () => call('workspace', undefined, 'GET');
    const mutate = async (route, action, method = 'POST') => {
      const pending = page.waitForResponse(response => response.url().endsWith('/api/ehr/' + route) && response.request().method() === method);
      await action();
      const response = await pending, body = await response.json();
      assert.equal(response.status(), 200, route + ': ' + JSON.stringify(body));
      return body;
    };
    const dateText = value => value.split('-').reverse().join(language === 'et' ? '.' : '/');
    const date = async (id, value) => { await page.locator('#' + id).fill(dateText(value)); await page.locator('#' + id).press('Tab'); };
    const close = async () => { if (await page.locator('dialog[open]').count()) await page.locator('dialog[open] .dialog-header .close-button').click(); };
    const fits = async (surface, name) => {
      assert.equal(await surface.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, name + ' fits the page');
      await surface.screenshot({ path: path.join(screenshots, `${label}-${name}.png`), fullPage: true, animations: 'disabled' });
    };
    const workarea = async id => {
      const target = page.locator(`.workarea-nav [data-care="${id}"]`);
      if (!await target.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
      await target.click();
    };
    const dialysis = async () => {
      await workarea('patients');
      await clickChartControl(page.locator('[data-patient-scope="all"]'));
      await page.locator(`[data-patient="${patientId}"]:visible`).first().click();
      await page.locator('.care-nav [data-care="specialties"]').click();
      await page.locator('[data-spc-hub="dialysis"]').click();
    };
    const cancelBooking = async (appointment, reason) => {
      await page.locator(`[data-op-cancel="${appointment.id}"]`).click();
      await page.locator('#op-cancel-reason').fill(reason);
      const result = await mutate(`appointments/${appointment.id}/cancel`, () => page.locator('button[form="op-cancel-form"]').click());
      await page.locator('#op-cancel-form').waitFor({ state: 'hidden' });
      const saved = result.outpatient.appointments.find(item => item.id === appointment.id);
      assert.deepEqual([saved.status, saved.cancelReason, saved.version], ['Cancelled', reason, appointment.version + 1]);
    };

    await call('session', { userId: 'demo-andres', password: demoPassword });
    await call('reset', { reason: 'Dialysis browser regression' });
    const seeded = await workspace();
    assert.ok(seeded.outpatient.templates.filter(item => item.clinic === 'Dialysis').every(item => item.userId === null), 'Dialysis resources have no doctor owner');
    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor();
    await dialysis();
    await page.locator('[data-spc-dialysis-series]').click();
    await page.locator('#spc-series-template').selectOption('TPL-RILEY-HD1');
    await date('spc-series-from', '2026-12-07');
    await page.locator('#spc-series-sessions').fill('4');
    await page.locator('[name="spc-series-weekday"][value="3"]').uncheck();
    assert.match(await page.locator('#spc-series-frequency').innerText(), /2/);
    await fits(page, 'series');
    const submission = page.waitForRequest(request => request.url().endsWith('/specialties/dialysis-series') && request.method() === 'POST');
    const series = await mutate('specialties/dialysis-series', () => page.locator('button[form="spc-series-form"]').click());
    await page.locator('#spc-series-form').waitFor({ state: 'hidden' });
    const bookings = series.outpatient.appointments.filter(item => item.patientId === patientId && item.clinic === 'Dialysis').sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    assert.equal(bookings.length, 4);
    assert.deepEqual((await submission).postDataJSON().expectedStarts, bookings.map(item => item.start), 'Booked times match the submitted preview');
    assert.deepEqual(bookings.map(item => weekdayOf(tallinnDate(item.start))), [1, 5, 1, 5], 'Two sessions per week stay on Monday and Friday');
    assert.ok(bookings.every(item => item.userId === null && item.createdBy === 'Andres Mägi' && item.createdById === 'demo-andres'), 'A resource reservation retains the signed-in booking author without assigning a doctor');
    assert.doesNotMatch(await page.locator('#workspace').innerText(), /Rasmus Kuusk|\bnull\b|\bundefined\b/);
    const parallelCalendar = await call('calendar/templates', {
      userId: null, clinic: 'Dialysis', room: 'Dialysis station 2', deviceId: 'hd-2', weekdays: [1, 3, 5],
      from: '07:30', to: '11:30', slotMinutes: 240, validFrom: '2026-12-04', validTo: '2027-03-04', restriction: null, ruleMode: 'block',
    });
    const parallelTemplate = parallelCalendar.outpatient.templates.findLast(item => item.room === 'Dialysis station 2' && item.from === '07:30');
    const parallelBooking = await call('appointments', { patientId: 'DEMO-2051', templateId: parallelTemplate.id, start: bookings[0].start, visitType: 'Procedure', priority: 'Routine', reason: 'Independent dialysis station', confirmWarnings: true });
    assert.equal(parallelBooking.outpatient.appointments.filter(item => item.clinic === 'Dialysis' && item.start === bookings[0].start && item.status === 'Booked').length, 2, 'Independent resource calendars can run at the same time');
    const sessions = page.locator('.dialysis-sessions');
    assert.ok(await sessions.locator('[data-spc-dialysis-series] svg').isVisible());
    assert.deepEqual(await sessions.locator('li time').evaluateAll(times => times.map(time => time.dateTime)), bookings.map(item => item.start));
    assert.equal(await sessions.locator('li .badge').count(), bookings.length);
    assert.ok(await sessions.locator('li').evaluateAll(rows => rows.every(row => row.scrollWidth <= row.clientWidth + 1)));
    await fits(page, 'specialty-cancellation');
    await cancelBooking(bookings[0], 'Patient requested another date from dialysis records');
    assert.equal(await page.locator(`[data-op-cancel="${bookings[0].id}"]`).count(), 0);

    await workarea('schedule');
    await page.locator('#op-by').selectOption('room');
    await page.locator('#op-id').selectOption('Dialysis · Dialysis station 1');
    await date('op-calendar-day', '2026-12-11');
    assert.equal(await page.locator('[data-scheduling-prefix="outpatient"]').getAttribute('data-scheduling-range'), 'week');
    const card = page.locator(`[data-op-event="${bookings[1].id}"]`);
    assert.doesNotMatch(await card.innerText(), /Rasmus Kuusk|\bnull\b|\bundefined\b/);
    assert.match(await card.innerText(), language === 'et' ? /Dialüüsikoht 1/ : /Dialysis station 1/);
    await card.locator(`[data-op-show="${bookings[1].id}"]`).click();
    const appointmentDetails = await page.locator('dialog[open]').innerText();
    assert.match(appointmentDetails, language === 'et' ? /Broneerija/ : /Booked by/);
    assert.match(appointmentDetails, /Andres Mägi/);
    assert.doesNotMatch(appointmentDetails, /Rasmus Kuusk|Calendar clinician|Kalendri arst|\bnull\b|\bundefined\b/);
    await fits(page, 'reservation-author');
    await close();
    await fits(page, 'room-cancellation');
    await cancelBooking(bookings[1], 'Patient requested another date from room calendar');

    await clickChartControl(page.locator('[data-op-open="template"]'));
    assert.equal(await page.locator('#op-owner-search').isEnabled(), true, 'Ordinary clinician calendars retain their owner control');
    await page.locator('#op-room').selectOption('Dialysis · Dialysis station 1');
    assert.equal(await page.locator('#op-owner-search').isDisabled(), true);
    assert.equal(await page.locator('#op-owner-search').isVisible(), false, 'Dialysis resource calendars do not ask for a doctor owner');
    await page.locator('#op-room').selectOption('Internal medicine · Consultation 1');
    assert.equal(await page.locator('#op-owner-search').isEnabled(), true);
    assert.equal(await page.locator('#op-owner-search').isVisible(), true);
    assert.ok(!await page.locator('#op-external-dialysis').isVisible());
    await page.locator('#op-room').selectOption('external-dialysis');
    assert.ok(await page.locator('#op-external-note').isVisible());
    assert.ok(!await page.locator('#op-device-search').isVisible());
    await page.locator('#op-external-dialysis').fill(externalLocation);
    await page.locator('#op-room').selectOption('Internal medicine · Consultation 1');
    assert.ok(await page.locator('#op-owner-search').isVisible(), 'A hidden location draft cannot override a selected room');
    await page.locator('#op-room').selectOption('external-dialysis');
    assert.equal(await page.locator('#op-owner-search').isDisabled(), true);
    assert.equal(await page.locator('#op-owner-search').isVisible(), false, 'External dialysis locations also use resource calendars');
    await date('op-valid-from', '2026-12-07');
    await date('op-valid-to', '2026-12-31');
    for (const weekday of ['1', '3', '5']) await page.locator(`[name="op-weekday"][value="${weekday}"]`).check();
    await page.locator('#op-length').selectOption('240');
    await fits(page, 'external-slots');
    const external = await mutate('calendar/templates', () => page.locator('button[form="op-template-form"]').click());
    await page.locator('#op-template-form').waitFor({ state: 'hidden' });
    const template = external.outpatient.templates.find(item => item.room === externalLocation);
    assert.ok(template);
    assert.deepEqual([template.validFrom, template.validTo], ['2026-12-07', '2026-12-31']);
    assert.deepEqual([template.clinic, template.slotMinutes, template.deviceId, template.userId], ['Dialysis', 240, null, null]);
    await page.locator('#op-id').selectOption('Dialysis · ' + externalLocation);
    assert.equal(await page.locator('#op-id').inputValue(), 'Dialysis · ' + externalLocation, 'The external location is selectable in room view');

    await dialysis();
    await page.locator('[data-spc-dialysis-series]').click();
    await page.locator('#spc-series-template').selectOption(template.id);
    assert.ok((await page.locator('#spc-series-template option:checked').innerText()).includes(externalLocation), 'The external location is selectable for recurring dialysis');
    await close();
    assert.ok(await page.locator('#spc-series-error').isVisible(), 'Changing the station protects the unsaved booking');
    await close();
    await page.locator('[data-spc-new="dialysisPlan"]').click();
    await page.locator('#spc-sessionsPerWeek').fill('2');
    await date('spc-from', '2026-12-07');
    await date('spc-to', '2026-12-31');
    await page.locator('#spc-allowPatientBooking').check();
    await fits(page, 'permission');
    const permissionResult = await mutate('specialties', () => page.locator('button[form="spc-form"]').click());
    await page.locator('#spc-form').waitFor({ state: 'hidden' });
    const permission = permissionResult.records.find(record => record.patient.id === patientId).specialties.find(item => item.kind === 'dialysisPlan');
    assert.deepEqual([permission.values.sessionsPerWeek, permission.values.allowPatientBooking], [2, true]);

    const portalContext = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
    await portalContext.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const portal = await portalContext.newPage();
    portal.setDefaultTimeout(15000);
    portal.on('pageerror', error => errors.push(`${label} portal: ${error.message}`));
    await portal.goto(url + '/portal/');
    await portal.locator('[data-signin-method="id-card"]').click();
    await portal.locator('#portal-certificate').selectOption(personalCode);
    await portal.locator('#portal-signin-submit').click();
    await portal.locator('nav [data-tab="appointments"]').click();
    await portal.locator('#portal-dialysis-booking').waitFor();
    await fits(portal, 'patient-booking');
    for (let count = 0; count < 2; count++) {
      await portal.locator('#portal-dialysis-booking [data-hd-search]').fill(externalLocation);
      const slot = portal.locator('#portal-dialysis-booking [name="slot"]');
      const candidates = await slot.evaluateAll(nodes => nodes.map((node, index) => ({ index, value: node.value, label: node.getAttribute('aria-label') })));
      const chosen = candidates.find(item => item.label.includes(externalLocation) && tallinnDate(JSON.parse(item.value)[1]) < '2026-12-14');
      assert.ok(chosen, 'An external dialysis slot is available within the approved weekly allowance');
      await slot.nth(chosen.index).check();
      const pending = portal.waitForResponse(response => response.url().endsWith('/api/ehr/portal/dialysis-bookings') && response.request().method() === 'POST');
      await portal.locator('#portal-dialysis-booking button[type="submit"]').click();
      const response = await pending;
      assert.equal(response.status(), 200, await response.text());
      await portal.waitForFunction(() => document.querySelector('#portal')?.getAttribute('aria-busy') !== 'true');
    }
    const portalView = await (await portal.request.get(url + '/api/ehr/portal/me')).json();
    assert.equal(portalView.appointments.filter(item => item.clinic === 'Dialysis' && item.status === 'Booked' && tallinnDate(item.start) >= '2026-12-07' && tallinnDate(item.start) < '2026-12-14').length, 2);
    assert.equal(portalView.dialysis.slots.some(slot => tallinnDate(slot.start) < '2026-12-14'), false, 'The portal hides slots after the weekly allowance is used');
    const prohibited = await portal.request.post(url + '/api/ehr/portal/dialysis-bookings', { data: { templateId: 'TPL-RILEY-HD1', start: '2026-12-11T05:30:00.000Z' } });
    assert.equal(prohibited.status(), 409, 'The API also enforces the weekly limit');
    await fits(portal, 'patient-allowance-used');
    const final = await workspace();
    assert.equal(final.outpatient.appointments.filter(item => item.patientId === patientId && item.room === externalLocation && item.status === 'Booked').length, 2);
    await portalContext.close();
    await context.close();
    console.log(label + ': ownerless dialysis resources, author attribution, parallel stations, cancellation, external location and patient quota PASS');
  }
  assert.deepEqual(errors, [], 'No browser script errors');
});
