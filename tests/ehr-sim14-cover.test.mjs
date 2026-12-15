import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { getDemoNow } from '../ehr/model.js';
import { canCoverWard } from '../ehr/wards.js';

const patientId = 'DEMO-2048';
const record = data => data.records.find(row => row.patient.id === patientId);
async function ok(request, ...args) {
  const { status, data } = await request(...args);
  assert.equal(status, 200, data.error);
  return data;
}

test('shift cover is local to one session, audited and ends on return, expiry or sign-out', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), nurse = await app.as('demo-kertu'), other = await app.as('demo-kertu');
    const cover = wardId => ok(nurse, '/session/cover', 'POST', { wardId });
    assert.ok(record(await ok(nurse, '/workspace')).restricted);
    assert.equal((await nurse('/session/cover', 'POST', { wardId: 'unknown' })).status, 400);
    assert.ok(!record(await cover('4b')).restricted);
    assert.ok(record(await ok(other, '/workspace')).restricted);
    assert.ok(record(await cover(null)).restricted);
    await cover('4b');
    await ok(admin, '/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-05T10:30', expectedVersion: 0 });
    assert.ok(record(await ok(nurse, '/workspace')).restricted);
    await cover('4b');
    await ok(nurse, '/session/end', 'POST', {});
    const entries = (await ok(admin, '/admin/audit')).entries.filter(entry => entry.userId === 'demo-kertu');
    for (const action of ['ward.cover-started', 'ward.cover-ended']) assert.equal(entries.filter(entry => entry.action === action).length, 3);
    await ok(admin, '/admin/users/demo-eleri', 'PUT', { roles: ['itadmin'], admin: true, headOf: null, grants: [], revokes: [], idleMinutes: null });
    assert.equal((await (await app.as('demo-eleri'))('/session/cover', 'POST', { wardId: '4b' })).status, 403);
    assert.equal(canCoverWard({ role: 'auditor' }), false);
  } finally { await app.close(); }
});

test('the receiving ward sees an incoming transfer time without access to the referring chart', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), nurse = await app.as('demo-kertu');
    const path = '/patients/' + patientId + '/bed-plan';
    const transferAt = new Date(Date.parse(getDemoNow()) + 3600000).toISOString();
    const plan = { encounterId: 'current', plannedDischarge: null, profile: null, transferWard: 'NICU', transferAt };
    assert.equal((await admin(path, 'PUT', { ...plan, transferAt: null })).status, 400);
    assert.equal((await nurse(path, 'PUT', plan)).status, 403);
    await ok(admin, path, 'PUT', plan);
    const data = await ok(nurse, '/workspace');
    assert.ok(record(data).restricted);
    assert.deepEqual(data.incomingTransfers, [{ wardId: 'nicu', at: transferAt }]);
    await ok(admin, path, 'PUT', { ...plan, transferAt: null, transferWard: null });
    assert.deepEqual((await ok(nurse, '/workspace')).incomingTransfers, []);

    // A move to a different destination supersedes the plan, even if the patient returns.
    await ok(admin, path, 'PUT', plan);
    const move = value => ok(admin, '/patients/' + patientId + '/details/location', 'PUT', { value });
    const moved = await move({ setting: 'Inpatient', ward: 'Ward 4A', bed: '22' });
    assert.ok(!moved.bedPlans.find(item => item.patientId === patientId).transfer);
    assert.deepEqual((await ok(nurse, '/workspace')).incomingTransfers, []);
  } finally { await app.close(); }
});
