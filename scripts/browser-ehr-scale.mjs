// Run the actual clustered entry point on an isolated PostgreSQL schema.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase, schemaFor, postgresUrl } from '../server/ehr-postgres.mjs';
import pg from 'pg';
import { chromium } from 'playwright';
import { generateData } from './ehr-generate.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

const url = new URL(postgresUrl());
const admin = new pg.Client({ connectionString: url.href });
await admin.connect();

const folder = await mkdtemp(path.join(tmpdir(), 'ehr-cluster-'));
const databasePath = path.join(folder, 'cluster');
const schema = schemaFor(databasePath);
let browser, server;
try {
  await admin.query('CREATE SCHEMA ' + schema);

  process.env.EHR_ENVIRONMENT = 'test';
  process.env.EHR_BACKUP_DIR = path.join(folder, 'backups');
  const api = createEhrApi({ databasePath });
  const db = new PostgresDatabase(databasePath);
  let patient;
  try {
    generateData(db, { patients: 105 });
    patient = JSON.parse(db.prepare('SELECT data FROM patients WHERE id=?').get('GEN-000001').data);
    const note = JSON.parse(db.prepare("SELECT data FROM notes WHERE ehr_text(data,'$.patientId')=? LIMIT 1").get(patient.id).data);
    const insert = db.prepare('INSERT INTO notes(id,data) VALUES (?,?)');
    for (let i = 0; i < 30; i++) {
      const id = 'TRAINING-NOTE-' + i;
      insert.run(id, JSON.stringify({ ...note, id, body: 'Fictional entry ' + i }));
    }
  } finally { db.close(); api.close(); }
  server = fork(new URL('./serve-cluster.mjs', import.meta.url), ['--port', '0'], {
    env: { ...process.env, HOST: '127.0.0.1', EHR_INSTANCES: '2', EHR_CLOCK_MODE: 'fixed',
      EHR_DB_PATH: databasePath, EHR_POSTGRES_URL: url.href, EHR_TLS_KEY: '', EHR_TLS_CERT: '', EHR_SYSLOG: '' },
    windowsHide: true,
  });
  const [message] = await once(server, 'message', { signal: AbortSignal.timeout(60000) });
  const base = 'http://127.0.0.1:' + message.port;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ locale: 'en-GB' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const login = await page.request.post(base + '/api/ehr/session/id-card', { data: { userId: 'demo-andres' } });
  assert.equal(login.status(), 200);
  await page.goto(base);
  await page.locator('.workarea-nav [data-care="patients"]').first().click();
  const ward = page.waitForResponse(response => /\/wards\/[^/]+\/patients\?/.test(response.url()));
  await clickChartControl(page.locator('[data-patient-scope="ward"]'));
  assert.equal((await ward).status(), 200);
  await clickChartControl(page.locator('[data-patient-scope="all"]'));
  await page.locator('#patient-status').selectOption('all');
  const expanded = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('/workspace') && url.searchParams.getAll('patient').length > 1) expanded.push(url.pathname);
  });
  await page.locator('#patient-field').selectOption('name');
  const searchInput = await page.locator('#patient-search').elementHandle();
  await page.locator('#patient-search').fill(patient.name);
  await page.locator('[data-patient="GEN-000001"]').first().waitFor();
  assert(await searchInput.evaluate(input => input.isConnected && document.activeElement === input),
    'Typing and receiving directory matches preserve the focused input');
  await page.locator('#patient-field').selectOption('');
  await page.locator('#patient-search').fill('GEN-*');
  await page.locator('[data-patient-page="50"]').click();
  await page.locator('[data-patient="GEN-000051"]').first().waitFor();
  await page.locator('[data-patient-page="100"]').click();
  await page.locator('[data-patient="GEN-000105"]').first().waitFor();
  assert.deepEqual(expanded, [], 'Directory paging does not hydrate entire pages of historical charts');
  await page.locator('#patient-search').fill('GEN-000001');
  await page.locator('[data-patient="GEN-000001"]').first().click();
  await page.locator('#access-form').waitFor();
  await page.locator('[name="access-reason"][value="treatment"]').check();
  const delivered = page.waitForResponse(response => new URL(response.url()).pathname === '/api/ehr/workspace');
  await page.locator('button[form="access-form"]').click();
  const opening = await delivered;
  assert.equal(opening.status(), 200);
  const initial = (await opening.json()).records.find(row => row.patient.id === patient.id);
  assert.equal(initial.deferredHistory.notes, 34);
  assert.equal(initial.notes.length, 12);
  assert(!initial.notes.some(note => note.deferred));
  const chart = await page.request.get(base + '/api/ehr/patients/GEN-000001/chart');
  assert.equal(chart.status(), 200);
  const data = await chart.json();
  assert.equal(data.record.patient.id, 'GEN-000001');
  const same = await page.request.get(base + '/api/ehr/patients/GEN-000001/chart', { headers: { 'X-EHR-Chart-Version': data.version } });
  assert.equal((await same.json()).unchanged, true);
  // Hold a real history read and leave its tab. The next view and its
  // local controls must work without waiting for it or issuing another.
  const historyUrl = '**/patients/GEN-000001/chart';
  const pending = page.waitForRequest(historyUrl), resume = Promise.withResolvers();
  await page.route(historyUrl, async route => {
    await resume.promise;
    await route.continue();
  }, { times: 1 });
  await page.locator('.care-nav [data-care="nursing-care"]').click();
  await page.locator('[data-history-loading]').waitFor();
  const history = await pending;
  const cancelled = page.waitForEvent('requestfailed', request => request === history);
  const requests = [];
  const track = request => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/chart') || path.endsWith('/catalogues/search')) requests.push(path);
  };
  page.on('request', track);
  try {
    await page.locator('.care-nav [data-care="medications"]').click();
    await page.locator('[data-med-view="list"]').click();
    await page.locator('.care-nav [data-care="lab"]').click();
    await page.locator('[data-action="toggle-sidebar"]').click();
    await page.locator('[data-action="toggle-sidebar"]').click();
    await page.locator('[data-action="patient-details"]').first().click();
    await page.locator('dialog[open] .patient-details').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('[data-order="new"]').click();
    const group = page.locator('[data-order-group="coagulation"]');
    await group.locator('summary').click();
    await group.locator('[data-order-test]').first().waitFor();
    assert.deepEqual(requests, []);
    await page.keyboard.press('Escape');
  } finally {
    page.off('request', track);
    resume.resolve();
  }
  await cancelled;
  const notesRequest = page.waitForResponse(response => response.url().includes('/GEN-000001/notes?'));
  await page.locator('.care-nav [data-care="documentation"]').first().click();
  const bodies = await (await notesRequest).json();
  assert.equal(bodies.notes.length, 25);
  assert(bodies.notes.every(note => typeof note.body === 'string'));
  const entries = page.locator('#document-list .document-entry');
  await entries.nth(24).waitFor();
  assert.equal(await entries.count(), 25);
  await page.locator('[data-action="older-documents"]').click();
  await entries.nth(33).waitFor();
  assert.equal(await entries.count(), data.record.notes.length);
  const ids = await entries.locator('[data-note]').evaluateAll(nodes => nodes.map(node => node.dataset.note));
  assert.equal(new Set(ids).size, ids.length);
  // An older note outside the summary is still authorized. Leaving the tab
  // during expansion must neither strand the spinner nor reset the chart.
  const visibility = hidden => page.evaluate(hidden => {
    if (hidden) Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    else delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  const recheck = async () => {
    const response = page.waitForResponse(r => r.request().headers()['x-ehr-workspace-check'] === 'access');
    await visibility(false);
    return (await response).json();
  };
  const held = Promise.withResolvers(), release = Promise.withResolvers();
  await page.route('**/patients/GEN-000001/chart', async route => {
    held.resolve(route.request());
    await release.promise;
    await route.continue();
  }, { times: 1 });
  await page.locator('.care-nav [data-care="nursing-care"]').click();
  await page.locator('[data-history-loading]').waitFor();
  assert.equal((await held.promise).headers()['x-ehr-chart-sections'].includes('notes'), true);
  await visibility(true);
  const retried = page.waitForRequest('**/patients/GEN-000001/chart');
  await recheck();
  await retried;
  await page.locator('[data-history-loading]').waitFor({ state: 'detached' });
  await page.locator('[data-nu-tab="plan"][aria-pressed="true"]').waitFor();
  release.resolve();
  await visibility(true);
  const validation = await recheck();
  const verified = validation.records.find(r => r.patient.id === patient.id);
  assert.equal(verified.noteIds.length, 34);
  assert.equal(verified.notes, undefined);
  assert(validation.records.filter(r => r.restricted).every(r => !r.noteIds));
  await page.locator('[data-nu-tab="devices"]').click();
  await page.locator('[data-nu-tab="devices"][aria-pressed="true"]').waitFor();
  await visibility(true);
  const devices = await page.locator('[data-nu-tab="devices"]').elementHandle();
  await recheck();
  assert(await devices.evaluate(el => el.isConnected), 'Returning to an authorized view must preserve its controls');
  await page.locator('.care-nav [data-care="documentation"]').click();
  await entries.nth(24).waitFor();
  await page.locator('[data-action="document-filters"]').click();
  await page.locator('#document-search').fill('Fictional entry 0');
  await entries.nth(1).waitFor({ state: 'detached' });
  await entries.first().waitFor();
  assert.equal(await entries.count(), 1);
  await page.locator('#document-search').clear();
  await entries.nth(24).waitFor();
  for (const width of [820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await page.evaluate(() => localStorage.setItem('ehis.language', 'et'));
  await page.reload();
  await page.locator('[data-action="open-sidebar"]').click();
  await page.locator('.workarea-nav [data-care="patients"]').first().click();
  await clickChartControl(page.locator('[data-patient-scope="all"]'));
  await page.locator('#patient-status').selectOption('all');
  for (const [field, value] of [['dob', patient.dob], ['encounter', 'ENC-GEN-1-1']]) {
    await page.locator('#patient-search').clear();
    await page.locator('#patient-field').selectOption(field);
    assert.equal(await page.locator('#patient-field').inputValue(), field);
    const response = page.waitForResponse(reply => new URL(reply.url()).searchParams.get('field') === field);
    await page.locator('#patient-search').fill(value);
    assert.equal(await page.locator('#patient-search').inputValue(), value);
    assert.equal((await response).status(), 200);
    await page.locator('[data-patient="GEN-000001"]').first().waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await page.locator('[data-patient="GEN-000001"]').first().click();
  await page.locator('.care-nav [data-care="documentation"]').first().click();
  await page.locator('[data-action="older-documents"]:enabled').click();
  await entries.nth(33).waitFor();
  assert.deepEqual(errors, []);
  console.log('Clustered Edge search, paging and chart permission prompt passed.');
} finally {
  await browser?.close();
  if (server?.connected) {
    const exited = once(server, 'exit');
    server.send('stop');
    await exited;
  }
  await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
  await admin.end();
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
}
