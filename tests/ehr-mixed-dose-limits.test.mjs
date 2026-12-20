import test from 'node:test';
import assert from 'node:assert/strict';
import { draftPrescription, patientRecords, tallinnMinute, updateDose } from '../ehr/model.js';

const at = time => new Date(`2026-12-04T${time}:00+02:00`).toISOString();
function chart() {
  const record = { patient: { ...patientRecords[0].patient, location: {}, allergies: [], allergyDetails: [], weightKg: 78 }, medications: [], doseRecords: [] };
  const order = (id, route, frequency, extra = {}) => ({
    ...draftPrescription({ drugId: 'diazepam', route, dose: '10 mg', frequency, ...extra }, record),
    id, status: 'Active', start: at('02:05'),
  });
  record.medications = [
    order('course', 'Oral', 'Every 6 hours', { times: ['02:00', '08:00', '14:00', '20:00'] }),
    order('prn', 'Oral', 'Every 4 hours as needed', { minimumIntervalHours: 1, maximumDailyMg: 120 }),
    order('iv', 'IV', 'Once', { repeat: { count: 4, afterMinutes: 15, criterion: 'CIWA-Ar >= 15' } }),
    { id: 'old', drugId: 'diazepam', dose: '20 mg', route: 'Oral', status: 'Stopped', frequency: 'Every 6 hours' },
  ];
  return record;
}
const give = (record, medicationId, clock, planned) => record.doseRecords.push(updateDose(record, {
  medicationId, action: 'given', time: at(clock), doseId: planned && `${medicationId}@${tallinnMinute(at(planned))}`,
}));
function history(record) {
  for (const [index, hours] of [7, 9, 13, 19, 20, 21].entries()) {
    record.doseRecords.push({ id: 'old-' + index, medicationId: 'old', action: 'given',
      time: new Date(Date.parse(at('08:00')) - hours * 3600000).toISOString(), prescribedDose: index < 4 ? '20 mg' : '10 mg' });
  }
}

test('scheduled, once and repeat administrations respect the shared 24-hour limit across routes', () => {
  for (const [id, clock, planned] of [['course', '08:00', '08:00'], ['iv', '05:05', '02:05'], ['iv', '05:20']]) {
    const record = chart();
    history(record);
    give(record, 'prn', '03:00');
    if (planned) give(record, 'prn', '04:00');
    else give(record, 'iv', '05:05', '02:05');
    assert.throws(() => give(record, id, clock, planned), /24 hours/, id + ' at ' + clock);
  }
});

test('a late entry checks the lower PRN cap at the PRN time and drops doses exactly 24 hours old', () => {
  const record = chart();
  record.medications.find(item => item.id === 'prn').maximumDailyMg = 20;
  const yesterday = new Date(Date.parse(at('09:00')) - 86400000).toISOString();
  record.doseRecords.push({ id: 'old-1', medicationId: 'old', action: 'given', time: yesterday });
  give(record, 'prn', '09:00');
  give(record, 'course', '08:00', '08:00');
  assert.throws(() => give(record, 'iv', '02:05', '02:05'), /maximum as-needed/);
  assert.throws(() => give(record, 'iv', '09:30', '02:05'), /maximum as-needed/, 'the active cap applies after the PRN as well');
  Object.assign(record.medications.find(item => item.id === 'prn'), { status: 'Stopped', end: at('09:15') });
  give(record, 'iv', '09:30', '02:05');
});

test('a later scheduled dose obeys the active PRN ceiling even when entered first', () => {
  for (const first of ['prn', 'course']) {
    const record = chart();
    record.medications.find(item => item.id === 'prn').maximumDailyMg = 10;
    const prn = () => give(record, 'prn', '07:59');
    const scheduled = () => give(record, 'course', '08:00', '08:00');
    (first === 'prn' ? prn : scheduled)();
    assert.throws(first === 'prn' ? scheduled : prn, /maximum as-needed/);
  }
});

test('same-route doses of a previous course count even if another route has a different limit', () => {
  const record = chart();
  const prescription = { drugId: 'thiamine', route: 'Oral', dose: '100 mg', frequency: 'Once' };
  const draft = draftPrescription(prescription, record);
  const old = { ...draft, id: 'previous', status: 'Stopped', start: at('00:00'), end: at('07:00') };
  record.medications = [old, { ...draft, id: 'next', status: 'Active', start: at('08:00') }];
  for (const clock of ['01:00', '03:00', '05:00']) record.doseRecords.push({ id: 'old-' + clock, medicationId: old.id, action: 'given', time: at(clock) });
  assert.throws(() => give(record, 'next', '08:00', '08:00'), /maximum dose/);
  old.route = 'IV';
  give(record, 'next', '08:00', '08:00');
});

test('IV repeats follow their own interval, and a late IV entry cannot invalidate a subsequent PRN', () => {
  const record = chart();
  give(record, 'iv', '02:05', '02:05');
  assert.throws(() => updateDose(record, { medicationId: 'prn', doseId: record.doseRecords[0].id,
    action: 'planned', reason: 'Wrong dose' }), /recorded dose of this medication/);
  assert.throws(() => give(record, 'iv', '02:19'), /15 minutes/);
  give(record, 'iv', '02:20');
  assert.throws(() => give(record, 'prn', '03:19'), /hours apart/);
  give(record, 'prn', '03:20');
  assert.throws(() => give(record, 'iv', '02:50'), /hours apart/);
  give(record, 'iv', '03:35');
});
