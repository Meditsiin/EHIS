// Shared calendar controls and outpatient follow-up scheduling against a disposable database.
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tallinnTimeToISO } from '../ehr/model.js';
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
    await page.locator('.user-menu').waitFor();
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
    if (width === 1440) {
      assert.equal(await timetable.evaluate(element => element.scrollWidth <= element.clientWidth), true, 'The desktop week fits its available width');
      assert.equal(await timetable.evaluate(element => getComputedStyle(element).maxHeight), 'none', 'The timetable has no internal height cap');
      assert.equal(await timetable.evaluate(element => element.scrollHeight === element.clientHeight), true, 'The desktop timetable uses natural page height');
    } else {
      assert.equal(await page.locator('[data-op-week-day]').count(), 7, 'The mobile week has a seven-day strip');
      assert.equal(await timetable.locator('thead th[data-scheduling-column]').count(), 1, 'The mobile timetable shows one readable day column');
      await page.locator('[data-op-week-day="2026-12-03"]').click();
      assert.equal(await navigation('outpatient').getAttribute('data-scheduling-range'), 'week', 'Choosing a mobile day keeps the weekly view');
      assert.equal(await timetable.locator('thead th[data-scheduling-column="2026-12-03"]').count(), 1);
      await page.locator('[data-op-week-day="2026-12-04"]').click();
    }
    assert.ok(await timetable.locator('.scheduling-hour').count() > 0, 'The week uses the shared timetable and hourly time axis');
    const hours = await timetable.locator('.scheduling-hour').evaluateAll(nodes => nodes.map(node => Number(node.textContent.slice(0, 2))));
    assert.ok(hours.every((hour, index) => !index || hour === hours[index - 1] + 1), 'Empty hours remain on the time axis');
    if (width === 390) assert.ok(await timetable.evaluate(element => {
      const selected = element.querySelector('th[data-scheduling-column="2026-12-04"]'), frame = element.getBoundingClientRect(), day = selected?.getBoundingClientRect();
      return day && day.left >= frame.left && day.right <= frame.right;
    }), 'The current day is visible when the mobile week opens');
    const occupied = page.locator('[data-op-event="APT-NORA"]');
    assert.equal(initial.outpatient.appointments.find(item => item.id === 'APT-NORA').anonymous, true);
    assert.doesNotMatch(await occupied.innerText(), new RegExp(nora));
    assert.equal(await occupied.locator('[data-op-move]').count(), 1, 'An occupied slot can be moved without chart details');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'The weekly grid scrolls inside the page');
    await page.screenshot({ path: path.join(screenshots, label + '.png'), fullPage: false, animations: 'disabled' });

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

    await workarea('patients');
    await page.locator('#patient-scope').selectOption('all');
    await page.locator(`[data-patient="${patientId}"]`).first().click();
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
      data.infectionOncology.rows.push({ id: 'UI-CALENDAR-COURSE', type: 'course', patientId: 'DEMO-2051', status: 'Planned', version: 1, ...draftCourse({ protocolId: 'FOLFOX', start: '2026-12-07', cycles: 4 }, seedConfig.protocols) });
      await route.fulfill({ response, json: data });
    });
    await page.reload(); await page.locator('.user-menu').waitFor(); await workarea('oncology');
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
