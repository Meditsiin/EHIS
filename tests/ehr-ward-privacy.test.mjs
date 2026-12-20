import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { canReadWard, renderWardWorkspace, getWardBeds } from '../ehr/wards.js';
import { patientRecords, tallinnDate, demoNow } from '../ehr/model.js';
import { needsAccessReason } from '../ehr/access-log.js';
import { installBeds, renderBedView } from '../ehr/beds.js';
import { installAdt } from '../ehr/adt.js';
import { installOutpatient, renderSchedule } from '../ehr/outpatient.js';

test('radiology chart relationships do not grant ward identities or reveal unrelated bed mappings', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres'), radiologist = await app.as('demo-indrek');
    const booked = await admin('/bed-bookings', 'POST', { patientId: 'DEMO-2062', ward: 'Ward 4B', bed: '11', from: tallinnDate(demoNow), nights: 2, reason: 'Privacy test admission' });
    assert.equal(booked.status, 200);
    let data = (await radiologist('/workspace')).data;
    // the radiologist's own unit is Radiology, which has no beds; no organisation default ward applies.
    assert.deepEqual([data.currentUser.wardId, data.currentUser.wardAccess], ['radiology-unit', true], 'A radiology unit is not a ward assignment on 4B');
    const maya = data.records.find(record => record.patient.id === 'DEMO-2048');
    assert.equal(maya.restricted, undefined, 'Source radiology examinations authorize their necessary chart');
    assert.equal(maya.wardRestricted, true);
    assert.ok(maya.events.some(event => event.type === 'imaging'));
    assert.equal(needsAccessReason(data.currentUser, maya, data), false);
    assert.equal((await radiologist('/patients/DEMO-2048/access', 'POST', {})).status, 200, 'Opening relevant radiology charts requires no artificial break-glass reason');
    const unrelated = data.records.find(record => record.restricted && patientRecords.some(source => source.patient.id === record.patient.id && source.patient.location.ward === 'Ward 4B'));
    assert.ok(unrelated);
    assert.equal(unrelated.patient.location.ward, undefined);
    assert.equal(unrelated.patient.location.bed, undefined);
    assert.ok(unrelated.encounters.every(encounter => !encounter.location), 'Encounter copies cannot restore the hidden ward/bed association');
    assert.equal((await radiologist(`/patients/${unrelated.patient.id}/history`)).status, 403);
    assert.equal((await radiologist(`/patients/${unrelated.patient.id}/access`, 'POST', {})).status, 400);
    assert.ok(data.wardRecords.length > 40);
    assert.ok(data.wardRecords.every(record => record.patient.id.startsWith('occupied-') && record.patient.name === 'Occupied' && !record.patient.personalCode));
    assert.equal(getWardBeds('4b', data.wardRecords).filter(bed => bed.patient).length, 24, 'Anonymization retains actual occupancy');
    assert.ok(data.wardBookings.every(row => row.anonymous && row.patientId.startsWith('occupied-booking-') && row.patientName === 'Occupied'));
    assert.ok(!JSON.stringify(data.wardRecords).includes('DEMO-2048'));
    assert.ok(!JSON.stringify(data.wardBookings).includes('DEMO-2062'));
    for (const mode of ['map', 'list']) {
      const html = renderWardWorkspace({ records: data.wardRecords, user: data.currentUser, departmentId: 'medicine', wardId: '4b', mode, h: value => String(value ?? '') });
      assert.doesNotMatch(html, /Maya Bennett|Leo Anders|DEMO-2048|data-patient=/);
      assert.match(html, /Occupied/);
    }
    assert.equal((await radiologist(`/patients/${unrelated.patient.id}/access`, 'POST', { reason: { kind: 'consultation' } })).status, 200);
    data = (await radiologist('/workspace')).data;
    assert.equal(data.records.find(record => record.patient.id === unrelated.patient.id).restricted, undefined);
    assert.ok(data.wardRecords.every(record => record.patient.name === 'Occupied'), 'A chart reason does not grant ward directory access');

    assert.equal((await admin('/admin/users/demo-indrek', 'PUT', { role: 'radiologist', admin: false, headOf: null, wardId: '4b' })).status, 200);
    data = (await radiologist('/workspace')).data;
    assert.equal(data.currentUser.wardAccess, true);
    assert.ok(data.wardRecords.some(record => record.patient.id === 'DEMO-2048'));
    assert.ok(data.wardRecords.filter(record => record.patient.location.ward === 'Ward 4A').every(record => record.patient.name === 'Occupied'), 'An explicit ward grant does not grant another ward');
    assert.equal((await radiologist('/imaging-orders', 'POST', { patientId: 'DEMO-2048' })).status, 403, 'Chart access does not add ordering rights');
  } finally { await app.close(); }
});

test('ward membership remains separate from individual chart access and clinical department access', () => {
  const radiologist = { id: 'demo-indrek', role: 'radiologist', wardId: '4b', wardAccess: false };
  assert.equal(canReadWard(radiologist, '4b'), false);
  assert.equal(canReadWard({ ...radiologist, wardAccess: true }, '4b'), true);
  assert.equal(canReadWard({ ...radiologist, wardAccess: true }, '4a'), false);
  assert.equal(canReadWard({ role: 'doctor', wardId: '4b', wardAccess: true }, '4a'), true);
  assert.equal(canReadWard({ role: 'doctor', wardId: '4b', wardAccess: true }, '3a'), false);
  const visibleChart = { ...patientRecords[0], restricted: false, wardRestricted: true };
  const html = renderWardWorkspace({ records: [visibleChart], user: radiologist, departmentId: 'medicine', wardId: '4b', mode: 'map', h: value => String(value ?? '') });
  assert.doesNotMatch(html, /Maya Bennett|data-patient=/);
  const unrelated = { ...patientRecords[3], events: [], imaging: [] };
  const imagingOrder = { id: 'IMG-cancelled', patientId: unrelated.patient.id, status: 'ordered' };
  const context = { teams: [], assignments: [], imagingOrders: [imagingOrder] };
  assert.equal(needsAccessReason(radiologist, unrelated, context), false);
  assert.equal(needsAccessReason(radiologist, unrelated, { ...context, staffUpdates: [{ id: `event:${unrelated.patient.id}:imaging-${imagingOrder.id}`, patientId: unrelated.patient.id, role: 'radiology', status: 'Cancelled' }] }), true, 'A cancelled filler item alone does not grant chart access');
});

test('canonical bed data cannot restore unrelated ward identities, and chart grants do not reveal ward directories', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres'), radiologist = await app.as('demo-indrek');
    const register = async name => {
      const response = await admin('/patients', 'POST', { unknown: true, name, sex: 'Male', age: 40 });
      assert.equal(response.status, 200, response.data.error);
      return response.data.records.find(record => record.patient.name === name).patient.id;
    };
    const bookedId = await register('Private booking patient');
    const booked = await admin('/bed-bookings', 'POST', { patientId: bookedId, ward: 'Ward 4B', bed: '11', from: tallinnDate(demoNow), nights: 2, reason: 'Private booking reason' });
    assert.equal(booked.status, 200, booked.data.error);
    const bookingId = booked.data.bedBookings.find(row => row.patientId === bookedId).id;
    const planIds = [];
    for (const name of ['Private plan patient', 'Unrelated plan patient']) {
      const id = await register(name);
      const admitted = await admin(`/patients/${id}/encounters`, 'POST', { type: 'Inpatient', ward: 'Ward 4B', bed: null, reason: 'Bed planning', responsibleUserId: 'demo-andres' });
      assert.equal(admitted.status, 200, admitted.data.error);
      const encounter = admitted.data.records.find(record => record.patient.id === id).encounters.find(row => row.type === 'Inpatient' && row.status === 'Active');
      const plan = await admin(`/patients/${id}/bed-plan`, 'PUT', { encounterId: encounter.id, profile: null, plannedDischarge: new Date(Date.parse(demoNow) + 86400000).toISOString() });
      assert.equal(plan.status, 200, plan.data.error);
      planIds.push(id);
    }
    let data = (await radiologist('/workspace')).data;
    assert.ok(!data.bedBookings.some(row => row.patientId === bookedId));
    assert.ok(!data.bedPlans.some(row => planIds.includes(row.patientId)));
    assert.ok(data.wardBookings.some(row => row.anonymous && row.ward === 'Ward 4B' && row.bed === '11'), 'Anonymous operational booking capacity remains visible');
    const waiting = data.wardRecords.filter(row => row.patient.id.startsWith('occupied-4b-waiting-')).map(row => Number(row.patient.id.split('-').at(-1)));
    assert.deepEqual(waiting, Array.from({ length: waiting.length }, (_, index) => index + 1), 'Anonymous waiting IDs contain only ward-local occupancy counters');
    const source = (await admin('/workspace')).data.records.filter(record => record.patient.location.setting === 'Inpatient');
    assert.equal(source.every((record, index) => record.patient.location.ward === data.wardRecords[index].patient.location.ward && record.patient.location.bed === data.wardRecords[index].patient.location.bed), false, 'Ward projection order cannot be zipped with directory order to recover bed identities');
    const surface = { addEventListener() {} };
    installBeds({ state: { ...data, role: 'radiology', wardId: '4b' }, records: () => data.records, root: surface, dialog: surface, date: value => String(value).slice(0, 10), stamp: value => String(value) });
    const calendar = renderBedView('calendar');
    assert.ok(calendar.includes('bed-day booked'));
    assert.ok(!calendar.includes('data-bed-booking='), 'Anonymous bookings are plain status cells, not dead links to synthetic IDs');
    assert.doesNotMatch(calendar + renderBedView('overview'), /Private booking patient|Private plan patient|Unrelated plan patient|Private booking reason/);
    assert.equal((await radiologist(`/patients/${planIds[0]}/access`, 'POST', { reason: { kind: 'consultation' } })).status, 200);
    data = (await radiologist('/workspace')).data;
    assert.ok(data.bedPlans.some(row => row.patientId === planIds[0]), 'A deliberately opened clinical chart retains its own bed plan');
    assert.ok(!data.bedPlans.some(row => row.patientId === planIds[1]), 'Opening one chart does not expose another patient’s bed plan');
    assert.ok(data.wardRecords.every(record => record.patient.name === 'Occupied'), 'The individual chart grant does not reveal ward identities');
    assert.equal((await radiologist(`/patients/${bookedId}/access`, 'POST', { reason: { kind: 'consultation' } })).status, 200);
    data = (await radiologist('/workspace')).data;
    assert.ok(data.bedBookings.some(row => row.id === bookingId && row.patientId === bookedId), 'An authorized clinical booking keeps its real ID for cancellation and admission');
    assert.ok(data.wardBookings.every(row => row.anonymous && !row.patientId.includes(bookedId)), 'Ward booking projection stays anonymous after individual chart access');
  } finally { await app.close(); }
});

test('whoever made a booking in a ward they cannot read still sees it there; others do not', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), radiologist = await app.as('demo-indrek');
    const registered = await doctor('/patients', 'POST', { unknown: true, name: 'Own booking patient', sex: 'Male', age: 50 });
    assert.equal(registered.status, 200, registered.data.error);
    const patientId = registered.data.records.find(record => record.patient.name === 'Own booking patient').patient.id;
    const booked = await doctor('/bed-bookings', 'POST', { patientId, ward: 'Ward 3A', bed: '7-1', from: tallinnDate(demoNow), nights: 2, reason: 'Booked from another ward' });
    assert.equal(booked.status, 200, booked.data.error);
    const bookingId = booked.data.bedBookings.find(row => row.patientId === patientId).id;
    let data = (await doctor('/workspace')).data;
    assert.equal(canReadWard(data.currentUser, '3a'), false, 'The booker works outside Ward 3A');
    assert.ok(data.wardBookings.some(row => row.id === bookingId && !row.anonymous));
    const surface = { addEventListener() {} };
    installBeds({ state: { ...data, role: 'clinician', wardId: '3a' }, records: () => data.records, root: surface, dialog: surface, date: value => String(value).slice(0, 10), stamp: value => String(value) });
    assert.ok(renderBedView('calendar').includes(`data-bed-booking="${bookingId}"`), 'The booker can open their booking from the ward calendar');
    data = (await radiologist('/workspace')).data;
    assert.ok(!JSON.stringify(data.wardBookings).includes(patientId), 'Another person outside the ward sees only anonymous capacity');
  } finally { await app.close(); }
});

test('admission bed choices and resource counts use anonymous occupancy instead of redacted chart locations', () => {
  const current = { ...patientRecords[0], restricted: false, wardRestricted: true };
  const other = patientRecords[1];
  const canonical = [current, { ...other, restricted: true, patient: { ...other.patient, location: { setting: 'Inpatient' } } }];
  const projection = [current, other].map(record => ({ patient: { id: `occupied-4b-${record.patient.location.bed}`, name: 'Occupied', location: record.patient.location }, restricted: true, wardRestricted: true }));
  const changes = [], bed = { innerHTML: '', dataset: {} }, surface = { addEventListener() {} };
  const state = { patientId: current.patient.id, wardRecords: projection, bedStatuses: {}, role: 'clinician', currentUser: { id: 'demo-andres', role: 'doctor', wardId: '3a' } };
  // The bed picker is shared from beds.js; it lists a ward's beds when the ward changes (dataset.ward is the listed ward).
  const context = { state, records: () => canonical, root: surface, dialog: { addEventListener(type, handler) { if (type === 'change') changes.push(handler); }, querySelector() { return bed; } } };
  installBeds(context);
  installAdt(context);
  const changeWard = () => { bed.dataset = { ward: 'Ward 3A' }; changes.forEach(handler => handler({ target: { id: 'adt-ward', value: 'Ward 4B', closest: () => null } })); };
  changeWard();
  assert.ok(bed.innerHTML.includes(`value="${current.patient.location.bed}"`), 'The readable patient’s own bed stays selectable despite anonymous ward identity');
  assert.ok(!bed.innerHTML.includes(`value="${other.patient.location.bed}"`), 'Another occupied bed cannot be offered as free when its chart location is redacted');
  canonical[1] = other;
  state.wardRecords = [];
  changeWard();
  assert.ok(bed.innerHTML.includes(`value="${other.patient.location.bed}"`), 'An explicitly empty live projection never falls back to canonical chart locations');
  delete state.wardRecords;
  changeWard();
  assert.ok(!bed.innerHTML.includes(`value="${other.patient.location.bed}"`), 'Static fixtures without a projection still use their complete occupancy records');
  state.wardRecords = projection;
  canonical[1] = { ...other, restricted: true, patient: { ...other.patient, location: { setting: 'Inpatient' } } };
  Object.assign(state, { outpatient: { appointments: [], templates: [], blocks: [] }, referrals: [], scheduleMode: 'resources', schedule: { by: 'clinic', id: 'Internal medicine', range: 'week', date: tallinnDate(demoNow) } });
  installOutpatient({ state, records: () => canonical, root: surface, dialog: surface, date: value => String(value).slice(0, 10), stamp: value => String(value) });
  const html = renderSchedule();
  assert.match(html, /Internal medicine · Ward 4B<\/td><td>2 \/ /, 'Resource occupancy counts both patients without needing either ward identity');
});

test('ward patient flow withholds readable radiology discharge and booking identities until ward access', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres'), radiologist = await app.as('demo-indrek');
    const planned = await admin('/patients/DEMO-2048/bed-plan', 'PUT', { encounterId: 'current', profile: null, plannedDischarge: new Date(Date.parse(demoNow) + 86400000).toISOString() });
    assert.equal(planned.status, 200, planned.data.error);
    const booked = await admin('/bed-bookings', 'POST', { patientId: 'DEMO-2062', ward: 'Ward 4B', bed: '11', from: tallinnDate(demoNow), nights: 2, reason: 'Ward flow privacy booking' });
    assert.equal(booked.status, 200, booked.data.error);
    let data = (await radiologist('/workspace')).data;
    for (const id of ['DEMO-2048', 'DEMO-2062']) assert.equal(data.records.find(record => record.patient.id === id).restricted, undefined, 'The radiology chart itself remains readable');
    assert.ok(data.bedPlans.some(plan => plan.patientId === 'DEMO-2048'), 'Clinical chart context retains its own discharge plan');
    assert.ok(data.bedBookings.some(booking => booking.patientId === 'DEMO-2062'), 'Clinical chart context retains its own admission booking');
    assert.ok(!Object.values(data.careTransitions.flow).flat().some(row => ['DEMO-2048', 'DEMO-2062'].includes(row.patientId)), 'Ward flow does not turn individual chart access into a ward directory');
    assert.equal((await admin('/admin/users/demo-indrek', 'PUT', { role: 'radiologist', admin: false, headOf: null, wardId: '4b' })).status, 200);
    data = (await radiologist('/workspace')).data;
    assert.ok(data.careTransitions.flow.tomorrow.some(row => row.patientId === 'DEMO-2048'));
    assert.ok(data.careTransitions.flow.scheduled.some(row => row.patientId === 'DEMO-2062'), 'Future admissions follow the booked ward, not the current outpatient location');
  } finally { await app.close(); }
});

test('shift cover opens one ward for one session, is audited and ends on return, expiry or sign-out; the receiving ward sees an incoming transfer without the chart', async () => {
  const app = await fixture();
  try {
    const maya = 'DEMO-2048', admin = await app.as(), nurse = await app.as('demo-kertu'), other = await app.as('demo-kertu');
    const ok = async (request, ...args) => { const { status, data } = await request(...args); assert.equal(status, 200, data.error); return data; };
    const restricted = data => data.records.find(row => row.patient.id === maya).restricted;
    const cover = wardId => ok(nurse, '/session/cover', 'POST', { wardId });
    assert.ok(restricted(await ok(nurse, '/workspace')));
    assert.equal((await nurse('/session/cover', 'POST', { wardId: 'unknown' })).status, 400);
    assert.ok(!restricted(await cover('4b')));
    assert.ok(restricted(await ok(other, '/workspace')), 'Another session of the same person is not covering');
    assert.ok(restricted(await cover(null)), 'Returning ends the cover');
    await cover('4b');
    await ok(admin, '/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-05T10:30', expectedVersion: 0 });
    assert.ok(restricted(await ok(nurse, '/workspace')), 'The cover expires with the shift');
    await cover('4b');
    await ok(nurse, '/session/end', 'POST', {});
    const audit = (await ok(admin, '/admin/audit')).entries.filter(entry => entry.userId === 'demo-kertu');
    for (const action of ['ward.cover-started', 'ward.cover-ended']) assert.equal(audit.filter(entry => entry.action === action).length, 3, action);
    await ok(admin, '/admin/users/demo-eleri', 'PUT', { roles: ['itadmin'], admin: true, headOf: null, grants: [], revokes: [], idleMinutes: null });
    assert.equal((await (await app.as('demo-eleri'))('/session/cover', 'POST', { wardId: '4b' })).status, 403, 'An IT administrator covers no ward');

    const receiving = await app.as('demo-kertu'), bedPlan = `/patients/${maya}/bed-plan`;
    const plan = { encounterId: 'current', plannedDischarge: null, profile: null, transferWard: 'NICU', transferAt: new Date(Date.parse((await ok(admin, '/workspace')).now) + 3600000).toISOString() };
    assert.equal((await admin(bedPlan, 'PUT', { ...plan, transferAt: null })).status, 400);
    assert.equal((await receiving(bedPlan, 'PUT', plan)).status, 403);
    await ok(admin, bedPlan, 'PUT', plan);
    const data = await ok(receiving, '/workspace');
    assert.ok(restricted(data));
    assert.deepEqual(data.incomingTransfers, [{ wardId: 'nicu', at: plan.transferAt }]);
    await ok(admin, `/patients/${maya}/details/location`, 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 4A', bed: '22' } });
    assert.deepEqual((await ok(receiving, '/workspace')).incomingTransfers, [], 'A move elsewhere supersedes the planned transfer');
  } finally { await app.close(); }
});
