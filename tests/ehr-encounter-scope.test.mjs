import test from 'node:test';
import assert from 'node:assert/strict';
import { comparisonEncounters, encounterRows, encounterObservationRecord, linkEncounters } from '../ehr/adt.js';
import { chronologyEvents, filterChronology } from '../ehr/chronology.js';
import { entryValues, reviewSummary, resultReference, resultFlag, sampleColumns } from '../ehr/lab-results.js';

test('samples collected at the same instant remain individually accessible', () => {
  const time = '2026-12-04T08:30:00Z';
  const first = { testId: 'hb', value: 117, time, encounterId: 'A', resultId: 'one' };
  const next = { ...first, resultId: 'two', value: 155 };
  const observations = [first, { ...first, testId: 'wbc', value: 6 }, next, { ...first, encounterId: 'B', resultId: 'three' }];
  const columns = sampleColumns(observations);
  assert.deepEqual(columns.map(column => column.cells.get('hb').resultId), ['one', 'two', 'three']);
  assert.equal(columns[0].cells.size, 2);
  assert.deepEqual(reviewSummary({ observations }, time, 'A').labs.filter(item => item.testId === 'hb').map(({ latest, previous }) => [latest, previous]), [[next, first]]);
});

test('summary and timeline follow the admission, including linked emergency care until the transfer is cancelled', t => {
  const at = day => `2026-12-0${day}T08:00:00Z`;
  const transfer = { admissionId: 'ward' };
  const record = {
    patient: { id: 'P1' }, emergency: [{ encounterId: 'ed', transfer }],
    observations: ['older', 'ed', 'ward', 'unrelated'].map((encounterId, index) =>
      ({ id: encounterId, encounterId, testId: 'hb', value: 120 + index, time: at(index + 1) })),
    events: ['ed', 'unrelated'].map((encounterId, index) =>
      ({ id: 'ecg-' + encounterId, encounterId, label: 'ECG', status: 'Done', result: 'Recorded', time: at(index + 2) })),
  };
  t.after(() => linkEncounters([]));
  linkEncounters([record]);
  const summary = id => reviewSummary(record, at(5), id);
  const events = chronologyEvents(record, record.events);
  const results = encounterId => filterChronology(events, { encounterId, category: 'results' }).flatMap(event => event.observationIds);
  assert.deepEqual(results('ward'), ['ward', 'ed']);
  assert.deepEqual(results('ed'), ['ed']);
  assert.equal(summary('ward').labs[0].latest.id, 'ward');
  assert.equal(summary('ward').labs[0].previous.id, 'ed');
  assert.equal(summary('ward').ecg.id, 'ecg-ed');
  assert.equal(summary('all').labs[0].latest.id, 'unrelated');
  assert.equal(summary('all').ecg.id, 'ecg-unrelated');
  transfer.cancelledAt = at(5);
  linkEncounters([record]);
  assert.deepEqual(results('ward'), ['ward']);
  assert.equal(summary('ward').labs[0].previous, null);
  assert.equal(summary('ward').ecg, null);
});

test('comparison uses dated encounters of the same type, including readmissions with generated IDs', () => {
  const stay = (id, start, status = 'Completed') => ({ id, start, status, type: 'Inpatient' });
  const first = stay('ENC-1', '2026-08-01'), second = stay('ENC-2', '2026-09-01'), latest = stay('ENC-3', '2026-12-01', 'Active');
  const record = { encounters: [second, { ...stay('clinic', '2026-10-01'), type: 'Outpatient' }, first, stay('cancelled', '2026-11-01', 'Cancelled'), latest, stay('future', '2026-12-15', 'Scheduled')] };
  for (const id of ['all', latest.id]) assert.deepEqual(comparisonEncounters(record, id), { current: latest, previous: second });
  for (const id of [first.id, second.id]) assert.deepEqual(comparisonEncounters(record, id), { current: second, previous: first });
  for (const id of ['clinic', 'future', 'missing']) assert.equal(comparisonEncounters(record, id), null);
});

test('a released value retains its own reference interval and flags, including both boundaries', () => {
  const result = { references: { hb: { low: 134, high: 170 } } };
  assert.deepEqual(resultReference('hb', result), [134, 170]);
  assert.deepEqual([125, 134, 170, 171].map(value => resultFlag('hb', value, result)), ['low', '', '', 'high']);
  assert.equal(resultFlag('hb', 125), '');
  assert.deepEqual(resultReference('hb', {}), [120, 160]);
});

test('selected visit excludes other visits and unlinked rows while preserving legacy current data', () => {
  const rows = [{ id: 'legacy' }, { id: 'ward', encounterId: 'current' }, { id: 'oncology', encounterId: 'ONC-1' }, { id: 'unlinked', encounterId: null }];
  assert.deepEqual(encounterRows(rows, 'ONC-1').map(item => item.id), ['oncology']);
  assert.deepEqual(encounterRows(rows, 'current').map(item => item.id), ['legacy', 'ward']);
  assert.deepEqual(encounterRows(rows, 'missing'), []);
  assert.equal(encounterRows(rows, 'all'), rows);
  assert.equal(encounterRows(rows), rows);
  assert.equal(rows.length, 4, 'Filtering never changes the patient-wide source used for safety checks');
});

test('observation rounds use the selected visit start and readings without changing the ward source', () => {
  const record = { patient: { admission: '2026-12-01T08:00:00Z' }, encounters: [{ id: 'ONC', start: '2026-12-04T10:00:00Z' }], vitals: [{ id: 'ward' }, { id: 'clinic', encounterId: 'ONC' }] };
  const scoped = encounterObservationRecord(record, 'ONC');
  assert.equal(scoped.patient.admission, record.encounters[0].start);
  assert.deepEqual(scoped.vitals, [record.vitals[1]]);
  assert.equal(record.patient.admission, '2026-12-01T08:00:00Z');
  assert.equal(record.vitals.length, 2);
  assert.equal(encounterObservationRecord(record, 'all'), record);
});

test('a chart entry never hides an abnormal value and names critical ones first', () => {
  const high = Array.from({ length: 13 }, (_, index) => ({ testId: 'alt', value: 100 + index, flag: 'high' }));
  const values = [{ testId: 'sodium', value: 140 }, ...high, { testId: 'lactate', value: 4.1, flag: 'high' }];
  assert.deepEqual(entryValues(values).map(item => item.value), [4.1, ...high.map(item => item.value)], 'All flagged values, then no room for normal ones');
  assert.deepEqual(entryValues([...Array(20).fill({ testId: 'sodium', value: 140 }), high[0]]).length, 12);
});
