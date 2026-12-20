// Clinical task review: real clinician/nurse/laboratory workflows in a disposable Estonian EHR.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { findPatient, clickChartControl, selectSchedulingTime, schedulingTimeValues, selectStaff, openAdminView } from './browser-ehr-controls.mjs';
import { translate } from '../ehr/i18n.js';
const language = process.env.EHR_UI_LANGUAGE || 'en', tr = key => translate(language, key);
const rx = key => new RegExp(tr(key).replace(/[.*+?^${}()|[\]\\]/g, value => '\\' + value));

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-teamwork-ui-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: root, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let output = '', browser, completed = false;
let actions = 0;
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
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(`${user}: ${error.message}`));
    await page.goto(url + '/');
    await page.locator(`.signin-accounts [data-user="${user}"]`).click();
    await page.locator('#signin-submit').click();
    await page.locator('.user-menu').waitFor();
    return page;
  }
  const doctor = await staff('demo-andres'), nurse = await staff('demo-jaana'), next = await staff('demo-eleri'), substitute = await staff('demo-siim'), pharmacy = await staff('demo-apteek');
  // Count driver actions rather than low-level DOM events for reproducible playthrough evidence.
  for (const [object, methods] of [[doctor.locator('body'), ['click', 'fill', 'selectOption', 'check', 'uncheck', 'setInputFiles']], [doctor, ['reload', 'goto']], [doctor.keyboard, ['press']]]) {
    const prototype = Object.getPrototypeOf(object);
    for (const method of methods) { const original = prototype[method]; prototype[method] = async function (...args) { actions++; return original.apply(this, args); }; }
  }
  const workspace = async page => (await page.request.get(url + '/api/ehr/workspace')).json();
  async function workarea(page, id) {
    await page.locator('.user-menu').waitFor();
    if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
    const opener = page.locator('[data-action="open-sidebar"]');
    if (await opener.isVisible()) await opener.click();
    await page.locator(`.workarea-nav [data-care="${id}"]`).click();
  }
  async function chart(page, patientId = maya) {
    await page.reload(); await page.locator('.user-menu').waitFor();
    await workarea(page, 'patients');
    await findPatient(page, patientId);
    if (await page.locator('#access-form').count()) { await page.locator('[name="access-reason"][value="treatment"]').check(); await submit(page, 'access-form'); await page.locator('.care-nav').waitFor(); }
  }
  const care = (page, id) => page.locator(`.care-nav [data-care="${id}"]`).click();
  const close = async page => { if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape'); };
  async function check(ids, name, run) {
    if (process.env.EHR_UI_TASKS && !ids.some(id => process.env.EHR_UI_TASKS.split(',').includes(String(id)))) return;
    const before = actions;
    try { await run(); results.push({ ids, name, ui: 'OK', actions: actions - before }); process.stdout.write(name + ': PASS\n'); }
    catch (error) { console.error(name+': '+error.message); for (const [label, page] of Object.entries({ doctor, nurse, next })) console.error(label + ': ' + (await page.locator('dialog[open]').count() ? await page.locator('dialog[open]').innerText() : 'No dialog')); console.error('WORKSPACE: ' + (await nurse.locator('#workspace').innerText()).slice(0,3500)); await nurse.screenshot({path: path.join(root,'.local-data/clinical-review/ui-H-failure.png')}); results.push({ ids, name, ui: 'BLOCKED', actions: actions - before, error: error.message }); }
  }

  const record = async (page, id = maya) => (await workspace(page)).records.find(item => item.patient.id === id);
  async function more(page, selector) { await clickChartControl(page.locator(selector)); }
  async function submit(page, id) { await page.locator(`button[form="${id}"]`).click(); await page.locator('#' + id).waitFor({ state: 'hidden' }); }

  async function team(page, tab = 'messages') { await workarea(page, 'teamwork'); await page.locator(`[data-tw-tab="${tab}"]`).click(); }
  async function task(page, assignee, label) { await workarea(page,'tasks'); await page.locator('[data-pc-task-new]').first().click(); await page.locator('#pc-task-patient').selectOption(maya); await selectStaff(page, 'pc-task-assignee', assignee); await page.locator('#pc-task-label').fill(label); await page.locator('#pc-task-time').fill('04.12.2026 18:00'); await submit(page,'pc-task-create-form'); return (await workspace(page)).tasks.find(row=>row.label===label); }
  await check([185], 'Date-only inputs remain day-first in both languages and save the exact ISO day', async()=>{
    for (const selected of ['et','en']) {
      await close(doctor); await doctor.locator('.user-menu').click(); await doctor.locator('#profile-language').selectOption(selected); await close(doctor);
      await workarea(doctor,'oncology'); await doctor.locator('#io-onc-patient').selectOption('DEMO-2051'); await doctor.locator('[data-io-course]').click();
      const start=doctor.locator('#io-start'); await start.waitFor(); assert.equal(await start.inputValue(),selected==='et'?'07.12.2026':'07/12/2026');
      if (selected==='et') {
        await start.fill('31.02.2026'); await doctor.locator('button[form="io-course-form"]').click();
        assert.equal(await start.inputValue(),'31.02.2026'); assert.match(await start.evaluate(input=>input.validationMessage),/kuupäev/);
        await start.fill('07.12.2026'); await doctor.locator('#io-height').fill('180'); await doctor.locator('#io-height').blur();
        await doctor.screenshot({path:path.join(root,'artifacts/ehr-date-input-et.png')});
        await submit(doctor,'io-course-form'); const course=(await workspace(doctor)).infectionOncology.rows.findLast(row=>row.type==='course');
        assert.equal(course.start,'2026-12-07'); assert.equal(course.cycles[0].date,'2026-12-07');
      } else {
        await doctor.screenshot({path:path.join(root,'artifacts/ehr-date-input-en.png')}); await close(doctor);
      }
    }
    await doctor.locator('.user-menu').click(); await doctor.locator('#profile-language').selectOption(language); await close(doctor);
  });
  await check([140], 'Doctor persists extra patient list columns across reload', async()=>{
    await workarea(doctor,'patients'); await clickChartControl(doctor.locator('[data-patient-scope="all"]'));
    const openColumns = async()=>{
      const before=await doctor.locator('.patient-list-toolbar').boundingBox();
      await doctor.locator('.patient-column-settings > button').click(); await doctor.locator('#patient-column-menu:popover-open').waitFor();
      const after=await doctor.locator('.patient-list-toolbar').boundingBox(), popup=await doctor.locator('#patient-column-menu').boundingBox(), viewport=doctor.viewportSize();
      assert.ok(Math.abs(after.height-before.height)<=1,'The column picker does not expand the patient toolbar');
      assert.ok(popup.x>=0&&popup.y>=0&&popup.x+popup.width<=viewport.width+1&&popup.y+popup.height<=viewport.height+1,'The column picker stays inside the viewport');
    };
    for (const id of ['diagnosis','news','tasks','tests']) { await openColumns(); const saved=doctor.waitForResponse(response=>response.url().endsWith('/api/ehr/profile/preferences')&&response.request().method()==='PUT'); await doctor.locator(`[data-patient-column="${id}"]`).check(); assert.equal((await saved).status(),200); await doctor.locator('#patient-column-menu:not(:popover-open)').waitFor({state:'attached'}); }
    await doctor.reload(); await workarea(doctor,'patients'); await openColumns();
    for (const id of ['diagnosis','news','tasks','tests']) assert.equal(await doctor.locator(`[data-patient-column="${id}"]`).isChecked(),true);
    assert.match(await doctor.locator('#patient-column-menu').innerText(), rx('Open tasks'));
  });
  await check([141], 'Doctor assigns named clinical task; colleague completes it', async()=>{
    const row=await task(doctor,'demo-eleri','Review potassium at18'); await next.reload(); await workarea(next,'tasks'); await next.locator(`[data-task-complete="${row.id}"]`).click(); await next.locator(`[data-task-complete="${row.id}"]`).waitFor({state:'hidden'}); assert.equal((await workspace(next)).tasks.find(item=>item.id===row.id).status,'done');
  });
  await check([142], 'Patient message stays addressed and sender sees read receipt', async()=>{
    await team(doctor); await doctor.locator('[data-tw-message-new]').click(); await doctor.locator('#tw-patient').selectOption(maya); await selectStaff(doctor, 'tw-recipient', 'demo-jaana'); await doctor.locator('#tw-text').fill('Please check the morning potassium result.'); await submit(doctor,'tw-message-form');
    const row = (await workspace(doctor)).teamwork.messages.at(-1);
    await doctor.locator('[data-tw-filter="sent"]').click();
    assert.match(await doctor.locator('.tw-inbox').innerText(), /morning potassium result/);
    await doctor.locator('[data-tw-filter="unread"]').click();
    assert.doesNotMatch(await doctor.locator('.tw-inbox').innerText(), /morning potassium result/);
    await nurse.reload(); await team(nurse);
    await nurse.locator('[data-tw-filter="unread"]').click();
    const read = nurse.locator(`[data-tw-message-read="${row.id}"]`);
    await read.click(); await read.waitFor({state:'hidden'});
    assert.doesNotMatch(await nurse.locator('.tw-inbox').innerText(), /morning potassium result/);
    await nurse.locator('[data-tw-filter="all"]').click();
    assert.match(await nurse.locator('.tw-inbox').innerText(), /morning potassium result/);
    await doctor.reload(); await team(doctor); assert.match(await doctor.locator('#workspace').innerText(),language==='et'?/Lugenud Jaana/:/Read by.*Jaana/);
  });
  await check([140,144], 'ISBAR duty packet covers two patients and transfers open work on acceptance', async()=>{
    const row=await task(doctor,'demo-andres','Duty handover potassium review'); await team(doctor,'handovers'); await doctor.locator('[data-tw-handover-new]').click(); await selectStaff(doctor, 'tw-recipient', 'demo-eleri'); await doctor.locator('#tw-handover-select').selectOption([maya,'DEMO-2051']); await doctor.locator('[data-tw-handover-prepare]').click();
    for(const box of await doctor.locator('[data-tw-handover-patient]').all()) await box.locator('[data-isbar="recommendation"]').fill('Review new results and continue documented plan.'); await submit(doctor,'tw-handover-form');
    const packet=(await workspace(doctor)).teamwork.handovers.at(-1); assert.equal(packet.items.length,2); await next.reload(); await team(next,'handovers'); await next.locator(`[data-tw-handover-accept="${packet.id}"]`).click(); await next.locator(`[data-tw-handover-accept="${packet.id}"]`).waitFor({state:'hidden'}); assert.equal((await workspace(next)).tasks.find(item=>item.id===row.id).assignedTo,'demo-eleri'); await next.locator(`[data-task-complete="${row.id}"]`).click(); await next.locator(`[data-task-complete="${row.id}"]`).waitFor({state:'hidden'});
    await next.getByText('Duty handover potassium review · '+tr('Completed'),{exact:false}).waitFor();
  });
  let shift;
  await check([163], 'Manager drafts and publishes monthly roster; staff sees only published version', async()=>{
    await team(doctor,'roster'); await doctor.locator('[data-tw-shift-new]').click(); await selectStaff(doctor, 'tw-user', 'demo-eleri'); assert.equal(await doctor.locator('#tw-role option[value=doctor]').innerText(), tr('Doctor')); await doctor.locator('#tw-start').fill('05.12.2026 08:00'); await doctor.locator('#tw-end').fill('05.12.2026 20:00'); await submit(doctor,'tw-shift-form'); shift=(await workspace(doctor)).teamwork.shifts.at(-1);
    assert.equal((await workspace(next)).teamwork.shifts.length,0); await doctor.locator('[data-tw-publish]').click(); await doctor.locator(`[data-tw-shift="${shift.id}"]`).waitFor(); await next.reload(); await team(next,'roster'); assert.match(await next.locator('#workspace').innerText(),rx('Staff schedule published')); assert.equal((await workspace(next)).teamwork.shifts.at(-1).status,'Published');
    await doctor.locator(`[data-tw-shift="${shift.id}"]`).click(); await doctor.locator('#tw-end').fill('05.12.2026 18:00'); await submit(doctor,'tw-shift-form'); assert.match((await workspace(next)).teamwork.shifts.at(-1).end,/18:00:00/); await doctor.locator('[data-tw-publish]').click();
  });
  await check([164], 'Sick leave proposes qualified substitute; named doctor accepts duty', async()=>{
    await next.reload(); await team(next,'roster'); await next.locator('[data-tw-absence-new]').click(); await next.locator('#tw-start').fill('05.12.2026 00:00'); await next.locator('#tw-end').fill('06.12.2026 00:00'); await next.locator('#tw-reason').fill('Sick leave'); await submit(next,'tw-absence-form'); const swap=(await workspace(next)).teamwork.swaps.at(-1); await selectStaff(next, 'tw-replacement-' + swap.id, 'demo-siim'); await next.locator(`[data-tw-swap-propose="${swap.id}"]`).click(); await substitute.reload(); await team(substitute,'roster'); await substitute.locator(`[data-tw-swap-accept="${swap.id}"]`).click(); await substitute.locator(`[data-tw-swap-accept="${swap.id}"]`).waitFor({state:'hidden'}); assert.equal((await workspace(substitute)).teamwork.shifts.find(row=>row.id===shift.id).userId,'demo-siim');
  });
  await check([165], 'Recorded attendance yields planned, actual, overtime and downloadable CSV', async()=>{
    await doctor.reload(); await team(doctor,'roster'); await doctor.locator('#tw-calendar-day').fill('01.11.2026'); await doctor.locator('#tw-calendar-day').dispatchEvent('change'); await doctor.locator('[data-tw-shift-new]').click(); await selectStaff(doctor, 'tw-user', 'demo-eleri'); await doctor.locator('#tw-start').fill('30.11.2026 08:00'); await doctor.locator('#tw-end').fill('30.11.2026 16:00'); await submit(doctor,'tw-shift-form'); const past=(await workspace(doctor)).teamwork.shifts.at(-1); await doctor.locator(`[data-tw-shift="${past.id}"]`).click(); await doctor.locator('#tw-actual').fill('10'); await doctor.locator('#tw-actual-note').fill('Emergency cover'); await doctor.locator('#tw-actual-form button[type="submit"]').click(); await doctor.locator('#tw-actual-form').waitFor({state:'hidden'}); await doctor.locator('[data-tw-tab="report"]').click(); const row=doctor.locator('tbody tr').filter({hasText:'Eleri'}); assert.deepEqual(await row.locator('td').allTextContents(),['Eleri Raud','8','10','2','0']); const download=doctor.waitForEvent('download'); await doctor.locator('[data-tw-export]').click(); const file=await download; assert.match(file.suggestedFilename(),/staff-medicine-2026-11.csv/); const stream=await file.createReadStream(); let csv=''; for await(const part of stream) csv+=part; assert.match(csv,/Overtime hours/); assert.match(csv,/"8";"10";"2";"0"/);
  });
  await check([180], 'Published department training and public holiday appear in staff calendar', async()=>{
    await team(doctor,'roster'); await doctor.locator('#tw-calendar-day').fill('01.12.2026'); await doctor.locator('#tw-calendar-day').dispatchEvent('change'); await doctor.locator('[data-tw-event-new]').click(); await doctor.locator('#tw-label').fill('Department simulation training'); await doctor.locator('#tw-start').fill('07.12.2026 10:00'); await doctor.locator('#tw-end').fill('07.12.2026 12:00'); for(const id of ['demo-eleri','demo-jaana']) await doctor.locator(`[name="tw-participant"][value="${id}"]`).check(); await submit(doctor,'tw-event-form'); assert.match(await doctor.locator('#workspace').innerText(),/Department simulation training/); assert.ok(await doctor.locator('th[title]').filter({hasText:'24 ★'}).count());
  });
  await check([161], 'Nurse reorders low amlodipine stock; pharmacy confirms counted receipt', async()=>{
    await team(nurse,'stock'); assert.match(await nurse.locator('#workspace').innerText(),rx('Below minimum: reorder recommended')); await nurse.locator('[data-tw-stock-new]').click(); await nurse.locator('#tw-drug').selectOption('amlodipine'); await nurse.locator('#tw-quantity').fill('60'); await nurse.locator('#tw-note').fill('Below minimum'); await submit(nurse,'tw-stock-form'); const order=(await workspace(nurse)).teamwork.stockOrders.at(-1); await pharmacy.reload(); await team(pharmacy,'stock'); await pharmacy.locator(`[data-tw-stock-receive="${order.id}"]`).click(); await pharmacy.locator(`[data-tw-stock-receive="${order.id}"]`).waitFor({state:'hidden'}); assert.equal((await workspace(pharmacy)).teamwork.stock.find(row=>row.drugId==='amlodipine').quantity,72);
  });
  await check([143], 'MDT participants answer before convener saves structured treatment decision', async()=>{
    await chart(doctor); await care(doctor,'chart'); await catalogue(doctor,'consilium',tr('Consilium')); await selectStaff(doctor, 'consilium-participants', 'demo-eleri'); await doctor.locator('#consilium-at').fill('04.12.2026 12:00'); await doctor.locator('.rich-text-editor:has(#consilium-question) .rich-text-surface').fill('Agree postoperative treatment plan'); await submit(doctor,'consilium-form'); const meeting=(await workspace(doctor)).consilia.at(-1);
    for(const page of [doctor,next]) { await page.reload(); await workarea(page,'tasks'); await page.locator(`[data-consilium-open="${meeting.id}"]`).click(); await page.locator('.rich-text-editor:has(#consilium-answer) .rich-text-surface').fill('Continue observation and staged discharge.'); await page.locator('[data-consilium-action="answer"]').click(); await page.locator('#consilium-answer').waitFor({state:'hidden'}); }
    await chart(doctor); await care(doctor,'chart'); await more(doctor,'[data-orders="list"]'); await doctor.locator('#orders-open').selectOption('all'); await doctor.locator(`[data-order-detail="consilium|${meeting.id}"]`).click(); await doctor.locator('#consilium-plan').fill('Continue monitoring; arrange follow-up next week.'); await doctor.locator('[data-study-prefix="mdt"]').first().fill('Internal medicine'); await doctor.locator('[data-consilium-action="decision"]').click(); await doctor.locator('#consilium-plan').waitFor({state:'hidden'}); assert.equal((await workspace(doctor)).consilia.find(row=>row.id===meeting.id).decision.fields['Responsible clinical service'],'Internal medicine');
  });

  async function catalogue(page,id,query) { await page.locator('[data-orders="new"]').first().click(); await page.locator('#catalogue-search').fill(query); await page.locator(`[data-catalogue-item="${id}"]`).click(); }
  async function billing(page) { await close(page); await care(page,'chart'); await clickChartControl(page.locator('[data-bil-open]').first()); }
  async function exchange(page,type,values={}) { await close(page); await care(page,'exchange'); await page.locator(`[data-ix-exchange="${type}"]`).click(); for(const [id,value]of Object.entries(values)) await page.locator('#ix-in-'+id).selectOption(value); await page.locator('button[form="ix-exchange-form"]').click(); await page.locator('#ix-exchange-form').waitFor({state:'hidden'}); await page.locator('dialog .source-details').waitFor(); }
  async function admin(page,tab) { await close(page); const target=page.locator('[data-action="administration"]'); if(!await target.isVisible())await page.locator('[data-action="open-sidebar"]').click(); await target.click(); await openAdminView(page, tab); }
  await check([148], 'Patient portal sends home BP and message; clinician reads them in chart', async()=>{
    await chart(doctor); await care(doctor,'exchange'); await doctor.locator('[data-ix-questionnaire]').click(); await doctor.locator('#ix-questionnaire').selectOption('wellbeing'); await submit(doctor,'ix-questionnaire-form');
    const context = await browser.newContext();
    try {
      await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
      const portal = await context.newPage();
      const tab = id => portal.locator(`nav [data-tab="${id}"]`).click();
      const save = async form => {
        await portal.locator(form + ' button[type="submit"]').click();
        await portal.locator('#portal[aria-busy="true"]').waitFor({ state: 'hidden' });
      };
      await portal.goto(url + '/portal/');
      await portal.locator('[data-signin-method="id-card"]').click();
      await portal.locator('#portal-certificate').selectOption('99000002048');
      await portal.locator('#portal-signin-submit').click();
      await tab('health');
      assert.match(await portal.locator('main').innerText(), rx('Diagnoses'));
      await tab('access');
      assert.match(await portal.locator('main').innerText(), /Andres|care|data/i);
      await tab('consents');
      await portal.locator('[name="reminders"]').uncheck();
      await portal.locator('[name="research"]').check();
      await save('#portal-consents');
      await tab('questionnaires');
      for (const box of await portal.locator('[data-questionnaire] fieldset').all()) await box.locator('[type="radio"][value="1"]').check();
      await save('[data-questionnaire]');
      await tab('measurements');
      await portal.locator('[data-measurement="bloodPressure"]').click();
      await portal.locator('[data-value="systolic"]').fill('138');
      await portal.locator('[data-value="diastolic"]').fill('84');
      await save('#portal-measurement');
      await tab('messages');
      await portal.locator('#portal-message .rich-text-surface').fill('Home readings sent for review.');
      await save('#portal-message');
      await chart(doctor);
      await care(doctor, 'exchange');
      await doctor.locator('#workspace').getByText('Home readings sent').first().waitFor();
      assert.match(await doctor.locator('#workspace').innerText(), /138.*84/);
      const reply = 'Readings reviewed. Continue the diary.';
      await doctor.locator('.rich-text-editor:has(#ix-reply-text) .rich-text-surface').fill(reply);
      await doctor.locator('#ix-reply button[type="submit"]').click();
      await doctor.locator('.ix-thread').getByText(reply).waitFor();
      await portal.reload();
      await tab('messages');
      await portal.getByText(reply).waitFor();
    } finally { await context.close(); }
  });
  await check([170], 'Study-funded CRP displays sponsor and is excluded from ordinary payer invoice', async()=>{
    await chart(doctor,'DEMO-2051'); await care(doctor,'lab'); await doctor.locator('[data-order="crp"]').click(); await doctor.locator('#draft-study').selectOption('HEART-EE'); await doctor.locator('[data-action="confirm-order"]').click(); await doctor.locator('#draft-components').waitFor({state:'hidden'}); const order=(await workspace(doctor)).orders.at(-1); assert.equal(order.studyId,'HEART-EE');
    await billing(doctor); assert.match(await doctor.locator('dialog').innerText(),/Nordic Cardiorenal/); await doctor.locator('[data-bil-invoice]').click(); await doctor.locator('#bil-payer').selectOption('payer-heart-ee'); await submit(doctor,'bil-invoice'); await doctor.locator('[data-bil-invoice]').click(); await doctor.locator('#bil-payer').selectOption('payer-hif'); await submit(doctor,'bil-invoice'); const invoices=(await workspace(doctor)).billing.invoices.filter(row=>row.patientId==='DEMO-2051'); assert.equal(invoices.length,2); assert.ok(invoices.find(row=>row.payer.id==='payer-heart-ee').lines.every(row=>row.studyId==='HEART-EE')); assert.ok(invoices.find(row=>row.payer.id==='payer-hif').lines.every(row=>!row.studyId));
  });
  let pending;
  await check([158], 'Unperformed procedure billing remains pending and cancellation removes charge', async()=>{
    await chart(doctor); await care(doctor,'chart'); const cfg=(await workspace(doctor)).orderConfig; const service=cfg.services.find(row=>row.label==='Wound nurse consultation'); await catalogue(doctor,`service:${service.id}`,tr('Wound nurse consultation')); await doctor.locator('[data-study-prefix="service"]').first().fill('Left leg'); await submit(doctor,'service-form'); pending=(await workspace(doctor)).serviceOrders.at(-1);
    await billing(doctor); await doctor.locator('[data-bil-record]').click(); await doctor.locator('#bil-service').selectOption('proc-wound'); await doctor.locator('#bil-service-order').selectOption(pending.id); for(const input of await doctor.locator('[data-name]').all())await input.fill('Recorded for later performance'); await submit(doctor,'bil-record'); assert.match(await doctor.locator('dialog').innerText(),rx('Pending performance')); await close(doctor); await more(doctor,'[data-orders="list"]'); await doctor.locator(`[data-order-detail="service|${pending.id}"]`).click(); await doctor.locator('#service-reason').fill('Procedure no longer needed'); await doctor.locator('[data-service-action="cancel"]').click(); await doctor.locator('#service-reason').waitFor({state:'hidden'}); await close(doctor); await billing(doctor); assert.match(await doctor.locator('dialog').innerText(),rx('Linked procedure order cancelled'));
  });
  await check([154,155], 'Coder sees service codes, debt, co-payment and issues an audited correction', async()=>{
    await chart(doctor); await billing(doctor); assert.match(await doctor.locator('dialog').innerText(),/3065|DEMO|7316/); await doctor.locator('[data-bil-debt]').click(); await doctor.locator('#bil-services').waitFor(); await doctor.locator('dialog h3').filter({hasText:tr('Debt information')}).waitFor(); await doctor.locator('[data-bil-invoice]').click(); await submit(doctor,'bil-invoice'); const invoice=(await workspace(doctor)).billing.invoices.find(row=>row.patientId===maya&&row.kind==='Invoice'); await doctor.locator('[data-bil-row^="void|"]').first().click(); await doctor.locator('#bil-reason').fill('Duplicate service day correction'); await doctor.locator('#bil-confirm').check(); await submit(doctor,'bil-row'); await doctor.locator(`[data-bil-show="${invoice.id}"]`).click(); await doctor.locator('#bil-change-reason').fill('Reviewed service quantities after correction'); await doctor.locator('[data-bil-step="correct"]').click(); await doctor.locator('#bil-change').waitFor({state:'hidden'}); await close(doctor); await billing(doctor); await doctor.locator('[data-bil-invoice]').click(); await doctor.locator('#bil-kind').selectOption('Co-payment'); await submit(doctor,'bil-invoice'); assert.ok((await workspace(doctor)).billing.invoices.some(row=>row.patientId===maya&&row.kind==='Co-payment')); await close(doctor); await admin(doctor,'billing'); await doctor.getByRole('heading',{name:tr('Treatment volumes'),exact:false}).waitFor(); assert.match(await doctor.locator('#workspace').innerText(),new RegExp([tr('Provided'),tr('Billed'),tr('Not billed')].join('.*'),'s'));
  });
  await check([152,153], 'National document outage retains failed payload; corrected connection retries and lists TJT acknowledgement', async()=>{
    await chart(nurse); await care(nurse,'documentation'); await nurse.locator('[data-action="new-document"]').first().click(); await nurse.locator('#note-kind').selectOption('nursing'); await nurse.locator('.rich-text-editor:has(#note-body) .rich-text-surface').fill('Edited nursing summary: patient needs mobility assistance.'); await submit(nurse,'note-form');
    await admin(doctor,'interfaces'); await doctor.locator('[data-ix-system="tis"]').click(); await doctor.locator('#ix-mode').selectOption('Simulated outage'); await submit(doctor,'ix-system-form'); await chart(doctor); await exchange(doctor,'tis-document',{documentType:'nursing-epicrisis'}); assert.match(await doctor.locator('dialog').innerText(),rx('Failed')); const failed=(await workspace(doctor)).interop.messages.at(-1); await admin(doctor,'interfaces'); await doctor.locator('[data-ix-system="tis"]').click(); await doctor.locator('#ix-mode').selectOption('Online'); await submit(doctor,'ix-system-form');
    await chart(nurse); await care(nurse,'exchange');
    assert.equal(await nurse.locator('[data-ix-technical], #ix-technical, .ix-exchange a[href*="/fhir/"]').count(), 0);
    const failedMessage = nurse.locator(`[data-ix-message="${failed.id}"]`);
    await failedMessage.click();
    await nurse.locator('dialog [data-ix-retry]').waitFor();
    assert.equal(await nurse.locator('dialog .ix-pre, dialog a[download]').count(), 0);
    await nurse.locator('[data-ix-retry]').click();
    await nurse.locator('dialog .badge').filter({hasText:tr('Accepted')}).waitFor();
    await close(nurse);
    assert.equal(await failedMessage.count(), 0);
    await chart(doctor); await care(doctor,'exchange');
    await doctor.locator('[data-ix-technical]').click();
    await doctor.locator('[data-ix-tab=errors]').click();
    const retries = doctor.locator('[data-ix-pane=errors]');
    await retries.locator(`[data-ix-message="${failed.id}"]`).first().waitFor();
    await retries.getByText(tr('Accepted'), { exact: true }).waitFor();
    assert.equal(await retries.getByText(tr('Review and retry')).count(), 0);
    const accepted=(await workspace(doctor)).interop.messages.at(-1),payload=await (await doctor.request.get(url+'/api/ehr/interface-messages/'+accepted.id)).json(); assert.match(payload.request,/Edited nursing summary/); assert.match(await nurse.locator('#workspace').innerText(),rx('TJT publication overview (demo)')); assert.ok(await nurse.locator('a[href="https://tjt.tis.ee/"]').count());
  });
  await check([150], 'Clinician queries and opens external epicrisis and laboratory results', async()=>{
    await chart(doctor); await exchange(doctor,'tis-query'); assert.match(await doctor.locator('dialog').innerText(),rx('Accepted')); await close(doctor); await care(doctor,'chart'); await clickChartControl(doctor.locator('[data-encounter="all"]')); await clickChartControl(doctor.locator('[data-epi-open^="ext-"]').first()); assert.match(await doctor.locator('dialog').innerText(),rx('Health information system (demo query)')); await close(doctor); await exchange(doctor,'tis-labs'); assert.match(await doctor.locator('dialog').innerText(),rx('Accepted')); await close(doctor); await care(doctor,'lab'); await doctor.locator('#date-range').selectOption('year'); assert.match(await doctor.locator('#workspace').innerText(),rx('External')); const external=(await workspace(doctor)).records.find(row=>row.patient.id===maya).observations.find(row=>row.external); await doctor.locator(`[data-source="${external.id}"]`).first().click(); assert.match(await doctor.locator('dialog').innerText(),rx('National laboratory results (demo)')); await close(doctor);
    const emergency=await staff('demo-mari'); await workarea(emergency,'ward'); await emergency.locator('[data-ed-arrival="arrived"]').click(); await emergency.locator('#ed-sex').selectOption('Male'); await emergency.locator('#ed-age').fill('45'); await emergency.locator('#ed-mode').selectOption('Ambulance'); await emergency.locator('#ed-complaint').fill('Ambulance chest pain'); await submit(emergency,'ed-arrival-form'); const patient=(await workspace(emergency)).records.find(row=>row.patient.unknown&&row.encounters.some(enc=>enc.type==='Emergency')); await chart(emergency,patient.patient.id); await exchange(emergency,'ekk-chart'); assert.match(await emergency.locator('dialog').innerText(),rx('Accepted')); await emergency.context().close();
  });

  async function book(page,patientId,template,start,type='Procedure',additional=[]) { await page.locator('[data-op-open="book"]').click(); await page.locator('#op-patient').selectOption(patientId); await page.locator('#op-booking-day').fill(start.slice(0,10)); await page.locator('#op-booking-day').press('Tab'); const options=await schedulingTimeValues(page, 'op-slot'); const key=options.find(value=>value.startsWith(template+'|'+start)); assert.ok(key,'Requested bookable slot '+template+' '+start); await selectSchedulingTime(page, 'op-slot', key); await page.locator('#op-type').selectOption(type); await page.locator('#op-reason').fill('Review workflow booking'); if(additional.length)await page.locator('.op-staff-picker > summary').click(); for(const id of additional)await selectStaff(page, 'op-staff', id); await page.locator('button[form="op-book-form"]').click(); if(await page.locator('#op-confirm').count()) {await page.locator('#op-confirm').check();await page.locator('button[form="op-book-form"]').click();} await page.locator('#op-book-form').waitFor({state:'hidden'}); return (await workspace(page)).outpatient.appointments.at(-1); }
  await check([159,162], 'Echo reserves room, device and extra nurse; maintenance removes blocked slots', async()=>{
    await workarea(doctor,'schedule'); await doctor.locator('#op-by').selectOption('device'); await doctor.locator('#op-id').selectOption('echo'); const appointment=await book(doctor,maya,'TPL-ELENA-ECHO','2026-12-07T10:00','Procedure',['demo-jaana']); assert.deepEqual(appointment.staffIds,['demo-jaana']); assert.equal(appointment.deviceId,'echo'); await clickChartControl(doctor.locator('[data-op-open="maintenance"]')); await doctor.locator('#op-device').selectOption('echo'); await doctor.locator('#op-start').fill('07.12.2026 13:00'); await doctor.locator('#op-end').fill('07.12.2026 14:00'); await doctor.locator('#op-block-reason').fill('Safety maintenance'); await submit(doctor,'op-maintenance-form'); await doctor.locator('[data-op-open="book"]').click(); await doctor.locator('#op-booking-day').fill('2026-12-07'); await doctor.locator('#op-booking-day').press('Tab'); assert.equal((await schedulingTimeValues(doctor, 'op-slot')).filter(value=>value.startsWith('TPL-ELENA-ECHO|2026-12-07T11:')).length,0); assert.equal((await schedulingTimeValues(doctor, 'op-slot')).filter(value=>value.startsWith('TPL-ELENA-ECHO|2026-12-07T10:00')).length,0); await close(doctor);
  });
  await check([160], 'Scanner refuses expired implant, stores GS1 provenance and records CSSD warnings for unsafe kits', async()=>{
    await chart(doctor); await care(doctor,'chart'); await clickChartControl(doctor.locator('[data-encounter="previous"]')); const toggle=doctor.locator('[data-timeline-toggle="operation-OP-MAYA-ERCP"]'); if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click(); await doctor.locator('[data-care-event="operation-OP-MAYA-ERCP"]').click(); await doctor.locator('[data-oc-tab="operation"]').click(); await doctor.locator('#oc-barcode').fill('(01)04012345000031(17)251231(10)H160LOT(21)H160SER'); await doctor.locator('#oc-scan button[type="submit"]').click(); await doctor.locator('#dialog-error').waitFor({state:'visible'}); assert.match(await doctor.locator('#dialog-error').innerText(),rx('This material has expired and cannot be used.')); await doctor.locator('#oc-barcode').fill('(01)04012345000031(17)261231(10)H160LOT(21)H160SER'); const saved=doctor.waitForResponse(response=>response.url().includes('/material')&&response.request().method()==='POST'); await doctor.locator('#oc-scan button[type="submit"]').click(); await saved; await doctor.locator('#oc-scan').waitFor(); const material=(await workspace(doctor)).orIcu.operations.find(row=>row.id==='OP-MAYA-ERCP').materials.at(-1); assert.equal(material.expiry,'2026-12-31'); assert.equal(material.serial,'H160SER'); await doctor.locator('dialog td').filter({hasText:'H160LOT'}).waitFor();
    for (const [lot, warning] of [['STER-2026-1201', 'Sterile kit not released. Use recorded.'], ['STER-2026-0870', 'Sterile kit expired. Use recorded.']]) {
      await doctor.locator('#oc-item').selectOption('lap-set'); await doctor.locator('#oc-lot').fill(lot);
      const saved = doctor.waitForResponse(response => response.url().includes('/material') && response.request().method() === 'POST');
      await doctor.locator('#oc-material button[type=submit]').click(); assert.equal((await saved).status(), 200);
      await doctor.locator('dialog .or-warning[role=alert]').filter({ hasText: tr(warning) }).waitFor();
      assert.ok((await workspace(doctor)).orIcu.operations.find(row => row.id === 'OP-MAYA-ERCP').materials.at(-1).warnings.includes(warning));
    }
  });
  await check([145,151], 'Overdue urgent specialist request forwards to substitute, who accepts and documents answer', async()=>{
    await chart(doctor);
    await care(doctor, 'chart');
    await catalogue(doctor, 'consultation:colleague', tr('Named colleague'));
    await selectStaff(doctor, 'referral-target-colleague', 'demo-eleri');
    await doctor.locator('#referral-priority').selectOption('Urgent');
    await doctor.locator('.rich-text-editor:has(#referral-question) .rich-text-surface').fill('Assess persistent tachycardia.');
    await submit(doctor, 'referral-form');
    const referral = (await workspace(doctor)).referrals.at(-1);
    assert.equal(referral.encounterId, 'current');
    // The admission is still active more than a day after the seed snapshot.
    const changed = await doctor.request.post(url + '/api/ehr/simulation/clock', { data: { now: '2026-12-06T14:00' } });
    assert.equal(changed.status(), 200);
    await next.reload();
    await workarea(next, 'tasks');
    const row = next.locator('.work-task').filter({ has: next.locator(`[data-referral="${referral.id}"]`) });
    assert.match(await row.innerText(), rx('Overdue'));
    await row.locator('[data-referral]').click();
    await next.locator('.referral-forward summary').click();
    await next.locator('#referral-forward-target').selectOption('colleague');
    await selectStaff(next, 'referral-forward-target-colleague', 'demo-siim');
    await next.locator('#referral-forward-note').fill('Substitute on duty');
    await next.locator('[data-referral-action="forward"]').click();
    await next.locator('#referral-forward-target').waitFor({ state: 'hidden' });
    await substitute.reload();
    await workarea(substitute, 'tasks');
    await substitute.locator(`[data-referral="${referral.id}"]`).click();
    const accept = substitute.locator('#detail-dialog [data-referral-action="accept"]');
    await accept.click();
    await accept.waitFor({ state: 'hidden' });
    await substitute.locator('#detail-dialog:not([aria-busy]) [data-referral-answer]').click();
    await substitute.locator('.rich-text-editor:has(#note-body) .rich-text-surface').fill('Substitute reviewed: repeat observations and continue monitoring.');
    await submit(substitute, 'note-form');
    const saved = await workspace(substitute);
    const answered = saved.referrals.find(item => item.id === referral.id);
    assert.equal(answered.status, 'Answered');
    const note = saved.records.find(item => item.patient.id === maya).notes.find(item => item.id === answered.noteId);
    assert.equal(note.authorId, 'demo-siim');
    assert.equal(note.encounterId, referral.encounterId);
  });
  await check([149], 'Booked virtual encounter records authentication, visit note and distinct DEMOVID billing', async()=>{
    const changed=await doctor.request.post(url+'/api/ehr/simulation/clock',{data:{now:'2026-12-07T08:00'}}); assert.equal(changed.status(),200); await next.reload(); await workarea(next,'schedule'); await next.locator('#op-by').selectOption('doctor'); await selectStaff(next, 'op-id', 'demo-eleri'); const appointment=await book(next,'DEMO-2062','TPL-ELENA-IM','2026-12-07T06:00','Virtual visit'); await next.locator('#op-by').selectOption('patient'); await next.locator('#op-id').selectOption('DEMO-2062'); await next.locator(`[data-op-action="arrive"][data-op-id="${appointment.id}"]`).click(); await chart(next,'DEMO-2062'); await care(next,'chart'); await clickChartControl(next.locator('.care-nav [data-care="specialties"]')); await clickChartControl(next.locator('[data-spc-hub="telemedicine"]')); await next.locator('[data-spc-video]').click(); await next.locator('#spc-v-appointment').selectOption(appointment.id); await next.locator('#spc-v-confirmed').check(); await next.locator('.rich-text-editor:has(#spc-v-note) .rich-text-surface').fill('Remote symptom and medication review.'); await submit(next,'spc-video-form'); await close(next); const data=await workspace(next),visit=data.records.find(row=>row.patient.id==='DEMO-2062').specialties.find(row=>row.kind==='telemedicine'); assert.equal(visit.values.appointmentId,appointment.id); await billing(next); assert.match(await next.locator('dialog').innerText(),/DEMOVID/);
  });
  await check([151], 'External e-consultation is answered and inbound referral is triaged in the receiving clinic', async()=>{
    await chart(doctor); await care(doctor,'chart'); await catalogue(doctor,'consultation:internal-medicine',tr('Internal medicine'));
    await doctor.locator('#referral-target').selectOption('external:lakeside');
    await doctor.locator('.rich-text-editor:has(#referral-question) .rich-text-surface').fill('Please advise on persistently raised ALT.'); await submit(doctor,'referral-form');
    const sent=(await workspace(doctor)).referrals.at(-1); assert.equal(sent.exchange.status,'Delivered');
    await workarea(doctor,'tasks'); await doctor.locator(`[data-referral="${sent.id}"]`).click();
    await doctor.locator('.rich-text-editor:has(#referral-external-answer) .rich-text-surface').fill('Repeat ALT in four weeks.');
    await doctor.locator('[data-referral-action="external-answer"]').click(); await doctor.locator('.rich-text-editor:has(#referral-external-answer)').waitFor({state:'hidden'});
    assert.equal((await workspace(doctor)).referrals.find(row=>row.id===sent.id).status,'Answered');
    const patientId = 'DEMO-2062';
    await chart(doctor, patientId);
    await admin(doctor,'interfaces'); await doctor.locator('#ix-console-system').selectOption('evisiit'); await doctor.locator('#ix-console-patient').selectOption(patientId);
    await doctor.locator('[data-ix-sample]').click(); await doctor.locator('#ix-console button[type="submit"]').click(); await doctor.locator('#ix-console-result [data-ix-message]').waitFor();
    const incoming = (await workspace(doctor)).referrals.findLast(row => row.patientId === patientId && /E-Visiit/.test(row.question));
    assert.ok(incoming, await doctor.locator('#ix-console-result').innerText());
    await next.reload(); await workarea(next,'schedule'); await next.locator(`[data-queue-priority="${incoming.id}"]`).click();
    const priority=incoming.priority==='Urgent'?'Same day':'Urgent'; await next.locator('#op-queue-new-priority').selectOption(priority); await submit(next,'op-queue-priority-form');
    assert.equal((await workspace(next)).referrals.find(row=>row.id===incoming.id).priority,priority);
  });
  assert.deepEqual(errors, [], 'No script errors during teamwork UI playthrough');
  assert.ok(results.every(row=>row.ui==='OK'), 'All attempted workflows pass');
  completed = true;
} finally {
  const destination = path.join(root,'.local-data','clinical-review'); await mkdir(destination,{recursive:true});
  try { const inherited=JSON.parse(await readFile(path.join(destination,'ui-results-I.json'),'utf8')); for(const result of inherited.results.filter(row=>row.ids?.some(id=>[156,157].includes(id)))) results.push({...result,reused:true,source:'scripts/browser-ehr-configuration.mjs / ui-results-I.json'}); } catch { /* The configuration runner supplies independent provider-transfer/retry evidence when available. */ }
  const ids=[140,141,142,143,144,145,148,149,150,151,152,153,154,155,156,157,158,159,160,161,162,163,164,165,170,180];
  const tasks=ids.map(id=>{ const checks=results.filter(row=>row.ids.includes(id)); return {id,ui:checks.length&&checks.every(row=>row.ui==='OK')?'OK':'BLOCKED',actions:checks.reduce((sum,row)=>sum+row.actions,0),findings:checks.filter(row=>row.error).map(row=>({what:row.error,severity:'blocker',where:row.name}))}; });
  await writeFile(path.join(destination,process.env.EHR_UI_MOBILE==='1'?'ui-results-H-mobile.json':'ui-results-H.json'),JSON.stringify({tasks,results,errors,limits:['Video calls and Smart-ID authentication use explicit local placeholders.','TJT publication is a local acknowledgement; authenticated live visibility is unverified.','Staffing rest flags, payroll CSV, stock, pharmacy and sterile logistics are local demonstrations.']},null,2));
  if(server.exitCode===null&&server.signalCode===null){const exited=once(server,'exit');server.kill('SIGKILL');await exited;}
  const closed = await Promise.race([browser?.close().then(()=>true), new Promise(resolve=>setTimeout(()=>resolve(false),3000))]);
  assert.equal(path.dirname(directory),path.resolve(tmpdir())); await removeTestSite(directory);
  if (!closed) process.exit(completed ? 0 : 1);
}
