import { documentAccessLevel, fieldAccessLevel, isCareAssistant, releasesRecords } from './permissions.js';
import { permittedEnd } from './specialties.js';

const contactFields = ['address', 'phone', 'email', 'nextOfKin'];
const patientFields = ['personalCode', 'bloodType', 'weightKg', 'allergies', 'conditions'];

export const hasRestrictedDataAccess = user => [user?.fieldAccess, user?.documentAccess].some(policy => Object.values(policy || {}).includes('none'));

const pick = (row, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]]));
const specialtyMetadata = ['id', 'kind', 'patientId', 'encounterId', 'status', 'version', 'createdAt', 'author', 'authorId', 'updatedAt', 'endedAt'];
const observationFields = ['start', 'method', 'orderedById', 'observationLevel', 'observationMinutes', 'nurseId', 'reason'];
const courtFields = ['start', 'basis', 'grounds', 'patientInformedAt', 'representative', 'courtId', 'courtUntil'];
const psychiatryKinds = new Set(['safetyPlan', 'involuntary', 'leave', 'observation', 'restraint']);

// Keep bedside precautions and timed checks usable without releasing the formulation,
// family details, notices, review narratives or post-restraint discussion.
function specialtyScope(user) {
  const sitter = isCareAssistant(user), office = !sitter && releasesRecords(user);
  const psychiatry = documentAccessLevel(user, 'psychiatry') === 'none';
  const social = documentAccessLevel(user, 'social-work') === 'none';
  const limited = kind => (social && kind === 'childProtection') || (psychiatry && psychiatryKinds.has(kind));
  const deniedTask = item => psychiatry && (item.specialtySafetyPlanId ||
    // Older generated tasks predate the source ID. Their fixed label survives reassignment.
    (item.assignedTo && item.dueAt && item.label === 'Review safety plan') ||
    (item.specialtyObservationId && (!sitter || item.status === 'Cancelled')));
  return item => {
    if (deniedTask(item)) return undefined;
    if (item.entityType === 'task' && [item.before, item.after].some(row => row && (deniedTask(row) || (psychiatry && row.specialtyObservationId)))) return undefined;
    if (item.entityType === 'specialty' && [item.before, item.after].some(row => limited(row?.kind))) return undefined;
    if (item.specialtyId && limited(item.specialtyKind)) return undefined;
    if (Array.isArray(item.specialties) && Array.isArray(item.events)) {
      const hidden = new Set(item.specialties.filter(row => limited(row.kind)).map(row => row.id));
      if (hidden.size) return { ...item, events: item.events.filter(event => !hidden.has(event.specialtyId)) };
    }
    if (!limited(item.kind) || !item.values) return item;
    const summary = { ...pick(item, specialtyMetadata), entries: [], messages: [] };
    const entries = keys => (item.entries || []).map(entry => pick(entry, keys));
    if (office && item.kind === 'involuntary') {
      // Match the court extract, including examiner identities but no assessment text.
      return { ...summary, ...pick(item, ['patient', 'permittedUntil', 'restraints']),
        ...(item.extension ? { extension: pick(item.extension, ['until']) } : {}),
        values: pick(item.values, courtFields), entries: entries(['time', 'examinerId', 'by']),
        messages: item.messages?.filter(message => message.key === 'courtNotice') };
    }
    if (office && item.kind === 'restraint') return { ...summary, values: pick(item.values, ['start', 'method']) };
    if (!sitter || !['Active', 'Did not return'].includes(item.status)) return undefined;
    if (item.kind === 'safetyPlan') return { ...summary, values: pick(item.values, ['time', 'risks', 'riskLevel', 'meansSafety']), entries: entries(['time', 'riskLevel']) };
    if (item.kind === 'leave') return { ...summary, values: pick(item.values, ['type', 'from', 'until', 'conditions']), entries: entries(['time', 'event']) };
    // A 1:1 sitter needs to know the patient is detained and until when, never the grounds or the basis.
    if (item.kind === 'involuntary') return { ...summary, values: pick(item.values, ['start']), permittedUntil: item.permittedUntil || permittedEnd(item) };
    if (item.kind === 'restraint' || item.kind === 'observation') return { ...summary, taskIds: item.taskIds,
      values: pick(item.values, observationFields), entries: entries(['time', 'checks', 'observation', 'by', 'byId', 'corrected']) };
    return undefined;
  };
}

// Apply the same structured-field policy to charts, revisions and JSON exports.
// Free text is governed by its document's access, rather than guessed text redaction.
export function scopePatientValues(value, user) {
  const hidden = new Set([...patientFields, ...contactFields.map(key => `contact.${key}`)].filter(key => fieldAccessLevel(user, key) === 'none'));
  if (hidden.has('contact.address')) hidden.add('contact.addressDetails');
  const restrictedRaw = hasRestrictedDataAccess(user);
  if (!hidden.size && !restrictedRaw) return value;
  const scopeSpecialty = specialtyScope(user);
  const contact = value => value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).filter(([key]) => !hidden.has(`contact.${key}`))) : value;
  const visit = value => {
    if (Array.isArray(value)) return value.map(visit).filter(item => item !== undefined);
    if (!value || typeof value !== 'object') return value;
    value = scopeSpecialty(value);
    if (!value) return undefined;
    if (hidden.has(value.entityType) || (value.entityType === 'allergyDetails' && hidden.has('allergies'))) return undefined;
    if (value.entityType === 'contact' && contactFields.every(key => hidden.has(`contact.${key}`))) return undefined;
    const rawMessage = restrictedRaw && 'request' in value && ('exchange' in value || 'system' in value);
    return Object.fromEntries(Object.entries(value).map(([key, item]) => {
      if (hidden.has('weightKg')) {
        if (key === 'weight' || (value.kind === 'weight' && key === 'value')) return [key, undefined];
        if (key === 'detail' && (value.values?.weight !== undefined || value.measurement?.kind === 'weight')) return [key, undefined];
      }
      if (rawMessage && ['request', 'response', 'input', 'envelope'].includes(key)) return [key, undefined];
      if (['fieldAccess', 'documentAccess'].includes(key)) return [key, item];
      if (hidden.has(key) || (key === 'allergyDetails' && hidden.has('allergies'))) return [key, Array.isArray(item) ? [] : null];
      if (key === 'contact' || (value.entityType === 'contact' && ['before', 'after', 'value'].includes(key))) return [key, contact(item)];
      return [key, visit(item)];
    }).filter(([, item]) => item !== undefined));
  };
  return visit(value);
}
