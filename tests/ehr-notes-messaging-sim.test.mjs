// Fixes from the hospital simulation: note event times, colleague messages in My work, command feedback, default encounter.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chartEncounterId } from '../ehr/adt.js';
import { clinicalWorkItems } from '../ehr/clinical-worklist.js';
import { documentTemplate } from '../ehr/documents.js';
import { parseCommand } from '../ehr/model.js';
import { matchingStaff } from '../ehr/staff-search.js';

const maya = 'DEMO-2048';

test('a note keeps the chosen event time for its chart row and title; future times get their own message', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    const { now } = (await nurse('/workspace')).data;
    const eventTime = new Date(Date.parse(now) - 25 * 3600000).toISOString();
    const saved = await nurse('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'nursing', body: 'Fall at night, reviewed.', eventTime });
    assert.equal(saved.status, 200, saved.data.error);
    const record = saved.data.records.find(item => item.patient.id === maya);
    const note = record.notes.find(item => item.body === 'Fall at night, reviewed.');
    assert.equal(note.eventTime, eventTime);
    assert.notEqual(note.time, eventTime, 'The recording time is kept separately');
    assert.equal(record.events.find(event => event.noteId === note.id).time, eventTime, 'The chart row sits at the event time');
    assert.equal(note.noteDate, new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Tallinn' }).format(new Date(eventTime)));
    const future = await nurse('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'nursing', body: 'Later.', eventTime: new Date(Date.parse(now) + 3600000).toISOString() });
    assert.equal(future.status, 400);
    assert.equal(future.data.error, 'The time cannot be in the future.');
    const old = await nurse('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'nursing', body: 'Older.', eventTime: new Date(Date.parse(now) - 8 * 86400000).toISOString() });
    assert.equal(old.data.error, 'Choose an event time within the last 7 days.');
  } finally { await app.close(); }
});

test('an unread colleague message appears in the recipient My work until read', async () => {
  const app = await fixture();
  try {
    const pharmacist = await app.as('demo-apteek'), doctor = await app.as('demo-andres');
    assert.equal((await pharmacist(`/patients/${maya}/access`, 'POST', { reason: { kind: 'consultation', text: 'Medication review' } })).status, 200);
    const sent = await pharmacist('/teamwork/messages', 'POST', { patientId: maya, recipientId: 'demo-andres', text: 'Reduce enoxaparin: eGFR 28.' });
    assert.equal(sent.status, 200, sent.data.error);
    const work = data => clinicalWorkItems({ records: data.records, state: data, user: data.currentUser, now: data.now }).filter(item => item.kind === 'message');
    const before = (await doctor('/workspace')).data, rows = work(before);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].patientId, maya);
    assert.equal(rows[0].label, 'Reduce enoxaparin: eGFR 28.');
    assert.equal(rows[0].detail, 'Kadri Kask');
    const read = await doctor(`/teamwork/messages/${rows[0].action.sourceId}/read`, 'POST', {});
    assert.equal(read.status, 200, read.data.error);
    assert.equal(work(read.data).length, 0);
  } finally { await app.close(); }
});

test('notes awaiting countersignature name their type and author in the supervisor queue', () => {
  const user = { id: 'demo-andres', name: 'Andres Mägi', role: 'doctor' };
  const record = { patient: { id: 'P1', name: 'P1', location: { setting: 'Inpatient', ward: 'Ward 4B' } }, encounters: [{ id: 'current', status: 'Active', type: 'Inpatient' }], observations: [], events: [], imaging: [], medications: [],
    notes: [{ id: 'N1', encounterId: 'current', kind: 'physiotherapy', title: 'Physiotherapy note · 10 Dec 2026', status: 'Awaiting signature', authorId: 'demo-rasmus', author: 'Rasmus Kuusk', canSign: true, time: '2026-12-10T08:00:00Z' }] };
  const [row] = clinicalWorkItems({ records: [record], state: { currentUser: user, tasks: [], orders: [], staffUpdates: [] }, user, now: '2026-12-10T10:00:00Z' });
  assert.deepEqual([row.label, row.detail, row.actionLabel], ['Physiotherapy note', 'Rasmus Kuusk', 'Review and sign']);
});

test('a ward patient chart opens on the admission even while an earlier ED visit is still active', () => {
  const record = { encounters: [{ id: 'ENC-ED', type: 'Emergency', status: 'Active' }, { id: 'ENC-WARD', type: 'Inpatient', status: 'Active' }] };
  assert.equal(chartEncounterId(record), 'ENC-WARD');
  assert.equal(chartEncounterId({ encounters: [{ id: 'ENC-ED', type: 'Emergency', status: 'Active' }] }), 'ENC-ED');
});

test('commands explain interactions; staff search matches full names and specialty; physiotherapy has headings', () => {
  assert.equal(parseCommand('show interactions').type, 'clarify');
  const people = [{ id: 'a', name: 'Siim Pärn', role: 'doctor', specialty: 'Infectious diseases' }, { id: 'b', name: 'Liis Saar', role: 'doctor', specialty: 'Anaesthesiology' }];
  assert.deepEqual(matchingStaff(people, 'Siim Pärn').map(person => person.id), ['a']);
  assert.deepEqual(matchingStaff(people, 'infectious').map(person => person.id), ['a']);
  for (const heading of ['Mobility level', 'Walking aid', 'Orthostatic symptoms', 'Precautions', 'Plan']) assert.ok(documentTemplate('physiotherapy').includes(heading + ':'), heading);
});
