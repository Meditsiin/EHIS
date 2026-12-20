// Regression checks for shared EHR controls and the medicine-selection/inline-edit bugs.
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clickChartControl, findPatient, revealChartControl, selectStaff, openAdminView } from './browser-ehr-controls.mjs';

const repository = fileURLToPath(new URL('../', import.meta.url));
await withEhrBrowser(async ({ browser, url }) => {
  const errors = [];
  const close = async page => {
    const button = page.locator('#detail-dialog .dialog-header .close-button').first();
    await button.click();
    // A changed entry warns once; closing again discards it.
    if (await page.locator('#detail-dialog[open]').count()) await button.click();
  };
  const workspace = async page => (await page.request.get(url + '/api/ehr/workspace')).json();
  async function signIn(user, language) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url + '/');
    await page.locator(`.signin-accounts [data-user="${user}"]`).click();
    await page.locator('#signin-submit').click();
    await page.locator('.user-menu').waitFor();
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('[data-patient="DEMO-2051"]').first().click();
    await page.locator('.care-nav [data-care="medications"]').click();
    return { context, page };
  }
  async function addActions(page, language) {
    const entry = '[data-action="new-document"]';
    const actions = [
      ['chart', [entry, '[data-orders="new"]']],
      ['documentation', [entry]],
      ['lab', ['[data-order="new"]']],
      ['imaging', ['[data-img-new]']],
      ['medications', ['[data-action="new-prescription"]', '[data-action="new-home-med"]']],
    ];
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const [tab, selectors] of actions) {
        await page.locator(`.care-nav [data-care="${tab}"]`).click();
        await page.mouse.move(0, 0);
        for (const selector of selectors) {
          const button = page.locator(selector).first();
          await button.waitFor();
          const outlined = await button.evaluate(node => {
            const style = getComputedStyle(node);
            return node.matches('button.record-action[type="button"]') && node.firstElementChild?.matches('svg.icon')
              && style.backgroundColor === 'rgb(255, 255, 255)' && style.borderTopStyle === 'solid'
              && node.scrollWidth <= node.clientWidth + 1;
          });
          assert.ok(outlined, `${language} ${width}px ${tab} ${selector} uses the outlined add button and fits its label`);
          if (selector === entry) assert.equal(await button.innerText(), language === 'et' ? 'Uus kanne' : 'New entry');
        }
        if (tab === 'documentation') {
          await page.locator(entry).first().click();
          await page.locator('#note-form').waitFor();
          assert.ok(await page.locator('[data-note-save-final].primary-button[type="submit"]').isVisible(), 'Signing remains the primary action');
          await close(page);
        }
      }
    }
    process.stdout.write(`EHR add buttons: ${language} mobile, tablet and desktop PASS\n`);
  }
  async function medicineSelection(page, opener) {
    await page.locator(opener).click();
    await page.locator('#rx-search').fill('furosemide');
    await page.locator('[data-rx-pick="furosemide"]').click();
    assert.equal(await page.locator('#rx-drug').inputValue(), 'furosemide');
    await page.locator('#rx-search').focus();
    assert.equal(await page.locator('#rx-drug').inputValue(), 'furosemide', 'Focus alone preserves a selection');
    await page.locator('#rx-search').fill('omeprazole');
    assert.equal(await page.locator('#rx-drug').inputValue(), '', 'Editing search invalidates the selected medicine');
    assert.equal(await page.locator('#rx-dose').count(), 0, 'Previous medicine fields are cleared');
    assert.ok(await page.locator('button[form="rx-form"]').evaluateAll(buttons => buttons.length > 0 && buttons.every(button => button.disabled)));
    await page.locator('#rx-search').fill('');
    assert.ok(await page.locator('button[form="rx-form"]').evaluateAll(buttons => buttons.length > 0 && buttons.every(button => button.disabled)));
    if (await page.locator('#rx-ordered-by').count()) await selectStaff(page, 'rx-ordered-by', 'demo-andres');
    await page.locator('#rx-form').evaluate(form => form.requestSubmit());
    assert.equal(await page.locator('#rx-error').isVisible(), true, 'Submission without a selection is refused');
    await page.locator('#rx-search').fill('omeprazole');
    await page.locator('#rx-search').press('Enter');
    assert.equal(await page.locator('#rx-drug').inputValue(), 'omeprazole');
    await close(page);
  }
  async function chartHistoryLayout(page) {
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('[data-patient="DEMO-2048"]').first().click();
    await page.locator('.care-nav [data-care="chart"]').click();
    const visits=page.locator('#chart-visits'), opener=page.locator('[popovertarget="chart-visits"]');
    await revealChartControl(page.locator('[data-bed-plan]'));
    // Every row of a chart menu shares one look: label and icon on one line, the same text edge and no link style.
    const rows=await page.locator('#chart-discharge>button').evaluateAll(buttons=>buttons.map(button=>{const range=document.createRange();range.selectNodeContents(button.querySelector('span')||button.lastChild);const text=range.getClientRects()[0],icon=button.querySelector('svg')?.getBoundingClientRect();return {left:Math.round(text.left),inline:!icon||icon.top<text.bottom&&icon.bottom>text.top,size:getComputedStyle(button).fontSize+getComputedStyle(button).color+getComputedStyle(button).textDecorationLine};}));
    assert.equal(new Set(rows.map(row=>row.left+row.size)).size,1,'Menu rows align and look the same: '+JSON.stringify(rows));
    assert.ok(rows.every(row=>row.inline),'Icons stay on the line of their label');
    assert.ok(await page.locator('.chart-medication strong').count()>0,'Medicine names and doses stay visible');
    await page.locator('[data-bed-plan]').click();
    const dialog = page.locator('#detail-dialog');
    assert.equal(await dialog.locator('.dialog-header [data-action="close-dialog"]').count(), 1);
    assert.equal(await dialog.locator('.dialog-footer [data-action="close-dialog"]').count(), 1);
    assert.equal(await dialog.locator('#bed-plan-form .dialog-error[role="alert"]').count(), 1);
    await page.locator('#bed-plan-discharge').fill('07/12/2026 14:00');
    await page.locator('button[form="bed-plan-form"]').click();
    await page.locator('#bed-plan-form').waitFor({state:'hidden'});
    await opener.click();
    const height=await page.evaluate(()=>document.documentElement.scrollHeight);
    // Synthetic DOM rows test layout capacity only; they never create or change clinical records.
    await visits.evaluate(element=>{
      const source=element.querySelector('[data-encounter="previous"]');
      for(let index=0;index<200;index++){
        const row=source.cloneNode(true);row.dataset.layoutFixture=String(index);row.setAttribute('aria-pressed','false');
        row.querySelector('strong').textContent='Synthetic layout-only visit '+index;element.append(row);
      }
      dispatchEvent(new Event('resize')); // Menus are placed when they open; place this one again at its new size.
    });
    assert.equal(await page.evaluate(()=>document.documentElement.scrollHeight),height,'Two hundred visits scroll inside the menu');
    assert.ok(await visits.evaluate(element=>element.getBoundingClientRect().bottom<=innerHeight),'The menu stays on the screen');
    const late=visits.locator('[data-layout-fixture="199"]');await late.scrollIntoViewIfNeeded();
    const bounds=await visits.boundingBox(), last=await late.boundingBox();
    assert.ok(last.y>=bounds.y-1&&last.y+last.height<=bounds.y+bounds.height+1,'The last visit remains reachable by scrolling');
    await page.locator('[data-encounter="previous"]').first().click();
    assert.equal(await page.locator('[data-encounter="previous"]').getAttribute('aria-pressed'),'true');
    assert.match(await page.locator('.chart-selected-visit').innerText(),/September|september/i,'The menu button names the selected historical case');
    await opener.click();
    await page.locator('[data-action="encounter-filters"]').click();
    assert.equal(await page.locator('#encounter-type').isVisible(),true,'Filters remain open after the chart rerenders');
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'The chart fits the mobile viewport');
    await page.screenshot({path:path.join(repository,'artifacts/ehr-chart-summary-mobile.png')});
    await page.setViewportSize({width:1440,height:1000});
    process.stdout.write(`EHR chart hierarchy: 200 visits in the menu, aligned menu rows, selected case, filters and mobile width PASS\n`);
  }
  // The native select holds one page. Check every choice available through the popup.
  async function patientChoices(page, id) {
    await page.locator('#' + id + '-search').click();
    return page.locator('#' + id + '-choices').evaluate(async list => {
      const popup = list.closest('.search-popup');
      let count;
      do {
        count = list.childElementCount;
        popup.scrollTop = popup.scrollHeight;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      } while (list.childElementCount > count);
      return [...list.children].map(option => option.dataset.choiceValue).filter(Boolean).sort();
    });
  }
  async function patientControls(page) {
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('#patient-search').fill('1959-06-22');
    assert.equal(await page.locator('.panel:has(#patient-search) table [data-patient="DEMO-2051"]').count(), 1, 'Patient list shares birth-date lookup');
    await page.locator('#patient-search').fill('');
    await page.locator('.workarea-nav [data-care="schedule"]').click();
    await page.locator('#op-by').selectOption('patient');
    await page.locator('#op-id').selectOption('DEMO-2062');
    await page.locator('[data-op-open="book"]').click();
    assert.equal(await page.locator('#op-patient').inputValue(), '', 'Booking outside a visible chart requires an explicit patient selection');
    const search = page.locator('#op-patient-search'), select = page.locator('#op-patient');
    await search.fill('1968-04-17');
    assert.equal(await select.inputValue(), '', 'Editing lookup invalidates the previously selected patient');
    assert.equal(await page.locator('#op-book-form').evaluate(form => form.checkValidity()), false);
    await search.press('Enter');
    assert.equal(await select.inputValue(), 'DEMO-2048', 'Enter selects the sole match without submitting');
    const label = await select.locator('option:checked').textContent();
    assert.equal(await search.inputValue(), label);
    assert.ok(label.includes('1968') && label.includes('99000002048') && label.includes('DEMO-2048'), 'Selection identifies birth date, personal code and record');
    await search.fill('NO-MATCH-XYZ');
    assert.equal(await select.locator('option:not(:disabled)').count(), 0);
    await search.press('Escape');
    assert.equal(await select.inputValue(), 'DEMO-2048');
    assert.equal(await page.locator('#detail-dialog[open]').count(), 1, 'Escape restores committed selection without closing the dialog');
    await search.fill('1959-06-22');
    await search.press('ArrowDown');
    await page.locator('[role=option]:focus').press('Enter');
    assert.equal(await select.inputValue(), 'DEMO-2051');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await close(page);

    const data = await workspace(page), appointment = data.outpatient.appointments.find(item => item.status === 'Booked' && item.patientId);
    await page.locator('#op-id').selectOption(appointment.patientId);
    await page.locator(`[data-op-cancel="${appointment.id}"]`).click();
    const patient = data.records.find(record => record.patient.id === appointment.patientId).patient;
    const cancellationIdentity = await page.locator('#op-cancel-form .dialog-patient').textContent();
    assert.ok(cancellationIdentity.includes(patient.name) && cancellationIdentity.includes(patient.personalCode), 'Appointment cancellation identifies its patient');
    await close(page);

    await page.locator('.workarea-nav [data-care="theatre"]').click();
    await page.locator('[data-or-request]').click();
    const eligible = data.records.filter(record => record.encounters.some(encounter => ['Active', 'Scheduled'].includes(encounter.status))).map(record => record.patient.id).sort();
    assert.deepEqual(await patientChoices(page, 'or-patient'), eligible, 'Surgery picker preserves encounter eligibility');
    await close(page);

    await page.locator('.workarea-nav [data-care="oncology"]').click();
    await page.locator('#io-onc-patient').selectOption('DEMO-2051');
    await page.locator('#io-onc-patient-search').fill('1968-04-17');
    assert.ok((await page.locator('.dialog-patient').textContent()).includes('Leo Anders'), 'Oncology keeps the committed patient identity while another search is pending');
    assert.equal(await page.locator('[data-io-staging="DEMO-2051"]').count(), 1);
    await page.locator('#io-onc-patient-search').press('Enter');
    await page.locator('[data-io-staging="DEMO-2048"]').click();
    assert.ok((await page.locator('#io-staging-form .dialog-patient').textContent()).includes('Maya Bennett'));
    await close(page);

    // A bed can be booked only for a patient whose chart the person may read.
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await findPatient(page, 'DEMO-2062');
    if (await page.locator('#access-form').count()) {
      await page.locator('[name="access-reason"][value="treatment"]').check();
      await page.locator('button[form="access-form"]').click();
      await page.locator('.care-nav').waitFor();
    }
    await page.locator('.workarea-nav [data-care="ward"]').click();
    await page.locator('[data-ward="calendar"]').click();
    await page.locator('[data-bed-book="4b-11"]').first().click();
    await page.locator('#bed-patient-search').fill('1968-04-17');
    assert.equal(await page.locator('#bed-patient option:not(:disabled)').count(), 0, 'Bed lookup cannot find an ineligible inpatient');
    await page.locator('#bed-patient-search').press('Escape');
    await page.locator('#bed-patient').selectOption('DEMO-2062');
    await page.locator('#bed-reason').fill('UI consistency planned admission');
    await page.locator('button[form="bed-book-form"]').click();
    await page.locator('#bed-book-form').waitFor({ state: 'hidden' });
    const booking = (await workspace(page)).bedBookings.find(item => item.status === 'Booked' && item.patientId === 'DEMO-2062');
    await page.locator(`[data-bed-booking="${booking.id}"]`).first().click();
    await page.locator(`[data-bed-cancel="${booking.id}"]`).click();
    assert.equal((await workspace(page)).bedBookings.find(item => item.id === booking.id).status, 'Booked', 'Opening cancellation never cancels a booking');
    assert.ok((await page.locator('#bed-cancel-form .dialog-patient').textContent()).includes(data.records.find(record => record.patient.id === booking.patientId).patient.name));
    await page.locator('button[form="bed-cancel-form"]').click();
    assert.equal((await workspace(page)).bedBookings.find(item => item.id === booking.id).status, 'Booked', 'Cancellation requires a reason');
    await page.locator('#bed-cancel-reason').fill('Patient postponed admission');
    await page.locator('button[form="bed-cancel-form"]').click();
    await page.locator('#bed-cancel-form').waitFor({ state: 'hidden' });
    assert.equal((await workspace(page)).bedBookings.find(item => item.id === booking.id).cancelReason, 'Patient postponed admission');

    await page.locator('.workarea-nav [data-care="infection"]').click();
    await page.locator('[data-io-register]').first().click();
    await page.locator('#io-patient-search').fill('99000002062');
    await page.locator('#io-patient-search').press('Enter');
    assert.equal(await page.locator('#io-patient').inputValue(), 'DEMO-2062');
    await close(page);
    await page.locator('.workarea-nav [data-care="tasks"]').click();
    await page.locator('[data-pc-task-new]').first().click();
    const taskEligible = (await workspace(page)).records.filter(record => !record.restricted).map(record => record.patient.id).sort();
    assert.deepEqual(await patientChoices(page, 'pc-task-patient'), taskEligible);
    await close(page);
    const taskPatient = await page.locator('#task-filter-patient').evaluate(element => [...element.options].find(option => option.value)?.value);
    if (taskPatient) {
      const taskRecord = data.records.find(record => record.patient.id === taskPatient);
      await page.locator('#task-filter-patient-search').fill(taskRecord.patient.personalCode);
      await page.locator('#task-filter-patient-search').press('Enter');
      assert.equal(await page.locator('#task-filter-patient').inputValue(), taskPatient);
      await page.locator('#task-filter-patient').selectOption('');
    }
    await page.locator('[data-action="administration"]').click();
    await openAdminView(page, 'audit');
    await page.locator('#audit-patient-search').fill('99000002048');
    await page.locator('#audit-area').selectOption({ index: 1 });
    assert.equal(await page.locator('#audit-patient-search').inputValue(), '99000002048', 'An unrelated list refresh preserves a pending patient query');
    assert.equal(await page.locator('#audit-patient').inputValue(), '', 'Refresh does not silently restore the old selection');
    await page.locator('#audit-patient-search').press('Enter');
    assert.equal(await page.locator('#audit-patient').inputValue(), 'DEMO-2048', 'Audit lookup preserves its existing change handler');
  }
  async function medicineSpecificValues(page) {
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('[data-patient="DEMO-2048"]').first().click();
    await page.locator('.care-nav [data-care="medications"]').click();
    await page.locator('[data-action="new-prescription"]').click();
    await page.locator('#rx-search').fill('amoxicillin');
    await page.locator('[data-rx-pick="amoxicillin"]').click();
    await page.locator('#rx-override-reason').fill('Reviewed for amoxicillin');
    await page.locator('#rx-search').focus();
    await page.locator('[data-rx-pick="co-amoxiclav"]').click();
    assert.equal(await page.locator('#rx-override-reason').inputValue(), '', 'Choosing another result clears the previous allergy override');
    await close(page);
    await page.locator('[data-action="new-prescription"]').click();
    await page.locator('#rx-search').fill('paracetamol');
    await page.locator('[data-rx-pick="paracetamol"]').click();
    await page.locator('#rx-frequency').selectOption('Every 6 hours as needed');
    await page.locator('#rx-prn-interval').fill('6');
    await page.locator('#rx-prn-max').fill('3000');
    const start = await page.locator('#rx-start').inputValue();
    await page.locator('#rx-start').fill('invalid');
    await page.locator('#rx-start').press('Tab');
    assert.equal(await page.locator('#rx-prn-interval').inputValue(), '6', 'A temporary validation error preserves prescription details');
    assert.equal(await page.locator('#rx-prn-max').inputValue(), '3000');
    await page.locator('#rx-start').fill(start);
    await page.locator('#rx-start').press('Tab');
    assert.equal(await page.locator('#rx-prn-max').inputValue(), '3000');
    await page.locator('#rx-search').fill('omeprazole');
    assert.equal(await page.locator('#rx-prn-interval').inputValue(), '', 'An actual medicine change resets medicine-specific limits');
    await close(page);
  }
  async function remainingPatientPickers(page, language) {
    await page.locator('.workarea-nav [data-care="ward"]').click();
    await page.locator('[data-action="choose-unit"]').click();
    await page.locator('#unit-ward').selectOption('ed');
    // Working in another unit asks the person to confirm the cover.
    page.once('dialog', prompt => prompt.accept());
    await page.locator('[data-action="apply-unit"]').click();
    await page.locator('#unit-form').waitFor({ state: 'detached' });
    await page.locator('[data-ed-arrival="arrived"]').click();
    assert.equal(await page.locator('#ed-patient').inputValue(), 'unknown');
    assert.equal(await page.locator('#ed-age').getAttribute('required'), '');
    const data = await workspace(page);
    const available = data.records.filter(record => !record.encounters.some(encounter => encounter.status === 'Active' && ['Emergency', 'Inpatient'].includes(encounter.type))).map(record => record.patient.id);
    assert.deepEqual(await patientChoices(page, 'ed-patient'), ['unknown', ...available].sort());
    await page.locator('#ed-patient-search').fill('1968-04-17');
    assert.equal(await page.locator('#ed-patient option[value="DEMO-2048"]').count(), 0, 'ED search cannot add an already admitted patient');
    await page.locator('#ed-patient-search').fill('99000002062');
    await page.locator('#ed-patient-search').press('Enter');
    assert.equal(await page.locator('#ed-patient').inputValue(), 'DEMO-2062');
    assert.equal(await page.locator('#ed-unknown-fields').isVisible(), false);
    await page.locator('#ed-patient').selectOption('unknown');
    assert.equal(await page.locator('#ed-unknown-fields').isVisible(), true);
    assert.equal(await page.locator('#ed-age').getAttribute('required'), '');
    await close(page);

    const registered = await page.request.post(url + '/api/ehr/patients', { headers: { 'X-Demo-Role': 'clinician' }, data: { unknown: true, name: `Picker regression ${language}`, sex: 'Male', age: 50 } });
    assert.equal(registered.status(), 200, await registered.text());
    const patient = (await registered.json()).records.find(row => row.patient.name === `Picker regression ${language}`).patient;
    await page.reload();
    await page.locator('.user-menu').waitFor();
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await findPatient(page, patient.id);
    if (await page.locator('#access-form').count()) {
      await page.locator('input[name="access-reason"][value="treatment"]').check();
      await page.locator('button[form="access-form"]').click();
    }
    await page.locator('.care-nav [data-care="chart"]').click();
    await clickChartControl(page.locator('[data-adt="duplicate"]'));
    const current = await workspace(page);
    const duplicateChoices = current.records.filter(record => record.patient.id !== patient.id && !record.patient.mergedInto).map(record => record.patient.id).sort();
    assert.deepEqual(await patientChoices(page, 'adt-duplicate-of'), duplicateChoices);
    await page.locator('#adt-duplicate-of-search').fill('99000002048');
    await page.locator('#adt-duplicate-of-search').press('Enter');
    assert.equal(await page.locator('#adt-duplicate-of').inputValue(), 'DEMO-2048');
    await close(page);

    const body = `Patient picker note ${language}`;
    const saved = await page.request.post(url + '/api/ehr/notes', { headers: { 'X-Demo-Role': 'clinician' }, data: { patientId: 'DEMO-2051', encounterId: 'current', kind: 'clinical', body } });
    assert.equal(saved.status(), 200, await saved.text());
    const note = (await workspace(page)).records.find(record => record.patient.id === 'DEMO-2051').notes.find(note => note.body === body);
    await page.reload();
    await page.locator('.user-menu').waitFor();
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('[data-patient="DEMO-2051"]').click();
    await page.locator('.care-nav [data-care="documentation"]').click();
    await page.locator(`[data-note="${note.id}"]`).click();
    await page.locator(`[data-note-move="${note.id}"]`).click();
    const moveChoices = (await workspace(page)).records.filter(record => record.patient.id !== 'DEMO-2051' && !record.restricted).map(record => record.patient.id).sort();
    assert.deepEqual(await patientChoices(page, 'move-patient'), moveChoices);
    await page.locator('#move-patient-search').fill('99000002048');
    await page.locator('#move-patient-search').press('Enter');
    assert.equal(await page.locator('#move-patient').inputValue(), 'DEMO-2048');
    assert.deepEqual(await page.locator('#move-encounter').evaluate(element => [...element.options].map(option => option.value)), current.records.find(record => record.patient.id === 'DEMO-2048').encounters.map(encounter => encounter.id));
    await close(page);
  }
  async function pickerRefreshState(page) {
    const states = await page.evaluate(async () => {
      const { patientPicker } = await import('/patient-search.js');
      const { upgradeSearchSelects } = await import('/search-select.js');
      const records = ['A', 'B'].map(id => ({ patient: { id, name: `Patient ${id}` }, encounters: [] }));
      const host = document.createElement('div');
      document.querySelector('#app').prepend(host);
      const render = list => { host.innerHTML = `<form>${patientPicker('refresh-patient', 'Patient', list, 'A')}</form>`; upgradeSearchSelects(host); };
      const input = () => host.querySelector('input');
      const edit = text => { input().value = text; input().dispatchEvent(new Event('input', { bubbles: true })); };
      const state = () => ({ value: host.querySelector('select').value, valid: host.querySelector('form').checkValidity() });
      try {
        render(records);
        edit('Patient'); edit(''); render(records);
        const cleared = state();
        input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        const escaped = state();
        render([records[1]]);
        const removed = state();
        render([records[1]]);
        const refreshedAgain = state();
        edit('B'); input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        render([records[1]]);
        return { cleared, escaped, removed, refreshedAgain, selected: state() };
      } finally { host.remove(); }
    });
    for (const key of ['cleared', 'removed', 'refreshedAgain']) assert.deepEqual(states[key], { value: '', valid: false }, key);
    assert.deepEqual(states.escaped, { value: 'A', valid: true });
    assert.deepEqual(states.selected, { value: 'B', valid: true });
  }
  for (const language of ['en', 'et']) {
    const { context, page } = await signIn('demo-andres', language);
    await addActions(page, language);
    await medicineSelection(page, '[data-action="new-prescription"]');
    await medicineSelection(page, '[data-action="new-home-med"]');
    const record = (await workspace(page)).records.find(item => item.patient.id === 'DEMO-2051');
    const medicine = record.medications.find(item => item.drugId === 'amlodipine' && item.status === 'Active');
    await page.locator(`[data-med="${medicine.id}"]`).click();
    await page.locator('[data-edit-med-field="dose"]').click();
    assert.equal(await page.locator('[data-edit-med-field="frequency"]').isDisabled(), true);
    assert.equal(await page.locator('[data-edit-med-save]').count(), 1);
    assert.equal(await page.locator('#inline-error').count(), 1);
    assert.equal(await page.locator('[data-change-med]').isVisible(), false, 'Full form cannot replace unfinished inline edits');
    await page.locator('[data-edit-med-cancel]').click();
    assert.equal(await page.locator('[data-change-med]').isVisible(), true);
    await page.locator('[data-edit-med-field="frequency"]').click();
    await page.locator('#edit-times').fill('invalid');
    await page.locator('[data-edit-med-save]').click();
    assert.equal(await page.locator('[data-field-cell="frequency"] #inline-error').isVisible(), true);
    await page.locator('[data-edit-med-cancel]').click();
    await page.locator('[data-edit-med-field="indication"]').click();
    const indication = `UI consistency ${language}`;
    await page.locator('#edit-indication').fill(indication);
    await page.locator('[data-edit-med-save]').click();
    await page.locator('#edit-indication').waitFor({ state: 'hidden' });
    const changed = (await workspace(page)).records.find(item => item.patient.id === 'DEMO-2051').medications.find(item => item.replaces === medicine.id);
    assert.equal(changed.indication, indication, 'Inline Save persists the edited field');
    await close(page);
    await page.locator('.care-nav [data-care="chart"]').click();
    assert.equal(await page.locator('[data-action="new-referral"]').count(), 0);
    await page.locator('[data-orders="new"]').click();
    await page.locator('#catalogue-search').fill('consult');
    const consultation = page.locator('[data-catalogue-item^="consultation:"]').first();
    await consultation.click();
    await page.locator('#referral-form').waitFor();
    await close(page);
    await patientControls(page);
    if (language === 'en') await medicineSpecificValues(page);
    await remainingPatientPickers(page, language);
    await pickerRefreshState(page);
    if (language === 'en') await chartHistoryLayout(page);
    await context.close();
    process.stdout.write(`EHR UI consistency: ${language} medicine selection, inline editing, unified referral, patient lookup/identity, bed cancellation PASS\n`);
  }
  const nurse = await signIn('demo-jaana', 'et');
  await medicineSelection(nurse.page, '[data-mc="verbal-order"]');
  await nurse.context.close();
  assert.deepEqual(errors, [], 'No page errors');
  process.stdout.write('EHR UI consistency: home/hospital/verbal medicine forms and keyboard selection PASS\n');
});
