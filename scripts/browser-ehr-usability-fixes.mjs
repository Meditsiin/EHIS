import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { clickChartControl } from './browser-ehr-controls.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-usability-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: root, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let browser, output = '';
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 15000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('error', reject);
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  async function login(user, viewport) {
    const context = await browser.newContext({ viewport, locale: 'en-US', timezoneId: 'Europe/Tallinn' });
    const page = await context.newPage();
    await page.goto(url + '/');
    await page.locator(`.signin-accounts [data-user="${user}"]`).click();
    await page.locator('#signin-submit').click();
    await page.locator('.user-menu').waitFor();
    return page;
  }
  const doctor = await login('demo-andres', { width: 1440, height: 1000 });
  const lab = await login('demo-anneli', { width: 390, height: 650 });
  const opener = doctor.locator('[data-action="open-sidebar"]');
  if (await opener.isVisible()) await opener.click();
  await doctor.locator('.workarea-nav [data-care="patients"]').click();
  await clickChartControl(doctor.locator('[data-patient-scope="all"]'));
  await doctor.locator('[data-patient="DEMO-2048"]').first().click();
  await doctor.locator('.care-nav [data-care="lab"]').click();
  await doctor.locator('[data-order="renal"]').click();
  await doctor.locator('[data-action="confirm-order"]').click();
  await doctor.locator('#draft-components').waitFor({ state: 'hidden' });
  const workspace = await (await doctor.request.get(url + '/api/ehr/workspace')).json();
  const id = `order:DEMO-2048:${workspace.orders.at(-1).id}`;
  const item = lab.locator(`[data-staff-item="${id}"]`);
  assert.equal(await item.count(), 0, 'old worklist does not yet include new order');
  await lab.locator('[data-action="refresh-worklist"]').click();
  await item.waitFor();
  await lab.evaluate(() => { window.usabilityClicks = 0; document.addEventListener('click', event => { if (event.isTrusted) window.usabilityClicks++; }, true); });
  await item.click();
  await lab.locator('#staff-status').selectOption('Specimen received');
  const footer = lab.locator('dialog[open] .dialog-footer');
  const dialog = lab.locator('dialog[open]');
  await dialog.evaluate(element => { element.scrollTop = 100; });
  const bounds = await footer.boundingBox();
  assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 650, 'footer stays in narrow viewport while scrolling');
  await lab.locator('[data-action="save-staff"]').click();
  await lab.waitForFunction(() => document.querySelector('#staff-status')?.value === 'Specimen received' && !document.querySelector('dialog')?.hasAttribute('aria-busy'));
  assert.equal(await lab.locator('dialog[open] #staff-status').inputValue(), 'Specimen received');
  assert.ok(await lab.locator('dialog[open] [data-action="save-staff"]').isVisible());
  await lab.locator('#staff-status').selectOption('In progress');
  await lab.locator('[data-action="save-staff"]').click();
  await lab.waitForFunction(() => document.querySelector('#staff-status')?.value === 'In progress' && !document.querySelector('dialog')?.hasAttribute('aria-busy'));
  for (const [test, value] of Object.entries({ sodium: '132', potassium: '4.1', creatinine: '87', urea: '7.2', egfr: '65' })) await lab.locator(`[data-result-test="${test}"]`).fill(value);
  await lab.locator('[data-lab-result="release"]').click();
  await lab.locator('[data-lab-result="release"]').waitFor({ state: 'hidden' });
  const released = await (await lab.request.get(url + '/api/ehr/workspace')).json();
  assert.equal(released.labResults.find(row => row.id === id).status, 'Released');
  assert.equal(await lab.evaluate(() => window.usabilityClicks), 4, 'receive/process/release requires four clicks without reopening');
  await doctor.locator('.care-nav [data-care="medications"]').click();
  await doctor.locator('[data-action="new-prescription"]').first().click();
  await doctor.locator('#rx-search').fill('paracetamol');
  await doctor.locator('[data-rx-pick="paracetamol"]').first().click();
  await doctor.locator('#rx-dose').fill('1 g');
  await doctor.locator('#rx-frequency').selectOption('Once');
  assert.ok(await doctor.locator('#rx-times-field').isHidden(), 'one-time start replaces recurring daily times');
  await doctor.locator('button[form="rx-form"]').click();
  await doctor.locator('#rx-form').waitFor({ state: 'hidden' });
  const prescribed = await (await doctor.request.get(url + '/api/ehr/workspace')).json();
  assert.ok(prescribed.records.find(row => row.patient.id === 'DEMO-2048').medications.some(row => row.drugId === 'paracetamol' && row.frequency === 'Once'));
  const nurse = await login('demo-jaana', { width: 1440, height: 1000 });
  await nurse.locator('[data-nu-perform^="NUR-SEED-2|pain-check|"]').filter({ hasText: 'Record intervention now' }).click();
  await nurse.locator('#nu-note').fill('Extra pain reassessment regression');
  await nurse.locator('button[form="nu-perform-form"]').click();
  await nurse.locator('#nu-perform-form').waitFor({ state: 'hidden' });
  const recorded = await (await nurse.request.get(url + '/api/ehr/workspace')).json();
  assert.ok(recorded.nursing.entries.some(row => row.kind === 'intervention' && row.note === 'Extra pain reassessment regression' && Date.parse(row.time) === Date.parse(recorded.now)));
  const given = await nurse.request.post(url + '/api/ehr/doses', { headers: { 'X-Demo-Role': 'clinician' }, data: { patientId: 'DEMO-2048', medicationId: 'med-omeprazole', doseId: 'med-omeprazole@2026-12-04T08:00', action: 'given', time: '2026-12-04T10:30:00+02:00', wristband: 'DEMO-2048' } });
  assert.equal(given.status(), 200, await given.text());
  const held = await doctor.request.post(url + '/api/ehr/medications/med-amlodipine/pause', { headers: { 'X-Demo-Role': 'clinician' }, data: { reason: 'Pending attending review' } });
  assert.equal(held.status(), 200, await held.text());
  const measured = await nurse.request.post(url + '/api/ehr/vitals', { headers: { 'X-Demo-Role': 'clinician' }, data: { patientId: 'DEMO-2048', round: null, time: '2026-12-04T10:25:00+02:00', values: { heartRate: 96, systolic: 118, diastolic: 72, respiratoryRate: 18, spo2: 96, oxygen: false, temperature: 38.1, consciousness: 'A', pain: 3 } } });
  assert.equal(measured.status(), 200, await measured.text());
  await nurse.reload();
  await nurse.locator('.workarea-nav [data-care="patients"]').click();
  await clickChartControl(nurse.locator('[data-patient-scope="all"]'));
  await nurse.locator('[data-patient="DEMO-2048"]').first().click();
  await nurse.locator('.care-nav [data-care="medications"]').click();
  for (const view of ['day', 'week']) {
    await nurse.locator(`[data-med-view="${view}"]`).click();
    const row = nurse.locator(`.mar.${view} tr`).filter({ has: nurse.locator('[data-med="med-amlodipine"]') });
    assert.equal(await row.locator('.badge.amber').innerText(), 'Paused');
    const dose = nurse.locator(`.mar.${view} [data-dose="med-omeprazole@2026-12-04T08:00"]`);
    assert.equal(await dose.locator('time').innerText(), '10:30');
    assert.match(await dose.getAttribute('title'), /Planned 08:00/);
    assert.match(await dose.getAttribute('aria-label'), /10:30/);
  }
  await nurse.locator('.care-nav [data-care="flowsheet"]').click();
  const latestNews = nurse.locator('.fs-lane[data-nu-row="news2"] .fs-last');
  assert.match(await latestNews.innerText(), /2\s*4 Dec · 10:25/);
  await nurse.setViewportSize({ width: 390, height: 844 });
  assert.ok(await latestNews.evaluate(element => { const box = element.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && element.scrollWidth <= element.clientWidth; }), 'Latest observations fit a phone without scrolling the chart');
  // Keep the display-only fixture consistent across workspace and chart refreshes.
  const headerContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'et-EE', timezoneId: 'Europe/Tallinn' });
  await headerContext.addInitScript(() => localStorage.setItem('ehis.language', 'et'));
  await headerContext.route('**/api/ehr/**', async route => {
    const response = await route.fetch();
    // History arrives after the reader has opened a header panel.
    if (new URL(route.request().url()).pathname.endsWith('/DEMO-2048/chart')) await new Promise(resolve => setTimeout(resolve, 600));
    if (!(response.headers()['content-type'] || '').includes('application/json')) return route.fulfill({ response });
    const data = await response.json();
    const patient = data.record?.patient?.id === 'DEMO-2048' ? data.record.patient :
      data.records?.find(row => row.patient.id === 'DEMO-2048')?.patient;
    if (patient) patient.directives = { resuscitation: 'Do not attempt resuscitation', limitations: [], organDonor: 'Not recorded', decidedAt: '2026-12-01T10:00:00+02:00', decidedBy: 'Test physician' };
    await route.fulfill({ response, json: data });
  });
  const header = await headerContext.newPage();
  await header.goto(url + '/');
  await header.locator('.signin-accounts [data-user="demo-andres"]').click();
  await header.locator('#signin-submit').click();
  await header.locator('.user-menu').waitFor();
  if (await header.locator('[data-action="open-sidebar"]').isVisible()) await header.locator('[data-action="open-sidebar"]').click();
  await header.locator('.workarea-nav [data-care="patients"]').click();
  await clickChartControl(header.locator('[data-patient-scope="all"]'));
  await header.locator('[data-patient="DEMO-2048"]').first().click();
  async function checkPopover(placement = 'below') {
    await header.waitForFunction(placement => {
      const trigger = document.querySelector('.pc-alert-directives').getBoundingClientRect();
      const popover = document.querySelector('#pc-pop-directives');
      if (!popover.matches(':popover-open') || getComputedStyle(popover).visibility === 'hidden') return false;
      const box = popover.getBoundingClientRect();
      const gap = placement === 'below' ? box.top - trigger.bottom : trigger.top - box.bottom;
      return Math.abs(gap - 4) < 1 && box.left < trigger.right && box.right > trigger.left && box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight;
    }, placement);
  }
  for (const width of [800, 1024, 1440, 390]) {
    await header.setViewportSize({ width, height: 900 });
    for (const view of ['chart', 'documentation', 'lab']) {
      await header.locator(`.care-nav [data-care="${view}"]`).click();
      assert.match(await header.locator('.header-patient-meta').innerText(), /99000002048/);
      assert.match(await header.locator('.header-patient-location').innerText(), /4B.*12/);
      if (width > 780) {
        const height = (await header.locator('.header-patient').boundingBox()).height;
        assert.ok(height <= 68, `patient header is ${height}px at ${width} in ${view}`);
        assert.doesNotMatch(await header.locator('.pc-header-strip').innerText(), /Tervisekassa|Plaaniline ravijuht/);
        await header.locator('[popovertarget="pc-pop-context"]').click();
        await header.locator('#pc-pop-context:popover-open').waitFor();
        await header.locator('[data-history-loading]').waitFor({ state: 'detached' });
        assert.equal(await header.locator('#pc-pop-context:popover-open').count(), 1, 'Loading history keeps the open header panel');
        assert.match(await header.locator('#pc-pop-context').innerText(), /Plaaniline ravijuht/);
        assert.equal(await header.locator('.pc-header-strip .pc-insurance').count(), 0, 'Valid insurance takes no space in the header');
        await header.locator('[popovertarget="pc-pop-context"]').click();
        if (view === 'chart' && [800, 1024].includes(width)) {
          assert.ok(await header.locator('.pc-alert-directives').isVisible());
          await header.screenshot({ path: path.join(tmpdir(), `ehr-compact-header-${width}.png`) });
        }
      }
      const dnr = header.locator('.pc-alert-directives');
      assert.equal((await dnr.innerText()).trim(), 'DNR');
      assert.match(await dnr.getAttribute('title'), /01\.12 T\. physician/);
      assert.ok(await dnr.evaluate(el => { const box = el.getBoundingClientRect(); return el.scrollWidth <= el.clientWidth && box.left >= el.closest('.header-patient-context').getBoundingClientRect().left && box.right <= innerWidth; }), `DNR clipped at ${width} in ${view}`);
      await dnr.click();
      await checkPopover();
      assert.match(await header.locator('#pc-pop-directives').innerText(), /Test physician/);
      if (view === 'chart' && [390, 800].includes(width)) await header.screenshot({ path: path.join(tmpdir(), `ehr-header-popover-${width}.png`) });
      await dnr.click();
      if (width > 780) {
        const badge = header.locator('.header-patient [data-spc-hub="screening"]').first();
        assert.equal(await badge.innerText(), 'Sõeluuring');
        assert.match(await badge.getAttribute('title'), /Sõeluuring vajalik:/);
        assert.equal(await badge.getAttribute('aria-label'), await badge.getAttribute('title'));
        await badge.scrollIntoViewIfNeeded();
        assert.ok(await badge.evaluate(el => {
          const box = el.getBoundingClientRect(), parent = el.closest('.header-patient').getBoundingClientRect();
          return el.scrollWidth <= el.clientWidth && box.left >= parent.left && box.right <= parent.right;
        }), `screening badge clipped at ${width} in ${view}`);
      }
    }
  }
  await header.setViewportSize({ width: 800, height: 900 });
  const dnr = header.locator('.pc-alert-directives');
  await dnr.click();
  await checkPopover();
  await dnr.click();
  // Move only the trigger to exercise edge positioning and scroll repositioning.
  await dnr.evaluate(el => { Object.assign(el.style, { position: 'fixed', left: 'auto', right: '2px', bottom: '2px', zIndex: '100' }); });
  await dnr.click();
  await checkPopover('above');
  await dnr.evaluate(el => { el.style.bottom = '32px'; document.dispatchEvent(new Event('scroll')); });
  await checkPopover('above');
  await headerContext.close();
  console.log('Staff worklist refresh, complete four-click lab workflow and mobile footer: PASS');
  console.log('One-time prescribing and explicit extra nursing intervention: PASS');
  console.log('Active hold and actual administration time in day and week charts: PASS');
} finally {
  if (server.exitCode === null && server.signalCode === null) { const exited = once(server, 'exit'); server.kill('SIGKILL'); await exited; }
  await browser?.close();
  assert.equal(path.dirname(directory), path.resolve(tmpdir()));
  assert.ok(path.basename(directory).startsWith('ehr-usability-'));
  await removeTestSite(directory);
}
