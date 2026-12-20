import test from 'node:test';
import assert from 'node:assert/strict';
import { startEhr } from '../scripts/clinical-review/harness.mjs';
import { demoNow, setDemoNow, doseSchedule, draftPrescription, onceStatus, patientRecords, plannedDoses, repeatDue, tallinnDate, updateDose } from '../ehr/model.js';
import { fhirMedicationBundle } from '../ehr/medication-chart.js';

test('one-time prescription completes after administration and reopens when removed', async () => {
  const ehr = await startEhr();
  try {
    const doctor = ehr.client('demo-andres'), nurse = ehr.client('demo-jaana');
    const patientId = 'DEMO-2048';
    const record = response => response.data.records.find(item => item.patient.id === patientId);
    const order = { patientId, drugId: 'paracetamol', dose: '1 g', route: 'Oral', frequency: 'Once' };
    const invalid = await doctor('/medications', 'POST', { ...order, times: ['08:00'] });
    assert.equal(invalid.status, 400);
    let response = await doctor('/medications', 'POST', order);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    let patient = record(response);
    const medication = patient.medications.find(item => item.drugId === 'paracetamol' && item.frequency === 'Once');
    assert.ok(medication);
    const schedule = doseSchedule(patient, '2026-12-04', 7).find(item => item.medication.id === medication.id).doses;
    assert.equal(schedule.length, 1);
    assert.equal(schedule[0].id, `${medication.id}@2026-12-04T10:30`);
    assert.equal(doseSchedule(patient, '2026-12-05', 1).find(item => item.medication.id === medication.id).doses.length, 0);
    const dose = { patientId, medicationId: medication.id, doseId: schedule[0].id };
    response = await nurse('/doses', 'POST', { ...dose, action: 'given', time: '2026-12-04T10:30:00+02:00', wristband: patientId });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    patient = record(response);
    assert.equal(patient.medications.find(item => item.id === medication.id).status, 'Completed');
    assert.equal(patient.doseRecords.find(item => item.id === dose.doseId).action, 'given');
    response = await nurse('/doses', 'POST', { ...dose, action: 'planned', reason: 'Recorded in error' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    patient = record(response);
    assert.equal(patient.medications.find(item => item.id === medication.id).status, 'Active');
    assert.equal(patient.doseRecords.some(item => item.id === dose.doseId), false);
  } finally {
    await ehr.close();
  }
});

test('future one-time doses occur once and missed doses remain unrecorded overnight', () => {
  const originalNow = demoNow;
  const medication = { id: 'once', frequency: 'Once', status: 'Active', start: '2026-12-05T14:15:30+02:00' };
  try {
    assert.deepEqual(plannedDoses(medication, '2026-12-04', 7).map(dose => dose.id), ['once@2026-12-05T14:15']);
    assert.equal(plannedDoses(medication, '2026-12-06', 1).length, 0);
    setDemoNow('2026-12-06T10:30:00+02:00');
    const record = { patient: { location: { setting: 'Outpatient' } }, medications: [medication], doseRecords: [] };
    const dose = doseSchedule(record, '2026-12-05', 1)[0].doses[0];
    assert.equal(dose.status, 'Not recorded');
    assert.equal(dose.record, null);
  } finally {
    setDemoNow(originalNow);
  }
});

test('one-time doses: a repeat rule, a retrospective start within the stay and expiry 24 hours after the planned time', () => {
  const base = patientRecords.find(item => item.patient.id === 'DEMO-2048');
  const record = (medications = [], patch = {}) => ({ ...base, patient: { ...base.patient, allergies: [], allergyDetails: [], ...patch }, medications, doseRecords: [], infusionEvents: [], homeMedications: [] });
  const at = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();
  const hours = h => new Date(Date.parse(demoNow) + h * 3600000).toISOString();
  // A repeat rule allows a set number of repeats after an interval and counts towards the daily amount.
  const rule = { count: 1, afterMinutes: 10, criterion: 'pain score above 6' };
  const draft = draftPrescription({ drugId: 'paracetamol', route: 'IV', dose: '1 g', frequency: 'Once', repeat: rule }, record());
  assert.deepEqual([draft.repeat, draft.dailyMg], [rule, 2000]);
  assert.throws(() => draftPrescription({ drugId: 'paracetamol', route: 'IV', dose: '1 g', frequency: 'Every 6 hours', repeat: rule }, record()), /one-time dose only/);
  const once = { id: 'RX-ONCE', ...draft, start: at('09:00'), status: 'Active', authorId: 'demo-andres' };
  let chart = record([once], { location: { setting: 'Outpatient' } });
  assert.throws(() => updateDose(chart, { medicationId: 'RX-ONCE', action: 'given', time: at('09:15') }), /first dose before a repeat/);
  chart = { ...chart, doseRecords: [updateDose(chart, { medicationId: 'RX-ONCE', doseId: 'RX-ONCE@2026-12-04T09:00', action: 'given', time: at('09:00') })] };
  assert.deepEqual(repeatDue(chart, once), { left: 1, from: at('09:10') });
  assert.throws(() => updateDose(chart, { medicationId: 'RX-ONCE', action: 'given', time: at('09:05') }), /no sooner than 10 minutes/);
  chart = { ...chart, doseRecords: [...chart.doseRecords, updateDose(chart, { medicationId: 'RX-ONCE', action: 'given', time: at('09:12') })] };
  assert.throws(() => updateDose(chart, { medicationId: 'RX-ONCE', action: 'given', time: at('09:30') }), /All repeats/);
  // A dose already given is ordered at its real time, up to 24 hours back within the stay; regular doses start now.
  const txa = { drugId: 'tranexamic-acid', route: 'IV', dose: '1 g', frequency: 'Once' };
  assert.equal(draftPrescription({ ...txa, startAt: hours(-6) }, record()).startAt, hours(-6));
  assert.throws(() => draftPrescription({ ...txa, startAt: hours(-30) }, record()), /up to 24 hours back/);
  assert.throws(() => draftPrescription({ ...txa, startAt: hours(-6) }, record([], { location: { setting: 'Inpatient' }, admission: hours(-2) })), /up to 24 hours back/);
  assert.throws(() => draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours', startAt: hours(-3) }, record()), /cannot start in the past/);
  // An order expires 24 hours after its (moved) time; a late dose needs a reason and completes it.
  const order = { id: 'TEST', drugId: 'paracetamol', dose: '500 mg', route: 'Oral', frequency: 'Once', status: 'Active', start: hours(-25) };
  const doseId = plannedDoses(order, tallinnDate(order.start), 1)[0].id;
  const moved = { medicationId: order.id, action: 'rescheduled', id: doseId, time: hours(-23) };
  assert.deepEqual([onceStatus(order, [moved]), onceStatus(order, [moved], hours(1)), onceStatus(order, [])], ['Active', 'Expired', 'Expired']);
  const expired = record([{ ...order, status: 'Expired' }]);
  assert.equal(fhirMedicationBundle(expired).entry[0].resource.status, 'cancelled');
  const late = { medicationId: order.id, doseId, action: 'given', time: order.start };
  assert.throws(() => updateDose(expired, late), /late entry reason/);
  const given = updateDose(expired, { ...late, reason: 'Delayed documentation' });
  assert.equal(onceStatus(order, [given]), 'Completed');
  assert.equal(onceStatus({ ...order, repeat: { count: 1 } }, [given]), 'Active');
});
