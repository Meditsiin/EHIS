// Draft, exercise and explicitly publish user-defined forms in a disposable database.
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

const repository = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-form-drafts-browser-'));
assert.equal(path.dirname(directory), path.resolve(tmpdir()));
const screenshots = path.join(repository, '.local-preview', 'form-drafts');
const formName = 'Workflow assessment';
const labels = { number: 'Workflow temperature', choice: 'Workflow category', female: 'Workflow female history', male: 'Workflow male history', adult: 'Workflow adult history', child: 'Workflow child history' };
let server, browser, page, url;
const errors = [], patientWrites = [];

async function startServer() {
  let output = '';
  server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
    cwd: repository,
    env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  server.stderr.on('data', chunk => { output += chunk; });
  url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Form draft test server did not start')), 15000);
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', status => { clearTimeout(timer); reject(new Error('Form test server exited ' + status + ': ' + output)); });
  });
}
async function stopServer() {
  if (server && server.exitCode === null && server.signalCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
}

try {
  await startServer();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  await mkdir(screenshots, { recursive: true });
  const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(() => { if (location.protocol === 'http:' && !localStorage.getItem('ehis.language')) localStorage.setItem('ehis.language', 'en'); });
  page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/api/ehr/forms/values')) patientWrites.push(request.postDataJSON()); });
  const signedIn = await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } });
  assert.equal(signedIn.status(), 200);
  await page.goto(url + '/');
  await page.locator('.user-menu').waitFor();
  const workspace = async () => {
    const response = await page.request.get(url + '/api/ehr/workspace');
    assert.equal(response.status(), 200);
    return response.json();
  };
  const config = async () => (await workspace()).admin.config;
  const liveFields = async () => (await config()).fields.filter(item => item.form === formName);
  const draftFields = async () => (await config()).fieldDraft.items.filter(item => item.form === formName);
  const close = async () => { if (await page.locator('dialog[open]').count()) { await page.locator('dialog[open] .close-button').click(); await page.locator('dialog[open]').waitFor({ state: 'hidden' }); } };
  async function navigate(selector) {
    await close();
    const target = page.locator(selector);
    if (!await target.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await target.click();
  }
  async function catalogue() {
    await navigate('[data-action="administration"]');
    await page.locator('[data-admin-view="catalogues"]').click();
    const section = page.locator('[data-catalogue-id="fields"]');
    if (await section.getAttribute('open') === null) await section.locator('summary').click();
    return section;
  }
  async function edit() { await (await catalogue()).locator('[data-adm-edit="fields"]').click(); await page.locator('#adm-catalogue').waitFor(); }
  async function dataFields() {
    await navigate('[data-action="administration"]');
    await page.locator('[data-admin-view="fields"]').click();
    return page.locator('.adm-field-definitions');
  }
  async function saveField() {
    await mutate('admin/catalogues/fields', () => page.locator('button[form="adm-field-editor"]').click());
    await page.locator('#adm-field-editor').waitFor({ state: 'hidden' });
  }
  async function chart() {
    await navigate('.workarea-nav [data-care="patients"]');
    await page.locator('#patient-scope').selectOption('all');
    await page.locator('#patient-search').fill('Maya Bennett');
    await page.locator('[data-patient="DEMO-2048"]').first().click();
    if (await page.locator('#access-form').count()) {
      await page.locator('[name="access-reason"][value="treatment"]').check();
      await page.locator('button[form="access-form"]').click();
      await page.locator('#access-form').waitFor({ state: 'hidden' });
    }
    await page.locator('.care-nav [data-care="chart"]').click();
    await page.locator('.care-nav [data-care="specialties"]').click();
  }
  async function mutate(route, action) {
    const pending = page.waitForResponse(response => response.url().endsWith('/api/ehr/' + route) && response.request().method() === 'POST');
    await action();
    const response = await pending, data = await response.json();
    assert.equal(response.status(), 200, route + ': ' + JSON.stringify(data));
    return data;
  }
  async function saveDraft(label) {
    if (label) await page.locator('#adm-version-label').fill(label);
    assert.match(await page.locator('button[form="adm-catalogue"]').innerText(), /Save draft/);
    await mutate('admin/catalogues/fields', () => page.locator('button[form="adm-catalogue"]').click());
    await page.locator('#adm-catalogue').waitFor({ state: 'hidden' });
  }
  async function fillRow(values) {
    let row;
    for (const candidate of await page.locator('#adm-catalogue tr[data-row]:not([data-id])').all()) {
      if (!await candidate.locator('input[id$="-label"]').inputValue()) { row = candidate; break; }
    }
    assert.ok(row, 'The catalogue editor has an empty row');
    const index = await row.getAttribute('data-row');
    for (const [key, value] of Object.entries(values)) {
      const input = row.locator(`#adm-cat-${index}-${key}`);
      if (await input.evaluate(element => element.tagName === 'SELECT')) await input.selectOption(String(value));
      else await input.fill(String(value));
    }
  }
  async function preview() {
    await (await dataFields()).locator('[data-adm-test="fields"]').click();
    await page.locator('#adm-form-preview').waitFor();
    await page.locator('#adm-preview-form').selectOption(formName);
    await page.locator('#adm-preview-patient').selectOption('DEMO-2048');
  }
  const previewControl = id => page.locator('#adm-form-preview #adm-form-' + id);
  const clinicalControl = id => page.locator('#adm-form #adm-form-' + id);
  const checkPreview = () => page.locator('button[form="adm-form-preview"], #adm-form-preview button[type="submit"]').first().click();
  async function previewAge(age) { await page.locator('#adm-preview-age').fill(String(age)); await page.locator('#adm-preview-age').press('Tab'); }
  async function reviewPublicationRules() {
    const rules = page.locator('.adm-publish-rules');
    assert.equal(await rules.getAttribute('open'), null, 'Publication rules start collapsed');
    await rules.locator('summary').click();
    const row = rules.locator('tbody tr').filter({ hasText: labels.number }), definition = (await draftFields()).find(item => item.label === labels.number);
    assert.equal(await row.locator('td').count(), 9, 'Publication review includes terminology codes and all rule columns');
    assert.equal((await row.locator('td').nth(5).innerText()).trim(), String(definition.min), 'Publication review shows the saved draft minimum');
    assert.equal((await row.locator('td').nth(6).innerText()).trim(), String(definition.max));
    assert.ok((await row.innerText()).includes('LOINC|8310-5'));
  }
  async function publish() {
    await (await dataFields()).locator('[data-adm-publish="fields"]').click();
    await page.locator('#adm-publish').waitFor();
    await reviewPublicationRules();
    await mutate('admin/catalogues/fields/publish', () => page.locator('button[form="adm-publish"], #adm-publish button[type="submit"]').first().click());
    await page.locator('#adm-publish').waitFor({ state: 'hidden' });
  }
  const fits = async label => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, label + ' has no page overflow');
    assert.equal(await page.locator('.panel:has(.adm-catalogue), .adm-field-definitions').evaluate(element => element.scrollWidth <= element.clientWidth + 1), true, label + ' fits its panel');
    if (await page.locator('dialog[open]').count()) assert.equal(await page.locator('dialog[open]').evaluate(element => element.scrollWidth <= element.clientWidth + 1), true, label + ' has no dialog overflow');
  };
  const screenshot = async name => { await fits(name); await page.screenshot({ path: path.join(screenshots, name + '.png'), animations: 'disabled' }); };
  const initial = await config(), initialWorkspace = await workspace(), originalValues = initialWorkspace.admin.formValues;
  const originalPatient = initialWorkspace.records.find(item => item.patient.id === 'DEMO-2048').patient;

  // Saving definitions stages them; none reaches the patient chart until the explicit publish step.
  const definitionsPanel = await dataFields();
  await definitionsPanel.locator('[data-adm-field=""]').click();
  await page.locator('#adm-cat-0-label').fill(labels.number);
  await page.locator('#adm-cat-0-form').selectOption('Admission anamnesis');
  assert.equal(await page.locator('#adm-new-form').isVisible(), false);
  await page.locator('#adm-cat-0-form').selectOption('');
  await page.locator('#adm-new-form').fill(formName);
  await page.locator('#adm-cat-0-type').selectOption('Number');
  await page.locator('#adm-cat-0-required').selectOption('Yes');
  await page.locator('#adm-cat-0-min').fill('30');
  await page.locator('#adm-cat-0-max').fill('29');
  await page.locator('#adm-cat-0-code').fill('LOINC|8310-5');
  await page.locator('button[form="adm-field-editor"]').click();
  await page.locator('#dialog-error:not([hidden])').waitFor();
  assert.equal((await config()).fieldDraft, null);
  await page.locator('#adm-cat-0-max').fill('43');
  await saveField();
  assert.ok((await definitionsPanel.innerText()).includes(labels.number));
  assert.ok(!(await page.locator('#adm-field').innerText()).includes(labels.number), 'Statistics exclude draft fields');
  await definitionsPanel.locator('[data-adm-edit="fields"]').click();
  await fillRow({ label: labels.choice, form: formName, type: 'Choice', options: 'Low; High', required: 'Yes', shownWhen: 'Always' });
  await saveDraft('Workflow draft v1');
  assert.equal((await config()).versions.fields, initial.versions.fields);
  assert.deepEqual(await liveFields(), []);
  await edit();
  await fillRow({ label: labels.female, form: formName, type: 'Text', required: 'No', shownWhen: 'Female patients' });
  await fillRow({ label: labels.male, form: formName, type: 'Text', required: 'No', shownWhen: 'Male patients' });
  await saveDraft();
  await edit();
  await fillRow({ label: labels.adult, form: formName, type: 'Text', required: 'No', shownWhen: 'Adults (18+)' });
  await fillRow({ label: labels.child, form: formName, type: 'Text', required: 'No', shownWhen: 'Children (under 18)' });
  await saveDraft('Workflow draft v1');
  const definitions = await draftFields();
  assert.equal(definitions.length, 6);
  const id = key => definitions.find(item => item.label === labels[key]).id;
  await chart();
  assert.equal(await page.locator(`[data-adm-form="${formName}"]`).count(), 0, 'Draft form is absent from patient chart');

  await preview();
  assert.equal(await previewControl(id('female')).count(), 1);
  assert.equal(await previewControl(id('male')).count(), 0);
  assert.equal(await previewControl(id('adult')).count(), 1);
  assert.equal(await previewControl(id('child')).count(), 0);
  assert.ok((await page.locator('#adm-form-preview').innerText()).includes('LOINC|8310-5'));
  assert.deepEqual(await previewControl(id('choice')).locator('option').evaluateAll(options => options.map(option => option.value)), ['', 'Low', 'High']);
  await checkPreview();
  await page.locator('#dialog-error:not([hidden])').waitFor();
  assert.ok((await page.locator('#dialog-error').innerText()).includes(labels.number), 'Preview enforces required fields');
  await previewControl(id('number')).fill('99');
  await previewControl(id('choice')).selectOption('Low');
  await checkPreview();
  await page.locator('#dialog-error:not([hidden])').waitFor();
  assert.match(await page.locator('#dialog-error').innerText(), /30.*43/);
  assert.equal(await previewControl(id('number')).inputValue(), '99', 'A refused test keeps the entered value');
  await previewControl(id('number')).fill('36.7');
  await checkPreview();
  await page.locator('#adm-preview-result:not([hidden])').waitFor();
  await screenshot('preview-valid-en-desktop');
  assert.deepEqual((await workspace()).admin.formValues, originalValues, 'Testing a valid form never saves patient data');
  assert.deepEqual(patientWrites, [], 'Preview never calls the patient form save endpoint');
  await page.locator('#adm-preview-sex').selectOption('Male');
  assert.equal(await previewControl(id('female')).count(), 0);
  assert.equal(await previewControl(id('male')).count(), 1);
  assert.equal(await previewControl(id('number')).inputValue(), '', 'Changing preview demographics clears test values');
  assert.equal(await page.locator('#adm-preview-result').isVisible(), false);
  await page.locator('#adm-preview-sex').selectOption('Unknown');
  assert.equal(await previewControl(id('female')).count(), 0, 'Unknown sex hides female-specific fields');
  assert.equal(await previewControl(id('male')).count(), 0, 'Unknown sex hides male-specific fields');
  await previewAge(12);
  assert.equal(await previewControl(id('adult')).count(), 0);
  assert.equal(await previewControl(id('child')).count(), 1);
  await page.locator('#adm-preview-patient').selectOption('DEMO-2051');
  assert.equal(await page.locator('#adm-preview-sex').inputValue(), 'Male', 'Selecting a patient resets preview sex from that patient');
  assert.ok(Number(await page.locator('#adm-preview-age').inputValue()) >= 18, 'Selecting a patient resets preview age from that patient');
  await screenshot('preview-en-desktop');
  const afterPreview = await workspace();
  assert.deepEqual(afterPreview.admin.formValues, originalValues);
  assert.deepEqual(afterPreview.records.find(item => item.patient.id === 'DEMO-2048').patient, originalPatient, 'Preview demographics do not alter the patient record');
  assert.deepEqual(patientWrites, [], 'Changing preview demographics never saves patient form values');
  await close();

  // Persisted drafts survive a server restart and reopen in the editor without becoming live.
  const beforeRestart = await config();
  await stopServer();
  await startServer();
  await page.goto(url + '/');
  await page.locator('.user-menu').waitFor();
  assert.deepEqual((await config()).fieldDraft, beforeRestart.fieldDraft, 'Draft survives restarting the local server');
  assert.equal((await config()).fieldDraftVersion, beforeRestart.fieldDraftVersion);
  await edit();
  assert.equal(await page.locator(`#adm-catalogue tr[data-id="${id('number')}"] input[id$="-min"]`).inputValue(), '30');
  await screenshot('editor-reopened-en-desktop');
  await close();
  await (await catalogue()).locator('[data-adm-publish="fields"]').click();
  await page.locator('#adm-publish').waitFor();
  assert.equal((await config()).versions.fields, initial.versions.fields, 'Opening publish review does not publish');
  await close();
  await publish();
  const firstPublished = await config();
  assert.equal(firstPublished.versions.fields, initial.versions.fields + 1);
  assert.equal(firstPublished.fieldDraft, null);
  assert.equal((await liveFields()).length, 6);

  await chart();
  await clickChartControl(page.locator(`[data-adm-form="${formName}"]`));
  await clinicalControl(id('number')).fill('36.7');
  await page.locator('button[form="adm-form"]').click();
  await page.locator('#dialog-error:not([hidden])').waitFor();
  assert.ok((await page.locator('#dialog-error').innerText()).includes(labels.choice), 'Published form enforces required choices');
  await clinicalControl(id('choice')).selectOption('Low');
  await clinicalControl(id('number')).fill('99');
  await page.locator('button[form="adm-form"]').click();
  await page.locator('#dialog-error').filter({ hasText: /30.*43/ }).waitFor();
  await clinicalControl(id('number')).fill('36.7');
  await mutate('forms/values', () => page.locator('button[form="adm-form"]').click());
  await page.locator('#adm-form').waitFor({ state: 'hidden' });
  assert.ok((await workspace()).admin.formValues.some(item => item.fieldId === id('number') && item.value === 36.7));

  // Editing a published form changes its draft; the clinical rule changes only when that draft is published.
  await (await dataFields()).locator(`[data-adm-field="${id('number')}"]`).click();
  assert.equal(await page.locator('#adm-cat-0-label').inputValue(), labels.number);
  await page.locator('#adm-cat-0-min').fill('35');
  await page.locator('#adm-version-label').fill('Workflow draft v2');
  await saveField();
  assert.deepEqual((await config()).fieldDraft.items, firstPublished.fields.map(item => item.id === id('number') ? { ...item, min: 35 } : item));
  assert.equal((await liveFields()).find(item => item.id === id('number')).min, 30);
  assert.equal((await draftFields()).find(item => item.id === id('number')).min, 35);
  await chart();
  await clickChartControl(page.locator(`[data-adm-form="${formName}"]`));
  assert.equal(await clinicalControl(id('number')).getAttribute('min'), '30');
  await clinicalControl(id('number')).fill('34');
  await mutate('forms/values', () => page.locator('button[form="adm-form"]').click());
  await page.locator('#adm-form').waitFor({ state: 'hidden' });
  await publish();
  await chart();
  await clickChartControl(page.locator(`[data-adm-form="${formName}"]`));
  assert.equal(await clinicalControl(id('number')).getAttribute('min'), '35');
  await clinicalControl(id('number')).fill('33');
  await page.locator('button[form="adm-form"]').click();
  await page.locator('#dialog-error:not([hidden])').waitFor();
  assert.match(await page.locator('#dialog-error').innerText(), /35.*43/);
  await clinicalControl(id('number')).fill('37');
  await mutate('forms/values', () => page.locator('button[form="adm-form"]').click());
  await page.locator('#adm-form').waitFor({ state: 'hidden' });

  await (await dataFields()).locator('[popovertarget]').click();
  await definitionsPanel.locator('[data-adm-versions="fields"]').click();
  await mutate('admin/catalogues/fields/restore', () => page.locator(`[data-adm-restore="${firstPublished.versions.fields}"]`).click());
  await page.locator('#adm-versions').waitFor({ state: 'hidden' });
  assert.equal((await liveFields()).find(item => item.id === id('number')).min, 35, 'Restoring history leaves the published form intact');
  assert.equal((await draftFields()).find(item => item.id === id('number')).min, 30, 'Restoring history stages the older form as a draft');

  const beforeImport = await config(), valuesBeforeImport = (await workspace()).admin.formValues;
  await definitionsPanel.locator('[popovertarget]').click();
  await definitionsPanel.locator('[data-adm-import="fields"]').click();
  await page.locator('#adm-import-text').fill(JSON.stringify([{ label: 'Workflow imported note', form: formName, type: 'Text', options: '', required: 'No', min: '', max: '', shownWhen: 'Always', code: '' }]));
  await page.locator('[data-adm-preview]').click();
  assert.ok((await page.locator('#adm-import-preview').innerText()).includes('Workflow imported note'));
  await mutate('admin/catalogues/fields', () => page.locator('button[form="adm-import"]').click());
  await page.locator('#adm-import').waitFor({ state: 'hidden' });
  const afterImport = await config();
  assert.deepEqual(afterImport.fields, beforeImport.fields, 'Import leaves the live form definitions intact');
  assert.equal(afterImport.versions.fields, beforeImport.versions.fields);
  assert.ok(afterImport.fieldDraftVersion > beforeImport.fieldDraftVersion, 'Import saves a new draft revision');
  assert.ok(afterImport.fieldDraft.items.some(item => item.label === 'Workflow imported note'));
  assert.equal(afterImport.fieldDraft.items.find(item => item.id === id('number')).min, 30, 'Import merges into the saved draft');
  assert.deepEqual((await workspace()).admin.formValues, valuesBeforeImport, 'Import does not alter saved patient values');

  // The staged editor, preview and publication review fit both supported languages and phone screens.
  for (const language of ['en', 'et']) {
    await close();
    await page.locator('.user-menu').click();
    await page.locator('#profile-language').selectOption(language);
    assert.equal(await page.locator('html').getAttribute('lang'), language);
    await close();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      const size = width === 390 ? 'mobile' : 'desktop';
      await dataFields();
      await screenshot(`fields-${language}-${size}`);
      await definitionsPanel.locator('[data-adm-field="fld-smoking"]').click();
      assert.equal(await page.locator('#adm-cat-0-form-search').inputValue(), language === 'et' ? 'Vastuvõtu anamnees' : 'Admission anamnesis');
      assert.equal(await page.locator('#adm-cat-0-form').inputValue(), 'Admission anamnesis');
      await close();
      await definitionsPanel.locator(`[data-adm-field="${id('number')}"]`).click();
      assert.equal(await page.locator('#adm-cat-0-min').inputValue(), '30', 'Opens the restored draft, not the live definition');
      await screenshot(`field-editor-${language}-${size}`);
      await close();
      await edit();
      await screenshot(`editor-${language}-${size}`);
      await close();
      await preview();
      await screenshot(`preview-${language}-${size}`);
      await close();
      await (await catalogue()).locator('[data-adm-publish="fields"]').click();
      await reviewPublicationRules();
      await screenshot(`publish-${language}-${size}`);
      await close();
    }
  }
  assert.deepEqual(errors, [], 'No form draft browser script errors');
  console.log('User-defined forms: saved drafts, restart persistence, safe demographic preview and validation, explicit publication, clinical rules, staged edits/import/restoration, English/Estonian desktop/mobile passed.');
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(screenshots, 'failure.png'), fullPage: true }).catch(() => null);
  throw error;
} finally {
  await browser?.close();
  await stopServer();
  await removeTestSite(directory);
}
