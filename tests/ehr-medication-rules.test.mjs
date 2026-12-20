import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { demoNow, draftPrescription, patientRecords, checkAdministration } from '../ehr/model.js';

const maya = 'DEMO-2048';

test('paracetamol 1 g is allowed from 50 kg and doses are documented only while their prescription was active', () => {
  const record = { ...patientRecords[0], patient: { ...patientRecords[0].patient, weightKg: 62, allergies: [], allergyDetails: [] }, medications: [] };
  assert.equal(draftPrescription({ drugId: 'paracetamol', route: 'IV', dose: '1 g', frequency: 'Every 6 hours', indication: 'Pain' }, record).dose, '1 g');
  const replaced = { status: 'Replaced', start: '2026-12-04T08:00:00Z', end: '2026-12-07T06:00:00Z' };
  assert.doesNotThrow(() => checkAdministration(replaced, '2026-12-06T06:10:00Z'), 'a dose given before the change can still be documented');
  assert.throws(() => checkAdministration(replaced, '2026-12-07T06:10:00Z'), /Stopped by/);
  assert.throws(() => checkAdministration({ ...replaced, status: 'Stopped' }, '2026-12-06T06:10:00Z'), /Stopped by/);
});

test('a doctor withholds and resumes a home medicine, and a measured weight becomes the dosing weight', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const home = data => data.records.find(item => item.patient.id === maya).homeMedications;
    let response = await doctor('/home-medications', 'POST', { patientId: maya, drugId: 'apixaban', route: 'Oral', dose: '5 mg', frequency: 'Twice daily', indication: 'Atrial fibrillation', source: 'Patient' });
    assert.equal(response.status, 200);
    const id = home(response.data).find(item => item.drugId === 'apixaban').id;
    assert.equal((await nurse(`/home-medications/${id}/hold`, 'POST', { expectedVersion: 1, reason: 'Surgery' })).status, 403, 'nurses do not decide to withhold');
    response = await doctor(`/home-medications/${id}/hold`, 'POST', { expectedVersion: 1, reason: 'Hip surgery tomorrow' });
    assert.deepEqual([home(response.data).find(item => item.id === id).status, home(response.data).find(item => item.id === id).hold.reason], ['Taking', 'Hip surgery tomorrow']);
    assert.equal((await doctor(`/home-medications/${id}/hold`, 'POST', { expectedVersion: 2, reason: 'Again' })).status, 409);
    response = await doctor(`/home-medications/${id}/resume`, 'POST', { expectedVersion: 2 });
    assert.equal(home(response.data).find(item => item.id === id).hold, undefined);
    response = await nurse('/vitals', 'POST', { patientId: maya, round: null, time: demoNow, values: { weight: 64 } });
    assert.equal(response.data.records.find(item => item.patient.id === maya).patient.weightKg, 64);
  } finally { await app.close(); }
});
