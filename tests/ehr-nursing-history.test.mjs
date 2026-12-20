import assert from 'node:assert/strict';
import test from 'node:test';
import { startEhr } from '../scripts/clinical-review/harness.mjs';
import { translate } from '../ehr/i18n.js';
import { patientRecords, demoNow } from '../ehr/model.js';
import { assessmentItems, balanceDay, currentShift, handoverSections, nursingDischargeSections, seedNursingEntries, suggestDiagnoses } from '../ehr/nursing.js';
import { carryHistory, historyForm, nursingAssessments, nursingFields, nursingSection, readAnamnesis } from '../ehr/history-sections.js';

const kind = 'nursing-history', patientId = 'DEMO-2048', encounterId = 'current';
const record = patientRecords.find(item => item.patient.id === patientId);
const answers = Object.fromEntries(assessmentItems.map(item => [item.id, item.options.at(-1)[0]]));
function history(lang) {
  const localize = text => translate(lang, text);
  const body = historyForm(kind).headings.map(key => localize(key) + ':\n' + nursingSection(key, answers, 'Demo ' + key, localize)).join('\n\n');
  return { kind, id: 'history', patientId, encounterId, status: 'Signed', time: demoNow, author: 'Demo', body };
}

for (const lang of ['en', 'et']) test('one nursing history retains choices and details in ' + lang, () => {
  const note = history(lang);
  const fields = nursingFields(readAnamnesis(note.body, kind));
  assert.deepEqual(fields.answers, answers);
  assert.equal(fields.details['Mobility and fall risk'], 'Demo Mobility and fall risk');
  const chart = { ...record, notes: [note] };
  const source = carryHistory(chart, encounterId, kind, seedNursingEntries);
  assert.equal(source.note.id, note.id);
  assert.equal(Object.keys(source.text).length, 8);
  assert.equal(source.text['Reason for admission'], undefined);
  assert.equal(source.text['Nursing problems'], undefined);
  assert.equal(source.answers.pain, undefined);
  assert.equal(source.answers.breathing, undefined);
  assert.equal(source.answers.mobility, 'bed');
  const assessment = nursingAssessments(chart, seedNursingEntries)[0];
  assert.ok(suggestDiagnoses(assessment.answers).includes('ND-MOB'));
  const summary = nursingDischargeSections(chart, { entries: seedNursingEntries });
  assert.equal(summary.find(item => item.id === 'transfer').lines[0].params.answer, 'Confined to bed');
  assert.equal(carryHistory({ ...record, notes: [] }, encounterId, kind, seedNursingEntries).note.id, 'NUR-SEED-1');
});

test('legacy prose, repeated headings, hidden notes and incomplete histories do not yield inferred answers', () => {
  const note = history('en');
  assert.equal(readAnamnesis('Free text', kind), null);
  assert.equal(readAnamnesis('Elimination: one\nElimination: two', kind), null);
  assert.deepEqual(nursingFields({ 'Mobility and fall risk': 'Not a choice\n- Mobility: Independent' }).answers, {});
  const notes = [{ ...note, audience: 'author-and-named' }, { ...note, addendumTo: 'other' },
    ...['Draft', 'Voided', 'Awaiting signature'].map(status => ({ ...note, status }))];
  assert.deepEqual(nursingAssessments({ notes }, []), []);
  assert.equal(carryHistory({ ...record, notes: notes.slice(1) }, encounterId, kind, []), undefined);
  assert.equal(carryHistory({ ...record, notes: [] }, encounterId, kind, [{ ...seedNursingEntries[0], patientId: 'DEMO-OTHER' }]), undefined);
});

test('a signed free-text nursing history counts as the latest assessment without inferred answers', () => {
  const note = { ...history('en'), id: 'free', body: 'Calm, walks alone, eats well.' };
  const [latest] = nursingAssessments({ notes: [note] }, []);
  assert.equal(latest.noteId, 'free');
  assert.deepEqual(latest.answers, {});
  assert.equal(latest.note, 'Calm, walks alone, eats well.');
});

test('handover excludes cancelled results and future records and lists unfinished interventions with their due times', () => {
  const since = '2026-12-04T07:00:00+02:00', future = '2026-12-04T12:00:00+02:00';
  const sections = handoverSections({ ...record, notes: [{ ...history('en'), time: future }],
    observations: ['Cancelled', 'Entered in error'].map(status => ({ time: since, status, value: 42 })) },
  { entries: seedNursingEntries, since, now: demoNow });
  assert.ok(sections.find(section => section.id === 'plan').lines.some(line => line.params?.activity && line.params.time));
  for (const id of ['results', 'notes']) assert.equal(sections.find(section => section.id === id).lines[0].params, undefined);
});

test('previous balance day and shift remain contiguous before 07:00 and across Tallinn clock changes', () => {
  for (const now of ['2026-03-29T06:45:00+03:00', '2026-10-25T06:45:00+02:00', '2026-12-04T06:45:00+02:00']) {
    const day = balanceDay('07:00', now);
    assert.equal(balanceDay('07:00', now, -1).to, day.from);
    assert.equal(currentShift('07:00', now).to, day.to);
  }
});

test('a nurse can sign one history from a reviewed assessment and cannot cite a different patient or device', async () => {
  const app = await startEhr();
  try {
    const nurse = app.client('demo-jaana'), student = app.client('demo-kai');
    const body = { kind, patientId, encounterId, body: history('et').body, status: 'Signed', copiedFrom: 'NUR-SEED-1', copyReviewed: true };
    assert.equal((await student('/notes', 'POST', body)).status, 403);
    assert.equal((await nurse('/notes', 'POST', { ...body, copyReviewed: false })).status, 400);
    assert.equal((await nurse('/notes', 'POST', { ...body, copiedFrom: 'NUR-SEED-4' })).status, 400);
    assert.equal((await nurse('/notes', 'POST', { ...body, patientId: 'DEMO-2051' })).status, 400);
    const response = await nurse('/notes', 'POST', body);
    assert.equal(response.status, 200, response.data.error);
    const chart = response.data.records.find(item => item.patient.id === patientId);
    const note = chart.notes.find(item => item.body === body.body);
    assert.equal(note.copiedFrom.id, body.copiedFrom);
    assert.equal(nursingAssessments(chart, [])[0].answers.mobility, 'bed');
  } finally { await app.close(); }
});
