// Shared scanner capacity and protocol duration, using only disposable records and opening hours.
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { selectSchedulingTime, schedulingTimeValues, clickChartControl } from './browser-ehr-controls.mjs';
import { demoNow, tallinnDate, addDays, tallinnTimeToISO } from '../ehr/model.js';
import { studiesOf, bookOf, freeTimes } from '../ehr/orders.js';
import { demoPassword } from '../server/ehr-security.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  await mkdir(new URL('../artifacts/', import.meta.url), { recursive: true });
  const setup = await browser.newContext();
  assert.equal((await setup.request.post(url + '/api/ehr/session', { data: { userId: 'demo-indrek', password: demoPassword } })).status(), 200);
  const initial = await (await setup.request.get(url + '/api/ehr/workspace', { headers: { 'X-Demo-Role': 'radiology' } })).json();
  const machine15 = 'machine-mr-15', machine3 = 'machine-mr-3';
  assert.ok(initial.orderConfig.machines.some(machine => machine.id === machine15));
  assert.ok(initial.orderConfig.machines.some(machine => machine.id === machine3));
  const configured = await setup.request.post(url + '/api/ehr/order-config/imaging', {
    headers: { 'X-Demo-Role': 'radiology' },
    data: { expectedVersion: initial.orderConfig.versions.imaging, items: [...initial.orderConfig.imaging,
      { label: 'MRI head protocol', modality: 'MRI', minutes: 30 },
      { label: 'MRI whole-body protocol', modality: 'MRI', minutes: 80 },
    ] },
  });
  const configuredData = await configured.json();
  assert.equal(configured.status(), 200, configuredData.error);
  const headId = configuredData.orderConfig.imaging.find(study => study.label === 'MRI head protocol').id;
  const wholeId = configuredData.orderConfig.imaging.find(study => study.label === 'MRI whole-body protocol').id;
  const machineWrite = await setup.request.post(url + '/api/ehr/order-config/machines', {
    headers: { 'X-Demo-Role': 'radiology' },
    data: { expectedVersion: configuredData.orderConfig.versions.machines, items: configuredData.orderConfig.machines },
  });
  assert.equal(machineWrite.status(), 200, await machineWrite.text());
  await setup.close();
  // This fixture checks remote-machine isolation independently of the default hospital capability demo.
  const availabilityAdmin = await browser.newContext();
  assert.equal((await availabilityAdmin.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
  const availabilityData = await (await availabilityAdmin.request.get(url + '/api/ehr/workspace', { headers: { 'X-Demo-Role': 'clinician' } })).json();
  const lakesideSite = availabilityData.orderConfig.imagingSites.find(site => site.label === 'Uku General Hospital');
  assert.ok(lakesideSite, 'The fixture hospital has an imaging availability configuration');
  const availabilityWrite = await availabilityAdmin.request.post(url + '/api/ehr/order-config/imagingSites', {
    headers: { 'X-Demo-Role': 'clinician' },
    data: { expectedVersion: availabilityData.orderConfig.versions.imagingSites, items: availabilityData.orderConfig.imagingSites.map(site => site.id === lakesideSite.id ? { ...site, modalities: site.modalities + '; MRI' } : site) },
  });
  const availabilitySaved = await availabilityWrite.json();
  assert.equal(availabilityWrite.status(), 200, availabilitySaved.error);
  assert.match(availabilitySaved.orderConfig.imagingSites.find(site => site.id === lakesideSite.id).modalities, /MRI/);
  await availabilityAdmin.close();
  const nurse = await browser.newContext();
  assert.equal((await nurse.request.post(url + '/api/ehr/session', { data: { userId: 'demo-jaana', password: demoPassword } })).status(), 200);
  for (const key of ['machines', 'imaging']) {
    assert.equal((await nurse.request.post(url + '/api/ehr/order-config/' + key, { data: { expectedVersion: 0, items: configuredData.orderConfig[key] } })).status(), 403, 'Nurses cannot configure radiology machines or study duration');
  }
  assert.equal((await nurse.request.post(url + '/api/ehr/study-slots', { data: { studyId: headId, machineId: machine15, date: addDays(tallinnDate(demoNow), 20), from: '10:00', to: '14:00' } })).status(), 403, 'Nurses cannot open scanner hours');
  await nurse.close();

  const errors = [];
  for (const [index, language] of ['en', 'et'].entries()) {
    const day = addDays(tallinnDate(demoNow), 20 + index), at10 = tallinnTimeToISO(`${day}T10:00`), at1130 = tallinnTimeToISO(`${day}T11:30`);
    const createStaffPage = async userId => {
      const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
      await context.addInitScript(value => { if (location.protocol === 'http:' || location.protocol === 'https:') localStorage.setItem('ehis.language', value); }, language);
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(`${message.text()} (${message.location().url || page.url()})`); });
      assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } })).status(), 200);
      await page.goto(url + '/');
      await page.locator('.user-menu').waitFor();
      return { context, page };
    };
    const workspace = async page => (await page.request.get(url + '/api/ehr/workspace')).json();
    const workarea = async (page, id) => {
      const opener = page.locator('[data-action="open-sidebar"]');
      if (await opener.isVisible()) await opener.click();
      await page.locator(`.workarea-nav [data-care="${id}"]`).click();
    };
    const close = page => page.locator('dialog[open] .dialog-header .close-button').click();
    const fits = async page => {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      if (await page.locator('dialog[open]').count()) assert.equal(await page.locator('dialog[open]').evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);
    };
    const chooseStudy = async (page, id, query) => {
      await page.locator('#img-study-search').fill(query);
      await page.locator(`[data-img-study-pick="${id}"]`).click();
    };
    const safety = async page => {
      assert.equal(await page.locator('#img-prerequisites fieldset:has(input[required])').count(), 4, 'Custom MRI protocols inherit the MRI safety questionnaire');
      for (const answer of await page.locator('#img-prerequisites input[type="radio"][value="false"]').all()) await answer.check();
    };
    const chooseDay = async (page, prefix) => { await page.locator(`#${prefix}-day`).fill(day); await page.locator(`#${prefix}-day`).press('Tab'); };
    const { context: radContext, page: rad } = await createStaffPage('demo-indrek');
    await workarea(rad, 'schedule');
    await rad.locator('#study-calendar-study').selectOption(wholeId);
    await rad.locator('.study-calendar .action-menu>button').click();
    await rad.locator('[data-adm-edit="order-imaging"]').click();
    if (index === 0) {
      const row = configuredData.orderConfig.imaging.findIndex(study => study.id === wholeId);
      await rad.locator(`#adm-cat-${row}-minutes`).fill('90');
      await rad.locator('button[form="adm-catalogue"]').click();
      await rad.locator('#adm-catalogue').waitFor({ state: 'hidden' });
      assert.equal((await workspace(rad)).orderConfig.imaging.find(study => study.id === wholeId).minutes, 90, 'A non-admin radiologist configures protocol duration');
    } else await close(rad);
    for (const machineId of [machine15, machine3]) {
      await rad.locator('#study-calendar-machine').selectOption(machineId);
      await rad.locator('#study-calendar-day').fill(day);
      await rad.locator('#study-calendar-day').press('Tab');
      await rad.locator('[data-study-action="open-slot"]').click();
      assert.equal(await rad.locator('#study-slot-machine').inputValue(), machineId);
      if (!await rad.locator('[data-study-hours-period]').count()) await rad.locator('[data-study-hours-add]').click();
      await rad.locator('#study-slot-from').fill('10:00');
      await rad.locator('#study-slot-to').fill('14:00');
      await rad.locator('button[form="study-slot-form"]').click();
      await rad.locator('#study-slot-form').waitFor({ state: 'hidden' });
    }
    const { context: doctorContext, page: doctor } = await createStaffPage('demo-andres');
    await workarea(doctor, 'patients');
    await clickChartControl(doctor.locator('[data-patient-scope="all"]'));
    await doctor.locator('[data-patient="DEMO-2048"]').first().click();
    await doctor.locator('.care-nav [data-care="imaging"]').click();
    const before = new Set((await workspace(doctor)).imagingOrders.map(order => order.id));
    await doctor.locator('[data-img-new]').click();
    await chooseStudy(doctor, wholeId, 'MRI whole-body protocol');
    assert.match(await doctor.locator(`#img-slot-machine option[value="${machine15}"]`).innerText(), /1[.,]5\s*T/);
    assert.match(await doctor.locator(`#img-slot-machine option[value="${machine3}"]`).innerText(), /3\s*T/);
    await doctor.locator('#img-slot-machine').selectOption(machine15);
    await chooseDay(doctor, 'img-slot');
    await selectSchedulingTime(doctor, 'img-slot-time', at10);
    await safety(doctor);
    await doctor.locator('.rich-text-editor:has(#img-question) .rich-text-surface').fill('Synthetic whole-body MRI, 90 minutes on the 1.5 T scanner.');
    await fits(doctor);
    await doctor.screenshot({ path: fileURLToPath(new URL(`../artifacts/ehr-radiology-machines-${language}-desktop.png`, import.meta.url)), animations: 'disabled' });
    await doctor.setViewportSize({ width: 390, height: 844 });
    await doctor.locator('#img-slot-machine').scrollIntoViewIfNeeded();
    await fits(doctor);
    await doctor.screenshot({ path: fileURLToPath(new URL(`../artifacts/ehr-radiology-machines-${language}-mobile.png`, import.meta.url)), animations: 'disabled' });
    await doctor.locator('button[form="img-form"]').click();
    await doctor.locator('#img-form').waitFor({ state: 'hidden' });
    await doctor.setViewportSize({ width: 1440, height: 1000 });
    const whole = (await workspace(doctor)).imagingOrders.find(order => !before.has(order.id));
    assert.deepEqual([whole.studyId, whole.machineId, whole.minutes, whole.scheduledAt], [wholeId, machine15, 90, at10]);
    assert.match(whole.fieldStrength, /1[.,]5\s*T/);
    await doctor.locator('[data-img-new]').click();
    await chooseStudy(doctor, headId, 'MRI head protocol');
    await safety(doctor);
    const question = 'Synthetic short head MRI, shared scanner capacity.';
    await doctor.locator('.rich-text-editor:has(#img-question) .rich-text-surface').fill(question);
    await doctor.locator('#img-slot-machine').selectOption(machine15);
    await chooseDay(doctor, 'img-slot');
    const headTimes = await schedulingTimeValues(doctor, 'img-slot-time');
    assert.ok(headTimes.length && headTimes.every(at => Date.parse(at) >= Date.parse(at1130)), 'The 90-minute examination blocks overlapping shorter studies on the same scanner');
    assert.ok(headTimes.includes(at1130));
    await doctor.locator('#img-slot-machine').selectOption(machine3);
    await chooseDay(doctor, 'img-slot');
    assert.ok((await schedulingTimeValues(doctor, 'img-slot-time')).includes(at10), 'The second scanner has independent capacity');
    assert.equal(await doctor.locator('#img-question').inputValue(), question);
    assert.equal(await doctor.locator('#img-prerequisites input[required][value="false"]').first().isChecked(), true);
    await doctor.locator('#img-slot-machine').selectOption(machine15);
    await chooseDay(doctor, 'img-slot');
    await selectSchedulingTime(doctor, 'img-slot-time', at1130);
    await doctor.locator('button[form="img-form"]').click();
    await doctor.locator('#img-form').waitFor({ state: 'hidden' });
    const saved = await workspace(doctor), head = saved.imagingOrders.find(order => order.studyId === headId && order.scheduledAt === at1130);
    assert.deepEqual([head.machineId, head.minutes], [machine15, 30]);
    await doctor.locator('[data-img-new]').click();
    await chooseStudy(doctor, headId, 'MRI head protocol');
    await doctor.locator('#img-destination').selectOption('lakeside');
    assert.equal(await doctor.locator('#img-slot-machine').count(), 0, 'An external referral does not select a local scanner');
    await safety(doctor);
    await doctor.locator('.rich-text-editor:has(#img-question) .rich-text-surface').fill('Synthetic external MRI without a local machine booking.');
    await doctor.locator('button[form="img-form"]').click();
    await doctor.locator('#img-form').waitFor({ state: 'hidden' });
    const afterExternal = await workspace(doctor), external = afterExternal.imagingOrders.find(order => order.destinationId === 'lakeside' && !saved.imagingOrders.some(previous => previous.id === order.id));
    assert.ok(external && external.machineId == null);
    assert.deepEqual(afterExternal.studyBusy, saved.studyBusy, 'External orders do not occupy local scanner capacity');

    assert.equal((await rad.request.post(url + '/api/ehr/patients/DEMO-2048/access', { headers: { 'X-Demo-Role': 'radiology' }, data: { reason: { kind: 'treatment' } } })).status(), 200);
    await rad.reload();
    await rad.locator('.user-menu').waitFor();
    await workarea(rad, 'schedule');
    await rad.locator('#study-calendar-study').selectOption(wholeId);
    await rad.locator('#study-calendar-machine').selectOption(machine15);
    await rad.locator('#study-calendar-day').fill(day);
    await rad.locator('#study-calendar-day').press('Tab');
    assert.equal(await rad.locator(`[data-study-assign="imaging|${whole.id}"]`).count(), 1);
    assert.equal(await rad.locator(`[data-study-assign="imaging|${head.id}"]`).count(), 1, 'The machine calendar includes bookings from both protocols');
    await rad.locator(`[data-study-assign="imaging|${whole.id}"]`).click();
    await rad.locator('#assignment-machine').selectOption(machine3);
    await chooseDay(rad, 'assignment');
    await selectSchedulingTime(rad, 'assignment-time', at10);
    await rad.locator('button[form="study-assignment-form"]').click();
    await rad.locator('#study-assignment-form').waitFor({ state: 'hidden' });
    const moved = (await workspace(rad)).imagingOrders.find(order => order.id === whole.id);
    assert.deepEqual([moved.machineId, moved.scheduledAt, moved.minutes], [machine3, at10, 90], 'A performer can change the scanner while keeping the appointment time');
    const slot = (await workspace(rad)).studySlots.find(slot => slot.machineId === machine15 && slot.date === day && slot.status === 'Open');
    await rad.locator('.study-hours summary').click();
    await rad.locator(`[data-study-close="${slot.id}"]`).click();
    await rad.locator('button[form="study-close-form"]').click();
    await rad.locator('#study-close-form').waitFor({ state: 'hidden' });
    const closed = await workspace(rad), study = studiesOf(closed.orderConfig).find(study => study.id === headId);
    assert.equal(closed.studySlots.find(row => row.id === slot.id).status, 'Closed');
    assert.equal(closed.imagingOrders.find(order => order.id === head.id).scheduledAt, at1130, 'Closing opening hours preserves an existing appointment');
    assert.deepEqual(freeTimes(study, day, bookOf(closed), null, machine15), []);
    assert.ok(freeTimes(study, day, bookOf(closed), null, machine3).length, 'Closing one scanner leaves the other scanner open');
    await rad.locator('#study-calendar-machine').selectOption(machine3);
    await fits(rad);
    await rad.screenshot({ path: fileURLToPath(new URL(`../artifacts/ehr-machine-calendar-${language}-desktop.png`, import.meta.url)), animations: 'disabled' });
    await radContext.close();
    await doctorContext.close();
    process.stdout.write(language + ': MRI scanner choice, shared variable-duration capacity, machine hours, configuration rights and external isolation PASS\n');
  }
  assert.deepEqual(errors, [], 'No script or console errors');
  process.stdout.write('No script or console errors PASS\n');
});
