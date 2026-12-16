import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { patientRecords } from '../ehr/model.js';
import { getWardBeds, departments } from '../ehr/wards.js';
import { demoPassword } from '../server/ehr-security.mjs';
import { checkValues, checkFields, checkEntry, kinds } from '../ehr/specialties.js';

// SIM14 P5 and P6: a registered newborn is admitted to the NICU from the time of birth, and the mother sees the child in the portal.
const nora = 'DEMO-2062', maya = 'DEMO-2048';
const codeOf = id => patientRecords.find(record => record.patient.id === id).patient.personalCode;
const ago = hours => new Date(Date.parse('2026-12-04T10:30:00+02:00') - hours * 3600000).toISOString();
const nicu = departments.flatMap(department => department.wards).find(ward => ward.id === 'nicu');

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-newborn-'));
  const api = createEhrApi({ databasePath: path.join(directory, 'ehr') });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}/api/ehr`;
  const session = () => {
    let cookie;
    return async (route, body, method = body === undefined ? 'GET' : 'POST') => {
      const response = await fetch(origin + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
  };
  const staff = async userId => { const request = session(); assert.equal((await request('/session', { userId, password: demoPassword })).status, 200); return request; };
  const portal = async personalCode => { const request = session(); assert.equal((await request('/portal/session', { personalCode })).status, 200); return request; };
  return { session, staff, portal, async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}
const recordOf = (data, id) => data.records.find(item => item.patient.id === id);
const latest = (data, id, kind) => recordOf(data, id).specialties.filter(item => item.kind === kind).at(-1);

// Birth record → personal code → newborn registration, as a doctor would do it from the mother's chart.
async function registerNewborn(doctor, reserve = false) {
  assert.equal((await doctor(`/patients/${nora}/access`, { reason: { kind: 'treatment' } })).status, 200);
  if (reserve) {
    const input = { patientId: nora, ward: nicu.label, bed: getWardBeds('nicu', patientRecords, {}).find(item => item.status === 'Available').number,
      from: '2026-12-04', nights: 2, expectedAt: ago(-1), reason: 'Expected newborn' };
    assert.equal((await doctor('/bed-bookings', input)).status, 409);
    const labour = await doctor('/specialties', { patientId: nora, encounterId: 'current', kind: 'labour', values: { onset: 'Spontaneous', start: ago(8) } });
    assert.equal(labour.status, 200, labour.data.error);
    assert.equal((await doctor('/bed-bookings', { ...input, expectedAt: ago(2) })).status, 400);
    const booked = await doctor('/bed-bookings', input);
    assert.equal(booked.status, 200, booked.data.error);
    assert.equal((await doctor('/bed-bookings/' + booked.data.bedBookings.at(-1).id + '/admit', { expectedVersion: 1 })).status, 409);
  }
  const values = { birthTime: ago(2), fullDilatation: ago(2.5), placentaTime: ago(1.8), mode: 'Emergency caesarean section', caesareanCategory: '2', bloodLossMl: 1800, perineum: 'Not applicable (caesarean)', babySex: 'Male', weightG: 2050, lengthCm: 44, headCm: 31, apgar1: 5, apgar5: 7 };
  let { data, status } = await doctor('/specialties', { patientId: nora, encounterId: 'current', kind: 'birth', values });
  assert.equal(status, 200, data.error);
  const birth = latest(data, nora, 'birth');
  for (const [action, version] of [['sign', 1], ['request-code', 2], ['confirm-code', 3], ['newborn', 4]]) {
    ({ status, data } = await doctor(`/specialties/${birth.id}/${action}`, { expectedVersion: version }));
    assert.equal(status, 200, `${action}: ${data.error}`);
  }
  assert.equal(data.registeredPatientId, latest(data, nora, 'birth').newbornId);
  return { data, babyId: latest(data, nora, 'birth').newbornId, birthTime: values.birthTime };
}

test('a registered newborn is admitted to the NICU from the time of birth, and mother and baby charts link to each other', async () => {
  const app = await fixture();
  try {
    const doctor = await app.staff('demo-andres');
    const { data, babyId, birthTime } = await registerNewborn(doctor, true);
    assert.equal(data.bedBookings.at(-1).patientId, babyId);
    // The link is in both charts' records: the newborn record names the mother, the birth record names the newborn.
    assert.equal(latest(data, babyId, 'newborn').motherId, nora);
    assert.equal(latest(data, nora, 'birth').newbornId, babyId);

    const bed = data.bedBookings.at(-1).bed;
    const admit = body => doctor(`/patients/${babyId}/encounters`, { type: 'Inpatient', ward: nicu.label, bed, reason: 'Preterm newborn, CPAP', responsibleUserId: 'demo-andres', ...body });
    assert.equal((await admit({ start: ago(-1) })).status, 400, 'not in the future');
    assert.equal((await admit({ start: ago(25) })).status, 400, 'at most 24 hours back');
    assert.equal((await admit({ start: ago(2.5) })).status, 400, 'not before the birth');
    assert.equal((await admit({ start: 'yesterday' })).status, 400);
    assert.equal((await doctor(`/patients/${babyId}/encounters`, { type: 'Outpatient', clinic: 'Internal medicine', room: 'Consultation 1', reason: 'Check', responsibleUserId: 'demo-andres', start: birthTime })).status, 400, 'only an admission is dated back');
    const nurse = await app.staff('demo-jaana');
    assert.equal((await nurse(`/patients/${babyId}/encounters`, { type: 'Inpatient', ward: nicu.label, bed, reason: 'Preterm newborn', responsibleUserId: 'demo-andres', start: birthTime })).status, 403, 'admission rights are unchanged');

    const admitted = await admit({ start: birthTime });
    assert.equal(admitted.status, 200, admitted.data.error);
    assert.equal(admitted.data.bedBookings.at(-1).status, 'Admitted');
    const baby = recordOf(admitted.data, babyId), stay = baby.encounters.find(item => item.type === 'Inpatient');
    assert.deepEqual([stay.status, stay.start, baby.patient.location.ward, baby.patient.location.bed], ['Active', birthTime, nicu.label, bed]);
  } finally { await app.close(); }
});

test('portal: a mother switches to her child’s view; anyone else is refused and nothing of hers leaks into it', async () => {
  const app = await fixture();
  try {
    const doctor = await app.staff('demo-andres');
    const { babyId } = await registerNewborn(doctor);
    const mother = await app.portal(codeOf(nora));
    const own = (await mother('/portal/me')).data;
    assert.equal(own.children.length, 1);
    assert.equal(own.children[0].id, babyId);

    const child = await mother(`/portal/children/${babyId}`);
    assert.equal(child.status, 200, child.data.error);
    assert.equal(child.data.child, true);
    assert.equal(child.data.patient.name, own.children[0].name);
    assert.notEqual(child.data.patient.personalCode, codeOf(nora));
    assert.ok(!JSON.stringify(child.data).includes(codeOf(nora)), 'the mother’s personal code is not in the child’s view');
    assert.deepEqual([child.data.medications, child.data.homeMedications, child.data.documents, child.data.messages], [[], [], [], []], 'the mother’s medicines, documents and messages stay out');
    assert.deepEqual(child.data.children, own.children, 'the switcher keeps the parent’s list');
    // The parent's view is logged in the child's access log.
    assert.ok(child.data.access.some(item => item.action === 'record.portal' && item.role === 'parent' && item.userName.startsWith('Nora Williams')));

    assert.equal((await mother(`/portal/children/${maya}`)).status, 403, 'an adult who is not her child');
    assert.equal((await mother('/portal/children/NO-SUCH-PATIENT')).status, 403);
    const other = await app.portal(codeOf(maya));
    assert.deepEqual((await other('/portal/me')).data.children, []);
    assert.equal((await other(`/portal/children/${babyId}`)).status, 403, 'an unrelated portal patient');
    assert.equal((await app.session()(`/portal/children/${babyId}`)).status, 401, 'no portal session');
    // Staff access to the newborn's chart is unchanged by the parent's portal views.
    const unrelated = await app.staff('demo-jaana');
    assert.equal(recordOf((await unrelated('/workspace')).data, babyId).restricted, true);
  } finally { await app.close(); }
});

test('portal: without a newborn record, a child under 18 links to the parent by a next-of-kin entry with the parent’s name and phone', async () => {
  const app = await fixture();
  try {
    const doctor = await app.staff('demo-andres');
    const kin = phone => ({ address: null, phone: null, email: null, nextOfKin: { name: 'Nora Williams', relation: 'Parent', phone } });
    const register = async (name, personalCode, contact) => { const result = await doctor('/patients', { name, personalCode, contact }); assert.equal(result.status, 200, result.data.error); return result.data.registeredPatientId; };
    const childId = await register('Lily Williams', '62003150120', kin('+000 5550 0301'));
    const strangerId = await register('Leo Namesake', '52007040235', kin('+000 5550 9999'));
    const mother = await app.portal(codeOf(nora));
    assert.deepEqual((await mother('/portal/me')).data.children.map(item => item.id), [childId]);
    assert.equal((await mother(`/portal/children/${childId}`)).status, 200);
    assert.equal((await mother(`/portal/children/${strangerId}`)).status, 403, 'the phone must match too');
  } finally { await app.close(); }
});

// SIM14 F8 (2M4, 0A3): caesarean category, and the antenatal pre-eclampsia screen in a pregnancy visit entry.
test('a caesarean names its category; a vaginal birth drops it; a pregnancy visit records dipstick protein and symptoms', () => {
  const now = '2026-12-04T10:30:00+02:00';
  const birth = { birthTime: ago(2), mode: 'Emergency caesarean section', bloodLossMl: 900, perineum: 'Not applicable (caesarean)', babySex: 'Female', weightG: 2900, lengthCm: 48, apgar1: 8, apgar5: 9 };
  const context = { record: { patient: { sex: 'Female' } }, now };
  assert.throws(() => checkValues('birth', birth, context), /caesarean category/);
  assert.throws(() => checkValues('birth', { ...birth, caesareanCategory: '5' }, context), /Caesarean category/);
  assert.equal(checkValues('birth', { ...birth, caesareanCategory: '1' }, context).caesareanCategory, '1');
  assert.equal(checkValues('birth', { ...birth, mode: 'Spontaneous vaginal', perineum: 'Intact', caesareanCategory: '1' }, context).caesareanCategory, null);
  const entry = checkEntry('pregnancy', checkFields(kinds.pregnancy.entries, { time: ago(1), systolic: 162, diastolic: 108, urineProtein: '2+', symptoms: ['Headache', 'Visual disturbance'] }));
  assert.deepEqual([entry.urineProtein, entry.symptoms], ['2+', ['Headache', 'Visual disturbance']]);
  assert.throws(() => checkFields(kinds.pregnancy.entries, { time: ago(1), symptoms: ['Fever'] }), /Symptoms/);
  assert.throws(() => checkFields(kinds.pregnancy.entries, { time: ago(1), urineProtein: '5+' }), /Urine protein/);
});

// SIM14 F8 (5K2, 5K3, 5Pt1, 5Pt3): newborn screening, a vaccination recorded from the chart, and what the parent sees.
test('newborn screening and a BCG vaccination are recorded; the parent sees the vaccination and no orders of the finished stay', async () => {
  const app = await fixture();
  try {
    const doctor = await app.staff('demo-andres');
    let { data, babyId, birthTime } = await registerNewborn(doctor);
    const newborn = latest(data, babyId, 'newborn');
    assert.equal(latest(data, nora, 'birth').values.caesareanCategory, '2');
    const screening = { feeding: 'Breastfeeding', hearingRight: 'Pass', hearingLeft: 'Refer (repeat the test)', metabolicSample: 'Sample sent to the screening laboratory', metabolicAt: ago(1), vitaminK: true, note: null };
    assert.equal((await doctor(`/specialties/${newborn.id}`, { expectedVersion: newborn.version, values: { ...screening, hearingLeft: 'Maybe' } }, 'PUT')).status, 400);
    assert.equal((await doctor(`/specialties/${newborn.id}`, { expectedVersion: newborn.version, values: { ...screening, hearing: true } }, 'PUT')).status, 400, 'the old tick box is gone');
    assert.equal((await doctor(`/specialties/${newborn.id}`, { expectedVersion: newborn.version, values: { ...screening, metabolicAt: ago(-1) } }, 'PUT')).status, 400, 'not in the future');
    let response = await doctor(`/specialties/${newborn.id}`, { expectedVersion: newborn.version, values: screening }, 'PUT');
    assert.equal(response.status, 200, response.data.error);
    assert.equal(latest(response.data, babyId, 'newborn').values.hearingLeft, 'Refer (repeat the test)');

    const bed = getWardBeds('nicu', response.data.records, response.data.bedStatuses).find(item => item.status === 'Available').number;
    response = await doctor(`/patients/${babyId}/encounters`, { type: 'Inpatient', ward: nicu.label, bed, reason: 'Preterm newborn', responsibleUserId: 'demo-andres', start: birthTime });
    assert.equal(response.status, 200, response.data.error);
    const stay = recordOf(response.data, babyId).encounters.find(item => item.type === 'Inpatient');
    const bcg = { vaccine: 'BCG (tuberculosis)', givenAt: ago(0.5), doseNumber: 1, doseMl: 0.05, site: 'Left upper arm', batch: 'BCG-2026', payer: 'Health Insurance Fund' };
    const send = input => doctor('/interop/exchange', { type: 'imu-notice', patientId: babyId, encounterId: stay.id, input, clientRef: 'bcg' });
    assert.equal((await send({ ...bcg, givenAt: ago(-1) })).status, 400, 'not in the future');
    assert.equal((await send({ ...bcg, site: 'Nose' })).status, 400);
    assert.equal((await send({ ...bcg, doseMl: 5 })).status, 400);
    response = await send(bcg);
    assert.equal(response.status, 200, response.data.error);
    const row = response.data.interop.rows.find(item => item.kind === 'immunisation' && item.patientId === babyId);
    assert.deepEqual([row.vaccine, row.givenAt, row.doseMl, row.site], ['BCG (tuberculosis)', bcg.givenAt, 0.05, 'Left upper arm']);
    const unrelated = await app.staff('demo-jaana');
    assert.notEqual((await unrelated('/interop/exchange', { type: 'imu-notice', patientId: babyId, encounterId: stay.id, input: { ...bcg, doseNumber: 2 } })).status, 200, 'a nurse outside the care team cannot record it');

    response = await doctor('/medications', { patientId: babyId, encounterId: stay.id, drugId: 'phytomenadione', route: 'Intramuscular', dose: '1 mg', frequency: 'Once', indication: 'Vitamin K prophylaxis' });
    assert.equal(response.status, 200, response.data.error);
    const mother = await app.portal(codeOf(nora));
    let child = (await mother(`/portal/children/${babyId}`)).data;
    assert.deepEqual(child.vaccinations, [{ vaccine: 'BCG (tuberculosis)', doseNumber: 1, at: bcg.givenAt }]);
    assert.ok(child.medications.some(item => item.name.startsWith('Phytomenadione')), 'during the stay');
    response = await doctor(`/patients/${babyId}/encounters/${stay.id}/discharge`, { destination: 'Home', confirmWarnings: true });
    assert.equal(response.status, 200, response.data.error);
    child = (await mother(`/portal/children/${babyId}`)).data;
    assert.deepEqual(child.medications, [], 'an order of the finished stay is not current');
  } finally { await app.close(); }
});

// SIM14 F5 (3K3, 3K2): a newborn's observations raise no NEWS2 alert work item; adult ranges and NEWS2 do not apply.
test('a newborn in the NICU gets no NEWS2 alert from neonatal observations', async () => {
  const app = await fixture();
  try {
    const doctor = await app.staff('demo-andres');
    const { data, babyId, birthTime } = await registerNewborn(doctor);
    const bed = getWardBeds('nicu', data.records, data.bedStatuses).find(item => item.status === 'Available').number;
    assert.equal((await doctor(`/patients/${babyId}/encounters`, { type: 'Inpatient', ward: nicu.label, bed, reason: 'Preterm newborn, CPAP', responsibleUserId: 'demo-andres', start: birthTime })).status, 200);
    const response = await doctor('/vitals', { patientId: babyId, time: ago(0.5), values: { heartRate: 152, respiratoryRate: 58, spo2: 93, oxygen: true, systolic: 58, diastolic: 32, temperature: 36.6, consciousness: 'A', capillaryGlucose: 2.4, weight: 2.045 } });
    assert.equal(response.status, 200, response.data.error);
    assert.ok(!response.data.tasks.some(task => task.patientId === babyId && task.kind === 'deterioration'), 'no NEWS2 alert work item for a newborn');
    assert.equal(recordOf(response.data, babyId).vitals.at(-1).values.weight, 2.045, 'a weight to the gram');
    const values = { heartRate: 140, respiratoryRate: 42, spo2: 96, oxygen: true, fio2: 50, systolic: 67, diastolic: 36, capillaryRefill: 3, respiratoryEffort: 'normal' };
    const set = { patientId: babyId, time: ago(0.25), values };
    assert.equal((await doctor('/vitals', { ...set, values: { ...values, fio2: 150 } })).status, 400);
    const alert = await doctor('/vitals', set);
    assert.equal(alert.status, 200, alert.data.error);
    const task = alert.data.tasks.find(item => item.patientId === babyId && item.kind === 'deterioration');
    assert.equal(task.pews, 8);
    assert.equal(task.news2, undefined);
    assert.match(task.label, /Bedside PEWS/);
  } finally { await app.close(); }
});

test('SIM14 2N10: the newborn takes the provisional name the registering user sends; an invalid name is refused', async () => {
  const app = await fixture();
  try {
    const doctor = await app.staff('demo-andres');
    assert.equal((await doctor(`/patients/${nora}/access`, { reason: { kind: 'treatment' } })).status, 200);
    let { data } = await doctor('/specialties', { patientId: nora, encounterId: 'current', kind: 'birth', values: { birthTime: ago(2), mode: 'Spontaneous vaginal', bloodLossMl: 300, perineum: 'Intact', babySex: 'Female', weightG: 3100, lengthCm: 50, apgar1: 9, apgar5: 10 } });
    const birth = latest(data, nora, 'birth');
    for (const [action, version] of [['sign', 1], ['request-code', 2], ['confirm-code', 3]]) ({ data } = await doctor(`/specialties/${birth.id}/${action}`, { expectedVersion: version }));
    assert.equal((await doctor(`/specialties/${birth.id}/newborn`, { expectedVersion: 4, name: 'x'.repeat(81) })).status, 400);
    ({ data } = await doctor(`/specialties/${birth.id}/newborn`, { expectedVersion: 4, name: 'Vastsündinu Williams' }));
    assert.equal(recordOf(data, latest(data, nora, 'birth').newbornId).patient.name, 'Vastsündinu Williams');
  } finally { await app.close(); }
});

test('SIM14 4O17, 0A2, 4O1, 2N9: the birth ends the pregnancy badge; an RhD-negative mother is reminded of anti-D; the baby header shows the birth length', async () => {
  const { specialtyBadges, antiDDue } = await import('../ehr/specialties.js');
  const { headerMeasurements } = await import('../ehr/patient-context.js');
  const now = '2026-12-04T10:30:00+02:00', birthTime = ago(2);
  const pregnancy = { id: 'P', kind: 'pregnancy', status: 'Active', values: { lmp: '2026-04-20', rhesus: 'Negative' } };
  const mother = { patient: { id: 'M', sex: 'Female', age: 30 }, specialties: [pregnancy], medications: [], doseRecords: [] };
  const ownBadges = (...args) => specialtyBadges(...args).filter(badge => !badge.text.startsWith('Screening'));
  assert.deepEqual(ownBadges(mother, now).map(badge => badge.text), ['Pregnancy {weeks}+{days} weeks · RhD negative']);
  const birth = { id: 'B', kind: 'birth', status: 'Signed', values: { birthTime }, newbornId: 'N' };
  const baby = { patient: { id: 'N', bloodType: 'Unknown' } }, delivered = { ...mother, specialties: [pregnancy, birth] };
  const badges = ownBadges(delivered, now, { records: [baby] });
  assert.deepEqual(badges.map(badge => [badge.text, badge.id]), [['RhD negative · anti-D due by {time}', 'B']], 'unknown baby group: anti-D due; no pregnancy badge');
  const result = group => ({ patientId: 'N', status: 'Released', groupScreen: { bloodGroup: group, dat: 'Negative' } });
  assert.equal(antiDDue(delivered, { records: [baby], labResults: [result('A-')] }), null, 'an RhD-negative baby needs no anti-D');
  assert.ok(antiDDue(delivered, { records: [baby], labResults: [result('A+')] }));
  const given = { ...delivered, medications: [{ id: 'AD', drugId: 'anti-d' }], doseRecords: [{ medicationId: 'AD', action: 'given', time: ago(1) }] };
  assert.equal(antiDDue(given, { records: [baby] }), null, 'a recorded dose ends the reminder');
  assert.equal(antiDDue({ ...delivered, specialties: [{ ...pregnancy, values: { ...pregnancy.values, rhesus: 'Positive' } }, birth] }, { records: [baby] }), null);
  const newborn = { patient: { id: 'N', age: 0 }, specialties: [{ kind: 'newborn', birth: { birthTime, weightG: 2050, lengthCm: 43 } }], vitals: [], observations: [] };
  assert.deepEqual([headerMeasurements(newborn, { now }).weight.value, headerMeasurements(newborn, { now }).height.value], [2.05, 43]);
});
