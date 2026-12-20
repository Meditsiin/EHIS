import test from 'node:test';
import assert from 'node:assert/strict';
import { roomAssignmentReview } from '../server/ehr-room-assignments.mjs';

const at = hour => new Date(Date.UTC(2026, 11, 1, hour)).toISOString();
const bed = (number, ward = 'Ward A') => ({ setting: 'Inpatient', ward, bed: number });
const active = hour => ({ type: 'Inpatient', status: 'Active', start: at(hour), end: at(hour) });
const closed = (start, end, dischargeLocation) => ({ ...active(start), status: 'Completed', end: at(end), dischargeLocation });
const record = (id, location, ...encounters) => ({ patient: { id, location }, encounters });
const move = (id, hour, before, after) => ({ patientId: 'index', id, entityType: 'location', time: at(hour), before, after });
const review = (records, moves = []) => roomAssignmentReview(records, moves, 'index', at(2), at(12));
const first = bed('10-1'), second = bed('Bed 10-2'), icu = bed('1', 'ICU');
const index = record('index', first, active(0));

test('historical overlap uses effective transfer time, ward, room and provider', () => {
  const records = [
    record('index', icu, active(0)),
    record('left', null, closed(1, 5, second)),
    record('stayed', second, active(5)),
    record('late', second, active(7)),
    record('ward', bed('10-3', 'Ward B'), active(0)),
    record('room', bed('11-1'), active(0)),
    record('provider', second, { ...active(0), providerId: 'other' }),
  ];
  const moves = [{ ...move(1, 9, first, icu), at: at(7) }];
  assert.deepEqual(review(records, moves), {
    segments: [
      { ward: 'Ward A', bed: '10-1', from: at(2), to: at(7) },
      { ward: 'ICU', bed: '1', from: at(7), to: at(12) },
    ],
    matches: [
      { patientId: 'left', ward: 'Ward A', bed: 'Bed 10-2', from: at(2), to: at(5) },
      { patientId: 'stayed', ward: 'Ward A', bed: 'Bed 10-2', from: at(5), to: at(7) },
    ],
    incomplete: false,
  });
});

test('readmission and day care conversion leave gaps and respect the reset boundary', () => {
  const converted = { ...active(6), typeChanges: [{ from: 'Outpatient', at: at(8) }] };
  const other = record('other', second, converted, closed(0, 4, second));
  const result = review([index, other], [
    move(3, 14, first, icu), { id: 2, patientId: 'index', action: 'workspace.reset' }, move(1, 3, icu, first),
  ]);
  assert.equal(result.incomplete, false);
  assert.deepEqual(result.matches.map(item => [item.from, item.to]), [[at(2), at(4)], [at(8), at(12)]]);
});

test('missing discharge bed, pending placement, conflicting revisions and overlapping stays are uncertain', () => {
  const other = record('other', second, active(1));
  for (const source of [
    record('index', null, closed(1, 9)),
    record('index', bed(null), active(1)),
    record('index', first, active(1), closed(0, 4, first)),
    record('index', first),
  ]) assert.deepEqual(review([source, other]), { segments: [], matches: [], incomplete: true });
  const result = review([index, other], [move(1, 4, first, icu)]);
  assert.equal(result.incomplete, true);
  assert.deepEqual(result.matches.map(item => item.to), [at(4)]);
  assert.equal(review([index], [move(2, 4, first, icu), move(3, 3, icu, first)]).segments.length, 0);
});

test('temporary trips keep a bed and cancelled or outpatient cases never create assignments', () => {
  const result = review([index, record('other', null, { ...closed(1, 8, second), type: 'Outpatient' },
    { ...closed(1, 8, second), status: 'Cancelled' })], [move(1, 4, first, { ...first, away: { place: 'Test' } })]);
  assert.deepEqual(result, { segments: [{ ward: 'Ward A', bed: '10-1', from: at(2), to: at(12) }], matches: [], incomplete: false });
});

test('a move at discharge does not backfill the new bed into the stay', () => {
  const discharged = record('index', null, closed(0, 7, icu));
  const result = review([discharged], [move(1, 7, first, icu)]);
  assert.deepEqual(result.segments, [{ ward: 'Ward A', bed: '10-1', from: at(2), to: at(7) }]);
  assert.equal(result.incomplete, false);
  assert.deepEqual(review([discharged], [move(1, 8, first, icu)]), { segments: [], matches: [], incomplete: true });
});
