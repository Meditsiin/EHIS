import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { timingResult, timingStats } from '../ehr/load-report.js';

test('empty samples have no duration or decision, even for an old green report', () => {
  const missing = timingStats([], 1000);
  assert.deepEqual(missing, { samples: 0, medianMs: null, p95Ms: null, maxMs: null, pass: null });
  assert.equal(timingResult(missing), 'Not measured');
  assert.equal(timingResult({ samples: 0, medianMs: 0, p95Ms: 0, pass: true }), 'Not measured');
  assert.equal(timingResult({ samples: 2, medianMs: 50, p95Ms: null, pass: true }), 'Not measured');
});

test('measured zero is valid, p95 uses the unrounded timing and strict target', () => {
  assert.equal(timingResult(timingStats([0], 1)), 'Met');
  assert.equal(timingResult(timingStats([999.9], 1000)), 'Met');
  assert.equal(timingResult(timingStats([1000], 1000)), 'Not met');
  const values = Array.from({ length: 20 }, (_, i) => 20 - i);
  assert.deepEqual(timingStats(values, 20), { samples: 20, medianMs: 10, p95Ms: 19, maxMs: 20, pass: true });
});

test('invalid load parameters fail before creating a database or report', async () => {
  const command = fileURLToPath(new URL('../scripts/ehr-load.mjs', import.meta.url));
  const parent = await realpath(tmpdir());
  const temp = await mkdtemp(path.join(parent, 'ehis-load-validation-'));
  try {
    const env = { ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp };
    for (const [option, value] of [['rounds', '0'], ['users', '1.5'], ['patients', 'NaN'], ['rounds', '-1']]) {
      const args = [command, '--no-browser', '--out', path.join(temp, 'report.json'), `--${option}=${value}`];
      await assert.rejects(promisify(execFile)(process.execPath, args, { env, windowsHide: true }), new RegExp(`--${option} must be a positive integer`));
    }
    assert.deepEqual(await readdir(temp), []);
  } finally {
    assert.equal(path.dirname(await realpath(temp)), parent);
    assert.ok(path.basename(temp).startsWith('ehis-load-validation-'));
    await rm(temp, { recursive: true, force: true, maxRetries: 3 });
  }
});
