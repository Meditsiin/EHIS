// Run against the packaged frontend and the matching API. Only nonclinical
// measurement summaries and returned statuses are retained in the CI artifact.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { verifyBuild } from './release-files.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
function revision() {
  const git = (...args) => execFileSync('git', args, { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }).trim();
  try {
    const commit = git('rev-parse', '--verify', 'HEAD');
    return git('status', '--porcelain') ? null : commit;
  } catch { return null; }
}

const report = { scope: 'fictional data only', commit: revision(), buildId: await verifyBuild(root),
  started: new Date().toISOString(), node: process.version, platform: process.platform, checks: [], history: [], passed: false };
const checks = [
  ['scripts/test-postgres.mjs', 'tests/sbom.test.mjs', 'tests/release-files.test.mjs',
    'tests/ehr-session-lifecycle.test.mjs', 'tests/ehr-assessment.test.mjs', 'tests/ehr-load-report.test.mjs'],
  ['scripts/browser-ehr-staff-privacy.mjs'],
  ['scripts/browser-ehr-staff-navigation.mjs'],
  ['scripts/browser-ehr-portal-privacy.mjs'],
  ['scripts/browser-ehr-restore-evidence.mjs'],
];
await mkdir('test-results', { recursive: true });
try {
  for (const args of checks) {
    console.log('Packaged release check:', ...args);
    const result = spawnSync(process.execPath, args, { windowsHide: true, encoding: 'utf8',
      env: { ...process.env, EHR_TEST_DIST: '1' }, stdio: ['ignore', 'pipe', 'inherit'], timeout: 420000 });
    const check = { command: args.join(' '), passed: result.status === 0 };
    report.checks.push(check);
    process.stdout.write(result.stdout || '');
    if (result.error) throw result.error;
    if (!check.passed) throw new Error('Failed: ' + check.command);
    if (args[0].endsWith('restore-evidence.mjs')) {
      for (const line of result.stdout.split(/\r?\n/)) {
        if (line.startsWith('Headless Microsoft Edge ')) report.browser = line.trim();
        if (line.startsWith('{"surface":')) {
          const { surface, direction, authorized, result, worker, reports } = JSON.parse(line);
          report.history.push({ surface, direction, authorized, result, worker, reports });
        }
      }
      if (report.history.length !== 6) throw new Error('Missing native history observations');
    }
  }
  if (report.buildId !== await verifyBuild(root) || report.commit !== revision()) throw new Error('Candidate changed during release checks');
  report.passed = true;
} finally {
  report.finished = new Date().toISOString();
  await writeFile('test-results/release.json', JSON.stringify(report, null, 2) + '\n');
}
