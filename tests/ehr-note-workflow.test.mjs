import test from 'node:test';
import assert from 'node:assert/strict';
import { startEhr } from '../scripts/clinical-review/harness.mjs';
import { mayCompileNote } from '../ehr/note-access.js';
import { previousEntry, outsideEncounter, noteIsEmpty, documentTemplate, withoutSections, composerEncounterId } from '../ehr/documents.js';
import { clinicalWorkItems } from '../ehr/clinical-worklist.js';

const patientId = 'DEMO-2048';
const base = { patientId, encounterId: 'current', kind: 'clinical' };
const noteIn = (data, id) => data.records.find(record => record.patient.id === patientId).notes.find(note => note.id === id);
const createdNote = (data, body) => data.records.find(record => record.patient.id === patientId).notes.find(note => note.body === body);
const ok = response => { assert.equal(response.status, 200, JSON.stringify(response.data)); return response.data; };

async function setup() {
  const app = await startEhr();
  const doctor = app.client('demo-andres'), resident = app.client('demo-rasmus');
  const student = app.client('demo-kai'), nurse = app.client('demo-jaana');
  for (const client of [doctor, resident, student, nurse]) ok(await client(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } }));
  return { app, doctor, resident, student, nurse };
}

test('one history per treating department visit, including concurrent submissions and returns', async () => {
  const { app, doctor, nurse, resident } = await setup();
  try {
    const history = { ...base, kind: 'medical-history', body: 'Complaints: Early account', status: 'Draft' };
    const post = (values = {}) => doctor('/notes', 'POST', { ...history, ...values });
    const transfer = (departmentId, ward = 'Ward 4A') => doctor('/patients/' + patientId + '/encounters/current/transfer',
      'POST', { ward, bed: null, departmentId, reason: 'Department visit test' });
    assert.equal((await nurse('/notes', 'POST', history)).status, 403);
    for (const historySetting of [null, 'unrecognized', ['ward'], 'emergency']) {
      assert.equal((await post({ historySetting })).status, 400);
    }
    assert.equal((await post({ kind: 'clinical', historySetting: 'ward' })).status, 400);
    const concurrent = await Promise.all([post(), post()]);
    assert.deepEqual(concurrent.map(response => response.status).sort(), [200, 409]);
    const ward = createdNote(ok(concurrent.find(response => response.status === 200)), history.body);
    assert.equal(ward.historyDepartment, 'Internal medicine');
    assert.equal((await resident('/notes', 'POST', history)).status, 409);
    const sign = { expectedVersion: ward.version, body: history.body, status: 'Signed' };
    assert.equal((await doctor('/notes/' + ward.id, 'PUT', { ...sign, historySetting: 'emergency' })).status, 400);
    ok(await doctor('/notes/' + ward.id, 'PUT', sign));
    ok(await transfer('medicine'));
    assert.equal((await post()).status, 409, 'Another bed in the same service does not start a visit');
    ok(await transfer('surgery'));
    assert.equal((await post({ historyVisit: ward.historyVisit })).status, 409, 'A stale editor cannot claim the new visit');
    const surgery = createdNote(ok(await post({ body: 'Surgery draft' })), 'Surgery draft');
    assert.equal(surgery.historyDepartment, 'General surgery');
    ok(await doctor('/notes/' + surgery.id + '/void', 'POST', { expectedVersion: 1 }));
    ok(await post({ body: 'Surgery signed', status: 'Signed' }));
    ok(await transfer('medicine'));
    const chart = ok(await post({ body: 'Medicine return', status: 'Signed' }));
    assert.notEqual(createdNote(chart, 'Medicine return').historyVisit, ward.historyVisit);
    assert.equal(noteIn(chart, ward.id).body, history.body);
    assert.equal((await post()).status, 409);
  } finally { await app.close(); }
});

test('drafts reopen, enforce ownership and version, and require content when finalized', async () => {
  const { app, doctor, student } = await setup();
  try {
    assert.equal((await student('/notes', 'POST', { ...base, body: '', status: 'Draft' })).status, 400, 'An empty draft is not kept');
    const draft = createdNote(ok(await student('/notes', 'POST', { ...base, body: 'Draft start', status: 'Draft' })), 'Draft start');
    assert.ok(draft);
    assert.equal(draft.status, 'Draft');
    assert.equal(draft.authorId, 'demo-kai');
    const saved = noteIn(ok(await student(`/notes/${draft.id}`, 'PUT', { body: 'Draft clinical text', status: 'Draft', expectedVersion: draft.version })), draft.id);
    assert.equal(saved.status, 'Draft');
    assert.equal(saved.version, draft.version + 1);
    assert.deepEqual(noteIn(ok(await student('/workspace')), draft.id), saved);
    assert.equal((await student(`/notes/${draft.id}`, 'PUT', { body: 'stale', status: 'Draft', expectedVersion: draft.version })).status, 409);
    assert.equal((await doctor(`/notes/${draft.id}`, 'PUT', { body: 'Not the author', status: 'Draft', expectedVersion: saved.version })).status, 403);
    assert.equal((await student(`/notes/${draft.id}`, 'PUT', { body: ' ', status: 'Signed', expectedVersion: saved.version })).status, 400);
    const secondSession = app.client('demo-kai');
    const concurrent = await Promise.all([student, secondSession].map(client => client(`/notes/${draft.id}`, 'PUT', { body: 'Concurrent draft', status: 'Draft', expectedVersion: saved.version })));
    assert.deepEqual(concurrent.map(response => response.status).sort(), [200, 409]);
    const current = noteIn(concurrent.find(response => response.status === 200).data, draft.id);
    const final = noteIn(ok(await student(`/notes/${draft.id}`, 'PUT', { body: 'Final clinical text', status: 'Signed', expectedVersion: current.version })), draft.id);
    assert.equal(final.status, 'Awaiting signature');
    assert.equal(final.authorId, draft.authorId);
    assert.equal(final.author, draft.author);
    assert.equal(final.version, current.version + 1);
    assert.equal((await student('/notes', 'POST', { ...base, body: '', status: 'Signed' })).status, 400);
    assert.equal((await student('/notes', 'POST', { ...base, body: 'x', status: 'Bogus' })).status, 400);
    assert.equal((await student('/notes', 'POST', { ...base, body: 'x', authorId: 'demo-andres' })).status, 400);
    assert.equal((await student(`/notes/${draft.id}`, 'PUT', { body: 'x', expectedVersion: final.version, authorId: 'demo-andres' })).status, 400);
  } finally { await app.close(); }
});

test('only another eligible doctor can sign a trainee note; revisions require a new signature', async () => {
  const { app, doctor, resident, student, nurse } = await setup();
  try {
    const trainee = createdNote(ok(await resident('/notes', 'POST', { ...base, body: 'Resident final' })), 'Resident final');
    assert.equal(trainee.status, 'Awaiting signature');
    assert.equal(trainee.authorRole, 'resident');
    for (const client of [resident, student, nurse]) assert.equal((await client(`/notes/${trainee.id}/sign`, 'POST', { expectedVersion: trainee.version })).status, 403);
    assert.equal((await doctor(`/notes/${trainee.id}/sign`, 'POST', { expectedVersion: trainee.version + 1 })).status, 409);
    const signed = noteIn(ok(await doctor(`/notes/${trainee.id}/sign`, 'POST', { expectedVersion: trainee.version })), trainee.id);
    assert.equal(signed.status, 'Signed');
    assert.equal(signed.version, trainee.version + 1);
    assert.equal(signed.authorId, trainee.authorId);
    assert.equal(signed.author, trainee.author);
    assert.equal(signed.authorRole, trainee.authorRole);
    assert.equal(signed.signedById, 'demo-andres');
    assert.ok(signed.signedBy);
    assert.ok(Number.isFinite(Date.parse(signed.signedAt)));
    assert.equal((await doctor(`/notes/${trainee.id}/sign`, 'POST', { expectedVersion: trainee.version })).status, 409);
    assert.equal((await doctor(`/notes/${trainee.id}/sign`, 'POST', { expectedVersion: signed.version })).status, 409);
    const history = ok(await doctor(`/patients/${patientId}/history`)).history;
    assert.ok(history.some(item => item.entityId === trainee.id && /sign/i.test(item.action)));
    const revised = noteIn(ok(await resident(`/notes/${trainee.id}`, 'PUT', { body: 'Resident revision', expectedVersion: signed.version })), trainee.id);
    assert.equal(revised.status, 'Awaiting signature');
    assert.ok(!revised.signedById && !revised.signedBy && !revised.signedAt);
    const edit = ok(await resident(`/patients/${patientId}/history`)).history.find(item => item.entityId === trainee.id && item.action === 'note.updated');
    assert.ok(edit?.canRevert);
    const restored = noteIn(ok(await resident(`/revisions/${edit.id}/revert`, 'POST', {})), trainee.id);
    assert.equal(restored.body, signed.body);
    assert.equal(restored.status, 'Awaiting signature');
    assert.ok(!restored.signedById && !restored.signedBy && !restored.signedAt, 'Reversing an edit must not restore a prior signature');
    assert.equal(restored.version, revised.version + 1);
    const redraft = noteIn(ok(await resident(`/notes/${trainee.id}`, 'PUT', { body: 'Redraft text', status: 'Draft', expectedVersion: restored.version })), trainee.id);
    assert.equal(redraft.status, 'Draft');
    assert.equal((await doctor(`/notes/${trainee.id}/sign`, 'POST', { expectedVersion: redraft.version })).status, 409);
    const doctorNote = createdNote(ok(await doctor('/notes', 'POST', { ...base, body: 'Doctor legacy request' })), 'Doctor legacy request');
    assert.equal(doctorNote.status, 'Signed');
    assert.equal((await doctor(`/notes/${doctorNote.id}/sign`, 'POST', { expectedVersion: doctorNote.version })).status, 403);
  } finally { await app.close(); }
});

test('private audiences prevent cosigning and drafts are excluded from compilation and copy forward', async () => {
  const { app, doctor, student } = await setup();
  try {
    const privateNote = createdNote(ok(await student('/notes', 'POST', { ...base, body: 'Private trainee note', audience: 'author-and-named', allowedUserIds: [] })), 'Private trainee note');
    assert.equal((await doctor(`/notes/${privateNote.id}/sign`, 'POST', { expectedVersion: privateNote.version })).status, 403);
    assert.equal(noteIn(ok(await doctor('/workspace')), privateNote.id), undefined);
    const draft = createdNote(ok(await student('/notes', 'POST', { ...base, body: 'Draft must not be copied', status: 'Draft' })), 'Draft must not be copied');
    assert.equal(mayCompileNote(draft), false);
    assert.equal(mayCompileNote({ ...draft, status: 'Awaiting signature' }), false);
    assert.equal(previousEntry({ notes: [{ ...draft, status: 'Awaiting signature' }] }, 'clinical'), null);
    assert.notEqual(previousEntry({ notes: [draft] }, 'clinical')?.id, draft.id);
  } finally { await app.close(); }
});

test('a draft consultation does not answer its referral', async () => {
  const { app, doctor } = await setup();
  const recipient = app.client('demo-eleri');
  try {
    ok(await recipient(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } }));
    const referral = ok(await doctor('/referrals', 'POST', { patientId, encounterId: 'current', targetType: 'specialty', targetId: 'cardiology', priority: 'Urgent', question: 'Review rhythm.' })).referrals[0];
    const response = ok(await recipient('/notes', 'POST', { patientId, encounterId: 'current', kind: 'consultation', body: 'Draft answer', status: 'Draft', referralId: referral.id }));
    const draft = createdNote(response, 'Draft answer');
    assert.equal(draft.status, 'Draft');
    assert.equal(response.referrals.find(item => item.id === referral.id).status, 'Requested');
    const finalized = ok(await recipient(`/notes/${draft.id}`, 'PUT', { body: 'Final answer', status: 'Signed', expectedVersion: draft.version }));
    assert.equal(noteIn(finalized, draft.id).status, 'Signed');
    const answered = finalized.referrals.find(item => item.id === referral.id);
    assert.equal(answered.status, 'Answered');
    assert.equal(answered.noteId, draft.id);
  } finally { await app.close(); }
});

test('a physiotherapist answers a physiotherapy referral with a physiotherapy note', async () => {
  const { app, doctor } = await setup();
  const physio = app.client('demo-katrin');
  try {
    ok(await physio(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } }));
    let referral = ok(await doctor('/referrals', 'POST', { patientId, encounterId: 'current', targetType: 'specialty', targetId: 'physiotherapy', priority: 'Routine', question: 'Mobilise, please.' })).referrals[0];
    if (referral.routing) referral = ok(await physio(`/referrals/${referral.id}/accept`, 'POST', { expectedVersion: referral.version })).referrals.find(item => item.id === referral.id);
    assert.equal((await physio('/notes', 'POST', { ...base, body: 'Wrong kind', referralId: referral.id })).status, 403, 'A physiotherapist does not write clinical notes');
    const answered = ok(await physio('/notes', 'POST', { ...base, kind: 'physiotherapy', body: 'Assessed and mobilised.', referralId: referral.id })).referrals.find(item => item.id === referral.id);
    assert.equal(answered.status, 'Answered');
  } finally { await app.close(); }
});

test('authors can correct clinical time with versioned history while recorded metadata stays immutable', async () => {
  const { app, doctor, resident } = await setup();
  try {
    const original = createdNote(ok(await resident('/notes', 'POST', { ...base, body: 'Time correction.' })), 'Time correction.');
    const signed = noteIn(ok(await doctor(`/notes/${original.id}/sign`, 'POST', { expectedVersion: original.version })), original.id);
    const request = (eventTime, expectedVersion = signed.version) => ({ body: signed.body, expectedVersion, eventTime });
    const earlier = new Date(Date.parse(original.time) - 3600000).toISOString();
    for (const invalid of ['', 'not a time', 123, [], new Date(Date.parse(original.time) + 3600000).toISOString(), new Date(Date.parse(original.time) - 8 * 86400000).toISOString()]) {
      assert.equal((await resident(`/notes/${original.id}`, 'PUT', request(invalid))).status, 400);
    }
    assert.equal((await doctor(`/notes/${original.id}`, 'PUT', request(earlier))).status, 403, 'A cosigner cannot change the clinical time');
    assert.equal((await resident(`/notes/${original.id}`, 'PUT', request(earlier, original.version))).status, 409);
    const corrected = noteIn(ok(await resident(`/notes/${original.id}`, 'PUT', request(earlier))), original.id);
    assert.equal(corrected.eventTime, earlier);
    for (const field of ['time', 'noteDate', 'title', 'author', 'authorId']) assert.equal(corrected[field], original[field], field);
    assert.equal(corrected.status, 'Awaiting signature');
    assert.ok(!corrected.signedById && !corrected.signedAt, 'A clinical-time correction requires a new signature');
    const revision = ok(await resident(`/patients/${patientId}/history`)).history.find(entry => entry.entityId === original.id && entry.action === 'note.updated');
    assert.equal(revision.before.eventTime, undefined);
    assert.equal(revision.after.eventTime, earlier);
    const restored = noteIn(ok(await resident(`/revisions/${revision.id}/revert`, 'POST', {})), original.id);
    assert.equal(restored.eventTime, undefined);
    assert.equal(restored.time, original.time);
    const offsetTime = earlier.replace('Z', '+00:00');
    const normalized = noteIn(ok(await resident(`/notes/${original.id}`, 'PUT', request(offsetTime, restored.version))), original.id);
    assert.equal(normalized.eventTime, earlier, 'API times are normalized to ISO UTC');
    const clock = ok(await doctor('/clock'));
    ok(await doctor('/admin/clock', 'PUT', { mode: 'fixed', now: '2027-01-15T10:00', expectedVersion: clock.version }));
    const unchanged = noteIn(ok(await resident(`/notes/${original.id}`, 'PUT', request(earlier, normalized.version))), original.id);
    assert.equal(unchanged.eventTime, earlier, 'An unchanged historical clinical time is not revalidated against today');
    const omitted = noteIn(ok(await resident(`/notes/${original.id}`, 'PUT', { body: unchanged.body, expectedVersion: unchanged.version })), original.id);
    assert.equal(omitted.eventTime, earlier, 'Older clients keep the clinical time when omitting it');
    const cleared = noteIn(ok(await resident(`/notes/${original.id}`, 'PUT', request(null, omitted.version))), original.id);
    assert.equal(cleared.eventTime, undefined);
    assert.equal(cleared.time, original.time);
  } finally { await app.close(); }
});

test('a supervising doctor returns a trainee note for correction; the author corrects it and it awaits signature again', async () => {
  const { app, doctor, resident } = await setup();
  try {
    const trainee = createdNote(ok(await resident('/notes', 'POST', { ...base, body: 'Resident plan' })), 'Resident plan');
    assert.equal((await resident(`/notes/${trainee.id}/return`, 'POST', { expectedVersion: trainee.version, reason: 'x' })).status, 403, 'Not the author');
    assert.equal((await doctor(`/notes/${trainee.id}/return`, 'POST', { expectedVersion: trainee.version, reason: '' })).status, 400, 'A reason is required');
    const returned = noteIn(ok(await doctor(`/notes/${trainee.id}/return`, 'POST', { expectedVersion: trainee.version, reason: 'Add the INR plan.' })), trainee.id);
    assert.equal(returned.status, 'Draft');
    assert.equal(returned.returned.reason, 'Add the INR plan.');
    assert.equal((await doctor(`/notes/${trainee.id}/return`, 'POST', { expectedVersion: returned.version, reason: 'again' })).status, 409, 'Only a note awaiting signature is returned');
    const corrected = noteIn(ok(await resident(`/notes/${trainee.id}`, 'PUT', { body: 'Resident plan with INR', expectedVersion: returned.version })), trainee.id);
    assert.equal(corrected.status, 'Awaiting signature');
  } finally { await app.close(); }
});

test('X12: a note timed outside its encounter is flagged', () => {
  const visit = { start: '2027-01-08T09:00:00Z', end: '2027-01-08T12:00:00Z' };
  assert.equal(outsideEncounter(visit, '2027-01-08T20:00:00Z'), false, 'written up later the same day');
  assert.equal(outsideEncounter(visit, '2027-01-11T09:15:00Z'), true, 'days after the visit ended');
  assert.equal(outsideEncounter(visit, '2027-01-07T09:00:00Z'), true, 'before the visit began');
  assert.equal(outsideEncounter({ start: '2027-01-08T09:00:00Z' }, '2027-02-08T09:00:00Z'), false, 'an open stay has no end');
  const active = { ...visit, status: 'Active' };
  assert.equal(outsideEncounter(active, '2027-01-11T09:15:00Z'), false, 'the snapshot time of an active stay is not a discharge');
  assert.equal(outsideEncounter(active, '2027-01-07T09:00:00Z'), true, 'an active stay still has a start');
  assert.equal(outsideEncounter({ ...visit, status: 'Completed' }, '2027-01-09T12:00:00Z'), false, 'the 24-hour grace period is inclusive');
  assert.equal(outsideEncounter({ ...visit, status: 'Completed' }, '2027-01-09T12:00:01Z'), true);
  assert.equal(outsideEncounter({ start: '2027-01-11T05:45:20.500Z' }, '2027-01-11T05:45:00.000Z'), false, 'the visit’s opening minute');
});

test('Drafts: the author deletes an own draft; untouched form headings count as empty', async () => {
  const { app, doctor, student } = await setup();
  try {
    const draft = createdNote(ok(await student('/notes', 'POST', { ...base, body: 'Draft to delete', status: 'Draft' })), 'Draft to delete');
    assert.equal((await doctor(`/notes/${draft.id}/void`, 'POST', { expectedVersion: draft.version })).status, 403, 'Only the author');
    assert.equal((await student(`/notes/${draft.id}/void`, 'POST', { expectedVersion: draft.version + 1 })).status, 409);
    assert.equal(noteIn(ok(await student(`/notes/${draft.id}/void`, 'POST', { expectedVersion: draft.version })), draft.id).status, 'Voided');
    const signed = createdNote(ok(await doctor('/notes', 'POST', { ...base, body: 'Signed stays' })), 'Signed stays');
    assert.equal((await doctor(`/notes/${signed.id}/void`, 'POST', { expectedVersion: signed.version })).status, 409, 'A signed note is corrected, not deleted');
  } finally { await app.close(); }
  assert.equal(noteIsEmpty(' ', 'clinical'), true);
  assert.equal(noteIsEmpty(documentTemplate('nursing'), 'nursing'), true);
  assert.equal(noteIsEmpty(documentTemplate('nursing') + 'Slept well.', 'nursing'), false);
});

test('a finished note is marked entered in error with a reason by its author or an administrator', async () => {
  const { app, doctor, resident, student } = await setup();
  try {
    const mine = createdNote(ok(await resident('/notes', 'POST', { ...base, body: 'Duplicate entry' })), 'Duplicate entry');
    const error = (client, note, values = {}) => client(`/notes/${note.id}/error`, 'POST', { expectedVersion: note.version, reason: 'Duplicate', ...values });
    assert.equal((await error(student, mine)).status, 403, 'Not another author');
    assert.equal((await error(resident, mine, { reason: ' ' })).status, 400, 'A reason is required');
    assert.equal((await error(resident, mine, { expectedVersion: mine.version + 1 })).status, 409);
    const voided = noteIn(ok(await error(resident, mine)), mine.id);
    assert.equal(voided.status, 'Voided');
    assert.equal(voided.voidReason, 'Duplicate');
    assert.equal((await error(resident, voided)).status, 409, 'Only once');
    const draft = createdNote(ok(await resident('/notes', 'POST', { ...base, body: 'Draft stays a draft', status: 'Draft' })), 'Draft stays a draft');
    assert.equal((await error(resident, draft)).status, 409, 'A draft is deleted instead');
    const other = createdNote(ok(await doctor('/notes', 'POST', { ...base, body: 'Wrong visit' })), 'Wrong visit');
    const parent = noteIn(ok(await doctor(`/notes/${other.id}/addendum`, 'POST', { body: 'Addendum goes too' })), other.id);
    const data = ok(await error(doctor, parent));
    assert.equal(noteIn(data, other.id).status, 'Voided');
    assert.equal(createdNote(data, 'Addendum goes too').status, 'Voided', 'Addenda leave with the note');
  } finally { await app.close(); }
});

test('a nursing student documents as a nurse and a mentor nurse countersigns', async () => {
  const { app, doctor, nurse } = await setup();
  try {
    ok(await doctor('/admin/users/demo-piret', 'PUT', { roles: ['nursing-student'], admin: false, headOf: null, grants: [], revokes: [], idleMinutes: null }));
    const pupil = app.client('demo-piret');
    ok(await pupil(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } }));
    const note = createdNote(ok(await pupil('/notes', 'POST', { ...base, kind: 'nursing', body: 'Student observation' })), 'Student observation');
    assert.equal(note.status, 'Awaiting signature');
    assert.equal(note.supervised, true);
    assert.equal((await doctor(`/notes/${note.id}/sign`, 'POST', { expectedVersion: note.version })).status, 403, 'The mentor is a nurse');
    assert.equal(noteIn(ok(await nurse(`/notes/${note.id}/sign`, 'POST', { expectedVersion: note.version })), note.id).status, 'Signed');
  } finally { await app.close(); }
});

test('the epicrisis anamnesis leaves out the admission plan and working diagnosis', () => {
  const body = 'Reason for admission:\nChest pain\n\nWorking diagnosis:\nACS?\n\nTreatment plan:\nAspirin, troponin\n\nObjective findings:\nBP 140/90';
  assert.equal(withoutSections(body, 'admission', ['Working diagnosis', 'Treatment plan']), 'Reason for admission:\nChest pain\n\nObjective findings:\nBP 140/90');
  assert.equal(withoutSections('Free text only', 'admission', ['Treatment plan']), 'Free text only');
});

test('a resident’s referral answer countersigned by a doctor who is not a recipient answers the referral', async () => {
  const { app, doctor, resident } = await setup();
  const cosigner = app.client('demo-siim');
  try {
    const referralId = ok(await doctor('/referrals', 'POST', { patientId, encounterId: 'current', targetType: 'colleague', targetId: 'demo-rasmus', priority: 'Routine', question: 'Please review the anticoagulation.' })).referrals.find(item => item.requesterId === 'demo-andres' && item.targetId === 'demo-rasmus').id;
    const answered = ok(await resident('/notes', 'POST', { ...base, kind: 'consultation', body: 'Continue apixaban.', referralId }));
    const note = createdNote(answered, 'Continue apixaban.');
    assert.equal(note.status, 'Awaiting signature');
    assert.equal(answered.referrals.find(item => item.id === referralId).status, 'Requested', 'not answered before the countersignature');
    const signed = ok(await cosigner(`/notes/${note.id}/sign`, 'POST', { expectedVersion: note.version }));
    assert.equal(signed.referrals.find(item => item.id === referralId).status, 'Answered');
  } finally { await app.close(); }
});

test('an unread colleague message is listed in the recipient’s My work until read', async () => {
  const { app, doctor } = await setup();
  const pharmacist = app.client('demo-apteek');
  try {
    ok(await pharmacist(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'consultation', text: 'Medication review' } }));
    ok(await pharmacist('/teamwork/messages', 'POST', { patientId, recipientId: 'demo-andres', text: 'Reduce enoxaparin: eGFR 28.' }));
    const messages = data => clinicalWorkItems({ records: data.records, state: data, user: data.currentUser, now: data.now }).filter(item => item.kind === 'message');
    const rows = messages(ok(await doctor('/workspace')));
    assert.deepEqual(rows.map(row => [row.patientId, row.label]), [[patientId, 'Reduce enoxaparin: eGFR 28.']]);
    assert.deepEqual(messages(ok(await doctor(`/teamwork/messages/${rows[0].action.sourceId}/read`, 'POST', {}))), []);
  } finally { await app.close(); }
});

test('a consult requested in a closed ED visit is answered in the current stay', () => {
  const ed = { id: 'ENC-ED', type: 'Emergency', status: 'Completed', start: '2027-03-11T06:20:00Z' };
  const ward = { id: 'ENC-WARD', type: 'Inpatient', status: 'Active', start: '2027-03-11T10:00:00Z' };
  assert.equal(composerEncounterId({ encounters: [ed, ward] }, 'ENC-ED', 'all'), 'ENC-WARD');
  assert.equal(composerEncounterId({ encounters: [ed, { ...ward, status: 'Active', id: 'ENC-OPEN' }] }, 'ENC-OPEN', 'ENC-ED'), 'ENC-OPEN');
  assert.equal(composerEncounterId({ encounters: [ed, ward] }, 'ENC-ED', 'ENC-ED'), 'ENC-ED', 'a visit the user chose stays chosen');
  // After discharge nothing is open: the latest stay, not the earlier ED visit.
  assert.equal(composerEncounterId({ encounters: [ed, { ...ward, status: 'Completed' }] }, 'ENC-ED', 'all'), 'ENC-WARD');
  assert.equal(composerEncounterId({ encounters: [] }), 'current');
});
