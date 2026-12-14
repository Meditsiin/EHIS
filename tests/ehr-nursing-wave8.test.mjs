// SIM11 wave 8 nursing fixes: KRT dialysis access with the devices (X13), insertion date without a time (X24) and the
// late-entered high NEWS2 set that still asks whether it was escalated (X19).
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords } from '../ehr/model.js';
import { checkDevice, handoverSections, krtAccesses } from '../ehr/nursing.js';
import { lateAlertSets } from '../ehr/deterioration.js';

const maya = 'DEMO-2048';
const local = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();
const high = { respiratoryRate: 28, spo2: 90, oxygen: false, systolic: 88, heartRate: 128, consciousness: 'A', temperature: 39.2 };
const low = { respiratoryRate: 16, spo2: 97, oxygen: false, systolic: 124, heartRate: 82, consciousness: 'A', temperature: 37 };

test('the KRT dialysis access is listed with the devices unless the catheter is also registered as a device', () => {
  const access = { id: 'SPC-1', kind: 'dialysisAccess', status: 'Active', values: { type: 'Tunnelled dialysis catheter', site: 'Right internal jugular', created: '2026-11-18' } };
  const record = { ...patientRecords[0], specialties: [access, { ...access, id: 'SPC-2', status: 'Ended' }] };
  assert.deepEqual(krtAccesses(record).map(item => item.id), ['SPC-1'], 'only active accesses');
  const lines = handoverSections(record, { entries: [], since: local('07:00'), now: local('10:00') }).find(section => section.id === 'devices').lines;
  assert.deepEqual(lines, [{ text: '{device} ({site}), since {date} · dialysis access record', params: { device: 'Tunnelled dialysis catheter', site: 'Right internal jugular', date: '2026-11-18' } }]);
  const device = { id: 'D1', kind: 'device', patientId: maya, typeId: 'dialysis-t', site: 'Right IJ', insertedAt: local('01:00'), checks: [], status: 'In place', removedAt: null };
  assert.deepEqual(krtAccesses(record, [device]), [], 'the registered catheter stands for the access');
  assert.deepEqual(krtAccesses(record, [{ ...device, removedAt: local('02:00') }]).map(item => item.id), ['SPC-1']);
});

test('a device inserted elsewhere can be registered with its date only', () => {
  const base = { typeId: 'pvc', site: 'Left forearm', insertedAt: local('00:00'), checkHours: 8, checklist: [true, true, true, true, true], insertedElsewhere: true };
  assert.equal(checkDevice({ ...base, insertedTimeUnknown: true }, local('10:00')).insertedTimeUnknown, true);
  assert.equal(checkDevice(base, local('10:00')).insertedTimeUnknown, undefined);
  assert.throws(() => checkDevice({ ...base, insertedTimeUnknown: 'yes' }, local('10:00')), /unsupported field/);
});

test('a high NEWS2 set entered after a newer set is a late alert; the newest set and sets entered on time are not', () => {
  const set = (id, time, values, recordedAt) => ({ id, time: local(time), values, recordedAt: recordedAt && local(recordedAt), status: 'Recorded' });
  const record = { vitals: [set('V1', '08:35', high, '11:30'), set('V2', '10:00', low, '10:05'), set('V3', '07:00', high, '07:05')] };
  assert.deepEqual(lateAlertSets(record, undefined, local('11:40')).map(item => item.id), ['V1']);
  assert.deepEqual(lateAlertSets({ vitals: [set('V1', '08:35', high)] }, undefined, local('11:40')), [], 'seeded sets without an entry time');
});

test('SIM13 4N5: a nasogastric tube records its length at the nose and the aspirate pH; other devices refuse them', () => {
  const base = { typeId: 'ngt', site: 'Right nostril', insertedAt: local('08:00'), checkHours: 8, checklist: [true, true, true] };
  assert.deepEqual((({ lengthCm, ph }) => ({ lengthCm, ph }))(checkDevice({ ...base, lengthCm: 55, ph: 4.5 }, local('10:00'))), { lengthCm: 55, ph: 4.5 });
  assert.equal(checkDevice(base, local('10:00')).lengthCm, undefined);
  assert.throws(() => checkDevice({ ...base, ph: 15 }, local('10:00')), /aspirate pH/);
  assert.throws(() => checkDevice({ typeId: 'pvc', site: 'Left forearm', insertedAt: local('08:00'), checkHours: 8, checklist: [true, true, true, true, true], lengthCm: 55 }, local('10:00')), /tube length/);
});
