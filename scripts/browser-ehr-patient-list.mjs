import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { demoPassword } from '../server/ehr-security.mjs';
import { defaultSelection, documentSections, epicrisisCandidates } from '../ehr/discharge.js';

await withEhrBrowser(async ({ browser, url }) => {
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
  await save('/patients/DEMO-2051/care-team', { teamIds: [], staffIds: [] }, 'PUT');
  workspace = await save('/patients/DEMO-2051/encounters', { type: 'Inpatient', ward: 'Ward 4A', bed: null, reason: 'Readmission', responsibleUserId: 'demo-siim' });
  const newStay = workspace.records.find(record => record.patient.id === 'DEMO-2051').encounters.find(encounter => encounter.status === 'Active');
  await save('/patients/DEMO-2048/encounters/current/discharge', { destination: 'Home', confirmWarnings: true });

  async function patients(page) {
    await page.locator('.workarea-nav [data-care="patients"]').first().click();
    await page.locator('#patient-status').waitFor();
    await page.locator('#patient-scope').selectOption('mine');
  }
  const leo = page => page.locator('[data-patient="DEMO-2051"][data-patient-encounter="current"]');
  await doctor.goto(url + '/');
  await doctor.locator('.user-menu').waitFor();
  await patients(doctor);
  assert.equal(await doctor.locator('[data-patient="DEMO-2051"]').count(), 0, 'My patients keeps current assignments');
  await doctor.locator('#patient-status').selectOption('discharged');
  await leo(doctor).waitFor();
  assert.equal(await doctor.locator(`[data-patient-encounter="${newStay.id}"]`).count(), 0, 'Readmission is not a discharged stay');
  assert.equal(await doctor.locator('[data-patient-encounter="previous"]').count(), 1, 'Imported completed stays remain searchable');
  await leo(doctor).click();
  assert.equal(await doctor.locator('[data-encounter="current"]').getAttribute('aria-pressed'), 'true', 'The link opens the old stay, not the readmission');
  assert.equal(await doctor.locator('#chart-care-planning').getAttribute('open'), '');
  await doctor.locator(`[data-epi-open="${summary.id}"]`).click();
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
  await doctor.locator('#patient-status').selectOption('unfinished');
  assert.equal(await leo(doctor).count(), 0, 'Signing removes the stay from unfinished epikriis');
  await doctor.locator('#patient-scope').selectOption('previous');
  await doctor.locator('#patient-status').selectOption('discharged');
  await leo(doctor).click();
  await doctor.locator(`[data-epi-open="${summary.id}"]`).click();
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
  await student.locator('#patient-scope').selectOption('previous');
  await student.locator('[data-patient="DEMO-2051"]').first().click();
  await student.locator('#access-form').waitFor();
  await student.locator('[name="access-reason"][value="treatment"]').check();
  await student.locator('button[form="access-form"]').click();
  await student.locator('#access-form').waitFor({ state: 'hidden' });
  await student.locator('[data-patient-context="DEMO-2051"]').waitFor();
  await patients(student);
  await student.locator('#patient-status').selectOption('discharged');
  await leo(student).click();
  assert.equal(await student.locator('[data-encounter="current"]').getAttribute('aria-pressed'), 'true', 'The discharged stay opens after reasoned access');
  assert.equal(await student.locator('#chart-care-planning').getAttribute('open'), '');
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
  assert.equal(await student.locator('#patient-status option[value="unfinished"]').textContent(), 'Epikriis lõpetamata');
  assert.equal(await student.locator('#patient-scope option[value="previous"]').textContent(), 'Varem ravitud');
  assert.deepEqual(errors, [], 'No browser errors');
  process.stdout.write('EHR patient list: former patients, discharged stays, unfinished epikriis, readmission, amendments, access, mobile and Estonian PASS\n');
});
