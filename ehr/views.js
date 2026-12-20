// Shared view building blocks (see STYLE.md): every module builds its icons, form fields, dialog footers and error boxes
// from these instead of keeping its own copy, so the same thing looks and behaves the same everywhere.
import { t, recordText, localeTag } from './i18n.js';
import { renderRichText } from './rich-text.js';
import { inputValue } from './date-input.js';
export { inputValue, installDateInputs } from './date-input.js';

export const h = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
export const r = value => h(recordText(value));
export const surgicalSpecimenText = specimen => specimen ? ['Container', 'Site', 'Laterality', 'Material'].map((label, index) => `${h(t(label))}: ${h(index === 2 ? t(specimen.side) : specimen[['container', 'site', 'side', 'material'][index]])}`).join(' · ') : '';
export const richText = value => `<div class="rich-text">${renderRichText(value)}</div>`;
// SIM16 2a: a changed (replaced) order on the administration chart says so, so its earlier doses are not read as a second order.
export const medicationStopBadge = (medication, stamp) => ['Stopped', 'Replaced'].includes(medication.status) ? `<span class="badge neutral">${h(t(medication.status))}${medication.stoppedAt || medication.end ? ` · ${h(stamp(medication.stoppedAt || medication.end))}` : ''}</span>` : '';
const paths = {
  camera: '<path d="M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>',
  chat: '<path d="M7 18H6a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-5l-6 4z"/><path d="M7 11h.01M12 11h.01M17 11h.01" stroke-width="2.6"/>',
  send: '<path d="M12 20V4m-7 7 7-7 7 7" stroke-width="2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  tuck: '<path d="m9 6 6 6-6 6M20 5v14"/>',
  minimise: '<path d="M5 12h14"/>',
  people: '<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6m5 11v-3a6 6 0 0 0-3-5"/>',
  clipboard: '<rect x="5" y="5" width="14" height="16" rx="2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m9 14 2 2 4-5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  emergency: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z"/>',
  scalpel: '<path d="m14 4 6 6-9 9a7 7 0 0 1-8 1l8-8m3-8 2-2 6 6-2 2m-9 2 6-5m-6 5 4 4"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M2 10h4l2-4 3 8 3-6 2 2h6M12 17v4m-5 0h10"/>',
  microbe: '<circle cx="12" cy="12" r="6"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3M10 10h.01M14 11h.01M12 14h.01"/>',
  ribbon: '<path d="M8 9c-2-4 0-7 4-7s6 3 4 7L7 22l-3-4L15 5M9 5l11 13-3 4-5-7"/>',
  chart: '<path d="M3 3v18h18M7 17v-6m5 6V7m5 10V4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 5m0 3h.01"/>',
  server: '<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.01M7 17.5h.01M11 6.5h6m-6 11h6"/>',
  care: '<path d="M4 13h4l3-8 3 14 3-6h3"/>',
  lab: '<path d="M9 3h6m-5 0v7l-6 9a1.4 1.4 0 0 0 1.2 2h13.6A1.4 1.4 0 0 0 20 19l-6-9V3M7 16h10"/>',
  kidney: '<path d="M14 3C8 1 3 6 3 12c0 6 4 10 8 9 3-.8 5-3 5-5 0-2-4-2-4-4s4-2 4-5c0-2-.7-3.5-2-4ZM12 12c5 0 7 3 7 8v1"/>',
  imaging: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 9l8 6m0-6-8 6M12 7v10"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  location: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  compare: '<path d="M4 4v16m5-12h11M9 16h11"/><circle cx="13" cy="8" r="2"/><circle cx="17" cy="16" r="2"/>',
  dutyPhone: '<path d="M6 3H4a2 2 0 0 0-2 2c1 9 8 16 17 17a2 2 0 0 0 2-2v-3l-5-2-2 2a16 16 0 0 1-7-7l2-2-2-5zM17 2v10m-5-5h10"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4"/>',
  pill: '<path d="m9 4-5 5a5 5 0 0 0 7 7l5-5a5 5 0 0 0-7-7ZM7 7l7 7" transform="translate(2 2)"/>',
  home: '<path d="m3 10 9-7 9 7v11h-7v-7h-4v7H3Z"/>',
  warning: '<path d="M12 3 2 21h20L12 3Zm0 6v5m0 3v.1"/>',
  note: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrowLeft: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5"/><path d="M20 3.5v5h-5"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  star: '<path d="m12 2 3.1 6.4 7 1-5.1 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5.1-5 7-1z"/>',
  bed: '<path d="M3 19V7m18 12v-8H3m0 5h18M6 11V7h5v4m3 0V7h5v4"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18m-12 5h.01M15 16h.01"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  settings: '<path d="M4 7h10m4 0h2M4 17h4m4 0h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  idCard: '<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="10" r="2"/><path d="M5 16v-1a3 3 0 0 1 6 0v1m3-7h5m-5 4h5"/>',
  smartId: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="m9 11 2 2 4-4M11 18h2"/>',
  mobileId: '<path d="M6 2h9l5 5v15H4V4a2 2 0 0 1 2-2Z"/><rect x="8" y="10" width="8" height="7" rx="1"/><path d="M8 13h8m-4-3v7"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-3.5 3.5-6 8-6s8 2.5 8 6"/>',
  key: '<circle cx="8" cy="9" r="5"/><path d="m12 13 8 8m-4-4 3-3m-6 0 3-3"/>',
  signOut: '<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m-1-8h12m-5-5 5 5-5 5"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v3"/>',
  translate: '<path d="M4 5h9M8.5 3v2c0 4-2.5 7-5 8.5M6 9c1 2 3 3.5 5.5 4.5M13 21l4-9 4 9m-6.5-3h5"/>',
  sparkle: '<path d="M10 3.5 11.8 8.2 16.5 10l-4.7 1.8L10 16.5l-1.8-4.7L3.5 10l4.7-1.8ZM18 14l.9 2.1L21 17l-2.1.9L18 20l-.9-2.1L15 17l2.1-.9Z"/>',
};
export const icon = (name, className = '') => `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.note}</svg>`;
// Dictate icon button for a long text editor; ehr/nursing-view.js records and sends the audio to the organisation's speech model.
// It is shown only when the server reports a speech model (an OpenAI key and dictation turned on). A rich-text editor moves
// buttons marked data-editor-tool into its toolbar; the status line stays under the field.
let voiceModel = () => null;
export const useDictationSetting = read => { voiceModel = read; };
export const editorToolButton = (target, iconName, label, attributes) => `<button type="button" class="icon-button" data-editor-tool="${h(target)}" aria-label="${h(t(label))}" title="${h(t(label))}" ${attributes}>${icon(iconName)}</button>`;
export const dictationButton = target => {
  if (!voiceModel()) return '';
  const supported = Boolean(globalThis.MediaRecorder && globalThis.navigator?.mediaDevices?.getUserMedia);
  return `<div data-dictation>${editorToolButton(target, 'mic', 'Dictate', `data-nu-dictate="${h(target)}" aria-pressed="false" aria-describedby="${h(target)}-dictation-status" ${supported ? '' : 'disabled'}`)}<span class="small muted" id="${h(target)}-dictation-status" data-dictation-status role="status">${supported ? '' : h(t('Dictation is unavailable in this browser. Use a supported browser over HTTPS or localhost.'))}</span></div>`;
};
export const field = (label, control) => `<label class="field">${h(t(label))}${control}</label>`;
export function scanField(id, label, { placeholder, attributes = '', detail, hideLabel = false } = {}) {
  const name = t(label) + (detail ? ' · ' + recordText(detail) : '');
  const action = t('Scan with camera');
  const camera = globalThis.navigator?.mediaDevices?.getUserMedia
    ? `<button type="button" class="icon-button" data-scan-camera title="${h(action)}" aria-label="${h(action + ' · ' + name)}">${icon('camera')}</button>` : '';
  return `<div class="field scan-field"><label for="${h(id)}"${hideLabel ? ' class="sr-only"' : ''}>${h(name)}</label><div class="scan-control"><input id="${h(id)}" autocomplete="off" spellcheck="false" autocapitalize="off" ${placeholder ? `placeholder="${h(t(placeholder))}"` : ''} ${attributes}/>${camera}</div></div>`;
}
// Standalone option lists take plain text. The select helpers accept preformatted labels.
export const selectOptions = (options, selected, renderLabel = h) => options.map(([value, text, disabled, search]) => `<option value="${h(value)}" ${(Array.isArray(selected) ? selected.includes(value) : String(value) === String(selected ?? '')) ? 'selected' : ''} ${disabled ? 'disabled' : ''}${search ? ` data-search-aliases="${h(search)}"` : ''}>${renderLabel(text)}</option>`).join('');
export const select = (id, label, options, selected, attributes = '') => `<span class="select-wrap"><select id="${id}" aria-label="${h(t(label))}" ${options.length >= 15 && !attributes.includes('data-searchable') && !attributes.includes('data-native-select') ? 'data-searchable' : ''} ${attributes}>${selectOptions(options, selected, text => text)}</select></span>`;
export const searchableSelect = (id, label, options, selected, attributes = '') => select(id, label, options, selected, 'data-searchable ' + attributes);
export const cancel = (label = 'Cancel') => `<button class="secondary-button" data-action="close-dialog">${h(t(label))}</button>`;
export const footer = (form, label, extra = '') => `${cancel()}${extra}<button type="submit" form="${form}" class="primary-button">${h(t(label))}</button>`;
export const addButton = (label, attributes) => `<button type="button" class="secondary-button record-action" ${attributes}>${icon('plus')}${h(t(label))}</button>`;
// Workspace pages name themselves in the top bar. Below it, one row: the page switch (tabs, ward) on the left, page actions on the right.
let pageTitle = '';
export const pageHeading = (title, lead = '', actions = '') => {
  pageTitle = title;
  return lead || actions ? `<div class="workspace-heading">${lead}${actions ? `<div class="row wrap workspace-heading-actions">${actions}</div>` : ''}</div>` : '';
};
export const takePageTitle = () => { const title = pageTitle; pageTitle = ''; return title; };
// A page-level switch. Switches inside a panel stay `.segmented` in that panel's header.
// Every tab stays visible on one row: a bar that doesn't fit squeezes its labels onto two lines, then scrolls.
export const viewTabs = (attr, tabs, current, label) => `<nav class="view-tabs" aria-label="${h(t(label))}">${tabs.map(([tab, text, glyph, count]) => `<button type="button" data-${attr}="${h(tab)}" aria-pressed="${current === tab}">${glyph ? icon(glyph) : ''}<span>${h(t(text))}</span>${count ? `<span class="badge">${h(count)}</span>` : ''}</button>`).join('')}</nav>`;
export const sectionHeader = (title, actions = '') => `<div class="panel-header spread"><h2>${h(t(title))}</h2>${actions ? `<div class="row wrap">${actions}</div>` : ''}</div>`;
// Chart menus use one row for every entry: what it opens, with its state on the right. Headings group long menus.
export const menuItem = (label, attributes, { state = '', glyph = '' } = {}) => `<button type="button" ${attributes}>${glyph ? icon(glyph) : ''}<span>${h(t(label))}</span>${state ? `<small>${h(state)}</small>` : ''}</button>`;
export const menuGroup = (title, items) => items.trim() ? `<div class="menu-heading">${h(t(title))}</div>${items}` : '';
// Occasional actions of a view sit behind one More menu so the view keeps its space for content.
let actionMenuId = 0;
export function actionMenu(items, buttonClass = 'text-button') {
  if (!items.trim()) return '';
  const id = `action-menu-${++actionMenuId}`;
  return `<span class="action-menu"><button type="button" class="${buttonClass}" popovertarget="${id}" aria-controls="${id}">${h(t('More'))}${icon('chevronDown')}</button><div class="action-menu-list" id="${id}" popover="auto">${items}</div></span>`;
}
// Native popovers escape clipped cards; keep menus and patient details beside their buttons and inside the viewport.
export function installActionMenus() {
  const positionedPopovers = '.action-menu-list[popover],.pc-popover[popover]';
  document.addEventListener('beforetoggle', event => {
    // The queued toggle event must place a reopened menu before its old coordinates become visible.
    if (event.target.matches(positionedPopovers) && event.newState === 'open') event.target.style.visibility = 'hidden';
  }, true);
  const position = menu => {
    const trigger = document.querySelector(`[popovertarget="${menu.id}"]`);
    if (!trigger) return;
    const anchor = trigger.getBoundingClientRect(), box = menu.getBoundingClientRect();
    const below = innerHeight - anchor.bottom - 12, above = anchor.top - 12;
    const top = box.height <= below || below >= above ? anchor.bottom + 4 : anchor.top - box.height - 4;
    const left = menu.matches('.pc-popover,.chart-menu') ? anchor.left : anchor.right - box.width;
    menu.style.left = `${Math.max(12, Math.min(left, innerWidth - box.width - 12))}px`;
    menu.style.top = `${Math.max(12, Math.min(top, innerHeight - box.height - 12))}px`;
  };
  document.addEventListener('toggle', event => {
    if (!event.target.matches(positionedPopovers) || event.newState !== 'open') return;
    position(event.target);
    event.target.style.removeProperty('visibility');
    if (event.target.matches('.action-menu-list')) event.target.querySelector('button:not(:disabled),a[href],input:not(:disabled)')?.focus();
  }, true);
  document.addEventListener('click', event => {
    const menu = event.target.closest('.action-menu-list[popover]');
    if (menu?.isConnected && menu.matches(':popover-open') && event.target.closest('button,a')) menu.hidePopover();
  });
  const reposition = () => document.querySelectorAll('.action-menu-list:popover-open,.pc-popover:popover-open').forEach(position);
  window.addEventListener('resize', reposition);
  document.addEventListener('scroll', reposition, true);
}
export const input = (id, label, value = '', attributes = '') => `<input id="${id}" aria-label="${h(t(label))}" value="${h(value)}" autocomplete="off" ${attributes}/>`;
// Decimal fields: type="number" empties itself on "38,9" when the browser's locale uses a dot, before any script sees it.
// So decimal fields are text fields with a decimal keypad, read with decimal() and filled with decimalText().
export const decimalInput = 'type="text" inputmode="decimal" pattern="-?[0-9]+([.,][0-9]+)?" autocomplete="off"';
// "38,9" or "38.9" → 38.9; empty or anything else → NaN, so validation reports it instead of losing it.
export const decimal = text => /^-?\d+([.,]\d+)?$/.test(String(text ?? '').trim()) ? Number(String(text).trim().replace(',', '.')) : NaN;
// A stored number shown for editing in the reader's format (38,9 in Estonian); '' for no value.
export const decimalText = number => typeof number === 'number' && Number.isFinite(number) ? new Intl.NumberFormat(localeTag(), { useGrouping: false, maximumFractionDigits: 10 }).format(number) : '';
// A laboratory value with the decimals typed at entry (6,0 stays 6,0); a value stored without them is shown by `format`.
export const resultNumber = (value, decimals, format = decimalText) => decimals && typeof value === 'number' && Number.isFinite(value)
  ? new Intl.NumberFormat(localeTag(), { useGrouping: false, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value) : format(value);
// Rows (first row = headers) as RFC 4180 CSV with a BOM so Excel reads UTF-8; text cells starting with = + - @ get a ' so they never run as formulas.
export const csvText = rows => '﻿' + rows.map(row => row.map(cell => { const text = typeof cell === 'number' ? String(cell) : String(cell ?? '').replace(/^[=+\-@\t\r\n]/, "'$&"); return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; }).join(',')).join('\r\n');
// Offers text as a file download in the browser.
export function downloadFile(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// The value of a field in the open dialog, trimmed; '' when the field is not there.
export const value = id => inputValue(document.querySelector(`#detail-dialog #${id}`))?.trim() ?? '';
export const panel = (title, body, actions = '') => `<section class="panel"><div class="panel-header wrap"><div><h2>${h(t(title))}</h2></div>${actions ? `<div class="row wrap">${actions}</div>` : ''}</div><div class="panel-body stack">${body}</div></section>`;
export const badge = (label, colour = 'neutral') => `<span class="badge ${h(colour)}">${h(t(label))}</span>`;
export const demoBadge = () => badge('Demo');
export const errorBox = (id = 'dialog-error') => `<div id="${id}" class="dialog-error" role="alert" hidden></div>`;
// The open dialog's box first, so a box with the same id in the page behind it is never the one filled.
export function showError(error, id = 'dialog-error') {
  const box = document.querySelector(`#detail-dialog #${id}`) || document.getElementById(id);
  if (!box) return false;
  box.textContent = t(error?.message || error);
  box.hidden = false;
  // A form check clears as soon as a field changes (app.js); a refused save stays.
  box.dataset.validation = '';
  box.scrollIntoView({ block: 'center' });
  return true;
}
