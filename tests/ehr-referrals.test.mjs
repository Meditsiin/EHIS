import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { openReferrals, referralWorkItems, referralOverdue, referralLabel, visitPriority } from '../ehr/referrals.js';

const maya = 'DEMO-2048', nora = 'DEMO-2062';
const consult = { patientId: maya, encounterId: 'current', targetType: 'specialty', targetId: 'cardiology', priority: 'Urgent', question: 'New atrial fibrillation. Rate control and anticoagulation?' };

const referral = (data, id) => data.referrals.find(item => item.id === id);

test('a consult requested from an emergency visit defaults to Urgent, other visits to Routine', () => {
  const record = { encounters: [{ id: 'ed', type: 'Emergency' }, { id: 'ward', type: 'Inpatient' }] };
  assert.deepEqual(['ed', 'ward', 'unknown'].map(id => visitPriority(record, id)), ['Urgent', 'Routine', 'Routine']);
});

test('only doctors and residents send referrals, to known targets in a valid encounter', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres');
    for (const userId of ['demo-jaana', 'demo-kai', 'demo-katrin']) {
      assert.equal((await (await app.as(userId))('/referrals', 'POST', consult)).status, 403, userId);
    }
    assert.equal((await alex('/referrals', 'POST', consult, 'laboratory')).status, 403, 'The clinical workspace is required');
    for (const body of [
      { ...consult, targetId: 'neurology' }, { ...consult, targetType: 'colleague', targetId: 'demo-andres' }, { ...consult, targetType: 'colleague', targetId: 'demo-jaana' },
      { ...consult, priority: 'Whenever' }, { ...consult, question: ' ' }, { ...consult, encounterId: 'visit-referral' }, { ...consult, patientId: 'DEMO-0000' }, { ...consult, extra: true },
    ]) assert.equal((await alex('/referrals', 'POST', body)).status, 400, JSON.stringify(body));
    const riley = await app.as('demo-rasmus');
    const response = await riley('/referrals', 'POST', { ...consult, targetType: 'colleague', targetId: 'demo-siim' });
    assert.equal(response.status, 200);
    const saved = response.data.referrals[0];
    assert.equal(saved.id, 'REF-000001');
    assert.equal(saved.status, 'Requested');
    assert.equal(saved.requesterId, 'demo-rasmus');
    assert.ok(Date.parse(saved.dueAt) > Date.parse(saved.createdAt));
    const event = response.data.records.find(item => item.patient.id === maya).events.find(item => item.referralId === saved.id);
    assert.equal(event.label, 'Consultation request · Siim Pärn');
    assert.equal(event.status, 'Ordered');
  } finally { await app.close(); }
});

test('referral status transitions are limited to the recipient, the requester and the current version', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), elena = await app.as('demo-eleri'), sam = await app.as('demo-siim');
    const { id, version } = (await alex('/referrals', 'POST', consult)).data.referrals[0];
    // The cardiology recipient sees it in Tasks; the requester does not until it is answered.
    const workspace = (await elena('/workspace')).data;
    assert.deepEqual(referralWorkItems(workspace.referrals, workspace.currentUser).map(item => [item.id, item.status, item.label]), [[id, 'open', 'Consultation request · Cardiology']]);
    assert.deepEqual(referralWorkItems(workspace.referrals, { id: 'demo-andres' }), []);
    assert.equal((await sam(`/referrals/${id}/accept`, 'POST', { expectedVersion: version })).status, 403, 'Not a cardiology recipient');
    assert.equal((await alex(`/referrals/${id}/accept`, 'POST', { expectedVersion: version })).status, 403, 'The requester cannot accept');
    assert.equal((await elena(`/referrals/${id}/accept`, 'POST', { expectedVersion: 99 })).status, 409);
    assert.equal((await elena(`/referrals/${id}/accept`, 'POST', {})).status, 400);
    assert.equal((await elena('/referrals/REF-999999/accept', 'POST', { expectedVersion: 1 })).status, 404);
    let response = await elena(`/referrals/${id}/accept`, 'POST', { expectedVersion: version });
    assert.equal(response.status, 200);
    assert.equal(referral(response.data, id).status, 'Accepted');
    assert.equal((await elena(`/referrals/${id}/accept`, 'POST', { expectedVersion: version + 1 })).status, 409, 'Already accepted');
    assert.equal((await elena(`/referrals/${id}/decline`, 'POST', { expectedVersion: version + 1 })).status, 400, 'Declining needs a reason');
    assert.equal((await elena(`/referrals/${id}/acknowledge`, 'POST', { expectedVersion: version + 1 })).status, 403);
    response = await elena(`/referrals/${id}/decline`, 'POST', { expectedVersion: version + 1, reason: 'Please refer to the arrhythmia clinic.' });
    assert.equal(response.status, 200);
    assert.deepEqual([referral(response.data, id).status, referral(response.data, id).reason], ['Declined', 'Please refer to the arrhythmia clinic.']);
    // The requester now sees the decline until acknowledging it.
    const requester = (await alex('/workspace')).data;
    assert.deepEqual(referralWorkItems(requester.referrals, requester.currentUser).map(item => [item.status, item.label, item.body]), [['open', 'Referral declined · Cardiology', 'Please refer to the arrhythmia clinic.']]);
    assert.equal((await alex(`/referrals/${id}/cancel`, 'POST', { expectedVersion: version + 2 })).status, 409, 'A declined referral cannot be cancelled');
    response = await alex(`/referrals/${id}/acknowledge`, 'POST', { expectedVersion: version + 2 });
    assert.equal(response.status, 200);
    assert.equal(referralWorkItems(response.data.referrals, response.data.currentUser)[0].status, 'done');
    assert.equal((await alex(`/referrals/${id}/acknowledge`, 'POST', { expectedVersion: version + 3 })).status, 409);
    const history = (await alex(`/patients/${maya}/history`)).data.history.filter(item => item.entityId === id).map(item => [item.action, item.canRevert]);
    assert.deepEqual(history, [['referral.acknowledged', false], ['referral.declined', false], ['referral.accepted', false], ['referral.requested', false]]);
  } finally { await app.close(); }
});

test('the requester redirects an unanswered referral until it is accepted; overdue is open past the due time', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), sam = await app.as('demo-siim');
    const sent = (await alex('/referrals', 'POST', consult)).data.referrals[0];
    assert.equal(referralOverdue(sent, sent.createdAt), false);
    assert.equal(referralOverdue(sent, new Date(Date.parse(sent.dueAt) + 60000).toISOString()), true);
    assert.equal(referralOverdue({ ...sent, status: 'Answered' }, '2030-01-01T00:00:00Z'), false, 'An answered referral is never overdue');
    let response = await alex(`/referrals/${sent.id}/forward`, 'POST', { expectedVersion: sent.version, targetType: 'colleague', targetId: 'demo-siim', reason: 'No answer by the deadline' });
    assert.equal(response.status, 200);
    const moved = referral(response.data, sent.id);
    assert.deepEqual([moved.targetId, moved.forwards[0].by, moved.forwards[0].from.targetId], ['demo-siim', 'Andres Mägi', 'cardiology']);
    response = await sam(`/referrals/${sent.id}/accept`, 'POST', { expectedVersion: moved.version });
    assert.equal((await alex(`/referrals/${sent.id}/forward`, 'POST', { expectedVersion: moved.version + 1, targetType: 'specialty', targetId: 'cardiology', reason: 'Back' })).status, 403, 'After acceptance only a recipient forwards');
  } finally { await app.close(); }
});

test('a consultation note answers the referral in the same transaction', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), elena = await app.as('demo-eleri'), sam = await app.as('demo-siim');
    const { id } = (await alex('/referrals', 'POST', consult)).data.referrals[0];
    const answer = { patientId: maya, encounterId: 'current', kind: 'consultation', body: 'Start rate control. Anticoagulation advised. Fictional answer.', referralId: id };
    const notesBefore = (await alex('/workspace')).data.records.flatMap(record => record.notes).length;
    for (const [request, body, status] of [[sam, answer, 403], [elena, { ...answer, kind: 'clinical' }, 400], [elena, { ...answer, patientId: nora, encounterId: 'visit-referral' }, 400], [elena, { ...answer, referralId: 'REF-999999' }, 404]]) {
      assert.equal((await request('/notes', 'POST', body)).status, status, JSON.stringify(body));
    }
    assert.equal((await alex('/workspace')).data.records.flatMap(record => record.notes).length, notesBefore, 'A refused answer saves no note');
    // Answering from Requested accepts it implicitly.
    const response = await elena('/notes', 'POST', answer);
    assert.equal(response.status, 200);
    const note = response.data.records.flatMap(record => record.notes).find(item => item.authorId === 'demo-eleri');
    const saved = referral(response.data, id);
    assert.deepEqual([saved.status, saved.noteId, saved.answeredAt, saved.handledBy], ['Answered', note.id, note.time, 'Eleri Raud']);
    assert.equal(note.kind, 'consultation');
    assert.equal(response.data.records.find(item => item.patient.id === maya).events.find(item => item.referralId === id).status, 'Done');
    assert.equal((await elena('/notes', 'POST', answer)).status, 409, 'An answered referral is closed');
    const requester = (await alex('/workspace')).data;
    assert.deepEqual(referralWorkItems(requester.referrals, requester.currentUser).map(item => [item.status, item.label]), [['open', 'Consultation answered · Cardiology']]);
    assert.deepEqual(referralWorkItems(requester.referrals, (await elena('/workspace')).data.currentUser).map(item => item.status), ['done']);
    const history = (await alex(`/patients/${maya}/history`)).data.history;
    assert.equal(history.find(item => item.entityId === id).action, 'referral.answered');
    assert.equal(history.find(item => item.entityId === note.id).action, 'note.created');
  } finally { await app.close(); }
});

test('only the requester cancels; open outpatient referrals are listed for scheduling; reset clears referrals', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), riley = await app.as('demo-rasmus'), sam = await app.as('demo-siim');
    const outpatient = { ...consult, patientId: nora, encounterId: 'visit-referral', targetType: 'outpatient', targetId: 'internal-medicine', question: 'Clinic review of laboratory results.' };
    for (const doctor of [alex, riley]) await doctor(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    await alex('/referrals', 'POST', { ...outpatient, priority: 'Routine' });
    await riley('/referrals', 'POST', { ...outpatient, priority: 'Same day' });
    await alex('/referrals', 'POST', { ...outpatient, targetId: 'cardiology' });
    const data = (await alex('/referrals', 'POST', consult)).data;
    assert.deepEqual(openReferrals(data.referrals).map(item => item.id), ['REF-000003', 'REF-000002', 'REF-000001'], 'Most urgent first');
    assert.deepEqual(openReferrals(data.referrals, { specialtyId: 'internal-medicine', patientId: nora }).map(item => item.id), ['REF-000002', 'REF-000001']);
    assert.deepEqual(openReferrals(data.referrals, { patientId: maya }), [], 'Ward consultations are not booked');
    assert.deepEqual(openReferrals(data.referrals.map(item => item.id === 'REF-000003' ? { ...item, appointmentId: 'APT-000001' } : item)).map(item => item.id), ['REF-000002', 'REF-000001'], 'A booked referral leaves the booking queue');
    for (const request of [sam, riley]) assert.equal((await request('/referrals/REF-000001/cancel', 'POST', { expectedVersion: 1 })).status, 403, 'Recipient and other clinicians cannot cancel');
    let response = await alex('/referrals/REF-000001/cancel', 'POST', { expectedVersion: 1, reason: 'Booked elsewhere.' });
    assert.equal(response.status, 200);
    assert.deepEqual([referral(response.data, 'REF-000001').status, referral(response.data, 'REF-000001').reason], ['Cancelled', 'Booked elsewhere.']);
    assert.deepEqual(openReferrals(response.data.referrals, { specialtyId: 'internal-medicine' }).map(item => item.id), ['REF-000002']);
    assert.equal((await alex('/referrals/REF-000001/cancel', 'POST', { expectedVersion: 2 })).status, 409);
    assert.equal((await sam('/referrals/REF-000001/accept', 'POST', { expectedVersion: 2 })).status, 409, 'A cancelled referral stays closed');
    response = await alex('/reset', 'POST', { reason: 'Test reset' });
    assert.equal(response.status, 200);
    assert.deepEqual(response.data.referrals, []);
    assert.ok(!response.data.records.some(record => record.events.some(event => event.referralId)));
  } finally { await app.close(); }
});

test('a service request reaches the doctors of that specialty, not only its listed members', async () => {
  const { serviceConsultants, referralRecipients } = await import('../ehr/referrals.js');
  assert.ok(serviceConsultants('specialty', 'gastroenterology').some(person => person.id === 'demo-jaan'));
  assert.ok(referralRecipients({ targetType: 'specialty', targetId: 'gastroenterology' }).includes('demo-siim'), 'Listed members still receive it');
});

test('a recipient links a consultation note they signed earlier as the answer to the request', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), elena = await app.as('demo-eleri'), sam = await app.as('demo-siim');
    const earlier = await elena('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'consultation', body: 'Fictional bedside opinion given before the request.' });
    const note = earlier.data.records.flatMap(record => record.notes).find(item => item.authorId === 'demo-eleri' && item.kind === 'consultation');
    const { id } = (await alex('/referrals', 'POST', consult)).data.referrals[0];
    const link = (request, noteId, expectedVersion = 1) => request(`/referrals/${id}/link-note`, 'POST', { expectedVersion, noteId });
    assert.equal((await link(sam, note.id)).status, 403, 'Only a recipient links an answer');
    assert.equal((await link(alex, note.id)).status, 403, 'The requester does not answer their own request');
    assert.equal((await link(elena, 'NOTE-999999')).status, 400, 'An unknown note is refused');
    const response = await link(elena, note.id);
    assert.equal(response.status, 200);
    const saved = referral(response.data, id);
    assert.deepEqual([saved.status, saved.noteId, saved.handledBy], ['Answered', note.id, 'Eleri Raud']);
    assert.equal((await alex(`/patients/${maya}/history`)).data.history.find(item => item.entityId === id).action, 'referral.answered');
    const second = (await alex('/referrals', 'POST', consult)).data.referrals.find(item => item.status === 'Requested');
    assert.equal((await elena(`/referrals/${second.id}/link-note`, 'POST', { expectedVersion: second.version, noteId: note.id })).status, 409, 'A note answers one request');
  } finally { await app.close(); }
});

test('API: a consultation request may name a consultant of the service; every member still receives it', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const consult = { patientId: 'DEMO-2048', encounterId: 'current', targetType: 'specialty', targetId: 'cardiology', priority: 'Urgent', question: 'Rate control?' };
    assert.equal((await doctor('/referrals', 'POST', { ...consult, consultantId: 'demo-siim' })).status, 400, 'not a cardiology doctor');
    assert.equal((await doctor('/referrals', 'POST', { ...consult, targetType: 'colleague', targetId: 'demo-siim', consultantId: 'demo-siim' })).status, 400);
    const response = await doctor('/referrals', 'POST', { ...consult, consultantId: 'demo-peeter' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const saved = response.data.referrals.find(item => item.consultantId === 'demo-peeter');
    assert.match(referralLabel(saved), /^Consultation request · Cardiology · /);
    const eleri = await app.as('demo-eleri');
    assert.equal((await eleri(`/referrals/${saved.id}/accept`, 'POST', { expectedVersion: saved.version })).status, 200, 'another member of the service still answers it');
  } finally { await app.close(); }
});
