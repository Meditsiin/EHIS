import { addDays, tallinnDate, tallinnTimeToISO, tallinnMinute } from './model.js';
import { weekdayOf, holidayOn } from './outpatient.js';

const hours = (cancel, move, automatic) => ({ cancel, move, automatic, mode: 'automatic', exchange: true });
export const defaultPolicies = {
  version: 1, working: false, maxCycle: 3, offerHours: 4, defaults: hours(24, 48, 72),
  overrides: {
    'Virtual visit': hours(12, 24, 48), MRI: hours(48, 72, 96), CT: hours(48, 72, 96),
    'services-gastroscopy': hours(48, 72, 96), 'services-colonoscopy': hours(72, 96, 120),
  },
};
export const policyFor = (policies, key, modality) => policies.overrides[key] ?? policies.overrides[modality] ?? policies.defaults;

// Working hours count backwards through clinic days, including across DST changes.
export function cutoff(start, hours, working = false) {
  const at = Date.parse(start);
  let left = hours * 3600000;
  if (!Number.isFinite(at) || !Number.isFinite(left)) return NaN;
  if (!working || !left) return at - left;
  for (let day = tallinnDate(at); ; day = addDays(day, -1)) {
    if (weekdayOf(day) > 5 || holidayOn(day)) continue;
    const end = Math.min(at, Date.parse(tallinnTimeToISO(day + 'T17:00')));
    const available = Math.max(0, end - Date.parse(tallinnTimeToISO(day + 'T08:00')));
    if (available >= left) return end - left;
    left -= available;
  }
}

export function fitsWindow(windows, start, minutes) {
  const local = tallinnMinute(start), day = local.slice(0, 10);
  const end = tallinnMinute(Date.parse(start) + minutes * 60000);
  return windows.some(w => day >= w.from && day <= w.to && w.days.includes(weekdayOf(day))
    && local.slice(11) >= w.after && end <= day + 'T' + w.before);
}

export function requestDeadline(request, booking, policies) {
  const hours = request.auto ? booking.rule.automatic : booking.rule.move;
  const deadline = at => Math.min(cutoff(at, hours, policies.working), cutoff(at, request.notice));
  let last = -Infinity;
  for (const w of request.windows) {
    for (let day = w.to; day >= w.from && day >= addDays(w.to, -6); day = addDays(day, -1)) {
      if (!w.days.includes(weekdayOf(day))) continue;
      const latest = Date.parse(tallinnTimeToISO(day + 'T' + w.before)) - booking.minutes * 60000;
      if (latest >= Date.parse(tallinnTimeToISO(day + 'T' + w.after))) last = Math.max(last, latest);
      break;
    }
  }
  return Number.isFinite(last) ? Math.min(deadline(booking.start), deadline(new Date(last).toISOString())) : -Infinity;
}

// Ordered input gives older requests precedence. Only a complete, directed cycle is actionable.
export function exchangeCycle(first, requests, accepts, limit) {
  const path = [first];
  function visit(current) {
    if (path.length > 1 && accepts(current, first)) return [...path];
    if (path.length >= limit) return;
    for (const next of requests) {
      if (path.some(row => row.patientId === next.patientId) || !accepts(current, next)) continue;
      path.push(next);
      const cycle = visit(next);
      if (cycle) return cycle;
      path.pop();
    }
  }
  return visit(first);
}
