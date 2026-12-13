import test from 'node:test';
import assert from 'node:assert/strict';
import { installSpecialties, specialtyBadges, specialtiesBlock } from '../ehr/specialties-view.js';

test('screening navigation remains available while its header alert only shows due programmes', () => {
  const previousDocument = globalThis.document;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  try {
    let record = { patient: { id: 'TEST', age: 20, sex: 'Male' }, specialties: [] };
    const surface = { addEventListener() {} };
    installSpecialties({ record: () => record, root: surface, dialog: surface, icon: () => '' });
    const none = specialtyBadges();
    assert.equal(none.primary, '', 'No header alert is shown when screening is not due');
    const navigation = specialtiesBlock();
    assert.match(navigation, /class="text-button" data-spc-hub="screening">Screening records/);
    assert.doesNotMatch(navigation, /class="badge/);
    record = { ...record, patient: { ...record.patient, age: 58, sex: 'Female' } };
    const due = specialtyBadges();
    assert.equal((due.primary.match(/data-spc-hub="screening"/g) || []).length, 1, 'Multiple due programmes share a single entry');
    assert.match(due.primary, /class="badge amber"/);
    assert.match(due.primary, /Cervical cancer screening/);
    assert.match(due.primary, /Breast cancer screening/);
    assert.equal(due.secondary, '');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
