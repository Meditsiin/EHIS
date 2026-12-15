import { activeEncounter } from '../ehr/adt.js';
import { canPrescribe, staff } from '../ehr/care-teams.js';

// Freeze the recipient and deadline at creation, as for critical lab results.
export function escalationFor(record, recipientId, start, settings, people = staff) {
  const responsibleId = record && (activeEncounter(record, 'Inpatient') || activeEncounter(record))?.responsibleUserId;
  const doctor = [responsibleId, settings.criticalResultDoctor, 'demo-siim']
    .filter(id => id && id !== recipientId)
    .map(id => people.find(person => person.id === id && !person.disabled && canPrescribe(person))).find(Boolean);
  if (!doctor) return null;
  const dueAt = new Date(Date.parse(start) + (settings.criticalResultMinutes || 30) * 60000).toISOString();
  return { dueAt, userId: doctor.id, userName: doctor.name };
}
