// Fixes from the SIM10 hip-fracture simulation (docs/ehr-sim10-hip-fracture.md).
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { encounterRows, linkEncounters } from '../ehr/adt.js';
import { mayAcknowledge } from '../ehr/lab-results.js';
import { demoNow, draftPrescription, patientRecords } from '../ehr/model.js';

const maya = 'DEMO-2048';

test('an admission from the ED shows the ED visit rows; a cancelled transfer does not', () => {
  const rows = [{ id: 'ed-lab', encounterId: 'ENC-ED' }, { id: 'ward-obs', encounterId: 'ENC-WARD' }, { id: 'old', encounterId: 'ENC-OLD' }];
  const record = transfer => ({ emergency: [{ encounterId: 'ENC-ED', transfer }] });
  linkEncounters([record({ admissionId: 'ENC-WARD' })]);
  assert.deepEqual(encounterRows(rows, 'ENC-WARD').map(row => row.id), ['ed-lab', 'ward-obs']);
  assert.deepEqual(encounterRows(rows, 'ENC-ED').map(row => row.id), ['ed-lab'], 'the ED visit itself stays scoped');
  linkEncounters([record({ admissionId: 'ENC-WARD', cancelledAt: '2026-12-04T12:00:00Z' })]);
  assert.deepEqual(encounterRows(rows, 'ENC-WARD').map(row => row.id), ['ward-obs']);
  linkEncounters([]);
});

test('the clinician who ordered a test may acknowledge its result without being on the care team', () => {
  const context = { teams: [], assignments: [], orders: [{ id: 'ORD-1', requesterId: 'demo-mari' }], imagingOrders: [{ id: 'IMG-1', requesterId: 'demo-mari' }] };
  const mari = { id: 'demo-mari', name: 'Mari Kask', role: 'doctor' }, eleri = { id: 'demo-eleri', name: 'Eleri Raud', role: 'doctor' };
  assert.equal(mayAcknowledge(mari, 'P1', context, { patientId: 'P1', orderId: 'ORD-1' }), true);
  assert.equal(mayAcknowledge(mari, 'P1', context, { patientId: 'P1', imagingOrderId: 'IMG-1' }), true);
  assert.equal(mayAcknowledge(eleri, 'P1', context, { patientId: 'P1', orderId: 'ORD-1' }), false);
  assert.equal(mayAcknowledge(mari, 'P1', { teams: [], assignments: [] }, { patientId: 'P1', requester: 'Mari Kask' }), true, 'imaging reports name the requester');
  const records = [{ patient: { id: 'P1' }, encounters: [{ id: 'E1', status: 'Active', responsibleUserId: 'demo-eleri' }] }];
  assert.equal(mayAcknowledge(eleri, 'P1', { teams: [], assignments: [], records }, { patientId: 'P1', orderId: 'ORD-1' }), true, 'the responsible clinician of the stay');
});

test('home medicines can be withheld in hospital and resumed; a measured weight sets the dosing weight', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    let response = await doctor('/home-medications', 'POST', { patientId: maya, drugId: 'apixaban', route: 'Oral', dose: '5 mg', frequency: 'Twice daily', indication: 'Atrial fibrillation', source: 'Patient' });
    assert.equal(response.status, 200);
    const id = response.data.records.find(item => item.patient.id === maya).homeMedications.find(item => item.drugId === 'apixaban').id;
    assert.equal((await nurse(`/home-medications/${id}/hold`, 'POST', { expectedVersion: 1, reason: 'Surgery' })).status, 403, 'nurses do not decide to withhold');
    response = await doctor(`/home-medications/${id}/hold`, 'POST', { expectedVersion: 1, reason: 'Hip surgery tomorrow' });
    assert.equal(response.status, 200);
    const held = response.data.records.find(item => item.patient.id === maya).homeMedications.find(item => item.id === id);
    assert.equal(held.status, 'Taking');
    assert.equal(held.hold.reason, 'Hip surgery tomorrow');
    assert.equal((await doctor(`/home-medications/${id}/hold`, 'POST', { expectedVersion: 2, reason: 'Again' })).status, 409);
    response = await doctor(`/home-medications/${id}/resume`, 'POST', { expectedVersion: 2 });
    assert.equal(response.status, 200);
    assert.equal(response.data.records.find(item => item.patient.id === maya).homeMedications.find(item => item.id === id).hold, undefined);

    response = await nurse('/vitals', 'POST', { patientId: maya, round: null, time: demoNow, values: { weight: 64 } });
    assert.equal(response.status, 200);
    assert.equal(response.data.records.find(item => item.patient.id === maya).patient.weightKg, 64);
  } finally { await app.close(); }
});

test('paracetamol 1 g every 6 hours is allowed from 50 kg; the 60 mg/kg limit applies below', () => {
  const at = weightKg => ({ ...patientRecords[0], patient: { ...patientRecords[0].patient, weightKg, allergies: [], allergyDetails: [] }, medications: [] });
  const order = { drugId: 'paracetamol', route: 'IV', dose: '1 g', frequency: 'Every 6 hours', indication: 'Pain' };
  assert.equal(draftPrescription(order, at(62)).dose, '1 g');
  assert.throws(() => draftPrescription(order, at(45)), /limit/);
});

test('unrecorded doses stay unrecorded after midnight with or without a prescription author', async () => {
  const { doseSchedule, getDemoNow } = await import('../ehr/model.js');
  const record = structuredClone(patientRecords[0]);
  const base = { form: 'Tablet', dose: '5 mg', route: 'Oral', frequency: 'Once daily', times: ['08:00'], start: '2020-01-01T06:00:00Z', status: 'Active' };
  record.medications = [{ ...base, id: 'seed', drugId: 'amlodipine', name: 'Amlodipine' }, { ...base, id: 'RX-X', drugId: 'bisoprolol', name: 'Bisoprolol', authorId: 'demo-rasmus' }];
  record.doseRecords = [];
  const yesterday = new Date(Date.parse(getDemoNow()) - 86400000).toISOString().slice(0, 10);
  const status = id => doseSchedule(record, yesterday, 1).find(item => item.medication.id === id).doses[0].status;
  assert.equal(status('seed'), 'Not recorded');
  assert.equal(status('RX-X'), 'Not recorded');
});

test('a dose given before a prescription was replaced by a new dose can still be documented; not after the change', async () => {
  const { checkAdministration } = await import('../ehr/model.js');
  const replaced = { status: 'Replaced', start: '2026-12-04T08:00:00Z', end: '2026-12-07T06:00:00Z' };
  assert.doesNotThrow(() => checkAdministration(replaced, '2026-12-06T06:10:00Z'));
  assert.throws(() => checkAdministration(replaced, '2026-12-07T06:10:00Z'), /Stopped by/);
  assert.throws(() => checkAdministration({ ...replaced, status: 'Stopped' }, '2026-12-06T06:10:00Z'), /Stopped by/);
});
