import test from 'node:test';
import assert from 'node:assert/strict';
import {
  seedTemplates, templateSlots, checkTemplate, slotProblem, matches, resourceUse, dayPlan,
  canManageCalendar, bookedWithToday, blockedBookings, checkBlock,
} from '../ehr/outpatient.js';
import { getDemoNow, tallinnDate } from '../ehr/model.js';

const now = '2026-12-04T08:30:00Z';
const admin = { id: 'demo-andres', role: 'doctor', admin: true };
const doctor = { id: 'demo-rasmus', role: 'resident' };
const empty = { templates: [], appointments: [], blocks: [] };
const station = number => ({
  ...seedTemplates.find(item => item.id === `TPL-RILEY-HD${number}`),
  from: '07:30', to: '11:30', validFrom: '2026-12-04',
});
const slot = number => templateSlots(station(number), '2026-12-07')[0];
const booking = number => ({ ...slot(number), id: `APT-${number}`, patientId: `PAT-${number}`, status: 'Booked' });

test('dialysis calendars have no default clinician and only privileged staff manage resource hours', () => {
  for (const number of [1, 2]) assert.equal(station(number).userId, null);
  assert.equal(checkTemplate(station(1), { user: admin, calendar: empty, now }).userId, null);
  assert.equal(checkTemplate(station(1), { user: { id: 'head', role: 'doctor', headOf: 'medicine' }, calendar: empty, now }).userId, null);
  assert.throws(() => checkTemplate(station(1), { user: doctor, calendar: empty, now }), /department head or an administrator/);
  assert.equal(canManageCalendar({ role: 'doctor', id: null }, null), false);
  assert.equal(canManageCalendar(doctor, null), false);
  assert.throws(() => checkTemplate({ ...station(1), restriction: 'own' }, { user: admin, calendar: empty, now }), /resource calendar/);
  const normal = { ...seedTemplates[0], validFrom: '2026-12-04' };
  assert.throws(() => checkTemplate({ ...normal, userId: null }, { user: admin, calendar: empty, now }), /calendar owner/);
  assert.equal(checkTemplate(normal, { user: admin, calendar: empty, now }).userId, 'demo-eleri');
  assert.equal(checkTemplate({ ...station(1), userId: doctor.id }, { user: doctor, calendar: empty, now }).userId, doctor.id, 'Explicit clinician assignments remain supported');
});

test('independent dialysis stations can open and book simultaneously while room and device clashes remain blocked', () => {
  const calendar = { ...empty, templates: [station(1)], appointments: [booking(1)] };
  assert.equal(checkTemplate(station(2), { user: admin, calendar, now }).room, 'Dialysis station 2');
  assert.equal(slotProblem(slot(2), calendar), null);
  assert.throws(() => checkTemplate(station(1), { user: admin, calendar, now }), /overlap another template/);
  assert.match(slotProblem({ ...slot(2), room: 'Dialysis station 1' }, calendar), /room or device/);
  assert.match(slotProblem({ ...slot(2), deviceId: 'hd-1' }, calendar), /room or device/);
  assert.equal(slotProblem(slot(1), { ...empty, appointments: [{ ...booking(1), status: 'Cancelled' }] }), null);
});

test('ownerless dialysis ignores unrelated clinician blocks and device maintenance but respects assigned staff', () => {
  const target = slot(2), clinicianBlock = { userId: doctor.id, start: target.start, end: target.end, status: 'Active' };
  const otherMaintenance = { deviceId: 'hd-1', start: target.start, end: target.end, status: 'Active' };
  const calendar = { ...empty, blocks: [clinicianBlock, otherMaintenance] };
  assert.equal(slotProblem(target, calendar), null);
  assert.equal(slotProblem({ ...target, userId: undefined }, calendar), null, 'Absent owners never match maintenance entries with no userId');
  assert.match(slotProblem({ ...target, staffIds: [doctor.id] }, calendar), /clinician has blocked/);
  assert.match(slotProblem(target, { ...empty, blocks: [{ ...otherMaintenance, deviceId: 'hd-2' }] }), /device is blocked/);
  const assigned = { ...target, staffIds: [doctor.id] };
  assert.match(slotProblem(assigned, { ...empty, appointments: [{ ...booking(1), staffIds: [doctor.id] }] }), /clinician is already booked/);
  const staffEntries = [{ kind: 'absence', userId: doctor.id, status: 'Active', start: target.start, end: target.end }];
  assert.equal(slotProblem(target, { ...empty, staffEntries }), null);
  assert.match(slotProblem(assigned, { ...empty, staffEntries }), /Required staff are absent/);
  assert.deepEqual(blockedBookings(clinicianBlock, [{ ...booking(1), staffIds: [doctor.id] }]).map(item => item.id), ['APT-1']);
  assert.throws(() => checkBlock({ userId: doctor.id, start: target.start, end: target.end, reason: 'Leave' }, { user: admin, calendar: { ...empty, appointments: [{ ...booking(1), staffIds: [doctor.id] }] }, now }), /Cancel the booked appointments/);
});

test('doctor views and chart relationships use actual assigned staff, never a missing owner', () => {
  const resource = slot(1);
  assert.equal(matches(resource, 'doctor', ''), false);
  assert.equal(matches(resource, 'doctor', doctor.id), false);
  assert.equal(matches({ ...resource, staffIds: [doctor.id] }, 'doctor', ''), true);
  assert.equal(matches({ ...resource, staffIds: [doctor.id] }, 'doctor', doctor.id), true);
  assert.equal(matches(resource, 'clinic', 'Dialysis'), true);
  assert.equal(matches(resource, 'room', 'Dialysis · Dialysis station 1'), true);
  const start = `${tallinnDate(getDemoNow())}T08:00:00+02:00`;
  const appointments = [{ ...booking(1), start }];
  assert.equal(bookedWithToday({ role: 'doctor', id: null }, 'PAT-1', appointments), false);
  assert.equal(bookedWithToday(doctor, 'PAT-1', appointments), false);
  assert.equal(bookedWithToday(doctor, 'PAT-1', [{ ...appointments[0], staffIds: [doctor.id] }]), true);
  const calendar = { ...empty, templates: [station(1)], appointments };
  assert.deepEqual(dayPlan(calendar, '2026-12-07', 'doctor', '', now).free, []);
});

test('dialysis utilization reports station and device capacity without phantom clinician rows or links', () => {
  const maintenance = { deviceId: 'hd-1', start: slot(1).start, end: slot(1).end, status: 'Active' };
  const calendar = { templates: [station(1), station(2)], appointments: [booking(2)], blocks: [maintenance] };
  const rows = resourceUse(calendar, '2026-12-07', 1);
  assert.ok(rows.every(row => row.kind !== 'doctor'));
  assert.ok(rows.every(row => [...row.links].every(link => !link.startsWith('doctor:'))));
  assert.equal(rows.find(row => row.kind === 'device' && row.id === 'hd-2').open, 240);
  assert.equal(rows.find(row => row.kind === 'device' && row.id === 'hd-2').booked, 240);
  assert.equal(rows.some(row => row.kind === 'device' && row.id === 'hd-1'), false);
  assert.equal(dayPlan(calendar, '2026-12-07', 'device', 'hd-2', now).blocks.length, 0);
  assert.equal(dayPlan(calendar, '2026-12-07', 'device', 'hd-1', now).blocks.length, 1);
});
