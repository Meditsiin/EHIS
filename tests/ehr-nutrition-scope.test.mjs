import test from 'node:test';
import assert from 'node:assert/strict';
import { installSpecialties } from '../ehr/specialties-view.js';
import { patientRecords } from '../ehr/model.js';

test('nutrition dialogs stay on the selected patient and cannot send a ward list', () => {
  const previousDocument = globalThis.document;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  try {
    const home = (id, service) => ({ id, kind: 'homeNutrition', status: 'Active', values: { service, responsibleId: 'doctor', nextContact: '2026-12-10' } });
    const records = patientRecords.slice(0, 2).map(record => structuredClone(record));
    records[0].specialties = [home('HOME-MAYA', 'Selected home service')];
    records[1].specialties = [home('HOME-LEO', 'Other patient home service'), { kind: 'dietOrder', status: 'Active', values: { from: '2026-12-01', restrictions: [], meals: ['lunch'], note: 'Other patient kitchen note' } }];
    let selected = records[0], body = '', title = '', saves = 0;
    const clicks = [], changes = [], surface = { addEventListener(type, handler) { if (type === 'click') clicks.push(handler); if (type === 'change') changes.push(handler); } };
    installSpecialties({
      state: { role: 'clinician', currentUser: { id: 'doctor', role: 'doctor' } }, root: surface, dialog: surface,
      record: () => selected, records: () => records, patientIdentity: patient => patient.name, date: value => value,
      openDialog: (heading, html) => { title = heading; body = html; }, saveChange: () => { saves++; },
    });
    const click = attribute => clicks[0]({ target: { closest: selectors => selectors.includes(`[${attribute}]`) ? { dataset: {}, hasAttribute: name => name === attribute } : null } });
    click('data-spc-kitchen');
    assert.equal(title, 'Patient meal orders');
    assert.match(body, /Maya Bennett/);
    assert.doesNotMatch(body, /Leo Anders|Other patient kitchen note|spc-k-group|spc-kitchen-send/);
    click('data-spc-home');
    assert.equal(title, 'Home nutrition services');
    assert.match(body, /Selected home service|HOME-MAYA/);
    assert.doesNotMatch(body, /Leo Anders|Other patient home service|HOME-LEO/);
    selected = { ...selected, specialties: [] };
    click('data-spc-home');
    assert.match(body, /No home nutrition services for this patient/);
    assert.doesNotMatch(body, /HOME-LEO/);
    selected = { ...selected, patient: { ...selected.patient, location: { setting: 'Outpatient' } } };
    click('data-spc-kitchen');
    assert.match(body, /No meal order for this patient on the selected date and meal/);
    const prior = body;
    click('data-spc-kitchen-send');
    changes[0]({ target: { id: 'spc-k-group' } });
    assert.equal(saves, 0, 'Removed ward actions cannot be invoked through a stale DOM control');
    assert.equal(body, prior);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
