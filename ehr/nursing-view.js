// R6 browser views: Nursing care (care plan, devices, fluid balance, handover) and the Flowsheet, plus the nurse Tasks
// section, the shift handover dialog, dictation in the note editor and the intensive care fluid-balance panel.
// installNursing receives the app helpers once; the render functions return HTML for app.js and or-icu-view.js to place.
import { t, recordText, getLanguage } from './i18n.js';
import { audioBase64 } from './audio.js';
import { aiDocument, confirmRecording, offerVisitDraft } from './ai.js';
import { plainText } from './rich-text.js';
import { parseDateInput, dateInputPattern } from './date-input.js';
import { mayCompileNote } from './note-access.js';
import { getDemoNow, tallinnDate, tallinnTimeToISO, tests as labTests, vitalSummary, news2, overdueObservations, hasVitalSigns, vitalSigns } from './model.js';
import { allows } from './permissions.js';
import { activeEncounter, encounterRows } from './adt.js';
import { isAdmin, careTeamFor } from './care-teams.js';
import {
  canNurse, assessmentItems, nursingDiagnoses, nursingInterventions, nursingOutcomes, evaluationRatings, nursingSpecialties, intervalChoices, diagnosisById, interventionById, outcomeById,
  suggestDiagnoses, suggestInterventions, suggestOutcomes, deviceTypes, deviceType, removalReasons, deviceStatus, fluidRoutes, fluidBalance, balanceDay, currentShift, hourlyBalance,
  interventionSlots, deviceUse, checkAssessment, checkProblem, checkPerformed, checkEvaluation, checkDevice, checkDeviceCheck, checkRemoval, checkFluid, checkEscalation, metTeam, observationFrequencies,
  flowsheetRows, flowsheetRanges, flowsheetWindow, flowsheetColumns, rowPoints, medicationRows, limitFields, seedNursingConfig, configuredVitalSigns, checkNursingConfig, handoverSections, nursingDischargeSections,
  canPlanCare, mobilityDiagnosis, checkMedicalResponse, dietOptions, checkDiet, currentDiet,
  canRegisterDevice, krtAccesses, siteAppearances, tipStates, checkDeviceCorrection, sameSiteDevices, checkAcknowledgement, checkEducation, educationRecipients, teachBackResults,
  targetSigns, targetVitalSigns, observationTargetsValue,
} from './nursing.js';
import { taskDialog, observationSchedule, taskWard } from './patient-case-view.js';
import { canDocumentTheatre, openStatuses } from './or-icu.js';
import { closedServiceStatuses, hasFastingCheck } from './orders.js';
import { departments } from './wards.js';
import { news2Alert, latestScoredVitals, lateAlertSets, sepsisScreen, alertOwnership } from './deterioration.js';
import { consultationOrigin, consultationRoute } from './consultation-coverage.js';
import { orderMedications } from './medication-view.js';
import { addButton, h, r, richText, field, select, searchableSelect, footer, errorBox, showError, value, panel, decimal, decimalText, decimalInput, useDictationSetting, icon } from './views.js';

let app = null;
const nursing = () => app.state.nursing || { entries: [], config: seedNursingConfig };
const ui = () => { app.state.nursingUi ||= { tab: 'plan', specialty: 'all', range: '24h', offset: 0, mode: 'table', fluidDay: 0 }; return app.state.nursingUi; };
const user = () => app.state.currentUser;
const can = () => canNurse(user());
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
  // A dialysis access belongs to the patient, not to the visit it was recorded in (X13: listed with the devices).
  return { ...rows, specialties: (record.specialties || []).filter(item => item.kind === 'dialysisAccess' || rows.specialties.includes(item)) };
}
const chartRecord = record => inChart(record) ? nursingEncounterRecord(record, app.state.encounterId) : record;
const live = item => item.status !== 'Entered in error';
const newestFirst = () => (app.state.settings?.timelineDirection || 'newest') === 'newest';
const dayStart = () => app.state.settings?.fluidBalanceDayStart || '07:00';
const ml = value => t('{volume} mL', { volume: Math.round(value) });
const signed = value => (value > 0 ? '+' : '') + Math.round(value);
const button = (label, data, primary = false) => `<button class="${primary ? 'primary-button' : 'secondary-button'}" ${data}>${h(t(label))}</button>`;
// Translates a compiled summary line; times are formatted and catalogue words translated.
// "Continuous" is also an infusion frequency, translated as an infusion; for observations it means continuous monitoring.
const frequencyLabel = item => t(item === 'Continuous' ? 'Continuous monitoring' : item);
function lineText(line) {
  const params = Object.fromEntries(Object.entries(line.params || {}).map(([key, entry]) => [key, key === 'time' ? app.stamp(entry) : key === 'date' ? app.date(entry + 'T12:00:00Z', { year: 'numeric' }) : typeof entry === 'string' ? recordText(entry) : typeof entry === 'number' ? decimalText(entry) : entry]));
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
    const status = fasting ? `<span class="badge teal">${h(t(fasting.na ? 'Not applicable' : 'Fasting recorded'))}</span> ${h(fasting.by || '')} · ${app.stamp(fasting.time || fasting.at)}` : study ? '' : h(t('Fasting recorded')) + ' · ' + h(t('Missing'));
    const action = study ? button(fasting ? 'Undo fasting confirmation' : 'Confirm fasting', `data-nu-fasting="${h(op.id)}" data-nu-patient="${h(op.patientId)}"`)
      : button('Preparation', `data-or-case="${h(op.id)}" data-or-tab-open="prep"`);
    return `<li class="spread wrap"><span><strong>${r(op.label)}</strong> · ${when}${status ? `<br><span class="small">${status}</span>` : ''}</span>${action}</li>`;
  }).join('');
  return `<section class="${tasks ? 'task-section' : 'panel panel-body'}"><h3>${h(t('Procedure preparation'))}</h3><ul class="nursing-list">${items}</ul></section>`;
}

// ---- Nursing care view ----
export function renderNursingCare() {
  const record = chartRecord(app.record());
  const tabs = [['plan', 'Care plan'], ['devices', 'Lines and devices'], ['fluids', 'Fluid balance'], ['handover', 'Handover']];
  const view = ui();
  const body = view.tab === 'devices' ? devicesTab(record) : view.tab === 'fluids' ? fluidsTab(record) : view.tab === 'handover' ? handoverTab(record) : planTab(record);
  return `<div class="segmented" aria-label="${h(t('Nursing care views'))}">${tabs.map(([id, label]) => `<button data-nu-tab="${id}" aria-pressed="${view.tab === id}">${h(t(label))}</button>`).join('')}</div>${app.state.encounterId === 'all' ? `<p class="small muted">${h(t('Select an encounter before recording nursing care.'))}</p>` : ''}${view.tab === 'plan' ? preparationList(preparations(record)) : ''}${body}`;
}

function planTab(record) {
  const assessment = entriesOf(record, 'assessment').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  const answers = assessment ? `<dl class="source-details">${assessmentItems.map(item => `<dt>${h(t(item.label))}</dt><dd>${h(t(item.options.find(([id]) => id === assessment.answers[item.id])?.[1] || 'Not assessed'))}</dd>`).join('')}</dl><p class="small muted">${app.stamp(assessment.time)} · ${h(assessment.by)}${assessment.note ? ` · ${h(assessment.note)}` : ''}</p>` : `<p class="small muted">${h(t('No nursing assessment recorded.'))}</p>`;
  // Risk scores nurses use with the assessment, opened in the shared score dialog (patient-case-view.js).
  const latestScore = id => (record.scores || []).filter(item => item.scoreId === id && item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
  const riskScores = app.state.role === 'clinician' ? `<p class="small"><strong>${h(t('Risk scores'))}</strong></p><ul class="nursing-list">${[['braden', 'Braden'], ['morse', 'Morse'], ['fourat', '4AT']].map(([id, label]) => { const last = latestScore(id); return `<li><button class="secondary-button" data-pc-score="${id}">${h(label)}</button> ${last ? `<span class="small">${r(last.display)}${last.band ? ` · ${r(last.band)}` : ''} · ${app.stamp(last.at)}</span>` : `<span class="small muted">${h(t('Not assessed'))}</span>`}</li>`; }).join('')}</ul>` : '';
  const encounterId = encounterOf(record);
  const medicalNote = (record.notes || []).filter(note => mayCompileNote(note) && (note.kind || 'clinical') === 'clinical' && note.status !== 'Voided').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time))[0];
  const medical = `<dl class="source-details"><dt>${h(t('Reason for visit'))}</dt><dd>${r(record.encounters.find(item => item.id === encounterId)?.reason || (encounterId === 'current' ? record.patient.admissionReason : '') || '–')}</dd><dt>${h(t('Conditions'))}</dt><dd>${record.patient.conditions.map(r).join(', ')}</dd><dt>${h(t('Allergies'))}</dt><dd>${record.patient.allergies.map(r).join(', ')}</dd></dl>${medicalNote ? `<p class="small"><strong>${r(medicalNote.title)}</strong> · ${h(medicalNote.author)}</p><p class="small nursing-excerpt">${h(plainText(medicalNote.version ? medicalNote.body : recordText(medicalNote.body)).slice(0, 600))}</p>` : `<p class="small muted">${h(t('No doctor’s note in this encounter.'))}</p>`}`;
  const problems = entriesOf(record, 'problem').toSorted((a, b) => (a.status === 'Active' ? 0 : 1) - (b.status === 'Active' ? 0 : 1) || Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const today = tallinnDate(getDemoNow()), dayFrom = balanceDay('00:00').from, dayTo = balanceDay('00:00').to;
  const problemCard = problem => {
    const slots = interventionSlots(problem, nursing().entries, dayFrom, dayTo);
    const interventions = problem.interventions.map(planned => {
      const chips = slots.filter(slot => slot.interventionId === planned.id).map(slot => `<button class="dose-chip ${slot.done ? 'given' : Date.parse(slot.at) < Date.parse(getDemoNow()) ? 'missed' : 'record'}" ${problem.status === 'Active' && canPlanCare(user(), problem.diagnosisId) ? `data-nu-perform="${h(problem.id)}|${h(planned.id)}|${h(slot.at)}"` : 'disabled'}>${app.time(slot.at)} · ${h(t(slot.done ? 'Done' : Date.parse(slot.at) < Date.parse(getDemoNow()) ? 'Overdue' : 'Due'))}</button>${!slot.done && Date.parse(slot.at) < Date.parse(getDemoNow()) && can() ? (() => { const task = app.state.tasks.find(task => task.source?.problemId === problem.id && task.source.interventionId === planned.id && task.source.at === slot.at); return task ? `<span class="small">${h(t('Handed over'))}: ${h((app.state.demoUsers || []).find(person => person.id === task.assignedTo)?.name || task.assignedTo)} · ${h(t(task.status === 'open' ? 'Open' : 'Done'))}</span>` : `<button class="text-button" data-nu-care-handover="${h(problem.id)}|${h(planned.id)}|${h(slot.at)}">${h(t('Hand over overdue care'))}</button>`; })() : ''}`).join('');
      return `<li><strong>${h(t(interventionById(planned.id).label))}</strong> · ${h(t('every {hours} h', { hours: planned.everyHours }))}<div class="task-chips">${chips}</div>${problem.status === 'Active' && canPlanCare(user(), problem.diagnosisId) ? button('Record intervention now', `data-nu-perform="${h(problem.id)}|${h(planned.id)}|${h(getDemoNow())}"`) : ''}</li>`;
    }).join('');
    const evaluations = problem.evaluations.map(item => `<li class="small">${app.stamp(item.time)} · ${h(t(item.rating))}${item.note ? ` · ${h(item.note)}` : ''} · ${h(item.by)}</li>`).join('');
    // SIM12 3S3: say why the time slots cannot be pressed.
    const locked = problem.status !== 'Active' ? 'This problem is resolved; no more interventions are recorded.' : !canPlanCare(user(), problem.diagnosisId) ? 'Nurses record these interventions; physiotherapists record the mobility plan.' : '';
    const changed = problem.planChanges?.at(-1);
    return `<article class="nursing-problem"><div class="spread"><h3>${h(t(diagnosisById(problem.diagnosisId).label))} <span class="badge ${problem.status === 'Active' ? 'teal' : 'neutral'}">${h(t(problem.status))}</span></h3><div class="row">${problem.status === 'Active' && canPlanCare(user(), problem.diagnosisId) && writable(record) ? button('Change plan', `data-nu-plan="${h(problem.id)}"`) : ''}${problem.status === 'Active' && can() ? button('Evaluate', `data-nu-evaluate="${h(problem.id)}"`) : ''}</div></div>
      ${changed ? `<p class="small muted">${h(t('Plan changed by {name} · {time}', { name: changed.by, time: app.stamp(changed.time) }))}</p>` : ''}${locked && slots.length ? `<p class="small muted">${h(t(locked))}</p>` : ''}
      ${problem.approvedAt ? `<p class="small muted">${h(t('Approved by {name} · {time}', { name: problem.approvedBy, time: app.stamp(problem.approvedAt) }))}</p>` : ''}
      ${problem.goal ? `<p class="small">${h(t('Goal'))}: ${h(problem.goal)}</p>` : ''}<p class="small">${h(t('Expected outcomes'))}: ${problem.outcomes.map(id => h(t(outcomeById(id).label))).join('; ')}</p><ul class="nursing-list">${interventions}</ul>${evaluations ? `<ul class="nursing-list">${evaluations}</ul>` : ''}</article>`;
  };
  const view = ui();
  // SIM12 2N14: an escalation (e.g. after a fall) can be recorded without a NEWS2 alert; it is tied to the latest observation set.
  const lastVitals = (record.vitals || []).filter(item => item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  const performed = entriesOf(record, 'intervention').map(item => ({ time: item.time, specialty: interventionById(item.interventionId).specialty, label: t(interventionById(item.interventionId).label), detail: item.note, by: item.by, entry: item }));
  const notes = (record.notes || []).filter(note => mayCompileNote(note) && note.kind === 'nursing' && note.status !== 'Voided').map(note => ({ time: note.time, specialty: 'General nursing', label: t('Nursing note'), body: richText(note.version ? note.body : recordText(note.body)), by: note.version ? note.author : recordText(note.author), note }));
  const escalations = entriesOf(record, 'escalation').map(item => ({ time: item.calledAt, specialty: 'General nursing', label: t('Deterioration escalated'), detail: [item.called, item.response, item.frequency && frequencyLabel(item.frequency), item.actions, ...(item.responses || []).map(responseText)].filter(Boolean).join(' · '), by: item.by, entry: item }));
  const education = entriesOf(record, 'education').map(item => ({ time: item.time, specialty: 'General nursing', label: t('Patient education'), detail: [item.topic, t(item.recipient), t(item.teachBack), item.note].filter(Boolean).join(' · '), by: item.by, entry: item }));
  const chronology = [...performed, ...notes, ...escalations, ...education].filter(item => view.specialty === 'all' || item.specialty === view.specialty).toSorted((a, b) => (newestFirst() ? -1 : 1) * (Date.parse(a.time) - Date.parse(b.time)));
  // Same entry layout as the doctors' documentation list: date, title, author, then the text in full.
  const recordList = chronology.map(item => {
    const error = item.entry && !live(item.entry);
    const head = `<time datetime="${h(item.time)}"><span>${app.date(item.time, { year: 'numeric' })}</span><small>${app.time(item.time)}</small></time><span class="document-summary"><strong>${h(item.label)}</strong>${error ? `<span class="badge neutral">${h(t('Entered in error'))}</span>` : ''}</span><span class="document-author"><span>${h(item.by)}</span><small>${h(t(item.specialty))}</small></span>`;
    return `<article class="document-entry${error ? ' nursing-error' : ''}">${item.note ? `<button class="document-row" data-note="${h(item.note.id)}">${head}</button>` : `<div class="document-row">${head}</div>`}${item.body || item.detail ? `<div class="document-body">${item.body || h(item.detail)}</div>` : ''}${item.entry && live(item.entry) && can() ? `<div class="document-actions row wrap"><button class="text-button" data-nu-error="${h(item.entry.id)}">${h(t('Entered in error'))}</button></div>` : ''}</article>`;
  }).join('');
  return `<div class="workspace-grid"><div class="stack">
    <div class="nursing-pair">${panel('Nursing assessment', answers + riskScores, can() && writable(record) ? addButton('New nursing assessment', 'data-nu-assess') : '')}${panel('Medical history', medical)}</div>
    ${panel('Care plan', problems.map(problemCard).join('') || `<p class="small muted">${h(t('No nursing diagnoses on the care plan.'))}</p>`, can() && writable(record) ? addButton('Add nursing diagnosis', 'data-nu-problem') : canPlanCare(user(), mobilityDiagnosis) && writable(record) ? addButton('Add mobility plan', `data-nu-problem="${mobilityDiagnosis}"`) : '')}
    ${panel('Nursing record', recordList ? `<div class="document-list">${recordList}</div>` : `<p class="empty">${h(t('No nursing entries.'))}</p>`, `${can() && writable(record) ? button('Record patient education', 'data-nu-education') : ''}${can() && writable(record) && lastVitals ? button('Record escalation', `data-nu-escalate="${h(lastVitals.id)}"`) : ''}${writable(record) ? addButton('Report incident', 'data-adm-incident-new="chart"') : ''}<label class="field compact">${h(t('Specialty'))}${select('nu-specialty', 'Specialty', [['all', h(t('All specialties'))], ...nursingSpecialties.map(item => [item, h(t(item))])], view.specialty)}</label>`)}
    </div><aside class="context-rail">${panel('Nursing discharge summary', `<p class="small">${h(t('Compiled from the assessment, care plan, interventions, devices and patient education of this stay.'))}</p>`, can() && encounterOf(record) ? button('Preview, print or send', 'data-nu-send-discharge') + button('Compile', 'data-nu-summary="discharge"') : '')}${observationSchedule(record, { editable: can() && writable(record), user: user(), stamp: app.stamp })}${dietPanel(record)}</aside></div>`;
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
    return `<tr><td><strong>${h(t(type.label))}</strong>${sameSite}<br><span class="small">${h(device.site)}${device.size ? ` · ${h(device.size)}` : ''}${device.lengthCm ? ` · ${h(t('{cm} cm at the nose', { cm: decimalText(device.lengthCm) }))}` : ''}${device.ph ? ` · pH ${h(decimalText(device.ph))}` : ''} · ${h(t('check every {hours} h', { hours: device.checkHours || type.checkHours }))}${device.checklistNotApplicable ? ` · ${h(t('Not applicable: {steps}', { steps: device.checklistNotApplicable.map(step => t(step)).join(', ') }))}` : ''}</span>${details}${planned ? `<br><span class="small">${h(planned.body ? t('Removal planned {time}: {details}', { time: app.stamp(planned.dueAt), details: planned.body }) : t('Removal planned {time}', { time: app.stamp(planned.dueAt) }))}</span>` : ''}</td><td>${device.insertedTimeUnknown ? `${app.date(device.insertedAt, { year: 'numeric' })} · ${h(t('time not known'))}` : app.stamp(device.insertedAt)}<br><span class="small muted">${h(device.insertedElsewhere ? t('Registered by {name}', { name: device.by }) : device.by)}</span></td><td>${h(t('{days} days', { days: decimalText(Math.round(status.days * 10) / 10) }))}${status.changeHours ? `<br><span class="small muted">${h(t('max {days} days', { days: decimalText(Math.round(status.changeHours / 24 * 10) / 10) }))}</span>` : ''}</td>
      <td>${device.removedAt ? `${h(t('Removed'))} ${app.stamp(device.removedAt)} · ${h(t(device.removalReason))}${removal ? `<br><span class="small">${removal}</span>` : ''}` : reminders}</td><td>${!device.removedAt && can() ? `${button('Check', `data-nu-check="${h(device.id)}"`)} ${button('Remove', `data-nu-remove="${h(device.id)}"`)} ${button('Correct', `data-nu-correct="${h(device.id)}"`)} ${planned ? '' : button('Plan removal', `data-nu-plan-removal="${h(device.id)}"`)}` : ''}</td></tr>`;
  };
  // X13: dialysis accesses of the KRT record, read-only here; checks need the catheter registered as a device.
  const accesses = krtAccesses(record, devices), accessDay = access => app.date(access.values.created + 'T12:00:00Z', { year: 'numeric' });
  const accessRow = access => `<tr><td><strong>${h(t(access.values.type))}</strong><br><span class="small">${h(access.values.site || '–')}</span><br><span class="small muted">${h(t('From the dialysis access record (nephrology)'))}</span></td><td>${accessDay(access)}<br><span class="small muted">${h(access.author || '')}</span></td><td>${h(t('{days} days', { days: Math.max(0, Math.floor((Date.parse(getDemoNow()) - Date.parse(access.values.created + 'T00:00:00Z')) / 864e5)) }))}</td><td></td><td></td></tr>`;
  const table = devices.length || accesses.length ? `<div class="table-scroll"><table><thead><tr>${['Device', 'Inserted', 'In place', 'Reminders', ''].map(label => `<th>${label ? h(t(label)) : ''}</th>`).join('')}</tr></thead><tbody>${devices.map(row).join('')}${accesses.map(accessRow).join('')}</tbody></table></div>` : `<p class="small muted">${h(t('No devices registered.'))}</p>`;
  const from = new Date(Date.parse(getDemoNow()) - 30 * 24 * 3600000).toISOString();
  const usage = deviceUse(app.records(), nursing().entries, from, getDemoNow());
  const types = deviceTypes.filter(type => usage.some(item => item.devices[type.id]));
  const usageTable = `<div class="table-scroll"><table><thead><tr><th>${h(t('Ward'))}</th><th>${h(t('Patient-days'))}</th>${types.map(type => `<th>${h(t(type.label))}</th>`).join('')}</tr></thead><tbody>${usage.map(item => `<tr><td>${r(item.ward)}</td><td>${item.patientDays}</td>${types.map(type => `<td>${item.devices[type.id] ? `${item.devices[type.id].days} · ${item.devices[type.id].per1000 ?? '–'}‰` : '–'}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="small muted">${h(t('Device-days and device-days per 1,000 patient-days, last 30 days.'))}</p>`;
  return `<div class="stack">${panel('Lines and devices', table, canRegisterDevice(user()) && writable(record) ? button('Register device', 'data-nu-device', true) : '')}${panel('Device use by ward', usageTable)}</div>`;
}

// Hourly running balance as a line, net per hour as bars, on one time axis.
function balanceChart(rows) {
  if (!rows.length) return '';
  const values = rows.flatMap(item => [item.running, item.net]), top = Math.max(100, ...values.map(Math.abs));
  const x = index => 60 + index / Math.max(1, rows.length - 1) * 910, y = number => 100 - number / top * 80;
  const order = newestFirst() ? rows.map((_, index) => rows.length - 1 - index) : rows.map((_, index) => index);
  const bars = rows.map((item, index) => `<rect x="${x(order[index]) - 6}" y="${Math.min(y(item.net), 100)}" width="12" height="${Math.abs(y(item.net) - 100)}" class="${item.net < 0 ? 'nursing-out' : 'nursing-in'}"><title>${app.time(item.time)} · ${h(t('{volume} mL', { volume: signed(item.net) }))}</title></rect>`).join('');
  const line = `<polyline fill="none" stroke="#2f6fb3" stroke-width="2" points="${rows.map((item, index) => `${x(order[index]).toFixed(1)},${y(item.running).toFixed(1)}`).join(' ')}"/>`;
  return `<svg class="or-chart" viewBox="0 0 1000 200" role="img" aria-label="${h(t('Running fluid balance'))}"><line x1="60" x2="980" y1="100" y2="100" class="or-grid"/><text x="54" y="24" text-anchor="end">${signed(top)}</text><text x="54" y="104" text-anchor="end">0</text><text x="54" y="184" text-anchor="end">${signed(-top)}</text>${bars}${line}<text x="${x(order[0])}" y="198" text-anchor="middle">${app.time(rows[0].time)}</text><text x="${x(order.at(-1))}" y="198" text-anchor="middle">${app.time(rows.at(-1).time)}</text><text x="70" y="14" fill="#2f6fb3">${h(t('Running balance (mL)'))}</text></svg>`;
}
export function fluidPanel(record, { compact = false, readOnly = false } = {}) {
  record = chartRecord(record);
  const view = ui(), day = balanceDay(dayStart(), getDemoNow(), view.fluidDay, app.state.settings?.fluidBalanceDayShift || '08:00'), entries = entryRows(record);
  const until = Date.parse(day.to) > Date.parse(getDemoNow()) ? getDemoNow() : day.to;
  const periods = [...day.shifts.map(shift => ({ label: t(shift.label), ...fluidBalance(record, entries, shift.from, shift.to) })), { label: t('Day time {from}–{to}', { from: app.time(day.dayTime.from), to: app.time(day.dayTime.to) }), ...fluidBalance(record, entries, day.dayTime.from, day.dayTime.to) }, { label: t('24 hours'), total: true, ...fluidBalance(record, entries, day.from, day.to) }];
  const totals = `<div class="table-scroll"><table><thead><tr>${['Period', 'Intake', 'Output', 'Net'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${periods.map(item => `<tr class="${item.total ? 'nursing-total' : ''}"><td>${h(item.label)}</td><td>${ml(item.intake)}</td><td>${ml(item.output)}</td><td>${h(t('{volume} mL', { volume: signed(item.net) }))}</td></tr>`).join('')}</tbody></table></div>`;
  const stools = entries.filter(item => item.kind === 'fluid' && item.patientId === record.patient.id && item.route === 'Stool' && live(item) && Date.parse(item.time) >= Date.parse(day.from) && Date.parse(item.time) < Date.parse(day.to));
  const routes = [...Object.entries(periods.at(-1).byRoute).map(([route, volume]) => `${h(t(route))} ${ml(volume)}`), ...(stools.length ? [h(t('Stools: {count} (Bristol {types})', { count: stools.length, types: stools.map(item => item.bristol || '–').join(', ') }))] : [])].join(' · ');
  const hourly = hourlyBalance(record, entries, day.from, until);
  const shown = newestFirst() ? hourly.toReversed() : hourly;
  const hourlyTable = `<details><summary>${h(t('Hourly balance'))}</summary><div class="table-scroll"><table><thead><tr>${['Hour', 'Intake', 'Output', 'Net', 'Running balance'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${shown.map(item => `<tr><td>${app.time(item.time)}</td><td>${item.intake || ''}</td><td>${item.output || ''}</td><td>${signed(item.net)}</td><td>${signed(item.running)}</td></tr>`).join('')}</tbody></table></div></details>`;
  const nav = `<div class="row">${button('Previous day', 'data-nu-fluid-day="-1"')}${button('Today', 'data-nu-fluid-day="0"')}${button('Next day', `data-nu-fluid-day="1" ${view.fluidDay >= 0 ? 'disabled' : ''}`)}</div>`;
  const actions = `${!readOnly && can() && writable(record) && record.patient.location.setting !== 'Outpatient' ? button('Record intake or output', `data-nu-fluid="${h(record.patient.id)}"`, !compact) : ''}`;
  return panel('Fluid balance', `<p class="small muted">${h(t('Balance day {from} – {to}. Infusions are counted from the pump record.', { from: app.stamp(day.from), to: app.stamp(day.to) }))}</p>${compact ? '' : nav}${totals}${routes ? `<p class="small">${routes}</p>` : ''}${balanceChart(hourly)}${hourlyTable}`, actions);
}
function fluidsTab(record) {
  const entries = entriesOf(record, 'fluid').toSorted((a, b) => (newestFirst() ? -1 : 1) * (Date.parse(a.time) - Date.parse(b.time)));
  const list = entries.map(item => `<li class="${live(item) ? '' : 'nursing-error'}">${app.stamp(item.time)} · ${h(t(item.direction === 'in' ? 'Intake' : 'Output'))} · ${h(t(item.route))}${item.bristol ? ` · ${h(t('Bristol type {type}', { type: item.bristol }))}` : ''}${item.route === 'Not passed urine' || (item.route === 'Stool' && !item.volume) ? '' : ` · ${ml(item.volume)}`}${item.note ? ` · ${h(item.note)}` : ''} · <span class="small muted">${h(item.by)}${live(item) ? '' : ` · ${h(t('Entered in error'))}`}</span>${live(item) && can() ? ` <button class="text-button" data-nu-error="${h(item.id)}">${h(t('Entered in error'))}</button>` : ''}</li>`).join('');
  return `<div class="stack">${fluidPanel(record)}${panel('Intake and output entries', `<ul class="nursing-list">${list || `<li class="small muted">${h(t('No entries.'))}</li>`}</ul>`)}</div>`;
}

// SIM12 0N42: chemotherapy started from the oncology course (e.g. a 46-hour pump) is not a medication-chart infusion, so the handover lists it separately.
const runningChemo = record => (app.state.infectionOncology?.rows || []).filter(row => row.type === 'course' && row.patientId === record.patient.id).flatMap(course => (course.cycles || []).flatMap(cycle => (cycle.dosePlan || []).filter(drug => (cycle.administrations || []).filter(item => item.drugId === drug.id && ['start', 'stop'].includes(item.action)).at(-1)?.action === 'start').map(drug => drug.label)));
const shiftStart = () => currentShift(dayStart()).from;
function handoverTab(record) {
  const sections = handoverSections(record, { chemo: runningChemo(record), entries: entryRows(record), orders: encounterRows(app.state.orders || [], app.state.encounterId), since: shiftStart(), tasks: app.state.tasks || [] });
  return panel('Shift handover summary', `<p class="small muted">${h(t('Compiled from data recorded since the shift started at {time}.', { time: app.time(shiftStart()) }))}</p>${sectionsHtml(sections)}`, can() && encounterOf(record) ? button('Send nursing discharge summary', 'data-nu-send-discharge') + button('Transfer handover (SBAR)', 'data-nu-summary="transfer"') + button('Save as nursing note', 'data-nu-summary="handover"', true) : '');
}
// Preview of what the national nursing discharge summary carries; it prints with the discharge print layout (data-epi-print)
// and sending reuses the External systems exchange (tis-document), addressed to the receiving unit when the discharge named one.
function sendDischargeDialog() {
  const record = chartRecord(current()), encounterId = encounterOf(record), encounter = record.encounters.find(item => item.id === encounterId);
  const notes = (record.notes || []).filter(note => mayCompileNote(note) && note.kind === 'nursing' && note.encounterId === encounterId && note.status !== 'Voided');
  const printIdentity = identity(record) || `<div class="print-only">${app.patientIdentity(record.patient, true)}</div>`;
  app.openDialog('Nursing discharge summary', `<div class="print-only print-header"><strong>${h(t('Taara Regional Hospital'))}</strong><span>${h(t('Demonstration document with fictional data'))}</span></div>${printIdentity}<form id="ix-exchange-form" class="stack" data-type="tis-document"><input type="hidden" id="ix-encounter" value="${h(encounterId)}"/><input type="hidden" id="ix-in-documentType" value="nursing-epicrisis"/>
    <p class="small muted print-hide">${h(t('This content is sent to the health information system (TIS, demo). Check it before sending.'))}</p>${field('Addressee (institution/unit, optional)', `<input id="ix-in-addressee" data-suggestions="nu-addressee-list" maxlength="160" autocomplete="off" value="${h(encounter?.receivingHospital || '')}"/><datalist id="nu-addressee-list">${['Family nurse', 'Home care nursing', 'Dialysis unit', 'Nursing home', 'Rehabilitation unit'].map(item => `<option value="${h(t(item))}"></option>`).join('')}</datalist>`)}${sectionsHtml(nursingDischargeSections(record, { entries: entryRows(record), tasks: app.state.tasks || [] }))}
    <h3>${h(t('Nursing notes'))}</h3><ul class="nursing-list">${notes.map(note => `<li>${app.stamp(note.time)} · ${h(note.title || t('Nursing note'))} · ${h(note.author)}</li>`).join('') || `<li class="small muted">${h(t('No entries.'))}</li>`}</ul>${errorBox()}</form>`, footer('ix-exchange-form', 'Send', `<button type="button" class="secondary-button" data-epi-print>${h(t('Print'))}</button>`), 'Nursing care');
}
const sectionsHtml = sections => sections.map(section => `<h3>${h(t(section.label))}</h3><ul class="nursing-list">${section.lines.map(line => `<li>${h(lineText(line))}</li>`).join('')}</ul>`).join('');

// Compiles a summary into an editable note; the ticked sections are inserted.
function summaryDialog(kind) {
  const record = chartRecord(current());
  const sections = kind !== 'discharge' ? handoverSections(record, { chemo: runningChemo(record), entries: entryRows(record), orders: encounterRows(app.state.orders || [], inChart(record) ? app.state.encounterId : 'all'), since: shiftStart(), tasks: app.state.tasks || [] }) : nursingDischargeSections(record, { entries: entryRows(record), tasks: app.state.tasks || [] });
  app.state.nursingSummary = { kind, sections };
  const checks = sections.map(section => `<label class="check-row"><input type="checkbox" data-nu-section="${section.id}" checked/> ${h(t(section.label))}</label>`).join('');
  // A transfer handover (ward to ward, ward to intensive care) is written as SBAR to a named recipient.
  const people = (app.state.demoUsers || []).filter(person => ['nurse', 'doctor', 'resident'].includes(person.role));
  const extra = kind === 'discharge' ? field('Recommendations for further care', `<input id="nu-recommend" maxlength="500" autocomplete="off"/>`)
    : kind === 'transfer' ? `<div class="field-grid">${field('Handed over to (name and unit)', `<input id="nu-recipient" data-suggestions="nu-recipient-list" maxlength="120" autocomplete="off" required/><datalist id="nu-recipient-list">${people.map(person => `<option value="${h(person.name)}"></option>`).join('')}</datalist>`)}${field('Recommendation', `<input id="nu-recommend" maxlength="500" autocomplete="off"/>`)}</div>` : '';
  app.openDialog(summaryTitles[kind], `<form id="nu-summary-form" class="stack" data-encounter="${h(encounterOf(record))}">${identity(record)}<fieldset><legend>${h(t('Insert from the record'))}</legend><div class="choice-list">${checks}</div></fieldset>${extra}${field('Note text', `<textarea data-rich-text id="nu-summary-text" rows="12" maxlength="20000" spellcheck="true" lang="${getLanguage()}"></textarea>`)}<p class="small muted">${h(t('Save as draft keeps the note unfinished so you can edit it later. Save as final nursing note completes it in the nursing record.'))}${kind === 'discharge' ? ' ' + h(t('Only final nursing notes are included when the nursing discharge summary is sent.')) : ''}</p>${errorBox()}</form>`, footer('nu-summary-form', 'Save as final nursing note', `<button type="button" class="secondary-button" data-nu-summary-draft>${h(t('Save as draft'))}</button>`), 'Nursing care');
  composeSummary();
}
const summaryTitles = { handover: 'Shift handover summary', transfer: 'Transfer handover (SBAR)', discharge: 'Nursing discharge summary' };
const sbar = [['Situation', ['limits', 'observations']], ['Background', ['doctor', 'medications', 'infusions']], ['Assessment', ['fluids', 'plan', 'devices', 'results', 'notes']]];
function composeSummary() {
  const summary = app.state.nursingSummary, chosen = new Set([...app.dialog.querySelectorAll('[data-nu-section]:checked')].map(item => item.dataset.nuSection));
  const recommendations = value('nu-recommend'), recipient = summary.kind === 'transfer' ? value('nu-recipient') : '';
  const sectionText = section => `${t(section.label)}:\n${section.lines.map(line => `- ${lineText(line)}`).join('\n')}`;
  const parts = summary.kind === 'transfer'
    ? [...sbar.map(([heading, ids]) => [`${t(heading).toUpperCase()}`, ...summary.sections.filter(section => ids.includes(section.id) && chosen.has(section.id)).map(sectionText)].join('\n')), `${t('Recommendation').toUpperCase()}\n${recommendations || '–'}`]
    : [...summary.sections.filter(section => chosen.has(section.id)).map(sectionText), ...(recommendations ? [`${t('Recommendations for further care')}:\n${recommendations}`] : [])];
  app.dialog.querySelector('#nu-summary-text').value = [t(summaryTitles[summary.kind]), ...(recipient ? [t('Handed over to: {name}', { name: recipient })] : []), ...parts].join('\n\n');
}

// ---- Flowsheet ----
export function renderFlowsheet() {
  const record = chartRecord(app.record()), view = ui(), config = nursing().config;
  const selected = record.encounters.find(item => item.id === encounterOf(record));
  const until = selected?.end || getDemoNow(), started = selected?.start || (app.state.encounterId === 'all' ? record.encounters.toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start))[0]?.start : getDemoNow());
  const span = flowsheetWindow(view.range, view.offset, until, new Date(Math.min(Date.parse(started || until), Date.parse(until))).toISOString());
  const latest = (record.vitals || []).filter(item => live(item) && hasVitalSigns(item.values) && Date.parse(item.time) >= Date.parse(span.from) && Date.parse(item.time) < Date.parse(span.to)).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1), news = latest && news2(latest.values);
  const latestText = latest ? `<p class="small flowsheet-latest" data-nu-latest>${h(t('Latest {time}: {values}', { time: app.stamp(latest.time), values: `${news ? `NEWS2 ${news.score} · ` : ''}${vitalSummary(latest.values)}` }))}</p>` : '';
  const source = { record, entries: entryRows(record), operations: encounterRows(app.state.orIcu?.operations || [], app.state.encounterId) };
  const signs = targetVitalSigns(config, record.patient.observationTargets);
  const rows = config.rows.map(id => flowsheetRows.find(row => row.id === id)).filter(Boolean);
  // The medicines follow the medication chart's order; anaesthesia drugs have no prescription and come last.
  const given = rows.some(row => row.id === 'medications') ? medicationRows(source, span.from, span.to) : [];
  const medicines = [...orderMedications(given.filter(med => med.medication), med => med.medication), ...given.filter(med => !med.medication)];
  const data = rows.flatMap(row => row.id === 'medications' ? medicines.map(med => ({ row, med, points: medicationPoints(med, span.from) })) : [{ row, points: rowPoints(row.id, source, span.from, span.to) }]);
  const times = flowsheetColumns(data.flatMap(item => item.points), span.from, span.to);
  const columns = newestFirst() ? times.toReversed() : times;
  const unitOf = row => row.id.startsWith('lab:') ? labTests[row.id.slice(4)]?.unit : ['intake', 'output', 'net'].includes(row.id) ? 'mL' : signs.find(sign => sign.id === (row.id === 'bp' ? 'systolic' : row.id))?.unit;
  const normal = (id, number) => { const sign = signs.find(item => item.id === id); return sign?.normal && (number < sign.normal[0] || number > sign.normal[1]); };
  // The range each observation row is flagged against: the default normal range, or the doctor's target for this patient.
  const rangeSigns = row => signs.filter(sign => (row.id === 'bp' ? ['systolic', 'diastolic'] : [row.id]).includes(sign.id) && sign.normal);
  const rangeText = row => {
    const shown = rangeSigns(row), text = shown.map(sign => `${decimalText(sign.normal[0])}–${decimalText(sign.normal[1])}`).join(' / ');
    return !shown.length ? '' : shown.some(sign => sign.target) ? ` · <strong class="flowsheet-target">${h(t('Target {range}', { range: text }))}</strong>` : ` · ${h(text)}`;
  };
  const cell = (row, inside = []) => {
    if (!inside.length) return '<td class="flowsheet-empty"><span aria-hidden="true">–</span></td>';
    if (inside[0].event) return `<td class="flowsheet-events">${inside.map(item => `<span>${r(item.label)}</span>`).join('')}</td>`;
    if (inside[0].sum) return `<td>${row.id === 'net' ? signed(inside.reduce((sum, item) => sum + item.value, 0)) : Math.round(inside.reduce((sum, item) => sum + item.value, 0))}</td>`;
    return `<td>${inside.map(item => {
      const lab = row.id.startsWith('lab:') && labTests[row.id.slice(4)];
      const flagged = lab ? item.value < lab.reference[0] || item.value > lab.reference[1] : normal(row.id === 'bp' ? 'systolic' : row.id, item.value) || row.id === 'bp' && normal('diastolic', item.low);
      const outside = t(!lab && rangeSigns(row).some(sign => sign.target) ? 'Outside the target range' : 'Outside the normal range');
      const text = item.text ?? decimalText(item.value), label = t('{parameter} at {time}: {value}', { parameter: t(row.label), time: app.stamp(item.time), value: text }) + (flagged ? ' · ' + outside : '');
      const value = `${h(text)}${flagged ? `<span class="flowsheet-flag" aria-label="${h(outside)}">!</span>` : ''}`;
      const attributes = `class="flowsheet-value ${flagged ? 'vital-flag' : ''}" title="${h([label, item.source && recordText(item.source)].filter(Boolean).join(' · '))}"`;
      return item.vitalsId ? `<button type="button" ${attributes} data-vitals-id="${h(item.vitalsId)}" aria-label="${h(label)}">${value}</button>` : `<span ${attributes}>${value}</span>`;
    }).join('')}</td>`;
  };
  const header = columns.map(column => `<th scope="col" data-nu-time="${h(column)}"><time datetime="${h(column)}"><span>${h(app.date(column))}</span><strong>${h(app.time(column))}</strong></time></th>`).join('');
  let group = '';
  const body = data.map(({ row, points, med }) => {
    const heading = row.group !== group ? `<tr class="nursing-group"><th colspan="${columns.length + 1}">${h(t(row.group))}</th></tr>` : '';
    group = row.group;
    if (med) return heading + medicationRow(med, times, columns);
    const cells = Map.groupBy(points, item => Date.parse(item.time)), unit = unitOf(row);
    return `${heading}<tr data-nu-row="${h(row.id)}"><th scope="row"><span>${h(t(row.label))}</span>${unit ? `<small>${h(unit)}${['intake', 'output', 'net'].includes(row.id) ? ' · ' + h(t('Hourly total')) : rangeText(row)}</small>` : ''}</th>${columns.map(column => cell(row, cells.get(Date.parse(column)))).join('')}</tr>`;
  }).join('');
  const table = `<div class="table-scroll flowsheet-scroll" tabindex="0" role="region" aria-label="${h(t('Observation readings'))}"><table class="flowsheet"><thead><tr><th scope="col">${h(t('Parameter'))}</th>${header}</tr></thead><tbody>${body}</tbody></table></div>`;
  const graph = `<div class="flowsheet-scroll flowsheet-graphs" tabindex="0" role="region" aria-label="${h(t('Observation trends'))}"><div class="stack">${timeAxis(span.from, span.to, span.columns, span.columnHours)}${data.map(({ row, points, med }) => med ? medicationSpark(med, span.from, span.to, span.columns) : spark(row, points, span.from, span.to, signs, span.columns)).join('')}</div></div>`;
  const rangeLabels = { '1h': ['1 h', '1 hour'], '6h': ['6 h', '6 hours'], '24h': ['24 h', '24 hours'], '72h': ['3 d', '3 days'], '7d': ['7 d', '7 days'], encounter: ['Encounter', 'Whole encounter'] };
  const controls = `<div class="flowsheet-controls"><div class="segmented" aria-label="${h(t('Time range'))}">${[...Object.keys(flowsheetRanges), 'encounter'].map(id => `<button data-nu-range="${id}" aria-label="${h(t(rangeLabels[id][1]))}" aria-pressed="${view.range === id}">${h(t(rangeLabels[id][0]))}</button>`).join('')}</div><div class="row wrap flowsheet-actions">
    ${view.range === 'encounter' ? '' : `<div class="row">${button(newestFirst() ? 'Later' : 'Earlier', `data-nu-shift="${newestFirst() ? 1 : -1}" ${newestFirst() && view.offset >= 0 ? 'disabled' : ''}`)}${button('Now', 'data-nu-shift="0"')}${button(newestFirst() ? 'Earlier' : 'Later', `data-nu-shift="${newestFirst() ? -1 : 1}" ${!newestFirst() && view.offset >= 0 ? 'disabled' : ''}`)}</div>`}
    <div class="segmented" aria-label="${h(t('Display'))}">${[['table', 'Table'], ['graph', 'Graph']].map(([id, label]) => `<button data-nu-mode="${id}" aria-pressed="${view.mode === id}">${h(t(label))}</button>`).join('')}</div>
    ${can() && writable(record) ? button('Record observations', `data-vitals="now" data-vitals-unscheduled data-dose-patient="${h(record.patient.id)}"`, true) : ''}${allows(user(), 'prescribe') && writable(record) ? `<button class="secondary-button" data-nu-targets>${icon('edit')}${h(t('Observation targets'))}</button>` : ''}${isAdmin(user()) ? button('Configure flowsheet', 'data-nu-config') : ''}</div>
    <div class="flowsheet-summary"><p class="small muted flowsheet-period">${h(app.stamp(span.from))} – ${h(app.stamp(span.to))} · ${h(t('{count} recorded times', { count: columns.length }))}</p>${latestText}</div></div>`;
  const legend = medicines.length ? `<div class="mar-legend">${Object.entries(markClass).map(([status, css]) => `<span class="dose-chip ${css}">${h(t(status))}</span>`).join('')}${[['', 'Infusion'], [' live', 'Running']].map(([css, label]) => `<span class="dose-chip"><i class="flowsheet-key${css}"></i>${h(t(label))}</span>`).join('')}</div>` : '';
  return `<section class="panel flowsheet-panel">${controls}${columns.length ? (view.mode === 'graph' ? graph : table) + legend : `<p class="empty">${h(t('No readings in this period.'))}</p>`}</section>`;
}
// ---- Flowsheet medicines: a dose is a chip (table) or a dot (graph) in its status colour; an infusion is a line with its rate ----
const markClass = { Given: 'given', Skipped: 'skipped', Held: 'held', 'Not recorded': 'missed' };
const clip = (text, length) => text.length > length ? text.slice(0, length - 1) + '…' : text;
const rateLabel = (med, rate) => `${decimalText(rate)} ${t(med.medication.infusion.unit)}`;
const markTitle = mark => `${app.stamp(mark.time)} · ${recordText(mark.dose)} · ${t(mark.status)}${mark.status === 'Given' && mark.plannedAt && Date.parse(mark.plannedAt) !== Date.parse(mark.time) ? ' · ' + t('Planned {time}', { time: app.time(mark.plannedAt) }) : ''}`;
const runTitle = (med, run) => `${recordText(med.name)} · ${rateLabel(med, run.rate)} · ${app.stamp(run.from)} – ${run.running ? t('Running') : app.stamp(run.to)}`;
const medicationDetail = med => med.medication ? [med.segments.length && recordText(med.medication.dose), recordText(med.medication.route), med.volume && ml(med.volume), med.medication.status === 'Paused' && t('Paused')].filter(Boolean).join(' · ') : t('Anaesthesia');
// Column instants of a medicine: its doses, each rate change and recorded stop, and the window start for an infusion carried into it.
const medicationPoints = (med, from) => [...med.marks, ...med.segments.flatMap(run => [{ time: Date.parse(run.from) < Date.parse(from) ? from : run.from }, ...(run.stopped ? [{ time: run.to }] : [])])];
function medicationRow(med, times, columns) {
  let drawn = null;
  const cells = new Map(times.map(column => {
    const at = Date.parse(column);
    const chips = med.marks.filter(mark => Date.parse(mark.time) === at).map(mark => {
      const attributes = `class="dose-chip ${markClass[mark.status]}" title="${h(markTitle(mark))}"`;
      return mark.doseId ? `<button type="button" ${attributes} data-dose="${h(mark.doseId)}" data-dose-med="${h(mark.medicationId)}" aria-label="${h(recordText(med.name) + ' · ' + markTitle(mark))}">${r(mark.dose)}</button>` : `<span ${attributes}>${r(mark.dose)}</span>`;
    }).join('');
    const run = med.segments.find(item => at >= Date.parse(item.from) && (at < Date.parse(item.to) || item.running)), stop = !run && med.segments.find(item => item.stopped && Date.parse(item.to) === at);
    const line = run ? `<button type="button" class="flowsheet-run" data-infusion="${h(run.medicationId)}" title="${h(runTitle(med, run))}" aria-label="${h(runTitle(med, run))}">${run === drawn ? '' : h(rateLabel(med, run.rate))}</button>`
      : stop ? `<button type="button" class="dose-chip" data-infusion="${h(stop.medicationId)}" title="${h(app.stamp(stop.to))}">${h(t('Stopped'))}</button>` : '';
    drawn = run;
    return [column, `<td${run ? ` class="flowsheet-running${run.running ? ' live' : ''}"` : ''}>${chips}${line}</td>`];
  }));
  const name = med.medication ? `<button type="button" class="source-link" data-med="${h(med.id)}">${r(med.name)}</button>` : `<span>${r(med.name)}</span>`;
  return `<tr data-nu-row="medications" data-nu-med="${h(med.id)}"><th scope="row">${name}<small>${h(medicationDetail(med))}</small></th>${columns.map(column => cells.get(column)).join('')}</tr>`;
}
// The current time in a graph row, when the window includes it.
function nowLine(from, to, height) {
  const now = getDemoNow();
  return Date.parse(now) >= Date.parse(from) && Date.parse(now) < Date.parse(to) ? `<line x1="${graphX(now, from, to).toFixed(1)}" x2="${graphX(now, from, to).toFixed(1)}" y1="0" y2="${height}" class="flowsheet-now"><title>${h(t('Current time'))} ${app.time(now)}</title></line>` : '';
}
function medicationSpark(med, from, to, columns) {
  const start = Date.parse(from), end = Date.parse(to), x = time => 200 + (Math.min(Math.max(Date.parse(time), start), end) - start) / (end - start) * 780;
  const grid = columns.map(column => `<line x1="${x(column).toFixed(1)}" x2="${x(column).toFixed(1)}" y1="2" y2="38" class="or-grid"/>`).join('');
  const lines = med.segments.map(run => {
    const left = x(run.from), width = Math.max(x(run.to) - left, 3), rate = rateLabel(med, run.rate);
    return `<rect x="${left.toFixed(1)}" y="24" width="${width.toFixed(1)}" height="6" rx="2" class="flowsheet-bar${run.running ? ' live' : ''}"><title>${h(runTitle(med, run))}</title></rect>${width > rate.length * 6 ? `<text x="${(left + 2).toFixed(1)}" y="20" class="small">${h(rate)}</text>` : ''}`;
  }).join('');
  const dots = med.marks.map(mark => `<circle cx="${x(mark.time).toFixed(1)}" cy="22" r="5" class="flowsheet-dot ${markClass[mark.status]}"><title>${h(markTitle(mark))}</title></circle>`).join('');
  const name = recordText(med.name);
  return `<svg class="or-chart nursing-spark" viewBox="0 0 1000 40" role="img" aria-label="${h(name)}" data-nu-med="${h(med.id)}">${grid}<text x="0" y="18">${h(clip(name, 32))}<title>${h(name)}</title></text><text x="0" y="34" class="small">${h(clip(medicationDetail(med), 36))}</text>${lines}${dots}${nowLine(from, to, 40)}</svg>`;
}
// The graph's time always runs left to right, whatever the table direction; gridlines and labels sit at the table's column times.
const graphX = (time, from, to) => 200 + (Date.parse(time) - Date.parse(from)) / (Date.parse(to) - Date.parse(from)) * 780;
function timeAxis(from, to, columns, columnHours) {
  return `<svg class="or-chart nursing-spark" viewBox="0 0 1000 20" role="img" aria-label="${h(t('Time axis'))}">${columns.map(column => `<text x="${graphX(column, from, to).toFixed(1)}" y="14" text-anchor="middle" class="small">${columnHours < 24 ? app.time(column) : app.date(column)}</text>`).join('')}${nowLine(from, to, 20)}</svg>`;
}
// One row of the graph: a line for values (blood pressure: systolic and diastolic), ticks for events, with its unit and value gridlines.
function spark(row, points, from, to, signs, columns) {
  const x = time => graphX(time, from, to);
  const sign = signs.find(item => item.id === (row.id === 'bp' ? 'systolic' : row.id));
  const unit = row.id.startsWith('lab:') ? labTests[row.id.slice(4)]?.unit : ['intake', 'output', 'net'].includes(row.id) ? 'mL' : sign?.unit;
  const label = `<text x="0" y="22">${h(t(row.label))}</text>${unit ? `<text x="0" y="38" class="small">${h(unit)}</text>` : ''}`;
  const grid = height => columns.map(column => `<line x1="${x(column).toFixed(1)}" x2="${x(column).toFixed(1)}" y1="2" y2="${height - 2}" class="or-grid"/>`).join('');
  if (!points.length) return `<svg class="or-chart nursing-spark" viewBox="0 0 1000 40" role="img" aria-label="${h(t(row.label))}">${grid(40)}${label}<text x="200" y="26" class="muted">–</text>${nowLine(from, to, 40)}</svg>`;
  if (points[0].event) return `<svg class="or-chart nursing-spark" viewBox="0 0 1000 40" role="img" aria-label="${h(t(row.label))}">${grid(40)}${label}${points.map(item => `<line x1="${x(item.time)}" x2="${x(item.time)}" y1="8" y2="32" stroke="var(--accent)" stroke-width="3"><title>${app.stamp(item.time)} · ${h(recordText(item.label))}</title></line>`).join('')}${nowLine(from, to, 40)}</svg>`;
  const values = points.flatMap(item => typeof item.low === 'number' ? [item.value, item.low] : [item.value]);
  const low = Math.min(...values, sign?.normal?.[0] ?? Infinity), high = Math.max(...values, sign?.normal?.[1] ?? -Infinity), range = high - low || 1;
  const y = number => 52 - (number - low) / range * 44;
  const band = sign?.normal && row.id !== 'bp' ? `<rect x="200" width="780" y="${y(sign.normal[1])}" height="${y(sign.normal[0]) - y(sign.normal[1])}" class="nursing-band"/>` : '';
  const levels = [high, (high + low) / 2, low].map(level => `<line x1="200" x2="980" y1="${y(level).toFixed(1)}" y2="${y(level).toFixed(1)}" class="or-grid"/><text x="190" y="${(y(level) + 4).toFixed(1)}" text-anchor="end" class="small">${Math.round(level * 10) / 10}</text>`).join('');
  const shown = points.toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const line = (key, color) => { const set = shown.filter(item => typeof item[key] === 'number'); return set.length ? `<polyline fill="none" stroke="${color}" stroke-width="2" points="${set.map(item => `${x(item.time).toFixed(1)},${y(item[key]).toFixed(1)}`).join(' ')}"/>${set.map(item => `<circle cx="${x(item.time).toFixed(1)}" cy="${y(item[key]).toFixed(1)}" r="2.5" fill="${color}"><title>${app.stamp(item.time)} · ${h(item.text ?? item.value)}${unit ? ` ${h(unit)}` : ''}</title></circle>`).join('')}` : ''; };
  return `<svg class="or-chart nursing-spark" viewBox="0 0 1000 60" role="img" aria-label="${h(t(row.label))}">${grid(60)}${levels}${label}${band}${line('value', '#b4442b')}${line('low', '#2f6fb3')}${nowLine(from, to, 60)}</svg>`;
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
  const record = chartRecord(app.record()), targets = record.patient.observationTargets || {}, defaults = configuredVitalSigns(nursing().config);
  const rows = targetSigns.map(sign => {
    const normal = defaults.find(item => item.id === sign.id)?.normal;
    return `<tr data-target="${sign.id}"><th scope="row">${h(t(sign.label))} (${h(sign.unit)})</th>${['Target from', 'Target to'].map((label, index) => `<td><input ${decimalInput} aria-label="${h(t(sign.label))} · ${h(t(label))}" placeholder="${h(decimalText(normal?.[index]))}" value="${h(decimalText(targets[sign.id]?.[index]))}"/></td>`).join('')}</tr>`;
  }).join('');
  app.openDialog('Observation targets', `<form id="nu-targets-form" class="stack" data-patient="${h(record.patient.id)}">${identity(record)}<p class="small muted">${h(t('Empty fields use the default range shown in grey. Values outside the target are flagged on the flowsheet.'))}</p><div class="table-scroll"><table><thead><tr><th></th><th>${h(t('Target from'))}</th><th>${h(t('Target to'))}</th></tr></thead><tbody>${rows}</tbody></table></div>${errorBox()}</form>`, footer('nu-targets-form', 'Save targets'), 'Flowsheet');
}
function saveTargets(form) {
  const targets = Object.fromEntries([...form.querySelectorAll('[data-target]')].map(row => [row.dataset.target, [...row.querySelectorAll('input')].map(input => input.value.trim() === '' ? null : decimal(input.value))]).filter(([, range]) => range.some(number => number !== null)));
  app.saveChange(`patients/${encodeURIComponent(form.dataset.patient)}/details/observationTargets`, { value: observationTargetsValue(targets) }, 'Observation targets saved.', { method: 'PUT', errorId: 'dialog-error' });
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
function assessmentDialog() {
  const items = assessmentItems.map(item => field(item.label, select(`nu-a-${item.id}`, item.label, [['', h(t('Choose'))], ...item.options.map(([id, label]) => [id, h(t(label))])], ''))).join('');
  app.openDialog('Nursing assessment', `<form id="nu-assess-form" class="stack" ${encounterAttribute()}>${identity()}<div class="field-grid">${items}</div><p class="small" id="nu-suggested"></p>${field('Note', '<input id="nu-note" maxlength="1000" autocomplete="off"/>')}${app.timeField('nu-time', 'Time', getDemoNow())}${errorBox()}</form>`, footer('nu-assess-form', 'Save assessment'), 'Nursing care');
}
const assessmentAnswers = () => Object.fromEntries(assessmentItems.map(item => [item.id, value(`nu-a-${item.id}`)]).filter(([, answer]) => answer));
// With `editing` (an active problem) the same form changes its plan: interventions added, stopped or re-timed (SIM12 4N5, 3P5).
function problemDialog(diagnosisId, editing) {
  const record = current(), latest = entriesOf(record, 'assessment').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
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
  app.openDialog('Register device', `<form id="nu-device-form" class="stack" ${encounterAttribute()}>${identity()}${field('Device', searchableSelect('nu-type', 'Device', types.map(item => [item.id, h(t(item.label))]), type.id))}<div class="field-grid">${field('Site', '<input id="nu-site" maxlength="80" autocomplete="off" required/>')}${field('Size', '<input id="nu-size" maxlength="40" autocomplete="off"/>')}</div>${tubeFields(type)}${replaces}<label class="check-row"><input type="checkbox" id="nu-elsewhere"/> ${h(t('Inserted elsewhere (another unit or hospital): unticked checklist steps are recorded as not documented'))}</label>${app.timeField('nu-time', 'Inserted at', getDemoNow())}<label class="check-row"><input type="checkbox" id="nu-time-unknown"/> ${h(t('Time of insertion not known: record the date only'))}</label>${field('Site check', select('nu-every', 'Site check', intervalChoices.map(hours => [hours, h(t('every {hours} h', { hours }))]), type.checkHours))}${field('Change or remove after (days, empty: no fixed limit)', `<input ${decimalInput} id="nu-change" value="${h(decimalText(changeDays(type)))}"/>`)}<fieldset><legend>${h(t('Safety checklist'))}</legend><div class="choice-list" id="nu-checklist">${checklist(type)}</div></fieldset><p class="small muted" id="nu-device-plan">${devicePlan(type)}</p>${errorBox()}</form>`, footer('nu-device-form', 'Register device'), 'Lines and devices');
}
const changeDays = type => type.changeHours ? type.changeHours / 24 : null;
// SIM13 4N5: length at the nose and aspirate pH, shown for a nasogastric tube only.
const tubeFields = type => `<div class="field-grid" id="nu-tube" ${type.id === 'ngt' ? '' : 'hidden'}>${field('Length at the nose (cm)', `<input ${decimalInput} id="nu-length"/>`)}${field('Aspirate pH', `<input ${decimalInput} id="nu-ph"/>`)}</div>`;
const checklist = type => type.checklist.map((item, index) => `<div class="row wrap nursing-plan-row"><label class="check-row"><input type="checkbox" name="nu-check" value="${index}"/> ${h(t(item))}</label><label class="check-row small"><input type="checkbox" name="nu-check-na" value="${index}"/> ${h(t('Not applicable'))}</label></div>`).join('');
const devicePlan = type => h(t('Default site check every {check} h; still-needed review every {review} days', { check: type.checkHours, review: type.reviewDays })) + (type.changeHours ? h(t('; change or remove after {days} days', { days: type.changeHours / 24 })) : '') + '.';
const appearanceSelect = (id, label) => field(label, select(id, label, [['', h(t('Not recorded'))], ...siteAppearances.map(item => [item, h(t(item))])], ''));
function checkDialog(id) {
  const device = nursing().entries.find(item => item.id === id);
  app.openDialog('Device check', `<form id="nu-check-form" class="stack" data-device="${h(id)}">${identity()}<p><strong>${h(t(deviceType(device.typeId).label))}</strong> · ${h(device.site)}</p>${app.timeField('nu-time', 'Time', getDemoNow())}${appearanceSelect('nu-appearance', 'Site or exit site')}<label class="check-row"><input type="checkbox" id="nu-needed" checked/> ${h(t('Still needed (reviewed)'))}</label>${field('Note', '<input id="nu-note" maxlength="200" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-check-form', 'Save check'), 'Lines and devices');
}
function removeDialog(id) {
  const device = nursing().entries.find(item => item.id === id);
  app.openDialog('Remove device', `<form id="nu-remove-form" class="stack" data-device="${h(id)}">${identity()}<p><strong>${h(t(deviceType(device.typeId).label))}</strong> · ${h(device.site)}</p>${app.timeField('nu-time', 'Removed at', getDemoNow())}${field('Reason', select('nu-reason', 'Reason', removalReasons.map(item => [item, h(t(item))]), removalReasons[0]))}<div class="field-grid">${field('Tip', select('nu-tip', 'Tip', [['', h(t('Not recorded'))], ...tipStates.map(item => [item, h(t(item))])], ''))}${appearanceSelect('nu-appearance', 'Site after removal')}</div><label class="check-row"><input type="checkbox" id="nu-culture"/> ${h(t('Tip sent for culture (order the culture separately)'))}</label>${field('Note', '<input id="nu-note" maxlength="200" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-remove-form', 'Remove device'), 'Lines and devices');
}
function correctDialog(id) {
  const device = nursing().entries.find(item => item.id === id);
  app.openDialog('Correct device', `<form id="nu-correct-form" class="stack" data-device="${h(id)}">${identity()}${field('Device', searchableSelect('nu-type', 'Device', deviceTypes.map(item => [item.id, h(t(item.label))]), device.typeId))}<div class="field-grid">${field('Site', `<input id="nu-site" maxlength="80" autocomplete="off" required value="${h(device.site)}"/>`)}${field('Size', `<input id="nu-size" maxlength="40" autocomplete="off" value="${h(device.size || '')}"/>`)}</div>${app.timeField('nu-inserted', 'Inserted at', device.insertedAt)}${field('Reason for the correction', '<input id="nu-reason" maxlength="200" autocomplete="off" required/>')}${errorBox()}</form>`, footer('nu-correct-form', 'Save correction'), 'Lines and devices');
}
function educationDialog() {
  app.openDialog('Patient education', `<form id="nu-education-form" class="stack" ${encounterAttribute()}>${identity()}${field('Topic (e.g. exit-site care, fluid restriction, signs of peritonitis)', '<input id="nu-topic" maxlength="200" autocomplete="off" required/>')}<div class="field-grid">${field('Taught to', select('nu-recipient', 'Taught to', educationRecipients.map(item => [item, h(t(item))]), educationRecipients[0]))}${field('Teach-back', select('nu-teachback', 'Teach-back', teachBackResults.map(item => [item, h(t(item))]), teachBackResults[0]))}</div>${app.timeField('nu-time', 'Time', getDemoNow())}${field('Note (material given, follow-up needed)', '<input id="nu-note" maxlength="500" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-education-form', 'Save'), 'Nursing care');
}
function acknowledgeDialog(vitalsId, alert) {
  app.openDialog(alert === 'sepsis' ? 'Acknowledge sepsis alert' : 'Acknowledge NEWS2 alert', `<form id="nu-ack-form" class="stack" data-vitals="${h(vitalsId)}" data-alert="${h(alert)}">${identity()}<p class="small muted">${h(t('You take the alert on. Your name, the time and the comment are shown on the alert and kept in the chart.'))}</p>${field('Comment (assessment or plan, optional)', '<textarea id="nu-comment" rows="3" maxlength="500"></textarea>')}${errorBox()}</form>`, footer('nu-ack-form', 'Acknowledge'), 'Deterioration');
}
function fluidDialog() {
  const routes = Object.entries(fluidRoutes).flatMap(([direction, list]) => list.map(route => [`${direction}|${route}`, `${h(t(direction === 'in' ? 'Intake' : 'Output'))} · ${h(t(route))}`]));
  app.openDialog('Record intake or output', `<form id="nu-fluid-form" class="stack" ${encounterAttribute()}>${identity()}${field('Type', select('nu-route', 'Type', routes, routes[0][0]))}${field('Volume (mL)', '<input id="nu-volume" type="number" min="0" max="5000" step="1" inputmode="numeric"/>')}${field('Stool type (Bristol)', select('nu-bristol', 'Stool type (Bristol)', [['', '–'], ...[1, 2, 3, 4, 5, 6, 7].map(type => [type, h(t('Bristol type {type}', { type }))])], ''))}<p class="small muted">${h(t('A bladder scan volume and “not passed urine” are recorded but not counted as output; leave the volume empty for “not passed urine”. A stool is counted with its Bristol type; its volume is optional.'))}</p>${app.timeField('nu-time', 'Time', getDemoNow())}${field('Note', '<input id="nu-note" maxlength="200" autocomplete="off"/>')}${errorBox()}</form>`, footer('nu-fluid-form', 'Save'), 'Fluid balance');
}

function submit(form, status = 'Signed') {
  const record = current(), path = `nursing/patients/${encodeURIComponent(record.patient.id)}`;
  const entry = id => nursing().entries.find(item => item.id === id);
  try {
    if (form.dataset.encounter === '') throw new Error('Select an encounter before recording nursing care.');
    const context = form.dataset.encounter === undefined ? {} : { encounterId: form.dataset.encounter };
    if (form.id === 'nu-assess-form') { const time = app.readInputTime('#nu-time'), body = { ...context, answers: assessmentAnswers(), note: value('nu-note'), ...(time ? { time } : {}) }; checkAssessment(body); return app.saveChange(`${path}/assessment`, body, 'Nursing assessment saved.', { errorId: 'dialog-error' }); }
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
      const body = { ...context, typeId: type.id, site: value('nu-site'), size: value('nu-size'), insertedAt: unknownTime ? insertionDay() : app.readInputTime('#nu-time'), ...(unknownTime ? { insertedTimeUnknown: true } : {}), checkHours: Number(value('nu-every')), changeHours: value('nu-change') === '' ? null : Math.round(decimal(value('nu-change')) * 24), checklist: type.checklist.map((_, index) => done.has(index) || (na.has(index) ? 'na' : false)), ...(elsewhere ? { insertedElsewhere: true } : {}), ...(replacesId ? { replacesId } : {}), ...(type.id === 'ngt' && value('nu-length') ? { lengthCm: decimal(value('nu-length')) } : {}), ...(type.id === 'ngt' && value('nu-ph') ? { ph: decimal(value('nu-ph')) } : {}) };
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
    if (form.id === 'nu-summary-form') {
      return app.saveChange('notes', { patientId: record.patient.id, encounterId: form.dataset.encounter, kind: 'nursing', body: value('nu-summary-text'), status }, status === 'Draft' ? 'Draft saved.' : 'Saved as a nursing note.', { errorId: 'dialog-error' });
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
  const record = current(), vitals = record.vitals.find(item => item.id === vitalsId), met = mode === 'met', news = vitals && news2(vitals.values);
  // Naming the on-call doctor gives them a work item to review the patient; the nurse still phones.
  const onCall = mode === 'oncall' ? onCallDoctor(record) : null;
  const doctors = careTeamFor(record.patient.id, { teams: app.state.teams || [], assignments: app.state.assignments || [] }).filter(person => ['doctor', 'resident'].includes(person.role));
  // The new frequency follows the NEWS2 response: continuous monitoring for a high score, at least hourly otherwise.
  const frequency = met ? 'Every 15 minutes' : news?.risk === 'High' ? 'Continuous' : 'Hourly';
  app.openDialog(met ? 'Call MET' : mode === 'oncall' ? 'Notify on-call doctor' : 'Record escalation', `<form id="nu-escalation-form" class="stack" data-vitals="${h(vitalsId)}">${identity()}<div class="field-grid">${field('Called', `<input id="nu-called" data-suggestions="nu-called-list" maxlength="120" autocomplete="off" required value="${h(met ? t(metTeam) : mode === 'oncall' ? onCall?.name || t('On-call doctor') : '')}"/><datalist id="nu-called-list">${[...doctors.map(person => person.name), t('On-call doctor'), t(metTeam)].map(name => `<option value="${h(name)}"></option>`).join('')}</datalist>`)}${app.timeField('nu-time', 'Called at', getDemoNow())}</div>${onCall ? `<p class="small">${h(t('On call now: {name}', { name: onCall.name }))}${onCall.phone ? ` · <b class="consult-phone">${h(onCall.phone)}</b>` : ''} · ${h(t('A named doctor gets a work item to review the patient.'))}</p>` : ''}${field('Response (who came, when)', '<input id="nu-response" maxlength="300" autocomplete="off"/>')}${field('Actions and outcome', '<textarea id="nu-actions" rows="3" maxlength="500"></textarea>')}${field('New observation frequency', select('nu-frequency', 'New observation frequency', [['', '–'], ...observationFrequencies.map(item => [item, h(frequencyLabel(item))])], frequency))}${errorBox()}</form>`, footer('nu-escalation-form', 'Save escalation'), 'Deterioration');
}
function dismissDialog(vitalsId, alert) {
  app.openDialog(alert === 'sepsis' ? 'Dismiss sepsis alert' : 'Dismiss NEWS2 alert', `<form id="nu-dismiss-form" class="stack" data-vitals="${h(vitalsId)}" data-alert="${h(alert)}">${identity()}${field('Reason (e.g. not clinically relevant, known chronic hypoxia)', '<textarea id="nu-reason" rows="3" maxlength="500" required></textarea>')}<p class="small muted">${h(t('The alert is hidden for this observation set and its open work items are closed. Your name, the time and the reason are kept in the chart.'))}</p>${errorBox()}</form>`, footer('nu-dismiss-form', 'Dismiss alert'), 'Deterioration');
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
const dismissedNote = item => `<p class="small muted">${h(t(item.alert === 'sepsis' ? 'Sepsis alert dismissed by {by} at {time}: {reason}' : 'NEWS2 alert dismissed by {by} at {time}: {reason}', { by: item.by, time: app.stamp(item.time), reason: item.reason }))}</p>`;
const dismissButton = (vitalsId, alert) => can() ? `<button class="secondary-button" data-nu-dismiss="${h(vitalsId)}|${alert}">${h(t('Dismiss with reason'))}</button>` : '';
function medicallyReviewed(record, vitalsId) {
  const people = app.state.demoUsers || [], { acknowledgedBy } = alertOwnership(record, vitalsId, { entries: nursing().entries, tasks: app.state.tasks || [], people, alert: 'news2' });
  const person = people.find(item => item.name === acknowledgedBy);
  return Boolean(acknowledgedBy) && (!person || ['doctor', 'resident'].includes(person.role));
}
export function deteriorationBanner(record) {
  const settings = app.state.settings || undefined, latest = latestScoredVitals(record), parts = [];
  const ownership = (vitalsId, alert) => { const { owner, acknowledgedBy, comment } = alertOwnership(record, vitalsId, { entries: nursing().entries, tasks: app.state.tasks || [], people: app.state.demoUsers || [], alert }); return `${owner ? ` · ${h(t('Responsible: {name}', { name: owner }))}` : ''} · ${h(acknowledgedBy ? t('Acknowledged by {name}', { name: acknowledgedBy }) : t('Not yet acknowledged'))}${comment ? ` · ${h(comment)}` : ''}`; };
  const acknowledgeButton = (vitalsId, alert) => can() ? `<button class="secondary-button" data-nu-ack="${h(vitalsId)}|${alert}">${h(t('Acknowledge'))}</button>` : '';
  const newsDismissed = latest && dismissalOf(latest.set.id, 'news2');
  if (newsDismissed) parts.push(dismissedNote(newsDismissed));
  // SIM13 3N3/3R3/4W4: once a doctor has taken the alert on (acknowledged it, completed its work item or the medical response is
// recorded), it stays as a quiet status line. A nurse's acknowledgement alone keeps it red.
  else if (latest && news2Alert(latest.set.values, settings) && medicallyReviewed(record, latest.set.id)) {
    parts.push(`<div class="feedback warning critical-banner" role="status"><span><strong>${h(t('NEWS2 alert'))}</strong> · NEWS2 ${latest.news.score} · ${h(t(latest.news.risk))} · ${app.time(latest.set.time)}${ownership(latest.set.id, 'news2')}</span></div>`);
  } else if (latest && news2Alert(latest.set.values, settings)) {
    const escalation = nursing().entries.filter(item => item.kind === 'escalation' && item.vitalsId === latest.set.id && live(item)).at(-1);
    const done = escalation ? ` · ${h(t('Escalated: {called} at {time}', { called: escalation.called, time: app.time(escalation.calledAt) }))}${escalation.response ? ' · ' + h(escalation.response) : ''}${escalation.responses?.length ? ' · ' + h(responseText(escalation.responses.at(-1))) : ' · ' + h(t('Medical response not yet recorded'))}` : ` · ${h(t('Not yet escalated'))}`;
    const respond = escalation && can() ? `<button class="secondary-button" data-nu-respond="${h(escalation.id)}">${h(t('Record medical response'))}</button>` : '';
    const actions = !escalation && can() ? `<span class="inline-actions"><button class="primary-button" data-nu-met="${h(latest.set.id)}">${h(t('Call MET'))}</button><button class="secondary-button" data-nu-oncall="${h(latest.set.id)}">${h(t('Notify on-call doctor'))}</button><button class="secondary-button" data-nu-escalate="${h(latest.set.id)}">${h(t('Record escalation'))}</button>${acknowledgeButton(latest.set.id, 'news2')}${dismissButton(latest.set.id, 'news2')}</span>` : `<span class="inline-actions">${respond}${acknowledgeButton(latest.set.id, 'news2')}${dismissButton(latest.set.id, 'news2')}</span>`;
    parts.push(`<div class="feedback error critical-banner" role="alert"><span><strong>${h(t('NEWS2 alert'))}</strong> · NEWS2 ${latest.news.score} · ${h(t(latest.news.risk))} · ${app.time(latest.set.time)} · ${h(t(latest.news.response))}${done}${ownership(latest.set.id, 'news2')}</span>${actions}</div>`);
  }
  // X19: a high set entered late asks whether it was escalated, until an escalation, acknowledgement or dismissal is recorded for it.
  const handled = id => dismissalOf(id, 'news2') || nursing().entries.some(item => ['escalation', 'alertAck'].includes(item.kind) && item.vitalsId === id && live(item));
  for (const set of lateAlertSets(record, settings).filter(item => item.id !== latest?.set.id && !handled(item.id))) {
    const news = news2(set.values);
    parts.push(`<div class="feedback warning critical-banner" role="alert"><span><strong>${h(t('Late entry: NEWS2 alert'))}</strong> · NEWS2 ${news.score} · ${h(t(news.risk))} · ${app.stamp(set.time)} · ${h(t('entered {time}', { time: app.stamp(set.recordedAt) }))} · ${h(t('Was this escalated? Record the escalation, or acknowledge or dismiss the alert.'))}</span>${can() ? `<span class="inline-actions"><button class="secondary-button" data-nu-escalate="${h(set.id)}">${h(t('Record escalation'))}</button>${acknowledgeButton(set.id, 'news2')}${dismissButton(set.id, 'news2')}</span>` : ''}</div>`);
  }
  const sepsis = sepsisScreen(record, settings), sepsisDismissed = sepsis && latest && dismissalOf(latest.set.id, 'sepsis');
  if (sepsisDismissed) parts.push(dismissedNote(sepsisDismissed));
  else if (sepsis) {
    const findings = sepsis.findings.map(item => item.kind === 'diagnosis' ? item.code : item.kind === 'crp' ? t('CRP {value} mg/L', { value: decimalText(item.value) }) : t('Lactate {value} mmol/L', { value: decimalText(item.value) })).join(', ');
    parts.push(`<div class="feedback error critical-banner" role="alert"><span><strong>${h(t('Sepsis screen positive'))}</strong> · NEWS2 ${sepsis.news2} · qSOFA ${sepsis.qsofaScore}/3 · ${h(findings)}${ownership(sepsis.vitalsId, 'sepsis')}</span><span class="inline-actions">${app.state.role === 'clinician' ? `<button class="secondary-button" data-pc-score="qsofa">${h(t('Calculate qSOFA'))}</button>` : ''}${acknowledgeButton(sepsis.vitalsId, 'sepsis')}${latest ? dismissButton(latest.set.id, 'sepsis') : ''}</span></div>`);
  }
  // Planned rounds missed with nothing recorded since (overdueObservations in model.js).
  const overdue = !record.restricted && activeEncounter(record) && overdueObservations(record);
  if (overdue) parts.push(`<div class="feedback warning critical-banner" role="status"><span><strong>${h(t('Observations overdue'))}</strong> · ${h(t('{count} planned rounds missed since {time}', { count: overdue.count, time: app.stamp(overdue.since) }))}</span>${can() ? `<span class="inline-actions"><button class="secondary-button" data-vitals="now" data-vitals-unscheduled data-dose-patient="${h(record.patient.id)}">${h(t('Record observations'))}</button></span>` : ''}</div>`);
  return parts.join('');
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
  const reminders = devices.map(device => { const status = deviceStatus(device); return status.due.length ? `<li><button class="dose-chip missed" ${can() ? `data-nu-check="${h(device.id)}" data-nu-patient="${id}"` : 'disabled'}>${h(status.due.map(item => t(item.label)).join(' · '))}</button><span><strong>${h(t(status.type.label))}</strong> · ${h(device.site)} · ${h(t('day {day}', { day: Math.floor(status.days) + 1 }))}</span></li>` : ''; }).join('');
  const balance = fluidBalance(record, nursing().entries, balanceDay(dayStart()).from, getDemoNow());
  return preparation + `<div class="task-section"><h3>${h(t('Nursing care plan'))}</h3>${chips ? `<div class="task-chips">${chips}</div>` : `<p class="small muted">${h(t('No planned interventions today.'))}</p>`}${recordNow ? `<ul>${recordNow}</ul>` : ''}</div>${reminders ? `<div class="task-section"><h3>${h(t('Lines and devices'))}</h3><ul>${reminders}</ul></div>` : ''}<p class="small muted">${h(Object.keys(balance.byRoute).length ? t('Fluid balance since {time}: in {intake} mL · out {output} mL · net {net} mL', { time: app.time(balanceDay(dayStart()).from), intake: balance.intake, output: balance.output, net: signed(balance.net) }) : t('No fluid intake or output recorded since {time}.', { time: app.time(balanceDay(dayStart()).from) }))}</p>`;
}
export const handoverButton = () => `<button class="secondary-button" data-nu-handover>${h(t('Handover summary'))}</button>`;
// The handover of every patient on the Tasks list, each with its own save.
function handoverAll() {
  const ids = [...new Set([...app.root.querySelectorAll('.task-patient [data-patient]')].map(item => item.dataset.patient))];
  const ward = taskWard() || departments.flatMap(item => item.wards).find(item => item.id === app.state.wardId)?.label, context = { teams: app.state.teams || [], assignments: app.state.assignments || [] };
  const unassigned = app.records().filter(record => !ids.includes(record.patient.id) && record.patient.location.setting === 'Inpatient' && record.patient.location.ward === ward && !careTeamFor(record.patient.id, context).some(person => person.role === 'nurse')).map(record => record.patient.id);
  const parts = [...ids, ...unassigned].map(id => app.records().find(item => item.patient.id === id)).filter(Boolean).map(record => `<section class="nursing-handover"><div class="spread"><h3>${h(record.patient.name)}${unassigned.includes(record.patient.id) ? ` <span class="badge amber">${h(t('No nurse assigned'))}</span>` : ''}</h3>${can() ? button('Save as nursing note', `data-nu-summary="handover" data-nu-patient="${h(record.patient.id)}"`) : ''}</div>${sectionsHtml(handoverSections(record, { chemo: runningChemo(record), entries: nursing().entries, orders: app.state.orders || [], since: shiftStart(), tasks: app.state.tasks || [] }))}</section>`).join('');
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

export function installNursing(context) {
  app = context;
  useDictationSetting(() => app.state.voiceModel);
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./nursing.css', import.meta.url).href }));
  const click = event => {
    const target = event.target.closest('[data-nu-fasting], [data-nu-care-handover], [data-nu-tab], [data-nu-assess], [data-nu-problem], [data-nu-plan], [data-nu-perform], [data-nu-evaluate],[data-nu-device], [data-nu-check], [data-nu-remove], [data-nu-fluid], [data-nu-fluid-day], [data-nu-error], [data-nu-summary], [data-nu-summary-draft], [data-nu-send-discharge], [data-nu-range], [data-nu-shift], [data-nu-mode], [data-nu-config], [data-nu-targets], [data-nu-handover], [data-nu-dictate], [data-nu-met], [data-nu-escalate], [data-nu-dismiss], [data-nu-respond], [data-nu-diet], [data-nu-oncall], [data-nu-ack], [data-nu-correct], [data-nu-plan-removal], [data-nu-education]');
    if (!target) return;
    const { dataset } = target, view = ui();
    if (dataset.nuFasting) {
      const order = app.state.serviceOrders.find(item => item.id === dataset.nuFasting && item.patientId === dataset.nuPatient);
      if (order) return app.saveChange(`service-orders/${encodeURIComponent(order.id)}/fasting`, { expectedVersion: order.version, done: !order.fasting }, 'Preparation updated.');
      return;
    }
    if (dataset.nuSummaryDraft !== undefined) return submit(app.dialog.querySelector('#nu-summary-form'), 'Draft');
    if (dataset.nuPatient || dataset.nuFluid || !target.closest('dialog')) app.state.nursingPatientId = dataset.nuPatient || dataset.nuFluid || app.state.patientId;
    if (dataset.nuDictate) return dictate(target);
    if (dataset.nuMet || dataset.nuEscalate || dataset.nuOncall) return escalationDialog(dataset.nuMet || dataset.nuEscalate || dataset.nuOncall, dataset.nuMet ? 'met' : dataset.nuOncall ? 'oncall' : '');
    if (dataset.nuAck) return acknowledgeDialog(...dataset.nuAck.split('|'));
    if (dataset.nuCorrect) return correctDialog(dataset.nuCorrect);
    if (dataset.nuEducation !== undefined) return educationDialog();
    if (dataset.nuPlanRemoval) { const device = nursing().entries.find(item => item.id === dataset.nuPlanRemoval); return taskDialog(null, { source: { deviceId: device.id }, patientId: device.patientId, label: t('Remove device: {device} ({site})', { device: t(deviceType(device.typeId).label), site: device.site }), body: '' }); }
    if (dataset.nuDismiss) return dismissDialog(...dataset.nuDismiss.split('|'));
    if (dataset.nuRespond) return responseDialog(dataset.nuRespond);
    if (dataset.nuDiet !== undefined) return dietDialog();
    if (dataset.nuTab) { view.tab = dataset.nuTab; return app.render(); }
    if (dataset.nuRange) { view.range = dataset.nuRange; view.offset = 0; return app.render(); }
    if (dataset.nuShift) { view.offset = dataset.nuShift === '0' ? 0 : Math.min(0, view.offset + Number(dataset.nuShift)); return app.render(); }
    if (dataset.nuMode) { view.mode = dataset.nuMode; return app.render(); }
    if (dataset.nuFluidDay) { view.fluidDay = dataset.nuFluidDay === '0' ? 0 : Math.min(0, view.fluidDay + Number(dataset.nuFluidDay)); return app.render(); }
    if (dataset.nuHandover !== undefined) return handoverAll();
    if (dataset.nuCareHandover) { const [problemId, interventionId, at] = dataset.nuCareHandover.split('|'); return taskDialog(null, { source: { problemId, interventionId, at }, label: t('Overdue care: {activity}', { activity: t(interventionById(interventionId).label) }), body: t('Unperformed activity due at {time}; review and carry forward to the next shift.', { time: app.stamp(at) }) }); }
    if (dataset.nuConfig !== undefined) return configDialog();
    if (dataset.nuTargets !== undefined) return targetsDialog();
    if (dataset.nuFluid) return fluidDialog();
    if (dataset.nuError) return confirm(t('Mark this entry as entered in error? It stays in the chart, crossed out.')) && app.saveChange(`nursing/entries/${dataset.nuError}/error`, {}, 'Marked as entered in error.');
    if (dataset.nuSummary) return summaryDialog(dataset.nuSummary);
    if (dataset.nuSendDischarge !== undefined) return sendDischargeDialog();
    if (dataset.nuAssess !== undefined) return assessmentDialog();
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
    if (target.id?.startsWith('nu-a-')) { const suggested = suggestDiagnoses(assessmentAnswers()); app.dialog.querySelector('#nu-suggested').textContent = suggested.length ? t('Suggested nursing diagnoses: {list}', { list: suggested.map(id => t(diagnosisById(id).label)).join(', ') }) : ''; }
    if (target.id === 'nu-site' && app.dialog.querySelector('#nu-replaces')) {
      const match = sameSiteDevices(devicesInPlace(current()), target.value)[0], note = app.dialog.querySelector('#nu-same-site');
      if (match) app.dialog.querySelector('#nu-replaces').value = match.id;
      note.hidden = !match;
      note.textContent = match ? t('{device} is already in place at this site. It is chosen under “Replaces”; clear the choice if both stay in place.', { device: t(deviceType(match.typeId).label) }) : '';
    }
    if (target.id === 'nu-type' && app.dialog.querySelector('#nu-checklist')) { const type = deviceType(target.value); app.dialog.querySelector('#nu-checklist').innerHTML = checklist(type); app.dialog.querySelector('#nu-device-plan').innerHTML = devicePlan(type); app.dialog.querySelector('#nu-every').value = type.checkHours; app.dialog.querySelector('#nu-change').value = decimalText(changeDays(type)); app.dialog.querySelector('#nu-tube').hidden = type.id !== 'ngt'; }
    if (target.dataset.nuSection || ['nu-recommend', 'nu-recipient'].includes(target.id)) composeSummary();
  });
  app.dialog.addEventListener('submit', event => {
    if (!(event.target.id || '').startsWith('nu-')) return;
    event.preventDefault();
    submit(event.target);
  });
}
