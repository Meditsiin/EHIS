// R6 browser views: Nursing care (care plan, devices, fluid balance, handover) and the Flowsheet, plus the nurse Tasks
// section, the shift handover dialog, dictation in the note editor and the intensive care fluid-balance panel.
// installNursing receives the app helpers once; the render functions return HTML for app.js and or-icu-view.js to place.
import { t, recordText, getLanguage } from './i18n.js';
import { audioBase64 } from './audio.js';
import { myIncidentReportsButton } from './admin-view.js';
import { aiDocument, confirmRecording, offerVisitDraft } from './ai.js';
import { plainText } from './rich-text.js';
import { parseDateInput, dateInputPattern } from './date-input.js';
import { mayCompileNote } from './note-access.js';
import { writableTypes } from './chat-actions.js';
import { documentationType } from './documents.js';
import { nursingAssessments } from './history-sections.js';
import { noteNarrative } from './anamnesis.js';
import { staffPicker, staffPickerValues } from './staff-search.js';
import { getDemoNow, tallinnDate, tallinnTimeToISO, earlyWarningScore, newsApplies, overdueObservations, vitalSigns, news2Scale2, hasVitalSigns, pupilReactionCodes, isCurrentMedication, isInfusion, infusionState } from './model.js';
import { allows, fieldAccessLevel, isCareAssistant } from './permissions.js';
import { activeEncounter, encounterRows, stayEncounterIds } from './adt.js';
import { activeIsolation, cdiffTests } from './infection-oncology.js';
import { defaultSettings } from './settings.js';
import { isAdmin, careTeamFor } from './care-teams.js';
import {
  canNurse, assessmentItems, nursingDiagnoses, nursingInterventions, nursingOutcomes, evaluationRatings, nursingSpecialties, intervalChoices, diagnosisById, interventionById, outcomeById,
  suggestDiagnoses, suggestFromScores, suggestInterventions, suggestOutcomes, deviceTypes, deviceType, demoDevice, removalReasons, deviceStatus, fluidRoutes, fluidBalance, balanceDay, currentShift, hourlyBalance,
  interventionSlots, interventionSlotSummary, nextInterventionSlot, deviceUse, checkProblem, checkPerformed, checkEvaluation, checkDevice, checkDeviceCheck, checkRemoval, checkFluid, checkEscalation, metTeam, observationFrequencies,
  flowsheetRows, flowsheetRanges, flowsheetWindow, flowsheetOffset, flowsheetBalances, flowsheetObservations, flowsheetTrend, rowPoints, medicationRows, limitFields, seedNursingConfig, configuredVitalSigns, checkNursingConfig, handoverSections, nursingDischargeSections,
  canPlanCare, mobilityDiagnosis, checkMedicalResponse, dietOptions, checkDiet, currentDiet, dietOrderText, dietState,
  inDayHours, canRegisterDevice, krtAccesses, siteAppearances, tipStates, drainTypes, drainCharacters, drainBubbling, drainSuction, drainOutput, checkDeviceCorrection, sameSiteDevices, checkAcknowledgement, checkEducation, educationRecipients, teachBackResults,
  targetSigns, targetVitalSigns, observationTargetsValue, obstetricRows, obstetricChart, reflexMonitoring, doctorAlerts, urinePlan, suggestUrineMonitoring, urineHours, urineThreshold,
  careAssistantInterventions, repositionSides, eatenShares, fallsInStay, reportsFall, neuroMonitoring, neuroRows, checkFall, fallFindings, headStrikeAnswers, fallSummary,
} from './nursing.js';
import { ctgRecord, canAddEntry, observationCheckDue, kitchenDiet, canWrite as canWriteSpecialty, iddsiFood } from './specialties.js';
import { taskDialog, dueAssessmentActions, observationSchedule, taskWard } from './patient-case-view.js';
import { monitoringReview } from './monitoring-review-view.js';
import { canDocumentTheatre, openStatuses } from './or-icu.js';
import { closedServiceStatuses, hasFastingCheck } from './orders.js';
import { departments } from './wards.js';
import { workingRoleFor } from './navigation.js';
import { news2Alert, latestScoredVitals, lateAlertSets, sepsisScreen, alertOwnership } from './deterioration.js';
import { consultationOrigin, consultationRoute } from './consultation-coverage.js';
import { chartOrder, chartSettingsFor, currentAnticoagulants } from './medication-chart.js';
import { reportDialog } from './admin-view.js';
import { getStaffItems } from './staff.js';
import { workItemTestIds } from './lab-results.js';
import { flowsheetPanel, nearestReading, fitFlowsheetLabels, tableFocus } from './flowsheet-view.js';
import { homeMeasurements } from './home-measurements.js';
import { actionMenu, addButton, viewTabs, h, r, richText, field, select, searchableSelect, footer, errorBox, showError, value, panel, decimal, decimalText, decimalInput, useDictationSetting, icon, resultNumber } from './views.js';

let app = null;
const nursing = () => app.state.nursing || { entries: [], config: seedNursingConfig };
const ui = () => { app.state.nursingUi ||= { tab: 'plan', specialty: 'all', range: '24h', offset: 0, mode: 'graph', fluidDay: 0 }; return app.state.nursingUi; };
const user = () => app.state.currentUser;
const can = () => canNurse(user()) && !isCareAssistant(user());
// SIM16: a care assistant records observations, fluids and the basic care of careAssistantInterventions; nurses do the rest.
const canCare = () => canNurse(user());
const mayPerform = id => !isCareAssistant(user()) || careAssistantInterventions.includes(id);
// SIM16: planned neuro observations open the observations form, where GCS and pupils are recorded with the vital signs.
const performAttributes = (problemId, interventionId, at, patientId, tasks = false) => interventionId === 'neuro-obs' ? `data-vitals="now" data-vitals-unscheduled data-dose-patient="${h(patientId)}"`
  : `data-nu-perform="${h(problemId)}|${h(interventionId)}|${h(at)}"${tasks ? ` data-nu-patient="${h(patientId)}"` : ''}`;
// Plans of two days or more read in days.
const everyText = hours => hours >= 48 ? t('every {days} days', { days: hours / 24 }) : hours < 1 ? t('every {minutes} min', { minutes: hours * 60 }) : hours === 1 ? t('every hour') : t('every {hours} h', { hours });
const performedDetail = item => [item.position && t(item.position), item.eatenPercent !== undefined && t('Ate {percent} %', { percent: item.eatenPercent }), item.note].filter(Boolean).join(' · ');
const canWrite = kind => app.state.role === 'clinician' && writableTypes(user()).some(type => type.id === kind);
// The patient a dialog is about: the chart patient, or the one picked on Tasks or in intensive care.
const current = () => app.records().find(item => item.patient.id === app.state.nursingPatientId) || app.record();
const identity = (record = current()) => app.patientIdentity(record.patient);
const inChart = record => app.state.module === 'care' && ['nursing-care', 'flowsheet'].includes(app.state.careView) && record.patient.id === app.state.patientId;
const encounterOf = record => inChart(record) ? app.state.encounterId === 'all' ? null : app.state.encounterId : activeEncounter(record)?.id ?? record.encounters[0]?.id;
const entryRows = record => encounterRows(nursing().entries, inChart(record) ? app.state.encounterId : 'all');
const entriesOf = (record, kind) => encounterRows(nursing().entries, inChart(record) ? app.state.encounterId : ['problem', 'device', 'assessment'].includes(kind) ? encounterOf(record) : 'all').filter(item => item.patientId === record.patient.id && item.kind === kind);
const taskEntriesOf = (record, kind) => encounterRows(nursing().entries, activeEncounter(record)?.id ?? record.encounters[0]?.id).filter(item => item.patientId === record.patient.id && item.kind === kind);
const writable = record => !inChart(record) || record.encounters.some(item => item.id === encounterOf(record) && ['Active', 'Scheduled'].includes(item.status));
const encounterAttribute = () => inChart(current()) ? `data-encounter="${h(encounterOf(current()))}"` : '';
// Render copies keep the original patient record available to safety banners and ward tasks.
export function nursingEncounterRecord(record, encounterId = 'all') {
  const rows = { ...record, ...Object.fromEntries(['vitals', 'observations', 'notes', 'medications', 'specialties', 'events'].map(key => [key, encounterRows(record[key] || [], encounterId)])) };
  // A dialysis access belongs to the patient, not to the visit it was recorded in (X13: listed with the devices); so does a pregnancy or labour record.
  return { ...rows, specialties: (record.specialties || []).filter(item => ['dialysisAccess', 'pregnancy', 'labour'].includes(item.kind) || rows.specialties.includes(item)) };
}
const chartRecord = record => inChart(record) ? nursingEncounterRecord(record, app.state.encounterId) : record;
const handoverCarryover = (record, encounterId) => {
  const active = record.encounters.some(item => item.id === encounterId && item.status === 'Active');
  return new Set(active ? stayEncounterIds(record, encounterId).slice(1) : []);
};
const safetyRecords = (record, kind) => {
  const encounterId = encounterOf(record), carryover = handoverCarryover(record, encounterId);
  const chart = app.record();
  const source = record.patient.id === chart?.patient.id ? chart : record;
  return (source.specialties || []).filter(item => item.kind === kind && item.status === 'Active' && (!item.patientId || item.patientId === record.patient.id) &&
    (encounterRows([item], encounterId).length || carryover.has(item.encounterId)));
};
const selfHarmPlans = record => safetyRecords(record, 'safetyPlan')
  .filter(item => item.values.risks?.some(risk => ['Suicide', 'Self-harm'].includes(risk)));
function safetyPlanContext(record, linked = false) {
  const plans = selfHarmPlans(record);
  const observations = linked ? [] : safetyRecords(record, 'observation').filter(item => ['Continuous 1:1', 'Continuous visual'].includes(item.values.observationLevel));
  const source = (item, label) => linked ? `<button type="button" class="source-link" data-spc-record="${h(item.id)}">${h(t(label))}</button>` : h(t(label));
  return [...plans.map(item => {
    const lastReview = item.entries?.at(-1);
    const reviewAt = lastReview ? lastReview.nextReview : item.values.reviewAt;
    const risk = lastReview?.riskLevel || item.values.riskLevel;
    const responsible = app.state.demoUsers?.find(person => person.id === item.values.responsibleId)?.name;
    const review = linked && writable(record) && canAddEntry('safetyPlan', user()) ? ' ' + addButton('Safety review', `data-spc-entry="${h(item.id)}"`) : '';
    return `<div>${source(item, 'Safety assessment and plan')}${risk ? ` · ${h(t('Clinical risk level'))} ${r(risk)}` : ''}${reviewAt ? ` · ${h(t('Review due'))} ${app.stamp(reviewAt)}${responsible ? ` · ${h(responsible)}` : ''}` : ''}${review}</div>`;
  }), ...observations.map(item => `<div>${source(item, 'Enhanced observation')} · ${r(item.values.observationLevel)}${item.values.observationMinutes ? ` · ${h(t('Check every {minutes} min', { minutes: item.values.observationMinutes }))}` : ''}</div>`),
  // The suicide-risk care plan starts the structured risk assessment when none is active.
  linked && !safetyRecords(record, 'safetyPlan').length && writable(record) && canWriteSpecialty('safetyPlan', user()) ? `<div>${addButton('Safety assessment and plan', 'data-spc-new="safetyPlan"')}</div>` : ''].join('');
}
const live = item => item.status !== 'Entered in error';
const safetyProblem = problem => problem.status === 'Active' && (problem.diagnosisId === 'ND-SUI' ||
  problem.interventions.some(plan => ['safe-environment', 'safety-reassessment'].includes(plan.id)));

// Keep the order visible even when the last nursing slot has been completed.
function observationOrder(record, compact = false) {
  if (record.restricted || !record.encounters.some(item => item.id === encounterOf(record) && item.status === 'Active')) return '';
  const now = Date.parse(getDemoNow());
  return safetyRecords(record, 'observation').filter(item => Date.parse(item.values.start) <= now).map(item => {
    return `<div class="small"><strong>${h(t('Record observation checks separately from nursing interventions.'))}</strong>
      <div class="row wrap">${observationControls(item, compact ? 'compact' : 'full')}</div></div>`;
  }).join('');
}
function observationControls(item, mode) {
  const now = Date.parse(getDemoNow());
  const { observationLevel, observationMinutes, nurseId } = item.values;
  const source = `<button type="button" class="source-link" data-spc-record="${h(item.id)}">${h(t(mode === 'bedside' ? 'Enhanced observation' : 'Physician order for enhanced observation'))} · ${r(observationLevel)}</button>`;
  const interval = observationMinutes ? h(t('Check every {minutes} min', { minutes: observationMinutes })) : '';
  if (mode === 'compact') return source + ' ' + interval;
  const observer = app.state.demoUsers?.find(person => person.id === nurseId)?.name || nurseId || t('Unassigned');
  const last = (item.entries || []).filter(entry => live(entry) && Date.parse(entry.time) <= now)
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
  const due = observationCheckDue({ ...item, entries: last ? [last] : [] });
  const overdue = due && Date.parse(due) < now;
  const check = last ? t('Last check {time}', { time: app.stamp(last.time) }) : t('No observation checks recorded.');
  return `${source}
    <span class="small">${h(observer)}${interval ? ' · ' + interval : ''} · ${h(check)}</span>
    ${due ? `<span class="badge ${overdue ? 'red' : 'neutral'}">${h(t(overdue ? 'Observation check overdue' : 'Next check'))} · ${app.stamp(due)}</span>` : ''}
    ${canAddEntry(item.kind, user()) ? addButton('Observation check', `data-spc-entry="${h(item.id)}"`) : ''}`;
}
const newestFirst = () => (app.state.settings?.timelineDirection || 'newest') === 'newest';
const dayStart = () => app.state.settings?.fluidBalanceDayStart || defaultSettings.fluidBalanceDayStart;
const ml = value => t('{volume} mL', { volume: decimalText(value) });
const signed = value => (value > 0 ? '+' : '') + decimalText(value);
const button = (label, data, primary = false) => `<button class="${primary ? 'primary-button' : 'secondary-button'}" ${data}>${['Change plan', 'Correct'].includes(label) ? icon('edit') : ''}${h(t(label))}</button>`;
// Translates a compiled summary line; times are formatted and catalogue words translated.
// "Continuous" is also an infusion frequency, translated as an infusion; for observations it means continuous monitoring.
const deviceText = (device, text) => demoDevice(device) ? recordText(text) : text;
const frequencyLabel = item => t(item === 'Continuous' ? 'Continuous monitoring' : item);
function lineText(line) {
  // SIM14 4I4: `values` is an observation summary already in the reader's language (translating it again turned BP into HS).
  const format = (key, entry) => {
    if (['time', 'fromTime', 'toTime', 'nextTime'].includes(key)) return app.stamp(entry);
    if (key === 'date') return app.date(entry + 'T12:00:00Z', { year: 'numeric' });
    if (key === 'due' && line.reminders) return line.reminders.map(label => ' · ' + t(label)).join('');
    if (['values', 'topic', 'name', 'details'].includes(key) || (line.authored && ['site', 'author', 'text'].includes(key))) return entry;
    return typeof entry === 'string' ? recordText(entry) : typeof entry === 'number' ? decimalText(entry) : entry;
  };
  const params = Object.fromEntries(Object.entries(line.params || {}).map(([key, entry]) => [key, format(key, entry)]));
  const text = t(line.text, params);
  if (line.report) {
    const { cdiff, reviewedBy, reviewedAt } = line.report;
    const values = cdiffTests.filter(([id]) => cdiff?.[id]).map(([id, label]) => t(label) + ' ' + t(cdiff[id]));
    const review = reviewedAt ? t('Reviewed {time} · {name}', { time: app.stamp(reviewedAt), name: reviewedBy || '' })
      : t('No review recorded for this version');
    return [text, ...values, review].join(' · ');
  }
  if (!line.bag) return text;
  const { dose, frequency, additives, emptyAt, instructions } = line.bag;
  return [text, recordText(frequency), [recordText(dose), ...additives.map(app.additiveText)].join(' + '),
    emptyAt && t('Bag empty at {time} (calculated)', { time: app.stamp(emptyAt) }), instructions].filter(Boolean).join(' · ');
}

function slotDisclosure(summary, body, action = '') {
  return `<div class="nu-slot-group"><details class="nu-details"><summary>${icon('chevronDown')}${summary}</summary>${body}</details>${action}</div>`;
}

const slotTime = at => tallinnDate(at) === tallinnDate(getDemoNow()) ? app.time(at) : app.stamp(at);

function interventionSlotGroup(slots, renderSlot, { label = '', action = '', nextAfterWindow } = {}) {
  const chips = `<div class="task-chips">${slots.map(renderSlot).join('')}</div>`;
  if (slots.length <= 3) return chips + action;
  const { overdue, next } = interventionSlotSummary(slots, getDemoNow());
  const range = overdue.length === 1 ? slotTime(overdue[0].at) : overdue.length ? `${slotTime(overdue[0].at)}–${slotTime(overdue.at(-1).at)}` : '';
  const status = [
    overdue.length ? `<span class="badge amber">${h(t('{count} overdue', { count: overdue.length }))}</span> <span>${range}</span>` : '',
    next || nextAfterWindow ? h(t('Next due {time}', { time: slotTime((next || nextAfterWindow).at) })) : '',
    can() ? openCareHandoffs(overdue) : '',
    slots.every(slot => slot.done) ? h(t('{count} completed', { count: slots.length })) : '',
  ].filter(Boolean).join(' · ');
  return slotDisclosure(`${label ? `<strong>${h(label)}</strong> · ` : ''}${status}`, chips, action);
}

const handoffRecipient = task => (app.state.demoUsers || []).find(person => person.id === task.assignedTo)?.name || task.assignedTo;

function openCareHandoffs(slots) {
  if (!slots.length) return '';
  const { problemId, interventionId } = slots[0];
  const times = new Set(slots.map(slot => slot.at));
  const pending = (app.state.tasks || []).filter(task => task.status === 'open' && task.source?.problemId === problemId
    && task.source.interventionId === interventionId && times.has(task.source.at));
  if (!pending.length) return '';
  const names = [...new Set(pending.map(handoffRecipient))];
  return `<span class="small">${h(t('Handed over'))} · ${h(names.slice(0, 2).join(', '))}${names.length > 2 ? ` +${names.length - 2}` : ''} (${pending.length})</span>`;
}

function careHandoff(problemId, interventionId, at) {
  const task = (app.state.tasks || []).find(item => item.source?.problemId === problemId && item.source.interventionId === interventionId && item.source.at === at);
  return task ? `<span class="small">${h(t('Handed over'))} · ${h(handoffRecipient(task))} · ${h(t(task.status === 'open' ? 'Open' : 'Done'))}</span>`
    : `<button class="text-button" data-nu-care-handover="${h(problemId)}|${h(interventionId)}|${h(at)}">${h(t('Hand over overdue care'))}</button>`;
}

// The ward sees the same preparation entry as the performing team. Study
// orders have no operation case, so their confirmation belongs to the order.
function preparations(record, tasks = false) {
  if (record.restricted || app.state.role !== 'clinician' || !canDocumentTheatre(user())) return [];
  const encounter = tasks ? activeEncounter(record)?.id : app.state.encounterId;
  if (!encounter) return [];
  const mine = rows => encounterRows(rows || [], encounter).filter(item => item.patientId === record.patient.id);
  const cases = mine(app.state.orIcu?.operations).filter(op => openStatuses.includes(op.status) || op.status === 'In progress');
  const studies = mine(app.state.serviceOrders).filter(order => hasFastingCheck(order) && !closedServiceStatuses.includes(order.status));
  const rows = [
    ...cases.map(op => ({ op, at: op.start, day: op.start ? tallinnDate(op.start) : op.desiredDate, fasting: op.preparation.fasting || (op.assessment?.lastSolids && { at: op.assessment.lastSolids }) })),
    ...studies.map(op => ({ op, study: true, at: op.plannedAt, day: op.plannedAt && tallinnDate(op.plannedAt), fasting: op.fasting })),
  ];
  const today = tallinnDate(getDemoNow());
  return (tasks ? rows.filter(row => row.day && row.day <= today) : rows)
    .sort((a, b) => (a.at || a.day || 'z').localeCompare(b.at || b.day || 'z'));
}
function preparationList(rows, tasks = false) {
  if (!rows.length) return '';
  const items = rows.map(({ op, study, at, day, fasting }) => {
    const when = at ? app.stamp(at) : day ? app.date(day + 'T12:00:00Z') : h(t('Without a time'));
    const status = !fasting ? 'Fasting not recorded' : fasting.na ? 'Not applicable' : 'Fasting documented';
    const time = fasting?.time || fasting?.at;
    const details = [h(fasting?.by || ''), time && app.stamp(time)].filter(Boolean).join(' · ');
    const action = study ? fasting ? 'Undo fasting confirmation' : 'Confirm fasting' : 'Preparation';
    const attrs = study ? `data-nu-fasting="${h(op.id)}" data-nu-patient="${h(op.patientId)}"`
      : `data-or-case="${h(op.id)}" data-or-tab-open="prep"`;
    return `<li><div><strong>${r(op.label)}</strong><span class="small muted">${when}</span></div>
      <div><span class="badge ${!fasting ? 'amber' : fasting.na ? 'neutral' : 'teal'}">${h(t(status))}</span>${details ? `<span class="small muted">${details}</span>` : ''}</div>
      <button class="text-button" ${attrs}>${h(t(action))}<span class="sr-only"> · ${r(op.label)}</span></button></li>`;
  }).join('');
  const list = `<ul class="nursing-preparations">${items}</ul>`;
  return tasks ? `<section class="task-section"><h3>${h(t('Procedure preparation'))}</h3>${list}</section>`
    : panel('Procedure preparation', list);
}

// ---- Nursing care view ----
export function renderNursingCare(pending = '') {
  const record = chartRecord(app.record());
  const tabs = [['plan', 'Care plan', 'clipboard'], ['devices', 'Lines and devices', 'monitor'], ['fluids', 'Fluid balance', 'chart'], ['handover', 'Handover', 'send']];
  const view = ui();
  const body = pending || (view.tab === 'devices' ? devicesTab(record) : view.tab === 'fluids' ? fluidsTab(record) : view.tab === 'handover' ? handoverTab(app.record()) : planTab(record));
  return `<div class="stack nursing-workspace">${viewTabs('nu-tab', tabs, view.tab, 'Nursing care views')}${app.state.encounterId === 'all' ? `<p class="small muted">${h(t('Select an encounter before recording nursing care.'))}</p>` : ''}${view.tab === 'plan' ? preparationList(preparations(record)) : ''}${body}</div>`;
}

function assessmentDetails(assessment, fields = assessmentItems) {
  return `<dl class="nu-answers">${fields.map(item => {
    const label = item.options.find(([id]) => id === assessment.answers[item.id])?.[1];
    return `<div><dt>${h(t(item.label))}</dt><dd${label ? '' : ' class="muted"'}>${h(t(label || 'Not assessed'))}</dd></div>`;
  }).join('')}</dl>`;
}

// Observation continues through an ED admission. Only surface the live assignment in the active stay.
function bedsideSafety(record, flowsheet = false) {
  const encounter = record.encounters.find(item => item.id === encounterOf(record));
  if (app.state.role !== 'clinician' || encounter?.status !== 'Active' || !['Emergency', 'Inpatient'].includes(encounter.type)) return '';
  const patient = record.patient;
  const active = safetyRecords(record, 'observation');
  const controls = active.map(item => observationControls(item, 'bedside'));
  // The flowsheet shows only the running checks; starting an order sits under More.
  if (flowsheet) return controls.length ? `<div class="row wrap nu-bedside-safety">${controls.join('')}</div>` : '';
  if (!active.length && canWriteSpecialty('observation', user())) controls.push(addButton('Enhanced observation', 'data-spc-new="observation"'));
  if (allows(user(), 'editPatient') && fieldAccessLevel(user(), 'belongings') === 'write') {
    const stored = (patient.belongings || []).filter(item => item.status === 'Stored').length;
    controls.push(`<button class="secondary-button" data-edit-detail="belongings">${icon('edit')}${h(stored ? t('Belongings stored: {count}', { count: stored }) : t('Belongings'))}</button>`);
  }
  return controls.length ? `<div class="row wrap nu-bedside-safety">${controls.join('')}</div>` : '';
}

function planTab(record) {
  const bedside = bedsideSafety(record);
  const assessments = nursingAssessments(record, entriesOf(record, 'assessment'));
  const assessment = assessments[0];
  const renderAssessment = item => {
    const source = `${app.stamp(item.time)} · ${h(item.by)}`;
    const link = item.noteId ? `<button class="source-link" data-note="${h(item.noteId)}">${source}</button>` : source;
    const details = Object.entries(item.details || {}).filter(([, text]) => text)
      .map(([label, text]) => `<div class="small"><strong>${h(t(label))}</strong>${richText(text)}</div>`).join('');
    return `<p class="small muted">${link}</p>${Object.keys(item.answers).length ? assessmentDetails(item) : ''}${details}${item.note ? `<p class="small">${h(item.note)}</p>` : ''}`;
  };
  const answers = assessment ? renderAssessment(assessment) + (assessments.length > 1 ? `<details class="nu-details"><summary>${icon('chevronDown')}${h(t('Earlier assessments'))}</summary>${assessments.slice(1).map(renderAssessment).join('')}</details>` : '') : `<p class="small muted">${h(t('No nursing assessment recorded.'))}</p>`;
  // Risk scores nurses use with the assessment, opened in the shared score dialog (patient-case-view.js).
  const latestScore = id => (record.scores || []).filter(item => item.scoreId === id && item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
  const riskScores = app.state.role === 'clinician' ? `<ul class="nu-scores">${[['braden', 'Braden'], ['morse', 'Morse'], ['fourat', '4AT'], ['nrs2002', 'NRS-2002'], ['guss', 'GUSS']].map(([id, label]) => { const last = latestScore(id); return `<li>${isCareAssistant(user()) ? `<strong>${h(label)}</strong>` : `<button class="secondary-button" data-pc-score="${id}">${h(label)}</button>`} ${last ? `<span class="small">${r(last.display)}${last.band ? ` · ${r(last.band)}` : ''} · ${app.stamp(last.at)}</span>` : `<span class="small muted">${h(t('Not assessed'))}</span>`}</li>`; }).join('')}</ul>${isCareAssistant(user()) ? '' : `<button class="text-button" data-pc-scores>${h(t('All scores'))}</button>`}` : '';
  const encounterId = encounterOf(record);
  const sharedNotes = (record.notes || []).filter(note => mayCompileNote(note) && note.status !== 'Voided');
  const medicalNotes = sharedNotes.filter(note => ['medical-history', 'admission', 'emergency', 'clinical'].includes(note.kind || 'clinical') && !note.addendumTo)
    .toSorted((a, b) => Date.parse(b.eventTime || b.time) - Date.parse(a.eventTime || a.time));
  const historyNote = medicalNotes.find(note => note.kind === 'medical-history') || medicalNotes.find(note => note.kind === 'admission') || medicalNotes.at(-1);
  const medical = `<dl class="source-details"><dt>${h(t('Reason for visit'))}</dt><dd>${r(record.encounters.find(item => item.id === encounterId)?.reason || (encounterId === 'current' ? record.patient.admissionReason : '') || '–')}</dd><dt>${h(t('Conditions'))}</dt><dd>${record.patient.conditions.map(r).join(', ')}</dd><dt>${h(t('Allergies'))}</dt><dd>${record.patient.allergies.map(r).join(', ')}</dd></dl>${historyNote ? `<p class="small"><button class="source-link" data-note="${h(historyNote.id)}">${r(historyNote.title)}</button> · ${app.stamp(historyNote.eventTime || historyNote.time)} · ${historyNote.version ? h(historyNote.author) : r(historyNote.author)}</p><p class="small nursing-excerpt">${h(plainText(historyNote.version ? historyNote.body : recordText(historyNote.body)).slice(0, 400))}</p>` : `<p class="small muted">${h(t('No doctor’s note in this encounter.'))}</p>`}`;
  const problems = entriesOf(record, 'problem').toSorted((a, b) => (a.status === 'Active' ? 0 : 1) - (b.status === 'Active' ? 0 : 1) || Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const today = tallinnDate(getDemoNow()), dayFrom = balanceDay('00:00').from, dayTo = balanceDay('00:00').to;
  const problemCard = problem => {
    const slots = interventionSlots(problem, nursing().entries, dayFrom, dayTo, record.vitals, { includeOverdue: true });
    const interventions = problem.interventions.map(planned => {
      const eligible = writable(record) && problem.status === 'Active';
      const mayRecord = eligible && canPlanCare(user(), problem.diagnosisId) && mayPerform(planned.id);
      const recordSlot = slot => {
        const overdue = Date.parse(slot.at) < Date.parse(getDemoNow());
        const status = slot.done ? ['given', 'Done'] : overdue ? ['missed', 'Overdue'] : ['record', 'Due'];
        return `<button class="dose-chip ${status[0]}" ${(!planned.dueAt || !slot.done) && mayRecord ? performAttributes(problem.id, planned.id, slot.at, record.patient.id) : 'disabled'}>${slotTime(slot.at)} · ${h(t(status[1]))}</button>${!slot.done && overdue && eligible && can() ? careHandoff(problem.id, planned.id, slot.at) : ''}`;
      };
      const action = !planned.dueAt && mayRecord ? button(planned.id === 'neuro-obs' ? 'Record observations' : 'Record intervention now', performAttributes(problem.id, planned.id, getDemoNow(), record.patient.id)) : '';
      const group = slots.filter(slot => slot.interventionId === planned.id);
      const nextAfterWindow = group.length > 3 ? nextInterventionSlot(problem, planned.id, nursing().entries, getDemoNow(), record.vitals) : null;
      return `<li><strong>${h(t(interventionById(planned.id).label))}</strong> · ${planned.dueAt ? h(t('Once at {time}', { time: app.stamp(planned.dueAt) })) : h(everyText(planned.everyHours))}
        ${interventionSlotGroup(group, recordSlot, { action, nextAfterWindow })}</li>`;
    }).join('');
    const evaluations = problem.evaluations.map(item => `<li class="small">${app.stamp(item.time)} · ${h(t(item.rating))}${item.note ? ` · ${h(item.note)}` : ''} · ${h(item.by)}</li>`).join('');
    // SIM12 3S3: say why the time slots cannot be pressed.
    const locked = problem.status !== 'Active' ? 'This problem is resolved; no more interventions are recorded.' : !canPlanCare(user(), problem.diagnosisId) ? 'Nurses record these interventions; physiotherapists record the mobility plan.' : '';
    const changed = problem.planChanges?.at(-1);
    return `<article class="nursing-problem"><div class="spread wrap"><h3>${h(t(diagnosisById(problem.diagnosisId).label))} <span class="badge ${problem.status === 'Active' ? 'teal' : 'neutral'}">${h(t(problem.status))}</span></h3><div class="row wrap">${problem.status === 'Active' && canPlanCare(user(), problem.diagnosisId) && !isCareAssistant(user()) && writable(record) ? button('Change plan', `data-nu-plan="${h(problem.id)}"`) : ''}${problem.status === 'Active' && writable(record) && can() ? button('Evaluate', `data-nu-evaluate="${h(problem.id)}"`) : ''}</div></div>
      ${problem.diagnosisId === 'ND-SUI' && problem.status === 'Active' ? safetyPlanContext(record, true) : ''}
      ${safetyProblem(problem) ? observationOrder(record, Boolean(bedside)) : ''}
      ${changed ? `<p class="small muted">${h(t('Plan changed by {name} · {time}', { name: changed.by, time: app.stamp(changed.time) }))}</p>` : ''}${locked && slots.length ? `<p class="small muted">${h(t(locked))}</p>` : ''}
      ${problem.approvedAt ? `<p class="small muted">${h(t('Approved by {name} · {time}', { name: problem.approvedBy, time: app.stamp(problem.approvedAt) }))}</p>` : ''}
      ${problem.goal ? `<p class="small">${h(t('Goal'))}: ${h(problem.goal)}</p>` : ''}<p class="small">${h(t('Expected outcomes'))}: ${problem.outcomes.map(id => h(t(outcomeById(id).label))).join('; ')}</p><ul class="nursing-list">${interventions}</ul>${evaluations ? `<ul class="nursing-list">${evaluations}</ul>` : ''}</article>`;
  };
  const view = ui();
  // SIM12 2N14: an escalation (e.g. after a fall) can be recorded without a NEWS2 alert; it is tied to the latest observation set.
  const lastVitals = (record.vitals || []).filter(item => item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  const performed = entriesOf(record, 'intervention').map(item => ({ time: item.time, specialty: interventionById(item.interventionId).specialty, label: t(interventionById(item.interventionId).label), detail: performedDetail(item), by: item.by, entry: item }));
  const nursingKinds = ['nursing', 'nursing-history', 'care-plan'];
  const notes = sharedNotes.filter(note => nursingKinds.includes(note.kind)).map(note => ({
    time: note.eventTime || note.time, specialty: 'General nursing', label: t(documentationType(note.kind).label),
    body: noteNarrative(note), by: note.version ? note.author : recordText(note.author), note,
  }));

  const drafts = (record.notes || []).filter(note => nursingKinds.includes(note.kind) && note.status === 'Draft' && note.canEdit && note.authorId === user().id)
    .map(note => `<button class="text-button" data-edit-note="${h(note.id)}">${icon('edit')}${h(t('Draft'))} · ${h(t(documentationType(note.kind).label))} · ${app.stamp(note.time)}</button>`).join('');
  const historyAction = writable(record) && canWrite('nursing-history') ? addButton('New nursing history', 'data-new-note="nursing-history"') : '';
  const noteAction = writable(record) && canWrite('nursing') ? addButton('Nursing note', 'data-new-note="nursing"') : '';
  const escalations = entriesOf(record, 'escalation').map(item => ({ time: item.calledAt, specialty: 'General nursing', label: t('Deterioration escalated'), detail: [item.called, item.response, item.frequency && frequencyLabel(item.frequency), item.actions, ...(item.responses || []).map(responseText)].filter(Boolean).join(' · '), by: item.by, entry: item }));
  const education = entriesOf(record, 'education').map(item => ({ time: item.time, specialty: 'General nursing', label: t('Patient education'), detail: [item.topic, t(item.recipient), t(item.teachBack), item.note].filter(Boolean).join(' · '), by: item.by, entry: item }));
  // SIM16 decision 4: a fall event, with its follow-ups (incident report, Notify doctor, care plan) next to it.
  const falls = entriesOf(record, 'fall').map(item => ({ time: item.time, specialty: 'General nursing', label: t('Fall'), detail: fallText(record, item), by: item.by, entry: item, actions: fallActions(record, item) }));
  const chronology = [...performed, ...notes, ...escalations, ...education, ...falls].filter(item => view.specialty === 'all' || item.specialty === view.specialty).toSorted((a, b) => (newestFirst() ? -1 : 1) * (Date.parse(a.time) - Date.parse(b.time)));
  // Same entry layout as the doctors' documentation list: date, title, author, then the text in full.
  const recordList = chronology.map(item => {
    const error = item.entry && !live(item.entry);
    const head = `<time datetime="${h(item.time)}"><span>${app.date(item.time, { year: 'numeric' })}</span><small>${app.time(item.time)}</small></time><span class="document-summary"><strong>${h(item.label)}</strong>${error ? `<span class="badge neutral">${h(t('Entered in error'))}</span>` : ''}</span><span class="document-author"><span>${h(item.by)}</span><small>${h(t(item.specialty))}</small></span>`;
    return `<article class="document-entry${error ? ' nursing-error' : ''}">${item.note ? `<button class="document-row" data-note="${h(item.note.id)}">${head}</button>` : `<div class="document-row">${head}</div>`}${item.body || item.detail ? `<div class="document-body">${item.body || h(item.detail)}</div>` : ''}${item.entry && live(item.entry) && writable(record) && can() ? `<div class="document-actions row wrap">${item.actions || ''}<button class="text-button" data-nu-error="${h(item.entry.id)}">${h(t('Entered in error'))}</button></div>` : ''}</article>`;
  }).join('');
  return `${monitoringReview(record, app)}${bedside}${dueAssessmentActions(record)}${drafts ? `<div class="nu-note-actions row wrap">${drafts}</div>` : ''}<div class="workspace-grid"><div class="stack">
    <div class="nursing-pair">${panel('Nursing history', answers, historyAction)}<div class="stack">${panel('Medical history', medical)}${riskScores ? panel('Risk scores', riskScores) : ''}</div></div>
    ${panel('Care plan', problems.map(problemCard).join('') || `<p class="small muted">${h(t('No nursing diagnoses on the care plan.'))}</p>`, can() && writable(record) ? addButton('Add nursing diagnosis', 'data-nu-problem') : canPlanCare(user(), mobilityDiagnosis) && !isCareAssistant(user()) && writable(record) ? addButton('Add mobility plan', `data-nu-problem="${mobilityDiagnosis}"`) : '')}
    ${panel('Nursing record', recordList ? `<div class="document-list">${recordList}</div>` : `<p class="empty">${h(t('No nursing entries.'))}</p>`, `${noteAction}${can() && writable(record) ? button('Record fall', 'data-nu-fall') : ''}${can() && writable(record) ? button('Record patient education', 'data-nu-education') : ''}${can() && writable(record) && lastVitals ? button('Record escalation', `data-nu-escalate="${h(lastVitals.id)}"`) : ''}${writable(record) ? addButton('Report incident', 'data-adm-incident-new="chart"') : ''}${myIncidentReportsButton(record, app.state)}<label class="field compact">${h(t('Specialty'))}${select('nu-specialty', 'Specialty', [['all', h(t('All specialties'))], ...nursingSpecialties.map(item => [item, h(t(item))])], view.specialty)}</label>`)}
    </div><aside class="context-rail">${observationSchedule(record, { editable: can() && writable(record), user: user(), stamp: app.stamp })}${urineControl(record)}${dietPanel(record)}${woundPanel(record)}${can() && encounterOf(record) ? panel('Nursing discharge summary', `<div class="row wrap">${canWrite('nursing') ? button('Compile', 'data-nu-summary="discharge"') : ''}${button('Preview, print or send', 'data-nu-send-discharge')}</div>`) : ''}</aside></div>`;
}

// The diet instruction (latest applies) on the care plan; it is also listed in the handover.
// SIM16: the active diet order (what the kitchen gets, with the IDDSI levels) comes first and opens its record.
// SIM16 1d/3a: the newer of the two applies (dietState); an ended nil by mouth or a diet order the kitchen still gets is said plainly.
function dietPanel(record) {
  const state = dietState(record, entryRows(record)), diet = state.instruction, order = dietOrderText(record), orderId = order && kitchenDiet(record).orderId;
  const ended = state.orderNewer && diet?.diet === 'Nil by mouth', overridden = order && !state.orderNewer && state.nilByMouth;
  const stopped = diet?.diet === 'Nil by mouth' && (record.specialties || []).find(item => item.kind === 'dietOrder' && item.stoppedByNursingId === diet.id);
  const stoppedHtml = stopped ? `<p class="small muted">${h(t('Diet order stopped by nil by mouth ({time}, {name}): {reason}', { time: app.stamp(stopped.statusAt || stopped.stopsAt), name: stopped.statusBy, reason: stopped.statusReason }))}</p>` : '';
  // SIM16: nil by mouth from a later time is shown as next, with the time the kitchen stops the diet order.
  const next = state.upcoming, pending = next && (record.specialties || []).find(item => item.kind === 'dietOrder' && item.status === 'Active' && item.stoppedByNursingId === next.id);
  const reinstated = (record.specialties || []).find(item => item.id === orderId && item.reinstatedVersion === item.version);
  const line = item => `<strong>${h(t(item.diet))}</strong> · ${h(t('from {time}', { time: app.stamp(item.from) }))}${item.fluidLimitMl ? ` · <strong>${h(t('Fluid restriction {ml} mL/24 h', { ml: item.fluidLimitMl }))}</strong>` : ''}${item.note ? ` · ${h(item.note)}` : ''}`;
  const nextHtml = next ? `<p>${h(t('Next diet instruction'))}: ${line(next)}</p><p class="small muted">${h(next.by)} · ${app.stamp(next.recordedAt)}</p>${pending ? `<p class="small feedback warning" role="note">${h(t('The kitchen gets the diet order until nil by mouth starts ({time}): {reason}', { time: app.stamp(pending.stopsAt), reason: pending.statusReason }))}</p>` : ''}` : '';
  const reinstatedHtml = reinstated ? `<p class="small muted">${h(t('Diet order reinstated: nil by mouth entered in error ({time}, {name})', { time: app.stamp(reinstated.reinstatedAt), name: reinstated.reinstatedBy }))}</p>` : '';
  const orderHtml = order ? `<p><button type="button" class="source-link" data-spc-record="${h(orderId)}">${h(t('Diet order'))}</button>: <strong>${h(recordText(order))}</strong></p>${reinstatedHtml}${overridden ? `<p class="small feedback warning" role="note">${h(t('Nil by mouth applies. The kitchen still gets this diet order until it is stopped.'))}</p>` : ''}` : '';
  const orderAction = !order && writable(record) && canWriteSpecialty('dietOrder', user()) ? addButton('Diet order', 'data-spc-new="dietOrder"') : '';
  const actions = `${orderAction}${can() && writable(record) ? button('Set diet', 'data-nu-diet') : ''}`;
  if (ended) return panel('Diet', `${orderHtml}<p class="small muted">${h(t('Nil by mouth ({time}, {name}) ended by the diet order.', { time: app.stamp(diet.recordedAt), name: diet.by }))}</p>${nextHtml}`, actions);
  return panel('Diet', orderHtml + (diet ? `<p>${line(diet)}</p><p class="small muted">${h(diet.by)} · ${app.stamp(diet.recordedAt)}</p>${stoppedHtml}` : order || next ? '' : `<p class="small muted">${h(t('No diet instruction recorded.'))}</p>`) + nextHtml, actions);
}
// SIM16 3b: wounds and pressure injuries are body diagram markers with measurements; nurses look for them in Nursing care.
function woundPanel(record) {
  if (app.state.role !== 'clinician') return '';
  const wounds = (record.bodyMarks || []).filter(item => item.status === 'Active' && ['Wound', 'Pressure ulcer'].includes(item.kind)).map(item => {
    const last = (item.measurements || []).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
    return `<li><strong>${r(item.kind)}</strong> · ${r(item.region)}${last ? ` · ${decimalText(last.lengthCm)} × ${decimalText(last.widthCm)} × ${decimalText(last.depthCm)} cm${[last.category, last.woundBed, last.exudate].filter(Boolean).map(value => ' · ' + r(value)).join('')} · ${app.stamp(last.time)}` : ''}</li>`;
  }).join('');
  return panel('Wounds and skin', wounds ? `<ul class="nursing-list">${wounds}</ul>` : `<p class="small muted">${h(t('No wounds or pressure injuries on the body diagram.'))}</p>`, record.patient.id === app.state.patientId ? button('Body diagram', 'data-pc-body') : '');
}
// SIM17: a drain's last charted values and its output (24 hours to now, or to removal, and since insertion).
const drainLines = device => {
  if (!drainTypes.includes(device.typeId)) return [];
  const last = (device.checks || []).filter(item => ['outputMl', 'character', 'swinging', 'bubbling', 'suction'].some(key => item[key] !== undefined)).at(-1);
  const values = last && [last.swinging === undefined ? '' : t(last.swinging ? 'Swinging' : 'Not swinging'), last.bubbling ? t('Bubbling: {value}', { value: t(last.bubbling) }) : '', last.suction ? t(last.suction) : '', last.outputMl === undefined ? '' : `${last.outputMl} mL`, last.character ? t(last.character) : ''].filter(Boolean).join(', ');
  const output = drainOutput(device, nursing().entries, device.removedAt || getDemoNow());
  return [values && t('Drain {time}: {values}', { time: app.stamp(last.time), values }), t('Drain output: {day} mL in 24 h, {total} mL since insertion', output)];
};
const responseText = item => t('Reviewed by {reviewer} at {time}: {plan}', { reviewer: item.reviewer, time: app.stamp(item.time), plan: item.plan });

function devicesTab(record) {
  const devices = entriesOf(record, 'device').toSorted((a, b) => Date.parse(b.insertedAt) - Date.parse(a.insertedAt));
  const row = device => {
    const status = deviceStatus(device), type = status.type;
    const reminders = status.reminders.map(item => `<span class="badge ${item.due ? 'red' : 'neutral'}">${h(t(item.label))} · ${app.stamp(item.at)}${item.due ? ` · ${h(t('Overdue'))}` : ''}</span>`).join(' ');
    const lastCheck = device.checks?.filter(item => item.appearance).at(-1), noted = device.checks?.filter(item => item.note).at(-1);
    const sameSite = !device.removedAt && sameSiteDevices(devices, device.site).length > 1 ? ` <span class="badge red">${h(t('Another device is registered at this site'))}</span>` : '';
    const details = [device.insertedElsewhere && t('Inserted elsewhere'), device.checklistNotDocumented && t('Not documented: {steps}', { steps: device.checklistNotDocumented.map(step => t(step)).join(', ') }), lastCheck && t('Site {time}: {appearance}', { time: app.stamp(lastCheck.time), appearance: t(lastCheck.appearance) }), noted && t('Check note {time}, {name}: {note}', { time: app.stamp(noted.time), name: noted.by, note: noted.note }), ...drainLines(device),
      ...(device.corrections || []).map(item => t('Corrected by {name} at {time} (was {before}): {reason}', { name: item.by, time: app.stamp(item.time), before: [t(deviceType(item.before.typeId)?.label || item.before.typeId), item.before.site, item.before.size, item.before.insertedAt && item.before.insertedAt !== device.insertedAt ? app.stamp(item.before.insertedAt) : ''].filter(Boolean).join(', '), reason: item.reason }))].filter(Boolean).map(text => `<br><span class="small muted">${h(text)}</span>`).join('');
    const removal = device.removedAt ? [device.removalTip && t(device.removalTip), device.removalSite && t('Site: {appearance}', { appearance: t(device.removalSite) }), device.tipCulture && t('Tip sent for culture'), device.removalNote].filter(Boolean).map(h).join(' · ') : '';
    const planned = app.state.tasks?.find(task => task.status === 'open' && task.source?.deviceId === device.id);
    return `<tr><td><strong>${h(t(type.label))}</strong>${sameSite}<br><span class="small">${h(deviceText(device, device.site))}${device.size ? ` · ${h(deviceText(device, device.size))}` : ''}${device.lengthCm ? ` · ${h(t('{cm} cm at the nose', { cm: decimalText(device.lengthCm) }))}` : ''}${device.ph ? ` · pH ${h(decimalText(device.ph))}` : ''} · ${h(t('check every {hours} h', { hours: device.checkHours || type.checkHours }))}${device.checklistNotApplicable ? ` · ${h(t('Not applicable: {steps}', { steps: device.checklistNotApplicable.map(step => t(step)).join(', ') }))}` : ''}</span>${details}${planned ? `<br><span class="small">${h(planned.body ? t('Removal planned {time}: {details}', { time: app.stamp(planned.dueAt), details: planned.body }) : t('Removal planned {time}', { time: app.stamp(planned.dueAt) }))}</span>` : ''}</td><td>${device.insertedTimeUnknown ? `${app.date(device.insertedAt, { year: 'numeric' })} · ${h(t('time not known'))}` : app.stamp(device.insertedAt)}<br><span class="small muted">${h(device.insertedElsewhere ? t('Registered by {name}', { name: device.by }) : device.by)}</span></td><td>${h(t('{days} days', { days: decimalText(Math.round(status.days * 10) / 10) }))}${status.changeHours ? `<br><span class="small muted">${h(t('max {days} days', { days: decimalText(Math.round(status.changeHours / 24 * 10) / 10) }))}</span>` : ''}</td>
      <td>${device.removedAt ? `${h(t('Removed'))} ${app.stamp(device.removedAt)} · ${h(t(device.removalReason))}${removal ? `<br><span class="small">${removal}</span>` : ''}` : reminders}</td><td>${!device.removedAt && can() && writable(record) ? `<div class="row wrap">
        ${button('Check', `data-nu-check="${h(device.id)}"`)}
        ${button('Remove', `data-nu-remove="${h(device.id)}"`)}
        ${actionMenu(button('Correct', `data-nu-correct="${h(device.id)}"`) + (planned ? '' : button('Plan removal', `data-nu-plan-removal="${h(device.id)}"`)))}</div>` : ''}</td></tr>`;
  };
  // X13: dialysis accesses of the KRT record, read-only here; checks need the catheter registered as a device.
  const accesses = krtAccesses(record, devices), accessDay = access => app.date(access.values.created + 'T12:00:00Z', { year: 'numeric' });
  const accessRow = access => `<tr><td><strong>${h(t(access.values.type))}</strong><br><span class="small">${h(access.values.site || '–')}</span><br><span class="small muted">${h(t('From the dialysis access record (nephrology)'))}</span></td><td>${accessDay(access)}<br><span class="small muted">${h(access.author || '')}</span></td><td>${h(t('{days} days', { days: Math.max(0, Math.floor((Date.parse(getDemoNow()) - Date.parse(access.values.created + 'T00:00:00Z')) / 864e5)) }))}</td><td></td><td></td></tr>`;
  const deviceTable = rows => `<div class="table-scroll nu-devices"><table><thead><tr>${['Line or device', 'Inserted', 'In place', 'Reminders', ''].map(label => `<th>${label ? h(t(label)) : ''}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  const active = devices.filter(item => !item.removedAt).map(row).join('') + accesses.map(accessRow).join('');
  const removed = devices.filter(item => item.removedAt);
  const table = (active ? deviceTable(active) : `<p class="small muted">${h(t('No devices in place.'))}</p>`) +
    (removed.length ? `<details class="nu-details"><summary>${icon('chevronDown')}${h(t('Removed devices'))} (${removed.length})</summary>${deviceTable(removed.map(row).join(''))}</details>` : '');
  const from = new Date(Date.parse(getDemoNow()) - 30 * 24 * 3600000).toISOString();
  const usage = deviceUse(app.records(), nursing().entries, from, getDemoNow());
  const types = deviceTypes.filter(type => usage.some(item => item.devices[type.id]));
  const usageTable = `<div class="table-scroll"><table><thead><tr><th>${h(t('Ward'))}</th><th>${h(t('Patient-days'))}</th>${types.map(type => `<th>${h(t(type.label))}</th>`).join('')}</tr></thead><tbody>${usage.map(item => `<tr><td>${r(item.ward)}</td><td>${item.patientDays}</td>${types.map(type => `<td>${item.devices[type.id] ? `${item.devices[type.id].days} · ${item.devices[type.id].per1000 == null ? '–' : decimalText(item.devices[type.id].per1000)}‰` : '–'}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="small muted">${h(t('Device-days and device-days per 1,000 patient-days, last 30 days.'))}</p>`;
  return `<div class="stack">${panel('Lines and devices', table, canRegisterDevice(user()) && writable(record) ? addButton('Register device', 'data-nu-device') : '')}<details class="panel panel-body nu-details"><summary>${icon('chevronDown')}${h(t('Device use by ward'))}</summary>${usageTable}</details></div>`;
}

// Hourly running balance as a line, net per hour as bars, on one time axis.
function balanceChart(rows) {
  if (!rows.some(item => item.intake || item.output)) return '';
  const values = rows.flatMap(item => [item.running, item.net]), top = Math.max(100, ...values.map(Math.abs));
  const x = index => rows.length === 1 ? 500 : 10 + index / (rows.length - 1) * 980;
  const y = number => 100 - number / top * 90;
  const order = newestFirst() ? rows.map((_, index) => rows.length - 1 - index) : rows.map((_, index) => index);
  const bars = rows.map((item, index) => `<rect x="${x(order[index]) - 6}" y="${Math.min(y(item.net), 100)}" width="12" height="${Math.abs(y(item.net) - 100)}" class="${item.net < 0 ? 'nursing-out' : 'nursing-in'}"><title>${app.time(item.time)} · ${h(t('{volume} mL', { volume: signed(item.net) }))}</title></rect>`).join('');
  const line = `<polyline fill="none" vector-effect="non-scaling-stroke" stroke="var(--chart-sky)" stroke-width="2" points="${rows.map((item, index) => `${x(order[index]).toFixed(1)},${y(item.running).toFixed(1)}`).join(' ')}"/>`;
  const times = newestFirst() ? rows.toReversed() : rows;
  return `<div class="nu-chart"><strong>${h(t('Running balance (mL)'))}</strong>
    <div class="nu-scale"><span>${signed(top)}</span><span>0</span><span>${signed(-top)}</span></div>
    <svg viewBox="0 0 1000 200" preserveAspectRatio="none" role="img" aria-label="${h(t('Running fluid balance'))}">
      <line x1="0" x2="1000" y1="100" y2="100" stroke="var(--control-border)"/>${bars}${line}
    </svg>
    <div class="nu-times"><span>${app.time(times[0].time)}</span>${times.length > 1 ? `<span>${app.time(times.at(-1).time)}</span>` : ''}</div>
  </div>`;
}
function urineStay(record) {
  const stay = activeEncounter(record, 'Inpatient');
  return stay && (!inChart(record) || [stay.id, 'all'].includes(app.state.encounterId)) ? stay : null;
}
function urineControl(record, targets = false) {
  const stay = urineStay(record);
  if (!stay) return '';
  const plan = urinePlan(record, nursing().entries), threshold = decimalText(urineThreshold(record));
  const suggested = !plan && suggestUrineMonitoring(record) ? `<p class="feedback warning">${h(t('Consider hourly urine monitoring for pre-eclampsia or a magnesium infusion.'))}</p>` : '';
  const info = `<p class="small muted">${plan ? h(app.stamp(plan.time)) + ' · ' + h(plan.by) + ' · ' : ''}${h(t('Alert after two hours below {volume} mL/h.', { volume: threshold }))}</p>`;
  if (targets) return `<div><label class="check-row"><input id="nu-urine" type="checkbox" data-stay="${h(stay.id)}" ${plan ? 'checked' : ''}/>${h(t('Hourly urine monitoring'))}</label>${suggested}${info}</div>`;
  if (!can() || !allows(user(), 'recordVitals') || user().supervised || !writable(record)) return plan ? panel('Hourly urine monitoring', info) : '';
  const action = button(plan ? 'Stop monitoring' : 'Start monitoring', `data-nu-urine="${plan ? 'stop' : 'start'}" data-stay="${h(stay.id)}"`);
  return panel('Hourly urine monitoring', suggested + info, action);
}
function urineTable(record, entries, from, until) {
  if (!urineStay(record) || !urinePlan(record, entries)) return '';
  const rows = urineHours(record, entries, from, until);
  const items = (newestFirst() ? rows.toReversed() : rows).map(row => `<span class="${row.warning ? 'vital-flag' : ''}">${app.time(row.time)} · ${row.volume === undefined ? '' : ml(row.volume)} ${h(t(row.warning))}</span>`);
  return `<div class="row wrap small"><strong>${h(t('Hourly urine output'))}</strong>${items.join(' · ') || h(t('First hour in progress'))}</div>`;
}
export function fluidPanel(record, { compact = false, readOnly = false } = {}) {
  record = chartRecord(record);
  const view = ui(), day = balanceDay(dayStart(), getDemoNow(), view.fluidDay), entries = entryRows(record);
  const now = getDemoNow(), until = Date.parse(day.to) > Date.parse(now) ? now : day.to;
  const admitted = record.encounters.find(item => item.id === encounterOf(record))?.start, previous = balanceDay(dayStart(), now, view.fluidDay - 1);
  // Shifts started by `end`, each counted only up to `end`, then the day total ("So far" while the day runs).
  const block = (shown, end) => {
    const done = Date.parse(end) >= Date.parse(shown.to);
    return [{ heading: `${app.stamp(shown.from)} – ${app.stamp(end)}` },
      ...shown.shifts.filter(shift => Date.parse(shift.from) < Date.parse(end)).map(shift => ({ label: `${t(shift.label)} ${app.time(shift.from)}–${app.time(shift.to)}`, ...(Date.parse(shift.to) <= Date.parse(end) ? fluidBalance(record, entries, shift.from, shift.to) : fluidBalance(record, entries, shift.from, end, true)) })),
      { label: t(done ? '24 hours' : 'So far'), total: true, ...fluidBalance(record, entries, shown.from, end, !done) }];
  };
  // SIM14 3I3: the previous balance day stays beside the current one, so a loss just before the day starts is not hidden.
  const current = block(day, until);
  const periods = [...block(previous, previous.to), ...current, ...(!view.fluidDay && Date.parse(admitted) < Date.parse(previous.from) ? [{ label: t('Since admission {time}', { time: app.stamp(admitted) }), total: true, ...fluidBalance(record, entries, admitted, now, true) }] : [])];
  const totals = `<div class="table-scroll nu-totals"><table><thead><tr>${['Period', 'Intake', 'Output', 'Net'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${periods.map(item => item.heading ? `<tr class="nu-period"><th colspan="4" scope="colgroup">${h(item.heading)}</th></tr>` : `<tr class="${item.total ? 'nursing-total' : ''}"><td>${h(item.label)}</td><td>${ml(item.intake)}</td><td>${ml(item.output)}</td><td>${h(t('{volume} mL', { volume: signed(item.net) }))}</td></tr>`).join('')}</tbody></table></div>`;
  const stools = entries.filter(item => item.kind === 'fluid' && item.patientId === record.patient.id && item.route === 'Stool' && live(item) && Date.parse(item.time) >= Date.parse(day.from) && Date.parse(item.time) < Date.parse(day.to));
  const routes = [...Object.entries(current.at(-1).byRoute).map(([route, volume]) => `${h(t(route))} ${ml(volume)}`), ...(stools.length ? [h(t('Stools: {count} (Bristol {types})', { count: stools.length, types: stools.map(item => item.bristol || '–').join(', ') }))] : [])].join(' · ');
  const hourly = hourlyBalance(record, entries, day.from, until);
  const shown = newestFirst() ? hourly.toReversed() : hourly;
  const hourlyTable = `<details class="nu-details"><summary>${icon('chevronDown')}${h(t('Hourly balance'))}</summary><div class="table-scroll nu-hourly"><table><thead><tr>${['Hour', 'Intake', 'Output', 'Net', 'Running balance'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${shown.map(item => `<tr><td>${app.time(item.time)}</td><td>${item.intake ? decimalText(item.intake) : ''}</td><td>${item.output ? decimalText(item.output) : ''}</td><td>${signed(item.net)}</td><td>${signed(item.running)}</td></tr>`).join('')}</tbody></table></div></details>`;
  const nav = `<div class="row wrap nu-days">${button('Previous day', 'data-nu-fluid-day="-1"')}${button('Today', 'data-nu-fluid-day="0"')}${button('Next day', `data-nu-fluid-day="1" ${view.fluidDay >= 0 ? 'disabled' : ''}`)}</div>`;
  const actions = `${!readOnly && canCare() && writable(record) && record.patient.location.setting !== 'Outpatient' ? button('Record intake or output', `data-nu-fluid="${h(record.patient.id)}"`, !compact) : ''}`;
  const review = !view.fluidDay && !compact && !readOnly ? monitoringReview(record, app, true) : '';
  return review + panel('Fluid balance', `<p class="small muted">${h(t('Infusions are counted from the pump record.'))}${record.medications?.some(item => ['breast-milk', 'infant-formula'].includes(item.drugId)) ? ' ' + h(t('Recorded milk feeds count automatically by water content.')) : ''}</p>${compact ? '' : nav}${urineTable(record, entries, day.from, until)}${totals}${routes ? `<p class="small">${routes}</p>` : ''}${balanceChart(hourly)}${hourlyTable}`, actions);
}
function fluidsTab(record) {
  const day = balanceDay(dayStart(), getDemoNow(), ui().fluidDay);
  const entries = entriesOf(record, 'fluid').filter(item => Date.parse(item.time) >= Date.parse(day.from) && Date.parse(item.time) < Date.parse(day.to))
    .toSorted((a, b) => (newestFirst() ? -1 : 1) * (Date.parse(a.time) - Date.parse(b.time)));
  const list = entries.map(item => `<li class="${live(item) ? '' : 'nursing-error'}">${app.stamp(item.time)} · ${h(t(item.direction === 'in' ? 'Intake' : 'Output'))} · ${h(t(item.route))}${item.bristol ? ` · ${h(t('Bristol type {type}', { type: item.bristol }))}` : ''}${item.route === 'Meal' ? ` · ${h(t('Ate {percent} %', { percent: item.eatenPercent }))}${item.texture ? ` · ${h(t(iddsiFood[item.texture]))}` : ''}` : item.route === 'Not passed urine' || (item.route === 'Stool' && !item.volume) ? '' : ` · ${ml(item.volume)}`}${item.note ? ` · ${h(item.note)}` : ''} · <span class="small muted">${h(item.by)}${live(item) ? '' : ` · ${h(t('Entered in error'))}`}</span>${live(item) && writable(record) && can() ? ` <button class="text-button" data-nu-error="${h(item.id)}">${h(t('Entered in error'))}</button>` : ''}</li>`).join('');
  return `<div class="stack">${fluidPanel(record)}${panel('Intake and output entries', `<ul class="nursing-list nu-fluids">${list || `<li class="small muted">${h(t('No entries.'))}</li>`}</ul>`)}</div>`;
}

// SIM12 0N42: chemotherapy started from the oncology course (e.g. a 46-hour pump) is not a medication-chart infusion, so the handover lists it separately.
const runningChemo = (record, encounterId, carryover) => (app.state.infectionOncology?.rows || []).filter(row => row.type === 'course' && row.patientId === record.patient.id &&
  (encounterRows([row], encounterId).length || carryover.has(row.encounterId))).flatMap(course => (course.cycles || []).flatMap(cycle => (cycle.dosePlan || []).filter(drug => (cycle.administrations || []).filter(item => item.drugId === drug.id && ['start', 'stop'].includes(item.action)).at(-1)?.action === 'start').map(drug => drug.label)));
const shiftStart = () => currentShift(dayStart()).from;
function shiftSections(record) {
  const encounterId = inChart(record) ? app.state.encounterId : encounterOf(record);
  const scoped = nursingEncounterRecord(record, encounterId);
  const carryover = handoverCarryover(record, encounterId);
  const treatment = {
    ...scoped,
    medications: (record.medications || []).filter(item => scoped.medications.includes(item) || carryover.has(item.encounterId)),
    specialties: (record.specialties || []).filter(item => scoped.specialties.includes(item) || (item.kind === 'observation' && carryover.has(item.encounterId))),
  };
  return handoverSections(scoped, { treatment, bloodOrders: encounterRows(record.bloodOrders || [], encounterId), staff: app.state.demoUsers, chemo: runningChemo(record, encounterId, carryover), entries: encounterRows(nursing().entries, encounterId),
    activities: encounterRows(app.state.orIcu?.icu || [], encounterId),
    labResults: encounterRows(app.state.labResults || [], encounterId), acknowledgements: app.state.acknowledgements || [],
    orders: encounterRows(app.state.orders || [], encounterId), since: shiftStart(), tasks: app.state.tasks || [] });
}

function handoverTab(record) {
  const sections = shiftSections(record);
  const actions = canWrite('nursing') && encounterOf(record) ?
    button('Transfer handover (SBAR)', 'data-nu-summary="transfer"') + button('Save as nursing note', 'data-nu-summary="handover"', true) : '';
  const shift = currentShift(dayStart());
  return panel('Shift handover summary', `<div class="nu-shift"><strong>${h(t(shift.label))}</strong> · ${app.stamp(shift.from)} – ${app.time(shift.to)}</div>${handoverHtml(sections, record, true)}`, actions);
}

function handoverHtml(sections, record, linkNotes = false) {
  const section = id => {
    const { label, lines } = sections.find(item => item.id === id);
    const empty = lines.length === 1 && !lines[0].params;
    const rows = lines.map(line => {
      const data = line.params;
      if (id === 'medications' && data) {
        const tone = data.status === 'Not recorded' ? 'amber' : data.status === 'Given' ? 'teal' : 'neutral';
        const when = tallinnDate(data.time) === tallinnDate(getDemoNow()) ? app.time(data.time) : app.stamp(data.time);
        return `<li class="nu-dose"><time datetime="${h(data.time)}">${when}</time><span>${r(data.medicine)} ${r(data.dose)}</span><span class="badge ${tone}">${r(data.status)}</span></li>`;
      }
      const warning = line.attention || data?.open > 0 || data?.due || line.text.includes('prescription ended');
      const text = h(lineText(line));
      if (line.slots) {
        const { problemId, interventionId } = line.slots[0];
        const active = record.encounters.some(item => item.id === encounterOf(record) && item.status === 'Active');
        const mayRecord = active && canPlanCare(user(), line.diagnosisId) && mayPerform(interventionId);
        const attributes = at => performAttributes(problemId, interventionId, at, record.patient.id, !linkNotes);
        const action = mayRecord ? button(interventionId === 'neuro-obs' ? 'Record observations' : 'Record intervention now', attributes(getDemoNow())) : '';
        const times = line.slots.map(slot => `<span class="nu-slot-instance">${mayRecord ? `<button class="dose-chip missed" ${attributes(slot.at)}>${slotTime(slot.at)}</button>` : slotTime(slot.at)}${active && linkNotes && can() ? careHandoff(problemId, interventionId, slot.at) : ''}</span>`).join('');
        return `<li class="nu-attention">${slotDisclosure([text, active && linkNotes && can() ? openCareHandoffs(line.slots) : ''].filter(Boolean).join(' · '), `<div class="task-chips">${times}</div>`, action)}</li>`;
      }
      return `<li${warning ? ' class="nu-attention"' : ''}>${line.noteId && linkNotes ? `<button class="source-link" data-note="${h(line.noteId)}">${text}</button>` : text}</li>`;
    }).join('');
    const order = id === 'plan' && entriesOf(record, 'problem').some(safetyProblem) ? observationOrder(record) : '';
    return `<section class="nu-section nu-${id}${empty ? ' nu-empty' : ''}"><h3>${h(t(label))}</h3>${order}<ul>${rows}</ul></section>`;
  };
  return `<div class="nu-handover">
    <div>${['limits', 'observations', 'fluids', 'plan', 'devices', 'notes'].map(section).join('')}</div>
    <div>${['medications', 'infusions', 'doctor', 'results'].map(section).join('')}</div>
  </div>`;
}
// Preview of what the national nursing discharge summary carries; it prints with the discharge print layout (data-epi-print)
// and sending reuses the External systems exchange (tis-document), addressed to the receiving unit when the discharge named one.
function sendDischargeDialog() {
  const record = chartRecord(current()), encounterId = encounterOf(record), encounter = record.encounters.find(item => item.id === encounterId);
  const notes = (record.notes || []).filter(note => mayCompileNote(note) && note.kind === 'nursing' && note.status !== 'Voided');
  const printIdentity = identity(record) || `<div class="print-only">${app.patientIdentity(record.patient, true)}</div>`;
  app.openDialog('Nursing discharge summary', `<div class="print-only print-header"><strong>${h(t('Taara Regional Hospital'))}</strong><span>${h(t('Demonstration document with fictional data'))}</span></div>${printIdentity}<form id="ix-exchange-form" class="stack" data-type="tis-document"><input type="hidden" id="ix-encounter" value="${h(encounterId)}"/><input type="hidden" id="ix-in-documentType" value="nursing-epicrisis"/>
    <p class="small muted print-hide">${h(t('This content is sent to the health information system (TIS, demo). Check it before sending.'))}</p>${field('Addressee (institution/unit, optional)', `<input id="ix-in-addressee" data-print-recipient data-suggestions="nu-addressee-list" maxlength="160" autocomplete="off" value="${h(encounter?.receivingHospital || '')}"/><datalist id="nu-addressee-list">${['Family nurse', 'Home care nursing', 'Dialysis unit', 'Nursing home', 'Rehabilitation unit'].map(item => `<option value="${h(t(item))}"></option>`).join('')}</datalist>`)}${sectionsHtml(nursingDischargeSections(record, dischargeContext(record)))}
    <h3>${h(t('Nursing notes'))}</h3><ul class="nursing-list">${notes.map(note => `<li>${app.stamp(note.time)} · ${h(note.title || t('Nursing note'))} · ${h(note.author)}</li>`).join('') || `<li class="small muted">${h(t('No entries.'))}</li>`}</ul>${errorBox()}</form>`, footer('ix-exchange-form', 'Send', `<button type="button" class="secondary-button" data-epi-print>${h(t('Print'))}</button>`), 'Nursing care');
}
// SIM16: the nursing discharge summary also carries the active isolation and the falls reported in the stay.
const dischargeContext = record => ({ entries: entryRows(record), tasks: app.state.tasks || [], isolation: activeIsolation(record.patient.id, app.state.infectionOncology?.rows || []),
  falls: fallsInStay(record, stayEncounterIds(record, encounterOf(record)), app.state.admin?.falls, nursing().entries) });
const sectionsHtml = sections => sections.map(section => `<section class="nu-section"><h3>${h(t(section.label))}</h3><ul>${section.lines.map(line => `<li>${h(lineText(line))}</li>`).join('')}</ul></section>`).join('');

// Compiles a summary into an editable note; the ticked sections are inserted.
function summaryDialog(kind) {
  const record = chartRecord(current());
  const sections = kind !== 'discharge' ? shiftSections(current()) : nursingDischargeSections(record, dischargeContext(record));
  app.state.nursingSummary = { kind, sections };
  const checks = sections.map(section => `<label class="check-row"><input type="checkbox" data-nu-section="${section.id}" checked/> ${h(t(section.label))}</label>`).join('');
  // A transfer handover (ward to ward, ward to intensive care) is written as SBAR to the receiving unit and, inside the
  // hospital, a named clinician. SIM16 5b: a care home has no staff account here, so the unit alone is enough.
  const people = (app.state.demoUsers || []).filter(person => person.id !== user().id && person.active !== false && ['nurse', 'doctor', 'resident'].includes(person.role));
  const extra = kind === 'discharge' ? field('Recommendations for further care', `<input id="nu-recommend" maxlength="500" autocomplete="off"/>`)
    : kind === 'transfer' ? `<div class="field-grid">${field('Receiving unit', '<input id="nu-unit" maxlength="120" required/>')}${staffPicker('nu-recipient', 'Receiving clinician', people, '')}</div>
      ${field('Recommendation', '<input id="nu-recommend" maxlength="500" autocomplete="off"/>')}` : '';
  app.openDialog(summaryTitles[kind], `<form id="nu-summary-form" class="stack" data-encounter="${h(encounterOf(record))}">${identity(record)}<fieldset><legend>${h(t('Insert from the record'))}</legend><div class="nu-sections">${checks}</div></fieldset>${extra}${field('Note text', `<textarea data-rich-text id="nu-summary-text" rows="12" maxlength="20000" spellcheck="true" lang="${getLanguage()}"></textarea>`)}<p class="small muted">${h(t('Save as draft keeps the note unfinished so you can edit it later. Save as final nursing note completes it in the nursing record.'))}${kind === 'discharge' ? ' ' + h(t('Only final nursing notes are included when the nursing discharge summary is sent.')) : ''}</p>${errorBox()}</form>`, footer('nu-summary-form', 'Save as final nursing note', `<button type="button" class="secondary-button" data-nu-summary-draft>${h(t('Save as draft'))}</button>`), 'Nursing care');
  composeSummary();
}
const summaryTitles = { handover: 'Shift handover summary', transfer: 'Transfer handover (SBAR)', discharge: 'Nursing discharge summary' };
const sbar = [['Situation', ['limits', 'observations']], ['Background', ['doctor', 'medications', 'infusions']], ['Assessment', ['fluids', 'plan', 'devices', 'results', 'notes']]];
function composeSummary() {
  const summary = app.state.nursingSummary, chosen = new Set([...app.dialog.querySelectorAll('[data-nu-section]:checked')].map(item => item.dataset.nuSection));
  const sectionText = section => `${t(section.label)}:\n${section.lines.map(line => `- ${lineText(line)}`).join('\n')}`;
  const selected = summary.sections.filter(section => chosen.has(section.id));
  const parts = summary.kind === 'transfer'
    ? sbar.map(([heading, ids]) => [t(heading).toUpperCase(), ...selected.filter(section => ids.includes(section.id)).map(sectionText)].join('\n'))
    : selected.map(sectionText);
  const editor = app.dialog.querySelector('#nu-summary-text');
  editor.value = [t(summaryTitles[summary.kind]), ...parts].join('\n\n');
  summary.generated = editor.value;
}

// Recipient and recommendation are independent of the editable text.
function summaryBody() {
  const { kind } = app.state.nursingSummary;
  const content = value('nu-summary-text'), recommendation = value('nu-recommend');
  if (kind === 'transfer') {
    const person = app.state.demoUsers.find(item => item.id === value('nu-recipient'));
    const name = [person?.name, value('nu-unit')].filter(Boolean).join(' · ');
    return [name && t('Handed over to: {name}', { name }), content, t('Recommendation').toUpperCase() + '\n' + (recommendation || '–')].filter(Boolean).join('\n\n');
  }
  return recommendation ? content + '\n\n' + t('Recommendations for further care') + ':\n' + recommendation : content;
}

// ---- Flowsheet ----
function homeReadings(record) {
  if (record.restricted || !allows(user(), 'exchangeData')) return [];
  return (app.state.interop?.rows || []).filter(row => row.kind === 'measurement' && row.patientId === record.patient.id);
}
let mountTable;
export function renderFlowsheet(preview = null) {
  const record = chartRecord(app.record()), view = ui(), config = nursing().config;
  const selected = record.encounters.find(item => item.id === encounterOf(record)), now = getDemoNow();
  const context = `${record.patient.id}:${app.state.encounterId}`;
  if (view.context !== context) Object.assign(view, { context, cursor: null, offset: 0, ahead: false, tableCount: 0, tableSkip: 0, tableAnchor: null, fromLatest: 0 });
  // Only a closed visit ends the window: an active one may carry a stale end (the seeded stays end at the original demo time).
  const until = (selected && !['Active', 'Scheduled'].includes(selected.status) && selected.end) || now, started = selected?.start || (app.state.encounterId === 'all' ? record.encounters.toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start))[0]?.start : getDemoNow());
  const admission = Math.min(Date.parse(started || until), Date.parse(until));
  view.until = until;
  const period = flowsheetRanges[view.range]?.hours * 3600000;
  view.firstOffset = period ? Math.min(0, 1 - (Date.parse(until) - admission) / period) : 0;
  view.offset = Math.max(view.firstOffset, view.offset);
  const span = flowsheetWindow(view.mode === 'table' ? 'encounter' : view.range, view.offset, until, new Date(admission).toISOString());
  // Only an active pan prepares extra data. Keep half a screen on either
  // side, bounded by this visit. A resting chart always uses the exact span.
  if (preview) {
    preview.from = Math.max(admission, Date.parse(span.from) - period / 2);
    preview.to = Math.min(Date.parse(until), Date.parse(span.to) + period / 2);
    span.from = new Date(preview.from).toISOString();
    span.to = new Date(preview.to).toISOString();
    span.exclusive = span.to;
  }
  const liveView = view.mode === 'graph' && view.offset === 0 && selected?.status === 'Active';
  const plannedUntil = liveView ? new Date(Date.parse(now) + 4 * 3600000).toISOString() : null;
  const labContext = { orders: encounterRows(app.state.orders || [], app.state.encounterId), records: [record] };
  const labItems = getStaffItems({ role: 'laboratory', ...labContext, staffUpdates: app.state.staffUpdates || [] });
  const samples = [], collections = [];
  for (const item of labItems) {
    if (item.collectedAt && ['Collected', 'Specimen received', 'In progress'].includes(item.status)) {
      samples.push({ time: item.collectedAt, status: item.status, testIds: workItemTestIds(item, labContext) });
    } else if (plannedUntil && item.status === 'Awaiting collection' && !item.untimed && !item.collectedAt &&
      Date.parse(item.time) > Date.parse(now) && Date.parse(item.time) <= Date.parse(plannedUntil)) {
      collections.push({ time: item.time, testIds: workItemTestIds(item, labContext) });
    }
  }
  const source = { record, entries: entryRows(record), operations: encounterRows(app.state.orIcu?.operations || [], app.state.encounterId), samples, plannedUntil };
  source.rounds = flowsheetObservations(source);
  const signs = [...targetVitalSigns(config, record.patient.observationTargets, record.patient, obstetricChart(record)), { id: 'fetalHeart', unit: '/min', normal: [110, 160] }];
  const rows = config.rows.map(id => flowsheetRows.find(row => row.id === id)).filter(Boolean)
    .map(row => row.id === 'news2' && !newsApplies(record.patient) ? { ...row, label: 'Bedside PEWS' } : row);
  if (urineStay(record) && urinePlan(record, source.entries)) {
    const index = rows.findLastIndex(row => row.group === 'Fluid balance');
    rows.splice(index < 0 ? rows.length : index + 1, 0, { id: 'hourlyUrine', label: 'Hourly urine output', group: 'Fluid balance' });
  }
  // SIM14: fetal heart rate, CTG, reflexes and clonus follow the other observations when they apply to this patient.
  const extra = obstetricRows.filter(row => obstetricChart(record) || (['reflexes', 'clonusBeats'].includes(row.id) && (reflexMonitoring(record) || source.rounds.some(item => item.values[row.id] !== undefined))));
  // SIM16: GCS and pupils while neuro observations are planned or once charted.
  if (neuroMonitoring(record, nursing().entries) || source.rounds.some(item => item.values.gcsEye !== undefined || item.values.pupilRight !== undefined)) extra.push(...neuroRows);
  // SIM17: RASS (always in intensive care) and GCS from Scores once recorded, unless the flowsheet configuration already lists them.
  extra.push(...flowsheetRows.filter(row => row.id.startsWith('score:') && !rows.some(item => item.id === row.id) && ((row.id === 'score:rass' && record.patient.careProfile === 'Intensive care') || (record.scores || []).some(item => item.scoreId === row.id.slice(6)))));
  rows.splice(rows.findLastIndex(row => row.group === 'Observations') + 1, 0, ...extra);
  if (rows.some(row => ['intake', 'output', 'net'].includes(row.id))) {
    source.balances = flowsheetBalances(record, source.entries, span.from, span.exclusive);
    if (preview) preview.balance = (from, to) => flowsheetBalances(record, source.entries, from, to)[0];
  }
  // The medicines follow the medication chart's order; anaesthesia drugs have no prescription and come last.
  const orders = rows.some(row => row.id === 'medications') ? medicationRows(source, span.from, span.exclusive, now) : [];
  const canPlan = orders.some(med => med.marks.some(mark => mark.planned)) ||
    collections.some(sample => sample.testIds.some(id => config.rows.includes('lab:' + id)));
  const showPlan = canPlan && view.ahead;
  const given = showPlan || !canPlan ? orders : orders.map(med => ({ ...med, marks: med.marks.filter(mark => !mark.planned) }))
    .filter(med => med.marks.length || med.segments.length);
  const chart = chartSettingsFor(app.state.medication?.config, departments.find(item => item.wards.some(ward => ward.id === user()?.wardId))?.id || 'medicine');
  const medicines = [...chartOrder(given.filter(med => med.medication), chart, med => med.medication), ...given.filter(med => !med.medication)];
  const data = rows.flatMap(row => {
    if (row.id === 'medications') return medicines.length ? medicines.map(med => ({ row, med })) : [{ row, points: [] }];
    const trend = view.mode === 'graph' && view.range !== 'encounter' && ['Observations', 'Laboratory'].includes(row.group);
    const { points, neighbours } = trend ? flowsheetTrend(row.id, source, span, admission, until)
      : { points: rowPoints(row.id, source, span.from, span.exclusive) };
    if (showPlan && row.id.startsWith('lab:')) for (const sample of collections) {
      if (sample.testIds.includes(row.id.slice(4))) points.push({ time: sample.time, planned: true });
    }
    return [{ row, points, neighbours }];
  });
  const recordButton = canCare() && allows(user(), 'recordVitals') && writable(record) ? button('Record observations', `data-vitals="now" data-vitals-unscheduled data-dose-patient="${h(record.patient.id)}"`, true) : '';
  // SIM14 1M1: a CTG goes to the open labour record, else to the open pregnancy record.
  const ctg = ctgRecord(app.record());
  const ctgButton = ctg && app.state.role === 'clinician' && canAddEntry(ctg.kind, user()) && writable(record) ? button('Record CTG', `data-spc-ctg="${h(ctg.id)}"`) : '';
  const targets = allows(user(), 'prescribe') && writable(record) ? `<button class="text-button" data-nu-targets>${icon('edit')}${h(t('Observation targets and NEWS2 scale'))}</button>` : '';
  const configure = isAdmin(user()) ? `<button class="text-button" data-nu-config>${h(t('Configure flowsheet'))}</button>` : '';
  // SIM14 2N6/3K6/2N1/3I5: intake and output, a doctor notified about the latest set, respiratory support and postnatal checks from here too.
  const fluidButton = canCare() && writable(record) && record.patient.location.setting !== 'Outpatient' ? button('Record intake or output', `data-nu-fluid="${h(record.patient.id)}"`) : '';
  const lastSet = (record.vitals || []).filter(item => item.status !== 'Entered in error' && Date.parse(item.time) <= Date.parse(now)).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  const notify = can() && writable(record) && lastSet ? button('Notify doctor', `data-nu-oncall="${h(lastSet.id)}"`) : '';
  const support = (record.specialties || []).find(item => item.kind === 'respiratorySupport' && item.status === 'Active'), supportAllowed = canAddEntry('respiratorySupport', user()) && writable(record);
  const postnatal = (record.specialties || []).find(item => item.kind === 'postnatal' && item.status === 'Active');
  const postnatalButton = (record.specialties || []).some(item => item.kind === 'birth' && item.status !== 'Entered in error') && canAddEntry('postnatal', user()) && writable(record) ? button('Postnatal check', postnatal ? `data-spc-entry="${h(postnatal.id)}"` : 'data-spc-new="postnatal"') : '';
  const changeSupport = support && supportAllowed ? `<button class="secondary-button" data-spc-edit="${h(support.id)}">${icon('edit')}${h(t('Change respiratory support'))}</button>` : '';
  const newSupport = !support && supportAllowed ? `<button class="text-button" data-spc-new="respiratorySupport">${icon('plus')}${h(t('Record respiratory support'))}</button>` : '';
  const home = homeReadings(record).length ? `<button class="secondary-button" data-nu-home>${icon('chart')}${h(t('Home measurements'))}</button>` : '';
  // SIM16: the doctor (or nurse) plans hourly GCS and pupils as the care plan's neurological observations; the nurse records them with the observations.
  const neuroPlan = entriesOf(record, 'problem').find(item => item.status === 'Active' && item.interventions.some(planned => planned.id === 'neuro-obs'));
  const neuro = can() && writable(record) ? `<button class="text-button" ${neuroPlan ? `data-nu-plan="${h(neuroPlan.id)}"` : 'data-nu-problem="ND-NEURO"'}>${icon(neuroPlan ? 'edit' : 'plus')}${h(t(neuroPlan ? 'Change neuro observations (GCS, pupils)' : 'Order neuro observations (GCS, pupils)'))}</button>` : '';
  const safety = selected?.status === 'Active' && writable(record) ? ['observation', 'restraint'].filter(kind => canWriteSpecialty(kind, user()) && !safetyRecords(record, kind).length)
    .map(kind => `<button class="text-button" data-spc-new="${kind}">${icon('plus')}${h(t(kind === 'observation' ? 'Enhanced observation' : 'Restraint'))}</button>`).join('') : '';
  const actions = recordButton + fluidButton + home + ctgButton + postnatalButton + changeSupport + notify + actionMenu(neuro + safety + newSupport + targets + configure, 'secondary-button');
  mountTable = null;
  return flowsheetPanel({ app, view, span, now, plannedUntil: showPlan ? plannedUntil : null, canPlan, data, signs, actions, reversed: newestFirst(), preview,
    review: !preview && (liveView || view.mode === 'table') ? monitoringReview(record, app) + bedsideSafety(record, true) : '',
    onTable: mount => { mountTable = mount; } });
}

function configDialog() {
  const config = nursing().config, signs = configuredVitalSigns(config);
  const rows = flowsheetRows.map(row => `<label><input type="checkbox" name="nu-row" value="${row.id}" ${config.rows.includes(row.id) ? 'checked' : ''}/><span>${h(t(row.group))} · ${h(t(row.label))}</span></label>`).join('');
  const limits = signs.map(sign => `<tr data-sign="${sign.id}"><th scope="row">${h(t(sign.label))} (${h(sign.unit)})</th>${limitFields.map(key => { const current = key === 'normalLow' ? sign.normal?.[0] : key === 'normalHigh' ? sign.normal?.[1] : sign[key]; return `<td><input ${key === 'decimals' ? 'type="number" step="1"' : decimalInput} data-limit="${key}" aria-label="${h(t(sign.label))} · ${h(t(({ min: 'Minimum', max: 'Maximum', normalLow: 'Normal from', normalHigh: 'Normal to', decimals: 'Decimals' })[key]))}" value="${h(decimalText(current))}"/></td>`; }).join('')}</tr>`).join('');
  app.openDialog('Configure flowsheet', `<form id="nu-config-form" class="stack"><fieldset><legend>${h(t('Rows shown'))}</legend><div class="choice-list">${rows}</div></fieldset><fieldset><legend>${h(t('Entry limits and normal ranges'))}</legend><p class="small muted">${h(t('Observations outside the minimum and maximum are refused; values outside the normal range are highlighted.'))}</p><div class="table-scroll"><table><thead><tr><th></th>${['Minimum', 'Maximum', 'Normal from', 'Normal to', 'Decimals'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${limits}</tbody></table></div></fieldset>${errorBox()}</form>`, footer('nu-config-form', 'Save configuration'), 'Administration');
}
// SIM13 3N11: doctors correct the targets per patient; an empty pair keeps the default range (the placeholder).
export const observationTargetsText = targets => Object.entries(targets || {}).map(([id, [low, high]]) => { const sign = vitalSigns.find(item => item.id === id); return `${t(sign?.label || id)} ${decimalText(low)}–${decimalText(high)} ${sign?.unit || ''}`.trim(); }).join(' · ');
function targetsDialog() {
  const record = chartRecord(app.record()), targets = record.patient.observationTargets || {}, defaults = targetVitalSigns(nursing().config, null, record.patient, obstetricChart(record));
  const rows = targetSigns.map(sign => {
    const normal = defaults.find(item => item.id === sign.id)?.normal;
    return `<tr data-target="${sign.id}"><th scope="row">${h(t(sign.label))} (${h(sign.unit)})</th>${['Target from', 'Target to'].map((label, index) => `<td><input ${decimalInput} aria-label="${h(t(sign.label))} · ${h(t(label))}" placeholder="${h(decimalText(normal?.[index]))}" value="${h(decimalText(targets[sign.id]?.[index]))}"/></td>`).join('')}</tr>`;
  }).join('');
  app.openDialog('Observation targets', `<form id="nu-targets-form" class="stack" data-patient="${h(record.patient.id)}">${identity(record)}<p class="small muted">${h(t('Empty fields use the default range shown in grey. Values outside the target are flagged on the flowsheet.'))} ${h(t('NEWS2 SpO₂ scale 2 (hypercapnic respiratory failure): set the SpO₂ target to 88–92 %.'))}${news2Scale2(record.patient) ? ` <strong>${h(t('NEWS2 now uses SpO₂ scale 2.'))}</strong>` : ''}</p><div class="table-scroll"><table><thead><tr><th></th><th>${h(t('Target from'))}</th><th>${h(t('Target to'))}</th></tr></thead><tbody>${rows}</tbody></table></div>${urineControl(record, true)}${errorBox()}</form>`, footer('nu-targets-form', 'Save targets'), 'Flowsheet');
}
function saveTargets(form) {
  const targets = Object.fromEntries([...form.querySelectorAll('[data-target]')].map(row => [row.dataset.target, [...row.querySelectorAll('input')].map(input => input.value.trim() === '' ? null : decimal(input.value))]).filter(([, range]) => range.some(number => number !== null)));
  const urine = form.querySelector('#nu-urine');
  const monitoring = urine && urine.checked !== urine.defaultChecked ? { hourlyUrine: urine.checked, encounterId: urine.dataset.stay } : {};
  app.saveChange(`patients/${encodeURIComponent(form.dataset.patient)}/details/observationTargets`, { value: observationTargetsValue(targets), ...monitoring }, 'Observation targets saved.', { method: 'PUT', errorId: 'dialog-error' });
}
function saveConfig(form) {
  const number = text => text === '' ? null : decimal(text);
  const body = {
    rows: [...form.querySelectorAll('[name="nu-row"]:checked')].map(item => item.value),
    limits: Object.fromEntries([...form.querySelectorAll('[data-sign]')].map(row => [row.dataset.sign, Object.fromEntries(limitFields.map(key => [key, number(row.querySelector(`[data-limit="${key}"]`).value)]))])),
    expectedVersion: nursing().config.version || 0,
  };
  checkNursingConfig(body);
  app.saveChange('nursing/config', body, 'Flowsheet configuration saved.', { errorId: 'dialog-error' });
}

// ---- Dialogs ----

// With `editing` (an active problem) the same form changes its plan: interventions added, stopped or re-timed (SIM12 4N5, 3P5).
function problemDialog(diagnosisId, editing) {
  const record = current(), latest = nursingAssessments(chartRecord(record), entriesOf(record, 'assessment'))[0];
  // A problem already on the plan (e.g. neuro observations ordered again) opens its plan to change the interval.
  const planned = !editing && diagnosisId && entriesOf(record, 'problem').find(item => item.status === 'Active' && item.diagnosisId === diagnosisId);
  if (planned) return problemDialog(undefined, planned);
  const active = entriesOf(record, 'problem').filter(item => item.status === 'Active').map(item => item.diagnosisId);
  const safetySuggested = can() && selfHarmPlans(record).length > 0;
  const suggested = editing ? [] : [...new Set([...(safetySuggested ? ['ND-SUI'] : []), ...suggestDiagnoses(latest?.answers), ...suggestFromScores(record.scores)])].filter(id => !active.includes(id));
  // SIM12 0O31: without a suggestion nothing is preselected (a physiotherapist's form has only the mobility plan).
  const chosen = editing?.diagnosisId || diagnosisId || suggested[0] || (can() ? '' : mobilityDiagnosis);
  // Physiotherapists add only the mobility plan (canPlanCare).
  const choice = (item, starred = false) => [item.id, `${starred ? '★ ' : ''}${h(t(item.label))}`, false, item.search];
  const options = editing ? [choice(diagnosisById(editing.diagnosisId))] : can() ? [...(chosen ? [] : [['', h(t('Choose…'))]]), ...suggested.map(id => choice(diagnosisById(id), true)), ...nursingDiagnoses.filter(item => !suggested.includes(item.id) && !active.includes(item.id)).map(item => choice(item))] : [choice(diagnosisById(mobilityDiagnosis))];
  const interventions = editing ? editing.interventions.map(item => item.id) : suggestInterventions([chosen]);
  const timing = (id, interval, dueAt, onlyOnce = false, picked = true) => {
    const once = !!dueAt || onlyOnce;
    const choices = intervalChoices.map(hours => [hours, h(everyText(hours))]);
    if (id !== 'neuro-obs') choices.unshift(['once', h(t('Once'))]);
    return `${onlyOnce ? `<input type="hidden" id="nu-every-${id}" value="once"/>` : select(`nu-every-${id}`, 'How often', choices, once ? 'once' : interval, 'data-nu-timing')}`
      + `<div data-nu-due ${once && picked ? '' : 'hidden'}>${app.timeField(`nu-due-${id}`, 'Due date and time', dueAt)}</div>`;
  };
  const catalogue = [...nursingInterventions, ...(editing?.interventions || []).filter(item => item.id.startsWith('text:')).map(item => interventionById(item.id))];
  const priority = item => interventions.includes(item.id) ? 2 : chosen === 'ND-SUI' && item.id === 'safety-reassessment' ? 1 : 0;
  const list = catalogue.toSorted((a, b) => priority(b) - priority(a)).map((item, index) => {
    const planned = editing?.interventions.find(plan => plan.id === item.id), picked = interventions.includes(item.id);
    return `<div class="row wrap nursing-plan-row"><label class="check-row"><input type="checkbox" name="nu-int" value="${h(item.id)}" ${picked ? 'checked' : ''}/> ${picked && !editing ? '★ ' : ''}${h(t(item.label))}${item.specialty ? ` <span class="small muted">· ${h(t(item.specialty))}</span>` : ''}</label>${timing(item.id.startsWith('text:') ? `free${index}` : item.id, planned?.everyHours || item.everyHours || 8, planned?.dueAt, item.id === 'safety-reassessment', picked)}</div>`;
  }).join('');
  // SIM17 ORD-OBS: opened from the order catalogue, the form is named after the observations ordered.
  app.openDialog(editing ? 'Change care plan' : ({ 'ND-NEURO': 'Neuro observations (GCS, pupils)', 'ND-CAST': 'Plaster check' })[diagnosisId] || 'Add nursing diagnosis', `<form id="nu-problem-form" class="stack" ${encounterAttribute()} ${editing ? `data-problem="${h(editing.id)}"` : ''}>${identity()}${editing ? '' : `<p class="small muted">${h(t(safetySuggested && suggested.includes('ND-SUI') ? '★ Suggested from the active safety plan and nursing assessments.' : suggested.length ? '★ Suggested from the latest nursing assessment and risk scores.' : 'Record a nursing assessment or risk scores to get suggestions.'))}</p>`}
    ${field('Nursing diagnosis', searchableSelect('nu-diagnosis', 'Nursing diagnosis', options, chosen))}<div id="nu-safety-context" ${chosen === 'ND-SUI' ? '' : 'hidden'}>${can() ? safetyPlanContext(record) : ''}</div>${can() && !editing ? field('Other nursing diagnosis (free text, when the catalogue has no match)', '<input id="nu-diagnosis-text" maxlength="120" autocomplete="off"/>') : ''}${field('Goal', `<input id="nu-goal" maxlength="300" autocomplete="off" value="${h(editing?.goal || '')}"/>`)}
    <fieldset><legend>${h(t('Interventions'))}</legend><div class="stack" id="nu-interventions">${list}<div class="row wrap nursing-plan-row">${field('Other intervention (free text)', '<input id="nu-int-text" maxlength="120" autocomplete="off"/>')}${timing('text', 8)}</div></div></fieldset>
    <fieldset><legend>${h(t('Expected outcomes'))}</legend><div class="choice-list" id="nu-outcomes">${(editing?.outcomes || []).map(id => `<input type="checkbox" name="nu-outcome" value="${h(id)}" data-touched checked hidden/>`).join('')}</div></fieldset>${errorBox()}</form>`, footer('nu-problem-form', editing ? 'Save care plan changes' : 'Add to care plan'), 'Nursing care');
  updateOutcomes();
}
// Outcomes follow the chosen interventions; ticks the user changed are kept.
function updateOutcomes() {
  const box = app.dialog.querySelector('#nu-outcomes');
  const chosen = [...app.dialog.querySelectorAll('[name="nu-int"]:checked')].map(item => item.value), kept = new Map([...box.querySelectorAll('input[data-touched]')].map(item => [item.value, item.checked]));
  const suggested = suggestOutcomes(chosen);
  box.innerHTML = nursingOutcomes.filter(item => suggested.includes(item.id) || kept.get(item.id)).map(item => `<label><input type="checkbox" name="nu-outcome" value="${item.id}" ${kept.has(item.id) ? 'data-touched' : ''} ${(kept.has(item.id) ? kept.get(item.id) : suggested.includes(item.id)) ? 'checked' : ''}/><span>${h(t(item.label))}</span></label>`).join('') || `<p class="small muted">${h(t('Choose interventions first.'))}</p>`;
}
function performDialog(problemId, interventionId, at) {
  const problem = nursing().entries.find(item => item.id === problemId);
  const options = problem.interventions.filter(item => mayPerform(item.id)).map(item => [item.id, h(t(interventionById(item.id).label))]);
  // SIM16: the turning chart keeps the position, the food chart how much was eaten; each shows with its intervention only.
  const extra = (id, label, choices, shown) => `<div id="${id}-field" ${shown ? '' : 'hidden'}>${field(label, select(id, label, [['', t('Not recorded')], ...choices]))}</div>`;
  const oneTime = problem.interventions.some(item => item.id === interventionId && item.dueAt);
  const now = oneTime || Date.parse(at) > Date.parse(getDemoNow()) || Date.parse(at) < Date.parse(getDemoNow()) - 23 * 3600000 ? getDemoNow() : at;
  app.openDialog('Record intervention', `<form id="nu-perform-form" class="stack" data-problem="${h(problemId)}">${identity()}<p><strong>${h(t(diagnosisById(problem.diagnosisId).label))}</strong></p>${field('Intervention', searchableSelect('nu-intervention', 'Intervention', options, interventionId))}${extra('nu-position', 'Position', repositionSides.map(side => [side, h(t(side))]), interventionId === 'reposition')}${extra('nu-eaten', 'Meal eaten', eatenShares.map(share => [share, `${share} %`]), interventionId === 'food-chart')}${app.timeField('nu-time', 'Time', now)}${field('Note', '<input id="nu-note" maxlength="200" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-perform-form', 'Save'), 'Nursing care');
}
// SIM16 4d2: closing the isolation problem leaves the isolation itself, which ends in the infection status.
const isolationEnd = problem => problem.diagnosisId === 'ND-ISO' && (activeIsolation(problem.patientId, app.state.infectionOncology?.rows || []).length || current().patient.isolation?.length) ? `<p class="small">${h(t('Closing this problem does not end the isolation.'))} <button type="button" class="text-button" data-io-status="${h(problem.patientId)}">${icon('edit')}${h(t('End isolation'))}</button></p>` : '';
function evaluateDialog(problemId) {
  const problem = nursing().entries.find(item => item.id === problemId);
  app.openDialog('Evaluate outcome', `<form id="nu-evaluate-form" class="stack" data-problem="${h(problemId)}">${identity()}<p><strong>${h(t(diagnosisById(problem.diagnosisId).label))}</strong> · ${problem.outcomes.map(id => h(t(outcomeById(id).label))).join('; ')}</p>
    <fieldset><legend>${h(t('Outcome'))}</legend><div class="choice-list">${evaluationRatings.map(rating => `<label><input type="radio" name="nu-rating" value="${rating}" required/><span>${h(t(rating))}</span></label>`).join('')}</div></fieldset>
    ${field('Note', '<input id="nu-note" maxlength="500" autocomplete="off"/>')}<label class="check-row"><input type="checkbox" id="nu-resolve"/> ${h(t('Problem resolved: close it on the care plan'))}</label>${isolationEnd(problem)}${errorBox()}</form>`, footer('nu-evaluate-form', 'Save evaluation'), 'Nursing care');
}
const devicesInPlace = record => entriesOf(record, 'device').filter(item => !item.removedAt && live(item));
function deviceDialog() {
  // At an outpatient visit only devices that stay in between visits (port, tunnelled or PD catheter) are registered.
  const types = current().patient.location.setting === 'Outpatient' ? deviceTypes.filter(item => item.longTerm) : deviceTypes, type = types[0], inPlace = devicesInPlace(current());
  // A device inserted elsewhere may lack checklist documentation; a new device at the site of one in place is reconciled with it.
  const replaces = inPlace.length ? `${field('Replaces device in place (it is recorded as removed at this insertion time)', select('nu-replaces', 'Replaces device in place (it is recorded as removed at this insertion time)', [['', h(t('None'))], ...inPlace.map(item => [item.id, `${h(t(deviceType(item.typeId).label))} · ${h(item.site)}`])], ''))}<p class="small feedback warning" id="nu-same-site" hidden></p>` : '';
  app.openDialog('Register device', `<form id="nu-device-form" class="stack" ${encounterAttribute()}>${identity()}${field('Line or device', searchableSelect('nu-type', 'Line or device', types.map(item => [item.id, h(t(item.label))]), type.id))}<div class="field-grid">${field('Site', '<input id="nu-site" maxlength="80" autocomplete="off" required/>')}${field('Size', '<input id="nu-size" maxlength="40" autocomplete="off"/>')}</div>${tubeFields(type)}${replaces}<label class="check-row"><input type="checkbox" id="nu-elsewhere"/> ${h(t('Inserted elsewhere (another unit or hospital): unticked checklist steps are recorded as not documented'))}</label>${app.timeField('nu-time', 'Inserted at', getDemoNow())}<label class="check-row"><input type="checkbox" id="nu-time-unknown"/> ${h(t('Time of insertion not known: record the date only'))}</label><div class="field-grid">${app.timeField('nu-removed', 'Already removed at (optional)', null)}${field('Removal reason', select('nu-removal-reason', 'Removal reason', removalReasons.map(item => [item, h(t(item))]), removalReasons[0]))}</div>${field('Site check', select('nu-every', 'Site check', intervalChoices.map(hours => [hours, h(everyText(hours))]), type.checkHours))}${field('Change or remove after (days, empty: no fixed limit)', `<input ${decimalInput} id="nu-change" value="${h(decimalText(changeDays(type)))}"/>`)}<fieldset><legend>${h(t('Safety checklist'))}</legend><div class="choice-list" id="nu-checklist">${checklist(type)}</div></fieldset><p class="small muted" id="nu-device-plan">${devicePlan(type)}</p>${errorBox()}</form>`, footer('nu-device-form', 'Register device'), 'Lines and devices');
}
const changeDays = type => type.changeHours ? type.changeHours / 24 : null;
// SIM13 4N5: length at the nose and aspirate pH, shown for a nasogastric tube only.
const tubeFields = type => `<div class="field-grid" id="nu-tube" ${type.id === 'ngt' ? '' : 'hidden'}>${field('Length at the nose (cm)', `<input ${decimalInput} id="nu-length"/>`)}${field('Aspirate pH', `<input ${decimalInput} id="nu-ph"/>`)}</div>`;
const checklist = type => type.checklist.map((item, index) => `<div class="row wrap nursing-plan-row"><label class="check-row"><input type="checkbox" name="nu-check" value="${index}"/> ${h(t(item))}</label><label class="check-row small"><input type="checkbox" name="nu-check-na" value="${index}"/> ${h(t('Not applicable'))}</label></div>`).join('');
const devicePlan = type => h(t('Default site check every {check} h; still-needed review every {review} days', { check: type.checkHours, review: type.reviewDays })) + (type.changeHours ? h(t('; change or remove after {days} days', { days: type.changeHours / 24 })) : '') + '.';
const appearanceSelect = (id, label) => field(label, select(id, label, [['', h(t('Not recorded'))], ...siteAppearances.map(item => [item, h(t(item))])], ''));
function checkDialog(id) {
  const device = nursing().entries.find(item => item.id === id);
  app.openDialog('Device check', `<form id="nu-check-form" class="stack" data-device="${h(id)}">${identity()}<p><strong>${h(t(deviceType(device.typeId).label))}</strong> · ${h(deviceText(device, device.site))}</p>${app.timeField('nu-time', 'Time', getDemoNow())}${appearanceSelect('nu-appearance', 'Site or exit site')}${drainTypes.includes(device.typeId) ? drainFields() : ''}<label class="check-row"><input type="checkbox" id="nu-needed" checked/> ${h(t('Still needed (reviewed)'))}</label>${field('Note', '<input id="nu-note" maxlength="200" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-check-form', 'Save check'), 'Lines and devices');
}
const drainSelect = (id, label, options) => field(label, select(id, label, [['', '–'], ...options.map(item => [item, h(t(item))])], ''));
function drainFields() {
  return `<div class="field-grid">${field('Output since last check (mL)', '<input id="nu-drain-output" type="number" min="0" max="5000" step="1" inputmode="numeric"/>')}${drainSelect('nu-drain-character', 'Drainage', drainCharacters)}${field('Swinging', select('nu-drain-swinging', 'Swinging', [['', '–'], ['yes', h(t('Yes'))], ['no', h(t('No'))]], ''))}${drainSelect('nu-drain-bubbling', 'Air leak (bubbling)', drainBubbling)}${drainSelect('nu-drain-suction', 'Drainage system', drainSuction)}</div>`;
}
// SIM17 7b/7c: drains and fixators have no tip to send for culture; a drain shows its output. 7c-2: a nerve block or epidural catheter names its infusions still running.
export function removeDialog(id, at = getDemoNow()) {
  const device = nursing().entries.find(item => item.id === id), record = app.records().find(item => item.patient.id === device.patientId) || current();
  const tipped = !drainTypes.includes(device.typeId) && device.typeId !== 'fixator';
  const running = device.typeId === 'regional' ? (record.medications || []).filter(item => isCurrentMedication(item) && isInfusion(item) && /perineural|epidural/i.test(item.route || '') && infusionState(record, item).last?.action !== 'stopped') : [];
  const warnings = running.map(item => `<p class="feedback warning" role="note">${h(t('{medicine} is still running. Stop the infusion.', { medicine: recordText(item.name) }))}${record.patient.id === app.state.patientId ? ` <button type="button" class="source-link" data-med="${h(item.id)}">${h(t('Open'))}</button>` : ''}</p>`).join('');
  app.openDialog('Remove device', `<form id="nu-remove-form" class="stack" data-device="${h(id)}">${identity(record)}<p><strong>${h(t(deviceType(device.typeId).label))}</strong> · ${h(deviceText(device, device.site))}</p>${drainLines(device).map(line => `<p class="small muted">${h(line)}</p>`).join('')}${warnings}${app.timeField('nu-time', 'Removed at', at)}${field('Reason', select('nu-reason', 'Reason', removalReasons.map(item => [item, h(t(item))]), removalReasons[0]))}<div class="field-grid">${tipped ? field('Tip', select('nu-tip', 'Tip', [['', h(t('Not recorded'))], ...tipStates.map(item => [item, h(t(item))])], '')) : ''}${appearanceSelect('nu-appearance', 'Site after removal')}</div>${tipped ? `<label class="check-row"><input type="checkbox" id="nu-culture"/> ${h(t('Tip sent for culture (order the culture separately)'))}</label>` : ''}${field('Note', '<input id="nu-note" maxlength="200" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-remove-form', 'Remove device'), 'Lines and devices');
}
// SIM17 6c: ending invasive ventilation offers to remove the patient's endotracheal tube at the change time.
export function offerTubeRemoval(patientId, at) {
  const tube = (nursing().entries || []).find(item => item.kind === 'device' && item.patientId === patientId && item.typeId === 'ett' && !item.removedAt && item.status !== 'Entered in error');
  if (tube) removeDialog(tube.id, at);
  return Boolean(tube);
}
function correctDialog(id) {
  const device = nursing().entries.find(item => item.id === id);
  app.openDialog('Correct device', `<form id="nu-correct-form" class="stack" data-device="${h(id)}">${identity()}${field('Line or device', searchableSelect('nu-type', 'Line or device', deviceTypes.map(item => [item.id, h(t(item.label))]), device.typeId))}<div class="field-grid">${field('Site', `<input id="nu-site" maxlength="80" autocomplete="off" required value="${h(device.site)}"/>`)}${field('Size', `<input id="nu-size" maxlength="40" autocomplete="off" value="${h(device.size || '')}"/>`)}</div>${app.timeField('nu-inserted', 'Inserted at', device.insertedAt)}${field('Reason for the correction', '<input id="nu-reason" maxlength="200" autocomplete="off" required/>')}${errorBox()}</form>`, footer('nu-correct-form', 'Save correction'), 'Lines and devices');
}
function educationDialog() {
  app.openDialog('Patient education', `<form id="nu-education-form" class="stack" ${encounterAttribute()}>${identity()}${field('Topic (e.g. exit-site care, fluid restriction, signs of peritonitis)', '<input id="nu-topic" maxlength="200" autocomplete="off" required/>')}<div class="field-grid">${field('Taught to', select('nu-recipient', 'Taught to', educationRecipients.map(item => [item, h(t(item))]), educationRecipients[0]))}${field('Teach-back', select('nu-teachback', 'Teach-back', [['', h(t('Choose'))], ...teachBackResults.map(item => [item, h(t(item))])], ''))}</div>${app.timeField('nu-time', 'Time', getDemoNow())}${field('Note (material given, follow-up needed)', '<input id="nu-note" maxlength="500" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-education-form', 'Save'), 'Nursing care');
}
// ---- SIM16 decision 4: the fall event. Recorded once; the incident report, Notify doctor and the care plan are filled in from it. ----
const latestSet = record => (record.vitals || []).filter(live).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
function fallText(record, fall, withTime = false) {
  const values = (record.vitals || []).find(set => set.id === fall.vitalsId)?.values || {};
  const pupils = ['Right', 'Left'].filter(side => values['pupil' + side] !== undefined || values['pupilReaction' + side])
    .map(side => `${t(side === 'Right' ? 'Right pupil' : 'Left pupil')} ${[values['pupil' + side] !== undefined && `${values['pupil' + side]} mm`, values['pupilReaction' + side] && t(pupilReactionCodes.find(([code]) => code === values['pupilReaction' + side])[1]).toLocaleLowerCase()].filter(Boolean).join(' ')}`);
  return [withTime && t('Fall at {time}', { time: app.stamp(fall.time) }), ...fallSummary(fall, values).map(part => recordText(part)), ...pupils, fall.injuries && t('Injuries: {text}', { text: fall.injuries })].filter(Boolean).join(' · ');
}
function fallActions(record, fall) {
  const problems = entriesOf(record, 'problem').filter(item => item.status === 'Active');
  const neuroPlan = problems.find(item => item.interventions.some(planned => planned.id === 'neuro-obs')), fallPlan = problems.find(item => item.diagnosisId === 'ND-FAL');
  const reported = (app.state.admin?.falls || []).some(item => reportsFall(item, fall));
  const plan = (problem, diagnosisId, change, add) => `<button class="text-button" ${problem ? `data-nu-plan="${h(problem.id)}"` : `data-nu-problem="${diagnosisId}"`}>${icon(problem ? 'edit' : 'plus')}${h(t(problem ? change : add))}</button>`;
  return (reported ? `<span class="small muted">${h(t('Incident reported'))}</span>` : `<button class="text-button" data-nu-fall-incident="${h(fall.id)}">${icon('plus')}${h(t('Report incident'))}</button>`)
    + (fall.vitalsId || latestSet(record) ? `<button class="text-button" data-nu-fall-notify="${h(fall.id)}">${icon('dutyPhone')}${h(t('Notify doctor'))}</button>` : '')
    + plan(neuroPlan, 'ND-NEURO', 'Change neuro observations (GCS, pupils)', 'Order neuro observations (GCS, pupils)') + plan(fallPlan, 'ND-FAL', 'Change fall prevention plan', 'Add fall prevention plan');
}
function fallDialog() {
  const record = current(), anticoagulants = currentAnticoagulants(record);
  app.openDialog('Record fall', `<form id="nu-fall-form" class="stack" ${encounterAttribute()}>${identity()}<div class="field-grid">${app.timeField('nu-time', 'Time of the fall', getDemoNow())}${field('How it was found', select('nu-found', 'How it was found', fallFindings.map(item => [item, h(t(item))]), fallFindings[0]))}${field('Head strike', select('nu-head', 'Head strike', [['', h(t('Choose'))], ...headStrikeAnswers.map(([code]) => [code, h(t(code))])], ''))}</div><label class="check-row"><input type="checkbox" id="nu-anticoagulant" ${anticoagulants.length ? 'checked' : ''}/> ${h(t('On an anticoagulant'))}${anticoagulants.length ? ` <span class="small muted">· ${anticoagulants.map(item => r(item.name)).join(', ')}</span>` : ''}</label>${field('Injuries', '<input id="nu-injuries" maxlength="500" autocomplete="off"/>')}${app.neuroFields(true)}${errorBox()}</form>`, footer('nu-fall-form', 'Save'), 'Nursing care');
}
// After saving: each follow-up opens its own form for confirmation; the same actions stay on the fall in the nursing record.
function fallFollowUps(patientId) {
  const record = app.records().find(item => item.patient.id === patientId);
  const fall = nursing().entries.filter(item => item.kind === 'fall' && item.patientId === patientId && live(item)).toSorted((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt)).at(-1);
  if (!record || !fall) return;
  app.state.nursingPatientId = patientId;
  app.openDialog('Fall recorded', `${identity(record)}<p>${h(fallText(record, fall, true))}</p><p class="small muted">${h(t('Each follow-up opens its own form, filled in from the fall.'))}</p><div class="row wrap">${fallActions(record, fall)}</div>`, '', 'Nursing care');
}
function acknowledgeDialog(vitalsId, alert) {
  app.openDialog(alert === 'sepsis' ? 'Acknowledge sepsis alert' : newsApplies(current().patient) ? 'Acknowledge NEWS2 alert' : 'Acknowledge Bedside PEWS alert', `<form id="nu-ack-form" class="stack" data-vitals="${h(vitalsId)}" data-alert="${h(alert)}">${identity()}<p class="small muted">${h(t('You take the alert on. Your name, the time and the comment are shown on the alert and kept in the chart.'))}</p>${field('Comment (assessment or plan, optional)', '<textarea id="nu-comment" rows="3" maxlength="500"></textarea>')}${errorBox()}</form>`, footer('nu-ack-form', 'Acknowledge'), 'Deterioration');
}
function fluidDialog() {
  // SIM14 1M13/2N7: output first with urine chosen, grouped under Output and Intake; the Bristol type shows for a stool only.
  const drains = entriesOf(current(), 'device').filter(item => drainTypes.includes(item.typeId) && !item.removedAt);
  const group = direction => `<optgroup label="${h(t(direction === 'in' ? 'Intake' : 'Output'))}">${fluidRoutes[direction].map(route => `<option value="${direction}|${h(route)}" ${route === 'Urine' ? 'selected' : ''}>${h(t(route))}</option>`).join('')}</optgroup>`;
  app.openDialog('Record intake or output', `<form id="nu-fluid-form" class="stack" ${encounterAttribute()}>${identity()}${field('Type', `<span class="select-wrap"><select id="nu-route" aria-label="${h(t('Type'))}">${group('out')}${group('in')}</select></span>`)}${field('Volume (mL)', '<input id="nu-volume" type="number" min="0" max="5000" step="1" inputmode="numeric"/>')}${drains.length ? `<div id="nu-drain-field" hidden>${field('Drain', select('nu-drain', 'Drain', [['', '–'], ...drains.map(item => [item.id, `${h(t(deviceType(item.typeId).label))} · ${h(item.site)}`])], drains.length === 1 ? drains[0].id : ''))}</div>` : ''}<div id="nu-meal-fields" class="field-grid" hidden>${field('Meal eaten', select('nu-eaten', 'Meal eaten', eatenShares.map(share => [share, `${share} %`]), 100))}${field('Food texture (IDDSI)', select('nu-texture', 'Food texture (IDDSI)', [['', h(t('Not recorded'))], ...Object.entries(iddsiFood).map(([level, label]) => [level, h(t(label))])], dietState(current(), entryRows(current())).order?.values.textureLevel || ''))}</div><div id="nu-bristol-field" hidden>${field('Stool type (Bristol)', select('nu-bristol', 'Stool type (Bristol)', [['', '–'], ...[1, 2, 3, 4, 5, 6, 7].map(type => [type, h(t('Bristol type {type}', { type }))])], ''))}</div><p class="small muted">${h(t('A bladder scan volume and “not passed urine” are recorded but not counted as output; leave the volume empty for “not passed urine”. A stool is counted with its Bristol type; its volume is optional.'))}</p>${app.timeField('nu-time', 'Time', getDemoNow())}${field('Note', '<input id="nu-note" maxlength="200" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-fluid-form', 'Save'), 'Fluid balance');
}

function submit(form, status = 'Signed') {
  const record = current(), path = `nursing/patients/${encodeURIComponent(record.patient.id)}`;
  const entry = id => nursing().entries.find(item => item.id === id);
  try {
    if (form.dataset.encounter === '') throw new Error('Select an encounter before recording nursing care.');
    const context = form.dataset.encounter === undefined ? {} : { encounterId: form.dataset.encounter };

    if (form.id === 'nu-problem-form') {
      const schedule = (id, row) => {
        const timing = row.querySelector('[id^="nu-every-"]');
        return timing.value === 'once' ? { id, dueAt: app.readInputTime('#' + timing.id.replace('nu-every-', 'nu-due-')) } : { id, everyHours: Number(timing.value) };
      };
      const interventions = [...form.querySelectorAll('[name="nu-int"]:checked')].map(item => schedule(item.value, item.closest('.nursing-plan-row')));
      if (value('nu-int-text')) interventions.push(schedule(`text:${value('nu-int-text')}`, form.querySelector('#nu-every-text').closest('.nursing-plan-row')));
      if (form.dataset.problem) {
        const problem = entry(form.dataset.problem), body = { goal: value('nu-goal'), interventions, outcomes: [...form.querySelectorAll('[name="nu-outcome"]:checked')].map(item => item.value), expectedVersion: problem.version };
        checkProblem({ ...body, diagnosisId: problem.diagnosisId });
        return app.saveChange(`nursing/entries/${problem.id}/plan`, body, 'Care plan changed.', { errorId: 'dialog-error' });
      }
      const body = { ...context, diagnosisId: value('nu-diagnosis-text') ? `text:${value('nu-diagnosis-text')}` : value('nu-diagnosis'), goal: value('nu-goal'), interventions, outcomes: [...form.querySelectorAll('[name="nu-outcome"]:checked')].map(item => item.value) };
      checkProblem(body, entriesOf(record, 'problem'));
      return app.saveChange(`${path}/problems`, body, 'Added to the care plan.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-perform-form') {
      const interventionId = value('nu-intervention'), position = interventionId === 'reposition' && value('nu-position'), eaten = interventionId === 'food-chart' && value('nu-eaten');
      const body = { problemId: form.dataset.problem, interventionId, time: app.readInputTime('#nu-time'), note: value('nu-note'), ...(position ? { position } : {}), ...(eaten ? { eatenPercent: Number(eaten) } : {}) };
      checkPerformed(body, entry(body.problemId), getDemoNow(), nursing().entries);
      return app.saveChange(`${path}/interventions`, body, 'Intervention recorded.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-evaluate-form') {
      const problem = entry(form.dataset.problem), body = { rating: form.querySelector('[name="nu-rating"]:checked')?.value, note: value('nu-note'), resolve: form.querySelector('#nu-resolve').checked };
      checkEvaluation(body);
      return app.saveChange(`nursing/entries/${problem.id}/evaluate`, { ...body, expectedVersion: problem.version }, 'Evaluation saved.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-device-form') {
      const type = deviceType(value('nu-type')), ticked = name => new Set([...form.querySelectorAll(`[name="${name}"]:checked`)].map(item => Number(item.value))), done = ticked('nu-check'), na = ticked('nu-check-na');
      const elsewhere = form.querySelector('#nu-elsewhere').checked, replacesId = form.querySelector('#nu-replaces')?.value || '', unknownTime = form.querySelector('#nu-time-unknown').checked;
      // X24: an unknown insertion time is kept as the start of the day (Tallinn) with a flag; the list shows the date only.
      const insertionDay = () => { const date = parseDateInput(value('nu-time').split(/[ ,T]+/)[0]); if (!date) throw new Error(t('Enter the date as {format}.', { format: dateInputPattern() })); return tallinnTimeToISO(`${date}T00:00`); };
      const body = { ...context, typeId: type.id, site: value('nu-site'), size: value('nu-size'), insertedAt: unknownTime ? insertionDay() : app.readInputTime('#nu-time'), ...(unknownTime ? { insertedTimeUnknown: true } : {}), checkHours: Number(value('nu-every')), changeHours: value('nu-change') === '' ? null : Math.round(decimal(value('nu-change')) * 24), checklist: type.checklist.map((_, index) => done.has(index) || (na.has(index) ? 'na' : false)), ...(elsewhere ? { insertedElsewhere: true } : {}), ...(replacesId ? { replacesId } : {}), ...(type.id === 'ngt' && value('nu-length') ? { lengthCm: decimal(value('nu-length')) } : {}), ...(type.id === 'ngt' && value('nu-ph') ? { ph: decimal(value('nu-ph')) } : {}), ...(value('nu-removed') ? { removedAt: app.readInputTime('#nu-removed'), removalReason: value('nu-removal-reason') } : {}) };
      checkDevice(body);
      return app.saveChange(`${path}/devices`, body, 'Device registered.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-check-form') {
      const device = entry(form.dataset.device), drain = form.querySelector('#nu-drain-output'), body = { time: app.readInputTime('#nu-time'), stillNeeded: form.querySelector('#nu-needed').checked, appearance: value('nu-appearance'), note: value('nu-note'),
        ...(drain ? { ...(drain.value === '' ? {} : { outputMl: Number(drain.value) }), ...(value('nu-drain-swinging') ? { swinging: value('nu-drain-swinging') === 'yes' } : {}), character: value('nu-drain-character'), bubbling: value('nu-drain-bubbling'), suction: value('nu-drain-suction') } : {}) };
      checkDeviceCheck(body, device);
      return app.saveChange(`nursing/entries/${device.id}/check`, { ...body, expectedVersion: device.version }, 'Device check saved.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-remove-form') {
      const device = entry(form.dataset.device), body = { time: app.readInputTime('#nu-time'), reason: value('nu-reason'), tip: value('nu-tip'), appearance: value('nu-appearance'), culture: Boolean(form.querySelector('#nu-culture')?.checked), note: value('nu-note') };
      checkRemoval(body, device);
      return app.saveChange(`nursing/entries/${device.id}/remove`, { ...body, expectedVersion: device.version }, 'Device removed.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-correct-form') {
      const device = entry(form.dataset.device), body = { typeId: value('nu-type'), site: value('nu-site'), size: value('nu-size'), insertedAt: app.readInputTime('#nu-inserted'), reason: value('nu-reason') };
      checkDeviceCorrection(body, device);
      return app.saveChange(`nursing/entries/${device.id}/correct`, { ...body, expectedVersion: device.version }, 'Device corrected.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-education-form') {
      const body = { ...context, topic: value('nu-topic'), recipient: value('nu-recipient'), teachBack: value('nu-teachback'), time: app.readInputTime('#nu-time'), note: value('nu-note') };
      checkEducation(body);
      return app.saveChange(`${path}/education`, body, 'Patient education recorded.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-fall-form') {
      const values = app.neuroValues();
      const body = { ...context, time: app.readInputTime('#nu-time'), found: value('nu-found'), headStrike: value('nu-head'), anticoagulant: form.querySelector('#nu-anticoagulant').checked, injuries: value('nu-injuries'), ...(Object.keys(values).length ? { values } : {}) };
      checkFall(body);
      return app.saveChange(`${path}/fall`, body, 'Fall recorded.', { errorId: 'dialog-error', afterSave: () => fallFollowUps(record.patient.id) });
    }
    if (form.id === 'nu-ack-form') {
      const body = { vitalsId: form.dataset.vitals, alert: form.dataset.alert, comment: value('nu-comment') };
      checkAcknowledgement(body, record);
      return app.saveChange(`${path}/acknowledge`, body, 'Alert acknowledged.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-fluid-form') {
      const [direction, route] = value('nu-route').split('|'), meal = route === 'Meal';
      const body = { ...context, direction, route, ...(meal ? { eatenPercent: Number(value('nu-eaten')), ...(value('nu-texture') ? { texture: value('nu-texture') } : {}) } : { volume: route === 'Stool' && value('nu-volume') === '' ? 0 : Number(value('nu-volume')) }), ...(value('nu-bristol') ? { bristol: Number(value('nu-bristol')) } : {}), ...(route === 'Drain' && value('nu-drain') ? { deviceId: value('nu-drain') } : {}), time: app.readInputTime('#nu-time'), note: value('nu-note') };
      checkFluid(body);
      return app.saveChange(`${path}/fluids`, body, 'Fluid entry saved.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-escalation-form') {
      const pickedId = form.querySelector('#nu-called-id') && staffPickerValues(form, 'nu-called-id')[0];
      if (form.querySelector('#nu-called-id') && !pickedId) throw new Error('Choose the doctor you notified.');
      const called = pickedId ? (app.state.demoUsers || []).find(person => person.id === pickedId)?.name : value('nu-called');
      const body = { vitalsId: form.dataset.vitals, called, calledAt: app.readInputTime('#nu-time'), response: value('nu-response'), actions: value('nu-actions'), frequency: value('nu-frequency') };
      checkEscalation(body);
      return app.saveChange(`${path}/escalation`, body, 'Escalation recorded.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-response-form') {
      const escalation = entry(form.dataset.escalation), body = { time: app.readInputTime('#nu-time'), reviewer: value('nu-reviewer'), plan: value('nu-plan') };
      checkMedicalResponse(body, escalation);
      return app.saveChange(`nursing/entries/${escalation.id}/respond`, body, 'Medical response recorded.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-diet-form') {
      const stop = app.dialog.querySelector('#nu-stop-reason');
      const body = { ...context, diet: value('nu-diet'), from: app.readInputTime('#nu-time'), note: value('nu-note'), fluidLimitMl: value('nu-fluid-limit') === '' ? null : Number(value('nu-fluid-limit')), ...(stop && !stop.disabled ? { stopReason: stop.value.trim() } : {}) };
      checkDiet(body);
      return app.saveChange(`${path}/diet`, body, 'Diet instruction saved.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-dismiss-form') return app.saveChange(`${path}/dismissal`, { vitalsId: form.dataset.vitals, alert: form.dataset.alert, reason: value('nu-reason') }, 'Alert dismissed.', { errorId: 'dialog-error' });
    if (form.id === 'nu-not-done-form') return app.saveChange(`${path}/observations-not-done`, { since: form.dataset.since, count: Number(form.dataset.count), reason: value('nu-reason') }, 'Observations marked not done.', { errorId: 'dialog-error' });
    if (form.id === 'nu-summary-form') {
      return app.saveChange('notes', { patientId: record.patient.id, encounterId: form.dataset.encounter, kind: 'nursing', body: summaryBody(), status }, status === 'Draft' ? 'Draft saved.' : 'Saved as a nursing note.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-config-form') return saveConfig(form);
    if (form.id === 'nu-targets-form') return saveTargets(form);
  } catch (error) { showError(error); }
}

// ---- Deterioration: NEWS2 alert with Call MET and the escalation record, and the sepsis screen (rules in deterioration.js) ----
// mode: 'met' (Call MET), 'oncall' (notify the on-call doctor) or '' (record an escalation). Nobody is prefilled by name: the nurse
// names who was actually called, so an earlier escalation or a stale responsible doctor cannot become a false record.
// SIM13 3N2/4N12: the doctor on duty for the patient's ward now (consultation schedule), with the duty phone.
function onCallDoctor(record) {
  const rows = [...(app.state.teamwork?.coverage || []), ...(app.state.teamwork?.absences || [])], people = app.state.demoUsers || [];
  const origin = consultationOrigin(record, activeEncounter(record)?.id, app.state.currentUser);
  const team = rows.find(row => row.kind === 'consultTeam' && row.wardId === origin.wardId) || rows.find(row => row.kind === 'consultTeam' && row.unitId === origin.unitId);
  const route = team && consultationRoute({ targetType: 'specialty', targetId: team.specialtyId, origin }, rows, people);
  const person = people.find(item => item.id === route?.recipientIds[0]);
  return { person, phone: route?.phones[0] || '', wardId: origin.wardId };
}
function escalationDialog(vitalsId, mode, actions = '') {
  const record = current(), vitals = record.vitals.find(item => item.id === vitalsId), met = mode === 'met', news = vitals && earlyWarningScore(vitals.values, record.patient, vitals.time);
  // Naming the on-call doctor gives them a work item to review the patient; the nurse still phones.
  const oncall = mode === 'oncall' && onCallDoctor(record), onCall = oncall?.person ? { name: oncall.person.name, phone: oncall.phone } : null;
  const doctors = careTeamFor(record.patient.id, { teams: app.state.teams || [], assignments: app.state.assignments || [] }).filter(person => ['doctor', 'resident'].includes(person.role));
  // SIM16 2a/2b: the doctor notified is picked, not typed: the doctor on duty first, then the care team and the ward's doctors; any doctor can be found.
  const allDoctors = (app.state.demoUsers || []).filter(person => ['doctor', 'resident'].includes(person.role));
  // SIM17 2a: the doctor assigned to this visit (the ED visit's doctor, then the responsible clinician) comes first and is preselected.
  const encounter = activeEncounter(record), edDoctorId = record.emergency?.find(item => item.encounterId === encounter?.id)?.doctorId;
  const assigned = [edDoctorId, encounter?.responsibleUserId].map(id => id && allDoctors.find(person => person.id === id)).find(Boolean);
  // Outside the responsible doctor's day hours the on-call doctor comes first; an ED visit's doctor is on shift.
  const first = edDoctorId || inDayHours(getDemoNow()) ? [assigned, oncall?.person] : [oncall?.person, assigned];
  const candidates = [...first, ...doctors, ...allDoctors.filter(person => oncall && person.wardId === oncall.wardId), ...allDoctors].filter(Boolean);
  const called = oncall ? staffPicker('nu-called-id', 'Doctor notified', candidates, candidates[0]?.id || '', { required: true })
    : field('Called', `<input id="nu-called" data-suggestions="nu-called-list" maxlength="120" autocomplete="off" required value="${h(met ? t(metTeam) : '')}"/><datalist id="nu-called-list">${[...doctors.map(person => person.name), t('On-call doctor'), t(metTeam)].map(name => `<option value="${h(name)}"></option>`).join('')}</datalist>`);
  // The new frequency follows the NEWS2 response: continuous monitoring for a high score, at least hourly otherwise.
  const frequency = met ? 'Every 15 minutes' : news?.risk === 'High' ? 'Continuous' : 'Hourly';
  app.openDialog(met ? 'Call MET' : mode === 'oncall' ? 'Notify doctor' : 'Record escalation', `<form id="nu-escalation-form" class="stack" data-vitals="${h(vitalsId)}">${identity()}<div class="field-grid">${called}${app.timeField('nu-time', mode === 'oncall' ? 'Time notified' : 'Called at', getDemoNow())}</div>${oncall ? `<p class="small">${onCall ? `${h(t('On call now: {name}', { name: onCall.name }))}${onCall.phone ? ` · <b class="consult-phone">${h(onCall.phone)}</b>` : ''} · ` : ''}${h(t('A named doctor gets a work item to review the patient.'))}</p>` : ''}${field('Response (who came, when)', '<input id="nu-response" maxlength="300" autocomplete="off"/>')}${field('Actions and outcome', `<textarea id="nu-actions" rows="3" maxlength="500">${h(actions)}</textarea>`)}${field('New observation frequency', select('nu-frequency', 'New observation frequency', [['', '–'], ...observationFrequencies.map(item => [item, h(frequencyLabel(item))])], frequency))}${errorBox()}</form>`, footer('nu-escalation-form', 'Save escalation'), 'Deterioration');
}
// SIM16 2a: a set that raises the NEWS2 alert opens Notify doctor as soon as it is saved; Cancel leaves the alert banner as before.
export function offerEscalation(patientId, time) {
  const record = app.records().find(item => item.patient.id === patientId), latest = record && latestScoredVitals(record);
  if (!latest || !can() || user()?.role !== 'nurse' || Date.parse(latest.set.time) !== Date.parse(time) || !news2Alert(latest.set.values, app.state.settings || undefined, record.patient, latest.set.time)) return;
  if (nursing().entries.some(item => ['escalation', 'alertAck', 'alertDismissal'].includes(item.kind) && item.vitalsId === latest.set.id && live(item))) return;
  app.state.nursingPatientId = patientId;
  escalationDialog(latest.set.id, 'oncall');
}
function dismissDialog(vitalsId, alert) {
  app.openDialog(alert === 'sepsis' ? 'Dismiss sepsis alert' : newsApplies(current().patient) ? 'Dismiss NEWS2 alert' : 'Dismiss Bedside PEWS alert', `<form id="nu-dismiss-form" class="stack" data-vitals="${h(vitalsId)}" data-alert="${h(alert)}">${identity()}${field('Reason (e.g. not clinically relevant, known chronic hypoxia)', '<textarea id="nu-reason" rows="3" maxlength="500" required></textarea>')}<p class="small muted">${h(t('The alert is hidden for this observation set and its open work items are closed. Your name, the time and the reason are kept in the chart.'))}</p>${errorBox()}</form>`, footer('nu-dismiss-form', 'Dismiss alert'), 'Deterioration');
}
const escalationLabel = (item, time) => t('Escalated by {by} to {called} at {time}', { by: item.by, called: item.called, time });
const escalationNarrative = item => [item.response, item.actions].filter(Boolean).join(' · ');

export function openEscalationResponse(escalationId, patientId = current().patient.id) {
  const escalation = nursing().entries.find(item => item.id === escalationId && item.patientId === patientId && item.kind === 'escalation' && live(item));
  if (!can() || !escalation || !app.records().some(record => record.patient.id === patientId)) return false;
  app.state.nursingPatientId = patientId;
  const narrative = escalationNarrative(escalation);
  app.openDialog('Record medical response', `<form id="nu-response-form" class="stack" data-escalation="${h(escalationId)}">${identity()}<p class="small">${h(escalationLabel(escalation, app.stamp(escalation.calledAt)))}</p>${narrative ? `<p class="small">${h(narrative)}</p>` : ''}<div class="field-grid">${field('Reviewed by', `<input id="nu-reviewer" maxlength="120" autocomplete="off" required value="${h(escalation.called === t(metTeam) ? '' : escalation.called)}"/>`)}${app.timeField('nu-time', 'Reviewed at', getDemoNow())}</div>${field('Medical plan', '<textarea id="nu-plan" rows="3" maxlength="500" required></textarea>')}${errorBox()}</form>`, footer('nu-response-form', 'Save response'), 'Deterioration');
  return true;
}
function dietDialog() {
  const record = current(), diet = currentDiet(entryRows(record), record.patient.id);
  // SIM16 3e: IDDSI food and drink levels live on the diet order (what the kitchen gets); the doctor sees and changes them from here.
  const order = dietOrderText(record), canOrder = canWriteSpecialty('dietOrder', user());
  const orderLine = order ? `<p class="small">${h(t('Diet order'))}: <strong>${h(recordText(order))}</strong>${canOrder ? ` <button type="button" class="text-button" data-spc-edit="${h(kitchenDiet(record).orderId)}">${icon('edit')}${h(t('Edit diet order (IDDSI)'))}</button>` : ''}</p>`
    : canOrder ? `<p class="small muted">${h(t('Texture-modified food and thickened drinks (IDDSI) are set on the diet order.'))} <button type="button" class="text-button" data-spc-new="dietOrder">${icon('plus')}${h(t('Diet order'))}</button></p>` : '';
  // SIM16 decision 12: nil by mouth stops the active diet order, so its reason is asked only then.
  const hasOrder = (record.specialties || []).some(item => item.kind === 'dietOrder' && item.status === 'Active'), npo = diet?.diet === 'Nil by mouth';
  const stopField = hasOrder ? `<div id="nu-stop-field" ${npo ? '' : 'hidden'}>${field('Reason for stopping the diet order', `<input id="nu-stop-reason" maxlength="160" autocomplete="off" required ${npo ? '' : 'disabled'}/>`)}</div>` : '';
  app.openDialog('Diet instruction', `<form id="nu-diet-form" class="stack" ${encounterAttribute()}>${identity()}${orderLine}${field('Diet', select('nu-diet', 'Diet', dietOptions.map(item => [item, h(t(item))]), diet?.diet || dietOptions[0]))}${stopField}${app.timeField('nu-time', 'Applies from', getDemoNow())}${field('Fluid restriction (mL/24 h, optional)', `<input id="nu-fluid-limit" type="number" min="250" max="5000" step="50" value="${h(diet?.fluidLimitMl ?? '')}"/>`)}${field('Note', '<input id="nu-note" maxlength="300" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-diet-form', 'Save'), 'Nursing care');
}
const dismissalOf = (vitalsId, alert) => nursing().entries.filter(item => item.kind === 'alertDismissal' && item.vitalsId === vitalsId && item.alert === alert).at(-1);
const dismissedNote = item => `<p class="small muted">${h(t(item.alert === 'sepsis' ? 'Sepsis alert dismissed by {by} at {time}: {reason}' : newsApplies(app.record().patient) ? 'NEWS2 alert dismissed by {by} at {time}: {reason}' : 'Bedside PEWS alert dismissed by {by} at {time}: {reason}', { by: item.by, time: app.stamp(item.time), reason: item.reason }))}</p>`;
const dismissButton = (vitalsId, alert) => can() ? `<button class="secondary-button" data-nu-dismiss="${h(vitalsId)}|${alert}">${h(t('Dismiss with reason'))}</button>` : '';
const acknowledgeButton = (vitalsId, alert) => can() ? `<button class="secondary-button" data-nu-ack="${h(vitalsId)}|${alert}">${h(t('Acknowledge'))}</button>` : '';
function ownershipLabels({ owner, acknowledgedBy, comment }) {
  return [owner && t('Responsible: {name}', { name: owner }), acknowledgedBy ? t('Acknowledged by {name}', { name: acknowledgedBy }) : t('Not yet acknowledged'), comment].filter(Boolean);
}
function scoreAlert(record, { set, news }) {
  const people = app.state.demoUsers || [], entries = nursing().entries;
  const ownership = alertOwnership(record, set.id, { entries, tasks: app.state.tasks || [], people, alert: 'news2' });
  // A nurse's acknowledgement alone keeps the alert active.
  const { acknowledgedBy } = ownership;
  const person = people.find(item => item.name === acknowledgedBy);
  const reviewed = Boolean(acknowledgedBy) && (!person || ['doctor', 'resident'].includes(person.role));
  const escalation = entries.findLast(item => item.kind === 'escalation' && item.vitalsId === set.id && live(item));
  const response = escalation?.responses?.at(-1);
  // Once a doctor has taken the alert on and any escalation has its response, the header's NEWS2 is enough.
  if (reviewed && (!escalation || response)) return '';
  const status = escalation
    ? [escalationLabel(escalation, app.time(escalation.calledAt)), response ? responseText(response) : t('Medical response not yet recorded')]
    : [t('Not yet escalated')];
  // SIM16 2g: a later incomplete set has no NEWS2, so this score is the last one; say so instead of looking current.
  const newer = (record.vitals || []).filter(item => live(item) && hasVitalSigns(item.values) && Date.parse(item.time) > Date.parse(set.time) && Date.parse(item.time) <= Date.parse(getDemoNow())).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  if (newer) status.unshift(t('Observations {time}: NEWS2 not calculated (incomplete set)', { time: app.time(newer.time) }));
  const details = [
    ...(escalation ? [[escalationNarrative(escalation)]] : []),
    [news.response && t(news.response)],
    ownershipLabels(ownership),
  ].filter(Boolean).map(row => `<p>${row.filter(Boolean).map(h).join(' · ')}</p>`).join('');

  let actions = '';
  // A doctor's acknowledgement does not record the response to an escalation, so that action and dismissal stay.
  if (can()) {
    const next = escalation
      ? `<button class="secondary-button" data-nu-respond="${h(escalation.id)}">${h(t('Record medical response'))}</button>`
      : `<button class="primary-button" data-nu-met="${h(set.id)}">${h(t('Call MET'))}</button><button class="secondary-button" data-nu-oncall="${h(set.id)}">${h(t('Notify doctor'))}</button><button class="secondary-button" data-nu-escalate="${h(set.id)}">${h(t('Record escalation'))}</button>`;
    actions = `<span class="inline-actions">${next}${reviewed ? '' : acknowledgeButton(set.id, 'news2')}${dismissButton(set.id, 'news2')}</span>`;
  }
  return `<div class="feedback ${reviewed ? 'warning' : 'error'} critical-banner score-alert" role="${reviewed ? 'status' : 'alert'}">
    <details><summary title="${h(t('View details'))}">
      <span><strong>${h(news.name)} ${h(news.score)}</strong> · ${h(t(news.risk))} · ${app.time(set.time)}</span>
      ${status.map(label => `<span>· ${h(label)}</span>`).join('')}${icon('chevronDown')}
    </summary>${details}</details>${actions}
  </div>`;
}
export function deteriorationBanner(record) {
  // SIM16 (owner decision 8): escalation prompts are for ward doctors and nurses; others keep the NEWS2 value in the header.
  if (!['doctor', 'resident', 'nurse', 'student'].includes(workingRoleFor(user()))) return '';
  const settings = app.state.settings || undefined, latest = latestScoredVitals(record), parts = [];
  const newsDismissed = latest && dismissalOf(latest.set.id, 'news2');
  if (newsDismissed) parts.push(dismissedNote(newsDismissed));
  else if (latest && news2Alert(latest.set.values, settings, record.patient, latest.set.time)) {
    parts.push(scoreAlert(record, latest));
  }
  // X19: a high set entered late asks whether it was escalated, until an escalation, acknowledgement or dismissal is recorded for it.
  const handled = id => dismissalOf(id, 'news2') || nursing().entries.some(item => ['escalation', 'alertAck'].includes(item.kind) && item.vitalsId === id && live(item));
  for (const set of lateAlertSets(record, settings).filter(item => item.id !== latest?.set.id && !handled(item.id))) {
    const news = earlyWarningScore(set.values, record.patient, set.time);
    parts.push(`<div class="feedback warning critical-banner" role="alert"><span><strong>${h(t(news.name === 'NEWS2' ? 'Late entry: NEWS2 alert' : 'Late entry: Bedside PEWS alert'))}</strong> · ${news.name} ${news.score} · ${h(t(news.risk))} · ${app.stamp(set.time)} · ${h(t('entered {time}', { time: app.stamp(set.recordedAt) }))} · ${h(t('Was this escalated? Record the escalation, or acknowledge or dismiss the alert.'))}</span>${can() ? `<span class="inline-actions"><button class="secondary-button" data-nu-escalate="${h(set.id)}">${h(t('Record escalation'))}</button>${acknowledgeButton(set.id, 'news2')}${dismissButton(set.id, 'news2')}</span>` : ''}</div>`);
  }
  const sepsis = sepsisScreen(record, settings), sepsisDismissed = sepsis && latest && dismissalOf(latest.set.id, 'sepsis');
  if (sepsisDismissed) parts.push(dismissedNote(sepsisDismissed));
  else if (sepsis) {
    const ownership = alertOwnership(record, sepsis.vitalsId, { entries: nursing().entries, tasks: app.state.tasks || [], people: app.state.demoUsers || [], alert: 'sepsis' });
    const findings = sepsis.findings.map(item => item.kind === 'diagnosis' ? item.code : item.kind === 'crp' ? t('CRP {value} mg/L', { value: resultNumber(item.value, item.decimals) }) : t('Lactate {value} mmol/L', { value: resultNumber(item.value, item.decimals) })).join(', ');
    parts.push(`<div class="feedback error critical-banner" role="alert"><span><strong>${h(t('Sepsis screen positive'))}</strong> · NEWS2 ${sepsis.news2} · qSOFA ${sepsis.qsofaScore}/3 · ${h(findings)} · ${ownershipLabels(ownership).map(h).join(' · ')}</span><span class="inline-actions">${app.state.role === 'clinician' && !isCareAssistant(user()) ? `<button class="secondary-button" data-pc-score="qsofa">${h(t('Calculate qSOFA'))}</button>` : ''}${acknowledgeButton(sepsis.vitalsId, 'sepsis')}${latest ? dismissButton(latest.set.id, 'sepsis') : ''}</span></div>`);
  }
  // SIM14 2O2/3K2/3K6: a finding the doctor must hear about now, with the escalation to record that they were told.
  const missing = !record.restricted && urineHours(record, nursing().entries, new Date(Date.parse(getDemoNow()) - 3600000).toISOString()).at(-1);
  if (missing && missing.volume === undefined) parts.push(`<div class="feedback warning critical-banner" role="alert"><strong>${h(t('Missing urine entry'))} · ${app.time(missing.time)}</strong>${canCare() ? button('Record intake or output', `data-nu-fluid="${h(record.patient.id)}"`) : ''}</div>`);
  for (const alert of record.restricted ? [] : doctorAlerts(record, nursing().entries)) {
    const values = alert.set.values, reading = alert.key === 'urine' ? `${decimalText(alert.set.volume)} mL/h` : alert.key === 'systolic' ? `${values.systolic}/${values.diastolic} mmHg` : `${decimalText(values.capillaryGlucose)} mmol/L`;
    parts.push(`<div class="feedback error critical-banner" role="alert"><span><strong>${h(t(alert.label))}</strong> · ${h(reading)} · ${app.time(alert.set.time)} · ${h(t('Inform the doctor now.'))}</span>${can() ? `<span class="inline-actions"><button class="secondary-button" data-nu-oncall="${h(alert.set.id)}">${h(t('Notify doctor'))}</button><button class="secondary-button" data-nu-escalate="${h(alert.set.id)}">${h(t('Record escalation'))}</button></span>` : ''}</div>`);
  }
  return parts.join('');
}
// Planned rounds missed with no vital signs since (overdueObservations in model.js); without planned times, the NEWS2 minimum frequency.
// Staff who cannot record observations see one muted line.
export function overdueObservationsBanner(record) {
  const overdue = !record.restricted && activeEncounter(record) && overdueObservations(record);
  if (!overdue) return '';
  const text = `<strong>${h(t('Observations overdue'))}</strong> · ${h(overdueText(overdue))}`;
  if (!canCare() || !allows(user(), 'recordVitals')) return `<p class="small muted">${text}</p>`;
  return `<div class="feedback warning critical-banner" role="status"><span>${text}</span><span class="inline-actions"><button class="secondary-button" data-vitals="now" data-vitals-unscheduled data-dose-patient="${h(record.patient.id)}">${h(t('Record observations'))}</button><button class="secondary-button" data-nu-not-done>${h(t('Mark not done'))}</button></span></div>`;
}
const overdueText = overdue => overdue.hours ? t('Last observations {time}; due at least every {hours} h', { time: app.stamp(overdue.last), hours: overdue.hours }) : t('{count} planned rounds missed since {time}', { count: overdue.count, time: app.stamp(overdue.since) });
function notDoneDialog() {
  const overdue = overdueObservations(current());
  if (!overdue) return app.render();
  app.openDialog('Mark observations not done', `<form id="nu-not-done-form" class="stack" data-since="${h(overdue.since)}" data-count="${overdue.count}">${identity()}<p>${h(overdueText(overdue))}</p>${field('Reason', `<input id="nu-reason" data-suggestions="nu-not-done-reasons" maxlength="500" autocomplete="off" required/><datalist id="nu-not-done-reasons">${['Patient refused', 'Patient absent', 'Patient asleep'].map(item => `<option value="${h(t(item))}"></option>`).join('')}</datalist>`)}<p class="small muted">${h(t('Covers only the observations missed so far. The warning returns if the next ones are missed. Your name, the time and the reason are kept in the chart.'))}</p>${errorBox()}</form>`, footer('nu-not-done-form', 'Mark not done'), 'Nursing care');
}

// ---- Nurse Tasks: care-plan interventions and device reminders of one patient ----
const todaysSlots = record => taskEntriesOf(record, 'problem').filter(item => item.status === 'Active').flatMap(problem => interventionSlots(problem, nursing().entries, balanceDay('00:00').from, balanceDay('00:00').to, record.vitals, { includeOverdue: true }));
export const nursingOpenCount = record => preparations(record, true).filter(row => !row.fasting).length + todaysSlots(record).filter(slot => !slot.done && Date.parse(slot.at) <= Date.parse(getDemoNow())).length + taskEntriesOf(record, 'device').filter(item => !item.removedAt).reduce((sum, device) => sum + deviceStatus(device).due.length, 0);
export function nursingTaskSection(record) {
  const problems = taskEntriesOf(record, 'problem').filter(item => item.status === 'Active'), slots = todaysSlots(record), devices = taskEntriesOf(record, 'device').filter(item => !item.removedAt);
  const preparation = preparationList(preparations(record, true), true);
  if (!problems.length && !devices.length) return preparation;
  const id = h(record.patient.id);
  const renderSlot = slot => {
    const state = slot.done ? ['given', 'Done'] : Date.parse(slot.at) < Date.parse(getDemoNow()) ? ['missed', 'Overdue'] : ['planned', 'Due'];
    const label = t(interventionById(slot.interventionId).label);
    return `<button class="dose-chip ${state[0]}" ${slot.done || !canCare() || !mayPerform(slot.interventionId) ? 'disabled' : performAttributes(slot.problemId, slot.interventionId, slot.at, record.patient.id, true)} aria-label="${h(t('{label} {time}: {status}', { label, time: slotTime(slot.at), status: t(state[1]) }))}">${slotTime(slot.at)} · ${h(label)}</button>`;
  };
  const recurring = Map.groupBy(slots, slot => `${slot.problemId}|${slot.interventionId}`);
  const recordAction = (problemId, interventionId) => canCare() && mayPerform(interventionId)
    ? button(interventionId === 'neuro-obs' ? 'Record observations' : 'Record intervention now', performAttributes(problemId, interventionId, getDemoNow(), record.patient.id, true)) : '';
  const chips = [...recurring.values()].map(group => {
    const { problemId, interventionId } = group[0];
    const problem = problems.find(item => item.id === problemId);
    return interventionSlotGroup(group, renderSlot, { label: t(interventionById(interventionId).label),
      action: group.length > 3 ? recordAction(problemId, interventionId) : '',
      nextAfterWindow: group.length > 3 ? nextInterventionSlot(problem, interventionId, nursing().entries, getDemoNow(), record.vitals) : null,
    });
  }).join('');
  const recordNow = problems.flatMap(problem => problem.interventions.filter(planned => !planned.dueAt && (recurring.get(`${problem.id}|${planned.id}`)?.length || 0) <= 3).map(planned => {
    const action = recordAction(problem.id, planned.id);
    return action ? `<li><span>${h(t(interventionById(planned.id).label))}</span>${action}</li>` : '';
  })).join('');
  const reminders = devices.map(device => { const status = deviceStatus(device); return status.due.length ? `<li><button class="dose-chip missed" ${can() ? `data-nu-check="${h(device.id)}" data-nu-patient="${id}"` : 'disabled'}>${h(status.due.map(item => t(item.label)).join(' · '))}</button><span><strong>${h(t(status.type.label))}</strong> · ${h(deviceText(device, device.site))} · ${h(t('day {day}', { day: Math.floor(status.days) + 1 }))}</span></li>` : ''; }).join('');
  const balance = fluidBalance(record, nursing().entries, balanceDay(dayStart()).from, getDemoNow(), true);
  return preparation + `<div class="task-section"><h3>${h(t('Nursing care plan'))}</h3>${chips ? `<div class="nu-task-slots">${chips}</div>` : `<p class="small muted">${h(t('No planned interventions today.'))}</p>`}${recordNow ? `<ul>${recordNow}</ul>` : ''}</div>${reminders ? `<div class="task-section"><h3>${h(t('Lines and devices'))}</h3><ul>${reminders}</ul></div>` : ''}<p class="small muted">${h(Object.keys(balance.byRoute).length ? t('Fluid balance since {time}: in {intake} mL · out {output} mL · net {net} mL', { time: app.time(balanceDay(dayStart()).from), intake: balance.intake, output: balance.output, net: signed(balance.net) }) : t('No fluid intake or output recorded since {time}.', { time: app.time(balanceDay(dayStart()).from) }))}</p>`;
}
export const handoverButton = () => `<button class="secondary-button" data-nu-handover>${h(t('Handover summary'))}</button>`;
// The handover of every patient on the Tasks list, each with its own save.
function handoverAll() {
  const ids = [...new Set([...app.root.querySelectorAll('.task-patient [data-patient]')].map(item => item.dataset.patient))];
  const ward = taskWard() || departments.flatMap(item => item.wards).find(item => item.id === app.state.wardId)?.label, context = { teams: app.state.teams || [], assignments: app.state.assignments || [] };
  const unassigned = app.records().filter(record => !ids.includes(record.patient.id) && record.patient.location.setting === 'Inpatient' && record.patient.location.ward === ward && !careTeamFor(record.patient.id, context).some(person => person.role === 'nurse')).map(record => record.patient.id);
  const parts = [...ids, ...unassigned].map(id => app.records().find(item => item.patient.id === id)).filter(Boolean).map(record => `<section class="nursing-handover"><div class="spread wrap"><h3>${h(record.patient.name)}${unassigned.includes(record.patient.id) ? ` <span class="badge amber">${h(t('No nurse assigned'))}</span>` : ''}</h3>${canWrite('nursing') && encounterOf(record) ? button('Save as nursing note', `data-nu-summary="handover" data-nu-patient="${h(record.patient.id)}"`) : ''}</div>${handoverHtml(shiftSections(record), record)}</section>`).join('');
  app.openDialog('Shift handover summary', `<p class="small muted">${h(t('Compiled from data recorded since the shift started at {time}.', { time: app.time(shiftStart()) }))}</p>${parts || `<p class="empty">${h(t('No inpatients in this list.'))}</p>`}`, '', 'Tasks');
}

// ---- Note editor dictation (the organisation's speech model, server/ehr-ai.mjs) ----
// The button lives in views.js so any editor can offer it. A click records from the microphone; the next click stops,
// sends the recording to the server for transcription and adds the text to the field.
export { dictationButton } from './views.js';
let listening = null;
// Spoken observations record the nurse's own voice, not the conversation: asked once per page instead of at every bed.
let ownVoiceAgreed = false;
const confirmOwnVoice = () => (ownVoiceAgreed ||= window.confirm(t('Send your voice to the speech service for transcription? Use fictional data only.')));
const setDictateLabel = (button, label) => { button.setAttribute('aria-label', t(label)); button.title = t(label); };
// A recording whose field is gone or locked is thrown away, not transcribed.
function cancelDictation() {
  if (!listening) return;
  listening.cancelled = true;
  listening.recorder.stop();
}
async function dictate(button) {
  if (button.disabled || button.closest('[inert], [aria-busy="true"]')) return;
  if (listening?.button === button) { listening.recorder.stop(); return; }
  cancelDictation();
  const target = document.getElementById(button.dataset.nuDictate);
  if (!target || target.disabled || target.readOnly || target.closest('dialog:not([open])')) return;
  const status = document.getElementById(`${target.id}-dictation-status`);
  const message = text => { if (status) status.textContent = text; };
  const available = () => target.isConnected && button.isConnected && !target.disabled && !target.readOnly
    && !target.closest('dialog:not([open]), [inert], [aria-busy="true"]');
  const patientId = target.closest('[data-patient-id]')?.dataset.patientId || app.record()?.patient.id;
  if (!patientId || !(target.hasAttribute('data-dictation-own-voice') ? confirmOwnVoice() : confirmRecording())) return;
  let stream;
  button.disabled = true;
  message(t('Requesting microphone access…'));
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32000 }), chunks = [];
    const session = { recorder, button, cancelled: false };
    session.observer = new MutationObserver(() => { if (!available() && listening === session) cancelDictation(); });
    for (const surface of [app.root, app.dialog]) session.observer.observe(surface, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'inert', 'aria-busy', 'disabled', 'readonly'] });
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = async () => {
      listening = null;
      session.observer.disconnect();
      stream.getTracks().forEach(track => track.stop());
      button.setAttribute('aria-pressed', 'false'); setDictateLabel(button, 'Dictate');
      if (session.cancelled || !available()) { message(''); return; }
      const audio = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      if (!audio.size) { message(t('No speech was detected. Try dictation again.')); return; }
      button.disabled = true;
      message(t('Writing down the dictation…'));
      try {
        // Where Format with AI is offered, the server also recognises a recorded visit and drafts the entry for that document.
        const result = await app.api('ai/transcribe', { patientId, recordingConsent: true, audio: await audioBase64(audio), type: audio.type, language: getLanguage(), ...aiDocument(target) });
        if (!available()) return;
        if (result.conversation) { offerVisitDraft(target, status, result.draft); return; }
        const { text } = result;
        if (!text) { message(t('No speech was detected. Try dictation again.')); return; }
        target.value = `${target.value}${target.value && !/\s$/.test(target.value) ? ' ' : ''}${text}`;
        target.dispatchEvent(new Event('input', { bubbles: true }));
        message(t('Dictation stopped. Review the text before saving.'));
      } catch (error) {
        message(t(error.message));
      } finally { button.disabled = false; }
    };
    listening = session;
    recorder.start();
    button.setAttribute('aria-pressed', 'true'); setDictateLabel(button, 'Stop dictation');
    message(t('Listening. Speak into your microphone.'));
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    message(t(error?.name === 'NotAllowedError' ? 'Allow microphone access in your browser settings, then try dictation again.'
      : error?.name === 'NotFoundError' ? 'No microphone is available. Connect a microphone and try again.'
      : 'Dictation could not start. Check microphone permissions and try again.'));
  } finally { button.disabled = false; }
}

export const vitalSignsFor = () => configuredVitalSigns(nursing().config);

// The flowsheet's time header sits in a horizontal scroller, so CSS alone lets it scroll away with the page. Its sticky offset
// is how far the scroller's top has passed under the sticky chart header (the whole chart head from tablet up, the top bar on phones).
let observedOverview, labelObserver;
export function syncFlowsheetHeaders() {
  const panel = document.querySelector('.flowsheet-panel');
  const overview = panel?.querySelector('.fs-overview');
  if (observedOverview !== overview) {
    labelObserver?.disconnect();
    observedOverview = overview;
    if (overview) {
      labelObserver ??= new ResizeObserver(entries => entries.forEach(({ target }) => fitFlowsheetLabels(target)));
      labelObserver.observe(overview);
    }
  }
  if (!panel) return;
  const head = document.querySelector('.chart-head')?.getBoundingClientRect(), top = head?.height ? head.bottom : document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
  panel.style.setProperty('--fs-top', Math.max(0, Math.round(top)) + 'px');
  const scroller = panel.querySelector('.flowsheet-scroll');
  if (scroller) {
    if (mountTable) {
      mountTable(scroller);
      mountTable = null;
    }
    const bar = panel.querySelector('.fs-scrollbar');
    panel.style.setProperty('--flowsheet-stick', Math.max(0, Math.round(top + bar.offsetHeight - scroller.getBoundingClientRect().top)) + 'px');
  }
}

function graphAnchor(view) {
  if (view.cursor) return view.cursor;
  if (!view.offset) return null;
  const period = flowsheetRanges[view.range].hours * 3600000;
  return new Date(Date.parse(view.until) + (view.offset - 0.5) * period).toISOString();
}

function zoomFlowsheet(view, range, anchor) {
  view.range = range;
  view.offset = flowsheetOffset(range, anchor, view.until);
}

// Drag relative to the starting position so small moves accumulate. The wheel
// covers larger distances while dragging retains five-minute precision.
function installFlowsheetPan(root) {
  let drag, frame, swipe, buffer, settle;
  function draw(panel, view) {
    frame = null;
    if (!panel.isConnected) { buffer = null; return; }
    const span = flowsheetWindow(view.range, view.offset, view.until);
    if (!view.offset) {
      buffer = null;
      panel.outerHTML = renderFlowsheet();
      syncFlowsheetHeaders();
      return;
    }
    if (buffer?.panel !== panel || Date.parse(span.from) < buffer.from || Date.parse(span.to) > buffer.to) {
      const height = panel.offsetHeight;
      buffer = {};
      const html = renderFlowsheet(buffer);
      panel.outerHTML = html;
      buffer.panel = root.querySelector('.flowsheet-panel');
      buffer.panel.style.minHeight = height + 'px';
      buffer.move = buffer.bind(buffer.panel);
    }
    buffer.move(span);
    if (panel !== buffer.panel) syncFlowsheetHeaders();
    // An intervening navigation, chart update or patient switch replaces the
    // panel. Never restore the old gesture over the newly rendered chart.
    settle = setTimeout(() => {
      const current = buffer?.panel;
      buffer = null;
      if (!current?.isConnected) return;
      current.outerHTML = renderFlowsheet();
      syncFlowsheetHeaders();
    }, 140);
  }
  function pan(delta, gesture) {
    const view = ui();
    if (!view.firstOffset) return false;
    const { hours, wheelMinutes } = flowsheetRanges[view.range];
    const steps = hours * 60 / 5;
    const signed = newestFirst() ? -delta : delta;
    const next = gesture ? (gesture.offset + signed / gesture.width) * steps
      : view.offset * steps + Math.sign(signed) * wheelMinutes / 5;
    const offset = Math.max(view.firstOffset, Math.min(0, Math.round(next) / steps));
    if (offset === view.offset) return false;
    view.offset = offset;
    view.cursor = null;
    clearTimeout(settle);
    if (!frame) {
      const panel = root.querySelector('.flowsheet-panel');
      frame = requestAnimationFrame(() => draw(panel, view));
    }
    return true;
  }
  const area = target => target.closest('.fs-plot, .fs-empty');
  root.addEventListener('wheel', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
    const target = event.target;
    if (!horizontal && !event.shiftKey) { swipe = null; return; }
    const delta = horizontal ? event.deltaX : event.deltaY;
    // The pointer stays put during a touchpad swipe. Rows disappearing out of
    // the time window can leave it on the footer or the blank workspace below.
    // Keep that surface scrollable, including on the return swipe.
    if (!target.closest('.flowsheet-panel')) {
      if (!target.matches('main, #workspace')) return;
      const panel = target.querySelector('.flowsheet-panel');
      if (!panel) return;
      const box = panel.getBoundingClientRect();
      if (event.clientY < box.bottom || event.clientX < box.left || event.clientX > box.right) return;
    }
    const view = ui();
    if (!view.firstOffset || !delta || view.mode !== 'graph') return;
    // Claim a horizontal gesture from its first pixel. Later events can be
    // non-cancelable, but the timeline still needs each of their deltas.
    if (event.cancelable) event.preventDefault();
    const pixelsPerStep = 32;
    if (event.shiftKey || event.deltaMode || Math.abs(delta) >= pixelsPerStep) {
      swipe = null;
      pan(delta);
      return;
    }
    // Integrate small two-finger movements like a drag, retaining sub-step
    // motion across frames. Reversing at an edge starts moving immediately.
    if (!swipe || swipe.range !== view.range || swipe.context !== view.context ||
        event.timeStamp - swipe.time > 200 || swipe.delta * delta < 0 || swipe.last !== view.offset) {
      const { hours, wheelMinutes } = flowsheetRanges[view.range];
      swipe = { context: view.context, range: view.range, offset: view.offset, delta: 0,
        width: pixelsPerStep * hours * 60 / wheelMinutes };
    }
    swipe.time = event.timeStamp;
    swipe.delta += delta;
    pan(swipe.delta, swipe);
    swipe.last = view.offset;
  }, { passive: false });
  root.addEventListener('pointerdown', event => {
    const target = area(event.target);
    if (!target || !event.isPrimary || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, offset: ui().offset, width: target.clientWidth };
  });
  root.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const delta = drag.x - event.clientX;
    if (!drag.moving) {
      if (Math.abs(delta) < 5) return;
      if (Math.abs(event.clientY - drag.y) > Math.abs(delta)) { drag = null; return; }
      // Capture only after a deliberate drag so a click still opens its reading.
      root.setPointerCapture(event.pointerId);
      root.classList.add('fs-dragging');
      drag.moving = true;
    }
    pan(delta, drag);
  });
  const finish = event => {
    if (event.pointerId !== drag?.id) return;
    root.classList.remove('fs-dragging');
    drag = null;
  };
  root.addEventListener('pointerup', finish);
  root.addEventListener('pointercancel', finish);
  root.addEventListener('lostpointercapture', finish);
}

export function installNursing(context) {
  app = context;
  useDictationSetting(() => app.state.voiceModel);
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./nursing.css', import.meta.url).href }));
  globalThis.addEventListener('scroll', syncFlowsheetHeaders, { capture: true, passive: true });
  globalThis.addEventListener('resize', syncFlowsheetHeaders);
  installFlowsheetPan(app.root);
  const click = event => {
    if (event.target.closest('[data-nu-home]')) {
      const record = app.record(), readings = homeReadings(record);
      if (readings.length) app.openDialog('Home measurements', identity(record) + homeMeasurements(readings, app.stamp), '', 'Patient portal');
      return;
    }
    const target = event.target.closest('[data-nu-fasting], [data-nu-care-handover], [data-nu-tab], [data-nu-urine], [data-nu-problem], [data-nu-plan], [data-nu-perform], [data-nu-evaluate],[data-nu-device], [data-nu-check], [data-nu-remove], [data-nu-fluid], [data-nu-fluid-day], [data-nu-error], [data-nu-summary], [data-nu-summary-draft], [data-nu-send-discharge], [data-nu-range], [data-nu-shift], [data-nu-plan-ahead], [data-nu-track], [data-nu-cursor], [data-nu-mode], [data-nu-config], [data-nu-targets], [data-nu-handover], [data-nu-dictate], [data-nu-met], [data-nu-escalate], [data-nu-dismiss], [data-nu-not-done], [data-nu-respond], [data-nu-diet], [data-nu-oncall], [data-nu-ack], [data-nu-correct], [data-nu-plan-removal], [data-nu-education], [data-nu-fall], [data-nu-fall-incident], [data-nu-fall-notify]');
    if (!target) return;
    const { dataset } = target, view = ui();
    if (dataset.nuFasting) {
      const order = app.state.serviceOrders.find(item => item.id === dataset.nuFasting && item.patientId === dataset.nuPatient);
      if (order) return app.saveChange(`service-orders/${encodeURIComponent(order.id)}/fasting`, { expectedVersion: order.version, done: !order.fasting }, 'Preparation updated.');
      return;
    }
    if (dataset.nuSummaryDraft !== undefined) return submit(app.dialog.querySelector('#nu-summary-form'), 'Draft');
    if (dataset.nuPatient || dataset.nuFluid || !target.closest('dialog')) app.state.nursingPatientId = dataset.nuPatient || dataset.nuFluid || app.state.patientId;
    if (dataset.nuUrine) return app.saveChange(`nursing/patients/${encodeURIComponent(current().patient.id)}/urine-monitoring`, { enabled: dataset.nuUrine === 'start', encounterId: dataset.stay }, dataset.nuUrine === 'start' ? 'Hourly urine monitoring started' : 'Hourly urine monitoring stopped');
    if (dataset.nuDictate) return dictate(target);
    if (dataset.nuMet || dataset.nuEscalate || dataset.nuOncall) return escalationDialog(dataset.nuMet || dataset.nuEscalate || dataset.nuOncall, dataset.nuMet ? 'met' : dataset.nuOncall ? 'oncall' : '');
    if (dataset.nuAck) return acknowledgeDialog(...dataset.nuAck.split('|'));
    if (dataset.nuCorrect) return correctDialog(dataset.nuCorrect);
    if (dataset.nuEducation !== undefined) return educationDialog();
    if (dataset.nuFall !== undefined) return fallDialog();
    if (dataset.nuFallIncident || dataset.nuFallNotify) {
      const record = current(), fall = nursing().entries.find(item => item.id === (dataset.nuFallIncident || dataset.nuFallNotify)), facts = fallText(record, fall, true);
      if (dataset.nuFallIncident) return reportDialog(true, { typeId: 'inc-fall', time: fall.time, description: facts, fallId: fall.id });
      return escalationDialog(fall.vitalsId || latestSet(record).id, 'oncall', facts.slice(0, 500));
    }
    if (dataset.nuPlanRemoval) { const device = nursing().entries.find(item => item.id === dataset.nuPlanRemoval); return taskDialog(null, { source: { deviceId: device.id }, patientId: device.patientId, label: t('Remove device: {device} ({site})', { device: t(deviceType(device.typeId).label), site: deviceText(device, device.site) }), body: '' }); }
    if (dataset.nuDismiss) return dismissDialog(...dataset.nuDismiss.split('|'));
    if (dataset.nuNotDone !== undefined) return notDoneDialog();
    if (dataset.nuRespond) return openEscalationResponse(dataset.nuRespond);
    if (dataset.nuDiet !== undefined) return dietDialog();
    if (dataset.nuTab) { view.tab = dataset.nuTab; return app.render(); }
    if (dataset.nuRange) {
      if (dataset.nuRange !== view.range) zoomFlowsheet(view, dataset.nuRange, graphAnchor(view));
      return app.render();
    }
    if (dataset.nuPlanAhead !== undefined) {
      view.ahead = !view.ahead;
      if (!view.ahead && Date.parse(view.cursor) > Date.parse(view.until)) view.cursor = null;
      return app.render();
    }
    if (dataset.nuTrack || dataset.nuCursor !== undefined) {
      const keyboard = dataset.nuTrack && event.detail === 0;
      const dot = event.target.closest('[data-nu-point]');
      view.cursor = dot ? dot.dataset.nuPoint : dataset.nuTrack && !keyboard ? nearestReading(target, event.clientX) : dataset.nuCursor || null;
      if (dot?.classList.contains('fs-zoom')) {
        view.ahead = false;
        zoomFlowsheet(view, '1h', view.cursor);
      }
      const step = dataset.nuStep || (keyboard && '-1');
      app.render();
      if (!view.cursor) app.root.querySelector('.fs-inspect')?.focus({ preventScroll: true });
      if (step) {
        const next = app.root.querySelector(`[data-nu-step="${step}"]:enabled`) || app.root.querySelector('[data-nu-step]:enabled, .fs-select [data-nu-cursor=""]:enabled');
        next?.focus({ preventScroll: true });
      }
      return;
    }
    if (dataset.nuShift) { view.cursor = null; view.offset = dataset.nuShift === '0' ? 0 : Math.max(view.firstOffset, Math.min(0, view.offset + Number(dataset.nuShift))); return app.render(); }
    if (dataset.nuMode) {
      if (view.mode === dataset.nuMode) return;
      if (dataset.nuMode === 'table') {
        if (Date.parse(view.cursor) > Date.parse(view.until)) view.cursor = null;
        view.tableAnchor = graphAnchor(view);
        view.tableSkip = view.tableCount = view.fromLatest = 0;
      } else {
        const scroller = app.root.querySelector('.flowsheet-scroll');
        const anchor = scroller && tableFocus(scroller, view);
        if (anchor !== graphAnchor(view)) {
          view.cursor = null;
          zoomFlowsheet(view, view.range, anchor);
        }
      }
      view.mode = dataset.nuMode;
      return app.render();
    }
    if (dataset.nuFluidDay) { view.fluidDay = dataset.nuFluidDay === '0' ? 0 : Math.min(0, view.fluidDay + Number(dataset.nuFluidDay)); return app.render(); }
    if (dataset.nuHandover !== undefined) return handoverAll();
    if (dataset.nuCareHandover) { const [problemId, interventionId, at] = dataset.nuCareHandover.split('|'); return taskDialog(null, { source: { problemId, interventionId, at }, label: t('Overdue care: {activity}', { activity: t(interventionById(interventionId).label) }), body: t('Unperformed activity due at {time}; review and carry forward to the next shift.', { time: app.stamp(at) }) }); }
    if (dataset.nuConfig !== undefined) return configDialog();
    if (dataset.nuTargets !== undefined) return targetsDialog();
    if (dataset.nuFluid) return fluidDialog();
    if (dataset.nuError) return confirm(t('Mark this entry as entered in error? It stays in the chart, crossed out.')) && app.saveChange(`nursing/entries/${dataset.nuError}/error`, {}, 'Marked as entered in error.');
    if (dataset.nuSummary) return summaryDialog(dataset.nuSummary);
    if (dataset.nuSendDischarge !== undefined) return sendDischargeDialog();

    if (dataset.nuProblem !== undefined) return problemDialog(dataset.nuProblem || undefined);
    if (dataset.nuPlan) return problemDialog(undefined, nursing().entries.find(item => item.id === dataset.nuPlan));
    if (dataset.nuPerform) { const [problemId, interventionId, at] = dataset.nuPerform.split('|'); return performDialog(problemId, interventionId, at); }
    if (dataset.nuEvaluate) return evaluateDialog(dataset.nuEvaluate);
    if (dataset.nuDevice !== undefined) return deviceDialog();
    if (dataset.nuCheck) return checkDialog(dataset.nuCheck);
    if (dataset.nuRemove) return removeDialog(dataset.nuRemove);
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('close', cancelDictation);
  app.dialog.addEventListener('submit', cancelDictation, true);
  globalThis.addEventListener('pagehide', cancelDictation);
  app.root.addEventListener('change', event => { if (event.target.id === 'nu-specialty') { ui().specialty = event.target.value; app.render(); } });
  app.dialog.addEventListener('change', event => {
    const { target } = event;
    if (target.id === 'nu-diagnosis') { app.dialog.querySelector('#nu-safety-context').hidden = target.value !== 'ND-SUI'; const interventions = suggestInterventions([target.value]); for (const box of app.dialog.querySelectorAll('[name="nu-int"]')) box.checked = interventions.includes(box.value); updateOutcomes(); }
    // A free-text diagnosis replaces the catalogue one, so its pre-ticked suggestions no longer apply.
    if (target.id === 'nu-diagnosis-text' && target.value.trim() && !target.dataset.cleared) { target.dataset.cleared = '1'; for (const box of app.dialog.querySelectorAll('[name="nu-int"], [name="nu-outcome"]')) box.checked = false; updateOutcomes(); }
    // Only goals the nurse ticked or unticked survive a change of diagnosis; suggested ones follow the interventions.
    if (target.name === 'nu-outcome') target.dataset.touched = '';
    if (target.name === 'nu-int') updateOutcomes();
    if (target.matches('[data-nu-timing], [name="nu-int"], #nu-diagnosis, #nu-diagnosis-text')) {
      for (const row of app.dialog.querySelectorAll('#nu-problem-form .nursing-plan-row')) {
        const selected = row.querySelector('[name="nu-int"]')?.checked ?? true;
        row.querySelector('[data-nu-due]').hidden = !selected || row.querySelector('[id^="nu-every-"]').value !== 'once';
      }
    }

    if (target.id === 'nu-site' && app.dialog.querySelector('#nu-replaces')) {
      const match = sameSiteDevices(devicesInPlace(current()), target.value)[0], note = app.dialog.querySelector('#nu-same-site');
      if (match) app.dialog.querySelector('#nu-replaces').value = match.id;
      note.hidden = !match;
      note.textContent = match ? t('{device} is already in place at this site. It is chosen under “Replaces”; clear the choice if both stay in place.', { device: t(deviceType(match.typeId).label) }) : '';
    }
    if (target.id === 'nu-type' && app.dialog.querySelector('#nu-checklist')) { const type = deviceType(target.value); app.dialog.querySelector('#nu-checklist').innerHTML = checklist(type); app.dialog.querySelector('#nu-device-plan').innerHTML = devicePlan(type); app.dialog.querySelector('#nu-every').value = type.checkHours; app.dialog.querySelector('#nu-change').value = decimalText(changeDays(type)); app.dialog.querySelector('#nu-tube').hidden = type.id !== 'ngt'; }
    if (target.dataset.nuSection) {
      const editor = app.dialog.querySelector('#nu-summary-text');
      if (editor.value !== app.state.nursingSummary.generated && !confirm(t('Replace your edits with the selected sections?'))) target.checked = !target.checked;
      else composeSummary();
    }
    if (target.id === 'nu-intervention' && app.dialog.querySelector('#nu-position-field')) { app.dialog.querySelector('#nu-position-field').hidden = target.value !== 'reposition'; app.dialog.querySelector('#nu-eaten-field').hidden = target.value !== 'food-chart'; }
    if (target.id === 'nu-diet' && app.dialog.querySelector('#nu-stop-field')) { const stop = app.dialog.querySelector('#nu-stop-field'); stop.hidden = target.value !== 'Nil by mouth'; stop.querySelector('input').disabled = stop.hidden; }
    if (target.id === 'nu-route') { const drain = app.dialog.querySelector('#nu-drain-field'); if (drain) drain.hidden = target.value !== 'out|Drain'; app.dialog.querySelector('#nu-bristol-field').hidden = !target.value.endsWith('|Stool'); if (!target.value.endsWith('|Stool')) app.dialog.querySelector('#nu-bristol').value = ''; const meal = target.value === 'in|Meal'; app.dialog.querySelector('#nu-meal-fields').hidden = !meal; app.dialog.querySelector('#nu-volume').closest('label').hidden = meal; }
  });
  app.dialog.addEventListener('submit', event => {
    if (!(event.target.id || '').startsWith('nu-')) return;
    event.preventDefault();
    submit(event.target);
  });
}
