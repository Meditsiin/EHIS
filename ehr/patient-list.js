import { patientIdsOf } from './care-teams.js';
import { departments } from './wards.js';
import { bookedTodayFor } from './outpatient.js';
import { isReferralRecipient } from './referrals.js';

// Use the same order and summary rules for the first row and subsequent pages.
export function hospitalStays(record, status = 'discharged') {
  if (record.restricted) return [];
  const summaries = new Map((record.dischargeDocuments || [])
    .filter(item => !item.external && item.kind === 'epicrisis')
    .map(item => [item.encounterId, item.status]));
  // An existing workspace may still carry older stay references from before paging.
  const visits = record.deferredStays ? record.encounters.concat(record.deferredStays) : record.encounters;
  return visits.filter(item => item.type === 'Inpatient' && item.status === 'Completed' && item.end)
    .map(({ id, start, end, location, dischargedBy }) => ({
      id, start, end, location, summaryStatus: summaries.get(id) || (dischargedBy ? 'Not started' : 'Not recorded'),
    }))
    // Imported stays without local documentation do not create an unfinished backlog.
    .filter(item => status !== 'unfinished' || !['Signed', 'Not recorded'].includes(item.summaryStatus))
    .sort((a, b) => Date.parse(b.end) - Date.parse(a.end));
}

export function stayPreview(record, status = 'discharged') {
  if (record.restricted) return null;
  if (record.stayPreviews) return record.stayPreviews[status];
  const stays = hospitalStays(record, status);
  return stays.length ? { encounter: stays[0], count: stays.length } : null;
}

export function lastDischarge(record) {
  if (record.restricted || record.patient.location?.setting === 'Inpatient' ||
      record.encounters.some(item => item.type === 'Inpatient' && item.status === 'Active')) return null;
  return stayPreview(record)?.encounter.end || null;
}

// The unit a patient is in (a ward or the emergency department), by its label on the patient's location.
export const patientWardId = patient => departments.flatMap(department => department.wards).find(ward => ward.label === patient.location?.ward)?.id || null;

// Directory membership never grants access to the clinical chart.
// My patients: care team, plus (for oneself, `user`) today's clinic bookings and open consultation requests to me.
// My ward: patients now on the person's unit (`wardId`), so ward and on-call staff see the patients they cover.
export function patientListRows(records, { scope = 'mine', status = 'all', staffId, user = null, wardId = null }, context) {
  const own = user?.id === staffId ? user : null;
  const personal = scope === 'mine' || scope === 'colleague';
  const current = new Set(personal ? patientIdsOf(staffId, context) : []);
  if (personal && own) {
    for (const item of context.outpatient?.appointments || []) {
      if (item.patientId && bookedTodayFor(own, item)) current.add(item.patientId);
    }
    for (const item of context.referrals || []) {
      if (['Requested', 'Accepted'].includes(item.status) && isReferralRecipient(item, own)) current.add(item.patientId);
    }
  }
  const teamPatients = new Set();
  if (scope === 'team') {
    const teams = new Set(context.teams.filter(team => team.memberIds.includes(staffId)).map(team => team.id));
    for (const item of context.assignments) if (item.teamIds.some(id => teams.has(id))) teamPatients.add(item.patientId);
  }
  const discharged = status === 'discharged' || status === 'unfinished';
  return records.flatMap(record => {
    const previous = (record.previousCareUserIds || []).includes(staffId);
    const eligible = scope === 'all' || (scope === 'team' ? teamPatients.has(record.patient.id) : scope === 'ward' ? Boolean(wardId) && patientWardId(record.patient) === wardId : scope === 'previous' ? previous : current.has(record.patient.id) || discharged && previous);
    if (!eligible) return [];
    if (!discharged) return status !== 'current' || record.encounters.some(item => ['Active', 'Scheduled', 'Planned'].includes(item.status)) ? [{ record }] : [];
    const preview = stayPreview(record, status);
    return preview ? [{ record, ...preview }] : [];
  }).sort((a, b) => discharged ? Date.parse(b.encounter.end) - Date.parse(a.encounter.end) : 0);
}

// The list a person starts on: their own patients, else their unit's, else their teams' — never an empty list when the unit has patients.
export function defaultPatientScope(records, user, context) {
  if (user?.preferences?.patientScope) return user.preferences.patientScope;
  const any = scope => patientListRows(records, { scope, status: 'current', staffId: user?.id, user, wardId: user?.wardId }, context).length > 0;
  return ['mine', 'ward', 'team'].find(any) || 'mine';
}

// Patients on a list that the person has not opened since they joined it. `seen` is what they had seen of the list
// (undefined the first time: everything already there counts as seen); it keeps only ids still on the list, so a
// patient who leaves and comes back is new again.
export function unseenPatients(listIds, seen, openId = null) {
  if (!seen) return { unseen: [], seen: listIds };
  const current = new Set(listIds), opened = new Set([...seen, openId]);
  return { unseen: listIds.filter(id => !opened.has(id)), seen: [...opened].filter(id => current.has(id)) };
}
