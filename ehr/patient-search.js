import { patientMatches } from './patient-case.js';
import { h } from './views.js';
import { t, localeTag } from './i18n.js';

const pickers = new Map();
const patientOptionLimit = 20;
// SIM12 0N2: an exact name or personal code comes first (it was 20th of 20 and easy to miss).
export const exactMatch = (record, query) => [record.patient.name, record.patient.personalCode].some(value => String(value || '').toLocaleLowerCase() === String(query || '').trim().toLocaleLowerCase());
export const exactFirst = (items, query, recordOf = item => item) => String(query || '').trim() ? items.toSorted((a, b) => exactMatch(recordOf(b), query) - exactMatch(recordOf(a), query)) : items;
export const matchingPatients = (records, query) => exactFirst(records.filter(record => patientMatches(record, query, localeTag())), query);
export function patientLabelParts(patient) {
  const dob = patient.dob && new Intl.DateTimeFormat(localeTag(), { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(patient.dob + 'T12:00:00Z'));
  return [...new Set([patient.name, dob, patient.personalCode || patient.identityDocument?.number, patient.id].filter(Boolean))];
}
export const patientLabel = patient => patientLabelParts(patient).join(' · ');
const searchInput = (id, query, attributes = '') => `<input type="search" id="${h(id)}" aria-label="${h(t('Search patients'))}" placeholder="${h(t('Name, birth date or code'))}" autocomplete="off" value="${h(query)}" ${attributes}/>`;
export const patientSearchField = (id, query = '') => `<label class="field patient-query"><span class="sr-only">${h(t('Search patients'))}</span>${searchInput(id, query)}</label>`;
const patientOptions = (records, selected) => {
  const visible = records.slice(0, patientOptionLimit), current = records.find(record => record.patient.id === selected);
  if (current && !visible.includes(current)) visible[visible.length - 1] = current;
  return visible;
};
const matchStatus = records => records.length ? t('{count} matching patients', { count: records.length }) : t('No patients match these filters.');

// Keep the native select bounded, even when the committed patient replaces
// the last row of its first page. Later choices are added only on selection.
export function patientPages(select, receive) {
  const matches = pickers.get(select.id)?.matches;
  if (!matches || matches.length <= patientOptionLimit) return;
  const shown = new Set([...select.options].map(option => option.value));
  let index = 0;
  return function next() {
    const rows = [];
    while (index < matches.length && rows.length < patientOptionLimit) {
      const { patient } = matches[index++];
      if (!shown.has(patient.id)) rows.push([patient.id, patientLabel(patient)]);
    }
    receive(rows, index < matches.length ? next : null);
  };
}
const options = (records, selected, blankLabel, pending = false, extraOptions = []) => `${pending || !blankLabel ? `<option value="" disabled ${!selected ? 'selected' : ''}>${h(t('Choose patient'))}</option>` : ''}${blankLabel ? `<option value="" ${!pending && !selected ? 'selected' : ''}>${h(t(blankLabel))}</option>` : ''}${extraOptions.map(([value, label]) => `<option data-search-extra value="${h(value)}" ${value === selected ? 'selected' : ''}>${h(t(label))}</option>`).join('')}${patientOptions(records, selected).map(({ patient }) => `<option value="${h(patient.id)}" ${patient.id === selected ? 'selected' : ''}>${h(patientLabel(patient))}</option>`).join('')}`;

// Callers supply their eligible records; searching never broadens that list.
export function patientPicker(id, label, records, selected, { blankLabel = '', attributes = '', extraOptions = [] } = {}) {
  const previous = pickers.get(id), input = typeof document !== 'undefined' && document.getElementById(id + '-search');
  const mounted = input && (!input.closest('dialog') || input.closest('dialog').open);
  const unchanged = mounted && previous && previous.requested === selected;
  const desired = unchanged ? previous.selected : selected;
  const eligible = records.some(record => record.patient.id === desired) || extraOptions.some(([value]) => value === desired);
  // Never fall back to the first record: a required picker without a valid default forces an explicit choice.
  const current = eligible ? desired : '';
  // Undefined means committed; an empty search is still pending until a choice or Escape.
  const query = unchanged ? desired && !eligible ? previous.query ?? '' : previous.query : undefined;
  const matches = query === undefined ? records : matchingPatients(records, query);
  pickers.set(id, { records, matches, blankLabel, extraOptions, selected: current, requested: selected, query });
  // Async list refreshes must not discard a pending choice or interrupt keyboard input.
  if (mounted && [input, document.getElementById(id)].includes(document.activeElement)) {
    const activeId = document.activeElement.id, start = input.selectionStart, end = input.selectionEnd;
    queueMicrotask(() => {
      const active = document.getElementById(activeId);
      if (active && document.activeElement === document.body) { active.focus(); if (active === document.getElementById(id + '-search')) active.setSelectionRange(start, end); }
    });
  }
  const showStatus = query !== undefined || matches.length > patientOptionLimit;
  return `<div class="field patient-picker" data-patient-picker="${h(id)}"><label for="${h(id)}-search">${h(t(label))}</label>${searchInput(id + '-search', query ?? '', `data-patient-filter aria-controls="${h(id)}" aria-describedby="${h(id)}-matches"`)}<span class="select-wrap"><select data-searchable data-search-filtered data-search-committed="${h(current)}" id="${h(id)}" aria-label="${h(t(label))}" ${blankLabel ? '' : 'required'} ${attributes}>${options(matches, query === undefined ? current : '', blankLabel, query !== undefined, extraOptions)}</select></span><span class="small muted" id="${h(id)}-matches" role="status" ${showStatus ? '' : 'hidden'}>${showStatus ? h(matchStatus(matches)) : ''}</span></div>`;
}

// Refresh the eligible list after registration, including patients outside the first page.
// The normal change event commits the choice and updates patient-dependent fields.
export function selectRegisteredPatient(select, records, patientId) {
  const picker = pickers.get(select.id);
  picker.records = records;
  select.innerHTML = options(records, patientId, picker.blankLabel, false, picker.extraOptions);
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

// lookup(code): the server's patient search. It resolves a whole personal code that the
// browser cannot match because the chart (and so the code) is withheld from this user.
export function installPatientPickers(surfaces, lookup = null) {
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./patient-search.css', import.meta.url).href }));
  const parts = target => {
    const wrapper = target.closest('[data-patient-picker]');
    if (!wrapper) return null;
    return { wrapper, picker: pickers.get(wrapper.dataset.patientPicker), input: wrapper.querySelector('[data-patient-filter]'), select: wrapper.querySelector('select'), status: wrapper.querySelector('[role="status"]') };
  };
  const restore = ({ picker, input, select, status }) => {
    picker.query = undefined;
    picker.matches = picker.records;
    input.value = '';
    select.innerHTML = options(picker.records, picker.selected, picker.blankLabel, false, picker.extraOptions);
    status.textContent = matchStatus(picker.records);
    status.hidden = picker.records.length <= patientOptionLimit;
  };
  for (const surface of surfaces) {
    surface.addEventListener('input', event => {
      if (!event.target.matches('[data-patient-filter]')) return;
      const { picker, input, select, status } = parts(event.target), matches = matchingPatients(picker.records, input.value);
      picker.query = input.value;
      picker.matches = matches;
      // Editing a search requires an explicit choice; it cannot silently keep or submit an old patient.
      select.innerHTML = options(matches, '', picker.blankLabel, true, picker.extraOptions);
      select.selectedIndex = 0;
      status.textContent = matchStatus(matches);
      status.hidden = false;
      const code = input.value.trim();
      if (matches.length || !lookup || !/^\d{11}$/.test(code)) return;
      lookup(code).then(({ patients }) => {
        const found = patients.length === 1 && picker.records.find(record => record.patient.id === patients[0].id);
        if (!found || picker.query !== input.value || !input.isConnected) return;
        picker.matches = [found];
        select.innerHTML = options([found], '', picker.blankLabel, true, picker.extraOptions);
        status.textContent = matchStatus([found]);
      }, () => {});
    });
    surface.addEventListener('change', event => {
      if (!event.target.matches('[data-patient-picker] select')) return;
      const control = parts(event.target);
      control.picker.selected = control.select.value;
      restore(control);
    }, true);
    surface.addEventListener('keydown', event => {
      if (!event.target.matches('[data-patient-filter]')) return;
      const control = parts(event.target);
      if (control.select.hasAttribute('data-searchable') && event.key !== 'Escape') return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); restore(control); }
      if (event.key === 'ArrowDown' || event.key === 'Enter') {
        event.preventDefault();
        const matches = matchingPatients(control.picker.records, control.input.value);
        if (event.key === 'Enter' && matches.length === 1) {
          control.select.value = matches[0].patient.id;
          control.select.dispatchEvent(new Event('change', { bubbles: true }));
        } else control.select.focus();
      }
    });
  }
}
