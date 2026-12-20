// Referrals and consultation requests: storage, validation and status changes for the EHR API.
// Requested → Accepted → Answered (by a linked consultation note), or Declined (recipient, with reason) / Cancelled (requester).
import { canReferTo, referralColleagues, referralSpecialties, referralPriorities, referralTargetTypes, referralDue, isReferralRecipient, canForwardReferral, externalInstitutions, referralRiskFactors, openReferrals, serviceConsultants } from '../ehr/referrals.js';
import { getDemoNow } from '../ehr/model.js';
import { consultationOrigin, consultationRoute, eligibleCoordinator, eligibleConsultant, isAllocator, isSupervisor, openConsultation, teamMembers, absent } from '../ehr/consultation-coverage.js';
import { allows } from '../ehr/permissions.js';
import { referralAnswerKinds } from '../ehr/documents.js';

const transitions = {
  accept: { from: ['Requested'], status: 'Accepted' },
  decline: { from: ['Requested', 'Accepted'], status: 'Declined' },
  cancel: { from: ['Requested', 'Accepted'], status: 'Cancelled' },
};

export function createReferrals(db, { fail, fields, text, change, currentTime, nextId, roleRequired, coverage, people, notice, settings = () => ({}), consultationFields = () => ({}) }) {
  const read = db.patientRows('referrals');
  const save = db.prepare('INSERT INTO referrals (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  function routeItem(item, rows, directory) {
    if (!item.origin || !openConsultation(item)) return item;
    const routing = consultationRoute(item, rows, directory);
    if (routing) return { ...item, routing };
    const { routing: previous, ...plain } = item;
    return plain;
  }
  function list() {
    const items = read.all().map(row => JSON.parse(row.data));
    if (!items.some(item => item.origin && openConsultation(item))) return items;
    const rows = coverage(), directory = people();
    return items.map(item => routeItem(item, rows, directory));
  }
  // Store the last observed allocation for the audit trail without touching the
  // clinical version or deadline. Access checks always recompute it on read.
  const pending = "ehr_text(data,'$.status') IN ('Requested','Accepted')";
  db.exec(`CREATE INDEX IF NOT EXISTS referrals_pending ON referrals(rowid) WHERE ${pending}`);
  const pendingRows = db.prepare(`SELECT data FROM referrals WHERE ${pending} ORDER BY rowid`);
  function routingChanges() {
    const open = pendingRows.all().map(row => JSON.parse(row.data)).filter(item => item.origin && openConsultation(item));
    if (!open.length) return [];
    const rows = coverage(), directory = people(), changes = [];
    for (const before of open) {
      const after = routeItem(before,rows,directory);
      if (JSON.stringify(before.routing) === JSON.stringify(after.routing)) continue;
      save.run(after.id,JSON.stringify(after));
      changes.push(change('referral.rerouted','consultationRouting',after.id,after.patientId,before.routing || null,after.routing || null));
    }
    return changes;
  }
  const maySign = (item, user, note) => !!item && (item.routing ? item.status === 'Accepted' && item.handledById === note.authorId && isSupervisor(item, user) : isReferralRecipient(item, user) || isReferralRecipient(item, { id: note.authorId }));
  function assignment(body, user, snapshot) {
    fields(body, ['items','action','userId','reason']);
    const { items, action, userId } = body;
    if (!eligibleConsultant(user) && !(action === 'assign' && eligibleCoordinator(user))) fail(403, 'Only the responsible consultant or allocator can assign this consultation.');
    if (!Array.isArray(items) || !items.length || items.length > 100 || items.some(item => !item?.id) || new Set(items.map(item => item.id)).size !== items.length || !['assign','offer','take','override'].includes(action)) fail(400, 'Choose current consultations and an assignment action.');
    const rows = coverage(), directory = people(), now = getDemoNow();
    const target = directory.find(person => person.id === userId);
    return items.map(input => {
      fields(input, ['id','expectedVersion']);
      const item = snapshot.referrals.find(row => row.id === input.id);
      if (!item?.routing || !openConsultation(item)) fail(409, 'Choose an open consultation.');
      const accepted = item.status === 'Accepted', allocator = isAllocator(item, user);
      const owner = accepted && isReferralRecipient(item, user);
      const taking = action === 'take' && userId === user.id && (item.routing.handoverTo === user.id || allocator && !accepted);
      if (!taking && !(action === 'assign' && allocator && !accepted || action === 'offer' && accepted && (allocator || owner) || action === 'override' && accepted && allocator)) fail(403, 'Only the responsible consultant or allocator can assign this consultation.');
      checkVersion(item, input);
      const team = rows.find(row => row.id === item.routing.teamId);
      if (!eligibleConsultant(target) || absent(rows, userId, now) || item.handledById === userId || !(taking && allocator || teamMembers(team, rows, now).includes(userId))) fail(400, 'Choose an available consultation team member.');
      const reason = action === 'override' ? text(body.reason, 'Reason', 500) : '';
      const history = [...(item.allocations || []), { action, from: item.handledById || item.routing.intendedId, to: userId, by: user.name, at: currentTime(), reason }];
      const changes = action === 'offer' ? { handoverTo: userId } : { handoverTo: null, assigneeId: userId,
        status: taking ? 'Accepted' : 'Requested', acceptedAsHead: taking && allocator, handledById: taking ? user.id : undefined, handledBy: taking ? user.name : undefined };
      const next = consultationRoute({ ...item, ...changes }, rows, directory, now);
      if (action === 'offer' ? next.handoverTo !== userId : !next.recipientIds.includes(userId)) fail(409, 'Choose an available consultation team member.');
      if (userId !== user.id) notice(userId, action === 'offer' ? 'Consultation handover offered' : 'Consultation assigned', item.id, team.unitId);
      return update(item, action, { ...changes, allocations: history });
    });
  }
  function find(id) {
    const referral = list().find(item => item.id === id);
    if (!referral) fail(404, 'The referral was not found.');
    return referral;
  }
  function update(referral, action, changes) {
    const value = { ...referral, ...changes, version: referral.version + 1, updatedAt: currentTime() };
    const after = value.origin ? routeItem(value, coverage(), people()) : value;
    save.run(after.id, JSON.stringify(after));
    return change(`referral.${action}`, 'referral', after.id, after.patientId, referral, after);
  }

  function create(body, user, snapshot) {
    if (!canReferTo(user, body.targetType, body.targetId)) fail(403, 'Only doctors and residents can send referrals.');
    fields(body, ['patientId', 'encounterId', 'targetType', 'targetId', 'consultantId', 'priority', 'question', 'fields', 'procedure', 'riskFactors']);
    const record = snapshot.records.find(item => item.patient.id === body.patientId);
    if (!record) fail(400, 'Choose a known demo patient.');
    // A patient without any case here (an inbound e-referral) is referred without an encounter.
    if (!(body.encounterId === null && !record.encounters.length) && !record.encounters.some(encounter => encounter.id === body.encounterId)) fail(400, 'Choose an encounter belonging to this patient.');
    const known = body.targetType === 'colleague' ? referralColleagues(user).some(person => person.id === body.targetId) : body.targetType === 'external' ? externalInstitutions.some(item => item.id === body.targetId) : referralSpecialties.some(item => item.id === body.targetId);
    if (!referralTargetTypes.includes(body.targetType) || !known) fail(400, 'Choose a known specialty, clinic or colleague.');
    if (!referralPriorities.includes(body.priority)) fail(400, 'Choose a referral priority.');
    if (body.consultantId !== undefined && !serviceConsultants(body.targetType, body.targetId).some(person => person.id === body.consultantId)) fail(400, 'Choose the named consultant from the doctors of this service.');
    const question = text(body.question, 'Question', 2000, true), time = currentTime();
    // The procedure and its risk factors put an outpatient referral on the clinic's waiting list with their own fields.
    if ((body.procedure !== undefined || body.riskFactors !== undefined) && body.targetType !== 'outpatient') fail(400, 'Only an outpatient referral carries a procedure and risk factors.');
    const procedure = body.procedure ? text(body.procedure, 'Procedure', 120) : null;
    if (body.riskFactors !== undefined && (!Array.isArray(body.riskFactors) || body.riskFactors.some(item => !referralRiskFactors.includes(item)) || new Set(body.riskFactors).size !== body.riskFactors.length)) fail(400, 'Choose the risk factors from the list.');
    const referral = { id: `REF-${String(nextId('referral')).padStart(6, '0')}`, patientId: record.patient.id, encounterId: body.encounterId, requesterId: user.id, requester: user.name, targetType: body.targetType, targetId: body.targetId, priority: body.priority, question, status: 'Requested', createdAt: time, dueAt: referralDue(time, body.priority, settings()), version: 1 };
    // r5: configured consultation fields (required ones checked) and the demo exchange for external institutions.
    const extra = consultationFields(body.fields);
    if (Object.keys(extra).length) referral.fields = extra;
    if (body.targetType === 'specialty') {
      referral.origin = consultationOrigin(record, body.encounterId, user);
      const routing = consultationRoute(referral, coverage(), people());
      if (routing) {
        if (body.consultantId) fail(400, 'Choose a named colleague or use the consultation schedule.');
        referral.routing = routing;
      }
    }
    if (body.consultantId) referral.consultantId = body.consultantId;
    if (procedure) referral.procedure = procedure;
    if (body.riskFactors?.length) referral.riskFactors = body.riskFactors;
    if (body.targetType === 'external') referral.exchange = { system: 'Health information exchange (demo)', sentAt: time, status: 'Delivered' };
    save.run(referral.id, JSON.stringify(referral));
    return change('referral.requested', 'referral', referral.id, referral.patientId, null, referral);
  }

  function checkVersion(referral, body) {
    if (!Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) fail(400, 'Include the referral version being updated.');
    if (body.expectedVersion !== referral.version) fail(409, 'This referral changed in another session. Review its current status.', { code: 'version_conflict', current: referral });
  }
  // Waiting list: whoever books appointments changes an unbooked outpatient referral's priority or removes it with a reason.
  function waitingList(id, action, body, user) {
    fields(body, action === 'remove' ? ['expectedVersion', 'reason'] : ['expectedVersion', 'priority']);
    if (!allows(user, 'book')) fail(403, 'Only doctors, residents and nurses manage the waiting list.');
    const referral = find(id);
    checkVersion(referral, body);
    if (!openReferrals([referral]).length) fail(409, 'Only an open outpatient referral that is not booked is on the waiting list.');
    if (action === 'remove') return update(referral, 'removed', { status: 'Removed', reason: text(body.reason, 'Reason for removal', 500), handledBy: user.name, handledById: user.id });
    if (!referralPriorities.includes(body.priority) || body.priority === referral.priority) fail(400, 'Choose a different priority.');
    return update(referral, 'reprioritised', { priority: body.priority, dueAt: referralDue(referral.createdAt, body.priority, settings()), reprioritisedBy: user.name });
  }

  // Handles the referral routes; returns null for every other route.
  function mutate(method, route, body, role, user, snapshot) {
    if (method !== 'POST' || !route.startsWith('/referrals')) return null;
    roleRequired(role, 'clinician');
    if (route === '/referrals/assign') return assignment(body, user, snapshot);
    if (route === '/referrals') return create(body, user, snapshot);
    const queue = route.match(/^\/referrals\/([^/]+)\/(reprioritise|remove)$/);
    if (queue) return waitingList(queue[1], queue[2], body, user);
    const match = route.match(/^\/referrals\/([^/]+)\/(accept|decline|cancel|acknowledge|forward|external-answer|link-note)$/);
    if (!match) return null;
    const action = match[2];
    fields(body, ['decline', 'cancel'].includes(action) ? ['expectedVersion', 'reason'] : action === 'forward' ? ['expectedVersion', 'targetType', 'targetId', 'reason'] : action === 'external-answer' ? ['expectedVersion', 'text'] : action === 'link-note' ? ['expectedVersion', 'noteId'] : ['expectedVersion']);
    const referral = find(match[1]);
    const byRequester = ['cancel', 'acknowledge', 'external-answer'].includes(action);
    if (action === 'forward' ? !canForwardReferral(referral, user) : byRequester ? referral.requesterId !== user.id : !isReferralRecipient(referral, user)) fail(403, action === 'forward' ? 'Only a recipient, or the requester before acceptance, can forward this referral.' : byRequester ? 'Only the requesting clinician can do this.' : 'Only a recipient of this referral can do this.');
    checkVersion(referral, body);
    if (action === 'acknowledge') {
      if (!['Answered', 'Declined'].includes(referral.status) || referral.acknowledgedAt) fail(409, 'Only a new answer or decline can be acknowledged.');
      return update(referral, 'acknowledged', { acknowledgedAt: currentTime() });
    }
    if (!['Requested', 'Accepted'].includes(referral.status) && ['forward', 'external-answer'].includes(action)) fail(409, 'This referral can no longer be changed this way.');
    // A recipient forwards the request to another specialty or colleague; the history keeps every earlier target.
    if (action === 'forward') {
      const known = body.targetType === 'colleague' ? referralColleagues(user).some(person => person.id === body.targetId) : body.targetType === 'specialty' && referralSpecialties.some(item => item.id === body.targetId);
      if (!known || (body.targetType === referral.targetType && body.targetId === referral.targetId)) fail(400, 'Choose another specialty or colleague.');
      const origin = referral.origin || consultationOrigin(snapshot.records.find(row => row.patient.id === referral.patientId), referral.encounterId, people().find(row => row.id === referral.requesterId) || user);
      return update(referral, 'forwarded', { origin, routing: undefined, assigneeId: undefined, handoverTo: undefined, handledBy: undefined, handledById: undefined, targetType: body.targetType, targetId: body.targetId, consultantId: undefined, status: 'Requested', forwards: [...(referral.forwards || []), { from: { targetType: referral.targetType, targetId: referral.targetId }, by: user.name, at: currentTime(), note: text(body.reason, 'Note', 500) }] });
    }
    // SIM13 0S13: a consultation note the recipient already signed is linked afterwards as the official answer.
    if (action === 'link-note') {
      const note = snapshot.records.find(row => row.patient.id === referral.patientId)?.notes.find(item => item.id === body.noteId);
      if (!note || note.status !== 'Signed' || note.authorId !== user.id) fail(400, 'Choose a note you signed in this patient’s chart.');
      if (list().some(item => item.noteId === note.id)) fail(409, 'This note already answers another request.');
      if (note.audience === 'author-and-named' && !note.allowedUserIds?.includes(referral.requesterId)) fail(400, 'Include the requester in the note audience first.');
      return answer(referral.id, note, user);
    }
    // Demo exchange: the requester records the answer an external institution sent back.
    if (action === 'external-answer') {
      if (referral.targetType !== 'external') fail(409, 'Only an external consultation is answered this way.');
      return update(referral, 'answered', { status: 'Answered', externalAnswer: text(body.text, 'Answer', 2000, true), answeredAt: currentTime(), handledBy: user.name, handledById: user.id });
    }
    const transition = transitions[action];
    if (!transition.from.includes(referral.status)) fail(409, 'This referral can no longer be changed this way.');
    const reason = action === 'decline' ? text(body.reason, 'Reason for declining', 500) : body.reason === undefined ? null : text(body.reason, 'Cancellation reason', 500);
    return update(referral, transition.status.toLowerCase(), { status: transition.status, handledBy: user.name, handledById: user.id, ...(reason ? { reason } : {}) });
  }

  // A consultation note saved with referralId answers the referral; called inside the note's transaction.
  function answer(referralId, note, user, reply = null) {
    const referral = find(referralId);
    // A resident's answer is countersigned by a supervising doctor, who need not be a recipient too.
    if (referral.routing ? referral.status !== 'Accepted' || (note.authorId === user.id ? !isReferralRecipient(referral, user) : !maySign(referral, user, note)) : !isReferralRecipient(referral, user) && !isReferralRecipient(referral, { id: note.authorId })) fail(403, 'Only a recipient of this referral can answer it.');
    if (note.patientId !== referral.patientId) fail(400, 'Answer the referral in the referred patient’s chart.');
    // SIM13 4P, SIM16: a therapist answers a therapy referral with their own discipline's note.
    if (!referralAnswerKinds.includes(note.kind)) fail(400, 'Answer a referral with a consultation note.');
    if (!['Requested', 'Accepted'].includes(referral.status)) fail(409, 'This referral is closed and cannot be answered.');
    return update(referral, 'answered', { status: 'Answered', noteId: note.id, answeredAt: note.time, handledBy: user.name, handledById: user.id, ...(reply ? { reply: { messageId: reply.id, status: reply.status, at: reply.at } } : {}) });
  }

  // Outpatient scheduling: a booked referral leaves the booking queue; a cancelled or missed booking returns it.
  const book = (referralId, appointmentId) => update(find(referralId), 'booked', { appointmentId });
  function unbook(referralId, appointmentId) {
    const referral = list().find(item => item.id === referralId);
    return referral?.appointmentId === appointmentId ? update(referral, 'unbooked', { appointmentId: null }) : null;
  }

  return { list, mutate, answer, maySign, routingChanges, book, unbook, reset: () => db.exec('DELETE FROM referrals') };
}
