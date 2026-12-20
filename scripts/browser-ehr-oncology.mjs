// Oncology patient search, deliberate pathway updates and the shared prescription workflow.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';
import { demoNow, tallinnDate, tallinnTimeToISO } from '../ehr/model.js';
import { clickChartControl } from './browser-ehr-controls.mjs';

const directory = await createTestSite(path.join(tmpdir(), 'ehr-oncology-browser-'));
assert.equal(path.dirname(directory), path.resolve(tmpdir()));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '', browser, releaseSave = () => {};
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 30000);
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', code => { clearTimeout(timer); reject(new Error('Server exited: ' + code + output)); });
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [], patientId = 'DEMO-2051';
  for (const language of ['en', 'et']) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: language === 'et' ? { width: 390, height: 844 } : { width: 1440, height: 1000 } });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => errors.push(error.message));
    const workspace = async () => (await page.request.get(url + '/api/ehr/workspace')).json();
    const currentPathway = async () => (await workspace()).infectionOncology.rows.find(row => row.type === 'pathway' && row.patientId === patientId);
    const close = async () => {
      // A changed entry warns once; closing again discards it.
      for (let i = 0; i < 2; i++) if (await page.locator('dialog[open]').count()) await page.locator('dialog[open] .dialog-footer [data-action="close-dialog"]').click();
    };
    const workarea = async id => {
      const target = page.locator(`.workarea-nav [data-care="${id}"]`);
      if (!await target.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
      await target.click();
    };
    assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
    // Populate the actual oncology picker with a large read-only UI fixture; writes still use real patients.
    const blank = {};
    await page.route('**/api/ehr/workspace', async route => {
      const response = await route.fetch(), data = await response.json(), source = data.records[0];
      // Only the patient matters here; a thousand full charts would exceed what the browser can load.
      for (const [key, value] of Object.entries(source)) if (Array.isArray(value)) blank[key] = [];
      data.records.push(...Array.from({ length: 1000 }, (_, index) => ({
        ...source, ...blank,
        patient: { ...source.patient, id: `SCALE-${index}`, name: `Scale patient ${String(index).padStart(4, '0')}`, personalCode: `SCALE-CODE-${index}` },
      })));
      await route.fulfill({ response, json: data });
    }, { times: 1 });
    await page.goto(url + '/', { timeout: 45000 });
    await page.locator('.user-menu').waitFor();
    process.stdout.write(language + ': signed in\n');
    await workarea('oncology');
    await page.locator('[data-io-onc-tab="catalogues"]').click();
    const protocols = page.locator('[data-io-list="protocols"]');
    await protocols.locator('summary').click();
    const originalSize = page.viewportSize();
    for (const width of [1440, 1024, 768, 390]) {
      await page.setViewportSize({ width, height: 950 });
      const fits = await protocols.evaluate(details => {
        const panel = details.closest('.panel').getBoundingClientRect();
        const table = details.querySelector('table').getBoundingClientRect();
        const cells = [...details.querySelectorAll('tbody td')];
        return table.left >= panel.left && table.right <= panel.right && table.right <= innerWidth &&
          cells.length > 0 && cells.every(cell => cell.clientWidth > 0 && cell.scrollWidth <= cell.clientWidth);
      });
      assert.ok(fits, `All treatment protocol columns fit inside the catalogue at ${width}px (${language})`);
    }
    await page.setViewportSize(originalSize);
    await page.locator('[data-io-onc-tab="patient"]').click();
    // Without an open chart the Patient tab lists every patient with oncology records; a name opens that patient.
    const overviewRow = page.locator('tr', { has: page.locator('[data-io-onc-open="DEMO-2051"]') });
    assert.ok((await overviewRow.textContent()).includes('C34.1'), 'The oncology overview shows the seeded staging');
    await overviewRow.locator('[data-io-onc-open]').click();
    assert.equal(await page.locator('#io-onc-patient').inputValue(), 'DEMO-2051', 'Choosing from the overview opens that patient');
    assert.equal(await page.locator('[data-io-onc-open]').count(), 0);
    assert.equal(await page.locator('#io-onc-patient option:not([value=""])').count(), 20, 'The oncology picker caps its patient options');
    await page.locator('#io-onc-patient-search').click();
    assert.equal(await page.locator('#io-onc-patient-matches').isVisible(), true);
    await page.locator('#io-onc-patient-search').fill('SCALE-999');
    assert.equal(await page.locator('#io-onc-patient').inputValue(), '', 'Searching requires an explicit patient choice');
    await page.locator('#io-onc-patient-search').press('Enter');
    assert.equal(await page.locator('#io-onc-patient').inputValue(), 'SCALE-999', 'A patient beyond the initial options is searchable');
    assert.ok((await page.locator('#io-onc-patient-search').inputValue()).includes('SCALE-999'), 'The committed patient identity remains visible in the search control');
    assert.equal(await page.locator('#io-onc-patient option:not([value=""])').count(), 20, 'The committed selection stays within the cap');
    await page.locator('#io-onc-patient-search').fill('DEMO-2048');
    await page.locator('#io-onc-patient-search').press('Escape');
    assert.equal(await page.locator('#io-onc-patient').inputValue(), 'SCALE-999', 'Escape restores the committed patient');
    await page.locator('#io-onc-patient-search').fill(patientId);
    await page.locator('#io-onc-patient-search').press('Enter');
    assert.equal(await page.locator('#io-onc-patient').inputValue(), patientId);
    process.stdout.write(language + ': patient search PASS\n');

    const before = await currentPathway(), step = before.steps.find(item => item.id === 'staging');
    const edit = () => page.locator(`[data-io-step="${before.id}|staging"]`);
    const saves = [];
    page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith(`/oncology/pathways/${before.id}/step`)) saves.push(request.postDataJSON()); });
    for (let attempt = 0; attempt < 2; attempt++) {
      await edit().click();
      assert.equal(await page.locator('#io-step-status').inputValue(), step.status);
      assert.equal(await page.locator('button[form="io-step-form"]').isDisabled(), true, 'Saving the current status is disabled');
      await page.locator('#io-step-status').selectOption('Not needed');
      await close();
    }
    assert.equal(saves.length, 0, 'Opening, selecting and cancelling never update the pathway');
    assert.equal((await currentPathway()).version, before.version);
    await page.locator(`[data-io-step="${before.id}|board"]`).click();
    const decisionMissing = !(await workspace()).infectionOncology.rows.some(row => row.type === 'board' && row.patientId === patientId && row.decision?.signedAt);
    assert.equal(await page.locator('#io-step-status option[value="Done"]').evaluate(option => option.disabled), decisionMissing, 'Decision-dependent steps wait for the signed decision');
    await close();
    await edit().click();
    await page.locator('#io-step-status').selectOption('Not needed');
    let release;
    const ready = new Promise(resolve => { release = resolve; });
    releaseSave = release;
    const routePattern = `**/api/ehr/oncology/pathways/${before.id}/step`;
    await page.route(routePattern, async route => { await ready; await route.continue(); });
    const request = page.waitForRequest(request => request.url().endsWith(`/oncology/pathways/${before.id}/step`) && request.method() === 'POST');
    await page.locator('#io-step-form').evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
    await request;
    assert.equal(await page.locator('button[form="io-step-form"]').isDisabled(), true, 'Controls lock while saving');
    release();
    await page.locator('#io-step-form').waitFor({ state: 'hidden' });
    await page.unroute(routePattern);
    assert.equal(saves.length, 1, 'Repeated submission saves only once');
    assert.equal((await currentPathway()).version, before.version + 1);
    await edit().click();
    await page.locator('#io-step-status').selectOption('Pending');
    await page.locator('button[form="io-step-form"]').click();
    await page.locator('#io-step-form').waitFor({ state: 'hidden' });
    assert.equal((await currentPathway()).steps.find(item => item.id === 'staging').status, 'Pending', 'A deliberate update can reopen a step');
    assert.equal(saves.length, 2);
    const pending = await currentPathway();
    await edit().click();
    await page.locator('#io-step-status').selectOption('Done');
    const concurrent = await page.request.post(url + `/api/ehr/oncology/pathways/${before.id}/step`, { headers: { 'X-Demo-Role': 'clinician' }, data: { stepId: 'staging', status: 'Not needed', expectedVersion: pending.version } });
    assert.equal(concurrent.status(), 200, await concurrent.text());
    await page.locator('button[form="io-step-form"]').click();
    const review = page.locator('[data-pathway-conflict]');
    await review.waitFor();
    assert.equal(await page.locator('#io-step-status').inputValue(), 'Done', 'A stale save keeps the unsaved choice');
    await page.locator('button[form="io-step-form"]').click();
    assert.equal((await currentPathway()).version, pending.version + 1, 'A stale save is not sent again before the review');
    await review.locator('input[value="saved"]').check();
    await review.locator('[data-apply-review]').click();
    await review.waitFor({ state: 'detached' });
    assert.equal(await page.locator('#io-step-status').inputValue(), 'Not needed');
    assert.equal(await page.locator('button[form="io-step-form"]').isDisabled(), true, 'The saved status has nothing left to save');
    await page.locator('#io-step-status').selectOption('Pending');
    await page.locator('button[form="io-step-form"]').click();
    await page.locator('#io-step-form').waitFor({ state: 'hidden' });
    assert.equal((await currentPathway()).version, pending.version + 2, 'The refreshed form permits a deliberate update');
    process.stdout.write(language + ': pathway updates PASS\n');

    const baseline = await workspace(), ownRecord = data => data.records.find(record => record.patient.id === patientId);
    const inpatient = ownRecord(baseline).encounters.find(encounter => encounter.type === 'Inpatient' && encounter.status === 'Active');
    const existingOutpatient = ownRecord(baseline).encounters.find(encounter => encounter.type === 'Outpatient' && encounter.status === 'Active');
    const currentOndansetron = data => ownRecord(data).medications.filter(item => item.drugId === 'ondansetron' && ['Active', 'Scheduled'].includes(item.status));
    await page.locator(`[data-io-course="${patientId}"]`).click();
    assert.equal(await page.locator('#io-support-drug').count(), 0, 'Planning uses no parallel medication composer');
    assert.notEqual(await page.locator('#io-course-encounter').inputValue(), inpatient.id, 'The inpatient admission is not silently selected for oncology planning');
    await page.locator('#io-course-encounter').selectOption(existingOutpatient?.id || 'new-oncology');
    await page.locator('#io-protocol').selectOption('FOLFOX');
    await page.locator('#io-cycles').fill('1');
    await page.locator('#io-height').fill('180');
    await page.locator('#io-weight').fill('80');
    await page.locator('button[form="io-course-form"]').click();
    await page.locator('#io-course-form').waitFor({ state: 'hidden' });
    const planned = await workspace(), course = planned.infectionOncology.rows.findLast(row => row.type === 'course' && row.patientId === patientId);
    assert.ok(course);
    const oncologyVisit = ownRecord(planned).encounters.find(encounter => encounter.id === course.encounterId);
    assert.ok(oncologyVisit);
    assert.equal(oncologyVisit.type, 'Outpatient');
    assert.equal(oncologyVisit.status, 'Active');
    assert.match(oncologyVisit.location, /Oncology/, 'The linked visit belongs to oncology');
    assert.equal(tallinnDate(oncologyVisit.start), tallinnDate(demoNow), 'The oncology visit starts today, independently of the future cycle');
    if (existingOutpatient) assert.equal(oncologyVisit.id, existingOutpatient.id, 'An existing outpatient visit can be selected explicitly');
    else assert.equal(ownRecord(baseline).encounters.some(encounter => encounter.id === oncologyVisit.id), false, 'Planning explicitly creates the oncology visit');
    assert.deepEqual(ownRecord(planned).encounters.find(encounter => encounter.id === inpatient.id), inpatient, 'The inpatient admission stays unchanged');
    assert.deepEqual(ownRecord(planned).patient.location, ownRecord(baseline).patient.location, 'The inpatient ward and bed stay unchanged');
    assert.deepEqual(ownRecord(planned).medications, ownRecord(baseline).medications, 'Planning does not silently prescribe supportive medicines');
    await page.locator(`[data-io-prescribe="${course.id}"]`).click();
    await page.locator('#rx-form').waitFor();
    assert.equal(await page.locator('#rx-encounter').inputValue(), oncologyVisit.id, 'The prescription starts in the course encounter');
    await page.locator('#rx-search').fill('ondansetron');
    await page.locator('[data-rx-pick="ondansetron"]').click();
    await page.locator('#rx-dose').fill('8 mg');
    await page.locator('#rx-frequency').selectOption('Every 8 hours as needed');
    if (language === 'en') {
      assert.equal(await page.locator('button[form="rx-form"]').isDisabled(), false);
      await page.locator('button[form="rx-form"]').click();
      await page.locator('#rx-form').waitFor({ state: 'hidden' });
      const prescribed = await workspace(), medications = currentOndansetron(prescribed);
      assert.equal(medications.length, 1);
      assert.equal(medications[0].dose, '8 mg');
      assert.equal(medications[0].indication, course.label);
      assert.equal(medications[0].start, tallinnTimeToISO(course.cycles[0].date + 'T09:00'));
      assert.equal(medications[0].status, 'Scheduled', 'The supportive medicine starts with the planned cycle');
      assert.equal(medications[0].encounterId, oncologyVisit.id);
      assert.equal(prescribed.records.find(record => record.patient.id === 'DEMO-2048').medications.length, baseline.records.find(record => record.patient.id === 'DEMO-2048').medications.length, 'Prescribing uses the oncology patient, not the previously selected chart');
      assert.equal(await page.locator(`[data-med="${medications[0].id}"]`).count() > 0, true, 'The shared medication chart contains the prescription');
      await page.locator(`[data-med="${medications[0].id}"]`).first().click();
      await page.locator('[data-change-med]').click();
      assert.equal(await page.locator('#rx-encounter').inputValue(), oncologyVisit.id, 'Changing a prescription retains its encounter');
      await page.locator('#rx-dose').fill('4 mg');
      await page.locator('button[form="rx-form"]').click();
      await page.locator('#rx-form').waitFor({ state: 'hidden' });
      const replacement = currentOndansetron(await workspace())[0];
      assert.equal(replacement.replaces, medications[0].id);
      assert.equal(replacement.encounterId, oncologyVisit.id, 'The saved replacement remains in the oncology visit');
    } else {
      assert.equal(await page.locator('button[form="rx-form"]').isDisabled(), true, 'The shared duplicate guard blocks a second ondansetron prescription');
      assert.equal(await page.locator('#rx-error').isVisible(), true);
      await close();
      assert.equal(currentOndansetron(await workspace()).length, 1);
    }
    await workarea('oncology');
    await page.locator(`[data-io-course="${patientId}"]`).click();
    await page.locator('#io-course-encounter').selectOption('');
    await page.locator('#io-protocol').selectOption('FOLFOX');
    await page.locator('#io-cycles').fill('1');
    await page.locator('#io-height').fill('180');
    await page.locator('#io-weight').fill('80');
    await page.locator('button[form="io-course-form"]').click();
    await page.locator('#io-course-form').waitFor({ state: 'hidden' });
    const unlinked = (await workspace()).infectionOncology.rows.findLast(row => row.type === 'course' && row.patientId === patientId);
    assert.equal(unlinked.encounterId, null);
    await page.locator(`[data-io-prescribe="${unlinked.id}"]`).click();
    assert.equal(await page.locator('#rx-encounter').inputValue(), '', 'An unlinked course does not silently fall back to the inpatient admission');
    assert.equal(await page.locator('#rx-encounter').evaluate(select => select.required), true);
    await page.locator('#rx-search').fill('metoclopramide');
    await page.locator('[data-rx-pick="metoclopramide"]').click();
    const beforeUnlinkedSave = ownRecord(await workspace()).medications.length;
    if (await page.locator('button[form="rx-form"]').isEnabled()) await page.locator('button[form="rx-form"]').click();
    assert.equal(await page.locator('#rx-form').isVisible(), true);
    assert.equal(await page.locator('#rx-encounter').evaluate(select => select.validity.valueMissing), true, 'Prescribing requires an explicit encounter choice');
    assert.equal(ownRecord(await workspace()).medications.length, beforeUnlinkedSave);
    await close();
    await workarea('oncology');
    await page.locator(`[data-io-medications="${patientId}"]`).first().click();
    assert.equal(await page.locator('[data-action="new-prescription"]').count(), 1, 'View medications opens the main medication chart');

    const fixtures = {};
    for (const [scope, encounterId] of [['inpatient', inpatient.id], ['oncology', oncologyVisit.id]]) {
      const marker = `Visit scope ${scope} ${language}`;
      for (const [route, body] of [
        ['notes', { patientId, encounterId, kind: 'clinical', body: marker, status: 'Signed' }],
        ['medications', { patientId, encounterId, nonFormulary: true, name: marker, dose: '1 tablet', route: 'Oral', frequency: 'Once daily', times: ['12:00'] }],
      ]) {
        const response = await page.request.post(url + '/api/ehr/' + route, { headers: { 'X-Demo-Role': 'clinician' }, data: body });
        assert.equal(response.status(), 200, await response.text());
      }
      const seeded = ownRecord(await workspace());
      fixtures[scope] = { note: seeded.notes.find(note => note.body === marker), medication: seeded.medications.find(medication => medication.name === marker), marker };
      assert.ok(fixtures[scope].note && fixtures[scope].medication);
    }
    await page.reload();
    await page.locator('.user-menu').waitFor();
    const chart = async id => {
      await workarea('patients');
      await clickChartControl(page.locator('[data-patient-scope="all"]'));
      await page.locator(`[data-patient="${id}"]`).first().click();
      await page.locator('.care-nav [data-care="chart"]').click();
    };
    const care = async id => {
      await clickChartControl(page.locator(`.care-nav [data-care="${id}"]`));
      assert.equal(await page.locator('#chart-encounter').count(), 0, `${id} uses the encounter selected on the main chart`);
    };
    const chooseVisit = async id => {
      await care('chart');
      assert.equal(await page.locator('#chart-encounter').count(), 0, 'The chart uses the encounter panel instead of a duplicate dropdown');
      await clickChartControl(page.locator(`[data-encounter="${id}"]`).first());
      assert.equal(await page.locator(`[data-encounter="${id}"][aria-pressed="true"]`).count(), 1, 'The encounter panel retains the selected visit');
    };
    const checkNotes = async (shown, hidden) => {
      await care('documentation');
      assert.equal(await page.locator('#chart-encounter').count(), 0, 'Documentation does not repeat the main chart encounter selection');
      assert.equal(await page.locator(`#document-list [data-note="${shown.note.id}"]`).count(), 1, 'Documentation follows the chart visit');
      assert.equal(await page.locator(`#document-list [data-note="${hidden.note.id}"]`).count(), 0, 'Notes from the other visit stay outside the selected visit');
    };
    const checkMedications = async (shown, hidden) => {
      await care('medications');
      for (const mode of ['list', 'day', 'week']) {
        await page.locator(`[data-med-view="${mode}"]`).click();
        assert.equal(await page.locator('#chart-encounter').count(), 0, `Medication ${mode} does not add another encounter selector`);
        assert.equal(await page.locator(`[data-med="${shown.medication.id}"]`).count(), 1, `Medication ${mode} follows the selected visit`);
        assert.equal(await page.locator(`[data-med="${hidden.medication.id}"]`).count(), 0, `Medication ${mode} excludes the other visit`);
      }
    };
    await chart(patientId);
    await chooseVisit(oncologyVisit.id);
    for (const tab of ['lab', 'imaging', 'flowsheet', 'nursing-care']) await care(tab);
    await care('chart');
    assert.equal(await page.locator(`[data-encounter="${oncologyVisit.id}"][aria-pressed="true"]`).count(), 1, 'Patient tabs preserve the encounter selected in the main panel');
    await checkNotes(fixtures.oncology, fixtures.inpatient);
    await page.locator('[data-action="new-document"]').click();
    assert.equal(await page.locator('#note-encounter').inputValue(), oncologyVisit.id, 'A new note defaults to the selected oncology visit');
    await page.locator('#note-kind').selectOption('clinical');
    const authoredText = `Created in selected oncology visit ${language}`;
    await page.locator('.rich-text-editor:has(#note-body) .rich-text-surface').fill(authoredText);
    await page.locator('button[form="note-form"][value="Signed"]').click();
    await page.locator('#note-form').waitFor({ state: 'hidden' });
    const authored = ownRecord(await workspace()).notes.find(note => note.body === authoredText);
    assert.equal(authored?.encounterId, oncologyVisit.id, 'Saving keeps the note in the selected visit');
    await checkMedications(fixtures.oncology, fixtures.inpatient);
    await page.locator('[data-action="new-prescription"]').click();
    assert.equal(await page.locator('#rx-encounter').inputValue(), oncologyVisit.id, 'A new prescription defaults to the chart visit');
    await page.locator('#rx-search').fill('metoclopramide');
    await page.locator('[data-rx-pick="metoclopramide"]').click();
    assert.equal(await page.locator('#rx-frequency').inputValue(), 'Every 8 hours as needed', 'The antiemetic keeps its PRN product default');
    const prnIndication = `Oncology PRN antiemetic ${language}`;
    await page.locator('#rx-indication').fill(prnIndication);
    if (await page.locator('#rx-support-override').isVisible()) await page.locator('#rx-support-override').fill('Oncology PRN use reviewed');
    await page.locator('button[form="rx-form"]').click();
    await page.locator('#rx-form').waitFor({ state: 'hidden' });
    const matching = ownRecord(await workspace()).medications.filter(medication => medication.indication === prnIndication);
    assert.equal(matching.length, 1, 'Only one prescription was saved');
    const [prn] = matching;
    assert.equal(prn?.encounterId, oncologyVisit.id, 'A direct PRN prescription belongs to the selected oncology visit');
    assert.equal(prn.status, 'Active');
    for (const mode of ['list', 'day']) {
      await page.locator(`[data-med-view="${mode}"]`).click();
      const rows = mode === 'list' ? '.med-row' : '.mar th button';
      assert.equal(await page.locator(`${rows}[data-med="${prn.id}"]`).count(), 1, `Oncology medication ${mode} contains the PRN antiemetic`);
    }
    const inpatientResult = ownRecord(baseline).observations.findLast(observation => observation.encounterId === inpatient.id && observation.testId === 'creatinine');
    assert.ok(inpatientResult);
    await care('lab');
    await page.locator('#lab-group').selectOption('all');
    assert.equal(await page.locator(`[data-source="${inpatientResult.id}"]`).count(), 0, 'Oncology lab results exclude inpatient observations');
    await care('flowsheet');
    await page.locator('[data-vitals="now"][data-vitals-unscheduled]').click();
    assert.equal(await page.locator('#vitals-form').getAttribute('data-encounter'), oncologyVisit.id);
    await page.locator('#vital-temperature').fill(language === 'et' ? '36,8' : '36.8');
    const vitalRequest = page.waitForRequest(request => request.url().endsWith('/api/ehr/vitals') && request.method() === 'POST');
    await page.locator('button[form="vitals-form"]').click();
    assert.equal((await vitalRequest).postDataJSON().encounterId, oncologyVisit.id, 'Recording observations sends the selected oncology visit');
    await page.locator('#vitals-form').waitFor({ state: 'hidden' });
    const reading = ownRecord(await workspace()).vitals.findLast(set => set.encounterId === oncologyVisit.id && set.values.temperature === 36.8);
    assert.ok(reading);
    assert.equal(await page.locator(`[data-vitals-id="${reading.id}"]`).count(), 1, 'The saved temperature appears in the oncology flowsheet');
    await chooseVisit(inpatient.id);
    await checkNotes(fixtures.inpatient, fixtures.oncology);
    await checkMedications(fixtures.inpatient, fixtures.oncology);
    for (const mode of ['list', 'day']) {
      await page.locator(`[data-med-view="${mode}"]`).click();
      assert.equal(await page.locator(`[data-med="${prn.id}"]`).count(), 0, `The inpatient medication ${mode} excludes the oncology PRN antiemetic`);
    }
    await care('lab');
    assert.ok(await page.locator(`[data-source="${inpatientResult.id}"]`).count() > 0, 'Switching to inpatient restores its laboratory observations');
    await care('flowsheet');
    assert.equal(await page.locator(`[data-vitals-id="${reading.id}"]`).count(), 0, 'The inpatient flowsheet excludes oncology observations');
    const nurseContext = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: page.viewportSize() });
    await nurseContext.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    assert.equal((await nurseContext.request.post(url + '/api/ehr/session', { data: { userId: 'demo-jaana', password: demoPassword } })).status(), 200);
    const nurse = await nurseContext.newPage();
    nurse.setDefaultTimeout(30000);
    nurse.on('pageerror', error => errors.push(error.message));
    await nurse.goto(url + '/', { timeout: 45000 });
    await nurse.locator('.user-menu').waitFor();
    const tasks = nurse.locator('.workarea-nav [data-care="tasks"]');
    if (!await tasks.isVisible()) await nurse.locator('[data-action="open-sidebar"]').click();
    await tasks.click();
    if (await nurse.locator('[data-task-scope="all"]').count()) await clickChartControl(nurse.locator('[data-task-scope="all"]'));
    const wardPatient = nurse.locator(`.task-patient:has([data-patient="${patientId}"])`);
    await wardPatient.waitFor();
    assert.ok(await wardPatient.locator(`[data-dose-med="${fixtures.inpatient.medication.id}"]`).count() > 0, 'The nursing ward board contains the inpatient medication');
    assert.equal(await wardPatient.locator(`[data-prn-med="${prn.id}"]`).count(), 0, 'The ward task board excludes the oncology PRN antiemetic');
    assert.doesNotMatch(await wardPatient.locator('.task-section:has([data-vitals="now"]) p.small.muted').innerText(), /36[,.]8/, 'The oncology temperature does not replace the inpatient ward reading');
    await nurseContext.close();
    await chooseVisit('all');
    await care('lab');
    assert.ok(await page.locator(`[data-source="${inpatientResult.id}"]`).count() > 0, 'All encounters includes the inpatient laboratory observations');
    await care('documentation');
    for (const fixture of Object.values(fixtures)) assert.equal(await page.locator(`#document-list [data-note="${fixture.note.id}"]`).count(), 1, 'All encounters includes both visits in Documentation');
    await care('medications');
    for (const mode of ['list', 'day', 'week']) {
      await page.locator(`[data-med-view="${mode}"]`).click();
      for (const fixture of Object.values(fixtures)) assert.equal(await page.locator(`[data-med="${fixture.medication.id}"]`).count(), 1, `All encounters includes both visits in medication ${mode}`);
    }
    await chooseVisit(oncologyVisit.id);
    await chart('DEMO-2048');
    await care('documentation');
    assert.equal(await page.locator(`#document-encounter option[value="${oncologyVisit.id}"]`).count(), 0, 'Changing patient drops the previous patient visit');
    assert.ok(await page.locator('#document-list [data-note]').count() > 0, 'The next patient does not inherit an empty filter for the prior visit');
    await page.locator('[data-action="new-document"]').click();
    const nextNoteEncounter = await page.locator('#note-encounter').inputValue();
    assert.ok((await workspace()).records.find(record => record.patient.id === 'DEMO-2048').encounters.some(encounter => encounter.id === nextNoteEncounter));
    await close();
    if (language === 'en') {
      const stopped = await page.request.post(url + `/api/ehr/medications/${prn.id}/stop`, { headers: { 'X-Demo-Role': 'clinician' }, data: { reason: 'Finish the English browser fixture before the Estonian prescription test' } });
      assert.equal(stopped.status(), 200, await stopped.text());
    }
    await care('medications');
    await page.locator('[data-action="new-prescription"]').click();
    assert.notEqual(await page.locator('#rx-encounter').inputValue(), oncologyVisit.id, 'A prescription for another patient cannot inherit the prior visit');
    await close();
    process.stdout.write(language + ': selected chart visit, Documentation and medication views PASS\n');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'The page fits its viewport');
    await context.close();
    process.stdout.write(language + ': oncology search, pathway updates and shared medication workflow PASS\n');
  }
  assert.deepEqual(errors, [], 'No browser script errors');
} catch (error) {
  console.error(error);
  throw error;
} finally {
  releaseSave();
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    const force = setTimeout(() => server.kill('SIGKILL'), 5000);
    await exited;
    clearTimeout(force);
  }
  await removeTestSite(directory);
}
