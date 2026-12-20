// Isolated browser regression for patient context, role work summaries and reviewed diagnosis reuse.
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
import { clickChartControl } from './browser-ehr-controls.mjs';
import { getWardBeds } from '../ehr/wards.js';
import { allergyEntries } from '../ehr/patient-case.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-clinical-context-'));
const screenshots = path.join(root, '.local-preview', 'clinical-workflow', 'context');
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: root,
  env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let output = '', browser, activePage, headerStudyId;
const errors = [], maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';
const measuredAt = '2026-12-04T08:20:00.000Z';
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 120000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', code => { clearTimeout(timer); reject(new Error('Server exited: ' + code + '\n' + output)); });
  });
  await mkdir(screenshots, { recursive: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, ignoreDefaultArgs: ['--hide-scrollbars'], timeout: 30000 });
  async function person(userId, language = 'en', width = 1440) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: width < 600 ? 844 : 1000 } });
    await context.addInitScript(language => localStorage.setItem('ehis.language', language), language);
    const page = await context.newPage();
    page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(30000);
    page.on('pageerror', error => { const message = `${userId}/${language}/${width}: ${error.stack || error.message}`; errors.push(message); console.error(message); });
    const response = await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword }, timeout: 30000 });
    assert.equal(response.status(), 200, await response.text());
    return page;
  }
  async function call(page, route, body, method = body === undefined ? 'GET' : 'POST', role = 'clinician') {
    const response = await page.request.fetch(url + '/api/ehr' + route, { method, headers: { 'X-Demo-Role': role }, ...(body === undefined ? {} : { data: body }), timeout: 30000 });
    assert.equal(response.status(), 200, `${route}: ${await response.text()}`);
    return response.json();
  }
  const workspace = page => call(page, '/workspace');
  const recordOf = (data, id = maya) => data.records.find(record => record.patient.id === id);
  async function ready(page) { activePage = page; await page.goto(url + '/', { waitUntil: 'domcontentloaded' }); await page.locator('.user-menu').waitFor(); await page.locator('#workspace').waitFor(); }
  async function close(page) { if (await page.locator('#detail-dialog[open]').count()) { await page.locator('#detail-dialog .close-button').click(); await page.locator('#detail-dialog').waitFor({ state: 'hidden' }); } }
  async function workarea(page, id) {
    await close(page);
    const target = page.locator(`.workarea-nav [data-care="${id}"]`);
    if (!await target.isVisible() && await page.locator('[data-action="open-sidebar"]').isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await target.click();
  }
  async function chart(page, id = maya) {
    await workarea(page, 'patients');
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator(`.panel:has(.patient-list-toolbar) [data-patient="${id}"]`).first().click();
    if (await page.locator('#access-form').count()) {
      await page.locator('[name="access-reason"][value="treatment"]').check();
      await page.locator('button[form="access-form"]').click();
      await page.locator('#access-form').waitFor({ state: 'hidden' });
    }
    await page.locator(`[data-patient-context="${id}"]`).waitFor();
    assert.ok(await page.evaluate(() => window.scrollY <= 1), 'Opening a patient starts the chart at the top');
  }
  async function chooseEncounter(page, encounterId, tab) {
    await page.locator('.care-nav [data-care="chart"]').click();
    const encounter = page.locator(`#chart-visits [data-encounter="${encounterId}"]`).first();
    await clickChartControl(encounter);
    assert.equal(await encounter.getAttribute('aria-pressed'), 'true', 'The main chart encounter panel owns the selection');
    await page.locator(`.care-nav [data-care="${tab}"]`).click();
    assert.equal(await page.locator('#chart-encounter').count(), 0, 'Patient tabs do not repeat the encounter selection dropdown');
  }
  async function revealWork(page, key) {
    const button = page.locator(`.clinical-worklist [data-clinical-work="${key}"]`).last();
    await button.waitFor({ state: 'attached' });
    for (const detail of await button.locator('xpath=ancestor::details[not(@open)]').all()) await detail.locator(':scope > summary').click();
    await button.click();
  }
  async function fits(page, name) {
    const bounds = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: innerWidth }));
    assert.ok(bounds.page <= bounds.viewport + 1, `${name}: page overflow ${bounds.page}/${bounds.viewport}`);
  }
  async function openContext(page) {
    const popover = page.locator('#pc-pop-context');
    if (!await popover.evaluate(element => element.matches(':popover-open'))) await page.locator('[popovertarget="pc-pop-context"]').click();
    await page.locator('#pc-pop-context:popover-open').waitFor();
    const bounds = await popover.boundingBox(), viewport = page.viewportSize();
    assert.ok(bounds.x >= -1 && bounds.x + bounds.width <= viewport.width + 1, 'Patient details fit the viewport');
    assert.ok(bounds.y >= -1 && bounds.y + bounds.height <= viewport.height + 1, 'Patient details remain reachable vertically');
    return page.locator(`[data-patient-context-details="${maya}"]`);
  }
  async function closeContext(page) {
    if (await page.locator('#pc-pop-context').evaluate(element => element.matches(':popover-open'))) await page.keyboard.press('Escape');
    assert.equal(await page.locator('#pc-pop-context').isVisible(), false);
  }
  async function headerMetadata(page) {
    const header = page.locator(`[data-patient-context="${maya}"]`), primary = header.locator('.header-patient-line, .header-patient-spill');
    const study = primary.locator(`[data-spc-record="${headerStudyId}"]`), screening = primary.locator('[data-spc-hub="screening"]');
    assert.equal(await study.count(), 1, 'The clinical study badge stays available once in the primary row or its overflow');
    assert.equal(await screening.count(), 1, 'Screening stays available once in the primary row or its overflow');
    assert.equal(await header.locator('.pc-alert-forms, #pc-pop-forms').count(), 0, 'Signed consents and refusals do not add a header control');
    await study.click(); await page.locator('#detail-dialog[open]').waitFor();
    assert.match(await page.locator('#detail-dialog').innerText(), /HEART-EE/);
    await close(page);
    const previousView = await page.locator('.care-nav [aria-current="page"]').getAttribute('data-care');
    await screening.click();
    await page.locator('.care-nav [data-care="specialties"][aria-current="page"]').waitFor();
    assert.match(await page.locator('#workspace h1').innerText(), /Screening|Sõeluuring/i);
    assert.equal(await page.locator('#detail-dialog[open]').count(), 0, 'Screening opens as a patient page');
    await page.locator('.care-nav [data-care="chart"]').click();
    await clickChartControl(page.locator('[data-orders="forms"]').first());
    const forms = page.locator('#detail-dialog');
    await forms.locator('[data-form-view]').filter({ hasText: /Refusal of treatment|Ravist keeld/i }).click();
    assert.match(await forms.innerText(), /Refusal of treatment|Ravist keeld/i);
    assert.match(await forms.innerText(), /Maya Bennett/);
    await forms.locator('.dialog-back').press('Enter');
    assert.ok(await forms.locator('[data-form-view]').first().isVisible());
    assert.equal(await forms.locator('.dialog-back').count(), 0);
    await forms.locator('[data-form-new]').first().click();
    await forms.locator('.dialog-back').click();
    assert.ok(await forms.locator('[data-form-new]').first().isVisible());
    await close(page);
    await clickChartControl(page.locator('[data-pc-scores]').first());
    await page.locator('#pc-score-search').fill('NEWS2');
    await page.locator('[data-pc-score="news2"]').first().click();
    await page.locator('#detail-dialog .dialog-back').click();
    assert.equal(await page.locator('#pc-score-search').inputValue(), 'NEWS2');
    await close(page);
    await page.locator(`.care-nav [data-care="${previousView}"]`).click();
  }
  async function headerActions(page, language) {
    const trigger = page.locator('.header-actions [data-pc-window]');
    const message = page.locator('.header-actions [data-tw-message-new]');
    assert.ok(await message.locator('svg').isVisible());
    assert.equal(await message.textContent(), '', 'The envelope is icon-only');
    const label = await message.getAttribute('aria-label');
    assert.match(label, language === 'et' ? /^(Saada sõnum raviarstile|Uus sõnum kolleegile)$/ : /^(Send a message to the responsible doctor|New message to a colleague)$/);
    assert.equal(await message.getAttribute('title'), label);
    assert.ok(await message.evaluate(button => button.nextElementSibling?.matches('[data-pc-window]')));
    await message.press('Enter');
    await page.locator('#tw-message-form').waitFor();
    await close(page);
    assert.equal(await trigger.count(), 1, 'The new-window action is beside the account controls');
    assert.equal(await trigger.evaluate(element => element.nextElementSibling?.classList.contains('user-menu')), true, 'The new-window action immediately precedes the profile button');
    const [popup] = await Promise.all([page.context().waitForEvent('page'), trigger.click()]);
    try {
      await popup.locator(`[data-patient-context="${maya}"]`).waitFor();
      assert.equal(await popup.locator('.patient-name').innerText(), await page.locator('.patient-name').innerText(), 'The new window opens the same patient');
    } finally { await popup.close(); }
  }
  async function renalColours(page, language, width) {
    const renal = page.locator('.header-patient-renal');
    const palette = {
      green: ['rgb(32, 107, 63)', 'rgb(232, 244, 236)', 'rgb(167, 207, 180)'],
      yellow: ['rgb(128, 98, 0)', 'rgb(255, 247, 207)', 'rgb(225, 198, 108)'],
      orange: ['rgb(166, 71, 20)', 'rgb(255, 234, 217)', 'rgb(227, 172, 131)'],
      red: ['rgb(165, 44, 44)', 'rgb(253, 229, 226)', 'rgb(223, 159, 154)'],
    };
    const text = await renal.innerText();
    const colours = await renal.evaluate((element, tones) => {
      const originalClass = element.className;
      try {
        return tones.map(tone => {
          element.classList.remove(...[...element.classList].filter(value => value.startsWith('renal-')));
          element.classList.add('renal-' + tone);
          const style = getComputedStyle(element);
          return { tone, color: style.color, background: style.backgroundColor, border: style.borderTopColor, borderWidth: style.borderTopWidth, height: element.getBoundingClientRect().height, icon: getComputedStyle(element.querySelector('.header-renal-icon')).color, value: getComputedStyle(element.querySelector('.header-renal-value')).color };
        });
      } finally { element.className = originalClass; }
    }, Object.keys(palette));
    for (const colour of colours) {
      assert.deepEqual([colour.color, colour.background, colour.border], palette[colour.tone], `${colour.tone} renal styling is actually painted`);
      assert.equal(colour.icon, colour.color, 'The kidney icon uses the renal colour');
      assert.equal(colour.value, colour.color, 'The renal number uses the renal colour');
      assert.ok(parseFloat(colour.borderWidth) > 0 && colour.height >= 24, 'The indicator has a visible border and background area');
    }
    assert.equal(await renal.innerText(), text, 'Colour styling does not change the clinical value');
    await renal.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(screenshots, `${language}-${width}-renal-indicator.png`), fullPage: false, animations: 'disabled' });
    await page.locator('.header-patient-context').evaluate(element => element.scrollTo({ left: 0, behavior: 'instant' }));
  }
  async function sameDialogScroll(page, expected, message) {
    const position = await page.locator('#detail-dialog').evaluate(dialog => ({ top: dialog.scrollTop, max: dialog.scrollHeight - dialog.clientHeight }));
    assert.ok(Math.abs(position.top - Math.min(expected, position.max)) <= 1, `${message}: ${position.top}/${expected} (max ${position.max})`);
  }
  async function clickAtDialogScroll(page, target) {
    const dialog = page.locator('#detail-dialog');
    // Measure at dispatch: Playwright may first move the target clear of the sticky footer.
    await dialog.evaluate(element => element.addEventListener('click', () => { element.dataset.beforeActionScroll = String(element.scrollTop); }, { capture: true, once: true }));
    await target.click();
    return Number(await dialog.getAttribute('data-before-action-scroll'));
  }
  async function patientDetailsScroll(page) {
    const viewport = page.viewportSize(), original = recordOf(await workspace(page)).patient.weightKg;
    await page.setViewportSize({ width: viewport.width, height: 600 });
    await page.locator('.patient-name[data-action="patient-details"]').click();
    const dialog = page.locator('#detail-dialog'), pencil = dialog.locator('[data-edit-detail="weightKg"]');
    await pencil.scrollIntoViewIfNeeded();
    await dialog.evaluate(element => { element.scrollTop = Math.max(100, element.scrollTop); });
    const beforeEdit = await dialog.evaluate(element => element.scrollTop);
    assert.ok(beforeEdit > 0, 'The pencil regression exercises a scrolled patient-info card');
    const capturedEdit = await clickAtDialogScroll(page, pencil);
    assert.equal(await dialog.locator('.dialog-back').count(), 0, 'Inline editing stays in the same card');
    await sameDialogScroll(page, capturedEdit, 'Opening an inline editor keeps the parent card position');
    assert.equal(await dialog.locator('#detail-weight').evaluate(element => element === document.activeElement), true, 'The editor still receives keyboard focus');
    const cancel = dialog.locator('[data-detail-cancel="weightKg"]');
    await cancel.scrollIntoViewIfNeeded();
    const beforeCancel = await clickAtDialogScroll(page, cancel);
    await sameDialogScroll(page, beforeCancel, 'Cancel keeps the parent card position');
    await pencil.scrollIntoViewIfNeeded(); await pencil.click();
    await dialog.locator('#detail-weight').fill(String((original || 70) + 0.5));
    const save = dialog.locator('#detail-form button[type="submit"]');
    await save.scrollIntoViewIfNeeded();
    const beforeSave = await clickAtDialogScroll(page, save);
    await dialog.locator('#detail-form').waitFor({ state: 'hidden' });
    await sameDialogScroll(page, beforeSave, 'Save keeps the parent card position');
    const allergyPencil = dialog.locator('[data-edit-detail="allergies"]');
    await allergyPencil.scrollIntoViewIfNeeded();
    const beforeAllergies = await clickAtDialogScroll(page, allergyPencil);
    await dialog.locator('.allergy-editor #allergy-form').waitFor();
    await dialog.locator('[data-allergies-cancel]').click(); await dialog.locator('.patient-details').waitFor();
    await sameDialogScroll(page, beforeAllergies, 'Returning from the allergy editor restores the parent card position');
    await close(page);
    await call(page, `/patients/${maya}/details/weightKg`, { value: original }, 'PUT');
    await page.setViewportSize(viewport);
    await ready(page); await chart(page);
  }
  async function allergyHeader(page, language, width) {
    const original = allergyEntries(recordOf(await workspace(page)).patient, { includeRefuted: true });
    const allergies = ['Penicillin · hives', 'Diclofenac (ATC M01AB05)', 'Ibuprofen', 'Paracetamol'];
    const entries = allergyEntries({ allergies }).map((entry, index) => ({ ...entry, reaction: index === 0 ? 'Anaphylaxis' : 'Rash', severity: index === 0 ? 'Unknown' : 'Severe', certainty: 'Confirmed' }));
    const severeLabel = language === 'et' ? 'Raske' : 'Severe', shown = width <= 780 ? 1 : 2;
    // Substances by name, the rest as a count; wide headers add the severity.
    const checkBadge = (text, count) => {
      assert.match(text, language === 'et' ? /^⚠ Allergia(d)?: / : /^⚠ Allerg(y|ies): /);
      assert.equal(text.match(/ \+(\d+)/)?.[1], count > shown ? String(count - shown) : undefined);
      assert.equal(text.includes(severeLabel), width > 780);
    };
    for (const count of [1, 2, 3, 4]) {
      await call(page, `/patients/${maya}/details/allergies`, { value: { entries: entries.slice(0, count) } }, 'PUT');
      await ready(page); await chart(page);
      const badge = page.locator('.header-patient .pc-alert-allergy');
      const text = await badge.innerText();
      checkBadge(text, count);
      assert.match(text, language === 'et' ? /Penitsilliin/ : /Penicillin/, 'The header names the substance');
      assert.equal(await badge.evaluate(element => element.classList.contains('pc-alert-severe')), true, 'Severe reactions strengthen the same allergy badge');
      const bounds = await badge.evaluate(element => {
        const box = element.getBoundingClientRect(), row = element.closest('.header-patient-context'), clip = row.getBoundingClientRect();
        return { left: box.left, right: box.right, min: Math.max(0, clip.left), max: Math.min(innerWidth, clip.right), scroll: row.scrollLeft };
      });
      assert.equal(bounds.scroll, 0, 'Severe reaction warnings need no horizontal scrolling');
      assert.ok(bounds.left >= bounds.min - 1 && bounds.right <= bounds.max + 1, `Severe warning is fully visible at ${width}px: ${JSON.stringify(bounds)}`);
      assert.doesNotMatch(text, /hives|nõgestõbi|ATC/i, 'The header keeps full details behind the badge');
      assert.ok((await badge.getAttribute('aria-label')).includes(`${severeLabel} (${count})`), 'The accessible label states the severe reaction count');
      assert.equal(await page.locator('.chart-summary [data-action="manage-allergies"]').count(), 0, 'The summary does not duplicate the header alert');
      for (const entry of entries.slice(0, count)) {
        assert.ok((await badge.getAttribute('aria-label')).includes(entry.allergen), 'Full substance remains accessible');
        assert.ok((await badge.getAttribute('title')).includes(entry.allergen), 'Hover summary retains every substance');
        if (entry.reactionDetails) assert.ok((await badge.getAttribute('title')).includes(entry.reactionDetails), 'Hover summary retains the reaction description');
      }
      await badge.press('Enter');
      const popover = page.locator('#pc-pop-allergy:popover-open');
      await popover.waitFor();
      assert.equal(await popover.locator('li').count(), count);
      assert.equal(await popover.locator('.pc-allergy-severe-entry').count(), count);
      for (const [index, entry] of entries.slice(0, count).entries()) assert.ok((await popover.locator('li').nth(index).innerText()).includes(entry.allergen));
      assert.match(await popover.innerText(), /Anaphylaxis|Anafülaksia/i, 'Anaphylaxis warns even when severity was not recorded');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#pc-pop-allergy').isVisible(), false);
      await fits(page, `${language}-${width} ${count} allergies`);
      if (count === 4) await page.screenshot({ path: path.join(screenshots, `${language}-${width}-allergies.png`), fullPage: false, animations: 'disabled' });
    }
    await page.locator('.patient-name[data-action="patient-details"]').click();
    assert.equal(await page.locator('[data-edit-detail="allergyDetails"]').count(), 0, 'There is a single allergy editor');
    await page.locator('[data-edit-detail="allergies"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(screenshots, `${language}-${width}-patient-info.png`), fullPage: false, animations: 'disabled' });
    await page.locator('[data-edit-detail="allergies"]').click();
    const form = page.locator('#allergy-form'), row = form.locator('.pc-row').first();
    await page.locator('.allergy-editor').waitFor();
    assert.equal(await form.locator('.pc-allergy-row').count(), 4, 'Each recorded substance has a compact disclosure row');
    assert.equal(await form.locator('.pc-allergy-row[open]').count(), 1, 'Only the current allergy is expanded');
    await form.locator('.pc-allergy-row').nth(1).locator(':scope > summary').click();
    assert.equal(await form.locator('.pc-allergy-row[open]').count(), 1, 'Opening another allergy closes the earlier one');
    await row.locator(':scope > summary').click();
    assert.equal(await row.locator('[data-col="allergen"]').inputValue(), 'Penicillin');
    assert.equal(await row.locator('[data-col="reactionDetails"]').inputValue(), 'hives');
    assert.equal(await row.locator('[data-col="severity"]').inputValue(), 'Unknown');
    assert.doesNotMatch(await form.innerText(), /Blocks prescribing|Takistab määramist|Matches no medicine|Ei vasta ühelegi/i, 'Formulary coverage hints are omitted');
    await row.locator('[data-col="reaction"]').selectOption('Rash');
    await row.locator('[data-col="severity"]').selectOption('Mild');
    await row.locator('[data-col="type"]').selectOption('Allergy');
    await row.locator('[data-col="timing"]').selectOption('Delayed');
    if (language === 'et') assert.equal(await row.locator('[data-col="timing"] option:checked').innerText(), 'Hiline reaktsioon');
    await row.locator('[data-col="certainty"]').selectOption('Suspected');
    await row.locator('[data-col="reactionDetails"]').fill('Rash after the first dose');
    await row.locator('[data-col="onset"]').fill('2025-03-01');
    await page.screenshot({ path: path.join(screenshots, `${language}-${width}-allergy-editor-overview.png`), fullPage: false, animations: 'disabled' });
    assert.equal(await row.locator('.pc-naranjo').evaluate(element => element.open), false, 'The optional causality assessment stays collapsed');
    await row.locator('.pc-naranjo > summary').click();
    assert.equal(await row.locator('[data-naranjo-enabled]').count(), 0, 'Expanding causality needs no extra enable step');
    assert.equal(await row.locator('[data-naranjo-questions]').isVisible(), true, 'Expanding the assessment directly reveals its questions');
    for (const select of await row.locator('[data-naranjo-item]').all()) {
      assert.equal(await select.isEnabled(), true);
      assert.equal(await select.inputValue(), '', 'Expansion does not infer a clinical answer');
    }
    await page.screenshot({ path: path.join(screenshots, `${language}-${width}-naranjo-questions.png`), fullPage: false, animations: 'disabled' });
    await page.locator('button[form="allergy-form"]').click();
    await form.waitFor({ state: 'hidden' });
    assert.equal(recordOf(await workspace(page)).patient.allergyDetails[0].naranjo, null, 'An opened but unanswered assessment remains optional');
    await page.locator('[data-edit-detail="allergies"]').click();
    await row.locator('.pc-naranjo > summary').click();
    await row.locator('[data-naranjo-item="q2"]').selectOption('0');
    await row.locator('[data-col="reactionDetails"]').fill('Unsaved partial causality assessment');
    await page.locator('button[form="allergy-form"]').click();
    await page.locator('#allergy-error:not([hidden])').waitFor();
    assert.equal(recordOf(await workspace(page)).patient.allergyDetails[0].reactionDetails, 'Rash after the first dose', 'Incomplete Naranjo answers cannot partially save the allergy');
    assert.equal(recordOf(await workspace(page)).patient.allergyDetails[0].naranjo, null);
    await row.locator('[data-col="reactionDetails"]').fill('Rash after the first dose');
    for (const select of await row.locator('[data-naranjo-item]').all()) await select.selectOption('2');
    for (const [question, answer] of [['q2', '0'], ['q3', '0'], ['q5', '1']]) await row.locator(`[data-naranjo-item="${question}"]`).selectOption(answer);
    assert.match(await row.locator('[data-naranjo-result]').innerText(), /5/);
    await form.locator('[data-pc-add-row]').click();
    const added = form.locator('.pc-row').last();
    await added.locator('[data-col="allergen"]').fill('Latex');
    if (!await row.evaluate(element => element.open)) await row.locator(':scope > summary').click();
    assert.equal(await row.locator('[data-col="reactionDetails"]').inputValue(), 'Rash after the first dose', 'Adding an allergy preserves earlier edits');
    assert.equal(await row.locator('[data-naranjo-item="q2"]').inputValue(), '0', 'Adding an allergy preserves the causality answers');
    await page.screenshot({ path: path.join(screenshots, `${language}-${width}-allergy-editor.png`), fullPage: false, animations: 'disabled' });
    await page.locator('button[form="allergy-form"]').click();
    await form.waitFor({ state: 'hidden' });
    await close(page);
    await ready(page); await chart(page);
    const saved = recordOf(await workspace(page)).patient;
    assert.equal(saved.allergyDetails[0].reaction, 'Rash');
    assert.equal(saved.allergyDetails[0].timing, 'Delayed');
    assert.equal(saved.allergyDetails[0].naranjo.q2, 0);
    assert.equal(saved.allergyDetails.length, 5);
    assert.equal(saved.allergyDetails.at(-1).allergen, 'Latex');
    assert.equal(saved.allergies.length, 5, 'Projection and structured fields do not duplicate warnings');
    checkBadge(await page.locator('.pc-alert-allergy').innerText(), 5);
    await page.locator('.pc-alert-allergy').click();
    const details = page.locator('#pc-pop-allergy:popover-open');
    await details.waitFor({ state: 'visible' });
    assert.equal(await details.locator('li').count(), 5);
    for (const entry of saved.allergyDetails) assert.ok((await details.innerText()).includes(entry.allergen), 'The header retains mild and unknown reactions alongside severe ones');
    assert.equal(await details.locator('.pc-allergy-severe-entry').count(), 3);
    assert.match(await details.locator('li').first().innerText(), /Rash after the first dose/);
    assert.match(await details.locator('li').last().innerText(), /Latex/);
    await page.keyboard.press('Escape');
    await page.locator('.patient-name[data-action="patient-details"]').click();
    assert.doesNotMatch(await page.locator('.patient-details').innerText(), /Rash after the first dose|Naranjo/, 'General information keeps only the allergy summary');
    await page.locator('[data-edit-detail="allergies"]').click();
    const reopened = page.locator('#allergy-form .pc-row').first();
    assert.equal(await reopened.locator('[data-col="reactionDetails"]').inputValue(), 'Rash after the first dose');
    assert.match(await reopened.locator('.pc-naranjo > summary').innerText(), /5/);
    assert.equal(await reopened.locator('.pc-naranjo').evaluate(element => element.open), false, 'Saved causality details remain optional to expand');
    await page.locator('[data-allergies-cancel]').click();
    await close(page);
    await call(page, `/patients/${maya}/details/allergies`, { value: { entries: original } }, 'PUT');
    await ready(page); await chart(page);
  }
  async function twoVisualRows(page, patientId, width) {
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
    await page.waitForFunction(({ patientId, width }) => {
      const first = document.querySelector(`[data-patient-context="${patientId}"] .header-patient-line`);
      return innerWidth === width && first && first.scrollWidth <= first.clientWidth + 1;
    }, { patientId, width }, { timeout: 5000 });
    const header = page.locator(`[data-patient-context="${patientId}"]`);
    assert.equal(await header.locator(':scope > div').count(), 2, 'The patient header contains two layout rows');
    // Resolve and measure the same live header in one frame, even when a refresh replaces it.
    const geometry = await page.evaluate(patientId => {
      const element = document.querySelector(`[data-patient-context="${patientId}"]`);
      const first = element.querySelector('.header-patient-line'), second = element.querySelector('.header-patient-context');
      const centers = row => {
        const values = [];
        const visit = parent => {
          for (const child of parent.children) {
            const style = getComputedStyle(child), box = child.getBoundingClientRect();
            if (style.display === 'none' || child.matches('[popover]')) continue;
            if (style.display === 'contents' || child.matches('.header-patient-spill, .pc-header-strip, .specialty-badges')) visit(child);
            else if (box.width && box.height) values.push(box.y + box.height / 2);
          }
        };
        visit(row);
        return values;
      };
      return { height: element.getBoundingClientRect().height, overflow: first.scrollWidth > first.clientWidth + 1, firstWrap: getComputedStyle(first).flexWrap, secondWrap: getComputedStyle(second).flexWrap, first: centers(first), second: centers(second) };
    }, patientId);
    assert.equal(geometry.overflow, false, 'The first row fits after moving overflow into the clinical row');
    assert.equal(geometry.firstWrap, 'nowrap'); assert.equal(geometry.secondWrap, 'nowrap');
    for (const centers of [geometry.first, geometry.second]) assert.ok(Math.max(...centers) - Math.min(...centers) <= 1.5, 'Every visible header item stays on its row centerline');
    assert.ok(geometry.height <= (width > 780 ? 80 : 92), `The header stays two visual rows at ${width}px: ${geometry.height}px`);
    return header;
  }
  async function moreOverflowBoundary(page) {
    const original = page.viewportSize();
    try {
      await chart(page, leo); await page.setViewportSize({ width: 1920, height: 1000 });
      await twoVisualRows(page, leo, 1920);
      const more = page.locator(`[data-patient-context="${leo}"] [popovertarget="pc-pop-context"]`);
      let narrow = 1101, wide = 1920;
      await page.setViewportSize({ width: narrow, height: 1000 }); await twoVisualRows(page, leo, narrow);
      assert.equal(await more.evaluate(element => Boolean(element.closest('.header-patient-spill'))), true, 'More spills at the narrow desktop width');
      while (wide - narrow > 1) {
        const width = Math.floor((narrow + wide) / 2);
        await page.setViewportSize({ width, height: 1000 }); await twoVisualRows(page, leo, width);
        if (await more.evaluate(element => Boolean(element.closest('.header-patient-spill')))) narrow = width;
        else wide = width;
      }
      const boundary = narrow;
      for (const width of [boundary, 1920, boundary]) {
        await page.setViewportSize({ width, height: 1000 });
        const header = await twoVisualRows(page, leo, width);
        await page.waitForFunction(({ patientId, inSpill }) => Boolean(document.querySelector(`[data-patient-context="${patientId}"] [popovertarget="pc-pop-context"]`)?.closest('.header-patient-spill')) === inSpill, { patientId: leo, inSpill: width === boundary }, { timeout: 5000 });
        const inSpill = await more.evaluate(element => Boolean(element.closest('.header-patient-spill')));
        assert.equal(inSpill, width === boundary, 'More moves to overflow and returns when the first row widens');
        assert.equal(await header.locator('[popovertarget="pc-pop-context"]').count(), 1, 'Moving More never duplicates it');
        if (width === boundary) {
          assert.equal((await header.locator('.header-patient-spill').innerText()).trim(), (await more.innerText()).trim(), 'Only the last More control overflows at the Leo boundary');
          await page.screenshot({ path: path.join(screenshots, 'et-leo-more-boundary.png'), fullPage: false, animations: 'disabled' });
          await more.click();
          const popover = page.locator('#pc-pop-context:popover-open');
          await popover.waitFor({ state: 'visible' });
          assert.equal(await popover.locator(`[data-patient-context-details="${leo}"]`).isVisible(), true, 'Spilled More opens the same patient details');
          await page.keyboard.press('Escape');
        } else await page.screenshot({ path: path.join(screenshots, 'et-leo-wide-return.png'), fullPage: false, animations: 'disabled' });
      }
      console.log(`PASS Leo More-only spill at ${boundary}px; widened1920px and shrunkback without a third visual row.`);
    } finally { await page.setViewportSize(original); await chart(page); }
  }
  async function compactContext(page, width) {
    const header = await twoVisualRows(page, maya, width);
    assert.equal(await header.locator('.pc-alert-conditions').count(), 0, 'Important conditions do not create a heart button in the header');
    const identity = header.locator('.header-patient-line'), context = header.locator('.header-patient-context');
    for (const selector of ['.patient-name', '.header-patient-meta', '.header-patient-location', '.header-patient-duration', '[popovertarget="pc-pop-context"]']) {
      const item = header.locator(selector);
      assert.equal(await item.count(), 1, `${selector} remains available exactly once`);
      assert.equal(await item.evaluate(element => Boolean(element.closest('.header-patient-line, .header-patient-spill'))), true, `${selector} stays in the primary row or its overflow`);
    }
    assert.equal(await identity.locator('[data-pc-window]').count(), 0, 'The new-window action stays outside the identity row');
    const message = await page.locator('.header-actions [data-tw-message-new]').boundingBox();
    const newWindow = await page.locator('.header-actions [data-pc-window]').boundingBox();
    assert.deepEqual([message.width, message.height, message.y], [newWindow.width, newWindow.height, newWindow.y]);
    const account = page.locator('.header-actions .user-menu');
    for (const target of [account, account.locator('.avatar')]) {
      assert.equal(await target.isVisible(), true, 'The profile button and avatar remain visible');
      const bounds = await target.boundingBox(), viewport = page.viewportSize();
      assert.ok(bounds.x >= -1 && bounds.y >= -1 && bounds.x + bounds.width <= viewport.width + 1 && bounds.y + bounds.height <= viewport.height + 1, 'The profile button and avatar fit inside the viewport');
    }
    assert.equal(await account.evaluate(element => { const bounds = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)); }), true, 'The profile button is not covered by the header grid');
    assert.match(await header.innerText(), /Day \d+|\d+\. päev/, 'Care duration stays available in the header');
    assert.equal(await identity.locator('.pc-alert:not(.pc-alert-study), .header-patient-vitals, .header-patient-measurements').count(), 0, 'Clinical alerts, measurements and observations stay on the second row');
    for (const item of await context.locator(`.header-patient-meta, .header-patient-location, .header-patient-duration, [popovertarget="pc-pop-context"], .pc-alert-study, [data-spc-hub="screening"], [data-spc-record="${headerStudyId}"]`).all()) assert.equal(await item.evaluate(element => Boolean(element.closest('.header-patient-spill'))), true, 'Primary items use the designated overflow area when they move to the second row');
    const rowEdge = await context.evaluate(element => ({ right: element.getBoundingClientRect().right, topbarRight: element.closest('.topbar').getBoundingClientRect().right }));
    assert.ok(Math.abs(rowEdge.right - rowEdge.topbarRight) <= 1, 'The clinical row spans under the clock and account controls');
    const scrollbar = await context.evaluate(element => ({ overflow: element.scrollWidth > element.clientWidth + 1, area: element.offsetHeight - element.clientHeight, width: getComputedStyle(element).scrollbarWidth, overflowX: getComputedStyle(element).overflowX, height: getComputedStyle(element, '::-webkit-scrollbar').height, display: getComputedStyle(element, '::-webkit-scrollbar').display, track: getComputedStyle(element, '::-webkit-scrollbar-track').backgroundColor, thumb: getComputedStyle(element, '::-webkit-scrollbar-thumb').backgroundColor }));
    assert.equal(scrollbar.overflowX, 'auto', 'A clinical row that fits needs no artificial scrollbar');
    if (scrollbar.overflow) {
      assert.notEqual(scrollbar.width, 'none', 'The overflowing clinical row keeps its scrollbar visible');
      assert.notEqual(scrollbar.display, 'none');
      assert.equal(scrollbar.height, '6px');
      assert.ok(scrollbar.area >= 6, 'The horizontal scrollbar has visible space in the rendered clinical row');
      assert.equal(scrollbar.track, 'rgb(231, 234, 240)');
      assert.equal(scrollbar.thumb, 'rgb(135, 146, 166)');
    }
    const measurements = context.locator('.header-patient-measurements');
    assert.equal(await measurements.count(), 1, 'Physical and renal measurements appear once on the second row');
    assert.match(await measurements.innerText(), /kg/);
    assert.doesNotMatch(await measurements.innerText(), /— cm/, 'A height that was never measured takes no space');
    assert.match(await measurements.locator('.header-patient-renal').getAttribute('class'), /\brenal-(green|yellow|amber|orange|red|darkred|unknown)\b/, 'The renal indicator carries the value colour');
    assert.equal(await header.locator('.clinical-context-team').isVisible(), false, 'Team details stay in the existing More popover');
    assert.equal(await header.locator('.clinical-context-vitals').isVisible(), false, 'Observation details stay in the existing More popover');
    const safety = await header.locator('.header-patient-context').innerText();
    const allergy = header.locator('.pc-alert-allergy');
    assert.equal(await allergy.count(), 1, 'Non-severe allergies retain a compact presence in the header');
    assert.match(await allergy.innerText(), /^Allerg(y|ia): \S/);
    assert.equal(await allergy.evaluate(element => element.classList.contains('pc-alert-severe')), false, 'A non-severe allergy does not receive severe warning styling');
    assert.match(safety, /DNR/); assert.match(safety, /DNI/);
    const directive = header.locator('.pc-alert-directives');
    assert.match(await directive.innerText(), /DNR.*DNI/);
    const layout = await context.evaluate(row => {
      const first = row.querySelector('.header-patient-vitals, .header-patient-measurements').getBoundingClientRect();
      const kidney = row.querySelector('.header-patient-renal').getBoundingClientRect();
      const alerts = [...row.querySelectorAll('.pc-alert-directives, .pc-alert-allergy, .pc-alert-isolation, .io-badge')];
      const trailing = [...row.querySelectorAll('.pc-header-strip > *, .header-patient-spill > *, :scope > .badge')]
        .filter(item => !item.matches('[popover]') && item.getClientRects().length);
      const items = [...row.querySelectorAll('.header-patient-vitals > *, .header-patient-measurements > *'),
        ...trailing.flatMap(item => item.matches('.specialty-badges') ? [...item.children] : [item])];
      const boxes = items.map(item => item.getBoundingClientRect()).filter(box => box.width).sort((a, b) => a.left - b.left);
      return {
        start: first.left - row.getBoundingClientRect().left,
        gaps: boxes.slice(1).map((box, index) => box.left - boxes[index].right),
        alertsVisible: alerts.every(item => item.getBoundingClientRect().right <= row.getBoundingClientRect().right + 1),
        beforeKidney: trailing.filter(item => item.getBoundingClientRect().left < kidney.right).map(item => item.className),
      };
    });
    for (const gap of layout.gaps) assert.ok(Math.abs(gap - 8) < 0.5, `Expected 8px between clinical header items at ${width}px, got ${gap}px`);
    assert.ok(layout.alertsVisible, 'Treatment limits and allergies stay visible without scrolling');
    if (width === 1440) assert.ok(Math.abs(layout.start) <= 1, 'Vitals or, when absent, measurements start at the left edge of the clinical row');
    // Narrow headers pin insurance for billing. Safety alerts move ahead
    // of measurements only when they would otherwise be off screen.
    for (const name of layout.beforeKidney) {
      if (width <= 1100 && /\bpc-insurance\b/.test(name)) continue;
      assert.match(name, /\b(pc-alert-(directives|allergy|isolation)|io-badge)\b/, 'Only safety alerts and pinned insurance may precede the kidney indicator');
    }
    const safetyBounds = await directive.evaluate(element => {
      const box = element.getBoundingClientRect(), row = element.closest('.header-patient-context'), bounds = row.getBoundingClientRect();
      return { left: box.left, right: box.right, clipLeft: Math.max(0, bounds.left), clipRight: Math.min(innerWidth, bounds.right), clippedText: element.scrollWidth > element.clientWidth + 1, scroll: row.scrollLeft };
    });
    assert.equal(safetyBounds.scroll, 0, 'Default patient safety needs no horizontal scrolling');
    assert.ok(safetyBounds.left >= safetyBounds.clipLeft - 1 && safetyBounds.right <= safetyBounds.clipRight + 1 && !safetyBounds.clippedText, `DNR/DNI is fully visible at ${width}px: ${JSON.stringify(safetyBounds)}`);
    return header;
  }
  async function inlineVitals(page, expectedAt = measuredAt, reveal = false) {
    const row = page.locator('.header-patient-context'), inline = row.locator('.header-patient-vitals');
    if (!expectedAt) {
      assert.equal(await inline.locator('time').count(), 0, 'An encounter without observations does not inherit current vitals');
      return row;
    }
    assert.equal(await inline.isVisible(), true, 'Latest observations are present on the second header row');
    assert.equal(await page.locator('.header-patient-line .header-patient-vitals').count(), 0, 'Observations do not interrupt identification and location');
    assert.equal(await inline.evaluate(element => element.nextElementSibling?.classList.contains('header-patient-measurements')), true, 'Weight, height and kidney measurements immediately follow the vital signs');
    assert.equal(await inline.locator('time').getAttribute('datetime'), expectedAt);
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(expectedAt));
    assert.equal(await inline.locator('time').innerText(), clock, 'Inline measurement time contains only HH:mm');
    const text = await inline.innerText();
    assert.doesNotMatch(text, /Andres|Mägi|2026|Dec|dets|Measured by|Mõõtja/, 'Inline observations omit the date and author');
    if (expectedAt === measuredAt) assert.match(text, /123\/77/);
    if (reveal) {
      await inline.locator('time').evaluate(element => element.scrollIntoView({ block: 'nearest', inline: 'end', behavior: 'instant' }));
      const bounds = await inline.locator('time').evaluate(element => {
        const box = element.getBoundingClientRect(), row = element.closest('.header-patient-context').getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, rowLeft: Math.max(0, row.left), rowRight: Math.min(innerWidth, row.right), rowTop: row.top, rowBottom: row.bottom };
      });
      assert.ok(bounds.left >= bounds.rowLeft - 1 && bounds.right <= bounds.rowRight + 1 && bounds.top >= bounds.rowTop - 1 && bounds.bottom <= bounds.rowBottom + 1, 'Native horizontal scrolling exposes the measurement time on the second row');
    }
    return row;
  }

  // Fixtures use the same validated APIs as the UI; the local development database is untouched.
  const doctor = await person('demo-andres');
  const studyData = await call(doctor, '/specialties', { patientId: maya, encounterId: null, kind: 'studyEnrolment', values: { studyId: 'HEART-EE', arm: 'Blinded', consentDate: '2026-12-03', subjectId: 'CONTEXT-HEART' } });
  headerStudyId = recordOf(studyData).specialties.find(item => item.kind === 'studyEnrolment' && item.values.studyId === 'HEART-EE').id;
  await call(doctor, '/patient-forms', { patientId: maya, templateId: 'forms-refusal-of-treatment', signer: 'Maya Bennett', signature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=' });
  await call(doctor, `/patients/${maya}/details/directives`, { value: { resuscitation: 'Do not attempt resuscitation', limitations: ['No intubation'], organDonor: 'Consents to organ donation', advanceDirective: null, decidedAt: '2026-12-03T14:00:00+02:00', decidedBy: 'Andres Mägi' } }, 'PUT');
  await call(doctor, '/vitals', { patientId: maya, encounterId: 'current', round: null, time: measuredAt, values: { heartRate: 83, systolic: 123, diastolic: 77, respiratoryRate: 17, spo2: 97, temperature: 36.8, oxygen: false, consciousness: 'A' } });
  let data = await call(doctor, '/notes', { patientId: leo, encounterId: 'current', kind: 'clinical', status: 'Draft', body: 'CLINICAL-CONTEXT-DRAFT-LEO' });
  const note = recordOf(data, leo).notes.find(note => note.body === 'CLINICAL-CONTEXT-DRAFT-LEO');
  data = await call(doctor, '/diagnoses', { patientId: maya, encounterId: 'previous', code: 'R42', kind: 'Secondary', certainty: 'Suspected', onset: null, status: 'Resolved', onProblemList: false });
  const prior = recordOf(data).diagnoses.find(row => row.code === 'R42' && row.encounterId === 'previous');
  await call(doctor, `/patients/${nora}/access`, { reason: { kind: 'treatment' } });
  data = await call(doctor, `/patients/${nora}/care-team`, { teamIds: [], staffIds: ['demo-eleri', 'demo-jaana'] }, 'PUT');
  const freeBed = getWardBeds('4b', data.wardRecords || data.records, data.bedStatuses).find(bed => bed.status === 'Available');
  assert.ok(freeBed, 'Fixture needs one available Ward 4B bed');
  data = await call(doctor, '/bed-bookings', { patientId: nora, ward: 'Ward 4B', bed: freeBed.number, from: '2026-12-04', nights: 2, reason: 'CLINICAL-CONTEXT-ARRIVAL' });
  const arrival = data.bedBookings.find(booking => booking.reason === 'CLINICAL-CONTEXT-ARRIVAL');
  data = await call(doctor, '/orders', { patientId: maya, encounterId: 'current', testIds: ['crp'], timing: 'now', priority: 'routine', indication: 'CLINICAL-CONTEXT-SPECIMEN' });
  const specimen = data.orders.find(order => order.indication === 'CLINICAL-CONTEXT-SPECIMEN');
  data = await call(doctor, '/orders', { patientId: leo, encounterId: 'current', testIds: ['potassium'], timing: 'now', priority: 'routine', indication: 'CLINICAL-CONTEXT-RESULT' });
  const order = data.orders.find(order => order.indication === 'CLINICAL-CONTEXT-RESULT'), resultId = `order:${leo}:${order.id}`;
  await call(doctor, '/staff', { id: resultId, patientId: leo, role: 'laboratory', status: 'Collected' });
  const laboratory = await person('demo-anneli');
  for (const status of ['Specimen received', 'In progress']) await call(laboratory, '/staff', { id: resultId, patientId: leo, role: 'laboratory', status }, 'POST', 'laboratory');
  await call(laboratory, `/lab-results/${encodeURIComponent(resultId)}/release`, { patientId: leo, values: { potassium: 6.8 }, expectedVersion: 0 }, 'POST', 'laboratory');
  await laboratory.context().close();
  console.log('Seeded header, note, diagnosis, specimen and result fixtures.');

  for (const language of ['et', 'en']) for (const width of [390, 1440]) {
    const page = await person('demo-andres', language, width);
    await ready(page); await chart(page);
    if (language === 'et' && width === 390) {
      await moreOverflowBoundary(page);
      await twoVisualRows(page, maya, width);
      await page.screenshot({ path: path.join(screenshots, `${language}-${width}-current.png`), fullPage: false, animations: 'disabled' });
    }
    await patientDetailsScroll(page);
    await allergyHeader(page, language, width);
    await headerMetadata(page);
    await headerActions(page, language);
    await renalColours(page, language, width);
    await compactContext(page, width);
    await inlineVitals(page);
    await fits(page, `${language}-${width} compact chart`);
    await page.screenshot({ path: path.join(screenshots, `${language}-${width}-current.png`), fullPage: false, animations: 'disabled' });
    const observationRow = await inlineVitals(page, measuredAt, true);
    await page.screenshot({ path: path.join(screenshots, `${language}-${width}-inline-vitals.png`), fullPage: false, animations: 'disabled' });
    await observationRow.evaluate(element => element.scrollTo({ left: 0, behavior: 'instant' }));
    if (width === 1440) {
      for (const intermediate of [800, 1024]) {
        await page.setViewportSize({ width: intermediate, height: 1000 });
        await compactContext(page, intermediate); await fits(page, `${language}-${intermediate} compact header`);
        await inlineVitals(page);
        await page.screenshot({ path: path.join(screenshots, `${language}-${intermediate}-current.png`), fullPage: false, animations: 'disabled' });
        const row = await inlineVitals(page, measuredAt, true);
        await page.screenshot({ path: path.join(screenshots, `${language}-${intermediate}-inline-vitals.png`), fullPage: false, animations: 'disabled' });
        await row.evaluate(element => element.scrollTo({ left: 0, behavior: 'instant' }));
      }
      await page.setViewportSize({ width, height: 1000 });
      await compactContext(page, width);
    }
    const context = await openContext(page);
    assert.match(await context.locator('.clinical-context-team').innerText(), /Andres Mägi/);
    assert.match(await context.locator('.clinical-context-team').innerText(), /Jaana Ilves/);
    assert.match(await context.locator('.clinical-safety-allergy').innerText(), /Penicillin|Penitsilliin/i);
    assert.match(await context.locator('.clinical-safety-limits').innerText(), /DNR/);
    assert.match(await context.locator('.clinical-safety-limits').innerText(), /DNI/);
    assert.equal(await context.locator('.clinical-context-vitals time').getAttribute('datetime'), measuredAt);
    assert.match(await context.locator('.clinical-context-vitals').innerText(), /123\/77/);
    assert.match(await context.locator('.clinical-context-vitals time').innerText(), /10:20/);
    await page.screenshot({ path: path.join(screenshots, `${language}-${width}-current-details.png`), fullPage: false, animations: 'disabled' });
    await closeContext(page);
    if (width > 1000) {
      await page.evaluate(() => scrollTo(0, 650));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const box = await page.locator('.topbar').boundingBox();
      assert.ok(box.y >= -1 && box.y + box.height <= 1000, 'Compact patient header stays visible while the desktop chart scrolls');
      const nav = await page.locator('.care-nav').boundingBox();
      assert.ok(nav.y >= box.y + box.height - 1 && nav.y + nav.height <= 1000, 'Record views stay visible under the header while the desktop chart scrolls');
      await compactContext(page, width);
      await page.screenshot({ path: path.join(screenshots, `${language}-${width}-sticky.png`), fullPage: false, animations: 'disabled' });
      await page.evaluate(() => scrollTo(0, 0));
    }
    for (const tab of ['documentation', 'medications', 'lab', 'imaging', 'flowsheet', 'nursing-care']) {
      await page.locator(`.care-nav [data-care="${tab}"]`).click();
      if (tab === 'nursing-care') {
        const label = language === 'et' ? 'Õendus' : 'Nursing care';
        assert.equal(await page.locator('.care-nav [data-care="nursing-care"]').innerText(), label);
        assert.equal(await page.locator('#workspace h1').innerText(), label);
      }
      assert.equal(await page.locator('#chart-encounter').count(), 0, `${tab} uses the encounter chosen on the main chart`);
      await compactContext(page, width);
      await inlineVitals(page);
      await openContext(page);
      assert.equal(await context.locator('.clinical-context-vitals time').getAttribute('datetime'), measuredAt, `${tab} preserves current encounter observations`);
      await closeContext(page);
      await fits(page, `${language}-${width} ${tab}`);
    }
    await chooseEncounter(page, 'previous', 'imaging');
    await compactContext(page, width);
    await openContext(page);
    const oldTime = await context.locator('.clinical-context-vitals time').count() ? await context.locator('.clinical-context-vitals time').getAttribute('datetime') : null;
    assert.notEqual(oldTime, measuredAt, 'Historical encounter never shows the current observation set');
    await inlineVitals(page, oldTime);
    assert.equal((await context.locator('.clinical-context-team').innerText()).includes('Jaana Ilves'), false, 'Current nursing assignments are not attributed to the old encounter');
    assert.match(await context.locator('.clinical-safety-limits').innerText(), /DNR/);
    await page.screenshot({ path: path.join(screenshots, `${language}-${width}-previous.png`), fullPage: false, animations: 'disabled' });
    await closeContext(page);
    await chooseEncounter(page, 'current', 'imaging');
    await inlineVitals(page);
    await page.locator('.care-nav [data-care="chart"]').click();
    console.log(`Checking reviewed diagnosis reuse ${language} ${width}`);
    await clickChartControl(page.locator('[data-dx-new="current"]'));
    await page.locator('.dx-previous > summary').click();
    const choice = page.locator(`[data-dx-reuse="${prior.id}"]`);
    assert.match(await choice.innerText(), /R42/);
    assert.match(await choice.innerText(), /2026|Dec|dets/);
    const before = recordOf(await workspace(page)).diagnoses.length;
    await choice.click();
    assert.equal(await page.locator('#dx-code').inputValue(), 'R42');
    assert.equal(await page.locator('#dx-certainty').inputValue(), 'Suspected');
    assert.equal(await page.locator('#dx-occurrence').inputValue(), 'Repeated');
    assert.equal(await page.locator('#dx-reused').isVisible(), true);
    assert.equal(recordOf(await workspace(page)).diagnoses.length, before, 'Choosing a prior diagnosis does not save it');
    await fits(page, `${language}-${width} diagnosis review`);
    await page.screenshot({ path: path.join(screenshots, `${language}-${width}-reuse-review.png`), fullPage: false });
    await close(page); await workarea(page, 'patients');
    assert.equal(await page.locator('.clinical-worklist').isVisible(), true);
    await fits(page, `${language}-${width} doctor summary`);
    await page.screenshot({ path: path.join(screenshots, `${language}-${width}-doctor-work.png`), fullPage: false });
    await page.context().close();
    console.log(`PASS context/reuse/layout ${language} ${width}`);
  }

  await ready(doctor); await chart(doctor, maya); await workarea(doctor, 'patients');
  await revealWork(doctor, `note:${leo}:${note.id}`);
  assert.equal(await doctor.locator('.patient-name').innerText(), 'Leo Anders');
  assert.match(await doctor.locator('.note-source-body').innerText(), /CLINICAL-CONTEXT-DRAFT-LEO/);
  await close(doctor); await workarea(doctor, 'patients');
  await revealWork(doctor, `result:${leo}:${resultId}`);
  assert.equal(await doctor.locator('.patient-name').innerText(), 'Leo Anders');
  assert.equal(await doctor.locator(`[data-acknowledge-confirm="lab|${resultId}"]`).isVisible(), true);
  assert.match(await doctor.locator('#detail-dialog').innerText(), /6[.,]8/);
  assert.equal((await workspace(doctor)).acknowledgements.some(row => row.sourceId === resultId), false, 'Opening result review does not acknowledge it');
  await close(doctor); await chart(doctor, maya);
  await clickChartControl(doctor.locator('[data-dx-new="current"]')); await doctor.locator('.dx-previous > summary').click();
  await doctor.locator(`[data-dx-reuse="${prior.id}"]`).click();
  const saving = doctor.waitForResponse(response => response.url().endsWith('/api/ehr/diagnoses') && response.request().method() === 'POST');
  await doctor.locator('button[form="dx-form"]').click();
  const saved = await saving; assert.equal(saved.status(), 200, await saved.text());
  const diagnosis = recordOf(await saved.json()).diagnoses.find(row => row.code === 'R42' && row.encounterId === 'current');
  assert.deepEqual(diagnosis.copiedFrom, { id: prior.id, encounterId: 'previous', recordedAt: prior.time, recordedBy: prior.author });
  await doctor.locator('#dx-form').waitFor({ state: 'hidden' });
  await doctor.locator(`[data-dx-open="${diagnosis.id}"]`).first().click();
  assert.equal(await doctor.locator('[data-dx-provenance]').isVisible(), true);
  await close(doctor);
  console.log('PASS cross-patient note/result actions and persisted reviewed diagnosis provenance.');

  const nurse = await person('demo-jaana');
  for (const id of [maya, leo]) await call(nurse, `/patients/${id}/details/observationTimes`, { value: [{ time: '11:00' }, { time: '14:00' }] }, 'PUT');
  await ready(nurse);
  await workarea(nurse, 'tasks');
  assert.equal(await nurse.locator('.clinical-worklist').isVisible(), true);
  assert.equal(await nurse.locator('.clinical-worklist [data-work-kind="result"]').count(), 0, 'Nursing role does not acquire physician result acknowledgements');
  assert.equal(await nurse.locator(`[data-clinical-work="note:${leo}:${note.id}"]`).count(), 0, 'Another author’s draft is not a nursing task');
  const round = '2026-12-04T09:00:00.000Z';
  for (const [id, name, rate] of [[leo, 'Leo Anders', 72], [maya, 'Maya Bennett', 81]]) {
    const key = `observation:${id}:${round}`;
    await revealWork(nurse, key);
    assert.equal(await nurse.locator('#vitals-form .dialog-patient strong').innerText(), name);
    assert.equal(await nurse.locator('.clinical-worklist').isVisible(), true);
    assert.equal(await nurse.locator('#vital-heartRate').inputValue(), '');
    await nurse.locator('#vital-heartRate').fill(String(rate));
    await nurse.locator('button[form="vitals-form"]').click();
    await nurse.locator('#vitals-form').waitFor({ state: 'hidden' });
    assert.equal(await nurse.locator('.clinical-worklist').isVisible(), true);
    assert.equal(await nurse.locator(`[data-clinical-work="${key}"]`).count(), 0);
    const saved = recordOf(await workspace(nurse), id).vitals.find(item => item.round === round);
    assert.equal(saved.encounterId, 'current');
    assert.equal(saved.values.heartRate, rate);
  }
  const dose = nurse.locator('.clinical-worklist [data-work-kind="dose"] [data-clinical-work^="dose:DEMO-2051:"]').last();
  const doseKey = await dose.getAttribute('data-clinical-work');
  await revealWork(nurse, doseKey);
  assert.equal(await nurse.locator('.patient-name').innerText(), 'Leo Anders');
  await nurse.locator('#dose-form').waitFor();
  assert.equal(await nurse.locator('#dose-form').getAttribute('data-dose'), doseKey.slice(`dose:${leo}:`.length));
  await close(nurse); await workarea(nurse, 'tasks');
  const specimenKey = `specimen:${maya}:order:${maya}:${specimen.id}`;
  await revealWork(nurse, specimenKey);
  assert.equal(await nurse.locator('.patient-name').innerText(), 'Maya Bennett');
  assert.equal(await nurse.locator(`[data-confirm-collect="order:${maya}:${specimen.id}"]`).isVisible(), true);
  assert.equal(await nurse.locator('[data-collection-order]').innerText(), specimen.id);
  await nurse.locator('#collect-wristband').fill(maya);
  await nurse.locator('[data-label-print^="specimen|"]').first().click();
  const label = nurse.locator('#detail-dialog .label-sticker');
  assert.ok((await label.innerText()).includes(specimen.id));
  assert.ok((await label.innerText()).includes('Maya Bennett'));
  await nurse.locator('#detail-dialog .close-button').click();
  await nurse.locator('#collect-wristband').waitFor();
  assert.equal(await nurse.locator('#collect-wristband').inputValue(), maya, 'Label preview preserves the wristband entry');
  await nurse.locator('[data-label-print^="specimen|"]').first().click();
  await label.waitFor();
  await nurse.keyboard.press('Escape');
  assert.equal(await nurse.locator('#collect-wristband').inputValue(), maya, 'Escape also returns to collection');
  await nurse.locator('#detail-dialog .close-button').click();
  await nurse.locator('#discard-error:not([hidden]), #detail-dialog [data-validation]:not([hidden])').first().waitFor();
  assert.equal(await nurse.locator('#collect-wristband').inputValue(), maya, 'Closing collection still warns about unsaved work');
  await close(nurse); await workarea(nurse, 'tasks');
  await revealWork(nurse, `arrival:${nora}:${arrival.id}`);
  assert.equal(await nurse.locator('.patient-name').innerText(), 'Nora Williams');
  assert.match(await nurse.locator('#detail-dialog').innerText(), /CLINICAL-CONTEXT-ARRIVAL/);
  assert.equal((await workspace(nurse)).bedBookings.find(booking => booking.id === arrival.id).status, 'Booked', 'Arrival review does not admit a patient automatically');
  await close(nurse); await nurse.context().close();
  for (const language of ['en', 'et']) {
    const mobileNurse = await person('demo-jaana', language, 390); await ready(mobileNurse); await workarea(mobileNurse, 'tasks');
    await fits(mobileNurse, `nurse ${language} 390`);
    assert.ok(await mobileNurse.locator('.clinical-worklist details > summary').count(), 'Large nursing queues retain reachable remaining work');
    await mobileNurse.screenshot({ path: path.join(screenshots, `${language}-390-nurse-work.png`), fullPage: false });
    await revealWork(mobileNurse, `observation:${leo}:2026-12-04T12:00:00.000Z`);
    assert.equal(await mobileNurse.locator('#vitals-form .dialog-patient strong').innerText(), 'Leo Anders');
    await close(mobileNurse);
    assert.equal(await mobileNurse.locator('.clinical-worklist').isVisible(), true);
    await mobileNurse.context().close();
  }
  const student = await person('demo-kai'); await ready(student); await workarea(student, 'patients');
  assert.equal(await student.locator('.clinical-worklist [data-work-kind="result"]').count(), 0);
  assert.equal(await student.locator(`[data-clinical-work="note:${leo}:${note.id}"]`).count(), 0);
  await student.context().close();
  assert.deepEqual(errors, []);
  console.log('PASS nurse cross-patient dose/specimen actions, role-scoped work, EN/ET desktop/mobile patient context, sticky header and diagnosis reuse.');
} catch (error) {
  console.error(output);
  if (errors.length) console.error('Browser errors: ' + JSON.stringify(errors));
  if (activePage && !activePage.isClosed()) {
    await activePage.screenshot({ path: path.join(screenshots, 'failure.png'), fullPage: false, timeout: 10000 }).catch(() => {});
    if (await activePage.locator('#detail-dialog[open]').count()) console.error((await activePage.locator('#detail-dialog[open]').innerText()).slice(0, 2500));
  }
  throw error;
} finally {
  for (const context of browser?.contexts() || []) await context.close();
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit'), force = setTimeout(() => server.kill('SIGKILL'), 5000);
    server.kill(); await exited; clearTimeout(force);
  }
  assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith('ehr-clinical-context-'));
  await removeTestSite(directory);
}
