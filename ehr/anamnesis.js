import { stayEncounterIds } from './adt.js';
import { t, recordText } from './i18n.js';
import { visitDepartment } from './wards.js';
import { wordDiff } from './rich-text.js';
import { mayCompileNote } from './note-access.js';
import { documentTemplate, historyTitle, historyVisitKey, historySettings, historySettingFor, canStartHistory, noteIsEmpty } from './documents.js';
import { field, h, icon, richText, select } from './views.js';
import { background, previousHeading, historyForm, sectionForm, historyBody, readAnamnesis, earlierHistories, carryHistory, nursingFields, nursingQuestions, nursingSection } from './history-sections.js';
import { suggestDiagnoses, diagnosisById } from './nursing.js';

export { earlierHistories, readAnamnesis };

function visitHistories(record, encounterId) {
  const stay = stayEncounterIds(record, encounterId);
  return (record.notes || []).filter(note => note.kind === 'medical-history' && note.body && !note.addendumTo &&
    (!note.status || note.status === 'Signed') &&
    (encounterId === 'all' || stay.includes(note.encounterId)))
    // The fixed demo clock can give consecutive notes the same time. Most recently appended wins ties.
    .reverse().sort((a, b) => Date.parse(b.eventTime || b.time) - Date.parse(a.eventTime || a.time));
}

// Use a single attributable source. A linked ER visit is part of the inpatient stay.
export function medicalHistoryPrefill(record, encounterId, body, translate = t) {
  const visit = record.encounters?.find(item => item.id === encounterId);
  const values = readAnamnesis(body);
  if (!visit || !values || Object.hasOwn(values, previousHeading)) return;
  const { headings } = historyForm('medical-history');
  const sameStay = ['Inpatient', 'Emergency'].includes(visit.type);
  const current = visitHistories(record, encounterId).find(mayCompileNote);
  const text = current && readAnamnesis(historyBody(current));
  const source = text ? { note: current, text } : carryHistory(record, encounterId, 'medical-history');
  if (!source) return;
  const keys = text && sameStay ? headings : background;
  const missing = keys.filter(key => !values[key] && source.text[key]);
  if (!missing.length) return;
  for (const key of missing) values[key] = source.text[key];
  return { note: source.note, body: headings.filter(key => values[key]).map(key => translate(key) + ':\n' + values[key]).join('\n\n') };
}

export function backgroundSummary(record, stamp, encounterId) {
  if (encounterId !== undefined) {
    const notes = visitHistories(record, encounterId);
    if (!notes.length) return '';
    // Keep every original above the narrative, even with a long presenting history.
    const link = note => `<button type="button" class="source-link" data-note="${h(note.id)}">${h(recordText(historyTitle(note.historySetting, note.historyDepartment)))} · ${h(stamp(note.eventTime || note.time))} · ${h(note.author)}</button>`;
    let narrative = '';
    for (const note of notes) {
      const illness = readAnamnesis(historyBody(note))?.['History of present illness'];
      if (!illness) continue;
      const source = notes.length > 1 ? `<strong>${h(recordText(historyTitle(note.historySetting, note.historyDepartment)))} · ${h(stamp(note.eventTime || note.time))}</strong>` : '';
      narrative = `<div>${source}${richText(illness)}</div>`;
      break;
    }
    return `<div class="anamnesis-summary">${notes.map(link).join('')}${narrative}</div>`;
  }
  const history = earlierHistories(record);
  const fields = background.slice(1).map(key => {
    const source = history.find(item => item.values[key]);
    if (!source) return '';
    const { note, values } = source;
    return `<div><div class="anamnesis-row"><strong>${h(t(key))}</strong>
      <button type="button" class="source-link" data-note="${h(note.id)}">${h(stamp(note.eventTime || note.time))} · ${h(note.author)}</button></div>
      ${richText(values[key])}</div>`;
  }).join('');
  return fields ? `<div class="anamnesis-summary">${fields}</div>` : '';
}

const sectionsHtml = entries => entries.filter(([, text]) => text.trim())
  .map(([key, text]) => `<section><h3>${h(t(key))}</h3>${richText(text)}</section>`).join('');

// Show a saved note in the sections of its form, after any opening text such as a transfer letter.
// Free-form notes and repeated headings stay as written.
export function noteNarrative(note) {
  const body = historyBody(note);
  const { '': lead, ...values } = sectionForm(note.kind) && readAnamnesis(body, note.kind, { lead: true }) || {};
  const sections = sectionsHtml(Object.entries(values));
  return sections ? `<div class="note-sections">${lead ? richText(lead) : ''}${sections}</div>` : richText(body);
}

function historyLabel(note, stamp) {
  return [recordText(historyTitle(note.historySetting, note.historyDepartment)), stamp(note.eventTime || note.time), note.author].join(' · ');
}

// Compare each section independently so adding or omitting a heading does not
// shift the comparison. Render only escaped text, including Markdown edits.
export function historyComparison(before, after) {
  const keys = [...historyForm('medical-history').headings, previousHeading];
  const changed = keys.filter(key => (before[key] || '') !== (after[key] || ''));
  if (!changed.length) return `<p class="small muted">${h(t('No changes from the previous history.'))}</p>`;
  return `<div class="history-diff">
    ${changed.map(key => {
      const parts = wordDiff(before[key], after[key]);
      const column = (label, type, tag) => {
        const text = parts.map(part => part.type === 'same' ? h(part.text)
          : part.type === type ? `<${tag}>${h(part.text)}</${tag}>` : '').join('');
        return `<div><div class="small muted">${h(label)}</div><div class="note-diff">${text || '—'}</div></div>`;
      };
      return `<section><h3>${h(t(key))}</h3><div class="history-versions">
        ${column(t('Previous text'), 'removed', 'del')}${column(t('New text'), 'added', 'ins')}
      </div></section>`;
    }).join('')}
  </div>`;
}

function comparisonSource(record, histories, note, sourceId) {
  const source = sourceId && record.notes.find(item => item.id === sourceId && item.kind === 'medical-history' &&
    !item.addendumTo && (!item.status || item.status === 'Signed'));
  if (source) return source;
  if (!note) return histories[0];
  const position = histories.findIndex(item => item.id === note.id);
  if (position >= 0) return histories[position + 1];
  return histories.find(item => Date.parse(item.eventTime || item.time) <= Date.parse(note.eventTime || note.time));
}

export function savedHistoryComparison(record, note, stamp) {
  if (note.kind !== 'medical-history' || note.addendumTo || note.status === 'Voided') return '';
  const prior = comparisonSource(record, visitHistories(record, note.encounterId), note, note.copiedFrom?.id);
  if (!prior) return '';
  const before = readAnamnesis(historyBody(prior)), after = readAnamnesis(historyBody(note));
  if (!before || !after) return '';
  return `<details class="history-saved-comparison"><summary>${h(t('Compare with previous history'))}</summary>
    <p class="small">${h(historyLabel(prior, stamp))}</p>${historyComparison(before, after)}</details>`;
}

// Keep one formatting bar in view, but retain each editor's selection, undo
// history and Visual/Markdown mode when moving between sections.
function medicalWorkspace({ area, header, headings, input, medicines, allergies, prior, current, original, reset, undo, stamp, upgradeRichTextEditors, initial, toggleFull, patient, visit }) {
  const list = rows => rows.length ? `<ul>${rows.map(text => `<li>${h(text)}</li>`).join('')}</ul>` : '—';
  const previous = prior && readAnamnesis(historyBody(prior));
  const inherited = original && original === prior?.id ? previous : null;
  const otherNotes = current.filter(note => note.id !== prior?.id);
  const noteLabel = note => historyLabel(note, stamp);
  area.innerHTML = `<div class="history-workspace">
    <nav class="history-sections" aria-label="${h(t('Sections'))}">
      <h3>${h(t('Sections'))}</h3>
      ${headings.map((key, i) => `<button type="button" data-history-jump="${i}"><span>${i+1}</span>${h(t(key))}</button>`).join('')}
      <small class="history-shortcuts"><kbd>Alt</kbd> + <kbd>↑</kbd> <kbd>↓</kbd> ${h(t('Move between sections'))}</small>
    </nav>
    <div class="history-writing">
      <div class="history-actions">
        ${previous ? `<button type="button" class="text-button" data-history-compare>${h(t('Compare with previous history'))}</button>` : ''}
        ${reset && (inherited || undo) ? `<button type="button" class="text-button" data-history-reset>${h(undo ? t('Undo clear') : t('Start blank'))}</button>` : ''}
      </div>
      <div class="history-toolbar rich-text-editor"></div>
      <div class="anamnesis-fields">${headings.map(input).join('')}</div>
      <article class="history-preview" tabindex="-1" hidden></article>
    </div>
    <aside class="history-context">
      <button type="button" class="text-button" data-context-toggle aria-expanded="false" aria-controls="history-reference">${h(t('Clinical context'))}${icon('chevronDown')}</button>
      <div id="history-reference">
        <section><h3>${icon('care')}${h(t('Allergies'))}</h3>${list(allergies)}</section>
        <section><h3>${icon('pill')}${h(t('Home medications'))}</h3>${list(medicines)}</section>
        ${otherNotes.length ? `<section class="history-source"><h3>${icon('clock')}${h(t('Histories for this visit'))}</h3>
          ${otherNotes.map(note => `<details><summary>${h(noteLabel(note))}</summary>${richText(historyBody(note))}</details>`).join('')}
        </section>` : ''}
        ${prior ? `<section class="history-source"><h3>${icon('clock')}${h(t('Previous history'))}</h3>
          <p class="small">${h(noteLabel(prior))}</p>
          <details><summary>${h(t('Read previous entry'))}</summary>${richText(historyBody(prior))}</details>
        </section>` : ''}
      </div>
    </aside>
  </div>`;
  const options = [['', h(t('Go to section'))], ...headings.map((key, i) => [String(i), h(t(key))])];
  header.querySelector('.close-button').insertAdjacentHTML('beforebegin',
    `<div class="history-identity"><strong>${h(patient)}</strong><span>${h(visit)}</span></div>
    <div class="history-navigation">
      <span class="char-count" hidden></span>${select('history-jump', 'Go to section', options, '')}
      <button type="button" class="text-button" data-structure>${h(t('Full text'))}</button>
      <button type="button" class="secondary-button" data-history-preview>${icon('note')}${h(t('Preview'))}</button>
    </div>`);
  const fields = [...area.querySelectorAll('textarea')], nav = [...area.querySelectorAll('[data-history-jump]')];
  const jump = header.querySelector('#history-jump'), previewButton = header.querySelector('[data-history-preview]');
  const writing = area.querySelector('.anamnesis-fields'), preview = area.querySelector('.history-preview');
  const bar = area.querySelector('.history-toolbar'), context = area.querySelector('[data-context-toggle]');
  const review = area.closest('form').querySelector('#note-copied');
  const actions = area.querySelector('.history-actions');
  const compare = actions.querySelector('[data-history-compare]'), blank = actions.querySelector('[data-history-reset]');
  actions.prepend(review);
  const markers = fields.map((field, index) => {
    const marker = document.createElement('span');
    marker.className = 'history-inherited';
    marker.id = 'history-inherited-' + index;
    marker.textContent = t('Carried over');
    field.closest('label').querySelector('.history-field-title').append(marker);
    return marker;
  });
  upgradeRichTextEditors(writing);
  const tools = fields.map(field => field.closest('.rich-text-editor').querySelector('.rich-text-toolbar'));
  tools.forEach(tool => tool.remove());
  let active;
  function activate(index) {
    if (active === index) return;
    nav[active]?.removeAttribute('aria-current');
    active = index;
    nav[index].setAttribute('aria-current', 'true');
    bar.replaceChildren(tools[index]);
    tools[index].setAttribute('aria-label', t('Formatting') + ' · ' + t(headings[index]));
  }
  function showPreview(show, changes = false) {
    if (compare) compare.hidden = show;
    if (blank) blank.hidden = show || Boolean(undo && fields.some(field => field.value.trim()));
    preview.hidden = !show;
    previewButton.disabled = !show && !fields.some(field => field.value.trim());
    if (show) nav[active].removeAttribute('aria-current');
    else nav[active].setAttribute('aria-current', 'true');
    writing.hidden = bar.hidden = show;
    previewButton.innerHTML = show ? icon('edit') + h(t('Back to editing')) : icon('note') + h(t('Preview'));
    if (show) {
      preview.innerHTML = changes ? `${review.dataset.sourceId === prior?.id ? '' : `<p class="small">${h(noteLabel(prior))}</p>`}
        ${historyComparison(previous, Object.fromEntries(headings.map((key, i) => [key, fields[i].value.trim()])))}`
        : sectionsHtml(headings.map((key, i) => [key, fields[i].value]));
      preview.focus({ preventScroll: true });
      area.closest('.dialog-body').scrollTop = 0;
    }
  }
  function go(index) {
    if (!preview.hidden) showPreview(false);
    fields[index].focus({ preventScroll: true });
    fields[index].closest('label').scrollIntoView({ block: 'start' });
  }
  if (compare) compare.onclick = () => showPreview(true, true);
  if (blank) blank.onclick = reset;
  writing.addEventListener('keydown', event => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing ||
        !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    go(Math.max(0, Math.min(fields.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1))));
  });
  header.querySelector('[data-structure]').onclick = toggleFull;
  previewButton.onclick = () => preview.hidden ? showPreview(true) : go(active);
  jump.onchange = () => {
    if (jump.value) go(Number(jump.value));
    jump.value = '';
  };
  context.onclick = () => context.setAttribute('aria-expanded', String(context.getAttribute('aria-expanded') !== 'true'));
  fields.forEach((field, i) => {
    const editor = field.closest('.rich-text-editor');
    editor.addEventListener('focusin', () => activate(i));
    for (const control of editor.querySelectorAll('textarea,.rich-text-surface')) control.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
    nav[i].onclick = () => go(i);
  });
  activate(Number(initial));
  return () => {
    let any = false;
    fields.forEach((field, i) => {
      const filled = Boolean(field.value.trim()), button = nav[i];
      any ||= filled;
      const unchanged = Boolean(filled && inherited && field.value.trim() === inherited[headings[i]]);
      markers[i].hidden = !unchanged;
      if (button.hasAttribute('data-filled') === filled && button.hasAttribute('data-inherited') === unchanged) return;
      for (const control of field.closest('.rich-text-editor').querySelectorAll('textarea,.rich-text-surface')) {
        if (unchanged) control.setAttribute('aria-describedby', markers[i].id);
        else if (control.getAttribute('aria-describedby') === markers[i].id) control.removeAttribute('aria-describedby');
      }
      button.toggleAttribute('data-inherited', unchanged);
      button.toggleAttribute('data-filled', filled);
      button.firstElementChild.innerHTML = filled ? icon('check') : String(i+1);
      const label = t(headings[i]) + (unchanged ? ' · ' + t('Carried over') : filled ? ' · ' + t('Contains text') : '');
      button.setAttribute('aria-label', label);
      jump.options[i+1].textContent = (filled ? '✓ ' : '') + t(headings[i]);
    });
    previewButton.disabled = !any && preview.hidden;
    if (blank && undo) blank.hidden = any || !preview.hidden;
  };
}

export function bindAnamnesis(form, { record, entries = [], stamp, copied, editing, medicines, allergies, upgradeRichTextEditors }) {
  const body = form.querySelector('#note-body'), label = body.closest('label');
  const type = form.querySelector('#note-kind'), encounter = form.querySelector('#note-encounter');
  const area = document.createElement('div');
  area.className = 'anamnesis';
  label.before(area);
  const header = form.closest('dialog').querySelector('.dialog-header');
  const setting = form.querySelector('#history-setting');
  const historyOption = type.querySelector('option[value="medical-history"]');
  function syncVisit() {
    const visit = record.encounters.find(item => item.id === encounter?.value);
    form.dataset.historyVisit = historyVisitKey(visit);
    const service = editing?.historyDepartment || (editing?.historySetting && historySettings[editing.historySetting].label)
      || visitDepartment(visit)?.label || historySettings[historySettingFor(visit)].label;
    setting.value = recordText(service);
    if (!editing && historyOption) historyOption.disabled = !canStartHistory(record, visit);
  }
  syncVisit();
  let writing = false, full = false, currentIndex = 0, selectedVisit = encounter?.value;
  const attribution = form.querySelector('#note-copied');
  // Run once on entry, never while rendering a preview, a restored draft or a field edit.
  function prefill() {
    if (editing || form.dataset.restoredDraft || type.value !== 'medical-history' || attribution.dataset.sourceId) return;
    const initial = noteIsEmpty(body.value, type.value, t);
    const result = medicalHistoryPrefill(record, encounter?.value, body.value);
    if (!result) return;
    body.value = result.body;
    if (initial) body.defaultValue = body.value;
    copied(result.note, true);
  }
  let cleared;
  function resetHistory() {
    if (cleared) {
      body.value = cleared.value;
      body.defaultValue = cleared.initial;
      copied(cleared.source, true);
      cleared = null;
    } else {
      const source = record.notes.find(note => note.id === attribution.dataset.sourceId);
      if (!source || editing) return;
      if ((body.value !== body.defaultValue || form.dataset.restoredDraft) &&
          !confirm(t('Clear all sections, including your edits?'))) return;
      cleared = { source, value: body.value, initial: body.defaultValue };
      body.value = body.defaultValue = documentTemplate('medical-history', t);
      copied(null);
    }
    currentIndex = 0;
    body.dispatchEvent(new Event('input', { bubbles: true }));
    area.querySelector('textarea')?.focus();
  }
  function clearPrefill() {
    if (!form.classList.contains('medical-history') || !attribution.dataset.sourceId || body.value !== body.defaultValue || editing || form.dataset.restoredDraft) return;
    body.value = body.defaultValue = documentTemplate('medical-history', t);
    copied(null);
  }
  function refresh() {
    const kind = type.value, history = historyForm(kind);
    const values = history && readAnamnesis(body.value, kind);
    const structured = values && !full && !Object.hasOwn(values, previousHeading);
    form.classList.toggle('medical-history', kind === 'medical-history');
    setting.closest('label').hidden = kind !== 'medical-history';
    header.querySelector('.history-navigation')?.remove();
    header.querySelector('.history-identity')?.remove();
    area.hidden = !history;
    label.hidden = Boolean(structured);
    const copy = form.querySelector('[data-note-copy]');
    if (copy) copy.hidden = Boolean(history);
    const review = area.querySelector('#note-copied');
    if (review) form.querySelector('.note-tools').after(review);
    area.replaceChildren();
    if (area.hidden) return;
    if (!structured) {
      area.hidden = !values || Object.hasOwn(values, previousHeading);
      if (!area.hidden) area.innerHTML = `<button type="button" class="text-button" data-structure>${h(t('Edit by section'))}</button>`;
      return;
    }
    const { headings } = history, nursing = kind === 'nursing-history';
    const { answers, details } = nursing ? nursingFields(values) : { answers: {}, details: values };
    const current = nursing ? [] : visitHistories(record, encounter?.value);
    const source = nursing && !editing && carryHistory(record, encounter?.value, kind, entries);
    const original = attribution.dataset.sourceId || editing?.copiedFrom?.id;
    const section = (key, choices, text) => nursing ? nursingSection(key, choices, text, t) : text;
    const input = (key, index) => {
      const questions = nursing ? nursingQuestions(key) : [];
      const controls = questions.map(item => field(item.label, select('nu-a-' + item.id, item.label, [['', h(t('Not assessed'))],
        ...item.options.map(([id, label]) => [id, h(t(label))])], answers[item.id] || ''))).join('');
      const rows = ['History of present illness', 'Objective findings', 'Assessment and plan'].includes(key) ? 8 : 5;
      const textarea = `<textarea ${nursing ? `rows="${controls ? 1 : 2}"` : `data-rich-text rows="${rows}"`} data-history-field="${index}" aria-label="${h(t(key))}" ${controls ? `placeholder="${h(t('Additional details'))}"` : ''} spellcheck="true">${h(details[key] || '')}</textarea>`;
      return controls ? `<fieldset class="nu-history-group"><legend>${h(t(key))}</legend>${controls}<div class="field">${textarea}</div></fieldset>`
        : `<label class="field"><span class="history-field-title">${h(t(key))}</span>${textarea}</label>`;
    };
    let syncWorkspace;
    if (!nursing) syncWorkspace = medicalWorkspace({
      area, header, headings, input, medicines, allergies, stamp, original, reset: editing ? null : resetHistory, undo: Boolean(cleared),
      patient: record.patient.name, visit: encounter?.selectedOptions[0]?.textContent || '',
      current: current.filter(item => item.id !== editing?.id),
      prior: comparisonSource(record, current, editing, original) || earlierHistories(record, encounter?.value)[0]?.note,
      upgradeRichTextEditors, initial: currentIndex, toggleFull,
    });
    else area.innerHTML = `<div class="anamnesis-row">
        <details><summary>${h(t('Home medications and allergies'))}</summary>
          <div class="small"><strong>${h(t('Home medications'))}</strong> · ${h(medicines.join(', ') || '—')}<br/><strong>${h(t('Allergies'))}</strong> · ${h(allergies.join(', ') || '—')}</div>
        </details><button type="button" class="text-button" data-structure>${h(t('Full text'))}</button></div>
      ${source ? `<details class="anamnesis-prior"><summary>${h(t('Previous history'))} · ${h(stamp(source.note.eventTime || source.note.time))} · ${h(source.note.author)}</summary>
        ${headings.map(key => {
          const content = section(key, source.answers, source.text[key]);
          return content ? `<div><strong>${h(t(key))}</strong>${richText(content)}</div>` : '';
        }).join('')}
        <button type="button" class="secondary-button" data-carry>${h(t('Fill empty history fields'))}</button></details>` : ''}
      <span class="char-count" hidden></span>
      <div class="anamnesis-fields nu-history">${headings.map(input).join('')}</div>
      <p class="small" id="nu-suggested" aria-live="polite"></p>`;
    const fields = [...area.querySelectorAll('textarea')], carry = area.querySelector('[data-carry]');
    const choices = [...area.querySelectorAll('select[id^="nu-a-"]')];
    const count = (nursing ? area : header).querySelector('.char-count');
    const currentAnswers = () => Object.fromEntries(choices.map(control => [control.id.slice(5), control.value]));
    const sync = () => {
      syncWorkspace?.();
      count.hidden = body.value.length < body.maxLength * 0.9;
      count.classList.toggle('full', body.value.length > body.maxLength);
      count.textContent = body.value.length + ' / ' + body.maxLength;
      if (carry) carry.disabled = !fields.some((field, i) => source.text[headings[i]] && !field.value.trim()) &&
        !choices.some(control => source.answers[control.id.slice(5)] && !control.value);
      if (nursing) {
        const ids = suggestDiagnoses(currentAnswers());
        area.querySelector('#nu-suggested').textContent = ids.length ? t('Suggested nursing diagnoses: {list}', { list: ids.map(id => t(diagnosisById(id).label)).join(', ') }) : '';
      }
    };
    sync();
    const update = () => {
      const selected = currentAnswers();
      const blocks = fields.flatMap((field, index) => {
        const key = headings[index], content = section(key, selected, field.value);
        return content.trim() ? [t(key) + ':\n' + content] : [];
      });
      writing = true;
      body.value = blocks.join('\n\n') || documentTemplate(kind, t);
      body.dispatchEvent(new Event('input', { bubbles: true }));
      writing = false;
      sync();
    };
    for (const field of fields) (field.closest('.rich-text-editor') || field).addEventListener('focusin', () => {
      area.querySelector('[data-current-field]')?.removeAttribute('data-current-field');
      field.setAttribute('data-current-field', '');
      currentIndex = field.dataset.historyField;
    });
    for (const field of [...fields, ...choices]) field.addEventListener('input', update);
    if (carry) carry.onclick = () => {
      fields.forEach((field, i) => {
        if (!field.value.trim() && source.text[headings[i]]) field.value = source.text[headings[i]];
      });
      for (const control of choices) {
        if (!control.value) control.value = source.answers[control.id.slice(5)] || '';
      }
      copied(source.note);
      update();
      carry.closest('details').open = false;
    };
  }
  function toggleFull() {
    full = !full;
    refresh();
    const target = full ? body : area.querySelector(`[data-history-field="${currentIndex}"]`);
    (target || body).focus();
  }
  area.addEventListener('click', event => { if (event.target.closest('[data-structure]')) toggleFull(); });
  // The dialog's change handler fills the new document template after the select event bubbles.
  type.addEventListener('change', () => {
    cleared = null;
    if (type.value !== 'medical-history') clearPrefill();
    full = false;
    currentIndex = 0;
    setTimeout(() => {
      if (!form.isConnected) return;
      if (noteIsEmpty(body.value, type.value, t)) prefill();
      refresh();
    }, 0);
  });
  encounter?.addEventListener('change', () => {
    if (encounter.value === selectedVisit) return;
    if (type.value === 'medical-history' && !canStartHistory(record, record.encounters.find(item => item.id === encounter.value))) {
      encounter.value = selectedVisit;
      const notice = form.querySelector('#note-error');
      notice.dataset.validation = '';
      notice.textContent = t('A medical history already exists for this department visit.');
      notice.hidden = false;
      return;
    }
    cleared = null;
    clearPrefill();
    if (attribution.dataset.sourceId && type.value === 'medical-history') {
      // An edited copy cannot safely be reclassified as background from another stay.
      encounter.value = selectedVisit;
      const notice = form.querySelector('#note-error');
      notice.dataset.validation = '';
      notice.textContent = t('Save or discard this history before changing visits.');
      notice.hidden = false;
      return;
    }
    selectedVisit = encounter.value;
    syncVisit();
    if (noteIsEmpty(body.value, type.value, t)) prefill();
    refresh();
  });
  body.addEventListener('input', () => { if (!writing && !full && historyForm(type.value)) refresh(); });
  prefill();
  refresh();
  return area.querySelector('textarea') || body;
}
