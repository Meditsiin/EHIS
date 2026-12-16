import { t } from './i18n.js';
import { h, input } from './views.js';
import { queueSearchPages, cancelSearch } from './catalogue-client.js';
import { bindResultSearch, closeSearchPopup, openSearchPopup, renderSearchPages } from './search-popup.js';

// This text field is the sole submitted value. Neither a pending request nor an
// unavailable catalogue can invalidate it or replace text without a choice.
export function addressInput(id, label, value = '') {
  return input(id, label, value, `name="address" maxlength="160" data-address-search
    placeholder="${h(t('Search or type, e.g. Näidise 12'))}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-options"`);
}

export function installAddressSearch(dialog) {
  const field = dialog.querySelector('input[data-address-search]');
  if (!field) return;
  const popup = document.createElement('div');
  popup.className = 'search-popup address-popup';
  popup.popover = 'manual';
  popup.hidden = true;
  popup.innerHTML = `<span role="status"></span>
    <div role="listbox" id="${field.id}-options" aria-label="${h(t('Address matches (demo)'))}">
      <div class="address-results"></div>
      <button type="button" class="choice-result address-manual" role="option" tabindex="-1" hidden>${h(t('Keep address as typed'))}</button>
    </div>`;
  field.after(popup);
  const status = popup.querySelector('[role="status"]'), results = popup.querySelector('.address-results');
  const manual = popup.querySelector('.address-manual');
  let timeout, committed = field.value;
  function cancel() {
    clearTimeout(timeout);
    cancelSearch(field);
  }
  function message(text) {
    status.textContent = text;
    status.hidden = !text;
    openSearchPopup(field, popup);
  }
  function search() {
    cancel();
    results.replaceChildren();
    popup.onscroll = null;
    manual.hidden = true;
    const query = field.value.trim();
    if (query.length < 3 || field.disabled || field.readOnly) return closeSearchPopup(popup);
    message(t('Loading…'));
    const failed = () => {
      cancel();
      message(t('Address search unavailable. You can still enter the address manually.'));
    };
    const startTimeout = () => { timeout = setTimeout(failed, 4000); };
    startTimeout();
    let append;
    queueSearchPages(field, { kind: 'address', query }, (rows, next) => {
      clearTimeout(timeout);
      if (field.value.trim() !== query || popup.hidden) return;
      if (!rows.length) return message(t('No matches. You can keep the address as typed.'));
      const more = next && (() => { startTimeout(); next(); });
      const buttons = items => items.map(row => `<button type="button" class="choice-result" tabindex="-1" role="option" data-address="${h(row.address)}">
        <span>${h(row.address)}</span><small>${row.municipality === row.settlement ? '' : h(row.municipality) + ' · '}${h(row.county)}</small></button>`).join('');
      if (append) append(rows, more);
      else append = renderSearchPages(popup, results, rows, buttons, { next: more });
      manual.hidden = false;
      message('');
    }, failed);
  }
  // A browser can focus a field underneath a sticky footer on a narrow screen.
  field.addEventListener('focus', () => {
    const footer = dialog.querySelector('.dialog-footer'), bounds = field.getBoundingClientRect();
    if (footer && bounds.bottom > footer.getBoundingClientRect().top) field.scrollIntoView({ block: 'center' });
  });
  // Tabbing past a saved or explicitly kept address must never replace it.
  const suggest = () => {
    if (field.value !== committed) return search();
    cancel();
    closeSearchPopup(popup);
  };
  bindResultSearch(field, popup, { open: suggest, cancel, freeText: true });
  field.addEventListener('input', suggest);
  popup.addEventListener('click', event => {
    const option = event.target.closest('button');
    if (!option) return;
    cancel();
    committed = option.dataset.address ?? field.value;
    if (option.dataset.address) {
      field.value = committed;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
    closeSearchPopup(popup);
  });
}
