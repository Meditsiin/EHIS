import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { demoPassword } from '../server/ehr-security.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  const errors = [];
  async function signIn(userId, language) {
    const page = await browser.newPage({ timezoneId: 'Europe/Tallinn' });
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    const login = await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } });
    assert.equal(login.status(), 200);
    await page.goto(url);
    await page.locator('.user-menu').waitFor();
    return page;
  }
  const admin = await signIn('demo-andres', 'en');
  const admission = await admin.request.post(url + '/api/ehr/patients/DEMO-2062/encounters', {
    headers: { 'X-Demo-Role': 'clinician' },
    data: { type: 'Inpatient', ward: 'Ward 4B', bed: '11', departmentId: 'surgery', responsibleUserId: 'demo-eleri', reason: 'Shared ward check' },
  });
  assert.equal(admission.status(), 200);
  for (const language of ['en', 'et']) {
    for (const [userId, local] of [['demo-mart', false], ['demo-anu', true]]) {
      const page = await signIn(userId, language);
      await page.locator('.workarea-nav [data-care="ward"]').click();
      await page.locator('#ward-filter').selectOption('4b');
      const overflow = page.locator('.bed[data-patient="DEMO-2062"]');
      await overflow.waitFor();
      for (const width of [1440, 820, 390]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await overflow.isVisible());
        assert.equal(await page.locator('.bed[data-patient="DEMO-2051"]').count(), local ? 1 : 0);
        await page.locator('[data-ward="list"]').click();
        const table = page.locator('.patient-row');
        assert.equal(await table.locator('[data-patient="DEMO-2062"]').count(), 1);
        assert.equal(await table.filter({ hasText: 'Leo Anders' }).count(), local ? 1 : 0);
        await page.locator('[data-ward="map"]').first().click();
      }
      await overflow.click();
      await page.locator('.header-patient[data-patient-context="DEMO-2062"]').waitFor();
      await page.close();
    }
    // The administrator can add and remove a shared home without changing the allocation.
    const page = language === 'en' ? admin : await signIn('demo-andres', language);
    await page.locator('.workarea-nav [data-care="ward"]').click();
    await page.locator('#ward-filter').selectOption('4b');
    const editPlan = page.locator('[data-plan-edit]');
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const gaps = await editPlan.evaluate(button => {
        const row = button.parentElement, plan = button.getBoundingClientRect();
        const capacity = row.nextElementSibling;
        const allocation = capacity.querySelector('[data-allocation]');
        const table = capacity.querySelector('.capacity-scroll');
        return [
          plan.top - row.getBoundingClientRect().top,
          allocation.parentElement.getBoundingClientRect().top - plan.bottom,
          table.getBoundingClientRect().top - allocation.getBoundingClientRect().bottom,
        ];
      });
      assert.ok(Math.min(...gaps) > 0 && Math.max(...gaps) - Math.min(...gaps) <= 1,
        `Uneven ward action spacing at ${language} ${width}: ${gaps.join(', ')}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('[data-action="administration"]').click();
    await page.locator('[data-admin-view="organisation"]').click();
    await page.locator('[data-adm-edit="orgUnits"]').click();
    const ward = page.locator('#adm-catalogue tr[data-id="4b"] [data-ward-homes]');
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await ward.scrollIntoViewIfNeeded();
      assert.ok(await ward.locator('input[type=search]').isVisible());
      assert.ok(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    if (language === 'en') {
      const input = ward.locator('input[type=search]');
      await input.fill('Nephrology');
      await input.press('Enter');
    } else await ward.locator('[data-choice-remove]').last().click();
    const saved = page.waitForResponse(r => r.url().endsWith('/admin/catalogues/orgUnits'));
    await page.locator('button[form="adm-catalogue"]').click();
    const result = await saved;
    const data = await result.json();
    assert.equal(result.status(), 200, data.error);
    assert.equal(data.admin.config.orgUnits.find(item => item.id === '4b').extraHomes,
      language === 'en' ? 'rheumatology; nephrology' : 'rheumatology');
    await page.locator('[data-admin-view="staff"]').click();
    await page.locator('#admin-user-search').fill('demo-mart');
    await page.locator('[data-admin-user="demo-mart"]').click();
    const assigned = page.locator('[data-admin-edit="access:wardId"]');
    const original = await assigned.innerText();
    assert.ok(original.trim());
    for (const wardId of ['icu', '']) {
      await assigned.click();
      await page.locator('#admin-field-value').selectOption(wardId);
      const updated = page.waitForResponse(r => r.url().endsWith('/admin/users/demo-mart'));
      await page.locator('#admin-field-form [type="submit"]').click();
      assert.equal((await updated).status(), 200);
      const label = await assigned.innerText();
      if (wardId) assert.notEqual(label, original);
      else assert.equal(label, original);
    }
    await page.close();
    console.log(language, 'shared ward map, list, chart and home department editor passed at 1440, 820 and 390');
  }
  assert.deepEqual(errors, []);
});
