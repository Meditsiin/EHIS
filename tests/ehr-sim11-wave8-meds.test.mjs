// SIM11 wave 8 medicines and consults: the standard insulin correction scale, Plasma-Lyte 148, the doctor's request for a
// pharmacist review, a named consultant on a consultation request, and the open-duplicate referral warning.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { draftPrescription, patientRecords, correctionDose, correctionDoseText } from '../ehr/model.js';
import { drugInfo, checkFormularyConfig } from '../ehr/medication-chart.js';
import { openDuplicateReferrals, serviceConsultants, referralLabel } from '../ehr/referrals.js';
import { staff } from '../ehr/care-teams.js';

test('a prescription intervention completes only the selected pharmacy request and waits for the prescriber', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), pharmacist = await app.as('demo-apteek');
    const medicationId = 'med-amlodipine';
    for (const message of ['SIM15-A', 'SIM15-B']) {
      assert.equal((await doctor('/medication/review-requests', 'POST', { patientId: maya, medicationId, message })).status, 200);
    }
    await pharmacist('/patients/' + maya + '/access', 'POST', { reason: { kind: 'treatment' } });
    const [first, second] = (await pharmacist('/workspace')).data.tasks.filter(task => task.requestId && task.assignedTo === 'demo-apteek');
    const path = '/medications/' + medicationId + '/intervene';
    const body = { message: 'SIM15 review', requestId: first.requestId };
    assert.equal((await pharmacist(path, 'POST', { ...body, requestId: 'PRR-unknown' })).status, 409);
    const { status, data } = await pharmacist(path, 'POST', body);
    assert.equal(status, 200);
    const done = data.tasks.find(task => task.id === first.id);
    assert.equal(done.status, 'done');
    assert.equal(data.tasks.find(task => task.id === second.id).status, 'open');
    const intervention = data.records.find(record => record.patient.id === maya).pharmacyInterventions.find(row => row.id === done.interventionId);
    assert.equal(intervention.status, 'Pending');
    assert.equal(intervention.requestId, first.requestId);
    assert.equal((await pharmacist(path, 'POST', body)).status, 409);
  } finally { await app.close(); }
});

const maya = 'DEMO-2048';
const base = patientRecords.find(record => record.patient.id === maya);
const record = { ...base, patient: { ...base.patient, allergies: [], allergyDetails: [], location: { setting: 'Outpatient' } }, medications: [], doseRecords: [], homeMedications: [], infusionEvents: [] };

test('the standard correction scale is a valid prescription and the organisation can change it', () => {
  const standard = drugInfo('insulin-aspart').correctionScale;
  // Parsed as the prescription form does.
  const scale = standard.split(/\s*;\s*/).map(row => { const [from, units] = row.split(':'); return { from: Number(from), units: Number(units) }; });
  const aspart = draftPrescription({ drugId: 'insulin-aspart', route: 'Subcutaneous', dose: correctionDoseText, frequency: 'With meals', correctionScale: scale }, record);
  assert.deepEqual([correctionDose(aspart, 7.9), correctionDose(aspart, 13), correctionDose(aspart, 22)], [0, 3, 8]);
  const item = { restricted: false, inStock: true, instructions: '' };
  assert.equal(drugInfo('insulin-aspart', { formulary: checkFormularyConfig({ 'insulin-aspart': { ...item, correctionScale: '10: 2; 14: 4' } }) }).correctionScale, '10: 2; 14: 4');
  assert.throws(() => checkFormularyConfig({ 'insulin-aspart': { ...item, correctionScale: 'two units' } }), /standard correction scale/);
  assert.throws(() => checkFormularyConfig({ paracetamol: { ...item, correctionScale: '8: 1' } }), /standard correction scale/, 'only a medicine with a correction scale');
  assert.equal(drugInfo('paracetamol').correctionScale, undefined);
});

test('Plasma-Lyte 148 is prescribed as an infusion fluid like Ringer’s lactate', () => {
  const bolus = draftPrescription({ drugId: 'plasma-lyte', route: 'IV', dose: '500 mL', frequency: 'Single administration', infusion: { rate: 1000, additives: [] } }, record);
  assert.equal(bolus.name, 'Plasma-Lyte 148');
  assert.equal(drugInfo('plasma-lyte').atc, 'B05BB01');
});

test('open referrals to the same target are found; a service names only its own doctors', () => {
  const referrals = [
    { id: 'R1', patientId: maya, targetType: 'specialty', targetId: 'infectious-diseases', status: 'Requested' },
    { id: 'R2', patientId: maya, targetType: 'specialty', targetId: 'infectious-diseases', status: 'Answered' },
    { id: 'R3', patientId: 'DEMO-2062', targetType: 'specialty', targetId: 'infectious-diseases', status: 'Accepted' },
  ];
  assert.deepEqual(openDuplicateReferrals(referrals, maya, 'specialty', 'infectious-diseases').map(item => item.id), ['R1']);
  assert.deepEqual(openDuplicateReferrals(referrals, maya, 'specialty', 'nephrology'), []);
  assert.deepEqual(serviceConsultants('specialty', 'cardiology').map(person => person.id), ['demo-eleri', 'demo-peeter']);
  assert.deepEqual(serviceConsultants('colleague', 'demo-siim'), []);
  assert.equal(referralLabel({ targetType: 'specialty', targetId: 'cardiology', consultantId: 'demo-eleri' }), 'Consultation request · Cardiology · Eleri Raud');
});

test('API: a doctor requests a pharmacist review; it reaches the pharmacist’s tasks and closes when the review is sent', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), pharmacist = await app.as('demo-apteek');
    assert.equal((await nurse('/medication/review-requests', 'POST', { patientId: maya })).status, 403);
    assert.equal((await doctor('/medication/review-requests', 'POST', { patientId: maya, medicationId: 'nope' })).status, 400);
    let response = await doctor('/medication/review-requests', 'POST', { patientId: maya, message: 'Vancomycin dosing on haemodialysis?' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal((await pharmacist('/patients/DEMO-2048/access', 'POST', { reason: { kind: 'treatment' } })).status, 200);
    const task = (await pharmacist('/workspace')).data.tasks.find(item => item.assignedTo === 'demo-apteek' && item.label === 'Pharmacist review requested');
    assert.ok(task, 'the pharmacist has a task');
    assert.match(task.body, /Vancomycin dosing on haemodialysis\? · Andres Mägi/);
    assert.equal(task.status, 'open');
    response = await pharmacist('/medication/reviews', 'POST', { patientId: maya, assignedTo: 'demo-andres', message: 'Give vancomycin after dialysis, by levels.' });
    assert.equal(response.status, 200);
    assert.equal(response.data.tasks.find(item => item.id === task.id).status, 'done', 'sending the review completes the request');
    // A request without a question; the pharmacist can also complete it by hand.
    await doctor('/medication/review-requests', 'POST', { patientId: maya });
    const second = (await pharmacist('/workspace')).data.tasks.find(item => item.assignedTo === 'demo-apteek' && item.status === 'open' && item.label === 'Pharmacist review requested');
    assert.equal((await pharmacist(`/tasks/${second.id}/complete`, 'POST', { expectedVersion: second.version })).status, 200);
  } finally { await app.close(); }
});

test('API: a consultation request may name a consultant of the service; every member still receives it', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const consult = { patientId: maya, encounterId: 'current', targetType: 'specialty', targetId: 'cardiology', priority: 'Urgent', question: 'Rate control?' };
    assert.equal((await doctor('/referrals', 'POST', { ...consult, consultantId: 'demo-siim' })).status, 400, 'not a cardiology doctor');
    assert.equal((await doctor('/referrals', 'POST', { ...consult, targetType: 'colleague', targetId: 'demo-siim', consultantId: 'demo-siim' })).status, 400);
    const response = await doctor('/referrals', 'POST', { ...consult, consultantId: 'demo-peeter' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const saved = response.data.referrals.find(item => item.consultantId === 'demo-peeter');
    assert.equal(referralLabel(saved), `Consultation request · Cardiology · ${staff.find(person => person.id === 'demo-peeter').name}`);
    const eleri = await app.as('demo-eleri');
    assert.equal((await eleri(`/referrals/${saved.id}/accept`, 'POST', { expectedVersion: saved.version })).status, 200, 'another member of the service still answers it');
  } finally { await app.close(); }
});
