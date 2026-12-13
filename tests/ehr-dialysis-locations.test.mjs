import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarRooms, checkTemplate, templateSlots, dayPlan } from '../ehr/outpatient.js';

const user = { id: 'demo-andres', role: 'doctor', admin: true };
const now = '2026-12-04T08:30:00Z';
const template = {
  userId: user.id, clinic: 'Dialysis', room: 'Keila dialysis centre', deviceId: null,
  weekdays: [1, 5], from: '08:00', to: '12:00', slotMinutes: 240,
  validFrom: '2026-12-04', validTo: '2027-03-04', restriction: null, ruleMode: 'block',
};
const calendar = { templates: [], appointments: [], blocks: [] };
const check = input => checkTemplate(input, { user, calendar, now });

test('external dialysis locations support four-hour slots and room calendars', () => {
  const saved = { ...check(template), id: 'TPL-KEILA' };
  const plan = { ...calendar, templates: [saved] };
  assert.ok(calendarRooms(plan).includes('Dialysis · Keila dialysis centre'));
  assert.equal(templateSlots(saved, '2026-12-07').length, 1);
  assert.equal(dayPlan(plan, '2026-12-07', 'room', 'Dialysis · Keila dialysis centre').free.length, 1);
  assert.throws(() => check({ ...template, clinic: 'Cardiology' }), /known consultation room/);
  assert.throws(() => check({ ...template, deviceId: 'hd-1' }), /device that stands in this room/);
});

test('external dialysis locations validate names and retain room filters for saved bookings', () => {
  for (const room of ['', ' ', ' Keila', 'Keila\ncentre', 'x'.repeat(121)]) {
    assert.throws(() => check({ ...template, room }), /known consultation room/);
  }
  const appointment = { clinic: 'Dialysis', room: 'Keila · station 1' };
  assert.ok(calendarRooms({ templates: [{ ...template, status: 'Removed' }], appointments: [appointment] }).includes('Dialysis · Keila · station 1'));
  assert.equal(calendarRooms({ templates: [template, template], appointments: [template] }).filter(room => room === 'Dialysis · Keila dialysis centre').length, 1);
});
