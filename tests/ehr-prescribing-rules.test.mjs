// Prescribing rules: dose limits, weight-based doses, schedules, titration rules and decision support.
import { fixture } from './ehr-fixture.mjs';
import { medicationFrequency } from '../ehr/medication-frequency.js';
import { medicationRows, medicationTable } from '../ehr/discharge.js';
import { fhirMedicationBundle, pharmacyMessage } from '../ehr/medication-chart.js';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { correctionDose, correctionDoseText, demoNow, draftPrescription, formulary, latestMeasuredWeight, patientRecords, plannedDoses, prescribedDailyMg, tallinnDate, tallinnTimeToISO, updateDose } from '../ehr/model.js';
import { currentAlerts, decisionSupport, nurseProtocols, prescriptionDefaults, requiresWarningOverride } from '../ehr/medication-chart.js';

const maya = 'DEMO-2048';
const base = patientRecords.find(record => record.patient.id === maya);
const record = (patch = {}, medications = [], more = {}) => ({ ...base, patient: { ...base.patient, allergies: [], allergyDetails: [], ...patch }, medications, doseRecords: [], homeMedications: [], infusionEvents: [], ...more });
const baby = record({ age: 0, weightKg: 2.05, location: { setting: 'Inpatient' } }, [], { vitals: [], specialties: [] });
const hours = h => new Date(Date.parse(demoNow) + h * 3600000).toISOString();
const at = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();
const refused = (input, chart, code) => assert.throws(() => draftPrescription(input, chart), error => error.code === code, JSON.stringify(input));
const context = { config: { formulary: {}, chart: {} } };

test('an as-needed interval sets the dose cap, and one-off IV doses and diluents are structured', () => {
  const iv = { drugId: 'diazepam', route: 'IV', dose: '10 mg', frequency: 'Every 4 hours as needed' };
  const hourly = draftPrescription({ ...iv, minimumIntervalHours: 1, maximumDailyMg: 120 }, record());
  assert.deepEqual([hourly.maximumDailyMg, hourly.dailyMg], [120, 120], 'twelve 10 mg doses fit an hourly interval and the 120 mg limit');
  assert.equal(draftPrescription({ ...iv, minimumIntervalHours: 1, maximumDoses: 12 }, record()).maximumDoses, 12);
  assert.throws(() => draftPrescription({ ...iv, minimumIntervalHours: 4, maximumDoses: 7 }, record()), /maximum of 1 to 6 doses/);
  assert.match(medicationFrequency(hourly, 'et'), /^Vajadusel, annuste vahe vähemalt 1 h/);
  // A single IV dose beside an oral course is a one-time order.
  const course = { id: 'RX-ORAL', ...draftPrescription({ drugId: 'diazepam', route: 'Oral', dose: '10 mg', frequency: 'Every 6 hours' }, record()), status: 'Active', start: hours(-8) };
  assert.equal(draftPrescription({ ...iv, frequency: 'Once' }, record({}, [course])).frequency, 'Once');
  assert.throws(() => draftPrescription({ ...iv, minimumIntervalHours: 1 }, record({}, [course])), /choose the frequency “Once”/);
  // An Estonian thousands space groups digits.
  assert.equal(draftPrescription({ drugId: 'acetylcysteine', route: 'IV', dose: '12 400 mg', frequency: 'Once' }, record({ weightKg: 62 })).dose, '12400 mg');
  const bag = { drugId: 'thiamine', route: 'IV', dose: '500 mg', frequency: 'Three times daily', infuseOverMinutes: 30 };
  assert.deepEqual(['diluent', 'diluentMl'].map(key => draftPrescription({ ...bag, diluent: 'Sodium chloride 0.9%', diluentMl: 100 }, record())[key]), ['Sodium chloride 0.9%', 100]);
  for (const patch of [{ diluent: 'Water' , diluentMl: 100 }, { diluent: 'Glucose 5%' }, { diluent: 'Glucose 5%', diluentMl: 100, infuseOverMinutes: undefined }]) {
    assert.throws(() => draftPrescription({ ...bag, ...patch }, record()), /Choose a diluent/, JSON.stringify(patch));
  }
});

test('dose limits: weight caps, as-needed caps, loading doses and listed doses', () => {
  const metoclopramide = { drugId: 'metoclopramide', route: 'IV', dose: '10 mg', frequency: 'Three times daily' };
  assert.equal(draftPrescription(metoclopramide, record()).dailyMg, 30);
  assert.throws(() => draftPrescription(metoclopramide, record({ weightKg: 50 })), /above the 25 mg limit/);
  // An as-needed order above the daily limit is allowed only with a cap on doses in 24 hours.
  const capped = draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 4 hours as needed', maximumDoses: 3 }, record());
  assert.deepEqual([capped.maximumDoses, capped.dailyMg, capped.maximumDailyMg], [3, 3000, 3000]);
  assert.equal(prescribedDailyMg({ ...capped, dose: '500 mg' }), 1500);
  assert.throws(() => draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 4 hours as needed' }, record()), /allows up to 6 g/);
  assert.throws(() => draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours as needed', maximumDoses: 5 }, record()), /1 to 4 doses/);
  const morphine = { id: 'RX-M', ...draftPrescription({ drugId: 'morphine', route: 'IV', dose: '2.5 mg', frequency: 'Every 4 hours as needed', maximumDoses: 2, minimumIntervalHours: 0.5 }, record()), start: hours(-3), status: 'Active' };
  let chart = record({}, [morphine]);
  const give = time => updateDose(chart, { medicationId: 'RX-M', action: 'given', time });
  chart = { ...chart, doseRecords: [give(hours(-2))] };
  chart = { ...chart, doseRecords: [...chart.doseRecords, give(hours(-1.5))] };
  assert.throws(() => give(hours(-0.5)), /24 hours/, 'a third dose within 24 hours is refused');
  // A loading dose fits the daily limit on day one; the same amount as a regular dose does not.
  const load = { id: 'RX-T1', ...draftPrescription({ drugId: 'ticagrelor', route: 'Oral', dose: '180 mg', frequency: 'Once' }, record()), start: hours(0), status: 'Active' };
  const maintenance = draftPrescription({ drugId: 'ticagrelor', route: 'Oral', dose: '90 mg', frequency: 'Twice daily' }, record({}, [load]));
  assert.equal(decisionSupport(maintenance, record({}, [load]), context).filter(alert => alert.severity === 'major').length, 0);
  assert.equal(draftPrescription({ drugId: 'ticagrelor', route: 'Oral', dose: '90 mg', frequency: 'Twice daily', firstDose: '180 mg' }, record()).dailyMg, 270);
  assert.throws(() => draftPrescription({ drugId: 'ticagrelor', route: 'Oral', dose: '180 mg', frequency: 'Twice daily' }, record()), /270 mg limit/);
  assert.throws(() => draftPrescription({ drugId: 'oxygen', route: 'Nasal cannula', dose: '10 L/min', frequency: 'Continuously', spo2Target: '94–98%' }, record()), /listed dose/);
  assert.throws(() => draftPrescription({ drugId: 'breast-milk', route: 'Nasogastric', dose: '300 mL', frequency: 'Every 3 hours' }, baby), /listed dose/);
});

test('poisoning and withdrawal: acetylcysteine bags by capped weight, single bags side by side and as-needed diazepam limits', () => {
  const bag = (dosePerKg, over, chart) => draftPrescription({ drugId: 'acetylcysteine', route: 'IV', dose: '', dosePerKg, frequency: 'Once', infuseOverMinutes: over }, chart);
  const grete = record({ weightKg: 62 });
  assert.deepEqual([bag(100, 120, grete).dose, bag(200, 600, grete).dose], ['6.2 g', '12.4 g']);
  const heavy = bag(200, 600, record({ weightKg: 140 }));
  assert.deepEqual([heavy.dose, heavy.dosingWeightKg], ['22 g', 110], 'the dosing weight is capped at 110 kg');
  refused({ drugId: 'acetylcysteine', route: 'IV', dosePerKg: 300, frequency: 'Once' }, grete, 'dose');
  // Five bags and a saline bag with potassium are all current at once.
  const current = [100, 200, 200, 200, 200].map((dosePerKg, index) => ({ id: 'NAC-' + index, ...bag(dosePerKg, 600, grete), status: 'Active' }));
  const saline = { drugId: 'saline', route: 'IV', dose: '1,000 mL', frequency: 'Single administration', infusion: { rate: 125, additives: [{ id: 'kcl', amount: '20 mL' }] } };
  const first = { id: 'NaCl-1', ...draftPrescription(saline, grete), status: 'Active' };
  assert.doesNotThrow(() => draftPrescription(saline, record({ weightKg: 62 }, [...current, first])));
  assert.doesNotThrow(() => bag(200, 600, record({ weightKg: 62 }, current)));
  // Diazepam as needed: a 1-hour interval with a 60 mg cap; a cap above the medicine's 120 mg limit is refused.
  const prn = { drugId: 'diazepam', route: 'Oral', dose: '10 mg', frequency: 'Every 4 hours as needed', minimumIntervalHours: 1, maximumDailyMg: 60 };
  const diazepam = { id: 'RX-D', ...draftPrescription(prn, grete), start: hours(-8), status: 'Active' };
  assert.deepEqual([diazepam.minimumIntervalHours, diazepam.maximumDailyMg], [1, 60]);
  assert.throws(() => draftPrescription({ ...prn, maximumDailyMg: 140 }, grete), /daily maximum/);
  assert.throws(() => draftPrescription({ ...prn, minimumIntervalHours: 0.25 }, grete), /0.5 to 24 hours/);
  let chart = record({ weightKg: 62 }, [diazepam]);
  for (const time of [-7, -6, -5, -4, -3, -2]) chart = { ...chart, doseRecords: [...chart.doseRecords, updateDose(chart, { medicationId: 'RX-D', action: 'given', time: hours(time) })] };
  assert.throws(() => updateDose(chart, { medicationId: 'RX-D', action: 'given', time: hours(-1) }), /24 hours/, 'a seventh 10 mg dose exceeds 60 mg');
  assert.throws(() => updateDose(record({ weightKg: 62 }, [diazepam], { doseRecords: [updateDose(record({ weightKg: 62 }, [diazepam]), { medicationId: 'RX-D', action: 'given', time: hours(-2) })] }), { medicationId: 'RX-D', action: 'given', time: hours(-1.5) }), /interval|hours/, 'the 1-hour interval is kept');
  // A detox course with a symptom-triggered line: the as-needed order beside the regular one needs its own 24-hour maximum.
  const course = { id: 'RX-C', ...draftPrescription({ drugId: 'diazepam', route: 'Oral', dose: '20 mg', frequency: 'Every 6 hours' }, grete), status: 'Active' };
  assert.equal(draftPrescription({ ...prn, maximumDailyMg: 40 }, record({ weightKg: 62 }, [course])).maximumDailyMg, 40);
  const { maximumDailyMg, ...uncapped } = prn;
  assert.throws(() => draftPrescription(uncapped, record({ weightKg: 62 }, [course])), /already prescribed/, 'an as-needed line without its own maximum is a duplicate');
  assert.throws(() => draftPrescription({ drugId: 'diazepam', route: 'Oral', dose: '10 mg', frequency: 'Every 6 hours' }, record({ weightKg: 62 }, [diazepam])), /already prescribed/, 'a regular course beside an as-needed line is a duplicate');
});

test('PRN interval and both limits stay consistent when changing an order, handing over and exporting', () => {
  const input = { drugId: 'diazepam', route: 'Oral', dose: '10 mg', frequency: 'Every 4 hours as needed', minimumIntervalHours: 1, maximumDailyMg: 40, maximumDoses: 6 };
  const prn = { id: 'PRN', ...draftPrescription(input, record()), status: 'Active', start: hours(-8) };
  assert.equal(prn.maximumDailyMg, 40, 'a count limit cannot silently increase the amount');
  const chart = record({}, [prn], { encounters: [{ id: 'V' }] });
  for (const patch of [{ minimumIntervalHours: 0.5 }, { maximumDailyMg: 30 }]) {
    const next = draftPrescription({ ...input, ...patch }, chart, { replacing: prn });
    assert.equal(next[Object.keys(patch)[0]], Object.values(patch)[0]);
  }
  assert.throws(() => draftPrescription(input, chart, { replacing: prn }), /at least one detail/);
  const label = medicationFrequency(prn, 'en');
  assert.match(label, /at least 1 h apart.*40 mg.*6 doses/);
  assert.match(medicationFrequency({ ...prn, minimumIntervalHours: 0.5 }, 'et'), /vähemalt 0,5 h.*40 mg.*6 annust/);
  assert.match(medicationFrequency({ frequency: input.frequency }, 'en'), /at least 4 h apart/);
  assert.ok(pharmacyMessage('Ordered', prn, demoNow).text.includes(label));
  assert.ok(fhirMedicationBundle(chart).entry[0].resource.dosageInstruction[0].text.includes(label));
  const table = medicationTable(medicationRows(chart, 'V', 'interim'));
  assert.match(table, /1 h.*40 mg/);
  assert.doesNotMatch(table, /Every 4 hours|iga 4 tunni/);
  const routine = { drugId: input.drugId, route: 'Oral', dose: '20 mg', frequency: 'Every 6 hours' };
  const regular = { id: 'REG', ...draftPrescription(routine, record()), status: 'Active', start: hours(-8) };
  const both = record({}, [prn, regular]);
  assert.equal(draftPrescription({ ...routine, dose: '10 mg' }, both, { replacing: regular }).dose, '10 mg');
  assert.throws(() => draftPrescription({ ...routine, dose: '10 mg' }, both), /already prescribed/);
  assert.throws(() => draftPrescription({ ...routine, dose: '10 mg' }, both, { replacing: prn }), /already prescribed/);
});

test('newborn doses follow the dosing weight: mg/kg, mL/kg/day, weights in grams and newborn defaults', () => {
  const ampicillin = draftPrescription({ drugId: 'ampicillin', route: 'IV', dose: '', dosePerKg: 50, frequency: 'Every 12 hours' }, baby);
  assert.deepEqual([ampicillin.dose, ampicillin.dosePerKg, ampicillin.dosingWeightKg, ampicillin.dailyMg], ['102.5 mg', 50, 2.05, 205]);
  refused({ drugId: 'ampicillin', route: 'IV', dosePerKg: 50, frequency: 'Every 12 hours' }, record({ weightKg: null }, [], { vitals: [], specialties: [] }), 'weight');
  refused({ drugId: 'ampicillin', route: 'IV', dosePerKg: 150, frequency: 'Every 12 hours' }, baby, 'dose');
  refused({ drugId: 'ampicillin', route: 'IV', dose: '1 g', frequency: 'Every 12 hours' }, baby, 'dose');
  assert.throws(() => draftPrescription({ drugId: 'ampicillin', route: 'IV', dosePerKg: '50', frequency: 'Every 12 hours' }, baby), /mg\/kg/);
  // Extended-interval gentamicin repeats from the first dose.
  const gentamicin = draftPrescription({ drugId: 'gentamicin', route: 'IV', dosePerKg: 5, frequency: 'Every 36 hours' }, baby);
  assert.deepEqual([gentamicin.dose, gentamicin.times], ['10.3 mg', null]);
  const start = tallinnTimeToISO('2027-02-23T05:00');
  assert.deepEqual(plannedDoses({ id: 'RX-G', ...gentamicin, start, status: 'Active' }, '2027-02-23', 4).map(dose => dose.plannedAt), [start, tallinnTimeToISO('2027-02-24T17:00'), tallinnTimeToISO('2027-02-26T05:00')]);
  refused({ drugId: 'gentamicin', route: 'IV', dosePerKg: 10, frequency: 'Every 36 hours' }, baby, 'dose');
  // Maintenance glucose in mL/kg/day sets the pump rate.
  const glucose = draftPrescription({ drugId: 'glucose-10', route: 'IV', dose: '50 mL', frequency: 'Continuous', infusion: { mlPerKgDay: 60, additives: [] } }, baby);
  assert.deepEqual(glucose.infusion, { unit: 'mL/h', rate: 5.1, additives: [], mlPerKgDay: 60, weightKg: 2.05 });
  assert.throws(() => draftPrescription({ drugId: 'glucose-10', route: 'IV', dose: '50 mL', frequency: 'Continuous', infusion: { mlPerKgDay: 300 } }, baby), /30 to 180 mL\/kg\/day/);
  assert.throws(() => draftPrescription({ drugId: 'saline', route: 'IV', dose: '500 mL', frequency: 'Continuous', infusion: { mlPerKgDay: 60 } }, record()), /not prescribed in mL\/kg\/day/);
  // The dosing weight is the latest past weight in grams from the newborn record.
  const newborn = { id: 'SPC-1', kind: 'newborn', author: 'Marko Ilves', birth: { birthTime: tallinnTimeToISO('2027-02-23T03:41'), weightG: 2050 }, entries: [{ time: tallinnTimeToISO('2027-02-25T08:00'), weightG: 1980 }] };
  assert.equal(latestMeasuredWeight({ vitals: [], specialties: [newborn] }, tallinnTimeToISO('2027-02-26T06:00')).values.weight, 1.98);
  assert.equal(latestMeasuredWeight({ vitals: [], specialties: [newborn] }, tallinnTimeToISO('2027-02-24T06:00')).values.weight, 2.05, 'no future weights');
  const defaults = (id, route, chart) => { const drug = formulary.find(item => item.id === id); return prescriptionDefaults(drug, drug.products.find(item => item.route === route), chart); };
  assert.equal(defaults('phytomenadione', 'Intramuscular', baby).dose, '1 mg');
  assert.equal(defaults('phytomenadione', 'Intramuscular', record({ age: 0, weightKg: 1.2 }, [], { vitals: [], specialties: [] })).dose, '0.5 mg');
  const protocol = nurseProtocols.find(item => item.id === 'hypoglycaemia');
  assert.deepEqual([protocol.infant.drugId, protocol.infant.mlPerKg], ['glucose-10', 2], 'never the adult glucose 20 % bag');
});

test('schedules: weekdays, dose counts and intervals from the first or last dose', () => {
  const monday = tallinnTimeToISO('2026-12-07T00:00');
  const vancomycin = { id: 'RX-V', ...draftPrescription({ drugId: 'vancomycin', route: 'IV', dose: '1 g', frequency: 'Once daily', times: ['12:00'], weekdays: [5, 1, 3] }, record()), start: monday, status: 'Active' };
  assert.deepEqual(plannedDoses(vancomycin, '2026-12-07', 7).map(dose => dose.date), ['2026-12-07', '2026-12-09', '2026-12-11']);
  assert.throws(() => draftPrescription({ drugId: 'vancomycin', route: 'IV', dose: '1 g', frequency: 'Once', weekdays: [1] }, record()), /weekdays/);
  const weekdays = { id: 'RX-W1', ...draftPrescription({ drugId: 'warfarin', route: 'Oral', dose: '3 mg', frequency: 'Once daily', weekdays: [1, 2, 3, 4, 5] }, record()), status: 'Active' };
  assert.equal(draftPrescription({ drugId: 'warfarin', route: 'Oral', dose: '1.5 mg', frequency: 'Once daily', weekdays: [6, 0] }, record({}, [weekdays])).dose, '1.5 mg', 'other weekdays are not a duplicate');
  assert.throws(() => draftPrescription({ drugId: 'warfarin', route: 'Oral', dose: '1.5 mg', frequency: 'Once daily', weekdays: [5, 6] }, record({}, [weekdays])), /already prescribed/);
  const counted = draftPrescription({ drugId: 'cefazolin', route: 'IV', dose: '2 g', frequency: 'Every 8 hours', doseCount: 2 }, record());
  assert.equal(plannedDoses({ id: 'RX-C', ...counted, start: demoNow, end: counted.endAt, status: 'Active' }, tallinnDate(demoNow), 3).length, 2);
  assert.throws(() => draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours as needed', doseCount: 2 }, record()), /scheduled frequency/);
  // Interval doses may follow the first dose instead of the standard times; clock-time frequencies may not.
  assert.deepEqual(draftPrescription({ drugId: 'cefazolin', route: 'IV', dose: '2 g', frequency: 'Every 8 hours', startAt: at('14:22') }, record()).times, ['06:00', '14:00', '22:00']);
  const fromStart = draftPrescription({ drugId: 'cefazolin', route: 'IV', dose: '2 g', frequency: 'Every 8 hours', startAt: at('14:22'), timesFromStart: true, times: ['06:00', '14:00', '22:00'] }, record());
  assert.deepEqual(fromStart.times, ['06:22', '14:22', '22:22']);
  const course = { id: 'RX-C', ...fromStart, start: new Date(Date.parse(at('14:22')) + 35000).toISOString(), status: 'Active' };
  assert.deepEqual(plannedDoses(course, '2026-12-04', 2).slice(0, 3).map(dose => dose.id.slice(5)), ['2026-12-04T14:22', '2026-12-04T22:22', '2026-12-05T06:22']);
  assert.deepEqual(draftPrescription({ drugId: 'bisoprolol', route: 'Oral', dose: '5 mg', frequency: 'Once daily', startAt: at('14:22'), timesFromStart: true }, record()).times, ['14:22']);
  assert.throws(() => draftPrescription({ drugId: 'atorvastatin', route: 'Oral', dose: '20 mg', frequency: 'At night', timesFromStart: true }, record()), /every 2 to 24 hours/);
  // A changed 48-hour interval counts from the last dose given, not from now.
  const old = { id: 'RX-OLD', ...draftPrescription({ drugId: 'gentamicin', route: 'IV', dose: '10 mg', frequency: 'Every 36 hours' }, record()), start: hours(-40), status: 'Active' };
  const given = { id: 'RX-OLD@given', medicationId: 'RX-OLD', action: 'given', time: hours(-40) };
  assert.equal(draftPrescription({ drugId: 'gentamicin', route: 'IV', dose: '10 mg', frequency: 'Every 48 hours' }, { ...record({}, [old]), doseRecords: [given] }, { replacing: old }).startAt, hours(8));
});

test('insulin correction scales, hold parameters, oxygen targets and infusion titration rules', () => {
  const scale = [{ from: 8, units: 2 }, { from: 12, units: 4 }, { from: 16, units: 6 }];
  const aspart = draftPrescription({ drugId: 'insulin-aspart', route: 'Subcutaneous', dose: correctionDoseText, frequency: 'With meals', correctionScale: scale }, record());
  assert.deepEqual([correctionDose(aspart, 7.9), correctionDose(aspart, 12), correctionDose(aspart, 25)], [0, 4, 6]);
  assert.throws(() => correctionDose(aspart, undefined), /capillary glucose/);
  assert.throws(() => draftPrescription({ drugId: 'insulin-aspart', route: 'Subcutaneous', dose: correctionDoseText, frequency: 'With meals' }, record()), /correction scale/);
  assert.throws(() => draftPrescription({ drugId: 'insulin-aspart', route: 'Subcutaneous', dose: correctionDoseText, frequency: 'With meals', correctionScale: [{ from: 12, units: 4 }, { from: 8, units: 2 }] }, record()), /rising/);
  // A hold parameter needs a plausible threshold.
  assert.deepEqual(draftPrescription({ drugId: 'bisoprolol', route: 'Oral', dose: '5 mg', frequency: 'Once daily', holdParameter: { measure: 'heartRate', below: 50 } }, record()).holdParameter, { measure: 'heartRate', below: 50 });
  assert.throws(() => draftPrescription({ drugId: 'bisoprolol', route: 'Oral', dose: '5 mg', frequency: 'Once daily', holdParameter: { measure: 'heartRate', below: 5 } }, record()), /hold measure/);
  assert.throws(() => draftPrescription({ drugId: 'oxygen', route: 'Nasal cannula', dose: '1–4 L/min', frequency: 'Continuously' }, record()), /saturation target/);
  assert.equal(draftPrescription({ drugId: 'oxygen', route: 'Nasal cannula', dose: '1–4 L/min', frequency: 'Continuously', spo2Target: '88–92%' }, record()).times, null);
  // An infusion started only when needed says when; a titrated infusion needs a target; a protocol infusion needs a range.
  const gtn = { drugId: 'nitroglycerin', route: 'IV infusion', dose: '50 mg in 50 mL', frequency: 'Continuous', infusion: { rate: 0.6, min: 0.6, max: 6, target: 'Chest pain relief', whenNeeded: true } };
  assert.throws(() => draftPrescription(gtn, record()), /instructions for the nurse/);
  assert.equal(draftPrescription({ ...gtn, nursingInstructions: 'Start if chest pain recurs' }, record()).infusion.whenNeeded, true);
  const mother = record({ sex: 'Female', age: 31, weightKg: 79 });
  const magnesium = { drugId: 'magnesium-sulfate', route: 'IV infusion', dose: '20 g in 500 mL', frequency: 'Continuous' };
  assert.equal(draftPrescription({ ...magnesium, infusion: { rate: 1, min: 1, max: 1 } }, mother).infusion.target, '', 'a fixed rate needs no target');
  assert.throws(() => draftPrescription({ ...magnesium, infusion: { rate: 1, min: 0.5, max: 2 } }, mother), /titration target/);
  assert.throws(() => draftPrescription({ ...magnesium, infusion: { rate: 1, min: 1.5, max: 1 } }, mother), /titration range/);
  assert.throws(() => draftPrescription({ drugId: 'insulin', route: 'IV', dose: '50 IU in 50 mL', frequency: 'Continuous', infusion: { rate: 2, min: 2, max: 2 } }, mother), /protocol/);
});

test('decision support checks current, home and typed home medicines, allergies, renal function and breastfeeding', () => {
  const meds = [
    { id: 'A', drugId: 'apixaban', name: 'Apixaban', dose: '5 mg', route: 'Oral', frequency: 'Twice daily', status: 'Active', start: hours(-5) },
    { id: 'E', drugId: 'enoxaparin', name: 'Enoxaparin', dose: '40 mg', route: 'Subcutaneous', frequency: 'Once daily', status: 'Scheduled', start: hours(-5) },
    { id: 'I', drugId: 'ibuprofen', name: 'Ibuprofen', dose: '400 mg', route: 'Oral', frequency: 'Every 8 hours', status: 'Active', start: hours(-5), allergyOverride: { allergy: 'NSAID', reason: 'Tolerated before' } },
  ];
  const alerts = currentAlerts(record({ allergies: ['NSAID · rash'] }, meds));
  const kinds = id => alerts.find(item => item.medication.id === id)?.alerts.map(alert => alert.kind) || [];
  assert.ok(kinds('A').includes('interaction') && kinds('E').includes('interaction') && kinds('I').includes('allergy'));
  // Home medicines take part, including typed ones outside the formulary; a withheld one does not.
  const warfarin = { id: 'H1', status: 'Taking', drugId: 'warfarin', name: 'Warfarin', dose: '2 mg', route: 'Oral', frequency: 'Once daily' };
  const clarithromycin = { drugId: 'clarithromycin', dose: '500 mg', route: 'Oral', frequency: 'Every 12 hours' };
  assert.ok(decisionSupport(clarithromycin, record({}, [], { homeMedications: [warfarin] })).some(alert => alert.kind === 'interaction' && alert.home && alert.params.medicine === 'Warfarin'));
  assert.ok(!decisionSupport(clarithromycin, record({}, [], { homeMedications: [{ ...warfarin, hold: { reason: 'INR high' } }] })).some(alert => alert.kind === 'interaction'));
  const typed = record({}, [], { homeMedications: [{ id: 'H2', drugId: null, name: 'Sertraliin', dose: '50 mg', route: 'Oral', frequency: 'Once daily', status: 'Taking', nonFormulary: true }] });
  assert.ok(decisionSupport(draftPrescription({ drugId: 'apixaban', route: 'Oral', dose: '5 mg', frequency: 'Twice daily' }, typed), typed).some(alert => alert.kind === 'interaction' && /SSRI/.test(alert.params.detail)));
  // Renal dose reduction, carbapenem cross-allergy, home dose differences and route-specific duplicates.
  const renal = record({ allergies: ['Penicillin · anaphylaxis'] }, [], { observations: [{ testId: 'egfr', value: 25, time: demoNow }] });
  const ertapenem = decisionSupport(draftPrescription({ drugId: 'ertapenem', route: 'IV', dose: '1 g', frequency: 'Once daily' }, renal), renal);
  assert.ok(ertapenem.some(alert => alert.kind === 'renal' && alert.suggestion?.dose === '500 mg') && ertapenem.some(alert => alert.kind === 'cross-allergy'));
  const failing = record({}, [], { observations: [{ id: 'O1', testId: 'egfr', value: 7, time: hours(-2) }], homeMedications: [{ id: 'H1', drugId: 'insulin-glargine', name: 'Insulin glargine', dose: '18 IU', route: 'Subcutaneous', frequency: 'Once daily', status: 'Taking' }] });
  const kindsFor = input => decisionSupport(draftPrescription(input, failing), failing).map(alert => alert.kind);
  assert.ok(kindsFor({ drugId: 'pantoprazole', route: 'Oral', dose: '40 mg', frequency: 'Once daily' }).includes('renal-check'), 'no renal rule is not reassurance');
  assert.ok(kindsFor({ drugId: 'insulin-glargine', route: 'Subcutaneous', dose: '10 IU', frequency: 'Once daily' }).includes('home-dose'));
  const iv = { id: 'RX-VIV', drugId: 'vancomycin', name: 'Vancomycin', route: 'IV', dose: '1 g', frequency: 'Once daily', status: 'Active' };
  assert.throws(() => draftPrescription({ drugId: 'vancomycin', route: 'IV', dose: '1 g', frequency: 'Once daily' }, record({}, [iv])), /by the IV route\. Choose another route/);
  // Antithrombotic interactions are major.
  const apixaban = { id: 'RX-X', ...draftPrescription({ drugId: 'apixaban', route: 'Oral', dose: '5 mg', frequency: 'Twice daily' }, record()), start: hours(-1), status: 'Active' };
  const ticagrelor = draftPrescription({ drugId: 'ticagrelor', route: 'Oral', dose: '90 mg', frequency: 'Twice daily' }, record({}, [apixaban]));
  assert.ok(decisionSupport(ticagrelor, record({}, [apixaban]), context).some(alert => alert.kind === 'interaction' && alert.severity === 'major'));
  // A sedative with an active opioid is an informational interaction that needs no override.
  const fentanyl = { id: 'RX-9', drugId: 'fentanyl', name: 'Fentanyl', dose: '1000 mcg in 100 mL', route: 'IV infusion', frequency: 'Continuous', start: hours(-2), status: 'Active' };
  for (const drugId of ['ketamine', 'propofol']) {
    const [alert, ...rest] = decisionSupport({ drugId, route: drugId === 'ketamine' ? 'IV' : 'IV infusion', dose: '100 mg', frequency: 'Once' }, record({ weightKg: 80 }, [fentanyl])).filter(item => item.kind === 'interaction');
    assert.deepEqual([alert.severity, rest.length, requiresWarningOverride(alert)], ['info', 0, false], drugId);
  }
  // Breastfeeding advice follows the feeding plan.
  const feeding = (drugId, plan = 'Breastfeeding') => decisionSupport({ drugId }, record({}, [], { specialties: [{ kind: 'birth', status: 'Signed', values: { feedingPlan: plan } }] })).find(item => item.kind === 'breastfeeding');
  assert.equal(feeding('codeine').severity, 'major');
  assert.equal(feeding('ibuprofen').params.level, 'Compatible');
  assert.equal(feeding('codeine', 'Formula'), undefined);
});

let app;
before(async () => { app = await fixture(); });
after(async () => { await app?.close(); });
const recordOf = (response, id = maya) => response.data.records.find(item => item.patient.id === id);

test('API: mg/kg orders, restricted medicines, anticoagulant switches and corrected stop reasons', async () => {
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
  // A restricted medicine needs an indication and a planned duration.
  const meropenem = { patientId: maya, drugId: 'meropenem', dose: '1 g', route: 'IV', frequency: 'Every 8 hours', approvalReason: 'Resistant organism', supportOverride: 'Reviewed' };
  assert.match((await doctor('/medications', 'POST', meropenem)).data.error, /indication/);
  assert.match((await doctor('/medications', 'POST', { ...meropenem, indication: 'Cholangitis' })).data.error, /planned duration/);
  // An anticoagulant switch starts at the next dose of the current one and ends it then.
  const apixaban = { patientId: maya, encounterId: 'current', drugId: 'apixaban', route: 'Oral', dose: '5 mg', frequency: 'Twice daily' };
  assert.equal((await doctor('/medications', 'POST', { ...apixaban, startAt: at('20:00'), switchFrom: 'med-enoxaparin' })).status, 409);
  response = await doctor('/medications', 'POST', { ...apixaban, startAt: at('21:00'), switchFrom: 'med-enoxaparin' });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  const started = recordOf(response).medications.find(item => item.drugId === 'apixaban'), ended = recordOf(response).medications.find(item => item.id === 'med-enoxaparin');
  assert.deepEqual([started.status, started.start, started.switchedFrom, started.supportOverride], ['Scheduled', at('21:00'), 'med-enoxaparin', undefined]);
  assert.deepEqual([ended.end, ended.stopReason, plannedDoses(ended, '2026-12-04', 1).length], [at('21:00'), 'Switched to Apixaban', 0]);
  // A prescriber corrects a stop reason afterwards; the earlier reason is kept and the correction audited.
  const url = '/medications/med-omeprazole/stop-reason';
  assert.equal((await doctor(url, 'POST', { reason: 'Typo corrected' })).status, 409, 'nothing to correct on an active order');
  response = await doctor('/medications/med-omeprazole/stop', 'POST', { reason: 'No longer neded' });
  assert.equal(response.status, 200, response.data.error);
  const stopped = recordOf(response).medications.find(item => item.id === 'med-omeprazole');
  assert.equal((await nurse(url, 'POST', { reason: 'No longer needed' })).status, 403);
  assert.equal((await doctor(url, 'POST', { reason: ' ' })).status, 400);
  assert.equal((await doctor(url, 'POST', { reason: 'No longer needed', end: '2026-12-01T08:00:00Z' })).status, 400, 'only the reason is corrected');
  response = await doctor(url, 'POST', { reason: 'No longer needed' });
  assert.equal(response.status, 200, response.data.error);
  const corrected = recordOf(response).medications.find(item => item.id === 'med-omeprazole');
  assert.deepEqual([corrected.stopReason, corrected.status, corrected.end, corrected.stoppedBy], ['No longer needed', stopped.status, stopped.end, stopped.stoppedBy]);
  assert.deepEqual(corrected.stopReasonHistory.map(({ reason, by }) => [reason, by]), [['No longer neded', 'Andres Mägi']]);
  assert.equal((await doctor('/patients/DEMO-2048/history')).data.history.filter(item => item.action === 'medication.stopReasonCorrected').length, 1);
});

test('API: the department head or an administrator sets round times; partial saves keep the other settings', async () => {
  const admin = await app.as('demo-andres'), head = await app.as('demo-siim'), surgeon = await app.as('demo-mart'), nurse = await app.as('demo-jaana');
  const config = async () => (await admin('/workspace')).data.medication.config;
  const save = async (user, settings, departmentId = 'medicine') => user('/medication/config/chart', 'POST', { departmentId, settings, expectedVersion: (await config()).versions.chart });
  const rounds = { 'Once daily': ['09:00'], 'Every 6 hours': ['06:00', '12:00', '18:00', '00:00'] };
  const full = { view: 'list', order: 'atc', group: true, times: rounds };
  assert.equal((await save(nurse, full)).status, 403);
  assert.equal((await save(surgeon, full)).status, 403, 'another department’s head');
  for (const settings of [{ ...full, times: { 'Twice daily': ['08:00'] } }, { ...full, times: { 'Every 12 hours': ['08:00', '19:00'] } }, 'list', { colour: 'red' }]) {
    assert.equal((await save(admin, settings)).status, 400, JSON.stringify(settings));
  }
  assert.equal((await save(admin, { times: rounds }, 'surgery')).status, 400, 'a department without saved settings needs every field');
  let response = await save(head, full);
  assert.equal(response.status, 200, response.data.error);
  const sorted = { 'Once daily': ['09:00'], 'Every 6 hours': ['00:00', '06:00', '12:00', '18:00'] };
  assert.deepEqual((await config()).chart.medicine, { ...full, times: sorted });
  assert.ok((await admin('/admin/audit')).data.entries.find(entry => entry.after?.items?.medicine?.times), 'the change is audited');
  response = await save(head, { view: 'day', order: 'start', group: false });
  assert.equal(response.status, 200, response.data.error);
  assert.deepEqual((await config()).chart.medicine, { view: 'day', order: 'start', group: false, times: sorted }, 'omitted times are kept');
  assert.equal((await save(admin, { times: {} })).status, 200);
  assert.deepEqual((await config()).chart.medicine, { view: 'day', order: 'start', group: false }, 'an explicit empty clears');
});
