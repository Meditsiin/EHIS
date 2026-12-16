import { addDays, tallinnDate, tallinnTimeToISO } from './model.js';
import { allows } from './permissions.js';

export const canRemind = user => ['doctor', 'resident'].includes(user?.role) && allows(user, 'refer');

export function reminderTime(now, days) {
  return days ? tallinnTimeToISO(addDays(tallinnDate(now), days) + 'T09:00')
    : new Date(Date.parse(now) + 3600000).toISOString();
}

export function reminderDue(row, now) {
  // A completed discharge is effective immediately. Fixed-clock audit timestamps
  // can be milliseconds ahead of the displayed clock.
  return Date.parse(row.dueAt) <= Date.parse(now) ||
    Boolean(row.dischargedAt && row.seenDischargeAt !== row.dischargedAt);
}
