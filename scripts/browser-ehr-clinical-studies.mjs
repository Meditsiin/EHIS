// Clinical task review: real clinician/nurse/laboratory workflows in a disposable Estonian EHR.
import { createTestSite, removeTestSite, writeTestFinding } from './test-site.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { clickChartControl, selectSchedulingTime, schedulingTimeValues, selectStaff } from './browser-ehr-controls.mjs';
import { demoNow } from '../ehr/model.js';
import { formatDateTimeInput, parseDateInput } from '../ehr/date-input.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-clinical-ui-'));
await writeTestFinding(directory);
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: root, env: { ...process.env, EHR_PRIVATE_CATALOGUE_DIR: directory, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let output = '', browser;
const errors = [], results = [], maya = 'DEMO-2048';
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 15000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('error', reject);
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  async function staff(user) {
    const context = await browser.newContext({ locale: 'et-EE', timezoneId: 'Europe/Tallinn', viewport: process.env.EHR_UI_MOBILE === '1' ? { width: 390, height: 844 } : { width: 1440, height: 1000 } });
    await context.addInitScript(() => localStorage.setItem('ehis.language', 'et'));
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(`${user}: ${error.message}`));
    await page.goto(url + '/');
    await page.locator(`.signin-accounts [data-user="${user}"]`).click();
    await page.locator('#signin-submit').click();
    await page.locator('.user-menu').waitFor();
    return page;
  }
  const doctor = await staff('demo-andres'), nurse = await staff('demo-jaana'), lab = await staff('demo-anneli');
  const workspace = async page => (await page.request.get(url + '/api/ehr/workspace')).json();
  async function workarea(page, id) {
    await page.locator('.user-menu').waitFor();
    if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
    const opener = page.locator('[data-action="open-sidebar"]');
    if (await opener.isVisible()) await opener.click();
    await page.locator(`.workarea-nav [data-care="${id}"]`).click();
  }
  async function chart(page) {
    await workarea(page, 'patients');
    await page.locator('#patient-scope').selectOption('all');
    await page.locator(`[data-patient="${maya}"]`).first().click();
  }
  const care = (page, id) => page.locator(`.care-nav [data-care="${id}"]`).click();
  const close = page => page.locator('dialog[open] .dialog-header .close-button').click();
  async function check(ids, name, run) {
    if(process.env.EHR_UI_TASKS&&!ids.some(id=>process.env.EHR_UI_TASKS.split(',').includes(String(id))))return;
    try { await run(); results.push({ ids, name, ui: 'OK' }); process.stdout.write(name + ': PASS\n'); }
    catch (error) { results.push({ ids, name, ui: 'BLOCKED', error: error.message }); throw error; }
  }
  await chart(doctor);
  await care(doctor, 'lab');
  async function confirmCollection() {
    await nurse.locator('#collect-at').fill(formatDateTimeInput(demoNow.slice(0, 16), 'et'));
    await nurse.locator('[data-confirm-collect]').click();
    await nurse.locator('[data-confirm-collect]').waitFor({ state: 'hidden' });
  }
  let order, itemId;
  await check([44, 49], 'Doctor orders a renal panel with potassium marked cito', async () => {
    await doctor.locator('[data-order="renal"]').click();
    await doctor.locator('#draft-priority').selectOption('some');
    await doctor.locator('[data-cito-test="potassium"]').click();
    await doctor.locator('[data-action="confirm-order"]').click();
    await doctor.locator('#draft-components').waitFor({ state: 'hidden' });
    order = (await workspace(doctor)).orders.at(-1);
    assert.deepEqual(order.urgentTestIds, ['potassium']);
    itemId = `order:${maya}:${order.id}`;
  });
  await check([44, 51], 'Nurse prints the urgent specimen label and records collection', async () => {
    await nurse.reload();
    await nurse.locator(`[data-collect="${itemId}"]`).click();
    await nurse.locator('[data-label-print]').click();
    assert.match(await nurse.locator('.label-sticker').first().innerText(), /Kiire/);
    await close(nurse);
    await nurse.locator(`[data-collect="${itemId}"]`).click();
    await confirmCollection();
  });
  async function laboratoryItem() {
    await lab.reload();
    await lab.locator(`[data-staff-item="${itemId}"]`).click();
  }
  await check([50, 51], 'Laboratory receives the specimen, adds CRP to the same tube and starts processing', async () => {
    await laboratoryItem();
    await lab.locator('#staff-status').selectOption('Specimen received');
    await lab.locator('[data-action="save-staff"]').click();
    await laboratoryItem();
    await lab.locator('#order-addon-form [value="crp"]').check();
    await lab.locator('#order-addon-form button[type="submit"]').click();
    await lab.locator('#order-addon-form').waitFor({ state: 'hidden' });
    assert.equal((await workspace(doctor)).orders.find(row => row.id === order.id).addOns.length, 1);
    await laboratoryItem();
    await lab.locator('#staff-status').selectOption('In progress');
    await lab.locator('[data-action="save-staff"]').click();
  });
  await check([45, 57], 'Laboratory releases a critical result and records a phone call with read-back', async () => {
    await laboratoryItem();
    for (const [id, value] of Object.entries({ sodium: '138', potassium: '6,9', creatinine: '90', urea: '6', egfr: '75', crp: '4' })) await lab.locator(`[data-result-test="${id}"]`).fill(value);
    await lab.locator('[data-lab-result="release"]').click();
    await lab.locator('[data-lab-result="release"]').waitFor({ state: 'hidden' });
    await laboratoryItem();
    await lab.locator('[data-lab-call]').click();
    await lab.locator('#lab-call-recipient').fill('Valvearst Andres');
    await lab.locator('#lab-call-readback').check();
    await lab.locator('[data-lab-call-save]').click();
    await lab.locator('[data-lab-call-save]').waitFor({ state: 'hidden' });
    assert.equal((await workspace(doctor)).labResults.find(row => row.id === itemId).phoneCalls.at(-1).recipient, 'Valvearst Andres');
  });
  await check([45, 57], 'Doctor acknowledges the critical result from Tasks', async () => {
    await doctor.reload();
    await workarea(doctor, 'tasks');
    await doctor.locator(`[data-acknowledge="lab|${itemId}"]`).click();
    await doctor.locator('[data-acknowledge-confirm]').click();
    await doctor.locator('[data-acknowledge-confirm]').waitFor({ state: 'hidden' });
    assert.ok((await workspace(doctor)).acknowledgements.some(row => row.sourceId === itemId));
  });
  await check([55], 'Doctor orders bedside glucose; nurse rejects a wrong wristband then files a decimal result', async () => {
    await chart(doctor);
    await care(doctor, 'lab');
    await doctor.locator('[data-order="new"]').click();
    await doctor.locator('#order-search').fill('glüko');
    await doctor.locator('[data-order-test="pocglucose"]').check();
    await doctor.locator('[data-action="confirm-order"]').click();
    await doctor.locator('#draft-components').waitFor({ state: 'hidden' });
    const glucose = (await workspace(doctor)).orders.at(-1), id = `order:${maya}:${glucose.id}`;
    await nurse.reload();
    await nurse.locator(`[data-collect="${id}"]`).click();
    await nurse.locator('#poc-wristband').fill('DEMO-2051');
    await nurse.locator('#poc-value').fill('5,8');
    await nurse.locator('[data-poc-record]').click();
    await nurse.locator('#collect-error:not([hidden])').waitFor();
    assert.match(await nurse.locator('#collect-error').innerText(), /pael/i);
    await nurse.locator('#poc-wristband').fill(maya);
    await nurse.locator('[data-poc-record]').click();
    await nurse.locator('#poc-form').waitFor({ state: 'hidden' });
    assert.equal((await workspace(doctor)).labResults.find(row => row.orderId === glucose.id).values.pocglucose, 5.8);
  });
  async function newCatalogue(id, query) {
    await care(doctor, 'chart');
    await doctor.locator('[data-orders="new"]').click();
    await doctor.locator('#catalogue-search').fill(query);
    await doctor.locator(`[data-catalogue-item="${id}"]`).click();
  }
  await check([49], 'Doctor orders twice-daily weights; nurse records the first occurrence directly from Tasks', async () => {
    await newCatalogue('service:services-weight-monitor', 'kaal');
    assert.ok(await doctor.locator('#service-count').isHidden());
    await doctor.locator('#service-every').selectOption('12');
    await doctor.locator('#service-count').selectOption('6');
    assert.ok(await doctor.locator('#service-weekdays').isHidden());
    await doctor.locator('button[form="service-form"]').click();
    await doctor.locator('#service-form').waitFor({ state: 'hidden' });
    const weight = (await workspace(doctor)).serviceOrders.find(row => row.serviceId === 'services-weight-monitor');
    await nurse.reload();
    await nurse.locator(`.dose-chip[data-service-open="${weight.id}"][data-dose-patient="${maya}"]`).click();
    await nurse.locator('#service-measurement').fill('71,5');
    await nurse.locator('[data-service-action="measurement"]').click();
    await nurse.locator('#service-measurement').waitFor({ state: 'hidden' });
    assert.equal((await workspace(doctor)).records.find(row => row.patient.id === maya).patient.weightKg, 71.5);
  });
  await check([58], 'Doctor records explicit MRI safety answers; radiology sees them and answers the order thread', async () => {
    await newCatalogue('imaging:imaging-mr', 'MRI');
    const controls = doctor.locator('#img-prerequisites input[type="radio"][value="false"]');
    assert.ok(await controls.count() >= 5);
    assert.equal(await doctor.locator('#img-prerequisites input[type="radio"][required]:checked').count(), 0, 'Required safety answers start unanswered');
    for (const control of await controls.all()) await control.check();
    await doctor.locator('.rich-text-editor:has(#img-question) .rich-text-surface').fill('Peavalu põhjuse täpsustamine.');
    await doctor.locator('button[form="img-form"]').click();
    await doctor.locator('#img-form').waitFor({ state: 'hidden' });
    const imaging = (await workspace(doctor)).imagingOrders.at(-1), rad = await staff('demo-indrek');
    assert.ok(Object.values(imaging.fields).every(value => value === false), 'Explicit No answers remain false in the saved questionnaire');
    await rad.locator(`[data-staff-item="event:${maya}:imaging-${imaging.id}"]`).click();
    assert.match(await rad.locator('dialog').innerText(), /Südamestimulaator/);
    await rad.locator('#order-comment').fill('Ohutusküsimustik läbi vaadatud.');
    const saved = rad.waitForResponse(response => response.url().endsWith('/api/ehr/order-comments') && response.request().method() === 'POST');
    await rad.locator('#order-comment-form button').click();
    assert.equal((await saved).status(), 200);
    assert.ok((await workspace(doctor)).orderComments.find(row => row.id === `imaging:${imaging.id}`).comments.some(row => row.text === 'Ohutusküsimustik läbi vaadatud.'));
  });
  await check([54], 'Specialist approves each PET-CT specialty step from Tasks before radiology can schedule', async () => {
    await newCatalogue('imaging:imaging-pet-ct', 'PET-CT');
    await selectSchedulingTime(doctor, 'img-slot-time', '');
    await doctor.locator('.rich-text-editor:has(#img-question) .rich-text-surface').fill('Kasvaja staadiumi määramine.');
    await doctor.locator('button[form="img-form"]').click();
    await doctor.locator('#img-form').waitFor({ state: 'hidden' });
    const order = (await workspace(doctor)).imagingOrders.at(-1), specialist = await staff('demo-eleri');
    assert.equal(order.approvalState, 'Awaiting approval');
    for (let step = 0; step < 2; step++) {
      await workarea(specialist, 'tasks');
      await specialist.locator(`[data-img-order="${order.id}"]`).click();
      await specialist.locator('[data-img-approval="approve"]').click();
      await specialist.locator('[data-img-approval="approve"]').waitFor({ state: 'hidden' });
    }
    assert.equal((await workspace(doctor)).imagingOrders.find(row => row.id === order.id).approvalState, 'Approved');
  });
  await check([46, 147], 'Doctor queries external laboratory values and the national immunisation passport', async () => {
    await care(doctor, 'exchange');
    for (const type of ['tis-labs', 'imu-passport']) {
      await doctor.locator(`[data-ix-exchange="${type}"]`).click();
      await doctor.locator('button[form="ix-exchange-form"]').click();
      await doctor.locator('#ix-exchange-form').waitFor({ state: 'hidden' });
      if (await doctor.locator('dialog[open]').count()) await close(doctor);
    }
    const data = await workspace(doctor);
    assert.equal(data.records.find(row => row.patient.id === maya).observations.filter(row => row.external).length, 4);
    assert.ok(data.interop.rows.some(row => row.kind === 'immunisation' && row.source));
    assert.match(await doctor.locator('#workspace').innerText(), /Immuniseerimispass/);
  });
  await check([106, 107], 'Doctor activates a massive transfusion pack and stops its protocol', async () => {
    await care(doctor, 'medications');
    await doctor.locator('[data-mc="mtp"]').click();
    await doctor.locator('#mc-mtp-indication').fill('Traumajärgne verejooks (õppestsenaarium).');
    await doctor.locator('button[form="mc-mtp-form"]').click();
    await doctor.locator('#mc-mtp-form').waitFor({ state: 'hidden' });
    const record = (await workspace(doctor)).records.find(row => row.patient.id === maya), protocol = record.bloodProtocols.at(-1);
    assert.equal(record.bloodOrders.filter(row => row.mtpId === protocol.id).reduce((sum, row) => sum + row.units, 0), 9);
    await doctor.locator(`[data-mc-mtp="stop|${protocol.id}"]`).click();
    await doctor.locator('#mc-mtp-reason').fill('Verejooks kontrollitud.');
    await doctor.locator('button[form="mc-mtp-stop"]').click();
    await doctor.locator('#mc-mtp-stop').waitFor({ state: 'hidden' });
    assert.equal((await workspace(doctor)).records.find(row => row.patient.id === maya).bloodProtocols.at(-1).status, 'Stopped');
  });
  await check([147], 'A notifiable diagnosis offers a prefilled disease notification', async () => {
    await care(doctor, 'chart');
    await doctor.locator('[data-dx-new]').click();
    await doctor.locator('#dx-search').fill('A04.7');
    await doctor.locator('[data-dx-pick="A04.7"]').click();
    await doctor.locator('#dx-certainty').selectOption('Suspected');
    await doctor.locator('#dx-onset').fill('2026-12-03');
    await doctor.locator('button[form="dx-form"]').click();
    await doctor.locator('#dx-form').waitFor({ state: 'hidden' });
    await doctor.locator(`[data-io-notify="${maya}|A04.7"]`).click();
    assert.equal(await doctor.locator('#io-code').inputValue(), 'A04.7');
    assert.equal(await doctor.locator('#io-certainty').inputValue(), 'Suspected');
    assert.equal(parseDateInput(await doctor.locator('#io-onset').inputValue()), '2026-12-03');
    await doctor.locator('button[form="io-notify-form"]').click();
    await doctor.locator('#io-notify-form').waitFor({ state: 'hidden' });
    assert.ok((await workspace(doctor)).infectionOncology.rows.some(row => row.type === 'notification' && row.code === 'A04.7' && row.status === 'Accepted'));
  });
  await check([146], 'Infection specialist records MRSA isolation and nurse sees it in all three bed views', async () => {
    const specialist = await staff('demo-siim');
    await workarea(specialist, 'infection');
    await specialist.locator('[data-io-register=""]').click();
    await specialist.locator('#io-patient').selectOption(maya);
    await specialist.locator('#io-agent').selectOption('mrsa');
    await specialist.locator('#io-isolation').selectOption('Contact');
    await specialist.locator('button[form="io-register-form"]').click();
    await specialist.locator('#io-register-form').waitFor({ state: 'hidden' });
    await nurse.reload();
    await workarea(nurse, 'ward');
    assert.match(await nurse.locator('#workspace').innerText(), /MRSA/);
    await nurse.locator('[data-ward="overview"]').click();
    assert.match((await nurse.locator('.bed-chips').allTextContents()).join(' '), /MRSA/);
    await nurse.locator('[data-ward="calendar"]').click();
    assert.match(await nurse.locator('.bed-calendar').innerText(), /MRSA/);
  });
  await check([52], 'Pathologist selects SNOMED CT concepts, signs the report and opens the demo slide viewer', async () => {
    await care(doctor, 'lab');
    await doctor.locator('[data-order="new"]').click();
    await doctor.locator('#order-search').fill('histoloogia');
    await doctor.locator('[data-order-test="histology"]').check();
    await doctor.locator('[data-action="confirm-order"]').click();
    await doctor.locator('#draft-components').waitFor({ state: 'hidden' });
    order = (await workspace(doctor)).orders.at(-1);
    itemId = `order:${maya}:${order.id}`;
    await nurse.reload();
    await workarea(nurse, 'tasks');
    await nurse.locator(`[data-collect="${itemId}"]`).click();
    await confirmCollection();
    for (const status of ['Specimen received', 'In progress']) {
      await laboratoryItem();
      await lab.locator('#staff-status').selectOption(status);
      await lab.locator('[data-action="save-staff"]').click();
    }
    await laboratoryItem();
    for (const section of ['specimen', 'macroscopy', 'microscopy', 'conclusion']) await lab.locator(`.rich-text-editor:has([data-result-report="${section}"]) .rich-text-surface`).fill('Õppestsenaariumi histoloogiline kirjeldus.');
    const codes = await lab.locator('#result-snomed option').count();
    assert.ok(codes > 0);
    await lab.locator('#result-snomed').selectOption('000001');
    await lab.locator('[data-lab-result="release"]').click();
    await lab.locator('[data-lab-result="release"]').waitFor({ state: 'hidden' });
    await laboratoryItem();
    assert.match(await lab.locator('dialog').innerText(), /SNOMED CT: 000001/);
    await lab.locator('[data-pathology-slides]').click();
    assert.match(await lab.locator('dialog').innerText(), /skannitud preparaate ei salvestata/);
  });

  await check([47], 'Doctor supplies mandatory CT indication and reviews contrast renal/allergy context', async()=>{
    await doctor.reload();await chart(doctor);await newCatalogue('imaging:imaging-ct','CT');await doctor.locator('#img-region').selectOption('extremity');await doctor.locator('#img-contrast').check();const before=(await workspace(doctor)).imagingOrders.length;await doctor.locator('button[form="img-form"]').click();assert.equal(await doctor.locator('#img-form').isVisible(),true);assert.equal((await workspace(doctor)).imagingOrders.length,before);
    await doctor.locator('.rich-text-editor:has(#img-question) .rich-text-surface').fill('Alajäsemete arterite KT angiograafia: tugev valu ja puuduv pulss, isheemia kahtlus.');for(const input of await doctor.locator('#img-prerequisites [data-study-question]:not([type="radio"]), #img-prerequisites input[type="radio"][value="true"]').all()){if(await input.getAttribute('type')==='radio')await input.check();else await input.fill('Alajäseme isheemia kahtlus');}assert.match(await doctor.locator('dialog').innerText(),/eGFR/);await doctor.locator('button[form="img-form"]').click();await doctor.locator('#img-form').waitFor({state:'hidden'});const saved=(await workspace(doctor)).imagingOrders.at(-1);assert.equal(saved.region,'extremity');assert.equal(saved.contrast,true);assert.match(saved.question,/arterite/);
  });
  await check([48], 'Signed-in clinician opens the same accession with report beside demo PACS image',async()=>{
    await care(doctor,'imaging');await doctor.locator('[data-img-view]').first().click();await doctor.locator('dialog .field-grid .imaging-viewer').waitFor();assert.equal(await doctor.locator('dialog .field-grid > section').count(),1);assert.ok((await doctor.locator('dialog .field-grid > section').innerText()).length>40);assert.ok(await doctor.locator('dialog .imaging-viewer svg').count());await close(doctor);
  });
  let preop, rejectedId;
  await check([53], 'Pre-visit appointment and blood order print a barcode that opens its exact order',async()=>{
    await workarea(doctor,'schedule');await doctor.locator('#op-by').selectOption('doctor');await selectStaff(doctor, 'op-id', 'demo-siim');await doctor.locator('[data-op-open="book"]').click();await doctor.locator('#op-patient').selectOption(maya);await doctor.locator('#op-booking-day').fill('2026-12-07');await doctor.locator('#op-booking-day').press('Tab');await selectSchedulingTime(doctor, 'op-slot', (await schedulingTimeValues(doctor, 'op-slot')).find(value=>value.startsWith('TPL-SAM-IM|2026-12-07T06:00')));await doctor.locator('#op-type').selectOption('Outpatient visit');await doctor.locator('#op-reason').fill('Operatsioonieelne ambulatoorne visiit; vereanalüüsid enne visiiti');await doctor.locator('button[form="op-book-form"]').click();await doctor.locator('#op-book-form').waitFor({state:'hidden'});
    await chart(doctor);await care(doctor,'lab');await doctor.locator('[data-order="fbc"]').click();await doctor.locator('[data-action="confirm-order"]').click();await doctor.locator('#draft-components').waitFor({state:'hidden'});preop=(await workspace(doctor)).orders.at(-1);rejectedId=`order:${maya}:${preop.id}`;await care(doctor,'chart');await clickChartControl(doctor.locator('[data-orders="list"]'));await doctor.locator(`[data-order-detail="laboratory|${preop.id}"]`).click();await doctor.locator('[data-label-print]').click();assert.ok(await doctor.locator('.label-sticker svg').count());await doctor.evaluate(()=>{window.printed=0;window.print=()=>window.printed++;});await doctor.locator('[data-print-dialog]').click();assert.equal(await doctor.evaluate(()=>window.printed),1);await close(doctor);await clickChartControl(doctor.locator('[data-orders="list"]'));await doctor.locator('[data-scan-open]').click();await doctor.locator('#scan-code').fill(preop.id);await doctor.locator('button[form="scan-form"]').click();await doctor.locator('#scan-form').waitFor({state:'hidden'});assert.equal(await doctor.locator(`[data-label-print^="specimen|${preop.id}"]`).count(),1);await close(doctor);
  });
  await check([53,56], 'Hemolysed tube triggers distinguishable recollection; its replacement result notifies requester',async()=>{
    await nurse.reload();await workarea(nurse,'tasks');await nurse.locator(`[data-collect="${rejectedId}"]`).click();await confirmCollection();await lab.reload();await lab.locator(`[data-staff-item="${rejectedId}"]`).click();await lab.locator('#staff-status').selectOption('Cancelled');await lab.locator('#staff-reason').selectOption('Sample unsuitable (haemolysed)');await lab.locator('[data-action="save-staff"]').click();await lab.locator('#detail-dialog:not([aria-busy]) #staff-status').waitFor();assert.equal(await lab.locator('#staff-status').inputValue(),'Cancelled');await close(lab);const data=await workspace(doctor),replacement=data.orders.find(row=>row.repeatOf===preop.id);assert.ok(replacement);assert.equal(data.orders.find(row=>row.id===preop.id).status,'cancelled');const replacementId=`order:${maya}:${replacement.id}`;
    await nurse.reload();await workarea(nurse,'tasks');assert.match(await nurse.locator('#workspace').innerText(),/hemolüüs/i);await nurse.locator(`[data-collect="${replacementId}"]`).click();await confirmCollection();
    for(const status of ['Specimen received','In progress']){await lab.reload();await lab.locator(`[data-staff-item="${replacementId}"]`).click();await lab.locator('#staff-status').selectOption(status);await lab.locator('[data-action="save-staff"]').click();await lab.locator('#detail-dialog:not([aria-busy]) #staff-status').waitFor();assert.equal(await lab.locator('#staff-status').inputValue(),status);await close(lab);}await lab.reload();await lab.locator(`[data-staff-item="${replacementId}"]`).click();const values={hb:'130',wbc:'7',plt:'240',rbc:'4,4',hct:'40',mcv:'90',mch:'30',mchc:'330',rdw:'13',neut:'4',lymph:'2',mono:'0,5',eos:'0,1',baso:'0,02'};for(const input of await lab.locator('[data-result-test]').all())await input.fill(values[await input.getAttribute('data-result-test')]||'1');await lab.locator('[data-lab-result="release"]').click();await lab.locator('[data-lab-result="release"]').waitFor({state:'hidden'});const final=await workspace(doctor);assert.ok(final.labResults.some(row=>row.orderId===replacement.id&&row.status==='Released'));assert.ok(!final.labResults.some(row=>row.orderId===preop.id&&row.status==='Released'));await doctor.reload();await workarea(doctor,'tasks');await doctor.locator(`[data-acknowledge="lab|${replacementId}"]`).click();await doctor.locator('[data-acknowledge-confirm]').click();await doctor.locator('[data-acknowledge-confirm]').waitFor({state:'hidden'});assert.ok((await workspace(doctor)).acknowledgements.some(row=>row.sourceId===replacementId));
  });
  assert.deepEqual(errors, [], 'No script errors during the clinical UI playthrough');
} finally {
  const destination = path.join(root, '.local-data', 'clinical-review');
  await mkdir(destination, { recursive: true });
  await writeFile(path.join(destination, process.env.EHR_UI_MOBILE === '1' ? 'ui-results-C-mobile.json' : 'ui-results-C.json'), JSON.stringify({ results, errors }, null, 2));
  if (server.exitCode === null && server.signalCode === null) { const exited = once(server, 'exit'); server.kill('SIGKILL'); await exited; }
  await browser?.close();
  assert.equal(path.dirname(directory), path.resolve(tmpdir()));
  await removeTestSite(directory);
}
