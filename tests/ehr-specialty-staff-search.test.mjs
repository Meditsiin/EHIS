import test from 'node:test';
import assert from 'node:assert/strict';
import { installSpecialties } from '../ehr/specialties-view.js';
import { patientRecords } from '../ehr/model.js';

test('specialty staff searches retain source eligibility, defaults and required selections', () => {
  const previousDocument = globalThis.document;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  try {
    const doctor = { id: 'chosen-doctor', name: 'Chosen Doctor', role: 'doctor' };
    const nurse = { id: 'chosen-nurse', name: 'Chosen Nurse', role: 'nurse' };
    const therapist = { id: 'chosen-therapist', name: 'Chosen Therapist', role: 'physiotherapist' };
    const people = [doctor, nurse, therapist, { id: 'nonclinical', name: 'Administrator', role: 'administrator' }];
    const record = structuredClone(patientRecords[0]);
    record.specialties = [{ id: 'donation', patientId: record.patient.id, kind: 'donation', values: {} }];
    const handlers = {}, surface = { addEventListener(type, handler) { handlers[type] = handler; } };
    let html;
    installSpecialties({
      state: { role: 'clinician', currentUser: nurse, demoUsers: people }, root: surface, dialog: surface,
      record: () => record, records: () => [record], patientIdentity: () => '', timeField: () => '',
      openDialog: (title, body) => { html = body; },
    });
    const open = dataset => handlers.click({ target: { closest: selector => selector.includes('[data-spc-') ? { dataset, hasAttribute: () => false } : null } });
    const picker = id => html.split(`data-staff-picker="${id}"`)[1]?.split('data-staff-status')[0];
    const choices = id => [...picker(id).matchAll(/data-staff-choice="([^"]+)"/g)].map(match => match[1]);

    open({ spcNew: 'observation' });
    assert.deepEqual(choices('spc-orderedById'), [doctor.id]);
    assert.deepEqual(choices('spc-nurseId'), [nurse.id]);
    assert.match(picker('spc-orderedById'), /data-staff-value="spc-orderedById" value=""/);
    assert.match(picker('spc-orderedById'), /type="search"[^>]+required/);
    assert.match(picker('spc-nurseId'), /data-staff-value="spc-nurseId" value=""/);
    assert.doesNotMatch(picker('spc-nurseId'), /type="search"[^>]+required/);

    nurse.role = 'doctor';
    open({ spcNew: 'observation' });
    assert.match(picker('spc-orderedById'), /data-staff-value="spc-orderedById" value="chosen-nurse"/);
    nurse.role = 'nurse';

    open({ spcNew: 'homeNutrition' });
    assert.deepEqual(choices('spc-responsibleId'), [doctor.id, nurse.id]);
    assert.match(picker('spc-responsibleId'), /data-staff-value="spc-responsibleId" value="chosen-nurse"/);
    open({ spcNew: 'rehabilitation' });
    assert.deepEqual(choices('spc-responsibleId'), [doctor.id, therapist.id]);
    open({ spcEntry: 'donation' });
    assert.deepEqual(choices('spe-assigneeId'), [doctor.id, nurse.id]);
    assert.doesNotMatch(html, /data-staff-choice="(?:nonclinical|demo-[^"]+)"/);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
