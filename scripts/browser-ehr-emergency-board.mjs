import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { demoPassword } from '../server/ehr-security.mjs';

function signInFor(browser, url, errors) {
  return async function signedIn(userId, language, width) {
    const page = await browser.newPage({ viewport: { width, height: 720 }, timezoneId: 'Europe/Tallinn' });
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    const login = await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } });
    assert.equal(login.status(), 200);
    await page.goto(url);
    await page.locator('.user-menu').waitFor();
    return page;
  };
}

process.env.EHR_ENVIRONMENT = 'demo';
process.env.EHR_CATALOGUES = 'sample';
await withEhrBrowser(async ({ browser, url }) => {
  const errors = [];
  const signedIn = signInFor(browser, url, errors);
  async function navigate(page, destination) {
    const link = page.locator(`.workarea-nav [data-care="${destination}"]`);
    if (!await link.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await link.click();
  }
  async function checkHeight(page) {
    const et = await page.locator('html').getAttribute('lang') === 'et';
    assert.equal(await page.locator('.topbar .page-title').innerText(), et ? 'Voodikohad' : 'Ward beds');
    assert.equal(await page.locator('.ward-occupancy').innerText(), et ? '11 patsienti · 6/11 ravikohta hõivatud' : '11 patients · 6/11 bays occupied');
    assert.equal(await page.locator('.workarea-nav [data-care="emergency"]').count(), 0);
    assert.equal(await page.locator('#ward-filter').inputValue(), 'ed');
    assert.equal(await page.locator('.workarea-nav [data-care="ward"][aria-current="page"]').count(), 1);
    await page.locator('.ed-queue').waitFor();
    assert.equal(await page.locator('.ed-list tbody tr').count(), 11);
    assert.ok(await page.locator('.ed-queue').evaluate(el => el.scrollHeight <= el.clientHeight + 1));
  }
  async function openBoard(page) {
    await navigate(page, 'ward');
    // A doctor without a ward starts at the ward chooser.
    if (!await page.locator('#ward-filter').inputValue()) await page.locator('#ward-filter').selectOption('4a');
    const picker = page.locator('.workspace-heading #ward-filter-search');
    const position = await picker.boundingBox();
    assert.ok(position);
    const checkPicker = async () => {
      assert.equal(await page.locator('#ward-filter-search').count(), 1);
      assert.equal(await page.locator('[data-action="return-ward"]').count(), 0);
      const heading = page.locator('.topbar .page-title');
      assert.equal(await heading.innerText(), await page.locator('.workarea-nav [data-care="ward"] .sidebar-text').first().textContent());
      assert.ok(await heading.isVisible());
      const summary = page.locator('.ward-occupancy');
      const ward = await page.locator('#ward-filter').inputValue();
      const occupancy = { '4a': '16/32', '4b': '24/33', '3a': '6/15', hospice: '2/4' };
      if (occupancy[ward]) assert.equal(await summary.locator('strong').innerText(), occupancy[ward]);
      if (page.viewportSize().width >= 1280) {
        const count = await summary.boundingBox();
        assert.ok(position.x + position.width <= count.x, 'Occupancy follows the ward picker');
        assert.ok(Math.abs(count.y - position.y) < 15);
      }
      assert.deepEqual(await picker.boundingBox(), position);
      assert.ok(await picker.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    };
    await checkPicker();
    await page.locator('[data-ward="list"]').click();
    await checkPicker();
    for (const ward of ['3a', 'hospice']) {
      await page.locator('#ward-filter').selectOption(ward);
      await checkPicker();
    }
    await picker.fill(await page.locator('html').getAttribute('lang') === 'et' ? 'EMO' : 'Emergency');
    await page.locator('[data-search-select="ward-filter"] [data-choice-value="ed"]').click();
    await checkHeight(page);
    await checkPicker();
    await picker.fill('4a');
    await picker.press('Enter');
    assert.equal(await page.locator('#ward-filter').inputValue(), '4a');
    assert.equal(await page.locator('[data-ward="list"]').getAttribute('aria-pressed'), 'true');
    await checkPicker();
    await page.locator('[data-ward="calendar"]').click();
    await checkPicker();
    await page.locator('[data-ward="overview"]').click();
    await checkPicker();
    await page.locator('#ward-filter').selectOption('4b');
    assert.equal(await page.locator('[data-ward="map"]').getAttribute('aria-pressed'), 'true');
    await checkPicker();
    await page.locator('#ward-filter').selectOption('ed');
    await checkHeight(page);
  }
  const er = await signedIn('demo-mari', 'et', 1440);
  await checkHeight(er);
  async function temporaryBed(page, name, label) {
    const add = page.locator('[data-ed-add-bed]');
    assert.equal((await add.innerText()).trim(), label);
    await add.click();
    await page.locator('#ed-bed-area').selectOption('majors');
    await page.locator('#ed-bed-name').fill(name);
    await page.locator('button[form="ed-bed-form"]').click();
    const bed = page.locator('.ed-bay').filter({ has: page.locator('.ed-bay-label', { hasText: name || 'T1' }) });
    await bed.waitFor();
    assert.ok((await bed.innerText()).includes(label));
    assert.match(await page.locator('.ward-occupancy').innerText(), /6\/12/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    if (name) {
      await page.locator('#ed-filter-area').selectOption('majors');
      // The last occupied tile and the new bed fit together on a laptop screen.
      const moved = page.waitForResponse(response => response.url().endsWith('/update') && response.request().method() === 'POST');
      await page.locator('[data-ed-drop="M3"] [data-ed-drag]').dragTo(bed, { sourcePosition: { x: 8, y: 8 } });
      const result = await moved;
      assert.equal(result.status(), 200, result.ok() ? '' : await result.text());
      await bed.locator('[data-ed-visit]').waitFor();
      assert.equal(await bed.locator('[data-ed-remove-bed]').count(), 0);
      await page.locator('#ed-search').fill('no-match');
      assert.equal(await bed.locator('[data-ed-remove-bed]').count(), 0);
      await page.locator('#ed-search').fill(name);
      await bed.locator('[data-ed-visit]').click();
      await page.locator('#ed-bay-search').fill('M3');
      await page.locator('#ed-bay-search').press('Enter');
      assert.equal(await page.locator('#ed-bay').inputValue(), 'M3');
      await page.locator('button[form="ed-update-form"]').click();
      await page.locator('#ed-update-form').waitFor({ state: 'hidden' });
      await page.locator('#ed-search').fill('');
      await page.locator('#ed-filter-area').selectOption('');
      await page.locator('[data-ed-drop="M3"] [data-ed-drag]').waitFor();
    }
    await bed.locator('[data-ed-remove-bed]').click();
    await page.locator('button[form="ed-remove-bed-form"]').click();
    await bed.waitFor({ state: 'detached' });
    await page.locator('[data-ed-mode="list"]').click();
    await checkHeight(page);
  }
  await temporaryBed(er, 'LISA-1', 'Ajutine voodikoht');
  const nurse = await signedIn('demo-toomas', 'en', 390);
  await temporaryBed(nurse, '', 'Temporary bed');
  await nurse.close();
  const workspace = await (await er.request.get(url + '/api/ehr/workspace')).json();
  const patient = workspace.records.find(record => record.patient.location?.bay === 'M1');
  const question = 'Please assess for admission to internal medicine.';
  const sent = await er.request.post(url + '/api/ehr/referrals', { headers: { 'X-Demo-Role': 'clinician' }, data: {
    patientId: patient.patient.id, encounterId: patient.emergency[0].encounterId, targetType: 'specialty',
    targetId: 'internal-medicine', priority: 'Urgent', question,
  } });
  assert.equal(sent.status(), 200);
  const consultant = await signedIn('demo-siim', 'en', 820);
  await navigate(consultant, 'tasks');
  await consultant.getByText(question, { exact: false }).first().waitFor();
  await openBoard(consultant);
  assert.equal(await consultant.locator('[data-ed-add-bed]').count(), 0);
  await consultant.locator('.ed-list').getByText(patient.patient.name).waitFor();
  assert.equal(await consultant.locator('.ed-list [data-ed-ref]').count(), 10);
  for (const [user, language, width] of [['demo-andres', 'en', 1440], ['demo-rasmus', 'et', 390]]) {
    const page = await signedIn(user, language, width);
    await openBoard(page);
    const list = page.locator('.ed-list');
    assert.equal(await list.locator('[data-ed-ref]').count(), 11);
    assert.ok(!(await list.innerHTML()).includes(patient.patient.name));
    await page.locator('#ed-search').fill(patient.patient.name);
    assert.equal(await list.locator('tbody tr').count(), 0);
    await page.locator('#ed-search').fill('M1');
    assert.deepEqual(await page.locator('.ward-occupancy strong').allTextContents(), ['11', '6/11']);
    assert.equal(await list.locator('tbody tr').count(), 1);
    const visit = patient.emergency[0];
    assert.equal(await list.locator('.ed-triage.triage-yellow').count(), 1);
    assert.equal(await list.locator('.ed-complaint').innerText(), '—');
    const team = await list.locator('tbody td').nth(5).innerText();
    assert.ok(team.includes(visit.doctor) && team.includes(visit.nurse));
    assert.match(await list.locator('.ed-wait-cell').innerText(), /35 min/);
    if (language === 'et') {
      await page.locator('[data-ed-mode="rooms"]').click();
      const tile = page.locator('.ed-tile.triage-yellow');
      assert.equal(await tile.locator('[data-ed-visit]').count(), 0);
      assert.ok((await tile.innerText()).includes(visit.nurse));
      assert.match(await tile.locator('.ed-wait').innerText(), /35 min/);
    }
    await page.locator('.ed-patients [data-ed-ref]').click();
    const form = page.locator('#access-form');
    assert.ok(!(await form.innerHTML()).includes(patient.patient.name));
    assert.ok((await form.innerText()).includes('M1'));
    await form.locator('[value="consultation"]').check();
    await page.locator('button[form="access-form"]').click();
    await page.locator('#access-form').waitFor({ state: 'hidden' });
    const header = page.locator(`.header-patient[data-patient-context="${patient.patient.id}"]`);
    await header.waitFor();
    await navigate(page, 'ward');
    await page.locator('.ed-workspace').waitFor();
    const shortcut = page.locator(`#workarea-sidebar [data-patient="${patient.patient.id}"]`);
    if (!await shortcut.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    assert.equal(await shortcut.locator('.sidebar-text').textContent(), patient.patient.name);
    await shortcut.click();
    await header.waitFor();
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('ER list, rooms, consultation routing and chart access passed.');
});

// The public demo deliberately locks administrator settings. Use a disposable development site for the team configuration.
process.env.EHR_ENVIRONMENT = 'development';
await withEhrBrowser(async ({ browser, url }) => {
  const errors = [];
  const signedIn = signInFor(browser, url, errors);
  // Register another ambulance while the first nurse is still filling out the arrival.
  // An urgent team call also grants access, so it must follow the actual saved identity.
  const admin = await signedIn('demo-andres', 'en', 1440);
  const headers = { 'X-Demo-Role': 'clinician' };
  const setting = await admin.request.put(url + '/api/ehr/admin/settings/traumaTeamIds', { headers, data: { value: ['demo-indrek'] } });
  assert.equal(setting.status(), 200);
  await admin.close();
  const er = await signedIn('demo-mari', 'en', 390);
  const workspace = await (await er.request.get(url + '/api/ehr/workspace')).json();
  const triage = await signedIn('demo-ed-triage', 'et', 820);
  await triage.locator('[data-ed-arrival="arrived"]').click();
  await triage.locator('#ed-mode').selectOption('Ambulance');
  await triage.locator('#ed-letter-hospital').fill('Kiirabi A (demo)');
  await triage.locator('#ed-letter-treatment').fill('Veeniühendus');
  await triage.locator('#ed-sex').selectOption('Female');
  await triage.locator('#ed-age').fill('38');
  await triage.locator('#ed-complaint').fill('Trauma A');
  await triage.locator('[name="ed-flag"][value="Self-harm risk"]').check();
  await triage.locator('#ed-trauma').check();
  const other = await er.request.post(url + '/api/ehr/emergency/arrivals', { headers, data: {
    unknown: { name: 'Unknown man', sex: 'Male', age: 48 }, expected: false,
    time: workspace.now, arrivalMode: 'Ambulance', complaint: 'Trauma B', flags: [],
  } });
  assert.equal(other.status(), 200);
  const called = triage.waitForRequest(request => request.url().endsWith('/teamwork/messages') && request.method() === 'POST');
  const saved = triage.waitForResponse(response => response.url().endsWith('/emergency/arrivals'));
  await triage.locator('button[form="ed-arrival-form"]').click();
  const { registeredPatientId, records } = await (await saved).json();
  assert.ok(registeredPatientId);
  assert.equal((await called).postDataJSON().patientId, registeredPatientId);
  const arrival = records.find(row => row.patient.id === registeredPatientId).emergency[0];
  assert.equal(arrival.transferLetter.treatment, 'Veeniühendus');
  const row = triage.locator('.ed-list tr').filter({ hasText: 'Trauma A' });
  await row.locator('[data-ed-action="triage"]').click();
  await triage.locator('[name="ed-level"][value="2"]').check();
  await triage.locator('#ed-wristband').fill(registeredPatientId);
  for (const [component, option] of Object.entries({ eye: '0', verbal: '1', motor: '0' })) {
    await triage.locator('#ed-gcs-' + component).selectOption(option);
  }
  await triage.locator('button[form="ed-triage-form"]').click();
  await row.locator('[data-ed-visit]').first().click();
  assert.match(await triage.locator('#detail-dialog').innerText(), /14 · [^\n]*4 · [^\n]*4 · [^\n]*6/);
  await triage.locator('#detail-dialog .dialog-header .close-button').click();
  await row.locator('[data-ed-action="asq"]').click();
  await triage.locator('#pc-score-form[data-score="asq"]').waitFor();
  for (const id of ['wished', 'better', 'thoughts', 'tried']) await triage.locator('#pc-item-' + id).selectOption('0');
  const acuity = triage.locator('#pc-item-acute');
  assert.equal(await acuity.inputValue(), '0');
  await triage.locator('#pc-item-wished').selectOption('1');
  assert.equal(await acuity.inputValue(), '');
  assert.equal(await acuity.evaluate(select => select.querySelector('option[value="0"]').disabled), true);
  for (const id of ['wished', 'better', 'thoughts', 'tried', 'acute']) await triage.locator('#pc-item-' + id).selectOption(id === 'acute' ? '2' : '1');
  const scored = triage.waitForResponse(response => response.url().endsWith('/scores') && response.request().method() === 'POST');
  await triage.locator('button[form="pc-score-form"]').click();
  const assessed = (await (await scored).json()).records.find(item => item.patient.id === registeredPatientId).scores.at(-1);
  assert.deepEqual([assessed.scoreId, assessed.encounterId, assessed.total], ['asq', arrival.encounterId, 2]);
  await triage.close();
  assert.deepEqual(errors, []);
  console.log('Concurrent arrival, trauma call and ED screen passed.');
});
