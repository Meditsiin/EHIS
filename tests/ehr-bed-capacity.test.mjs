import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { defaultNurse } from '../ehr/care-teams.js';
import { seedAdminConfig } from '../ehr/admin.js';
import { capacityCensus, used, planned, treatingId } from '../ehr/bed-capacity.js';
import { today } from '../ehr/model.js';
import { receivingDepartment, stepDownDepartment } from '../ehr/bed-capacity-view.js';

const row = (departmentId, general, intensive = 0, protectedBeds = []) => ({ departmentId, general, intensive, protectedBeds });
const byWard = (data, id) => data.capacity.wards.find(item => item.wardId === id);
const total = (data, id) => data.capacity.totals.find(item => item.departmentId === id);
const stay = record => record.encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
const patient = (data, id) => data.records.find(record => record.patient.id === id);

test('a transfer to a ward of another department defaults to that department; nurses keep the step-down rule', () => {
  assert.deepEqual([receivingDepartment('Ward 4B', 'Psychiatric ward'), receivingDepartment('Psychiatric ward', 'Ward 4B'), receivingDepartment('Ward 4B', 'Ward 4A'), receivingDepartment('ICU', 'Ward 3A')], ['psychiatry', 'medicine', null, 'surgery']);
  assert.deepEqual([stepDownDepartment('Ward 4B', 'Psychiatric ward'), stepDownDepartment('ICU', 'Ward 3A')], [null, 'surgery']);
});

test('an extra general bed in place of intensive care shows a type excess without double-counting the patient', () => {
  const census = beds => capacityCensus(beds.map(bed => ({
    patient: { location: { setting: 'Inpatient', ward: 'Ward 4B', bed } },
    encounters: [{ type: 'Inpatient', status: 'Active', departmentId: 'rheumatology' }],
  })), seedAdminConfig.orgUnits, []);
  const numbers = ['11', '12', '13', '14', '15', '16'];
  const mixed = census([...numbers, null]).totals.find(item => item.departmentId === 'rheumatology');
  assert.deepEqual([mixed.usedGeneral, mixed.general, mixed.usedIntensive, mixed.intensive], [6, 5, 0, 1]);
  assert.deepEqual([mixed.overflow, mixed.outside, mixed.waiting], [0, 0, 1]);
  const extra = census([...numbers, 'INT-1']).totals.find(item => item.departmentId === 'rheumatology');
  assert.deepEqual([used(extra), planned(extra), extra.overflow, extra.outside], [7, 6, 1, 0]);
});

test('physical nursing follows the bed while the doctor, department and overflow follow the admission', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), renal = await app.as('demo-renal-nurse'), other = await app.as('demo-tiina');
    const id = 'DEMO-2062', path = '/patients/' + id;
    const admit = await doctor(path + '/encounters', 'POST', { type: 'Inpatient', ward: 'Ward 4B', bed: '11', reason: 'Observation', responsibleUserId: 'demo-andres' });
    assert.equal(admit.status, 200, admit.data.error);
    const before = total(admit.data, 'medicine');
    assert.equal(patient((await renal('/workspace')).data, id).restricted, true);
    const transfer = path + '/encounters/' + stay(patient(admit.data, id)).id + '/transfer';
    const move = { ward: 'Nephrology ward', bed: '1', reason: 'Ward overflow' };
    const moved = await doctor(transfer, 'POST', move);
    assert.equal(moved.status, 200, moved.data.error);
    const data = (await renal('/workspace')).data, local = patient(data, id);
    assert.ok(!local.restricted);
    assert.equal(local.patient.location.ward, move.ward);
    assert.equal(stay(local).responsibleUserId, 'demo-andres');
    assert.equal(treatingId(local), 'medicine');
    assert.equal(defaultNurse([data.currentUser], local, data).id, 'demo-renal-nurse');
    assert.ok(data.wardRecords.some(item => item.patient.id === id));
    assert.equal(patient((await other('/workspace')).data, id).restricted, true);
    assert.equal(used(total(data, 'medicine')), used(before));
    assert.equal(total(data, 'medicine').outside, before.outside + 1);
    assert.equal(used(total(data, 'nephrology')), 0);
    const overflow = byWard(data, 'renal').rows.find(item => item.departmentId === 'medicine');
    assert.deepEqual([used(overflow), planned(overflow), overflow.overflow], [1, 0, 1]);
    assert.equal((await renal(transfer, 'POST', { ...move, departmentId: 'nephrology' })).status, 403);
    assert.equal((await doctor(transfer, 'POST', { ...move, departmentId: 'invalid' })).status, 400);
    assert.equal((await doctor(transfer, 'POST', { ...move, departmentId: 'nephrology', previousDepartmentId: 'surgery' })).status, 409);
    const changed = await doctor(transfer, 'POST', { ...move, departmentId: 'nephrology', previousDepartmentId: 'medicine' });
    assert.equal(changed.status, 200, changed.data.error);
    assert.equal(used(total(changed.data, 'nephrology')), 1);
    assert.equal(stay(patient(changed.data, id)).responsibleUserId, 'demo-andres');
    const returnToWard = () => doctor(path + '/details/location', 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 4B', bed: '11' } });
    assert.equal((await returnToWard()).status, 409, 'The previous bed is awaiting cleaning');
    assert.equal((await doctor('/beds/4b-11', 'PUT', { status: 'Available' })).status, 200);
    assert.equal((await returnToWard()).status, 200);
    assert.equal(patient((await renal('/workspace')).data, id).restricted, true);
    const report = await doctor('/reports/bed-capacity');
    assert.equal(report.status, 200, report.data.error);
    assert.ok(report.data.history.some(point => point.totals.some(item => item.departmentId === 'medicine' && item.outside === 1)));
    assert.ok(!JSON.stringify(report.data).includes(id));
  } finally { await app.close(); }
});

test('a booking checks every night of protection and admission retains the booked service', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), doctor = await app.as('demo-eleri');
    const override = { from: '2026-12-05', to: '2026-12-05', rows: [row('nephrology', 8, 0, ['2'])] };
    const plan = await admin('/wards/renal/allocation', 'PUT', { expectedVersion: 0, rows: [row('nephrology', 8)], override });
    assert.equal(plan.status, 200, plan.data.error);
    const booking = { patientId: 'DEMO-2062', ward: 'Nephrology ward', bed: '2', departmentId: 'medicine', from: '2026-12-04', nights: 2, reason: 'Observation' };
    assert.equal((await doctor('/bed-bookings', 'POST', booking)).status, 403);
    const booked = await doctor('/bed-bookings', 'POST', { ...booking, bed: '3' });
    assert.equal(booked.status, 200, booked.data.error);
    const item = booked.data.bedBookings.find(entry => entry.patientId === booking.patientId);
    const admitted = await doctor('/bed-bookings/' + item.id + '/admit', 'POST', { expectedVersion: 1 });
    assert.equal(admitted.status, 200, admitted.data.error);
    assert.equal(stay(patient(admitted.data, booking.patientId)).departmentId, 'medicine');
    assert.equal(total(admitted.data, 'medicine').outside, 1);
  } finally { await app.close(); }
});

test('shared plans validate capacity, date limits, protections, access and versions', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), doctor = await app.as('demo-eleri'), nurse = await app.as('demo-renal-nurse');
    const url = '/wards/renal/allocation', rows = [row('nephrology', 6, 0, ['1']), row('medicine', 1), row('rheumatology', 1)];
    const body = { expectedVersion: 0, rows };
    assert.equal((await nurse(url, 'PUT', body)).status, 403);
    for (const invalid of [[row('bad', 1)], [row('medicine', 9)], [row('medicine', 1, 1)], [row('medicine', 1), row('medicine', 1)], [row('medicine', 1, 0, ['3','2'])]]) {
      assert.equal((await admin(url, 'PUT', { ...body, rows: invalid })).status, 400);
    }
    const override = { from: '2026-12-04', to: '2026-12-04', rows: [row('nephrology', 5, 0, ['1']), row('medicine', 3)] };
    const saved = await admin(url, 'PUT', { ...body, override });
    assert.equal(saved.status, 200, saved.data.error);
    assert.equal(byWard(saved.data, 'renal').rows[1].general, 3);
    assert.equal((await admin(url, 'PUT', body)).status, 409);
    const input = { type: 'Inpatient', ward: 'Nephrology ward', bed: '1', departmentId: 'medicine', reason: 'Overflow', responsibleUserId: 'demo-eleri' };
    const path = '/patients/DEMO-2062/encounters';
    assert.equal((await doctor(path, 'POST', input)).status, 403);
    const admitted = await doctor(path, 'POST', { ...input, bed: '2' });
    assert.equal(admitted.status, 200, admitted.data.error);
    assert.equal(byWard(admitted.data, 'renal').rows[1].usedGeneral, 1);
    assert.equal((await nurse('/patients/DEMO-2062/details/location', 'PUT', { value: { setting: 'Inpatient', ward: input.ward, bed: '1' } })).status, 403);
    assert.equal((await admin('/beds/renal-1/remove', 'POST', {})).status, 409);
    assert.equal((await admin('/beds/renal-8/remove', 'POST', {})).status, 400);
    const next = await admin('/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-05T10:30', expectedVersion: 0 });
    assert.equal(next.status, 200, next.data.error);
    assert.equal(byWard((await admin('/workspace')).data, 'renal').rows[1].general, 1);
    assert.equal((await admin(url, 'PUT', { ...body, expectedVersion: 1, override: { ...override, to: '2026-12-03' } })).status, 400);
    const restored = await admin(url, 'PUT', { expectedVersion: 1, automatic: true });
    assert.equal(restored.status, 200, restored.data.error);
    const ward = byWard(restored.data, 'renal');
    assert.equal(ward.plan.version, 2);
    assert.equal(ward.plan.automatic, true);
    assert.equal(ward.rows[0].general, 8);
    assert.equal(ward.rows[1].overflow, 1);
    assert.equal((await admin(url, 'PUT', body)).status, 409);
  } finally { await app.close(); }
});

test('a head nurse with the bed manager right opens, closes and books beds in her department but does not admit', async () => {
  const app = await fixture();
  try {
    const headNurse = await app.as('demo-headnurse'), wardNurse = await app.as('demo-3a-nurse');
    const ok = response => { assert.equal(response.status, 200, response.data?.error); return response.data; };
    const me = ok(await headNurse('/workspace')).currentUser;
    assert.deepEqual([me.permissions.includes('manageBeds'), me.headOf], [true, null], 'The right, not department headship');
    assert.equal((await wardNurse('/wards/3a/beds', 'POST', { number: 'T1', x: 5, y: 5, temporary: true })).status, 403, 'A ward nurse');
    assert.equal((await headNurse('/wards/4b/beds', 'POST', { number: 'T1', x: 5, y: 5, temporary: true })).status, 403, 'Another department');
    ok(await headNurse('/wards/3a/beds', 'POST', { number: 'T1', x: 5, y: 5, temporary: true }));
    ok(await headNurse('/beds/3a-1', 'PUT', { status: 'Closed' }));
    assert.equal((await wardNurse('/beds/3a-1', 'PUT', { status: 'Available' })).status, 403);
    const booking = { patientId: 'DEMO-2062', ward: 'Ward 3A', bed: '2', from: today(), nights: 1, reason: 'Planned admission' };
    assert.equal((await wardNurse('/bed-bookings', 'POST', booking)).status, 403);
    const booked = ok(await headNurse('/bed-bookings', 'POST', booking)).bedBookings.find(item => item.patientId === booking.patientId && item.status === 'Booked');
    assert.equal((await headNurse(`/bed-bookings/${booked.id}/admit`, 'POST', { expectedVersion: booked.version })).status, 403, 'She does not admit');
    assert.equal((await headNurse(`/bed-bookings/${booked.id}/cancel`, 'POST', { expectedVersion: booked.version, reason: '' })).status, 400, 'A reason is required');
    ok(await headNurse(`/bed-bookings/${booked.id}/cancel`, 'POST', { expectedVersion: booked.version, reason: 'Bed needed for casualties' }));
  } finally { await app.close(); }
});

test('a bed manager cancels only their department\'s bookings and gains no chart access', async () => {
  const ok = response => { assert.equal(response.status, 200, JSON.stringify(response.data)); return response.data; };
  const nora = 'DEMO-2062';
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const headNurse = await app.as('demo-headnurse'), wardNurse = await app.as('demo-3a-nurse');
    const restricted = async () => ok(await headNurse('/workspace')).records.find(item => item.patient.id === nora)?.restricted;
    assert.equal(await restricted(), true, 'The head nurse does not read the chart');
    const book = async (ward, bed) => ok(await doctor('/bed-bookings', 'POST', { patientId: nora, ward, bed, from: today(), nights: 1, reason: 'Planned admission' }))
      .bedBookings.find(item => item.patientId === nora && item.ward === ward && item.status === 'Booked');
    const ward3a = await book('Ward 3A', '1'), ward4b = await book('Ward 4B', '11');
    const cancel = (user, item) => user(`/bed-bookings/${item.id}/cancel`, 'POST', { expectedVersion: item.version, reason: 'Bed needed for another patient' });
    assert.equal((await cancel(wardNurse, ward3a)).status, 403, 'A ward nurse does not manage bookings');
    assert.equal((await cancel(headNurse, ward4b)).status, 403, 'Another department\'s booking needs chart access');
    ok(await cancel(headNurse, ward3a));
    assert.equal(ok(await doctor('/workspace')).bedBookings.find(item => item.id === ward3a.id).status, 'Cancelled');
    assert.equal(await restricted(), true, 'Cancelling grants no chart access');
  } finally { await app.close(); }
});
