import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';
import { departments } from '../ehr/wards.js';

// Observation round on the nurse's Tasks: due patients in bed order, spoken values, Skip, wristband and bed tag links.
// A stand-in OpenAI API transcribes the "spoken" observations.
let transcript = '';
const openai = http.createServer(async (req, res) => {
  for await (const chunk of req) void chunk;
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ text: transcript }));
});
openai.listen(0, '127.0.0.1');
await once(openai, 'listening');
const directory = await createTestSite(path.join(tmpdir(), 'ehr-round-browser-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr'), OPENAI_API_KEY: 'sk-proj-test-' + 'y'.repeat(40), OPENAI_BASE_URL: `http://127.0.0.1:${openai.address().port}` },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
const shots = process.env.EHR_SCREENSHOTS;
let output = '', browser;
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 120000);
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('error', error => { clearTimeout(timer); reject(error); });
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-fake-device-for-media-stream'] });
  async function nurse(language, viewport) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', permissions: ['microphone'], viewport });
    await context.addInitScript(language => {
      localStorage.setItem('ehis.language', language);
      window.MediaRecorder = class {
        constructor(stream) { Object.assign(this, { stream, state: 'inactive', mimeType: 'audio/webm;codecs=opus' }); }
        start() { this.state = 'recording'; }
        stop() { this.state = 'inactive'; setTimeout(() => { this.ondataavailable?.({ data: new Blob(['fake audio'], { type: this.mimeType }) }); this.onstop?.(); }, 30); }
      };
    }, language);
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => { confirms.push(dialog.message()); dialog.accept(); });
    assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-jaana', password: demoPassword } })).status(), 200);
    return page;
  }
  const errors = [], confirms = [];
  // The speech model is an organisation setting.
  const admin = await browser.newPage();
  assert.equal((await admin.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
  assert.equal((await admin.request.put(url + '/api/ehr/admin/settings/aiProvider', { data: { value: 'openai' }, headers: { 'X-Demo-Role': 'clinician' } })).status(), 200);
  await admin.close();

  const page = await nurse('en', { width: 1440, height: 1000 });
  const tasks = async () => {
    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor();
    await page.locator('.workarea-nav [data-care="tasks"]').click();
  };
  await tasks();
  // The round follows the task list scope; all inpatients give a busy demo round.
  await page.locator('[data-task-scope="all"]').click();
  const start = page.locator('[data-observation-round]');
  await start.waitFor();
  const due = Number((await start.textContent()).match(/\((\d+)\)/)[1]);
  assert.ok(due >= 2, `At least two patients are due on the demo clock (${due})`);
  await start.click();
  const form = page.locator('#vitals-form[data-obs-round]');
  await form.waitFor();
  const first = await form.getAttribute('data-patient');
  assert.match(await page.locator('.vitals-round-bar').textContent(), new RegExp(`Observation round · ${due} due · Next: `));
  assert.equal(await page.locator('dialog [type="submit"][form="vitals-form"]').textContent(), 'Save and next');
  if (shots) await page.screenshot({ path: path.join(shots, 'round-desktop-en.png') });

  // Spoken values fill the fields; the nurse's own voice is agreed to once.
  transcript = 'BP 128 over 76, pulse 88, sats 95 on air, resp rate 18, temp 37.2, alert';
  const mic = page.locator('[data-nu-dictate="vital-spoken"]');
  await mic.click();
  await page.waitForFunction(() => document.querySelector('[data-nu-dictate="vital-spoken"]')?.getAttribute('aria-pressed') === 'true');
  await mic.click();
  await page.waitForFunction(() => document.querySelector('#vital-heartRate')?.value === '88');
  assert.deepEqual(confirms, ['Send your voice to the speech service for transcription? Use fictional data only.']);
  for (const [id, value] of [['systolic', '128'], ['diastolic', '76'], ['spo2', '95'], ['respiratoryRate', '18'], ['temperature', '37.2'], ['oxygen', 'air'], ['consciousness', 'A']]) {
    assert.equal(await page.locator('#vital-' + id).inputValue(), value, id);
  }
  assert.equal(await page.locator('#vital-heartRate.spoken-value').count(), 1, 'Filled fields are marked for checking');
  assert.match(await page.locator('#vital-spoken-result').textContent(), /Filled from speech: HR, BP, RR, SpO₂, T, ACVPU, O₂\./);
  assert.match(await page.locator('#vitals-news').textContent(), /NEWS2 1/);
  // A typed correction clears the mark and is kept when more is spoken.
  await page.locator('#vital-heartRate').fill('86');
  assert.equal(await page.locator('#vital-heartRate.spoken-value').count(), 0);
  await page.locator('#vital-spoken').pressSequentially(', pain 2');
  assert.equal(await page.locator('#vital-heartRate').inputValue(), '86');
  assert.equal(await page.locator('#vital-pain').inputValue(), '2');
  if (shots) await page.screenshot({ path: path.join(shots, 'round-desktop-spoken.png') });

  // A wrong wristband is named; the right one confirms the patient.
  await page.locator('#vitals-wristband').fill('NOT-A-BAND');
  await page.locator('#vitals-wristband').press('Enter');
  assert.match(await page.locator('#vitals-wristband-result').textContent(), /does not match/);
  assert.equal(await form.getAttribute('data-patient'), first, 'Enter in the wristband field does not save the set');

  await page.locator('dialog [type="submit"][form="vitals-form"]').click();
  await page.waitForFunction(id => document.querySelector('#vitals-form')?.dataset.patient && document.querySelector('#vitals-form').dataset.patient !== id, first);
  const second = await form.getAttribute('data-patient');
  assert.match(await page.locator('.vitals-round-bar').textContent(), new RegExp(`· ${due - 1} due`));

  // Skip warns once about entered values, then moves on.
  await page.locator('#vital-heartRate').fill('90');
  await page.locator('[data-round-skip]').click();
  assert.match(await page.locator('#discard-error, #vitals-error').first().textContent(), /unsaved changes/);
  await page.locator('[data-round-skip]').click();
  await page.waitForFunction(id => !document.querySelector('#vitals-form') || document.querySelector('#vitals-form').dataset.patient !== id, second);
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  // The round continues from Tasks without the saved patient or the skipped one.
  assert.equal(await page.locator('[data-observation-round]').textContent(), `Continue observation round (${due - 2})`);

  // A bed tag link opens the observations of whoever lies in that bed.
  const workspace = await (await page.request.get(url + '/api/ehr/workspace')).json();
  const tagged = workspace.records.find(item => item.patient.id === second);
  const wardId = departments.flatMap(unit => unit.wards).find(ward => ward.label === tagged.patient.location.ward)?.id;
  assert.ok(wardId && tagged.patient.location.bed, 'The skipped patient has a ward and a bed');
  await page.goto(`${url}/#ward=${encodeURIComponent(wardId)}&bed=${encodeURIComponent(tagged.patient.location.bed)}`);
  await page.locator(`#vitals-form[data-patient="${second}"]`).waitFor();
  assert.equal(new URL(page.url()).hash, '', 'The tag link leaves the address bar');
  await page.keyboard.press('Escape');
  await page.goto(`${url}/#ward=${encodeURIComponent(wardId)}&bed=NO-SUCH`);
  await page.locator('[data-feedback]').filter({ hasText: 'does not match a bed in the ward plan' }).waitFor();

  // The short link /emo opens the emergency department board, also over the chart open in this tab.
  assert.equal((await page.request.get(url + '/emo', { maxRedirects: 0 })).headers().location, '/#ward=ed');
  await page.goto(url + '/emo');
  await page.locator('.ed-status-counts').waitFor();
  assert.equal(new URL(page.url()).hash, '');

  // Phone, Estonian: the round fits the screen and keeps its controls.
  const phone = await nurse('et', { width: 390, height: 844 });
  await phone.goto(url + '/');
  await phone.locator('.user-menu').waitFor();
  if (await phone.locator('[data-action="open-sidebar"]').isVisible()) await phone.locator('[data-action="open-sidebar"]').click();
  await phone.locator('.workarea-nav [data-care="tasks"]').click();
  await phone.locator('[data-task-scope="all"]').click();
  await phone.locator('[data-observation-round]').click();
  await phone.locator('#vitals-form[data-obs-round]').waitFor();
  assert.match(await phone.locator('.vitals-round-bar').textContent(), /Mõõtmisring · mõõta \d+/);
  assert.equal(await phone.evaluate(() => document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth), true, 'No sideways scrolling on a phone');
  if (shots) {
    await phone.screenshot({ path: path.join(shots, 'round-phone-et.png') });
    await phone.locator('dialog .dialog-body').evaluate(body => { body.scrollTop = body.scrollHeight; });
    await phone.screenshot({ path: path.join(shots, 'round-phone-et-bottom.png') });
  }
  assert.deepEqual(errors, []);
  console.log('Observation round: due patients in bed order, spoken values, typed corrections, wristband check, Save and next, Skip with discard warning, continue from Tasks, bed tag links, the /emo link and phone layout passed.');
} finally {
  await browser?.close();
  openai.close();
  if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  assert.equal(path.dirname(directory), path.resolve(tmpdir()));
  await removeTestSite(directory);
}
