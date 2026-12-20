// The home medication list: entry changes, hospital stops, withheld medicines and their restart after discharge.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, demoNow, dischargeStopReason, draftPrescription, homePending, homeListReview, hospitalStop, patientRecords, tallinnDate } from '../ehr/model.js';
import { draftEPrescription } from '../ehr/medication-chart.js';
import { medicationLine, medicationRows } from '../ehr/discharge.js';

const maya = 'DEMO-2048';
const base = patientRecords.find(record => record.patient.id === maya);
const record = (homeMedications = []) => ({ ...base, patient: { ...base.patient, allergies: [], allergyDetails: [] }, homeMedications, medications: [], doseRecords: [], observations: [] });
const ofMaya = response => response.data.records.find(item => item.patient.id === maya);

test('a home entry change must change a detail and keep the medicine; the discharge stop is not a hospital stop', () => {
  const input = { drugId: 'warfarin', route: 'Oral', dose: '2 mg', frequency: 'Once daily', source: 'Pill box or packaging' }, tomorrow = addDays(tallinnDate(demoNow), 1);
  const draft = draftPrescription({ ...input, timing: 'evening', until: tomorrow, givenElsewhere: true }, record(), { home: true });
  assert.deepEqual([draft.timing, draft.until, draft.givenElsewhere], ['evening', tomorrow, true]);
  const entry = { id: 'H1', status: 'Taking', ...draft };
  assert.equal(draftPrescription({ ...input, timing: 'morning', until: tomorrow, givenElsewhere: true }, record([entry]), { home: true, replacing: entry }).timing, 'morning');
  assert.throws(() => draftPrescription({ ...input, timing: 'evening', until: tomorrow, givenElsewhere: true }, record([entry]), { home: true, replacing: entry }), /Change at least one detail/);
  assert.throws(() => draftPrescription({ ...input, until: '2020-01-01' }, record(), { home: true }), /cannot be in the past/);
  // A typed entry takes the formulary medicine of the same name, but not another medicine.
  const typed = { id: 'H2', status: 'Taking', drugId: null, name: 'Insulin glargine', dose: '18 IU', route: 'Subcutaneous', frequency: 'Once daily', source: 'Patient', nonFormulary: true };
  assert.equal(draftPrescription({ drugId: 'insulin-glargine', route: 'Subcutaneous', dose: '10 IU', frequency: 'Once daily', source: 'Patient' }, record([typed]), { home: true, replacing: typed }).drugId, 'insulin-glargine');
  assert.throws(() => draftPrescription(input, record([typed]), { home: true, replacing: typed }), /keeps the same medicine/);
  const home = { id: 'H1', drugId: 'warfarin', name: 'Warfarin', status: 'Taking' };
  const stopped = reason => ({ id: 'RX1', drugId: 'warfarin', name: 'Warfarin', status: 'Stopped', end: '2026-12-04T09:00:00Z', stopReason: reason });
  assert.ok(hospitalStop({ medications: [stopped('Bleeding')] }, home));
  assert.equal(hospitalStop({ medications: [stopped(dischargeStopReason)] }, home), null, 'ended by the discharge');
  assert.equal(hospitalStop({ medications: [stopped('Bleeding')] }, { ...home, confirmed: { at: '2026-12-04T10:00:00Z' } }), null, 'kept by the doctor afterwards');
});

test('API: a non-formulary entry changes in place; a doctor withholds a home medicine and sets its restart day', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const other = { patientId: maya, name: 'Cyanocobalamin 1000 mcg', category: 'Prescription medicine', route: 'Subcutaneous', dose: '1 tablet', frequency: 'Once weekly', indication: '', source: 'GP prescription' };
    let response = await doctor('/home-medications/other', 'POST', other);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const entry = ofMaya(response).homeMedications.find(item => item.name === other.name);
    response = await doctor(`/home-medications/${entry.id}`, 'PUT', { ...other, expectedVersion: 1, dose: '2 tablets', timing: 'Fridays at dialysis', givenElsewhere: true, changeReason: 'Level low' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const changed = ofMaya(response).homeMedications.find(item => item.id === entry.id);
    assert.deepEqual([changed.dose, changed.timing, changed.givenElsewhere, changed.status, changed.changeReason], ['2 tablets', 'Fridays at dialysis', true, 'Taking', 'Level low'], 'no stop and re-add');
    // Withholding during the stay settles the admission decision; the discharge still asks.
    const path = '/home-medications/home-maya-ibuprofen';
    assert.equal((await nurse(`${path}/hold`, 'POST', { expectedVersion: 1, reason: 'Kidney function' })).status, 403);
    assert.equal((await doctor(`${path}/hold`, 'POST', { expectedVersion: 1, reason: '' })).status, 400);
    response = await doctor(`${path}/hold`, 'POST', { expectedVersion: 1, reason: 'Kidney function' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    let chart = ofMaya(response);
    assert.equal(chart.homeMedications.find(item => item.id === 'home-maya-ibuprofen').hold.keptBy, 'Andres Mägi');
    const row = homeListReview(chart, chart.encounters.find(item => item.id === 'current')).find(item => item.home?.id === 'home-maya-ibuprofen');
    assert.deepEqual([row.kind, row.kept], ['withheld', true]);
    const portal = await app.as('demo-andres');
    assert.equal((await portal('/portal/me')).status, 401);
    assert.equal((await portal('/portal/session', 'POST', { personalCode: base.patient.personalCode })).status, 200);
    const portalMedicine = async () => (await portal('/portal/me')).data.homeMedications.find(entry => entry.name === 'Ibuprofen');
    const held = await portalMedicine();
    assert.deepEqual([held.from, held.hold], [null, 'Withheld in hospital']);
    assert.ok(!JSON.stringify(held).includes('Kidney function'));
    // At discharge the doctor restarts it from a set day.
    assert.equal((await nurse(`${path}/confirm`, 'POST', { expectedVersion: 2, from: '2027-02-13' })).status, 403);
    assert.equal((await doctor(`${path}/confirm`, 'POST', { expectedVersion: 2, from: '13.02.2027' })).status, 400);
    assert.equal((await doctor(`${path}/confirm`, 'POST', { expectedVersion: 2, keepHold: true, from: '2027-02-13' })).status, 400);
    response = await doctor(`${path}/confirm`, 'POST', { expectedVersion: 2, from: '2027-02-13' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    chart = ofMaya(response);
    const item = chart.homeMedications.find(entry => entry.id === 'home-maya-ibuprofen');
    assert.deepEqual([item.from, item.hold], ['2027-02-13', undefined]);
    assert.ok(medicationRows(chart, 'current', 'epicrisis').some(line => line.from === '2027-02-13' && /Ibuprofen .* from /.test(medicationLine(line))));
    const restarted = await portalMedicine();
    assert.deepEqual([restarted.from, restarted.hold], [item.from, null]);
    assert.ok(!Object.hasOwn(restarted, 'id') && !Object.hasOwn(restarted, 'confirmed'));
    const schedule = { from: '2027-05-10', fromTime: '20:00' };
    assert.equal((await doctor(path + '/hold', 'POST', { expectedVersion: 3, reason: 'Planned operation' })).status, 200);
    for (const invalid of [{ fromTime: '20:00' }, { ...schedule, fromTime: '25:00' }, { ...schedule, from: '2027-02-30' },
      { from: '2027-03-28', fromTime: '03:30' }, { from: '2027-10-31', fromTime: '03:30' }]) {
      assert.equal((await doctor(path + '/resume', 'POST', { expectedVersion: 4, ...invalid })).status, 400);
    }
    assert.equal((await nurse(path + '/resume', 'POST', { expectedVersion: 4, ...schedule })).status, 403);
    assert.equal((await doctor(path + '/confirm', 'POST', { expectedVersion: 4, keepHold: true, fromTime: '20:00' })).status, 400);
    const resumed = await doctor(path + '/resume', 'POST', { expectedVersion: 4, ...schedule });
    assert.equal(resumed.status, 200, resumed.data.error);
    const summary = medicationRows(ofMaya(resumed), 'current', 'epicrisis').find(line => line.name === 'Ibuprofen');
    assert.match(medicationLine(summary), /20:00/);
    const prescription = draftEPrescription(ofMaya(resumed).homeMedications.find(row => row.name === 'Ibuprofen'), ofMaya(resumed),
      { name: 'Demo doctor' }, 'test-restart', demoNow);
    assert.deepEqual([prescription.from, prescription.fromTime], [schedule.from, schedule.fromTime]);
    const timed = await portalMedicine();
    assert.deepEqual([timed.fromTime, timed.status], ['20:00', 'Not yet started']);
    assert.ok(homePending(timed, '2027-05-10T16:59:59Z'));
    assert.ok(!homePending(timed, '2027-05-10T17:00:00Z'));
    assert.equal((await doctor(path + '/confirm', 'POST', { expectedVersion: 5, from: schedule.from, fromTime: '21:00' })).status, 200);
    assert.equal((await portalMedicine()).fromTime, '21:00');
    assert.equal((await doctor(path + '/confirm', 'POST', { expectedVersion: 6, from: schedule.from })).status, 200);
    assert.ok(!(await portalMedicine()).fromTime);
    const otherPortal = await app.as('demo-andres');
    const otherPatient = patientRecords.find(entry => entry.patient.id === 'DEMO-2062').patient;
    assert.equal((await otherPortal('/portal/session', 'POST', { personalCode: otherPatient.personalCode })).status, 200);
    const otherView = (await otherPortal('/portal/me')).data;
    assert.equal(otherView.patient.personalCode, otherPatient.personalCode);
    assert.ok(!otherView.homeMedications.some(entry => entry.name === restarted.name && entry.from === restarted.from));
  } finally { await app.close(); }
});

test('API: a planned dose step is two home rows with periods that do not overlap, and both reach the discharge summary', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), today = tallinnDate(demoNow);
    const sertraline = { patientId: maya, drugId: 'sertraline', route: 'Oral', frequency: 'Once daily', indication: 'Depression', source: 'New prescription' };
    assert.equal((await doctor('/home-medications', 'POST', { ...sertraline, dose: '25 mg', until: addDays(today, 4) })).status, 200);
    const overlap = await doctor('/home-medications', 'POST', { ...sertraline, dose: '50 mg', from: addDays(today, 4) });
    assert.equal(overlap.status, 409);
    assert.match(overlap.data.error, /last day and the new row a first day/);
    assert.equal((await doctor('/home-medications', 'POST', { ...sertraline, dose: '50 mg' })).status, 409, 'an open-ended second row overlaps');
    const response = await doctor('/home-medications', 'POST', { ...sertraline, dose: '50 mg', from: addDays(today, 5) });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const lines = medicationRows(ofMaya(response), 'current', 'epicrisis').filter(row => row.name === 'Sertraline');
    assert.deepEqual(lines.map(row => [row.dose, row.from || null, row.until || null]), [['25 mg', null, addDays(today, 4)], ['50 mg', addDays(today, 5), null]]);
    // The same rule holds for a medicine outside the formulary.
    const other = { patientId: maya, name: 'Demo depot 10 mg', category: 'Prescription medicine', route: 'Subcutaneous', dose: '1 injection', frequency: 'Once weekly', source: 'GP prescription' };
    assert.equal((await doctor('/home-medications/other', 'POST', { ...other, until: addDays(today, 4) })).status, 200);
    assert.equal((await doctor('/home-medications/other', 'POST', { ...other, dose: '2 injections' })).status, 409);
    assert.equal((await doctor('/home-medications/other', 'POST', { ...other, dose: '2 injections', from: addDays(today, 5) })).status, 200);
    // Undoing a change restores the first row next to the second one; an overlapping row still blocks the undo.
    const first = ofMaya(response).homeMedications.find(item => item.name === 'Sertraline' && item.dose === '25 mg');
    assert.equal((await doctor(`/home-medications/${first.id}/hold`, 'POST', { expectedVersion: first.version, reason: 'Planned operation' })).status, 200);
    const history = (await doctor(`/patients/${maya}/history`)).data.history;
    const held = history.find(item => item.action === 'homeMedication.held' && item.entityId === first.id);
    const undone = await doctor(`/revisions/${held.id}/revert`, 'POST', {});
    assert.equal(undone.status, 200, JSON.stringify(undone.data));
    assert.equal(ofMaya(undone).homeMedications.filter(item => item.name === 'Sertraline' && item.status === 'Taking').length, 2);
    const depot = ofMaya(undone).homeMedications.find(item => item.name === other.name && !item.from);
    assert.equal((await doctor(`/home-medications/${depot.id}/stop`, 'POST', { expectedVersion: depot.version, reason: 'Switched' })).status, 200);
    assert.equal((await doctor('/home-medications/other', 'POST', { ...other, dose: '3 injections', until: addDays(today, 3) })).status, 200);
    const stopped = (await doctor(`/patients/${maya}/history`)).data.history.find(item => item.action === 'homeMedication.stopped' && item.entityId === depot.id);
    const blocked = await doctor(`/revisions/${stopped.id}/revert`, 'POST', {});
    assert.equal(blocked.status, 409);
    assert.match(blocked.data.error, /already on the home medication list/);
  } finally { await app.close(); }
});
