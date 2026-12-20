// Run with npm run test:fast -- scripts/browser-ehr-observation-transfer.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';
import { findPatient } from './browser-ehr-controls.mjs';
import { createTestSite, removeTestSite } from './test-site.mjs';

const directory = await createTestSite(path.join(tmpdir(), 'ehr-observation-transfer-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  env: { ...process.env, HOST: '127.0.0.1', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '', browser;
server.stderr.on('data', chunk => { output += chunk; });
const patientId = 'DEMO-2048', assistantId = 'demo-hooldaja', arrivingId = 'demo-piret';
const note = 'Fictional observation recorded before the handoff.';
const errors = [];
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 30000);
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('error', error => { clearTimeout(timer); reject(error); });
  });
  async function change(context, route, data, method = 'POST') {
    const response = await context.request.fetch(url + '/api/ehr/' + route, {
      method, data, headers: { 'X-Demo-Role': 'clinician' },
    });
    const result = await response.json();
    assert.ok(response.ok(), route + ': ' + result.error);
    return result;
  }
  const signIn = (context, userId) => change(context, 'session', { userId, password: demoPassword });
  const orderFrom = (workspace, id) => workspace.records.find(record => record.patient.id === patientId)
    .specialties.find(item => item.kind === 'observation' && (!id || item.id === id));

  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const doctor = await browser.newContext(), assistant = await browser.newContext(), nurse = await browser.newContext();
  await change(doctor, 'simulation/clock', { now: '2026-12-04T10:40' });
  await signIn(doctor, 'demo-andres');
  await signIn(assistant, assistantId);
  await signIn(nurse, 'demo-jaana');
  const created = await change(doctor, 'specialties', {
    patientId, encounterId: 'current', kind: 'observation',
    values: {
      start: '2026-12-04T10:15:00+02:00', observationLevel: 'Continuous 1:1', observationMinutes: 15,
      nurseId: assistantId, orderedById: 'demo-andres', reason: 'Fictional teaching case',
    },
  });
  const { id, version } = orderFrom(created);
  const route = 'specialties/' + id;
  const checked = await change(assistant, route + '/entry', {
    expectedVersion: version, entry: { time: '2026-12-04T10:30:00+02:00', observation: note },
  });
  assert.equal(orderFrom(checked, id).entries.length, 1);
  const plan = await change(nurse, 'nursing/patients/' + patientId + '/problems', {
    diagnosisId: 'ND-SUI', outcomes: ['kept-safe'],
    interventions: [{ id: 'safety-reassessment', dueAt: '2026-12-04T15:45:00.000Z' }],
  });
  // Compare the same clinical projection before and after the handoff.
  // The assistant receives only time, observation and observer name.
  let order = orderFrom(plan, id);
  assert.equal(order.entries[0].observation, note);
  assert.equal(order.entries[0].retrospective, true);
  const problem = plan.nursing.entries.find(item => item.patientId === patientId && item.diagnosisId === 'ND-SUI');
  assert.ok(problem);

  for (const language of ['en', 'et']) for (const width of [1440, 820, 390]) {
    const et = language === 'et';
    const context = await browser.newContext({
      locale: et ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: 900 },
    });
    try {
      await context.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
      await signIn(context, arrivingId);
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(url);
      await page.locator('.user-menu').waitFor();
      const sidebar = page.locator('[data-action="open-sidebar"]');
      if (await sidebar.isVisible()) await sidebar.click();
      await page.locator('.workarea-nav [data-care="patients"]').click();
      await findPatient(page, patientId);
      await page.locator('.care-nav [data-care="nursing-care"]').click();
      await page.locator('[data-nu-tab="plan"]').click();
      const card = page.locator('.nursing-problem').filter({ has: page.locator(`[data-nu-plan="${problem.id}"]`) });
      assert.match(await card.innerText(), et ? /Dokumenteeri jälgimiskontrollid õendussekkumistest eraldi/ : /Record observation checks separately from nursing interventions/);
      const link = card.locator(`[data-spc-record="${id}"]`).filter({ hasText: et ? 'Arsti määratud tõhustatud jälgimine' : 'Physician order for enhanced observation' });
      assert.match(await link.innerText(), /1:1/);
      await link.click();
      const dialog = page.locator('#detail-dialog');
      const take = dialog.locator('[data-spc-take-observation]');
      await take.waitFor();
      assert.match(await take.innerText(), et ? /Võta jälgimine üle/ : /Take over as observer/);
      assert.match(await dialog.innerText(), /Malle Jõe/);
      assert.ok((await dialog.innerText()).includes(note));
      await take.scrollIntoViewIfNeeded();
      const bounds = await take.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1, 'takeover button fits in the viewport');
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'order dialog has no horizontal overflow');
      const saved = page.waitForResponse(response => response.url().endsWith('/api/ehr/' + route) && response.request().method() === 'PUT');
      await take.click();
      const response = await saved;
      const workspace = await response.json();
      assert.ok(response.ok(), workspace.error);
      const updated = orderFrom(workspace, id);
      assert.equal(updated.status, 'Active');
      assert.deepEqual(updated.values, { ...order.values, nurseId: arrivingId });
      assert.deepEqual(updated.entries, order.entries);
      assert.equal(workspace.tasks.find(task => task.id === updated.taskIds[0])?.assignedTo, arrivingId);
      await dialog.getByText('Piret Nõmm', { exact: true }).waitFor();
      assert.ok((await dialog.innerText()).includes(note));
      assert.equal(await take.count(), 0);
      await dialog.locator(`[data-spc-edit="${id}"]`).click();
      const edit = dialog.locator('#spc-form');
      await edit.waitFor();
      for (const field of ['start', 'observationLevel', 'observationMinutes']) {
        assert.equal(await edit.locator('#spc-' + field).count(), 0, field + ' is locked after a check');
      }
      assert.match(await edit.innerText(), /1:1/);
      assert.match(await edit.innerText(), /15/);
      // A late observation may include an explanation. The plain note must not be silently truncated.
      await page.keyboard.press('Escape');
      if (!(await dialog.isVisible())) await link.click();
      await dialog.locator(`[data-spc-entry="${id}"]`).click();
      const longNote = 'Fictional interval and reason: ' + 'Patient resting comfortably. '.repeat(8);
      const noteField = dialog.locator('#spe-observation');
      await noteField.fill(longNote);
      assert.equal(await noteField.inputValue(), longNote);
      const reset = await change(doctor, route, {
        expectedVersion: updated.version, values: { ...updated.values, nurseId: assistantId },
      }, 'PUT');
      order = orderFrom(reset, id);
      console.log(language, width, 'observation transfer passed');
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  await removeTestSite(directory);
}
