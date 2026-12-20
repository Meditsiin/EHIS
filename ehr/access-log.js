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
import { canDocumentTheatre, canRequestSurgery, isAnaesthetist, needsAnaesthetist, openStatuses } from './or-icu.js';
import { isRadiographer, releasesRecords, roleLabels } from './permissions.js';
import { getDemoNow } from './model.js';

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
// SIM17: the legal basis of a release of information (records office), logged with the recipient and the documents released.
export const releaseBases = ['Police request', 'Court order', 'Court application', 'Patient consent', 'Other'];
export const accessReasons = { treatment: 'Treatment of this patient', consultation: 'Consultation', medication: 'Medication review', infection: 'Infection control', emergency: 'Emergency', release: 'Release of information', other: 'Other' };
// Repeat openings of the same chart by the same person within this window are one log entry.
export const accessWindowMs = 15 * 60 * 1000;
export function accessGrantExpiry(durationHours, now = Date.now()) {
  if (!Number.isFinite(durationHours) || durationHours <= 0 || durationHours > 168) return null;
  const expiresAt = now + durationHours * 3600000;
  return expiresAt > now && Number.isFinite(new Date(expiresAt).getTime()) ? expiresAt : null;
}

// An imaging order not sent elsewhere waits in radiology's queue until radiology cancels it.
const queuedImaging = (record, context) => context.imagingOrders?.some(order => order.patientId === record.patient.id && !order.destinationId && order.status === 'ordered' && !context.staffUpdates?.some(update => update.role === 'radiology' && update.patientId === order.patientId && update.id === `event:${order.patientId}:imaging-${order.id}` && update.status === 'Cancelled'));
// SIM16 (owner decision 8): a radiographer's open imaging work: scheduled (timed or waiting for a time) or in progress, or performed
// in the last 24 hours. Imaging orders stay 'ordered' after the report, so the work items decide.
export const openImagingWork = (record, context, now = getDemoNow()) =>
  getStaffItems({ role: 'radiology', records: [record], staffUpdates: context.staffUpdates || [] }).some(item => ['Scheduled', 'In progress'].includes(item.status)
    || (item.status === 'Performed' && Date.parse(now) - Date.parse(item.statusAt || item.time) < 86400000));

// Clinical relationships grant individual chart access independently of ward access.
export function needsAccessReason(user, record, context) {
  // A radiographer reads only charts with open imaging work; no other relationship or reason opens one (server chartRules).
  if (isRadiographer(user)) return !openImagingWork(record, context);
  // The records office reads a chart while its emergency involuntary treatment awaits the court notice or ruling (logged).
  if (releasesRecords(user) && record.specialties?.some(item => item.kind === 'involuntary' && item.status === 'Active' && !item.extension && item.values?.basis !== 'Court order')) return false;
  // Owner decision (SIM17): the infection control nurse works hospital-wide, not on a ward; she reads every patient now in hospital (logged).
  if (user?.specialty === 'Infection control' && ['Inpatient', 'Emergency'].includes(record.patient.location?.setting)) return false;
  // ED assignments belong to the visit, including consultants from another unit.
  if (user?.id && record.emergency?.some(visit => visit.doctorId === user.id &&
    record.encounters?.some(encounter => encounter.id === visit.encounterId && encounter.type === 'Emergency' && encounter.status === 'Active'))) return false;
  const handovers = Array.isArray(context.teamwork) ? context.teamwork : context.teamwork?.handovers || [];
  const messages = Array.isArray(context.teamwork) ? context.teamwork : context.teamwork?.messages || [];
  if (messages.some(row => row.kind === 'message' && row.patientId === record.patient.id && escalatedTo(row, user))) return false;
  // SIM17: an urgent patient message (e.g. Call trauma team) opens the chart to each recipient for 24 hours.
  if (user?.id && messages.some(row => row.kind === 'message' && row.urgent && row.patientId === record.patient.id && row.recipientId === user.id && Date.parse(getDemoNow()) - Date.parse(row.at) < 86400000)) return false;
  if (context.tasks?.some(task => task.patientId === record.patient.id && escalatedTo(task, user))) return false;
  if (handovers.some(row => row.recipientId === user?.id && handoverActive(row) && row.items.some(item => item.patientId === record.patient.id))) return false;
  // SIM16: an open alert-organism work item (infection control, infectious diseases) is assigned by the laboratory result, not a colleague.
  if (context.tasks?.some(task => task.patientId === record.patient.id && task.assignedTo === user?.id && (task.assignedById || task.id.startsWith('TASK-ALERT-')) && task.status === 'open')) return false;
  if (bookedWithToday(user, record.patient.id, context.outpatient?.appointments)) return false;
  // Access follows the named team on the active case. A free-text name is never an assignment.
  if (user?.id && context.orIcu?.operations?.some(op => {
    if (op.patientId !== record.patient.id) return false;
    const pending = openStatuses.includes(op.status);
    if (op.nurseId === user.id && user.role === 'nurse' && canDocumentTheatre(user) && (pending || op.status === 'In progress')) return true;
    if ((op.surgeonId === user.id || op.assistantIds?.includes(user.id)) && canRequestSurgery(user) && (pending || op.status === 'In progress')) return true;
    // SIM17: the case's anaesthetist until the anaesthesia case is completed (an emergency assessment written after the operation),
    // at most 24 hours after the operation was completed.
    if (op.anaesthetistId === user.id && canRequestSurgery(user) && op.status !== 'Cancelled' && !op.anaesthesia?.completedAt
      && !(op.status === 'Completed' && !(Date.parse(getDemoNow()) - Date.parse(op.completedAt) < 86400000))) return true;
    return pending && isAnaesthetist(user) && needsAnaesthetist(op);
  })) return false;
  // An open consultation request addressed to the user is the reason for opening the chart.
  if (user?.id && context.referrals?.some(item => item.patientId === record.patient.id && ['Requested', 'Accepted'].includes(item.status) && (isReferralRecipient(item,user) || isAllocator(item,user) || isSupervisor(item,user) || item.routing?.handoverTo === user.id))) return false;
  if (careTeamFor(record.patient.id, context).some(person => person.id === user?.id)) return false;
  if ((user?.baseRoles || [user?.role]).includes('radiologist')) {
    if (queuedImaging(record, context)) return false;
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
  roomHistory: 'Reviewed room assignments for infection control',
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
  released: 'Released (release of information)',
  told: 'Information given verbally',
  notice: 'Notice of involuntary treatment sent',
  portal: 'Viewed by a parent in the patient portal',
};
// A refused police request is audited under the same action as a release.
// An absent scope on an older event does not establish a refusal.
export const releaseDeclined = after => after?.basis === 'Police request' && Array.isArray(after.scope) && !after.scope.length && !!after.decision;
export const accessActionLabel = (action, basis, declined = false) => {
  const key = String(action || '').replace(/^(chart|record)\./, '');
  if (key === 'released' && declined) return t('Document release declined');
  if (key === 'told' && basis === 'Declined') return t('Verbal disclosure declined');
  return Object.hasOwn(accessLabels, key) ? t(accessLabels[key]) : key;
};

export const documentCountText = count => count === 1 ? t('1 document') : t('{count} documents', { count });
export const accessReasonText = (after, stamp) => after?.recipientId ? t('Temporary access for {name} until {time}: {reason}', { name: after.recipientName, time: stamp(after.expiresAt), reason: after.detail || t(accessReasons[after.reason]) }) : after?.disclosure ? [accessActionLabel(after.disclosure, after.basis, releaseDeclined(after)), after.feature === 'Hospital stay certificate' ? t('Hospital stay certificate') : after.feature, after.recipient, after.basis && after.basis !== 'Declined' && t(after.basis), after.scope?.length && documentCountText(after.scope.length), after.decision, after.reason ? after.detail || t(accessReasons[after.reason]) : after.detail].filter(Boolean).join(' · ')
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

export function accessTimeCell(time, occurredAt, stamp) {
  const logged = stamp(time);
  if (!occurredAt) return h(logged);
  const occurred = stamp(occurredAt);
  if (occurred === logged) return h(logged);
  return `${h(t('Occurred {time}', { time: occurred }))}<br/><span class="small muted">${h(t('Logged {time}', { time: logged }))}</span>`;
}

export function accessLogTable(entries, stamp, more) {
  if (!entries.length) return `<p class="empty">${h(t('No one has opened this chart yet.'))}</p>`;
  const role = entry => t(roleLabels[entry.role] || entry.role);
  return `<div class="table-scroll"><table><thead><tr><th>${h(t('Time'))}</th><th>${h(t('Person'))}</th><th>${h(t('Role'))}</th><th>${h(t('Reason'))}</th></tr></thead><tbody>${entries.map(entry => `<tr><td>${accessTimeCell(entry.time, entry.after?.occurredAt, stamp)}</td><td>${h(entry.userName)}</td><td>${h(role(entry))}</td><td>${h(accessReasonText(entry.after, stamp))}</td></tr>`).join('')}</tbody></table></div>${more ? `<p class="small muted">${h(t('Showing the latest {count} openings. The administration audit log lists all of them.', { count: entries.length }))}</p>` : ''}`;
}
