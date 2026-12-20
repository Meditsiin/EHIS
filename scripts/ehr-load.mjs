// Load and response-time test (requirements 1.4.1.x, 11.1.7.3, 11.1.13.6). Starts an isolated server on a temporary
// database with generated patients, measures each timed action in Microsoft Edge and through the API with several
// simultaneous users, repeats the API load while an online backup runs, and writes a JSON and a Markdown report.
//   npm run ops:load -- [--patients 1000] [--users 5] [--rounds 2] [--no-browser] [--out .local-data/ehr-load-report.json]
import { createTestSite, removeTestSite } from './test-site.mjs';
import { writeFile, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { once } from 'node:events';
import { tmpdir, cpus, totalmem, type, release } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { generateData } from './ehr-generate.mjs';
import { timingStats as stats, timingResult } from '../ehr/load-report.js';
import { clickChartControl } from './browser-ehr-controls.mjs';

const repository = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({ options: {
  patients: { type: 'string', default: '1000' }, users: { type: 'string', default: '5' },
  rounds: { type: 'string', default: '2' }, out: { type: 'string' }, 'no-browser': { type: 'boolean' },
} });
function count(name) {
  const value = Number(values[name]);
  if (!/^\d+$/.test(values[name]) || !Number.isSafeInteger(value) || value < 1) throw new Error(`--${name} must be a positive integer.`);
  return value;
}
const patients = count('patients'), users = count('users'), rounds = count('rounds');
const output = path.resolve(values.out ?? path.join(repository, '.local-data', 'ehr-load-report.json'));
const browserRun = !values['no-browser'];
const staff = ['demo-andres', 'demo-siim', 'demo-eleri', 'demo-rasmus', 'demo-jaana', 'demo-piret'];
const elapsed = ms => ms === null ? '—' : `${ms} ms`;

const directory = await createTestSite(path.join(tmpdir(), 'ehis-ehr-load-'));
const databasePath = path.join(directory, 'ehr');
createEhrApi({ databasePath }).close();
const generationStart = performance.now();
const db = new PostgresDatabase(databasePath);
const generated = generateData(db, { patients, encountersPerPatient: 2, notesPerEncounter: 2 });
db.close();
process.stdout.write(`Generated ${JSON.stringify(generated)} in ${Math.round(performance.now() - generationStart)} ms\n`);

const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: repository, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: databasePath, EHR_BACKUP_DIR: path.join(directory, 'backups') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let serverOutput = '';
server.stderr.on('data', chunk => { serverOutput += chunk; });
const baseURL = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('The load-test server did not start: ' + serverOutput)), 30000);
  server.stdout.on('data', chunk => { serverOutput += chunk; const match = serverOutput.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match) { clearTimeout(timer); resolve(match[0]); } });
  server.once('exit', code => { clearTimeout(timer); reject(new Error('The load-test server exited ' + code + ': ' + serverOutput)); });
});

// One API client per simulated user, with its own session cookie. A fresh connection per request (no keep-alive),
// so a request queued behind slow ones never lands on a connection the server has just closed.
function client() {
  let cookie;
  return (route, method = 'GET', body) => new Promise((resolve, reject) => {
    const begin = performance.now(), payload = body === undefined ? null : JSON.stringify(body);
    const request = http.request(`${baseURL}/api/ehr${route}`, { method, agent: false, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}), ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}) } }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        const setCookie = response.headers['set-cookie']?.[0];
        if (setCookie) cookie = setCookie.split(';')[0];
        const text = Buffer.concat(chunks).toString('utf8'), ms = performance.now() - begin;
        if (response.statusCode >= 400) reject(new Error(`${method} ${route}: ${response.statusCode} ${text.slice(0, 200)}`));
        else resolve({ ms, text });
      });
    });
    request.on('error', reject);
    request.end(payload ?? undefined);
  });
}
let registered = 0;
// Synthetic fixture codes deliberately fail the national-code validator. Register with a fictional document.
const nextRegistration = () => ({
  name: `Load Test ${++registered}`, documentType: 'Passport', documentNumber: `LOAD${String(registered).padStart(6, '0')}`,
  country: 'GB', dob: '1980-01-01', sex: registered % 2 ? 'Male' : 'Female',
  contact: { address: null, phone: null, email: null, nextOfKin: null },
});
// Every simulated user signs in, opens the workspace and saves a note in each round, all at the same time.
async function apiLoad(label, during = null) {
  const timings = { signIn: [], firstView: [], save: [], register: [] };
  const work = Array.from({ length: users }, async (_, index) => {
    const request = client(), userId = staff[index % staff.length];
    await request('/health');
    timings.signIn.push((await request('/session', 'POST', { userId, password: demoPassword })).ms);
    for (let round = 0; round < rounds; round++) {
      timings.firstView.push((await request('/workspace')).ms);
      timings.save.push((await request('/notes', 'POST', { patientId: 'DEMO-2048', encounterId: 'current', kind: userId.includes('jaana') || userId.includes('piret') ? 'nursing' : 'clinical', body: `Load test note ${label} ${index}-${round}.` })).ms);
      if (round === 0 && index % 4 === 0 && userId !== 'demo-jaana') timings.register.push((await request('/patients', 'POST', nextRegistration())).ms);
    }
  });
  const begin = performance.now();
  const [backup] = await Promise.all([during?.(), ...work]);
  return { label, ms: Math.round(performance.now() - begin), requests: Object.values(timings).reduce((sum, list) => sum + list.length, 0), signIn: stats(timings.signIn), firstView: stats(timings.firstView), save: stats(timings.save), register: stats(timings.register), backup, raw: timings };
}

// The timed actions in the real interface (Microsoft Edge), on one generated patient per repetition.
async function browserTimings() {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const times = { firstView: [], searchName: [], searchBirth: [], overview: [], allCases: [], openNote: [], saveNote: [] };
  try {
    for (let repeat = 1; repeat <= 3; repeat++) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'en-GB' });
      const page = await context.newPage();
      page.setDefaultTimeout(60000);
      const reader = new PostgresDatabase(databasePath, { readOnly: true });
      const sample = (repeat * 97 - 1) % patients + 1;
      const patient = reader.prepare('SELECT data FROM patients WHERE id = ?').get(`GEN-${String(sample).padStart(6, '0')}`);
      reader.close();
      const { id, name, dob } = JSON.parse(patient.data);
      await page.request.post(`${baseURL}/api/ehr/session`, { data: { userId: 'demo-siim', password: demoPassword } });
      let begin = performance.now();
      await page.goto(`${baseURL}/`);
      await page.locator('#patient-search').waitFor();
      times.firstView.push(performance.now() - begin);
      await page.locator('.workarea-nav [data-care="patients"]').click();
      await clickChartControl(page.locator('[data-patient-scope="all"]'));
      begin = performance.now();
      await page.locator('#patient-search').fill(name);
      await page.locator(`[data-patient="${id}"]`).first().waitFor();
      times.searchName.push(performance.now() - begin);
      begin = performance.now();
      await page.locator(`[data-patient="${id}"]`).first().click();
      const chart = page.locator(`[data-patient-context="${id}"]`);
      await chart.or(page.locator('#access-form')).first().waitFor();
      if (await page.locator('#access-form').isVisible()) {
        await page.locator('#access-form input[value="treatment"]').click();
        begin = performance.now();
        await page.locator('button[form="access-form"]').click();
        await chart.waitFor();
      }
      times.overview.push(performance.now() - begin);
      begin = performance.now();
      await clickChartControl(page.locator('.encounter-overview[data-encounter="all"]'));
      await page.locator('.encounter-overview[aria-pressed="true"]').first().waitFor({ state: 'attached' });
      times.allCases.push(performance.now() - begin);
      await page.locator('.care-nav [data-care="documentation"]').click();
      begin = performance.now();
      await page.locator('[data-note]').first().click();
      await page.locator('dialog[open]').waitFor();
      times.openNote.push(performance.now() - begin);
      await page.locator('dialog[open] [data-action="close-dialog"]').first().click();
      await page.locator('[data-action="new-document"]').first().click();
      await page.locator('.rich-text-editor:has(#note-body) .rich-text-surface').fill(`Browser load test note ${repeat}.`);
      begin = performance.now();
      const save = page.locator('[data-note-save-final]');
      await save.click();
      // These generated visits are already completed. Explicitly confirm a late entry if requested.
      if (await page.locator('#note-form[data-outside-confirmed]').count()) await save.click();
      await page.locator('#note-form').waitFor({ state: 'hidden' });
      times.saveNote.push(performance.now() - begin);
      // The date of birth is available only after the chart access decision.
      await page.locator('.workarea-nav [data-care="patients"]').click();
      await clickChartControl(page.locator('[data-patient-scope="all"]'));
      begin = performance.now();
      await page.locator('#patient-search').fill(dob);
      await page.locator(`[data-patient="${id}"]`).first().waitFor();
      times.searchBirth.push(performance.now() - begin);
      await context.close();
    }
  } finally { await browser.close(); }
  return times;
}

const report = { startedAt: new Date().toISOString(), patients, users, rounds, generated, machine: { cpus: cpus().length, memoryGb: Math.round(totalmem() / 2 ** 30), os: `${type()} ${release()}`, node: process.version }, results: [], load: [], notes: [] };
try {
  const ui = browserRun ? await browserTimings() : null;
  const quiet = await apiLoad('load');
  const admin = client();
  await admin('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
  const withBackup = await apiLoad('backup', async () => { const result = await admin('/ops/backups', 'POST', {}); return { ms: Math.round(result.ms), name: JSON.parse(result.text).result.name }; });
  report.load = [quiet, withBackup].map(({ raw, ...item }) => item);
  const add = (id, label, targetMs, values, source) => report.results.push({ id, label, targetMs, ...stats(values, targetMs), source });
  if (ui) {
    add('1.4.1.1', 'Patient search by name', 1000, ui.searchName, 'Edge');
    add('1.4.1.2', 'Patient search by date of birth', 1000, ui.searchBirth, 'Edge');
    add('1.4.1.3', 'Display all cases of a patient', 1000, ui.allCases, 'Edge');
    add('1.4.1.4', 'Patient overview on first selection', 1000, ui.overview, 'Edge');
    add('1.4.1.5', 'Open a note for viewing', 1000, ui.openNote, 'Edge');
    add('1.4.1.7', 'Save a note and show the next view', 2000, ui.saveNote, 'Edge');
    add('1.4.1.9', 'First view after signing in', 2000, ui.firstView, 'Edge');
  }
  add('1.4.1.6', 'Register a patient (unique identifier)', 2000, quiet.raw.register, `API, ${users} users`);
  add('1.4.1.8', 'Sign-in and authorisation', 2000, quiet.raw.signIn, `API, ${users} users`);
  add('1.4.1.9', 'First view data after sign-in', 2000, quiet.raw.firstView, `API, ${users} users`);
  add('1.4.1.7', 'Save a note', 2000, quiet.raw.save, `API, ${users} users`);
  report.notes.push(`API rows give the p95 of ${users} simultaneous users with ${rounds} rounds each. The save p95 was ${elapsed(withBackup.save.p95Ms)} during the backup run and ${elapsed(quiet.save.p95Ms)} without a backup.`);
} catch (error) {
  process.stderr.write(`Server output:
${serverOutput.slice(-3000)}
`);
  throw error;
} finally {
  server.kill();
  await once(server, 'exit').catch(() => {});
  await removeTestSite(directory);
}
report.finishedAt = new Date().toISOString();
await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(report, null, 2));
const markdown = [`# EHR load and response-time report`, '', `${report.finishedAt} · ${patients} generated patients · ${users} simultaneous users · ${report.machine.cpus} CPUs, ${report.machine.memoryGb} GB, ${report.machine.os}, Node ${report.machine.node}`, '',
  '| Requirement | Action | Target | Median | p95 | Source | Result |', '|---|---|---|---|---|---|---|',
  ...report.results.map(item => `| ${item.id} | ${item.label} | ${item.targetMs} ms | ${elapsed(item.medianMs)} | ${elapsed(item.p95Ms)} | ${item.source} | ${timingResult(item)} |`), '',
  '| Load run | Duration | Requests | Sign-in p95 | Workspace p95 | Save p95 | Backup |', '|---|---|---|---|---|---|---|',
  ...report.load.map(item => `| ${item.label} | ${item.ms} ms | ${item.requests} | ${elapsed(item.signIn.p95Ms)} | ${elapsed(item.firstView.p95Ms)} | ${elapsed(item.save.p95Ms)} | ${item.backup ? elapsed(item.backup.ms) : '—'} |`), '', ...report.notes].join('\n');
await writeFile(output.replace(/\.json$/, '.md'), markdown + '\n');
process.stdout.write(markdown + `\n\nReport written to ${output}\n`);
