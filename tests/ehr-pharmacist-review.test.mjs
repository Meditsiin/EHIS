// Pharmacist reviews: a doctor's request, recommendations to a prescriber, reading, forwarding and answering them.
import { fixture } from './ehr-fixture.mjs';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

const maya = 'DEMO-2048';
const ofMaya = response => response.data.records.find(item => item.patient.id === maya);
let app;
before(async () => { app = await fixture(); });
after(async () => { await app?.close(); });

test('API: a doctor requests a pharmacist review; a review or an intervention completes only that request', async () => {
  const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), pharmacist = await app.as('demo-apteek');
  assert.equal((await nurse('/medication/review-requests', 'POST', { patientId: maya })).status, 403);
  assert.equal((await doctor('/medication/review-requests', 'POST', { patientId: maya, medicationId: 'nope' })).status, 400);
  let response = await doctor('/medication/review-requests', 'POST', { patientId: maya, message: 'Vancomycin dosing on haemodialysis?' });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal((await pharmacist(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
  const task = (await pharmacist('/workspace')).data.tasks.find(item => item.assignedTo === 'demo-apteek' && item.label === 'Pharmacist review requested');
  assert.match(task.body, /Vancomycin dosing on haemodialysis\? · Andres Mägi/);
  response = await pharmacist('/medication/reviews', 'POST', { patientId: maya, assignedTo: 'demo-andres', message: 'Give vancomycin after dialysis, by levels.' });
  assert.equal(response.status, 200);
  assert.equal(response.data.tasks.find(item => item.id === task.id).status, 'done', 'sending the review completes the request');
  // Two requests about one medicine: an intervention answers the selected one and waits for the prescriber.
  const medicationId = 'med-amlodipine';
  for (const message of ['Dose at night?', 'Interaction with diltiazem?']) assert.equal((await doctor('/medication/review-requests', 'POST', { patientId: maya, medicationId, message })).status, 200);
  const [first, second] = (await pharmacist('/workspace')).data.tasks.filter(item => item.requestId && item.assignedTo === 'demo-apteek' && item.status === 'open');
  const path = `/medications/${medicationId}/intervene`, body = { message: 'Take it in the evening.', requestId: first.requestId };
  assert.equal((await pharmacist(path, 'POST', { ...body, requestId: 'PRR-unknown' })).status, 409);
  response = await pharmacist(path, 'POST', body);
  assert.equal(response.status, 200);
  const done = response.data.tasks.find(item => item.id === first.id);
  assert.deepEqual([done.status, response.data.tasks.find(item => item.id === second.id).status], ['done', 'open']);
  const intervention = ofMaya(response).pharmacyInterventions.find(row => row.id === done.interventionId);
  assert.deepEqual([intervention.status, intervention.requestId], ['Pending', first.requestId]);
  assert.equal((await pharmacist(path, 'POST', body)).status, 409, 'a request is answered once');
});

test('API: a pharmacist recommendation reaches a prescriber, is marked read once and is forwarded and answered', async () => {
  const pharmacist = await app.as('demo-apteek'), doctor = await app.as('demo-andres'), other = await app.as('demo-siim'), nurse = await app.as('demo-jaana'), stranger = await app.as('demo-mari');
  const body = { patientId: maya, assignedTo: 'demo-andres', type: 'Monitoring or level', message: 'Paracetamol: cap at 3 g a day (age, weight).' };
  assert.equal((await nurse('/medication/reviews', 'POST', body)).status, 403);
  assert.equal((await pharmacist(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
  assert.equal((await pharmacist('/medication/reviews', 'POST', { ...body, assignedTo: 'demo-jaana' })).status, 400, 'the addressee is a prescriber');
  let response = await pharmacist('/medication/reviews', 'POST', body);
  assert.equal(response.status, 200, JSON.stringify(response.data));
  const review = ofMaya(response).pharmacyInterventions.at(-1);
  assert.deepEqual([review.kind, review.status], ['Monitoring or level', 'Pending']);
  assert.equal(response.data.tasks.find(task => task.id === review.taskId).assignedTo, 'demo-andres');
  // Opening it marks it read once, only for the addressee with chart access, and is audited once.
  const url = `/medication/interventions/${review.id}/read`;
  const current = async () => ofMaya(await doctor('/workspace')).pharmacyInterventions.find(item => item.id === review.id);
  assert.equal((await pharmacist(url, 'POST', { patientId: maya })).status, 403, 'the sender opening it does not mark it read');
  assert.equal((await stranger(url, 'POST', { patientId: maya })).status, 403, 'no chart access');
  assert.equal((await doctor(url, 'POST', { patientId: 'DEMO-2051' })).status, 409, 'it belongs to the named patient');
  assert.equal((await doctor(url, 'POST', { patientId: maya })).status, 200);
  const read = await current();
  assert.deepEqual([read.readBy, Boolean(read.readAt), read.status], ['Andres Mägi', true, 'Pending'], 'reading is not answering');
  assert.equal((await doctor(url, 'POST', { patientId: maya })).status, 200);
  assert.deepEqual(await current(), read, 'a second opening keeps the first');
  assert.equal((await doctor(`/patients/${maya}/history`)).data.history.filter(item => item.action === 'medication.interventionRead').length, 1);
  // Forwarded to another doctor, who answers it; each task closes in turn.
  assert.equal((await doctor(`/medication/interventions/${review.id}`, 'POST', { decision: 'Forwarded', reason: 'Infection team leads', assignedTo: 'demo-andres' })).status, 400, 'to another doctor');
  response = await doctor(`/medication/interventions/${review.id}`, 'POST', { decision: 'Forwarded', reason: 'Infection team leads', assignedTo: 'demo-siim' });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data.tasks.find(task => task.id === review.taskId).status, 'done');
  assert.equal(response.data.tasks.find(task => task.id === review.taskId + '-1').assignedTo, 'demo-siim');
  response = await other(`/medication/interventions/${review.id}`, 'POST', { decision: 'Accepted', reason: 'Dose capped' });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(ofMaya(response).pharmacyInterventions.find(item => item.id === review.id).status, 'Accepted');
});
