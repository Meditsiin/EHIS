// Fixes from the ED and admission simulation: ward handover on admission from the ED, and partial allergy reaction dates.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { emergencyPatients } from '../ehr/emergency.js';
import { caseDetailValue } from '../ehr/patient-case.js';

const arrival = { unknown: { name: 'Unknown man, about 70', sex: 'Male', age: 70 }, expected: false, arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Fall at home', flags: [] };
const recordOf = (data, id) => data.records.find(item => item.patient.id === id);

test('an ED admission hands over to the receiving nurse, who then sees the patient on the ward; cancelling the transfer undoes it', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-mari'), wardNurse = await app.as('demo-jaana');
    let response = await doctor('/emergency/arrivals', 'POST', arrival);
    const entry = emergencyPatients(response.data.records)[0], id = entry.record.patient.id, route = `/emergency/${id}/${entry.encounter.id}/depart`;
    const admit = { expectedVersion: entry.visit.version, disposition: 'Admitted to ward', ward: 'Ward 4B', bed: null, reason: 'Hip fracture', responsibleUserId: 'demo-mari', wristband: id };
    assert.equal((await doctor(route, 'POST', { ...admit, receivingNurseId: 'demo-eleri' })).status, 400, 'the receiving nurse must be a nurse');
    response = await doctor(route, 'POST', { ...admit, receivingNurseId: 'demo-jaana', handoverNote: 'Analgesia given 10:00; nil by mouth.' });
    assert.equal(response.status, 200, response.data.error);
    const visit = recordOf(response.data, id).emergency.find(item => item.encounterId === entry.encounter.id);
    assert.equal(visit.transfer.receivingNurse, 'Jaana Ilves');
    assert.equal(visit.transfer.handoverNote, 'Analgesia given 10:00; nil by mouth.');
    assert.match(visit.log.at(-1).detail, /Jaana Ilves · Analgesia given/);
    assert.deepEqual(response.data.assignments.find(item => item.patientId === id).staffIds, ['demo-mari', 'demo-jaana']);
    // The ward nurse reads the chart, so the patient list and the ward plan agree on the ward place.
    const seen = recordOf((await wardNurse()).data, id);
    assert.ok(!seen.restricted);
    assert.deepEqual(seen.patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: null });
    response = await doctor(`/emergency/${id}/${entry.encounter.id}/cancel-transfer`, 'POST', { expectedVersion: visit.version, reason: 'Wrong ward' });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.assignments.find(item => item.patientId === id)?.staffIds ?? [], [], 'the assignment made with the admission is undone');
  } finally { await app.close(); }
});

// SIM12 1N2: the bed chosen in the ED departure is the ward bed, and the ward's nursing team takes the patient.
test('an ED admission to a chosen bed places the patient there and gives them to the ward nursing team', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-mari');
    let response = await doctor('/emergency/arrivals', 'POST', arrival);
    const entry = emergencyPatients(response.data.records)[0], id = entry.record.patient.id;
    response = await doctor(`/emergency/${id}/${entry.encounter.id}/depart`, 'POST', { expectedVersion: entry.visit.version, disposition: 'Admitted to ward', ward: 'Ward 4B', bed: '11', reason: 'Febrile neutropenia', responsibleUserId: 'demo-mari', wristband: id });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(recordOf(response.data, id).patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: '11' });
    const care = response.data.assignments.find(item => item.patientId === id);
    assert.deepEqual([care.teamIds, care.staffIds], [['TEAM-4B-NURSING'], ['demo-mari']]);
  } finally { await app.close(); }
});

test('an allergy reaction date may be a year, a month or a full date, never in the future', () => {
  const row = onset => ({ allergen: 'Penicillin', reaction: 'Rash', severity: 'Mild', certainty: 'Suspected', onset });
  for (const onset of ['2019', '2019-05', '2019-05-12', null]) assert.equal(caseDetailValue('allergyDetails', [row(onset)])[0].onset, onset);
  for (const onset of ['2019-13', '2019-02-30', '19', '1899', '2019-5', '2999', '12.05.2019']) assert.throws(() => caseDetailValue('allergyDetails', [row(onset)]), /reaction date|Reaction date/, onset);
});
