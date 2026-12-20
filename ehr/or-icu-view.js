// W10 browser views: Operating rooms and the patient's intensive care monitoring tab.
// installOrIcu receives the app helpers once; renderTheatre and renderIcu return the views for app.js to place.
import { t, recordText, getLanguage } from './i18n.js';
import { getDemoNow, tallinnDate, tallinnMinute, tallinnTimeToISO, addDays, earlyWarningScore, newsApplies, vitalSummary, today, emptyListText } from './model.js';
import { emptyAllergyLabel, realAllergies } from './patient-case.js';
import { dateInputPattern } from './date-input.js';
import { weekdayOf } from './outpatient.js';
import { bedPlacementProblem } from './beds.js';
import { staff, careTeamFor, defaultNurse } from './care-teams.js';
import { isNurse } from './permissions.js';
import { canAdmit, activeEncounter, encounterRows } from './adt.js';
import { encounterDiagnoses, sideSuffix } from './diagnoses.js';
import { operationChoices } from './demo-catalogues.js';
import { procedureLabel } from './procedure-codes.js';
import { icd10Name, searchIcd10 } from './icd10.js';
import { fluidPanel, dictationButton } from './nursing-view.js';
import { respiratoryHistory } from './specialties-view.js';
import {
  listOf, premedicationAllergies, priorities, urgencies, caesareanUrgencies, isCaesarean, timestampEvents, phaseLabels, phaseOf, eventTime, endOf, draftRequest, draftPlan, operationConflicts, unmetPreconditions, recoveryBeds, returnCases,
  canRequestSurgery, needsAnaesthetist, isAnaesthetist, canManageTheatres, canDocumentTheatre, asaClasses, mallampati, draftAssessment, assessmentPrefill, criticalHistory, previousAnaesthesia,
  deviceParameters, recoveryParameters, sampleSource, drugUnits, currentForm, drugTotals, anaesthesiaMissing, intervals, draftMaterial, searchImplants, theatreStatistics, materialUse,
  fieldsFor, tissItems, tissClass, checkTiss, activityCategories, commonActivities, checkActivity, isIntensiveCare, monitorDevices, endoscopyCases, lowStock, countPhases, countItems, countDiscrepancies,
  independentActions, surgeonNotes, openStatuses, closedAdmission, bookingOnly, documentable, completionMissing, openDuplicates, mouthOpenings, neckMovements, readiness, readinessGaps, canPerformOutside, openProcedureCases, latestLabs, lastAntimicrobial, consentGivers, consentMethods, consentItems, onCallAnaesthetists,
} from './or-icu.js';
import { catalogueSection } from './admin-view.js';
import { upgradeSearchSelects } from './search-select.js';
import { upgradeRichTextEditors } from './rich-text-editor.js';
import { patientPicker } from './patient-search.js';
import { staffPicker, staffPickerValues } from './staff-search.js';
import { calendarNavigation, handleCalendarNavigation } from './scheduling.js';
import { addButton, viewTabs, richText, h, r, field, scanField, select, selectOptions, searchableSelect, footer, errorBox, showError, icon, value, input, decimal, decimalText, decimalInput, resultNumber } from './views.js';

let app = null;
const data = () => app.state.orIcu || { config: { versions: {}, theatres: [], equipment: [], services: [], materials: [], preparation: [], premedication: [], anaesthesiaForms: [], checklists: [], fields: [], workflow: [], criticalEvents: [], codes: [] }, operations: [], icu: [] };
const config = () => data().config;
const people = () => app.state.demoUsers?.length ? app.state.demoUsers : staff;
const user = () => app.state.currentUser;
const nameOf = id => people().find(person => person.id === id)?.name || '–';
const nurseOf = op => op.nurseId ? nameOf(op.nurseId) : op.nurseName || '–';
const recordOf = id => app.records().find(item => item.patient.id === id);
const opById = id => data().operations.find(item => item.id === id);
const roomOf = id => config().theatres.find(item => item.id === id);
const noonOf = date => date + 'T12:00:00Z';
const translated = item => t(item.text, Object.fromEntries(Object.entries(item.params || {}).map(([key, entry]) => [key, recordText(entry)])));
const minutes = value => value === null ? '–' : h(t('{minutes} min', { minutes: value }));
const patientLine = record => record ? `${h(record.patient.name)} · ${h(t('{age} years · {sex}', { age: record.patient.age, sex: recordText(record.patient.sex) }))}` : '';
// SIM13 2C3: the request's own diagnosis first, also when it is not yet on the encounter.
const diagnosisText = (record, op) => [...(op.diagnosisCode ? [{ code: op.diagnosisCode }] : []), ...encounterDiagnoses(record, op.encounterId).filter(item => item.code !== op.diagnosisCode)].map(item => `${h(item.code)} ${h(icd10Name(item.code, getLanguage()))}${h(sideSuffix(item))}`).join('; ');
const allergyText = ({ patient }) => realAllergies(patient).map(r).join(', ') || (patient.allergies?.includes(emptyListText.allergies)
  ? h(t(emptyListText.allergies)) : `<span class="badge amber">${h(t(emptyAllergyLabel(patient)))}</span>`);
const conflictsOf = op => operationConflicts(op, { operations: data().operations, outpatient: app.state.outpatient, config: config(), people: people() });
const phaseBadge = op => {
  const phase = phaseOf(op);
  const label = phase === 'planned' && op.status === 'Scheduled' && op.confirmation ? 'Booking confirmed' : phaseLabels[phase];
  return `<span class="badge or-phase-${phase}">${h(t(label))}</span>`;
};

// ---- Configured extra fields ----
function extraFields(form, values = {}, serviceId = null) {
  return fieldsFor(config(), form, serviceId).map(item => {
    const id = `oc-field-${item.id}`, current = values[item.id] ?? '';
    if (item.type === 'Date and time') return app.timeField(id, item.label, current);
    const control = item.type === 'Yes/No' ? select(id, item.label, [['', '–'], ['Yes', h(t('Yes'))], ['No', h(t('No'))]], current)
      : item.type === 'Choice' ? select(id, item.label, [['', '–'], ...listOf(item.choices).map(choice => [choice, r(choice)])], current)
      : item.type === 'Number' ? input(id, item.label, typeof current === 'number' ? decimalText(current) : current, decimalInput)
      : input(id, item.label, current, 'maxlength="200"');
    return `<label class="field">${r(item.label)}${control}</label>`;
  }).join('');
}
function readFields(form, serviceId = null) {
  return Object.fromEntries(fieldsFor(config(), form, serviceId).map(item => {
    const text = item.type === 'Date and time' ? app.readInputTime(`#oc-field-${item.id}`) : value(`oc-field-${item.id}`);
    return [item.id, text === '' ? '' : item.type === 'Number' ? decimal(text) : text];
  }).filter(([, entry]) => entry !== ''));
}
const fieldValues = (values = {}) => Object.entries(values).map(([id, entry]) => { const type = config().fields.find(item => item.id === id)?.type; return `${r(config().fields.find(item => item.id === id)?.label || id)}: ${type === 'Date and time' ? app.stamp(entry) : type === 'Yes/No' ? h(t(entry)) : type === 'Choice' ? r(entry) : h(entry)}`; }).join(' · ');

// ---- SVG charts ----
const chartColors = { hr: 'var(--chart-red)', sbp: 'var(--chart-blue)', dbp: 'var(--chart-sky)', spo2: 'var(--chart-teal)', etco2: 'var(--chart-purple)', rr: 'var(--amber)', temp: 'var(--muted)' };
// Monitor values over time on one 0–200 scale: heart rate, blood pressure, SpO₂ and others in use.
function lineChart(samples, ids, from, to) {
  const start = Date.parse(from), span = Math.max(Date.parse(to) - start, 60000), x = time => 50 + (Date.parse(time) - start) / span * 930, y = value => 190 - Math.max(0, Math.min(200, value)) * 0.9;
  const shown = ids.filter(id => chartColors[id] && samples.some(item => typeof item.values[id] === 'number'));
  if (!shown.length) return '';
  const grid = [0, 50, 100, 150, 200].map(level => `<line x1="50" x2="980" y1="${y(level)}" y2="${y(level)}" class="or-grid"/><text x="44" y="${y(level) + 4}" text-anchor="end">${level}</text>`).join('');
  const lines = shown.map(id => `<polyline fill="none" stroke="${chartColors[id]}" stroke-width="2" points="${samples.filter(item => typeof item.values[id] === 'number').map(item => `${x(item.time).toFixed(1)},${y(item.values[id]).toFixed(1)}`).join(' ')}"/>`).join('');
  const legend = shown.map((id, index) => `<text x="${60 + index * 120}" y="14" fill="${chartColors[id]}">${h(t(deviceParameters.find(item => item.id === id)?.label || id))}</text>`).join('');
  return `<svg class="or-chart" viewBox="0 0 1000 200" role="img" aria-label="${h(t('Monitor values over time'))}">${grid}${lines}${legend}<text x="50" y="199">${app.time(from)}</text><text x="980" y="199" text-anchor="end">${app.time(to)}</text></svg>`;
}
// Markers on a time axis, one row per group.
function timeline(rows, from, to) {
  const start = Date.parse(from), span = Math.max(Date.parse(to) - start, 60000), x = time => 160 + (Date.parse(time) - start) / span * 820, height = rows.length * 34 + 24;
  const hours = []; for (let at = Math.ceil(start / 3600000) * 3600000; at <= Date.parse(to); at += 3600000 * Math.max(1, Math.round(span / 3600000 / 12))) hours.push(at);
  const axis = hours.map(at => `<line x1="${x(new Date(at).toISOString())}" x2="${x(new Date(at).toISOString())}" y1="0" y2="${height - 18}" class="or-grid"/><text x="${x(new Date(at).toISOString())}" y="${height - 4}" text-anchor="middle">${app.time(new Date(at).toISOString())}</text>`).join('');
  const body = rows.map((row, index) => `<text x="4" y="${index * 34 + 21}">${h(row.label)}</text>${row.items.map(item => `<g class="or-marker ${row.className || ''}"><circle cx="${x(item.time)}" cy="${index * 34 + 17}" r="6"/><title>${h(app.time(item.time))} · ${h(item.label)}</title></g>`).join('')}`).join('');
  return `<svg class="or-timeline" viewBox="0 0 1000 ${height}" role="img" aria-label="${h(t('Timeline'))}">${axis}${body}</svg>`;
}

// ---- Operating rooms view ----
const view = () => { app.state.theatre ||= { tab: 'day', date: today(), mode: 'graphic', query: '' }; return app.state.theatre; };
const dayOps = date => data().operations.filter(op => op.start && tallinnDate(op.start) === date).toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
function gantt(date) {
  const ops = dayOps(date), rooms = config().theatres.filter(room => room.weekdays.split(',').map(Number).includes(weekdayOf(date)) || ops.some(op => op.theatreId === room.id));
  const hour = clock => Date.parse(tallinnTimeToISO(`${date}T${clock}`));
  const first = Math.min(hour('07:00'), ...ops.map(op => Date.parse(op.start))), last = Math.max(hour('19:00'), ...ops.map(op => Date.parse(endOf(op, true))));
  const x = at => 170 + (at - first) / (last - first) * 810, height = rooms.length * 44 + 30;
  const grid = []; for (let at = Math.ceil(first / 3600000) * 3600000; at <= last; at += 3600000) grid.push(`<line x1="${x(at)}" x2="${x(at)}" y1="0" y2="${height - 20}" class="or-grid"/><text x="${x(at)}" y="${height - 5}" text-anchor="middle">${app.time(new Date(at).toISOString())}</text>`);
  const rows = rooms.map((room, index) => {
    const top = index * 44 + 6, from = Math.max(hour(room.from), first), session = room.weekdays.split(',').map(Number).includes(weekdayOf(date)) ? `<rect x="${x(from)}" y="${top}" width="${x(Math.min(hour(room.to), last)) - x(from)}" height="34" class="or-session"/>` : '';
    const bars = ops.filter(op => op.theatreId === room.id).map(op => {
      const start = x(Date.parse(op.start)), width = Math.max(4, x(Date.parse(endOf(op))) - start), cleaning = x(Date.parse(endOf(op, true))) - start - width, record = recordOf(op.patientId);
      return `<g class="or-bar or-phase-${phaseOf(op)}${conflictsOf(op).length ? ' or-conflict' : ''}"><rect x="${start}" y="${top}" width="${width}" height="34" rx="5"/><rect x="${start + width}" y="${top + 26}" width="${Math.max(0, cleaning)}" height="8" class="or-cleaning"/><svg aria-hidden="true" x="${start}" y="${top}" width="${width}" height="34"><text x="6" y="14" class="or-bar-name">${h(record?.patient.name || '')}</text><text x="6" y="27" class="or-bar-label">${r(op.label)}${op.assessment?.recommendations || op.planChanges?.length ? ' ⓘ' : ''}</text></svg><g data-or-case="${h(op.id)}" tabindex="0" role="button" aria-label="${h(t('Open {label} for {name}', { label: recordText(op.label), name: record?.patient.name || '' }))}"><title>${h([op.assessment?.recommendations, op.planChanges?.at(-1)?.reason].filter(Boolean).join(' · '))}</title><rect x="${start}" y="${top}" width="${width + Math.max(0, cleaning)}" height="34" fill="transparent"/></g></g>`;
    }).join('');
    return `<text x="4" y="${top + 21}">${r(room.label)}</text>${session}${bars}`;
  }).join('');
  const now = date === today() ? `<line x1="${x(Date.parse(getDemoNow()))}" x2="${x(Date.parse(getDemoNow()))}" y1="0" y2="${height - 20}" class="or-now" pointer-events="none"/>` : '';
  return `<svg class="or-gantt" viewBox="0 0 1000 ${height}" role="group" aria-label="${h(t('Operation plan by room'))}">${grid.join('')}${rows}${now}</svg>`;
}
// The released pathology response of a surgical specimen, next to the specimen.
const specimenReport = item => { const result = (app.state.labResults || []).find(row => row.orderId === item.orderId && row.status === 'Released'); return result ? `<p class="small"><strong>${h(t('Released'))}</strong> · ${h(result.report?.conclusion || '')} · ${h(result.releasedBy || '')}</p>` : ''; };
// The anaesthetist's note and the last postponement reason, shown on every plan row and in the case.
function planNotes(op) {
  const moved = op.planChanges?.at(-1);
  return `${op.assessment?.recommendations ? `<p class="small">${h(t('Anaesthesia recommendations'))}: ${h(op.assessment.recommendations)}</p>` : ''}${moved ? `<p class="small or-warning">${h(t('Moved'))} ${moved.from ? app.stamp(moved.from) : app.date(noonOf(op.desiredDate))} → ${app.stamp(moved.to)}: ${h(moved.reason)} · ${h(moved.by)}${moved.priorChecks ? ' · ' + h(t('Repeat bedside checks for the new operating day.')) : ''}</p>` : ''}`;
}
function planTable(ops) {
  if (!ops.length) return `<p class="empty">${h(t('No operations are visible for this day.'))}</p>`;
  return `<div class="table-scroll"><table><thead><tr>${['Time', 'Room', 'Patient', 'Diagnoses', 'Operation', 'Allergies and isolation', 'Surgeon', 'Phase', ''].map(label => `<th>${label ? h(t(label)) : ''}</th>`).join('')}</tr></thead><tbody>${ops.map(op => {
    const record = recordOf(op.patientId), conflicts = conflictsOf(op);
    return `<tr><td>${app.time(op.start)}–${app.time(endOf(op))}</td><td>${r(roomOf(op.theatreId)?.label || op.theatreId)}</td><td>${record ? `<button class="source-link" data-patient="${h(op.patientId)}">${h(record.patient.name)}</button><p class="small muted">${h(t('{age} years · {sex}', { age: record.patient.age, sex: recordText(record.patient.sex) }))}</p>` : ''}</td><td class="small">${record ? diagnosisText(record, op) : ''}</td><td><button class="source-link" data-or-case="${h(op.id)}">${r(op.label)}</button>${op.priority === 'Emergency' ? ` <span class="badge news-high">${h(t('Emergency'))}</span>` : ''}${Object.keys(op.fields).length ? `<p class="small muted">${fieldValues(op.fields)}</p>` : ''}${planNotes(op)}</td><td class="small">${record ? allergyText(record) : ''}${op.isolation ? ` <span class="badge amber">${h(t('Contact isolation'))}</span>` : ''}</td><td>${h(nameOf(op.surgeonId))}</td><td>${phaseBadge(op)}${(op.status === 'Scheduled' && op.confirmation) || recordText(phaseLabels[phaseOf(op)]) === recordText(op.status) ? '' : ` <span class="small muted">${r(op.status)}</span>`}${conflicts.length ? `<p class="small or-warning">${h(t('{count} resource conflicts', { count: conflicts.length }))}</p>` : ''}</td><td><button class="text-button" data-or-case="${h(op.id)}">${h(t('Open case'))}</button></td></tr>`;
  }).join('')}</tbody></table></div>`;
}
function waitingList() {
  const ops = data().operations.filter(op => ['Requested', 'Approved'].includes(op.status)).toSorted((a, b) => (b.priority === 'Emergency') - (a.priority === 'Emergency') || a.desiredDate.localeCompare(b.desiredDate));
  if (!ops.length) return `<p class="empty">${h(t('No operations are waiting in the charts you can access.'))}</p>`;
  return `<div class="table-scroll"><table><thead><tr>${['Priority', 'Patient', 'Operation', 'Desired date', 'Surgeon', 'Status', 'Before the plan', ''].map(label => `<th>${label ? h(t(label)) : ''}</th>`).join('')}</tr></thead><tbody>${ops.map(op => {
    const record = recordOf(op.patientId), unmet = unmetPreconditions(op, config()), conflicts = conflictsOf(op);
    return `<tr><td>${op.priority === 'Emergency' ? `<span class="badge news-high">${h(t('Emergency'))}</span> <span class="small">${r(op.urgency)}</span>` : `${h(t('Elective'))}${op.urgency ? ` <span class="small">${r(op.urgency)}</span>` : ''}`}</td><td>${record ? patientLine(record) : h(op.patientId)}</td><td>${r(op.label)}<p class="small muted">${r(op.category)} · ${minutes(op.minutes)}</p>${planNotes(op)}</td><td>${app.date(noonOf(op.desiredDate), { year: 'numeric' })}${op.desiredTime ? ` ${h(op.desiredTime)}` : ''}${op.start ? `<p class="small">${h(t('Planned {time}', { time: app.stamp(op.start) }))}</p>` : ''}</td><td>${h(nameOf(op.surgeonId))}</td><td>${r(op.status)}</td><td class="small">${[...unmet.map(item => r(item)), ...readinessGaps(op).filter(item => !unmet.includes(item)).map(item => `<span class="or-warning">${h(t(item))}</span>`), ...conflicts.map(item => `<span class="or-warning">${h(translated(item))}</span>`)].join('<br>') || h(t('Ready to confirm'))}</td><td><button class="text-button" data-or-case="${h(op.id)}">${h(t('Open case'))}</button></td></tr>`;
  }).join('')}</tbody></table></div>`;
}
function statistics(date) {
  const from = addDays(date, 1 - weekdayOf(date)), rows = theatreStatistics([...data().operations, ...endoscopyCases(app.state.serviceOrders, app.state.orderConfig?.services)], config(), from, 7), materials = materialUse(data().operations, from, 7);
  const hours = value => h(t('{hours} h', { hours: decimalText(Math.round(value / 6) / 10) }));
  const equipmentLabel = label => config().equipment.find(item => item.id === label)?.label || label;
  return `<div class="panel-body stack"><p class="small muted">${h(t('Week from {date}. Open time comes from the room hours; used time from the in-room and out-of-room timestamps.', { date: app.date(noonOf(from), { year: 'numeric' }) }))}</p>
    <div class="table-scroll"><table><thead><tr>${['Room', 'Open', 'Planned', 'Used', 'Use', 'Operations', 'Emergency', 'Cancelled', 'Average surgery time'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr><td>${r(row.theatre.label)}</td><td>${hours(row.open)}</td><td>${hours(row.planned)}</td><td>${hours(row.used)}</td><td>${row.open ? Math.round(row.planned / row.open * 100) + ' %' : '–'}</td><td>${row.count}</td><td>${row.emergency}</td><td>${row.cancelled}</td><td>${minutes(row.averageSurgery)}</td></tr>`).join('')}</tbody></table></div>
    <h3>${h(t('Cancellation reasons'))}</h3>${Object.entries(Object.groupBy(rows.flatMap(row => row.cancellationReasons || []), item => item.category)).map(([category, items]) => `<p class="small"><strong>${r(category)}: ${items.length}</strong> · ${items.map(item => `${r(item.label)} (${r(item.reason)})`).join('; ')}</p>`).join('') || `<p class="small muted">${h(t('None recorded.'))}</p>`}<h3>${h(t('Used materials and additional tools'))}</h3>${materials.length ? `<div class="table-scroll"><table><thead><tr>${['Item', 'Type', 'Quantity', 'Operations'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${materials.map(row => `<tr><td>${r(equipmentLabel(row.label))}</td><td>${r(row.kind)}</td><td>${row.quantity}</td><td>${row.operations}</td></tr>`).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No materials recorded in this week.'))}</p>`}</div>`;
}
function implants() {
  const settings = view(), found = searchImplants(data().operations, app.records(), settings.query);
  return `<div class="panel-body stack"><label class="field">${h(t('Search implants by name, lot, serial number, patient or operation'))}<input id="or-implant-search" type="search" value="${h(settings.query)}" placeholder="${h(t('Search implants'))}" aria-label="${h(t('Search implants'))}" autocomplete="off"/></label>
    ${found.length ? `<div class="table-scroll"><table><thead><tr>${['Implant', 'Lot', 'Serial number', 'Patient', 'Operation', 'Date'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${found.map(item => `<tr><td>${r(item.label)}</td><td>${h(item.lot || '–')}</td><td>${h(item.serial || '–')}</td><td>${h(recordOf(item.patientId)?.patient.name || item.patientId)}</td><td><button class="text-button" data-or-case="${h(item.operationId)}">${r(item.operation)}</button></td><td>${item.date ? app.date(item.date, { year: 'numeric' }) : '–'}</td></tr>`).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No implants found.'))}</p>`}</div>`;
}
function catalogueList() {
  const manage = canManageTheatres(user());
  return `<div class="panel-body stack"><p class="small muted">${h(t(manage ? 'Catalogues drive the request form, planning, checklists and documentation. Changes apply to new entries.' : 'Only the operating room manager or an administrator can change the catalogues.'))}</p>${catalogueSection('Operating rooms', manage)}</div>`;
}
export function theatreActions() {
  return app?.state.role === 'clinician' && canRequestSurgery(user()) ? addButton('Register for surgery', 'data-or-request') : '';
}
const theatreViews = [['day', 'Day plan', 'calendar'], ['waiting', 'Waiting list', 'clock'], ['stats', 'Statistics', 'chart'], ['implants', 'Implants', 'idCard'], ['config', 'Catalogues', 'list']];
export const theatreTabs = () => viewTabs('or-tab', theatreViews, view().tab, 'Operating room views');
export function renderTheatre() {
  const settings = view();
  const dated = ['day', 'stats'].includes(settings.tab);
  const controls = dated ? `<div class="row wrap op-filters">${dated ? calendarNavigation({ prefix: 'theatre', date: settings.date, range: settings.tab === 'stats' ? 'week' : 'day', ranges: [], dateId: 'or-calendar-day', today: today() }) : ''}${settings.tab === 'day' ? `<div class="segmented" aria-label="${h(t('Plan display'))}">${[['graphic', 'Graphic'], ['table', 'Table']].map(([id, label]) => `<button data-or-mode="${id}" aria-pressed="${settings.mode === id}">${h(t(label))}</button>`).join('')}</div>` : ''}</div>` : '';
  const title = settings.tab === 'day' ? (settings.date === today() ? t('Today’s operation plan') : app.date(noonOf(settings.date), { weekday: 'long', year: 'numeric' })) : '';
  const legend = `<div class="row wrap or-legend">${Object.entries(phaseLabels).map(([id, label]) => `<span class="badge or-phase-${id}">${h(t(label))}</span>`).join('')}</div>`;
  // SIM14 2An1: an emergency without a room or time yet is on top of the day plan, so whoever confirms it finds it at once.
  const unplanned = data().operations.filter(op => op.priority === 'Emergency' && !op.start && ['Requested', 'Approved'].includes(op.status));
  const waiting = unplanned.length ? `<div class="or-alert" role="note"><strong>${h(t('Emergency operations without a room or time'))}</strong>${unplanned.map(op => `<p><button class="source-link" data-or-case="${h(op.id)}">${h(recordOf(op.patientId)?.patient.name || op.patientId)} · ${r(op.label)}</button> · ${r(op.urgency)} · ${h(t('Requested by {name} on {date}', { name: op.requestedBy, date: app.stamp(op.requestedAt) }))}</p>`).join('')}</div>` : '';
  const body = settings.tab === 'day' ? `<div class="panel-body">${waiting}${settings.mode === 'graphic' ? gantt(settings.date) + legend : ''}</div>${settings.mode === 'table' ? planTable(dayOps(settings.date)) : ''}`
    : settings.tab === 'waiting' ? waitingList() : settings.tab === 'stats' ? statistics(settings.date) : settings.tab === 'implants' ? implants() : catalogueList();
  return `<section class="panel">${title ? `<div class="panel-header wrap"><div><h2>${h(title)}</h2></div></div>` : ''}${controls ? `<div class="panel-body">${controls}</div>` : ''}${body}<p class="patient-list-note">${h(t('Only operations in charts you can access are shown.'))}</p></section>`;
}

// SIM13 3X14: open procedures outside the operating centre that the signed-in radiologist performs, or emergencies without an operator yet, on the radiology worklist.
export function interventionalCases() {
  const me = user()?.id, ops = data().operations.filter(op => op.category === 'Outside operating centre' && [...openStatuses, 'In progress'].includes(op.status) && (op.surgeonId === me || (!op.surgeonId && op.priority === 'Emergency')));
  return ops.length ? `<section class="panel"><div class="panel-header"><h2>${h(t('Procedures outside the operating centre'))}</h2></div><div class="work-task-list">${ops.map(op => `<article class="work-task"><div><strong>${r(op.label)}</strong>${op.priority === 'Emergency' ? ` <span class="badge news-high">${h(t('Emergency'))} · ${r(op.urgency)}</span>` : ''}<p>${h(recordOf(op.patientId)?.patient.name || op.patientId)} · ${op.start ? app.stamp(op.start) : h(t('Without a time'))} · ${r(op.status)}${op.surgeonId ? '' : ` · ${h(t('No operator yet'))}`}</p></div><div class="work-task-actions"><button class="secondary-button" data-patient="${h(op.patientId)}" data-or-case="${h(op.id)}">${h(t('Open case'))}</button></div></article>`).join('')}</div></section>` : '';
}

// SIM17 (owner): a signed procedure note offers to complete the patient's open procedure case outside the operating centre;
// a single open case is preselected. The server applies the case's own rights and completion rules.
export function procedureLinkField(patientId) {
  const cases = openProcedureCases(data().operations, patientId);
  if (!cases.length || user()?.supervised) return '';
  const consent = cases.some(op => readinessGaps(op, 'complete').length);
  return `${field('Complete procedure with this note', select('note-operation', 'Complete procedure with this note', [['', h(t('Do not link'))], ...cases.map(op => [op.id, `${r(op.label)} · ${r(op.status)}`])], cases.length === 1 ? cases[0].id : ''))}${consent ? field('Reason to complete with consent missing', input('note-operation-override', 'Reason to complete with consent missing', '', 'maxlength="200"')) : ''}`;
}
// The procedure notes linked to a case open from its header.
const procedureNotes = (op, record) => record.notes.filter(note => note.operationId === op.id && note.status !== 'Voided').map(note => `<p class="small">${h(t('Procedure note'))}: <button type="button" class="source-link" data-note="${h(note.id)}">${r(note.title)} · ${h(note.author)}</button></p>`).join('');

// ---- Request dialog ----
function requestDialog() {
  const records = app.records().filter(item => !item.restricted && item.encounters.some(encounter => ['Active', 'Scheduled'].includes(encounter.status)));
  const patientId = records.some(item => item.patient.id === app.chartPatientId()) ? app.chartPatientId() : null;
  const services = operationChoices(config().services).filter(item => !item.id.startsWith('ncsp-')).map(item => [item.id, `${r(item.label)} · ${h(item.ncsp || item.hif)} · ${r(item.category)}`]);
  const surgeons = people().filter(person => canAdmit(person) || person.role === 'radiologist'), { encounter, diagnosis } = requestFields(patientId);
  app.openDialog('Register for surgery', `<form id="or-request-form" class="stack">
    <div class="field-grid or-patient-fields">${patientPicker('or-patient', 'Patient', records, patientId)}<div id="or-encounter-field">${encounter}</div></div>
    ${field('Operation or procedure', searchableSelect('or-service', 'Operation or procedure', [['', '–'], ...services], '', 'data-reference="operation" required'))}
    <fieldset id="or-surgery-fields" class="stack" hidden disabled>
    <div class="field-grid"><div id="or-diagnosis-field">${diagnosis}</div>${staffPicker('or-surgeon', 'Operating surgeon (optional)', surgeons, '')}</div><div id="or-duplicate"></div>
    <div class="field-grid">${field('Priority', select('or-priority', 'Priority', priorityOptions(false), 'Elective'))}${field('Desired date (empty = now for an emergency)', input('or-desired', 'Desired date (empty = now for an emergency)', '', `data-calendar-date placeholder="${h(dateInputPattern())}"`))}${field('Desired time (optional)', input('or-desired-time', 'Desired time (optional)', '', 'data-clock-time placeholder="hh:mm"'))}${field('Duration (min)', input('or-minutes', 'Duration (min)', '', 'type="number" min="10" max="720" step="1"'))}</div>
    ${field('Indication', `<textarea id="or-indication" aria-label="${h(t('Indication'))}" rows="3" maxlength="1000" required></textarea><span class="small muted">${h(t('Up to 1000 characters.'))}</span>`)}<label class="check-row"><input type="checkbox" id="or-isolation"/> ${h(t('Contact isolation needed'))}</label>${extraFields('Request')}</fieldset>${errorBox()}</form>`, footer('or-request-form', 'Send request'), 'Surgery request');
  syncRequest();
}
// The open request of the same operation for the patient, shown before a second one is sent.
function duplicateWarning() {
  const box = app.dialog.querySelector('#or-duplicate'), found = openDuplicates(data().operations, value('or-patient'), value('or-service'));
  if (!box) return;
  box.innerHTML = found.length ? `<div class="or-alert" role="alert"><strong>${h(t('The patient already has an open request for this operation'))}</strong>${found.map(op => `<p>${r(op.label)} · ${r(op.status)} · ${app.date(noonOf(op.desiredDate), { year: 'numeric' })} · ${h(nameOf(op.surgeonId))} <button type="button" class="text-button" data-or-case="${h(op.id)}">${h(t('Open case'))}</button></p>`).join('')}${field('Reason for a second request', input('or-duplicate-reason', 'Reason for a second request', '', 'maxlength="200"'))}</div>` : '';
}
function requestFields(patientId, encounterId = null) {
  const record = recordOf(patientId), open = record?.encounters.filter(item => ['Active', 'Scheduled'].includes(item.status)) || [];
  const selected = patientId === app.chartPatientId() && open.find(item => item.id === app.state.encounterId);
  const chosen = encounterId || selected?.id || activeEncounter(record || { encounters: [] })?.id || open[0]?.id;
  // Includes the ED visit the admission continues, so a fracture diagnosed in the ED can be chosen for its operation.
  const diagnoses = record ? [...encounterDiagnoses(record, chosen), ...encounterRows(record.diagnoses || [], chosen).filter(item => item.encounterId !== chosen && item.status !== 'Entered in error')].filter((item, index, all) => all.findIndex(other => other.code === item.code) === index) : [];
  // The chart's diagnoses first, then the whole ICD-10 catalogue; nothing is preselected, so an unrelated diagnosis is not sent by default.
  return {
    encounter: field('Encounter', searchableSelect('or-encounter', 'Encounter', open.map(item => [item.id, r(item.label)]), chosen, 'required')),
    diagnosis: field('Diagnosis', searchableSelect('or-diagnosis', 'Diagnosis', [['', '–'], ...diagnoses.map(item => [item.code, `${h(item.code)} ${h(icd10Name(item.code, getLanguage()))}${h(sideSuffix(item))}`])], '', 'data-reference="rhk10"')),
  };
}
const studySelected = () => /^(service|imaging):/.test(value('or-service'));
// SIM14 2O14: a caesarean is requested by its category instead of the general urgencies.
const priorityOptions = caesarean => caesarean ? caesareanUrgencies.map((item, index) => [`${priorities[index < 2 ? 1 : 0]}|${item}`, h(t(item))])
  : [[priorities[0], h(t(priorities[0]))], ...urgencies.map(item => [`${priorities[1]}|${item}`, `${h(t(priorities[1]))} · ${h(t(item))}`])];
function syncRequest() {
  const study = studySelected(), details = app.dialog.querySelector('#or-surgery-fields');
  const service = operationChoices(config().services).find(item => item.id === value('or-service'));
  const priority = app.dialog.querySelector('#or-priority'), caesarean = isCaesarean(service);
  if (priority.dataset.caesarean !== String(caesarean)) { priority.innerHTML = selectOptions(priorityOptions(caesarean), null, text => text); priority.dataset.caesarean = String(caesarean); }
  app.dialog.querySelector('#or-minutes').placeholder = service?.minutes ?? '';
  details.hidden = details.disabled = study || !value('or-service');
  const submit = app.dialog.querySelector('[form="or-request-form"]');
  submit.disabled = !value('or-service');
  submit.textContent = t(study ? 'Open study order' : 'Send request');
}
function saveRequest() {
  if (studySelected()) return app.openStudy(value('or-patient'), value('or-encounter'), value('or-service'));
  let body;
  try {
    // SIM14 2O14: one control holds the priority and, for an emergency, its urgency ("Emergency|Immediate").
    const [priority, urgency = null] = value('or-priority').split('|');
    // An elective request needs a chosen date; an emergency without one is wanted now.
    const [day, time] = tallinnMinute(getDemoNow()).split('T');
    const date = value('or-desired'), desiredDate = date || (priority === 'Emergency' ? day : '');
    const desiredTime = value('or-desired-time') || (!date && priority === 'Emergency' ? time : '');
    const duration = value('or-minutes');
    body = { patientId: value('or-patient'), encounterId: value('or-encounter'), priority, urgency, serviceId: value('or-service'), surgeonId: value('or-surgeon') || null, desiredDate, ...(desiredTime ? { desiredTime } : {}), ...(duration ? { minutes: Number(duration) } : {}), indication: value('or-indication'), isolation: app.dialog.querySelector('#or-isolation').checked, diagnosisCode: value('or-diagnosis') || null, fields: readFields('Request'), ...(app.dialog.querySelector('#or-duplicate-reason') ? { duplicateReason: value('or-duplicate-reason') } : {}) };
    draftRequest(body, { record: recordOf(body.patientId), config: config(), people: people(), diagnosisCodes: app.state.admin?.config?.diagnosisCodes, operations: data().operations });
  } catch (error) { return showError(error.message); }
  app.saveChange('operations', body, 'Surgery request saved.', { errorId: 'dialog-error', afterSave: () => { view().tab = 'waiting'; } });
}

// ---- Case dialog ----
const caseTabs = [['plan', 'Planning'], ['prep', 'Preparation'], ['assessment', 'Assessment'], ['times', 'Timestamps and checklists'], ['anaesthesia', 'Anaesthesia'], ['operation', 'Operation'], ['recovery', 'Recovery room'], ['summary', 'Summary'], ['procedure', 'Procedure, specimens and counts']];
// A signed assessment is historical. Keep later transfusion events visible alongside it.
export function transfusionReactions(record, encounterId) {
  if (!encounterId || encounterId === 'all') return '';
  const units = encounterRows(record.bloodOrders || [], encounterId)
    .filter(order => order.patientId === record.patient.id)
    .flatMap(order => order.unitsIssued || []);
  const reactions = units.filter(unit => unit.reaction)
    .toSorted((a, b) => Date.parse(b.reaction.at) - Date.parse(a.reaction.at));
  const holds = units.filter(unit => unit.hold).map(({ number, hold }) =>
    `<div class="or-alert" role="note"><strong>${h(t('Issue on hold'))}</strong> · ${h(number)} · ${h(app.stamp(hold.at))} · ${h(hold.reason)}</div>`
  );
  return reactions.map(({ reaction, status, number, end }) =>
    `<div class="or-alert" role="note"><strong>${h(t('Reported transfusion reaction'))}</strong> · ${h(number)} · ${r(status)} · ${h(app.stamp(reaction.at))} · ${r(reaction.type)} · ${r(reaction.severity)}${end?.volume != null ? ` · ${h(end.volume)} mL` : ''}${reaction.note ? `<p>${h(reaction.note)}</p>` : ''}</div>`
  ).concat(holds).join('');
}

function admissionNotice(op, record) {
  const prior = closedAdmission(op, record);
  if (!prior) return op.admissionChanges?.length ? `<p class="small">${h(t('Hospital admission'))} · ${h(op.encounterId)}</p>` : '';
  const stay = activeEncounter(record, 'Inpatient');
  const link = stay && (stay.providerId || 'central') === (prior.providerId || 'central') &&
    Date.parse(stay.start) >= Date.parse(prior.end) && app.state.role === 'clinician' && canRequestSurgery(user()) && bookingOnly(op);
  return `<div class="or-alert"><strong>${h(t('This admission has ended.'))} · ${h(prior.id)}</strong>
    <p>${h(t(bookingOnly(op) ? 'Link this operation to the new admission first.' : 'A case with operative documentation cannot change admissions.'))}</p>
    ${link ? `<p>${h(t('Repeat preparation, assessment, premedication review and confirmation.'))}</p>
      <div class="row wrap">${act('readmit', 'Link to current admission', true, `data-encounter="${h(stay.id)}"`)} ${h(stay.id)} · ${app.stamp(stay.start)}</div>` : ''}</div>`;
}

function caseHeader(op, record) {
  const critical = criticalHistory(op, data().operations), conflicts = conflictsOf(op), unmet = op.status === 'Requested' || op.status === 'Approved' ? unmetPreconditions(op, config()) : [];
  const room = roomOf(op.theatreId);
  const returned = data().operations.find(previous => previous.patientId === op.patientId && previous.encounterId === op.encounterId && previous.returnOperationId === op.id);
  const timing = room && op.start ? `${r(room.label)} · ${app.stamp(op.start)}–${app.time(endOf(op))}`
    : ['Requested', 'Approved'].includes(op.status) ? `${h(t('Desired date'))} · ${app.date(noonOf(op.desiredDate), { year: 'numeric' })}${op.desiredTime ? ` ${h(op.desiredTime)}` : ''}` : '';
  return `<div class="or-case-header"><div class="spread wrap"><div><strong>${patientLine(record)}</strong> · ${h(record.patient.personalCode)}<p class="small muted">${r(record.patient.location.setting)} · ${r(record.patient.location.ward || record.patient.location.clinic || '')}${record.patient.location.bed ? ` · ${h(t('Bed {bed}', { bed: record.patient.location.bed }))}` : ''}</p></div><div class="row wrap">${phaseBadge(op)}${!(op.status === 'Scheduled' && op.confirmation) && recordText(phaseLabels[phaseOf(op)]) !== recordText(op.status) ? `<span class="badge neutral">${r(op.status)}</span>` : ''}${op.priority === 'Emergency' ? `<span class="badge news-high">${h(t('Emergency'))} · ${r(op.urgency)}</span>` : ''}</div></div>
    ${admissionNotice(op, record)}
    ${returned && record.patient.location.ward === 'Recovery' && !eventTime(op, 'out-room') ? `<p class="small or-warning">${h(t('Return to theatre'))} · ${h(returned.id)} · ${h(t('Recovery bed held until transfer.'))}</p>` : ''}
    <p><strong>${r(op.label)}</strong> · ${h(op.ncsp || op.hif)} · ${r(op.category)}${timing ? ` · ${timing}` : ''}${op.status === 'Scheduled' && op.confirmation?.at ? ` · <span class="small">${h(t('Booked by {name} on {date}', { name: op.confirmation.by, date: app.stamp(op.confirmation.at) }))}</span>` : ''}</p>${procedureNotes(op, record)}
    <p class="small">${h(t('Surgeon'))}: ${h(nameOf(op.surgeonId))}${op.assistantIds?.length ? ` · ${h(t('Assisting surgeons'))}: ${op.assistantIds.map(id => h(nameOf(id))).join(', ')}` : ''} · ${h(t('Anaesthetist'))}: ${h(nameOf(op.anaesthetistId))} · ${h(t('Operating room nurse'))}: ${h(nurseOf(op))}${['Requested', 'Approved', 'Scheduled', 'In progress'].includes(op.status) ? `${!op.anaesthetistId && needsAnaesthetist(op) ? ` <span class="badge amber">${h(t('No anaesthetist saved: choose one on the Planning tab and press Save plan'))}</span>` : ''}${!op.nurseId && !op.nurseName ? ` <span class="badge amber">${h(t('No operating room nurse assigned: set one on the Planning tab'))}</span>` : ''}` : ''}</p>
    <p class="small">${h(t('Diagnoses'))}: ${diagnosisText(record, op) || '–'} · ${h(t('Allergies'))}: ${allergyText(record)}${op.isolation ? ` · <span class="badge amber">${h(t('Contact isolation'))}</span>` : ''}${Object.keys(op.fields).length ? ` · ${fieldValues(op.fields)}` : ''}</p>
    ${transfusionReactions(record, op.encounterId)}
    ${critical.length ? `<div class="or-alert" role="note"><strong>${h(t('Critical events in earlier anaesthesia'))}</strong>${critical.map(item => `<p>${r(item.label)} · ${r(item.operation)} · ${app.date(item.time, { year: 'numeric' })}${item.note ? ` · ${h(item.note)}` : ''}</p>`).join('')}</div>` : ''}
    ${op.assessment?.recommendations ? `<div class="or-note"><strong>${h(t('Anaesthesia recommendations'))}</strong>${richText(op.assessment.recommendations)}</div>` : ''}
    ${planNotes({ ...op, assessment: null })}
    ${conflicts.length ? `<div class="or-alert"><strong>${h(t('Resource conflicts'))}</strong>${conflicts.map(item => `<p>${h(translated(item))}</p>`).join('')}</div>` : ''}
    ${unmet.length ? `<p class="small or-warning">${h(t('Preconditions not met'))}: ${unmet.map(r).join(', ')}</p>` : ''}${readinessList(op, record)}</div>`;
}
// What is ready for theatre, from the preparation ticks, the assessment and the orders, with the owner of each item,
// the latest results with their time and the last antibiotic given (prophylaxis).
function readinessList(op, record) {
  if (!['Requested', 'Approved', 'Scheduled', 'In progress'].includes(op.status)) return '';
  const items = readiness(op, { record, orders: app.state.orders || [], labResults: app.state.labResults || [] }), missing = items.filter(item => !item.done).length;
  // SIM13 2C5: kidney function for contrast procedures beside the bleeding and electrolyte values.
  const labs = latestLabs(record, ['inr', 'potassium', 'hb', 'egfr']), antibiotic = lastAntimicrobial(record);
  const beforeBooking = ['Requested', 'Approved'].includes(op.status);
  const guidance = items.some(item => !item.done && item.gate) ? h(t(needsAnaesthetist(op) ? 'Missing consent, anaesthetist, assessment or approval needs a reason to confirm the operation; missing consent also to complete it.' : 'Missing consent needs a reason to confirm or complete the operation.'))
    : beforeBooking && missing && !unmetPreconditions(op, config()).length ? h(t('The remaining bedside checks do not prevent booking. Complete them before surgery.')) : '';
  return `<div class="row wrap small" role="list" aria-label="${h(t('Readiness for theatre'))}"><strong>${h(t('Readiness for theatre'))}${missing ? ` · ${h(t('{count} missing', { count: missing }))}` : ''}:</strong>${items.map(item => `<span role="listitem" class="badge ${item.done ? 'teal' : item.gate ? 'news-high' : 'amber'}">${item.done ? '✓' : '✗'} ${h(t(item.label))}${item.done && item.by ? ` (${h(item.by)})` : item.owner ? ` (${h(t(item.owner))})` : ''}: ${h(t(item.done ? 'Done' : 'Missing'))}</span>`).join('')}${guidance ? `<span class="muted">${guidance}</span>` : ''}</div>
    <p class="small">${h(t('Latest results'))}: ${labs.map(item => `${r(item.label)} ${h(resultNumber(item.value, item.decimals))} ${h(item.unit)} (${app.stamp(item.time)})`).join(' · ') || '–'} · ${h(t('Last antibiotic given'))}: ${antibiotic ? `${r(antibiotic.name)} (${app.stamp(antibiotic.time)})` : h(t('None recorded.'))}</p>`;
}
// SIM14 2An11/2O17: a missing item names where it is recorded, with a link to that section of the case.
const tabLink = (tab, label) => ` <button type="button" class="text-button" data-oc-tab="${tab}">${h(t(label))}</button>`;
const consentLink = gaps => gaps.some(item => item.endsWith('consent') || item.startsWith('Consent')) ? tabLink('prep', 'Record consent on the Preparation tab') : '';
const act = (action, label, primary = false, extra = '') => `<button type="button" class="${primary ? 'primary' : 'secondary'}-button" data-oc-action="${action}" ${extra}>${h(t(label))}</button>`;
// With the case, an interventional radiologist may also perform a procedure outside the operating centre (not anaesthesia work).
const may = (check, op = null) => app.state.role === 'clinician' && (check(user()) || (Boolean(op) && check !== isAnaesthetist && canPerformOutside(user(), op)));
// A reason box for confirming or completing with missing readiness items or conflicts.
const overrideField = label => field(label, input('oc-override', label, '', 'maxlength="200"'));
let planDraft = null;
// Keeps the Planning tab's typed plan when it differs from the saved one (an unreadable time is left out).
function keepPlanDraft() {
  if (!app.dialog.querySelector('#oc-plan')) return;
  const op = opById(app.dialog.querySelector('[data-or-id]').dataset.orId);
  try { const { reason, ...plan } = readPlan(); if (planChanged(op, plan)) planDraft = { id: op.id, plan }; } catch { /* the form shows its own error on save */ }
}
const planChanged = (op, plan) => { const stamp = at => at ? Date.parse(at) : null; return Object.entries(plan).some(([key, entry]) => key !== 'reason' && (key === 'start' ? stamp(entry) !== stamp(op.start) : JSON.stringify(entry?.length === 0 ? null : entry || null) !== JSON.stringify(op[key]?.length === 0 ? null : op[key] || null))); };
// SIM13 2C12: a procedure outside the operating centre is usually planned by its own operator (cardiologist, interventional radiologist).
const defaultOperator = op => op.category === 'Outside operating centre' && (canPerformOutside(user(), op) || (op.requestedById === user()?.id && canAdmit(user()))) ? user().id : null;
function planTab(op, record) {
  const open = ['Requested', 'Approved', 'Scheduled'].includes(op.status), editable = open && may(canDocumentTheatre, op);
  // Anaesthetists first in the anaesthetist list; interventional radiologists can operate outside the operating centre.
  const doctors = people().filter(person => canAdmit(person) || canPerformOutside(person, op)), anaesthetists = people().filter(canAdmit).toSorted((a, b) => isAnaesthetist(b) - isAnaesthetist(a)), nurses = people().filter(isNurse);
  // SIM13 2C12: a room, time or team typed but not saved yet survives saving another part of the case.
  const shown = planDraft?.id === op.id ? { ...op, ...planDraft.plan } : op;
  // SIM14 2An3: an unplanned emergency operation defaults to the room open around the clock and to now (not a time already past).
  const emergency = op.priority === 'Emergency' && !op.start;
  const desired = shown.desiredTime ? tallinnTimeToISO(`${shown.desiredDate}T${shown.desiredTime}`) : null;
  const room = shown.theatreId || (emergency && op.category === 'Operation' && config().theatres.find(item => item.weekdays.split(',').length === 7 && item.from === '00:00')?.id) || '';
  const start = shown.start || (emergency && shown.desiredDate <= today() && (!desired || Date.parse(desired) < Date.parse(getDemoNow())) ? getDemoNow() : desired);
  const form = editable ? `<form id="oc-plan" class="stack"><div class="field-grid">${field('Room', searchableSelect('oc-room', 'Room', [...(room ? [] : [['', '–']]), ...config().theatres.map(item => [item.id, `${r(item.label)} · ${r(item.block)}`])], room))}${app.timeField('oc-start', 'Planned start', start)}${field('Duration (min)', input('oc-minutes', 'Duration (min)', shown.minutes, 'type="number" min="10" max="720" step="1" required'))}</div>
    <div class="field-grid">${staffPicker('oc-surgeon', 'Operating surgeon', doctors, shown.surgeonId || defaultOperator(op))}${staffPicker('oc-assistants', 'Assisting surgeons', people().filter(canAdmit), shown.assistantIds || [], { multiple: true })}${staffPicker('oc-anaesthetist', 'Anaesthetist', anaesthetists, shown.anaesthetistId || (emergency && needsAnaesthetist(op) ? (isAnaesthetist(user()) ? user().id : onCallAnaesthetists(config(), people(), today())[0]?.id) : null))}${config().onCall.filter(item => item.weekdays.split(',').map(Number).includes(weekdayOf(today()))).map(item => `<p class="small">${h(t('On-call anaesthetist'))}: ${h(item.label)}${item.phone ? ` · ${h(item.phone)}` : ''}</p>`).join('')}${staffPicker('oc-nurse', 'Operating room nurse', nurses, shown.nurseId)}${field('Operating room nurse without a user account', input('oc-nurse-name', 'Operating room nurse without a user account', shown.nurseName || '', 'maxlength="80"'))}</div>
    <fieldset><legend>${h(t('Shared equipment and additional tools'))}</legend><div class="choice-list">${config().equipment.map(item => `<label><input type="checkbox" name="oc-equipment" value="${h(item.id)}" ${shown.equipmentIds.includes(item.id) ? 'checked' : ''}/><span>${r(item.label)} · ${r(item.kind)}</span></label>`).join('')}</div></fieldset>
    ${op.start ? field('Postponement reason', input('oc-plan-reason', 'Postponement reason', '', 'maxlength="200"')) : ''}<div id="oc-preview"></div><div class="row wrap"><button type="submit" class="secondary-button">${h(t('Save plan'))}</button></div></form>` : '';
  const gaps = readinessGaps(op);
  const confirm = ['Requested', 'Approved'].includes(op.status) && may(canDocumentTheatre, op) ? `<div class="stack">${gaps.length ? `<p class="small or-warning">${h(t('Missing for theatre'))}: ${gaps.map(item => h(t(item))).join(', ')}${consentLink(gaps)}</p>${overrideField('Reason to confirm with readiness items missing')}` : conflictsOf(op).length && canManageTheatres(user()) ? overrideField('Reason to confirm despite the conflicts') : ''}<div class="row wrap">${act('confirm', 'Confirm into the plan: book the room and time', true)}</div>${unmetPreconditions(op, config()).length ? `<p class="small muted">${h(t('Still needed before confirming'))}: ${unmetPreconditions(op, config()).map(item => r(item)).join(', ')}</p>` : ''}</div>` : '';
  const approve = approvalStep(op);
  const steps = !['Requested', 'Approved'].includes(op.status) ? '' : op.priority === 'Emergency' ? `<p class="small muted">${h(t('Emergency: document the timestamps, checklists, counts and materials as they happen. The first entry confirms the operation into the plan (in the emergency operating room if no room is planned) and records the missing readiness items. Consent is still needed to complete the operation.'))}</p>`
    : needsAnaesthetist(op) ? `<p class="small muted">${h(t('Step 1, Approve: the anaesthetist accepts the patient as fit for anaesthesia. Step 2, Confirm into the plan: the operating room books the room and time in the day plan once the preconditions are met. A changed plan needs confirming again.'))}</p>` : '';
  const cancel = open && may(canRequestSurgery, op) ? `<details><summary>${h(t('Cancel operation'))}</summary>${field('Cancellation reason', searchableSelect('oc-cancel-category', 'Cancellation reason', [['', '–'], ...config().cancellationReasons.map(item => [item.id, r(item.label)])]))}${field('Details', input('oc-cancel-reason', 'Details', '', 'maxlength="200"'))}${act('cancel', 'Cancel operation')}</details>` : '';
  const info = `<p class="small muted">${h(t('Requested by {name} on {date}', { name: op.requestedBy, date: app.stamp(op.requestedAt) }))} · ${h(op.indication)}${op.approval ? ` · ${h(t('Approved by {name}', { name: op.approval.by }))}` : ''}${op.confirmation ? ` · ${h(t('Confirmed by {name}', { name: op.confirmation.by }))}${op.confirmation.override ? ` (${r(op.confirmation.override.override)}${op.confirmation.override.gaps?.length ? ` · ${h(t('Missing for theatre'))}: ${op.confirmation.override.gaps.map(item => h(t(item))).join(', ')}` : ''})` : ''}${op.completionOverride ? ` · ${h(t('Completed with missing items: {reason}', { reason: op.completionOverride.reason }))}` : ''}` : ''}${op.cancellation ? ` · ${h(t('Cancelled: {reason}', { reason: recordText(op.cancellation.reason) }))}` : ''}</p>`;
  if (closedAdmission(op, record)) return info + form + cancel;
  return `${info}${form}${steps}${approve}${confirm}${cancel}`;
}
// Step 1: the anaesthetist's approval, visible to everyone; the anaesthetist approves here or after signing the assessment.
function approvalStep(op) {
  if (!['Requested', 'Approved', 'Scheduled'].includes(op.status) || !needsAnaesthetist(op)) return '';
  const status = op.approval ? `<span class="badge teal">✓ ${h(t('Approved by {name}', { name: op.approval.by }))} · ${app.stamp(op.approval.at)}</span>` : `<span class="badge amber">${h(t('Not yet approved by the anaesthetist'))}</span>`;
  return `<div class="row wrap"><strong class="small">${h(t('Anaesthetist approval'))}:</strong>${status}${!op.approval && may(isAnaesthetist) ? act('approve', 'Approve: fit for anaesthesia (anaesthetist)') : ''}</div>`;
}
// One tickable item with its own actual time (empty = now) while unticked, and who and when once ticked.
function tickRow(checkbox, label, done, timeId, editable, extra = '') {
  const detail = done ? `<br><span class="small muted">${done.na ? `${h(t('Not applicable'))} · ` : ''}${done.givenBy ? `${h(t(done.givenBy))} · ` : ''}${done.method ? `${h(t(done.method))} · ` : ''}${done.interpreter ? `${h(t('Interpreter'))}: ${h(done.interpreter)} · ` : ''}${h(done.by)} · ${app.stamp(done.time || done.at)}</span>` : '';
  return `<div class="row wrap"><label><input type="checkbox" ${checkbox} ${done ? 'checked' : ''} ${editable ? '' : 'disabled'}/><span>${label}${detail}</span></label>${editable && !done ? `${app.timeField(timeId, 'Actual time (optional, empty = now)', '', undefined, { compact: true })}${extra}` : ''}</div>`;
}
function prepTab(op) {
  const editable = ['Requested', 'Approved', 'Scheduled', 'In progress'].includes(op.status) && may(canDocumentTheatre, op);
  const consentFields = id => `${select(`oc-consent-by-${id}`, 'Consent given by', consentGivers.map(item => [item, h(t(item))]), 'Patient')}${select(`oc-consent-method-${id}`, 'How consent was given', consentMethods.map(item => [item, h(t(item))]), 'Written')}${input(`oc-interpreter-${id}`, 'Interpreter (language and name; empty = not needed)', '', `maxlength="120" placeholder="${h(t('Interpreter (language and name; empty = not needed)'))}"`)}`;
  const owners = ['Surgeon', 'Anaesthetist', 'Ward nurse'].filter(owner => owner !== 'Anaesthetist' || needsAnaesthetist(op) || config().preparation.some(item => item.owner === owner && op.preparation[item.id]));
  if (user()?.role === 'nurse') owners.unshift(owners.pop());
  const ready = op.events.find(event => event.key === 'ready-ward');
  const wardReady = ready ? `<p class="small">${h(t('Patient ready in ward'))} · ${app.stamp(ready.time)} · ${h(ready.by)}</p>`
    : editable && op.status !== 'In progress' ? `<div class="row wrap">${app.timeField('oc-time', 'Time of the event', getDemoNow())}<button type="button" class="secondary-button" data-oc-event="ready-ward">${h(t('Patient ready in ward'))}</button></div>` : '';
  const groups = owners.map(owner => `<fieldset><legend>${h(t(owner))}</legend><div class="choice-list">${config().preparation.filter(item => item.owner === owner).map(item => tickRow(`data-oc-prepare="${h(item.id)}"`, `${r(item.label)}${item.required === 'Yes' ? ` <span class="badge neutral">${h(t('Required'))}</span>` : ''}`, op.preparation[item.id], `oc-prep-time-${item.id}`, editable,
    consentItems.includes(item.id) ? consentFields(item.id) : item.required === 'Yes' ? '' : `<button type="button" class="text-button" data-oc-na="${h(item.id)}">${h(t('Not applicable'))}</button>`)).join('')}</div>${owner === 'Ward nurse' ? wardReady : ''}</fieldset>`).join('');
  const timing = line => line.timing === 'on-call' ? h(t('On call to theatre')) : app.stamp(line.dueAt);
  const ordered = op.premedication.map(item => `<li><strong>${r(item.label)}</strong> · ${h(item.by)} · ${app.stamp(item.at)}<br><span class="small">${item.items ? item.items.map(line => `${r(line.text)} · ${timing(line)}`).join('; ') : listOf(item.lines).map(r).join('; ')}</span></li>`).join('');
  const order = ['Requested', 'Approved', 'Scheduled'].includes(op.status) && may(canAdmit) && !canPerformOutside(user(), op) ? `<div class="row wrap">${searchableSelect('oc-premed', 'Premedication order set', [['', '–'], ...config().premedication.map(item => { const warnings = premedicationAllergies(item, recordOf(op.patientId)?.patient); return [item.id, `${r(item.label)}: ${listOf(item.lines).map(r).join('; ')}${warnings.length ? ' · ⚠ ' + warnings.map(warning => t(warning.block ? 'Allergy: {medicine}' : 'Cross-reactivity with penicillin allergy: {medicine}', { medicine: recordText(warning.medicine) })).join(', ') : ''}`]; })], '')}${act('premedicate', 'Order premedication')}</div><div id="oc-premed-lines" class="stack"></div>` : '';
  // SIM13 2N5: premedication prescribed on the chart (e.g. steroid and antihistamine before contrast) counts too: doses given in the last 24 hours.
  const record = recordOf(op.patientId), since = Date.parse(getDemoNow()) - 86400000;
  const given = (record?.doseRecords || []).filter(dose => dose.action === 'given' && Date.parse(dose.time) >= since).map(dose => { const medicine = record.medications.find(item => item.id === dose.medicationId); return medicine ? `<li>${r(medicine.name)} ${r(medicine.dose || '')} · ${app.stamp(dose.time)}</li>` : ''; }).join('');
  return `${groups}<h3>${h(t('Premedication'))}</h3>${ordered ? `<ul class="small">${ordered}</ul>` : given ? '' : `<p class="small muted">${h(t('No premedication ordered.'))}</p>`}${given ? `<p class="small"><strong>${h(t('Medicines given in the last 24 hours'))}</strong></p><ul class="small">${given}</ul>` : ''}${order}`;
}
// The lines of the chosen premedication set, each with its dose and timing editable before ordering.
const premedicationLines = setId => listOf(config().premedication.find(item => item.id === setId)?.lines).map((line, index) => `<div class="field-grid" data-oc-premed-line="${index}">${field('Medicine, dose and route', input(`oc-premed-text-${index}`, 'Medicine, dose and route', line, 'maxlength="200"'))}${field('Timing', select(`oc-premed-timing-${index}`, 'Timing', [['plan', h(t('1 hour before the planned start'))], ['on-call', h(t('On call to theatre'))], ['time', h(t('At a set time'))]], 'plan'))}${app.timeField(`oc-premed-time-${index}`, 'Set time', '')}</div>`).join('');
function prefillBlock(prefill) {
  const vitals = prefill.vitals ? h(vitalSummary(prefill.vitals)) : '–';
  const homeMedicines = (prefill.homeMedicines || []).map(item => [
    [item.name, item.dose, item.route].filter(Boolean).map(r).join(' '),
    item.source && h(t('Home medicine source: {source}', { source: t(item.source) })),
    item.hold && h(t('Withheld: {reason}', { reason: item.hold.reason })),
    item.lastTaken && h(t('Last dose recorded: {date}', { date: app.stamp(item.lastTaken) })),
  ].filter(Boolean).join(' · ')).join('; ');
  return `<div class="or-note small"><strong>${h(t('Prefilled from the request and the record'))}</strong><p>${r(prefill.operation)} · ${prefill.date ? app.date(prefill.date.length === 10 ? noonOf(prefill.date) : prefill.date, { year: 'numeric' }) : ''} · ${h(t(prefill.priority))}</p>
    <p>${h(t('{age} years · {sex}', { age: prefill.patient.age, sex: recordText(prefill.patient.sex) }))} · ${h(prefill.patient.weightKg ? `${prefill.patient.weightKg} kg` : '')} · ${h(t('Blood type'))} ${h(prefill.patient.bloodType)}</p>
    <p>${h(t('Allergies'))}: ${prefill.allergies.map(r).join(', ') || h(t('Allergies not recorded')) || h(t('Allergies not recorded'))} · ${h(t('Conditions'))}: ${prefill.conditions.map(r).join(', ')}</p>
    <p>${h(t('Diagnoses'))}: ${prefill.diagnoses.map(code => `${h(code)} ${h(icd10Name(code, getLanguage()))}`).join('; ') || '–'} · ${h(t('Current medicines'))}: ${prefill.medications.map(r).join(', ') || '–'}</p>
    ${homeMedicines ? `<p>${h(t('Home medication history'))}: ${homeMedicines}</p>` : ''}
    <p>${h(t('Latest observations'))}: ${vitals} · ${h(t('Laboratory'))}: ${prefill.labs.map(item => `${r(item.label)} ${h(resultNumber(item.value, item.decimals))} ${h(item.unit)}${item.time ? ` (${app.stamp(item.time)})` : ''}`).join(' · ') || '–'}</p>
    <p>${h(t('Earlier anaesthesia'))}: ${prefill.previous.map(item => `${r(item.label)} (${app.date(item.date, { year: 'numeric' })}, ${r(item.form)})`).join('; ') || '–'}</p>
    ${prefill.risks.length ? `<p class="or-warning">${h(t('Risks'))}: ${prefill.risks.map(translated).map(h).join('; ')}</p>` : ''}</div>`;
}
// The optional structured findings of a saved assessment.
const preopRows = saved => [['Mouth opening', saved.mouthOpening && h(t(saved.mouthOpening))], ['Neck movement', saved.neckMovement && h(t(saved.neckMovement))], ['Dentition', saved.dentition && h(saved.dentition)],
  ['Last solid food', saved.lastSolids && app.stamp(saved.lastSolids)], ['Last clear fluids', saved.lastClear && app.stamp(saved.lastClear)],
  ['Last anticoagulant dose', saved.anticoagulant && `${h(saved.anticoagulant)}${saved.anticoagulantAt ? ` · ${app.stamp(saved.anticoagulantAt)}` : ''}`], ['Morning medicines: give or withhold', saved.morningMedicines && richText(saved.morningMedicines)]]
  .filter(([, entry]) => entry).map(([label, entry]) => `<dt>${h(t(label))}</dt><dd>${entry}</dd>`).join('');
// Roman numeral IV is an airway grade here, not a medication route.
const airwayLabel = value => value === 'Not assessable' ? t('Not assessable') : value;
function assessmentTab(op, record) {
  const saved = op.assessment || {}, signed = Boolean(saved.signedAt), editable = !signed && (['Requested', 'Approved', 'Scheduled', 'In progress'].includes(op.status) || (op.status === 'Completed' && !op.anaesthesia.completedAt)) && may(canAdmit);
  const prefill = saved.prefill || assessmentPrefill(op, record, data().operations);
  const forms = config().anaesthesiaForms.map(item => [item.id, r(item.label)]);
  if (!editable) return `${approvalStep(op)}${prefillBlock(prefill)}${op.assessment ? `<dl class="source-details"><dt>${h(t('ASA class'))}</dt><dd>${h(saved.asa || '–')}</dd><dt>${h(t('Mallampati class'))}</dt><dd>${h(airwayLabel(saved.airway || '–'))}</dd>${preopRows(saved)}<dt>${h(t('Planned anaesthesia'))}</dt><dd>${r(config().anaesthesiaForms.find(item => item.id === saved.plannedForm)?.label || '–')}${saved.plannedBlock ? ` + ${r(config().anaesthesiaForms.find(item => item.id === saved.plannedBlock)?.label || saved.plannedBlock)}` : ''}</dd><dt>${h(t('Risks'))}</dt><dd>${richText(saved.risks || '–')}</dd><dt>${h(t('Recommendations'))}</dt><dd>${richText(saved.recommendations || '–')}</dd>${saved.fields && Object.keys(saved.fields).length ? `<dt>${h(t('Additional data'))}</dt><dd>${fieldValues(saved.fields)}</dd>` : ''}<dt>${h(t('Status'))}</dt><dd>${signed ? h(t('Signed by {name} on {date}', { name: saved.signedBy, date: app.stamp(saved.signedAt) })) : h(t('Draft'))}</dd></dl>` : `<p class="small muted">${h(t('No assessment yet.'))}</p>`}`;
  return `${prefillBlock(prefill)}<form id="oc-assessment" class="stack"><div class="field-grid">${field('ASA class', select('oc-asa', 'ASA class', [['', '–'], ...asaClasses.map(item => [item, item])], saved.asa))}${field('Mallampati class', select('oc-airway', 'Mallampati class', [['', '–'], ...mallampati.map(item => [item, h(airwayLabel(item))])], saved.airway))}${field('Planned anaesthesia', searchableSelect('oc-planned-form', 'Planned anaesthesia', [['', '–'], ...forms], saved.plannedForm))}${field('Additional regional block', select('oc-planned-block', 'Additional regional block', [['', '–'], ...config().anaesthesiaForms.filter(item => item.kind === 'Regional').map(item => [item.id, r(item.label)])], saved.plannedBlock || ''))}</div>
    <fieldset><legend>${h(t('Airway'))}</legend><div class="field-grid">${field('Mouth opening', select('oc-mouth', 'Mouth opening', [['', '–'], ...mouthOpenings.map(item => [item, h(t(item))])], saved.mouthOpening || ''))}${field('Neck movement', select('oc-neck', 'Neck movement', [['', '–'], ...neckMovements.map(item => [item, h(t(item))])], saved.neckMovement || ''))}${field('Dentition', input('oc-dentition', 'Dentition', saved.dentition || '', 'maxlength="120"'))}</div></fieldset>
    <fieldset><legend>${h(t('Fasting and medicines'))}</legend><div class="field-grid">${app.timeField('oc-last-solids', 'Last solid food', saved.lastSolids || '')}${app.timeField('oc-last-clear', 'Last clear fluids', saved.lastClear || '')}${field('Last anticoagulant', input('oc-anticoagulant', 'Last anticoagulant', saved.anticoagulant || '', 'maxlength="80"'))}${app.timeField('oc-anticoagulant-at', 'Last anticoagulant dose at', saved.anticoagulantAt || '')}</div>
    ${field('Morning medicines: give or withhold', `<textarea id="oc-morning" aria-label="${h(t('Morning medicines: give or withhold'))}" rows="2" maxlength="600">${h(saved.morningMedicines || '')}</textarea>`)}</fieldset>
    ${field('Risks', `<textarea data-rich-text id="oc-risks" aria-label="${h(t('Risks'))}" rows="2" maxlength="600">${h(saved.risks || '')}</textarea>`)}${field('Recommendations for the operation plan', `<textarea data-rich-text id="oc-recommendations" aria-label="${h(t('Recommendations for the operation plan'))}" rows="2" maxlength="600">${h(saved.recommendations || '')}</textarea>`)}${extraFields('Assessment', saved.fields)}
    <div class="row wrap"><button type="submit" class="secondary-button" data-oc-sign="false">${h(t('Save draft'))}</button><button type="submit" class="primary-button" data-oc-sign="true">${h(t('Sign assessment'))}</button></div></form>`;
}
// SIM13 2C18: a catheter procedure starts with the puncture and ends with haemostasis, not a skin incision and closure.
const eventLabel = (op, item) => (op.category === 'Outside operating centre' && { incision: 'Procedure start (puncture)', closure: 'Procedure end' }[item.id]) || item.label;
function timesTab(op) {
  const confirmed = documentable(op), editable = confirmed && may(canDocumentTheatre, op);
  // The ward records "ready" before the plan is confirmed; after the surgeon completes, missing times stay recordable until the anaesthesia case is completed.
  const recordable = item => may(canDocumentTheatre, op) && (confirmed ? op.status !== 'Completed' || !op.anaesthesia.completedAt : ['Requested', 'Approved'].includes(op.status) && item.id === 'ready-ward');
  const rows = timestampEvents.filter(item => !item.id.startsWith('recovery-')).map(item => {
    const entry = op.events.find(event => event.key === item.id);
    const corrections = (entry?.corrections || []).map(row => `<br><span class="small muted">${h(t('Corrected from {time}: {reason}', { time: app.stamp(row.from), reason: row.reason }))} · ${h(row.by)}</span>`).join('');
    const correct = entry && editable ? `<details><summary>${h(t('Correct'))}</summary><div class="stack">${app.timeField(`oc-correct-time-${item.id}`, 'Corrected time', entry.time)}${field('Correction reason', input(`oc-correct-reason-${item.id}`, 'Correction reason', '', 'maxlength="200" required'))}<button type="button" class="secondary-button" data-oc-correct="${item.id}">${h(t('Save correction'))}</button></div></details>` : '';
    return `<tr><td>${h(t(eventLabel(op, item)))}</td><td>${entry ? `${app.stamp(entry.time)} · ${h(entry.by)}${corrections}` : '–'}</td><td>${!entry && recordable(item) ? `<button type="button" class="text-button" data-oc-event="${item.id}">${h(t('Mark'))}</button>` : correct}</td></tr>`;
  }).join('');
  const checkLabel = (list, item, index) => {
    const phase = countChecklist.get(item);
    if (list.id !== 'count' || !phase) return r(item);
    const total = op.counts?.[phase];
    const amounts = total ? countItems.map(key => `${h(t(countLabels[key]))} ${total[key]}`).join(' · ')
      : op.checklists[list.id]?.[index] ? h(t('Quantities not recorded')) : '';
    return r(item) + (amounts ? ` <span class="small ${total ? 'muted' : 'or-warning'}">${amounts}</span>` : '');
  };
  const lists = config().checklists.map(list => `<fieldset><legend>${r(list.label)}${list.id === 'count' ? tabLink('procedure', 'Surgical counts') : ''}</legend><div class="choice-list">${listOf(list.items).map((item, index) => tickRow(`data-oc-check="${h(list.id)}|${index}"`, checkLabel(list, item, index), op.checklists[list.id]?.[index], `oc-check-time-${list.id}-${index}`, editable)).join('')}</div></fieldset>`).join('');
  // SIM17: where the patient goes when leaving the room; Intensive care moves them there with no recovery stay.
  const destination = !eventTime(op, 'out-room') && recordable({ id: 'out-room' }) ? field('Discharge to', select('oc-out-destination', 'Discharge to', [['recovery', h(t('Recovery room'))], ['icu', h(t('Intensive care'))]], op.recoveryDestination === 'icu' ? 'icu' : 'recovery')) : '';
  return `${emergencyHint(op)}${timestampEvents.some(item => recordable(item)) ? `<div class="field-grid">${app.timeField('oc-time', 'Time of the event', getDemoNow())}${destination}</div><p class="small muted">${h(t('The box shows the time when this section was opened. Change it to the actual time if needed, then press Mark on the row of the event. A recorded time can be corrected with a reason.'))}</p>` : ''}${confirmed ? '' : `<p class="small muted">${h(t('Timestamps can be recorded once the operation is confirmed into the plan.'))}${tabLink('plan', 'Open Planning')}</p>`}<div class="table-scroll"><table><thead><tr><th>${h(t('Key event'))}</th><th>${h(t('Time'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <h3>${h(t('Calculated intervals'))}</h3><div class="table-scroll"><table><tbody>${intervals(op).map(row => `<tr><td>${h(t(row.label))}</td><td>${minutes(row.minutes)}</td></tr>`).join('')}</tbody></table></div><h3>${h(t('Checklists'))}</h3>${!documentable(op) ? `<p class="small or-warning">${h(t('The checklists open once the operation is confirmed into the plan on the Planning tab.'))}</p>` : ''}${lists}`;
}
const sampleColumns = ids => deviceParameters.filter(item => ids.includes(item.id));
function sampleTable(samples, ids) {
  const columns = sampleColumns(ids);
  const sourceLabel = source => t({ monitor: 'Monitor (demo)', machine: 'Anaesthesia machine (demo)', manual: 'Manual entry', auto: 'Automatic device import (demo)' }[source] || source);
  const sources = sample => [...new Set(columns.filter(item => Object.hasOwn(sample.values, item.id)).map(item => sampleSource(sample, item.id)))];
  const cell = (sample, id) => {
    if (typeof sample.values[id] !== 'number') return '';
    const manual = sampleSource(sample, id) === 'manual';
    const title = [sourceLabel(sampleSource(sample, id)), sample.authors?.[id]?.by].filter(Boolean).join(' · ');
    return `<span title="${h(title)}">${h(decimalText(sample.values[id]))}${manual && sources(sample).length > 1 ? ` <small>${h(t('Manual entry'))}</small>` : ''}</span>`;
  };
  if (!samples.length) return `<p class="small muted">${h(t('No values recorded.'))}</p>`;
  return `<div class="table-scroll or-samples"><table><thead><tr><th>${h(t('Time'))}</th>${columns.map(item => `<th>${h(t(item.label))}${item.unit ? ` <span class="muted">${h(item.unit)}</span>` : ''}</th>`).join('')}<th>${h(t('Source'))}</th></tr></thead><tbody>${samples.map(sample => `<tr><td>${app.time(sample.time)}</td>${columns.map(item => `<td>${cell(sample, item.id)}</td>`).join('')}<td class="small">${h(sources(sample).map(sourceLabel).join(' · '))}</td></tr>`).join('')}</tbody></table></div>`;
}
function manualSample(phase, ids) {
  return `<form id="oc-sample-${phase}" class="stack" data-phase="${phase}"><div class="field-grid">${app.timeField(`oc-sample-time-${phase}`, 'Time of the values', getDemoNow())}${sampleColumns(ids).map(item => field(item.label, `<input ${decimalInput} data-oc-value="${item.id}" aria-label="${h(t(item.label))}" min="${item.range[0]}" max="${item.range[1]}"/>`)).join('')}</div><div class="row"><button type="submit" class="secondary-button">${h(t('Add values'))}</button></div></form>`;
}
// Configurable checklists may reorder, add or remove items.
const countChecklist = new Map([['Count before incision', 'before'], ['Count before closure', 'closure'], ['Final count correct', 'end']]);
const countLabels = { swabs: 'Swabs', needles: 'Needles', instruments: 'Instruments' }, phaseNames = { before: 'Before incision', closure: 'Before closure', end: 'Final count' };
function procedureTab(op) {
  const fieldInput = (id, label, value = '', type = '') => field(label, `<input ${type === 'decimal' ? decimalInput : ''} id="opx-${id}" value="${h(type === 'decimal' && typeof value === 'number' ? decimalText(value) : value)}" maxlength="2000"/>`);
  const confirmed = documentable(op), protocol = op.procedureProtocol || {}, editable = confirmed && may(canAdmit, op), clinical = confirmed && may(canDocumentTheatre, op), specimenRows = (op.specimens || []).map((item, index) => `<tr><td>${h(item.container)}</td><td>${h(item.site)} · ${h(t(item.side))}</td><td>${h(item.material)}${item.examination === 'culture' ? ` · ${h(t('Microbiology culture'))}` : ''}${(item.corrections || []).map(row => `<br><span class="small muted">${h(t('Corrected from {specimen}: {reason}', { specimen: [row.from.container, row.from.site, t(row.from.side), row.from.material].join(' · '), reason: row.reason }))} · ${h(row.by)}</span>`).join('')}</td><td>${h(t(item.status))} · ${h(item.orderId)}${item.takenAt ? `<br><span class="small muted">${h(t('Taken'))} ${app.stamp(item.takenAt)}</span>` : ''}${item.transferredAt ? `<br><span class="small muted">${h(t('Sent'))} ${app.stamp(item.transferredAt)} · ${h(item.transferredBy)}</span>` : ''}${specimenReport(item)}</td><td>${item.status === 'Awaiting transfer' && clinical ? `${app.timeField(`opx-sent-${index}`, 'Sent at (empty = now)', '')}<button type="button" class="secondary-button" data-opx-transfer="${h(item.container)}" data-opx-index="${index}">${h(t('Confirm transfer'))}</button>
    <details><summary>${h(t('Correct'))}</summary><div class="stack">${field('Container', input(`opx-fix-container-${index}`, 'Container', item.container, 'maxlength="60"'))}${field('Site', input(`opx-fix-site-${index}`, 'Site', item.site, 'maxlength="120"'))}${field('Laterality', select(`opx-fix-side-${index}`, 'Laterality', ['Left', 'Right', 'Bilateral', 'Not applicable'].map(side => [side, h(t(side))]), item.side))}${field('Material', input(`opx-fix-material-${index}`, 'Material', item.material, 'maxlength="120"'))}${field('Correction reason', input(`opx-fix-reason-${index}`, 'Correction reason', '', 'maxlength="200" required'))}<button type="button" class="secondary-button" data-opx-correct="${index}">${h(t('Save correction and update the pathology order'))}</button></div></details>
    <button type="button" class="text-button" data-opx-remove="${h(item.container)}">${h(t('Remove (entered by mistake)'))}</button>` : ''}</td></tr>`).join('');
  const implants = op.materials.filter(item => item.kind === 'Implant');
  return `<h3>${h(t('Surgical counts'))}</h3><table><thead><tr><th></th>${countItems.map(item => `<th>${h(t(countLabels[item]))}</th>`).join('')}<th></th></tr></thead><tbody>${countPhases.filter(phase => op.counts?.[phase]).map(phase => `<tr><td>${h(t(phaseNames[phase]))}</td>${countItems.map(item => `<td>${op.counts[phase][item]}</td>`).join('')}<td class="small">${h(op.counts[phase].by)} · ${app.stamp(op.counts[phase].at)}</td></tr>`).join('')}</tbody></table>${countDiscrepancies(op.counts).length ? `<p class="or-warning">${h(t('Count discrepancy'))}: ${countDiscrepancies(op.counts).map(item => h(t(countLabels[item]))).join(', ')}${op.counts.explanation ? ` · ${h(op.counts.explanation)}` : ''}</p>` : ''}${clinical ? `<form id="opx-counts" class="stack"><div class="field-grid">${field('Count phase', select('opx-count-phase', 'Count phase', countPhases.map(phase => [phase, h(t(phaseNames[phase]))]), countPhases.find(phase => !op.counts?.[phase]) || 'end'))}${countItems.map(item => field(countLabels[item], `<input type="number" required min="0" max="999" step="1" id="opx-count-${item}"/>`)).join('')}${fieldInput('count-explanation', 'Discrepancy explanation', op.counts?.explanation || '')}</div><button class="secondary-button" type="submit">${h(t('Save count'))}</button></form>` : ''}
    <h3>${h(t('Structured procedure protocol'))}</h3>${editable ? `<form id="opx-protocol" class="stack"><div class="field-grid">${fieldInput('punctureSite', 'Puncture site', protocol.punctureSite)}${fieldInput('lesions', 'Lesions', protocol.lesions)}${fieldInput('contrastMl', 'Contrast volume (mL)', protocol.contrastMl, 'decimal')}${fieldInput('fluoroscopyDose', 'Fluoroscopy dose (Gy cm²)', protocol.fluoroscopyDose, 'decimal')}${fieldInput('complications', 'Complications', protocol.complications)}</div><button type="submit" class="secondary-button">${h(t('Save procedure protocol'))}</button></form>` : richText(protocol.lesions || '')}
  <h3>${h(t('Implant instructions'))}</h3>${implants.map(item => `<p class="small">${r(item.label)} · ${h(item.serial || item.lot)} · ${h(item.diagnosisCode)} · ${h(item.instructions)}</p>`).join('')}${editable && implants.some(item => item.serial) ? `<form id="opx-implant" class="stack">${field('Implant serial', searchableSelect('opx-serial', 'Implant serial', implants.filter(item => item.serial).map(item => [item.serial, `${r(item.label)} · ${h(item.serial)}`]), ''))}${field('Implant diagnosis code', searchableSelect('opx-diagnosis', 'Implant diagnosis code', [['', '–'], ...searchIcd10('Z9', 100, app.state.admin?.config?.diagnosisCodes, today()).filter(item => /^Z9[567]/.test(item.code)).map(item => [item.code, h(`${item.code} · ${icd10Name(item.code, getLanguage(), app.state.admin?.config?.diagnosisCodes, today())}`)])], ''))}${fieldInput('instructions', 'Implant instructions')}<button type="submit" class="secondary-button">${h(t('Save implant instructions'))}</button></form>` : ''}
  <h3>${h(t('Post-procedure care'))}</h3>${op.postCare ? `<p>${h(op.postCare.punctureChecks)} · ${h(op.postCare.antithrombotic)} · ${op.postCare.bedRestHours} h</p>` : editable ? `<form id="opx-care" class="stack">${staffPicker('opx-nurse', 'Nurse', people().filter(isNurse), defaultNurse(people().filter(isNurse), app.records().find(record => record.patient.id === op.patientId), { teams: app.state.teams || [], assignments: app.state.assignments || [] })?.id || op.nurseId || '', { required: true })}${fieldInput('bedRestHours', 'Bed rest (hours)', '', 'decimal')}${fieldInput('punctureChecks', 'Puncture site checks')}${fieldInput('antithrombotic', 'Antithrombotic regimen')}<button type="submit" class="secondary-button">${h(t('Order post-procedure care'))}</button></form>` : ''}
  <h3>${h(t('Surgical specimens'))}</h3>${specimenRows ? `<table><tbody>${specimenRows}</tbody></table>` : ''}${clinical ? `<form id="opx-specimen" class="stack"><div class="field-grid">${fieldInput('site', 'Site')}${field('Laterality', select('opx-side', 'Laterality', ['Left','Right','Bilateral','Not applicable'].map(item => [item,h(t(item))]),'Not applicable'))}${fieldInput('container', 'Container')}${fieldInput('material', 'Material')}${field('Examination', select('opx-examination', 'Examination', [['histology', h(t('Histology (formalin)'))], ['culture', h(t('Microbiology culture (sterile container)'))]], 'histology'))}${app.timeField('opx-taken', 'Taken at', getDemoNow())}</div><button type="submit" class="secondary-button">${h(t('Add specimen and laboratory order'))}</button></form>` : confirmed ? '' : `<p class="small muted">${h(t('Specimens, counts and the procedure protocol are recorded once the operation is confirmed into the plan.'))}</p>`}
  <h3>${h(t('Sterilisation referrals'))}</h3>${(op.sterilisation || []).map(item => `<p>${r(item.label)} · ${h(item.lot)} → ${h(item.destination)} · ${h(t(item.status))} · ${h(item.id)}</p>`).join('')}${clinical ? `<form id="opx-sterilise" class="stack">${field('Instrument set', searchableSelect('opx-set', 'Instrument set', config().materials.filter(item => item.kind === 'Instrument set').map(item => [item.id,r(item.label)]),''))}${fieldInput('lot','Lot')}${fieldInput('destination','Destination')}<button type="submit" class="secondary-button">${h(t('Send to sterilisation'))}</button></form>` : ''}`;
}
function anaesthesiaTab(op) {
  const record = op.anaesthesia, form = currentForm(op), open = documentable(op) && !record.completedAt && may(canDocumentTheatre, op);
  const samples = record.samples.filter(item => item.phase === 'anaesthesia');
  const forms = record.forms.map(item => `<li>${r(item.label)} · ${h(t('from {time}', { time: app.stamp(item.from) }))} · ${h(item.by)}</li>`).join('');
  const preselect = listOf(form?.drugs).map(line => { const [, drug, unit] = line.match(/^(.*?)\s+(\S+)$/) || [null, line, 'mg']; return `<button type="button" class="secondary-button" data-oc-drug="${h(drug)}|${h(drugUnits.includes(unit) ? unit : 'mg')}">${r(drug)}</button>`; }).join('');
  const missing = anaesthesiaMissing(op), totals = drugTotals(op);
  const formControl = (open || form && documentable(op) && may(canDocumentTheatre)) ? `<div class="field-grid">${open ? searchableSelect('oc-form', 'Anaesthesia form', config().anaesthesiaForms.map(item => [item.id, r(item.label)]), form?.formId || op.assessment?.plannedForm || '') : `<input type="hidden" id="oc-form" value="${h(form.formId)}"/>`}${app.timeField('oc-form-time', 'Form start', form?.from || op.events.find(item => item.key === 'anaesthesia-start')?.time || getDemoNow())}${act('form', form ? 'Save form and start time' : 'Start documentation with this form', !form)}</div>` : '';
  const controls = open ? `${formControl}
    ${form ? `<h3>${h(t('Drugs'))}</h3><div class="row wrap or-preselect">${preselect}</div><form id="oc-drug" class="field-grid">${field('Drug', input('oc-drug-name', 'Drug', '', 'maxlength="80"'))}${field('Dose', input('oc-drug-dose', 'Dose', '', `${decimalInput} min="0"`))}${field('Unit', select('oc-drug-unit', 'Unit', drugUnits.map(item => [item, item]), 'mg'))}${app.timeField('oc-drug-time', 'Given at', getDemoNow())}<div class="field"><span>&nbsp;</span><button type="submit" class="secondary-button">${h(t('Add drug'))}</button></div></form>` : `<h3>${h(t('Drugs'))}</h3><p class="small or-warning">${h(t('To document drugs, choose the anaesthesia form above and press Start documentation with this form.'))}</p>`}` : formControl;
  const drugs = record.drugs.length ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Time'))}</th><th>${h(t('Drug'))}</th><th>${h(t('Dose'))}</th><th>${h(t('Source'))}</th></tr></thead><tbody>${record.drugs.map(item => `<tr><td>${app.time(item.time)}</td><td>${r(item.drug)}</td><td>${h(decimalText(item.dose))} ${h(item.unit)}</td><td class="small">${h(t(item.source === 'pump' ? 'Syringe pump (demo)' : 'Manual entry'))} · ${h(item.by)}</td></tr>`).join('')}</tbody></table></div><p class="small">${h(t('Totals'))}: ${totals.map(item => `${r(item.drug)} ${h(decimalText(item.dose))} ${h(item.unit)}`).join(' · ')}</p>` : `<p class="small muted">${h(t('No drugs documented.'))}</p>`;
  const parameters = open && form ? `<details><summary>${h(t('Device parameters in use'))}</summary><form id="oc-parameters" class="stack"><div class="choice-list or-columns">${deviceParameters.filter(item => item.device !== 'manual').map(item => `<label><input type="checkbox" name="oc-parameter" value="${item.id}" ${record.parameters.includes(item.id) ? 'checked' : ''}/><span>${h(t(item.label))} · ${h(t(item.device === 'monitor' ? 'Patient monitor' : 'Anaesthesia machine'))}</span></label>`).join('')}</div><button type="submit" class="secondary-button">${h(t('Save parameters'))}</button></form></details>` : '';
  const devices = open && form ? `<p class="small muted">${h(t('Monitor and anaesthesia machine values arrive automatically every five minutes while the record is open (demo).'))}</p><div class="row wrap">${act('import', 'Import from patient monitor (demo)', false, 'data-device="monitor" data-phase="anaesthesia"')}${act('import', 'Import from anaesthesia machine (demo)', false, 'data-device="machine" data-phase="anaesthesia"')}${act('import', 'Import from syringe pumps (demo)', false, 'data-device="pump" data-phase="anaesthesia"')}</div><p class="small muted">${h(t('Demo devices: values are generated locally from the case. The import also reads values the device stored before the record was opened.'))}</p>${manualSample('anaesthesia', record.parameters)}` : '';
  const critical = `<h3>${h(t('Critical events'))}</h3>${record.critical.map(item => `<p class="or-warning">${r(item.label)} · ${app.stamp(item.time)} · ${h(item.by)}${item.note ? ` · ${h(item.note)}` : ''}</p>`).join('') || `<p class="small muted">${h(t('None recorded.'))}</p>`}${documentable(op) && may(canDocumentTheatre) ? `<form id="oc-critical" class="field-grid">${field('Critical event', searchableSelect('oc-critical-event', 'Critical event', config().criticalEvents.map(item => [item.id, r(item.label)]), ''))}${field('Note', input('oc-critical-note', 'Note', '', 'maxlength="200"'))}${app.timeField('oc-critical-time', 'Time', getDemoNow())}<div class="field"><span>&nbsp;</span><button type="submit" class="secondary-button">${h(t('Record critical event'))}</button></div></form>` : ''}`;
  const completion = record.completedAt ? `<p class="small">${h(t('Anaesthesia case completed by {name} on {date}.', { name: record.completedBy, date: app.stamp(record.completedAt) }))}</p>` : open ? `${missing.length ? `<p class="small or-warning">${h(t('Mandatory fields still missing'))}: ${missing.map(item => h(t(item))).join(', ')}${missing.some(item => item.startsWith('Anaesthesia ')) ? tabLink('times', 'Record the time on the Timestamps tab') : ''}</p>` : ''}<div class="row">${act('complete-anaesthesia', 'Complete anaesthesia case', true)}</div>` : '';
  return `${forms ? `<ul class="small">${forms}</ul>` : ''}${controls}${drugs}${parameters}${devices}${lineChart(samples, record.parameters, samples[0]?.time || op.start || getDemoNow(), samples.at(-1)?.time || getDemoNow())}${sampleTable(samples, record.parameters)}${critical}${completion}`;
}
// The operation note editor and its signed view. SIM17: in a combined operation a further surgeon writes their own note (oc-surgeon-note).
function noteEditor(op, note, id, hidden = false) {
  const main = id === 'oc-note', codes = new Map(config().services.map(item => [item.ncsp, item.label]));
  if (op.ncsp) codes.set(op.ncsp, op.label);
  const primary = note.primary || (main ? op.ncsp : '');
  const option = code => !code ? ['', '–'] : [code, h(code) + ' · ' + (codes.has(code) ? r(codes.get(code)) : h(procedureLabel(code, getLanguage()) || code))];
  const primaryOptions = [...new Set([primary, ...codes.keys()])].map(option);
  const secondaryOptions = [...new Set([...(note.secondary || []), ...codes.keys()])].filter(code => code !== primary).map(option);
  return `<form id="${id}" class="stack"${hidden ? ' hidden' : ''}>${field('Primary procedure', searchableSelect('oc-primary', 'Primary procedure', primaryOptions, primary, 'data-reference="ncsp-primary"'))}${field('Secondary procedures', searchableSelect('oc-secondary', 'Secondary procedures', secondaryOptions, note.secondary || [], 'multiple data-reference="ncsp"'))}
    ${field('Operation description', `<textarea data-rich-text id="oc-description" aria-label="${h(t('Operation description'))}" rows="5" maxlength="4000">${h(note.description || '')}</textarea>`)}${dictationButton('oc-description')}${main ? extraFields('Operation', note.fields, op.serviceId) : ''}<div class="row wrap"><button type="submit" class="secondary-button" data-oc-sign="false">${h(t('Save draft'))}</button><button type="submit" class="primary-button" data-oc-sign="true">${h(t('Sign operation note'))}</button></div></form>`;
}
const noteView = note => `<dl class="source-details"><dt>${h(t('Primary procedure'))}</dt><dd>${h(note.primary)}</dd><dt>${h(t('Secondary procedures'))}</dt><dd>${note.secondary.map(h).join(', ') || '–'}</dd><dt>${h(t('Operation description'))}</dt><dd>${richText(note.description)}</dd>${Object.keys(note.fields || {}).length ? `<dt>${h(t('Additional data'))}</dt><dd>${fieldValues(note.fields)}</dd>` : ''}<dt>${h(t('Status'))}</dt><dd>${note.signedAt ? h(t('Signed by {name} on {date}', { name: note.signedBy, date: app.stamp(note.signedAt) })) : h(t('Draft'))}</dd></dl>`;
function operationTab(op) {
  const note = op.note || {}, documenting = documentable(op), editable = !note.signedAt && documenting && may(canAdmit, op);
  const mine = (op.surgeonNotes || []).find(item => item.byId === user()?.id);
  const writes = note.signedAt && note.signedBy !== user()?.name && !mine?.signedAt && documenting && may(canAdmit, op);
  const surgeons = surgeonNotes(op).map(noteView).join('') + (!writes ? '' : mine ? noteEditor(op, mine, 'oc-surgeon-note') : `<div class="row">${addButton('Add my operation note', 'data-oc-add-note')}</div>${noteEditor(op, {}, 'oc-surgeon-note', true)}`);
  const noteBlock = (editable ? noteEditor(op, note, 'oc-note') : note.primary ? noteView(note) : `<p class="small muted">${h(t('No operation note yet.'))}</p>`) + surgeons;
  // Images and documents attached to this operation (Data exchange → Attach document or photo → Operation or procedure).
  const files = (app.state.interop?.attachments || []).filter(item => item.operationId === op.id && item.status === 'Current');
  const attached = files.length ? `<p class="small">${h(t('Attached: {titles}', { titles: files.map(item => recordText(item.title)).join(', ') }))}</p>` : '';
  const materials = op.materials.length ? `<div class="table-scroll"><table><thead><tr>${['Item', 'Type', 'Quantity', 'Lot', 'Serial number', 'Expiry date', 'Source'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${lowStock(config().materials).map(item => `<p class="small or-warning">${h(t('Low stock: {label} ({stock} left, minimum {minimum})', { label: recordText(item.label), stock: item.stock, minimum: item.minimum }))}</p>`).join('')}${op.materials.map(item => `<tr><td>${r(item.label)}${item.size ? ` · ${h(t('Implant size'))} ${h(item.size)}` : ''}${(item.warnings || []).map(warning => `<p class="or-warning" role="alert">${h(t(warning))}</p>`).join('')}</td><td>${r(item.kind)}</td><td>${item.quantity}</td><td>${item.noTraceReason ? h(t('Lot and serial not available: {reason}', { reason: item.noTraceReason })) : h(item.lot || '–')}${item.cycleId ? `<br><span class="small muted">${h(t('Sterile supply: cycle {cycle}, {status}', { cycle: item.cycleId, status: t(item.releaseStatus || 'Released') }))}</span>` : ''}</td><td>${h(item.serial || '–')}</td><td>${item.expiry ? app.date(noonOf(item.expiry), { year: 'numeric' }) : '–'}</td><td class="small">${h(t(item.source === 'scanner' ? 'Barcode scanner' : 'Manual entry'))} · ${h(item.by)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="small muted">${h(t('No materials recorded.'))}</p>`;
  const addMaterial = documentable(op) && may(canDocumentTheatre, op) ? `<form id="oc-scan" class="field-grid">${scanField('oc-barcode', 'Scan a barcode', { attributes: 'placeholder="(01)04012345000048(10)LOT" maxlength="60"' })}<div class="field"><span>&nbsp;</span><button type="submit" class="secondary-button">${h(t('Add scanned item'))}</button></div></form>
    <form id="oc-material" class="field-grid">${field('Item', searchableSelect('oc-item', 'Item', [...config().materials.map(item => [item.id, `${r(item.label)} · ${r(item.kind)}`]), ['other', h(t('Other implant (not in the catalogue)'))]], ''))}${field('Name of the other implant', input('oc-material-label', 'Name of the other implant', '', 'maxlength="120"'))}${field('Quantity', input('oc-quantity', 'Quantity', '1', 'type="number" min="1" max="50"'))}${field('Lot', input('oc-lot', 'Lot', '', 'maxlength="20"'))}${field('Serial number', input('oc-serial', 'Serial number', '', 'maxlength="20"'))}${field('Expiry date', input('oc-expiry', 'Expiry date', '', 'type="date"'))}${field('Implant size', input('oc-size', 'Implant size', '', 'maxlength="40"'))}<div class="choice-list"><label><input type="checkbox" id="oc-no-trace"/><span>${h(t('Lot and serial not available'))}</span></label></div>${field('Why lot and serial are not available', input('oc-no-trace-reason', 'Why lot and serial are not available', '', 'maxlength="200"'))}<div class="field"><span>&nbsp;</span><button type="submit" class="secondary-button">${h(t('Add item'))}</button></div></form>` : '';
  const missing = completionMissing(op);
  const gaps = readinessGaps(op, 'complete');
  const complete = op.status === 'In progress' && may(canAdmit, op) ? `${missing.length ? `<p class="small or-warning">${h(t('Still needed to complete the operation'))}: ${missing.map(item => h(t(item))).join(', ')}${missing.includes('Patient out of operating room') ? tabLink('times', 'Record the time on the Timestamps tab') : ''}</p>` : ''}${gaps.length ? `<p class="small or-warning">${h(t('Missing for theatre'))}: ${gaps.map(item => h(t(item))).join(', ')}${consentLink(gaps)}</p>${overrideField('Reason to complete with consent missing')}` : ''}<div class="row">${act('complete', 'Complete operation', true)}</div>` : '';
  return `${noteBlock}${attached}<h3>${h(t('Materials, instruments and implants'))}</h3>${materials}${addMaterial}${complete}`;
}
// SIM17: a patient still on the emergency board is admitted (ED departure) before moving to recovery or intensive care.
const emergencyHint = op => recordOf(op.patientId)?.patient.location.setting === 'Emergency' && !['Cancelled', 'Completed'].includes(op.status) ? `<p class="small or-warning">${h(t('The patient is still in the emergency department. Record the ED departure as Admitted to ward (the ward or ICU bed after the operation) before moving them to recovery or intensive care.'))}</p>` : '';
function recoveryDestination(op) {
  const record = recordOf(op.patientId), from = op.recoveryFrom;
  const intensive = ['icu', h(t('Intensive care'))];
  const returns = record?.patient.location.ward === 'Recovery'
    ? returnCases(op, data().operations, getDemoNow()).map(next => [`theatre:${next.id}`, `${h(t('Return to theatre'))} · ${h(next.id)} · ${r(next.label)}`]) : [];
  if (!from?.bed || record?.patient.location.ward !== 'Recovery') return select('oc-destination', 'Discharge to', [['ward', h(t('Back to the ward bed'))], intensive, ...returns], 'ward');
  const criteria = { config: app.state.orderConfig, bookings: app.state.wardBookings ?? app.state.bedBookings, day: today() };
  const beds = recoveryBeds(from, record, user(), { records: app.state.wardRecords ?? app.records(), bedStatuses: app.state.bedStatuses, capacity: app.state.capacity })
    .filter(bed => !bedPlacementProblem(record.patient, from.ward, bed.number, criteria));
  const options = beds.map(({ number }) => [`bed:${number}`, `${r(from.ward)} · ${h(t('Bed {number}', { number }))}`]);
  const original = beds.some(item => item.number === from.bed);
  if (!original) options.unshift(['', h(t('Choose a destination'))]);
  return searchableSelect('oc-destination', 'Discharge to', [...options, intensive, ...returns], original ? `bed:${from.bed}` : '') +
    (original ? '' : `<span class="small muted">${h(t('Original bed unavailable. Choose a ready bed or wait for cleaning.'))}</span>`);
}

function recoveryTab(op) {
  const editable = documentable(op) && may(canDocumentTheatre, op);
  const arrival = eventTime(op, 'recovery-arrival'), discharge = eventTime(op, 'recovery-discharge'), samples = op.anaesthesia.samples.filter(item => item.phase === 'recovery');
  if (!arrival && op.recoveryDestination === 'icu') return `<p class="small">${h(t('Went from the operating room straight to intensive care.'))}</p>`;
  const place = recordOf(op.patientId)?.patient.location;
  const moved = arrival && !discharge && op.recoveryFrom && place && place.ward !== 'Recovery';
  const steps = !editable ? '' : moved ? `<p class="small or-warning">${h(t('The patient was moved meanwhile. Open the transfer again.'))}</p>` : !arrival ? `<div class="field-grid">${app.timeField('oc-time', 'Time of the event', getDemoNow())}<div class="field"><span>&nbsp;</span><button type="button" class="primary-button" data-oc-event="recovery-arrival">${h(t('Arrived in recovery room'))}</button></div></div><p class="small muted">${h(t('An inpatient moves to a free recovery bed, and the recovery room service code is entered.'))}</p>`
    : !discharge ? `<div class="row wrap">${act('import', 'Import from patient monitor (demo)', false, 'data-device="monitor" data-phase="recovery"')}</div>${manualSample('recovery', recoveryParameters)}<div class="field-grid">${app.timeField('oc-time', 'Time of the event', getDemoNow())}${field('Discharge to', recoveryDestination(op))}<div class="field"><span>&nbsp;</span><button type="button" class="secondary-button" data-oc-event="recovery-discharge">${h(t('Discharged from recovery room'))}</button></div></div>` : '';
  return `${emergencyHint(op)}<p class="small">${h(t('Arrived in recovery room'))}: ${arrival ? app.stamp(arrival) : '–'} · ${h(t('Discharged from recovery room'))}: ${discharge ? `${app.stamp(discharge)} · ${op.recoveryDestination === 'theatre' ? h(t('Return to theatre')) + ' · ' + h(op.returnOperationId) : h(t(op.recoveryDestination === 'icu' ? 'Intensive care' : 'Back to the ward bed'))}` : '–'}</p>${steps}${lineChart(samples, recoveryParameters, samples[0]?.time || getDemoNow(), samples.at(-1)?.time || getDemoNow())}${sampleTable(samples, recoveryParameters)}`;
}
function summaryTab(op) {
  const record = op.anaesthesia, samples = record.samples.filter(item => item.phase === 'anaesthesia');
  const times = [...op.events.map(item => item.time), ...record.drugs.map(item => item.time), ...samples.map(item => item.time)].toSorted();
  const rows = [
    { label: t('Key events'), items: op.events.map(item => ({ time: item.time, label: t(eventLabel(op, timestampEvents.find(entry => entry.id === item.key) || { label: item.key })) })) },
    { label: t('Drugs'), className: 'or-drug', items: record.drugs.map(item => ({ time: item.time, label: `${recordText(item.drug)} ${decimalText(item.dose)} ${item.unit}` })) },
    { label: t('Critical events'), className: 'or-critical', items: record.critical.map(item => ({ time: item.time, label: recordText(item.label) })) },
  ];
  const history = previousAnaesthesia(op, data().operations);
  return `<p class="small muted">${h(t('Anaesthesia summary for {name}', { name: recordOf(op.patientId)?.patient.name || '' }))} · ${r(op.label)}</p>${times.length ? timeline(rows, times[0], times.at(-1)) : ''}
    <dl class="source-details"><dt>${h(t('Anaesthesia forms'))}</dt><dd>${record.forms.map(item => r(item.label)).join(' → ') || '–'}</dd><dt>${h(t('ASA class'))}</dt><dd>${h(op.assessment?.asa || '–')}</dd><dt>${h(t('Drug totals'))}</dt><dd>${drugTotals(op).map(item => `${r(item.drug)} ${h(decimalText(item.dose))} ${h(item.unit)}`).join(' · ') || '–'}</dd>
    <dt>${h(t('Calculated intervals'))}</dt><dd>${intervals(op).filter(row => row.minutes !== null).map(row => `${h(t(row.label))}: ${minutes(row.minutes)}`).join(' · ') || '–'}</dd><dt>${h(t('Service codes'))}</dt><dd>${op.services.map(item => `${h(item.code)} ${r(item.label)}`).join(' · ') || '–'}</dd>
    <dt>${h(t('Earlier anaesthesia summaries'))}</dt><dd>${history.map(item => `<button class="text-button" data-or-case="${h(item.id)}" data-or-tab-open="summary">${r(item.label)} · ${app.date(item.start, { year: 'numeric' })}</button>`).join(' ') || '–'}</dd></dl>
    ${lineChart(samples, record.parameters, samples[0]?.time || getDemoNow(), samples.at(-1)?.time || getDemoNow())}`;
}
const caseSection = (op, record, tab) => ({ plan: planTab, prep: prepTab, assessment: assessmentTab, times: timesTab, anaesthesia: anaesthesiaTab, operation: operationTab, recovery: recoveryTab, procedure: procedureTab, summary: summaryTab })[tab](op, record);
// Keep the tabs mounted and cache detached sections only for this open case.
// A save opens a fresh case from the server. Detached fields cannot interfere with form readers.
const caseDrafts = new WeakMap();
// Date pickers add a native proxy after the section renders. The visible field holds the draft value.
const sectionValues = section => JSON.stringify([...section.querySelectorAll('input:not([data-native-picker]), select, textarea')]
  .filter(field => !field.closest('.date-picker-popover')).map(field => [
  field.value, field.checked, field.multiple ? [...field.selectedOptions].map(option => option.value) : null,
]));
// A different tab can learn about a newer version while this editor is detached.
// Keep the original operation with the fields it rendered. A retry applies to one action only.
const sectionBaselines = new WeakMap();
function trackSection(section, operation) {
  sectionBaselines.set(section, { values: sectionValues(section), operation, retries: new Map() });
}
const sectionChanged = section => sectionValues(section) !== sectionBaselines.get(section)?.values;
const caseHasDraft = panel => panel.dataset.planDraft === 'true'
  || [panel.querySelector(':scope > .stack'), ...(caseDrafts.get(panel)?.values() || [])]
    .some(sectionChanged);

async function refreshCase(button) {
  const panel = app.dialog.querySelector('.or-case');
  if (!panel || app.dialog.hasAttribute('aria-busy')) return;
  const status = app.dialog.querySelector('[data-oc-refresh-status]');
  const draftMessage = t('Save your case edits before refreshing.');
  if (caseHasDraft(panel)) { status.textContent = draftMessage; return; }
  const id = panel.dataset.orId;
  button.disabled = true;
  status.textContent = '';
  try {
    const patientId = opById(id).patientId;
    const workspace = await app.api(`workspace?patient=${encodeURIComponent(patientId)}`);
    const operation = workspace.orIcu?.operations?.find(item => item.id === id && item.patientId === patientId);
    if (!app.dialog.open || !panel.isConnected) return;
    if (caseHasDraft(panel)) { status.textContent = draftMessage; return; }
    if (app.dialog.hasAttribute('aria-busy')) return;
    const operations = data().operations, index = operations.findIndex(item => item.id === id);
    if (index < 0 || operation?.id !== id) throw new Error();
    if (operation.version < operations[index].version) return;
    operations[index] = operation;
    planDraft = null;
    const top = app.dialog.scrollTop, body = app.dialog.querySelector('.dialog-body').scrollTop;
    openCase(id, app.state.orCaseTab);
    app.dialog.scrollTop = top;
    app.dialog.querySelector('.dialog-body').scrollTop = body;
    app.dialog.querySelector('[data-oc-refresh]').focus({ preventScroll: true });
    app.dialog.querySelector('[data-oc-refresh-status]').textContent = t('Case refreshed.');
  } catch {
    if (panel.isConnected) status.textContent = t('Could not refresh the case.');
  } finally { button.disabled = false; }
}
function switchSection(button) {
  const panel = button.closest('.or-case'), tab = button.dataset.ocTab;
  if (tab === app.state.orCaseTab) return;
  const op = opById(panel.dataset.orId), current = panel.querySelector(':scope > .stack');
  if (app.state.orCaseTab === 'plan') keepPlanDraft();
  const sections = caseDrafts.get(panel) || new Map();
  sections.set(app.state.orCaseTab, current);
  caseDrafts.set(panel, sections);
  let next = sections.get(tab);
  if (!next) {
    next = document.createElement('div');
    next.className = 'stack';
    next.innerHTML = caseSection(op, recordOf(op.patientId), tab);
  }
  const top = app.dialog.scrollTop, strip = panel.querySelector('.or-case-tabs'), link = !strip.contains(button);
  current.replaceWith(next);
  app.state.orCaseTab = tab;
  for (const item of strip.querySelectorAll('[data-oc-tab]')) item.setAttribute('aria-pressed', String(item.dataset.ocTab === tab));
  // A link to another section (e.g. Record consent) shows that section from its start.
  if (link) { button = strip.querySelector(`[data-oc-tab="${tab}"]`); strip.scrollIntoView({ block: 'start' }); }
  if (!sections.has(tab)) {
    upgradeSearchSelects(next);
    upgradeRichTextEditors(next);
    trackSection(next, op);
  }
  if (tab === 'plan') previewPlan();
  // A short section can otherwise clamp scrollTop and push the tab strip
  // down. Reserve just enough space below its contents to keep the anchor.
  next.style.minHeight = '';
  if (!link) app.dialog.scrollTop = top;
  if (!link && app.dialog.scrollTop < top) {
    next.style.minHeight = Math.ceil(next.offsetHeight + top - app.dialog.scrollTop) + 'px';
    app.dialog.scrollTop = top;
  }
  button.focus({ preventScroll: true });
}
export function openCase(id, tab = app.state.orCaseTab || 'plan') {
  const op = opById(id), record = op && recordOf(op.patientId);
  if (!op || !record) return;
  // SIM13 3X16: a procedure under local anaesthesia by the operator has no anaesthesia sections until an anaesthetist is booked.
  const tabs = caseTabs.filter(([key]) => closedAdmission(op, record) ? ['plan', 'summary'].includes(key)
    : needsAnaesthetist(op) || !['assessment', 'anaesthesia'].includes(key));
  if (!tabs.some(([key]) => key === tab)) tab = 'plan';
  app.state.orCaseTab = tab;
  const body = caseSection(op, record, tab);
  const hasPlanDraft = planDraft?.id === id && planChanged(op, planDraft.plan);
  app.openDialog(op.label, `<div class="or-case" data-or-id="${h(op.id)}" data-plan-draft="${Boolean(hasPlanDraft)}">${caseHeader(op, record)}<div class="segmented or-case-tabs" aria-label="${h(t('Case sections'))}">${tabs.map(([key, label]) => `<button type="button" data-oc-tab="${key}" aria-pressed="${tab === key}">${h(t(label))}</button>`).join('')}</div><div class="stack">${body}</div>${errorBox()}</div>`,
    `<span class="small" role="status" data-oc-refresh-status></span><button type="button" class="secondary-button" data-oc-refresh>${h(t('Refresh case'))}</button><button class="secondary-button" data-history="${h(op.id)}" data-history-type="operation" data-history-patient="${h(op.patientId)}">${h(t('Revision history'))}</button>`, 'Operation case', `operation:${id}`);
  const section = app.dialog.querySelector('.or-case > .stack');
  trackSection(section, op);
  if (tab === 'plan') previewPlan();
}
// Planning shows the conflicts of the draft plan before it is saved.
function previewPlan() {
  const box = app.dialog.querySelector('#oc-preview');
  if (!box) return;
  const op = opById(app.dialog.querySelector('[data-or-id]').dataset.orId);
  let plan;
  try { plan = readPlan(); draftPlan(plan, { config: config(), people: people(), category: op.category }); } catch { box.innerHTML = ''; return; }
  const conflicts = operationConflicts({ ...op, ...plan, status: 'Requested' }, { operations: data().operations, outpatient: app.state.outpatient, config: config(), people: people() });
  const proposed = { ...op, ...plan };
  const timing = h(t('Planned end {end} · Cleaning {minutes} min · Room available from {ready}', { end: app.stamp(endOf(proposed)), minutes: proposed.cleaning, ready: app.stamp(endOf(proposed, true)) }));
  box.innerHTML = `<p class="small"><strong>${timing}</strong></p>` + (conflicts.length ? `<div class="or-alert"><strong>${h(t('Conflicts with this plan'))}</strong>${conflicts.map(item => `<p>${h(translated(item))}</p>`).join('')}</div>` : `<p class="small">${h(t('No conflicts in the visible plan. All bookings are checked at confirmation.'))}</p>`);
}
const readPlan = () => ({ theatreId: value('oc-room'), start: app.readInputTime('#oc-start'), minutes: Number(value('oc-minutes')), surgeonId: value('oc-surgeon') || null, assistantIds: staffPickerValues(app.dialog, 'oc-assistants'), anaesthetistId: value('oc-anaesthetist') || null, nurseId: value('oc-nurse') || null, nurseName: value('oc-nurse-name'), equipmentIds: [...app.dialog.querySelectorAll('[name="oc-equipment"]:checked')].map(item => item.value), reason: value('oc-plan-reason') || '' });
const messages = { readmit: 'Operation linked to new admission', 'event-correct': 'Timestamp corrected.', 'specimen-correct': 'Specimen corrected and its pathology order updated.', 'specimen-remove': 'Specimen removed and its pathology order cancelled.', plan: 'Plan saved.', prepare: 'Preparation updated.', assess: 'Assessment saved.', approve: 'Operation approved.', confirm: 'Operation confirmed into the plan.', cancel: 'Operation cancelled.', premedicate: 'Premedication ordered.', event: 'Timestamp recorded.', checklist: 'Checklist updated.', form: 'Anaesthesia form set.', parameters: 'Parameters saved.', drug: 'Drug documented.', sample: 'Values added.', import: 'Device read.', critical: 'Critical event recorded.', 'complete-anaesthesia': 'Anaesthesia case completed.', note: 'Operation note saved.', material: 'Material recorded.', complete: 'Operation completed.' };
// Device values and pump entries of a case, to tell what an import added.
const deviceValueCount = op => (op?.anaesthesia?.samples || []).reduce((sum, item) => sum + Object.keys(item.values).length, 0) + (op?.anaesthesia?.drugs || []).length;
function caseAction(action, body, next = null) {
  const caseElement = app.dialog.querySelector('[data-or-id]');
  if (caseElement.dataset.conflictBlocked && !independentActions.includes(action)) return showError('The same part of the case changed. Copy your draft, then reopen the case to review it.');
  const tab = app.state.orCaseTab, section = caseElement.querySelector(':scope > .stack');
  const baseline = sectionBaselines.get(section);
  const op = baseline.retries.get(action) || baseline.operation;
  const noteForm = action === 'note' || action === 'surgeon-note' ? section.querySelector(`#oc-${action}`) : null;
  if (action === 'plan') planDraft = null; else keepPlanDraft();
  const scroll = [app.dialog, ...app.dialog.querySelectorAll('*')].filter(element => element.scrollTop || element.scrollLeft).map(element => [element, element.scrollTop, element.scrollLeft]);
  const dialogScroll = app.dialog.scrollTop, bodyScroll = app.dialog.querySelector('.dialog-body')?.scrollTop || 0;
  // Another action (e.g. Approve) redraws the case from the saved plan; equipment ticked but not yet saved stays ticked.
  const unsavedEquipment = action === 'plan' ? [] : [...app.dialog.querySelectorAll('#oc-plan [name="oc-equipment"]')].map(box => [box.value, box.checked]);
  const afterSave = () => {
    // A save in one section must not discard an unfinished assessment, count or operation note in another.
    const pending = new Map([...(caseDrafts.get(caseElement) || [])]
      .filter(([key, draft]) => key !== tab && sectionChanged(draft)));
    openCase(op.id, tab);
    const panel = app.dialog.querySelector('.or-case');
    if (pending.size && panel?.dataset.orId === op.id) caseDrafts.set(panel, pending);
    for (const [id, checked] of unsavedEquipment) { const box = app.dialog.querySelector(`#oc-plan [name="oc-equipment"][value="${CSS.escape(id)}"]`); if (box) box.checked = checked; }
    if (unsavedEquipment.length) previewPlan();
    if (action === 'import') {
      const added = deviceValueCount(opById(op.id)) - deviceValueCount(op);
      app.dialog.querySelector('.or-case')?.insertAdjacentHTML('afterbegin', `<p class="small" role="status">${h(added > 0 ? t('{count} new values imported.', { count: added }) : t('No new values.'))}</p>`);
    }
    app.dialog.scrollTop = dialogScroll;
    const body = app.dialog.querySelector('.dialog-body');
    if (body) body.scrollTop = bodyScroll;
    next?.();
  };
  app.saveChange(`operations/${encodeURIComponent(op.id)}/${action}`, { ...body, expectedVersion: op.version }, messages[action] || 'Procedure documentation saved.', { errorId: 'dialog-error', afterSave, onConflict: current => {
    if (!current) return;
    const list = data().operations, index = list.findIndex(item => item.id === op.id);
    const fields = { 'surgeon-note': ['note', 'ncsp', 'serviceId'], note: ['note', 'ncsp', 'serviceId', 'surgeonId'], counts: ['counts'], assess: ['assessment'], plan: ['theatreId', 'start', 'minutes', 'surgeonId', 'assistantIds', 'anaesthetistId', 'nurseId', 'nurseName', 'equipmentIds'], prepare: ['preparation'], checklist: ['checklists'] }[action];
    const savedNote = operation => action === 'note' ? operation.note : operation.surgeonNotes?.find(note => note.byId === user().id);
    const blocked = !fields || current.encounterId !== op.encounterId || current.status !== op.status || fields.some(key => JSON.stringify(current[key]) !== JSON.stringify(op[key]))
      || (action === 'surgeon-note' && JSON.stringify(savedNote(current)) !== JSON.stringify(savedNote(op)));
    if (index >= 0 && current.version >= list[index].version) list[index] = current;
    if (blocked) caseElement.dataset.conflictBlocked = 'true';
    else baseline.retries.set(action, current);
    const previous = caseElement.querySelector('[data-case-conflict]');
    previous?.remove();
    const details = document.createElement('div');
    details.dataset.caseConflict = '';
    details.className = 'or-alert';
    details.innerHTML = `<strong>${h(t('Latest saved case'))}</strong><p>${h(t(blocked ? 'The same part of the case changed. Copy your draft, then reopen the case to review it.' : 'Review the latest saved case before retrying your draft.'))}</p>${caseHeader(current, recordOf(current.patientId))}<details><summary>${h(t('Saved assessment and preparations'))}</summary><pre>${h(JSON.stringify({ assessment: current.assessment, preparation: current.preparation, checklists: current.checklists }, null, 2))}</pre></details>`;
    caseElement.querySelector('.or-case-tabs').insertAdjacentElement('beforebegin', details);
    for (const [element, top, left] of scroll) { element.scrollTop = top; element.scrollLeft = left; }
    if (noteForm) {
      noteForm.after(details);
      const currentNote = savedNote(current);
      if (currentNote?.primary) details.querySelector('p').insertAdjacentHTML('afterend', noteView(currentNote));
      if (!blocked) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'secondary-button';
        retry.dataset.ocRetryNote = '';
        retry.textContent = t(body.sign ? 'Retry signing operation note' : 'Retry saving operation note');
        retry.addEventListener('click', () => noteForm.requestSubmit(noteForm.querySelector(`[data-oc-sign="${body.sign}"]`)));
        details.querySelector('p').after(retry);
        retry.focus({ preventScroll: true });
      }
      details.scrollIntoView({ block: 'nearest' });
    }
  } });
}
function caseSubmit(form, submitter) {
  try {
    if (form.id === 'opx-protocol') return caseAction('protocol', { punctureSite: value('opx-punctureSite'), lesions: value('opx-lesions'), contrastMl: decimal(value('opx-contrastMl')), fluoroscopyDose: decimal(value('opx-fluoroscopyDose')), complications: value('opx-complications') });
    if (form.id === 'opx-implant') return caseAction('implant-instructions', { serial: value('opx-serial'), diagnosisCode: value('opx-diagnosis'), instructions: value('opx-instructions') });
    if (form.id === 'opx-care') return caseAction('post-care', { nurseId: value('opx-nurse'), bedRestHours: decimal(value('opx-bedRestHours')), punctureChecks: value('opx-punctureChecks'), antithrombotic: value('opx-antithrombotic') });
    if (form.id === 'opx-specimen') { const takenAt = app.readInputTime('#opx-taken'); return caseAction('specimens', { specimens: [{ site: value('opx-site'), side: value('opx-side'), container: value('opx-container'), material: value('opx-material'), examination: value('opx-examination'), ...(takenAt ? { takenAt } : {}) }] }); }
    if (form.id === 'opx-counts') return caseAction('counts', { phase: value('opx-count-phase'), ...Object.fromEntries(countItems.map(item => [item, value('opx-count-' + item) === '' ? null : Number(value('opx-count-' + item))])), explanation: value('opx-count-explanation') });
    if (form.id === 'opx-sterilise') return caseAction('sterilise', { itemId: value('opx-set'), lot: value('opx-lot'), destination: value('opx-destination'), note: '' });
    if (form.id === 'oc-plan') { const plan = readPlan(); draftPlan(plan, { config: config(), people: people(), category: opById(app.dialog.querySelector('[data-or-id]').dataset.orId).category }); return caseAction('plan', plan); }
    if (form.id === 'oc-assessment') {
      const body = { asa: value('oc-asa'), airway: value('oc-airway'), plannedForm: value('oc-planned-form'), plannedBlock: value('oc-planned-block'), risks: value('oc-risks'), recommendations: value('oc-recommendations'), fields: readFields('Assessment'), sign: submitter?.dataset.ocSign === 'true',
        mouthOpening: value('oc-mouth'), neckMovement: value('oc-neck'), dentition: value('oc-dentition'), lastSolids: app.readInputTime('#oc-last-solids'), lastClear: app.readInputTime('#oc-last-clear'), anticoagulant: value('oc-anticoagulant'), anticoagulantAt: app.readInputTime('#oc-anticoagulant-at'), morningMedicines: value('oc-morning') };
      draftAssessment(body, { config: config(), sign: body.sign });
      return caseAction('assess', body);
    }
    if (form.id === 'oc-drug') return caseAction('drug', { drug: value('oc-drug-name'), dose: decimal(value('oc-drug-dose')), unit: value('oc-drug-unit'), time: app.readInputTime('#oc-drug-time') });
    if (form.id === 'oc-parameters') return caseAction('parameters', { parameters: [...form.querySelectorAll('[name="oc-parameter"]:checked')].map(item => item.value) });
    if (form.id.startsWith('oc-sample-')) {
      const values = Object.fromEntries([...form.querySelectorAll('[data-oc-value]')].filter(item => item.value !== '').map(item => [item.dataset.ocValue, decimal(item.value)]));
      return caseAction('sample', { phase: form.dataset.phase, time: app.readInputTime(`#oc-sample-time-${form.dataset.phase}`), values });
    }
    if (form.id === 'oc-critical') return caseAction('critical', { eventId: value('oc-critical-event'), note: value('oc-critical-note'), time: app.readInputTime('#oc-critical-time') });
    if (form.id === 'oc-surgeon-note') return caseAction('surgeon-note', { primary: value('oc-primary'), secondary: [...form.querySelector('#oc-secondary').selectedOptions].map(item => item.value), description: app.dialog.querySelector('#oc-description').value, sign: submitter?.dataset.ocSign === 'true' });
    if (form.id === 'oc-note') return caseAction('note', { primary: value('oc-primary'), secondary: [...form.querySelector('#oc-secondary').selectedOptions].map(item => item.value), description: app.dialog.querySelector('#oc-description').value, fields: readFields('Operation', opById(app.dialog.querySelector('[data-or-id]').dataset.orId).serviceId), sign: submitter?.dataset.ocSign === 'true' });
    if (form.id === 'oc-scan' || form.id === 'oc-material') {
      const body = form.id === 'oc-scan' ? { source: 'scanner', barcode: value('oc-barcode'), quantity: 1 } : { source: 'manual', itemId: value('oc-item'), quantity: Number(value('oc-quantity')), lot: value('oc-lot'), serial: value('oc-serial'), expiry: value('oc-expiry') || null, ...(value('oc-item') === 'other' ? { label: value('oc-material-label') } : {}), ...(value('oc-size') ? { size: value('oc-size') } : {}), ...(app.dialog.querySelector('#oc-no-trace')?.checked ? { noTraceReason: value('oc-no-trace-reason') } : {}) };
      draftMaterial(body, config());
      return caseAction('material', body);
    }
  } catch (error) { showError(error.message); }
}
function caseClick(target) {
  const { dataset } = target;
  if ('ocAddNote' in dataset) { target.closest('.row').remove(); app.dialog.querySelector('#oc-surgeon-note').hidden = false; return; }
  if (dataset.opxTransfer) { try { const time = app.readInputTime(`#opx-sent-${dataset.opxIndex}`); return caseAction('specimen-transfer', { container: dataset.opxTransfer, ...(time ? { time } : {}) }); } catch (error) { return showError(error.message); } }
  if (dataset.ocNa) { try { const time = app.readInputTime(`#oc-prep-time-${dataset.ocNa}`); return caseAction('prepare', { itemId: dataset.ocNa, done: true, na: true, ...(time ? { time } : {}) }); } catch (error) { return showError(error.message); } }
  if (dataset.opxCorrect) {
    const index = dataset.opxCorrect, read = key => value(`opx-fix-${key}-${index}`), specimen = opById(app.dialog.querySelector('[data-or-id]').dataset.orId).specimens[index];
    return caseAction('specimen-correct', { container: specimen.container, specimen: { site: read('site'), side: read('side'), container: read('container'), material: read('material') }, reason: read('reason') });
  }
  // Two clicks: removing a row entered by mistake cancels its pathology order.
  if (dataset.opxRemove && !dataset.armed) { dataset.armed = '1'; target.textContent = t('Confirm removal: its pathology order is cancelled'); return; }
  if (dataset.opxRemove) return caseAction('specimen-remove', { container: dataset.opxRemove });
  if (dataset.ocTab) return switchSection(target);
  if (dataset.ocEvent) {
    // No silent "now": the time box must hold the actual time of the event.
    try {
      const time = app.readInputTime('#oc-time');
      if (!time) return showError('Enter the time of the event.');
      const event = { key: dataset.ocEvent, time };
      if (event.key === 'recovery-discharge') {
        const choice = value('oc-destination');
        if (!choice) return showError('Choose a destination');
        if (choice.startsWith('bed:')) { event.destination = 'ward'; event.wardBed = choice.slice(4); }
        else if (choice.startsWith('theatre:')) { event.destination = 'theatre'; event.returnOperationId = choice.slice(8); }
        else event.destination = choice;
      }
      if (event.key === 'out-room' && app.dialog.querySelector('#oc-out-destination')) event.destination = value('oc-out-destination');
      return caseAction('event', event);
    } catch (error) { return showError(error.message); }
  }
  if (dataset.ocCorrect) {
    try { return caseAction('event-correct', { key: dataset.ocCorrect, time: app.readInputTime(`#oc-correct-time-${dataset.ocCorrect}`), reason: value(`oc-correct-reason-${dataset.ocCorrect}`) }); } catch (error) { return showError(error.message); }
  }
  if (dataset.ocDrug) { const [drug, unit] = dataset.ocDrug.split('|'); app.dialog.querySelector('#oc-drug-name').value = drug; app.dialog.querySelector('#oc-drug-unit').value = unit; return app.dialog.querySelector('#oc-drug-dose').focus(); }
  const action = dataset.ocAction;
  if (action === 'readmit') {
    if (caseHasDraft(target.closest('.or-case'))) return showError('Save your plan changes before linking this admission.');
    return caseAction(action, { encounterId: dataset.encounter });
  }
  if (action === 'confirm' || action === 'complete') {
    const body = value('oc-override') ? { override: value('oc-override') } : {};
    // SIM13 2C12/3X11: Confirm first saves the room, time and team typed on the Planning tab, so an emergency is booked in one step.
    if (action === 'confirm' && app.dialog.querySelector('#oc-plan')) {
      try {
        const op = opById(app.dialog.querySelector('[data-or-id]').dataset.orId), plan = readPlan();
        if (planChanged(op, plan)) {
          draftPlan(plan, { config: config(), people: people(), category: op.category });
          return caseAction('plan', plan, () => caseAction('confirm', body));
        }
      } catch (error) { return showError(error.message); }
    }
    return caseAction(action, body);
  }
  if (action === 'cancel') return caseAction('cancel', { reasonId: value('oc-cancel-category') || undefined, reason: value('oc-cancel-reason') || undefined });
  if (action === 'premedicate') {
    try {
      const lines = [...app.dialog.querySelectorAll('[data-oc-premed-line]')].map(row => row.dataset.ocPremedLine).map(index => { const timing = value(`oc-premed-timing-${index}`); return { text: value(`oc-premed-text-${index}`), timing, ...(timing === 'time' ? { time: app.readInputTime(`#oc-premed-time-${index}`) } : {}) }; });
      return caseAction('premedicate', { setId: value('oc-premed'), ...(lines.length ? { items: lines } : {}) });
    } catch (error) { return showError(error.message); }
  }
  if (action === 'form') return caseAction('form', { formId: value('oc-form'), time: app.readInputTime('#oc-form-time') });
  if (action === 'import') return caseAction('import', { device: dataset.device, phase: dataset.phase });
  if (action) return caseAction(action, {});
}

// ---- Catalogue editor ----

// ---- Intensive care view ----
const icuRows = (patientId, kind) => data().icu.filter(item => item.patientId === patientId && item.kind === kind);
export function renderIcu() {
  const record = recordOf(app.state.patientId), patientId = record.patient.id, can = isIntensiveCare(record.patient) && may(canDocumentTheatre), now = Date.parse(getDemoNow());
  const vitals = (record.vitals || []).filter(item => item.status !== 'Entered in error' && Date.parse(item.time) > now - 24 * 3600000).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const asSamples = vitals.map(item => ({ time: item.time, values: { hr: item.values.heartRate, sbp: item.values.systolic, dbp: item.values.diastolic, spo2: item.values.spo2, rr: item.values.respiratoryRate } }));
  const flowsheet = vitals.length ? `<div class="table-scroll"><table><thead><tr>${['Time', 'Heart rate', 'Blood pressure', 'Respiratory rate', 'SpO₂', 'Temperature', newsApplies(record.patient) ? 'NEWS2' : 'Bedside PEWS', 'Source'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${(app.state.settings?.timelineDirection === 'oldest' ? vitals : vitals.toReversed()).map(item => `<tr><td>${app.time(item.time)}</td><td>${item.values.heartRate ?? ''}</td><td>${item.values.systolic ? `${item.values.systolic}/${item.values.diastolic}` : ''}</td><td>${item.values.respiratoryRate ?? ''}</td><td>${item.values.spo2 ?? ''}</td><td>${decimalText(item.values.temperature)}</td><td>${earlyWarningScore(item.values, record.patient, item.time)?.score ?? '–'}</td><td class="small">${h(t(item.source || 'Nursing observation round'))}</td></tr>`).join('')}</tbody></table></div>` : `<p class="small muted">${h(t('No observations in the last 24 hours.'))}</p>`;
  const binding = icuRows(patientId, 'monitorBinding').find(item => item.status === 'Linked');
  const pumps = icuRows(patientId, 'pumps').at(-1), support = (record.specialties || []).findLast(item => item.kind === 'respiratorySupport' && item.status === 'Active');
  const rass = (record.scores || []).filter(item => item.scoreId === 'rass' && item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
  const pumpTable = pumps ? `<p class="small muted">${h(t('Read at {time}', { time: app.stamp(pumps.time) }))}</p><div class="table-scroll"><table><thead><tr>${['Infusion', 'Running', 'Rate', 'Additives', 'Volume in the last hour'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${pumps.readings.map(item => `<tr><td>${r(item.name)}</td><td>${h(t(item.running ? 'Yes' : 'No'))}</td><td>${h(typeof item.rate === 'number' ? decimalText(item.rate) : '–')} ${h(t(item.unit))}</td><td>${(item.additives || []).map(additive => `${r(additive.label || additive.name || additive.id)} ${h(additive.amount)}${additive.mmol != null ? ` (${h(decimalText(additive.mmol))} mmol)` : ''}${additive.concentrationMmolL != null ? ` · ${h(decimalText(additive.concentrationMmolL))} mmol/L` : ''}`).join('<br>')}</td><td>${h(t('{volume} mL', { volume: decimalText(item.volumeLastHour) }))}</td></tr>`).join('')}</tbody></table></div>` : `<p class="small muted">${h(t('No pump readings yet.'))}</p>`;
  const scores = icuRows(patientId, 'tiss').toSorted((a, b) => b.date.localeCompare(a.date)), todayScore = scores.find(item => item.date === today());
  const report = scores;
  const levels = ['I', 'II', 'III', 'IV'].map(level => `${h(t('Class {level}', { level }))}: ${report.filter(item => item.level === level).length}`).join(' · ');
  const activities = icuRows(patientId, 'activity').filter(item => tallinnDate(item.time) === today());
  const chartEvents = record.events.filter(item => ['laboratory', 'imaging', 'procedure', 'medication'].includes(item.type) && tallinnDate(item.time) === today());
  const dayStart = tallinnTimeToISO(`${today()}T00:00`), dayEnd = tallinnTimeToISO(`${today()}T23:59`);
  const rows = [...activityCategories.map(category => ({ label: t(category), className: `or-${category.toLowerCase()}`, items: activities.filter(item => item.category === category).map(item => ({ time: item.time, label: recordText(item.label) })) })), { label: t('Orders and results'), items: chartEvents.map(item => ({ time: item.time, label: recordText(item.label) })) }];
  return `<div class="workspace-grid"><div class="stack">
    ${transfusionReactions(record, activeEncounter(record)?.id)}
    <section class="panel"><div class="panel-header wrap"><h2>${h(t('Monitoring (last 24 hours)'))}</h2>${can ? `<div class="row wrap">${binding ? `<span class="small">${r(binding.deviceLabel)}</span><button class="secondary-button" data-icu="monitor-unlink">${h(t('Unlink monitor'))}</button>` : `<button class="secondary-button" data-icu="monitor-link">${h(t('Link monitor'))}</button>`}<button class="secondary-button" data-icu="monitor" ${binding ? '' : 'disabled'}>${h(t('Import from bedside monitor (demo)'))}</button></div>` : ''}</div><div class="panel-body">${lineChart(asSamples, ['hr', 'sbp', 'dbp', 'spo2', 'rr'], asSamples[0]?.time || getDemoNow(), getDemoNow())}</div>${flowsheet}</section>
    ${fluidPanel(record, { compact: true, readOnly: !can })}
    <section class="panel"><div class="panel-header wrap"><h2>${h(t('Procedures, investigations and nursing today'))}</h2>${can ? `<button class="secondary-button" data-icu="activity">${h(t('Record activity'))}</button>` : ''}</div><div class="panel-body stack">${timeline(rows, dayStart, dayEnd)}${activities.map(item => `<p class="small">${app.time(item.time)} · ${h(t(item.category))} · ${r(item.label)}${item.note ? ` · ${h(item.note)}` : ''} · ${h(item.by)}</p>`).join('')}</div></section></div>
    <aside class="context-rail"><section class="panel"><div class="panel-header wrap"><h2>${h(t('TISS-76'))}</h2>${can ? `<button class="secondary-button" data-icu="tiss">${h(t('Score today'))}</button>` : ''}</div><div class="panel-body stack"><p>${todayScore ? h(t('{total} points · class {level}', { total: todayScore.total, level: todayScore.level })) : h(t('Not scored today.'))}</p>${scores.map(item => `<p class="small">${app.date(noonOf(item.date))}: ${h(t('{total} points · class {level}', { total: item.total, level: item.level }))} · ${h(item.by)}</p>`).join('')}</div></section>
    <section class="panel"><div class="panel-header wrap"><h2>${h(t('Respiratory support'))}</h2>${can ? `<div class="row wrap">${support ? `<button class="text-button" data-spc-edit="${h(support.id)}">${icon('edit')}${h(t('Change respiratory support'))}</button>` : addButton('Record respiratory support', 'data-spc-new="respiratorySupport"')}${addButton('RASS', 'data-pc-score="rass"')}${addButton('CAM-ICU', 'data-pc-score="camicu"')}</div>` : ''}</div><div class="panel-body">${rass ? `<p class="small">RASS ${h(String(rass.correction?.total ?? rass.total))} · ${app.stamp(rass.at)} · ${h(rass.by)}</p>` : ''}${respiratoryHistory(record)}</div></section>
    <section class="panel"><div class="panel-header wrap"><h2>${h(t('Infusion pumps'))}</h2>${can ? `<button class="secondary-button" data-icu="pumps">${h(t('Read infusion pumps (demo)'))}</button>` : ''}</div><div class="panel-body">${pumpTable}</div></section>
    <section class="panel"><div class="panel-header"><h2>${h(t('Care level report'))}</h2></div><div class="panel-body stack"><p class="small">${levels}</p>${report.map(item => `<p class="small">${app.date(noonOf(item.date))} · ${h(recordOf(item.patientId)?.patient.name || item.patientId)} · ${h(t('{total} points · class {level}', { total: item.total, level: item.level }))}</p>`).join('') || `<p class="small muted">${h(t('No scores yet.'))}</p>`}</div></section></aside></div>`;
}
function tissDialog() {
  const saved = icuRows(app.state.patientId, 'tiss').find(item => item.date === today());
  const groups = [4, 3, 2, 1].map(points => `<fieldset><legend>${h(t('{points} points', { points }))}</legend><div class="choice-list">${tissItems.filter(item => item.points === points).map(item => `<label><input type="checkbox" name="icu-tiss" value="${item.id}" data-points="${points}" ${saved?.items.includes(item.id) ? 'checked' : ''}/><span>${r(item.label)}</span></label>`).join('')}</div></fieldset>`).join('');
  app.openDialog('TISS-76', `<form id="icu-tiss-form" class="stack"><p class="small muted">${h(t('Therapeutic Intervention Scoring System (TISS-76), Estonian version. Score the interventions of today; class I under 10, II 10–19, III 20–39, IV 40 points or more.'))}</p><p id="icu-tiss-total" class="or-total"></p>${groups}${errorBox()}</form>`, footer('icu-tiss-form', 'Save score'), 'Intensive care');
  tissTotal();
}
function tissTotal() {
  const total = [...app.dialog.querySelectorAll('[name="icu-tiss"]:checked')].reduce((sum, item) => sum + Number(item.dataset.points), 0);
  app.dialog.querySelector('#icu-tiss-total').textContent = t('{total} points · class {level}', { total, level: tissClass(total) });
}
function activityDialog() {
  const options = activityCategories.flatMap(category => commonActivities[category].map(label => [`${category}|${label}`, `${h(t(category))} · ${r(label)}`]));
  app.openDialog('Record activity', `<form id="icu-activity-form" class="stack">${field('Activity', searchableSelect('icu-activity', 'Activity', [...options, ['other', h(t('Other…'))]], options[0][0]))}<div class="field-grid">${field('Category', select('icu-category', 'Category', activityCategories.map(item => [item, h(t(item))]), 'Procedure'))}${field('Other activity', input('icu-label', 'Other activity', '', 'maxlength="120"'))}</div>${app.timeField('icu-time', 'Time', getDemoNow())}${field('Note', input('icu-note', 'Note', '', 'maxlength="200"'))}${errorBox()}</form>`, footer('icu-activity-form', 'Save'), 'Intensive care');
}
function icuSubmit(form) {
  if (form.id === 'icu-monitor-link') { const deviceId = value('icu-monitor-device'), previous = app.state.orIcu.icu.find(item => item.kind === 'monitorBinding' && item.deviceId === deviceId); return app.saveChange(`icu/${encodeURIComponent(app.state.patientId)}/monitor-link`, { action: 'link', deviceId, wristband: value('icu-monitor-wristband'), expectedVersion: previous?.version || 0 }, 'Monitor linked.', { errorId: 'dialog-error' }); }

  const patientId = app.state.patientId;
  try {
    if (form.id === 'icu-tiss-form') {
      const body = { date: today(), items: [...form.querySelectorAll('[name="icu-tiss"]:checked')].map(item => item.value) };
      checkTiss(body);
      return app.saveChange(`icu/${encodeURIComponent(patientId)}/tiss`, body, 'TISS-76 score saved.', { errorId: 'dialog-error' });
    }
    const [category, label] = value('icu-activity') === 'other' ? [value('icu-category'), value('icu-label')] : value('icu-activity').split('|');
    const body = { category, label, time: app.readInputTime('#icu-time'), note: value('icu-note') };
    checkActivity(body);
    app.saveChange(`icu/${encodeURIComponent(patientId)}/activity`, body, 'Activity recorded.', { errorId: 'dialog-error' });
  } catch (error) { showError(error.message); }
}

export function installOrIcu(context) {
  app = context;
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./or-icu.css', import.meta.url).href }));
  const navigate = event => handleCalendarNavigation(event, 'theatre', ({ date }) => { view().date = date; app.render(); });
  const click = event => {
    if (navigate(event)) return;
    const target = event.target.closest('[data-oc-add-note], [data-or-tab], [data-or-mode], [data-or-case], [data-or-request], [data-oc-tab], [data-oc-event], [data-oc-action], [data-oc-drug], [data-oc-correct], [data-oc-na], [data-opx-transfer], [data-opx-remove], [data-opx-correct], [data-icu]');
    if (!target) return;
    const { dataset } = target, settings = view();
    if (dataset.orTab) { settings.tab = dataset.orTab; return app.render(); }
    if (dataset.orMode) { settings.mode = dataset.orMode; return app.render(); }
    if (dataset.orCase) {
      planDraft = null;
      openCase(dataset.orCase, dataset.orTabOpen);
      if (dataset.orTabOpen === 'prep') app.dialog.querySelector('[data-oc-prepare="fasting"]')?.scrollIntoView({ block: 'center' });
      return;
    }
    if (dataset.orRequest !== undefined) return requestDialog();
    if (dataset.icu === 'tiss') return tissDialog();
    if (dataset.icu === 'activity') return activityDialog();
    if (dataset.icu === 'monitor-link') return app.openDialog('Link bedside monitor', `<form id="icu-monitor-link" class="stack">${app.patientIdentity(recordOf(app.state.patientId).patient)}${field('Monitor', searchableSelect('icu-monitor-device', 'Monitor', monitorDevices.map(device => [device.id, r(device.label)])))}${scanField('icu-monitor-wristband', 'Wristband', { attributes: 'required' })}<p class="small muted">${h(t('Scan the wristband; in this demo type the record number {id}.', { id: app.state.patientId }))}</p>${errorBox()}</form>`, footer('icu-monitor-link', 'Link monitor'), 'Intensive care');
    if (dataset.icu === 'monitor-unlink') { const binding = icuRows(app.state.patientId, 'monitorBinding').find(item => item.status === 'Linked'); return app.saveChange(`icu/${encodeURIComponent(app.state.patientId)}/monitor-link`, { action: 'unlink', deviceId: binding.deviceId, expectedVersion: binding.version }, 'Monitor unlinked.'); }
    if (dataset.icu) return app.saveChange(`icu/${encodeURIComponent(app.state.patientId)}/${dataset.icu}`, {}, dataset.icu === 'monitor' ? 'Monitor values imported.' : 'Pump readings recorded.');
    caseClick(target);
  };
  app.root.addEventListener('click', click);
  app.root.addEventListener('change', navigate);
  app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('click', event => {
    const button = event.target.closest('[data-oc-refresh]');
    if (button) refreshCase(button);
  });
  app.root.addEventListener('keydown', event => { if (['Enter', ' '].includes(event.key) && event.target.matches?.('g[data-or-case]')) { event.preventDefault(); openCase(event.target.dataset.orCase); } });
  app.root.addEventListener('input', event => { if (event.target.id === 'or-implant-search') { view().query = event.target.value; app.render(); const field = app.root.querySelector('#or-implant-search'); field.focus(); field.setSelectionRange(field.value.length, field.value.length); } });
  app.dialog.addEventListener('change', event => {
    const { target } = event;
    if (target.id === 'or-patient' || target.id === 'or-encounter') {
      const fields = requestFields(value('or-patient'), target.id === 'or-encounter' ? target.value : null);
      if (target.id === 'or-patient') app.dialog.querySelector('#or-encounter-field').innerHTML = fields.encounter;
      app.dialog.querySelector('#or-diagnosis-field').innerHTML = fields.diagnosis;
    }
    if (target.id === 'or-priority') syncRequest();
    if (['or-patient', 'or-service'].includes(target.id)) { duplicateWarning(); syncRequest(); }
    // An optional actual time (e.g. when the site was marked) instead of the time of the tick; an unreadable time leaves the box as saved.
    const actual = selector => { try { return app.readInputTime(selector) || undefined; } catch (error) { showError(error.message); return null; } };
    // Each item has its own time box, so one actual time never carries over to the next tick.
    const optional = selector => app.dialog.querySelector(selector) ? actual(selector) : undefined;
    if (target.dataset.ocPrepare) {
      const id = target.dataset.ocPrepare, time = optional(`#oc-prep-time-${id}`), consent = target.checked && consentItems.includes(id) && app.dialog.querySelector(`#oc-consent-by-${id}`) ? { givenBy: value(`oc-consent-by-${id}`), ...(value(`oc-consent-by-${id}`) === consentGivers[2] ? {} : { method: value(`oc-consent-method-${id}`) }), ...(value(`oc-interpreter-${id}`) ? { interpreter: value(`oc-interpreter-${id}`) } : {}) } : {};
      if (time !== null) caseAction('prepare', { itemId: id, done: target.checked, time, ...consent }); else target.checked = !target.checked;
    }
    if (target.dataset.ocCheck) { const [checklistId, item] = target.dataset.ocCheck.split('|'), time = optional(`#oc-check-time-${checklistId}-${item}`); if (time !== null) caseAction('checklist', { checklistId, item: Number(item), done: target.checked, time }); else target.checked = !target.checked; }
    if (target.name === 'icu-tiss') tissTotal();
    if (target.closest('#oc-plan')) previewPlan();
    if (target.id === 'oc-premed') app.dialog.querySelector('#oc-premed-lines').innerHTML = premedicationLines(target.value);
  });
  app.dialog.addEventListener('submit', event => {
    const form = event.target;
    if (!/^(oc-|opx-|or-|icu-)/.test(form.id || '')) return;
    event.preventDefault();
    if (form.id === 'or-request-form') return saveRequest();
    if (form.id.startsWith('icu-')) return icuSubmit(form);
    caseSubmit(form, event.submitter);
  });
}
