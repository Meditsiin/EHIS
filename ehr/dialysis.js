import { addDays, tallinnDate, getDemoNow } from './model.js';
import { templateSlots, slotProblem, weekdayOf, isBooked } from './outpatient.js';

export const dialysisPlanFor = (record, date) => (record.specialties || []).find(item => item.kind === 'dialysisPlan' && item.status === 'Active' && item.values.from <= date && item.values.to >= date) || null;

// Completed external sessions also consume the permission; a linked appointment is counted once.
// A staff-booked session without a plan may change stations or days within
// its existing week. It never grants permission to add a session.
export function dialysisMoveProblem(record, appointments, booking, start) {
  const hasPlan = (record.specialties || []).some(row => row.kind === 'dialysisPlan' && row.status !== 'Entered in error');
  const monday = time => addDays(tallinnDate(time), 1 - weekdayOf(tallinnDate(time)));
  if (!hasPlan && monday(start) !== monday(booking.start)) return 'Keep this dialysis session in its booked week.';
  return checkDialysisLimit(record, appointments, start, booking.id, !hasPlan);
}

export function dialysisBookingProblem(record, appointments, start, { excludeAppointmentId } = {}) {
  return checkDialysisLimit(record, appointments, start, excludeAppointmentId, false);
}
function checkDialysisLimit(record, appointments, start, excludeAppointmentId, existingWeek) {
  const date = tallinnDate(start), plan = dialysisPlanFor(record, date);
  if (!existingWeek && !plan?.values.allowPatientBooking) return 'A doctor must permit patient dialysis booking for this date.';
  const weekday = new Date(date + 'T12:00:00Z').getUTCDay() || 7;
  const monday = addDays(date, 1 - weekday), sunday = addDays(monday, 6);
  const booked = appointments.filter(item => item.patientId === record.patient.id && item.clinic === 'Dialysis' && item.id !== excludeAppointmentId && !['Cancelled', 'No-show'].includes(item.status));
  const recorded = (record.specialties || []).filter(item => item.kind === 'dialysisSession' && item.status !== 'Entered in error' && item.values.start && (!excludeAppointmentId || item.values.appointmentId !== excludeAppointmentId));
  const dates = booked.map(item => tallinnDate(recorded.find(session => session.values.appointmentId === item.id)?.values.start || item.start));
  for (const item of recorded) {
    if (!booked.some(appointment => appointment.id === item.values.appointmentId)) dates.push(tallinnDate(item.values.start));
  }
  if (dates.includes(date)) return 'The patient already has a dialysis session on this day.';
  if (!existingWeek && dates.filter(value => value >= monday && value <= sunday).length >= plan.values.sessionsPerWeek) return 'The permitted number of dialysis sessions for this week is already booked or recorded.';
  return null;
}

// A dialysis series on one station: the next free slots on the chosen weekdays. Every chosen weekday passed over is returned with
// its reason, and the patient's other appointments on a session day are listed, so the booking shows what it leaves out.
export function dialysisSeriesPlan({ template, from, sessions, weekdays, record, calendar, now = getDemoNow() }) {
  const bookings = calendar.appointments.filter(item => item.patientId === record.patient.id && isBooked(item));
  const recordedDays = (record.specialties || []).filter(item => item.kind === 'dialysisSession' && item.status !== 'Entered in error').map(item => tallinnDate(item.values.start));
  const overlaps = slot => bookings.some(item => Date.parse(item.start) < Date.parse(slot.end) && Date.parse(slot.start) < Date.parse(item.end));
  const slots = [], skipped = [], sameDay = [];
  for (let offset = 0; offset < 120 && slots.length < sessions; offset++) {
    const date = addDays(from, offset);
    if (!weekdays.includes(weekdayOf(date))) continue;
    if (recordedDays.includes(date) || bookings.some(item => item.clinic === 'Dialysis' && tallinnDate(item.start) === date)) { skipped.push({ date, reason: 'The patient already has a dialysis session on this day.' }); continue; }
    const free = templateSlots(template, date).filter(item => Date.parse(item.start) > Date.parse(now) && !slotProblem(item, calendar));
    const slot = free.find(item => !overlaps(item));
    if (!slot) { skipped.push({ date, reason: free.length ? 'The patient has another appointment at this time.' : 'No free time on this station.' }); continue; }
    slots.push(slot);
    sameDay.push(...bookings.filter(item => item.clinic !== 'Dialysis' && tallinnDate(item.start) === date));
  }
  return { slots, skipped, sameDay };
}
