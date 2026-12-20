import { showConflictReview } from './conflict-review.js';
import { installChemotherapy, courseFields, readCourseFields, courseContent, prescribeCourse, responsePanel, chemoDialog, responseDialog, anthracyclineDialog, submitChemotherapy } from './chemotherapy-view.js';
// R9 browser views: Infection control, Oncology (with the radiotherapy and registry mocks), the laboratory additions
// (work item details, quality markers, pathology case, analytics, archive, catalogues) and small hooks for the chart, tasks and medications.
import { t, recordText } from './i18n.js';
import { getDemoNow, tallinnDate, addDays, tests } from './model.js';
import { departments } from './wards.js';
import { isAdmin } from './care-teams.js';
import { getStaffItems } from './staff.js';
import { workItemTestIds, releasedStatuses, microText, micInputs, resultOwner } from './lab-results.js';
import * as io from './infection-oncology.js';
import { addButton, viewTabs, richText, h, r, field, searchableSelect, footer, errorBox, showError, icon, value, input, panel, select, selectOptions } from './views.js';
import { patientPicker } from './patient-search.js';
import { caseDetail } from './patient-case.js';
import { bloodBankList } from './medication-view.js';
import { encounterRows, activeEncounter } from './adt.js';
import { calendarNavigation, handleCalendarNavigation, calendarDays } from './scheduling.js';
// Stage groups are Roman numerals ("IV" is not the intravenous route); only "Not applicable" is text.
const stageText = stage => stage === 'Not applicable' ? t(stage) : stage;

let app = null;
const data = () => app.state.infectionOncology || { config: { versions: {}, ...io.seedConfig }, rows: [], cultures: [] };
const config = () => data().config;
const rowsOf = (type, patientId) => data().rows.filter(row => row.type === type && (!patientId || row.patientId === patientId));
const user = () => app.state.currentUser;
const recordOf = id => app.records().find(item => item.patient.id === id);
const nameOf = id => recordOf(id)?.patient.name || id;
const view = () => (app.state.io ||= { infection: 'worklist', oncology: 'patient', lab: 'worklist', period: 90, patientId: null });
const isolates = () => io.isolatesFrom(data().cultures);
// SIM16: alert organisms and positive PCR detections (influenza), which propose a register entry.
const alertIsolates = () => io.isolatesFrom([...data().cultures, ...(data().detections || [])]);
// A detection names its test (Influenza A/B RNA (PCR)); an isolate its organism.
const organismText = item => item.testId ? r(tests[item.testId].label) : `<em>${r(labelOf(io.organisms, item.organismId))}</em>`;
const labelOf = (list, id) => list.find(item => item.id === id || item.code === id)?.label || id;
const plainList = list => list.map(item => [item, r(item)]);
const table = (heads, body) => `<div class="table-scroll"><table><thead><tr>${heads.map(item => `<th>${h(t(item))}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
const empty = text => `<p class="empty">${h(t(text))}</p>`;
const day = value => value ? app.date(value.length === 10 ? value + 'T12:00:00Z' : value, { year: 'numeric' }) : '–';
const by = row => `${h(row.by)} · ${app.stamp(row.at)}`;
// Register entry extras: first detection, carriage sites and note.
const entryDetails = row => [row.firstDetected && `${h(t('First detected'))} ${h(row.firstDetected)}`, row.sites && `${h(t('Carriage sites'))}: ${h(row.sites)}`, row.note && h(row.note)].filter(Boolean).map(text => `<p class="small muted">${text}</p>`).join('');
const patientButton = id => `<button class="source-link" data-patient="${h(id)}">${h(nameOf(id))}</button>${app.state.unseen?.infection?.includes(id) ? ` <span class="badge amber">${h(t('New'))}</span>` : ''}`;
const sirBadge = sir => `<span class="badge ${sir === 'R' ? 'news-high' : sir === 'I' ? 'amber' : 'teal'}">${sir}</span>`;
const microCtx = () => ({ h: app.h, num: app.num });
// Saves through the app; the dialog reopens after a save when reopen is given.
const send = (path, body, message, reopen) => app.saveChange(path, body, message, { errorId: 'dialog-error', afterSave: reopen });

// ---- Chart, tasks and medication hooks ----
export function infectionBadge(patientId) {
  const active = io.activeInfections(patientId, data().rows);
  // An alert organism released in the last 30 days and not yet in the register still warns in the header.
  const unregistered = [...new Set(alertIsolates().filter(item => item.patientId === patientId && item.alerts.length && !inRegister(item) && Date.parse(item.time) > Date.parse(getDemoNow()) - 30 * 86400000).flatMap(item => item.alerts))];
  if (!active.length) return unregistered.length ? `<button class="badge news-high io-badge" data-io-status="${h(patientId)}" title="${h(`${t('Alert organism, not in the register')}: ${unregistered.map(id => recordText(io.agentLabel(id))).join(', ')}`)}">${unregistered.map(id => r(io.agentShort(id))).join(', ')}</button>` : '';
  // Keep each precaution paired with its organism, including when multiple types are active.
  const detail = active.map(row => {
    const isolation = row.isolation === 'None' ? '' : ` · ${t(`${row.isolation} isolation`)}`;
    return `${recordText(io.agentLabel(row.agentId))} (${t(row.kind)}${isolation})`;
  }).join(', ');
  const label = h(`${t('Infection and carrier status')}: ${detail}${active.some(row => row.isolation !== 'None') ? ` · ${t('single room')}` : ''}`);
  return `<button class="badge news-high io-badge" data-io-status="${h(patientId)}" title="${label}" aria-label="${label}">${[...new Set(active.map(row => r(io.agentShort(row.agentId))))].join(', ')}</button>`;
}
// SIM16 4d2: isolation ends where the header shows it: the register entries, and the Patient details precautions of the open chart.
const endButton = row => io.canRecordInfection(user()) && row.status === 'Active' && io.activeInfections(row.patientId, [row]).length ? `<button class="text-button" data-io-end="${h(row.id)}">${icon('edit')}${h(t('End or correct'))}: ${r(io.agentLabel(row.agentId))}</button>` : '';
function precautions(patientId) {
  const rows = caseDetail(recordOf(patientId).patient, 'isolation');
  if (!rows.length) return '';
  const edit = io.canRecordInfection(user()) && patientId === app.chartPatientId() ? ` <button type="button" class="text-button" data-edit-detail="isolation">${icon('edit')}${h(t('Change {field}', { field: t('Isolation precautions') }))}</button>` : '';
  return `<p class="small">${h(t('Isolation precautions'))}: ${rows.map(row => [t(`${row.category} isolation`), row.reason].filter(Boolean).map(h).join(' · ')).join(', ')}${edit}</p>`;
}
function statusDialog(patientId) {
  const own = rowsOf('infection', patientId), cultures = alertIsolates().filter(item => item.patientId === patientId && item.alerts.length);
  app.openDialog('Infection and carrier status', `${app.patientIdentity(recordOf(patientId).patient)}${own.length ? table(['Agent', 'Status', 'Isolation', 'Start', 'Until', 'Recorded by'], own.map(row => `<tr><td>${r(io.agentLabel(row.agentId))}${entryDetails(row)}</td><td>${h(t(row.kind))}${row.status === 'Entered in error' ? ` <span class="badge neutral">${h(t('Entered in error'))}</span>` : ''}</td><td>${h(t(row.isolation))}</td><td>${app.stamp(row.from)}</td><td>${row.to ? app.stamp(row.to) : '–'}</td><td>${by(row)}</td></tr>`).join('')) + (own.some(endButton) ? `<p class="row wrap">${own.map(endButton).join('')}</p>` : '') : empty('No infection or carrier status recorded.')}${precautions(patientId)}${cultures.length ? `<h3>${h(t('Positive detections'))}</h3>${table(['Date', 'Material', 'Organism', 'Alert organism', ''], cultures.map(item => `<tr><td>${day(item.time)}</td><td>${r(item.material)}</td><td>${organismText(item)}</td><td>${item.alerts.map(id => r(io.agentLabel(id))).join(', ')}</td><td>${registerLink(item.resultId)}</td></tr>`).join(''))}` : ''}<details><summary>${h(t('Hygiene book'))}</summary>${hygieneSections()}</details>`);
}
export function preventionTasks() {
  if (!io.canRecordInfection(user())) return '';
  const open = rowsOf('bundle').filter(row => row.items.some(item => !item.doneAt));
  if (!open.length) return '';
  return `<section class="panel"><div class="panel-header"><h2>${h(t('Infection prevention bundles'))}</h2></div><div class="work-task-list">${open.map(bundleBlock).join('')}</div></section>`;
}
const bundleBlock = row => `<article class="work-task"><div><strong>${patientButton(row.patientId)}</strong><p class="small muted">${row.reasons.map(item => h(t(item))).join(', ')}</p>${row.items.map((item, index) => `<label class="check-row"><input type="checkbox" data-io-bundle-item="${h(row.id)}|${index}" ${item.doneAt ? 'checked' : ''}/><span>${h(t(item.label))}${item.doneAt ? ` <small class="muted">${h(item.doneBy)} · ${app.stamp(item.doneAt)}</small>` : ''}</span></label>`).join('')}</div></article>`;
export function guidelineLinks() {
  const links = config().guidelines;
  return links.length ? `<details class="small io-guidelines"><summary>${h(t('Antimicrobial treatment guidelines'))}</summary><p>${links.map(item => `<a href="${h(item.url)}" target="_blank" rel="noopener noreferrer">${r(item.label)}</a>`).join(' · ')}</p></details>` : '';
}
// Lab results module: cultures in the selected visit, grouped by specimen material.
export function microbiologyPanel(patientId) {
  const results = encounterRows(data().cultures.filter(row => row.patientId === patientId), app.state.encounterId).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
  if (!results.length) return '';
  const groups = [...new Set(results.map(row => row.micro.material))];
  return panel('Microbiology', groups.map(material => `<h3>${r(material)}</h3>${results.filter(row => row.micro.material === material).map(row => `<div class="io-culture"><p class="small muted">${app.stamp(row.time)} · ${r(row.label)}${row.external ? ` · ${h(row.external.lab)}` : ''} · ${h(t(row.status))}</p>${microText(microCtx(), row.micro, recordOf(row.patientId)?.patient)}${registerLink(row.id)}</div>`).join('')}`).join(''));
}

// ---- Infection control ----
export function infectionActions() {
  return io.canRecordInfection(user()) ? addButton('Add register entry', 'data-io-register=""') : '';
}
const segmented = (attr, tabs, current, label) => `<div class="segmented" aria-label="${h(t(label))}">${tabs.map(([id, text]) => `<button data-${attr}="${id}" aria-pressed="${current === id}">${h(t(text))}</button>`).join('')}</div>`;
const infectionViews = [['worklist', 'Worklist', 'clipboard'], ['register', 'Infection register', 'microbe'], ['microbiology', 'Microbiology', 'lab'], ['statistics', 'Statistics', 'chart'], ['notifications', 'Notifiable diseases', 'send'], ['hygiene', 'Hygiene book', 'note']];
export const infectionTabs = () => viewTabs('io-tab', infectionViews, view().infection, 'Infection control views');
export function renderInfection() {
  const settings = view();
  const body = { worklist: infectionWorklist, register: register, microbiology: microbiologyByWard, statistics: statistics, notifications: notifications, hygiene: hygiene }[settings.infection]();
  return body;
}
const inRegister = isolate => data().rows.some(row => io.registerCovers(row, isolate));
// The open suspected or carrier entry a clinical alert isolate should change to infection.
// SIM12 4I11: an alert-organism result links to the register: its entry, or "Add to register" prefilled from the culture.
export const registerLink = resultId => {
  const isolate = alertIsolates().find(item => item.resultId === resultId && item.alerts.length);
  if (!isolate) return '';
  if (inRegister(isolate)) return `<span class="badge teal">${h(t('In the infection register'))}</span>`;
  return io.canRecordInfection(user()) ? `<button class="secondary-button" data-io-register="${h([isolate.patientId, isolate.alerts[0], isolate.resultId, isolate.time].join('|'))}">${h(t(toUpgrade(isolate) ? 'Change carrier status to infection' : 'Add to register'))}</button>` : '';
};
const toUpgrade = item => io.replacedEntry(data().rows, item.patientId, { agentId: item.alerts[0], kind: /screening/.test(item.material) ? 'Carrier' : 'Infection' });
// Admission status for the isolation list: ward and bed of an active inpatient stay, else not admitted.
const admission = patientId => { const record = recordOf(patientId), stay = record?.encounters.find(item => item.type === 'Inpatient' && item.status === 'Active'); return stay ? { stay, text: [record.patient.location?.ward, record.patient.location?.bed].filter(Boolean).map(r).join(' · ') || h(t('Admitted')) } : null; };
const pendingNotifications = () => {
  const candidates = io.notificationCandidates(app.records(), rowsOf('notification'));
  return panel('Notifiable diagnoses awaiting notification', candidates.length ? candidates.map(item => `<p class="small">${patientButton(item.patientId)} · ${h(item.code)} <button class="text-button" data-io-notify="${h(item.patientId + '|' + item.code)}">${h(t('Notify a disease'))}</button></p>`).join('') : empty('No notifications pending.'));
};
function worklistRows() {
  const alerts = alertIsolates().filter(item => item.alerts.length && !inRegister(item));
  const candidates = io.haiCandidates(isolates(), app.records(), rowsOf('hai'));
  const courses = rowsOf('course'), bundles = rowsOf('bundle');
  const risky = app.records().map(record => ({ record, reasons: io.highRiskReasons(record, courses) })).filter(item => item.reasons.length && !bundles.some(row => row.patientId === item.record.patient.id && row.items.some(entry => !entry.doneAt)));
  const isolation = rowsOf('infection').filter(row => io.activeInfections(row.patientId, [row]).length);
  return { alerts, candidates, bundles, risky, isolation };
}
// Every patient on the infection control worklist, for the sidebar's count of patients not yet opened.
export function infectionWorklistPatients() {
  const { alerts, candidates, risky, isolation } = worklistRows();
  return [...new Set([...io.notificationCandidates(app.records(), rowsOf('notification')).map(item => item.patientId), ...alerts.map(item => item.patientId),
    ...candidates.map(item => item.isolate.patientId), ...risky.map(item => item.record.patient.id), ...isolation.map(row => row.patientId)])];
}
function infectionWorklist() {
  const can = io.canRecordInfection(user()), { alerts, candidates, bundles, risky, isolation } = worklistRows();
  return pendingNotifications() + panel('Positive detections without a register entry', alerts.length ? table(['Date', 'Patient', 'Ward', 'Material', 'Organism', 'Alert organism', ''], alerts.map(item => `<tr><td>${day(item.time)}</td><td>${patientButton(item.patientId)}</td><td>${r(item.ward)}</td><td>${r(item.material)}</td><td>${organismText(item)}</td><td>${item.alerts.map(id => `<span class="badge news-high">${r(io.agentLabel(id))}</span>`).join(' ')}</td><td>${can ? `<button class="text-button" data-io-register="${h([item.patientId, item.alerts[0], item.resultId, item.time].join('|'))}">${h(t(toUpgrade(item) ? 'Change carrier status to infection' : 'Add to register'))}</button>` : ''}</td></tr>`).join('')) : empty('No new alert organisms.'))
    + panel('Proposed hospital-acquired infections', `<p class="small muted">${h(t('A clinical culture taken 48 hours or more after admission proposes a case for assessment.'))}</p>${candidates.length ? table(['Date', 'Patient', 'Material', 'Organism', 'Hours after admission', 'Proposed type', ''], candidates.map(item => `<tr><td>${day(item.isolate.time)}</td><td>${patientButton(item.isolate.patientId)}</td><td>${r(item.isolate.material)}</td><td><em>${r(labelOf(io.organisms, item.isolate.organismId))}</em></td><td>${item.hours}</td><td>${h(t(item.type))}</td><td>${can ? `<button class="text-button" data-io-hai="${h(item.isolate.id)}">${h(t('Assess'))}</button>` : ''}</td></tr>`).join('')) : empty('No cases to assess.')}`, can ? `<button class="secondary-button" data-io-hai="">${h(t('Record a case'))}</button>` : '')
    + panel('High-risk patients', `${risky.length ? table(['Patient', 'Reason', ''], risky.map(item => `<tr><td>${patientButton(item.record.patient.id)}</td><td>${item.reasons.map(reason => h(t(reason))).join(', ')}</td><td>${can ? `<button class="text-button" data-io-bundle="${h(item.record.patient.id)}">${h(t('Start prevention bundle'))}</button>` : ''}</td></tr>`).join('')) : empty('No high-risk patients without a prevention bundle.')}${bundles.filter(row => row.items.some(item => !item.doneAt)).map(bundleBlock).join('')}`)
    + panel('Active infection register entries', isolation.length ? table(['Patient', 'Admission', 'Agent', 'Status', 'Isolation', 'Start', 'Planned end', ''], isolation.map(row => ({ row, stay: admission(row.patientId) })).toSorted((a, b) => !!b.stay - !!a.stay).map(({ row, stay }) => `<tr><td>${patientButton(row.patientId)}</td><td>${stay ? stay.text + (io.carrierScreeningDue(row, stay.stay, data().cultures) ? `<p class="small"><span class="badge amber">${h(t('Admission screening swabs due'))}</span> ${h(t('Arrange a single room and {type} precautions.', { type: t(row.isolation) }))}${row.sites ? ` · ${h(row.sites)}` : ''}</p>` : '') : `<span class="muted">${h(t('Not admitted'))}</span>`}</td><td>${r(io.agentLabel(row.agentId))}</td><td>${h(t(row.kind))}</td><td>${h(t(row.isolation))}</td><td>${app.stamp(row.from)}</td><td>${row.to ? app.stamp(row.to) : '–'}</td><td>${can && row.kind !== 'Exposed contact' ? `<button class="text-button" data-io-contacts="${h(row.id)}">${h(t('Room contacts'))}</button>` : ''}</td></tr>`).join('')) : empty('No active infection register entries.'));
}
function register() {
  const can = io.canRecordInfection(user()), list = rowsOf('infection').toSorted((a, b) => Date.parse(b.from) - Date.parse(a.from));
  return panel('Infection and carrier register', list.length ? table(['Patient', 'Agent', 'Status', 'Isolation', 'Start', 'Until', 'Recorded by', ''], list.map(row => `<tr><td>${patientButton(row.patientId)}</td><td>${r(io.agentLabel(row.agentId))}${entryDetails(row)}</td><td>${h(t(row.kind))}${row.status === 'Entered in error' ? ` <span class="badge neutral">${h(t('Entered in error'))}</span>` : ''}</td><td>${h(t(row.isolation))}</td><td>${app.stamp(row.from)}</td><td>${row.to ? app.stamp(row.to) : '–'}</td><td>${by(row)}</td><td>${io.canReviewRoomHistory(user()) && row.status === 'Active' && row.kind !== 'Exposed contact' ? `<button class="text-button" data-io-contacts="${h(row.id)}">${h(t('Room contacts'))}</button>` : ''}${can && row.status === 'Active' ? `<button class="text-button" data-io-end="${h(row.id)}">${icon('edit')}${h(t('End or correct'))}</button>` : ''}</td></tr>`).join('')) : empty('No entries yet.'));
}
function microbiologyByWard() {
  const list = isolates(), wards = [...new Set(list.map(item => item.ward))].sort();
  const drugs = item => Object.entries(item.susceptibility).filter(([, entry]) => entry.sir !== 'S').map(([id, entry]) => `${r(labelOf(io.antibiotics, id))} ${sirBadge(entry.sir)}`).join(' ');
  return panel('Positive detections by ward', wards.length ? wards.map(ward => `<h3>${r(ward || '–')}</h3>${table(['Date', 'Patient', 'Material', 'Organism', 'Amount', 'Not susceptible', 'Alert organism'], list.filter(item => item.ward === ward).toSorted((a, b) => a.material.localeCompare(b.material) || Date.parse(b.time) - Date.parse(a.time)).map(item => `<tr><td>${day(item.time)}</td><td>${patientButton(item.patientId)}</td><td>${r(item.material)}</td><td><em>${r(labelOf(io.organisms, item.organismId))}</em></td><td>${item.quantity ? r(item.quantity) : "–"}</td><td>${drugs(item) || '–'}</td><td>${item.alerts.map(id => r(io.agentLabel(id))).join(', ')}</td></tr>`).join(''))}`).join('') : empty('No positive cultures.'));
}
function statistics() {
  const settings = view(), to = tallinnDate(getDemoNow()), from = addDays(to, 1 - settings.period), list = isolates();
  const periods = segmented('io-period', [['30', '30 days'], ['90', '90 days'], ['365', '12 months']], String(settings.period), 'Period');
  const prevalence = io.prevalence(list, { from, to }), gram = io.antibiogram(list, { from, to }), hai = io.haiSummary(rowsOf('hai'));
  return `<div class="row wrap io-tabs">${periods}<span class="small muted">${h(t('From {from} to {to}', { from: day(from), to: day(to) }))}</span></div>`
    + panel('Prevalence of pathogens', prevalence.length ? table(['Organism', 'Ward', 'Isolates', 'Patients', 'With alert resistance'], prevalence.map(row => `<tr><td><em>${r(labelOf(io.organisms, row.organismId))}</em></td><td>${r(row.ward)}</td><td>${row.isolates}</td><td>${row.patients}</td><td>${row.alerts}</td></tr>`).join('')) : empty('No isolates in this period.'))
    + panel('Cumulative antibiogram', `<p class="small muted">${h(t('First isolate per patient and organism. MIC50 and MIC90 in mg/L; S, I and R from the demo breakpoints.'))}</p>${gram.map(row => `<h3><em>${r(row.organism.label)}</em> · ${h(t('{count} isolates', { count: row.isolates }))}</h3>${table(['Antibiotic', 'Tested', 'S', 'I', 'R', '% susceptible', 'MIC50', 'MIC90'], row.drugs.filter(item => item.tested).map(item => `<tr><td>${r(labelOf(io.antibiotics, item.id))}</td><td>${item.tested}</td><td>${item.S}</td><td>${item.I}</td><td>${item.R}</td><td>${item.percentS} %</td><td>${app.num(item.mic50)}</td><td>${app.num(item.mic90)}</td></tr>`).join(''))}`).join('') || empty('No isolates in this period.')}`)
    + panel('Hospital-acquired infections by ward and month', hai.length ? table(['Ward', 'Month', 'Confirmed cases', 'Device-associated', 'Types'], hai.map(row => `<tr><td>${r(row.ward)}</td><td>${h(row.month)}</td><td>${row.cases}</td><td>${row.deviceAssociated}</td><td>${Object.entries(row.types).map(([type, count]) => `${h(t(type))} ${count}`).join(', ')}</td></tr>`).join('')) : empty('No confirmed cases.'));
}
function notifications() {
  const list = rowsOf('notification').toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return panel('Notifiable communicable diseases', `<p class="small muted">${h(t('Reports go to the Health Board register. Demo: nothing leaves this computer; the answer is simulated.'))}</p>${list.length ? table(['Patient', 'Disease', 'Onset', 'Certainty', 'Status', 'Reference', 'Reported by'], list.map(row => `<tr><td>${patientButton(row.patientId)}</td><td>${h(row.code)} · ${r(labelOf(io.notifiableDiseases, row.code))}</td><td>${day(row.onset)}</td><td>${h(t(row.certainty))}</td><td><span class="badge ${row.status === 'Accepted' ? 'teal' : 'news-high'}">${h(t(row.status))}</span>${row.error ? `<p class="small">${h(t(row.error))}</p>` : ''}</td><td>${h(row.reference || '–')}</td><td>${by(row)}</td></tr>`).join('')) : empty('No notifications sent.')}`, io.canTreat(user()) ? addButton('Notify a disease', 'data-io-notify=""') : '');
}
const hygieneSections = () => config().hygiene.map(item => `<div class="report-block"><div class="eyebrow">${r(item.title)}</div><p>${r(item.text)}</p></div>`).join('');
function hygiene() {
  const edit = key => isAdmin(user()) ? `<button class="secondary-button" data-io-catalogue="${key}">${icon('edit')}${h(t('Edit catalogue'))}</button>` : '';
  return panel('Hygiene book', hygieneSections(), edit('hygiene')) + panel('Antimicrobial treatment guidelines', `<ul>${config().guidelines.map(item => `<li><a href="${h(item.url)}" target="_blank" rel="noopener noreferrer">${r(item.label)}</a></li>`).join('')}</ul>`, edit('guidelines'));
}
// Register entry: blank, or prefilled from a positive detection ("patientId|agentId|resultId|time"), or for a room contact
// ("patientId|agentId||time|Exposed contact|note").
function registerDialog(prefill) {
  const [patientId = app.chartPatientId(), agentId = 'mrsa', resultId = '', time = getDemoNow(), status = '', note = ''] = prefill ? prefill.split('|') : [];
  const agent = io.agents.find(item => item.id === agentId), isolate = alertIsolates().find(item => item.resultId === resultId && item.alerts.includes(agentId));
  // A clinical culture (blood, stool toxin…) is an infection; only a screening swab is carriage.
  const kind = status || (isolate && !/screening/.test(isolate.material) ? 'Infection' : 'Carrier'), replaced = io.replacedEntry(data().rows, patientId, { agentId, kind });
  app.openDialog('Infection or carrier status', `<form id="io-register-form" class="stack" data-result="${h(resultId)}">${patientPicker('io-patient', 'Patient', app.records(), patientId)}${replaced ? `<p class="feedback warning">${h(t('Saving closes the open {status} entry for this agent; isolation continues.', { status: t(replaced.kind) }))}</p>` : ''}<div class="field-grid">${field('Agent', searchableSelect('io-agent', 'Agent', io.agents.map(item => [item.id, r(item.label)]), agentId))}${field('Status', select('io-kind', 'Status', io.statusKinds.map(item => [item, h(t(item))]), kind))}${field('Isolation', select('io-isolation', 'Isolation', io.isolationTypes.map(item => [item, h(t(item))]), agent?.isolation))}</div><div class="field-grid">${app.timeField('io-from', 'Start', Math.min(Date.parse(time), Date.parse(getDemoNow())))}<label class="field">${h(t('Planned end (optional)'))}<input id="io-to" type="date" aria-label="${h(t('Planned end (optional)'))}"/></label></div><div class="field-grid">${field('First detected (year, month or date)', input('io-first', 'First detected (year, month or date)', '', 'maxlength="10" placeholder="2025-03"'))}${field('Carriage sites', input('io-sites', 'Carriage sites', '', 'maxlength="120"'))}</div>${field('Note', input('io-note', 'Note', note, 'maxlength="300"'))}${errorBox()}</form>`, footer('io-register-form', 'Save'), 'Infection control');
}
function reviewRoomForm(row) {
  if (!io.canReviewRoomHistory(user())) return '';
  const until = row.to && Date.parse(row.to) < Date.parse(getDemoNow()) ? row.to : getDemoNow();
  const from = Date.parse(row.from) < Date.parse(until) ? row.from : null;
  return `<form id="io-room-history" class="stack" data-entry="${h(row.id)}" data-patient="${h(row.patientId)}">
    <h3>${h(t('Room assignment history'))}</h3>
    <div class="field-grid">${app.timeField('io-history-from', 'Start', from)}${app.timeField('io-history-to', 'Until', until)}</div>
    <div><button class="secondary-button" type="submit">${h(t('Find overlapping stays'))}</button></div>
    ${errorBox('io-room-error')}<div data-room-results aria-live="polite"></div></form>`;
}

async function reviewRoomAssignments(form) {
  const button = form.querySelector('button[type="submit"]'), output = form.querySelector('[data-room-results]');
  if (button.disabled) return;
  const entry = data().rows.find(row => row.id === form.dataset.entry && row.patientId === form.dataset.patient);
  if (!entry || !io.canReviewRoomHistory(user())) return;
  const viewer = user().id;
  const current = () => form.isConnected && app.dialog.open && viewer === user()?.id && io.canReviewRoomHistory(user());
  button.disabled = true;
  output.textContent = '';
  form.querySelector('#io-room-error').hidden = true;
  try {
    const from = app.readInputTime('#io-history-from'), to = app.readInputTime('#io-history-to');
    if (!from || !to || Date.parse(from) >= Date.parse(to)) throw Error('Choose a review period ending no later than now.');
    const query = new URLSearchParams({ from, to });
    const result = await app.api('infection/register/' + encodeURIComponent(entry.id) + '/room-history?' + query);
    if (!current() || from !== app.readInputTime('#io-history-from') || to !== app.readInputTime('#io-history-to')) return;
    output.innerHTML = roomHistoryRows(result);
  } catch (error) {
    if (current()) showError(error.message, 'io-room-error');
  } finally { button.disabled = false; }
}

function roomHistoryRows({ segments, matches, incomplete, withheld }) {
  const bed = row => [r(row.ward), h(row.bed)].join(' · ');
  const span = row => app.stamp(row.from) + ' – ' + app.stamp(row.to);
  const known = matches.filter(row => recordOf(row.patientId) && !recordOf(row.patientId).restricted);
  const limited = withheld || known.length < matches.length;
  const warning = message => `<p class="feedback warning">${h(t(message))}</p>`;
  return `<p class="small muted">${h(t('Bed assignments include temporary absences. Verify actual contact separately.'))}</p>
    ${segments.map(row => `<p class="small"><strong>${bed(row)}</strong> · ${span(row)}</p>`).join('')}
    ${incomplete ? warning('Some room assignments could not be established.') : ''}
    ${limited ? warning('Some matches are hidden by chart access restrictions.') : ''}
    ${known.length ? table(['Patient', 'Bed', 'Overlapping period'], known.map(row =>
      `<tr><td>${patientButton(row.patientId)}</td><td>${bed(row)}</td><td>${span(row)}</td></tr>`).join(''))
      : !incomplete && !limited ? empty('No overlapping inpatient room assignments.') : ''}`;
}

function contactsDialog(entryId) {
  const row = data().rows.find(item => item.id === entryId), index = recordOf(row.patientId).patient;
  const prefill = patientId => [patientId, row.agentId, '', getDemoNow(), 'Exposed contact', t('Shared room')].join('|');
  const contacts = io.roomContacts(row.patientId, app.records(), app.state.edBeds);
  const status = id => io.activeInfections(id, data().rows).find(item => item.agentId === row.agentId);
  app.openDialog('Room contacts', `${app.patientIdentity(index)}<p class="small">${r(io.agentLabel(row.agentId))} · ${h(t(row.isolation))}</p><h3>${h(t('Current roommates'))}</h3>${contacts.length ? table(['Patient', 'Location', ''], contacts.map(({ patient }) => `<tr><td>${patientButton(patient.id)}</td><td>${[patient.location.ward, patient.location.bed, patient.location.bay].filter(Boolean).map(r).join(' · ')}</td><td>${status(patient.id) ? `<span class="badge teal">${h(t(status(patient.id).kind))}</span>` : `<button class="text-button" data-io-register="${h(prefill(patient.id))}">${h(t('Register as exposed contact'))}</button>`}</td></tr>`).join('')) : empty('No other patient shares this room now.')}${reviewRoomForm(row)}`, addButton('Add contact', `data-io-register="${h(prefill(''))}"`), 'Infection control');
}
function endDialog(id) {
  const row = data().rows.find(item => item.id === id);
  app.openDialog('End or correct an entry', `<form id="io-end-form" class="stack" data-id="${h(id)}">${app.patientIdentity(recordOf(row.patientId).patient)}<p class="small">${r(io.agentLabel(row.agentId))} · ${h(t(row.isolation))}</p><p class="small muted">${h(t('To change suspected or carrier status to infection, add a new register entry instead; the open entry closes without a gap in isolation.'))}</p>${app.timeField('io-end', 'End of entry and isolation', getDemoNow())}<label class="check-row"><input type="checkbox" id="io-error-entry"/>${h(t('Entered in error'))}</label>${errorBox()}</form>`, footer('io-end-form', 'Save'), 'Infection control');
}
function haiDialog(isolateId) {
  const isolate = isolates().find(item => item.id === isolateId), candidate = io.haiCandidates(isolates(), app.records(), rowsOf('hai')).find(item => item.isolate.id === isolateId);
  const patientId = isolate?.patientId || app.chartPatientId();
  app.openDialog('Hospital-acquired infection', `<form id="io-hai-form" class="stack" data-isolate="${h(isolateId || '')}">${isolate ? `${app.patientIdentity(recordOf(patientId).patient)}<p class="small"><strong>${h(nameOf(patientId))}</strong> · ${r(isolate.material)} · <em>${r(labelOf(io.organisms, isolate.organismId))}</em> · ${day(isolate.time)}</p>` : patientPicker('io-patient', 'Patient', app.records(), patientId)}<div class="field-grid">${field('Infection type', select('io-hai-type', 'Infection type', io.haiTypes.map(item => [item, h(t(item))]), candidate?.type))}${field('Device association', select('io-device', 'Device association', io.haiDevices.map(item => [item, h(t(item))]), 'None'))}<label class="field">${h(t('Onset'))}<input id="io-onset" type="date" value="${h(isolate ? tallinnDate(isolate.time) : tallinnDate(getDemoNow()))}" aria-label="${h(t('Onset'))}"/></label></div>${field('Assessment', select('io-decision', 'Assessment', [['Confirmed', h(t('Confirmed'))], ['Rejected', h(t('Rejected'))]], 'Confirmed'))}${field('Note', input('io-note', 'Note', '', 'maxlength="300"'))}${errorBox()}</form>`, footer('io-hai-form', 'Save'), 'Infection control');
}
function notifyDialog(key = '') {
  const [patientId, code] = key.split('|'), record = app.records().find(item => item.patient.id === (patientId || app.chartPatientId()));
  const diagnosis = record?.diagnoses.find(item => item.code === code) || io.notificationCandidates(record ? [record] : [], rowsOf('notification'))[0];
  app.openDialog('Notify a communicable disease', `<form id="io-notify-form" class="stack">${patientPicker('io-patient', 'Patient', app.records(), record?.patient.id)}${field('Disease', searchableSelect('io-code', 'Disease', io.notifiableDiseases.map(item => [item.code, `${h(item.code)} · ${r(item.label)}`]), diagnosis?.code || io.notifiableDiseases[0].code))}<div class="field-grid"><label class="field">${h(t('Onset'))}<input id="io-onset" type="date" value="${diagnosis?.onset || tallinnDate(getDemoNow())}" aria-label="${h(t('Onset'))}"/></label>${field('Certainty', select('io-certainty', 'Certainty', ['Confirmed', 'Probable', 'Suspected'].map(item => [item, h(t(item))]), diagnosis?.certainty || 'Confirmed'))}</div>${field('Probable source', input('io-source', 'Probable source', '', 'maxlength="300"'))}<p class="small muted">${h(t('Demo: the Health Board answer is simulated.'))}</p>${errorBox()}</form>`, footer('io-notify-form', 'Send'), 'Infection control');
}

// ---- Oncology ----
export const oncologyTabs = () => viewTabs('io-onc-tab', [['patient', 'Patient', 'ribbon'], ['boards', 'Tumour boards', 'people'], ['catalogues', 'Catalogues', 'list']], view().oncology, 'Oncology views');
export function renderOncology() {
  const settings = view();
  const body = settings.oncology === 'boards' ? boardList() : settings.oncology === 'catalogues' ? catalogueList(['protocols', 'pathway']) : oncologyPatient();
  return body;
}
function oncologyPatient() {
  const settings = view();
  // 0N1: a patient picked here applies only while the same chart is open; never fall back to another patient.
  const chart = app.state.lastChartPatientId || null;
  const patientId = (settings.patientId && settings.pickedWith === chart ? settings.patientId : null) || chart, can = io.canTreat(user()), nurse = io.canRecordInfection(user());
  const own = type => rowsOf(type, patientId), boardsOwn = own('board'), pathway = own('pathway')[0];
  const chooser = `<div class="row wrap io-tabs">${patientPicker('io-onc-patient', 'Patient', app.records(), patientId)}</div>`;
  if (!patientId) return chooser + oncologyOverview();
  const button = (attr, label, more = '') => `<button class="secondary-button" data-${attr}="${h(patientId)}" ${more}>${h(t(label))}</button>`;
  if (recordOf(patientId)?.restricted) return chooser + app.patientIdentity(recordOf(patientId).patient) + `<p>${h(t('Open the chart with a reason to view oncology data.'))}</p><button class="secondary-button" data-patient="${h(patientId)}">${h(t('Open chart'))}</button>`;
  const staging = panel('Diagnosis and TNM staging', own('staging').length ? table(['Date', 'Diagnosis', 'TNM', 'Stage', 'Basis', 'Recorded by', ''], own('staging').map(row => `<tr><td>${day(row.date)}</td><td>${h(row.code)} · ${r(labelOf(io.oncologyCodes, row.code))}</td><td>${h(io.tnmText(row))} · ${h(row.edition)}</td><td>${h(stageText(row.stage))}</td><td>${h(t(row.basis))}</td><td>${by(row)}${row.version > 1 ? ` · ${h(t('Revision {number}', { number: row.version }))}` : ''}</td><td>${can ? `<button class="text-button" data-io-staging-edit="${h(row.id)}">${icon('edit')}${h(t('Correct'))}</button>` : ''}</td></tr>`).join('')) : empty('No staging recorded.'), can ? addButton('Add staging', `data-io-staging="${h(patientId)}"`) : '');
  const performance = panel('Performance status', own('performance').length ? table(['Time', 'Scale', 'Score', 'Description', 'Recorded by'], own('performance').toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time)).map(row => `<tr><td>${app.stamp(row.time)}</td><td>${h(row.scale)}</td><td>${row.score}</td><td>${row.scale === 'ECOG' ? h(t(io.ecogGrades[row.score])) : ''}</td><td>${by(row)}</td></tr>`).join('')) : empty('No performance status recorded.'), can ? button('io-performance', 'Record ECOG or Karnofsky') : '');
  const boardBlock = row => {
    const plan = row.decision?.radiotherapy;
    return `<article class="io-board"><p><strong>${r(labelOf(io.boards, row.boardId))}</strong> · ${app.stamp(row.meeting)} · ${h(row.summary.code)} · ${h(row.summary.tnm)}${row.summary.performance ? ` · ${h(row.summary.performance)}` : ''}</p>${richText(row.question)}${row.decision ? `<p class="small"><span class="badge teal">${h(t('Decision signed'))}</span> ${row.decision.treatments.map(item => h(t(item))).join(', ')} · ${h(row.decision.signedBy)} · ${app.stamp(row.decision.signedAt)}</p>${richText(row.decision.decision)}` : `<p class="small"><span class="badge amber">${h(t('Awaiting decision'))}</span></p>`}${plan ? `<p class="small">${h(t('Radiotherapy'))}: ${h(plan.site)} · ${app.num(plan.doseGy)} Gy / ${plan.fractions} · ${r(plan.technique)} · ${h(t(plan.imaging))} · ${r(plan.linac)} · ${h(t('from {date}', { date: day(plan.start) }))} · ${h(t('{done} of {total} fractions delivered', { done: row.delivered, total: plan.fractions }))}</p>` : ''}<div class="row wrap">${!row.decision && can ? `<button class="secondary-button" data-io-decision="${h(row.id)}">${h(t('Record decision'))}</button>` : ''}${plan && can ? `<button class="secondary-button" data-io-rt="${h(row.id)}">${icon('edit')}${h(t('Change radiotherapy plan'))}</button>` : ''}${plan && nurse && row.delivered < plan.fractions ? `<button class="secondary-button" data-io-delivery="${h(row.id)}">${h(t('Receive treatment record (Demo)'))}</button>` : ''}</div></article>`;
  };
  const boardsPanel = panel('Tumour boards', boardsOwn.map(boardBlock).join('') || empty('No tumour board referrals.'), can ? button('io-board', 'Refer to tumour board') : '');
  const courses = panel('Treatment courses', own('course').map(courseContent).join('') || empty('No treatment courses.'), can ? button('io-course', 'Plan treatment course') : '');
  const decided = boardsOwn.some(row => row.decision?.signedAt);
  const pathwayPanel = panel('Oncology pathway', pathway ? table(['Step', 'Status', ''], pathway.steps.map(step => `<tr><td>${r(step.label)}${step.requiresDecision ? ` <span class="badge ${decided ? 'neutral' : 'amber'}">${h(t(decided ? 'Tumour board decision recorded' : 'Needs a tumour board decision'))}</span>` : ''}</td><td>${h(t(step.status))}${step.by ? ` <small class="muted">${h(step.by)}</small>` : ''}</td><td>${can ? `<button class="text-button" data-io-step="${h(pathway.id)}|${h(step.id)}">${h(t('Update status'))}</button>` : ''}</td></tr>`).join('')) : empty('No pathway started.'), can && !pathway ? button('io-pathway', 'Start pathway') : '');
  const calendar = io.treatmentCalendar(data().rows, patientId, undefined, app.state.outpatient?.appointments || []);
  if (settings.treatmentCalendar?.patientId !== patientId) settings.treatmentCalendar = { patientId, date: calendar[0]?.date || tallinnDate(getDemoNow()), range: 'all' };
  const calendarView = settings.treatmentCalendar, dates = new Set(calendarDays(calendarView.date, calendarView.range));
  const calendarPanel = panel('Treatment calendar', calendarNavigation({ prefix: 'oncology-calendar', date: calendarView.date, range: calendarView.range, ranges: [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['all', 'All']], dateId: 'io-calendar-day', today: tallinnDate(getDemoNow()) }) + calendarTable(calendarView.range === 'all' ? calendar : calendar.filter(entry => dates.has(entry.date))), calendar.length ? `<button class="secondary-button" data-io-print="${h(patientId)}">${h(t('Print for patient'))}</button>${nurse ? button('io-portal', 'Send to patient portal (Demo)') : ''}` : '');
  return chooser + app.patientIdentity(recordOf(patientId).patient) + staging + performance + boardsPanel + pathwayPanel + courses + responsePanel(patientId) + calendarPanel + messagesPanel(patientId);
}
// Without a chosen patient: every patient with oncology records, soonest treatment first. The server already drops rows of charts the user may not read.
function oncologyOverview() {
  const rows = data().rows, appointments = app.state.outpatient?.appointments || [];
  const ids = [...new Set(rows.filter(row => ['staging', 'board', 'course', 'pathway'].includes(row.type)).map(row => row.patientId))];
  const list = ids.map(id => ({ id, next: io.treatmentCalendar(rows, id, undefined, appointments)[0], staging: rowsOf('staging', id).at(-1), board: rowsOf('board', id).at(-1), pathway: rowsOf('pathway', id)[0] }))
    .toSorted((a, b) => (a.next ? a.next.date + a.next.time : '~').localeCompare(b.next ? b.next.date + b.next.time : '~') || nameOf(a.id).localeCompare(nameOf(b.id)));
  const step = pathway => { const open = pathway?.steps.find(item => item.status === 'Pending'); return !pathway ? '–' : open ? r(open.label) : h(t('Pathway complete')); };
  return panel('Oncology patients', list.length ? table(['Patient', 'Diagnosis', 'Pathway', 'Tumour board', 'Next treatment'], list.map(({ id, next, staging, board, pathway }) => `<tr><td><button class="source-link" data-io-onc-open="${h(id)}">${h(nameOf(id))}</button></td><td>${staging ? `${h(staging.code)} · ${h(io.tnmText(staging))}${staging.stage ? ` · ${h(stageText(staging.stage))}` : ''}` : '–'}</td><td>${step(pathway)}</td><td>${board ? `<span class="badge ${board.decision ? 'teal' : 'amber'}">${h(t(board.decision ? 'Decision signed' : 'Awaiting decision'))}</span>` : '–'}</td><td>${next ? `${day(next.date)} · ${h(t(next.kind))}` : '–'}</td></tr>`).join('')) : empty('No patients with oncology records.'));
}
const calendarTable = entries => entries.length ? table(['Date', 'Time', 'Treatment', 'Details'], entries.map(item => `<tr><td>${day(item.date)}</td><td>${h(item.time)}</td><td>${h(t(item.kind))}</td><td>${r(item.label)}</td></tr>`).join('')) : empty('No planned treatment days.');
function messagesPanel(patientId) {
  const list = rowsOf('message', patientId).toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return panel('Messages to and from other systems (Demo)', list.length ? list.map(row => `<details class="io-message"><summary>${app.stamp(row.at)} · ${h(t(row.direction))} · ${h(t(row.system))} · ${h(row.event)} · <span class="badge ${row.status === 'Rejected' ? 'news-high' : 'teal'}">${h(t(row.status))}</span>${row.reference ? ` · ${h(row.reference)}` : ''}${row.error ? ` · ${h(t(row.error))}` : ''}</summary><pre>${h(row.text)}</pre></details>`).join('') : empty('No messages.'));
}
function boardList() {
  const list = rowsOf('board').toSorted((a, b) => Date.parse(a.meeting) - Date.parse(b.meeting));
  return io.boards.map(board => panel(board.label, (() => { const own = list.filter(row => row.boardId === board.id); return own.length ? table(['Meeting', 'Patient', 'Diagnosis', 'Question', 'Status'], own.map(row => `<tr><td>${app.stamp(row.meeting)}</td><td><button class="source-link" data-io-onc-open="${h(row.patientId)}">${h(nameOf(row.patientId))}</button></td><td>${h(row.summary.code)} · ${h(row.summary.tnm)}</td><td>${richText(row.question)}</td><td>${h(t(row.decision ? 'Decision signed' : 'Awaiting decision'))}</td></tr>`).join('')) : empty('No patients registered.'); })())).join('');
}
const encounterOf = patientId => { const record = recordOf(patientId); return record ? activeEncounter(record)?.id : undefined; };
function pathwayStepDialog(id, stepId) {
  const row = data().rows.find(item => item.id === id), step = row.steps.find(item => item.id === stepId);
  const blocked = io.stepBlocked(step, rowsOf('board', row.patientId));
  app.openDialog('Update pathway status', `<form id="io-step-form" class="stack" data-id="${h(id)}" data-step="${h(stepId)}" data-version="${row.version}" data-status="${h(step.status)}">${app.patientIdentity(recordOf(row.patientId).patient)}<p><strong>${r(step.label)}</strong></p>${field('Status', `<span class="select-wrap"><select id="io-step-status" aria-label="${h(t('Status'))}">${io.pathwayStatuses.map(status => `<option value="${status}" ${status === step.status ? 'selected' : ''} ${status === 'Done' && blocked ? 'disabled' : ''}>${h(t(status))}</option>`).join('')}</select></span>`)}${blocked ? `<p class="small muted">${h(t('Needs a tumour board decision'))}</p>` : ''}${errorBox()}</form>`, footer('io-step-form', 'Save'), 'Oncology');
  app.dialog.querySelector('[form="io-step-form"][type="submit"]').disabled = true;
}
function stagingDialog(patientId, row = null) {
  // SIM12 0O1: no default cancer or T/N/M (a lung code was prefilled for a colon cancer); the patient's own recorded cancer code is used if there is one.
  const code = row?.code || (recordOf(patientId).diagnoses || []).find(item => item.status !== 'Entered in error' && io.oncologyCodes.some(onc => onc.code === item.code))?.code || '', list = key => [['', '–'], ...io.tnmValues[key].map(item => [item, h(item)])];
  app.openDialog(row ? 'Correct staging' : 'TNM staging', `<form id="io-staging-form" class="stack" data-patient="${h(patientId)}" data-id="${h(row?.id || '')}">${app.patientIdentity(recordOf(patientId).patient)}${field('Diagnosis', searchableSelect('io-code', 'Diagnosis', [['', '–'], ...io.oncologyCodes.map(item => [item.code, `${h(item.code)} · ${r(item.label)}`])], code))}<div class="field-grid">${field('Basis', select('io-basis', 'Basis', io.tnmBases.map(item => [item, h(t(item))]), row?.basis || 'Clinical'))}${field('T', select('io-t', 'T', list('t'), row?.t))}${field('N', select('io-n', 'N', list('n'), row?.n))}${field('M', select('io-m', 'M', list('m'), row?.m))}${field('Stage', select('io-stage', 'Stage', [['', '–'], ...io.stageGroups.map(item => [item, h(stageText(item))])], row?.stage))}<label class="field">${h(t('Date'))}<input id="io-date" type="date" value="${h(row?.date || tallinnDate(getDemoNow()))}" aria-label="${h(t('Date'))}"/></label></div><p class="small muted">${h(t('TNM 8th edition. A correction keeps the earlier values in the revision history.'))}</p>${errorBox()}</form>`, footer('io-staging-form', 'Save'), 'Oncology');
}
function performanceDialog(patientId) {
  app.openDialog('Performance status', `<form id="io-performance-form" class="stack" data-patient="${h(patientId)}">${app.patientIdentity(recordOf(patientId).patient)}${field('Scale', select('io-scale', 'Scale', [['ECOG', 'ECOG'], ['Karnofsky', 'Karnofsky']], 'ECOG'))}<div id="io-score-field">${scoreField('ECOG')}</div>${app.timeField('io-time', 'Time', getDemoNow())}${errorBox()}</form>`, footer('io-performance-form', 'Save'), 'Oncology');
}
const scoreField = scale => {
  const scores = scale === 'ECOG' ? io.ecogGrades.map((text, index) => [index, `${index} · ${h(t(text))}`]) : io.karnofskyScores.map(score => [score, `${score} %`]);
  return field('Score', select('io-score', 'Score', [['', '–'], ...scores]));
};
function boardDialog(patientId) {
  const staging = rowsOf('staging', patientId).at(-1), suggested = io.oncologyCodes.find(item => item.code === staging?.code)?.board;
  app.openDialog('Refer to tumour board', `<form id="io-board-form" class="stack" data-patient="${h(patientId)}">${app.patientIdentity(recordOf(patientId).patient)}${staging ? `<p class="small">${h(staging.code)} · ${h(io.tnmText(staging))} · ${h(t(staging.stage))}</p>` : `<p class="small">${h(t('Record the diagnosis and TNM staging before the board referral.'))}</p>`}${field('Tumour board', searchableSelect('io-board', 'Tumour board', io.boards.map(item => [item.id, r(item.label)]), suggested))}<label class="field">${h(t('Question for the board'))}<textarea data-rich-text id="io-question" rows="3" maxlength="500" aria-label="${h(t('Question for the board'))}"></textarea></label><p class="small muted">${h(t('The referral carries the latest staging and performance status as the case summary; the meeting is the board’s next weekly session.'))}</p>${errorBox()}</form>`, footer('io-board-form', 'Refer'), 'Oncology');
}
const rtFields = (plan = {}, disabled = false) => `<fieldset id="io-rt" class="stack" ${disabled ? 'disabled' : ''}><legend>${h(t('Radiotherapy prescription'))}</legend><div class="field-grid">${field('Target site', input('io-rt-site', 'Target site', plan.site || '', 'maxlength="100"'))}${field('Total dose (Gy)', input('io-rt-dose', 'Total dose (Gy)', plan.doseGy ?? 60, 'inputmode="decimal"'))}${field('Fractions', input('io-rt-fractions', 'Fractions', plan.fractions ?? 30, 'inputmode="numeric"'))}</div><div class="field-grid">${field('Technique', select('io-rt-technique', 'Technique', io.rtTechniques.map(item => [item, r(item)]), plan.technique))}${field('Planning imaging', select('io-rt-imaging', 'Planning imaging', io.rtImaging.map(item => [item, h(t(item))]), plan.imaging))}${field('Treatment machine', searchableSelect('io-rt-linac', 'Treatment machine', io.linacs.map(item => [item, r(item)]), plan.linac))}<label class="field">${h(t('Start'))}<input id="io-rt-start" type="date" value="${h(plan.start || addDays(tallinnDate(getDemoNow()), 7))}" aria-label="${h(t('Start'))}"/></label></div></fieldset>`;
const readRt = () => ({ site: value('io-rt-site'), doseGy: Number(value('io-rt-dose').replace(',', '.')), fractions: Number(value('io-rt-fractions')), technique: value('io-rt-technique'), imaging: value('io-rt-imaging'), linac: value('io-rt-linac'), start: value('io-rt-start') });
function decisionDialog(id) {
  const row = data().rows.find(item => item.id === id);
  app.openDialog('Tumour board decision', `<form id="io-decision-form" class="stack" data-id="${h(id)}">${app.patientIdentity(recordOf(row.patientId).patient)}<p class="small">${r(labelOf(io.boards, row.boardId))} · ${h(row.summary.tnm)}</p><fieldset><legend>${h(t('Treatment'))}</legend>${io.treatmentOptions.map(item => `<label class="check-row"><input type="checkbox" name="io-treatment" value="${h(item)}"/>${h(t(item))}</label>`).join('')}</fieldset><label class="field">${h(t('Decision'))}<textarea data-rich-text id="io-decision" rows="3" maxlength="2000" aria-label="${h(t('Decision'))}"></textarea></label><div id="io-rt-holder" hidden>${rtFields({}, true)}</div><p class="small muted">${h(t('Signing sends the decision to the cancer registry; a radiotherapy decision also goes to the radiotherapy planning and record-and-verify systems (Demo).'))}</p>${errorBox()}</form>`, footer('io-decision-form', 'Sign decision'), 'Oncology');
}
function rtDialog(id) {
  const row = data().rows.find(item => item.id === id);
  app.openDialog('Change radiotherapy plan', `<form id="io-rt-form" class="stack" data-id="${h(id)}">${app.patientIdentity(recordOf(row.patientId).patient)}<p class="small">${h(t('A change is sent again to the radiotherapy systems (Demo).'))}</p>${rtFields(row.decision.radiotherapy)}${errorBox()}</form>`, footer('io-rt-form', 'Save and send'), 'Oncology');
}
function courseDialog(patientId) {
  const protocols = config().protocols;
  app.openDialog('Plan treatment course', `<form id="io-course-form" class="stack" data-patient="${h(patientId)}">${app.patientIdentity(recordOf(patientId).patient)}${field('Protocol', searchableSelect('io-protocol', 'Protocol', protocols.map(item => [item.id, `${r(item.label)} · ${h(t('every {days} days', { days: item.interval }))} · ${h(t('{count} cycles', { count: item.cycles }))}`]), protocols[0]?.id))}<div class="field-grid"><label class="field">${h(t('Start'))}<input id="io-start" type="date" value="${addDays(tallinnDate(getDemoNow()), 3)}" aria-label="${h(t('Start'))}"/></label>${field('Cycles', input('io-cycles', 'Cycles', protocols[0]?.cycles ?? '', 'inputmode="numeric"'))}${field('First cycle number (continuing a course)', input('io-first-cycle', 'First cycle number (continuing a course)', '1', 'inputmode="numeric"'))}</div><p class="small muted">${h(t('Cycle days falling on a weekend move to the next Monday.'))}</p>${courseFields(patientId)}${errorBox()}</form>`, footer('io-course-form', 'Plan course'), 'Oncology');
}
function printCalendar(patientId) {
  const record = recordOf(patientId);
  app.openDialog('Treatment calendar', `${app.patientIdentity(record.patient)}${calendarTable(io.treatmentCalendar(data().rows, patientId, undefined, app.state.outpatient?.appointments || []))}<p class="small muted">${h(t('Bring this calendar to each visit. Call the clinic if you cannot come.'))}</p>`, `<button class="primary-button" data-io-print-now>${h(t('Print'))}</button>`, 'Oncology');
}

// ---- Laboratory: work item details, quality markers and the pathology case ----
const wardLabel = id => departments.flatMap(item => item.wards.map(ward => [ward.id, `${item.label} · ${ward.label}`])).find(([wardId]) => wardId === id)?.[1];
export function workItemExtras(item) {
  const order = app.state.orders.find(entry => entry.id === item.orderId), event = recordOf(item.patientId)?.events.find(entry => entry.id === item.sourceEventId);
  const isolation = io.activeIsolation(item.patientId, data().rows);
  const rows = [
    ['Ordered by', h(order?.placedBy || event?.requestingClinician || '–')], ['Ordering unit', r(wardLabel(order?.placerWardId) || '–')], ['Ordered at', order?.createdAt ? app.stamp(order.createdAt) : event?.time ? app.stamp(event.time) : '–'],
    ['Collected by', h(item.collectedBy || '–')], ['Collected at', item.collectedAt ? app.stamp(item.collectedAt) : '–'], ['Specimen received', item.receivedAt ? app.stamp(item.receivedAt) : '–'],
    // Show the current clinical owner separately from the original orderer's notification.
    ['Result goes to', h(resultOwner({ patientId: item.patientId, orderId: item.orderId }, { orders: app.state.orders, records: app.records(), careTransitions: app.state.careTransitions }) || '–')],
    ...(item.collectionSite ? [['Collection site', h(item.collectionSite)]] : []), ...(item.lateReason ? [['Late-entry reason', h(item.lateReason)]] : []),
  ];
  // SIM13 0L7: the laboratory sees the indication and handling flags (isolation, urgency), not the allergy list; the antibiogram flags allergy-relevant antibiotics itself.
  const warnings = [...isolation.map(row => `${h(t('{type} isolation', { type: t(row.isolation) }))} · ${r(row.agent)}`), ...(order?.priority === 'urgent' ? [h(t('Urgent order'))] : [])];
  let html = `<dl class="source-details io-order">${rows.map(([label, text]) => `<dt>${h(t(label))}</dt><dd>${text}</dd>`).join('')}</dl>${warnings.length ? `<div class="or-alert" role="note"><strong>${h(t('Warnings'))}</strong><ul>${warnings.map(text => `<li>${text}</li>`).join('')}</ul></div>` : ''}`;
  if (app.state.role !== 'laboratory') return html;
  app.state.ioItem = item;
  const testIds = workItemTestIds(item, { orders: app.state.orders, records: app.records() }), quality = data().rows.find(row => row.id === `QC-${item.id}`);
  if (!testIds.some(id => tests[id].report) && !['Released', 'Cancelled'].includes(item.status)) {
    html += `<section class="stack"><div class="eyebrow">${h(t('Specimen quality'))}</div>${quality ? `<p class="small">${Object.entries(quality.indices).map(([marker, number]) => `${h(t(marker))} ${number}`).join(' · ')} · ${by(quality)}</p>${quality.findings.length ? `<div class="or-alert" role="alert">${quality.findings.map(entry => `<p>${h(t(entry.marker))} ${entry.value} > ${entry.limit}: ${r(entry.action)}</p>`).join('')}</div>` : `<p class="small">${h(t('No quality rule applies.'))}</p>`}` : ''}<div class="row wrap">${item.status !== 'Awaiting collection' ? `<button class="secondary-button" data-io-quality="import">${h(t('Read analyser quality markers (Demo)'))}</button>` : ''}${quality?.findings.length && !quality.decision ? `<button class="secondary-button" data-io-quality="cancel">${h(t('Cancel the order as proposed'))}</button>` : ''}</div></section>`;
  }
  if (testIds.some(id => ['histology', 'cytology'].includes(id))) html += pathologyCase(item);
  return html;
}
const pathologyPieces = (id, label) => input(id, label, '', 'type="number" min="1" max="20" step="1" required');
const grossingRow = number => `<tr><th scope="row">A${number}</th><td>${pathologyPieces(`pat-pieces-${number}`, t('Tissue pieces in {block}', { block: `A${number}` }))}</td></tr>`;
const pathologyLogEntry = entry => `${entry.blockId ? h(t('{block}: tissue pieces corrected from {before} to {after}', { block: entry.blockId, before: entry.fromPieces, after: entry.toPieces })) : h(t(entry.status))} · ${by(entry)}${entry.reason ? ` · ${h(entry.reason)}` : ''}`;
function pathologyCase(item) {
  const work = data().rows.find(row => row.id === `PAT-${item.id}`), result = app.state.labResults.find(row => row.id === item.id), reported = releasedStatuses.includes(result?.status);
  const stains = config().stains, status = work?.status, editable = !reported && item.status !== 'Cancelled';
  const action = name => `data-io-path="${name}" data-io-path-version="${work?.version || 0}"`;
  const blocks = work?.blocks.length ? table(['Block', 'Pieces', 'Stains (slides)'], work.blocks.map(block => `<tr><td>${h(block.id)}</td><td>${block.pieces}</td><td>${block.stains.map(entry => `${h(entry.code)} × ${entry.count}`).join(', ') || '–'}</td></tr>`).join('')) : '';
  const log = work ? `<p class="small muted">${work.log.map(pathologyLogEntry).join('<br>')}</p>` : '';
  let actions = '';
  if (editable && !work && ['Specimen received', 'In progress'].includes(item.status)) actions = `<button class="secondary-button" ${action('accession')}>${h(t('Accession case'))}</button>`;
  if (editable && !result?.report && status === 'Accessioned') actions = `<div id="pat-grossing">${table(['Block', 'Pieces'], grossingRow(1))}</div><div class="row wrap">${addButton('Add block', action('add-block'))}<button class="text-button" ${action('remove-block')} hidden>${h(t('Remove last block'))}</button><button class="secondary-button" ${action('gross')}>${h(t('Record grossing'))}</button></div>`;
  if (editable && ['Grossed', 'Stained'].includes(status)) actions = `<div class="field-grid">${field('Stain', searchableSelect('pat-stain', 'Stain', stains.map(entry => [entry.code, `${h(entry.code)} · ${r(entry.label)}`]), stains[0]?.code))}${field('Slides', input('pat-count', 'Slides', 1, 'inputmode="numeric"'))}</div><div class="row wrap">${work.blocks.map(block => `<label class="check-row"><input type="checkbox" name="pat-block" value="${h(block.id)}" checked/>${h(block.id)}</label>`).join('')}</div><button class="text-button" ${action('stain')}>${icon('plus')}${h(t('Add stain'))}</button>`;
  if (editable && !io.hasPathologyInterpretation(result) && ['Grossed', 'Stained'].includes(status)) actions += `<details><summary><span class="text-button">${icon('edit')}${h(t('Correct tissue-piece count'))}</span></summary><div class="field-grid">${field('Block', select('pat-correction-block', 'Block', work.blocks.map(block => [block.id, block.id]), work.blocks[0]?.id))}${field('Pieces', pathologyPieces('pat-correction-pieces', 'Pieces'))}${field('Correction reason', input('pat-correction-reason', 'Correction reason', '', 'maxlength="200" required'))}</div><button class="secondary-button" ${action('correct-pieces')}>${h(t('Save correction'))}</button></details>`;
  if (reported && status === 'Stained') actions += `${field('Storage location', input('pat-storage', 'Storage location', '', 'maxlength="120"'))}<button class="secondary-button" ${action('archive')}>${h(t('Archive blocks and slides'))}</button>`;
  return `<section class="stack"><div class="eyebrow">${h(t('Pathology case'))}${work ? ` · ${h(work.caseNumber)} · ${h(t(reported && status !== 'Archived' ? 'Reported' : status))}` : ''}</div>${blocks}${log}${actions}${errorBox('pathology-error')}</section>`;
}
function pathologyAction(action, version) {
  const item = app.state.ioItem, work = data().rows.find(row => row.id === `PAT-${item.id}`), body = { patientId: item.patientId, action, expectedVersion: Number(version) };
  if (action === 'add-block' || action === 'remove-block') {
    const tableBody = app.dialog.querySelector('#pat-grossing tbody');
    if (action === 'add-block' && tableBody.rows.length < 20) tableBody.insertAdjacentHTML('beforeend', grossingRow(tableBody.rows.length + 1));
    if (action === 'remove-block' && tableBody.rows.length > 1) tableBody.deleteRow(-1);
    app.dialog.querySelector('[data-io-path="add-block"]').hidden = tableBody.rows.length === 20;
    app.dialog.querySelector('[data-io-path="remove-block"]').hidden = tableBody.rows.length === 1;
    tableBody.lastElementChild.querySelector('input').focus();
    return;
  }
  if (action === 'gross') body.blocks = [...app.dialog.querySelectorAll('#pat-grossing input')].map((field, index) => ({ id: `A${index + 1}`, pieces: Number(field.value) }));
  if (action === 'correct-pieces') {
    body.blockId = value('pat-correction-block');
    body.pieces = Number(value('pat-correction-pieces'));
    body.reason = value('pat-correction-reason');
  }
  if (action === 'stain') {
    const code = value('pat-stain'), count = Number(value('pat-count')), chosen = [...app.dialog.querySelectorAll('[name="pat-block"]:checked')].map(box => box.value);
    if (!chosen.length) return showError('Choose at least one block.', 'pathology-error');
    body.blocks = work.blocks.map(block => !chosen.includes(block.id) ? block : { ...block, stains: block.stains.some(entry => entry.code === code) ? block.stains.map(entry => entry.code === code ? { ...entry, count: entry.count + count } : entry) : [...block.stains, { code, count }] });
  }
  if (action === 'archive') body.storage = value('pat-storage');
  return app.saveChange(`pathology/${encodeURIComponent(item.id)}`, body, 'Pathology case updated.', {
    errorId: 'pathology-error',
    afterSave: () => app.showStaffItem(item.id, item.patientId),
  });
}

// ---- Laboratory workspace additions ----
export function renderLabExtras() {
  const lead = io.canManageLabCatalogues(user()), settings = view(), tabs = [['worklist', 'Work items'], ['analytics', 'Worksheet analytics'], ['blood', 'Blood bank'], ['archive', 'Pathology archive'], ...(lead ? [['catalogues', 'Laboratory catalogues']] : [])];
  // SIM12 1L1: the blood bank crossmatches and issues units for the open blood product orders.
  const body = settings.lab === 'worklist' ? '' : settings.lab === 'blood' ? panel('Blood bank', bloodBankList()) : settings.lab === 'archive' ? archive() : settings.lab === 'catalogues' && lead ? catalogueList(['referenceRanges', 'stains', 'qualityRules']) : analytics(lead);
  return { tabs: `<div class="row wrap io-tabs">${segmented('io-lab-tab', tabs, settings.lab, 'Laboratory views')}</div>`, body, selected: settings.lab };
}
function analytics(lead) {
  const items = getStaffItems({ role: 'laboratory', records: app.records(), orders: app.state.orders, staffUpdates: app.state.staffUpdates });
  const result = io.worksheetAnalytics(items, app.state.labResults);
  return panel('Workload by type of work', table(['Type of work', 'Work items', 'Tests', 'Open', 'Released', 'Cancelled'], Object.entries(result.byType).map(([type, row]) => `<tr><td>${h(t(type))}</td><td>${row.items}</td><td>${row.tests}</td><td>${row.open}</td><td>${row.released}</td><td>${row.cancelled}</td></tr>`).join('')))
    + (!lead ? '' : panel('Work performed by person (7 days)', Object.keys(app.state.labWorkload || {}).length ? table(['Person', 'Workflow steps', 'Results released'], Object.entries(app.state.labWorkload).map(([name, row]) => `<tr><td>${h(name)}</td><td>${row.steps}</td><td>${row.released}</td></tr>`).join('')) : empty('No work recorded in this period.')))
    + panel('Results released per day', table(['Date', 'Released'], Object.entries(result.byDay).map(([date, count]) => `<tr><td>${day(date)}</td><td>${count}</td></tr>`).join('')));
}
function archive() {
  const cases = rowsOf('pathology'), signed = app.state.labResults.filter(row => row.report && releasedStatuses.includes(row.status));
  const list = [...new Set([...cases.map(row => row.itemId), ...signed.map(row => row.id)])].map(id => ({ work: cases.find(row => row.itemId === id), result: signed.find(row => row.id === id) }));
  return panel('Pathology archive', `${list.length ? table(['Case', 'Patient', 'Specimen', 'Blocks and slides', 'Status log', 'Pathology report', 'Storage'], list.map(({ work, result }) => `<tr><td>${h(work?.caseNumber || '–')}</td><td>${h(nameOf(work?.patientId || result?.patientId))}</td><td>${r(work?.label || result?.label)}<p class="small muted">${r(work?.specimen || '')}${result?.report?.specimen ? ` · ${h(result.report.specimen)}` : ''}</p></td><td>${work ? h(t('{blocks} blocks · {slides} slides', { blocks: work.blocks.length, slides: io.slideCount(work) })) : '–'}</td><td class="small">${work ? work.log.map(pathologyLogEntry).join('<br>') : '–'}</td><td class="small">${result ? `${h(t(result.status))} · ${h(result.releasedBy)} · ${app.stamp(result.releasedAt)}` : h(t('Not yet reported'))}</td><td>${h(work?.storage || '–')}</td></tr>`).join('')) : empty('No pathology cases yet.')}`);
}

// ---- Editable catalogues ----
const cell = (field, item) => field.kind === 'flag' ? h(t(item[field.id] ? 'Yes' : 'No')) : field.id === 'testId' ? r(tests[item.testId]?.shortLabel || item.testId) : field.id === 'analyserId' ? r(labelOf(io.analysers, item.analyserId)) : field.kind === 'number' ? app.num(item[field.id]) : field.kind === 'choice' ? h(t(item[field.id])) : r(item[field.id]);
function catalogueList(keys) {
  return panel('Catalogues', keys.map(key => {
    const schema = io.catalogues[key], items = config()[key];
    const shortLabels = { regimen: 'Drugs per day', supportive: 'Supportive medicines' };
    const heads = schema.fields.map(field => shortLabels[field.id] || field.label);
    const rows = items.map(item => `<tr>${schema.fields.map((field, index) =>
      `<td data-label="${h(t(heads[index]))}">${cell(field, item)}</td>`).join('')}</tr>`).join('');
    const edit = io.canEditCatalogue(key, user(), app.state.role) ? `<button class="secondary-button" data-io-catalogue="${key}">${icon('edit')}${h(t('Edit catalogue'))}</button>` : '';
    return `<details class="or-catalogue" data-io-list="${key}"><summary>${h(t(schema.label))} <span class="small muted">(${items.length})</span></summary>${table(heads, rows)}${edit}</details>`;
  }).join(''));
}
function catalogueRow(key, item = {}) {
  const control = field => {
    const name = `data-io-field="${field.id}" aria-label="${h(t(field.label))}"`;
    if (field.kind === 'flag') return `<input type="checkbox" ${name} ${item[field.id] ? 'checked' : ''}/>`;
    if (field.kind === 'choice') return `<span class="select-wrap"><select ${['testId', 'analyserId'].includes(field.id) ? 'data-searchable' : ''} ${name}>${selectOptions(field.options().map(option => [option, field.id === 'testId' ? recordText(tests[option].shortLabel) : field.id === 'analyserId' ? recordText(labelOf(io.analysers, option)) : t(option)]), item[field.id])}</select></span>`;
    if (field.id === 'text') return `<textarea ${name} rows="3" maxlength="${field.max}">${h(item[field.id] ?? '')}</textarea>`;
    return `<input ${name} value="${h(item[field.id] ?? '')}" ${field.kind === 'number' ? 'inputmode="decimal"' : `maxlength="${field.max}"`}/>`;
  };
  return `<tr data-io-row>${io.catalogues[key].fields.map(field => `<td>${control(field)}</td>`).join('')}<td><button type="button" class="text-button" data-io-remove-row>${h(t('Remove'))}</button></td></tr>`;
}
function catalogueDialog(key) {
  const schema = io.catalogues[key];
  app.openDialog(schema.label, `<form id="io-catalogue-form" class="stack" data-key="${key}"><div class="table-scroll"><table><thead><tr>${schema.fields.map(field => `<th>${h(t(field.label))}</th>`).join('')}<th></th></tr></thead><tbody id="io-catalogue-rows">${config()[key].map(item => catalogueRow(key, item)).join('')}</tbody></table></div><button type="button" class="text-button" data-io-add-row="${key}">${app.icon('plus')}${h(t('Add entry'))}</button>${errorBox()}</form>`, footer('io-catalogue-form', 'Save catalogue'), 'Catalogues');
}
function saveCatalogue(form) {
  const key = form.dataset.key, schema = io.catalogues[key];
  const items = [...form.querySelectorAll('[data-io-row]')].map(row => Object.fromEntries(schema.fields.map(field => {
    const control = row.querySelector(`[data-io-field="${field.id}"]`);
    return [field.id, field.kind === 'flag' ? control.checked : field.kind === 'number' ? (control.value.trim() === '' ? NaN : Number(control.value.trim().replace(',', '.'))) : control.value];
  })));
  try { io.checkCatalogue(key, items); } catch (error) { return showError(error.message); }
  send(`io-config/${key}`, { items, expectedVersion: config().versions[key] }, 'Catalogue saved.');
}

// ---- Events ----
function submit(form) {
  try {
    const patientId = form.dataset.patient || value('io-patient');
    const localTime = date => date ? new Date(`${date}T12:00:00+02:00`).toISOString() : undefined;
    if (form.id.startsWith('io-chemo-') || ['io-response-form', 'io-anthracycline-form'].includes(form.id)) return submitChemotherapy(form);
    switch (form.id) {
      case 'io-step-form': {
        const pending = form.querySelector('[data-pathway-conflict]');
        if (pending) { pending.scrollIntoView({ block: 'center' }); return; }
        const status = value('io-step-status');
        if (status === form.dataset.status) return;
        return app.saveChange(`oncology/pathways/${encodeURIComponent(form.dataset.id)}/step`, { stepId: form.dataset.step, status, expectedVersion: Number(form.dataset.version) }, 'Pathway updated.', { errorId: 'dialog-error', onConflict: current => {
          data().rows = data().rows.map(row => row.id === current.id ? current : row);
          const step = current.steps.find(item => item.id === form.dataset.step);
          const panel = document.createElement('section');
          panel.dataset.pathwayConflict = '';
          form.append(panel);
          showConflictReview(panel, {
            changes: [{ key: 'status', mine: status, saved: step?.status, overlap: step?.status !== status }],
            description: t('Your form is unchanged. Review the saved values before continuing.'),
            choose: true,
            apply: !step ? null : accepted => {
              const control = form.querySelector('#io-step-status');
              if (accepted.length) control.value = step.status;
              form.dataset.status = step.status;
              form.dataset.version = current.version;
              panel.remove();
              form.querySelector('#dialog-error').hidden = true;
              control.dispatchEvent(new Event('change', { bubbles: true }));
            },
          });
          app.render();
        } });
      }
      case 'io-room-history': return reviewRoomAssignments(form);
      case 'io-register-form': {
        const body = { patientId, agentId: value('io-agent'), kind: value('io-kind'), isolation: value('io-isolation'), from: app.readInputTime('#io-from'), ...(value('io-to') ? { to: localTime(value('io-to')) } : {}), ...(value('io-note') ? { note: value('io-note') } : {}), ...(value('io-sites') ? { sites: value('io-sites') } : {}), ...(value('io-first') ? { firstDetected: value('io-first') } : {}), ...(form.dataset.result ? { sourceResultId: form.dataset.result } : {}) };
        io.draftInfection(body);
        return send('infection/register', body, 'Register entry saved.');
      }
      case 'io-end-form': {
        const row = data().rows.find(item => item.id === form.dataset.id);
        const body = app.dialog.querySelector('#io-error-entry').checked ? { error: true } : { to: app.readInputTime('#io-end') };
        return send(`infection/register/${encodeURIComponent(row.id)}`, { ...body, expectedVersion: row.version }, 'Register entry saved.');
      }
      case 'io-hai-form': {
        const isolate = isolates().find(item => item.id === form.dataset.isolate);
        const body = { patientId: isolate?.patientId || patientId, ...(isolate ? { isolateId: isolate.id, encounterId: isolate.encounterId } : {}), type: value('io-hai-type'), device: value('io-device'), onset: value('io-onset'), decision: value('io-decision'), ...(value('io-note') ? { note: value('io-note') } : {}) };
        io.draftHai(body);
        return send('infection/hai', body, 'Assessment saved.');
      }
      case 'io-notify-form': {
        const body = { patientId, code: value('io-code'), onset: value('io-onset'), certainty: value('io-certainty'), ...(value('io-source') ? { source: value('io-source') } : {}) };
        io.draftNotification(body);
        return send('infection/notifications', body, 'Notification sent.');
      }
      case 'io-staging-form': {
        const row = data().rows.find(item => item.id === form.dataset.id);
        const body = { patientId, code: value('io-code'), basis: value('io-basis'), t: value('io-t'), n: value('io-n'), m: value('io-m'), stage: value('io-stage'), date: value('io-date'), ...(row ? { id: row.id, expectedVersion: row.version } : { encounterId: encounterOf(patientId) }) };
        io.draftStaging(body);
        return send('oncology/staging', body, 'Staging saved.');
      }
      case 'io-performance-form': {
        const body = { patientId, encounterId: encounterOf(patientId), scale: value('io-scale'), score: value('io-score') === '' ? NaN : Number(value('io-score')), time: app.readInputTime('#io-time') };
        io.draftPerformance(body);
        return send('oncology/performance', body, 'Performance status saved.');
      }
      case 'io-board-form': {
        const body = { patientId, encounterId: encounterOf(patientId), boardId: value('io-board'), question: app.dialog.querySelector('#io-question').value };
        io.draftBoardReferral(body);
        return send('oncology/boards', body, 'Patient referred to the tumour board.');
      }
      case 'io-decision-form': {
        const row = data().rows.find(item => item.id === form.dataset.id), treatments = [...form.querySelectorAll('[name="io-treatment"]:checked')].map(box => box.value);
        const body = { treatments, decision: app.dialog.querySelector('#io-decision').value, ...(treatments.some(item => /Radiotherapy/.test(item)) ? { radiotherapy: readRt() } : {}) };
        io.draftDecision(body);
        return send(`oncology/boards/${encodeURIComponent(row.id)}/decision`, { ...body, expectedVersion: row.version }, 'Decision signed and sent.');
      }
      case 'io-rt-form': {
        const row = data().rows.find(item => item.id === form.dataset.id), radiotherapy = readRt();
        io.draftRadiotherapy(radiotherapy);
        return send(`oncology/boards/${encodeURIComponent(row.id)}/radiotherapy`, { radiotherapy, expectedVersion: row.version }, 'Radiotherapy plan sent.');
      }
      case 'io-course-form': {
        const body = { patientId, protocolId: value('io-protocol'), start: value('io-start'), cycles: Number(value('io-cycles')), firstCycle: Number(value('io-first-cycle') || 1), ...readCourseFields() };
        io.draftCourse(body, config().protocols);
        return send('oncology/courses', body, 'Treatment course planned.');
      }
      case 'io-catalogue-form': return saveCatalogue(form);
    }
  } catch (error) { showError(error.message); }
}
const navigateTreatmentCalendar = event => handleCalendarNavigation(event, 'oncology-calendar', ({ date, range }) => { Object.assign(view().treatmentCalendar, { date, range }); app.render(); });
function click(event) {
  if (navigateTreatmentCalendar(event)) return;
  const target = event.target.closest('[data-io-tab], [data-io-onc-tab], [data-io-lab-tab], [data-io-period], [data-io-status], [data-io-contacts], [data-io-register], [data-io-end], [data-io-hai], [data-io-bundle], [data-io-notify], [data-io-catalogue], [data-io-add-row], [data-io-remove-row], [data-io-staging], [data-io-staging-edit], [data-io-performance], [data-io-board], [data-io-decision], [data-io-rt], [data-io-delivery], [data-io-course], [data-io-prescribe], [data-io-medications], [data-io-chemo], [data-io-response], [data-io-anthracycline], [data-io-cycle], [data-io-pathway], [data-io-step], [data-io-print], [data-io-print-now], [data-io-portal], [data-io-onc-open], [data-io-quality], [data-io-path]');
  if (!target) return;
  const { dataset } = target, settings = view();
  if (dataset.ioTab) { settings.infection = dataset.ioTab; return app.render(); }
  if (dataset.ioOncTab) { settings.oncology = dataset.ioOncTab; return app.render(); }
  if (dataset.ioLabTab) { settings.lab = dataset.ioLabTab; return app.render(); }
  if (dataset.ioPeriod) { settings.period = Number(dataset.ioPeriod); return app.render(); }
  if (dataset.ioOncOpen) { settings.patientId = dataset.ioOncOpen; settings.pickedWith = app.state.lastChartPatientId || null; settings.oncology = 'patient'; return app.render(); }
  if (dataset.ioStatus) return statusDialog(dataset.ioStatus);
  if (dataset.ioContacts) return contactsDialog(dataset.ioContacts);
  if (dataset.ioRegister !== undefined) return registerDialog(dataset.ioRegister);
  if (dataset.ioEnd) return endDialog(dataset.ioEnd);
  if (dataset.ioHai !== undefined) return haiDialog(dataset.ioHai);
  if (dataset.ioBundle) return app.saveChange('infection/bundles', { patientId: dataset.ioBundle }, 'Prevention bundle started.');
  if (dataset.ioNotify !== undefined) return notifyDialog(dataset.ioNotify);
  if (dataset.ioCatalogue) return catalogueDialog(dataset.ioCatalogue);
  if (dataset.ioAddRow) return app.dialog.querySelector('#io-catalogue-rows').insertAdjacentHTML('beforeend', catalogueRow(dataset.ioAddRow));
  if (dataset.ioRemoveRow !== undefined) return target.closest('[data-io-row]').remove();
  if (dataset.ioStaging) return stagingDialog(dataset.ioStaging);
  if (dataset.ioStagingEdit) { const row = data().rows.find(item => item.id === dataset.ioStagingEdit); return stagingDialog(row.patientId, row); }
  if (dataset.ioPerformance) return performanceDialog(dataset.ioPerformance);
  if (dataset.ioBoard) return boardDialog(dataset.ioBoard);
  if (dataset.ioDecision) return decisionDialog(dataset.ioDecision);
  if (dataset.ioRt) return rtDialog(dataset.ioRt);
  if (dataset.ioDelivery) { const row = data().rows.find(item => item.id === dataset.ioDelivery); return app.saveChange(`oncology/boards/${encodeURIComponent(row.id)}/delivery`, { expectedVersion: row.version }, 'Treatment record received.'); }
  if (dataset.ioChemo) return chemoDialog(...dataset.ioChemo.split('|'));
  if (dataset.ioPrescribe) return prescribeCourse(dataset.ioPrescribe);
  if (dataset.ioMedications) return app.showPatientMedications(dataset.ioMedications, { encounterId: dataset.ioMedicationEncounter || 'all' });
  if (dataset.ioResponse) return responseDialog(dataset.ioResponse);
  if (dataset.ioAnthracycline) return anthracyclineDialog(dataset.ioAnthracycline);
  if (dataset.ioCourse) return courseDialog(dataset.ioCourse);
  if (dataset.ioCycle) { const [id, number, status] = dataset.ioCycle.split('|'), row = data().rows.find(item => item.id === id); return app.saveChange(`oncology/courses/${encodeURIComponent(id)}/cycle`, { number: Number(number), status, expectedVersion: row.version }, 'Cycle updated.'); }
  if (dataset.ioPathway) return app.saveChange('oncology/pathways', { patientId: dataset.ioPathway }, 'Pathway started.');
  if (dataset.ioStep) return pathwayStepDialog(...dataset.ioStep.split('|'));
  if (dataset.ioPrint) return printCalendar(dataset.ioPrint);
  if (dataset.ioPrintNow !== undefined) { document.body.classList.add('printing-document'); return print(); }
  if (dataset.ioPortal) return app.saveChange('oncology/calendar', { patientId: dataset.ioPortal }, 'Calendar sent to the patient portal.');
  if (dataset.ioQuality) { const item = app.state.ioItem, row = data().rows.find(entry => entry.id === `QC-${item.id}`); return send(`lab-quality/${encodeURIComponent(item.id)}`, { patientId: item.patientId, action: dataset.ioQuality, ...(dataset.ioQuality === 'cancel' ? { expectedVersion: row.version } : {}) }, dataset.ioQuality === 'cancel' ? 'Order cancelled.' : 'Quality markers read.', () => app.showStaffItem(item.id, item.patientId)); }
  if (dataset.ioPath) return pathologyAction(dataset.ioPath, dataset.ioPathVersion);
}
export function installInfectionOncology(context) {
  app = context; installChemotherapy(context);
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./infection-oncology.css', import.meta.url).href }));
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.root.addEventListener('change', event => {
    if (navigateTreatmentCalendar(event)) return;
    if (event.target.id === 'io-onc-patient') { view().patientId = event.target.value; view().pickedWith = app.state.lastChartPatientId || null; app.render(); }
    if (event.target.dataset.ioBundleItem) {
      const [id, index] = event.target.dataset.ioBundleItem.split('|'), row = data().rows.find(item => item.id === id);
      app.saveChange(`infection/bundles/${encodeURIComponent(id)}`, { item: Number(index), done: event.target.checked, expectedVersion: row.version }, 'Prevention bundle updated.');
    }
  });
  app.dialog.addEventListener('change', event => {
    const { target } = event;
    if (target.id === 'io-step-status') app.dialog.querySelector('[form="io-step-form"][type="submit"]').disabled = target.value === target.form.dataset.status;
    if (target.dataset.microOrganism !== undefined) app.dialog.querySelector(`[data-micro-mics="${target.dataset.microOrganism}"]`).innerHTML = micInputs(microCtx(), target.dataset.microOrganism, target.value);
    if (target.id === 'io-scale') app.dialog.querySelector('#io-score-field').innerHTML = scoreField(target.value);
    if (target.id === 'io-agent') app.dialog.querySelector('#io-isolation').value = io.agents.find(item => item.id === target.value)?.isolation || 'Contact';
    if (target.name === 'io-treatment') {
      const holder = app.dialog.querySelector('#io-rt-holder'), active = [...app.dialog.querySelectorAll('[name="io-treatment"]:checked')].some(box => box.value === 'Radiotherapy');
      holder.hidden = !active;
      holder.querySelector('fieldset').disabled = !active;
    }
  });
  app.dialog.addEventListener('input', event => {
    const form = event.target.closest('#io-room-history');
    if (form) form.querySelector('[data-room-results]').textContent = '';
  });
  app.dialog.addEventListener('submit', event => {
    if (!/^io-/.test(event.target.id || '')) return;
    event.preventDefault();
    submit(event.target);
  });
}
