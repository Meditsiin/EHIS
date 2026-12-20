import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword, openSecurity } from '../server/ehr-security.mjs';
import { opsConfigError, defaultOpsConfig, downtimeHtml } from '../server/ehr-ops.mjs';
import { parsePersonalCode } from '../ehr/adt.js';
import { personalCode } from '../scripts/ehr-generate.mjs';
import { copyToTest } from '../scripts/ehr-test-copy.mjs';
import { patientRecords } from '../ehr/model.js';
import { emergencyPatients, waitState } from '../ehr/emergency.js';

async function fixture(directory) {
  directory ||= await mkdtemp(path.join(tmpdir(), 'ehis-ehr-ops-'));
  const databasePath = path.join(directory, 'ehr');
  const api = createEhrApi({ databasePath });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  // Creating another hospital or restoring the demo can block this test process.
  // Match the server's idle limit so the next request can reuse the connection.
  server.keepAliveTimeout = 65000;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function as(userId = 'demo-andres') {
    let cookie;
    const request = async (route = '/workspace', method = 'GET', body, headers = {}) => {
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      const text = await response.text();
      let data; try { data = JSON.parse(text); } catch { data = text; }
      return { status: response.status, data, type: response.headers.get('content-type') };
    };
    await request('/session', 'POST', { userId, password: demoPassword });
    return request;
  }
  return { api, as, origin, directory, databasePath, async close(keep = false) { await new Promise(resolve => server.close(resolve)); api.close(); if (!keep) await rm(directory, { recursive: true, force: true }); } };
}
const note = body => ({ patientId: 'DEMO-2048', encounterId: 'current', kind: 'clinical', body });

test('downtime snapshot is self-contained, escapes source text and excludes restricted records', () => {
  const record = { patient: { id: 'TEST', name: '<script>patient</script>', personalCode: 'TEST', location: { setting: 'Inpatient' }, allergies: ['<img src=x>'] }, medications: [], notes: [{ author: 'Nurse', time: '2026-12-04T08:00:00Z', body: 'Paper entry <script>alert(1)</script>', status: 'Signed' }] };
  const html = downtimeHtml({ now: '2026-12-04T08:30:00Z', records: [record, { ...record, restricted: true, patient: { ...record.patient, name: 'SECRET' } }] }, { name: 'Clinician' }, 'et');
  assert.match(html, /Kirjutuskaitstud/);
  assert.match(html, /2026-12-04T08:30:00Z/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script|SECRET|<link|https?:/i);
  assert.match(html, /Katkestusaja paberleht/);
});

test('health check and Prometheus metrics for monitoring tools', async () => {
  const app = await fixture();
  try {
    const anonymous = await fetch(app.origin + '/api/ehr/health');
    assert.equal(anonymous.status, 200);
    const health = await anonymous.json();
    assert.equal(health.status, 'ok');
    assert.deepEqual(health, { status: 'ok' });
    assert.equal((await fetch(app.origin + '/api/ehr/metrics')).status, 403, 'Metrics need an administrator or the token');
    const nurse = await app.as('demo-jaana');
    assert.equal((await nurse('/metrics')).status, 403);
    const admin = await app.as();
    await admin('/notes', 'POST', note('Metrics note.'));
    const metrics = await admin('/metrics');
    assert.equal(metrics.status, 200);
    assert.match(metrics.type, /^text\/plain/);
    assert.match(metrics.data, /^ehr_up\{version="[^"]+",environment="development"\} 1$/m);
    assert.match(metrics.data, /^ehr_http_requests_total\{method="POST",route="notes",status="2xx"\} 1$/m);
    assert.match(metrics.data, /^ehr_http_request_duration_ms_count \d+$/m);
    assert.match(metrics.data, /^ehr_request_calls_total\{method="POST",route="notes"\} [1-9]\d*$/m);
    assert(!metrics.data.includes('Metrics note.'));
    process.env.EHR_METRICS_TOKEN = 'monitoring-secret-token';
    try {
      assert.equal((await fetch(app.origin + '/api/ehr/metrics', { headers: { Authorization: 'Bearer monitoring-secret-token' } })).status, 200);
      assert.equal((await fetch(app.origin + '/api/ehr/metrics', { headers: { Authorization: 'Bearer wrong-secret-token-xx' } })).status, 403);
    } finally { delete process.env.EHR_METRICS_TOKEN; }
    const status = await admin('/ops/status');
    assert.equal(status.status, 200);
    assert.ok(status.data.requests.groups.some(group => group.group === 'notes' && group.count === 1 && group.p95Ms >= 0));
    assert.deepEqual(status.data.jobs.map(job => job.id), ['backup', 'maintenance', 'monitor', 'sync']);
    assert.equal((await nurse('/ops/status')).status, 403, 'System tools are for administrators');
  } finally { await app.close(); }
});

test('backup retries after directory failure and serializes independent workers', async () => {
  const app = await fixture();
  const peer = createEhrApi({ databasePath: app.databasePath, background: false });
  try {
    const directory = app.api.ops.backupDirectory;
    await writeFile(directory, 'Not a directory');
    await assert.rejects(app.api.ops.createBackup('Blocked'), { code: 'EEXIST' });
    await rm(directory);
    const copies = await Promise.all([app.api.ops.createBackup('Manual'), peer.ops.createBackup('Scheduled')]);
    assert.notEqual(copies[0].name, copies[1].name);
    for (const copy of copies) assert.equal(app.api.ops.verifyBackup(copy.name).ok, true);
  } finally { peer.close(); await app.close(); }
});

test('online backup, verification and point-in-time restore without distortion', async t => {
  const app = await fixture();
  try {
    const admin = await app.as();
    await admin('/notes', 'POST', note('Quokka seen before the backup.'));
    const nurse = await app.as('demo-jaana');
    assert.equal((await nurse('/ops/backups', 'POST', {})).status, 403);
    const made = await admin('/ops/backups', 'POST', {});
    assert.equal(made.status, 200, JSON.stringify(made.data));
    const backup = made.data.result;
    assert.match(backup.name, /^ehr-\d{8}-\d{6}\.pgbackup$/);
    assert.equal(backup.integrity, 'ok');
    assert.equal(backup.tables.notes, 1);
    assert.ok(existsSync(path.join(app.directory, 'backups', backup.name)));
    const atBackup = app.api.workspace();
    const encrypted = path.join(app.directory, 'backups', backup.name);
    assert.ok(!(await readFile(encrypted)).includes('Quokka'));
    const manifest = await readFile(encrypted + '.json', 'utf8');
    await writeFile(encrypted + '.json', JSON.stringify({ ...JSON.parse(manifest), reason: 'Changed' }));
    assert.equal(app.api.ops.verifyBackup(backup.name).ok, false);
    await writeFile(encrypted + '.json', '{');
    assert.equal(app.api.ops.verifyBackup(backup.name).ok, false);
    await writeFile(encrypted + '.json', manifest);
    const access = { roles: ['nurse'], admin: false, headOf: null, revokes: ['editPatient'] };
    assert.equal((await admin('/admin/users/demo-jaana', 'PUT', access)).status, 200);

    // Later work: another note, a registered patient and a saved setting.
    await admin('/notes', 'POST', note('Wombat seen after the backup.'));
    assert.equal((await admin('/patients', 'POST', { name: 'Restore Test', personalCode: '38001085718', contact: { address: null, phone: null, email: null, nextOfKin: null } })).status, 200);
    assert.notDeepEqual(app.api.workspace(), atBackup);

    assert.equal((await admin(`/ops/backups/${backup.name}/verify`, 'POST', {})).data.result.ok, true);
    assert.equal((await admin(`/ops/backups/${backup.name}/restore`, 'POST', { confirm: 'wrong' })).status, 400);
    const writer = new PostgresDatabase(app.databasePath);
    const snapshot = PostgresDatabase.prototype.lockedSnapshot;
    const duringRestore = t.mock.method(PostgresDatabase.prototype, 'lockedSnapshot', function () {
      const result = snapshot.call(this);
      // Another worker cannot commit a note between the safety copy and replacement.
      writer.exec("BEGIN; SET LOCAL lock_timeout='50ms'");
      try {
        assert.throws(() => writer.exec("INSERT INTO notes (id,data) VALUES ('concurrent','{}')"), { code: '55P03' });
      } finally { writer.exec('ROLLBACK'); }
      return result;
    });
    let restored;
    try { restored = await admin(`/ops/backups/${backup.name}/restore`, 'POST', { confirm: backup.name }); }
    finally { writer.close(); duringRestore.mock.restore(); }
    assert.equal(duringRestore.mock.callCount(), 1);
    assert.equal(restored.status, 200, JSON.stringify(restored.data));
    assert.deepEqual(app.api.workspace(), atBackup, 'The restored data equals the data at backup time');
    assert.ok(!(await nurse('/workspace')).data.currentUser.permissions.includes('editPatient'), 'Restore preserves revocations');
    assert.equal((await admin('/workspace')).data.currentUser.id, 'demo-andres', 'Sign-ins survive a restore');
    assert.equal((await admin('/search?q=wombat')).data.total, 0, 'The search index follows the restored notes');
    assert.equal((await admin('/search?q=quokka')).data.total, 1);
    const safety = restored.data.result.safetyBackup;
    assert.ok(restored.data.backups.some(item => item.name === safety && item.tables.notes === 2), 'A safety backup keeps the replaced state');
    assert.ok(restored.data.alerts.some(alert => alert.kind === 'restored'));
    const history = await admin('/admin/audit?types=system');
    assert.ok(history.data.entries.some(entry => entry.action === 'system.restored'));

    // A damaged backup is detected and never restored.
    const file = path.join(app.directory, 'backups', safety);
    const bytes = await readFile(file);
    bytes[bytes.length - 100] ^= 0xff;
    await writeFile(file, bytes);
    assert.equal((await admin(`/ops/backups/${safety}/verify`, 'POST', {})).data.result.ok, false);
    assert.equal((await admin(`/ops/backups/${safety}/restore`, 'POST', { confirm: safety })).status, 409);
    assert.deepEqual(app.api.workspace(), atBackup);
    assert.equal((await admin('/ops/backups/../ehr.pgbackup/verify', 'POST', {})).status, 404);
  } finally { await app.close(); }
});

test('administrators see and end sessions, run and pause jobs, and check the database', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), nurse = await app.as('demo-jaana');
    const status = (await admin('/ops/status')).data;
    const own = status.sessions.find(item => item.current), other = status.sessions.find(item => item.userId === 'demo-jaana');
    assert.ok(own && other);
    assert.equal((await admin(`/ops/sessions/${own.id}/end`, 'POST', {})).status, 409);
    assert.equal((await admin(`/ops/sessions/${other.id}/end`, 'POST', {})).status, 200);
    assert.equal((await nurse('/notes', 'POST', note('Signed out.'))).status, 401, 'The ended session no longer works');
    assert.equal((await admin('/ops/jobs/maintenance/pause', 'POST', {})).data.jobs.find(job => job.id === 'maintenance').paused, true);
    assert.equal((await admin('/ops/jobs/maintenance/resume', 'POST', {})).data.jobs.find(job => job.id === 'maintenance').paused, false);
    assert.equal((await admin('/ops/jobs/backup/cancel', 'POST', {})).status, 409, 'Only a running backup can be cancelled');
    assert.equal((await admin('/ops/database/check', 'POST', {})).data.result, 'ok');
    assert.equal((await admin('/ops/database/checkpoint', 'POST', {})).data.result, 'Log checkpoint complete.');
    assert.equal((await admin('/ops/database/vacuum', 'POST', {})).data.result, 'Database vacuumed.');
    // Status blocks every other request, so it must not stat or scan each table (that took 20 s or more on a busy host).
    for (let call = 0; call < 2; call++) {
      const begin = performance.now(), { database } = (await admin('/ops/status')).data;
      assert.ok(performance.now() - begin < 2000, `Status took ${Math.round(performance.now() - begin)} ms`);
      assert.ok(database.tables.some(table => table.name === 'notes') && database.files[0].sizeBytes > 0);
    }
  } finally { await app.close(); }
});

test('configuration is validated; archiving rules and retention periods are applied by the daily job', async () => {
  const app = await fixture();
  try {
    assert.equal(opsConfigError(defaultOpsConfig), null);
    assert.match(opsConfigError({ ...defaultOpsConfig, retention: { ...defaultOpsConfig.retention, clinicalYears: 10 } }), /30 to 100 years/);
    assert.match(opsConfigError({ ...defaultOpsConfig, archiveRules: [{ id: 'a', icd10Prefix: 'bad!', monthsAfterClosure: 1 }] }), /ICD-10/);
    assert.match(opsConfigError({ ...defaultOpsConfig, alerts: { ...defaultOpsConfig.alerts, webhookUrl: 'ftp://x' } }), /web address/);
    const early = new PostgresDatabase(app.databasePath);
    openSecurity(early, app.databasePath);
    early.appendLog('chart_access', 'DEMO-2048', JSON.stringify({ action: 'chart.opened', seenAt: Date.now() - 11 * 365.25 * 864e5 }));
    early.close();
    const admin = await app.as(), doctor = await app.as('demo-siim');
    assert.equal((await doctor('/ops/config', 'PUT', defaultOpsConfig)).status, 403);
    const config = { ...defaultOpsConfig, archiveRules: [{ id: 'old', icd10Prefix: '', monthsAfterClosure: 6 }], alerts: { ...defaultOpsConfig.alerts, webhookUrl: 'https://monitoring.example/hook' }, notice: 'Planned update on Sunday 06:00–06:15.' };
    assert.equal((await admin('/ops/config', 'PUT', config)).status, 200);
    assert.deepEqual((await (await fetch(app.origin + '/api/ehr/ops/notice')).json()), { environment: 'development', notice: config.notice, exportTemplates: [] });

    // Expired rows that the retention periods cover.
    const db = new PostgresDatabase(app.databasePath);
    openSecurity(db, app.databasePath);
    db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').run('f'.repeat(64), 'demo-siim', Date.now() - 400 * 864e5);
    db.prepare('INSERT INTO ai_summaries (id,data) VALUES (?,?)').run('dated-draft', JSON.stringify({ savedAt: Date.now() - 7 * 864e5, noteIds: [] }));
    db.appendLog('chart_access', 'DEMO-2048', JSON.stringify({ action: 'chart.opened', seenAt: Date.now() }));
    db.close();
    const run = await admin('/ops/jobs/maintenance/run', 'POST', {});
    assert.equal(run.status, 200, JSON.stringify(run.data));
    assert.deepEqual({ ...run.data.result, archived: run.data.result.archived > 0 }, { archived: true, sessions: 1, accessLog: 1, alerts: 0, backups: 0, audit: 0, security: 0, summaries: 0, notifications: 0, portalSessions: 0, syncPayloads: 0, clinicalReviewDue: 0, pendingArchiveFiles: 0 });
    const maya = app.api.workspace().records.find(record => record.patient.id === 'DEMO-2048');
    const archived = maya.encounters.filter(item => item.archived).map(item => item.id).sort();
    assert.deepEqual(archived, ['visit-april', 'visit-january'], 'Cases closed more than six months ago are archived');
    assert.ok(!maya.encounters.find(item => item.id === 'current').archived);
    const archive = path.join(app.directory, maya.encounters.find(item => item.id === 'visit-january').archived.file);
    assert.ok(existsSync(archive));
    assert.ok(!(await readFile(archive)).includes('Maya Bennett'));
    assert.deepEqual(maya.notes.map(note => note.id).sort(), patientRecords.find(record => record.patient.id === maya.patient.id).notes.map(note => note.id).sort(), 'Archived cases keep every source note readable in the chart');
    // A second run archives nothing new.
    assert.equal((await admin('/ops/jobs/maintenance/run', 'POST', {})).data.result.archived, 0);
    // Retention removed the oldest access entries; the sealed chain still verifies from its anchor.
    const exported = await admin('/admin/audit?format=json');
    assert.deepEqual(Object.values(exported.data.integrity).map(item => item.intact), [true, true, true], JSON.stringify(exported.data.integrity));
  } finally { await app.close(); }
});

test('configuration export and import carry settings without patient data', async () => {
  const app = await fixture();
  try {
    const admin = await app.as();
    assert.equal((await admin('/admin/settings/sessionDays', 'PUT', { value: 3 })).status, 200);
    await admin('/notes', 'POST', note('Patient data is not exported.'));
    const exported = (await admin('/ops/configuration')).data;
    assert.equal(exported.format, 'ehis-configuration');
    assert.ok(!('notes' in exported.tables) && !('patients' in exported.tables));
    assert.equal(JSON.parse(exported.tables.app_settings[0].data).sessionDays, 3);
    assert.equal((await admin('/admin/settings/sessionDays', 'PUT', { value: 5 })).status, 200);
    assert.equal((await admin('/ops/configuration', 'POST', { ...exported, tables: { notes: [] } })).status, 400);
    const invalid = structuredClone(exported);
    invalid.tables.app_settings[0].data = JSON.stringify({ sessionDays: 99 });
    assert.equal((await admin('/ops/configuration', 'POST', invalid)).status, 400);
    invalid.tables.app_settings[0].data = JSON.stringify({ aiProvider: 'codex', aiModel: 'claude-haiku-5-5' });
    assert.equal((await admin('/ops/configuration', 'POST', invalid)).status, 400);
    assert.equal((await admin('/workspace')).data.settings.sessionDays, 5);
    // An export from before Nursing shifts still carries the retired day-time total.
    exported.tables.app_settings[0].data = JSON.stringify({ ...JSON.parse(exported.tables.app_settings[0].data), fluidBalanceDayShift: '08:00' });
    const imported = await admin('/ops/configuration', 'POST', exported);
    assert.equal(imported.status, 200, JSON.stringify(imported.data));
    assert.equal((await admin('/workspace')).data.settings.sessionDays, 3);
    assert.ok(!('fluidBalanceDayShift' in JSON.parse((await admin('/ops/configuration')).data.tables.app_settings[0].data)), 'the retired setting is not stored');
  } finally { await app.close(); }
});

test('the environment guard refuses a database created for another environment', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-env-'));
  const databasePath = path.join(directory, 'ehr');
  try {
    process.env.EHR_ENVIRONMENT = 'test';
    createEhrApi({ databasePath }).close();
    process.env.EHR_ENVIRONMENT = 'production';
    assert.throws(() => createEhrApi({ databasePath }), /belongs to the test environment/);
    delete process.env.EHR_ENVIRONMENT;
    const api = createEhrApi({ databasePath });
    api.close();
    process.env.EHR_ENVIRONMENT = 'staging';
    assert.throws(() => createEhrApi({ databasePath }), /EHR_ENVIRONMENT must be one of/);
  } finally { delete process.env.EHR_ENVIRONMENT; await rm(directory, { recursive: true, force: true }); }
});

test('the shared demo starts with twelve ER cases, preserves work on reopen and restores the board on reset', async () => {
  const previous = process.env.EHR_ENVIRONMENT;
  process.env.EHR_ENVIRONMENT = 'demo';
  let app;
  try { app = await fixture(); } finally {
    if (previous === undefined) delete process.env.EHR_ENVIRONMENT;
    else process.env.EHR_ENVIRONMENT = previous;
  }
  function checkBoard(workspace) {
    for (const [ward, count] of [['Ward 4A', 16], ['Ward 4B', 24], ['Ward 3A', 6], ['Hospice', 2]]) {
      const occupied = workspace.wardRecords.filter(({ patient }) => patient.location.ward === ward && patient.location.bed);
      assert.equal(occupied.length, count, ward + ' occupied beds');
    }
    const board = emergencyPatients(workspace.records).sort((a, b) => a.visit.number.localeCompare(b.visit.number));
    assert.deepEqual(board.map(({ record, visit }) => [record.patient.name, visit.status, record.patient.location.bay, visit.triage?.level]), [
      ['Helmi Lumelaid', 'In treatment', 'M1', 3],
      ['Rasmus Kivioja', 'Ready for disposition', 'A1', 4],
      ['Katrin Pilvemäe', 'Waiting for doctor', null, 3],
      ['Siim Vaherlaas', 'Waiting for doctor', null, 4],
      ['Liina Suveorg', 'Waiting for triage', null, undefined],
      ['Arvo Metsalaas', 'Expected', null, undefined],
      ['Elvi Kasesalu', 'In treatment', 'R1', 1],
      ['Peeter Rohevald', 'In treatment', 'R2', 2],
      ['Merle Laanemeri', 'Awaiting results', 'M2', 3],
      ['Erik Põllusaar', 'Awaiting results', 'M3', 3],
      ['Oskar Tuulemäe', 'Waiting for doctor', null, 5],
    ]);
    assert.deepEqual(board.map(({ visit }) => (Date.parse(workspace.clock.now) - Date.parse(visit.arrivedAt ?? visit.expectedAt)) / 60000),
      [35, 24, 18, 11, 3, -8, 6, 9, 47, 54, 252]);
    assert.deepEqual(board.filter(({ visit }) => waitState(visit).overdue).map(({ record }) => record.patient.name), ['Oskar Tuulemäe']);
    const waiting = workspace.records.find(record => record.patient.name === 'Leida Talvelaht');
    assert.deepEqual(waiting.patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: null });
    assert.equal(waiting.emergency[0].transfer.admissionId, waiting.encounters.find(row => row.status === 'Active').id);
    const pending = board.filter(({ visit }) => visit.status === 'Awaiting results');
    assert.ok(workspace.orders.some(order => order.encounterId === pending[0].encounter.id && order.panelId === 'fbc' && order.status === 'ordered'));
    assert.ok(workspace.imagingOrders.some(order => order.encounterId === pending[1].encounter.id && order.studyId === 'imaging-ct' && order.region === 'head'));
    for (const { record, encounter, visit } of board) {
      assert.match(record.patient.personalCode, /^DEMO-ER-/);
      if (visit.status === 'Expected') {
        assert.equal(visit.arrivedAt, null);
        assert.equal(visit.arrivalMode, 'Ambulance');
        continue;
      }
      assert.equal(encounter.start, visit.arrivedAt);
      if (!visit.triage) continue;
      assert.equal(record.vitals.find(set => set.id === visit.triage.vitalsId)?.encounterId, encounter.id);
      assert.equal(visit.triage.complaint, encounter.reason);
    }
    return board.find(({ visit }) => visit.status === 'Waiting for triage');
  }
  try {
    const doctor = await app.as('demo-mari');
    // The shared demo starts in Estonian for staff and patients until a person chooses a language.
    assert.equal((await doctor('/session')).data.defaultLanguage, 'et');
    assert.equal((await doctor('/portal/session/status')).data.defaultLanguage, 'et');
    const { record, visit } = checkBoard((await doctor()).data);
    const route = '/emergency/' + record.patient.id + '/' + visit.encounterId + '/call';
    assert.equal((await doctor(route, 'POST', { expectedVersion: visit.version })).status, 200);
    await app.close(true);
    app = await fixture(app.directory);
    const admin = await app.as(), nurse = await app.as('demo-toomas');
    assert.equal(emergencyPatients((await admin()).data.records).length, 0, 'Unrelated staff see no ER chart details');
    assert.ok(checkBoard((await nurse()).data).visit.calledAt);
    const reset = await admin('/reset', 'POST', { reason: 'Restart the ER exercise' });
    assert.equal(reset.status, 200);
    assert.equal(checkBoard((await nurse()).data).visit.calledAt, null);
    await app.api.ops.runJob('demoReset');
    checkBoard((await nurse()).data);
  } finally { await app.close(); }
});

test('the demo environment locks shared settings, keeps clinical work open and resets nightly', async () => {
  process.env.EHR_ENVIRONMENT = 'demo';
  process.env.OPENAI_API_KEY = 'sk-proj-test-' + 'y'.repeat(40);
  const app = await fixture();
  delete process.env.EHR_ENVIRONMENT;
  delete process.env.OPENAI_API_KEY;
  try {
    const admin = await app.as();
    const workspace = (await admin()).data;
    assert.equal(workspace.environment, 'demo');
    // Nobody can change settings here, so the API key the deployment supplies turns its service on; the model follows the service.
    // Elsewhere the same key leaves the assistant off until an administrator turns it on.
    process.env.OPENAI_API_KEY = 'sk-proj-test-' + 'y'.repeat(40);
    const development = await fixture();
    delete process.env.OPENAI_API_KEY;
    try { assert.equal((await (await development.as())()).data.settings.aiProvider, 'off'); } finally { await development.close(); }
    assert.deepEqual([workspace.settings.aiProvider, workspace.settings.aiModel], ['openai', 'gpt-6-luna']);
    // Strangers reach the shared demo: the accounts are listed, the password is not, and nothing signs in without it.
    const info = await (await fetch(app.origin + '/api/ehr/session')).json();
    assert.ok(info.accounts.length > 0 && info.demo === false && !('demoPassword' in info));
    for (const method of ['id-card', 'smart-id', 'mobile-id']) {
      const standIn = await fetch(`${app.origin}/api/ehr/session/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: 'demo-andres' }) });
      assert.equal(standIn.status, 404, method);
    }
    for (const [route, method, body] of [['/admin/settings/sessionDays', 'PUT', { value: 10 }], ['/ops/config', 'PUT', defaultOpsConfig], ['/admin/users/demo-jaana/clear-password', 'POST', {}], ['/beds/x/layout', 'PUT', {}]]) {
      const refused = await admin(route, method, body);
      assert.equal(refused.status, 403, route);
      assert.equal(refused.data.code, 'demo_locked', route);
    }
    const password = await admin('/profile', 'PUT', { hospitalId: workspace.currentUser.hospitalId, avatar: null, newPassword: 'own-password-1' });
    assert.equal(password.data.code, 'demo_locked');
    assert.equal((await admin('/admin/audit')).status, 200, 'Reading stays open');
    assert.equal((await admin('/notes', 'POST', note('Demo practice note.'))).status, 200, 'Clinical work stays open');

    // Wrong passwords for a shared account do not lock it for everyone.
    for (let i = 0; i < 6; i++) await fetch(app.origin + '/api/ehr/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: 'demo-andres', password: 'wrong' }) });
    assert.ok((await (await app.as())()).data.currentUser, 'The account still signs in');

    // Next 02:00 in Tallinn, a time that exists on both clock-change days; across a change the night is an hour shorter or longer.
    assert.equal(app.api.ops.untilNightly(Date.parse('2026-12-11T23:30:00Z')), 0.5 * 3600e3);
    assert.equal(app.api.ops.untilNightly(Date.parse('2027-03-28T00:30:00Z')), 22.5 * 3600e3);
    assert.equal(app.api.ops.untilNightly(Date.parse('2026-10-25T00:30:00Z')), 23.5 * 3600e3);
    const practised = workspace => workspace.records.some(record => record.notes.some(item => JSON.stringify(item).includes('Demo practice note.')));
    assert.ok(practised((await admin()).data));
    assert.equal(await app.api.ops.runJob('demoReset'), 'Demo data reset.');
    assert.ok(!practised((await admin()).data), 'The nightly reset clears practice data');
  } finally { await app.close(); }
});

test('documentation is served to every signed-in user', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    const list = (await nurse('/ops/docs')).data.documents;
    assert.deepEqual(list.map(item => item.id), ['manual', 'workflows', 'technical', 'features', 'database', 'changelog']);
    const { markdown: workflows, keywords } = (await nurse('/ops/docs/workflows')).data;
    assert.match(keywords['Surma registreerimine ja ravijuhu lõpetamine'], /patient dies/);
    assert.match(workflows, /^# Töövood/);
    assert.match(workflows, /Surma põhjuse tõend/);
    assert.doesNotMatch(workflows, /<!--/);
    const manual = await nurse('/ops/docs/manual');
    assert.equal(manual.status, 200);
    assert.match(manual.data.markdown, /^# /);
    assert.equal((await nurse('/ops/docs/unknown')).status, 404);
    assert.notEqual((await nurse('/ops/docs/..%2Fpackage')).status, 200, 'Only listed documents are served');
  } finally { await app.close(); }
});

test('the test-environment copy pseudonymises selected patients and keeps the existing test patients', async () => {
  const production = await fixture();
  process.env.EHR_ENVIRONMENT = 'test';
  const test = await fixture();
  delete process.env.EHR_ENVIRONMENT;
  try {
    const admin = await production.as();
    const registered = await admin('/patients', 'POST', { name: 'Hella Haavik', personalCode: '49403136526', contact: { address: 'Pikk 1, Tallinn', phone: '+372 5555 0000', email: null, nextOfKin: { name: 'Mati Haavik', relation: 'Spouse', phone: null } } });
    const patientId = registered.data.records.find(record => record.patient.name === 'Hella Haavik').patient.id;
    await admin('/notes', 'POST', note('Maya Bennett feels better.'));
    const testAdmin = await test.as();
    const own = await testAdmin('/patients', 'POST', { name: 'Test Only', personalCode: '38001085718', contact: { address: null, phone: null, email: null, nextOfKin: null } });
    const ownId = own.data.records.find(record => record.patient.name === 'Test Only').patient.id;
    await production.close(true); await test.close(true);

    process.env.EHR_ENVIRONMENT = 'test';
    assert.throws(() => copyToTest({ from: production.databasePath, to: production.databasePath, patients: [patientId] }), /different/);
    assert.throws(() => copyToTest({ from: production.databasePath, to: test.databasePath, patients: [patientId], pseudonymise: false }), /pseudonymised/);
    const fresh = path.join(test.directory, 'fresh');
    assert.equal(copyToTest({ from: production.databasePath, to: fresh, configuration: true }).configuration, true);
    const summary = copyToTest({ from: production.databasePath, to: test.databasePath, patients: [patientId, 'DEMO-2048'], configuration: true });
    assert.ok(summary.rows > 0);
    delete process.env.EHR_ENVIRONMENT;
    const copied = createEhrApi({ databasePath: test.databasePath });
    try {
      const records = copied.workspace().records;
      assert.ok(records.some(record => record.patient.id === ownId), 'Existing test patients are kept');
      const copy = records.find(record => record.patient.pseudonymised && record.patient.dob);
      assert.notEqual(copy.patient.id, patientId);
      assert.ok(copy, 'The selected patient is in the test database');
      assert.notEqual(copy.patient.name, 'Hella Haavik');
      assert.notEqual(copy.patient.personalCode, '49403136526');
      assert.equal(parsePersonalCode(copy.patient.personalCode), null);
      assert.notEqual(copy.patient.dob, '1994-03-13');
      assert.equal(copy.patient.contact.address, null);
      assert.equal(copy.patient.contact.nextOfKin, null);
      assert.ok(records.some(record => record.patient.pseudonymised && record.notes.some(item => item.body === '[Redacted]')));
      assert.ok(!JSON.stringify(records).includes('feels better'));
      assert.ok(!JSON.stringify(records).includes('Hella Haavik'));
    } finally { copied.close(); }
    // Production is never a copy target.
    process.env.EHR_ENVIRONMENT = 'production';
    const live = await fixture();
    delete process.env.EHR_ENVIRONMENT;
    await live.close(true);
    try {
      const inspect = new PostgresDatabase(live.databasePath, { readOnly: true });
      const snapshot = () => inspect.snapshot(() => false);
      const before = await snapshot();
      const functions = () => inspect.prepare('SELECT proname, xmin::text AS revision FROM pg_proc WHERE pronamespace=current_schema()::regnamespace ORDER BY oid').all();
      const original = functions();
      assert.ok(original.length);
      assert.throws(() => copyToTest({ from: test.databasePath, to: live.databasePath, patients: [patientId] }), /production/);
      assert.deepEqual(functions(), original, 'Refusal must not reinstall any database functions');
      assert.deepEqual(await snapshot(), before, 'A refused production target is left unchanged');
      inspect.close();
    }
    finally { await rm(live.directory, { recursive: true, force: true }); }
  } finally {
    delete process.env.EHR_ENVIRONMENT;
    await rm(production.directory, { recursive: true, force: true }); await rm(test.directory, { recursive: true, force: true });
  }
});

test('clinical review enforces holds and confirmation, keeps unrelated entries and reapplies erasure on restore', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), nurse = await app.as('demo-jaana');
    const patientId = 'DEMO-2048', encounterId = 'prior-test', ended = '1989-01-03T10:00:00Z';
    const db = new PostgresDatabase(app.databasePath);
    try {
      const fixtureCase = { patientId, id: encounterId, label: 'Prior', type: 'Outpatient', status: 'Completed', start: '1989-01-03T09:00:00Z', end: ended };
      db.prepare('INSERT INTO encounters VALUES (?,?,?)').run(patientId, encounterId, JSON.stringify(fixtureCase));
      const save = db.prepare('INSERT INTO vitals VALUES (?,?)');
      for (const id of [encounterId, 'current']) save.run(id, JSON.stringify({ id, patientId, encounterId: id, values: { heartRate: 71 }, time: ended }));
      const archive = path.join('archive', 'a'.repeat(32) + '.enc');
      await mkdir(path.join(app.directory, 'archive'), { recursive: true });
      await writeFile(path.join(app.directory, archive), 'archived');
      db.prepare('INSERT INTO archived_encounters VALUES (?,?,?)').run(patientId, encounterId, JSON.stringify({ file: archive }));
      const backup = (await admin('/ops/backups', 'POST', {})).data.result.name;
      const submit = (action, confirm) => admin('/ops/retention', 'POST', { patientId, encounterId, action, confirm, ended, reference: 'REV-01' });
      const restore = () => admin('/ops/backups/' + backup + '/restore', 'POST', { confirm: backup });
      assert.equal((await admin('/ops/status')).data.retentionReview.length, 1);
      assert.equal((await nurse('/ops/retention', 'POST', {})).status, 403);
      assert.equal((await submit('hold')).status, 200);
      const confirmation = patientId + '/' + encounterId;
      assert.equal((await submit('erase', confirmation)).status, 409);
      assert.equal((await restore()).status, 409);
      assert.equal((await submit('release')).status, 200);
      assert.equal((await submit('erase', 'wrong')).status, 400);
      assert.equal((await admin('/ops/retention', 'POST', { patientId, encounterId: 'current', ended, action: 'erase', confirm: patientId + '/current', reference: 'REV-01' })).status, 409);
      const result = await submit('erase', confirmation);
      assert.equal(result.status, 200, result.data.error);
      assert.deepEqual(result.data.result, { removed: 2, pendingFiles: 0 });
      assert.equal(existsSync(path.join(app.directory, archive)), false);
      const verify = () => {
        assert.equal(db.prepare('SELECT 1 FROM encounters WHERE id=?').get(encounterId), undefined);
        assert.equal(db.prepare('SELECT id FROM vitals').get().id, 'current');
        assert.equal(db.prepare('SELECT count(*) AS n FROM vitals').get().n, 1);
      };
      verify();
      db.prepare('INSERT INTO sequences(name,value) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value').run('encounter', 460);
      db.prepare('INSERT INTO interop_rows(id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run('consents:' + patientId, JSON.stringify({
        id: 'consents:' + patientId, patientId, kind: 'consents', values: { restrictProcessing: true, research: false },
      }));
      assert.equal((await restore()).status, 200);
      verify();
      assert.equal(db.prepare("SELECT value FROM sequences WHERE name='encounter'").get().value, 460);
      const current = db.prepare('SELECT data FROM interop_rows WHERE id=?').get('consents:' + patientId);
      assert.equal(JSON.parse(current.data).values.restrictProcessing, true, 'A restriction made after the backup survives restore');
      assert.equal((await admin('/admin/audit/verify')).data.audit.intact, true);
    } finally { db.close(); }
  } finally { await app.close(); }
});

test('legacy migration previews, verifies, encrypts and resumes without replacing a damaged source', async () => {
  const app = await fixture();
  try {
    const dir = path.join(app.directory, 'backups'), name = 'ehr-20230101-110000.pgbackup', file = path.join(dir, name);
    await mkdir(dir, { recursive: true });
    const source = new PostgresDatabase(app.databasePath);
    let snapshot;
    try { snapshot = await source.snapshot(() => false); } finally { source.close(); }
    const encounters = snapshot.tables.encounters;
    encounters.push({ rowid: Math.max(0, ...encounters.map(row => row.rowid)) + 1, patient_id: 'example', id: 'case1', data: JSON.stringify({ id: 'case1', patientId: 'example' }) });
    const tables = Object.fromEntries(Object.entries(snapshot.tables).map(([name, rows]) => [name, rows.length]));
    const raw = Buffer.from(JSON.stringify(snapshot));
    await writeFile(file, raw);
    const meta = { name, environment: app.api.ops.environment, createdAt: new Date().toISOString(),
      // A manifest can list its tables in a different order than PostgreSQL returns them.
      tables: Object.fromEntries(Object.entries(tables).reverse()), integrity: 'ok', sha256: createHash('sha256').update(raw).digest('hex') };
    await writeFile(file + '.json', JSON.stringify(meta));
    const broken = path.join(dir, 'ehr-20230101-120000.pgbackup');
    await writeFile(broken, raw);
    await writeFile(broken + '.json', JSON.stringify({ ...meta, name: path.basename(broken), sha256: 'wrong' }));
    const archive = path.join('archive', 'P', 'E.json');
    await mkdir(path.join(app.directory, 'archive', 'P'), { recursive: true });
    await writeFile(path.join(app.directory, archive), JSON.stringify({ patient: { id: 'P' }, encounter: { id: 'E' }, text: 'Sensitive test data' }));
    const db = new PostgresDatabase(app.databasePath);
    try {
      db.prepare('INSERT INTO archived_encounters VALUES (?,?,?)').run('P', 'E', JSON.stringify({ file: archive }));
      assert.deepEqual(app.api.ops.migrateLegacy(), { applied: false, backups: 1, archives: 1, rejected: 1 });
      assert.deepEqual(await readFile(file), raw);
      assert.deepEqual(app.api.ops.migrateLegacy(true), { applied: true, backups: 1, archives: 1, rejected: 1 });
      assert.equal(app.api.ops.verifyBackup(name).ok, true);
      assert.ok(!(await readFile(file)).includes('case1'));
      assert.deepEqual(await readFile(broken), raw);
      const target = JSON.parse(db.prepare('SELECT data FROM archived_encounters').get().data).file;
      assert.match(target, /[a-f0-9]{32}\.enc$/);
      assert.ok(!(await readFile(path.join(app.directory, target))).includes('Sensitive test data'));
      assert.equal(existsSync(path.join(app.directory, archive)), false);
      await writeFile(file + '.json.pending', await readFile(file + '.json'));
      await writeFile(file + '.json', JSON.stringify(meta));
      assert.equal(app.api.ops.migrateLegacy(true).backups, 1);
      assert.equal(app.api.ops.verifyBackup(name).ok, true);
      assert.deepEqual(app.api.ops.migrateLegacy(true), { applied: true, backups: 0, archives: 0, rejected: 1 });
      await app.api.ops.restoreBackup(name, { id: 'command-line', name: 'Command line' });
      assert.equal(db.prepare("SELECT patient_id FROM encounters WHERE id='case1'").get().patient_id, 'example');
    } finally { db.close(); }
  } finally { await app.close(); }
});

test('generated codes cannot be real personal identification codes', () => {
  for (const [dob, sex, serial] of [['1980-01-08', 'Male', 571], ['1994-03-13', 'Female', 652], ['2004-12-31', 'Female', 7]]) assert.equal(parsePersonalCode(personalCode(dob, sex, serial)), null);
});
