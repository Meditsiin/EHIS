// Research, privacy, configuration and downtime review in a disposable database.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { findPatient, revealChartControl, selectStaff, selectOnlyChoice, openAdminView } from './browser-ehr-controls.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-configuration-ui-'));
const destination = path.join(root, '.local-data/clinical-review');
await mkdir(destination, { recursive: true });
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: root, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let output = '', browser, page, actions = 0;
const results = [], errors = [], timings = [];
server.stderr.on('data', chunk => { output += chunk; });
async function check(ids, name, run) {
  if (process.env.EHR_UI_TASKS && !ids.some(id => process.env.EHR_UI_TASKS.split(',').includes(String(id)))) return;
  const before = actions;
  try { await run(); results.push({ ids, name, ui: 'OK', actions: actions - before }); console.log(name + ': PASS'); }
  catch (error) { results.push({ ids, name, ui: 'BLOCKED', actions: actions - before, error: error.message }); await page?.screenshot({ path: path.join(destination, 'ui-I-failure.png') }); throw error; }
}
const click = async target => {
  await revealChartControl(target, () => actions++);
  await target.click(); actions++;
};
const fill = async (target, value) => { await target.fill(String(value)); actions++; };
const select = async (target, value) => { await target.selectOption(value); actions++; };
const close = async () => { if (await page.locator('dialog[open]').count()) await click(page.locator('dialog[open] .close-button')); };
async function timed(name, run) { const start = performance.now(); await run(); timings.push({ name, ms: Math.round(performance.now() - start) }); }
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 15000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('error', reject);
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  async function staff(user, mobile = false, method = 'password') {
    const context = await browser.newContext({ locale: 'et-EE', timezoneId: 'Europe/Tallinn', viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 } });
    await context.addInitScript(() => localStorage.setItem('ehis.language', 'et'));
    const view = await context.newPage(); view.setDefaultTimeout(10000); view.on('pageerror', error => errors.push(error.message));
    await view.goto(url + '/');
    await click(view.locator(`[data-signin-method="${method}"]`));
    await click(view.locator(`.signin-accounts [data-user="${user}"]`));
    await timed('Sign in to first view (' + method + ')', async () => {
      if (['smart-id', 'mobile-id'].includes(method)) {
        if (method === 'mobile-id') await fill(view.locator('#signin-phone'), '+37255550000');
        await click(view.locator('#signin-submit'));
        await view.locator('[data-phone-confirm]').waitFor(); assert.match(await view.locator('#signin-second').innerText(), /Kontrollkood: [0-9]{4}/);
        await click(view.locator('[data-phone-confirm]'));
      } else await click(view.locator('#signin-submit'));
      await view.locator('.user-menu').waitFor();
    });
    return view;
  }
  page = await staff('demo-andres');
  const workspace = async (view = page) => (await view.request.get(url + '/api/ehr/workspace')).json();
  async function post(route, data, method = 'POST') { const response = await page.request.fetch(url + '/api/ehr' + route, { method, data, headers: { 'X-Demo-Role': 'clinician' } }); assert.equal(response.status(), 200, await response.text()); return response.json(); }
  async function navigation(selector) {
    await close(); await page.locator('.user-menu').waitFor();
    const target = page.locator(selector);
    if (!await target.isVisible()) await click(page.locator('[data-action="open-sidebar"]'));
    await click(target);
  }
  async function chart(id = 'DEMO-2048') {
    await navigation('.workarea-nav [data-care="patients"]'); await findPatient(page, id, () => actions++);
  }
  async function admin(tab = 'catalogues') { await navigation('[data-action="administration"]'); await openAdminView(page, tab); }
  async function catalogue(key) { await admin(); const detail = page.locator(`[data-catalogue-id="${key}"]`); if (!await detail.locator('[data-adm-edit]').isVisible()) await click(detail.locator('summary')); await click(detail.locator('[data-adm-edit]')); }
  async function publishFields() {
    await admin(); const detail = page.locator('[data-catalogue-id="fields"]');
    if (!await detail.locator('[data-adm-publish]').isVisible()) await click(detail.locator('summary'));
    await click(detail.locator('[data-adm-publish]')); await submit('adm-publish');
  }
  async function submit(id) { await click(page.locator(`button[form="${id}"]`)); await page.locator(`#${id}`).waitFor({ state: 'hidden' }); }
  async function appendRow(values) {
    const row = page.locator('#adm-catalogue tr[data-row]:not([data-id])').first(), index = await row.getAttribute('data-row');
    for (const [key, value] of Object.entries(values)) {
      const id = `adm-cat-${index}-${key}`, input = row.locator('#' + id);
      if (key === 'staff') { await selectStaff(page, id, value); actions += 2; }
      else if (await input.evaluate(element => element.tagName === 'SELECT')) await select(input, value);
      else await fill(input, value);
    }
  }
  await check([184, 186], 'Patient search, overview, order, entry and medication view are timed in the browser', async () => {
    await navigation('.workarea-nav [data-care="patients"]'); await click(page.locator('[data-patient-scope="all"]'));
    await timed('Patient search', async () => { await fill(page.locator('#patient-search'), '99000002048'); await page.locator('[data-patient="DEMO-2048"]').first().waitFor(); });
    await timed('Open overview', async () => { await click(page.locator('[data-patient="DEMO-2048"]').first()); await page.locator('.care-nav').waitFor(); });
    await click(page.locator('.care-nav [data-care="lab"]'));
    await timed('Place laboratory order', async () => { await click(page.locator('[data-order="renal"]')); await click(page.locator('[data-action="confirm-order"]')); await page.locator('#draft-components').waitFor({ state: 'hidden' }); });
    await click(page.locator('.care-nav [data-care="documentation"]')); await click(page.locator('[data-action="new-document"]').first());
    await fill(page.locator('.rich-text-editor:has(#note-body) .rich-text-surface'), 'Configuration review entry.');
    await timed('Save documentation entry', () => submit('note-form'));
    await timed('Open medication page', async () => { await click(page.locator('.care-nav [data-care="medications"]')); await page.locator('[data-action="new-prescription"]').waitFor(); });
    await page.setViewportSize({ width: 390, height: 844 });
    await click(page.locator('.care-nav [data-care="documentation"]')); await page.locator('#workspace').getByText('Configuration review entry').first().waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.setViewportSize({ width: 1440, height: 1000 });
  });
  await check([174], 'A new consent is signed on a tablet and a scanned paper copy is retained', async () => {
    await catalogue('order-forms'); await appendRow({ label: 'Review procedure consent', kind: 'Consent', text: 'I, {patient}, consent to the explained review procedure', signer: 'Patient' }); await submit('adm-catalogue');
    const template = (await workspace()).orderConfig.forms.find(item => item.label === 'Review procedure consent');
    await chart(); await page.setViewportSize({ width: 768, height: 1024 }); await click(page.locator('[data-orders="forms"]').first()); await click(page.locator(`[data-form-new="${template.id}"]`));
    const canvas = page.locator('#form-signature'), box = await canvas.boundingBox(); await page.mouse.move(box.x + 20, box.y + 35); await page.mouse.down(); await page.mouse.move(box.x + 70, box.y + 75); await page.mouse.move(box.x + 150, box.y + 30); await page.mouse.up(); actions += 5;
    const signature = await canvas.evaluate(element => element.toDataURL()); await submit('form-fill');
    assert.ok((await workspace()).patientForms.at(-1).signature);
    await click(page.locator('[data-orders="forms"]').first()); await click(page.locator(`[data-form-new="${template.id}"]`));
    await page.locator('#form-scan').setInputFiles({ name: 'signed-consent.png', mimeType: 'image/png', buffer: Buffer.from(signature.split(',')[1], 'base64') }); actions++;
    await submit('form-fill'); const saved = (await workspace()).patientForms.at(-1); assert.ok(saved.scan);
    await click(page.locator('[data-orders="forms"]').first()); await click(page.locator(`[data-form-view="${saved.id}"]`));
    await page.evaluate(() => { window.printCount = 0; window.print = () => window.printCount++; }); await click(page.locator('[data-print-dialog]')); assert.equal(await page.evaluate(() => window.printCount), 1); await close();
    await page.setViewportSize({ width: 1440, height: 1000 });
  });
  await check([174], 'Preparation leaflet is attached to the placed order and queued locally', async () => {
    const order = (await workspace()).orders.at(-1); await click(page.locator('[data-orders="list"]').first()); await click(page.locator(`[data-order-detail="laboratory|${order.id}"]`));
    await click(page.locator('[data-order-guide]')); const template = (await workspace()).orderConfig.forms.find(item => item.kind === 'Leaflet');
    await select(page.locator('#order-guide-template'), template.id); await submit('order-guide-form');
    const message = (await workspace()).outbox.at(-1); assert.equal(message.orderId, order.id); assert.equal(message.status, 'Not sent (demo)');
    assert.match(await page.locator('dialog[open]').innerText(), /Maya Bennett/); assert.ok((await page.locator('dialog[open]').innerText()).includes(message.to)); await close();
  });
  await check([176], 'Administrator publishes coded number, choice and date fields, then validates and fills the form', async () => {
    await catalogue('fields');
    await appendRow({ label: 'Review temperature', form: 'Review nurse assessment', type: 'Number', required: 'Yes', min: '30', max: '43', shownWhen: 'Always', code: 'LOINC|8310-5' });
    // Saving makes the next empty editor row available without inventing a separate builder.
    await fill(page.locator('#adm-version-label'), 'Review assessment v1'); await submit('adm-catalogue');
    await catalogue('fields'); await appendRow({ label: 'Review category', form: 'Review nurse assessment', type: 'Choice', options: 'Low; High', required: 'Yes', shownWhen: 'Always' }); await submit('adm-catalogue');
    await catalogue('fields'); await appendRow({ label: 'Review date', form: 'Review nurse assessment', type: 'Date', required: 'Yes', shownWhen: 'Always' }); await submit('adm-catalogue');
    await publishFields();
    const fields = (await workspace()).admin.config.fields.filter(item => item.form === 'Review nurse assessment'); assert.equal(fields.length, 3);
    await chart(); await click(page.locator('.care-nav [data-care="specialties"]')); await click(page.locator('[data-adm-form="Review nurse assessment"]'));
    const byLabel = label => fields.find(item => item.label === label);
    await fill(page.locator('#adm-form-' + byLabel('Review temperature').id), '99'); await select(page.locator('#adm-form-' + byLabel('Review category').id), 'Low'); await fill(page.locator('#adm-form-' + byLabel('Review date').id), '2026-12-04');
    await click(page.locator('button[form="adm-form"]')); await page.locator('#dialog-error:not([hidden])').waitFor(); assert.ok((await page.locator('#dialog-error').innerText()).length > 15);
    await fill(page.locator('#adm-form-' + byLabel('Review temperature').id), '36,7'); await submit('adm-form');
    assert.equal((await workspace()).admin.formValues.find(item => item.fieldId === byLabel('Review temperature').id).value, 36.7);
  });
  await check([168, 169], 'Study enrolment shows contact and restrictions; treatment and the built-in EF field select the candidate cohort', async () => {
    const ef = (await workspace()).admin.config.fields.find(item => item.id === 'fld-ef');
    assert.ok(ef, 'EF is available without an administrator creating a custom field');
    await chart(); await click(page.locator('.care-nav [data-care="specialties"]')); await click(page.locator('[data-adm-form="Echocardiography"]')); await fill(page.locator('#adm-form-' + ef.id), '35'); await submit('adm-form');
    await click(page.locator('.care-nav [data-care="specialties"]')); await click(page.locator('[data-spc-hub="research"]')); await click(page.locator('[data-spc-new="studyEnrolment"]'));
    await select(page.locator('#spc-studyId'), 'HEART-EE'); await select(page.locator('#spc-arm'), 'Blinded'); await fill(page.locator('#spc-consentDate'), '2026-12-03'); await fill(page.locator('#spc-subjectId'), 'UI-I168'); await submit('spc-form');
    const entry = (await workspace()).records.find(item => item.patient.id === 'DEMO-2048').specialties.find(item => item.values.subjectId === 'UI-I168');
    await click(page.locator(`#workspace [data-spc-record="${entry.id}"]`)); await click(page.locator('[data-spc-status="Enrolled"]')); await page.locator('[data-spc-status="Enrolled"]').waitFor({ state: 'hidden' });
    const detail = await page.locator('dialog[open]').innerText(); assert.match(detail, /HEART-EE/); assert.ok(detail.includes('+000 5550 0900')); await close();
    await click(page.locator('.care-nav [data-care="specialties"]')); await click(page.locator('[data-spc-hub="research"]')); await click(page.locator('[data-spc-studies]'));
    await fill(page.locator('#spc-q-include'), ''); await fill(page.locator('#spc-q-exclude'), ''); await select(page.locator('#spc-q-test'), ''); await fill(page.locator('#spc-q-medication'), 'amlodipine'); await select(page.locator('#spc-q-field'), ef.id); await select(page.locator('#spc-q-field-op'), '<='); await fill(page.locator('#spc-q-field-value'), '40'); await click(page.locator('#spc-search-form [type="submit"]'));
    await page.locator('dialog table').last().getByText(/Väljutusfraktsioon \(EF, %\) 35/).waitFor();
    const cohort = await page.locator('dialog table').last().innerText(); assert.match(cohort, /Maya Bennett/); assert.match(cohort, /Väljutusfraktsioon \(EF, %\) 35/); assert.doesNotMatch(cohort, /Leo Anders/);
    const downloaded = page.waitForEvent('download'); await click(page.locator('[data-spc-candidates-csv]')); const csv = await downloaded, stream = await csv.createReadStream(), chunks = []; for await (const chunk of stream) chunks.push(chunk);
    const exported = Buffer.concat(chunks).toString('utf8'); assert.match(exported, /Väljutusfraktsioon \(EF, %\)/); assert.match(exported, /Maya Bennett/); assert.match(exported, /35/); assert.doesNotMatch(exported, /Leo Anders/); await close();
    await click(page.locator('.care-nav [data-care="medications"]')); await click(page.locator('[data-action="new-prescription"]')); await fill(page.locator('#rx-search'), 'ibuprofen'); await click(page.locator('[data-rx-pick="ibuprofen"]')); assert.match(await page.locator('dialog[open]').innerText(), /HEART-EE/); await close();
  });
  await check([177], 'An administrator creates a medication and nursing kit; its required study field reaches the doctor workflow', async () => {
    await catalogue('order-medicationOrders'); await appendRow({ label: 'Review standard antiemetic', drugId: 'ondansetron', dose: '4 mg', route: 'Oral', frequency: 'Every 8 hours as needed' }); await submit('adm-catalogue');
    await catalogue('order-fields'); await appendRow({ label: 'Review clinical question', form: 'ECG', type: 'Text', required: 'Yes' }); await submit('adm-catalogue');
    await catalogue('order-sets'); await appendRow({ label: 'Review symptom-care kit', items: 'Review standard antiemetic; Post-procedure puncture site checks; ECG', dayOffset: '0', bedNights: '0', ward: 'None' }); await submit('adm-catalogue');
    const data = await workspace(), set = data.orderConfig.sets.find(item => item.label === 'Review symptom-care kit'), ecg = data.orderConfig.services.find(item => item.label === 'ECG');
    await chart('DEMO-2051'); await click(page.locator('[data-orders="new"]').first()); await click(page.locator('[data-order-section="sets"]')); await click(page.locator(`[data-order-set="${set.id}"]`));
    await selectStaff(page, 'set-nurse', 'demo-jaana'); await fill(page.locator('#set-start'), '2026-12-04');
    const question = page.locator(`[data-study-prefix="set-${ecg.id}"]`).last();
    await click(page.locator('button[form="set-form"]')); assert.equal(await page.locator('#set-form').count(), 1); assert.equal((await workspace()).tasks.length, data.tasks.length, 'Required field blocks partial kit creation');
    await page.locator('[name="set-item"][value="ECG"]').uncheck(); actions++; assert.equal(await question.isDisabled(), true); await page.locator('[name="set-item"][value="ECG"]').check(); actions++;
    await fill(question, 'Review symptoms before planned treatment'); await submit('set-form');
    const after = await workspace(); assert.ok(after.records.find(item => item.patient.id === 'DEMO-2051').medications.some(item => item.drugId === 'ondansetron')); assert.equal(after.tasks.filter(item => item.patientId === 'DEMO-2051' && item.label.startsWith('Post-procedure puncture site checks (')).length, 6);
    assert.equal(after.serviceOrders.findLast(item => item.serviceId === ecg.id).fields['Review clinical question'], 'Review symptoms before planned treatment');
  });
  await check([178, 175], 'Study-monitor role has a directory group and revocation reaches existing and new sessions', async () => {
    await admin('roles'); await click(page.locator('[data-role-edit=""]')); await fill(page.locator('#role-id'), 'review-monitor'); await fill(page.locator('#role-label'), 'Review study monitor'); await select(page.locator('#role-based'), 'student'); await fill(page.locator('#role-group'), 'CN=Review-Monitors,OU=Demo'); await page.locator('#role-study-only').check(); await page.locator('[name="role-study"][value="HEART-EE"]').check(); actions += 2; await submit('role-form');
    await admin('staff'); await fill(page.locator('#admin-user-search'), 'demo-kai'); await click(page.locator('[data-admin-user="demo-kai"]')); await click(page.locator('[data-admin-edit="access:roles"]')); await selectOnlyChoice(page, 'admin-field-value', 'review-monitor', () => actions++); await click(page.locator('#admin-field-form [type="submit"]')); await page.locator('#admin-field-form').waitFor({ state: 'hidden' });
    await click(page.locator('[data-admin-edit="access:grants"]')); await selectOnlyChoice(page, 'admin-field-value', 'diagnose', () => actions++); await click(page.locator('#admin-field-form [type="submit"]')); await page.locator('#admin-field-form').waitFor({ state: 'hidden' });
    const monitor = await staff('demo-kai'); let data = await workspace(monitor); assert.ok(data.records.find(item => item.patient.id === 'DEMO-2051').restricted !== true); assert.equal(data.records.find(item => item.patient.id === 'DEMO-2062').restricted, true);
    await admin('roles'); await click(page.locator('[data-role-edit="review-monitor"]')); await page.locator('[name="role-study"][value="HEART-EE"]').uncheck(); actions++; await submit('role-form');
    assert.equal((await workspace(monitor)).records.find(item => item.patient.id === 'DEMO-2051').restricted, true);
    const fresh = await staff('demo-kai'); assert.equal((await workspace(fresh)).records.find(item => item.patient.id === 'DEMO-2051').restricted, true); await fresh.context().close(); await monitor.context().close();
  });
  await check([172], 'A colleague opens a consultation through temporary access and the access log names the grant', async () => {
    await chart('DEMO-2062'); await page.locator('#access-form').waitFor(); await page.locator('[name="access-reason"][value="consultation"]').check(); actions++; await fill(page.locator('#access-detail'), 'Specialist consultation requested for this visit'); await submit('access-form');
    await post('/admin/users/demo-piret', { role: 'nurse', admin: false, headOf: null, wardId: '3a' }, 'PUT');
    const colleague = await staff('demo-piret'); assert.equal((await workspace(colleague)).records.find(item => item.patient.id === 'DEMO-2048').restricted, true);
    await chart(); await click(page.locator('[data-action="patient-details"]').first()); await click(page.locator('[data-action="grant-access"]')); await fill(page.locator('#grant-user-search'), 'Piret'); await click(page.locator('[data-staff-choice="demo-piret"]')); await fill(page.locator('#grant-hours'), '48'); await fill(page.locator('#grant-reason'), 'Consultation on wound care'); await submit('grant-access-form');
    await colleague.reload(); await colleague.locator('.user-menu').waitFor(); assert.ok((await workspace(colleague)).records.find(item => item.patient.id === 'DEMO-2048').restricted !== true);
    await click(page.locator('[data-action="patient-details"]').first()); await click(page.locator('[data-access-log]')); await page.locator('dialog tbody tr').first().waitFor(); assert.match(await page.locator('dialog[open]').innerText(), /Piret|Consultation on wound care/); await close(); await colleague.context().close();
  });
  await check([179], 'A dated ICD release is published and its catalogue version history remains visible', async () => {
    await catalogue('diagnosisCodes'); const row = page.locator('#adm-catalogue tr[data-id="icd-J18-9"]'), index = await row.getAttribute('data-row');
    await fill(row.locator(`#adm-cat-${index}-validTo`), '2026-12-31');
    await appendRow({ label: 'Pneumonia next release', code: 'J18.9', et: 'Pneumoonia uus demoversioon', release: 'Review 2027', validFrom: '2027-01-01', validTo: '' }); await fill(page.locator('#adm-version-label'), 'ICD subset review release'); await submit('adm-catalogue');
    await admin(); const detail = page.locator('[data-catalogue-id="diagnosisCodes"]'); if (!await detail.locator('[data-adm-versions]').isVisible()) await click(detail.locator('summary')); await click(detail.locator('[data-adm-versions]')); assert.match(await page.locator('dialog[open]').innerText(), /ICD subset review release/); await close();
  });
  await check([181], 'A structural unit with staff, a service with required data and a resource file import are configured', async () => {
    await catalogue('orgUnits'); await appendRow({ label: 'Review department', type: 'Department', parent: 'central', staff: 'demo-siim' }); await submit('adm-catalogue');
    const unit = (await workspace()).admin.config.orgUnits.find(item => item.label === 'Review department'); assert.equal(unit.staff, 'demo-siim');
    await catalogue('services'); await appendRow({ label: 'Review clinical service', kind: 'Procedure', source: 'procedure:review', codes: 'DEMO181; DEMO182', price: '12,5', required: 'Clinical reason' }); await submit('adm-catalogue');
    await admin(); const detail = page.locator('[data-catalogue-id="resources"]'); await click(detail.locator('summary')); await click(detail.locator('[data-adm-import]'));
    const payload = JSON.stringify([{ label: 'Review device', kind: 'Device', unit: unit.id, stock: 1, minimum: 1 }]);
    await page.locator('#adm-import-file').setInputFiles({ name: 'review-resource.json', mimeType: 'application/json', buffer: Buffer.from(payload) }); actions++;
    await click(page.locator('[data-adm-preview]')); await page.locator('#adm-import-preview tbody tr').waitFor(); await submit('adm-import');
    assert.ok((await workspace()).admin.config.resources.some(item => item.label === 'Review device'));
  });
  await check([166, 171, 183, 187], 'Clinical report exports rows or anonymous aggregates and the authorized downtime copy opens offline', async () => {
    await post('/patients/DEMO-2048/encounters/current/discharge', { destination: 'Home', confirmWarnings: true });
    await navigation('[data-ops-module="reports"]'); await click(page.locator('[data-rep-tab="patients"]')); await fill(page.locator('#rep-clinical-diagnosis'), 'K80'); await click(page.locator('[data-rep-query]')); await page.locator('[data-rep-patient="DEMO-2048"]').waitFor();
    const exported = page.waitForEvent('download'); await click(page.locator('[data-rep-export-query]')); assert.equal(JSON.parse(await readFile(await (await exported).path(), 'utf8')).rows[0].patientId, 'DEMO-2048');
    const csvDownload = page.waitForEvent('download'); await click(page.locator('[data-rep-export-csv]')); const csv = await readFile(await (await csvDownload).path(), 'utf8'); assert.match(csv, /DEMO-2048/); assert.match(csv, /K80\.2/);
    await fill(page.locator('#rep-clinical-diagnosis'), ''); await page.locator('#rep-clinical-mine').uncheck(); await page.locator('#rep-clinical-aggregateOnly').check(); actions += 2; await click(page.locator('[data-rep-query]')); await page.getByText('Voodihõive (%)', { exact: true }).waitFor(); assert.equal(await page.locator('[data-rep-patient]').count(), 0);
    const aggregateDownload = page.waitForEvent('download'); await click(page.locator('[data-rep-export-query]')); const aggregate = JSON.parse(await readFile(await (await aggregateDownload).path(), 'utf8')); assert.deepEqual(aggregate.rows, []); assert.ok(aggregate.summary.occupancy.occupiedBedDays > 3); assert.ok(aggregate.summary.occupancy.percent > 0);
    await navigation('[data-ops-module="help"]'); await page.locator('[data-ops-doc]').first().waitFor(); const download = page.waitForEvent('download'); await click(page.locator('[data-ops-downtime]')); const file = path.join(directory, 'offline.html'); await (await download).saveAs(file);
    const offline = await browser.newContext({ offline: true }); const view = await offline.newPage(); await view.goto(pathToFileURL(file).href); const body = await view.locator('body').innerText(); for (const text of ['Kirjutuskaitstud', ...(await workspace()).records.filter(record => !record.restricted).map(record => record.patient.name), 'Katkestusaja paberleht']) assert.ok(body.includes(text), text); assert.equal(await view.locator('script').count(), 0); await offline.close();
  });
  await check([156, 157], 'A provider transfer links cases; a rejected test invoice is corrected under the same ID', async () => {
    await chart('DEMO-2051'); await click(page.locator('.care-nav [data-care="chart"]')); await click(page.locator('[data-adt="provider-transfer"]'));
    await select(page.locator('#adt-provider'), 'lakeside'); await select(page.locator('#adt-ward'), 'Ward 4B'); await select(page.locator('#adt-bed'), '14'); await fill(page.locator('#adt-reason'), 'Partner provider continues the admission'); await submit('adt-provider-form');
    const record = (await workspace()).records.find(item => item.patient.id === 'DEMO-2051'), old = record.encounters.find(item => item.id === 'current'), next = record.encounters.find(item => item.id === old.providerTransferOut.encounterId); assert.equal(next.providerId, 'lakeside'); assert.equal(next.providerTransferIn.encounterId, old.id);
    await click(page.locator('[data-bil-open]').first()); await click(page.locator('[data-bil-invoice]')); await page.locator('#bil-test-channel').check(); actions++; await submit('bil-invoice');
    const rejected = (await workspace()).billing.invoices.at(-1); assert.equal(rejected.status, 'Rejected'); assert.equal(rejected.provider.providerCode, 'DEMO-LAKESIDE');
    await click(page.locator(`[data-bil-show="${rejected.id}"]`)); await page.getByText('Igal arvereal peab olema teenuse kood.', { exact: false }).first().waitFor(); await fill(page.locator('#bil-change-reason'), 'Service code corrected against the active catalogue'); await submit('bil-retry');
    const accepted = (await workspace()).billing.invoices.find(item => item.id === rejected.id); assert.equal(accepted.status, 'Issued'); assert.equal(accepted.attempts.length, 2); assert.equal((await workspace()).billing.invoices.length, 1); assert.ok((await page.locator('dialog[open]').innerText()).includes('DEMO-LAKESIDE')); await close();
  });
  await check([182], 'Laboratory reference ranges are configured and a released result reaches the enabled demo registry', async () => {
    await admin('interfaces');
    // The automatic registry rule only applies to patients who opted into research.
    const portal = await browser.newContext();
    try {
      const session = await portal.request.post(url + '/api/ehr/portal/session', { data: { personalCode: '99000002051' } });
      assert.equal(session.status(), 200);
      const consent = await portal.request.post(url + '/api/ehr/portal/consents', { data: { consents: { research: true } } });
      assert.equal(consent.status(), 200);
    } finally { await portal.close(); }
    const savedRule = page.waitForResponse(response => response.url().endsWith('/admin/interface-rules/lab-registry') && response.request().method() === 'PUT');
    await click(page.locator('[data-ix-rule="lab-registry"]')); assert.equal((await savedRule).status(), 200);
    // the laboratory lead changes laboratory catalogues; an administrator grants the right.
    await post('/admin/users/demo-anneli', { roles: ['laboratory'], admin: false, headOf: null, grants: ['manageLabCatalogues'], revokes: [], idleMinutes: null }, 'PUT');
    const lab = await staff('demo-anneli'); await click(lab.locator('[data-io-lab-tab="catalogues"]'));
    const catalogue = lab.locator('[data-io-catalogue="referenceRanges"]'); await click(catalogue.locator('xpath=ancestor::details[1]').locator('summary')); await click(catalogue);
    const range = lab.locator('[data-io-row]').filter({ has: lab.locator('[data-io-field="testId"] option[value="hb"]:checked') }).filter({ has: lab.locator('[data-io-field="sex"] option[value="Male"]:checked') });
    await fill(range.locator('[data-io-field="minAge"]'), '18'); await fill(range.locator('[data-io-field="maxAge"]'), '120'); await fill(range.locator('[data-io-field="low"]'), '130'); await click(lab.locator('button[form="io-catalogue-form"]')); await lab.locator('#io-catalogue-form').waitFor({ state: 'hidden' });
    await chart('DEMO-2051'); await click(page.locator('.care-nav [data-care="lab"]')); await click(page.locator('[data-order="fbc"]')); await click(page.locator('[data-action="confirm-order"]')); await page.locator('#draft-components').waitFor({ state: 'hidden' });
    const order = (await workspace()).orders.at(-1), id = `order:DEMO-2051:${order.id}`;
    await post('/staff', { id, patientId: 'DEMO-2051', role: 'laboratory', status: 'Collected' });
    for (const status of ['Specimen received', 'In progress']) { await lab.reload(); await click(lab.locator(`[data-staff-item="${id}"]`)); await select(lab.locator('#staff-status'), status); await click(lab.locator('[data-action="save-staff"]')); await lab.locator('#detail-dialog:not([aria-busy]) #staff-status').waitFor(); assert.equal(await lab.locator('#staff-status').inputValue(), status); }
    await lab.reload(); await click(lab.locator(`[data-staff-item="${id}"]`));
    for (const [test, value] of Object.entries({ hb: '135', wbc: '6', plt: '200', rbc: '4,5', hct: '40', mcv: '90', mch: '30', mchc: '330', rdw: '13' })) await fill(lab.locator(`[data-result-test="${test}"]`), value);
    await click(lab.locator('[data-lab-result="release"]')); await lab.locator('[data-lab-result="release"]').waitFor({ state: 'hidden' });
    const data = await workspace(), result = data.labResults.find(result => result.id === id), message = data.interop.messages.findLast(message => message.exchange === 'registry-lab'); assert.equal(result.references.hb.low, 130); assert.ok(result.references.hb.method); assert.equal(message.status, 'Accepted');
    const detail = await page.request.get(url + '/api/ehr/interface-messages/' + message.id); assert.equal(JSON.parse((await detail.json()).request).observations.find(item => item.testId === 'hb').reference.low, 130);
    await lab.context().close();
  });
  await check([167], 'Patient-linked FHIR datasets open from the chart for structured reuse', async () => {
    await chart('DEMO-2051'); await click(page.locator('.care-nav [data-care="exchange"]'));
    await click(page.locator('[data-ix-technical]'));
    await click(page.locator('[data-ix-tab="standards"]'));
    for (const type of ['Patient', 'Condition', 'Observation', 'MedicationRequest', 'DocumentReference']) {
      const suffix = type === 'Patient' ? 'Patient/DEMO-2051' : `${type}?patient=DEMO-2051`;
      const link = page.locator(`#ix-technical a[href="/api/ehr/fhir/${suffix}"]`);
      await link.waitFor();
      const [view] = await Promise.all([page.context().waitForEvent('page'), click(link)]); await view.waitForLoadState('domcontentloaded');
      assert.match(await view.locator('body').innerText(), /"resourceType"\s*:\s*"(?:Patient|Bundle)"/); await view.close();
    }
  });
  await check([185, 187], 'Five chart modules, keyboard profile access, both languages and system tools remain usable across widths', async () => {
    for (const id of ['chart', 'documentation', 'medications', 'lab', 'imaging']) { await click(page.locator(`.care-nav [data-care="${id}"]`)); assert.ok(await page.locator('#workspace').isVisible()); }
    const label = await page.locator('.care-nav [data-care="chart"]').innerText();
    await page.locator('.user-menu').focus(); await page.keyboard.press('Enter'); actions++; await page.locator('#profile-language').selectOption('en'); actions++; assert.match(await page.locator('dialog[open]').innerText(), /Profile and settings/); await close(); assert.notEqual(await page.locator('.care-nav [data-care="chart"]').innerText(), label);
    await click(page.locator('.user-menu')); await page.locator('#profile-language').selectOption('et'); actions++; await close(); assert.equal(await page.locator('.care-nav [data-care="chart"]').innerText(), label);
    await page.setViewportSize({ width: 390, height: 844 }); await click(page.locator('.care-nav [data-care="documentation"]')); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await page.setViewportSize({ width: 1440, height: 1000 });
    await navigation('[data-ops-module="system"]'); await page.locator('[data-ops-tab="status"]').waitFor(); assert.equal((await page.request.get(url + '/api/ehr/ops/status')).status(), 200);
  });
  await check([183], 'After recovery a retrospective entry retains the actual event time and is visibly marked entered later', async () => {
    await chart('DEMO-2051'); await click(page.locator('.care-nav [data-care="documentation"]')); await click(page.locator('[data-action="new-document"]').first());
    await select(page.locator('#note-encounter'), 'current');
    const body = 'Retrospective downtime paper record entered after recovery.';
    await fill(page.locator('.rich-text-editor:has(#note-body) .rich-text-surface'), body);
    await click(page.locator('[data-note-time-edit]'));
    if (await page.locator('.date-picker-popover:popover-open').count()) await click(page.locator('#note-time'));
    await fill(page.locator('#note-time'), '03.12.2026 10:30'); await page.locator('#note-time').press('Enter'); actions++; await submit('note-form');
    const note = (await workspace()).records.find(item => item.patient.id === 'DEMO-2051').notes.find(item => item.body === body);
    assert.equal(note.eventTime, '2026-12-03T08:30:00.000Z'); await click(page.locator('[data-note="' + note.id + '"]'));
    assert.match(await page.locator('dialog[open]').innerText(), /sisestatud hiljem/); await close();
  });
  await check([191], 'NEWS2 exposes its input scoring and source; a clinician can correct the result with a documented reason', async () => {
    await chart('DEMO-2051'); await click(page.locator('[data-pc-scores]').first()); await fill(page.locator('#pc-score-search'), 'NEWS2'); await click(page.locator('[data-pc-score="news2"]'));
    assert.ok(await page.locator('#pc-score-form a[href^="https://"]').count());
    for (const [id, value] of Object.entries({ rr: '4', spo2: '0', oxygen: '1', sbp: '0', pulse: '5', consciousness: '1', temp: '4' })) await select(page.locator('#pc-item-' + id), value);
    assert.match(await page.locator('#pc-score-result').innerText(), /Kõrge/);
    await page.locator('#pc-correct').check(); actions++; await fill(page.locator('#pc-correction'), '18'); await fill(page.locator('#pc-correction-reason'), 'Clinical review of the original observation values'); await submit('pc-score-form');
    const saved = (await workspace()).records.find(item => item.patient.id === 'DEMO-2051').scores.at(-1); assert.equal(saved.correction.reason, 'Clinical review of the original observation values');
  });
  await check([192], 'Keyword proposals show their source, retain rejection and open the ordinary diagnosis and order composers', async () => {
    await chart('DEMO-2051'); await click(page.locator('.care-nav [data-care="documentation"]')); await click(page.locator('[data-action="new-document"]').first());
    const body = 'History of atrial fibrillation and gallstones. Plan CRP and chest X-ray.';
    await fill(page.locator('.rich-text-editor:has(#note-body) .rich-text-surface'), body); await submit('note-form');
    await click(page.locator('.care-nav [data-care="chart"]')); await click(page.locator('[data-dx-suggest]').first());
    assert.match(await page.locator('#note-suggestions').innerText(), /Märksõnapõhised soovitused/);
    assert.match(await page.locator('#note-suggestions').innerText(), /atrial fibrillation/);
    await fill(page.locator('#suggest-reason'), 'Source reviewed; this subtype is not supported.');
    await click(page.locator('[data-suggestion="diagnosis|K80.0"][data-decision="rejected"]')); await page.locator('[data-suggestion="diagnosis|K80.0"]').first().waitFor({ state: 'hidden' });
    await click(page.locator('[data-suggestion="diagnosis|I48.9"][data-decision="accepted"]')); await page.locator('#dx-form').waitFor();
    assert.equal(await page.locator('#dx-code').inputValue(), 'I48.9'); await submit('dx-form');
    assert.ok((await workspace()).records.find(item => item.patient.id === 'DEMO-2051').diagnoses.some(item => item.code === 'I48.9'));
    await click(page.locator('[data-dx-suggest]').first()); assert.equal(await page.locator('[data-suggestion="diagnosis|K80.0"]').count(), 0);
    await click(page.locator('[data-suggestion="order|lab:test:crp"][data-decision="accepted"]')); await page.locator('#draft-components').waitFor();
    await click(page.locator('[data-action="confirm-order"]')); await page.locator('#draft-components').waitFor({ state: 'hidden' });
    const data = await workspace(), decisions = data.records.find(item => item.patient.id === 'DEMO-2051').suggestionFeedback;
    assert.ok(decisions.some(item => item.decision === 'rejected' && item.reason && item.authorId === 'demo-andres'));
    assert.ok(data.orders.some(item => item.patientId === 'DEMO-2051' && item.testIds?.includes('crp')));
  });
  await check([173], 'Reload restores a draft in the same session and inactivity clears it before the next sign-in', async () => {
    for (const method of ['id-card', 'smart-id', 'mobile-id']) { const signed = await staff('demo-piret', false, method); assert.equal((await workspace(signed)).currentUser.id, 'demo-piret'); await signed.context().close(); }
    await post('/admin/users/demo-andres', { roles: ['doctor'], admin: true, headOf: null, grants: [], revokes: [], idleMinutes: 1 }, 'PUT');
    async function openNote() {
      await page.reload();
      await page.locator('.user-menu').waitFor();
      await chart('DEMO-2051');
      await click(page.locator('.care-nav [data-care="documentation"]'));
      await click(page.locator('[data-action="new-document"]').first());
    }
    const editor = page.locator('.rich-text-editor:has(#note-body) .rich-text-surface');
    const draft = 'Fictional note recovered after reload.';
    await openNote();
    await fill(editor, draft);
    await openNote();
    assert.equal(await page.locator('#note-body').inputValue(), draft);
    assert.equal(await editor.innerText(), draft);
    // Expiry is enforced by the server, independently of the browser and demo clocks.
    await page.locator('#signin-form').waitFor({ timeout: 85000 });
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.equal(await page.evaluate(() => Object.keys(sessionStorage).some(key => key.startsWith('ehr.noteDraft.'))), false);
    await click(page.locator('.signin-accounts [data-user="demo-andres"]'));
    await click(page.locator('#signin-submit'));
    await page.locator('.user-menu').waitFor();
    await openNote();
    assert.equal(await page.locator('#note-body').inputValue(), '');
    assert.equal((await editor.innerText()).trim(), '');
    const fresh = 'Fictional note after signing back in.';
    await fill(editor, fresh);
    await submit('note-form');
    const notes = (await workspace()).records.find(item => item.patient.id === 'DEMO-2051').notes;
    assert.ok(notes.some(item => item.body === fresh));
    assert.ok(!notes.some(item => item.body === draft));
  });
  assert.deepEqual(errors, [], 'No script errors during configuration workflows');
} catch (error) { console.error(error); process.exitCode = 1; } finally {
  await writeFile(path.join(destination, 'ui-results-I.json'), JSON.stringify({ results, timings, errors }, null, 2));
  await Promise.race([browser?.close().catch(() => {}), new Promise(resolve => setTimeout(resolve, 3000))]);
  if (server.exitCode === null && server.signalCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith('ehr-configuration-ui-')); await removeTestSite(directory);
}
// Playwright can retain its Edge transport after close on Windows; the dedicated runner has finished cleanup.
process.exit(process.exitCode || 0);
