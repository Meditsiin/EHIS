// A visitor without an Estonian personal code: a paper prescription instead of an e-prescription, and the registration
// desk records the EHIC. All data is fictional.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { emergencyPatients } from '../ehr/emergency.js';

const leo = 'DEMO-2051';
const recordOf = (data, id) => data.records.find(item => item.patient.id === id);

test('a patient without a personal code gets a paper prescription; the registrar records the EHIC', async () => {
  const app = await fixture();
  try {
    const mari = await app.as('demo-mari'), andres = await app.as('demo-andres'), jaana = await app.as('demo-jaana');
    const registrar = await app.as('demo-registrar'), clerk = await app.as('demo-billing');
    let response = await mari('/emergency/arrivals', 'POST', { unknown: { name: 'Foreign visitor, about 60', sex: 'Male', age: 60 }, expected: false, arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Chest pain after a fall', flags: [] });
    assert.equal(response.status, 200, response.data.error);
    const id = emergencyPatients(response.data.records)[0].record.patient.id;

    const prescribe = (call, patientId, extra) => call('/medication/e-prescriptions', 'POST', { patientId, prescription: { drugId: 'telmisartan', dose: '20 mg', route: 'Oral', frequency: 'Once daily' }, options: { diagnosisCode: 'I10', quantity: 1 }, ...extra });
    assert.equal((await prescribe(mari, id)).status, 409, 'No e-prescription without a personal code');
    assert.equal((await prescribe(andres, leo, { paper: true })).status, 409, 'A coded patient gets an e-prescription');
    assert.equal((await prescribe(jaana, leo, { paper: true })).status, 403, 'Not a prescriber');
    response = await prescribe(mari, id, { paper: true });
    assert.equal(response.status, 200, response.data.error);
    const rx = recordOf(response.data, id).ePrescriptions.at(-1);
    assert.deepEqual([rx.paper, rx.status, rx.discount], [true, 'Printed (paper)', 0]);

    const ehic = [{ kind: 'EHIC', insurer: 'Kela', policy: '80246-DEMO-0042', validUntil: '2027-12-31' }];
    assert.equal((await registrar(`/patients/${id}/details/otherInsurance`, 'PUT', { value: ehic })).status, 200);
    assert.equal((await registrar(`/patients/${id}/details/otherInsurance`, 'PUT', { value: [{ ...ehic[0], kind: 'Gold card' }] })).status, 400);
    assert.equal((await clerk(`/patients/${id}/details/otherInsurance`, 'PUT', { value: ehic })).status, 403);
    assert.equal((await registrar(`/patients/${id}/details/weightKg`, 'PUT', { value: 80 })).status, 403);
    // A next of kin needs a chosen relationship.
    assert.equal((await registrar(`/patients/${id}/details/contact`, 'PUT', { value: { nextOfKin: { name: 'Aino Virtanen', relation: '', phone: '+000 5551 7420' } } })).status, 400);
    assert.deepEqual((await registrar(`/workspace?patient=${id}`)).data.records[0].patient.otherInsurance, ehic, 'Refused edits wrote nothing');
  } finally { await app.close(); }
});
