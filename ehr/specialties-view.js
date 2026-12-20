// R8 Specialty records: patient pages, chart links, header badges, Tasks and record dialogs (rules in ehr/specialties.js).
import { getDemoNow, tallinnDate, tests, formulary } from './model.js';
import { t, localeTag, recordText } from './i18n.js';
import { staff } from './care-teams.js';
import { staffPicker } from './staff-search.js';
import { canBook, appointmentCancelButton, appointmentStatusBadge, outpatientCalendar } from './outpatient.js';
import { plainText } from './rich-text.js';
import {
  kinds, groups, specialtyGroups, canWrite, optionsFor, checkValues, checkFields, seedCatalogues, nrsScore, nutritionNeeds, intakeSummary, kitchenList, dueDate, gestation, partogramAlerts,
  involuntaryState, involuntaryDetails, relativeNoticeRecipients, courtNoticePayload, studies, study, studyVisits, operators, screeningDue, specialtyBadges as badgesFor, specialtyTasks, modalityWorklist,
  catalogueFields, catalogueTitles, canEditCatalogues, checkCatalogue, addDays, resuscitationEvents, respiratoryTimeline, respiratoryText, respiratoryFields, respiratoryKeysFor, respiratorySettingKeys, rehabResponsible,
  singleOpenKinds, canAddEntry, fixedObservationFields, isObserverOrder, observationCheckDue, nextCheckTime, checkEntry, ctgLabels, iddsiFood,
} from './specialties.js';
import { dialysisSeriesPlan } from './dialysis.js';
import { canAdmit } from './adt.js';
import { allows, documentAccessLevel, isNurse, releasesRecords } from './permissions.js';
import { caesareanUrgencies } from './or-icu.js';
import { departments } from './wards.js';
import { nilByMouth, dietState } from './nursing.js';
import { inputValue, richText, h, errorBox, showError, icon, addButton, sectionHeader, cancel, decimal, decimalText, decimalInput, csvText, downloadFile, searchableSelect, footer } from './views.js';
import { canSearchRecords } from './reports.js';
import { offerTubeRemoval } from './nursing-view.js';
import { vaccinationList } from './interop-view.js';
import { accessComplications, followUpState, cultureOrganisms, dialysisReport, latestResult, nephrologyVisitWithin, predialysisCandidate, krtPaused } from './nephrology.js';

let app = null, kitchen = { date: null, meal: 'lunch', ward: false }, catalogueKey = 'menus', catalogueRows = null, reportPeriod = null;
const staffSources = ['staff', 'doctors', 'nurses', 'observers', 'rehabStaff', 'psychiatrists'];
const closedStatuses = ['Stopped', 'Closed', 'Ended', 'Completed', 'Withdrawn', 'Not proceeding', 'Recovery completed', 'Returned from leave', 'Cancelled', 'Entered in error'];
const isOpen = item => !closedStatuses.includes(item.status);
const catalogues = () => app.state.specialties?.catalogues || seedCatalogues;
const people = () => app.state.demoUsers?.length ? app.state.demoUsers : staff;
const allRecords = () => app.records().flatMap(record => record.specialties || []);
const recordOf = patientId => app.records().find(record => record.patient.id === patientId);
const context = record => ({ catalogues: catalogues(), people: people(), appointments: app.state.outpatient?.appointments || [], referrals: app.state.referrals || [], labResults: app.state.labResults || [], patientId: record?.patient?.id, record, values: {} });
const writer = kind => app.state.role === 'clinician' && canWrite(kind, app.state.currentUser);
const canTakeObservation = item => item?.kind === 'observation' && item.status === 'Active'
  && writer(item.kind) && isNurse(app.state.currentUser) && app.state.currentUser.id
  && app.state.currentUser.id !== item.values.nurseId;
const nameOf = id => people().find(person => person.id === id)?.name || id;
const number = value => new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 2 }).format(value);
const day = value => app.date(value + 'T12:00:00Z', { year: 'numeric' });
const button = (label, attribute, primary = false) => `<button class="${primary ? 'primary-button' : 'secondary-button'}" ${attribute}>${h(t(label))}</button>`;
function newRecordButton(kind) {
  const title = kinds[kind].title;
  return addButton(title, `data-spc-new="${h(kind)}" aria-label="${h(t('Add record: {record}', { record: t(title) }))}"`);
}
const identity = record => app.patientIdentity(record.patient);
const printHeader = () => `<div class="print-only print-header"><strong>${h(t('Taara Regional Hospital'))}</strong><span>${h(t('Demonstration document with fictional data'))}</span></div>`;
const rows = (pairs, className = '') => `<dl class="source-details ${className}">${pairs.map(([label, value]) => `<dt>${h(t(label))}</dt><dd>${value}</dd>`).join('')}</dl>`;

function optionText(field, value, record) {
  if (staffSources.includes(field.source)) return nameOf(value);
  if (['appointments', 'dialysisAppointments'].includes(field.source)) { const item = (app.state.outpatient?.appointments || []).find(entry => entry.id === value); return item ? app.stamp(item.start) : value; }
  if (field.source === 'studies') return t(study(value)?.label || value);
  // A specialty record carries patientId, a chart carries patient: patient-scoped options come from the chart.
  const option = optionsFor(field, { ...context(record?.patient ? record : recordOf(record?.patientId)), values: record?.values || {} }).find(([key]) => key === value);
  return t(option ? option[1] : value);
}
function valueText(field, value, record) {
  if (value === null || value === undefined || (Array.isArray(value) && !value.length)) return '—';
  if (field.type === 'check') return h(t(value ? 'Yes' : 'No'));
  if (field.type === 'multi') return value.map(item => h(optionText(field, item, record))).join(', ');
  if (field.type === 'select') return h(optionText(field, value, record));
  if (field.type === 'date') return day(value);
  if (field.type === 'datetime') return app.stamp(value);
  if (field.type === 'number') return number(value);
  return field.type === 'area' && !field.plain ? richText(value) : `<span class="epi-text">${h(value)}</span>`;
}
// One form control per field; ids are `${prefix}-${key}`.
function control(field, value, record, prefix) {
  const id = `${prefix}-${field.key}`, label = h(t(field.label));
  if (field.type === 'datetime') return app.timeField(id, field.label, value);
  if (field.type === 'check') return `<label class="check-row"><input type="checkbox" id="${id}" ${value ? 'checked' : ''}/>${label}</label>`;
  const options = () => optionsFor(field, { ...context(record), values: record?.values || {} });
  if (field.source === 'rfk') {
    const selected = (value || []).map(code => [code, h(optionText(field, code, record))]);
    return `<label class="field">${label}${searchableSelect(id, field.label, selected, value || [], 'multiple data-reference="rfk"')}</label>`;
  }
  if (field.type === 'multi') return `<fieldset class="field specialty-multi"><legend>${label}</legend><div class="row wrap">${options().map(([key]) => `<label class="check-row"><input type="checkbox" data-multi="${prefix}-${field.key}" value="${h(key)}" ${value?.includes(key) ? 'checked' : ''}/>${h(optionText(field, key, record))}</label>`).join('')}</div></fieldset>`;
  if (field.type === 'select' && staffSources.includes(field.source)) {
    const allowed = new Set(options().map(([key]) => key)), eligible = people().filter(person => allowed.has(person.id) && person.id !== field.excludeId);
    return staffPicker(id, field.label, eligible, allowed.has(value) && value !== field.excludeId ? value : field.required && !['orderedById', 'examinerId'].includes(field.key) ? eligible[0]?.id : null, { required: Boolean(field.required) });
  }
  if (field.type === 'select') return `<label class="field">${label}<span class="select-wrap"><select ${field.source || options().length >= 15 ? 'data-searchable' : ''} id="${id}" aria-label="${label}">${field.required ? '' : `<option value="">${h(t('Not recorded'))}</option>`}${options().map(([key]) => `<option value="${h(key)}" ${key === value ? 'selected' : ''}>${h(optionText(field, key, record))}</option>`).join('')}</select></span></label>`;
  if (field.type === 'area') return `<label class="field">${label}<textarea ${field.plain ? '' : 'data-rich-text maxlength="4000"'} id="${id}" aria-label="${label}" rows="3">${h(value || '')}</textarea></label>`;
  if (field.type === 'number') return `<label class="field">${label}<input ${decimalInput} id="${id}" aria-label="${label}" min="${field.min}" max="${field.max}" value="${h(typeof value === 'number' ? decimalText(value) : value ?? '')}"/></label>`;
  if (field.type === 'date') return `<label class="field">${label}<input type="date" id="${id}" aria-label="${label}" value="${value || ''}"/></label>`;
  return `<label class="field">${label}<input id="${id}" aria-label="${label}" maxlength="160" value="${h(value || '')}"/></label>`;
}
function readControls(fieldList, prefix) {
  const values = {};
  for (const field of fieldList) {
    const selector = `#${prefix}-${field.key}`, element = app.dialog.querySelector(selector);
    if (field.type === 'datetime') values[field.key] = app.readInputTime(selector) || null;
    else if (field.type === 'check') values[field.key] = element.checked;
    else if (field.source === 'rfk') values[field.key] = [...element.selectedOptions].map(option => option.value);
    else if (field.type === 'multi') values[field.key] = [...app.dialog.querySelectorAll(`[data-multi="${prefix}-${field.key}"]:checked`)].map(box => box.value);
    else if (field.type === 'number') values[field.key] = element.value === '' ? null : decimal(element.value);
    else values[field.key] = (field.preserveWhitespace ? inputValue(element) : inputValue(element).trim()) || null;
  }
  return values;
}

// Today's unrecorded dialysis session, for the chart's pending work.
export function dialysisSessionDue() {
  const record = app.record();
  // Wave 8: the dialysis nurse starts from the chart, so today's unrecorded dialysis session is offered here, not only under Nephrology.
  const today = tallinnDate(getDemoNow()), sessionToday = (app.state?.outpatient?.appointments || []).find(item => item.patientId === record.patient.id && item.clinic === 'Dialysis' && !['Cancelled', 'No-show'].includes(item.status) && tallinnDate(item.start) === today && Date.parse(item.start) <= Date.parse(getDemoNow()) && !(record.specialties || []).some(entry => entry.kind === 'dialysisSession' && entry.values.appointmentId === item.id && entry.status !== 'Entered in error'));
  return sessionToday && writer('dialysisSession') ? `<p class="small">${h(t('Dialysis today'))} · ${app.stamp(sessionToday.start)} · ${h(t(sessionToday.room))} <button class="text-button" data-spc-session="${h(sessionToday.id)}">${h(t('Record session'))}</button></p>` : '';
}
const recordButton = item => `<button class="encounter-item" data-spc-record="${h(item.id)}"><span class="encounter-heading"><strong>${h(t(kinds[item.kind].title))}</strong><span>${item.kind === 'respiratorySupport' ? h(recordText(respiratoryText(item.values))) + ' · ' : ''}${h(t(item.status))}</span></span><span class="encounter-dates">${app.date(item.createdAt, { year: 'numeric' })} · ${h(item.author)}</span></button>`;

export function specialtyBadges() {
  const record = app.record();
  // SIM13 4N4 / SIM16 1f: one current diet in the header: nil by mouth from the newer of the nurse's instruction and the diet order,
  // otherwise the diet order's IDDSI levels, so a care assistant can see whether and what to feed.
  const psychiatric = documentAccessLevel(app.state?.currentUser, 'psychiatry') !== 'none';
  const allBadges = badgesFor(record, getDemoNow(), { records: app.records?.() || [], labResults: app.state?.labResults || [] }).filter(badge => badge.text !== 'Nil by mouth' && (psychiatric || !badge.legal));
  const diet = dietState(record, app.state?.nursing?.entries);
  const level = key => diet.order?.values[key] ? Number(diet.order.values[key]) : '–';
  if (diet.nilByMouth) allBadges.push({ text: 'Nil by mouth', tone: 'amber', care: 'nursing-care' });
  else if (diet.order?.values.textureLevel || diet.order?.values.drinkLevel) allBadges.push({ text: 'IDDSI {food}/{drinks}', params: { food: level('textureLevel'), drinks: level('drinkLevel') }, tone: 'amber', care: 'nursing-care' });
  // SIM16: nil by mouth from a later time (e.g. from midnight before theatre) is announced before it starts.
  if (!diet.nilByMouth && diet.upcoming?.diet === 'Nil by mouth') allBadges.push({ text: 'Nil by mouth from {time}', params: { time: app.stamp(diet.upcoming.from) }, tone: 'amber', care: 'nursing-care' });
  const label = badge => {
    const params = Object.fromEntries(Object.entries(badge.params || {}).map(([key, value]) => [key, typeof value === 'string' ? t(value) : value]));
    return t(badge.text, params);
  };
  const screening = allBadges.filter(badge => badge.group === 'screening');
  const primary = [], secondary = [];
  const studyIds = new Set((record.specialties || []).filter(item => item.kind === 'studyEnrolment').map(item => item.id));
  for (const badge of allBadges) {
    if (badge.group === 'screening') continue;
    (studyIds.has(badge.id) ? primary : secondary).push(`<button class="badge ${badge.tone}" ${badge.care ? `data-care="${badge.care}"` : badge.id ? `data-spc-record="${h(badge.id)}"` : `data-spc-hub="${badge.group}"`}>${h(label(badge))}</button>`);
  }
  if (screening.length) {
    const screeningDetails = h(screening.map(label).join('; '));
    primary.push(`<button class="badge neutral" data-spc-hub="screening" title="${screeningDetails}" aria-label="${screeningDetails}">${h(t('Screening'))}</button>`);
  }
  // Mother and newborn charts link to each other; the linked chart opens through the usual access check.
  for (const item of record.specialties || []) {
    const [text, id] = item.kind === 'newborn' ? ['Mother: {name}', item.motherId] : item.kind === 'birth' && item.newbornId ? ['Newborn: {name}', item.newbornId] : [];
    const other = id && recordOf(id);
    if (other) secondary.push(`<button class="source-link" data-patient="${h(id)}">${h(t(text, { name: other.patient.name }))}</button>`);
  }
  const wrap = badges => badges.length ? `<div class="specialty-badges">${badges.join('')}</div>` : '';
  return { primary: wrap(primary), secondary: wrap(secondary) };
}

export function specialtyTasksBlock() {
  if (app.state.role !== 'clinician') return '';
  const tasks = specialtyTasks(app.records(), app.state.currentUser, getDemoNow(), { appointments: app.state.outpatient?.appointments || [], people: people() });
  if (!tasks.length) return '';
  return `<section class="panel"><div class="panel-header"><h2>${h(t('Specialty work items'))}</h2></div><div class="work-task-list">${tasks.map(task => {
    const record = recordOf(task.patientId), params = { ...task.params, ...(task.params?.visit ? { visit: t(task.params.visit) } : {}) };
    return `<article class="work-task"><div><strong>${h(t(task.text, params))}</strong><p><button class="source-link" data-patient="${h(task.patientId)}">${h(record.patient.name)}</button> · ${app.stamp(task.time)}</p></div><div class="work-task-actions">${button('Open record', `data-spc-record="${h(task.id)}"`)}</div></article>`;
  }).join('')}</div></section>`;
}

// The chooser leads to patient pages; shared operational tools have their own labeled section.
function showHub(group) {
  app.state.specialtyGroup = groups.some(([id]) => id === group) ? group : 'all';
  app.state.module = 'care';
  app.state.careView = 'specialties';
  app.closeDialog();
  app.render();
  const heading = app.root.querySelector?.('#workspace h1, .topbar .page-title');
  if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  globalThis.scrollTo?.(0, 0);
}

// SIM16 1e/3c: the scores an area relies on, with the latest result, one click away: the nurse's NRS-2002 and GUSS for the
// dietitian, and the mobility and falls tests for the physiotherapist (the score dialog records a new one).
const mobilityTests = [['tug', 'TUG'], ['fac', 'FAC'], ['barthel', 'Barthel'], ['morse', 'Morse']];
function scoreButtons(record, ids) {
  const latest = id => (record.scores || []).filter(item => item.scoreId === id && item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
  return `<ul class="nu-scores">${ids.map(([id, label]) => { const last = latest(id); return `<li><button type="button" class="secondary-button" data-pc-score="${id}">${h(label)}</button> ${last ? `<span class="small">${h(recordText(last.display))}${last.band ? ` · ${h(recordText(last.band))}` : ''} · ${app.stamp(last.at)} · ${h(last.by)}</span>` : `<span class="small muted">${h(t('Not assessed'))}</span>`}</li>`; }).join('')}</ul>`;
}
// SIM16 1f/1e: meals the ward charted (intake "Meal" or the food-chart intervention), newest first, for the dietitian.
function mealsEaten(record) {
  const rows = (app.state.nursing?.entries || []).filter(item => item.patientId === record.patient.id && item.status !== 'Entered in error' && (item.kind === 'fluid' ? item.route === 'Meal' : item.kind === 'intervention' && item.eatenPercent !== undefined))
    .toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, 6);
  return rows.length ? `<p class="small"><strong>${h(t('Meals eaten'))}</strong>: ${rows.map(item => `${app.stamp(item.time)} ${item.eatenPercent} %${item.texture ? ` (${h(t(iddsiFood[item.texture]))})` : ''}`).join(' · ')}</p>` : '';
}
export function renderSpecialtyCare() {
  const group = app.state.specialtyGroup || 'all';
  const record = app.record();
  if (group === 'all' || !groups.some(([id]) => id === group)) {
    // Only areas with this patient's records or a record type the person writes (a physiotherapist sees rehabilitation, not psychiatry).
    const choices = specialtyGroups(app.state.currentUser, record).map(([id, label]) => {
      const own = (record.specialties || []).filter(item => kinds[item.kind].group === id), count = own.length;
      // The patient's own records when there are any, else the record types the area offers.
      const description = (count ? [...new Set(own.map(item => kinds[item.kind].title))] : Object.values(kinds).filter(definition => definition.group === id && !definition.retired).map(definition => definition.title)).map(title => t(title)).join(' · ');
      return `<button class="specialty-choice" data-spc-hub="${id}"><span class="spread"><strong>${h(t(id === 'screening' ? 'Screening records' : label))}</strong><span class="small muted">${h(t('Records: {count}', { count }))}</span></span><span class="small muted">${h(description)}</span></button>`;
    }).join('');
    // SIM14 0O2: the patient's open records (a pregnancy, a labour) are one click from the tab.
    const open = (record.specialties || []).filter(item => isOpen(item) && item.status !== 'Recorded');
    return app.heading('Specialty records') + `<section class="panel specialty-care"><div class="panel-body stack">${identity(record)}${open.length ? `<div class="encounter-list">${open.map(recordButton).join('')}</div>` : ''}<p class="small muted">${h(t('Choose the records you want to view or add for this patient.'))}</p><div class="specialty-choices">${choices}</div></div></section>`;
  }
  const title = group === 'screening' ? 'Screening records' : groups.find(([id]) => id === group)[1];
  const own = (record.specialties || []).filter(item => kinds[item.kind].group === group).toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const creatable = Object.entries(kinds).filter(([kind, definition]) => definition.group === group && writer(kind) && !['newborn', 'telemedicine'].includes(kind) && (!definition.sex || definition.sex === record.patient.sex));
  const extras = {
    nutrition: () => `${scoreButtons(record, [['nrs2002', 'NRS-2002'], ['guss', 'GUSS']])}${mealsEaten(record)}<div class="row wrap">${button('Patient meal orders', 'data-spc-kitchen')}${button('Home nutrition services', 'data-spc-home')}</div>`,
    rehabilitation: () => scoreButtons(record, mobilityTests),
    obstetrics: () => record.patient.sex === 'Female' ? '' : `<p class="small muted">${h(t('Pregnancy, labour and birth records are for female patients. A newborn record opens from the mother’s birth record.'))}</p>`,
    nephrology: () => { const egfr = latestResult(record, 'egfr'); return `<p class="small">${h(t('Latest eGFR'))}: ${egfr ? `${number(egfr.value)} ${h(tests.egfr.unit)} · ${app.date(egfr.time, { year: 'numeric' })}` : '—'}${predialysisCandidate(record) ? ` · <span class="badge amber">${h(t('Below 20: the patient can join the predialysis programme'))}</span>` : ''}</p><p class="small muted">${h(t('Send a new dialysis patient to Nexadia Expert and file its dialysis reports under Data exchange.'))}</p>`; },
    screening: () => { const due = screeningDue(record); return `<p class="small">${due.length ? h(t('Screening due: {programme}', { programme: due.map(item => t(item.label)).join(', ') })) : h(t('No screening due for this patient.'))}</p>`; },
    telemedicine: () => `<p class="small muted">${h(t('Video visits are documented with the patient’s authentication. The connection is a demo placeholder.'))}</p>${writer('telemedicine') ? button('Start video visit (demo)', 'data-spc-video', true) : ''}`,
    cardiology: () => `<p class="small muted">${h(t('Coronary angiography and pacemaker implantation are booked in Operating rooms (Angiography suite). A bedside echocardiogram is ordered as the service “Transthoracic echocardiography” (New order); its report (LVEF, findings and valves, conclusion) is written when the performing doctor marks it done.'))}</p>`,
  };
  const shared = {
    nutrition: () => `<p class="small muted">${h(t('Reference catalogues used across patients.'))}</p><div class="row wrap">${button('Catalogues', 'data-spc-catalogue')}${button('Kitchen order list', 'data-spc-kitchen="ward"')}</div>`,
    research: () => `${button('Study register and candidate search', 'data-spc-studies')}`,
    dialysis: () => `<p class="small muted">${h(t('Access complications and PD peritonitis rate across patients.'))}</p>${button('Dialysis reports', 'data-spc-report')}`,
    cardiology: () => `<p class="small muted">${h(t('Device worklist across patient bookings you may access.'))}</p>${button('Modality worklist (demo)', 'data-spc-worklist')}`,
  };
  const sharedTools = shared[group] ? `<details class="specialty-shared-tools"><summary>${h(t('Shared tools'))}</summary><div class="stack">${shared[group]()}</div></details>` : '';
  const actions = creatable.map(([kind]) => newRecordButton(kind)).join('');
  return app.heading(title, '', button('All specialty records', 'data-spc-hub="all"')) + `<section class="panel specialty-care">${sectionHeader('Patient records', actions)}<div class="panel-body stack">${identity(record)}${extras[group]?.() || ''}<div class="encounter-list">${own.map(recordButton).join('') || `<p class="empty">${h(t('No records for this patient.'))}</p>`}</div>${sharedTools}</div></section>` + (group === 'dialysis' ? dialysisPanel() : '');
}

function dialysisPanel() {
  const record = app.record();
  const sessions = (app.state.outpatient?.appointments || []).filter(item => item.patientId === record.patient.id && item.clinic === 'Dialysis' && !['Cancelled', 'No-show'].includes(item.status)).toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const book = canBook(app.state.currentUser) ? addButton('Book a dialysis series', 'data-spc-dialysis-series') : '';
  const rows = sessions.map(item => {
    const entry = (record.specialties || []).find(entry => entry.kind === 'dialysisSession' && entry.values.appointmentId === item.id && entry.status !== 'Entered in error');
    const session = entry ? `<button class="text-button" data-spc-record="${h(entry.id)}">${h(t('Session record'))}</button>`
      : writer('dialysisSession') && Date.parse(item.start) <= Date.parse(getDemoNow()) ? `<button class="text-button" data-spc-session="${h(item.id)}">${h(t('Record session'))}</button>` : '';
    const cancelBooking = appointmentCancelButton(item, app.state.currentUser, app.state.role);
    return `<li class="dialysis-session">
      <time datetime="${h(item.start)}"><strong>${app.date(item.start, { weekday: 'short', year: 'numeric' })}</strong> <span>${app.time(item.start)}${item.end ? '–' + app.time(item.end) : ''}</span></time>
      <span class="dialysis-room">${h(t(item.room))}</span>
      ${appointmentStatusBadge(item)}
      ${session || cancelBooking ? `<div class="row wrap">${session}${cancelBooking}</div>` : ''}
    </li>`;
  }).join('');
  return `<section class="panel dialysis-sessions">${sectionHeader('Booked dialysis sessions', book)}${rows ? `<ul>${rows}</ul>` : `<div class="panel-body"><p class="empty">${h(t('No dialysis sessions booked.'))}</p></div>`}</section>`;
}
function showDialysisSeries() {
  if (!canBook(app.state.currentUser)) return;
  const templates = (app.state.outpatient?.templates || []).filter(item => item.clinic === 'Dialysis' && item.status !== 'Removed' && item.validTo >= tallinnDate(getDemoNow()));
  app.openDialog('Book a dialysis series', `<form id="spc-series-form" class="stack">${identity(app.record())}<div class="field-grid"><label class="field">${h(t('Dialysis station'))}<span class="select-wrap"><select data-searchable id="spc-series-template" aria-label="${h(t('Dialysis station'))}">${templates.map(item => `<option value="${h(item.id)}">${h(recordText(item.room))} · ${h(item.from)}–${h(item.to)} · ${day(item.validFrom)} – ${day(item.validTo)}</option>`).join('')}</select></span></label><label class="field">${h(t('From date'))}<input type="date" id="spc-series-from" aria-label="${h(t('From date'))}" min="${tallinnDate(getDemoNow())}" value="${addDays(tallinnDate(getDemoNow()), 3)}" required/></label><label class="field">${h(t('Total sessions'))}<input type="number" id="spc-series-sessions" aria-label="${h(t('Total sessions'))}" min="1" max="36" value="6" required/></label></div><fieldset><legend>${h(t('Weekdays'))}</legend><div class="choice-list" id="spc-series-weekdays">${dialysisWeekdays(templates[0])}</div></fieldset><p class="small" id="spc-series-frequency" aria-live="polite">${h(t('Sessions per week: {count}', { count: templates[0]?.weekdays.length || 0 }))}</p><p class="small muted">${h(t('Books only the selected weekdays. Dialysis stations work on public holidays; a day that cannot be booked is listed below before you book.'))}</p><div id="spc-series-preview" class="reversal-preview" aria-live="polite"></div><p class="small muted">${h(t('A department head or administrator can add a station in Appointment times → More → Open slots → Room → New external dialysis station.'))}</p>${errorBox('spc-series-error')}</form>`, `${cancel()}${button('Book series', `type="submit" form="spc-series-form"${templates.length ? '' : ' disabled'}`, true)}`);
  seriesPreview();
}
// The dates the series would book, its last session, the weekdays it passes over and other appointments on session days.
function seriesPreview() {
  const form = app.dialog.querySelector('#spc-series-form'), target = form?.querySelector('#spc-series-preview');
  if (!target) return;
  const calendar = outpatientCalendar(app.state), template = calendar.templates.find(item => item.id === inputValue(form.querySelector('#spc-series-template')));
  const from = inputValue(form.querySelector('#spc-series-from')), sessions = Number(inputValue(form.querySelector('#spc-series-sessions')));
  const weekdays = [...form.querySelectorAll('[name="spc-series-weekday"]:checked')].map(item => Number(item.value));
  form.dataset.starts = '';
  if (!template || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !(sessions >= 1) || !weekdays.length) { target.innerHTML = ''; return; }
  const plan = dialysisSeriesPlan({ template, from, sessions, weekdays, record: app.record(), calendar });
  form.dataset.starts = plan.slots.map(slot => slot.start).join(',');
  const list = items => `<ul class="small">${items.join('')}</ul>`;
  target.innerHTML = `<div class="eyebrow">${h(t('Sessions to book: {count}', { count: plan.slots.length }))}${plan.slots.length ? ' · ' + h(t('last session {date}', { date: app.stamp(plan.slots.at(-1).start) })) : ''}</div>${plan.slots.length < sessions ? `<p class="dialog-error">${h(t('Not enough free dialysis slots in the next four months.'))}</p>` : ''}`
    + (plan.skipped.length ? `<p class="small"><strong>${h(t('Not booked on these days'))}</strong></p>${list(plan.skipped.map(item => `<li>${day(item.date)} · ${h(t(item.reason))}</li>`))}` : '')
    + (plan.sameDay.length ? `<p class="small"><strong>${h(t('Other appointments on session days'))}</strong></p>${list(plan.sameDay.map(item => `<li>${app.stamp(item.start)} · ${h(t(item.clinic))} · ${h(t(item.room))}</li>`))}` : '');
}
function dialysisWeekdays(template) {
  return [1, 2, 3, 4, 5, 6, 7].map(day => `<label><input type="checkbox" name="spc-series-weekday" value="${day}" ${template?.weekdays.includes(day) ? 'checked' : 'disabled'}/><span>${h(app.date(addDays('2026-11-30', day - 1) + 'T12:00:00Z', { day: undefined, month: undefined, weekday: 'long' }))}</span></label>`).join('');
}

// Settings are held until changed. Each row has its own scale and the same elapsed-time axis.
function respiratoryPlot(events, key, label, unit) {
  const values = events.map(event => event.setting?.[key]).filter(Number.isFinite);
  if (!values.length) return '';
  const low = Math.min(...values), high = Math.max(...values);
  const range = high === low ? unit : `${number(low)}–${number(high)} ${unit}`;
  let path = '', points = '', reading = '–';
  events.forEach(({ setting, episode, x }, index) => {
    const value = setting?.[key], previous = events[index - 1];
    reading = '–';
    if (!Number.isFinite(value)) return;
    const y = high === low ? 16 : (27 - 22 * (value - low) / (high - low)).toFixed(2);
    const before = previous?.episode === episode ? previous.setting?.[key] : null;
    const connected = Number.isFinite(before);
    path += connected ? `H${x}V${y}` : `M${x} ${y}`;
    const arrow = !connected || value === before ? '' : value > before ? ' ↑' : ' ↓';
    reading = number(value) + arrow;
    points += `<circle cx="${x}%" cy="${y}" r="2.4" data-point="${index}" data-reading="${h(reading)}"/>`;
  });
  return `<div class="resp-row" data-resp-key="${key}">
    <span>${h(label)}<small>${h(range)}</small></span>
    <svg class="resp-plot" height="32" width="100%" aria-hidden="true">
      <svg width="100%" height="32" viewBox="0 0 100 32" preserveAspectRatio="none"><path d="${path}" vector-effect="non-scaling-stroke"/></svg>
      <line x1="100%" x2="100%" y1="0" y2="32"/>${points}
    </svg>
    <strong>${h(reading)}</strong>
  </div>`;
}

// Both the ICU panel and an individual support record use the same event list and cursor.
export function respiratoryHistory(record, stamp = app.stamp) {
  const events = [];
  for (const episode of (record.specialties || []).filter(item => item.kind === 'respiratorySupport')) {
    for (const setting of respiratoryTimeline({ specialties: [episode] })) {
      const mode = [setting.mode, setting.ventilatorMode].filter(Boolean).map(recordText).join(' · ');
      events.push({ episode, setting, time: setting.changedAt, mode, text: recordText(respiratoryText(setting)), by: setting.by });
    }
    const stop = episode.stoppedAt || episode.statusAt || episode.updatedAt;
    if (episode.status === 'Stopped' && stop) {
      const text = t('Respiratory support stopped');
      events.push({ episode, time: stop, mode: text, text, by: episode.stoppedBy || episode.statusBy });
    }
  }
  if (!events.length) return `<p class="small muted">${h(t('No respiratory support recorded.'))}</p>`;
  events.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const last = events.at(-1), start = Date.parse(events[0].time), span = Date.parse(last.time) - start;
  for (const event of events) event.x = span ? Number((100 * (Date.parse(event.time) - start) / span).toFixed(3)) : 100;
  const history = `<ul class="small">${events.map(event => `<li data-x="${event.x}" data-mode="${h(event.mode)}"${event === last ? ' aria-current="true"' : ''}><time>${h(stamp(event.time))}</time> · ${h(event.text)}${event.by ? ` · ${h(event.by)}` : ''}</li>`).join('')}</ul>`;
  if (!span || events.filter(event => event.setting).length < 2) return history;
  const plots = [
    ['fio2', 'FiO₂', '%'], ['peep', 'PEEP', 'cmH₂O'], ['tidalVolume', t('Tidal volume'), 'mL'],
    ['setRate', t('Set rate'), '/min'], ['flow', t('Oxygen flow'), 'L/min'], ['pressure', t('Pressure'), 'cmH₂O'],
  ].map(([key, label, unit]) => respiratoryPlot(events, key, label, unit)).join('');
  if (!plots) return history;
  return `<div class="resp-trends" data-index="${events.length - 1}">
    <div class="resp-nav">
      <button type="button" class="text-button" data-resp-step="-1" aria-label="${h(t('Previous setting'))}">${icon('chevronDown')}</button>
      <time>${h(stamp(last.time))}</time>
      <button type="button" class="text-button" data-resp-step="1" aria-label="${h(t('Next setting'))}" disabled>${icon('chevronDown')}</button>
      <button type="button" class="text-button" data-resp-step="last" disabled>${h(t('Latest'))}</button>
    </div>
    <div class="resp-mode">${h(last.mode)}</div>
    <span class="sr-only" aria-live="polite"></span>
    ${plots}
    <div class="resp-axis"><span>${h(stamp(events[0].time))}</span><span>${h(stamp(last.time))}</span></div>
    <details><summary>${h(t('Respiratory support changes'))}</summary>${history}</details>
  </div>`;
}

function inspectRespiratoryTrend(event, control) {
  const chart = control.closest('.resp-trends'), events = [...chart.querySelectorAll('li[data-x]')];
  const step = control.dataset.respStep, last = events.length - 1;
  let index;
  if (step) index = step === 'last' ? last : Number(chart.dataset.index) + Number(step);
  else {
    const bounds = control.getBoundingClientRect(), x = 100 * (event.clientX - bounds.left) / bounds.width;
    const distance = item => Math.abs(Number(item.dataset.x) - x);
    index = events.reduce((best, item, i) => distance(item) <= distance(events[best]) ? i : best, 0);
  }
  const selected = events[index];
  events[chart.dataset.index].removeAttribute('aria-current');
  selected.setAttribute('aria-current', 'true');
  chart.dataset.index = index;
  chart.querySelector('[aria-live]').textContent = selected.textContent;
  chart.querySelector('.resp-nav time').textContent = selected.querySelector('time').textContent;
  chart.querySelector('.resp-mode').textContent = selected.dataset.mode;
  for (const button of chart.querySelectorAll('[data-resp-step]')) button.disabled = button.dataset.respStep === '-1' ? index === 0 : index === last;
  for (const row of chart.querySelectorAll('.resp-row')) {
    row.querySelector('strong').textContent = row.querySelector(`[data-point="${index}"]`)?.dataset.reading || '–';
    const cursor = row.querySelector('line');
    for (const key of ['x1', 'x2']) cursor.setAttribute(key, selected.dataset.x + '%');
  }
}
// Kind-specific summaries in the record dialog.
export function safetyReviewDetails(item) {
  const latest = item.entries.at(-1);
  if (!latest) return null;
  const scheduled = item.entries.findLast(entry => entry.nextReview);
  return { latest, nextReview: scheduled?.nextReview || item.values.reviewAt };
}

export function courtNoticeText(item, record, stamp, courts) {
  const sent = item.messages.find(message => message.key === 'courtNotice');
  // An older message may contain only the original values and entries.
  // Never fill missing parts of a sent notice from the current chart.
  const notice = sent ? sent.payload || {} : courtNoticePayload(item, record);
  const { values = {}, patient } = notice;
  const court = sent ? sent.to : courts.find(entry => entry.id === values.courtId)?.label || values.courtId;
  const lines = [];
  if (sent && !notice.restraints) lines.push(t('The saved notice is incomplete. Only details saved when it was sent are shown.'));
  if (court) lines.push(`${t('Addressee')}: ${t(court)}`);
  if (patient) lines.push(`${t('Patient')}: ${[patient.name, patient.personalCode].filter(Boolean).join(', ')}`);
  if (values.start) lines.push(`${t('Start')}: ${stamp(values.start)}`);
  if (values.basis) lines.push(`${t('Legal basis')}: ${t(values.basis)}`);
  if (values.grounds) lines.push(`${t('Grounds (danger to self or others, no other means)')}: ${plainText(values.grounds)}`);
  if (values.patientInformedAt) lines.push(`${t('Patient informed of the decision and rights')}: ${stamp(values.patientInformedAt)}`);
  if (values.representative) lines.push(`${t('Relative or representative notified (name, relation)')}: ${values.representative}`);
  for (const entry of notice.restraints || []) lines.push(`${t('Restraint')}: ${t(entry.method)} ${stamp(entry.start)}${entry.endedAt ? ` – ${stamp(entry.endedAt)}` : ''}`);
  for (const entry of notice.entries || []) lines.push(`${t('Independent assessing doctor')}: ${entry.by || entry.examinerId}, ${stamp(entry.time)}`);
  if (notice.permittedUntil) lines.push(`${t('Permitted until')}: ${stamp(notice.permittedUntil)}`);
  if (notice.author) lines.push(`${t('Doctor')}: ${notice.author}`);
  return lines.join('\n');
}

function summary(item, record) {
  const values = item.values;
  if (item.kind === 'respiratorySupport') return respiratoryHistory({ specialties: [item] });
  if (item.kind === 'nutritionScreening') {
    const result = nrsScore(values, record.patient.age);
    return `<div class="reversal-preview"><div class="eyebrow">${h(t('NRS-2002 score {score}', { score: result.score }))}</div><p>${h(t(result.atRisk ? 'At nutritional risk: start a nutrition plan.' : 'No nutritional risk now; screen again in a week.'))}</p></div>`;
  }
  if (item.kind === 'nutritionPlan') {
    const needs = nutritionNeeds(values, catalogues()), today = intakeSummary(item, tallinnDate(getDemoNow()), catalogues());
    return `<div class="reversal-preview"><div class="eyebrow">${h(t('Calculated requirements'))}</div>${rows([['BMI', number(needs.bmi)], ['Energy', `${number(needs.energy)} kcal/24 h`], ['Protein', `${number(needs.protein)} g/24 h`], ['Fluid', `${number(needs.fluid)} mL/24 h`],
      ...(needs.product ? [['Product volume', `${number(needs.volume)} mL/24 h · ${number(needs.productProtein)} g ${h(t('protein'))}`], ['Rate', `${number(needs.rate)} mL/h · ${number(values.hours || 24)} h`]] : []),
      ['Intake today', `${number(today.energy)} kcal (${today.energyPercent}%) · ${h(t('fluid in {in} mL, out {out} mL, balance {balance} mL', { in: number(today.fluidIn), out: number(today.fluidOut), balance: number(today.balance) }))}`]])}</div>`;
  }
  if (item.kind === 'pregnancy') { const age = gestation(values.lmp); return rows([['Estimated due date', day(dueDate(values.lmp))], ['Gestational age', h(t('{weeks}+{days} weeks', age))], ...latestCtg(item)]); }
  if (item.kind === 'labour') return rows(latestCtg(item)) + partogram(item);
  if (item.kind === 'birth') {
    const population = item.population, baby = item.newbornId ? recordOf(item.newbornId) : null;
    return rows([['Population register (demo)', population ? `${h(population.code)} · ${h(population.requestId)}${population.confirmed ? ` · <span class="badge teal">${h(t('Confirmed (demo)'))}</span> ${h(population.confirmed.messageId)}` : ''}` : h(t('No code requested'))], ['Newborn record', baby ? `<button class="source-link" data-patient="${h(baby.patient.id)}">${h(baby.patient.name)}</button> · ${h(baby.patient.personalCode)}` : h(t('Not opened'))]]);
  }
  if (item.kind === 'newborn') {
    const mother = recordOf(item.motherId), birth = item.birth || {};
    const vaccinations = vaccinationList(item.patientId);
    return rows([['Mother', mother ? `<button class="source-link" data-patient="${h(mother.patient.id)}">${h(mother.patient.name)}</button> · ${h(mother.patient.personalCode)}` : '—'], ['Time of birth', birth.birthTime ? app.stamp(birth.birthTime) : '—'], ['Mode of delivery', h(t(birth.mode || '—'))], ['Birth weight (g)', number(birth.weightG ?? 0)], ['Length (cm)', number(birth.lengthCm ?? 0)], ['Apgar', [birth.apgar1, birth.apgar5, birth.apgar10].filter(value => value !== null && value !== undefined).join(' / ')],
      ['Vaccinations', `${vaccinations.count ? `<ul class="small">${vaccinations.html}</ul>` : vaccinations.add ? '' : '—'}${vaccinations.add}`]]);
  }
  if (item.kind === 'involuntary') {
    const state = involuntaryState(item);
    const sent = item.messages.find(message => message.key === 'courtNotice');
    const permitted = ['Permitted until', `${app.stamp(state.end)}${item.status === 'Active' ? ` · <span class="badge ${state.expired ? 'red' : 'amber'}">${h(state.expired ? t('Time limit passed') : t('{hours} h left', { hours: Math.floor(state.hoursLeft) }))}</span>` : ''}`];
    // A status-only copy (care assistant) has no grounds, notices or assessments to show.
    if (!item.values.grounds) return rows([permitted]);
    const late = (due, done) => item.status === 'Active' && !done && Date.parse(due) < Date.parse(getDemoNow()) && documentAccessLevel(app.state.currentUser, 'psychiatry') !== 'none' ? ` <span class="badge red">${h(t('Deadline passed'))}</span>` : '';
    return `${rows([permitted, ['Initial deadline for notifying relatives', app.stamp(state.relativeNoticeDue) + late(state.relativeNoticeDue, state.relativeNotified)], ['Initial deadline for independent assessment', app.stamp(state.assessmentDue) + late(state.assessmentDue, state.assessed)], ...(item.endedAt ? [['Ended', `${app.stamp(item.endedAt)} · ${h(item.endReason)}`]] : [])])}
      <div class="report-block"><div class="eyebrow">${h(t(sent ? 'Court notice as sent (historical)' : 'Court notice compiled from the record'))}</div><p class="epi-text">${h(courtNoticeText(item, record, app.stamp, catalogues().courts))}</p></div>`;
  }
  if (item.kind === 'studyEnrolment') {
    const chosen = study(values.studyId);
    return `${rows([['Study', h(t(chosen.label))], ['Sponsor', h(t(chosen.sponsor))], ['Principal investigator', h(nameOf(chosen.investigatorId))], ['Study team', h(chosen.teamIds.map(nameOf).join(', '))], ['Study period', `${day(chosen.from)} – ${day(chosen.to)}`], ['Contact', h(chosen.contact)], ['Study medication', h(chosen.studyDrug ? t(chosen.studyDrug) : t('None'))], ['Prohibited co-medications (demo protocol)', h((chosen.prohibitedDrugIds || []).map(id => t(formulary.find(drug => drug.id === id)?.name || id)).join(', ') || t('None'))]])}
      <div class="eyebrow">${h(t('Study visits'))}</div><ul class="small">${studyVisits(item).map(visit => `<li>${day(visit.date)} · ${h(t(visit.label))} · ${h(t(visit.done ? 'Done' : 'Planned'))}</li>`).join('')}</ul>`;
  }
  if (item.kind === 'dialysisSession' && values.postWeight !== null) return rows([['Weight removed', `${number(Math.round((values.preWeight - values.postWeight) * 10) / 10)} kg`]]);
  if (item.kind === 'kidneyReplacement') {
    const egfr = latestResult(record, 'egfr'), visited = nephrologyVisitWithin(record, app.state.outpatient?.appointments || [], people());
    // The dialysis accesses and PD peritonitis episodes are their own records; they are linked here so the therapy reads as one.
    const linked = kind => (record.specialties || []).filter(entry => entry.kind === kind && entry.status !== 'Entered in error').map(entry => `<button class="text-button" data-spc-record="${h(entry.id)}">${h([kind === 'dialysisAccess' ? t(entry.values.type) : day(entry.values.onset), t(entry.status)].join(' · '))}</button>`).join('<br>') || '—';
    return rows([['Latest eGFR', egfr ? `${number(egfr.value)} ${h(tests.egfr.unit)} · ${app.date(egfr.time, { year: 'numeric' })}` : '—'], ['Nephrology visit in the last 6 months', h(t(visited ? 'Yes' : 'No'))],
      ...(values.dialysisStart ? [['Therapy now', h(t(krtPaused(item) ? 'Paused' : 'In progress'))]] : []), ['Dialysis access', linked('dialysisAccess')], ['PD peritonitis episodes', linked('peritonitis')]]);
  }
  if (item.kind === 'transplantFollowUp') {
    const state = followUpState(item, record), label = id => h(t(tests[id]?.shortLabel || id));
    const controls = state.controls.map(control => [label(control.testId), `${control.last ? `${number(control.last.value)} ${h(tests[control.testId].unit)} · ${app.date(control.last.time, { year: 'numeric' })}` : h(t('No result'))} · ${h(t('Next due {date}', { date: day(control.due) }))}${control.overdue ? ` <span class="badge amber">${h(t('Due'))}</span>` : ''}`]);
    // A drug level is read with the time of the sample and of the last dose given before it.
    const levels = state.levels.map(level => [label(level.testId), `${number(level.value)} ${h(tests[level.testId].unit)} · ${h(t('Sample {time}', { time: app.stamp(level.sampledAt) }))} · ${level.lastDoseAt ? h(t('Last dose {time} ({hours} h before the sample)', { time: app.stamp(level.lastDoseAt), hours: number(level.hours) })) : h(t('No dose recorded in the 2 days before the sample'))}`]);
    return `<div class="eyebrow">${h(t('Control tests'))}</div>${rows(controls)}${levels.length ? `<div class="eyebrow">${h(t('Drug levels'))}</div>${rows(levels)}` : ''}`;
  }
  if (item.kind === 'dialysisAccess' || (item.kind === 'accessComplication' && values.accessId)) {
    const access = item.kind === 'dialysisAccess' ? item : (record.specialties || []).find(entry => entry.id === values.accessId);
    const linked = [access?.values.procedureId, ...(access?.entries || []).map(entry => entry.procedureId)].filter(Boolean).map(id => (record.events || []).find(event => event.id === id)).filter(Boolean);
    const complications = item.kind === 'dialysisAccess' ? (record.specialties || []).filter(entry => entry.kind === 'accessComplication' && entry.values.accessId === item.id) : [];
    return `${linked.map(event => `<div class="report-block"><div class="eyebrow">${h(recordText(event.label))} · ${app.date(event.time, { year: 'numeric' })}</div><p class="epi-text">${h(recordText(event.result || event.detail || ''))}</p></div>`).join('')}${complications.length ? `<div class="eyebrow">${h(t('Complications'))}</div><ul class="small">${complications.map(entry => `<li>${day(entry.values.date)} · ${h(t(accessComplications.find(([id]) => id === entry.values.complication)[1]))}${entry.values.detail ? ` · ${h(entry.values.detail)}` : ''}</li>`).join('')}</ul>` : ''}`;
  }
  if (item.kind === 'peritonitis') return rows([['Organisms', h(cultureOrganisms((app.state.labResults || []).find(row => row.id === values.cultureId)).map(name => t(name)).join(', '))]]);
  return '';
}

// Centre report over the charts this user may read: access complications and PD peritonitis rate per patient-year.
function showDialysisReport() {
  const today = tallinnDate(getDemoNow());
  reportPeriod ||= { from: addDays(today, -365), to: today };
  const report = dialysisReport(app.records(), app.state.labResults || [], reportPeriod), episodes = report.peritonitis;
  const table = (headers, body, empty) => `<div class="table-scroll"><table><tr>${headers.map(label => `<th>${h(t(label))}</th>`).join('')}</tr>${body.join('') || `<tr><td colspan="${headers.length}" class="empty">${h(t(empty))}</td></tr>`}</table></div>`;
  app.openDialog('Dialysis reports', `${printHeader()}<form id="spc-report-form" class="field-grid"><label class="field">${h(t('From date'))}<input type="date" id="spc-r-from" aria-label="${h(t('From date'))}" value="${reportPeriod.from}"/></label><label class="field">${h(t('Until date'))}<input type="date" id="spc-r-to" aria-label="${h(t('Until date'))}" value="${reportPeriod.to}"/></label></form>
    <p class="small muted">${h(t('Counts cover the charts you may read.'))}</p>
    <div class="eyebrow">${h(t('PD peritonitis'))}</div>${rows([['Episodes (relapses not counted)', number(episodes.counted)], ['Patient-years on peritoneal dialysis', number(episodes.patientYears)], ['Peritonitis rate (episodes per patient-year)', episodes.rate === null ? '—' : number(episodes.rate)]])}
    ${table(['Organism', 'Episodes'], episodes.organisms.map(row => `<tr><td>${h(t(row.organism))}</td><td>${row.count}</td></tr>`), 'No peritonitis episodes in this period.')}
    ${table(['Patient', 'Onset', 'Episode', 'Organisms', 'Outcome'], episodes.episodes.map(row => `<tr><td><button class="source-link" data-patient="${h(row.patientId)}">${h(row.name)}</button></td><td>${day(row.onset)}</td><td>${h(t(row.episode))}</td><td>${h(row.organisms.map(name => t(name)).join(', '))}</td><td>${h(row.outcome ? t(row.outcome) : '—')}</td></tr>`), 'No peritonitis episodes in this period.')}
    <div class="eyebrow">${h(t('Dialysis access complications'))}</div>${table(['Complication', 'Count'], report.counts.filter(row => row.count).map(row => `<tr><td>${h(t(row.label))}</td><td>${row.count}</td></tr>`), 'No access complications in this period.')}
    ${table(['Patient', 'Date', 'Complication', 'Details'], report.complications.map(row => `<tr><td><button class="source-link" data-patient="${h(row.patientId)}">${h(row.name)}</button></td><td>${day(row.date)}</td><td>${h(t(accessComplications.find(([id]) => id === row.complication)[1]))}</td><td>${h(row.detail || '—')}</td></tr>`), 'No access complications in this period.')}`,
    `<button class="secondary-button" data-epi-print>${h(t('Print'))}</button>`, 'Dialysis', showDialysisReport);
}
const latestCtg = item => {
  const ctg = item.entries.filter(entry => entry.ctgCategory).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  return ctg ? [['Latest CTG', `<span class="${ctg.ctgCategory === 'Pathological' ? 'badge red' : ''}">${h(t(ctgLabels[ctg.ctgCategory]))}</span> · ${app.stamp(ctg.time)} · ${h(t('Baseline {rate}/min', { rate: number(ctg.fetalHeart) }))}${ctg.ctgDecelerations && ctg.ctgDecelerations !== 'None' ? ` · ${h(t('{type} decelerations', { type: t(ctg.ctgDecelerations) }))}` : ''}`]] : [];
};
// Partogram: cervical dilatation over hours of active labour, with the 1 cm/h alert line from the first point at 4 cm or more.
function partogram(item) {
  const entries = item.entries.filter(entry => entry.dilatation != null).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)), start = Date.parse(item.values.start);
  const x = time => 30 + Math.min(12, Math.max(0, (Date.parse(time) - start) / 3600000)) * 30, y = cm => 170 - cm * 15;
  const active = entries.find(entry => entry.dilatation >= 4);
  const alert = active ? `<line x1="${x(active.time)}" y1="${y(active.dilatation)}" x2="${x(active.time) + (10 - active.dilatation) * 30}" y2="${y(10)}" class="partogram-alert"/>` : '';
  const grid = [0, 2, 4, 6, 8, 10].map(cm => `<line x1="30" x2="390" y1="${y(cm)}" y2="${y(cm)}" class="partogram-grid"/><text x="4" y="${y(cm) + 4}">${cm}</text>`).join('');
  const alerts = partogramAlerts(entries);
  return `<figure class="partogram"><svg viewBox="0 0 400 190" role="img" aria-label="${h(t('Partogram: cervical dilatation over time'))}">${grid}${alert}<polyline points="${entries.map(entry => `${x(entry.time)},${y(entry.dilatation)}`).join(' ')}" class="partogram-line"/>${entries.map(entry => `<circle cx="${x(entry.time)}" cy="${y(entry.dilatation)}" r="3"/>`).join('')}</svg><figcaption class="small muted">${h(t('Cervical dilatation (cm) by hour of active labour; dashed: alert line 1 cm/h.'))}</figcaption></figure>${alerts.map(text => `<p class="dialog-error">${h(t(text))}</p>`).join('')}`;
}
function entriesTable(item, record) {
  const definition = kinds[item.kind];
  if (!definition.entries) return '';
  // CTG columns appear once the record holds a CTG; a pathological category stands out.
  const fields = definition.entries.filter(field => !field.ctg || item.entries.some(entry => entry[field.key] != null));
  const cell = (field, entry) => field.key === 'ctgCategory' && entry.ctgCategory === 'Pathological' ? `<span class="badge red">${valueText(field, entry.ctgCategory, record)}</span>` : valueText(field, entry[field.key], record);
  const header = `<tr>${fields.map(field => `<th>${h(t(field.label))}</th>`).join('')}<th>${h(t('Recorded by'))}</th>${definition.planned ? `<th>${h(t('Status'))}</th>` : ''}</tr>`;
  // Show bedside checks and resuscitation in event order while keeping each entry's original index.
  const list = item.entries.map((entry, index) => ({ entry, index }));
  // Bedside checks read newest first; a resuscitation log reads in event order.
  if (item.kind === 'resuscitation') list.sort((a, b) => Date.parse(a.entry.time) - Date.parse(b.entry.time));
  if (isObserverOrder(item)) list.sort((a, b) => Date.parse(b.entry.time) - Date.parse(a.entry.time));
  const me = app.state.currentUser;
  const correctable = entry => isObserverOrder(item) && item.status !== 'Entered in error' && app.state.role === 'clinician' && (writer(item.kind) || (entry.byId && entry.byId === me?.id && canAddEntry(item.kind, me)));
  const corrected = entry => entry.corrected ? ` <span class="badge neutral" title="${h(entry.corrected.reason)}">${h(t('Corrected {time}', { time: app.stamp(entry.corrected.at) }))} · ${h(entry.corrected.by)}</span>` : '';
  const correct = (entry, index) => correctable(entry) ? ` <button type="button" class="icon-button" data-spc-entry-correct="${index}" data-spc-id="${h(item.id)}" title="${h(t('Correct entry'))}" aria-label="${h(t('Correct entry'))}">${icon('edit')}</button>` : '';
  const body = list.map(({ entry, index }) => `<tr>${fields.map(field => `<td>${cell(field, entry)}</td>`).join('')}<td>${h(entry.by)}${entry.retrospective ? ` <span class="badge amber">${h(t('Entered later {time}', { time: app.stamp(entry.at) }))}</span>` : ''}${corrected(entry)}${correct(entry, index)}</td>${definition.planned ? `<td>${entry.done ? `${h(t('Done'))} · ${h(entry.done.by)}` : entry.assigneeId === app.state.currentUser?.id || writer(item.kind) ? button('Mark done', `data-spc-done="${index}" data-spc-id="${h(item.id)}"`) : h(t('Open'))}</td>` : ''}</tr>`).join('');
  return `<div class="eyebrow">${h(t(item.kind === 'donation' ? 'Coordinator and team tasks' : definition.planned ? 'Planned items' : 'Entries'))}</div><div class="table-scroll"><table>${header}${body || `<tr><td colspan="${fields.length + 1}" class="empty">${h(t('No entries yet.'))}</td></tr>`}</table></div>`;
}

// Resolve the current assignment after the chart access check and refresh.
export function openObservation() {
  const active = (app.record().specialties || []).find(item => item.kind === 'observation' && item.status === 'Active');
  if (active) openSpecialty(active.id);
  else if (writer('observation')) showForm('observation');
}
export function openSpecialty(id) {
  const item = allRecords().find(entry => entry.id === id);
  if (!item) return;
  const record = recordOf(item.patientId), definition = kinds[item.kind], open = isOpen(item), can = writer(item.kind);
  const expired = item.kind === 'involuntary' && involuntaryState(item).expired;
  const meta = `${h(t('Record created {time} · {name}', { time: app.stamp(item.createdAt), name: item.author }))} · ${h(t(item.status))}${item.signedAt ? ` · ${h(t('Signed {time}', { time: app.stamp(item.signedAt) }))}` : ''}${item.amendedAt ? ` · ${h(t('Amended {time}', { time: app.stamp(item.amendedAt) }))}` : ''}${item.statusAt && !isOpen(item) ? ` · ${h(t('{status} {time}', { status: t(item.status), time: app.stamp(item.statusAt) }))}${item.statusReason ? ` · ${h(t(item.statusReason))}` : ''}` : ''}${item.replacedBy ? ` · <button class="text-button" data-spc-record="${h(item.replacedBy)}">${h(t('New observation order'))}</button>` : ''}${item.replaces ? ` · <button class="text-button" data-spc-record="${h(item.replaces)}">${h(t('Previous observation order'))}</button>` : ''} · ${h(t('Revision {number}', { number: item.version }))}`;
  const messages = item.messages.map(message => `<li><span class="badge teal">${h(t('Sent (demo)'))}</span> ${h(t(message.label))} → ${h(t(message.to))} · ${h(message.messageId)} · ${app.stamp(message.sentAt)}</li>`).join('');
  const pendingMessages = (definition.messages || []).filter(([key]) => !item.messages.some(message => message.key === key));
  const pending = pendingMessages.map(([, label]) => `<li><span class="badge amber">${h(t('Not sent (demo)'))}</span> ${h(t(label))}</li>`).join('');
  // A care assistant's copy of involuntary treatment is status only: no basis, grounds or notices.
  const statusOnly = item.kind === 'involuntary' && !item.values.grounds;
  const messageStatus = !statusOnly && (messages || pending) ? `<div class="eyebrow">${h(t('Messages (demo, nothing leaves this computer)'))}</div><ul class="small">${pending}${messages}</ul>` : '';
  const actions = [];
  if (can && open) {
    if (!expired && !(definition.sign && item.status === 'Signed' && item.kind === 'brainDeath')) actions.push(`<button class="secondary-button" data-spc-edit="${h(item.id)}">${icon('edit')}${h(t('Edit'))}</button>`);
    if (definition.sign && item.status === 'Draft') actions.push(button(definition.sign, `data-spc-act="sign" data-spc-id="${h(item.id)}"`, true));
    // SIM13 3N9: the NIH Stroke Scale (a score with its trend) is one click from the stroke pathway.
    if (item.kind === 'stroke') actions.push(button('NIHSS', 'data-pc-score="nihss"'));
    for (const to of definition.transitions?.[item.status] || []) actions.push(button(t('Set status: {status}', { status: t(to) }), `data-spc-status="${h(to)}" data-spc-id="${h(item.id)}"`));
    if (!definition.sign || item.status === 'Signed') for (const [key, label] of pendingMessages) actions.push(button(t('Send: {message}', { message: t(label) }), `data-spc-send="${key}" data-spc-id="${h(item.id)}"`));
    if (item.kind === 'birth' && item.status === 'Signed') {
      if (!item.population) actions.push(button('Request personal identification code (demo)', `data-spc-act="request-code" data-spc-id="${h(item.id)}"`, true));
      else if (!item.population.confirmed) actions.push(button('Confirm code to the population register (demo)', `data-spc-act="confirm-code" data-spc-id="${h(item.id)}"`, true));
      else if (!item.newbornId) actions.push(button('Open newborn record', `data-spc-act="newborn" data-spc-id="${h(item.id)}"`, true));
    }
    if (item.kind === 'involuntary') actions.push(button('Record court order', `data-spc-extend="${h(item.id)}"`), button('End involuntary treatment', `data-spc-end="${h(item.id)}"`));
    // F144: inpatient therapy sessions are timed tasks for the therapist (the outpatient calendar has no inpatient therapy slots).
    if (item.kind === 'rehabilitation') { const therapist = [app.state.currentUser?.id, item.values.responsibleId].find(id => people().find(person => person.id === id)?.role === 'physiotherapist'); actions.push(button('Schedule therapy session', `data-pc-task-new data-pc-task-label="Physiotherapy session" data-pc-task-patient="${h(item.patientId)}"${therapist ? ` data-pc-task-assignee="${h(therapist)}"` : ''}`));
      // SIM12 3P2: the plan is shared; the therapy itself is written as a physiotherapy note in the documentation.
      if (app.state.currentUser?.role === 'physiotherapist') actions.push(button('Write physiotherapy note', 'data-pc-form="physiotherapy"')); }
  }
  // The records office sends the court notice compiled from the record; it changes nothing else.
  if (!can && open && item.kind === 'involuntary' && releasesRecords(app.state.currentUser) && !item.messages.some(message => message.key === 'courtNotice')) actions.push(button(t('Send: {message}', { message: t('Notice of involuntary treatment') }), `data-spc-send="courtNotice" data-spc-id="${h(item.id)}"`, true));
  // After the notice, the court gets the decision (and restraints) through the logged release.
  if (item.kind === 'involuntary' && releasesRecords(app.state.currentUser) && allows(app.state.currentUser, 'exportRecord') && item.messages.some(message => message.key === 'courtNotice')) actions.push(button('Release records to the court', `data-security-action="release" data-spc-court-release="${h(item.id)}"`));
  if (open && definition.entries && app.state.role === 'clinician' && canAddEntry(item.kind, app.state.currentUser)) {
    if (definition.entries.some(field => field.ctg) && item.status === 'Active') actions.push(button('Record CTG', `data-spc-ctg="${h(item.id)}"`));
    actions.push(isObserverOrder(item) ? button('Record observation', `data-spc-entry="${h(item.id)}"`, true) : addButton('Add entry', `data-spc-entry="${h(item.id)}"`));
  }
  if (can && item.kind === 'observation' && item.status === 'Active') actions.push(changeLevelButton(item));
  if (canTakeObservation(item)) actions.push(`<button class="secondary-button" data-spc-take-observation data-spc-id="${h(item.id)}" data-version="${h(item.version)}">${icon('edit')}${h(t('Take over as observer'))}</button>`);
  if (['kidneyReplacement', 'dialysisAccess'].includes(item.kind) && writer('dialysisAccess')) actions.push(newRecordButton('dialysisAccess'));
  if (can && !open && item.kind === 'restraint') {
    if (item.status === 'Ended' && item.endedAt && !item.debrief && !item.restraintDebrief) actions.push(addButton('Add debrief', `data-spc-debrief data-spc-id="${h(item.id)}"`));
    for (const [key, label] of pendingMessages) actions.push(button(t('Send: {message}', { message: t(label) }), `data-spc-send="${key}" data-spc-id="${h(item.id)}"`));
  }
  // P5: the registered newborn is admitted (NICU by default) through the usual admission dialog in the baby's chart.
  const baby = item.kind === 'birth' && item.newbornId && recordOf(item.newbornId);
  if (baby && !baby.restricted && canAdmit(app.state.currentUser) && !baby.encounters.some(entry => entry.type === 'Inpatient')) actions.push(button('Admit newborn', `data-adt="newborn-admit" data-adt-patient="${h(baby.patient.id)}"`, true));
  if (item.kind === 'birth' && item.population?.confirmed) actions.push(button('Birth certificate', `data-spc-print="certificate" data-spc-id="${h(item.id)}"`));
  if (item.kind === 'nutritionPlan') actions.push(button('Handover summary', `data-spc-print="handover" data-spc-id="${h(item.id)}"`), button('Instructions for the patient', `data-spc-print="instructions" data-spc-id="${h(item.id)}"`));
  if (item.kind === 'resuscitation') actions.push(button('Print protocol', `data-spc-print="resuscitation" data-spc-id="${h(item.id)}"`));
  if (item.kind === 'safetyPlan' && documentAccessLevel(app.state.currentUser, 'psychiatry') !== 'none') actions.push(button('Instructions for the patient', `data-spc-print="safety-plan" data-spc-id="${h(item.id)}"`));
  // One tap per event; the time defaults to now and can be set earlier (then the entry is marked as entered later).
  const quick = item.kind === 'resuscitation' && can && open ? `<div class="eyebrow">${h(t('Record event'))}</div><div class="field-grid">${app.timeField('spq-time', 'Event time', new Date(Date.parse(getDemoNow())).toISOString())}<label class="field">${h(t('Shock energy (J)'))}<input type="number" id="spq-joules" aria-label="${h(t('Shock energy (J)'))}" min="1" max="400" value="200"/></label><label class="field">${h(t('Dose or detail'))}<input id="spq-detail" aria-label="${h(t('Dose or detail'))}" maxlength="120"/></label></div><div class="row wrap">${resuscitationEvents.map(event => `<button class="secondary-button" data-spc-quick="${h(event)}" data-spc-id="${h(item.id)}">${h(t(event))}</button>`).join('')}</div>` : '';
  const respiratory = item.kind === 'respiratorySupport';
  // CK7: the CRRT prescription shows only while the current method is CRRT.
  // SIM14 2M1: the newborn's code and chart come from the signed birth record, not from a new unknown patient.
  const draftHint = item.kind === 'birth' && item.status === 'Draft' ? `<p class="small">${h(t('Sign the birth record to register the newborn: it requests the personal identification code and then opens the newborn’s chart. Do not register the baby as an unknown patient.'))}</p>` : '';
  const debrief = item.restraintDebrief;
  const observationDue = observationCheckDue(item);
  const overdue = observationDue && Date.parse(observationDue) < Date.parse(getDemoNow())
    ? `<p class="feedback warning"><strong>${h(t('Observation check overdue'))}</strong> · ${app.stamp(observationDue)}</p>` : '';
  const sentRelative = item.kind === 'involuntary' ? item.messages.find(message => message.key === 'relativeNotice')?.to : undefined;
  const legal = item.kind === 'involuntary' ? involuntaryDetails(item) : null;
  const review = item.kind === 'safetyPlan' ? safetyReviewDetails(item) : null;
  const detailValues = legal ? { ...item.values, ...legal } : item.values;
  const detailFields = definition.fields.filter(field => !(['caesareanCategory', 'obstetricianId'].includes(field.key) && !item.values[field.key])).filter(field => !(item.kind === 'kidneyReplacement' && field.key.startsWith('crrt') && !/^CRRT/.test(item.values.dialysisMethod || ''))).filter(field => !respiratory || (respiratorySettingKeys.includes(field.key) ? respiratoryFields[item.values.mode]?.includes(field.key) && item.values[field.key] != null : field.key !== 'note' || item.values.note));
  const details = detailFields.filter(field => (!legal || !['courtOrder', 'courtUntil'].includes(field.key) || detailValues[field.key]) && (!statusOnly || field.key === 'start'))
    .map(field => {
      const label = review ? ({ time: 'Initial assessment time', riskLevel: 'Initial clinical risk level', concerns: 'Initial concerns and formulation', reviewAt: 'Initial review deadline' })[field.key] || field.label : field.label;
      return [label, valueText(field, field.key === 'representative' && !detailValues.representative ? sentRelative : detailValues[field.key], item)];
    });
  if (legal && item.extension?.rulingAt) details.push(['Court ruling made', app.stamp(item.extension.rulingAt)]);
  if (legal && item.values.basis !== legal.basis) details.push(['Initial legal basis', h(t(item.values.basis))]);
  if (review) {
    details.unshift(
      ['Latest recorded review', app.stamp(review.latest.time)],
      ...(review.latest.riskLevel ? [['Latest clinical risk level', h(t(review.latest.riskLevel))]] : []),
      ...(open && review.nextReview ? [['Next review', app.stamp(review.nextReview)]] : []),
    );
  }
  app.openDialog(definition.title, `${identity(record)}<p class="small muted">${meta}</p>${expired ? `<p class="dialog-error">${h(t('The legal time limit has passed. End the involuntary treatment or record a court order.'))}</p>` : ''}${overdue}${draftHint}${messageStatus}${rows([...details, ...(item.debrief ? [['Debrief with patient and staff', h(item.debrief)]] : []), ...(debrief ? [['Debrief time', `${app.stamp(debrief.time)} · ${h(debrief.by)}`], ['Debrief with patient and staff', h(debrief.note).replace(/\r?\n/g, '<br>')]] : [])], respiratory ? 'respiratory-details' : '')}${summary(item, record)}${quick}${item.kind === 'rehabilitation' ? scoreButtons(record, mobilityTests) : ''}${entriesTable(item, record)}${errorBox('spc-error')}`,
    `<button class="secondary-button" data-history="${h(item.id)}" data-history-type="specialty" data-history-patient="${h(item.patientId)}">${h(t('Revision history'))}</button>${actions.join('')}`, areaOf(item.kind));
}

// Prefilled values for a new record.
function defaults(kind, record) {
  const now = new Date(Date.parse(getDemoNow())).toISOString(), today = tallinnDate(getDemoNow());
  const krt = (record.specialties || []).find(item => item.kind === 'kidneyReplacement' && isOpen(item));
  return {
    nutritionPlan: { weightKg: record.patient.weightKg, kcalPerKg: 25, proteinPerKg: 1.2, fluidPerKg: 30, route: 'Oral', reassessOn: addDays(today, 7) },
    dietOrder: { meals: ['breakfast', 'lunch', 'dinner'], from: today }, homeNutrition: { responsibleId: app.state.currentUser?.id, nextContact: addDays(today, 7) },
    pregnancy: { gravida: 1, para: 0 }, labour: { start: now }, dialysisSession: { start: now, minutes: 240, dryWeight: krt?.values.dryWeight ?? record.patient.weightKg },
    dialysisPlan: { from: today, to: addDays(today, 90), sessionsPerWeek: 3, allowPatientBooking: false },
    donation: { coordinatorId: app.state.currentUser?.id, bloodGroup: (record.patient.bloodType || '').replace(/[+-]$/, '') || null }, involuntary: { start: now, basis: 'Emergency decision (up to 48 hours)' }, leave: { from: now, until: new Date(Date.parse(now) + 2 * 3600000).toISOString(), type: 'Escorted leave', authorisedById: ['doctor', 'resident'].includes(app.state.currentUser?.role) ? app.state.currentUser.id : null },
    restraint: { start: now, orderedById: app.state.currentUser?.id }, observation: { start: now, orderedById: app.state.currentUser?.id }, studyEnrolment: { consentDate: today, studyId: studies[0].id, arm: studies[0].arms[0] }, screening: { invited: today, programmeId: screeningDue(record)[0]?.id },
    safetyPlan: { responsibleId: ['doctor', 'resident'].includes(app.state.currentUser?.role) ? app.state.currentUser.id : null },
    respiratorySupport: { changedAt: now, mode: 'Invasive mechanical ventilation' }, rehabilitation: { responsibleId: rehabResponsible(app.state.currentUser, record) },
    kidneyReplacement: { plan: 'Haemodialysis', responsibleId: ['doctor', 'resident'].includes(app.state.currentUser?.role) ? app.state.currentUser.id : null, predialysis: predialysisCandidate(record) },
    transplantFollowUp: { organ: 'Kidney', responsibleId: ['doctor', 'resident'].includes(app.state.currentUser?.role) ? app.state.currentUser.id : null, monitoringTests: ['creatinine', 'egfr', 'potassium', 'hb', 'tacrolimus'], monitoringDays: 30 },
    dialysisAccess: { created: today }, accessComplication: { date: today }, peritonitis: { onset: today, episode: 'New episode' },
    resuscitation: { type: 'Cardiac arrest', start: now, leaderId: ['doctor', 'resident'].includes(app.state.currentUser?.role) ? app.state.currentUser.id : null },
    birth: kind === 'birth' ? caesareanPrefill(record) : {},
  }[kind] || {};
}
const specialtyEncounter = record => record.encounters.find(entry => entry.id === app.state.encounterId && entry.status !== 'Cancelled')?.id
  ?? record.encounters.find(entry => entry.status === 'Active')?.id ?? null;
// SIM14 2O14: a new birth record takes the mode and category from the patient's latest caesarean request in theatre.
function caesareanPrefill(record) {
  const encounter = specialtyEncounter(record);
  const op = (app.state.orIcu?.operations || []).filter(item => encounter && item.encounterId === encounter && item.patientId === record.patient.id && item.status !== 'Cancelled' && caesareanUrgencies.includes(item.urgency)).toSorted((a, b) => String(a.requestedAt).localeCompare(String(b.requestedAt))).at(-1);
  const category = op ? caesareanUrgencies.indexOf(op.urgency) + 1 : 0;
  return category ? { mode: category >= 3 ? 'Elective caesarean section' : 'Emergency caesarean section', caesareanCategory: String(category) } : {};
}
// patient: a record other than the open chart (the emergency board starts a protocol for its patient).
// SIM16 1d: the dialog names its area (Nutrition for a diet order), not the generic "Specialty records".
const areaOf = kind => kinds[kind].area || groups.find(([id]) => id === kinds[kind].group)?.[1] || 'Specialty records';
const changeLevelButton = item => `<button type="button" class="secondary-button" data-spc-change-level="${h(item.id)}">${icon('edit')}${h(t('Change observation level'))}</button>`;
// The new level starts now as a new order; the doctor changing it orders it, and the observer and reason carry over.
function showLevelChange(item) {
  const me = app.state.currentUser;
  showForm('observation', null, recordOf(item.patientId), { ...item.values, start: new Date(Date.parse(getDemoNow())).toISOString(), orderedById: ['doctor', 'resident'].includes(me?.role) ? me.id : null }, item);
}
function showForm(kind, item = null, patient = null, preset = {}, replaces = null) {
  const record = item ? recordOf(item.patientId) : patient || app.record(), definition = kinds[kind];
  // A respiratory support edit is a new change at now by default, so the earlier setting stays in the history; its note belonged to that setting.
  const values = item ? (kind === 'respiratorySupport' ? { ...item.values, note: '', changedAt: new Date(Date.parse(getDemoNow())).toISOString() } : item.values) : { ...defaults(kind, record), ...preset };
  const fixed = fixedObservationFields(item);
  const fields = definition.fields.filter(field => !fixed.includes(field.key));
  const hint = replaces ? `<p class="small">${h(t('The current order ends when the new level starts. Its checks stay with it.'))}</p>`
    : fixed.length ? `<p class="small">${h(t('Checks have already been recorded under these terms. Change the observation level to start a new order.'))} ${item.status === 'Active' ? changeLevelButton(item) : ''}</p>${rows(definition.fields.filter(field => fixed.includes(field.key)).map(field => [field.label, valueText(field, values[field.key], item)]))}`
    : kind === 'nutritionPlan' && !item ? `<p class="small muted">${h(t('Weight from patient details; usual targets 20–35 kcal/kg, 0.8–2 g protein/kg and 25–40 mL fluid/kg.'))}</p>`
    // SIM13 4P4: "shared" means the ward team sees it.
    : kind === 'rehabilitation' ? `<p class="small muted">${h(t('Shared with the ward team: doctors and nurses see this plan, and its goals and activities go into the nursing handover.'))}</p>`
    // SIM16 1d/1e: a diet order saved after nil by mouth ends it (the newer decision applies), so say so before saving.
    : kind === 'dietOrder' && nilByMouth(record, app.state?.nursing?.entries) ? `<p class="small feedback warning" role="note">${h(t('Nil by mouth is active. Saving a diet order without “Nil by mouth” ends it.'))}</p>` : '';
  app.openDialog(item ? t('Edit: {record}', { record: t(definition.title) }) : replaces ? 'Change observation level' : definition.title, `<form id="spc-form" class="stack" data-kind="${kind}" data-id="${h(item?.id || '')}" data-version="${h(item?.version ?? '')}" data-patient="${h(record.patient.id)}"${replaces ? ` data-replaces="${h(replaces.id)}" data-replaces-version="${h(replaces.version)}"` : ''}>${identity(record)}${hint}<div class="field-grid">${fields.filter(field => !['area', 'multi', 'check'].includes(field.type)).map(field => control(field, values[field.key], { ...record, values }, 'spc')).join('')}</div>${fields.filter(field => ['area', 'multi', 'check'].includes(field.type)).map(field => control(field, values[field.key], { ...record, values }, 'spc')).join('')}${errorBox('spc-error')}</form>`,
    footer('spc-form', definition.sign && (!item || item.status === 'Draft') ? 'Save draft' : 'Save'), areaOf(kind));
  if (kind === 'respiratorySupport') showRespiratoryFields(false);
  if (kind === 'birth') showBirthFields();
}
// Shows the settings of the chosen respiratory and ventilator mode; a mode change clears the settings it hides.
function showRespiratoryFields(clear) {
  const shown = respiratoryKeysFor(app.dialog.querySelector('#spc-mode').value, app.dialog.querySelector('#spc-ventilatorMode').value);
  for (const key of respiratorySettingKeys) {
    const input = app.dialog.querySelector(`#spc-${key}`);
    if (clear && !shown.includes(key)) input.value = '';
    input.closest('label').hidden = !shown.includes(key);
  }
}
// SIM14 2M4: the caesarean category is asked for a caesarean only.
function showBirthFields() {
  const caesarean = app.dialog.querySelector('#spc-mode').value.endsWith('caesarean section');
  app.dialog.querySelector('#spc-caesareanCategory').closest('label').hidden = !caesarean;
  if (!caesarean) app.dialog.querySelector('#spc-caesareanCategory').value = '';
}
const entryFields = (item, ctg) => kinds[item.kind].entries.filter(field => ctg ? field.ctg || ['time', 'fetalHeart', 'contractions', 'note'].includes(field.key) : !field.ctg);
// SIM14 1M1: the CTG form (from the flowsheet or the record) holds only the CTG fields; `reopen` returns to the record after saving.
function showCtgForm(item, reopen) {
  const record = recordOf(item.patientId), now = new Date(Date.parse(getDemoNow())).toISOString();
  const fields = entryFields(item, true).map(field => field.key === 'fetalHeart' ? { ...field, label: 'Baseline fetal heart rate (/min)' } : field.key === 'time' ? { ...field, label: 'CTG start' } : field);
  app.openDialog(t('Record CTG: {record}', { record: t(kinds[item.kind].title) }), `<form id="spc-entry-form" class="stack" data-id="${h(item.id)}" data-ctg="${reopen ? 'reopen' : 'close'}">${identity(record)}<div class="field-grid">${fields.map(field => control(field, field.key === 'time' ? now : null, record, 'spe')).join('')}</div>${errorBox('spc-error')}</form>`,
    footer('spc-entry-form', 'Save'), reopen ? t(kinds[item.kind].title) : 'Flowsheet');
}
// `index` corrects that entry of an observation or restraint (the revision history keeps the earlier text); `savedAt` is the check just saved.
function showEntryForm(item, index = null, savedAt = null) {
  const correcting = Number.isInteger(index) && item.entries[index];
  // The deciding psychiatrist cannot be the independent examiner.
  const record = recordOf(item.patientId), fields = entryFields(item, false).map(field => field.key === 'examinerId' ? { ...field, excludeId: item.authorId } : field);
  const author = item.kind === 'involuntary' && item.authorId === app.state.currentUser?.id;
  const values = correcting || { time: savedAt ? nextCheckTime(item, savedAt, getDemoNow()) : new Date(Date.parse(getDemoNow())).toISOString(), due: new Date(Date.parse(getDemoNow()) + 3600000).toISOString(), enteredBy: 'Staff', billing: 'Study sponsor', examinerId: app.state.currentUser?.id };
  const reason = correcting ? `<label class="field">${h(t('Reason for correction'))}<input id="spe-correct-reason" aria-label="${h(t('Reason for correction'))}" maxlength="160" required/></label>`
    : author ? `<p class="small muted">${h(t('Another psychiatry doctor records the independent assessment in their own name.'))}</p>` : '';
  const next = isObserverOrder(item) && !correcting ? `<button type="submit" form="spc-entry-form" class="secondary-button" data-spc-next>${h(t('Save and add next'))}</button>` : '';
  app.openDialog(correcting ? 'Correct entry' : isObserverOrder(item) ? 'Record observation' : t('Add entry: {record}', { record: t(kinds[item.kind].title) }), `<form id="spc-entry-form" class="stack" data-id="${h(item.id)}"${correcting ? ` data-index="${index}"` : ''}>${identity(record)}<div class="field-grid">${fields.filter(field => field.type !== 'multi').map(field => control(field, values[field.key], { ...record, values }, 'spe')).join('')}</div>${fields.filter(field => field.type === 'multi').map(field => control(field, values[field.key], { ...record, values }, 'spe')).join('')}${reason}${errorBox('spc-error')}</form>`,
    footer('spc-entry-form', 'Save', next), t(kinds[item.kind].title));
}
// Closing a record asks when it ended (it may have been earlier) and why.
function showStatusForm(item, to) {
  app.openDialog(t('Set status: {status}', { status: t(to) }), `<form id="spc-status-form" class="stack" data-id="${h(item.id)}" data-to="${h(to)}">${identity(recordOf(item.patientId))}<p class="small muted">${h(t(kinds[item.kind].title))}</p><div class="field-grid">${app.timeField('spc-status-at', 'Ended at', getDemoNow())}<label class="field">${h(t('Reason'))}<input id="spc-status-reason" aria-label="${h(t('Reason'))}" maxlength="160"/></label></div>${errorBox('spc-error')}</form>`,
    footer('spc-status-form', 'Save'), t(kinds[item.kind].title));
}
function showDebriefForm(item) {
  app.openDialog('Add debrief', `<form id="spc-debrief-form" class="stack" data-id="${h(item.id)}" data-version="${item.version}">${identity(recordOf(item.patientId))}<p class="small muted">${h(t('Ended at'))} · ${app.stamp(item.endedAt)}</p>${app.timeField('spc-debrief-time', 'Debrief time')}<label class="field">${h(t('Debrief with patient and staff'))}<textarea id="spc-debrief-note" rows="4" maxlength="4000" required></textarea></label>${errorBox('spc-error')}</form>`,
    footer('spc-debrief-form', 'Save'), 'Restraint');
}
// PsAS § 11: the relatives' notice names a contact person; those the patient does not allow to receive information are not offered.
function showRelativeNotice(item) {
  const record = recordOf(item.patientId), contacts = relativeNoticeRecipients(record.patient);
  const recipient = contacts.length ? `<label class="field">${h(t('Recipient'))}<span class="select-wrap"><select id="spc-notice-recipient" aria-label="${h(t('Recipient'))}">${contacts.map(contact => `<option value="${h(contact.name)}">${h(contact.name)}${contact.relation ? ` · ${h(t(contact.relation))}` : ''}</option>`).join('')}</select></span></label>`
    : `<p class="empty">${h(t('In Patient details, record who may receive information under Next of kin or Other contact persons.'))}</p>`;
  app.openDialog('Notice to relatives or legal representative', `<form id="spc-notice-form" class="stack" data-id="${h(item.id)}">${identity(record)}${recipient}<p class="small muted">${h(t('Contact persons the patient does not allow to receive information are not listed. The notice is logged as a disclosure.'))}</p>${errorBox('spc-error')}</form>`,
    contacts.length ? footer('spc-notice-form', 'Send') : cancel(), 'Involuntary treatment');
}
// The court notice is checked before it is sent: addressee and the extract compiled from the record.
function showCourtNotice(item) {
  const record = recordOf(item.patientId);
  app.openDialog('Notice of involuntary treatment', `<form id="spc-court-notice-form" class="stack" data-id="${h(item.id)}">${identity(record)}<p class="epi-text">${h(courtNoticeText(item, record, app.stamp, catalogues().courts))}</p>${errorBox('spc-error')}</form>`,
    footer('spc-court-notice-form', 'Send'), 'Involuntary treatment');
}
// The release dialog (ehr/security.js) opens from the same click; name the court, the basis and this patient's legal records.
function prefillCourtRelease(item) {
  const form = app.dialog.querySelector('#release-form');
  if (!form) return;
  const set = (selector, value, type) => { const input = form.querySelector(selector); if (input) { input.value = value; input.dispatchEvent(new Event(type, { bubbles: true })); } };
  set('#release-recipient', t(catalogues().courts.find(court => court.id === item.values.courtId)?.label || item.values.courtId || ''), 'input');
  set('#release-basis', 'Court application', 'change');
  const ids = new Set([item.id, ...(recordOf(item.patientId)?.specialties || []).filter(entry => entry.kind === 'restraint' && entry.encounterId && entry.encounterId === item.encounterId).map(entry => entry.id)]);
  for (const box of form.querySelectorAll('[name="release-document"]')) box.checked = ids.has(box.value);
  form.dispatchEvent(new Event('change', { bubbles: true }));
}
function showCourtForm(item, end) {
  const fields = end ? `${app.timeField('spc-end-time', 'End', new Date(Date.parse(getDemoNow())).toISOString())}<label class="field">${h(t('Reason for ending'))}<input id="spc-end-reason" aria-label="${h(t('Reason for ending'))}" maxlength="160" required/></label><p class="small muted">${h(t('Ending sends a notice to the court (demo).'))}</p>`
    : `<label class="field">${h(t('Court order number'))}<input id="spc-court-order" aria-label="${h(t('Court order number'))}" maxlength="160" required/></label><label class="field">${h(t('Court order valid until'))}<input type="date" id="spc-court-until" aria-label="${h(t('Court order valid until'))}" min="${tallinnDate(getDemoNow())}" required/></label>${app.timeField('spc-court-ruling', 'Court ruling made', '')}`;
  app.openDialog(end ? 'End involuntary treatment' : 'Record court order', `<form id="spc-court-form" class="stack" data-id="${h(item.id)}" data-end="${end}">${identity(recordOf(item.patientId))}${fields}${errorBox('spc-error')}</form>`, footer('spc-court-form', 'Save'), 'Involuntary treatment');
}

// Printable documents compiled from the records.
function showPrint(kind, item) {
  const record = recordOf(item.patientId), print = `<button class="secondary-button" data-epi-print>${h(t('Print'))}</button>`;
  if (kind === 'certificate') {
    const baby = item.newbornId ? recordOf(item.newbornId) : null, values = item.values;
    return app.openDialog('Birth certificate', `${printHeader()}${rows([['Child', h(baby?.patient.name || t('Name not yet registered'))], ['Personal identification code', h(item.population.code)], ['Time of birth', app.stamp(values.birthTime)], ['Sex of the newborn', h(t(values.babySex))], ['Birth weight (g)', number(values.weightG)], ['Length (cm)', number(values.lengthCm)], ['Mother', `${h(record.patient.name)} · ${h(record.patient.personalCode)}`], ['Place of birth', h(t('Taara Regional Hospital'))], ['Population register (demo)', `${h(item.population.requestId)} · ${h(item.population.confirmed.messageId)}`], ['Issued by', `${h(app.state.currentUser?.name)} · ${app.stamp(getDemoNow())}`]])}`, print, 'Obstetrics');
  }
  // The patient's copy of the safety plan: her own words for warning signs, coping, support and contacts, without the formulation or risk level.
  if (kind === 'safety-plan') return app.openDialog('Instructions for the patient', `${printHeader()}${identity(record)}${rows(['warningSigns', 'coping', 'support', 'contact', 'meansSafety'].filter(key => item.values[key])
    .map(key => [kinds.safetyPlan.fields.find(field => field.key === key).label, `<span class="epi-text">${h(item.values[key])}</span>`]))}<p class="small muted">${h(item.author)} · ${app.stamp(item.updatedAt || item.createdAt)}</p>`, print, 'Psychiatry');
  if (kind === 'resuscitation') return app.openDialog('Resuscitation / trauma protocol', `${printHeader()}${identity(record)}${rows(kinds.resuscitation.fields.map(field => [field.label, valueText(field, item.values[field.key], item)]))}<p class="small muted">${h(item.author)} · ${h(t(item.status))}${item.signedAt ? ` · ${h(t('Signed {time}', { time: app.stamp(item.signedAt) }))}` : ''}</p>${entriesTable(item, record)}`, print, 'Emergency department');
  const values = item.values, needs = nutritionNeeds(values, catalogues()), product = needs.product ? t(needs.product.label) : t('None');
  const diet = (record.specialties || []).filter(entry => entry.kind === 'dietOrder' && entry.status === 'Active').at(-1);
  const restrictions = diet ? diet.values.restrictions.map(id => valueText(kinds.dietOrder.fields[0], [id], diet)).join(', ') || h(t('None')) : h(t('None'));
  if (kind === 'handover') return app.openDialog('Nutrition handover summary', `${printHeader()}${identity(record)}${rows([['Route', h(t(values.route))], ['Product', h(product)], ['Targets', `${number(needs.energy)} kcal · ${number(needs.protein)} g ${h(t('protein'))} · ${number(needs.fluid)} mL ${h(t('fluid'))} / 24 h`], ...(needs.product ? [['Rate', `${number(needs.volume)} mL/24 h · ${number(needs.rate)} mL/h`]] : []), ['Dietary restrictions', restrictions], ['Goals and instructions', `<span class="epi-text">${h(values.goals)}</span>`], ['Reassessment date', day(values.reassessOn)], ['Plan', `${h(item.author)} · ${h(t('Revision {number}', { number: item.version }))}`]])}<p class="small muted">${h(t('Valid for transfers between wards and on discharge home until the plan changes.'))}</p>`, print, 'Nutrition');
  return app.openDialog('Feeding instructions for the patient and carers', `${printHeader()}${identity(record)}<div class="report-block"><p>${h(t('Your nutrition plan: {product}, {volume} mL a day.', { product, volume: number(needs.volume || 0) }))}${needs.rate ? ' ' + h(t('Give it at {rate} mL an hour over {hours} hours.', { rate: number(needs.rate), hours: number(values.hours || 24) })) : ''}</p><p class="epi-text">${h(values.goals)}</p><p>${h(t('Drink about {fluid} mL of fluid a day unless told otherwise. Weigh yourself twice a week and write it down.', { fluid: number(needs.fluid) }))}</p><p>${h(t('Contact the ward or your nutrition team if you have vomiting, diarrhoea, a blocked tube or lose weight.'))}</p></div>`, print, 'Nutrition');
}

// Patient dialogs must keep their selected chart's scope, even when other charts are readable.
// SIM16: the ward list covers the readable inpatients of the user's ward (else the chart's ward).
function showKitchen() {
  kitchen.date ||= tallinnDate(getDemoNow());
  const record = app.record(), ward = kitchen.ward && (departments.flatMap(unit => unit.wards).find(item => item.id === app.state.currentUser?.wardId)?.label || record.patient.location?.ward);
  const list = kitchenList(ward ? app.records().filter(item => !item.restricted && item.patient.location?.ward === ward) : [record], { ...kitchen, catalogues: catalogues() });
  const select = (id, label, options, value) => `<label class="field">${h(t(label))}<span class="select-wrap"><select id="${id}" aria-label="${h(t(label))}">${options.map(([key, text]) => `<option value="${key}" ${key === value ? 'selected' : ''}>${h(t(text))}</option>`).join('')}</select></span></label>`;
  const restrictionText = ids => ids.map(id => valueText(kinds.dietOrder.fields[0], [id], null)).join(', ');
  app.openDialog(ward ? 'Kitchen order list' : 'Patient meal orders', `${ward ? `<p><strong>${h(t(ward))}</strong></p>` : identity(record)}<form id="spc-kitchen-form" class="field-grid"><label class="field">${h(t('Date'))}<input type="date" id="spc-k-date" aria-label="${h(t('Date'))}" value="${kitchen.date}"/></label>${select('spc-k-meal', 'Meal', [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner']], kitchen.meal)}</form>
    ${list.map(group => `<div class="table-scroll"><table><tr><th>${h(t('Ward'))}</th>${ward ? `<th>${h(t('Patient'))}</th>` : ''}<th>${h(t('Menu'))}</th><th>${h(t('Dietary restrictions'))}</th><th>${h(t('Food texture (IDDSI)'))}</th><th>${h(t('Drinks (IDDSI)'))}</th><th>${h(t('Supplement or tube feed'))}</th><th>${h(t('Note for the kitchen'))}</th></tr>${group.items.map(row => `<tr><td>${h(t(row.ward))} · ${h(row.bed)}</td>${ward ? `<td>${h(row.name)}</td>` : ''}<td>${row.menu ? row.menus.map(menu => h(t(menu))).join(' + ') : `<span class="badge amber">${h(t('Nil by mouth'))}</span>`}${row.automatic && row.menu ? ` <span class="badge neutral">${h(t(row.ordered ? 'From restrictions' : 'Automatic'))}</span>` : ''}</td><td>${restrictionText(row.restrictions) || '—'}</td><td>${row.texture ? h(t(row.texture)) : '—'}</td><td>${row.drinks ? h(t(row.drinks)) : '—'}</td><td>${row.supplement ? h(t(row.supplement)) : '—'}${row.supplementDose ? ` · ${h(row.supplementDose)}` : ''}</td><td>${h(row.note || '—')}</td></tr>`).join('')}</table></div>`).join('') || `<p class="empty">${h(t(ward ? 'No inpatients on this ward.' : 'No meal order for this patient on the selected date and meal.'))}</p>`}
    <p class="small muted">${h(t('Inpatients without a diet order get the standard menu automatically; restrictions choose the menu unless one is ordered.'))}</p>${errorBox('spc-error')}`, `<button class="secondary-button" data-epi-print>${h(t('Print'))}</button>`, 'Nutrition', showKitchen);
}
function showHomeNutrition() {
  const record = app.record(), items = (record.specialties || []).filter(item => item.kind === 'homeNutrition');
  app.openDialog('Home nutrition services', `${identity(record)}<div class="table-scroll"><table><tr><th>${h(t('Service'))}</th><th>${h(t('Status'))}</th><th>${h(t('Responsible'))}</th><th>${h(t('Next contact'))}</th><th></th></tr>${items.map(item => `<tr><td>${h(t(item.values.service))}</td><td>${h(t(item.status))}</td><td>${h(nameOf(item.values.responsibleId))}</td><td>${day(item.values.nextContact)}</td><td>${button('Open record', `data-spc-record="${h(item.id)}"`)}</td></tr>`).join('') || `<tr><td colspan="5" class="empty">${h(t('No home nutrition services for this patient.'))}</td></tr>`}</table></div><p class="small muted">${h(t('Starting, changing, pausing and stopping a service are kept in each record’s revision history.'))}</p>`, '', 'Nutrition');
}
function showCatalogue() {
  const editable = canEditCatalogues(app.state.currentUser) && app.state.role === 'clinician', columns = catalogueFields[catalogueKey];
  const items = catalogueRows || catalogues()[catalogueKey];
  const cell = (row, index, [column, label, type, min, max]) => editable ? `<input ${type === 'number' ? `${decimalInput} min="${min}" max="${max}"` : 'maxlength="120"'} data-cat-row="${index}" data-cat-column="${column}" aria-label="${h(t(label))}" value="${h(type === 'number' ? decimalText(row[column]) : row[column] ?? '')}"/>` : h(type === 'text' ? t(row[column]) : number(row[column]));
  app.openDialog('Catalogues', `<label class="field">${h(t('Catalogue'))}<span class="select-wrap"><select id="spc-cat-key" aria-label="${h(t('Catalogue'))}">${Object.entries(catalogueTitles).map(([key, label]) => `<option value="${key}" ${key === catalogueKey ? 'selected' : ''}>${h(t(label))}</option>`).join('')}</select></span></label><div class="table-scroll"><table><tr>${columns.map(([, label]) => `<th>${h(t(label))}</th>`).join('')}${editable ? '<th></th>' : ''}</tr>${items.map((row, index) => `<tr data-cat-id="${h(row.id || '')}">${columns.map(column => `<td>${cell(row, index, column)}</td>`).join('')}${editable ? `<td><button class="text-button" data-cat-remove="${index}">${h(t('Remove'))}</button></td>` : ''}</tr>`).join('')}</table></div>${editable ? '' : `<p class="small muted">${h(t('Administrators and department heads edit catalogues.'))}</p>`}${errorBox('spc-error')}`,
    `${editable ? `${addButton('Add entry', 'data-cat-add')}${button('Save catalogue', 'data-cat-save', true)}` : ''}`, 'Nutrition', showCatalogue);
}
function catalogueFromInputs() {
  const columns = catalogueFields[catalogueKey];
  return [...app.dialog.querySelectorAll('tr[data-cat-id]')].map((tr, index) => ({ ...(tr.dataset.catId ? { id: tr.dataset.catId } : {}), ...Object.fromEntries(columns.map(([column, , type]) => { const value = tr.querySelector(`[data-cat-column="${column}"]`).value; return [column, type === 'number' ? (value === '' ? null : decimal(value)) : value]; })) }));
}

// Study register and candidate search with inclusion and exclusion criteria. The search runs on the server (doctors, residents,
// administrators; audited); the last result can be downloaded as CSV for the screening log.
let candidates = null;
async function showStudies(studyId = studies[0].id, criteria = null) {
  const chosen = study(studyId), query = criteria || chosen.criteria, records = app.records(), searcher = canSearchRecords(app.state.currentUser);
  const enrolled = records.flatMap(record => (record.specialties || []).filter(item => item.kind === 'studyEnrolment' && item.values.studyId === studyId).map(item => ({ item, record })));
  let failure = '';
  candidates = null;
  if (searcher) try { candidates = await app.api('reports/candidates', { studyId, criteria: query }); } catch (error) { failure = error.message; }
  const results = candidates?.rows || [], numberFields = (app.state.admin?.config?.fields || []).filter(field => field.type === 'Number'), labTests = Object.values(tests).filter(test => test.reference);
  const input = (id, label, value, type = 'text') => `<label class="field">${h(t(label))}<input id="${id}" aria-label="${h(t(label))}" ${type === 'decimal' ? decimalInput : type === 'number' ? 'type="number" step="any"' : 'maxlength="120"'} value="${h(type === 'decimal' && typeof value === 'number' ? decimalText(value) : value ?? '')}"/></label>`;
  app.openDialog('Study register and candidate search', `<label class="field">${h(t('Study'))}<span class="select-wrap"><select data-searchable id="spc-study" aria-label="${h(t('Study'))}">${studies.map(item => `<option value="${item.id}" ${item.id === studyId ? 'selected' : ''}>${h(t(item.label))}</option>`).join('')}</select></span></label>
    ${rows([['Principal investigator', h(nameOf(chosen.investigatorId))], ['Study period', `${day(chosen.from)} – ${day(chosen.to)}`], ['Sponsor', h(t(chosen.sponsor))], ['Enrolled patients', enrolled.map(({ item, record }) => `${h(record.patient.name)} (${h(t(item.status))})`).join(', ') || '—']])}
    ${searcher ? '' : `<p class="small muted">${h(t('Candidate search is available to doctors, residents and administrators.'))}</p>`}<form id="spc-search-form" class="stack reversal-preview" ${searcher ? '' : 'hidden'}><div class="eyebrow">${h(t('Candidate search'))}</div><div class="field-grid">${input('spc-q-agemin', 'Minimum age', query.ageMin, 'number')}${input('spc-q-agemax', 'Maximum age', query.ageMax, 'number')}<label class="field">${h(t('Sex'))}<span class="select-wrap"><select id="spc-q-sex" aria-label="${h(t('Sex'))}">${[['', 'Any'], ['Female', 'Female'], ['Male', 'Male']].map(([key, label]) => `<option value="${key}" ${key === (query.sex || '') ? 'selected' : ''}>${h(t(label))}</option>`).join('')}</select></span></label>
      ${input('spc-q-include', 'Inclusion diagnoses (ICD-10 codes)', [].concat(query.include).join(', '))}${input('spc-q-exclude', 'Exclusion diagnoses (ICD-10 codes)', [].concat(query.exclude).join(', '))}
      ${input('spc-q-medication', 'Current medicine', query.medication)}
      <label class="field">${h(t('Numeric clinical field'))}<span class="select-wrap"><select data-searchable id="spc-q-field" aria-label="${h(t('Numeric clinical field'))}"><option value="">${h(t('None'))}</option>${numberFields.map(field => `<option value="${h(field.id)}" ${field.id === query.fieldId ? 'selected' : ''}>${h(t(field.label))}${field.code ? ' (' + h(field.code) + ')' : ''}</option>`).join('')}</select></span></label>
      <label class="field">${h(t('Field comparison'))}<span class="select-wrap"><select id="spc-q-field-op" aria-label="${h(t('Field comparison'))}">${operators.map(op => `<option ${op === query.fieldOperator ? 'selected' : ''}>${op}</option>`).join('')}</select></span></label>${input('spc-q-field-value', 'Field threshold', query.fieldValue, 'decimal')}
      <label class="field">${h(t('Laboratory test'))}<span class="select-wrap"><select data-searchable id="spc-q-test" aria-label="${h(t('Laboratory test'))}"><option value="">${h(t('None'))}</option>${labTests.map(test => `<option value="${test.id}" ${test.id === query.testId ? 'selected' : ''}>${h(t(test.label))}</option>`).join('')}</select></span></label>
      <label class="field">${h(t('Comparison'))}<span class="select-wrap"><select id="spc-q-op" aria-label="${h(t('Comparison'))}">${operators.map(op => `<option ${op === query.operator ? 'selected' : ''}>${op}</option>`).join('')}</select></span></label>${input('spc-q-value', 'Value', query.value, 'decimal')}</div><div class="row">${button('Search', 'type="submit"', true)}</div></form>
    ${candidates ? `<div class="row spread"><div class="eyebrow">${h(t('{count} matching patients', { count: results.length }))}</div>${button('Export CSV', 'data-spc-candidates-csv')}</div>` : ''}<div class="table-scroll"><table><tr><th>${h(t('Patient'))}</th><th>${h(t('Age'))}</th><th>${h(t('Matching diagnoses'))}</th><th>${h(t('Latest value'))}</th><th>${h(t('In study'))}</th></tr>${results.map(row => `<tr><td><button class="source-link" data-patient="${h(row.patientId)}">${h(row.name)}</button></td><td>${row.age}</td><td>${h(row.diagnoses.join(', ') || '—')}</td><td>${[row.lab ? `${number(row.lab.value)} ${app.date(row.lab.time, { year: 'numeric' })}` : '', row.field ? `${h(t(row.field.label))} ${number(row.field.value)} ${h(row.field.code || '')} ${app.date(row.field.time, { year: 'numeric' })}` : ''].filter(Boolean).join('<br>') || '&mdash;'}</td><td>${h(row.enrolled.join(', ') || '—')}</td></tr>`).join('')}</table></div>${errorBox('spc-error')}`, '', 'Clinical studies', showStudies);
  if (failure) showError(failure, 'spc-error');
}
const candidateCsv = result => csvText([['Study', 'Patient ID', 'Patient', 'Age', 'Sex', 'Matching diagnoses', 'Laboratory test', 'Latest value', 'Time', 'Numeric clinical field', 'Value', 'Time', 'In study'].map(label => t(label)),
  ...result.rows.map(row => [result.studyId, row.patientId, row.name, row.age, t(row.sex), row.diagnoses.join('; '), row.lab ? t(tests[result.criteria.testId]?.label || '') : '', row.lab?.value ?? '', row.lab?.time || '', row.field ? t(row.field.label) : '', row.field?.value ?? '', row.field?.time || '', row.enrolled.join('; ')])]);
function showVideo() {
  const record = app.record(), field = kinds.telemedicine.fields[0], code = String(1000 + Math.floor(Math.random() * 9000));
  const appointments = optionsFor(field, context(record));
  app.openDialog('Video visit (demo)', `<form id="spc-video-form" class="stack" data-code="${code}">${identity(record)}<div class="field-grid"><label class="field">${h(t('Appointment'))}<span class="select-wrap"><select data-searchable id="spc-v-appointment" aria-label="${h(t('Appointment'))}"><option value="">${h(t('No booked virtual visit'))}</option>${appointments.map(([id]) => `<option value="${h(id)}">${h(optionText(field, id, record))}</option>`).join('')}</select></span></label>${control(kinds.telemedicine.fields[1], 'Smart-ID (demo)', record, 'spc-v')}</div>
    <div class="reversal-preview"><div class="eyebrow">${h(t('Patient authentication (demo)'))}</div><p>${h(t('Ask the patient to confirm this verification code in their app:'))} <strong class="verification-code">${code}</strong></p><label class="check-row"><input type="checkbox" id="spc-v-confirmed"/>${h(t('The patient confirmed the verification code'))}</label></div>
    <div class="video-placeholder" role="img" aria-label="${h(t('Video connection placeholder'))}">${h(t('Video connection (demo): no call is made and nothing leaves this computer.'))}</div>
    <label class="field">${h(t('Visit note'))}<textarea data-rich-text id="spc-v-note" aria-label="${h(t('Visit note'))}" rows="4" maxlength="4000"></textarea></label>${errorBox('spc-error')}</form>`, footer('spc-video-form', 'End visit and save'), 'Telemedicine');
}
function showWorklist() {
  const entries = modalityWorklist({ operations: app.state.orIcu?.operations || [], appointments: app.state.outpatient?.appointments || [], records: app.records() });
  app.openDialog('Modality worklist (demo)', `<p class="small muted">${h(t('DICOM modality worklist entries the cath lab and echocardiography devices would query. Generated for display; nothing is sent.'))}</p>${entries.map(entry => `<details class="reversal-preview"><summary>${app.stamp(entry.start)} · ${h(entry.modality)} · ${h(entry.name)} · ${h(t(entry.procedure))}</summary><div class="table-scroll"><table>${entry.tags.map(([tag, label, value]) => `<tr><td><code>(${tag})</code></td><td>${h(t(label))}</td><td><code>${h(value)}</code></td></tr>`).join('')}</table></div></details>`).join('') || `<p class="empty">${h(t('No cath-lab or echocardiography bookings.'))}</p>`}`, '', 'Cardiology');
}

function post(path, body, message, reopen) { app.saveChange(path, body, message, { errorId: 'spc-error', afterSave: reopen }); }
function submit(form, submitter) {
  try {
    if (form.id === 'spc-form') {
      const kind = form.dataset.kind, item = allRecords().find(entry => entry.id === form.dataset.id), record = item ? recordOf(item.patientId) : recordOf(form.dataset.patient) || app.record();
      if (form.dataset.id && (!item || item.version !== Number(form.dataset.version))) return showError('The saved item has changed since this revision.', 'spc-error');
      const fixed = fixedObservationFields(item);
      const values = readControls(kinds[kind].fields.filter(field => !fixed.includes(field.key)), 'spc');
      for (const key of fixed) values[key] = item.values[key] ?? null;
      checkValues(kind, values, { ...context(record), id: item?.id });
      // SIM17 6c: extubation is one step; ending invasive ventilation opens the tube's removal at the change time.
      const extubated = () => kind === 'respiratorySupport' && values.mode !== 'Invasive mechanical ventilation' && offerTubeRemoval(record.patient.id, values.changedAt);
      if (item) return app.saveChange(`specialties/${encodeURIComponent(item.id)}`, { expectedVersion: item.version, values }, 'Record saved.', { method: 'PUT', errorId: 'spc-error', afterSave: () => extubated() || openSpecialty(item.id) });
      if (form.dataset.replaces) {
        const id = form.dataset.replaces;
        return post(`specialties/${encodeURIComponent(id)}/change-level`, { expectedVersion: Number(form.dataset.replacesVersion), values }, 'Observation level changed.', () => openSpecialty(allRecords().find(entry => entry.id === id)?.replacedBy || id));
      }
      const encounterId = specialtyEncounter(record);
      const opensDetails = kind === 'resuscitation' || kinds[kind].messages?.length;
      const authorId = app.state.currentUser?.id;
      const sameRecordScope = entry => entry.kind === kind && entry.encounterId === encounterId && entry.authorId === authorId;
      const known = new Set((record.specialties || []).filter(sameRecordScope).map(entry => entry.id));
      return app.saveChange('specialties', { patientId: record.patient.id, encounterId, kind, values }, 'Record saved.', {
        errorId: 'spc-error',
        afterSave() {
          if (opensDetails) {
            const added = (recordOf(record.patient.id)?.specialties || []).filter(entry => sameRecordScope(entry) && !known.has(entry.id));
            if (added.length === 1) return openSpecialty(added[0].id);
          }
          return extubated() || showHub(kinds[kind].group);
        },
      });
    }
    if (form.id === 'spc-entry-form') {
      const item = allRecords().find(entry => entry.id === form.dataset.id), record = recordOf(item.patientId), entry = readControls(entryFields(item, Boolean(form.dataset.ctg)), 'spe');
      checkEntry(item.kind, checkFields(kinds[item.kind].entries, entry, context(record)));
      if (form.dataset.index) return post(`specialties/${encodeURIComponent(item.id)}/entry-correct`, { expectedVersion: item.version, index: Number(form.dataset.index), entry, reason: inputValue(form.querySelector('#spe-correct-reason')).trim() }, 'Entry corrected.', () => openSpecialty(item.id));
      const again = submitter?.hasAttribute('data-spc-next');
      return post(`specialties/${encodeURIComponent(item.id)}/entry`, { expectedVersion: item.version, entry }, form.dataset.ctg ? 'CTG saved.' : 'Entry saved.', form.dataset.ctg === 'close' ? undefined : () => again ? showEntryForm(allRecords().find(row => row.id === item.id) || item, null, entry.time) : openSpecialty(item.id));
    }
    if (form.id === 'spc-debrief-form') {
      const { id, version } = form.dataset;
      const time = app.readInputTime('#spc-debrief-time'), note = inputValue(form.querySelector('#spc-debrief-note'));
      return post(`specialties/${encodeURIComponent(id)}/debrief`, { expectedVersion: Number(version), time, note }, 'Debrief saved.', () => openSpecialty(id));
    }
    if (form.id === 'spc-status-form') {
      const item = allRecords().find(entry => entry.id === form.dataset.id), reason = inputValue(app.dialog.querySelector('#spc-status-reason')).trim();
      const at = app.readInputTime('#spc-status-at', { useServerNow: true });
      return post(`specialties/${encodeURIComponent(item.id)}/status`, { expectedVersion: item.version, to: form.dataset.to, at, ...(reason ? { reason } : {}) }, 'Status changed.', () => openSpecialty(item.id));
    }
    if (form.id === 'spc-court-notice-form') {
      const item = allRecords().find(entry => entry.id === form.dataset.id);
      return post(`specialties/${encodeURIComponent(item.id)}/send`, { expectedVersion: item.version, message: 'courtNotice' }, 'Message sent (demo).', () => openSpecialty(item.id));
    }
    if (form.id === 'spc-notice-form') {
      const item = allRecords().find(entry => entry.id === form.dataset.id);
      return post(`specialties/${encodeURIComponent(item.id)}/send`, { expectedVersion: item.version, message: 'relativeNotice', recipient: app.dialog.querySelector('#spc-notice-recipient').value }, 'Message sent (demo).', () => openSpecialty(item.id));
    }
    if (form.id === 'spc-court-form') {
      const item = allRecords().find(entry => entry.id === form.dataset.id), value = id => inputValue(app.dialog.querySelector('#' + id)).trim();
      if (form.dataset.end === 'true') return post(`specialties/${encodeURIComponent(item.id)}/end`, { expectedVersion: item.version, time: app.readInputTime('#spc-end-time'), reason: value('spc-end-reason') }, 'Involuntary treatment ended; notice sent (demo).', () => openSpecialty(item.id));
      const rulingAt = app.readInputTime('#spc-court-ruling');
      return post(`specialties/${encodeURIComponent(item.id)}/extend`, { expectedVersion: item.version, courtOrder: value('spc-court-order'), until: value('spc-court-until'), ...(rulingAt ? { rulingAt } : {}) }, 'Court order recorded.', () => openSpecialty(item.id));
    }
    if (form.id === 'spc-series-form') {
      const value = id => inputValue(form.querySelector('#' + id));
      const weekdays = [...form.querySelectorAll('[name="spc-series-weekday"]:checked')].map(item => Number(item.value));
      const expectedStarts = form.dataset.starts ? form.dataset.starts.split(',') : [];
      return app.saveChange('specialties/dialysis-series', { patientId: app.record().patient.id, templateId: value('spc-series-template'), from: value('spc-series-from'), sessions: Number(value('spc-series-sessions')), weekdays, expectedStarts }, 'Dialysis series booked.', { errorId: 'spc-series-error', afterSave: () => showHub('dialysis') });
    }
    if (form.id === 'spc-video-form') {
      const record = app.record(), values = { appointmentId: app.dialog.querySelector('#spc-v-appointment').value || null, authMethod: app.dialog.querySelector('#spc-v-authMethod').value, authConfirmed: app.dialog.querySelector('#spc-v-confirmed').checked, verificationCode: form.dataset.code, note: app.dialog.querySelector('#spc-v-note').value.trim() || null };
      checkValues('telemedicine', values, context(record));
      const encounterId = record.encounters.find(entry => entry.id === app.state.encounterId && entry.status !== 'Cancelled')?.id ?? null;
      return app.saveChange('specialties', { patientId: record.patient.id, encounterId, kind: 'telemedicine', values }, 'Video visit saved.', { errorId: 'spc-error', afterSave: () => showHub('telemedicine') });
    }
    if (form.id === 'spc-search-form') {
      const value = id => inputValue(app.dialog.querySelector('#' + id)).trim(), numberOrNull = id => value(id) === '' ? null : decimal(value(id));
      return showStudies(app.dialog.querySelector('#spc-study').value, { ageMin: numberOrNull('spc-q-agemin'), ageMax: numberOrNull('spc-q-agemax'), sex: value('spc-q-sex'), include: value('spc-q-include'), exclude: value('spc-q-exclude'), testId: value('spc-q-test'), operator: value('spc-q-op'), value: numberOrNull('spc-q-value'), medication: value('spc-q-medication'), fieldId: value('spc-q-field'), fieldOperator: value('spc-q-field-op'), fieldValue: numberOrNull('spc-q-field-value') });
    }
  } catch (error) { showError(error.message, 'spc-error'); }
}

export function installSpecialties(appContext) {
  app = appContext;
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./specialties.css', import.meta.url).href }));
  const click = event => {
    const trend = event.target.closest('.resp-plot, [data-resp-step]');
    if (trend) return inspectRespiratoryTrend(event, trend);
    const target = event.target.closest('[data-spc-candidates-csv], [data-spc-hub], [data-spc-record], [data-spc-new], [data-spc-rehab], [data-spc-edit], [data-spc-entry], [data-spc-take-observation], [data-spc-change-level], [data-spc-entry-correct], [data-spc-ctg], [data-spc-act], [data-spc-status], [data-spc-debrief], [data-spc-send], [data-spc-court-release], [data-spc-done], [data-spc-extend], [data-spc-end], [data-spc-print], [data-spc-resus], [data-spc-quick], [data-spc-kitchen], [data-spc-home], [data-spc-catalogue], [data-spc-studies], [data-spc-video], [data-spc-worklist], [data-spc-report], [data-spc-screening], [data-spc-dialysis-series], [data-spc-session], [data-spc-status-form], [data-cat-add], [data-cat-remove], [data-cat-save]');
    if (!target) return;
    const data = target.dataset, item = allRecords().find(entry => entry.id === (data.spcId || data.spcEdit || data.spcEntry || data.spcExtend || data.spcEnd));
    if (data.spcHub) return showHub(data.spcHub);
    if (target.hasAttribute('data-spc-dialysis-series')) return showDialysisSeries();
    if (data.spcRecord) return openSpecialty(data.spcRecord);
    if (data.spcSession) { const appointment = (app.state.outpatient?.appointments || []).find(entry => entry.id === data.spcSession); const patient = appointment && recordOf(appointment.patientId); return patient && showForm('dialysisSession', null, patient, { appointmentId: appointment.id, start: appointment.start }); }
    if (data.spcNew) {
      // A kind with one open record per patient edits the open one instead of offering a new record the server would refuse.
      const existing = singleOpenKinds.includes(data.spcNew) && (app.record().specialties || []).find(entry => entry.kind === data.spcNew && isOpen(entry));
      return existing ? showForm(data.spcNew, existing) : showForm(data.spcNew);
    }
    if (data.spcScreening) { const referral = app.state.referrals.find(entry => entry.id === data.spcScreening); return showForm('screening', null, recordOf(referral.patientId), { referralId: referral.id }); }
    if (data.spcEdit) return showForm(item.kind, item);
    if (data.spcChangeLevel) { const current = allRecords().find(entry => entry.id === data.spcChangeLevel); return current && showLevelChange(current); }
    if (data.spcEntryCorrect) return showEntryForm(item, Number(data.spcEntryCorrect));
    if (data.spcEntry) return showEntryForm(item);
    if ('spcTakeObservation' in data) {
      const expectedVersion = Number(data.version);
      if (!item || item.version !== expectedVersion) return showError('The saved item has changed since this revision.', 'spc-error');
      if (!canTakeObservation(item)) return;
      return app.saveChange(`specialties/${encodeURIComponent(item.id)}`, { expectedVersion, values: { ...item.values, nurseId: app.state.currentUser.id } }, 'Observer assignment updated.', { method: 'PUT', errorId: 'spc-error', afterSave: () => openSpecialty(item.id) });
    }
    if (data.spcCtg) { const open = allRecords().find(entry => entry.id === data.spcCtg); return open && showCtgForm(open, app.dialog.contains(target)); }
    if (data.spcExtend) return showCourtForm(item, false);
    if (data.spcEnd) return showCourtForm(item, true);
    if (data.spcPrint) return showPrint(data.spcPrint, item);
    // SIM13 4P5: the physiotherapy worklist opens the patient's shared rehabilitation plan, or starts one.
    if (data.spcRehab) {
      const open = allRecords().find(entry => entry.patientId === data.spcRehab && entry.kind === 'rehabilitation' && isOpen(entry));
      return open ? openSpecialty(open.id) : showForm('rehabilitation', null, recordOf(data.spcRehab));
    }
    if (data.spcResus) {
      const open = allRecords().find(entry => entry.patientId === data.spcResus && entry.kind === 'resuscitation' && isOpen(entry) && entry.status !== 'Signed');
      return open ? openSpecialty(open.id) : showForm('resuscitation', null, recordOf(data.spcResus));
    }
    if (data.spcQuick) {
      try {
        const value = id => inputValue(app.dialog.querySelector('#' + id)).trim(), time = app.readInputTime('#spq-time') || new Date(Date.parse(getDemoNow())).toISOString();
        const entry = { time, event: data.spcQuick, joules: data.spcQuick === 'Shock' && value('spq-joules') ? Number(value('spq-joules')) : null, detail: value('spq-detail') || null };
        checkFields(kinds.resuscitation.entries, entry, context(recordOf(item.patientId)));
        return post(`specialties/${encodeURIComponent(item.id)}/entry`, { expectedVersion: item.version, entry }, 'Entry saved.', () => openSpecialty(item.id));
      } catch (error) { return showError(error.message, 'spc-error'); }
    }
    const reopen = () => openSpecialty(item.id), path = action => `specialties/${encodeURIComponent(item.id)}/${action}`;
    // SIM14 2N10: the newborn's provisional name is written in the language of the person registering ("Vastsündinu Saar").
    if (data.spcAct) return post(path(data.spcAct), { expectedVersion: item.version, ...(data.spcAct === 'newborn' ? { name: t('Baby {surname}', { surname: recordOf(item.patientId).patient.name.split(' ').at(-1) }) } : {}) }, { sign: 'Record signed.', 'request-code': 'Personal identification code received (demo).', 'confirm-code': 'Code confirmed to the population register (demo).', newborn: 'Newborn registered and newborn record opened.' }[data.spcAct], reopen);
    if (data.spcStatus) return closedStatuses.includes(data.spcStatus) ? showStatusForm(item, data.spcStatus) : post(path('status'), { expectedVersion: item.version, to: data.spcStatus }, 'Status changed.', reopen);
    if (target.hasAttribute('data-spc-debrief')) return showDebriefForm(item);
    if (data.spcSend === 'relativeNotice') return showRelativeNotice(item);
    if (data.spcSend === 'courtNotice') return showCourtNotice(item);
    if (data.spcSend) return post(path('send'), { expectedVersion: item.version, message: data.spcSend }, 'Message sent (demo).', reopen);
    if (data.spcCourtRelease) { const legal = allRecords().find(entry => entry.id === data.spcCourtRelease); return legal && setTimeout(() => prefillCourtRelease(legal)); }
    if (data.spcDone) return post(path('entry-done'), { expectedVersion: item.version, index: Number(data.spcDone) }, 'Task completed.', reopen);
    if (target.hasAttribute('data-spc-kitchen')) { kitchen.ward = target.dataset.spcKitchen === 'ward'; return showKitchen(); }
    if (target.hasAttribute('data-spc-home')) return showHomeNutrition();
    if (target.hasAttribute('data-spc-catalogue')) { catalogueRows = null; return showCatalogue(); }
    if (target.hasAttribute('data-spc-studies')) return showStudies();
    if (target.hasAttribute('data-spc-candidates-csv') && candidates) return downloadFile(`candidates-${candidates.studyId}-${tallinnDate(candidates.calculatedAt)}.csv`, candidateCsv(candidates), 'text/csv;charset=utf-8');
    if (target.hasAttribute('data-spc-video')) return showVideo();
    if (target.hasAttribute('data-spc-worklist')) return showWorklist();
    if (target.hasAttribute('data-spc-report')) return showDialysisReport();
    if (target.hasAttribute('data-cat-add')) { catalogueRows = [...catalogueFromInputs(), Object.fromEntries(catalogueFields[catalogueKey].map(([column, , type]) => [column, type === 'number' ? null : '']))]; return showCatalogue(); }
    if (data.catRemove) { catalogueRows = catalogueFromInputs().filter((row, index) => index !== Number(data.catRemove)); return showCatalogue(); }
    if (target.hasAttribute('data-cat-save')) {
      try { checkCatalogue(catalogueKey, catalogueFromInputs()); } catch (error) { return showError(error.message, 'spc-error'); }
      return app.saveChange(`specialties/catalogues/${catalogueKey}`, { items: catalogueFromInputs(), expectedVersion: app.state.specialties.versions[catalogueKey] }, 'Catalogue saved.', { errorId: 'spc-error', afterSave: () => { catalogueRows = null; showCatalogue(); } });
    }
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  const onSubmit = event => { if (event.target.id?.startsWith('spc-')) { event.preventDefault(); submit(event.target, event.submitter); } };
  app.dialog.addEventListener('submit', onSubmit);
  app.dialog.addEventListener('change', event => {
    const id = event.target.id;
    if (id === 'spc-series-template') {
      const template = (app.state.outpatient?.templates || []).find(item => item.id === event.target.value);
      app.dialog.querySelector('#spc-series-weekdays').innerHTML = dialysisWeekdays(template);
    }
    if (id === 'spc-series-template' || event.target.name === 'spc-series-weekday') app.dialog.querySelector('#spc-series-frequency').textContent = t('Sessions per week: {count}', { count: app.dialog.querySelectorAll('[name="spc-series-weekday"]:checked').length });
    if (['spc-series-template', 'spc-series-from', 'spc-series-sessions'].includes(id) || event.target.name === 'spc-series-weekday') seriesPreview();
    if (['spc-k-date', 'spc-k-meal'].includes(id)) { kitchen = { ...kitchen, date: inputValue(app.dialog.querySelector('#spc-k-date')) || kitchen.date, meal: app.dialog.querySelector('#spc-k-meal').value }; showKitchen(); }
    if (id === 'spc-cat-key') { catalogueKey = event.target.value; catalogueRows = null; showCatalogue(); }
    if (id === 'spc-study') showStudies(event.target.value);
    if (['spc-r-from', 'spc-r-to'].includes(id)) { const from = inputValue(app.dialog.querySelector('#spc-r-from')), to = inputValue(app.dialog.querySelector('#spc-r-to')); if (from && to && from <= to) { reportPeriod = { from, to }; showDialysisReport(); } }
    if (['spc-mode', 'spc-ventilatorMode'].includes(id) && event.target.closest('#spc-form')?.dataset.kind === 'respiratorySupport') showRespiratoryFields(true);
    if (id === 'spc-mode' && event.target.closest('#spc-form')?.dataset.kind === 'birth') showBirthFields();
    if (id === 'spc-studyId') {
      const arm = app.dialog.querySelector('#spc-arm');
      arm.innerHTML = (study(event.target.value)?.arms || []).map(value => `<option value="${h(value)}">${h(t(value))}</option>`).join('');
    }
  });
}
