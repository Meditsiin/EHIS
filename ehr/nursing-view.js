// R6 browser views: Nursing care (care plan, devices, fluid balance, handover) and the Flowsheet, plus the nurse Tasks
// section, the shift handover dialog, dictation in the note editor and the intensive care fluid-balance panel.
// installNursing receives the app helpers once; the render functions return HTML for app.js and or-icu-view.js to place.
import { t, recordText, getLanguage } from './i18n.js';
import { audioBase64 } from './audio.js';
import { aiDocument, confirmRecording, offerVisitDraft } from './ai.js';
import { plainText } from './rich-text.js';
import { parseDateInput, dateInputPattern } from './date-input.js';
import { mayCompileNote } from './note-access.js';
import { writableTypes } from './chat-actions.js';
import { documentationType } from './documents.js';
import { nursingAssessments } from './history-sections.js';
import { noteNarrative } from './anamnesis.js';
import { staffPicker } from './staff-search.js';
import { getDemoNow, tallinnDate, tallinnTimeToISO, earlyWarningScore, newsApplies, overdueObservations, vitalSigns } from './model.js';
import { allows } from './permissions.js';
import { activeEncounter, encounterRows } from './adt.js';
import { isAdmin, careTeamFor } from './care-teams.js';
import {
  canNurse, assessmentItems, nursingDiagnoses, nursingInterventions, nursingOutcomes, evaluationRatings, nursingSpecialties, intervalChoices, diagnosisById, interventionById, outcomeById,
  suggestDiagnoses, suggestInterventions, suggestOutcomes, deviceTypes, deviceType, demoDevice, removalReasons, deviceStatus, fluidRoutes, fluidBalance, balanceDay, currentShift, hourlyBalance,
  interventionSlots, deviceUse, checkProblem, checkPerformed, checkEvaluation, checkDevice, checkDeviceCheck, checkRemoval, checkFluid, checkEscalation, metTeam, observationFrequencies,
  flowsheetRows, flowsheetRanges, flowsheetWindow, flowsheetOffset, flowsheetBalances, flowsheetObservations, flowsheetTrend, rowPoints, medicationRows, limitFields, seedNursingConfig, configuredVitalSigns, checkNursingConfig, handoverSections, nursingDischargeSections,
  canPlanCare, mobilityDiagnosis, checkMedicalResponse, dietOptions, checkDiet, currentDiet,
  canRegisterDevice, krtAccesses, siteAppearances, tipStates, checkDeviceCorrection, sameSiteDevices, checkAcknowledgement, checkEducation, educationRecipients, teachBackResults,
  targetSigns, targetVitalSigns, observationTargetsValue, obstetricRows, obstetricChart, reflexMonitoring, doctorAlerts, urinePlan, suggestUrineMonitoring, urineHours, urineThreshold,
} from './nursing.js';
import { ctgRecord, canAddEntry } from './specialties.js';
import { taskDialog, observationSchedule, taskWard } from './patient-case-view.js';
import { monitoringReview } from './monitoring-review-view.js';
import { canDocumentTheatre, openStatuses } from './or-icu.js';
import { closedServiceStatuses, hasFastingCheck } from './orders.js';
import { departments } from './wards.js';
import { news2Alert, latestScoredVitals, lateAlertSets, sepsisScreen, alertOwnership } from './deterioration.js';
import { consultationOrigin, consultationRoute } from './consultation-coverage.js';
import { chartOrder, chartSettingsFor } from './medication-chart.js';
import { getStaffItems } from './staff.js';
import { workItemTestIds } from './lab-results.js';
import { flowsheetPanel, nearestReading, fitFlowsheetLabels, tableFocus } from './flowsheet-view.js';
import { homeMeasurements } from './home-measurements.js';
import { actionMenu, addButton, h, r, richText, field, select, searchableSelect, footer, errorBox, showError, value, panel, decimal, decimalText, decimalInput, useDictationSetting, icon } from './views.js';

let app = null;
const nursing = () => app.state.nursing || { entries: [], config: seedNursingConfig };
const ui = () => { app.state.nursingUi ||= { tab: 'plan', specialty: 'all', range: '24h', offset: 0, mode: 'graph', fluidDay: 0 }; return app.state.nursingUi; };
const user = () => app.state.currentUser;
const can = () => canNurse(user());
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
const live = item => item.status !== 'Entered in error';
const newestFirst = () => (app.state.settings?.timelineDirection || 'newest') === 'newest';
const dayStart = () => app.state.settings?.fluidBalanceDayStart || '07:00';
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
    if (key === 'time') return app.stamp(entry);
    if (key === 'date') return app.date(entry + 'T12:00:00Z', { year: 'numeric' });
    if (key === 'due' && line.reminders) return line.reminders.map(label => ' · ' + t(label)).join('');
    if (['values', 'topic', 'name', 'details'].includes(key) || (line.authored && ['site', 'author', 'text'].includes(key))) return entry;
    return typeof entry === 'string' ? recordText(entry) : typeof entry === 'number' ? decimalText(entry) : entry;
  };
  const params = Object.fromEntries(Object.entries(line.params || {}).map(([key, entry]) => [key, format(key, entry)]));
  return t(line.text, params);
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
  const tabs = [['plan', 'Care plan'], ['devices', 'Lines and devices'], ['fluids', 'Fluid balance'], ['handover', 'Handover']];
  const view = ui();
  const body = pending || (view.tab === 'devices' ? devicesTab(record) : view.tab === 'fluids' ? fluidsTab(record) : view.tab === 'handover' ? handoverTab(record) : planTab(record));
  return `<div class="stack nursing-workspace"><div class="segmented nursing-tabs" role="group" aria-label="${h(t('Nursing care views'))}">${tabs.map(([id, label]) => `<button data-nu-tab="${id}" aria-pressed="${view.tab === id}">${h(t(label))}</button>`).join('')}</div>${app.state.encounterId === 'all' ? `<p class="small muted">${h(t('Select an encounter before recording nursing care.'))}</p>` : ''}${view.tab === 'plan' ? preparationList(preparations(record)) : ''}${body}</div>`;
}

function assessmentDetails(assessment, fields = assessmentItems) {
  return `<dl class="nu-answers">${fields.map(item => {
    const label = item.options.find(([id]) => id === assessment.answers[item.id])?.[1];
    return `<div><dt>${h(t(item.label))}</dt><dd${label ? '' : ' class="muted"'}>${h(t(label || 'Not assessed'))}</dd></div>`;
  }).join('')}</dl>`;
}

function planTab(record) {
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
  const riskScores = app.state.role === 'clinician' ? `<ul class="nu-scores">${[['braden', 'Braden'], ['morse', 'Morse'], ['fourat', '4AT']].map(([id, label]) => { const last = latestScore(id); return `<li><button class="secondary-button" data-pc-score="${id}">${h(label)}</button> ${last ? `<span class="small">${r(last.display)}${last.band ? ` · ${r(last.band)}` : ''} · ${app.stamp(last.at)}</span>` : `<span class="small muted">${h(t('Not assessed'))}</span>`}</li>`; }).join('')}</ul>` : '';
  const encounterId = encounterOf(record);
  const sharedNotes = (record.notes || []).filter(note => mayCompileNote(note) && note.status !== 'Voided');
  const medicalNotes = sharedNotes.filter(note => ['medical-history', 'admission', 'clinical'].includes(note.kind || 'clinical') && !note.addendumTo)
    .toSorted((a, b) => Date.parse(b.eventTime || b.time) - Date.parse(a.eventTime || a.time));
  const historyNote = medicalNotes.find(note => note.kind === 'medical-history') || medicalNotes.find(note => note.kind === 'admission') || medicalNotes.at(-1);
  const medical = `<dl class="source-details"><dt>${h(t('Reason for visit'))}</dt><dd>${r(record.encounters.find(item => item.id === encounterId)?.reason || (encounterId === 'current' ? record.patient.admissionReason : '') || '–')}</dd><dt>${h(t('Conditions'))}</dt><dd>${record.patient.conditions.map(r).join(', ')}</dd><dt>${h(t('Allergies'))}</dt><dd>${record.patient.allergies.map(r).join(', ')}</dd></dl>${historyNote ? `<p class="small"><button class="source-link" data-note="${h(historyNote.id)}">${r(historyNote.title)}</button> · ${app.stamp(historyNote.eventTime || historyNote.time)} · ${historyNote.version ? h(historyNote.author) : r(historyNote.author)}</p><p class="small nursing-excerpt">${h(plainText(historyNote.version ? historyNote.body : recordText(historyNote.body)).slice(0, 400))}</p>` : `<p class="small muted">${h(t('No doctor’s note in this encounter.'))}</p>`}`;
  const problems = entriesOf(record, 'problem').toSorted((a, b) => (a.status === 'Active' ? 0 : 1) - (b.status === 'Active' ? 0 : 1) || Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const today = tallinnDate(getDemoNow()), dayFrom = balanceDay('00:00').from, dayTo = balanceDay('00:00').to;
  const problemCard = problem => {
    const slots = interventionSlots(problem, nursing().entries, dayFrom, dayTo);
    const interventions = problem.interventions.map(planned => {
      const chips = slots.filter(slot => slot.interventionId === planned.id).map(slot => `<button class="dose-chip ${slot.done ? 'given' : Date.parse(slot.at) < Date.parse(getDemoNow()) ? 'missed' : 'record'}" ${writable(record) && problem.status === 'Active' && canPlanCare(user(), problem.diagnosisId) ? `data-nu-perform="${h(problem.id)}|${h(planned.id)}|${h(slot.at)}"` : 'disabled'}>${app.time(slot.at)} · ${h(t(slot.done ? 'Done' : Date.parse(slot.at) < Date.parse(getDemoNow()) ? 'Overdue' : 'Due'))}</button>${!slot.done && Date.parse(slot.at) < Date.parse(getDemoNow()) && problem.status === 'Active' && writable(record) && can() ? (() => { const task = app.state.tasks.find(task => task.source?.problemId === problem.id && task.source.interventionId === planned.id && task.source.at === slot.at); return task ? `<span class="small">${h(t('Handed over'))}: ${h((app.state.demoUsers || []).find(person => person.id === task.assignedTo)?.name || task.assignedTo)} · ${h(t(task.status === 'open' ? 'Open' : 'Done'))}</span>` : `<button class="text-button" data-nu-care-handover="${h(problem.id)}|${h(planned.id)}|${h(slot.at)}">${h(t('Hand over overdue care'))}</button>`; })() : ''}`).join('');
      return `<li><strong>${h(t(interventionById(planned.id).label))}</strong> · ${h(t('every {hours} h', { hours: planned.everyHours }))}<div class="task-chips">${chips}</div>${writable(record) && problem.status === 'Active' && canPlanCare(user(), problem.diagnosisId) ? button('Record intervention now', `data-nu-perform="${h(problem.id)}|${h(planned.id)}|${h(getDemoNow())}"`) : ''}</li>`;
    }).join('');
    const evaluations = problem.evaluations.map(item => `<li class="small">${app.stamp(item.time)} · ${h(t(item.rating))}${item.note ? ` · ${h(item.note)}` : ''} · ${h(item.by)}</li>`).join('');
    // SIM12 3S3: say why the time slots cannot be pressed.
    const locked = problem.status !== 'Active' ? 'This problem is resolved; no more interventions are recorded.' : !canPlanCare(user(), problem.diagnosisId) ? 'Nurses record these interventions; physiotherapists record the mobility plan.' : '';
    const changed = problem.planChanges?.at(-1);
    return `<article class="nursing-problem"><div class="spread wrap"><h3>${h(t(diagnosisById(problem.diagnosisId).label))} <span class="badge ${problem.status === 'Active' ? 'teal' : 'neutral'}">${h(t(problem.status))}</span></h3><div class="row wrap">${problem.status === 'Active' && canPlanCare(user(), problem.diagnosisId) && writable(record) ? button('Change plan', `data-nu-plan="${h(problem.id)}"`) : ''}${problem.status === 'Active' && writable(record) && can() ? button('Evaluate', `data-nu-evaluate="${h(problem.id)}"`) : ''}</div></div>
      ${changed ? `<p class="small muted">${h(t('Plan changed by {name} · {time}', { name: changed.by, time: app.stamp(changed.time) }))}</p>` : ''}${locked && slots.length ? `<p class="small muted">${h(t(locked))}</p>` : ''}
      ${problem.approvedAt ? `<p class="small muted">${h(t('Approved by {name} · {time}', { name: problem.approvedBy, time: app.stamp(problem.approvedAt) }))}</p>` : ''}
      ${problem.goal ? `<p class="small">${h(t('Goal'))}: ${h(problem.goal)}</p>` : ''}<p class="small">${h(t('Expected outcomes'))}: ${problem.outcomes.map(id => h(t(outcomeById(id).label))).join('; ')}</p><ul class="nursing-list">${interventions}</ul>${evaluations ? `<ul class="nursing-list">${evaluations}</ul>` : ''}</article>`;
  };
  const view = ui();
  // SIM12 2N14: an escalation (e.g. after a fall) can be recorded without a NEWS2 alert; it is tied to the latest observation set.
  const lastVitals = (record.vitals || []).filter(item => item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  const performed = entriesOf(record, 'intervention').map(item => ({ time: item.time, specialty: interventionById(item.interventionId).specialty, label: t(interventionById(item.interventionId).label), detail: item.note, by: item.by, entry: item }));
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
  const chronology = [...performed, ...notes, ...escalations, ...education].filter(item => view.specialty === 'all' || item.specialty === view.specialty).toSorted((a, b) => (newestFirst() ? -1 : 1) * (Date.parse(a.time) - Date.parse(b.time)));
  // Same entry layout as the doctors' documentation list: date, title, author, then the text in full.
  const recordList = chronology.map(item => {
    const error = item.entry && !live(item.entry);
    const head = `<time datetime="${h(item.time)}"><span>${app.date(item.time, { year: 'numeric' })}</span><small>${app.time(item.time)}</small></time><span class="document-summary"><strong>${h(item.label)}</strong>${error ? `<span class="badge neutral">${h(t('Entered in error'))}</span>` : ''}</span><span class="document-author"><span>${h(item.by)}</span><small>${h(t(item.specialty))}</small></span>`;
    return `<article class="document-entry${error ? ' nursing-error' : ''}">${item.note ? `<button class="document-row" data-note="${h(item.note.id)}">${head}</button>` : `<div class="document-row">${head}</div>`}${item.body || item.detail ? `<div class="document-body">${item.body || h(item.detail)}</div>` : ''}${item.entry && live(item.entry) && writable(record) && can() ? `<div class="document-actions row wrap"><button class="text-button" data-nu-error="${h(item.entry.id)}">${h(t('Entered in error'))}</button></div>` : ''}</article>`;
  }).join('');
  return `${monitoringReview(record, app)}${drafts ? `<div class="nu-note-actions row wrap">${drafts}</div>` : ''}<div class="workspace-grid"><div class="stack">
    <div class="nursing-pair">${panel('Nursing history', answers, historyAction)}<div class="stack">${panel('Medical history', medical)}${riskScores ? panel('Risk scores', riskScores) : ''}</div></div>
    ${panel('Care plan', problems.map(problemCard).join('') || `<p class="small muted">${h(t('No nursing diagnoses on the care plan.'))}</p>`, can() && writable(record) ? addButton('Add nursing diagnosis', 'data-nu-problem') : canPlanCare(user(), mobilityDiagnosis) && writable(record) ? addButton('Add mobility plan', `data-nu-problem="${mobilityDiagnosis}"`) : '')}
    ${panel('Nursing record', recordList ? `<div class="document-list">${recordList}</div>` : `<p class="empty">${h(t('No nursing entries.'))}</p>`, `${noteAction}${can() && writable(record) ? button('Record patient education', 'data-nu-education') : ''}${can() && writable(record) && lastVitals ? button('Record escalation', `data-nu-escalate="${h(lastVitals.id)}"`) : ''}${writable(record) ? addButton('Report incident', 'data-adm-incident-new="chart"') : ''}<label class="field compact">${h(t('Specialty'))}${select('nu-specialty', 'Specialty', [['all', h(t('All specialties'))], ...nursingSpecialties.map(item => [item, h(t(item))])], view.specialty)}</label>`)}
    </div><aside class="context-rail">${observationSchedule(record, { editable: can() && writable(record), user: user(), stamp: app.stamp })}${urineControl(record)}${dietPanel(record)}${can() && encounterOf(record) ? panel('Nursing discharge summary', `<div class="row wrap">${canWrite('nursing') ? button('Compile', 'data-nu-summary="discharge"') : ''}${button('Preview, print or send', 'data-nu-send-discharge')}</div>`) : ''}</aside></div>`;
}

// The diet instruction (latest applies) on the care plan; it is also listed in the handover.
function dietPanel(record) {
  const diet = currentDiet(entryRows(record), record.patient.id);
  return panel('Diet', diet ? `<p><strong>${h(t(diet.diet))}</strong> · ${h(t('from {time}', { time: app.stamp(diet.from) }))}${diet.fluidLimitMl ? ` · <strong>${h(t('Fluid restriction {ml} mL/24 h', { ml: diet.fluidLimitMl }))}</strong>` : ''}${diet.note ? ` · ${h(diet.note)}` : ''}</p><p class="small muted">${h(diet.by)} · ${app.stamp(diet.recordedAt)}</p>` : `<p class="small muted">${h(t('No diet instruction recorded.'))}</p>`, can() && writable(record) ? button('Set diet', 'data-nu-diet') : '');
}
const responseText = item => t('Reviewed by {reviewer} at {time}: {plan}', { reviewer: item.reviewer, time: app.stamp(item.time), plan: item.plan });

function devicesTab(record) {
  const devices = entriesOf(record, 'device').toSorted((a, b) => Date.parse(b.insertedAt) - Date.parse(a.insertedAt));
  const row = device => {
    const status = deviceStatus(device), type = status.type;
    const reminders = status.reminders.map(item => `<span class="badge ${item.due ? 'amber' : 'neutral'}">${h(t(item.label))} · ${app.stamp(item.at)}</span>`).join(' ');
    const lastCheck = device.checks?.filter(item => item.appearance).at(-1);
    const sameSite = !device.removedAt && sameSiteDevices(devices, device.site).length > 1 ? ` <span class="badge red">${h(t('Another device is registered at this site'))}</span>` : '';
    const details = [device.insertedElsewhere && t('Inserted elsewhere'), device.checklistNotDocumented && t('Not documented: {steps}', { steps: device.checklistNotDocumented.map(step => t(step)).join(', ') }), lastCheck && t('Site {time}: {appearance}', { time: app.stamp(lastCheck.time), appearance: t(lastCheck.appearance) }),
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
  const deviceTable = rows => `<div class="table-scroll nu-devices"><table><thead><tr>${['Device', 'Inserted', 'In place', 'Reminders', ''].map(label => `<th>${label ? h(t(label)) : ''}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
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
  const view = ui(), day = balanceDay(dayStart(), getDemoNow(), view.fluidDay, app.state.settings?.fluidBalanceDayShift || '08:00'), entries = entryRows(record);
  const until = Date.parse(day.to) > Date.parse(getDemoNow()) ? getDemoNow() : day.to;
  // SIM14 3I3: today also shows the last 24 hours and the stay so far, so a loss just before the balance day starts is not hidden.
  const now = getDemoNow(), admitted = record.encounters.find(item => item.id === encounterOf(record))?.start, back = new Date(Date.parse(now) - 24 * 3600000).toISOString();
  const rolling = view.fluidDay ? [] : [{ label: t('Last 24 hours'), total: true, ...fluidBalance(record, entries, back, now, true) }, ...(Date.parse(admitted) < Date.parse(back) ? [{ label: t('Since admission {time}', { time: app.stamp(admitted) }), total: true, ...fluidBalance(record, entries, admitted, now, true) }] : [])];
  const periods = [...day.shifts.map(shift => ({ label: t(shift.label), ...fluidBalance(record, entries, shift.from, shift.to) })), { label: t('Day time {from}–{to}', { from: app.time(day.dayTime.from), to: app.time(day.dayTime.to) }), ...fluidBalance(record, entries, day.dayTime.from, day.dayTime.to) }, { label: t('24 hours'), total: true, ...fluidBalance(record, entries, day.from, day.to) }, ...rolling];
  const totals = `<div class="table-scroll nu-totals"><table><thead><tr>${['Period', 'Intake', 'Output', 'Net'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${periods.map(item => `<tr class="${item.total ? 'nursing-total' : ''}"><td>${h(item.label)}</td><td>${ml(item.intake)}</td><td>${ml(item.output)}</td><td>${h(t('{volume} mL', { volume: signed(item.net) }))}</td></tr>`).join('')}</tbody></table></div>`;
  const stools = entries.filter(item => item.kind === 'fluid' && item.patientId === record.patient.id && item.route === 'Stool' && live(item) && Date.parse(item.time) >= Date.parse(day.from) && Date.parse(item.time) < Date.parse(day.to));
  const routes = [...Object.entries(periods[day.shifts.length + 1].byRoute).map(([route, volume]) => `${h(t(route))} ${ml(volume)}`), ...(stools.length ? [h(t('Stools: {count} (Bristol {types})', { count: stools.length, types: stools.map(item => item.bristol || '–').join(', ') }))] : [])].join(' · ');
  const hourly = hourlyBalance(record, entries, day.from, until);
  const shown = newestFirst() ? hourly.toReversed() : hourly;
  const hourlyTable = `<details class="nu-details"><summary>${icon('chevronDown')}${h(t('Hourly balance'))}</summary><div class="table-scroll nu-hourly"><table><thead><tr>${['Hour', 'Intake', 'Output', 'Net', 'Running balance'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${shown.map(item => `<tr><td>${app.time(item.time)}</td><td>${item.intake ? decimalText(item.intake) : ''}</td><td>${item.output ? decimalText(item.output) : ''}</td><td>${signed(item.net)}</td><td>${signed(item.running)}</td></tr>`).join('')}</tbody></table></div></details>`;
  const nav = `<div class="row wrap nu-days">${button('Previous day', 'data-nu-fluid-day="-1"')}${button('Today', 'data-nu-fluid-day="0"')}${button('Next day', `data-nu-fluid-day="1" ${view.fluidDay >= 0 ? 'disabled' : ''}`)}</div>`;
  const actions = `${!readOnly && can() && writable(record) && record.patient.location.setting !== 'Outpatient' ? button('Record intake or output', `data-nu-fluid="${h(record.patient.id)}"`, !compact) : ''}`;
  const review = !view.fluidDay && !compact && !readOnly ? monitoringReview(record, app, true) : '';
  return review + panel('Fluid balance', `<p class="small muted">${h(t('Balance day {from} – {to}. Infusions are counted from the pump record.', { from: app.stamp(day.from), to: app.stamp(day.to) }))}${record.medications?.some(item => ['breast-milk', 'infant-formula'].includes(item.drugId)) ? ' ' + h(t('Recorded milk feeds count automatically by water content.')) : ''}</p>${compact ? '' : nav}${urineTable(record, entries, day.from, until)}${totals}${routes ? `<p class="small">${routes}</p>` : ''}${balanceChart(hourly)}${hourlyTable}`, actions);
}
function fluidsTab(record) {
  const day = balanceDay(dayStart(), getDemoNow(), ui().fluidDay);
  const entries = entriesOf(record, 'fluid').filter(item => Date.parse(item.time) >= Date.parse(day.from) && Date.parse(item.time) < Date.parse(day.to))
    .toSorted((a, b) => (newestFirst() ? -1 : 1) * (Date.parse(a.time) - Date.parse(b.time)));
  const list = entries.map(item => `<li class="${live(item) ? '' : 'nursing-error'}">${app.stamp(item.time)} · ${h(t(item.direction === 'in' ? 'Intake' : 'Output'))} · ${h(t(item.route))}${item.bristol ? ` · ${h(t('Bristol type {type}', { type: item.bristol }))}` : ''}${item.route === 'Not passed urine' || (item.route === 'Stool' && !item.volume) ? '' : ` · ${ml(item.volume)}`}${item.note ? ` · ${h(item.note)}` : ''} · <span class="small muted">${h(item.by)}${live(item) ? '' : ` · ${h(t('Entered in error'))}`}</span>${live(item) && writable(record) && can() ? ` <button class="text-button" data-nu-error="${h(item.id)}">${h(t('Entered in error'))}</button>` : ''}</li>`).join('');
  return `<div class="stack">${fluidPanel(record)}${panel('Intake and output entries', `<ul class="nursing-list nu-fluids">${list || `<li class="small muted">${h(t('No entries.'))}</li>`}</ul>`)}</div>`;
}

// SIM12 0N42: chemotherapy started from the oncology course (e.g. a 46-hour pump) is not a medication-chart infusion, so the handover lists it separately.
const runningChemo = record => (app.state.infectionOncology?.rows || []).filter(row => row.type === 'course' && row.patientId === record.patient.id).flatMap(course => (course.cycles || []).flatMap(cycle => (cycle.dosePlan || []).filter(drug => (cycle.administrations || []).filter(item => item.drugId === drug.id && ['start', 'stop'].includes(item.action)).at(-1)?.action === 'start').map(drug => drug.label)));
const shiftStart = () => currentShift(dayStart()).from;
function shiftSections(record) {
  const encounterId = inChart(record) ? app.state.encounterId : encounterOf(record);
  const scoped = nursingEncounterRecord(record, encounterId);
  return handoverSections(scoped, { chemo: runningChemo(scoped), entries: encounterRows(nursing().entries, encounterId),
    orders: encounterRows(app.state.orders || [], encounterId), since: shiftStart(), tasks: app.state.tasks || [] });
}

function handoverTab(record) {
  const sections = shiftSections(record);
  const actions = canWrite('nursing') && encounterOf(record) ?
    button('Transfer handover (SBAR)', 'data-nu-summary="transfer"') + button('Save as nursing note', 'data-nu-summary="handover"', true) : '';
  const shift = currentShift(dayStart());
  return panel('Shift handover summary', `<div class="nu-shift"><strong>${h(t(shift.label))}</strong> · ${app.stamp(shift.from)} – ${app.time(shift.to)}</div>${handoverHtml(sections, true)}`, actions);
}

function handoverHtml(sections, linkNotes = false) {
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
      const warning = data?.open > 0 || data?.due || line.text.includes('prescription ended');
      const text = h(lineText(line));
      return `<li${warning ? ' class="nu-attention"' : ''}>${line.noteId && linkNotes ? `<button class="source-link" data-note="${h(line.noteId)}">${text}</button>` : text}</li>`;
    }).join('');
    return `<section class="nu-section nu-${id}${empty ? ' nu-empty' : ''}"><h3>${h(t(label))}</h3><ul>${rows}</ul></section>`;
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
    <p class="small muted print-hide">${h(t('This content is sent to the health information system (TIS, demo). Check it before sending.'))}</p>${field('Addressee (institution/unit, optional)', `<input id="ix-in-addressee" data-suggestions="nu-addressee-list" maxlength="160" autocomplete="off" value="${h(encounter?.receivingHospital || '')}"/><datalist id="nu-addressee-list">${['Family nurse', 'Home care nursing', 'Dialysis unit', 'Nursing home', 'Rehabilitation unit'].map(item => `<option value="${h(t(item))}"></option>`).join('')}</datalist>`)}${sectionsHtml(nursingDischargeSections(record, { entries: entryRows(record), tasks: app.state.tasks || [] }))}
    <h3>${h(t('Nursing notes'))}</h3><ul class="nursing-list">${notes.map(note => `<li>${app.stamp(note.time)} · ${h(note.title || t('Nursing note'))} · ${h(note.author)}</li>`).join('') || `<li class="small muted">${h(t('No entries.'))}</li>`}</ul>${errorBox()}</form>`, footer('ix-exchange-form', 'Send', `<button type="button" class="secondary-button" data-epi-print>${h(t('Print'))}</button>`), 'Nursing care');
}
const sectionsHtml = sections => sections.map(section => `<section class="nu-section"><h3>${h(t(section.label))}</h3><ul>${section.lines.map(line => `<li>${h(lineText(line))}</li>`).join('')}</ul></section>`).join('');

// Compiles a summary into an editable note; the ticked sections are inserted.
function summaryDialog(kind) {
  const record = chartRecord(current());
  const sections = kind !== 'discharge' ? shiftSections(record) : nursingDischargeSections(record, { entries: entryRows(record), tasks: app.state.tasks || [] });
  app.state.nursingSummary = { kind, sections };
  const checks = sections.map(section => `<label class="check-row"><input type="checkbox" data-nu-section="${section.id}" checked/> ${h(t(section.label))}</label>`).join('');
  // A transfer handover (ward to ward, ward to intensive care) is written as SBAR to a named recipient.
  const people = (app.state.demoUsers || []).filter(person => person.id !== user().id && person.active !== false && ['nurse', 'doctor', 'resident'].includes(person.role));
  const extra = kind === 'discharge' ? field('Recommendations for further care', `<input id="nu-recommend" maxlength="500" autocomplete="off"/>`)
    : kind === 'transfer' ? `<div class="field-grid">${staffPicker('nu-recipient', 'Receiving clinician', people, '', { required: true })}${field('Receiving unit', '<input id="nu-unit" maxlength="120" required/>')}</div>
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
  const recordButton = can() && allows(user(), 'recordVitals') && writable(record) ? button('Record observations', `data-vitals="now" data-vitals-unscheduled data-dose-patient="${h(record.patient.id)}"`, true) : '';
  // SIM14 1M1: a CTG goes to the open labour record, else to the open pregnancy record.
  const ctg = ctgRecord(app.record());
  const ctgButton = ctg && app.state.role === 'clinician' && canAddEntry(ctg.kind, user()) && writable(record) ? button('Record CTG', `data-spc-ctg="${h(ctg.id)}"`) : '';
  const targets = allows(user(), 'prescribe') && writable(record) ? `<button class="text-button" data-nu-targets>${icon('edit')}${h(t('Observation targets'))}</button>` : '';
  const configure = isAdmin(user()) ? `<button class="text-button" data-nu-config>${h(t('Configure flowsheet'))}</button>` : '';
  // SIM14 2N6/3K6/2N1/3I5: intake and output, a doctor notified about the latest set, respiratory support and postnatal checks from here too.
  const fluidButton = can() && writable(record) && record.patient.location.setting !== 'Outpatient' ? button('Record intake or output', `data-nu-fluid="${h(record.patient.id)}"`) : '';
  const lastSet = (record.vitals || []).filter(item => item.status !== 'Entered in error' && Date.parse(item.time) <= Date.parse(now)).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  const notify = can() && writable(record) && lastSet ? button('Notify doctor', `data-nu-oncall="${h(lastSet.id)}"`) : '';
  const support = (record.specialties || []).find(item => item.kind === 'respiratorySupport' && item.status === 'Active'), supportAllowed = canAddEntry('respiratorySupport', user()) && writable(record);
  const postnatal = (record.specialties || []).find(item => item.kind === 'postnatal' && item.status === 'Active');
  const postnatalButton = (record.specialties || []).some(item => item.kind === 'birth' && item.status !== 'Entered in error') && canAddEntry('postnatal', user()) && writable(record) ? button('Postnatal check', postnatal ? `data-spc-entry="${h(postnatal.id)}"` : 'data-spc-new="postnatal"') : '';
  const changeSupport = support && supportAllowed ? `<button class="secondary-button" data-spc-edit="${h(support.id)}">${icon('edit')}${h(t('Change respiratory support'))}</button>` : '';
  const newSupport = !support && supportAllowed ? `<button class="text-button" data-spc-new="respiratorySupport">${icon('plus')}${h(t('Record respiratory support'))}</button>` : '';
  const home = homeReadings(record).length ? `<button class="secondary-button" data-nu-home>${icon('chart')}${h(t('Home measurements'))}</button>` : '';
  const actions = recordButton + fluidButton + home + ctgButton + postnatalButton + changeSupport + notify + actionMenu(newSupport + targets + configure, 'secondary-button');
  mountTable = null;
  return flowsheetPanel({ app, view, span, now, plannedUntil: showPlan ? plannedUntil : null, canPlan, data, signs, actions, reversed: newestFirst(), preview,
    review: !preview && (liveView || view.mode === 'table') ? monitoringReview(record, app) : '',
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
  app.openDialog('Observation targets', `<form id="nu-targets-form" class="stack" data-patient="${h(record.patient.id)}">${identity(record)}<p class="small muted">${h(t('Empty fields use the default range shown in grey. Values outside the target are flagged on the flowsheet.'))}</p><div class="table-scroll"><table><thead><tr><th></th><th>${h(t('Target from'))}</th><th>${h(t('Target to'))}</th></tr></thead><tbody>${rows}</tbody></table></div>${urineControl(record, true)}${errorBox()}</form>`, footer('nu-targets-form', 'Save targets'), 'Flowsheet');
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
  const active = entriesOf(record, 'problem').filter(item => item.status === 'Active').map(item => item.diagnosisId);
  const suggested = editing ? [] : suggestDiagnoses(latest?.answers).filter(id => !active.includes(id));
  // SIM12 0O31: without a suggestion nothing is preselected (a physiotherapist's form has only the mobility plan).
  const chosen = editing?.diagnosisId || diagnosisId || suggested[0] || (can() ? '' : mobilityDiagnosis);
  // Physiotherapists add only the mobility plan (canPlanCare).
  const options = editing ? [[editing.diagnosisId, h(t(diagnosisById(editing.diagnosisId).label))]] : can() ? [...(chosen ? [] : [['', h(t('Choose…'))]]), ...suggested.map(id => [id, `★ ${h(t(diagnosisById(id).label))}`]), ...nursingDiagnoses.filter(item => !suggested.includes(item.id) && !active.includes(item.id)).map(item => [item.id, h(t(item.label))])] : [[mobilityDiagnosis, h(t(diagnosisById(mobilityDiagnosis).label))]];
  const interventions = editing ? editing.interventions.map(item => item.id) : suggestInterventions([chosen]);
  const every = item => editing?.interventions.find(planned => planned.id === item.id)?.everyHours || item.everyHours || 8;
  const catalogue = [...nursingInterventions, ...(editing?.interventions || []).filter(item => item.id.startsWith('text:')).map(item => interventionById(item.id))];
  const list = catalogue.toSorted((a, b) => interventions.includes(b.id) - interventions.includes(a.id)).map((item, index) => `<div class="row wrap nursing-plan-row"><label class="check-row"><input type="checkbox" name="nu-int" value="${h(item.id)}" ${interventions.includes(item.id) ? 'checked' : ''}/> ${interventions.includes(item.id) && !editing ? '★ ' : ''}${h(t(item.label))}${item.specialty ? ` <span class="small muted">· ${h(t(item.specialty))}</span>` : ''}</label>${select(`nu-every-${item.id.startsWith('text:') ? `free${index}` : item.id}`, 'How often', intervalChoices.map(hours => [hours, h(t('every {hours} h', { hours }))]), every(item))}</div>`).join('');
  app.openDialog(editing ? 'Change care plan' : 'Add nursing diagnosis', `<form id="nu-problem-form" class="stack" ${encounterAttribute()} ${editing ? `data-problem="${h(editing.id)}"` : ''}>${identity()}${editing ? '' : `<p class="small muted">${h(t(latest ? '★ Suggested from the latest nursing assessment. The catalogue is a demo written for this prototype.' : 'Record a nursing assessment to get suggestions. The catalogue is a demo written for this prototype.'))}</p>`}
    ${field('Nursing diagnosis', searchableSelect('nu-diagnosis', 'Nursing diagnosis', options, chosen))}${can() && !editing ? field('Other nursing diagnosis (free text, when the catalogue has no match)', '<input id="nu-diagnosis-text" maxlength="120" autocomplete="off"/>') : ''}${field('Goal', `<input id="nu-goal" maxlength="300" autocomplete="off" value="${h(editing?.goal || '')}"/>`)}
    <fieldset><legend>${h(t('Interventions'))}</legend><div class="stack" id="nu-interventions">${list}<div class="row wrap nursing-plan-row">${field('Other intervention (free text)', '<input id="nu-int-text" maxlength="120" autocomplete="off"/>')}${field('How often', select('nu-every-text', 'How often', intervalChoices.map(hours => [hours, h(t('every {hours} h', { hours }))]), 8))}</div></div></fieldset>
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
  const options = problem.interventions.map(item => [item.id, h(t(interventionById(item.id).label))]);
  const now = Date.parse(at) > Date.parse(getDemoNow()) || Date.parse(at) < Date.parse(getDemoNow()) - 23 * 3600000 ? getDemoNow() : at;
  app.openDialog('Record intervention', `<form id="nu-perform-form" class="stack" data-problem="${h(problemId)}">${identity()}<p><strong>${h(t(diagnosisById(problem.diagnosisId).label))}</strong></p>${field('Intervention', searchableSelect('nu-intervention', 'Intervention', options, interventionId))}${app.timeField('nu-time', 'Time', now)}${field('Note', '<input id="nu-note" maxlength="200" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-perform-form', 'Save'), 'Nursing care');
}
function evaluateDialog(problemId) {
  const problem = nursing().entries.find(item => item.id === problemId);
  app.openDialog('Evaluate outcome', `<form id="nu-evaluate-form" class="stack" data-problem="${h(problemId)}">${identity()}<p><strong>${h(t(diagnosisById(problem.diagnosisId).label))}</strong> · ${problem.outcomes.map(id => h(t(outcomeById(id).label))).join('; ')}</p>
    <fieldset><legend>${h(t('Outcome'))}</legend><div class="choice-list">${evaluationRatings.map((rating, index) => `<label><input type="radio" name="nu-rating" value="${rating}" ${index === 0 ? 'checked' : ''}/><span>${h(t(rating))}</span></label>`).join('')}</div></fieldset>
    ${field('Note', '<input id="nu-note" maxlength="500" autocomplete="off"/>')}<label class="check-row"><input type="checkbox" id="nu-resolve"/> ${h(t('Problem resolved: close it on the care plan'))}</label>${errorBox()}</form>`, footer('nu-evaluate-form', 'Save evaluation'), 'Nursing care');
}
const devicesInPlace = record => entriesOf(record, 'device').filter(item => !item.removedAt && live(item));
function deviceDialog() {
  // At an outpatient visit only devices that stay in between visits (port, tunnelled or PD catheter) are registered.
  const types = current().patient.location.setting === 'Outpatient' ? deviceTypes.filter(item => item.longTerm) : deviceTypes, type = types[0], inPlace = devicesInPlace(current());
  // A device inserted elsewhere may lack checklist documentation; a new device at the site of one in place is reconciled with it.
  const replaces = inPlace.length ? `${field('Replaces device in place (it is recorded as removed at this insertion time)', select('nu-replaces', 'Replaces device in place (it is recorded as removed at this insertion time)', [['', h(t('None'))], ...inPlace.map(item => [item.id, `${h(t(deviceType(item.typeId).label))} · ${h(item.site)}`])], ''))}<p class="small feedback warning" id="nu-same-site" hidden></p>` : '';
  app.openDialog('Register device', `<form id="nu-device-form" class="stack" ${encounterAttribute()}>${identity()}${field('Device', searchableSelect('nu-type', 'Device', types.map(item => [item.id, h(t(item.label))]), type.id))}<div class="field-grid">${field('Site', '<input id="nu-site" maxlength="80" autocomplete="off" required/>')}${field('Size', '<input id="nu-size" maxlength="40" autocomplete="off"/>')}</div>${tubeFields(type)}${replaces}<label class="check-row"><input type="checkbox" id="nu-elsewhere"/> ${h(t('Inserted elsewhere (another unit or hospital): unticked checklist steps are recorded as not documented'))}</label>${app.timeField('nu-time', 'Inserted at', getDemoNow())}<label class="check-row"><input type="checkbox" id="nu-time-unknown"/> ${h(t('Time of insertion not known: record the date only'))}</label><div class="field-grid">${app.timeField('nu-removed', 'Already removed at (optional)', null)}${field('Removal reason', select('nu-removal-reason', 'Removal reason', removalReasons.map(item => [item, h(t(item))]), removalReasons[0]))}</div>${field('Site check', select('nu-every', 'Site check', intervalChoices.map(hours => [hours, h(t('every {hours} h', { hours }))]), type.checkHours))}${field('Change or remove after (days, empty: no fixed limit)', `<input ${decimalInput} id="nu-change" value="${h(decimalText(changeDays(type)))}"/>`)}<fieldset><legend>${h(t('Safety checklist'))}</legend><div class="choice-list" id="nu-checklist">${checklist(type)}</div></fieldset><p class="small muted" id="nu-device-plan">${devicePlan(type)}</p>${errorBox()}</form>`, footer('nu-device-form', 'Register device'), 'Lines and devices');
}
const changeDays = type => type.changeHours ? type.changeHours / 24 : null;
// SIM13 4N5: length at the nose and aspirate pH, shown for a nasogastric tube only.
const tubeFields = type => `<div class="field-grid" id="nu-tube" ${type.id === 'ngt' ? '' : 'hidden'}>${field('Length at the nose (cm)', `<input ${decimalInput} id="nu-length"/>`)}${field('Aspirate pH', `<input ${decimalInput} id="nu-ph"/>`)}</div>`;
const checklist = type => type.checklist.map((item, index) => `<div class="row wrap nursing-plan-row"><label class="check-row"><input type="checkbox" name="nu-check" value="${index}"/> ${h(t(item))}</label><label class="check-row small"><input type="checkbox" name="nu-check-na" value="${index}"/> ${h(t('Not applicable'))}</label></div>`).join('');
const devicePlan = type => h(t('Default site check every {check} h; still-needed review every {review} days', { check: type.checkHours, review: type.reviewDays })) + (type.changeHours ? h(t('; change or remove after {days} days', { days: type.changeHours / 24 })) : '') + '.';
const appearanceSelect = (id, label) => field(label, select(id, label, [['', h(t('Not recorded'))], ...siteAppearances.map(item => [item, h(t(item))])], ''));
function checkDialog(id) {
  const device = nursing().entries.find(item => item.id === id);
  app.openDialog('Device check', `<form id="nu-check-form" class="stack" data-device="${h(id)}">${identity()}<p><strong>${h(t(deviceType(device.typeId).label))}</strong> · ${h(deviceText(device, device.site))}</p>${app.timeField('nu-time', 'Time', getDemoNow())}${appearanceSelect('nu-appearance', 'Site or exit site')}<label class="check-row"><input type="checkbox" id="nu-needed" checked/> ${h(t('Still needed (reviewed)'))}</label>${field('Note', '<input id="nu-note" maxlength="200" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-check-form', 'Save check'), 'Lines and devices');
}
function removeDialog(id) {
  const device = nursing().entries.find(item => item.id === id);
  app.openDialog('Remove device', `<form id="nu-remove-form" class="stack" data-device="${h(id)}">${identity()}<p><strong>${h(t(deviceType(device.typeId).label))}</strong> · ${h(deviceText(device, device.site))}</p>${app.timeField('nu-time', 'Removed at', getDemoNow())}${field('Reason', select('nu-reason', 'Reason', removalReasons.map(item => [item, h(t(item))]), removalReasons[0]))}<div class="field-grid">${field('Tip', select('nu-tip', 'Tip', [['', h(t('Not recorded'))], ...tipStates.map(item => [item, h(t(item))])], ''))}${appearanceSelect('nu-appearance', 'Site after removal')}</div><label class="check-row"><input type="checkbox" id="nu-culture"/> ${h(t('Tip sent for culture (order the culture separately)'))}</label>${field('Note', '<input id="nu-note" maxlength="200" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-remove-form', 'Remove device'), 'Lines and devices');
}
function correctDialog(id) {
  const device = nursing().entries.find(item => item.id === id);
  app.openDialog('Correct device', `<form id="nu-correct-form" class="stack" data-device="${h(id)}">${identity()}${field('Device', searchableSelect('nu-type', 'Device', deviceTypes.map(item => [item.id, h(t(item.label))]), device.typeId))}<div class="field-grid">${field('Site', `<input id="nu-site" maxlength="80" autocomplete="off" required value="${h(device.site)}"/>`)}${field('Size', `<input id="nu-size" maxlength="40" autocomplete="off" value="${h(device.size || '')}"/>`)}</div>${app.timeField('nu-inserted', 'Inserted at', device.insertedAt)}${field('Reason for the correction', '<input id="nu-reason" maxlength="200" autocomplete="off" required/>')}${errorBox()}</form>`, footer('nu-correct-form', 'Save correction'), 'Lines and devices');
}
function educationDialog() {
  app.openDialog('Patient education', `<form id="nu-education-form" class="stack" ${encounterAttribute()}>${identity()}${field('Topic (e.g. exit-site care, fluid restriction, signs of peritonitis)', '<input id="nu-topic" maxlength="200" autocomplete="off" required/>')}<div class="field-grid">${field('Taught to', select('nu-recipient', 'Taught to', educationRecipients.map(item => [item, h(t(item))]), educationRecipients[0]))}${field('Teach-back', select('nu-teachback', 'Teach-back', [['', h(t('Choose'))], ...teachBackResults.map(item => [item, h(t(item))])], ''))}</div>${app.timeField('nu-time', 'Time', getDemoNow())}${field('Note (material given, follow-up needed)', '<input id="nu-note" maxlength="500" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-education-form', 'Save'), 'Nursing care');
}
function acknowledgeDialog(vitalsId, alert) {
  app.openDialog(alert === 'sepsis' ? 'Acknowledge sepsis alert' : newsApplies(current().patient) ? 'Acknowledge NEWS2 alert' : 'Acknowledge Bedside PEWS alert', `<form id="nu-ack-form" class="stack" data-vitals="${h(vitalsId)}" data-alert="${h(alert)}">${identity()}<p class="small muted">${h(t('You take the alert on. Your name, the time and the comment are shown on the alert and kept in the chart.'))}</p>${field('Comment (assessment or plan, optional)', '<textarea id="nu-comment" rows="3" maxlength="500"></textarea>')}${errorBox()}</form>`, footer('nu-ack-form', 'Acknowledge'), 'Deterioration');
}
function fluidDialog() {
  // SIM14 1M13/2N7: output first with urine chosen, grouped under Output and Intake; the Bristol type shows for a stool only.
  const group = direction => `<optgroup label="${h(t(direction === 'in' ? 'Intake' : 'Output'))}">${fluidRoutes[direction].map(route => `<option value="${direction}|${h(route)}" ${route === 'Urine' ? 'selected' : ''}>${h(t(route))}</option>`).join('')}</optgroup>`;
  app.openDialog('Record intake or output', `<form id="nu-fluid-form" class="stack" ${encounterAttribute()}>${identity()}${field('Type', `<span class="select-wrap"><select id="nu-route" aria-label="${h(t('Type'))}">${group('out')}${group('in')}</select></span>`)}${field('Volume (mL)', '<input id="nu-volume" type="number" min="0" max="5000" step="1" inputmode="numeric"/>')}<div id="nu-bristol-field" hidden>${field('Stool type (Bristol)', select('nu-bristol', 'Stool type (Bristol)', [['', '–'], ...[1, 2, 3, 4, 5, 6, 7].map(type => [type, h(t('Bristol type {type}', { type }))])], ''))}</div><p class="small muted">${h(t('A bladder scan volume and “not passed urine” are recorded but not counted as output; leave the volume empty for “not passed urine”. A stool is counted with its Bristol type; its volume is optional.'))}</p>${app.timeField('nu-time', 'Time', getDemoNow())}${field('Note', '<input id="nu-note" maxlength="200" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-fluid-form', 'Save'), 'Fluid balance');
}

function submit(form, status = 'Signed') {
  const record = current(), path = `nursing/patients/${encodeURIComponent(record.patient.id)}`;
  const entry = id => nursing().entries.find(item => item.id === id);
  try {
    if (form.dataset.encounter === '') throw new Error('Select an encounter before recording nursing care.');
    const context = form.dataset.encounter === undefined ? {} : { encounterId: form.dataset.encounter };

    if (form.id === 'nu-problem-form') {
      const interventions = [...form.querySelectorAll('[name="nu-int"]:checked')].map(item => ({ id: item.value, everyHours: Number(item.closest('.nursing-plan-row').querySelector('select').value) }));
      if (value('nu-int-text')) interventions.push({ id: `text:${value('nu-int-text')}`, everyHours: Number(value('nu-every-text')) });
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
      const body = { problemId: form.dataset.problem, interventionId: value('nu-intervention'), time: app.readInputTime('#nu-time'), note: value('nu-note') };
      checkPerformed(body, entry(body.problemId));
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
      const device = entry(form.dataset.device), body = { time: app.readInputTime('#nu-time'), stillNeeded: form.querySelector('#nu-needed').checked, appearance: value('nu-appearance'), note: value('nu-note') };
      checkDeviceCheck(body, device);
      return app.saveChange(`nursing/entries/${device.id}/check`, { ...body, expectedVersion: device.version }, 'Device check saved.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-remove-form') {
      const device = entry(form.dataset.device), body = { time: app.readInputTime('#nu-time'), reason: value('nu-reason'), tip: value('nu-tip'), appearance: value('nu-appearance'), culture: form.querySelector('#nu-culture').checked, note: value('nu-note') };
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
    if (form.id === 'nu-ack-form') {
      const body = { vitalsId: form.dataset.vitals, alert: form.dataset.alert, comment: value('nu-comment') };
      checkAcknowledgement(body, record);
      return app.saveChange(`${path}/acknowledge`, body, 'Alert acknowledged.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-fluid-form') {
      const [direction, route] = value('nu-route').split('|'), body = { ...context, direction, route, volume: route === 'Stool' && value('nu-volume') === '' ? 0 : Number(value('nu-volume')), ...(value('nu-bristol') ? { bristol: Number(value('nu-bristol')) } : {}), time: app.readInputTime('#nu-time'), note: value('nu-note') };
      checkFluid(body);
      return app.saveChange(`${path}/fluids`, body, 'Fluid entry saved.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-escalation-form') {
      const body = { vitalsId: form.dataset.vitals, called: value('nu-called'), calledAt: app.readInputTime('#nu-time'), response: value('nu-response'), actions: value('nu-actions'), frequency: value('nu-frequency') };
      checkEscalation(body);
      return app.saveChange(`${path}/escalation`, body, 'Escalation recorded.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-response-form') {
      const escalation = entry(form.dataset.escalation), body = { time: app.readInputTime('#nu-time'), reviewer: value('nu-reviewer'), plan: value('nu-plan') };
      checkMedicalResponse(body, escalation);
      return app.saveChange(`nursing/entries/${escalation.id}/respond`, body, 'Medical response recorded.', { errorId: 'dialog-error' });
    }
    if (form.id === 'nu-diet-form') {
      const body = { ...context, diet: value('nu-diet'), from: app.readInputTime('#nu-time'), note: value('nu-note'), fluidLimitMl: value('nu-fluid-limit') === '' ? null : Number(value('nu-fluid-limit')) };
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
  return person && { name: person.name, phone: route.phones[0] || '' };
}
function escalationDialog(vitalsId, mode) {
  const record = current(), vitals = record.vitals.find(item => item.id === vitalsId), met = mode === 'met', news = vitals && earlyWarningScore(vitals.values, record.patient, vitals.time);
  // Naming the on-call doctor gives them a work item to review the patient; the nurse still phones.
  const onCall = mode === 'oncall' ? onCallDoctor(record) : null;
  const doctors = careTeamFor(record.patient.id, { teams: app.state.teams || [], assignments: app.state.assignments || [] }).filter(person => ['doctor', 'resident'].includes(person.role));
  // The new frequency follows the NEWS2 response: continuous monitoring for a high score, at least hourly otherwise.
  const frequency = met ? 'Every 15 minutes' : news?.risk === 'High' ? 'Continuous' : 'Hourly';
  app.openDialog(met ? 'Call MET' : mode === 'oncall' ? 'Notify on-call doctor' : 'Record escalation', `<form id="nu-escalation-form" class="stack" data-vitals="${h(vitalsId)}">${identity()}<div class="field-grid">${field('Called', `<input id="nu-called" data-suggestions="nu-called-list" maxlength="120" autocomplete="off" required value="${h(met ? t(metTeam) : mode === 'oncall' ? onCall?.name || t('On-call doctor') : '')}"/><datalist id="nu-called-list">${[...doctors.map(person => person.name), t('On-call doctor'), t(metTeam)].map(name => `<option value="${h(name)}"></option>`).join('')}</datalist>`)}${app.timeField('nu-time', 'Called at', getDemoNow())}</div>${onCall ? `<p class="small">${h(t('On call now: {name}', { name: onCall.name }))}${onCall.phone ? ` · <b class="consult-phone">${h(onCall.phone)}</b>` : ''} · ${h(t('A named doctor gets a work item to review the patient.'))}</p>` : ''}${field('Response (who came, when)', '<input id="nu-response" maxlength="300" autocomplete="off"/>')}${field('Actions and outcome', '<textarea id="nu-actions" rows="3" maxlength="500"></textarea>')}${field('New observation frequency', select('nu-frequency', 'New observation frequency', [['', '–'], ...observationFrequencies.map(item => [item, h(frequencyLabel(item))])], frequency))}${errorBox()}</form>`, footer('nu-escalation-form', 'Save escalation'), 'Deterioration');
}
function dismissDialog(vitalsId, alert) {
  app.openDialog(alert === 'sepsis' ? 'Dismiss sepsis alert' : newsApplies(current().patient) ? 'Dismiss NEWS2 alert' : 'Dismiss Bedside PEWS alert', `<form id="nu-dismiss-form" class="stack" data-vitals="${h(vitalsId)}" data-alert="${h(alert)}">${identity()}${field('Reason (e.g. not clinically relevant, known chronic hypoxia)', '<textarea id="nu-reason" rows="3" maxlength="500" required></textarea>')}<p class="small muted">${h(t('The alert is hidden for this observation set and its open work items are closed. Your name, the time and the reason are kept in the chart.'))}</p>${errorBox()}</form>`, footer('nu-dismiss-form', 'Dismiss alert'), 'Deterioration');
}
function responseDialog(escalationId) {
  const escalation = nursing().entries.find(item => item.id === escalationId);
  app.openDialog('Record medical response', `<form id="nu-response-form" class="stack" data-escalation="${h(escalationId)}">${identity()}<p class="small">${h(t('Escalated: {called} at {time}', { called: escalation.called, time: app.stamp(escalation.calledAt) }))}</p><div class="field-grid">${field('Reviewed by', `<input id="nu-reviewer" maxlength="120" autocomplete="off" required value="${h(escalation.called === t(metTeam) ? '' : escalation.called)}"/>`)}${app.timeField('nu-time', 'Reviewed at', getDemoNow())}</div>${field('Medical plan', '<textarea id="nu-plan" rows="3" maxlength="500" required></textarea>')}${errorBox()}</form>`, footer('nu-response-form', 'Save response'), 'Deterioration');
}
function dietDialog() {
  const record = current(), diet = currentDiet(entryRows(record), record.patient.id);
  app.openDialog('Diet instruction', `<form id="nu-diet-form" class="stack" ${encounterAttribute()}>${identity()}${field('Diet', select('nu-diet', 'Diet', dietOptions.map(item => [item, h(t(item))]), diet?.diet || dietOptions[0]))}${app.timeField('nu-time', 'Applies from', getDemoNow())}${field('Fluid restriction (mL/24 h, optional)', `<input id="nu-fluid-limit" type="number" min="250" max="5000" step="50" value="${h(diet?.fluidLimitMl ?? '')}"/>`)}${field('Note', '<input id="nu-note" maxlength="300" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-diet-form', 'Save'), 'Nursing care');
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
    ? [t('Escalated at {time}', { time: app.time(escalation.calledAt) }), t('Medical response not yet recorded')]
    : [t('Not yet escalated')];
  const details = [
    [news.response && t(news.response)],
    escalation && [t('Escalated: {called} at {time}', { called: escalation.called, time: app.time(escalation.calledAt) }), escalation.response],
    escalation?.actions && [escalation.actions],
    ownershipLabels(ownership),
  ].filter(Boolean).map(row => `<p>${row.filter(Boolean).map(h).join(' · ')}</p>`).join('');

  let actions = '';
  // A doctor's acknowledgement does not record the response to an escalation, so that action and dismissal stay.
  if (can()) {
    const next = escalation
      ? `<button class="secondary-button" data-nu-respond="${h(escalation.id)}">${h(t('Record medical response'))}</button>`
      : `<button class="primary-button" data-nu-met="${h(set.id)}">${h(t('Call MET'))}</button><button class="secondary-button" data-nu-oncall="${h(set.id)}">${h(t('Notify on-call doctor'))}</button><button class="secondary-button" data-nu-escalate="${h(set.id)}">${h(t('Record escalation'))}</button>`;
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
    const findings = sepsis.findings.map(item => item.kind === 'diagnosis' ? item.code : item.kind === 'crp' ? t('CRP {value} mg/L', { value: decimalText(item.value) }) : t('Lactate {value} mmol/L', { value: decimalText(item.value) })).join(', ');
    parts.push(`<div class="feedback error critical-banner" role="alert"><span><strong>${h(t('Sepsis screen positive'))}</strong> · NEWS2 ${sepsis.news2} · qSOFA ${sepsis.qsofaScore}/3 · ${h(findings)} · ${ownershipLabels(ownership).map(h).join(' · ')}</span><span class="inline-actions">${app.state.role === 'clinician' ? `<button class="secondary-button" data-pc-score="qsofa">${h(t('Calculate qSOFA'))}</button>` : ''}${acknowledgeButton(sepsis.vitalsId, 'sepsis')}${latest ? dismissButton(latest.set.id, 'sepsis') : ''}</span></div>`);
  }
  // SIM14 2O2/3K2/3K6: a finding the doctor must hear about now, with the escalation to record that they were told.
  const missing = !record.restricted && urineHours(record, nursing().entries, new Date(Date.parse(getDemoNow()) - 3600000).toISOString()).at(-1);
  if (missing && missing.volume === undefined) parts.push(`<div class="feedback warning critical-banner" role="alert"><strong>${h(t('Missing urine entry'))} · ${app.time(missing.time)}</strong>${can() ? button('Record intake or output', `data-nu-fluid="${h(record.patient.id)}"`) : ''}</div>`);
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
  if (!can() || !allows(user(), 'recordVitals')) return `<p class="small muted">${text}</p>`;
  return `<div class="feedback warning critical-banner" role="status"><span>${text}</span><span class="inline-actions"><button class="secondary-button" data-vitals="now" data-vitals-unscheduled data-dose-patient="${h(record.patient.id)}">${h(t('Record observations'))}</button><button class="secondary-button" data-nu-not-done>${h(t('Mark not done'))}</button></span></div>`;
}
const overdueText = overdue => overdue.hours ? t('Last observations {time}; due at least every {hours} h', { time: app.stamp(overdue.last), hours: overdue.hours }) : t('{count} planned rounds missed since {time}', { count: overdue.count, time: app.stamp(overdue.since) });
function notDoneDialog() {
  const overdue = overdueObservations(current());
  if (!overdue) return app.render();
  app.openDialog('Mark observations not done', `<form id="nu-not-done-form" class="stack" data-since="${h(overdue.since)}" data-count="${overdue.count}">${identity()}<p>${h(overdueText(overdue))}</p>${field('Reason', `<input id="nu-reason" data-suggestions="nu-not-done-reasons" maxlength="500" autocomplete="off" required/><datalist id="nu-not-done-reasons">${['Patient refused', 'Patient absent', 'Patient asleep'].map(item => `<option value="${h(t(item))}"></option>`).join('')}</datalist>`)}<p class="small muted">${h(t('Covers only the observations missed so far. The warning returns if the next ones are missed. Your name, the time and the reason are kept in the chart.'))}</p>${errorBox()}</form>`, footer('nu-not-done-form', 'Mark not done'), 'Nursing care');
}

// ---- Nurse Tasks: care-plan interventions and device reminders of one patient ----
const todaysSlots = record => taskEntriesOf(record, 'problem').filter(item => item.status === 'Active').flatMap(problem => interventionSlots(problem, nursing().entries, balanceDay('00:00').from, balanceDay('00:00').to));
export const nursingOpenCount = record => preparations(record, true).filter(row => !row.fasting).length + todaysSlots(record).filter(slot => !slot.done && Date.parse(slot.at) <= Date.parse(getDemoNow())).length + taskEntriesOf(record, 'device').filter(item => !item.removedAt).reduce((sum, device) => sum + deviceStatus(device).due.length, 0);
export function nursingTaskSection(record) {
  const problems = taskEntriesOf(record, 'problem').filter(item => item.status === 'Active'), slots = todaysSlots(record), devices = taskEntriesOf(record, 'device').filter(item => !item.removedAt);
  const preparation = preparationList(preparations(record, true), true);
  if (!problems.length && !devices.length) return preparation;
  const id = h(record.patient.id);
  const chips = slots.map(slot => { const state = slot.done ? ['given', 'Done'] : Date.parse(slot.at) < Date.parse(getDemoNow()) ? ['missed', 'Overdue'] : ['planned', 'Due']; return `<button class="dose-chip ${state[0]}" ${slot.done || !can() ? 'disabled' : `data-nu-perform="${h(slot.problemId)}|${h(slot.interventionId)}|${h(slot.at)}" data-nu-patient="${id}"`} aria-label="${h(t('{label} {time}: {status}', { label: t(interventionById(slot.interventionId).label), time: app.time(slot.at), status: t(state[1]) }))}">${app.time(slot.at)} · ${h(t(interventionById(slot.interventionId).label))}</button>`; }).join('');
  const recordNow = can() ? problems.flatMap(problem => problem.interventions.map(planned => `<li><span>${h(t(interventionById(planned.id).label))}</span>${button('Record intervention now', `data-nu-perform="${h(problem.id)}|${h(planned.id)}|${h(getDemoNow())}" data-nu-patient="${id}"`)}</li>`)).join('') : '';
  const reminders = devices.map(device => { const status = deviceStatus(device); return status.due.length ? `<li><button class="dose-chip missed" ${can() ? `data-nu-check="${h(device.id)}" data-nu-patient="${id}"` : 'disabled'}>${h(status.due.map(item => t(item.label)).join(' · '))}</button><span><strong>${h(t(status.type.label))}</strong> · ${h(deviceText(device, device.site))} · ${h(t('day {day}', { day: Math.floor(status.days) + 1 }))}</span></li>` : ''; }).join('');
  const balance = fluidBalance(record, nursing().entries, balanceDay(dayStart()).from, getDemoNow());
  return preparation + `<div class="task-section"><h3>${h(t('Nursing care plan'))}</h3>${chips ? `<div class="task-chips">${chips}</div>` : `<p class="small muted">${h(t('No planned interventions today.'))}</p>`}${recordNow ? `<ul>${recordNow}</ul>` : ''}</div>${reminders ? `<div class="task-section"><h3>${h(t('Lines and devices'))}</h3><ul>${reminders}</ul></div>` : ''}<p class="small muted">${h(Object.keys(balance.byRoute).length ? t('Fluid balance since {time}: in {intake} mL · out {output} mL · net {net} mL', { time: app.time(balanceDay(dayStart()).from), intake: balance.intake, output: balance.output, net: signed(balance.net) }) : t('No fluid intake or output recorded since {time}.', { time: app.time(balanceDay(dayStart()).from) }))}</p>`;
}
export const handoverButton = () => `<button class="secondary-button" data-nu-handover>${h(t('Handover summary'))}</button>`;
// The handover of every patient on the Tasks list, each with its own save.
function handoverAll() {
  const ids = [...new Set([...app.root.querySelectorAll('.task-patient [data-patient]')].map(item => item.dataset.patient))];
  const ward = taskWard() || departments.flatMap(item => item.wards).find(item => item.id === app.state.wardId)?.label, context = { teams: app.state.teams || [], assignments: app.state.assignments || [] };
  const unassigned = app.records().filter(record => !ids.includes(record.patient.id) && record.patient.location.setting === 'Inpatient' && record.patient.location.ward === ward && !careTeamFor(record.patient.id, context).some(person => person.role === 'nurse')).map(record => record.patient.id);
  const parts = [...ids, ...unassigned].map(id => app.records().find(item => item.patient.id === id)).filter(Boolean).map(record => `<section class="nursing-handover"><div class="spread wrap"><h3>${h(record.patient.name)}${unassigned.includes(record.patient.id) ? ` <span class="badge amber">${h(t('No nurse assigned'))}</span>` : ''}</h3>${canWrite('nursing') && encounterOf(record) ? button('Save as nursing note', `data-nu-summary="handover" data-nu-patient="${h(record.patient.id)}"`) : ''}</div>${handoverHtml(shiftSections(record))}</section>`).join('');
  app.openDialog('Shift handover summary', `<p class="small muted">${h(t('Compiled from data recorded since the shift started at {time}.', { time: app.time(shiftStart()) }))}</p>${parts || `<p class="empty">${h(t('No inpatients in this list.'))}</p>`}`, '', 'Tasks');
}

// ---- Note editor dictation (the organisation's speech model, server/ehr-ai.mjs) ----
// The button lives in views.js so any editor can offer it. A click records from the microphone; the next click stops,
// sends the recording to the server for transcription and adds the text to the field.
export { dictationButton } from './views.js';
let listening = null;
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
  if (!patientId || !confirmRecording()) return;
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
    const target = event.target.closest('[data-nu-fasting], [data-nu-care-handover], [data-nu-tab], [data-nu-urine], [data-nu-problem], [data-nu-plan], [data-nu-perform], [data-nu-evaluate],[data-nu-device], [data-nu-check], [data-nu-remove], [data-nu-fluid], [data-nu-fluid-day], [data-nu-error], [data-nu-summary], [data-nu-summary-draft], [data-nu-send-discharge], [data-nu-range], [data-nu-shift], [data-nu-plan-ahead], [data-nu-track], [data-nu-cursor], [data-nu-mode], [data-nu-config], [data-nu-targets], [data-nu-handover], [data-nu-dictate], [data-nu-met], [data-nu-escalate], [data-nu-dismiss], [data-nu-not-done], [data-nu-respond], [data-nu-diet], [data-nu-oncall], [data-nu-ack], [data-nu-correct], [data-nu-plan-removal], [data-nu-education]');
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
    if (dataset.nuPlanRemoval) { const device = nursing().entries.find(item => item.id === dataset.nuPlanRemoval); return taskDialog(null, { source: { deviceId: device.id }, patientId: device.patientId, label: t('Remove device: {device} ({site})', { device: t(deviceType(device.typeId).label), site: deviceText(device, device.site) }), body: '' }); }
    if (dataset.nuDismiss) return dismissDialog(...dataset.nuDismiss.split('|'));
    if (dataset.nuNotDone !== undefined) return notDoneDialog();
    if (dataset.nuRespond) return responseDialog(dataset.nuRespond);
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
    if (target.id === 'nu-diagnosis') { const interventions = suggestInterventions([target.value]); for (const box of app.dialog.querySelectorAll('[name="nu-int"]')) box.checked = interventions.includes(box.value); updateOutcomes(); }
    // A free-text diagnosis replaces the catalogue one, so its pre-ticked suggestions no longer apply.
    if (target.id === 'nu-diagnosis-text' && target.value.trim() && !target.dataset.cleared) { target.dataset.cleared = '1'; for (const box of app.dialog.querySelectorAll('[name="nu-int"], [name="nu-outcome"]')) box.checked = false; updateOutcomes(); }
    // Only goals the nurse ticked or unticked survive a change of diagnosis; suggested ones follow the interventions.
    if (target.name === 'nu-outcome') target.dataset.touched = '';
    if (target.name === 'nu-int') updateOutcomes();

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
    if (target.id === 'nu-route') { app.dialog.querySelector('#nu-bristol-field').hidden = !target.value.endsWith('|Stool'); if (!target.value.endsWith('|Stool')) app.dialog.querySelector('#nu-bristol').value = ''; }
  });
  app.dialog.addEventListener('submit', event => {
    if (!(event.target.id || '').startsWith('nu-')) return;
    event.preventDefault();
    submit(event.target);
  });
}
