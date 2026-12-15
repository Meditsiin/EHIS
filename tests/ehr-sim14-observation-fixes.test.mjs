import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { rowPoints, targetVitalSigns, seedNursingConfig, doctorAlerts, checkDevice, checkFluid, checkNursingConfig, deviceTypes, fluidBalance, fluidRoutes } from '../ehr/nursing.js';
import { news2, newsApplies, vitalAbnormal, draftVitals, overdueObservations, patientRecords, vitalSummary } from '../ehr/model.js';
import { checkEntry, checkFields, kinds } from '../ehr/specialties.js';

// SIM14 F5: observations, early warning, fluid balance and nursing records.
const now = '2026-12-04T10:30:00+02:00', ago = hours => new Date(Date.parse(now) - hours * 3600000).toISOString();
const baby = { id: 'B1', dob: '2026-12-03' }, adult = { id: 'A1', dob: '1990-05-01' };
const complete = { respiratoryRate: 58, spo2: 93, oxygen: false, systolic: 62, heartRate: 152, temperature: 36.8, consciousness: 'A' };

test('a newborn gets no NEWS2 and is flagged against neonatal ranges; adults keep NEWS2 and the adult ranges', () => {
  assert.equal(newsApplies(baby), false);
  assert.equal(news2(complete, baby), null, 'no NEWS2 under 16 years');
  assert.ok(news2(complete, adult) && news2(complete), 'adults and callers without a patient keep NEWS2');
  assert.equal(newsApplies({ id: 'X' }), true, 'an unknown age keeps NEWS2');
  assert.equal(vitalAbnormal('heartRate', 152, baby), false);
  assert.equal(vitalAbnormal('respiratoryRate', 58, baby), false);
  assert.equal(vitalAbnormal('heartRate', 152, adult), true);
  assert.equal(vitalAbnormal('capillaryGlucose', 2.4, baby), true);
  const signs = Object.fromEntries(targetVitalSigns(seedNursingConfig, undefined, baby).map(sign => [sign.id, sign.normal]));
  assert.deepEqual([signs.heartRate, signs.respiratoryRate, signs.systolic], [[100, 180], [30, 60], undefined], 'neonatal blood pressure is not flagged');
  // A doctor's target still wins over the age range.
  assert.deepEqual(targetVitalSigns(seedNursingConfig, { spo2: [90, 95] }, baby).find(sign => sign.id === 'spo2').normal, [90, 95]);
  // The NEWS2 row and alerts follow the patient's age.
  const record = { patient: baby, vitals: [{ id: 'OBS-1', time: ago(1), values: complete }] };
  assert.equal(rowPoints('news2', { record }, ago(2), ago(0)).length, 0);
});

test('with a pregnancy record blood pressure from 140/90 is flagged, and severe hypertension asks for the doctor until escalated', () => {
  const mother = { id: 'M1', dob: '1994-03-02' }, pregnancy = { kind: 'pregnancy', status: 'Active', entries: [] };
  const signs = Object.fromEntries(targetVitalSigns(seedNursingConfig, undefined, mother, true).map(sign => [sign.id, sign.normal]));
  assert.deepEqual([signs.systolic, signs.diastolic], [[111, 139], [40, 89]]);
  const record = { patient: mother, specialties: [pregnancy], vitals: [{ id: 'OBS-1', time: ago(2), values: { systolic: 174, diastolic: 114 } }] };
  assert.deepEqual(doctorAlerts(record, [], now).map(item => [item.label, item.set.id]), [['Severe hypertension in pregnancy', 'OBS-1']]);
  assert.equal(news2({ ...complete, respiratoryRate: 16, spo2: 98, heartRate: 88, systolic: 174 }, mother).risk, 'Low', 'NEWS2 alone would not warn');
  assert.deepEqual(doctorAlerts(record, [{ kind: 'escalation', vitalsId: 'OBS-1', status: 'Recorded' }], now), [], 'an escalation answers it');
  assert.deepEqual(doctorAlerts({ ...record, vitals: [...record.vitals, { id: 'OBS-2', time: ago(1), values: { systolic: 150, diastolic: 95 } }] }, [], now), [], 'a later lower reading clears it');
  assert.deepEqual(doctorAlerts({ ...record, specialties: [] }, [], now), [], 'only with a pregnancy record');
  const newborn = { patient: baby, vitals: [{ id: 'OBS-3', time: ago(1), values: { capillaryGlucose: 2.4 } }] };
  assert.deepEqual(doctorAlerts(newborn, [], now).map(item => item.label), ['Low blood glucose in a newborn']);
  assert.deepEqual(doctorAlerts({ ...newborn, patient: adult }, [], now), [], 'the newborn threshold is for newborns');
});

test('without planned times the NEWS2 minimum frequency flags a long gap; planned rounds work as before', () => {
  const base = patientRecords.find(item => item.patient.id === 'DEMO-2048');
  const patient = { ...base.patient, observationTimes: [], admission: ago(48) };
  const record = { ...base, patient, observationPlans: [], vitals: [{ id: 'OBS-1', time: ago(14), values: { ...complete, respiratoryRate: 16, spo2: 98, heartRate: 80, systolic: 130, temperature: 37 } }] };
  assert.deepEqual(overdueObservations(record, now), { since: ago(2), count: 1, hours: 12, last: ago(14) });
  assert.equal(overdueObservations({ ...record, vitals: [{ ...record.vitals[0], time: ago(12.4) }] }, now), null, 'not before 30 minutes past due');
  // A score of 1 to 4 needs observations every 4 hours.
  assert.equal(overdueObservations({ ...record, vitals: [{ ...record.vitals[0], time: ago(5), values: { ...record.vitals[0].values, heartRate: 95 } }] }, now).hours, 4);
  assert.equal(overdueObservations({ ...record, vitals: [] }, now), null, 'nothing to count from');
});

test('fluid balance: empty hours stay blank, blood loss and breast milk are routes, and the last 24 hours span the balance day', () => {
  const entries = [{ kind: 'fluid', patientId: 'A1', direction: 'in', route: 'Breast milk', volume: 20, time: ago(3), status: 'Recorded' },
    { kind: 'fluid', patientId: 'A1', direction: 'out', route: 'Blood loss', volume: 1500, time: ago(6), status: 'Recorded' }];
  const record = { patient: adult, medications: [], specialties: [] };
  assert.deepEqual(rowPoints('output', { record, entries }, ago(8), ago(0)).map(p => p.value), [1500], 'the hour with only intake has no output point');
  assert.deepEqual(rowPoints('intake', { record, entries }, ago(8), ago(0)).map(p => p.value), [20]);
  assert.equal(rowPoints('net', { record, entries }, ago(8), ago(0)).length, 2);
  assert.deepEqual(fluidBalance(record, entries, ago(24), ago(0), true).byRoute, { 'Breast milk': 20, 'Blood loss': 1500 });
  assert.ok(fluidRoutes.in.includes('Breast milk') && fluidRoutes.out.includes('Blood loss'));
  assert.equal(checkFluid({ direction: 'out', route: 'Blood loss', volume: 800, time: ago(1) }, now).route, 'Blood loss');
  assert.throws(() => checkFluid({ direction: 'in', route: 'Blood loss', volume: 800, time: ago(1) }, now), /intake or output/);
  assert.throws(() => checkFluid({ direction: 'out', route: 'Urine', volume: 80, time: ago(-1) }, now), /cannot be in the future/);
});

test('an infant weight has three decimals; the flowsheet configuration allows them', () => {
  const record = { patient: baby, vitals: [] };
  assert.equal(draftVitals(record, { time: ago(0), values: { weight: 2.145 } }).values.weight, 2.145);
  assert.throws(() => draftVitals(record, { time: ago(0), values: { weight: 2.1455 } }), /at most 3 decimal places/);
  assert.match(vitalSummary({ weight: 2.145 }), /2\.145 kg/);
  const limits = { ...seedNursingConfig.limits, weight: { ...seedNursingConfig.limits.weight, decimals: 3 } };
  assert.equal(checkNursingConfig({ rows: seedNursingConfig.rows, limits }).limits.weight.decimals, 3);
});

test('a device found at its removal is registered already removed; the removal must follow the insertion', () => {
  const urinary = deviceTypes.find(type => type.id === 'urinary');
  const body = { typeId: 'urinary', site: 'Urethra', insertedAt: ago(10), checkHours: 24, checklist: urinary.checklist.map(() => false), removedAt: ago(1), removalReason: 'No longer needed' };
  const device = checkDevice(body, now);
  assert.deepEqual([device.removedAt, device.removalReason, device.status, device.checklistNotDocumented.length], [ago(1), 'No longer needed', 'Removed', 4]);
  assert.throws(() => checkDevice({ ...body, removedAt: ago(11) }, now), /before the device was inserted/);
  assert.throws(() => checkDevice({ ...body, removalReason: 'Lost' }, now), /why the device was removed/);
  assert.throws(() => checkDevice({ ...body, removedAt: undefined }, now), /Tick every step/, 'a device in place still needs its checklist');
  assert.throws(() => checkDevice({ ...body, insertedAt: ago(-2) }, now), /cannot be in the future/);
});

test('CTG duration and the postnatal check record', () => {
  assert.ok(checkEntry('pregnancy', { time: ago(1), fetalHeart: 140, ctgCategory: 'Normal', ctgMinutes: 30 }));
  assert.throws(() => checkFields(kinds.pregnancy.entries, { time: ago(1), fetalHeart: 140, ctgCategory: 'Normal', ctgMinutes: 5 }), /Check/);
  const entry = checkFields(kinds.postnatal.entries, { time: ago(1), uterineTone: 'Firm (contracted)', fundus: 'At the umbilicus', lochia: 'Normal', wound: 'Clean and dry', expressedMl: 15, milkToNicu: true });
  assert.deepEqual([entry.expressedMl, entry.milkToNicu], [15, true]);
  assert.throws(() => checkFields(kinds.postnatal.entries, { time: ago(1), lochia: 'Green' }), /Check/);
});

test('EHR API: a postnatal check, a removed device and blood loss are saved; a physiotherapist records no device', async () => {
  const app = await fixture();
  try {
    const midwife = await app.as('demo-maret'), physio = await app.as('demo-katrin'), nora = 'DEMO-2062', maya = 'DEMO-2048';
    await midwife(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    let response = await midwife('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'postnatal', values: { feedingPlan: 'Expressing for the neonatal unit' } });
    assert.equal(response.status, 200, response.data.error);
    const record = response.data.records.find(item => item.patient.id === nora).specialties.find(item => item.kind === 'postnatal');
    response = await midwife(`/specialties/${record.id}/entry`, 'POST', { expectedVersion: record.version, entry: { time: ago(0.5), uterineTone: 'Soft (boggy)', lochia: 'Heavy', expressedMl: 10, milkToNicu: true } });
    assert.equal(response.status, 200, response.data.error);
    assert.equal((await midwife('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'postnatal', values: {} })).status, 409, 'one open postnatal record');

    const nurse = await app.as('demo-jaana');
    const removed = { typeId: 'urinary', site: 'Urethra', insertedAt: ago(10), checkHours: 24, checklist: [false, false, false, false], removedAt: ago(1), removalReason: 'No longer needed' };
    assert.equal((await nurse(`/nursing/patients/${maya}/devices`, 'POST', { ...removed, removedAt: ago(11) })).status, 400);
    response = await nurse(`/nursing/patients/${maya}/devices`, 'POST', removed);
    assert.equal(response.status, 200, response.data.error);
    const device = response.data.nursing.entries.at(-1);
    assert.deepEqual([device.status, device.removedAt, device.removedBy], ['Removed', ago(1), 'Jaana Ilves']);
    assert.equal((await physio(`/nursing/patients/${maya}/devices`, 'POST', removed)).status, 403);
    response = await nurse(`/nursing/patients/${maya}/fluids`, 'POST', { direction: 'out', route: 'Blood loss', volume: 900, time: ago(0.5) });
    assert.equal(response.status, 200, response.data.error);
    assert.equal((await nurse(`/nursing/patients/${maya}/fluids`, 'POST', { direction: 'out', route: 'Blood loss', volume: 900, time: ago(-1) })).status, 400);
  } finally { await app.close(); }
});
