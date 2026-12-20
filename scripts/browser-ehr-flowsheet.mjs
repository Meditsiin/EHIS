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
import { clickChartControl } from './browser-ehr-controls.mjs';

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
  // Medicines on the flowsheet: a tablet given 20 minutes late, and a fluid infusion running for another patient.
  const infusionPatient = 'DEMO-2051';
  await api('doses', { patientId, medicationId: 'med-amlodipine', doseId: 'med-amlodipine@2026-12-05T08:00', action: 'given', time: '2026-12-05T06:20:00.000Z' });
  await api('infusions', { patientId: infusionPatient, medicationId: 'leo-fluids', action: 'started', time: '2026-12-05T07:00:00.000Z' });
  // A lactate sample taken and not yet resulted.
  const sample = (await api('orders', { patientId: infusionPatient, testIds: ['lactate'], timing: 'now', priority: 'routine' })).orders.at(-1);
  await api('staff', { id: `order:${infusionPatient}:${sample.id}`, patientId: infusionPatient, role: 'laboratory', status: 'Collected' });
  await api('orders', { patientId, testIds: ['sodium'], timing: 'scheduled', scheduledAt: '2026-12-05T10:00:00.000Z', priority: 'routine' });
  await api('specialties', { patientId, encounterId: 'current', kind: 'respiratorySupport', values: {
    changedAt: '2026-12-05T07:15:00.000Z', mode: 'Invasive mechanical ventilation', ventilatorMode: 'PSV', tidalVolume: 250, setRate: 12, peep: 8, fio2: 50,
  } });
  await seed.close();

  for (const language of ['en', 'et']) for (const width of [1440, 820, 390]) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: 900 }, reducedMotion: width === 1440 ? 'no-preference' : 'reduce' });
    await context.addInitScript(language => localStorage.setItem('ehis.language', language), language);
    await context.request.post(url + '/api/ehr/session', { data: { userId: width === 820 ? 'demo-jaana' : 'demo-andres', password: demoPassword } });
    const page = await context.newPage(); page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url + '/'); await page.locator('.user-menu').waitFor();
    if (await page.locator('[data-action="open-sidebar"]').isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(page.locator('[data-patient-scope="all"]')); await page.locator(`[data-patient="${patientId}"]`).first().click();
    if (width === 1440) {
      await page.locator('.care-nav [data-care="icu"]').waitFor();
      for (const desktopWidth of [1440, 1280]) {
        await page.setViewportSize({ width: desktopWidth, height: 900 });
        assert.ok(await page.evaluate(() => {
          const nav = document.querySelector('.care-nav-views');
          return nav.clientWidth > 0 && nav.scrollWidth <= nav.clientWidth;
        }), 'All patient tabs including intensive care fit beside TJT at ' + desktopWidth + 'px');
      }
      await page.setViewportSize({ width, height: 900 });
    }
    await page.locator('.care-nav [data-care="flowsheet"]').click();
    const scrollVertically = async target => {
      await page.setViewportSize({ width, height: 560 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await target.hover();
      const before = await page.evaluate(() => window.scrollY);
      await page.mouse.wheel(0, 100);
      await page.waitForFunction(y => window.scrollY > y, before);
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => window.scrollTo(0, 0));
    };
    const overview = page.locator('.fs-overview');
    await overview.waitFor();
    if (width === 820) {
      const compactSidebar = page.locator('.workarea-shell.sidebar-collapsed');
      const toggle = page.locator('[data-action="toggle-sidebar"]');
      assert.equal(await compactSidebar.count(), 1);
      await toggle.click();
      await compactSidebar.waitFor({ state: 'detached' });
      await toggle.click();
      assert.equal(await compactSidebar.count(), 1);
      assert.equal(await page.evaluate(() => localStorage.getItem('ehr.sidebarCollapsed')), null);
    }
    assert.equal(await page.locator('.flowsheet-panel table').count(), 0, 'Overview shows a single timeline');
    const support = overview.locator('[data-nu-row="respiratory"] .fs-support');
    assert.match(await support.innerText(), /PSV.*250 mL.*PEEP 8.*50/);
    assert.ok(await support.evaluate(node => getComputedStyle(node).fontWeight === '400' && node.scrollWidth <= node.clientWidth));
    await overview.locator('.fs-readout:visible').first().waitFor();
    assert.ok(await overview.locator('[data-nu-track]').evaluateAll(tracks => tracks.every(track => {
      const area = track.getBoundingClientRect();
      const labels = [...track.querySelectorAll('.fs-readout')].filter(n => getComputedStyle(n).visibility === 'visible').map(n => n.getBoundingClientRect());
      return labels.every((box, i) => box.left >= area.left - 2 && box.right <= area.right + 2 && (!i || box.left > labels[i - 1].right));
    })), 'Inline readings fit the timeline without collisions');
    assert.ok(await page.locator('.care-nav-views').evaluate(nav => {
      const bounds = nav.getBoundingClientRect(), selected = nav.querySelector('[aria-current]').getBoundingClientRect();
      return new Set([...nav.children].map(node => node.offsetTop)).size === 1 && selected.left >= bounds.left - 1 && selected.right <= bounds.right + 1;
    }), 'The tabs stay in one row and reveal the selection');
    assert.equal(await page.locator('.fs-axis .fs-edge:visible').count(), 2, 'The axis shows both ends on narrow screens');
    assert.equal(await page.locator('[data-nu-mode="graph"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.flowsheet-dot.planned').count(), 0);
    assert.equal(await page.locator('[data-nu-shift="0"],.flowsheet-period').count(), 0, 'No duplicate date range or inactive return action');
    assert.deepEqual(await page.locator('.fs-navigation [data-nu-shift]').evaluateAll(nodes => nodes.map(n => n.dataset.nuShift)), ['1', '-1']);
    assert.equal(await page.locator('[data-nu-step], [data-nu-latest]').count(), 0);
    assert.ok(await overview.locator('h3.fs-group').count() >= 3);
    const pulse = overview.locator('[data-nu-row="heartRate"]');
    const readingDate = language === 'et' ? '5. dets' : '5 Dec';
    const bp = overview.locator('[data-nu-row="bp"]');
    assert.ok(await bp.locator('.fs-readout').count() <= 4, 'Stable blood pressure has sparse reference labels');
    assert.ok(await bp.locator('circle title').count() >= 2 * readings.length, 'Each pressure sample retains hover details');
    assert.match(await pulse.locator('.fs-last').innerText(), /↑/);
    if (width === 390) {
      const row = await pulse.boundingBox(), graph = await pulse.locator('.fs-plot').boundingBox();
      assert.ok(graph.width > row.width * .55, 'Graph has most of the phone width');
    }
    assert.ok(await page.locator('.fs-ranges').evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Range controls fit');
    assert.ok(await page.locator('[data-nu-row="heartRate"] circle').evaluateAll(nodes =>
      nodes.every((n, i) => !i || n.cx.baseVal.value < nodes[i - 1].cx.baseVal.value)), 'Newer measurements fall to the left');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: path.join(evidence, `${language}-${width}-overview.png`), fullPage: true });
    if (width === 1440) {
      const plot = pulse.locator('.fs-plot'), area = await plot.boundingBox();
      const start = Number(await overview.getAttribute('data-origin'));
      const move = async (x, y) => {
        await plot.hover();
        await page.mouse.wheel(x, y);
      };
      // Simulate one continuous gesture, with an input on each of 24 frames.
      // Count DOM rebuilds rather than asserting hardware-dependent frame times.
      const swipe = await page.evaluate(async () => {
        const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const panels = new Set(), intervals = [];
        const start = performance.now();
        let last = await nextFrame();
        for (let i = 0; i < 24; i++) {
          const track = document.querySelector('[data-nu-row="heartRate"] .fs-plot');
          panels.add(track.closest('.flowsheet-panel'));
          track.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 8 }));
          const now = await nextFrame();
          intervals.push(now - last);
          last = now;
        }
        const requests = performance.getEntriesByType('resource').filter(entry =>
          entry.startTime >= start && ['fetch', 'xmlhttprequest'].includes(entry.initiatorType)).length;
        return { panels: panels.size, requests, medianMs: Math.round(intervals.sort((a, b) => a - b)[12]), totalMs: Math.round(last - start) };
      });
      console.log('24-frame swipe', language, swipe);
      assert.ok(swipe.panels <= 3, 'A continuous swipe reuses the buffered chart');
      const expected = start - 6 * 3600000;
      const checkPeriod = async () => {
        assert.equal(Number(await overview.getAttribute('data-origin')), expected);
        assert.equal(await pulse.locator('.fs-last strong, .fs-last button').innerText(), '78');
        assert.equal(await pulse.locator('.fs-last small').innerText(), `${readingDate} · 03:00`);
        assert.ok(await plot.evaluate((el, time) => {
          const box = el.getBoundingClientRect();
          const dot = el.querySelector(`circle[data-nu-point="${time}"]`).getBoundingClientRect();
          // 03:00 is 90 minutes from the left edge at 04:30, in a 24-hour window.
          return Math.abs(dot.left + dot.width / 2 - box.left - box.width / 16) < 2;
        }, routine[8].time), 'The dot stays aligned with its timestamp during and after panning');
        assert.ok(await plot.evaluate(el => {
          const line = el.querySelector('polyline.fs-value');
          const last = line.points.getItem(line.points.numberOfItems - 1);
          return last.matrixTransform(line.getScreenCTM()).x < el.getBoundingClientRect().left;
        }), 'The pulse line continues toward the next reading while moving and at rest');
      };
      await checkPeriod();
      await page.locator('.fs-overview:not([data-buffer-duration])').waitFor();
      await checkPeriod();
      await page.locator('[data-nu-shift="0"]').click();
      await scrollVertically(plot);
      assert.equal(Number(await overview.getAttribute('data-origin')), start, 'The wheel scrolls the page over a plot');
      // Precision touchpads emit sequences of small pixel deltas without
      // moving the pointer, including after the first frame redraws the plot.
      const origin = () => overview.evaluate(el => Number(el.dataset.origin));
      const waitForPan = async (before, direction) => page.waitForFunction(({ before, direction }) =>
        (Number(document.querySelector('.fs-overview').dataset.origin) - before) * direction > 0,
      { before, direction }, { timeout: 2500 });
      await plot.hover();
      const top = await page.evaluate(() => scrollY);
      await page.mouse.wheel(8, 1);
      await waitForPan(start, -1);
      const firstPan = await origin();
      for (let i = 0; i < 4; i++) await page.mouse.wheel(2, 0);
      await waitForPan(firstPan, -1);
      const afterSwipe = await origin();
      await page.mouse.wheel(-8, -1);
      await waitForPan(afterSwipe, 1);
      assert.equal(await page.evaluate(() => scrollY), top, 'Horizontal swipes do not also scroll the page');
      const beforeLabel = await origin();
      await pulse.locator('.fs-name').hover();
      await page.mouse.wheel(8, 0);
      await waitForPan(beforeLabel, -1);
      const beforeFollowup = await origin();
      await plot.dispatchEvent('wheel', { deltaX: 8, bubbles: true, cancelable: false });
      await waitForPan(beforeFollowup, -1);
      await page.locator('[data-nu-shift="0"]').click();
      await move(95, 0);
      await page.waitForFunction(start => Number(document.querySelector('.fs-overview').dataset.origin) < start, start);
      const step = 60 * 60000;
      assert.equal(Number(await overview.getAttribute('data-origin')), start - step);
      assert.equal(await page.locator('.fs-head output').innerText(), language === 'et' ? 'Perioodi viimane väärtus' : 'Last in period');
      assert.ok(await page.locator('.flowsheet-panel').evaluate(panel => {
        const style = getComputedStyle(panel);
        return style.opacity === '1' && style.animationName === 'none';
      }), 'Panning never restarts the entrance fade');
      await move(-140, 0);
      await page.waitForFunction(start => Number(document.querySelector('.fs-overview').dataset.origin) === start, start);
      await page.keyboard.down('Shift');
      await move(0, 100);
      await page.keyboard.up('Shift');
      await page.locator('[data-nu-shift="0"]').waitFor();
      assert.equal(Number(await overview.getAttribute('data-origin')), start - step, 'Shift + wheel pans one hour in the day view');
      await page.locator('[data-nu-shift="0"]').click();
      await page.mouse.move(area.x + 300, area.y + 20);
      await page.mouse.down();
      await page.mouse.move(area.x + 180, area.y + 20, { steps: 6 });
      await page.mouse.up();
      await page.locator('[data-nu-shift="0"]').waitFor();
      assert.equal((start - Number(await overview.getAttribute('data-origin'))) % 300000, 0, 'Dragging snaps to five minutes');
      assert.equal(await page.locator('.fs-inspecting').count(), 0, 'Dragging pans without selecting a reading');
      await page.locator('[data-nu-shift="0"]').click();
      await page.locator('.fs-inspect').press('Enter');
      await page.locator('.fs-select [data-nu-cursor=""]').last().click();
      for (const [range, minutes] of [['1h', 10], ['6h', 30], ['72h', 180], ['7d', 360]]) {
        await page.locator(`[data-nu-range="${range}"]`).click();
        await move(95, 0);
        await page.locator('[data-nu-shift="0"]').waitFor();
        assert.equal(Number(await overview.getAttribute('data-origin')), start - minutes * 60000, range);
        await page.locator('[data-nu-shift="0"]').click();
      }
      await page.locator('[data-nu-range="24h"]').click();
    }
    // The tight five-minute cluster is directly reachable on small screens, too.
    await pulse.locator('circle.fs-zoom').last().click();
    assert.equal(await page.locator('[data-nu-range="1h"]').getAttribute('aria-pressed'), 'true');
    await page.locator('.fs-select [data-nu-cursor=""]:not([data-nu-step])').click();
    await page.locator('[data-nu-range="24h"]').click();
    await pulse.locator(`circle[data-nu-point="${routine[0].time}"]`).click();
    await page.locator('[data-nu-range="1h"]').click();
    assert.match(await page.locator('.fs-head output').innerText(), /11:00/);
    await page.locator('[data-nu-mode="table"]').click();
    const picked = page.locator('thead th.fs-selected-time');
    assert.equal(await picked.getAttribute('data-nu-time'), routine[0].time);
    assert.ok(await picked.evaluate(cell => {
      const box = cell.getBoundingClientRect();
      return box.left >= cell.parentElement.cells[0].getBoundingClientRect().right - 1 &&
        box.right <= cell.closest('.flowsheet-scroll').getBoundingClientRect().right + 1;
    }), 'The selected historical column is visible');
    await page.locator('[data-nu-mode="graph"]').click();
    assert.match(await page.locator('.fs-head output').innerText(), /11:00/);
    await page.locator('[data-nu-shift="0"]').click();
    await page.locator('[data-nu-range="24h"]').click();
    await page.locator('[data-nu-plan-ahead]').click();
    assert.equal(await page.locator('.fs-axis .fs-edge:visible').count(), 2, 'The planned period keeps both endpoints');
    assert.ok(await page.locator('.fs-axis').evaluate(svg => {
      const rect = svg.getBoundingClientRect();
      const labels = [...svg.querySelectorAll('text')].map(t => t.getBoundingClientRect()).filter(b => b.width);
      return labels.every((a, i) => a.left >= rect.left - 3 && a.right <= rect.right + 3 && labels.slice(i + 1).every(b =>
        a.bottom <= b.top + 2 || b.bottom <= a.top + 2 || a.right <= b.left || b.right <= a.left));
    }), 'Extended axis labels fit without overlap');
    assert.equal(await page.locator('[data-nu-row="lab:sodium"] .flowsheet-dot.planned').count(), 1);
    assert.ok(await overview.evaluate(el => {
      const now = el.querySelector('.flowsheet-now').getBoundingClientRect().left;
      const upcoming = el.querySelector('.flowsheet-dot.planned').getBoundingClientRect();
      const shaded = el.querySelector('.fs-future').getBoundingClientRect();
      return upcoming.left < now && Math.abs(shaded.right - now) < 1;
    }), 'Future events are on the shaded left side');
    await page.locator('[data-nu-row="lab:sodium"] .flowsheet-dot.planned').click();
    assert.match(await page.locator('.fs-head output').innerText(), /12:00/);
    await page.screenshot({ path: path.join(evidence, `${language}-${width}-ahead.png`), fullPage: true });
    await page.locator('[data-nu-plan-ahead]').click();
    await page.locator('[data-nu-range="1h"]').click();
    const plot = page.locator('.fs-lane[data-nu-row="heartRate"] .nursing-spark');
    assert.deepEqual(await page.locator('.fs-axis .fs-edge').allTextContents(), ['10:30', '09:30']);
    await plot.locator('circle').nth(2).click();
    assert.match(await page.locator('.fs-head output').innerText(), /10:10/);
    assert.deepEqual(await page.locator('.fs-select [data-nu-step]').evaluateAll(nodes => nodes.map(n => n.dataset.nuStep)), ['1', '-1']);
    const selectedReading = page.locator(`[data-nu-row="heartRate"] .fs-inspecting [data-vitals-id="${burst[2].id}"]`);
    await selectedReading.click();
    assert.match(await page.locator('dialog[open]').innerText(), /10:10/);
    await page.keyboard.press('Escape');
    await page.locator('.fs-select button:has(.fs-right)').click();
    assert.match(await page.locator('.fs-head output').innerText(), /10:05/);
    await page.locator('.fs-select button:has(.fs-left)').click();
    assert.match(await page.locator('.fs-head output').innerText(), /10:10/);
    await page.locator('[data-nu-step="1"]').focus(); await page.keyboard.press('Enter');
    assert.match(await page.locator('.fs-head output').innerText(), /10:15/);
    await page.keyboard.press('Enter');
    assert.match(await page.locator('.fs-head output').innerText(), /10:20/, 'Navigation keeps keyboard focus');
    assert.equal(await plot.locator('.fs-readout.selected:visible').textContent(), '124 ↑');
    await page.screenshot({ path: path.join(evidence, `${language}-${width}-selected.png`), fullPage: true });
    for (let i = 0; i < 3 && await page.locator('[data-nu-step="1"]').isEnabled(); i++) await page.keyboard.press('Enter');
    assert.equal(await page.locator('[data-nu-step="1"]').isDisabled(), true);
    assert.equal(await page.locator('[data-nu-step="-1"]').evaluate(node => node === document.activeElement), true, 'Focus stays on the enabled step at the end');
    await page.locator('.fs-select [data-nu-cursor=""]').last().click();
    assert.equal(await page.locator('.fs-inspecting,.fs-cursor').count(), 0);
    if (width === 820) {
      await page.locator('[data-nu-range="7d"]').click();
      assert.equal(await page.locator('.fs-axis .fs-edge:visible').count(), 2);
      await page.screenshot({ path: path.join(evidence, `${language}-${width}-week.png`), fullPage: true });
      const oldest = pulse.locator('circle[data-nu-point]').first();
      const instant = await oldest.getAttribute('data-nu-point');
      await oldest.click();
      await page.locator('[data-nu-mode="table"]').click();
      assert.equal(await picked.getAttribute('data-nu-time'), instant);
      const historicalHeaders = page.locator('thead th[data-nu-time]');
      assert.equal(await historicalHeaders.count(), 24, 'A historical jump loads only the surrounding batch');
      await page.screenshot({ path: path.join(evidence, `${language}-${width}-history.png`), fullPage: true });
      const previous = await historicalHeaders.first().getAttribute('data-nu-time');
      await page.locator('.flowsheet-scroll').evaluate(el => { el.scrollLeft = 0; });
      await historicalHeaders.nth(24).waitFor();
      assert.ok(Date.parse(await historicalHeaders.first().getAttribute('data-nu-time')) > Date.parse(previous),
        'Newer columns load on the left after a jump into history');
      await page.locator('[data-nu-mode="graph"]').click();
      if (await page.locator('[data-nu-shift="0"]').count()) await page.locator('[data-nu-shift="0"]').click();
    }
    await page.locator('.fs-hidden summary').click();
    assert.ok(await page.locator('.fs-hidden p').isVisible());
    await page.locator('[data-nu-mode="table"]').click();
    const table = page.locator('table.flowsheet');
    await table.waitFor();
    assert.equal(await page.locator('[data-nu-shift], [data-nu-range], [data-nu-step]').count(), 0, 'Table has no paging controls');
    const headers = table.locator('thead th[data-nu-time]');
    const initial = await headers.count();
    assert.equal(initial, 24, 'A long visit initially paints just the newest batch');
    const scroll = table.locator('xpath=..');
    assert.equal(await table.locator('tbody tr:visible:not(:has(td:not(.flowsheet-empty)))').count(), 0);
    await page.screenshot({ path: path.join(evidence, `${language}-${width}-table.png`), fullPage: true });
    const compact = page.locator('[data-nu-compact]');
    assert.equal(await compact.isChecked(), true);
    const visible = table.locator('tr[data-nu-row]:visible');
    const before = await visible.count();
    assert.ok(await visible.evaluateAll(rows => rows.every(row => [...row.cells].slice(1).some(cell =>
      !cell.classList.contains('flowsheet-empty') && cell.getBoundingClientRect().left < row.closest('.flowsheet-scroll').getBoundingClientRect().right))));
    await compact.uncheck();
    assert.ok(await visible.count() > before);
    const bar = page.locator('.fs-scrollbar');
    if (width === 1440) {
      const box = await bar.boundingBox();
      assert.ok(box.height >= 14, 'A mouse user can drag the scrollbar above the table');
      await page.mouse.move(box.x + 30, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + 160, box.y + box.height / 2, { steps: 8 });
      await page.mouse.up();
      await page.waitForFunction(() => document.querySelector('.flowsheet-scroll').scrollLeft > 50);
      await scroll.evaluate(el => { el.scrollLeft = 0; });
      await page.waitForFunction(() => document.querySelector('.fs-scrollbar').valueAsNumber < 1);
    }
    if (width === 1440) {
      await headers.first().hover();
      await page.keyboard.down('Shift');
      await page.mouse.wheel(0, 180);
      await page.keyboard.up('Shift');
      await page.waitForFunction(() => document.querySelector('.fs-scrollbar').valueAsNumber > 50);
    }
    if (width === 1440) {
      await scroll.evaluate(el => { el.scrollLeft = 0; });
      const tile = table.locator('[data-nu-row="heartRate"] td').nth(3);
      await scrollVertically(tile);
      assert.equal(await scroll.evaluate(el => el.scrollLeft), 0, 'The wheel scrolls the page over a data cell');
      const height = await page.evaluate(() => document.scrollingElement.scrollHeight + 150);
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => document.scrollingElement.scrollHeight <= innerHeight);
      await tile.hover();
      await page.mouse.wheel(0, 120);
      await page.waitForFunction(() => document.querySelector('.flowsheet-scroll').scrollLeft > 50);
      await page.mouse.wheel(0, -180);
      await page.waitForFunction(() => document.querySelector('.flowsheet-scroll').scrollLeft === 0);
      await page.setViewportSize({ width, height: 900 });
      await tile.hover();
      await page.mouse.wheel(150, 0);
      await page.waitForFunction(() => document.querySelector('.flowsheet-scroll').scrollLeft > 50);
      const box = await tile.boundingBox();
      const left = await scroll.evaluate(el => el.scrollLeft);
      await page.mouse.move(box.x + 30, box.y + 18);
      await page.mouse.down();
      await page.mouse.move(box.x - 70, box.y + 18, { steps: 5 });
      await page.mouse.up();
      assert.ok(await scroll.evaluate(el => el.scrollLeft) > left + 50);
      assert.equal(await page.locator('dialog[open]').count(), 0);
    }
    await compact.check();
    const recent = await headers.first().getAttribute('data-nu-time');
    await scroll.evaluate(node => { node.scrollLeft = node.scrollWidth; });
    await headers.nth(initial).waitFor();
    assert.equal(await headers.first().getAttribute('data-nu-time'), recent);
    const loaded = await headers.evaluateAll(nodes => nodes.map(n => Date.parse(n.dataset.nuTime)));
    assert.ok(loaded.every((value, i) => !i || loaded[i - 1] > value), 'Scrolling right adds only older instants');
    await compact.uncheck();
    await scroll.evaluate(node => { node.scrollLeft = 0; });
    const heartRate = () => table.locator('tr[data-nu-row="heartRate"]');
    const values = () => heartRate().locator('td .flowsheet-value').evaluateAll(nodes => nodes.map(node => { const copy = node.cloneNode(true); copy.querySelectorAll('.flowsheet-flag').forEach(flag => flag.remove()); return copy.textContent; }));
    assert.equal(await table.locator('[data-nu-row="respiratory"] .flowsheet-event').evaluate(node => getComputedStyle(node).fontWeight), '400');
    const shown = (await values()).map(value => value.trim()).filter(Boolean);
    for (const reading of readings) assert.ok(shown.includes(String(reading.value)), `${language}/${width}: ${reading.value} at ${reading.time} stays visible`);
    const times = await table.locator('thead th[data-nu-time]').evaluateAll(nodes => nodes.map(node => node.dataset.nuTime));
    for (const reading of readings) assert.ok(times.some(time => Date.parse(time) === Date.parse(reading.time)), `${language}/${width}: exact timestamp ${reading.time} has a column`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'Dense observations scroll within the table instead of widening the page');
    assert.equal(await heartRate().locator('th[scope="row"]').evaluate(node => getComputedStyle(node).position), 'sticky', 'Parameter labels remain visible while scrolling time');
    assert.equal(await table.locator('thead th[data-nu-time]').first().evaluate(node => getComputedStyle(node).position), 'sticky', 'Time headers remain visible while scrolling parameters');
    await scroll.evaluate(node => { node.scrollLeft = 400; });
    const sticky = await heartRate().locator('th[scope="row"]').boundingBox(), area = await scroll.boundingBox();
    assert.ok(sticky && area && sticky.x >= area.x - 1 && sticky.x + sticky.width <= area.x + area.width + 1, 'Row label stays inside horizontal viewport');
    await scroll.evaluate(node => { node.scrollLeft = 0; });
    // The time header follows the page under the sticky chart header, so a dose far down the sheet keeps its time.
    assert.equal(await table.locator('thead th.flowsheet-current').count(), 0, 'No empty column for the current time');
    await table.locator('tr[data-nu-med]:visible').last().scrollIntoViewIfNeeded(); await page.mouse.move(10, 300); await page.mouse.wheel(0, 400);
    await page.waitForFunction(() => { const head = document.querySelector('table.flowsheet thead th[data-nu-time]').getBoundingClientRect(), row = [...document.querySelectorAll('table.flowsheet tr[data-nu-med]')].filter(el => el.offsetHeight).at(-1).getBoundingClientRect(); return row.top < innerHeight && head.bottom > 0 && head.top >= 0 && head.bottom <= row.top + 1; });
    await page.screenshot({ path: path.join(evidence, `${language}-${width}-scrolled.png`) });
    if (width === 820) {
      await page.setViewportSize({ width, height: 480 });
      await page.evaluate(() => scrollTo(0, document.querySelector('.flowsheet-scroll').offsetTop + 50));
      await page.waitForFunction(() => {
        const chart = document.querySelector('.chart-head').getBoundingClientRect();
        const table = document.querySelector('.flowsheet-scroll').getBoundingClientRect();
        const times = document.querySelector('.flowsheet thead th[data-nu-time]').getBoundingClientRect();
        const bar = document.querySelector('.fs-scrollbar').getBoundingClientRect();
        return table.top < chart.bottom && Math.abs(bar.top - chart.bottom) < 2 && Math.abs(times.top - bar.bottom) < 2;
      });
      await page.setViewportSize({ width, height: 900 });
    }
    await page.evaluate(() => scrollTo(0, 0));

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
    await page.locator('[data-nu-range="1h"]').click();
    const readingsInPlot = async () => (await plot.locator('.fs-readout').allTextContents()).map(text => text.replace(/ [↑↓]$/, ''));
    for (const reading of burst) assert.ok((await readingsInPlot()).includes(String(reading.value)));
    for (const reading of routine) assert.ok(!(await readingsInPlot()).includes(String(reading.value)));
    await page.locator('.fs-navigation button:has(.fs-right)').click();
    assert.ok(await page.locator('[data-nu-shift="0"]').isVisible());
    assert.deepEqual(await page.locator('.fs-axis .fs-edge').allTextContents(), ['09:30', '08:30']);
    assert.equal(await pulse.locator('.fs-last small').innerText(), `${readingDate} · 09:00`);
    assert.ok(await pulse.locator('.fs-last').evaluate(cell => cell.scrollWidth <= cell.clientWidth + 1),
      'The full historical timestamp fits the latest-value column');
    assert.equal(await plot.locator('circle').count(), 1, 'Only the 09:00 reading has a visible dot');
    assert.ok(await plot.locator('polyline.fs-value').evaluate(line => {
      const points = [...line.points];
      return points.length === 3 && points[0].x > 100 && points[1].x === 50 && points[2].x < 0 &&
        getComputedStyle(line.ownerSVGElement).overflow === 'hidden';
    }), 'The single pulse reading connects to both neighbours and clips at the plot edges');
    await page.screenshot({ path: path.join(evidence, `${language}-${width}-trend-edges.png`), fullPage: true });
    await page.locator('.fs-navigation button:has(.fs-left)').click();
    assert.deepEqual(await page.locator('.fs-axis .fs-edge').allTextContents(), ['10:30', '09:30']);
    await page.locator('[data-nu-shift="-1"]').click(); await page.locator('[data-nu-shift="-1"]').click();
    assert.equal(await plot.count(), 0, 'An empty period never carries forward the previous hour');
    await page.locator('[data-nu-shift="0"]').click();
    for (const reading of burst) assert.ok((await readingsInPlot()).includes(String(reading.value)));
    await page.locator('[data-nu-range="6h"]').click();
    for (const reading of burst) assert.ok((await readingsInPlot()).includes(String(reading.value)));
    await page.screenshot({ path: path.join(evidence, `${language}-${width}-6h.png`), fullPage: true });
    await page.locator('[data-nu-range="24h"]').click();
    assert.equal(await page.locator('svg[data-nu-med="med-amlodipine"] circle.flowsheet-dot.given').count(), 1, 'The graph marks the given dose in its medicine row');
    await page.locator('[data-nu-plan-ahead]').click();
    assert.ok(await page.locator('line.flowsheet-now').count(), 'The overview separates upcoming events from the past');
    await page.screenshot({ path: path.join(evidence, `${language}-${width}-graph.png`), fullPage: true });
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
  await page.locator('.workarea-nav [data-care="patients"]').click(); await clickChartControl(page.locator('[data-patient-scope="all"]')); await page.locator(`[data-patient="${patientId}"]`).first().click();
  await page.locator('.care-nav [data-care="flowsheet"]').click();
  await page.locator('[data-nu-mode="table"]').click();
  await page.locator('[data-nu-compact]').uncheck();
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
  // Each medicine given in the window has its own row: a dose opens its administration, an infusion is a line with its rate.
  const dose = page.locator('tr[data-nu-med="med-amlodipine"] button.dose-chip.given[data-dose="med-amlodipine@2026-12-05T08:00"]');
  assert.equal(await dose.count(), 1, 'The given tablet is a chip in its medicine row');
  assert.match(await dose.getAttribute('title'), /08:20.*Planned 08:00/, 'The chip sits at the time given and names the planned time');
  assert.equal(await page.locator(`thead th[data-nu-time="2026-12-05T06:20:00.000Z"]`).count(), 1, 'The administration time has its own column');
  await dose.click(); await page.locator('#dose-form').waitFor(); await page.keyboard.press('Escape');
  await page.locator('.workarea-nav [data-care="patients"]').click(); await clickChartControl(page.locator('[data-patient-scope="all"]')); await page.locator(`[data-patient="${infusionPatient}"]`).first().click();
  await page.locator('.care-nav [data-care="flowsheet"]').click();
  const running = page.locator('tr[data-nu-med="leo-fluids"] td.flowsheet-running.live');
  await running.first().waitFor();
  assert.equal(await running.filter({ hasText: 'mL/h' }).count(), 1, 'The infusion line names its rate once, where it starts');
  assert.equal(await page.locator('tr[data-nu-row="lab:lactate"] .flowsheet-pending').count(), 1, 'A sample taken without a result marks the lactate row as pending');
  assert.equal(await page.locator('.fs-hidden').filter({ hasText: 'Lactate' }).count(), 0, 'A pending row is not listed among the rows without values');
  await page.screenshot({ path: path.join(evidence, 'en-1440-infusion.png'), fullPage: true });
  assert.ok(await running.count() > 0, 'The running infusion reaches the latest recording');
  await page.locator('tr[data-nu-med="leo-fluids"] button.flowsheet-run').first().click(); await page.locator('dialog[open]').waitFor(); await page.keyboard.press('Escape');
  await page.locator('[data-nu-mode="graph"]').click();
  assert.equal(await page.locator('svg[data-nu-med="leo-fluids"] rect.flowsheet-bar.live').count(), 1, 'The graph draws the running infusion as a bar');
  assert.equal(await page.locator('circle.flowsheet-dot.pending').count(), 1, 'The graph marks the pending sample');
  const intake = page.locator('.fs-lane[data-nu-row="intake"]');
  assert.equal(await intake.locator('polyline').count(), 0, 'Hourly volumes are not interpolated');
  assert.equal(await intake.locator('rect.fs-total.partial').count(), 1);
  assert.match(await intake.locator('.fs-last').innerText(), /10:00–10:30/);
  assert.ok(await intake.locator('rect.fs-total').evaluateAll(([full, partial]) =>
    partial.x.baseVal.value === 0 && full.x.baseVal.value > 0 && full.width.baseVal.value > partial.width.baseVal.value));
  assert.equal(await page.locator('rect.flowsheet-bar.live').getAttribute('x'), '0%');
  await page.screenshot({ path: path.join(evidence, 'en-1440-infusion-graph.png'), fullPage: true });
  await page.locator('[data-nu-range="6h"]').click();
  const duringPan = await intake.evaluate(async row => {
    row.querySelector('.fs-plot').dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 16 }));
    await new Promise(resolve => requestAnimationFrame(resolve));
    return document.querySelector('.fs-overview[data-buffer-duration] [data-nu-row="intake"] .fs-last')?.innerText;
  });
  assert.match(duringPan, /^20\s*.*10:00–10:15/, 'The moving summary uses the visible quarter hour of the infusion');
  await page.locator('.fs-overview:not([data-buffer-duration])').waitFor();
  assert.equal(await intake.locator('.fs-last').innerText(), duringPan, 'Buffered and settled volumes agree');
  checked.push({ language: 'en', width: 1440, scenario: 'medicine rows: given dose and running infusion', status: 'pass' });
  console.log('PASS flowsheet medicines: dose chip at the time given, infusion line with rate, graph bar and current time');
  console.log('PASS configured flowsheet limits: table/detail normal ranges agree; UI saves HR270 when maximum300');
  // A later day with only the three outstanding medication slots.
  const olderFirst = await configured.request.put(url + '/api/ehr/admin/settings/timelineDirection', { data: { value: 'oldest' } });
  assert.equal(olderFirst.status(), 200, await olderFirst.text());
  const change = await configured.request.put(url + '/api/ehr/medications/med-enoxaparin', { data: {
    patientId, drugId: 'enoxaparin', route: 'Subcutaneous', dose: '20 mg', frequency: 'Once daily', times: ['21:00'], dosingIntent: 'prophylaxis', indication: 'Demo',
  } });
  assert.equal(change.status(), 200, await change.text());
  const advance = await configured.request.post(url + '/api/ehr/simulation/clock', { data: { now: '2026-12-14T10:30' } });
  assert.equal(advance.status(), 200);
  const sparse = await browser.newContext({ locale: 'et-EE', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await sparse.addInitScript(() => localStorage.setItem('ehis.language', 'et'));
  await sparse.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } });
  const chart = await sparse.newPage(); chart.setDefaultTimeout(10000);
  await chart.goto(url + '/'); await chart.locator('.workarea-nav [data-care="patients"]').click();
  await clickChartControl(chart.locator('[data-patient-scope="all"]')); await chart.locator(`[data-patient="${patientId}"]`).first().click();
  await chart.locator('.care-nav [data-care="flowsheet"]').click();
  const meds = chart.locator('.fs-lane[data-nu-row="medications"]');
  await meds.first().waitFor();
  assert.equal(await meds.count(), 3);
  assert.equal(await chart.locator('.flowsheet-panel table').count(), 0);
  assert.equal(await meds.locator('.fs-exception.missed').count(), 3, await meds.allInnerTexts().then(rows => rows.join(' ')));
  assert.equal(await chart.locator('.flowsheet-summary,[data-nu-plan-ahead]').count(), 0, 'No empty planning controls');
  assert.deepEqual(await chart.locator('.fs-navigation [data-nu-shift]').evaluateAll(nodes => nodes.map(n => n.dataset.nuShift)), ['-1', '1'], 'Explicit oldest-first preference reverses both views');
  await chart.screenshot({ path: path.join(evidence, 'et-1440-medications-oldest.png'), fullPage: true });
  // Let Edge hit-test each event of a continuous horizontal gesture at a
  // fixed pointer position. The last medication row vanishes halfway through.
  await chart.locator('[data-nu-range="6h"]').click();
  const lastPlot = await meds.last().locator('.fs-plot').boundingBox();
  const xStart = Math.round(lastPlot.x + lastPlot.width / 2), yStart = Math.round(lastPlot.y + lastPlot.height - 4);
  const session = await sparse.newCDPSession(chart);
  const swipeAtRest = xDistance => session.send('Input.synthesizeScrollGesture', {
    x: xStart, y: yStart, xDistance, yDistance: 0, speed: 360, gestureSourceType: 'mouse', preventFling: true,
  });
  await chart.mouse.move(xStart, yStart);
  await swipeAtRest(320);
  await chart.locator('.fs-empty').waitFor();
  assert.match(await chart.locator('.fs-empty span').innerText(), /0[56]:\d\d$/, 'Scrolling continues through an empty period');
  await swipeAtRest(-400);
  await chart.locator('[data-nu-shift="0"]').waitFor({ state: 'detached' });
  assert.equal(await meds.count(), 2, 'The return gesture restores the two morning medicines');
  await session.detach();
  await chart.locator('[data-nu-range="24h"]').click();
  await meds.locator('[data-nu-med="med-amlodipine"] .fs-exception').click();
  assert.equal(await meds.locator('.fs-inspecting .dose-chip.missed').count(), 2);
  assert.match(await chart.locator('.fs-head output').innerText(), /08:00/);
  await meds.locator('.fs-inspecting .dose-chip.missed').last().click();
  await chart.locator('#dose-form').waitFor();
  await chart.keyboard.press('Escape');
  await chart.locator('[data-nu-mode="table"]').click();
  const tray = chart.locator('.flowsheet-scroll');
  const times = tray.locator('th[data-nu-time]');
  await times.last().waitFor();
  assert.ok(await tray.evaluate(el => el.scrollLeft > 0 && Math.abs(el.scrollWidth - el.clientWidth - el.scrollLeft) < 2), 'Oldest-first opens at the latest end');
  const size = await times.count();
  const anchor = await times.first().getAttribute('data-nu-time');
  const x = await tray.evaluate(el => { el.scrollLeft = 100; return el.querySelector('th[data-nu-time]').getBoundingClientRect().left; });
  await times.nth(size).waitFor();
  assert.ok(Math.abs((await tray.locator(`[data-nu-time="${anchor}"]`).boundingBox()).x - x) < 2, 'Prepending leaves the current time in place');
  const sorted = await times.evaluateAll(nodes => nodes.map(n => Date.parse(n.dataset.nuTime)));
  assert.ok(sorted.every((value, i) => !i || sorted[i - 1] < value), 'Scrolling left adds older instants');
  for (const id of ['med-amlodipine', 'med-omeprazole']) {
    const yesterday = tray.locator(`[data-dose="${id}@2026-12-13T08:00"]`);
    assert.ok(await yesterday.evaluate(chip => chip.classList.contains('missed')), 'Yesterday’s unrecorded tablet stays unrecorded');
  }
  await sparse.close();
  console.log('PASS three outstanding medicines in one overview with two doses at 08:00');
  await configured.close();
  assert.deepEqual(errors, []);
  await writeFile(path.join(evidence, 'results.json'), JSON.stringify({ checked, errors }, null, 2));
} finally {
  await browser?.close();
  if (server.exitCode === null) { const stopped = once(server, 'exit'); server.kill(); await stopped; }
  assert.equal(path.dirname(directory), path.resolve(tmpdir()));
  await removeTestSite(directory);
}
