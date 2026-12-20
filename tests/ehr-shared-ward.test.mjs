import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { checkItems, seedAdminConfig } from '../ehr/admin.js';
import { staff } from '../ehr/care-teams.js';
import { canReadWard, renderWardWorkspace } from '../ehr/wards.js';

const row = (departmentId, general) => ({ departmentId, general, intensive: 0, protectedBeds: [] });
const overflow = 'DEMO-2062', neighbour = 'DEMO-2051';
const visible = (data, id) => data.wardRecords.some(item => item.patient.id === id);
const chart = (data, id) => data.records.find(record => record.patient.id === id);
async function ok(request, ...args) {
  const { status, data } = await request(...args);
  assert.equal(status, 200, data.error);
  return data;
}

test('only distinct departments can be added as ward homes', () => {
  const check = (id, extraHomes) => checkItems('orgUnits', seedAdminConfig.orgUnits.map(item =>
    item.id === id ? { ...item, extraHomes } : item), { config: seedAdminConfig, people: staff });
  for (const id of ['medicine', '4a', 'unknown', 'emergency', 'surgery; surgery']) {
    assert.throws(() => check('4b', id), { status: 400 });
  }
  assert.throws(() => check('medicine', 'surgery'), { status: 400 });
  assert.throws(() => check('ed', 'surgery'), { status: 400 });
  assert.doesNotThrow(() => check('4b', 'rheumatology; nephrology'));
});

test('shared wards grant home and treating doctors access without exposing neighbouring beds to borrowers', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), medicine = await app.as('demo-anu'), nurse = await app.as('demo-jaana');
    const surgeon = await app.as('demo-mart'), rheum = await app.as('demo-siim'), unassigned = await app.as('demo-rasmus');
    const units = (await ok(admin, '/workspace')).admin.config.orgUnits.map(unit => {
      if (unit.id === 'medicine') return { ...unit, staff: 'demo-andres; demo-eleri; demo-kai' };
      if (unit.id === 'rheumatology') return { ...unit, staff: 'demo-siim' };
      return unit;
    });
    const structure = '/admin/catalogues/orgUnits';
    const configure = { items: units, expectedVersion: 0 };
    assert.equal((await nurse(structure, 'POST', configure)).status, 403);
    await ok(admin, structure, 'POST', configure);
    const rows = [row('medicine', 1), row('rheumatology', 1)];
    await ok(admin, '/wards/4b/allocation', 'PUT', { expectedVersion: 0, rows,
      override: { from: '2026-12-04', to: '2026-12-04', rows: [row('surgery', 2)] } });
    const admitted = await ok(admin, '/patients/' + overflow + '/encounters', 'POST', { type: 'Inpatient',
      ward: 'Ward 4B', bed: '11', departmentId: 'surgery', responsibleUserId: 'demo-eleri', reason: 'Shared ward check' });
    const stay = chart(admitted, overflow).encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    await ok(admin, '/patients/' + overflow + '/bed-plan', 'PUT', {
      encounterId: stay.id, profile: null, plannedDischarge: new Date(Date.parse(admitted.now) + 86400000).toISOString(),
    });
    const inFlow = data => data.careTransitions.flow.tomorrow.some(plan => plan.patientId === overflow);
    const open = (request, id) => request('/patients/' + id + '/access', 'POST', {});
    for (const staffer of [medicine, rheum, nurse]) {
      const data = await ok(staffer, '/workspace');
      assert.ok(visible(data, overflow) && visible(data, neighbour), data.currentUser.id);
      assert.equal((await open(staffer, overflow)).status, 200);
    }
    // A named doctor retains this admission when reassigned away from the home department.
    const assign = wardId => ok(admin, '/admin/users/demo-eleri', 'PUT', { role: 'doctor', admin: false, headOf: null, wardId });
    await assign('icu');
    const named = await app.as('demo-eleri');
    const assigned = await ok(named, '/workspace');
    assert.ok(visible(assigned, overflow) && !visible(assigned, neighbour));
    await assign(null);
    const restored = await ok(named, '/workspace');
    assert.equal(restored.currentUser.wardAssigned, false);
    assert.ok(visible(restored, neighbour));

    const surgical = await ok(surgeon, '/workspace');
    assert.ok(inFlow(surgical));
    assert.ok(!canReadWard(surgical.currentUser, '4b'));
    // An open operation grants chart access without revealing that patient's bed.
    assert.ok(!chart(surgical, 'DEMO-2048').restricted && !visible(surgical, 'DEMO-2048'));
    assert.ok(visible(surgical, overflow) && !chart(surgical, overflow).wardRestricted);
    assert.ok(!visible(surgical, neighbour) && chart(surgical, neighbour).restricted);
    assert.equal((await open(surgeon, overflow)).status, 200);
    assert.equal((await open(surgeon, neighbour)).status, 400);
    assert.equal((await surgeon('/patients/' + neighbour + '/history')).status, 403);
    for (const mode of ['map', 'list']) {
      const html = renderWardWorkspace({ user: surgical.currentUser, records: surgical.wardRecords,
        departmentId: 'medicine', wardId: '4b', mode, h: String });
      assert.ok(html.includes('data-patient="' + overflow + '"'));
      assert.doesNotMatch(html, /Leo Anders|DEMO-2051/);
    }
    const data = await ok(unassigned, '/workspace');
    assert.equal(data.currentUser.wardId, null);
    assert.equal(data.currentUser.wardAssigned, false);
    assert.ok(!inFlow(data));
    assert.ok(!visible(data, overflow) && chart(data, overflow).restricted);
    assert.equal((await open(unassigned, overflow)).status, 400);
    const cover = await ok(unassigned, '/session/cover', 'POST', { wardId: '4b' });
    assert.ok(visible(cover, overflow));
    assert.ok(!visible(await ok(unassigned, '/session/cover', 'POST', { wardId: null }), overflow));

    // Removing a home takes effect for an open session and does not change the allocation.
    await ok(admin, structure, 'POST', { items: units.map(unit => unit.id === '4b' ? { ...unit, extraHomes: '' } : unit), expectedVersion: 1 });
    const removed = await ok(rheum, '/workspace');
    assert.ok(!visible(removed, overflow) && chart(removed, overflow).restricted);
    assert.equal((await open(rheum, overflow)).status, 400);
    assert.ok(visible(await ok(surgeon, '/workspace'), overflow));
  } finally { await app.close(); }
});
