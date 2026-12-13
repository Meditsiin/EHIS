import test from 'node:test';
import assert from 'node:assert/strict';
import { noteAudienceFields, syncNoteAudience, readNoteAudience, copyNoteAudience } from '../ehr/note-access-view.js';

const author = { id: 'author', name: 'Author', baseRoles: ['doctor'] };
const colleague = { id: 'colleague', name: 'Named Colleague', baseRoles: ['nurse'] };
const previousAuthor = { id: 'previous-author', name: 'Previous Author', baseRoles: ['doctor'] };
const people = [author, colleague, previousAuthor, { id: 'nonclinical', name: 'Nonclinical', baseRoles: [] }];

function mounted(note = null) {
  const html = noteAudienceFields(note, people, author), details = { open: note?.audience === 'author-and-named' };
  const audience = { value: note?.audience || 'all-clinical' }, readers = { hidden: !details.open, closest: () => details };
  const input = { value: '', setCustomValidity() {}, setAttribute() {} }, results = { hidden: true, innerHTML: '' }, chips = { innerHTML: '' }, status = {};
  const wrapper = { dataset: { staffPicker: 'note-allowed-users' }, querySelector: selector => ({ '[data-staff-search]': input, '[data-staff-value]': value, '[data-staff-results]': results, '[data-staff-chips]': chips, '[data-staff-status]': status })[selector] };
  const value = { value: JSON.stringify(note?.allowedUserIds || []), dataset: { staffValue: 'note-allowed-users' }, closest: () => wrapper };
  const form = { querySelector: selector => ({ '#note-audience': audience, '#note-allowed-users': value, '#note-named-readers': readers })[selector], querySelectorAll: () => [value] };
  return { html, form, audience, readers, value, chips, details };
}

test('named readers reuse staff search and stay hidden for the default audience', () => {
  const ui = mounted();
  assert.match(ui.html, /id="note-named-readers" hidden/);
  assert.match(ui.html, /data-staff-picker="note-allowed-users"/);
  assert.match(ui.html, /id="note-allowed-users-search"[^>]+role="combobox"/);
  assert.doesNotMatch(ui.html, /<select id="note-allowed-users"/);
  assert.doesNotMatch(ui.html, /data-staff-choice="(?:author|nonclinical)"/);
});

test('restored reader selections refresh chips and remain available when toggling the audience', () => {
  const ui = mounted();
  ui.audience.value = 'author-and-named';
  ui.value.value = JSON.stringify(['colleague', 'unknown', 'author', 'colleague']);
  syncNoteAudience(ui.form);
  assert.equal(ui.readers.hidden, false);
  assert.equal(ui.details.open, true);
  assert.match(ui.chips.innerHTML, /Named Colleague/);
  assert.deepEqual(readNoteAudience(ui.form), { audience: 'author-and-named', allowedUserIds: ['colleague'] });
  ui.audience.value = 'all-clinical';
  syncNoteAudience(ui.form);
  assert.equal(ui.readers.hidden, true);
  assert.deepEqual(readNoteAudience(ui.form), { audience: 'all-clinical', allowedUserIds: [] });
  ui.audience.value = 'author-and-named';
  syncNoteAudience(ui.form);
  assert.deepEqual(readNoteAudience(ui.form).allowedUserIds, ['colleague']);
});

test('copying a restricted entry shows its readers and includes the previous author', () => {
  const ui = mounted();
  copyNoteAudience({ audience: 'author-and-named', authorId: 'previous-author', allowedUserIds: ['author', 'colleague', 'nonclinical'] }, ui.form);
  assert.equal(ui.readers.hidden, false);
  assert.equal(ui.details.open, true);
  assert.deepEqual(readNoteAudience(ui.form), { audience: 'author-and-named', allowedUserIds: ['previous-author', 'colleague'] });
  assert.match(ui.chips.innerHTML, /Previous Author/);
  assert.match(ui.chips.innerHTML, /Named Colleague/);
  copyNoteAudience({ authorId: 'previous-author' }, ui.form);
  assert.equal(ui.readers.hidden, true);
  assert.deepEqual(readNoteAudience(ui.form), { audience: 'all-clinical', allowedUserIds: [] });
});
