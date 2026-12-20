// Theatre to intensive care: assisting surgeons, the ED-admission rule for leaving theatre, the intensive care profile,
// combined operation notes, extubation and the bedside monitor's consciousness and oxygen. All data is fictional.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { staff } from '../ehr/care-teams.js';
import { emergencyPatients } from '../ehr/emergency.js';
import { needsAccessReason } from '../ehr/access-log.js';
import { seedConfig, seedOperations, blankCase, draftPlan, operationConflicts, monitorSets } from '../ehr/or-icu.js';

const recordOf = (data, id) => data.records.find(item => item.patient.id === id);
const plan = { theatreId: 'OR3', start: '2026-12-04T08:00:00.000Z', surgeonId: 'demo-mart', anaesthetistId: 'demo-liis', nurseId: null, nurseName: '', equipmentIds: [] };

test('only the named theatre nurse with documentation rights has the active case relationship', () => {
  const nurse = staff.find(person => person.id === 'demo-or-nurse'), chart = { patient: { id: 'P1' }, encounters: [] };
  const needsReason = (overrides = {}, who = nurse) => needsAccessReason(who, chart, {
    orIcu: { operations: [{ ...plan, patientId: 'P1', status: 'Requested', nurseId: nurse.id, ...overrides }] },
    tasks: [], assignments: [], teams: [],
  });
  for (const status of ['Requested', 'Approved', 'Scheduled', 'In progress']) assert.equal(needsReason({ status }), false, status);
  for (const status of ['Completed', 'Cancelled']) assert.equal(needsReason({ status }), true, status);
  assert.equal(needsReason({ patientId: 'P2' }), true);
  assert.equal(needsReason({ nurseId: null, nurseName: nurse.name }), true);
  assert.equal(needsReason({ nurseId: 'demo-jaana' }), true);
  assert.equal(needsReason({}, { ...nurse, permissions: [] }), true);
  assert.equal(needsReason({}, { ...nurse, role: 'doctor' }), true);
});

test('assisting surgeons are validated, checked for conflicts and read the chart while the case is open; the monitor takes ACVPU from RASS', () => {
  const people = { config: seedConfig, people: staff };
  assert.deepEqual(draftPlan({ ...plan, assistantIds: ['demo-siim'] }, people).assistantIds, ['demo-siim']);
  for (const assistantIds of [['demo-jaana'], ['demo-mart'], ['demo-siim', 'demo-siim']]) assert.throws(() => draftPlan({ ...plan, assistantIds }, people), /assisting surgeons/, JSON.stringify(assistantIds));
  const op = { id: 'A', patientId: 'P1', priority: 'Emergency', status: 'Scheduled', minutes: 60, cleaning: 10, ...plan, assistantIds: ['demo-siim'] };
  const other = { ...op, id: 'B', patientId: 'P2', theatreId: 'OR1', surgeonId: 'demo-siim', assistantIds: [], anaesthetistId: null };
  assert.ok(operationConflicts(op, { operations: [op, other], ...people }).some(item => item.params.name === 'Siim Pärn'), 'booked in another room at the same time');
  const siim = staff.find(person => person.id === 'demo-siim'), chart = { patient: { id: 'P1' }, encounters: [] };
  const context = (status, assistantIds = ['demo-siim']) => ({ orIcu: { operations: [{ ...op, status, assistantIds }] }, tasks: [], assignments: [], teams: [] });
  assert.deepEqual([needsAccessReason(siim, chart, context('In progress')), needsAccessReason(siim, chart, context('Completed')), needsAccessReason(siim, chart, context('Scheduled', []))], [false, true, true]);

  const at = '2026-12-04T09:30:00.000Z', base = { patient: { id: 'P1' }, vitals: [] }, latest = record => monitorSets(record, at).at(-1).values;
  const rass = (total, time = '2026-12-04T09:00:00.000Z') => ({ scoreId: 'rass', total, at: time, status: 'Recorded' });
  const vented = { ...base, specialties: [{ kind: 'respiratorySupport', status: 'Active', values: { mode: 'Invasive mechanical ventilation' } }] };
  assert.deepEqual([latest(base).oxygen, latest(base).consciousness, latest(vented).oxygen], [false, 'A', true]);
  assert.deepEqual([-4, -2, -5].map(total => latest({ ...base, scores: [rass(total)] }).consciousness), ['P', 'V', 'U']);
  assert.equal(latest({ ...base, scores: [rass(-4, '2026-12-04T07:00:00.000Z'), rass(0)] }).consciousness, 'A', 'the latest RASS counts');
});

test('API: from theatre to ICU after the ED admission, combined operation notes, extubation and back to the ward', async () => {
  const app = await fixture();
  try {
    const mari = await app.as('demo-mari'), mart = await app.as('demo-mart'), siim = await app.as('demo-siim'), jaana = await app.as('demo-jaana');
    let response = await mari('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown man, about 40', sex: 'Male', age: 40 }, expected: false, arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Bus crash, abdominal injury', flags: [] });
    const entry = emergencyPatients(response.data.records)[0], id = entry.record.patient.id;
    const insert = op => { const db = new PostgresDatabase(app.databasePath); try { db.prepare('INSERT INTO operations (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(op.id, JSON.stringify(op)); } finally { db.close(); } };
    const op = { ...blankCase(), ...structuredClone(seedOperations[1]), id: 'OP-TRAUMA-SPLEEN', patientId: id, encounterId: entry.encounter.id, priority: 'Emergency', urgency: 'Immediate', serviceId: 'trauma-splenectomy', label: 'Laparotomy with splenectomy', ncsp: 'JMA10', hif: '7131', minutes: 120, cleaning: 30, ...plan, status: 'Scheduled', preparation: {}, version: 1 };
    const call = (user, action, body) => user(`/operations/${op.id}/${action}`, 'POST', body);
    insert(op);

    // The second surgeon reaches the chart once named on the plan.
    assert.equal((await siim(`/patients/${id}/chart`)).status, 403, 'not on the case yet');
    assert.equal((await call(mari, 'plan', { ...plan, assistantIds: ['demo-jaana'], expectedVersion: 1 })).status, 400);
    assert.equal((await call(mari, 'plan', { ...plan, assistantIds: ['demo-siim'], expectedVersion: 1 })).status, 200);
    assert.equal((await siim(`/patients/${id}/chart`)).status, 200);

    // Still on the emergency board: leaving theatre for ICU needs the ED admission first.
    insert({ ...(await mari('/workspace')).data.orIcu.operations.find(item => item.id === op.id), status: 'In progress', version: 10 });
    response = await call(mari, 'event', { key: 'out-room', destination: 'icu', expectedVersion: 10 });
    assert.equal(response.status, 409);
    assert.match(response.data.error, /Admit the patient from the emergency department first/);
    assert.equal((await call(mari, 'event', { key: 'out-room', destination: 'ward', expectedVersion: 10 })).status, 400, 'recovery room or intensive care');
    response = await mari(`/emergency/${id}/${entry.encounter.id}/depart`, 'POST', { expectedVersion: entry.visit.version, disposition: 'Admitted to ward', ward: 'Ward 4B', bed: null, reason: 'Splenic injury', responsibleUserId: 'demo-mari', wristband: id });
    assert.equal(response.status, 200, response.data.error);
    response = await call(mari, 'event', { key: 'out-room', destination: 'icu', expectedVersion: 10 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual((({ location, careProfile }) => [location.ward, careProfile])(recordOf(response.data, id).patient), ['ICU', 'Intensive care']);
    assert.equal((await call(mari, 'event', { key: 'recovery-arrival', expectedVersion: 11 })).status, 409);
    assert.equal((await call(mari, 'event', { key: 'recovery-discharge', destination: 'ward', expectedVersion: 11 })).status, 409);
    assert.equal(recordOf((await mari('/workspace')).data, id).patient.location.ward, 'ICU');
    assert.ok((await mari(`/patients/${id}/history`)).data.history.some(item => item.entityType === 'careProfile' && item.after === 'Intensive care'), 'the profile change is audited');

    // Each surgeon signs an own note with own codes, the second after the first; both are coded for billing.
    const fixation = { primary: 'NEJ29', secondary: [], description: 'Pelvic external fixator.', sign: true };
    assert.equal((await call(siim, 'surgeon-note', { ...fixation, expectedVersion: 11 })).status, 409, 'after the first note is signed');
    assert.equal((await call(mart, 'note', { primary: 'JMA10', secondary: [], description: 'Splenectomy.', fields: {}, sign: true, expectedVersion: 11 })).status, 200);
    assert.equal((await call(jaana, 'surgeon-note', { ...fixation, expectedVersion: 12 })).status, 403, 'surgeons only');
    assert.equal((await call(siim, 'surgeon-note', { ...fixation, sign: false, expectedVersion: 12 })).status, 200);
    assert.equal((await call(siim, 'surgeon-note', { ...fixation, description: 'Stale second note', expectedVersion: 12 })).status, 409, 'A parallel session cannot sign over a draft');
    response = await call(siim, 'surgeon-note', { ...fixation, expectedVersion: 13 });
    assert.equal(response.status, 200, response.data.error);
    assert.equal((await call(siim, 'surgeon-note', { ...fixation, expectedVersion: 14 })).status, 409, 'locked once signed');
    response = await call(mart, 'complete', { override: 'Emergency without capacity', expectedVersion: response.data.orIcu.operations.find(item => item.id === op.id).version });
    assert.equal(response.status, 200, response.data.error);
    assert.ok(['7131', '7132'].every(code => response.data.orIcu.operations.find(item => item.id === op.id).services.some(item => item.code === code)));
    assert.deepEqual(recordOf(response.data, id).events.find(event => event.operationId === op.id && event.type === 'procedure').procedureCodes, ['JMA10', 'NEJ29']);

    // Removing the endotracheal tube ends invasive ventilation; leaving ICU returns the profile to general care.
    const admission = recordOf((await mari('/workspace')).data, id).encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    assert.equal((await mari('/specialties', 'POST', { patientId: id, encounterId: admission.id, kind: 'respiratorySupport', values: { changedAt: '2026-12-04T09:30:00+02:00', mode: 'Invasive mechanical ventilation', ventilatorMode: 'VCV', tidalVolume: 500, setRate: 16, peep: 8, fio2: 45 } })).status, 200);
    const tube = (await mari(`/nursing/patients/${id}/devices`, 'POST', { typeId: 'ett', site: 'Oral', insertedAt: '2026-12-04T09:00:00+02:00', checkHours: 8, checklist: [true, true, true] })).data.nursing.entries.at(-1);
    response = await mari(`/nursing/entries/${tube.id}/remove`, 'POST', { reason: 'No longer needed', time: '2026-12-04T10:00:00+02:00', expectedVersion: tube.version });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual((({ status, stopReason }) => [status, stopReason])(recordOf(response.data, id).specialties.find(item => item.kind === 'respiratorySupport')), ['Stopped', 'Extubated']);
    response = await mari(`/patients/${id}/encounters/${admission.id}/transfer`, 'POST', { ward: 'Ward 4B', bed: null, reason: 'Stable after extubation' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, id).patient.careProfile, 'General care');
    assert.equal((await jaana(`/icu/${id}/tiss`, 'POST', { date: '2026-12-04', items: ['t1-1'] })).status, 409, 'no intensive care entries after leaving ICU');

    // A real Recovery stay may have been ended by an ADT transfer before the case was updated.
    const recoveryCase = { ...op, id: 'OP-RECOVERY-INTERVENING-MOVE', encounterId: admission.id, status: 'In progress', events: [] };
    insert(recoveryCase);
    const recoveryEvent = body => mari(`/operations/${recoveryCase.id}/event`, 'POST', body);
    response = await recoveryEvent({ key: 'recovery-arrival', expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, id).patient.location.ward, 'Recovery');
    response = await mari(`/patients/${id}/encounters/${admission.id}/transfer`, 'POST', { ward: 'Ward 4B', bed: null, reason: 'Moved from recovery by the ward team' });
    assert.equal(response.status, 200, response.data.error);
    response = await recoveryEvent({ key: 'recovery-discharge', destination: 'icu', expectedVersion: 2 });
    assert.equal(response.status, 409, 'A stale Recovery discharge must not record a different destination');
    assert.match(response.data.error, /moved meanwhile/);
  } finally { await app.close(); }
});
