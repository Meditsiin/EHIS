import test from 'node:test';
import assert from 'node:assert/strict';
import { profiles, seedHospital, orderCases } from '../scripts/ehr-hospital-fixture.mjs';
import { seedDirectory } from '../scripts/ehr-directory-fixture.mjs';
import { summarize, targets } from '../scripts/ehr-hospital.mjs';
import { dispatcher } from '../server/ehr-request-pool.mjs';
import { projectCharts } from '../server/ehr-chart-sections.mjs';
import { patientListRows } from '../ehr/patient-list.js';
import { requestGroup } from '../server/ehr-profile.mjs';

test('request profiles use bounded route names for unknown paths and identifiers', () => {
  assert.equal(requestGroup('/patients/fake-id/chart'), 'patients/chart');
  assert.equal(requestGroup('/wards/fake-id/patients'), 'wards/patients');
  assert.equal(requestGroup('/admin/unknown-name'), 'admin');
  assert.equal(requestGroup('/unknown-name'), 'other');
});

test('least busy dispatch rotates ties and avoids a worker with queued requests', () => {
  const slots = [{ pending: 0 }, { pending: 0 }, { pending: 0 }];
  const next = dispatcher(slots);
  assert.equal(next(), slots[0]);
  slots[1].pending++;
  assert.equal(next(), slots[2]);
  assert.equal(next(), slots[0]);
  slots[1].pending--;
  assert.equal(next(), slots[1]);
});

test('chart summaries retain critical results, active visits and drafts across section loads', () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ id: 'TEST-' + i, time: new Date(i * 60000).toISOString(),
    status: 'Released', critical: i === 0, patientId: 'DEMO' }));
  const record = { patient: { id: 'DEMO' }, events: [], notes: rows.map((r, i) => ({ ...r, status: i ? 'Signed' : 'Draft' })),
    encounters: rows.map((r, i) => ({ ...r, end: r.time, status: i ? 'Completed' : 'Active' })),
    observations: rows.map(r => ({ resultId: r.id })), imaging: rows };
  const data = () => ({ records: [record], labResults: rows.map(r => ({ ...r, values: { sodium: 140 } })), imagingReports: rows });
  Object.assign(record.encounters[1], { type: 'Inpatient', dischargedBy: 'Demo doctor', reason: 'Deferred narrative' });
  const summary = projectCharts(data(), new Set());
  const visible = summary.records[0];
  for (const part of [visible.imaging, visible.notes, visible.encounters, summary.labResults, summary.imagingReports]) {
    assert(part.some(row => row.id === 'TEST-0'));
    assert(!part.some(row => row.id === 'TEST-1'));
  }
  assert.equal(visible.observations.length, 26);
  const unfinished = patientListRows([visible], { scope: 'all', status: 'unfinished' }, {});
  assert.deepEqual(unfinished.map(row => row.encounter.id), ['TEST-1']);
  assert(!JSON.stringify(visible).includes('Deferred narrative'));
  assert.equal(projectCharts(data(), new Set(['labs'])).records[0].observations.length, 40);
  assert.equal(record.notes.length, 40, 'Shared unprojected inputs stay intact');
});

test('hospital benchmark reports p95 and p99 and checks unrounded latency', () => {
  const values = Array.from({ length: 100 }, (_, i) => 100 - i);
  assert.deepEqual(summarize(values, 95), { n: 100, median: 50, p95: 95, p99: 99, target: 95, passed: false });
  assert.equal(summarize([149.9], targets.search).passed, true);
  assert.equal(summarize([], targets.save).passed, null);
  assert.equal(summarize([], targets.save).p99, null);
  assert.equal(values[0], 100);
});

test('bulk hospital fixtures reject a live database before the first write', async () => {
  const client = {
    async query(sql) {
      assert.match(sql, /^select current_database\(\)/i);
      return { rows: [{ name: 'postgres', db: 'postgres' }] };
    },
  };
  await assert.rejects(seedDirectory(client, null, true, () => {}), /ehis_test/);
  await assert.rejects(seedHospital({ client }, profiles.smoke), /ehis_test/);
  await assert.rejects(orderCases(client, 1), /ehis_test/);
});
