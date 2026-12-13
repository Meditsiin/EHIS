import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFieldValues, defaultOrderConfig, prerequisites, procedureQuestion, reportedDoseTime, reportedMedicine, studiesOf } from '../ehr/orders.js';
import { isProcedureMedicine, procedureMedication } from '../ehr/procedure-medication.js';
import { prerequisiteFields, studyAnswerRows } from '../ehr/study-scheduling.js';
import { tallinnTimeToISO } from '../ehr/model.js';

const config = { ...defaultOrderConfig, nationalStudies: false };
const find = id => studiesOf(config).find(study => study.id === id);
const procedure = find('services-gastroscopy');
const patient = { id: 'DEMO-PROCEDURE' };
const at = time => tallinnTimeToISO('2026-12-04T' + time);
const drug = { id: 'rx', drugId: 'enoxaparin', name: 'Enoxaparin', status: 'Active' };
const form = (record, answers = {}) => prerequisiteFields(procedure, config, answers, 'service', { patient, medications: [], ...record });

test('one required boolean covers every procedure even with an older or empty question catalogue', () => {
  const legacy = { label: 'Anticoagulation in use before the biopsy', form: 'CT-guided biopsy', type: 'Yes/No', required: 'Yes' };
  for (const id of ['services-gastroscopy', 'services-colonoscopy', 'imaging-us-pleural', 'imaging-ct-biopsy', 'imaging-port-insertion', 'imaging-port-removal']) {
    const definitions = prerequisites({ ...config, fields: [legacy] }, find(id));
    assert.deepEqual(definitions.filter(field => field.required === 'Yes').map(field => field.label), [procedureQuestion]);
    for (const value of [undefined, 'No', 0, null]) assert.throws(() => checkFieldValues({ [procedureQuestion]: value }, definitions), error => error.status === 400);
    for (const value of [true, false]) assert.equal(checkFieldValues({ [procedureQuestion]: value }, definitions)[procedureQuestion], value);
  }
  for (const id of ['imaging-ct', 'services-spirography']) assert.ok(!prerequisites(config, find(id)).some(field => field.label === procedureQuestion));
});

test('medication matches include antiplatelets and home medicines, preserve overrides and never assume No', () => {
  for (const item of [{ drugId: 'apixaban' }, { atc: 'B01AC04' }, { name: 'Klopidogreel 75 mg' }, { name: 'Aspirin' }, { name: 'Ticagrelor' }]) assert.ok(isProcedureMedicine(item));
  for (const item of [{ drugId: 'ibuprofen' }, { atc: 'B01AD02' }, { drugId: 'saline' }]) assert.ok(!isProcedureMedicine(item));
  assert.match(form({ medications: [drug] }), /value="true"[^>]*required checked/);
  assert.match(form({ medications: [drug] }, { [procedureQuestion]: false }), /value="false"[^>]*required checked/);
  const home = { name: 'Clopidogrel', status: 'Taking', route: 'Oral' };
  assert.match(form({ homeMedications: [home] }), /value="true"[^>]*required checked/);
  assert.doesNotMatch(form({ homeMedications: [{ ...home, until: '2026-11-30' }], medications: [{ ...drug, status: 'Stopped' }] }), / checked/);
  assert.doesNotMatch(form({}), / checked/);
  assert.doesNotMatch(form({ medications: [{ ...drug, status: 'Scheduled', start: at('15:00') }] }), / checked/);
  assert.match(form({ medications: [drug] }), /No administration time in the medication chart/);
});

test('procedure details use actual dose times and ignore reversals, future doses, scheduled times and other charts', () => {
  const given = { medicationId: drug.id, action: 'given', time: at('09:12'), plannedAt: at('09:00') };
  const record = { patient, medications: [drug], doseRecords: [
    { ...given, id: 'newer' }, { ...given, id: 'earlier', time: at('07:05') },
    { ...given, id: 'skip', action: 'skipped', time: at('10:10') },
    { ...given, id: 'future', time: at('12:45') },
    { ...given, id: 'other', time: at('10:15'), patientId: 'DEMO-OTHER' },
    { ...given, id: 'reversed', time: at('10:01') }, { ...given, id: 'reversed', action: 'planned' },
  ] };
  const order = { patientId: patient.id, studyId: 'imaging-us-pleural', fields: { [procedureQuestion]: true } };
  const rows = () => studyAnswerRows(order, record, value => value, String).flat().join(' ');
  assert.deepEqual(procedureMedication(record).doses.map(row => row.time), [at('09:12')]);
  assert.ok(rows().includes(at('09:12')));
  record.doseRecords.push({ ...given, id: 'later', time: at('10:22') });
  assert.ok(rows().includes(at('10:22')) && !rows().includes(at('09:12')));
  record.restricted = true;
  assert.ok(!rows().includes(at('10:22')));
  record.restricted = false;
  order.patientId = 'DEMO-OTHER';
  assert.ok(!rows().includes(at('10:22')));
});

test('patient-reported doses require a paired medicine and valid past Tallinn time', () => {
  const fields = { [procedureQuestion]: true, [reportedMedicine]: 'Clopidogrel', [reportedDoseTime]: '2026-12-03T19:23' };
  const check = changes => checkFieldValues({ ...fields, ...changes }, prerequisites(config, procedure));
  assert.deepEqual(check({}), fields);
  for (const change of [{ [reportedMedicine]: '' }, { [procedureQuestion]: false }, { [reportedDoseTime]: 'invalid' }, { [reportedDoseTime]: '2026-12-05T07:00' }]) {
    assert.throws(() => check(change), error => error.status === 400);
  }
});
