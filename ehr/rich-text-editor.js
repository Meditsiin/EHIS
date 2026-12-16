import { t } from './i18n.js';
import { encodeRichText, renderRichText, plainText } from './rich-text.js';
import { h } from './views.js';

const editors = new WeakMap(), hosts = new WeakMap(), observed = new WeakSet();
const nativeValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
const escapeText = text => text.replace(/\\/g, '\\\\').replace(/\*/g, '\\*').replace(/(^|\n)([ \t]*)(#{1,6}|[-+]|[1-9]\d*\.)(?=[ \t])/g, (_, before, spaces, marker) => before + spaces + marker.replace(/[#.+-]/g, character => '\\' + character)).replace(/\u00a0/g, ' ');
const blocks = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE']);
let selectionInstalled = false;

function marked(marker, content) {
  return content.split('\n').map(line => line.replace(/^(\s*)(.*?)(\s*)$/, (_, before, text, after) => text ? before + marker + text + marker + after : line)).join('\n');
}
function inline(node) {
  if (node.nodeType === Node.TEXT_NODE) return escapeText(node.textContent);
  if (node.nodeType !== Node.ELEMENT_NODE || ['SCRIPT', 'STYLE', 'IMG'].includes(node.tagName)) return '';
  if (node.tagName === 'BR') return '\n';
  const content = [...node.childNodes].filter(child => !['UL', 'OL'].includes(child.nodeName)).map(inline).join('');
  return ['B', 'STRONG'].includes(node.tagName) ? marked('**', content) : ['I', 'EM'].includes(node.tagName) ? marked('*', content) : content;
}
function listLines(list) {
  return [...list.children].flatMap(item => {
    if (item.tagName !== 'LI') return [];
    const parts = [];
    let pending = '';
    for (const child of item.childNodes) {
      if (['UL', 'OL'].includes(child.nodeName)) continue;
      if (blocks.has(child.nodeName)) { if (pending) parts.push(pending); pending = ''; parts.push(inline(child)); }
      else pending += inline(child);
    }
    if (pending) parts.push(pending);
    const lines = parts.join('\n').split('\n').filter(line => plainText(line).trim()).map(line => `${list.tagName === 'OL' ? '1.' : '-'} ${line}`);
    return [...lines, ...[...item.children].filter(child => ['UL', 'OL'].includes(child.tagName)).flatMap(listLines)];
  });
}
// Flatten lists and discard unsupported markup; only the shared Markdown dialect reaches the API.
export function richTextFromDom(container) {
  const result = [];
  let pending = '';
  const flush = () => { if (pending) result.push(pending.replace(/\n+$/, '')); pending = ''; };
  for (const node of container.childNodes) {
    if (['UL', 'OL'].includes(node.nodeName)) { flush(); result.push(listLines(node).join('\n')); }
    else if (blocks.has(node.nodeName)) {
      flush();
      const content = inline(node).replace(/\n+$/, '');
      if (['H1', 'H2', 'H3', 'H4', 'H5', 'H6'].includes(node.nodeName)) { if (plainText(content).trim()) result.push(`${'#'.repeat(Number(node.nodeName.slice(1)))} ${content.replace(/\n/g, ' ')}`); }
      else if ([...node.children].some(child => blocks.has(child.tagName) || ['UL', 'OL'].includes(child.tagName))) result.push(richTextFromDom(node));
      else result.push(content);
    } else pending += inline(node);
  }
  flush();
  return encodeRichText(result.join('\n\n').replace(/^\n+|\n+$/g, ''));
}

function remember(editor) {
  const selection = document.getSelection();
  if (selection?.rangeCount && editor.surface.contains(selection.anchorNode) && editor.surface.contains(selection.focusNode)) editor.range = selection.getRangeAt(0).cloneRange();
}
function restore(editor) {
  // Focusing from outside puts the caret at the start and the focus handler remembers it; keep the saved caret.
  const saved = editor.range;
  editor.surface.focus();
  const selection = document.getSelection();
  if (saved && editor.surface.contains(saved.startContainer) && editor.surface.contains(saved.endContainer)) {
    selection.removeAllRanges(); selection.addRange(saved);
  } else {
    const range = document.createRange(); range.selectNodeContents(editor.surface); range.collapse(false);
    selection.removeAllRanges(); selection.addRange(range);
  }
}
function validate(editor, show = false) {
  const { textarea, surface, error } = editor;
  const empty = textarea.required && !plainText(textarea.value).trim();
  const tooLong = textarea.maxLength >= 0 && textarea.value.length > textarea.maxLength;
  const message = tooLong ? t('Text can contain up to {count} characters.', { count: textarea.maxLength }) : empty ? t('Fill in this field.') : '';
  textarea.setCustomValidity(message);
  if (show) editor.showError = true;
  error.textContent = message;
  error.hidden = !message || (!editor.showError && !tooLong);
  surface.setAttribute('aria-invalid', String(Boolean(message && !error.hidden)));
  const counter = textarea.nextElementSibling;
  if (counter?.classList.contains('char-count')) { counter.textContent = `${textarea.value.length} / ${textarea.maxLength}`; counter.classList.toggle('full', textarea.maxLength >= 0 && textarea.value.length >= textarea.maxLength); }
  return !message;
}
function controls(editor) {
  const disabled = editor.textarea.disabled || editor.textarea.readOnly;
  editor.surface.contentEditable = String(!disabled);
  editor.surface.setAttribute('aria-disabled', String(disabled));
  editor.surface.setAttribute('aria-required', String(editor.textarea.required));
  editor.surface.style.minHeight = `calc(${Math.max(2, Math.min(editor.textarea.rows || 3, 12))} * 1.55em + 20px)`;
  editor.host.classList.toggle('rich-text-disabled', disabled);
  // Dictation and AI formatting buttons manage their own state; their handlers check the field.
  for (const control of editor.toolbar.querySelectorAll('button:not([data-editor-tool]), select')) control.disabled = disabled || (editor.mode === 'markdown' && !control.hasAttribute('data-rich-mode'));
  for (const button of editor.toolbar.querySelectorAll('[data-rich-mode]')) button.setAttribute('aria-pressed', String(button.dataset.richMode === editor.mode));
}
function refresh(editor) {
  editor.surface.innerHTML = renderRichText(editor.textarea.value);
  editor.range = null;
  const label = editor.textarea.getAttribute('aria-label') || editor.label;
  editor.surface.setAttribute('aria-label', label);
  editor.surface.setAttribute('lang', editor.textarea.lang || document.documentElement.lang);
  editor.surface.setAttribute('data-placeholder', editor.textarea.placeholder || '');
  controls(editor); validate(editor);
}
function sync(editor) {
  nativeValue.set.call(editor.textarea, richTextFromDom(editor.surface));
  editor.textarea.dispatchEvent(new Event('input', { bubbles: true }));
  remember(editor);
}
function command(editor, name, value = null) {
  if (editor.textarea.disabled || editor.textarea.readOnly || editor.mode !== 'visual') return;
  restore(editor);
  // shortcut: deprecated execCommand preserves native undo in the Edge prototype; replace if browser support changes.
  document.execCommand('styleWithCSS', false, false);
  document.execCommand(name, false, value);
  sync(editor);
}
function mode(editor, next) {
  if (editor.mode === next) return;
  // Visual edits already sync on input. Reading the source must not rewrite
  // untouched Markdown (e.g. numbered lists) or mark a new section as edited.
  if (next === 'visual') refresh(editor);
  editor.mode = next;
  editor.host.dataset.mode = next;
  editor.textarea.hidden = next !== 'markdown';
  editor.surface.hidden = next !== 'visual';
  controls(editor);
  if (next === 'markdown') editor.nativeFocus();
  else restore(editor);
}
function toolbarState(editor) {
  if (editor.mode !== 'visual') return;
  for (const button of editor.toolbar.querySelectorAll('[data-rich-command]')) {
    let active = false;
    try { active = document.queryCommandState(button.dataset.richCommand); } catch {}
    button.setAttribute('aria-pressed', String(active));
  }
  const selection = document.getSelection(), anchor = selection?.anchorNode;
  const element = anchor?.nodeType === Node.ELEMENT_NODE ? anchor : anchor?.parentElement;
  const block = element?.closest('h1,h2,h3,h4,h5,h6,p,div');
  editor.toolbar.querySelector('[data-rich-block]').value = /^H[1-6]$/.test(block?.tagName || '') ? block.tagName.toLowerCase() : 'p';
}

function upgrade(textarea) {
  if (editors.has(textarea) || textarea.readOnly) return;
  const host = Object.assign(document.createElement('div'), { className: 'rich-text-editor' });
  host.dataset.mode = 'visual';
  const toolbar = Object.assign(document.createElement('div'), { className: 'rich-text-toolbar' });
  toolbar.setAttribute('role', 'toolbar'); toolbar.setAttribute('aria-label', t('Formatting'));
  const button = (name, label, content) => `<button type="button" data-rich-command="${name}" aria-label="${h(t(label))}" title="${h(t(label))}" aria-pressed="false">${content}</button>`;
  toolbar.innerHTML = `<select data-rich-block aria-label="${h(t('Text style'))}"><option value="p">${h(t('Normal text'))}</option>${[1, 2, 3, 4, 5, 6].map(level => `<option value="h${level}">${h(t('Heading {level}', { level }))}</option>`).join('')}</select>${button('bold', 'Bold', '<strong>B</strong>')}${button('italic', 'Italic', '<em>I</em>')}${button('insertUnorderedList', 'Bulleted list', '•')}${button('insertOrderedList', 'Numbered list', '1.')}<span class="rich-text-modes"><button type="button" data-rich-mode="visual">${h(t('Visual'))}</button><button type="button" data-rich-mode="markdown">${h(t('Markdown mode'))}</button></span>`;
  const surface = Object.assign(document.createElement('div'), { className: 'rich-text-surface' });
  surface.setAttribute('role', 'textbox'); surface.setAttribute('aria-multiline', 'true');
  surface.spellcheck = textarea.spellcheck;
  const error = Object.assign(document.createElement('small'), { className: 'rich-text-error', hidden: true });
  error.setAttribute('role', 'alert');
  const nativeFocus = textarea.focus.bind(textarea);
  const focused = document.activeElement === textarea;
  // A label wrapping the textarea would include its text (the saved value) in textContent; read the label without its controls.
  const labelCopy = textarea.labels?.[0]?.cloneNode(true);
  labelCopy?.querySelectorAll('textarea, input, select').forEach(control => control.remove());
  const labelText = textarea.getAttribute('aria-label') || labelCopy?.textContent.trim() || t('Formatting');
  textarea.before(host);
  host.append(toolbar, surface, textarea, error);
  textarea.classList.add('rich-text-source'); textarea.hidden = true;
  // Dictate and Format with AI, rendered after the field, join the toolbar next to the Visual and Markdown modes.
  if (textarea.id) toolbar.querySelector('.rich-text-modes').before(...textarea.getRootNode().querySelectorAll(`[data-editor-tool="${CSS.escape(textarea.id)}"]`));
  const editor = { textarea, host, toolbar, surface, error, nativeFocus, label: labelText, mode: 'visual', range: null, showError: false };
  editors.set(textarea, editor); hosts.set(host, editor);
  Object.defineProperty(textarea, 'value', { configurable: true, get() { return nativeValue.get.call(this); }, set(value) { nativeValue.set.call(this, encodeRichText(value)); refresh(editor); } });
  textarea.focus = options => editor.mode === 'visual' ? surface.focus(options) : nativeFocus(options);
  textarea.addEventListener('input', () => {
    if (editor.mode === 'markdown') { editor.surface.innerHTML = renderRichText(textarea.value); editor.range = null; }
    // The app clears field errors on bubbling input; run constraints afterwards.
    queueMicrotask(() => validate(editor));
  });
  textarea.addEventListener('invalid', event => { event.preventDefault(); validate(editor, true); textarea.focus(); });
  textarea.form?.addEventListener('reset', () => queueMicrotask(() => refresh(editor)));
  surface.addEventListener('input', () => sync(editor));
  surface.addEventListener('focus', () => { document.execCommand('defaultParagraphSeparator', false, 'p'); remember(editor); });
  surface.addEventListener('beforeinput', event => { if (event.inputType.startsWith('format') && !['formatBold', 'formatItalic'].includes(event.inputType)) event.preventDefault(); });
  surface.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && ['b', 'i', 'u'].includes(event.key.toLowerCase())) {
      event.preventDefault();
      if (event.key.toLowerCase() !== 'u') command(editor, event.key.toLowerCase() === 'b' ? 'bold' : 'italic');
    }
  });
  for (const name of ['paste', 'drop']) surface.addEventListener(name, event => {
    event.preventDefault();
    if (textarea.disabled || textarea.readOnly) return;
    const text = (event.clipboardData || event.dataTransfer)?.getData('text/plain') || '';
    if (text) { restore(editor); document.execCommand('insertText', false, text); sync(editor); }
  });
  toolbar.addEventListener('mousedown', event => { remember(editor); if (event.target.closest('button')) event.preventDefault(); });
  toolbar.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target || target.disabled) return;
    if (target.dataset.richMode) mode(editor, target.dataset.richMode);
    else if (target.dataset.richCommand) command(editor, target.dataset.richCommand);
  });
  toolbar.addEventListener('change', event => { if (event.target.hasAttribute('data-rich-block')) command(editor, 'formatBlock', event.target.value); });
  const label = host.closest('label');
  label?.addEventListener('click', event => {
    if (event.target === label) { event.preventDefault(); textarea.focus(); }
    else if (event.target.closest('.rich-text-surface')) event.preventDefault();
  });
  refresh(editor);
  if (focused) surface.focus();
}

// Inserts Markdown at the caret (at the end if the editor was never focused) and keeps the existing text.
export function insertRichText(textarea, text) {
  const editor = editors.get(textarea);
  if (editor?.mode === 'visual') {
    restore(editor);
    // Start a new paragraph so the inserted text does not run into the line at the caret.
    const anchor = document.getSelection().anchorNode, block = (anchor?.nodeType === Node.ELEMENT_NODE ? anchor : anchor?.parentElement)?.closest('p,h1,h2,h3,h4,h5,h6,li');
    const line = block && editor.surface.contains(block) ? block : anchor !== editor.surface ? anchor : null;
    if (line?.textContent.trim()) document.execCommand('insertParagraph');
    document.execCommand('insertHTML', false, renderRichText(text)); sync(editor); return;
  }
  const at = editor ? textarea.selectionEnd : textarea.value.length, before = textarea.value.slice(0, at);
  textarea.setRangeText(`${before && !before.endsWith('\n') ? '\n' : ''}${text}\n`, at, at, 'end');
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}
// Expand a personal .code at the caret without moving the surrounding text.
export function expandRichTextPhrase(textarea, phrases, suffix = '') {
  if (textarea.disabled || textarea.readOnly) return false;
  const editor = editors.get(textarea), visual = editor?.mode === 'visual';
  let before, range, block;
  if (visual) {
    const selection = document.getSelection();
    if (!selection?.rangeCount || !selection.isCollapsed || !editor.surface.contains(selection.anchorNode)) return false;
    range = selection.getRangeAt(0).cloneRange();
    const anchor = range.startContainer, element = anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement;
    block = element.closest('p,h1,h2,h3,h4,h5,h6,li') || editor.surface;
    const prefix = range.cloneRange(); prefix.selectNodeContents(block); prefix.setEnd(range.startContainer, range.startOffset);
    const fragment = prefix.cloneContents();
    for (const br of fragment.querySelectorAll('br')) br.replaceWith('\n');
    before = fragment.textContent;
  } else {
    if (textarea.selectionStart !== textarea.selectionEnd) return false;
    before = textarea.value.slice(0, textarea.selectionStart);
  }
  const match = before.match(/(?:^|\s)(\.([\p{L}\d-]{1,20}))$/u);
  const phrase = match && phrases.find(item => item.code.toLocaleLowerCase() === match[2].toLocaleLowerCase());
  if (!phrase) return false;
  if (visual) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let remaining = before.length - match[1].length, node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (remaining <= node.length) { range.setStart(node, remaining); break; }
        remaining -= node.length;
      } else if (node.tagName === 'BR') remaining--;
    }
    if (!node) return false;
    const selection = document.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    const content = document.createElement('div'); content.innerHTML = renderRichText(phrase.text);
    let html = content.childNodes.length === 1 && content.firstChild.tagName === 'P' ? content.firstChild.innerHTML : content.innerHTML;
    // Block insertion into a list item can move the snippet before the existing text.
    if (editor.surface.contains(block.closest('li'))) html = [...content.children].flatMap(element => element.matches('ul,ol') ? [...element.children].map(item => item.innerHTML) : [element.innerHTML]).join('<br>');
    document.execCommand('insertHTML', false, html + (suffix ? '&nbsp;' : ''));
    sync(editor);
  } else {
    textarea.setRangeText(phrase.text + suffix, textarea.selectionStart - match[1].length, textarea.selectionEnd, 'end');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }
  return true;
}
export function upgradeRichTextEditors(container = document) {
  if (container.matches?.('textarea[data-rich-text]')) upgrade(container);
  for (const textarea of container.querySelectorAll?.('textarea[data-rich-text]') || []) upgrade(textarea);
}
export function installRichTextEditors({ root = document.body, dialog = null } = {}) {
  for (const container of new Set([root, dialog].filter(Boolean))) {
    upgradeRichTextEditors(container);
    if (observed.has(container)) continue;
    observed.add(container);
    new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'attributes') {
          const editor = editors.get(record.target);
          if (editor) { controls(editor); validate(editor); } else if (record.target.matches?.('textarea[data-rich-text]')) upgrade(record.target);
        } else for (const node of record.addedNodes) if (node.nodeType === Node.ELEMENT_NODE) upgradeRichTextEditors(node);
      }
    }).observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-rich-text', 'disabled', 'readonly', 'required', 'maxlength', 'rows', 'aria-label', 'lang'] });
  }
  if (!selectionInstalled) {
    selectionInstalled = true;
    document.addEventListener('selectionchange', () => {
      const host = document.activeElement?.closest('.rich-text-editor'), editor = host && hosts.get(host);
      if (editor && editor.surface.contains(document.getSelection()?.anchorNode)) { remember(editor); toolbarState(editor); }
    });
  }
}
