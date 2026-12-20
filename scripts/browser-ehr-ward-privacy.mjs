// Ward occupancy and radiology chart access stay separate; all writes use a disposable database.
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { demoPassword } from '../server/ehr-security.mjs';
import { demoNow, tallinnDate } from '../ehr/model.js';

await withEhrBrowser(async ({ browser, url }) => {
  await mkdir(new URL('../artifacts/', import.meta.url), { recursive: true });
  const admin = await browser.newContext();
  assert.equal((await admin.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
  const all = await (await admin.request.get(url + '/api/ehr/workspace')).json();
  const names = all.records.map(record => record.patient.name), ids = all.records.map(record => record.patient.id);
  const ordered = await admin.request.post(url + '/api/ehr/imaging-orders', {
    headers: { 'X-Demo-Role': 'clinician' },
    data: { patientId: 'DEMO-2048', encounterId: 'current', studyId: 'imaging-xr', modality: 'xr', region: 'chest', contrast: false, priority: 'Routine', question: 'Ward privacy: radiology chart context.', scheduledAt: null, machineId: 'machine-xr', fields: {} },
  });
  const orderedData = await ordered.json();
  assert.equal(ordered.status(), 200, orderedData.error);
  const imaging = orderedData.imagingOrders.at(-1), errors = [];
  const plan = await admin.request.put(url + '/api/ehr/patients/DEMO-2048/bed-plan', { headers: { 'X-Demo-Role': 'clinician' }, data: { encounterId: 'current', profile: null, plannedDischarge: new Date(Date.parse(demoNow) + 86400000).toISOString() } });
  assert.equal(plan.status(), 200, await plan.text());
  const booking = await admin.request.post(url + '/api/ehr/bed-bookings', { headers: { 'X-Demo-Role': 'clinician' }, data: { patientId: 'DEMO-2062', ward: 'Ward 4B', bed: '11', from: tallinnDate(demoNow), nights: 2, reason: 'Ward flow privacy booking' } });
  assert.equal(booking.status(), 200, await booking.text());
  // Radiologists alone have no ward navigation. The pharmacist view adds the ward
  // work area without granting any ward assignment or changing the production roles.
  const assign = wardId => admin.request.put(url + '/api/ehr/admin/users/demo-indrek', { headers: { 'X-Demo-Role': 'clinician' }, data: { roles: ['pharmacist', 'radiologist'], admin: false, headOf: null, wardId, grants: [], revokes: [], idleMinutes: null } });
  const unassigned = await assign();
  assert.equal(unassigned.status(), 200, await unassigned.text());
  async function signedIn(language) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(value => { if (location.protocol === 'http:' || location.protocol === 'https:') localStorage.setItem('ehis.language', value); }, language);
    assert.equal((await context.request.post(url + '/api/ehr/session', { data: { userId: 'demo-indrek', password: demoPassword } })).status(), 200);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor();
    return { context, page, workspace: async () => (await context.request.get(url + '/api/ehr/workspace')).json() };
  }
  async function sidebar(page) { const opener = page.locator('[data-action="open-sidebar"]'); if (await opener.isVisible()) await opener.click(); }
  async function work(page, view) {
    await sidebar(page);
    const link = page.locator(`.workarea-nav [data-care="${view}"]`);
    if (!await link.count()) {
      await page.locator('[data-action="choose-workspace"]').click();
      await page.locator(`[data-role="${view === 'ward' ? 'clinician' : 'radiology'}"]`).click();
      await sidebar(page);
    }
    await link.click();
    // his own unit is the bedless Radiology unit, so choose Ward 4B to check its occupancy stays anonymous.
    if (view === 'ward') await page.locator('#ward-filter').selectOption('4b');
  }
  function assertNoIdentities(html, label) {
    for (const name of names) assert.ok(!html.includes(name), `${label}: ward DOM must not name ${name}`);
    for (const id of ids) assert.ok(!html.includes(id), `${label}: ward DOM must not link beds to ${id}`);
  }
  async function assertAnonymous(page, label, lastPatient = null) {
    const shortcut = page.locator('#workarea-sidebar .workarea-nav [data-patient]');
    assert.equal(await shortcut.count(), lastPatient ? 1 : 0, label);
    if (lastPatient) {
      assert.equal(await shortcut.getAttribute('data-patient'), lastPatient.id);
      assert.equal(await shortcut.locator('.sidebar-text').textContent(), lastPatient.name);
    }
    // Only the verified shortcut may name the last chart. Check the rest of the page, including hidden bed details.
    const html = await page.locator('#app').evaluate(element => {
      const copy = element.cloneNode(true);
      copy.querySelector('#workarea-sidebar .workarea-nav [data-patient]')?.remove();
      return copy.outerHTML;
    });
    assertNoIdentities(html, label);
    assert.ok(/Occupied|Hõivatud/.test(await page.locator('#workspace').innerText()), label + ': occupancy remains visible');
  }
  for (const language of ['en', 'et']) {
    const { context, page, workspace } = await signedIn(language);
    const data = await workspace();
    // his own unit is the bedless Radiology unit, which gives no 4B identities.
    assert.deepEqual([data.currentUser.wardId, data.currentUser.wardAccess], ['radiology-unit', true]);
    const maya = data.records.find(record => record.patient.id === 'DEMO-2048');
    assert.equal(maya.restricted, undefined);
    assert.equal(maya.wardRestricted, true);
    const unrelated = data.records.find(record => record.restricted && all.records.some(source => source.patient.id === record.patient.id && source.patient.location.ward === 'Ward 4B'));
    assert.ok(unrelated);
    assert.equal(unrelated.patient.location.bed, undefined);
    assert.ok(data.wardRecords.every(record => record.patient.name === 'Occupied' && record.patient.id.startsWith('occupied-')));
    await work(page, 'ward');
    for (const mode of ['map', 'list', 'overview', 'calendar']) {
      await page.locator(`[data-ward="${mode}"]`).first().click();
      await assertAnonymous(page, language + ' ' + mode);
      if (mode === 'list') {
        await page.locator('[data-bed-info="4b-12"]').click();
        assertNoIdentities(await page.locator('#detail-dialog').evaluate(element => element.outerHTML), language + ' occupied-bed details');
        await page.locator('#detail-dialog .close-button').click();
      }
    }
    await page.locator('[data-ward="map"]').first().click();
    await page.locator('[data-bed-info="4b-11"]').click();
    assertNoIdentities(await page.locator('#detail-dialog').evaluate(element => element.outerHTML), language + ' booked-bed details');
    await page.locator('#detail-dialog .close-button').click();
    await page.screenshot({ path: fileURLToPath(new URL(`../artifacts/ehr-ward-privacy-${language}-desktop.png`, import.meta.url)), fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    for (const mode of ['map', 'list', 'overview', 'calendar']) {
      await page.locator(`[data-ward="${mode}"]`).first().click();
      await assertAnonymous(page, language + ' mobile ' + mode);
    }
    await page.locator('[data-ward="map"]').first().click();
    await page.screenshot({ path: fileURLToPath(new URL(`../artifacts/ehr-ward-privacy-${language}-mobile.png`, import.meta.url)), fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.locator('[data-care-flow]').click();
    assertNoIdentities(await page.locator('#detail-dialog').evaluate(element => element.outerHTML), language + ' ward patient flow');
    await page.locator('#detail-dialog .close-button').click();
    await work(page, 'worklist');
    await page.locator(`[data-staff-item="event:DEMO-2048:imaging-${imaging.id}"]`).click();
    assert.match(await page.locator('#detail-dialog').innerText(), /Ward privacy: radiology chart context/);
    await page.locator('#detail-dialog .dialog-footer [data-patient="DEMO-2048"]').click();
    await page.locator('.care-nav').waitFor();
    assert.equal(await page.locator('#access-form').count(), 0, 'Relevant radiology charts open without an artificial reason');
    await page.locator('.patient-name[data-action="patient-details"]').click();
    assert.match(await page.locator('#detail-dialog').innerText(), /Maya Bennett/);
    await page.locator('#detail-dialog .close-button').click();
    await work(page, 'ward');
    await assertAnonymous(page, language + ' after chart access', maya.patient);
    await page.locator('[data-ward="list"]').first().click();
    await assertAnonymous(page, language + ' list after chart access', maya.patient);
    await page.locator('#workarea-sidebar [data-patient="DEMO-2048"]').click();
    await page.locator('.header-patient[data-patient-context="DEMO-2048"]').waitFor();
    await sidebar(page);
    await page.locator('[data-action="choose-workspace"]').click();
    await page.locator('[data-role="radiology"]').click();
    await work(page, 'worklist');
    await page.locator('.source-link[data-patient="DEMO-2048"]').first().click();
    await page.locator('.care-nav').waitFor();
    assert.equal(await page.locator('#access-form').count(), 0, 'Worklist patient-name links open the authorized chart');
    await work(page, 'ward');
    await assertAnonymous(page, language + ' after worklist name link', maya.patient);
    await context.close();
    process.stdout.write(language + ': ward identities hidden in all views; relevant radiology chart accessible PASS\n');
  }
  const assigned = await assign('4b');
  assert.equal(assigned.status(), 200, await assigned.text());
  const granted = await signedIn('et');
  assert.equal((await granted.workspace()).currentUser.wardAccess, true);
  await work(granted.page, 'ward');
  await granted.page.locator('[data-ward="list"]').first().click();
  assert.match(await granted.page.locator('#workspace').innerText(), /Maya Bennett/);
  await granted.page.locator('[data-care-flow]').click();
  assert.match(await granted.page.locator('#detail-dialog').innerText(), /Maya Bennett/);
  assert.match(await granted.page.locator('#detail-dialog').innerText(), /Nora Williams/);
  await granted.page.locator('#detail-dialog .close-button').click();
  await granted.page.locator('#ward-filter').selectOption('4a');
  await assertAnonymous(granted.page, 'Explicit 4B assignment does not reveal 4A');
  await granted.context.close();
  await admin.close();
  assert.deepEqual(errors, [], 'No script or console errors');
  process.stdout.write('Explicit ward assignment remains ward-specific PASS\n');
});
