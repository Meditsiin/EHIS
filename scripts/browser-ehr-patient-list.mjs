import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import assert from 'node:assert/strict';
import { demoPassword } from '../server/ehr-security.mjs';
import { defaultSelection, documentSections, epicrisisCandidates } from '../ehr/discharge.js';
import { clickChartControl } from './browser-ehr-controls.mjs';

await withEhrBrowser(async ({ browser, url, directory }) => {
  const errors = [];
  async function person(userId) {
    const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(() => { if (!localStorage.getItem('ehis.language')) localStorage.setItem('ehis.language', 'en'); });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } })).status(), 200);
    return page;
  }
  const doctor = await person('demo-andres');
  async function save(route, data, method = 'POST') {
    const response = await doctor.request.fetch(url + '/api/ehr' + route, { method, headers: { 'X-Demo-Role': 'clinician' }, data });
    assert.equal(response.status(), 200, await response.text());
    return response.json();
  }
  const discharged = await save('/patients/DEMO-2051/encounters/current/discharge', { destination: 'Home', confirmWarnings: true });
  const parts = defaultSelection(epicrisisCandidates(discharged.records.find(item => item.patient.id === 'DEMO-2051'), 'current'));
  let workspace = await save('/discharge-documents', { ...parts, patientId: 'DEMO-2051', encounterId: 'current', kind: 'epicrisis', sections: { course: 'Draft hospital course.' }, sign: false });
  const summary = workspace.records.find(record => record.patient.id === 'DEMO-2051').dischargeDocuments.find(doc => !doc.external && doc.encounterId === 'current');
  const draftHistory = url + '/api/ehr/patients/DEMO-2051/stays?status=unfinished';
  assert.equal((await (await doctor.request.get(draftHistory)).json()).stays[0].summaryStatus, 'Draft');
  const nurse = await person('demo-jaana');
  assert.equal((await (await nurse.request.get(draftHistory)).json()).stays[0].summaryStatus, 'Not started', 'A draft is private to summary writers');
  await nurse.context().close();
  await save('/patients/DEMO-2051/care-team', { teamIds: [], staffIds: [] }, 'PUT');
  workspace = await save('/patients/DEMO-2051/encounters', { type: 'Inpatient', ward: 'Ward 4A', bed: null, reason: 'Readmission', responsibleUserId: 'demo-siim' });
  const newStay = workspace.records.find(record => record.patient.id === 'DEMO-2051').encounters.find(encounter => encounter.status === 'Active');
  await save('/patients/DEMO-2048/encounters/current/discharge', { destination: 'Home', confirmWarnings: true });
  await save('/patients/DEMO-2048/care-team', { teamIds: ['TEAM-MED-A', 'TEAM-4B-NURSING'], staffIds: ['demo-piret', 'demo-eleri'] }, 'PUT');
  await save('/profile/preferences', { patientColumns: ['location', 'doctor', 'nurse', 'teams', 'diagnosis', 'news', 'tasks', 'tests'] }, 'PUT');

  async function patients(page) {
    await page.locator('.workarea-nav [data-care="patients"]').first().click();
    await page.locator('#patient-status').waitFor();
    await clickChartControl(page.locator('[data-patient-scope="mine"]'));
  }
  const leo = page => page.locator('[data-patient="DEMO-2051"][data-patient-encounter="current"]');
  await doctor.goto(url + '/');
  await doctor.locator('.user-menu').waitFor();
  await patients(doctor);
  const status = doctor.locator('#patient-status');
  const dischargedPatient = doctor.locator('#patient-results [data-patient="DEMO-2048"]');
  assert.equal(await status.locator('option:checked').textContent(), 'Current care');
  assert.equal(await dischargedPatient.count(), 0, 'Discharged patients still assigned to the team are hidden by default');
  await status.selectOption('all');
  assert.equal(await dischargedPatient.count(), 1, 'All statuses includes discharged patients still on the team');
  const patientRow = dischargedPatient.locator('xpath=ancestor::tr');
  assert.match(await patientRow.locator('[data-column="location"]').textContent(), /Last discharge .*2026/);
  async function checkColumns() {
    const sizes = await patientRow.evaluate(row => Object.fromEntries([...row.cells].map(cell => [cell.dataset.column || (cell.cellIndex ? 'edit' : 'name'), cell.clientWidth])));
    for (const column of ['name', 'doctor', 'nurse']) assert(sizes[column] > Math.max(sizes.tasks, sizes.tests), JSON.stringify(sizes));
    for (const role of ['doctor', 'nurse']) {
      const names = patientRow.locator(`[data-column="${role}"] .patient-staff-name`);
      // Ward 4B nursing has a day and a night nurse besides the named nurse.
      assert.equal(await names.count(), role === 'doctor' ? 2 : 3);
      assert(await names.evaluateAll(items => items.every(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getClientRects().length === 1;
      }) &&
        items[1].getBoundingClientRect().top > items[0].getBoundingClientRect().bottom));
    }
    assert.ok(await doctor.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.ok(await doctor.locator('.patient-list-scroll').evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  }
  await checkColumns();
  assert.equal(await doctor.locator('[data-patient="DEMO-2051"]').count(), 0, 'My patients keeps current assignments');
  const search = page => page.locator('#open-patient-search');
  const result = (page, id) => page.locator(`[data-open-patient="${id}"]`);
  await doctor.getByRole('button', { name: 'Open patient', exact: true }).click();
  assert.ok(await search(doctor).evaluate(input => input === document.activeElement));
  await search(doctor).fill('99000002051');
  await result(doctor, 'DEMO-2051').waitFor();
  await doctor.screenshot({ path: 'artifacts/ehr-open-patient.png' });
  await search(doctor).press('Enter');
  await doctor.locator('[data-patient-context="DEMO-2051"]').waitFor();
  await patients(doctor);
  assert.equal(await status.inputValue(), 'all', 'Opening a chart preserves the chosen filter');
  await doctor.locator('#patient-status').selectOption('discharged');
  await leo(doctor).waitFor();
  assert.equal(await doctor.locator(`[data-patient-encounter="${newStay.id}"]`).count(), 0, 'Readmission is not a discharged stay');
  const earlier = doctor.locator('[data-earlier-stays="DEMO-2048"]');
  assert.equal(await dischargedPatient.count(), 1, 'One row per patient until expanded');
  await earlier.click();
  assert.equal(await doctor.locator('[data-patient-encounter="previous"]').count(), 1, 'Imported completed stays remain searchable');
  await earlier.click();
  assert.equal(await dischargedPatient.count(), 1);
  await leo(doctor).click();
  assert.equal(await doctor.locator('[data-encounter="current"]').getAttribute('aria-pressed'), 'true', 'The link opens the old stay, not the readmission');
  await clickChartControl(doctor.locator(`[data-epi-open="${summary.id}"]`));
  assert.equal(await doctor.getByRole('button', { name: 'Edit draft', exact: true }).isVisible(), true);
  await doctor.locator('#detail-dialog .close-button').click();
  await patients(doctor);
  await doctor.locator('#patient-status').selectOption('unfinished');
  assert.equal(await doctor.locator('[data-patient-encounter="previous"]').count(), 0, 'Imported history is not an unfinished backlog');
  assert.equal(await leo(doctor).locator('xpath=ancestor::tr').getByText('Draft', { exact: true }).count(), 1);
  assert.equal(await doctor.locator('[data-patient="DEMO-2048"][data-patient-encounter="current"]').locator('xpath=ancestor::tr').getByText('Not started', { exact: true }).count(), 1);
  const sections = Object.fromEntries(documentSections.epicrisis.map(([key]) => [key, 'Reviewed for discharge.']));
  await save(`/discharge-documents/${summary.id}`, { ...parts, sections, sign: true, expectedVersion: summary.version }, 'PUT');
  await doctor.reload();
  await patients(doctor);
  assert.equal(await status.inputValue(), 'current', 'Reloading restores the default filter');
  await doctor.locator('#patient-status').selectOption('unfinished');
  assert.equal(await leo(doctor).count(), 0, 'Signing removes the stay from unfinished epikriis');
  await clickChartControl(doctor.locator('[data-patient-scope="previous"]'));
  await doctor.locator('#patient-status').selectOption('discharged');
  await leo(doctor).click();
  await clickChartControl(doctor.locator(`[data-epi-open="${summary.id}"]`));
  assert.equal(await doctor.getByRole('button', { name: 'Amend', exact: true }).isVisible(), true, 'Signed summary can be corrected later');

  const student = await person('demo-kai');
  await student.goto(url + '/');
  await student.locator('.user-menu').waitFor();
  await patients(student);
  await student.locator('#patient-status').selectOption('unfinished');
  assert.equal(await leo(student).count(), 0, 'Withheld documentation does not imply an unfinished epikriis');
  // A restricted directory row has no encounters. Open the former patient's
  // chart first, then choose the discharged stay once the server returns it.
  await student.locator('#patient-status').selectOption('discharged');
  assert.equal(await leo(student).count(), 0, 'Withheld encounter dates stay private');
  await student.locator('#patient-status').selectOption('all');
  await clickChartControl(student.locator('[data-patient-scope="previous"]'));
  await student.setViewportSize({ width: 820, height: 1024 });
  await student.getByRole('button', { name: 'Open patient', exact: true }).click();
  await search(student).fill(workspace.records.find(row => row.patient.id === 'DEMO-2051').patient.name);
  await result(student, 'DEMO-2051').click();
  await student.locator('#access-form').waitFor();
  await student.locator('.dialog-back').click();
  await student.locator('#detail-dialog .close-button').click();
  assert.equal(await student.locator('[data-patient-scope="previous"]').getAttribute('aria-pressed'), 'true');
  const openingStatus = student.locator('#chart-opening-status');
  const openingMessage = openingStatus.filter({ hasText: 'Opening patient chart…' });
  const row = student.locator('[data-patient="DEMO-2051"]').first();
  const checkAccess = /\/api\/ehr\/workspace\?checkAccess=DEMO-2051(?:&|$)/;
  const preflight = Promise.withResolvers();
  let checks = 0;
  await student.route(checkAccess, async route => {
    checks++;
    await preflight.promise;
    await route.continue();
  });
  try {
    await row.click();
    await openingMessage.waitFor();
    assert.equal(await row.evaluate(node => node === document.activeElement), true);
    await row.click();
    assert.equal(await student.locator('#access-form').count(), 0);
  } finally {
    preflight.resolve();
  }
  await student.locator('#access-form').waitFor();
  await openingStatus.waitFor({ state: 'detached' });
  await student.unroute(checkAccess);
  assert.equal(checks, 1, 'Repeated chart selection shares the pending access check');
  await student.locator('[name="access-reason"][value="treatment"]').check();
  const accessPath = '**/api/ehr/patients/DEMO-2051/access';
  const access = Promise.withResolvers();
  await student.route(accessPath, async route => {
    await access.promise;
    await route.continue();
  });
  try {
    await student.locator('button[form="access-form"]').click();
    await openingMessage.waitFor();
  } finally {
    access.resolve();
  }
  await student.locator('#access-form').waitFor({ state: 'hidden' });
  await student.locator('[data-patient-context="DEMO-2051"]').waitFor();
  await openingStatus.waitFor({ state: 'detached' });
  await student.unroute(accessPath);
  await patients(student);
  await student.locator('#patient-status').selectOption('discharged');
  await leo(student).click();
  assert.equal(await student.locator('[data-encounter="current"]').getAttribute('aria-pressed'), 'true', 'The discharged stay opens after reasoned access');
  await student.setViewportSize({ width: 390, height: 844 });
  await student.locator('[data-action="open-sidebar"]').click();
  await patients(student);
  assert.equal(await student.locator('#patient-status').isVisible(), true);
  assert.ok(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Patient filters fit a phone');
  await student.evaluate(() => localStorage.setItem('ehis.language', 'et'));
  await student.reload();
  await student.locator('.user-menu').waitFor();
  await student.locator('[data-action="open-sidebar"]').click();
  await patients(student);
  assert.equal(await student.locator('#patient-status option:checked').textContent(), 'Käimasolev ravi');
  assert.equal(await student.locator('#patient-status option[value="unfinished"]').textContent(), 'Epikriis lõpetamata');
  assert.equal(await student.locator('[data-patient-scope="previous"]').textContent(), 'Varem ravitud');
  const historyDb = new PostgresDatabase(path.join(directory, 'ehr'));
  try {
    historyDb.exec(`INSERT INTO encounters (patient_id,id,data)
      SELECT 'DEMO-2048','HIST-'||i,json_build_object('id','HIST-'||i,'type','Inpatient','status','Completed',
        'location','Ward 4A','start',timestamptz '2023-01-01 08:00+02' - i * interval '1 month',
        'end',timestamptz '2023-01-04 10:00+02' - i * interval '1 month')::text
      FROM generate_series(1,35) i`);
  } finally { historyDb.close(); }
  const pages = [];
  doctor.on('response', response => {
    if (response.url().includes('/DEMO-2048/stays?')) pages.push(response);
  });
  for (const language of ['en', 'et']) {
    await doctor.evaluate(lang => localStorage.setItem('ehis.language', lang), language);
    await doctor.reload();
    await doctor.locator('.user-menu').waitFor();
    await patients(doctor);
    await status.selectOption('all');
    for (const width of [1440, 820, 390]) {
      await doctor.setViewportSize({ width, height: 900 });
      await checkColumns();
      await doctor.locator('.patient-list-table').screenshot({ path: `artifacts/ehr-list-${language}-${width}.png` });
    }
    await doctor.setViewportSize({ width: 1440, height: 900 });
  }
  await status.selectOption('discharged');
  assert.equal(await earlier.innerText(), 'Varasemad haiglaravid (36)');
  assert.equal(pages.length, 0);
  await earlier.click();
  await doctor.locator('[data-patient-encounter="HIST-9"]').waitFor();
  assert.equal((await pages[0].json()).stays.length, 10);
  for (const index of [19, 29, 35]) {
    await doctor.locator('[data-more-stays]').scrollIntoViewIfNeeded();
    await doctor.locator(`[data-patient-encounter="HIST-${index}"]`).waitFor();
  }
  assert.equal(await dischargedPatient.count(), 37);
  assert.equal(await doctor.locator('[data-more-stays]').count(), 0);
  await doctor.locator('[data-patient-encounter="HIST-35"]').click();
  await doctor.locator('[data-encounter="HIST-35"][aria-pressed="true"]').waitFor({ state: 'attached' });
  await doctor.evaluate(() => localStorage.setItem('ehis.language', 'en'));
  // The target registration predates the initial working set.
  const db = new PostgresDatabase(path.join(directory, 'ehr'));
  try {
    db.exec(`INSERT INTO patients (id,data)
      SELECT id,json_build_object('id',id,'name','Training '||id,'initials','T','location',json_build_object('setting','Not in care'))::text
      FROM (SELECT 'ARCH-' || i AS id FROM generate_series(1,120) i) p ORDER BY id`);
  } finally { db.close(); }
  for (const page of [doctor, student]) {
    await page.reload();
    await page.locator('.user-menu').waitFor();
    if (await page.locator('[data-action="open-sidebar"]').isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await patients(page);
    await page.getByRole('button', { name: page === doctor ? 'Open patient' : 'Ava patsient', exact: true }).click();
    await search(page).fill('Training');
    await page.locator('[data-open-patient]').first().waitFor();
    assert.ok(await page.locator('#detail-dialog, #open-patient-results').evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth)));
    if (page === student) await page.screenshot({ path: 'artifacts/ehr-open-patient-mobile-et.png' });
    for (const index of [20, 40, 50]) {
      await page.locator('#open-patient-results').evaluate(node => { node.scrollTop = node.scrollHeight; });
      await page.locator('[data-open-patient]').nth(index).waitFor({ state: 'attached' });
    }
    await search(page).fill('ARCH-1');
    await result(page, 'ARCH-1').click();
    await page.locator('#access-form[data-for="ARCH-1"]').waitFor();
    await page.locator('[name="access-reason"][value="treatment"]').check();
    await page.locator('button[form="access-form"]').click();
    await page.locator('[data-patient-context="ARCH-1"]').waitFor();
    if (await page.locator('[data-action="open-sidebar"]').isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await patients(page);
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('#patient-status').selectOption('all');
    await page.locator('#patient-search').fill('ARCH-1');
    await page.locator('.source-link[data-patient="ARCH-1"]').first().waitFor();
  }
  assert.deepEqual(errors, [], 'No browser errors');
  process.stdout.write('EHR patient list: former patients, discharged stays, unfinished epikriis, readmission, amendments, access, mobile and Estonian PASS\n');
}, { startupTimeout: 120000 });
