import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyListText, patientRecords } from '../ehr/model.js';
import { assessmentPrefill, seedConfig, seedOperations } from '../ehr/or-icu.js';

test('theatre case and pre-anaesthesia assessment distinguish unknown, negative and active allergies', async context => {
  const operation = { ...seedOperations[0], patientId: patientRecords[0].patient.id };
  const record = structuredClone(patientRecords[0]);
  const eventTarget = { addEventListener() {}, querySelector: () => ({ querySelectorAll: () => [] }) };
  const previousDocument = globalThis.document;
  const previousTextArea = globalThis.HTMLTextAreaElement;
  context.after(() => {
    globalThis.document = previousDocument;
    globalThis.HTMLTextAreaElement = previousTextArea;
  });
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  globalThis.HTMLTextAreaElement = class HTMLTextAreaElement {};
  const { installOrIcu, openCase, transfusionReactions } = await import('../ehr/or-icu-view.js');
  let html;
  installOrIcu({
    state: { orIcu: { config: seedConfig, operations: [operation] } },
    root: eventTarget, dialog: eventTarget, records: () => [record],
    date: () => '', time: () => '', stamp: () => '',
    openDialog: (_title, body) => { html = body; },
  });

  const unitsIssued = [{ number: 'BAG-1', status: 'Stopped (reaction)', reaction: { type: 'Other', severity: 'Moderate', at: '2027-05-04T09:05:00Z', note: 'Chills <45 mL>' } }];
  record.bloodOrders = [{ patientId: operation.patientId, encounterId: operation.encounterId, unitsIssued }];
  openCase(operation.id, 'summary');
  assert.match(html, /Reported transfusion reaction.*BAG-1.*Chills &lt;45 mL&gt;/);
  unitsIssued[0].end = { volume: 45 };
  unitsIssued.push({ number: 'BAG-2', hold: { at: '2027-05-04T09:10:00Z', reason: '<pending>' } });
  assert.match(transfusionReactions(record, operation.encounterId), /45 mL.*Issue on hold.*BAG-2.*&lt;pending&gt;/);
  assert.equal(transfusionReactions(record, 'other-stay'), '');
  assert.equal(transfusionReactions(record, 'all'), '');
  assert.equal(transfusionReactions({ ...record, patient: { id: 'other' } }, operation.encounterId), '');
  record.patient.allergies = [];
  record.patient.allergyDetails = [];
  openCase(operation.id, 'summary');
  assert.match(html, /Allergies not recorded/);
  assert.doesNotMatch(html, /No known drug allergies/);
  assert.deepEqual(assessmentPrefill(operation, record, []).allergies, []);

  record.patient.allergies = [emptyListText.allergies];
  openCase(operation.id, 'summary');
  assert.match(html, /No known drug allergies/);
  assert.deepEqual(assessmentPrefill(operation, record, []).allergies, [emptyListText.allergies]);

  record.patient.allergies = ['Refuted fictional substance'];
  record.patient.allergyDetails = [
    { allergen: 'Refuted fictional substance', certainty: 'Refuted' },
    { allergen: '<Fictional substance>', reaction: 'Anaphylaxis' },
  ];
  openCase(operation.id, 'summary');
  assert.match(html, /&lt;Fictional substance&gt; · Anaphylaxis/);
  assert.doesNotMatch(html, /Refuted fictional substance/);
  assert.deepEqual(assessmentPrefill(operation, record, []).allergies, ['<Fictional substance> · Anaphylaxis']);
});
