// Admin authoring and sandbox. Testing only reads the local sample and uses the chart's input controls.
import { t, recordText } from './i18n.js';
import { addButton, h, r, cancel, errorBox, showError, decimal, selectOptions } from './views.js';
import { builtInScores, calculateScore, editableScore, findScore, parseCustomScore, prefillScore, scoreCatalogue, scoreSources } from './scores.js';

const tr = label => h(t(label));
const button = (action, label, style = 'secondary-button') => `<button type="button" class="${style}" data-editor="${action}">${tr(label)}</button>`;
const textField = (id, label, value = '', placeholder = '') => `<label class="field">${tr(label)}<input id="pc-def-${id}" data-key="${id}" value="${h(value ?? '')}" placeholder="${h(placeholder)}"/></label>`;
const area = (id, label, value, rows, hint = '') => `<label class="field">${tr(label)}<textarea id="pc-def-${id}" data-key="${id}" rows="${rows}" spellcheck="false" placeholder="${h(hint)}">${h(value ?? '')}</textarea></label>`;
const check = (id, label, value) => `<label class="check-row"><input type="checkbox" data-key="${id}" ${value ? 'checked' : ''}/>${tr(label)}</label>`;
const field = (key, label, value) => `<label class="field">${tr(label)}<input data-key="${key}" value="${h(value ?? '')}"/></label>`;
const get = (root, key) => root.querySelector(`[data-key="${key}"]`);
const value = (root, key) => get(root, key)?.value.trim() || '';
const numeric = (root, key) => decimal(value(root, key));
const lines = text => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const split = text => { const at = text.indexOf('|'); return at < 0 ? ['', text] : [text.slice(0, at).trim(), text.slice(at + 1).trim()]; };

function itemEditor(item, sources, open = false) {
  const type = item.options ? 'choice' : item.points !== undefined ? 'check' : 'number';
  let fields;
  if (type === 'choice') {
    fields = `<label class="field">${tr('Answers, one per line (points | label)')}<textarea rows="${Math.min(8, item.options.length + 1)}" data-key="options">${h(item.options.map(([points, label]) => (points ?? '') + ' | ' + label).join('\n'))}</textarea></label>`;
  } else if (type === 'check') {
    fields = `<div class="field-grid">${field('points', 'Points', item.points)}${field('diagnosis', 'ICD-10 prefix (optional)', item.binding?.slice(10))}</div>`;
  } else {
    fields = `<label class="field">${tr('Data source')}<select data-key="binding" data-native-select>${selectOptions([['', t('Manual entry')], ...sources], item.binding)}</select></label>
      <div class="field-grid">${field('unit', 'Unit', item.unit)}${field('min', 'Minimum', item.min)}${field('max', 'Maximum', item.max)}${field('step', 'Step', item.step)}</div>${check('optional', 'Optional', item.optional)}`;
  }
  return `<details class="score-field" data-type="${type}" ${open ? 'open' : ''}><summary><strong>${r(item.label || 'New item')}</strong> <code>${h(item.id)}</code></summary>
    <div class="stack"><div class="field-grid">${field('label', 'Score item', item.label)}${field('id', 'Identifier', item.id)}</div>${fields}
    <div class="row">${button('up', 'Move up', 'text-button')}${button('down', 'Move down', 'text-button')}${button('remove', 'Remove', 'text-button')}</div></div></details>`;
}

function readItem(row) {
  const item = { id: value(row, 'id'), label: value(row, 'label') };
  if (row.dataset.type === 'choice') return { ...item, options: lines(value(row, 'options')).map(line => {
    const [points, name] = split(line);
    return [decimal(points), name];
  }) };
  if (row.dataset.type === 'check') {
    const code = value(row, 'diagnosis').toUpperCase();
    return { ...item, points: numeric(row, 'points'), binding: code ? 'diagnosis:' + code : '' };
  }
  return { ...item, unit: value(row, 'unit'), min: numeric(row, 'min'), max: numeric(row, 'max'), step: numeric(row, 'step'), binding: value(row, 'binding'), optional: get(row, 'optional').checked };
}

function editorFields(input, sources) {
  const names = `<div class="field-grid">${textField('label', 'Score name', input.label)}${textField('short', 'Short name', input.short)}</div>`;
  if (typeof input.items === 'string') return names +
    area('items', 'Items, one per line', input.items, 6, t('Question: Answer = 0; Other answer = 2')) +
    `<p class="small muted">${tr('A line “Question: Answer = 0; Other answer = 2” is a choice; “Finding = 3” is a check worth 3 points.')}</p>` +
    area('bands', 'Bands, one per line', input.bands, 3, t('0 = Low risk')) +
    button('advanced', 'Advanced editor · formulas and chart data');
  const bands = input.bands.map(([min, label, tone]) => [min, tone, label].join(' | ')).join('\n');
  return names + `<div class="field-grid">${textField('group', 'Group', input.group)}${textField('unit', 'Result unit', input.unit)}</div>
    ${textField('reference', 'Reference link', input.reference, 'https://')}${area('note', 'Instructions', input.note, 2)}
    <label class="field">${tr('Built-in prefill rules for unchanged items')}<select data-key="profile" data-native-select>${selectOptions([['', t('None')], ...builtInScores.map(score => [score.id, score.short])], input.profile)}</select></label>
    <h3>${tr('Score items')}</h3><div class="score-fields">${input.items.map(item => itemEditor(item, sources)).join('')}</div>
    <div class="row">${addButton('Add choice', 'data-editor="choice"')}${addButton('Add checkbox', 'data-editor="check"')}${addButton('Add number', 'data-editor="number"')}</div>
    <h3>${tr('Calculation')}</h3>${area('formula', 'Formula (blank sums points)', input.formula, Math.max(2, (input.formula || '').split('\n').length), 'round(weight / pow(height / 100, 2) * 10) / 10')}
    <details class="score-help"><summary>${tr('Formula guide')}</summary><p>${tr('Use item identifiers for numbers and choice points. Checkboxes return 1 or 0. Use index_id for the choice position starting at 0. The variable points sums choice and checkbox points.')}</p>
    <p>${tr('Assign intermediate values on separate lines. End with the result. Use total in the band formula and braces in the display.')}</p>
    <code>+ - * / &lt; &lt;= &gt; &gt;= == != &amp;&amp; ||<br>if(x &gt; 10, 2, 1) · min(x, y) · max(x, y) · pow(x, y) · ln(x) · sqrt(x) · round(x) · abs(x) · floor(x) · ceil(x)</code></details>
    ${area('bands', 'Bands (minimum | tone | label)', bands, 3, '0 | teal | …\n5 | amber | …\n10 | red | …')}
    <small class="muted">neutral · teal · amber · red</small>
    <div class="field-grid">${textField('bandFormula', 'Band formula', input.bandFormula, 'total')}${textField('format', 'Display format', input.format, '{total}')}</div>
    <div class="row">${check('signed', 'Show positive sign', input.signed)}${check('quickTotal', 'Allow total-only entry', input.quickTotal)}</div>`;
}

function readEditor(edit) {
  const base = { label: value(edit, 'label'), short: value(edit, 'short'), bands: value(edit, 'bands') };
  if (get(edit, 'items')) return { ...base, items: value(edit, 'items') };
  const definition = { ...base, items: [...edit.querySelectorAll('.score-field')].map(readItem), bands: lines(base.bands).map(line => {
    const [min, rest] = split(line), [tone, label] = split(rest);
    return [decimal(min), label, tone];
  }) };
  for (const key of ['group', 'unit', 'reference', 'note', 'formula', 'bandFormula', 'format', 'profile']) definition[key] = value(edit, key);
  for (const key of ['signed', 'quickTotal']) definition[key] = get(edit, key).checked;
  return definition;
}

const example = JSON.stringify({ patient: { age: 54, weightKg: 75, heightCm: 175 }, observations: [{ testId: 'bilirubin', value: 45 }, { testId: 'inr', value: 1.8 }, { testId: 'albumin', value: 32 }, { testId: 'creatinine', value: 110 }, { testId: 'sodium', value: 130 }], vitals: [{ values: { systolic: 120, heartRate: 82 } }], diagnoses: [{ code: 'I10' }], scores: [{ scoreId: 'gcs', total: 15 }] }, null, 2);

export function openScoreEditor(app, scores, id, copy, itemInput, scoreValues) {
  const draft = scores.drafts?.find(item => item.id === id);
  const current = findScore(scores, id || copy);
  const input = draft?.definition || (current ? editableScore(current) : { items: '', bands: '' });
  if (copy) { input.label = ''; input.short = ''; }
  const sources = [...scoreSources(), ...scoreCatalogue(scores).map(item => ['score:' + item.id, item.short, item.unit || ''])]
    .map(([key, label, unit]) => [key, recordText(label) + (unit ? ' (' + unit + ')' : '') + ' · ' + key, unit]);
  app.openDialog(id ? 'Edit score' : 'Add a score', `<form id="pc-score-def" class="note-form" novalidate>
    <div id="pc-def-edit" class="stack">${editorFields(input, sources)}</div>
    <section id="pc-def-test" class="stack" hidden><h3>${tr('Test score')}</h3>
      <p class="small muted">${tr('Use fictional values only. Test answers are never saved to the chart.')}</p>
      <details class="score-help"><summary>${tr('Sample chart data (JSON)')}</summary>${area('sample', 'Sample chart data (JSON)', example, 8)}${button('sample', 'Apply sample data')}</details>
      <div id="pc-def-trial" class="pc-score-items"></div><output id="pc-def-preview" class="pc-score-result" aria-live="polite"></output>
    </section>${errorBox('pc-def-error')}</form>`,
    cancel() + (draft ? button('discard', 'Discard draft', 'text-button') : '') + button('test', 'Test score') + button('draft', 'Save draft') +
    `<button type="submit" class="primary-button" form="pc-score-def">${tr('Publish score')}</button>`, 'Scores and scales');
  const dialog = app.dialog, form = dialog.querySelector('#pc-score-def'), edit = form.querySelector('#pc-def-edit'), test = form.querySelector('#pc-def-test');
  const trial = form.querySelector('#pc-def-trial'), preview = form.querySelector('#pc-def-preview');
  let definition;
  const report = error => showError(error, 'pc-def-error');
  function update() {
    try {
      const result = calculateScore(definition, scoreValues(definition));
      preview.textContent = [recordText(result.display), result.band !== result.display && recordText(result.band || '')].filter(Boolean).join(' · ');
    } catch (error) { preview.textContent = t(error.message); }
  }
  function showTrial(sample = {}) {
    const values = prefillScore(definition, sample.patient || {}, sample);
    trial.innerHTML = (definition.note ? `<p class="small muted">${r(definition.note)}</p>` : '') +
      definition.items.map(item => itemInput(item, values[item.id], definition.signed)).join('') +
      (definition.quickTotal ? textField('quick', 'Allow total-only entry') : '');
    if (definition.quickTotal) get(trial, 'quick').id = 'pc-quick-total';
    update();
  }
  test.addEventListener('input', event => { if (trial.contains(event.target)) update(); });
  test.addEventListener('change', event => { if (trial.contains(event.target)) update(); });
  edit.addEventListener('input', event => {
    const row = event.target.closest('.score-field');
    if (!row) return;
    if (event.target.dataset.key === 'label') row.querySelector('strong').textContent = event.target.value;
    if (event.target.dataset.key === 'id') row.querySelector('code').textContent = event.target.value;
  });
  edit.addEventListener('change', event => {
    if (event.target.dataset.key !== 'binding' || !event.target.value) return;
    const row = event.target.closest('.score-field'), source = sources.find(([key]) => key === event.target.value);
    get(row, 'unit').value = source[2];
    if (!value(row, 'label')) {
      get(row, 'label').value = source[1].split(' · ')[0];
      row.querySelector('strong').textContent = get(row, 'label').value;
    }
  });
  function save(action) {
    const input = readEditor(edit);
    if (action === 'publish') parseCustomScore(input);
    const message = action === 'draft' ? 'Score draft saved.' : action === 'discard' ? 'Score draft discarded.' : 'Score published.';
    return app.saveChange(id ? 'admin/scores/' + encodeURIComponent(id) : 'admin/scores',
      { action, ...(action !== 'discard' ? { definition: input } : {}), expectedVersion: scores.version }, message, { method: id ? 'PUT' : 'POST', errorId: 'pc-def-error' });
  }
  // Enter in an editor or trial field must not publish the definition.
  form.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input')) event.preventDefault();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    try { save('publish'); } catch (error) { report(error); }
  });
  function action(event) {
    const target = event.target.closest('[data-editor]');
    if (!target) return;
    const action = target.dataset.editor, row = target.closest('.score-field');
    form.querySelector('#pc-def-error').hidden = true;
    try {
      if (action === 'draft') return save(action);
      if (action === 'discard') {
        if (target.dataset.confirm) return save(action);
        target.dataset.confirm = 'yes';
        target.textContent = t('Confirm discard');
      }
      if (action === 'test') {
        if (test.hidden) {
          definition = parseCustomScore(readEditor(edit));
          showTrial();
        }
        edit.hidden = !edit.hidden;
        test.hidden = !edit.hidden;
        target.textContent = t(edit.hidden ? 'Back to editor' : 'Test score');
        dialog.querySelector('.dialog-body').scrollTop = 0;
      }
      if (action === 'sample') {
        try { showTrial(JSON.parse(value(test, 'sample'))); }
        catch { report('Check the sample chart data.'); }
      }
      if (action === 'advanced') {
        const input = readEditor(edit);
        const structured = input.items || input.bands ? parseCustomScore({ ...input, label: input.label || '…' }) : { items: [], bands: [] };
        edit.innerHTML = editorFields({ ...structured, label: input.label, short: input.short }, sources);
      }
      if (action === 'remove') row.remove();
      if (action === 'up' && row.previousElementSibling) row.previousElementSibling.before(row);
      if (action === 'down' && row.nextElementSibling) row.nextElementSibling.after(row);
      if (['choice', 'check', 'number'].includes(action)) {
        const list = edit.querySelector('.score-fields');
        let index = list.children.length + 1;
        while ([...list.children].some(child => value(child, 'id') === 'i' + index)) index++;
        const item = action === 'choice' ? { options: [[0, t('No')], [1, t('Yes')]] } : action === 'check' ? { points: 1 } : { min: 0, max: 100, step: 1 };
        list.insertAdjacentHTML('beforeend', itemEditor({ id: 'i' + index, ...item }, sources, true));
        get(list.lastElementChild, 'label').focus();
      }
    } catch (error) { report(error); }
  }
  form.addEventListener('click', action);
  dialog.querySelector('.dialog-footer').addEventListener('click', action);
}
