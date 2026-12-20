// Run with npm run test:fast -- scripts/browser-ehr-timed-dose.mjs for a disposable database.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';
import { createTestSite, removeTestSite } from './test-site.mjs';
import { findPatient, selectStaff } from './browser-ehr-controls.mjs';

const directory = await createTestSite(path.join(tmpdir(), 'ehr-timed-dose-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  env: { ...process.env, HOST: '127.0.0.1', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '', browser;
server.stderr.on('data', chunk => { output += chunk; });
const errors = [], patientId = 'DEMO-2048';
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 30000);
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('error', reject);
  });
  const post = async (context, route, data) => {
    const response = await context.request.post(url + '/api/ehr/' + route, { data, headers: { 'X-Demo-Role': 'clinician' } });
    if (!response.ok()) throw Error(route + ': ' + (await response.json()).error);
    return response.json();
  };
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const doctor = await browser.newContext();
  await post(doctor, 'simulation/clock', { now: '2026-12-04T10:40' });
  await post(doctor, 'session', { userId: 'demo-andres', password: demoPassword });
  const workspace = await post(doctor, 'medications', { patientId, encounterId: 'current', drugId: 'acetylcysteine', route: 'IV', dose: '', dosePerKg: 100, frequency: 'Once', infuseOverMinutes: 120, startCondition: 'Proceed only after a documented bedside review', startAt: '2026-12-04T09:15:00+02:00' });
  const id = workspace.records.find(record => record.patient.id === patientId).medications.find(item => item.drugId === 'acetylcysteine').id;
  const following = await post(doctor, 'medications', { patientId, encounterId: 'current', drugId: 'acetylcysteine', route: 'IV', dose: '', dosePerKg: 200, frequency: 'Once', infuseOverMinutes: 600, startAt: '2026-12-04T11:15:00+02:00' });
  const nextId = following.records.find(record => record.patient.id === patientId).medications.find(item => item.drugId === 'acetylcysteine' && item.id !== id).id;
  const regular = await post(doctor, 'medications', { patientId, encounterId: 'current', drugId: 'thiamine', route: 'IV', dose: '100 mg', frequency: 'Three times daily', times: ['10:45', '16:00', '22:00'], startAt: '2026-12-04T10:45:00+02:00' });
  const regularId = regular.records.find(record => record.patient.id === patientId).medications.find(item => item.drugId === 'thiamine').id;
  await post(doctor, 'simulation/clock', { now: '2026-12-04T11:40' });
  let rescueId;
  for (const language of ['en', 'et']) for (const width of [1440, 820, 390]) {
    const et = language === 'et';
    const context = await browser.newContext({ locale: et ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: 900 } });
    await context.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    const chart = async userId => {
      await post(context, 'session', { userId, password: demoPassword });
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(url);
      await page.locator('.user-menu').waitFor();
      if (await page.locator('[data-action="open-sidebar"]').isVisible()) await page.locator('[data-action="open-sidebar"]').click();
      await page.locator('.workarea-nav [data-care="patients"]').click();
      await findPatient(page, patientId);
      return page;
    };
    const rx = await chart('demo-andres');
    await rx.locator('.care-nav [data-care="medications"]').click();
    await rx.locator('[data-med-view="list"]').click();
    if (rescueId) {
      await rx.locator('[data-med="' + rescueId + '"]').first().click();
      await rx.locator('[data-edit-med-field="frequency"]').click();
    } else {
      await rx.locator('[data-action="new-prescription"]').click();
      await rx.locator('#rx-search').fill('diazepam');
      await rx.locator('[data-rx-pick="diazepam"]').click();
      await rx.locator('#rx-route').selectOption('Oral');
      await rx.locator('#rx-dose').fill('10 mg');
      await rx.locator('#rx-frequency').selectOption('Every 4 hours as needed');
      await rx.locator('#rx-prn-max').fill('60');
      await rx.locator('#rx-prn-doses').fill('6');
    }
    const interval = (width === 820) === et ? '1' : '1.5';
    await rx.locator('#rx-prn-interval').fill(et ? interval.replace('.', ',') : interval);
    const expected = new RegExp((et ? 'vähemalt ' : 'at least ') + (et ? interval.replace('.', ',') : interval) + ' h');
    assert.match(await rx.locator('#rx-daily').innerText(), expected);
    assert.match(await rx.locator('#rx-daily').innerText(), /60 mg/);
    const frequency = rx.locator('#rx-frequency').locator('..').locator('input:visible');
    assert.match(await frequency.inputValue(), expected);
    const saved = rx.waitForResponse(r => r.url().endsWith('/api/ehr/medications' + (rescueId ? '/' + rescueId : '')) && r.request().method() === (rescueId ? 'PUT' : 'POST'));
    await rx.locator('button[form="rx-form"]').click();
    const response = await saved, result = await response.json();
    assert.ok(response.ok(), result.error);
    rescueId = result.records.find(r => r.patient.id === patientId).medications.find(m => m.drugId === 'diazepam' && m.status === 'Active').id;
    await rx.close();
    const page = await chart('demo-jaana');
    const mar = async () => {
      await page.locator('.care-nav [data-care="medications"]').click();
      await page.locator('[data-med-view="day"]').click();
    };
    await mar();
    await page.locator('.mar [data-dose-med="' + regularId + '"]').first().click();
    assert.match(await page.locator('#dose-overlap').innerText(), et ? /määratust lühem.*16:00/ : /Shorter interval.*16:00/);
    await page.locator('#dose-time').fill((et ? '04.12.2026 ' : '04/12/2026 ') + '10:45');
    await page.locator('#dose-overlap').waitFor({ state: 'hidden' });
    // The test changed an unsaved administration. Confirm the shared discard warning.
    await page.locator('#detail-dialog .dialog-header .close-button').click();
    assert.match(await page.locator('#dose-error').innerText(), et ? /salvestamata/i : /unsaved/i);
    await page.locator('#detail-dialog .dialog-header .close-button').click();
    await page.locator('#dose-form').waitFor({ state: 'hidden' });
    const rescue = page.locator('.mar [data-med="' + rescueId + '"]').locator('xpath=ancestor::tr[1]');
    assert.match(await rescue.innerText(), expected);
    assert.match(await rescue.innerText(), /60 mg/);
    await rescue.locator('[data-prn-med]').click();
    assert.match(await page.locator('#prn-form').innerText(), expected);
    await page.locator('#detail-dialog .dialog-header .close-button').click();
    const chip = page.locator('.mar [data-dose-med="' + id + '"]');
    const record = async (action, time, reason) => {
      await chip.click();
      const form = page.locator('#dose-form'), select = form.locator('#dose-action');
      if (['pause', 'stop', 'planned'].includes(action)) await select.selectOption(action);
      assert.equal(await select.inputValue(), action);
      if (action === 'given') {
        assert.match(await form.innerText(), /documented bedside review/);
        await select.selectOption('skipped');
        assert.equal(await form.locator('#dose-condition-check').isVisible(), false);
        await select.selectOption('given');
        await form.locator('#dose-condition-met').check();
        await form.locator('#dose-condition-evidence').fill('Review complete at bedside');
      } else {
        assert.match(await form.innerText(), /Review complete at bedside/);
        assert.equal(await form.locator('#dose-condition-check').isVisible(), false);
      }
      if (action === 'resume') {
        assert.match(await form.innerText(), /65 min/);
        assert.match(await form.innerText(), /Cannula lost/);
      }
      if (time) await form.locator('#dose-time').fill((et ? '04.12.2026 ' : '04/12/2026 ') + time);
      if (reason) await form.locator('#dose-reason').fill(reason);
      if (action === 'resume') {
        const warning = await form.locator('#dose-overlap').innerText();
        assert.match(warning, /11:15.*11:40/);
        assert.match(warning, et ? /Palu arstil/ : /Ask the prescriber/);
      }
      if (action === 'given' || action === 'resume') {
        await form.locator('#dose-wristband').fill(patientId);
        await selectStaff(page, 'dose-second', 'demo-andres');
        await form.locator('#dose-second-password').fill(demoPassword);
      } else assert.equal(await form.locator('#dose-second-password:visible').count(), 0);
      assert.ok(await form.evaluate(node => node.scrollWidth <= node.clientWidth + 2), language + ' ' + width + ' ' + action + ' dialog fits');
      const saving = page.waitForResponse(response => response.url().endsWith('/api/ehr/doses') && response.request().method() === 'POST');
      await page.locator('button[form="dose-form"]').click();
      const response = await saving;
      if (!response.ok()) throw Error((await response.json()).error);
      await form.waitFor({ state: 'hidden' });
    };
    await record('given', '09:15');
    assert.match(await chip.innerText(), /11:15/);
    await record('pause', '10:10', 'Cannula lost');
    assert.match(await chip.innerText(), et ? /Peatatud.*65 min/ : /Paused.*65 min/);
    await record('resume', '10:35', 'New cannula');
    assert.match(await chip.innerText(), et ? /Jätkatud.*11:40/ : /Resumed.*11:40/);
    await page.locator('.mar [data-dose-med="' + nextId + '"]').click();
    assert.match(await page.locator('#dose-overlap').innerText(), /11:40/);
    const previous = page.locator('#dose-form [data-previous-dose]');
    assert.match(await previous.innerText(), et ? /Eelmine veenisisene annus.*09:15.*11:40.*kinnitamata/ : /Previous IV dose.*09:15.*11:40.*unconfirmed/);
    await page.locator('#detail-dialog .dialog-header .close-button').click();
    await page.locator('.mar [data-med="' + id + '"]').click();
    const history = page.locator('#detail-dialog .mc-list').filter({ hasText: 'New cannula' }).first();
    assert.match(await history.innerText(), /10:10[\s\S]*10:35[\s\S]*11:40/);
    await history.locator('[data-dose-med="' + id + '"]').click();
    await page.locator('#dose-form').waitFor();
    await page.locator('#detail-dialog .dialog-header .close-button').click();
    await page.locator('.care-nav [data-care="flowsheet"]').click();
    // The flowsheet groups orders of the same drug and route under the latest order.
    // Identify the first bag by its own pause and restart, not by the group ID.
    const lines = page.locator('svg[data-nu-med] .fs-short-run').filter({ hasText: /10:10.*10:35/ });
    await lines.first().waitFor({ state: 'attached' });
    assert.equal(await lines.count(), 2);
    assert.match(await lines.first().textContent(), /10:10.*10:35.*11:40/);
    await mar();
    if (width === 820) {
      await record('stop', '11:25', 'Line removed');
      assert.match(await chip.innerText(), et ? /Lõpetatud enneaegselt 11:25/ : /Stopped early 11:25/);
    } else {
      await record('complete', '11:40');
      assert.match(await chip.innerText(), et ? /Lõppenud 11:40/ : /Finished 11:40/);
    }
    await page.locator('.mar [data-dose-med="' + nextId + '"]').click();
    assert.match(await previous.innerText(), width === 820 ? /11:25.*Jaana Ilves/ : /11:40.*Jaana Ilves/);
    assert.doesNotMatch(await previous.innerText(), /unconfirmed|kinnitamata/);
    await page.locator('#detail-dialog .dialog-header .close-button').click();
    await record('planned', null, 'Reset fictional test administration');
    await page.locator('[data-mc="verbal-order"]').click();
    await page.locator('#rx-search').fill('ondanset');
    await page.locator('[data-rx-pick="ondansetron"]').click();
    const receipt = page.locator('#rx-order-received');
    const readBack = page.locator('#rx-order-read-back');
    assert.equal(await receipt.inputValue(), '');
    assert.equal(await page.locator('#rx-start').inputValue(), '', 'The default start is the save time, even if the form stays open');
    assert.equal(await readBack.inputValue(), '');
    assert.match(await readBack.innerText(), et ? /tagasilugemine kinnitatud/ : /Order read-back confirmed/);
    await receipt.fill((et ? '04.12.2026 ' : '04/12/2026 ') + '11:20');
    await readBack.selectOption('confirmed');
    await page.locator('#rx-route').selectOption('IV');
    assert.match(await receipt.inputValue(), /11:20/);
    assert.equal(await readBack.inputValue(), 'confirmed');
    assert.ok(await page.locator('#rx-form').evaluate(form => form.scrollWidth <= form.clientWidth + 2));
    if (et && width === 390) {
      await selectStaff(page, 'rx-ordered-by', 'demo-siim');
      await page.locator('#rx-dose').fill('4 mg');
      await page.locator('#rx-frequency').selectOption('Once');
      await page.locator('#rx-indication').fill('Iiveldus');
      await page.locator('#rx-start').fill('04.12.2026 11:35');
      const submitted = page.waitForResponse(r => r.url().endsWith('/api/ehr/medications/verbal') && r.request().method() === 'POST');
      await page.locator('button[form="rx-form"]').click();
      const saved = await submitted;
      const body = await saved.json();
      assert.ok(saved.ok(), body.error);
      const phone = body.records.find(r => r.patient.id === patientId).medications.find(m => m.verbalOrder?.orderedById === 'demo-siim');
      assert.equal(phone.verbalOrder.receivedAt, '2026-12-04T09:20:00.000Z');
      assert.equal(phone.start, '2026-12-04T09:35:00.000Z');
      assert.equal(phone.verbalOrder.readBack, true);
      const review = await chart('demo-siim');
      if (await review.locator('[data-action="open-sidebar"]').isVisible()) await review.locator('[data-action="open-sidebar"]').click();
      await review.locator('.workarea-nav [data-care="tasks"]').click();
      const awaiting = review.locator('article.work-task').filter({ has: review.locator('[data-mc-countersign="' + phone.id + '"]') });
      await awaiting.waitFor();
      const details = await awaiting.innerText();
      for (const required of ['Jaana Ilves', '11:20', '11:35', 'Iiveldus']) assert.ok(details.includes(required), details);
      assert.ok(await awaiting.evaluate(el => el.scrollWidth <= el.clientWidth + 2));
      await awaiting.locator('[data-mc-countersign]').click();
      await awaiting.waitFor({ state: 'detached' });
    }
    await context.close();
    console.log(language, width, 'timed IV dose and flowsheet passed');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  await removeTestSite(directory);
}
