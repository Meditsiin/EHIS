import test from 'node:test';
import assert from 'node:assert/strict';
import { staffPicker, matchingStaff, staffPickerValues, setStaffPickerValues, setStaffPickerExcluded, installStaffPickers } from '../ehr/staff-search.js';
import { getLanguage, setLanguage } from '../ehr/i18n.js';

const doctor = { id: 'doctor-a', name: 'Andres Mägi', role: 'doctor' }, nurse = { id: 'nurse-b', name: 'Mari Kask', role: 'nurse' }, namesake = { id: 'nurse-c', name: 'Mari Tamm', role: 'nurse' };

test('staff search folds accents and matches translated roles only within caller eligibility', () => {
  assert.deepEqual(matchingStaff([doctor, nurse], 'magi andres'), [doctor]);
  assert.deepEqual(matchingStaff([doctor, nurse], 'DOCTOR'), [doctor]);
  assert.deepEqual(matchingStaff([doctor, nurse], 'nurse-b'), [nurse]);
  assert.deepEqual(matchingStaff([doctor], 'Mari'), [], 'Search does not broaden the supplied staff pool');
  const previous = getLanguage();
  try { setLanguage('et'); assert.deepEqual(matchingStaff([doctor, nurse], 'õde'), [nurse]); assert.deepEqual(matchingStaff([doctor, nurse], 'arst'), [doctor]); }
  finally { setLanguage(previous); }
});

test('large staff searches show bounded buttons, escape names and never choose a fallback', () => {
  const people = Array.from({ length: 2500 }, (_, index) => ({ id: 'staff-' + index, name: 'Staff ' + index, role: 'doctor' }));
  const html = staffPicker('large-staff', 'Responsible clinician', people, null, { required: true });
  assert.equal((html.match(/data-staff-choice=/g) || []).length, 10);
  assert.ok(html.includes('id="large-staff" data-staff-value="large-staff" value=""'));
  assert.deepEqual(matchingStaff(people, 'staff-2499'), [people.at(-1)], 'Search covers the complete eligible pool');
  const unsafe = staffPicker('unsafe-staff', 'Responsible clinician', [{ id: 'unsafe', name: '<img src=x>', role: 'doctor' }], 'unknown');
  assert.ok(unsafe.includes('&lt;img src=x&gt;'));
  assert.ok(!unsafe.includes('<img'));
  assert.ok(unsafe.includes('id="unsafe-staff" data-staff-value="unsafe-staff" value=""'));
});

test('role-limited and named personnel subsets reject selections outside their eligible pool', () => {
  for (const [id, eligible, excluded] of [['physicians-only', doctor, nurse], ['named-nurse-subset', nurse, namesake]]) {
    const html = staffPicker(id, 'Responsible clinician', [eligible], excluded.id, { required: true });
    assert.ok(!html.includes(`data-staff-choice="${excluded.id}"`));
    assert.deepEqual(matchingStaff([eligible], excluded.name), []);
    const value = { dataset: { staffValue: id }, value: excluded.id };
    const container = { querySelectorAll: () => [value] };
    assert.deepEqual(staffPickerValues(container, id), [], 'A hidden value cannot bypass the caller eligibility');
    value.value = eligible.id;
    assert.deepEqual(staffPickerValues(container, id), [eligible.id]);
  }
});

function mounted(id, selected, options = {}) {
  staffPicker(id, 'Responsible clinician', [doctor, nurse, namesake], selected, options);
  const listeners = new Map(), changes = [];
  let focused;
  const surface = { addEventListener(type, handler) { listeners.set(type, handler); } };
  const wrapper = { dataset: { staffPicker: id }, contains: element => [input, value, results, chips, status].includes(element), querySelector: selector => ({ '[data-staff-search]': input, '[data-staff-value]': value, '[data-staff-results]': results, '[data-staff-chips]': chips, '[data-staff-status]': status, '[data-staff-popup]': popup })[selector] };
  const input = { value: options.multiple ? '' : [doctor, nurse, namesake].find(person => person.id === selected)?.name || '', setCustomValidity(message) { this.error = message; }, setAttribute() {}, focus() { focused = this; }, matches: selector => selector === '[data-staff-search]', closest: selector => selector === '[data-staff-picker]' ? wrapper : selector.includes('[data-staff-search]') ? input : null };
  const value = { value: options.multiple ? JSON.stringify(selected || []) : selected || '', dataset: { staffValue: id }, closest: () => wrapper, dispatchEvent: event => changes.push(event.type) };
  input.getAttribute = () => null;
  const popup = {
    matches: () => !results.hidden,
    querySelectorAll: () => results.querySelectorAll(),
    hidePopover() {},
  };
  const results = { hidden: true, innerHTML: '', replaceChildren() { this.innerHTML = ''; }, insertAdjacentHTML(where, html) { this.innerHTML += html; }, querySelectorAll: () => [...results.innerHTML.matchAll(/data-staff-choice="([^"]+)"/g)].map(match => choice(match[1])) }, chips = { innerHTML: '' }, status = {};
  const choice = staffId => ({ dataset: { staffChoice: staffId }, focus() { focused = this; }, click() { emit('click', this); }, matches: selector => selector === '[data-staff-choice]', closest: selector => selector === '[data-staff-picker]' ? wrapper : selector.includes('[data-staff-choice]') ? choice(staffId) : null, hasAttribute: attribute => attribute === 'data-staff-choice' });
  const container = { querySelectorAll: () => [value] };
  installStaffPickers([surface]);
  const emit = (type, target = input, extra = {}) => listeners.get(type)?.({ target, preventDefault() {}, stopPropagation() {}, ...extra });
  return { input, value, results, chips, container, choice, changes, emit, get focused() { return focused; } };
}

test('editing a single selection invalidates it until an explicit eligible choice is made', () => {
  const ui = mounted('single-staff', doctor.id, { required: true });
  ui.input.value = 'Mari'; ui.emit('input');
  assert.equal(ui.value.value, '');
  assert.ok(ui.input.error, 'A typed name is not a valid required selection');
  ui.emit('keydown', ui.input, { key: 'Enter' });
  assert.equal(ui.value.value, nurse.id, 'Enter chooses the first of several eligible matches');
  assert.equal(ui.value.value, nurse.id);
  assert.equal(ui.input.value, nurse.name);
  assert.equal(ui.input.error, '');
  assert.equal(ui.focused, ui.input);
  assert.deepEqual(staffPickerValues(ui.container, 'single-staff'), [nurse.id]);
});

test('multi-person chips support removal and preserve excluded owner drafts without submitting them', () => {
  const ui = mounted('multi-staff', [doctor.id, nurse.id], { multiple: true });
  setStaffPickerExcluded(ui.container, 'multi-staff', [doctor.id]);
  assert.deepEqual(staffPickerValues(ui.container, 'multi-staff'), [nurse.id]);
  assert.ok(!ui.chips.innerHTML.includes(doctor.name), 'An automatic owner is not shown as additional staff');
  assert.ok(ui.value.value.includes(doctor.id), 'Changing owner does not discard the prior explicit choice');
  setStaffPickerExcluded(ui.container, 'multi-staff', []);
  assert.deepEqual(staffPickerValues(ui.container, 'multi-staff'), [doctor.id, nurse.id]);
  const remove = { dataset: { staffRemove: nurse.id }, hasAttribute: attribute => attribute === 'data-staff-remove', closest: selector => selector === '[data-staff-picker]' ? { ...ui.value.closest() } : selector.includes('[data-staff-remove]') ? remove : null };
  ui.emit('click', remove);
  assert.deepEqual(staffPickerValues(ui.container, 'multi-staff'), [doctor.id]);
  ui.value.value = JSON.stringify(['not-eligible', doctor.id, doctor.id]);
  assert.deepEqual(staffPickerValues(ui.container, 'multi-staff'), [doctor.id], 'Unknown IDs and duplicates cannot leak into an assignment');
  ui.value.value = 'not JSON';
  assert.deepEqual(staffPickerValues(ui.container, 'multi-staff'), []);
});

test('restoring explicit staff values refreshes chips without emitting change events', () => {
  const ui = mounted('restored-staff', [], { multiple: true });
  ui.input.value = 'unfinished search';
  ui.emit('focusin');
  setStaffPickerValues(ui.container, 'restored-staff', [doctor.id, 'unknown', nurse.id, nurse.id]);
  assert.deepEqual(staffPickerValues(ui.container, 'restored-staff'), [doctor.id, nurse.id]);
  assert.match(ui.chips.innerHTML, /Andres/);
  assert.match(ui.chips.innerHTML, /Mari Kask/);
  assert.equal(ui.input.value, '');
  assert.equal(ui.results.hidden, true);
  assert.deepEqual(ui.changes, [], 'Programmatic restoration must not trigger event loops');
});

test('SIM11 NN13: leaving a single picker takes a typed name with one match; several matches stay unchosen', () => {
  const ui = mounted('single-blur', null, { required: true });
  ui.input.value = 'Mägi'; ui.emit('input'); ui.emit('focusout', ui.input, { relatedTarget: null });
  assert.equal(ui.value.value, doctor.id);
  assert.equal(ui.input.value, doctor.name);
  const other = mounted('single-blur-2', null, { required: true });
  other.input.value = 'Mari'; other.emit('input'); other.emit('focusout', other.input, { relatedTarget: null });
  assert.equal(other.value.value, '', 'two matches are not guessed');
  assert.ok(other.input.error, 'the typed text is not a selection');
});
