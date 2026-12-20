import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords } from '../ehr/model.js';
import { bedWait } from '../ehr/bed-wait.js';
import { h } from '../ehr/views.js';
import { departments, bedDepartments, hasBeds, viewableWard, wardPicker, getWardBeds, wardRooms, validBedName, renderWardWorkspace, findBed } from '../ehr/wards.js';

test('ward beds derive occupied patients and preserve operational availability', () => {
  const beds = getWardBeds('4b', patientRecords);
  assert.equal(beds.length, 33);
  assert.equal(beds.find(bed => bed.label === 'Bed 12').patient.name, 'Maya Bennett');
  assert.equal(beds.find(bed => bed.label === 'Bed 14').patient.name, 'Leo Anders');
  assert.deepEqual(beds.slice(0, 6).map(bed => bed.status), ['Available', 'Occupied', 'Cleaning', 'Occupied', 'Reserved', 'Closed']);
  assert.equal(beds.filter(bed => bed.status !== 'Closed').length, 32);
  assert.equal(beds.filter(bed => bed.patient).length, 24);
  const html = renderWardWorkspace({ records: patientRecords, departmentId: 'medicine', wardId: '4b', mode: 'map', h: String });
  assert.match(html, /<strong>24\/33<\/strong> beds occupied/, 'The total includes the closed bed');
  assert.ok(beds.every(bed => bed.status === 'Occupied' || !bed.patient));
});

test('ward selection does not leak patients from another ward or outpatient care', () => {
  for (const [wardId, bedCount, patientCount] of [['4a', 32, 16], ['3a', 15, 6]]) {
    const beds = getWardBeds(wardId, patientRecords);
    const wardLabel = departments.flatMap(department => department.wards).find(ward => ward.id === wardId).label;
    assert.equal(beds.length, bedCount);
    assert.equal(beds.filter(bed => bed.patient).length, patientCount);
    assert.ok(beds.filter(bed => bed.patient).every(bed => patientRecords.find(record => record.patient.id === bed.patient.id).patient.location.ward === wardLabel));
    assert.ok(!beds.some(bed => bed.patient?.id === 'DEMO-2062'), 'Outpatients never occupy ward beds');
    assert.ok(beds.some(bed => bed.status === 'Available'));
    assert.ok(beds.some(bed => bed.status === 'Cleaning'));
    assert.ok(beds.some(bed => bed.status === 'Reserved'));
    assert.ok(beds.some(bed => bed.status === 'Closed'));
  }
  const movedPatient = structuredClone(patientRecords[0]);
  movedPatient.patient.location = { setting: 'Inpatient', ward: 'Ward 4A', bed: '21' };
  assert.equal(getWardBeds('4a', [movedPatient])[0].patient.id, movedPatient.patient.id);
  assert.equal(getWardBeds('4b', [movedPatient]).filter(bed => bed.patient).length, 0);
  assert.deepEqual(getWardBeds('unknown', patientRecords), []);
});

test('patients awaiting beds appear in both ward views without occupying a bed or exposing restricted names', () => {
  const waiting = structuredClone(patientRecords[0]);
  waiting.patient.location = { setting: 'Inpatient', ward: 'Ward 4B', bed: null };
  const render = (mode, restricted = false) => renderWardWorkspace({ records: [{ ...waiting, restricted }], departmentId: 'medicine', wardId: '4b', mode, h: value => String(value ?? '') });
  assert.equal(getWardBeds('4b', [waiting]).filter(bed => bed.patient).length, 0);
  for (const mode of ['map', 'list']) {
    assert.match(render(mode), /Awaiting bed allocation/);
    assert.match(render(mode, true), /<strong>0\/33<\/strong> beds occupied/);
    assert.match(render(mode), /Maya Bennett/);
    assert.doesNotMatch(render(mode), /Bed null/);
    assert.doesNotMatch(render(mode, true), /Maya Bennett/);
    assert.match(render(mode, true), /data-anonymous/);
  }
});

test('both ward views put urgent handovers then longest waits first and show three before expansion', () => {
  const at = hour => `2026-12-04T${String(hour).padStart(2, '0')}:00:00+02:00`;
  const waiting = (id, hour, level) => ({
    patient: { id, name: 'Fictional ' + id, age: 55, sex: 'Female', location: { setting: 'Inpatient', ward: 'Ward 4B', bed: null } },
    encounters: [{ id, type: 'Inpatient', status: 'Active', start: at(hour) }],
    emergency: level ? [{ departedAt: at(hour), triage: { system: 'mts', level }, transfer: { ward: 'Ward 4B', admissionId: id } }] : [],
  });
  const records = [waiting('later', 9), waiting('urgent', 8, 3), waiting('first', 10, 1), waiting('earliest', 4), waiting('second', 7, 3)];
  const plans = [{ patientId: 'earliest', encounterId: 'earliest', profile: 'Monitored bed' }];
  const user = { role: 'nurse', wardId: '4b' };
  const waitInfo = id => bedWait(records.find(row => row.patient.id === id), plans, id === 'second', at(11));
  const render = (mode, extra) => renderWardWorkspace({ records, user, mode, h, departmentId: 'medicine', wardId: '4b', capacity: () => '<div id="capacity"></div>', waitInfo, ...extra });
  for (const mode of ['map', 'list']) {
    const html = render(mode);
    const capacity = html.indexOf('id="capacity"');
    assert.ok(html.indexOf('bed-queue') < capacity);
    if (mode === 'map') assert.ok(html.indexOf('bed-queue') < html.indexOf('floor-plan') && html.indexOf('floor-plan') < capacity);
    assert.equal(html.split('<details data-queue-ward')[0].match(/class="bed-queue-row/g).length, 3);
    assert.deepEqual([...html.matchAll(/data-bed-choose="4b\|([^"]+)"/g)].map(match => match[1]), ['first', 'second', 'urgent', 'earliest', 'later']);
    assert.match(html, /Waiting 7 h 0 min/);
    assert.match(html, /Isolation room/);
    assert.match(html, /Monitored bed/);
    assert.doesNotMatch(render(mode, { records: [] }), /bed-queue/);
    assert.doesNotMatch(render(mode, { records: records.slice(0, 3) }), /data-queue-ward/);
    assert.doesNotMatch(render(mode, { user: { ...user, permissions: [] } }), /data-bed-choose/);
    assert.doesNotMatch(render(mode, { user: { ...user, fieldAccess: { location: 'read' } } }), /data-bed-choose/);
    const hidden = render(mode, { records: records.map(item => ({ ...item, wardRestricted: true })), waitInfo: () => assert.fail('No chart lookup for a masked identity') });
    assert.doesNotMatch(hidden, /Fictional|ED triage|Waiting \d|data-bed-choose|data-patient=|Monitored bed/);
    assert.doesNotMatch(hidden.split('<section class="bed-queue"')[1].split('</section>')[0], /Occupied/);
  }
  records[2].events = [{ type: 'encounter', label: 'Transferred', encounterId: 'first', wardTo: 'Ward 4B', time: at(10).replace(':00:', ':40:') }];
  assert.equal(waitInfo('first').wait, 'Waiting 20 min');
  assert.equal(waitInfo('first').priority, null, 'the earlier ED priority does not follow a later transfer');
  records[1].emergency[0].transfer.cancelledAt = at(9);
  assert.equal(waitInfo('urgent').priority, null);
  records[2].events[0].time = at(11).replace('00+', '00.015+');
  assert.equal(waitInfo('first').wait, 'Waiting 0 min', 'fixed clock saves include sequence milliseconds');
});

test('sample ward plans name beds after their room and place every bed inside a patient room', () => {
  // A staff unit without beds (Radiology) has no plan; every other ward has one.
  assert.deepEqual(departments.flatMap(item => item.wards).filter(ward => !hasBeds(ward.id)).map(ward => ward.id), ['radiology-unit']);
  for (const ward of bedDepartments().filter(item => !item.emergency).flatMap(item => item.wards)) {
    const beds = getWardBeds(ward.id, []), rooms = wardRooms(ward.id).filter(room => ['patient', 'intensive'].includes(room.kind));
    assert.ok(beds.length && rooms.length, ward.label);
    assert.equal(new Set(beds.map(bed => bed.number)).size, beds.length, `${ward.label}: bed names are unique`);
    for (const bed of beds) {
      assert.ok(validBedName(bed.number), `${ward.label} ${bed.number}`);
      const room = rooms.filter(item => bed.x > item.x && bed.x < item.x + item.w && bed.y > item.y && bed.y < item.y + item.h);
      assert.equal(room.length, 1, `${ward.label} ${bed.number} lies in one room`);
      // 12 alone in a room, 17-1 and 17-2 sharing room 17, INT-1 in the intensive care room.
      const together = beds.filter(item => item.x > room[0].x && item.x < room[0].x + room[0].w && item.y > room[0].y && item.y < room[0].y + room[0].h);
      if (['icu', 'recovery', 'nicu'].includes(ward.id)) continue;
      if (room[0].kind === 'intensive') assert.match(bed.number, /^INT-\d+$/);
      else if (together.length === 1) assert.match(bed.number, /^\d+$/);
      else assert.equal(bed.number, `${room[0].label}-${together.indexOf(bed) + 1}`);
    }
    if (rooms.some(room => room.kind === 'intensive')) assert.equal(rooms.toSorted((a, b) => b.w * b.h - a.w * a.h)[0].kind, 'intensive', `${ward.label}: the intensive care room is the largest`);
  }
  for (const name of ['', '4 1', '1-2-3', '-1', 'x'.repeat(9), 13, null]) assert.equal(validBedName(name), false, String(name));
});

test('the floor plan names only patients whose chart the person may read', () => {
  const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  const records = patientRecords.map(record => record.patient.name === 'Maya Bennett' ? { ...record, restricted: true } : record);
  const render = more => renderWardWorkspace({ records, departmentId: 'medicine', wardId: '4b', mode: 'map', h: escape, ...more });
  for (const mode of ['map', 'list']) {
    const html = render({ mode });
    assert.ok(!html.includes('Maya Bennett') && !html.includes('DEMO-2048 '), `${mode}: the withheld patient is not named`);
    assert.match(html, /data-patient="DEMO-2048" data-anonymous/, `${mode}: the bed still opens the chart, after a reason`);
    assert.ok(html.includes('Leo Anders'));
  }
  assert.match(render(), /class="bed occupied masked" data-left="15" data-top="11.6"/);
  assert.ok(!render().includes('data-plan-edit'), 'Only bed managers edit the plan');
  const editing = render({ user: { id: 'demo-siim', headOf: 'medicine' }, edit: true });
  assert.match(editing, /data-bed-place="4b-17-1"/);
  assert.ok(!editing.includes('data-bed-drag'), 'While editing, dragging moves beds, not patients');
  assert.ok(!render({ user: { id: 'demo-mart', headOf: 'surgery' }, edit: true }).includes('data-bed-place'), 'Another department’s head does not edit this plan');
  assert.ok(!render({ canOpen: false }).includes('data-patient='), 'Workspaces without charts only show the plan');
});

test('anonymous occupancy cannot produce a chart link even for a ward-assigned scoped user', () => {
  const record = structuredClone(patientRecords[0]);
  record.patient.id = 'occupied-4b-12';
  record.patient.name = 'Occupied';
  record.restricted = true;
  record.wardRestricted = true;
  const user = { id: 'scoped-ward-user', role: 'nurse', wardId: '4b', wardAccess: true };
  for (const mode of ['map', 'list']) {
    const html = renderWardWorkspace({ records: [record], user, departmentId: 'medicine', wardId: '4b', mode, h: value => String(value ?? '') });
    assert.doesNotMatch(html, /data-patient=|data-anonymous/);
    assert.match(html, /Occupied/);
  }
});

test('hospice is a distinct inpatient ward with four private rooms and allocatable beds', () => {
  const ward = departments.flatMap(department => department.wards).find(item => item.id === 'hospice');
  assert.equal(ward.label, 'Hospice');
  const beds = getWardBeds('hospice', patientRecords);
  assert.equal(beds.length, 4);
  assert.deepEqual(beds.map(bed => bed.status), ['Available', 'Available', 'Occupied', 'Occupied']);
  assert.equal(wardRooms('hospice').filter(room => room.kind === 'patient').length, 4);
  assert.equal(findBed('hospice-1').ward.id, 'hospice');
  const moved = structuredClone(patientRecords);
  moved[0].patient.location = { setting: 'Inpatient', ward: 'Hospice', bed: '1' };
  assert.equal(getWardBeds('hospice', moved).find(bed => bed.number === '1').patient.id, moved[0].patient.id);
});

test('a moved bed snaps to a nearby bed or wall line, otherwise to half a percent inside the plan', async () => {
  const { snapPosition } = await import('../ehr/beds.js');
  const lines = [{ at: 25, guide: 25 }, { at: 44.27, guide: 40 }];
  assert.deepEqual(snapPosition(24.6, lines, 0.8), { value: 25, guide: 25 });
  assert.deepEqual(snapPosition(44, lines, 0.8), { value: 44.3, guide: 40 }, 'a wall snap puts the bed edge beside the wall and the guide on it');
  assert.deepEqual(snapPosition(30.3, lines, 0.8), { value: 30.5 });
  assert.deepEqual(snapPosition(-4, [], 0.8), { value: 0 });
  assert.deepEqual(snapPosition(104, [{ at: 101, guide: 100 }], 3), { value: 100, guide: 100 });
});

test('a unit without beds stays out of ward pickers and the ward view, except for a bed manager', () => {
  const radiologist = { id: 'demo-indrek', role: 'radiologist', wardId: 'radiology-unit' }, admin = { id: 'a', role: 'doctor', admin: true };
  assert.ok(bedDepartments().some(item => item.emergency), 'The emergency department keeps its bays');
  assert.ok(!bedDepartments().some(item => item.id === 'radiology'));
  assert.equal(viewableWard('radiology-unit', radiologist), '4b', 'Radiology staff open the first ward');
  assert.equal(viewableWard('3a', radiologist), '3a');
  assert.equal(viewableWard('ed', radiologist), 'ed');
  assert.equal(viewableWard('radiology-unit', admin), 'radiology-unit', 'An administrator can still draw its plan');
  assert.doesNotMatch(wardPicker('ward-filter', '4b', 'Ward', radiologist), /radiology-unit/);
  assert.match(wardPicker('unit-ward', 'radiology-unit', 'Ward', radiologist), /value="radiology-unit" selected/, 'The current unit stays selectable');
  assert.match(wardPicker('ward-filter', '4b', 'Ward', admin), /radiology-unit/);
});
