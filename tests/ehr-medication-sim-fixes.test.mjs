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

test('SIM13 4F7: a pharmacist recommendation is marked read once, when the doctor opens it', async () => {
  const app = await fixture();
  try {
    const pharmacist = await app.as('demo-apteek'), doctor = await app.as('demo-andres'), stranger = await app.as('demo-mari');
    let response = await pharmacist('/medication/reviews', 'POST', { patientId: 'DEMO-2048', assignedTo: 'demo-andres', message: 'Paracetamol: cap at 3 g a day.' });
    assert.equal(response.status, 200, response.data.error);
    const review = response.data.records.find(item => item.patient.id === 'DEMO-2048').pharmacyInterventions.find(item => !item.medicationId);
    const url = `/medication/interventions/${review.id}/read`, body = { patientId: 'DEMO-2048' };
    const current = async () => (await doctor('/workspace')).data.records.find(item => item.patient.id === 'DEMO-2048').pharmacyInterventions.find(item => item.id === review.id);
    assert.equal((await pharmacist(url, 'POST', body)).status, 403, 'the sender opening it does not mark it read');
    assert.equal((await stranger('/workspace')).data.records.find(item => item.patient.id === 'DEMO-2048').restricted, true);
    assert.equal((await stranger(url, 'POST', body)).status, 403, 'no chart access');
    assert.equal((await current()).readAt, undefined);
    assert.equal((await doctor(url, 'POST', { patientId: 'DEMO-2051' })).status, 409, 'the recommendation belongs to the named patient');
    assert.equal((await doctor(url, 'POST', body)).status, 200);
    const first = await current();
    assert.equal(first.readBy, 'Andres Mägi');
    assert.ok(first.readAt);
    assert.equal(first.status, 'Pending', 'reading is not answering');
    assert.equal((await doctor(url, 'POST', body)).status, 200);
    assert.deepEqual(await current(), first, 'a second opening keeps the first');
    const history = (await doctor('/patients/DEMO-2048/history')).data.history.filter(item => item.action === 'medication.interventionRead');
    assert.equal(history.length, 1, 'the first opening is audited once');
  } finally { await app.close(); }
});

test('SIM13 4D5: a doctor corrects a stop reason afterwards and the earlier reason is kept', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const url = '/medications/med-omeprazole/stop-reason';
    assert.equal((await doctor(url, 'POST', { reason: 'Typo fixed' })).status, 409, 'an active prescription has no stop reason to correct');
    let response = await doctor('/medications/med-omeprazole/stop', 'POST', { reason: 'No longer neded' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal((await nurse(url, 'POST', { reason: 'No longer needed' })).status, 403);
    assert.equal((await doctor(url, 'POST', { reason: ' ' })).status, 400);
    assert.equal((await doctor(url, 'POST', { reason: 'x'.repeat(201) })).status, 400);
    assert.equal((await doctor(url, 'POST', { reason: 'No longer needed', end: '2026-12-01T08:00:00Z' })).status, 400, 'only the reason is corrected');
    const before = response.data.records.find(item => item.patient.id === 'DEMO-2048').medications.find(item => item.id === 'med-omeprazole');
    response = await doctor(url, 'POST', { reason: 'No longer needed' });
    assert.equal(response.status, 200, response.data.error);
    const after = response.data.records.find(item => item.patient.id === 'DEMO-2048').medications.find(item => item.id === 'med-omeprazole');
    assert.equal(after.stopReason, 'No longer needed');
    assert.deepEqual([after.status, after.end, after.stoppedBy], [before.status, before.end, before.stoppedBy]);
    assert.deepEqual(after.stopReasonHistory.map(({ reason, by }) => [reason, by]), [['No longer neded', 'Andres Mägi']]);
    assert.ok(after.stopReasonHistory[0].at);
    const history = (await doctor('/patients/DEMO-2048/history')).data.history.filter(item => item.action === 'medication.stopReasonCorrected');
    assert.equal(history.length, 1, 'the correction is audited');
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

test('SIM13 B: first dose today, conditional infusion, bedtime correction, diabetes group and the EHR time on a future dose', async () => {
  const { groupOf } = await import('../ehr/medication-chart.js');
  const { recordText } = await import('../ehr/i18n.js');
  // A once-daily 08:00 order started in the evening has no dose today unless the first dose is given at the start (the form warns).
  const evening = tallinnTimeToISO(tallinnDate(demoNow) + 'T19:00');
  const order = { id: 'RX-F', ...draftPrescription({ drugId: 'fondaparinux', route: 'Subcutaneous', dose: '2.5 mg', frequency: 'Once daily' }, record()), start: evening, status: 'Active' };
  assert.notEqual(plannedDoses(order, tallinnDate(evening), 2)[0].date, tallinnDate(evening));
  const now = plannedDoses({ ...order, firstDoseNow: true }, tallinnDate(evening), 2);
  assert.equal(now[0].plannedAt, new Date(evening).toISOString());
  // 0D10b: the form moves a single daily time to the start hour, so the next dose follows about 24 hours later, not 33.
  const late = tallinnTimeToISO(tallinnDate(demoNow) + 'T22:55');
  const moved = plannedDoses({ ...order, start: late, times: ['23:00'], firstDoseNow: true }, tallinnDate(late), 3);
  assert.equal((Date.parse(moved[1].plannedAt) - Date.parse(moved[0].plannedAt)) / 3600000, 24 + 5 / 60);
  assert.ok((Date.parse(plannedDoses({ ...order, start: late, firstDoseNow: true }, tallinnDate(late), 3)[1].plannedAt) - Date.parse(late)) / 3600000 > 30, 'kept at 08:00 a day is skipped');
  // 0D1b: day-one loading doses fit the antiplatelet daily limits.
  const load = { id: 'RX-T1', ...draftPrescription({ drugId: 'ticagrelor', route: 'Oral', dose: '180 mg', frequency: 'Once' }, record()), start: hours(0), status: 'Active' };
  const maintenance = draftPrescription({ drugId: 'ticagrelor', route: 'Oral', dose: '90 mg', frequency: 'Twice daily' }, record({}, [load]));
  assert.equal(maintenance.dailyMg, 180);
  assert.equal(decisionSupport(maintenance, record({}, [load]), { config: { formulary: {}, chart: {} } }).filter(alert => alert.severity === 'major').length, 0);
  assert.equal(draftPrescription({ drugId: 'ticagrelor', route: 'Oral', dose: '90 mg', frequency: 'Twice daily', firstDose: '180 mg' }, record()).dailyMg, 270);
  assert.equal(draftPrescription({ drugId: 'clopidogrel', route: 'Oral', dose: '75 mg', frequency: 'Once daily', firstDose: '600 mg' }, record()).firstDose, '600 mg');
  assert.equal(draftPrescription({ drugId: 'aspirin', route: 'Oral', dose: '100 mg', frequency: 'Once daily', firstDose: '300 mg' }, record()).firstDose, '300 mg');
  assert.throws(() => draftPrescription({ drugId: 'ticagrelor', route: 'Oral', dose: '180 mg', frequency: 'Twice daily' }, record()), /270 mg limit/);
  // IV nitroglycerin started only if chest pain recurs: the condition is written for the nurse.
  const gtn = { drugId: 'nitroglycerin', route: 'IV infusion', dose: '50 mg in 50 mL', frequency: 'Continuous', infusion: { rate: 0.6, min: 0.6, max: 6, target: 'Chest pain relief, systolic above 100 mmHg', whenNeeded: true } };
  assert.throws(() => draftPrescription(gtn, record()), /instructions for the nurse/);
  assert.equal(draftPrescription({ ...gtn, nursingInstructions: 'Start if chest pain recurs' }, record()).infusion.whenNeeded, true);
  assert.throws(() => draftPrescription({ ...gtn, infusion: { ...gtn.infusion, whenNeeded: 'yes' }, nursingInstructions: 'Start if chest pain recurs' }, record()), /when needed/);
  // Correction insulin before meals and at bedtime; insulin sits in its own chart group.
  const scale = [{ from: 8, units: 2 }, { from: 12, units: 4 }];
  assert.deepEqual(draftPrescription({ drugId: 'insulin-aspart', route: 'Subcutaneous', dose: 'By correction scale', frequency: 'With meals and at night', correctionScale: scale }, record()).times, ['08:00', '13:00', '18:00', '22:00']);
  assert.equal(groupOf('insulin-aspart'), 'diabetes');
  assert.equal(groupOf('omeprazole'), 'gastro');
  assert.equal(recordText('4 IU', 'et'), '4 RÜ');
  // Atorvastatin may also be given once daily in the evening.
  assert.deepEqual(draftPrescription({ drugId: 'atorvastatin', route: 'Oral', dose: '40 mg', frequency: 'Once daily', times: ['20:00'] }, record()).times, ['20:00']);
  const once = { id: 'RX-O', ...draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Once' }, record()), start: hours(-1), status: 'Active' };
  const slot = plannedDoses(once, tallinnDate(hours(-1)), 1)[0];
  assert.throws(() => updateDose(record({}, [once]), { medicationId: 'RX-O', doseId: slot.id, action: 'given', time: hours(1) }), /The EHR time is \d{2}:\d{2}\./);
});

test('SIM13 B (API): an injection site is recorded with a subcutaneous dose and validated', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), maya = 'DEMO-2048';
    const mine = response => response.data.records.find(item => item.patient.id === maya);
    let response = await doctor('/medications', 'POST', { patientId: maya, drugId: 'enoxaparin', route: 'Subcutaneous', dose: '40 mg', frequency: 'Once', dosingIntent: 'prophylaxis' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const enoxaparin = mine(response).medications.at(-1), doseId = plannedDoses(enoxaparin, tallinnDate(enoxaparin.start), 1)[0].id;
    const dose = site => nurse('/doses', 'POST', { patientId: maya, medicationId: enoxaparin.id, doseId, action: 'given', time: enoxaparin.start, site });
    assert.equal((await dose('Left ear')).status, 400);
    response = await dose('Left abdomen');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(mine(response).doseRecords.find(item => item.id === doseId).site, 'Left abdomen');
    response = await doctor('/medications', 'POST', { patientId: maya, drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Once' });
    const oral = mine(response).medications.at(-1);
    assert.equal((await nurse('/doses', 'POST', { patientId: maya, medicationId: oral.id, doseId: plannedDoses(oral, tallinnDate(oral.start), 1)[0].id, action: 'given', time: oral.start, site: 'Left abdomen' })).status, 400, 'no injection site for an oral dose');
  } finally { await app.close(); }
});

test('SIM13 E: missed dose on a route change, Estonian spellings, oxygen devices and antithrombotic checks', async () => {
  const { missedDose, searchFormulary } = await import('../ehr/model.js');
  const { groupOf } = await import('../ehr/medication-chart.js');
  const { recordText } = await import('../ehr/i18n.js');
  // 4W13: atorvastatin 08:00 not given at 10:30; the change to the tube route may give it now, keeping 08:00.
  const statin = { id: 'RX-A', ...draftPrescription({ drugId: 'atorvastatin', route: 'Oral', dose: '80 mg', frequency: 'Once daily', times: ['08:00'] }, record()), start: hours(-30), status: 'Active', authorId: 'demo-andres' };
  const change = { drugId: 'atorvastatin', route: 'Nasogastric', dose: '80 mg', frequency: 'Once daily', times: ['08:00'], firstDoseNow: true };
  assert.ok(missedDose(record({}, [statin]), statin));
  const changed = draftPrescription(change, record({}, [statin]), { replacing: statin });
  assert.deepEqual([changed.firstDoseNow, changed.times], [true, ['08:00']]);
  const given = { ...record({}, [statin]), doseRecords: [{ id: `RX-A@${tallinnDate(demoNow)}T08:00`, medicationId: 'RX-A', action: 'given', time: hours(-2.5) }] };
  assert.equal(missedDose(given, statin), null);
  assert.throws(() => draftPrescription(change, given, { replacing: statin }), /last dose of the current prescription was not given/);
  // 2W6/5W5: doubled letters and z/s spellings still find the medicine.
  for (const [query, id] of [['apiksaban', 'apixaban'], ['metüülprednisolon', 'methylprednisolone'], ['tsetiriz', 'cetirizine'], ['tikagreloor', 'ticagrelor']]) assert.equal(searchFormulary(query)[0]?.drug.id, id, query);
  // 4R3/4N20: oxygen names its device and may have a fixed flow; oxygen and feeds head the chart.
  assert.equal(draftPrescription({ drugId: 'oxygen', route: 'Nasal cannula', dose: '2 L/min', frequency: 'Continuously', spo2Target: '94–98%' }, record()).dose, '2 L/min');
  assert.throws(() => draftPrescription({ drugId: 'oxygen', route: 'Nasal cannula', dose: '10 L/min', frequency: 'Continuously', spo2Target: '94–98%' }, record()), /listed dose/);
  assert.deepEqual([groupOf('oxygen'), groupOf('enteral-feed')], ['support', 'support']);
  // 4F5/2C10: ticagrelor with apixaban is a major interaction; a loading dose asks for the maintenance dose.
  const context = { config: { formulary: {}, chart: {} } };
  const apixaban = { id: 'RX-X', ...draftPrescription({ drugId: 'apixaban', route: 'Oral', dose: '5 mg', frequency: 'Twice daily' }, record()), start: hours(-1), status: 'Active' };
  const ticagrelor = draftPrescription({ drugId: 'ticagrelor', route: 'Oral', dose: '90 mg', frequency: 'Twice daily' }, record({}, [apixaban]));
  assert.ok(decisionSupport(ticagrelor, record({}, [apixaban]), context).some(alert => alert.kind === 'interaction' && alert.severity === 'major'));
  const load = draftPrescription({ drugId: 'ticagrelor', route: 'Oral', dose: '180 mg', frequency: 'Once' }, record());
  assert.ok(decisionSupport(load, record(), context).some(alert => alert.kind === 'maintenance'));
  // 3R2: a second one-time methylprednisolone dose the same day names the earlier one.
  const pre = { id: 'RX-P', ...draftPrescription({ drugId: 'methylprednisolone', route: 'IV', dose: '40 mg', frequency: 'Once' }, record()), start: hours(-2), status: 'Completed' };
  const premed = { ...record({}, [pre]), doseRecords: [{ id: 'RX-P@x', medicationId: 'RX-P', action: 'given', time: hours(-2) }] };
  const again = decisionSupport(draftPrescription({ drugId: 'methylprednisolone', route: 'IV', dose: '40 mg', frequency: 'Once' }, premed), premed, context).find(alert => alert.kind === 'repeat-dose');
  assert.equal(again?.params.times, '08:30');
  // 2W8: a premedication course is one order: every 6 hours from the first dose, three doses.
  const course = draftPrescription({ drugId: 'prednisolone', route: 'Oral', dose: '50 mg', frequency: 'Every 6 hours', timesFromStart: true, doseCount: 3, startAt: hours(2) }, record());
  const courseDoses = plannedDoses({ ...course, id: 'RX-C', start: course.startAt, end: course.endAt, status: 'Scheduled' }, tallinnDate(course.startAt), 3);
  assert.deepEqual(courseDoses.map(dose => (Date.parse(dose.plannedAt) - Date.parse(course.startAt)) / 3600000), [0, 6, 12]);
  // 1R9/4F9: a syringe strength reads without the English "in".
  assert.equal(recordText('Nitroglycerin 50 mg in 50 mL', 'et'), 'Nitroglütseriin 50 mg / 50 mL');
});

test('SIM13 E (API): a route change gives the missed dose now; a round is skipped with one reason', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), maya = 'DEMO-2048';
    const mine = response => response.data.records.find(item => item.patient.id === maya);
    let response = await doctor('/medications', 'POST', { patientId: maya, drugId: 'cetirizine', route: 'Oral', dose: '10 mg', frequency: 'Once daily', times: ['10:00'], firstDoseNow: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const oral = mine(response).medications.at(-1), change = { patientId: maya, drugId: 'cetirizine', route: 'Oral', dose: '10 mg', frequency: 'Once daily', times: ['09:00'], firstDoseNow: true };
    const first = plannedDoses(oral, tallinnDate(oral.start), 1)[0];
    response = await nurse('/doses/batch', 'POST', { patientId: maya, action: 'skipped', reason: 'Nil by mouth', reasonCode: 'Not eating or nil by mouth', items: [{ medicationId: oral.id, doseId: first.id }] });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(mine(response).doseRecords.find(item => item.id === first.id).action, 'skipped');
    response = await doctor(`/medications/${oral.id}`, 'PUT', change);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const replacement = mine(response).medications.find(item => item.replaces === oral.id);
    assert.equal(plannedDoses(replacement, tallinnDate(replacement.start), 1)[0].plannedAt, new Date(Math.floor(Date.parse(replacement.start) / 60000) * 60000).toISOString(), 'the missed dose is due now');
  } finally { await app.close(); }
});
