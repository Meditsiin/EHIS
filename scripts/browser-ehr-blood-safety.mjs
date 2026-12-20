import assert from 'node:assert/strict';
import { demoNow } from '../ehr/model.js';
import { demoPassword } from '../server/ehr-security.mjs';
import { findPatient, clickChartControl } from './browser-ehr-controls.mjs';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';

const patientId = 'DEMO-2048';
const time = new Date(Date.parse(demoNow) - 60_000).toISOString();
const [incompatible, reserved] = ['EE27-0020001', 'EE27-0020002'];
process.env.EHR_ENVIRONMENT = 'development';
process.env.EHR_CATALOGUES = 'sample';

await withEhrBrowser(async ({ browser, url }) => {
  const api = url + '/api/ehr';
  async function staff(userId, language, width) {
    const context = await browser.newContext({ timezoneId: 'Europe/Tallinn', viewport: { width, height: 900 } });
    await context.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    const login = await page.request.post(api + '/session', { data: { userId, password: demoPassword } });
    assert.equal(login.status(), 200);
    return page;
  }
  async function post(page, route, data, role = 'clinician') {
    const response = await page.request.post(api + route, { data, headers: { 'X-Demo-Role': role } });
    if (!response.ok()) assert.fail(`${route} returned ${response.status()}: ${await response.text()}`);
    const payload = await response.json();
    return payload.records.find(record => record.patient.id === patientId);
  }
  function blood(page, order, action, data) {
    return post(page, '/blood-orders/' + order.id + '/' + action, { ...data, expectedVersion: order.version || 1 }, 'laboratory');
  }
  const doctor = await staff('demo-andres', 'en', 1440);
  const lab = await staff('demo-anneli', 'et', 390);
  const nurse = await staff('demo-jaana', 'en', 1440);
  const encounterId = 'current';
  const ordered = await post(doctor, '/blood-orders', { patientId, encounterId, productId: 'rbc', units: 1, urgency: 'Emergency',
    attributes: [], neededAt: demoNow, operationId: null, indication: 'Fictional emergency blood test' });
  let emergency = ordered.bloodOrders.at(-1);
  emergency = (await blood(lab, emergency, 'emergency-release', { unitNumber: incompatible, group: 'O-', expiry: '2026-12-20', time, receivedById: 'demo-jaana' })).bloodOrders.at(-1);
  await blood(lab, emergency, 'retro-crossmatch', { unitNumber: incompatible, result: 'Incompatible' });
  const mtp = await post(doctor, '/blood-orders/mtp', { patientId, encounterId, ratio: { rbc: 2, plasma: 0, platelets: 0 }, indication: 'Fictional stopped pack test' });
  const protocol = mtp.bloodProtocols.at(-1);
  const pack = mtp.bloodOrders.find(order => order.mtpId === protocol.id);
  await blood(lab, pack, 'crossmatch', { unitNumber: reserved, group: 'O-', expiry: '2026-12-20', result: 'Compatible' });
  await post(doctor, '/blood-orders/mtp/' + protocol.id + '/stop', { reason: 'Fictional bleeding resolved' });

  const row = (page, order) => page.locator(`[data-mc-blood="${order.id}"]`);
  const action = (page, name) => page.locator(`#detail-dialog [data-mc-blood-panel="${name}"]`);
  async function save(page, order, name) {
    const response = page.waitForResponse(item => item.url().endsWith(`/blood-orders/${order.id}/${name}`) && item.request().method() === 'POST');
    await page.locator('#mc-blood-action button[type="submit"]').click();
    const saved = await response;
    if (!saved.ok()) assert.fail(`${name} returned ${saved.status()}: ${await saved.text()}`);
    const record = (await saved.json()).records.find(item => item.patient.id === patientId);
    return record.bloodOrders.find(item => item.id === order.id);
  }

  await nurse.goto(url);
  await nurse.locator('.user-menu').waitFor();
  await clickChartControl(nurse.locator('.workarea-nav [data-care="patients"]'));
  await findPatient(nurse, patientId);
  await clickChartControl(nurse.locator('.care-nav [data-care="medications"]'));
  await row(nurse, emergency).click();
  await nurse.getByText('The unit is not crossmatch compatible.').waitFor();
  assert.equal(await action(nurse, 'emergency').count(), 0);
  assert.equal(await action(nurse, 'start').count(), 0);
  await action(nurse, 'return').click();
  await nurse.locator('#mc-blood-reason').fill('Incompatible result before start');
  assert.equal((await save(nurse, emergency, 'return')).unitsIssued[0].status, 'Returned');

  const prebooked = await post(doctor, '/blood-orders', { patientId, encounterId, productId: 'rbc', units: 2, urgency: 'Routine',
    attributes: [], neededAt: new Date(Date.parse(demoNow) + 3600000).toISOString(), operationId: null, indication: 'Fictional compatible unit reserve' });
  const planned = prebooked.bloodOrders.at(-1);
  await blood(lab, planned, 'crossmatch', { unitNumber: 'EE27-0020003', group: 'O-', expiry: '2026-12-20', result: 'Compatible' });
  await lab.goto(url);
  await lab.locator('.user-menu').waitFor();
  assert.equal(await lab.locator('.critical-banner [data-io-lab-tab="blood"]').count(), 0, 'No preparation alert for a stopped pack');
  const bank = lab.locator('[data-io-lab-tab="blood"][aria-pressed]');
  assert.ok((await bank.boundingBox()).y < 900, 'Blood bank navigation above the worklist');
  await bank.click();
  assert.equal(await lab.locator('#staff-lab-route').count(), 0, 'The worksheet does not push the blood bank below the fold');
  for (const [order, unit, reason] of [[pack, reserved, 'Stopped protocol'], [emergency, incompatible, 'Ward returned unused']]) {
    await row(lab, order).click();
    if (order.id === pack.id) await lab.getByText('Massiivse transfusiooni protokoll on lõpetatud.').waitFor();
    for (const name of ['crossmatch', 'issue', 'emergency-release']) assert.equal(await action(lab, name).count(), 0, name);
    await action(lab, 'release').click();
    assert.equal(await lab.locator('#mc-unit').inputValue(), unit);
    await lab.locator('#mc-blood-reason').fill(reason);
    assert.equal((await save(lab, order, 'release')).unitsIssued[0].status, 'Released to stock');
    await lab.locator('#detail-dialog tr').filter({ hasText: unit }).getByText(reason, { exact: false }).waitFor();
    await lab.locator('#detail-dialog .dialog-header .close-button').click();
  }
  await row(lab, planned).click();
  await action(lab, 'crossmatch').click();
  await lab.locator('#mc-xm-number').fill('EE27-0020004');
  await lab.locator('#mc-xm-group').selectOption('O-');
  const expiry = lab.locator('#mc-xm-expiry');
  await expiry.fill((await expiry.getAttribute('type')) === 'date' ? '2026-12-20' : '20.12.2026');
  await lab.locator('#mc-xm-result').selectOption('Compatible');
  const matched = await save(lab, planned, 'crossmatch');
  assert.deepEqual(matched.unitsIssued.map(unit => unit.status), ['Crossmatched', 'Crossmatched']);
  await lab.locator('#detail-dialog tr').filter({ hasText: 'EE27-0020004' }).waitFor();
  assert.equal(await lab.locator('#mc-blood-action').count(), 0, 'Completing the reserve does not open issue');
  await action(lab, 'issue').click();
  assert.equal(await lab.locator('[name="mc-issue-unit"]:checked').count(), 0);
  assert.equal(await lab.locator('#mc-issue-received').inputValue(), '');
  await lab.locator('[name="mc-issue-unit"]').first().check();
  await lab.locator('#mc-issue-received-search').fill('Jaana');
  await lab.locator('#mc-issue-received-search').press('Enter');
  const issued = await save(lab, planned, 'issue');
  assert.deepEqual(issued.unitsIssued.map(unit => unit.status), ['Issued', 'Crossmatched']);
  assert.equal(issued.unitsIssued[0].issue.receivedById, 'demo-jaana');
  console.log('Edge blood safety passed in English desktop and Estonian mobile.');
}, { startupTimeout: 180_000 });
