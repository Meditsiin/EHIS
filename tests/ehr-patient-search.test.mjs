import test from 'node:test';
import assert from 'node:assert/strict';
import { matchingPatients, patientLabel, patientPicker } from '../ehr/patient-search.js';

const first = { patient: { id: 'P-1', name: 'Mari Kask', dob: '1980-01-08', personalCode: '48001080001' }, encounters: [{ id: 'CASE-10' }] };
const namesake = { patient: { id: 'P-2', name: 'Mari Kask', dob: '1990-02-09', personalCode: '49002090002' }, encounters: [{ id: 'CASE-20' }] };

test('patient lookup uses shared identity and wildcard matching within the caller eligibility list', () => {
  for (const query of ['kask mari', '08.01.1980', '1980-01-08', '48001080001', 'P-1', 'CASE-10', 'M?ri K*sk']) {
    assert.deepEqual(matchingPatients([first], query), [first], query);
  }
  assert.deepEqual(matchingPatients([first], namesake.patient.personalCode), [], 'Searching cannot reveal an ineligible namesake');
  assert.deepEqual(matchingPatients([first, namesake], '1990-02-09'), [namesake]);
});

test('patient choices distinguish namesakes with birth date and both patient identifiers', () => {
  assert.notEqual(patientLabel(first.patient), patientLabel(namesake.patient));
  const label = patientLabel(first.patient);
  for (const text of ['Mari Kask', '1980', '48001080001', 'P-1']) assert.ok(label.includes(text));
  const foreign = { id: 'F-1', name: 'Foreign patient', identityDocument: { number: 'AB1234' } };
  assert.ok(patientLabel(foreign).includes('AB1234'));
  assert.equal(patientLabel({ id: 'TEMP-1', name: 'Unknown patient' }), 'Unknown patient · TEMP-1');
});

test('patient picker keeps stable select ids and escapes patient-authored identity values', () => {
  const record = { patient: { id: 'P-unsafe', name: '<img src=x onerror=alert(1)>', personalCode: '123' }, encounters: [] };
  const html = patientPicker('book-patient', 'Patient', [record], record.patient.id);
  assert.ok(html.includes('id="book-patient"'));
  assert.ok(html.includes('required'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes(namesake.patient.personalCode));
});

test('a picker without a valid default selects nobody instead of the first patient', () => {
  const html = patientPicker('book-patient', 'Patient', [first, namesake], null);
  assert.ok(!html.includes('selected>Mari'));
  assert.ok(!/value="P-\d" selected/.test(html));
  assert.ok(html.includes('value="" disabled selected'));
});

test('emergency picker preserves the explicit unknown-patient choice without adding a patient record', () => {
  const html = patientPicker('ed-patient', 'Patient', [first], 'unknown', { extraOptions: [['unknown', 'Unknown patient']] });
  assert.ok(html.includes('value="unknown" selected'));
  assert.ok(html.includes(first.patient.personalCode));
  assert.ok(!html.includes(namesake.patient.personalCode));
  assert.deepEqual(matchingPatients([first], 'unknown'), []);
});

const largeRegister = Array.from({ length: 2500 }, (_, index) => ({ patient: { id: `L-${index}`, name: `Patient ${index}`, personalCode: String(90000000000 + index) }, encounters: [] }));

test('large patient pickers initially render at most 20 patients and report the full count', () => {
  const html = patientPicker('large-patient', 'Patient', largeRegister, null);
  assert.equal((html.match(/<option value="L-/g) || []).length, 20);
  assert.ok(html.includes('2500 matching patients'));
  assert.ok(!html.includes('role="status" hidden'));
  assert.ok(!html.includes('value="L-2499"'));
  const matches = matchingPatients(largeRegister, largeRegister.at(-1).patient.personalCode);
  assert.deepEqual(matches, [largeRegister.at(-1)], 'Search includes patients beyond the displayed choices');
  const searched = patientPicker('large-search-result', 'Patient', matches, null);
  assert.ok(searched.includes('value="L-2499"'));
});

test('bounded choices retain a selected patient beyond the first page without selecting a different patient', () => {
  const html = patientPicker('large-selected', 'Patient', largeRegister, 'L-2499');
  assert.equal((html.match(/<option value="L-/g) || []).length, 20);
  assert.ok(html.includes('value="L-2499" selected'));
  assert.equal((html.match(/value="L-2499"/g) || []).length, 1);
  assert.ok(!html.includes('value="L-19"'));
  const unknown = patientPicker('large-unknown', 'Patient', largeRegister, 'unknown', { extraOptions: [['unknown', 'Unknown patient']] });
  assert.equal((unknown.match(/<option value="L-/g) || []).length, 20);
  assert.ok(unknown.includes('value="unknown" selected'));
});

test('an exact name match comes before partial matches (SIM12 0N2)', () => {
  const partial = { patient: { id: 'P-3', name: 'Helgi Laurits', dob: '1950-01-01', personalCode: '45001010003' }, encounters: [] };
  const exact = { patient: { id: 'P-4', name: 'Helgi Laur', dob: '1958-03-03', personalCode: '45803030004' }, encounters: [] };
  assert.deepEqual(matchingPatients([partial, exact], 'helgi laur').map(record => record.patient.id), ['P-4', 'P-3']);
});
