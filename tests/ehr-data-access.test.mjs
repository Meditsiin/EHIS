import test from 'node:test';
import assert from 'node:assert/strict';
import { accessLevels, builtInRoles, clinicalRoles, documentAccessDefinitions, documentAccessLevel, fieldAccessLevel, patientFieldDefinitions, resolveAccess } from '../ehr/permissions.js';
import { documentationTypes } from '../ehr/documents.js';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createSecurity } from '../server/ehr-security.mjs';

test('granular access preserves existing clinical roles and static fixtures', () => {
  assert.deepEqual(accessLevels, ['none', 'read', 'write']);
  // the care assistant reads the chart and writes only the weight measured with observations.
  for (const role of builtInRoles.filter(role => clinicalRoles.includes(role.basedOn) && !role.careAssistant && role.id !== 'records-office')) {
    const user = resolveAccess([role.id], builtInRoles);
    assert.ok(Object.values(user.fieldAccess).every(level => level === 'write'));
    assert.ok(Object.values(user.documentAccess).every(level => level === 'write'));
  }
  const careAssistant = resolveAccess(['care-assistant'], builtInRoles);
  assert.deepEqual(Object.entries(careAssistant.fieldAccess).filter(([, level]) => level === 'write').map(([key]) => key), ['weightKg']);
  assert.deepEqual(Object.entries(careAssistant.documentAccess).filter(([, level]) => level !== 'read').map(([key, level]) => [key, level]).toSorted(),
    [['addiction-counselling', 'none'], ['psychiatry', 'none'], ['psychology', 'none'], ['social-work', 'none']], 'Mental health and social work notes stay closed to the sitter');
  assert.equal(fieldAccessLevel({ role: 'doctor' }, 'contact.phone'), 'write');
  assert.equal(documentAccessLevel({ role: 'doctor' }, 'nursing'), 'write');
  assert.deepEqual(documentAccessDefinitions, Object.fromEntries(documentationTypes.map(type => [type.id, type.label])));
});

test('clinical roles combine field and document access without administrative roles widening it', () => {
  const monitor = { id: 'monitor', basedOn: 'student', permissions: [], studyIds: ['HEART-EE'], fieldAccess: { personalCode: 'none', 'contact.phone': 'read' }, documentAccess: { clinical: 'read', nursing: 'none' } };
  const reviewer = { id: 'reviewer', basedOn: 'student', permissions: [], studyIds: ['HEART-EE'], fieldAccess: { personalCode: 'read', 'contact.phone': 'none' }, documentAccess: { clinical: 'none', nursing: 'read' } };
  const definitions = [...builtInRoles, monitor, reviewer];
  const user = resolveAccess(['monitor', 'auditor'], definitions);
  assert.equal(fieldAccessLevel(user, 'personalCode'), 'none');
  assert.equal(fieldAccessLevel(user, 'contact.phone'), 'read');
  assert.equal(fieldAccessLevel(user, 'bloodType'), 'write', 'Unconfigured fields retain the legacy default');
  assert.equal(documentAccessLevel(user, 'nursing'), 'none');
  assert.equal(documentAccessLevel(user), 'read');
  assert.equal(documentAccessLevel(user, 'legacy-note-kind'), 'read', 'Unknown note kinds use the clinical policy');
  const combined = resolveAccess(['monitor', 'reviewer'], definitions);
  assert.equal(fieldAccessLevel(combined, 'personalCode'), 'read');
  assert.equal(documentAccessLevel(combined, 'nursing'), 'read');
  assert.equal(documentAccessLevel(combined, 'clinical'), 'read');
  assert.equal(documentAccessLevel(resolveAccess(['monitor', 'doctor'], definitions), 'clinical'), 'write');
  for (const id of ['auditor', 'itadmin', 'unknown']) {
    const nonclinical = resolveAccess([id], definitions);
    assert.deepEqual(Object.keys(nonclinical.fieldAccess), Object.keys(patientFieldDefinitions));
    assert.ok(Object.values(nonclinical.fieldAccess).every(level => level === 'none'));
    assert.ok(Object.values(nonclinical.documentAccess).every(level => level === 'none'));
  }
});

test('role policies reject malformed access, persist restrictions, and preserve omitted policies on updates', () => {
  const db = new PostgresDatabase(':memory:');
  db.seal = () => 'test-seal';
  db.exec('CREATE TABLE audit (id INTEGER PRIMARY KEY, patient_id TEXT, data TEXT); CREATE TABLE chart_access (id INTEGER PRIMARY KEY, patient_id TEXT, data TEXT)');
  try {
    const security = createSecurity(db, { seal: () => 'test-seal', settings: () => ({}), syslog: '' });
    const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
    const body = { label: 'Monitor', basedOn: 'student', permissions: [], adGroup: '', idleMinutes: null };
    for (const [field, validKey] of [['fieldAccess', 'contact.phone'], ['documentAccess', 'clinical']]) {
      for (const value of [null, [], 'none', { unknown: 'none' }, { [validKey]: 'admin' }, { [validKey]: null }, JSON.parse('{"__proto__":"write"}')]) {
        assert.throws(() => security.saveRole('monitor', { ...body, [field]: value }, fail), error => error.status === 400 && /valid access levels/.test(error.message));
      }
    }
    const policies = { fieldAccess: { personalCode: 'none', 'contact.phone': 'read' }, documentAccess: { clinical: 'read', nursing: 'none' } };
    const created = security.saveRole('monitor', { ...body, ...policies }, fail).after;
    assert.deepEqual(created.fieldAccess, policies.fieldAccess);
    assert.deepEqual(created.documentAccess, policies.documentAccess);
    const renamed = security.saveRole('monitor', { ...body, label: 'Renamed monitor' }, fail).after;
    assert.deepEqual(renamed.fieldAccess, policies.fieldAccess);
    assert.deepEqual(renamed.documentAccess, policies.documentAccess);
    assert.throws(() => security.saveRole('monitor', { ...body, label: 'Renamed monitor' }, fail), /No changes to save/);
    const saved = JSON.parse(db.prepare('SELECT data FROM role_definitions WHERE id=?').get('monitor').data);
    assert.deepEqual(saved.fieldAccess, policies.fieldAccess);
    const reset = security.saveRole('monitor', { ...body, label: 'Renamed monitor', fieldAccess: {}, documentAccess: {} }, fail).after;
    assert.deepEqual(reset.fieldAccess, {});
    assert.deepEqual(reset.documentAccess, {});
  } finally { db.close(); }
});
