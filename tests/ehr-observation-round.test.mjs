import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpokenVitals } from '../ehr/spoken-vitals.js';
import { bedTagLink, bedTagOf } from '../ehr/wards.js';
import { fixture } from './ehr-fixture.mjs';
import { patientRecords, draftVitals, hasVitalSigns, news2, newsApplies, vitalAbnormal, overdueObservations, observationPrefill } from '../ehr/model.js';
import { targetVitalSigns, seedNursingConfig, doctorAlerts } from '../ehr/nursing.js';
import { lateAlertSets, alertOwnership } from '../ehr/deterioration.js';

test('observation defaults keep comparisons but drop stale nasal oxygen after a support change', () => {
  const at = '2027-05-04T11:15:00Z';
  const lastSet = { time: '2027-05-04T09:05:00Z', values: { spo2: 96, bpSource: 'NIBP', oxygenDevice: 'NC', oxygenFlow: 2 } };
  const support = { encounterId: 'stay', status: 'Active', kind: 'respiratorySupport', values: { changedAt: at, mode: 'Invasive mechanical ventilation' } };
  const record = { vitals: [lastSet, { ...lastSet, time: '2027-05-04T13:00:00Z' }], specialties: [support] };
  assert.deepEqual(observationPrefill(record, 'stay', at), { lastSet, bpSource: 'NIBP' });
  assert.equal(observationPrefill(record, 'stay', '2027-05-04T10:00:00Z').oxygenFlow, 2);
  support.encounterId = 'previous';
  assert.equal(observationPrefill(record, 'stay', at).oxygenDevice, 'NC');
  support.encounterId = 'stay';
  support.status = 'Stopped';
  assert.equal(observationPrefill(record, 'stay', at).oxygenDevice, undefined);
  assert.equal(observationPrefill({ vitals: [] }, 'stay', at).lastSet, undefined);
});

test('spoken English observations fill each named sign', () => {
  assert.deepEqual(parseSpokenVitals('BP 128 over 76, pulse 88, sats 95 on air, resp rate 18, temp 37 point 2, alert'),
    { consciousness: 'A', systolic: 128, diastolic: 76, spo2: 95, heartRate: 88, respiratoryRate: 18, temperature: 37.2, oxygen: 'air' });
  assert.deepEqual(parseSpokenVitals('Sats 91% on 2 litres nasal cannula, HR 112, blood pressure is 96/58, temperature 38.4, new confusion'),
    { consciousness: 'C', systolic: 96, diastolic: 58, spo2: 91, heartRate: 112, temperature: 38.4, oxygenFlow: 2, oxygenDevice: 'NC', oxygen: 'oxygen' });
  assert.deepEqual(parseSpokenVitals('SpO2 97, responds to pain, pain score 6, glucose 7.4'), { consciousness: 'P', spo2: 97, pain: 6, capillaryGlucose: 7.4 });
});

test('spoken Estonian observations use the same fields', () => {
  assert.deepEqual(parseSpokenVitals('Vererõhk 135 80, pulss 76, saturatsioon 96 toaõhul, hingamissagedus 16, temperatuur 36,8, teadvusel'),
    { consciousness: 'A', systolic: 135, diastolic: 80, spo2: 96, heartRate: 76, respiratoryRate: 16, temperature: 36.8, oxygen: 'air' });
  // In Estonian RR names the blood pressure; one number after it is the respiratory rate.
  assert.deepEqual(parseSpokenVitals('RR 150/90, RR 22, 3 liitrit ninakanüüliga, valu 4'),
    { systolic: 150, diastolic: 90, respiratoryRate: 22, oxygenFlow: 3, oxygenDevice: 'NC', oxygen: 'oxygen', pain: 4 });
});

test('unnamed numbers are not guessed, and the last mention of a sign wins', () => {
  assert.deepEqual(parseSpokenVitals('88 95 18'), {});
  assert.deepEqual(parseSpokenVitals('128/76'), { systolic: 128, diastolic: 76 });
  assert.deepEqual(parseSpokenVitals('pulse 88, sorry, pulse 92'), { heartRate: 92 });
  assert.deepEqual(parseSpokenVitals(''), {});
});

test('a bed tag links to the ward and bed of this site only', () => {
  const link = bedTagLink('https://ehis.example/', 'med2', '4-1');
  assert.equal(link, 'https://ehis.example/#ward=med2&bed=4-1');
  assert.deepEqual(bedTagOf(link, 'https://ehis.example/?x=1'), { ward: 'med2', bed: '4-1' });
  assert.equal(bedTagOf(link, 'https://other.example/'), null, 'A tag written for another site is ignored');
  assert.equal(bedTagOf('https://ehis.example/#patient=DEMO-2048', 'https://ehis.example/'), null);
  assert.equal(bedTagOf('not a link', 'https://ehis.example/'), null);
});

const local = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();
const ago = hours => new Date(Date.parse(local('10:30')) - hours * 3600000).toISOString();
const baby = { id: 'B1', dob: '2026-12-03' }, adult = { id: 'A1', dob: '1990-05-01' };
const high = { respiratoryRate: 28, spo2: 90, oxygen: false, systolic: 88, heartRate: 128, consciousness: 'A', temperature: 39.2 };
const calm = { respiratoryRate: 16, spo2: 98, oxygen: false, systolic: 130, heartRate: 80, consciousness: 'A', temperature: 37 };

test('observation sets validate oxygen device and flow, glucose, rhythm, reflexes and infant weight', () => {
  const draft = (values, record = patientRecords[0]) => draftVitals(record, { round: null, time: local('10:20'), values });
  assert.deepEqual(draft({ spo2: 94, oxygenDevice: 'NC', oxygenFlow: 2 }).values, { spo2: 94, oxygen: true, oxygenDevice: 'NC', oxygenFlow: 2 }, 'the device answers the NEWS2 oxygen question');
  assert.deepEqual(draft({ capillaryGlucose: 2.8, rhythm: 'af', bpSource: 'arterial' }).values, { capillaryGlucose: 2.8, rhythm: 'af', bpSource: 'arterial' });
  assert.equal(hasVitalSigns(draft({ reflexes: 'brisk', clonusBeats: 3 }).values), false, 'a reflex check alone is not the latest set of vital signs');
  assert.equal(draft({ weight: 2.145 }, { patient: baby, vitals: [] }).values.weight, 2.145, 'an infant weight has three decimals');
  for (const [values, error] of [[{ oxygen: false, oxygenDevice: 'NC' }, /disagree/], [{ spo2: 94, oxygenFlow: 2 }, /device for the flow/], [{ oxygenDevice: 'NC', oxygenFlow: 80 }, /0\.5 to 60/],
    [{ capillaryGlucose: 60 }, /between 0.5 and 40/], [{ rhythm: 'wobbly' }, /heart rhythm/], [{ reflexes: 'wobbly' }, /reflexes from the list/], [{ clonusBeats: 2.5 }, /Clonus/]]) assert.throws(() => draft(values), error, JSON.stringify(values));
});

test('early warning follows the patient’s age, pregnancy and oxygen target; late high sets and acknowledgements are tracked per alert', () => {
  const complete = { respiratoryRate: 58, spo2: 93, oxygen: false, systolic: 62, heartRate: 152, temperature: 36.8, consciousness: 'A' };
  assert.deepEqual([newsApplies(baby), news2(complete, baby), Boolean(news2(complete, adult)), newsApplies({ id: 'X' })], [false, null, true, true], 'no NEWS2 under 16 years; an unknown age keeps it');
  assert.deepEqual([vitalAbnormal('heartRate', 152, baby), vitalAbnormal('heartRate', 152, adult), vitalAbnormal('capillaryGlucose', 2.4, baby)], [false, true, true]);
  assert.deepEqual(targetVitalSigns(seedNursingConfig, { spo2: [90, 95] }, baby).find(sign => sign.id === 'spo2').normal, [90, 95], 'a doctor’s target wins over the age range');

  const mother = { id: 'M1', dob: '1994-03-02' }, pregnancy = { kind: 'pregnancy', status: 'Active', entries: [] };
  const record = { patient: mother, specialties: [pregnancy], vitals: [{ id: 'OBS-1', time: ago(2), values: { systolic: 174, diastolic: 114 } }] };
  assert.deepEqual(doctorAlerts(record, [], local('10:30')).map(item => [item.label, item.set.id]), [['Severe hypertension in pregnancy', 'OBS-1']]);
  assert.deepEqual(doctorAlerts(record, [{ kind: 'escalation', vitalsId: 'OBS-1', status: 'Recorded' }], local('10:30')), [], 'an escalation answers it');
  assert.deepEqual(doctorAlerts({ ...record, specialties: [] }, [], local('10:30')), [], 'only with a pregnancy record');
  assert.deepEqual(doctorAlerts({ patient: baby, vitals: [{ id: 'OBS-3', time: ago(1), values: { capillaryGlucose: 2.4 } }] }, [], local('10:30')).map(item => item.label), ['Low blood glucose in a newborn']);

  const copd = { observationTargets: { spo2: [88, 92] } }, values = { ...calm, respiratoryRate: 18, spo2: 89, oxygen: true };
  assert.deepEqual([news2(values).parts.spo2, news2(values, copd).parts.spo2, news2({ ...values, spo2: 97 }, copd).parts.spo2], [3, 0, 3], 'SpO₂ scale 2 with an 88–92 % target');

  const set = (id, time, values, recordedAt) => ({ id, time: local(time), values, recordedAt: recordedAt && local(recordedAt), status: 'Recorded' });
  const late = { vitals: [set('V1', '08:35', high, '11:30'), set('V2', '10:00', calm, '10:05'), set('V3', '07:00', high, '07:05')] };
  assert.deepEqual(lateAlertSets(late, undefined, local('11:40')).map(item => item.id), ['V1'], 'a high set entered after a newer one still asks for escalation');
  const entries = [{ kind: 'alertAck', vitalsId: 'V1', alert: 'sepsis', comment: 'Antibiotics given', by: 'Rasmus Kuusk', status: 'Recorded' }];
  assert.equal(alertOwnership({ ...patientRecords[0], encounters: [] }, 'V1', { entries, alert: 'sepsis' }).acknowledgedBy, 'Rasmus Kuusk');
  assert.equal(alertOwnership({ ...patientRecords[0], encounters: [] }, 'V1', { entries, alert: 'news2' }).acknowledgedBy, '', 'a sepsis acknowledgement does not acknowledge the NEWS2 alert');
});

test('overdue observations restart after a transfer, stop outside a stay and fall back to the NEWS2 minimum frequency', () => {
  const record = patientRecords.find(item => item.patient.id === 'DEMO-2048');
  assert.deepEqual(overdueObservations({ ...record, events: [...record.events, { type: 'encounter', label: 'Transferred', time: local('10:30') }] }, local('14:45')), { since: local('14:00'), count: 1 });
  assert.equal(overdueObservations({ ...record, patient: { ...record.patient, location: { ...record.patient.location, setting: 'Outpatient' } } }, local('14:45')), null, 'no rounds after discharge');
  const unplanned = { ...record, patient: { ...record.patient, observationTimes: [], admission: ago(48) }, observationPlans: [], vitals: [{ id: 'OBS-1', time: ago(14), values: calm }] };
  assert.deepEqual(overdueObservations(unplanned, local('10:30')), { since: ago(2), count: 1, hours: 12, last: ago(14) });
  assert.equal(overdueObservations({ ...unplanned, vitals: [{ id: 'OBS-1', time: ago(5), values: { ...calm, heartRate: 95 } }] }, local('10:30')).hours, 4, 'a NEWS2 of 1 to 4 needs observations every 4 hours');
});

test('API: oxygen is saved with the set; an escalation gets the doctor’s response, which closes their work item; an alert is acknowledged', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), leo = 'DEMO-2051', latest = response => response.data.records.find(item => item.patient.id === leo).vitals.at(-1);
    let response = await nurse('/vitals', 'POST', { patientId: leo, round: null, time: local('10:15'), values: { spo2: 94, oxygenDevice: 'NC', oxygenFlow: 2 } });
    assert.equal(response.status, 200);
    assert.deepEqual(latest(response).values, { spo2: 94, oxygen: true, oxygenDevice: 'NC', oxygenFlow: 2 });
    assert.equal((await nurse('/vitals', 'POST', { patientId: leo, round: null, time: local('10:15'), values: { oxygen: false, oxygenDevice: 'NC' } })).status, 400);

    const sick = { heartRate: 124, systolic: 88, diastolic: 52, respiratoryRate: 26, spo2: 90, temperature: 38.9, oxygen: true, consciousness: 'C' };
    const set = latest(await nurse('/vitals', 'POST', { patientId: leo, round: null, time: local('10:20'), values: sick }));
    response = await nurse(`/nursing/patients/${leo}/escalation`, 'POST', { vitalsId: set.id, called: 'Eleri Raud', calledAt: local('10:22'), frequency: 'Hourly' });
    const escalation = response.data.nursing.entries.at(-1);
    assert.equal(response.data.tasks.find(task => task.escalationId === escalation.id)?.assignedTo, 'demo-eleri', 'the doctor called by name gets a work item');
    const respond = body => nurse(`/nursing/entries/${escalation.id}/respond`, 'POST', { reviewer: 'Eleri Raud', ...body });
    assert.equal((await respond({ time: local('10:21'), plan: 'Fluids' })).status, 400, 'not before the escalation');
    assert.equal((await respond({ time: local('10:28'), plan: '' })).status, 400, 'a plan is needed');
    response = await respond({ time: local('10:28'), plan: 'IV fluids, cultures, review in 1 h' });
    assert.equal(response.status, 200);
    assert.equal(response.data.nursing.entries.find(item => item.id === escalation.id).responses[0].by, 'Jaana Ilves');
    assert.equal((await (await app.as('demo-eleri'))('/workspace')).data.tasks.find(task => task.escalationId === escalation.id)?.status, 'done');
    assert.equal((await nurse('/nursing/entries/NUR-SEED-6/respond', 'POST', { time: local('10:28'), reviewer: 'X', plan: 'Y' })).status, 404, 'only escalations get a medical response');

    const second = latest(await nurse('/vitals', 'POST', { patientId: leo, round: null, time: local('10:25'), values: sick }));
    response = await nurse(`/nursing/patients/${leo}/acknowledge`, 'POST', { vitalsId: second.id, alert: 'news2', comment: 'Seen, fluids started' });
    assert.equal(response.status, 200);
    assert.equal(response.data.nursing.entries.at(-1).kind, 'alertAck');
    assert.ok(!response.data.tasks.some(item => item.kind === 'deterioration' && item.vitalsId === second.id && item.assignedTo === 'demo-jaana' && item.status === 'open'), 'the nurse’s own alert work item is completed');
  } finally { await app.close(); }
});
