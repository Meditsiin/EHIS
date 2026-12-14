import { foldSearch } from './search.js';
import { h } from './views.js';
import { t, recordText } from './i18n.js';
import { roleLabels } from './permissions.js';
import { departments } from './wards.js';
import { bindPickerKeys, installSearchPopups, openSearchPopup, closeSearchPopup, renderSearchPages, restorePickerFocus, isRestoringPickerFocus } from './search-popup.js';

const pickers = new Map(), installed = new WeakSet(), resultLimit = 10;
const rolesOf = person => (person.roles || [person.role]).map(role => t(roleLabels[role] || role)).join(' · ');
// Role, specialty and ward, so namesakes and consultants are told apart.
// The organisation's default ward is not the person's unit (wardAssigned false): no ward is shown then (IF7).
const wardOf = person => person.wardAssigned === false ? undefined : departments.flatMap(unit => unit.wards).find(ward => ward.id === person.wardId)?.label;
const detailsOf = person => [rolesOf(person), ...[person.specialty, wardOf(person)].filter(Boolean).map(recordText)].join(' · ');
export const matchingStaff = (people, query) => {
  const words = foldSearch(query).trim().split(/\s+/).filter(Boolean);
  return people.filter(person => {
    const text = foldSearch(`${person.name} ${person.id} ${detailsOf(person)} ${person.specialty || ''} ${(person.roles || [person.role]).map(role => roleLabels[role] || role).join(' ')}`);
    return words.every(word => text.includes(word));
  });
};
const eligibleIds = (picker, ids, excluded = true) => [...new Set(ids)].filter(id => typeof id === 'string'
  && picker.people.some(person => person.id === id) && (!excluded || !picker.excluded.has(id)));
const readIds = (picker, value) => {
  if (!picker.multiple) return value ? [value] : [];
  try { const ids = JSON.parse(value); return Array.isArray(ids) ? ids : []; } catch { return []; }
};
const writeIds = (picker, ids) => picker.multiple ? JSON.stringify(ids) : ids[0] || '';
const choicesOf = (picker, query, selected) => matchingStaff(picker.people, query)
  .filter(person => !picker.excluded.has(person.id) && (!picker.multiple || !selected.includes(person.id)));
const resultHtml = (picker, matches, selected = []) => matches.slice(0, resultLimit).map(person => `<button type="button" class="staff-search-result" role="option" aria-selected="${selected.includes(person.id)}" tabindex="-1" data-staff-choice="${h(person.id)}"><strong>${h(person.name)}</strong><span>${h(detailsOf(person))}</span></button>`).join('');
const chipHtml = (picker, selected) => picker.multiple ? eligibleIds(picker, selected).map(id => {
  const person = picker.people.find(person => person.id === id);
  return `<span class="staff-search-chip"><span>${h(person.name)}</span><button type="button" class="text-button" data-staff-remove="${h(id)}" aria-label="${h(t('Remove') + ': ' + person.name)}">×</button></span>`;
}).join('') : '';
const findValue = (container, id) => [...container.querySelectorAll('[data-staff-value]')].find(input => input.dataset.staffValue === id);
const parts = target => {
  const wrapper = target.closest('[data-staff-picker]');
  if (!wrapper) return null;
  const picker = pickers.get(wrapper.dataset.staffPicker);
  if (!picker) return null;
  return { wrapper, picker, input: wrapper.querySelector('[data-staff-search]'), value: wrapper.querySelector('[data-staff-value]'), results: wrapper.querySelector('[data-staff-results]'), chips: wrapper.querySelector('[data-staff-chips]'), status: wrapper.querySelector('[data-staff-status]'), popup: wrapper.querySelector('[data-staff-popup]') };
};
function validity(control) {
  const { picker, input, value } = control, selected = eligibleIds(picker, readIds(picker, value.value));
  input.setCustomValidity(picker.required && !selected.length ? t('Choose a staff member from the results.') : '');
  if (selected.length) input.setAttribute('aria-invalid', 'false');
}
function renderResults(control, open = !control.results.hidden) {
  const { picker, input, value, results, chips, status } = control;
  const selected = eligibleIds(picker, readIds(picker, value.value), false);
  chips.innerHTML = chipHtml(picker, selected);
  validity(control);
  if (!open) return closeResults(control);
  const matches = choicesOf(picker, input.value, selected);
  renderSearchPages(control.popup, results, matches, rows => resultHtml(picker, rows, selected), { size: resultLimit });
  results.hidden = false;
  status.textContent = matches.length ? '' : t('No staff match these filters.');
  status.hidden = !status.textContent;
  openSearchPopup(input, control.popup);
}
function closeResults(control) {
  closeSearchPopup(control.popup);
  control.results.hidden = true;
  control.input.setAttribute('aria-expanded', 'false');
  control.status.hidden = true;
}
function choose(control, id) {
  const { picker, value, input } = control;
  if (!eligibleIds(picker, [id]).length) return;
  const selected = picker.multiple ? eligibleIds(picker, [...readIds(picker, value.value), id], false) : [id];
  value.value = writeIds(picker, selected);
  input.value = picker.multiple ? '' : picker.people.find(person => person.id === id).name;
  // Close after each choice so the list does not cover the fields and Save below (type or click to add another).
  renderResults(control, false);
  restorePickerFocus(input);
  value.dispatchEvent(new Event('change', { bubbles: true }));
}

// Every caller supplies the people eligible for its own assignment; typing never selects a person.
export function staffPicker(id, label, people, selected, { multiple = false, required = false, excludedIds = [], compact = false, placeholder = 'Name or role' } = {}) {
  const picker = { people: [...new Map(people.filter(person => person?.id).map(person => [person.id, person])).values()], multiple, required, excluded: new Set(excludedIds) };
  const requested = multiple ? Array.isArray(selected) ? selected : [] : selected ? [selected] : [];
  const current = eligibleIds(picker, requested, false), name = !multiple && current.length ? picker.people.find(person => person.id === current[0]).name : '';
  pickers.set(id, picker);
  const matches = choicesOf(picker, '', current);
  queueMicrotask(() => {
    const input = globalThis.document?.getElementById?.(id + '-search');
    if (input) { const control = parts(input); if (control) validity(control); }
  });
  return `<div class="field staff-picker" data-staff-picker="${h(id)}"><label for="${h(id)}-search"${compact ? ' class="sr-only"' : ''}>${h(t(label))}</label><input type="hidden" id="${h(id)}" data-staff-value="${h(id)}" value="${h(writeIds(picker, current))}"/><div class="staff-search-chips" data-staff-chips>${chipHtml(picker, current)}</div><input type="search" id="${h(id)}-search" data-staff-search role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-controls="${h(id)}-results" aria-describedby="${h(id)}-status" placeholder="${h(t(placeholder))}" autocomplete="off" value="${h(name)}" ${required && !multiple ? 'required' : ''}/><div class="search-popup" data-staff-popup popover="manual" hidden><div class="staff-search-results" data-staff-results id="${h(id)}-results" role="listbox" aria-label="${h(t('Search staff'))}" hidden>${resultHtml(picker, matches, current)}</div><span class="small muted" data-staff-status id="${h(id)}-status" role="status" hidden></span></div></div>`;
}
export function staffPickerValues(container, id) {
  const picker = pickers.get(id), value = findValue(container, id);
  return picker && value ? eligibleIds(picker, readIds(picker, value.value)) : [];
}
export function setStaffPickerValues(container, id, selected) {
  const value = findValue(container, id), control = value && parts(value);
  if (!control) return;
  const current = eligibleIds(control.picker, selected);
  value.value = writeIds(control.picker, current);
  control.input.value = control.picker.multiple ? '' : control.picker.people.find(person => person.id === current[0])?.name || '';
  renderResults(control, false);
}
export function setStaffPickerExcluded(container, id, excludedIds) {
  const value = findValue(container, id), control = value && parts(value);
  if (!control) return;
  control.picker.excluded = new Set(excludedIds);
  renderResults(control);
}
export function installStaffPickers(surfaces) {
  installSearchPopups();
  if (globalThis.document?.head && !document.querySelector('[data-staff-search-styles]')) {
    const link = document.createElement('link');
    link.dataset.staffSearchStyles = '';
    document.head.append(Object.assign(link, { rel: 'stylesheet', href: new URL('./staff-search.css', import.meta.url).href }));
  }
  for (const surface of surfaces) {
    if (installed.has(surface)) continue;
    installed.add(surface);
    surface.addEventListener('focusin', event => {
      if (!event.target.matches?.('[data-staff-search]')) return;
      const control = parts(event.target);
      if (control && !isRestoringPickerFocus(control.input)) {
        if (!control.picker.multiple && control.value.value) control.input.select();
        renderResults(control, true);
      }
    });
    surface.addEventListener('focusout', event => {
      const control = parts(event.target);
      if (!control || control.wrapper.contains(event.relatedTarget)) return;
      // Typed text is not a choice: a single match is taken, anything else is marked as not chosen.
      const { picker, input, value } = control;
      if (!picker.multiple && !value.value && input.value.trim()) {
        const matches = choicesOf(picker, input.value, []);
        if (matches.length === 1) { value.value = matches[0].id; input.value = matches[0].name; validity(control); value.dispatchEvent(new Event('change', { bubbles: true })); }
      }
      input.setAttribute('aria-invalid', String(!picker.multiple && !value.value && Boolean(input.value.trim())));
      closeResults(control);
    });
    surface.addEventListener('input', event => {
      if (!event.target.matches?.('[data-staff-search]')) return;
      const control = parts(event.target);
      if (!control) return;
      if (!control.picker.multiple) control.value.value = '';
      renderResults(control, true);
      control.value.dispatchEvent(new Event('change', { bubbles: true }));
    });
    surface.addEventListener('click', event => {
      const target = event.target.closest?.('[data-staff-choice], [data-staff-remove], [data-staff-search]');
      if (!target || target.disabled || target.closest('[inert], [aria-busy="true"]')) return;
      const control = parts(target);
      if (!control) return;
      if (target.hasAttribute('data-staff-choice')) choose(control, target.dataset.staffChoice);
      else if (target.hasAttribute('data-staff-remove')) {
        control.value.value = writeIds(control.picker, readIds(control.picker, control.value.value).filter(id => id !== target.dataset.staffRemove));
        renderResults(control, true);
        control.input.focus();
        control.value.dispatchEvent(new Event('change', { bubbles: true }));
      } else renderResults(control, true);
    });
    bindPickerKeys(surface, parts, control => renderResults(control, true), (control, handled) => {
      if (handled) return;
      // SIM13 0D24: Escape abandons the typed search, so leaving the field cannot then take its single match.
      const { picker, input, value } = control;
      if (!picker.multiple) input.value = picker.people.find(person => person.id === value.value)?.name || '';
      else input.value = '';
      input.removeAttribute('aria-invalid');
      closeResults(control);
      restorePickerFocus(control.input);
    });
  }
}
