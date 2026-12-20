// Order-entry context, explicit reuse review, recorded lifecycle and cancelled work visibility.
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoPassword } from '../server/ehr-security.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

const repository = fileURLToPath(new URL('../', import.meta.url));
const screenshots = path.join(repository, '.local-preview', 'order-context');
const errors = [];
await withEhrBrowser(async ({ browser, url }) => {
  await mkdir(screenshots, { recursive: true });
  async function person(userId, role = 'clinician') {
    const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(() => { if (!localStorage.getItem('ehis.language')) localStorage.setItem('ehis.language', 'en'); });
    const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message));
    const call = async (route, data, method = 'POST') => {
      const response = await page.request.fetch(url + '/api/ehr/' + route, { method, headers: { 'X-Demo-Role': role }, ...(data === undefined ? {} : { data }) });
      const body = await response.json(); assert.equal(response.status(), 200, route + ': ' + JSON.stringify(body)); return body;
    };
    await call('session', { userId, password: demoPassword });
    return { page, call };
  }
  const doctor = await person('demo-andres'), lab = await person('demo-anneli', 'laboratory'), nurse = await person('demo-jaana');
  const page = doctor.page, workspace = () => doctor.call('workspace', undefined, 'GET');
  await doctor.call('profile/lab-favorites', { favorites: [{ id: 'context-favourite', name: 'Kidney follow-up', testIds: ['creatinine'] }] }, 'PUT');
  let data = await doctor.call('orders', { patientId: 'DEMO-2048', testIds: ['crp'], timing: 'now', priority: 'routine', indication: 'Review source indication before reusing.' });
  const original = data.orders.at(-1), workId = `order:DEMO-2048:${original.id}`;
  await doctor.call('staff', { id: workId, patientId: 'DEMO-2048', role: 'laboratory', status: 'Collected' });
  await lab.call('staff', { id: workId, patientId: 'DEMO-2048', role: 'laboratory', status: 'Cancelled', reason: 'Sample unsuitable (haemolysed)' });
  const ecg = data.orderConfig.services.find(item => item.label === 'ECG');
  data = await doctor.call('service-orders', { patientId: 'DEMO-2048', encounterId: 'current', serviceId: ecg.id, priority: 'Routine', plannedAt: null, fields: { 'Mobility and transport needs': 'Independent' } });
  const service = data.serviceOrders.at(-1);
  await nurse.call(`service-orders/${service.id}/decline`, { expectedVersion: service.version, reason: 'Patient not available' });
  const question = 'Demo chest study for comparison.';
  data = await doctor.call('imaging-orders', { patientId: 'DEMO-2048', encounterId: 'current', modality: 'xr', region: 'chest', contrast: false, priority: 'Routine', question, scheduledAt: '2026-12-04T12:00:00+02:00' });
  const xray = data.imagingOrders.find(order => order.question === question);
  async function close(view = page) {
    const button = view.locator('dialog[open] .close-button');
    if (!await button.count()) return;
    await button.click();
    if (await view.locator('dialog[open] .dialog-error[data-validation]:visible').count()) await button.click();
  }
  async function navigate(view, selector) {
    await close(view);
    const target = view.locator(selector);
    if (!await target.isVisible()) await view.locator('[data-action="open-sidebar"]').click();
    await target.click();
  }
  async function chart() {
    await navigate(page, '.workarea-nav [data-care="patients"]');
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('#patient-search').fill('Maya Bennett');
    await page.locator('[data-patient="DEMO-2048"]').first().click();
    if (await page.locator('#access-form').count()) { await page.locator('[name="access-reason"][value="treatment"]').check(); await page.locator('button[form="access-form"]').click(); await page.locator('#access-form').waitFor({ state: 'hidden' }); }
    await page.locator('.care-nav [data-care="chart"]').click();
  }
  async function snapshot(view, name) {
    assert.equal(await view.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, name + ' fits the page');
    const fitsDialog = await view.locator('dialog[open]').evaluate(element => element.scrollWidth <= element.clientWidth + 1);
    if (!fitsDialog) {
      console.log(name + ' overflow: ' + JSON.stringify(await view.locator('dialog[open]').evaluate(dialog => [...dialog.querySelectorAll('*')].filter(element => element.getBoundingClientRect().right > dialog.getBoundingClientRect().right || element.getBoundingClientRect().width > dialog.clientWidth).slice(0, 20).map(element => ({ tag: element.tagName, class: element.className, id: element.id, clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, width: element.getBoundingClientRect().width })))));
      await view.screenshot({ path: path.join(screenshots, 'overflow.png') });
    }
    assert.equal(fitsDialog, true, name + ' fits the dialog');
    await view.screenshot({ path: path.join(screenshots, name + '.png'), animations: 'disabled' });
  }
  await page.goto(url + '/', { waitUntil: 'domcontentloaded' }); await page.locator('.user-menu').waitFor(); await chart();
  await clickChartControl(page.locator('[data-orders="new"]').first());
  assert.equal(await page.locator('[data-order-context]').count(), 0, 'Order dialogs no longer repeat the patient context');
  await page.locator('[data-order-saved="context-favourite"]').click();
  await page.locator('#draft-components').waitFor();
  assert.ok((await page.locator('[data-order-reuse]').innerText()).includes('Kidney follow-up'));
  const before = (await workspace()).orders.length;
  await page.locator('[data-action="confirm-order"]').click();
  await page.locator('#draft-error:not([hidden])').waitFor();
  assert.equal((await workspace()).orders.length, before, 'Reused order cannot be saved before explicit review');
  await page.locator('#order-reuse-reviewed').check();
  await page.locator('[data-action="confirm-order"]').click();
  await page.locator('#draft-components').waitFor({ state: 'hidden' });
  assert.equal((await workspace()).orders.length, before + 1);

  await clickChartControl(page.locator('[data-orders="list"]').first());
  assert.equal(await page.locator('#orders-open').inputValue(), 'all', 'Requester orders retain cancellations by default');
  const back = page.locator('#detail-dialog [data-action="dialog-back"]');
  await page.locator('#orders-kind').selectOption('laboratory');
  assert.equal(await back.count(), 0, 'Changing filters does not create a parent card');
  await page.locator(`[data-order-detail="laboratory|${original.id}"]`).click();
  await page.locator('#order-comment').fill('Unsubmitted comment');
  await page.locator(`[data-order-again="laboratory|${original.id}"]`).click();
  await back.click();
  assert.equal(await page.locator('#order-comment').inputValue(), 'Unsubmitted comment');
  await back.click();
  await page.locator('#detail-dialog .dialog-error[data-validation]:visible').first().waitFor();
  assert.equal(await page.locator('#order-comment').inputValue(), 'Unsubmitted comment');
  await back.click();
  assert.equal(await back.count(), 0);
  assert.equal(await page.locator('#orders-kind').inputValue(), 'laboratory');
  await page.locator('#orders-kind').selectOption('');
  await page.locator(`[data-order-detail="laboratory|${original.id}"]`).click();
  const lifecycle = page.locator('[data-order-lifecycle]');
  const text = await lifecycle.innerText();
  assert.ok(text.includes('Sample unsuitable (haemolysed)') && text.includes('Ward nurse'));
  assert.ok(text.includes('Not sent (demo)'), 'Linked notification status is explicit');
  assert.equal(await lifecycle.locator('li').filter({ hasText: 'Specimen received' }).count(), 0, 'Unrecorded transitions are not invented');
  await snapshot(page, 'cancelled-lab-requester');
  await page.locator(`[data-order-again="laboratory|${original.id}"]`).click();
  assert.ok((await page.locator('[data-order-reuse]').innerText()).includes(original.id));
  assert.equal(await page.locator('#draft-indication').inputValue(), original.indication);
  await snapshot(page, 'prior-order-review');
  await page.locator('#draft-timing').selectOption('tomorrow');
  await page.locator('#order-reuse-reviewed').check();
  const orderResponse = page.waitForResponse(response => response.url().endsWith('/api/ehr/orders') && response.request().method() === 'POST');
  await page.locator('[data-action="confirm-order"]').click();
  const scoped = await (await orderResponse).json();
  assert.equal(scoped.record.patient.id, original.patientId);
  assert(!scoped.records && scoped.orders.length && scoped.orders.every(item => item.patientId === original.patientId));
  await page.locator('#draft-components').waitFor({ state: 'hidden' });
  const copied = (await workspace()).orders.at(-1);
  assert.deepEqual(copied.reusedFrom, { kind: 'laboratory', id: original.id, label: original.label, at: original.createdAt, by: original.requester }, 'Saving clinical reuse keeps server-derived lineage');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.user-menu').waitFor();
  await chart();
  await clickChartControl(page.locator('[data-orders="list"]').first());
  await page.locator(`[data-order-detail="laboratory|${copied.id}"]`).click();
  assert.ok((await page.locator('[data-order-reuse-source]').innerText()).includes(original.id), 'Saved provenance remains visible after reload');
  await close();
  await clickChartControl(page.locator('[data-orders="list"]').first());
  await page.locator(`[data-order-detail="service|${service.id}"]`).click();
  assert.ok((await page.locator('[data-order-lifecycle]').innerText()).includes('Patient not available'));
  await close();

  await lab.page.goto(url + '/', { waitUntil: 'domcontentloaded' }); await lab.page.locator('.user-menu').waitFor();
  await lab.page.locator(`[data-staff-item="${workId}"]`).click();
  assert.ok((await lab.page.locator('[data-order-lifecycle]').innerText()).includes('Sample unsuitable (haemolysed)'));
  await snapshot(lab.page, 'cancelled-lab-executor');
  await close(lab.page);
  const renalData = await doctor.call('orders', { patientId: original.patientId, panelId: 'renal', timing: 'scheduled', scheduledAt: '2026-12-04T15:00:00+02:00', priority: 'routine' });
  const renal = renalData.orders.at(-1), renalWork = `order:${renal.patientId}:${renal.id}`;
  await doctor.call('staff', { id: renalWork, patientId: renal.patientId, role: 'laboratory', status: 'Collected' });
  await lab.call('staff', { id: renalWork, patientId: renal.patientId, role: 'laboratory', status: 'Specimen received' });
  await lab.page.reload();
  await lab.page.locator(`[data-staff-item="${renalWork}"]`).click();
  await lab.page.locator('[data-result-test="sodium"]').fill('138');
  await lab.page.locator('[data-result-disposition="potassium"]').selectOption('pending');
  await lab.page.locator('[data-result-disposition="urea"]').selectOption('notDone');
  await lab.page.locator('[data-lab-result="release"]').click();
  await lab.page.locator('.lab-result-detail .badge').filter({ hasText: 'Partially released' }).waitFor();
  await close(lab.page);
  for (const width of [768, 390]) {
    await lab.page.setViewportSize({ width, height: 900 });
    await lab.page.evaluate(() => localStorage.setItem('ehis.language', 'et'));
    await lab.page.reload();
    await lab.page.locator(`[data-staff-item="${renalWork}"]`).click();
    await lab.page.locator('.lab-result-detail .badge').filter({ hasText: 'Osaliselt kinnitatud' }).waitFor();
    assert.equal(await lab.page.locator('[data-result-disposition="potassium"]').inputValue(), 'pending');
    await close(lab.page);
  }
  await lab.page.locator(`[data-staff-item="${renalWork}"]`).click();
  await lab.page.locator('[data-result-test="potassium"]').fill('4,2');
  await lab.page.locator('[data-lab-result="amend"]').click();
  await lab.page.locator('.lab-result-detail').getByText('Kinnitatud', { exact: true }).waitFor();
  assert.equal((await workspace()).staffUpdates.find(item => item.id === renalWork).status, 'Released');

  const key = `imaging|${xray.id}`, detail = page.locator('.imaging-order-detail');
  const note = 'Additional comparison requested <demo> & review.';
  async function checkImagingOrder() {
    assert.ok((await detail.locator('.source-details').innerText()).includes(question));
    assert.equal(await detail.locator('#order-comment-form').getAttribute('data-id'), xray.id);
    assert.ok(await detail.locator('[data-order-lifecycle]').isVisible());
    assert.ok(await detail.locator(`[data-order-guide="${key}"]`).isVisible());
    assert.equal(await page.locator('dialog[open] [data-img-order]').count(), 0);
    for (const selector of [`[data-history="${xray.id}"]`, `[data-label-print="order|${key}"]`, `[data-order-again="${key}"]`, `[data-img-cancel="${xray.id}"]`, `[data-img-priority="${xray.id}"]`]) {
      assert.equal(await page.locator('dialog[open]').locator(selector).count(), 1, selector);
    }
  }
  await close();
  await page.locator(`.chart-pending [data-care-event="imaging-${xray.id}"]`).click();
  await checkImagingOrder();
  await page.locator('#img-new-priority').selectOption('Urgent');
  await page.locator('#order-comment').fill(note);
  await page.locator('#order-comment-form button').click();
  await detail.locator('.order-comments p').filter({ hasText: note }).waitFor();
  assert.equal(await page.locator('#img-new-priority').inputValue(), 'Urgent', 'Comment save preserves other edits');
  assert.equal(await page.locator('#order-comment').inputValue(), '');
  await detail.locator('[data-order-guide]').click();
  await back.click();
  await checkImagingOrder();
  assert.equal(await page.locator('#img-new-priority').inputValue(), 'Urgent', 'Returning from a guide preserves pending priority');
  await clickChartControl(page.locator(`[data-label-print="order|${key}"]`));
  assert.ok((await page.locator('.label-sticker').innerText()).includes(xray.id));
  await close();
  await page.locator('.care-nav [data-care="imaging"]').click();
  await page.locator(`[data-img-order="${xray.id}"]`).click();
  await checkImagingOrder();
  await close();
  await page.locator('.care-nav [data-care="chart"]').click();
  for (const language of ['en', 'et']) {
    await close(); await page.locator('.user-menu').click(); await page.locator('#profile-language').selectOption(language); await close();
    await clickChartControl(page.locator('[data-orders="list"]').first());
    await page.locator(`[data-order-detail="${key}"]`).click();
    await checkImagingOrder();
    assert.ok((await detail.locator('.order-comments').innerText()).includes(note));
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 850 });
      await snapshot(page, `imaging-order-${language}-${width}`);
    }
    await page.locator(`[data-order-again="${key}"]`).click();
    assert.equal(await page.locator('#img-question').inputValue(), question);
    assert.equal(await page.locator('#order-reuse-reviewed').isChecked(), false);
    await close();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await clickChartControl(page.locator('[data-orders="new"]').first());
      await snapshot(page, `new-order-${language}-${width}`);
      await page.locator('[data-order-saved="context-favourite"]').click();
      await snapshot(page, `reused-order-${language}-${width}`);
      await close();
    }
  }
  await nurse.page.goto(url + '/', { waitUntil: 'domcontentloaded' }); await nurse.page.locator('.user-menu').waitFor();
  await navigate(nurse.page, '.workarea-nav [data-care="tasks"]');
  await nurse.page.locator(`[data-service-open="${service.id}"]`).first().click();
  assert.ok((await nurse.page.locator('[data-order-lifecycle]').innerText()).includes('Patient not available'));
  await snapshot(nurse.page, 'declined-service-executor');
  await navigate(nurse.page, '.workarea-nav [data-care="patients"]');
  await clickChartControl(nurse.page.locator('[data-patient-scope="all"]'));
  await nurse.page.locator('[data-patient="DEMO-2048"]').first().click();
  await nurse.page.locator('.care-nav [data-care="imaging"]').click();
  await nurse.page.locator(`[data-img-order="${xray.id}"]`).click();
  assert.ok((await nurse.page.locator('.order-comments').innerText()).includes(note));
  assert.equal(await nurse.page.locator('dialog[open] :is([data-img-priority],[data-img-cancel],[data-order-again],[data-order-guide])').count(), 0);

  const radiologist = await person('demo-indrek', 'radiology'), rad = radiologist.page;
  const studyItem = `event:${xray.patientId}:imaging-${xray.id}`;
  await radiologist.call('staff', { id: studyItem, role: 'radiology', patientId: xray.patientId, status: 'In progress' });
  await rad.goto(url);
  await rad.locator(`[data-staff-item="${studyItem}"]`).click();
  assert.ok((await rad.locator('.order-comments').innerText()).includes(note));
  const findings = rad.locator('.rich-text-editor:has([data-img-section="findings"]) .rich-text-surface');
  await findings.fill('Unfinished demo report');
  await rad.locator('#order-comment').fill('Comparison noted.');
  await rad.locator('#order-comment-form button').click();
  await rad.locator('.order-comments p').filter({ hasText: 'Comparison noted.' }).waitFor();
  assert.equal(await findings.innerText(), 'Unfinished demo report', 'A reply preserves the report in progress');
  const thread = (await workspace()).orderComments.find(entry => entry.id === 'imaging:' + xray.id);
  assert.deepEqual(thread.comments.map(comment => comment.text), [note, 'Comparison noted.']);
  assert.deepEqual(errors, [], 'No order context browser errors');
  console.log('Order context/reuse/lifecycle: recorded facts, explicit review, exact notifications, requester/executor cancellations and English/Estonian desktop/mobile passed.');
});
