// r2 Reports: datasets, the report builder and periodic evaluations. Shared by the server (which runs the queries) and the Reports view.
import { capacityReport } from './bed-capacity-view.js';
import { allows } from './permissions.js';
import { validDate } from './model.js';
import { t, recordText } from './i18n.js';
import { inputValue, h, csvText, selectOptions } from './views.js';

// Each dataset is one table; `time` is the JSON path of the moment the row counts for, `fields` the values a report can group or filter by.
export const reportDatasets = {
  admissions: { label: 'Hospital admissions', table: 'encounters', time: '$.start', where: { type: 'Inpatient' }, fields: { status: 'Status', location: 'Location' } },
  outpatient: { label: 'Outpatient visits', table: 'encounters', time: '$.start', where: { type: 'Outpatient' }, fields: { status: 'Status', location: 'Location' } },
  emergency: { label: 'Emergency visits', table: 'encounters', time: '$.start', where: { type: 'Emergency' }, fields: { status: 'Status', location: 'Location' } },
  discharges: { label: 'Discharges', table: 'encounters', time: '$.end', where: { status: 'Completed', type: 'Inpatient' }, fields: { dischargeDestination: 'Discharge destination', location: 'Location' } },
  notes: { label: 'Documentation entries', table: 'notes', time: '$.time', fields: { kind: 'Documentation type', author: 'Author', status: 'Status' } },
  labOrders: { label: 'Lab orders', table: 'orders', time: '$.createdAt', fields: { priority: 'Priority', status: 'Status' } },
  labResults: { label: 'Lab results released', table: 'lab_results', time: '$.releasedAt', fields: { label: 'Test', releasedBy: 'Released by' } },
  prescriptions: { label: 'Prescriptions', table: 'medications', time: '$.start', fields: { name: 'Medicine', route: 'Route', status: 'Status' } },
  diagnoses: { label: 'Diagnoses recorded', table: 'diagnoses', time: '$.time', fields: { code: 'ICD-10 code', kind: 'Diagnosis kind', certainty: 'Certainty' } },
  observations: { label: 'Observation sets', table: 'vitals', time: '$.recordedAt', fields: { by: 'Recorded by', status: 'Status' } },
  operations: { label: 'Surgery requests', table: 'operations', time: '$.requestedAt', fields: { status: 'Status', priority: 'Priority' } },
  imaging: { label: 'Imaging orders', table: 'imaging_orders', time: '$.createdAt', fields: { modality: 'Modality', priority: 'Priority', status: 'Status' } },
  // Counted from the expected departure; `days` adds the Delay days measure (kept on the row when the barrier closes).
  dischargeDelays: { label: 'Discharge delays', table: 'care_transitions', time: '$.delayedSince', where: { kind: 'Discharge delay' }, fields: { delayReason: 'Discharge delay category', ward: 'Ward', status: 'Status' }, days: true },
};
export const reportGroupings = { none: 'No grouping', day: 'Day', month: 'Month', year: 'Year' };
export const reportMeasures = { count: 'Number of entries', patients: 'Number of patients', days: 'Delay days' };
// Parameters of the daily, monthly and yearly evaluations; at most ten are chosen per evaluation.
export const evaluationParameters = ['admissions', 'discharges', 'outpatient', 'emergency', 'notes', 'labOrders', 'labResults', 'prescriptions', 'diagnoses', 'operations', 'imaging', 'observations'];
export const defaultEvaluation = evaluationParameters.slice(0, 10);
export const evaluationPeriods = { day: 'Daily', month: 'Monthly', year: 'Yearly' };

// Returns the reason a report definition is refused, or null when it is valid.
export function reportSpecError(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return 'Send a report definition.';
  if (Object.keys(spec).some(key => !['dataset', 'from', 'to', 'groupBy', 'measure', 'filterField', 'filterValue'].includes(key))) return 'The report definition contains an unsupported field.';
  const dataset = reportDatasets[spec.dataset];
  if (!dataset) return 'Choose a known dataset.';
  if (!validDate(spec.from) || !validDate(spec.to)) return 'Enter the period as two dates.';
  if (spec.from > spec.to) return 'The period cannot end before it starts.';
  if (Date.parse(spec.to) - Date.parse(spec.from) > 40 * 366 * 864e5) return 'Choose a period of at most 40 years.';
  if (!Object.hasOwn(reportGroupings, spec.groupBy) && !Object.hasOwn(dataset.fields, spec.groupBy)) return 'Choose a known grouping.';
  if (!Object.hasOwn(reportMeasures, spec.measure)) return 'Choose a known measure.';
  if (spec.measure === 'days' && !dataset.days) return 'Delay days are counted only for discharge delays.';
  if (spec.filterField != null && spec.filterField !== '' && !Object.hasOwn(dataset.fields, spec.filterField)) return 'Choose a known filter field.';
  if (spec.filterValue != null && (typeof spec.filterValue !== 'string' || spec.filterValue.length > 80)) return 'The filter value must contain at most 80 characters.';
  return null;
}

// --- Reports view (browser only) ---
let app, view = { tab: 'evaluation', period: 'day', date: null, parameters: defaultEvaluation, result: null, loading: false, error: null, spec: null, saved: null, search: { query: '', result: null } };
const today = () => app.demoDate();
const defaultSpec = () => ({ dataset: 'admissions', from: `${today().slice(0, 4)}-01-01`, to: today(), groupBy: 'month', measure: 'count', filterField: '', filterValue: '' });
export const canAuthorReports = user => user?.admin === true || ['doctor'].includes(user?.role);
export const canSearchRecords = user => user?.admin === true || ['doctor', 'resident'].includes(user?.role);
const groupLabel = (spec, key) => key === null ? t('All') : ['day', 'month', 'year'].includes(spec.groupBy) ? key : recordText(key);

const canViewCapacity = user => user?.admin || user?.headOf || allows(user, 'searchRecords');
export function installReports(context) {
  app = context;
  view.date = today();
  view.spec = defaultSpec();
  view.patientQuery = { from: today().slice(0, 7) + '-01', to: today(), diagnosis: '', mine: true, ward: '', aggregateOnly: false };
  const click = async event => {
    const target = event.target.closest('[data-rep-tab], [data-rep-run], [data-rep-save], [data-rep-open], [data-rep-delete], [data-rep-search], [data-rep-patient], [data-rep-query], [data-rep-export-query], [data-rep-export-csv]');
    if (!target) return;
    const { dataset } = target;
    if (dataset.repTab) { view.tab = dataset.repTab; view.result = null; view.error = null; if (view.tab === 'builder') loadSaved();
      if (view.tab === 'capacity' && canViewCapacity(app.state.currentUser)) return request(async () => { view.result = await app.api('reports/bed-capacity'); });
      return app.render(); }
    if (dataset.repRun !== undefined) return view.tab === 'evaluation' ? runEvaluation() : runReport();
    if (dataset.repSave !== undefined) return saveReport();
    if (dataset.repOpen) { const item = view.saved?.find(entry => entry.id === dataset.repOpen); if (item) { view.spec = { ...defaultSpec(), ...item.spec }; return runReport(); } }
    if (dataset.repDelete) return deleteReport(dataset.repDelete);
    if (dataset.repSearch !== undefined) return runSearch();
    if (dataset.repPatient) return app.openChart(dataset.repPatient);
    if (target.hasAttribute('data-rep-query')) return request(async () => { view.patientResult = await app.api('reports/patients', view.patientQuery); });
    if (target.hasAttribute('data-rep-export-query') && view.patientResult) return app.download(`patient-query-${view.patientResult.filters.from}.json`, JSON.stringify(view.patientResult, null, 2), 'application/json');
    if (target.hasAttribute('data-rep-export-csv') && view.patientResult) return app.download(`patient-query-${view.patientResult.filters.from}.csv`, patientQueryCsv(view.patientResult), 'text/csv;charset=utf-8');
  };
  app.root.addEventListener('click', click);
  app.root.addEventListener('change', event => {
    const { target } = event;
    if (target.id?.startsWith('rep-clinical-')) { view.patientQuery[target.id.slice('rep-clinical-'.length)] = target.type === 'checkbox' ? target.checked : inputValue(target).trim(); return; }
    if (target.id === 'rep-period') { view.period = target.value; view.result = null; app.render(); }
    else if (target.id === 'rep-date') { const value = inputValue(target); view.date = value ? value + (view.period === 'year' ? '-01-01' : view.period === 'month' ? '-01' : '') : ''; }
    else if (target.name === 'rep-parameter') view.parameters = [...app.root.querySelectorAll('[name="rep-parameter"]:checked')].map(input => input.value);
    else if (target.id?.startsWith('rep-spec-')) {
      const key = target.id.slice('rep-spec-'.length);
      view.spec[key] = inputValue(target);
      if (key === 'dataset') { view.spec.groupBy = 'month'; view.spec.filterField = ''; view.spec.filterValue = ''; if (!reportDatasets[target.value].days && view.spec.measure === 'days') view.spec.measure = 'count'; app.render(); }
      if (key === 'filterField') { view.spec.filterValue = ''; const input = app.root.querySelector('#rep-spec-filterValue'); input.value = ''; input.disabled = !target.value; }
    }
  });
  app.root.addEventListener('input', event => {
    if (event.target.id === 'rep-spec-filterValue') view.spec.filterValue = event.target.value;
    if (event.target.id === 'rep-search-query') view.search.query = event.target.value;
  });
  app.root.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target.id === 'rep-search-query') { event.preventDefault(); runSearch(); } });
}

async function request(work) {
  view.loading = true; view.error = null; app.render();
  try { await work(); }
  catch (error) { view.error = error.message; }
  view.loading = false; app.render();
}
const runEvaluation = () => request(async () => {
  if (!view.parameters.length || view.parameters.length > 10) throw new Error('Choose 1 to 10 parameters.');
  view.result = await app.api('reports/evaluation', { period: view.period, date: view.date, parameters: view.parameters });
});
const runReport = () => request(async () => { view.result = await app.api('reports/run', { spec: cleanSpec() }); });
const runSearch = () => request(async () => { view.search.result = await app.api('search?' + new URLSearchParams({ q: view.search.query })); });
async function loadSaved() {
  try { view.saved = (await app.api('reports/saved')).reports; } catch (error) { view.error = error.message; }
  app.render();
}
const cleanSpec = () => ({ ...view.spec, filterField: view.spec.filterField || null, filterValue: view.spec.filterField ? view.spec.filterValue : null });
function saveReport() {
  const name = app.root.querySelector('#rep-name')?.value || '';
  const shared = app.root.querySelector('#rep-shared')?.checked === true;
  return request(async () => { view.saved = (await app.api('reports/saved', { name, shared, spec: cleanSpec() })).reports; app.feedback('Report saved.'); });
}
const deleteReport = id => request(async () => { view.saved = (await app.api(`reports/saved/${encodeURIComponent(id)}/delete`, {})).reports; app.feedback('Report deleted.'); });

export function renderReports() {
  const user = app.state.currentUser;
  const tabs = [['evaluation', 'Evaluations'], ['builder', 'Report builder'], ...(canViewCapacity(user) ? [['capacity', 'Bed capacity']] : []), ...(canSearchRecords(user) ? [['patients', 'Clinical patient query'], ['search', 'Record search']] : [])];
  const controls = `<div class="segmented" aria-label="${h(t('Reports'))}">${tabs.map(([id, label]) => `<button data-rep-tab="${id}" aria-pressed="${view.tab === id}">${h(t(label))}</button>`).join('')}</div>`;
  const body = view.tab === 'capacity' && canViewCapacity(user) ? capacityReport(view.result?.history) : view.tab === 'builder' ? builder(user) : view.tab === 'patients' && canSearchRecords(user) ? patientQuery() : view.tab === 'search' && canSearchRecords(user) ? search() : evaluation();
  const error = view.error ? `<p class="dialog-error" role="alert">${h(t(view.error))}</p>` : '';
  return app.heading('Reports', view.tab === 'patients' ? 'Clinical queries include only charts accessible in this session.' : 'Counts from the live database. Reports show no patient details.', controls) + error + body;
}

// One row per discharge, headers in the reader's language; dates stay ISO so spreadsheets sort them.
export const patientQueryCsv = result => csvText([['Patient ID', 'Patient', 'Discharge time', 'Confirmed diagnoses', 'Length of stay (days)', 'Readmission within 30 days'].map(label => t(label)),
  ...result.rows.map(row => [row.patientId, row.name, row.discharge, row.diagnoses.join('; '), row.lengthDays, t(row.readmittedWithin30Days ? 'Yes' : 'No')])]);

function patientQuery() {
  const query = view.patientQuery, result = view.patientResult;
  const input = (key, label, type = 'text') => `<label class="field">${h(t(label))}<input id="rep-clinical-${key}" type="${type}" value="${h(query[key])}" maxlength="80"/></label>`;
  const check = (key, label) => `<label class="check-row"><input id="rep-clinical-${key}" type="checkbox" ${query[key] ? 'checked' : ''}/><span>${h(t(label))}</span></label>`;
  const form = `<section class="panel"><div class="panel-body stack"><p class="small muted">${h(t('Diagnosis filters use confirmed diagnoses on the discharged encounter.'))} ${h(t('My patients filters by the clinician who recorded the discharge.'))}</p><div class="row wrap">${input('from', 'From', 'date')}${input('to', 'To', 'date')}${input('diagnosis', 'ICD-10 code or prefix')}${input('ward', 'Ward')}${check('mine', 'My patients')}${check('aggregateOnly', 'Aggregate only (no patient rows)')}</div><div class="row wrap"><button class="primary-button" data-rep-query ${view.loading ? 'disabled' : ''}>${h(t('Run report'))}</button>${result ? `<button class="secondary-button" data-rep-export-query>${h(t('Export JSON'))}</button>${result.filters.aggregateOnly ? '' : `<button class="secondary-button" data-rep-export-csv>${h(t('Export CSV'))}</button>`}` : ''}</div></div></section>`;
  if (!result) return form;
  const summary = `<section class="panel"><div class="panel-body"><dl class="source-details">${[['Discharges', result.summary.discharges], ['Patients', result.summary.patients], ['Mean length of stay (days)', result.summary.averageLengthDays ?? '—'], ['Readmissions within 30 days', result.summary.readmissionsWithin30Days], ...(result.summary.occupancy ? [['Bed occupancy (%)', result.summary.occupancy.percent ?? '—'], ['Occupied bed days', result.summary.occupancy.occupiedBedDays], ['Available bed days', result.summary.occupancy.availableBedDays]] : [])].map(([label, value]) => `<dt>${h(t(label))}</dt><dd>${h(value)}</dd>`).join('')}</dl></div></section>`;
  const occupancyNote = `<p class="small muted">${h(t('Occupancy uses readable admissions, recorded transfers and bed closures up to the calculation time. Clear My patients and diagnosis to include it.'))}</p>`;
  if (result.filters.aggregateOnly) return form + summary + occupancyNote + `<p class="small muted">${h(t('Aggregate view contains no patient-level data.'))}</p>`;
  const rows = result.rows.map(row => `<tr><td><button class="source-link" data-rep-patient="${h(row.patientId)}">${h(row.name)}</button></td><td>${h(app.stamp(row.discharge))}</td><td>${h(row.diagnoses.join(', '))}</td><td>${row.lengthDays}</td><td>${h(t(row.readmittedWithin30Days ? 'Yes' : 'No'))}</td></tr>`).join('');
  return form + summary + occupancyNote + (rows ? `<section class="panel table-scroll"><table><thead><tr>${['Patient', 'Discharge time', 'Confirmed diagnoses', 'Length of stay (days)', 'Readmission within 30 days'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></section>` : `<p class="empty">${h(t('No entries in this period.'))}</p>`);
}

function evaluation() {
  const inputType = { day: 'date', month: 'month', year: 'number' }[view.period];
  const value = view.period === 'day' ? view.date : view.period === 'month' ? view.date.slice(0, 7) : view.date.slice(0, 4);
  const parameters = evaluationParameters.map(id => `<label class="check-row"><input type="checkbox" name="rep-parameter" value="${id}" ${view.parameters.includes(id) ? 'checked' : ''}/><span>${h(t(reportDatasets[id].label))}</span></label>`).join('');
  const form = `<section class="panel"><div class="panel-body stack">
    <div class="row wrap"><label class="field">${h(t('Evaluation'))}<span class="select-wrap"><select id="rep-period">${selectOptions(Object.entries(evaluationPeriods).map(([id, label]) => [id, t(label)]), view.period)}</select></span></label>
    <label class="field">${h(t('Period'))}<input id="rep-date" type="${inputType}" value="${h(value)}" ${inputType === 'number' ? 'min="1990" max="2100"' : ''} data-rep-kind="${view.period}"/></label></div>
    <fieldset class="ops-checks"><legend>${h(t('Parameters (up to 10)'))}</legend>${parameters}</fieldset>
    <div><button class="primary-button" data-rep-run ${view.loading ? 'disabled' : ''}>${h(t(view.loading ? 'Running…' : 'Run evaluation'))}</button></div></div></section>`;
  const result = view.result?.parameters ? `<section class="panel"><div class="panel-header"><div><h2>${h(t('{period} evaluation · {label}', { period: t(evaluationPeriods[view.result.period]), label: view.result.label }))}</h2><p>${h(t('Calculated in {ms} ms.', { ms: view.result.ms }))}</p></div></div><div class="table-scroll"><table><thead><tr><th>${h(t('Parameter'))}</th><th>${h(t('Entries'))}</th><th>${h(t('Patients'))}</th><th>${h(t('Previous period'))}</th><th>${h(t('Change'))}</th></tr></thead><tbody>${view.result.parameters.map(item => `<tr><td>${h(t(reportDatasets[item.id].label))}</td><td>${item.count}</td><td>${item.patients}</td><td>${item.previous}</td><td>${item.count - item.previous > 0 ? '+' : ''}${item.count - item.previous}</td></tr>`).join('')}</tbody></table></div>${breakdown(view.result)}</section>` : '';
  return form + result;
}
function breakdown(result) {
  if (!result.series?.length) return '';
  const max = Math.max(1, ...result.series.flatMap(row => row.values));
  return `<div class="table-scroll"><table class="ops-series"><thead><tr><th>${h(t(result.period === 'year' ? 'Month' : result.period === 'month' ? 'Day' : 'Hour'))}</th>${result.parameters.map(item => `<th>${h(t(reportDatasets[item.id].label))}</th>`).join('')}</tr></thead><tbody>${result.series.map(row => `<tr><td>${h(row.key)}</td>${row.values.map(value => `<td><svg aria-hidden="true" class="ops-bar" width="${(60 * value / max).toFixed(2)}" height="8"></svg>${value}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function builder(user) {
  const spec = view.spec, dataset = reportDatasets[spec.dataset];
  const fields = Object.entries(dataset.fields).map(([id, label]) => [id, t(label)]);
  const form = `<section class="panel"><div class="panel-header"><div><h2>${h(t('Report definition'))}</h2></div></div><div class="panel-body stack">
    <div class="row wrap"><label class="field">${h(t('Data'))}<span class="select-wrap"><select id="rep-spec-dataset">${selectOptions(Object.entries(reportDatasets).map(([id, item]) => [id, t(item.label)]), spec.dataset)}</select></span></label>
    <label class="field">${h(t('From'))}<input id="rep-spec-from" type="date" value="${h(spec.from)}"/></label>
    <label class="field">${h(t('To'))}<input id="rep-spec-to" type="date" value="${h(spec.to)}"/></label></div>
    <div class="row wrap"><label class="field">${h(t('Group by'))}<span class="select-wrap"><select data-searchable id="rep-spec-groupBy">${selectOptions([...Object.entries(reportGroupings).map(([id, label]) => [id, t(label)]), ...fields], spec.groupBy)}</select></span></label>
    <label class="field">${h(t('Measure'))}<span class="select-wrap"><select id="rep-spec-measure">${selectOptions(Object.entries(reportMeasures).filter(([id]) => id !== 'days' || dataset.days).map(([id, label]) => [id, t(label)]), spec.measure)}</select></span></label>
    <label class="field">${h(t('Filter'))}<span class="select-wrap"><select data-searchable id="rep-spec-filterField">${selectOptions([['', t('No filter')], ...fields], spec.filterField || '')}</select></span></label>
    <label class="field">${h(t('Value'))}<input id="rep-spec-filterValue" maxlength="80" value="${h(spec.filterValue || '')}" ${spec.filterField ? '' : 'disabled'}/></label></div>
    <div class="row wrap"><button class="primary-button" data-rep-run ${view.loading ? 'disabled' : ''}>${h(t(view.loading ? 'Running…' : 'Run report'))}</button></div>
    ${canAuthorReports(user) ? `<div class="row wrap ops-save"><label class="field">${h(t('Report name'))}<input id="rep-name" maxlength="60"/></label><label class="check-row"><input type="checkbox" id="rep-shared"/><span>${h(t('Share with all staff'))}</span></label><button class="secondary-button" data-rep-save>${h(t('Save report'))}</button></div>` : `<p class="small muted">${h(t('Doctors and administrators can save reports.'))}</p>`}
  </div></section>`;
  const saved = view.saved?.length ? `<section class="panel"><div class="panel-header"><h2>${h(t('Saved reports'))}</h2></div><ul class="ops-list">${view.saved.map(item => `<li><button class="text-button" data-rep-open="${h(item.id)}">${h(item.name)}</button><span class="small muted">${h(t(reportDatasets[item.spec.dataset]?.label || ''))} · ${h(item.ownerName)}${item.shared ? ' · ' + h(t('Shared')) : ''}</span>${item.canDelete ? `<button class="text-button" data-rep-delete="${h(item.id)}">${h(t('Delete'))}</button>` : ''}</li>`).join('')}</ul></section>` : '';
  const result = view.result?.rows ? `<section class="panel"><div class="panel-header"><div><h2>${h(t(reportDatasets[view.result.spec.dataset].label))} · ${h(t(reportMeasures[view.result.spec.measure]))}</h2><p>${h(t('{from} to {to} · calculated in {ms} ms.', { from: view.result.spec.from, to: view.result.spec.to, ms: view.result.ms }))}</p></div></div>${view.result.rows.length ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Group'))}</th><th>${h(t('Value'))}</th></tr></thead><tbody>${view.result.rows.map(row => `<tr><td>${h(groupLabel(view.result.spec, row.key))}</td><td>${row.value}</td></tr>`).join('')}</tbody><tfoot><tr><th>${h(t('Total'))}</th><th>${view.result.total}</th></tr></tfoot></table></div>` : `<p class="empty">${h(t('No entries in this period.'))}</p>`}</section>` : '';
  return form + result + saved;
}

function search() {
  const result = view.search.result;
  const rows = result?.results.map(item => `<li><button class="text-button" data-rep-patient="${h(item.patientId)}">${h(item.patientName)}</button> <span class="small muted">${h(item.title)} · ${h(app.stamp(item.time))}</span><p class="small ops-snippet" translate="no">${h(item.snippet).replace(/\[\[/g, '<mark>').replace(/\]\]/g, '</mark>')}</p></li>`).join('');
  return `<section class="panel"><div class="panel-header"><div><h2>${h(t('Search all records'))}</h2><p>${h(t('Free-text search in documentation entries of every patient. Each search is recorded in the audit log, and opening a chart asks for the reason for access.'))}</p></div></div><div class="panel-body row wrap"><label class="field">${h(t('Search words'))}<input id="rep-search-query" type="search" maxlength="100" placeholder="${h(t('Search all records'))}" value="${h(view.search.query)}"/></label><button class="primary-button" data-rep-search ${view.loading ? 'disabled' : ''}>${h(t('Search'))}</button></div>
    ${result ? `<p class="patient-list-note">${h(t('{count} entries found in {ms} ms.', { count: result.total, ms: result.ms }))}</p>${rows ? `<ul class="ops-list">${rows}</ul>` : `<p class="empty">${h(t('No entries match these words.'))}</p>`}` : ''}</section>`;
}
