// SIM11 home medication list, admission/discharge decisions and pharmacist recommendations.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoNow, draftPrescription, patientRecords, hospitalStop, dischargeStopReason, addDays, tallinnDate, homeCourseEnded } from '../ehr/model.js';
import { decisionSupport, drugLevels } from '../ehr/medication-chart.js';

const base = patientRecords.find(record => record.patient.id === 'DEMO-2048');
const record = (homeMedications = [], medications = []) => ({ ...base, patient: { ...base.patient, allergies: [], allergyDetails: [] }, homeMedications, medications, doseRecords: [], observations: [] });
const homeInput = { drugId: 'warfarin', route: 'Oral', dose: '2 mg', frequency: 'Once daily', source: 'Pill box or packaging' };

test('a home entry records when it is taken, its last day and a care provider giving it; any of them is a change', () => {
  const tomorrow = addDays(tallinnDate(demoNow), 1);
  const draft = draftPrescription({ ...homeInput, timing: 'evening', until: tomorrow, givenElsewhere: true }, record(), { home: true });
  assert.deepEqual([draft.source, draft.timing, draft.until, draft.givenElsewhere], ['Pill box or packaging', 'evening', tomorrow, true]);
  const entry = { id: 'H1', status: 'Taking', ...draft };
  assert.equal(draftPrescription({ ...homeInput, timing: 'morning', until: tomorrow, givenElsewhere: true }, record([entry]), { home: true, replacing: entry }).timing, 'morning', 'changing only the time of day is a change');
  assert.throws(() => draftPrescription({ ...homeInput, timing: 'evening', until: tomorrow, givenElsewhere: true }, record([entry]), { home: true, replacing: entry }), /Change at least one detail/);
  assert.throws(() => draftPrescription({ ...homeInput, until: '2020-01-01' }, record(), { home: true }), /cannot be in the past/);
  // DD5: a home entry typed before insulin was in the formulary takes the formulary medicine of the same name.
  const typed = { id: 'H2', status: 'Taking', drugId: null, name: 'Insulin glargine', dose: '18 IU', route: 'Subcutaneous', frequency: 'Once daily', source: 'Patient', nonFormulary: true };
  assert.equal(draftPrescription({ drugId: 'insulin-glargine', route: 'Subcutaneous', dose: '10 IU', frequency: 'Once daily', source: 'Patient' }, record([typed]), { home: true, replacing: typed }).drugId, 'insulin-glargine');
  assert.throws(() => draftPrescription({ drugId: 'warfarin', ...homeInput }, record([typed]), { home: true, replacing: typed }), /keeps the same medicine/);
});

test('the discharge stop and a stop settled later on the home list are not "stopped in hospital"', () => {
  const home = { id: 'H1', drugId: 'warfarin', name: 'Warfarin', status: 'Taking' };
  const stopped = reason => ({ id: 'RX1', drugId: 'warfarin', name: 'Warfarin', status: 'Stopped', end: '2026-12-04T09:00:00Z', stopReason: reason });
  assert.ok(hospitalStop({ medications: [stopped('Bleeding')] }, home));
  assert.equal(hospitalStop({ medications: [stopped(dischargeStopReason)] }, home), null, 'DE1: ended by the discharge');
  assert.equal(hospitalStop({ medications: [stopped('Bleeding')] }, { ...home, confirmed: { at: '2026-12-04T10:00:00Z' } }), null, 'kept by the doctor afterwards');
});

test('a home course whose last day has passed shows as ended, not Taking', () => {
  const now = new Date('2026-01-08T10:00:00Z');
  assert.equal(homeCourseEnded({ status: 'Taking', until: '2025-12-27' }, now), true);
  assert.equal(homeCourseEnded({ status: 'Taking', until: '2026-01-08' }, now), false, 'the last day itself is still taken');
  assert.equal(homeCourseEnded({ status: 'Stopped', until: '2025-12-27' }, now), false);
  assert.equal(homeCourseEnded({ status: 'Taking' }, now), false);
});

test('home medicines take part in the interaction check without needing an override; a drug level shows its last dose', () => {
  const warfarin = { id: 'H1', status: 'Taking', drugId: 'warfarin', name: 'Warfarin', dose: '2 mg', route: 'Oral', frequency: 'Once daily' };
  const alerts = decisionSupport({ drugId: 'clarithromycin', dose: '500 mg', route: 'Oral', frequency: 'Every 12 hours' }, record([warfarin]));
  assert.ok(alerts.some(alert => alert.kind === 'interaction' && alert.home && alert.params.medicine === 'Warfarin'), 'D5: home warfarin is checked');
  assert.ok(!decisionSupport({ drugId: 'clarithromycin', dose: '500 mg', route: 'Oral', frequency: 'Every 12 hours' }, record([{ ...warfarin, hold: { reason: 'INR high' } }])).some(alert => alert.kind === 'interaction'), 'a withheld home medicine is not');
  const vanc = { id: 'RX-V', drugId: 'vancomycin', name: 'Vancomycin', status: 'Active' };
  const chart = { ...record([], [vanc]), doseRecords: [{ medicationId: 'RX-V', action: 'given', time: '2026-12-03T20:00:00Z' }, { medicationId: 'RX-V', action: 'given', time: '2026-12-04T08:00:00Z' }], observations: [{ testId: 'vancomycin', value: 11.8, time: '2026-12-04T07:30:00Z' }] };
  const [level] = drugLevels(chart, vanc);
  assert.deepEqual([level.value, level.lastDoseBefore], [11.8, '2026-12-03T20:00:00Z'], 'PI1/LV1: the level with the dose before it');
});

const maya = 'DEMO-2048', ofMaya = response => response.data.records.find(item => item.patient.id === maya);

test('API: a medicine outside the formulary is changed in place; a restricted medicine needs indication and duration', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    let response = await doctor('/home-medications/other', 'POST', { patientId: maya, name: 'Cyanocobalamin 1000 mcg', category: 'Prescription medicine', route: 'Subcutaneous', dose: '1 tablet', frequency: 'Once weekly', indication: '', source: 'GP prescription' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const entry = ofMaya(response).homeMedications.find(item => item.name === 'Cyanocobalamin 1000 mcg');
    response = await doctor(`/home-medications/${entry.id}`, 'PUT', { expectedVersion: 1, patientId: maya, name: 'Cyanocobalamin 1000 mcg', category: 'Prescription medicine', route: 'Subcutaneous', dose: '2 tablets', frequency: 'Once weekly', indication: '', source: 'GP prescription', timing: 'Fridays at dialysis', givenElsewhere: true, changeReason: 'Level low' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const changed = ofMaya(response).homeMedications.find(item => item.id === entry.id);
    assert.deepEqual([changed.dose, changed.timing, changed.givenElsewhere, changed.status, changed.changeReason], ['2 tablets', 'Fridays at dialysis', true, 'Taking', 'Level low'], 'N9: no stop and re-add');
    const meropenem = { patientId: maya, drugId: 'meropenem', dose: '1 g', route: 'IV', frequency: 'Every 8 hours', approvalReason: 'Resistant organism', supportOverride: 'Reviewed' };
    assert.match((await doctor('/medications', 'POST', meropenem)).data.error, /indication/);
    assert.match((await doctor('/medications', 'POST', { ...meropenem, indication: 'Cholangitis' })).data.error, /planned duration/);
    assert.equal((await doctor('/medications', 'POST', { ...meropenem, indication: 'Cholangitis', doseCount: 21 })).status, 200, 'IF4');
  } finally { await app.close(); }
});

test('API: a pharmacist recommendation is handed over, answered by the new doctor, and its tasks close', async () => {
  const app = await fixture();
  try {
    const pharmacist = await app.as('demo-apteek'), doctor = await app.as('demo-andres'), other = await app.as('demo-siim');
    assert.equal((await pharmacist('/patients/DEMO-2048/access', 'POST', { reason: { kind: 'treatment' } })).status, 200);
    let response = await pharmacist('/medication/reviews', 'POST', { patientId: maya, assignedTo: 'demo-andres', type: 'Monitoring or level', message: 'Check the level before the next dose.' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const review = ofMaya(response).pharmacyInterventions.at(-1);
    assert.equal(review.kind, 'Monitoring or level');
    assert.equal((await doctor(`/medication/interventions/${review.id}`, 'POST', { decision: 'Forwarded', reason: 'Infection team leads', assignedTo: 'demo-andres' })).status, 400, 'to another doctor');
    response = await doctor(`/medication/interventions/${review.id}`, 'POST', { decision: 'Forwarded', reason: 'Infection team leads', assignedTo: 'demo-siim' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.tasks.find(task => task.id === review.taskId).status, 'done', 'the first task closes');
    assert.equal(response.data.tasks.find(task => task.id === review.taskId + '-1').assignedTo, 'demo-siim');
    response = await other(`/medication/interventions/${review.id}`, 'POST', { decision: 'Superseded', reason: 'Order changed' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(ofMaya(response).pharmacyInterventions.find(item => item.id === review.id).status, 'Superseded');
    // IX2: the owner closes a medication work item.
    response = await pharmacist('/medication/reviews', 'POST', { patientId: maya, assignedTo: 'demo-andres', message: 'Second note.' });
    const task = response.data.tasks.find(item => item.id === ofMaya(response).pharmacyInterventions.at(-1).taskId);
    assert.equal((await doctor(`/tasks/${task.id}/complete`, 'POST', { expectedVersion: task.version })).status, 200);
  } finally { await app.close(); }
});
