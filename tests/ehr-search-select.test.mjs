import test from 'node:test';
import assert from 'node:assert/strict';
import { matchingChoices } from '../ehr/search-select.js';
import { select, selectOptions, searchableSelect } from '../ehr/views.js';

test('options escape plain labels once and keep zero, disabled and multiple selections', () => {
  const options = selectOptions([[0, '<Zero>'], ['"&', 'A & B', true]], [0, '"&']);
  assert.match(options, /value="0" selected[^>]*>&lt;Zero&gt;/);
  assert.match(options, /value="&quot;&amp;" selected disabled>A &amp; B/);
  const html = select('score', 'Score', [['', '–'], [0, 'A &amp; B']], 0);
  assert.match(html, /value="0" selected[^>]*>A &amp; B/);
  assert.doesNotMatch(html, /value="" selected/);
});

test('choice search matches names, codes and groups while preserving caller eligibility', () => {
  const rooms = [
    { value: 'R-1', label: 'Südame kabinet 101', group: 'Cardiology' },
    { value: 'R-2', label: 'Consultation 102', group: 'Internal medicine' },
    { value: 'R-3', label: 'Closed room', group: 'Cardiology', disabled: true },
  ];
  assert.deepEqual(matchingChoices(rooms, 'sudame cardiology'), [rooms[0]]);
  assert.deepEqual(matchingChoices(rooms, 'r-2'), [rooms[1]]);
  assert.deepEqual(matchingChoices(rooms, 'R-?'), rooms.slice(0, 2));
  assert.deepEqual(matchingChoices(rooms, 'closed'), []);
  assert.deepEqual(matchingChoices([rooms[0]], 'consultation'), []);
});

test('growing sources opt into search even when small, and long choices enable search automatically', () => {
  const choices = Array.from({ length: 25 }, (_, index) => [String(index), 'Option ' + index]);
  assert.match(searchableSelect('rooms', 'Room', choices.slice(0, 2), '1'), /data-searchable/);
  assert.match(select('long-list', 'Catalogue', choices, '24'), /data-searchable/);
  assert.doesNotMatch(select('status', 'Status', [['open', 'Open'], ['closed', 'Closed']], 'open'), /data-searchable/);
});
