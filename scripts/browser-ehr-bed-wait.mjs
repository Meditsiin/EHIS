import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { demoPassword } from '../server/ehr-security.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  const errors = [];
  const seed = await browser.newContext({ extraHTTPHeaders: { 'X-Demo-Role': 'clinician' } });
  async function save(route, data, method = 'POST') {
    const response = await seed.request.fetch(url + '/api/ehr/' + route, { data, method });
    if (!response.ok()) throw new Error(route + ' ' + (await response.text()).slice(0, 180));
    return response.json();
  }
  await save('session', { userId: 'demo-andres', password: demoPassword });
  const ids = [];
  for (const name of ['Demo Testpikknimi', 'Demo Paju', 'Demo Tamm', 'Demo Kask', 'Demo Vaher']) {
    const created = await save('patients', { unknown: true, name, sex: 'Female', age: 48 });
    const id = created.records.find(row => row.patient.name === name).patient.id;
    ids.push(id);
    const admitted = await save('patients/' + id + '/encounters', { type: 'Inpatient', ward: 'Ward 4B', bed: null, reason: 'Demo admission', responsibleUserId: 'demo-andres' });
    if (ids.length === 1) {
      const encounter = admitted.records.find(row => row.patient.id === id).encounters.find(item => item.status === 'Active');
      await save('patients/' + id + '/bed-plan', { encounterId: encounter.id, profile: 'Monitored bed', plannedDischarge: null }, 'PUT');
    }
  }
  await seed.close();
  for (const language of ['en', 'et']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/Tallinn' });
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(15000);
    await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    const session = await page.request.post(url + '/api/ehr/session', { data: { userId: language === 'en' ? 'demo-andres' : 'demo-jaana', password: demoPassword } });
    assert.ok(session.ok());
    await page.goto(url);
    await page.locator('.user-menu').waitFor();
    await page.locator('[data-care="ward"]').first().click();
    await page.locator('#ward-filter').selectOption('4b');
    const queue = page.locator('.bed-queue'), toggle = queue.locator('summary'), rows = queue.locator('.bed-queue-row:visible');
    const choose = id => queue.locator('[data-bed-choose="4b|' + id + '"]');
    await queue.waitFor();
    assert.match(await queue.locator('h3').innerText(), language === 'et' ? /Voodikohta ootavad patsiendid/ : /Patients awaiting bed allocation/);
    assert.ok(await queue.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector('.floor-plan').getBoundingClientRect().top));
    assert.equal(await rows.count(), 3);
    await toggle.focus();
    await page.keyboard.press('Enter');
    assert.equal(await rows.count(), 5);
    assert.match(await queue.innerText(), language === 'et' ? /Ootel/ : /Waiting/);
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await queue.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1), language + ' ' + width);
      assert.equal(await queue.locator('[data-bed-choose]:visible').count(), 5);
    }
    await page.locator('[data-ward="list"]').click();
    assert.equal(await rows.count(), 5);
    await toggle.click();
    assert.equal(await rows.count(), 3);
    await toggle.click();
    await choose(ids[0]).click();
    await page.locator('#bed-choose-form').waitFor();
    assert.equal(await page.locator('#bed-assign-bed').count(), 0, 'No available monitored bed');
    await page.keyboard.press('Escape');
    await page.locator('[data-ward="map"]').click();
    await choose(ids[4]).click();
    await page.locator('#bed-assign-bed').selectOption('11');
    if (language === 'et') {
      await page.locator('button[form="bed-choose-form"]').click();
      await page.locator('#bed-choose-form').waitFor({ state: 'hidden' });
      await page.locator('.bed[data-patient="' + ids[4] + '"]').waitFor();
      assert.equal(await choose(ids[4]).count(), 0);
      assert.equal(await rows.count(), 4);
    } else await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('#ward-filter').selectOption('4a');
    assert.equal(await queue.count(), 0);
    await page.close();
    console.log('PASS', language, 'ward queue at 1440, 820 and 390');
  }
  assert.deepEqual(errors, []);
}, { startupTimeout: 120000 });
