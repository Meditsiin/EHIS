import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { demoPassword } from '../server/ehr-security.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

await withEhrBrowser(async site => {
  await checkHistory(site, 'en', 'DEMO-2048');
  await checkHistory(site, 'et', 'DEMO-2051');
});

async function checkHistory({ browser, url }, language, patientId) {
  const errors = [];
  const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
  if (language === 'en') {
    const prior = await page.request.post(url + '/api/ehr/notes', { headers: { 'X-Demo-Role': 'clinician' }, data: {
      patientId, encounterId: 'previous', kind: 'medical-history', status: 'Signed', eventTime: '2026-12-03T08:30:00Z',
      body: 'Complaints: Old complaint\nHistory of present illness: Old illness\nPast medical history: Earlier conditions\nFamily history: **Earlier family**\nSocial history: Earlier social\nObjective findings: Old exam\nAssessment and plan: Old plan',
    } });
    assert.ok(prior.ok(), String(prior.status()));
  }
  await page.goto(url + '/');
  const chart = async (viewer = page) => {
    await viewer.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(viewer.locator('[data-patient-scope="all"]'));
    await viewer.locator(`[data-patient="${patientId}"]`).first().click();
    await viewer.locator('.summary-panel').waitFor();
  };
  if (language === 'en') {
    const nurse = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    assert.ok((await nurse.request.post(url + '/api/ehr/session', { data: { userId: 'demo-jaana', password: demoPassword } })).ok());
    await nurse.goto(url + '/');
    await chart(nurse);
    assert.equal(await nurse.locator('[data-new-note="medical-history"]').count(), 0);
    await nurse.close();
  }
  await chart();
  const add = page.locator('.visit-anamnesis [data-new-note="medical-history"]');
  assert.equal(await page.locator('.summary-panel [data-new-note="medical-history"]').count(), 0);
  const dialog = page.locator('#detail-dialog'), form = dialog.locator('#note-form');
  const field = index => form.locator('[data-history-field="' + index + '"]');
  const editor = index => form.locator('.rich-text-editor').filter({ has: page.locator('[data-history-field="' + index + '"]') });
  const surface = index => editor(index).locator('.rich-text-surface');
  const bar = form.locator('.history-toolbar');
  const mode = name => bar.locator('[data-rich-mode="' + name + '"]').click();
  const section = index => form.locator('[data-history-jump="' + index + '"]');
  const jump = dialog.locator('#history-jump');
  await clickChartControl(page.locator('.encounter-overview'));
  await page.locator('.encounter-overview[aria-pressed="true"]').waitFor({ state: 'attached' });
  assert.equal(await add.count(), 0, 'All encounters is not a single visit');
  await clickChartControl(page.locator('.encounter-item[data-encounter="current"]').first());
  await add.waitFor();
  assert.match(await add.innerText(), language === 'et' ? /Lisa anamnees/ : /Add medical history/);
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const panel = page.locator('.chart-actions');
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.ok(await add.isVisible(), 'Adding a history takes one click');
    if (width === 1440 || width === 320) await panel.screenshot({ path: 'artifacts/history-visit-' + language + '-' + width + '.png' });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  if (language === 'et') {
    await page.locator('#chart-illness-history summary').click();
    assert.match(await page.locator('#chart-illness-history').innerText(), /EMO anamnees[\s\S]*Täna hommikul/);
    await page.locator('#chart-illness-history summary').click();
  }
  await page.locator('.summary-panel').screenshot({ path: 'artifacts/history-summary-' + language + '.png' });
  await add.click();
  assert.equal(await form.locator('#note-kind').inputValue(), 'medical-history');
  assert.equal(await form.locator('#note-encounter').inputValue(), 'current');
  assert.equal(await form.locator('[data-history-field]').count(), 7);
  const setting = form.locator('#history-setting');
  const medicine = language === 'et' ? 'Sisehaigused' : 'Internal medicine';
  assert.equal(await setting.inputValue(), medicine);
  assert.equal(await setting.isEditable(), false);
  if (language === 'et') {
    assert.match(await form.locator('.history-source').innerText(), /EMO anamnees/);
    for (let i = 0; i < 7; i++) assert.ok(await field(i).inputValue(), 'A same-stay history prefills section ' + i);
    assert.match(await field(1).inputValue(), /Täna hommikul/);
    assert.match(await field(5).inputValue(), /Teadvusel/);
  } else {
    const values = () => form.locator('[data-history-field]').evaluateAll(fields => fields.map(field => field.value));
    const background = ['', '', 'Earlier conditions', '**Earlier family**', 'Earlier social', '', ''];
    assert.deepEqual(await values(), background);
    const visit = form.locator('#note-encounter');
    await visit.selectOption('previous', { force: true });
    assert.equal(await visit.inputValue(), 'current', 'Cannot start a second history on the previous admission');
    assert.deepEqual(await values(), background);
    await form.locator('#note-kind').selectOption('clinical');
    await form.locator('.history-workspace').waitFor({ state: 'detached' });
    assert.doesNotMatch(await form.locator('#note-body').inputValue(), /Earlier family/);
    assert.equal(await form.locator('#note-copy-reviewed').count(), 0);
    await form.locator('#note-kind').selectOption('medical-history');
    await form.locator('.history-workspace').waitFor();
    assert.deepEqual(await values(), background);
  }
  assert.equal(await form.locator('[data-history-use], .history-source-field').count(), 0);
  assert.equal(await form.locator('#note-copy-reviewed').isChecked(), false);
  const narrative = Array.from({ length: 42 }, (_, i) => (i + 1) + '. Fictional visit with a long narrative.').join('\n');
  await dialog.screenshot({ path: 'artifacts/history-empty-' + language + '.png' });
  assert.equal(await form.locator('.history-workspace [data-rich-mode="markdown"]').count(), 1);
  assert.ok(await section(0).isVisible());
  assert.ok((await surface(1).boundingBox()).height > (await surface(0).boundingBox()).height + 55);
  const carried = form.locator('.history-inherited:visible');
  const compare = form.locator('[data-history-compare]'), reset = form.locator('[data-history-reset]');
  const total = language === 'et' ? 7 : 3;
  const before = await form.locator('#note-body').inputValue();
  assert.equal(await carried.count(), total);
  await reset.click();
  assert.equal(await form.locator('#note-copy-reviewed').count(), 0);
  assert.equal(await carried.count(), 0);
  for (let i = 0; i < 7; i++) assert.equal(await field(i).inputValue(), '');
  await reset.click();
  assert.equal(await form.locator('#note-body').inputValue(), before);
  assert.equal(await carried.count(), total);
  await surface(0).press('Alt+ArrowDown');
  assert.ok(await surface(1).evaluate(node => document.activeElement === node));
  await mode('markdown');
  await field(1).press('Alt+ArrowUp');
  assert.ok(await surface(0).evaluate(node => document.activeElement === node));
  await surface(0).press('Alt+ArrowDown');
  assert.ok(await field(1).evaluate(node => document.activeElement === node));
  await mode('visual');
  await page.locator('[data-note-save-draft]').click();
  const warning = form.locator('#note-error');
  await warning.waitFor();
  assert.ok((await warning.boundingBox()).y < (await dialog.locator('.dialog-footer').boundingBox()).y);
  await surface(0).fill('Fictional complaint');
  await surface(4).fill('');
  assert.equal(await carried.count(), language === 'et' ? 5 : 2);
  page.once('dialog', popup => popup.dismiss());
  await reset.click();
  assert.equal(await field(0).inputValue(), 'Fictional complaint');
  page.once('dialog', popup => popup.accept());
  await reset.click();
  assert.equal(await field(0).inputValue(), '');
  await reset.click();
  assert.equal(await field(0).inputValue(), 'Fictional complaint');
  assert.equal(await field(4).inputValue(), '');
  await compare.click();
  const diff = form.locator('.history-preview .history-diff');
  assert.match(await diff.locator('section ins').allTextContents().then(parts => parts.join('')), /Fictional/);
  assert.ok(await diff.locator('section del').count());
  await dialog.screenshot({ path: 'artifacts/history-compare-' + language + '.png' });
  const columns = diff.locator('.history-versions').first().locator(':scope > div');
  assert.ok((await columns.first().boundingBox()).x < (await columns.last().boundingBox()).x);
  await page.setViewportSize({ width: 320, height: 860 });
  assert.ok((await columns.first().boundingBox()).y < (await columns.last().boundingBox()).y);
  await dialog.screenshot({ path: 'artifacts/history-compare-phone-' + language + '.png' });
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await dialog.locator('[data-history-preview]').click();
  assert.equal(await field(4).inputValue(), '');
  if (language === 'en') {
    await form.locator('#note-encounter').selectOption('previous', { force: true });
    assert.equal(await form.locator('#note-encounter').inputValue(), 'current');
    assert.equal(await field(0).inputValue(), 'Fictional complaint');
    await surface(0).fill('Fictional complaint');
  }
  assert.equal(await warning.isVisible(), false);
  await surface(0).focus();
  await surface(0).press('Control+a');
  await bar.locator('[data-rich-command="bold"]').click();
  await mode('markdown');
  assert.equal(await field(0).inputValue(), '**Fictional complaint**');
  await mode('visual');
  assert.ok(await section(0).evaluate(node => node.hasAttribute('data-filled')));
  await section(1).click();
  await mode('markdown');
  await field(1).fill('x'.repeat(20000));
  await page.locator('[data-note-save-final]').click();
  await warning.waitFor();
  assert.match(await warning.innerText(), /20000/);
  assert.equal(await field(1).inputValue(), 'x'.repeat(20000));
  await field(1).fill(narrative);
  await mode('visual');
  assert.equal(await surface(1).locator('li').count(), 42);
  await mode('markdown');
  assert.equal(await field(1).inputValue(), narrative);
  await mode('visual');
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 860 });
    if (width > 1100) await section(1).click(); else await jump.selectOption('1');
    await dialog.screenshot({ path: 'artifacts/history-' + language + '-' + width + '.png' });
    assert.ok(await surface(1).evaluate(node => document.activeElement === node));
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), language + ' dialog fits ' + width);
    assert.ok(await form.evaluate(el => el.scrollWidth <= el.clientWidth + 1), language + ' form fits ' + width);
    const empty = await surface(0).boundingBox(), long = await surface(1).boundingBox();
    assert.ok(empty.height >= 120 && long.height > 350 && long.width >= Math.min(width - 100, width <= 1100 ? 440 : 730), JSON.stringify({ width, empty, long }));
    if (width > 1100) await section(6).click(); else await jump.selectOption('6');
    assert.ok(await surface(6).evaluate(node => document.activeElement === node));
    await surface(6).fill('Fictional plan');
    assert.equal(await field(1).inputValue(), narrative);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await section(5).click();
  await form.locator('[data-note-insert="vitals"]').click();
  assert.ok((await field(5).inputValue()).trim(), 'The insert goes to the last focused visual editor');
  assert.equal(await field(0).inputValue(), '**Fictional complaint**');
  const preview = dialog.locator('[data-history-preview]');
  await preview.click();
  assert.equal(await form.locator('.history-preview strong').first().innerText(), 'Fictional complaint');
  assert.equal(await form.locator('.history-preview li').count(), 42);
  await dialog.screenshot({ path: 'artifacts/history-preview-' + language + '.png' });
  await preview.click();
  assert.equal(await section(5).getAttribute('aria-current'), 'true');
  await dialog.locator('[data-structure]').click();
  assert.match(await form.locator('#note-body').inputValue(), /Fictional plan/);
  await form.locator('[data-structure]').click();
  assert.equal(await field(1).inputValue(), narrative);
  await form.locator('#note-body').waitFor({ state: 'hidden' });
  await dialog.locator('.history-local-save:not(:empty)').waitFor();
  assert.ok(await page.evaluate(() => Object.keys(sessionStorage).some(key => key.startsWith('ehr.noteDraft.') && sessionStorage.getItem(key).includes('Fictional plan'))));
  await page.reload();
  await chart();
  await add.click();
  assert.equal(await field(1).inputValue(), narrative, 'The same visit restores the unfinished history after reload');
  if (language === 'en') {
    await form.locator('.history-source details summary').click();
    assert.match(await form.locator('.history-source details').innerText(), /Old complaint/);
    assert.equal(await field(3).inputValue(), '**Earlier family**');
    assert.doesNotMatch(await form.locator('#note-body').inputValue(), /Old complaint|Old exam/);
  }
  assert.equal(await field(4).inputValue(), '', 'Tab recovery preserves a deliberately cleared field');
  await form.locator('#note-copy-reviewed').check();
  await page.locator('[data-note-save-draft]').click();
  await form.waitFor({ state: 'detached' });
  const resume = page.locator('.visit-anamnesis [data-edit-note]');
  await resume.waitFor();
  assert.equal(await page.locator('.care-nav [data-care="chart"]').getAttribute('aria-current'), 'page');
  assert.equal(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('ehr.noteDraft.')).length), 0);
  assert.equal(await add.count(), 0);
  await resume.click();
  await form.waitFor();
  assert.deepEqual(errors, []);
  assert.equal(await field(1).inputValue(), narrative);
  assert.equal(await field(6).inputValue(), 'Fictional plan');
  assert.equal(await field(4).inputValue(), '', 'Reopening a saved draft never refills a cleared field');
  assert.equal(await carried.count(), 2);
  assert.equal(await reset.count(), 0, 'No destructive reset on saved entries');
  assert.equal(await setting.inputValue(), medicine);
  assert.equal(await surface(0).locator('strong').innerText(), 'Fictional complaint');
  assert.equal(await surface(1).locator('li').count(), 42);
  await preview.click();
  await page.locator('[data-note-save-final]').click();
  await form.waitFor({ state: 'detached' });
  await page.locator('.care-nav [data-care="chart"]').click();
  await page.locator('#chart-illness-history summary').click();
  assert.match(await page.locator('#chart-illness-history').innerText(), /Fictional visit/);
  assert.equal(await add.count(), 0);
  assert.equal(await resume.count(), 0);
  const histories = page.locator('#chart-illness-history [data-note]');
  assert.equal(await histories.count(), language === 'et' ? 2 : 1);
  assert.match(await histories.first().innerText(), language === 'et' ? /Osakonna anamnees · Sisehaigused/ : /Ward history · Internal medicine/);
  await histories.first().click();
  const sections = dialog.locator('.note-source-body .note-sections section');
  const headings = language === 'et' ? ['Kaebused', 'Haiguse anamnees'] : ['Complaints', 'History of present illness'];
  assert.deepEqual((await sections.locator('h3').allInnerTexts()).slice(0, 2), headings);
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const title = await sections.first().locator('h3').boundingBox(), text = await sections.first().locator('.rich-text').boundingBox();
    assert.ok(width === 390 ? text.y > title.y : text.x > title.x + 100, 'Section names sit beside the text, or above it on a phone');
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await dialog.screenshot({ path: 'artifacts/history-entry-' + language + '-' + width + '.png' });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await dialog.locator('.history-saved-comparison summary').click();
  assert.match(await dialog.locator('.history-saved-comparison').innerText(), /Fictional/);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  if (language === 'et') {
    await histories.last().click();
    await dialog.locator('.note-source-body').waitFor();
    assert.match(await dialog.innerText(), /Täna hommikul/);
    assert.doesNotMatch(await dialog.innerText(), /Fictional visit/);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  }
  await page.locator('.care-nav [data-care="documentation"]').click();
  await page.locator('.document-body .note-sections').first().waitFor();
  assert.deepEqual((await page.locator('.document-body .note-sections').first().locator('h3').allInnerTexts()).slice(0, 2), headings);
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.ok(await page.locator('.documentation-panel').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    const entry = page.locator('.document-entry').filter({ has: page.locator('.note-sections') });
    await entry.last().screenshot({ path: 'artifacts/history-documentation-' + language + '-' + width + '.png' });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('.care-nav [data-care="chart"]').click();
  await page.locator('.chart-actions [data-action="new-document"]').click();
  assert.equal(await form.locator('#note-kind option[value="medical-history"]').evaluate(option => option.disabled), true);
  assert.notEqual(await form.locator('#note-kind').inputValue(), 'medical-history');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await clickChartControl(page.locator('[data-adt="ward-transfer"]').first());
  await dialog.locator('#treating-unit').selectOption('surgery', { force: true });
  await dialog.locator('#adt-reason').fill('New department on the same admission');
  await dialog.locator('button[form="adt-transfer-form"]').click();
  await dialog.waitFor({ state: 'hidden' });
  await add.click();
  await form.waitFor();
  assert.equal(await field(1).inputValue(), narrative, 'The next new history starts from the most recent signed account');
  assert.equal(await field(4).inputValue(), '', 'Older accounts do not backfill missing sections');
  assert.equal(await field(6).inputValue(), 'Fictional plan');
  assert.equal(await setting.inputValue(), language === 'et' ? 'Üldkirurgia' : 'General surgery');
  await compare.click();
  assert.equal(await form.locator('.history-preview .history-diff').count(), 0);
  await dialog.locator('[data-history-preview]').click();
  await reset.click();
  await surface(0).fill('Independent entry');
  assert.equal(await reset.isVisible(), false);
  assert.equal(await form.locator('#note-copy-reviewed').count(), 0);
  await page.locator('[data-note-save-draft]').click();
  await form.waitFor({ state: 'detached' });
  await resume.click();
  await form.waitFor();
  assert.equal(await field(0).inputValue(), 'Independent entry');
  assert.equal(await field(1).inputValue(), '');
  assert.equal(await carried.count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS', language, 'visit medical history, long text, navigation, draft and signature');
}
