// Shared calendar controls and outpatient follow-up scheduling against a disposable database.
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addDays, tallinnTimeToISO } from '../ehr/model.js';
import { draftCourse, seedConfig } from '../ehr/infection-oncology.js';
import { demoPassword } from '../server/ehr-security.mjs';
import { selectSchedulingTime, schedulingTimeValues, selectStaff, clickChartControl } from './browser-ehr-controls.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const screenshots = path.join(root, '.local-preview/ehr-schedule');
await withEhrBrowser(async ({ browser, url }) => {
  await mkdir(screenshots, { recursive: true });
  const errors = [], patientId = 'DEMO-2048', start = tallinnTimeToISO('2026-12-07T09:00'), movedStart = tallinnTimeToISO('2027-01-07T09:00');
  for (const language of ['en', 'et']) for (const width of [1440, 390]) {
    const label = `${language}-${width === 390 ? 'mobile' : 'desktop'}`;
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(`${label}: ${error.message}`));
    async function post(route, data) {
      const response = await page.request.post(url + '/api/ehr/' + route, { data, headers: { 'X-Demo-Role': 'clinician' } });
      assert.equal(response.status(), 200, await response.text());
      return response.json();
    }
    const workspace = async () => (await page.request.get(url + '/api/ehr/workspace')).json();
    const navigation = prefix => page.locator(`[data-scheduling-prefix="${prefix}"]`);
    const period = (prefix, range) => navigation(prefix).locator(`[data-scheduling-view="${range}"]`).click();
    const shift = (prefix, unit, step) => navigation(prefix).locator(`[data-scheduling-unit="${unit}"][data-scheduling-shift="${step}"]`).click();
    const pickDate = async (id, day) => { await page.locator('#' + id).fill(day); await page.locator('#' + id).press('Tab'); };
    const close = () => page.locator('dialog[open] .dialog-header .close-button').click();
    async function workarea(id) {
      const target = page.locator(`.workarea-nav [data-care="${id}"]`);
      if (!await target.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
      await target.click();
    }
    async function departmentSchedule() {
      await workarea('schedule');
      await page.locator('#op-by').selectOption('clinic');
      await page.locator('#op-id').selectOption('Internal medicine');
    }
    await post('session', { userId: 'demo-andres', password: demoPassword });
    await post('reset', { reason: 'Shared schedule browser regression' });
    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor({ timeout: 35000 }).catch(error => { throw errors.length ? new Error(errors.join('\n')) : error; });
    await workarea('schedule');
    assert.equal(await page.locator('#op-by').inputValue(), 'doctor', 'Clinicians start with their personal calendar');
    assert.equal(await page.locator('#op-id').inputValue(), 'demo-andres', 'Andres sees his own calendar rather than an inferred department');
    if (language === 'en' && width === 1440) {
      await page.locator('#op-by').selectOption('clinic');
      await page.locator('#op-id').selectOption('Cardiology');
      await workarea('patients');
      await workarea('schedule');
      assert.equal(await page.locator('#op-by').inputValue(), 'clinic');
      assert.equal(await page.locator('#op-id').inputValue(), 'Cardiology', 'Explicit filters remain selected during the same login');
      await page.locator('[data-schedule-mode="studies"]').click();
      const signInAs = async userId => {
        await page.locator('.user-menu').click();
        await page.locator('[data-action="sign-out"]').click();
        await page.locator('.signin-accounts').waitFor();
        await page.locator(`.signin-accounts [data-user="${userId}"]`).click();
        await page.locator('#signin-submit').click();
        await page.locator('.user-menu').waitFor();
        await workarea('schedule');
      };
      await signInAs('demo-mart');
      assert.equal(await page.locator('#op-by').inputValue(), 'doctor');
      assert.equal(await page.locator('#op-id').inputValue(), 'demo-mart', 'Switching to a surgeon resets the former user’s calendar');
      assert.equal(await page.locator('.op-appointment-card').count(), 0, 'No unrelated appointments fill an unconfigured surgeon calendar');
      assert.equal(await page.locator('.op-week-scroll [data-op-book]').count(), 0, 'An unconfigured personal calendar has no invented slots');
      assert.equal((await workspace()).currentUser.id, 'demo-mart');
      await signInAs('demo-andres');
      assert.equal(await page.locator('#op-id').inputValue(), 'demo-andres', 'Signing back in restores the account’s own default');
    }
    // The following shared booking regression deliberately exercises the department calendar containing Nora.
    await departmentSchedule();
    const initial = await workspace(), noraId = 'DEMO-2062', nora = initial.records.find(row => row.patient.id === noraId).patient.name;
    const assertNoraChartRestricted = data => {
      const record = data.records.find(row => row.patient.id === noraId);
      assert.equal(record.restricted, true, 'Scheduling does not create access to the clinical chart');
      assert.deepEqual(record.notes ?? [], [], 'Appointment management never returns protected clinical notes');
      assert.deepEqual(record.medications ?? [], [], 'Appointment management never returns protected prescriptions');
      assert.equal(Boolean(record.accessGiven), false, 'Scheduling does not log a chart-access reason');
    };
    assertNoraChartRestricted(initial);
    assert.equal(await navigation('outpatient').getAttribute('data-scheduling-range'), 'week', 'The schedule starts with a weekly overview');
    const timetable = page.locator('.scheduling-timetable[data-scheduling-timetable="outpatient"]');
    assert.equal(await timetable.locator('thead th[data-scheduling-column]').count(), 7, 'All days remain reachable by scrolling');
    assert.equal(await timetable.evaluate(element => element.scrollHeight === element.clientHeight), true, 'The timetable uses natural page height');
    if (width === 390) {
      assert.equal(await page.locator('[data-op-week-day]').count(), 7, 'The mobile week has a seven-day strip');
      await page.locator('[data-op-week-day="2026-12-03"]').click();
      assert.equal(await navigation('outpatient').getAttribute('data-scheduling-range'), 'week', 'Choosing a mobile day keeps the weekly view');
      assert.equal(await timetable.locator('thead th.scheduling-selected-column[data-scheduling-column="2026-12-03"]').count(), 1);
      await page.locator('[data-op-week-day="2026-12-04"]').click();
    }
    assert.ok(await timetable.locator('.scheduling-hour').count() > 0, 'The week uses the shared timetable and hourly time axis');
    const hours = await timetable.locator('.scheduling-hour').evaluateAll(nodes => nodes.map(node => Number(node.textContent.slice(0, 2))));
    assert.ok(hours.every((hour, index) => !index || hour === hours[index - 1] + 1), 'Empty hours remain on the time axis');
    assert.ok(await timetable.evaluate(element => {
      const selected = element.querySelector('th[data-scheduling-column="2026-12-04"]'), frame = element.getBoundingClientRect(), day = selected?.getBoundingClientRect();
      return day && day.left >= frame.left && day.right <= frame.right;
    }), 'The current day is visible when the week opens');
    const occupied = page.locator('[data-op-event="APT-NORA"]');
    assert.equal(initial.outpatient.appointments.find(item => item.id === 'APT-NORA').anonymous, true);
    assert.doesNotMatch(await occupied.innerText(), new RegExp(nora));
    assert.equal(await occupied.locator('[data-op-move]').count(), 1, 'An occupied slot can be moved without chart details');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'The weekly grid scrolls inside the page');
    await page.screenshot({ path: path.join(screenshots, label + '.png'), fullPage: false, animations: 'disabled' });

    const bar = page.locator('.op-main-calendar .table-scrollbar');
    async function checkCalendar(scroll) {
      assert.ok(await bar.isVisible());
      assert.equal(await bar.count(), 1);
      assert.equal(await scroll.evaluate(el => getComputedStyle(el).scrollbarWidth), 'none', 'Only the sticky scrollbar is shown');
      assert.equal(await scroll.evaluate(el => el.offsetHeight - el.clientHeight), 0, 'No native scrollbar below the calendar');
      assert.ok(await occupied.locator('[data-op-cancel]').count());
      assert.ok(await scroll.evaluate(element => [...element.querySelectorAll('td, th, .op-appointment-card, button, .badge')].every(node =>
        node.scrollWidth <= node.clientWidth + 1)), 'Calendar labels and actions fit their cells');
      if (scroll !== timetable) {
        await bar.press('Home');
        assert.equal(await scroll.evaluate(el => el.scrollLeft), 0);
        await bar.press('End');
        assert.ok(await scroll.evaluate(el => el.scrollLeft > 0 && el.scrollLeft === el.scrollWidth - el.clientWidth), 'The last day is reachable');
        assert.equal(await scroll.locator('[data-op-day^="2027-01"]').count(), 0, 'Month scrolling stays within December');
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await checkCalendar(timetable);
    const scrollWeek = async (key, monday) => {
      await bar.press(key);
      await page.locator(`[data-op-week-day="${monday}"]`).waitFor({ state: 'attached' });
      assert.ok(await timetable.locator('thead th[data-scheduling-column]').count() <= 21, 'The week window stays bounded');
      assert.ok(await timetable.evaluate(el => {
        const { left, right } = el.getBoundingClientRect();
        const axis = el.querySelector('thead th').getBoundingClientRect();
        const selected = el.querySelector('th.scheduling-selected-column')?.getBoundingClientRect();
        return Math.abs(axis.left - left) < 1 && selected && selected.left >= axis.right - 1 && selected.right <= right + 1
          && el.scrollLeft > 0 && el.scrollLeft < el.scrollWidth - el.clientWidth;
      }), 'The selected week stays in view and more scrolling is possible in either direction');
    };
    await scrollWeek('Home', '2026-11-23');
    await scrollWeek('End', '2026-11-30');
    await scrollWeek('End', '2026-12-07');
    assert.ok(await timetable.locator('[data-op-book*="2026-12-07"]').count(), 'Newly loaded days include bookable slots');
    await scrollWeek('Home', '2026-11-30');
    await navigation('outpatient').locator('[data-scheduling-today]').click();
    // Cross the boundary with an eight-pixel pan. Moving the backing window
    // must not move Monday by an extra week or replace its interactive cells.
    const movement = await timetable.evaluate(async el => {
      const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const axis = el.querySelector('thead th').getBoundingClientRect().width;
      const sunday = el.querySelector('th[data-scheduling-column="2026-12-06"]');
      el.scrollLeft += sunday.getBoundingClientRect().right - el.getBoundingClientRect().left - (el.clientWidth + axis) / 2 - 4;
      await frame();
      const monday = el.querySelector('th[data-scheduling-column="2026-12-07"]');
      const before = monday.getBoundingClientRect().left;
      el.scrollLeft += 8;
      await frame();
      return monday.isConnected && before - monday.getBoundingClientRect().left;
    });
    assert.ok(Math.abs(movement - 8) <= 1, 'No jump when the next week becomes current');
    assert.equal(await navigation('outpatient').getAttribute('data-scheduling-date'), '2026-12-07');
    assert.equal(await page.locator('#op-calendar-day').inputValue(), language === 'et' ? '07.12.2026' : '07/12/2026');
    await navigation('outpatient').locator('[data-scheduling-today]').click();
    if (width === 1440) {
      await page.setViewportSize({ width: 820, height: 1000 });
      await checkCalendar(timetable);
      const cell = timetable.locator('tbody tr').first().locator('td:not([aria-hidden])').nth(1);
      await cell.hover();
      const before = await timetable.evaluate(el => el.scrollLeft);
      await page.keyboard.down('Shift');
      await page.mouse.wheel(0, 150);
      await page.keyboard.up('Shift');
      await page.waitForFunction(x => document.querySelector('.op-week-scroll').scrollLeft > x + 50, before);
      const box = await cell.boundingBox();
      const left = await timetable.evaluate(el => el.scrollLeft);
      await page.mouse.move(box.x + 150, box.y + 20);
      await page.mouse.down();
      await page.mouse.move(box.x + 70, box.y + 20, { steps: 5 });
      await page.mouse.up();
      assert.ok(await timetable.evaluate(el => el.scrollLeft) > left + 50, 'Dragging the grid pans the week');
      await page.setViewportSize({ width: 1920, height: 1000 });
      assert.ok(await bar.isVisible(), 'Wide screens can also scroll to adjacent weeks');
      await pickDate('op-calendar-day', '2026-12-31');
      await scrollWeek('End', '2027-01-04');
      await scrollWeek('Home', '2026-12-28');
      await page.setViewportSize({ width, height: 1000 });
      await navigation('outpatient').locator('[data-scheduling-today]').click();
    }
    await period('outpatient', 'month');
    const dateBeforeReport = await navigation('outpatient').getAttribute('data-scheduling-date');
    assert.deepEqual(await navigation('outpatient').locator('[data-scheduling-view]').evaluateAll(buttons => buttons.map(button => button.dataset.schedulingView)), ['day', 'week', 'month']);
    assert.ok(await page.locator('.schedule-modes').evaluate(el => el.scrollWidth <= el.clientWidth), 'Schedule modes fit on screen');
    const header = async () => page.locator('.schedule-heading h1, .schedule-modes').evaluateAll(elements => elements.map(el => {
      const { x, y } = el.getBoundingClientRect();
      return [el.textContent, x, y];
    }));
    await page.evaluate(() => window.scrollTo(0, 0));
    const before = await header();
    assert.equal(before[0][0], language === 'et' ? 'Vastuvõtuajad' : 'Appointment times');
    await page.locator('[data-schedule-mode="studies"]').click();
    assert.ok(await page.locator('.study-calendar').isVisible());
    assert.deepEqual(await header(), before, 'Procedures keeps the heading and view switcher in place');
    await page.locator('[data-schedule-mode="resources"]').click();
    assert.deepEqual(await header(), before, 'Resource use keeps the heading and view switcher in place');
    assert.equal(await navigation('op-resources').getAttribute('data-scheduling-date'), dateBeforeReport);
    assert.equal(await page.locator('#op-by, [data-scheduling-view], [data-op-open="book"]').count(), 0);
    assert.ok(await page.locator('.op-resources table').first().isVisible());
    await page.screenshot({ path: path.join(screenshots, label + '-resources.png'), animations: 'disabled' });
    await shift('op-resources', 'week', '1');
    assert.equal(await navigation('op-resources').getAttribute('data-scheduling-date'), addDays(dateBeforeReport, 7));
    await page.locator('[data-schedule-mode="appointments"]').click();
    assert.equal(await navigation('outpatient').getAttribute('data-scheduling-range'), 'month');
    assert.equal(await navigation('outpatient').getAttribute('data-scheduling-date'), dateBeforeReport);
    assert.equal(await page.locator('#op-by').inputValue(), 'clinic');
    assert.equal(await page.locator('#op-id').inputValue(), 'Internal medicine');
    assert.ok(!await occupied.isVisible(), 'The month starts with compact daily totals');
    await occupied.locator('..').locator('summary').click();
    await checkCalendar(page.locator('.op-month-scroll'));
    await period('outpatient', 'week');
    assert.equal(await page.locator('#op-by option:checked').innerText(), language === 'et' ? 'Eriala' : 'Specialty');
    await page.locator('[data-op-open="waiting"]').click();
    assert.ok(await page.locator('[data-op-wait-empty]').isVisible());
    await page.locator('[data-op-wait-add]').click();
    assert.equal(await page.locator('#op-wait-clinic').inputValue(), 'Internal medicine');
    await page.locator('#op-wait-patient-search').fill(patientId);
    await page.locator('#op-wait-patient-search').press('Enter');
    assert.equal(await page.locator('#op-wait-patient').inputValue(), patientId);
    await selectStaff(page, 'op-wait-doctor', 'demo-andres');
    await page.locator('#op-wait-channel').selectOption('E-mail');
    await page.locator('[form="op-wait-form"]').click();
    await page.locator('#op-wait-form').waitFor({ state: 'hidden' });
    await page.locator('[data-op-wait-remove]').waitFor();
    await close();
    await page.locator('[data-op-open="waiting"]').click();
    await page.locator('#op-wait-search').fill('absent patient');
    assert.ok(!await page.locator('[data-op-wait-remove]').isVisible());
    await page.locator('#op-wait-search').fill(patientId);
    await page.screenshot({ path: path.join(screenshots, label + '-waiting.png') });
    await page.locator('[data-op-wait-remove]').click();
    await page.locator('#op-wait-reason').fill('Other arrangements');
    await page.locator('[form="op-wait-remove-form"]').click();
    await page.locator('#op-wait-remove-form').waitFor({ state: 'hidden' });
    assert.equal((await workspace()).outpatient.waiting.length, 0);
    assert.ok(await page.locator('[data-op-wait-empty]').isVisible());
    await close();

    await clickChartControl(page.locator('[data-op-open="template"]'));
    await page.locator('#op-room').selectOption('Nephrology · Nephrology consultation');
    await pickDate('op-valid-from', '2027-02-01');
    await pickDate('op-valid-to', '2027-02-28');
    await page.locator('[name="op-weekday"][value="1"]').check();
    await page.locator('#op-to').fill('10:00');
    await page.locator('[data-op-period-add]').click();
    await page.locator('[data-period="-1"] [value="2"][name="op-weekday"]').check();
    await page.locator('#op-from-1').fill('12:00');
    await page.locator('#op-to-1').fill('14:00');
    await page.locator('[data-op-period-add]').click();
    await pickDate('op-valid-from-2', '2027-03-01');
    await pickDate('op-valid-to-2', '2027-03-07');
    await page.locator('[data-period="-2"] [value="3"][name="op-weekday"]').check();
    await page.locator('#op-from-2').fill('10:00');
    await page.locator('[data-op-period-add]').click();
    await page.locator('[data-op-period-remove]').last().click();
    assert.ok(await page.locator('.dialog-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.screenshot({ path: path.join(screenshots, label + '-periods.png') });
    await page.locator('[form="op-template-form"]').click();
    assert.match(await page.locator('#op-template-form #dialog-error').innerText(), /2: .*?(overlap|kattuvad)/, 'The second period clashes with the calendar owner’s Tuesday clinic');
    await selectStaff(page, 'op-owner', 'demo-helen');
    await page.locator('[form="op-template-form"]').click();
    await page.locator('#op-template-form').waitFor({ state: 'hidden' });
    const opened = (await workspace()).outpatient.templates.filter(row => row.clinic === 'Nephrology' && row.userId === 'demo-helen');
    assert.deepEqual(opened.map(row => [row.validFrom, row.validTo, row.weekdays, row.from, row.to]), [
      ['2027-02-01', '2027-02-28', [1], '08:00', '10:00'],
      ['2027-02-01', '2027-02-28', [2], '12:00', '14:00'],
      ['2027-03-01', '2027-03-07', [3], '10:00', '12:00'],
    ]);

    if (language === 'en' && width === 1440) {
      const dragStart = tallinnTimeToISO('2026-12-04T11:00'), moveRoute = url + '/api/ehr/appointments/APT-NORA/move';
      const movedResponse = page.waitForResponse(response => response.url() === moveRoute && response.request().method() === 'POST');
      await page.locator('[data-scheduling-drag="APT-NORA"]').dragTo(page.locator(`[data-scheduling-drop="TPL-ELENA-IM|${dragStart}"]`));
      if (await page.locator('#op-move-form').count()) {
        if (await page.locator('#op-confirm').count()) await page.locator('#op-confirm').check();
        await page.locator('button[form="op-move-form"]').click();
      }
      const dragResponse = await movedResponse;
      assert.equal(dragResponse.status(), 200, await dragResponse.text());
      assertNoraChartRestricted(await dragResponse.json());
      await page.waitForFunction(() => document.querySelector('[data-scheduling-drag="APT-NORA"] time')?.textContent.startsWith('11:00'));
      const dragged = (await workspace()).outpatient.appointments.find(row => row.id === 'APT-NORA');
      assert.deepEqual([dragged.start, dragged.version], [dragStart, 2]);
      const busyData = await post('appointments', { patientId, templateId: 'TPL-ELENA-IM', start: tallinnTimeToISO('2026-12-04T11:30'), visitType: 'Outpatient visit', priority: 'Routine', reason: 'Busy drag target', confirmWarnings: true });
      const busy = busyData.outpatient.appointments.at(-1);
      await page.reload(); await page.locator('.user-menu').waitFor(); await departmentSchedule();
      let unexpectedMoves = 0;
      const onMove = request => { if (request.url() === moveRoute && request.method() === 'POST') unexpectedMoves++; };
      page.on('request', onMove);
      await page.locator('[data-scheduling-drag="APT-NORA"]').dragTo(page.locator(`[data-scheduling-drag="${busy.id}"]`));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(unexpectedMoves, 0, 'A booked cell cannot be a drop target');
      page.off('request', onMove);
      const unchanged = (await workspace()).outpatient.appointments.find(row => row.id === 'APT-NORA');
      assert.deepEqual([unchanged.start, unchanged.version], [dragStart, 2], 'Dropping onto a busy booking changes nothing');
    }

    const beforeManualMove = (await workspace()).outpatient.appointments.find(row => row.id === 'APT-NORA');
    const manualStart = tallinnTimeToISO('2026-12-07T08:00');
    await page.locator('[data-op-move="APT-NORA"]').click();
    await pickDate('op-booking-day', '2026-12-07');
    await selectSchedulingTime(page, 'op-slot', 'TPL-ELENA-IM|' + manualStart);
    await page.locator('button[form="op-move-form"]').click();
    if (await page.locator('#op-confirm').count()) {
      await page.locator('#op-confirm').check();
      await page.locator('button[form="op-move-form"]').click();
    }
    await page.locator('#op-move-form').waitFor({ state: 'hidden' });
    const afterManualMove = await workspace(), manuallyMoved = afterManualMove.outpatient.appointments.find(row => row.id === 'APT-NORA');
    assert.deepEqual([manuallyMoved.start, manuallyMoved.version], [manualStart, beforeManualMove.version + 1], 'Manual rescheduling needs booking permission without opening the chart');
    assert.equal(manuallyMoved.anonymous, true);
    assert.equal(manuallyMoved.moves, undefined, 'The abbreviated appointment omits history');
    assertNoraChartRestricted(afterManualMove);
    assert.equal((await page.request.get(url + '/api/ehr/patients/' + noraId + '/history')).status(), 403, 'Clinical history still requires chart access');
    assert.equal(await page.locator('[data-op-event="APT-NORA"] [data-patient]').count(), 0);
    await workarea('patients');
    await page.locator('#patient-scope').selectOption('all');
    await page.locator('#patient-status').selectOption('all');
    await page.locator('#patient-search').fill(noraId);
    await page.locator('tr [data-patient="DEMO-2062"]').first().click();
    await page.locator('#access-form').waitFor();
    assert.equal(await page.locator('.care-nav').count(), 0, 'Opening the protected chart still asks for an access reason');
    await close();

    await page.locator('#patient-search').fill('');
    const referred = await post('referrals', { patientId, encounterId: 'current', targetType: 'outpatient', targetId: 'internal-medicine', priority: 'Routine', question: 'One-month outpatient follow-up' });
    const referral = referred.referrals.at(-1);
    const bookedData = await post('appointments', { patientId, templateId: 'TPL-ELENA-IM', start, visitType: 'Follow-up visit', priority: 'Routine', reason: 'One-month outpatient follow-up', referralId: referral.id });
    const booked = bookedData.outpatient.appointments.at(-1);
    await page.reload(); await page.locator('.user-menu').waitFor(); await departmentSchedule();
    await pickDate('op-calendar-day', '2026-12-07');
    assert.equal(await navigation('outpatient').getAttribute('data-scheduling-date'), '2026-12-07', 'A typed date jumps directly to the target period');
    await page.locator(`[data-op-move="${booked.id}"]`).click();
    const picker = page.locator('[data-scheduling-time-id="op-slot"]');
    assert.equal(await picker.locator('select:visible').count(), 0, 'The move picker has no time dropdown');
    assert.equal(await page.locator('#op-slot').getAttribute('type'), 'hidden');
    assert.equal(await picker.locator('.scheduling-month-calendar').count(), 1, 'The move picker shows a real month calendar');
    assert.equal(await picker.locator('.scheduling-timetable').count(), 1, 'The move picker reuses the overview timetable');
    await shift('op-booking', 'month', '1');
    const newKey = 'TPL-ELENA-IM|' + movedStart;
    assert.equal(await navigation('op-booking').getAttribute('data-scheduling-date'), '2027-01-07');
    assert.equal(await page.locator('#op-slot').inputValue(), newKey, 'A month jump keeps the appointment clock time when available');
    await picker.locator('[data-scheduling-date-choice="2027-01-07"]').click();
    await selectSchedulingTime(page, 'op-slot', newKey);
    assert.equal(await picker.locator(`[data-scheduling-choice="${newKey}"]`).getAttribute('aria-pressed'), 'true', 'The clicked timetable cell remains selected');
    await page.locator('dialog[open]').evaluate(dialog => { dialog.scrollTop = 0; });
    await page.screenshot({ path: path.join(screenshots, label + '-picker.png'), fullPage: false, animations: 'disabled' });
    const route = url + '/api/ehr/appointments/' + booked.id + '/move';
    await page.route(route, route => route.fulfill({ status: 409, json: { error: 'The clinician is already booked at this time.' } }));
    await page.locator('button[form="op-move-form"]').click();
    await page.locator('#dialog-error').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#op-slot').inputValue(), newKey, 'A refused save preserves the selected time');
    assert.equal(await navigation('op-booking').getAttribute('data-scheduling-date'), '2027-01-07');
    await page.screenshot({ path: path.join(screenshots, label + '-move.png'), fullPage: false, animations: 'disabled' });
    await page.unroute(route);
    await page.locator('button[form="op-move-form"]').click();
    await page.locator('#op-move-form').waitFor({ state: 'hidden' });
    const saved = await workspace(), moved = saved.outpatient.appointments.find(row => row.id === booked.id);
    assert.deepEqual([moved.start, moved.version, moved.referralId, moved.visitType, moved.moves.at(-1).from], [movedStart, 2, referral.id, 'Follow-up visit', start]);
    assert.equal(saved.referrals.find(row => row.id === referral.id).appointmentId, booked.id, 'Moving preserves the booked referral');
    const history = await (await page.request.get(url + '/api/ehr/patients/' + patientId + '/history')).json();
    assert.ok(history.history.some(row => row.action === 'appointment.moved' && row.entityId === booked.id), 'The month-ahead move is audited');

    const secondDoctor = await post('appointments', { patientId: 'DEMO-2051', templateId: 'TPL-SAM-IM', start: tallinnTimeToISO('2026-12-11T09:00'), visitType: 'Outpatient visit', priority: 'Routine', reason: 'Keep the selected clinician' });
    const sam = secondDoctor.outpatient.appointments.at(-1);
    await page.reload(); await page.locator('.user-menu').waitFor(); await departmentSchedule();
    await pickDate('op-calendar-day', '2026-12-11');
    await page.locator(`[data-op-move="${sam.id}"]`).click();
    await shift('op-booking', 'month', '1');
    assert.equal(await page.locator('#op-slot').inputValue(), 'TPL-SAM-IM|' + tallinnTimeToISO('2027-01-11T09:00'), 'Date changes retain the original clinician when another clinician offers the same time');
    await close();
    await post('calendar/blocks', { userId: 'demo-eleri', start: tallinnTimeToISO('2027-01-08T10:00'), end: tallinnTimeToISO('2027-01-11T10:00'), reason: 'Multi-day calendar fixture' });
    await page.reload(); await page.locator('.user-menu').waitFor(); await departmentSchedule();
    await pickDate('op-calendar-day', '2027-01-09');
    const spanning = timetable.locator('th[data-scheduling-column="2027-01-09"] .op-blocked-time');
    assert.match(await spanning.innerText(), /\b0?8\b.*\b11\b/, 'A spanning block shows its full dates on closed days');
    assert.equal(await page.locator('tbody .op-blocked-time').filter({ hasText: 'Multi-day calendar fixture' }).count(), 0, 'Multi-day blocks do not appear as zero-duration hourly events');

    await page.locator('[data-op-open="book"]').click();
    assert.ok(await page.locator('[data-scheduling-time-id="op-slot"] .scheduling-hour').evaluateAll(nodes => nodes.every(node => Number(node.textContent.slice(0, 2)) >= 8)), 'Multi-day absences are shown within working hours instead of adding empty overnight rows');
    const additionalStaff = page.locator('.op-staff-picker');
    assert.equal(await additionalStaff.evaluate(details => details.open), false, 'Additional staff stays collapsed unless needed');
    const staff = additionalStaff.locator('[data-staff-picker="op-staff"]');
    assert.equal(await staff.locator('input[type="checkbox"]').count(), 0, 'Staff selection uses the shared search');
    assert.ok(await staff.locator('[data-staff-choice]').count() <= 10, 'Staff results stay bounded');
    await additionalStaff.locator('summary').click();
    await selectStaff(page, 'op-staff', 'demo-jaana');
    assert.deepEqual(JSON.parse(await page.locator('#op-staff').inputValue()), ['demo-jaana']);
    assert.equal(await staff.locator('[data-staff-remove="demo-jaana"]').count(), 1, 'Selected staff appear as removable chips');
    await page.locator('#op-staff-search').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(screenshots, label + '-staff.png'), fullPage: false, animations: 'disabled' });
    await page.locator('#op-reason').fill('Draft retained while browsing dates');
    await page.locator('#op-type').selectOption('Follow-up visit');
    assert.ok(await picker.locator('[data-scheduling-date-choice="2027-01-04"].has-free-times').count());
    assert.equal(await picker.locator('[data-scheduling-date-choice="2027-01-03"].has-free-times').count(), 0);
    await picker.locator('[data-scheduling-date-choice="2027-01-03"]').click();
    assert.equal(await page.locator('#op-slot').inputValue(), '', 'A closed day has no stale time selected');
    assert.deepEqual(await schedulingTimeValues(page, 'op-slot'), [], 'The closed day shows no clickable free times');
    assert.equal(await page.locator('#op-reason').inputValue(), 'Draft retained while browsing dates');
    assert.equal(await page.locator('#op-type').inputValue(), 'Follow-up visit');
    assert.deepEqual(JSON.parse(await page.locator('#op-staff').inputValue()), ['demo-jaana'], 'Date browsing preserves the selected staff');
    await page.locator('[data-op-next-free]').click();
    assert.equal(await navigation('op-booking').getAttribute('data-scheduling-date'), '2027-01-04', 'Next free slot advances from the chosen closed day');
    await shift('op-booking', 'month', '1');
    await picker.locator('[data-scheduling-date-choice="2027-02-01"]').click();
    const later = (await schedulingTimeValues(page, 'op-slot')).find(value => value.startsWith('TPL-ELENA-IM|2027-02-01'));
    assert.ok(later, 'A far-future date is reachable beyond the old first-forty-slots limit');
    await selectSchedulingTime(page, 'op-slot', later);
    assert.equal(await page.locator('dialog[open]').evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth), true, 'The date/time picker fits the viewport');
    await close();
    assert.match(await page.locator('dialog[open]').innerText(), /unsaved changes|salvestamata muudatusi/);
    await close();

    await workarea('patients');
    await page.locator('#patient-scope').selectOption('all');
    await page.locator(`[data-patient="${patientId}"]`).first().click();
    await page.locator('.care-nav [data-care="chart"]').click();
    const loadHistory = page.locator('[data-action="load-history"]');
    if (await loadHistory.isVisible()) {
      await loadHistory.click();
      await loadHistory.waitFor({ state: 'hidden' });
    }
    await clickChartControl(page.locator('[data-adt="provider-transfer"]'));
    assert.equal(await page.locator('#adt-responsible').inputValue(), 'demo-andres', 'ADT retains its responsible-clinician default');
    assert.ok((await page.locator('#adt-responsible-search').inputValue()).includes(initial.currentUser.name));
    await page.locator('#adt-responsible-search').fill('unknown-staff-no-match');
    assert.equal(await page.locator('#adt-responsible').inputValue(), '', 'Typing requires an explicit clinician choice');
    assert.equal(await page.locator('#adt-responsible-search').evaluate(input => input.checkValidity()), false);
    await selectStaff(page, 'adt-responsible', 'demo-eleri');
    assert.equal(await page.locator('#adt-responsible').inputValue(), 'demo-eleri');
    assert.equal(await page.locator('#adt-responsible-search').evaluate(input => input.checkValidity()), true);
    await close();
    if (await page.locator('dialog[open]').isVisible()) {
      assert.match(await page.locator('dialog[open]').innerText(), /unsaved changes|salvestamata muudatusi/);
      await close();
    }
    await page.locator('.care-nav [data-care="medications"]').click();
    await page.locator('[data-med-view="week"]').click();
    await pickDate('med-calendar-day', '2027-01-20');
    await shift('medication-calendar', 'month', '1');
    assert.equal(await navigation('medication-calendar').getAttribute('data-scheduling-date'), '2027-02-20');
    await navigation('medication-calendar').locator('[data-scheduling-today]').click();
    assert.equal(await navigation('medication-calendar').getAttribute('data-scheduling-date'), initial.now.slice(0, 10));

    await workarea('theatre');
    await pickDate('or-calendar-day', '2027-01-20');
    await shift('theatre', 'month', '1');
    assert.equal(await navigation('theatre').getAttribute('data-scheduling-date'), '2027-02-20');
    await page.locator('[data-or-tab="stats"]').click(); await shift('theatre', 'week', '1');
    assert.equal(await navigation('theatre').getAttribute('data-scheduling-date'), '2027-02-27', 'Operating-room statistics keep weekly navigation');

    // Read-only UI fixture spans two months; no treatment plan or prescription is written.
    await page.route('**/api/ehr/workspace', async route => {
      const response = await route.fetch(), data = await response.json();
      const sample = data.outpatient.appointments.find(item => item.id === 'APT-NORA');
      for (let day = 7; day <= 11; day++) for (let i = 0; i < 24; i++) {
        const start = Date.UTC(2026, 11, day, 6, 15 * i);
        data.outpatient.appointments.push({ ...sample, id: `UI-DENSE-${day}-${i}`, start: new Date(start).toISOString(), end: new Date(start + 900000).toISOString() });
      }
      data.infectionOncology.rows.push({ id: 'UI-CALENDAR-COURSE', type: 'course', patientId: 'DEMO-2051', status: 'Planned', version: 1, ...draftCourse({ protocolId: 'FOLFOX', start: '2026-12-07', cycles: 4 }, seedConfig.protocols) });
      await route.fulfill({ response, json: data });
    });
    await page.reload(); await page.locator('.user-menu').waitFor(); await departmentSchedule();
    await pickDate('op-calendar-day', '2026-12-08');
    const dense = page.locator('.op-compact-booking').filter({ has: page.locator('[data-op-event="UI-DENSE-8-0"]') });
    assert.ok((await dense.boundingBox()).height < 70);
    await dense.locator('summary').click();
    assert.ok(await dense.locator('[data-op-cancel]').isVisible());
    await period('outpatient', 'month');
    const busyDay = page.locator('.op-calendar td').filter({ has: page.locator('[data-op-day="2026-12-08"]') });
    assert.match(await busyDay.innerText(), /24/);
    assert.ok((await busyDay.boundingBox()).height < 110, 'Busy dates remain compact even with 24 appointments each');
    await busyDay.locator('[data-op-day]').first().click();
    assert.equal(await page.locator('.op-row [data-op-cancel]').count(), 24, 'All bookings remain accessible on the day');
    await workarea('oncology');
    await page.locator('#io-onc-patient').selectOption('DEMO-2051');
    const treatment = page.locator('.panel:has([data-scheduling-prefix="oncology-calendar"])');
    assert.equal(await treatment.locator('tbody tr').count(), 5, 'All preserves the full upcoming course');
    await period('oncology-calendar', 'month'); assert.equal(await treatment.locator('tbody tr').count(), 3);
    await period('oncology-calendar', 'day'); assert.equal(await treatment.locator('tbody tr').count(), 1);
    await period('oncology-calendar', 'week'); assert.equal(await treatment.locator('tbody tr').count(), 2);
    await period('oncology-calendar', 'month'); await shift('oncology-calendar', 'month', '1'); assert.equal(await treatment.locator('tbody tr').count(), 2);
    await treatment.locator('[data-io-print]').click();
    assert.equal(await page.locator('dialog[open] tbody tr').count(), 5, 'The printout retains all dates regardless of the visible month');
    await context.close();
    console.log(label + ': overview, scheduling without chart access, typed date, month-ahead move/referral/audit, refusal/draft, closed day, shared surgery/oncology navigation PASS');
  }
  assert.deepEqual(errors, [], 'No browser script errors');
});
