import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords } from '../ehr/model.js';
import { installSpecialties, openSpecialty } from '../ehr/specialties-view.js';

test('the receiving nurse can take over the active order independently of recording a check', t => {
  const record = structuredClone(patientRecords[0]);
  const item = {
    id: 'OBS-HANDOFF', patientId: record.patient.id, kind: 'observation', status: 'Active',
    values: { nurseId: 'sending-nurse', observationLevel: 'Continuous 1:1', reason: 'Demo handoff' },
    messages: [], entries: [], version: 3,
  };
  record.specialties = [item];
  const handlers = {}, saves = [], error = { dataset: {}, scrollIntoView() {} };
  const surface = { addEventListener(type, handler) { handlers[type] = handler; } };
  const nurse = { role: 'nurse', id: 'receiving-nurse' };
  const state = { role: 'clinician', currentUser: nurse };
  const previousDocument = globalThis.document;
  t.after(() => { globalThis.document = previousDocument; });
  globalThis.document = { head: { append() {} }, createElement: () => ({}), querySelector: () => error };
  let footer;
  installSpecialties({
    root: surface, dialog: surface, state, records: () => [record], stamp: value => value,
    patientIdentity: patient => patient.name, openDialog: (_title, _body, actions) => { footer = actions; },
    saveChange: (...args) => saves.push(args),
  });
  const takeOver = () => handlers.click({
    target: { closest: selector => selector.includes('[data-spc-take-observation]') ? {
      hasAttribute: () => false, dataset: { spcTakeObservation: '', spcId: item.id, version: '3' },
    } : null },
  });
  openSpecialty(item.id);
  assert.match(footer, /data-spc-entry/);
  assert.match(footer, /data-spc-take-observation/);
  takeOver();
  assert.equal(saves.length, 1);
  const [path, body, , options] = saves[0];
  assert.equal(path, 'specialties/OBS-HANDOFF');
  assert.equal(options.method, 'PUT');
  assert.deepEqual(body, { expectedVersion: 3, values: { ...item.values, nurseId: nurse.id } });
  item.version++;
  takeOver();
  assert.equal(saves.length, 1);
  assert.match(error.textContent, /changed since this revision/);
  item.values.nurseId = nurse.id;
  openSpecialty(item.id);
  assert.doesNotMatch(footer, /data-spc-take-observation/);
  state.currentUser = { role: 'care-assistant', id: 'assistant' };
  openSpecialty(item.id);
  assert.match(footer, /data-spc-entry/);
  assert.doesNotMatch(footer, /data-spc-take-observation/);
  state.currentUser = nurse;
  item.values.nurseId = 'sending-nurse';
  item.status = 'Ended';
  openSpecialty(item.id);
  assert.doesNotMatch(footer, /data-spc-take-observation/);
});
