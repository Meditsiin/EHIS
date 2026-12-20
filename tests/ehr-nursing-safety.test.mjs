// Nursing safety: a NEWS2 alert prompts the nurse to notify the right doctor, and chest drain output is charted.
// All data is fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { installNursing, offerEscalation, openEscalationResponse } from '../ehr/nursing-view.js';
import { seedNursingConfig, deviceType, drainOutput } from '../ehr/nursing.js';
import { demoNow, getDemoNow } from '../ehr/model.js';

const sick = { heartRate: 132, systolic: 84, diastolic: 50, respiratoryRate: 32, spo2: 88, temperature: 39.4, oxygen: true, consciousness: 'V' };
const people = [{ id: 'doc-ed', name: 'Emergency Doctor', role: 'doctor' }, { id: 'doc-resp', name: 'Responsible Doctor', role: 'doctor' }, { id: 'nurse-ed', name: 'Emergency Nurse', role: 'nurse' }];
const edRecord = (visitDoctor, responsible = 'doc-resp') => ({
  patient: { id: 'TEMP-9001', name: 'Test Child', location: { setting: 'Emergency' } },
  encounters: [{ id: 'ENC-ED', type: 'Emergency', status: 'Active', start: demoNow, responsibleUserId: responsible }],
  emergency: [{ encounterId: 'ENC-ED', doctorId: visitDoctor, status: 'In treatment' }],
  vitals: [{ id: 'V1', time: demoNow, values: sick }], notes: [], medications: [], specialties: [],
});
// Opens the escalation prompt for the record and returns the dialogs it opened.
function escalationDialogs(record, user, entry) {
  const previous = [globalThis.document, globalThis.addEventListener], dialogs = [];
  globalThis.document = { head: { append() {} }, createElement: () => ({}), addEventListener() {} };
  globalThis.addEventListener = () => {};
  try {
    const state = { currentUser: user, demoUsers: people, teams: [], assignments: [], tasks: [], settings: {}, nursing: { entries: entry ? [entry] : [], config: seedNursingConfig } };
    installNursing({ state, root: { addEventListener() {} }, dialog: { addEventListener() {} }, record: () => record, records: () => [record], stamp: String, date: String, time: String, patientIdentity: () => '',
      timeField: id => `<input id="${id}"/>`, openDialog: (title, body) => dialogs.push(body) });
    if (entry) {
      state.nursingPatientId = 'other-patient';
      assert.equal(openEscalationResponse(entry.id, 'other-patient'), false);
      assert.equal(openEscalationResponse(entry.id, record.patient.id), true);
      assert.equal(state.nursingPatientId, record.patient.id);
    } else offerEscalation(record.patient.id, demoNow);
    return dialogs;
  } finally { [globalThis.document, globalThis.addEventListener] = previous; }
}
const escalate = (record, user = people[2]) => escalationDialogs(record, user).map(body => body.match(/id="nu-called-id" data-staff-value="nu-called-id" value="([^"]*)"/)?.[1]);

test('the doctor responding to a nursing escalation sees the author, recipient, time and escaped narrative', () => {
  const record = edRecord('doc-ed');
  const item = { id: 'ESC1', patientId: record.patient.id, kind: 'escalation', status: 'Recorded', called: people[0].name, by: people[2].name, calledAt: demoNow, response: 'Call answered', actions: 'Drain blood 220 mL <tag>' };
  const dialogs = escalationDialogs(record, people[0], item);
  assert.equal(dialogs.length, 1);
  for (const value of [item.by, item.called, item.calledAt, item.response, 'Drain blood 220 mL &lt;tag&gt;']) assert.ok(dialogs[0].includes(value), value);
  assert.ok(!dialogs[0].includes('<tag>'));
});

test('a NEWS2 alert prompts the nurse to notify the visit doctor, else the responsible doctor, never a nurse', () => {
  assert.deepEqual(escalate(edRecord('doc-ed')), ['doc-ed']);
  assert.deepEqual(escalate(edRecord(null)), ['doc-resp']);
  assert.notEqual(escalate(edRecord('nurse-ed', null))[0], 'nurse-ed');
  assert.deepEqual(escalate(edRecord('doc-ed'), { id: 'doc-ed', role: 'doctor' }), [], 'Doctors get no nurse prompt');
});

test('a chest drain check with output charts the drain fluid; drain output names only a drain of this patient', async () => {
  const hours = n => new Date(Date.parse(getDemoNow()) - n * 3600000).toISOString();
  const fluid = (volume, time, more = {}) => ({ kind: 'fluid', deviceId: 'D1', volume, time, status: 'Recorded', ...more });
  assert.deepEqual(drainOutput({ id: 'D1' }, [fluid(100, hours(2)), fluid(50, hours(30)), fluid(70, hours(3), { status: 'Entered in error' }), fluid(40, hours(1), { deviceId: 'D2' })]), { day: 100, total: 150 });
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), leo = 'DEMO-2051';
    let response = await nurse(`/nursing/patients/${leo}/devices`, 'POST', { typeId: 'chest', site: 'Right 5th intercostal space', insertedAt: hours(6), checkHours: deviceType('chest').checkHours, checklist: deviceType('chest').checklist.map(() => true) });
    assert.equal(response.status, 200, response.data.error);
    const drain = response.data.nursing.entries.at(-1), check = body => nurse(`/nursing/entries/${drain.id}/check`, 'POST', { time: hours(1), stillNeeded: true, ...body });
    assert.equal((await check({ outputMl: 150, character: 'Green', expectedVersion: drain.version })).status, 400);
    response = await check({ outputMl: 150, character: 'Haemoserous', swinging: true, bubbling: 'On coughing', suction: 'Underwater seal', expectedVersion: drain.version });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.nursing.entries.filter(item => item.kind === 'fluid' && item.deviceId === drain.id).map(item => [item.route, item.volume]), [['Drain', 150]]);
    const out = deviceId => nurse(`/nursing/patients/${leo}/fluids`, 'POST', { direction: 'out', route: 'Drain', volume: 40, time: hours(1), deviceId });
    assert.equal((await out('not-a-drain')).status, 400);
    assert.equal((await out(drain.id)).status, 200);
  } finally { await app.close(); }
});
