import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gaps, template } from '../scripts/ehr-assessment.mjs';

const roster = ['A:regional', 'A:manual', 'B:general'];
const today = '2026-12-12';
function fictionalIndex() {
  const record = { ...template(roster), release: 'Example-build', configuration: 'Example-config', scopeRef: 'Example-only' };
  for (const assessment of Object.values(record.assessments)) {
    for (const item of Object.values(assessment.outcomes)) Object.assign(item, { result: 'Pass', evidenceRef: 'Mock' });
    for (const item of Object.values(assessment.measures)) Object.assign(item, { limit: 1, observed: 1 });
    Object.assign(assessment, { recoveryExerciseRef: 'Mock', reconciliationRef: 'Mock' });
  }
  for (const site of Object.values(record.decisions)) {
    for (const item of Object.values(site)) Object.assign(item, {
      result: 'Approved', ownerRef: 'Mock', signedRef: 'Mock', signedOn: '2026-12-11', reviewBy: '2027-01-01',
    });
  }
  return record;
}

test('one assessment per site and role, one decision register per site, all pending initially', () => {
  assert.throws(() => template(['A:regional', 'A:regional']));
  assert.ok(gaps({ roster: [] }).length);
  const record = template(roster);
  assert.deepEqual(Object.keys(record.assessments), roster);
  assert.deepEqual(Object.keys(record.decisions), ['A', 'B']);
  assert.equal(Object.keys(record.assessments['A:manual'].outcomes).length, 8);
  assert.ok(gaps(record).some(item => item.includes('Patient privacy')));
  const filled = fictionalIndex();
  assert.deepEqual(gaps(filled, today), []);
  delete filled.assessments['B:general'];
  filled.assessments['A:manual'].outcomes.Recovery.result = 'Fail';
  filled.assessments['A:regional'].outcomes.Isolation.evidenceRef = 'pending';
  assert.deepEqual(gaps(filled, today), ['A:regional · Isolation', 'A:manual · Recovery', 'B:general · missing assessment']);
});

test('missed recovery limits and unsigned, stale or invalid deployment decisions stay open', () => {
  const record = fictionalIndex(), row = record.assessments['A:manual'];
  row.measures.recoverySeconds.observed = 2;
  row.measures.recoveryPointAgeSeconds.observed = null;
  row.measures.isolationSeconds.limit = -1;
  row.reconciliationRef = '';
  record.decisions.A['Legal approval for each proposed use'].signedRef = '';
  record.decisions.B['Privacy impact assessment and outstanding consultations'].reviewBy = today;
  record.decisions.B['Independent security and containment assessment'].signedOn = '2026-02-30';
  const missing = gaps(record, today);
  assert.equal(missing.length, 7);
  assert.ok(missing.some(line => line.includes('Legal approval')));
  assert.ok(missing.some(line => line.includes('Privacy impact')));
});

test('every role needs all outcomes and each site needs a named authority for every decision', () => {
  const record = fictionalIndex();
  for (const role of Object.values(record.assessments)) role.outcomes = {};
  for (const site of Object.values(record.decisions)) {
    for (const decision of Object.values(site)) decision.ownerRef = '  ';
  }
  const missing = gaps(record, today);
  for (const pair of roster) assert.equal(missing.filter(entry => entry.startsWith(pair + ' · ')).length, 8);
  for (const site of ['A', 'B']) assert.equal(missing.filter(entry => entry.startsWith(site + ' · ')).length, 5);
  const changed = fictionalIndex();
  changed.roster = ['A:regional', 'A:manual'];
  assert.equal(gaps(changed, today).length, 2, 'Removing a site leaves evidence that must be reconciled');
});

test('CLI reports pending entries without echoing restricted references or treating malformed JSON as evidence', t => {
  const run = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/ehr-assessment.mjs', import.meta.url)), ...args], { encoding: 'utf8' });
  assert.equal(run('template').status, 2);
  assert.equal(run('template', 'A:regional', 'A:regional').status, 2);
  assert.equal(run('check').status, 2);
  const folder = mkdtempSync(path.join(tmpdir(), 'ehis-index-')), file = path.join(folder, 'example.json');
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const data = JSON.parse(run('template', ...roster).stdout);
  data.scopeRef = 'Example-do-not-print';
  writeFileSync(file, JSON.stringify(data));
  const check = run('check', file);
  assert.equal(check.status, 1);
  assert.doesNotMatch(check.stdout, /Example-do-not-print/);
  assert.match(check.stdout, /Clinical use remains blocked/);
  writeFileSync(file, 'invalid');
  assert.equal(run('check', file).status, 2);
});
