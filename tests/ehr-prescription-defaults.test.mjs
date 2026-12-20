import test from 'node:test';
import assert from 'node:assert/strict';
import { demoNow, doseAllowed, draftPrescription, defaultDoseTimes, formulary, infusionFrequencies, plannedDoses, searchFormulary, tallinnTimeToISO } from '../ehr/model.js';
import { checkChartSettings, decisionSupport, enoxaparinPreset, firstDoseMovesTime, firstDoseNowByDefault, prescriptionDefaults, register, roundTimes } from '../ehr/medication-chart.js';

const record = {
  patient: { id: 'TEST', age: 48, weightKg: 72, allergies: [] },
  observations: [{ testId: 'egfr', time: demoNow, value: 80 }],
  medications: [],
};
function defaults(id, route, options) {
  const drug = formulary.find(item => item.id === id);
  return prescriptionDefaults(drug, drug.products.find(item => item.route === route), record, options);
}

test('typed mass doses accept compact units and decimal commas without bypassing limits', () => {
  const order = { drugId: 'ertapenem', route: 'IV', frequency: 'Every other day', ownSupply: true };
  for (const [dose, expected, dailyMg] of [['250mg', '250 mg', 250], [' 250   MG ', '250 mg', 250], ['0,5g', '500 mg', 500], ['0.5 G', '500 mg', 500], ['1000mg', '1 g', 1000]]) {
    const draft = draftPrescription({ ...order, dose }, record);
    assert.equal(draft.dose, expected);
    assert.equal(draft.dailyMg, dailyMg);
    assert.equal(draft.ownSupply, undefined);
  }
  for (const dose of ['250', '0g', '-1 mg', '2 50 mg', '0,5.1g', '1,001g', '1 g/h', '250 IU', '5 mg in 50 mL', ['1 g']]) {
    assert.throws(() => draftPrescription({ ...order, dose }, record), /listed dose/);
  }
  assert.throws(() => draftPrescription({ ...order, dose: '250mg', weekdays: [1, 3] }, record), /weekdays/);
  assert.equal(doseAllowed({ doses: ['0.25 mcg'] }, '0,25μg'), true);
});

test('alternate days stay anchored to the first administration across chart windows and clock changes', () => {
  const item = { id: 'alternate', frequency: 'Every other day', start: '2027-03-26T09:00:00Z' };
  const plan = plannedDoses(item, '2027-03-26', 6);
  assert.deepEqual(plan.map(dose => dose.plannedAt), ['2027-03-27T06:00:00.000Z', '2027-03-29T05:00:00.000Z', '2027-03-31T05:00:00.000Z']);
  assert.deepEqual(plannedDoses(item, '2027-03-28', 3), [plan[1]]);
  const early = { ...item, firstDoseNow: true, times: ['23:30'] };
  assert.deepEqual(plannedDoses(early, '2027-03-26', 5).map(dose => dose.date), ['2027-03-26', '2027-03-28', '2027-03-30']);
  const draft = draftPrescription({ ...item, drugId: 'ertapenem', route: 'IV', dose: '250mg', doseCount: 3 }, record);
  assert.equal(plannedDoses({ ...draft, start: demoNow, end: draft.endAt }, demoNow.slice(0, 10), 10).length, 3);
});

test('a different first dose applies once, with the same route, strength and daily checks', () => {
  const order = { drugId: 'co-amoxiclav', route: 'IV', frequency: 'Every 12 hours', dose: '600mg', firstDose: '1,2g', firstDoseNow: true };
  const draft = draftPrescription(order, record);
  assert.deepEqual([draft.firstDose, draft.dose, draft.dailyMg], ['1.2 g', '600 mg', 1800]);
  const rx = { ...draft, id: 'rx', start: demoNow };
  const doses = plannedDoses(rx, demoNow.slice(0, 10), 3);
  assert.equal(doses[0].prescribedDose, '1.2 g');
  assert.ok(doses.slice(1).every(dose => !dose.prescribedDose));
  assert.ok(plannedDoses(rx, doses.at(-1).date, 1).every(dose => !dose.prescribedDose));
  assert.throws(() => draftPrescription({ ...order, firstDose: '750mg' }, record), /first dose/);
  assert.throws(() => draftPrescription({ ...order, frequency: 'Once' }, record), /first dose/);
  assert.throws(() => draftPrescription({ ...order, nursingInstructions: 'a'.repeat(501) }, record), /nursing instructions/);
  assert.throws(() => draftPrescription({ drugId: 'paracetamol', route: 'Oral', frequency: 'Every 6 hours', dose: '500 mg', firstDose: '1 g' },
    { ...record, patient: { ...record.patient, weightKg: 41 } }), /limit/);
});

test('formulary defaults use a valid product, dose, schedule and route-specific times', () => {
  for (const drug of formulary) for (const product of drug.products) {
    const { route } = product, label = drug.id + ' ' + route;
    const values = prescriptionDefaults(drug, product, record);
    if (product.adultDose) assert.ok(product.doses.includes(product.adultDose), label);
    assert.ok(register[drug.id].gtin[route], label);
    assert.ok(doseAllowed(product, values.dose), label);
    assert.ok(product.frequencies.includes(values.frequency), label);
    assert.deepEqual(values.times, defaultDoseTimes(drug.id, route, values.frequency), label);
    if (!infusionFrequencies.includes(values.frequency) && !product.spo2Targets) {
      assert.doesNotThrow(() => draftPrescription({ drugId: drug.id, route, ...values }, record), label);
    }
  }
  for (const route of ['Oral', 'IV', 'Nasogastric']) assert.equal(defaults('paracetamol', route).frequency, 'Every 8 hours');
  assert.equal(defaults('metformin', 'Oral').frequency, 'Once daily');
  assert.equal(defaults('vancomycin', 'Oral').frequency, 'Every 6 hours');
  assert.equal(defaults('tacrolimus', 'Oral').frequency, 'Twice daily');
  assert.equal(defaults('alendronic-acid', 'Oral').frequency, 'Once weekly');
  assert.equal(defaults('insulin-aspart', 'Subcutaneous').frequency, 'With meals');
  assert.equal(defaults('warfarin', 'Oral', { direct: true }).dose, '');
});

test('enoxaparin presets separate prophylaxis from treatment and retain the demo weight bands', () => {
  assert.deepEqual(defaults('enoxaparin', 'Subcutaneous'), { dose: '40 mg', frequency: 'Once daily', times: ['21:00'] });
  assert.deepEqual(defaults('enoxaparin', 'Subcutaneous', { treatment: true }), { dose: '72 mg', frequency: 'Every 12 hours', times: ['08:00', '20:00'] });
  const atWeight = weightKg => ({ ...record, patient: { ...record.patient, weightKg } });
  assert.equal(enoxaparinPreset(atWeight(47)).dose, '20 mg');
  assert.equal(enoxaparinPreset(atWeight(105)).frequency, 'Every 12 hours');
  assert.equal(enoxaparinPreset(atWeight(66.5), true).dose, '66.5 mg');
  for (const patient of [atWeight(null), { ...record, patient: { ...record.patient, age: 14 } }, { ...record, observations: [] },
    { ...record, observations: [{ testId: 'egfr', time: demoNow, value: 26 }] },
    { ...record, observations: [{ testId: 'egfr', time: new Date(Date.parse(demoNow) - 73 * 3600000).toISOString(), value: 70 }] }]) {
    assert.equal(enoxaparinPreset(patient), null);
    assert.equal(enoxaparinPreset(patient, true), null);
    const drug = formulary.find(item => item.id === 'enoxaparin');
    assert.equal(prescriptionDefaults(drug, drug.products[0], patient).dose, '');
  }
});

test('naproxen is searchable, twice daily, and covered by the NSAID checks', () => {
  for (const query of ['naproxen', 'naprokseen', 'Nalgesin', 'M01AE02']) assert.equal(searchFormulary(query)[0].drug.id, 'naproxen');
  const order = { drugId: 'naproxen', route: 'Oral', ...defaults('naproxen', 'Oral') };
  assert.equal(order.frequency, 'Twice daily');
  assert.equal(draftPrescription(order, record).dailyMg, 1000);
  assert.throws(() => draftPrescription({ ...order, dose: '750 mg' }, record), /listed dose/);
  for (const drugId of ['ibuprofen', 'apixaban', 'enoxaparin', 'warfarin']) {
    const alerts = decisionSupport(order, { ...record, medications: [{ id: 'current', drugId, name: drugId, status: 'Active' }] });
    assert.ok(alerts.some(alert => alert.kind === 'interaction' && alert.severity === 'major'), drugId);
  }
  const renal = { ...record, observations: [{ testId: 'egfr', value: 20, time: demoNow }] };
  assert.ok(decisionSupport(order, renal).some(alert => alert.kind === 'renal'));
});

test('adult presets are route-specific and leave lower strengths available', () => {
  for (const [id, route, dose] of [
    ['ibuprofen', 'Oral', '400 mg'], ['naproxen', 'Oral', '500 mg'], ['paracetamol', 'Oral', '1 g'],
    ['paracetamol', 'Nasogastric', '1 g'], ['clindamycin', 'Oral', '300 mg'], ['clindamycin', 'IV', '600 mg'],
    ['furosemide', 'Oral', '40 mg'], ['furosemide', 'IV', '20 mg'], ['telmisartan', 'Oral', '40 mg'], ['ertapenem', 'IV', '1 g'],
  ]) {
    const drug = formulary.find(item => item.id === id), product = drug.products.find(item => item.route === route);
    assert.equal(defaults(id, route).dose, dose, id);
    assert.equal(defaults(id, route, { direct: true }).dose, dose, id);
    assert.ok(doseAllowed(product, product.doses[0]));
  }
  const oral = (id, patch) => {
    const drug = formulary.find(item => item.id === id);
    return prescriptionDefaults(drug, drug.products[0], { ...record, ...patch }).dose;
  };
  assert.equal(oral('paracetamol', { patient: { ...record.patient, weightKg: 47 } }), '500 mg');
  assert.equal(oral('paracetamol', { observations: [{ testId: 'alt', value: 185, time: demoNow }] }), '500 mg');
  assert.equal(oral('naproxen', { patient: { ...record.patient, age: 70 } }), '250 mg');
  assert.equal(oral('ibuprofen', { observations: [{ testId: 'egfr', value: 45, time: demoNow }] }), '200 mg');
  assert.equal(oral('ibuprofen', { observations: [{ testId: 'egfr', value: 25, time: demoNow }] }), '');
});

test('co-amoxiclav defaults and renal maintenance suggestions preserve the formulation', () => {
  const drugId = 'co-amoxiclav', drug = formulary.find(item => item.id === drugId);
  const chart = (value, time = demoNow) => ({ ...record, observations: [{ testId: 'egfr', time, value }] });
  const alert = (order, patient) => decisionSupport(order, patient).find(entry => entry.kind === 'renal');
  assert.equal(searchFormulary('amoxicillin/clavulanate')[0].drug.id, drugId);
  assert.equal(doseAllowed(drug.products[0], '625 mg'), true);
  assert.equal(doseAllowed(drug.products[1], '625 mg'), false);
  for (const [route, usual, interval, reduced] of [
    ['Oral', '875/125 mg', 'Every 12 hours', '500/125 mg'],
    ['IV', '1.2 g', 'Every 8 hours', '600 mg'],
  ]) {
    const order = { drugId, route, ...defaults(drugId, route) };
    assert.equal(order.dose, usual);
    assert.equal(order.frequency, interval);
    assert.equal(alert(order, chart(31)), undefined);
    for (const egfr of [9, 10, 25, 30]) {
      const { suggestion } = alert(order, chart(egfr));
      assert.deepEqual(suggestion, { dose: reduced, frequency: egfr < 10 ? 'Once daily' : 'Every 12 hours' });
      const draft = draftPrescription({ drugId, route, ...suggestion }, chart(egfr));
      assert.equal(draft.times.length, egfr < 10 ? 1 : 2);
      assert.equal(alert(draft, chart(egfr)).suggestion, undefined);
    }
    assert.equal(alert(order, { ...chart(20), specialties: [{ kind: 'dialysisPlan', status: 'Active' }] }).suggestion, undefined);
    assert.equal(alert(order, chart(20, new Date(Date.parse(demoNow) - 74 * 3600000).toISOString())).suggestion, undefined);
    assert.equal(alert({ ...order, frequency: 'Once' }, chart(20)), undefined);
  }
});

test('a new antibiotic defaults to its first dose now; later doses follow the department round times', () => {
  for (const id of ['ceftriaxone', 'gentamicin', 'oseltamivir']) assert.equal(firstDoseNowByDefault(id), true, id);
  for (const id of ['paracetamol', 'enoxaparin']) assert.equal(firstDoseNowByDefault(id), false, id);
  const config = { chart: { medicine: checkChartSettings({ view: 'list', order: 'atc', group: true, times: { 'Every 8 hours': ['23:00', '07:00', '15:00'], 'Once daily': ['09:00'] } }) } };
  const ward = name => ({ patient: { location: { ward: name } } }), rounds = roundTimes(config, ward('Ward 4B'));
  // Ceftriaxone started at 10:30 on a ward with a 09:00 round: the first dose now, the next at tomorrow's round.
  const times = defaultDoseTimes('ceftriaxone', 'IV', 'Once daily', rounds);
  assert.deepEqual(times, ['09:00']);
  assert.equal(firstDoseMovesTime(times, 'Once daily', rounds), false, 'the round time is kept');
  assert.equal(firstDoseMovesTime(['08:00'], 'Once daily', null), true, 'without round times the time moves to the start hour');
  const start = tallinnTimeToISO('2026-12-04T10:30');
  const ceftriaxone = { id: 'RX', ...draftPrescription({ drugId: 'ceftriaxone', route: 'IV', dose: '2 g', frequency: 'Once daily', times, firstDoseNow: true, indication: 'Pneumonia' }, record), start, status: 'Active' };
  assert.deepEqual(plannedDoses(ceftriaxone, '2026-12-04', 2).map(dose => dose.plannedAt), [start, tallinnTimeToISO('2026-12-05T09:00')]);
  assert.throws(() => draftPrescription({ drugId: 'ceftriaxone', route: 'IV', dose: '2 g', frequency: 'Once', firstDoseNow: true }, record), /regular scheduled/);
  assert.deepEqual(defaultDoseTimes('amoxicillin', 'Oral', 'Every 8 hours', rounds), ['07:00', '15:00', '23:00']);
  assert.deepEqual(defaultDoseTimes('paracetamol', 'Oral', 'Twice daily', rounds), ['08:00', '20:00'], 'other frequencies keep the hospital times');
  assert.deepEqual(defaultDoseTimes('enoxaparin', 'Subcutaneous', 'Once daily', rounds), ['21:00'], 'a medicine’s own time comes first');
  assert.equal(roundTimes(config, ward('Ward 3A')), null, 'another department keeps the hospital times');
  assert.throws(() => checkChartSettings({ view: 'list', order: 'atc', group: true, times: { 'Every 8 hours': ['06:00', '12:00', '22:00'] } }), /round time as HH:MM/, 'not 8 hours apart');
});
