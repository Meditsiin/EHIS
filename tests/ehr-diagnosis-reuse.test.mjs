import test from 'node:test';
import assert from 'node:assert/strict';
import { previousDiagnoses, draftDiagnosis } from '../ehr/diagnoses.js';

test('prior diagnosis choices stay on this patient, exclude current/error codes and retain the newest provenance', () => {
  const row = (id, encounterId, code, time, more = {}) => ({ id, patientId: 'P', encounterId, code, time, status: 'Active', certainty: 'Confirmed', ...more });
  const record = { patient: { id: 'P' }, encounters: [{ id: 'current' }, { id: 'old' }], diagnoses: [
    row('current', 'current', 'I10', '2026-12-04T08:00:00Z'),
    row('duplicate-current', 'old', 'I10', '2026-11-01T08:00:00Z'),
    row('older', 'old', 'R42', '2026-10-01T08:00:00Z'),
    row('latest', 'old', 'R42', '2026-11-01T08:00:00Z', { status: 'Resolved', certainty: 'Suspected', author: 'Previous clinician' }),
    row('wrong-patient', 'old', 'E87.5', '2026-12-03T08:00:00Z', { patientId: 'OTHER' }),
    row('error', 'old', 'N17.9', '2026-12-02T08:00:00Z', { status: 'Entered in error' }),
  ] };
  const before = structuredClone(record);
  const choices = previousDiagnoses(record, 'current');
  assert.deepEqual(choices.map(item => item.id), ['latest']);
  assert.equal(choices[0].author, 'Previous clinician');
  const input = { encounterId: 'current', code: choices[0].code, kind: 'Secondary', certainty: choices[0].certainty, onset: null, status: 'Active', onProblemList: false };
  const reviewed = draftDiagnosis(input, record);
  assert.equal(reviewed.occurrence, 'Repeated');
  assert.equal(reviewed.certainty, 'Suspected', 'Reuse does not silently upgrade diagnostic certainty');
  assert.deepEqual(record, before, 'Choosing and validating a prior code does not write a diagnosis');
});
