import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { installChemotherapy, courseFields, courseContent, prescribeCourse } from '../ehr/chemotherapy-view.js';
import { patientRecords, demoNow, tallinnDate, tallinnTimeToISO } from '../ehr/model.js';

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehr-oncology-medication-')), databasePath = path.join(directory, 'ehr');
  assert.equal(path.dirname(directory), path.resolve(tmpdir()));
  const api = createEhrApi({ databasePath });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let cookie;
  const call = async (route, body, method = body === undefined ? 'GET' : 'POST') => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/ehr${route}`, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
    return { status: response.status, data: await response.json() };
  };
  return { call, databasePath, async close() {
    await new Promise(resolve => server.close(resolve));
    api.close();
    await rm(directory, { recursive: true, force: true });
  } };
}

test('oncology uses the shared prescription composer with the course patient and next cycle start', () => {
  const course = { id: 'TEST-COURSE', patientId: 'DEMO-2051', label: 'FOLFOX', regimen: '', drugs: 'FOLFOX', supportive: 'Ondansetron 8 mg Oral Every 8 hours as needed', cycles: [{ number: 1, date: '2026-12-07', status: 'Planned' }] };
  const opened = [];
  installChemotherapy({ records: () => patientRecords, state: { infectionOncology: { rows: [course] }, currentUser: { role: 'doctor' } }, date: value => value, showPatientMedications: (...args) => opened.push(args) });
  assert.doesNotMatch(courseFields(course.patientId), /io-support-/);
  assert.match(courseContent(course), /data-io-prescribe="TEST-COURSE"/);
  prescribeCourse(course.id);
  assert.deepEqual(opened[0], [course.patientId, { encounterId: null, startAt: tallinnTimeToISO('2026-12-07T09:00'), indication: course.label }]);
  course.cycles[0].date = '2026-12-03';
  prescribeCourse(course.id);
  assert.equal(opened[1][1].startAt, demoNow, 'A cycle in the past cannot schedule a prescription in the past');
});

test('course planning keeps recommendations separate; explicit supportive orders use central medication validation', async () => {
  const app = await fixture(), { call } = app;
  try {
    assert.equal((await call('/session', { userId: 'demo-andres', password: demoPassword })).status, 200);
    const patientId = 'DEMO-2051', body = { patientId, encounterId: null, protocolId: 'FOLFOX', start: '2026-12-07', cycles: 2, heightCm: 180, weightKg: 80 };
    const record = data => data.records.find(item => item.patient.id === patientId);
    const before = await call('/workspace');
    const planned = await call('/oncology/courses', body);
    assert.equal(planned.status, 200);
    assert.equal(planned.data.infectionOncology.rows.filter(item => item.type === 'course').at(-1).encounterId, null, 'No visit means unlinked, not the concurrent inpatient stay');
    assert.equal(record(planned.data).medications.length, record(before.data).medications.length, 'Planning does not silently prescribe the protocol recommendation');
    const supportiveMedication = { drugId: 'ondansetron', dose: '8 mg', route: 'Oral', frequency: 'Every 8 hours as needed', startAt: tallinnTimeToISO('2026-12-07T09:00') };
    assert.equal((await call('/oncology/courses', { ...body, supportiveMedication })).status, 400, 'An unlinked course cannot silently prescribe onto another stay');
    const explicit = await call('/oncology/courses', { ...body, encounterId: 'current', supportiveMedication });
    assert.equal(explicit.status, 200);
    const course = explicit.data.infectionOncology.rows.filter(item => item.type === 'course').at(-1);
    const prescription = record(explicit.data).medications.find(item => course.supportiveMedicationIds.includes(item.id));
    assert.equal(prescription.drugId, 'ondansetron');
    assert.equal(prescription.encounterId, course.encounterId, 'An explicit supportive prescription belongs to the chosen course visit');
    assert.equal(prescription.status, 'Scheduled');
    assert.equal(prescription.start, supportiveMedication.startAt);
    assert.ok(prescription.decisionSupport, 'Central decision support decorates oncology prescriptions');
    const duplicate = await call('/oncology/courses', { ...body, encounterId: 'current', supportiveMedication });
    assert.equal(duplicate.status, 409);
    const after = await call('/workspace');
    assert.equal(after.data.infectionOncology.rows.filter(item => item.type === 'course').length, explicit.data.infectionOncology.rows.filter(item => item.type === 'course').length, 'Rejected medication rolls back the course');
    assert.equal((await call('/oncology/courses', { ...body, startOutpatientVisit: 'yes' })).status, 400, 'Starting a visit requires a boolean');
    assert.equal((await call('/oncology/courses', { ...body, encounterId: 'current', startOutpatientVisit: true })).status, 400, 'Existing and new visit choices are mutually exclusive');
    const invalid = await call('/oncology/courses', { ...body, startOutpatientVisit: true, supportiveMedication: { ...supportiveMedication, drugId: 'omeprazole', dose: 'invalid' } });
    assert.equal(invalid.status, 400);
    assert.equal(record((await call('/workspace')).data).encounters.length, record(after.data).encounters.length, 'A refused supportive prescription also rolls back the new visit');
    const started = await call('/oncology/courses', { ...body, startOutpatientVisit: true, supportiveMedication: { ...supportiveMedication, encounterId: 'current', drugId: 'omeprazole', dose: '20 mg', frequency: 'Once daily' } });
    assert.equal(started.status, 200, started.data.error);
    const outpatientCourse = started.data.infectionOncology.rows.filter(item => item.type === 'course').at(-1);
    const outpatientVisit = record(started.data).encounters.find(item => item.id === outpatientCourse.encounterId);
    assert.deepEqual([outpatientVisit.type, outpatientVisit.status], ['Outpatient', 'Active']);
    assert.equal(tallinnDate(outpatientVisit.start), tallinnDate(demoNow), 'Starting a visit starts today, independently of the future cycle date');
    assert.deepEqual(record(started.data).patient.location, record(before.data).patient.location, 'The inpatient ward bed remains unchanged');
    assert.equal(record(started.data).encounters.find(item => item.id === 'current').status, 'Active');
    assert.equal(record(started.data).medications.find(item => outpatientCourse.supportiveMedicationIds.includes(item.id)).encounterId, outpatientVisit.id, 'A nested medication cannot override the selected course visit');
  } finally {
    await app.close();
  }
});

test('prescriptions keep an explicit scheduled visit beside an admission and preserve it on replacement', async () => {
  const app = await fixture(), { call } = app, patientId = 'DEMO-2051';
  const db = new PostgresDatabase(app.databasePath);
  const visit = { id: 'TEST-ONCOLOGY-VISIT', label: 'Oncology day treatment', type: 'Outpatient', status: 'Scheduled', start: tallinnTimeToISO('2026-12-07T09:00'), end: null, location: 'Oncology day unit', reason: 'FOLFOX' };
  const saveVisit = (patient, encounter) => db.prepare('INSERT INTO encounters (patient_id,id,data) VALUES (?,?,?) ON CONFLICT(patient_id,id) DO UPDATE SET data=excluded.data').run(patient, encounter.id, JSON.stringify(encounter));
  const own = data => data.records.find(item => item.patient.id === patientId);
  const order = { patientId, encounterId: visit.id, drugId: 'ondansetron', dose: '8 mg', route: 'Oral', frequency: 'Every 8 hours as needed', startAt: visit.start };
  try {
    saveVisit(patientId, visit);
    saveVisit('DEMO-2048', { ...visit, id: 'OTHER-PATIENT-VISIT' });
    saveVisit(patientId, { ...visit, id: 'CANCELLED-VISIT', status: 'Cancelled' });
    saveVisit(patientId, { ...visit, id: 'COMPLETED-VISIT', status: 'Completed' });
    assert.equal((await call('/session', { userId: 'demo-andres', password: demoPassword })).status, 200);
    const courseBody = { patientId, encounterId: visit.id, protocolId: 'FOLFOX', start: '2026-12-07', cycles: 1, heightCm: 180, weightKg: 80 };
    for (const encounterId of ['missing', 'OTHER-PATIENT-VISIT', 'CANCELLED-VISIT', 'COMPLETED-VISIT', null]) {
      assert.equal((await call('/medications', { ...order, encounterId })).status, 400, `New orders reject ${encounterId}`);
      if (encounterId !== null) assert.equal((await call('/oncology/courses', { ...courseBody, encounterId })).status, 400, `Courses reject ${encounterId}`);
    }
    const planned = await call('/oncology/courses', courseBody);
    assert.equal(planned.status, 200, planned.data.error);
    assert.equal(planned.data.infectionOncology.rows.filter(item => item.type === 'course').at(-1).encounterId, visit.id, 'A course keeps the selected scheduled visit beside the inpatient stay');
    const placed = await call('/medications', order);
    assert.equal(placed.status, 200, placed.data.error);
    let medication = own(placed.data).medications.find(item => item.drugId === 'ondansetron');
    assert.deepEqual([medication.encounterId, medication.status], [visit.id, 'Scheduled']);
    assert.equal(own(placed.data).encounters.find(item => item.id === 'current').status, 'Active', 'The inpatient stay remains open');
    const { encounterId, ...withoutEncounter } = order;
    const defaultOrder = await call('/medications', { ...withoutEncounter, drugId: 'paracetamol', dose: '500 mg', frequency: 'Every 6 hours as needed' });
    assert.equal(defaultOrder.status, 200, defaultOrder.data.error);
    assert.equal(own(defaultOrder.data).medications.find(item => item.drugId === 'paracetamol').encounterId, 'current', 'Omitted encounter keeps the existing default');
    assert.equal((await call('/medications/' + medication.id, { ...order, dose: '4 mg', encounterId: 'current' }, 'PUT')).status, 400, 'A replacement cannot move to another stay');
    saveVisit(patientId, { ...visit, status: 'Completed' });
    const changed = await call('/medications/' + medication.id, { ...withoutEncounter, dose: '4 mg' }, 'PUT');
    assert.equal(changed.status, 200, changed.data.error);
    medication = own(changed.data).medications.find(item => item.replaces === medication.id);
    assert.equal(medication.encounterId, visit.id, 'Replacing a retained current prescription preserves its original completed visit');
    saveVisit(patientId, visit);
    assert.equal((await call('/session', { userId: 'demo-jaana', password: demoPassword })).status, 200);
    const plannedCall = { ...order, drugId: 'omeprazole', dose: '20 mg', frequency: 'Once daily', orderedById: 'demo-andres', mode: 'Telephone' };
    for (const startAt of [undefined, tallinnTimeToISO('2026-12-07T08:59')]) {
      assert.equal((await call('/medications/verbal', { ...plannedCall, startAt })).status, 400, 'A call for a scheduled visit cannot initiate treatment before the visit');
    }
    const received = tallinnTimeToISO('2026-12-04T10:20');
    const beforeVisit = await call('/medications/verbal', { ...plannedCall, receivedAt: received, readBack: true, drugId: 'thiamine', dose: '100 mg', route: 'IV', frequency: 'Once' });
    assert.equal(beforeVisit.status, 200, beforeVisit.data.error);
    const future = own(beforeVisit.data).medications.find(item => item.verbalOrder?.receivedAt === received);
    assert.deepEqual([future.encounterId, future.status, future.start], [visit.id, 'Scheduled', visit.start]);
    const verbal = await call('/medications/verbal', { ...order, drugId: 'omeprazole', dose: '20 mg', frequency: 'Once daily', orderedById: 'demo-andres', mode: 'Telephone' });
    assert.equal(verbal.status, 200, verbal.data.error);
    assert.equal(own(verbal.data).medications.find(item => item.drugId === 'omeprazole').encounterId, visit.id, 'Verbal prescriptions honor the same visit');
  } finally {
    db.close();
    await app.close();
  }
});
