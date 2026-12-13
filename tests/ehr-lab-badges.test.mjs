import test from 'node:test';
import assert from 'node:assert/strict';
import { acknowledgementTasks } from '../ehr/lab-results.js';

test('a result that is both critical and an AKI warning shows both badges', () => {
  const user = { id: 'demo-siim', role: 'doctor', name: 'Siim' };
  const row = { id: 'L1', patientId: 'P1', label: 'Renal panel', status: 'Released', version: 1, releasedBy: 'Lab', releasedAt: '2026-01-01T10:00:00Z', amendments: [], values: { potassium: 6.8, creatinine: 300 }, aki: { value: 300, ratio: 2, rise: 150 }, escalation: { dueAt: '2000-01-01T00:00:00Z', userId: user.id, userName: 'Siim' } };
  const html = acknowledgementTasks({ h: String, stamp: String, num: String, currentUser: user, labResults: [row], acknowledgements: [], teams: [], assignments: [{ patientId: 'P1', teamIds: [], staffIds: [user.id] }], records: [{ patient: { id: 'P1', name: 'Maya Bennett' } }] });
  assert.match(html, />Critical</);
  assert.match(html, />Acute kidney injury</);
});
