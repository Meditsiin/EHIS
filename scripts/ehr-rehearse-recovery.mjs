// Standalone rehearsal. Never point this process at an existing installation.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cp, mkdtemp, realpath, rm, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

if (process.argv.length !== 2) throw new Error('This fictional-data rehearsal accepts no paths or options.');
for (const name of Object.keys(process.env)) {
  if (name !== 'EHR_POSTGRES_URL' && /^(EHR_|ANTHROPIC_|OPENAI_)/i.test(name)) delete process.env[name];
}
Object.assign(process.env, { EHR_ENVIRONMENT: 'test', EHR_SYNC_INTERVAL: '0', EHR_BACKUP_COPIES: '0' });
const { PostgresDatabase, identifier, schemaFor, postgresUrl } = await import('../server/ehr-postgres.mjs');
const { default: pg } = await import('pg');
const { createEhrApi } = await import('../server/ehr-api.mjs');
const { demoPassword } = await import('../server/ehr-security.mjs');
const operator = { id: 'rehearsal', name: 'Fictional rehearsal' };
const before = 'Rehearsal entry before backup.';
const after = 'Rehearsal entry after backup.';
const resumed = 'Rehearsal entry after recovery.';

async function withSite(directory, work) {
  const api = createEhrApi({ databasePath: path.join(directory, 'fixture') });
  const server = createServer(async (req, res) => {
    if (!await api.handle(req, res)) res.writeHead(404).end();
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    let cookie;
    async function request(route, body) {
      const response = await fetch(origin + '/api/ehr/' + route, {
        method: body ? 'POST' : 'GET', redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie && { Cookie: cookie }) },
        body: JSON.stringify(body), signal: AbortSignal.timeout(30000),
      });
      assert.equal(response.status, 200, route + ' returned ' + response.status);
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      return response.json();
    }
    await request('session', { userId: 'demo-andres', password: demoPassword });
    const write = body => request('notes', { patientId: 'DEMO-2048', encounterId: 'current', kind: 'clinical', body });
    const notes = async () => (await request('workspace')).records.find(r => r.patient.id === 'DEMO-2048').notes.map(n => n.body);
    return await work({ ops: api.ops, request, write, notes });
  } finally {
    await new Promise(resolve => server.close(resolve));
    api.close();
  }
}

async function rehearse(root) {
  const source = path.join(root, 'original'), target = path.join(root, 'recovered');
  const backup = await withSite(source, async ({ ops, write, notes }) => {
    await write(before);
    const copy = await ops.createBackup('Recovery rehearsal', operator);
    assert.ok(ops.verifyBackup(copy.name).ok, 'Local backup verification failed');
    await write(after);
    const entries = await notes();
    assert.ok(entries.includes(before) && entries.includes(after));
    return copy;
  });
  // Only the rehearsal bundles the fixture's generated keys with the snapshot.
  const snapshot = path.join(root, 'offline-snapshot');
  await cp(source, snapshot, { recursive: true, force: false, errorOnExist: true });
  const sourceDb = new PostgresDatabase(path.join(source, 'fixture'), { readOnly: true });
  try {
    await writeFile(path.join(snapshot, 'offline.json'), JSON.stringify(await sourceDb.snapshot(() => false)));
  } finally { sourceDb.close(); }
  // From the simulated outage onward recovery uses only the local offline copy.
  const outage = Date.now(), started = performance.now();
  await cp(snapshot, target, { recursive: true, force: false, errorOnExist: true });
  const databasePath = path.join(target, 'fixture');
  const { tables } = JSON.parse(await readFile(path.join(target, 'offline.json'), 'utf8'));
  createEhrApi({ databasePath, background: false, deferStartup: true }).close();
  const recovered = new PostgresDatabase(databasePath);
  try {
    recovered.exec('BEGIN');
    for (const table of recovered.tables()) {
      const name = identifier(table);
      recovered.exec('ALTER TABLE ' + name + ' DISABLE TRIGGER USER; DELETE FROM ' + name);
      recovered.loadRows(table, tables[table]);
      recovered.exec('ALTER TABLE ' + name + ' ENABLE TRIGGER USER');
    }
    recovered.exec('COMMIT');
  } finally { recovered.close(); }
  const checks = await withSite(target, async ({ ops, write, notes }) => {
    assert.ok((await notes()).includes(after), 'Offline snapshot did not include the latest entry');
    const verification = ops.verifyBackup(backup.name);
    assert.ok(verification.ok, 'Recovered backup verification failed');
    const restored = await ops.restoreBackup(backup.name, operator);
    assert.ok(ops.verifyBackup(restored.safetyBackup).ok, 'Pre-restore safety copy failed verification');
    const entries = await notes();
    assert.ok(entries.includes(before) && !entries.includes(after), 'Wrong clinical recovery point');
    await write(resumed);
    return verification.checks;
  });
  const logs = await withSite(target, async ({ request, notes }) => {
    assert.equal((await request('health')).status, 'ok');
    const entries = await notes();
    assert.ok(entries.includes(before) && entries.includes(resumed) && !entries.includes(after), 'Recovered data did not persist');
    const integrity = await request('admin/audit/verify');
    const tables = ['audit', 'chart_access', 'security_events', 'sync_events'];
    for (const table of tables) assert.ok(integrity[table]?.intact, table + ' integrity check failed');
    return tables;
  });
  return {
    result: 'passed', environment: 'test', fictional: true, version: backup.version,
    backupAt: backup.createdAt, outageAt: new Date(outage).toISOString(),
    backupBytes: backup.sizeBytes, backupMs: backup.ms,
    recoveryPointAgeMs: outage - Date.parse(backup.createdAt), recoveryMs: Math.ceil(performance.now() - started),
    verification: checks, logsVerified: logs, snapshotReopened: true, safetyBackupVerified: true,
    notesAfterRecoveryPointExcluded: 1, newNotePersistedAfterRestart: true,
  };
}

const parent = await realpath(tmpdir());
const root = await mkdtemp(path.join(parent, 'ehis-recovery-'));
let report;
try {
  report = await rehearse(root);
} finally {
  assert.equal(path.dirname(await realpath(root)), parent);
  assert.ok(path.basename(root).startsWith('ehis-recovery-'));
  const admin = new pg.Client({ connectionString: postgresUrl() });
  await admin.connect();
  try {
    for (const dir of ['original','recovered']) {
      const schema = schemaFor(path.join(root,dir,'fixture'));
      await admin.query('DROP SCHEMA IF EXISTS ' + identifier(schema) + ' CASCADE');
    }
  } finally { await admin.end(); }
  await rm(root, { force: true, recursive: true, maxRetries: 3 });
}
console.log(JSON.stringify(report, null, 2));
