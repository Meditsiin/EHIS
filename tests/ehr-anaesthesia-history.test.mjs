import assert from 'node:assert/strict';
import test from 'node:test';
import { assessmentPrefill } from '../ehr/or-icu.js';

const operation = { id: 'op-1', patientId: 'patient-1', encounterId: 'surgical-stay' };
const patient = { id: 'patient-1', age: 64, allergies: [], conditions: [] };
const apixaban = { id: 'home-apixaban', drugId: 'apixaban', name: 'Apixaban', dose: '5 mg', route: 'Oral', status: 'Taking', source: 'Patient' };

test('anaesthesia prefill snapshots a held home medicine independently of current prescriptions', () => {
  const hold = { reason: 'Withheld through surgery', at: '2026-11-29T08:30:00+02:00', by: 'Demo clinician' };
  const lastTaken = '2026-11-28T20:00:00+02:00';
  const record = {
    patient, medications: [], observations: [], diagnoses: [],
    homeMedications: [{ ...apixaban, lastTaken, hold }],
    notes: [{ body: 'A medicine mentioned only in narrative.' }],
  };
  const prefill = assessmentPrefill(operation, record, []);
  hold.reason = 'Changed after signing';
  assert.deepEqual(prefill.medications, []);
  assert.deepEqual(prefill.homeMedicines, [{
    id: apixaban.id, name: apixaban.name, dose: apixaban.dose, route: apixaban.route, source: apixaban.source,
    lastTaken, hold: { ...hold, reason: 'Withheld through surgery' },
  }]);
});

test('anaesthesia prefill skips duplicate and stopped entries and excludes prescriptions from other encounters', () => {
  const record = {
    patient, observations: [], diagnoses: [],
    medications: [
      { ...apixaban, status: 'Active', encounterId: 'surgical-stay' },
      { name: 'Paracetamol', dose: '500 mg', status: 'Active', encounterId: 'other-stay' },
    ],
    homeMedications: [apixaban, { ...apixaban, id: 'home-stopped', dose: '2.5 mg', status: 'Stopped' }],
  };
  const prefill = assessmentPrefill(operation, record, []);
  assert.deepEqual(prefill.medications, ['Apixaban 5 mg']);
  assert.deepEqual(prefill.homeMedicines, []);
});
