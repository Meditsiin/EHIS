// Clinical medication tasks, played through Edge in Estonian against a disposable database.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { findPatient, revealChartControl, selectStaff } from './browser-ehr-controls.mjs';
import { register } from '../ehr/medication-chart.js';

const repository = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-medication-browser-'));
const outputDirectory = path.join(repository, '.local-data', 'clinical-review', 'ui-D');
await mkdir(outputDirectory, { recursive: true });
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: repository, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let output = '', browser, actions = 0;
const results = [], errors = [], pages = [];
server.stderr.on('data', chunk => { output += chunk; });
const click = async target => {
  await revealChartControl(target, () => actions++);
  if (!await target.isVisible() && await target.evaluate(element => Boolean(element.closest('.workarea-nav'))).catch(() => false)) {
    await target.page().locator('[data-action="open-sidebar"]').click(); actions++;
  }
  await target.click(); actions++;
};
const fill = async (target, value) => { await target.fill(String(value)); actions++; };
const select = async (target, value) => { await target.selectOption(value); actions++; };
const close = async page => { if (await page.locator('#detail-dialog[open]').count()) await click(page.locator('#detail-dialog .dialog-header .close-button')); };
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 15000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('error', error => { clearTimeout(timer); reject(error); });
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  async function person(id) {
    const context = await browser.newContext({ locale: 'et-EE', timezoneId: 'Europe/Tallinn', viewport: process.env.EHR_UI_MOBILE === '1' ? { width: 390, height: 844 } : { width: 1440, height: 1000 } });
    const page = await context.newPage(); pages.push(page); page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url + '/'); await click(page.locator(`.signin-accounts [data-user="${id}"]`)); await click(page.locator('#signin-submit'));
    await page.locator('.user-menu').waitFor(); return page;
  }
  const doctor = await person('demo-andres'), nurse = await person('demo-jaana'), pharmacist = await person('demo-apteek'), specialist = await person('demo-siim');
  const workspace = async page => (await page.request.get(url + '/api/ehr/workspace')).json();
  const record = async (page, id = 'DEMO-2051') => (await workspace(page)).records.find(item => item.patient.id === id);
  async function chart(page, id = 'DEMO-2051') {
    await close(page); await page.reload(); actions++; await page.locator('.user-menu').waitFor(); await click(page.locator('.workarea-nav [data-care="patients"]')); await findPatient(page, id, () => actions++);
    if (await page.locator('#access-form').count()) {
      await page.locator('[name="access-reason"][value="treatment"]').check(); actions++;
      await click(page.locator('button[form="access-form"]'));
    }
    await click(page.locator('.care-nav [data-care="medications"]'));
  }
  async function prescribe(drug, { route, dose, frequency, override, justification, infusion } = {}) {
    await click(doctor.locator('[data-action="new-prescription"]')); await fill(doctor.locator('#rx-search'), drug);
    await click(doctor.locator(`[data-rx-pick="${drug}"]`));
    if (route) await select(doctor.locator('#rx-route'), route);
    if (dose) await fill(doctor.locator('#rx-dose'), dose);
    if (frequency) await select(doctor.locator('#rx-frequency'), frequency);
    if (override && await doctor.locator('#rx-support-override').isVisible()) await fill(doctor.locator('#rx-support-override'), override);
    if (justification) {
      await fill(doctor.locator('#rx-indication'), 'Severe resistant infection');
      await fill(doctor.locator('#rx-dose-count'), '6');
      await fill(doctor.locator('#rx-approval-reason'), justification);
    }
    if (infusion) for (const [key, value] of Object.entries(infusion)) await fill(doctor.locator('#rx-' + key), value);
    await click(doctor.locator('button[form="rx-form"]')); await doctor.locator('#rx-form').waitFor({ state: 'hidden' });
    return (await record(doctor)).medications.filter(item => item.drugId === drug && ['Active', 'Scheduled'].includes(item.status)).at(-1);
  }
  async function medication(page, id) { await click(page.locator(`[data-med="${id}"]`).first()); }
  async function task(id, body) {
    const before = actions, beforeErrors = errors.length;
    try { await body(); assert.equal(errors.length, beforeErrors, errors.slice(beforeErrors).join('\n')); results.push({ id, ui: 'OK', actions: actions - before, findings: [] }); console.log('#' + id + ' UI OK'); }
    catch (error) { results.push({ id, ui: 'BLOCKED', actions: actions - before, findings: [{ what: error.message, severity: 'blocker', where: 'Edge clinical medication playthrough' }] }); console.error('#' + id + ' UI BLOCKED: ' + error.message); await doctor.screenshot({ path: path.join(outputDirectory, `task-${id}.png`) }); for (const page of pages) await close(page).catch(() => {}); }
  }
  // The restricted home medicine also triggers a cross-allergy warning on this chart.
  const home = await doctor.request.post(url + '/api/ehr/home-medications', {
    headers: { 'X-Demo-Role': 'clinician' },
    data: { patientId: 'DEMO-2048', drugId: 'ertapenem', route: 'IV', dose: '1 g', frequency: 'Once daily', indication: 'Demo infection', source: 'Patient' },
  });
  assert.equal(home.status(), 200);
  const entry = (await record(doctor, 'DEMO-2048')).homeMedications.find(item => item.drugId === 'ertapenem');
  await chart(doctor, 'DEMO-2048');
  await click(doctor.locator('[data-import="hospital"]'));
  const override = doctor.locator('#import-override'), justification = doctor.locator('#import-justification');
  const ibuprofen = doctor.locator('[name="import-med"][value="home-maya-ibuprofen"]');
  await justification.waitFor();
  assert.ok(await doctor.locator('#import-end').isVisible());
  await fill(justification, 'Demo justification');
  await click(doctor.locator(`[name="import-med"][value="${entry.id}"]`));
  assert.ok(await justification.isDisabled());
  assert.ok(await doctor.locator('#import-end').isDisabled());
  assert.ok(await ibuprofen.isChecked() && await override.isVisible(), 'The preselected medicine interacts with a current prescription');
  assert.equal(await justification.isVisible(), false);
  await fill(override, 'Demo review');
  await click(ibuprofen);
  assert.equal(await override.isVisible(), false);
  assert.ok(await override.isDisabled(), 'A hidden reason is excluded from submission');
  await click(ibuprofen);
  assert.equal(await override.inputValue(), 'Demo review');
  await select(doctor.locator('#import-source'), 'previous');
  await click(doctor.locator('#import-all'));
  assert.equal(await override.isVisible(), false, 'Selecting all eligible unflagged medicines needs no override');
  assert.equal(await justification.isVisible(), false);
  await close(doctor);
  await chart(doctor);
  let furosemide, restricted, insulin, morphine;
  await task(59, async () => {
    furosemide = await prescribe('furosemide', { route: 'IV', dose: '30 mg', frequency: 'Twice daily' }); assert.equal(furosemide.dose, '30 mg');
    await medication(doctor, furosemide.id); await click(doctor.locator('[data-change-med]')); await select(doctor.locator('#rx-route'), 'Oral');
    await click(doctor.locator('button[form="rx-form"]')); await doctor.locator('#rx-form').waitFor({ state: 'hidden' });
    furosemide = (await record(doctor)).medications.find(item => item.replaces === furosemide.id); assert.equal(furosemide.route, 'Oral');
  });
  await task(60, async () => {
    await prescribe('ramipril', { dose: '5 mg', override: 'Risk reviewed; monitor blood pressure' });
    await click(doctor.locator('[data-action="new-prescription"]')); await fill(doctor.locator('#rx-search'), 'telmisartan'); await click(doctor.locator('[data-rx-pick="telmisartan"]'));
    assert.ok((await doctor.locator('#rx-support').innerText()).includes('topeltblokaadi'));
    await fill(doctor.locator('#rx-support-override'), 'Risk reviewed; separate follow-up arranged'); await click(doctor.locator('button[form="rx-form"]')); await doctor.locator('#rx-form').waitFor({ state: 'hidden' });
  });
  await task(61, async () => {
    const before = (await record(doctor)).patient.allergyDetails || [];
    await click(doctor.locator('.patient-name[data-action="patient-details"]')); await click(doctor.locator('[data-edit-detail="allergies"]')); await click(doctor.locator('[data-pc-add-row]'));
    const row = doctor.locator('#allergy-form .pc-row').last();
    await fill(row.locator('[data-col="allergen"]'), 'Penicillin'); await select(row.locator('[data-col="reaction"]'), 'Anaphylaxis'); await select(row.locator('[data-col="severity"]'), 'Severe'); await select(row.locator('[data-col="certainty"]'), 'Confirmed');
    await click(doctor.locator('button[form="allergy-form"]')); await doctor.locator('#allergy-form').waitFor({ state: 'hidden' });
    const saved = (await record(doctor)).patient.allergyDetails;
    assert.equal(saved.at(-1).reaction, 'Anaphylaxis'); assert.equal(saved.length, before.length + 1, 'Adding an entry preserves the earlier allergy records'); await close(doctor);
    await click(doctor.locator('[data-action="new-prescription"]')); await fill(doctor.locator('#rx-search'), 'amoxicillin'); await click(doctor.locator('[data-rx-pick="amoxicillin"]'));
    assert.equal(await doctor.locator('#rx-override').isVisible(), true, 'Structured allergy reaches the prescription safety check');
    assert.match(await doctor.locator('#rx-error').innerText(), /penicillin|penitsilliin/i);
    assert.equal(await doctor.locator('button[form="rx-form"]').isDisabled(), true, 'The allergic prescription cannot be submitted without an override reason');
    assert.equal((await record(doctor)).medications.some(item => item.drugId === 'amoxicillin' && item.status === 'Active'), false); await close(doctor);
  });
  await task(62, async () => {
    assert.equal(await doctor.locator('[data-mc="other-home"]').count(), 0);
    await click(doctor.locator('[data-action="new-home-med"]'));
    await fill(doctor.locator('#rx-search'), 'Demo supplement');
    await click(doctor.locator('#rx-results [data-rx-pick="other-home"]'));
    assert.equal(await doctor.locator('#mc-other-name').inputValue(), 'Demo supplement');
    await close(doctor);
    await click(doctor.locator('[data-mc="query-centre"]')); await doctor.locator('#mc-centre-form').waitFor(); await doctor.locator('input[name="mc-centre"][value="ERX-2026-125002"]').check(); actions++;
    await click(doctor.locator('button[form="mc-centre-form"]')); await doctor.locator('#mc-centre-form').waitFor({ state: 'hidden' });
    await click(doctor.locator('[data-mc="non-formulary"]')); await fill(doctor.locator('#mc-own-name'), 'Bisoprolol 2.5 mg'); await fill(doctor.locator('#mc-own-dose'), '2.5 mg'); await click(doctor.locator('button[form="mc-non-formulary"]')); await doctor.locator('#mc-non-formulary').waitFor({ state: 'hidden' });
    assert.ok((await record(doctor)).medications.some(item => item.nonFormulary));
  });
  await task(63, async () => {
    await click(doctor.locator('[data-mc="eprescribe"]').first());
    const line = drug => doctor.locator(`.mc-erx-line[data-drug="${drug}"]`).first();
    const amlodipine = line('amlodipine'), statin = line('atorvastatin');
    await amlodipine.locator('[name="mc-erx"]').check();
    const code = amlodipine.locator('input[data-choice-search]');
    const offset = () => amlodipine.evaluate(row => row.querySelector('output').getBoundingClientRect().top - row.querySelector('input[data-choice-search]').getBoundingClientRect().top);
    await code.waitFor();
    assert.equal(await offset(), 0);
    await code.click();
    assert.equal(await offset(), 0);
    assert.equal(await amlodipine.locator('.char-count').count(), 0);
    await fill(code, 'I10'); await code.press('Enter');
    assert.equal(await amlodipine.locator('output').innerText(), '90%');
    if (doctor.viewportSize().width < 721) assert.equal(await amlodipine.locator('[data-erx-diagnosis]').innerText(), await code.inputValue());
    await fill(code, 'E11');
    assert.equal(await amlodipine.locator('output').innerText(), '–');
    await code.press('Escape');
    await amlodipine.locator('output').filter({ hasText: /^90%$/ }).waitFor();
    await statin.locator('[name="mc-erx"]').check();
    await fill(statin.locator('input[data-choice-search]'), 'I10');
    await statin.locator('input[data-choice-search]').press('Enter');
    assert.equal(await statin.locator('[data-erx-full]').isVisible(), true);
    assert.equal(await amlodipine.locator('output').innerText(), '90%');
    await statin.locator('[name="mc-erx"]').uncheck();
    await click(doctor.locator('.mc-erx-line summary'));
    const direct = doctor.locator('#mc-erx-drug-search');
    await fill(direct, 'metformin'); await direct.press('Enter');
    const directCode = doctor.locator('#mc-erx-direct-diagnosis-search');
    await fill(directCode, 'I10'); await directCode.press('Enter');
    assert.equal(await doctor.locator('details.mc-erx-line output').innerText(), '50%');
    await fill(direct, '');
    assert.equal(await directCode.count(), 0);
    await select(doctor.locator('#mc-erx-response'), 'Unavailable');
    await click(doctor.locator('button[form="mc-erx-form"]')); await doctor.locator('#mc-erx-form').waitFor({ state: 'hidden' });
    const erx = (await record(doctor)).ePrescriptions.at(-1); assert.equal(erx.status, 'Unsent (demo)');
    assert.equal(erx.discount, 90);
    let releaseRetry;
    const retryReady = new Promise(resolve => { releaseRetry = resolve; });
    const retryPath = `**/api/ehr/medication/e-prescriptions/${erx.id}/retry`;
    await doctor.route(retryPath, async route => { await retryReady; await route.continue(); });
    const retryResponse = doctor.waitForResponse(response => response.url().endsWith(`/e-prescriptions/${erx.id}/retry`));
    await click(doctor.locator(`[data-mc-erx-retry="${erx.id}"]`));
    await click(doctor.locator('[data-action="new-prescription"]')); await fill(doctor.locator('#rx-search'), 'enoxaparin');
    releaseRetry(); await retryResponse;
    await doctor.waitForFunction(() => !document.querySelector('#detail-dialog').hasAttribute('aria-busy'));
    assert.equal(await doctor.locator('#rx-search').inputValue(), 'enoxaparin', 'A background retry preserves a newly opened prescription draft');
    await doctor.unroute(retryPath); await close(doctor);
    assert.equal((await record(doctor)).ePrescriptions.find(item => item.id === erx.id).status, 'Accepted (demo)');
  });
  await task(64, async () => {
    await click(doctor.locator('[data-action="new-prescription"]')); await fill(doctor.locator('#rx-search'), 'enoxaparin'); await click(doctor.locator('[data-rx-pick="enoxaparin"]'));
    await click(doctor.locator('[data-mc="enoxaparin-treatment"]')); assert.equal(await doctor.locator('#rx-dose').inputValue(), '84 mg');
    await click(doctor.locator('button[form="rx-form"]')); await doctor.locator('#rx-form').waitFor({ state: 'hidden' });
  });
  await task(65, async () => {
    insulin = await prescribe('insulin', { frequency: 'Continuous', infusion: { rate: '1', min: '0,5', max: '10', target: 'Glucose protocol' } });
    await chart(nurse); await medication(nurse, insulin.id); await click(nurse.locator(`#detail-dialog [data-infusion="${insulin.id}"]`));
    await fill(nurse.locator('#infusion-measured'), '6'); await fill(nurse.locator('#infusion-rate'), '1');
    await click(nurse.locator('button[form="infusion-form"]')); await nurse.locator('#infusion-form').waitFor({ state: 'hidden' });
    assert.ok((await record(nurse)).infusionEvents.some(item => item.medicationId === insulin.id && item.nextCheckAt));
  });
  await task(66, async () => {
    await chart(nurse); await click(nurse.locator('[data-med-view="day"]')); await click(nurse.locator('[data-dose-med="leo-med"][data-dose$="T08:00"]'));
    await select(nurse.locator('#dose-action'), 'skipped'); await select(nurse.locator('#dose-reason-code'), 'Patient refused'); await click(nurse.locator('button[form="dose-form"]')); await nurse.locator('#dose-form').waitFor({ state: 'hidden' });
    assert.ok((await workspace(nurse)).tasks.some(item => item.id.startsWith('TASK-OMISSION-')));
  });
  await task(67, async () => {
    await click(nurse.locator('[data-dose-med="leo-atorvastatin"][data-dose$="T22:00"]')); await fill(nurse.locator('#dose-wristband'), 'DEMO-2048');
    await click(nurse.locator('button[form="dose-form"]')); await nurse.locator('#dose-error').waitFor({ state: 'visible' }); assert.match(await nurse.locator('#dose-error').innerText(), /käepael/);
    await fill(nurse.locator('#dose-wristband'), 'DEMO-2051'); await fill(nurse.locator('#dose-scan'), register.atorvastatin.gtin.Oral); await click(nurse.locator('button[form="dose-form"]')); await nurse.locator('#dose-form').waitFor({ state: 'hidden' });
  });
  await task(68, async () => {
    await chart(pharmacist);
    const history = pharmacist.locator('.medication-workspace details').filter({ hasText: 'Viimased manustamised (48 t)' });
    await click(history.locator('summary'));
    await click(history.locator('[data-recent-med="leo-atorvastatin"]').first());
    await pharmacist.locator('#detail-dialog[open]').waitFor();
    await close(pharmacist);
    await click(pharmacist.locator('.workarea-nav [data-care="medicines"]'));
    // Formulary: the register opens beneath its medicine, only codes with products offer it, and nothing scrolls sideways.
    await click(pharmacist.locator('[data-mc-tab="formulary"]'));
    const listed = pharmacist.locator('.mc-formulary tbody tr', { hasText: 'N02BE01' }).first().locator('[data-product-toggle]');
    await click(listed);
    await pharmacist.locator('.mc-products-row [open] [data-product-results] table').waitFor();
    assert.equal(await listed.getAttribute('aria-expanded'), 'true');
    const offered = await pharmacist.locator('.mc-formulary [data-product-toggle]').count();
    assert.ok(offered && offered < await pharmacist.locator('.mc-formulary>table>tbody>tr:not(.mc-products-row)').count());
    assert.equal(await pharmacist.evaluate(() => [...document.querySelectorAll('.table-scroll')].filter(node => node.offsetParent && node.scrollWidth > node.clientWidth).length), 0);
    await click(listed);
    await pharmacist.locator('.mc-products-row [open]').waitFor({ state: 'detached' });
    await click(pharmacist.locator('[data-mc-tab="pharmacy"]'));
    const recommend = pharmacist.locator(`[data-mc-intervene="${furosemide.id}"]`);
    assert.match(await recommend.innerText(), /Lisa soovitus/);
    await click(recommend);
    await click(pharmacist.locator('#mc-medicine-action details summary').filter({ hasText: 'Viimased manustamised (48 t)' }));
    assert.match(await pharmacist.locator('#mc-medicine-action details[open]').innerText(), /atorvastatiin/i);
    await fill(pharmacist.locator('#mc-medicine-reason'), 'Please review the diuretic dose.');
    await click(pharmacist.locator('button[form="mc-medicine-action"]')); await pharmacist.locator('#mc-medicine-action').waitFor({ state: 'hidden' });
    await click(pharmacist.locator(`[data-mc-verify="${furosemide.id}"]`));
    await click(pharmacist.locator(`[data-mc-verify-confirm="${furosemide.id}"]`));
    await pharmacist.locator(`[data-mc-unverify="${furosemide.id}"]`).waitFor();
    await doctor.reload();
    await doctor.locator('.user-menu').waitFor();
    await click(doctor.locator('.workarea-nav [data-care="tasks"]'));
    await click(doctor.locator('[data-mc-response]').first());
    const reason = doctor.locator('#mc-medicine-reason');
    const overlong = 'Reviewed and accepted. '.repeat(11).trimEnd();
    await doctor.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await reason.focus();
    await doctor.evaluate(text => navigator.clipboard.writeText(text), overlong);
    await reason.press('Control+V');
    await doctor.waitForFunction(text => document.querySelector('#mc-medicine-reason')?.value === text, overlong);
    assert.match(await doctor.locator('#mc-medicine-reason-count').innerText(), new RegExp(`${overlong.length} / 200 märki.*${overlong.length - 200} märki`));
    const submissions = [];
    const captureResponse = request => {
      if (request.method() === 'POST' && request.url().includes('/api/ehr/medication/interventions/')) submissions.push(request);
    };
    doctor.on('request', captureResponse);
    const save = doctor.locator('button[form="mc-medicine-action"]');
    await click(save);
    assert.equal(submissions.length, 0);
    assert.equal(await reason.inputValue(), overlong);
    const revised = 'Reviewed and accepted. '.repeat(8).trimEnd();
    await fill(reason, revised);
    assert.equal(await doctor.locator('#mc-medicine-reason-count').innerText(), `${revised.length} / 200 märki`);
    const response = doctor.waitForResponse(item => item.request().method() === 'POST' && item.url().includes('/api/ehr/medication/interventions/'));
    await click(save);
    assert.equal((await response).ok(), true);
    assert.equal(submissions.length, 1);
    assert.equal(submissions[0].postDataJSON().reason, revised);
    doctor.off('request', captureResponse);
    await doctor.locator('#mc-medicine-action').waitFor({ state: 'hidden' });
  });
  await task(69, async () => {
    await chart(doctor); restricted = await prescribe('meropenem', { override: 'Allergy risk reviewed', justification: 'Severe resistant infection' });
    await chart(specialist); await medication(specialist, restricted.id); await click(specialist.locator('[data-mc-approve]'));
    await fill(specialist.locator('#mc-approve-reason'), 'Indication and antibiotic plan reviewed');
    await click(specialist.locator('button[form="mc-approve-form"]')); await specialist.locator('#mc-approve-form').waitFor({ state: 'hidden' });
    assert.ok((await record(specialist)).medications.find(item => item.id === restricted.id).approval.reviewAt);
  });
  await task(70, async () => {
    await chart(doctor); await medication(doctor, furosemide.id); await click(doctor.locator('[data-mc-label]')); assert.ok(await doctor.locator('.mc-label svg').count()); await close(doctor);
    await click(doctor.locator('.workarea-nav [data-care="medicines"]')); await click(doctor.locator('[data-mc-tab="settings"]')); await select(doctor.locator('#mc-order'), 'prn'); await click(doctor.locator('button[form="mc-settings-form"], #mc-settings-form button[type="submit"]').first());
  });
  await task(71, async () => {
    await chart(doctor); await click(doctor.locator('[data-mc="reaction"]')); await select(doctor.locator('#mc-reaction-med'), 'drug:ondansetron'); await fill(doctor.locator('#mc-reaction-text'), 'Urticaria'); await click(doctor.locator('button[form="mc-reaction-form"]')); await doctor.locator('#mc-reaction-form').waitFor({ state: 'hidden' });
    assert.ok((await record(doctor)).adverseReactions.some(item => item.reaction === 'Urticaria'));
  });
  await task(72, async () => {
    await chart(nurse); await click(nurse.locator('[data-med-view="day"]')); const id = (await record(nurse)).medications.find(item => item.id === furosemide.id).id;
    await click(nurse.locator(`[data-dose-med="${id}"]`).first());
    await chart(doctor); await medication(doctor, id); await click(doctor.locator('[data-stop-med]'));
    assert.equal(await doctor.locator('[data-stop-med]').evaluate(el => getComputedStyle(el).fontWeight), '700');
    assert.ok(await doctor.locator('#rx-stop-reason').evaluate(el => {
      const box = el.getBoundingClientRect();
      return document.activeElement === el && box.top >= 0 && box.bottom <= innerHeight;
    }));
    await fill(doctor.locator('#rx-stop-reason'), 'Treatment no longer needed'); await click(doctor.locator('[data-stop-med]'));
    await doctor.locator('#detail-dialog').waitFor({ state: 'hidden' });
    await click(nurse.locator('button[form="dose-form"]')); await nurse.locator('#dose-form').waitFor({ state: 'hidden' });
    assert.match(await nurse.locator('[data-feedback].error').innerText(), /lõpetas/);
  });
  await task(73, async () => {
    await chart(doctor); await click(doctor.locator('[data-mc="medication-sheet"]')); assert.ok((await doctor.locator('#detail-dialog').innerText()).includes('Amlodip')); assert.ok(await doctor.locator('[data-epi-print]').count()); await close(doctor);
  });
  await task(74, async () => {
    await chart(doctor); const prn = await prescribe('paracetamol', { dose: '500 mg', frequency: 'Every 6 hours as needed' });
    await chart(nurse); await click(nurse.locator('[data-med-view="day"]')); await click(nurse.locator(`[data-prn-med="${prn.id}"]`)); await click(nurse.locator('button[form="prn-form"]')); await nurse.locator('#prn-form').waitFor({ state: 'hidden' });
    await click(nurse.locator('[data-med-view="day"]')); await click(nurse.locator(`[data-dose-med="${prn.id}"][data-dose]`).first()); await fill(nurse.locator('#mc-dose-effect'), 'Pain improved'); await click(nurse.locator('[data-mc-effect]')); await nurse.locator('#dose-form').waitFor({ state: 'hidden' });
  });
  await task(75, async () => {
    await chart(doctor); morphine = await prescribe('morphine', { dose: '5 mg', frequency: 'Every 4 hours as needed' });
    await chart(nurse); await medication(nurse, morphine.id); await click(nurse.locator('[data-mc-controlled]')); await fill(nurse.locator('#mc-medicine-quantity'), '10'); await fill(nurse.locator('#mc-medicine-reason'), 'Ampoule issued'); await click(nurse.locator('button[form="mc-medicine-action"]')); await nurse.locator('#mc-medicine-action').waitFor({ state: 'hidden' });
    await click(nurse.locator('[data-med-view="day"]')); await click(nurse.locator(`[data-prn-med="${morphine.id}"]`)); await fill(nurse.locator('#dose-quantity'), '3'); await click(nurse.locator('button[form="prn-form"]')); await nurse.locator('#prn-form').waitFor({ state: 'hidden' });
    await medication(nurse, morphine.id); await click(nurse.locator('[data-mc-controlled]')); await select(nurse.locator('#mc-medicine-decision'), 'Destroyed'); await fill(nurse.locator('#mc-medicine-quantity'), '2'); await fill(nurse.locator('#mc-medicine-reason'), 'Unused residue discarded'); await selectStaff(nurse, 'dose-second', 'demo-piret'); await fill(nurse.locator('#dose-second-password'), 'ehr-demo'); await click(nurse.locator('button[form="mc-medicine-action"]')); await nurse.locator('#mc-medicine-action').waitFor({ state: 'hidden' });
    await medication(nurse, morphine.id); await click(nurse.locator('[data-mc-controlled]')); await select(nurse.locator('#mc-medicine-decision'), 'Returned'); await fill(nurse.locator('#mc-medicine-quantity'), '5'); await fill(nurse.locator('#mc-medicine-reason'), 'Unopened quantity returned'); await selectStaff(nurse, 'dose-second', 'demo-piret'); await fill(nurse.locator('#dose-second-password'), 'ehr-demo'); await click(nurse.locator('button[form="mc-medicine-action"]')); await nurse.locator('#mc-medicine-action').waitFor({ state: 'hidden' });
    const record = (await workspace(nurse)).records.find(item => item.patient.id === 'DEMO-2051'); assert.equal(record.doseRecords.find(item => item.medicationId === morphine.id).quantity, 3);
    await click(nurse.locator('.workarea-nav [data-care="medicines"]')); await click(nurse.locator('[data-mc-tab="controlled"]')); assert.ok((await nurse.locator('#workspace').innerText()).includes('Hävitatud'));
  });
  assert.deepEqual(errors, [], 'No script errors during clinical workflows');
} finally {
  await writeFile(path.join(outputDirectory, process.env.EHR_UI_MOBILE === '1' ? 'ui-results-D-mobile.json' : 'ui-results-D.json'), JSON.stringify(results, null, 2));
  await browser?.close();
  if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith('ehr-medication-browser-')); await removeTestSite(directory);
}
if (results.some(item => item.ui !== 'OK')) process.exitCode = 1;
