// Dense ICU observations: two-hourly monitoring plus a five-minute burst, using disposable data.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-flowsheet-'));
const evidence = path.join(root, '.local-preview', 'ehr-flowsheet');
await mkdir(evidence, { recursive: true });
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  cwd: root, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '', browser;
const errors = [], checked = [];
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'EHR startup timed out')), 15000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('error', reject);
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const seed = await browser.newContext({ extraHTTPHeaders: { 'X-Demo-Role': 'clinician' } });
  async function api(route, data, method = 'POST') {
    const response = await seed.request.fetch(url + '/api/ehr/' + route, { method, data });
    assert.equal(response.status(), 200, await response.text());
    return response.json();
  }
  await api('session', { userId: 'demo-andres', password: demoPassword });
  const patientId = 'DEMO-2048';
  await api(`patients/${patientId}/details/careProfile`, { value: 'Intensive care' }, 'PUT');
  const routine = Array.from({ length: 12 }, (_, index) => {
    const instant = Date.parse('2026-12-04T11:00:00+02:00') + index * 2 * 3600000;
    return { time: new Date(instant).toISOString(), value: 70 + index };
  });
  const burst = Array.from({ length: 6 }, (_, index) => ({ time: `2026-12-05T08:${String(index * 5).padStart(2, '0')}:00.000Z`, value: 120 + index }));
  const readings = [...routine, ...burst];
  const localClock = iso => new Date(Date.parse(iso) + 2 * 3600000).toISOString().slice(0, 16);
  for (const reading of readings) {
    await api('simulation/clock', { now: localClock(reading.time) });
    const data = await api('vitals', { patientId, round: null, time: reading.time, values: { heartRate: reading.value, systolic: 120, diastolic: 75, respiratoryRate: 18, spo2: 97, temperature: 36.5, oxygen: false, consciousness: 'A' } });
    reading.id = data.records.find(record => record.patient.id === patientId).vitals.findLast(set => set.time === reading.time).id;
  }
  await api('simulation/clock', { now: '2026-12-05T10:30' });
  await seed.close();

  for (const language of ['en', 'et']) for (const width of [1440, 390]) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    await context.addInitScript(language => localStorage.setItem('ehis.language', language), language);
    await context.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } });
    const page = await context.newPage(); page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url + '/'); await page.locator('.user-menu').waitFor();
    if (await page.locator('[data-action="open-sidebar"]').isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await page.locator('#patient-scope').selectOption('all'); await page.locator(`[data-patient="${patientId}"]`).first().click();
    await page.locator('.care-nav [data-care="flowsheet"]').click();
    const table = page.locator('table.flowsheet');
    await table.waitFor();
    const setRange = async range => {
      const button = page.locator(`[data-nu-range="${range}"]`);
      if (await button.count()) await button.click(); else await page.locator('#nu-range').selectOption(range);
    };
    const heartRate = () => table.locator('tr[data-nu-row="heartRate"]');
    const values = () => heartRate().locator('td .flowsheet-value').evaluateAll(nodes => nodes.map(node => { const copy = node.cloneNode(true); copy.querySelectorAll('.flowsheet-flag').forEach(flag => flag.remove()); return copy.textContent; }));
    await setRange('24h');
    const shown = (await values()).map(value => value.trim()).filter(Boolean);
    for (const reading of readings) assert.ok(shown.includes(String(reading.value)), `${language}/${width}: ${reading.value} at ${reading.time} stays visible`);
    const times = await table.locator('thead th[data-nu-time]').evaluateAll(nodes => nodes.map(node => node.dataset.nuTime));
    for (const reading of readings) assert.ok(times.some(time => Date.parse(time) === Date.parse(reading.time)), `${language}/${width}: exact timestamp ${reading.time} has a column`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'Dense observations scroll within the table instead of widening the page');
    assert.equal(await heartRate().locator('th[scope="row"]').evaluate(node => getComputedStyle(node).position), 'sticky', 'Parameter labels remain visible while scrolling time');
    assert.equal(await table.locator('thead th[data-nu-time]').first().evaluate(node => getComputedStyle(node).position), 'sticky', 'Time headers remain visible while scrolling parameters');
    const scroll = table.locator('xpath=..');
    await scroll.evaluate(node => { node.scrollLeft = node.scrollWidth; });
    const sticky = await heartRate().locator('th[scope="row"]').boundingBox(), area = await scroll.boundingBox();
    assert.ok(sticky && area && sticky.x >= area.x - 1 && sticky.x + sticky.width <= area.x + area.width + 1, 'Row label stays inside horizontal viewport');
    await scroll.evaluate(node => { node.scrollLeft = 0; });
    await page.screenshot({ path: path.join(evidence, `${language}-${width}-24h.png`), fullPage: true });

    await setRange('1h');
    const zoomed = (await values()).map(value => value.trim()).filter(Boolean);
    for (const reading of burst) assert.ok(zoomed.includes(String(reading.value)), 'One-hour view keeps every five-minute reading');
    for (const reading of routine) assert.ok(!zoomed.includes(String(reading.value)), 'One-hour view excludes earlier routine readings');
    const selected = burst[2];
    const detail = page.locator(`[data-vitals-id="${selected.id}"]`).first();
    await detail.focus(); await page.keyboard.press('Enter');
    await page.locator('dialog[open]').waitFor();
    const detailText = await page.locator('dialog[open]').innerText();
    assert.ok(detailText.includes(String(selected.value)), 'A five-minute reading opens its own values rather than a nearby round');
    assert.match(detailText, /10:10/, 'Detail shows the exact local recording time');
    await page.locator('[data-vitals-at]').click();
    assert.match(await page.locator('#vitals-time').inputValue(), /10:15/, 'Next reading advances the measurement time by five minutes');
    assert.equal(await page.locator('#vital-heartRate').inputValue(), '', 'The next reading never copies the earlier observation value');
    assert.equal(await page.locator('#vitals-form').getAttribute('data-round'), '', 'Next reading is unscheduled');
    await page.keyboard.press('Escape');
    await page.locator('[data-nu-shift="-1"]').click(); await page.locator('[data-nu-shift="-1"]').click();
    assert.ok(!(await values()).some(value => value.trim()), 'An empty period does not carry forward another hour’s readings');
    await page.locator('[data-nu-shift="0"]').click();
    for (const reading of burst) assert.ok((await values()).map(value => value.trim()).includes(String(reading.value)), 'Returning to Now restores all burst readings');
    await setRange('6h');
    for (const reading of burst) assert.ok((await values()).map(value => value.trim()).includes(String(reading.value)), 'Six-hour view keeps every burst reading');
    await page.screenshot({ path: path.join(evidence, `${language}-${width}-6h.png`), fullPage: true });
    if (language === 'en' && width === 1440) {
      await page.locator('[data-vitals="now"][data-vitals-unscheduled]').click();
      assert.equal(await page.locator('#vitals-time').evaluate(node => Boolean(node.compareDocumentPosition(document.querySelector('#vital-heartRate')) & Node.DOCUMENT_POSITION_FOLLOWING)), true, 'Time taken is entered before the observations');
      await page.locator('#vital-heartRate').fill('126');
      const request = page.waitForRequest(request => request.url().endsWith('/api/ehr/vitals') && request.method() === 'POST');
      const response = page.waitForResponse(response => response.url().endsWith('/api/ehr/vitals') && response.request().method() === 'POST');
      await page.locator('button[form="vitals-form"]').click();
      assert.equal((await request).postDataJSON().round, null, 'A flowsheet entry never silently completes an unrelated planned round');
      assert.equal((await response).status(), 200);
      await page.locator('#vitals-form').waitFor({ state: 'hidden' });
      assert.ok((await values()).map(value => value.trim()).includes('126'), 'The saved unscheduled reading appears immediately');
    }
    await page.locator('[data-nu-mode="graph"]').click(); assert.ok(await page.locator('svg.nursing-spark polyline').count());
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'Dense graph remains inside the viewport');
    checked.push({ language, width, routineReadings: routine.length, burstReadings: burst.length, status: 'pass' });
    console.log(`PASS dense ICU flowsheet: ${language}, ${width}px; 12 two-hourly + six five-minute readings`);
    await context.close();
  }
  // The form, cells and detail reader must all use the administrator's current limits.
  const configured = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { 'X-Demo-Role': 'clinician' } });
  await configured.addInitScript(() => localStorage.setItem('ehis.language', 'en'));
  const signedIn = await configured.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } });
  assert.equal(signedIn.status(), 200);
  const workspace = await (await configured.request.get(url + '/api/ehr/workspace')).json(), config = workspace.nursing.config;
  const settings = await configured.request.post(url + '/api/ehr/nursing/config', { data: { rows: config.rows, limits: { ...config.limits, heartRate: { ...config.limits.heartRate, normalLow: 50, normalHigh: 130, max: 300 } }, expectedVersion: config.version } });
  assert.equal(settings.status(), 200, await settings.text());
  const page = await configured.newPage(); page.setDefaultTimeout(10000); page.on('pageerror', error => errors.push(error.message));
  await page.goto(url + '/'); await page.locator('.user-menu').waitFor();
  await page.locator('.workarea-nav [data-care="patients"]').click(); await page.locator('#patient-scope').selectOption('all'); await page.locator(`[data-patient="${patientId}"]`).first().click();
  await page.locator('.care-nav [data-care="flowsheet"]').click();
  const normalReading = page.locator(`tr[data-nu-row="heartRate"] [data-vitals-id="${burst[0].id}"]`);
  assert.equal(await normalReading.evaluate(node => node.classList.contains('vital-flag')), false, 'The table uses the configured normal range');
  await normalReading.click();
  const detailValue = page.locator('#detail-dialog dt').filter({ hasText: /^Heart rate$/ }).locator('xpath=following-sibling::dd[1]');
  assert.equal(await detailValue.evaluate(node => node.classList.contains('vital-flag')), false, 'The detail reader uses the same configured normal range');
  await page.keyboard.press('Escape');
  await page.locator('[data-vitals="now"][data-vitals-unscheduled]').click(); await page.locator('#vital-heartRate').fill('270');
  const request = page.waitForRequest(request => request.url().endsWith('/api/ehr/vitals') && request.method() === 'POST');
  const saved = page.waitForResponse(response => response.url().endsWith('/api/ehr/vitals') && response.request().method() === 'POST');
  await page.locator('button[form="vitals-form"]').click();
  assert.equal((await request).postDataJSON().round, null);
  const response = await saved; assert.equal(response.status(), 200, await response.text());
  const data = await response.json();
  assert.equal(data.records.find(record => record.patient.id === patientId).vitals.findLast(set => set.values.heartRate === 270)?.values.heartRate, 270, 'A value accepted by the configured maximum passes both UI and server validation');
  await page.locator('#vitals-form').waitFor({ state: 'hidden' });
  checked.push({ language: 'en', width: 1440, scenario: 'configured normal range and maximum', status: 'pass' });
  console.log('PASS configured flowsheet limits: table/detail normal ranges agree; UI saves HR270 when maximum300');
  await configured.close();
  assert.deepEqual(errors, []);
  await writeFile(path.join(evidence, 'results.json'), JSON.stringify({ checked, errors }, null, 2));
} finally {
  await browser?.close();
  if (server.exitCode === null) { const stopped = once(server, 'exit'); server.kill(); await stopped; }
  assert.equal(path.dirname(directory), path.resolve(tmpdir()));
  await removeTestSite(directory);
}
