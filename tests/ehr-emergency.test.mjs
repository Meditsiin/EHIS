import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { triageSystems, triageColours, waitState, emergencyPatients, wristbandMatches, canDepart, filterBoard, noteTemplate, wardNurses, wardDoctor } from '../ehr/emergency.js';
import { navigationFor } from '../ehr/navigation.js';
import { needsAccessReason } from '../ehr/access-log.js';
import { staff, seedTeams, seedAssignments } from '../ehr/care-teams.js';
import { unknownName } from '../ehr/adt.js';

const maya = 'DEMO-2048';
const fortyMinutesAgo = '2026-12-04T07:50:00.000Z';
const vitals = { heartRate: 118, systolic: 96, diastolic: 60, respiratoryRate: 24, spo2: 93, temperature: 38.4, oxygen: false, consciousness: 'A' };

const recordOf = (data, id) => data.records.find(item => item.patient.id === id);

test('an ED admission lists the receiving ward’s nurses first and defaults the responsible doctor only on their own ward', () => {
  const ward = wardNurses('Ward 4B'), first = ward.findIndex(person => person.wardId !== '4b');
  assert.ok(first > 0 && ward.slice(first).every(person => person.wardId !== '4b'), 'Ward 4B nurses come first');
  assert.equal(wardDoctor({ id: 'demo-mari', role: 'doctor', wardId: 'ed' }, 'Ward 4B'), '', 'The ED doctor is not the ward doctor');
  assert.equal(wardDoctor({ id: 'demo-eleri', role: 'doctor', wardId: '4b' }, 'Ward 4B'), 'demo-eleri');
  assert.equal(wardDoctor({ id: 'demo-eleri', role: 'doctor', wardId: '4b' }, 'Ward 4A'), '');
});
const board = data => emergencyPatients(data.records);
const entryOf = (data, id) => board(data).find(entry => entry.record.patient.id === id);
const unknownArrival = { unknown: { name: 'Unknown man, about 40', sex: 'Male', age: 40 }, expected: false, time: fortyMinutesAgo, arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Found collapsed in the street', flags: ['Foreigner'] };
const visitRoute = (entry, action) => `/emergency/${entry.record.patient.id}/${entry.encounter.id}/${action}`;

test('ER staff manage shared temporary beds, with unique names, occupancy checks and an audit trail', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-toomas'), doctor = await app.as('demo-mari'), ward = await app.as('demo-andres');
    const add = (user, body) => user('/emergency/beds', 'POST', body);
    const remove = (user, id) => user('/emergency/beds/remove', 'POST', { id });
    const area = 'majors';
    assert.equal((await add(ward, { area })).status, 403);
    for (const body of [{ area: 'waiting' }, { area, name: '<test>' }, { area, name: null }, { area, id: 'M1' }]) {
      assert.equal((await add(nurse, body)).status, 400);
    }
    assert.equal((await add(nurse, { area, name: 'm1' })).status, 409);
    const created = await add(nurse, { area, name: 'Temp-1' });
    assert.equal(created.status, 200, created.data.error);
    const [bed] = created.data.edBeds;
    assert.deepEqual(bed, { id: bed.id, area, name: 'Temp-1' });
    assert.equal((await add(doctor, { area: 'resus', name: 'TEMP-1' })).status, 409);
    assert.equal((await remove(ward, bed.id)).status, 403);
    assert.equal((await remove(nurse, 'M1')).status, 404);
    const automatic = await Promise.all([add(doctor, { area }), add(nurse, { area: 'minors', name: '' })]);
    assert.deepEqual(automatic.map(result => result.status), [200, 200]);
    assert.deepEqual((await nurse('/workspace')).data.edBeds.map(item => item.name), ['Temp-1', 'T1', 'T2']);
    const entry = board((await nurse('/emergency/arrivals', 'POST', unknownArrival)).data)[0];
    const move = (item, bay) => nurse(visitRoute(item, 'update'), 'POST', { expectedVersion: item.visit.version, bay });
    const moved = await move(entry, bed.id);
    assert.equal(moved.status, 200, moved.data.error);
    const placed = entryOf(moved.data, entry.record.patient.id);
    assert.match(placed.visit.log.at(-1).detail, /Majors · Temporary bed Temp-1/);
    assert.equal((await ward('/workspace')).data.edOccupancy[0].bay, bed.id);
    const other = board((await nurse('/emergency/arrivals', 'POST', unknownArrival)).data).find(item => item.record.patient.id !== entry.record.patient.id);
    assert.equal((await move(other, bed.id)).status, 409);
    assert.equal((await remove(doctor, bed.id)).status, 409);
    assert.equal((await move(placed, 'M1')).status, 200);
    assert.equal((await remove(doctor, bed.id)).status, 200);
    assert.equal((await remove(nurse, bed.id)).status, 404);
    assert.equal((await move(other, bed.id)).status, 400);
    const log = (await ward('/admin/audit')).data.entries.filter(item => item.entityId === bed.id);
    assert.deepEqual(log.map(item => item.action), ['ed.bedRemoved', 'ed.bedAdded']);
    assert.deepEqual(log[0].before, bed);
    assert.deepEqual(log[1].after, bed);
  } finally { await app.close(); }
});

test('a removed temporary bed cannot be restored by undoing a discharge or ward transfer, even after name reuse', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-mari');
    for (const disposition of ['Home', 'Admitted to ward']) {
      const create = () => doctor('/emergency/beds', 'POST', { area: 'isolation', name: 'Side-3' });
      const [bed] = (await create()).data.edBeds;
      const entry = board((await doctor('/emergency/arrivals', 'POST', unknownArrival)).data)[0], id = entry.record.patient.id;
      const move = await doctor(visitRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, bay: bed.id });
      const transfer = disposition === 'Home' ? {} : { ward: 'Ward 4B', reason: 'Observation', responsibleUserId: 'demo-mari' };
      const departed = await doctor(visitRoute(entry, 'depart'), 'POST', { expectedVersion: entryOf(move.data, id).visit.version, disposition, wristband: id, ...transfer });
      assert.equal(departed.status, 200, departed.data.error);
      const remove = id => doctor('/emergency/beds/remove', 'POST', { id });
      assert.equal((await remove(bed.id)).status, 200);
      const [replacement] = (await create()).data.edBeds;
      assert.notEqual(replacement.id, bed.id);
      if (disposition === 'Home') {
        const discharge = (await doctor(`/patients/${id}/history`)).data.history.find(item => item.action === 'encounter.discharged');
        assert.equal((await doctor(`/revisions/${discharge.id}/revert`, 'POST', {})).status, 409);
      } else {
        const visit = recordOf(departed.data, id).emergency[0];
        const result = await doctor(visitRoute(entry, 'cancel-transfer'), 'POST', { expectedVersion: visit.version, reason: 'Correct ward' });
        assert.equal(result.status, 409);
        assert.match(result.data.error, /earlier emergency location/);
      }
      assert.equal((await remove(replacement.id)).status, 200);
    }
  } finally { await app.close(); }
});

test('doctors see anonymous ER bays, recipients see their consultations and chart access follows the selected visit', async () => {
  const app = await fixture();
  try {
    const er = await app.as('demo-mari'), consultant = await app.as('demo-siim'), ward = await app.as('demo-andres');
    const nurse = await app.as('demo-jaana'), resident = await app.as('demo-rasmus');
    const arrival = await er('/emergency/arrivals', 'POST', unknownArrival);
    const entry = board(arrival.data)[0], id = entry.record.patient.id;
    const move = (bay, expectedVersion) => er(visitRoute(entry, 'update'), 'POST', { bay, expectedVersion });
    assert.equal((await move('M1', 1)).status, 200);
    const before = (await ward('/workspace')).data;
    const [row] = before.edOccupancy;
    assert.deepEqual(Object.keys(row).sort(), ['arrivedAt', 'bay', 'doctor', 'expectedAt', 'nurse', 'ref', 'seenByDoctor', 'status', 'triage']);
    assert.equal(row.arrivedAt, fortyMinutesAgo);
    assert.equal(row.triage, null);
    assert.equal(row.bay, 'M1');
    assert.equal(recordOf(before, id).restricted, true);
    assert.equal(board(before).length, 0);
    assert.equal((await resident('/workspace')).data.edOccupancy[0].bay, 'M1');
    assert.deepEqual((await nurse('/workspace')).data.edOccupancy, []);
    const access = '/emergency/board-access', reason = { kind: 'consultation' };
    assert.equal((await nurse(access, 'POST', { ref: row.ref, reason })).status, 403);
    assert.equal((await resident(access, 'POST', { ref: row.ref, reason })).status, 409);
    assert.equal((await ward(access, 'POST', { ref: row.ref })).status, 400);
    assert.equal((await ward(access, 'POST', { ref: row.ref, reason: { kind: 'bad' } })).status, 400);
    const referral = { patientId: id, encounterId: entry.encounter.id, targetType: 'specialty', targetId: 'internal-medicine', priority: 'Urgent', question: 'Review for admission.' };
    const sent = await er('/referrals', 'POST', referral);
    assert.equal(sent.status, 200, sent.data.error);
    const received = (await consultant('/workspace')).data;
    assert.equal(entryOf(received, id).record.patient.name, entry.record.patient.name);
    assert.deepEqual(received.edOccupancy, []);
    assert.equal((await ward('/workspace')).data.edOccupancy.length, 1);
    const triaged = await er(visitRoute(entry, 'triage'), 'POST', { expectedVersion: 2, system: 'mts', level: 2, complaint: 'Test symptom', wristband: id });
    assert.equal(triaged.status, 200, triaged.data.error);
    const assigned = await er(visitRoute(entry, 'update'), 'POST', { expectedVersion: 3, doctorId: 'demo-mart', nurseId: 'demo-toomas' });
    assert.equal(assigned.status, 200, assigned.data.error);
    const treating = await app.as('demo-mart');
    assert.equal(entryOf((await treating('/workspace')).data, id).record.patient.name, entry.record.patient.name);
    const [updated] = (await ward('/workspace')).data.edOccupancy;
    assert.deepEqual(updated.triage, { system: 'mts', level: 2 });
    assert.equal(updated.doctor, staff.find(person => person.id === 'demo-mart').name);
    assert.equal(updated.nurse, staff.find(person => person.id === 'demo-toomas').name);
    assert.equal(updated.seenByDoctor, true);
    assert.equal(waitState(updated).overdue, false);
    assert.equal((await move('M2', 4)).status, 200);
    assert.equal((await ward(access, 'POST', { ref: updated.ref, reason })).status, 409);
    assert.equal((await ward(access, 'POST', { ref: row.ref, reason })).status, 409);
    const current = (await ward('/workspace')).data;
    assert.equal(recordOf(current, id).restricted, true);
    const opened = await ward(access, 'POST', { ref: current.edOccupancy[0].ref, reason });
    assert.equal(opened.status, 200, opened.data.error);
    assert.equal(opened.data.openedPatientId, id);
    assert.equal(entryOf(opened.data, id).record.patient.location.bay, 'M2');
    assert.equal(recordOf(opened.data, id).accessGiven, true);
    assert.deepEqual(opened.data.edOccupancy, []);
  } finally { await app.close(); }
});

test('the ED team can add a missing handover once, without changing signed notes or overwriting another team member', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-mari'), nurse = await app.as('demo-toomas'), billing = await app.as('demo-billing');
    const entry = board((await doctor('/emergency/arrivals', 'POST', unknownArrival)).data)[0];
    const patientId = entry.record.patient.id, encounterId = entry.encounter.id;
    const body = 'Assessment on arrival', note = { patientId, encounterId, body, kind: 'medical-history', status: 'Signed' };
    assert.equal((await doctor('/notes', 'POST', note)).status, 200);
    const update = (client, transferLetter, expectedVersion = entry.visit.version) =>
      client(visitRoute(entry, 'update'), 'POST', { expectedVersion, transferLetter });
    const data = { hospital: 'Demo ambulance', treatment: 'Left arm cannula' };
    assert.equal((await update(billing, data)).status, 403);
    assert.equal((await update(nurse, { treatment: 'Handed over' })).status, 400);
    assert.equal((await update(nurse, { ...data, unknown: true })).status, 400);
    const saved = await update(nurse, data);
    assert.equal(saved.status, 200, saved.data.error);
    const record = recordOf(saved.data, patientId);
    assert.equal(record.notes.find(item => item.kind === note.kind).body, body);
    assert.match(noteTemplate(record, encounterId, 'emergency'), /Ambulance handover:[\s\S]*Left arm cannula/);
    assert.equal((await update(doctor, data)).status, 409);
    assert.equal((await update(doctor, { ...data, hospital: 'Other crew' }, entryOf(saved.data, patientId).visit.version)).status, 409);
    assert.equal(entryOf((await nurse('/workspace')).data, patientId).visit.transferLetter.hospital, data.hospital);
  } finally { await app.close(); }
});

test('a transfer letter is recorded once at arrival and starts the arrival and admission notes', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-mari');
    const letter = { hospital: 'Kärdla Hospital', doctor: 'Dr Tamm', reason: 'Febrile neutropenia, melaena', treatment: 'Meropenem 1 g IV 10:45\nParacetamol 1 g 10:20', documents: 'Blood results, ECG' };
    const referred = { ...unknownArrival, arrivalMode: 'Referred' };
    assert.equal((await doctor('/emergency/arrivals', 'POST', { ...referred, transferLetter: { ...letter, hospital: '' } })).status, 400, 'The sending hospital is required');
    assert.equal((await doctor('/emergency/arrivals', 'POST', { ...referred, transferLetter: { ...letter, fax: 'x' } })).status, 400, 'Unknown letter fields are refused');
    let response = await doctor('/emergency/arrivals', 'POST', { ...referred, transferLetter: letter });
    assert.equal(response.status, 200, response.data.error);
    let entry = board(response.data)[0];
    const id = entry.record.patient.id;
    assert.deepEqual(entry.visit.transferLetter, letter);
    const history = { kind: 'medical-history', patientId: id, encounterId: entry.encounter.id, body: 'Complaints: ER account', status: 'Signed' };
    const er = await doctor('/notes', 'POST', history);
    assert.equal(er.status, 200, er.data.error);
    assert.equal((await doctor('/notes', 'POST', history)).status, 409);
    const edNote = noteTemplate(entry.record, entry.encounter.id, 'emergency');
    assert.match(edNote, /^Transfer letter:\nSending hospital: Kärdla Hospital\nSending doctor: Dr Tamm\nReason for transfer: Febrile neutropenia, melaena\nTreatment before arrival: Meropenem/);
    assert.match(edNote, /Presenting complaint:/, 'The form headings follow the letter');
    assert.doesNotMatch(noteTemplate(entry.record, entry.encounter.id, 'clinical'), /Kärdla/, 'Daily notes do not repeat the letter');
    response = await doctor(visitRoute(entry, 'depart'), 'POST', { expectedVersion: entry.visit.version, disposition: 'Admitted to ward', ward: 'Ward 4B', reason: 'Observation', responsibleUserId: 'demo-mari', wristband: id });
    assert.equal(response.status, 200, response.data.error);
    const record = recordOf(response.data, id), admission = record.encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    const ward = await doctor('/notes', 'POST', { ...history, encounterId: admission.id, body: 'Complaints: Ward account' });
    assert.equal(ward.status, 200, ward.data.error);
    assert.deepEqual(recordOf(ward.data, id).notes.filter(note => note.kind === 'medical-history').map(note => note.historySetting).sort(), ['emergency', 'ward']);
    assert.match(noteTemplate(record, admission.id, 'admission'), /Sending hospital: Kärdla Hospital[\s\S]*Reason for admission:/, 'The admission note of the stay it led to starts from the letter');
    const ambulance = { emergency: [{ encounterId: 'ed', arrivalMode: 'Ambulance', transferLetter: { hospital: 'Ambulance T-12 (demo)', reason: 'About 40 paracetamol tablets since last night' } }] };
    assert.match(noteTemplate(ambulance, 'ed', 'emergency'), /^Ambulance handover:\nAmbulance crew or sending hospital: Ambulance T-12 \(demo\)\nWhat happened, time and amount taken: About 40/, 'An ambulance arrival uses the handover labels');
  } finally { await app.close(); }
});

test('ER pre-registers a bedless ward transfer, a ward nurse allocates it, and a mistaken transfer returns safely to ER', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-mari'), wardNurse = await app.as('demo-jaana'), student = await app.as('demo-kai');
    let response = await doctor('/emergency/arrivals', 'POST', unknownArrival);
    let entry = board(response.data)[0], id = entry.record.patient.id;
    response = await doctor(visitRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, bay: 'M1' });
    entry = entryOf(response.data, id);
    const original = entry.record.patient.location;
    response = await doctor(visitRoute(entry, 'depart'), 'POST', { expectedVersion: entry.visit.version, disposition: 'Admitted to ward', ward: 'Ward 4B', reason: 'Observation', responsibleUserId: 'demo-mari', wristband: id });
    assert.equal(response.status, 200, response.data.error);
    let record = recordOf(response.data, id), visit = record.emergency.find(item => item.encounterId === entry.encounter.id);
    const admission = record.encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    assert.deepEqual(record.patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: null });
    assert.equal(visit.transfer.admissionId, admission.id);
    assert.equal(entryOf(response.data, id), undefined);
    response = await wardNurse(`/patients/${id}/details/location`, 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 4B', bed: '11' } });
    assert.equal(response.status, 200, response.data.error);
    const cancelPath = visitRoute(entry, 'cancel-transfer'), cancel = { expectedVersion: visit.version, reason: 'Wrong ward selected' };
    assert.equal((await student(cancelPath, 'POST', cancel)).status, 403);
    assert.equal((await wardNurse(cancelPath, 'POST', { ...cancel, expectedVersion: visit.version - 1 })).status, 409);
    assert.equal((await wardNurse(cancelPath, 'POST', { ...cancel, reason: '' })).status, 400);
    response = await wardNurse(cancelPath, 'POST', cancel);
    assert.equal(response.status, 200, response.data.error);
    record = recordOf(response.data, id);
    assert.deepEqual(record.patient.location, original);
    assert.equal(record.encounters.find(item => item.id === entry.encounter.id).status, 'Active');
    assert.equal(record.encounters.find(item => item.id === admission.id).status, 'Cancelled');
    visit = record.emergency.find(item => item.encounterId === entry.encounter.id);
    assert.equal(visit.departedAt, null);
    assert.ok(visit.transfer.cancelledAt);
    assert.ok(entryOf(response.data, id), 'The patient is back on the emergency board');
    const history = (await doctor(`/patients/${id}/history`)).data.history;
    assert.equal(history.find(item => item.action === 'ed.transfer-cancelled').changeReason, cancel.reason);
    assert.equal((await wardNurse(cancelPath, 'POST', { ...cancel, expectedVersion: visit.version })).status, 409, 'Cancellation cannot run twice');
    response = await doctor(visitRoute(entry, 'depart'), 'POST', { expectedVersion: visit.version, disposition: 'Admitted to ward', ward: 'Ward 4A', bed: null, reason: 'Correct ward', responsibleUserId: 'demo-mari', wristband: id });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(recordOf(response.data, id).patient.location, { setting: 'Inpatient', ward: 'Ward 4A', bed: null });
  } finally { await app.close(); }
});

test('ward transfer cancellation rejects an occupied ER bay and care entered after admission without losing data', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-mari');
    let response = await doctor('/emergency/arrivals', 'POST', unknownArrival);
    let entry = board(response.data)[0], id = entry.record.patient.id;
    response = await doctor(visitRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, bay: 'M1' });
    entry = entryOf(response.data, id);
    response = await doctor(visitRoute(entry, 'depart'), 'POST', { expectedVersion: entry.visit.version, disposition: 'Admitted to ward', ward: 'Ward 4B', bed: null, reason: 'Observation', responsibleUserId: 'demo-mari', wristband: id });
    const record = recordOf(response.data, id), visit = record.emergency.find(item => item.encounterId === entry.encounter.id), admission = record.encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    const cancel = () => doctor(visitRoute(entry, 'cancel-transfer'), 'POST', { expectedVersion: visit.version, reason: 'Wrong ward selected' });
    response = await doctor('/emergency/arrivals', 'POST', { ...unknownArrival, unknown: { ...unknownArrival.unknown, name: 'Second patient' } });
    let second = board(response.data).find(item => item.record.patient.id !== id);
    response = await doctor(visitRoute(second, 'update'), 'POST', { expectedVersion: second.visit.version, bay: 'M1' });
    second = entryOf(response.data, second.record.patient.id);
    response = await cancel();
    assert.equal(response.status, 409);
    assert.match(response.data.error, /bay is occupied/);
    let current = recordOf((await doctor()).data, id);
    assert.equal(current.encounters.find(item => item.id === admission.id).status, 'Active');
    assert.equal(current.emergency.find(item => item.encounterId === entry.encounter.id).version, visit.version, 'Rejected cancellation changes nothing');
    await doctor(visitRoute(second, 'update'), 'POST', { expectedVersion: second.visit.version, bay: null });
    response = await doctor('/notes', 'POST', { patientId: id, encounterId: admission.id, kind: 'clinical', body: 'Ward assessment already started.' });
    assert.equal(response.status, 200, response.data.error);
    response = await cancel();
    assert.equal(response.status, 409);
    assert.match(response.data.error, /Care has been recorded/);
    current = recordOf((await doctor()).data, id);
    assert.ok(current.notes.some(item => item.body === 'Ward assessment already started.'));
    assert.equal(current.encounters.find(item => item.id === admission.id).status, 'Active');
  } finally { await app.close(); }
});

test('automatic profile and monitor housekeeping does not prevent cancelling a mistaken ward transfer', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as(), erDoctor = await app.as('demo-mari');
    let response = await doctor('/patients', 'POST', { unknown: true, name: 'Earlier inpatient', sex: 'Male', age: 40 });
    const id = response.data.records.at(-1).patient.id;
    response = await doctor(`/patients/${id}/encounters`, 'POST', { type: 'Inpatient', ward: 'Ward 4B', bed: '11', reason: 'Earlier stay', responsibleUserId: 'demo-andres' });
    assert.equal(response.status, 200, response.data.error);
    const admission = recordOf(response.data, id).encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    await doctor(`/patients/${id}/details/careProfile`, 'PUT', { value: 'Intensive care' });
    response = await doctor(`/icu/${id}/monitor-link`, 'POST', { action: 'link', deviceId: 'monitor-1', wristband: id, expectedVersion: 0 });
    assert.equal(response.status, 200, response.data.error);
    response = await doctor(`/patients/${id}/encounters/${admission.id}/discharge`, 'POST', { destination: 'Home', confirmWarnings: true });
    assert.equal(response.status, 200, response.data.error);
    const { unknown, ...arrival } = unknownArrival;
    response = await erDoctor('/emergency/arrivals', 'POST', { ...arrival, patientId: id });
    assert.equal(response.status, 200, response.data.error);
    const entry = entryOf(response.data, id);
    response = await erDoctor(visitRoute(entry, 'depart'), 'POST', { expectedVersion: entry.visit.version, disposition: 'Admitted to ward', ward: 'Ward 4A', bed: null, reason: 'Wrong ward', responsibleUserId: 'demo-mari', wristband: id });
    assert.equal(response.status, 200, response.data.error);
    let record = recordOf(response.data, id), visit = record.emergency.find(item => item.encounterId === entry.encounter.id);
    assert.equal(record.patient.careProfile, 'General care');
    assert.equal(response.data.orIcu.icu.find(item => item.kind === 'monitorBinding' && item.patientId === id).status, 'Unlinked');
    response = await erDoctor(visitRoute(entry, 'cancel-transfer'), 'POST', { expectedVersion: visit.version, reason: 'Correct destination' });
    assert.equal(response.status, 200, response.data.error);
    record = recordOf(response.data, id);
    assert.equal(record.patient.location.setting, 'Emergency');
    assert.equal(record.patient.careProfile, 'Intensive care', 'The admission reset is reversed with the cancelled admission');
    assert.equal(response.data.orIcu.icu.find(item => item.kind === 'monitorBinding' && item.patientId === id).status, 'Unlinked', 'Cancelling does not steal or silently reconnect a monitor');
  } finally { await app.close(); }
});

test('triage systems colour every case in five categories; MTS and ESI have five levels', () => {
  assert.deepEqual(triageColours, ['red', 'orange', 'yellow', 'green', 'blue']);
  for (const id of ['mts', 'esi', 'paediatric', 'obstetric']) {
    const system = triageSystems.find(item => item.id === id);
    assert.ok(system.levels.every(level => triageColours.includes(level.colour) && Number.isInteger(level.minutes)), id);
  }
  for (const id of ['mts', 'esi']) assert.deepEqual(triageSystems.find(item => item.id === id).levels.map(level => level.colour), triageColours);
  const arrived = { arrivedAt: fortyMinutesAgo, triage: null, doctorAt: null };
  assert.deepEqual(waitState(arrived), { minutes: 40, target: 15, overdue: true }, 'Untriaged for 40 minutes');
  assert.deepEqual(waitState({ ...arrived, triage: { system: 'mts', level: 3 } }), { minutes: 40, target: 60, overdue: false });
  assert.equal(waitState({ ...arrived, triage: { system: 'mts', level: 2 } }).overdue, true, 'Very urgent: a doctor within 10 minutes');
  assert.equal(waitState({ ...arrived, triage: { system: 'mts', level: 2 }, doctorAt: fortyMinutesAgo }).overdue, false, 'Seen by a doctor');
  assert.equal(waitState({ arrivedAt: null }).minutes, null, 'Expected patients have no waiting time yet');
  // Organisation settings change the triage target and a level's time to a doctor.
  assert.equal(waitState(arrived, { edTriageMinutes: 45 }).overdue, false);
  assert.equal(waitState({ ...arrived, triage: { system: 'mts', level: 3 } }, { 'edDoctorMinutes-mts-3': 30 }).target, 30);
  // Board filters: area, status and my patients (doctor or nurse) or unassigned.
  const board = [['R1', 'In treatment', 'demo-mari', 'demo-toomas'], [null, 'Waiting for triage', null, null], ['M2', 'Awaiting results', 'demo-andres', null]]
    .map(([bay, status, doctorId, nurseId], index) => ({ record: { patient: { id: `P${index}`, location: { bay } } }, visit: { status, doctorId, nurseId } }));
  const ids = (filters, user) => filterBoard(board, filters, user).map(entry => entry.record.patient.id);
  assert.deepEqual(ids({ area: 'resus' }), ['P0']);
  assert.deepEqual(ids({ area: 'waiting' }), ['P1']);
  assert.deepEqual(ids({ status: 'Awaiting results' }), ['P2']);
  assert.deepEqual(ids({ scope: 'mine' }, 'demo-toomas'), ['P0']);
  assert.deepEqual(ids({ scope: 'unassigned' }), ['P1']);
  const searchBoard = board.map((entry, index) => ({ ...entry, record: { ...entry.record, patient: { ...entry.record.patient, name: ['Jaan Tamm', 'Mari Kask', 'Liis Saar'][index] }, encounters: [{ id: 'ED', reason: index === 1 ? 'Chest pain' : 'Headache' }] }, visit: { ...entry.visit, encounterId: 'ED', number: `E-${index}`, arrivedAt: fortyMinutesAgo, triage: null } }));
  assert.equal(filterBoard(searchBoard, { query: 'kask' })[0].record.patient.id, 'P1');
  assert.equal(filterBoard(searchBoard, { query: 'chest pain' })[0].record.patient.id, 'P1');
  assert.equal(filterBoard(searchBoard, { query: 'E-2' })[0].record.patient.id, 'P2');
  assert.deepEqual(filterBoard(searchBoard, { query: 'kask pain E-1' }).map(entry => entry.record.patient.id), ['P1'], 'Search words can match identity, complaint and visit number together');
  assert.deepEqual(filterBoard(searchBoard, { query: 'kask headache' }), [], 'All search words must match the same patient');
  assert.deepEqual(filterBoard(searchBoard, { query: 'K?sk chest' }).map(entry => entry.record.patient.id), ['P1'], 'Identity wildcards also work with complaint words');
  assert.equal(filterBoard(searchBoard, { status: 'overdue' }, null, { edTriageMinutes: 45 }).length, 0);
  assert.equal(filterBoard(searchBoard, { status: 'overdue', scope: 'unassigned' }, null, { edTriageMinutes: 15 }).length, 1);
  assert.ok(wristbandMatches({ id: 'REG-000001' }, ' reg-000001 ') && !wristbandMatches({ id: 'REG-000001' }, 'REG-000002'));
  const nurse = { role: 'nurse' }, doctor = { role: 'doctor' };
  assert.ok(canDepart(nurse, 'Left without being seen') && !canDepart(nurse, 'Home') && canDepart(doctor, 'Admitted to ward'));
});

test('emergency staff start on the tracking board and open emergency charts without a reason', () => {
  const edNurse = staff.find(person => person.id === 'demo-toomas'), wardNurse = staff.find(person => person.id === 'demo-jaana');
  assert.equal(navigationFor(edNurse)[0].id, 'ward');
  assert.ok(!navigationFor(wardNurse).some(item => item.id === 'emergency'));
  const context = { teams: seedTeams, assignments: seedAssignments };
  const edPatient = { patient: { id: 'REG-000009', location: { setting: 'Emergency', ward: 'Emergency department', bay: 'M2' } } };
  assert.equal(needsAccessReason(edNurse, edPatient, context), false, 'On duty in the ED where the patient is');
  assert.equal(needsAccessReason({ ...wardNurse, wardId: '4b' }, edPatient, context), true);
  assert.equal(needsAccessReason(edNurse, { patient: { id: 'DEMO-2051', location: { setting: 'Inpatient', ward: 'Ward 4A', bed: '21' } } }, context), true, 'ED staff on a ward patient');
});

test('nurses register unknown arrivals, triage with a wristband check and observations, and move patients between bays', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-toomas'), student = await app.as('demo-kai'), doctor = await app.as('demo-mari');
    assert.equal((await student('/emergency/arrivals', 'POST', unknownArrival)).status, 403, 'Students read');
    assert.equal((await nurse('/emergency/arrivals', 'POST', { ...unknownArrival, patientId: maya })).status, 400, 'Known or unknown, not both');
    assert.equal((await nurse('/emergency/arrivals', 'POST', { ...unknownArrival, unknown: undefined, patientId: maya })).status, 409, 'An admitted patient is transferred instead');
    assert.equal((await nurse('/emergency/arrivals', 'POST', { ...unknownArrival, time: '2026-12-04T09:00:00.000Z' })).status, 400, 'Not in the future');
    assert.equal((await nurse('/emergency/arrivals', 'POST', { ...unknownArrival, flags: ['VIP'] })).status, 400);

    let response = await nurse('/emergency/arrivals', 'POST', unknownArrival);
    assert.equal(response.status, 200);
    let entry = board(response.data)[0];
    const id = entry.record.patient.id;
    assert.match(entry.record.patient.personalCode, /^TEMP-\d{4}$/);
    assert.deepEqual([entry.encounter.type, entry.encounter.status, entry.encounter.start, entry.encounter.responsibleUserId], ['Emergency', 'Active', fortyMinutesAgo, null]);
    assert.deepEqual(entry.record.patient.location, { setting: 'Emergency', ward: 'Emergency department', bay: null });
    assert.deepEqual([entry.visit.number, entry.visit.status, entry.visit.arrivalMode, entry.visit.flags, entry.visit.version], ['E-0001', 'Waiting for triage', 'Ambulance', ['Foreigner'], 1]);
    assert.equal(waitState(entry.visit).overdue, true, 'Waiting 40 minutes for triage');
    assert.equal((await nurse(`/patients/${id}/access`, 'POST', {})).status, 200, 'ED staff open the chart without a reason');
    assert.equal((await (await app.as('demo-jaana'))(`/patients/${id}/access`, 'POST', {})).status, 400, 'Ward staff give a reason');

    const triage = { expectedVersion: 1, system: 'mts', level: 2, complaint: 'Collapse', discriminator: 'Altered conscious level', values: vitals };
    assert.equal((await nurse(visitRoute(entry, 'triage'), 'POST', triage)).status, 409, 'The wristband is checked first');
    assert.equal((await nurse(visitRoute(entry, 'triage'), 'POST', { ...triage, wristband: 'REG-999999' })).status, 409, 'Wrong wristband');
    assert.equal((await nurse(visitRoute(entry, 'triage'), 'POST', { ...triage, wristband: id, level: 6 })).status, 400);
    assert.equal((await nurse(visitRoute(entry, 'triage'), 'POST', { ...triage, wristband: id, expectedVersion: 0 })).status, 409, 'Version check');
    const gcs = { values: { eye: 0, verbal: 1, motor: 0 }, revision: 0 };
    assert.equal((await nurse(visitRoute(entry, 'triage'), 'POST', { ...triage, wristband: id, gcs: { ...gcs, values: { eye: 0 } } })).status, 400);
    assert.equal((await nurse(visitRoute(entry, 'triage'), 'POST', { ...triage, wristband: id, gcs: { ...gcs, values: { ...gcs.values, motor: 6 } } })).status, 400);
    const outOfUnit = await app.as('demo-jaana');
    assert.equal((await outOfUnit(visitRoute(entry, 'triage'), 'POST', { ...triage, wristband: id, gcs })).status, 403);
    response = await nurse(visitRoute(entry, 'triage'), 'POST', { ...triage, wristband: id, gcs });
    assert.equal(response.status, 200);
    entry = entryOf(response.data, id);
    assert.deepEqual([entry.visit.status, entry.visit.triage.level, entry.visit.triage.score], ['Waiting for doctor', 2, { name: 'NEWS2', score: 9 }]);
    const set = recordOf(response.data, id).vitals.find(item => item.id === entry.visit.triage.vitalsId);
    assert.deepEqual(set.values, vitals, 'Triage observations are an ordinary observation set');
    const scores = recordOf(response.data, id).scores.filter(item => item.scoreId === 'gcs');
    assert.equal(scores.length, 1);
    assert.deepEqual([scores[0].id, scores[0].encounterId, scores[0].total, scores[0].values], [entry.visit.triage.gcsId, entry.encounter.id, 14, gcs.values]);
    assert.ok(recordOf(response.data, id).events.some(event => event.label === 'Observations recorded' && event.encounterId === entry.encounter.id));

    response = await nurse(visitRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, bay: 'R1', careLevel: 'Intensive' });
    assert.equal(response.status, 200);
    entry = entryOf(response.data, id);
    assert.deepEqual([entry.record.patient.location.bay, entry.visit.careLevel], ['R1', 'Intensive'], 'Case type changes on the same visit');

    // A second, self-presented patient cannot take the occupied bay.
    response = await nurse('/emergency/arrivals', 'POST', { ...unknownArrival, unknown: { name: 'Unknown woman, about 30', sex: 'Female', age: 30 }, arrivalMode: 'Self-presented', flags: [], careLevel: 'Ambulatory', time: null });
    const second = board(response.data).find(item => item.record.patient.id !== id);
    assert.equal((await nurse(visitRoute(second, 'update'), 'POST', { expectedVersion: second.visit.version, bay: 'R1' })).status, 409);
    assert.equal((await nurse(visitRoute(second, 'update'), 'POST', { expectedVersion: second.visit.version, bay: 'Z9' })).status, 400);
    assert.equal((await nurse(visitRoute(second, 'update'), 'POST', { expectedVersion: second.visit.version })).status, 400, 'No changes');
    response = await nurse(visitRoute(second, 'call'), 'POST', { expectedVersion: second.visit.version });
    assert.ok(entryOf(response.data, second.record.patient.id).visit.calledAt, 'Called in from the waiting room');

    response = await doctor(visitRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, doctorId: 'demo-mari' });
    entry = entryOf(response.data, id);
    assert.deepEqual([entry.visit.doctor, entry.visit.status, waitState(entry.visit).overdue], ['Mari Kask', 'In treatment', false]);
    assert.equal((await nurse(visitRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, doctorId: 'demo-jaana' })).status, 400, 'Only a doctor or resident treats');
    response = await nurse(visitRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, status: 'Awaiting results' });
    entry = entryOf(response.data, id);
    assert.equal(entry.visit.status, 'Awaiting results');
    assert.equal((await nurse(visitRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, nurseId: 'demo-mari' })).status, 400, 'Only a nurse is the assigned nurse');
    response = await nurse(visitRoute(entry, 'update'), 'POST', { expectedVersion: entry.visit.version, nurseId: 'demo-jaana' });
    entry = entryOf(response.data, id);
    assert.equal(entry.visit.nurseId, 'demo-jaana');
    response = await doctor('/orders', 'POST', { patientId: id, testIds: ['crp'], timing: 'now', priority: 'routine' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.orders.at(-1).encounterId, entry.encounter.id, 'Orders and their results belong to the emergency visit');
    const labels = recordOf(response.data, id).events.filter(event => event.encounterId === entry.encounter.id).map(event => event.label);
    for (const label of ['Arrived at ER', 'Arrived in the emergency department', 'Triaged', 'Emergency visit updated', 'Doctor assigned', 'Status changed']) assert.ok(labels.includes(label), label);

    // The organisation can turn the identification step off.
    const admin = await app.as();
    assert.equal((await admin('/admin/settings/identificationCheck', 'PUT', { value: 'off' })).status, 200);
    assert.equal((await nurse(visitRoute(second, 'triage'), 'POST', { expectedVersion: entryOf((await nurse()).data, second.record.patient.id).visit.version, system: 'esi', level: 4, complaint: 'Ankle injury' })).status, 200);
  } finally { await app.close(); }
});

test('expected arrivals open the case before the patient arrives', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-toomas'), doctor = await app.as();
    const registered = await doctor('/patients', 'POST', { name: 'Jaan Tamm', personalCode: '38001085718', contact: { address: null, phone: null, email: null, nextOfKin: null } });
    const jaan = registered.data.records.at(-1).patient.id;
    assert.equal((await nurse('/emergency/arrivals', 'POST', { patientId: jaan, expected: true, time: '2026-12-05T10:00:00.000Z', arrivalMode: 'Ambulance', complaint: 'Chest pain', flags: [] })).status, 400, 'At most a day ahead');
    let response = await nurse('/emergency/arrivals', 'POST', { patientId: jaan, expected: true, time: '2026-12-04T09:00:00.000Z', arrivalMode: 'Ambulance', complaint: 'Chest pain', flags: [] });
    assert.equal(response.status, 200);
    let entry = entryOf(response.data, jaan);
    assert.deepEqual([entry.visit.status, entry.visit.expectedAt, entry.visit.arrivedAt], ['Expected', '2026-12-04T09:00:00.000Z', null]);
    assert.equal((await nurse('/emergency/arrivals', 'POST', { patientId: jaan, expected: false, arrivalMode: 'Ambulance', complaint: 'Chest pain', flags: [] })).status, 409, 'One active emergency visit');
    assert.equal((await nurse(visitRoute(entry, 'triage'), 'POST', { expectedVersion: 1, system: 'mts', level: 2, complaint: 'Chest pain', wristband: jaan })).status, 409, 'Not before arrival');
    response = await nurse(visitRoute(entry, 'update'), 'POST', { expectedVersion: 1, bay: 'R2' });
    assert.equal(response.status, 200, 'A resuscitation bay can be prepared before arrival');
    entry = entryOf(response.data, jaan);
    response = await nurse(visitRoute(entry, 'arrive'), 'POST', { expectedVersion: entry.visit.version });
    entry = entryOf(response.data, jaan);
    assert.equal(entry.visit.status, 'Waiting for triage');
    assert.ok(entry.visit.arrivedAt);
    assert.equal((await nurse(visitRoute(entry, 'arrive'), 'POST', { expectedVersion: entry.visit.version })).status, 409);
  } finally { await app.close(); }
});

test('departure: nurses record left-without-being-seen, doctors discharge (reversible) or admit to a ward bed', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-toomas'), doctor = await app.as('demo-mari');
    const arrive = async (age, request = nurse) => {
      const response = await request('/emergency/arrivals', 'POST', { ...unknownArrival, unknown: { name: `Unknown man, about ${age}`, sex: 'Male', age } });
      return board(response.data).find(entry => entry.record.patient.name.endsWith(String(age)));
    };
    let first = await arrive(20);
    const id = first.record.patient.id;
    assert.equal((await nurse(visitRoute(first, 'depart'), 'POST', { expectedVersion: first.visit.version, disposition: 'Home', wristband: id })).status, 403);
    let response = await nurse(visitRoute(first, 'depart'), 'POST', { expectedVersion: first.visit.version, disposition: 'Left without being seen' });
    assert.equal(response.status, 200);
    assert.equal(entryOf(response.data, id), undefined, 'Off the board');
    const closed = recordOf(response.data, id);
    assert.deepEqual([closed.encounters[0].status, closed.encounters[0].dischargeDestination, closed.patient.location.setting], ['Completed', 'Left without being seen', 'Not in care']);

    const transfer = await arrive(25), transferId = transfer.record.patient.id;
    const transferBody = { expectedVersion: transfer.visit.version, disposition: 'Other hospital', wristband: transferId };
    assert.equal((await doctor(visitRoute(transfer, 'depart'), 'POST', transferBody)).status, 400);
    response = await doctor(visitRoute(transfer, 'depart'), 'POST', { ...transferBody, receivingHospital: 'Demo referral hospital', transferReason: 'Specialist treatment' });
    assert.equal(response.status, 200);
    const transferred = recordOf(response.data, transferId).encounters[0];
    assert.equal(transferred.receivingHospital, 'Demo referral hospital');
    assert.equal(transferred.transferReason, 'Specialist treatment');

    let second = await arrive(30);
    response = await nurse(visitRoute(second, 'update'), 'POST', { expectedVersion: second.visit.version, bay: 'M1' });
    second = entryOf(response.data, second.record.patient.id);
    assert.equal((await doctor(visitRoute(second, 'depart'), 'POST', { expectedVersion: second.visit.version, disposition: 'Home', time: '2026-12-04T07:00:00.000Z', wristband: second.record.patient.id })).status, 400, 'Not before arrival');
    response = await doctor(visitRoute(second, 'depart'), 'POST', { expectedVersion: second.visit.version, disposition: 'Home', wristband: second.record.patient.id });
    assert.equal(response.status, 200);
    const discharge = (await doctor(`/patients/${second.record.patient.id}/history`)).data.history.find(item => item.action === 'encounter.discharged');
    assert.ok(discharge.canRevert);
    // Another patient takes the freed bay: the departure cannot be reversed into it.
    const other = await arrive(40);
    response = await nurse(visitRoute(other, 'update'), 'POST', { expectedVersion: other.visit.version, bay: 'M1' });
    assert.equal((await doctor(`/revisions/${discharge.id}/revert`, 'POST', {})).status, 409, 'The bay is taken');
    const moved = entryOf(response.data, other.record.patient.id);
    await nurse(visitRoute(moved, 'update'), 'POST', { expectedVersion: moved.visit.version, bay: 'M2' });
    response = await doctor(`/revisions/${discharge.id}/revert`, 'POST', {});
    assert.equal(response.status, 200);
    assert.ok(entryOf(response.data, second.record.patient.id), 'Reverting the departure returns the patient to the board');

    const third = await arrive(50);
    const admit = { expectedVersion: third.visit.version, disposition: 'Admitted to ward', ward: 'Ward 4B', bed: '11', reason: 'Community-acquired pneumonia', responsibleUserId: 'demo-andres', wristband: third.record.patient.id };
    assert.equal((await doctor(visitRoute(third, 'depart'), 'POST', { ...admit, bed: '12' })).status, 409, 'Occupied ward bed');
    response = await doctor(visitRoute(third, 'depart'), 'POST', admit);
    assert.equal(response.status, 200);
    const admitted = recordOf(response.data, third.record.patient.id);
    assert.deepEqual(admitted.encounters.map(item => [item.type, item.status]), [['Emergency', 'Completed'], ['Inpatient', 'Active']]);
    assert.deepEqual(admitted.patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: '11' });
    // The ED log reads as an admission, naming the ward.
    assert.deepEqual(['label', 'detail'].map(key => admitted.emergency.at(-1).log.at(-1)[key]), ['Admitted from the emergency department', 'Ward 4B']);
  } finally { await app.close(); }
});

test('an exact personal code finds a patient whose chart is withheld; ward staff check the wristband when collecting a sample', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres'), edNurse = await app.as('demo-toomas');
    const registered = await admin('/patients', 'POST', { name: 'Arvo Kuusik', personalCode: '35206222744', contact: { address: null, phone: null, email: null, nextOfKin: null } });
    assert.equal(registered.status, 200);
    const id = registered.data.records.find(item => item.patient.personalCode === '35206222744').patient.id;
    assert.equal(recordOf((await edNurse('/workspace')).data, id).restricted, true);
    assert.deepEqual((await edNurse('/patients?q=35206222744')).data.patients.map(item => item.id), [id]);
    assert.deepEqual((await edNurse('/patients?q=3520622274')).data.patients, [], 'a partial code of a withheld chart finds nothing');
    const order = (await admin('/orders', 'POST', { patientId: maya, testIds: ['crp'], timing: 'tomorrow', priority: 'routine' })).data.orders.at(-1);
    const collect = wristband => admin('/staff', 'POST', { id: `order:${maya}:${order.id}`, patientId: maya, role: 'laboratory', status: 'Collected', wristband });
    assert.equal((await collect('DEMO-2051')).status, 409, 'another patient\'s wristband');
    const collected = await collect(maya);
    assert.equal(collected.status, 200, collected.data.error);
  } finally { await app.close(); }
});

test('an unknown patient is identified on the same case, or the case is added to the identified person’s record', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-toomas');
    let response = await nurse('/emergency/arrivals', 'POST', unknownArrival);
    const first = board(response.data)[0], id = first.record.patient.id;
    const contact = { address: 'Proovi 1, Tallinn', phone: '+000 5550 0999', email: null, nextOfKin: null };
    assert.equal((await nurse(`/patients/${id}/details/contact`, 'PUT', { value: contact })).status, 200, 'Contact details can be added for an unknown patient');
    response = await nurse(`/patients/${id}/identify`, 'POST', { name: 'Peeter Saar', personalCode: '38001085718' });
    assert.equal(response.status, 200);
    const identified = recordOf(response.data, id);
    assert.deepEqual([identified.patient.name, identified.patient.unknown, identified.encounters.length, entryOf(response.data, id).visit.number], ['Peeter Saar', undefined, 1, 'E-0001'], 'No new case is created');

    // The person already has a record: the second unknown case joins it.
    response = await nurse('/patients', 'POST', { name: 'Mari Mets', personalCode: '49403136526', contact });
    const mari = response.data.records.at(-1).patient.id;
    response = await nurse('/emergency/arrivals', 'POST', { ...unknownArrival, unknown: { name: 'Unknown woman, about 30', sex: 'Female', age: 30 } });
    let unknown = board(response.data).find(entry => entry.record.patient.unknown);
    response = await nurse(visitRoute(unknown, 'update'), 'POST', { expectedVersion: unknown.visit.version, bay: 'M3' });
    unknown = entryOf(response.data, unknown.record.patient.id);
    assert.equal((await nurse(`/patients/${unknown.record.patient.id}/identify`, 'POST', { name: 'Mari Mets', personalCode: '49403136526' })).status, 409, 'Identify refuses a code already registered');
    assert.equal((await nurse(`/patients/${mari}/merge`, 'POST', { targetId: unknown.record.patient.id })).status, 409, 'Only a temporary record is merged');
    assert.equal((await (await app.as('demo-kai'))(`/patients/${unknown.record.patient.id}/merge`, 'POST', { targetId: mari })).status, 403);
    response = await nurse(`/patients/${unknown.record.patient.id}/merge`, 'POST', { targetId: mari });
    assert.equal(response.status, 200);
    assert.equal(recordOf(response.data, unknown.record.patient.id), undefined, 'The temporary record is gone');
    const merged = recordOf(response.data, mari);
    assert.deepEqual([merged.encounters.map(item => item.id), merged.patient.location.bay, merged.patient.contact], [[unknown.encounter.id], 'M3', contact]);
    assert.equal(entryOf(response.data, mari).visit.number, unknown.visit.number, 'The same emergency case continues');
    const history = (await nurse(`/patients/${mari}/history`)).data.history.map(item => item.action);
    assert.ok(history.includes('patient.merged') && history.includes('ed.registered'), 'History follows the case');

    // The merge is reversible from the identified person's encounter history.
    const tempId = unknown.record.patient.id, caseId = unknown.encounter.id;
    assert.deepEqual(merged.patient.mergedFrom, [tempId], 'The identified record lists the merged temporary record for its history');
    const alex = await app.as();
    assert.equal((await alex('/notes', 'POST', { patientId: mari, encounterId: caseId, kind: 'clinical', body: 'Reviewed after identification.' })).status, 403, 'Alex has no care relationship yet');
    await alex(`/patients/${mari}/access`, 'POST', { reason: { kind: 'consultation' } });
    assert.equal((await alex('/notes', 'POST', { patientId: mari, encounterId: caseId, kind: 'clinical', body: 'Reviewed after identification.' })).status, 200);
    let revisions = (await nurse(`/patients/${mari}/history`)).data.history;
    const mergeEntry = revisions.find(item => item.action === 'patient.merged');
    assert.equal(mergeEntry.canRevert, true, 'The merge can be reversed');
    assert.equal((await (await app.as('demo-kai'))(`/revisions/${mergeEntry.id}/revert`, 'POST', {})).status, 403, 'Students cannot reverse a merge');
    response = await nurse(`/revisions/${mergeEntry.id}/revert`, 'POST', {});
    assert.equal(response.status, 200);
    const restored = recordOf(response.data, tempId), person = recordOf(response.data, mari);
    assert.ok(restored?.patient.unknown, 'The temporary record is back');
    assert.deepEqual([restored.encounters.map(item => item.id), restored.patient.location.bay, entryOf(response.data, tempId).visit.number], [[caseId], 'M3', unknown.visit.number], 'The case returns with its bay and visit number');
    assert.ok(response.data.records.find(item => item.patient.id === tempId).notes.some(note => note.body === 'Reviewed after identification.'), 'Entries recorded on the case since the merge go back with it');
    assert.deepEqual([person.encounters.length, person.patient.mergedFrom, person.patient.contact], [0, undefined, contact], 'The identified record is as it was before the merge');
    assert.ok(!person.notes.some(note => note.body === 'Reviewed after identification.'));
    revisions = (await nurse(`/patients/${mari}/history`)).data.history;
    assert.equal(revisions.find(item => item.action === 'patient.merged').canRevert, false, 'A reversed merge cannot be reversed again');
    assert.ok(revisions.some(item => item.action === 'patient.unmerged'));
    response = await nurse(`/patients/${tempId}/merge`, 'POST', { targetId: mari });
    assert.equal(response.status, 200, 'The case can be added again');
    assert.deepEqual(recordOf(response.data, mari).encounters.map(item => item.id), [caseId]);

    response = await (await app.as())('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual(board(response.data), [], 'Reset demo clears emergency visits');
  } finally { await app.close(); }
});

test('an ED doctor declares a major incident for every workspace, a head of department stands it down, and an urgent trauma team call opens the chart', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-mari'), nurse = await app.as('demo-toomas'), head = await app.as('demo-mart'), desk = await app.as('demo-registrar'), admin = await app.as(), indrek = await app.as('demo-indrek');
    const incident = (user, body) => user('/emergency/major-incident', 'POST', body);
    const declare = { action: 'declare', note: 'Bus collision on the ring road; 3 casualties' };
    assert.equal((await incident(nurse, declare)).status, 403, 'A nurse is refused');
    assert.equal((await incident(desk, declare)).status, 403, 'The registration desk is refused');
    assert.equal((await incident(doctor, { action: 'declare' })).status, 400, 'A note is required');
    let response = await incident(doctor, declare);
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(['declaredBy', 'endedAt'].map(key => response.data.majorIncident[key]), ['Mari Kask', null]);
    assert.equal((await incident(doctor, declare)).status, 409, 'Declared once');
    assert.equal((await desk('/workspace')).data.majorIncident.note, declare.note, 'Every workspace shows it');
    assert.equal((await incident(nurse, { action: 'stand-down' })).status, 403);
    response = await incident(head, { action: 'stand-down', note: 'All three casualties have left the department' });
    assert.ok(response.data.majorIncident.endedAt, response.data.error);
    assert.equal((await admin('/admin/audit')).data.entries.filter(item => item.action === 'ed.majorIncident').length, 2);

    const save = (user, value) => user('/admin/settings/traumaTeamIds', 'PUT', { value });
    assert.equal((await save(nurse, ['demo-liis'])).status, 403);
    assert.equal((await save(admin, ['demo-liis', 'nobody'])).status, 400);
    assert.equal((await save(admin, ['demo-liis', 'demo-mart', 'demo-indrek'])).status, 200);
    response = await doctor('/emergency/arrivals', 'POST', { ...unknownArrival, unknown: { name: unknownName('Male', 40), sex: 'Male', age: 40 }, complaint: 'Polytrauma' });
    const id = board(response.data).at(-1).record.patient.id;
    const restricted = async () => recordOf((await indrek('/workspace?patient=' + id)).data, id).restricted;
    assert.equal(await restricted(), true, 'No chart before the call');
    await doctor('/teamwork/messages', 'POST', { patientId: id, recipientId: 'demo-indrek', text: 'FYI' });
    assert.equal(await restricted(), true, 'An ordinary message does not open the chart');
    response = await doctor('/teamwork/messages', 'POST', { patientId: id, recipientIds: ['demo-liis', 'demo-mart', 'demo-indrek'], text: 'Trauma team call: Polytrauma', urgent: true });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(await restricted(), undefined, 'The urgent call opens the chart');
  } finally { await app.close(); }
});

test('a child is triaged with bedside PEWS, and the registration desk identifies the unknown child', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-toomas'), desk = await app.as('demo-registrar'), billing = await app.as('demo-billing');
    let response = await nurse('/emergency/arrivals', 'POST', { ...unknownArrival, unknown: { name: unknownName('Female', 9), sex: 'Female', age: 9 }, complaint: 'Deformed left forearm' });
    let entry = board(response.data).at(-1);
    const id = entry.record.patient.id;
    const values = { heartRate: 118, systolic: 100, diastolic: 62, respiratoryRate: 24, spo2: 99, capillaryRefill: 2, respiratoryEffort: 'normal', oxygen: false, temperature: 36.8, weight: 30, consciousness: 'A' };
    response = await nurse(visitRoute(entry, 'triage'), 'POST', { expectedVersion: entry.visit.version, system: 'paediatric', level: 2, complaint: 'Deformed left forearm', values, wristband: id });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(entryOf(response.data, id).visit.triage.score, { name: 'Bedside PEWS', score: 1 }, 'A child stores PEWS, not NEWS2');

    const identify = (user, body) => user(`/patients/${id}/identify`, 'POST', body, 'support');
    assert.equal((await identify(billing, { name: 'Mirtel Sepp', personalCode: '61705114229' })).status, 403);
    assert.equal((await identify(desk, { name: 'Mirtel Sepp', personalCode: '61705114220' })).status, 400, 'Invalid check digit');
    response = await identify(desk, { name: 'Mirtel Sepp', personalCode: '61705114229' });
    assert.equal(response.status, 200, response.data.error);
    const identified = response.data.records[0].patient;
    assert.deepEqual([identified.id, identified.name, identified.personalCode, identified.unknown], [id, 'Mirtel Sepp', '61705114229', undefined]);
  } finally { await app.close(); }
});

test('an ED admission checks the wristband and hands over to the receiving nurse; cancelling the transfer undoes the assignment', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-mari'), wardNurse = await app.as('demo-jaana');
    let response = await doctor('/emergency/arrivals', 'POST', { ...unknownArrival, unknown: { name: 'Unknown man, about 70', sex: 'Male', age: 70 }, complaint: 'Fall at home', flags: [] });
    const entry = board(response.data)[0], id = entry.record.patient.id;
    const admit = { expectedVersion: entry.visit.version, disposition: 'Admitted to ward', ward: 'Ward 4B', bed: null, reason: 'Hip fracture', responsibleUserId: 'demo-mari', receivingNurseId: 'demo-jaana', handoverNote: 'Analgesia given 10:00; nil by mouth.' };
    for (const wristband of ['REG-999999', undefined]) {
      const refused = await doctor(visitRoute(entry, 'depart'), 'POST', { ...admit, wristband });
      assert.deepEqual([refused.status, refused.data.code], [409, 'identification_required'], String(wristband));
    }
    assert.equal((await doctor(visitRoute(entry, 'depart'), 'POST', { ...admit, wristband: id, receivingNurseId: 'demo-eleri' })).status, 400, 'The receiving nurse must be a nurse');
    response = await doctor(visitRoute(entry, 'depart'), 'POST', { ...admit, wristband: id });
    assert.equal(response.status, 200, response.data.error);
    const visit = recordOf(response.data, id).emergency.find(item => item.encounterId === entry.encounter.id);
    assert.deepEqual([visit.transfer.receivingNurse, visit.transfer.handoverNote], ['Jaana Ilves', admit.handoverNote]);
    assert.deepEqual(response.data.assignments.find(item => item.patientId === id).staffIds, ['demo-mari', 'demo-jaana']);
    const seen = recordOf((await wardNurse('/workspace')).data, id);
    assert.ok(!seen.restricted, 'The receiving nurse reads the chart');
    assert.deepEqual(seen.patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: null });
    response = await doctor(visitRoute(entry, 'cancel-transfer'), 'POST', { expectedVersion: visit.version, reason: 'Wrong ward' });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.assignments.find(item => item.patientId === id)?.staffIds ?? [], [], 'The assignment made with the admission is undone');
  } finally { await app.close(); }
});
