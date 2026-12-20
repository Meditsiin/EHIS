import { selectOnlyChoice, openAdminView, clickChartControl } from './browser-ehr-controls.mjs';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoPassword } from '../server/ehr-security.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const artifacts = path.join(root, 'artifacts');
await mkdir(artifacts, { recursive: true });
await withEhrBrowser(async ({ browser, url }) => {
  const errors = [], patientId = 'DEMO-2048', roleId = 'field-document-monitor';
  async function person(userId, language = 'en', mobile = false) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 } });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    const response = await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } });
    assert.equal(response.status(), 200, await response.text());
    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor();
    return page;
  }
  async function request(page, route, data, method = 'POST') {
    const response = await page.request.fetch(url + '/api/ehr' + route, { method, data, headers: { 'X-Demo-Role': 'clinician' } });
    assert.equal(response.status(), 200, await response.text());
    return response.json();
  }
  async function navigation(page, selector) {
    const target = page.locator(selector);
    if (!await target.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await target.click();
  }
  async function adminTab(page, tab) {
    await navigation(page, '[data-action="administration"]');
    await openAdminView(page, tab);
  }
  async function submit(page, form) {
    await page.locator(`button[form="${form}"], #${form} button[type="submit"]`).first().click();
    await page.locator(`#${form}`).waitFor({ state: 'hidden' });
  }
  async function chart(page) {
    await navigation(page, '.workarea-nav [data-care="patients"]');
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator(`[data-patient="${patientId}"]`).first().click();
    if (await page.locator('#access-form').count()) {
      await page.locator('[name="access-reason"][value="treatment"]').check();
      await submit(page, 'access-form');
    }
  }
  const admin = await person('demo-andres');
  const original = (await request(admin, '/workspace', undefined, 'GET')).records.find(record => record.patient.id === patientId).patient;
  await request(admin, `/patients/${patientId}/details/contact`, { value: { ...original.contact, phone: '+37255550001', email: 'before@example.test' } }, 'PUT');
  for (const [kind, body] of [['clinical', 'Hidden clinical note policy token'], ['nursing', 'Visible nursing note policy token']]) await request(admin, '/notes', { patientId, encounterId: 'current', kind, body });
  await adminTab(admin, 'roles');
  await admin.locator('[data-role-edit=""]').click();
  await admin.locator('#role-id').fill(roleId);
  await admin.locator('#role-label').fill('Field and document monitor');
  await admin.locator('#role-based').selectOption('student');
  await admin.locator('[name="role-right"][value="breakGlass"]').check();
  await admin.locator('[name="role-right"][value="editPatient"]').check();
  await admin.locator('[name="role-right"][value="recordContacts"]').check();
  for (const property of ['fieldAccess', 'documentAccess']) await admin.locator(`details:has([data-role-access="${property}"]) > summary`).click();
  const policies = { fieldAccess: { personalCode: 'none', 'contact.phone': 'read', 'contact.email': 'write' }, documentAccess: { clinical: 'none', nursing: 'read' } };
  for (const [property, values] of Object.entries(policies)) for (const [key, level] of Object.entries(values)) await admin.locator(`[data-role-access="${property}"][data-access-key="${key}"]`).selectOption(level);
  await admin.screenshot({ path: path.join(artifacts, 'ehr-data-access-role-en-desktop.png'), fullPage: false });
  await submit(admin, 'role-form');
  const savedRole = (await request(admin, '/workspace', undefined, 'GET')).roles.find(role => role.id === roleId);
  for (const [property, values] of Object.entries(policies)) for (const [key, level] of Object.entries(values)) assert.equal(savedRole[property][key], level);
  await adminTab(admin, 'staff');
  await admin.locator('#admin-user-search').fill('demo-kai');
  await admin.locator('[data-admin-user="demo-kai"]').click();
  await admin.locator('[data-admin-edit="access:roles"]').click();
  await selectOnlyChoice(admin, 'admin-field-value', roleId);
  assert.equal(await admin.locator('#admin-field-value').inputValue(), roleId);
  await admin.locator('#admin-field-form [type="submit"]').click();
  await admin.locator('#admin-field-form').waitFor({ state: 'hidden' });
  console.log('PASS role editor saves granular policies and Staff assigns the role');

  for (const language of ['en', 'et']) {
    const mobile = language === 'et', page = await person('demo-kai', language, mobile);
    await chart(page);
    await page.locator('[data-action="patient-details"]').first().click();
    assert.equal(await page.locator('[data-edit-detail="phone"]').count(), 0);
    assert.equal(await page.locator('[data-edit-detail="email"]').count(), 1);
    assert.ok(!(await page.locator('body').innerText()).includes(original.personalCode));
    assert.match(await page.locator('.patient-details').innerText(), language === 'et' ? /Piiratud/ : /Restricted/);
    assert.ok((await page.locator('.patient-details').innerText()).includes('+37255550001'));
    await page.locator('[data-edit-detail="email"]').click();
    await page.locator('#detail-email').fill(`${language}@example.test`);
    await submit(page, 'detail-form');
    const patient = (await request(page, '/workspace', undefined, 'GET')).records.find(record => record.patient.id === patientId).patient;
    assert.equal(patient.contact.email, `${language}@example.test`);
    assert.equal(patient.contact.phone, '+37255550001', 'Partial contact edit preserves a read-only sibling');
    await page.screenshot({ path: path.join(artifacts, `ehr-data-access-fields-${language}-${mobile ? 'mobile' : 'desktop'}.png`), fullPage: false });
    await page.locator('dialog[open] [data-action="close-dialog"]').last().click();
    await page.locator('.care-nav [data-care="documentation"]').click();
    await page.locator('[data-action="document-filters"]').click();
    await page.locator('#document-kind').selectOption('all');
    await page.locator('#document-encounter').selectOption('all');
    assert.equal(await page.locator('#document-kind option[value="clinical"]').count(), 0);
    assert.equal(await page.locator('#document-kind option[value="nursing"]').count(), 1);
    assert.ok(!(await page.locator('#document-list').innerText()).includes('Hidden clinical note policy token'));
    const nursing = page.locator('.document-entry').filter({ hasText: 'Visible nursing note policy token' });
    await nursing.locator('[data-note]').click();
    assert.equal(await page.locator('[data-edit-note], [data-sign-note], [data-note-addendum], [data-note-move]').count(), 0);
    await page.locator('dialog[open] .close-button').click();
    await page.locator('[data-action="new-document"]').click();
    assert.equal(await page.locator('#note-kind option[value="clinical"], #note-kind option[value="nursing"]').count(), 0);
    assert.ok(await page.locator('#note-kind option').count());
    await page.locator('dialog[open] .close-button').click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    console.log(`PASS ${language.toUpperCase()} ${mobile ? 'mobile' : 'desktop'} field and note controls`);
    await page.context().close();
  }
  const estonianAdmin = await person('demo-andres', 'et', true);
  await adminTab(estonianAdmin, 'roles');
  await estonianAdmin.locator(`[data-role-edit="${roleId}"]`).click();
  for (const property of ['fieldAccess', 'documentAccess']) await estonianAdmin.locator(`details:has([data-role-access="${property}"]) > summary`).click();
  assert.match(await estonianAdmin.locator('#role-form').innerText(), /Patsiendi andmeväljade õigused/);
  await estonianAdmin.screenshot({ path: path.join(artifacts, 'ehr-data-access-role-et-mobile.png'), fullPage: false });
  const { id, rightsVersion, ...lockedRole } = savedRole;
  await request(admin, `/admin/roles/${roleId}`, { ...lockedRole, permissions: lockedRole.permissions.filter(right => !['editPatient', 'recordContacts'].includes(right)), documentAccess: Object.fromEntries(Object.keys(savedRole.documentAccess).map(key => [key, 'none'])) }, 'PUT');
  const hidden = await person('demo-kai', 'et', true);
  await chart(hidden);
  await hidden.locator('[data-action="patient-details"]').first().click();
  assert.equal(await hidden.locator('[data-edit-detail]').count(), 0, 'A field setting alone cannot enable patient editing');
  await hidden.locator('dialog[open] .close-button').click();
  await hidden.locator('.care-nav [data-care="documentation"]').click();
  assert.equal(await hidden.locator('[data-action="new-document"]').count(), 0);
  await hidden.getByText('Sinu rollid ei luba juurdepääsu ühelegi kliinilise märkme liigile.', { exact: true }).waitFor();
  await hidden.screenshot({ path: path.join(artifacts, 'ehr-data-access-notes-none-et-mobile.png'), fullPage: false });
  await hidden.context().close();
  await request(admin, `/patients/${patientId}/details/contacts`, { value: [
    { name: 'Fictional former partner', role: 'Contact person', relation: 'Former partner', information: 'No' },
    { name: 'Fictional parent', role: 'Contact person', relation: 'Parent', information: 'Yes' },
  ] }, 'PUT');
  for (const language of ['en', 'et']) {
    const page = await person('demo-jaana', language, language === 'et');
    await chart(page);
    await page.locator('[data-action="patient-details"]').first().click();
    await page.locator('.patient-details [data-security-action="told"]').click();
    await page.locator('[data-told-name="Fictional former partner"]').click();
    assert.equal(await page.locator('#told-basis').inputValue(), 'Declined');
    assert.ok(await page.locator('#told-warning').isVisible());
    await page.locator('[data-told-name="Fictional parent"]').click();
    assert.equal(await page.locator('#told-basis').inputValue(), '', 'Require an explicit basis when changing caller');
    assert.ok(await page.locator('#told-warning').isHidden());
    await page.locator('#told-recipient').fill('Fictional Former-Partner');
    assert.equal(await page.locator('#told-basis').inputValue(), 'Declined');
    const occurred = await page.locator('#told-time');
    await occurred.fill('2026-12-03T13:15');
    await page.locator('#told-detail').fill('No information confirmed.');
    const saved = page.waitForResponse(response => response.url().endsWith('/disclosure') && response.request().method() === 'POST');
    await submit(page, 'told-form');
    const response = await saved;
    assert.equal(response.request().postDataJSON().occurredAt, '2026-12-03T13:15');
    const { id } = await response.json();
    assert.match(id, /^ACC-/);
    const feedback = await page.locator('[data-feedback]').innerText();
    assert.ok(feedback.includes(id));
    assert.match(feedback, language === 'et' ? /Keeldumine/ : /Refusal/);
    await page.context().close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS EN/ET desktop/mobile role field and clinical-note permissions: saved configuration, masked identity, read-only phone, partial email update, hidden clinical notes, read-only nursing notes and filtered composer');
});
