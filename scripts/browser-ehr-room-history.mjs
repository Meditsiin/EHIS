// Run with npm run test:fast -- scripts/browser-ehr-room-history.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';
import { localeFor } from '../ehr/language.js';
import { createTestSite, removeTestSite } from './test-site.mjs';

const directory = await createTestSite(path.join(tmpdir(), 'ehr-room-history-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  env: { ...process.env, HOST: '127.0.0.1', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '', browser;
server.stderr.on('data', chunk => { output += chunk; });
const indexId = 'DEMO-2106', eligibleId = 'DEMO-2107', restrictedId = 'DEMO-2108';
const reviewerId = 'demo-infection-nurse';
const errors = [];
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 30000);
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('error', error => { clearTimeout(timer); reject(error); });
  });
  async function change(context, route, data) {
    const response = await context.request.post(url + '/api/ehr/' + route, {
      data, headers: { 'X-Demo-Role': 'clinician' },
    });
    const result = await response.json();
    assert.ok(response.ok(), route + ': ' + result.error);
    return result;
  }
  const signIn = (context, userId) => change(context, 'session', { userId, password: demoPassword });
  const access = (context, id, kind) => change(context, 'patients/' + id + '/access', { reason: { kind } });

  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const doctor = await browser.newContext(), reviewer = await browser.newContext();
  await change(doctor, 'simulation/clock', { now: '2026-12-04T10:40' });
  await signIn(doctor, 'demo-andres');
  await signIn(reviewer, reviewerId);
  const registerFrom = '2026-12-03T05:00:00Z';
  const registered = await change(reviewer, 'infection/register', {
    patientId: indexId, agentId: 'influenza', kind: 'Infection', isolation: 'Droplet', from: registerFrom,
  });
  const entry = registered.infectionOncology.rows.find(row => row.patientId === indexId && row.agentId === 'influenza');
  assert.ok(entry, 'the fictional index patient has a register entry');
  const overlapEnd = '2026-12-04T07:00:00.000Z', assignmentEnd = '2026-12-04T07:30:00.000Z';
  // A departed roommate requires a separate chart-opening reason. Active inpatients are readable.
  await access(doctor, restrictedId, 'treatment');
  await change(doctor, 'patients/' + restrictedId + '/encounters/current/discharge', {
    time: overlapEnd, destination: 'Home', confirmWarnings: true,
  });
  for (const [id, at] of [[eligibleId, overlapEnd], [indexId, assignmentEnd]]) {
    await access(doctor, id, 'treatment');
    await change(doctor, 'patients/' + id + '/encounters/current/transfer', {
      ward: 'Ward 4A', bed: null, at, reason: 'Fictional ward transfer for the room history test',
    });
  }
  await access(reviewer, eligibleId, 'infection');
  const eligibleName = 'Isabel Foster';

  for (const language of ['en', 'et']) for (const width of [1440, 820, 390]) {
    const et = language === 'et';
    const locale = localeFor(language);
    const context = await browser.newContext({
      locale, timezoneId: 'Europe/Tallinn', viewport: { width, height: 900 },
    });
    try {
      await context.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
      await signIn(context, reviewerId);
      const page = await context.newPage();
      page.setDefaultTimeout(30000);
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(url);
      await page.locator('.user-menu').waitFor();
      const sidebar = page.locator('[data-action="open-sidebar"]');
      if (await sidebar.isVisible()) await sidebar.click();
      await page.locator('.workarea-nav [data-care="infection"]').click();
      await page.locator('[data-io-tab="register"]').click();
      await page.getByRole('button', { name: et ? 'Palatikaaslased' : 'Room contacts', exact: true })
        .and(page.locator(`[data-io-contacts="${entry.id}"]`)).click();
      const dialog = page.locator('#detail-dialog');
      const contactDefaults = await dialog.locator('[data-io-register]').last().getAttribute('data-io-register');
      assert.equal(contactDefaults.split('|').at(-1), et ? 'Ühine palat' : 'Shared room', 'the contact note excludes the index identity');
      const history = dialog.locator('#io-room-history');
      await history.getByRole('heading', { name: et ? 'Palatikohtade ajalugu' : 'Room assignment history' }).waitFor();
      const start = history.locator('#io-history-from'), end = history.locator('#io-history-to');
      const localTime = (day, time) => et ? `${day}.12.2026 ${time}` : `${day}/12/2026 ${time}`;
      await start.fill(localTime('04', '07:30'));
      await end.fill(localTime('04', '10:00'));
      const responsePromise = page.waitForResponse(response => new URL(response.url()).pathname === `/api/ehr/infection/register/${entry.id}/room-history`);
      await history.getByRole('button', { name: et ? 'Leia samal ajal palatis viibinud patsiendid' : 'Find overlapping stays' }).click();
      const response = await responsePromise;
      const payload = await response.json();
      assert.ok(response.ok(), payload.error);
      assert.equal(payload.withheld, true, JSON.stringify(payload));
      assert.ok(!JSON.stringify(payload).includes(restrictedId));
      assert.deepEqual(payload.segments, [{ ward: 'Ward 4B', bed: '18-1', from: '2026-12-04T05:30:00.000Z', to: assignmentEnd }]);
      assert.deepEqual(payload.matches, [{ patientId: eligibleId, ward: 'Ward 4B', bed: '18-2', from: '2026-12-04T05:30:00.000Z', to: overlapEnd }]);

      const results = history.locator('[data-room-results]');
      await results.getByRole('button', { name: eligibleName }).waitFor();
      assert.match(await results.innerText(), et ? /Osa vasteid on haigusloo juurdepääsupiirangute tõttu peidetud/ : /Some matches are hidden by chart access restrictions/);
      const shortDate = new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Tallinn', day: 'numeric', month: 'short' }).format(new Date(assignmentEnd));
      assert.ok((await results.locator('p').filter({ hasText: '18-1' }).innerText()).includes(`${shortDate} · 07:30 – ${shortDate} · 09:30`));
      const match = results.getByRole('row').filter({ hasText: eligibleName });
      assert.ok((await match.innerText()).includes(`${shortDate} · 07:30 – ${shortDate} · 09:00`));
      assert.equal(await dialog.getByText('Noah Clarke', { exact: true }).count(), 0);
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'room contacts dialog has no horizontal overflow');
      await end.fill(localTime('04', '10:15'));
      assert.equal(await results.innerText(), '', 'changing the review period clears the results');
      console.log(language, width, 'room assignment history passed');
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  await removeTestSite(directory);
}
