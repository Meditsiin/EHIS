import { documentAccessDefinitions, documentAccessLevel } from './permissions.js';
import { scopePatientValues } from './data-access.js';

const audienceReadable = (note, user) => note?.audience !== 'author-and-named' || Boolean(user?.id && (note.authorId === user.id || note.allowedUserIds?.includes(user.id)));
export const noteReadable = (note, user) => documentAccessLevel(user, note?.kind) !== 'none' && audienceReadable(note, user);

export function checkNoteAudience(input, isClinical) {
  const audience = input.audience ?? 'all-clinical', allowedUserIds = input.allowedUserIds ?? [];
  if (!['all-clinical', 'author-and-named'].includes(audience) || !Array.isArray(allowedUserIds) || allowedUserIds.length > 50 || new Set(allowedUserIds).size !== allowedUserIds.length || allowedUserIds.some(id => !isClinical(id))) throw Error('Choose a note audience and named clinical colleagues.');
  return { audience, allowedUserIds: audience === 'author-and-named' ? allowedUserIds : [] };
}

export function deniedNotes(snapshot, user) {
  return new Set(snapshot.records.flatMap(record => (record.notes || []).filter(note => !noteReadable(note, user)).map(note => note.id)));
}
export function scopeNoteValues(value, user, denied = new Set()) {
  const visit = value => {
    if (Array.isArray(value)) {
      const items = [];
      for (const item of value) {
        const scoped = visit(item);
        if (scoped !== undefined) items.push(scoped);
      }
      return items;
    }
    if (!value || typeof value !== 'object') return value;
    // Work items and other records also have a kind and body; only note-shaped values use note-type policy.
    const isNote = typeof value.body === 'string' && typeof value.title === 'string' && (value.author !== undefined || value.authorId !== undefined || value.authorRole !== undefined);
    if (!audienceReadable(value, user) || (isNote && !noteReadable(value, user)) || denied.has(value.noteId) || denied.has(value.id) || (value.entityType === 'note' && denied.has(value.entityId))) return undefined;
    if (isNote && documentAccessLevel(user, value.kind) !== 'write') value = { ...value, ...('canEdit' in value ? { canEdit: false } : {}), ...('canSign' in value ? { canSign: false } : {}) };
    if (value.entityType === 'search' && value.after?.query) { const { query, ...after } = value.after; value = { ...value, after: { ...after, queryHidden: true } }; }
    const result = { ...value };
    for (const key of Object.keys(result)) {
      const item = visit(result[key]);
      if (item === undefined) delete result[key];
      else result[key] = item;
    }
    return result;
  };
  return scopePatientValues(visit(value), user);
}
export function scopeNotes(snapshot, user, denied = deniedNotes(snapshot, user)) {
  const scoped = !denied.size ? snapshot : { ...snapshot, records: snapshot.records.map(record => ({ ...record, notes: (record.notes || []).filter(note => !denied.has(note.id)), events: (record.events || []).filter(event => !denied.has(event.noteId) && !denied.has(event.id)) })) };
  return scopePatientValues(scoped, user);
}
// Used by FTS/count queries too: no hidden snippets, hits or statistics, without hydrating note bodies.
export const noteAccessParameters = user => ({ audienceUser: user?.id || '', documentKinds: JSON.stringify(Object.keys(documentAccessDefinitions).filter(kind => documentAccessLevel(user, kind) !== 'none')) });
export const noteAudienceSql = (column = 'data') => {
  const kind = `ehr_text(${column},'$.kind')`, known = Object.keys(documentAccessDefinitions).map(kind => `'${kind}'`).join(',');
  return `((CASE WHEN ${kind} IN (${known}) THEN ${kind} ELSE 'clinical' END) IN (SELECT value FROM jsonb_array_elements_text($documentKinds::jsonb)) AND (coalesce(ehr_text(${column},'$.audience'),'all-clinical') <> 'author-and-named' OR ehr_text(${column},'$.authorId')=$audienceUser OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(ehr_text(${column},'$.allowedUserIds')::jsonb) a WHERE a.value=$audienceUser)))`;
};

// Automatic summaries must not widen a private note into a shared document.
export const mayCompileNote = note => note?.audience !== 'author-and-named' && !['Draft', 'Awaiting signature'].includes(note?.status);
