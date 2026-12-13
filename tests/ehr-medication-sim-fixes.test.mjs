// Medication-management fixes from the hospital simulation (PRN caps, weekly dosing, missed doses, list-wide checks).
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoNow, draftPrescription, patientRecords, plannedDoses, updateDose, unrecordedDoses, prescribedDailyMg, tallinnDate, tallinnTimeToISO } from '../ehr/model.js';
import { effectiveStatus, currentAlerts, decisionSupport, groupScreenWarning, register } from '../ehr/medication-chart.js';

const base = patientRecords.find(record => record.patient.id === 'DEMO-2048');
const record = (patch = {}, medications = []) => ({ ...base, patient: { ...base.patient, allergies: [], allergyDetails: [], ...patch }, medications, doseRecords: [] });
const hours = h => new Date(Date.parse(demoNow) + h * 3600000).toISOString();

test('metoclopramide offers scheduled, interval and as-needed orders on both routes', () => {
  for (const route of ['Oral', 'IV']) {
    const order = { drugId: 'metoclopramide', route, dose: '10 mg' };
    for (const [frequency, times] of [['Three times daily', ['08:00', '14:00', '20:00']], ['Every 8 hours', ['06:00', '14:00', '22:00']]]) {
      const draft = draftPrescription({ ...order, frequency }, record());
      assert.deepEqual(draft.times, times);
      assert.equal(draft.dailyMg, 30);
      assert.equal(plannedDoses({ ...draft, id: 'rx', start: hours(-24) }, tallinnDate(demoNow), 1).length, 3);
      assert.throws(() => draftPrescription({ ...order, frequency }, record({ weightKg: 50 })), /above the 25 mg limit/);
    }
    assert.equal(draftPrescription({ ...order, frequency: 'Every 8 hours as needed' }, record()).times, null);
    const regular = { ...order, frequency: 'Three times daily' };
    assert.throws(() => draftPrescription({ ...regular, times: ['05:00', '13:00', '23:30'] }, record()), /6 hours apart/);
    const extra = { ...regular, firstDoseNow: true };
    assert.throws(() => draftPrescription({ ...extra, startAt: tallinnTimeToISO('2026-12-07T04:00') }, record()), /extra first dose/);
    assert.doesNotThrow(() => draftPrescription({ ...extra, startAt: tallinnTimeToISO('2026-12-07T08:00') }, record()));
  }
});

test('an as-needed order caps its doses in 24 hours and the daily amount follows the cap', () => {
  const draft = draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 4 hours as needed', maximumDoses: 3 }, record());
  assert.deepEqual([draft.maximumDoses, draft.dailyMg, draft.maximumDailyMg], [3, 3000, 3000], '1 g every 4 h is allowed once capped at 3 doses');
  assert.equal(prescribedDailyMg({ ...draft, dose: '500 mg' }), 1500, 'the shown daily amount follows a later dose');
  assert.throws(() => draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 4 hours as needed' }, record()), /allows up to 6 g/, 'uncapped it exceeds 4 g');
  assert.throws(() => draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours as needed', maximumDoses: 5 }, record()), /1 to 4 doses/);
  // IV morphine: a single dose that may be repeated once after 30 minutes.
  const morphine = { id: 'RX-M', ...draftPrescription({ drugId: 'morphine', route: 'IV', dose: '2.5 mg', frequency: 'Every 4 hours as needed', maximumDoses: 2, minimumIntervalHours: 0.5 }, record()), start: hours(-3), status: 'Active' };
  let chart = record({}, [morphine]);
  const give = time => updateDose(chart, { medicationId: 'RX-M', action: 'given', time });
  chart = { ...chart, doseRecords: [give(hours(-2))] };
  chart = { ...chart, doseRecords: [...chart.doseRecords, give(hours(-1.5))] };
  assert.throws(() => give(hours(-0.5)), /24 hours/, 'a third dose within 24 hours is refused');
});

test('a weekly medicine is given on its start weekday; a number of doses sets the end', () => {
  const start = tallinnTimeToISO('2026-12-07T07:00'); // a Monday
  const alendronate = { id: 'RX-A', ...draftPrescription({ drugId: 'alendronic-acid', route: 'Oral', dose: '70 mg', frequency: 'Once weekly' }, record()), start, status: 'Active' };
  assert.deepEqual(plannedDoses(alendronate, '2026-12-07', 14).map(dose => dose.date), ['2026-12-07', '2026-12-14']);
  assert.ok(register['alendronic-acid'] && register['potassium-chloride'], 'both have register entries');
  assert.equal(draftPrescription({ drugId: 'potassium-chloride', route: 'Oral', dose: '1 g', frequency: 'Twice daily' }, record()).dailyMg, 2000);
  const draft = draftPrescription({ drugId: 'cefazolin', route: 'IV', dose: '2 g', frequency: 'Every 8 hours', doseCount: 2 }, record());
  const course = { id: 'RX-C', ...draft, start: demoNow, end: draft.endAt, status: 'Active' };
  assert.equal(plannedDoses(course, tallinnDate(demoNow), 3).length, 2, 'two 8-hourly doses, then the course ends');
  assert.throws(() => draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours as needed', doseCount: 2 }, record()), /scheduled frequency/);
});

test('an intermittent IV dose may run over a set number of minutes', () => {
  assert.equal(draftPrescription({ drugId: 'magnesium-sulfate', route: 'IV', dose: '2 g', frequency: 'Once daily', infuseOverMinutes: 20 }, record()).infuseOverMinutes, 20);
  assert.throws(() => draftPrescription({ drugId: 'bisoprolol', route: 'Oral', dose: '5 mg', frequency: 'Once daily', infuseOverMinutes: 20 }, record()), /IV dose/);
});

test('a scheduled prescription is active once its start has passed', () => {
  assert.equal(effectiveStatus({ status: 'Scheduled', start: hours(-1) }), 'Active');
  assert.equal(effectiveStatus({ status: 'Scheduled', start: hours(1) }), 'Scheduled');
  assert.equal(effectiveStatus({ status: 'Scheduled', start: hours(-2), end: hours(-1) }), 'Completed');
});

test('the current list shows interactions, allergies and age advisories; the age advisory follows the cap', () => {
  const meds = [
    { id: 'A', drugId: 'apixaban', name: 'Apixaban', dose: '5 mg', route: 'Oral', frequency: 'Twice daily', status: 'Active', start: hours(-5) },
    { id: 'E', drugId: 'enoxaparin', name: 'Enoxaparin', dose: '40 mg', route: 'Subcutaneous', frequency: 'Once daily', status: 'Scheduled', start: hours(-5) },
    { id: 'I', drugId: 'ibuprofen', name: 'Ibuprofen', dose: '400 mg', route: 'Oral', frequency: 'Every 8 hours', status: 'Active', start: hours(-5), allergyOverride: { allergy: 'NSAID', reason: 'Tolerated before' } },
  ];
  const alerts = currentAlerts(record({ allergies: ['NSAID · rash'] }, meds));
  const kinds = id => alerts.find(item => item.medication.id === id)?.alerts.map(alert => alert.kind) || [];
  assert.ok(kinds('A').includes('interaction') && kinds('E').includes('interaction'));
  assert.ok(kinds('I').includes('allergy'));
  const old = record({ age: 80, weightKg: 62 });
  const paracetamol = input => decisionSupport(draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours as needed', ...input }, old), old).filter(alert => alert.kind === 'age');
  assert.equal(paracetamol({}).length, 1, '4 g a day at 80 gets an advisory');
  assert.equal(paracetamol({ maximumDoses: 3 }).length, 0);
});

test('blood orders warn without a group and screen; missed doses are counted', () => {
  assert.match(groupScreenWarning(record({ bloodType: 'Unknown' })), /unknown/);
  assert.match(groupScreenWarning(record()), /72 hours/);
  assert.equal(groupScreenWarning(record(), [{ patientId: 'DEMO-2048', status: 'Released', groupScreen: { bloodGroup: 'O+' }, releasedAt: hours(-2) }]), null);
  const bisoprolol = { id: 'RX-B', drugId: 'bisoprolol', name: 'Bisoprolol', dose: '5 mg', route: 'Oral', frequency: 'Once daily', times: ['08:00'], status: 'Active', start: hours(-30), authorId: 'demo-andres' };
  const missed = unrecordedDoses({ ...record({ location: { setting: 'Outpatient' } }, [bisoprolol]) });
  assert.equal(missed.length, 2, 'yesterday 08:00 and today 08:00');
});

test('a pharmacist sends a patient-level review to a doctor, who answers it', async () => {
  const app = await fixture();
  try {
    const pharmacist = await app.as('demo-apteek'), doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const body = { patientId: 'DEMO-2048', assignedTo: 'demo-andres', message: 'Paracetamol: cap at 3 g a day (age, weight).' };
    assert.equal((await nurse('/medication/reviews', 'POST', body)).status, 403);
    assert.equal((await pharmacist('/patients/DEMO-2048/access', 'POST', { reason: { kind: 'treatment' } })).status, 200);
    assert.equal((await pharmacist('/medication/reviews', 'POST', { ...body, assignedTo: 'demo-jaana' })).status, 400, 'the addressee is a prescriber');
    let response = await pharmacist('/medication/reviews', 'POST', body);
    assert.equal(response.status, 200);
    const review = response.data.records.find(item => item.patient.id === 'DEMO-2048').pharmacyInterventions.find(item => !item.medicationId);
    assert.equal(review.status, 'Pending');
    assert.ok(response.data.tasks.some(task => task.id === 'TASK-' + review.id && task.assignedTo === 'demo-andres'), 'it reaches the doctor as a task');
    response = await doctor(`/medication/interventions/${review.id}`, 'POST', { decision: 'Accepted', reason: 'Changed' });
    assert.equal(response.status, 200);
    assert.equal(response.data.records.find(item => item.patient.id === 'DEMO-2048').pharmacyInterventions.find(item => item.id === review.id).status, 'Accepted');
  } finally { await app.close(); }
});

// SIM12 fix A: formulary gaps, Estonian names, typed home medicines, and the kept-withheld home decision.
test('SIM12: new formulary medicines are found by Estonian names and checked for interactions as typed home medicines', async () => {
  const { searchFormulary, homeListReview } = await import('../ehr/model.js');
  const { formularyDrugNamed } = await import('../ehr/medication-chart.js');
  const { recordText } = await import('../ehr/i18n.js');
  const ids = query => searchFormulary(query, undefined, drug => [drug.name, recordText(drug.name, 'et')]).map(item => item.drug.id);
  for (const [query, id] of [['deksametasoon', 'dexamethasone'], ['glükoos 10', 'glucose-10'], ['ertapeneem', 'ertapenem'], ['sertraliin', 'sertraline'], ['korrektsiooniskaala', 'insulin-aspart'], ['loperamiid', 'loperamide']]) assert.ok(ids(query).includes(id), query);
  for (const id of ['glucose-10', 'ertapenem', 'sertraline', 'gliclazide', 'levothyroxine', 'tiotropium', 'salbutamol', 'loperamide', 'filgrastim']) assert.ok(register[id], `${id} has a register entry`);
  assert.equal(formularyDrugNamed('Pantoprasool 40 mg')?.id, 'pantoprazole');
  assert.equal(formularyDrugNamed('Mirtazapine'), null);
  // A sertraline entered as "Other medicine" still interacts with apixaban.
  const chart = { ...record(), homeMedications: [{ id: 'H1', drugId: null, name: 'Sertraliin', dose: '50 mg', route: 'Oral', frequency: 'Once daily', status: 'Taking', nonFormulary: true }] };
  const draft = draftPrescription({ drugId: 'apixaban', route: 'Oral', dose: '5 mg', frequency: 'Twice daily' }, chart);
  assert.ok(decisionSupport(draft, chart).some(alert => alert.kind === 'interaction' && /SSRI/.test(alert.params.detail)));
  // Ertapenem 1 g at eGFR under 30 is reduced to 500 mg; a penicillin anaphylaxis flags the carbapenem cross-allergy.
  const renal = { ...record({ allergies: ['Penicillin · anaphylaxis'] }), observations: [{ testId: 'egfr', value: 25, time: demoNow }] };
  const alerts = decisionSupport(draftPrescription({ drugId: 'ertapenem', route: 'IV', dose: '1 g', frequency: 'Once daily' }, renal), renal);
  assert.ok(alerts.some(alert => alert.kind === 'renal' && alert.suggestion?.dose === '500 mg') && alerts.some(alert => alert.kind === 'cross-allergy'));
  // A hold kept on admission is decided for the stay but stays a withheld row for the discharge.
  const stay = { id: 'S1', type: 'Inpatient', status: 'Active', start: hours(-48) };
  const held = { ...record(), encounters: [stay], homeMedications: [{ id: 'H2', drugId: 'apixaban', name: 'Apixaban', dose: '5 mg', route: 'Oral', frequency: 'Twice daily', status: 'Taking', hold: { reason: 'GI bleed', at: hours(-40), keptAt: hours(-30) } }] };
  assert.deepEqual(homeListReview(held, stay).map(row => [row.kind, Boolean(row.kept)]), [['withheld', true]]);
  assert.equal(recordText('Penicillin · Anaphylaxis (Severe)', 'et'), 'Penitsilliin · Anafülaksia (raske)');
});

// SIM12 fix G: doses given before admission, home courses on set days, infusion checks and the nurse hypoglycaemia protocol.
test('SIM12 fix G: a dose given before admission counts, home course days, infusion checks and the protocol template', async () => {
  const { homeDetails, updateInfusion, infusionState, doseSchedule } = await import('../ehr/model.js');
  const { nurseProtocols, verbalModes } = await import('../ehr/medication-chart.js');
  const paracetamol = { id: 'RX-P', ...draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours as needed' }, record()), start: hours(-1), status: 'Active' };
  let chart = record({}, [paracetamol]);
  assert.throws(() => updateDose(chart, { medicationId: 'RX-P', action: 'given', time: hours(-3), elsewhere: ' ' }), /where the dose was given/);
  assert.throws(() => updateDose(chart, { medicationId: 'RX-P', action: 'given', time: hours(-50), elsewhere: 'Ambulance' }), /48 hours/);
  const prior = updateDose(chart, { medicationId: 'RX-P', action: 'given', time: hours(-3), elsewhere: 'Ambulance' });
  assert.equal(prior.elsewhere, 'Ambulance');
  chart = { ...chart, doseRecords: [prior] };
  assert.throws(() => updateDose(chart, { medicationId: 'RX-P', action: 'given', time: hours(0) }), /at least 6 hours apart/, 'the as-needed interval counts the earlier dose');
  assert.throws(() => updateDose(chart, { medicationId: 'RX-P', doseId: prior.id, action: 'planned' }), /reason/);
  assert.equal(updateDose(chart, { medicationId: 'RX-P', doseId: prior.id, action: 'planned', reason: 'Wrong patient' }), null);
  // A regular dose given elsewhere an hour before a planned time covers that planned dose.
  const cefazolin = { id: 'RX-C', ...draftPrescription({ drugId: 'cefazolin', route: 'IV', dose: '2 g', frequency: 'Every 8 hours' }, record()), start: hours(-20), status: 'Active' };
  const outpatient = record({ location: { setting: 'Outpatient' } }, [cefazolin]);
  const slot = plannedDoses(cefazolin, tallinnDate(hours(-20)), 2).find(dose => Date.parse(dose.plannedAt) > Date.parse(hours(-15)) && Date.parse(dose.plannedAt) < Date.parse(demoNow));
  const before = updateDose(outpatient, { medicationId: 'RX-C', action: 'given', time: new Date(Date.parse(slot.plannedAt) - 3600000).toISOString(), elsewhere: 'Kärdla Hospital' });
  const covered = doseSchedule({ ...outpatient, doseRecords: [before] }, slot.date, 1)[0].doses.find(dose => dose.id === slot.id);
  assert.equal(covered.status, 'Given');
  assert.equal(covered.record.elsewhere, 'Kärdla Hospital');
  // Days 1–3 after chemotherapy: a first and a last day.
  const [first, last] = [tallinnDate(hours(24)), tallinnDate(hours(72))];
  assert.deepEqual(homeDetails({ from: first, until: last }), { from: first, until: last });
  assert.throws(() => homeDetails({ from: last, until: first }), /first day/);
  // An hourly check of a running infusion keeps its rate.
  const fluid = { id: 'RX-F', ...draftPrescription({ drugId: 'saline', route: 'IV', dose: '1,000 mL', frequency: 'Continuous', infusion: { rate: 80, additives: [] } }, record()), start: hours(-3), status: 'Active' };
  const pump = { ...record({}, [fluid]), infusionEvents: [] };
  assert.throws(() => updateInfusion(pump, { medicationId: 'RX-F', action: 'checked', time: hours(-1) }), /not running/);
  const started = { id: 'I1', ...updateInfusion(pump, { medicationId: 'RX-F', action: 'started', time: hours(-2) }) };
  const checked = { id: 'I2', ...updateInfusion({ ...pump, infusionEvents: [started] }, { medicationId: 'RX-F', action: 'checked', time: hours(-1) }) };
  assert.equal(checked.rate, null);
  assert.equal(infusionState({ ...pump, infusionEvents: [started, checked] }, fluid).rate, 80);
  // The hypoglycaemia protocol is a valid order with its repeat rule.
  const [hypo] = nurseProtocols;
  assert.deepEqual(draftPrescription({ drugId: hypo.drugId, route: hypo.route, dose: hypo.dose, frequency: hypo.frequency, repeat: hypo.repeat }, record(), { verbal: true }).repeat, hypo.repeat);
  assert.ok(verbalModes.includes('Protocol order'));
});

test('SIM12 fix G (API): a protocol order, a dose given before admission and infusion check tasks', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), maya = 'DEMO-2048';
    const mine = response => response.data.records.find(item => item.patient.id === maya);
    const hypo = { patientId: maya, drugId: 'glucose-20', route: 'IV', dose: '100 mL', frequency: 'Once', repeat: { count: 2, afterMinutes: 15, criterion: 'Capillary glucose still below 4 mmol/L' }, indication: 'Hypoglycaemia protocol', orderedById: 'demo-andres', mode: 'Protocol order' };
    let response = await nurse('/medications/verbal', 'POST', hypo);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const glucose = mine(response).medications.at(-1);
    assert.deepEqual([glucose.verbalOrder.mode, glucose.verbalOrder.countersignedAt, glucose.author], ['Protocol order', null, 'Andres Mägi']);
    // A dose given by the ambulance: no wristband or stock, and the as-needed check counts it.
    response = await doctor('/medications', 'POST', { patientId: maya, drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours as needed' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const paracetamol = mine(response).medications.at(-1);
    response = await nurse('/doses', 'POST', { patientId: maya, medicationId: paracetamol.id, action: 'given', time: hours(-0.5), elsewhere: 'Ambulance' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const prior = mine(response).doseRecords.find(dose => dose.medicationId === paracetamol.id);
    assert.equal(prior.elsewhere, 'Ambulance');
    assert.ok(!response.data.tasks.some(task => task.id === 'TASK-EFFECT-' + prior.id), 'no effect evaluation for a dose given elsewhere');
    assert.equal((await nurse('/doses', 'POST', { patientId: maya, medicationId: paracetamol.id, action: 'given', time: hours(0) })).status, 400);
    // A continuous fluid: each entry asks for the next hourly check and closes the previous one.
    response = await doctor('/medications', 'POST', { patientId: maya, drugId: 'saline', route: 'IV', dose: '1,000 mL', frequency: 'Continuous', infusion: { rate: 80, additives: [] } });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const fluid = mine(response).medications.at(-1);
    response = await nurse('/infusions', 'POST', { patientId: maya, medicationId: fluid.id, action: 'started', time: fluid.start });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const start = mine(response).infusionEvents.at(-1);
    assert.equal(response.data.tasks.find(task => task.id === 'TASK-INFUSION-CHECK-' + start.id)?.status, 'open');
    response = await nurse('/infusions', 'POST', { patientId: maya, medicationId: fluid.id, action: 'checked', time: fluid.start });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const check = mine(response).infusionEvents.at(-1);
    assert.equal(response.data.tasks.find(task => task.id === 'TASK-INFUSION-CHECK-' + start.id)?.status, 'done');
    assert.equal(response.data.tasks.find(task => task.id === 'TASK-INFUSION-CHECK-' + check.id)?.status, 'open');
  } finally { await app.close(); }
});
