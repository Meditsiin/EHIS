import test from 'node:test';
import assert from 'node:assert/strict';
import { startEhr } from '../scripts/clinical-review/harness.mjs';
import { demoNow, setDemoNow, doseSchedule, plannedDoses } from '../ehr/model.js';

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
