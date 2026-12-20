import test from 'node:test';
import assert from 'node:assert/strict';
import { chronologyEvents, filterChronology, pendingTime } from '../ehr/chronology.js';
import { noteRevisionDetails } from '../ehr/note-revisions.js';

const at = minute => `2026-12-04T08:${String(minute).padStart(2, '0')}:00Z`;
test('chronology joins source notes, released results and transfer phases without mutating or inventing records', () => {
  const record = {
    patient: { id: 'P1' }, encounters: [{ id: 'stay', location: 'Ward A' }],
    notes: [{ id: 'N1', kind: 'clinical', encounterId: 'stay', title: 'Review', author: 'Doctor', time: at(1), status: 'Signed' }, { id: 'N2', encounterId: 'stay', title: 'Follow-up', author: 'Doctor', time: at(2), status: 'Draft' }],
    observations: [{ id: 'O1', encounterId: 'stay', time: at(3), value: 4 }, { id: 'O2', encounterId: 'stay', time: at(3), value: 5 }, { id: 'O3', resultId: 'R1', encounterId: 'stay', time: at(4), value: 6 }],
    imaging: [{ id: 'I1', title: 'Ultrasound', status: 'Final', time: at(6), encounterId: 'stay' }, { id: 'I2', title: 'Unreleased report', status: 'Entered', time: at(7), encounterId: 'stay' }],
    careTransitions: [{ id: 'T1', patientId: 'P1', encounterId: 'stay', kind: 'Transfer', targetWard: 'Ward B', requested: { at: at(8), by: 'Doctor' }, accepted: { at: at(9), by: 'Nurse' } }, { id: 'T2', patientId: 'P2', encounterId: 'stay', kind: 'Transfer', requested: { at: at(8) } }],
  };
  const events = [{ id: 'E1', noteId: 'N1', encounterId: 'stay', type: 'note', time: at(1), label: 'Original label', status: 'Done' }, { id: 'E2', encounterId: 'stay', type: 'laboratory', time: at(3), observationIds: ['O1', 'O2'], status: 'Done' }];
  const results = [{ id: 'R1', patientId: 'P1', encounterId: 'stay', time: at(4), releasedAt: at(5), status: 'Amended', amendments: [{ at: at(10) }] }, { id: 'R2', patientId: 'P1', encounterId: 'stay', time: at(4), status: 'Entered' }, { id: 'R3', patientId: 'P2', encounterId: 'stay', time: at(4), status: 'Released' }];
  const originals = structuredClone({ record, events, results });
  const rows = chronologyEvents(record, events, results);
  assert.equal(rows.filter(row => row.noteId === 'N1').length, 1, 'Existing source events remain the source of truth');
  assert.equal(rows.find(row => row.id === 'E1').label, 'Original label');
  assert.equal(rows.find(row => row.noteId === 'N2').status, 'Draft', 'Draft notes retain their status');
  assert.deepEqual(rows.flatMap(row => row.observationIds || []).sort(), ['O1', 'O2', 'O3']);
  assert.equal(rows.find(row => row.chronologyResultId === 'R1').time, at(10), 'A correction uses its recorded correction time');
  assert.equal(rows.some(row => ['R2', 'R3'].includes(row.chronologyResultId)), false, 'Pending and other-patient results never become released rows');
  assert.equal(rows.some(row => row.reportId === 'I2'), false);
  assert.deepEqual(rows.filter(row => row.transitionId).map(row => [row.transitionId, row.status]), [['T1', 'Accepted'], ['T1', 'Requested']]);
  assert.equal(rows.some(row => row.status === 'Completed'), false, 'An unfinished transfer is never shown as completed');
  assert.deepEqual({ record, events, results }, originals);
});

test('chronology filters preserve encounter boundaries and chronological direction across specialties', () => {
  const record = { patient: { id: 'P1' }, encounters: [{ id: 'current', location: 'Ward A' }, { id: 'prior', location: 'Ward B' }] };
  const rows = chronologyEvents(record, [
    { id: 'N', encounterId: 'current', time: at(1), type: 'note' },
    { id: 'L', encounterId: 'current', time: at(3), type: 'laboratory', observationIds: ['O'] },
    { id: 'P', encounterId: 'prior', time: at(2), type: 'procedure', specialty: 'Endoscopy' },
    { id: 'U', encounterId: null, time: at(4), type: 'encounter' },
  ]);
  assert.deepEqual(filterChronology(rows, { encounterId: 'current' }).map(row => row.id), ['L', 'N']);
  assert.deepEqual(filterChronology(rows, { encounterId: 'current', category: 'results' }).map(row => row.id), ['L']);
  assert.deepEqual(filterChronology(rows).map(row => row.id), ['U', 'L', 'P', 'N'], 'All encounters includes events from every specialty and location');
  assert.equal(rows.find(row => row.id === 'P').specialty, 'Endoscopy', 'Recorded specialty remains available in event details');
  assert.deepEqual(filterChronology(rows, { encounterId: 'current', oldestFirst: true }).map(row => row.id), ['N', 'L']);
  assert.equal(rows.find(row => row.id === 'U').specialty, '', 'Unknown specialty is not guessed from current patient location');
  assert.equal(filterChronology(rows, { encounterId: 'missing' }).length, 0);
});

test('a completed imaging order and its final report show as one entry filed under results', () => {
  const record = { patient: { id: 'P1' }, encounters: [], imaging: [{ id: 'R1', encounterId: 'stay', status: 'Final', time: at(4), title: 'Ultrasound' }, { id: 'R2', encounterId: 'stay', status: 'Final', time: at(5), title: 'Outside CT' }] };
  const rows = chronologyEvents(record, [{ id: 'ORDER', type: 'imaging', imagingOrderId: 'I1', reportId: 'R1', encounterId: 'stay', time: at(1), status: 'Done' }]);
  assert.deepEqual(filterChronology(rows, { category: 'orders' }).map(row => row.id), []);
  assert.deepEqual(filterChronology(rows, { category: 'results' }).map(row => row.id), ['imaging-report-R2', 'ORDER'], 'A report without an order keeps its own entry');
});

test('clinician revision details show original and saved text, actor, time and rationale safely', () => {
  const row = { userName: 'Doctor <script>', time: at(1), changeReason: 'Corrected laterality <unsafe>', before: { body: 'Old assessment.' }, after: { body: 'Revised assessment.', version: 2 } };
  const output = noteRevisionDetails(row, value => value);
  for (const text of ['Before correction', 'Saved version', 'Old assessment.', 'Revised assessment.', at(1), 'Corrected laterality &lt;unsafe&gt;', 'Doctor &lt;script&gt;']) assert.ok(output.includes(text), text);
  assert.ok(output.includes('<ins>') && output.includes('<del>'));
  assert.equal(output.includes('<script>'), false);
  assert.ok(noteRevisionDetails({ time: at(2), after: { body: 'Original note.' } }, value => value).includes('Not recorded'), 'Historical missing reasons stay explicit');
});

test('time-only note corrections show both clinical dates and clocks without changing the audit timestamp', () => {
  const time = '2026-12-07T08:30:00Z', recorded = '2026-12-08T11:00:00Z';
  const earlier = '2026-12-06T09:15:00Z', corrected = '2026-12-07T07:45:00Z';
  const format = new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Tallinn' });
  const stamp = value => format.format(new Date(value));
  for (const [beforeEvent, afterEvent] of [[undefined, earlier], [earlier, corrected], [corrected, undefined]]) {
    const row = { time: recorded, before: { body: 'Same assessment.', time, eventTime: beforeEvent }, after: { body: 'Same assessment.', time, eventTime: afterEvent } };
    const original = structuredClone(row), output = noteRevisionDetails(row, stamp);
    assert.ok(output.includes(`<dt>Date and time · Before</dt><dd>${stamp(beforeEvent || time)}</dd>`));
    assert.ok(output.includes(`<dt>Date and time · After</dt><dd>${stamp(afterEvent || time)}</dd>`));
    assert.ok(output.includes(`<dt>Recorded</dt><dd>${stamp(recorded)}</dd>`));
    assert.equal(output.includes('note-diff'), false, 'A time-only correction does not invent a text change');
    assert.deepEqual(row, original);
  }
  const unchanged = { time: recorded, before: { time }, after: { time, eventTime: time } };
  assert.equal(noteRevisionDetails(unchanged, stamp).includes('Date and time'), false, 'Equivalent clinical times need no change row');
  assert.equal(noteRevisionDetails({ time: recorded, after: { time, eventTime: earlier } }, stamp).includes('Date and time'), false, 'Initial creation has no earlier time to compare');
});

test('open work shows its planned time, else the requested date, else the order time', () => {
  const now = Date.parse('2026-12-03T14:00:00Z'), ordered = '2026-12-03T10:00:00Z', past = '2026-12-03T13:00:00Z', later = '2026-12-03T15:00:00Z';
  const show = event => { const { time, label, overdue } = pendingTime({ status: 'Ordered', time: ordered, ...event }, now); return [time, label, overdue]; };
  assert.deepEqual(show({ plannedAt: later, desiredAt: '2026-12-07' }), [later, '', false]);
  assert.deepEqual(show({ plannedAt: past }), [past, '', true]);
  assert.deepEqual(show({ plannedAt: past, status: 'Result pending' }), [past, '', false], 'The specimen is taken');
  assert.deepEqual(show({ plannedAt: null, desiredAt: '2026-12-07' }), ['2026-12-07', 'requested for {time}', false]);
  assert.deepEqual(show({}), [ordered, 'ordered {time}', false], 'An order time is not a deadline');
  assert.deepEqual(show({ plannedAt: ordered }), [ordered, 'ordered {time}', false], 'An order for now has no later plan');
  assert.deepEqual(show({ time: later, orderedAt: ordered, plannedAt: later }), [later, '', false], 'A service event already sits at its planned time');
});
