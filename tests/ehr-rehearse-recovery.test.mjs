import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const command = fileURLToPath(new URL('../scripts/ehr-rehearse-recovery.mjs', import.meta.url));
const run = promisify(execFile);

test('rehearsal ignores installation settings, restores fictional records, restarts and removes the fixture', async () => {
  const parent = await realpath(tmpdir());
  const temp = await mkdtemp(path.join(parent, 'ehis-recovery-test-'));
  try {
    const env = {
      ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp, EHR_ENVIRONMENT: 'invalid',
      EHR_DB_PATH: path.join(temp, 'unused'), EHR_BACKUP_DIR: path.join(temp, 'unused-backups'),
    };
    const { stdout } = await run(process.execPath, [command], { env, windowsHide: true });
    const report = JSON.parse(stdout);
    assert.equal(report.environment, 'test');
    assert.equal(report.result, 'passed');
    assert.equal(report.snapshotReopened, true);
    assert.equal(report.newNotePersistedAfterRestart, true);
    assert.equal(report.notesAfterRecoveryPointExcluded, 1);
    assert.equal(report.safetyBackupVerified, true);
    assert.deepEqual(report.verification, { hash: true, integrity: true, rows: true });
    assert.deepEqual(report.logsVerified, ['audit', 'chart_access', 'security_events', 'sync_events']);
    assert.ok(report.backupBytes > 0 && report.recoveryMs > 0);
    assert.equal(report.recoveryPointAgeMs, Date.parse(report.outageAt) - Date.parse(report.backupAt));
    assert.deepEqual(await readdir(temp), []);
  } finally {
    assert.equal(path.dirname(await realpath(temp)), parent);
    assert.ok(path.basename(temp).startsWith('ehis-recovery-test-'));
    await rm(temp, { recursive: true, force: true, maxRetries: 3 });
  }
});

test('rehearsal refuses caller-supplied paths', async () => {
  await assert.rejects(run(process.execPath, [command, '--from', 'unused'], { windowsHide: true }), /accepts no paths/);
});
