import test from 'node:test';
import assert from 'node:assert/strict';
import { demoNow, tallinnDate, addDays } from '../ehr/model.js';
import { slotTimes, seedSlotsAround } from '../ehr/orders.js';
import { availableStudyDates, studyTimeFields, prerequisiteFields, readPrerequisites, machineCalendarRows, hoursPeriodFields } from '../ehr/study-scheduling.js';

const today = tallinnDate(demoNow), near = addDays(today, 1), distant = addDays(today, 45);
const study = { id: 'test-study', kind: 'service', minutes: 30 };
const slot = (date, from = '10:00', to = '11:00') => ({ studyId: study.id, date, from, to, status: 'Open' });
const bookFor = (slots, busy = []) => ({ config: { imaging: [], services: [study], machines: [], fields: [] }, slots, busy, serviceOrders: [], imagingOrders: [] });

test('study scheduling finds only open dates with actual free slots, including sparse future dates', () => {
  const book = bookFor([slot(distant), slot(near, '09:00', '09:30'), slot(addDays(today, -1)), slot(addDays(today, 91)), { ...slot(addDays(today, 2)), status: 'Closed' }]);
  const nearTime = slotTimes(study, near, book.slots)[0];
  book.busy.push({ id: 'booked-order', studyId: study.id, at: nearTime });
  assert.deepEqual(availableStudyDates(study, book).map(entry => [entry.day, entry.times.length]), [[distant, 7]], 'A full date and dates outside the horizon are unavailable');
  const first = slotTimes(study, distant, book.slots)[0];
  const html = studyTimeFields(study, book);
  assert.ok(html.includes(`value="${distant}"`), 'Initial date jumps directly to the earliest free day');
  assert.ok(html.includes(`id="study-time" value="${first}"`), 'Initial free time is selected');
  assert.ok(html.includes(`data-available-dates="[&quot;${distant}&quot;]"`), 'The date picker receives only dates with actual free times');
  const reschedule = studyTimeFields(study, book, { at: nearTime, exceptId: 'booked-order' });
  assert.ok(reschedule.includes(`value="${near}"`));
  assert.ok(reschedule.includes(`id="study-time" value="${nearTime}"`), 'An existing booking stays selected when rescheduling itself');
});

test('explicit empty days and untimed orders remain available without hiding an empty schedule', () => {
  const book = bookFor([slot(distant)]);
  const emptyDay = studyTimeFields(study, book, { day: near });
  assert.ok(emptyDay.includes(`value="${near}"`), 'An explicitly entered empty date does not jump away');
  assert.ok(emptyDay.includes('No free times on this day.'));
  assert.ok(studyTimeFields(study, book, { at: '' }).includes('id="study-time" value=""'), 'An explicit untimed selection is preserved');
  const none = studyTimeFields(study, bookFor([]));
  assert.ok(none.includes('data-available-dates="[]"'));
  assert.ok(none.includes('No free times in the next 90 days.'));
  assert.ok(none.includes('Without a time'), 'An entirely empty schedule still allows an untimed order');
});

test('study appointments use the common visual month and full current-day timetable', () => {
  const slots = Array.from({ length: 5 }, (_, index) => slot(addDays(today, index + 1), '10:00', '14:00'));
  const html = studyTimeFields(study, bookFor(slots));
  assert.ok(html.includes('data-scheduling-timetable="study"'));
  assert.ok(html.includes(`data-scheduling-date-choice="${addDays(today, 5)}"`), 'The month shows later bookable dates');
  assert.equal((html.match(/data-scheduling-choice="[^"]+"/g) || []).length, 43, 'Every five-minute start that fits on the selected day remains directly selectable');
  assert.ok(html.includes('data-scheduling-selected'));
  assert.ok(!html.includes('<select'), 'The shared visual picker does not fall back to a time dropdown');
});

test('shared room fits 08:15 after a short procedure, checks gaps on both sides and masks bookings', () => {
  const exam = { ...study, roomId: 'room-a', label: 'Long study' };
  const rooms = [{ id: exam.roomId, label: 'Room A', gap: 0 }];
  const book = bookFor([{ roomId: exam.roomId, date: near, from: '08:00', to: '10:00', status: 'Open' }]);
  Object.assign(book.config, { rooms, services: [exam] });
  const starts = slotTimes(exam, near, book.slots);
  book.busy.push({ id: 'hidden', studyId: 'short', roomId: exam.roomId, at: starts[0], minutes: 15, patientId: 'DEMO-HIDDEN' },
    { id: 'other', roomId: 'room-b', at: starts[3], minutes: 45 },
    { id: 'later', studyId: 'short', roomId: exam.roomId, at: starts[12], minutes: 15 });
  assert.equal(availableStudyDates(exam, book)[0].times[0], starts[3]);
  const html = studyTimeFields(exam, book);
  assert.match(html, /08:15–08:45/);
  assert.doesNotMatch(html, /DEMO-HIDDEN/);
  rooms[0].gap = 5;
  assert.deepEqual(availableStudyDates(exam, book)[0].times, [starts[4], starts[5], starts[16], starts[17], starts[18]]);
  book.slots.push({ roomId: exam.roomId, date: near, from: '09:30', to: '09:35', status: 'Blocked' });
  assert.deepEqual(availableStudyDates(exam, book)[0].times, [starts[4], starts[5]]);
  const restricted = studyTimeFields(exam, book);
  assert.match(restricted, /study-square blocked/);
  assert.match(restricted, /study-square gap/);
  assert.match(restricted, /Minimum gap 5 min/);
});

test('study calendar paints five-minute cells and preserves each full time interval', () => {
  const exam = { id: 'pleural', modality: 'Ultrasound', kind: 'imaging', label: 'Pleural puncture', minutes: 45 };
  const scanner = { id: 'us', label: 'Ultrasound 1', modality: 'Ultrasound' };
  const slots = [{ ...slot(near, '08:00', '10:00'), studyId: exam.id, machineId: scanner.id }];
  const book = { config: { imaging: [exam], services: [], machines: [scanner], fields: [] }, slots, busy: [] };
  const html = studyTimeFields(exam, book);
  assert.match(html, />45 min</);
  assert.match(html, /aria-label="08:05–08:50"/);
  assert.equal((html.match(/data-minute="/g) || []).length, 24);
  assert.equal((html.match(/ in-range"/g) || []).length, 9);
  assert.doesNotMatch(html, /<strong>Available<\/strong>/);
  assert.equal((html.match(/data-scheduling-choice="[^"]+"/g) || []).length, 16);
});

test('imaging appointment timetable uses the chosen compatible machine and shows MRI field strength', () => {
  const examination = { id: 'imaging-mri-test', kind: 'imaging', label: 'MRI test', modality: 'MRI', minutes: 30 };
  const machines = [{ id: 'mr15', label: 'MRI 1.5 T', modality: 'MRI', fieldStrength: '1.5 T' }, { id: 'mr3', label: 'MRI 3 T', modality: 'MRI', fieldStrength: '3 T' }, { id: 'ct', label: 'CT scanner', modality: 'CT' }];
  const slots = [{ ...slot(near), studyId: examination.id, machineId: 'mr15' }, { ...slot(distant, '13:00', '14:00'), studyId: examination.id, machineId: 'mr3' }];
  const book = { config: { imaging: [examination], services: [], machines, fields: [] }, slots, busy: [] };
  assert.deepEqual(availableStudyDates(examination, book, null, 'mr15').map(entry => entry.day), [near]);
  assert.deepEqual(availableStudyDates(examination, book, null, 'mr3').map(entry => entry.day), [distant]);
  const html = studyTimeFields(examination, book, { prefix: 'scanner', machineId: 'mr3' });
  assert.ok(html.includes('id="scanner-machine"'));
  assert.ok(html.includes('value="mr3" selected'));
  assert.ok(html.includes('MRI 1.5 T') && html.includes('MRI 3 T'));
  assert.ok(!html.includes('CT scanner'), 'Only machines matching the study modality are offered');
  assert.ok(html.includes(`value="${distant}"`), 'The date defaults to a free day on the selected scanner');
});

test('study pickers show occupied context without another patient identity and release the moved order itself', () => {
  const book = bookFor([slot(near, '10:00', '12:00')]);
  const at = slotTimes(study, near, book.slots)[0];
  book.serviceOrders = [{ id: 'existing', serviceId: study.id, plannedAt: at, status: 'Ordered', patientId: 'DEMO-PRIVATE', requester: 'Private requester' }];
  book.busy = [{ id: 'existing', studyId: study.id, at, minutes: 30 }];
  const html = studyTimeFields(study, book, { day: near });
  assert.ok(html.includes('data-scheduling-entry="existing"') && html.includes('Booked'));
  assert.ok(!html.includes('DEMO-PRIVATE') && !html.includes('Private requester'));
  assert.ok(!html.includes(`data-scheduling-choice="${at}"`), 'An occupied time cannot be chosen');
  const moving = studyTimeFields(study, book, { day: near, at, exceptId: 'existing' });
  assert.ok(moving.includes(`data-scheduling-choice="${at}"`), 'The current order is not treated as a conflicting patient');
  assert.ok(!moving.includes('data-scheduling-entry="existing"'));
});

test('machine calendar shows booked duration once and collapses contiguous free start choices', () => {
  const at = `${near}T08:00:00.000Z`, end = `${near}T09:30:00.000Z`;
  const entry = { at, minutes: 30, order: { id: 'mri-whole-body', minutes: 90 } };
  const choices = Array.from({ length: 7 }, (_, index) => new Date(Date.parse(end) + index * 5 * 60000).toISOString());
  const rows = machineCalendarRows([entry], new Set([...choices, `${near}T11:00:00.000Z`]));
  assert.equal(rows.length, 3, 'A 90-minute booking and eight free choices produce three meaningful rows');
  assert.equal(rows[0].entry, entry);
  assert.equal(rows[0].to, end, 'The recorded 90-minute duration wins over a later protocol duration');
  assert.deepEqual(rows[1], { at: end, to: `${near}T10:00:00.000Z`, count: 7 });
  assert.deepEqual(rows[2], { at: `${near}T11:00:00.000Z`, to: `${near}T11:00:00.000Z`, count: 1 });
});

test('no compatible scanner leaves untimed imaging usable without an impossible required selection', () => {
  const examination = { id: 'imaging-mri-test', kind: 'imaging', label: 'MRI test', modality: 'MRI', minutes: 30 };
  const book = { config: { imaging: [examination], services: [], machines: [{ id: 'ct', label: 'CT scanner', modality: 'CT' }], fields: [] }, slots: [], busy: [] };
  const html = studyTimeFields(examination, book, { prefix: 'scanner' });
  const scanner = html.match(/<select id="scanner-machine"[^>]*>/)[0];
  assert.ok(scanner.includes('disabled'));
  assert.ok(!scanner.includes('required'), 'An empty machine list does not block an untimed request');
  assert.ok(html.includes('No compatible machines configured.'));
  assert.ok(html.includes('id="scanner-time" value=""') && html.includes('Without a time'));
});

test('daily opening hours keep independent native clock pairs and allow an explicitly closed day', () => {
  const html = hoursPeriodFields([{ from: '08:00', to: '10:00' }, { from: '14:00', to: '16:00' }]);
  assert.equal((html.match(/data-study-hours-period=/g) || []).length, 2);
  assert.equal((html.match(/type="time"/g) || []).length, 4);
  assert.ok(html.includes('id="study-slot-from"') && html.includes('id="study-slot-to"'));
  assert.ok(html.includes('id="study-slot-from-1"') && html.includes('value="14:00"'));
  assert.ok(html.includes('data-study-hours-remove="0"') && html.includes('data-study-hours-remove="1"'));
  assert.equal(hoursPeriodFields([]), '', 'A closed day does not acquire an implicit opening interval');
});

test('study safety radios keep unanswered distinct from an explicit No and retain boolean API values', () => {
  const examination = { ...study, label: 'Test study', unit: 'Radiology' };
  const config = { fields: [
    { form: 'Test study', label: 'Pacemaker or ICD', type: 'Yes/No', required: 'Yes' },
    { form: 'Test study', label: 'Transport assistance', type: 'Yes/No', required: 'No' },
    { form: 'Test study', label: 'Weight', type: 'Number', required: 'No' },
  ] };
  const initial = prerequisiteFields(examination, config, {}, 'safety');
  const requiredGroup = initial.split('</fieldset>')[0];
  assert.equal((requiredGroup.match(/type="radio"/g) || []).length, 2);
  assert.ok(!requiredGroup.includes('checked'), 'A required safety question has no implicit answer');
  assert.ok(initial.includes('name="safety-question-0"'));
  assert.match(initial, /value=""[^>]*checked/, 'Optional answers can remain unanswered or be cleared');
  assert.match(prerequisiteFields(examination, config, { 'Pacemaker or ICD': false }, 'safety'), /value="false"[^>]*checked/);
  const values = new Map([['0', 'false'], ['1', ''], ['2', '1,5']]);
  const container = { querySelector(selector) {
    const index = selector.match(/data-study-question="(\d+)"/)[1];
    if (Number(index) < 2) assert.ok(selector.endsWith(':checked'), 'Boolean reads only the explicitly selected radio');
    return values.has(index) ? { value: values.get(index) } : null;
  } };
  assert.deepEqual(readPrerequisites(container, examination, config, 'safety'), { 'Pacemaker or ICD': false, Weight: 1.5 });
  values.delete('0');
  assert.deepEqual(readPrerequisites(container, examination, config, 'safety'), { Weight: 1.5 }, 'An unanswered required question is omitted for validation instead of becoming No');
});

test('procedure calendars open the seeded hours around a later demo date', () => {
  const later = addDays(today, 40), day = addDays(later, 14);
  assert.ok(seedSlotsAround(`${later}T08:00:00Z`).some(slot => slot.studyId === 'services-gastroscopy' && slot.date === day), 'endoscopy has hours two weeks after the moved clock');
});
