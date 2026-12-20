import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords, demoNow } from '../ehr/model.js';
import { sparseWardPatients } from '../ehr/demo-ward-data.js';
import { staff, seedTeams, seedAssignments, careTeamFor } from '../ehr/care-teams.js';
import { departments, getWardBeds, wardRooms, wardLayout, useWardLayouts, renderWardWorkspace } from '../ehr/wards.js';
import { parsePersonalCode, ageOn } from '../ehr/adt.js';
import { bedLabel, profileOfBed, bedRestriction } from '../ehr/beds.js';
import { defaultOrderConfig } from '../ehr/orders.js';

test('the demo distributes 48 inpatients across medicine, surgery and hospice without sharing beds', () => {
  const doctors = staff.filter(person => person.role === 'doctor' && (!person.wardId || ['4a', '4b'].includes(person.wardId)) && person.headOf !== 'surgery' && person.specialty !== 'Anaesthesiology');
  assert.equal(doctors.length, 12);
  for (const wardId of ['4a', '4b']) assert.equal(doctors.filter(person => (person.wardId || '4b') === wardId).length, 6);
  for (const [wardId, expected] of [['4a', 16], ['4b', 24], ['3a', 6], ['hospice', 2]]) {
    const beds = getWardBeds(wardId, patientRecords);
    assert.equal(beds.filter(bed => bed.patient).length, expected);
    if (wardId !== 'hospice') for (const status of ['Available', 'Cleaning', 'Reserved', 'Closed']) assert.ok(beds.some(bed => bed.status === status), `${wardId}: retains ${status} beds`);
    const department = departments.find(item => item.wards.some(ward => ward.id === wardId));
    const ward = department.wards.find(item => item.id === wardId);
    const records = patientRecords.filter(record => record.patient.location.ward === ward.label);
    const places = records.map(record => record.patient.location.bed);
    assert.equal(places.length, expected);
    assert.equal(new Set(places).size, places.length, `${wardId}: no bed is shared by two patients`);
    for (const record of records) if (record.patient.id.startsWith('DEMO-22'))
      assert.equal(record.encounters[0].location, `${department.label} · ${ward.label}`);
  }
  assert.equal(patientRecords.length, 50); // Raivo Kangur's existing record (not in care)
  assert.equal(patientRecords.filter(record => record.patient.location.setting === 'Outpatient').length, 1);
  for (const [wardId, number] of [['4b', '11'], ['4b', '17-2'], ['4b', 'INT-1'], ['4a', '21'], ['4a', '22']]) assert.equal(getWardBeds(wardId, patientRecords).find(bed => bed.number === number).status, 'Available');
});

test('the additional ward census is clinically empty, identifiable and assigned to known doctors', () => {
  assert.equal(sparseWardPatients.length, 46);
  for (const { patient, clinicianId } of sparseWardPatients) {
    const record = patientRecords.find(record => record.patient.id === patient.id);
    assert.ok(record, patient.id);
    assert.equal(parsePersonalCode(patient.personalCode), null, patient.id);
    assert.equal(patient.age, ageOn(patient.dob));
    for (const field of ['observations', 'medications', 'homeMedications', 'notes', 'events', 'imaging', 'vitals']) assert.deepEqual(record[field], [], `${patient.id}: ${field}`);
    assert.equal(record.encounters.length, 1);
    assert.equal(record.encounters[0].status, 'Active');
    assert.equal(record.encounters[0].responsibleUserId, clinicianId);
    assert.equal(bedRestriction(profileOfBed(bedLabel(patient.location.ward, patient.location.bed), defaultOrderConfig), patient), null, `${patient.id}: bed profile fits the patient`);
    assert.ok(Date.parse(record.encounters[0].start) <= Date.parse(demoNow));
    assert.ok(careTeamFor(patient.id, { teams: seedTeams, assignments: seedAssignments }).some(person => person.id === clinicianId && person.name === patient.clinician));
  }
  for (const field of ['id', 'personalCode']) assert.equal(new Set(patientRecords.map(record => record.patient[field])).size, patientRecords.length, `${field} is unique`);
});

test('expanded medicine wings keep bed markers inside the plan and their patient rooms', () => {
  for (const wardId of ['4a', '4b']) {
    const rooms = wardRooms(wardId), beds = getWardBeds(wardId, []);
    for (const room of rooms) assert.ok(room.x >= 0 && room.y >= 0 && room.x + room.w <= 100.1 && room.y + room.h <= 100.1, `${wardId}: ${room.label}`);
    for (const bed of beds) {
      assert.equal(rooms.filter(room => ['patient', 'intensive'].includes(room.kind) && bed.x > room.x && bed.x < room.x + room.w && bed.y > room.y && bed.y < room.y + room.h).length, 1, `${wardId}: ${bed.number}`);
      for (const other of beds.filter(other => other !== bed)) assert.ok(Math.abs(other.x - bed.x) >= 7.6 || Math.abs(other.y - bed.y) >= 6, `${wardId}: ${bed.number} and ${other.number} do not overlap`);
    }
  }
});

test('old saved medicine plans gain the second wing without losing custom beds or changing the saved source', () => {
  try {
    for (const [wardId, legacyCount] of [['4b', 15], ['4a', 14]]) {
      useWardLayouts({});
      const source = wardLayout(wardId);
      const legacy = source.slice(0, legacyCount).map(bed => ({ ...bed, y: Math.round(bed.y / .55) }));
      legacy[0] = { ...legacy[0], number: source[legacyCount].number, status: 'Reserved', x: 9.4, y: 77.7 };
      const before = structuredClone(legacy);
      useWardLayouts({ [wardId]: legacy });
      const expanded = wardLayout(wardId);
      assert.equal(expanded.length, source.length - 1, 'An existing custom name takes precedence over a new default bed');
      assert.equal(new Set(expanded.map(bed => bed.number)).size, expanded.length);
      assert.deepEqual(expanded[0], { ...legacy[0], y: 42.7 });
      assert.deepEqual(legacy, before, 'Reading the upgraded plan never mutates the saved source');
      assert.deepEqual(wardLayout(wardId), expanded, 'Repeated reads never rescale the plan again');
      for (const bed of source.slice(legacyCount)) assert.ok(expanded.some(item => item.number === bed.number));
      useWardLayouts({ [wardId]: expanded });
      assert.deepEqual(wardLayout(wardId), expanded, 'A saved expanded plan remains unchanged');
    }
  } finally { useWardLayouts({}); }
});

test('patients assigned to beds missing from a custom plan remain visible for allocation', () => {
  try {
    const source = wardLayout('4b');
    const renamed = source.map(bed => bed.number === '12' ? { ...bed, number: 'CUSTOM' } : bed);
    useWardLayouts({ '4b': renamed });
    const maya = patientRecords[0], before = structuredClone(maya.patient.location);
    for (const mode of ['map', 'list']) {
      const html = renderWardWorkspace({ records: [maya], departmentId: 'medicine', wardId: '4b', mode, h: value => String(value ?? '') });
      assert.match(html, /Awaiting bed allocation/);
      assert.match(html, /Maya Bennett/);
      const hidden = renderWardWorkspace({ records: [{ ...maya, restricted: true }], departmentId: 'medicine', wardId: '4b', mode, h: value => String(value ?? '') });
      assert.doesNotMatch(hidden, /Maya Bennett/);
      assert.match(hidden, /data-anonymous/);
    }
    assert.deepEqual(maya.patient.location, before, 'Reading the custom plan never reallocates a patient');
    assert.deepEqual(wardLayout('4b'), renamed, 'An expanded custom plan is authoritative');
  } finally { useWardLayouts({}); }
});
