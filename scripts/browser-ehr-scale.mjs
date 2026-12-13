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
  try { generateData(db, { patients: 105 }); } finally { db.close(); api.close(); }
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
  await page.locator('#patient-scope').selectOption('all');
  await page.locator('#patient-search').fill('GEN-*');
  await page.locator('[data-patient-page="50"]').click();
  await page.locator('[data-patient="GEN-000051"]').first().waitFor();
  await page.locator('[data-patient-page="100"]').click();
  await page.locator('[data-patient="GEN-000105"]').first().waitFor();
  await page.locator('#patient-search').fill('GEN-000001');
  await page.locator('[data-patient="GEN-000001"]').first().click();
  await page.locator('#access-form').waitFor();
  await page.locator('[name="access-reason"][value="treatment"]').check();
  const delivered = page.waitForResponse(response => response.url().endsWith('/api/ehr/workspace'));
  await page.locator('button[form="access-form"]').click();
  assert.equal((await delivered).status(), 200);
  const chart = await page.request.get(base + '/api/ehr/patients/GEN-000001/chart');
  assert.equal(chart.status(), 200);
  const data = await chart.json();
  assert.equal(data.record.patient.id, 'GEN-000001');
  const same = await page.request.get(base + '/api/ehr/patients/GEN-000001/chart', { headers: { 'X-EHR-Chart-Version': data.version } });
  assert.equal((await same.json()).unchanged, true);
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
