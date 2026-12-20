import { t, recordText } from './i18n.js';
import { getDemoNow, tallinnDate, tallinnTimeToISO, addDays, today, validDate } from './model.js';
import { clinics, bedDepartments, getWardBeds } from './wards.js';
import { staff, isAdmin } from './care-teams.js';
import { canAdmit, hasRecordedDeath } from './adt.js';
import { referralSpecialties, openReferrals, referralPriorities } from './referrals.js';
import { allows } from './permissions.js';
import { badge, addButton, h, r, field, input, inputValue, select, searchableSelect, footer, errorBox, showError, actionMenu } from './views.js';
import { patientPicker } from './patient-search.js';
import { shiftCalendarDate, calendarNavigation, handleCalendarNavigation, appointmentTimeFields, calendarDays, schedulingTimetable, handleAppointmentTimeClick } from './scheduling.js';
import { installWeekScroll } from './week-scroll.js';
import { formatDateInput } from './date-input.js';
import { installTableScroll } from './table-scroll.js';
import { installSchedulingDragDrop } from './scheduling-drag.js';
import { staffPicker, staffPickerValues, setStaffPickerExcluded } from './staff-search.js';

// Outpatient scheduling (W6): slot templates, blocked times, bookings and visit statuses, shared by the browser and the API.
export const visitTypes = ['Outpatient visit', 'Follow-up visit', 'Virtual visit', 'Day hospital', 'Consultation', 'Tumour board', 'Procedure'];
export const bookingPriorities = ['Routine', 'Urgent'];
// Booking rules a slot template can carry; ruleMode decides whether breaking one blocks the booking or only warns.
export const slotRestrictions = { cito: 'Urgent (cito) bookings only', 'follow-up': 'Follow-up visits only', own: 'Booked by the calendar owner only', referral: 'Referral required' };
const ruleMessages = { cito: 'This slot is reserved for urgent (cito) bookings.', 'follow-up': 'This slot is reserved for follow-up visits.', own: 'Only the calendar owner can book this slot.', referral: 'This slot needs a referral.' };
export const ruleModes = ['block', 'warn'];
// Extra bookings a template allows on an already booked slot (overbooking); each one asks for confirmation.
export const overbookingLimits = [0, 1, 2, 3];
export const noShowReasons = ['Did not come and could not be reached', 'Forgot the appointment', 'Ill or in hospital elsewhere', 'Came too late'];
export const slotLengths = [10, 15, 20, 30, 45, 60, 180, 240, 300];
// Medical devices and the room each one stands in.
export const devices = [
  { id: 'echo', label: 'Echocardiograph', clinic: 'Cardiology', room: 'Echocardiography room' },
  { id: 'endoscopy', label: 'Endoscopy tower', clinic: 'Gastroenterology', room: 'Endoscopy room' },
  { id: 'hd-1', label: 'Haemodialysis machine 1', clinic: 'Dialysis', room: 'Dialysis station 1' },
  { id: 'hd-2', label: 'Haemodialysis machine 2', clinic: 'Dialysis', room: 'Dialysis station 2' },
  { id: 'linac-1', label: 'Linac 1', clinic: 'Radiotherapy', room: 'Linac 1' },
  { id: 'linac-2', label: 'Linac 2', clinic: 'Radiotherapy', room: 'Linac 2' },
];
export const calendarViews = ['doctor', 'clinic', 'room', 'device', 'patient'];
export const initialSchedule = (user, date = today()) => ({ by: 'doctor', id: canAdmit(user) ? user.id : '', range: user?.preferences?.calendarRange || 'week', date });

// Estonian public holidays, stored per year. The calendar shows them as inactive days without slots.
const fixedHolidays = { '01-01': 'New Year’s Day', '02-24': 'Independence Day', '05-01': 'Spring Day', '06-23': 'Victory Day', '06-24': 'Midsummer Day', '08-20': 'Day of Restoration of Independence', '12-24': 'Christmas Eve', '12-25': 'Christmas Day', '12-26': 'Boxing Day' };
export const publicHolidays = {
  2026: { ...fixedHolidays, '04-03': 'Good Friday', '04-05': 'Easter Sunday', '05-24': 'Pentecost' },
  2027: { ...fixedHolidays, '03-26': 'Good Friday', '03-28': 'Easter Sunday', '05-16': 'Pentecost' },
};
export const holidayOn = date => publicHolidays[date.slice(0, 4)]?.[date.slice(5)] || null;
export const weekdayOf = date => new Date(date + 'T12:00:00Z').getUTCDay() || 7;

// Seeded weekly templates, valid two calendar years so slots are open more than a year ahead. Saved rows with the same id replace them.
const validity = { validFrom: '2026-01-01', validTo: '2027-12-31', restriction: null, ruleMode: 'block', deviceId: null, status: 'Active' };
export const seedTemplates = [
  { ...validity, id: 'TPL-ELENA-IM', userId: 'demo-eleri', clinic: 'Internal medicine', room: 'Consultation 2', weekdays: [1, 2, 3, 4, 5], from: '08:00', to: '12:00', slotMinutes: 30 },
  { ...validity, id: 'TPL-ELENA-ECHO', userId: 'demo-eleri', clinic: 'Cardiology', room: 'Echocardiography room', deviceId: 'echo', weekdays: [1, 5], from: '12:00', to: '14:00', slotMinutes: 30, restriction: 'referral', ruleMode: 'warn' },
  { ...validity, id: 'TPL-SAM-IM', userId: 'demo-siim', clinic: 'Internal medicine', room: 'Consultation 1', weekdays: [1, 3, 5], from: '08:00', to: '12:00', slotMinutes: 30 },
  { ...validity, id: 'TPL-SAM-CITO', userId: 'demo-siim', clinic: 'Internal medicine', room: 'Consultation 3', weekdays: [5], from: '12:00', to: '13:00', slotMinutes: 20, restriction: 'cito' },
  { ...validity, id: 'TPL-SAM-ENDO', userId: 'demo-siim', clinic: 'Gastroenterology', room: 'Endoscopy room', deviceId: 'endoscopy', weekdays: [2, 4], from: '09:00', to: '13:00', slotMinutes: 60 },
  { ...validity, id: 'TPL-RILEY-FU', userId: 'demo-rasmus', clinic: 'Internal medicine', room: 'Consultation 3', weekdays: [2, 4], from: '13:00', to: '16:00', slotMinutes: 30, restriction: 'follow-up' },
  // R8: haemodialysis sessions (Mon/Wed/Fri, four hours; morning on station 1, afternoon on station 2), booked singly or as a series.
  { ...validity, id: 'TPL-RILEY-HD1', userId: null, clinic: 'Dialysis', room: 'Dialysis station 1', deviceId: 'hd-1', weekdays: [1, 3, 5], from: '07:30', to: '11:30', slotMinutes: 240 },
  { ...validity, id: 'TPL-RILEY-HD2', userId: null, clinic: 'Dialysis', room: 'Dialysis station 2', deviceId: 'hd-2', weekdays: [1, 3, 5], from: '12:00', to: '16:00', slotMinutes: 240 },
  // The same calendar also accepts any external station published by a scheduler.
  ...[['UKU', 'Uku General Hospital'], ['PARNU', 'Pärnu · Ranniku dialysis centre'], ['NARVA', 'Narva · Jõe dialysis centre']].map(([id, room]) =>
    ({ ...validity, id: 'TPL-HD-' + id, userId: null, clinic: 'Dialysis', room, weekdays: [1, 2, 3, 4, 5, 6], from: '07:30', to: '15:30', slotMinutes: 240 })),
  // Treatment machines: 15-minute radiotherapy fractions on weekdays, booked as a series from the tumour board decision.
  { ...validity, id: 'TPL-RT-LINAC1', userId: 'demo-mari', clinic: 'Radiotherapy', room: 'Linac 1', deviceId: 'linac-1', weekdays: [1, 2, 3, 4, 5], from: '08:00', to: '16:00', slotMinutes: 15 },
  { ...validity, id: 'TPL-RT-LINAC2', userId: 'demo-mari', clinic: 'Radiotherapy', room: 'Linac 2', deviceId: 'linac-2', weekdays: [1, 2, 3, 4, 5], from: '08:00', to: '16:00', slotMinutes: 15 },
  // SIM12 5W10: an oncology clinic calendar, so oncology follow-ups can be booked.
  { ...validity, id: 'TPL-SIRJE-ONC', userId: 'demo-sirje', clinic: 'Oncology', room: 'Oncology consultation', weekdays: [1, 2, 3, 4, 5], from: '08:00', to: '12:00', slotMinutes: 30 },
  // SIM13 5C1: a cardiology clinic calendar, so cardiology follow-ups (including video visits) can be booked.
  { ...validity, id: 'TPL-PEETER-CARD', userId: 'demo-peeter', clinic: 'Cardiology', room: 'Cardiology consultation', weekdays: [1, 3], from: '09:00', to: '12:00', slotMinutes: 30 },
  // SIM14: antenatal visits; the midwife sees patients in the morning and the obstetrician after her in the same room.
  { ...validity, id: 'TPL-EPP-ANTENATAL', userId: 'demo-epp', clinic: 'Obstetrics', room: 'Antenatal consultation', weekdays: [1, 2, 3, 4, 5], from: '08:00', to: '12:00', slotMinutes: 30 },
  { ...validity, id: 'TPL-HELEN-OBST', userId: 'demo-helenorg', clinic: 'Obstetrics', room: 'Antenatal consultation', weekdays: [1, 2, 3, 4, 5], from: '12:00', to: '15:00', slotMinutes: 30 },
  // SIM14 5N5: the neonatologist's follow-up clinic for babies discharged from the NICU.
  { ...validity, id: 'TPL-MARKO-NEO', userId: 'demo-marko', clinic: 'Neonatology', room: 'Neonatal follow-up', weekdays: [2, 4], from: '13:00', to: '15:00', slotMinutes: 30 },
  // SIM17: the orthopaedic surgeon's fracture clinic, so a child's plaster check can be booked at discharge.
  { ...validity, id: 'TPL-ORTHO', userId: 'demo-ortho', clinic: 'Orthopaedics', room: 'Orthopaedic consultation', weekdays: [1, 3, 5], from: '08:00', to: '12:00', slotMinutes: 15 },
  // The consultant psychiatrist's outpatient clinic, so a follow-up can be booked at discharge.
  { ...validity, id: 'TPL-PSYCH-OP', userId: 'demo-psychiatrist', clinic: 'Psychiatry', room: 'Psychiatric consultation', weekdays: [1, 3, 5], from: '09:00', to: '13:00', slotMinutes: 30 },
  { ...validity, id: 'TPL-ALEX-OWN', userId: 'demo-andres', clinic: 'Internal medicine', room: 'Consultation 1', weekdays: [2], from: '13:00', to: '15:00', slotMinutes: 30, restriction: 'own' },
];
export const seedBlocks = [
  { id: 'BLK-ELENA-MEETING', userId: 'demo-eleri', start: '2026-12-04T06:00:00.000Z', end: '2026-12-04T07:00:00.000Z', reason: 'Department meeting', status: 'Active' },
  { id: 'BLK-SAM-LEAVE', userId: 'demo-siim', start: '2026-12-20T22:00:00.000Z', end: '2026-12-31T22:00:00.000Z', reason: 'Annual leave', status: 'Active' },
];
const seeded = { createdAt: '2026-11-20T12:00:00.000Z', createdBy: 'Eleri Raud', priority: 'Routine', referralId: null, deviceId: null, status: 'Booked', version: 1 };
export const seedAppointments = [
  // Nora's visit activates her seeded "Current clinic visit" encounter on arrival.
  { ...seeded, id: 'APT-NORA', patientId: 'DEMO-2062', templateId: 'TPL-ELENA-IM', userId: 'demo-eleri', clinic: 'Internal medicine', room: 'Consultation 2', start: '2026-12-04T09:30:00.000Z', end: '2026-12-04T10:00:00.000Z', visitType: 'Follow-up visit', reason: 'Laboratory follow-up', encounterId: 'current' },
  // An inpatient booked into an outpatient device calendar: arrival keeps the ward stay.
  { ...seeded, id: 'APT-LEO-ECHO', patientId: 'DEMO-2051', templateId: 'TPL-ELENA-ECHO', userId: 'demo-eleri', clinic: 'Cardiology', room: 'Echocardiography room', deviceId: 'echo', start: '2026-12-04T10:30:00.000Z', end: '2026-12-04T11:00:00.000Z', visitType: 'Procedure', reason: 'Echocardiography after dizziness', createdBy: 'Andres Mägi' },
];

export const canBook = user => allows(user, 'book');
// Doctors and residents keep their own calendar; department heads and administrators manage everyone's.
export const canManageCalendar = (user, ownerId) => isAdmin(user) || Boolean(user?.headOf) || Boolean(ownerId && canAdmit(user) && user.id === ownerId);
export const isBooked = appointment => !['Cancelled', 'No-show'].includes(appointment.status);
const overlapping = (a, b) => Date.parse(a.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(a.end);
const staffIdsOf = item => [item.userId, ...(item.staffIds || [])].filter(Boolean);
// Booked appointments a block falls over: they stay booked and are listed for rebooking.
export const blockedBookings = (block, appointments) => appointments.filter(item => item.status === 'Booked' && (block.deviceId ? item.deviceId === block.deviceId : block.userId && staffIdsOf(item).includes(block.userId)) && overlapping(block, item));
export const roomKey = item => `${item.clinic} · ${item.room}`;
export const calendarRooms = calendar => [...new Set([
  ...clinics.flatMap(item => item.rooms.map(room => roomKey({ clinic: item.label, room }))),
  ...(calendar.templates || []).filter(item => item.status !== 'Removed').map(roomKey),
  ...(calendar.appointments || []).map(roomKey),
])];
const specialtyLabel = id => referralSpecialties.find(item => item.id === id)?.label;
// Booked with this clinician today counts as a care relationship for the chart access prompt.
// Today's patients of the person, or of their clinic: staff whose specialty is the clinic (e.g. the oncology day-unit nurse).
export const bookedTodayFor = (user, item) => Boolean(user?.id) && (staffIdsOf(item).includes(user.id) || (Boolean(user.specialty) && item.clinic === user.specialty)) && isBooked(item) && tallinnDate(item.start) === tallinnDate(getDemoNow());
export const bookedWithToday = (user, patientId, appointments = []) => appointments.some(item => item.patientId === patientId && bookedTodayFor(user, item));

const fail = (status, message, details) => { throw Object.assign(new Error(message), { status, details }); };
const minutes = clock => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
const clockText = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;

// The slots a template opens on one Tallinn date: none outside its validity, weekdays or on public holidays.
// Dialysis stations run on public holidays: a missed haemodialysis session is not a safe default.
export function templateSlots(template, date) {
  if (template.status === 'Removed' || date < template.validFrom || date > template.validTo || !template.weekdays.includes(weekdayOf(date)) || (holidayOn(date) && template.clinic !== 'Dialysis')) return [];
  // shortcut: one UTC offset per day (taken at noon); wrong only for night slots on the two clock-change Sundays.
  const noon = Date.parse(tallinnTimeToISO(`${date}T12:00`)), at = value => new Date(noon + (value - 720) * 60000).toISOString();
  const slots = [];
  for (let start = minutes(template.from); start + template.slotMinutes <= minutes(template.to); start += template.slotMinutes) {
    slots.push({ templateId: template.id, userId: template.userId, clinic: template.clinic, room: template.room, deviceId: template.deviceId, restriction: template.restriction, ruleMode: template.ruleMode, overbooking: template.overbooking || 0, start: at(start), end: at(start + template.slotMinutes) });
  }
  return slots;
}
export const matches = (item, by, id) => by === 'doctor' ? (id ? staffIdsOf(item).includes(id) : staffIdsOf(item).length > 0) : !by || !id || (by === 'clinic' ? item.clinic === id : by === 'room' ? roomKey(item) === id : by === 'device' ? item.deviceId === id : by === 'patient' ? item.patientId === id : true);

// Why a slot cannot take another booking, or null. calendar: { appointments, templates, blocks }.
// Overbooking: a template's booked slot takes up to slot.overbooking extra patients.
const sameSlot = (item, slot) => isBooked(item) && item.templateId === slot.templateId && item.start === slot.start;
export function slotProblem(slot, calendar) {
  const participants = staffIdsOf(slot);
  const block = calendar.blocks.find(block => block.status !== 'Removed' && (block.userId && participants.includes(block.userId) || block.deviceId && block.deviceId === slot.deviceId) && overlapping(block, slot));
  if (block) return block.deviceId ? 'The device is blocked for maintenance.' : 'The clinician has blocked this time.';
  if ((calendar.staffEntries || []).some(row => ['absence', 'event'].includes(row.kind) && row.status !== 'Removed' && overlapping(row, slot) && (participants.includes(row.userId) || row.participantIds?.some(id => participants.includes(id))))) return 'Required staff are absent or attending department training.';
  const shared = calendar.appointments.filter(item => sameSlot(item, slot)).length;
  const appointments = shared && shared <= (slot.overbooking || 0) ? calendar.appointments.filter(item => !sameSlot(item, slot)) : calendar.appointments;
  const clash = appointments.find(item => isBooked(item) && overlapping(item, slot) && (staffIdsOf(item).some(id => participants.includes(id)) || roomKey(item) === roomKey(slot) || (slot.deviceId && item.deviceId === slot.deviceId)));
  if (!clash) return null;
  return staffIdsOf(clash).some(id => participants.includes(id)) ? 'The clinician is already booked at this time.' : 'The room or device is already booked at this time.';
}

// Validates a booking against the slot templates, blocked times, other bookings and the slot's rules.
// Returns the slot and the warnings to confirm; refusals throw with an HTTP status.
export function checkBooking(input, { user, records, calendar, referrals = [], people = staff, now = getDemoNow() }) {
  if (!canBook(user)) fail(403, 'Your role cannot book appointments.');
  const record = records.find(item => item.patient.id === input?.patientId);
  if (!record) fail(400, 'Choose a known demo patient.');
  const template = calendar.templates.find(item => item.id === input.templateId);
  const start = typeof input.start === 'string' ? Date.parse(input.start) : NaN;
  const slot = template && Number.isFinite(start) && templateSlots(template, tallinnDate(start)).find(item => Date.parse(item.start) === start);
  if (!slot) fail(400, 'Choose a free slot from the calendar.');
  if (Date.parse(slot.end) <= Date.parse(now)) fail(400, 'This slot is already over.');
  if (!visitTypes.includes(input.visitType)) fail(400, 'Choose a visit type.');
  if (!bookingPriorities.includes(input.priority)) fail(400, 'Choose a booking priority.');
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length > 200 || /[\u0000-\u001f\u007f]/.test(reason)) fail(400, 'The reason can have at most 200 characters on one line.');
  // SIM13 5C5: preparation and instructions the patient sees with the appointment in the portal.
  const instructions = typeof input.instructions === 'string' ? input.instructions.trim() : '';
  if ((input.instructions !== undefined && typeof input.instructions !== 'string') || instructions.length > 500 || /[\u0000-\u0009\u000b-\u001f\u007f]/.test(instructions)) fail(400, 'Patient instructions can have at most 500 characters.');
  const additional = input.staffIds || [];
  if (!Array.isArray(additional) || additional.length > 10 || new Set(additional).size !== additional.length || additional.some(id => id === slot.userId || !people.some(person => person.id === id && ['doctor', 'resident', 'nurse', 'physiotherapist'].includes(person.role)))) fail(400, 'Choose up to ten different additional clinical staff.');
  if (additional.length) slot.staffIds = [...additional];
  const problem = slotProblem(slot, calendar);
  if (problem) fail(409, problem);
  const extra = calendar.appointments.some(item => sameSlot(item, slot));
  const patientId = record.patient.id, booked = calendar.appointments.filter(item => item.patientId === patientId && isBooked(item));
  if (booked.some(item => overlapping(item, slot))) fail(409, 'The patient already has an appointment at this time.');
  const open = openReferrals(referrals, { patientId });
  const referral = input.referralId ? open.find(item => item.id === input.referralId) : null;
  if (input.referralId && !referral) fail(409, 'This referral is no longer open for booking.');
  if (referral && specialtyLabel(referral.targetId) !== slot.clinic) fail(400, 'Book the referral in its own clinic.');
  const warnings = extra ? ['This slot is already booked. The patient is added as an extra booking (overbooking).'] : [];
  const broken ={ cito: input.priority !== 'Urgent', 'follow-up': input.visitType !== 'Follow-up visit', own: user.id !== slot.userId, referral: !referral }[slot.restriction];
  if (broken) { if (slot.ruleMode === 'warn') warnings.push(ruleMessages[slot.restriction]); else fail(409, ruleMessages[slot.restriction]); }
  if (booked.some(item => tallinnDate(item.start) === tallinnDate(slot.start))) warnings.push('The patient has another appointment on this day.');
  if (!referral && open.some(item => specialtyLabel(item.targetId) === slot.clinic)) warnings.push('The patient has an open referral to this clinic. Book from the referral to close it.');
  if (referral && referral.priority !== 'Routine' && Date.parse(slot.start) > Date.parse(referral.dueAt)) warnings.push('This slot is later than the urgent referral is due.');
  return { slot, record, referral, reason, instructions, warnings };
}
// Moving re-checks the booking as if the appointment's own slot and referral were free again.
export function checkMove(appointment, input, { calendar, referrals = [], ...context }) {
  if (appointment.status !== 'Booked') fail(409, 'Only a booked appointment can be moved.');
  const target = calendar.templates.find(template => template.id === input.templateId);
  if (target && target.clinic !== appointment.clinic) fail(400, 'Move the appointment to a slot in the same clinic.');
  const { patientId, visitType, priority, reason, referralId } = appointment;
  return checkBooking({ patientId, visitType, priority, reason, referralId, staffIds: appointment.staffIds || [], templateId: input.templateId, start: input.start },
    { ...context, calendar: { ...calendar, appointments: calendar.appointments.filter(item => item.id !== appointment.id) }, referrals: referrals.map(item => item.id === referralId ? { ...item, appointmentId: null } : item) });
}

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
function hasOpening(from, to, weekdays, clinic) {
  const first = weekdayOf(from);
  return weekdays.some(day => {
    for (let date = addDays(from, (day - first + 7) % 7); date <= to; date = addDays(date, 7)) {
      if (clinic === 'Dialysis' || !holidayOn(date)) return true;
    }
    return false;
  });
}
// Validates a new weekly slot template ("open slots").
export function checkTemplate(input, { user, calendar, people = staff, now = getDemoNow() }) {
  // A template without a device or booking rule says so by leaving the keys out.
  if (input && typeof input === 'object') input = { deviceId: null, restriction: null, ruleMode: 'block', ...input };
  const owner = people.find(person => person.id === input?.userId);
  const resource = input?.clinic === 'Dialysis' && input.userId === null;
  if (!resource && !canAdmit(owner)) fail(400, 'Choose a doctor or resident as the calendar owner.');
  const ownerId = resource ? null : owner.id;
  if (!canManageCalendar(user, ownerId)) fail(403, 'Only the calendar owner, a department head or an administrator can change this calendar.');
  const externalDialysis = input.clinic === 'Dialysis' && typeof input.room === 'string' && input.room.trim() === input.room && input.room.length > 0 && input.room.length <= 120 && !/[\u0000-\u001f\u007f]/.test(input.room);
  if (!externalDialysis && !clinics.find(item => item.label === input.clinic)?.rooms.includes(input.room)) fail(400, 'Choose a known consultation room.');
  const device = input.deviceId === null ? null : devices.find(item => item.id === input.deviceId);
  if (device === undefined || (device && roomKey(device) !== roomKey(input))) fail(400, 'Choose a device that stands in this room.');
  if (!Array.isArray(input.weekdays) || !input.weekdays.length || input.weekdays.some(day => !Number.isInteger(day) || day < 1 || day > 7) || new Set(input.weekdays).size !== input.weekdays.length) fail(400, 'Choose at least one weekday.');
  if (!slotLengths.includes(input.slotMinutes)) fail(400, 'Choose a slot length.');
  if (typeof input.from !== 'string' || typeof input.to !== 'string' || !timePattern.test(input.from) || !timePattern.test(input.to) || minutes(input.to) - minutes(input.from) < input.slotMinutes) fail(400, 'Enter clinic hours as HH:MM, with room for at least one slot.');
  if (!validDate(input.validFrom) || !validDate(input.validTo) || input.validFrom < tallinnDate(now) || input.validTo < input.validFrom || input.validTo > addDays(input.validFrom, 731)) fail(400, 'Choose a validity from today of at most two years.');
  if (input.restriction !== null && !Object.hasOwn(slotRestrictions, input.restriction)) fail(400, 'Choose a known booking rule.');
  if (resource && input.restriction === 'own') fail(400, 'A resource calendar cannot be restricted to its owner.');
  if (!ruleModes.includes(input.ruleMode)) fail(400, 'Choose whether the rule blocks or warns.');
  if (input.overbooking !== undefined && !overbookingLimits.includes(input.overbooking)) fail(400, 'Choose how many extra bookings a slot may take.');
  if (!hasOpening(input.validFrom, input.validTo, input.weekdays, input.clinic)) fail(400, 'No selected weekday is open in this date range.');
  const clash = calendar.templates.find(item => item.status !== 'Removed' && (ownerId && item.userId === ownerId || roomKey(item) === roomKey(input) || (device && item.deviceId === device.id))
    && item.validFrom <= input.validTo && input.validFrom <= item.validTo && minutes(item.from) < minutes(input.to) && minutes(input.from) < minutes(item.to)
    && hasOpening(item.validFrom > input.validFrom ? item.validFrom : input.validFrom, item.validTo < input.validTo ? item.validTo : input.validTo,
      item.weekdays.filter(day => input.weekdays.includes(day)), input.clinic));
  if (clash) fail(409, 'These hours overlap another template of the clinician, room or device.');
  return { userId: ownerId, clinic: input.clinic, room: input.room, deviceId: device?.id ?? null, weekdays: input.weekdays.toSorted(), from: input.from, to: input.to, slotMinutes: input.slotMinutes, validFrom: input.validFrom, validTo: input.validTo, restriction: input.restriction, ruleMode: input.ruleMode, overbooking: input.overbooking || 0, status: 'Active' };
}

// Validates a blocked time (meeting, leave, day off) in a personal calendar.
export function checkBlock(input, { user, calendar, people = staff, now = getDemoNow() }) {
  const owner = people.find(person => person.id === input?.userId);
  if (!canAdmit(owner)) fail(400, 'Choose a doctor or resident as the calendar owner.');
  if (!canManageCalendar(user, owner.id)) fail(403, 'Only the calendar owner, a department head or an administrator can change this calendar.');
  const start = typeof input.start === 'string' ? Date.parse(input.start) : NaN, end = typeof input.end === 'string' ? Date.parse(input.end) : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) fail(400, 'Choose a start before the end.');
  if (end <= Date.parse(now) || end - start > 62 * 86400000) fail(400, 'A blocked time must end in the future and last at most 62 days.');
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!reason || reason.length > 200 || /[\u0000-\u001f\u007f]/.test(reason)) fail(400, 'Enter a reason of 1 to 200 characters.');
  const block = { userId: owner.id, start: new Date(start).toISOString(), end: new Date(end).toISOString(), reason, status: 'Active' };
  if (calendar.appointments.some(item => isBooked(item) && staffIdsOf(item).includes(owner.id) && overlapping(item, block))) fail(409, 'Cancel the booked appointments in this time first.');
  return block;
}

// Free slots from a date onwards, earliest first, optionally limited to one calendar view or clinic.
export function freeSlots(calendar, { from, days = 60, by, id, clinic, now = getDemoNow(), limit = 40 }) {
  const found = [], templates = calendar.templates.filter(template => (!clinic || template.clinic === clinic) && (by === 'patient' || matches(template, by, id)));
  for (let day = 0; day < days && found.length < limit; day++) {
    const date = addDays(from, day);
    found.push(...templates.flatMap(template => templateSlots(template, date))
      .filter(slot => Date.parse(slot.end) > Date.parse(now) && !slotProblem(slot, calendar))
      .toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start)));
  }
  return found.slice(0, limit);
}

export function bookingSlotsForDay(calendar, { day, appointment, ...filters }) {
  const current = appointment ? { ...calendar, appointments: calendar.appointments.filter(item => item.id !== appointment.id) } : calendar;
  return freeSlots(current, { ...filters, from: day, days: 1, limit: Infinity })
    .filter(slot => !appointment || slot.templateId !== appointment.templateId || slot.start !== appointment.start);
}

// One day of a calendar view: its appointments, free slots and blocked times.
export function dayPlan(calendar, date, by, id, now = getDemoNow()) {
  const templates = calendar.templates.filter(template => template.status !== 'Removed' && matches(template, by, id));
  const slots = templates.flatMap(template => templateSlots(template, date));
  const day = { start: tallinnTimeToISO(`${date}T00:00`), end: tallinnTimeToISO(`${addDays(date, 1)}T00:00`) };
  return {
    holiday: holidayOn(date),
    appointments: calendar.appointments.filter(item => tallinnDate(item.start) === date && matches(item, by, id)).toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start)),
    free: slots.filter(slot => Date.parse(slot.end) > Date.parse(now) && !slotProblem(slot, calendar)),
    blocks: calendar.blocks.filter(block => block.status !== 'Removed' && overlapping(block, day) && (by === 'doctor' ? matches(block, by, id) : templates.some(template => block.deviceId ? template.deviceId === block.deviceId : block.userId && staffIdsOf(template).includes(block.userId)))),
  };
}

// Open and booked minutes per clinician, room and device over a period, with the resources each is linked to.
export function resourceUse(calendar, from, days) {
  const rows = new Map();
  const add = (kind, id, field, value, links) => {
    const row = rows.get(`${kind}:${id}`) || { kind, id, open: 0, booked: 0, links: new Set() };
    row[field] += value;
    for (const link of links) row.links.add(link);
    rows.set(`${kind}:${id}`, row);
  };
  const count = (item, field, value) => {
    const device = item.deviceId ? [`device:${item.deviceId}`] : [];
    const doctor = item.userId ? [`doctor:${item.userId}`] : [];
    if (item.userId) add('doctor', item.userId, field, value, [`room:${roomKey(item)}`, ...device]);
    add('room', roomKey(item), field, value, [...doctor, ...device]);
    if (item.deviceId) add('device', item.deviceId, field, value, [`room:${roomKey(item)}`, ...doctor]);
  };
  const period = { start: tallinnTimeToISO(`${from}T00:00`), end: tallinnTimeToISO(`${addDays(from, days)}T00:00`) };
  for (let day = 0; day < days; day++) {
    for (const slot of calendar.templates.flatMap(template => templateSlots(template, addDays(from, day)))) {
      if (!calendar.blocks.some(block => block.status !== 'Removed' && (block.userId && staffIdsOf(slot).includes(block.userId) || block.deviceId && block.deviceId === slot.deviceId) && overlapping(block, slot))) count(slot, 'open', (Date.parse(slot.end) - Date.parse(slot.start)) / 60000);
    }
  }
  for (const item of calendar.appointments) if (isBooked(item) && overlapping(item, period)) count(item, 'booked', (Date.parse(item.end) - Date.parse(item.start)) / 60000);
  return [...rows.values()];
}

// ---- Browser: Schedule destination, booking and calendar dialogs ----
// installOutpatient receives the app helpers once; renderSchedule returns the Schedule view for app.js to place.
let app = null;
export function outpatientCalendar({ outpatient = {}, teamwork }) {
  const { templates = [], blocks = [], appointments = [] } = outpatient;
  // An abbreviated booking still occupies its template's clinic, room and device.
  const scheduled = appointments.map(item => {
    if (!item.anonymous) return item;
    const template = templates.find(row => row.id === item.templateId);
    return { ...item, clinic: template?.clinic, deviceId: template?.deviceId };
  });
  return { templates, blocks, appointments: scheduled, staffEntries: [...(teamwork?.absences || []), ...(teamwork?.events || [])] };
}
const calendar = () => outpatientCalendar(app.state);
const doctors = () => staff.filter(canAdmit);
const nameOf = id => staff.find(person => person.id === id)?.name || id || '';
const calendarLabel = item => item.userId ? nameOf(item.userId) : recordText(item.room);
const deviceLabel = id => devices.find(item => item.id === id)?.label || id;
const noonOf = date => date + 'T12:00:00Z';
const view = () => {
  app.state.schedule ||= initialSchedule(app.state.currentUser);
  return app.state.schedule;
};
function viewOptions(by) {
  if (by === 'doctor') return [['', h(t('All doctors'))], ...doctors().map(person => [person.id, h(person.name)])];
  if (by === 'clinic') return clinics.map(item => [item.label, r(item.label)]);
  if (by === 'room') return calendarRooms(calendar()).map(room => [room, r(room)]);
  if (by === 'device') return devices.map(item => [item.id, r(item.label)]);
  return app.records().map(item => [item.patient.id, h(`${item.patient.name} · ${item.patient.id}`)]);
}
const linkLabel = link => { const [kind, id] = [link.slice(0, link.indexOf(':')), link.slice(link.indexOf(':') + 1)]; return kind === 'doctor' ? h(nameOf(id)) : kind === 'device' ? r(deviceLabel(id)) : r(id); };
const place = item => [...(item.userId ? [h(nameOf(item.userId))] : []), r(roomKey(item)), ...(item.deviceId ? [r(deviceLabel(item.deviceId))] : [])].join(' · ');
const statusClass = { Booked: 'neutral', Arrived: 'amber', 'Called in': 'teal', Finished: 'neutral', 'No-show': 'neutral', Cancelled: 'neutral' };
// SIM12 5O3: a booking past its end without arrival, or a visit not finished on its day, is flagged until someone closes it.
const unclosed = item => item.status === 'Booked' && Date.parse(item.end) < Date.parse(getDemoNow()) ? 'Arrival not recorded' : ['Arrived', 'Called in'].includes(item.status) && tallinnDate(item.start) < today() ? 'Visit not finished' : '';
export const appointmentStatusBadge = item => `<span class="badge ${unclosed(item) ? 'amber' : statusClass[item.status]}">${r(item.status)}${unclosed(item) ? ` · ${h(t(unclosed(item)))}` : ''}${item.queueNumber && !unclosed(item) ? ` · ${h(item.queueNumber)}` : ''}</span>`;

export const appointmentCancelButton = (item, user, role) => role === 'clinician' && canBook(user) && item.status === 'Booked'
  ? `<button class="secondary-button" data-op-cancel="${h(item.id)}">${h(t('Cancel appointment'))}</button>` : '';

function appointmentActions(item) {
  const user = app.state.currentUser, act = (action, label, primary = false) => `<button class="${primary ? 'primary' : 'secondary'}-button" data-op-action="${action}" data-op-id="${h(item.id)}">${h(t(label))}</button>`;
  const allowed = app.state.role === 'clinician' && canBook(user);
  const own = tallinnDate(item.start) === today();
  return [
    appointmentStatusBadge(item),
    allowed && item.status === 'Booked' && own ? act('arrive', 'Arrived', true) : '',
    allowed && item.status === 'Booked' && Date.parse(item.start) < Date.parse(getDemoNow()) ? `<button class="secondary-button" data-op-noshow="${h(item.id)}">${h(t('No-show'))}</button>` : '',
    allowed && item.status === 'No-show' ? `<button class="secondary-button" data-op-rebook="${h(item.id)}">${h(t('Rebook'))}</button>` : '',
    allowed && item.status === 'Booked' ? `<button class="secondary-button" data-op-move="${h(item.id)}">${h(t('Move appointment'))}</button>` : '',
    appointmentCancelButton(item, user, app.state.role),
    allowed && ['Arrived', 'Called in'].includes(item.status) ? act('call', item.status === 'Arrived' ? 'Call in' : 'Call again', item.status === 'Arrived') : '',
    allowed && ['Arrived', 'Called in'].includes(item.status) ? act('finish', 'Finish visit') : '',
    // DU1: the dialysis station card opens the session record; saving it finishes the booking.
    app.state.role === 'clinician' && ['doctor', 'resident', 'nurse'].includes(user?.role) && item.clinic === 'Dialysis' && ['Booked', 'Arrived', 'Called in'].includes(item.status) && Date.parse(item.start) <= Date.parse(getDemoNow()) ? `<button class="primary-button" data-spc-session="${h(item.id)}">${h(t('Record dialysis session'))}</button>` : '',
    item.anonymous ? '' : `<button class="text-button" data-history="${h(item.id)}" data-history-type="appointment" data-history-patient="${h(item.patientId)}">${h(t('Revision history'))}</button>`,
  ].join('');
}
function appointmentRow(item, withDate = false) {
  const patient = app.records().find(record => record.patient.id === item.patientId)?.patient;
  if (item.anonymous) return `<div class="schedule-row op-row"><time>${app.stamp(item.start)}–${app.time(item.end)}</time><div>${place(item)}</div><div class="row wrap">${appointmentActions(item)}</div></div>`;
  const name = patient?.name || item.patientId;
  return `<div class="schedule-row op-row"><time>${withDate ? `${app.date(item.start)}<br>` : ''}${app.time(item.start)}</time><div><h3><button class="source-link" data-patient="${h(item.patientId)}" aria-label="${h(t('Open {name} chart', { name }))}">${h(name)}</button></h3><p>${r(item.visitType)}${item.priority === 'Urgent' ? ` · ${r('Urgent')}` : ''} · ${place(item)}${item.reason ? ` · ${r(item.reason)}` : ''}${patient && patient.location.setting !== 'Not in care' ? `<br>${r(patient.location.setting)}` : ''}${item.cancelReason ? `<br>${h(t('Cancellation reason'))}: ${h(item.cancelReason)}` : ''}${item.noShowReason ? `<br>${h(t('No-show reason'))}: ${r(item.noShowReason)}` : ''}${item.moves?.length ? `<br>${h(t('Moved from {time}', { time: app.stamp(item.moves.at(-1).from) }))}` : ''}</p></div><div class="row wrap">${appointmentActions(item)}</div></div>`;
}
export function showAppointment(id) {
  const item = calendar().appointments.find(entry => entry.id === id);
  const record = item && app.records().find(entry => entry.patient.id === item.patientId);
  if (item?.anonymous) return app.openDialog('Appointment', `<p>${app.stamp(item.start)} · ${place(item)}</p><div class="row wrap">${appointmentActions(item)}</div>`);
  if (!item || !record || record.restricted) return;
  const rows = [['Visit type', r(item.visitType)], ['Starts', app.stamp(item.start)], ['Ends', app.stamp(item.end)], ...(item.userId ? [['Calendar clinician', h(nameOf(item.userId))]] : []), ['Location', r(roomKey(item))], ['Booked by', h(item.createdBy || '')], ...(item.staffIds?.length ? [['Additional staff (optional)', h(item.staffIds.map(nameOf).join(', '))]] : []), ['Reason', r(item.reason || '')]];
  app.openDialog('Appointment', `${app.patientIdentity(record.patient)}<dl class="source-details">${rows.map(([label, value]) => `<dt>${h(t(label))}</dt><dd>${value}</dd>`).join('')}</dl><div class="row wrap">${appointmentActions(item)}</div>`, '', 'Outpatient care');
}
function availableTimes(slots) {
  const groups = Map.groupBy(slots, slot => slot.templateId), allowed = app.state.role === 'clinician' && canBook(app.state.currentUser);
  return [...groups.values()].map(group => `<section class="op-available-group"><strong>${place(group[0])}</strong>${group[0].restriction ? `<span class="small muted">${r(slotRestrictions[group[0].restriction])}</span>` : ''}<div class="op-free-times">${group.map(slot => allowed ? `<button class="op-free-time" data-op-book="${h(slot.templateId)}|${h(slot.start)}">${app.time(slot.start)}</button>` : `<span class="small">${app.time(slot.start)}</span>`).join('')}</div></section>`).join('');
}
const rebookList = block => blockedBookings(block, calendar().appointments).map(item => `${app.records().find(record => record.patient.id === item.patientId)?.patient.name || item.patientId} ${app.stamp(item.start)}`).join(', ');
const rebookNote = block => rebookList(block) ? `<br><span class="badge amber">${h(t('To rebook: {list}', { list: rebookList(block) }))}</span>` : '';
const blockRow = block => `<div class="schedule-row op-row op-blocked"><time>${app.time(block.start)}</time><div><h3>${h(t('Blocked time'))}</h3><p>${block.deviceId ? r(deviceLabel(block.deviceId)) : h(nameOf(block.userId))} · ${r(block.reason)} · ${app.stamp(block.start)} – ${app.stamp(block.end)}${rebookNote(block)}</p></div><div></div></div>`;

function dayView(settings) {
  const plan = dayPlan(calendar(), settings.date, settings.by, settings.id);
  const rows = [...plan.appointments.map(item => [item.start, appointmentRow(item)]), ...plan.blocks.map(block => [block.start, blockRow(block)])]
    .toSorted((a, b) => Date.parse(a[0]) - Date.parse(b[0])).map(([, html]) => html).join('');
  const holiday = plan.holiday ? `<p class="empty">${h(t('Public holiday: {name}. No appointment slots.', { name: recordText(plan.holiday) }))}</p>` : '';
  const available = plan.free.length ? `<details class="op-availability" ${plan.appointments.length ? '' : 'open'}><summary>${h(t('Available appointments'))} <span class="badge neutral">${plan.free.length}</span></summary>${availableTimes(plan.free)}</details>` : '';
  return holiday + rows + available || `<p class="empty">${h(t('No appointments or free slots on this day.'))}</p>`;
}
const weekStart = date => addDays(date, 1 - weekdayOf(date));
function appointmentCard(item) {
  const name = app.records().find(record => record.patient.id === item.patientId)?.patient.name || item.patientId;
  const move = app.state.role === 'clinician' && canBook(app.state.currentUser) && item.status === 'Booked';
  return `<article class="op-appointment-card" data-op-event="${h(item.id)}" ${move ? `draggable="true" data-scheduling-drag="${h(item.id)}"` : ''}><time><button class="text-button" data-op-show="${h(item.id)}" aria-label="${h(t('Appointment details'))}">${app.time(item.start)}–${app.time(item.end)}</button></time>${item.anonymous ? h(t('Occupied')) : `<button class="source-link" data-patient="${h(item.patientId)}" aria-label="${h(t('Open {name} chart', { name }))}">${h(name)}</button>`}<span class="small muted">${h(calendarLabel(item))}</span><div class="spread">${appointmentStatusBadge(item)}${move ? `<button class="text-button" data-op-move="${h(item.id)}" aria-label="${h(t('Change time'))}">${app.icon('edit')}</button>` : ''}</div>${move && tallinnDate(item.start) === today() ? `<button class="primary-button" data-op-action="arrive" data-op-id="${h(item.id)}">${h(t('Arrived'))}</button>` : ''}${appointmentCancelButton(item, app.state.currentUser, app.state.role)}</article>`;
}
function dayCell(date, settings, schedule) {
  const plan = dayPlan(schedule, date, settings.by, settings.id), booked = plan.appointments.filter(isBooked);
  const inactive = plan.holiday || weekdayOf(date) > 5;
  const count = t('{booked} booked · {free} free', { booked: booked.length, free: plan.free.length });
  const preview = booked.length
    ? `<details><summary>${h(count)}</summary>${booked.slice(0, 3).map(appointmentCard).join('')}${booked.length > 3 ? `<button class="text-button" data-op-day="${date}">${h(t('All appointments'))} (${booked.length})</button>` : ''}</details>`
    : `<button class="text-button" data-op-day="${date}">${h(count)}</button>`;
  return `<td class="${inactive ? 'op-inactive' : ''}${date === today() ? ' op-today' : ''}"><button class="text-button" data-op-day="${date}">${app.date(noonOf(date), { month: undefined })}</button>${plan.holiday ? `<p class="small">${r(plan.holiday)}</p>` : ''}${preview}</td>`;
}
function weekAppointment({ item, compact }) {
  const card = appointmentCard(item);
  if (!compact || item.status !== 'Booked' || unclosed(item)) return card;
  const patient = !item.anonymous && app.records().find(row => row.patient.id === item.patientId)?.patient;
  return `<details class="op-compact-booking"><summary><time>${app.time(item.start)}</time> · ${h(patient?.name || t('Occupied'))}<span class="small muted">${h(calendarLabel(item))}</span></summary>${card}</details>`;
}
function calendarScrollbar() {
  return `<input type="range" class="table-scrollbar" min="0" value="0" aria-label="${h(t('Scroll through days'))}" title="${h(t('Drag or use Shift + mouse wheel'))}">`;
}

function syncCalendarHeader() {
  const scroller = app.root.querySelector('.op-main-calendar .table-scrollbar + .table-scroll');
  if (!scroller) return;
  const top = scroller.previousElementSibling.offsetHeight - scroller.getBoundingClientRect().top;
  scroller.style.setProperty('--op-header-top', Math.max(0, top) + 'px');
}

function weekTitle(date) {
  return t('Week from {date}', { date: app.date(noonOf(weekStart(date)), { year: 'numeric' }) });
}
function weekDays(settings, start) {
  const schedule = calendar(), byDay = Map.groupBy(schedule.appointments, item => tallinnDate(item.start));
  return calendarDays(start, 'week').map(date => ({ date, ...dayPlan({ ...schedule, appointments: byDay.get(date) || [] }, date, settings.by, settings.id) }));
}
function weekStrip(days, selected) {
  return `<div class="op-week-days" role="group" aria-label="${h(t('Week'))}">${days.map(day => `<button type="button" data-op-week-day="${day.date}" aria-pressed="${day.date === selected}" aria-label="${h(app.date(noonOf(day.date), { weekday: 'long', month: 'long' }))}"><span>${h(app.date(noonOf(day.date), { weekday: 'short', day: undefined, month: undefined }))}</span><strong>${Number(day.date.slice(8))}</strong><small>${day.appointments.filter(isBooked).length}</small></button>`).join('')}</div>`;
}
function weekView(settings) {
  const days = weekDays(settings, settings.date);
  return weekStrip(days, settings.date) + calendarScrollbar() + weekTable(days, settings.date);
}
function weekTable(days, selectedColumn) {
  const spansDays = block => tallinnDate(block.start) !== tallinnDate(block.end);
  const canBookHere = app.state.role === 'clinician' && canBook(app.state.currentUser);
  const entries = days.flatMap(day => [
    ...day.appointments.filter(isBooked).map(item => ({ id: item.id, columnId: day.date, at: item.start, end: item.end, kind: 'booked', item, compact: day.appointments.length >= 8 })),
    ...day.free.map(slot => ({ id: `${slot.templateId}|${slot.start}`, columnId: day.date, at: slot.start, end: slot.end, kind: 'free', slot })),
    ...day.blocks.filter(block => !spansDays(block)).map(block => ({ id: block.id, columnId: day.date, at: block.start, end: block.end, kind: 'blocked', block })),
  ]);
  return schedulingTimetable({ prefix: 'outpatient', className: 'op-week-scroll', columns: days.map(day => ({ id: day.date, label: app.date(noonOf(day.date), { weekday: 'short' }), day })), entries, selectedColumn,
    renderColumn: ({ id, label, day }) => `<button class="text-button" data-op-day="${id}">${h(label)}</button><span class="small muted">${h(t('{booked} booked · {free} free', { booked: day.appointments.filter(isBooked).length, free: day.free.length }))}</span>${day.holiday ? `<span class="small">${r(day.holiday)}</span>` : ''}${day.blocks.filter(spansDays).map(block => `<p class="op-blocked-time small">${h(t('Blocked time'))}: ${app.stamp(block.start)} – ${app.stamp(block.end)}<br>${r(block.reason)}</p>`).join('')}`,
    renderEntry: entry => entry.item ? weekAppointment(entry) : entry.block ? `<p class="op-blocked-time small">${h(t('Blocked time'))}: ${app.time(entry.at)}–${app.time(entry.end)}<br>${r(entry.block.reason)}</p>`
      : `<button class="op-free-time" ${canBookHere ? `data-op-book="${h(entry.id)}" data-scheduling-drop="${h(entry.id)}"` : `data-op-day="${entry.columnId}"`} aria-label="${h(slotLabel(entry.slot))}" title="${h(slotLabel(entry.slot))}">${app.time(entry.at)}<small>${h(calendarLabel(entry.slot))}</small></button>` });
}
function monthView(settings) {
  const schedule = calendar(), byDay = Map.groupBy(schedule.appointments, item => tallinnDate(item.start));
  const first = settings.date.slice(0, 8) + '01', start = weekStart(first), rows = [];
  for (let week = start; week.slice(0, 7) <= first.slice(0, 7); week = addDays(week, 7)) {
    rows.push(`<tr>${[0, 1, 2, 3, 4, 5, 6].map(day => { const date = addDays(week, day); return date.slice(0, 7) === first.slice(0, 7) ? dayCell(date, settings, { ...schedule, appointments: byDay.get(date) || [] }) : '<td></td>'; }).join('')}</tr>`);
  }
  const names = [0, 1, 2, 3, 4, 5, 6].map(day => `<th>${app.date(noonOf(addDays(start, day)), { day: undefined, month: undefined, weekday: 'short' })}</th>`).join('');
  return `${calendarScrollbar()}<div class="table-scroll op-month-scroll" tabindex="0" role="region" aria-label="${h(t('Calendar'))}"><table class="op-calendar"><thead><tr>${names}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}
function patientView(settings) {
  const items = calendar().appointments.filter(item => item.patientId === settings.id).toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const referrals = openReferrals(app.state.referrals, { patientId: settings.id });
  return (items.map(item => appointmentRow(item, true)).join('') || `<p class="empty">${h(t('This patient has no appointments.'))}</p>`)
    + (referrals.length ? `<div class="panel-body"><h3>${h(t('Open outpatient referrals'))}</h3>${referrals.map(referralItem).join('')}</div>` : '');
}
function resourceView(date) {
  const from = weekStart(date), rows = resourceUse(calendar(), from, 7);
  const label = row => row.kind === 'doctor' ? h(nameOf(row.id)) : row.kind === 'device' ? r(deviceLabel(row.id)) : r(row.id);
  const hours = value => h(t('{hours} h', { hours: Math.round(value / 6) / 10 }));
  const table = (title, kind) => `<h3>${h(t(title))}</h3><div class="table-scroll"><table><thead><tr><th>${h(t('Resource'))}</th><th>${h(t('Linked to'))}</th><th>${h(t('Open'))}</th><th>${h(t('Booked'))}</th><th>${h(t('Use'))}</th></tr></thead><tbody>${rows.filter(row => row.kind === kind).map(row => `<tr><td>${label(row)}</td><td>${[...row.links].map(linkLabel).join(', ')}</td><td>${hours(row.open)}</td><td>${hours(row.booked)}</td><td>${row.open ? Math.round(row.booked / row.open * 100) + ' %' : '–'}</td></tr>`).join('')}</tbody></table></div>`;
  const wards = bedDepartments().flatMap(department => department.wards.map(ward => {
    const beds = getWardBeds(ward.id, app.state.wardRecords ?? app.records(), app.state.bedStatuses), usable = beds.filter(bed => bed.status !== 'Closed').length, occupied = beds.filter(bed => bed.patient).length;
    return `<tr><td>${r(department.label)} · ${r(ward.label)}</td><td>${occupied} / ${usable}</td><td>${usable ? Math.round(occupied / usable * 100) : 0} %</td></tr>`;
  })).join('');
  const user = app.state.currentUser, manage = id => app.state.role === 'clinician' && canManageCalendar(user, id);
  const templates = calendar().templates.filter(item => item.status !== 'Removed').map(item => `<tr><td>${h(item.userId ? nameOf(item.userId) : t('Resource calendar'))}</td><td>${place(item)}</td><td>${item.weekdays.map(day => app.date(noonOf(addDays('2026-11-30', day - 1)), { day: undefined, month: undefined, weekday: 'short' })).join(', ')} ${h(item.from)}–${h(item.to)} · ${h(t('{minutes} min', { minutes: item.slotMinutes }))}</td><td>${app.date(noonOf(item.validFrom), { year: 'numeric' })} – ${app.date(noonOf(item.validTo), { year: 'numeric' })}</td><td>${item.restriction ? `${r(slotRestrictions[item.restriction])} · ${r(item.ruleMode === 'warn' ? 'Warn only' : 'Block booking')}` : '–'}${item.overbooking ? ` · ${h(t('Up to {count} extra bookings per slot', { count: item.overbooking }))}` : ''}</td><td>${manage(item.userId) ? `<button class="text-button" data-op-remove="templates/${h(item.id)}">${h(t('Remove'))}</button>` : ''}</td></tr>`).join('');
  const blocks = calendar().blocks.filter(item => item.status !== 'Removed' && Date.parse(item.end) > Date.parse(getDemoNow())).map(item => `<tr><td>${item.deviceId ? r(deviceLabel(item.deviceId)) : h(nameOf(item.userId))}</td><td>${app.stamp(item.start)} – ${app.stamp(item.end)}</td><td>${r(item.reason)}${rebookNote(item)}</td><td>${manage(item.userId) ? `<button class="text-button" data-op-remove="blocks/${h(item.id)}">${h(t('Remove'))}</button>` : ''}</td></tr>`).join('');
  return `<div class="panel-body stack"><p class="small muted">${h(t('Week from {date}. Open time comes from the slot templates, less holidays and blocked times; booked time from appointments that are not cancelled.', { date: app.date(noonOf(from), { year: 'numeric' }) }))}</p>${table('Clinicians', 'doctor')}${table('Rooms', 'room')}${table('Devices', 'device')}
    <h3>${h(t('Bed occupancy'))}</h3><div class="table-scroll"><table><thead><tr><th>${h(t('Ward'))}</th><th>${h(t('Occupied / usable beds'))}</th><th>${h(t('Use'))}</th></tr></thead><tbody>${wards}</tbody></table></div>
    <h3>${h(t('Slot templates'))}</h3><div class="table-scroll"><table><thead><tr><th>${h(t('Calendar owner'))}</th><th>${h(t('Room'))}</th><th>${h(t('Hours'))}</th><th>${h(t('Valid'))}</th><th>${h(t('Booking rule'))}</th><th></th></tr></thead><tbody>${templates}</tbody></table></div>
    <h3>${h(t('Blocked times'))}</h3>${blocks ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Calendar owner'))}</th><th>${h(t('Time'))}</th><th>${h(t('Reason'))}</th><th></th></tr></thead><tbody>${blocks}</tbody></table></div>` : `<p class="empty">${h(t('No blocked times ahead.'))}</p>`}</div>`;
}
// A waiting-list entry: procedure (or the question), risk factors, date added and waiting time.
function referralItem(item) {
  const patient = app.records().find(record => record.patient.id === item.patientId)?.patient;
  const manage = app.state.role === 'clinician' && canBook(app.state.currentUser);
  const days = Math.max(0, Math.floor((Date.parse(getDemoNow()) - Date.parse(item.createdAt)) / 86400000));
  const what = item.procedure || (item.question.length > 80 ? item.question.slice(0, 79) + '…' : item.question);
  const book = manage ? `<button class="text-button" data-op-referral="${h(item.id)}">${h(t('Book'))}</button><button class="text-button" data-queue-priority="${h(item.id)}">${h(t('Change priority'))}</button><button class="text-button" data-queue-remove="${h(item.id)}">${h(t('Remove'))}</button>` : '';
  return `<div class="spread op-referral"><div><strong>${h(patient?.name || item.patientId)}</strong><p class="small muted">${r(specialtyLabel(item.targetId) || item.targetId)} · ${r(item.priority)} · ${h(item.requester)}</p><p class="small">${h(what)}${item.riskFactors?.length ? `<br>${h(t('Risk factors'))}: ${item.riskFactors.map(r).join(', ')}` : ''}</p><p class="small muted">${h(t('Added {date} · waiting {days} d', { date: app.date(item.createdAt, { year: 'numeric' }), days }))}</p></div><div class="row wrap">${book}</div></div>`;
}
function waitingList(settings) {
  const clinics = referralSpecialties.filter(item => app.state.referrals.some(referral => referral.targetType === 'outpatient' && referral.targetId === item.id));
  const items = openReferrals(app.state.referrals, { specialtyId: settings.queueClinic || undefined }).filter(item => !settings.queuePriority || item.priority === settings.queuePriority);
  const filters = `<div class="row wrap">${field('Clinic', searchableSelect('op-queue-clinic', 'Clinic', [['', h(t('All clinics'))], ...clinics.map(item => [item.id, r(item.label)])], settings.queueClinic || ''))}${field('Priority', select('op-queue-priority', 'Priority', [['', h(t('All priorities'))], ...referralPriorities.map(item => [item, r(item)])], settings.queuePriority || ''))}</div>`;
  return filters + (items.map(referralItem).join('') || `<p class="small muted">${h(t('No open outpatient referrals.'))}</p>`);
}
// Demo of a waiting-room screen: no queue-management system is connected.
function queueDisplay() {
  const calls = calendar().appointments.filter(item => item.status === 'Called in' && tallinnDate(item.start) === today()).toSorted((a, b) => Date.parse(b.calledAt) - Date.parse(a.calledAt));
  const waiting = calendar().appointments.filter(item => item.status === 'Arrived').length;
  return `<section class="panel"><div class="panel-header"><h2>${h(t('Waiting room display'))}</h2></div><div class="panel-body stack">${calls.map(item => `<p class="op-call"><strong>${h(item.queueNumber)}</strong> → ${r(item.room)}</p>`).join('') || `<p class="small">${h(t('No one has been called in yet.'))}</p>`}<p class="small">${h(t('Waiting: {count}', { count: waiting }))}</p></div></section>`;
}

function reservationQueue() {
  const requests = app.state.interop?.rows?.filter(row => row.kind === 'reservation' && ['Reported', 'Waiting', 'Offered'].includes(row.status)) || [];
  if (!requests.length || !canBook(app.state.currentUser)) return '';
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return `<section class="panel"><div class="panel-header"><h2>${h(t('Reservation requests'))}</h2></div><div class="panel-body stack">
    ${requests.sort((a, b) => Number(b.status === 'Reported') - Number(a.status === 'Reported')).map(row => {
      const patient = app.records().find(item => item.patient.id === row.patientId)?.patient;
      if (!patient) return '';
      const visit = calendar().appointments.find(item => item.id === row.bookingId);
      return `<article class="stack"><div class="row wrap"><button class="source-link" data-patient="${h(row.patientId)}">${h(patient.name)}</button>
        ${badge(row.status === 'Reported' ? 'Cannot attend' : row.status === 'Offered' ? 'New time offered' : 'Requested', row.status === 'Reported' ? 'red' : 'amber')}</div>
        <p>${r(row.label)} · ${r(row.clinic)} · ${app.stamp(row.start)}</p>
        ${row.location ? `<p>${r(row.location)}</p>` : ''}
        ${row.reason ? `<p>${h(row.reason)}</p>` : row.windows.map(w => `<p class="small">${app.date(noonOf(w.from))} – ${app.date(noonOf(w.to))} · ${w.days.map(day => h(t(weekdays[day - 1]))).join(', ')} · ${w.after}–${w.before}</p>`).join('')}
        ${row.offer ? `<p>${app.stamp(row.offer)} · ${h(t('Accept by {time}', { time: app.stamp(row.until) }))}</p>` : ''}
        <div class="row wrap">${visit ? `<button class="text-button" data-op-show="${h(visit.id)}">${h(t('Appointment details'))}</button>` : ''}
        <button class="text-button" data-resolve-request="${h(row.id)}">${h(t('Mark resolved'))}</button></div></article>`;
    }).join('')}</div></section>`;
}

export function renderSchedule() {
  const settings = view();
  if (app.state.scheduleMode === 'resources') {
    const date = settings.resourceDate || settings.date;
    const navigation = calendarNavigation({ prefix: 'op-resources', date, range: 'week', ranges: [] });
    return `<section class="panel op-resources"><div class="panel-header wrap"><h2>${h(t('Resource use'))}</h2>${navigation}${scheduleActions()}</div>${resourceView(date)}</section>`;
  }
  const options = viewOptions(settings.by);
  if (!options.some(([value]) => value === settings.id)) settings.id = options[0]?.[0];
  const title = settings.by === 'patient' ? t('Appointments') : settings.range === 'day' ? (settings.date === today() ? t("Today's appointments") : app.date(noonOf(settings.date), { weekday: 'long', year: 'numeric' }))
    : settings.range === 'week' ? weekTitle(settings.date) : app.date(noonOf(settings.date), { day: undefined, month: 'long', year: 'numeric' });
  const filters = `<div class="row wrap op-filters">${field('View by', select('op-by', 'View by', calendarViews.map(item => [item, h(t({ doctor: 'Doctor', clinic: 'Specialty', room: 'Room', device: 'Device', patient: 'Patient' }[item]))]), settings.by))}${settings.by === 'patient' ? patientPicker('op-id', 'Patient', app.records(), settings.id) : settings.by === 'doctor' ? staffPicker('op-id', 'Calendar', doctors(), settings.id) : field('Calendar', searchableSelect('op-id', 'Calendar', options, settings.id))}</div>${settings.by === 'patient' ? '' : calendarNavigation({ prefix: 'outpatient', date: settings.date, range: settings.range, dateId: 'op-calendar-day' })}`;
  const body = settings.by === 'patient' ? patientView(settings) : { day: dayView, week: weekView, month: monthView }[settings.range](settings);
  if (settings.by !== 'patient' && ['week', 'month'].includes(settings.range)) {
    const key = [settings.range, settings.date, settings.by, settings.id].join('|');
    const previous = app.root.querySelector('.op-main-calendar .table-scrollbar + .table-scroll');
    const restore = previous?.dataset.calendarKey === key, left = previous?.scrollLeft;
    queueMicrotask(() => {
      const scroll = app.root.querySelector('.op-main-calendar .table-scrollbar + .table-scroll');
      if (!scroll || scroll.dataset.calendarKey) return;
      scroll.dataset.calendarKey = key;
      if (settings.range === 'week') {
        const panel = scroll.closest('.op-main-calendar');
        return installWeekScroll(scroll, {
          date: settings.date, offset: restore ? previous.dataset.weekOffset : null,
          renderWeek: start => weekTable(weekDays(settings, start)),
          onResize: syncCalendarHeader,
          onDate(date, changedWeek) {
            settings.date = date;
            scroll.dataset.calendarKey = [settings.range, date, settings.by, settings.id].join('|');
            panel.querySelector('[data-scheduling-prefix]').dataset.schedulingDate = date;
            const input = panel.querySelector('#op-calendar-day');
            if (document.activeElement !== input) input.value = formatDateInput(date);
            if (changedWeek) {
              panel.querySelector('h2').textContent = weekTitle(date);
              panel.querySelector('.op-week-days').outerHTML = weekStrip(weekDays(settings, date), date);
            } else {
              for (const button of panel.querySelectorAll('[data-op-week-day]')) button.setAttribute('aria-pressed', String(button.dataset.opWeekDay === date));
            }
          },
        });
      }
      const selected = scroll.querySelector(`[data-op-day="${settings.date}"]`)?.closest('td');
      if (restore) scroll.scrollLeft = left;
      else if (selected && selected.getBoundingClientRect().right > scroll.getBoundingClientRect().right) {
        scroll.scrollLeft = selected.getBoundingClientRect().left - scroll.getBoundingClientRect().left
          - (scroll.clientWidth - selected.offsetWidth) / 2;
      }
      installTableScroll(scroll, { onResize: syncCalendarHeader });
    });
  }
  return `<div class="workspace-grid op-workspace"><section class="panel op-main-calendar"><div class="panel-header wrap"><div><h2>${h(title)}</h2><p>${options.find(([value]) => value === settings.id)?.[1] || ''}</p></div><div class="row wrap">${scheduleActions()}</div></div><div class="panel-body">${filters}</div>${body}<p class="patient-list-note">${h(t('Appointments open the same patient chart used throughout the workspace.'))}</p></section>
    <aside class="context-rail">${reservationQueue()}${queueDisplay()}<section class="panel"><div class="panel-header"><h2>${h(t('Referrals to book'))}</h2></div><div class="panel-body stack">${waitingList(settings)}</div></section></aside></div>`;
}
const canOpenSlots = user => canAdmit(user) || canManageCalendar(user, null);
// F192: free slots come only from slot templates; say who opens them and, for those allowed, open the form.
export const noSlotsHint = user => `<p class="small">${h(t('Free slots come from the weekly slot templates. The calendar owner, a department head or an administrator opens them in Outpatient schedule → More → Open slots.'))}</p>${canOpenSlots(user) ? `<button type="button" class="secondary-button" data-op-open="template">${h(t('Open slots'))}</button>` : ''}`;
function scheduleActions() {
  const user = app?.state.currentUser;
  if (app?.state.role !== 'clinician') return '';
  const management = [
    (user?.admin || user?.headOf) ? `<button class="secondary-button" data-op-open="maintenance">${h(t('Device maintenance'))}</button>` : '',
    canAdmit(user) ? `<button class="secondary-button" data-op-open="block">${h(t('Block time'))}</button>` : '',
    canOpenSlots(user) ? `<button class="secondary-button" data-op-open="template">${h(t('Open slots'))}</button>` : '',
  ].join('');
  if (app.state.scheduleMode === 'resources') return actionMenu(management);
  const waiting = canBook(user) && !app.state.support ? `<button class="secondary-button" data-op-open="waiting">${h(t('Waiting list'))}</button>` : '';
  return actionMenu(management) + waiting + (canBook(user) ? addButton('Book appointment', 'data-op-open="book"') : '');
}

// ---- Dialogs ----
function showWaiting(query = '') {
  const names = new Map(app.records().map(row => [row.patient.id, row.patient.name]));
  const waiting = (app.state.outpatient.waiting || []).toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
  const rows = waiting.map(item => `<div class="spread op-referral" data-op-request>
    <div><strong>${h(names.get(item.patientId))}</strong> · ${h(item.patientId)}
      <p class="small muted">${r(item.clinic)} · ${item.userId ? h(nameOf(item.userId)) : h(t('Any doctor'))} · ${h(t(item.channel))} · ${h(app.date(item.createdAt, { year: 'numeric' }))}</p></div>
    <button type="button" class="text-button" data-op-wait-remove="${h(item.id)}">${h(t('Remove'))}</button></div>`).join('');
  app.openDialog('Appointment waiting list', `<div class="stack">
    <div class="row wrap">${rows ? field('Search by patient, specialty or doctor', input('op-wait-search', 'Search by patient, specialty or doctor', query, 'type="search"')) : ''}
      ${addButton('Add to waiting list', 'data-op-wait-add')}</div>
    <div id="op-wait-entries">${rows}<p class="empty" data-op-wait-empty>${h(t(rows ? 'No matching requests.' : 'No patients are on the waiting list.'))}</p></div>
    </div>`, '', 'Appointment times');
  filterWaiting(query);
}
function filterWaiting(query) {
  const entries = app.dialog.querySelector('#op-wait-entries');
  const search = query.trim().toLowerCase();
  for (const row of entries.querySelectorAll('[data-op-request]')) row.hidden = !row.firstElementChild.textContent.toLowerCase().includes(search);
  entries.querySelector('[data-op-wait-empty]').hidden = Boolean(entries.querySelector('[data-op-request]:not([hidden])'));
}
function addWaiting() {
  const settings = view(), doctor = settings.by === 'doctor' ? settings.id : '';
  const specialties = viewOptions('clinic').filter(([key]) => key !== 'Dialysis');
  const clinic = settings.by === 'clinic' ? settings.id : calendar().templates.find(item => doctor && item.userId === doctor && item.status !== 'Removed')?.clinic;
  const patients = app.records().filter(row => !row.restricted && !row.patient.mergedInto && !hasRecordedDeath(row));
  app.openDialog('Add to waiting list', `<form id="op-wait-form" class="stack">
    <p class="small muted">${h(t('With the patient’s agreement, reserve the first suitable routine appointment when new slots open. Notifications are recorded in the demo outbox only.'))}</p>
    ${patientPicker('op-wait-patient', 'Patient', patients, settings.by === 'patient' ? settings.id : app.chartPatientId())}
    <div class="field-grid">${field('Specialty', searchableSelect('op-wait-clinic', 'Specialty', [['', h(t('Choose…'))], ...specialties], clinic || ''))}
    ${staffPicker('op-wait-doctor', 'Preferred doctor (optional)', doctors(), doctor, { placeholder: 'Any doctor' })}</div>
    ${field('Patient’s preferred channel', select('op-wait-channel', 'Patient’s preferred channel', [['', h(t('Choose…'))], ['SMS', h(t('SMS'))], ['E-mail', h(t('E-mail'))]], '', 'required'))}
    ${errorBox()}</form>`, footer('op-wait-form', 'Register for automatic booking'), 'Appointment waiting list');
}
function removeWaiting(id) {
  const item = app.state.outpatient.waiting.find(entry => entry.id === id);
  if (!item) return;
  const patient = app.records().find(row => row.patient.id === item.patientId)?.patient;
  const query = app.dialog.querySelector('#op-wait-search').value;
  app.openDialog('Remove from the waiting list', `<form id="op-wait-remove-form" class="stack" data-id="${h(id)}" data-patient-id="${h(item.patientId)}" data-query="${h(query)}">
    ${app.patientIdentity(patient)}<p>${r(item.clinic)} · ${item.userId ? h(nameOf(item.userId)) : h(t('Any doctor'))}</p>
    ${field('Reason for removal', '<textarea id="op-wait-reason" maxlength="500" rows="2" required></textarea>')}${errorBox()}</form>`, footer('op-wait-remove-form', 'Remove'), 'Appointment waiting list');
}
const slotLabel = slot => `${app.time(slot.start)}–${app.time(slot.end)}${slot.userId ? ` · ${nameOf(slot.userId)}` : ''} · ${recordText(roomKey(slot))}${slot.deviceId ? ` · ${recordText(deviceLabel(slot.deviceId))}` : ''}${slot.restriction ? ` · ${recordText(slotRestrictions[slot.restriction])}` : ''}`;
const referralOptions = patientId => [['', h(t('No referral'))], ...openReferrals(app.state.referrals, { patientId }).map(item => [item.id, `${h(item.id)} · ${r(specialtyLabel(item.targetId) || item.targetId)} · ${r(item.priority)} · ${h(item.requester)}`])];
let bookingContext;
function bookingPicker(day, selected) {
  const schedule = calendar(), { filters, appointment } = bookingContext;
  const byDay = Map.groupBy(schedule.appointments, item => tallinnDate(item.start));
  const slotsFor = date => bookingSlotsForDay({ ...schedule, appointments: byDay.get(date) || [] }, { ...filters, day: date, appointment });
  const slots = slotsFor(day), min = today();
  const highlightedDates = new Set(calendarDays(day, 'month').filter(date => date >= min && (date === day ? slots : slotsFor(date)).length));
  const previous = bookingContext.preferredTime || selected?.split('|')[1], templateId = bookingContext.preferredTemplateId || selected?.split('|')[0];
  const matching = slots.find(slot => slot.templateId === templateId && previous && app.time(slot.start) === app.time(previous))
    || slots.find(slot => slot.templateId === templateId)
    || slots.find(slot => previous && app.time(slot.start) === app.time(previous));
  const value = slots.some(slot => `${slot.templateId}|${slot.start}` === selected) ? selected : matching ? `${matching.templateId}|${matching.start}` : null;
  const templates = schedule.templates.filter(template => template.status !== 'Removed' && (!filters.clinic || template.clinic === filters.clinic) && (filters.by === 'patient' || matches(template, filters.by, filters.id)));
  const columns = templates.filter(template => templateSlots(template, day).length || schedule.appointments.some(item => item.templateId === template.id && tallinnDate(item.start) === day && isBooked(item)))
    .map(template => ({ id: template.id, label: calendarLabel(template), detail: recordText(roomKey(template)) }));
  const plan = dayPlan(schedule, day, filters.by === 'patient' ? null : filters.by, filters.id);
  const busyEntries = templates.flatMap(template => {
    const working = templateSlots(template, day), from = working[0]?.start, to = working.at(-1)?.end;
    return [
    ...plan.appointments.filter(item => item.id !== bookingContext.appointment?.id && isBooked(item) && (template.userId && (item.userId === template.userId || item.staffIds?.includes(template.userId)) || roomKey(item) === roomKey(template) || template.deviceId && item.deviceId === template.deviceId)).map(item => ({ id: item.id, columnId: template.id, at: item.start, end: item.end, label: t('Booked'), kind: 'booked' })),
    ...plan.blocks.filter(block => from && (block.userId && block.userId === template.userId || block.deviceId && block.deviceId === template.deviceId) && Date.parse(block.start) < Date.parse(to) && Date.parse(block.end) > Date.parse(from))
      .map(block => ({ id: block.id, columnId: template.id, at: Date.parse(block.start) < Date.parse(from) ? from : block.start, end: Date.parse(block.end) > Date.parse(to) ? to : block.end, label: t('Blocked time'), kind: 'blocked' })),
    ];
  });
  return appointmentTimeFields({ prefix: 'op-booking', day, highlightedDates, timeId: 'op-slot', columns, busyEntries, choices: slots.map(slot => ({ value: `${slot.templateId}|${slot.start}`, at: slot.start, end: slot.end, label: slotLabel(slot), resourceId: slot.templateId, resourceLabel: calendarLabel(slot) })), selected: value, min })
    + `<button type="button" class="text-button" data-op-next-free>${h(t('Next free slot'))}</button>`;
}
function refreshBookingPicker(day) {
  const selected = app.dialog.querySelector('#op-slot')?.value;
  app.dialog.querySelector('#op-booking-picker').innerHTML = bookingPicker(day, selected);
  app.dialog.querySelector('#op-warnings').innerHTML = '';
  app.dialog.querySelector('#dialog-error').hidden = true;
  syncAdditionalStaff();
}
function additionalStaffFields() {
  return `<details class="op-staff-picker"><summary>${h(t('Additional staff (optional)'))}</summary><p class="small muted">${h(t('Add staff who must attend; their availability is checked. A resource calendar does not assign a clinician.'))}</p>${staffPicker('op-staff', 'Search staff', (app.state.demoUsers || staff).filter(person => ['doctor', 'resident', 'nurse', 'physiotherapist'].includes(person.role)), [], { multiple: true })}</details>`;
}
function syncAdditionalStaff() {
  const templateId = app.dialog.querySelector('#op-slot')?.value.split('|')[0], owner = calendar().templates.find(template => template.id === templateId)?.userId;
  setStaffPickerExcluded(app.dialog, 'op-staff', owner ? [owner] : []);
}
export function showBook({ slotKey = null, referralId = null, patientId: forPatient = null } = {}) {
  const settings = view(), referral = referralId && app.state.referrals.find(item => item.id === referralId);
  const patientId = referral?.patientId || forPatient || app.chartPatientId();
  const [templateId, start] = slotKey ? slotKey.split('|') : [];
  const chosen = slotKey && calendar().templates.find(item => item.id === templateId) && templateSlots(calendar().templates.find(item => item.id === templateId), tallinnDate(start)).find(slot => slot.start === start);
  const from = settings.date < today() ? today() : settings.date;
  bookingContext = { filters: referral ? { clinic: specialtyLabel(referral.targetId) } : { by: settings.by, id: settings.id } };
  // SIM12 5O2: booking for another clinician from a calendar without free slots (e.g. the ward doctor's own) shows every calendar.
  // SIM13 5C2: clinician calendars only, so a dialysis station slot is never the first time offered.
  if (!chosen && !referral && !freeSlots(calendar(), { ...bookingContext.filters, from, limit: 1 }).length) bookingContext.filters = { by: 'doctor' };
  const first = chosen || freeSlots(calendar(), { ...bookingContext.filters, from, limit: 1 })[0];
  const picker = bookingPicker(first ? tallinnDate(first.start) : from, slotKey);
  const patients = app.records();
  app.openDialog('Book appointment', `<form id="op-book-form" class="stack"><div class="field-grid">${patientPicker('op-patient', 'Patient', patients, patientId)}${!app.state.support && allows(app.state.currentUser, 'register') ? `<div class="op-register"><button type="button" class="text-button" data-adt="register" data-adt-picker="op-patient">${app.icon('plus')}${h(t('Register patient'))}</button></div>` : ''}</div><div id="op-booking-picker">${picker}</div><div class="field-grid">${field('Visit type', select('op-type', 'Visit type', visitTypes.map(item => [item, r(item)]), 'Outpatient visit'))}${field('Priority', select('op-priority', 'Priority', bookingPriorities.map(item => [item, r(item)]), referral?.priority && referral.priority !== 'Routine' ? 'Urgent' : 'Routine'))}</div>${additionalStaffFields()}${field('Referral', searchableSelect('op-referral', 'Referral', referralOptions(patientId), referralId || ''))}${field('Reason for the visit', `<input id="op-reason" aria-label="${h(t('Reason for the visit'))}" maxlength="200" autocomplete="off"/>`)}${field('Patient instructions (optional)', `<textarea id="op-instructions" aria-label="${h(t('Patient instructions (optional)'))}" maxlength="500" rows="2" placeholder="${h(t('Preparation shown to the patient in the portal, e.g. bring your home blood pressure readings'))}"></textarea>`)}<div id="op-warnings"></div>${errorBox()}</form>`, footer('op-book-form', 'Book'), 'Outpatient schedule');
  syncAdditionalStaff();
}
function showMove(id, slotKey = null) {
  const item = calendar().appointments.find(entry => entry.id === id);
  bookingContext = { appointment: item, preferredTime: item.start, preferredTemplateId: item.templateId, filters: { clinic: item.clinic } };
  app.openDialog('Move appointment', `<form id="op-move-form" class="stack" data-id="${h(id)}"><p>${h(t('{patient} · now {time}', { patient: app.records().find(record => record.patient.id === item.patientId)?.patient.name || item.patientId || t('Occupied'), time: app.stamp(item.start) }))}</p><p class="small muted">${h(t('The same appointment moves with its referral, visit type and history.'))}</p><div id="op-booking-picker">${bookingPicker(slotKey ? tallinnDate(slotKey.split('|')[1]) : tallinnDate(item.start) < today() ? today() : tallinnDate(item.start), slotKey || `${item.templateId}|${item.start}`)}</div><div id="op-warnings"></div>${errorBox()}</form>`, footer('op-move-form', 'Move appointment'), 'Outpatient schedule');
}
function showNoShow(id) {
  const item = calendar().appointments.find(entry => entry.id === id), patient = app.records().find(record => record.patient.id === item.patientId)?.patient;
  app.openDialog('No-show', `<form id="op-noshow-form" class="stack" data-id="${h(id)}">${item.anonymous ? '' : app.patientIdentity(patient)}<p class="small">${app.stamp(item.start)} · ${item.anonymous ? '' : r(item.visitType) + ' · '}${place(item)}</p>${field('No-show reason', select('op-noshow-reason', 'No-show reason', [...noShowReasons.map(item => [item, r(item)]), ['', h(t('Other reason'))]], noShowReasons[0]))}${field('Other reason', `<input id="op-noshow-other" aria-label="${h(t('Other reason'))}" maxlength="200" autocomplete="off"/>`)}${errorBox()}</form>`, footer('op-noshow-form', 'Record no-show'), 'Outpatient schedule');
}
function showQueuePriority(id) {
  const item = app.state.referrals.find(entry => entry.id === id);
  app.openDialog('Change priority', `<form id="op-queue-priority-form" class="stack" data-id="${h(id)}">${app.patientIdentity(app.records().find(record => record.patient.id === item.patientId)?.patient)}${field('Priority', select('op-queue-new-priority', 'Priority', referralPriorities.map(value => [value, r(value)]), item.priority))}${errorBox()}</form>`, footer('op-queue-priority-form', 'Save'), 'Waiting list');
}
function showQueueRemove(id) {
  const item = app.state.referrals.find(entry => entry.id === id);
  app.openDialog('Remove from the waiting list', `<form id="op-queue-remove-form" class="stack" data-id="${h(id)}">${app.patientIdentity(app.records().find(record => record.patient.id === item.patientId)?.patient)}<label class="field">${h(t('Reason for removal'))}<textarea id="op-queue-reason" aria-label="${h(t('Reason for removal'))}" maxlength="500" rows="2" required></textarea></label>${errorBox()}</form>`, footer('op-queue-remove-form', 'Remove'), 'Waiting list');
}
function showCancel(id) {
  const item = calendar().appointments.find(entry => entry.id === id), patient = app.records().find(record => record.patient.id === item.patientId)?.patient;
  app.openDialog('Cancel appointment', `<form id="op-cancel-form" class="stack" data-id="${h(id)}">${item.anonymous ? '' : app.patientIdentity(patient)}<p class="small">${app.stamp(item.start)} · ${item.anonymous ? '' : r(item.visitType) + ' · '}${place(item)}</p><label class="field">${h(t('Cancellation reason'))}<textarea id="op-cancel-reason" aria-label="${h(t('Cancellation reason'))}" maxlength="200" rows="2" required></textarea></label>${errorBox()}</form>`, footer('op-cancel-form', 'Cancel appointment'), 'Outpatient schedule');
}
function showRemove(path) {
  const [kind, id] = path.split('/'), item = calendar()[kind].find(entry => entry.id === id);
  const details = kind === 'templates' ? `${place(item)}<br>${h(item.from)}–${h(item.to)}` : `${item.deviceId ? r(deviceLabel(item.deviceId)) : h(nameOf(item.userId))} · ${r(item.reason)}<br>${app.stamp(item.start)} – ${app.stamp(item.end)}`;
  app.openDialog('Remove from calendar', `<form id="op-remove-form" class="stack" data-path="${h(path)}"><p>${h(t('Remove this item from the calendar?'))}</p><p>${details}</p><p class="small muted">${h(t(kind === 'templates' ? 'Cancel the booked appointments of this template first.' : 'Existing appointments stay booked.'))}</p>${errorBox()}</form>`, footer('op-remove-form', 'Remove'), 'Outpatient schedule');
}
const ownedCalendars = () => doctors().filter(person => canManageCalendar(app.state.currentUser, person.id));
const calendarOwnerPicker = () => {
  const people = ownedCalendars(), selected = people.find(person => person.id === app.state.currentUser?.id) || people[0];
  return staffPicker('op-owner', 'Calendar owner', people, selected?.id, { required: true });
};
function openingPeriod(index, start, end, length = 30) {
  const suffix = index ? '-' + index : '';
  const weekdays = [1, 2, 3, 4, 5, 6, 7].map(day => {
    const date = noonOf(addDays('2026-11-30', day - 1));
    const label = weekday => app.date(date, { day: undefined, month: undefined, weekday });
    return `<label title="${h(label('long'))}"><input type="checkbox" name="op-weekday" value="${day}" aria-label="${h(label('long'))}"/>${h(label('short'))}</label>`;
  }).join('');
  const dateField = (id, label, date) => field(label, input(id + suffix, label, date, `type="date" min="${today()}" required`));
  const timeField = (id, label, time) => field(label, input(id + suffix, label, time, 'type="time" required'));
  return `<fieldset class="op-period" data-period="${suffix}">
    <legend>${h(t('Period'))}</legend>
    <div class="op-period-dates">${dateField('op-valid-from', 'Valid from', start)}${dateField('op-valid-to', 'Valid to', end)}</div>
    <div class="choice-list op-weekdays" role="group" aria-label="${h(t('Weekdays'))}">${weekdays}</div>
    <div class="op-period-hours">${timeField('op-from', 'Starts at', '08:00')}${timeField('op-to', 'Ends at', '12:00')}
      ${field('Slot length', select('op-length' + suffix, 'Slot length', slotLengths.map(item => [item, h(t('{minutes} min', { minutes: item }))]), length))}</div>
    <button type="button" class="text-button" data-op-period-remove>${h(t('Remove period'))}</button>
  </fieldset>`;
}
function periodValues(row) {
  const read = id => inputValue(row.querySelector('#' + id + row.dataset.period));
  return { validFrom: read('op-valid-from'), validTo: read('op-valid-to'), from: read('op-from'), to: read('op-to'),
    slotMinutes: Number(read('op-length')), weekdays: [...row.querySelectorAll('[name="op-weekday"]:checked')].map(item => Number(item.value)) };
}
function addPeriod() {
  const list = app.dialog.querySelector('#op-periods');
  const previous = periodValues(list.lastElementChild);
  list.insertAdjacentHTML('beforeend', openingPeriod(list.dataset.next++, previous.validFrom, previous.validTo, previous.slotMinutes));
  list.lastElementChild.querySelector('input').focus();
}
function showTemplate() {
  const resourceManager = canManageCalendar(app.state.currentUser, null);
  const rooms = calendarRooms(calendar()).filter(room => resourceManager || !room.startsWith('Dialysis · ')).map(room => [room, r(room)]);
  if (resourceManager) rooms.push(['external-dialysis', h(t('New external dialysis station…'))]);
  const start = view().date > today() ? view().date : today();
  const end = addDays(shiftCalendarDate(start, 1, 'month'), -1);
  app.openDialog('Open slots', `<form id="op-template-form" class="stack">
    <div class="field-grid">${calendarOwnerPicker()}${field('Room', searchableSelect('op-room', 'Room', rooms, rooms[0][0]))}${field('Device', searchableSelect('op-device', 'Device', [['', h(t('No device'))], ...devices.map(item => [item.id, r(item.label)])], ''))}
    <label class="field" hidden>${h(t('External dialysis location'))}${input('op-external-dialysis', 'External dialysis location', '', 'maxlength="120" disabled required')}</label></div>
    <p id="op-resource-calendar-note" class="small muted" hidden>${h(t('Dialysis slots use a shared resource calendar. Assign staff separately when booking.'))}</p>
    <p id="op-external-note" class="small muted" hidden>${h(t('Use one name per station. Saving adds this station to room calendars and the dialysis series picker. The demo does not contact the provider.'))}</p>
    <p id="op-clinic-note" class="small muted">${h(t('Hours repeat on the selected weekdays within each date range. Public holidays and blocked times stay closed.'))}
    ${app.state.outpatient.waiting?.length ? h(t('Opening routine slots automatically books eligible patients on the waiting list.')) : ''}</p>
    <div id="op-periods" class="stack" data-next="1">${openingPeriod(0, start, end)}</div>
    <div>${addButton('Add period', 'data-op-period-add')}</div>
    <div class="field-grid">${field('Booking rule', select('op-restriction', 'Booking rule', [['', h(t('No restriction'))], ...Object.entries(slotRestrictions).map(([id, label]) => [id, r(label)])], ''))}${field('When the rule is broken', select('op-mode', 'When the rule is broken', [['block', h(t('Block booking'))], ['warn', h(t('Warn only'))]], 'block'))}${field('Overbooking', select('op-overbooking', 'Overbooking', overbookingLimits.map(item => [item, h(item ? t('Up to {count} extra bookings per slot', { count: item }) : t('No overbooking'))]), 0))}</div>${errorBox()}</form>`, footer('op-template-form', 'Open slots'), 'Appointment times');
  syncTemplateOwner();
}
function syncTemplateOwner() {
  const form = app.dialog.querySelector('#op-template-form');
  if (!form) return;
  const room = form.querySelector('#op-room').value;
  const external = room === 'external-dialysis', resource = external || room.startsWith('Dialysis · ');
  const location = form.querySelector('#op-external-dialysis');
  location.disabled = !external;
  location.closest('.field').hidden = !external;
  form.querySelector('#op-external-note').hidden = !external;
  form.querySelector('#op-clinic-note').hidden = resource;
  form.querySelector('#op-device').closest('.field').hidden = external;
  const owner = form.querySelector('#op-owner');
  owner.disabled = resource;
  const picker = owner.closest('[data-staff-picker]');
  picker.hidden = resource;
  picker.querySelector('[data-staff-search]').disabled = resource;
  form.querySelector('#op-resource-calendar-note').hidden = !resource;
  const restriction = form.querySelector('#op-restriction');
  restriction.querySelector('[value="own"]').disabled = resource;
  if (resource && restriction.value === 'own') restriction.value = '';
}
function showMaintenance() { app.openDialog('Device maintenance', `<form id="op-maintenance-form" class="stack">${field('Device', searchableSelect('op-device', 'Device', devices.map(device => [device.id, r(device.label)])))}${app.timeField('op-start', 'Starts', getDemoNow())}${app.timeField('op-end', 'Ends', new Date(Date.parse(getDemoNow()) + 3600000).toISOString())}${field('Reason', '<input id="op-block-reason" maxlength="200" required/>')}${errorBox()}</form>`, footer('op-maintenance-form', 'Block device'), 'Outpatient schedule'); }
function showBlock() {
  app.openDialog('Block time', `<form id="op-block-form" class="stack">${calendarOwnerPicker()}<div class="field-grid">${app.timeField('op-start', 'Starts', null)}${app.timeField('op-end', 'Ends', null)}</div>${field('Reason', `<input id="op-block-reason" aria-label="${h(t('Reason'))}" maxlength="200" required/>`)}${errorBox()}</form>`, footer('op-block-form', 'Block time'), 'Outpatient schedule');
}

const messages = { arrive: 'Arrival recorded.', call: 'Patient called in.', finish: 'Visit finished.', 'no-show': 'Recorded as no-show.' };
function save(form) {
  const value = id => app.dialog.querySelector('#' + id)?.value.trim() ?? '';
  if (form.id === 'op-wait-form') {
    const body = { patientId: value('op-wait-patient'), clinic: value('op-wait-clinic'), userId: value('op-wait-doctor') || null, channel: value('op-wait-channel') };
    if (!body.patientId) return showError(t('Choose a known demo patient.'));
    if (!body.clinic) return showError(t('Choose a specialty for an outpatient visit.'));
    return app.saveChange('calendar/waiting', body, 'Added to the appointment waiting list.', { errorId: 'dialog-error', afterSave: () => showWaiting() });
  }
  if (form.id === 'op-wait-remove-form') return app.saveChange(`calendar/waiting/${encodeURIComponent(form.dataset.id)}/remove`, { patientId: form.dataset.patientId, reason: value('op-wait-reason') }, 'Removed from the waiting list.', { errorId: 'dialog-error', afterSave: () => showWaiting(form.dataset.query) });
  if (form.id === 'op-remove-form') return app.saveChange(`calendar/${form.dataset.path}/remove`, {}, form.dataset.path.startsWith('templates/') ? 'Slot template removed.' : 'Blocked time removed.', { errorId: 'dialog-error' });
  if (form.id === 'op-cancel-form') {
    const item = calendar().appointments.find(entry => entry.id === form.dataset.id);
    return app.saveChange(`appointments/${encodeURIComponent(item.id)}/cancel`, { expectedVersion: item.version, reason: value('op-cancel-reason') }, 'Appointment cancelled.', { errorId: 'dialog-error' });
  }
  if (form.id === 'op-queue-priority-form' || form.id === 'op-queue-remove-form') {
    const item = app.state.referrals.find(entry => entry.id === form.dataset.id), remove = form.id === 'op-queue-remove-form';
    return app.saveChange(`referrals/${encodeURIComponent(item.id)}/${remove ? 'remove' : 'reprioritise'}`, { expectedVersion: item.version, ...(remove ? { reason: value('op-queue-reason') } : { priority: value('op-queue-new-priority') }) }, remove ? 'Removed from the waiting list.' : 'Priority changed.', { errorId: 'dialog-error' });
  }
  if (form.id === 'op-noshow-form') {
    const item = calendar().appointments.find(entry => entry.id === form.dataset.id);
    const reason = value('op-noshow-reason') || value('op-noshow-other');
    if (!reason) return showError(t('Choose or enter the no-show reason.'));
    return app.saveChange(`appointments/${encodeURIComponent(item.id)}/no-show`, { expectedVersion: item.version, reason }, 'Recorded as no-show.', { errorId: 'dialog-error' });
  }
  if (form.id === 'op-finish-form') {
    return app.saveChange(`appointments/${encodeURIComponent(form.dataset.id)}/finish`, { expectedVersion: Number(form.dataset.version), confirmWarnings: true }, messages.finish, { errorId: 'dialog-error' });
  }
  if (form.id === 'op-move-form') {
    return moveAppointment(bookingContext.appointment, value('op-slot'), form);
  }
  if (form.id === 'op-template-form') {
    const selected = value('op-room'), external = selected === 'external-dialysis';
    const split = selected.indexOf(' · ');
    const [clinic, room] = external ? ['Dialysis', value('op-external-dialysis')] : [selected.slice(0, split), selected.slice(split + 3)];
    const common = { userId: clinic === 'Dialysis' ? null : value('op-owner'), clinic, room, deviceId: external ? null : value('op-device') || null,
      restriction: value('op-restriction') || null, ruleMode: value('op-mode'), overbooking: Number(value('op-overbooking')) };
    const rows = [...form.querySelectorAll('.op-period')], periods = rows.map(periodValues);
    const schedule = { templates: [...calendar().templates] };
    for (const [index, period] of periods.entries()) {
      try { schedule.templates.push(checkTemplate({ ...common, ...period }, { user: app.state.currentUser, calendar: schedule })); }
      catch (error) {
        showError(t('Period {number}: {message}', { number: index + 1, message: t(error.message) }));
        rows[index].querySelector('input').focus({ preventScroll: true });
        return;
      }
    }
    const body = { ...common, periods };
    return app.saveChange('calendar/templates', body, 'Slots opened.', { errorId: 'dialog-error' });
  }
  if (form.id === 'op-maintenance-form') {
    const body = { deviceId: value('op-device'), start: app.readInputTime('#op-start'), end: app.readInputTime('#op-end'), note: value('op-block-reason') }, list = rebookList(body);
    return app.saveChange('calendar/maintenance', body, list ? t('Device maintenance saved. Rebook the bookings in this time: {list}.', { list }) : 'Device maintenance saved.', { errorId: 'dialog-error' });
  }
  if (form.id === 'op-block-form') {
    let body;
    try {
      body = { userId: value('op-owner'), start: app.readInputTime('#op-start'), end: app.readInputTime('#op-end'), reason: value('op-block-reason') };
      checkBlock(body, { user: app.state.currentUser, calendar: calendar() });
    } catch (error) { return showError(error.message); }
    return app.saveChange('calendar/blocks', body, 'Time blocked.', { errorId: 'dialog-error' });
  }
  const [templateId, start] = value('op-slot').split('|');
  const body = { patientId: value('op-patient'), templateId, start, visitType: value('op-type'), priority: value('op-priority'), reason: value('op-reason'), ...(value('op-instructions') ? { instructions: value('op-instructions') } : {}), staffIds: staffPickerValues(form, 'op-staff'), referralId: value('op-referral') || null };
  let checked;
  try { checked = checkBooking(body, { user: app.state.currentUser, records: app.records(), calendar: calendar(), referrals: app.state.referrals }); } catch (error) { return showError(error.message); }
  const confirm = app.dialog.querySelector('#op-confirm');
  if (checked.warnings.length && !confirm?.checked) return showWarnings(checked.warnings);
  app.saveChange('appointments', { ...body, confirmWarnings: Boolean(confirm?.checked) }, 'Appointment booked.', { errorId: 'dialog-error', onWarnings: showWarnings, afterSave: () => { Object.assign(view(), { date: tallinnDate(start) }); } });
}
// Support and anonymous previews omit referral and booking details. Validate those moves on the server.
function moveAppointment(item, value, form = null) {
  const [templateId, start] = value.split('|');
  const confirmWarnings = Boolean(form && app.dialog.querySelector('#op-confirm')?.checked);
  const review = warnings => {
    if (!form) showMove(item.id, value);
    showWarnings(warnings);
  };
  if (!item.anonymous && !app.state.support) {
    try {
      const { warnings } = checkMove(item, { templateId, start }, { user: app.state.currentUser, records: app.records(), calendar: calendar(), referrals: app.state.referrals });
      if (warnings.length && !confirmWarnings) return review(warnings);
    } catch (error) {
      if (form) return showError(error.message);
      app.feedback(error.message, true);
      app.render();
      return;
    }
  }
  return app.saveChange(`appointments/${encodeURIComponent(item.id)}/move`, { expectedVersion: item.version, templateId, start, confirmWarnings }, 'Appointment moved.', {
    errorId: 'dialog-error', onWarnings: review, afterSave: () => { view().date = tallinnDate(start); },
  });
}
function showWarnings(warnings) {
  app.dialog.querySelector('#op-warnings').innerHTML = `<div class="reversal-preview"><div class="eyebrow">${h(t('Review before booking'))}</div><ul>${warnings.map(item => `<li>${h(t(item))}</li>`).join('')}</ul><label class="check-row"><input type="checkbox" id="op-confirm" required/> ${h(t('Book anyway'))}</label></div>`;
}
export function installOutpatient(context) {
  app = context;
  globalThis.addEventListener?.('scroll', syncCalendarHeader, { passive: true });
  installSchedulingDragDrop(app.root, { onDrop({ id, value }) {
    return moveAppointment(calendar().appointments.find(entry => entry.id === id), value);
  }, onError(error) { app.feedback(error.message, true); app.render(); } });
  const navigate = event => handleCalendarNavigation(event, 'outpatient', next => {
    const scroll = app.root.querySelector('.op-main-calendar .table-scrollbar + .table-scroll');
    if (scroll) delete scroll.dataset.calendarKey;
    Object.assign(view(), next);
    app.render();
  })
    || handleCalendarNavigation(event, 'op-resources', ({ date }) => { view().resourceDate = date; app.render(); })
    || handleCalendarNavigation(event, 'op-booking', next => refreshBookingPicker(next.date));
  const click = event => {
    if (event.target.closest('[data-op-period-add]')) return addPeriod();
    if (event.target.closest('[data-op-period-remove]')) return event.target.closest('.op-period').remove();
    if (event.target.closest('[data-op-wait-add]')) return addWaiting();
    const remove = event.target.closest('[data-op-wait-remove]');
    if (remove) return removeWaiting(remove.dataset.opWaitRemove);
    if (event.target.closest('[data-scheduling-time-id="op-slot"]') && handleAppointmentTimeClick(event)) return;
    if (navigate(event)) return;
    if (event.target.closest('[data-op-next-free]')) {
      const day = app.dialog.querySelector('[data-scheduling-prefix="op-booking"]').dataset.schedulingDate;
      const current = bookingContext.appointment ? { ...calendar(), appointments: calendar().appointments.filter(item => item.id !== bookingContext.appointment.id) } : calendar();
      const slot = freeSlots(current, { ...bookingContext.filters, from: addDays(day, 1), limit: 1 })[0];
      if (slot) refreshBookingPicker(tallinnDate(slot.start));
      else if (showError(t('No free slots in the next 60 days for this calendar.'))) app.dialog.querySelector('#dialog-error').insertAdjacentHTML('beforeend', noSlotsHint(app.state.currentUser));
      return;
    }
    const resolve = event.target.closest('[data-resolve-request]');
    if (resolve) {
      const row = app.state.interop.rows.find(item => item.id === resolve.dataset.resolveRequest);
      const { patientId, bookingId, revision } = row;
      app.openDialog('Mark resolved', `<form id="resolve-request">${app.patientIdentity(app.records().find(item => item.patient.id === patientId).patient)}<p>${r(row.label)} · ${app.stamp(row.start)}</p><p>${h(t('Close the request and keep the current booking?'))}</p>${errorBox()}</form>`, footer('resolve-request', 'Mark resolved'), 'Reservation requests');
      app.dialog.querySelector('#resolve-request').addEventListener('submit', event => {
        event.preventDefault();
        app.saveChange('reservations/resolve', { patientId, bookingId, revision }, 'Request resolved.', { errorId: 'dialog-error' });
      });
      return;
    }
    const target = event.target.closest('[data-op-day], [data-op-week-day], [data-op-book], [data-op-referral], [data-op-rebook], [data-op-open], [data-op-action], [data-op-cancel], [data-op-move], [data-op-noshow], [data-op-remove], [data-op-show], [data-queue-priority], [data-queue-remove]');
    if (!target) return;
    const { dataset } = target, settings = view();
    if (dataset.opWeekDay) {
      if (settings.date === dataset.opWeekDay) {
        app.root.querySelector('.op-week-scroll .scheduling-selected-column')?.scrollIntoView({ block: 'nearest', inline: 'center' });
        return;
      }
      settings.date = dataset.opWeekDay;
      return app.render();
    }
    if (dataset.opDay) { Object.assign(settings, { date: dataset.opDay, range: 'day' }); return app.render(); }
    if (dataset.opBook) return showBook({ slotKey: dataset.opBook });
    if (dataset.opReferral) return showBook({ referralId: dataset.opReferral });
    // Rebooking a no-show keeps the patient, and its referral while that is still open.
    if (dataset.opRebook) { const item = calendar().appointments.find(entry => entry.id === dataset.opRebook); return showBook({ patientId: item.patientId, referralId: openReferrals(app.state.referrals, { patientId: item.patientId }).some(entry => entry.id === item.referralId) ? item.referralId : null }); }
    if (dataset.opOpen) return ({ book: showBook, waiting: showWaiting, template: showTemplate, block: showBlock, maintenance: showMaintenance })[dataset.opOpen]();
    if (dataset.opShow) return showAppointment(dataset.opShow);
    if (dataset.opCancel) return showCancel(dataset.opCancel);
    if (dataset.opMove) return showMove(dataset.opMove);
    if (dataset.queuePriority) return showQueuePriority(dataset.queuePriority);
    if (dataset.queueRemove) return showQueueRemove(dataset.queueRemove);
    if (dataset.opNoshow) return showNoShow(dataset.opNoshow);
    if (dataset.opRemove) return showRemove(dataset.opRemove);
    const item = calendar().appointments.find(entry => entry.id === dataset.opId);
    if (!item) return;
    const onWarnings = warnings => app.openDialog('Review before discharge', `<form id="op-finish-form" class="stack" data-id="${h(item.id)}" data-version="${item.version}">${app.patientIdentity(app.records().find(record => record.patient.id === item.patientId)?.patient)}<p>${h(t('Review the active prescriptions and infusions before discharge.'))}</p><ul>${warnings.map(warning => `<li>${r(warning.name)}</li>`).join('')}</ul>${errorBox()}</form>`, footer('op-finish-form', 'Finish visit'));
    app.saveChange(`appointments/${encodeURIComponent(item.id)}/${dataset.opAction}`, { expectedVersion: item.version }, messages[dataset.opAction], { onWarnings: dataset.opAction === 'finish' ? onWarnings : undefined });
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.root.addEventListener('change', event => {
    if (navigate(event)) return;
    const settings = view();
    if (['op-queue-clinic', 'op-queue-priority'].includes(event.target.id)) { settings[event.target.id === 'op-queue-clinic' ? 'queueClinic' : 'queuePriority'] = event.target.value; return app.render(); }
    if (!['op-by', 'op-id'].includes(event.target.id)) return;
    if (event.target.id === 'op-id' && settings.by === 'doctor' && !event.target.value && app.root.querySelector('#op-id-search')?.value.trim()) return;
    if (event.target.id === 'op-by') { settings.by = event.target.value; settings.id = settings.by === 'patient' ? app.state.patientId : settings.by === 'doctor' && canAdmit(app.state.currentUser) ? app.state.currentUser.id : null; }
    else settings.id = event.target.value;
    app.render();
  });
  app.dialog.addEventListener('change', event => {
    if (navigate(event)) return;
    if (event.target.id === 'op-room') syncTemplateOwner();
    if (event.target.id === 'op-slot') { [bookingContext.preferredTemplateId, bookingContext.preferredTime] = event.target.value.split('|'); syncAdditionalStaff(); }
    if (event.target.id === 'op-patient') app.dialog.querySelector('#op-referral').innerHTML = referralOptions(event.target.value).map(([value, text]) => `<option value="${h(value)}">${text}</option>`).join('');
    // A changed booking needs its warnings reviewed again.
    if (event.target.closest('#op-book-form, #op-move-form') && event.target.id !== 'op-confirm') app.dialog.querySelector('#op-warnings').innerHTML = '';
  });
  app.dialog.addEventListener('input', event => { if (event.target.id === 'op-wait-search') filterWaiting(event.target.value); });
  app.dialog.addEventListener('submit', event => { if (event.target.id?.startsWith('op-')) { event.preventDefault(); save(event.target); } });
}
