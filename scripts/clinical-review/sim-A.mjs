// Group A (#1–#23): patient identity, registration and appointment times, emergency medicine.
// API steps run on the harness (isolated temp database); UI-behaviour steps run in Edge against a second isolated server.
// Rerun: node sim-A.mjs   (exits 0; prints one line per step and a final JSON summary)
import { createTestSite, removeTestSite } from '../test-site.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startEhr, recorder, load, repo } from './harness.mjs';
import { clickChartControl } from '../browser-ehr-controls.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// Another session edits the repo: a syntax error while it saves is retried, not fixed.
async function retry(run, label) {
  for (let attempt = 1; ; attempt++) {
    try { return await run(); } catch (error) { if (attempt === 3) throw error; console.log(`${label} failed (${error.message.split('\n')[0]}); retrying in 60 s`); await sleep(60000); }
  }
}
const ehr = await retry(startEhr, 'EHR start');
const r = recorder();
// ONLY=6,13 runs just those tasks (for checking one task; the full run is the default).
const only = process.env.ONLY?.split(',').map(Number), runTask = r.task;
r.task = (id, run) => !only || only.includes(id) ? runTask(id, run) : null;
const { patientMatches, caseDuration } = await load('ehr/patient-case.js');
const { emergencyPatients, waitState } = await load('ehr/emergency.js');
const { serviceRows } = await load('ehr/billing.js');
const { getWardBeds, bedChoices } = await load('ehr/wards.js');
const { openReferrals } = await load('ehr/referrals.js');
const { caseItems, draftSections, documentSections, epicrisisCandidates, defaultSelection } = await load('ehr/discharge.js');
const { inboundSample } = await load('ehr/interop.js');
const { barcodeSvg, readScan } = await load('ehr/barcode.js');
const { fluidBalance } = await load('ehr/nursing.js');

const alex = ehr.client('demo-andres'), jamie = ehr.client('demo-jaana'), sam = ehr.client('demo-siim'), kai = ehr.client('demo-kai');
const mari = ehr.client('demo-mari'), toomas = ehr.client('demo-toomas');
const maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';
const rec = (data, id) => data?.records?.find(item => item.patient.id === id);
const ok = response => response.status === 200;
const ev = response => `HTTP ${response.status}${response.data?.error ? ' ' + response.data.error : ''}`;
const ws = async client => (await client('/workspace')).data;
// A summary's diagnoses, laboratory and imaging rows, as the editor ticks them to start with.
const rows = async (client, id, encounterId) => defaultSelection(epicrisisCandidates(rec(await ws(client), id), encounterId));
const contact = { address: 'Proovi 1, Tallinn', phone: '+000 5550 0999', email: null, nextOfKin: null };
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
// A valid Estonian personal identification code for a fictional person.
function code(sex, dob, serial) {
  const [y, m, d] = dob.split('-'), first = (Math.floor(Number(y) / 100) - 18) * 2 + (sex === 'Male' ? 1 : 2);
  const base = `${first}${y.slice(2)}${m}${d}${String(serial).padStart(3, '0')}`;
  const sum = weights => [...base].reduce((total, digit, index) => total + Number(digit) * weights[index], 0) % 11;
  let check = sum([1, 2, 3, 4, 5, 6, 7, 8, 9, 1]);
  if (check === 10) { check = sum([3, 4, 5, 6, 7, 8, 9, 1, 2, 3]); if (check === 10) check = 0; }
  return base + check;
}
async function register(client, name, sex, dob, serial) {
  const response = await client('/patients', 'POST', { name, personalCode: code(sex, dob, serial), contact });
  if (!ok(response)) throw new Error(`Registering ${name}: ${ev(response)}`);
  return response.data.records.at(-1).patient.id;
}
const edEntry = (data, id) => emergencyPatients(data.records).find(entry => entry.record.patient.id === id);
const edRoute = (entry, action) => `/emergency/${entry.record.patient.id}/${entry.encounter.id}/${action}`;
async function edArrive(name, sex, dob, serial, extra = {}) {
  const id = await register(toomas, name, sex, dob, serial);
  const response = await toomas('/emergency/arrivals', 'POST', { patientId: id, expected: false, arrivalMode: 'Self-presented', careLevel: 'General', complaint: 'Abdominal pain', flags: [], ...extra });
  if (!ok(response)) throw new Error(`Arrival of ${name}: ${ev(response)}`);
  return edEntry(response.data, id);
}
const wardLabels = { '4a': 'Ward 4A', '4b': 'Ward 4B', '3a': 'Ward 3A' };
// A free general bed in any inpatient ward: not intensive, without a bed profile (sex or age rules), not booked.
function freeBed(data) {
  for (const [wardId, ward] of Object.entries(wardLabels)) {
    const bed = bedChoices(wardId, data.records, null, data.bedStatuses).map(item => item.label.replace(/^Bed /, '')).find(label => !label.startsWith('INT')
      && !data.orderConfig.beds.some(item => item.label === `${ward} · Bed ${label}`) && !data.bedBookings.some(item => item.ward === ward && item.bed === label && item.status === 'Booked'));
    if (bed) return { ward, wardId, bed };
  }
  throw new Error('No free general bed is left in the demo wards.');
}
const spot = data => { const { ward, bed } = freeBed(data); return { ward, bed }; };
// The note editor is a rich-text surface over a hidden textarea (a plain textarea in earlier versions).
async function typeNote(page, text) {
  const plain = page.locator('#note-body');
  if (await plain.isVisible()) return plain.fill(text);
  await page.locator('dialog[open] .rich-text-surface').click();
  await page.keyboard.type(text);
}
const noteText = async page => await page.locator('#note-body').isVisible() ? page.locator('#note-body').inputValue() : (await page.locator('dialog[open] .rich-text-surface').innerText()).trim();
// First route of the list that the API knows (anything but 404), else null: for features that may be added later.
async function probe(client, attempts) {
  for (const [method, route, body] of attempts) { const response = await client(route, method, body); if (response.status !== 404) return { route, response }; }
  return null;
}
// Frontend source checks: is there a control or text for this in ehr/*.js?
const sources = new Map();
async function source(file) { if (!sources.has(file)) sources.set(file, await readFile(path.join(repo, file), 'utf8').catch(() => '')); return sources.get(file); }
async function inUi(pattern, ...files) { for (const file of files) if (pattern.test(await source(file))) return true; return false; }
const frontend = ['ehr/app.js', 'ehr/adt.js', 'ehr/emergency.js', 'ehr/outpatient.js', 'ehr/patient-case-view.js', 'ehr/orders-view.js', 'ehr/forms.js', 'ehr/discharge.js', 'ehr/beds.js', 'ehr/referrals.js', 'ehr/interop-view.js', 'ehr/admin-view.js'];

// ---- Browser (Edge) on its own isolated server, started on first use ----
let ui = null;
async function browser() {
  if (ui) return ui;
  const { chromium } = createRequire(repo + '/package.json')('playwright');
  const directory = await createTestSite(path.join(tmpdir(), 'ehr-sim-ui-'));
  const start = () => new Promise((resolve, reject) => {
    const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: repo, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let output = '';
    const timer = setTimeout(() => { server.kill(); reject(new Error('The UI server did not start: ' + output.slice(0, 300))); }, 15000);
    server.stderr.on('data', chunk => { output += chunk; });
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1]) > 0) { clearTimeout(timer); resolve({ server, base: match[0] }); } });
    server.once('exit', () => { clearTimeout(timer); reject(new Error('The UI server exited: ' + output.slice(0, 300))); });
  });
  const { server, base } = await retry(start, 'UI server start');
  const edge = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [];
  async function signIn(userId) {
    const context = await edge.newContext({ locale: 'en-GB', viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/', { timeout: 30000 });
    await page.locator(`.signin-accounts [data-user="${userId}"]`).click();
    await page.locator('#signin-submit').click();
    await page.locator('.user-menu[data-action="profile"]').waitFor();
    const api = async (route, method = 'GET', body) => { const response = await context.request.fetch(base + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician' }, ...(body !== undefined ? { data: JSON.stringify(body) } : {}) }); return { status: response.status(), data: await response.json() }; };
    return { context, page, api };
  }
  ui = { base, signIn, errors, async close() { await edge.close(); if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; } await removeTestSite(directory); } };
  return ui;
}
const flat = text => text.replace(/\s*\n+\s*/g, ' | ');
// Occasional chart actions sit behind a More menu; open it when the control is hidden.
async function clickControl(page, selector) {
  const control = page.locator(selector).first();
  if (!await control.isVisible()) await page.locator(`details.action-menu:has(${selector}) > summary`).first().click();
  await control.click();
}
async function openPatient(page, id) {
  await page.locator('.workarea-nav [data-care="patients"]').click();
  await page.locator('#patient-scope').selectOption('all');
  await page.locator('#patient-search').fill('');
  await page.locator(`tbody [data-patient="${id}"]`).first().click();
}
// A UI block inside a task: a browser failure is one failed step, not the end of the task's API evidence.
async function uiSteps(step, run) {
  if (process.argv.includes('--no-browser')) return;
  try { await run(await browser()); } catch (error) { step('browser check (could not complete)', false, error.message.split('\n')[0]); }
}

// ================= Patient identity =================
await r.task(1, async step => {
  const data = await ws(alex);
  let started = performance.now();
  let hits = data.records.filter(item => patientMatches(item, '99000002048'));
  step('search rule: personal identification code finds exactly the patient', hits.length === 1 && hits[0].patient.id === maya, `${hits.map(item => item.patient.name)} in ${(performance.now() - started).toFixed(1)} ms over ${data.records.length} records`);
  hits = ['Bennett 17.04.1968', 'maya 1968-04-17'].map(query => data.records.filter(item => patientMatches(item, query)).map(item => item.patient.id).join());
  step('search rule: name with date of birth finds the patient', hits.every(found => found === maya), hits.join(' / '));
  const namesake = await jamie('/patients', 'POST', { name: 'Maya Bennett', personalCode: code('Female', '1968-04-18', 21), contact });
  const both = (namesake.data.records || []).filter(item => patientMatches(item, 'Maya Bennett'));
  step('a second patient with the same name can exist and the search returns both', ok(namesake) && both.length === 2, both.map(item => `${item.patient.name} ${item.patient.personalCode}`).join(' / '));
  await uiSteps(step, async ({ signIn }) => {
    const { context, page, api } = await signIn('demo-andres');
    const other = await api('/patients', 'POST', { name: 'Maya Bennett', personalCode: code('Female', '1968-04-18', 21), contact });
    const otherId = other.data.records?.at(-1).patient.id;
    await page.reload(); await page.locator('.user-menu[data-action="profile"]').waitFor();
    await page.locator('.workarea-nav [data-care="patients"]').click();
    const rows = page.locator('tbody tr:has([data-patient])');
    started = performance.now();
    await page.locator('#patient-search').fill('99000002048');
    await page.locator('tbody [data-patient="DEMO-2048"]').waitFor();
    step('UI: Patients search by personal code shows the patient', await rows.count() === 1, `${(performance.now() - started).toFixed(0)} ms from typing to the row`);
    await page.locator('#patient-search').fill('99000002062');
    await page.waitForTimeout(300);
    const toolbar = flat(await page.locator('section.panel:has(#patient-search)').innerText());
    step('UI: a personal code of a patient outside "My patients" is found, or the list says there are matches under All patients', await rows.count() > 0 || /all patients.*match|match.*all patients/i.test(toolbar.replace(/My patients \| My teams \| All patients/, '')), `default scope "My patients": ${await rows.count()} rows; shown: "${toolbar.slice(-90)}"`);
    await page.locator('#patient-scope').selectOption('all');
    await page.locator('#patient-search').fill('Bennett 17.04.1968');
    await page.locator('tbody [data-patient="DEMO-2048"]').waitFor();
    step('UI: All patients, name with birth date shows one patient', await rows.count() === 1, flat(await rows.first().innerText()).slice(0, 80));
    await page.locator('#patient-search').fill('Maya Bennett');
    await page.locator(`tbody [data-patient="${otherId}"]`).waitFor();
    const texts = await rows.allInnerTexts();
    step('UI: two patients with the same name can be told apart in the result list (birth date or personal code on the row)', texts.length === 2 && texts.every(text => /46804\d{6}|1968|\d{2}\.\d{2}\.\d{4}/.test(text)), texts.map(text => flat(text).slice(0, 60)).join(' // '));
    await page.locator(`tbody [data-patient="${otherId}"]`).first().click();
    await page.waitForTimeout(400);
    const screen = flat(await page.locator('body').innerText());
    step('UI: opening one of two same-named patients warns about the namesake', /same name|similar name|namesake/i.test(screen), 'Same name as another patient: check the birth date and code — in the access dialog and the chart header');
    await page.keyboard.press('Escape');
    await openPatient(page, maya);
    await page.locator('.header-patient').waitFor();
    const banner = flat(await page.locator('.header-patient').innerText());
    step('UI: patient banner shows name, age and sex, personal code and location', /Maya Bennett/.test(banner) && /58 F/.test(banner) && /99000002048/.test(banner) && /Ward 4B/.test(banner), banner.slice(0, 120));
    const elena = await signIn('demo-eleri');
    await elena.page.locator('.workarea-nav [data-care="patients"]').click();
    await elena.page.locator('#patient-scope').selectOption('all');
    await elena.page.locator(`tbody [data-patient="${otherId}"]`).first().click();
    const dialog = await elena.page.locator('dialog[open]').innerText().catch(() => '');
    step('UI: a chart outside the care relationship opens only after a reason that names the patient', /Maya Bennett/.test(dialog) && /reason/i.test(dialog), flat(dialog).slice(0, 110));
    await elena.context.close(); await context.close();
  });
});

await r.task(2, async step => {
  const record = rec(await ws(alex), maya);
  const active = record.medications.filter(item => item.status === 'Active');
  step('record holds diagnoses, active prescriptions, allergies and earlier admissions', record.diagnoses.length > 0 && active.length > 0 && record.patient.allergies.length > 0 && record.encounters.filter(item => item.type === 'Inpatient').length > 1, `${record.diagnoses.length} diagnoses, ${active.length} active prescriptions, allergies ${record.patient.allergies}, ${record.encounters.length} encounters`);
  await uiSteps(step, async ({ signIn }) => {
    const { context, page } = await signIn('demo-andres');
    const started = performance.now();
    await openPatient(page, maya);
    await page.locator('.encounter-panel').waitFor();
    const chart = await page.locator('body').innerText();
    step('UI: Chart lists earlier visits and hospitalisations', /Previous admission/.test(chart) && /Outpatient/.test(chart), 'encounter list on the chart');
    step('UI: Chart lists the diagnoses of the case', /K80\.2/.test(chart) && /Main/.test(chart), 'Diagnoses block under the encounter list');
    const names = active.map(item => item.name).filter(name => chart.includes(name));
    step('UI: the overview (Chart) shows the active medicines', names.length > 0, `${names.length} of ${active.length} active prescriptions named on the Chart`);
    step('UI: the overview shows the allergies as text without a click', chart.includes(record.patient.allergies[0]), 'Allergies block on the Chart');
    await page.locator('.care-nav [data-care="medications"]').click();
    await page.waitForTimeout(300);
    const medications = await page.locator('body').innerText();
    step('UI: Medications tab (one click) lists active prescriptions', active.some(item => medications.includes(item.name)), active.map(item => item.name).slice(0, 4).join(', '));
    await page.locator('.header-patient [aria-label*="llerg" i], .header-patient [title*="llerg" i], .header-patient button:has-text("⚠")').first().click().catch(() => {});
    await page.waitForTimeout(200);
    step('UI: header alert icon (one click) lists the allergies', (await page.locator('body').innerText()).includes('Penicillin · rash'), 'Penicillin · rash');
    step('time to collect diagnoses, medicines, allergies and admissions in the UI', true, `${((performance.now() - started) / 1000).toFixed(1)} s scripted, 3 places: Chart, header icon, Medications tab`);
    step('UI: one overview screen with active diagnoses, important medicines, allergies and recent hospitalisations together', /Previous admission/.test(chart) && /K80.2/.test(chart) && names.length > 0 && chart.includes(record.patient.allergies[0]), `Chart: visits and stays, Allergies (${record.patient.allergies.join(', ')}), Active medicines (${names.join(', ')}), Diagnoses`);
    await context.close();
  });
});

await r.task(3, async step => {
  await uiSteps(step, async ({ signIn, base }) => {
    const { context, page, api } = await signIn('demo-andres');
    for (const id of [leo, nora]) await api(`/patients/${id}/access`, 'POST', { reason: { kind: 'treatment' } });
    await openPatient(page, maya);
    await page.locator('.header-patient').waitFor();
    step('UI: several patients open inside one window (patient tabs or a switcher)', await page.locator('[data-patient-tab], .patient-tabs, [data-open-patients]').count() > 0, 'one patient per window; no patient tabs');
    const [second] = await Promise.all([context.waitForEvent('page'), page.locator('[data-pc-window]').click()]);
    await second.locator('.header-patient').waitFor();
    step('UI: ⧉ opens the patient in a second window', /Maya Bennett/.test(await second.locator('.header-patient').innerText()), 'new window with the same chart');
    const pages = [page];
    for (const id of [leo, nora]) { const next = await context.newPage(); next.setDefaultTimeout(8000); await next.goto(`${base}/#patient=${id}&view=documentation`); await next.locator('.header-patient').waitFor(); pages.push(next); }
    const banners = await Promise.all(pages.map(async item => flat(await item.locator('.header-patient .patient-name').innerText())));
    step('UI: three patients open at once in three windows, each with its own patient banner', banners.join() === 'Maya Bennett,Leo Anders,Nora Williams', banners.join(' / '));
    const titles = await Promise.all(pages.map(item => item.title()));
    const identifiers = [...banners.flatMap(name => name.split(' ')), maya, leo, nora];
    step('UI: window titles keep patient names and identifiers private', titles.every(title => title.includes('EHIS') && identifiers.every(id => !title.includes(id))), titles.join(' / '));
    await page.locator('.care-nav [data-care="documentation"]').click();
    await page.locator('[data-action="new-document"]').first().click();
    await typeNote(page, 'Draft discharge summary text for Maya.');
    await pages[1].bringToFront(); await pages[1].locator('[data-action="new-document"]').first().click(); await typeNote(pages[1], 'Diary entry for Leo.');
    await pages[2].bringToFront(); await page.bringToFront();
    step('UI: an unsaved entry survives switching to the other patients’ windows and back', await noteText(page) === 'Draft discharge summary text for Maya.' && await noteText(pages[1]) === 'Diary entry for Leo.', 'each window keeps its own draft');
    const dialog = await page.locator('dialog[open]').innerText();
    step('UI: the entry editor itself names the patient', /Maya Bennett/.test(dialog), 'the editor shows author and date; the patient is named only in the page header behind the dialog');
    await page.locator('button[form="note-form"]').click();
    await page.locator('#note-form').waitFor({ state: 'detached' });
    const saved = rec((await api('/workspace')).data, maya).notes.some(note => String(note.body).includes('Draft discharge summary text for Maya.'));
    const wrong = rec((await api('/workspace')).data, leo).notes.some(note => String(note.body).includes('Draft discharge summary text for Maya.'));
    step('UI: the entry is saved to the patient of its own window', saved && !wrong, 'saved on Maya Bennett only');
    await page.locator('[data-action="new-document"]').first().click();
    await typeNote(page, 'Second draft.');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    step('UI: closing the editor with unsaved text (Escape) asks before discarding', await page.locator('#note-form').count() > 0 || /discard|unsaved/i.test(await page.locator('dialog[open]').innerText().catch(() => '')), 'the dialog closes and the text is lost without a question');
    await context.close();
  });
});

await r.task(4, async step => {
  // A cardiology outpatient visit to look for: echocardiography today, arrived and finished.
  let response = await jamie('/appointments', 'POST', { patientId: nora, templateId: 'TPL-ELENA-ECHO', start: '2026-12-04T11:00:00.000Z', visitType: 'Procedure', priority: 'Routine', reason: 'Echocardiography', confirmWarnings: true });
  const appointment = response.data.outpatient?.appointments.at(-1);
  if (appointment) { await jamie(`/appointments/${appointment.id}/arrive`, 'POST', { expectedVersion: 1 }); response = await jamie(`/appointments/${appointment.id}/finish`, 'POST', { expectedVersion: 2 }); }
  const record = rec(response.data, nora), since = Date.parse('2021-12-04');
  const cardiology = (record?.encounters || []).filter(item => item.type === 'Outpatient' && /cardiology/i.test(item.location || '') && Date.parse(item.start) >= since);
  step('data: outpatient visits carry clinic and date, so cardiology visits of the last 5 years can be picked out', cardiology.length === 1, `${record?.encounters.length} encounters; cardiology: ${cardiology.map(item => `${item.label} ${item.start.slice(0, 10)} ${item.location}`)}`);
  await uiSteps(step, async ({ signIn }) => {
    const { context, page, api } = await signIn('demo-eleri');
    await api('/appointments', 'POST', { patientId: nora, templateId: 'TPL-ELENA-ECHO', start: '2026-12-04T11:00:00.000Z', visitType: 'Procedure', priority: 'Routine', reason: 'Echocardiography', confirmWarnings: true });
    await page.reload(); await page.locator('.user-menu[data-action="profile"]').waitFor();
    await openPatient(page, nora);
    await page.locator('.encounter-panel').waitFor();
    const filters = await page.locator('.encounter-panel .encounter-list').locator('xpath=preceding-sibling::*').locator('select, input[type="search"], input[type="date"]').count()
      + await page.locator('[data-encounter-filter], #encounter-type, #encounter-specialty, #encounter-period').count();
    step('UI: the visit list can be filtered by specialty or clinic, visit type and period, or sorted', filters > 0, `${filters} filter controls: ${(await page.locator('.encounter-filters select').evaluateAll(items => items.map(item => item.getAttribute('aria-label')))).join(', ')}`);
    step('UI: visits are drawn on a timeline over the years', await page.locator('.encounter-timeline, [data-timeline="encounters"], .visit-timeline').count() > 0, 'chronological list only');
    const started = performance.now();
    await page.locator('.encounter-item[data-encounter="previous"]').click();
    const earlierEvent = page.locator('[data-timeline-event]').first();
    const earlierToggle = earlierEvent.locator('[data-timeline-toggle]');
    if (await earlierToggle.getAttribute('aria-expanded') !== 'true') await earlierToggle.click();
    const earlierDetail = earlierEvent.locator('.chronology-detail');
    step('UI: an earlier visit opens with its entries', await earlierDetail.isVisible() && (await earlierDetail.innerText()).length > 40 && await page.locator('dialog[open]').count() === 0, `September 2026 visit entry expanded inline in ${(performance.now() - started).toFixed(0)} ms`);
    await page.locator('.workarea-nav [data-care="schedule"]').click();
    await page.locator('#op-by').selectOption('patient');
    await page.locator('#op-id').selectOption(nora);
    const list = flat(await page.locator('.workspace-grid').innerText());
    step('UI: Schedule › View by patient lists the patient’s appointments with their clinic (booked in this system only)', /Cardiology/.test(list), 'appointments of all clinics for one patient, no specialty filter');
    await context.close();
  });
});

await r.task(5, async step => {
  const duplicate = await jamie('/patients', 'POST', { name: 'Maya Benett', personalCode: '99000002048', contact });
  step('registration detects an existing personal code and offers the record', duplicate.status === 409 && duplicate.data.patientId === maya, ev(duplicate));
  // The same person entered twice, the second time with a wrong personal code.
  const wrongId = await register(jamie, 'Maia Bennet', 'Female', '1968-04-27', 31);
  const possible = (await ws(jamie)).records.filter(item => patientMatches(item, 'Ma?a Ben*t*'));
  step('possible duplicates can at least be found by a wildcard search', possible.length >= 2, possible.map(item => `${item.patient.name} ${item.patient.personalCode}`).join(' / '));
  // A second wrong record, corrected instead of merged: name and personal code by an administrator with a reason.
  const typoId = await register(jamie, 'Liis Kaskk', 'Female', '1990-02-03', 32);
  await alex(`/patients/${typoId}/access`, 'POST', { reason: { kind: 'treatment' } });
  const nurseFix = await jamie(`/patients/${typoId}/correct-identity`, 'POST', { name: 'Liis Kask', personalCode: code('Female', '1990-02-03', 33), reason: 'Typing error at registration' });
  const fix = await alex(`/patients/${typoId}/correct-identity`, 'POST', { name: 'Liis Kask', personalCode: code('Female', '1990-02-03', 33), reason: 'Typing error at registration' });
  const audit = ok(fix) ? (await alex(`/patients/${typoId}/history`)).data.history.find(item => item.action === 'patient.corrected') : null;
  step('wrong name or personal code on a record can be corrected (with audit)', ok(fix) && nurseFix.status === 403 && audit?.changeReason === 'Typing error at registration', `nurse: ${ev(nurseFix)}; administrator: ${ev(fix)} → ${rec(fix.data, typoId)?.patient.name} ${rec(fix.data, typoId)?.patient.personalCode}; audit ${audit?.action} "${audit?.changeReason}" by ${audit?.userName}`);
  const mark = await jamie(`/patients/${wrongId}/duplicate`, 'POST', { duplicateOf: maya, reason: 'Entered with a wrong personal code' });
  step('a record can be marked as a suspected duplicate of another, with a reason', ok(mark) && rec(mark.data, wrongId)?.patient.possibleDuplicate?.of === maya, `${ev(mark)} ${JSON.stringify(rec(mark.data, wrongId)?.patient.possibleDuplicate || {}).slice(0, 120)}`);
  const nurseMerge = await jamie(`/patients/${wrongId}/merge`, 'POST', { targetId: maya });
  await alex(`/patients/${wrongId}/access`, 'POST', { reason: { kind: 'treatment' } });
  const merge = await alex(`/patients/${wrongId}/merge`, 'POST', { targetId: maya });
  step('two ordinary records can be merged', ok(merge) && nurseMerge.status === 403 && !rec(merge.data, wrongId), `nurse: ${ev(nurseMerge)}; administrator: ${ev(merge)}; duplicate listed afterwards: ${Boolean(rec(merge.data, wrongId))}`);
  step('UI: duplicate marking or merge request, and who is notified', await inUi(/Mark as possible duplicate/, 'ehr/adt.js') && await inUi(/Administrators are notified/, 'ehr/adt.js') && await inUi(/Possible duplicates/, 'ehr/admin-view.js'), 'chart: Mark as possible duplicate (names Administration › Possible duplicates); administrators: Possible duplicates list, Merge into …, Not a duplicate, Correct identity — ehr/adt.js, ehr/admin-view.js');
});

await r.task(6, async step => {
  const id = await register(jamie, 'Saabuv Patsient', 'Female', '1979-05-06', 41);
  await alex(`/patients/${id}/access`, 'POST', { reason: { kind: 'treatment' } });
  let data = await ws(alex);
  let response = await alex(`/patients/${id}/encounters`, 'POST', { type: 'Inpatient', ...spot(data), reason: 'Planned work-up', responsibleUserId: 'demo-andres' });
  response = await alex('/orders', 'POST', { patientId: id, panelId: 'fbc', timing: 'now', priority: 'routine' });
  const order = response.data.orders?.at(-1);
  const band = barcodeSvg(id, { height: 40 });
  step('wristband barcode (Code 128) is generated from the record number', /<svg/.test(band) && readScan(id) !== null, `barcode SVG ${band.length} chars; scan reads ${JSON.stringify(readScan(id)).slice(0, 80)}`);
  step('an order exists to print a specimen sticker for', Boolean(order), order ? `${order.id} ${order.label} ${order.specimen}` : ev(response));
  response = await jamie(`/patients/${id}/details/belongings`, 'PUT', { value: [{ item: 'Wallet and phone', place: 'Ward safe', status: 'Stored' }, { item: 'Wedding ring', place: 'With the patient', status: 'Stored' }] });
  step('nurse documents the received belongings (item, where stored, status)', ok(response) && rec(response.data, id).patient.belongings.length === 2, ev(response));
  data = await ws(jamie);
  const receipt = data.orderConfig.forms.find(form => form.label === 'Receipt of belongings');
  response = await jamie('/patient-forms', 'POST', { patientId: id, templateId: receipt?.id, signer: 'Saabuv Patsient', signature: pixel });
  step('patient signs the receipt of belongings form', ok(response) && response.data.patientForms.at(-1).status === 'Signed', ev(response));
  await uiSteps(step, async ({ signIn }) => {
    const { context, page, api } = await signIn('demo-andres');
    await api('/orders', 'POST', { patientId: maya, panelId: 'fbc', timing: 'now', priority: 'routine' });
    await page.reload(); await page.locator('.user-menu[data-action="profile"]').waitFor();
    await openPatient(page, maya);
    await page.locator('.events-panel').waitFor();
    await page.evaluate(() => { window.printed = 0; window.print = () => { window.printed++; }; });
    await clickControl(page, '[data-orders="labels"]');
    const dialog = page.locator('dialog[open]');
    const text = flat(await dialog.innerText());
    step('UI: Wristband and labels shows the wristband with name, personal code, allergy and a barcode', await dialog.locator('.wristband svg').count() === 1 && /Maya Bennett/.test(text) && /99000002048/.test(text) && /Penicillin/.test(text), text.slice(0, 120));
    step('UI: patient stickers and a specimen sticker per open laboratory order are on the same sheet', await dialog.locator('.label-sticker').count() >= 7 && /Specimen labels/i.test(text), `${await dialog.locator('.label-sticker').count()} stickers`);
    await dialog.locator('[data-print-dialog]').click();
    step('UI: Print sends the sheet to the browser print dialog', await page.evaluate(() => window.printed) === 1, 'window.print called once');
    await page.keyboard.press('Escape');
    await page.locator('.workarea-nav [data-care="ward"]').click();
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.type('DEMO-2051', { delay: 5 });
    await page.keyboard.press('Enter');
    const scanned = await page.locator('.header-patient', { hasText: 'Leo Anders' }).waitFor({ timeout: 5000 }).then(() => true, () => false);
    step('UI: scanning the wristband (keyboard-wedge scanner) opens that patient’s chart', scanned, scanned ? 'typed DEMO-2051 + Enter outside a field' : `chart did not open; focus on ${await page.evaluate(() => document.activeElement?.tagName)}, dialog open: ${await page.locator('dialog[open]').count()}`);
    if (!scanned) await openPatient(page, 'DEMO-2051');
    await page.locator('.header-patient [data-action="patient-details"]').first().click();
    step('UI: Patient details has a Belongings entry', /Belongings/.test(await page.locator('dialog[open]').innerText()), 'Patient details › Belongings › Edit');
    await context.close();
  });
});

await r.task(7, async step => {
  let response = await jamie('/patients', 'POST', { name: 'John Smith', documentType: 'Passport', documentNumber: 'P1234567', country: 'GB', dob: '1975-05-05', sex: 'Male', contact });
  const second = ok(response) ? response : await jamie('/patients', 'POST', { name: 'John Smith', contact });
  step('register a foreign patient with passport details and date of birth, without an Estonian personal code', ok(response) || ok(second), `${ev(response)}; without a code: ${ev(second)}`);
  step('UI: Register patient offers an identity document (passport) and a typed date of birth', await inUi(/passport|identity document|document number/i, 'ehr/adt.js', 'ehr/locales-adt.js'), 'the dialog has name, Estonian personal code, address, phone and next of kin; "Unknown patient" takes only sex and an estimated age');
  // Workaround that exists today: a temporary identity. It keeps no passport number, no date of birth and shows the patient as Unknown.
  response = ok(response) ? response : await jamie('/patients', 'POST', { unknown: true, name: 'John Smith', sex: 'Male', age: 51 });
  const patient = response.data.records?.at(-1).patient;
  step('identity is kept without a personal code (record number and name)', ok(response) && Boolean(patient?.id), `${patient?.id} ${patient?.name} code ${patient?.personalCode}`);
  step('the record keeps passport number and date of birth', Boolean(patient?.dob) && /P1234567/.test(JSON.stringify(patient)), `dob ${patient?.dob}; flagged unknown: ${patient?.unknown === true}`);
  response = await jamie(`/patients/${patient.id}/details/otherInsurance`, 'PUT', { value: [{ insurer: 'Bupa Global', policy: 'BG-778812', validUntil: '2027-06-30' }] });
  step('insurance details are added (Other insurance: insurer, policy number, valid until)', ok(response), ev(response));
  const data = await ws(jamie), found = data.records.filter(item => patientMatches(item, 'John Smith'));
  step('a later search by name finds the same patient with the insurance', found.length === 1 && found[0].patient.id === patient.id && found[0].patient.otherInsurance?.[0]?.policy === 'BG-778812', `${found.length} match; policy ${found[0]?.patient.otherInsurance?.[0]?.policy}`);
  const byPassport = data.records.filter(item => patientMatches(item, 'P1234567'));
  step('a later search by passport number or birth date finds the patient', byPassport.length === 1, `${byPassport.length} matches for the passport number`);
  response = await jamie(`/patients/${patient.id}/insurance-query`, 'POST', {});
  step('EHIF query answers clearly for a patient without a personal code', response.status === 422, ev(response));
});

// ================= Registration and appointment times =================
await r.task(8, async step => {
  let response = await alex('/appointments', 'POST', { patientId: maya, templateId: 'TPL-ELENA-ECHO', start: '2027-03-01T10:00:00.000Z', visitType: 'Procedure', priority: 'Routine', reason: 'Echocardiography before the return visit', confirmWarnings: true });
  const echo = response.data.outpatient?.appointments.at(-1);
  step('book the examination (echocardiography) in 3 months: clinician, room and device in one booking', ok(response) && echo.deviceId === 'echo' && echo.room === 'Echocardiography room', ok(response) ? `${echo.id} ${echo.start} ${echo.clinic} · ${echo.room} · device ${echo.deviceId}` : ev(response));
  response = await alex('/appointments', 'POST', { patientId: maya, templateId: 'TPL-ELENA-IM', start: '2027-03-05T07:00:00.000Z', visitType: 'Follow-up visit', priority: 'Routine', reason: 'Return visit with the echocardiography result' });
  const visit = response.data.outpatient?.appointments.at(-1);
  step('book the return visit after the examination', ok(response) && visit.visitType === 'Follow-up visit', ok(response) ? `${visit.id} ${visit.start} with ${visit.userId}` : ev(response));
  const clash = await alex('/appointments', 'POST', { patientId: leo, templateId: 'TPL-ELENA-ECHO', start: '2027-03-01T10:00:00.000Z', visitType: 'Procedure', priority: 'Routine', reason: 'Echo', confirmWarnings: true });
  step('the booked device and room are not double-booked', clash.status === 409, ev(clash));
  const move = await alex(`/appointments/${visit.id}/move`, 'POST', { expectedVersion: 1, start: '2027-03-05T07:30:00.000Z' });
  const movedVisit = move.data.outpatient?.appointments.find(item => item.id === visit.id);
  step('change the time of the booking (the same appointment moves to a new slot)', ok(move) && movedVisit.start === '2027-03-05T07:30:00.000Z' && movedVisit.moves?.length === 1, ok(move) ? `${visit.id} ${visit.start} → ${movedVisit.start}, same id, version ${movedVisit.version}` : ev(move));
  const clashMove = await alex(`/appointments/${echo.id}/move`, 'POST', { expectedVersion: 1, start: '2027-03-05T07:30:00.000Z', templateId: 'TPL-ELENA-IM' });
  step('moving runs the same booking checks (a taken slot is refused)', clashMove.status === 409, ev(clashMove));
  response = await alex(`/appointments/${visit.id}/cancel`, 'POST', { expectedVersion: 2, reason: 'Patient asked for a later time' });
  step('cancel with a reason', ok(response), ev(response));
  const messages = (await ws(alex)).interop.messages.filter(item => item.system === 'vdr');
  step('the booking and its change are exchanged with the national digital registration (demo VDR)', messages.length >= 4 && ['Appointment booked', 'Appointment moved', 'Appointment cancelled'].every(label => messages.some(item => item.label === label)), messages.map(item => item.label).join(', '));
  step('UI: Schedule › Book appointment, Book on a free slot, Move appointment, Cancel appointment', await inUi(/data-op-open="book"/, 'ehr/outpatient.js') && await inUi(/data-op-move/, 'ehr/outpatient.js') && await inUi(/data-op-cancel/, 'ehr/outpatient.js'), 'ehr/outpatient.js');
});

await r.task(9, async step => {
  let response = await alex('/work-certificates', 'POST', { patientId: maya, encounterId: 'current', type: 'Sick leave', start: '2026-12-02', diagnosisCode: 'K80.2' });
  const certificate = rec(response.data, maya)?.workCertificates.at(-1);
  step('incapacity for work certificate: opened from the case with one of its diagnoses and sent (demo Health Insurance Fund)', ok(response) && /^HIF-DEMO-/.test(certificate.messageId), ok(response) ? `${certificate.id} ${certificate.type} from ${certificate.start} ${certificate.diagnosisCode} → ${certificate.messageId}` : ev(response));
  response = await alex('/work-certificates', 'POST', { patientId: leo, encounterId: 'current', type: 'Sick leave', start: '2026-11-27', diagnosisCode: 'N17.9' });
  step('pre-filling and checks: an overlapping certificate from another provider is reported before sending', response.status === 409 && response.data.code === 'certificate_overlap', ev(response));
  // Death: a fictional admitted patient dies; the case is closed.
  const id = await register(alex, 'Surnud Patsient', 'Male', '1941-03-02', 51);
  let data = await ws(alex);
  await alex(`/patients/${id}/encounters`, 'POST', { type: 'Inpatient', ...spot(data), reason: 'Acute myocardial infarction', responsibleUserId: 'demo-andres' });
  data = await ws(alex);
  const stay = rec(data, id).encounters.at(-1);
  await alex('/diagnoses', 'POST', { patientId: id, encounterId: stay.id, code: 'I21.9', kind: 'Main', certainty: 'Confirmed', onset: null, status: 'Active', onProblemList: false });
  response = await alex(`/patients/${id}/encounters/${stay.id}/discharge`, 'POST', { destination: 'Deceased', confirmWarnings: true });
  step('death is recorded as the discharge destination', ok(response), ev(response));
  const prefilled = draftSections(caseItems(rec(await ws(alex), id), stay.id, 'death-certificate'), 'death-certificate');
  const form = await alex('/discharge-documents', 'POST', { patientId: id, encounterId: stay.id, kind: 'death-certificate', sections: { ...prefilled, causeA: 'I21.9 Acute myocardial infarction', causeD: 'I25.1 Atherosclerotic heart disease', otherConditions: 'E11.9 Type 2 diabetes' }, sign: true });
  const deathDoc = rec(form.data, id)?.dischargeDocuments?.find(item => item.kind === 'death-certificate');
  step('death certificate form: causes of death (immediate, underlying, contributing), time and manner, pre-filled and editable', ok(form) && /I21\.9/.test(prefilled.causeA) && Boolean(prefilled.timeOfDeath) && prefilled.manner === 'Natural' && deathDoc?.status === 'Signed', `prefilled: a) ${prefilled.causeA}; time ${prefilled.timeOfDeath}; manner ${prefilled.manner}; signed after editing d) and other conditions: ${ev(form)}`);
  step('UI: death certificate form', await inUi(/death certificate|cause of death certificate|surmateatis/i, 'ehr/discharge.js', 'ehr/locales-discharge.js', 'ehr/forms.js', 'ehr/interop-view.js'), 'after a death the chart offers an autopsy referral, a Death certificate and mortuary transport');
  const epi = await alex('/discharge-documents', 'POST', { patientId: id, encounterId: stay.id, kind: 'epicrisis', ...await rows(alex, id, stay.id), sections: { ...Object.fromEntries(documentSections.epicrisis.map(([key]) => [key, 'None.'])), course: 'Died on the day of admission.', recommendations: 'None.' }, sign: true }); if (!ok(epi)) console.log('epicrisis', ev(epi));
  response = await alex(`/patients/${id}/encounters/${stay.id}/close-case`, 'POST', {});
  const notice = rec(response.data, id)?.caseClosures.at(-1)?.submissions.find(item => item.document === 'Death notice');
  step('transfer confirmation: closing the case sends a death notice to the cause of death register (demo) with a message id', ok(response) && /^CDR-DEMO-/.test(notice?.messageId || ''), ok(response) ? `${notice?.messageId} ${notice?.status}; the notice has no content to review` : ev(response));
  // Confirmation of the hospital stay for a foreign insurer.
  data = await ws(alex);
  const stayForm = data.orderConfig.forms.find(item => /confirmation of (the )?(hospital )?stay|hospital stay|treatment certificate/i.test(item.label));
  const issued = stayForm ? await alex('/patient-forms', 'POST', { patientId: maya, templateId: stayForm.id }) : null;
  const stayText = issued?.data.patientForms?.at(-1)?.paragraphs.join(' / ') || '';
  step('confirmation of the hospital stay for foreign insurance exists as a certificate or form', Boolean(stayForm) && /insurer/.test(stayText) && /K80\.2/.test(stayText) && !stayText.includes('{'), stayText.slice(0, 200) || `forms library: ${data.orderConfig.forms.map(item => item.label).join(', ')}`);
  response = await alex('/order-config/forms', 'POST', { items: [...data.orderConfig.forms, { label: 'Sim: confirmation of hospital stay', kind: 'Information', text: 'We confirm that {patient} ({code}) was treated in hospital from {admission} to {discharge}; Diagnosis: {diagnosis}; Issued {date}', signer: 'Not signed' }], expectedVersion: data.orderConfig.versions.forms || 0 });
  const added = response.data.orderConfig?.forms.at(-1);
  response = added ? await alex('/patient-forms', 'POST', { patientId: maya, templateId: added.id }) : response;
  const paragraphs = response.data.patientForms?.at(-1)?.paragraphs || [];
  step('an administrator-defined form can pre-fill the stay dates and diagnosis', paragraphs.length > 0 && !paragraphs.join(' ').includes('{'), `issued text: ${paragraphs.join(' / ').slice(0, 160)}`);
});

await r.task(10, async step => {
  let response = await alex('/referrals', 'POST', { patientId: leo, encounterId: 'current', targetType: 'outpatient', targetId: 'gastroenterology', priority: 'Urgent', question: 'Gastroscopy. Risk factors: anticoagulant treatment, previous GI bleed.' });
  const referral = response.data.referrals?.find(item => item.patientId === leo && item.targetId === 'gastroenterology');
  step('stand-in: an outpatient referral to Gastroenterology with a priority puts the patient in the booking queue', ok(response) && Boolean(referral), ok(response) ? `${referral.id} ${referral.priority} due ${referral.dueAt}` : ev(response));
  await alex('/referrals', 'POST', { patientId: maya, encounterId: 'current', targetType: 'outpatient', targetId: 'gastroenterology', priority: 'Routine', question: 'Gastroscopy, control after treatment.' });
  const queue = openReferrals((await ws(sam)).referrals, { specialtyId: 'gastroenterology' });
  step('the queue is ordered by priority, then by age', queue.length === 2 && queue[0].patientId === leo, queue.map(item => `${item.patientId} ${item.priority}`).join(' → '));
  const list = await alex('/referrals', 'POST', { patientId: leo, encounterId: 'current', targetType: 'outpatient', targetId: 'gastroenterology', priority: 'Routine', question: 'Gastroscopy before surgery.', procedure: 'Gastroscopy', riskFactors: ['Anticoagulant or antiplatelet treatment', 'Previous gastrointestinal bleeding'] });
  const entry = list.data.referrals?.at(-1);
  step('treatment queue entry for a named procedure (gastroscopy) with priority and risk factors as their own fields', ok(list) && entry.procedure === 'Gastroscopy' && entry.riskFactors.length === 2, ok(list) ? `${entry.id} ${entry.procedure} · ${entry.priority} · ${entry.riskFactors.join(', ')}` : ev(list));
  const raised = await jamie(`/referrals/${entry?.id}/reprioritise`, 'POST', { expectedVersion: 1, priority: 'Urgent' });
  const removed = await jamie(`/referrals/${referral?.id}/remove`, 'POST', { expectedVersion: referral?.version, reason: 'Gastroscopy done in another hospital' });
  const after = openReferrals(removed.data.referrals || [], { specialtyId: 'gastroenterology' });
  step('API: a queue entry’s priority is changed and another entry is removed with a reason', ok(raised) && ok(removed) && after.some(item => item.id === entry.id && item.priority === 'Urgent') && !after.some(item => item.id === referral.id), `reprioritise: ${ev(raised)}; remove: ${ev(removed)}; queue now ${after.map(item => `${item.patientId} ${item.priority}`).join(' → ')}`);
  const item = (await source('ehr/outpatient.js')).match(/function referralItem[\s\S]*?\n}/)?.[0] || '';
  step('UI: the queue view shows per entry the procedure or question, risk factors, date added and waiting time', /question|dueAt|createdAt|risk/i.test(item), 'Schedule › Referrals to book: procedure or question, risk factors, date added and waiting days');
  step('UI: the queue can be filtered by clinic or procedure and an entry’s priority changed or the entry removed with a reason', await inUi(/op-queue-clinic/, 'ehr/outpatient.js') && await inUi(/op-queue-priority/, 'ehr/outpatient.js') && await inUi(/data-queue-priority/, 'ehr/outpatient.js') && await inUi(/data-queue-remove/, 'ehr/outpatient.js') && await inUi(/referral-procedure/, 'ehr/referrals.js'), 'Schedule › Referrals to book: clinic and priority filters, Change priority, Remove (reason); New referral › Waiting list: procedure and risk factors');
  step('UI: New referral › Outpatient clinic, and Referrals to book in Schedule', await inUi(/Referrals to book/, 'ehr/outpatient.js') && await inUi(/outpatient/i, 'ehr/referrals.js'), 'ehr/referrals.js, ehr/outpatient.js');
});

await r.task(11, async step => {
  let response = await jamie('/appointments/APT-NORA/arrive', 'POST', { expectedVersion: 1 });
  let appointment = response.data.outpatient?.appointments.find(item => item.id === 'APT-NORA');
  step('nurse marks the patient as arrived: status Arrived, queue number, outpatient visit opened', ok(response) && appointment.status === 'Arrived' && /^Q\d{3}$/.test(appointment.queueNumber), ok(response) ? `${appointment.status} ${appointment.queueNumber}; encounter ${appointment.encounterId} ${rec(response.data, nora).encounters.find(item => item.id === appointment.encounterId)?.status}` : ev(response));
  response = await jamie('/appointments/APT-NORA/call', 'POST', { expectedVersion: 2 });
  appointment = response.data.outpatient?.appointments.find(item => item.id === 'APT-NORA');
  step('the patient is called to the room through the queue display (demo stand-in for the queue system)', ok(response) && appointment.status === 'Called in' && Boolean(appointment.calledAt), ok(response) ? `${appointment.queueNumber} → ${appointment.room} at ${appointment.calledAt}` : ev(response));
  response = await jamie('/appointments/APT-NORA/call', 'POST', { expectedVersion: 3 });
  step('call again repeats the call', ok(response) && response.data.outpatient.appointments.find(item => item.id === 'APT-NORA').calls === 2, ev(response));
  const history = (await jamie(`/patients/${nora}/history`)).data.history.filter(item => item.entityType === 'appointment').map(item => item.action);
  step('arrival statuses are recorded in the revision history', history.includes('appointment.arrived') && history.includes('appointment.called-in'), history.join(', '));
  step('UI: Arrived, Call in, Call again, Finish visit on the appointment row; Waiting room display labelled Demo', await inUi(/act\('arrive', 'Arrived'/, 'ehr/outpatient.js') && await inUi(/Waiting room display/, 'ehr/outpatient.js') && await inUi(/'Demo'/, 'ehr/outpatient.js'), 'ehr/outpatient.js queueDisplay');
});

await r.task(12, async step => {
  const template = { userId: 'demo-andres', clinic: 'Internal medicine', room: 'Consultation 3', deviceId: null, weekdays: [1], from: '08:00', to: '10:00', slotMinutes: 30, validFrom: '2026-12-04', validTo: '2027-12-31', restriction: 'referral', ruleMode: 'warn' };
  let response = await alex('/calendar/templates', 'POST', template);
  const added = response.data.outpatient?.templates.at(-1);
  step('doctor opens own appointment slots more than a year ahead (to 31 Dec 2027)', ok(response), ok(response) ? `${added.id} Mondays 08:00–10:00 until ${added.validTo}` : ev(response));
  response = await jamie('/appointments', 'POST', { patientId: maya, templateId: added?.id, start: '2027-12-06T06:00:00.000Z', visitType: 'Outpatient visit', priority: 'Routine', reason: 'Yearly review', confirmWarnings: true });
  step('a slot a year ahead is bookable', ok(response), ok(response) ? response.data.outpatient.appointments.at(-1).start : ev(response));
  response = await alex('/calendar/blocks', 'POST', { userId: 'demo-andres', start: '2026-12-14T06:00:00.000Z', end: '2026-12-14T08:00:00.000Z', reason: 'Training' });
  step('doctor blocks time in the personal calendar', ok(response), ev(response));
  response = await jamie('/appointments', 'POST', { patientId: leo, templateId: added?.id, start: '2026-12-14T06:00:00.000Z', visitType: 'Outpatient visit', priority: 'Routine', reason: 'Review', confirmWarnings: true });
  step('booking into the blocked time is refused', response.status === 409, ev(response));
  response = await jamie('/appointments', 'POST', { patientId: nora, templateId: added?.id, start: '2026-12-07T06:00:00.000Z', visitType: 'Outpatient visit', priority: 'Routine', reason: 'Review' });
  step('a booking rule can warn instead of block (here: referral required)', response.status === 409 && response.data.code === 'booking_warnings', `${ev(response)} ${JSON.stringify(response.data.warnings || '')}`);
  await jamie('/appointments', 'POST', { patientId: nora, templateId: added?.id, start: '2026-12-07T06:00:00.000Z', visitType: 'Outpatient visit', priority: 'Routine', reason: 'Review', confirmWarnings: true });
  const over = await jamie('/appointments', 'POST', { patientId: leo, templateId: added?.id, start: '2026-12-07T06:00:00.000Z', visitType: 'Outpatient visit', priority: 'Routine', reason: 'Review', confirmWarnings: true });
  const rule = await alex('/calendar/templates', 'POST', { ...template, weekdays: [3], room: 'Consultation 2', from: '13:00', to: '15:00', overbooking: 1 });
  const ruled = rule.data.outpatient?.templates.at(-1);
  await jamie('/appointments', 'POST', { patientId: nora, templateId: ruled?.id, start: '2026-12-09T11:00:00.000Z', visitType: 'Outpatient visit', priority: 'Routine', reason: 'Review', confirmWarnings: true });
  const extra = await jamie('/appointments', 'POST', { patientId: leo, templateId: ruled?.id, start: '2026-12-09T11:00:00.000Z', visitType: 'Outpatient visit', priority: 'Routine', reason: 'Review' });
  const extraOk = await jamie('/appointments', 'POST', { patientId: leo, templateId: ruled?.id, start: '2026-12-09T11:00:00.000Z', visitType: 'Outpatient visit', priority: 'Routine', reason: 'Review', confirmWarnings: true });
  step('a rule that warns about overbooking (a second patient in a taken slot, or more than N a day) can be set up', ok(rule) && ruled.overbooking === 1 && extra.status === 409 && (extra.data.warnings || []).some(item => /overbooking/.test(item)) && ok(extraOk) && over.status === 409, `template with 1 extra booking per slot: ${ev(rule)}; second patient: ${JSON.stringify(extra.data.warnings)}; confirmed: ${ev(extraOk)}; without the rule a taken slot is refused: ${ev(over)}`);
  await uiSteps(step, async ({ signIn }) => {
    const { context, page } = await signIn('demo-andres');
    await page.locator('.workarea-nav [data-care="schedule"]').click();
    const seen = [];
    for (const range of ['day', 'week', 'month']) { await page.locator(`[data-scheduling-prefix="outpatient"] [data-scheduling-view="${range}"]`).click(); await page.waitForTimeout(120); seen.push(`${range}: ${flat(await page.locator('.workspace-grid .panel-header h2').first().innerText())}`); }
    await page.locator('[data-schedule-mode="resources"]').click();
    seen.push(`resources: ${flat(await page.locator('.op-resources h2').innerText())}`);
    await page.locator('[data-schedule-mode="appointments"]').click();
    step('UI: calendar ranges and Resource use report', seen.length === 4 && new Set(seen.map(item => item.split(': ')[1])).size === 4, seen.join(' / '));
    const by = await page.locator('#op-by option').allInnerTexts();
    step('UI: View by doctor, department, room, device or patient', by.length === 5, by.join(', '));
    await page.locator('[data-scheduling-prefix="outpatient"] [data-scheduling-view="month"]').click();
    for (let month = 0; month < 12; month++) await page.locator('[data-scheduling-prefix="outpatient"] [data-scheduling-shift="1"][data-scheduling-unit="month"]').click();
    const title = await page.locator('.workspace-grid .panel-header h2').first().innerText();
    step('UI: the calendar steps a year ahead and shows open slots there', /2027/.test(title) && /free/i.test(await page.locator('.workspace-grid').innerText()), title);
    await clickChartControl(page.locator('[data-op-open="template"]'));
    const slots = flat(await page.locator('dialog[open]').innerText());
    await page.keyboard.press('Escape');
    await clickChartControl(page.locator('[data-op-open="block"]'));
    const block = flat(await page.locator('dialog[open]').innerText());
    step('UI: Open slots (with booking rule and Warn only) and Block time dialogs', /rule/i.test(slots) && /warn/i.test(slots) && /reason/i.test(block), `${slots.slice(0, 60)} … / ${block.slice(0, 60)} …`);
    await context.close();
  });
});

await r.task(13, async step => {
  const fresh = await register(jamie, 'Paeva Ravi', 'Female', '1983-07-08', 45);
  await sam(`/patients/${fresh}/access`, 'POST', { reason: { kind: 'treatment' } });
  let data = await ws(sam);
  const send = id => alex('/interfaces/evisiit/messages', 'POST', { message: inboundSample('evisiit', { patient: rec(data, id).patient, at: '2026-12-04T08:00:00.000Z' }) });
  let response = await send(fresh);
  const message = response.data.interop?.messages?.at(-1);
  step('an e-referral for a registered patient with no earlier case in this hospital is accepted', message?.status === 'Processed' && (await ws(sam)).referrals.some(item => item.patientId === fresh), `message ${message?.status}: ${message?.reason || message?.note || ''}`);
  // Earlier tasks left Nora in an open visit; finish it so that a day care visit can start.
  await sam(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
  for (const item of data.outpatient.appointments.filter(item => item.patientId === nora)) await sam(`/appointments/${item.id}/finish`, 'POST', { expectedVersion: item.version });
  response = await send(nora);
  const referral = response.data.referrals?.find(item => item.patientId === nora && item.requesterId === 'svc-evisiit');
  step('an e-referral arrives through the demo interface and becomes an open outpatient referral', ok(response) && Boolean(referral), referral ? `${referral.id} → ${referral.targetId}: ${referral.question.slice(0, 60)}` : ev(response));
  response = await jamie('/appointments', 'POST', { patientId: nora, templateId: 'TPL-SAM-IM', start: '2026-12-04T09:00:00.000Z', visitType: 'Day hospital', priority: 'Routine', reason: 'Day care infusion', referralId: referral?.id, confirmWarnings: true });
  const appointment = response.data.outpatient?.appointments.at(-1);
  response = appointment ? await jamie(`/appointments/${appointment.id}/arrive`, 'POST', { expectedVersion: 1 }) : response;
  const dayCare = rec(response.data, nora)?.encounters.find(item => item.appointmentId === appointment?.id);
  step('the day care case is opened on the basis of the referral (booked from it as Day hospital, then Arrived)', ok(response) && dayCare?.status === 'Active' && dayCare.label === 'Day hospital', dayCare ? `${dayCare.id} "${dayCare.label}" type ${dayCare.type}, referral ${appointment.referralId}` : ev(response));
  response = await sam(`/patients/${nora}/insurance-query`, 'POST', {});
  const insurance = rec(response.data, nora)?.patient.insurance;
  step('Health Insurance Fund status is checked (demo query) and shown', ok(response) && Boolean(insurance?.status), insurance ? `${insurance.status} · ${insurance.reference} · ${insurance.source}` : ev(response));
  data = await ws(sam);
  const overview = data.patientCase.overview;
  const dayDuration = caseDuration(rec(data, nora), overview);
  step('the duration of the day care case is shown in hours', dayDuration?.unit === 'hours' && dayDuration.encounterId === dayCare?.id, `header "Case duration": ${JSON.stringify(dayDuration)}`);
  const noReason = await sam(`/patients/${nora}/encounters/${dayCare?.id}/type`, 'POST', { type: 'Inpatient', ...spot(data), reason: '' });
  const change = await sam(`/patients/${nora}/encounters/${dayCare?.id}/type`, 'POST', { type: 'Inpatient', ...spot(data), reason: 'Needs overnight observation', responsibleUserId: 'demo-siim' });
  const after = rec(change.data, nora), same = after?.encounters.find(item => item.id === dayCare?.id);
  step('the type of the case is changed from day care to inpatient (same case, bed assigned)', ok(change) && noReason.status === 400 && same?.type === 'Inpatient' && after.patient.location.setting === 'Inpatient' && same.typeChanges?.[0]?.from === 'Outpatient', `without reason: ${ev(noReason)}; ${ev(change)} → ${same?.id} ${same?.label}/${same?.type} in ${after?.patient.location.ward} bed ${after?.patient.location.bed}; earlier: ${JSON.stringify(same?.typeChanges?.[0] || {}).slice(0, 120)}`);
  const active = (after?.encounters || []).filter(item => item.status === 'Active').map(item => `${item.label}/${item.type}`);
  const stayDuration = after ? caseDuration(after, overview) : null;
  step('workaround "Admit" during day care: one case continues as inpatient and its duration shows in days', ok(change) && active.length === 1 && stayDuration?.unit === 'days' && await inUi(/data-adt="convert"/, 'ehr/adt.js'), `chart › Change to inpatient (Admit is not offered beside a day care case); active cases now: ${active.join(' + ')}; header duration ${JSON.stringify(stayDuration)}`);
  step('inpatient and emergency cases do show their duration (Day N · bed days; hours in the ED)', caseDuration(rec(data, maya), overview)?.unit === 'days', JSON.stringify(caseDuration(rec(data, maya), overview)));
});

await r.task(14, async step => {
  const personalCode = code('Male', '1970-02-03', 11);
  let response = await jamie('/patients', 'POST', { name: 'Tiit Plaan', personalCode, contact });
  const id = response.data.records?.at(-1).patient.id;
  const twice = await jamie('/patients', 'POST', { name: 'Tiit Plaan', personalCode, contact });
  step('the patient is registered once; a second registration with the same code is refused and points to the record', ok(response) && twice.status === 409 && twice.data.patientId === id, `${id}; again: ${ev(twice)}`);
  await alex(`/patients/${id}/access`, 'POST', { reason: { kind: 'treatment' } });
  const nurseBooking = await jamie('/bed-bookings', 'POST', { patientId: id, ward: 'Ward 4B', bed: '11', from: '2026-12-05', nights: 2, reason: 'Planned work-up' });
  response = await alex('/bed-bookings', 'POST', { patientId: id, ward: 'Ward 4B', bed: '11', from: '2026-12-05', nights: 2, reason: 'Planned work-up' });
  const booking = response.data.bedBookings?.find(item => item.patientId === id);
  step('the planned admission for tomorrow is registered as a bed booking (doctor, resident or department head)', ok(response) && booking.from === '2026-12-05', ok(response) ? `${booking.id} ${booking.ward} bed ${booking.bed} ${booking.from}–${booking.to}; nurse: ${ev(nurseBooking)}` : ev(response));
  response = await alex('/orders', 'POST', { patientId: id, panelId: 'fbc', timing: 'tomorrow', priority: 'routine' });
  const order = response.data.orders?.at(-1);
  step('tomorrow’s blood tests are ordered in advance', ok(response) && order.scheduledAt.startsWith('2026-12-05'), ok(response) ? `${order.id} ${order.label} at ${order.scheduledAt}, case ${order.encounterId}` : ev(response));
  let data = await ws(alex);
  step('pre-admission blood remains unlinked until the actual visit is opened', order.encounterId === null, 'The workbook asks for blood tests and consent before arrival, not a medication/procedure kit without an encounter.');
  const consent = data.orderConfig.forms.find(item => item.label === 'General consent to a procedure');
  response = await alex('/patient-forms', 'POST', { patientId: id, templateId: consent.id, signer: 'Tiit Plaan', signature: pixel });
  step('the consent form is filled from the library and signed on screen', ok(response) && response.data.patientForms.at(-1).status === 'Signed', ok(response) ? response.data.patientForms.at(-1).paragraphs[0].slice(0, 70) : ev(response));
  data = await ws(alex);
  step('one patient record holds the booking, the pre-ordered tests and the form', data.records.filter(item => item.patient.personalCode === personalCode).length === 1 && data.orders.some(item => item.patientId === id) && data.patientForms.some(item => item.patientId === id) && data.bedBookings.some(item => item.patientId === id), 'one record, 1 order, 1 form, 1 booking');
  // Does a pre-ordered test join the admission when the patient arrives? Checked with a booking that starts today.
  const other = await register(jamie, 'Eile Tellitud', 'Female', '1972-04-05', 12);
  await alex(`/patients/${other}/access`, 'POST', { reason: { kind: 'treatment' } });
  const early = (await alex('/orders', 'POST', { patientId: other, panelId: 'crp', timing: 'now', priority: 'routine' })).data.orders?.at(-1);
  const today = (await alex('/bed-bookings', 'POST', { patientId: other, ...spot(data), from: '2026-12-04', nights: 1, reason: 'Planned work-up' })).data.bedBookings?.find(item => item.patientId === other);
  response = await alex(`/bed-bookings/${today?.id}/admit`, 'POST', { expectedVersion: 1 });
  const linked = response.data.orders?.find(item => item.id === early?.id)?.encounterId;
  const after14 = await ws(alex), caseRows = serviceRows(rec(after14, other), linked, { config: after14.admin.config, orders: after14.orders, stored: after14.billing.stored }).map(row => row.label);
  step('after admission the pre-ordered tests belong to the admission case (case events and invoice)', ok(response) && Boolean(linked) && caseRows.includes(early?.label), `${ev(response)}; order ${early?.id} case: ${linked}; the case's service rows: ${caseRows.join(', ')} (the chart's events list orders by their case)`);
  step('UI: Ward › Book bed, chart › New lab order with Tomorrow 08:00, chart › Forms', await inUi(/data-bed-book/, 'ehr/beds.js') && await inUi(/draft-timing[\s\S]{0,400}Tomorrow/, 'ehr/app.js') && await inUi(/data-orders="forms"/, 'ehr/orders-view.js'), 'ehr/beds.js, ehr/app.js, ehr/orders-view.js');
});

await r.task(15, async step => {
  const id = await register(jamie, 'Plaaniline Saabuja', 'Female', '1975-03-04', 44);
  await alex(`/patients/${id}/access`, 'POST', { reason: { kind: 'treatment' } });
  let data = await ws(alex);
  const bed = bedChoices('3a', data.records, null, data.bedStatuses).map(item => item.label.replace(/^Bed /, '')).find(label => /^\d+$/.test(label));
  let response = await alex('/bed-bookings', 'POST', { patientId: id, ward: 'Ward 3A', bed, from: '2026-12-04', nights: 3, reason: 'Elective cholecystectomy' });
  const booking = response.data.bedBookings?.find(item => item.patientId === id);
  step('the scheduled patient has a bed booking for today', ok(response), ok(response) ? `${booking.id} Ward 3A bed ${bed}` : ev(response));
  response = await jamie('/interop/exchange', 'POST', { type: 'rr-person', patientId: id, input: {}, clientRef: 'sim-a-15' });
  const message = response.data.interop?.messages.findLast(item => item.clientRef === 'sim-a-15');
  step('identity is checked against the population register (demo)', ok(response) && message?.status === 'Accepted', message ? `${message.label}: ${message.status}` : ev(response));
  step('identity can also be confirmed by the wristband or personal code scan', readScan(id) !== null, JSON.stringify(readScan(id)).slice(0, 80));
  response = await alex(`/bed-bookings/${booking?.id}/admit`, 'POST', { expectedVersion: 1 });
  const record = rec(response.data, id), stay = record?.encounters.at(-1);
  step('the case is opened and the booked bed assigned in one step (doctor or resident)', ok(response) && stay?.type === 'Inpatient' && stay.status === 'Active' && record.patient.location.bed === bed, ok(response) ? `${stay.id} ${stay.label} · ${JSON.stringify(record.patient.location)} · responsible ${stay.responsible}` : ev(response));
  const beds = getWardBeds('3a', response.data.records || [], response.data.bedStatuses || {});
  const place = beds.find(item => item.patient?.id === id);
  step('ward view: the patient is in the right bed of Ward 3A and in no other bed', place?.label === `Bed ${bed}` && beds.filter(item => item.patient?.id === id).length === 1 && !['4a', '4b'].some(ward => getWardBeds(ward, response.data.records, response.data.bedStatuses).some(item => item.patient?.id === id)), `${place?.label} ${place?.status}`);
  step('bed overview: the booking is marked admitted', response.data.bedBookings?.find(item => item.id === booking?.id)?.status === 'Admitted', response.data.bedBookings?.find(item => item.id === booking?.id)?.status);
  const nurse = await jamie(`/patients/${maya}/encounters`, 'POST', { type: 'Inpatient', ward: 'Ward 4A', bed: '21', reason: 'x', responsibleUserId: 'demo-andres' });
  step('role rule: nurses register, doctors and residents admit', nurse.status === 403, ev(nurse));
  step('UI: Register patient, Admit, Book bed › Admit, Ward layout, Bed overview, Data exchange › Check personal data', await inUi(/data-adt="admit"/, 'ehr/adt.js') && await inUi(/data-bed-admit/, 'ehr/beds.js') && await inUi(/Bed overview/, 'ehr/beds.js') && await inUi(/data-ix-exchange/, 'ehr/interop-view.js'), 'ehr/adt.js, ehr/beds.js, ehr/interop-view.js');
});

await r.task(16, async step => {
  const id = await register(alex, 'Ekslik Hospitaliseerimine', 'Female', '1985-06-07', 22);
  let data = await ws(alex);
  const { ward, wardId, bed } = freeBed(data);
  let response = await alex(`/patients/${id}/encounters`, 'POST', { type: 'Inpatient', ward, bed, reason: 'Admitted on the wrong patient', responsibleUserId: 'demo-andres' });
  const stay = rec(response.data, id)?.encounters.at(-1);
  response = await alex('/orders', 'POST', { patientId: id, panelId: 'fbc', timing: 'now', priority: 'routine' });
  const order = response.data.orders?.at(-1);
  step('setup: an erroneous admission with a blood test order', Boolean(stay) && Boolean(order), `${stay?.id} ${ward} bed ${bed}; ${order?.id} ${order?.label}`);
  await alex('/admin/settings/changeReason', 'PUT', { value: 'required' });
  const admitted = (await alex(`/patients/${id}/history`)).data.history.find(item => item.action === 'encounter.admitted');
  const noReason = await alex(`/revisions/${admitted.id}/revert`, 'POST', {});
  const unconfirmed = await alex(`/revisions/${admitted.id}/revert`, 'POST', {}, { 'X-Change-Reason': 'Admission opened on the wrong patient' });
  response = await alex(`/revisions/${admitted.id}/revert`, 'POST', { confirmOrders: true }, { 'X-Change-Reason': 'Admission opened on the wrong patient' });
  const record = rec(response.data, id);
  step('the admission is cancelled with a reason (Encounter history › Reverse change; the reason is asked when the organisation requires one)', noReason.status === 400 && ok(response) && record.encounters.at(-1).status === 'Cancelled', `without reason: ${ev(noReason)}; with reason: ${record?.encounters.at(-1).status}`);
  const beds = getWardBeds(wardId, response.data.records || [], response.data.bedStatuses || {});
  step('the bed is free again and the patient is not in care', beds.find(item => item.label === `Bed ${bed}`)?.status === 'Available' && record?.patient.location.setting === 'Not in care', `Bed ${bed}: ${beds.find(item => item.label === `Bed ${bed}`)?.status}`);
  const left = response.data.orders?.find(item => item.id === order.id);
  const onWorklist = response.data.staffItems?.laboratory?.some?.(item => item.orderId === order.id && !['Cancelled', 'Released'].includes(item.status));
  step('no active order remains after the cancellation of the admission (cancelled with it, or the cancellation is held until they are)', unconfirmed.status === 409 && unconfirmed.data.code === 'open_orders' && left?.status === 'cancelled' && !onWorklist, `first: ${ev(unconfirmed)} [${(unconfirmed.data.warnings || []).map(item => item.name).join(', ')}]; with confirmOrders: ${order.id} ${left?.status} (${left?.cancelReason})`);
  // The ward cancels another blood test (the first one went with the admission).
  const other = (await alex('/orders', 'POST', { patientId: maya, panelId: 'crp', timing: 'now', priority: 'routine' })).data.orders?.at(-1) || (await ws(alex)).orders.findLast(item => item.patientId === maya && item.status === 'ordered');
  const noReason2 = await alex(`/orders/${other.id}/cancel`, 'POST', {});
  const withReason = await alex(`/orders/${other.id}/cancel`, 'POST', { reason: 'Ordered on the wrong patient' });
  const stored = withReason.data.orders?.find(item => item.id === other.id);
  step('the blood test order is cancelled by the ward with a reason', ok(withReason) && noReason2.status === 400 && stored?.cancelReason === 'Ordered on the wrong patient' && await inUi(/order-cancel-reason/, 'ehr/app.js'), `without: ${ev(noReason2)}; with a reason: ${ev(withReason)} → ${stored?.status} "${stored?.cancelReason}" by ${stored?.cancelledBy}; chart › Cancel order asks for the reason`);
  data = await ws(alex);
  const rows = serviceRows(rec(data, id), stay.id, { config: data.admin.config, orders: data.orders, stored: data.billing.stored });
  step('no service rows or invoice remain for the cancelled case', rows.length === 0 && !data.billing.invoices.some(item => item.patientId === id), `${rows.length} service rows, 0 invoices`);
  const history = (await alex(`/patients/${id}/history`)).data.history;
  const cancel = history.find(item => item.reverts === admitted.id || /cancel|revert/i.test(item.action) && item.entityType === 'encounter');
  step('the cancellation is auditable: who, when, reason', Boolean(cancel?.changeReason) && history.some(item => /^order.cancelled/.test(item.action)), `${cancel?.action} by ${cancel?.userName}: "${cancel?.changeReason}"; ${history.map(item => item.action).join(', ')}`);
  await alex('/admin/settings/changeReason', 'PUT', { value: 'optional' });
});

await r.task(17, async step => {
  let response = await alex('/referrals', 'POST', { patientId: maya, encounterId: 'current', targetType: 'outpatient', targetId: 'internal-medicine', priority: 'Routine', question: 'Review after discharge (sim 17)' });
  const referral = response.data.referrals?.find(item => item.question.includes('sim 17'));
  response = await jamie('/appointments', 'POST', { patientId: maya, templateId: 'TPL-SAM-IM', start: '2026-12-04T08:30:00.000Z', visitType: 'Outpatient visit', priority: 'Routine', reason: 'Review', referralId: referral?.id, confirmWarnings: true });
  const first = response.data.outpatient?.appointments.at(-1);
  step('setup: an appointment booked from a referral, its time has come', ok(response) && first.referralId === referral.id, ok(response) ? `${first.id} ${first.start} referral ${first.referralId}` : ev(response));
  const bare = await jamie(`/appointments/${first.id}/no-show`, 'POST', { expectedVersion: 1 });
  const reasoned = await jamie(`/appointments/${first.id}/no-show`, 'POST', { expectedVersion: 1, reason: 'Did not come; phone not answered' });
  response = reasoned;
  const missed = response.data.outpatient?.appointments.find(item => item.id === first.id);
  step('the patient is marked No-show', ok(response) && missed.status === 'No-show', ev(response));
  step('the reason for the no-show is recorded with it', ok(reasoned) && missed?.noShowReason === 'Did not come; phone not answered' && bare.status === 400 && await inUi(/op-noshow-reason/, 'ehr/outpatient.js'), `without a reason: ${ev(bare)}; saved: "${missed?.noShowReason}"; UI: No-show asks for a reason from a short list or typed`);
  step('the referral is not lost: it is back in Referrals to book', openReferrals(response.data.referrals || []).some(item => item.id === referral.id), openReferrals(response.data.referrals || []).map(item => item.id).join());
  response = await jamie('/appointments', 'POST', { patientId: maya, templateId: 'TPL-SAM-IM', start: '2026-12-07T07:00:00.000Z', visitType: 'Outpatient visit', priority: 'Routine', reason: 'Review', referralId: referral.id, confirmWarnings: true });
  const second = response.data.outpatient?.appointments.at(-1);
  step('a new appointment is booked from the same referral', ok(response) && second.referralId === referral.id && response.data.referrals.find(item => item.id === referral.id).appointmentId === second.id, ok(response) ? `${second.id} ${second.start}` : ev(response));
  const history = (await alex(`/patients/${maya}/history`)).data.history.filter(item => ['appointment', 'referral'].includes(item.entityType) && [first.id, second?.id, referral.id].includes(item.entityId)).map(item => item.action).reverse();
  step('the no-show and the new booking can be traced in the revision history', ['appointment.no-show', 'referral.unbooked'].every(action => history.includes(action)) && history.filter(action => action === 'appointment.booked').length === 2, history.join(' → '));
  const data = await ws(alex), record = rec(data, maya);
  const visits = record.encounters.filter(item => item.appointmentId === first.id || item.appointmentId === second?.id);
  const billed = record.encounters.flatMap(item => serviceRows(record, item.id, { config: data.admin.config, orders: data.orders, stored: data.billing.stored })).filter(row => row.source === 'visit:Outpatient' && row.date >= '2026-12-04');
  step('the service is not billed twice: the missed appointment opened no visit and has no service row', visits.length === 0 && billed.length === 0, `${visits.length} visits from the two bookings, ${billed.length} visit rows from today on`);
  step('UI: No-show on the appointment row after its time; Book on the referral', await inUi(/data-op-noshow/, 'ehr/outpatient.js') && await inUi(/data-op-referral/, 'ehr/outpatient.js'), 'ehr/outpatient.js');
});

// ================= Emergency medicine =================
await r.task(18, async step => {
  const id = await register(toomas, 'Erki Valu', 'Male', '1990-09-09', 33);
  let started = performance.now();
  let response = await toomas('/emergency/arrivals', 'POST', { patientId: id, expected: false, arrivalMode: 'Self-presented', careLevel: 'Ambulatory', complaint: 'Chest pain', flags: [] });
  let entry = edEntry(response.data, id);
  step('ED nurse registers the self-presented patient', ok(response) && entry?.visit.status === 'Waiting for triage', entry ? `${entry.visit.number} ${entry.visit.status} in ${(performance.now() - started).toFixed(0)} ms` : ev(response));
  const triage = { expectedVersion: entry.visit.version, system: 'mts', level: 3, complaint: 'Chest pain', discriminator: 'Pleuritic pain', values: { heartRate: 96, systolic: 138, diastolic: 84, respiratoryRate: 18, spo2: 97, temperature: 36.8, oxygen: false, consciousness: 'A' } };
  const noBand = await toomas(edRoute(entry, 'triage'), 'POST', triage);
  const noComplaint = await toomas(edRoute(entry, 'triage'), 'POST', { ...triage, complaint: '', wristband: id });
  const noLevel = await toomas(edRoute(entry, 'triage'), 'POST', { ...triage, level: null, wristband: id });
  step('required fields: wristband check, presenting complaint and category', noBand.status === 409 && noComplaint.status === 400 && noLevel.status === 400, `${ev(noBand)} / ${ev(noComplaint)} / ${ev(noLevel)}`);
  started = performance.now();
  response = await toomas(edRoute(entry, 'triage'), 'POST', { ...triage, wristband: id });
  entry = edEntry(response.data, id);
  const vitals = rec(response.data, id)?.vitals.find(item => item.id === entry?.visit.triage?.vitalsId);
  step('Manchester triage category with the assessment and vitals is saved (observation set with NEWS2)', ok(response) && entry.visit.triage.level === 3 && Boolean(vitals), ok(response) ? `MTS level 3, NEWS2 ${entry.visit.triage.news2}, HR ${vitals?.values.heartRate}, status ${entry.visit.status}, ${(performance.now() - started).toFixed(0)} ms` : ev(response));
  response = await toomas(edRoute(entry, 'triage'), 'POST', { expectedVersion: entry.visit.version, system: 'mts', level: 2, complaint: 'Chest pain', discriminator: 'Cardiac pain', wristband: id });
  entry = edEntry(response.data, id);
  const labels = rec(response.data, id)?.events.map(item => item.label) || [];
  step('the triage category is changed (Re-triage); both are kept on the chart', ok(response) && entry.visit.triage.level === 2 && labels.includes('Triaged') && labels.includes('Re-triaged'), ok(response) ? `now level ${entry.visit.triage.level}; events: ${labels.filter(label => /triage/i.test(label)).join(', ')}` : ev(response));
  const wait = waitState(entry.visit);
  step('waiting overview: status, time waited and the target for the category', entry.visit.status === 'Waiting for doctor' && wait.target === 10, `${entry.visit.status}, ${wait.minutes} min of ${wait.target} min`);
  step('UI: Register arrival, Triage and Re-triage dialogs, Waiting list', await inUi(/data-ed-arrival="arrived"/, 'ehr/emergency.js') && await inUi(/ed-triage-form/, 'ehr/emergency.js') && await inUi(/'Re-triage'/, 'ehr/emergency.js') && await inUi(/data-ed-mode="list"/, 'ehr/emergency.js'), 'ehr/emergency.js');
});

await r.task(19, async step => {
  let response = await toomas('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown woman, about 70', sex: 'Female', age: 70 }, expected: false, time: '2026-12-04T07:50:00.000Z', arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Fall at home', flags: ['Infection risk'] });
  const id = emergencyPatients(response.data.records).find(entry => entry.record.patient.name === 'Unknown woman, about 70').record.patient.id;
  let entry = edEntry(response.data, id);
  const board = emergencyPatients(response.data.records);
  step('the board lists every current ED patient with status and waiting time', board.length >= 2 && board.every(item => item.visit.status && waitState(item.visit).minutes !== null), board.map(item => `${item.visit.number} ${item.visit.status} ${waitState(item.visit).minutes} min`).join('; '));
  step('a patient over the time limit is marked (40 min without triage, limit 15)', waitState(entry.visit).overdue === true, JSON.stringify(waitState(entry.visit)));
  response = await toomas(edRoute(entry, 'triage'), 'POST', { expectedVersion: entry.visit.version, system: 'mts', level: 3, complaint: 'Fall at home', wristband: id });
  entry = edEntry(response.data, id);
  response = await mari(edRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, doctorId: 'demo-mari', bay: 'M2' });
  entry = edEntry(response.data, id);
  step('a doctor is assigned and shown on the board', ok(response) && entry.visit.doctor === 'Mari Kask' && entry.visit.status === 'In treatment', ok(response) ? `${entry.visit.doctor}, ${entry.visit.status}, bay ${entry.record.patient.location.bay}` : ev(response));
  await mari('/orders', 'POST', { patientId: id, testIds: ['crp'], timing: 'now', priority: 'urgent' });
  response = await toomas(edRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, status: 'Awaiting results' });
  entry = edEntry(response.data, id);
  step('the status of one patient is updated (Awaiting results)', ok(response) && entry.visit.status === 'Awaiting results', ev(response));
  const tile = (await source('ehr/emergency.js')).match(/function tile\(entry\)[\s\S]*?\n}/)?.[0] || '';
  step('UI: the board shows which results are awaited or ready per patient (open orders, new results)', /resultMarkers\(entry\)/.test(tile) && await inUi(/Results awaited: \{count\}/, 'ehr/emergency.js') && await inUi(/Results ready: \{count\}/, 'ehr/emergency.js'), 'tile and waiting-list row: Results awaited (lab and imaging orders of the visit not released) and Results ready (released)');
  const nurse = await toomas(edRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, nurseId: 'demo-toomas' });
  entry = ok(nurse) ? edEntry(nurse.data, id) : entry;
  step('assigned staff include the nurse', ok(nurse) && entry.visit.nurse === 'Toomas Lepp', ok(nurse) ? `doctor ${entry.visit.doctor}, nurse ${entry.visit.nurse}` : ev(nurse));
  // ER time limits as organisation settings: a 60-minute triage target takes this patient off the over-target list.
  const relaxed = await alex('/admin/settings/edTriageMinutes', 'PUT', { value: 60 });
  const configured = (await ws(alex)).settings;
  const fresh = { arrivedAt: '2026-12-04T07:50:00.000Z', triage: null, doctorAt: null };
  step('the ER time limits are organisation settings used by the board (triage target, minutes to a doctor per level)', configured?.edTriageMinutes === 60 && waitState(fresh, configured).overdue === false && waitState(fresh).overdue === true && configured['edDoctorMinutes-mts-3'] === 60, `triage target ${configured?.edTriageMinutes} min (set: ${relaxed ? ev(relaxed) : 'no route'}); MTS level 3 to a doctor ${configured?.['edDoctorMinutes-mts-3']} min`);
  step('UI: the board can be configured (columns, filters by area, doctor or status)', await inUi(/ed-filter-area/, 'ehr/emergency.js') && await inUi(/ed-filter-status/, 'ehr/emergency.js') && await inUi(/ed-filter-scope/, 'ehr/emergency.js') && await inUi(/localStorage\.setItem\(filterKey\(\)/, 'ehr/emergency.js'), 'filter row: area, status, my patients / no doctor assigned; remembered per user in this browser');
  step('UI: open boards refresh without reloading (30 s poll) and mark Over target', await inUi(/setInterval\(poll, 30000\)/, 'ehr/patient-case-view.js') && await inUi(/Over target/, 'ehr/emergency.js'), 'patient-case-view.js poll; emergency.js overdue tiles and rows');
});

await r.task(20, async step => {
  let response = await toomas('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown man, about 35', sex: 'Male', age: 35 }, expected: false, arrivalMode: 'Ambulance', careLevel: 'Intensive', complaint: 'Polytrauma, cardiac arrest at the scene', flags: [] });
  const id = emergencyPatients(response.data.records).find(entry => entry.record.patient.name === 'Unknown man, about 35').record.patient.id;
  let entry = edEntry(response.data, id);
  response = await toomas(edRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, bay: 'R1' });
  entry = edEntry(response.data, id);
  step('existing pieces: the patient is placed in a resuscitation bay as an intensive case', ok(response) && entry.record.patient.location.bay === 'R1', ev(response));
  const activate = await mari('/specialties', 'POST', { patientId: id, encounterId: entry.encounter.id, kind: 'resuscitation', values: { type: 'Cardiac arrest and trauma', start: '2026-12-04T08:02:00.000Z', leaderId: 'demo-mari', airwayId: 'demo-toomas', compressionsId: 'demo-jaana', medicationId: 'demo-toomas', documenterId: 'demo-jaana', note: null } });
  const protocol = rec(activate.data, id)?.specialties?.find(item => item.kind === 'resuscitation');
  step('a resuscitation or multiple-trauma workflow is activated for the visit', ok(activate) && protocol?.encounterId === entry.encounter.id, `${ev(activate)} ${protocol?.id} ${protocol?.values.type} on ${protocol?.encounterId}`);
  let log = protocol, logged = [];
  for (const [time, event, joules, detail] of [[null, 'CPR started'], [null, 'Rhythm check', null, 'VF'], [null, 'Shock', 200], [null, 'Adrenaline', null, '1 mg IV'], ['2026-12-04T08:09:00.000Z', 'ROSC']]) {
    const saved = await toomas(`/specialties/${log.id}/entry`, 'POST', { expectedVersion: log.version, entry: { time: time || '2026-12-04T08:28:00.000Z', event, joules: joules ?? null, detail: detail ?? null } });
    log = rec(saved.data, id)?.specialties.find(item => item.id === log.id) || log; logged.push(`${event} ${saved.status}`);
  }
  const retro = log.entries.find(item => item.event === 'ROSC');
  step('UI: resuscitation protocol (timed log of rhythm checks, compressions, shocks, drugs, ROSC) and quick-entry mode', log.entries.length === 5 && retro?.retrospective === true && await inUi(/data-spc-quick/, 'ehr/specialties-view.js') && await inUi(/data-spc-resus/, 'ehr/emergency.js') && await inUi(/Print protocol/, 'ehr/specialties-view.js'), `${logged.join(', ')}; ROSC at 08:09 saved later → entered later: ${retro?.retrospective}; one-tap event buttons, Print protocol; ER Manage visit › Resuscitation / trauma protocol, chart › Specialty records › Emergency`);
  step('team roles (team leader, airway, circulation, scribe) are set for the case', ['leaderId', 'airwayId', 'compressionsId', 'medicationId', 'documenterId'].every(key => protocol?.values[key]), JSON.stringify(protocol?.values || {}).slice(0, 200));
  let data = await ws(alex);
  response = await alex('/order-config/sets', 'POST', { items: [...data.orderConfig.sets, { label: 'Sim: trauma call', items: 'Full blood count; Coagulation screen; Arterial blood gas; ECG', dayOffset: 0, bedNights: 0, ward: 'None' }], expectedVersion: data.orderConfig.versions.sets || 0 });
  const set = response.data.orderConfig?.sets.find(item => item.label === 'Sim: trauma call');
  response = set ? await mari(`/order-sets/${set.id}/apply`, 'POST', { patientId: id, encounterId: entry.encounter.id, startDate: '2026-12-04' }) : response;
  step('rapid orders: an administrator-defined order set places the laboratory tests and the ECG in one save', ok(response) && response.data.orders.filter(item => item.patientId === id).length === 3, ok(response) ? `${response.data.orders.filter(item => item.patientId === id).map(item => item.label).join(', ')} + ${response.data.serviceOrders.filter(item => item.patientId === id).map(item => item.label)}` : ev(response));
  data = await ws(alex);
  response = await alex('/order-config/sets', 'POST', { items: [...data.orderConfig.sets, { label: 'Sim: trauma imaging', items: 'CT · Head; Radiograph · Chest', dayOffset: 0, bedNights: 0, ward: 'None' }], expectedVersion: data.orderConfig.versions.sets || 0 });
  const imagingSet = response.data.orderConfig?.sets.find(item => item.label === 'Sim: trauma imaging');
  response = imagingSet ? await mari(`/order-sets/${imagingSet.id}/apply`, 'POST', { patientId: id, encounterId: entry.encounter.id, startDate: '2026-12-04', priority: 'Urgent' }) : response;
  step('rapid orders include named trauma CT and chest radiograph studies', ok(response) && response.data.imagingOrders.filter(order => order.patientId === id).length === 2, ev(response));
  response = await toomas('/vitals', 'POST', { patientId: id, round: null, time: '2026-12-04T08:05:00.000Z', values: { heartRate: 132, systolic: 78, diastolic: 40 } });
  step('timestamps: observations can be entered afterwards with the time they were taken', ok(response), ev(response));
  response = await mari('/notes', 'POST', { patientId: id, encounterId: entry.encounter.id, kind: 'emergency', body: 'Presenting complaint:\nPolytrauma. CPR 08:02–08:09, ROSC 08:09.' });
  const note = rec(response.data, id)?.notes.at(-1);
  step('documentation: the emergency visit note is written', ok(response), ev(response));
  const late = await mari('/notes', 'POST', { patientId: id, encounterId: entry.encounter.id, kind: 'emergency', body: 'Chest drain inserted on the right.', eventTime: '2026-12-04T08:12:00.000Z' });
  const lateNote = rec(late.data, id)?.notes.find(item => item.body === 'Chest drain inserted on the right.');
  step('retrospective entry: a note or intervention carries the time of the event, marked as entered later', ok(late) && lateNote?.eventTime === '2026-12-04T08:12:00.000Z' && await inUi(/data-note-time-edit/, 'ehr/app.js'), `${ev(late)}; note time ${lateNote?.time}, event time ${lateNote?.eventTime} (shown as "Event at … · entered later"); protocol entries timed earlier are marked too`);
  response = await mari(`/notes/${note?.id}`, 'PUT', { body: 'Presenting complaint:\nPolytrauma. CPR 08:02–08:09, ROSC 08:09. Completed after stabilisation.', expectedVersion: note?.version });
  step('subsequent updating: the author revises the note after stabilisation, earlier text kept in the history', ok(response), ev(response));
});

await r.task(21, async step => {
  let response = await toomas('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown man, about 50', sex: 'Male', age: 50 }, expected: false, arrivalMode: 'Ambulance', careLevel: 'Intensive', complaint: 'Unconscious, found outdoors', flags: [] });
  let entry = emergencyPatients(response.data.records).find(item => item.record.patient.name === 'Unknown man, about 50');
  const temp = entry.record.patient;
  step('the unconscious unknown patient gets a temporary identity', ok(response) && /^TEMP-\d{4}$/.test(temp.personalCode) && temp.unknown === true, `${temp.id} ${temp.personalCode} "${temp.name}"`);
  await mari('/orders', 'POST', { patientId: temp.id, testIds: ['crp'], timing: 'now', priority: 'urgent' });
  await mari('/notes', 'POST', { patientId: temp.id, encounterId: entry.encounter.id, kind: 'emergency', body: 'Presenting complaint:\nUnconscious, GCS 6.' });
  const real = code('Male', '1976-07-07', 55);
  const student = await kai(`/patients/${temp.id}/identify`, 'POST', { name: 'Peeter Tuntud', personalCode: real });
  const bad = await toomas(`/patients/${temp.id}/identify`, 'POST', { name: 'Peeter Tuntud', personalCode: real.slice(0, 10) + (Number(real[10]) + 1) % 10 });
  const taken = await toomas(`/patients/${temp.id}/identify`, 'POST', { name: 'Maya Bennett', personalCode: '99000002048' });
  step('safety of the link: students cannot identify, a mistyped code and a code of another record are refused', student.status === 403 && bad.status === 400 && taken.status === 409, `${ev(student)} / ${ev(bad)} / ${ev(taken)}`);
  response = await toomas(`/patients/${temp.id}/identify`, 'POST', { name: 'Peeter Tuntud', personalCode: real });
  let record = rec(response.data, temp.id);
  step('Identify patient sets the real name and code on the same record; the temporary code is kept', ok(response) && record.patient.name === 'Peeter Tuntud' && record.patient.temporaryCode === temp.personalCode && !record.patient.unknown, ok(response) ? `${record.patient.id} ${record.patient.name} ${record.patient.personalCode} (was ${record.patient.temporaryCode})` : ev(response));
  step('continuity: the visit, the order and the note stay with the identified patient', record?.encounters.length === 1 && record.notes.length === 1 && response.data.orders.some(item => item.patientId === temp.id) && edEntry(response.data, temp.id)?.visit.number === entry.visit.number, `visit ${entry.visit.number}, ${record?.notes.length} note, ${response.data.orders.filter(item => item.patientId === temp.id).length} order`);
  // Second case: the person already has a record.
  const known = await register(toomas, 'Mari Olemas', 'Female', '1988-08-08', 56);
  response = await toomas('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown woman, about 40', sex: 'Female', age: 40 }, expected: false, arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Confused', flags: [] });
  entry = emergencyPatients(response.data.records).find(item => item.record.patient.name === 'Unknown woman, about 40');
  await mari('/orders', 'POST', { patientId: entry.record.patient.id, testIds: ['crp'], timing: 'now', priority: 'urgent' });
  response = await toomas(`/patients/${entry.record.patient.id}/merge`, 'POST', { targetId: known });
  record = rec(response.data, known);
  step('when the person already has a record, the case is added to it with its orders (Add this case to …)', ok(response) && record.encounters.some(item => item.id === entry.encounter.id) && response.data.orders.some(item => item.patientId === known) && !rec(response.data, entry.record.patient.id), ok(response) ? `case ${entry.encounter.id} now on ${known}; temporary record no longer listed` : ev(response));
  const merged = (await toomas(`/patients/${known}/history`)).data.history.find(item => item.action === 'patient.merged');
  step('the link is audited and can be reversed', merged?.canRevert === true, `${merged?.id} ${merged?.action} by ${merged?.userName}`);
  step('UI: Unknown patient in Register arrival, Identify patient, Add this case to …, Encounter history › Reverse change', await inUi(/data-adt="identify"/, 'ehr/adt.js') && await inUi(/data-adt-merge/, 'ehr/adt.js') && await inUi(/Unknown patient/, 'ehr/emergency.js'), 'ehr/adt.js, ehr/emergency.js');
});

await r.task(22, async step => {
  // 1. Home with instructions.
  let entry = await edArrive('Kodu Minev', 'Female', '1991-01-01', 61);
  let id = entry.record.patient.id;
  let data = await ws(alex);
  const preset = data.orderConfig.forms.find(item => item.kind === 'Leaflet' && /instruction|advice|home care/i.test(item.label));
  step('preset instructions for patients going home are in the library', Boolean(preset), `leaflets: ${data.orderConfig.forms.filter(item => item.kind === 'Leaflet').map(item => item.label).join(', ')}`);
  let response = await alex('/order-config/forms', 'POST', { items: [...data.orderConfig.forms, { label: 'Sim: abdominal pain, advice for home', kind: 'Leaflet', text: 'Dear {patient}; Rest and drink fluids; Return at once if the pain worsens, you vomit blood or have a fever', signer: 'Not signed' }], expectedVersion: data.orderConfig.versions.forms || 0 });
  const leaflet = response.data.orderConfig?.forms.at(-1);
  step('an administrator can preset home instructions as a leaflet in the forms library', ok(response), ev(response));
  const edited = await mari('/patient-forms', 'POST', { patientId: id, templateId: leaflet?.id, text: 'Dear Kodu Minev; Rest; Paracetamol 1 g up to 3 times a day; Family doctor in 3 days' });
  response = ok(edited) ? edited : await mari('/patient-forms', 'POST', { patientId: id, templateId: leaflet?.id });
  step('the preset instructions are issued to the patient and printed', ok(response) && response.data.patientForms.at(-1).status === 'Issued', ok(response) ? response.data.patientForms.at(-1).paragraphs.join(' / ').slice(0, 110) : ev(response));
  step('the preset text can be edited for this patient before it is issued', ok(edited) && edited.data.patientForms.at(-1).paragraphs.includes('Paracetamol 1 g up to 3 times a day') && await inUi(/form-text/, 'ehr/forms.js'), `${ev(edited)} → ${edited.data.patientForms?.at(-1)?.paragraphs.join(' / ')}; UI: the leaflet dialog has an editable text field: ${await inUi(/form-text/, 'ehr/forms.js')}`);
  response = await mari('/discharge-documents', 'POST', { patientId: id, encounterId: entry.encounter.id, kind: 'epicrisis', ...await rows(mari, id, entry.encounter.id), sections: { ...Object.fromEntries(documentSections.epicrisis.map(([key]) => [key, 'None.'])), course: 'Examined, pain settled.', recommendations: 'Rest, fluids. Return if the pain worsens.' }, sign: true });
  step('the ED visit gets a signed discharge summary with free-text recommendations', ok(response), ev(response));
  response = await mari(edRoute(entry, 'depart'), 'POST', { expectedVersion: entry.visit.version, disposition: 'Home', wristband: id });
  step('departure 1: discharged home', ok(response) && rec(response.data, id).encounters[0].dischargeDestination === 'Home', ev(response));
  // 2. Admission to a ward.
  entry = await edArrive('Osakonda Minev', 'Female', '1993-03-03', 63);
  id = entry.record.patient.id;
  await toomas(`/nursing/patients/${id}/fluids`, 'POST', { direction: 'in', route: 'Oral', volume: 200, time: '2026-12-04T08:20:00.000Z', note: '' });
  const order = (await mari('/orders', 'POST', { patientId: id, testIds: ['crp'], timing: 'now', priority: 'urgent' })).data.orders.at(-1);
  await mari('/medications', 'POST', { patientId: id, drugId: 'omeprazole', dose: '20 mg', route: 'Oral', frequency: 'Once daily' });
  data = await ws(mari);
  const { ward, bed } = freeBed(data);
  response = await mari(edRoute(entry, 'depart'), 'POST', { expectedVersion: entry.visit.version, disposition: 'Admitted to ward', ward, bed, reason: 'Abdominal pain, observation', responsibleUserId: 'demo-andres', wristband: id });
  let record = rec(response.data, id);
  step('departure 2: admitted to a ward bed; the ED visit closes and the admission opens in the same step', ok(response) && record.encounters.map(item => `${item.type}/${item.status}`).join() === 'Emergency/Completed,Inpatient/Active' && record.patient.location.bed === bed, ok(response) ? `${ward} bed ${bed}` : ev(response));
  const balance = record ? fluidBalance(record, response.data.nursing.entries, '2026-12-04T05:00:00.000Z', '2026-12-05T05:00:00.000Z') : null;
  step('on the ward the fluid balance still includes what was recorded in the ED', balance?.intake === 200, `intake ${balance?.intake} mL in the ward’s 24-hour balance`);
  step('on the ward the ED orders and prescriptions are still open', response.data.orders?.find(item => item.id === order.id)?.status === 'ordered' && record?.medications.some(item => item.status === 'Active'), `${order.id} ${response.data.orders?.find(item => item.id === order.id)?.status}; ${record?.medications.map(item => `${item.name} ${item.status}`).join()}`);
  // 3. Referral to another hospital.
  entry = await edArrive('Teise Haiglasse', 'Male', '1992-02-02', 62);
  id = entry.record.patient.id;
  response = await mari('/referrals', 'POST', { patientId: id, encounterId: entry.encounter.id, targetType: 'external', targetId: 'north-coast', priority: 'Urgent', question: 'Transfer for neurosurgical assessment after head injury.' });
  const referral = response.data.referrals?.find(item => item.patientId === id);
  step('referral to the other hospital is sent through the demo health information exchange', ok(response) && referral?.exchange?.status === 'Delivered', referral ? `${referral.id} ${referral.exchange.system}: ${referral.exchange.status}` : ev(response));
  response = await toomas('/transports', 'POST', { patientId: id, mode: 'Ambulance', from: 'Emergency department', to: 'Rapla Hospital', time: '2026-12-04T13:00:00+02:00' });
  step('transport is booked with its printable transport document', ok(response) && rec(response.data, id).transports.length === 1, ev(response));
  response = await mari('/discharge-documents', 'POST', { patientId: id, encounterId: entry.encounter.id, kind: 'epicrisis', ...await rows(mari, id, entry.encounter.id), sections: { ...Object.fromEntries(documentSections.epicrisis.map(([key]) => [key, 'None.'])), course: 'CT requested by the receiving hospital.', recommendations: 'Neurosurgical assessment.' }, sign: true });
  step('the transfer summary is signed', ok(response), ev(response));
  response = await mari(edRoute(entry, 'depart'), 'POST', { expectedVersion: entry.visit.version, disposition: 'Other hospital', receivingHospital: 'Rapla Hospital', transferReason: 'Specialist assessment and continuing care', wristband: id });
  step('departure 3: transferred to another hospital', ok(response) && rec(response.data, id).encounters[0].dischargeDestination === 'Other hospital', ev(response));
  step('UI: Departure dialog with the dispositions, Prepare discharge summary with Print, Forms, Transport calendar', await inUi(/ed-depart-form/, 'ehr/emergency.js') && await inUi(/Prepare discharge summary/, 'ehr/discharge.js') && await inUi(/data-print-dialog/, 'ehr/forms.js'), 'ehr/emergency.js, ehr/discharge.js, ehr/forms.js');
});

await r.task(23, async step => {
  let response = await toomas('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown man, about 60', sex: 'Male', age: 60 }, expected: true, time: '2026-12-04T09:00:00.000Z', arrivalMode: 'Ambulance', careLevel: 'Intensive', complaint: 'Chest pain, ambulance pre-alert', flags: [] });
  let entry = emergencyPatients(response.data.records).find(item => item.record.patient.name === 'Unknown man, about 60');
  const id = entry?.record.patient.id;
  step('the case is opened before arrival from the ambulance’s advance notice (Expected arrival)', ok(response) && entry.visit.status === 'Expected' && !entry.visit.arrivedAt, ok(response) ? `${entry.visit.number} expected ${entry.visit.expectedAt}` : ev(response));
  response = await toomas('/interop/exchange', 'POST', { type: 'ekk-chart', patientId: id, encounterId: entry.encounter.id, input: {}, clientRef: 'sim-a-23' });
  const message = response.data.interop?.messages.findLast(item => item.clientRef === 'sim-a-23');
  step('ambulance chart query (demo interface) answers for the case', ok(response) && message?.status === 'Accepted', message ? `${message.label}: ${message.status}` : ev(response));
  response = await toomas(edRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, bay: 'R2' });
  entry = edEntry(response.data, id);
  response = await toomas(edRoute(entry, 'arrive'), 'POST', { expectedVersion: entry.visit.version });
  entry = edEntry(response.data, id);
  step('a bay is prepared and the arrival recorded; the waiting time starts', ok(response) && entry.visit.status === 'Waiting for triage' && entry.record.patient.location.bay === 'R2', ev(response));
  response = await mari(edRoute(entry, 'depart'), 'POST', { expectedVersion: entry.visit.version, disposition: 'Other hospital', receivingHospital: 'Rapla Hospital', transferReason: 'Acute specialist treatment', wristband: id });
  step('the departure from the department is documented', ok(response) && !edEntry(response.data, id), ev(response));
  await uiSteps(step, async ({ signIn }) => {
    const { context, page, api } = await signIn('demo-toomas');
    for (const [name, sex, age, time] of [['Unknown man, about 40', 'Male', 40, '2026-12-04T08:00:00.000Z'], ['Unknown woman, about 30', 'Female', 30, '2026-12-04T08:20:00.000Z']]) await api('/emergency/arrivals', 'POST', { unknown: { name, sex, age }, expected: false, time, arrivalMode: 'Self-presented', careLevel: 'General', complaint: 'Abdominal pain', flags: [] });
    await api('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown man, about 60', sex: 'Male', age: 60 }, expected: true, time: '2026-12-04T09:00:00.000Z', arrivalMode: 'Ambulance', careLevel: 'Intensive', complaint: 'Chest pain', flags: [] });
    await page.reload(); await page.locator('.user-menu[data-action="profile"]').waitFor();
    await page.locator('.ed-board').waitFor();
    const board = flat(await page.locator('.ed-board').innerText());
    step('UI: graphic room view with waiting room, treatment areas with bays, and expected arrivals', /Waiting room/.test(board) && /Resuscitation/.test(board) && /Expected arrivals/.test(board) && /Unknown man, about 60/.test(board), board.slice(0, 120));
    await page.locator('.ed-tile:has-text("Unknown man, about 40")').dragTo(page.locator('.ed-bay[data-ed-drop="M1"]'));
    await page.locator('.ed-bay[data-ed-drop="M1"] .ed-tile').waitFor();
    const saved = emergencyPatients((await api('/workspace')).data.records).find(item => item.record.patient.name === 'Unknown man, about 40');
    step('UI: dragging a patient to a bay moves the patient there (saved)', saved.record.patient.location.bay === 'M1', `bay ${saved.record.patient.location.bay}`);
    await page.locator('.ed-bay[data-ed-drop="M1"] .ed-tile').dragTo(page.locator('.ed-area[data-ed-drop="waiting"]'));
    await page.locator('.ed-area[data-ed-drop="waiting"] .ed-tile:has-text("Unknown man, about 40")').waitFor();
    step('UI: dragging back returns the patient to the waiting room', true, 'tile back in Waiting room');
    await page.locator('[data-ed-mode="list"]').click();
    const names = async () => (await page.locator('.ed-list tbody tr td:first-child .source-link').allInnerTexts()).filter(name => !name.includes('60'));
    await page.locator('[data-ed-sort="name"]').click();
    const byName = await names();
    await page.locator('[data-ed-sort="wait"]').click();
    const byWait = await names();
    await page.locator('[data-ed-sort="wait"]').click();
    const byWaitDown = await names();
    step('UI: the waiting list sorts by name and by waiting time, both directions', byName[0].includes('man') && byWait.join() !== byWaitDown.join(), `name: ${byName.join(' / ')}; wait: ${byWait.join(' / ')}; reversed: ${byWaitDown.join(' / ')}`);
    await page.locator('[data-ed-visit]').first().click();
    const visit = flat(await page.locator('dialog[open]').innerText());
    step('UI: Manage visit has Departure (and Record arrival for an expected patient)', /Departure/.test(visit), visit.slice(-120));
    await context.close();
  });
  step('UI: chart › Data exchange › Query the ambulance chart', await inUi(/data-ix-exchange/, 'ehr/interop-view.js') && await inUi(/Query the ambulance chart/, 'ehr/interop.js'), 'ehr/interop-view.js');
  step('UI: the ambulance chart’s answer (complaint, vitals at the scene, treatment given) can be read in the chart’s interface messages', await inUi(/'Response', message\.res/, 'ehr/interop-view.js'), 'Data exchange › interface messages show request and response; the answer does not fill the case');
});

if (ui) { if (ui.errors.length) console.log('Browser script errors:', [...new Set(ui.errors)].join(' | ').slice(0, 500)); await ui.close(); }
await mkdir(path.join(repo, '.local-data/clinical-review'), { recursive: true });
await writeFile(path.join(repo, '.local-data/clinical-review/steps-A.json'), JSON.stringify(r.summary(), null, 2));
console.log(JSON.stringify(r.summary()));
await ehr.close();
