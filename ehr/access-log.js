import { t } from './i18n.js';
import { careTeamFor } from './care-teams.js';
import { canReadWardPatient } from './wards.js';
import { getStaffItems, bloodBankWork } from './staff.js';
import { bookedWithToday } from './outpatient.js';
import { h, errorBox } from './views.js';
import { handoverActive, escalatedTo } from './teamwork.js';
import { activeEncounter } from './adt.js';
import { isAllocator, isSupervisor } from './consultation-coverage.js';
import { isReferralRecipient } from './referrals.js';
import { canRequestSurgery, isAnaesthetist, needsAnaesthetist, openStatuses } from './or-icu.js';

// Restricted directory entries contain no clinical rows. Restore fresh empty
// arrays per record so mutations in one chart never affect another.
export function expandDirectory(data) {
  if (!data?.restrictedLists) return data;
  for (const record of data.records) {
    if (record.restricted) for (const key of data.restrictedLists) record[key] = [];
  }
  delete data.restrictedLists;
  return data;
}

// Chart access log (W5), shared by the browser and the API.
export const accessReasons = { treatment: 'Treatment of this patient', consultation: 'Consultation', medication: 'Medication review', infection: 'Infection control', emergency: 'Emergency', other: 'Other' };
// Repeat openings of the same chart by the same person within this window are one log entry.
export const accessWindowMs = 15 * 60 * 1000;
export function accessGrantExpiry(durationHours, now = Date.now()) {
  if (!Number.isFinite(durationHours) || durationHours <= 0 || durationHours > 168) return null;
  const expiresAt = now + durationHours * 3600000;
  return expiresAt > now && Number.isFinite(new Date(expiresAt).getTime()) ? expiresAt : null;
}

// Clinical relationships grant individual chart access independently of ward access.
export function needsAccessReason(user, record, context) {
  // ED assignments belong to the visit, including consultants from another unit.
  if (user?.id && record.emergency?.some(visit => visit.doctorId === user.id &&
    record.encounters?.some(encounter => encounter.id === visit.encounterId && encounter.type === 'Emergency' && encounter.status === 'Active'))) return false;
  const handovers = Array.isArray(context.teamwork) ? context.teamwork : context.teamwork?.handovers || [];
  const messages = Array.isArray(context.teamwork) ? context.teamwork : context.teamwork?.messages || [];
  if (messages.some(row => row.kind === 'message' && row.patientId === record.patient.id && escalatedTo(row, user))) return false;
  if (context.tasks?.some(task => task.patientId === record.patient.id && escalatedTo(task, user))) return false;
  if (handovers.some(row => row.recipientId === user?.id && handoverActive(row) && row.items.some(item => item.patientId === record.patient.id))) return false;
  if (context.tasks?.some(task => task.patientId === record.patient.id && task.assignedTo === user?.id && task.assignedById && task.status === 'open')) return false;
  if (bookedWithToday(user, record.patient.id, context.outpatient?.appointments)) return false;
  // Open cases give the named surgeon and pre-assessing anaesthetists access to this chart only.
  if (user?.id && context.orIcu?.operations?.some(op => {
    if (op.patientId !== record.patient.id) return false;
    const pending = openStatuses.includes(op.status);
    if (op.surgeonId === user.id && canRequestSurgery(user) && (pending || op.status === 'In progress')) return true;
    return pending && isAnaesthetist(user) && needsAnaesthetist(op);
  })) return false;
  // An open consultation request addressed to the user is the reason for opening the chart.
  if (user?.id && context.referrals?.some(item => item.patientId === record.patient.id && ['Requested', 'Accepted'].includes(item.status) && (isReferralRecipient(item,user) || isAllocator(item,user) || isSupervisor(item,user) || item.routing?.handoverTo === user.id))) return false;
  if (careTeamFor(record.patient.id, context).some(person => person.id === user?.id)) return false;
  if ((user?.baseRoles || [user?.role]).includes('radiologist')) {
    if (context.imagingOrders?.some(order => order.patientId === record.patient.id && !order.destinationId && order.status === 'ordered' && !context.staffUpdates?.some(update => update.role === 'radiology' && update.patientId === order.patientId && update.id === `event:${order.patientId}:imaging-${order.id}` && update.status === 'Cancelled'))) return false;
    if (getStaffItems({ role: 'radiology', records: [record], staffUpdates: context.staffUpdates || [] }).some(item => item.status !== 'Cancelled')) return false;
  }
  if ((user?.baseRoles || [user?.role]).includes('laboratory')) {
    if (user.role === 'laboratory' && record.bloodOrders?.some(bloodBankWork)) return false;
    if (getStaffItems({ role: 'laboratory', records: [record], orders: context.orders || [], staffUpdates: context.staffUpdates || [] }).some(item => item.status !== 'Cancelled')) return false;
  }
  return !canReadWardPatient(user, record);
}
// The patient's current hospital stay: a reason given for opening the chart lasts until this stay ends.
export const stayIdOf = record => activeEncounter(record, 'Inpatient')?.id || (record.patient.location?.setting === 'Inpatient' ? record.patient.encounterId || 'current' : null);

const accessLabels = {
  workspace: 'Chart delivered to staff workspace',
  history: 'Viewed chart history',
  fhir: 'Read via FHIR',
  cda: 'Downloaded CDA document',
  hl7: 'Downloaded HL7 message',
  interface: 'Viewed interface message',
  attachment: 'Downloaded attachment',
  research: 'Used for research',
  downtime: 'Included in downtime snapshot',
  opened: 'Opened chart',
  accessGranted: 'Temporary access granted.',
  ai: 'Sent to the AI assistant',
  printed: 'Printed',
  shared: 'Shared with another hospital',
  outside: 'Reviewed records from other hospitals',
  careStarted: 'Started care without an earlier care relationship',
  exported: 'Exported',
  portal: 'Viewed by a parent in the patient portal',
};
export const accessActionLabel = action => {
  const key = String(action || '').replace(/^(chart|record)\./, '');
  return Object.hasOwn(accessLabels, key) ? t(accessLabels[key]) : key;
};

export const accessReasonText = (after, stamp) => after?.recipientId ? t('Temporary access for {name} until {time}: {reason}', { name: after.recipientName, time: stamp(after.expiresAt), reason: after.detail || t(accessReasons[after.reason]) }) : after?.disclosure ? [accessActionLabel(after.disclosure), after.feature, after.recipient, after.reason && (after.detail || t(accessReasons[after.reason]))].filter(Boolean).join(' · ')
  : after?.reason ? [t(accessReasons[after.reason] || after.reason), after.detail].filter(Boolean).join(' · ') : t(after?.granted ? 'Reason given earlier' : after?.treated ? 'Earlier treatment' : 'Care team or ward');

// `place` (the bed) stands in for the name when the chart is opened from a bed that shows no patient.
export function accessReasonForm(patient, place = null) {
  return `<form id="access-form" class="note-form" data-for="${h(patient.id)}"><p class="small"><strong>${h(place || patient.name)}</strong>${place ? '' : ` · ${h(patient.id)}`}</p>
    <p class="small muted">${h(t('You are not on this patient’s care team or ward. Give a reason for opening the chart; it is recorded in the access log.'))} ${h(t('While the patient is in hospital, you are not asked again until the end of this stay.'))}</p>
    <fieldset><legend>${h(t('Reason for access'))}</legend><div class="choice-list">${Object.entries(accessReasons).map(([id, label]) => `<label><input type="radio" name="access-reason" value="${id}" required/><span>${h(t(label))}</span></label>`).join('')}</div></fieldset>
    <label class="field">${h(t('Details'))}<input id="access-detail" maxlength="200" aria-label="${h(t('Details'))}"/></label>
    ${errorBox('access-error')}</form>`;
}

// Returns the reason to send, or null after showing what is missing.
export function readAccessReason(form) {
  const kind = form.querySelector('input[name="access-reason"]:checked')?.value, detail = form.querySelector('#access-detail').value.trim();
  const error = !kind ? 'Choose a reason for access.' : kind === 'other' && !detail ? 'Describe the reason for access.' : '';
  const notice = form.querySelector('#access-error');
  notice.textContent = t(error);
  notice.hidden = !error;
  return error ? null : { kind, ...(detail ? { text: detail } : {}) };
}

export function accessLogTable(entries, stamp, more) {
  if (!entries.length) return `<p class="empty">${h(t('No one has opened this chart yet.'))}</p>`;
  const role = entry => t(({ doctor: 'Doctor', nurse: 'Nurse', resident: 'Resident', student: 'Student', physiotherapist: 'Physiotherapist', laboratory: 'Laboratory staff', radiologist: 'Radiologist' })[entry.role] || entry.role);
  return `<div class="table-scroll"><table><thead><tr><th>${h(t('Time'))}</th><th>${h(t('Person'))}</th><th>${h(t('Role'))}</th><th>${h(t('Reason'))}</th></tr></thead><tbody>${entries.map(entry => `<tr><td>${stamp(entry.time)}</td><td>${h(entry.userName)}</td><td>${h(role(entry))}</td><td>${h(accessReasonText(entry.after, stamp))}</td></tr>`).join('')}</tbody></table></div>${more ? `<p class="small muted">${h(t('Showing the latest {count} openings. The administration audit log lists all of them.', { count: entries.length }))}</p>` : ''}`;
}
