// Shared staff-calendar calculations. These are demo staffing flags, not employment-law validation.
import { getDemoNow, tallinnDate } from './model.js';
import { isAdmin, canPrescribe } from './care-teams.js';
import { register } from './medication-chart.js';
import { departments } from './wards.js';
import { isRadiographer } from './permissions.js';
// ---- Department medicine stock ----
// The department whose stock an inpatient's doses come from (by ward).
export const unitOfRecord = record => departments.find(unit => unit.wards.some(ward => ward.label === record?.patient.location?.ward))?.id || null;
// Below the minimum a refill is proposed up to the maximum, or to twice the minimum when no maximum is set.
export const reorderQuantity = row => row.quantity < row.minimum ? Math.max(1, (row.maximum || 2 * row.minimum) - row.quantity) : 0;
// Replacements for a medicine the department has run out of: counted medicines in stock with the same active ingredient first,
// then the same ATC chemical subgroup (first five characters, e.g. B01AB heparins).
export function stockReplacements(drugId, stock, unitId) {
  const info = register[drugId], shares = id => register[id].ingredients.some(item => info.ingredients.includes(item));
  if (!info) return [];
  return stock.filter(row => row.unitId === unitId && row.drugId !== drugId && row.quantity > 0 && register[row.drugId] && (shares(row.drugId) || register[row.drugId].atc.slice(0, 5) === info.atc.slice(0, 5)))
    .toSorted((a, b) => shares(b.drugId) - shares(a.drugId)).map(row => row.drugId);
}
// Counted stock of a medicine at zero in the patient's department: the replacements to suggest (warn, never block).
export function outOfStock(record, drugId, stock = []) {
  const unitId = unitOfRecord(record), row = stock.find(item => item.unitId === unitId && item.drugId === drugId);
  return row && row.quantity <= 0 ? { replacements: stockReplacements(drugId, stock, unitId) } : null;
}
// SIM13 3K4/5X2: radiologists message the ordering team and see who is on call.
export const escalationActive = (row, now = getDemoNow()) => Boolean(row.escalation && Date.parse(row.escalation.dueAt) <= Date.parse(now) &&
  (row.kind === 'message' ? row.urgent && !row.readAt : row.priority === 'High' && row.status === 'open'));
export const escalatedTo = (row, user, now) => Boolean(user?.id && row.escalation?.userId === user.id && canPrescribe(user) && escalationActive(row, now));

// SIM16 (owner decision 8): the radiographer works from the imaging worklist, without Teamwork (Töökorraldus).
export const canTeamwork = user => ['doctor', 'resident', 'nurse', 'physiotherapist', 'pharmacist', 'radiologist'].includes(user?.role) && !isRadiographer(user);
export const managesRoster = (user, unitId) => isAdmin(user) || user?.headOf === unitId;
export const overlap = (left, right) => Date.parse(left.start) < Date.parse(right.end) && Date.parse(right.start) < Date.parse(left.end);
export const hoursOf = row => Math.round((Date.parse(row.end) - Date.parse(row.start)) / 360000) / 10;
export const monthOf = row => tallinnDate(row.start).slice(0, 7);
export const rolesOf = person => person?.baseRoles || [person?.role];
export function availableForShift(person, shift, rows) {
  return rolesOf(person).includes(shift.requiredRole) && (!shift.specialty || person.specialty === shift.specialty)
    && !rows.some(row => row.id !== shift.id && (row.userId === person.id || row.kind === 'event' && row.participantIds?.includes(person.id)) && ['shift', 'absence', 'event'].includes(row.kind) && row.status !== 'Removed' && overlap(row, shift));
}
export function replacements(shift, rows, people) { return people.filter(person => person.id !== shift.userId && availableForShift(person, shift, rows)); }
export function restWarnings(shifts) {
  const warnings = new Set();
  for (const shift of shifts) if (shifts.some(other => other.id !== shift.id && other.userId === shift.userId && Date.parse(other.end) <= Date.parse(shift.start) && Date.parse(shift.start) - Date.parse(other.end) < 11 * 3600000)) warnings.add(shift.id);
  return warnings;
}
export function staffReport(rows, unitId, month) {
  const shifts = rows.filter(row => row.kind === 'shift' && row.unitId === unitId && monthOf(row) === month && row.status !== 'Removed');
  return [...Map.groupBy(shifts, row => row.userId)].map(([userId, own]) => {
    const planned = Math.round(own.reduce((sum, row) => sum + hoursOf(row), 0) * 10) / 10, actual = Math.round(own.reduce((sum, row) => sum + (row.actualHours ?? 0), 0) * 10) / 10;
    return { userId, planned, actual, overtime: Math.max(0, Math.round((actual - planned) * 10) / 10), missingActual: own.filter(row => row.actualHours == null).length };
  });
}
export const handoverActive = row => row.kind === 'handover' && ['Offered', 'Accepted'].includes(row.status) && Date.parse(row.endAt) > Date.parse(getDemoNow());
