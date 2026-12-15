// Usability simulation fixes: transfer within the hospital (ward, bed, responsible doctor), choosing a bed without
// drag and drop, and continuous kidney replacement therapy with dialysis catheters.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeEncounter } from '../ehr/adt.js';
import { getWardBeds, renderWardWorkspace } from '../ehr/wards.js';
import { checkValues, kinds } from '../ehr/specialties.js';
import { deviceType } from '../ehr/nursing.js';
import { translate } from '../ehr/i18n.js';

const recordOf = (data, id) => data.records.find(item => item.patient.id === id);
const freeBed = (data, wardId) => getWardBeds(wardId, data.records, data.bedStatuses).find(bed => !bed.patient && bed.status === 'Available').label.replace('Bed ', '');

test('an inpatient moves to the ICU and back in the same admission; the responsible doctor changes with it', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    let response = await doctor('/patients', 'POST', { name: 'Jaan Tamm', personalCode: '38001085718', contact: { address: null, phone: null, email: null, nextOfKin: null } });
    const id = response.data.records.at(-1).patient.id;
    response = await doctor(`/patients/${id}/encounters`, 'POST', { type: 'Inpatient', ward: 'Ward 4A', bed: freeBed(response.data, '4a'), reason: 'Sepsis', responsibleUserId: 'demo-andres' });
    assert.equal(response.status, 200, response.data.error);
    const admission = activeEncounter(recordOf(response.data, id), 'Inpatient'), transfer = `/patients/${id}/encounters/${admission.id}/transfer`;
    const icuBed = freeBed(response.data, 'icu');

    response = await doctor(transfer, 'POST', { ward: 'ICU', bed: icuBed, responsibleUserId: 'demo-liis', reason: 'Septic shock' });
    assert.equal(response.status, 200, response.data.error);
    let record = recordOf(response.data, id), stay = record.encounters.find(item => item.id === admission.id);
    assert.deepEqual(record.patient.location, { setting: 'Inpatient', ward: 'ICU', bed: icuBed });
    assert.equal(stay.status, 'Active', 'The admission stays open');
    assert.equal(stay.location, 'Anaesthesia and intensive care · ICU');
    assert.deepEqual([stay.responsibleUserId, record.patient.clinician], ['demo-liis', 'Liis Saar']);
    assert.ok(record.events.some(event => event.label === 'Transferred' && event.detail === `ICU · Bed ${icuBed}`), 'The move is in the transfer history');

    // Nurses move the patient but do not change the doctor.
    assert.equal((await nurse(`/patients/${id}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    response = await nurse(transfer, 'POST', { ward: 'Ward 4A', bed: null, responsibleUserId: 'demo-andres', reason: 'Stable' });
    assert.equal(response.status, 403);
    assert.match(response.data.error, /responsible doctor/);
    response = await nurse(transfer, 'POST', { ward: 'Ward 4A', bed: null, reason: 'Stable' });
    assert.equal(response.status, 200, response.data.error);
    record = recordOf(response.data, id);
    assert.deepEqual(record.patient.location, { setting: 'Inpatient', ward: 'Ward 4A', bed: null });
    assert.equal(record.patient.clinician, 'Liis Saar');

    // Only the doctor changes; nothing changed is refused.
    response = await doctor(transfer, 'POST', { ward: 'Ward 4A', bed: null, responsibleUserId: 'demo-andres', reason: 'Back to medicine' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, id).patient.clinician, 'Andres Mägi');
    assert.equal((await doctor(transfer, 'POST', { ward: 'Ward 4A', bed: null, reason: 'Nothing' })).status, 400);
    const history = (await doctor(`/patients/${id}/history`)).data.history;
    assert.equal(history.filter(item => item.action === 'encounter.transferred').length, 3, 'Each transfer is audited');
    assert.notEqual(translate('et', 'Transfer within hospital'), 'Transfer within hospital');

    // The patient awaiting a bed on Ward 4A gets a keyboard "Choose bed" action on the ward list.
    const html = renderWardWorkspace({ records: response.data.records, departmentId: 'medicine', wardId: '4a', mode: 'list', h: value => String(value ?? ''), bedStatuses: response.data.bedStatuses, user: { id: 'demo-jaana', role: 'nurse', wardId: '4a' } });
    assert.match(html, new RegExp(`data-bed-choose="4a\\|${id}"`));
  } finally {
    await app.close();
  }
});

test('SIM14 4I3/4O3: a transfer can be back-dated within limits and a stale dialog is refused', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    let response = await doctor('/patients', 'POST', { name: 'Kai Kask', personalCode: '38001085718', contact: { address: null, phone: null, email: null, nextOfKin: null } });
    const id = response.data.records.at(-1).patient.id, now = Date.parse(response.data.now), hours = n => new Date(now - n * 3600000).toISOString();
    response = await doctor(`/patients/${id}/encounters`, 'POST', { type: 'Inpatient', ward: 'Ward 4A', bed: null, reason: 'Sepsis', responsibleUserId: 'demo-andres', start: hours(3) });
    assert.equal(response.status, 200, response.data.error);
    const admission = activeEncounter(recordOf(response.data, id), 'Inpatient'), transfer = `/patients/${id}/encounters/${admission.id}/transfer`;
    const icuBed = freeBed(response.data, 'icu'), body = { ward: 'ICU', bed: icuBed, reason: 'Septic shock', previousWard: 'Ward 4A', previousBed: null };
    for (const at of [hours(4), new Date(now + 3600000).toISOString(), 'yesterday']) assert.equal((await doctor(transfer, 'POST', { ...body, at })).status, 400, `Refused: ${at}`);
    response = await doctor(transfer, 'POST', { ...body, at: hours(1) });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(Date.parse(recordOf(response.data, id).events.find(event => event.label === 'Transferred').time), now - 3600000, 'The event carries the transfer time');
    // A second dialog opened before this move would move the patient from where they no longer are.
    response = await doctor(transfer, 'POST', { ...body, ward: 'Ward 4A', bed: null });
    assert.equal(response.status, 409);
    assert.match(response.data.error, /moved meanwhile/);
    assert.equal((await doctor(transfer, 'POST', { ward: 'Ward 4A', bed: null, reason: 'Back', previousWard: 'ICU', previousBed: icuBed, at: hours(2) })).status, 400, 'Not before the previous move');
  } finally {
    await app.close();
  }
});

test('kidney replacement therapy records CRRT; dialysis catheters are devices and session accesses', () => {
  const values = checkValues('kidneyReplacement', { plan: 'Haemodialysis', responsibleId: 'demo-andres', dialysisStart: '2026-12-01', dialysisMethod: 'CRRT (CVVHDF)', crrtDose: 25, crrtFluidRemoval: 100, crrtAnticoagulation: 'Citrate', crrtAccess: 'Non-tunnelled dialysis catheter' }, { record: { patient: { id: 'P1' }, specialties: [], observations: [] }, now: '2026-12-09T10:00:00+02:00' });
  assert.deepEqual([values.dialysisMethod, values.crrtDose, values.crrtAnticoagulation], ['CRRT (CVVHDF)', 25, 'Citrate']);
  assert.throws(() => checkValues('kidneyReplacement', { plan: 'Haemodialysis', responsibleId: 'demo-andres', crrtAnticoagulation: 'Warfarin' }, { record: { patient: { id: 'P1' }, specialties: [], observations: [] }, now: '2026-12-09T10:00:00+02:00' }));
  assert.equal(deviceType('dialysis-nt').label, 'Non-tunnelled dialysis catheter');
  assert.equal(deviceType('dialysis-t').label, 'Tunnelled dialysis catheter');
  assert.ok(kinds.dialysisSession.fields.find(field => field.key === 'access').options.includes('Tunnelled dialysis catheter'));
  for (const key of ['CRRT (CVVHDF)', 'CRRT anticoagulation', 'Citrate', 'Non-tunnelled dialysis catheter']) assert.notEqual(translate('et', key), key);
});

test('the current stay is the default encounter; taking over and the receiving nurse join the care team', async () => {
  // A clinic visit left open does not take over from the admission or emergency visit (N11).
  const encounters = [{ id: 'V', type: 'Outpatient', status: 'Active' }, { id: 'E', type: 'Emergency', status: 'Active' }];
  assert.equal(activeEncounter({ encounters }).id, 'E');
  assert.equal(activeEncounter({ encounters: [...encounters, { id: 'A', type: 'Inpatient', status: 'Active' }] }).id, 'A');
  assert.equal(activeEncounter({ encounters }, 'Outpatient').id, 'V');

  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), resident = await app.as('demo-rasmus');
    let response = await doctor('/patients', 'POST', { name: 'Mari Tamm', personalCode: '48001085719', contact: { address: null, phone: null, email: null, nextOfKin: null } });
    const id = response.data.records.at(-1).patient.id;
    response = await doctor(`/patients/${id}/encounters`, 'POST', { type: 'Inpatient', ward: 'Ward 4A', bed: null, reason: 'Sepsis', responsibleUserId: 'demo-andres' });
    const admission = activeEncounter(recordOf(response.data, id), 'Inpatient'), transfer = `/patients/${id}/encounters/${admission.id}/transfer`;
    // The receiving nurse alone is a change: she joins the care team.
    response = await doctor(transfer, 'POST', { ward: 'Ward 4A', bed: null, nurseId: 'demo-jaana', reason: 'Handover' });
    assert.equal(response.status, 200, response.data.error);
    assert.ok(response.data.assignments.find(item => item.patientId === id).staffIds.includes('demo-jaana'));
    // Take over responsibility: the resident becomes the responsible doctor and joins the team in place of the previous one.
    assert.equal((await resident(`/patients/${id}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    response = await resident(transfer, 'POST', { ward: 'Ward 4A', bed: null, responsibleUserId: 'demo-rasmus', reason: 'Took over responsibility' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, id).encounters.find(item => item.id === admission.id).responsibleUserId, 'demo-rasmus');
    assert.deepEqual(response.data.assignments.find(item => item.patientId === id).staffIds.toSorted(), ['demo-jaana', 'demo-rasmus']);
  } finally {
    await app.close();
  }
});
