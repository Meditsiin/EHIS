import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patientResources } from '../server/ehr-fhir.mjs';
import { downtimeHtml } from '../server/ehr-ops.mjs';

const notes = ['Signed', 'Draft', 'Awaiting signature', 'Voided'].map((status, i) => ({ id: `note-${i}`, title: status, status, time: '2026-01-01T10:00:00Z', author: 'Author', body: `body ${status}` }));
const record = { patient: { id: 'P1', name: 'Test Patient', personalCode: '1', dob: '2000-01-01', location: {} }, encounters: [], notes, medications: [] };

test('FHIR excludes unfinished notes while keeping signed and entered-in-error records', () => {
  const docs = patientResources(record).filter(row => row.resourceType === 'DocumentReference');
  assert.deepEqual(docs.map(row => [row.type.text, row.status]), [['Signed', 'current'], ['Voided', 'entered-in-error']]);
});

test('downtime snapshot excludes unfinished, voided and private notes', () => {
  const snapshot = { records: [{ ...record, notes: [...notes, { ...notes[0], id: 'private', body: 'private body', audience: 'author-and-named' }] }] };
  const html = downtimeHtml(snapshot, { name: 'User' });
  assert.match(html, /body Signed/);
  for (const body of ['body Draft', 'body Awaiting signature', 'body Voided', 'private body']) assert.ok(!html.includes(body));
});
