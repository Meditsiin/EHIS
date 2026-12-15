// SIM14 P4: weight-based neonatal prescribing (mg/kg, mL/kg/day, newborn weights in grams), extended-interval gentamicin
// and the obstetric medicines of the pre-eclampsia scenario.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { draftPrescription, patientRecords, plannedDoses, tallinnTimeToISO, getDemoNow, addDays, tallinnDate, latestMeasuredWeight, formulary, tests } from '../ehr/model.js';
import { register, drugLevels, prescriptionDefaults, nurseProtocols, prescriptionCoverage } from '../ehr/medication-chart.js';
import { checkProblem, interventionSlots } from '../ehr/nursing.js';
import { authoredDocumentKinds, defaultDocumentationType } from '../ehr/documents.js';
import { translate } from '../ehr/i18n.js';

const maya = 'DEMO-2048';
const base = patientRecords.find(record => record.patient.id === maya);
const record = (patch = {}, medications = []) => ({ ...base, patient: { ...base.patient, allergies: [], allergyDetails: [], location: { setting: 'Inpatient' }, ...patch }, medications, doseRecords: [], homeMedications: [], infusionEvents: [], vitals: [], specialties: [] });
const baby = record({ age: 0, weightKg: 2.05 });
const refused = (input, chart, code) => assert.throws(() => draftPrescription(input, chart), error => error.code === code, JSON.stringify(input));

test('a dose in mg/kg uses the current weight and keeps the mg/kg dose and the dosing weight', () => {
  const ampicillin = draftPrescription({ drugId: 'ampicillin', route: 'IV', dose: '', dosePerKg: 50, frequency: 'Every 12 hours' }, baby);
  assert.deepEqual([ampicillin.dose, ampicillin.dosePerKg, ampicillin.dosingWeightKg, ampicillin.dailyMg], ['102.5 mg', 50, 2.05, 205]);
  assert.equal(translate('et', '{perKg} mg/kg × {weight} kg = {dose}', { perKg: '50', weight: '2,05', dose: '102,5 mg' }), '50 mg/kg × 2,05 kg = 102,5 mg');
  refused({ drugId: 'ampicillin', route: 'IV', dosePerKg: 50, frequency: 'Every 12 hours' }, record({ weightKg: null }), 'weight');
  refused({ drugId: 'ampicillin', route: 'IV', dosePerKg: 150, frequency: 'Every 12 hours' }, baby, 'dose');
  assert.match(translate('et', '150 mg/kg is outside the 25–100 mg/kg range for one dose of Ampicillin.'), /^150 mg\/kg on väljaspool ravimi Ampitsilliin/);
  // An adult dose for a newborn exceeds the per-kg daily limit.
  refused({ drugId: 'ampicillin', route: 'IV', dose: '1 g', frequency: 'Every 12 hours' }, baby, 'dose');
  assert.throws(() => draftPrescription({ drugId: 'ampicillin', route: 'IV', dosePerKg: '50', frequency: 'Every 12 hours' }, baby), /mg\/kg/);
  assert.throws(() => draftPrescription({ drugId: 'anti-d', route: 'Intramuscular', dosePerKg: 10, frequency: 'Once' }, baby), /mg\/kg/, 'not a mass dose');
  // An adult keeps the usual listed doses.
  assert.equal(draftPrescription({ drugId: 'ampicillin', route: 'IV', dose: '2 g', frequency: 'Every 6 hours' }, record()).dose, '2 g');
});

test('extended-interval gentamicin repeats every 36 or 48 hours from the first dose and has a trough level', () => {
  const draft = draftPrescription({ drugId: 'gentamicin', route: 'IV', dosePerKg: 5, frequency: 'Every 36 hours' }, baby);
  assert.deepEqual([draft.dose, draft.times], ['10.3 mg', null]);
  const start = tallinnTimeToISO('2027-02-23T05:00');
  const doses = plannedDoses({ id: 'RX-G', ...draft, start, status: 'Active' }, '2027-02-23', 4).map(dose => dose.plannedAt);
  assert.deepEqual(doses, [start, tallinnTimeToISO('2027-02-24T17:00'), tallinnTimeToISO('2027-02-26T05:00')]);
  const every48 = plannedDoses({ id: 'RX-G2', ...draft, frequency: 'Every 48 hours', start, status: 'Active' }, '2027-02-24', 3);
  assert.deepEqual(every48.map(dose => dose.id), ['RX-G2@2027-02-25T05:00']);
  assert.ok(!formulary.find(drug => drug.id === 'gentamicin').products[0].frequencies.includes('Every other day'), 'no second 48-hour choice');
  refused({ drugId: 'gentamicin', route: 'IV', dosePerKg: 10, frequency: 'Every 36 hours' }, baby, 'dose');
  assert.throws(() => draftPrescription({ drugId: 'gentamicin', route: 'IV', dosePerKg: 5, frequency: 'Every 36 hours', timesFromStart: true }, baby), /every 2 to 24 hours/);
  assert.equal(tests.gentamicin.drugId, 'gentamicin');
  const chart = { ...baby, observations: [{ id: 'O1', testId: 'gentamicin', value: 1.4, time: tallinnTimeToISO('2027-02-24T16:30') }] };
  assert.deepEqual(drugLevels(chart, { drugId: 'gentamicin' }).map(item => [item.testId, item.value, item.level]), [['gentamicin', 1.4, true]]);
});

test('maintenance glucose in mL/kg/day sets the pump rate from the weight', () => {
  const glucose = draftPrescription({ drugId: 'glucose-10', route: 'IV', dose: '50 mL', frequency: 'Continuous', infusion: { mlPerKgDay: 60, additives: [] } }, baby);
  assert.deepEqual(glucose.infusion, { unit: 'mL/h', rate: 5.1, additives: [], mlPerKgDay: 60, weightKg: 2.05 });
  assert.equal(draftPrescription({ drugId: 'glucose-10', route: 'IV', dose: '50 mL', frequency: 'Continuous', infusion: { rate: 99, mlPerKgDay: 80 } }, baby).infusion.rate, 6.8, 'the mL/kg/day rate wins');
  assert.throws(() => draftPrescription({ drugId: 'glucose-10', route: 'IV', dose: '50 mL', frequency: 'Continuous', infusion: { mlPerKgDay: 300 } }, baby), /30 to 180 mL\/kg\/day/);
  refused({ drugId: 'glucose-10', route: 'IV', dose: '50 mL', frequency: 'Continuous', infusion: { mlPerKgDay: 60 } }, record({ weightKg: null }), 'weight');
  assert.throws(() => draftPrescription({ drugId: 'saline', route: 'IV', dose: '500 mL', frequency: 'Continuous', infusion: { mlPerKgDay: 60 } }, record()), /not prescribed in mL\/kg\/day/);
});

test('a newborn’s dosing weight is the latest weight in grams from the newborn record', () => {
  const newborn = { id: 'SPC-1', kind: 'newborn', author: 'Marko Ilves', birth: { birthTime: tallinnTimeToISO('2027-02-23T03:41'), weightG: 2050 }, entries: [] };
  const chart = { vitals: [], specialties: [newborn] };
  assert.equal(latestMeasuredWeight(chart, tallinnTimeToISO('2027-02-23T06:00')).values.weight, 2.05);
  const later = { ...newborn, entries: [{ time: tallinnTimeToISO('2027-02-25T08:00'), weightG: 1980 }, { time: tallinnTimeToISO('2027-02-24T08:00'), weightG: null }] };
  assert.equal(latestMeasuredWeight({ ...chart, specialties: [later] }, tallinnTimeToISO('2027-02-26T06:00')).values.weight, 1.98);
  assert.equal(latestMeasuredWeight({ ...chart, specialties: [later] }, tallinnTimeToISO('2027-02-24T06:00')).values.weight, 2.05, 'no future weights');
});

test('the obstetric and neonatal medicines can be ordered by their routes', () => {
  const mother = record({ sex: 'Female', age: 31, weightKg: 79 });
  const orders = [
    { drugId: 'magnesium-sulfate', route: 'IV', dose: '4 g', frequency: 'Once', infuseOverMinutes: 20 },
    { drugId: 'magnesium-sulfate', route: 'IV infusion', dose: '20 g in 500 mL', frequency: 'Continuous', infusion: { rate: 1, min: 1, max: 2, target: 'Seizure prophylaxis' } },
    { drugId: 'labetalol', route: 'IV', dose: '20 mg', frequency: 'Once', repeat: { count: 1, afterMinutes: 10, criterion: 'BP 160/110 or more' } },
    { drugId: 'nifedipine', route: 'Oral', dose: '20 mg', frequency: 'Every 12 hours' },
    { drugId: 'betamethasone', route: 'Intramuscular', dose: '12 mg', frequency: 'Once daily', doseCount: 2 },
    { drugId: 'oxytocin', route: 'IV', dose: '5 IU', frequency: 'Once' },
    { drugId: 'oxytocin', route: 'IV infusion', dose: '40 IU in 500 mL', frequency: 'Single administration', infusion: { rate: 125, additives: [] } },
    { drugId: 'carbetocin', route: 'IV', dose: '100 mcg', frequency: 'Once' },
    { drugId: 'tranexamic-acid', route: 'IV', dose: '1 g', frequency: 'Once' },
    { drugId: 'anti-d', route: 'Intramuscular', dose: '1500 IU', frequency: 'Once' },
    { drugId: 'enoxaparin', route: 'Subcutaneous', dose: '40 mg', frequency: 'Once daily' },
    { drugId: 'ferrous-sulfate', route: 'Oral', dose: '100 mg', frequency: 'Once daily' },
    { drugId: 'folic-acid', route: 'Oral', dose: '0.4 mg', frequency: 'Once daily' },
    { drugId: 'aspirin', route: 'Oral', dose: '150 mg', frequency: 'At night' },
  ];
  for (const input of orders) assert.equal(draftPrescription(input, mother).route, input.route, input.drugId);
  assert.equal(draftPrescription({ drugId: 'phytomenadione', route: 'Intramuscular', dose: '1 mg', frequency: 'Once' }, baby).dose, '1 mg');
  assert.match(translate('et', 'Choose a listed dose for Oxytocin Intramuscular.'), /^Vali loendist ravimi Oksütotsiin annus \(lihasesisene\)/);
  // Every formulary product route has register data (barcodes, ward stock).
  for (const drug of formulary) for (const product of drug.products) assert.ok(register[drug.id]?.gtin[product.route], `${drug.id} ${product.route}`);
});

const recordOf = (response, id = maya) => response.data.records.find(item => item.patient.id === id);

test('API: a doctor prescribes in mg/kg; the order stores the dose, mg/kg and weight; nurses and bad input are refused', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const order = { patientId: maya, encounterId: 'current', drugId: 'gentamicin', route: 'IV', dose: '', dosePerKg: 5, frequency: 'Every 36 hours', indication: 'Sepsis' };
    assert.equal((await doctor('/medications', 'POST', { ...order, dosePerKg: 'five' })).status, 400);
    let response = await doctor('/medications', 'POST', { ...order, dosePerKg: 50 });
    assert.deepEqual([response.status, response.data.code], [409, 'dose']);
    assert.equal((await nurse('/medications', 'POST', order)).status, 403);
    response = await doctor('/medications', 'POST', order);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const weight = recordOf(response).patient.weightKg, saved = recordOf(response).medications.find(item => item.drugId === 'gentamicin');
    assert.deepEqual([saved.dosePerKg, saved.dosingWeightKg, saved.dose, saved.times], [5, weight, `${Math.round(5 * weight * 10) / 10} mg`, null]);
  } finally { await app.close(); }
});

// SIM14 fix package F4: ordering problems found in the simulation.
test('a magnesium sulfate infusion may run at a fixed rate; a protocol infusion still needs its range', () => {
  const mother = record({ sex: 'Female', age: 31, weightKg: 79 });
  const fixed = draftPrescription({ drugId: 'magnesium-sulfate', route: 'IV infusion', dose: '20 g in 500 mL', frequency: 'Continuous', infusion: { rate: 1, min: 1, max: 1 } }, mother);
  assert.deepEqual([fixed.infusion.rate, fixed.infusion.min, fixed.infusion.max, fixed.infusion.target], [1, 1, 1, '']);
  assert.throws(() => draftPrescription({ drugId: 'magnesium-sulfate', route: 'IV infusion', dose: '20 g in 500 mL', frequency: 'Continuous', infusion: { rate: 1, min: 0.5, max: 2 } }, mother), /titration target/);
  assert.throws(() => draftPrescription({ drugId: 'insulin', route: 'IV', dose: '50 IU in 50 mL', frequency: 'Continuous', infusion: { rate: 2, min: 2, max: 2 } }, mother), /protocol/);
  assert.throws(() => draftPrescription({ drugId: 'magnesium-sulfate', route: 'IV infusion', dose: '20 g in 500 mL', frequency: 'Continuous', infusion: { rate: 1, min: 1.5, max: 1 } }, mother), /titration range/);
});

test('once daily may be timed from the first dose; labetalol IV starts as a single dose; newborn defaults are newborn doses', () => {
  const mother = record({ sex: 'Female', age: 31, weightKg: 79 });
  const day = addDays(tallinnDate(getDemoNow()), 1), startAt = tallinnTimeToISO(day + 'T11:40');
  const folic = draftPrescription({ drugId: 'folic-acid', route: 'Oral', dose: '0.4 mg', frequency: 'Once daily', timesFromStart: true, startAt }, mother);
  assert.deepEqual(folic.times, ['11:40']);
  assert.equal(plannedDoses({ id: 'RX-F', ...folic, start: startAt, status: 'Active' }, day, 1)[0].plannedAt, startAt, 'the first dose is on the start day');
  assert.throws(() => draftPrescription({ drugId: 'aspirin', route: 'Oral', dose: '150 mg', frequency: 'At night', timesFromStart: true }, mother), /every 2 to 24 hours/);
  const defaults = (id, route, chart) => { const drug = formulary.find(item => item.id === id); return prescriptionDefaults(drug, drug.products.find(item => item.route === route), chart); };
  assert.equal(defaults('labetalol', 'IV', mother).frequency, 'Once');
  assert.equal(defaults('phytomenadione', 'Intramuscular', baby).dose, '1 mg');
  assert.equal(defaults('phytomenadione', 'Intramuscular', record({ age: 0, weightKg: 1.2 })).dose, '0.5 mg');
  assert.equal(draftPrescription({ drugId: 'colecalciferol', route: 'Oral', dose: '400 IU', frequency: 'Once daily' }, baby).dose, '400 IU');
  // The neonatal hypoglycaemia protocol gives glucose 10 % 2 mL/kg, never the adult glucose 20 % bag.
  const protocol = nurseProtocols.find(item => item.id === 'hypoglycaemia');
  assert.deepEqual([protocol.infant.drugId, protocol.infant.mlPerKg], ['glucose-10', 2]);
  assert.equal(draftPrescription({ drugId: 'glucose-10', route: 'IV', dose: '4,1 mL', frequency: 'Once' }, baby).dose, '4.1 mL');
  assert.match(register['glucose-10'].instructions, /newborns 2 mL\/kg/);
});

test('milk feeds are ordered by volume, route and interval from the start; the volume is capped', () => {
  const day = addDays(tallinnDate(getDemoNow()), 1), startAt = tallinnTimeToISO(day + 'T07:30');
  const feed = draftPrescription({ drugId: 'breast-milk', route: 'Nasogastric', dose: '2 mL', frequency: 'Every 3 hours', timesFromStart: true, startAt }, baby);
  assert.deepEqual(feed.times, ['01:30', '04:30', '07:30', '10:30', '13:30', '16:30', '19:30', '22:30']);
  assert.equal(plannedDoses({ id: 'RX-M', ...feed, start: startAt, status: 'Active' }, day, 1).length, 6);
  assert.equal(draftPrescription({ drugId: 'infant-formula', route: 'Oral', dose: '7,5 mL', frequency: 'Every 2 hours' }, baby).dose, '7.5 mL');
  assert.throws(() => draftPrescription({ drugId: 'breast-milk', route: 'Nasogastric', dose: '300 mL', frequency: 'Every 3 hours' }, baby), /listed dose/);
  assert.equal(translate('et', 'Expressed breast milk'), 'Väljalüpstud rinnapiim');
  assert.equal(translate('et', 'Every 3 hours'), 'Iga 3 tunni järel');
});

test('phototherapy and 2-hourly temperature checks are planned nursing care; the pharmacist writes a medication review', () => {
  const problem = checkProblem({ diagnosisId: 'ND-JAUNDICE', interventions: [{ id: 'phototherapy-double', everyHours: 3 }, { id: 'temperature-check', everyHours: 2 }], outcomes: ['bilirubin-falling'], goal: 'Double lights until bilirubin is below the line' });
  const slots = interventionSlots({ ...problem, id: 'P1', status: 'Active', startedAt: tallinnTimeToISO('2027-02-24T08:00') }, [], tallinnTimeToISO('2027-02-24T08:00'), tallinnTimeToISO('2027-02-24T14:00'));
  assert.deepEqual([slots.filter(slot => slot.interventionId === 'temperature-check').length, slots.filter(slot => slot.interventionId === 'phototherapy-double').length], [3, 2]);
  assert.equal(translate('et', 'Neonatal jaundice needing phototherapy'), 'Vastsündinu kollasus, vajab fototeraapiat');
  assert.ok(authoredDocumentKinds('pharmacist').includes('medication-review'));
  assert.equal(defaultDocumentationType('pharmacist'), 'medication-review');
  assert.equal(translate('et', 'Medication review note'), 'Ravimiülevaatus');
});

test('the demo insurance stays valid on the SIM14 dates', () => {
  const coverage = prescriptionCoverage({ personalCode: base.patient.personalCode }, tallinnTimeToISO('2027-03-05T10:00'));
  assert.equal(coverage.status, 'Insured');
});

test('API: a doctor orders a breast-milk feed and the nurse records it; nurses cannot order it and oversized volumes are refused', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const order = { patientId: maya, encounterId: 'current', drugId: 'breast-milk', route: 'Nasogastric', dose: '20 mL', frequency: 'Every 3 hours', timesFromStart: true };
    assert.equal((await nurse('/medications', 'POST', order)).status, 403);
    assert.equal((await doctor('/medications', 'POST', { ...order, dose: '900 mL' })).status, 400);
    let response = await doctor('/medications', 'POST', order);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const saved = recordOf(response).medications.find(item => item.drugId === 'breast-milk');
    assert.equal(saved.times.length, 8);
    const [first] = plannedDoses(saved, saved.start.slice(0, 10), 2);
    response = await nurse('/doses', 'POST', { patientId: maya, medicationId: saved.id, doseId: first.id, action: 'given', time: first.plannedAt });
    assert.equal(response.status, 200, JSON.stringify(response.data));
  } finally { await app.close(); }
});
