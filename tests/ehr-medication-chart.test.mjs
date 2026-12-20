import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords, hospitalStop, doseAllowed, formulary, checkAdministration, demoNow } from '../ehr/model.js';
import {
  administrationInstructions, advanceApproval, drugInfo, ckdEpi, renalFunction, decisionSupport, compatible, bedsideMismatches, medicationReport, effectiveStatus, doseDisplayTime, checkScan, register, chartOrder,
  bloodOrderStale, groupScreenWarning, queryPrescriptionCentre, prescriptionCoverage, prescriptionDiscount, fhirMedicationBundle, checkVitals, checkMtpRatio, emergencyGroupAllowed, doseWristband,
} from '../ehr/medication-chart.js';
import { demoPassword } from '../server/ehr-security.mjs';

const maya = 'DEMO-2048', leo = 'DEMO-2051';
const at = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();

const recordOf = (response, id) => response.data.records.find(item => item.patient.id === id);

test('dose wristband checks distinguish missing, matching and mismatched codes', () => {
  const patient = { id: leo, personalCode: '99000002051' };
  assert.equal(doseWristband(patient, ''), '');
  assert.equal(doseWristband(patient, ' PAT:demo-2051 '), leo);
  assert.equal(doseWristband(patient, patient.personalCode), patient.personalCode);
  assert.equal(doseWristband(patient, maya), null);
});

test('administration instructions respect the medication route', () => {
  const omeprazole = drugInfo('omeprazole');
  assert.equal(administrationInstructions(omeprazole, 'Oral'), '');
  assert.equal(administrationInstructions(omeprazole, 'IV'), 'IV: reconstitute and infuse over 20 to 30 minutes.');
  assert.equal(administrationInstructions(drugInfo('ibuprofen'), 'Oral'), 'Give with or after food.');
  assert.equal(administrationInstructions(drugInfo('morphine'), 'Oral'), 'Check respiratory rate and sedation before and after.');
  assert.match(administrationInstructions(drugInfo('morphine'), 'IV'), /^IV:.*Check respiratory rate/);
});

test('a given dose displays its actual administration time while other doses keep their scheduled time', () => {
  const dose = { effectiveAt: '2026-12-04T06:00:00Z', record: { time: '2026-12-04T08:30:00Z' } };
  assert.equal(doseDisplayTime({ ...dose, status: 'Given' }), dose.record.time);
  assert.equal(doseDisplayTime({ ...dose, status: 'Planned' }), dose.effectiveAt);
  assert.equal(doseDisplayTime({ ...dose, status: 'Held' }), dose.effectiveAt);
  assert.equal(doseDisplayTime({ effectiveAt: dose.effectiveAt, status: 'Given' }), dose.effectiveAt);
});

test('one advance authorization releases the matching order and a later order reaches the specialist', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), specialist = await app.as('demo-siim'), nurse = await app.as('demo-jaana');
    const url = '/medication/authorizations';
    const scope = { patientId: leo, encounterId: 'current', drugId: 'ertapenem', route: 'IV' };
    const authorization = { ...scope, validThrough: '2026-12-05', reason: 'Reviewed test case' };
    assert.equal((await doctor(url, 'POST', authorization)).status, 403);
    assert.equal((await specialist(url, 'POST', { ...authorization, validThrough: '2026-12-03' })).status, 400);
    assert.equal((await specialist(url, 'POST', { ...authorization, route: 'Oral' })).status, 400);
    const advance = await specialist(url, 'POST', authorization);
    assert.equal(advance.status, 200, advance.data.error);
    const grant = recordOf(advance, leo).medicationAuthorizations[0];
    for (const mismatch of [{ encounterId: 'earlier' }, { route: 'Oral' }, { drugId: 'meropenem' }, { authorId: 'demo-siim' }, { startAt: '2026-12-05T22:00:00Z' }]) {
      assert.equal(advanceApproval(recordOf(advance, leo), { ...scope, ...mismatch }), undefined);
    }
    assert.equal((await specialist(url, 'POST', authorization)).status, 409);
    const order = { ...scope, dose: '250mg', frequency: 'Every other day', firstDose: '0,5g', firstDoseNow: true,
      doseCount: 3, nursingInstructions: 'Check the test result before giving.', indication: 'Test infection' };
    const response = await doctor('/medications', 'POST', order);
    assert.equal(response.status, 200, response.data.error);
    const rx = recordOf(response, leo).medications.find(item => item.drugId === scope.drugId);
    assert.deepEqual([rx.approval.status, rx.approval.authorizationId, rx.supply.status], ['Approved', grant.id, 'Ordered']);
    assert.deepEqual([rx.dose, rx.firstDose, rx.nursingInstructions], ['250 mg', '500 mg', order.nursingInstructions]);
    assert.ok(!response.data.tasks.some(task => task.id === 'TASK-RX-APPROVAL-' + rx.id));
    const given = await nurse('/doses', 'POST', { patientId: leo, medicationId: rx.id, doseId: rx.id + '@2026-12-04T10:30', action: 'given', time: at('10:30') });
    assert.equal(given.status, 200, given.data.error);
    assert.equal(recordOf(given, leo).doseRecords.find(item => item.medicationId === rx.id).prescribedDose, '500 mg');
    assert.equal((await doctor('/medications/' + rx.id + '/stop', 'POST', { reason: 'Course stopped' })).status, 200);
    const later = await doctor('/medications', 'POST', { ...order, approvalReason: 'New test course' });
    assert.equal(later.status, 200, later.data.error);
    const pending = recordOf(later, leo).medications.find(item => item.drugId === scope.drugId && item.approval.status === 'Pending');
    const taskId = 'TASK-RX-APPROVAL-' + pending.id;
    assert.equal(later.data.tasks.find(task => task.id === taskId)?.assignedTo, 'demo-siim');
    const approved = await specialist('/medications/' + pending.id + '/approve', 'POST', {});
    assert.equal(approved.data.tasks.find(task => task.id === taskId)?.status, 'done');
    const unused = await specialist(url, 'POST', { ...authorization, drugId: 'meropenem' });
    const id = recordOf(unused, leo).medicationAuthorizations.find(item => item.drugId === 'meropenem').id;
    assert.equal((await nurse(url + '/revoke', 'POST', { patientId: leo, id })).status, 403);
    const revoked = await specialist(url + '/revoke', 'POST', { patientId: leo, id });
    assert.ok(!recordOf(revoked, leo).medicationAuthorizations.some(item => item.id === id));
  } finally { await app.close(); }
});

test('bedside administration refuses stale stops, pending approval, wrong wristbands and unconfirmed double-checked doses', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), specialist = await app.as('demo-siim'), other = await app.as('demo-eleri');
    let response = await doctor('/medications', 'POST', { patientId: leo, drugId: 'meropenem', dose: '1 g', route: 'IV', frequency: 'Every 8 hours', indication: 'Pneumonia', doseCount: 21, approvalReason: 'Severe infection with resistant organism' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const restricted = recordOf(response, leo).medications.find(item => item.drugId === 'meropenem');
    const dose = { patientId: leo, medicationId: restricted.id, doseId: `${restricted.id}@2026-12-04T14:00`, action: 'given', time: at('10:30') };
    // within 24 h of the start a pending restricted medicine is given; later it needs the approval.
    const pending = { status: 'Active', start: '2026-12-03T10:00:00Z', approval: { status: 'Pending' } };
    assert.throws(() => checkAdministration(pending, '2026-12-04T10:30:00Z'), /within 24 hours/);
    assert.doesNotThrow(() => checkAdministration(pending, '2026-12-04T09:30:00Z'));
    // the specialist who changes another doctor's pending order (renal dose) approves it in the same step.
    const ordered = await doctor('/medications', 'POST', { patientId: maya, drugId: 'meropenem', dose: '1 g', route: 'IV', frequency: 'Every 8 hours', indication: 'Sepsis', doseCount: 21, approvalReason: 'Septic shock', supportOverride: 'Reviewed' });
    assert.equal(ordered.status, 200, JSON.stringify(ordered.data));
    const pendingOrder = recordOf(ordered, maya).medications.find(item => item.drugId === 'meropenem' && item.approval?.status === 'Pending');
    const renalChange = await specialist(`/medications/${pendingOrder.id}`, 'PUT', { patientId: maya, drugId: 'meropenem', dose: '1 g', route: 'IV', frequency: 'Every 12 hours', indication: 'ESBL bacteraemia', doseCount: 14, approvalReason: 'ESBL bacteraemia', supportOverride: 'Reviewed' });
    assert.equal(renalChange.status, 200, JSON.stringify(renalChange.data));
    const renal = recordOf(renalChange, maya).medications.find(item => item.replaces === pendingOrder.id);
    assert.deepEqual([renal.approval.status, renal.approval.by], ['Approved', 'Siim Pärn']);
    assert.equal((await other(`/medications/${restricted.id}/approve`, 'POST', {})).status, 403);
    response = await specialist(`/medications/${restricted.id}/approve`, 'POST', {});
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.ok(recordOf(response, leo).medications.find(item => item.id === restricted.id).approval.reviewAt);
    assert.equal((await doctor(`/medications/${restricted.id}/stop`, 'POST', { reason: 'Changed treatment' })).status, 200);
    response = await nurse('/doses', 'POST', dose);
    assert.equal(response.data.code, 'prescription_closed');
    assert.match(response.data.error, /Stopped by Andres/);
    // Formulary settings flag morphine for an independent second check.
    const versions = (await doctor('/workspace')).data.medication.config.versions;
    response = await doctor('/medication/config/formulary', 'POST', { items: { morphine: { restricted: false, inStock: true, instructions: '', doubleCheck: true } }, expectedVersion: versions.formulary });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await doctor('/medications', 'POST', { patientId: leo, drugId: 'morphine', dose: '5 mg', route: 'Oral', frequency: 'Every 4 hours as needed' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const morphine =recordOf(response, leo).medications.find(item => item.drugId === 'morphine');
    const prn = { patientId: leo, medicationId: morphine.id, action: 'given', time: at('10:30') };
    assert.equal((await nurse('/doses', 'POST', { ...prn, wristband: maya })).status, 409);
    assert.equal((await nurse('/doses', 'POST', prn)).status, 409);
    assert.equal((await nurse('/doses', 'POST', { ...prn, secondCheckerId: 'demo-andres', secondPassword: 'wrong' })).status, 409);
    response = await nurse('/doses', 'POST', { ...prn, wristband: leo, secondCheckerId: 'demo-andres', secondPassword: demoPassword });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const saved = recordOf(response, leo).doseRecords.find(item => item.medicationId === morphine.id);
    assert.equal(saved.secondChecker.id, 'demo-andres');
    assert.ok(!JSON.stringify(saved).includes(demoPassword), 'The independent checker password is never persisted');
    assert.ok(response.data.tasks.some(item => item.id === 'TASK-EFFECT-' + saved.id));
    assert.equal((await nurse(`/doses/${encodeURIComponent(saved.id)}/effect`, 'POST', { patientId: leo, effect: 'Pain reduced from 7 to 3' })).status, 200);
    response = await doctor(`/medications/${morphine.id}`, 'PUT', { patientId: leo, drugId: 'morphine', dose: '2.5 mg', route: 'Oral', frequency: 'Every 4 hours as needed' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const changed = recordOf(response, leo).medications.find(item => item.replaces === morphine.id);
    response = await nurse('/doses', 'POST', { ...prn, medicationId: changed.id, secondCheckerId: 'demo-andres', secondPassword: demoPassword });
    assert.equal(response.status, 400);
    assert.match(response.data.error, /hours apart/, 'A replacement does not reset the ingredient interval');
  } finally { await app.close(); }
});

test('pharmacist verification and interventions, structured allergy and non-formulary continuation are usable through the API', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), pharmacist = await app.as('demo-apteek'), nurse = await app.as('demo-jaana');
    assert.equal((await doctor('/medications/med-omeprazole/verify', 'POST', {})).status, 403);
    // demo-apteek is the ward 4B pharmacist, so the access reason below is not needed for this chart; other charts still need one.
    assert.equal((await pharmacist('/patients/DEMO-2062/history')).status, 403, 'Pharmacists also need access to a chart outside their ward');
    assert.equal((await pharmacist(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    let response = await pharmacist('/medications/med-omeprazole/verify', 'POST', {});
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(recordOf(response, maya).medications.find(item => item.id === 'med-omeprazole').pharmacistVerified.by, 'Kadri Kask');
    response = await doctor('/medications', 'POST', { patientId: leo, nonFormulary: true, name: 'Bisoprolol', dose: '2.5 mg', route: 'Oral', frequency: 'Once daily' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const own = recordOf(response, leo).medications.find(item => item.nonFormulary);
    assert.equal((await pharmacist(`/patients/${leo}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    response = await pharmacist(`/medications/${own.id}/intervene`, 'POST', { message: 'Please review the dose with the current blood pressure.' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const intervention = recordOf(response, leo).pharmacyInterventions[0];
    assert.ok(response.data.tasks.some(item => item.id === 'TASK-' + intervention.id));
    assert.equal((await nurse(`/medication/interventions/${intervention.id}`, 'POST', { decision: 'Accepted', reason: 'Checked' })).status, 403);
    assert.equal((await doctor(`/medication/interventions/${intervention.id}`, 'POST', { decision: 'Declined' })).status, 400, 'declining needs a reason');
    assert.equal((await doctor(`/medication/interventions/${intervention.id}`, 'POST', { decision: 'Accepted' })).status, 200, 'accepting needs no reason');
    response = await doctor(`/patients/${leo}/details/allergyDetails`, 'PUT', { value: [{ allergen: 'Amoxicillin', reaction: 'Anaphylaxis', severity: 'Severe', certainty: 'Confirmed', onset: '2024-01-03' }] });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await doctor('/medications', 'POST', { patientId: leo, drugId: 'amoxicillin', dose: '500 mg', route: 'Oral', frequency: 'Every 8 hours' });
    assert.equal(response.data.code, 'allergy');
    assert.equal((await nurse('/doses', 'POST', { patientId: leo, medicationId: own.id, doseId: `${own.id}@2026-12-05T08:00`, action: 'skipped', reasonCode: 'Patient refused' })).status, 200);
  } finally { await app.close(); }
});

test('demo reimbursement uses insurance, age at issue, medicine and diagnosis', () => {
  const patient = { dob: '1963-12-04', insurance: { status: 'Insured', validUntil: '2026-12-04' } };
  const coverage = prescriptionCoverage(patient, at('12:00'));
  const rate = (age, drug = 'amlodipine', code = 'I10') => prescriptionDiscount({ ...coverage, age }, drug, code).rate;
  assert.equal(coverage.age, 63);
  assert.deepEqual([3, 4, 16, 17, 62, 63].map(age => rate(age)), [100, 90, 90, 75, 75, 90]);
  assert.equal(rate(63, 'metformin', 'I10'), 50);
  assert.equal(rate(63, 'metformin', 'E11.9'), 90);
  assert.equal(rate(40, 'ramipril', 'I50.0'), 75);
  assert.equal(rate(40, 'amlodipine', 'I50.0'), 50);
  assert.equal(rate(40, 'atorvastatin'), null);
  assert.equal(prescriptionDiscount({ ...coverage, status: 'Not insured' }, 'amlodipine', 'I10').rate, 0);
  assert.equal(prescriptionDiscount(prescriptionCoverage(patient, '2026-12-05T00:00:00Z'), 'amlodipine', 'I10').rate, null);
  assert.equal(prescriptionDiscount(prescriptionCoverage({}), 'amlodipine', 'I10').rate, null);
});

test('e-prescriptions calculate each discount, support direct outpatient prescribing and recover demo failures', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    let response = await doctor('/medication/e-prescriptions', 'POST', { patientId: leo, prescription: { drugId: 'telmisartan', dose: '20 mg', route: 'Oral', frequency: 'Once daily' }, options: { diagnosisCode: 'I10', quantity: 2, quantityUnit: 'Packages', validDays: 90, repeats: 2, response: 'Unavailable' } });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    let rx = recordOf(response, leo).ePrescriptions[0];
    assert.deepEqual([rx.discount, rx.diagnosisCode, rx.quantity, rx.repeats, rx.status], [90, 'I10', 2, 2, 'Unsent (demo)']);
    response = await doctor(`/medication/e-prescriptions/${rx.id}/retry`, 'POST', {});
    assert.equal(response.status, 200, JSON.stringify(response.data));
    rx = recordOf(response, leo).ePrescriptions[0];
    assert.equal(rx.status, 'Accepted (demo)');
    response = await doctor(`/medication/e-prescriptions/${rx.id}/annul`, 'POST', { reason: 'Prescription changed' });
    assert.equal(recordOf(response, leo).ePrescriptions[0].status, 'Annulled (demo)');
    response = await doctor('/medication/e-prescriptions', 'POST', { patientId: leo, prescription: { drugId: 'telmisartan', dose: '20 mg', route: 'Oral', frequency: 'Once daily' }, options: { discount: 75 } });
    assert.equal(response.status, 400, 'A caller cannot assign a discount');
    const issue = body => doctor('/medication/e-prescriptions', 'POST', { patientId: leo, ...body });
    const items = [{ id: 'home-leo-amlodipine', options: { diagnosisCode: 'I10', quantity: 2 } },
      { id: 'home-leo-ramipril', options: { diagnosisCode: 'E11.9', quantity: 3 } }];
    assert.equal((await issue({ ids: items.map(item => item.id), options: { diagnosisCode: 'I10' } })).status, 400);
    assert.equal((await issue({ items: [items[0], { id: items[1].id, options: { diagnosisCode: 'BAD' } }] })).status, 400);
    assert.equal((await issue({ items: [{ id: items[0].id, options: { diagnosisCode: 'I10', discount: 100 } }] })).status, 400);
    const statin = { id: 'home-leo-atorvastatin', options: { diagnosisCode: 'I10' } };
    assert.equal((await issue({ items: [statin] })).status, 400);
    statin.options.fullPrice = true;
    response = await issue({ items: [...items, statin] });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const issued = recordOf(response, leo).ePrescriptions.filter(item => item.status === 'Accepted (demo)');
    assert.deepEqual(issued.map(item => [item.diagnosisCode, item.discount, item.quantity]), [['I10', 90, 2], ['E11.9', 50, 3], ['I10', 0, 1]]);
  } finally { await app.close(); }
});

test('weight changes flag existing prescriptions and infusion protocols enforce the measured value, pump units and next check', async () => {
  const { draftPrescription, updateInfusion, infusionMlPerHour } = await import('../ehr/model.js');
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    let response = await doctor(`/patients/${maya}/details/weightKg`, 'PUT', { value: 120 });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.ok(recordOf(response, maya).medicationReviews.some(item => item.medicationId === 'med-enoxaparin'));
    assert.ok(response.data.tasks.some(item => item.id === 'TASK-DOSE-REVIEW-med-enoxaparin' && item.assignedTo === 'demo-andres'));
    response = await doctor('/medications', 'POST', { patientId: leo, drugId: 'insulin', route: 'IV', dose: '50 IU in 50 mL', frequency: 'Continuous', infusion: { rate: 1, min: 0.5, max: 10, target: 'Glucose protocol' } });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const insulin = recordOf(response, leo).medications.find(item => item.drugId === 'insulin');
    assert.equal(infusionMlPerHour(insulin.infusion, 2, 70), 2);
    const start = { patientId: leo, medicationId: insulin.id, action: 'started', time: at('10:30'), rate: 1, measuredValue: 6, secondCheckerId: 'demo-andres', secondPassword: demoPassword };
    assert.equal((await nurse('/infusions', 'POST', { ...start, rate: 4 })).status, 400);
    response = await nurse('/infusions', 'POST', start);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const entry = recordOf(response, leo).infusionEvents.at(-1);
    assert.equal(entry.nextCheckAt, '2026-12-04T09:30:00.000Z');
    assert.ok(response.data.tasks.some(item => item.id === 'TASK-TITRATION-' + entry.id));
    const heparin = draftPrescription({ drugId: 'heparin', route: 'IV', dose: '25000 IU in 50 mL', frequency: 'Continuous', infusion: { rate: 1000, min: 100, max: 4000, target: 'APTT protocol' } }, recordOf(response, leo));
    assert.equal(infusionMlPerHour(heparin.infusion, 1000, 70), 2);
    const pseudo = { ...heparin, id: 'TEST', status: 'Active', start: at('10:00') }, record = { ...recordOf(response, leo), medications: [pseudo], infusionEvents: [] };
    assert.throws(() => updateInfusion(record, { medicationId: 'TEST', action: 'started', time: at('10:30'), rate: 1000, measuredValue: 4.5 }), /Stop the infusion/);
  } finally { await app.close(); }
});

test('controlled medicines reconcile in mg and require an independent authenticated residue confirmation', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    let response = await doctor('/medications', 'POST', { patientId: leo, drugId: 'morphine', route: 'Oral', dose: '5 mg', frequency: 'Every 4 hours as needed' });
    const rx = recordOf(response, leo).medications.find(item => item.drugId === 'morphine'), route = `/medications/${rx.id}/controlled`;
    assert.equal((await nurse(route, 'POST', { action: 'Issued', quantity: 10, reason: 'One ampoule issued' })).status, 200);
    response = await nurse('/doses', 'POST', { patientId: leo, medicationId: rx.id, action: 'given', time: at('10:30'), quantity: 5, secondCheckerId: 'demo-andres', secondPassword: demoPassword });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal((await nurse(route, 'POST', { action: 'Destroyed', quantity: 5, reason: 'Unused residue' })).status, 409);
    response = await nurse(route, 'POST', { action: 'Destroyed', quantity: 5, reason: 'Unused residue', secondCheckerId: 'demo-andres', secondPassword: demoPassword });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const entries = recordOf(response, leo).controlledDrugEntries;
    assert.deepEqual(entries.map(item => [item.action, item.quantity, item.unit]), [['Issued', 10, 'mg'], ['Destroyed', 5, 'mg']]);
    assert.equal(entries[1].secondBy, 'Andres Mägi');
    assert.equal((await nurse(route, 'POST', { action: 'Returned', quantity: 1, reason: 'Double counting attempt', secondCheckerId: 'demo-andres', secondPassword: demoPassword })).status, 409);
  } finally { await app.close(); }
});

test('changing a running fluid bag preserves one current order and the nurse and demo pump agree on rate and additive concentration', async () => {
  const { pumpReadings } = await import('../ehr/or-icu.js');
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const body = { patientId: maya, drugId: 'saline', route: 'IV', dose: '500 mL', frequency: 'Continuous', infusion: { rate: 50, additives: [] } };
    let response = await doctor('/medications', 'POST', body);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const original = recordOf(response, maya).medications.find(item => item.drugId === 'saline' && item.status === 'Active');
    assert.equal((await nurse('/infusions', 'POST', { patientId: maya, medicationId: original.id, action: 'started', time: at('10:30') })).status, 200);
    response = await doctor(`/medications/${original.id}`, 'PUT', { ...body, infusion: { rate: 60, additives: [{ id: 'kcl', amount: '10 mL' }] } });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const current = recordOf(response, maya).medications.find(item => item.replaces === original.id);
    assert.equal(current.infusion.additives[0].mmol, 10, '10 mmol in 500 mL = 20 mmol/L');
    assert.equal(current.author, 'Andres Mägi');
    assert.equal((await nurse('/infusions', 'POST', { patientId: maya, medicationId: original.id, action: 'stopped', time: at('10:30') })).status, 200);
    // A potassium additive within the concentration and rate limits needs no second checker.
    response = await nurse('/infusions', 'POST', { patientId: maya, medicationId: current.id, action: 'started', time: at('10:30') });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const record = recordOf(response, maya), active = record.medications.filter(item => item.drugId === 'saline' && item.status === 'Active');
    assert.equal(active.length, 1);
    assert.equal(record.infusionEvents.at(-1).by, 'Jaana Ilves');
    assert.equal(pumpReadings(record).find(item => item.medicationId === current.id).rate, 60);
    response = await doctor(`/patients/${maya}/details/careProfile`, 'PUT', { value: 'Intensive care' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await nurse(`/icu/${maya}/pumps`, 'POST', {});
    const reading = response.data.orIcu.icu.at(-1).readings.find(item => item.medicationId === current.id);
    assert.deepEqual([reading.rate, reading.running], [60, true]);
    assert.equal(reading.additives[0].concentrationMmolL, 20);
    assert.equal(response.data.orIcu.icu.at(-1).readings.some(item => item.medicationId === original.id), false);
  } finally { await app.close(); }
});

test('decision support: renal function, interactions, duplicates, cross-allergy and age rules', () => {
  const studyPatient = structuredClone(patientRecords[0]);
  studyPatient.specialties = [{ kind: 'studyEnrolment', status: 'Enrolled', values: { studyId: 'HEART-EE', arm: 'Blinded' } }];
  assert.ok(decisionSupport({ drugId: 'ibuprofen', dose: '400 mg', route: 'Oral', frequency: 'Every 8 hours as needed' }, studyPatient).some(alert => alert.kind === 'study-protocol' && alert.severity === 'major' && alert.params.contact));
  studyPatient.specialties[0].status = 'Withdrawn';
  assert.ok(!decisionSupport({ drugId: 'ibuprofen', dose: '400 mg', route: 'Oral', frequency: 'Every 8 hours as needed' }, studyPatient).some(alert => alert.kind === 'study-protocol'));
  assert.equal(ckdEpi(80, 58, 'Female'), 74, 'CKD-EPI 2021, female');
  assert.equal(ckdEpi(250, 67, 'Male'), 24, 'CKD-EPI 2021, male');
  const base = structuredClone(patientRecords.find(item => item.patient.id === maya));
  const renal = { ...base, observations: [...(base.observations || []), { testId: 'creatinine', value: 250, time: at('09:00') }] };
  assert.equal(renalFunction(renal).calculated, true, 'A newer creatinine gives a calculated eGFR');

  const kinds = alerts => alerts.map(alert => alert.kind).toSorted();
  const ibuprofen = { drugId: 'ibuprofen', dose: '400 mg', frequency: 'Every 8 hours' };
  const alerts = decisionSupport(ibuprofen, renal);
  assert.ok(alerts.some(alert => alert.kind === 'interaction' && alert.severity === 'major' && alert.params.medicine === 'Enoxaparin'), 'Enoxaparin and an NSAID interact');
  assert.ok(alerts.some(alert => alert.kind === 'renal' && alert.text.includes('avoid NSAIDs')), 'Severe renal impairment: avoid NSAIDs');
  assert.ok(decisionSupport({ drugId: 'meropenem', dose: '1 g', frequency: 'Every 8 hours' }, base).some(alert => alert.kind === 'cross-allergy'), 'Penicillin allergy: carbapenem cross-reactivity note');
  const duplicate = { ...base, medications: [...base.medications, { id: 'x', drugId: 'co-amoxiclav', name: 'Co-amoxiclav', status: 'Active', start: at('08:00') }] };
  assert.ok(kinds(decisionSupport({ drugId: 'amoxicillin', dose: '500 mg', frequency: 'Every 8 hours' }, duplicate)).includes('duplicate'), 'Same active ingredient');
  assert.ok(decisionSupport({ drugId: 'meropenem', dose: '1 g', frequency: 'Every 8 hours' }, base).some(alert => alert.kind === 'approval'), 'Meropenem is restricted');
  const older = { ...base, patient: { ...base.patient, age: 80 } };
  assert.ok(decisionSupport({ drugId: 'morphine', dose: '5 mg', frequency: 'Every 4 hours as needed' }, older).some(alert => alert.kind === 'age'));
  assert.deepEqual(decisionSupport({ drugId: null }, base), []);
});

test('massive transfusion: pack ratio limits and uncrossmatched emergency groups', () => {
  assert.deepEqual(checkMtpRatio({ rbc: 4, plasma: 4, platelets: 1 }), { rbc: 4, plasma: 4, platelets: 1 });
  assert.throws(() => checkMtpRatio({ rbc: 5, plasma: 4, platelets: 1 }), /whole units/);
  assert.throws(() => checkMtpRatio({ rbc: 0, plasma: 0, platelets: 0 }), /at least one/);
  assert.deepEqual(['O-', 'O+', 'A-'].map(group => emergencyGroupAllowed('rbc', 'Unknown', group)), [true, true, false]);
  assert.deepEqual(['AB-', 'O-'].map(group => emergencyGroupAllowed('plasma', 'Unknown', group)), [true, false]);
});

test('blood compatibility, bedside check, scans, report and chart rules', () => {
  assert.equal(compatible('rbc', 'A+', 'O-'), true);
  assert.equal(compatible('rbc', 'A-', 'A+'), false, 'RhD-negative patients get RhD-negative cells');
  assert.equal(compatible('rbc', 'O+', 'A+'), false);
  assert.equal(compatible('rbc', 'Unknown', 'O-'), true, 'Unknown group: O RhD-negative cells');
  assert.equal(compatible('plasma', 'A+', 'AB-'), true);
  assert.equal(compatible('plasma', 'A+', 'O+'), false);
  assert.equal(compatible('plasma', 'Unknown', 'AB+'), true);
  assert.equal(compatible('platelets', 'O+', 'AB+'), true);

  const order = { productId: 'rbc', product: 'Red cells (SAGM, leucodepleted)', patient: { recordNumber: maya, bloodType: 'O+' } };
  const unit = { number: 'EE26-1', group: 'O+', crossmatch: 'Compatible', expiry: '2026-12-30' };
  assert.deepEqual(bedsideMismatches(order, unit, { wristband: maya, unitNumber: 'ee26-1', secondCheckerId: 'demo-jaana', userId: 'demo-andres' }), []);
  assert.equal(bedsideMismatches(order, { ...unit, group: 'A+' }, { wristband: 'DEMO-2051', unitNumber: 'EE26-1', secondCheckerId: 'demo-andres', userId: 'demo-andres' }).length, 3, 'Wrong patient, wrong group and no second person');

  const medication = { drugId: 'paracetamol', name: 'Paracetamol', route: 'Oral' };
  assert.equal(checkScan(medication, register.paracetamol.gtin.Oral), register.paracetamol.gtin.Oral.padStart(14, '0'));
  assert.equal(checkScan(medication, `(01)${register.paracetamol.gtin.Oral.padStart(14, '0')}(17)271231(10)LOT1`).length, 14, 'GS1 DataMatrix');
  assert.throws(() => checkScan(medication, register.ibuprofen.gtin.Oral), /Wrong medicine/);
  assert.throws(() => checkScan(medication, 'abc'), /could not be read/);

  assert.equal(effectiveStatus({ status: 'Active', end: at('09:00') }), 'Completed', 'Ended prescriptions complete automatically');
  assert.equal(effectiveStatus({ status: 'Active', end: at('12:00') }), 'Active');
  const ordered = chartOrder([{ drugId: 'paracetamol', start: at('01:00') }, { drugId: 'enoxaparin', start: at('02:00') }], { order: 'atc', group: true });
  assert.deepEqual(ordered.map(item => item.drugId), ['enoxaparin', 'paracetamol'], 'Anticoagulants come before analgesics');

  const report = medicationReport(patientRecords, { from: '2026-12-02', to: '2026-12-04', ward: 'all' });
  assert.equal(report.days, 3);
  assert.ok(report.rows.length > 0 && report.rows.every(row => row.atc), 'Rows per medicine with ATC codes');
  // A department covers its wards; the missed list keeps only doses on orders that can still be recorded.
  const period = { from: '2026-12-02', to: '2026-12-04' };
  assert.ok(report.missed.length > 0 && report.missed.every(item => item.ward));
  assert.deepEqual(medicationReport(patientRecords, { ...period, ward: 'unit:medicine' }).missed, report.missed.filter(item => ['Ward 4A', 'Ward 4B'].includes(item.ward)));
  assert.equal(medicationReport(patientRecords, { ...period, ward: 'unit:nonexistent' }).patients, 0);
  const missedOrder = patientRecords.find(item => item.patient.id === report.missed[0].patientId);
  const stopped = { ...missedOrder, medications: missedOrder.medications.map(item => ({ ...item, status: 'Stopped' })) };
  const stoppedReport = medicationReport([stopped], period);
  assert.equal(stoppedReport.missed.length, 0, 'A stopped order leaves the list');
  assert.ok(stoppedReport.totals.missed > 0, 'and stays in the counts');
  assert.throws(() => medicationReport(patientRecords, { from: '2026-11-01', to: '2026-12-04' }), /31 days/);
  assert.throws(() => medicationReport(patientRecords, { from: '2026-12-04', to: '2026-12-01' }), /ends on or after/);

  const leoRecord = patientRecords.find(item => item.patient.id === leo);
  assert.equal(queryPrescriptionCentre(leoRecord).length, 5);
  const bundle = fhirMedicationBundle(leoRecord);
  assert.equal(bundle.resourceType, 'Bundle');
  assert.ok(bundle.entry.every(item => item.resource.subject.identifier.value === '99000002051'));
  assert.throws(() => checkVitals({ temperature: 50, heartRate: 80, systolic: 120 }), /temperature from 34 to 42/);
});

test('API: a telephone order without an explicit start begins when recorded', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    const response = await nurse('/medications/verbal', 'POST', {
      patientId: leo, encounterId: 'current', drugId: 'ondansetron', dose: '4 mg', route: 'IV',
      frequency: 'Every 8 hours as needed', indication: 'Nausea', orderedById: 'demo-siim',
      mode: 'Telephone', receivedAt: at('10:20'), readBack: false,
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const order = recordOf(response, leo).medications.find(item => item.verbalOrder);
    assert.deepEqual([order.encounterId, order.start, order.verbalOrder.receivedAt, order.verbalOrder.readBack],
      ['current', order.verbalOrder.recordedAt, at('10:20'), false]);
  } finally { await app.close(); }
});

test('API: restricted approval, verbal orders, end dates, reactions and the prescription centre', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), sam = await app.as('demo-siim'), jamie = await app.as('demo-jaana');
    // A restricted medicine waits for another doctor, then goes to the pharmacy.
    let response = await alex('/medications', 'POST', { patientId: maya, drugId: 'meropenem', dose: '1 g', route: 'IV', frequency: 'Every 8 hours', indication: 'Cholangitis', doseCount: 21, approvalReason: 'Reserve antibiotic for severe infection', supportOverride: 'Cross-allergy reviewed: no anaphylaxis' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    let rx = recordOf(response, maya).medications.find(item => item.drugId === 'meropenem' && item.status !== 'Completed');
    assert.deepEqual([rx.approval.status, rx.supply.status], ['Pending', 'Pending approval']);
    assert.ok(rx.decisionSupport.alerts.some(alert => alert.kind === 'cross-allergy'), 'Alerts are stored with the prescription');
    assert.equal((await alex(`/medications/${rx.id}/approve`, 'POST', {})).status, 403, 'The prescriber cannot approve their own order');
    assert.equal((await jamie(`/medications/${rx.id}/approve`, 'POST', {})).status, 403, 'Nurses do not approve');
    assert.equal((await jamie(`/medications/${rx.id}/supply`, 'POST', { status: 'Supplied' })).status, 409, 'Not supplied before approval');
    response = await sam(`/medications/${rx.id}/approve`, 'POST', {});
    assert.equal(response.status, 200, JSON.stringify(response.data));
    rx = recordOf(response, maya).medications.find(item => item.id === rx.id);
    assert.deepEqual([rx.approval.status, rx.supply.status], ['Approved', 'Ordered']);
    response = await jamie(`/medications/${rx.id}/supply`, 'POST', { status: 'Compounding' });
    assert.equal(response.status, 200);
    assert.equal((await jamie(`/medications/${rx.id}/supply`, 'POST', { status: 'Compounding' })).status, 400, 'Supply only moves forward');

    // Rejection stops the prescription with the reason.
    response = await alex('/medications', 'POST', { patientId: leo, drugId: 'meropenem', dose: '1 g', route: 'IV', frequency: 'Every 8 hours', indication: 'Pneumonia', doseCount: 21, approvalReason: 'Reserve antibiotic for severe infection' });
    const leoRx = recordOf(response, leo).medications.find(item => item.drugId === 'meropenem');
    response = await sam(`/medications/${leoRx.id}/reject`, 'POST', { reason: 'Use ceftriaxone' });
    assert.equal(response.status, 200);
    const rejected = recordOf(response, leo).medications.find(item => item.id === leoRx.id);
    assert.deepEqual([rejected.status, rejected.stopReason], ['Stopped', 'Not approved: Use ceftriaxone']);

    // End date and automatic stop.
    assert.equal((await alex('/medications', 'POST', { patientId: leo, drugId: 'paracetamol', dose: '1 g', route: 'Oral', frequency: 'Every 6 hours', indication: 'Pain', endAt: at('09:00') })).status, 400, 'An end before the start is refused');
    response = await alex('/medications', 'POST', { patientId: leo, drugId: 'paracetamol', dose: '1 g', route: 'Oral', frequency: 'Every 6 hours', indication: 'Pain', endAt: '2026-12-08T10:00:00+02:00' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(recordOf(response, leo).medications.find(item => item.drugId === 'paracetamol' && item.end).end, '2026-12-08T08:00:00.000Z');

    // Verbal order by a nurse, countersigned only by the ordering doctor.
    const verbal = { patientId: leo, drugId: 'ondansetron', dose: '4 mg', route: 'IV', frequency: 'Every 8 hours as needed', indication: 'Nausea', orderedById: 'demo-siim', mode: 'Telephone' };
    assert.equal((await alex('/medications/verbal', 'POST', verbal)).status, 403, 'Doctors prescribe directly');
    assert.equal((await jamie('/medications/verbal', 'POST', { ...verbal, orderedById: 'demo-jaana' })).status, 400);
    assert.equal((await jamie('/medications/verbal', 'POST', { ...verbal, encounterId: 'visit-referral' })).status, 400, 'Orders need an active encounter in this chart even without a receipt time');
    for (const invalid of [{ receivedAt: '2026-02-31T10:00:00+02:00' }, { receivedAt: '2026-11-01T10:00:00+02:00' }, { receivedAt: at('10:45') }, { receivedAt: at('10:29'), startAt: at('10:25') }, { readBack: 'true' }]) {
      assert.equal((await jamie('/medications/verbal', 'POST', { ...verbal, ...invalid })).status, 400);
    }
    response = await jamie('/medications/verbal', 'POST', { ...verbal, receivedAt: at('10:20'), startAt: at('10:25'), readBack: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const order = recordOf(response, leo).medications.find(item => item.verbalOrder);
    assert.deepEqual([order.author, order.verbalOrder.recordedBy, order.verbalOrder.mode], ['Siim Pärn', 'Jaana Ilves', 'Telephone']);
    assert.deepEqual([order.verbalOrder.receivedAt, order.start, order.verbalOrder.readBack], [at('10:20'), at('10:25'), true]);
    assert.ok(Date.parse(order.verbalOrder.recordedAt) > Date.parse(order.start));
    assert.equal((await alex(`/medications/${order.id}/countersign`, 'POST', {})).status, 403);
    response = await sam(`/medications/${order.id}/countersign`, 'POST', {});
    assert.equal(response.status, 200);
    const signed = recordOf(response, leo).medications.find(item => item.id === order.id).verbalOrder;
    assert.ok(signed.countersignedAt);
    assert.deepEqual(signed, { ...order.verbalOrder, countersignedAt: signed.countersignedAt });

    // Adverse reaction, added to the allergy list, and flagged when prescribed again.
    response = await jamie('/adverse-reactions', 'POST', { patientId: leo, medicationId: null, drugId: 'morphine', reaction: 'Urticaria', severity: 'Moderate', action: 'Medicine stopped', onset: at('09:00'), addAllergy: true, reported: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    let record = recordOf(response, leo);
    assert.equal(record.adverseReactions.length, 1);
    assert.ok(record.patient.allergies.includes('Morphine · Urticaria (moderate)'), JSON.stringify(record.patient.allergies));
    assert.ok(!record.patient.allergies.includes('No known drug allergies'));
    assert.equal((await jamie('/adverse-reactions', 'POST', { patientId: leo, medicationId: null, drugId: 'morphine', reaction: 'x', severity: 'Moderate', action: 'Medicine stopped', onset: '2026-12-05T09:00:00+02:00', addAllergy: false, reported: false })).status, 400, 'Not in the future');

    // Prescription centre query and import; e-prescriptions from hospital prescriptions.
    response = await alex('/medication/prescription-centre', 'POST', { patientId: leo });
    assert.equal(response.status, 200);
    const query = recordOf(response, leo).prescriptionCentre;
    assert.equal(query.items.length, 5);
    response = await alex('/medication/prescription-centre/import', 'POST', { patientId: leo, queryId: query.id, ids: ['ERX-2026-088410', 'ERX-2026-125002'] });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    record = recordOf(response, leo);
    const depot = record.homeMedications.find(item => item.name === 'Denosumab 60 mg/mL');
    assert.deepEqual([depot.frequency, depot.ePrescription.dispensedAt, depot.nonFormulary], ['Every 6 months', '2026-08-18', true]);
    assert.equal((await alex('/medication/prescription-centre/import', 'POST', { patientId: leo, queryId: 'PC-OLD', ids: ['ERX-2026-125002'] })).status, 409);
    response = await alex('/medication/e-prescriptions', 'POST', { patientId: leo, ids: [rejected.id] });
    assert.equal(response.status, 400, 'A stopped prescription is not prescribed for home');
    const paracetamol = record.medications.find(item => item.drugId === 'paracetamol' && item.end);
    assert.equal((await alex('/medication/e-prescriptions', 'POST', { patientId: leo, ids: [paracetamol.id] })).status, 200);
    assert.equal((await alex('/medication/e-prescriptions', 'POST', { patientId: leo, ids: [paracetamol.id] })).status, 409, 'Once per prescription');
    response = await alex('/medication/national-list', 'POST', { patientId: leo });
    assert.equal(recordOf(response, leo).medicationSubmissions[0].status, 'Accepted (demo)');

    // Other home medicine outside the formulary.
    assert.equal((await alex('/home-medications/other', 'POST', { patientId: maya, name: 'Paracetamol', dose: '1 g', route: 'Oral', frequency: 'As needed', indication: '', category: 'Over-the-counter medicine', source: 'Patient' })).status, 400, 'Formulary medicines go through the search');
    // the dialog always sends timing, last day and given-elsewhere; the route must accept them.
    // a formulary medicine typed by its Estonian name with a strength goes through the medicine search instead.
    assert.match((await alex('/home-medications/other', 'POST', { patientId: maya, name: 'Pantoprasool 40 mg', dose: '40 mg', route: 'Oral', frequency: 'Once daily', indication: '', category: 'Prescription medicine', source: 'Patient' })).data.error, /formulary/);
    response = await alex('/home-medications/other', 'POST', { patientId: maya, name: 'Mirtazapine', dose: '15 mg', route: 'Oral', frequency: 'Once daily', indication: '', category: 'Prescription medicine', source: 'Patient', timing: 'Morning', until: '', givenElsewhere: false });
    assert.equal(response.status, 200, 'Prescription medicines outside the formulary are recorded');
  } finally { await app.close(); }
});

test('blood unit assignments span orders, cancellation is final, and expiry follows Tallinn at issue and start', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli');
    const input = { patientId: maya, encounterId: 'current', productId: 'rbc', units: 1, urgency: 'Urgent', attributes: [], neededAt: at('12:00'), operationId: null, indication: 'Demo order' };
    const order = async () => recordOf(await doctor('/blood-orders', 'POST', input), maya).bloodOrders.at(-1).id;
    const first = await order(), second = await order(), third = await order();
    // the crossmatch and the issue are separate blood bank steps.
    const issue = async (id, unitNumber) => { const crossmatch = await lab(`/blood-orders/${id}/crossmatch`, 'POST', { expectedVersion: 1, unitNumber, group: 'O+', expiry: '2026-12-04', result: 'Compatible' }, 'laboratory'); return crossmatch.status === 200 ? lab(`/blood-orders/${id}/issue`, 'POST', { expectedVersion: 2, unitNumbers: [unitNumber], time: at('10:00'), receivedById: 'demo-jaana' }, 'laboratory') : crossmatch; };
    const check = (id, unitNumber, expectedVersion = 3) => nurse(`/blood-orders/${id}/check`, 'POST', { expectedVersion, unitNumber, wristband: maya, secondCheckerId: 'demo-andres', secondPassword: demoPassword });
    const start = (id, unitNumber, expectedVersion, time) => nurse(`/blood-orders/${id}/start`, 'POST', { expectedVersion, unitNumber, time, vitals: { temperature: 36.8, heartRate: 80, systolic: 120 } });
    assert.equal((await issue(first, 'EE26-0001')).status, 200);
    assert.equal((await issue(second, 'ee26-0001')).status, 409);
    const pack = await doctor('/blood-orders/mtp', 'POST', { patientId: maya, encounterId: 'current', ratio: { rbc: 1, plasma: 0, platelets: 0 }, indication: 'Demo pack' });
    const emergency = recordOf(pack, maya).bloodOrders.find(item => item.mtpId);
    assert.equal((await lab(`/blood-orders/${emergency.id}/emergency-release`, 'POST', { expectedVersion: 1, unitNumber: 'EE26-0001', group: 'O+', expiry: '2026-12-10', time: at('10:30'), receivedById: 'demo-jaana' }, 'laboratory')).status, 409);
    assert.equal((await check(first, 'EE26-0001')).status, 200);
    assert.equal((await doctor(`/blood-orders/${first}/cancel`, 'POST', { expectedVersion: 4, reason: 'Cancelled' })).status, 200);
    assert.equal((await check(first, 'EE26-0001', 5)).status, 409);
    assert.equal((await start(first, 'EE26-0001', 5, at('10:30'))).status, 409);
    assert.equal((await issue(second, 'EE26-0002')).status, 200);
    assert.equal((await check(second, 'EE26-0002')).status, 200);
    const clock = (await doctor('/clock')).data;
    assert.equal((await doctor('/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-05T00:30', expectedVersion: clock.version })).status, 200);
    assert.equal((await issue(third, 'EE26-0003')).status, 400);
    assert.equal((await start(second, 'EE26-0002', 4, '2026-12-05T00:29:00+02:00')).status, 409);
    assert.equal((await start(second, 'EE26-0002', 4, '2026-12-04T23:59:00+02:00')).status, 200, 'A start recorded for the previous day uses its actual date');
  } finally { await app.close(); }
});

test('API: blood products from order to transfusion, configuration and reset', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jamie = await app.as('demo-jaana');
    const input = { patientId: maya, encounterId: 'current', productId: 'rbc', units: 2, urgency: 'Urgent', attributes: [], neededAt: at('12:00'), operationId: null, indication: 'Hb 68 g/L with symptoms' };
    assert.equal((await jamie('/blood-orders', 'POST', input)).status, 403, 'Doctors order blood products');
    assert.equal((await alex('/blood-orders', 'POST', { ...input, units: 9 })).status, 400);
    let response = await alex('/blood-orders', 'POST', input);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    let order = recordOf(response, maya).bloodOrders[0];
    assert.equal(order.messages[0].type, 'OMB^O27');
    assert.equal(order.patient.bloodType, 'O+');
    // an order placed before the group was known crossmatches against the group known now.
    assert.equal((await alex(`/patients/${maya}/details/bloodType`, 'PUT', { value: 'Unknown' })).status, 200);
    const early = recordOf(await alex('/blood-orders', 'POST', input), maya).bloodOrders.at(-1);
    assert.equal(early.patient.bloodType, 'Unknown');
    assert.equal((await alex(`/patients/${maya}/details/bloodType`, 'PUT', { value: 'O+' })).status, 200);
    // the blood bank (laboratory) crossmatches and issues units; the ward nurse no longer does.
    const lab = await app.as('demo-anneli'), bank = (route, body) => lab(route, 'POST', body, 'laboratory');
    const crossmatch = { unitNumber: 'EE26-0009-1', group: 'O+', expiry: '2026-12-20', result: 'Compatible', expectedVersion: 1 };
    assert.equal((await jamie(`/blood-orders/${early.id}/crossmatch`, 'POST', crossmatch)).status, 403, 'the nurse does not crossmatch');
    assert.equal((await lab(`/blood-orders/${early.id}/check`, 'POST', { unitNumber: 'EE26-0009-1', wristband: maya, secondCheckerId: null, expectedVersion: 1 }, 'laboratory')).status, 403, 'the laboratory does not do the bedside check');
    const late = await bank(`/blood-orders/${early.id}/crossmatch`, crossmatch);
    assert.equal(late.status, 200, JSON.stringify(late.data));
    assert.equal((await alex(`/blood-orders/${early.id}/cancel`, 'POST', { reason: 'Test order', expectedVersion: 2 })).status, 200);
    const action = (name, body) => { const route = `/blood-orders/${order.id}/${name}`, input = { ...body, expectedVersion: order.version || 1 }; return ['crossmatch', 'issue'].includes(name) ? bank(route, input) : jamie(route, 'POST', input); };
    const refresh = result => { assert.equal(result.status, 200, JSON.stringify(result.data)); order = recordOf(result, maya).bloodOrders[0]; return order; };

    const result = await action('crossmatch', { unitNumber: 'EE26-0001-1', group: 'A+', expiry: '2026-12-20', result: 'Compatible' });
    assert.deepEqual([result.status, result.data.code], [409, 'blood_mismatch'], 'An A unit is refused for an O patient');
    refresh(await action('crossmatch', { unitNumber: 'EE26-0001-1', group: 'O+', expiry: '2026-12-20', result: 'Compatible' }));
    refresh(await action('crossmatch', { unitNumber: 'EE26-0001-2', group: 'O-', expiry: '2026-12-20', result: 'Compatible' }));
    assert.equal(order.status, 'Ready');
    refresh(await action('issue', { unitNumbers: ['EE26-0001-1', 'EE26-0001-2'], time: at('09:50'), receivedById: 'demo-jaana' }));
    assert.equal((await jamie(`/blood-orders/${order.id}/start`, 'POST', { unitNumber: 'EE26-0001-1', time: at('10:00'), vitals: { temperature: 36.8, heartRate: 80, systolic: 120 }, expectedVersion: 1 })).status, 409, 'Stale version');
    assert.equal((await action('start', { unitNumber: 'EE26-0001-1', time: at('10:00'), vitals: { temperature: 36.8, heartRate: 80, systolic: 120 } })).status, 409, 'Bedside check first');

    const check = await action('check', { unitNumber: 'EE26-0001-1', wristband: leo, secondCheckerId: 'demo-jaana', secondPassword: demoPassword });
    assert.equal(check.status, 409);
    assert.equal(check.data.code, 'blood_mismatch');
    refresh(await action('check', { unitNumber: 'EE26-0001-1', wristband: maya, secondCheckerId: 'demo-andres', secondPassword: demoPassword }));
    refresh(await action('start', { unitNumber: 'EE26-0001-1', time: at('10:00'), vitals: { temperature: 36.8, heartRate: 80, systolic: 120 } }));
    assert.equal(order.status, 'In progress');
    assert.equal((await action('cancel', { reason: 'Not needed' })).status, 403, 'Nurses do not cancel');
    refresh(await action('finish', { unitNumber: 'EE26-0001-1', time: at('10:20'), volume: 280, vitals: { temperature: 37.1, heartRate: 84, systolic: 118 } }));
    refresh(await action('return', { unitNumber: 'EE26-0001-2', reason: 'Hb 92 g/L after one unit' }));
    assert.equal(order.status, 'Completed');
    assert.deepEqual(order.unitsIssued.map(unit => unit.status), ['Transfused', 'Returned']);
    assert.deepEqual(order.messages.map(message => message.type), ['OMB^O27', 'BPS^O29', 'BPS^O29', 'BPS^O29', 'BTS^O31', 'BTS^O31']);

    // Configuration with version checks, kept on reset; entries cleared.
    response = await alex('/workspace');
    const versions = response.data.medication.config.versions;
    assert.equal((await jamie('/medication/config/formulary', 'POST', { items: { paracetamol: { restricted: false, inStock: false, instructions: 'Give with water.' } }, expectedVersion: versions.formulary })).status, 403);
    response = await alex('/medication/config/formulary', 'POST', { items: { paracetamol: { restricted: false, inStock: false, instructions: 'Give with water.' } }, expectedVersion: versions.formulary });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal((await alex('/medication/config/formulary', 'POST', { items: {}, expectedVersion: versions.formulary })).status, 409, 'Version check');
    assert.equal((await alex('/medication/config/chart', 'POST', { departmentId: 'medicine', settings: { view: 'day', order: 'start', group: false }, expectedVersion: versions.chart })).status, 200);
    response = await alex('/medications', 'POST', { patientId: leo, drugId: 'paracetamol', dose: '1 g', route: 'Oral', frequency: 'Every 6 hours', indication: 'Pain' });
    assert.equal(recordOf(response, leo).medications.find(item => item.drugId === 'paracetamol').supply.status, 'Ordered', 'Out of ward stock: ordered from the pharmacy');
    assert.equal((await alex('/reset', 'POST', { reason: 'Test reset' })).status, 200);
    response = await alex('/workspace');
    assert.equal(response.data.medication.config.formulary.paracetamol.inStock, false, 'Configuration survives a reset');
    assert.equal(response.data.medication.config.chart.medicine.view, 'day');
    assert.equal(recordOf(response, maya).bloodOrders.length, 0, 'Blood orders are cleared');
  } finally { await app.close(); }
});

test('a hospital stop carries into the going-home list, and a typed dose survives a route change when allowed', () => {
  const home = { id: 'h1', drugId: 'amlodipine', name: 'Amlodipine', status: 'Taking' };
  const stopped = { id: 'm1', drugId: 'amlodipine', name: 'Amlodipine', status: 'Stopped', stopReason: 'Low blood pressure' };
  assert.equal(hospitalStop({ medications: [stopped] }, home)?.stopReason, 'Low blood pressure');
  assert.equal(hospitalStop({ medications: [stopped, { ...stopped, id: 'm2', status: 'Active' }] }, home), null, 'A current hospital prescription keeps the home entry');
  const morphine = formulary.find(drug => drug.id === 'morphine'), product = route => morphine.products.find(item => item.route === route);
  assert.equal(doseAllowed(product('Oral'), '7.5 mg'), true);
  assert.equal(doseAllowed(product('IV infusion'), '5 mg'), false);
});

test('emergency blood: uncrossmatched units start with optional checks that completion then requires; open orders need confirming', async () => {
  const chart = { ...patientRecords.find(item => item.patient.id === maya) };
  assert.match(groupScreenWarning({ ...chart, patient: { ...chart.patient, bloodType: 'Unknown' } }), /unknown/);
  assert.equal(groupScreenWarning(chart, [{ patientId: maya, status: 'Released', groupScreen: { bloodGroup: 'O+' }, releasedAt: new Date(Date.parse(demoNow) - 7200000).toISOString() }]), null);
  const stale = { status: 'Ordered', orderedAt: '2026-12-01T08:00:00.000Z', neededAt: '2026-12-01T10:00:00.000Z', unitsIssued: [] };
  assert.deepEqual([bloodOrderStale(stale, demoNow), bloodOrderStale({ ...stale, confirmed: { at: at('09:00') } }, demoNow)], [true, false]);
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli');
    const minutesAgo = minutes => new Date(Date.parse(demoNow) - minutes * 60000).toISOString();
    let order = recordOf(await doctor('/blood-orders', 'POST', { patientId: maya, encounterId: 'current', productId: 'rbc', units: 2, urgency: 'Emergency', attributes: [], neededAt: minutesAgo(-10), operationId: null, indication: 'Haemorrhagic shock' }), maya).bloodOrders.at(-1);
    const call = (caller, name, body, role) => caller(`/blood-orders/${order.id}/${name}`, 'POST', { ...body, expectedVersion: order.version || 1 }, role);
    const refresh = response => { assert.equal(response.status, 200, JSON.stringify(response.data)); order = recordOf(response, maya).bloodOrders.find(item => item.id === order.id); return order; };
    const unit = number => order.unitsIssued.find(item => item.number === number);
    for (const number of ['EE27-0095001', 'EE27-0095002']) refresh(await call(lab, 'emergency-release', { unitNumber: number, group: 'O-', expiry: '2026-12-20', time: minutesAgo(5), receivedById: 'demo-jaana' }, 'laboratory'));
    const start = { unitNumber: 'EE27-0095001', time: minutesAgo(3) };
    assert.equal((await call(nurse, 'emergency', { ...start, wristband: 'DEMO-2070' })).status, 409, 'a wrong wristband is refused');
    assert.equal((await call(nurse, 'emergency', { ...start, secondCheckerId: 'demo-jaana', secondPassword: demoPassword })).status, 400, 'not your own second check');
    assert.equal((await call(nurse, 'emergency', { ...start, secondCheckerId: 'demo-andres', secondPassword: 'wrong' })).status, 409, 'the checker’s password is verified');
    refresh(await call(nurse, 'emergency', { ...start, wristband: maya.toLowerCase(), secondCheckerId: 'demo-andres', secondPassword: demoPassword }));
    assert.deepEqual([unit('EE27-0095001').status, unit('EE27-0095001').check?.secondBy, unit('EE27-0095001').check?.wristband], ['Transfusing', 'Andres Mägi', maya]);
    refresh(await call(nurse, 'complete', { unitNumber: 'EE27-0095001', time: minutesAgo(1), volume: 280 }));
    assert.deepEqual([unit('EE27-0095001').status, unit('EE27-0095001').incomplete, unit('EE27-0095001').check.late], ['Transfused', false, undefined]);
    // Started without the check: completion still requires it.
    refresh(await call(nurse, 'emergency', { unitNumber: 'EE27-0095002', time: minutesAgo(2), wristband: maya }));
    assert.equal((await call(nurse, 'complete', { unitNumber: 'EE27-0095002', time: minutesAgo(1), volume: 280 })).status, 409);
    refresh(await call(nurse, 'complete', { unitNumber: 'EE27-0095002', wristband: maya, secondCheckerId: 'demo-andres', secondPassword: demoPassword, time: minutesAgo(1), volume: 280 }));
    assert.equal(unit('EE27-0095002').check.late, true);
    // The prescriber, not the nurse, confirms that an open order is still needed.
    const routine = recordOf(await doctor('/blood-orders', 'POST', { patientId: maya, encounterId: 'current', productId: 'rbc', units: 1, urgency: 'Routine', attributes: [], neededAt: at('12:00'), operationId: null, indication: 'Hb 68 g/L' }), maya).bloodOrders.at(-1);
    assert.equal((await nurse(`/blood-orders/${routine.id}/confirm`, 'POST', { expectedVersion: 1 })).status, 403);
    const confirmed = await doctor(`/blood-orders/${routine.id}/confirm`, 'POST', { expectedVersion: 1 });
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
    assert.equal(recordOf(confirmed, maya).bloodOrders.find(item => item.id === routine.id).confirmed.by, 'Andres Mägi');
  } finally { await app.close(); }
});
