// Adversarial coordination and chart dialog checks against a disposable EHR database.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';
import { demoNow } from '../ehr/model.js';
import { clickChartControl, selectStaff } from './browser-ehr-controls.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-workflow-adversarial-'));
assert.equal(path.dirname(directory), path.resolve(tmpdir()));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: root, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let output = '', browser;
const errors = [], checked = [], layoutProblems = [];
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 15000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('error', reject);
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Tallinn', extraHTTPHeaders: { 'X-Demo-Role': 'clinician' }, viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(() => localStorage.setItem('ehis.language', 'en'));
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  const api = async (route, body) => {
    const response = body === undefined ? await page.request.get(url + '/api/ehr/' + route) : await page.request.post(url + '/api/ehr/' + route, { data: body });
    const data = await response.json();
    assert.equal(response.status(), 200, JSON.stringify(data));
    return data;
  };
  await api('session', { userId: 'demo-andres', password: demoPassword });
  const record = data => data.records.find(record => record.patient.id === 'DEMO-2048');
  for (const patientId of ['DEMO-2048', 'DEMO-2051']) await api('tasks', { patientId, assignedTo: 'demo-andres', label: 'Adversarial task ' + patientId, dueAt: demoNow });
  const certificate = record(await api('work-certificates', { patientId: 'DEMO-2048', encounterId: 'current', type: 'Sick leave', start: '2026-12-02', diagnosisCode: 'K80.2' })).workCertificates.at(-1);
  const transport = record(await api('transports', { patientId: 'DEMO-2048', mode: 'Stretcher', from: 'Ward 4B', to: 'Radiology', time: demoNow })).transports.at(-1);
  const referral = (await api('referrals', { patientId: 'DEMO-2048', encounterId: 'current', targetType: 'outpatient', targetId: 'internal-medicine', priority: 'Routine', question: 'Adversarial waiting list identity check.' })).referrals.at(-1);
  await api('simulation/clock', { now: '2026-12-04T15:00' });
  await page.goto(url + '/'); await page.locator('.user-menu').waitFor();
  const close = async () => { if (await page.locator('dialog[open]').count()) await page.locator('dialog[open] [data-action="close-dialog"]').first().click(); };
  async function work(id) {
    await close();
    if (await page.locator('[data-action="open-sidebar"]').isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await page.locator(`.workarea-nav [data-care="${id}"]`).click();
  }
  async function chart() {
    await work('patients'); await page.locator('#patient-scope').selectOption('all'); await page.locator('[data-patient="DEMO-2048"]').first().click();
  }
  async function inspect(name) {
    const dialog = page.locator('#detail-dialog');
    assert.ok(await dialog.isVisible(), name);
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      if (!await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1)) layoutProblems.push(name + ': ' + JSON.stringify(await dialog.evaluate(node => [...node.querySelectorAll('*')].filter(item => item.getBoundingClientRect().right > node.getBoundingClientRect().right + 1).map(item => [item.tagName, item.className, item.id, item.clientWidth, item.scrollWidth]).slice(0, 12))));
      assert.ok(await dialog.locator('button').first().isVisible(), name + ': close action visible');
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    checked.push(name);
    console.log('Checked: ' + name);
  }
  async function open(selector, name) { await clickChartControl(page.locator(selector).first()); await inspect(name); }
  async function save(form, route) {
    const response = page.waitForResponse(response => response.url().endsWith('/api/ehr/' + route) && response.request().method() === 'POST');
    await page.locator(`button[form="${form}"]`).click();
    const result = await response; assert.equal(result.status(), 200, await result.text());
  }

  await work('tasks');
  let data = await api('workspace');
  const tasks = data.tasks.filter(task => task.label.startsWith('Adversarial task'));
  await page.locator(`[data-pc-select-task="${tasks[0].id}"]`).check();
  await page.locator('#task-filter-patient').selectOption(tasks[1].patientId);
  assert.ok(await page.locator('[data-pc-complete-selected]').isDisabled(), 'A filtered-out selection cannot complete hidden work');
  await page.locator(`[data-pc-select-task="${tasks[1].id}"]`).check();
  // The batch control is outside a form.
  const completed = page.waitForResponse(response => response.url().endsWith('/api/ehr/tasks/complete') && response.request().method() === 'POST');
  await page.locator('[data-pc-complete-selected]').click(); assert.equal((await completed).status(), 200);
  data = await api('workspace');
  assert.equal(data.tasks.find(task => task.id === tasks[0].id).status, 'open');
  assert.equal(data.tasks.find(task => task.id === tasks[1].id).status, 'done');
  await page.locator('#task-filter-patient').selectOption(tasks[0].patientId);
  await page.locator(`[data-pc-assign-task="${tasks[0].id}"]`).click();
  await inspect('Task handover');
  assert.ok((await page.locator('#pc-task-assign-form').innerText()).includes(record(data).patient.name));
  await close();

  await work('schedule');
  await page.locator('#op-by').selectOption('doctor');
  await selectStaff(page, 'op-id', 'demo-eleri');
  await page.locator('[data-scheduling-prefix="outpatient"] [data-scheduling-view="day"]').click();
  await open('[data-op-noshow="APT-NORA"]', 'Appointment no-show');
  assert.ok((await page.locator('#op-noshow-form').innerText()).includes(data.records.find(record => record.patient.id === 'DEMO-2062').patient.name));
  await close();
  for (const [selector, name] of [
    ['[data-op-open="book"]', 'Appointment booking'], ['[data-op-move="APT-NORA"]', 'Appointment rescheduling'], ['[data-op-cancel="APT-NORA"]', 'Appointment cancellation'],
    ['[data-op-open="template"]', 'Weekly slot template'], ['[data-op-open="block"]', 'Clinician time block'], ['[data-op-open="maintenance"]', 'Device maintenance'],
  ]) { await open(selector, name); await close(); }
  for (const [selector, name] of [[`[data-queue-priority="${referral.id}"]`, 'Waiting-list priority'], [`[data-queue-remove="${referral.id}"]`, 'Waiting-list removal']]) {
    await open(selector, name); assert.ok((await page.locator('dialog').innerText()).includes(record(data).patient.name)); await close();
  }
  await page.locator('[data-scheduling-prefix="outpatient"] [data-scheduling-view="resources"]').click();
  const template = 'TPL-ALEX-OWN';
  await open(`[data-op-remove="templates/${template}"]`, 'Calendar template removal confirmation');
  assert.notEqual((await api('workspace')).outpatient.templates.find(row => row.id === template).status, 'Removed');
  await close();

  assert.notEqual((await api('workspace')).outpatient.templates.find(row => row.id === template).status, 'Removed');
  await open(`[data-op-remove="templates/${template}"]`, 'Calendar template removal action');
  await save('op-remove-form', `calendar/templates/${template}/remove`);
  assert.equal((await api('workspace')).outpatient.templates.find(row => row.id === template).status, 'Removed');

  await chart();
  await open(`[data-tvl-open="${certificate.id}"]`, 'Incapacity certificate');
  await open(`[data-tvl-cancel="${certificate.id}"]`, 'Certificate cancellation confirmation');
  assert.equal(record(await api('workspace')).workCertificates.find(row => row.id === certificate.id).status, 'Active');
  await page.locator(`dialog [data-tvl-open="${certificate.id}"]`).click();
  assert.equal(record(await api('workspace')).workCertificates.find(row => row.id === certificate.id).status, 'Active');
  await page.locator(`[data-tvl-cancel="${certificate.id}"]`).click();
  await save('tvl-cancel-form', `work-certificates/${certificate.id}/cancel`);
  assert.equal(record(await api('workspace')).workCertificates.find(row => row.id === certificate.id).status, 'Cancelled');
  await open('[data-transport-calendar]', 'Transport calendar');
  await open(`[data-transport-status="Cancelled|${transport.id}"]`, 'Transport cancellation confirmation');
  assert.equal(record(await api('workspace')).transports.find(row => row.id === transport.id).status, 'Booked');
  await page.locator('dialog [data-transport-calendar]').click();
  assert.equal(record(await api('workspace')).transports.find(row => row.id === transport.id).status, 'Booked');
  await page.locator(`[data-transport-status="Cancelled|${transport.id}"]`).click();
  await save('transport-cancel-form', `transports/${transport.id}/status`);
  assert.equal(record(await api('workspace')).transports.find(row => row.id === transport.id).status, 'Cancelled');
  await close();

  await open('[data-pc-body]', 'Body diagram keyboard placement');
  await page.locator('#pc-mark-kind').selectOption('Wound');
  await page.locator('#pc-mark-comment').fill('Keyboard marker');
  await page.locator('[data-pc-body-svg]').focus();
  await page.keyboard.press('Enter'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown');
  assert.equal(await page.locator('.pc-new-point').getAttribute('cx'), '105');
  assert.equal(await page.locator('.pc-new-point').getAttribute('cy'), '185');
  assert.ok(await page.locator('[data-pc-body-svg]').evaluate(node => document.activeElement === node));
  await page.locator('[data-pc-view="Back"]').click();
  assert.ok(await page.locator('button[form="pc-body-form"]').isDisabled(), 'Changing the body view clears an invisible pending marker');
  assert.equal(await page.locator('#pc-mark-kind').inputValue(), 'Wound');
  assert.equal(await page.locator('#pc-mark-comment').inputValue(), 'Keyboard marker');
  await page.locator('[data-pc-body-svg]').focus(); await page.keyboard.press('Enter'); await page.keyboard.press('ArrowRight');
  await save('pc-body-form', 'body-marks');
  const marker = record(await api('workspace')).bodyMarks.at(-1);
  assert.deepEqual([marker.view, marker.x, marker.y, marker.kind, marker.comment], ['Back', 105, 180, 'Wound', 'Keyboard marker']);
  await close();

  for (const [selector, name] of [
    ['[data-action="patient-details"]', 'Patient details'], ['[data-pc-scores]', 'Scores catalogue'], ['[data-pc-legacy]', 'Legacy archive'],
    ['[data-bed-plan]', 'Planned discharge'], ['[data-adt="discharge"]', 'Discharge review'], ['[data-adt="away"]', 'Temporary location'], ['[data-adt="provider-transfer"]', 'Provider transfer'],
    ['[data-epi-new="epicrisis"]', 'Discharge summary editor'], ['[data-care-readiness]', 'Discharge readiness'],
    ['[data-care-transition-new="Transfer"]', 'Transfer handover request'], ['[data-care-transition-new="Level change"]', 'Care-level change'], ['[data-care-transition-new="Aftercare"]', 'Aftercare request'],
    ['[data-care-transition-new="Discharge delay"]', 'Discharge barrier'], ['[data-care-transition-new="Pending result"]', 'Pending-result follow-up'],
  ]) { await open(selector, name); await close(); }
  const summary = record(await api('discharge-documents', { patientId: 'DEMO-2048', encounterId: 'current', kind: 'epicrisis', sections: { course: 'Adversarial print identity check.' }, diagnosisIds: [], labIds: [], imagingIds: [], sign: false })).dischargeDocuments.at(-1);
  await page.reload(); await chart();
  await open(`[data-epi-open="${summary.id}"]`, 'Discharge summary print identity');
  await page.evaluate(() => { window.print = () => {}; });
  await page.locator('[data-epi-print=""]').click(); await page.emulateMedia({ media: 'print' });
  assert.ok(await page.locator('dialog .dialog-patient').isVisible(), 'The printed summary retains identity when the chart header is hidden');
  const printedIdentity = await page.locator('dialog .dialog-patient').innerText();
  assert.ok(printedIdentity.includes(record(data).patient.name)); assert.ok(printedIdentity.includes(record(data).patient.personalCode));
  await page.emulateMedia({ media: 'screen' }); await page.evaluate(() => document.body.classList.remove('printing-document')); await close();
  await work('patients');
  for (const [selector, name] of [['[data-adt="register"]', 'Patient registration'], ['[data-adt="unknown"]', 'Unknown patient registration'], ['[data-adt="foreign"]', 'Foreign patient registration']]) {
    if (selector !== '[data-adt="register"]') await page.locator('[data-adt="register"]').click();
    await open(selector, name); await close();
  }
  await api('session', { userId: 'demo-mari', password: demoPassword }); await page.reload(); await page.locator('.user-menu').waitFor(); await work('emergency');
  for (const [selector, name] of [['[data-ed-arrival="arrived"]', 'Emergency arrival'], ['[data-ed-arrival="expected"]', 'Expected emergency arrival']]) { await open(selector, name); await close(); }
  await page.locator('[data-ed-arrival="arrived"]').click();
  await page.locator('#ed-age').fill('40'); await page.locator('#ed-complaint').fill('Adversarial emergency visit');
  await save('ed-arrival-form', 'emergency/arrivals');
  const visit = await page.locator('[data-ed-visit]').first().getAttribute('data-ed-visit');
  await open(`[data-ed-visit="${visit}"]`, 'Emergency visit management');
  await open('[data-ed-action="triage"]', 'Emergency triage'); await close();
  await open(`[data-ed-visit="${visit}"]`, 'Emergency visit reopening');
  await open('[data-ed-action="depart"]', 'Emergency departure'); await close();
  await api('session', { userId: 'demo-andres', password: demoPassword }); await page.reload(); await page.locator('.user-menu').waitFor();
  await work('ward'); await open('[data-care-flow]', 'Hospital patient flow'); await close();
  await page.locator('[data-ward="map"]').click();
  await open('[data-bed-info]', 'Bed details'); await close();
  assert.deepEqual(errors, []);
  assert.deepEqual(layoutProblems, []);
  await mkdir(path.join(root, '.local-data'), { recursive: true });
  await writeFile(path.join(root, '.local-data/ehr-workflow-adversarial.json'), JSON.stringify({ checked, errors, result: 'PASS' }, null, 2));
  console.log(`PASS: ${checked.length} workflow dialogs at desktop and mobile widths; hidden-task completion, identity, and cancellation persistence verified.`);
} finally {
  await browser?.close();
  if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  await removeTestSite(directory);
}
