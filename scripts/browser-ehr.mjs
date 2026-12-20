// EHR browser smoke test: the core path in Microsoft Edge against an isolated temporary server and database.
// Sign in, save and reload a note, switch to Estonian, exercise patient ICU monitoring, and check for script errors.
// Business rules, permissions and translations are covered by the much faster API and unit tests (npm run test:ehr).
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { clickChartControl, selectStaff } from './browser-ehr-controls.mjs';

const repository = fileURLToPath(new URL('../', import.meta.url));
await withEhrBrowser(async ({ browser, url: baseURL, directory: testDirectory }) => {
  const errors = [];
  const page = await (await browser.newContext({ locale: 'en-GB', viewport: { width: 1440, height: 1000 } })).newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const workspace = async () => (await page.request.get(`${baseURL}/api/ehr/workspace`)).json();
  // After a sign-in through the API, this tab's history still names the previous session, which the app answers with its sign-in page.
  const openAsSignedInUser = async () => { await page.evaluate(() => history.replaceState(null, '', location.pathname)); await page.goto(`${baseURL}/`); };
  const openDocumentation = async () => {
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('[data-patient="DEMO-2048"]').first().click();
    await page.locator('.care-nav [data-care="documentation"]').click();
  };

  // The app is served with its security policy and starts at the sign-in page.
  const response = await page.goto(`${baseURL}/`);
  assert.equal(response.status(), 200);
  assert.match(response.headers()['content-security-policy'] || '', /frame-ancestors 'none'/);
  await page.locator('#signin-form').waitFor();
  await page.locator('.signin-accounts [data-user="demo-andres"]').click();
  await page.locator('#signin-submit').click();
  await page.locator('.user-menu[data-action="profile"]').waitFor();

  // The patient list opens the chart; a clinical note is saved and survives a reload.
  await openDocumentation();
  const mayaStay = (await workspace()).records.find(record => record.patient.id === 'DEMO-2048');
  assert.equal(mayaStay.patient.admission, '2026-11-09T08:00:00+02:00');
  await page.locator('.care-nav [data-care="chart"]').click();
  assert.match(await page.locator('.encounter-item[data-encounter="current"]').textContent(), /0?9 Nov 2026/);
  await page.locator('.care-nav [data-care="lab"]').click();
  assert.equal(await page.locator('#date-range').inputValue(), 'admission');
  const labGroup = page.locator('.lab-table [data-lab-group][aria-expanded="true"]').first();
  const groupButton = await labGroup.elementHandle();
  const resultRow = await labGroup.locator('xpath=ancestor::tbody/tr[2]').elementHandle();
  await groupButton.click();
  assert.equal(await resultRow.isVisible(), false);
  await groupButton.click();
  assert.equal(await resultRow.isVisible(), true, 'Lab groups toggle in place without replacing the table');
  assert.equal(await page.locator('.lab-table [data-source="current-2026-11-09T08:20-alt"]').count(), 1, 'This admission includes results from the first week');
  assert.equal(await page.locator('.lab-table [data-source="current-2026-11-24T07:00-alt"]').count(), 1, 'This admission includes the middle of the ongoing stay');
  assert.equal(await page.locator('.lab-table [data-source="current-2026-12-04T08:00-alt"]').count(), 1, 'This admission includes the latest results');
  assert.equal(await page.locator('.lab-table [data-source="previous-2026-09-11T08:00-alt"]').count(), 0, 'The separate September stay stays outside this admission');
  // More actions draw above the cards, stay inside a phone viewport, and are reachable by keyboard.
  await page.locator('.care-nav [data-care="chart"]').click();
  await page.locator('[data-event-filter="procedures"]').click();
  const more = page.locator('.chart-actions .action-menu>button').last();
  const menu = page.locator('.action-menu-list:popover-open');
  await more.focus();
  await more.press('Enter');
  await menu.waitFor();
  assert.ok(await menu.evaluate(element => { const box = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(box.x + box.width / 2, box.bottom - 4)); }), 'Menu draws above the cards without being clipped');
  assert.equal(await menu.locator('button').first().evaluate(element => element === document.activeElement), true, 'Opening More focuses its first action');
  await page.keyboard.press('Escape');
  assert.equal(await menu.count(), 0, 'Escape dismisses More');
  assert.equal(await more.evaluate(element => element === document.activeElement), true, 'Escape restores trigger focus');
  await more.click();
  await menu.waitFor();
  await page.mouse.click(10, 10);
  assert.equal(await menu.count(), 0, 'Clicking outside dismisses More');
  await page.setViewportSize({ width: 320, height: 600 });
  await more.click();
  await menu.waitFor();
  const phoneMenu = await menu.evaluate(element => {
    const box = element.getBoundingClientRect();
    return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: innerWidth, height: innerHeight };
  });
  assert.ok(phoneMenu.left >= 0 && phoneMenu.top >= 0 && phoneMenu.right <= phoneMenu.width && phoneMenu.bottom <= phoneMenu.height, 'More fits the phone viewport: ' + JSON.stringify(phoneMenu));
  await menu.locator('[data-ops-export]').click();
  assert.equal(await menu.count(), 0, 'Choosing an action dismisses More');
  await page.locator('#detail-dialog .dialog-header .close-button').click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('.workarea-nav [data-care="patients"]').click();
  assert.equal(await page.getByRole('columnheader', { name: /Residents|Residendid/ }).count(), 0);
  await page.locator('[data-patient="DEMO-2048"]').first().click();
  await page.locator('.care-nav [data-care="documentation"]').click();
  await page.locator('[data-action="new-document"]').first().click();
  const body = `Browser smoke test note ${Date.now()}.`;
  await page.locator('.rich-text-editor:has(#note-body) [data-rich-mode="markdown"]').click();
  await page.locator('#note-body').fill(body);
  await page.locator('button[form="note-form"]').click();
  await page.locator('#note-body').waitFor({ state: 'hidden' });
  const saved = (await workspace()).records.find(record => record.patient.id === 'DEMO-2048').notes.find(note => note.body === body);
  assert.ok(saved, 'The note is saved on the server');
  await page.reload();
  await page.locator('.user-menu[data-action="profile"]').waitFor();
  await openDocumentation();
  await page.locator(`[data-note="${saved.id}"]`).first().waitFor();

  // A doctor can choose the nursing workflow while keeping their own identity, rights and selected chart.
  const signedDoctor = (await workspace()).currentUser;
  const switchWorkingRole = async role => {
    await page.locator('.user-menu[data-action="profile"]').click();
    await page.locator('#profile-working-role').selectOption(role);
    await page.locator('button[form="profile-form"]').click();
    await page.locator('#profile-form').waitFor({ state: 'hidden' });
  };
  await page.locator('.care-nav [data-care="medications"]').click();
  await switchWorkingRole('nurse');
  let workingUser = (await workspace()).currentUser;
  assert.equal(workingUser.id, signedDoctor.id);
  assert.equal(workingUser.role, 'doctor', 'The nursing workflow keeps the assigned doctor role');
  assert.equal(workingUser.workingRole, 'nurse');
  assert.deepEqual(workingUser.permissions, signedDoctor.permissions, 'Changing workflow does not change assigned permissions');
  assert.ok((await page.locator('.header-patient').textContent()).includes('Maya'));
  assert.equal(await page.locator('.care-nav [data-care="medications"]').getAttribute('aria-current'), 'page');
  assert.equal(await page.locator('[data-med-view="day"]').getAttribute('aria-pressed'), 'true', 'The nursing medication workflow opens the administration day');
  await page.locator('.mar [data-dose-med="med-amlodipine"]').first().click();
  const nursingDoseId = await page.locator('#dose-form').getAttribute('data-dose');
  await page.locator('#dose-action').selectOption('given');
  await page.locator('#dose-wristband').fill('DEMO-2048');
  await page.locator('button[form="dose-form"]').click();
  await page.locator('#dose-form').waitFor({ state: 'hidden' });
  const nursingDose = (await workspace()).records.find(record => record.patient.id === 'DEMO-2048').doseRecords.find(dose => dose.id === nursingDoseId);
  assert.equal(nursingDose.action, 'given');
  assert.equal(nursingDose.by, signedDoctor.name, 'Medication administration records the actual doctor, even in the nursing workflow');
  await mkdir(path.join(repository, '.local-data'), { recursive: true });
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: path.join(repository, '.local-data/role-switch.png'), fullPage: false });
  await page.reload();
  await page.locator('.user-menu[data-action="profile"]').waitFor();
  assert.equal((await workspace()).currentUser.workingRole, 'nurse', 'The nursing workflow survives reload');
  assert.ok(await page.locator('[data-nu-handover]').isVisible(), 'The nursing task list offers handover');
  await openDocumentation();
  await page.locator('[data-action="new-document"]').first().click();
  assert.equal(await page.locator('#note-kind').inputValue(), 'nursing', 'The nursing workflow defaults to nursing documentation');
  await page.locator('.dialog-header .close-button').click();
  await page.locator('.care-nav [data-care="medications"]').click();
  await switchWorkingRole('doctor');
  workingUser = (await workspace()).currentUser;
  assert.equal(workingUser.workingRole, 'doctor');
  assert.equal(await page.locator('.care-nav [data-care="medications"]').getAttribute('aria-current'), 'page');
  assert.ok((await page.locator('.header-patient').textContent()).includes('Maya'));
  await page.reload();
  await page.locator('.user-menu[data-action="profile"]').waitFor();
  assert.equal((await workspace()).currentUser.workingRole, 'doctor', 'Returning to the doctor workflow survives reload');

  // Estonian from account settings applies at once and is remembered after a reload.
  await page.locator('.user-menu[data-action="profile"]').click();
  await page.locator('#profile-language').selectOption('et');
  assert.equal(await page.locator('html').getAttribute('lang'), 'et');
  await page.reload();
  await page.locator('.user-menu[data-action="profile"]').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'et', 'The language persists through a reload');

  // The care profile follows the patient independently of the room; saved monitoring survives a return to general care.
  const beforeIcu = await workspace();
  const patientName = id => beforeIcu.records.find(record => record.patient.id === id).patient.name;
  const originalLocations = new Map(['DEMO-2051', 'DEMO-2048'].map(id => [id, beforeIcu.records.find(record => record.patient.id === id).patient.location]));
  const originalProfiles = new Map(['DEMO-2051', 'DEMO-2048'].map(id => [id, beforeIcu.records.find(record => record.patient.id === id).patient.careProfile]));
  const openPatient = async id => {
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator(`[data-patient="${id}"]`).first().click();
    if (await page.locator('#access-form').isVisible()) {
      await page.locator('[name="access-reason"][value="treatment"]').check();
      await page.locator('button[form="access-form"]').click();
      await page.locator('#access-form').waitFor({ state: 'hidden' });
    }
  };
  const placePatient = async (id, location) => {
    // Moving a patient out leaves the bed for cleaning; finish cleaning the beds this check vacated before moving back.
    for (const [bedId, status] of Object.entries((await workspace()).bedStatuses)) {
      if (status !== 'Cleaning' || beforeIcu.bedStatuses[bedId] === 'Cleaning') continue;
      const cleaned = await page.request.put(`${baseURL}/api/ehr/beds/${bedId}`, { headers: { 'X-Demo-Role': 'clinician' }, data: { status: 'Available' } });
      assert.equal(cleaned.status(), 200, await cleaned.text());
    }
    const response = await page.request.put(`${baseURL}/api/ehr/patients/${id}/details/location`, { headers: { 'X-Demo-Role': 'clinician' }, data: { value: location } });
    assert.equal(response.status(), 200, await response.text());
  };
  const setCareProfile = async (profile) => {
    await page.locator('.patient-name[data-action="patient-details"]').click();
    await page.locator('[data-edit-detail="careProfile"]').click();
    await page.locator('#detail-care-profile').selectOption(profile);
    await page.locator('#detail-form button[type="submit"]').click();
    await page.locator('#detail-form').waitFor({ state: 'hidden' });
    await page.locator('.dialog-header .close-button').click();
  };
  const profilePatient = async (id, profile) => {
    const response = await page.request.put(`${baseURL}/api/ehr/patients/${id}/details/careProfile`, { headers: { 'X-Demo-Role': 'clinician' }, data: { value: profile } });
    assert.equal(response.status(), 200, await response.text());
  };
  const saveIcu = async (kind, action) => {
    const [response] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith(`/icu/DEMO-2051/${kind}`) && response.request().method() === 'POST'),
      action(),
    ]);
    assert.equal(response.status(), 200, await response.text());
  };
  await openPatient('DEMO-2051');
  assert.equal(await page.locator('.workarea-nav [data-care="icu"]').count(), 0, 'Intensive care is not a separate work area');
  assert.equal(await page.locator('.care-nav [data-care="icu"]').count(), 0, 'General inpatients have no intensive care tab');
  try {
    await placePatient('DEMO-2051', { setting: 'Inpatient', ward: 'ICU', bed: '1' });
    await placePatient('DEMO-2048', { setting: 'Inpatient', ward: 'Ward 4B', bed: 'INT-1' });
    await page.reload();
    await page.locator('.user-menu[data-action="profile"]').waitFor();
    await openPatient('DEMO-2051');
    assert.equal(await page.locator('.care-nav [data-care="icu"]').count(), 0, 'An ICU room does not make a general-care patient intensive');
    await openPatient('DEMO-2048');
    assert.equal(await page.locator('.care-nav [data-care="icu"]').count(), 0, 'An INT bed does not make a general-care patient intensive');
    await placePatient('DEMO-2051', originalLocations.get('DEMO-2051'));
    await page.reload();
    await page.locator('.user-menu[data-action="profile"]').waitFor();
    await openPatient('DEMO-2051');
    await setCareProfile('Intensive care');
    let profiled = (await workspace()).records.find(record => record.patient.id === 'DEMO-2051').patient;
    assert.equal(profiled.careProfile, 'Intensive care', 'The care profile can be changed in Patient details');
    assert.deepEqual(profiled.location, originalLocations.get('DEMO-2051'), 'Changing care profile does not move the patient');
    await page.reload();
    await page.locator('.user-menu[data-action="profile"]').waitFor();
    await openPatient('DEMO-2051');
    assert.equal(await page.locator('.care-nav [data-care="icu"]').textContent(), 'Intensiivravi jälgimine');
    assert.equal((await workspace()).records.find(record => record.patient.id === 'DEMO-2051').patient.careProfile, 'Intensive care', 'The explicit care profile survives a reload');
    await page.locator('.care-nav [data-care="icu"]').click();
    assert.ok((await page.locator('.header-patient').textContent()).includes(patientName('DEMO-2051')));
    assert.equal(await page.locator('#icu-patient').count(), 0, 'Monitoring uses the open chart without a second patient selector');
    assert.ok(await page.locator('.care-nav [data-care="chart"]').isVisible(), 'Normal chart navigation remains visible');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Desktop monitoring has no page overflow');
    assert.equal(await page.locator('[data-icu="monitor"]').isDisabled(), true, 'Monitor import waits for an explicit bedside-device link');
    await page.locator('[data-icu="monitor-link"]').click();
    await page.locator('#icu-monitor-device').selectOption('monitor-1');
    await page.locator('#icu-monitor-wristband').fill('DEMO-2051');
    await saveIcu('monitor-link', () => page.locator('button[form="icu-monitor-link"]').click());
    await page.locator('#icu-monitor-link').waitFor({ state: 'hidden' });
    await saveIcu('monitor', () => page.locator('[data-icu="monitor"]').click());
    await saveIcu('pumps', () => page.locator('[data-icu="pumps"]').click());
    await page.locator('[data-icu="tiss"]').click();
    await page.locator('[name="icu-tiss"][value="t1-1"]').check();
    await saveIcu('tiss', () => page.locator('button[form="icu-tiss-form"]').click());
    await page.locator('#icu-tiss-form').waitFor({ state: 'hidden' });
    await page.locator('[data-icu="activity"]').click();
    await page.locator('#icu-activity').selectOption('other');
    await page.locator('#icu-label').fill('Browser intensive care activity');
    await saveIcu('activity', () => page.locator('button[form="icu-activity-form"]').click());
    await page.locator('#icu-activity-form').waitFor({ state: 'hidden' });
    const entries = (await workspace()).orIcu.icu.filter(entry => !beforeIcu.orIcu.icu.some(previous => previous.id === entry.id));
    assert.deepEqual(entries.map(entry => entry.kind).sort(), ['activity', 'monitor', 'monitorBinding', 'pumps', 'tiss']);
    assert.ok(entries.every(entry => entry.patientId === 'DEMO-2051'), 'Every monitoring action saves to the selected patient');
    await mkdir(path.join(repository, '.local-data'), { recursive: true });
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: path.join(repository, '.local-data/icu-profile.png'), fullPage: false });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Mobile monitoring has no page overflow');
    assert.ok((await page.locator('.header-patient').textContent()).includes(patientName('DEMO-2051')));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await profilePatient('DEMO-2048', 'Intensive care');
    await page.reload();
    await page.locator('.user-menu[data-action="profile"]').waitFor();
    await openPatient('DEMO-2048');
    await page.locator('.care-nav [data-care="icu"]').click();
    assert.ok((await page.locator('.header-patient').textContent()).includes(patientName('DEMO-2048')));
    assert.doesNotMatch(await page.locator('#workspace').textContent(), /Leo Anders|Browser intensive care activity/);
    const careReport = page.locator('#workspace .panel').filter({ has: page.getByRole('heading', { name: 'Ravi intensiivsuse aruanne', exact: true }) });
    assert.match(await careReport.textContent(), /I: 0/);
    await openPatient('DEMO-2051');
    await setCareProfile('General care');
    profiled = (await workspace()).records.find(record => record.patient.id === 'DEMO-2051').patient;
    assert.equal(profiled.careProfile, 'General care');
    assert.deepEqual(profiled.location, originalLocations.get('DEMO-2051'), 'Returning to general care leaves the bed unchanged');
    await page.locator('.care-nav [data-care="icu"]').click();
    assert.equal(await page.locator('[data-icu]').count(), 0, 'Saved monitoring remains read-only after returning to the general-care profile');
    assert.equal(await page.locator('[data-nu-fluid]').count(), 0, 'Historical monitoring hides fluid recording too');
    assert.match(await page.locator('#workspace').textContent(), /Browser intensive care activity/);
  } finally {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const current = await workspace();
    for (const [id, location] of originalLocations) {
      if (JSON.stringify(current.records.find(record => record.patient.id === id).patient.location) !== JSON.stringify(location)) await placePatient(id, location);
      if (current.records.find(record => record.patient.id === id).patient.careProfile !== originalProfiles.get(id)) await profilePatient(id, originalProfiles.get(id));
    }
    await page.reload();
    await page.locator('.user-menu[data-action="profile"]').waitFor();
  }

  // A booking outside a visible chart requires an explicit patient selection.
  await openDocumentation();
  await page.locator('.workarea-nav [data-care="schedule"]').click();
  await page.locator('#op-by').selectOption('patient');
  await page.locator('#op-id').selectOption('DEMO-2062');
  await page.locator('[data-op-open="book"]').click();
  assert.equal(await page.locator('#op-patient').inputValue(), '');
  await page.locator('.dialog-header .close-button').click();

  // Research queries combine treatment and a numeric structured field (such as a recorded EF).
  const config = (await workspace()).admin.config;
  const fieldConfig = await page.request.post(`${baseURL}/api/ehr/admin/catalogues/fields`, { headers: { 'X-Demo-Role': 'clinician' }, data: { expectedVersion: config.versions.fields, expectedDraftVersion: config.fieldDraftVersion, items: [...config.fields, { label: 'Recorded EF', form: 'Cardiology review', type: 'Number', options: '', required: 'No', min: 0, max: 100, shownWhen: 'Always', code: '' }] } });
  assert.equal(fieldConfig.status(), 200, await fieldConfig.text());
  const draftFields = (await fieldConfig.json()).admin.config;
  const publishedFields = await page.request.post(`${baseURL}/api/ehr/admin/catalogues/fields/publish`, { headers: { 'X-Demo-Role': 'clinician' }, data: { expectedVersion: draftFields.versions.fields, expectedDraftVersion: draftFields.fieldDraftVersion } });
  assert.equal(publishedFields.status(), 200, await publishedFields.text());
  const ef = (await publishedFields.json()).admin.config.fields.find(field => field.label === 'Recorded EF');
  const measurement = await page.request.post(`${baseURL}/api/ehr/forms/values`, { headers: { 'X-Demo-Role': 'clinician' }, data: { patientId: 'DEMO-2048', encounterId: 'current', form: 'Cardiology review', values: { [ef.id]: 35 }, versions: { [ef.id]: 0 } } });
  assert.equal(measurement.status(), 200, await measurement.text());
  await page.reload();
  await openDocumentation();
  await page.locator('.care-nav [data-care="chart"]').click();
  await page.locator('.care-nav [data-care="specialties"]').click();
  await clickChartControl(page.locator('[data-spc-hub="research"]'));
  await clickChartControl(page.locator('[data-spc-studies]'));
  await page.locator('#spc-q-include').fill('');
  await page.locator('#spc-q-exclude').fill('');
  await page.locator('#spc-q-test').selectOption('');
  await page.locator('#spc-q-medication').fill('amlodipine');
  await page.locator('#spc-q-field').selectOption(ef.id);
  await page.locator('#spc-q-field-op').selectOption('<=');
  await page.locator('#spc-q-field-value').fill('40');
  await page.locator('#spc-search-form button[type="submit"]').click();
  await page.locator('#detail-dialog table').last().getByText(/Recorded EF 35/).waitFor();
  assert.match(await page.locator('#detail-dialog table').last().innerText(), /Maya Bennett/);
  assert.match(await page.locator('#detail-dialog table').last().innerText(), /Recorded EF 35/);
  assert.doesNotMatch(await page.locator('#detail-dialog table').last().innerText(), /Leo Anders/);
  await page.locator('.dialog-header .close-button').click();

  // The ER case level and departure fields must keep their clinical meaning in Estonian.
  await page.request.post(`${baseURL}/api/ehr/session`, { data: { userId: 'demo-mari', password: 'ehr-demo' } });
  await openAsSignedInUser();
  await page.locator('[data-ed-arrival="arrived"]').click();
  assert.equal(await page.locator('#ed-level option[value="General"]').textContent(), 'Üldravi');
  await page.locator('#ed-patient').selectOption('unknown');
  await page.locator('#ed-sex').selectOption('Male');
  await page.locator('#ed-age').fill('40');
  await page.locator('#ed-complaint').fill('UI test');
  await page.locator('button[form="ed-arrival-form"]').click();
  await page.locator('#ed-arrival-form').waitFor({ state: 'hidden' });
  const tile = page.locator('.ed-list tbody tr').filter({ hasText: 'UI test' });
  await tile.locator('[data-ed-visit]').click();
  await page.locator('[data-ed-action="depart"]').click();
  assert.equal(await page.locator('#ed-admission').isVisible(), false, 'Home discharge hides ward fields');
  assert.equal(await page.locator('#ed-transfer').isVisible(), false);
  await page.locator('#ed-disposition').selectOption('Other hospital');
  assert.equal(await page.locator('#ed-transfer').isVisible(), true);
  await page.locator('#ed-disposition').selectOption('Admitted to ward');
  assert.equal(await page.locator('#ed-admission').isVisible(), true);
  assert.equal(await page.locator('#ed-transfer').isVisible(), false);
  await page.locator('.dialog-header .close-button').click();
  await page.locator('#ed-depart-form .dialog-error:visible').waitFor();
  assert.equal(await page.locator('#ed-disposition').inputValue(), 'Admitted to ward', 'The first close protects the changed disposition');
  await page.locator('.dialog-header .close-button').click();
  await tile.locator('[data-ed-visit]').click();
  await page.locator('[data-spc-resus]').click();
  await page.locator('button[form="spc-form"]').click();
  await page.locator('[data-spc-quick="CPR started"]').click();
  await page.getByRole('cell', { name: 'Elustamine alustatud', exact: true }).waitFor();
  const protocol = (await workspace()).records.flatMap(r => r.specialties || []).find(s => s.kind === 'resuscitation');
  assert.ok(protocol.entries.some(e => e.event === 'CPR started'), 'Quick resuscitation event saved');
  await page.locator('.dialog-header .close-button').click();

  // The ER chooses the receiving ward; its nurse allocates a bed later, and a mistaken transfer can return to the ER.
  const transferKey = await tile.locator('[data-ed-visit]').getAttribute('data-ed-visit');
  const [transferPatientId, transferEncounterId] = transferKey.split('|');
  const originalEmergencyLocation = (await workspace()).records.find(record => record.patient.id === transferPatientId).patient.location;
  const departToWard = async ward => {
    await tile.locator('[data-ed-visit]').click();
    await page.locator('[data-ed-action="depart"]').click();
    await page.locator('#ed-disposition').selectOption('Admitted to ward');
    await page.locator('#ed-ward').selectOption(ward);
    assert.equal(await page.locator('#ed-bed').inputValue(), '', 'The receiving ward can allocate a bed later');
    assert.equal(await page.locator('#ed-responsible').inputValue(), '', 'The ED doctor is not the default ward doctor');
    await selectStaff(page, 'ed-responsible', 'demo-eleri');
    await page.locator('#ed-wristband').fill(transferPatientId);
    await page.locator('button[form="ed-depart-form"]').click();
    await page.locator('#ed-depart-form').waitFor({ state: 'hidden' });
  };
  const cancelWardTransfer = async () => {
    await clickChartControl(page.locator(`[data-ed-cancel-transfer="${transferKey}"]`));
    await page.locator('#ed-cancel-reason').fill('Wrong receiving ward selected in the browser test.');
    await page.locator('button[form="ed-cancel-transfer-form"]').click();
    await page.locator('#ed-cancel-transfer-form').waitFor({ state: 'hidden' });
  };
  await departToWard('Ward 4B');
  let transferredRecord = (await workspace()).records.find(record => record.patient.id === transferPatientId);
  assert.deepEqual(transferredRecord.patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: null });
  await page.request.post(`${baseURL}/api/ehr/session`, { data: { userId: 'demo-jaana', password: 'ehr-demo' } });
  await openAsSignedInUser();
  await page.locator('.workarea-nav [data-care="ward"]').click();
  await page.locator('#ward-filter').selectOption('4b');
  await page.getByRole('heading', { name: 'Voodikohta ootavad patsiendid', exact: true }).waitFor();
  assert.ok((await page.locator('#workspace').textContent()).includes(transferredRecord.patient.name), 'The ward nurse sees the patient awaiting a bed');
  await page.screenshot({ path: path.join(repository, '.local-data/awaiting-bed.png'), fullPage: true });
  await page.locator(`[data-patient="${transferPatientId}"]`).first().click();
  assert.match(await page.locator('.header-patient-location').textContent(), /Ootab voodikoha määramist/);
  await page.locator('.patient-name[data-action="patient-details"]').click();
  await page.locator('[data-edit-detail="location"]').click();
  await page.locator('#detail-bed').selectOption('11');
  await page.locator('#detail-form button[type="submit"]').click();
  await page.locator('#detail-form').waitFor({ state: 'hidden' });
  await page.locator('.dialog-header .close-button').click();
  transferredRecord = (await workspace()).records.find(record => record.patient.id === transferPatientId);
  assert.equal((await workspace()).currentUser.role, 'nurse');
  assert.deepEqual(transferredRecord.patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: '11' }, 'The ward nurse assigns a free bed later');
  await page.request.post(`${baseURL}/api/ehr/session`, { data: { userId: 'demo-mari', password: 'ehr-demo' } });
  await openAsSignedInUser();
  await openPatient(transferPatientId);
  await cancelWardTransfer();
  transferredRecord = (await workspace()).records.find(record => record.patient.id === transferPatientId);
  assert.deepEqual(transferredRecord.patient.location, originalEmergencyLocation, 'Cancelling returns the patient to the original ER location');
  assert.equal(transferredRecord.encounters.find(encounter => encounter.id === transferEncounterId).status, 'Active');
  assert.ok(transferredRecord.encounters.some(encounter => encounter.type === 'Inpatient' && encounter.status === 'Cancelled'));
  await page.locator('.workarea-nav [data-care="ward"]').click();
  if (await page.locator('#ward-filter').inputValue() !== 'ed') await page.locator('#ward-filter').selectOption('ed');
  await departToWard('Ward 4A');
  transferredRecord = (await workspace()).records.find(record => record.patient.id === transferPatientId);
  assert.deepEqual(transferredRecord.patient.location, { setting: 'Inpatient', ward: 'Ward 4A', bed: null }, 'The reopened ER visit can select the corrected receiving ward');
  await openPatient(transferPatientId);
  await cancelWardTransfer();
  await page.locator('.workarea-nav [data-care="ward"]').click();
  if (await page.locator('#ward-filter').inputValue() !== 'ed') await page.locator('#ward-filter').selectOption('ed');

  // A busy queue stays dense and searchable; room placement remains available as a separate view.
  const arrivedAt = '2026-12-04T07:30:00.000Z';
  for (let index = 1; index <= 44; index++) {
    const response = await page.request.post(`${baseURL}/api/ehr/emergency/arrivals`, { headers: { 'X-Demo-Role': 'clinician' }, data: { unknown: { name: index === 17 ? 'Queue patient Juniper' : `Queue patient ${String(index).padStart(2, '0')}`, sex: index % 2 ? 'Male' : 'Female', age: 20 + index }, expected: false, time: arrivedAt, arrivalMode: 'Self-presented', careLevel: 'General', complaint: index % 2 ? 'Headache' : 'Abdominal pain', flags: [] } });
    assert.equal(response.status(), 200, await response.text());
  }
  await page.reload();
  await page.locator('.ed-list tbody tr').nth(44).waitFor();
  assert.ok(await page.locator('.ed-queue').evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'All 45 rows fit without an inner scrollbar');
  assert.equal(await page.locator('.metric-card').count(), 0, 'No oversized metric cards');
  assert.equal(await page.locator('.ed-display').getAttribute('open'), null, 'Call-screen demo starts collapsed');
  const bounds = await page.locator('.ed-list tbody tr').first().boundingBox();
  assert.ok(bounds.y < 450 && bounds.height <= 56, `Dense queue begins at ${bounds.y}, row height ${bounds.height}`);
  assert.ok((await page.locator('.ed-status-counts').boundingBox()).height < 100);
  await page.locator('#ed-search').fill('Juniper');
  assert.equal(await page.locator('.ed-list tbody tr').count(), 1);
  assert.match(await page.locator('.ed-list tbody').textContent(), /Queue patient Juniper/);
  await page.locator('#ed-search').fill('Abdominal pain');
  assert.equal(await page.locator('.ed-list tbody tr').count(), 22);
  await page.locator('#ed-search').fill('');
  await page.locator('[data-ed-status="overdue"]').click();
  assert.equal(await page.locator('#ed-filter-status').inputValue(), 'overdue');
  await page.locator('[data-ed-status=""]').click();
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: path.join(repository, 'artifacts/ehr-emergency-busy.png'), fullPage: false });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Mobile queue has no page overflow');
  await page.screenshot({ path: path.join(repository, 'artifacts/ehr-emergency-busy-mobile.png'), fullPage: false });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('[data-ed-mode="rooms"]').click();
  assert.equal(await page.locator('.ed-tile').count(), 45);
  await page.reload();
  await page.locator('.ed-board').waitFor();
  assert.equal(await page.locator('[data-ed-mode="rooms"]').getAttribute('aria-pressed'), 'true', 'Chosen view is remembered');

  await page.request.post(`${baseURL}/api/ehr/session`, { data: { userId: 'demo-andres', password: 'ehr-demo' } });
  const discharge = await page.request.post(`${baseURL}/api/ehr/patients/DEMO-2048/encounters/current/discharge`, { headers: { 'X-Demo-Role': 'clinician' }, data: { destination: 'Home', confirmWarnings: true } });
  assert.equal(discharge.status(), 200, await discharge.text());
  await openAsSignedInUser();
  await page.locator('[data-ops-module="reports"]').click();
  await page.locator('[data-rep-tab="patients"]').click();
  await page.locator('#rep-clinical-diagnosis').fill('K80');
  await page.locator('[data-rep-query]').click();
  await page.locator('[data-rep-patient="DEMO-2048"]').waitFor();
  const exported = page.waitForEvent('download');
  await page.locator('[data-rep-export-query]').click();
  const download = await exported;
  assert.match(download.suggestedFilename(), /^patient-query-/);
  assert.equal(JSON.parse(await readFile(await download.path(), 'utf8')).rows[0].patientId, 'DEMO-2048');
  await page.locator('#rep-clinical-aggregateOnly').check();
  await page.locator('[data-rep-query]').click();
  await page.getByText('Koondvaade ei sisalda patsiendipõhiseid andmeid.', { exact: true }).waitFor();
  assert.equal(await page.locator('[data-rep-patient]').count(), 0);
  await page.locator('[data-ops-module="help"]').click();
  await page.locator('[data-ops-doc]').first().waitFor();
  const downtimeDownload = page.waitForEvent('download');
  await clickChartControl(page.locator('[data-ops-downtime]'));
  const offlinePath = path.join(testDirectory, 'downtime.html');
  await (await downtimeDownload).saveAs(offlinePath);
  const offlineContext = await browser.newContext({ offline: true, viewport: { width: 1100, height: 900 } });
  const offline = await offlineContext.newPage();
  await offline.goto(pathToFileURL(offlinePath).href);
  for (const required of ['Kirjutuskaitstud', 'Maya Bennett', 'Katkestusaja paberleht']) assert.ok((await offline.locator('body').innerText()).includes(required), required);
  assert.doesNotMatch(await offline.locator('body').innerText(), /Nora Williams/);
  assert.equal(await offline.locator('script').count(), 0);
  await offline.screenshot({ path: path.join(repository, 'artifacts/ehr-downtime.png'), fullPage: false });
  await offlineContext.close();

  assert.deepEqual(errors, [], 'No script or console errors');
  process.stdout.write('EHR browser smoke test: sign-in, notes, working roles, medication administration, explicit care profiles, ICU, ER ward handover, bed allocation and transfer cancellation PASS\n');
});
