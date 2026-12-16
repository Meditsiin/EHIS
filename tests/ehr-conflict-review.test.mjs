import test from 'node:test';
import assert from 'node:assert/strict';
import { changedFields, submittedFields } from '../ehr/conflict-review.js';

test('three-way review distinguishes independent changes, identical edits and overlaps', () => {
  const base = { a: 'original', b: 'original', c: '', d: 'same', items: ['a', 'b'], enabled: false };
  const mine = { ...base, a: 'local', b: 'my edit', d: 'both', items: ['a'] };
  const saved = { ...base, b: 'their edit', c: 'saved', d: 'both', items: ['b', 'a'], enabled: true, internal: 'other' };
  assert.deepEqual(changedFields(base, mine, saved), [
    { key: 'b', mine: 'my edit', saved: 'their edit', overlap: true },
    { key: 'c', mine: '', saved: 'saved', overlap: false },
    { key: 'items', mine: ['a'], saved: ['b', 'a'], overlap: true },
    { key: 'enabled', mine: false, saved: true, overlap: false },
  ]);
  assert.deepEqual(changedFields(base, mine, mine), []);
});

test('shared conflict fallback compares submitted values without exposing unrelated record fields', () => {
  const mine = { patientId: 'DEMO-1', expectedVersion: 1, title: 'Local', label: 'same', password: 'a' };
  const latest = { patientId: 'DEMO-1', version: 2, title: 'Saved', label: 'same', password: 'b', private: 'other', status: 'Signed' };
  assert.deepEqual(submittedFields(mine, latest), [
    { key: 'title', mine: 'Local', saved: 'Saved' },
    { key: 'status', mine: undefined, saved: 'Signed' },
  ]);
  assert.deepEqual(submittedFields(
    { plan: { title: 'Local', accessToken: 'a', signature: 'a' }, items: [{ id: 1 }] },
    { plan: { title: 'Saved', accessToken: 'b', signature: 'b', other: 'private' }, items: [{ id: 2 }] },
  ), [{ key: 'plan · title', mine: 'Local', saved: 'Saved' }]);
});
