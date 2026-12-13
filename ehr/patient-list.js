import { patientIdsOf } from './care-teams.js';
import { departments } from './wards.js';
import { bookedTodayFor } from './outpatient.js';
import { isReferralRecipient } from './referrals.js';

export const localDischargeSummary = (record, encounter) => (record.dischargeDocuments || []).find(item => !item.external && item.kind === 'epicrisis' && item.encounterId === encounter.id);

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
    return record.encounters.filter(encounter => {
      if (encounter.type !== 'Inpatient' || encounter.status !== 'Completed' || !encounter.end) return false;
      if (status !== 'unfinished') return true;
      const summary = localDischargeSummary(record, encounter);
      // Imported completed stays without local documentation do not create an unfinished backlog.
      return !record.restricted && Boolean(encounter.dischargedBy || summary) && summary?.status !== 'Signed';
    }).map(encounter => ({ record, encounter }));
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
