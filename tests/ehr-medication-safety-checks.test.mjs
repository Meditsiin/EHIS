// Medication safety: weight-based doses in Estonian units, the anticholinergic review, emergency red cells,
// the second check of a medicine flagged for it and the first antibiotic dose from an order set. All data is fictional.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { draftPrescription, patientRecords, getDemoNow, tallinnDate } from '../ehr/model.js';
import { anticholinergicBurden, emergencyGroupAllowed } from '../ehr/medication-chart.js';
import { demoPassword } from '../server/ehr-security.mjs';

const maya = 'DEMO-2048', leo = 'DEMO-2051';
const hours = value => new Date(Date.parse(getDemoNow()) + value * 3600000).toISOString();

test('dose limits in Estonian units, medicines stopped during the stay and emergency red cells', () => {
  const base = patientRecords.find(record => record.patient.id === maya);
  const patient = { ...base, patient: { ...base.patient, age: 84, sex: 'Female', weightKg: 54, allergies: [], allergyDetails: [], location: { setting: 'Inpatient' } }, medications: [], doseRecords: [], homeMedications: [], infusionEvents: [], vitals: [], specialties: [] };
  const pcc = input => draftPrescription({ drugId: 'pcc', route: 'IV', frequency: 'Once', indication: 'Anticoagulant reversal', ...input }, patient);
  const calculated = pcc({ dose: '1350 RÜ', dosePerKg: 25 });
  assert.deepEqual([calculated.dose, calculated.dosePerKg, calculated.dosingWeightKg], ['1350 IU', 25, 54], 'a weight-based dose typed in RÜ keeps its calculation');
  assert.throws(() => pcc({ dose: '6000 RÜ' }), /listed dose/, 'above the single-dose limit');
  assert.throws(() => pcc({ dose: '1350,5 RÜ' }), /listed dose/, 'whole units only');
  // Medicines stopped during this stay, also in the emergency department, are named so they are not restarted unreviewed.
  const stay = { id: 'E-1', type: 'Inpatient', status: 'Active', start: hours(-30) };
  const chart = end => ({ patient: { age: 84 }, medications: [], encounters: [stay], homeMedications: [{ name: 'Oxybutynin 5 mg', status: 'Stopped', end }, { name: 'Amitriptyline 25 mg', status: 'Stopped', end }] });
  const burden = anticholinergicBurden(chart(hours(-40)));
  assert.deepEqual([burden.severity, burden.params.total, burden.params.before], ['info', 0, 6]);
  assert.match(burden.params.stopped, /oxybutynin 3, amitriptyline 3/);
  assert.equal(anticholinergicBurden(chart(hours(-24 * 30))), null, 'stopped long before this stay');
  assert.deepEqual(['O-', 'O+', 'A-'].map(group => emergencyGroupAllowed('rbc', 'A-', group)), [true, false, false], 'an RhD-negative patient gets O negative only');
});

test('a double-checked dose needs another checker with their own password; an order set gives the antibiotic now', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const { versions } = (await doctor('/workspace')).data.medication.config;
    assert.equal((await doctor('/medication/config/formulary', 'POST', { items: { pcc: { restricted: false, inStock: true, instructions: '', doubleCheck: true } }, expectedVersion: versions.formulary })).status, 200);
    let response = await doctor('/medications', 'POST', { patientId: maya, drugId: 'pcc', route: 'IV', dose: '1000 RÜ', frequency: 'Once', indication: 'Anticoagulant reversal' });
    assert.equal(response.status, 200, response.data.error);
    const pcc = response.data.records.find(item => item.patient.id === maya).medications.filter(item => item.drugId === 'pcc').at(-1);
    const slot = `${pcc.id}@${tallinnDate(pcc.start)}T${new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(pcc.start))}`;
    const give = extra => nurse('/doses', 'POST', { patientId: maya, medicationId: pcc.id, doseId: slot, action: 'given', time: pcc.start, batch: 'OC2701A', ...extra });
    for (const [extra, message] of [[{}, /Choose the second checker/], [{ secondCheckerId: 'demo-jaana', secondPassword: demoPassword }, /Choose the second checker/], [{ secondCheckerId: 'demo-andres', secondPassword: 'wrong' }, /password is incorrect/]]) {
      response = await give(extra);
      assert.equal(response.status, 409, JSON.stringify(extra));
      assert.match(response.data.error, message);
    }
    response = await give({ secondCheckerId: 'demo-andres', secondPassword: demoPassword });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.records.find(item => item.patient.id === maya).doseRecords.find(item => item.id === slot).secondChecker.id, 'demo-andres');

    const sets = (await doctor('/workspace')).data.orderConfig.sets;
    response = await doctor('/order-config/medicationOrders', 'POST', { expectedVersion: 0, items: [
      { label: 'Kit ceftriaxone', drugId: 'ceftriaxone', dose: '2 g', route: 'IV', frequency: 'Once daily' },
      { label: 'Kit paracetamol', drugId: 'paracetamol', dose: '1 g', route: 'Oral', frequency: 'Every 6 hours' },
    ] });
    assert.equal(response.status, 200, response.data.error);
    response = await doctor('/order-config/sets', 'POST', { expectedVersion: 0, items: [...sets, { label: 'Review kit', items: 'Kit ceftriaxone; Kit paracetamol', dayOffset: 0, bedNights: 0, ward: 'None' }] });
    assert.equal(response.status, 200, response.data.error);
    const set = response.data.orderConfig.sets.find(item => item.label === 'Review kit');
    response = await doctor(`/order-sets/${set.id}/apply`, 'POST', { patientId: leo, encounterId: 'current', startDate: '2026-12-04', priority: 'Routine', supportOverride: 'Reviewed with the pharmacist' });
    assert.equal(response.status, 200, response.data.error);
    const meds = response.data.records.find(item => item.patient.id === leo).medications;
    assert.equal(meds.findLast(item => item.drugId === 'ceftriaxone')?.firstDoseNow, true, 'the antibiotic is given now');
    assert.equal(meds.findLast(item => item.drugId === 'paracetamol')?.firstDoseNow, undefined, 'other medicines keep their round times');
  } finally { await app.close(); }
});
