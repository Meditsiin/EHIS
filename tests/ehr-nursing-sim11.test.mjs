// SIM11 nursing fixes (PD peritonitis scenario): glucose and rhythm in observations, overdue-round resets, stool and PD
// fluid entries, devices inserted elsewhere, corrected, replaced and removed with details, alert acknowledgement,
// quick score totals, patient education and the nursing discharge summary.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords, draftVitals, vitalSummary, overdueObservations } from '../ehr/model.js';
import { checkFluid, fluidBalance, checkDevice, checkDeviceCorrection, sameSiteDevices, checkRemoval, handoverSections, nursingDischargeSections, checkEducation, deviceTypes } from '../ehr/nursing.js';
import { alertOwnership } from '../ehr/deterioration.js';
import { findScore, calculateScore } from '../ehr/scores.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051';
const local = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();

test('observations carry capillary glucose, heart rhythm and blood pressure source', () => {
  const record = patientRecords[0], input = values => ({ round: null, time: local('10:20'), values });
  assert.deepEqual(draftVitals(record, input({ capillaryGlucose: 2.8, heartRate: 112, rhythm: 'af', systolic: 90, diastolic: 50, bpSource: 'arterial' })).values, { capillaryGlucose: 2.8, heartRate: 112, rhythm: 'af', systolic: 90, diastolic: 50, bpSource: 'arterial' });
  assert.throws(() => draftVitals(record, input({ rhythm: 'wobbly' })), /heart rhythm/);
  assert.throws(() => draftVitals(record, input({ bpSource: 'guess' })), /blood pressure was measured/);
  assert.throws(() => draftVitals(record, input({ capillaryGlucose: 60 })), /between 0.5 and 40/);
  assert.equal(vitalSummary({ capillaryGlucose: 5.4, rhythm: 'regular' }), 'CBG 5.4 mmol/L', 'a regular rhythm is not repeated in the summary');
});

test('overdue rounds restart after a frequency change or transfer and stop outside a hospital stay', () => {
  const record = patientRecords[0];
  assert.deepEqual(overdueObservations(record, local('14:45')), { since: local('10:00'), count: 2 });
  const changed = { ...record, observationPlans: [{ at: null, times: record.patient.observationTimes }, { at: local('10:30'), times: record.patient.observationTimes }] };
  assert.deepEqual(overdueObservations(changed, local('14:45')), { since: local('14:00'), count: 1 });
  const moved = { ...record, events: [...record.events, { type: 'encounter', label: 'Transferred', time: local('10:30') }] };
  assert.deepEqual(overdueObservations(moved, local('14:45')), { since: local('14:00'), count: 1 });
  const home = { ...record, patient: { ...record.patient, location: { ...record.patient.location, setting: 'Outpatient' } } };
  assert.equal(overdueObservations(home, local('14:45')), null, 'DU3: no rounds after discharge');
});

test('stools are counted with a Bristol type; PD fill and drain count in the balance', () => {
  const stool = checkFluid({ direction: 'out', route: 'Stool', volume: 0, bristol: 7, time: local('09:00') }, local('10:00'));
  assert.deepEqual([stool.volume, stool.bristol], [0, 7]);
  assert.throws(() => checkFluid({ direction: 'out', route: 'Urine', volume: 200, bristol: 4, time: local('09:00') }, local('10:00')), /Bristol/);
  const record = { ...patientRecords[0], medications: [], specialties: [] };
  const entries = [['in', 'Peritoneal dialysis fill', 2000], ['out', 'Peritoneal dialysis drain', 2300], ['out', 'Stool', 0]].map(([direction, route, volume], index) => ({ id: `F${index}`, kind: 'fluid', patientId: maya, direction, route, volume, time: local('09:00'), status: 'Recorded' }));
  assert.deepEqual((({ intake, output, net }) => ({ intake, output, net }))(fluidBalance(record, entries, local('08:00'), local('10:00'))), { intake: 2000, output: 2300, net: -300 });
});

test('a device inserted elsewhere keeps undocumented steps; corrections, same-site devices and removal details', () => {
  const base = { typeId: 'dialysis-t', site: 'Right internal jugular', insertedAt: local('09:00'), checkHours: 24, checklist: [true, false, false, 'na'] };
  assert.throws(() => checkDevice(base, local('10:00')), /Tick every step/);
  const device = checkDevice({ ...base, insertedElsewhere: true }, local('10:00'));
  assert.deepEqual([device.insertedElsewhere, device.checklistNotDocumented], [true, ['Chlorhexidine skin preparation', 'Ultrasound guidance used']]);
  assert.ok(deviceTypes.some(type => type.id === 'pd'), 'PD catheter exit sites are checked like lines');
  const old = { id: 'D1', kind: 'device', site: 'right internal jugular ', typeId: 'cvc', insertedAt: local('01:00'), status: 'In place', removedAt: null };
  assert.deepEqual(sameSiteDevices([old], 'Right internal jugular').map(item => item.id), ['D1']);
  assert.throws(() => checkDeviceCorrection({ typeId: 'cvc', site: 'Right IJ', reason: 'x' }, { ...old, site: 'Right IJ' }), /Change the type/);
  assert.deepEqual(checkDeviceCorrection({ typeId: 'dialysis-nt', site: 'Right femoral vein', reason: 'Femoral dialysis catheter' }, old), { typeId: 'dialysis-nt', site: 'Right femoral vein', size: '', insertedAt: local('01:00'), reason: 'Femoral dialysis catheter' });
  // SIM12 1N4: the insertion time is corrected, but not to after a recorded site check.
  assert.equal(checkDeviceCorrection({ typeId: 'cvc', site: old.site, insertedAt: local('01:15'), reason: 'Inserted 01:15' }, old, local('10:00')).insertedAt, local('01:15'));
  assert.throws(() => checkDeviceCorrection({ typeId: 'cvc', site: old.site, insertedAt: local('03:00'), reason: 'x' }, { ...old, checks: [{ time: local('02:00') }] }, local('10:00')), /after a recorded site check/);
  assert.deepEqual(checkRemoval({ reason: 'Signs of infection', time: local('09:30'), tip: 'Tip intact', appearance: 'Redness', culture: true }, old, local('10:00')), { removedAt: local('09:30'), removalReason: 'Signs of infection', removalTip: 'Tip intact', removalSite: 'Redness', tipCulture: true });
});

test('handover lists device reminders as separate translatable parts; discharge summary carries education and device checks', () => {
  const record = patientRecords[0], device = { id: 'D1', kind: 'device', patientId: maya, typeId: 'pvc', site: 'Left forearm', insertedAt: '2026-12-02T23:00:00+02:00', checks: [], status: 'In place', removedAt: null };
  const devices = handoverSections(record, { entries: [device], since: local('07:00'), now: local('10:00') }).find(section => section.id === 'devices');
  assert.match(devices.lines[0].params.due, /^ · Site check · /, 'each reminder is its own " · " part for recordText');
  // SIM12 0N42: a chemotherapy pump started from the oncology course is listed, not "No infusion running".
  const infusions = handoverSections(record, { chemo: ['Fluorouracil 46-hour infusion'], entries: [], since: local('07:00'), now: local('10:00') }).find(section => section.id === 'infusions');
  assert.equal(infusions.lines[0].params.medicine, 'Fluorouracil 46-hour infusion');
  const education = { id: 'E1', kind: 'education', patientId: maya, ...checkEducation({ topic: 'Exit-site care', recipient: 'Patient', teachBack: 'Explained back correctly', time: local('09:00') }, local('10:00')), status: 'Recorded' };
  const sections = nursingDischargeSections(record, { entries: [device, education], now: local('10:00') });
  assert.equal(sections.find(section => section.id === 'education').lines[0].params.topic, 'Exit-site care');
  assert.match(sections.find(section => section.id === 'devices').lines[0].text, /confirm the patient goes home/);
});

test('SIM12 4N2/0N40/3P7: a planned removal shows with its reason in handover and discharge; the rehabilitation plan is handed over', () => {
  const record = { ...patientRecords[0], specialties: [{ kind: 'rehabilitation', status: 'Active', values: { goals: 'Walk 50 m', activities: 'Gait training' } }, { kind: 'rehabilitation', status: 'Completed', values: { goals: 'Old' } }] };
  const pump = { id: 'D2', kind: 'device', patientId: maya, typeId: 'pump', site: 'Port', insertedAt: local('09:00'), checks: [], status: 'In place', removedAt: null };
  const tasks = [{ id: 'T1', status: 'open', source: { deviceId: 'D2' }, dueAt: local('16:00'), label: 'Remove device', body: 'Home care nurse disconnects' }, { id: 'T2', status: 'done', source: { deviceId: 'D2' }, dueAt: local('12:00'), body: 'Old plan' }];
  const sections = handoverSections(record, { entries: [pump], tasks, since: local('07:00'), now: local('10:00') });
  assert.deepEqual(sections.find(section => section.id === 'devices').lines.slice(1), [{ text: 'Removal planned {time}: {details}', params: { time: local('16:00'), details: 'Home care nurse disconnects' } }]);
  assert.deepEqual(sections.find(section => section.id === 'plan').lines.at(-1).params, { goals: 'Walk 50 m', activities: 'Gait training' });
  assert.equal(sections.find(section => section.id === 'plan').lines.filter(line => line.params?.goals).length, 1, 'only the active plan');
  const discharge = nursingDischargeSections(record, { entries: [pump], tasks, now: local('10:00') }).find(section => section.id === 'devices').lines;
  assert.equal(discharge[1].params.details, 'Home care nurse disconnects');
  assert.equal(nursingDischargeSections(record, { entries: [{ ...pump, removedAt: local('09:30') }], tasks, now: local('10:00') }).find(section => section.id === 'devices').lines.length, 1, 'no plan once removed');
});

test('4AT and Braden take a total alone within the scale; an acknowledgement names who took the alert on', () => {
  const fourat = findScore({}, 'fourat');
  assert.deepEqual((({ total, band }) => ({ total, band }))(calculateScore(fourat, { total: 7 })), { total: 7, band: 'Possible delirium' });
  assert.throws(() => calculateScore(fourat, { total: 13 }), /from 0 to 12/);
  assert.throws(() => calculateScore(findScore({}, 'gcs'), { total: 15 }), /unknown item/, 'only scales marked quickTotal');
  const record = { ...patientRecords[0], encounters: [] };
  const entries = [{ kind: 'alertAck', vitalsId: 'V1', alert: 'sepsis', comment: 'Antibiotics given', by: 'Rasmus Kuusk', status: 'Recorded' }];
  assert.deepEqual((({ acknowledgedBy, comment }) => ({ acknowledgedBy, comment }))(alertOwnership(record, 'V1', { entries, alert: 'sepsis' })), { acknowledgedBy: 'Rasmus Kuusk', comment: 'Antibiotics given' });
  assert.equal(alertOwnership(record, 'V1', { entries, alert: 'news2' }).acknowledgedBy, '', 'a sepsis acknowledgement does not acknowledge the NEWS2 alert');
});

test('API: replace, correct and remove devices; a planned removal task closes; acknowledgement and education', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    const register = body => nurse(`/nursing/patients/${maya}/devices`, 'POST', { typeId: 'cvc', site: 'Right internal jugular', insertedAt: local('08:00'), checkHours: 24, checklist: [true, true, true, true], ...body });
    let response = await register({});
    assert.equal(response.status, 200);
    const cvc = response.data.nursing.entries.at(-1);
    response = await nurse(`/nursing/entries/${cvc.id}/correct`, 'POST', { typeId: 'dialysis-nt', site: 'Right femoral vein', size: '', reason: 'Wrong type and site', expectedVersion: cvc.version });
    assert.equal(response.status, 200);
    const corrected = response.data.nursing.entries.find(item => item.id === cvc.id);
    assert.deepEqual([corrected.typeId, corrected.site, corrected.corrections[0].before.typeId], ['dialysis-nt', 'Right femoral vein', 'cvc']);
    response = await nurse('/tasks', 'POST', { patientId: maya, assignedTo: 'demo-jaana', label: 'Remove femoral catheter', dueAt: local('12:00'), priority: 'Normal', source: { deviceId: cvc.id } });
    assert.equal(response.status, 200);
    const task = response.data.tasks.find(item => item.source?.deviceId === cvc.id);
    // A tunnelled catheter inserted in radiology replaces the femoral one: the old one is removed and its task closes.
    response = await register({ typeId: 'dialysis-t', site: 'Right internal jugular', insertedAt: local('09:00'), checklist: [true, false, false, true], insertedElsewhere: true, replacesId: cvc.id });
    assert.equal(response.status, 200);
    const old = response.data.nursing.entries.find(item => item.id === cvc.id);
    assert.deepEqual([old.removedAt, old.removalReason], [local('09:00'), 'Scheduled change']);
    assert.equal(response.data.tasks.find(item => item.id === task.id).status, 'done');
    assert.equal((await register({ replacesId: cvc.id })).status, 409, 'a removed device cannot be replaced again');
    response = await nurse('/vitals', 'POST', { patientId: leo, round: null, time: local('10:20'), values: { heartRate: 124, systolic: 88, diastolic: 52, respiratoryRate: 26, spo2: 90, temperature: 38.9, oxygen: true, consciousness: 'C' } });
    const set = response.data.records.find(item => item.patient.id === leo).vitals.at(-1);
    response = await nurse(`/nursing/patients/${leo}/acknowledge`, 'POST', { vitalsId: set.id, alert: 'news2', comment: 'Seen, fluids started' });
    assert.equal(response.status, 200);
    assert.equal(response.data.nursing.entries.at(-1).kind, 'alertAck');
    assert.ok(!response.data.tasks.some(item => item.kind === 'deterioration' && item.vitalsId === set.id && item.assignedTo === 'demo-jaana' && item.status === 'open'), 'my own alert work item is completed');
    response = await nurse(`/nursing/patients/${maya}/education`, 'POST', { topic: 'Signs of peritonitis', recipient: 'Patient and family', teachBack: 'Partly explained back', time: local('10:00') });
    assert.equal(response.status, 200);
    assert.equal((await nurse(`/nursing/patients/${maya}/fluids`, 'POST', { direction: 'out', route: 'Stool', volume: 0, bristol: 6, time: local('10:00') })).status, 200);
  } finally { await app.close(); }
});
