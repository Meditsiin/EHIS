import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftCalendarDate, calendarDays, calendarNavigation, appointmentTimeFields, handleCalendarNavigation, schedulingTimetable } from '../ehr/scheduling.js';

test('calendar periods use Monday weeks and month moves retain the day without overflowing', () => {
  assert.equal(shiftCalendarDate('2026-01-31', 1, 'month'), '2026-02-28');
  assert.equal(shiftCalendarDate('2028-01-31', 1, 'month'), '2028-02-29');
  assert.equal(shiftCalendarDate('2026-12-31', 1, 'month'), '2027-01-31');
  assert.equal(shiftCalendarDate('2026-03-31', -1, 'month'), '2026-02-28');
  assert.equal(shiftCalendarDate('2026-12-07', 1, 'week'), '2026-12-14');
  assert.deepEqual(calendarDays('2026-12-06', 'week'), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.equal(calendarDays('2028-02-20', 'month').length, 29);
  assert.deepEqual(calendarDays('2026-12-07'), ['2026-12-07']);
  assert.deepEqual(calendarDays('invalid', 'month'), []);
});

test('shared calendar controls expose period selection, a direct date and bounded month jumps', () => {
  const html = calendarNavigation({ prefix: 'visits', date: '2026-12-07', dateId: 'visit-date', min: '2026-12-07', max: '2027-03-07' });
  assert.ok(html.includes('id="visit-date"'));
  assert.ok(html.includes('data-scheduling-view="week"'));
  assert.ok(html.includes('data-scheduling-shift="1" data-scheduling-unit="month"'));
  assert.match(html, /data-scheduling-shift="-1" data-scheduling-unit="day"[^>]*disabled/);
  const month = calendarNavigation({ prefix: 'staff', date: '2026-12-07', range: 'month', ranges: [] });
  assert.equal((month.match(/data-scheduling-unit="month"/g) || []).length, 2, 'Month views have one previous and one next action');
  const all = calendarNavigation({ prefix: 'treatment', date: '2026-12-07', range: 'all', ranges: [['day', 'Day'], ['all', 'All']] });
  assert.ok(all.includes('data-scheduling-view="day"'));
  assert.ok(!all.includes('data-scheduling-shift'), 'All-time views do not offer irrelevant date navigation');
});

test('appointment controls retain distinct resources at the same time and escape supplied labels', () => {
  const html = appointmentTimeFields({ prefix: 'booking', day: '2027-01-07', timeId: 'op-slot', choices: [{ value: 'doctor-a|10', at: '2027-01-07T08:00:00Z', label: '10:00 · A <room>' }, { value: 'doctor-b|10', at: '2027-01-07T08:00:00Z', label: '10:00 · B' }], selected: 'doctor-b|10', availableDates: ['2027-01-07'] });
  assert.ok(html.includes('id="booking-day"'));
  assert.ok(html.includes('id="op-slot"'));
  assert.ok(html.includes('type="hidden" id="op-slot" value="doctor-b|10"'));
  assert.ok(html.includes('data-scheduling-choice="doctor-a|10"'));
  assert.match(html, /data-scheduling-choice="doctor-b\|10" aria-pressed="true"/);
  assert.ok(!html.includes('<select'), 'Appointment selection uses visual time buttons, never a dropdown');
  assert.ok(html.includes('A &lt;room&gt;'));
  assert.ok(html.includes('data-available-dates="[&quot;2027-01-07&quot;]"'));
  assert.ok(appointmentTimeFields({ prefix: 'empty', day: '2027-01-07' }).includes('No free times on this day.'));
});

test('one timetable renderer groups sorted entries by actual local hour and resource', () => {
  const entries = [
    { id: 'later', columnId: 'doctor-a', at: '2027-01-07T08:30:00Z', end: '2027-01-07T09:00:00Z', label: '<patient>', kind: 'booked' },
    { id: 'earlier', columnId: 'doctor-a', at: '2027-01-07T08:00:00Z', label: 'First', kind: 'booked' },
    { id: 'other', columnId: 'doctor-b', at: '2027-01-07T10:00:00Z', label: 'Meeting', kind: 'blocked' },
  ];
  const html = schedulingTimetable({ prefix: 'week', columns: [{ id: 'doctor-a', label: '<Doctor A>' }, { id: 'doctor-b', label: 'Doctor B' }], entries });
  assert.ok(html.includes('data-scheduling-timetable="week"'));
  assert.ok(html.includes('data-scheduling-column="doctor-a"'));
  assert.ok(html.includes('&lt;Doctor A&gt;') && html.includes('&lt;patient&gt;'));
  assert.ok(html.indexOf('data-scheduling-entry="earlier"') < html.indexOf('data-scheduling-entry="later"'));
  assert.equal((html.match(/class="scheduling-hour"/g) || []).length, 3, '10:00 through 12:00 retains the intervening empty hour');
  assert.ok(html.includes('scheduling-entry blocked'));
  assert.ok(!html.includes('data-scheduling-choice'), 'Busy periods cannot be selected as free appointments');
  const custom = schedulingTimetable({ prefix: 'custom', columns: [{ id: 'doctor-a' }], entries: [entries[0]], renderColumn: () => '<span>Custom header</span>', renderEntry: entry => `<button data-booking="${entry.id}">Open</button>` });
  assert.ok(custom.includes('<span>Custom header</span>') && custom.includes('data-booking="later"'));
});

test('visual appointment calendar disables unavailable dates and shows booked context without selecting it', () => {
  const options = { prefix: 'move', day: '2027-01-07', min: '2027-01-07', max: '2027-01-31', availableDates: ['2027-01-07'], choices: [{ value: 'free-a', at: '2027-01-07T08:00:00Z', label: '10:00 · Doctor A', resourceId: 'doctor-a', resourceLabel: 'Doctor A' }], busyEntries: [{ id: 'busy-a', columnId: 'doctor-a', at: '2027-01-07T09:00:00Z', label: 'Booked', kind: 'booked' }] };
  // SIM14 5N6: the first free time is not chosen for the user.
  assert.ok(appointmentTimeFields(options).includes('type="hidden" id="move-time" value=""'));
  const html = appointmentTimeFields({ ...options, selected: 'free-a' });
  assert.match(html, /data-scheduling-date-choice="2027-01-07"[^>]*aria-pressed="true"[^>]*>/);
  assert.match(html, /data-scheduling-date-choice="2027-01-08"[^>]*disabled/);
  assert.match(html, /data-scheduling-date-choice="2027-01-06"[^>]*disabled/);
  assert.ok(html.includes('data-scheduling-entry="busy-a"'));
  assert.ok(!html.includes('data-scheduling-choice="busy-a"'));
  assert.ok(html.includes('Selected appointment:') && html.includes('Doctor A'));
});

test('calendar event handling clamps jumps and ignores controls owned by other calendars', () => {
  const navigation = { dataset: { schedulingPrefix: 'visits', schedulingDate: '2026-12-31', schedulingRange: 'day', schedulingTodayDate: '2026-12-07', schedulingMin: '2026-12-07', schedulingMax: '2027-01-15' } };
  const button = { dataset: { schedulingShift: '1', schedulingUnit: 'month' }, hasAttribute: attribute => attribute === 'data-scheduling-shift' };
  const event = { type: 'click', target: { closest: selector => selector === 'button' ? button : navigation } };
  let changed;
  assert.equal(handleCalendarNavigation(event, 'other', value => { changed = value; }), false);
  assert.equal(changed, undefined);
  assert.equal(handleCalendarNavigation(event, 'visits', value => { changed = value; }), true);
  assert.deepEqual(changed, { date: '2027-01-15', range: 'day' });
  let renders = 0;
  handleCalendarNavigation(event, 'visits', () => {
    renders++;
    handleCalendarNavigation(event, 'visits', () => { renders++; });
  });
  assert.equal(renders, 1, 'Removing a focused date field cannot reenter the same calendar while it renders');
});
