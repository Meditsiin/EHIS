import assert from 'node:assert/strict';
import test from 'node:test';
import { courtNoticePayload, involuntaryDetails, permittedEnd } from '../ehr/specialties.js';
import { courtNoticeText, safetyReviewDetails } from '../ehr/specialties-view.js';

test('court details and a new notice use the extension while a sent notice retains the original decision', () => {
  const record = { patient: { name: 'Fictional Patient', personalCode: 'DEMO' } };
  const original = {
    kind: 'involuntary',
    values: { basis: 'Emergency decision (up to 48 hours)', start: '2026-03-11T12:00:00Z' },
    entries: [],
    messages: [],
  };
  const at = '2026-03-11T15:00:00Z';
  const sent = { key: 'courtNotice', to: 'Demo court', payload: courtNoticePayload(original, record, at) };
  const extension = { courtOrder: 'DEMO-1', until: '2026-04-09' };
  const extended = { ...original, extension, messages: [sent] };
  assert.deepEqual(involuntaryDetails(extended), { basis: 'Court order', courtOrder: 'DEMO-1', courtUntil: '2026-04-09' });
  const preview = courtNoticePayload(extended, record, '2026-03-12T12:00:00Z');
  assert.equal(preview.values.basis, 'Court order');
  assert.equal(preview.permittedUntil, permittedEnd(extended));
  assert.notEqual(preview.permittedUntil, sent.payload.permittedUntil);
  const savedText = courtNoticeText(extended, record, String, []);
  assert.ok(savedText.includes(original.values.basis));
  assert.ok(savedText.includes('2026-03-13'));
  assert.ok(!savedText.includes('2026-04-09'));
});

test('a later safety review shows the latest recorded risk and keeps the last scheduled deadline', () => {
  const reviewAt = '2026-03-13T10:00:00Z';
  const plan = { values: { reviewAt }, entries: [] };
  assert.equal(safetyReviewDetails(plan), null);
  const first = { time: '2026-03-12T10:00:00Z', riskLevel: 'Medium', nextReview: '2026-03-15T10:00:00Z' };
  const last = { time: '2026-03-14T10:00:00Z', riskLevel: 'Low' };
  assert.deepEqual(safetyReviewDetails({ ...plan, entries: [first] }), { latest: first, nextReview: first.nextReview });
  assert.deepEqual(safetyReviewDetails({ ...plan, entries: [first, last] }), { latest: last, nextReview: first.nextReview });
  assert.deepEqual(safetyReviewDetails({ ...plan, entries: [last] }), { latest: last, nextReview: reviewAt });
});
