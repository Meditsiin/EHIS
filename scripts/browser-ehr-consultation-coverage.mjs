import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { selectStaff, clickChartControl, findPatient } from './browser-ehr-controls.mjs';
import { demoPassword } from '../server/ehr-security.mjs';

await withEhrBrowser(async ({browser,url}) => {
  const errors = [];
  async function signIn(userId, language, width) {
    const page = await browser.newPage({timezoneId:'Europe/Tallinn',viewport:{width,height:850}});
    page.setDefaultTimeout(14000);
    page.on('pageerror', error => { console.error(error); errors.push(error.message); });
    await page.addInitScript(lang => localStorage.setItem('ehis.language',lang),language);
    assert.equal((await page.request.post(url + '/api/ehr/session',{data:{userId,password:demoPassword}})).status(),200);
    await page.goto(url);
    await page.locator('.user-menu').waitFor();
    return page;
  }
  async function navigate(page,id) {
    await page.locator('.user-menu').waitFor();
    const link = page.locator(`.workarea-nav [data-care="${id}"]`).first();
    if (!await link.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await link.click();
  }
  async function submit(page,form) {
    await page.locator(`[form="${form}"]`).last().click();
    await page.locator('#' + form).waitFor({state:'hidden'});
  }
  async function sizes(page, selector) {
    for (const width of [1440,820,390]) {
      await page.setViewportSize({width,height:850});
      assert.ok(await page.locator(selector).first().evaluate(el => el.scrollWidth <= el.clientWidth + 2),selector + ' ' + width);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
    }
  }
  async function checkCoverageActions(page) {
    const input = page.locator('#tw-unit-search');
    const addTeam = page.locator('[data-coverage="consultTeam"]:not([data-entry])');
    await input.waitFor();
    for (const width of [1440,820,390]) {
      await page.setViewportSize({width,height:850});
      const field = await input.boundingBox(), button = await addTeam.boundingBox();
      if (width === 390) {
        assert.ok(button.y >= field.y + field.height);
        assert.ok(Math.abs(button.x - field.x) < 1 && Math.abs(button.width - field.width) < 1);
      } else {
        assert.ok(Math.abs(button.y - field.y) < 1 && Math.abs(button.height - field.height) < 1);
      }
      assert.ok(button.x + button.width <= width);
    }
    await page.setViewportSize({width:1440,height:850});
  }
  for (const lang of ['en','et']) {
    const admin = await signIn('demo-andres',lang,1440);
    await navigate(admin,'consultants');
    await admin.locator('.consult-grid').waitFor();
    const ed = admin.locator('[data-roster-scope="ed"]');
    const wards = admin.locator('[data-roster-scope="wards"]');
    // Only emergency department staff start on the ED scope; others see every duty.
    assert.equal(await admin.locator('[data-roster-scope=""]').getAttribute('aria-pressed'),'true');
    await ed.click();
    assert.equal(await ed.getAttribute('aria-pressed'),'true');
    assert.ok(await admin.locator('[data-duty-id="IM-ED-DUTY"]').count() > 0);
    assert.equal(await admin.locator('[data-duty-id="IM-CALL"]').count(),0);
    await admin.locator('[data-roster-tab="now"]').click();
    assert.equal(await ed.getAttribute('aria-pressed'),'true');
    const specialtyLabel = lang === 'et' ? 'Eriala' : 'Specialty';
    assert.equal(await admin.locator('#consult-specialty').getAttribute('aria-label'),specialtyLabel);
    assert.ok(!(await admin.locator('.consult-filters').innerText()).includes(specialtyLabel));
    const live = admin.locator('.consult-live');
    const firstCall = live.locator('tbody tr').filter({hasText:'4101'});
    assert.equal(await firstCall.locator('.consult-number').textContent(),'4101');
    assert.match(await firstCall.locator('.consult-person').textContent(),/Siim Pärn/);
    assert.equal(await firstCall.locator('.consult-hours').textContent(),'24/7');
    assert.ok(await live.locator('tbody .badge.amber').count() > 0);
    await sizes(admin,'.consult-live');
    assert.ok(await wards.locator('..').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await wards.click();
    assert.equal(await firstCall.count(),0);
    await admin.locator('[data-roster-tab="month"]').click();
    assert.equal(await wards.getAttribute('aria-pressed'),'true');
    assert.ok(await admin.locator('[data-duty-id="IM-CALL"]').count() > 0);
    assert.equal(await admin.locator('[data-duty-id="IM-ED-DUTY"]').count(),0);
    await admin.locator('[data-roster-scope=""]').click();
    assert.equal(await admin.locator('[data-roster-scope="wards"]').textContent(),lang === 'et' ? 'Osakonnad' : 'Wards');
    assert.equal(await admin.locator('.consult-grid tbody tr').count(),31);
    assert.match(await admin.locator('.consult-grid thead').innerText(),lang === 'et' ? /Sisehaiguste valvearst \(II ring\)/i : /Internal medicine on call \(II\)/i);
    await sizes(admin,'.consultant-roster');
    // The page, not the month card, scrolls vertically, and the date header stays in view.
    assert.ok(await admin.locator('.consult-grid').evaluate(el => el.scrollHeight <= el.clientHeight + 1));
    const headTop = await admin.evaluate(async () => {
      scrollBy(0,600);
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      const top = document.querySelector('.consult-grid thead th').getBoundingClientRect().top;
      scrollTo(0,0);
      return top;
    });
    assert.ok(headTop >= 0 && headTop < 40, 'roster header top ' + headTop);
    await admin.locator('[data-scheduling-prefix="consult-roster"] [data-scheduling-shift="1"]').click();
    const cell = admin.locator('[data-duty-date="2027-01-03"][data-duty-id="IM-CALL"]');
    await cell.click();
    const position = () => admin.locator('.consult-grid').evaluate(el => [el.scrollLeft,el.scrollTop]);
    const before = await position();
    await admin.locator('#slot-phone').fill(lang === 'en' ? '4188' : '4189');
    await submit(admin,'consult-slot');
    assert.deepEqual(await position(),before);
    assert.match(await cell.innerText(),lang === 'en' ? /4188/ : /4189/);
    if (lang === 'en') {
      await cell.click();
      await admin.locator('#consult-slot [data-coverage="cover"]').click();
      await selectStaff(admin,'cv-person','demo-eleri');
      await submit(admin,'coverage-form');
      assert.match(await cell.innerText(),/Eleri Raud/);
    }
    await admin.locator('[data-roster-tab="now"]').click();
    assert.match(await admin.locator('.consultant-roster').innerText(),/4101/);
    await admin.locator('[data-roster-tab="settings"]').click();
    await checkCoverageActions(admin);
    await admin.setViewportSize({width:1440,height:850});
    await navigate(admin,'teamwork');
    await admin.locator('[data-tw-tab="roster"]').click();
    await admin.locator('[data-coverage-view="coverage"]').first().click();
    await admin.locator('[data-coverage="leadership"]').first().waitFor();
    await checkCoverageActions(admin);
    await sizes(admin,'.panel:has([data-coverage="consultDuty"])');
    await admin.locator('[data-coverage="leadership"]:not([data-entry])').click();
    await sizes(admin,'#coverage-form');
    if (lang === 'en') {
      await admin.locator('#cv-ward').selectOption('4b');
      await selectStaff(admin,'cv-person','demo-helen');
      await submit(admin,'coverage-form');
    } else await admin.keyboard.press('Escape');
    await admin.locator('[data-coverage="consultDuty"][data-parent="IM-WARD"]').click();
    await sizes(admin,'#coverage-form');
    await admin.keyboard.press('Escape');
    if (lang === 'en') {
      const result = await admin.request.post(url + '/api/ehr/teamwork/absences',{headers:{'X-Demo-Role':'clinician'},data:{unitId:'medicine',userId:'demo-eleri',start:'2026-12-04T06:00:00Z',end:'2026-12-05T06:00:00Z',reason:'Fictional absence'}});
      assert.equal(result.status(),200);
    }
    await admin.setViewportSize({width:1440,height:850});
    await admin.reload();
    await navigate(admin,'patients');
    await findPatient(admin,'DEMO-2048');
    await clickChartControl(admin.locator('[data-orders="new"]').first());
    await admin.locator('[data-order-section="consultations"]').click();
    await admin.locator('[data-catalogue-item="consultation:internal-medicine"]').click();
    assert.match(await admin.locator('#referral-routing').innerText(),/Helen Vaher/);
    await admin.locator('#referral-form [contenteditable="true"]').fill('Fictional review ' + lang);
    await submit(admin,'referral-form');
    const head = await signIn('demo-helen',lang,820);
    await navigate(head,'tasks');
    const card = head.locator('.work-task').filter({hasText:'Fictional review ' + lang}).first();
    await card.locator('[data-allocate="assign"]').waitFor();
    await sizes(head,'.panel:has([data-consult-tab])');
    await card.locator('[data-allocate="assign"]').click();
    await selectStaff(head,'allocate-user','demo-siim');
    assert.match(await head.locator('#allocate-load').innerText(),/\d/);
    await submit(head,'allocate-form');
    const assigned = await signIn('demo-siim',lang,390);
    await navigate(assigned,'tasks');
    const task = assigned.locator('.work-task').filter({hasText:'Fictional review ' + lang}).first();
    // the recipient accepts from the row; the request opens with Answer and the row offers Answer too.
    await task.locator('[data-referral-action="accept"]').click();
    await assigned.locator('dialog [data-referral-answer]').waitFor();
    await assigned.locator('dialog .close-button').click();
    await task.locator('[data-referral-answer]').waitFor();
    await assigned.close();
    await head.close();
    await admin.close();
    console.log(lang + ' coverage, order preview, allocation and acceptance passed');
  }
  assert.deepEqual(errors,[]);
});
