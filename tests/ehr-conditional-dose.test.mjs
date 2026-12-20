import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { importCandidates, updateDose } from '../ehr/model.js';
import { nurseNote } from '../ehr/medication-view.js';
import { fhirMedicationBundle } from '../ehr/medication-chart.js';

test('a conditional one-time dose requires documented confirmation outside the medication round', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const patientId = 'DEMO-2051';
    const record = response => response.data.records.find(item => item.patient.id === patientId);
    const startCondition = 'New result A < 2 OR result B > 3. ' + 'Test details. '.repeat(22);
    const order = { patientId, drugId: 'omeprazole', dose: '40 mg', route: 'IV', frequency: 'Once',
      infuseOverMinutes: 20, nursingInstructions: 'Use the test line.', startCondition };
    assert.equal((await nurse('/medications', 'POST', order)).status, 403);
    for (const invalid of [{ frequency: 'Once daily' }, { startCondition: ' ' }, { startCondition: 1 }, { startCondition: 'a'.repeat(501) }]) {
      assert.equal((await doctor('/medications', 'POST', { ...order, ...invalid })).status, 400);
    }
    const signed = await doctor('/medications', 'POST', order);
    assert.equal(signed.status, 200, signed.data.error);
    const rx = record(signed).medications.find(item => item.startCondition);
    assert.equal(rx.startCondition, startCondition.trim());
    assert.match(nurseNote(rx), /A &lt; 2/);
    assert.match(nurseNote(rx), /Use the test line/);
    assert.ok(JSON.stringify(fhirMedicationBundle(record(signed))).includes(rx.startCondition));
    const previous = { ...record(signed), encounters: [{ type: 'Inpatient', status: 'Completed', id: 'previous' }], medications: [{ ...rx, encounterId: 'previous', status: 'Completed' }] };
    const [copy] = importCandidates(previous, 'previous', 'hospital');
    assert.equal(copy.body.startCondition, rx.startCondition);
    assert.equal(copy.body.nursingInstructions, rx.nursingInstructions);
    assert.ok(importCandidates(previous, 'previous', 'home')[0].error);
    const item = { medicationId: rx.id, doseId: rx.id + '@2026-12-04T10:30' };
    const round = { patientId, action: 'given', time: '2026-12-04T10:30:00+02:00', wristband: patientId };
    assert.equal((await nurse('/doses/batch', 'POST', { ...round, items: [item] })).status, 400);
    const proof = { conditionMet: true, conditionEvidence: '10:25 test result B = 4' };
    for (const outsideProof of [{}, proof]) {
      const request = await nurse('/doses', 'POST', { ...round, medicationId: rx.id, elsewhere: 'Demo hospital', ...outsideProof });
      assert.equal(request.status, 400);
      assert.match(request.data.error, /administration chart/);
    }
    const historical = { id: rx.id + '@prior@2026-12-04T10:29', medicationId: rx.id, action: 'given', elsewhere: 'Demo hospital' };
    const replaced = { ...record(signed), doseRecords: [historical], medications: [{ ...rx, status: 'Replaced' }] };
    assert.equal(updateDose(replaced, { ...item, doseId: historical.id, action: 'planned', reason: 'Wrong order' }), null);
    for (const invalid of [{}, { ...proof, conditionMet: 'true' }, { ...proof, conditionEvidence: ' ' }, { ...proof, conditionEvidence: 'a'.repeat(201) }]) {
      assert.equal((await nurse('/doses', 'POST', { ...round, ...item, ...invalid })).status, 400);
    }
    const given = await nurse('/doses', 'POST', { ...round, ...item, ...proof });
    assert.equal(given.status, 200, given.data.error);
    const saved = record(given).doseRecords.find(entry => entry.id === item.doseId);
    assert.equal(saved.conditionMet, true);
    assert.equal(saved.conditionEvidence, proof.conditionEvidence);
    const exported = fhirMedicationBundle(record(given)).entry.find(({ resource }) =>
      resource.resourceType === 'MedicationAdministration' && resource.request.reference === 'MedicationRequest/' + rx.id).resource;
    const confirmation = exported.note.find(note => note.text.startsWith('Condition met: '));
    assert.deepEqual(confirmation, { time: saved.recordedAt, authorString: saved.by, text: 'Condition met: ' + proof.conditionEvidence });
  } finally { await app.close(); }
});
