import { allows } from '../ehr/permissions.js';
import { noteReadable, scopeNoteValues } from '../ehr/note-access.js';
import { vitalSigns } from '../ehr/model.js';

// Outside records belong to the sending hospital. Its staff IDs, document IDs and record
// references have no local authority. Never resolve a reference against a local chart.
export function reviewRows(user, rows, { clinical = false } = {}) {
  const denied = new Map();
  for (const { origin, table, key, data } of rows) {
    if (table !== 'notes' || (data?.audience !== 'author-and-named' && noteReadable(data, user))) continue;
    if (!denied.has(origin)) denied.set(origin, new Set());
    denied.get(origin).add(key[0]);
    if (data?.id) denied.get(origin).add(data.id);
  }
  const visible = [];
  for (const { origin, table, key, data } of rows) {
    if (!data || denied.get(origin)?.has(key[0]) && table === 'notes') continue;
    if (table === 'discharge_documents' && data.status === 'Draft' && !allows(user, 'writeSummary')) continue;
    const scoped = scopeNoteValues(data, user, denied.get(origin));
    if (!scoped) continue;
    visible.push({ origin, table, key, data: clinical ? summary(table, scoped) : scoped });
  }
  return visible;
}

// The read-only review screen needs source references and dates for every record, plus
// selected clinical fields. Keep contact details, account identifiers and attachments out.
function summary(table, data) {
  const fields = ['time', 'at', 'createdAt', 'recordedAt', 'start', 'status'];
  if (table === 'notes') fields.push('title', 'body');
  if (table === 'diagnoses') fields.push('code', 'label');
  if (table === 'encounters') fields.push('label');
  if (table === 'orders' || table === 'service_orders' || table === 'imaging_orders') fields.push('label');
  const view = Object.fromEntries(fields.filter(key => typeof data[key] === 'string').map(key => [key, data[key]]));
  if (table === 'vitals') {
    view.values = Object.fromEntries(vitalSigns.filter(({ id }) => Number.isFinite(data.values?.[id])).map(({ id }) => [id, data.values[id]]));
  }
  return view;
}
