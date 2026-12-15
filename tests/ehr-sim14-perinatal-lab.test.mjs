import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { addDays, tallinnTimeToISO } from '../ehr/model.js';
import { bilirubinThresholds } from '../ehr/perinatal.js';
import { referenceFor } from '../ehr/infection-oncology.js';
import { entryReference, isCritical, labRangeText, notifiable, resultFlag, phonedContent } from '../ehr/lab-results.js';
import { translate } from '../ehr/i18n.js';
import { getWardBeds, wardById } from '../ehr/wards.js';

const dob = '2026-12-01', birthTime = tallinnTimeToISO(dob + 'T09:00');
const sample = hours => new Date(Date.parse(birthTime) + hours * 3600000).toISOString();
const baby = { patient: { id: 'TEST-NB', dob }, specialties: [{ kind: 'newborn', values: { gestationalWeeks: 32 }, birth: { birthTime } }] };
const testRef = (patient, specialties, on, id = 'bilirubin') => referenceFor(id, 'cobas', patient, [], on, specialties);

test('bilirubin uses completed gestation and age at collection, including between NICE table points', () => {
  assert.deepEqual(bilirubinThresholds(32, 0), { high: 40, exchange: 80 });
  assert.deepEqual(bilirubinThresholds(32, 36), { high: 130, exchange: 200 });
  assert.deepEqual(bilirubinThresholds(32, 96), { high: 220, exchange: 320 });
  assert.deepEqual(bilirubinThresholds(38, 3), { high: 112.5, exchange: 125 });
  assert.deepEqual(bilirubinThresholds(40, 24), { high: 200, exchange: 300 });
  assert.deepEqual(bilirubinThresholds(41, 96), { high: 350, exchange: 450 });
  for (const [weeks, hours] of [[22, 36], [40, -1], [41, 336], [null, 24]]) assert.equal(bilirubinThresholds(weeks, hours), null);
  const ref = entryReference({ records: [baby] }, { patientId: baby.patient.id, time: sample(12), collectedAt: sample(36) }, 'cobas', 'bilirubin');
  assert.deepEqual([ref.hours, ref.weeks, ref.high, ref.exchange], [36, 32, 130, 200]);
  assert.match(labRangeText(ref, String), /130.*200/);
  const row = (value, sign) => ({ values: { bilirubin: value }, references: { bilirubin: ref }, censored: { bilirubin: sign } });
  assert.equal(notifiable(row(130)), false);
  assert.equal(notifiable(row(131)), true);
  assert.equal(notifiable(row(230, '<')), false);
  assert.equal(isCritical(row(200)), false);
  assert.equal(isCritical(row(200, '>')), true);
  assert.equal(isCritical(row(201)), true);
  assert.deepEqual(phonedContent(row(201)), { values: { bilirubin: 201 } });
  const unknown = testRef(baby.patient, [], sample(10));
  assert.equal(unknown.needsGestation, true);
  assert.equal(resultFlag('bilirubin', 100, { references: { bilirubin: unknown } }), '');
  const estimated = testRef(baby.patient, [{ ...baby.specialties[0], birth: undefined }], sample(10));
  assert.equal(estimated.estimated, true);
  assert.equal(estimated.hours, 19);
  assert.equal(testRef(baby.patient, baby.specialties, sample(336)).high, 21);
});

test('pregnancy ranges switch at 14 and 28 completed weeks and stop at birth or record closure', () => {
  const patient = { sex: 'Female', dob: '1997-08-03' };
  const pregnancy = { kind: 'pregnancy', status: 'Active', values: { lmp: dob } };
  const day = offset => tallinnTimeToISO(addDays(dob, offset) + 'T12:00');
  const range = (id, offset, specialties = [pregnancy]) => testRef(patient, specialties, day(offset), id);
  for (const id of ['plt', 'hb', 'fibrinogen', 'creatinine', 'urate', 'alt', 'alp']) {
    assert.deepEqual([97, 98, 195, 196].map(offset => range(id, offset).trimester), [1, 2, 2, 3]);
    assert.equal(range(id, 196, [{ ...pregnancy, status: 'Closed' }]).trimester, undefined);
    assert.equal(range(id, 196, [pregnancy, { kind: 'birth', values: { birthTime: day(196) } }]).trimester, undefined);
    assert.equal(range(id, 196, []).trimester, undefined);
  }
  assert.equal(range('hb', 196).low, 95);
  assert.equal(range('fibrinogen', 196).low, 3.73);
  assert.equal(translate('et', range('hb', 196).basis), 'Raseduse III trimester');
  assert.equal(range('sodium', 196).trimester, undefined);
});

test('SIM14: registration carries gestation to the baby, release escalates an exchange-level result and amendment clears it', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    const post = async (path, body, caller = doctor) => {
      const { status, data } = await caller(path, 'POST', body, caller === lab ? 'laboratory' : 'clinician');
      assert.equal(status, 200, `${path}: ${data.error}`);
      return data;
    };
    const patientId = 'DEMO-2062', encounterId = 'current';
    const latest = (data, id, kind) => data.records.find(record => record.patient.id === id).specialties.findLast(item => item.kind === kind);
    await post(`/patients/${patientId}/access`, { reason: { kind: 'treatment' } });
    await post('/specialties', { patientId, encounterId, kind: 'pregnancy', values: { lmp: addDays(dob, -224), gravida: 1, para: 0 } });
    const values = { birthTime, mode: 'Spontaneous vaginal', bloodLossMl: 200, perineum: 'Intact', babySex: 'Male', weightG: 2050, lengthCm: 44, headCm: 31, apgar1: 5, apgar5: 7 };
    let data = await post('/specialties', { patientId, encounterId, kind: 'birth', values });
    const birth = latest(data, patientId, 'birth');
    for (const [action, expectedVersion] of [['sign', 1], ['request-code', 2], ['confirm-code', 3], ['newborn', 4]]) {
      data = await post(`/specialties/${birth.id}/${action}`, { expectedVersion });
    }
    const id = latest(data, patientId, 'birth').newbornId;
    assert.equal(latest(data, id, 'newborn').values.gestationalWeeks, 32);
    const bed = getWardBeds('nicu', data.records, data.bedStatuses).find(item => item.status === 'Available').number;
    await post(`/patients/${id}/encounters`, { type: 'Inpatient', ward: wardById('nicu').label, bed, reason: 'Observation', responsibleUserId: 'demo-andres' });
    data = await post('/orders', { patientId: id, testIds: ['bilirubin'], timing: 'now', priority: 'urgent' });
    const key = `order:${id}:${data.orders.at(-1).id}`, route = `/lab-results/${encodeURIComponent(key)}`;
    await post('/staff', { id: key, patientId: id, role: 'laboratory', status: 'Collected' });
    await post('/staff', { id: key, patientId: id, role: 'laboratory', status: 'Specimen received' }, lab);
    data = await post(route + '/release', { patientId: id, values: { bilirubin: 321 }, expectedVersion: 0 }, lab);
    const released = data.labResults.find(row => row.id === key);
    assert.equal(released.references.bilirubin.exchange, 320);
    assert.ok(isCritical(released) && released.escalation);
    data = await post(route + '/amend', { patientId: id, values: { bilirubin: 221 }, expectedVersion: 1, reason: 'Transcription error' }, lab);
    const changed = data.labResults.find(row => row.id === key);
    assert.equal(changed.escalation, undefined);
    assert.ok(notifiable(changed) && !isCritical(changed));
  } finally { await app.close(); }
});
