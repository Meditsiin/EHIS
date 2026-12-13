const active = new Map(), installed = new WeakSet();
const gap = 4, margin = 8, maxHeight = 288;

// Returning from an option or rebuilding a closed picker is not a request for suggestions.
const restoringFocus = new WeakSet();
export const isRestoringPickerFocus = input => restoringFocus.has(input);
export function restorePickerFocus(input) {
  restoringFocus.add(input);
  try { input.focus({ preventScroll: true }); }
  finally { restoringFocus.delete(input); }
}

// Invalidating a selection can remove dependent fields. Keep enough space for
// the current dialog and scroll position until a replacement is selected.
export function reserveSearchHeight(form) {
  const dialog = form.closest('dialog');
  if (!dialog || form.style.minHeight) return;
  // Leave one pixel of overflow so an existing scrollbar doesn't disappear.
  const removable = Math.max(0, dialog.scrollHeight - dialog.clientHeight - dialog.scrollTop - 1);
  form.style.minHeight = `${Math.max(0, form.getBoundingClientRect().height - removable)}px`;
}

function position(input, popup) {
  if (!input.isConnected || !popup.isConnected || !input.getClientRects().length) { closeSearchPopup(popup); return; }
  const anchor = input.getBoundingClientRect(), width = document.documentElement.clientWidth, height = innerHeight;
  if (anchor.bottom < 0 || anchor.top > height) { closeSearchPopup(popup); return; }
  const below = height - anchor.bottom - gap - margin, above = anchor.top - gap - margin;
  popup.style.width = `${Math.min(anchor.width, width - margin * 2)}px`;
  const available = Math.min(maxHeight, Math.max(below, above));
  popup.style.maxHeight = `${available}px`;
  const header = popup.querySelector(':scope > .search-popup-header');
  if (header) popup.style.scrollPaddingTop = `${header.offsetHeight}px`;
  const box = popup.getBoundingClientRect();
  popup.style.left = `${Math.max(margin, Math.min(anchor.left, width - box.width - margin))}px`;
  // Keep the same side of the input as short loading messages give way to longer lists.
  popup.style.top = `${Math.max(margin, Math.min(below >= available ? anchor.bottom + gap : anchor.top - box.height - gap, height - box.height - margin))}px`;
}
// Append in place so focus and scroll position survive a page boundary. Recheck
// after layout in case a short or deduplicated page didn't fill the popup.
export function renderSearchPages(popup, results, items, render, { size = 20, next } = {}) {
  popup.onscroll = null;
  results.replaceChildren();
  popup.scrollTop = 0;
  function append(rows, loadMore) {
    let offset = 0;
    function showPage() {
      results.insertAdjacentHTML('beforeend', render(rows.slice(offset, offset + size)));
      offset += size;
      const more = offset < rows.length ? showPage : loadMore;
      if (!more) return;
      const check = () => {
        if (popup.onscroll !== check || !popup.clientHeight || popup.scrollHeight - popup.scrollTop - popup.clientHeight > 96) return;
        popup.onscroll = null;
        more();
      };
      popup.onscroll = check;
      requestAnimationFrame(check);
    }
    showPage();
  }
  append(items, next);
  return append;
}
export function openSearchPopup(input, popup) {
  if (!popup || !input.getBoundingClientRect) return;
  if (!input.isConnected || !input.getClientRects().length) { closeSearchPopup(popup); return; }
  popup.hidden = false;
  if (!popup.matches(':popover-open')) popup.showPopover();
  active.set(popup, input);
  input.setAttribute('aria-expanded', 'true');
  for (const [open, anchor] of active) position(anchor, open);
}
// Some pickers move focus to a result, others keep it on the input and set
// aria-activedescendant. Use the same action as a click for both.
export function acceptSearchResult(event, input, popup, enterPending) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
      (event.key === 'Tab' && event.shiftKey)) return;
  if (event.key === 'Enter') event.preventDefault();
  if (popup.hidden || !popup.matches(':popover-open')) return;
  const options = [...popup.querySelectorAll('button[role="option"], button.rx-result')]
    .filter(button => !button.matches(':disabled,[aria-disabled="true"]') && !button.closest('[hidden],[inert]'));
  const activeId = input.getAttribute('aria-activedescendant');
  const highlighted = options.includes(event.target) ? event.target : options.find(option => option.id === activeId);
  const option = highlighted || options[0];
  if (!option) {
    if (event.key === 'Enter') enterPending?.();
    return;
  }
  event.stopPropagation();
  option.click();
  if (event.key !== 'Tab') return;
  // Tab advances from the picker even if a redraw replaced its input. Some
  // selections already move to the next field, so don't skip it a second time.
  const current = document.activeElement;
  const replaced = !input.isConnected && input.id && current?.id === input.id;
  if (current !== input && !replaced) event.preventDefault();
}
// Staff and choice pickers move focus through the rendered page of options.
// Each picker owns the selection it must restore on Escape.
export function bindPickerKeys(surface, find, open, dismiss) {
  surface.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(event.key)) return;
    const control = find(event.target);
    if (!control) return;
    const { input, results, popup } = control;
    if (event.target !== input && !results.contains(event.target)) return;
    if (event.defaultPrevented) return dismiss(control, true);
    if (event.key === 'Escape') {
      if (results.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      dismiss(control);
      return;
    }
    if (event.key === 'Tab' || event.key === 'Enter') return acceptSearchResult(event, input, popup);
    event.preventDefault();
    if (results.hidden) open(control);
    const buttons = [...results.querySelectorAll('button[role="option"]')], index = buttons.indexOf(event.target);
    if (event.key === 'ArrowDown') buttons[Math.min(index + 1, buttons.length - 1)]?.focus();
    else if (index > 0) buttons[index - 1].focus();
    else input.focus();
  });
}
// Diagnosis and medicine results are buttons. Keep focus inside the picker while
// navigating them, and dismiss pending lookups when the user leaves the field.
export function bindResultSearch(input, popup, { open, cancel, enterPending, freeText = false }) {
  const show = () => { if (popup.hidden) open(); };
  const dismiss = () => {
    cancel?.();
    closeSearchPopup(popup);
  };
  input.addEventListener('focus', () => { if (input.value) input.select(); show(); });
  input.addEventListener('click', show);
  for (const element of [input, popup]) {
    element.addEventListener('focusout', event => {
      if (event.relatedTarget !== input && !popup.contains(event.relatedTarget)) dismiss();
    });
    element.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !popup.hidden) {
        event.preventDefault();
        event.stopPropagation();
        input.focus({ preventScroll: true });
        dismiss();
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        // Tabbing past an optional editable field must not fill it from an unfiltered list.
        if (freeText && event.target === input && (input.hasAttribute('data-explicit-choice') || (event.key === 'Tab' && !input.value.trim()))) return;
        acceptSearchResult(event, input, popup, enterPending);
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        show();
        const options = [...popup.querySelectorAll('button')], index = options.indexOf(event.target);
        if (event.key === 'ArrowDown') options[index + 1]?.focus();
        else (options[index - 1] || input).focus();
      }
    });
  }
}
export function closeSearchPopup(popup) {
  if (!popup) return;
  popup.onscroll = null;
  active.get(popup)?.setAttribute('aria-expanded', 'false');
  active.delete(popup);
  if (popup.matches(':popover-open')) popup.hidePopover();
  popup.hidden = true;
}
// A top-layer popup keeps suggestions out of layout and outside clipped dialogs and tables.
export function installSearchPopups() {
  if (!globalThis.document?.head || typeof document.querySelector !== 'function' || installed.has(document)) return;
  installed.add(document);
  const link = document.createElement('link');
  document.head.append(Object.assign(link, { rel: 'stylesheet', href: new URL('./search-popup.css', import.meta.url).href }));
  const reposition = event => {
    if (event?.target?.closest?.('.search-popup')) return;
    for (const [popup, input] of active) position(input, popup);
  };
  document.addEventListener('scroll', reposition, true);
  window.addEventListener('resize', reposition);
  window.visualViewport?.addEventListener('resize', reposition);
}
