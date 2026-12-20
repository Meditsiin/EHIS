// Doses in micrograms: weight-based trauma analgesia, controlled-drug reconciliation in mg and titration by repeats.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { doseMg, draftPrescription, perKgDose, plannedDoses, tallinnDate } from '../ehr/model.js';
import { demoPassword } from '../server/ehr-security.mjs';

const leo = 'DEMO-2051';
const recordOf = (response, id) => response.data.records.find(item => item.patient.id === id);

test('microgram doses convert to mg, stay within the listed range and titration allows up to 9 repeats', () => {
  assert.deepEqual(['45 mcg', '5 mg', '1 g', '2500 mcg in 50 mL'].map(doseMg), [0.045, 5, 1000, null]);
  const child = { patient: { id: 'T', age: 9, weightKg: 30, allergies: [] }, observations: [], medications: [], encounters: [] };
  assert.equal(perKgDose(1.5, 30, 'mcg'), '45 mcg');
  const fentanyl = draftPrescription({ drugId: 'fentanyl', route: 'Intranasal', dose: '', dosePerKg: 1.5, frequency: 'Once' }, child);
  assert.deepEqual([fentanyl.dose, fentanyl.dosePerKg], ['45 mcg', 1.5]);
  assert.throws(() => draftPrescription({ drugId: 'fentanyl', route: 'Intranasal', dose: '', dosePerKg: 3, frequency: 'Once' }, child), /range/);
  assert.throws(() => draftPrescription({ drugId: 'fentanyl', route: 'IV', dose: '500 mcg', frequency: 'Once' }, child), /listed dose/);
  assert.equal(draftPrescription({ drugId: 'fentanyl', route: 'IV infusion', dose: '2500 mcg in 50 mL', frequency: 'Continuous', infusion: { rate: 50, min: 25, max: 150, target: 'CPOT under 3' } }, child).infusion.unit, 'mcg/h');
  const adult = { ...child, patient: { ...child.patient, age: 40, weightKg: 80 } };
  const morphine = count => draftPrescription({ drugId: 'morphine', route: 'IV', dose: '2 mg', frequency: 'Once', repeat: { count, afterMinutes: 5, criterion: 'Pain above 3/10' } }, adult);
  assert.equal(morphine(4).repeat.count, 4);
  assert.throws(() => morphine(10), /1 to 9 repeats/);
});

test('API: intranasal fentanyl 45 mcg reconciles in mg in the controlled-drug register; morphine titration is one order with repeats', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    let response = await doctor('/medications', 'POST', { patientId: leo, drugId: 'fentanyl', route: 'Intranasal', dose: '45 mcg', frequency: 'Once' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const rx = recordOf(response, leo).medications.find(item => item.drugId === 'fentanyl'), register = `/medications/${rx.id}/controlled`;
    assert.equal((await nurse(register, 'POST', { action: 'Issued', quantity: 0.1, reason: 'One 100 mcg ampoule' })).status, 200);
    const dose = { patientId: leo, medicationId: rx.id, doseId: plannedDoses(rx, tallinnDate(rx.start), 1)[0].id, action: 'given', time: rx.start, secondCheckerId: 'demo-andres', secondPassword: demoPassword };
    assert.equal((await nurse('/doses', 'POST', { ...dose, quantity: 0.05 })).status, 400, 'more than prescribed');
    assert.equal((await nurse('/doses', 'POST', { ...dose, quantity: 45 })).status, 400, 'the register counts mg, not mcg');
    assert.equal((await nurse('/doses', 'POST', { ...dose, quantity: 0.045 })).status, 200);
    const residue = { action: 'Destroyed', reason: 'Unused residue', secondCheckerId: 'demo-andres', secondPassword: demoPassword };
    assert.equal((await nurse(register, 'POST', { ...residue, quantity: 0.06 })).status, 409, 'only 0.055 mg is unaccounted');
    assert.equal((await nurse(register, 'POST', { ...residue, quantity: 0.055 })).status, 200);

    const morphine = count => doctor('/medications', 'POST', { patientId: leo, drugId: 'morphine', route: 'IV', dose: '2 mg', frequency: 'Once', repeat: { count, afterMinutes: 5, criterion: 'Pain above 3/10' } });
    assert.equal((await morphine(10)).status, 400);
    response = await morphine(4);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.deepEqual(recordOf(response, leo).medications.find(item => item.drugId === 'morphine' && item.repeat).repeat, { count: 4, afterMinutes: 5, criterion: 'Pain above 3/10' });
  } finally { await app.close(); }
});
