import test from 'node:test';
import assert from 'node:assert/strict';
import { seedTeams, seedAssignments, mergeTeams, careTeamFor, patientIdsOf, canViewPatientsOf, canManageCare, canPrescribe, canRecordHomeMedication, canAdminister, staff } from '../ehr/care-teams.js';

const context = { teams: seedTeams, assignments: seedAssignments };
const ids = people => people.map(person => person.id);

test('a patient care team combines team members and individually assigned staff', () => {
  assert.deepEqual(ids(careTeamFor('DEMO-2048', context)), ['demo-andres', 'demo-jaana', 'demo-rasmus', 'demo-kai', 'demo-katrin', 'demo-nightnurse']);
  assert.ok(patientIdsOf('demo-nightnurse', context).includes('DEMO-2048'), 'The ward night nurse is on the ward nursing team');
  assert.deepEqual(ids(careTeamFor('DEMO-2062', context)), ['demo-eleri']);
  assert.deepEqual(careTeamFor('DEMO-UNKNOWN', context), []);
  assert.deepEqual(patientIdsOf('demo-andres', context), ['DEMO-2048', 'DEMO-2051']);
  assert.deepEqual(patientIdsOf('demo-piret', context), []);
  assert.deepEqual(patientIdsOf('demo-katrin', context), ['DEMO-2048']);
});

test('changing a team changes it for every patient on that team', () => {
  const teams = mergeTeams([{ id: 'TEAM-MED-A', name: 'Medicine team A', memberIds: ['demo-siim'] }]);
  const changed = { teams, assignments: seedAssignments };
  assert.deepEqual(ids(careTeamFor('DEMO-2048', changed)), ['demo-siim', 'demo-jaana', 'demo-katrin', 'demo-nightnurse']);
  assert.deepEqual(ids(careTeamFor('DEMO-2051', changed)), ['demo-siim', 'demo-jaana', 'demo-nightnurse']);
  assert.deepEqual(patientIdsOf('demo-andres', changed), []);
  assert.equal(teams.length, seedTeams.length, 'Saved teams replace their fixture instead of duplicating it');
});

test('viewing another staff member’s patients depends on role and shared teams', () => {
  assert.ok(canViewPatientsOf('demo-siim', 'demo-jaana', seedTeams), 'Doctors can view any colleague');
  assert.ok(canViewPatientsOf('demo-rasmus', 'demo-andres', seedTeams), 'Residents can view teammates');
  assert.ok(!canViewPatientsOf('demo-rasmus', 'demo-siim', seedTeams), 'Residents cannot view staff outside their teams');
  assert.ok(!canViewPatientsOf('demo-kai', 'demo-andres', seedTeams), 'Students see only their own list');
  assert.ok(canViewPatientsOf('demo-kai', 'demo-kai', seedTeams));
  assert.ok(!canViewPatientsOf('demo-andres', 'nobody', seedTeams));
  assert.ok(!canViewPatientsOf('nobody', 'demo-andres', seedTeams));
  assert.deepEqual([...new Set(staff.filter(canManageCare).map(person => person.role))].sort(), ['doctor', 'nurse']);
  assert.ok(staff.filter(person => ['doctor', 'nurse'].includes(person.role)).every(canManageCare));
});

test('allied health and department roles do not acquire prescribing or care management permissions', () => {
  for (const person of staff.filter(person => ['physiotherapist', 'laboratory', 'radiologist'].includes(person.role))) {
    assert.equal(canManageCare(person), false, person.name);
    assert.equal(canPrescribe(person), false, person.name);
    assert.equal(canRecordHomeMedication(person), false, person.name);
    assert.equal(canAdminister(person), false, person.name);
  }
});
