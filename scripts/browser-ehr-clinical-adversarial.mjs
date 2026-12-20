// Clinical UI regressions: explicit outcome choices, cross-patient pharmacy context and keyboard theatre access.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { clickChartControl } from './browser-ehr-controls.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-clinical-adversarial-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: root, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let output = '', browser;
const errors = [];
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 120000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('error', error => { clearTimeout(timer); reject(error); });
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const language of ['en', 'et']) for (const width of [1440, 390]) {
    const contexts = [];
    async function person(id) {
      const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: 900 } });
      contexts.push(context);
      await context.addInitScript(language => localStorage.setItem('ehis.language', language), language);
      const page = await context.newPage();
      page.setDefaultTimeout(45000);
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(url + '/');
      await page.locator(`.signin-accounts [data-user="${id}"]`).click();
      await page.locator('#signin-submit').click();
      await page.locator('.user-menu').waitFor();
      return page;
    }
    async function work(page, id) {
      if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
      const target = page.locator(`.workarea-nav [data-care="${id}"]`);
      const menu = page.locator('[data-action="open-sidebar"]');
      if (!await target.isVisible() && await menu.isVisible()) await menu.click();
      await target.click();
    }
    const doctor = await person('demo-andres'), nurse = await person('demo-jaana'), pharmacy = await person('demo-apteek');
    const workspace = async page => (await page.request.get(url + '/api/ehr/workspace')).json();
    const post = async (page, route, data) => { const response = await page.request.post(url + '/api/ehr/' + route, { data, headers: { 'X-Demo-Role': 'clinician' } }); assert.equal(response.status(), 200, await response.text()); return response.json(); };
    const patientId = 'DEMO-2051', patient = (await workspace(doctor)).records.find(record => record.patient.id === patientId).patient;
    const name = `Review medicine ${language} ${width}`;
    await post(doctor, 'medications', { patientId, nonFormulary: true, name, dose: '2.5 mg', route: 'Oral', frequency: 'Once daily' });
    const medication = (await workspace(doctor)).records.find(record => record.patient.id === patientId).medications.find(item => item.name === name);
    const message = 'Review the dose with the current blood pressure.';
    await post(pharmacy, `medications/${medication.id}/intervene`, { message });
    await doctor.reload(); await doctor.locator('.user-menu').waitFor(); await work(doctor, 'tasks');
    const intervention = (await workspace(doctor)).records.find(record => record.patient.id === patientId).pharmacyInterventions.find(item => item.medicationId === medication.id);
    const responseButton = doctor.locator(`[data-mc-response="${intervention.id}"]`);
    assert.ok((await responseButton.locator('xpath=ancestor::article').innerText()).includes(patient.name));
    await responseButton.click();
    const response = await doctor.locator('#mc-medicine-action').innerText();
    for (const expected of [patient.name, patient.personalCode, name, message]) assert.ok(response.includes(expected), expected);

    await pharmacy.reload(); await pharmacy.locator('.user-menu').waitFor();
    await pharmacy.locator('[data-mc-tab="pharmacy"]').click();
    await pharmacy.locator(`[data-mc-intervene="${medication.id}"]`).click();
    assert.ok((await pharmacy.locator('#mc-medicine-action').innerText()).includes(patient.personalCode));
    const alreadyRestricted = (await workspace(doctor)).records.find(record => record.patient.id === patientId).medications.some(item => item.drugId === 'meropenem');
    if (!alreadyRestricted) await post(doctor, 'medications', { patientId, drugId: 'meropenem', dose: '1 g', route: 'IV', frequency: 'Every 8 hours', indication: 'Resistant infection', doseCount: 6, approvalReason: 'Severe resistant infection', supportOverride: 'Allergy and duplicate therapy reviewed' });
    const restricted = (await workspace(doctor)).records.find(record => record.patient.id === patientId).medications.filter(item => item.drugId === 'meropenem').at(-1);
    await pharmacy.reload(); await pharmacy.locator('.user-menu').waitFor(); await pharmacy.locator('[data-mc-tab="pharmacy"]').click();
    for (const action of ['approve', 'reject']) {
      await pharmacy.locator(`[data-mc-${action}="${restricted.id}"]`).click();
      const text = await pharmacy.locator(`#mc-${action}-form`).innerText();
      assert.ok(text.includes(patient.personalCode)); assert.ok(text.includes('Meropenem') || text.includes('Meropeneem'));
      await pharmacy.keyboard.press('Escape');
    }

    await work(nurse, 'patients'); await clickChartControl(nurse.locator('[data-patient-scope="all"]'));
    await nurse.locator(`[data-patient="${patientId}"]`).first().click();
    await nurse.locator('.care-nav [data-care="nursing-care"]').click();
    await nurse.locator('[data-nu-problem]').click();
    await nurse.locator('#nu-diagnosis').selectOption('ND-MOB');
    const outcome = nurse.locator('[name="nu-outcome"]').first(), outcomeId = await outcome.getAttribute('value');
    await outcome.uncheck();
    await nurse.locator('[name="nu-int"][value="pain-check"]').check();
    assert.equal(await nurse.locator(`[name="nu-outcome"][value="${outcomeId}"]`).isChecked(), false, 'Changing an intervention must preserve a deselected outcome');

    // The surgeon has theatre access. Ward nurses document preparation without a theatre work area.
    const surgeon = await person('demo-mart');
    const operation = (await workspace(surgeon)).orIcu.operations.find(item => item.id === 'OP-MAYA-CHOLE');
    await post(surgeon, `operations/${operation.id}/plan`, { theatreId: 'OR1', start: '2026-12-04T07:00:00Z', surgeonId: 'demo-mart', anaesthetistId: 'demo-liis', nurseId: 'demo-piret', equipmentIds: [], expectedVersion: operation.version });
    await surgeon.reload(); await surgeon.locator('.user-menu').waitFor(); await work(surgeon, 'theatre');
    const bar = surgeon.locator('g[data-or-case]').first();
    assert.ok(await bar.count(), 'Seeded theatre cases are available');
    assert.equal(await surgeon.locator('svg.or-gantt').getAttribute('role'), 'group');
    const caseId = await bar.getAttribute('data-or-case');
    const opened = surgeon.locator(`.or-case[data-or-id="${caseId}"]`);
    await bar.click();
    await opened.waitFor();
    for (const key of ['Space', 'Enter']) {
      const focused = await surgeon.evaluate(() => ({
        element: document.activeElement?.outerHTML.slice(0, 190),
        popovers: [...document.querySelectorAll(':popover-open')].map(element => element.className),
        tooltip: document.querySelector('#button-tooltip')?.textContent,
      }));
      await surgeon.keyboard.press('Escape');
      // Wait until the modal releases keyboard focus before exercising the next key.
      try {
        await opened.waitFor({ state: 'hidden', timeout: 5000 });
      } catch (error) {
        const alerts = await surgeon.locator('dialog[open] [role="alert"]:visible').allTextContents();
        throw new Error(`Theatre case did not close before ${key}. Focus ${JSON.stringify(focused)}. Alerts ${JSON.stringify(alerts)}.`, { cause: error });
      }
      await bar.press(key);
      await opened.waitFor();
    }
    const duration = surgeon.locator('#oc-minutes');
    const originalDuration = await duration.inputValue();
    const draftDuration = originalDuration === '95' ? '96' : '95';
    await duration.fill(draftDuration);
    await surgeon.locator('dialog[open] .close-button').focus();
    await surgeon.keyboard.press('Escape');
    await surgeon.locator('dialog[open] .dialog-error[data-validation]:visible').waitFor();
    assert.equal(await duration.inputValue(), draftDuration, 'Escape keeps an unsaved operation plan on the first attempt');
    await surgeon.keyboard.press('Escape');
    await opened.waitFor({ state: 'hidden' });
    await bar.press('Enter');
    assert.equal(await duration.inputValue(), originalDuration, 'A second Escape discards the plan draft');
    await Promise.all(contexts.map(context => context.close()));
    console.log(`Clinical adversarial checks passed: ${language}, ${width}px`);
  }
  assert.deepEqual(errors, [], 'No browser script errors');
} finally {
  await browser?.close();
  if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  assert.equal(path.dirname(directory), path.resolve(tmpdir()));
  await removeTestSite(directory);
}
