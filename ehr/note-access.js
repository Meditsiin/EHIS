import { documentAccessDefinitions, documentAccessLevel } from './permissions.js';
import { scopePatientValues } from './data-access.js';
import { staff } from './care-teams.js';

const audienceReadable = (note, user) => note?.audience !== 'author-and-named' || Boolean(user?.id && (note.authorId === user.id || note.allowedUserIds?.includes(user.id)));
// A general consultation can carry the answer to a restricted specialty request.
const serviceKinds = ['psychiatry', 'psychology', 'addiction-counselling', 'social-work'];
export const consultationServices = referral => [referral, ...(referral?.forwards || []).map(step => step.from)]
  .filter(target => target?.targetType === 'specialty' && serviceKinds.includes(target.targetId)).map(target => target.targetId);
// Older general entries have no sourceServices. Use the original author ID from
// the fixed staff directory, never a display name, current signer or patient ward.
const psychiatryAuthors = new Set(staff.filter(person => person.specialty === 'Psychiatry' && ['doctor', 'resident'].includes(person.role)).map(person => person.id));
// A psychiatrist can use standard physician forms for the same assessment.
// Explicit patient instructions retain their separate patient delivery workflow.
const generalKinds = ['clinical', 'consultation', 'medical-history', 'admission', 'outpatient', 'emergency',
  'day-care', 'telephone-advice', 'capacity', 'procedure', 'medication-review', 'trauma', 'fast'];
export const isPsychiatryNarrative = kind => generalKinds.includes(kind);
export const noteServices = note => {
  const services = new Set(note?.sourceServices);
  if (serviceKinds.includes(note?.kind)) services.add(note.kind);
  if (isPsychiatryNarrative(note?.kind) && psychiatryAuthors.has(note.authorId)) services.add('psychiatry');
  return [...services];
};
export const noteReadable = (note, user) => documentAccessLevel(user, note?.kind) !== 'none'
  && noteServices(note).every(kind => documentAccessLevel(user, kind) !== 'none') && audienceReadable(note, user);

// Resolve the original specialty without rewriting historical signed documents.
// Propagate its policy through copied entries and addenda, including legacy answers
// linked only from the referral. Process each service once per note, even in a cycle.
export function withConsultationPolicy(notes, referrals = []) {
  const policies = new Map(), pending = new Map(), children = new Map(), queue = [];
  const add = (id, kind) => {
    if (!id || !serviceKinds.includes(kind) || policies.get(id)?.has(kind)) return;
    if (!policies.has(id)) policies.set(id, new Set());
    policies.get(id).add(kind);
    queue.push([id, kind]);
  };
  for (const referral of referrals) {
    const services = consultationServices(referral);
    for (const service of services) add(referral.noteId, service);
    if (services.length) pending.set(referral.id, services);
  }
  for (const note of notes) {
    for (const kind of noteServices(note)) add(note.id, kind);
    for (const kind of pending.get(note.pendingReferralId) || []) add(note.id, kind);
    for (const parent of [note.addendumTo, note.copiedFrom?.id]) {
      if (!parent) continue;
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(note.id);
    }
  }
  for (const [id, service] of queue) for (const child of children.get(id) || []) add(child, service);
  return notes.map(note => {
    const services = policies.get(note.id);
    if (!services || (services.size === 1 && services.has(note.kind))) return note;
    return { ...note, sourceServices: [...services] };
  });
}

export function checkNoteAudience(input, isClinical) {
  const audience = input.audience ?? 'all-clinical', allowedUserIds = input.allowedUserIds ?? [];
  if (!['all-clinical', 'author-and-named'].includes(audience) || !Array.isArray(allowedUserIds) || allowedUserIds.length > 50 || new Set(allowedUserIds).size !== allowedUserIds.length || allowedUserIds.some(id => !isClinical(id))) throw Error('Choose a note audience and named clinical colleagues.');
  return { audience, allowedUserIds: audience === 'author-and-named' ? allowedUserIds : [] };
}

export function deniedNotes(snapshot, user) {
  const denied = new Set();
  // Older signed answers and separately linked notes are identified by the referral.
  for (const referral of snapshot.referrals || []) {
    if (!consultationServices(referral).some(kind => documentAccessLevel(user, kind) === 'none')) continue;
    denied.add(referral.id);
    if (referral.noteId) denied.add(referral.noteId);
  }
  for (const record of snapshot.records) {
    for (const note of withConsultationPolicy(record.notes || [], snapshot.referrals)) if (!noteReadable(note, user) || denied.has(note.pendingReferralId)) denied.add(note.id);
    for (const note of record.notes || []) if (denied.has(note.addendumTo)) denied.add(note.id);
  }
  return denied;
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
    if (!audienceReadable(value, user) || (isNote && !noteReadable(value, user)) || denied.has(value.noteId) || denied.has(value.id) || denied.has(value.referralId)
      || denied.has(value.addendumTo) || denied.has(value.pendingReferralId) || denied.has(value.entityId)) return undefined;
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
  const scoped = !denied.size ? snapshot : { ...snapshot,
    ...(snapshot.referrals ? { referrals: snapshot.referrals.filter(item => !denied.has(item.id)) } : {}),
    records: snapshot.records.map(record => ({ ...record,
      notes: (record.notes || []).filter(note => !denied.has(note.id)),
      events: (record.events || []).filter(event => !denied.has(event.noteId) && !denied.has(event.id) && !denied.has(event.referralId)),
    })),
  };
  return scopePatientValues(scoped, user);
}
// Used by FTS/count queries too: no hidden snippets, hits or statistics, without hydrating note bodies.
export const noteAccessParameters = user => ({ audienceUser: user?.id || '', psychiatryAuthors: JSON.stringify([...psychiatryAuthors]),
  documentKinds: JSON.stringify(Object.keys(documentAccessDefinitions).filter(kind => documentAccessLevel(user, kind) !== 'none')) });
export const noteAudienceSql = (column = 'data') => {
  const kind = `ehr_text(${column},'$.kind')`, known = Object.keys(documentAccessDefinitions).map(kind => `'${kind}'`).join(',');
  const services = serviceKinds.map(service => `'${service}'`).join(',');
  // Form a single set per query rather than scanning referrals for every candidate note.
  // UNION (not UNION ALL) terminates even for an erroneous historical copy cycle.
  const allowed = 'SELECT value FROM jsonb_array_elements_text($documentKinds::jsonb)';
  const servicePolicy = `(NOT EXISTS (SELECT 1 FROM unnest(ARRAY[${services}]) service WHERE service NOT IN (${allowed}))
    OR ehr_text(${column},'$.id') NOT IN (
      WITH RECURSIVE restricted_requests AS (
        SELECT ehr_text(data,'$.id') AS request_id, ehr_text(data,'$.noteId') AS reply_id FROM referrals
        WHERE (ehr_text(data,'$.targetType')='specialty' AND ehr_text(data,'$.targetId') IN (${services})
          AND ehr_text(data,'$.targetId') NOT IN (${allowed}))
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(ehr_text(data,'$.forwards')::jsonb) step
            WHERE step->'from'->>'targetType'='specialty' AND step->'from'->>'targetId' IN (${services})
              AND step->'from'->>'targetId' NOT IN (${allowed}))
      ), restricted_notes(id) AS (
        SELECT ehr_text(data,'$.id') FROM notes
          WHERE (ehr_text(data,'$.kind') IN (${services}) AND ehr_text(data,'$.kind') NOT IN (${allowed}))
            OR ('psychiatry' NOT IN (${allowed}) AND ehr_text(data,'$.kind') IN (${generalKinds.map(kind => `'${kind}'`).join(',')})
              AND ehr_text(data,'$.authorId') IN (SELECT value FROM jsonb_array_elements_text($psychiatryAuthors::jsonb)))
            OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(ehr_text(data,'$.sourceServices')::jsonb) s WHERE s.value NOT IN (${allowed}))
            OR ehr_text(data,'$.id') IN (SELECT reply_id FROM restricted_requests)
            OR ehr_text(data,'$.pendingReferralId') IN (SELECT request_id FROM restricted_requests)
        UNION
        SELECT ehr_text(child.data,'$.id') FROM notes child JOIN restricted_notes parent
          ON parent.id IN (ehr_text(child.data,'$.addendumTo'), ehr_text(child.data,'$.copiedFrom.id'))
      )
      SELECT id FROM restricted_notes WHERE id IS NOT NULL))`;
  return `(${servicePolicy} AND (CASE WHEN ${kind} IN (${known}) THEN ${kind} ELSE 'clinical' END) IN (SELECT value FROM jsonb_array_elements_text($documentKinds::jsonb)) AND (coalesce(ehr_text(${column},'$.audience'),'all-clinical') <> 'author-and-named' OR ehr_text(${column},'$.authorId')=$audienceUser OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(ehr_text(${column},'$.allowedUserIds')::jsonb) a WHERE a.value=$audienceUser)))`;
};

// Automatic summaries must not widen a private note into a shared document.
export const mayCompileNote = note => !noteServices(note).length && note?.audience !== 'author-and-named' && !['Draft', 'Awaiting signature'].includes(note?.status);
