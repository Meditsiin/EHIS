import { fieldAccessLevel } from './permissions.js';

const contactFields = ['address', 'phone', 'email', 'nextOfKin'];
const patientFields = ['personalCode', 'bloodType', 'weightKg', 'allergies', 'conditions'];

export const hasRestrictedDataAccess = user => [user?.fieldAccess, user?.documentAccess].some(policy => Object.values(policy || {}).includes('none'));

// Apply the same structured-field policy to charts, revisions and JSON exports.
// Free text is governed by its document's access, rather than guessed text redaction.
export function scopePatientValues(value, user) {
  const hidden = new Set([...patientFields, ...contactFields.map(key => `contact.${key}`)].filter(key => fieldAccessLevel(user, key) === 'none'));
  if (hidden.has('contact.address')) hidden.add('contact.addressDetails');
  const restrictedRaw = hasRestrictedDataAccess(user);
  if (!hidden.size && !restrictedRaw) return value;
  const contact = value => value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).filter(([key]) => !hidden.has(`contact.${key}`))) : value;
  const visit = value => {
    if (Array.isArray(value)) return value.map(visit).filter(item => item !== undefined);
    if (!value || typeof value !== 'object') return value;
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
