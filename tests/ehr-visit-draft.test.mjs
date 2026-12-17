import test from 'node:test';
import assert from 'node:assert/strict';
import { createAi } from '../server/ehr-ai.mjs';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { earlierHistories, readAnamnesis, backgroundSummary, medicalHistoryPrefill, historyComparison, noteNarrative, savedHistoryComparison } from '../ehr/anamnesis.js';
import { documentTemplate, documentationTypes } from '../ehr/documents.js';
import { noteTemplate } from '../ehr/emergency.js';
import { translate } from '../ehr/i18n.js';
import { visitDraftOptions } from '../ehr/chat-voice.js';
import { visitRequest, visitResult, editResult } from '../server/ehr-visit-draft.mjs';
import { patientRecords } from '../ehr/model.js';

test('Eia defaults to one medical history per department stay, respecting the author and draft', () => {
  const doctor = { role: 'doctor', id: 'demo-eleri' };
  const visit = { id: 'current', type: 'Inpatient', status: 'Active', departmentVisit: 1 };
  const history = { id: 'history', kind: 'medical-history', encounterId: visit.id, status: 'Signed', historyVisit: 'ward:1' };
  const record = { patient: { id: 'DEMO-2048' }, notes: [{ ...history, historyVisit: 'ward:0' }] };
  const options = (user = doctor, kind) => visitDraftOptions(user, record, visit, [], kind);
  assert.equal(options().kind, 'medical-history');
  assert.equal(options(doctor, 'procedure').kind, 'procedure');
  assert.equal(options({ ...doctor, documentAccess: { 'medical-history': 'read' } }).kind, 'clinical');
  record.notes.push(history);
  assert.equal(options().kind, 'clinical');
  assert.equal(options(doctor, 'medical-history').kind, 'clinical');
  assert.ok(!options().types.some(type => type.id === 'medical-history'));
  assert.equal(options({ role: 'nurse' }).kind, 'nursing-history');
  history.status = 'Voided';
  assert.equal(options().kind, 'medical-history');
  assert.equal(visitDraftOptions(doctor, record, { ...visit, type: 'Outpatient' }).kind, 'outpatient');
});

test('Eia selects consultation notes only for an open consultation on this patient and encounter', () => {
  const user = { role: 'doctor', id: 'demo-eleri' };
  const record = { patient: { id: 'DEMO-2048' }, notes: [] };
  const visit = { id: 'current', type: 'Inpatient', status: 'Active' };
  const request = { patientId: record.patient.id, encounterId: visit.id, targetType: 'colleague', targetId: user.id, status: 'Requested' };
  const kind = (changes, author = user) => visitDraftOptions(author, record, visit, [{ ...request, ...changes }]).kind;
  assert.equal(kind({}), 'consultation');
  record.notes.push({ id: 'history', encounterId: visit.id, kind: 'medical-history', status: 'Signed' });
  assert.equal(kind({ status: 'Accepted', handledById: user.id, routing: { recipientIds: [user.id] } }), 'consultation');
  assert.equal(kind({ targetType: 'specialty', targetId: 'cardiology', consultantId: user.id }), 'consultation');
  assert.equal(kind({ targetType: 'specialty', targetId: 'cardiology', consultantId: 'demo-peeter' }), 'clinical');
  assert.equal(kind({ status: 'Accepted', handledById: 'demo-peeter' }), 'clinical');
  assert.equal(kind({ patientId: 'DEMO-2062' }), 'clinical');
  assert.equal(kind({ encounterId: 'previous' }), 'clinical');
  assert.equal(kind({ status: 'Answered' }), 'clinical');
  assert.equal(kind({ requesterId: user.id }), 'clinical');
  assert.equal(kind({}, { ...user, documentAccess: { consultation: 'read' } }), 'clinical');
});

test('saved structured notes show their filled sections, while other text stays as written', () => {
  const show = (body, kind = 'medical-history') => noteNarrative({ kind, body, version: 1 });
  const html = show('Kaebused:\n**Pain** <b>\n\nFamily history:\n\nAssessment and plan: Rest\nAllergies: none');
  assert.deepEqual([...html.matchAll(/<h3>(.*?)<\/h3>/g)].map(match => match[1]), ['Complaints', 'Assessment and plan']);
  assert.match(html, /<strong>Pain<\/strong> &lt;b&gt;/);
  assert.match(html, /Allergies: none/);
  const titles = value => [...value.matchAll(/<h3>(.*?)<\/h3>/g)].map(match => match[1]);
  for (const { id, sections } of documentationTypes.filter(type => type.sections)) for (const language of ['en', 'et']) {
    const body = documentTemplate(id, text => translate(language, text)).replaceAll(':\n', ':\nText\n');
    assert.deepEqual(titles(show(body, id)), sections, id + ' ' + language);
  }
  const letter = { emergency: [{ encounterId: 'current', transferLetter: { hospital: 'Demo hospital', reason: 'Further care' } }] };
  const admission = show(noteTemplate(letter, 'current', 'admission').replace('Complaints:\n', 'Complaints:\nPain\n'), 'admission');
  assert.deepEqual(titles(admission), ['Complaints']);
  assert.match(admission, /Transfer letter:[\s\S]*Demo hospital[\s\S]*<h3>Complaints/);
  for (const [body, kind] of [['Free text about Complaints: one'], ['Complaints: one\nComplaints: two'], ['Complaints:\n'], ['Complaints: one', 'clinical']]) {
    const plain = show(body, kind);
    assert.doesNotMatch(plain, /<h3>/);
    assert.match(plain, /Complaints:/);
  }
});

test('anamnesis reads both languages, keeps earlier signed history and isolates the current illness', () => {
  const prior = { id: 'one', kind: 'medical-history', encounterId: 'earlier', author: 'Demo', status: 'Signed',
    time: '2026-01-10T10:00:00Z', body: 'Kaebused:\nOld complaint\n\nHaiguse anamnees: Prior illness\nRavimid ja allergiad:\nOld list\nPerekonna anamnees:\nEarlier family\nSotsiaalne anamnees: Earlier social' };
  const latest = { ...prior, id: 'two', encounterId: 'current', time: '2026-12-03T10:00:00Z', body: 'History of present illness:\nCurrent illness\nFamily history: Latest family' };
  const record = { encounters: [{ id: 'current', start: '2026-12-02T10:00:00Z' }], notes: [prior, latest,
    ...['Draft', 'Awaiting signature', 'Voided'].map(status => ({ ...latest, status, time: '2026-12-04T10:00:00Z', body: 'Social history: Hidden' }))] };
  assert.doesNotMatch(documentTemplate('medical-history'), /Medications and allergies/);
  assert.equal(readAnamnesis(prior.body)['Medications and allergies'], 'Old list');
  assert.equal(readAnamnesis('Do not replace free text'), null);
  assert.equal(readAnamnesis('Complaints: one\nComplaints: two'), null);
  assert.deepEqual(earlierHistories(record, 'current').map(x => x.note.id), ['one']);
  const summary = backgroundSummary(record, value => value);
  assert.match(summary, /Latest family/);
  assert.match(summary, /Earlier social/);
  assert.doesNotMatch(summary, /Old list|Earlier family|Prior illness|Current illness|Hidden/);
  const illness = backgroundSummary(record, value => value, 'current');
  assert.match(illness, /Current illness/);
  assert.doesNotMatch(illness, /Prior illness/);
  assert.equal(backgroundSummary(record, value => value, 'new'), '');
});

test('a ward stay shows its linked ER history alongside the ward account, excluding cancelled transfers and drafts', () => {
  const er = patientRecords.find(item => item.patient.id === 'DEMO-2051').notes.find(note => note.id === 'leo-er-history');
  assert.equal(er.status, 'Signed');
  assert.equal(er.historySetting, 'emergency');
  assert.equal(Object.keys(readAnamnesis(er.body)).length, 7);
  const ward = { ...er, id: 'later', historySetting: 'ward', time: '2026-11-28T10:00:00+02:00', body: 'History of present illness: Ward interview' };
  const record = {
    emergency: [{ encounterId: 'ED', transfer: { admissionId: 'current' } }],
    notes: [{ ...er, encounterId: 'ED' }, ward, { ...ward, id: 'other', encounterId: 'other' },
      { ...ward, id: 'draft', status: 'Draft' }, { ...ward, id: 'addendum', addendumTo: ward.id }],
  };
  const summary = () => backgroundSummary(record, value => value, 'current');
  assert.match(summary(), /Ward history[\s\S]*ER history[\s\S]*Ward interview/);
  assert.doesNotMatch(summary(), /data-note="(other|draft|addendum)"/);
  assert.doesNotMatch(backgroundSummary(record, value => value, 'ED'), /Ward interview/);
  record.emergency[0].transfer.cancelledAt = '2026-11-27T09:00:00+02:00';
  assert.doesNotMatch(summary(), /ER history/);
});

test('new medical histories use all seven fields in a stay and only background between admissions', () => {
  const er = patientRecords.find(item => item.patient.id === 'DEMO-2051').notes.find(note => note.id === 'leo-er-history');
  const record = {
    encounters: [
      { id: 'ED', type: 'Emergency', start: '2026-11-27T08:00:00+02:00' },
      { id: 'ward', type: 'Inpatient', start: '2026-11-27T10:00:00+02:00' },
      { id: 'later', type: 'Inpatient', start: '2026-12-11T08:00:00+02:00' },
    ],
    emergency: [{ encounterId: 'ED', transfer: { admissionId: 'ward' } }],
    notes: [{ ...er, encounterId: 'ED' }],
  };
  const fill = (id, body = documentTemplate('medical-history')) => medicalHistoryPrefill(record, id, body, text => text);
  const fields = readAnamnesis(er.body);
  assert.deepEqual(readAnamnesis(fill('ward').body), fields);
  assert.deepEqual(readAnamnesis(fill('later').body), Object.fromEntries(['Past medical history', 'Family history', 'Social history'].map(key => [key, fields[key]])));
  assert.equal(fill('unknown'), undefined);
  assert.equal(fill('ward', 'Leave free text alone'), undefined);
  const updated = { ...er, id: 'revised', encounterId: 'ward', time: '2026-11-27T11:00:00+02:00', body: 'Kaebused: Täpsustatud\nVarasemad haigused: **Updated**\nHinnang ja plaan: Uus' };
  record.notes.push(updated, ...[{ status: 'Draft' }, { status: 'Voided' }, { status: 'Awaiting signature' }, { audience: 'author-and-named' }, { addendumTo: updated.id }]
    .map(extra => ({ ...updated, id: 'excluded', body: 'Complaints: Excluded', ...extra })));
  const prepared = fill('ward', 'Complaints: Dictated complaint');
  assert.equal(prepared.note.id, updated.id);
  assert.deepEqual(readAnamnesis(prepared.body), { Complaints: 'Dictated complaint', 'Past medical history': '**Updated**', 'Assessment and plan': 'Uus' });
  assert.deepEqual(readAnamnesis(fill('later').body), { 'Past medical history': '**Updated**' });
  record.notes = record.notes.filter(note => note.id === 'excluded');
  assert.equal(fill('ward'), undefined);
  assert.equal(fill('later'), undefined);
});

test('history comparisons show changed sections and never render raw markup or compare a future or voided account', () => {
  const prior = { id: 'ED', kind: 'medical-history', encounterId: 'ward', status: 'Signed', time: '2026-12-03T08:30:00Z',
    author: 'Demo', body: 'Complaints: Old complaint\nFamily history: Same' };
  const latest = { ...prior, id: 'new', time: '2026-12-03T10:00:00Z', body: 'Kaebused: <demo> complaint\nPerekonna anamnees: Same' };
  const record = { notes: [prior, latest] };
  const compare = note => savedHistoryComparison(record, note, value => value);
  assert.equal(compare(prior), '');
  const diff = compare(latest);
  assert.match(diff, /<del>Old<\/del>/);
  assert.match(diff, /<ins>&lt;demo&gt;<\/ins>/);
  assert.doesNotMatch(diff, /<demo>|Same/);
  latest.copiedFrom = { id: prior.id };
  prior.status = 'Voided';
  assert.equal(compare(latest), '');
  assert.equal(compare(prior), '');
  assert.doesNotMatch(historyComparison({}, {}), /<ins>|<del>/);
});

test('a late entry remains part of its earlier admission and cannot supply current complaints', () => {
  const prior = { id: 'late', kind: 'medical-history', encounterId: 'earlier', status: 'Signed',
    time: '2026-12-03T08:30:00Z', body: 'Complaints: Old complaint\nSocial history: Earlier social' };
  const record = { notes: [prior], encounters: [
    { id: 'earlier', start: '2026-10-12T10:00:00Z' }, { id: 'current', start: '2026-11-09T08:00:00Z' },
  ] };
  assert.deepEqual(earlierHistories(record, 'current').map(x => x.note.id), ['late']);
  assert.equal(backgroundSummary(record, value => value, 'current'), '');
  assert.doesNotMatch(backgroundSummary(record, value => value), /Old complaint/);
});

const transcript = 'I have a headache. I take Metformin 500 mg. My doctor confirmed hypertension.';
const raw = {
  sections: [{ heading: 'Complaints', text: 'Peavalu', quote: 'I have a headache.' },
    { heading: 'Objective findings', text: 'Unsubstantiated', quote: 'Never said' }],
  medicines: [{ name: 'Metformin', dose: '500 mg', current: true, quote: 'I take Metformin 500 mg.' },
    { name: 'Metformin', dose: '500 mg', current: true, quote: 'Metformin 500 mg' },
    { name: 'Other', dose: '', current: true, quote: 'I take Metformin 500 mg.' },
    { name: 'Other', dose: '', current: false, quote: 'Other' }],
  diagnoses: [{ code: 'I10', asserted: true, quote: 'My doctor confirmed hypertension.' },
    { code: 'Z999999', asserted: true, quote: 'I have a headache.' }, { code: 'I10', asserted: false, quote: 'headache' }],
};

test('visit extraction requires transcript evidence and respects home list and diagnosis rights', () => {
  const data = { headings: ['Complaints', 'Objective findings'], language: 'et', transcript,
    record: { diagnoses: [] }, encounterId: 'current', kind: 'medical-history' };
  const limited = visitResult(raw, { ...data, user: { permissions: [] } });
  const request = visitRequest({ permissions: [] }, data.headings, 'et', transcript);
  assert.deepEqual(request.schema.required, ['sections', 'checks']);
  assert.match(request.system, /state each intended action directly/);
  assert.match(request.system, /Never put comments/);
  const flagged = visitResult({ ...raw, checks: [
    { heading: 'Complaints', quote: 'I have a headache.' }, { heading: 'Complaints', quote: 'Not said' },
    { heading: 'Unknown', quote: 'Metformin' },
  ] }, { ...data, user: { permissions: [] } });
  assert.deepEqual(flagged.checks, [{ label: 'Kaebused', quote: 'I have a headache.' }]);
  assert.equal(flagged.sections[0].text, 'Peavalu');
  assert.deepEqual(limited.medicines, []);
  assert.deepEqual(limited.diagnoses, []);
  assert.equal(limited.sections.length, 1);
  assert.equal(limited.sections[0].label, 'Kaebused');
  const doctor = visitResult(raw, { ...data, user: { role: 'doctor' } });
  assert.deepEqual(doctor.medicines, [ { name: 'Metformin', dose: '500 mg', quote: raw.medicines[0].quote } ]);
  assert.deepEqual(doctor.diagnoses.map(row => row.code), ['I10']);
  const changed = visitResult({ ...raw, medicines: [{ ...raw.medicines[0], dose: '250 mg' }] },
    { ...data, user: { role: 'doctor' }, record: { diagnoses: [{ encounterId: 'current', code: 'I10', status: 'Active' }] } });
  assert.equal(changed.medicines[0].dose, '');
  assert.deepEqual(changed.diagnoses, []);
  for (const [spoken, partial] of [['1500 mg', '500 mg'], ['0,5 mg', '5 mg']]) {
    const quote = 'I take Metformin ' + spoken;
    const draft = visitResult({ medicines: [{ ...raw.medicines[0], dose: partial, quote }] },
      { ...data, transcript: quote, user: { role: 'doctor' } });
    assert.equal(draft.medicines[0].dose, '');
  }
});

test('voice edits use exact, unique targets, verbatim evidence and one change per section', () => {
  const values = ['Headache', 'Once. Once.'];
  const instruction = 'Change headache to morning headache.';
  const change = { index: 0, before: 'Headache', after: 'Morning headache', quote: instruction };
  assert.deepEqual(editResult({ changes: [change] }, values, instruction), [{ index: 0, before: 'Headache', after: 'Morning headache' }]);
  for (const extra of [{ index: 9 }, { quote: 'Never said' }, { before: 'Missing' }, { index: 1, before: 'Once' }, { after: '' }]) {
    assert.deepEqual(editResult({ changes: [{ ...change, ...extra }] }, values, instruction), []);
  }
  assert.deepEqual(editResult({ changes: [change, change] }, values, instruction), []);
  assert.deepEqual(editResult({ changes: [{ ...change, before: '' }] }, [change.after], instruction), []);
});

test('assistant recording requires consent, a permitted model and a readable chart, and visit drafts reopen as private history', async () => {
  const db = new PostgresDatabase(':memory:');
  const requests = [], sent = [], disclosed = [];
  try {
    const ai = createAi(db, { roles: () => [{ id: 'doctor', basedOn: 'doctor' }],
      settings: () => ({ aiProvider: 'anthropic', aiModel: 'claude-haiku-5-5' }), seal: () => 'ab'.repeat(32),
      fail(status, message) { throw Object.assign(new Error(message), { status }); }, fields() {}, text: v => v,
      json: async req => req.body, send: (res, status, body) => sent.push(body), event() {},
      canRead: (_, id) => id === 'DEMO-2048', presentedWorkspace: () => ({ records: patientRecords }),
      disclose: (...args) => disclosed.push(args), providers: { anthropic: async request => {
        requests.push(request);
        if (request.schema.properties.changes) return { changes: [{ index: 0, before: 'Peavalu', after: 'Hommikune peavalu', quote: 'Hommikune peavalu' }] };
        return raw;
      } } });
    const doctor = { id: 'demo-doctor', hospitalId: 'central', role: 'doctor', roles: ['doctor'], baseRoles: ['doctor'] };
    const call = (path, body, user = doctor) => ai.handle({ method: 'POST', body }, {}, path, user, {});
    const chart = { patientId: 'DEMO-2048', encounterId: 'current' };
    const audio = { ...chart, mode: 'conversation', recordingConsent: true };
    const visit = { ...chart, text: transcript, language: 'et', kind: 'medical-history', model: 'claude-haiku-5-5', effort: 'low',
      chatId: '11111111-2222-4333-8444-555555555555' };
    await assert.rejects(call('/ai/assistant-audio', { ...audio, recordingConsent: false }), { status: 400 });
    await assert.rejects(call('/ai/assistant-audio', { ...audio, mode: 'unknown' }), { status: 400 });
    await assert.rejects(call('/ai/assistant-audio', { ...audio, patientId: 'denied' }), { status: 403 });
    await assert.rejects(call('/ai/assistant-audio', audio, { ...doctor, roles: [] }), { status: 403 });
    await assert.rejects(call('/ai/visit-draft', { ...visit, encounterId: 'denied' }), { status: 400 });
    await assert.rejects(call('/ai/visit-draft', { ...visit, kind: 'nursing' }), { status: 403 });
    await assert.rejects(call('/ai/visit-draft', { ...visit, patientId: 'denied' }), { status: 403 });
    await assert.rejects(call('/ai/visit-draft', { ...visit, model: 'unavailable' }), { status: 403 });
    const edit = { ...chart, text: 'Hommikune peavalu', kind: visit.kind, language: visit.language, model: visit.model, effort: visit.effort,
      values: ['Peavalu'], active: 0 };
    await assert.rejects(call('/ai/visit-edit', { ...edit, values: ['Wrong', 'Length'] }), { status: 400 });
    await assert.rejects(call('/ai/visit-edit', { ...edit, active: 9 }), { status: 400 });
    await assert.rejects(call('/ai/visit-edit', { ...edit, patientId: 'denied' }), { status: 403 });
    await assert.rejects(call('/ai/visit-edit', { ...edit, kind: 'nursing' }), { status: 403 });
    await assert.rejects(call('/ai/visit-edit', { ...edit, model: 'unavailable' }), { status: 403 });
    assert.equal(requests.length, 0);
    await call('/ai/visit-draft', visit);
    assert.equal(requests.length, 1);
    assert.equal(disclosed.length, 1);
    assert.deepEqual(Object.keys(JSON.parse(requests[0].prompt)), ['headings', 'transcript']);
    assert.equal(sent.at(-1).visit.sections.length, 1);
    await call('/profile/chat-history', { action: 'open', ...chart, id: visit.chatId });
    assert.equal(sent.at(-1).turns[0].question, transcript);
    assert.equal(sent.at(-1).turns[0].result.visit.medicines[0].name, 'Metformin');
    await call('/ai/visit-edit', edit);
    assert.equal(disclosed.length, 2);
    assert.deepEqual(sent.at(-1), { changes: [{ index: 0, before: 'Peavalu', after: 'Hommikune peavalu' }] });
    assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM ai_chats').all()), /headache|Metformin|Hommikune/);
  } finally { db.close(); }
});
