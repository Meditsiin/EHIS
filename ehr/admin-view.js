// R10 browser views: Administration catalogues (editor with reorder, CSV import with a preview, named versions),
// organisation structure and resources, data fields (statistics and search), patient safety incidents, and on the chart
// the configured forms, incident reporting and document templates in the note editor. The server checks every change.
import { t, recordText, getLanguage } from './i18n.js';
import { getDemoNow, tallinnDate, today } from './model.js';
import { staff } from './care-teams.js';
import { catalogues as orCatalogues, checkCatalogue as checkOrCatalogue } from './or-icu.js';
import { orderCatalogues } from './orders.js';
import { plainText } from './rich-text.js';
import { patientPicker } from './patient-search.js';
import { staffPicker, staffPickerValues } from './staff-search.js';
import {
  adminCatalogues, fieldsOf, checkItems, importRows, mergeImport, activeOn, codeOn, listOf, formNames, formFields, fieldStatistics, searchSnomed, snomedTerm,
  harmLevels, isAdministrator, canFillForms, incidentRelated, checkFormSave, canCorrectIncidentTime,
} from './admin.js';
import { addButton, inputValue, richText, h, r, field, select, searchableSelect, footer, errorBox, showError, icon, sectionHeader, actionMenu, decimal, decimalText, decimalInput } from './views.js';
import { activeEncounter } from './adt.js';

import { allocationButton } from './bed-capacity-view.js';
let app;
const blank = { config: { versions: {}, history: {} }, formValues: [], incidents: [] };
const data = () => app.state.admin || blank;
const config = () => data().config;
const people = () => app.state.demoUsers?.length ? app.state.demoUsers : staff;
const user = () => app.state.currentUser;
const view = { validOn: today(), field: '', query: '', importing: null, testing: null, fieldsOpen: false };
const nameOf = id => people().find(person => person.id === id)?.name || id;
const money = value => new Intl.NumberFormat(getLanguage() === 'et' ? 'et-EE' : 'en-GB', { style: 'currency', currency: 'EUR' }).format(value);

// ---- Catalogue sources: the administration catalogues and the operating room catalogues share one editor ----
function sources() {
  const or = app.state.orIcu?.config, orders = app.state.orderConfig;
  return [
    ...Object.entries(adminCatalogues).map(([key, schema]) => ({ id: key, label: schema.label, group: 'Administration', fields: fieldsOf(key), items: config()[key] || [], version: config().versions[key] || 0, path: `admin/catalogues/${key}`, check: items => checkItems(key, items, { config: config(), people: people() }), history: config().history[key] || [], versioned: true })),
    ...(or ? Object.entries(orCatalogues).map(([key, schema]) => ({ id: `or-${key}`, label: schema.label, group: 'Operating rooms', fields: schema.fields, items: or[key] || [], version: or.versions[key] || 0, path: `or/config/${key}`, check: items => checkOrCatalogue(key, items), history: [], versioned: false })) : []),
    ...(orders ? Object.entries(orderCatalogues(orders)).map(([key, schema]) => ({ id: `order-${key}`, label: schema.label, group: 'Orders', fields: schema.fields, items: orders[key] || [], version: orders.versions[key] || 0, path: `order-config/${key}`, check: items => checkOrCatalogue(key, items, orderCatalogues(orders)), history: [], versioned: false })) : []),
  ];
}
const sourceOf = id => sources().find(item => item.id === id);
const editorSource = id => {
  const source = sourceOf(id);
  return id === 'fields' ? { ...source, items: config().fieldDraft?.items || source.items, draftVersion: config().fieldDraftVersion || 0 } : source;
};
const draftNotice = () => `<p class="small muted">${h(t('Saving or restoring user-defined fields creates a draft. Publish it explicitly to make it available on patient charts.'))}</p>`;
function fieldDraftSummary() {
  const draft = config().fieldDraft;
  return `<div class="adm-field-publication"><div class="row wrap"><span class="badge teal">${h(t('Published version {number}', { number: config().versions.fields || 0 }))}</span>${draft ? `<span class="badge amber">${h(t('Draft revision {number}', { number: draft.version }))}</span>` : ''}</div>${draft ? `<p class="small">${h(t('Draft based on published version {number}', { number: draft.baseVersion }))} · ${h(draft.savedBy)} · ${app.stamp(draft.savedAt)}${draft.label ? ` · ${h(draft.label)}` : ''}</p><p class="small muted">${h(t('Published forms remain in use until you publish this draft.'))}</p>` : ''}</div>`;
}
function display(definition, item) {
  const value = item[definition.id];
  if (value === '' || value === undefined || value === null) return '<span class="muted">–</span>';
  if (definition.id === 'roomId') return r(app.state.orderConfig.rooms.find(room => room.id === value)?.label || value);
  if (definition.ref) return r(config()[definition.ref]?.find(entry => entry.id === value)?.label || value);
  if (definition.id === 'extraHomes') return listOf(value).map(id => r(config().orgUnits.find(unit => unit.id === id)?.label || id)).join('<br>');
  if (definition.staff) return listOf(value).map(id => h(nameOf(id))).join('<br>');
  if (definition.list) return listOf(value).map(r).join('<br>');
  if (definition.decimal) return h(money(value));
  if (definition.multiline) return `<span class="adm-preview">${h(String(value).split('\n').filter(Boolean).slice(0, 3).join(' · '))}</span>`;
  if (definition.options) return r(value);
  return typeof value === 'number' ? h(value) : r(value);
}
const codeHistory = item => (item.history || []).map(entry => `<br><span class="small muted">${h(t('{codes} until {date}', { codes: listOf(entry.codes).join(', '), date: entry.validTo }))}</span>`).join('');

function catalogueTable(source) {
  const shown = source.fields.slice(0, source.id === 'fields' ? source.fields.length : 8);
  const services = source.id === 'services';
  const machineHours = ['order-machines', 'order-rooms'].includes(source.id) && isAdministrator(user());
  return `<div class="table-scroll"><table><thead><tr>${shown.map(entry => `<th>${h(t(entry.label))}</th>`).join('')}${services ? `<th>${h(t('Codes on {date}', { date: view.validOn }))}</th>` : ''}${machineHours ? `<th>${h(t('Opening hours'))}</th>` : ''}</tr></thead><tbody>${source.items.slice(0, 500).map(item => {
    const expired = !activeOn(item, today());
    const valid = services ? codeOn(item, view.validOn) : null;
    return `<tr class="${expired ? 'adm-expired' : ''}">${shown.map(entry => `<td>${display(entry, item)}${services && entry.id === 'codes' ? codeHistory(item) : ''}</td>`).join('')}${services ? `<td>${valid ? `${h(valid.codes.join(', '))} · ${h(money(valid.price))}` : `<span class="muted">${h(t('Not valid'))}</span>`}</td>` : ''}${machineHours ? `<td><button type="button" class="text-button" data-study-hours-${source.id === 'order-rooms' ? 'room' : 'machine'}="${h(item.id)}">${h(t('Opening hours'))}</button></td>` : ''}</tr>`;
  }).join('')}</tbody></table></div>${source.items.length > 500 ? `<p class="small muted">${h(t('Showing the first {shown} of {count} entries.', { shown: 500, count: source.items.length }))}</p>` : ''}`;
}

function catalogueList() {
  const manage = isAdministrator(user());
  const groups = ['Administration', 'Operating rooms', 'Orders'];
  return `<div class="panel-body stack"><p class="small muted">${h(t('Catalogues and classifiers drive data entry, coding and billing. Entries outside their validity dates are hidden from pickers but stay readable on earlier records.'))}</p>
    <div><button class="secondary-button" data-reference-browser>${h(t('Reference data'))}</button></div>
    <label class="field adm-valid-on">${h(t('Show service codes valid on'))}<input type="date" id="adm-valid-on" value="${h(view.validOn)}" aria-label="${h(t('Show service codes valid on'))}"/></label>
    ${groups.map(group => `<h2 class="adm-group">${h(t(group))}</h2>${catalogueSection(group, manage)}`).join('')}</div>`;
}
function catalogueActions(source, compact = false) {
  const fields = source.id === 'fields', draft = fields && config().fieldDraft;
  const style = compact ? 'text-button' : 'secondary-button';
  const edit = `<button class="${style}" data-adm-edit="${h(source.id)}">${icon('edit')}${h(t(fields ? draft ? 'Edit draft' : 'Create draft' : 'Edit catalogue'))}</button>`;
  const upload = `<button class="${style}" data-adm-import="${h(source.id)}">${h(t(fields ? 'Import into draft' : 'Import from file'))}</button>`;
  const publish = draft ? `<button class="${style}" data-adm-test="fields">${h(t('Test draft'))}</button><button class="${style}" data-adm-publish="fields">${h(t('Publish draft'))}</button>` : '';
  const versions = source.versioned ? `<button class="${style}" data-adm-versions="${h(source.id)}">${h(t('Versions'))}</button>` : '';
  return compact ? edit + publish + actionMenu(upload + versions) : `<div class="row wrap">${edit + upload + publish + versions}</div>`;
}
// The catalogues of one group, read-only or with the editor; the operating room and order views show theirs with it too.
export function catalogueSection(group, manage) {
  return sources().filter(source => source.group === group).map(source => {
    const fields = source.id === 'fields', draft = fields && config().fieldDraft;
    return `<details class="adm-catalogue" data-catalogue-id="${h(source.id)}" ${fields && view.fieldsOpen ? 'open' : ''}><summary>${h(t(source.label))} <span class="small muted">(${source.items.length}${source.versioned ? ' · ' + h(t('version {number}', { number: source.version })) : ''})</span>${draft && manage ? ` <span class="badge amber">${h(t('Draft'))}</span>` : ''}</summary>${fields ? `${fieldDraftSummary()}${manage ? draftNotice() : ''}` : ''}${catalogueTable(source)}${manage ? catalogueActions(source) : ''}</details>`;
  }).join('');
}

// ---- Catalogue editor ----
function cell(entry, item, row) {
  const id = `adm-cat-${row}-${entry.id}`, current = item?.[entry.id] ?? '', label = h(t(entry.label));
  if (entry.procedure) return searchableSelect(id, entry.label, [['', h(t('All procedures'))], ...app.state.orIcu.config.services.map(service => [service.id, r(service.label)])], current);
  if (entry.id === 'roomId') return searchableSelect(id, entry.label, [['', h(t('Specialty default'))], ...app.state.orderConfig.rooms.map(room => [room.id, r(room.label)])], current);
  if (entry.options) return select(id, entry.label, [...(item && !entry.optional ? [] : [['', '–']]), ...entry.options.map(option => [option, r(option)])], current);
  if (entry.ref) return searchableSelect(id, entry.label, [['', '–'], ...(config()[entry.ref] || []).map(option => [option.id, r(option.label)])], current);
  if (entry.id === 'extraHomes') {
    const choices = config().orgUnits.filter(unit => unit.type === 'Department' && unit.id !== 'emergency');
    return `<div data-ward-homes ${item?.type === 'Ward' && item.id !== 'ed' ? '' : 'hidden'}>${searchableSelect(id, entry.label,
      choices.map(unit => [unit.id, r(unit.label)]), listOf(current), 'multiple')}</div>`;
  }
  if (entry.staff) return staffPicker(id, entry.label, people(), listOf(current), { multiple: true });
  if (entry.multiline) return `<textarea id="${id}" aria-label="${label}" rows="3" maxlength="4000">${h(current)}</textarea>`;
  if (entry.date) return `<input id="${id}" type="date" aria-label="${label}" value="${h(current)}"/>`;
  if (entry.decimal) { const [min, max] = entry.decimal; return `<input id="${id}" ${decimalInput} aria-label="${label}" value="${h(typeof current === 'number' ? decimalText(current) : current)}" min="${min}" max="${max}"/>`; }
  if (entry.number) { const [min, max] = entry.number; return `<input id="${id}" type="number" aria-label="${label}" value="${h(current)}" min="${min}" max="${max}" step="1"/>`; }
  return `<input id="${id}" aria-label="${label}" value="${h(current)}" maxlength="${entry.list ? 1000 : 120}" autocomplete="off"/>`;
}
const versionLabel = id => field('Version name (optional)', `<input id="adm-version-label" aria-label="${h(t('Version name (optional)'))}" value="${h(id === 'fields' ? config().fieldDraft?.label || '' : '')}" maxlength="60" autocomplete="off"/>`);
function fieldEditorDialog(id) {
  const source = editorSource('fields');
  const item = id ? source.items.find(entry => entry.id === id) : { type: 'Text', required: 'No', shownWhen: 'Always' };
  if (!item) return;
  const forms = formNames({ fields: source.items }).map(name => [name, r(name)]);
  const controls = source.fields.map(entry => {
    if (entry.id !== 'form') return field(entry.label, cell(entry, item, 0));
    const picker = searchableSelect('adm-cat-0-form', entry.label, [['', h(t('New form'))], ...forms], item.form || '');
    return field(entry.label, picker) + `<label class="field" ${item.form ? 'hidden' : ''}>${h(t('New form name'))}<input id="adm-new-form" maxlength="120" autocomplete="off"/></label>`;
  }).join('');
  app.openDialog(id ? 'Edit field' : 'Add field', `<form id="adm-field-editor" class="stack" data-source="fields" data-id="${h(id)}" data-row="0" data-version="${source.version}" data-draft-version="${source.draftVersion}">
    ${draftNotice()}<div class="field-grid">${controls}${versionLabel('fields')}</div>
    <p class="small muted">${h(t('Separate choices with a semicolon.'))}</p>${errorBox()}</form>`, footer('adm-field-editor', 'Save draft'), 'User-defined data fields');
}
function editorDialog(id) {
  const source = editorSource(id);
  const rows = [...source.items, null, null].map((item, row) => `<tr data-row="${row}" ${item ? `data-id="${h(item.id)}"` : ''}>${source.fields.map(entry => `<td>${cell(entry, item, row)}</td>`).join('')}<td class="adm-row-tools"><button type="button" class="icon-button" data-adm-move="up" aria-label="${h(t('Move up'))}" title="${h(t('Move up'))}">↑</button><button type="button" class="icon-button" data-adm-move="down" aria-label="${h(t('Move down'))}" title="${h(t('Move down'))}">↓</button>${item ? `<label class="row small"><input type="checkbox" data-adm-remove/> ${h(t('Remove'))}</label>` : ''}</td></tr>`).join('');
  const label = source.versioned ? versionLabel(id) : '';
  app.openDialog(source.label, `<form id="adm-catalogue" class="stack" data-source="${h(id)}" data-version="${source.version}" data-draft-version="${source.draftVersion ?? ''}">${id === 'fields' ? draftNotice() : ''}${id === 'orgUnits' ? `<p class="small">${h(t('Doctors and residents of the parent and additional home departments can open every inpatient chart on this ward. Bed allocations do not grant access.'))}</p>` : ''}<p class="small muted">${h(t('Separate list entries with a semicolon. Fill an empty row to add an entry. The order of the rows is the order on forms and in pickers.'))}</p><div class="table-scroll"><table><thead><tr>${source.fields.map(entry => `<th>${h(t(entry.label))}</th>`).join('')}<th></th></tr></thead><tbody>${rows}</tbody></table></div>${label}${errorBox()}</form>`, footer('adm-catalogue', id === 'fields' ? 'Save draft' : 'Save catalogue'), 'Catalogues');
}
function readEditorRow(row, source) {
  const item = row.dataset.id ? { id: row.dataset.id } : {};
  for (const entry of source.fields) {
    const cellId = `adm-cat-${row.dataset.row}-${entry.id}`;
    if (entry.id === 'extraHomes') {
      item.extraHomes = item.type === 'Ward' ? [...row.querySelector('#' + cellId).selectedOptions].map(option => option.value).join('; ') : '';
      continue;
    }
    if (entry.staff) { item[entry.id] = staffPickerValues(row, cellId).join('; '); continue; }
    const text = inputValue(row.querySelector('#' + cellId)).trim();
    item[entry.id] = text === '' ? text : entry.decimal ? decimal(text) : entry.number ? Number(text) : text;
  }
  return item;
}
function readEditor(form, source) {
  if (form.id === 'adm-field-editor') {
    const item = readEditorRow(form, source);
    if (!item.form) item.form = form.querySelector('#adm-new-form').value.trim();
    return item.id ? source.items.map(entry => entry.id === item.id ? item : entry) : [...source.items, item];
  }
  return [...form.querySelectorAll('tr[data-row]')].filter(row => !row.querySelector('[data-adm-remove]:checked'))
    .map(row => readEditorRow(row, source)).filter(item => item.id || source.fields.some(entry => item[entry.id] !== ''));
}
function saveEditor(form) {
  const source = editorSource(form.dataset.source), items = readEditor(form, source);
  try { source.check(items); } catch (error) { return showError(error.message); }
  const label = form.querySelector('#adm-version-label')?.value.trim();
  app.saveChange(source.path, { items, expectedVersion: Number(form.dataset.version), ...(source.id === 'fields' ? { expectedDraftVersion: Number(form.dataset.draftVersion) } : {}), ...(label ? { label } : {}) }, source.id === 'fields' ? 'Draft saved. The published forms have not changed.' : 'Catalogue saved.', { errorId: 'dialog-error' });
}

// ---- Import from CSV, tab-separated text or JSON ----
function importDialog(id) {
  const source = editorSource(id);
  view.importing = { id, source, entries: null };
  const columns = source.fields.map(entry => t(entry.label)).join('; ');
  app.openDialog(source.label, `<form id="adm-import" class="stack" data-source="${h(id)}">${id === 'fields' ? draftNotice() : ''}<p class="small muted">${h(t('Choose a CSV, tab-separated text or JSON file, or paste its content. The first row names the columns (field names in English or Estonian). Rows whose name matches an existing entry update it; other rows are added. Excel files: save them as CSV first.'))}</p><p class="small"><strong>${h(t('Columns'))}:</strong> ${h(columns)}</p>
    <div class="row"><label class="secondary-button adm-file">${h(t('Choose a file'))}<input type="file" id="adm-import-file" class="sr-only" accept=".csv,.txt,.tsv,.json,text/csv,text/plain,application/json"/></label><span id="adm-import-name" class="small muted"></span></div>
    <label class="field">${h(t('Content'))}<textarea id="adm-import-text" rows="6" aria-label="${h(t('Content'))}" spellcheck="false"></textarea></label>
    <div class="row"><button type="button" class="secondary-button" data-adm-preview>${h(t('Preview'))}</button></div><div id="adm-import-preview"></div>${errorBox()}</form>`, footer('adm-import', id === 'fields' ? 'Save draft' : 'Import valid rows'), 'Data import');
}
function preview() {
  const source = view.importing.source, box = app.dialog.querySelector('#adm-import-preview'), error = app.dialog.querySelector('#dialog-error');
  error.hidden = true;
  const labels = Object.fromEntries(source.fields.map(entry => [entry.id, t(entry.label)]));
  try {
    const result = importRows(source, app.dialog.querySelector('#adm-import-text').value, labels);
    view.importing.entries = result.entries;
    const valid = result.entries.filter(item => !item.error).length;
    box.innerHTML = `<p>${h(t('{valid} of {count} rows can be imported.', { valid, count: result.entries.length }))}${result.ignored.length ? ' ' + h(t('Ignored columns: {columns}', { columns: result.ignored.join(', ') })) : ''}</p><div class="table-scroll"><table><thead><tr><th>${h(t('Row'))}</th><th>${h(t('Result'))}</th>${source.fields.slice(0, 6).map(entry => `<th>${h(t(entry.label))}</th>`).join('')}</tr></thead><tbody>${result.entries.map(entry => `<tr class="${entry.error ? 'adm-invalid' : ''}"><td>${entry.row}</td><td>${entry.error ? h(t(entry.error)) : h(t(entry.update ? 'Updates an entry' : 'New entry'))}</td>${source.fields.slice(0, 6).map(definition => `<td>${display(definition, entry.item)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  } catch (problem) { view.importing.entries = null; box.innerHTML = ''; showError(problem.message); }
}
function saveImport() {
  const source = view.importing.source, entries = view.importing.entries;
  if (!entries?.some(item => !item.error)) return showError('Preview the file first. Only valid rows are imported.');
  const items = mergeImport(source.items, entries);
  try { source.check(items); } catch (error) { return showError(error.message); }
  app.saveChange(source.path, { items, expectedVersion: source.version, ...(source.id === 'fields' ? { expectedDraftVersion: source.draftVersion } : {}), ...(source.versioned ? { label: t('Import') } : {}) }, source.id === 'fields' ? 'Draft saved. The published forms have not changed.' : 'Data imported.', { errorId: 'dialog-error' });
}

// ---- Versions ----
function versionsDialog(id) {
  const source = sourceOf(id);
  const rows = source.history.toReversed().map(item => `<tr><td>${item.version}${item.version === source.version ? ` <span class="badge teal">${h(t('Current'))}</span>` : ''}</td><td>${h(item.label ? recordText(item.label) : '–')}</td><td>${h(item.savedBy || '–')}</td><td>${item.savedAt ? app.stamp(item.savedAt) : '–'}</td><td>${item.count}</td><td>${item.version === source.version ? '' : `<button class="text-button" data-adm-restore="${item.version}">${h(t('Restore'))}</button> <button class="text-button" data-adm-delete-version="${item.version}">${h(t('Delete'))}</button>`}</td></tr>`).join('');
  app.openDialog(source.label, `<div class="stack" id="adm-versions" data-source="${h(id)}" data-version="${source.version}" data-draft-version="${config().fieldDraftVersion || 0}"><p class="small muted">${h(t(id === 'fields' ? 'Saving or restoring user-defined fields creates a draft. Publish it explicitly to make it available on patient charts.' : 'Every save is kept as a version. Restoring makes an earlier version current again as a new version; data already entered is not changed.'))}</p>${id === 'fields' ? fieldDraftSummary() : ''}${rows ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Version'))}</th><th>${h(t('Name'))}</th><th>${h(t('Saved by'))}</th><th>${h(t('Saved'))}</th><th>${h(t('Entries'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="empty">${h(t(id === 'fields' ? 'Only the demo seed so far. Publishing starts the form version history.' : 'Only the demo seed so far. Saving the catalogue starts its version history.'))}</p>`}${errorBox()}</div>`, undefined, 'Classifier versions');
}

function publishFieldsDialog() {
  const draft = config().fieldDraft;
  if (!draft) return;
  const names = formNames({ fields: draft.items });
  app.openDialog('Publish user-defined forms', `<form id="adm-publish" class="stack" data-version="${config().versions.fields}" data-draft-version="${draft.version}"><p>${h(t('Publishing makes this draft available on patient charts. Existing saved values are kept.'))}</p>${fieldDraftSummary()}<p class="small muted">${h(t('Publish this exact saved draft after testing its validation and visibility rules.'))}</p><ul>${names.map(name => `<li>${r(name)} <span class="small muted">(${draft.items.filter(item => item.form === name).length})</span></li>`).join('')}</ul><details class="adm-publish-rules"><summary>${h(t('Review fields and rules'))}</summary>${catalogueTable({ ...sourceOf('fields'), items: draft.items })}</details>${errorBox()}</form>`, footer('adm-publish', 'Publish forms'), 'Catalogues');
}

function testFieldsDialog() {
  const draft = config().fieldDraft;
  if (!draft) return;
  const record = app.records().find(item => !item.restricted && item.patient.id === app.state.patientId);
  const catalogue = { ...config(), fields: draft.items };
  view.testing = { catalogue, revision: draft.version, form: formNames(catalogue)[0], patientId: record?.patient.id || '', patient: record ? { ...record.patient } : null };
  renderFieldsTest();
}
function renderFieldsTest() {
  const test = view.testing, definitions = test.patient ? formFields(test.catalogue, test.form, test.patient) : [];
  const sexes = [...new Set(['Female', 'Male', 'Unknown', test.patient?.sex || 'Unknown'])];
  app.openDialog('Test draft', `<form id="adm-form-preview" class="stack" data-form="${h(test.form)}"><p class="feedback">${h(t('This draft is available only in Administration. Test values are not saved to patient records.'))}</p><span class="small muted">${h(t('Draft revision {number}', { number: test.revision }))}</span>${field('Choose a form to test', searchableSelect('adm-preview-form', 'Choose a form to test', formNames(test.catalogue).map(name => [name, r(name)]), test.form))}${patientPicker('adm-preview-patient', 'Test patient', app.records().filter(item => !item.restricted), test.patientId)}${test.patient ? `<div class="field-grid">${field('Test sex', select('adm-preview-sex', 'Test sex', sexes.map(sex => [sex, h(t(sex))]), test.patient.sex || 'Unknown'))}${field('Test age', `<input id="adm-preview-age" type="number" min="0" max="130" step="1" value="${h(test.patient.age)}" required/>`)}</div><p class="small muted">${h(t('Test demographics only. The patient record is unchanged.'))}</p>` : ''}<div id="adm-preview-fields">${definitions.length ? formFieldsBody(definitions, [], true, test.catalogue) : `<p class="empty">${h(t('No visible fields for this patient.'))}</p>`}</div><p id="adm-preview-result" class="feedback" role="status" hidden></p>${errorBox()}</form>`, footer('adm-form-preview', 'Check test values'), 'Draft form catalogue', renderFieldsTest);
  app.dialog.querySelector('[form="adm-form-preview"]').disabled = !definitions.length;
}
function checkTestValues() {
  const test = view.testing, values = {}, versions = {};
  app.dialog.querySelector('#adm-preview-result').hidden = true;
  try {
    for (const definition of formFields(test.catalogue, test.form, test.patient)) { values[definition.id] = readControl(definition); versions[definition.id] = 0; }
    checkFormSave({ form: test.form, values, versions }, { config: test.catalogue, patient: test.patient, stored: [] });
  } catch (error) { return showError(error.message); }
  app.dialog.querySelector('#dialog-error').hidden = true;
  const result = app.dialog.querySelector('#adm-preview-result');
  result.textContent = t('Test values are valid. Nothing was saved to the patient record.'); result.hidden = false;
}

// ---- Organisation structure and resources ----
function organisation() {
  const units = config().orgUnits || [], resources = config().resources || [];
  const tree = parent => { const children = units.filter(item => (item.parent || '') === parent); return children.length ? `<ul class="adm-tree">${children.map(item => `<li><strong>${r(item.label)}</strong> <span class="badge neutral">${r(item.type)}</span> ${manage && item.type === 'Ward' && app.state.capacity?.wards.some(ward => ward.wardId === item.id) ? allocationButton(item.id) : ''}${item.extraHomes ? `<span class="small"> · ${h(t('Additional home departments'))} · ${display({ id: 'extraHomes' }, item)}</span>` : ''}${listOf(item.staff).length ? `<span class="small muted"> · ${listOf(item.staff).map(id => h(nameOf(id))).join(', ')}</span>` : ''}${tree(item.id)}</li>`).join('')}</ul>` : ''; };
  const resourceRows = resources.map(item => { const low = item.kind === 'Material' && item.stock !== '' && item.minimum !== '' && item.stock < item.minimum; return `<tr class="${low ? 'adm-invalid' : ''}"><td>${r(item.label)}</td><td>${r(item.kind)}</td><td>${r(units.find(unit => unit.id === item.unit)?.label || item.unit)}</td><td>${item.stock === '' ? '–' : h(item.stock)}${low ? ` <span class="badge amber">${h(t('Below minimum'))}</span>` : ''}</td></tr>`; }).join('');
  const manage = isAdministrator(user());
  return `<section class="panel"><div class="panel-header spread"><div><h2>${h(t('Organisation structure'))}</h2><p>${h(t('Hospitals, partner hospitals, centres, departments, clinics and wards, with the staff an administrator has linked to each unit.'))}</p><p class="small muted">${h(t('The wards under each department are the wards used for admission, transfer and Ward beds. A new ward starts with an empty floor plan, which the department head draws with Edit plan. A ward with patients or open bed bookings keeps its name.'))}</p></div>${manage ? `<button class="secondary-button" data-adm-edit="orgUnits">${icon('edit')}${h(t('Edit structure'))}</button>` : ''}</div><div class="panel-body">${tree('')}</div></section>
    <section class="panel"><div class="panel-header spread"><div><h2>${h(t('Resources'))}</h2><p>${h(t('Rooms, devices, beds and materials with their unit and stock.'))}</p></div>${manage ? `<div class="row"><button class="secondary-button" data-adm-edit="resources">${icon('edit')}${h(t('Edit resources'))}</button><button class="secondary-button" data-adm-import="resources">${h(t('Import from file'))}</button></div>` : ''}</div><div class="table-scroll"><table><thead><tr><th>${h(t('Name'))}</th><th>${h(t('Type'))}</th><th>${h(t('Unit'))}</th><th>${h(t('In stock'))}</th></tr></thead><tbody>${resourceRows}</tbody></table></div></section>`;
}

// Show the editable draft when present. Statistics and saved values always use published definitions.
function fieldDefinitions() {
  const manage = isAdministrator(user()), source = manage ? editorSource('fields') : sourceOf('fields');
  const actions = manage ? `${addButton('Add field', 'data-adm-field=""')}${catalogueActions(source, true)}` : '';
  const groups = [...Map.groupBy(source.items, item => item.form)].map(([form, items]) => {
    const rows = items.map(item => {
      const name = manage ? `<button class="text-button" data-adm-field="${h(item.id)}" aria-label="${h(t('Edit field'))} · ${r(item.label)}">${icon('edit')}${r(item.label)}</button>` : r(item.label);
      const details = [t(item.type), item.required === 'Yes' && t('Required'), item.shownWhen !== 'Always' && t(item.shownWhen), item.code].filter(Boolean);
      return `<li>${name} <span class="muted">· ${h(details.join(' · '))}</span></li>`;
    });
    return `<div><strong>${r(form)}</strong><ol class="small">${rows.join('')}</ol></div>`;
  });
  const title = manage && config().fieldDraft ? 'Draft forms and data fields' : 'Forms and user-defined data fields';
  return `<section class="panel adm-field-definitions">${sectionHeader(title, actions)}<div class="panel-body stack">${fieldDraftSummary()}<div class="adm-field-groups">${groups.join('') || `<p class="empty">${h(t('No forms configured.'))}</p>`}</div></div></section>`;
}

// ---- Data fields: values across patients, statistics and search ----
const fieldText = (definition, value) => definition?.type === 'SNOMED CT concept' ? `${snomedTerm(config(), value, getLanguage())} (SCTID ${value})` : definition?.type === 'Date and time' ? app.stamp(value) : Array.isArray(value) ? value.map(item => recordText(item)).join(', ') : ['Choice', 'Yes/No'].includes(definition?.type) ? recordText(value) : definition?.type === 'Text' ? plainText(value) : String(value);
function dataFields() {
  const fields = config().fields || [], values = data().formValues;
  const selected = fields.find(item => item.id === view.field) || fields[0];
  const stats = selected ? fieldStatistics(selected, values) : null;
  const query = view.query.trim().toLocaleLowerCase();
  const matches = query ? values.filter(item => fieldText(fields.find(entry => entry.id === item.fieldId) || item, item.value).toLocaleLowerCase().includes(query) || recordText(item.label).toLocaleLowerCase().includes(query)) : [];
  const patientName = id => app.records().find(item => item.patient.id === id)?.patient.name || id;
  const summary = !stats ? '' : selected.type === 'Number' ? `<p>${h(t('{count} values · minimum {min} · mean {mean} · maximum {max}', { count: stats.count, min: stats.min ?? '–', mean: stats.mean ?? '–', max: stats.max ?? '–' }))}</p>`
    : `<p>${h(t('{count} values', { count: stats.count }))}</p>${stats.counts.length ? `<table><tbody>${stats.counts.map(([value, count]) => `<tr><td>${h(fieldText(selected, value))}</td><td>${count}</td></tr>`).join('')}</tbody></table>` : ''}`;
  return `${fieldDefinitions()}
    <section class="panel"><div class="panel-header"><h2>${h(t('Statistics'))}</h2></div><div class="panel-body stack">${field('Field', searchableSelect('adm-field', 'Field', fields.map(item => [item.id, `${r(item.form)} · ${r(item.label)}`]), selected?.id))}${summary}</div></section>
    <section class="panel"><div class="panel-header"><h2>${h(t('Search saved values'))}</h2></div><div class="panel-body stack"><input type="search" id="adm-field-search" value="${h(view.query)}" placeholder="${h(t('Value or field name'))}" aria-label="${h(t('Search saved values'))}"/>${query ? (matches.length ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Patient'))}</th><th>${h(t('Encounter'))}</th><th>${h(t('Field'))}</th><th>${h(t('Value'))}</th><th>${h(t('Saved by'))}</th></tr></thead><tbody>${matches.map(item => `<tr><td>${h(patientName(item.patientId))}</td><td>${h(item.encounterId)}</td><td>${r(item.label)}</td><td>${h(fieldText(fields.find(entry => entry.id === item.fieldId) || item, item.value))}</td><td>${h(item.by)} · ${app.stamp(item.at)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No saved values match.'))}</p>`) : ''}</div></section>`;
}

// ---- Patient safety incidents ----
const incidentPatient = item => item.patientId ? app.records().find(entry => entry.patient.id === item.patientId)?.patient.name || item.patientId : t('No patient');
function safety() {
  const incidents = data().incidents.toSorted((a, b) => b.reportedAt.localeCompare(a.reportedAt));
  return `<section class="panel"><div class="panel-header spread"><div><h2>${h(t('Patient safety incidents'))}</h2><p>${h(t('Reported from the chart or here. Quality staff (administrators) review, close with the actions taken and send closed incidents to the registry (demo).'))}</p></div>${addButton('Report incident', 'data-adm-incident-new')}</div>${incidents.length ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Time'))}</th><th>${h(t('Type'))}</th><th>${h(t('Harm'))}</th><th>${h(t('Patient'))}</th><th>${h(t('Status'))}</th><th>${h(t('Reported by'))}</th></tr></thead><tbody>${incidents.map(item => `<tr><td><button class="text-button" data-adm-incident="${h(item.id)}">${app.stamp(item.time)}</button></td><td>${r(item.type)}</td><td>${h(t(item.harm))}</td><td>${h(incidentPatient(item))}</td><td>${h(t(item.status))}${item.registry ? ` · <span class="badge teal">${h(t('Sent (demo)'))}</span>` : ''}</td><td>${h(item.reportedBy)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No incidents reported.'))}</p>`}</section>`;
}
function incidentDialog(id) {
  const item = data().incidents.find(entry => entry.id === id);
  if (!item) return;
  const admin = isAdministrator(user());
  const action = item.status === 'Reported' ? ['review', 'Start review', 'Review note'] : item.status === 'Under review' ? ['close', 'Close incident', 'Actions taken'] : null;
  const log = item.log.map(entry => entry.action === 'correct-time'
    ? `<li>${app.stamp(entry.at)} · ${h(entry.by)} · ${h(t('Event time corrected'))}<div>${app.stamp(entry.previousTime)} → ${app.stamp(entry.correctedTime)}</div><p>${h(entry.note)}</p></li>`
    : `<li>${app.stamp(entry.at)} · ${h(entry.by)} · ${h(t({ review: 'Review started', close: 'Closed', send: 'Sent to the registry (demo)' }[entry.action]))}${entry.note ? richText(entry.note) : ''}</li>`).join('');
  const form = admin && action ? `<form id="adm-incident-form" class="stack" data-id="${h(item.id)}" data-version="${h(item.version)}" data-step="${action[0]}">${field(action[2], `<textarea data-rich-text id="adm-incident-note" rows="3" maxlength="1000" aria-label="${h(t(action[2]))}" ${action[0] === 'close' ? 'required' : ''}></textarea>`)}</form>` : '';
  const correct = canCorrectIncidentTime(user(), item) ? `<button class="secondary-button" data-adm-incident-correct="${h(item.id)}">${icon('edit')}${h(t('Correct event time'))}</button>` : '';
  const buttons = `${correct}${form ? `<button type="submit" form="adm-incident-form" class="primary-button">${h(t(action[1]))}</button>` : ''}${admin && item.status === 'Closed' && !item.registry ? `<button class="primary-button" data-adm-incident-send="${h(item.id)}">${h(t('Send to registry (demo)'))}</button>` : ''}`;
  app.openDialog(item.type, `<dl class="source-details"><dt>${h(t('Patient'))}</dt><dd>${h(incidentPatient(item))}${item.encounterId ? ' · ' + h(item.encounterId) : ''}</dd><dt>${h(t('Time'))}</dt><dd>${app.stamp(item.time)}</dd>${item.unit ? `<dt>${h(t('Unit'))}</dt><dd>${h(item.unit)}</dd>` : ''}${item.related ? `<dt>${h(t('Medicine or order involved'))}</dt><dd>${r(item.related.label)}</dd>` : ''}<dt>${h(t('Harm'))}</dt><dd>${h(t(item.harm))}</dd><dt>${h(t('Status'))}</dt><dd>${h(t(item.status))}</dd><dt>${h(t('Reported by'))}</dt><dd>${h(item.reportedBy)} · ${app.stamp(item.reportedAt)}</dd><dt>${h(t('What happened'))}</dt><dd>${richText(item.description)}</dd><dt>${h(t('Immediate action'))}</dt><dd>${richText(item.action || '–')}</dd>${item.actions ? `<dt>${h(t('Actions taken'))}</dt><dd>${richText(item.actions)}</dd>` : ''}${item.registry ? `<dt>${h(t('Registry'))}</dt><dd><span class="badge teal">${h(t('Sent (demo)'))}</span> ${h(item.registry.messageId)} · ${app.stamp(item.registry.sentAt)}</dd>` : ''}</dl>${log ? `<ol class="small">${log}</ol>` : ''}${form}${errorBox()}`, buttons, 'Patient safety incident');
}
function correctIncidentDialog(id) {
  const item = data().incidents.find(entry => entry.id === id);
  if (!item || !canCorrectIncidentTime(user(), item)) return;
  app.openDialog('Correct event time', `<form id="adm-correct-incident-form" class="stack" data-id="${h(item.id)}" data-version="${h(item.version)}">${app.timeField('adm-correct-incident-time', 'When it happened', item.time)}${field('Correction reason', '<textarea id="adm-correct-incident-reason" rows="3" maxlength="1000" required></textarea>')}${errorBox()}</form>`, footer('adm-correct-incident-form', 'Save'), 'Patient safety incident');
}
function saveIncidentCorrection(form) {
  let time;
  try { time = app.readInputTime('#adm-correct-incident-time'); } catch (error) { return showError(error.message); }
  const id = form.dataset.id;
  app.saveChange(`incidents/${id}/correct-time`, { expectedVersion: Number(form.dataset.version), time, reason: form.querySelector('#adm-correct-incident-reason').value }, 'Incident time corrected.', { errorId: 'dialog-error', afterSave: () => incidentDialog(id) });
}
// prefill (SIM16 fall event, nursing-view.js): { typeId, time, description, fallId }.
export function reportDialog(withPatient, prefill = {}) {
  const record = withPatient ? app.record() : null, encounterId = record && app.state.encounterId !== 'all' ? app.state.encounterId : (record && activeEncounter(record)?.id) || '';
  const types = (config().incidentTypes || []).filter(item => activeOn(item, today()));
  app.openDialog('Report incident', `<form id="adm-report-form" class="stack" data-patient="${h(record?.patient.id || '')}" data-encounter="${h(encounterId)}" data-fall="${h(prefill.fallId || '')}">${record ? `<p class="small muted">${h(record.patient.name)}${encounterId ? ' · ' + h(encounterId) : ''}</p>` : `<p class="small muted">${h(t('Not linked to a patient.'))}</p>`}<div class="field-grid">${field('Incident type', searchableSelect('adm-report-type', 'Incident type', [['', '–'], ...types.map(item => [item.id, r(item.label)])], types.some(item => item.id === prefill.typeId) ? prefill.typeId : ''))}${field('Harm', select('adm-report-harm', 'Harm', harmLevels.map(item => [item, h(t(item))]), 'No harm'))}${app.timeField('adm-report-time', 'When it happened', prefill.time || getDemoNow())}</div>${record ? `<div class="field-grid">${field('Unit', `<input id="adm-report-unit" maxlength="100" value="${r(record.patient.location?.ward || record.encounters.find(item => item.id === encounterId)?.location || '')}"/>`)}${field('Medicine or order involved', searchableSelect('adm-report-related', 'Medicine or order involved', [['', h(t('None'))], ...incidentRelated(record, app.state.orders || []).map(item => [item.value, r(item.label)])], ''))}</div>` : ''}${field('What happened', `<textarea data-rich-text id="adm-report-description" rows="4" maxlength="2000" required>${h(prefill.description || '')}</textarea>`)}${field('Immediate action', '<textarea data-rich-text id="adm-report-action" rows="2" maxlength="1000"></textarea>')}${errorBox()}</form>`, footer('adm-report-form', 'Report'), 'Patient safety incident');
}
function saveReport(form) {
  let time;
  try { time = app.readInputTime('#adm-report-time'); } catch (error) { return showError(error.message); }
  const value = id => form.querySelector('#' + id).value;
  app.saveChange('incidents', { patientId: form.dataset.patient || null, encounterId: form.dataset.encounter || null, typeId: value('adm-report-type'), time, harm: value('adm-report-harm'), description: value('adm-report-description'), action: value('adm-report-action'), ...(form.dataset.patient ? { unit: value('adm-report-unit').trim(), relatedId: value('adm-report-related') } : {}), ...(form.dataset.fall ? { fallId: form.dataset.fall } : {}) }, 'Incident reported.', { errorId: 'dialog-error' });
}

// ---- Chart: configured forms of the selected encounter ----
const storedValues = (patientId, encounterId) => data().formValues.filter(item => item.patientId === patientId && item.encounterId === encounterId);
const chartReports = (record = app.record(), state = app.state) => (state.admin?.incidents || []).filter(item => item.patientId === record?.patient.id && item.reportedById === state.currentUser?.id).toSorted((a, b) => b.reportedAt.localeCompare(a.reportedAt));
function chartReportsDialog() {
  const reports = chartReports();
  if (!reports.length) return;
  app.openDialog('My incident reports', `<ul class="stack">${reports.map(item => `<li><button class="text-button" data-adm-incident="${h(item.id)}">${r(item.type)} · ${app.stamp(item.time)}</button> · ${h(t(item.status))}</li>`).join('')}</ul>`);
}
export const myIncidentReportsButton = (record, state) => chartReports(record, state).length ? `<button class="text-button" data-adm-incident-reports>${h(t('My incident reports'))}</button>` : '';
export const incidentButton = () => `<button class="text-button" data-adm-incident-new="chart">${icon('plus')}${h(t('Report incident'))}</button>${myIncidentReportsButton()}`;
// The configured forms of the selected visit, shown with its specialty records.
export function chartForms() {
  const record = app.record(), encounterId = app.state.encounterId;
  if (!record || encounterId === 'all' || !record.encounters.some(item => item.id === encounterId)) return '';
  const stored = storedValues(record.patient.id, encounterId);
  const forms = formNames(config()).map(form => [form, formFields(config(), form, record.patient)]).filter(([, fields]) => fields.length);
  if (!forms.length) return '';
  return `<section class="panel">${sectionHeader('Forms')}<div class="encounter-list">${forms.map(([form, fields]) => `<button class="encounter-item" data-adm-form="${h(form)}"><span class="encounter-heading"><strong>${r(form)}</strong></span><span class="encounter-dates">${h(t('{filled} of {count} fields filled', { filled: fields.filter(item => stored.some(row => row.fieldId === item.id)).length, count: fields.length }))}</span></button>`).join('')}</div></section>`;
}
function control(definition, current, catalogue = config()) {
  const id = `adm-form-${definition.id}`, label = definition.label, value = current?.value;
  switch (definition.type) {
    case 'Number': return `<input id="${id}" ${decimalInput} aria-label="${h(recordText(label))}" value="${h(typeof value === 'number' ? decimalText(value) : value ?? '')}" ${definition.min !== '' ? `min="${definition.min}"` : ''} ${definition.max !== '' ? `max="${definition.max}"` : ''}/>`;
    case 'Yes/No': return select(id, label, [['', '–'], ['Yes', h(t('Yes'))], ['No', h(t('No'))]], value);
    case 'Choice': return searchableSelect(id, label, [['', '–'], ...listOf(definition.options).map(option => [option, r(option)])], value);
    case 'Multiple choice': return `<span class="row wrap" id="${id}" role="group" aria-label="${h(recordText(label))}">${listOf(definition.options).map(option => `<label class="row small"><input type="checkbox" value="${h(option)}" ${value?.includes(option) ? 'checked' : ''}/> ${r(option)}</label>`).join('')}</span>`;
    case 'Date': return `<input id="${id}" type="date" aria-label="${h(recordText(label))}" value="${h(value ?? '')}"/>`;
    case 'Date and time': return app.timeField(id, label, value || '').replace(/^<label class="field"[^>]*>[^<]*/, '').replace(/<\/label>$/, '');
    case 'SNOMED CT concept': {
      const options = (catalogue.snomed || []).filter(item => activeOn(item, today()) || item.conceptId === value);
      if (value && !options.some(item => item.conceptId === value)) options.push({ conceptId: value, label: value, et: value });
      return `<input type="search" class="adm-snomed-search" data-target="${id}" placeholder="${h(t('Search SNOMED CT (demo)'))}" aria-label="${h(t('Search SNOMED CT (demo)'))}"/>${select(id, label, [['', '–'], ...options.map(item => [item.conceptId, `${h(getLanguage() === 'et' ? item.et : item.label)} · ${h(item.conceptId)}`])], value, 'data-native-select')}`;
    }
    default: return `<textarea data-rich-text id="${id}" rows="2" maxlength="500" aria-label="${h(recordText(label))}">${h(value ?? '')}</textarea>`;
  }
}
function formFieldsBody(fields, stored, editable, catalogue = config()) {
  return fields.map(definition => {
    const current = stored.find(item => item.fieldId === definition.id);
    if (definition.type === 'SNOMED CT concept' && !catalogue.snomed?.length && !current && definition.required !== 'Yes') return '';
    const meta = current ? `<small class="muted">${h(current.by)} · ${app.stamp(current.at)}</small>` : '';
    return `<div class="field adm-form-field" data-field="${h(definition.id)}"><span>${r(definition.label)}${definition.required === 'Yes' ? ' *' : ''}${definition.code && app.state.currentUser?.admin ? ` <span class="small muted">${h(definition.code)}</span>` : ''}</span>${editable ? control(definition, current, catalogue) : current && definition.type === 'Text' ? richText(current.value) : `<span>${current ? h(fieldText(definition, current.value)) : '–'}</span>`}${meta}</div>`;
  }).join('');
}
function formDialog(form) {
  const record = app.record(), encounterId = app.state.encounterId, stored = storedValues(record.patient.id, encounterId);
  const fields = formFields(config(), form, record.patient), editable = canFillForms(user()) && app.state.role === 'clinician';
  const body = formFieldsBody(fields, stored, editable);
  app.openDialog(form, `<form id="adm-form" class="stack" data-form="${h(form)}">${app.patientIdentity()}<p class="small muted">${h(t('Fields marked * are required. Each field is saved on its own, so colleagues can fill in other fields of the same form at the same time.'))}</p>${body}${errorBox()}</form>`, editable ? footer('adm-form', 'Save form') : undefined, 'Form');
}
function readControl(definition) {
  const element = app.dialog.querySelector(`#adm-form-${definition.id}`);
  if (definition.type === 'Multiple choice') return [...element.querySelectorAll('input:checked')].map(item => item.value);
  if (definition.type === 'Date and time') return app.readInputTime(`#adm-form-${definition.id}`);
  const value = inputValue(element).trim();
  return definition.type === 'Number' && value !== '' ? decimal(value) : value;
}
function saveForm(form) {
  const record = app.record(), encounterId = app.state.encounterId, stored = storedValues(record.patient.id, encounterId);
  const values = {}, versions = {};
  try {
    for (const definition of formFields(config(), form.dataset.form, record.patient)) {
      if (definition.type === 'SNOMED CT concept' && !form.querySelector(`#adm-form-${definition.id}`)) continue;
      const value = readControl(definition), current = stored.find(item => item.fieldId === definition.id);
      const empty = value === '' || (Array.isArray(value) && !value.length);
      const same = definition.type === 'Date and time' ? Date.parse(value) === Date.parse(current?.value) : JSON.stringify(value) === JSON.stringify(current?.value);
      if (empty ? !current : same) continue;
      values[definition.id] = empty ? '' : value;
      versions[definition.id] = current?.version || 0;
    }
  } catch (error) { return showError(error.message); }
  if (!Object.keys(values).length) return showError('No changes to save.');
  app.saveChange('forms/values', { patientId: record.patient.id, encounterId, form: form.dataset.form, values, versions }, 'Form saved.', { errorId: 'dialog-error' });
}

// ---- Note editor: document templates ----
export function templatePicker(kind) {
  const templates = (config().templates || []).filter(item => activeOn(item, today()));
  if (!templates.length) return '';
  return `<label class="field">${h(t('Template'))}${searchableSelect('note-template', 'Template', [['', h(t('No template'))], ...templates.map(item => [item.id, `${r(item.label)}${item.documentType !== 'Any' && item.documentType !== kind ? ' · ' + h(t('other document type')) : ''}`])], '')}<span class="small muted">${h(t('Shared document structures maintained by administrators. Inserts text into this note.'))}</span></label>`;
}

// ---- Administration tabs ----
// Records marked as possible duplicates: the administrators' work list; merging happens on the duplicate's chart.
function duplicates() {
  const records = app.records(), marked = records.filter(item => item.patient.possibleDuplicate);
  const name = id => { const patient = records.find(item => item.patient.id === id)?.patient; return patient ? `${patient.name} · ${patient.personalCode} · ${patient.id}` : id; };
  return `<section class="panel"><div class="panel-header"><div><h2>${h(t('Possible duplicates'))}</h2><p>${h(t('Records that doctors, nurses or administrators marked as a duplicate of another record. Open the duplicate to merge it into the correct record, correct its identity or clear the mark.'))}</p></div></div>${marked.length ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Record'))}</th><th>${h(t('Duplicate of'))}</th><th>${h(t('Reason'))}</th><th>${h(t('Marked by'))}</th></tr></thead><tbody>${marked.map(item => `<tr><td><button class="text-button" data-adt-open="${h(item.patient.id)}">${h(name(item.patient.id))}</button></td><td>${h(name(item.patient.possibleDuplicate.of))}</td><td>${h(item.patient.possibleDuplicate.reason)}</td><td>${h(item.patient.possibleDuplicate.by)} · ${app.stamp(item.patient.possibleDuplicate.at)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No records are marked as possible duplicates.'))}</p>`}</section>`;
}
export function renderAdminTab(id) {
  if (id === 'duplicates') return duplicates();
  if (id === 'catalogues') return `<section class="panel">${catalogueList()}</section>`;
  if (id === 'organisation') return organisation();
  if (id === 'fields') return dataFields();
  return safety();
}

export function installAdminView(context) {
  app = context;
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./admin.css', import.meta.url).href }));
  app.root.addEventListener('click', async event => {
    if (!event.target.closest('[data-reference-browser]')) return;
    app.openDialog('Reference data', '<p id="reference-loading" class="empty">' + h(t('Loading…')) + '</p>', undefined, undefined, 'reference');
    const loading = app.dialog.querySelector('#reference-loading');
    try {
      const { showReferences } = await import('./reference-view.js');
      if (loading.isConnected) await showReferences(app);
    } catch {
      loading.textContent = t('Could not load the reference data.');
    }
  });
  const click = event => {
    const target = event.target.closest('[data-adm-edit], [data-adm-field], [data-adm-import], [data-adm-versions], [data-adm-preview], [data-adm-move], [data-adm-restore], [data-adm-delete-version], [data-adm-incident], [data-adm-incident-new], [data-adm-incident-send], [data-adm-incident-correct], [data-adm-incident-reports], [data-adm-form], [data-adm-test], [data-adm-publish]');
    if (!target) return;
    const { dataset } = target;
    if (dataset.admEdit) return editorDialog(dataset.admEdit);
    if (dataset.admField !== undefined && isAdministrator(user())) return fieldEditorDialog(dataset.admField);
    if (dataset.admImport) return importDialog(dataset.admImport);
    if (dataset.admVersions) return versionsDialog(dataset.admVersions);
    if (dataset.admTest) return testFieldsDialog();
    if (dataset.admPublish) return publishFieldsDialog();
    if (target.hasAttribute('data-adm-preview')) return preview();
    if (dataset.admMove) {
      const row = target.closest('tr'), other = dataset.admMove === 'up' ? row.previousElementSibling : row.nextElementSibling;
      if (other) dataset.admMove === 'up' ? other.before(row) : other.after(row);
      return target.focus();
    }
    const versions = app.dialog.querySelector('#adm-versions');
    if (dataset.admRestore || dataset.admDeleteVersion) {
      const source = sourceOf(versions.dataset.source);
      return dataset.admRestore ? app.saveChange(`${source.path}/restore`, { version: Number(dataset.admRestore), expectedVersion: Number(versions.dataset.version), ...(source.id === 'fields' ? { expectedDraftVersion: Number(versions.dataset.draftVersion) } : {}) }, source.id === 'fields' ? 'Restored as a draft. The published forms have not changed.' : 'Version restored.', { errorId: 'dialog-error' })
        : app.saveChange(`${source.path}/versions/${dataset.admDeleteVersion}/delete`, { expectedVersion: source.version }, 'Version deleted.', { errorId: 'dialog-error' });
    }
    if (dataset.admIncident) return incidentDialog(dataset.admIncident);
    if (dataset.admIncidentCorrect) return correctIncidentDialog(dataset.admIncidentCorrect);
    if (target.hasAttribute('data-adm-incident-reports')) return chartReportsDialog();
    if (target.hasAttribute('data-adm-incident-new')) return reportDialog(dataset.admIncidentNew === 'chart');
    if (dataset.admIncidentSend) { const item = data().incidents.find(entry => entry.id === dataset.admIncidentSend); return app.saveChange(`incidents/${item.id}/send`, { expectedVersion: item.version }, 'Incident sent to the registry (demo).', { errorId: 'dialog-error' }); }
    if (dataset.admForm) return formDialog(dataset.admForm);
  };
  app.root.addEventListener('click', click);
  app.root.addEventListener('toggle', event => { if (event.target.dataset.catalogueId === 'fields') view.fieldsOpen = event.target.open; }, true);
  app.dialog.addEventListener('click', click);
  app.root.addEventListener('change', event => {
    if (event.target.id === 'adm-valid-on' && inputValue(event.target)) { view.validOn = inputValue(event.target); const open = [...app.root.querySelectorAll('.adm-catalogue[open]')].map(item => item.dataset.catalogueId); app.render(); for (const id of open) app.root.querySelector(`.adm-catalogue[data-catalogue-id="${id}"]`)?.setAttribute('open', ''); }
    if (event.target.id === 'adm-field') { view.field = event.target.value; app.render(); }
  });
  app.root.addEventListener('input', event => {
    if (event.target.id !== 'adm-field-search') return;
    view.query = event.target.value; app.render();
    const input = app.root.querySelector('#adm-field-search'); input.focus(); input.setSelectionRange(input.value.length, input.value.length);
  });
  app.dialog.addEventListener('change', async event => {
    const { target } = event;
    if (target.id.endsWith('-type') && target.form?.dataset.source === 'orgUnits') {
      const row = target.closest('tr');
      row.querySelector('[data-ward-homes]').hidden = target.value !== 'Ward' || row.dataset.id === 'ed';
    }
    if (target.id === 'adm-cat-0-form' && target.form?.id === 'adm-field-editor') {
      target.form.querySelector('#adm-new-form').closest('label').hidden = Boolean(target.value);
    }
    if (['adm-preview-form', 'adm-preview-patient', 'adm-preview-sex', 'adm-preview-age'].includes(target.id)) {
      const test = view.testing;
      if (target.id === 'adm-preview-form') test.form = target.value;
      if (target.id === 'adm-preview-patient') { const record = app.records().find(item => !item.restricted && item.patient.id === target.value); test.patientId = record?.patient.id || ''; test.patient = record ? { ...record.patient } : null; }
      if (target.id === 'adm-preview-sex') test.patient.sex = target.value;
      if (target.id === 'adm-preview-age') { if (!target.value || !target.checkValidity()) return; test.patient.age = Number(target.value); }
      renderFieldsTest(); app.dialog.querySelector('#' + target.id)?.focus(); return;
    }
    if (target.id === 'adm-import-file' && target.files[0]) { app.dialog.querySelector('#adm-import-name').textContent = target.files[0].name; app.dialog.querySelector('#adm-import-text').value = await target.files[0].text(); preview(); }
    if (target.id === 'note-template' && target.value) {
      const template = config().templates.find(item => item.id === target.value), body = app.dialog.querySelector('#note-body');
      const text = recordText(template.body);
      body.value = body.value.trim() ? `${body.value.trimEnd()}\n\n${text}` : text;
    }
  });
  app.dialog.addEventListener('input', event => {
    if (!event.target.classList.contains('adm-snomed-search')) return;
    const matches = new Set(searchSnomed(config(), event.target.value).map(item => item.conceptId)), list = app.dialog.querySelector('#' + event.target.dataset.target);
    for (const option of list.options) option.hidden = Boolean(option.value) && Boolean(event.target.value.trim()) && !matches.has(option.value);
  });
  app.dialog.addEventListener('submit', event => {
    const form = event.target;
    if (!/^adm-/.test(form.id || '')) return;
    event.preventDefault();
    if (form.id === 'adm-catalogue' || form.id === 'adm-field-editor') return saveEditor(form);
    if (form.id === 'adm-form-preview') return checkTestValues();
    if (form.id === 'adm-publish') return app.saveChange('admin/catalogues/fields/publish', { expectedVersion: Number(form.dataset.version), expectedDraftVersion: Number(form.dataset.draftVersion) }, 'Forms published.', { errorId: 'dialog-error' });
    if (form.id === 'adm-import') return saveImport();
    if (form.id === 'adm-report-form') return saveReport(form);
    if (form.id === 'adm-form') return saveForm(form);
    if (form.id === 'adm-correct-incident-form') return saveIncidentCorrection(form);
    if (form.id === 'adm-incident-form') app.saveChange(`incidents/${form.dataset.id}/${form.dataset.step}`, { expectedVersion: Number(form.dataset.version), note: form.querySelector('#adm-incident-note').value }, form.dataset.step === 'close' ? 'Incident closed.' : 'Review started.', { errorId: 'dialog-error' });
  });
}
