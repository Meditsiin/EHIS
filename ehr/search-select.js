import { sample } from './catalogue-data.js';
import { cancelSearch } from './catalogue-client.js';
import { h } from './views.js';
import { t } from './i18n.js';
import { foldSearch, textMatches } from './search.js';
import { bindPickerKeys, bindResultSearch, installSearchPopups, openSearchPopup, closeSearchPopup, renderSearchPages, restorePickerFocus, isRestoringPickerFocus } from './search-popup.js';
import { patientPages } from './patient-search.js';

const controls = new WeakMap(), installed = new WeakSet();
let sequence = 0;
export function matchingChoices(choices, query) {
  const search = foldSearch(query);
  return choices.filter(choice => !choice.disabled && textMatches([choice.label, choice.value, choice.group, choice.aliases || ''].map(foldSearch), search));
}
const optionsOf = select => [...select.options].map((option, index) => ({ index, value: option.value, label: option.label.trim(), aliases: option.dataset.searchAliases, group: option.parentElement.tagName === 'OPTGROUP' ? option.parentElement.label : '', disabled: option.disabled || option.hidden || option.parentElement.disabled || option.parentElement.hidden, selected: option.selected }));
function searchOptions(select, choices, query) {
  if (!select.hasAttribute('data-search-keys')) return matchingChoices(choices, query);
  // Match shortcuts before accent folding, including when a key is unavailable.
  const key = query.trim().toLowerCase().normalize('NFC').replaceAll('×', 'x').replace(/\s+/g, '');
  const exact = key && select.dataset.searchKeys.split(' ').includes(key);
  const matches = exact ? choices.filter(choice => !choice.disabled && select.options[choice.index].dataset.keys?.split(' ').includes(key))
    : matchingChoices(choices, query);
  // Tabbing through an existing schedule must preserve its custom times.
  if (!key) matches.sort((a, b) => Number(b.selected) - Number(a.selected));
  for (const choice of matches) choice.group = select.options[choice.index].dataset.hint || '';
  return matches;
}
const selectedValues = select => [...select.selectedOptions].map(option => option.value);
const close = control => { cancelSearch(control.select); closeSearchPopup(control.popup); control.results.hidden = true; control.input.setAttribute('aria-expanded', 'false'); if (!control.select.hasAttribute('data-search-filtered')) control.status.hidden = true; };
function validity(control) {
  const { select, input } = control;
  input.disabled = select.matches(':disabled');
  control.wrapper.hidden = select.hidden;
  input.required = select.required && !select.multiple;
  input.setCustomValidity(!input.disabled && (select.validity.customError || !select.multiple && control.pending || select.required && !selectedValues(select).some(Boolean)) ? select.validity.customError ? select.validationMessage : t('Choose an option from the results.') : '');
}
function sync(control) {
  const { select, input, chips } = control;
  control.committed = selectedValues(select);
  control.pending = false;
  const label = select.multiple ? '' : select.selectedOptions[0]?.textContent.trim() || '';
  input.value = select.value ? label : '';
  input.placeholder = !select.value && !select.hasAttribute('data-search-filtered') ? label || control.hint : control.hint;
  chips.innerHTML = select.multiple ? optionsOf(select).filter(option => option.selected && option.value).map(option => `<span class="choice-chip"><span>${h(option.label)}</span><button type="button" class="text-button" data-choice-remove="${option.index}" aria-label="${h(t('Remove') + ': ' + option.label)}" ${select.matches(':disabled') ? 'disabled' : ''}>×</button></span>`).join('') : '';
  validity(control);
}
function render(control, query = '') {
  const { select, input, results, status, popup } = control;
  const all = optionsOf(select);
  // A selected historical option can stay in the native control. The popup
  // lists the active registry only, including its first page on an empty query.
  const registryOnly = !sample && ['operation', 'tariff', 'service'].includes(select.dataset.reference);
  // Keep meaningful empty choices such as "Any doctor", but skip prompts.
  const prompt = t('Choose');
  const choices = all.filter(({ selected, value, label }) => {
    if (select.multiple && selected) return false;
    if (value) return !registryOnly;
    return !select.required && label && label !== prompt && label !== t('Choose…') && !label.startsWith(prompt + ' ');
  });
  const filtered = select.hasAttribute('data-search-filtered');
  const matches = filtered ? choices.filter(option => {
    if (option.disabled) return false;
    if (!query.trim()) return true;
    // The patient matcher already filtered patient rows. Synthetic choices
    // like "Unknown patient" must also match before they can be the first hit.
    return option.value && (!select.options[option.index].hasAttribute('data-search-extra') ||
      textMatches([option.value, option.label], query));
  }) : searchOptions(select, choices, query);
  const buttons = rows => rows.map(option => `<button type="button" class="choice-result" role="option" aria-selected="${option.selected}" tabindex="-1" data-choice-index="${option.index}" data-choice-value="${h(option.value)}"><span>${h(option.label)}</span>${option.group ? `<small>${h(option.group)}</small>` : ''}</button>`).join('');
  control.extra = [];
  function extraOption([value, label, commit]) {
    const option = { value, label, commit, selected: false, index: -control.extra.length - 1 };
    control.extra.push(option);
    return option;
  }
  function updateStatus(empty, pending) {
    if (!filtered) {
      status.textContent = !empty ? '' : pending ? t('Loading…') : t('No matching options.');
      status.hidden = !status.textContent;
    }
  }
  const patients = filtered && patientPages(select, (rows, next) => append(rows.map(extraOption), next));
  const reference = select.dataset.reference;
  const browse = reference && !registryOnly && !query.trim() && matches.length > 0;
  let append = renderSearchPages(popup, results, matches, buttons, { next: browse ? lookupReference : patients });
  updateStatus(!matches.length, reference);
  // Keep the native select small. A reference result becomes an option only on selection.
  if (reference) {
    cancelSearch(select);
    if (!browse) lookupReference();
  }
  function lookupReference() {
    const existing = new Map(all.map(option => [option.value, option]));
    const seen = new Set(browse ? matches.map(option => option.value) : []);
    let rankMatches = !browse;
    control.lookup(select, query, (found, next) => {
      const rows = [];
      for (const item of found) {
        const [value] = item;
        if (seen.has(value)) continue;
        seen.add(value);
        const option = existing.get(value) || extraOption(item);
        if (!option.disabled && !(select.multiple && option.selected)) rows.push(option);
      }
      if (rankMatches) {
        rankMatches = false;
        for (const option of matches) if (!seen.has(option.value)) { seen.add(option.value); rows.push(option); }
        append = renderSearchPages(popup, results, rows, buttons, { next });
      } else append(rows, next);
      updateStatus(!results.childElementCount, next);
      openSearchPopup(input, popup);
    }, () => { status.textContent = t('Could not load the reference data.'); status.hidden = false; });
  }
  results.hidden = input.disabled;
  input.setAttribute('aria-expanded', String(!results.hidden));
  validity(control);
  if (!input.disabled && !select.hidden) openSearchPopup(input, control.popup);
  else closeSearchPopup(control.popup);
}
function choose(control, index, remove = false) {
  const { select, input } = control;
  if (index < 0) {
    const { label, value, commit } = control.extra[-index - 1];
    commit?.();
    select.add(new Option(label, value));
    index = select.options.length - 1;
  }
  const option = select.options[index];
  if (!option || select.matches(':disabled') || option.disabled || option.hidden || option.parentElement.disabled || option.parentElement.hidden) return;
  const unchanged = select.hasAttribute('data-search-keys') && option.selected && !control.pending;
  if (select.multiple) option.selected = !remove;
  else select.selectedIndex = index;
  sync(control);
  restorePickerFocus(input);
  if (select.multiple) render(control);
  else close(control);
  if (!unchanged) select.dispatchEvent(new Event('change', { bubbles: true }));
}
let lookup;
function enhance(select) {
  if (controls.has(select) || select.hasAttribute('data-native-select')) return;
  if (!select.id) select.id = 'search-select-' + ++sequence;
  const id = select.id, patient = select.closest('[data-patient-picker]');
  const previous = patient?.querySelector('[data-patient-filter]');
  const wrapper = document.createElement('span');
  wrapper.className = 'search-select';
  wrapper.dataset.searchSelect = id;
  const input = previous || document.createElement('input');
  const focused = document.activeElement === select || document.activeElement === input;
  input.type = 'search'; input.id = id + '-search'; input.autocomplete = 'off';
  input.dataset.choiceSearch = '';
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-haspopup', 'listbox'); input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', id + '-choices');
  const label = select.labels?.[0]?.cloneNode(true);
  // Hints inside the label (.small) are not part of the name (SIM13 3A6: "KiirtekstIsiklikud tekstilõigud").
  label?.querySelectorAll('select,input,textarea,button,.small').forEach(element => element.remove());
  input.setAttribute('aria-label', select.getAttribute('aria-label') || label?.textContent.trim() || t('Search options'));
  if (!previous) input.placeholder = t('Search options');
  const describedBy = select.getAttribute('aria-describedby');
  if (describedBy) input.setAttribute('aria-describedby', describedBy);
  const chips = document.createElement('span'), results = document.createElement('span');
  chips.className = 'choice-chips'; results.className = 'choice-results';
  results.dataset.choiceResults = ''; results.id = id + '-choices'; results.hidden = true;
  results.setAttribute('role', 'listbox'); results.setAttribute('aria-label', input.getAttribute('aria-label'));
  if (select.multiple) results.setAttribute('aria-multiselectable', 'true');
  const status = patient?.querySelector('[role="status"]') || document.createElement('span');
  if (!previous) { status.className = 'small muted'; status.setAttribute('role', 'status'); status.hidden = true; }
  status.dataset.choiceStatus = '';
  if (!status.id) status.id = id + '-choice-status';
  input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), status.id].filter(Boolean).join(' '));
  for (const label of [...select.labels || []]) label.htmlFor = input.id;
  const popup = document.createElement('span');
  popup.className = 'search-popup'; popup.popover = 'manual'; popup.hidden = true;
  popup.append(results, status);
  select.before(wrapper);
  wrapper.append(select, chips, input, popup);
  select.classList.add('search-select-value'); select.tabIndex = -1; select.setAttribute('aria-hidden', 'true');
  const control = { select, wrapper, input, chips, results, status, popup, lookup, hint: input.placeholder };
  controls.set(select, control);
  const query = previous?.value;
  sync(control);
  if (query) { input.value = query; control.pending = true; validity(control); }
  if (select.hasAttribute('data-search-committed')) control.committed = [select.dataset.searchCommitted];
  if (focused) { input.focus(); render(control, control.pending ? input.value : ''); }
}
export function refreshSearchSelect(select) {
  const control = controls.get(select);
  if (control) { sync(control); close(control); }
}
// Editable fields keep their text even when it isn't one of the suggestions. The
// datalist is only a source of options, including asynchronously loaded names.
function enhanceSuggestions(input) {
  const list = document.getElementById(input.dataset.suggestions);
  if (!list || input.hasAttribute('aria-controls')) return;
  const popup = document.createElement('div');
  popup.id = 'suggestions-' + ++sequence;
  popup.className = 'rx-results search-popup';
  popup.popover = 'manual';
  popup.hidden = true;
  input.autocomplete = 'off';
  input.setAttribute('aria-controls', popup.id);
  input.setAttribute('aria-expanded', 'false');
  input.after(popup);
  const show = () => {
    if (input.disabled || input.readOnly || input !== document.activeElement) return;
    const matches = matchingChoices([...list.options].map(option => ({ value: option.value, disabled: option.disabled })), input.value);
    if (!matches.length) return closeSearchPopup(popup);
    renderSearchPages(popup, popup, matches, rows => rows.map(({ value }) =>
      `<button type="button" class="rx-result" tabindex="-1" data-input-suggestion="${h(value)}">${h(value)}</button>`).join(''));
    openSearchPopup(input, popup);
  };
  let active = false;
  const open = () => { active = true; show(); };
  bindResultSearch(input, popup, { open, cancel: () => { active = false; }, freeText: true });
  input.addEventListener('input', open);
  new MutationObserver(() => { if (active) show(); }).observe(list, { childList: true });
  popup.addEventListener('click', event => {
    const option = event.target.closest('[data-input-suggestion]');
    if (!option) return;
    input.value = option.dataset.inputSuggestion;
    input.focus({ preventScroll: true });
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    active = false;
    closeSearchPopup(popup);
  });
}
export function upgradeSearchSelects(surface) {
  surface.querySelectorAll('select[data-searchable]').forEach(enhance);
  surface.querySelectorAll('input[data-suggestions]').forEach(enhanceSuggestions);
}
// Retain the canonical select so dependent options, domain readers and multi-selection share one value.
export function installSearchSelects(surfaces, referenceLookup) {
  lookup = referenceLookup;
  installSearchPopups();
  if (!document.querySelector('[data-search-select-styles]')) {
    const link = document.createElement('link'); link.dataset.searchSelectStyles = '';
    document.head.append(Object.assign(link, { rel: 'stylesheet', href: new URL('./search-select.css', import.meta.url).href }));
  }
  for (const surface of surfaces) {
    if (installed.has(surface)) continue;
    installed.add(surface);
    const find = target => {
      const wrapper = target.closest?.('[data-search-select]');
      return wrapper && controls.get(wrapper.querySelector('select'));
    };
    const scan = () => upgradeSearchSelects(surface);
    scan();
    new MutationObserver(changes => {
      scan();
      const changed = new Set(changes.map(change => change.target.closest?.('select')).filter(Boolean));
      for (const change of changes) if (change.target.matches?.('fieldset')) for (const select of change.target.querySelectorAll('select[data-searchable]')) changed.add(select);
      for (const select of changed) {
        const control = controls.get(select);
        if (!control) continue;
        if (control.pending && select.hasAttribute('data-search-filtered')) { render(control, control.input.value); continue; }
        sync(control); close(control);
      }
    }).observe(surface, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'required', 'selected', 'label', 'hidden', 'data-searchable'] });
    surface.addEventListener('change', event => {
      if (event.target.matches('[data-choice-search]')) { event.stopImmediatePropagation(); return; }
      const control = controls.get(event.target);
      if (control) { const open = !control.results.hidden; sync(control); if (control.select.multiple && open) render(control); else close(control); }
    }, true);
    surface.addEventListener('focusin', event => {
      const canonical = controls.get(event.target);
      if (canonical) return restorePickerFocus(canonical.input);
      const control = find(event.target);
      if (control && event.target === control.input && !isRestoringPickerFocus(control.input)) {
        if (!control.pending && !control.select.multiple) control.input.select();
        render(control, control.pending ? control.input.value : '');
      }
    });
    surface.addEventListener('focusout', event => {
      const control = find(event.target);
      if (!control || control.wrapper.contains(event.relatedTarget)) return;
      // A navigation field must continue to name the displayed view after an abandoned search.
      if (control.pending && control.select.hasAttribute('data-revert-on-blur')) {
        control.select.value = control.committed[0];
        sync(control);
      }
      close(control);
    });
    // The patient filter replaces its options during input. Mark the query
    // pending before the mutation observer can sync the blank selection over it.
    surface.addEventListener('input', event => {
      if (event.target.matches('[data-patient-filter]')) {
        const control = find(event.target);
        if (control) control.pending = true;
      }
    }, true);
    surface.addEventListener('input', event => {
      const control = find(event.target);
      if (!control || event.target !== control.input) return;
      if (!control.select.multiple) { control.select.selectedIndex = -1; control.pending = true; }
      render(control, control.input.value);
      const blank = optionsOf(control.select).find(option => option.value === '' && !option.disabled);
      if (!control.input.value && !control.select.multiple && blank) choose(control, blank.index);
    });
    surface.addEventListener('click', event => {
      const target = event.target.closest?.('[data-choice-index],[data-choice-remove],[data-choice-search]');
      const control = target && find(target);
      if (!control || control.select.matches(':disabled')) return;
      if (target.hasAttribute('data-choice-index') || target.hasAttribute('data-choice-remove')) {
        event.preventDefault();
        choose(control, Number(target.dataset.choiceIndex ?? target.dataset.choiceRemove), target.hasAttribute('data-choice-remove'));
      } else render(control, control.pending ? control.input.value : '');
    });
    bindPickerKeys(surface, find, control => render(control, control.pending ? control.input.value : ''), (control, handled) => {
      // The patient picker already restored its own options.
      if (handled) { sync(control); close(control); return; }
      if (control.select.multiple) {
        for (const option of control.select.options) option.selected = control.committed.includes(option.value);
      } else if (control.committed.length) control.select.value = control.committed[0];
      else control.select.selectedIndex = -1;
      sync(control); close(control);
      restorePickerFocus(control.input);
    });
    surface.addEventListener('invalid', event => {
      const control = controls.get(event.target);
      if (control && !control.input.disabled) { event.preventDefault(); validity(control); control.input.focus(); }
    }, true);
  }
}
