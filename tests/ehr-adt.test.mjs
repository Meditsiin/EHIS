import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { getWardBeds } from '../ehr/wards.js';
import { transportOrigin } from '../ehr/discharge.js';
import { parsePersonalCode, ageOn, activeEncounter, chartEncounterId, encounterRows, canRecordDischarge } from '../ehr/adt.js';
import { patientRecords } from '../ehr/model.js';
import { demoPassword, openSecurity } from '../server/ehr-security.mjs';
import { serviceRows } from '../ehr/billing.js';
import { seedAdminConfig } from '../ehr/admin.js';
import { caseDuration } from '../ehr/patient-case.js';
import { emergencyPatients } from '../ehr/emergency.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051';
const newCode = '38001085718', otherCode = '49403136526';
const contact = { address: 'Proovi 1, Tallinn', phone: '+000 5550 0999', email: 'jaan@example.invalid', nextOfKin: { name: 'Mari Tamm', relation: 'Sibling', phone: null } };

test('encounter-scoped views exclude previous and unassigned records', () => {
  const current = { encounterId: 'current' }, previous = { encounterId: 'previous' }, unassigned = { encounterId: null };
  const rows = [current, previous, unassigned];
  assert.deepEqual(encounterRows(rows, 'current'), [current]);
  assert.deepEqual(encounterRows(rows, 'previous'), [previous]);
  assert.equal(encounterRows(rows, 'all'), rows);
});

async function fixture(seed) {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-adt-'));
  const databasePath = path.join(directory, 'ehr');
  if (seed) {
    createEhrApi({ databasePath }).close();
    const db = new PostgresDatabase(databasePath);
    openSecurity(db, databasePath);
    try { seed(db); } finally { db.close(); }
  }
  const api = createEhrApi({ databasePath });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  // One client per signed-in demo user.
  async function as(userId = 'demo-andres') {
    let cookie;
    const request = async (route = '/workspace', method = 'GET', body) => {
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return { status: response.status, data: await response.json() };
    };
    await request('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
    if (userId !== 'demo-andres') await request('/session', 'POST', { userId, password: demoPassword });
    return request;
  }
  return {
    as,
    async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); },
  };
}
const recordOf = (data, id) => data.records.find(item => item.patient.id === id);
const admitBody = (bed, ward = 'Ward 4B') => ({ type: 'Inpatient', ward, bed, reason: 'Community-acquired pneumonia', responsibleUserId: 'demo-andres' });
const revision = async (request, patientId, action) => (await request(`/patients/${patientId}/history`)).data.history.find(item => item.action === action);

test('an inpatient can await a bed, plan its requirements and receive a bed later from a nurse', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as(), nurse = await app.as('demo-jaana');
    let response = await doctor('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact });
    const id = response.data.records.at(-1).patient.id, before = response.data.bedStatuses;
    response = await doctor(`/patients/${id}/encounters`, 'POST', admitBody(undefined));
    assert.equal(response.status, 200, response.data.error);
    let record = recordOf(response.data, id);
    const encounter = activeEncounter(record, 'Inpatient');
    assert.deepEqual(record.patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: null });
    assert.deepEqual(response.data.bedStatuses, before, 'Pre-registration does not consume or dirty a bed');
    assert.ok(!getWardBeds('4b', response.data.records).some(bed => bed.patient?.id === id));
    const plan = profile => nurse(`/patients/${id}/bed-plan`, 'PUT', { encounterId: encounter.id, profile, plannedDischarge: null });
    assert.equal((await plan('Monitored bed')).status, 200, 'A required profile can be planned before a bed is available');
    const place = (bed, ward = 'Ward 4B') => nurse(`/patients/${id}/details/location`, 'PUT', { value: { setting: 'Inpatient', ward, bed } });
    assert.equal((await place('12')).status, 409, 'An occupied bed remains unavailable');
    assert.equal((await place('16')).status, 409, 'A closed bed remains unavailable');
    assert.equal((await place('11')).status, 409, 'The planned profile is enforced when a bed is allocated');
    response = await place('1', 'ICU');
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(recordOf(response.data, id).patient.location, { setting: 'Inpatient', ward: 'ICU', bed: '1' });
    assert.equal(recordOf(response.data, id).patient.careProfile, 'General care', 'Bed allocation does not change the clinical care profile');
    response = await place(null);
    assert.equal(response.status, 200, response.data.error);
    assert.equal((await plan(null)).status, 200);
    response = await place('11');
    assert.equal(response.status, 200, response.data.error);
    const allocation = await revision(doctor, id, 'location.updated');
    assert.equal(allocation.before.bed, null);
    response = await doctor(`/revisions/${allocation.id}/revert`, 'POST', {});
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, id).patient.location.bed, null);
    await place('11');
    const earlier = await revision(doctor, id, 'location.updated');
    await place('21', 'Ward 4A');
    assert.equal((await doctor(`/revisions/${earlier.id}/revert`, 'POST', {})).status, 409, 'A stale allocation cannot undo a later transfer');
  } finally { await app.close(); }
});

test('a bedless inpatient can be discharged and reopened without cleaning a nonexistent bed', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as();
    const registered = await doctor('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact });
    const id = registered.data.records.at(-1).patient.id;
    let response = await doctor(`/patients/${id}/encounters`, 'POST', admitBody(null));
    const encounter = activeEncounter(recordOf(response.data, id), 'Inpatient'), before = response.data.bedStatuses;
    const discharge = () => doctor(`/patients/${id}/encounters/${encounter.id}/discharge`, 'POST', { destination: 'Home', confirmWarnings: true });
    response = await discharge();
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.bedStatuses, before);
    assert.deepEqual(recordOf(response.data, id).patient.location, { setting: 'Not in care' });
    const closed = await revision(doctor, id, 'encounter.discharged');
    response = await doctor(`/revisions/${closed.id}/revert`, 'POST', {});
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(recordOf(response.data, id).patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: null });
    assert.deepEqual(response.data.bedStatuses, before);
    await discharge();
    const second = await revision(doctor, id, 'encounter.discharged');
    await doctor(`/patients/${id}/encounters`, 'POST', admitBody(null, 'Ward 4A'));
    assert.equal((await doctor(`/revisions/${second.id}/revert`, 'POST', {})).status, 409, 'A later admission prevents reopening the earlier one');
  } finally { await app.close(); }
});

test('personal identification codes are checksum-validated and encode birth date and sex', () => {
  for (const { patient } of patientRecords) {
    // The temporary-case exercise needs an existing identified record the registration form can match.
    assert.deepEqual(parsePersonalCode(patient.personalCode), patient.id === 'DEMO-2070' ? { dob: patient.dob, sex: patient.sex } : null, patient.id);
  }
  assert.deepEqual(parsePersonalCode(newCode), { dob: '1980-01-08', sex: 'Male' });
  assert.deepEqual(parsePersonalCode(otherCode), { dob: '1994-03-13', sex: 'Female' });
  assert.equal(parsePersonalCode('38001085719'), null, 'Wrong check digit');
  assert.equal(parsePersonalCode('38002305718'), null, 'No 30 February');
  assert.equal(parsePersonalCode('62701010000'), null, 'Born after the demo date');
  for (const bad of ['3800108571', '98001085718', 'abc', null]) assert.equal(parsePersonalCode(bad), null);
  assert.equal(ageOn('1980-01-08'), 46);
  assert.equal(ageOn('1980-12-05'), 45, 'Birthday not yet reached');
});

test('registration validates identity, refuses duplicates and follows role rules', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    assert.equal((await alex('/patients', 'POST', { name: 'Jaan Tamm', personalCode: '38001085719', contact })).status, 400, 'Checksum is validated');
    assert.equal((await alex('/patients', 'POST', { name: '', personalCode: newCode, contact })).status, 400);
    assert.equal((await alex('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact: { ...contact, email: 'invalid@address' } })).status, 400);
    const duplicate = await alex('/patients', 'POST', { name: 'Maya Again', personalCode: '99000002048', contact });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.data.patientId, maya, 'The existing record is offered instead');
    const student = await app.as('demo-kai');
    assert.equal((await student('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact })).status, 403, 'Students read');
    const nurse = await app.as('demo-jaana');
    const saved = await nurse('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact });
    assert.equal(saved.status, 200);
    const record = saved.data.records.at(-1);
    assert.match(record.patient.id, /^REG-\d{6}$/);
    assert.deepEqual([record.patient.name, record.patient.dob, record.patient.sex, record.patient.age, record.patient.initials, record.patient.location], ['Jaan Tamm', '1980-01-08', 'Male', 46, 'JT', { setting: 'Not in care' }]);
    assert.deepEqual(record.patient.contact, contact);
    assert.deepEqual(record.encounters, []);
    assert.equal(chartEncounterId(record), 'all');
    assert.equal((await nurse('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact })).status, 409, 'A registered code is a duplicate too');
    assert.equal((await nurse(`/patients/${record.patient.id}/history`)).data.history[0].action, 'patient.registered');
    assert.equal((await alex(`/patients/${record.patient.id}/history`)).status, 403, 'Others read the new chart after giving a reason');
  } finally { await app.close(); }
});

test('an unknown patient gets a temporary identity and is identified on the same record', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    assert.equal((await alex('/patients', 'POST', { unknown: true, name: 'Unknown man, about 40', sex: 'Male', age: 140 })).status, 400);
    const saved = await alex('/patients', 'POST', { unknown: true, name: 'Unknown man, about 40', sex: 'Male', age: 40 });
    assert.equal(saved.status, 200);
    const unknown = saved.data.records.at(-1).patient;
    assert.deepEqual([unknown.personalCode, unknown.name, unknown.age, unknown.dob, unknown.unknown], ['TEMP-0001', 'Unknown man, about 40', 40, null, true]);
    const identify = body => alex(`/patients/${unknown.id}/identify`, 'POST', body);
    assert.equal((await identify({ name: 'Maya Bennett', personalCode: '99000002048' })).status, 409, 'An existing code is refused; merging is out of scope');
    assert.equal((await alex(`/patients/${maya}/identify`, 'POST', { name: 'X', personalCode: newCode })).status, 409, 'Only temporary identities are identified');
    const identified = await identify({ name: 'Jaan Tamm', personalCode: newCode });
    assert.equal(identified.status, 200);
    const patient = recordOf(identified.data, unknown.id).patient;
    assert.deepEqual([patient.name, patient.personalCode, patient.dob, patient.age, patient.temporaryCode, patient.unknown], ['Jaan Tamm', newCode, '1980-01-08', 46, 'TEMP-0001', undefined]);
    assert.equal((await identify({ name: 'Jaan Tamm', personalCode: otherCode })).status, 409, 'Identification happens once');
  } finally { await app.close(); }
});

test('a foreign patient registers with an identity document and gets an Estonian code later', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    const body = { name: 'John Smith', documentType: 'Passport', documentNumber: 'p1234567', country: 'gb', nationality: 'GB', dob: '1975-05-05', sex: 'Male', contact };
    assert.equal((await nurse('/patients', 'POST', { ...body, dob: '2030-01-01' })).status, 400, 'No birth date in the future');
    assert.equal((await nurse('/patients', 'POST', { ...body, country: 'Britain' })).status, 400);
    const saved = await nurse('/patients', 'POST', body);
    assert.equal(saved.status, 200);
    const patient = saved.data.records.at(-1).patient;
    assert.deepEqual([patient.personalCode, patient.identityDocument, patient.nationality, patient.dob, patient.age, patient.unknown], ['P1234567', { type: 'Passport', number: 'P1234567', country: 'GB' }, 'GB', '1975-05-05', 51, undefined]);
    assert.equal((await nurse('/patients', 'POST', body)).status, 409, 'The same document is a duplicate');
    const identified = await nurse(`/patients/${patient.id}/identify`, 'POST', { name: 'John Smith', personalCode: newCode });
    assert.equal(identified.status, 200);
    assert.deepEqual([recordOf(identified.data, patient.id).patient.personalCode, recordOf(identified.data, patient.id).patient.identityDocument.number], [newCode, 'P1234567']);
  } finally { await app.close(); }
});

test('a possible duplicate is marked by a nurse and merged or corrected by an administrator', async () => {
  const app = await fixture();
  try {
    const alex = await app.as(), nurse = await app.as('demo-jaana');
    const make = async name => (await nurse('/patients', 'POST', { name, personalCode: name === 'Maia Bennet' ? newCode : otherCode, contact })).data.records.at(-1).patient.id;
    const wrong = await make('Maia Bennet'), other = await make('Mari Vale');
    assert.equal((await nurse(`/patients/${maya}/duplicate`, 'POST', { duplicateOf: wrong, reason: 'x' })).status, 409, 'A seeded record is not the duplicate');
    assert.equal((await nurse(`/patients/${wrong}/duplicate`, 'POST', { duplicateOf: wrong, reason: 'x' })).status, 400);
    const marked = await nurse(`/patients/${wrong}/duplicate`, 'POST', { duplicateOf: maya, reason: 'Entered with a wrong personal code' });
    assert.equal(marked.status, 200);
    assert.equal(recordOf(marked.data, wrong).patient.possibleDuplicate.of, maya);
    assert.equal((await nurse(`/patients/${wrong}/merge`, 'POST', { targetId: maya })).status, 403, 'Only administrators merge duplicates');
    await alex(`/patients/${wrong}/access`, 'POST', { reason: { kind: 'treatment' } });
    await alex(`/patients/${other}/access`, 'POST', { reason: { kind: 'treatment' } });
    const merged = await alex(`/patients/${wrong}/merge`, 'POST', { targetId: maya });
    assert.equal(merged.status, 200, JSON.stringify(merged.data));
    assert.ok(!recordOf(merged.data, wrong), 'The duplicate is no longer listed');
    assert.equal(recordOf(merged.data, maya).patient.location.ward, 'Ward 4B', 'The correct record keeps its location');
    assert.equal((await nurse(`/patients/${other}/correct-identity`, 'POST', { name: 'Mari Vale', personalCode: otherCode, reason: 'Typo' })).status, 403);
    const corrected = await alex(`/patients/${other}/correct-identity`, 'POST', { name: 'Mari Valge', personalCode: otherCode, reason: 'Name misspelt at registration' });
    assert.equal(corrected.status, 200);
    assert.equal(recordOf(corrected.data, other).patient.name, 'Mari Valge');
    assert.equal((await revision(alex, other, 'patient.corrected')).changeReason, 'Name misspelt at registration');
  } finally { await app.close(); }
});

test('admission takes a free, ready bed and allows one active inpatient encounter', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    const id = (await alex('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact })).data.records.at(-1).patient.id;
    const admit = (body, client = alex) => client(`/patients/${id}/encounters`, 'POST', body);
    assert.equal((await admit(admitBody('11'), await app.as('demo-jaana'))).status, 403, 'Nurses do not admit');
    assert.equal((await admit(admitBody('12'))).status, 409, "Maya's bed is occupied");
    for (const bed of ['13', '15', '16']) assert.equal((await admit(admitBody(bed))).status, 409, `Bed ${bed} is cleaning, reserved or closed`);
    assert.equal((await admit(admitBody('99'))).status, 400);
    assert.equal((await admit({ ...admitBody('11'), responsibleUserId: 'demo-jaana' })).status, 400, 'A nurse is not the responsible clinician');
    assert.equal((await admit({ ...admitBody('11'), reason: ' ' })).status, 400);
    const admitted = await admit(admitBody('11'));
    assert.equal(admitted.status, 200);
    const record = recordOf(admitted.data, id), encounter = activeEncounter(record, 'Inpatient');
    assert.deepEqual([encounter.type, encounter.status, encounter.location, encounter.responsibleUserId, encounter.end], ['Inpatient', 'Active', 'Internal medicine · Ward 4B', 'demo-andres', null]);
    assert.deepEqual(record.patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: '11' });
    assert.equal(record.patient.admission, encounter.start);
    assert.equal(getWardBeds('4b', admitted.data.records, admitted.data.bedStatuses).find(bed => bed.label === 'Bed 11').patient.id, id, 'The ward map shows the admission');
    assert.ok(record.events.some(event => event.label === 'Admitted' && event.encounterId === encounter.id));
    assert.equal((await admit(admitBody('21', 'Ward 4A'))).status, 409, 'A second active admission is refused');
    assert.equal((await alex(`/patients/${maya}/encounters`, 'POST', admitBody('21', 'Ward 4A'))).status, 409, 'Seeded admissions count too');
    const note = await alex('/notes', 'POST', { patientId: id, encounterId: encounter.id, kind: 'clinical', body: 'Admitted for observation.' });
    assert.equal(note.status, 200, 'Notes can be written on the new encounter');
    // A note can carry the time of the event it describes (up to 7 days back, not in the future).
    const noteAt = eventTime => alex('/notes', 'POST', { patientId: id, encounterId: encounter.id, kind: 'clinical', body: 'Resuscitation summary.', eventTime });
    assert.equal((await noteAt('2026-12-04T20:00:00.000Z')).status, 400);
    const retro = await noteAt('2026-12-04T07:00:00.000Z');
    assert.equal(recordOf(retro.data, id).notes.find(item => item.body === 'Resuscitation summary.')?.eventTime, '2026-12-04T07:00:00.000Z');
    const prescribed = await alex('/medications', 'POST', { patientId: id, drugId: 'omeprazole', dose: '20 mg', route: 'Oral', frequency: 'Once daily' });
    assert.equal(prescribed.status, 200, prescribed.data.error);
    assert.equal(recordOf(prescribed.data, id).medications.at(-1).encounterId, encounter.id, 'New prescriptions belong to the active encounter');
  } finally { await app.close(); }
});

test('a recorded death blocks new care until its discharge is reversed', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as();
    const death = await doctor(`/patients/${leo}/encounters/current/discharge`, 'POST', { destination: 'Deceased', confirmWarnings: true });
    assert.equal(death.status, 200);
    const inpatient = admitBody(null);
    assert.equal((await doctor(`/patients/${leo}/encounters`, 'POST', inpatient)).status, 409);
    const outpatient = { type: 'Outpatient', clinic: 'Internal medicine', room: 'Consultation 1', reason: 'Follow-up', responsibleUserId: 'demo-andres' };
    assert.equal((await doctor(`/patients/${leo}/encounters`, 'POST', outpatient)).status, 409);
    const emergency = await app.as('demo-mari');
    const arrival = { patientId: leo, expected: false, time: '2026-12-04T08:00:00Z', arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Test', flags: [] };
    assert.equal((await emergency('/emergency/arrivals', 'POST', arrival)).status, 409);
    const certificate = { patientId: leo, encounterId: 'current', kind: 'death-certificate', sections: { timeOfDeath: '04.12.2026 10:00', causeA: 'Cause', causeB: '', causeC: '', causeD: 'Underlying cause', otherConditions: '', manner: 'Natural' }, sign: true };
    assert.equal((await doctor('/discharge-documents', 'POST', certificate)).status, 200);
    const nurse = await app.as('demo-jaana');
    assert.equal((await nurse('/transports', 'POST', { patientId: leo, mode: 'Mortuary vehicle', from: 'Ward 4B', to: 'Mortuary', time: '2026-12-04T14:00:00+02:00' })).status, 200);
    const entry = await revision(doctor, leo, 'encounter.discharged');
    assert.equal((await doctor(`/revisions/${entry.id}/revert`, 'POST', {})).status, 200);
    assert.equal((await doctor(`/patients/${leo}/encounters`, 'POST', outpatient)).status, 200);
  } finally { await app.close(); }
});

test('death records the current hospice bed for transport and reversal restores the stay', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as();
    const moved = await doctor(`/patients/${leo}/details/location`, 'PUT', { value: { setting: 'Inpatient', ward: 'Hospice', bed: '1' } });
    assert.equal(moved.status, 200);
    const closed = await doctor(`/patients/${leo}/encounters/current/discharge`, 'POST', { destination: 'Deceased', confirmWarnings: true });
    assert.equal(closed.status, 200, JSON.stringify(closed.data));
    const record = recordOf(closed.data, leo), encounter = record.encounters.find(item => item.id === 'current');
    assert.equal(encounter.location, 'Internal medicine · Ward 4B');
    assert.deepEqual(encounter.dischargeLocation, { setting: 'Inpatient', ward: 'Hospice', bed: '1' });
    assert.match(transportOrigin(record), /Hospice.*1/);
    assert.equal(closed.data.bedStatuses['hospice-1'], 'Cleaning');
    const entry = await revision(doctor, leo, 'encounter.discharged');
    const reverted = await doctor(`/revisions/${entry.id}/revert`, 'POST', {});
    assert.equal(reverted.status, 200);
    const restored = recordOf(reverted.data, leo);
    assert.deepEqual(restored.patient.location, { setting: 'Inpatient', ward: 'Hospice', bed: '1' });
    assert.equal(restored.encounters.find(item => item.id === 'current').dischargeLocation, undefined);
    assert.equal(reverted.data.bedStatuses['hospice-1'], undefined);
    assert.equal(transportOrigin({ patient: { location: { setting: 'Not in care' } }, encounters: [{ dischargeDestination: 'Deceased', location: 'Legacy ward' }] }), 'Legacy ward');
  } finally { await app.close(); }
});

test('discharge checks time and warnings, frees the bed for cleaning and can be reversed', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    const discharge = body => alex(`/patients/${leo}/encounters/current/discharge`, 'POST', body);
    assert.equal((await (await app.as('demo-kai'))(`/patients/${leo}/encounters/current/discharge`, 'POST', { destination: 'Home', confirmWarnings: true })).status, 403);
    assert.equal((await discharge({ destination: 'Moon', confirmWarnings: true })).status, 400);
    assert.equal((await discharge({ destination: 'Home', time: '2026-12-05T10:00:00+02:00', confirmWarnings: true })).status, 400, 'Not in the future');
    assert.equal((await discharge({ destination: 'Home', time: '2026-11-26T10:00:00+02:00', confirmWarnings: true })).status, 400, 'Not before admission');
    const warned = await discharge({ destination: 'Home' });
    assert.equal(warned.status, 409);
    assert.equal(warned.data.code, 'discharge_warnings');
    assert.ok(warned.data.warnings.some(item => item.name === "Ringer's lactate"), 'Active prescriptions must be confirmed');
    const done = await discharge({ destination: 'Nursing care', time: '2026-12-04T09:00:00+02:00', confirmWarnings: true });
    assert.equal(done.status, 200);
    const record = recordOf(done.data, leo), encounter = record.encounters.find(item => item.id === 'current');
    assert.deepEqual([encounter.status, encounter.end, encounter.dischargeDestination, encounter.label], ['Completed', '2026-12-04T07:00:00.000Z', 'Nursing care', 'Hospital admission']);
    assert.deepEqual(record.patient.location, { setting: 'Not in care' });
    assert.equal(done.data.bedStatuses['4b-14'], 'Cleaning', 'The freed bed needs cleaning');
    assert.ok(record.events.some(event => event.label === 'Discharged' && event.detail === 'Nursing care'));
    assert.equal((await discharge({ destination: 'Home', confirmWarnings: true })).status, 409, 'Already discharged');
    assert.equal((await alex(`/patients/${maya}/encounters`, 'POST', admitBody('14'))).status, 409, 'Maya is still admitted');
    // Reversal reopens the stay and puts Leo back in his bed.
    const entry = await revision(alex, leo, 'encounter.discharged');
    assert.equal(entry.canRevert, true);
    const reverted = await alex(`/revisions/${entry.id}/revert`, 'POST', {});
    assert.equal(reverted.status, 200);
    assert.equal(recordOf(reverted.data, leo).encounters.find(item => item.id === 'current').status, 'Active');
    assert.deepEqual(recordOf(reverted.data, leo).patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: '14' });
    assert.equal(reverted.data.bedStatuses['4b-14'], undefined);
    // Once the bed is taken, the discharge can no longer be reversed.
    await discharge({ destination: 'Home', confirmWarnings: true });
    await alex('/beds/4b-14', 'PUT', { status: 'Available' });
    const id = (await alex('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact })).data.records.at(-1).patient.id;
    assert.equal((await alex(`/patients/${id}/encounters`, 'POST', admitBody('14'))).status, 200, 'The cleaned bed takes the next patient');
    assert.equal((await revision(alex, leo, 'encounter.discharged')).canRevert, false);
  } finally { await app.close(); }
});

test('an admitted patient gets an outpatient visit that keeps their bed and takes lab orders', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    const visitBody = { type: 'Outpatient', clinic: 'Cardiology', room: 'Echocardiography room', reason: 'Echocardiography', responsibleUserId: 'demo-andres' };
    const opened = await alex(`/patients/${maya}/encounters`, 'POST', visitBody);
    assert.equal(opened.status, 200, opened.data.error);
    const before = recordOf(opened.data, maya), visit = activeEncounter(before, 'Outpatient');
    assert.equal(activeEncounter(before, 'Inpatient').id, 'current', 'The admission stays open');
    assert.equal(before.patient.location.setting, 'Inpatient', 'The patient keeps the ward bed');
    assert.equal((await alex(`/patients/${maya}/encounters`, 'POST', visitBody)).status, 409, 'One active visit of a type');
    const order = body => alex('/orders', 'POST', { patientId: maya, timing: 'now', priority: 'routine', ...body });
    assert.equal((await order({ testIds: ['crp'], encounterId: 'nope' })).status, 400, 'Only an active encounter of the patient');
    const placed = await order({ testIds: ['crp'], encounterId: visit.id });
    assert.equal(placed.status, 200, placed.data.error);
    assert.equal(placed.data.orders.at(-1).encounterId, visit.id, 'The order belongs to the chosen visit');
    assert.equal((await order({ testIds: ['inr'] })).data.orders.at(-1).encounterId, 'current', 'Without a choice, the first active stay');
    assert.equal((await alex(`/orders/${placed.data.orders.at(-1).id}`, 'PUT', { patientId: maya, testIds: ['crp'], timing: 'now', priority: 'urgent', encounterId: 'current' })).status, 400, 'An edit keeps the encounter');
    // Finishing the visit asks nothing about the admission's medicines and leaves Maya in her bed.
    const finished = await alex(`/patients/${maya}/encounters/${visit.id}/discharge`, 'POST', { destination: 'Home' });
    assert.equal(finished.status, 200, finished.data.error);
    assert.deepEqual(recordOf(finished.data, maya).patient.location, before.patient.location);
  } finally { await app.close(); }
});

test('a lab order without a visit is linked when the specimen is taken, to an open stay or a lab-only visit', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    const id = (await alex('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact })).data.records.at(-1).patient.id;
    const order = (patientId, body) => alex('/orders', 'POST', { patientId, timing: 'tomorrow', priority: 'routine', ...body });
    const collect = (patientId, orderId) => alex('/staff', 'POST', { id: `order:${patientId}:${orderId}`, patientId, role: 'laboratory', status: 'Collected' });
    // Not in care: the order waits unlinked, and is not billed to an old visit.
    const waiting = (await order(id, { testIds: ['crp'] })).data.orders.at(-1);
    assert.equal(waiting.encounterId, null);
    const collected = await collect(id, waiting.id);
    assert.equal(collected.status, 200, collected.data.error);
    const record = recordOf(collected.data, id), labVisit = record.encounters.at(-1);
    assert.deepEqual([labVisit.label, labVisit.type, labVisit.status, labVisit.responsibleUserId, labVisit.labOnly], ['Laboratory visit', 'Outpatient', 'Completed', 'demo-andres', true]);
    assert.equal(collected.data.orders.find(item => item.id === waiting.id).encounterId, labVisit.id);
    assert.deepEqual(record.patient.location, { setting: 'Not in care' }, 'A lab visit does not place the patient');
    assert.deepEqual(serviceRows(record, labVisit.id, { config: seedAdminConfig, orders: collected.data.orders }).map(row => row.kind), ['Lab test'], 'The test is billed, without a visit fee');
    // Admitted: an order left unlinked on purpose joins the stay open at collection.
    const later = (await order(maya, { testIds: ['inr'], encounterId: null })).data.orders.at(-1);
    assert.equal(later.encounterId, null);
    assert.equal((await collect(maya, later.id)).data.orders.find(item => item.id === later.id).encounterId, 'current');
  } finally { await app.close(); }
});

test('a day care case shows its hours and continues as an inpatient stay in the same case', async () => {
  const start = '2026-12-04T05:30:00.000Z';
  assert.deepEqual(caseDuration({ patient: {}, encounters: [{ id: 'D1', status: 'Active', type: 'Outpatient', label: 'Day hospital', start }] }, null, '2026-12-04T08:45:00.000Z'), { unit: 'hours', value: 3, encounterId: 'D1' });
  assert.equal(caseDuration({ patient: {}, encounters: [{ id: 'V1', status: 'Active', type: 'Outpatient', label: 'Outpatient visit', start }] }, null), null);
  const app = await fixture();
  try {
    const alex = await app.as();
    const id = (await alex('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact })).data.records.at(-1).patient.id;
    const opened = await alex(`/patients/${id}/encounters`, 'POST', { type: 'Outpatient', clinic: 'Cardiology', room: 'Echocardiography room', reason: 'Infusion', responsibleUserId: 'demo-andres' });
    assert.equal(opened.status, 200, opened.data.error);
    const visit = recordOf(opened.data, id).encounters.at(-1);
    const change = body => alex(`/patients/${id}/encounters/${visit.id}/type`, 'POST', { type: 'Inpatient', ward: 'Ward 4B', bed: '11', reason: 'Needs overnight observation', ...body });
    assert.equal((await change({ reason: '' })).status, 400, 'A reason is required');
    assert.equal((await change({ bed: '12' })).status, 409, 'The bed rules apply');
    const changed = await change({ bed: null });
    assert.equal(changed.status, 200, JSON.stringify(changed.data.error));
    const record = recordOf(changed.data, id);
    assert.deepEqual(record.encounters.map(item => [item.id, item.type, item.status]), [[visit.id, 'Inpatient', 'Active']], 'One case, not a second one');
    assert.deepEqual([record.encounters[0].typeChanges[0].from, record.encounters[0].typeChanges[0].reason, record.patient.location.bed], ['Outpatient', 'Needs overnight observation', null]);
    // The visit start reads as the visit, the admission as the time of the change.
    assert.deepEqual(record.events.filter(event => event.encounterId === visit.id).map(event => [event.label, event.time]), [['Visit started', visit.start], ['Admitted', record.encounters[0].typeChanges[0].at]]);
    const allocated = await alex(`/patients/${id}/details/location`, 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 4B', bed: '11' } });
    assert.equal(allocated.status, 200, allocated.data.error);
    assert.equal(activeEncounter(recordOf(allocated.data, id), 'Inpatient').id, visit.id, 'Later bed allocation stays in the same case');
  } finally { await app.close(); }
});

test('an admission is cancelled through revision history; transfers show on the chart; reset removes registrations', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    const id = (await alex('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact })).data.records.at(-1).patient.id;
    await alex(`/patients/${id}/encounters`, 'POST', admitBody('11'));
    const order = (await alex('/orders', 'POST', { patientId: id, panelId: 'fbc', timing: 'now', priority: 'routine' })).data.orders.at(-1);
    const entry = await revision(alex, id, 'encounter.admitted');
    assert.equal(entry.canRevert, true);
    assert.equal((await (await app.as('demo-jaana'))(`/revisions/${entry.id}/revert`, 'POST', {})).status, 403, 'Nurses cannot cancel an admission');
    const unconfirmed = await alex(`/revisions/${entry.id}/revert`, 'POST', {});
    assert.deepEqual([unconfirmed.status, unconfirmed.data.code], [409, 'open_orders'], 'The open orders are listed for confirmation first');
    const cancelled = await alex(`/revisions/${entry.id}/revert`, 'POST', { confirmOrders: true });
    assert.equal(cancelled.status, 200);
    assert.deepEqual(['status', 'cancelReason'].map(key => cancelled.data.orders.find(item => item.id === order.id)[key]), ['cancelled', 'Admission cancelled']);
    assert.equal(recordOf(cancelled.data, id).encounters[0].status, 'Cancelled');
    assert.deepEqual(recordOf(cancelled.data, id).patient.location, { setting: 'Not in care' });
    assert.equal(getWardBeds('4b', cancelled.data.records, cancelled.data.bedStatuses).find(bed => bed.label === 'Bed 11').status, 'Available');
    // A location change is a transfer event of the current encounter.
    const moved = await alex(`/patients/${maya}/details/location`, 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 4A', bed: '22' } });
    const transfer = recordOf(moved.data, maya).events.find(event => event.label === 'Transferred');
    assert.deepEqual([transfer.encounterId, transfer.detail], ['current', 'Ward 4A · Bed 22']);
    const reset = await alex('/reset', 'POST', { reason: 'Test reset' });
    assert.equal(reset.status, 200);
    assert.equal(recordOf(reset.data, id), undefined, 'Reset removes registered patients');
    assert.equal(reset.data.records.length, patientRecords.length);
    assert.ok(!recordOf(reset.data, maya).events.some(event => event.label === 'Transferred'), 'Transfers before the reset are gone');
    assert.equal((await alex('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact })).status, 200, 'The code is free again');
  } finally { await app.close(); }
});

test('only a vacated bed enters cleaning and its release is audited before reuse', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as(), path = `/patients/${maya}/encounters/current`;
    const toICU = { ward: 'ICU', bed: '1', reason: 'Escalation' };
    const moved = await doctor(`${path}/transfer`, 'POST', toICU);
    assert.equal(moved.status, 200, moved.data.error);
    assert.equal(moved.data.bedStatuses['4b-12'], 'Cleaning');
    const back = { ward: 'Ward 4B', bed: '12', reason: 'Step-down' };
    assert.equal((await doctor(`${path}/transfer`, 'POST', back)).status, 409);
    const log = (await doctor('/admin/audit?types=bed')).data.entries;
    assert.deepEqual(log.map(item => [item.entityId, item.before.status, item.after.status]), [['4b-12', 'Occupied', 'Cleaning']]);
    assert.equal((await doctor('/beds/4b-12', 'PUT', { status: 'Available' })).status, 200);
    const returned = await doctor(`${path}/transfer`, 'POST', back);
    assert.equal(returned.status, 200, returned.data.error);
    assert.equal(returned.data.bedStatuses['icu-1'], 'Cleaning');
    const partner = await doctor(`${path}/provider-transfer`, 'POST', { ...back, providerId: 'lakeside', responsibleUserId: 'demo-andres' });
    assert.equal(partner.status, 200, partner.data.error);
    assert.deepEqual(partner.data.bedStatuses, returned.data.bedStatuses);
    const stay = activeEncounter(recordOf(partner.data, maya), 'Inpatient');
    const movedAgain = await doctor(`/patients/${maya}/encounters/${stay.id}/provider-transfer`, 'POST', { ...back, bed: '11', providerId: 'central', responsibleUserId: 'demo-andres' });
    assert.equal(movedAgain.status, 200, movedAgain.data.error);
    assert.equal(movedAgain.data.bedStatuses['4b-12'], 'Cleaning');
  } finally { await app.close(); }
});

test('a temporary location records where the patient is while the ward bed stays theirs', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), location = value => nurse(`/patients/${maya}/details/location`, 'PUT', { value });
    assert.equal((await location({ setting: 'Inpatient', ward: 'Ward 4B', bed: '11', away: 'Examination room' })).status, 400, 'A temporary location cannot also change the bed');
    let response = await location({ setting: 'Inpatient', ward: 'Ward 4B', bed: '12', away: 'Examination room' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const away = recordOf(response.data, maya).patient.location.away;
    assert.deepEqual([away.place, away.by, Boolean(away.since)], ['Examination room', 'Jaana Ilves', true]);
    assert.equal(getWardBeds('4b', response.data.records, response.data.bedStatuses).find(bed => bed.number === '12').patient.id, maya, 'The bed stays occupied by the patient');
    assert.notEqual(response.data.bedStatuses['4b-12'], 'Cleaning');
    // The return (and the departure) may be back-dated, but not to before the patient left.
    const before = new Date(Date.parse(away.since) - 60000).toISOString();
    assert.equal((await location({ setting: 'Inpatient', ward: 'Ward 4B', bed: '12', at: before })).status, 400, 'A return before leaving is refused');
    assert.equal((await location({ setting: 'Inpatient', ward: 'Ward 4B', bed: '12', at: 'soon' })).status, 400);
    response = await location({ setting: 'Inpatient', ward: 'Ward 4B', bed: '12', at: away.since });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.deepEqual(recordOf(response.data, maya).patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: '12', lastAway: { ...away, until: away.since, returnedBy: 'Jaana Ilves' } }, 'Back on the ward');
    response = await location({ setting: 'Inpatient', ward: 'Ward 4B', bed: '12', away: 'CT', at: before });
    assert.equal(recordOf(response.data, maya).patient.location.away.since, before, 'The departure is back-dated');
    assert.equal((await location({ setting: 'Inpatient', ward: 'Ward 4B', bed: '12', away: 'CT', at: '2020-01-01T10:00:00Z' })).status, 400, 'Not older than 7 days');
  } finally { await app.close(); }
});

test('nobody records a discharge without a stay to discharge (a doctor opening a chart with no admission)', () => {
  const doctor = { permissions: ['admit', 'register'] }, stay = { id: 'S1', type: 'Inpatient', status: 'Active' };
  assert.equal(canRecordDischarge(doctor, { dischargeDocuments: [] }, null), false);
  assert.equal(canRecordDischarge(doctor, { dischargeDocuments: [] }, stay), true);
});

test('registration returns the exact patient even if another registration landed first', async () => {
  const app = await fixture();
  try {
    const first = await app.as(), second = await app.as('demo-jaana');
    const one = await first('/patients', 'POST', { name: 'Jaan Tamm', personalCode: newCode, contact });
    const two = await second('/patients', 'POST', { name: 'Mari Kask', personalCode: otherCode, contact });
    assert.equal(recordOf(two.data, one.data.registeredPatientId).patient.name, 'Jaan Tamm');
    assert.equal(recordOf(two.data, two.data.registeredPatientId).patient.name, 'Mari Kask');
  } finally { await app.close(); }
});

test('out-of-order and reversed weights use the newest valid measurement then the manual fallback', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as();
    const weight = result => recordOf(result.data, maya).patient.weightKg;
    const measure = (time, weight) => doctor('/vitals', 'POST', { patientId: maya, time, values: { weight } });
    await doctor('/patients/' + maya + '/details/weightKg', 'PUT', { value: 70 });
    assert.equal(weight(await measure('2026-12-04T08:10:00Z', 73)), 73);
    const latest = await revision(doctor, maya, 'vitals.recorded');
    assert.equal(weight(await measure('2026-12-04T07:10:00Z', 72)), 73);
    const earlier = await revision(doctor, maya, 'vitals.recorded');
    const manual = await doctor('/patients/' + maya + '/details/weightKg', 'PUT', { value: 71 });
    assert.equal(weight(manual), 73);
    const detail = await revision(doctor, maya, 'weightKg.updated');
    assert.equal(detail.before, 70);
    assert.equal(weight(await doctor('/revisions/' + detail.id + '/revert', 'POST', {})), 73);
    for (const [entry, expected] of [[latest, 72], [earlier, 70]]) {
      const result = await doctor('/revisions/' + entry.id + '/revert', 'POST', {});
      assert.equal(result.status, 200, result.data.error);
      assert.equal(weight(result), expected);
    }
  } finally { await app.close(); }
});

test('reversing a legacy observation recovers the detail that preceded its automatic weight copy', async () => {
  const app = await fixture(db => {
    const observation = { id: 'OBS-000001', patientId: maya, time: '2026-12-04T08:10:00Z', values: { weight: 75 }, status: 'Recorded' };
    db.prepare('INSERT INTO vitals VALUES (?,?)').run(observation.id, JSON.stringify(observation));
    db.prepare("INSERT INTO patient_details VALUES (?, 'weightKg', '75')").run(maya);
    db.appendLog('audit', maya, JSON.stringify({ patientId: maya, action: 'vitals.recorded', entityType: 'vitals', entityId: observation.id, before: null, after: observation }));
    db.appendLog('audit', maya, JSON.stringify({ patientId: maya, action: 'weightKg.updated', entityType: 'weightKg', entityId: maya + '-weightKg', before: 70, after: 75 }));
  });
  try {
    const doctor = await app.as();
    const observed = await revision(doctor, maya, 'vitals.recorded');
    const result = await doctor('/revisions/' + observed.id + '/revert', 'POST', {});
    assert.equal(result.status, 200, result.data.error);
    assert.equal(recordOf(result.data, maya).patient.weightKg, 70);
  } finally { await app.close(); }
});

test('a back-dated emergency admission opens the stay at the departure time; invalid times are refused', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-mari');
    const now = (await doctor('/workspace')).data.now, ago = hours => new Date(Date.parse(now) - hours * 3600000).toISOString();
    let response = await doctor('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown man, about 40', sex: 'Male', age: 40 }, expected: false, time: ago(4), arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Fall' });
    assert.equal(response.status, 200, response.data.error);
    const entry = emergencyPatients(response.data.records)[0], id = entry.record.patient.id;
    const stay = data => recordOf(data, id).encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    const depart = time => doctor(`/emergency/${id}/${entry.encounter.id}/depart`, 'POST', { expectedVersion: entry.visit.version, disposition: 'Admitted to ward', ward: 'Ward 4B', reason: 'Observation', responsibleUserId: 'demo-mari', wristband: id, time });
    for (const time of [ago(25), ago(-1), 'yesterday']) assert.equal((await depart(time)).status, 400, time);
    assert.equal(stay((await doctor('/workspace')).data), undefined, 'A refused departure opens no stay');
    response = await depart(ago(3));
    assert.equal(response.status, 200, response.data.error);
    assert.equal(stay(response.data).start, ago(3));
    assert.equal(recordOf(response.data, id).encounters.find(item => item.id === entry.encounter.id).end, ago(3));
  } finally { await app.close(); }
});
