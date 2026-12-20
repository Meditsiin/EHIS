// Clinical task review: real clinician/nurse/laboratory workflows in a disposable Estonian EHR.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { clickChartControl, findPatient, selectStaff } from './browser-ehr-controls.mjs';
import { infusionState, tallinnMinute } from '../ehr/model.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-nursing-ui-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: root, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let output = '', browser;
let actions = 0;
const errors = [], results = [], maya = 'DEMO-2048';
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 60000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('error', reject);
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  async function staff(user, language = 'et') {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: process.env.EHR_UI_MOBILE === '1' ? { width: 390, height: 844 } : { width: 1440, height: 1000 } });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => errors.push(`${user}: ${error.message}`));
    await page.goto(url + '/');
    await page.locator(`.signin-accounts [data-user="${user}"]`).click();
    await page.locator('#signin-submit').click();
    await page.locator('.user-menu').waitFor();
    return page;
  }
  const doctor = await staff('demo-andres'), nurse = await staff('demo-jaana'), next = await staff('demo-piret');
  // Count driver actions rather than low-level DOM events for reproducible playthrough evidence.
  for (const [object, methods] of [[doctor.locator('body'), ['click', 'fill', 'selectOption', 'check', 'uncheck', 'setInputFiles']], [doctor, ['reload', 'goto']], [doctor.keyboard, ['press']]]) {
    const prototype = Object.getPrototypeOf(object);
    for (const method of methods) { const original = prototype[method]; prototype[method] = async function (...args) { actions++; return original.apply(this, args); }; }
  }
  const workspace = async page => (await page.request.get(url + '/api/ehr/workspace')).json();
  async function workarea(page, id) {
    await page.locator('.user-menu').waitFor();
    if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
    const opener = page.locator('[data-action="open-sidebar"]');
    if (await opener.isVisible()) await opener.click();
    await page.locator(`.workarea-nav [data-care="${id}"]`).click();
  }
  async function chart(page, patientId = maya) {
    await page.reload(); await page.locator('.user-menu').waitFor();
    await workarea(page, 'patients');
    await findPatient(page, patientId);
  }
  const care = (page, id) => page.locator(`.care-nav [data-care="${id}"]`).click();
  const close = async page => { if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape'); };
  async function check(ids, name, run) {
    const before = actions;
    try { await run(); results.push({ ids, name, ui: 'OK', actions: actions - before }); process.stdout.write(name + ': PASS\n'); }
    catch (error) { for (const [label, page] of Object.entries({ doctor, nurse, next })) console.error(label + ': ' + (await page.locator('dialog[open]').count() ? await page.locator('dialog[open]').innerText() : 'No dialog')); console.error('NURSE WORKSPACE: ' + (await nurse.locator('#workspace').innerText()).slice(0,3500)); await nurse.screenshot({path: path.join(root,'.local-data/clinical-review/ui-E-failure.png')}); results.push({ ids, name, ui: 'BLOCKED', actions: actions - before, error: error.message }); throw error; }
  }

  const record = async (page, id = maya) => (await workspace(page)).records.find(item => item.patient.id === id);
  async function more(page, selector) { await clickChartControl(page.locator(selector)); }
  async function submit(page, id) { await page.locator(`button[form="${id}"]`).click(); await page.locator('#' + id).waitFor({ state: 'hidden' }); }
  async function scores(page, id) { await care(page, 'chart'); await more(page, '[data-pc-scores]'); await page.locator(`[data-pc-score="${id}"]`).first().click(); }
  async function scoreFill(page, choices = {}) {
    for (const select of await page.locator('#pc-score-form select[data-pc-item]').all()) { const key = await select.getAttribute('data-pc-item'); await select.selectOption(String(choices[key] ?? 0)); }
    await submit(page, 'pc-score-form');
    await close(page);
  }
  async function specialty(page, group, kind) { await care(page, 'chart'); await clickChartControl(page.locator('.care-nav [data-care="specialties"]')); await clickChartControl(page.locator(`[data-spc-hub="${group}"]`)); await page.locator(`[data-spc-new="${kind}"]`).click(); }
  async function detail(page, key, values) {
    await page.locator('.patient-name[data-action="patient-details"]').click(); await page.locator(`dialog [data-edit-detail="${key}"]`).click();
    for (const [id, value] of Object.entries(values)) await page.locator('#' + id).selectOption(value);
    await page.locator('#detail-form button[type="submit"]').click(); await page.locator('#detail-form').waitFor({ state: 'hidden' }); await close(page);
  }
  await check([76], 'Nurse rejects implausible BP, records observations and urine; doctor sees graphs', async () => {
    await workarea(nurse, 'tasks'); await nurse.locator(`[data-vitals="now"][data-dose-patient="${maya}"]`).click();
    for (const [id, value] of Object.entries({ systolic: '900', diastolic: '75', heartRate: '80', weight: '73,5', respiratoryRate: '18', spo2: '98', temperature: '36,8' })) await nurse.locator('#vital-' + id).fill(value);
    await nurse.locator('button[form="vitals-form"]').click(); assert.ok(await nurse.locator('#vitals-error').isVisible());
    await nurse.locator('#vital-systolic').fill('120'); await nurse.locator('#vital-oxygen').selectOption('air'); await nurse.locator('#vital-consciousness').selectOption('A'); await submit(nurse, 'vitals-form');
    await chart(nurse); await care(nurse, 'nursing-care'); await nurse.locator('[data-nu-tab="fluids"]').click(); await nurse.locator('[data-nu-fluid]').click();
    await nurse.locator('#nu-route').selectOption('out|Urine'); await nurse.locator('#nu-volume').fill('300'); await submit(nurse, 'nu-fluid-form');
    assert.ok((await record(nurse)).vitals.some(item => item.values.systolic === 120 && item.values.weight === 73.5));
    await chart(doctor); await care(doctor, 'flowsheet'); await doctor.locator('[data-nu-mode="graph"]').click(); assert.ok(await doctor.locator('svg.nursing-spark polyline').count());
  });
  await check([77, 84], 'Nurse records structured history and approves a labelled demo prevention care plan', async () => {
    await care(nurse, 'nursing-care'); await nurse.locator('[data-nu-tab="plan"]').click();
    await nurse.locator('[data-new-note="nursing-history"]').click();
    assert.equal(await nurse.locator('#note-kind').inputValue(), 'nursing-history');
    await nurse.locator('#nu-a-mobility').selectOption('bed');
    await nurse.locator('.anamnesis-prior summary').click();
    await nurse.locator('[data-carry]').click();
    assert.equal(await nurse.locator('#nu-a-mobility').inputValue(), 'bed');
    assert.equal(await nurse.locator('#nu-a-pain').inputValue(), '');
    assert.equal(await nurse.locator('#nu-a-selfCare').inputValue(), 'some');
    await nurse.locator('#note-copy-reviewed').check();
    await nurse.locator('[data-history-field="2"]').fill('Vajab abi pööramisel.');
    await nurse.locator('[data-note-save-final]').click();
    await nurse.locator('#note-form').waitFor({ state: 'hidden' });
    const history = (await record(nurse)).notes.findLast(note => note.kind === 'nursing-history');
    assert.match(history.body, /Vajab abi pööramisel/);
    assert.equal(history.copiedFrom.id, 'NUR-SEED-1');
    await nurse.locator('[data-nu-problem]').click(); await nurse.locator('#nu-diagnosis').selectOption('ND-MOB'); await nurse.locator('#nu-goal').fill('Säilitada terve nahk.');
    for (const field of await nurse.locator('[name="nu-int"]').all()) if (await field.isChecked()) await field.uncheck();
    await nurse.locator('[name="nu-int"][value="reposition"]').check(); await nurse.locator('#nu-every-reposition').selectOption('2');
    assert.match(await nurse.locator('#nu-problem-form').innerText(), /Soovitatud viimase õendusanamneesi ja riskiskooride põhjal/); await submit(nurse, 'nu-problem-form');
    assert.ok((await workspace(nurse)).nursing.entries.some(item => item.patientId === maya && item.kind === 'problem' && item.diagnosisId === 'ND-MOB'));
  });
  await check([], 'Nurse finds the safety diagnosis and schedules a single reassessment', async () => {
    const start = '2026-12-04T08:30:00Z', reviewAt = '2026-12-05T08:00:00Z';
    const specialty = (kind, values) => doctor.request.post(url + '/api/ehr/specialties', { headers: { 'X-Demo-Role': 'clinician' }, data: { patientId: maya, encounterId: 'current', kind, values } });
    const observation = await specialty('observation', { start, observationLevel: 'Continuous 1:1', observationMinutes: 15, nurseId: 'demo-jaana', orderedById: 'demo-andres', reason: 'Fictional teaching case' });
    assert.ok(observation.ok(), await observation.text());
    await chart(nurse); await care(nurse, 'nursing-care'); await nurse.locator('[data-nu-tab="plan"]').click();
    await nurse.locator('[data-nu-problem=""]').click();
    const search = nurse.locator('[data-search-select="nu-diagnosis"] [data-choice-search]');
    await search.fill('enesetapu risk');
    await search.press('Enter');
    assert.equal(await nurse.locator('#nu-diagnosis').inputValue(), 'ND-SUI');
    await close(nurse);
    const safety = await specialty('safetyPlan', { time: start, risks: ['Suicide', 'Self-harm'], riskLevel: 'High', concerns: 'Fictional teaching case', warningSigns: 'Discussed', coping: 'Discussed', support: 'Discussed', contact: 'Discussed', responsibleId: 'demo-andres', reviewAt });
    assert.ok(safety.ok(), await safety.text());
    await chart(nurse); await care(nurse, 'nursing-care'); await nurse.locator('[data-nu-tab="plan"]').click();
    await nurse.locator('[data-nu-problem=""]').click();
    assert.equal(await nurse.locator('#nu-diagnosis').inputValue(), 'ND-SUI');
    assert.match(await nurse.locator('#nu-safety-context').innerText(), /15/);
    for (const field of await nurse.locator('[name="nu-int"]').all()) if (await field.isChecked()) await field.uncheck();
    await nurse.locator('[name="nu-int"][value="safety-reassessment"]').check();
    await nurse.locator('#nu-due-safety-reassessment').fill('04.12.2026 17:45');
    await submit(nurse, 'nu-problem-form');
    const problem = (await workspace(nurse)).nursing.entries.find(item => item.patientId === maya && item.diagnosisId === 'ND-SUI');
    assert.deepEqual(problem.interventions, [{ id: 'safety-reassessment', dueAt: '2026-12-04T15:45:00.000Z' }]);
    const card = nurse.locator('.nursing-problem').filter({ has: nurse.locator(`[data-nu-plan="${problem.id}"]`) });
    assert.equal(await card.locator('[data-spc-record]').count(), 2);
    assert.equal(await card.locator('.dose-chip').count(), 1);
    assert.match(await card.locator('.dose-chip').innerText(), /17:45/);
    const english = await staff('demo-jaana', 'en');
    try {
      await chart(english); await care(english, 'nursing-care'); await english.locator('[data-nu-tab="plan"]').click();
      const saved = english.locator('.nursing-problem').filter({ has: english.locator(`[data-nu-plan="${problem.id}"]`) });
      assert.match(await saved.innerText(), /Continuous 1:1/);
      assert.match(await saved.innerText(), /Reassess suicide and self-harm risk/);
    } finally { await english.context().close(); }
  });
  await check([], 'Nursing report history permits a reasoned correction by the reporter only', async () => {
    const current = await workspace(nurse);
    const time = new Date(Date.parse(current.now) - 600000).toISOString();
    const earlier = new Date(Date.parse(time) - 240000).toISOString();
    const report = await nurse.request.post(url + '/api/ehr/incidents', { headers: { 'X-Demo-Role': 'clinician' }, data: {
      patientId: maya, encounterId: 'current', typeId: 'inc-fall', time,
      harm: 'No harm', description: 'Libises voodi kõrval. Vigastusi ei olnud.',
    } });
    assert.equal(report.ok(), true, await report.text());
    const incident = (await report.json()).admin.incidents.find(item => item.patientId === maya && item.time === time);
    assert.ok(incident);
    await chart(nurse); await care(nurse, 'nursing-care'); await nurse.locator('[data-nu-tab="plan"]').click();
    const reports = nurse.locator('#workspace [data-adm-incident-reports]:visible');
    assert.match(await reports.innerText(), /Minu juhtumiteated/);
    await reports.click();
    await nurse.locator('dialog [data-adm-incident="' + incident.id + '"]').click();
    await nurse.locator('dialog [data-adm-incident-correct]').click();
    const [day, at] = tallinnMinute(earlier).split('T');
    await nurse.locator('#adm-correct-incident-time').fill(day.split('-').reverse().join('.') + ' ' + at);
    await nurse.locator('#adm-correct-incident-reason').fill('Kontrollitud vaatluslehelt.');
    await submit(nurse, 'adm-correct-incident-form');
    await nurse.locator('dialog [data-adm-incident-correct]').waitFor();
    assert.match(await nurse.locator('dialog[open]').innerText(), /Kontrollitud vaatluslehelt/);
    const revised = (await workspace(nurse)).admin.incidents.find(item => item.id === incident.id);
    assert.equal(tallinnMinute(revised.time), tallinnMinute(earlier));
    assert.equal(revised.log.at(-1).previousTime, time);
    await close(nurse);
    assert.ok(!(await workspace(next)).admin.incidents.some(item => item.id === incident.id));
  });
  let nursingOrders;
  await check([78], 'Doctor assigns five nursing orders; nurse filters ward and completes three together', async () => {
    await workarea(doctor, 'tasks');
    for (let index = 1; index <= 5; index++) {
      await doctor.locator('[data-pc-task-new]').first().click(); await doctor.locator('#pc-task-patient').selectOption(maya); await selectStaff(doctor, 'pc-task-assignee', 'demo-jaana');
      await doctor.locator('#pc-task-label').fill('Õenduskorraldus ' + index); await submit(doctor, 'pc-task-create-form');
    }
    nursingOrders = (await workspace(doctor)).tasks.filter(task => task.label.startsWith('Õenduskorraldus ')); assert.equal(nursingOrders.length, 5);
    await nurse.reload(); await workarea(nurse, 'tasks'); await nurse.locator('[data-pc-task="ward"]').selectOption('Ward 4B');
    for (const task of nursingOrders.slice(0, 3)) await nurse.locator(`[data-pc-select-task="${task.id}"]`).check();
    await nurse.locator('[data-pc-complete-selected]').click(); await nurse.locator(`[data-pc-select-task="${nursingOrders[0].id}"]`).waitFor({ state: 'hidden' });
    const data = await workspace(nurse); assert.equal(nursingOrders.filter(task => data.tasks.find(row => row.id === task.id).status === 'open').length, 2);
  });
  await check([79], 'Nurse registers cannula and catheter using safety checklists and sees reminders', async () => {
    await chart(nurse); await care(nurse, 'nursing-care'); await nurse.locator('[data-nu-tab="devices"]').click();
    for (const type of ['pvc', 'urinary']) {
      await nurse.locator('[data-nu-device]').click(); await nurse.locator('#nu-type').selectOption(type); await nurse.locator('#nu-site').fill(type === 'pvc' ? 'Parem käsivars' : 'Kusepõis');
      for (const item of await nurse.locator('[name="nu-check"]').all()) await item.check(); await nurse.locator('#nu-every').selectOption('4'); await submit(nurse, 'nu-device-form');
    }
    assert.match(await nurse.locator('#workspace').innerText(), /kontroll|vajadus/i);
  });
  await check([80, 90], 'Nurse records Braden, Morse, NRS-2002, GUSS, VAS, RASS and CAM-ICU', async () => {
    for (const id of ['braden', 'morse', 'nrs2002', 'guss', 'vas', 'rass', 'camicu']) { await scores(nurse, id); if (id === 'vas') await nurse.locator('#pc-item-vas').fill('60'); await scoreFill(nurse, id === 'rass' ? { level: 4 } : id === 'camicu' ? { acute: 1, inattention: 1, rass: 5, thinking: 1 } : {}); }
    const data = await record(nurse); assert.equal(new Set(data.scores.map(item => item.scoreId)).size, 7); assert.equal(data.scores.find(item => item.scoreId === 'vas').total, 60);
    await scores(nurse, 'camicu'); assert.ok(await nurse.locator('.pc-previous').count()); await close(nurse);
    await detail(nurse, 'location', { 'detail-ward': 'ICU', 'detail-bed': '1' });
    await scores(nurse, 'nrs2002'); await scoreFill(nurse, { nutrition: 1, disease: 1, age: 1 });
    await care(nurse, 'chart'); await more(nurse, '[data-pc-scores]'); const last = (await record(nurse)).scores.at(-1); await nurse.locator(`[data-pc-result="${last.id}"]`).click(); assert.equal(await nurse.locator('svg.pc-score-trend').count(), 1); await close(nurse);
  });
  let wound;
  await check([81], 'Nurse marks a wound, records two comma-decimal measurements and links a photograph', async () => {
    await more(nurse, '[data-pc-body]'); await nurse.locator('[data-pc-body-svg]').click({ position: { x: 70, y: 170 } }); await nurse.locator('#pc-mark-kind').selectOption('Wound'); await nurse.locator('#pc-mark-comment').fill('Operatsioonihaav');
    for (const view of ['Back', 'Front']) { await nurse.locator('[data-pc-view="' + view + '"]').click(); assert.equal(await nurse.locator('#pc-mark-kind').inputValue(), 'Wound'); assert.equal(await nurse.locator('#pc-mark-comment').inputValue(), 'Operatsioonihaav'); }
    await nurse.locator('[data-pc-body-svg]').click({ position: { x: 70, y: 170 } }); assert.equal(await nurse.locator('#pc-mark-kind').inputValue(), 'Wound'); assert.equal(await nurse.locator('#pc-mark-comment').inputValue(), 'Operatsioonihaav');
    await nurse.locator('button[form="pc-body-form"]').click(); await nurse.locator('[data-pc-wound]').last().waitFor();
    wound = (await record(nurse)).bodyMarks.at(-1);
    for (const length of ['3,2', '2,8']) { await nurse.locator(`[data-pc-wound="${wound.id}"]`).click(); await nurse.locator('#pc-wound-lengthCm').fill(length); await nurse.locator('#pc-wound-widthCm').fill('1,5'); await nurse.locator('#pc-wound-depthCm').fill('0,3'); await submit(nurse, 'pc-wound-form'); }
    await nurse.locator('[data-pc-body-svg]').click({ position: { x: 90, y: 210 } }); await nurse.locator('#pc-mark-kind').selectOption('Pressure ulcer'); await nurse.locator('#pc-mark-comment').fill('Lamatis'); const pressureSaved = nurse.waitForResponse(response => response.url().endsWith('/api/ehr/body-marks') && response.request().method() === 'POST'); await nurse.locator('button[form="pc-body-form"]').click(); await pressureSaved; await nurse.locator('.pc-mark-list').getByText('Lamatis', { exact: false }).first().waitFor();
    await nurse.locator(`[data-ix-body-mark="${wound.id}"]`).click();
    await nurse.locator('#ix-file').setInputFiles({ name: 'wound.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jA1kAAAAASUVORK5CYII=', 'base64') }); await nurse.locator('#ix-title').fill('Haava lähtefoto'); await submit(nurse, 'ix-attach-form');
    await more(nurse, '[data-pc-body]'); assert.match(await nurse.locator('.pc-mark-list').innerText(), /3,2 × 1,5 × 0,3/); assert.match(await nurse.locator('.pc-mark-list').innerText(), /Haava lähtefoto/);
    await nurse.locator(`[data-pc-remove-mark="${wound.id}"]`).click(); await nurse.locator('#pc-remove-reason').fill('Parandus: vale paik'); await submit(nurse, 'pc-remove-form');
    await nurse.locator('#pc-show-removed').check(); assert.match(await nurse.locator('.pc-mark-list').innerText(), /Parandus: vale paik/); await close(nurse);
  });
  await check([82], 'Nurse saves handover and discharge summaries and sends actual nursing content to demo TIS', async () => {
    await care(nurse, 'nursing-care'); await nurse.locator('[data-nu-tab="handover"]').click(); await nurse.locator('[data-nu-summary="handover"]').click(); assert.ok((await nurse.locator('#nu-summary-text').inputValue()).length > 100); await submit(nurse, 'nu-summary-form');
    await nurse.locator('[data-nu-tab="plan"]').click();
    await nurse.locator('[data-nu-summary="discharge"]').click();
    const editor = nurse.locator('.rich-text-editor:has(#nu-summary-text) .rich-text-surface');
    await editor.press('Control+End');
    await nurse.keyboard.insertText(' Täpsustatud õendusplaan.');
    await nurse.locator('#nu-recommend').fill('Haava kontroll kahe päeva pärast.');
    await nurse.locator('#nu-recommend').blur();
    assert.match(await nurse.locator('#nu-summary-text').inputValue(), /Täpsustatud õendusplaan/);
    await submit(nurse, 'nu-summary-form');
    await nurse.locator('[data-nu-send-discharge]').click();
    await submit(nurse, 'ix-exchange-form');
    await nurse.locator('dialog[open]').filter({ hasText: /Vastu võetud/ }).waitFor();
    const message = (await workspace(nurse)).interop.messages.at(-1);
    assert.equal(message.status, 'Accepted');
    const detail = await (await nurse.request.get(url + '/api/ehr/interface-messages/' + message.id)).json();
    const { nursingSummary } = JSON.parse(detail.request);
    assert.ok(nursingSummary.notes.length >= 2);
    assert.ok(nursingSummary.notes.some(note => note.body.includes('Täpsustatud õendusplaan.') && note.body.includes('Haava kontroll kahe päeva pärast.')));
    await close(nurse);
  });
  await check([83], 'Nurse orders diabetes/gluten-free meals, supplement and an enteral nutrition plan', async () => {
    await specialty(nurse, 'nutrition', 'dietOrder'); await nurse.locator('[data-multi="spc-restrictions"][value="diabetic"]').check(); await nurse.locator('[data-multi="spc-restrictions"][value="gluten"]').check();
    for (const meal of ['breakfast', 'lunch', 'dinner']) await nurse.locator(`[data-multi="spc-meals"][value="${meal}"]`).check(); await nurse.locator('#spc-supplementId').selectOption('ons-compact'); await nurse.locator('.rich-text-editor:has(#spc-note) .rich-text-surface').fill('Lisatoit ja gluteenivaba eine.'); await submit(nurse, 'spc-form');
    await nurse.locator('[data-spc-kitchen=""]').click(); await nurse.locator('.header-patient[data-patient-context="DEMO-2048"]').waitFor(); assert.match(await nurse.locator('dialog').innerText(), /Lisatoit ja gluteenivaba eine/); await close(nurse);
    await specialty(nurse, 'nutrition', 'nutritionPlan'); await nurse.locator('#spc-heightCm').fill('170'); await nurse.locator('#spc-kcalPerKg').fill('25'); await nurse.locator('#spc-proteinPerKg').fill('1,2'); await nurse.locator('#spc-fluidPerKg').fill('30'); await nurse.locator('#spc-route').selectOption('Enteral'); await nurse.locator('#spc-productId').selectOption('ons-compact'); await nurse.locator('#spc-hours').fill('20'); await nurse.locator('.rich-text-editor:has(#spc-goals) .rich-text-surface').fill('Toita sondi kaudu ja hinnata taluvust.'); await submit(nurse, 'spc-form');
    const plan = (await record(nurse)).specialties.filter(item => item.kind === 'nutritionPlan').at(-1); await nurse.locator(`#workspace [data-spc-record="${plan.id}"]`).click(); await nurse.locator('[data-spc-act="sign"]').click(); await close(nurse);
  });
  await check([84], 'Overdue repositioning stays undone while next-shift nurse receives a high-priority task', async () => {
    await nurse.request.post(url + '/api/ehr/simulation/clock', { data: { now: '2026-12-04T14:00' } }); await nurse.reload(); await chart(nurse); await care(nurse, 'nursing-care');
    const handoff = nurse.locator('[data-nu-care-handover*="|reposition|"]').first();
    const group = handoff.locator('xpath=ancestor::details[1]');
    await group.locator('summary').click();
    await handoff.click(); await selectStaff(nurse, 'pc-task-assignee', 'demo-piret'); await submit(nurse, 'pc-task-create-form');
    const task = (await workspace(nurse)).tasks.find(task => task.source); assert.equal(task.assignedTo, 'demo-piret'); assert.equal(task.priority, 'High'); assert.equal(task.source.interventionId, 'reposition');
    await next.reload(); await workarea(next, 'tasks');
    await next.locator('[data-task-scope="assigned"]').click();
    await next.locator(`[data-pc-assign-task="${task.id}"]`).waitFor();
    assert.match(await nurse.locator('#workspace .nu-slot-group summary').allInnerTexts().then(rows => rows.join(' ')), /Piret Nõmm/);
  });
  await check([85], 'Monitor wristband guard, import, unlink and same-bed reuse keep readings with each patient', async () => {
    const importMonitor = async patientId => {
      const [response] = await Promise.all([
        nurse.waitForResponse(item => item.request().method() === 'POST' && item.url() === `${url}/api/ehr/icu/${patientId}/monitor`),
        nurse.locator('[data-icu="monitor"]').click(),
      ]);
      assert.ok(response.ok(), await response.text());
    };
    await detail(nurse, 'careProfile', { 'detail-care-profile': 'Intensive care' }); await care(nurse, 'icu'); await nurse.locator('[data-icu="monitor-link"]').click(); await nurse.locator('#icu-monitor-wristband').fill('DEMO-2051'); await nurse.locator('button[form="icu-monitor-link"]').click(); await nurse.locator('#dialog-error').waitFor({ state: 'visible' });
    await nurse.locator('#icu-monitor-wristband').fill(maya); await submit(nurse, 'icu-monitor-link'); await importMonitor(maya);
    const first = (await record(nurse)).vitals.filter(item => /Bedside monitor/.test(item.source || '')); assert.ok(first.length);
    async function releaseAfterCleaning(bedId) {
      assert.equal((await workspace(nurse)).bedStatuses[bedId], 'Cleaning');
      const response = await doctor.request.put(url + '/api/ehr/beds/' + bedId, {
        headers: { 'X-Demo-Role': 'clinician' }, data: { status: 'Available' },
      });
      assert.ok(response.ok(), await response.text());
    }
    await releaseAfterCleaning('4b-12');
    await nurse.locator('[data-icu="monitor-unlink"]').click(); await nurse.locator('[data-icu="monitor-link"]').waitFor(); await chart(nurse); await detail(nurse, 'location', { 'detail-ward': 'Ward 4B', 'detail-bed': '12' });
    await releaseAfterCleaning('icu-1');
    await chart(nurse, 'DEMO-2051'); await detail(nurse, 'location', { 'detail-ward': 'ICU', 'detail-bed': '1' }); await detail(nurse, 'careProfile', { 'detail-care-profile': 'Intensive care' }); await care(nurse, 'icu'); await nurse.locator('[data-icu="monitor-link"]').click(); await nurse.locator('#icu-monitor-wristband').fill('DEMO-2051'); await submit(nurse, 'icu-monitor-link'); await importMonitor('DEMO-2051');
    const second = (await record(nurse, 'DEMO-2051')).vitals; assert.ok(second.some(item => /Bedside monitor/.test(item.source || ''))); assert.ok(second.every(item => !first.some(previous => previous.id === item.id)));
  });
  await check([86], 'Respiratory support changes CPAP to nasal cannula with its earlier values in history', async () => {
    await chart(nurse); await specialty(nurse, 'intensiveCare', 'respiratorySupport');
    assert.equal(await nurse.locator('#spc-mode').inputValue(), 'Invasive mechanical ventilation');
    for (const id of ['ventilatorMode', 'tidalVolume', 'setRate', 'peep', 'fio2']) assert.ok(await nurse.locator('#spc-' + id).isVisible());
    await nurse.locator('#spc-changedAt').fill('04.12.2026 09:00');
    await nurse.locator('#spc-mode').selectOption('CPAP'); await nurse.locator('#spc-pressure').fill('8'); await nurse.locator('#spc-fio2').fill('40'); await submit(nurse, 'spc-form');
    const support = (await record(nurse)).specialties.find(item => item.kind === 'respiratorySupport'); await nurse.locator(`#workspace [data-spc-record="${support.id}"]`).click(); await nurse.locator('[data-spc-edit]').click();
    assert.equal(await nurse.locator('#spc-mode').inputValue(), 'CPAP', 'Editing retains the recorded mode');
    await nurse.locator('#spc-mode').selectOption('Nasal cannula'); assert.equal(await nurse.locator('#spc-pressure').isVisible(), false); assert.equal(await nurse.locator('#spc-pressure').inputValue(), ''); assert.equal(await nurse.locator('#spc-fio2').inputValue(), '40', 'A mode change keeps the settings both modes share'); await nurse.locator('#spc-fio2').fill(''); await nurse.locator('#spc-flow').fill('2'); await submit(nurse, 'spc-form');
    await close(nurse);
    await nurse.locator(`#workspace [data-spc-record="${support.id}"]`).click();
    const trend = nurse.locator('dialog .resp-trends');
    const reading = key => trend.locator(`[data-resp-key="${key}"] strong`).innerText();
    assert.equal(await reading('flow'), '2');
    assert.equal(await reading('fio2'), '–');
    await trend.locator('[data-resp-step="-1"]').press('Enter');
    assert.equal(await reading('fio2'), '40');
    assert.equal(await reading('pressure'), '8');
    assert.equal(await reading('flow'), '–');
    await trend.locator('[data-resp-step="last"]').click();
    assert.equal(await reading('flow'), '2');
    await trend.locator('summary').click();
    assert.equal(await trend.locator('li:visible').count(), 2);
    const history = await (await nurse.request.get(url + `/api/ehr/patients/${maya}/history`)).json(); assert.ok(history.history.some(item => item.entityId === support.id && item.before?.values.mode === 'CPAP' && item.after.values.flow === 2)); await close(nurse);
  });
  await check([87], 'Doctor replaces running saline with 60 mL/h and KCl; nurse and pump show 20 mmol/L', async () => {
    await chart(doctor); await care(doctor, 'medications'); await doctor.locator('[data-action="new-prescription"]').click(); await doctor.locator('#rx-search').fill('saline'); await doctor.locator('[data-rx-pick="saline"]').click(); await doctor.locator('#rx-dose').fill('500 mL'); await doctor.locator('#rx-frequency').selectOption('Continuous'); await doctor.locator('#rx-rate').fill('50'); assert.match(await doctor.locator('#rx-infusion').innerText(), /Ühekordne manustamine/); await submit(doctor, 'rx-form');
    const original = (await record(doctor)).medications.find(item => item.drugId === 'saline' && item.status === 'Active');
    async function infusion(id, action) { await chart(nurse); await care(nurse, 'medications'); await nurse.locator('[data-med-view="list"]').click(); await nurse.locator(`[data-med="${id}"]`).first().click(); await nurse.locator('[data-infusion]').click(); await nurse.locator('#infusion-action').selectOption(action); await submit(nurse, 'infusion-form'); }
    await infusion(original.id, 'started'); await doctor.locator(`[data-med="${original.id}"]`).first().click(); await doctor.locator('[data-change-med]').click(); await doctor.locator('#rx-rate').fill('60'); await submit(doctor, 'rx-form');
    const rateRecord = await record(doctor), rateOnly = rateRecord.medications.find(item => item.replaces === original.id);
    assert.deepEqual([infusionState(rateRecord, rateOnly).running, infusionState(rateRecord, rateOnly).rate], [true, 50], 'A rate-only replacement preserves the running pump at its actual prior rate');
    await chart(nurse); await care(nurse, 'medications'); await nurse.locator('[data-med-view="list"]').click(); await nurse.locator(`[data-med="${rateOnly.id}"]`).first().click(); await nurse.locator('[data-infusion]').click();
    assert.equal(await nurse.locator('#infusion-action option[value="started"]').count(), 0, 'The nurse is not asked to restart an already running infusion');
    assert.equal(await nurse.locator('#infusion-action option[value="rate"]').count(), 1); await nurse.locator('#infusion-action').selectOption('rate'); await submit(nurse, 'infusion-form');
    assert.equal(infusionState(await record(nurse), rateOnly).rate, 60);
    await doctor.locator(`[data-med="${rateOnly.id}"]`).first().click(); await doctor.locator('[data-change-med]').click(); await doctor.locator('[data-add-additive]').click(); await doctor.locator('[data-additive]').selectOption('kcl'); await doctor.locator('[data-additive-amount]').selectOption('10 mL'); await submit(doctor, 'rx-form');
    const replacement = (await record(doctor)).medications.find(item => item.replaces === rateOnly.id); await infusion(rateOnly.id, 'stopped'); await infusion(replacement.id, 'started'); await care(nurse, 'icu'); await nurse.locator('[data-icu="pumps"]').click(); await nurse.getByText('20 mmol/L', { exact: false }).waitFor();
    const pumps = (await workspace(nurse)).orIcu.icu.filter(item => item.kind === 'pumps' && item.patientId === maya).at(-1).readings; assert.deepEqual([pumps.find(item => item.medicationId === replacement.id).rate, pumps.find(item => item.medicationId === replacement.id).additives[0].concentrationMmolL], [60, 20]);
    await care(nurse, 'nursing-care');
    await nurse.locator('[data-nu-tab="handover"]').click();
    await nurse.locator('[data-nu-summary="handover"]').click();
    const handover = await nurse.locator('#nu-summary-text').inputValue();
    assert.match(handover, /60 mL\/h.*10 mmol.*Kott tühjeneb.*arvutuslik aeg/);
    await nurse.keyboard.press('Escape');
    await nurse.locator('#nu-summary-text').waitFor({ state: 'hidden' });
  });
  await check([88], 'Nurse adds enteral intake, urine and drainage and corrects one balance entry', async () => {
    await care(nurse, 'nursing-care'); await nurse.locator('[data-nu-tab="fluids"]').click();
    for (const [route, volume] of [['in|Enteral', '500'], ['out|Urine', '300'], ['out|Drain', '200']]) { await nurse.locator('[data-nu-fluid]').click(); await nurse.locator('#nu-route').selectOption(route); await nurse.locator('#nu-volume').fill(volume); await nurse.locator('#nu-note').fill('Bilansi test'); await submit(nurse, 'nu-fluid-form'); }
    const wrong = (await workspace(nurse)).nursing.entries.find(item => item.patientId === maya && item.route === 'Drain' && item.note === 'Bilansi test'); nurse.once('dialog', dialog => dialog.accept()); await nurse.locator(`[data-nu-error="${wrong.id}"]`).click(); await nurse.locator(`[data-nu-error="${wrong.id}"]`).waitFor({ state: 'hidden' }); assert.equal((await workspace(nurse)).nursing.entries.find(item => item.id === wrong.id).status, 'Entered in error'); await nurse.locator('.nu-chart svg[role="img"]').waitFor();
  });
  await check([89], 'Nurse sees missing TISS input, corrects the score and sees one derived demo billing code', async () => {
    await care(nurse, 'icu'); await nurse.locator('[data-icu="tiss"]').click(); await nurse.locator('button[form="icu-tiss-form"]').click(); await nurse.locator('#dialog-error').waitFor({ state: 'visible' });
    for (const id of ['t4-2', 't4-16', 't3-7', 't3-17', 't1-1']) await nurse.locator(`[name="icu-tiss"][value="${id}"]`).check(); await submit(nurse, 'icu-tiss-form'); await nurse.locator('[data-icu="tiss"]').click(); for (const item of await nurse.locator('[name="icu-tiss"]').all()) if (await item.isChecked()) await item.uncheck(); await nurse.locator('[name="icu-tiss"][value="t1-1"]').check(); await submit(nurse, 'icu-tiss-form');
    await care(nurse, 'chart'); await clickChartControl(nurse.locator('[data-bil-open]').first()); assert.match(await nurse.locator('dialog').innerText(), /DEMOTISS1/); await close(nurse); assert.equal((await workspace(nurse)).orIcu.icu.filter(item => item.kind === 'tiss' && item.patientId === maya).length, 1);
  });
  await check([90], 'Daily delirium tasks hand over to the next nurse and require a score before completion', async () => {
    await workarea(doctor, 'tasks'); await doctor.locator('[data-pc-task-new]').first().click(); await doctor.locator('#pc-task-patient').selectOption(maya); await selectStaff(doctor, 'pc-task-assignee', 'demo-jaana'); await doctor.locator('#pc-task-label').fill('Igapäevane deliiriumi hindamine'); await doctor.locator('#pc-task-score').selectOption('camicu'); await doctor.locator('#pc-task-count').fill('2'); await submit(doctor, 'pc-task-create-form');
    const task = (await workspace(doctor)).tasks.find(task => task.label === 'Igapäevane deliiriumi hindamine'); await nurse.reload(); await workarea(nurse, 'tasks'); await nurse.locator(`[data-pc-assign-task="${task.id}"]`).click(); await selectStaff(nurse, 'pc-task-assignee', 'demo-piret'); await nurse.locator('#pc-task-reason').fill('Üleandmine järgmisele vahetusele'); await submit(nurse, 'pc-task-assign-form');
    await next.reload(); await workarea(next, 'tasks'); await next.locator('[data-task-scope="assigned"]').click(); await next.locator(`[data-pc-score-task="${task.id}"]`).click(); await scoreFill(next, { acute: 1, inattention: 1, rass: 5, thinking: 1 }); const data = await workspace(next); assert.equal(data.tasks.find(item => item.id === task.id).status, 'done'); assert.ok(data.tasks.some(item => item.label === task.label && item.status === 'open'));
    await chart(next); await more(next, '[data-pc-scores]'); const result = (await record(next)).scores.at(-1); await next.locator(`[data-pc-result="${result.id}"]`).click(); assert.equal(await next.locator('.pc-score-trend').count(), 1); await close(next);
  });
  await check([91], 'Doctor books recurring dialysis, nurse links a completed session and fluid removal', async () => {
    await chart(doctor); await care(doctor, 'chart'); await clickChartControl(doctor.locator('.care-nav [data-care="specialties"]')); await clickChartControl(doctor.locator('[data-spc-hub="dialysis"]')); await doctor.locator('[data-spc-dialysis-series]').click(); await doctor.locator('#spc-series-sessions').fill('3'); await doctor.locator('#spc-series-from').fill('2026-12-07'); await doctor.locator('button[form="spc-series-form"]').click(); await doctor.locator('#spc-series-form').waitFor({ state: 'hidden' });
    const bookings = (await workspace(doctor)).outpatient.appointments.filter(item => item.patientId === maya && item.room === 'Dialysis station 1'); assert.equal(bookings.length, 3); await close(doctor);
    await chart(nurse); await specialty(nurse, 'dialysis', 'dialysisSession'); await nurse.locator('#spc-appointmentId').selectOption(bookings[0].id); await nurse.locator('#spc-start').fill('04.12.2026 08:00');
    for (const [id, value] of Object.entries({ minutes: '240', dryWeight: '72', preWeight: '74', postWeight: '72', ufMl: '2000' })) await nurse.locator('#spc-' + id).fill(value); await submit(nurse, 'spc-form');
    const session = (await record(nurse)).specialties.find(item => item.kind === 'dialysisSession'); assert.equal(session.values.ufMl, 2000); assert.equal(session.values.appointmentId, bookings[0].id); await close(nurse); await care(nurse, 'nursing-care'); await nurse.locator('[data-nu-tab="fluids"]').click(); assert.match(await nurse.locator('#workspace').innerText(), /Dialüüsi ultrafiltratsioon 2000/);
  });
  assert.deepEqual(errors, [], 'No script errors during the nursing UI playthrough');
} finally {
  const destination = path.join(root, '.local-data', 'clinical-review');
  await mkdir(destination, { recursive: true });
  const tasks = Array.from({ length: 16 }, (_, index) => index + 76).map(id => { const checks = results.filter(result => result.ids.includes(id)); return { id, ui: !checks.length ? 'BLOCKED' : checks.every(result => result.ui === 'OK') ? 'OK' : 'BLOCKED', actions: checks.reduce((sum, result) => sum + result.actions, 0), findings: checks.filter(result => result.error).map(result => ({ what: result.error, severity: 'blocker', where: result.name })) }; });
  await writeFile(path.join(destination, process.env.EHR_UI_MOBILE === '1' ? 'ui-results-E-mobile.json' : 'ui-results-E.json'), JSON.stringify({ viewport: process.env.EHR_UI_MOBILE === '1' ? 'mobile' : 'desktop', tasks, results, errors }, null, 2));
  if (server.exitCode === null && server.signalCode === null) { const exited = once(server, 'exit'); server.kill('SIGKILL'); await exited; }
  await browser?.close();
  assert.equal(path.dirname(directory), path.resolve(tmpdir()));
  await removeTestSite(directory);
}
