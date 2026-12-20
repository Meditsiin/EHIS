import { medicationFrequency } from './medication-frequency.js';
import { takeSessionRequest } from './startup.js';
import { installButtonTooltips } from './button-tooltips.js';
import { showConflictReview, submittedFields } from './conflict-review.js';
import { installCareTransitions, showTransition, transitionItems, flowButton } from './care-transitions-view.js';
import { noteAudienceFields, readNoteAudience, copyNoteAudience, syncNoteAudience } from './note-access-view.js';
import * as model from './model.js';
import { policyPanel, installReservationAdmin } from './reservation-admin.js';
import { parseDateTimeInput, parseTimeInput, formatDateInput } from './date-input.js';
import { installDemoClock, applyDemoClock, demoClockHeader, renderDemoClockSettings } from './demo-clock-view.js';
import { doseDisplayTime, effectiveStatus, switchTime, drugInfo, prescriptionDefaults, roundTimes } from './medication-chart.js';
import { textMatches } from './search.js';
import { plainText, wordDiff } from './rich-text.js';
import { installRichTextEditors, upgradeRichTextEditors, insertRichText, expandRichTextPhrase } from './rich-text-editor.js';
import { patientSearchField, matchingPatients, exactFirst, patientLabel, patientLabelParts, patientPicker, installPatientPickers } from './patient-search.js';
import { staffPicker, staffPickerValues, installStaffPickers } from './staff-search.js';
import { installSecondChecks } from './second-check.js';
import { installSearchSelects, upgradeSearchSelects } from './search-select.js';
import { addressInput, installAddressSearch } from './address-search.js';
import { renderSearchPages, bindResultSearch, openSearchPopup, closeSearchPopup, reserveSearchHeight, restorePickerFocus } from './search-popup.js';
import { installCatalogueApi, queueSearch, cancelSearch } from './catalogue-client.js';
import { lookupOptions, restoreCatalogueSelections } from './catalogue-pickers.js';
import { patientListRows, hospitalStays, lastDischarge, defaultPatientScope, unseenPatients } from './patient-list.js';
import { installCameraScans } from './camera.js';
import { footer, viewTabs, pageHeading, takePageTitle, scanField, h, r, richText, icon, addButton, actionMenu, menuGroup, installActionMenus, installDateInputs, inputValue, field, select, sectionHeader, decimal, decimalText, resultNumber, decimalInput, surgicalSpecimenText, medicationStopBadge, cancel, errorBox, showError, selectOptions, searchableSelect } from './views.js';
import { t, getLanguage, setLanguage, applyDefaultLanguage, localeTag, recordText, LANGUAGES } from './i18n.js';
import { getStaffItems, patientLabWorkflow, renderStaffWorkspace, staffStatuses, labRouteFilter, labDestination, specimenLinks, specimenText, workflowEvent, partnerLabs } from './staff.js';
import { criticalBanner, acknowledgementTasks, resultEntry, resultDetail, resultForEvent, reviewSummary, changesSinceYesterday, qualitativeObservations, sampleColumns, gasIntervalMissing, resultReference, resultFlag, labRangeText, handleLabClick, labCellMark, isReportTest, isPointOfCare, workItemTestIds, labResultInput, actualTime, externalResultButton, releasedStatuses, entryValues, entryChanged, pocDecimals } from './lab-results.js';
import { routineReviewHandoffs } from './lab-results.js';
import { departments, visitDepartment, hospitals, clinics, bedChoices, findBed, renderWardWorkspace, wardById, wardPicker, getWardBeds, bedTagOf, inpatientHeading, viewableWard, bedDepartments, useWardLayouts, useWardStructure, canCoverWard, canReadWard, medicalAccount, isDepartmentDoctor } from './wards.js';
import { staff, staffRoles, assignmentFor, careTeamFor, patientIdsOf, canViewPatientsOf, canManageCare, canPrescribe, canRecordHomeMedication, canAdminister, defaultNurse } from './care-teams.js';
import { documentationTypes, documentationType, historySettings, historyTitle, historyVisitKey, historySettingFor, historyForVisit, canStartHistory, defaultDocumentationType, caseForm, todaysVitalsText, todaysResultsText, previousEntry, outsideEncounter, noteEncounterEnd, composerEncounterId } from './documents.js';
import { settingDefinitions, settingGroups, demoSignInEnvironments } from './settings.js';
import { installChat } from './chat.js';
import { visitChecks } from './chat-voice.js';
import { writableTypes } from './chat-actions.js';
import { bindAnamnesis, backgroundSummary, noteNarrative, savedHistoryComparison } from './anamnesis.js';
import { legacyHistory } from './history-sections.js';
import { installAi, aiSummaryBlock, aiFormatButton, recheckSummaries, summaryProbe, summaryChartChanged } from './ai.js';
import { adminTabs, administrationGroupsFor, chartTabsFor, workspacesFor, canUseWorkspace, navigationFor, defaultDestination, signInAreas, signInDestination, workingRolesFor, workingRoleFor, recentChartIds } from './navigation.js';
import { profileControls, profileDraft, profileUpdates, editProfilePhrases } from './profile-view.js';
import { taskScopes } from './profile-settings.js';
import { expandDirectory, needsAccessReason, accessReasonForm, readAccessReason, accessLogTable, accessGrantExpiry, accessActionLabel, accessReasonText, releaseDeclined, accessTimeCell } from './access-log.js';
import { diagnosesBlock, bindDiagnoses, newDiagnosis, indicationChoices, canDiagnose } from './diagnoses.js';
import { bindRadiology, showImagingComposer, imagingControls, imagingOrdersPanel, imagingTrends, filterImaging, imagingReportExtras, imagingWorkItem, imagingSources, showImagingOrder, modalityCode } from './radiology.js';
import { referralWorkItems, referralTaskActions, requestedReferralsPanel, openReferrals, referralLabel, handleReferralClick, handleReferralSubmit, openRequestsNotice } from './referrals.js';
import { installAdt, reviewRegistration, showRegister, showVisit, canAdmit, patientActions, encounterActions, encounterHistoryAction, appointmentSteps, chartEncounterId, comparisonEncounters, activeEncounter, encounterRows, encounterObservationRecord, linkEncounters } from './adt.js';
import { installDischarge, dischargeItems, summaryActions, showDocument, documentTitles, documentText, documentHtml, certificateItems, caseNoticesBlock, caseItems, medicationRows, medicationLine as summaryMedicineLine, documentSections, showTransports, bookedFollowUp } from './discharge.js';
import { installOutpatient, renderSchedule, showAppointment, visitTypes } from './outpatient.js';
import { calendarNavigation, handleCalendarNavigation } from './scheduling.js';
import { installEmergency, emergencyWorkspace, bayLabel, noteTemplate, wristbandMatches, majorIncidentBanner } from './emergency.js';
import { parseSpokenVitals } from './spoken-vitals.js';
import { installOrIcu, renderTheatre, theatreTabs, renderIcu, theatreActions, openCase, interventionalCases, procedureLinkField } from './or-icu-view.js';
import { hasIntensiveCare, canDocumentTheatre } from './or-icu.js';
import { reflexMonitoring, neuroMonitoring } from './nursing.js';
import { installNursing, renderNursingCare, renderFlowsheet, syncFlowsheetHeaders, nursingTaskSection, nursingOpenCount, handoverButton, dictationButton, vitalSignsFor, deteriorationBanner, overdueObservationsBanner, observationTargetsText, offerEscalation, openEscalationResponse } from './nursing-view.js';
import { consultationPanel, allocationClick } from './consultation-queue.js';
import { escalatedTo, canTeamwork } from './teamwork.js';
import { installReminders, reminderAlert, reminderButton, dueCount } from './reminder-view.js';
import { openTeamMessage, installTeamwork, renderConsultants, renderTeamwork, stockWarning } from './teamwork-view.js';
import { installPatientCase, showScores, showScore, scoreEventLabel, dueAssessmentActions, taskDialog, assignableScores, ageLabel, headerStrip, caseDetailRows, caseDetailEditor, readCaseDetail, caseDetailHtml, caseDetailLabels, caseActions, caseTools, priorCasesBlock, caseSettings, prescriptionNoticesBlock, arrangeTasks, resetTaskFilters, taskToolbar, taskWard, taskControls, noteWorkspace, workspaceUnchanged, invalidateWorkspace, workspaceBusy, openFromLocation, openCaseEvent } from './patient-case-view.js';
import { caseDetailTypes, careProfiles, limitsLabel, limitsDecision, filterEncounters, encounterPlace, encounterPeriods, realAllergies, allergyEntries, emptyAllergyLabel, isSevereAllergy, nextOccurrences, taskNeedsOutcome } from './patient-case.js';
import { noteIsEmpty } from './documents.js';
import { renderPatientContext, renderHeaderVitals, renderHeaderMeasurements, newsClass } from './patient-context.js';
import { fitPatientHeader } from './patient-header.js';
import { clinicalWorkItems, renderClinicalWorklist, workWaitingText } from './clinical-worklist.js';
import { chronologyEvents, filterChronology, chronologyCategories, pendingTime } from './chronology.js';
import { noteRevisionDetails } from './note-revisions.js';
import { observerOrderForTask, specialtyGroups, study as clinicalStudy, isPsychiatrist } from './specialties.js';
import { installSpecialties, dialysisSessionDue, specialtyBadges, specialtyTasksBlock, openSpecialty, openObservation, renderSpecialtyCare } from './specialties-view.js';
import { installAdminView, renderAdminTab, chartForms, incidentButton, templatePicker } from './admin-view.js';
import { installBillingView, billingItem, renderBillingAdmin, money } from './billing-view.js';
import { installSupport } from './support.js';
import { installInterop, nationalPortalLinks, renderExchange, renderInterfaceAdmin, showAttachment } from './interop-view.js';
import { outsideNotice } from './outside-records.js';
import { openCatalogueOrder, showNewOrder, installOrders, applyOrders, orderControls, orderTools, ordersTaskBlock, consiliumItems, staffItemExtras, worklistActions, openOrderEvent, openOrdersOf, nurseServiceSection, orderReuseNotice, showOrderDetail } from './orders-view.js';
import { studiesOf, bookOf, prerequisites, checkFieldValues, checkStudyTime, labOrderLabel, searchLabChoices, panelQuery } from './orders.js';
import { installStudyScheduling, renderStudyScheduling, studyTimeFields, prerequisiteFields, readPrerequisites, readStudyTime, readStudyMachine } from './study-scheduling.js';
import { installCapacity, capacityPanel, bedService, serviceDescription } from './bed-capacity-view.js';
import { installBeds, bedMarks, wardModeButtons, renderBedView, bedPlanButton, showBooking, isolationWarning } from './beds.js';
import { bedWait } from './bed-wait.js';
import { installForms, showForms } from './forms.js';
import { installInfectionOncology, renderInfection, infectionTabs, infectionActions, renderOncology, oncologyTabs, infectionBadge, preventionTasks, guidelineLinks, microbiologyPanel, workItemExtras, renderLabExtras, registerLink, infectionWorklistPatients } from './infection-oncology-view.js';
import * as medicationChart from './medication-view.js';
import { installSecurity, releaseAction, stayAction, toldAction, showSignInPage, restrictedNotice, adminRoles, roleLabel, workAreaLabel, rightLabel, isSecurityEntry, securityTitle, securityConcerns, securityDetails, alertEntries, auditTools } from './security.js';
import { staffSession } from './staff-session.js';
import { permissionDefinitions, allows, fieldAccessLevel, documentAccessLevel, isCareAssistant, isNurse, referralAnswerKinds } from './permissions.js';
// Administrators, and auditors through the readLogs right, reach Administration; auditors see only the audit log.
const logReader = user => Boolean(user?.admin || (user && allows(user, 'readLogs')));
import { installOps, isOpsModule, opsNavigation, renderOps, encounterBadge, exportAction, privacyReviewPanel } from './ops.js';

const root = document.querySelector('#app');
const dialog = document.querySelector('#detail-dialog');
const nowMs = () => Date.parse(model.getDemoNow());
const day = 86400000;
let records = model.patientRecords;
const indexRecords = rows => new Map(rows.map(item => [item.patient.id, item]));
let recordsById = indexRecords(records);
// One date style everywhere: "4. dets" / "4. dets 2026" (no leading zero, short month).
// A dense trace formats hundreds of values. Reuse the common formats
// per language without retaining record values or arbitrary option sets.
const chartFormats = new Map();
function chartFormat() {
  const locale = localeTag();
  if (!chartFormats.has(locale)) chartFormats.set(locale, {
    date: new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Tallinn', day: 'numeric', month: 'short' }),
    dated: new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Tallinn', day: 'numeric', month: 'short', year: 'numeric' }),
    lab: new Intl.NumberFormat(locale, { maximumFractionDigits: 3, useGrouping: false }),
    number: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }),
    time: new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hour12: false }),
  });
  return chartFormats.get(locale);
}
function date(value, options) {
  const format = !options ? chartFormat().date
    : options.year === 'numeric' && Object.keys(options).length === 1 ? chartFormat().dated
    : new Intl.DateTimeFormat(localeTag(), { timeZone: 'Europe/Tallinn', day: 'numeric', month: 'short', ...options });
  return format.format(new Date(value));
}
const time = value => chartFormat().time.format(new Date(value));
const stamp = value => `${date(value)} · ${time(value)}`;
// Locale decimal separator (Estonian 7,41); non-numbers pass through unchanged.
const num = value => typeof value === 'number' ? chartFormat().lab.format(value) : value;
const localInputTime = value => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
};
// Keep day-first text in the page language; the shared enhancement adds the date/time picker.
const inputPattern = () => getLanguage() === 'et' ? 'pp.kk.aaaa tt:mm' : 'DD/MM/YYYY hh:mm';
const formatInputTime = value => { const [day, clock] = localInputTime(value).split('T'), [y, m, d] = day.split('-'); return `${[d, m, y].join(getLanguage() === 'et' ? '.' : '/')} ${clock}`; };
const timeField = (id, label, value, name = label, { compact = false } = {}) => `<label class="field" id="${id}-field">${compact ? `<span class="sr-only">${h(t(label))}</span>` : h(t(label))}<input type="text" data-calendar-datetime id="${id}" aria-label="${h(t(name))}" value="${value ? formatInputTime(value) : ''}" placeholder="${h(inputPattern())}" autocomplete="off" spellcheck="false"/></label>`;
// Returns the field's Tallinn time as an ISO instant, or '' when empty.
function readInputTime(selector, { useServerNow = false } = {}) {
  const input = dialog.querySelector(selector) || root.querySelector(selector);
  const text = input.value.trim();
  // Minute-only fields can predate an event just saved in the same minute.
  // Omit an unchanged current time only for endpoints that timestamp it on save.
  if (useServerNow && text === input.defaultValue && text === formatInputTime(model.getDemoNow())) return undefined;
  if (!text) return '';
  const localTime = parseDateTimeInput(text);
  if (!localTime) throw new Error(t('Enter the date and time as {format}.', { format: inputPattern() }));
  return model.tallinnTimeToISO(localTime);
}

const defaultPatientStatus = 'current';
const state = {
  role: 'clinician', module: 'care', careView: 'chart', patientId: model.patient.id, encounterId: 'current', eventFilter: 'all', group: 'all', range: 'admission', labAbnormal: false, labTrend: null, labTrends: [], labCollapsed: {},
  compare: false, wardMode: 'map', departmentId: null, wardId: null, orders: [], feedback: null,
  eventUpdates: [], staffUpdates: [], backendReady: false, currentUser: null, demoUsers: [],
  teams: [], assignments: [], patientsOf: null,
  documentKind: null, documentSearch: '',
  documentFiltersOpen: false,
  encounterFiltersOpen: false,
  patientScope: null, patientStatus: defaultPatientStatus, patientSearch: '', patientField: '', tasks: [], showCompletedTasks: false,
  sidebarCollapsed: localStorage.getItem('ehr.sidebarCollapsed') === 'true', sidebarOpen: false,
  recentChartIds: [],
};
// Coordination views list many patients, so they hide the selected patient's context.
const listViews = ['patients', 'tasks', 'ward', 'schedule', 'study-scheduling', 'worklist', 'theatre', 'infection', 'oncology', 'medicines', 'consultants', 'teamwork'];
let saving = false;
let diagnosisCatalogue = null, staffDirectory = null, privacy;
const staffById = new Map(staff.map(person => [person.id, person]));
async function api(path, body, method = body === undefined ? 'GET' : 'POST', headers = {}, format = 'json', signal) {
  const sessionId = privacy?.id;
  const ending = path === 'session/end';
  if (!ending && privacy?.ending) throw new Error('Signing out…');
  if (sessionId) headers = { ...headers, 'X-EHIS-Session': sessionId };
  if (state.hospitalId) headers = { 'X-EHR-Hospital': state.hospitalId, ...headers };
  if (state.support && state.patientId && !path.startsWith('session')) headers['X-EHR-Support-Patient'] = state.patientId;
  const unknown = message => Object.assign(new Error(message), { outcomeUnknown: method !== 'GET' });
  if (path === 'session' && method !== 'GET' || ['session/id-card', 'session/smart-id', 'session/mobile-id', 'session/end'].includes(path)) diagnosisCatalogue = staffDirectory = null;
  if (state.directoryPaged && sessionId && (path === 'workspace' || path.startsWith('workspace?'))) {
    const ids = new Set([state.patientId, ...(patientPage?.session === sessionId && !patientPage.directoryOnly ? patientPage.ids || [] : [])].filter(Boolean));
    const page = new URLSearchParams();
    for (const id of ids) page.append('patient', id);
    if (ids.size) path += (path.includes('?') ? '&' : '?') + page;
  }
  if (state.role === 'clinician' && (path === 'session' || path.startsWith('session/') || path.startsWith('workspace') ||
      path.endsWith('/access') || headers['X-EHR-Chart-Only'])) {
    headers = { 'X-EHR-Chart-Sections': 'summary', ...headers };
  }
  const knownCatalogue = diagnosisCatalogue, knownStaff = staffDirectory;
  if (knownStaff && sessionId === knownStaff.sessionId) headers = { ...headers, 'X-EHR-Staff-Directory': knownStaff.tag };
  let response = path === 'session' && method === 'GET' && !sessionId ? await takeSessionRequest() : null;
  try {
    response ??= await fetch('/api/ehr/' + path, { method, signal, cache: 'no-store', keepalive: ending || path.endsWith('/access') || (path === 'profile/chat-history' && body?.action === 'draft'), headers: { 'Content-Type': 'application/json', 'X-Demo-Role': state.role, 'X-EHR-Compact-Directory': '1', ...(knownCatalogue ? { 'X-EHR-Diagnosis-Catalogue': knownCatalogue.tag } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  } catch { throw unknown('The local demo server could not be reached. Your changes have not been saved.'); }
  let data;
  try {
    if (response.ok && typeof format === 'function') data = await format(response);
    else data = format === 'file' && response.ok ? await response.blob() : await response.json();
  }
  catch { throw unknown('The demo backend is unavailable. Restart the local server and try again.'); }
  if (!ending && privacy?.ending) throw new Error('Signing out…');
  if (!response.ok) {
    const error = new Error(data.error || 'The change could not be saved.');
    error.status = response.status; error.data = data;
    if (method !== 'GET' && response.status >= 500) error.outcomeUnknown = true;
    if (response.status === 401 || data.code === 'session_changed') privacy?.expired(data);
    throw error;
  }
  if (data.staffTag && data.session?.sessionId) {
    if (Array.isArray(data.demoUsers)) staffDirectory = { tag: data.staffTag, rows: data.demoUsers, sessionId: data.session.sessionId };
    else {
      if (knownStaff?.tag !== data.staffTag || knownStaff.sessionId !== data.session.sessionId) throw new Error('The server returned an invalid workspace.');
      data.demoUsers = knownStaff.rows;
    }
  }
  if (data.admin?.diagnosisCodesTag) {
    const config = data.admin.config, tag = data.admin.diagnosisCodesTag;
    if (Array.isArray(config.diagnosisCodes)) diagnosisCatalogue = { tag, rows: config.diagnosisCodes };
    else {
      if (knownCatalogue?.tag !== tag) throw new Error('The server returned an invalid workspace.');
      config.diagnosisCodes = knownCatalogue.rows;
    }
  }
  return expandDirectory(data);
}
async function fetchExport(path) {
  const revision = privacy.revision;
  const file = await api(path, undefined, 'GET', {}, 'file');
  if (privacy.locked() || revision !== privacy.revision) throw new Error('The export could not be created.');
  return file;
}
const chartVersions = new Map();
function applyChart(data, fromPoll = false) {
  if (privacy.ending || !privacy.accept(data.session)) return false;
  const previous = recordsById.get(data.patientId);
  const index = records.indexOf(previous);
  if (index < 0 || data.record?.patient.id !== data.patientId) throw new Error('The server returned an invalid workspace.');
  restoreCatalogueSelections(data.catalogueSelections);
  if (data.orders) {
    if (!Array.isArray(data.orders) || data.orders.some(order => order.patientId !== data.patientId)) throw new Error('The server returned an invalid workspace.');
    // Preserve other charts' orders and keep existing rows in their original positions.
    const pending = new Map(data.orders.map(order => [order.id, order]));
    state.orders = state.orders.flatMap(order => {
      if (order.patientId !== data.patientId) return [order];
      const saved = pending.get(order.id);
      pending.delete(order.id);
      return saved ? [saved] : [];
    }).concat([...pending.values()]);
  }
  for (const key of ['labResults', 'imagingReports', 'acknowledgements']) {
    if (!data[key]) continue;
    if (!Array.isArray(data[key]) || data[key].some(item => item.patientId !== data.patientId)) throw new Error('The server returned an invalid workspace.');
    state[key] = state[key].filter(item => item.patientId !== data.patientId).concat(data[key]);
  }
  if (data.labResults) state.labById = new Map(state.labResults.map(row => [row.id, row]));
  documentPage = historyLoad = null;
  records[index] = data.record;
  recordsById.set(data.patientId, data.record);
  chartVersions.set(data.patientId, data.version);
  state.session = { ...state.session, ...data.session };
  if (data.clock) applyDemoClock(data.clock);
  linkEncounters(records);
  // A poll's workspace watermark predates the section read, so it remains
  // safe to use. Invalidating it here would reload the chart on every poll.
  if (!fromPoll) invalidateWorkspace();
  // An opening often returns the same summary. The workspace validator
  // still covers those notes, but newly disclosed IDs need a fresh check.
  const visible = new Set(previous.notes?.map(note => note.id));
  const expandedNotes = previous.deferredHistory?.notes && !data.record.deferredHistory?.notes;
  privacy.chartChanged(!previous.restricted && !expandedNotes && data.record.notes.every(note => visible.has(note.id)));
  return true;
}
function applyWorkspace(data) {
  if (!data || !['records', 'orders', 'eventUpdates', 'staffUpdates'].every(key => Array.isArray(data[key]))) throw new Error('The server returned an invalid workspace.');
  if (privacy.ending || (data.session?.sessionId && !privacy.accept(data.session))) return;
  restoreCatalogueSelections(data.catalogueSelections, data.session?.sessionId);
  if (data.clock) applyDemoClock(data.clock);
  else if (data.now) applyDemoClock({ mode: 'fixed', now: data.now, version: 0 });
  noteWorkspace(data);
  privacy.workspaceChanged(data.workspaceTag);
  recheckSummaries(data);
  state.patientCase = data.patientCase || null;
  chartVersions.clear();
  historyLoad = null;
  state.directoryPaged = Boolean(data.directoryPaged);
  documentPage = null;
  records = data.records;
  state.support = data.support || null;
  if (state.support) {
    const current = records[0];
    const keep = state.patientId === current?.patient.id && current?.encounters.some(item => item.id === state.encounterId);
    state.patientId = current?.patient.id || null;
    if (!keep) state.encounterId = current?.encounters.find(item => item.status === 'Active')?.id || current?.encounters[0]?.id || 'all';
  }
  recordsById = indexRecords(records);
  linkEncounters(records);
  state.capacity = data.capacity;
  state.wardRecords = data.wardRecords || [];
  state.wardBookings = data.wardBookings || [];
  state.incomingTransfers = data.incomingTransfers || [];
  state.edOccupancy = data.edOccupancy || [];
  state.edBeds = data.edBeds || [];
  state.majorIncident = data.majorIncident || null;
  state.orders = data.orders;
  state.labOverview = data.labOverview;
  state.eventUpdates = data.eventUpdates;
  state.staffUpdates = data.staffUpdates;
  state.tasks = data.tasks || [];
  state.teamwork = data.teamwork || null;
  state.referrals = data.referrals || [];
  state.outpatient = data.outpatient || { appointments: [], templates: [], blocks: [] };
  state.orIcu = data.orIcu || null;
  state.nursing = data.nursing || null;
  state.specialties = data.specialties || null;
  state.careTransitions = data.careTransitions || null;
  state.admin = data.admin || null; state.billing = data.billing || null;
  state.infectionOncology = data.infectionOncology || null;
  state.medication = data.medication || null;
  state.tasks.push(...referralWorkItems(state.referrals, data.currentUser));
  state.labResults = data.labResults || [];
  state.labWorkload = data.labWorkload || null;
  state.labById = new Map(state.labResults.map(row => [row.id, row]));
  state.acknowledgements = data.acknowledgements || [];
  state.imagingOrders = data.imagingOrders || []; state.imagingReports = data.imagingReports || [];
  state.interop = data.interop || null;
  applyOrders(state, data);
  const signedIn = data.currentUser && data.currentUser.id !== state.currentUser?.id;
  if (signedIn) state.bedService = '';
  if (signedIn || data.currentUser?.hospitalId !== state.currentUser?.hospitalId) {
    state.lastChartPatientId = null;
    state.hospitalId = data.currentUser.hospitalId;
    state.recentChartIds = [];
  }
  const recent = data.recentHospitalId === state.hospitalId ? data.recentChartIds : state.recentChartIds;
  state.recentChartIds = recentChartIds(recent || [], null, recordsById);
  const documentationRoleChanged = data.currentUser?.role !== state.currentUser?.role;
  const workingRoleChanged = workingRoleFor(data.currentUser) !== workingRoleFor(state.currentUser);
  // An administrator changing their own role stays on the administration page.
  const stayInAdministration = !signedIn && state.module === 'admin' && data.currentUser?.admin;
  state.currentUser = data.currentUser;
  state.settings = data.settings || null;
  state.environment = data.environment || 'production';
  state.aiKeySet = data.aiKeySet ?? null;
  state.voiceModel = data.voiceModel ?? null;
  state.session = { ...state.session, ...data.session };
  state.roles = data.roles || [];
  state.bedStatuses = data.bedStatuses || {};
  useWardStructure(data.admin?.config?.orgUnits);
  useWardLayouts(data.wardLayouts);
  applyDefaultLanguage(data.settings?.defaultLanguage);
  if (signedIn || documentationRoleChanged) {
    state.documentKind = null;
    state.compare = false;
    state.medView = null; state.medDate = null;
    if (!state.support) state.encounterId = record() ? chartEncounterId(record()) : 'all';
    state.documentSearch = '';
    state.documentFiltersOpen = false;
    state.role = workspacesFor(state.currentUser)[0]?.id || 'clinician';
    state.staffLabRoute = '';
    state.module = 'care';
    state.careView = signInDestination(state.currentUser);
    state.patientScope = null; state.patientStatus = defaultPatientStatus; state.patientsOf = null; state.patientSearch = ''; state.patientField = ''; state.taskScope = null;
    state.schedule = null; state.scheduleMode = null;
    state.showCompletedTasks = false;
    state.sidebarOpen = false;
    document.body.classList.remove('navigation-open');
  } else if (workingRoleChanged) {
    state.documentKind = null; state.medView = null; state.medDate = null; state.taskScope = null;
    const workspace = workspacesFor(state.currentUser)[0]?.id || 'clinician';
    if (state.role !== workspace || (state.module === 'care' && listViews.includes(state.careView))) {
      state.role = workspace; setCareView(defaultDestination(state.currentUser, workspace));
    }
  }
  // IT administrators and auditors have no clinical work area: they start in Administration.
  if (stayInAdministration || (logReader(state.currentUser) && !workspacesFor(state.currentUser).length)) state.module = 'admin';
  else if (state.module === 'admin' && !logReader(state.currentUser)) state.module = 'care';
  state.demoUsers = data.demoUsers || [];
  // Saved roles replace the preset ones, so the shared care-team rules see them.
  for (const user of state.demoUsers) {
    const person = staffById.get(user.id);
    if (person) person.role = user.role;
  }
  if (signedIn || documentationRoleChanged || workingRoleChanged) setTaskScope(state.currentUser?.preferences?.taskScope || null);
  if (signedIn) openDefaultWard();
  state.teams = data.teams || [];
  state.assignments = data.assignments || [];
  state.backendReady = true;
}
const defaultWard = user => user.wardCover?.wardId ?? wardById(user.preferences?.defaultWardId)?.id ?? user.wardId;
function openDefaultWard() {
  selectWard(defaultWard(state.currentUser));
  state.wardMode = state.currentUser.preferences?.wardMode || 'map';
  state.planEdit = false;
}
// Revisions of saved data (PUT) and reversals carry a reason; when the organisation requires one, the dialog asks for it first.
const revisesSavedData = (path, method) => !/^(admin|profile)/.test(path) && (method === 'PUT' || /\/revert$/.test(path));
function changeReasonField() {
  if (dialog.querySelector('#change-reason')) return;
  const field = document.createElement('label');
  field.className = 'field change-reason';
  field.innerHTML = `${h(t('Reason for change'))}<input id="change-reason" maxlength="200" required/>`;
  (dialog.querySelector('.dialog-body') || dialog).append(field);
  field.querySelector('input').focus();
}
// Board actions report on the page and leave any open dialog alone.
async function quickChange(path, body, message) {
  try { applyWorkspace(await api(path, body)); feedback(message); }
  catch (error) { feedback(error.message, true); }
  render();
}

const medicationOrOrder = /^(?:medications?|home-medications|doses|infusions|(?:imaging-|service-|blood-)?orders|order-sets)(?:\/|$)/;
function holdClinicalSubmission(panel, message) {
  let notice = panel.querySelector('[data-submission-held]');
  if (!notice) {
    notice = document.createElement('p');
    notice.className = 'dialog-error';
    notice.setAttribute('role', 'alert');
    notice.dataset.submissionHeld = '';
    panel.prepend(notice);
  }
  // An unconfirmed submission must be checked in the chart before starting over.
  const back = dialog.querySelector('.dialog-back');
  if (back) back.disabled = true;
  notice.textContent = t(message);
  notice.scrollIntoView({ block: 'center' });
}
// A failed prescription edit stays open. Never send the proposed dose
// against the new revision until the clinician has reviewed it explicitly.
function reviewMedicine(notice, current, proposed, home) {
  const panel = document.createElement('section');
  panel.className = 'note-conflict';
  panel.dataset.medicineConflict = '';
  const form = dialog.querySelector('#rx-form, #mc-non-formulary');
  const inline = dialog.querySelector('[data-med-detail]');
  const paused = !home && current.status === 'Paused';
  const editable = home ? current.status === 'Taking' : (form || inline) && model.isCurrentMedication(current);
  const fields = [['name','Medicine'], ['dose','Dose'], ['frequency','Frequency'], ['route','Route'],
    ['indication','Indication'], ['source','Source'], ['timing','Timing'], ['from','From'], ['until','Until'],
    ['givenElsewhere','Given elsewhere'], ['lastTaken','Last dose taken'], ['status','Status'], ['hold','Withhold'], ['changeReason','Change reason'], ['reason','Reason']];
  const hold = home ? current.hold : current.status === 'Paused' && current.holds?.at(-1);
  const values = { ...current, hold: hold?.reason };
  const changes = fields.filter(([key]) => values[key] != null || proposed[key] != null)
    .map(([key]) => ({ key, saved: values[key], mine: key === 'status' ? proposed.expectedStatus : proposed[key] }));
  notice.append(panel);
  const card = currentDialog;
  showConflictReview(panel, { changes, labels: Object.fromEntries(fields),
    description: t(paused ? 'This prescription is paused. Your changes can be reviewed once it has been resumed.'
      : editable ? 'Your inputs are still in the form. Compare them with the saved medicine before saving again.'
      : 'This medicine is closed. Your inputs remain available to copy.'),
    action: paused ? 'Check prescription status' : 'Review my changes against this version', apply: editable ? review : null });
  async function review(_, button) {
    button.disabled = true;
    try {
      const updated = await api('workspace');
      if (currentDialog !== card || !panel.isConnected || !privacy.accept(updated.session)) return;
      const chart = updated.records.find(row => row.patient.id === state.patientId);
      const item = (home ? chart?.homeMedications : chart?.medications)?.find(row => row.id === current.id);
      if (paused && item?.status === 'Paused') { button.disabled = false; return; }
      if (!item || chart.restricted || (home ? item.version !== current.version
        : !model.isCurrentMedication(item) || item.status !== current.status || item.holds?.length !== current.holds?.length)) {
        panel.remove();
        notice.textContent = t('The medicine changed again. Save again to review the latest version.');
        return;
      }
      applyWorkspace(updated);
      if (home) card.homeVersions.set(item.id, item.version);
      else {
        card.prescriptions = [item];
        if (form) form.dataset.replacing = item.id;
        if (inline) {
          inline.dataset.medDetail = item.id;
          inline.querySelector('[data-edit-med-cancel]').dataset.editMedCancel = item.id;
        }
      }
      notice.textContent = t('Review the form before saving. Your changes have not been saved.');
      render();
    } catch (error) {
      if (currentDialog === card) { button.disabled = false; feedback(error.message, true); }
    }
  }
}

async function saveChange(path, body, message, { method = 'POST', errorId, afterSave, onConflict, onWarnings, onError, keepDialog = false } = {}) {
  if (saving) return;
  const generation = dialogGeneration;
  const clinicalPanel = dialog.open && medicationOrOrder.test(path) && dialog.querySelector('.dialog-body');
  if (clinicalPanel) {
    const held = clinicalPanel.querySelector('[data-submission-held], [data-medicine-conflict]');
    if (held) { held.scrollIntoView({ block: 'center' }); return; }
    if (dialog.dataset.chartPatient && dialog.dataset.chartPatient !== state.patientId) {
      return holdClinicalSubmission(clinicalPanel, 'The patient has changed. Close this window and verify the current chart before continuing.');
    }
  }
  const homeEdit = /^home-medications\/([^/]+)(?:\/(?:hold|resume|confirm|stop))?$/.exec(path);
  const prescriptionEdit = method === 'PUT' && /^medications\/([^/]+)$/.exec(path);
  if (prescriptionEdit && currentDialog) {
    const id = decodeURIComponent(prescriptionEdit[1]);
    const original = currentDialog.prescriptions.find(item => item.id === id);
    if (!original) return holdClinicalSubmission(clinicalPanel, 'This medicine is closed. Your inputs remain available to copy.');
    body = { ...body, expectedStatus: original.status, expectedHoldCount: original.holds?.length ?? 0 };
  }
  if (homeEdit && homeEdit[1] !== 'other') {
    const id = decodeURIComponent(homeEdit[1]);
    const expectedVersion = currentDialog ? currentDialog.homeVersions.get(id)
      : recordsById.get(state.patientId)?.homeMedications?.find(item => item.id === id)?.version;
    body = { expectedVersion, ...body };
  }
  const active = document.activeElement;
  const reason = dialog.querySelector('#change-reason')?.value.trim() || '';
  if (revisesSavedData(path, method) && state.settings?.changeReason === 'required' && dialog.open && !reason) { changeReasonField(); return; }
  const controls = [...dialog.querySelectorAll('button, input, select, textarea')].map(element => [element, element.disabled]);
  const header = dialog.open ? dialog.querySelector('.dialog-header') : null;
  const status = header ? document.createElement('span') : null;
  if (status) {
    status.className = 'dialog-save-status';
    status.setAttribute('role', 'status');
    header.append(status);
  }
  const statusTimer = status && setTimeout(() => {
    if (generation === dialogGeneration && dialog.open) status.textContent = t('Saving…');
  }, 750);
  let saveStatusCleared = false;
  function clearSaveStatus() {
    if (saveStatusCleared) return;
    saveStatusCleared = true;
    clearTimeout(statusTimer);
    status?.remove();
    dialog.removeAttribute('aria-busy');
  }
  saving = true;
  for (const [element] of controls) element.disabled = true;
  dialog.setAttribute('aria-busy', 'true');
  try {
    const headers = reason ? { 'X-Change-Reason': encodeURIComponent(reason) } : {};
    if (method === 'POST' && ((path === 'notes' && !body.referralId) ||
      (path === 'orders' && !body.sameSampleOf && body.patientId === state.patientId))) headers['X-EHR-Chart-Only'] = '1';
    const response = await api(path, body, method, headers);
    if (response.record) {
      if (applyChart(response)) summaryChartChanged(response.patientId);
    }
    else applyWorkspace(response);
    clearSaveStatus();
    saving = false;
    // A background action must not close or replace a draft opened while it was saving.
    if (generation === dialogGeneration) {
      if (keepDialog) {
        for (const [element, disabled] of controls) element.disabled = disabled;
        // Saved values are no longer unsaved entries.
        if (currentDialog) currentDialog.initial = formValues();
      } else closeDialog();
      if (afterSave) afterSave(response);
    }
    feedback(message);
    render();
  } catch (error) {
    let errorMessage = error.message;
    // Keep the draft and controls locked until Cancel can reveal the latest revision.
    if ((path === 'acknowledgements' || path.startsWith('order-instructions/')) && error.status === 409 && error.data?.currentVersion !== undefined) {
      try { applyWorkspace(await api('workspace')); render(); }
      catch { errorMessage = path === 'acknowledgements' ? 'This result changed while you were reviewing it. Reload the page before reviewing the current result.' : 'Reload the page before editing the current preparation guide.'; }
    }
    clearSaveStatus();
    saving = false;
    // A refused save must not leave an earlier success message in the status bar.
    if (state.feedback && !state.feedback.error) dismissFeedback();
    for (const [element, disabled] of controls) element.disabled = disabled;
    if (clinicalPanel && generation === dialogGeneration && error.outcomeUnknown) {
      return holdClinicalSubmission(clinicalPanel, 'The save could not be confirmed. Close this window and check the latest chart before starting another order.');
    }
    if (generation === dialogGeneration && dialog.contains(active)) active.focus({ preventScroll: true });
    if (generation === dialogGeneration && onWarnings && ['booking_warnings', 'discharge_warnings'].includes(error.data?.code)) {
      onWarnings(error.data.warnings);
      return;
    }
    // A caller may offer its own next step for a refused save (SIM17: "Add this case to …" for an already registered code).
    if (generation === dialogGeneration && onError?.(error)) return;
    if (generation !== dialogGeneration || !dialog.querySelector('.dialog-body')) { feedback(errorMessage, true); render(); return; }
    let notice = errorId ? dialog.querySelector('#' + errorId) : null;
    if (!notice) { notice = document.createElement('div'); notice.className = 'dialog-error'; notice.setAttribute('role', 'alert'); dialog.querySelector('.dialog-body').append(notice); }
    notice.textContent = t(errorMessage);
    notice.hidden = false;
    delete notice.dataset.validation;
    notice.scrollIntoView({ block: 'center' });
    // Orders and prescriptions name who saved the newer version and show it beside the user's unsaved values.
    const newer = error.data?.changedBy !== undefined && error.data.current;
    if (newer) notice.textContent += ' ' + t('Changed by {name} at {time}. Current version: {summary}.', { name: error.data.changedBy || t('another user'), time: error.data.changedAt ? stamp(error.data.changedAt) : '—', summary: newer.dose ? `${recordText(newer.name)} ${recordText(newer.dose)} ${medicationFrequency(newer)}` : `${recordText(newer.label)} · ${t(newer.priority === 'urgent' ? 'Urgent' : 'Routine')}` });
    if (error.status === 409 && error.data?.code === 'version_conflict') {
      const latest = error.data.current;
      if (currentDialog && newer && (homeEdit || path.startsWith('medications/'))) reviewMedicine(notice, newer, body, Boolean(homeEdit));
      else if (latest && !onConflict) {
        const panel = document.createElement('section');
        notice.append(panel);
        showConflictReview(panel, { changes: submittedFields(body ?? {}, latest),
          description: t('Your form is unchanged. Review the saved values before continuing.') });
      }
      if (onConflict && latest) onConflict(latest);
    }
    // A stopped or unapproved prescription: close the stale dialog and show the refusal over the reloaded chart.
    if (['prescription_closed', 'approval_pending'].includes(error.data?.code)) { applyWorkspace(await api('workspace')); if (generation === dialogGeneration) closeDialog(); feedback(error.message, true); render(); }
    if (error.data?.code === 'reason_required') changeReasonField();
  } finally { clearSaveStatus(); resumeHistory(); }
}
function applyTheme(user) {
  document.documentElement.dataset.theme = user.preferences?.theme || 'light';
}
async function start() {
  performance.mark('ehis-modules-ready');
  updateDocumentLanguage();
  root.innerHTML = `<p class="loading" role="status">${h(t("Opening the clinical workspace..."))}</p>`;
  try {
    const session = await api('session');
    performance.mark('ehis-session-ready');
    if (privacy.resumeSignOut(session.session)) return;
    if (!session.currentUser || history.state?.staffSignedOut ||
        (history.state?.ehr?.session && history.state.ehr.session !== session.session?.sessionId)) {
      showSignInPage({ ...session, currentUser: null });
      performance.mark('ehis-screen-ready');
      return;
    }
    if (!privacy.accept(session.session)) return;
    applyTheme(session.currentUser);
    const workspace = await api('workspace');
    performance.mark('ehis-workspace-received');
    applyWorkspace(workspace);
    if (history.state?.settingsSession === privacy.id && state.currentUser?.admin) {
      state.module = 'admin';
      admin.view = 'settings';
      loadAiUsage();
    }
    render();
    openLink();
    performance.mark('ehis-screen-ready');
  } catch (error) { root.innerHTML = `<main class="main"><section class="panel"><div class="panel-header"><h1>${h(t("Local backend unavailable"))}</h1></div><div class="panel-body stack"><p>` + h(t(error.message)) + `</p><p class="muted small">${h(t("Start the project with npm run dev, then retry. Existing saved server data is retained."))}</p><button class="primary-button" data-action="retry-backend">${h(t("Retry connection"))}</button></div></section></main>`; }
}
const record = () => recordsById.get(state.patientId);
const person = () => record().patient;
const selectedOrders = () => state.orders.filter(order => order.patientId === state.patientId);
bindDiagnoses({ root, dialog, state, record, openDialog, saveChange, icon, stamp, api, notify, openSuggestedOrder: openCatalogueOrder });
const chat = installChat({ state, dialog, api, run: runChatAction, review: reviewVisit });
installAi({ root, dialog, state, record, openDialog, api, stamp: value => date(value, { year: 'numeric' }) + ' · ' + time(value), notify });
bindRadiology({ root, dialog, state, record, records: () => records, openDialog, saveChange, showStaffItem, dismissFeedback, icon, stamp, h, r, num, timeField, readInputTime, render: () => render(), reportCard: report => reportCard(report), patientIdentity, studyScheduling: { studiesOf, bookOf, prerequisites, checkFieldValues, checkStudyTime, studyTimeFields, prerequisiteFields, readPrerequisites, readStudyTime, readStudyMachine } });
// A chart outside the user's care arrives without its ward and bed: show no place rather than "Awaiting bed allocation".
const locationText = patient => patient.location.setting === 'Inpatient' && patient.location.ward
  ? `${serviceDescription(recordsById.get(patient.id)) || ''} · ${recordText(patient.location.ward)} · ${patient.location.bed ? t('Bed {number}', { number: patient.location.bed }) : t('Awaiting bed allocation')}${patient.location.away ? ' · ' + (patient.location.away.since ? t('Temporarily in {place} since {time}', { place: recordText(patient.location.away.place), time: time(patient.location.away.since) }) : t('Temporarily in {place}', { place: recordText(patient.location.away.place) })) : ''}`
  : patient.location.setting === 'Emergency' ? recordText(`Emergency department · ${bayLabel(patient.location.bay)}`)
  : patient.location.clinic ? `${recordText(patient.location.clinic)} · ${recordText(patient.location.room)}` : '—';
const observationsFor = (testId, encounterId) => encounterRows(record().observations, encounterId).filter(item => item.testId === testId).sort(labTimeOrder);
const testIds = () => Object.keys(model.tests).filter(id => (!isReportTest(id) || model.tests[id].qualitative) && (state.group === 'all' || model.tests[id].group === state.group));
const referenceOf = item => resultReference(item.testId, state.labById.get(item.resultId) || item);
const intervalText = item => item.perinatal ? h(labRangeText(item.perinatal, num))
  : referenceOf(item).length ? referenceOf(item).map(num).join('–') : h(t('Reference interval unavailable'));
const flagOf = item => resultFlag(item.testId, item.value, state.labById.get(item.resultId) || item);
const encounterRangeLabel = () => state.encounterId === 'all' ? 'All encounters' : record().encounters.find(item => item.id === state.encounterId)?.type === 'Inpatient' ? 'This admission' : 'Current visit';
const rangeLabel = () => ({ admission: encounterRangeLabel(), '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days', year: 'Past year' })[state.range];

function announce(message) { document.querySelector('#announcer').textContent = t(message); }
let feedbackTimer;
function dismissFeedback() {
  clearTimeout(feedbackTimer);
  state.feedback = null;
  root.querySelector('[data-feedback]')?.remove();
}
const feedbackHtml = () => state.feedback ? `<div class="feedback ${state.feedback.error ? 'error' : ''} ${state.feedback.fading ? 'feedback-fading' : ''}" data-feedback role="status"><span>${h(t(state.feedback.message))}</span><button data-action="dismiss" aria-label="${h(t('Dismiss message'))}">${icon('close')}</button></div>` : '';
// Shows a message without re-rendering the page, for work that finishes in the background while someone may be typing.
function notify(message) {
  feedback(message);
  root.querySelector('[data-feedback]')?.remove();
  root.querySelector('#workspace')?.insertAdjacentHTML('beforebegin', feedbackHtml());
}
function feedback(message, error = false) {
  clearTimeout(feedbackTimer);
  const entry = state.feedback = { message, error, at: Date.now() };
  announce(message);
  if (!error) feedbackTimer = setTimeout(() => {
    if (state.feedback !== entry) return;
    entry.fading = true;
    root.querySelector('[data-feedback]')?.classList.add('feedback-fading');
    feedbackTimer = setTimeout(() => { if (state.feedback === entry) dismissFeedback(); }, 250);
  }, { brief: 2000, extended: 10000 }[state.currentUser?.preferences?.messageDuration] || 5000);
}
function moduleName() { return t(({ clinician: 'Patient care', laboratory: 'Laboratory', radiology: 'Radiology' })[state.role]); }
const nursingCareLabel = () => workingRoleFor(state.currentUser) === 'doctor' && getLanguage() === 'et' ? 'Nursing care tab' : 'Nursing care';
function careNavigation() {
  return `<nav class="care-nav" aria-label="${h(t("Patient record views"))}"><span class="care-nav-views" data-keep-scroll="chart-tabs">${chartTabsFor(state.currentUser, getLanguage(), hasIntensiveCare(person(), state.orIcu?.icu)).map(([id, label]) => `<button data-care="${id}" ${((state.module === 'care' && state.careView === id) || state.module === id) ? 'aria-current="page"' : ''}>${r(label)}</button>`).join('')}</span>${nationalPortalLinks()}</nav>`;
}
function selectEncounter(id) {
  state.encounterId = id === 'all' || record().encounters.some(item => item.id === id) ? id : chartEncounterId(record());
  state.eventFilter = 'all'; state.compare = false;
}
function setCareView(view) {
  if (state.module !== view) state.compare = false;
  if (view === 'specialties') state.specialtyGroup = 'all';
  const documentViews = { notes: 'clinical', nursing: 'nursing', physiotherapy: 'physiotherapy', consultation: 'consultation' };
  if (documentViews[view]) {
    state.documentKind = documentViews[view];
    state.documentSearch = '';
    view = 'documentation';
  }
  state.module = ['lab', 'imaging'].includes(view) ? view : 'care';
  state.careView = ['lab', 'imaging'].includes(view) ? 'chart' : view;
}

function updateDocumentLanguage() {
  document.documentElement.lang = getLanguage();
  document.title = t('EHIS · Clinical workspace');
  document.querySelector('meta[name="description"]').content = t('EHIS (Estonian Health Information System): a local EHR prototype for exploring and comparing synthetic patient records.');
}
// Compact identity: "58 F · personal code", with the full age and sex on hover and for screen readers.
const ageSexCode = patient => { const age = ageLabel(patient, recordsById.get(patient.id)?.specialties?.find(item => item.kind === 'newborn')?.birth?.birthTime); return `<abbr title="${age ? h(age) + ' ·' : `${patient.age} ${h(t("years ·"))}`} ${r(patient.sex)}">${age ? h(age) : patient.age} ${h(t(patient.sex === 'Female' ? 'F' : 'M'))}</abbr> · <span class="patient-id" title="${h(t(codeLabel(patient)))}">${h(fieldAccessLevel(state.currentUser, 'personalCode') === 'none' ? t('Restricted') : patient.personalCode)}</span>`; }
// A foreign patient's record code is the identity document number: label it with the document type.
const codeLabel = patient => patient.identityDocument && patient.personalCode === patient.identityDocument.number ? patient.identityDocument.type : 'Personal identification code';
const mobileSidebar = () => matchMedia('(max-width:780px)').matches;
const tabletWidth = matchMedia('(min-width:781px) and (max-width:1100px)');
// On a tablet an open patient record starts with the narrow sidebar, so two columns fit and tabs do not shift.
const tabletRecord = () => tabletWidth.matches && patientHeaderShown();
let tabletRecordCollapsed = true;
const sidebarCollapsed = () => tabletRecord() ? tabletRecordCollapsed : state.sidebarCollapsed;
const sidebarToggleLabel = () => t(sidebarCollapsed() ? 'Expand sidebar' : 'Collapse sidebar');

// Keep the chart and its current scroll position mounted on orientation changes.
function updateSidebarWidth() {
  root.querySelector('.workarea-shell')?.classList.toggle('sidebar-collapsed', sidebarCollapsed());
  const toggle = root.querySelector('[data-action="toggle-sidebar"]');
  if (toggle) {
    toggle.title = sidebarToggleLabel();
    toggle.setAttribute('aria-label', toggle.title);
  }
}
tabletWidth.addEventListener('change', updateSidebarWidth);
// Lists whose newly added patients the sidebar counts until each is opened. The patient list uses the person's
// default scope, not the one picked in the view, so switching scopes does not reset what counts as new.
const unseenLists = {
  patients: () => patientListRows(records, { scope: defaultPatientScope(records, state.currentUser, careContext()), status: 'current', staffId: state.currentUser.id, user: state.currentUser, wardId: state.currentUser.wardId }, careContext()).map(row => row.record.patient.id),
  infection: infectionWorklistPatients,
};
// Only this page needs the list of patients seen during a session.
const seenLists = new Map();
try {
  for (const key of Object.keys(localStorage)) if (key.startsWith('ehr.seenPatients.')) localStorage.removeItem(key);
} catch { /* Browser storage is disabled. */ }
function unseenByList(links) {
  if (!state.backendReady || !state.currentUser) return state.unseen = {};
  const key = state.currentUser.id, open = patientHeaderShown() ? state.patientId : null;
  const stored = seenLists.get(key) || {};
  state.unseen = Object.fromEntries(links.filter(link => unseenLists[link.id]).map(link => {
    const { unseen, seen } = unseenPatients(unseenLists[link.id](), stored[link.id], open);
    stored[link.id] = seen;
    return [link.id, unseen];
  }));
  seenLists.set(key, stored);
  return state.unseen;
}
const newBadge = (ids, id) => ids?.includes(id) ? ` <span class="badge amber">${h(t('New'))}</span>` : '';
// SIM16: a workspace without destinations (the radiographer's patient care, used only for an open chart) is not offered.
const switchableAreas = () => workspacesFor(state.currentUser).filter(area => area.id === state.role || navigationFor(state.currentUser, area.id).length);
function sidebar() {
  const areas = switchableAreas(), department = departments.find(item => item.id === state.departmentId);
  const ward = department?.wards.find(item => item.id === state.wardId);
  const links = navigationFor(state.currentUser, state.role);
  const unseen = { ...unseenByList(links) };
  if (state.currentUser?.preferences?.patientBadges === false) delete unseen.patients;
  const count = state.tasks.filter(task => task.assignedTo === state.currentUser?.id && task.status === 'open').length;
  const unreadNotices = (state.teamwork?.notices || []).filter(row => !row.readAt).length;
  const teamCount = unreadNotices + dueCount();
  return `<aside id="workarea-sidebar" class="sidebar" aria-label="${h(t('Work areas'))}" ${mobileSidebar() && !state.sidebarOpen ? 'inert' : ''}>
    <div class="sidebar-brand"><span class="brand" title="${h(t('Estonian Health Information System'))}"><span class="brand-mark">e</span><span class="sidebar-text">EHIS</span></span><button class="sidebar-mobile-close" data-action="close-sidebar" aria-label="${h(t('Close navigation'))}">${icon('close')}</button></div>
    ${areas.length > 1 ? `<button class="workspace-switch" data-action="choose-workspace" aria-label="${h(moduleName() + ' · ' + t('Switch workspace'))}" title="${h(t('Switch workspace'))}">${icon(state.role === 'radiology' ? 'imaging' : 'care')}<span class="sidebar-text">${h(moduleName())}</span><span class="sidebar-text" aria-hidden="true">⌄</span></button>` : ''}
    <button class="unit-switch" data-action="choose-unit" aria-label="${h(t('Choose hospital and unit'))}" title="${h(recordText(ward?.label || department?.label || 'Hospital'))}">${icon('location')}<span class="sidebar-text"><strong>${r(ward?.label || department?.label || 'Hospital')}</strong><small>${r(hospitals.find(item => item.id === (state.hospitalId || state.currentUser?.hospitalId))?.label || hospitals[0].label)}</small></span></button>
    <div class="sidebar-navigation" data-keep-scroll="sidebar">
    ${patientShortcutsNavigation()}${lastChartNavigation()}
    <nav class="workarea-nav" aria-label="${h(t('Work areas'))}">${links.map(link => `<button data-care="${link.id}" title="${h(t(link.description || link.label))}" aria-label="${h(unseen[link.id]?.length ? t('{area}, new patients: {count}', { area: t(link.label), count: unseen[link.id].length }) : t(link.label))}" ${state.module === 'care' && state.careView === link.id ? 'aria-current="page"' : ''}>${icon(link.icon)}<span class="sidebar-text">${h(t(link.label))}</span>${['tasks', 'worklist'].includes(link.id) && state.role === 'clinician' && count ? `<small class="work-count">${count}</small>` : link.id === 'teamwork' && state.currentUser?.preferences?.teamBadges !== false ? `<small class="work-count" data-team-count="${unreadNotices}" ${teamCount ? '' : 'hidden'}>${teamCount}</small>` : unseen[link.id]?.length ? `<small class="work-count unseen-count" aria-hidden="true">${unseen[link.id].length}</small>` : ''}</button>`).join('')}${logReader(state.currentUser) ? `<button data-action="administration" title="${h(t('Application administration'))}" aria-label="${h(t('Administration'))}" ${state.module === 'admin' ? 'aria-current="page"' : ''}>${icon('settings')}<span class="sidebar-text">${h(t('Administration'))}</span></button>` : ''}</nav>
    ${opsNavigation()}
    </div>
    <button class="sidebar-collapse" data-action="toggle-sidebar" aria-label="${h(sidebarToggleLabel())}" title="${h(sidebarToggleLabel())}">${icon('sidebar')}<span class="sidebar-text">${h(t('Collapse sidebar'))}</span></button>
  </aside>${state.sidebarOpen && mobileSidebar() ? `<button class="sidebar-backdrop" data-action="close-sidebar" aria-label="${h(t('Close navigation'))}"></button>` : ''}`;
}
function setSidebarOpen(open) {
  state.sidebarOpen = open;
  document.body.classList.toggle('navigation-open', open && mobileSidebar());
  render();
  root.querySelector(open ? '.sidebar-mobile-close' : '[data-action="open-sidebar"]')?.focus();
}
// Browser history: every main view and opened chart is an entry, so Back and Forward (Alt+Left/Right) move within the app.
// Browser entries carry an opaque page label and a position. Patient and encounter
// selections live only in this page, so another login cannot resolve old entries.
const historyPage = crypto.randomUUID(), visits = [];
let position = -1, traversing = false;
const historyKey = () => ({ module: state.module, role: state.role, careView: state.careView, hospitalId: state.hospitalId, patientId: patientHeaderShown() ? state.patientId : null, encounterId: patientHeaderShown() ? state.encounterId : null, ...(state.careView === 'specialties' ? { specialtyGroup: state.specialtyGroup || 'all' } : {}) });
function syncHistory() {
  if (!state.currentUser || traversing) return;
  const key = historyKey(), current = history.state?.ehr;
  const known = current?.page === historyPage;
  if (known && JSON.stringify(visits[position]) === JSON.stringify(key)) return;
  if (known || position < 0) position++;
  visits.length = position;
  visits.push(key);
  history[known ? 'pushState' : 'replaceState']({ ehr: { page: historyPage, position, session: privacy.id } }, '');
}
addEventListener('popstate', event => {
  if (!state.currentUser || privacy.ending) return;
  const entry = event.state?.ehr;
  // A ward or bed link opened while EHIS is open in this tab only adds its hash: open it and step back over that entry.
  const link = entry ? null : new URLSearchParams(location.hash.slice(1));
  if (link?.has('ward')) { history.back(); openWardLink(link); return; }
  const known = entry?.page === historyPage && visits[entry.position];
  if (known && position === entry.position && !traversing) return;
  if (!allowClinicalNavigation()) {
    if (known) history.go(position - entry.position);
    else history.pushState({ ehr: { page: historyPage, position, session: privacy.id } }, '');
    return;
  }
  if (dialog.open) { preserveNoteDraft(); closeDialog(true); }
  traversing = true;
  privacy.refresh(known ? entry : { position: -1 });
});
function restoreWorkspace(data, entry) {
  if (data.currentUser?.id !== state.currentUser?.id) return false;
  // A stale dialog, exported result or cached view may still refer to a chart that
  // has become restricted. Drop the whole previous page when access has narrowed.
  const fresh = indexRecords(data.records);
  for (const previous of records) {
    const next = fresh.get(previous.patient.id);
    if (!next || (!previous.restricted && next.restricted)) return false;
    if (previous.notes?.length) {
      // The summary omits older narratives even when they remain readable.
      const visible = new Set(next.noteIds ?? next.notes?.map(note => note.id));
      if (previous.notes.some(note => !visible.has(note.id))) return false;
    }
  }
  // An access check only unmasks the current view. Only Back/Forward should replace it.
  if (!entry) return true;
  applyWorkspace(data);
  const key = visits[entry.position];
  if (!key || (!canUseWorkspace(state.currentUser, key.role) && key.module !== 'admin') ||
      (key.module === 'admin' && !logReader(state.currentUser)) ||
      (key.patientId && (!fresh.has(key.patientId) || fresh.get(key.patientId).restricted))) return false;
  position = entry.position;
  if (key.patientId) {
    state.patientId = key.patientId;
    if (key.hospitalId === state.hospitalId && state.recentChartIds[0] !== key.patientId) {
      rememberChart(key.patientId);
      api(`patients/${encodeURIComponent(key.patientId)}/access`, {}).catch(error => { feedback(error.message, true); render(); });
    }
    selectEncounter(key.encounterId);
    state.documentSearch = ''; state.encounterFiltersOpen = false;
  }
  state.role = key.role; state.module = key.module; state.careView = key.careView; state.feedback = null;
  if (key.careView === 'specialties') state.specialtyGroup = key.specialtyGroup || 'all';
  render();
  traversing = false;
  return true;
}
let stopHeaderLayout = () => {};
function render() {
  clearStaleChartOpening();
  if (!state.currentUser || privacy?.ending) return;
  applyTheme(state.currentUser);
  document.documentElement.dataset.textSize = preferences().textSize || 'normal';
  document.documentElement.dataset.density = preferences().density || 'standard';
  stopHeaderLayout();
  const active = document.activeElement;
  const focusSelector = root.contains(active) && (active.id ? `#${CSS.escape(active.id)}` : [...active.attributes].filter(attribute => attribute.name.startsWith('data-')).map(attribute => `[${attribute.name}="${CSS.escape(attribute.value)}"]`).join(''));
  updateDocumentLanguage();
  if (state.support || (!record() && state.module === 'care' && !workspacesFor(state.currentUser).length)) return renderSupport();
  // A privacy officer (auditor) may have no readable patient at all and works in Administration.
  const patient = record()?.patient;
  if (state.careView === 'icu' && !hasIntensiveCare(patient, state.orIcu?.icu)) state.careView = 'chart';
  // Areas marked data-keep-scroll keep their position; a key that changes (other month, view) starts at the top.
  const keptScroll = new Map([...root.querySelectorAll('[data-keep-scroll]')].map(element => [element.dataset.keepScroll, [element.scrollLeft, element.scrollTop]]));
  const patientVisible = patientHeaderShown();
  const patientContextOptions = { ...careContext(), encounterId: state.encounterId, user: state.currentUser, stamp: value => date(value, { year: 'numeric' }) + ' \u00b7 ' + time(value) };
  const clinicalContext = patientVisible ? renderPatientContext(record(), patientContextOptions) : '';
  const specialtyHeader = patientVisible ? specialtyBadges() : null;
  const patientHeader = patientVisible ? headerStrip(record(), specialtyHeader.secondary + infectionBadge(patient.id), clinicalContext, specialtyHeader.primary) : null;
  const worklistExpanded = root.querySelector('.clinical-worklist > details')?.open;
  const teamsExpanded = root.querySelector('.care-team-settings')?.open;
  const expandedQueue = root.querySelector('.bed-queue details[open]')?.dataset.queueWard;
  // Keep the patient identity in the authorized chart header, out of browser history.
  const documentationVisible = state.role === 'clinician' && state.module === 'care' && state.careView === 'documentation';
  const workspace = renderWorkspace(), pageTitle = takePageTitle();
  root.innerHTML = `<div class="shell workarea-shell ${sidebarCollapsed() ? 'sidebar-collapsed' : ''} ${state.sidebarOpen ? 'sidebar-open' : ''} ${documentationVisible ? 'documentation-mode' : ''}">
    ${sidebar()}
    <main class="main" ${mobileSidebar() && state.sidebarOpen ? 'inert' : ''}>
      ${patientVisible ? '<div class="chart-head">' : ''}<div class="topbar"><button class="sidebar-open-button" data-action="open-sidebar" aria-label="${h(t('Open navigation'))}" aria-controls="workarea-sidebar" aria-expanded="${state.sidebarOpen}">${icon('menu')}</button><div class="header-entry">${patientVisible ? `<section class="header-patient" data-patient-context="${h(patient.id)}" aria-label="${h(t('Selected patient'))}"><div class="header-patient-line"><button class="patient-name" data-action="patient-details" title="${h(t('Patient details'))}">${h(patient.name)}</button>${favouriteButton('patient', patient.id, patient.name)}<span class="header-patient-meta">${ageSexCode(patient)}</span><span class="header-patient-location">${h(locationText(patient))}</span>${patientHeader.primary}</div><div class="header-patient-context">${renderHeaderVitals(record(), patientContextOptions)}${renderHeaderMeasurements(record(), patientContextOptions)}${patientHeader.secondary}${namesakeBadge(patient)}<div class="header-patient-spill"></div></div></section>` : pageTitle ? `<h1 class="page-title">${pageTitle}</h1>` : `<span class="eyebrow">${h(state.role === 'clinician' ? t('Clinician workspace') : moduleName())}</span>`}</div><div class="header-actions row">${demoClockHeader(state.clock)}${patientVisible ? messageColleagueAction() : ''}${patientHeader?.newWindow || ''}
        <button class="user-menu" data-action="profile" title="${h(t('Profile and settings'))}" aria-label="${h(t('Profile and settings') + ': ' + (state.currentUser?.name || t('Connecting\u2026')))}">${avatar(state.currentUser)}<span>${h(state.currentUser?.name || t('Connecting\u2026'))}</span></button>
        <button type="button" class="header-sign-out" data-action="sign-out" aria-label="${h(t('Sign out'))}" title="${h(t('Sign out'))}">${icon('signOut')}</button>
      </div></div>


      ${patientVisible ? careNavigation() + '</div>' : ''}
      ${patientVisible ? mobilisationCaution(criticalBanner(labContext()) + deteriorationBanner(record())) + overdueObservationsBanner(record()) + dueTasksBanner() : ''}
      ${patientVisible && state.careView !== 'exchange' ? outsideNotice(record(), api, root) : ''}
      ${majorIncidentBanner(state.majorIncident, stamp)}${!patientVisible && state.module === 'care' && ['patients', 'tasks', 'worklist'].includes(state.careView) ? '' : urgentWorkBanner()}
      <div role="status" data-reminder-alert data-count="${dueCount()}">${reminderAlert()}</div>
      ${feedbackHtml()}
      <div id="workspace">${workspace}</div>
    </main></div>`;
  for (const tile of root.querySelectorAll('.floor-plan [data-left]')) {
    for (const key of ['left', 'top', 'width', 'height']) {
      const value = Number(tile.dataset[key]);
      if (Number.isFinite(value)) tile.style[key] = value + '%';
    }
  }
  renderDocumentList();
  stayObserver.disconnect();
  upgradeSearchSelects(root);
  stopHeaderLayout = fitPatientHeader(root.querySelector('.header-patient'));
  syncHistory();
  const view = state.module === 'care' ? state.careView : state.module;
  const detail = view === 'lab' ? [state.group, state.range, state.labAbnormal && 'abnormal', state.compare && 'comparison'].filter(Boolean).join(' ')
    : view === 'documentation' ? activeDocumentKind() : view === 'medications' ? activeMedicationView()
    : view === 'admin' ? admin.view : view === 'specialties' ? state.specialtyGroup : '';
  const label = root.querySelector(patientVisible ? '.care-nav [aria-current]' : '.workarea-nav [aria-current] .sidebar-text')?.textContent;
  chat.sync({ view: [view, detail].filter(Boolean).join(' '), label: label || (view === 'changes' ? t('Changes since yesterday') : t('EHIS')), record: patientVisible ? record() : null });
  if (focusSelector) {
    const matches = root.querySelectorAll(focusSelector);
    if (matches.length === 1) {
      if (active.matches('[role="combobox"][aria-expanded="false"]')) restorePickerFocus(matches[0]);
      else matches[0].focus({ preventScroll: true });
    }
  }
  const remainingWork = root.querySelector('.clinical-worklist > details');
  if (remainingWork && worklistExpanded) remainingWork.open = true;
  const queue = root.querySelector('.bed-queue details');
  if (queue && expandedQueue === queue.dataset.queueWard) queue.open = true;
  if (teamsExpanded) root.querySelector('.care-team-settings')?.setAttribute('open', '');
  if (state.careView === 'flowsheet') syncFlowsheetHeaders();
  for (const element of root.querySelectorAll('[data-keep-scroll]')) {
    const position = keptScroll.get(element.dataset.keepScroll);
    if (position) [element.scrollLeft, element.scrollTop] = position;
  }
  // A tab row that has to scroll (a phone) keeps the open tab in view.
  for (const tab of root.querySelectorAll('.view-tabs > [aria-pressed="true"]')) {
    const bar = tab.parentElement;
    if (bar.scrollWidth > bar.clientWidth) bar.scrollLeft = tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2;
  }
  const nav = root.querySelector('.care-nav-views');
  if (nav) {
    const active = nav.querySelector('[aria-current="page"]');
    if (active) {
      const bounds = nav.getBoundingClientRect(), selected = active.getBoundingClientRect();
      const leftEdge = bounds.left + 4;
      if (selected.right > bounds.right) nav.scrollLeft += selected.right - bounds.right + 8;
      else if (selected.left < leftEdge) nav.scrollLeft -= leftEdge - selected.left;
    }
  }
}

function allergyCountText(patient) {
  const entries = allergyEntries(patient), severe = entries.filter(isSevereAllergy).length;
  return entries.length ? t('{count} recorded', { count: entries.length }) + (severe ? ' · ' + t('{count} severe', { count: severe }) : '') : t(emptyAllergyLabel(patient));
}
// Which results of the latest three sampling days are abnormal and where they are heading, as one flowing block.
// A column of numbers would have to be interpreted, so improving results stay grey and normal ones are only counted; trends open on click.
function chartResults() {
  const current = record(), now = model.getDemoNow(), rowOf = id => state.labById.get(id);
  const { labs, ecg } = reviewSummary(current, now, state.encounterId, rowOf);
  if (!labs.length && !ecg) return '';
  const day = value => date(value, value.slice(0, 4) === now.slice(0, 4) ? undefined : { year: 'numeric' });
  const value = item => (item.censored || '') + resultNumber(item.value, item.decimals, num);
  const newest = labs.map(item => item.latest.time).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const older = item => day(item.latest.time) !== day(newest), critical = item => labCellMark(item.testId, item.latest).css;
  const button = item => {
    const { testId, latest, previous, trend } = item, test = model.tests[testId], flag = t(flagOf(latest) === 'high' ? 'High' : 'Low');
    const label = [recordText(test.label), `${value(latest)} ${test.unit}`.trim(), critical(item) && t('Critical'), flag, stamp(latest.time), previous && `${t('Previous: {value}', { value: value(previous) })} (${stamp(previous.time)})`, t('Show laboratory trends')].filter(Boolean).join(' · ');
    // An improving value may still be far from normal, so it is shown too.
    const shown = trend === 'improving' && !critical(item) ? ` ${h(value(latest))}` : ` <strong>${h(value(latest))}</strong>${trend === 'abnormal' ? ` <small>${h(flag.toLocaleLowerCase())}</small>` : ` <i aria-hidden="true">${latest.value > previous.value ? '↗' : '↘'}</i>`}`;
    return `<button class="chart-key-result${critical(item)}" data-key-result="${h(latest.id)}" aria-haspopup="dialog" title="${h(label)}" aria-label="${h(label)}">${r(test.shortLabel)}${shown}</button>`;
  };
  const group = (trend, title) => {
    const items = labs.filter(item => item.trend === trend).toSorted((a, b) => model.tallinnDate(b.latest.time).localeCompare(model.tallinnDate(a.latest.time)) || Number(Boolean(critical(b))) - Number(Boolean(critical(a))));
    // Results older than the newest sampling day say which day they are from.
    // A group name and a date stay on the line of the result they introduce.
    const shown = (item, index) => {
      const dated = older(item) && (!index || day(items[index - 1].latest.time) !== day(item.latest.time));
      const lead = (index ? '' : `<b>${h(t(title))}</b>`) + (dated ? `<span class="muted">${index ? `${day(item.latest.time)}:` : ` (${day(item.latest.time)}):`}</span>` : '');
      return lead ? `<span class="chart-result-lead">${lead}${button(item)}</span>` : button(item);
    };
    return items.length ? `<span class="${trend}">${items.map(shown).join('')}</span>` : '';
  };
  const unknown = labs.filter(item => item.trend === 'unknown');
  const normal = labs.filter(item => item.trend === 'normal');
  const normalText = t('Normal results') + ': ' + normal.map(item => `${recordText(model.tests[item.testId].shortLabel)} ${value(item.latest)}${older(item) ? ` (${day(item.latest.time)})` : ''}`).join(', ');
  const results = group('worsening', 'Worsening') + group('abnormal', 'Other abnormal') + group('improving', 'Improving')
      + (unknown.length ? `<button class="chart-key-normal" data-care="lab">${h(t('Reference interval unavailable'))} ${unknown.length}</button>` : '')
      + (normal.length ? `<span class="normal"><button class="chart-key-normal" data-care="lab" title="${h(normalText)}" aria-label="${h(normalText)}"><b>${h(t('Normal results'))}</b> ${normal.length}</button></span>` : '')
      + (ecg ? `<span class="chart-key-ecg"><b>${h(t('12-lead ECG'))}</b><button class="source-link" data-care-event="${h(ecg.id)}">${r(ecg.detail)}</button><span class="muted">${stamp(ecg.doneAt || ecg.time)}</span></span>` : '');
  return `<section class="panel chart-results" aria-label="${h(t('Key results'))}">${labs.length ? `<h2>${h(t('Lab results'))}</h2><span class="chart-results-all"><span class="muted">${stamp(newest)}</span><button class="source-link" data-care="lab">${h(t('All results'))}</button></span>` : ''}${results}</section>`;
}

// What became of a home medicine during the selected stay.
function homeMedicineState(item, hospital, inpatient) {
  const medication = hospital.find(med => model.isCurrentMedication(med) && (item.drugId ? med.drugId === item.drugId : med.name.toLowerCase() === item.name.toLowerCase()) && model.sameRoute(item, med));
  const changed = Boolean(medication) && (medication.dose !== item.dose || medication.frequency !== item.frequency), stopped = model.hospitalStop(record(), item);
  // A different hospital dose or frequency is named, so the home list never reads "continued" after a change.
  const [css, label] = item.status !== 'Taking' ? ['neutral', 'Stopped'] : model.homeCourseEnded(item) ? ['neutral', 'Course ended'] : item.hold ? ['amber', 'Withheld in hospital'] : model.homePending(item) ? ['amber', 'Not yet started'] : !inpatient ? ['teal', 'Taking']
    : changed ? ['amber', t('Changed in hospital: {dose}', { dose: `${recordText(medication.dose)}${medication.frequency !== item.frequency ? ' ' + medicationFrequency(medication).toLowerCase() : ''}` })]
    : medication ? (medication.status === 'Paused' ? ['amber', 'Withheld in hospital'] : ['teal', 'Continued in hospital']) : stopped ? ['amber', 'Stopped in hospital'] : Date.parse(item.confirmed?.at) >= Date.parse(record().encounters.find(stay => stay.id === state.encounterId)?.start) ? ['neutral', 'Kept: not prescribed in hospital'] : ['amber', 'Not prescribed in hospital'];
  return { css, label, medication, changed, stopped };
}
// SIM13 2N1: an ended order whose infusion still runs stays with the current ones until the nurse stops the pump.
const liveMedicine = item => model.isCurrentMedication(item) || Boolean(item.infusion && item.status !== 'Replaced' && model.infusionState(record(), item).running);
// Hospital and home doses side by side. A home medicine without a hospital order says why.
function chartMedicines() {
  const current = record(), encounter = current.encounters.find(item => item.id === state.encounterId);
  const hospital = medicationChart.orderMedications(encounterRows(current.medications, state.encounterId).filter(liveMedicine));
  const inpatient = encounter?.status === 'Active' && ['Inpatient', 'Emergency'].includes(encounter.type), both = inpatient || hospital.length > 0;
  const home = (current.homeMedications || []).filter(item => item.status === 'Taking' && !model.homeCourseEnded(item)).toSorted((a, b) => medicationChart.homeOrder(a) - medicationChart.homeOrder(b))
    .map(item => ({ item, ...homeMedicineState(item, hospital, inpatient) }));
  // The house marks a home medicine. Its home dose is written out only where the hospital dose differs.
  const homeCell = ({ item, medication, changed }) => {
    const starts = !item.hold && model.homePending(item) ? t('from {date}', { date: model.homeStartText(item, date(item.from + 'T12:00Z', { year: 'numeric' })) }) : '';
    const dose = [item.dose, item.frequency].filter(Boolean).map(recordText).join(' · '), label = h([recordText(item.name), t('At home'), dose, starts].filter(Boolean).join(' · '));
    return `<button class="source-link chart-home-medicine" data-home-med="${h(item.id)}" aria-label="${label}" title="${label}">${both ? icon('home') : ''}${h([medication && !changed ? '' : dose, starts].filter(Boolean).join(' · '))}</button>${item.givenElsewhere ? ` <small>${h(t('Given by a care provider, not at home'))}</small>` : ''}`;
  };
  const row = (name, content, badge = '') => `<li><strong class="chart-medicine-name">${r(name)}</strong> ${content} ${badge}</li>`;
  // Two one-time orders of the same dose read alike: their time and repeats left tell them apart.
  const onceDetail = item => { if (item.frequency !== 'Once') return ''; const repeat = model.repeatDue(record(), item); return ' · ' + time(item.start) + (repeat ? ' · ' + h(t('Repeat dose ({count} left)', { count: repeat.left })) : ''); };
  // A home medicine not given in hospital says so right after its name, which is not bold like the current ones.
  const absentRow = entry => `<li>${r(entry.item.name)} · <span class="chart-medicine-stop">${absent(entry)}</span> · ${homeCell(entry)}</li>`;
  const absent = ({ item, label, stopped }) => item.hold ? h(`${t('Withheld in hospital')}: ${item.hold.reason}`)
    : stopped ? h(`${t('Stopped')} ${date(stopped.end)}`) + (stopped.stopReason ? ': ' + entryText(stopped, stopped.stopReason) : '') : inpatient ? h(t(label)) : '–';
  const rows = [
    ...hospital.map(item => {
      const dose = item.infusion ? h(rateText(item, item.infusion.rate)) : r(item.dose || ''), status = effectiveStatus(item);
      const note = status === 'Scheduled' ? `<small>${h(t('Starts {time}', { time: stamp(item.start) }))}</small>` : status === 'Paused' ? `<span class="badge amber">${h(pauseLabel(item))}</span>` : chartMedicineState(item);
      return row(item.name, `<button class="source-link chart-medication" data-med="${h(item.id)}"><strong>${dose}</strong>${[item.route === 'Oral' ? 'p.o.' : item.route].filter(Boolean).map(value => ' · ' + r(value)).join('')}${item.frequency ? ' · ' + h(medicationFrequency(item)) : ''}${onceDetail(item)}</button> ${home.filter(entry => entry.medication === item).map(homeCell).join(' ')}`, note);
    }),
    ...home.filter(entry => !entry.medication).map(entry => both ? absentRow(entry) : row(entry.item.name, homeCell(entry))),
  ];
  const addHome = homeRecorder() ? addButton('Add home medicine', 'data-action="new-home-med"') : '';
  if (!rows.length && !addHome) return '';
  return `<section class="panel chart-card">${sectionHeader(both ? 'Medications' : 'Home medicines', addHome)}${rows.length ? `<ul class="chart-medicines">${rows.join('')}</ul>` : `<p class="empty">${h(t('No active medicines.'))}</p>`}</section>`;
}

// Work not finished on this chart: own tasks and consultations, open orders and procedures, and what is booked next.
const openEventStatuses = ['Ordered', 'Result pending', 'In progress'];
const pendingEvent = event => openEventStatuses.includes(event.status) && !event.noteId && !event.transitionId && !['encounter', 'medication'].includes(event.type);
function chartPending(events) {
  const work = clinicalWorkItems(clinicalWorkContext()).filter(item => item.patientId === state.patientId && ['task', 'referral'].includes(item.kind));
  // A planned or due time stands alone and turns red once it has passed. Other times say what they are.
  const rows = [
    ...work.map(item => ({ time: item.dueAt || item.startedAt, label: item.dueAt ? '' : item.kind === 'task' ? 'entered {time}' : 'sent {time}', overdue: Boolean(item.dueAt) && Date.parse(item.dueAt) < nowMs(), html: `<button class="source-link" data-clinical-work="${h(item.id)}">${r(item.label)}</button> <span class="muted">${h(t(item.kind === 'task' ? 'my task' : item.status))}</span>` })),
    // SIM17: a consultation that is already my work item is not listed again as its referral event.
    ...events.filter(event => pendingEvent(event) && !(event.referralId && work.some(row => row.action.sourceId === event.referralId))).map(event => {
      const when = pendingTime(event, nowMs()), status = event.workflowStatus || event.status;
      return { ...when, html: `<button class="source-link" data-care-event="${h(event.id)}">${r(event.label)}</button>${when.label === 'ordered {time}' && status === 'Ordered' ? '' : ` <span class="muted">${r(status)}</span>`}` };
    }),
  ].toSorted((a, b) => Number(b.overdue) - Number(a.overdue) || Date.parse(a.time) - Date.parse(b.time));
  const steps = appointmentSteps(record(), state.currentUser);
  // SIM13 5C6: the patient's booked future appointments, so a follow-up booked elsewhere is seen from the chart.
  const booked = bookedFollowUp(record(), (state.outpatient?.appointments || []).filter(item => !steps.some(step => step.id === item.id)).map(item => ({ ...item, doctor: staff.find(person => person.id === item.userId)?.name })));
  // Referrals of other colleagues too, until someone books them.
  for (const item of openReferrals(state.referrals, { patientId: state.patientId })) if (!work.some(row => row.action.sourceId === item.id)) rows.push({ time: item.createdAt, label: 'sent {time}', html: `<button class="source-link" data-referral="${h(item.id)}">${r(referralLabel(item))}</button> <span class="muted">${r(item.status)}</span>` });
  const session = dialysisSessionDue(), when = value => value.length === 10 ? date(value) : stamp(value);
  if (!rows.length && !steps.length && !booked.length && !session) return '';
  return `<section class="panel chart-card chart-pending">${sectionHeader('Pending and to do')}${session}<ul>${steps.map(step => `<li><span>${step.html}</span><time datetime="${h(step.time)}">${stamp(step.time)}</time></li>`).join('')}${rows.map(row => `<li><span>${row.html}</span>${row.time ? `<time datetime="${h(row.time)}" ${row.overdue ? 'class="overdue"' : ''}>${row.overdue ? `${h(t('Overdue'))} · ` : ''}${h(row.label ? t(row.label, { time: when(row.time) }) : when(row.time))}</time>` : ''}</li>`).join('')}${booked.map(line => `<li><span>${h(t('Booked'))}: ${h(line)}</span></li>`).join('')}</ul></section>`;
}

function overviewBlock(events) {
  const current = record();
  const blood = encounterRows(current.bloodOrders || [], state.encounterId).filter(order => !['Completed', 'Cancelled'].includes(order.status));
  // A site may turn off the allergy badge. Keep a direct warning in that case only.
  const allergyFallback = state.patientCase?.overview?.icons?.includes('allergy') === false && allergyEntries(current.patient).length
    ? `<button class="chart-allergy-warning" data-action="manage-allergies">${icon('warning')}${h(t('Allergies'))} · ${h(allergyCountText(current.patient))}</button>` : '';
  // A visit booked without a reason repeats its type there, which says nothing new.
  const encounter = current.encounters.find(item => item.id === state.encounterId);
  const reason = encounter?.reason && !visitTypes.includes(encounter.reason) ? `<p class="chart-reason"><span class="muted">${h(t(encounter.type === 'Inpatient' ? 'Reason for admission' : 'Reason for visit'))}:</span> ${entryText(encounter, encounter.reason)}</p>` : '';
  const history = chartDisclosure('illness-history', 'History of present illness', backgroundSummary(current, stamp, state.encounterId))
    + chartDisclosure('family-social', 'Family and social history', backgroundSummary(current, stamp));
  // Keep open blood orders and running transfusions beside the medicines.
  const transfusions = blood.length ? `<section class="panel chart-card">${sectionHeader('Blood products')}${blood.map(order => `<p class="small"><button class="source-link" data-mc-blood="${h(order.id)}">${h(t(order.product))} × ${order.units}</button> · ${h(t(order.status))}${order.unitsIssued.filter(unit => ['Issued', 'Transfusing'].includes(unit.status)).map(unit => ` · ${h(unit.number)} ${h(t(unit.status))}`).join('')}</p>`).join('')}</section>` : '';
  return `<div class="chart-summary summary-panel">${allergyFallback}<section class="panel chart-card chart-diagnoses">${reason}${diagnosesBlock()}${history}</section>${chartPending(events)}${chartMedicines()}${transfusions}</div>`;
}
// In a chart the patient tabs name the view; elsewhere the title goes to the top bar (pageHeading).
function heading(title, subtitle, controls = '', tabs = '') {
  const view = state.module === 'care' && navigationFor(state.currentUser, state.role).find(view => view.id === state.careView);
  if (patientHeaderShown()) return `<h1 class="sr-only">${r(view?.label || title)}</h1>${tabs ? `<div class="workspace-heading">${tabs}${controls ? `<div class="row wrap workspace-heading-actions">${controls}</div>` : ''}</div>` : controls ? `<div class="workspace-actions">${controls}</div>` : ''}`;
  return pageHeading(r(view?.label || title), tabs, controls);
}
// A section response replaces only the selected chart. Reject late replies
// after navigation, session changes, access revalidation or a newer save.
const historyParts = ['notes', 'labs', 'imaging', 'visits'];
let historyLoad;
function cancelHistory() {
  historyLoad?.controller.abort();
  historyLoad = null;
}
function expandHistory(parts = historyParts) {
  const chart = record(), id = state.patientId, revision = privacy.revision;
  if (!chart?.deferredHistory) return Promise.resolve(false);
  const requested = historyParts.filter(key => parts.includes(key) || !chart.deferredHistory[key]).join(',');
  if (historyLoad?.chart === chart && historyLoad.revision === revision && historyLoad.requested === requested) return historyLoad.promise;
  cancelHistory();
  const load = historyLoad = { chart, requested, revision, controller: new AbortController() };
  const relevant = () => historyLoad === load && revision === privacy.revision && !privacy.ending &&
    state.patientId === id && record() === chart && !saving;
  load.promise = api('patients/' + encodeURIComponent(id) + '/chart', undefined, 'GET', { 'X-EHR-Chart-Sections': requested }, 'json', load.controller.signal)
    .then(data => {
      if (!relevant()) return false;
      if (data.patientId !== id || requested.split(',').some(key => data.record?.deferredHistory?.[key])) {
        throw new Error('The server returned an invalid workspace.');
      }
      return applyChart(data);
    }).catch(error => {
      if (relevant()) { load.error = error.message; render(); }
      return false;
    }).finally(() => { if (historyLoad === load && !load.error) historyLoad = null; });
  return load.promise;
}
function missingHistory(chart = record()) {
  const history = chart?.deferredHistory;
  if (!history || !patientHeaderShown()) return [];
  let needs;
  if (state.module === 'lab') needs = ['labs', 'visits'];
  else if (state.module === 'imaging') needs = ['imaging', 'visits'];
  else if (['flowsheet', 'medications'].includes(state.careView)) needs = ['labs', 'visits'];
  else if (state.careView === 'nursing-care') {
    // Monitoring and handover use lab trends. Neither needs historical reports.
    const tab = state.nursingUi?.tab || 'plan';
    needs = tab === 'devices' ? ['visits'] : tab === 'fluids' ? ['labs', 'visits'] : ['notes', 'labs', 'visits'];
  }
  else if (state.careView === 'documentation') needs = history.addenda || state.encounterId !== 'all' ||
    activeDocumentKind() !== 'all' || state.documentSearch.trim() ? ['notes', 'visits'] : ['visits'];
  else if (state.careView === 'chart') needs = state.eventFilter !== 'all' ? historyParts : [];
  else needs = historyParts;
  return needs.filter(key => history[key]);
}

// Keep the current view mounted while a background update fills in any
// history it needs. A summary-only render would collapse the page to a
// loading message and the browser would clamp its scroll position to zero.
async function refreshWorkspace(data, current) {
  const revision = privacy.revision, id = chartPatientId();
  const incoming = data.records.find(item => item.patient.id === id);
  const ready = () => current() && !saving && !privacy.ending && privacy.revision === revision && id === chartPatientId();
  if (!ready() || (historyLoad && !historyLoad.error) || documentPage?.pending) return;
  // Keep the full timeline available once the reader has loaded it.
  const fullTimeline = state.module === 'care' && state.careView === 'chart' &&
    incoming?.deferredHistory && !record()?.deferredHistory;
  const parts = fullTimeline ? historyParts : missingHistory(incoming);
  let expanded;
  if (incoming && !incoming.restricted && parts.length) {
    const sections = historyParts.filter(key => parts.includes(key) || !incoming.deferredHistory[key]);
    expanded = await api('patients/' + encodeURIComponent(id) + '/chart', undefined, 'GET', { 'X-EHR-Chart-Sections': sections.join(',') });
    if (!ready() || expanded.patientId !== id || expanded.record?.patient.id !== id ||
        sections.some(key => expanded.record.deferredHistory?.[key])) return;
  }
  const chart = expanded?.record || incoming;
  let page;
  if (chart && !chart.restricted && root.querySelector('#document-list') && pagedDocuments(chart, state.documentSearch.trim())) {
    const count = documentPage?.rows.size ?? 0;
    page = newDocumentPage(chart);
    do {
      if (!await readDocumentPage(page, ready)) return;
      if (!ready() || documentPage?.pending || (documentPage?.rows.size ?? 0) !== count) return;
    } while (page.before != null && page.rows.size < count);
  }
  const restore = readingPosition();
  applyWorkspace(data);
  if (expanded && state.patientId === id && !record()?.restricted) applyChart(expanded, true);
  if (page && page.chart === record()) {
    documentPage = page;
    privacy.chartChanged(false);
  }
  render();
  restore();
}

// A background redraw replaces the patient header. Reopen the panel the reader was looking at.
function openHeaderPanel() {
  const id = root.querySelector('.pc-popover:popover-open')?.id;
  return () => { if (id) root.querySelector('#' + CSS.escape(id))?.showPopover(); };
}
// Only background refreshes restore the old position. Explicit navigation
// and opening another patient keep their usual focus and scroll behaviour.
function readingPosition() {
  const view = JSON.stringify(historyKey()), x = window.scrollX, y = window.scrollY;
  const positions = [], reopen = openHeaderPanel();
  for (const node of root.querySelectorAll('*')) {
    // Chart cards already remember their open state by record ID. Their
    // order can change when a medicine is started or stopped.
    const open = node.matches('details[open]:not([data-chart-detail])');
    if (!open && !node.scrollLeft && !node.scrollTop) continue;
    const selector = node.id ? '#' + CSS.escape(node.id) : node.localName + [...node.classList].map(name => '.' + CSS.escape(name)).join('');
    const index = [...root.querySelectorAll(selector)].indexOf(node);
    positions.push({ selector, index, open, left: node.scrollLeft, top: node.scrollTop });
  }
  return () => {
    if (view !== JSON.stringify(historyKey())) return;
    for (const { selector, index, open, left, top } of positions) {
      const target = root.querySelectorAll(selector)[index];
      if (!target) continue;
      if (open) target.open = true;
      if (left || top) target.scrollTo({ left, top, behavior: 'instant' });
    }
    reopen();
    window.scrollTo({ left: x, top: y, behavior: 'instant' });
  };
}
function historyStatus() {
  const error = historyLoad?.chart === record() && historyLoad.error;
  return error ? `<div role="alert">${h(t(error))} <button type="button" class="text-button" data-action="load-history">${h(t('Try again'))}</button></div>`
    : `<p class="panel-body" role="status" data-history-loading>${h(t('Loading history\u2026'))}</p>`;
}
// A tab switch invalidates pending reads. Only retry a view still waiting
// for data, never the action that prompted a read or a completed view.
function resumeHistory() {
  if (saving || privacy.ending || privacy.locked() || document.hidden || !root.querySelector('[data-history-loading]')) return;
  if (historyLoad?.chart === record() && historyLoad.revision === privacy.revision) return;
  render();
}
function renderWorkspace() {
  const missing = missingHistory();
  if (missing.length) {
    if (!saving && (historyLoad?.chart !== record() || !historyLoad.error)) {
      const request = expandHistory(missing);
      // Re-rendering a loading view must not register another full-page redraw.
      if (!historyLoad.renderPending) {
        historyLoad.renderPending = true;
        request.then(loaded => { if (loaded) { const reopen = openHeaderPanel(); render(); reopen(); } });
      }
    }
    if (state.module === 'care' && state.careView === 'nursing-care') return heading(nursingCareLabel()) + renderNursingCare(historyStatus());
    return historyStatus();
  }
  // The new view already has its inputs. A late read from the previous
  // view must not replace the chart and rebuild the user's current screen.
  if (historyLoad && !historyLoad.error) cancelHistory();
  if (state.module === 'admin') return administration();
  if (isOpsModule(state.module)) return renderOps();
  if ((state.role === 'radiology' && state.careView === 'schedule') || state.careView === 'study-scheduling') return renderStudyScheduling();
  if (state.role !== 'clinician' && state.careView === 'ward') return ward();
  if (state.role !== 'clinician') return renderStaffWorkspace({ role: state.role, labView: state.role === 'laboratory' ? renderLabExtras() : null, labRoute: state.staffLabRoute, records, orders: state.orders, staffUpdates: state.staffUpdates, labResults: state.labResults, infections: state.infectionOncology?.rows, notices: state.teamwork?.notices, h, icon, stamp, actions: externalResultButton(state) + worklistActions() }) + (state.role === 'radiology' ? interventionalCases() : '');
  if (state.module === 'imaging') return radiology();
  if (state.module === 'lab') return laboratory();
  if (state.careView === 'patients') return myPatients();
  if (state.careView === 'consultants') return renderConsultants();
  if (state.careView === 'teamwork') return renderTeamwork();
  if (state.careView === 'ward' && state.wardId === 'ed') return emergencyWorkspace();
  if (state.careView === 'ward') return ward();
  if (['tasks', 'worklist'].includes(state.careView)) {
    if (workingRoleFor(state.currentUser) !== 'nurse') return workTasks();
    // SIM14 3K11: a nurse without assigned patients starts on her own unit's tasks, not on every inpatient;
    // SIM16: a specialist (consult) nurse without assigned patients starts on her own tasks and consultations.
    if (!state.taskScope && records.length && (state.currentUser.specialty || state.currentUser.wardId) && !patientIdsOf(state.currentUser.id, careContext()).length) setTaskScope(state.currentUser.specialty ? 'mine' : 'ward');
    const scope = state.taskScope || (patientIdsOf(state.currentUser.id, careContext()).length ? 'mine' : 'all');
    const tasks = scopedTasks().filter(task => !task.routedConsultation);
    return heading('Tasks', '', observationRoundButton() + handoverButton(), taskScopeControls(scope, true))
      + consultationPanel(referralContext(), records)
      + (tasks.length || state.taskScope ? assignedTasksPanel(tasks) : '')
      + renderClinicalWorklist(clinicalWorkContext()) + (scope === 'assigned' ? '' : nursingTasks())
      + prescriptionNoticesBlock() + ordersTaskBlock() + preventionTasks();
  }
  if (state.careView === 'schedule') {
    const modes = viewTabs('schedule-mode', [['appointments', 'Appointments', 'calendar'], ['studies', 'Procedures', 'imaging'], ['resources', 'Resource use', 'chart']], state.scheduleMode || 'appointments', 'Schedule view');
    const studies = state.scheduleMode === 'studies';
    return heading('Appointment times', '', '', modes)
      + (studies ? renderStudyScheduling() : renderSchedule());
  }
  if (state.careView === 'theatre') return heading('Operating rooms', '', theatreActions(), theatreTabs()) + renderTheatre();
  if (state.careView === 'infection') return heading('Infection control', '', infectionActions(), infectionTabs()) + renderInfection();
  if (state.careView === 'oncology') return heading('Oncology', '', '', oncologyTabs()) + renderOncology();
  if (state.careView === 'medicines') return medicationChart.medicinesWorkspace();
  if (record()?.restricted && ['medications', 'documentation', 'icu'].includes(state.careView)) return restrictedNotice(person());
  if (state.careView === 'icu') return heading('Intensive care monitoring') + renderIcu();
  if (state.careView === 'medications') {
    const view = activeMedicationView();
    const controls = `<div class="segmented" aria-label="${h(t('Medication view'))}">${[['list', 'List'], ['day', 'Day'], ['week', 'Week']].map(([id, label]) => `<button data-med-view="${id}" aria-pressed="${view === id}">${h(t(label))}</button>`).join('')}</div><div class="row wrap medication-actions">${medicationImportButton('hospital')}${medicationChart.authorizationButton()}${medicationChart.verbalOrderButton()}${prescriber() ? addButton('New prescription', 'data-action="new-prescription"') : ''}</div>`;
    return heading('Medications') + `<div class="stack medication-workspace">${medicationChart.authorizationList()}${changeNotices()}${view === 'list' ? medications(controls) : medicationSchedule(view, controls) + medicationChart.medicationPanels(true)}${guidelineLinks()}</div>`;
  }
  if (state.careView === 'exchange') return renderExchange();
  if (state.careView === 'documentation') return documentation();
  if (state.careView === 'flowsheet') return renderFlowsheet();
  if (state.careView === 'nursing-care') return heading(nursingCareLabel()) + renderNursingCare();
  if (state.careView === 'specialties') return record().restricted ? restrictedNotice(person()) : `<div class="stack">${renderSpecialtyCare()}${chartForms()}</div>`;
  if (state.careView === 'changes') return changes();
  if (record().restricted) return restrictedNotice(person());
  const profileControl = person().location.setting === 'Inpatient' && person().location.ward === 'ICU' && person().careProfile !== 'Intensive care' && canDocumentTheatre(state.currentUser)
    ? `<button class="secondary-button" data-edit-detail="careProfile">${h(t('Care profile'))}: ${h(t(person().careProfile || 'General care'))}${icon('edit')}</button>` : '';
  const history = historyLoad?.chart === record() && historyLoad.error ? historyStatus() : record().deferredHistory ? `<div class="row wrap small chart-more-history" role="status">${h(t('Recent entries shown'))}
    <button class="text-button" type="button" data-action="load-history">${h(t('Load full history'))}</button></div>` : '';
  return heading('Patient chart', '', profileControl) + patientChart(history);
}

function careEvents() {
  const current = record(), orders = selectedOrders();
  const staff = ['laboratory', 'radiology'].flatMap(role => getStaffItems({ role, records: [current], orders, staffUpdates: state.staffUpdates }));
  return chronologyEvents(current, model.getCareEvents(current, orders, state.eventUpdates).map(event => {
    const item = staff.find(item => item.patientId === state.patientId && ((event.orderId && item.orderId === event.orderId) || item.sourceEventId === event.id));
    return workflowEvent(event, item);
  }), state.labResults);
}
const readableDocumentTypes = () => documentationTypes.filter(type => documentAccessLevel(state.currentUser, type.id) !== 'none');
const writableDocumentTypes = () => writableTypes(state.currentUser);
const newEntryButton = () => writableDocumentTypes().length ? addButton('New entry', 'data-action="new-document"') : '';
function visitHistoryAction(visit) {
  if (!visit || ['Scheduled', 'Cancelled'].includes(visit.status) || !writableDocumentTypes().some(type => type.id === 'medical-history')) return '';
  const existing = historyForVisit(record(), visit);
  const department = visitDepartment(visit)?.label || historySettings[historySettingFor(visit)].label;
  const action = !existing ? addButton('Add medical history', 'data-new-note="medical-history"')
    : existing.status === 'Draft' && existing.canEdit
      ? `<button class="secondary-button record-action" data-edit-note="${h(existing.id)}">${icon('edit')}${h(t('Continue medical history'))}</button>`
      : `<button class="source-link" data-note="${h(existing.id)}">${h(t('Medical history'))} · ${h(t(existing.status || 'Signed'))}</button>`;
  return `<div class="visit-anamnesis" title="${r(department)}">${action}</div>`;
}
const readableNotes = () => record().notes.filter(note => documentAccessLevel(state.currentUser, documentationType(note.kind).id) !== 'none');
// The type a user last chose in the composer, per patient and visit, for this browser session.
const lastNoteKind = new Map();
const noteKindKey = encounterId => [state.currentUser?.id, state.patientId, encounterId].join('|');
// A visit with no entries yet starts with its own form (admission, outpatient, emergency note), else the role's anamnesis.
function firstNoteKind(encounterId, types) {
  if (record().notes.some(note => note.encounterId === encounterId)) return null;
  const encounter = record().encounters.find(item => item.id === encounterId);
  // SIM13 0E9: an emergency visit starts with the visit note or the role's usual entry; the nursing history belongs to the ward admission.
  return [caseForm(encounter?.type)?.id, encounter?.type !== 'Emergency' && defaultDocumentationType(workingRoleFor(state.currentUser), true, state.currentUser?.specialty)].find(id => types.some(type => type.id === id)) || null;
}
const activeDocumentKind = () => {
  // All types by default, so a role's own type never hides other entries; the composer still starts with the role's type.
  const kind = state.documentKind ?? 'all';
  return kind === 'all' || readableDocumentTypes().some(type => type.id === kind) ? kind : 'all';
};
const activeMedicationView = () => state.medView || (workingRoleFor(state.currentUser) === 'nurse' ? 'day' : medicationChart.chartSettings().view);
const documentBody = note => note.version ? note.body : recordText(note.body);
const noteBodyHtml = note => note.status === 'Voided'
  ? `<p class="muted">${h(t(note.movedOut ? 'Entered in error: moved to the correct patient. Reason: {reason}' : note.voidReason ? 'Entered in error: {reason}. The text is kept in the revision history.' : 'Entered in error. The text is kept in the revision history.', { reason: note.moveReason || note.voidReason }))}</p>`
  : noteNarrative(note);
const documentTypeLabel = note => note.kind === 'medical-history' ? historyTitle(note.historySetting, note.historyDepartment) : !note.version && documentationType(note.kind).id === 'clinical' ? 'Clinical note' : documentationType(note.kind).label;
const noteStatusBadge = note => note.status === 'Signed' && note.signedBy ? `<span class="badge teal">${h(t('Signed'))}</span>` : ['Draft', 'Awaiting signature'].includes(note.status) ? `<span class="badge amber">${h(t(note.status))}</span>` : '';
// A note's clinical time: the event time the author chose, else when it was recorded.
const noteTime = note => note.eventTime || note.time;
const noteSignatureInfo = note => note.signedBy ? `<span class="note-signature">${h(t('Signed by {name} · {time}', { name: note.signedBy, time: stamp(note.signedAt) }))}</span>` : '';
function documentation() {
  const kind = activeDocumentKind();
  if (!readableDocumentTypes().length) return heading('Documentation') + `<section class="panel"><p class="empty">${h(t('Your roles do not allow access to any clinical note types.'))}</p></section>`;
  const extraFilters = Number(state.encounterId !== 'all') + Number(Boolean(state.documentSearch.trim()));
  return `<div class="documentation-toolbar"><h1 class="sr-only">${h(t('Documentation'))}</h1><button class="document-filter-toggle secondary-button" data-action="document-filters" aria-label="${h(t('Search and filter entries: {type}', { type: t(kind === 'all' ? 'All types' : documentationType(kind).label) }))}" aria-describedby="document-result-count" aria-expanded="${state.documentFiltersOpen}" aria-controls="document-filters">${icon('compare')}<span>${h(t(kind === 'all' ? 'All types' : documentationType(kind).label))}</span>${extraFilters ? `<small>${extraFilters}</small>` : ''}</button><div class="row">${newEntryButton()}</div></div>${dueAssessmentActions(record())}<section class="panel documentation-panel"><div class="document-filters" id="document-filters" ${state.documentFiltersOpen ? '' : 'hidden'}><label class="field document-search">${h(t('Search entries'))}<input type="search" id="document-search" aria-label="${h(t('Search entries'))}" placeholder="${h(t('Text, author, or type\u2026'))}" value="${h(state.documentSearch)}" maxlength="300"/></label><label class="field">${h(t('Document type'))}<span class="select-wrap"><select id="document-kind" aria-label="${h(t('Document type'))}"><option value="all" ${kind === 'all' ? 'selected' : ''}>${h(t('All types'))}</option>${readableDocumentTypes().map(type => `<option value="${type.id}" ${kind === type.id ? 'selected' : ''}>${r(type.label)}</option>`).join('')}</select></span></label><label class="field">${h(t('Encounter'))}<span class="select-wrap"><select data-searchable id="document-encounter" aria-label="${h(t('Encounter'))}"><option value="all" ${state.encounterId === 'all' ? 'selected' : ''}>${h(t('All encounters'))}</option>${record().encounters.map(item => `<option value="${h(item.id)}" ${state.encounterId === item.id ? 'selected' : ''}>${r(item.label)}</option>`).join('')}</select></span></label></div><div class="sr-only" id="document-result-count" role="status"></div><div class="document-list" id="document-list"></div></section>`;
}

const documentPageSize = 25;
let documentPage;
const newDocumentPage = chart => ({ chart, session: privacy.id, byId: new Map(chart.notes.map(note => [note.id, note])), rows: new Map() });
async function readDocumentPage(page, current) {
  const query = new URLSearchParams({ limit: documentPageSize, order: 'event' });
  if (!page.chart.deferredHistory?.notes) query.set('view', 'references');
  if (page.before != null) query.set('before', page.before);
  const data = await api(`patients/${encodeURIComponent(page.chart.patient.id)}/notes?${query}`);
  if (!current() || !privacy.accept(data.session)) return false;
  // Editing and signing must target the same revision as the visible text.
  for (const note of data.notes) {
    const known = page.byId.get(note.id);
    if ((!known && !page.chart.deferredHistory?.notes) || (known && (known.version !== note.version || known.status !== note.status))) {
      invalidateWorkspace();
      throw new Error(t('The chart changed. Refresh the workspace.'));
    }
  }
  for (const note of data.notes) {
    // Only a freshly authorized body may be opened from an older page.
    if (!page.byId.has(note.id)) {
      if (page === documentPage) privacy.chartChanged(false);
      page.byId.set(note.id, note);
      page.chart.notes.push(note);
    }
    page.rows.set(note.id, { ...page.byId.get(note.id), ...note });
  }
  page.before = data.nextBefore;
  return true;
}
async function loadDocuments(page) {
  if (page.pending) return;
  page.pending = true;
  page.error = null;
  const current = () => documentPage === page && privacy.id === page.session &&
    recordsById.get(state.patientId) === page.chart && !privacy.ending;
  try {
    await readDocumentPage(page, current);
  } catch (error) {
    if (!current()) return;
    page.error = error.message;
  } finally {
    page.pending = false;
    if (current()) renderDocumentList();
  }
}
function pagedDocuments(chart, query) {
  // Filters must search the complete authorized history, including linked
  // visits and translated labels. Keep addenda attached to their originals.
  return (chart.deferredHistory?.notes || chart.notes.length > documentPageSize) && !query &&
    activeDocumentKind() === 'all' && state.encounterId === 'all' && !chart.notes.some(note => note.addendumTo);
}
function documentRows(query) {
  const chart = record();
  if (!pagedDocuments(chart, query)) {
    documentPage = null;
    return chart.notes;
  }
  if (documentPage?.chart !== chart || documentPage.session !== privacy.id) {
    documentPage = newDocumentPage(chart);
    loadDocuments(documentPage);
  }
  return [...documentPage.rows.values()];
}
function renderDocumentList() {
  const list = root.querySelector('#document-list');
  if (!list) return;
  const query = state.documentSearch.trim().toLocaleLowerCase(localeTag());
  const notes = encounterRows(documentRows(query), state.encounterId).filter(note => {
    const type = documentationType(note.kind);
    return documentAccessLevel(state.currentUser, type.id) !== 'none' && (activeDocumentKind() === 'all' || type.id === activeDocumentKind())
      && (!query || [note.title, recordText(note.title), note.author, note.status || '', t(note.status || ''), recordText(documentTypeLabel(note)), recordText(type.label), note.status === 'Voided' ? '' : plainText(documentBody(note))].join(' ').toLocaleLowerCase(localeTag()).includes(query));
  }).sort((a, b) => new Date(noteTime(b)) - new Date(noteTime(a)));
  // Addenda follow their note (oldest first) instead of standing alone by date.
  const ids = new Set(notes.map(note => note.id));
  const addenda = Map.groupBy(notes.filter(note => ids.has(note.addendumTo)), note => note.addendumTo);
  const shown = notes.filter(note => !ids.has(note.addendumTo)).flatMap(note => [note, ...(addenda.get(note.id) || []).reverse()]);
  const total = record().deferredHistory?.notes ?? readableNotes().length;
  root.querySelector('#document-result-count').textContent = t('Showing {visible} of {total} entries', { visible: notes.length, total });
  const next = documentPage && (documentPage.pending || documentPage.error || documentPage.before != null)
    ? `<div class="panel-body" role="status">${documentPage.error ? h(t(documentPage.error)) : ''}<button class="text-button" data-action="older-documents" ${documentPage.pending ? 'disabled' : ''}>${h(t(documentPage.error ? 'Try again' : 'Load older entries'))}</button></div>` : '';
  list.innerHTML = shown.map(note => {
    const type = documentationType(note.kind);
    const title = note.version ? documentTypeLabel(note) : note.title;
    // The header opens history and editing; the full text stays outside the button so it can be read and selected.
    return `<article class="document-entry ${note.status === 'Voided' ? 'voided-note' : ''} ${note.addendumTo ? 'addendum-entry' : ''}"><button class="document-row" data-note="${h(note.id)}" aria-label="${h(t('Open entry: {type}, {author}, {date}', { type: `${note.addendumTo ? t('Addendum') + ' · ' : ''}${recordText(documentTypeLabel(note))}${['Draft', 'Awaiting signature'].includes(note.status) ? ': ' + t(note.status) : ''}`, author: note.author, date: stamp(noteTime(note)) }))}"><time datetime="${h(noteTime(note))}"><span>${date(noteTime(note), { year: 'numeric' })}</span><small>${time(noteTime(note))}${note.endTime ? '–' + time(note.endTime) : ''}</small></time><span class="document-summary"><strong>${note.addendumTo ? `<span class="badge neutral">${h(t('Addendum'))}</span> ` : ''}${r(title)}${note.status === 'Voided' ? ` <span class="badge neutral">${r(note.status)}</span>` : ''}</strong>${noteStatusBadge(note)}</span><span class="document-author"><span>${note.version ? h(note.author) : r(note.author)}</span><small>${note.version ? h(t('Revision {number}', { number: note.version })) : r(documentTypeLabel(note))}</small></span></button><div class="document-body">${note.status === 'Awaiting signature' ? `<p class="small muted">${h(t(note.supervised ? 'Needs countersignature by a mentor nurse' : 'Needs countersignature by a supervising doctor'))}</p>` : ''}${noteBodyHtml(note)}</div>${noteActions(note)}</article>`;
  }).join('') + next || (!total ? `<div class="empty document-empty"><p>${h(t('No entries yet.'))}</p>${newEntryButton()}</div>` : '') || `<div class="empty document-empty"><p>${h(t('No entries match these filters.'))}</p><button class="text-button" data-action="clear-document-filters">${h(t('Show all entries'))}</button></div>`;
}

// Observation events carry their values, so the line is formatted in the reader's language; other events keep their detail.
const eventText = event => event.values ? [model.warningText(event.values, recordsById.get(event.patientId)?.patient, event.time), model.vitalSummary(event.values), event.by].filter(Boolean).join(' · ') : event.detail;
const finishedStatuses = ['Done', 'Released', 'Final', 'Completed', 'Signed', 'Recorded', 'Amended'];
const eventTone = status => finishedStatuses.includes(status) ? 'teal' : ['Cancelled', 'Voided'].includes(status) ? 'neutral' : 'amber';
// Released values, abnormal first, as HTML; '' when the event has none.
function eventLabValues(event) {
  const result = state.labById.get(event.chronologyResultId) || resultForEvent(event, state.patientId, state.labResults);
  const released = releasedStatuses.includes(result?.status) ? Object.entries(result.values || {}).filter(([, value]) => Number.isFinite(value)).map(([testId, value]) => ({ testId, value, row: result, censored: result.censored?.[testId], decimals: result.decimals?.[testId], flag: resultFlag(testId, value, result) })) : [];
  const values = (released.length ? released : record().observations.filter(item => event.observationIds?.includes(item.id) && Number.isFinite(item.value)).map(item => ({ ...item, flag: flagOf(item) })))
    .filter(item => model.tests[item.testId]);
  // Words, not arrows: the results strip above uses arrows for the trend, so "18 ↑" beside "18 ↘" would contradict it.
  const shown = entryValues(values);
  const text = item => `${r(model.tests[item.testId].shortLabel)} ${h((item.censored || '') + resultNumber(item.value, item.decimals, num))}`;
  const groups = ['High', 'Low'].map(label => [label, shown.filter(item => item.flag === label.toLowerCase())]).filter(([, items]) => items.length).map(([label, items]) => `<span class="flagged">${h(t(label))}: ${items.map(text).join(', ')}</span>`);
  const normal = shown.filter(item => !item.flag).map(text).join(', ');
  return [...groups, normal].filter(Boolean).join(' · ') + (values.length > shown.length ? ` · +${values.length - shown.length}` : '');
}
// The signed summary or other discharge document behind an event.
const documentOf = event => event.documentId && record().dischargeDocuments?.find(item => item.id === event.documentId);
// What an entry says, as HTML: the note's or document's text, the values or the report's impression.
function eventSummary(event, note) {
  if (documentOf(event)) return h(documentText(documentOf(event)).slice(0, 1500));
  if (note) return note.status === 'Voided' || documentAccessLevel(state.currentUser, note.kind) === 'none' ? '' : h(plainText(documentBody(note)).replace(/\s+/g, ' ').slice(0, 1500));
  if (event.type === 'laboratory') {
    const values = eventLabValues(event);
    if (values) return values;
    const result = state.labById.get(event.chronologyResultId);
    if (result?.custom) return h(result.custom.name);
    const ids = event.testIds?.length ? event.testIds : record().observations.filter(item => event.observationIds?.includes(item.id)).map(item => item.testId);
    const found = [...new Set(ids.length ? ids : Object.keys(result?.values || {}))];
    const tests = event.tests?.length ? event.tests.map(recordText) : [...model.testLabels(found.filter(id => model.tests[id])).map(recordText), ...found.filter(id => !model.tests[id])];
    if (tests.length) return h(tests.join(', '));
  }
  const report = event.reportId && record().imaging.find(item => item.id === event.reportId);
  const finding = report?.impression || (finishedStatuses.includes(event.status) && event.result);
  if (finding) return h(plainText(recordText(finding)));
  const detail = eventText(event) || '';
  return h(event.values || (event.medicationId && event.id.endsWith('-stop')) ? detail : recordText(detail));
}
function eventSourceAction(event, note) {
  if (event.chronologyResultId || event.transitionId) return '';
  if (documentOf(event)) return `<button class="text-button" data-epi-open="${h(event.documentId)}">${h(t('Open document'))}</button>`;
  // Every readable note opens in full (history, addenda); writers also manage it there.
  const manage = note && documentAccessLevel(state.currentUser, note.kind) === 'write' && (note.canSign || (note.version && note.status !== 'Voided' && !note.addendumTo && (note.canEdit || state.currentUser?.admin)));
  if (note) {
    if (documentAccessLevel(state.currentUser, note.kind) === 'none') return '';
  } else {
    const workflow = event.medicationId || event.referralId || event.imagingOrderId || event.operationId || event.scoreId || event.bodyMarkId || event.specialtyId || event.attachmentId || event.serviceOrderId || event.consiliumId || event.editable || event.orderId;
    const collection = !workflow && event.type === 'laboratory' && state.role === 'clinician' && canAdminister(state.currentUser) && specimenTasks(record()).some(item => item.status === 'Awaiting collection' && item.sourceEventId === event.id);
    if (!workflow && !collection) return '';
  }
  return `<button class="text-button" data-care-event="${h(event.id)}">${h(t(manage ? 'Manage entry' : note ? 'Open entry' : 'View details'))}</button>`;
}
function eventDescription(event, note) {
  const eventDetail = note ? note.author : eventText(event);
  // Already in the reader's language: a medication stop, or a line built from values. Translating again would garble it.
  const ready = (event.medicationId && event.id.endsWith('-stop')) || Boolean(event.values);
  return ready ? h(eventDetail) : r(eventDetail);
}
function eventButton(event, { inline = false } = {}) {
  const linkedNote = event.noteId ? record().notes.find(note => note.id === event.noteId) : null;
  const status = linkedNote?.status || event.status, tone = eventTone(status);
  const badge = `<span class="badge ${tone}">${r(status)}</span>`, doc = documentOf(event);
  const label = event.scoreId ? scoreEventLabel(event) : r(event.label);
  if (inline) return chronologyEntry(event, {
    title: doc ? h(t(documentTitles[doc.kind])) : label, author: doc ? h(doc.signedBy || doc.author) : linkedNote ? linkedNote.version ? h(linkedNote.author) : r(linkedNote.author) : '', badge: tone === 'teal' ? '' : badge,
    text: eventSummary(event, linkedNote), detail: () => timelineDetail(event, linkedNote),
  });
  const description = eventDescription(event, linkedNote);
  return `<button class="care-event" data-care-event="${h(event.id)}" title="${description}${event.plannedAt ? ' / ' + t('Planned') + ' ' + stamp(event.plannedAt) : ''}"><span class="event-glyph ${h(event.type)}">${icon(({ laboratory: 'lab', imaging: 'imaging', note: 'note', medication: 'pill', procedure: 'care' })[event.type] || 'location')}</span><time class="event-time" datetime="${h(event.time)}">${time(event.time)}</time><span class="event-content"><span class="event-title">${label}</span><span class="event-description" title="${description}">${description}</span></span>${badge}</button>`;
}
// One entry of the clinical course. Its text stays outside the button, so it can be read and selected; opening replaces it with the source.
function chronologyEntry(event, { title, author = '', badge = '', text, detail, attributes = '' }) {
  const open = state.timelineOpen?.[`${state.patientId}|${event.id}`] || false, id = `timeline-detail-${encodeURIComponent(event.id)}`;
  // A short result or status reads on the title's line. Notes have an author and keep their own paragraph.
  const brief = text && !author && (event.type === 'laboratory' || text.replace(/<[^>]*>/g, '').length <= 160);
  return `<article class="chronology-event${brief ? ' brief' : ''}" data-timeline-event="${h(event.id)}"><button class="care-event" data-timeline-toggle="${h(event.id)}" ${attributes} aria-expanded="${open}" aria-controls="${h(id)}"><time class="event-time" datetime="${h(event.time)}">${time(event.time)}</time><span class="event-content"><span class="event-title">${title}</span>${author ? ` <span class="event-author">${author}</span>` : ''}</span>${badge}</button>${text ? `<div class="event-description">${text}</div>` : ''}<div class="chronology-detail" id="${h(id)}" ${open ? '' : 'hidden'}>${open || attributes ? detail() : ''}</div></article>`;
}
function timelineDetail(event, note) {
  const description = eventDescription(event, note);
  return `<div class="chronology-metadata"><span>${description}</span>${event.plannedAt ? `<span>${h(t('Planned'))} ${stamp(event.plannedAt)}</span>` : ''}</div><div class="chronology-body">${inlineEventBody(event, { showDescription: false })}</div>${eventSourceAction(event, note)}`;
}
function inlineEventBody(event, { showDescription = true } = {}) {
  const encounter = record().encounters.find(item => item.id === event.encounterId);
  let content = `<p class="small muted">${r(encounter?.label || '')}${event.specialty ? ` · ${r(event.specialty)}` : ''} · ${stamp(event.time)}</p>`;
  if (event.noteId) {
    const note = record().notes.find(item => item.id === event.noteId);
    if (!note || documentAccessLevel(state.currentUser, note.kind) === 'none') return '';
    const provenance = noteProvenance(note);
    return content + (provenance ? `<p class="small muted">${provenance}</p>` : '') + noteBodyHtml(note) + (note.eventTime ? `<p class="small muted">${h(t('Recorded {time} · entered later', { time: stamp(note.time) }))}</p>` : '') + addendaHtml(note) + noteActions(note);
  }
  if (documentOf(event)) return content + documentHtml(documentOf(event));
  if (event.reportId) {
    const report = record().imaging.find(item => item.id === event.reportId);
    if (report) return content + reportCard(report);
  }
  if (event.transitionId) {
    const transition = record().careTransitions?.find(item => item.id === event.transitionId);
    if (transition) return content + `<p><strong>${r(event.status)}</strong>${transition.targetWard ? ` · ${r(transition.targetWard)}` : ''}</p>${richText(transition.reason)}${transition.handover ? `<div class="eyebrow">${h(t('Handover'))}</div>${richText(transition.handover)}` : ''}`;
  }
  if (showDescription) content += `<p>${event.values ? h(eventText(event)) : r(event.detail || '')}</p>`;
  if (event.question) content += `<div class="eyebrow">${h(t('Question'))}</div>${richText(event.question)}`;
  if (event.tests?.length) content += `<div><div class="eyebrow">${h(t('Ordered tests'))}</div><div class="draft-components">${event.tests.map(test => `<span>${r(test)}</span>`).join('')}</div></div>`;
  if (event.specimen) content += `<p class="small muted">${r(event.specimen)}</p>`;
  const fundingOrder = event.orderId && state.orders.find(order => order.id === event.orderId);
  if (fundingOrder?.studyId) content += `<p>${h(t('Study sponsor'))}: ${h(fundingOrder.studySponsor)} · ${h(fundingOrder.studyId)}</p>`;
  const result = event.chronologyResultId ? state.labById.get(event.chronologyResultId) : resultForEvent(event, state.patientId, state.labResults);
  content += resultDetail(result, labContext());
  const observations = record().observations.filter(item => event.observationIds?.includes(item.id));
  if (observations.length) content += `<div class="event-results">${observations.map(item => `<button class="result-chip" data-source="${h(item.id)}"><span>${r(model.tests[item.testId]?.shortLabel || item.testId)}</span><strong>${resultNumber(item.value, item.decimals, num)} ${h(model.tests[item.testId]?.unit || '')}</strong></button>`).join('')}</div>`;
  if (event.indication) content += `<p class="small"><strong>${h(t('Indication'))}:</strong> ${h(event.indication)}</p>`;
  if (event.result) content += richText(recordText(event.result));
  return content;
}
const medicationDay = event => `${event.encounterId}|${date(event.time, { year: 'numeric' })}`;
const medicationName = event => recordText(record().medications.find(item => item.id === event.medicationId)?.name || event.label);
function medicationDayButton(group) {
  const event = group[0];
  return chronologyEntry(event, {
    title: h(t('Medication changes')), text: h([...new Set(group.map(medicationName))].join(', ')), attributes: `data-medication-day="${h(medicationDay(event))}"`,
    detail: () => `<div class="chronology-body">${group.map(item => eventButton(item)).join('')}</div>`,
  });
}
const chartDetailOpen = (id, fallback = false) => state.chartDetails?.[`${state.patientId}|${id}`] ?? fallback;
const chartDisclosure = (id, title, body, open = false, count = '') => body ? `<details id="chart-${id}" class="chart-disclosure" data-chart-detail="${id}" ${chartDetailOpen(id, open) ? 'open' : ''}><summary><span>${h(t(title))}</span>${count === '' ? '' : `<small>${h(count)}</small>`}</summary><div class="chart-disclosure-content">${body}</div></details>` : '';
function chartEncounter(item) {
  return `<button class="encounter-item" data-encounter="${h(item.id)}" aria-label="${h(t('View'))} ${r(item.label)}" aria-pressed="${state.encounterId === item.id}" title="${r(item.reason || item.location || '')}"><span class="encounter-heading"><strong>${r(item.label)}</strong>${encounterBadge(item)}${item.status === 'Active' || item.status === 'Scheduled' ? `<span>${r(item.status)}</span>` : ''}</span><span class="encounter-dates">${date(item.start, { year: 'numeric' })}${item.status === 'Active' ? ' / ' + t('ongoing') : item.status === 'Scheduled' ? ' / ' + time(item.start) : date(item.start) === date(item.end) ? '' : ' / ' + date(item.end)} / ${r(item.type || 'Encounter')}</span></button>`;
}
const chartMenu = (id, label, content, title = '', kind = 'pc-popover') => `<span class="action-menu"><button type="button" class="secondary-button record-action" popovertarget="${id}" aria-controls="${id}" title="${h(title)}"><span>${label}</span>${icon('chevronDown')}</button><div class="${kind} chart-menu" id="${id}" popover="auto">${content}</div></span>`;
function chartVisits() {
  const filters = state.encounterFilters ||= { place: '', type: '', years: 0, oldestFirst: false }, all = record().encounters;
  const currentId = activeEncounter(record())?.id, selected = all.find(item => item.id === state.encounterId);
  const active = all.filter(item => ['Active', 'Scheduled'].includes(item.status)).toSorted((a, b) => Number(b.id === state.encounterId) - Number(a.id === state.encounterId) || Number(b.id === currentId) - Number(a.id === currentId));
  const earlier = all.filter(item => !active.includes(item)), encounters = filterEncounters(earlier, filters);
  const options = values => [...new Set(values.filter(Boolean))].sort().map(value => [value, r(value)]);
  const filterCount = Object.values(filters).filter(Boolean).length;
  const visitFilters = `<button class="text-button" data-action="encounter-filters" aria-expanded="${Boolean(state.encounterFiltersOpen)}" aria-controls="encounter-filters">${icon('compare')}${h(t('Filters'))}${filterCount ? `<small>(${filterCount})</small>` : ''}</button><div class="encounter-filters" id="encounter-filters" ${state.encounterFiltersOpen ? '' : 'hidden'}>${field('Clinic or ward', select('encounter-specialty', 'Clinic or ward', [['', h(t('All'))], ...options(all.map(encounterPlace))], filters.place))}${field('Visit type', select('encounter-type', 'Visit type', [['', h(t('All'))], ...options(all.map(item => item.type))], filters.type))}${field('Period', select('encounter-period', 'Period', encounterPeriods.map(years => [years, h(years === 1 ? t('Last year') : years ? t('Last {count} years', { count: years }) : t('All years'))]), filters.years))}${field('Sort order', select('encounter-sort', 'Sort order', [['newest', h(t('Newest first'))], ['oldest', h(t('Oldest first'))]], filters.oldestFirst ? 'oldest' : 'newest'))}</div>`;
  const label = `<span class="chart-selected-visit">${selected ? r(selected.label) + ' · ' + h(date(selected.start, { year: 'numeric' })) : h(t('All encounters'))}</span>`;
  // SIM14 0A11: without earlier visits there is nothing to filter, so no "no visits match" beside the current visit.
  return chartMenu('chart-visits', label, `<button class="encounter-item encounter-overview" data-encounter="all" aria-pressed="${state.encounterId === 'all'}"><span class="encounter-heading"><strong>${h(t('All encounters'))}</strong><span>${all.length}</span></span></button>${active.map(chartEncounter).join('')}${earlier.length ? visitFilters + (encounters.map(chartEncounter).join('') || `<p class="empty">${h(t('No visits match these filters.'))}</p>`) : ''}${record().deferredHistory?.visits ? `<button class="text-button" data-action="load-history">${h(t('Load full history'))}</button>` : ''}${priorCasesBlock()}`, t('Visits & hospitalizations'));
}
function reopenVisits(selector) {
  root.querySelector('#chart-visits').showPopover();
  root.querySelector(selector).focus();
}
// Everything that ends or moves the stay, with its current state.
function chartDischarge() {
  const outpatient = record().encounters.find(item => item.id === state.encounterId)?.type === 'Outpatient';
  const items = bedPlanButton() + dischargeItems() + encounterActions('discharge') + menuGroup('Transitions and follow-up', encounterActions('transfer') + transitionItems(outpatient)) + menuGroup('Multidisciplinary team', consiliumItems());
  return items ? chartMenu('chart-discharge', h(t(outpatient ? 'Finishing the visit' : 'Discharge and care transitions')), items, '', 'action-menu-list') : '';
}
function patientChart(history = '') {
  const events = careEvents(), category = state.eventFilter;
  const inScope = filterChronology(events, { encounterId: state.encounterId, category, oldestFirst: state.settings?.timelineDirection === 'oldest' });
  // Open work has its own list. A category filter shows everything of that category.
  const visible = category === 'all' ? inScope.filter(event => !pendingEvent(event)) : inScope;
  // Several prescription changes on one day share a row, so a long medication list does not crowd out other events.
  // The Medications filter lists every change on its own row. A planned later start keeps its own row (2N2: it headed the day's group as a future time).
  const medicationDays = Map.groupBy(category === 'medications' ? [] : visible.filter(event => event.type === 'medication' && Date.parse(event.time) <= nowMs()), medicationDay);
  let dateGroup = '';
  const list = visible.map(event => {
    const group = event.type === 'medication' ? medicationDays.get(medicationDay(event)) : null;
    if (group?.length > 1 && group[0] !== event) return '';
    const eventDate = date(event.time, { year: 'numeric' });
    const label = eventDate === dateGroup ? '' : `<div class="event-date-group">${eventDate}</div>`;
    dateGroup = eventDate;
    return label + (group?.length > 1 ? medicationDayButton(group) : eventButton(event, { inline: true }));
  }).join('');
  const more = actionMenu(menuGroup('Orders and documents', orderTools() + caseActions() + (state.role === 'clinician' ? '' : certificateItems()) + stayAction() + exportAction() + releaseAction() + toldAction()) + menuGroup('Assessment', caseTools())
    + menuGroup('Visit', encounterActions('more')) + menuGroup('Colleagues and reminders', reminderButton(state.currentUser, state.patientId))
    + menuGroup('Services, quality and history', billingItem() + incidentButton() + encounterHistoryAction()), 'secondary-button record-action');
  return `<div class="chart-layout"><div class="chart-actions"><div class="row wrap">${chartVisits()}${summaryActions(chartMenu)}${chartDischarge()}${visitHistoryAction(record().encounters.find(item => item.id === state.encounterId))}</div><div class="row wrap">${encounterActions()}${newEntryButton()}${orderControls()}${more}</div></div>
    ${chartResults()}${overviewBlock(filterChronology(events, { encounterId: state.encounterId }))}
    <div class="chart-course">${aiSummaryBlock()}<section class="panel events-panel"><div class="panel-header"><h2>${h(t('Clinical course'))}</h2><div class="timeline-filters"><div class="event-filters" data-keep-scroll="event-filters">${chronologyCategories.map(([value, label]) => `<button data-event-filter="${value}" aria-pressed="${category === value}" aria-label="${h(t('Filter events: {filter}', { filter: recordText(label) }))}">${r(label)}</button>`).join('')}</div></div></div><div class="care-event-list">${list || `<p class="empty">${h(t("No events match this encounter and filter."))}</p>`}</div>${history}</section></div></div>`;
}

// SIM12 2R7, SIM16 1a/1f: a message about this patient from every chart view (header): a care assistant to the patient's nurse,
// everyone else to the doctor responsible for the stay. The composer (Teamwork messages) lets them pick anyone else.
function messageColleagueAction() {
  if (state.role !== 'clinician' || record()?.restricted || !canTeamwork(state.currentUser)) return '';
  const assistant = isCareAssistant(state.currentUser);
  const to = assistant ? defaultNurse(state.demoUsers.filter(isNurse), record(), careContext())?.id : (activeEncounter(record(), 'Inpatient') || activeEncounter(record()))?.responsibleUserId;
  const label = h(t(assistant ? 'Send a message to the nurse' : to && to !== state.currentUser?.id ? 'Send a message to the responsible doctor' : 'New message to a colleague'));
  return `<button type="button" class="pc-chip pc-message" data-tw-message-new="${h(to || '')}" title="${label}" aria-label="${label}">${icon('mail')}</button>`;
}
// The active admission or visit (an emergency visit too), else the seeded current one.
const currentEncounterId = () => (activeEncounter(record(), 'Inpatient') || activeEncounter(record()))?.id ?? 'current';
const rangeDuration = { '24h': day, '7d': 7 * day, '30d': 30 * day, year: 365 * day };
// Time ranges span all visits. A comparison keeps the two visits separate for the trend overlay.
function labObservations(items) {
  if (state.compare) return encounterRows(items, state.compare.current.id);
  if (state.range === 'admission') return encounterRows(items, state.encounterId);
  const now = nowMs(), start = now - rangeDuration[state.range];
  return items.filter(item => {
    const at = Date.parse(item.time);
    return at >= start && at <= now;
  });
}
const axisValue = value => num(Number(value.toPrecision(3)));
const labGroups = [...Object.entries(model.labGroupLabels).filter(([id]) => !['pathology', 'microbiology'].includes(id)), ['elhr', 'ELHR']];

// A single shaded band is meaningful only if every displayed sample uses that interval.
function sharedReference(items) {
  if (!items.length) return null;
  const range = referenceOf(items[0]);
  if (!range.length || items.some(item => item.perinatal?.exchange)) return null;
  return items.every(item => {
    const [low, high] = referenceOf(item);
    return low === range[0] && high === range[1];
  }) ? range : null;
}

// The table, plots, and keyboard navigation all follow the same timeline preference.
const labsOldestFirst = () => state.settings?.timelineDirection === 'oldest';
const labTimeOrder = (a, b) => (labsOldestFirst() ? 1 : -1) * (Date.parse(a.time) - Date.parse(b.time));
const labAxis = (first, last) => labsOldestFirst() ? [first, last] : [last, first];

function plot(id, series, { range, compare, previous = [] }) {
  const test = model.tests[id];
  if (!series.length && !previous.length) return `<div class="empty small">${h(t("No observations in this range."))}</div>`;
  const width = 660, height = range === 'all' ? 185 : 114, left = 27, right = 21, top = 14, bottom = 25;
  const currentEncounter = compare?.current || record().encounters.find(item => item.id === (state.encounterId === 'all' ? currentEncounterId() : state.encounterId));
  const previousEncounter = compare?.previous;
  const currentStart = currentEncounter ? new Date(currentEncounter.start).getTime() : nowMs();
  const previousStart = previousEncounter ? new Date(previousEncounter.start).getTime() : 0;
  const allPoints = [...series, ...previous];
  const reference = sharedReference(allPoints);
  const values = [...(reference || []), ...allPoints.map(item => item.value)];
  const low = Math.min(...values), high = Math.max(...values), pad = (high - low) * .15 || 1;
  const yMin = low >= 0 ? Math.max(0, low - pad) : low - pad, yMax = high + pad;
  const y = value => top + (yMax - value) / (yMax - yMin) * (height - top - bottom);
  const position = (item, isPrevious = false) => Date.parse(item.time) - (compare ? isPrevious ? previousStart : currentStart : 0);
  const positions = [...series.map(item => position(item)), ...previous.map(item => position(item, true))];
  const first = compare ? Math.min(0, ...positions) : range === 'all' ? Math.min(...positions)
    : range === 'admission' ? Math.min(currentStart, ...positions) : nowMs() - rangeDuration[range];
  const last = compare || range === 'all' ? Math.max(...positions) : nowMs();
  const [start, end] = labAxis(first, last);
  const x = (item, isPrevious) => left + (end === start ? .5 : (position(item, isPrevious) - start) / (end - start)) * (width - left - right);
  const line = (items, isPrevious) => items.map((item, index) => `${index ? 'L' : 'M'}${x(item, isPrevious).toFixed(1)},${y(item.value).toFixed(1)}`).join(' ');
  const band = reference ? `<rect x="${left}" y="${y(reference[1])}" width="${width - left - right}" height="${y(reference[0]) - y(reference[1])}" rx="3" fill="var(--chart-band)"/>` : '';
  const grid = [0, .25, .5, .75, 1].map(fraction => `<line x1="${left + fraction * (width - left - right)}" y1="${top}" x2="${left + fraction * (width - left - right)}" y2="${height - bottom}" stroke="var(--line-soft)" stroke-dasharray="3 4"/>`).join('');
  const ticks = (first === last ? [.5] : [0, .5, 1]).map(fraction => {
    const value = start + fraction * (end - start);
    const label = compare ? t('Day {number}', { number: (value / day + 1).toFixed(value % day ? 1 : 0) })
      : range === '24h' || (range === 'all' && last - first < day) ? time(value)
      : range === 'year' || (range === 'all' && last - first > 180 * day) ? date(value, { day: undefined, year: 'numeric' }) : date(value);
    return `<span>${h(label)}</span>`;
  }).join('');
  return `<div class="plot-graphic"><span class="plot-max" aria-hidden="true">${axisValue(yMax)}</span><span class="plot-min" aria-hidden="true">${axisValue(yMin)}</span><svg class="trend-svg" viewBox="0 0 ${width} ${height - bottom}" role="img" aria-label="${r(test.shortLabel)} ${h(t("trend"))}${compare ? h(t(', current and previous admission aligned by encounter day')) : ''}${h(t(", vertical axis"))} ${axisValue(yMin)} ${h(t("to"))} ${axisValue(yMax)} ${h(test.unit)}. ${h(series.map(item => `${stamp(item.time)}: ${item.censored || ''}${resultNumber(item.value, item.decimals, num)} ${test.unit}`).join('; '))}">${band}${grid}${previous.length ? `<path d="${line(previous, true)}" stroke="#9b8ddd" stroke-width="2" stroke-dasharray="5 5" fill="none"/>` : ''}<path d="${line(series, false)}" stroke="var(--chart-teal)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>${series.map(item => `<circle cx="${x(item)}" cy="${y(item.value)}" r="4" fill="var(--surface)" stroke="var(--chart-teal)" stroke-width="2" tabindex="0" role="button" data-source="${h(item.id)}" aria-label="${h(`${recordText(test.shortLabel)}: ${item.censored || ''}${resultNumber(item.value, item.decimals, num)}${test.unit ? ' ' + test.unit : ''}, ${stamp(item.time)}${item.external ? `, ${t('External')}` : ''}. ${t('View source')}`)}"${item.external ? ' stroke-dasharray="2 2"' : ''}><title>${h(`${stamp(item.time)} · ${item.censored || ''}${resultNumber(item.value, item.decimals, num)} ${test.unit}${item.external ? ` · ${t('External')}: ${recordText(item.source)}` : ''}`)}</title></circle>`).join('')}</svg><div class="plot-axis">${ticks}</div></div>`;
}

// Multiple analytes share time and a reference-normalised vertical scale; each keeps its unit in the legend.
function combinedLabPlot(ids, measured) {
  const colours = ['var(--chart-teal)', 'var(--chart-purple)', 'var(--chart-orange)', 'var(--chart-blue)'];
  const series = ids.map((id, index) => ({ id, test: model.tests[id], points: measured(id), colour: colours[index % colours.length] }));
  const normal = point => {
    const [low, high] = referenceOf(point);
    return (point.value - low) / (high - low || 1);
  };
  const points = series.flatMap(row => row.points.map(point => ({ ...point, normal: normal(point) })));
  if (!points.length) return '';
  const times = points.map(point => Date.parse(point.time));
  const [start, end] = labAxis(Math.min(...times), Math.max(...times));
  const low = Math.min(0, ...points.map(point => point.normal)), high = Math.max(1, ...points.map(point => point.normal));
  const x = point => start === end ? 330 : 30 + (Date.parse(point.time) - start) / (end - start) * 600, y = value => 130 - (value - low) / (high - low || 1) * 110;
  return `<p class="small muted">${h(t('Combined trend: reference interval is 0–1; values retain their own units.'))}</p><div class="legend">${series.map(row => `<span class="trend-colour">${r(row.test.label)} (${h(row.test.unit)})</span>`).join('')}</div><svg class="trend-svg" viewBox="0 0 660 150" role="img" aria-label="${h(t('Combined laboratory trends'))}"><rect x="30" y="${y(1)}" width="600" height="${y(0) - y(1)}" fill="var(--chart-band)"/>${series.map(row => `<path d="${row.points.map((point, index) => `${index ? 'L' : 'M'}${x(point)},${y(normal(point))}`).join(' ')}" fill="none" stroke="${row.colour}" stroke-width="2"/>${row.points.map(point => `<circle cx="${x(point)}" cy="${y(normal(point))}" r="4" fill="${row.colour}"><title>${h(`${recordText(row.test.label)}: ${num(point.value)} ${row.test.unit} · ${stamp(point.time)}${point.source ? ' · ' + recordText(point.source) : ''}`)}</title></circle>`).join('')}`).join('')}</svg><div class="plot-axis"><span>${h(stamp(start))}</span><span>${h(stamp(end))}</span></div>`;
}

// Confirmed panels without results become a pending column. Panel tests are named by label or short label.
function pendingLabs() {
  if (state.compare) return [];
  return encounterRows(careEvents(), state.encounterId)
    .filter(event => event.type === 'laboratory' && ['Ordered', 'Result pending'].includes(event.status) && event.plannedAt)
    .map(event => ({ time: event.plannedAt, encounterId: event.encounterId, pending: true, tests: event.testIds || Object.values(model.tests).filter(test => event.tests?.includes(test.label) || event.tests?.includes(test.shortLabel)).map(test => test.id) }));
}

function sparkline(items, reference) {
  if (items.length < 2) return '';
  const values = [...(reference || []), ...items.map(item => item.value)], width = 72, height = 22;
  const low = Math.min(...values), high = Math.max(...values), span = high - low || 1;
  const first = Date.parse(items[0].time), length = Date.parse(items.at(-1).time) - first || 1;
  const y = value => 2 + (high - value) / span * (height - 4);
  const points = items.map(item => `${(2 + (Date.parse(item.time) - first) / length * (width - 4)).toFixed(1)},${y(item.value).toFixed(1)}`).join(' ');
  return `<svg class="lab-spark" viewBox="0 0 ${width} ${height}" aria-hidden="true">${reference ? `<rect x="0" y="${y(reference[1])}" width="${width}" height="${y(reference[0]) - y(reference[1])}" fill="var(--chart-band)"/>` : ''}<polyline points="${points}" fill="none" stroke="var(--chart-teal)" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
}

// Unmapped reports follow the selected visits and date range without entering numeric trends.
function customLabResults() {
  if (state.group !== 'all' || state.labAbnormal) return [];
  const reports = state.labResults.filter(row => row.patientId === state.patientId && row.custom && releasedStatuses.includes(row.status));
  const rows = labObservations(reports);
  if (state.compare) rows.push(...encounterRows(reports, state.compare.previous.id));
  return rows.sort(labTimeOrder);
}

// Cumulative result table: analytes grouped by panel, newest sample first; a row's name opens its full trend.
function labResults() {
  const customReports = customLabResults();
  const otherResults = customReports.map(({ id, custom, external, time }) =>
    `<button class="encounter-item" data-text-result="${h(id)}"><span><strong>${h(custom.name)}</strong> · ${h(custom.value)} ${h(custom.unit)}</span><span class="small muted">${h(t('External'))} · ${h(external.lab)} · ${stamp(time)}</span></button>`).join('');
  const items = [...record().observations, ...qualitativeObservations(state.labResults, state.patientId)];
  const current = labObservations(items), previous = state.compare ? encounterRows(items, state.compare.previous.id) : [];
  const observations = [...current, ...previous], pending = pendingLabs();
  const byTest = Map.groupBy(observations.toSorted(labTimeOrder), item => item.testId);
  const measured = id => byTest.get(id) || [];
  let rows = testIds().filter(id => measured(id).length || pending.some(column => column.tests.includes(id)));
  if (state.labAbnormal) rows = rows.filter(id => measured(id).some(item => model.tests[id].qualitative ? !model.tests[id].elhr && ['Positive', 'Equivocal'].includes(item.value) : flagOf(item)));
  const cols = sampleColumns(observations.filter(item => rows.includes(item.testId)));
  cols.push(...pending.filter(column => column.tests.some(id => rows.includes(id))));
  cols.sort(labTimeOrder);
  const ctx = labContext();
  const visibleReports = cols.flatMap(column => [...(column.cells?.values() || [])].map(item => state.labById.get(item.resultId)));
  const handoffs = routineReviewHandoffs([...visibleReports, ...customReports], ctx);
  const numericRows = rows.filter(id => !model.tests[id].qualitative);
  const trendIds = state.compare ? [] : state.labTrends.filter(id => numericRows.includes(id));
  const trendId = numericRows.includes(state.labTrend) ? state.labTrend : state.compare && state.labTrend !== 'none' ? numericRows[0] : null;
  const dayOf = column => model.tallinnDate(column.time);
  const days = cols.map(dayOf);
  const dayStart = index => index && days[index] !== days[index - 1] ? ' day-start' : '';
  const spans = key => cols.reduce((list, column) => { if (list.at(-1)?.key === key(column)) list.at(-1).count++; else list.push({ key: key(column), count: 1, column }); return list; }, []);
  const corner = '<th class="lab-sticky" colspan="2"></th>';
  const encounterRow = new Set(cols.map(column => column.encounterId)).size > 1 ? `<tr>${corner}${spans(column => column.encounterId).map(span => `<th colspan="${span.count}" class="lab-encounter">${r(record().encounters.find(item => item.id === span.key)?.label || '')}</th>`).join('')}</tr>` : '';
  const head = `<thead>${encounterRow}<tr>${corner}${spans(dayOf).map(span => `<th colspan="${span.count}" class="lab-day">${h(date(span.column.time))}</th>`).join('')}</tr><tr><th scope="col" class="lab-sticky lab-name">${h(t('Test'))}</th><th scope="col" class="lab-sticky lab-trend-cell">${h(t('Trend'))}</th>${cols.map((column, index) => `<th scope="col" class="lab-time${column.pending ? ' pending' : ''}${dayStart(index)}">${h(time(column.time))}${column.material !== undefined ? `<small>${r(column.material || 'Unknown blood sample type')}</small>` : ''}${column.pending ? `<small>${h(t('Pending'))}</small>` : ''}</th>`).join('')}</tr></thead>`;
  const cell = (id, column, index) => {
    const test = model.tests[id], item = column.cells?.get(id);
    if (!item) return column.pending && column.tests.includes(id) ? `<td class="lab-pending${dayStart(index)}" title="${h(t('Pending'))}">…</td>` : `<td class="${dayStart(index)}"></td>`;
    if (test.qualitative) return `<td class="lab-value${dayStart(index)}"><button data-text-result="${h(item.resultId)}">${h(test.elhr ? item.value : t(item.value))}</button></td>`;
    const flag = flagOf(item), mark = labCellMark(id, item);
    return `<td class="lab-value ${flag}${mark.css}${dayStart(index)}"><button data-source="${h(item.id)}" title="${h(t('Reference interval'))} ${intervalText(item)} ${referenceOf(item).length ? h(test.unit) : ''}" aria-label="${h(`${recordText(test.shortLabel)} ${item.censored || ''}${resultNumber(item.value, item.decimals, num)}${test.unit ? ' ' + test.unit : ''}${flag ? ', ' + t(flag === 'high' ? 'High' : 'Low') : ''}${mark.label}, ${stamp(item.time)}`)}">${h(item.censored || '')}${resultNumber(item.value, item.decimals, num)}${flag ? `<b aria-hidden="true">${flag === 'high' ? '↑' : '↓'}</b>` : ''}${mark.html}</button></td>`;
  };
  const row = id => {
    if (model.tests[id].qualitative) return `<tr><th scope="row" class="lab-sticky lab-name" title="${r(model.tests[id].label)}">${r(model.tests[id].shortLabel)}</th><td class="lab-sticky lab-trend-cell"></td>${cols.map((column, index) => cell(id, column, index)).join('')}</tr>`;
    const test = model.tests[id], items = measured(id), reference = items.length ? sharedReference(items) : gasIntervalMissing(id) ? null : test.reference;
    return `<tr${(trendIds.includes(id) || trendId === id) ? ' class="selected"' : ''}><th scope="row" class="lab-sticky lab-name"><button data-lab-trend="${id}" aria-pressed="${trendIds.includes(id) || trendId === id}" title="${r(test.label)}">${r(test.shortLabel)}</button><small>${h(test.unit)}${test.unit ? ' · ' : ''}${reference ? reference.map(num).join('–') : h(t(gasIntervalMissing(id) && items.every(item => !referenceOf(item).length) ? 'Reference interval unavailable' : 'Varies by sample'))}</small></th><td class="lab-sticky lab-trend-cell">${sparkline(items, reference)}</td>${cols.map((column, index) => cell(id, column, index)).join('')}</tr>`;
  };
  const body = labGroups.map(([group, name]) => {
    const ids = rows.filter(id => model.tests[id].group === group), open = !state.labCollapsed[group];
    return ids.length ? `<tbody><tr class="lab-group"><th scope="colgroup" class="lab-sticky" colspan="2"><button data-lab-group="${group}" aria-expanded="${open}">${h(t(name))} <span>${ids.length}</span></button></th><td colspan="${cols.length}"></td></tr>${open ? ids.map(row).join('') : ''}</tbody>` : '';
  }).join('');
  const test = trendId && model.tests[trendId];
  const trend = trendIds.length > 1 ? `<div class="lab-trend"><div class="lab-trend-head"><strong>${trendIds.map(id => r(model.tests[id].label)).join(' + ')}</strong><button class="text-button" data-lab-trend="none">${h(t('Close'))}</button></div>${combinedLabPlot(trendIds, measured)}</div>` : test ? `<div class="lab-trend"><div class="lab-trend-head"><div><strong>${r(test.label)}</strong> <span class="muted">${h(test.unit)}</span></div><div class="legend"><span><i></i>${state.compare ? comparisonLabel(state.compare.current) : h(t('Recorded result'))}</span>${state.compare ? `<span class="previous"><i></i>${comparisonLabel(state.compare.previous)}</span>` : `<span class="reference"><i></i>${h(t(sharedReference(measured(trendId)) ? 'Reference interval' : 'Varies by sample'))}</span>`}</div><button class="text-button" data-lab-trend="none">${h(t('Close'))}</button></div>${state.compare ? `<div class="comparison-note">${h(t('Visits are aligned by elapsed day. Shading appears only when the reference interval is the same for all samples.'))}</div>` : ''}${plot(trendId, state.compare ? observationsFor(trendId, state.compare.current.id) : measured(trendId), { range: state.range, compare: state.compare, previous: state.compare ? observationsFor(trendId, state.compare.previous.id) : [] })}</div>` : '';
  const groupSelect = `<span class="select-wrap"><select id="lab-group" aria-label="${h(t('Result group'))}">${[['all', 'All results'], ...labGroups].map(([id, name]) => `<option value="${id}" ${state.group === id ? 'selected' : ''}>${h(t(name))}</option>`).join('')}</select></span>`;
  const rangeSelect = state.compare ? '' : `<span class="select-wrap"><select aria-label="${h(t('Result date range'))}" id="date-range">${[['admission', encounterRangeLabel()], ['24h', 'Last 24 hours'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['year', 'Past year']].map(([id, text]) => `<option value="${id}" ${state.range === id ? 'selected' : ''}>${r(text)}</option>`).join('')}</select></span>`;
  return `<section class="panel lab-results"><div class="panel-header"><div><h2>${h(t('Results'))}</h2><p>${state.compare ? `${comparisonLabel(state.compare.current)} / ${comparisonLabel(state.compare.previous)}` : h(t(rangeLabel()))}</p></div><div class="lab-toolbar">${groupSelect}${rangeSelect}<button class="secondary-button" data-action="lab-abnormal" aria-pressed="${state.labAbnormal}">${h(t('Abnormal only'))}</button></div></div>${handoffs ? `<div class="lab-trend">${handoffs}</div>` : ''}${trend}${rows.length ? `<div class="table-scroll lab-scroll"><table class="lab-table">${head}${body}</table></div><div class="chart-caption"><span>${h(t('↑ above, ↓ below the sample reference interval'))}</span></div>` : otherResults ? '' : `<div class="empty">${h(t('No observations in this range.'))}</div>`}${otherResults}</section>${acknowledgementTasks(ctx, state.patientId)}`;
}

const comparisonLabel = encounter => `${r(encounter.label)} · ${h(date(encounter.start, { year: 'numeric' }))}`;
function compareControl() { return `<button class="secondary-button compare-button" data-action="compare" aria-pressed="${Boolean(state.compare)}">${icon('compare')}${h(t(state.compare ? 'Exit comparison' : 'Compare previous'))}</button>`; }
function laboratory() {
  return heading('Lab results', '', `${compareControl()}${allows(state.currentUser, 'orderLab') ? addButton('New lab order', 'data-order="new"') : ''}`) + `<div class="workspace-grid"><div class="workspace-main">${labResults()}${microbiologyPanel(state.patientId)}${ordersPanel()}</div><aside class="context-rail">${catalog()}${patientContext()}<p class="context-footer">${h(t("Panel definitions and reference intervals are demonstration data. Confirmed orders stay local and do not generate new results."))}</p></aside></div>`;
}
function catalog() { return `<section class="panel"><div class="panel-header"><div><h2>${h(t("Order a test"))}</h2></div></div><div class="panel-body catalog-grid">${labFavorites().map(item => `<button class="catalog-button favorite" data-order-favorite="${h(item.id)}">${icon('plus')}${h(item.name)}</button>`).join('')}${model.panels.filter(model.cataloguePanel).map(panel => `<button class="catalog-button" data-order="${panel.id}">${icon('plus')}${panel.shortLabel ? r(panel.shortLabel) + ' · ' : ''}${r(panel.label)}</button>`).join('')}</div></section>`; }
function ordersPanel() {
  // An order placed between visits (no active encounter, e.g. minutes before a direct admission) is listed with the stay it led to.
  const stay = record().encounters.find(item => item.id === state.encounterId), placed = order => Date.parse(order.createdAt);
  const { selected, byOrder, remaining: series } = patientLabWorkflow(record(), state);
  const unlinked = stay ? selected.filter(order => order.encounterId === null && placed(order) >= Date.parse(stay.start) - 86400000 && (!stay.end || placed(order) <= Date.parse(stay.end))) : [];
  const orders = [...encounterRows(selected, state.encounterId), ...unlinked];
  return `<section class="panel" id="orders-panel"><div class="panel-header"><div><h2>${h(t("Orders"))}</h2><p>${h(t("Local order history"))}</p></div><span class="badge neutral">` + orders.filter(order => order.status === 'ordered').length + ` ${h(t("confirmed"))}</span></div>` + (orders.length ? orders.map(order => {
    const item = byOrder.get(order.id);
    const result = state.labResults.find(row => row.orderId === order.id && row.patientId === order.patientId);
    const status = order.status === 'cancelled' ? 'Cancelled' : item?.status === 'Awaiting collection' ? 'Ordered' : item?.status || 'Ordered';
    return '<div class="order-item"><span class="med-icon">' + icon('lab') + '</span><div class="order-details"><h3>' + r(order.label) + '</h3><p>' + (item?.labRoute === 'external' ? h(labDestination(item)) + ' · ' : '') + stamp(order.scheduledAt) + ' / ' + r(order.priority) + (order.seriesId ? ' / ' + h(repeatLabel(order.repeat.every)) + ' · ' + order.seriesIndex + '/' + order.repeat.count : '') + '<br>' + h(order.tests.map(test => recordText(test)).join(', ')) + (result?.pending?.length ? '<br>' + h(t('Pending analyses')) + ' · ' + result.pending.map(id => r(model.tests[id]?.shortLabel || id)).join(', ') : '') + (order.surgicalSpecimen ? '<br>' + surgicalSpecimenText(order.surgicalSpecimen) : '') + (order.indication ? '<br>' + h(t('Indication')) + ': ' + h(order.indication) : '') + (item?.collectedAt ? '<br>' + h(t('Collected at')) + ': ' + stamp(item.collectedAt) + (item.collectedBy ? ' · ' + h(item.collectedBy) : '') + (item.collectionSite ? ' · ' + h(item.collectionSite) : '') : '') + '</p>' + (order.status === 'ordered' && ['Awaiting collection', 'Collected'].includes(item?.status) && state.role === 'clinician' && canAdminister(state.currentUser) ? `<button class="text-button" data-collect="${h(item.id)}">${h(t(isPointOfCare(item, state) ? 'Record result' : item.status === 'Collected' ? 'Undo collection' : 'Collect specimen'))}</button>` : '') + (allows(state.currentUser, 'orderLab') && order.status === 'ordered' && !['Released', 'Partially released', 'Cancelled'].includes(status) && (allows(state.currentUser, 'prescribe') || order.requesterId === state.currentUser?.id) ? '<button class="text-button" data-cancel-order="' + h(order.id) + `">${h(t("Cancel order"))}</button>` : '') + (allows(state.currentUser, 'orderLab') && series.get(order.seriesId)?.[0] === order && series.get(order.seriesId).length > 1 && (allows(state.currentUser, 'prescribe') || order.requesterId === state.currentUser?.id) ? `<button class="text-button" data-cancel-series="${h(order.id)}">${h(t('Cancel remaining collections ({count})', { count: series.get(order.seriesId).length }))}</button>` : '') + '</div><span class="badge ' + (status === 'Cancelled' ? 'neutral' : status === 'Partially released' ? 'amber' : 'teal') + '">' + r(status) + '</span></div>';
  }).join('') : `<div class="empty">${h(t('No new orders yet.'))}</div>`) + '</section>';
}

const prescriber = () => state.role === 'clinician' && canPrescribe(state.currentUser);
// SIM14 1E2: the chart summary says when a listed medicine was not started or not given, so it is not read as running.
function chartMedicineState(item) {
  if (effectiveStatus(item) === 'Scheduled') return '';
  const flag = item.infusion && !model.isSingleBag(item) ? (run => run.running ? null : [infusionStatus(item), run.last ? 'amber' : 'red'])(model.infusionState(record(), item)) : medicationChart.doseFlag(item);
  return flag ? `<span class="badge ${flag[1]}" title="${h(flag[0])}">${h(flag[2] || flag[0])}</span>` : '';
}
// SIM14 4K1: the nurse sees this patient's prescription changes (a new rate, a stop, a changed interval) on the medication chart
// until she acknowledges them; the Tasks page lists them for all her patients.
function changeNotices() {
  const notices = state.patientCase?.notices, me = state.currentUser, now = nowMs();
  if (state.role !== 'clinician' || !canAdminister(me) || canPrescribe(me) || notices?.enabled === false) return '';
  const since = Math.max(notices?.seenAt ? Date.parse(notices.seenAt) : now - 86400000, Date.parse(notices?.patients?.[state.patientId]) || -Infinity);
  const items = (record().events || []).filter(event => event.type === 'medication' && event.status !== 'Cancelled' && event.medicationId && /^(Prescribed|Changed|Paused|Stopped):/.test(event.label) && Date.parse(event.time) > since && Date.parse(event.time) <= now).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
  if (!items.length) return '';
  // SIM16 2a: the first order of a later change is marked replaced, so the list never reads as two current orders.
  const line = event => { const medication = record().medications.find(item => item.id === event.medicationId); return `${r(event.label)} · ${medication ? h(medicationLine(medication)) : ''}${medication && !model.isCurrentMedication(medication) && !/^Stopped:/.test(event.label) ? ' ' + medicationStopBadge(medication, stamp) : ''}${event.label.startsWith('Stopped:') || event.label.startsWith('Paused:') ? ' · ' + h(event.detail || '') : ''} · ${stamp(event.time)}`; };
  return `<div class="mc-note mc-changes" role="status"><strong>${h(t('Prescription changes to acknowledge'))}</strong><ul class="mc-list">${items.map(event => `<li class="small">${line(event)}</li>`).join('')}</ul><button class="secondary-button" data-pc-seen="${h(state.patientId)}">${h(t('Acknowledge'))}</button></div>`;
}
const homeRecorder = () => state.role === 'clinician' && canRecordHomeMedication(state.currentUser);
// Source rows hold catalogue text that recordText translates; saved rows hold what a user typed.
// Typed entries are shown as typed; seeded and prescription-centre texts are translated.
const entryText = (item, value) => item.patientId && item.source !== 'Prescription centre' ? h(value) : r(value);
const encounterLabel = item => item.encounterId && item.encounterId !== 'current' ? record().encounters.find(stay => stay.id === item.encounterId)?.label : null;
// Current cross-visit review stays out of historical encounter views.
function medicationReview(schedule = false) {
  if (state.encounterId !== 'all' && !record().encounters.some(item => item.id === state.encounterId && item.status === 'Active')) return '';
  const pharmacist = state.currentUser?.role === 'pharmacist';
  const review = !schedule || pharmacist ? medicationChart.reviewPanel() : '';
  return review + medicationChart.recentAdministrations(record(), { linkOrders: true });
}
const medicationImportButton = target => prescriber() && model.importSources(record(), target).length ? `<button class="secondary-button" data-import="${target}">${h(t('Import'))}</button>` : '';
// SIM12 2R5: a one-time dose that was given reads "Given", not "Completed", everywhere.
const medicationStatus = item => item.status === 'Completed' && item.frequency === 'Once' && (record().doseRecords || []).some(dose => dose.medicationId === item.id && dose.action === 'given') ? 'Given' : item.status;
function medications(controls) {
  const inpatient = ['Inpatient', 'Emergency'].includes(record().encounters.find(item => item.id === state.encounterId)?.type), hospital = encounterRows(record().medications, state.encounterId);
  const current = medicationChart.orderMedications(hospital.filter(liveMedicine));
  const past = hospital.filter(item => !liveMedicine(item)).toSorted((a, b) => Date.parse(b.end || b.start) - Date.parse(a.end || a.start));
  const homeList = (record().homeMedications || []).filter(item => item.status !== 'Entered in error').toSorted((a, b) => medicationChart.homeOrder(a) - medicationChart.homeOrder(b));
  const row = (item, isPast) => `<button class="med-row${isPast ? ' past' : ''}" data-med="${h(item.id)}"><span class="med-icon">${icon('pill')}</span><div><h3>${r(item.name)} <span class="muted">${medicationChart.doseSummary(item)}</span></h3><p>${r(item.route)} · ${item.infusion ? h(infusionText(item)) : h(medicationFrequency(item)) + doseTimesText(item) + doseLimitText(item)}${item.infusion && !isPast ? ' · ' + h(infusionStatus(item)) : ''}${item.status === 'Scheduled' ? ' · ' + h(t('Starts {time}', { time: stamp(item.start) })) : ''}${isPast && item.end ? ' · ' + h(item.status === 'Replaced' ? t('Replaced {time}', { time: stamp(item.end) }) : t('Ended {time}', { time: stamp(item.end) })) : ''}${isPast && encounterLabel(item) ? ' · ' + r(encounterLabel(item)) : ''}${item.status === 'Paused' ? ' · ' + h(pauseLabel(item)) : ''}</p>${medicationChart.medicationFlags(item)}</div><span class="badge ${({ Active: 'teal', Scheduled: 'amber', Paused: 'amber' })[item.status] || 'neutral'}">${r(medicationStatus(item))}</span></button>`;
  // In hospital, each home medicine shows whether it was continued, so admission reconciliation is visible at a glance.
  const homeRow = item => {
    const { css, label } = homeMedicineState(item, hospital, inpatient);
    return `<button class="med-row${item.status === 'Taking' && !model.homeCourseEnded(item) ? '' : ' past'}" data-home-med="${h(item.id)}"><span class="med-icon">${icon('pill')}</span><div><h3>${r(item.name)} <span class="muted">${r(item.dose)}</span></h3><p>${r(item.route)} · ${h(medicationFrequency(item))}${h(medicationChart.homeDetailText(item))}${item.indication ? ' · ' + entryText(item, item.indication) : ''} · ${h(t(item.source))}${item.status === 'Stopped' && item.end ? ' · ' + h(t('Ended {time}', { time: stamp(item.end) })) : ''}${item.status === 'Taking' && item.hold ? ' · ' + h(t('Withheld: {reason}', { reason: item.hold.reason })) : ''}</p>${medicationChart.homeFlags(item)}</div><span class="badge ${css}">${h(t(label))}</span></button>`;
  };
  const panel = (title, items, render, { css = '', actions = '', count = items.length } = {}) => `<section class="panel medication-panel${css}"><div class="panel-header"><h2>${h(t(title))}<span class="badge neutral">${count}</span></h2>${actions}</div>${items.map(render).join('')}</section>`;
  const homeActions = `${medicationImportButton('home')}${medicationChart.homeActions()}${homeRecorder() ? addButton('Add home medicine', 'data-action="new-home-med"') : ''}`;
  const homePanel = panel('Home medications', homeList, homeRow, { count: homeList.filter(item => item.status === 'Taking' && !model.homeCourseEnded(item)).length, actions: homeActions ? `<div class="row wrap medication-actions">${homeActions}</div>` : '' });
  const hospitalPanels = panel('Active medications', current, (item, index, list) => medicationChart.groupLabel(item, list[index - 1]) + row(item, false), { actions: controls });
  const pastPanel = past.length ? panel('Past medications', past, item => row(item, true), { css: ' med-history' }) : '';
  return `<div class="stack">${medicationReview() + hospitalPanels + medicationChart.interactionsPanel(current) + homePanel + pastPanel}${medicationChart.medicationPanels()}</div>`;
}
const number = value => chartFormat().number.format(value);
const rateText = (item, rate) => `${number(rate)} ${t(item.infusion.unit)}`;
// "125 mL/h + Potassium chloride 7.4% 20 mL (20 mmol)", or a titrated dose with its range and target.
// Free-text additives are the prescriber's own words and stay untranslated.
const additiveText = entry => entry.id === model.otherAdditive ? entry.name : `${recordText(entry.name)} ${recordText(entry.amount)}${entry.mmol ? ` (${number(entry.mmol)} mmol)` : ''}`;
const infusionText = item => item.infusion.unit === 'mL/h'
  ? `${model.isSingleBag(item) ? medicationFrequency(item) + ' · ' + t('{volume} at {rate} over {minutes} min', { volume: recordText(item.dose), rate: rateText(item, item.infusion.rate), minutes: Math.round(parseFloat(item.dose.replace(/,/g, '')) / item.infusion.rate * 60) }) : rateText(item, item.infusion.rate)}${item.infusion.mlPerKgDay ? ` (${t('{rate} mL/kg/day × {weight} kg', { rate: number(item.infusion.mlPerKgDay), weight: number(item.infusion.weightKg) })})` : ''}${item.infusion.additives.map(entry => ` + ${additiveText(entry)}`).join('')}`
  : item.infusion.min === item.infusion.max ? t('{rate}, fixed rate', { rate: rateText(item, item.infusion.rate) })
  : t('{rate}, titrate {min}–{max} to {target}', { rate: rateText(item, item.infusion.rate), min: number(item.infusion.min), max: number(item.infusion.max), target: item.infusion.target });
// A single bag is finished once it has run empty.
const bagFinished = (item, run) => Boolean(run.finishedAt);
function infusionStatus(item, source = record()) {
  const run = model.infusionState(source, item);
  // SIM12 3N3: an end worked out from the rate is said to be calculated, not recorded.
  if (bagFinished(item, run)) return t('Finished {time} (calculated from the rate)', { time: time(run.finishedAt) });
  // SIM12 1D24: a bag not started says when it is due.
  if (!run.running && !run.last && item.infusion.whenNeeded) return t('Start when needed');
  // SIM13 4R7: a paused order that never started is not due.
  if (!run.running) return run.last ? t('Stopped {time}', { time: time(run.last.time) }) : item.status === 'Paused' ? t('Not started') : t(Date.parse(item.start) > Date.parse(model.getDemoNow()) ? 'Starts {time}' : 'Not started · due {time}', { time: stamp(item.start) });
  const adjust = item.status === 'Active' ? model.pumpAdjustment(source, item) : null;
  // SIM13 2N1/2N6: an ended order whose pump still runs says so until the nurse records the stop.
  return `${t('Running {rate}', { rate: rateText(item, run.rate) })}${item.infusion.unit === 'mL/h' ? '' : ` = ${number(run.mlPerHour)} ${t('mL/h')}`}${run.emptyAt ? ' · ' + (Date.parse(run.emptyAt) < nowMs() ? t('bag empty since {time}: record a new bag or the stop', { time: stamp(run.emptyAt) }) : t('empty {time}', { time: time(run.emptyAt) })) : ''}${adjust !== null ? ' · ' + t('The prescription changed. Set the pump to {rate}.', { rate: rateText(item, adjust) }) : ''}${model.isCurrentMedication(item) ? '' : ' · ' + t('Prescription ended: stop the infusion')}`;
}
const roundDose = ({ medication, dose }) => ['Active', 'Scheduled'].includes(medication.status) && openDoseStatuses.includes(dose.status)
  && !dose.prn && !medication.startCondition && !medication.correctionScale && !drugInfo(medication.drugId)?.batch;
// Day/week administration grid. Doses open a dialog to mark them given, skipped or moved.
const doseClass = { Given: 'given', Skipped: 'skipped', 'Not recorded': 'missed', Overdue: 'overdue', Rescheduled: 'moved', Planned: 'planned', Held: 'held' };
const openDoseStatuses = ['Not recorded', 'Planned', 'Rescheduled'];
// SIM16 2a/2g: an unrecorded dose of a current order that can still be recorded (12 hours) reads "Overdue", not "Not recorded".
const doseStatusLabel = (dose, medication) => dose.status === 'Not recorded' && model.isCurrentMedication(medication) && nowMs() - Date.parse(dose.effectiveAt) < 12 * 3600000 ? 'Overdue' : dose.status;
// SIM13 4N19: the pause names who paused it.
const pauseLabel = item => { const hold = item.holds?.at(-1); return hold ? `${hold.until ? t('Paused until {time}', { time: stamp(hold.until) }) : t('Paused')} · ${hold.reason} · ${hold.by}` : t('Paused'); };
const dayLabel = (value, options) => date(model.tallinnTimeToISO(value + 'T12:00'), options);
function medicationSchedule(view, controls) {
  const days = view === 'week' ? 7 : 1, today = model.tallinnDate(model.getDemoNow()), selected = state.medDate || today;
  const from = days === 7 ? model.addDays(selected, -((new Date(selected + 'T12:00:00Z').getUTCDay() + 6) % 7)) : selected;
  const dates = Array.from({ length: days }, (_, index) => model.addDays(from, index));
  const infusionEntries = medication => model.infusionState(record(), medication).events.filter(entry => dates.includes(model.tallinnDate(entry.time)));
  // SIM12 1E13: an order replaced by a change does not show its unrecorded dose of the last hour before the change as missed.
  const rows = medicationChart.orderMedications(model.doseSchedule({ ...record(), medications: encounterRows(record().medications, state.encounterId) }, from, days).map(row => row.medication.status === 'Replaced' && row.medication.end ? { ...row, doses: row.doses.filter(dose => !openDoseStatuses.includes(dose.status) || Date.parse(dose.plannedAt || dose.effectiveAt) < Date.parse(row.medication.end) - 3600000) } : row).filter(({ medication, doses }) => doses.length || model.isCurrentMedication(medication) || (medication.infusion && infusionEntries(medication).length)), row => row.medication); // SIM13 1N1: a current order with no dose in the period stays visible
  const title = days === 7 ? `${dayLabel(dates[0])} – ${dayLabel(dates[6], { year: 'numeric' })}` : dayLabel(selected, { weekday: 'long', year: 'numeric' });
  const chip = dose => {
    const medication = record().medications.find(item => item.id === dose.medicationId);
    const source = dose.record?.action === 'given' && dose.record.id !== dose.id && record().medications.find(item => item.id === dose.record.medicationId);
    const displayedAt = doseDisplayTime(dose), status = doseStatusLabel(dose, medication), timing = model.timedDose(source || medication, dose.record);
    const credited = source && medicationChart.earlierDoseLabel(source, dose.record);
    const end = timing?.endTime, endLabel = end && (model.tallinnDate(end) === model.tallinnDate(displayedAt) ? time(end) : stamp(end));
    const label = credited || (!timing ? t(status) : timing.paused ? t('Paused') + ' · ' + t('{minutes} min remaining', { minutes: timing.remainingMinutes })
      : (!timing.outcome && dose.record.interruptions ? t('Resumed') + ' · ' : '') + medicationChart.doseEndLabel(timing, endLabel));
    return `<button class="dose-chip ${timing?.paused ? 'held' : doseClass[status]}" data-dose="${h(dose.id)}" data-dose-med="${h(dose.medicationId)}" title="${h(label)}${dose.plannedAt && Date.parse(displayedAt) !== Date.parse(dose.plannedAt) ? ' · ' + h(t('Planned {time}', { time: time(dose.plannedAt) })) : ''}" aria-label="${h(t('{medicine} {time}: {status}', { medicine: recordText(record().medications.find(item => item.id === dose.medicationId).name), time: time(displayedAt), status: label }))}"><time>${time(displayedAt)}</time>${!credited && dose.prescribedDose ? `<strong>${r(dose.prescribedDose)}</strong>` : ''}${credited || timing ? `<span>${h(label)}${credited && dose.plannedAt && Date.parse(displayedAt) !== Date.parse(dose.plannedAt) ? ' · ' + h(t('Planned {time}', { time: time(dose.plannedAt) })) : ''}</span>` : days === 1 ? `<span>${h(t(status))}${dose.plannedAt && Date.parse(displayedAt) !== Date.parse(dose.plannedAt) ? ' · ' + h(t('Planned {time}', { time: time(dose.plannedAt) })) : ''}</span>` : ''}</button>`;
  };
  const cell = (medication, doses, day) => {
    if (medication.infusion) {
      const entries = infusionEntries(medication).filter(entry => model.tallinnDate(entry.time) === day);
      const open = canAdminister(state.currentUser) && day === today && (medication.status === 'Active' || model.infusionState(record(), medication).running);
      return `<td class="prn${day === today ? ' today' : ''}">${entries.map(entry => `<button class="dose-chip given" data-infusion="${h(medication.id)}" title="${h(infusionEntryLabel(entry, medication))}"><time>${time(entry.time)}</time>${days === 1 ? `<span>${h(infusionEntryLabel(entry, medication))}</span>` : ''}</button>`).join('')}${open ? `<button class="dose-chip record" data-infusion="${h(medication.id)}">${h(t('Infusion'))}</button>` : ''}</td>`;
    }
    if (!model.doseTimes[medication.frequency]) {
      const given = doses.filter(dose => dose.date === day), canRecord = canAdminister(state.currentUser) && day === today && medication.status === 'Active' && model.prnIntervalHours(medication);
      return `<td class="prn${day === today ? ' today' : ''}">${given.map(chip).join('')}${canRecord ? `<button class="dose-chip record" data-prn-med="${h(medication.id)}">+&nbsp;${h(t('Record dose'))}</button>` : given.length ? '' : `<span>${h(t(model.prnIntervalHours(medication) ? 'As needed' : medication.frequency))}</span>`}</td>`;
    }
    const items = doses.filter(dose => dose.date === day);
    return `<td${day === today ? ' class="today"' : ''}>${items.map(chip).join('')}${medicationChart.repeatDoseButton(record(), medication, day)}</td>`;
  };
  const table = rows.length ? `<div class="table-scroll"><table class="mar ${days === 7 ? 'week' : 'day'}"><thead><tr><th scope="col">${h(t('Medication'))}</th>${dates.map(day => `<th scope="col" class="${day === today ? 'today' : ''}">${h(dayLabel(day, { weekday: 'short' }))}</th>`).join('')}</tr></thead><tbody>${rows.map(({ medication, doses }, index) => `${medicationChart.marGroupRow(medication, rows[index - 1]?.medication, dates.length + 1)}<tr${medicationChart.groupClass(medication)}><th scope="row"><button class="source-link" data-med="${h(medication.id)}">${r(medication.name)} ${medicationChart.doseSummary(medication)}</button><span>${r(medication.route)} · ${medication.infusion ? h(infusionText(medication)) : h(medicationFrequency(medication))}</span>${medicationChart.marNotes(medication)}${effectiveStatus(medication) === 'Paused' ? `<span class="badge amber">${h(t('Paused'))}</span><span>${h(pauseLabel(medication))}</span>` : ''}${medicationStopBadge(medication, stamp)}</th>${dates.map(day => cell(medication, doses, day)).join('')}</tr>`).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No doses planned in this period.'))}</p>`;
  return `${dates.includes(today) ? medicationReview(true) : ''}<section class="panel medication-panel"><div class="panel-header"><div><h2>${h(t('Medications'))}<span class="badge neutral">${rows.length}</span></h2><p>${h(title)}</p></div>${controls}${calendarNavigation({ prefix: 'medication-calendar', date: selected, range: view, ranges: [], dateId: 'med-calendar-day' })}</div>${table}${medicationChart.withheldHomeMedicines(record())}<div class="mar-legend">${['Planned', 'Given', 'Skipped', 'Rescheduled', 'Held', 'Overdue', 'Not recorded'].map(status => `<span class="dose-chip ${doseClass[status]}">${h(t(status))}</span>`).join('')}</div></section>`;
}
function findDose(medicationId, doseId) {
  const day = doseId.match(/(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}$/)?.[1];
  return day && model.doseSchedule(record(), day, 1).find(row => row.medication.id === medicationId)?.doses.find(dose => dose.id === doseId);
}
function showDose(medicationId, doseId) {
  const dose = findDose(medicationId, doseId), order = record().medications.find(item => item.id === medicationId);
  if (!order || state.role !== 'clinician') return;
  // Replacing an order can remove the slot of an earlier administration. Its
  // recorded details are still available, but it is no longer an editable slot.
  const saved = dose?.record || (!dose && record().doseRecords?.find(item => item.id === doseId && item.medicationId === medicationId && item.action === 'given'));
  if (!dose && !saved) return;
  if (saved && saved.id !== doseId && saved.medicationId && record().medications.some(item => item.id === saved.medicationId)) return showDose(saved.medicationId, saved.id);
  const medication = dose?.prescribedDose ? { ...order, dose: dose.prescribedDose, frequency: 'Once', times: null } : order;
  if (!dose || !canAdminister(state.currentUser)) {
    const planned = dose?.plannedAt || saved?.plannedAt;
    const amount = saved?.units ? `${saved.units} IU` : saved?.quantity ? `${saved.quantity} mg` : saved?.prescribedDose || medication.dose;
    const given = saved?.action === 'given' ? [recordText(amount), stamp(saved.time), saved.endTime && stamp(saved.endTime), saved.elsewhere, saved.by].filter(Boolean).join(' · ') : '';
    openDialog(medication.name, `<dl class="source-details"><dt>${h(t('Dose'))}</dt><dd>${h(medicationLine(medication))}</dd>${planned ? `<dt>${h(t('Planned'))}</dt><dd>${stamp(planned)}</dd>` : ''}<dt>${h(t('Status'))}</dt><dd>${h(t(dose?.status || 'Given'))}${given ? ' · ' + h(given) : ''}${saved?.conditionEvidence ? '<br>' + h(t('Condition met')) + ' · ' + h(saved.conditionEvidence) : ''}${medicationChart.timedDoseHistory(medication, saved)}</dd></dl>`, undefined, 'Medication administration');
    return;
  }
  const given = dose.record?.action === 'given', now = Date.parse(model.getDemoNow());
  const timing = model.timedDose(medication, saved);
  const late = medication.status === 'Expired' || model.endedCourse(record(), order);
  const actions = given ? [['planned', 'Remove administration']] : late ? [['given', 'Given']] : [['given', 'Given'], ['skipped', 'Not given (with reason)'], ['rescheduled', 'Move to another time'], ...(dose.record ? [['planned', 'Reset to planned']] : [])];
  if (timing && !saved.endTime) {
    actions.unshift(['complete', 'Record dose completion'], ['stop', 'Stop this dose early']);
    if (!timing.outcome && (timing.paused || Date.parse(timing.endTime) > now)) {
      actions.unshift(timing.paused ? ['resume', 'Resume this dose'] : ['pause', 'Pause this dose']);
    } else if (!timing.outcome) actions.splice(1, 0, ['pause', 'Pause this dose']);
  }
  openDialog(`${medication.name} · ${time(doseDisplayTime(dose))}`, `<form id="dose-form" class="note-form" data-dose="${h(dose.id)}" data-version="${h(saved?.timingVersion || '')}" data-dose-med="${h(medication.id)}">${patientIdentity()}<dl class="source-details"><dt>${h(t('Dose'))}</dt><dd>${h(medicationLine(medication))}</dd>${dose.plannedAt ? `<dt>${h(t('Planned'))}</dt><dd>${stamp(dose.plannedAt)}</dd>` : ''}<dt>${h(t('Status'))}</dt><dd>${h(t(doseStatusLabel(dose, medication)))}${dose.record?.time && dose.record.action !== 'skipped' ? ' · ' + stamp(dose.record.time) : ''}${dose.record?.endTime ? ' – ' + stamp(dose.record.endTime) : ''}${dose.record?.quantity ? ' · ' + h(t('Amount given')) + ' ' + number(dose.record.quantity) + ' mg' : ''}${dose.record?.units ? ' · ' + h(t('{units} IU at glucose {glucose} mmol/L', { units: dose.record.units, glucose: number(dose.record.glucose) })) : ''}${dose.record?.site ? ' · ' + h(t(dose.record.site)) : ''}${dose.record ? `<br><span class="muted">${h(dose.record.by)}${dose.record.recordedBy ? ' · ' + h(t('recorded by {name}', { name: dose.record.recordedBy })) : ''}${dose.record.batch ? ' · ' + h(t('Batch {batch}', { batch: dose.record.batch })) : ''}${dose.record.recordedAt && dose.record.time && Date.parse(dose.record.recordedAt) - Date.parse(dose.record.time) > 3600000 ? ' · ' + h(t('Late entry {time}', { time: stamp(dose.record.recordedAt) })) : ''}${dose.record.reason ? ' · ' + h(dose.record.reason) : ''}</span>` : ''}${saved?.conditionEvidence ? '<br>' + h(t('Condition met')) + ' · ' + h(saved.conditionEvidence) : ''}${medicationChart.timedDoseHistory(medication, saved)}</dd></dl>${medicationChart.nurseNote(medication)}${given ? '' : medicationChart.previousTimedDose(record(), medication, stamp) + stockWarning(record(), medication.drugId)}<label class="field">${h(t('Action'))}<span class="select-wrap"><select id="dose-action" aria-label="${h(t('Action'))}">${actions.map(([value, label]) => `<option value="${value}">${h(t(label))}</option>`).join('')}</select></span></label>${timeField('dose-time', 'Time', Math.min(Date.parse(doseDisplayTime(dose)), now))}<p id="dose-overlap" class="warning" role="alert" hidden></p><p id="dose-early-note" class="small muted" hidden>${h(t('Recorded now, before its planned time: use this for a first dose now. The next dose follows the schedule.'))}</p>${given ? '' : medicationChart.doseReasons()}<p id="dose-skip-note" class="small muted" hidden>${h(t('A skipped dose gives the prescriber a task to review the medication, e.g. to change the route.'))}</p><label class="field">${h(t(late ? 'Reason for the late entry' : 'Reason details'))}<textarea id="dose-reason" aria-label="${h(t('Reason details'))}" rows="2" maxlength="200"></textarea></label>${dose.record?.prn ? medicationChart.effectFields(dose.record) : ''}${given ? (timing?.paused ? medicationChart.restartFields(medication, saved) : '') : medicationChart.doseExtras(medication)}${errorBox('dose-error')}</form>`, footer('dose-form', 'Save'), 'Medication administration');
  syncDoseForm();
  if (late && !given && order.status === 'Completed') {
    // The current time is outside this course. Require the actual time from the administration record.
    dialog.querySelector('#dose-time').value = '';
    dialog.querySelector('#dose-reason').required = true;
    showDoseOverlap();
  }
}
// The time applies to giving, moving or interrupting a dose. An interruption defaults to now.
function syncDoseForm() {
  const form = dialog.querySelector('#dose-form'), action = dialog.querySelector('#dose-action').value, dose = findDose(form.dataset.doseMed, form.dataset.dose);
  const interruption = ['pause', 'resume', 'complete', 'stop'].includes(action);
  dialog.querySelector('#dose-time-field').hidden = !interruption && !['given', 'rescheduled'].includes(action);
  const condition = form.querySelector('#dose-condition-check');
  if (condition) condition.hidden = action !== 'given';
  const restart = form.querySelector('#dose-restart');
  if (restart) {
    restart.hidden = action !== 'resume';
    dialog.querySelector('button[form="dose-form"]').disabled = action === 'resume' && restart.dataset.allowed === 'false';
  }
  // SIM13 4N1: skipping is how the nurse asks the prescriber to review, e.g. for a route change.
  dialog.querySelector('#dose-skip-note').hidden = action !== 'skipped';
  const now = Date.parse(model.getDemoNow()), effective = interruption || !dose ? now : Date.parse(dose.effectiveAt);
  // SIM16 0d: giving a planned dose before its time is how a first dose is given now, from earlyDoseHours before it.
  const early = dialog.querySelector('#dose-early-note'), from = effective - model.earlyDoseHours * 3600000;
  early.hidden = action !== 'given' || effective <= now;
  if (from > now) early.textContent = t('The {time} dose can be recorded from {from}. Record an earlier dose on an overdue time, or ask the prescriber for a one-time dose.', { time: time(effective), from: time(from) });
  // An interruption needs a reason, so the details field is the reason itself.
  const reason = dialog.querySelector('#dose-reason'), label = reason.closest('label').firstChild;
  reason.dataset.label ??= label.textContent;
  reason.required = ['pause', 'resume', 'stop'].includes(action);
  label.textContent = reason.required ? t('Reason') : reason.dataset.label;
  // A move defaults to an hour earlier (not before now); a given dose to its planned time, or now for a dose given early (SIM14 4P4)
  // or more than 30 minutes late (SIM17 2d), so a late dose is not recorded as on time.
  dialog.querySelector('#dose-time').value = formatInputTime(action === 'rescheduled' ? Math.max(effective - 3600000, now) : effective < now - 1800000 ? now : Math.min(now, effective));
  showDoseOverlap();
}
function showDoseOverlap() {
  const form = dialog.querySelector('#dose-form');
  const message = form.querySelector('#dose-overlap'), action = form.querySelector('#dose-action').value;
  message.hidden = true;
  if (!['given', 'resume'].includes(action)) return;
  const medication = record().medications.find(item => item.id === form.dataset.doseMed);
  if (!medication) return;
  let at, endTime;
  try {
    at = Date.parse(readInputTime('#dose-time'));
    if (form.querySelector('#dose-end')) endTime = readInputTime('#dose-end');
  } catch { return; }
  const adjacent = action === 'given' && model.shortenedInterval(record(), medication, findDose(medication.id, form.dataset.dose), at);
  if (adjacent) {
    message.textContent = adjacent.previous ? t('Shorter interval than prescribed. Previous dose given at {time}. Check timing.', { time: stamp(adjacent.previous) })
      : adjacent.given ? t('Shorter interval than prescribed. Next dose already given at {time}. Check timing.', { time: stamp(adjacent.next) })
        : t('Shorter interval than prescribed. Next dose scheduled for {time}. Check timing.', { time: stamp(adjacent.next) });
    message.hidden = false;
  }
  if (medication.route !== 'IV') return;
  const restart = action === 'resume' ? findDose(medication.id, form.dataset.dose)?.record : null;
  const conflict = model.timedDoseConflict(record(), medication, at, restart, endTime);
  const overlap = restart && model.nextTimedOverlap(record(), medication, restart, at);
  if (!conflict && !overlap) return;
  message.textContent = conflict
    ? t('Another IV dose of this medicine overlaps or is paused. Check the administration times with the prescriber.') + (conflict.endTime ? ' ' + medicationChart.doseEndLabel(conflict, stamp(conflict.endTime)) : '')
    : t('The next dose at {next} is before the expected end at {end}. Ask the prescriber to review the next dose.', { next: stamp(overlap.next), end: stamp(overlap.end) });
  message.hidden = false;
}
function saveDose() {
  const form = dialog.querySelector('#dose-form'), action = dialog.querySelector('#dose-action').value, notice = dialog.querySelector('#dose-error');
  try {
    const body = { patientId: state.patientId, medicationId: form.dataset.doseMed, doseId: form.dataset.dose, action, reason: dialog.querySelector('#dose-reason').value };
    const interruption = ['pause', 'resume', 'complete', 'stop'].includes(action);
    if (interruption || ['given', 'rescheduled'].includes(action)) body.time = readInputTime('#dose-time');
    if (interruption || form.dataset.version) body.timingVersion = form.dataset.version;
    if (['given', 'resume'].includes(action)) Object.assign(body, medicationChart.administrationValues());
    if (!interruption) body.reasonCode = dialog.querySelector('#dose-reason-code')?.value || '';
    if (['skipped', 'rescheduled'].includes(action) && !body.reason && body.reasonCode && body.reasonCode !== 'Other') body.reason = body.reasonCode;
    if (action === 'given' && medicationChart.doseBarcode()) body.barcode = medicationChart.doseBarcode();
    model.updateDose(record(), body);
    saveChange('doses', body, t({ given: 'Dose recorded as given.', skipped: 'Dose recorded as skipped.', rescheduled: 'Dose moved.', planned: 'Dose reset to planned.', pause: 'Dose paused.', resume: 'Dose resumed.', complete: 'Dose completion recorded.', stop: 'Dose stopped early.' }[action]), { errorId: 'dose-error' });
  } catch (error) { notice.textContent = t(error.message); notice.hidden = false; }
}
function patientContext() {
  return `<section class="panel"><div class="panel-header"><h2>${h(t("Patient context"))}</h2></div><div class="panel-body stack"><div class="eyebrow">${h(t("Allergies"))}</div><p class="small">${realAllergies(person()).map(r).join('<br>') || medicationChart.allergyText(person())}</p><div class="eyebrow">${h(t("Recorded history"))}</div><p class="small muted">${person().conditions.map(r).join('<br>')}</p><div class="note-meta">${h(t("Responsible clinician"))}<br>${h(person().clinician)}</div></div></section>`;
}

function changes() {
  const { yesterday, pairs } = changesSinceYesterday(record().observations);
  const title = heading('Changes since yesterday', t('Exact result differences from the latest sample on {date}.', { date: dayLabel(yesterday, { year: 'numeric' }) }));
  const items = pairs.map(({ test, previous, current }) => {
    const difference = Number((current.value - previous.value).toFixed(2));
    return `<button class="change-item" data-source="${h(current.id)}"><span class="change-symbol">${difference > 0 ? '+' : difference < 0 ? '−' : '='}</span><div><strong>${r(test.shortLabel)}: ${resultNumber(previous.value, previous.decimals, num)} → ${resultNumber(current.value, current.decimals, num)} ${h(test.unit)}</strong><p>${h(difference === 0 ? t('Unchanged') : t('Difference {value} {unit}', { value: `${difference > 0 ? '+' : ''}${num(difference)}`, unit: test.unit }))} · ${stamp(previous.time)} ${h(t("to"))} ${stamp(current.time)}</p></div></button>`;
  });
  return title + `<div class="change-list">${items.join('') || `<p class="empty">${h(t('No paired samples since yesterday.'))}</p>`}</div><p class="disclaimer">${h(t("Differences are calculated directly from recorded samples. They do not imply a diagnosis or treatment effect."))}</p>`;
}

function reportCard(report) {
  return `<article class="report-card"><div class="row"><span class="modality">${modalityCode(report.modality)}</span><div class="grow"><h3>${r(report.title)}</h3><div class="report-time">${stamp(report.time)} · ${r(report.modality)}</div></div><span class="badge teal">${r(report.status)}</span></div><div class="report-block"><div class="eyebrow">${h(t("Indication"))}</div>${richText(recordText(report.indication))}</div>${report.technique ? `<div class="report-block"><div class="eyebrow">${h(t('Technique'))}</div>${richText(report.technique)}</div>` : ''}<div class="report-block"><div class="eyebrow">${h(t("Findings"))}</div>${richText(recordText(report.findings))}</div><div class="report-block"><div class="eyebrow">${h(t("Impression · recorded report"))}</div>${richText(recordText(report.impression))}</div>${imagingReportExtras(report)}<div class="note-meta">${r(report.author)}</div></article>`;
}
const imagingFor = id => filterImaging(record().imaging, id).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
function radiology() {
  const reports = imagingFor(state.encounterId);
  const current = state.compare && imagingFor(state.compare.current.id);
  const prior = state.compare && imagingFor(state.compare.previous.id);
  const comparable = state.compare && current.length && prior.length;
  const content = comparable ? `<section class="panel"><div class="panel-header"><h2>${h(t("Current and previous examination"))}</h2><span class="badge neutral">${h(t("Source reports"))}</span></div><div class="report-comparison">${reportCard(current[0])}${reportCard(prior.find(item => item.modality === current[0].modality) || prior[0])}</div></section>` : `${imagingOrdersPanel()}<section class="panel"><div class="panel-header"><div><h2>${h(t("Examinations"))}</h2><p>${reports.length} ${h(t("reports in this chart"))}</p></div><span class="badge neutral">${h(t("Reports only"))}</span></div>${reports.map(reportCard).join('') || `<p class="empty">${h(t("No imaging reports recorded for this patient."))}</p>`}</section>${imagingTrends(reports)}`;
  return heading('Imaging reports', 'Read original reports and compare examinations in context.', imagingControls() + compareControl()) + `<div class="workspace-grid"><div class="workspace-main">${content}<p class="disclaimer">${h(t("Synthetic report text. Orders and reports stay on the local demo server; images open in a placeholder viewer, not a real PACS."))}</p></div><aside class="context-rail">${patientContext()}<section class="panel"><div class="panel-header"><h2>${h(t("Connected chart"))}</h2></div><div class="panel-body"><button class="text-button" data-action="liver-trends">${h(t("Show laboratory trends"))}</button></div></section></aside></div>`;
}

function ward() {
  if (!state.wardId) return heading('Ward beds', '', wardPicker('ward-filter', null, 'Ward', state.currentUser));
  // SIM16: staff of a unit without beds (Radiology) see the first ward here; their own unit still sets access and work lists.
  selectWard(viewableWard(state.wardId, state.currentUser));
  const title = () => inpatientHeading(state.wardId, getWardBeds(state.wardId, state.wardRecords || [], state.bedStatuses), state.currentUser);
  if (state.wardMode === 'all') return title() + `<section class="panel"><div class="panel-header"><h2>${h(t("All patients"))}</h2><button class="text-button" data-ward="map">${h(t("Ward layout"))}</button></div><div class="table-scroll"><table><thead><tr><th>${h(t("Patient"))}</th><th>${h(t("Location"))}</th><th>${h(t("Record"))}</th></tr></thead><tbody>` + (state.wardRecords || []).map(item => `<tr><td>${item.wardRestricted || item.restricted ? h(t('Occupied')) : `<button class="source-link" data-patient="${h(item.patient.id)}" aria-label="${h(t('Open {patient} chart', { patient: item.patient.name }))}">${h(item.patient.name)}</button>`}</td><td>${r(item.patient.location.setting)} / ${h(locationText(item.patient))}</td><td>${item.wardRestricted || item.restricted ? '–' : h(item.patient.id)}</td></tr>`).join('') + '</tbody></table></div></section>';
  if (['overview', 'calendar'].includes(state.wardMode)) return title() + renderBedView(state.wardMode);
  const incoming = (state.incomingTransfers || []).filter(item => item.wardId === state.wardId)
    .map(item => `<span class="badge amber">${h(t('Incoming transfer'))} · ${stamp(item.at)}${item.name ? ' · ' + h(item.name) : ''}</span>`);
  for (const booking of state.wardBookings || []) {
    if (booking.expectedAt && booking.ward === wardById(state.wardId)?.label && booking.status === 'Booked' && booking.to > model.today()) {
      incoming.push(`<span class="badge amber">${h(t('Expected newborn'))} · ${stamp(booking.expectedAt)} · ${h(t('Bed {number}', { number: booking.bed }))}${booking.anonymous ? '' : ' · ' + h(booking.patientName)}</span>`);
    }
  }
  const now = model.getDemoNow();
  const waitInfo = id => bedWait(recordsById.get(id), state.bedPlans, isolationWarning(id), now);
  return (incoming.length ? `<div class="row wrap">${incoming.join('')}</div>` : '') + renderWardWorkspace({ records: state.wardRecords || [], patientId: state.patientId, departmentId: state.departmentId, wardId: state.wardId, mode: state.wardMode, h, bedStatuses: state.bedStatuses, user: state.currentUser, decorate: bedMarks, service: bedService, waitInfo, capacity: capacityPanel, extraModes: wardModeButtons(state.wardMode) + flowButton(), canOpen: canUseWorkspace(state.currentUser, 'clinician'), edit: Boolean(state.planEdit) });
}


function setTaskScope(scope) {
  state.taskScope = scope;
  resetTaskFilters(scope === 'ward' ? wardById(state.currentUser.wardCover?.wardId || state.currentUser.wardId)?.label : '');
}
function taskScopeControls(scope, nursing = false) {
  const choices = nursing ? [...taskScopes, ['all', 'All inpatients']] : taskScopes;
  const icons = { assigned: 'clipboard', mine: 'person', ward: 'bed', all: 'list' };
  return viewTabs('task-scope', choices.map(([id, label]) => [id, label, icons[id]]), scope, 'Task list scope');
}
function scopedTasks() {
  const user = state.currentUser, scope = state.taskScope;
  const mine = scope === 'mine' ? new Set(patientListRows(records, { scope, user, staffId: user.id }, careContext()).map(row => row.record.patient.id)) : null;
  return state.tasks.filter(task => {
    if (task.status !== 'open' && !state.showCompletedTasks) return false;
    const source = recordsById.get(task.patientId);
    if (!source || source.restricted) return false;
    if (mine) return mine.has(task.patientId);
    if (scope === 'ward') return !source.wardRestricted && source.patient.location.ward === taskWard();
    return task.assignedTo === user.id;
  });
}
function workTasks() {
  const assigned = scopedTasks().filter(task => !task.routedConsultation);
  return heading(state.careView === 'worklist' ? 'Worklist' : 'Tasks', '', `<button class="secondary-button" data-action="completed-tasks" aria-pressed="${state.showCompletedTasks}">${h(t('Show completed'))}</button>`, taskScopeControls(state.taskScope || 'assigned')) + consultationPanel(referralContext(), records) + assignedTasksPanel(assigned) + (state.careView === 'tasks' ? requestedReferralsPanel(referralContext(), id => records.find(item => item.patient.id === id)?.patient.name || id) : '') + medicationChart.medicationTasks() + acknowledgementTasks(labContext()) + caseNoticesBlock() + specialtyTasksBlock() + ordersTaskBlock() + preventionTasks();
}
const clinicalWorkContext = () => ({ records, state, user: state.currentUser, now: model.getDemoNow(), stamp, ward: workingRoleFor(state.currentUser) === 'nurse' ? taskWard() : '' });
function showClinicalWork(id) {
  const item = clinicalWorkItems(clinicalWorkContext()).find(item => item.id === id);
  if (!item || saving) return;
  const action = item.action;
  if (action.kind === 'observation') return showVitals(action.sourceId, { patientId: item.patientId, encounterId: item.encounterId });
  openChart(item.patientId, null, false, item.encounterId, false, null, () => showOpenedWork(item, action));
}
function showOpenedWork(item, action) {
  if (action.kind === 'note') return showNote(action.sourceId);
  // SIM13 1S1: the reply goes back to the sender about the same patient.
  if (action.kind === 'message') return openTeamMessage(state.teamwork.messages.find(row => row.id === action.sourceId));
  if (action.kind === 'result') return handleLabClick({ dataset: { acknowledge: `${action.sourceType}|${action.sourceId}` } }, labContext());
  if (action.kind === 'referral') return handleReferralClick({ dataset: { referral: action.sourceId } }, referralContext());
  if (action.kind === 'pending-result') { if (action.orderId) return showOrderDetail('laboratory', action.orderId); if (action.eventId) return showCareEvent(action.eventId); return; }
  if (action.kind === 'specimen') return showCollect(action.sourceId);
  if (action.kind === 'portal') { setCareView('exchange'); render(); return; }
  if (action.kind === 'dose') return showDose(action.medicationId, action.sourceId);
  if (action.kind === 'infusion') return showInfusion(action.medicationId);
  if (action.kind === 'arrival') return action.bookingId ? showBooking(action.bookingId) : showAppointment(action.sourceId);
  if (action.kind === 'task') {
    const task = state.tasks.find(task => task.id === action.sourceId && (task.assignedTo === state.currentUser.id || escalatedTo(task, state.currentUser)) && task.status === 'open');
    if (!task) return;
    if (task.careTransitionId) return showTransition(task.careTransitionId);
    const observation = taskObservation(task);
    if (observation) return openSpecialty(observation.id);
    if (task.specialtyObservationId) return;
    if (task.assignedTo !== state.currentUser.id) {
      return openDialog(task.label, `${patientIdentity()}${richText(task.body || '')}<p>${h(t('Owner'))} · ${h(item.owner)} · ${stamp(task.dueAt)}</p>`, '', 'Care tasks');
    }
    if (task.escalationId && openEscalationResponse(task.escalationId, task.patientId)) return;
    // A pharmacist recommendation is answered from its task; answering closes the task.
    const intervention = task.id.match(/^TASK-(INT-\d+)/)?.[1];
    // SIM12 4I3/4I9: a consultation asked as a task is answered with a consultation note; completing the task tells the requester.
    const consultable = task.assignedById && task.assignedById !== state.currentUser.id && writableDocumentTypes().some(type => type.id === 'consultation');
    const complete = task.kind === 'score' ? '' : effectTaskButton(task) || (intervention ? `<button class="secondary-button" data-mc-response="${h(intervention)}">${h(t('Respond'))}</button>` : '') + `<button class="primary-button" data-task-complete="${h(task.id)}">${h(t('Complete task'))}</button>`;
    // SIM12 4I11: an alert-organism task opens the register entry for its culture.
    const register = task.id.startsWith('TASK-ALERT-') ? registerLink(task.resultId) : '';
    return openDialog(task.label, `${patientIdentity()}<div data-clinical-task="${h(task.id)}">${richText(task.body || '')}${register ? `<div class="row wrap">${register}</div>` : ''}<p class="small muted">${h(t('Owner'))}: ${h(item.owner)}${task.assignedBy ? ` · ${h(t('Requested by {name}', { name: task.assignedBy }))}` : ''}${task.dueAt ? ` · ${h(t('Due'))}: ${stamp(task.dueAt)}` : ''}</p>${taskNeedsOutcome(task) ? taskOutcomeField() : ''}<div class="row wrap">${taskControls(task)}${theatreAlertReview(task)}</div></div>`, (consultable ? `<button class="secondary-button" data-task-consult="${h(task.id)}">${h(t('Write consultation note'))}</button>` : '') + complete, 'Care tasks');
  }
}
const taskObservation = task => observerOrderForTask(task, recordsById.get(task.patientId));
// Older calls have no reliable operation ID. Let a clinician review and withdraw one explicitly.
function theatreAlertReview(task) {
  if (task.status !== 'open' || task.operationId || !['Emergency operation: anaesthetist called', 'Emergency procedure: you are called in', 'Operation plan changed'].includes(task.label)) return '';
  const me = state.currentUser;
  if (!['doctor', 'resident'].includes(me.role) && ![task.assignedTo, task.assignedById].includes(me.id)) return '';
  return `<button class="text-button" data-review-call="${h(task.id)}">${h(t('Review unlinked theatre alert'))}</button>`;
}

function reviewTheatreAlert(task) {
  if (!task || !theatreAlertReview(task)) return;
  const patient = recordsById.get(task.patientId)?.patient;
  const cases = (state.orIcu?.operations || []).filter(op => op.patientId === task.patientId);
  openDialog('Review unlinked theatre alert', `<form id="review-call" class="stack">
    <strong>${h(patient?.name || task.patientId)} · ${r(task.label)} · ${stamp(task.dueAt)}</strong>
    ${richText(recordText(task.body))}<p>${h(t('Check the operation and team before withdrawing this alert. It will be recorded as cancelled.'))}</p>
    ${cases.map(op => `<div class="small">${h(op.id)} · ${r(op.label)} · ${r(op.status)} · ${stamp(op.completedAt || op.start || op.requestedAt)}</div>`).join('')}
    ${field('Reason', '<input id="withdraw-call-reason" required maxlength="200"/>')}${errorBox()}</form>`, footer('review-call', 'Withdraw alert'));
  dialog.querySelector('#review-call').addEventListener('submit', event => {
    event.preventDefault();
    saveChange('tasks/' + encodeURIComponent(task.id) + '/cancel', { expectedVersion: task.version, reason: dialog.querySelector('#withdraw-call-reason').value.trim() }, 'Theatre alert withdrawn.', { errorId: 'dialog-error' });
  });
}

function taskDescription(task) {
  if (task.operationAlert && task.status === 'Cancelled') return `${richText(recordText(task.body))}<p>${h(t('Cancelled'))} · ${r(task.cancelReason)}</p>`;
  const observation = taskObservation(task);
  if (!observation) return richText(task.referralId ? task.body : recordText(task.body));
  const { observationLevel, observationMinutes, reason } = observation.values;
  const details = [observationLevel && t(observationLevel), observationMinutes && t('{count} min', { count: number(observationMinutes) })].filter(Boolean).join(' · ');
  return `${details ? `<div>${h(details)}</div>` : ''}<div class="epi-text">${h(reason)}</div>`;
}
// An open effect-evaluation task opens its as-needed dose, where the evaluation is written; saving it completes the task.
const effectTaskButton = task => { const doseId = task.status === 'open' && task.id.startsWith('TASK-EFFECT-') ? task.id.slice('TASK-EFFECT-'.length) : null; return doseId ? `<button class="primary-button" data-dose="${h(doseId)}" data-dose-med="${h(doseId.split('@prn@')[0])}" data-dose-patient="${h(task.patientId)}">${h(t('Evaluate effect'))}</button>` : ''; };
// SIM14 5N9: a high-priority request is completed with what was found and done; the requester sees it in the task.
const taskOutcomeField = () => `<label class="field">${h(t('Outcome'))}<textarea id="task-outcome" rows="2" maxlength="300" required placeholder="${h(t('What was assessed and done'))}"></textarea></label>${errorBox()}`;
function showTaskOutcome(task) {
  const patient = records.find(item => item.patient.id === task.patientId)?.patient;
  openDialog(task.label, `<div data-clinical-task="${h(task.id)}"><p class="small muted">${h(patient?.name || '')}${task.assignedBy ? ` · ${h(t('Requested by {name}', { name: task.assignedBy }))}` : ''}${task.dueAt ? ` · ${h(t('Due'))}: ${stamp(task.dueAt)}` : ''}</p>${richText(recordText(task.body || ''))}${taskOutcomeField()}</div>`, `<button class="primary-button" data-task-complete="${h(task.id)}">${h(t('Complete task'))}</button>`, 'Care tasks');
  dialog.querySelector('#task-outcome').focus();
}
// SIM14 2O3, 3N2: an unread urgent message or an overdue high-priority task stays in view wherever its recipient works.
function urgentWorkBanner() {
  const me = state.currentUser?.id, now = Date.parse(model.getDemoNow());
  const overdue = task => (task.assignedTo === me || escalatedTo(task, state.currentUser)) && task.status === 'open' && task.priority === 'High' && Date.parse(task.dueAt) < now;
  if (state.role !== 'clinician' || !me || (!(state.teamwork?.messages || []).some(row => (row.recipientId === me || escalatedTo(row, state.currentUser)) && row.urgent && !row.readAt) && !state.tasks.some(overdue))) return '';
  const items = clinicalWorkItems(clinicalWorkContext()).filter(item => item.critical && (item.kind === 'message' || item.kind === 'task' && Date.parse(item.dueAt) < now));
  return items.length ? `<div class="feedback warning critical-banner" role="status"><span><strong>${h(t('Urgent work waiting'))}</strong></span>${items.map(item => `<button class="secondary-button" data-clinical-work="${h(item.id)}">${h(item.patientName)} · ${item.kind === 'message' ? h(t('Urgent message from {name}', { name: item.detail || '' })) : r(item.label)} · ${item.kind === 'task' ? `${h(t('Overdue'))}: ${stamp(item.dueAt)}` : h(workWaitingText(item.startedAt))}</button>`).join('')}</div>` : '';
}
// SIM13 4D4/5W1: a dated doctor's task set by a colleague or oneself (e.g. "start apixaban if Saturday's CT is clear") shows in the
// chart from its day until done, for whoever opens the chart (the weekend doctor too).
function dueTasksBanner() {
  const end = Date.parse(model.tallinnTimeToISO(model.addDays(model.tallinnDate(model.getDemoNow()), 1) + 'T00:00'));
  const due = state.tasks.filter(task => task.patientId === state.patientId && task.kind === 'review' && task.assignedById && task.status === 'open' && Date.parse(task.dueAt) < end);
  return due.length ? `<div class="feedback warning critical-banner" role="status"><span><strong>${h(t('Doctor tasks due'))}</strong> · ${due.map(task => `${r(task.label)} · ${stamp(task.dueAt)} · ${h(state.demoUsers.find(person => person.id === task.assignedTo)?.name || '')}`).join('; ')}</span></div>` : '';
}
// Broader scopes include colleagues' tasks for context. Only the assignee gets task actions.
function assignedTasksPanel(assigned) {
  const items = nextOccurrences(arrangeTasks(assigned));
  return `<section class="panel">${taskToolbar(assigned)}<div class="work-task-list">${items.map(task => {
    const patient = records.find(item => item.patient.id === task.patientId)?.patient;
    const own = task.assignedTo === state.currentUser.id;
    const assignee = state.demoUsers.find(person => person.id === task.assignedTo)?.name || t('Unassigned');
    return `<article class="work-task ${task.status !== 'open' ? 'completed' : ''}"><div>${own ? taskControls(task) : ''}<strong>${r(task.label)}</strong><p><button class="source-link" data-patient="${h(task.patientId)}">${h(patient?.name)}</button> · ${r(patient?.location.ward || patient?.location.clinic)} · ${stamp(task.dueAt)}${task.later ? ` · ${h(t('{count} later occurrences', { count: task.later }))}${task.kind === 'score' ? ' · ' + h(t('Next assessment due {time}', { time: stamp(task.nextDueAt) })) : ''}` : ''}</p><div class="small muted">${taskDescription(task)}</div>${task.outcome ? `<p class="small">${h(t('Outcome'))}: ${h(recordText(task.outcome))}</p>` : ''}</div><div class="work-task-actions">${theatreAlertReview(task)}${!own ? `<span class="muted small">${h(assignee)}</span>` : task.referralId ? referralTaskActions(task, referralContext()) : `<button class="text-button" data-history="${h(task.id)}" data-history-type="task" data-history-patient="${h(task.patientId)}">${h(t('Revision history'))}</button>${effectTaskButton(task) || (task.careTransitionId || task.specialtyObservationId || taskObservation(task) || task.kind === 'score' || task.status === 'Cancelled' || (task.status === 'done' && ['anaesthetist', 'call', 'plan'].includes(task.operationAlert)) ? '' : `<button class="secondary-button" data-task-${task.status === 'open' ? 'complete' : 'reopen'}="${h(task.id)}">${h(t(task.status === 'open' ? 'Complete task' : 'Reopen task'))}</button>`)}`}</div></article>`;
  }).join('') || `<p class="empty">${h(t('No open work items.'))}</p>`}</div></section>`;
}
async function updateTask(id, action, outcome) {
  const task = state.tasks.find(item => item.id === id);
  if (!task || saving) return;
  saving = true;
  try { applyWorkspace(await api(`tasks/${encodeURIComponent(id)}/${action}`, { expectedVersion: task.version, ...(outcome ? { outcome } : {}) })); feedback(action === 'complete' ? 'Task completed.' : 'Task reopened.'); }
  catch (error) {
    if (error.status === 409) { try { applyWorkspace(await api('workspace')); } catch {} }
    feedback(error.message, true);
  } finally { saving = false; render(); }
}

const careContext = () => ({ teams: state.teams, assignments: state.assignments, outpatient: state.outpatient, orIcu: state.orIcu, tasks: state.tasks, teamwork: state.teamwork, imagingOrders: state.imagingOrders, staffUpdates: state.staffUpdates, orders: state.orders, referrals: state.referrals });
const referralContext = () => ({ state, records: () => records, render, record, h, t, r, stamp, icon, openDialog, saveChange, patientIdentity, showNoteComposer, dialog });
const labContext = () => ({ ...state, records, item: pendingStaffItem, dialog, openDialog, saveChange, timeField, readInputTime, patientIdentity, h, num, stamp, imagingSources: imagingSources(), showStaffItem, saveStaffItem, dismissFeedback,
  // SIM17 ACK-BACK: acknowledging a result opened from another card (the discharge review) returns to it.
  back: () => dialogParents.length ? backDialog() : closeDialog() });
const staffRole = person => (person.roles || [person.role]).map(id => roleLabel(id, state.roles)).join(', ');
const staffList = people => people.map(person => `<span class="patient-staff-name">${h(person.name)}</span>`).join('') || `<span class="muted">${h(t("Unassigned"))}</span>`;
// Treatment limitation marker for lists and task cards (decision details are in the chart header).
// Another record with the same name: a warning to check the birth date and personal code.
const namesakeBadge = patient => records.some(item => item.patient.id !== patient.id && item.patient.name.toLowerCase() === patient.name.toLowerCase()) ? ` <span class="badge amber">${h(t('Same name as another patient: check the birth date and code'))}${patient.dob ? ' · ' + h(t('Born {date}', { date: date(patient.dob + 'T12:00:00Z', { year: 'numeric' }) })) : ''}</span>` : '';
const limitsBadge = patient => limitsLabel(patient) ? ` <span class="badge red" title="${h(t('Treatment limitations'))}">${h([limitsLabel(patient), limitsDecision(patient)].filter(Boolean).join(' · '))}</span>` : '';
const patientColumnChoices = [['location', 'Location'], ['doctor', 'Doctor'], ['nurse', 'Nurse'], ['teams', 'Teams'], ['diagnosis', 'Primary diagnosis'], ['news', 'NEWS2 / PEWS'], ['tasks', 'Open tasks'], ['tests', 'Completed tests']];
// View preferences live in the user's profile on the server, so they follow the user to another computer.
const preferences = () => state.currentUser?.preferences || {};
// Charts render immediately. A subsequent shortcut change must follow the
// opening on the server, or a late opening can undo a removal.
const pendingOpenings = new Set();
async function waitForOpenings() {
  const session = privacy.id, hospital = state.hospitalId;
  await Promise.allSettled(pendingOpenings);
  return session === privacy.id && hospital === state.hospitalId && !privacy.ending;
}
async function savePreferences(patch) {
  if (patch.favourites && pendingOpenings.size && !await waitForOpenings()) return false;
  try { applyWorkspace(await api('profile/preferences', patch, 'PUT')); render(); return true; }
  catch (error) { if (!showError(error, 'shortcut-error')) feedback(error.message, true); return false; }
}
// Only patient pins are used; the next save also drops legacy work-area pins.
const favourites = () => (preferences().favourites || []).filter(item => item.kind === 'patient');
const isFavourite = (kind, id) => favourites().some(item => item.kind === kind && item.id === id);
function toggleFavourite(kind, id) {
  savePreferences({ favourites: isFavourite(kind, id) ? favourites().filter(item => !(item.kind === kind && item.id === id)) : [...favourites(), { kind, id }] });
}
const favouriteButton = (kind, id, name) => { const pinned = isFavourite(kind, id), label = t(pinned ? 'Remove {name} from favourites' : 'Add {name} to favourites', { name }); return `<button class="icon-button favourite-toggle" data-favourite="${kind}|${h(id)}" aria-pressed="${pinned}" aria-label="${h(label)}" title="${h(label)}">${pinned ? '★' : '☆'}</button>`; };
const favouritePatients = () => favourites().map(item => recordsById.get(item.id)).filter(Boolean);
// SIM12 3W8: from a work list (Tasks, Patients…) one click returns to the chart that was open.
function lastChartNavigation() {
  const last = recordsById.get(state.lastChartPatientId);
  const patient = !patientHeaderShown() && !last?.restricted && last?.patient;
  return patient ? `<nav class="workarea-nav" aria-label="${h(t('Open chart'))}"><button data-patient="${h(patient.id)}" title="${h(t('Open {name} chart', { name: patient.name }))}" aria-label="${h(t('Open {name} chart', { name: patient.name }))}">${icon('people')}<span class="sidebar-text">${h(patient.name)}</span></button></nav>` : '';
}
function patientShortcutsNavigation() {
  const count = favouritePatients().length, recent = state.recentChartIds.length > 0;
  if (!count && !recent) return '';
  const label = h(t('Favourites and recent patients'));
  return `<nav class="workarea-nav favourites-nav" aria-label="${h(t('Patient shortcuts'))}">
    <button data-action="favourite-patients" aria-haspopup="dialog" title="${label}" aria-label="${label}">
      ${icon('star')}<span class="sidebar-text">${label}</span>
      ${count ? `<small class="work-count" title="${h(t('Favourite patients ({count})', { count }))}">${count}</small>` : ''}
    </button></nav>`;
}
function chartShortcut(patient) {
  const [name, ...details] = patientLabelParts(patient);
  return `<button class="encounter-item" data-patient="${h(patient.id)}"><strong>${h(name)}</strong><span class="small muted">${details.map(value => `<span>${h(value)}</span>`).join(' · ')}</span></button>`;
}
function removeShortcutButton(patient, kind) {
  const label = h(t(kind === 'recent' ? 'Remove {name} from recent patients' : 'Remove {name} from favourites', { name: patient.name }));
  return `<button type="button" class="icon-button" data-remove-shortcut="${kind}" data-id="${h(patient.id)}" title="${label}" aria-label="${label}">${icon('close')}</button>`;
}
function favouriteRow(patient, note) {
  const label = h(t('Note for {name}', { name: patient.name }));
  return `<div class="favourite-patient">${chartShortcut(patient)}
    <button type="button" class="icon-button" data-favourite-note-edit title="${label}" aria-label="${label}">${icon('edit')}</button>
    ${removeShortcutButton(patient, 'favourite')}
    ${note ? `<p class="favourite-note-text">${h(note)}</p>` : ''}
    <input type="text" class="favourite-note" data-favourite-note="${h(patient.id)}" value="${h(note)}" maxlength="120" hidden placeholder="${h(t('Note, e.g. why this patient is pinned'))}" aria-label="${label}"></div>`;
}
const recentPageSize = 20;
function showRecentPage(start) {
  const section = dialog.querySelector('#recent-patients');
  const ids = state.recentChartIds, count = ids.length;
  const list = section.querySelector('.encounter-list');
  const shown = ids.slice(start, start + recentPageSize);
  section.dataset.start = start;
  list.innerHTML = shown.map(id => {
    const patient = recordsById.get(id).patient;
    return `<div class="recent-patient">${chartShortcut(patient)}${removeShortcutButton(patient, 'recent')}</div>`;
  }).join('');
  list.scrollTop = 0;
  const pager = section.querySelector('.recent-pages');
  if (!pager) return;
  pager.querySelector('[role="status"]').textContent = t('{from}–{to} of {count}', { from: start + 1, to: start + shown.length, count });
  for (const button of pager.querySelectorAll('button')) {
    const offset = start + Number(button.dataset.step) * recentPageSize;
    button.dataset.recentPage = offset;
    button.disabled = offset < 0 || offset >= count;
  }
}
function showPatientShortcuts(start = 0) {
  const notes = Object.fromEntries(favourites().map(item => [item.id, item.note || '']));
  const pinned = favouritePatients().map(({ patient }) => favouriteRow(patient, notes[patient.id])).join('');
  const recent = state.recentChartIds.length, both = Boolean(pinned && recent);
  const pageButton = (step, label) => `<button class="icon-button" data-step="${step}" title="${h(label)}" aria-label="${h(label)}">${icon('chevronDown')}</button>`;
  const pager = recent > recentPageSize ? `<div class="recent-pages">${pageButton(-1, t('Previous'))}<span role="status"></span>${pageButton(1, t('Next'))}</div>` : '';
  const heading = (title, symbol, controls = '') => {
    if (!both && !controls) return '';
    const label = both ? `<h3>${icon(symbol)}${h(t(title))}</h3>` : '';
    return `<div class="shortcut-heading">${label}${controls}</div>`;
  };
  const favouritesList = pinned ? `<section aria-label="${h(t('Favourite patients'))}">
    ${heading('Favourite patients', 'star')}<div class="encounter-list">${pinned}</div></section>` : '';
  const recentList = recent ? `<section id="recent-patients" aria-label="${h(t('Recent patients'))}">
    ${heading('Recent patients', 'clock', pager)}<div class="encounter-list"></div></section>` : '';
  if (!pinned && !recent) return closeDialog();
  openDialog(both ? 'Patient shortcuts' : pinned ? 'Favourite patients' : 'Recent patients',
    `<div class="patient-shortcuts">${favouritesList}${recentList}</div>${errorBox('shortcut-error')}`, '', '', showPatientShortcuts);
  if (recent) showRecentPage(Math.min(start, Math.floor((recent - 1) / recentPageSize) * recentPageSize));
}
async function removeShortcut(button) {
  const { removeShortcut: kind, id } = button.dataset;
  const card = currentDialog, start = Number(dialog.querySelector('#recent-patients')?.dataset.start || 0);
  const selector = `[data-remove-shortcut="${kind}"]`;
  const index = [...dialog.querySelectorAll(selector)].indexOf(button);
  const positions = [...dialog.querySelectorAll('.encounter-list')].map(list => list.scrollTop);
  const controls = dialog.querySelectorAll('.patient-shortcuts button:enabled');
  for (const control of controls) control.disabled = true;
  try {
    if (card.noteSave && !await card.noteSave) return;
    if (currentDialog !== card) return;
    if (kind === 'recent') {
      if (pendingOpenings.size && !await waitForOpenings()) return;
      const { session } = await api('profile/recent-charts', { remove: id }, 'PUT');
      if (!privacy.accept(session)) return;
      state.recentChartIds = state.recentChartIds.filter(value => value !== id);
      render();
    } else if (!await savePreferences({ favourites: favourites().filter(item => item.id !== id) })) return;
    if (currentDialog !== card) return;
    showPatientShortcuts(start);
    const lists = [...dialog.querySelectorAll('.encounter-list')];
    if (lists.length === positions.length) lists.forEach((list, i) => { list.scrollTop = positions[i]; });
    const remaining = dialog.querySelectorAll(selector);
    remaining[Math.min(index, remaining.length - 1)]?.focus();
  } catch (error) {
    if (currentDialog === card) showError(error, 'shortcut-error');
  } finally {
    for (const control of controls) control.disabled = false;
  }
}
function patientColumns() {
  const saved = preferences().patientColumns;
  return Array.isArray(saved) ? saved.filter(id => patientColumnChoices.some(([known]) => known === id)) : ['location', 'doctor', 'nurse', 'teams'];
}
const pageSize = 50;
function showOpenPatient(query = '') {
  openDialog('Open patient', `${patientSearchField('open-patient-search')}
    <div id="open-patient-results" class="search-popup" popover="manual" hidden>
      <div class="choice-results" role="listbox" aria-label="${h(t('Patients'))}"></div><span role="status"></span>
    </div>${errorBox()}`);
  const card = currentDialog, input = dialog.querySelector('#open-patient-search');
  const popup = dialog.querySelector('#open-patient-results'), list = popup.querySelector('[role="listbox"]');
  const status = popup.querySelector('[role="status"]');
  input.setAttribute('aria-controls', popup.id);
  input.setAttribute('aria-expanded', 'false');
  input.maxLength = 120;
  const entries = new Map();
  let timer, request;
  function cancel() {
    clearTimeout(timer);
    request?.abort();
  }
  function search() {
    cancel();
    const query = input.value.trim();
    card.directory = null;
    if (!query) return closeSearchPopup(popup);
    request = new AbortController();
    const { signal } = request;
    entries.clear();
    list.replaceChildren();
    popup.onscroll = null;
    status.textContent = t('Loading…');
    status.hidden = false;
    openSearchPopup(input, popup);
    const buttons = patients => patients.map(patient => `<button type="button" class="choice-result" role="option" tabindex="-1" data-open-patient="${h(patient.id)}"><span>${h(patientLabel(recordsById.get(patient.id)?.patient || patient))}</span></button>`).join('');
    let append;
    async function load(offset) {
      try {
        const params = new URLSearchParams({ q: query, limit: pageSize, offset });
        const result = await api('patients?' + params, undefined, 'GET', {}, 'json', signal);
        if (signal.aborted || currentDialog !== card || !privacy.accept(result.session)) return;
        for (const patient of result.patients) entries.set(patient.id, patient);
        const next = result.nextOffset == null ? null : () => load(result.nextOffset);
        if (offset) append(result.patients, next);
        else append = renderSearchPages(popup, list, result.patients, buttons, { next });
        status.hidden = entries.size > 0;
        status.textContent = entries.size ? '' : t('No patients match these filters.');
      } catch (error) {
        if (signal.aborted || currentDialog !== card) return;
        status.hidden = false;
        status.textContent = t(error.message);
      }
      openSearchPopup(input, popup);
    }
    timer = setTimeout(() => load(0), 150);
  }
  list.addEventListener('click', event => {
    const patient = entries.get(event.target.closest('button')?.dataset.openPatient);
    if (!patient) return;
    cancel();
    closeSearchPopup(popup);
    card.directory = { patient, restricted: true, directoryOnly: true, encounters: [] };
    openChart(patient.id);
  });
  bindResultSearch(input, popup, { open: search, cancel });
  input.addEventListener('input', search);
  input.focus();
  if (query) { input.value = query; search(); }
}
let patientPage, searchTimer;
function searchPage(offset = 0, ward = null, cursors = ['']) {
  clearTimeout(searchTimer);
  patientPage?.controller.abort();
  const query = state.patientSearch.trim();
  const field = state.directoryPaged ? state.patientField : '';
  const directoryOnly = state.directoryPaged && state.patientScope === 'all' && state.patientStatus === 'all';
  const controller = new AbortController();
  const page = patientPage = { query, field, ward, directoryOnly, cursors, offset, session: privacy.id, pending: true, source: records, controller };
  if (field === 'name' && [...query].length < 3 && !ward) {
    page.pending = false;
    page.error = t('Enter at least three letters.');
    return;
  }
  if (field === 'dob' && !/^(?:\d{4}-\d{2}-\d{2}|\d{2}[./]\d{2}[./]\d{4})$/.test(query) && !ward) {
    page.pending = false;
    page.error = t('Enter a complete date of birth.');
    return;
  }
  searchTimer = setTimeout(async () => {
    try {
      const params = new URLSearchParams({ q: query, limit: pageSize, offset });
      if (field) params.set('field', field);
      const result = await api(ward
        ? `wards/${encodeURIComponent(ward)}/patients?limit=${pageSize}&after=${encodeURIComponent(cursors[offset / pageSize])}`
        : 'patients?' + params, undefined, 'GET', {}, 'json', controller.signal);
      if (patientPage !== page || page.session !== privacy.id || !privacy.accept(result.session)) return;
      page.ids = result.patients.map(item => item.id);
      if (ward) {
        if (result.nextAfter) {
          page.next = offset + pageSize;
          cursors[page.next / pageSize] = result.nextAfter;
        }
      } else page.next = result.nextOffset;
      // A name match is sufficient for the directory. Resolve a historical
      // chart only on selection, never load 50 histories to show 50 names.
      if (directoryOnly) page.entries = new Map(result.patients.map(patient => [patient.id,
        { patient, restricted: true, directoryOnly: true, encounters: [] }]));
      else if (page.ids.some(id => !recordsById.has(id))) {
        const updated = await api('workspace', undefined, 'GET', {}, 'json', controller.signal);
        if (patientPage !== page || page.session !== privacy.id) return;
        applyWorkspace(updated);
        page.updatedWorkspace = true;
        page.source = records;
      }
    } catch (error) {
      if (patientPage !== page || page.session !== privacy.id) return;
      page.error = error.message;
    }
    page.pending = false;
    if (dialog.open || !root.querySelector('#patient-search')) return;
    if (!page.updatedWorkspace) return myPatients(true);
    const input = document.activeElement, focus = input?.id === 'patient-search';
    const start = input?.selectionStart, end = input?.selectionEnd;
    render();
    if (focus) {
      const next = root.querySelector('#patient-search');
      next?.focus(); next?.setSelectionRange(start, end);
    }
  }, offset ? 0 : 150);
}
const stayStamp = value => date(value, { year: 'numeric' }) + ' ' + time(value);
function patientLocation(current) {
  if (current.directoryOnly) return '&ndash;';
  if (current.restricted) return h(t('Access required'));
  const place = locationText(current.patient), end = lastDischarge(current);
  const location = place === '—' ? '' : `<p class="muted small">${h(place)}</p>`;
  const discharge = end ? `<p class="muted small">${h(t('Last discharge'))} <time class="stay-time" datetime="${h(end)}">${stayStamp(end)}</time></p>` : '';
  return r(current.patient.location.setting) + location + discharge;
}
function stayRow(patient, encounter, earlier = null) {
  const { id, start, end, summaryStatus } = encounter;
  const name = earlier === null ? t('Open stay') : patient.name;
  const open = `<button class="source-link" data-patient="${h(patient.id)}" data-patient-encounter="${h(id)}"
    aria-label="${h(t('Open stay for {patient} ending {date}', { patient: patient.name, date: stayStamp(end) }))}">${h(name)}</button>`;
  const identity = earlier === null ? '' : `<p class="muted small">${h(patient.id)}${patient.dob ? ' · ' + date(patient.dob + 'T12:00:00Z', { year: 'numeric' }) : ''}${patient.personalCode && patient.personalCode !== patient.id ? ' · ' + h(patient.personalCode) : ''}</p>`;
  const toggle = earlier ? `<button class="text-button stay-toggle" data-earlier-stays="${h(patient.id)}" aria-expanded="false">${icon('chevronDown')}${h(t('Earlier stays ({count})', { count: earlier }))}</button>` : '';
  const place = [id, recordText(encounterPlace(encounter))].filter(Boolean).join(' · ');
  return `<tr${earlier === null ? ' class="earlier-stay"' : ''}><td>${open}${identity}${toggle}</td>
    <td><span class="stay-time">${start ? stayStamp(start) : '—'}</span> – <span class="stay-time">${stayStamp(end)}</span><p class="muted small">${h(place)}</p></td>
    <td><span class="badge ${summaryStatus === 'Signed' ? 'teal' : ['Draft', 'Not started'].includes(summaryStatus) ? 'amber' : 'neutral'}">${h(t(summaryStatus))}</span></td></tr>`;
}
const stayObserver = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) if (isIntersecting && target.isConnected) loadEarlierStays(target);
}, { rootMargin: '160px 0px' });
async function loadEarlierStays(button) {
  const row = button.closest('tr'), group = row.parentElement;
  const toggle = group.querySelector('[data-earlier-stays]');
  if (button.disabled || toggle.getAttribute('aria-expanded') !== 'true') return;
  stayObserver.unobserve(button);
  const id = toggle.dataset.earlierStays, chart = recordsById.get(id);
  const session = privacy.id, status = state.patientStatus, after = button.dataset.moreStays;
  const valid = () => button.isConnected && !privacy.ending && privacy.id === session && recordsById.get(id) === chart;
  if (!chart || chart.restricted) return;
  button.disabled = true;
  button.textContent = t('Loading…');
  row.querySelector('[role="alert"]').textContent = '';
  try {
    let stays, nextAfter;
    if (chart.stayPreviews) {
      const params = new URLSearchParams({ after, status, limit: 10 });
      const result = await api(`patients/${encodeURIComponent(id)}/stays?${params}`);
      if (!valid() || !privacy.accept(result.session)) return;
      ({ stays, nextAfter } = result);
    } else {
      const history = hospitalStays(chart, status);
      const start = history.findIndex(item => item.id === after) + 1;
      stays = history.slice(start, start + 10);
      if (start + 10 < history.length) nextAfter = stays.at(-1).id;
    }
    row.insertAdjacentHTML('beforebegin', stays.map(stay => stayRow(chart.patient, stay)).join(''));
    if (!nextAfter) { row.remove(); return; }
    button.dataset.moreStays = nextAfter;
    button.textContent = t('Load more');
    button.disabled = false;
    stayObserver.observe(button);
  } catch (error) {
    if (!valid()) return;
    row.querySelector('[role="alert"]').textContent = t(error.message);
    button.disabled = false;
    button.textContent = t('Retry');
  }
}
function toggleStays(toggle) {
  const group = toggle.closest('tbody'), expanded = toggle.getAttribute('aria-expanded') === 'true';
  toggle.setAttribute('aria-expanded', String(!expanded));
  if (expanded) {
    const more = group.querySelector('[data-more-stays]');
    if (more) stayObserver.unobserve(more);
    while (group.rows.length > 1) group.deleteRow(-1);
    return;
  }
  const after = group.querySelector('[data-patient-encounter]').dataset.patientEncounter;
  group.insertAdjacentHTML('beforeend', `<tr><td colspan="3"><button class="text-button" data-more-stays="${h(after)}">${h(t('Load more'))}</button> <span role="alert"></span></td></tr>`);
  loadEarlierStays(group.querySelector('[data-more-stays]'));
}
function myPatients(updateMatches = false) {
  const me = state.currentUser?.id;
  const viewable = staff.filter(person => canViewPatientsOf(me, person.id, state.teams));
  // Under All patients a chosen person narrows the list to the patients in that person's care.
  const careOf = state.patientScope === 'all' && viewable.some(person => person.id === state.patientsOf) ? state.patientsOf : '';
  // Chosen once the workspace has loaded; until then the list behaves as My patients.
  if (!state.patientScope && records.length) state.patientScope = defaultPatientScope(records, state.currentUser, careContext());
  // SIM14 3F1: My unit follows the unit chosen in the sidebar where the user works there; elsewhere the list says it stays on their own unit.
  const chosenWard = state.wardId !== state.currentUser?.wardId ? wardById(state.wardId) : null, wardShown = chosenWard && !canReadWard(state.currentUser, chosenWard.id) ? state.currentUser?.wardId : state.wardId || state.currentUser?.wardId;
  const options = { scope: careOf ? 'colleague' : state.patientScope, status: state.patientStatus, staffId: careOf || me, user: state.currentUser, wardId: wardShown };
  const unitNote = state.patientScope === 'ward' && chosenWard && wardShown !== chosenWard.id ? `<p class="small panel-body" role="status">${h(t('You are not a member of {ward}, so My unit lists your own unit. Opening a chart there asks for a reason.', { ward: recordText(chosenWard.label) }))}</p>` : '';
  const wardPage = state.directoryPaged && state.patientScope === 'ward' && !state.patientSearch.trim()
    && ['all', 'current'].includes(state.patientStatus) && wardShown && wardShown !== 'ed' && canReadWard(state.currentUser, wardShown) ? wardShown : null;
  const remote = wardPage || state.patientSearch.trim() && (state.directoryPaged || (state.patientScope === 'all' && state.patientStatus === 'all' && records.length > pageSize));
  if (!remote) { clearTimeout(searchTimer); patientPage?.controller.abort(); patientPage = null; }
  else if (patientPage?.query !== state.patientSearch.trim() || patientPage.session !== privacy.id ||
    patientPage.directoryOnly !== (state.directoryPaged && state.patientScope === 'all' && state.patientStatus === 'all') ||
    patientPage.ward !== wardPage || patientPage.field !== (state.directoryPaged ? state.patientField : '') ||
    (wardPage && patientPage.source !== records)) searchPage(0, wardPage);
  const searched = remote ? (patientPage.ids || []).map(id => recordsById.get(id) || patientPage.entries?.get(id)).filter(Boolean) : matchingPatients(records, state.patientSearch);
  const paging = !remote || patientPage.pending ? '' : [
    patientPage.offset && ['Previous', Math.max(0, patientPage.offset - pageSize)],
    patientPage.next != null && ['Next', patientPage.next],
  ].filter(Boolean).map(([label, offset]) => `<button class="text-button" data-patient-page="${offset}">${h(t(label))}</button>`).join('');
  // All patients lists other units' patients (charts needing a reason) only for a search, never as a browsable list.
  const browsingAll = state.patientScope === 'all' && !careOf && !state.patientSearch.trim() && !['discharged', 'unfinished'].includes(state.patientStatus);
  const matches = exactFirst(patientListRows(searched, options, careContext()).filter(({ record }) => !browsingAll || !record.restricted), state.patientSearch, row => row.record);
  const discharged = ['discharged', 'unfinished'].includes(state.patientStatus);
  // A search, or an empty list, in a narrower scope says when patients outside it match (e.g. a new arrival not yet on a care team).
  const elsewhere = state.patientScope !== 'all' && (state.patientSearch.trim() || !matches.length) ? patientListRows(searched, { ...options, scope: 'all' }, careContext()).length - matches.length : 0;
  // A search also says when patients with another care status match (a patient discharged this morning).
  const otherStatus = state.patientSearch.trim() && state.patientStatus !== 'all' ? Math.max(0, patientListRows(searched, { ...options, status: 'all' }, careContext()).length - matches.length) : 0;
  const manage = canManageCare(state.currentUser) && !discharged, columns = patientColumns();
  const visibleColumns = patientColumnChoices.filter(([id]) => columns.includes(id));
  const columnSettings = `<span class="action-menu patient-column-settings"><button id="patient-columns-toggle" type="button" class="secondary-button" popovertarget="patient-column-menu" aria-controls="patient-column-menu">${h(t('Columns'))}</button><div id="patient-column-menu" class="action-menu-list patient-column-menu" popover="auto" role="group" aria-label="${h(t('Columns'))}">${patientColumnChoices.map(([id, label]) => `<label class="check-row"><input type="checkbox" data-patient-column="${id}" ${columns.includes(id) ? 'checked' : ''}/>${h(t(label))}</label>`).join('')}</div></span>`;
  const picker = state.patientScope === 'all' && viewable.length > 1 ? staffPicker('patients-of', 'Show patients of', viewable, careOf, { compact: true, placeholder: 'All staff' }) : '';
  const rows = matches.map(({ record: current, encounter, count }) => {
    const { patient } = current;
    if (encounter) return `<tbody>${stayRow(patient, encounter, count - 1)}</tbody>`;
    const team = careTeamFor(patient.id, careContext());
    const teamNames = assignmentFor(patient.id, state.assignments).teamIds.map(id => state.teams.find(item => item.id === id)?.name).filter(Boolean);
    const latestNews = (current.vitals || []).filter(row => row.status !== 'Entered in error' && model.earlyWarningScore(row.values, patient, row.time)).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
    const diagnosis = (current.diagnoses || []).find(row => row.kind === 'Main' && row.status !== 'Entered in error' && row.encounterId === (activeEncounter(current)?.id || 'current'));
    // SIM14 3I7, 1M3: the stay's responsible doctor counts as assigned; a chart without access withholds its location and team rather than showing them as unassigned.
    const responsible = staff.find(person => person.id === activeEncounter(current)?.responsibleUserId), doctors = [...new Set([responsible, ...team.filter(person => person.role === 'doctor')].filter(Boolean))];
    const cells = { location: patientLocation(current), doctor: current.restricted ? '–' : staffList(doctors), nurse: current.restricted ? '–' : staffList(team.filter(person => person.role === 'nurse')), teams: teamNames.map(name => r(name)).join('<br>') || '–', diagnosis: diagnosis ? h(diagnosis.code) : '–', news: latestNews ? newsBadge(latestNews.values, patient, latestNews.time) : '–', tasks: current.restricted ? '–' : state.tasks.filter(task => task.patientId === patient.id && task.status === 'open').length, tests: current.restricted ? '–' : (current.events || []).filter(event => ['laboratory', 'imaging'].includes(event.type) && event.status === 'Done').length };
    return `<tr><td><button class="source-link" data-patient="${h(patient.id)}" aria-label="${h(t('Open {patient} chart', { patient: patient.name }))}">${h(patient.name)}</button>${newBadge(state.unseen?.patients, patient.id)}${limitsBadge(patient)}<p class="muted small">${h(patient.id)}${patient.dob ? ` · ${date(patient.dob + 'T12:00:00Z', { year: 'numeric' })}` : ''}${patient.personalCode && patient.personalCode !== patient.id ? ` · ${h(patient.personalCode)}` : ''}</p></td>${visibleColumns.map(([id, label]) => `<td data-column="${id}" data-label="${h(t(label))}">${cells[id]}</td>`).join('')}${manage ? `<td class="patient-edit">${current.restricted ? '' : `<button class="text-button" data-assign-care="${h(patient.id)}" aria-label="${h(t('Change care team for {patient}', { patient: patient.name }))}">${icon('edit')}${h(t("Change"))}</button>`}</td>` : ''}</tr>`;
  }).join('');
  const statusFilter = `<label class="field"><span class="sr-only">${h(t('Care status'))}</span><span class="select-wrap"><select id="patient-status" aria-label="${h(t('Care status'))}">${[['all', 'All statuses'], ['current', 'Current care'], ['discharged', 'Discharged'], ['unfinished', 'Epikriis unfinished']].map(([id, label]) => `<option value="${id}" ${state.patientStatus === id ? 'selected' : ''}>${h(t(label))}</option>`).join('')}</select></span></label>`;
  const directoryHint = state.directoryPaged && !state.patientSearch.trim()
    ? `<span class="small muted">${h(t('Showing current work and recent patients. Search to find older records.'))}</span>` : '';
  const searchBy = state.directoryPaged ? `<label class="field"><span class="sr-only">${h(t('Search patients by'))}</span><span class="select-wrap"><select id="patient-field">${[['','All fields'],['name','Name'],['dob','Date of birth'],['encounter','Visit number']].map(([value,label]) => `<option value="${value}" ${state.patientField === value ? 'selected' : ''}>${h(t(label))}</option>`).join('')}</select></span></label>` : '';
  const info = `<span class="muted small" role="status">${patientPage?.pending ? '…' : patientPage?.error ? h(patientPage.error) : matches.length + ' ' + h(t('patients'))}</span>${paging}${directoryHint}${elsewhere && rows ? `<span class="small">${h(t('{count} more match under All patients.', { count: elsewhere }))} <button class="text-button" data-action="all-patients">${h(t('Show all patients'))}</button></span>` : ''}${otherStatus && rows ? `<span class="small">${h(t('{count} more match with another status.', { count: otherStatus }))} <button class="text-button" data-action="all-statuses">${h(t('Show all statuses'))}</button></span>` : ''}${browsingAll ? `<span class="small muted">${h(t('Patients of other units appear when you search by name or personal code; opening their chart asks for a reason.'))}</span>` : ''}`;
  const results = `${unitNote}${discharged ? `<p class="small muted panel-body">${h(t(state.patientStatus === 'unfinished' ? 'Discharged stays without a signed epikriis. My patients includes former care assignments.' : 'The latest stay is shown for each patient. My patients includes former care assignments.'))}</p>` : ''}${rows ? `<div class="table-scroll patient-list-scroll"><table class="patient-list-table${discharged ? ' stays' : ''}"><thead><tr><th>${h(t("Patient"))}</th>${discharged ? `<th>${h(t('Hospital stay'))}</th><th>${h(t('Discharge summary'))}</th>` : visibleColumns.map(([id, label]) => `<th data-column="${id}">${h(t(label))}</th>`).join('')}${manage ? `<th>${h(t("Action"))}</th>` : ''}</tr></thead>${discharged ? rows : `<tbody>${rows}</tbody>`}</table></div>` : elsewhere ? `<div class="empty">${h(t('None in this list. {count} more match under All patients.', { count: elsewhere }))} <button class="secondary-button" data-action="all-patients">${h(t('Show all patients'))}</button></div>` : otherStatus ? `<div class="empty">${h(t('None in this list. {count} more match with another status.', { count: otherStatus }))} <button class="secondary-button" data-action="all-statuses">${h(t('Show all statuses'))}</button></div>` : `<p class="empty">${h(t('No patients match these filters.'))}</p>`}`;
  if (updateMatches) {
    // Keep the search field, composition, filters and surrounding worklist mounted.
    stayObserver.disconnect();
    root.querySelector('#patient-match-info').innerHTML = info;
    root.querySelector('#patient-results').innerHTML = results;
    return;
  }
  const patients = `<section class="panel"><div class="patient-list-toolbar">${patientSearchField('patient-search', state.patientSearch)}${searchBy}${statusFilter}${picker}${discharged ? '' : columnSettings}<span id="patient-match-info">${info}</span></div><div id="patient-results">${results}</div></section>`;
  const teams = `<section class="panel"><div class="panel-header"><div><h2>${h(t("Care teams"))}</h2><p>${h(t("Changing a team changes it for every patient it cares for."))}</p></div>${manage ? addButton('New team', 'data-edit-team=""') : ''}</div><div class="table-scroll"><table><thead><tr><th>${h(t("Team"))}</th><th>${h(t("Members"))}</th><th>${h(t("Patients"))}</th>${manage ? `<th>${h(t("Action"))}</th>` : ''}</tr></thead><tbody>${state.teams.map(team => `<tr><td>${r(team.name)}</td><td>${team.memberIds.map(id => staff.find(person => person.id === id)).filter(Boolean).map(person => `${h(person.name)} <span class="muted small">· ${h(staffRole(person))}</span>`).join('<br>')}</td><td>${state.assignments.filter(item => item.teamIds.includes(team.id)).length}</td>${manage ? `<td><button class="text-button" data-edit-team="${h(team.id)}" aria-label="${h(t('Edit {team}', { team: team.name }))}">${icon('edit')}${h(t("Edit"))}</button></td>` : ''}</tr>`).join('')}</tbody></table></div></section>`;
  const open = `<button type="button" class="secondary-button" data-action="open-patient" aria-haspopup="dialog">${icon('search')}${h(t('Open patient'))}</button>`;
  const scopes = viewTabs('patient-scope', [['mine', 'My patients', 'person'], ['ward', 'My unit', 'bed'], ['previous', 'Previously treated', 'clock'], ['all', 'All patients', 'list']], state.patientScope, 'Patient list scope');
  return heading('Patients', '', open + patientActions(), scopes) + `<div class="stack">${workingRoleFor(state.currentUser) !== 'nurse' ? renderClinicalWorklist(clinicalWorkContext()) : ''}${patients}<details class="care-team-settings"><summary>${h(t('Care teams'))}</summary>${teams}</details></div>`;
}
function choices(name, items, selected) {
  return `<div class="choice-list">${items.map(item => `<label><input type="checkbox" name="${name}" value="${h(item.id)}" ${selected.includes(item.id) ? 'checked' : ''}/><span><strong>${r(item.name)}</strong> <span class="muted">${item.detail}</span></span></label>`).join('')}</div>`;
}
const checked = name => [...dialog.querySelectorAll(`input[name="${name}"]:checked`)].map(input => input.value);
function showCareAssignment(patientId) {
  const patient = records.find(item => item.patient.id === patientId)?.patient;
  if (!patient || !canManageCare(state.currentUser)) return;
  const assignment = assignmentFor(patientId, state.assignments);
  const teams = state.teams.map(team => ({ ...team, detail: team.memberIds.map(id => staff.find(person => person.id === id)?.name).filter(Boolean).map(h).join(', ') }));
  openDialog('Change care team', `<form id="care-form" class="note-form" data-for="${h(patientId)}">${patientIdentity(patient)}<fieldset><legend>${h(t("Teams"))}</legend>${choices('team', teams, assignment.teamIds)}</fieldset>${staffPicker('care-staff', 'Individually assigned staff', staff, assignment.staffIds, { multiple: true })}${errorBox('care-error')}</form>`, footer('care-form', 'Save care team'), 'Care team');
}
function showTeamEditor(teamId) {
  const team = state.teams.find(item => item.id === teamId);
  if ((teamId && !team) || !canManageCare(state.currentUser)) return;
  openDialog(team ? 'Edit care team' : 'New care team', `<form id="team-form" class="note-form" data-for="${h(team?.id || '')}"><label class="field">${h(t("Team name"))}<input id="team-name" aria-label="${h(t("Team name"))}" maxlength="80" required value="${h(team?.name || '')}"/></label>${staffPicker('team-staff', 'Members', staff, team?.memberIds || [], { multiple: true })}${errorBox('team-error')}</form>`, footer('team-form', 'Save team'), 'Care team');
}
function saveCareAssignment() {
  const patientId = dialog.querySelector('#care-form').dataset.for;
  saveChange('patients/' + encodeURIComponent(patientId) + '/care-team', { teamIds: checked('team'), staffIds: staffPickerValues(dialog, 'care-staff') }, 'Care team updated.', { method: 'PUT', errorId: 'care-error' });
}
function saveTeam() {
  const teamId = dialog.querySelector('#team-form').dataset.for;
  saveChange(teamId ? 'teams/' + encodeURIComponent(teamId) : 'teams', { name: dialog.querySelector('#team-name').value, memberIds: staffPickerValues(dialog, 'team-staff') }, 'Care team saved.', { method: teamId ? 'PUT' : 'POST', errorId: 'team-error' });
}

let dialogGeneration = 0;
// Keep only the active card mounted. Detached cards retain their controls, event
// listeners and picker state without sharing IDs or form submissions with a child.
const dialogParents = [];
let currentDialog;
const dialogContext = () => JSON.stringify([state.currentUser?.id, state.patientId, historyKey()]);
function suspendDialog() {
  const focused = document.activeElement;
  const menu = focused.closest('.action-menu-list[popover]');
  const focus = menu ? dialog.querySelector(`[popovertarget="${menu.id}"]`) : focused;
  const scroll = [dialog, ...dialog.querySelectorAll('*')]
    .filter(node => node.scrollTop || node.scrollLeft)
    .map(node => [node, node.scrollTop, node.scrollLeft]);
  const content = document.createDocumentFragment();
  content.append(...dialog.childNodes);
  dialogParents.push({ card: currentDialog, content, focus, scroll, pendingNote, pendingEventId, pendingStaffItem,
    lab: content.querySelector('.order-composer') && { orderSelection, orderCito, orderTab, orderQuery,
      pendingDraft, pendingSeries, pendingGroups, pendingEditOrderId, pendingEditOrderVersion } });
  pendingNote = null;
}
// A label preview belongs to its caller, including a collection with an entered wristband.
const nestedLabelPreview = () => dialogParents.length && currentDialog?.view === 'label-preview';
function backDialog() {
  if (saving || !dialogParents.length || warnUnsaved(false)) return;
  restoreDialog(dialogParents.length - 1);
}
// A completed subtask can have its own intermediate cards (e.g. foreign registration).
function resumeDialogWith(controlId) {
  const index = dialogParents.findLastIndex(parent => parent.content.getElementById(controlId));
  if (index < 0) return closeDialog();
  return restoreDialog(index);
}
function restoreDialog(index) {
  if (currentDialog.context !== dialogContext()) return closeDialog(true);
  if (pendingNote) noteDrafts.delete(noteDraftKey(pendingNote));
  const [parent] = dialogParents.splice(index);
  dialogGeneration++;
  clearStaleChartOpening();
  currentDialog = parent.card;
  ({ pendingNote, pendingEventId, pendingStaffItem } = parent);
  if (parent.lab) ({ orderSelection, orderCito, orderTab, orderQuery, pendingDraft, pendingSeries,
    pendingGroups, pendingEditOrderId, pendingEditOrderVersion } = parent.lab);
  dialog.replaceChildren(parent.content);
  dialog.querySelector('.dialog-body').dispatchEvent(new Event('dialogrestore'));
  dialog.scrollTop = dialog.scrollLeft = 0;
  for (const [node, top, left] of parent.scroll) { node.scrollTop = top; node.scrollLeft = left; }
  if (dialog.contains(parent.focus) && parent.focus !== dialog) parent.focus.focus({ preventScroll: true });
  if (!dialog.contains(document.activeElement) || document.activeElement === dialog) {
    dialog.querySelector('.dialog-back, .close-button').focus({ preventScroll: true });
  }
  return true;
}
// Picker selections dispatch a change on the backing field, even when the search text itself is transient.
for (const type of ['input', 'change']) dialog.addEventListener(type, event => {
  if (!currentDialog || event.target.matches('input[type="search"]')) return;
  if (event.isTrusted || type === 'change' && event.target.form) {
    currentDialog.changed = true;
    delete currentDialog.discardWarned;
  }
}, true);
// SIM14 2O13: the dialog's form values, compared with those at opening (after the caller's own prefills) before discarding entries.
const formValues = (card = dialog) => JSON.stringify([...card.querySelectorAll('form :is(input, select, textarea):not([type="search"]), .dialog-body textarea:not([readonly]), .dialog-body input:not([type="search"]):not([readonly]):not([type="hidden"])')]
  .map(input => ['checkbox', 'radio'].includes(input.type) ? input.checked : input.multiple ? [...input.selectedOptions].map(option => option.value) : input.value));
// No caption unless the caller names one ("Source record" is only for chart source records).
// A stable view key identifies redraws (filters, inline edits and loading states).
function openDialog(title, body, footer = '', eyebrow = '', view = null) {
  const context = dialogContext();
  if (!dialog.open || currentDialog?.context !== context) dialogParents.length = 0;
  else if (!view || view !== currentDialog.view) suspendDialog();
  const chart = recordsById.get(state.patientId);
  const homeVersions = new Map((chart?.homeMedications || []).map(item => [item.id, item.version ?? 1]));
  const prescriptions = chart?.medications || [];
  const card = currentDialog = { context, view, homeVersions, prescriptions };
  queueMicrotask(() => { if (currentDialog === card) card.initial = formValues(); });
  dialogGeneration++;
  clearStaleChartOpening();
  dialog.dataset.chartPatient = chartPatientId() || '';
  // A message from an earlier action is stale once another dialog opens; one from the save that reopened this dialog stays.
  if (state.feedback && Date.now() - (state.feedback.at || 0) > 1000) dismissFeedback();
  const heading = `<h2 id="dialog-title">${r(title)}</h2>`;
  const parent = dialogParents.at(-1);
  const back = parent ? `<button type="button" class="dialog-back" data-action="dialog-back" aria-label="${h(t('Go back'))}" title="${h(t('Back to {title}', { title: parent.content.querySelector('#dialog-title').textContent }))}">${icon('arrowLeft')}</button>` : '';
  dialog.innerHTML = `<div class="dialog-header ${eyebrow ? '' : 'compact-dialog-header'}"><div class="spread">${back}${eyebrow ? `<span class="eyebrow">${r(eyebrow)}</span>` : heading}<button class="close-button" data-action="close-dialog" aria-label="${h(t("Close dialog"))}">${icon('close')}</button></div>${eyebrow ? heading : ''}</div><div class="dialog-body">${body}</div>${footer ? `<div class="dialog-footer">${footer}</div>` : ''}`;
  // The modal hides the chart header on phones. Keep the patient attached to high-impact actions while scrolling.
  if (dialog.dataset.chartPatient && dialog.querySelector('#rx-form,#dose-form,#give-form,#prn-form,#infusion-form,.order-composer,#service-form,#img-form,#set-form') && !dialog.querySelector('.dialog-patient')) {
    dialog.querySelector('.dialog-header').insertAdjacentHTML('beforeend', `<div class="small" data-submission-patient="${h(state.patientId)}"><strong>${h(person().name)}</strong> · ${ageSexCode(person())}</div>`);
  }
  upgradeRichTextEditors(dialog);
  upgradeSearchSelects(dialog);
  installAddressSearch(dialog);
  if (!dialog.open) dialog.showModal();
  else dialog.querySelector('.dialog-back, .close-button').focus({ preventScroll: true });
  dialog.scrollTop = 0;
}
function clearDialog(preserveDraft = false) {
  if (!preserveDraft && pendingNote) noteDrafts.delete(noteDraftKey(pendingNote));
  dialogParents.length = 0;
  currentDialog = null;
  dialog.replaceChildren();
  pendingDraft = pendingEditOrderId = pendingEventId = pendingStaffItem = pendingNote = null;
}
function closeDialog(preserveDraft = false) {
  if (saving && !preserveDraft) return;
  dialogGeneration++;
  clearStaleChartOpening();
  dialog.close();
  clearDialog(preserveDraft);
}
// Medication and task dialogs opened inside the chart already show the patient; the task list spans patients.
// The care setting has its own colour, so order dialogs show at a glance whether the patient is an inpatient, outpatient or in the ER.
// The top bar names the chart patient in clinical views; lists, Tasks, boards and staff worklists do not.
const patientHeaderShown = () => state.role === 'clinician' && state.module !== 'admin' && !isOpsModule(state.module) && !(listViews.includes(state.careView) && state.module === 'care');
// Patient dialogs default to the open chart only; on a list view state.patientId is just the last chart visited.
const chartPatientId = () => patientHeaderShown() ? state.patientId : null;
// A dialog repeats who the patient is only when the header above does not already say it.
function patientIdentity(patient = person(), force = false) { if (state.support) return `<div class="dialog-patient"><strong>${h(patient.name)}</strong>${[patient.dob && formatDateInput(patient.dob), patient.id].filter(Boolean).map(part => ' · ' + h(part)).join('')}</div>`; if (!force && patientHeaderShown() && patient.id === state.patientId) return ''; return `<div class="dialog-patient"><strong>${h(patient.name)}</strong> · ${ageSexCode(patient)}<span><span class="setting-badge setting-${h(patient.location.setting.toLowerCase().replace(/\s+/g, '-'))}">${r(patient.location.setting)}</span> · ${h(locationText(patient))}</span></div>`; }
// Editable patient details. Identity (name, personal code, birth date, sex, record number) is read-only.
const patientDetailTypes = ['contact', 'allergies', 'conditions', 'bloodType', 'weightKg', 'location', 'careProfile', 'observationTargets', ...caseDetailTypes];
const detailLabels = { contact: 'Contact details', allergies: 'Allergies', conditions: 'Conditions', bloodType: 'Blood type', weightKg: 'Weight', location: 'Location', careProfile: 'Care profile', observationTargets: 'Observation targets', ...caseDetailLabels };
const contactKeys = ['address', 'phone', 'email', 'nextOfKin'];
const notRecorded = () => `<span class="muted">${h(t('Not recorded'))}</span>`;
function patientDetailHtml(type, value) {
  if (value === null || value === undefined) return '';
  if (type === 'allergies' && !Array.isArray(value)) return caseDetailHtml('allergyDetails', allergyEntries(value, { includeRefuted: true })) || h(t(emptyAllergyLabel(value)));
  if (caseDetailTypes.includes(type)) return caseDetailHtml(type, value);
  if (type === 'weightKg') return h(`${number(value)} kg`);
  if (type === 'observationTargets') return h(observationTargetsText(value));
  if (type === 'bloodType' || type === 'careProfile') return r(value);
  if (type === 'location') return `${r(value.setting)} · ${h(locationText({ location: value }))}`;
  if (type !== 'contact') return value.map(r).join('<br>');
  const kin = value.nextOfKin;
  return [value.address, value.phone, value.email, kin && `${kin.name} · ${recordText(kin.relation)}${kin.phone ? ' · ' + kin.phone : ''}${kin.information ? ` · ${t('May receive information')} · ${recordText(kin.information)}` : ''}`].filter(Boolean).map(h).join('<br>');
}
function revisionTitle(item) {
  if (!patientDetailTypes.includes(item.entityType)) return `${item.after?.addendumTo ? h(t('Addendum')) + ' · ' : ''}${r(item.action.replaceAll('.', ' '))}`;
  return h(t(item.action.endsWith('.reverted') ? '{field}: change reversed' : '{field} changed', { field: t(detailLabels[item.entityType]) }));
}
function listRow(field, value = '') {
  return `<div class="list-row"><div class="list-row-input"><input data-list-input="${field}" maxlength="120" value="${h(value)}" aria-label="${h(t('Condition'))}"/><button type="button" class="row-remove" data-remove-row aria-label="${h(t('Remove condition'))}">${icon('close')}</button></div></div>`;
}
// Free beds of a ward plus the patient's own bed; the server applies the same rule.
function bedOptions(wardLabel, selected) {
  const ward = departments.flatMap(department => department.wards).find(item => item.label === wardLabel);
  const current = record(), occupancy = state.wardRecords ?? records;
  const beds = ward ? bedChoices(ward.id, current && !current.restricted ? [current, ...occupancy] : occupancy, state.patientId, state.bedStatuses) : [];
  return `<option value="" ${!selected ? 'selected' : ''}>${h(t('Allocate a bed later'))}</option>` + beds.map(bed => { const number = bed.label.replace(/^Bed /, ''); return `<option value="${h(number)}" ${number === selected ? 'selected' : ''}>${h(t('Bed {number}', { number }))}${bed.patient ? ' · ' + h(t('current')) : ''}</option>`; }).join('');
}
function detailEditor(key, patient) {
  const contact = patient.contact || {}, kin = contact.nextOfKin || {};
  const input = (id, label, value, type = 'text', maximum = 160) => `<input id="${id}" type="${type}" maxlength="${maximum}" value="${h(value ?? '')}" aria-label="${h(t(label))}"/>`;
  const select = (id, label, options, selected) => `<span class="select-wrap"><select ${id === 'detail-room' ? 'data-searchable' : ''} id="${id}" aria-label="${h(t(label))}">${options.map(item => `<option value="${h(item)}" ${item === selected ? 'selected' : ''}>${r(item)}</option>`).join('')}</select></span>`;
  const hint = text => `<p class="small muted">${h(t(text))}</p>`;
  // SIM12 4O4: limitations are often decided with a relative, who can be added as a contact person in the same editor.
  if (key === 'directives' && fieldAccessLevel(state.currentUser, 'contacts') === 'write') return `${caseDetailEditor(key, patient)}<fieldset id="detail-contacts"><legend>${h(t('Other contact persons'))}</legend>${hint('For example the relative the decision was discussed with.')}${caseDetailEditor('contacts', patient)}</fieldset>`;
  if (caseDetailTypes.includes(key)) return caseDetailEditor(key, patient);
  if (key === 'address') return addressInput('detail-address', 'Address', contact.address);
  if (key === 'phone') return input('detail-phone', 'Phone', contact.phone, 'tel', 24);
  if (key === 'email') return input('detail-email', 'Email', contact.email, 'email', 120);
  if (key === 'nextOfKin') return `${hint('Leave the name empty if no next of kin is recorded.')}<label class="field">${h(t('Name'))}<input id="detail-kin-name" maxlength="80" value="${h(kin.name || '')}"/></label><label class="field">${h(t('Relationship'))}${select('detail-kin-relation', 'Relationship', model.kinRelations, kin.relation).replace('<option', `<option value="">${h(t('Choose'))}</option><option`)}</label><label class="field">${h(t('Phone'))}<input id="detail-kin-phone" type="tel" maxlength="24" value="${h(kin.phone || '')}"/></label><label class="field">${h(t('May receive information'))}${select('detail-kin-information', 'May receive information', ['Yes', 'No'], kin.information).replace('<option', `<option value="">${h(t('Not recorded'))}</option><option`)}</label>${allows(state.currentUser, 'editPatient') ? `<label class="check-row"><input type="checkbox" id="detail-kin-proxy"${kin.portalProxy ? ' checked' : ''}/> ${h(t('Portal proxy: the patient consents to read-only access in the patient portal'))}</label>` : ''}`;
  if (key === 'bloodType') return select('detail-blood-type', 'Blood type', model.bloodTypes, patient.bloodType);
  if (key === 'careProfile') return select('detail-care-profile', 'Care profile', careProfiles, patient.careProfile || careProfiles[0]);
  if (key === 'location') {
    const location = patient.location;
    if (location.setting !== 'Inpatient') {
      const clinic = clinics.find(item => item.label === location.clinic);
      return `${hint('Admission and discharge are recorded separately; here the patient moves to another room.')}<label class="field">${h(t('Room'))}${select('detail-room', 'Room', clinic?.rooms || [location.room], location.room)}</label>`;
    }
    const wards = bedDepartments().filter(department => !department.emergency).map(department => `<optgroup label="${h(recordText(department.label))}">${department.wards.map(ward => `<option value="${h(ward.label)}" ${ward.label === location.ward ? 'selected' : ''}>${r(ward.label)}</option>`).join('')}</optgroup>`).join('');
    return `${hint(location.bed ? 'Admission and discharge are recorded separately; here the patient moves to another free bed.' : 'Select a free bed to complete the ward registration.')}<label class="field">${h(t('Ward'))}<span class="select-wrap"><select data-searchable id="detail-ward" aria-label="${h(t('Ward'))}">${wards}</select></span></label><label class="field">${h(t('Bed'))}<span class="select-wrap"><select data-searchable id="detail-bed" aria-label="${h(t('Bed'))}">${bedOptions(location.ward, location.bed)}</select></span></label>`;
  }
  if (key === 'weightKg') return `<div class="weight-input"><input id="detail-weight" ${decimalInput} min="0.5" max="400" value="${h(decimalText(patient.weightKg))}" aria-label="${h(t('Weight'))}" required/><span>kg</span></div>${hint(model.latestMeasuredWeight(record()) ? 'The latest observation supplies the current weight. This value applies only when no valid weight observation remains.' : 'New prescriptions and dose limits use this weight. Running weight-based infusions keep the weight they were prescribed with; change the prescription to apply a new weight.')}`;
  const field = key;
  const rows = patient[field].filter(item => item !== model.emptyListText[field]).map(item => listRow(field, item)).join('');
  return `${hint('An empty list records no active conditions.')}<div class="list-editor" data-list="${field}">${rows}</div><button type="button" class="text-button list-add" data-add-row="${field}">${icon('plus')}${h(t('Add condition'))}</button>`;
}
// Opens patient details; `editing` shows one row's inline editor, `focusKey` returns focus to a row after saving or cancelling.
const canEditPatient = () => state.role === 'clinician' && allows(state.currentUser, 'editPatient');
// SIM17: contact details, next of kin and other contact persons have their own right (the social worker records them).
const canEditDetail = key => state.role === 'clinician' && allows(state.currentUser, contactKeys.includes(key) || key === 'contacts' ? 'recordContacts' : 'editPatient');
function showPatientDetails(editing = null, focusKey = null, scrollTop = null) {
  const patient = person(), contact = patient.contact || {};
  const accessKey = key => contactKeys.includes(key) ? `contact.${key}` : key;
  if (editing && (!canEditDetail(editing) || fieldAccessLevel(state.currentUser, accessKey(editing)) !== 'write')) editing = null;
  const scroll = scrollTop ?? (dialog.open && dialog.querySelector('.patient-details') ? dialog.scrollTop : 0);
  const fromOutside = scrollTop === null && !(dialog.open && dialog.querySelector('.patient-details'));
  const row = (label, value, key, policyKey = accessKey(key)) => {
    const level = fieldAccessLevel(state.currentUser, policyKey);
    if (level === 'none') return `<dt>${h(t(label))}</dt><dd class="muted">${h(t('Restricted'))}</dd>`;
    if (key && key === editing) return `<dt id="detail-label-${key}">${h(t(label))}</dt><dd><form id="detail-form" class="detail-edit-form" data-key="${key}" aria-labelledby="detail-label-${key}">${detailEditor(key, patient)}${errorBox('detail-error')}<div class="inline-actions"><button type="button" class="secondary-button" data-detail-cancel="${key}">${h(t('Cancel'))}</button><button type="submit" class="primary-button">${h(t('Save'))}</button></div></form></dd>`;
    // Same in-place affordance as the medication details: the value is the button, with a pencil icon.
    const cell = key && canEditDetail(key) && level === 'write' ?`<button class="inline-edit" data-edit-detail="${key}" aria-label="${h(t('Change {field}', { field: t(label) }))}"><span>${value}</span>${icon('edit')}</button>` : key === 'allergies' ? `<button class="source-link" data-action="manage-allergies">${value}</button>` : value;
    return `<dt>${h(t(label))}</dt><dd>${cell}${key === 'contacts' && !editing ? toldAction() : ''}</dd>`;
  };
  openDialog(patient.name, `<dl class="source-details patient-details">${[
    row(codeLabel(patient), h(patient.personalCode), null, 'personalCode'),
    ...(patient.identityDocument ? [row('Identity document', `${r(patient.identityDocument.type)} ${h(patient.identityDocument.number)} · ${h(patient.identityDocument.country)}${patient.nationality ? ` · ${h(t('Nationality'))} ${h(patient.nationality)}` : ''}`)] : []),
    row('Date of birth', patient.dob ? date(patient.dob, { day: 'numeric', month: 'long', year: 'numeric' }) : notRecorded()),
    row('Age and sex', h(t('{age} years · {sex}', { age: patient.age, sex: recordText(patient.sex) }))),
    row('Record number', h(patient.id)),
    row('Address', contact.address ? h(contact.address) : notRecorded(), 'address'),
    row('Phone', contact.phone ? h(contact.phone) : notRecorded(), 'phone'),
    row('Email', contact.email ? h(contact.email) : notRecorded(), 'email'),
    row('Blood type', patient.bloodType ? r(patient.bloodType) : notRecorded(), 'bloodType'),
    row('Weight', patient.weightKg ? h(`${number(patient.weightKg)} kg`) : notRecorded(), 'weightKg'),
    row('Allergies', h(allergyCountText(patient)), 'allergies'),
    row('Conditions', (patient.conditions || []).map(r).join('<br>') || notRecorded(), 'conditions'),
    row('Location', `${r(patient.location.setting)} · ${h(locationText(patient))}`, ['Inpatient', 'Outpatient'].includes(patient.location.setting) ? 'location' : null),
    row('Care profile', record().restricted ? notRecorded() : r(patient.careProfile || careProfiles[0]), !record().restricted && canDocumentTheatre(state.currentUser) ? 'careProfile' : null),
    ...caseDetailRows(patient, row),
  ].join('')}</dl>`, `${!record().restricted && allows(state.currentUser, 'grantAccess') ? `<button class="secondary-button" data-action="grant-access">${h(t('Temporary access'))}</button>` : ''}${state.currentUser?.admin ? `<button class="secondary-button" data-access-log="${h(patient.id)}">${h(t('Access log'))}</button>` : ''}<button class="secondary-button" data-history="${patientDetailTypes.map(type => h(`${patient.id}-${type}`)).join(' ')}">${h(t("Revision history"))}</button>${record().restricted || !allows(state.currentUser, 'exportRecord') ? '' : `<button class="secondary-button" data-security-action="export-record" data-patient="${h(patient.id)}">${h(t('Export record'))}</button>`}`, 'Patient details', showPatientDetails);
  if (editing) dialog.querySelector('#detail-form').querySelector('input, select, button')?.focus({ preventScroll: true });
  else if (focusKey) dialog.querySelector(`[data-edit-detail="${focusKey}"]`)?.focus({ preventScroll: true });
  dialog.scrollTop = scroll;
  // Opened for one field from outside (header ⋯ → + Isolation): bring its editor into view.
  if (editing && fromOutside) dialog.querySelector('#detail-form').scrollIntoView({ block: 'center' });
}
function showAccessGrant() {
  const colleagues = state.demoUsers.filter(user => user.id !== state.currentUser.id && user.baseRoles?.length);
  openDialog('Temporary access', `<form id="grant-access-form" class="stack">${patientIdentity()}${staffPicker('grant-user', 'Colleague', colleagues, null, { required: true })}<div class="field-grid">${field('Duration', '<input id="grant-hours" type="number" min="0" step="any" value="1" aria-describedby="grant-duration-help grant-expiry" required/>')}${field('Duration unit', select('grant-unit', 'Duration unit', [[1, t('Hours')], [24, t('Days')]], 1))}</div><p id="grant-duration-help" class="small muted">${h(t('Enter a positive duration, for example 0.5 hours or 2 days.'))}</p><p id="grant-expiry" class="small" role="status" aria-live="polite"></p>${field('Purpose of access', '<textarea id="grant-reason" maxlength="200" rows="3" required></textarea>')}<p class="small muted">${h(t('Access expires at the selected time or when this hospital stay ends.'))}</p>${errorBox()}</form>`, footer('grant-access-form', 'Grant access'), 'Patient details');
  updateAccessGrantExpiry();
}
function updateAccessGrantExpiry() {
  const duration = dialog.querySelector('#grant-hours'), expiry = accessGrantExpiry(Number(duration.value) * Number(dialog.querySelector('#grant-unit').value));
  duration.setCustomValidity(expiry === null ? t('Enter a positive duration with a valid expiry time.') : '');
  dialog.querySelector('#grant-expiry').textContent = expiry === null ? '' : t('Expires at {time}', { time: stamp(expiry) });
}
let allergyParentScroll = null;
function showAllergies() {
  const patient = person(), access = fieldAccessLevel(state.currentUser, 'allergies');
  if (access === 'none') return;
  allergyParentScroll = dialog.open && dialog.querySelector('.patient-details') ? dialog.scrollTop : null;
  const canEdit = canEditPatient() && access === 'write';
  const entries = allergyEntries(patient, { includeRefuted: true });
  const content = canEdit ? `<form id="allergy-form">${caseDetailEditor('allergyDetails', { ...patient, allergyDetails: entries })}${errorBox('allergy-error')}</form>` : entries.map((entry, index) => `<details class="pc-row pc-allergy-row" ${index === 0 ? 'open' : ''}><summary>${h(entry.allergen)}</summary><p class="small">${caseDetailHtml('allergyDetails', [entry])}</p></details>`).join('') || `<p class="empty">${h(t('No active allergies recorded'))}</p>`;
  openDialog('Allergies and drug reactions', `<section class="allergy-editor"><p class="small muted">${h(patient.name)} · ${h(allergyCountText(patient))}</p>${content}</section>`, `<button type="button" class="secondary-button" data-allergies-cancel>${h(t('Cancel'))}</button>${canEdit ? `<button type="submit" form="allergy-form" class="primary-button">${h(t('Save'))}</button>` : ''}`);
}
function finishAllergyEdit() {
  const scroll = allergyParentScroll;
  allergyParentScroll = null;
  if (scroll === null) closeDialog();
  else showPatientDetails(null, 'allergies', scroll);
}
function saveAllergies() {
  const entries = readCaseDetail('allergyDetails', dialog.querySelector('#allergy-form'));
  saveChange(`patients/${encodeURIComponent(state.patientId)}/details/allergies`, { value: { entries } }, 'Patient details saved.', { method: 'PUT', errorId: 'allergy-error', afterSave: finishAllergyEdit });
}
function saveDetail() {
  const form = dialog.querySelector('#detail-form'), key = form.dataset.key, patient = person();
  if (!canEditDetail(key) || fieldAccessLevel(state.currentUser, contactKeys.includes(key) ? `contact.${key}` : key) !== 'write') return;
  if (form.querySelector('#detail-contacts')) { saveLimitsAndContacts(form); return; }
  const value = id => inputValue(dialog.querySelector('#' + id)).trim();
  let field = key, body;
  if (contactKeys.includes(key)) {
    const contact = {};
    if (key === 'nextOfKin') contact.nextOfKin = value('detail-kin-name') ? { name: value('detail-kin-name'), relation: value('detail-kin-relation'), phone: value('detail-kin-phone'), information: value('detail-kin-information') || null, portalProxy: dialog.querySelector('#detail-kin-proxy')?.checked ?? patient.contact?.nextOfKin?.portalProxy === true } : null;
    else contact[key] = value('detail-' + key);
    field = 'contact';
    body = contact;
  } else if (key === 'bloodType') body = value('detail-blood-type');
  else if (key === 'careProfile') body = value('detail-care-profile');
  else if (key === 'location') body = patient.location.setting === 'Inpatient'
    ? { setting: patient.location.setting, ward: value('detail-ward'), bed: value('detail-bed') || null }
    : { setting: patient.location.setting, clinic: patient.location.clinic, room: value('detail-room') };
  else if (key === 'weightKg') body = decimal(dialog.querySelector('#detail-weight').value);
  else if (caseDetailTypes.includes(key)) body = readCaseDetail(key, form);
  else body = [...form.querySelectorAll(`[data-list-input="${key}"]`)].map(input => input.value.trim()).filter(Boolean);
  const scroll = dialog.scrollTop;
  saveChange(`patients/${encodeURIComponent(state.patientId)}/details/${field}`, { value: body }, 'Patient details saved.', { method: 'PUT', errorId: 'detail-error', afterSave: () => showPatientDetails(null, key, scroll) });
}
// Limitations and contact persons are two patient details: each is saved when it changed ("No changes to save." is skipped),
// so a failed second save keeps the editor open and saving again does not repeat the first.
async function saveLimitsAndContacts(form) {
  const reason = dialog.querySelector('#change-reason')?.value.trim() || '', error = form.querySelector('#detail-error'), button = form.querySelector('[type="submit"]'), scroll = dialog.scrollTop;
  if (state.settings?.changeReason === 'required' && !reason) { changeReasonField(); return; }
  let saved = false;
  button.disabled = true;
  try {
    const values = [['directives', readCaseDetail('directives', form)], ['contacts', readCaseDetail('contacts', form.querySelector('#detail-contacts'))]];
    for (const [field, value] of values) {
      try { applyWorkspace(await api(`patients/${encodeURIComponent(state.patientId)}/details/${field}`, { value }, 'PUT', reason ? { 'X-Change-Reason': encodeURIComponent(reason) } : {})); saved = true; }
      catch (failure) { if (failure.message !== 'No changes to save.') throw failure; }
    }
    if (!saved) throw new Error('No changes to save.');
  } catch (failure) {
    button.disabled = false;
    if (saved) render();
    error.textContent = t(failure.message);
    error.hidden = false;
    return;
  }
  closeDialog();
  showPatientDetails(null, 'directives', scroll);
  feedback('Patient details saved.');
  render();
}
function showCareEvent(id) {
  const event = careEvents().find(item => item.id === id);
  if (!event) return;
  if (event.chronologyResultId || event.transitionId) { openDialog(event.label, inlineEventBody(event), undefined, 'Care event'); return; }
  if (event.noteId) { showNote(event.noteId); return; }
  if (documentOf(event)) { showDocument(event.documentId); return; }
  if (event.medicationId) { showMedication(event.medicationId); return; }
  if (event.referralId) { handleReferralClick({ dataset: { referral: event.referralId } }, referralContext()); return; }
  if (event.imagingOrderId) { showImagingOrder(event.imagingOrderId); return; }
  if (event.operationId) { openCase(event.operationId, 'summary'); return; }
  if (event.scoreId || event.bodyMarkId) { openCaseEvent(event); return; }
  if (event.specialtyId) { openSpecialty(event.specialtyId); return; }
  if (event.attachmentId) { showAttachment(event.attachmentId); return; }
  if (openOrderEvent(event)) return;
  const encounter = record().encounters.find(item => item.id === event.encounterId);
  let content = `${patientIdentity()}<div class="spread"><span class="small muted">${r(encounter?.label || '')}</span><span class="badge ${event.status === 'Done' ? 'teal' : 'amber'}">${r(event.status)}</span></div>`;
  let footer = '';
  if (event.editable) {
    content += `<label class="field">${h(t("Event status"))}<span class="select-wrap"><select id="event-status" aria-label="${h(t("Event status"))}">${model.careEventStatuses.map(status => `<option value="${h(status)}" ${event.status === status ? 'selected' : ''}>${r(status)}</option>`).join('')}</select></span></label>${timeField('event-planned', 'Planned time', event.plannedAt)}<label class="field">${h(t("Indication"))}<textarea data-rich-text id="event-indication" aria-label="${h(t("Indication"))}" maxlength="2000" rows="3">${h(event.indication)}</textarea></label>${errorBox('event-error')}<p class="small muted">${r(event.result || 'No procedure report recorded. Changing the workflow status does not create a report.')}</p>`;
    footer = `<button class="secondary-button" data-history="${h(event.id)}">${h(t("Revision history"))}</button>${cancel()}<button class="primary-button" data-action="save-event">${h(t("Save changes"))}</button>`;
  } else if (event.reportId) {
    const report = record().imaging.find(item => item.id === event.reportId);
    content += report ? reportCard(report) : `<p class="small muted">${h(t("Report pending."))}</p>`;
  } else {
    content += `<p class="small">${event.orderId ? h(event.orderId) + ' · ' : ''}${event.values ? h(eventText(event)) : r(event.detail)}</p>`;
    if (event.type === 'laboratory' && event.indication) content += `<p class="small"><strong>${h(t('Indication'))}:</strong> ${h(event.indication)}</p>`;
    if (event.tests?.length) content += `<div><div class="eyebrow">${h(t("Ordered tests"))}</div><div class="draft-components">${event.tests.map(test => `<span>${r(test)}</span>`).join('')}</div></div><p class="small muted">${r(event.specimen || '')}${event.plannedAt ? ' · ' + stamp(event.plannedAt) : ''}</p>`;
    const observations = record().observations.filter(item => event.observationIds?.includes(item.id));
    content += resultDetail(resultForEvent(event, state.patientId, state.labResults), labContext());
    if (observations.length) content += `<div class="event-results">${observations.map(item => `<button class="result-chip" data-source="${h(item.id)}"><span>${r(model.tests[item.testId].shortLabel)}</span><strong>${resultNumber(item.value, item.decimals, num)} ${h(model.tests[item.testId].unit)}</strong></button>`).join('')}</div>`;
    if (event.result) content += `<div class="report-block"><div class="eyebrow">${h(t("Recorded result"))}</div>${richText(recordText(event.result))}</div>`;
    if (event.orderId && event.status === 'Ordered') footer = `<button class="primary-button" data-edit-order="${h(event.orderId)}">${icon('edit')}${h(t("Edit order"))}</button>`;
  }
  const fundingOrder = event.orderId && state.orders.find(order => order.id === event.orderId);
  if (fundingOrder?.studyId) content += `<p>${h(t('Study sponsor'))}: ${h(fundingOrder.studySponsor)} · ${h(fundingOrder.studyId)}</p>`;
  if (event.orderId) footer = `<button class="secondary-button" data-history="${h(event.orderId)}">${h(t("Revision history"))}</button>` + footer;
  const collection = state.role === 'clinician' && canAdminister(state.currentUser) && specimenTasks(record()).find(work => work.status === 'Awaiting collection' && (event.orderId ? work.orderId === event.orderId : work.sourceEventId === event.id));
  if (collection) footer += `<button class="primary-button" data-collect="${h(collection.id)}">${h(t(isPointOfCare(collection, state) ? 'Record result' : 'Collect specimen'))}</button>`;
  content += `<p class="disclaimer">${h(t("Recorded"))} ${date(event.time, { year: 'numeric' })} · ${time(event.time)}</p>`;
  openDialog(event.label, content, footer, event.type === 'procedure' ? 'Procedure event' : event.type === 'laboratory' ? 'Lab order event' : 'Care event');
  if (event.editable) pendingEventId = event.id;
}
function saveEvent() {
  try {
    const update = model.updateCareEvent(record(), pendingEventId, { status: dialog.querySelector('#event-status').value, plannedAt: readInputTime('#event-planned'), indication: dialog.querySelector('#event-indication').value });
    saveChange('events', update, 'Procedure event updated.', { errorId: 'event-error' });
  } catch (error) { const message = dialog.querySelector('#event-error'); message.textContent = t(error.message); message.hidden = false; }
}
function roleChooser() {
  const areas = switchableAreas();
  if (areas.length < 2) return;
  openDialog('Switch workspace', `<div class="role-options workspace-options">${areas.map(area => `<button data-role="${area.id}"><strong>${h(t(area.label))}</strong>${area.id === state.role ? `<span>${h(t('Selected'))}</span>` : ''}</button>`).join('')}</div>`, undefined, null);
}
function selectWard(wardId) {
  const department = departments.find(item => item.wards.some(ward => ward.id === wardId));
  if (wardId && !department) return;
  if (wardId !== state.wardId) {
    if (['overview', 'all'].includes(state.wardMode)) state.wardMode = 'map';
    state.planEdit = false;
  }
  state.departmentId = department?.id ?? null;
  state.wardId = wardId;
}
function unitChooser() {
  const hospital = searchableSelect('unit-hospital', 'Hospital', hospitals.map(item => [item.id, r(item.label)]), state.hospitalId || state.currentUser?.hospitalId, 'required');
  openDialog('Choose hospital and unit', `<form id="unit-form" class="note-form">${field('Hospital', hospital)}${field('Ward', wardPicker('unit-ward', state.wardId, 'Ward', state.currentUser))}${errorBox()}</form>`, `${cancel()}<button class="primary-button" data-action="apply-unit">${h(t('Apply'))}</button>`, null);
}
async function applyUnit() {
  const form = dialog.querySelector('#unit-form');
  if (!form.reportValidity()) return;
  const hospitalId = form.querySelector('#unit-hospital').value;
  const wardId = form.querySelector('#unit-ward').value;
  const user = state.currentUser;
  const cover = canCoverWard(user) && !canReadWard({ ...user, wardCover: null }, wardId) ? wardId : null;
  const changeCover = cover !== (user.wardCover?.wardId || null);
  if (changeCover && cover && !window.confirm(t('Cover {ward} until {time}? Access to this ward is logged.', {
    ward: recordText(wardById(cover).label), time: stamp(new Date(nowMs() + 12 * 3600000).toISOString()),
  }))) return;
  if (changeCover || hospitalId !== state.hospitalId) {
    const apply = dialog.querySelector('[data-action="apply-unit"]');
    apply.disabled = true;
    try {
      const data = changeCover ? await api('session/cover', { wardId: cover }, 'POST', { 'X-EHR-Hospital': hospitalId })
        : await api('workspace', undefined, 'GET', { 'X-EHR-Hospital': hospitalId });
      if (!form.isConnected || !privacy.accept(data.session)) return;
      state.hospitalId = hospitalId;
      state.lastChartPatientId = null;
      applyWorkspace(data);
    } catch (error) {
      if (form.isConnected) {
        apply.disabled = false;
        const notice = form.querySelector('.dialog-error');
        notice.textContent = t(error.message); notice.hidden = false;
      }
      return;
    }
  }
  selectWard(wardId);
  if (state.taskScope === 'ward') resetTaskFilters(wardById(wardId)?.label);
  closeDialog(); render(); root.querySelector('[data-action=choose-unit]')?.focus();
}

function showStaffItem(id, patientId) {
  const item = getStaffItems({ role: state.role, records, orders: state.orders, staffUpdates: state.staffUpdates }).find(item => item.id === id && item.patientId === patientId);
  if (!item || state.role === 'clinician') return;
  const source = records.find(record => record.patient.id === item.patientId);
  const canRelease = item.results.length || item.report;
  const statuses = staffStatuses[state.role].filter(status => (!item.untimed || ['Scheduled', 'Cancelled'].includes(status)) && (status !== 'Released' || canRelease));
  const readOnly = ['Released', 'Partially released', 'Cancelled'].includes(item.status);
  let content = `${patientIdentity(source.patient)}<p class="small muted">${stamp(item.time)}${item.specimen ? ' · ' + h(specimenText(item)) : ''}</p>${state.role === 'radiology' ? '' : staffItemExtras(item)}${item.indication && item.type === 'laboratory' ? `<p><strong>${h(t('Indication'))}:</strong> ${r(item.indication)}</p>` : ''}`;
  if (state.role === 'laboratory') {
    content += specimenLinks(item, h) + workItemExtras(item);
    if (item.labRoute === 'external') content += `<p class="small"><strong>${h(t('Performing laboratory'))}</strong> · ${h(labDestination(item))}</p>`;
    if (item.labRoute === 'external' && ['Awaiting collection', 'Collected'].includes(item.status)) {
      content += `<p class="small muted">${h(t('Laboratory staff select the performing laboratory at specimen receipt.'))}</p>`;
    }
  }
  if (item.tests.length) content += `<div class="draft-components">${item.tests.map(test => `<span>${r(test)}</span>`).join('')}</div>`;
  if (item.results.length) content += `<div class="event-results">${item.results.map(result => `<div class="result-chip"><span>${r(result.label)}</span><strong>${resultNumber(result.value, result.decimals, num)} ${h(result.unit)}</strong></div>`).join('')}</div>`;
  if (item.report) content += reportCard(item.report);
  else if (state.role === 'laboratory') content += resultEntry(item, labContext());
  if (state.role === 'radiology') content += imagingWorkItem(item);
  content += `<label class="field">${h(t("Workflow status"))}<span class="select-wrap"><select id="staff-status" aria-label="${h(t("Workflow status"))}" ${readOnly ? 'disabled' : ''}>${(readOnly ? [item.status] : statuses).map(status => `<option value="${h(status)}" ${item.status === status ? 'selected' : ''}>${state.role === 'radiology' && status === 'Performed' ? h(t('Performed: ready for reporting')) : r(status)}</option>`).join('')}</select></span></label>${readOnly ? '' : timeField('staff-at', state.role === 'radiology' ? 'Actual time of this step' : 'Actual time (collected, received or performed)', model.getDemoNow())}${readOnly ? '' : `${state.role === 'laboratory' && !item.collectedAt ? `<label class="field">${h(t('Collected by (name of who drew the sample)'))}<input id="staff-collected-by" maxlength="120" autocomplete="off"/></label>` : ''}<label class="field">${h(t('Late-entry reason (needed for a time more than 24 hours back)'))}<input id="staff-late-reason" maxlength="200" autocomplete="off" value="${h(item.history?.findLast(step => step.lateReason)?.lateReason || '')}"/></label><p class="small muted">${h(t('Allowed: not in the future, not before the previous step; up to 24 hours back, or up to 30 days back with a late-entry reason.'))}</p>`}${errorBox('staff-error')}`;
  // SIM16: the radiology order lifecycle follows the work, below the status it changes.
  if (state.role === 'radiology') content += staffItemExtras(item);
  openDialog(item.label, content, `${state.role === 'radiology' ? `<button class="secondary-button" data-patient="${h(item.patientId)}">${h(t('Open chart'))}</button>` : ''}<button class="secondary-button" data-history="${h(item.id)}" data-history-patient="${h(item.patientId)}">${h(t("Revision history"))}</button>${!readOnly ? `<button class="primary-button" data-action="save-staff">${h(t("Save workflow status"))}</button>` : ''}`, moduleName());
  pendingStaffItem = item;
  // SIM16 0f: the report's save and sign buttons sit in the footer, visible however long the work item is.
  dialog.querySelector('.dialog-footer')?.prepend(...dialog.querySelectorAll('.dialog-body [data-img-report]'));
  // SIM16 0c: the cancellation reason is asked only when cancelling.
  const reasonField = dialog.querySelector('#staff-reason')?.closest('.field'), statusSelect = dialog.querySelector('#staff-status');
  if (reasonField) { reasonField.hidden = statusSelect.value !== 'Cancelled'; statusSelect.addEventListener('change', () => { reasonField.hidden = statusSelect.value !== 'Cancelled'; }); }
  // SIM14 1L6: the patient's other samples at the same step are collected or received with this one; those planned within the hour start ticked.
  const sameDraw = state.role === 'laboratory' && !item.surgicalSpecimen && ['Awaiting collection', 'Collected'].includes(item.status) ? getStaffItems({ role: 'laboratory', records: [source], orders: state.orders, staffUpdates: state.staffUpdates }).filter(other => other.id !== item.id && !other.surgicalSpecimen && other.status === item.status && other.labRoute !== 'external' && !isPointOfCare(other, { orders: state.orders, records })) : [];
  if (sameDraw.length) dialog.querySelector('#staff-error')?.insertAdjacentHTML('beforebegin', `<fieldset class="choice-list"><legend>${h(t('Same draw: also record this step for'))}</legend>${sameDraw.map(other => `<label class="check-row"><input type="checkbox" data-same-draw="${h(other.id)}" ${Math.abs(Date.parse(other.time) - Date.parse(item.time)) <= 3600000 ? 'checked' : ''}/>${r(other.label)} · ${stamp(other.time)}</label>`).join('')}</fieldset>`);
  if (item.labRoute === 'external' && ['Awaiting collection', 'Collected'].includes(item.status)) {
    const workflow = dialog.querySelector('#staff-status');
    workflow.closest('label').insertAdjacentHTML('afterend',
      field('Partner laboratory at specimen receipt', select('staff-partner-lab', 'Performing laboratory',
        partnerLabs.map(lab => [lab.id, h(lab.name)]), partnerLabs[0].id)));
    const partner = dialog.querySelector('#staff-partner-lab').closest('label');
    partner.hidden = true;
    workflow.addEventListener('change', () => { partner.hidden = workflow.value !== 'Specimen received'; });
  }
  // Results can be typed with the receipt: the entry sits below the status and opens once the status is received or later.
  const early = dialog.querySelector('[data-lab-early]');
  if (early) {
    dialog.querySelector('#staff-error').after(early);
    statusSelect.addEventListener('change', () => { const open = ['Specimen received', 'In progress'].includes(statusSelect.value); early.querySelector('p').hidden = open; early.querySelector('section').hidden = !open; });
  }
}
// `then` runs after the status is saved, with the dialog kept as typed (lab results entered with the receipt).
function saveStaffItem(then) {
  const item = pendingStaffItem, status = dialog.querySelector('#staff-status').value;
  if (!item || ['Released', 'Cancelled'].includes(item.status) || item.role !== state.role || !staffStatuses[state.role]?.includes(status) || (status === 'Released' && !item.results.length && !item.report)) return;
  const early = !then && dialog.querySelector('[data-lab-early] section:not([hidden])');
  if (early && entryChanged(early)) { handleLabClick(early.querySelector('[data-lab-result="save"]'), labContext()); return; }
  const reason = dialog.querySelector('#staff-reason')?.value.trim();
  const scroll = dialog.scrollTop;
  let at = '';
  try { at = ['Collected', 'Specimen received', 'In progress', 'Performed'].includes(status) ? readInputTime('#staff-at', { useServerNow: true }) : ''; } catch (error) { const notice = dialog.querySelector('#staff-error'); notice.textContent = error.message; notice.hidden = false; return; }
  const collectedBy = ['Collected', 'Specimen received'].includes(status) && dialog.querySelector('#staff-collected-by')?.value.trim(), lateReason = at && dialog.querySelector('#staff-late-reason')?.value.trim();
  const performingLabId = status === 'Specimen received' && dialog.querySelector('#staff-partner-lab')?.value;
  const sameDraw = ['Collected', 'Specimen received'].includes(status) ? [...dialog.querySelectorAll('[data-same-draw]:checked')].map(input => input.dataset.sameDraw) : [];
  saveChange('staff', { id: item.id, patientId: item.patientId, role: state.role, status, ...(performingLabId ? { performingLabId } : {}), ...(sameDraw.length ? { sameDraw } : {}), ...(status === 'Cancelled' && reason ? { reason } : {}), ...(at ? { at } : {}), ...(collectedBy ? { collectedBy } : {}), ...(lateReason ? { lateReason } : {}) }, state.role === 'radiology' && status === 'Performed' ? 'Examination performed. It is waiting for the radiologist\'s report.' : 'Workflow status saved.', { errorId: 'staff-error', ...(then ? { keepDialog: true, afterSave() {
    // The saved step shows as the current status and its own fields go, so a refused results save keeps the typed values and its retry saves only the results.
    pendingStaffItem = getStaffItems({ role: state.role, records, orders: state.orders, staffUpdates: state.staffUpdates }).find(other => other.id === item.id && other.patientId === item.patientId) || item;
    dialog.querySelector('#staff-status').value = pendingStaffItem.status;
    dialog.querySelector('[data-same-draw]')?.closest('fieldset')?.remove();
    for (const stale of dialog.querySelectorAll('#staff-collected-by, #staff-partner-lab')) stale.closest('label')?.remove();
    then();
  } } : { afterSave() { showStaffItem(item.id, item.patientId); dialog.scrollTop = scroll; } }) });
}
function showLabTrend(sourceId) {
  const item = record().observations.find(row => row.id === sourceId);
  if (!item) return;
  const test = model.tests[item.testId], now = nowMs();
  const series = observationsFor(item.testId, 'all').filter(row => Number.isFinite(row.value) && Date.parse(row.time) <= now);
  const result = row => `${h(row.censored || '')}${resultNumber(row.value, row.decimals, num)} ${h(test.unit)}`;
  const collected = row => `${date(row.time, { year: 'numeric' })} · ${time(row.time)}`;
  const selected = `<button class="source-link" data-source="${h(item.id)}">${result(item)} · ${collected(item)}</button>`;
  // Closely spaced samples can overlap on a multi-year plot, particularly on a phone.
  const samples = series.length > 1 ? `<details class="trend-samples"><summary>${h(t('Results'))}</summary>${series.map(row =>
    `<button class="encounter-item" data-source="${h(row.id)}"><span>${collected(row)}</span><strong>${result(row)}</strong></button>`).join('')}</details>` : '';
  openDialog(test.label, `<div class="lab-trend-head">${selected}<div class="legend"><span class="reference"><i></i>${h(t(sharedReference(series) ? 'Reference interval' : 'Varies by sample'))}</span></div></div>${plot(item.testId, series, { range: 'all' })}${samples}`, '', t('All encounters'));
}

function showSource(id) {
  const item = record().observations.find(item => item.id === id);
  if (!item) return;
  const test = model.tests[item.testId];
  const encounter = record().encounters.find(encounter => encounter.id === item.encounterId);
  openDialog(test.label, `${patientIdentity()}<dl class="source-details"><dt>${h(t("Result"))}</dt><dd><strong>${h(item.censored || '')}${resultNumber(item.value, item.decimals, num)} ${h(test.unit)}</strong></dd>${item.material !== undefined ? `<dt>${h(t('Specimen material'))}</dt><dd>${r(item.material || 'Unknown blood sample type')}</dd>` : ''}<dt>${h(t("Reference"))}</dt><dd>${intervalText(item)} ${referenceOf(item).length ? h(test.unit) : ''} ${!referenceOf(item).length || state.labById.get(item.resultId)?.references?.[item.testId] ? '' : h(t('· demo interval'))}</dd><dt>${h(t("Collected"))}</dt><dd>${date(item.time, { year: 'numeric' })} / ${time(item.time)}</dd><dt>${h(t("Encounter"))}</dt><dd>${r(encounter?.label || item.encounterId)}</dd><dt>${h(t("Source"))}</dt><dd>${h(t(item.source || (item.resultId ? 'Laboratory result entry' : "Synthetic laboratory record")))}</dd><dt>${h(t("Record ID"))}</dt><dd class="source-record-id">${h(item.id)}</dd></dl>`, undefined, 'Source record');
  if (item.resultId) dialog.querySelector('.dialog-body').insertAdjacentHTML('beforeend', resultDetail(state.labById.get(item.resultId), labContext()));
}

function noteActions(note) {
  if (!note.version) return '';
  const writable = state.role === 'clinician' && documentAccessLevel(state.currentUser, note.kind) === 'write';
  const ids = [note.id, ...record().notes.filter(item => item.addendumTo === note.id).map(item => item.id)].join(' ');
  return `<div class="document-actions row wrap"><button class="text-button" data-note-review="${h(ids)}">${h(t('Revision history'))}</button>${writable && note.status === 'Signed' && !note.addendumTo ? `<button class="text-button" data-note-append="${h(note.id)}">${icon('plus')}${h(t('Add addendum'))}</button>` : ''}${writable && note.canEdit ? `<button class="text-button" data-note-correct="${h(note.id)}">${icon('edit')}${h(t(note.status === 'Signed' ? 'Correct entry' : 'Edit note'))}</button>` : ''}</div>`;
}
function noteProvenance(note) {
  return [
    note.version ? h(t('Revision {number}', { number: note.version })) : '',
    note.signedBy ? noteSignatureInfo(note) : '',
    // The care team's doctors are named, so the countersignature has a visible owner; any other doctor may still sign.
    note.status === 'Awaiting signature' && note.supervised ? h(t('Needs countersignature by a mentor nurse')) : note.status === 'Awaiting signature' ? h(record().patient.clinician ? t('Needs countersignature by a supervising doctor: {names}', { names: record().patient.clinician }) : t('Needs countersignature by a supervising doctor')) : '',
    note.status === 'Draft' && note.returned ? `<span class="badge amber">${h(t('Returned for correction by {name}: {reason}', { name: note.returned.by, reason: note.returned.reason }))}</span>` : '',
    note.updatedAt ? h(t('Corrected {time}', { time: stamp(note.updatedAt) })) : '',
    note.copiedFrom ? `<span class="badge amber">${h(t('Contains text copied from the entry of {time} by {name}', { time: stamp(note.copiedFrom.time), name: note.copiedFrom.author }))}</span>` : '',
    note.movedAt && note.status !== 'Voided' ? `<span class="badge amber">${h(t('Moved from another chart {time} by {name}: {reason}', { time: stamp(note.movedAt), name: note.movedBy, reason: note.moveReason }))}</span>` : '',
  ].filter(Boolean).join(' · ');
}
function showNote(id) {
  const note = record().notes.find(item => item.id === id);
  if (!note || documentAccessLevel(state.currentUser, note.kind) === 'none') return;
  const writable = documentAccessLevel(state.currentUser, note.kind) === 'write';
  const provenance = noteProvenance(note);
  openDialog(note.title, `<p class="note-source-meta">${noteStatusBadge(note)} ${note.version ? h(note.author) : r(note.author)} · ${date(noteTime(note), { year: 'numeric' })} \u00b7 ${time(noteTime(note))}${note.endTime ? '–' + time(note.endTime) : ''}${note.status === 'Voided' ? ` · <span class="badge neutral">${r(note.status)}</span>` : ''}${note.eventTime ? ` · <span class="badge amber">${h(t('Recorded {time} · entered later', { time: stamp(note.time) }))}</span>` : ''}${provenance ? ' · ' + provenance : ''}</p>${savedHistoryComparison(record(), note, stamp)}<div class="note-source-body">${noteBodyHtml(note)}</div>${addendaHtml(note)}${note.canSign && note.status === 'Awaiting signature' ? `<label class="field" id="note-return-field" hidden>${h(t('What needs correcting'))}<textarea id="note-return-reason" rows="2" maxlength="500" aria-label="${h(t('What needs correcting'))}"></textarea></label>` : ''}${errorBox('note-sign-error')}`, `${releaseAction(note)}${writable && note.version && note.status === 'Signed' && !note.addendumTo && state.role === 'clinician' ? addButton('Add addendum', `data-note-addendum="${h(note.id)}"`) : ''}${note.version ? `<button class="secondary-button" data-note-history="${h([note.id, ...record().notes.filter(item => item.addendumTo === note.id).map(item => item.id)].join(' '))}">${h(t("Revision history"))}</button>` : ''}${writable && note.version && note.status !== 'Voided' && !note.addendumTo && (note.canEdit || state.currentUser?.admin) ? `<button class="secondary-button" data-note-move="${h(note.id)}">${h(t('Move to another patient'))}</button>` : ''}${writable && note.version && !['Draft', 'Voided'].includes(note.status) && (note.canEdit || state.currentUser?.admin) ? `<button class="secondary-button" data-note-error="${h(note.id)}">${h(t('Mark as entered in error'))}</button>` : ''}${writable && note.canSign ? `${note.status === 'Awaiting signature' ? `<button class="secondary-button" data-return-note="${h(note.id)}">${h(t('Return for correction'))}</button>` : ''}<button class="primary-button" data-sign-note="${h(note.id)}">${h(t('Sign entry'))}</button>` : ''}${writable && note.canEdit ? `<button class="secondary-button" data-edit-note="${h(note.id)}">${icon('edit')}${h(t(note.status === 'Signed' ? 'Correct entry' : 'Edit note'))}</button>` : ''}${writable && note.canEdit && note.status === 'Draft' ? `<button class="secondary-button" data-note-void="${h(note.id)}">${h(t('Delete draft'))}</button><button class="primary-button" data-note-finish="${h(note.id)}">${h(t(signLabel(note)))}</button>` : ''}`, null);
}
// Addenda are separate dated entries linked to a signed note; the note itself stays as signed.
function addendaHtml(note) {
  if (note.addendumTo) return `<p><button class="source-link" data-note="${h(note.addendumTo)}">${h(t('Addendum to {title}', { title: recordText(note.addendumToTitle || '') }))}</button></p>`;
  const addenda = record().notes.filter(item => item.addendumTo === note.id && item.status !== 'Voided');
  return addenda.length ? `<section class="note-addenda"><h3>${h(t('Addenda'))}</h3>${addenda.map(item => `<article><p class="small muted">${h(t('Addendum by {name} · {time}', { name: item.author, time: stamp(item.time) }))} ${noteStatusBadge(item)}</p>${richText(item.body)}<button class="text-button" data-note="${h(item.id)}">${h(t('Open addendum'))}</button></article>`).join('')}</section>` : '';
}
function showNoteAddendum(id) {
  const note = record().notes.find(item => item.id === id);
  if (!note?.version || note.status !== 'Signed' || note.addendumTo || state.role !== 'clinician' || documentAccessLevel(state.currentUser, note.kind) !== 'write') return;
  openDialog('Add addendum', `<form id="note-addendum-form" class="stack"><p>${h(t('The addendum is saved as a separate dated entry under {title}. The signed note does not change.', { title: recordText(note.title) }))}</p><label class="field">${h(t('Addendum'))}<textarea id="addendum-body" maxlength="20000" rows="6" required spellcheck="true" lang="${getLanguage()}"></textarea></label>${errorBox('addendum-error')}</form>`, footer('note-addendum-form', 'Save addendum'), 'Documentation');
  dialog.querySelector('#note-addendum-form').addEventListener('submit', event => {
    event.preventDefault();
    saveChange(`notes/${encodeURIComponent(id)}/addendum`, { body: dialog.querySelector('#addendum-body').value }, 'Addendum saved.', { errorId: 'addendum-error', afterSave: () => showNote(id) });
  });
}
// "Saved under the wrong patient": the entry moves with its author and time; the wrong chart keeps a placeholder.
function showNoteMove(id) {
  const note = record().notes.find(item => item.id === id), others = records.filter(item => item.patient.id !== state.patientId && !item.restricted);
  if (!note || documentAccessLevel(state.currentUser, note.kind) !== 'write') return;
  const encounters = patientId => records.find(item => item.patient.id === patientId)?.encounters.map(item => `<option value="${h(item.id)}" ${item.status === 'Active' ? 'selected' : ''}>${r(item.label)}</option>`).join('') || '';
  openDialog('Move to another patient', `<form id="note-move-form" class="stack" data-note="${h(id)}"><p>${h(t('{title} by {author} moves with its author and time. This chart keeps an "entered in error" entry without the text; both charts record the move.', { title: recordText(note.title), author: note.author }))}</p><div class="field-grid">${patientPicker('move-patient', 'Correct patient', others, null)}<label class="field">${h(t('Encounter'))}<span class="select-wrap"><select data-searchable id="move-encounter" aria-label="${h(t('Encounter'))}" required></select></span></label></div><label class="field">${h(t('Reason'))}<input id="move-reason" maxlength="200" required value="${h(t('Saved under the wrong patient'))}"/></label>${errorBox('move-error')}</form>`, footer('note-move-form', 'Move entry'), 'Documentation');
  dialog.querySelector('#move-patient').addEventListener('change', event => { dialog.querySelector('#move-encounter').innerHTML = encounters(event.target.value); });
  dialog.querySelector('#note-move-form').addEventListener('submit', event => {
    event.preventDefault();
    saveChange(`notes/${encodeURIComponent(id)}/move`, { patientId: dialog.querySelector('#move-patient').value, encounterId: dialog.querySelector('#move-encounter').value, reason: dialog.querySelector('#move-reason').value.trim() }, 'Entry moved to the correct patient.', { errorId: 'move-error' });
  });
}
// A finished entry that should not exist leaves the chart with a reason; Cancel returns to the note.
function showNoteError(id) {
  const note = record().notes.find(item => item.id === id);
  if (!note || documentAccessLevel(state.currentUser, note.kind) !== 'write') return;
  openDialog('Mark as entered in error', `<form id="note-error-form" class="stack"><p>${h(t('{title} by {author} and its addenda leave the chart. The text is kept in the revision history.', { title: recordText(note.title), author: note.author }))}</p><label class="field">${h(t('Reason for marking as entered in error'))}<input id="note-error-reason" maxlength="200" required/></label>${errorBox('note-error-message')}</form>`, footer('note-error-form', 'Mark as entered in error'), 'Documentation');
  dialog.querySelector('#note-error-form').addEventListener('submit', event => {
    event.preventDefault();
    saveChange(`notes/${encodeURIComponent(id)}/error`, { expectedVersion: note.version, reason: dialog.querySelector('#note-error-reason').value.trim() }, 'Entry marked as entered in error.', { errorId: 'note-error-message' });
  });
}
// A short-lived tab draft can recover an accidental reload. Signing out clears it.
const draftPrefix = 'ehr.noteDraft.';
const noteDrafts = {
  hasUnsaved() {
    try {
      return Object.keys(sessionStorage).some(key => key.startsWith(draftPrefix) && noteDrafts.get(key.slice(draftPrefix.length)));
    } catch { return false; }
  },
  get: key => {
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftPrefix + key));
      if (Number.isFinite(draft?.at) && Date.now() - draft.at < 30 * 60000) return draft;
    } catch { /* Missing or invalid drafts are discarded. */ }
    noteDrafts.delete(key);
    return null;
  },
  set: (key, draft) => { try { sessionStorage.setItem(draftPrefix + key, JSON.stringify(draft)); return true; } catch { return false; } },
  delete: key => { try { sessionStorage.removeItem(draftPrefix + key); } catch { /* Storage unavailable. */ } },
  clear: () => {
    seenLists.clear();
    try {
      for (const key of Object.keys(sessionStorage)) if (key.startsWith(draftPrefix)) sessionStorage.removeItem(key);
    } catch { /* Storage unavailable. */ }
  },
};
try {
  for (const key of Object.keys(sessionStorage)) if (key.startsWith(draftPrefix)) noteDrafts.get(key.slice(draftPrefix.length));
} catch { /* Storage unavailable. */ }
addEventListener('pagehide', () => preserveNoteDraft());
function noteDraftKey({ patientId, id, referralId, kind, encounterId, historyVisit }) {
  const key = id || referralId || (kind === 'medical-history' ? 'history|' + encounterId + '|' + historyVisit : 'new');
  return [state.currentUser?.id, patientId, key].join('|');
}
function newNoteDraft(patientId, encounterId) {
  const chart = recordsById.get(patientId), visit = chart?.encounters.find(item => item.id === encounterId);
  return noteDrafts.get(noteDraftKey({ patientId })) || (canStartHistory(chart, visit) &&
    noteDrafts.get(noteDraftKey({ patientId, encounterId, kind: 'medical-history', historyVisit: historyVisitKey(visit) })));
}
function preserveNoteDraft() {
  const form = dialog.querySelector('#note-form');
  if (!pendingNote || !state.currentUser || !form || !unsavedNote(form)) return;
  const values = Object.fromEntries([...form.querySelectorAll('input[id]:not([data-choice-search]),select[id],textarea[id]')].map(input => [input.id, { value: input.value, checked: input.checked, ...(input.multiple ? { selected: [...input.selectedOptions].map(option => option.value) } : {}) }]));
  // Only an open comparison can advance the revision used on resubmit.
  // Reopening an unresolved draft must trigger review again.
  const { conflict, ...note } = pendingNote;
  // Keep a visit's unfinished history separate from a different entry in the same tab.
  if (!note.id && !note.referralId) {
    note.kind = values['note-kind'].value;
    note.encounterId = values['note-encounter']?.value || note.encounterId;
    note.historyVisit = form.dataset.historyVisit;
  }
  const saved = noteDrafts.set(noteDraftKey(note), { note, values, originalAudience: form.dataset.originalAudience,
    originalEventTime: form.querySelector('#note-time-value').dataset.originalTime, timeEditing: !form.querySelector('#note-time-editor').hidden, at: Date.now() });
  if (saved && noteDraftKey(note) !== noteDraftKey(pendingNote)) {
    noteDrafts.delete(noteDraftKey(pendingNote));
    pendingNote.kind = note.kind;
    pendingNote.encounterId = note.encounterId;
    pendingNote.historyVisit = note.historyVisit;
  }
  return saved;
}
// Recovery stays in the current signed-in tab. Only an explicit save writes
// to the chart, including the review and audience checks for copied text.
function bindHistoryRecovery(form) {
  const status = document.createElement('span');
  status.className = 'history-local-save';
  status.setAttribute('role', 'status');
  status.title = t('Kept in this tab for 30 minutes. Save a draft to continue in another session.');
  dialog.querySelector('.dialog-footer').prepend(status);
  let timer;
  function schedule(event) {
    if (!event.target.id || event.target.matches('[data-rich-block],input[type="search"]')) return;
    clearTimeout(timer);
    status.replaceChildren();
    if (form.querySelector('#note-kind').value !== 'medical-history') return;
    timer = setTimeout(() => {
      if (!form.isConnected || !pendingNote || !state.currentUser) return;
      if (!unsavedNote(form)) {
        noteDrafts.delete(noteDraftKey(pendingNote));
        return;
      }
      if (preserveNoteDraft()) status.innerHTML = icon('check') + h(t('Saved in this tab'));
      else status.textContent = t('Tab recovery unavailable. Save a draft.');
    }, 750);
  }
  form.addEventListener('input', schedule);
  form.addEventListener('change', schedule);
}
function noteTimeField(note) {
  const value = note?.eventTime || note?.time || model.getDemoNow();
  return `<div class="note-time"><input type="hidden" id="note-time-value" value="${h(note?.eventTime || '')}" data-original-time="${h(note?.eventTime || '')}"/><button type="button" class="inline-edit" data-note-time-edit data-default-time="${h(value)}" aria-expanded="false" aria-controls="note-time-editor" aria-label="${h(t('Change {field}', { field: t('Date and time') }))}"><span class="muted">${h(t('Event time'))}</span> <span data-note-time-label>${h(formatInputTime(value))}</span>${icon('edit')}</button><div id="note-time-editor" hidden>${timeField('note-time', 'Date and time', value, 'Date and time', { compact: true })}${errorBox('note-time-error')}</div></div>`;
}
function closeNoteTime(form) {
  for (const popup of form.querySelectorAll('#note-time-editor .date-picker-popover:popover-open')) popup.hidePopover();
  form.querySelector('#note-time-editor').hidden = true;
  const input = form.querySelector('#note-time'), button = form.querySelector('[data-note-time-edit]');
  input.disabled = true;
  input.value = formatInputTime(form.querySelector('#note-time-value').value || button.dataset.defaultTime);
  button.hidden = false;
  button.setAttribute('aria-expanded', 'false');
  button.focus();
}
function openNoteTime(form) {
  const input = form.querySelector('#note-time'), button = form.querySelector('[data-note-time-edit]');
  if (!form.querySelector('#note-time-editor').hidden) { input.focus(); return; }
  input.value = formatInputTime(form.querySelector('#note-time-value').value || button.dataset.defaultTime);
  input.disabled = false;
  input.setCustomValidity('');
  form.querySelector('#note-time-error').hidden = true;
  form.querySelector('#note-time-editor').hidden = false;
  button.hidden = true;
  button.setAttribute('aria-expanded', 'true');
  input.focus(); input.select();
}
function applyNoteTime(form) {
  const input = form.querySelector('#note-time'), value = form.querySelector('#note-time-value'), button = form.querySelector('[data-note-time-edit]'), error = form.querySelector('#note-time-error');
  try {
    const parsed = readInputTime('#note-time');
    if (!parsed) throw new Error(t('Fill in this field.'));
    const previous = value.value || button.dataset.defaultTime, unchanged = input.value.trim() === formatInputTime(previous);
    if (!unchanged && Date.parse(parsed) > nowMs() + 60000) throw new Error(t('The time cannot be in the future.'));
    if (!unchanged && Date.parse(parsed) < nowMs() - 7 * day) throw new Error(t('Choose an event time within the last 7 days.'));
    if (!unchanged) value.value = parsed;
    form.querySelector('[data-note-time-label]').textContent = formatInputTime(value.value || button.dataset.defaultTime);
    value.dispatchEvent(new Event('input', { bubbles: true }));
    closeNoteTime(form);
    return true;
  } catch (failure) {
    error.textContent = t(failure.message); error.hidden = false;
    input.setCustomValidity(error.textContent); input.focus();
    return false;
  }
}
function bindNoteTime(form, draft) {
  const input = form.querySelector('#note-time'), value = form.querySelector('#note-time-value');
  input.required = true; input.disabled = true;
  if (draft?.originalEventTime !== undefined) value.dataset.originalTime = draft.originalEventTime;
  const legacy = draft?.values['note-event-time']?.value;
  if (legacy && !draft.values['note-time-value']) {
    input.value = legacy;
    try { value.value = readInputTime('#note-time'); }
    catch (failure) {
      openNoteTime(form); input.value = legacy;
      const error = form.querySelector('#note-time-error'); error.textContent = t(failure.message); error.hidden = false;
    }
  }
  if (draft?.timeEditing) {
    openNoteTime(form);
    input.value = draft.values['note-time']?.value || '';
  }
  form.querySelector('[data-note-time-label]').textContent = formatInputTime(value.value || form.querySelector('[data-note-time-edit]').dataset.defaultTime);
  // SIM12 4O3: the edit button focuses the typed field; the calendar opens from its own button (it took the focus, so typing was lost).
  form.querySelector('[data-note-time-edit]').addEventListener('click', () => openNoteTime(form));
  input.addEventListener('date-picker-commit', () => applyNoteTime(form));
  input.addEventListener('date-picker-cancel', () => closeNoteTime(form));
  // A picker closed by a click elsewhere (such as Save) keeps the date and time chosen in it; before this, Save kept the clock time.
  form.querySelector('#note-time-editor').addEventListener('beforetoggle', event => {
    const popup = event.target, day = popup.querySelector?.('[data-calendar-day][aria-pressed="true"]')?.dataset.calendarDay;
    const clock = parseTimeInput(popup.querySelector?.('[data-picker-time]')?.value);
    if (event.newState !== 'closed' || !popup.matches?.('.date-picker-popover') || !day || !clock || input.disabled) return;
    const [y, m, d] = day.split('-');
    input.value = `${[d, m, y].join(getLanguage() === 'et' ? '.' : '/')} ${clock}`;
  }, true);
  form.querySelector('#note-time-editor').addEventListener('keydown', event => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeNoteTime(form); }
    else if (event.key === 'Enter' && event.target === input) { event.preventDefault(); applyNoteTime(form); }
  });
}
// SIM12 3P3: open critical results or deterioration alerts tell a therapist to check with the doctor before mobilising.
const mobilisationCaution = alerts => (alerts && workingRoleFor(state.currentUser) === 'physiotherapist' ? `<div class="feedback warning critical-banner" role="alert"><span><strong>${h(t('Check with the doctor before mobilising'))}</strong> · ${h(t('The alerts below are open for this patient.'))}</span>${writableDocumentTypes().length ? `<button class="secondary-button" data-action="new-document">${h(t('Record the doctor’s advice'))}</button>` : ''}</div>` : '') + alerts;
// Trainees and supervised students send notes for countersignature; everyone else signs.
const signLabel = note => ['student', 'resident'].includes(note?.authorRole || workingRoleFor(state.currentUser)) || (note ? note.supervised : state.currentUser?.supervised) ? 'Submit for signature' : 'Sign and save';
function showNoteComposer(kind = null, note = null, referral = null, preparedText = null) {
  if (state.role !== 'clinician' || !state.currentUser || (note && !note.canEdit)) return;
  const types = writableDocumentTypes();
  if (!types.length || ((kind || note?.kind) && documentAccessLevel(state.currentUser, note?.kind || kind) !== 'write')) return;
  const encounterId = note?.encounterId || composerEncounterId(record(), referral?.encounterId, state.encounterId);
  const visit = record().encounters.find(item => item.id === encounterId);
  const allowHistory = Boolean(note) || canStartHistory(record(), visit);
  if (!allowHistory && kind === 'medical-history') return;
  const preferred = kind || (activeDocumentKind() !== 'all' ? activeDocumentKind() : lastNoteKind.get(noteKindKey(encounterId)) || firstNoteKind(encounterId, types) || defaultDocumentationType(workingRoleFor(state.currentUser), false, state.currentUser.specialty));
  const available = types.filter(type => type.id !== 'medical-history' || allowHistory);
  if (!available.length) return;
  const selectedKind = available.some(type => type.id === preferred) ? preferred : available[0].id;
  const composer = { id: note?.id, patientId: state.patientId, kind: note?.kind || selectedKind, encounterId, historyVisit: historyVisitKey(visit), version: note?.version, status: note?.status, referralId: referral?.id };
  const savedDraft = !kind && !note && !referral ? newNoteDraft(state.patientId, encounterId) : noteDrafts.get(noteDraftKey(composer));
  const draft = savedDraft && types.some(type => type.id === savedDraft.note.kind) ? savedDraft : null;
  const historySetting = field('Treating department', '<input id="history-setting" readonly/>');
  openDialog(note ? 'Edit entry' : 'New entry', `<form id="note-form" class="note-form">${patientIdentity()}<div class="note-author-line"><span>${h(t('Patient'))}</span><strong>${h(person().name)}</strong><span>${h(t('Author'))}</span><strong>${h(state.currentUser.name)}</strong>${noteTimeField(note)}</div><div class="field-grid"><label class="field">${h(t('Document type'))}<span class="select-wrap"><select id="note-kind" aria-label="${h(t('Document type'))}" ${note ? 'disabled' : ''}>${types.map(type => `<option value="${type.id}" ${composer.kind === type.id ? 'selected' : ''}>${r(type.label)}</option>`).join('')}</select></span></label>${record().encounters.length ? `<label class="field">${h(t('Encounter'))}<span class="select-wrap"><select data-searchable id="note-encounter" aria-label="${h(t('Encounter'))}" ${note ? 'disabled' : ''}>${record().encounters.map(item => `<option value="${h(item.id)}" ${item.id === encounterId ? 'selected' : ''}>${r(item.label)}</option>`).join('')}</select></span></label>` : `<div class="field"><span>${h(t('Encounter'))}</span><p class="small">${h(t('This patient has no visit or stay yet. A note is written in a visit or stay.'))}</p>${canAdmit(state.currentUser) ? `<button type="button" class="secondary-button" data-note-start-visit>${h(t('Start an outpatient visit'))}</button>` : ''}</div>`}${historySetting}<div id="note-end-wrap" ${composer.kind === 'procedure' || note?.endTime ? '' : 'hidden'}>${timeField('note-end-time', 'End time (optional)', note?.endTime || '', 'End time')}${!note || note.kind === 'procedure' && note.status === 'Draft' ? procedureLinkField(state.patientId) : ''}</div></div>${note || referral ? '' : openRequestsNotice(referralContext(), !referralAnswerKinds.includes(composer.kind))}<label class="field">${h(t('Note text'))}<textarea data-rich-text id="note-body" aria-label="${h(t('Note text'))}" maxlength="20000" rows="9" spellcheck="true" lang="${getLanguage()}" required>${h(draft?.values['note-body']?.value ?? note?.body ?? noteTemplate(record(), encounterId, composer.kind, t))}</textarea></label>${dictationButton('note-body')}${aiFormatButton('note-body')}${note ? '' : templatePicker(composer.kind)}${noteAudienceFields(note, state.demoUsers, state.currentUser)}${noteTools(note)}${referral || composer.kind === 'consultation' ? notePicker(encounterId) : ''}${errorBox('note-error')}<div id="note-conflict"></div></form>`, `${cancel()}${reminderButton(state.currentUser, state.patientId, !referral && composer.kind !== 'consultation')}<button type="button" class="secondary-button" data-note-save-draft>${h(t('Save draft'))}</button><button type="submit" form="note-form" class="primary-button" data-note-save-final name="status" value="Signed">${h(t(signLabel(note)))}</button>`, note ? 'Revise entry' : 'Documentation');
  pendingNote = composer;
  if (note?.status === 'Signed') {
    changeReasonField();
    const reason = dialog.querySelector('#change-reason');
    reason.required = state.settings?.changeReason === 'required';
    dialog.querySelector('#note-error').before(reason.closest('label'));
  }
  const noteForm = dialog.querySelector('#note-form');
  if (note) composer.originalBody = noteForm.querySelector('#note-body').value;
  noteForm.dataset.originalAudience = draft?.originalAudience ?? JSON.stringify(readNoteAudience(noteForm));
  if (draft) {
    noteForm.dataset.restoredDraft = 'true';
    pendingNote = { ...draft.note };
    delete pendingNote.conflict;
    for (const [id, saved] of Object.entries(draft.values)) {
      const input = dialog.querySelector('#' + id);
      if (!input) continue;
      if (id === 'note-allowed-users' && saved.selected) input.value = JSON.stringify(saved.selected);
      else if (saved.selected) for (const option of input.options) option.selected = saved.selected.includes(option.value);
      else input.value = saved.value;
      if ('checked' in input) input.checked = saved.checked;
    }
    dialog.querySelector('#note-form').insertAdjacentHTML('afterbegin', `<p class="feedback">${h(t('Your draft was restored in this tab. Save it to add it to the chart.'))}</p>`);
  }
  syncNoteAudience(dialog.querySelector('#note-form'));
  bindNoteTime(dialog.querySelector('#note-form'), draft);
  bindNoteTools();
  if (pendingNote.copiedFrom) {
    const source = record().notes.find(item => item.id === pendingNote.copiedFrom) ||
      legacyHistory(state.nursing?.entries || [], state.patientId, pendingNote.copiedFrom);
    if (source) markCopied(source, true);
  }
  bindHistoryRecovery(noteForm);
  if (preparedText && !draft && !note) fillDraftForm({ 'note-body': preparedText });
  bindAnamnesis(noteForm, {
    record: record(), entries: state.nursing?.entries || [], copied: markCopied, editing: note, upgradeRichTextEditors,
    stamp: value => `${date(value, { year: 'numeric' })} · ${time(value)}`,
    medicines: (record().homeMedications || []).filter(item => item.status === 'Taking' && !model.homeCourseEnded(item))
      .map(item => [recordText(item.name), recordText(item.dose || ''), recordText(item.frequency || '')].filter(Boolean).join(' ')),
    allergies: allergyEntries(person()).map(item => item.allergen),
  }).focus();
  chat.bindNote(noteForm, Boolean(preparedText));
}
// Note editor aids: today's vitals and results, copy forward of the previous entry of this type, and personal quick phrases.
const phraseOptions = () => `<option value="">${h(t('Choose a quick phrase'))}</option>${(state.currentUser?.phrases || []).map(item => `<option value="${h(item.code)}">${h(`${item.code} · ${item.text.slice(0, 80)}`)}</option>`).join('')}`;
const phraseList = () => (state.currentUser?.phrases || []).map(item => `<div class="row wrap"><span><strong>.${h(item.code)}</strong> · ${h(item.text.slice(0, 80))}</span><button type="button" class="text-button" data-phrase-delete="${h(item.code)}" aria-label="${h(t('Delete quick phrase .{code}', { code: item.code }))}">${h(t('Delete'))}</button></div>`).join('');
function noteTools(note) {
  // SIM17: a social worker's note has no use for vitals or lab results.
  const clinical = workingRoleFor(state.currentUser) !== 'social-worker';
  return `<div class="note-tools"><div class="row">${clinical ? `<button type="button" class="text-button" data-note-insert="vitals">${h(t("Insert today's vitals"))}</button><button type="button" class="text-button" data-note-insert="results">${h(t("Insert today's results"))}</button>` : ''}${note ? '' : `<button type="button" class="text-button" data-note-copy="1">${h(t('Copy from previous entry'))}</button>`}</div><label class="field">${h(t('Quick phrase'))}<span class="select-wrap"><select data-searchable id="note-phrase">${phraseOptions()}</select></span><span class="small muted">${h(t('Personal text snippets. Type .code in the note, then press Space or Tab to expand.'))}</span></label><details class="note-phrase-new"><summary>${h(t('Manage quick phrases'))}</summary><div id="note-phrase-list" class="stack">${phraseList()}</div><div class="field-grid"><label class="field">${h(t('Short code'))}<input id="phrase-code" maxlength="20"/></label><label class="field">${h(t('Phrase'))}<textarea id="phrase-text" rows="2" maxlength="2000"></textarea></label></div><button type="button" class="secondary-button" data-phrase-save="1">${h(t('Save quick phrase'))}</button></details></div><div id="note-copied"></div>`;
}
// A consultation answer is compiled like a discharge summary: lines from the encounter's diagnoses, course, results and medicines.
let noteCompiled = [];
function notePicker(encounterId) {
  noteCompiled = [...caseItems(record(), encounterId), ...medicationRows(record(), encounterId, 'epicrisis').map(row => ({ section: 'medications', text: summaryMedicineLine(row) }))];
  const labels = { ...Object.fromEntries(documentSections.epicrisis), medications: 'Medications' };
  return `<details class="reversal-preview"><summary>${h(t('Compile from the record'))}</summary><div class="stack">${noteCompiled.map((item, index) => `<label class="check-row"><input type="checkbox" data-note-item="${index}"/><span><strong>${h(t(labels[item.section]))}</strong> · ${h(plainText(item.text))}</span></label>`).join('') || `<p class="empty">${h(t('Nothing to insert from this source.'))}</p>`}</div><button type="button" class="secondary-button" data-note-compile="1">${h(t('Insert selected'))}</button></details>`;
}
function insertNoteText(text) {
  const area = dialog.querySelector('.anamnesis:not([hidden])');
  const section = area?.querySelector('[data-current-field]') || area?.querySelector('textarea');
  if (!section) return insertRichText(dialog.querySelector('#note-body'), text);
  if (section.hasAttribute('data-rich-text')) {
    insertRichText(section, text);
    section.focus();
    return;
  }
  const before = section.value.slice(0, section.selectionStart);
  section.setRangeText((before && !before.endsWith('\n') ? '\n' : '') + text + '\n', section.selectionStart, section.selectionEnd, 'end');
  section.dispatchEvent(new Event('input', { bubbles: true }));
  section.focus();
}
function usePhrase(input) {
  const code = input.value.trim().replace(/^\./, '').toLocaleLowerCase(), phrase = (state.currentUser?.phrases || []).find(item => item.code.toLocaleLowerCase() === code);
  if (!phrase) return false;
  insertNoteText(phrase.text);
  input.value = '';
  return true;
}
function bindNoteTools() {
  const input = dialog.querySelector('#note-phrase');
  input?.addEventListener('change', () => usePhrase(input));
  const form = dialog.querySelector('#note-form'), body = form.querySelector('#note-body');
  form.querySelector('#note-audience').addEventListener('change', () => syncNoteAudience(form));
  // Copy forward is only offered when this type has an earlier entry; a chosen type is remembered for the next new entry.
  const kindSelect = form.querySelector('#note-kind'), copy = form.querySelector('[data-note-copy]');
  const reminder = dialog.querySelector('[data-remind]');
  if (reminder && !pendingNote?.referralId) {
    const syncReminder = () => { reminder.hidden = kindSelect.value !== 'consultation'; };
    kindSelect.addEventListener('change', syncReminder);
    syncReminder();
  }
  const syncCopy = () => { if (!copy) return; copy.disabled = !previousEntry(record(), kindSelect.value); copy.title = copy.disabled ? t('No earlier entry of this type to copy.') : ''; };
  kindSelect.addEventListener('change', () => { form.querySelector('#note-end-wrap').hidden = kindSelect.value !== 'procedure' && !pendingNote?.id; lastNoteKind.set(noteKindKey(form.querySelector('#note-encounter')?.value || pendingNote.encounterId), kindSelect.value); syncCopy(); form.querySelector('#note-open-requests')?.toggleAttribute('hidden', !referralAnswerKinds.includes(kindSelect.value)); });
  syncCopy();
  // The involuntary treatment decision is a legal record, not a note: a psychiatrist writing a psychiatric note can open it here.
  if (!pendingNote?.id && isPsychiatrist(state.currentUser)) {
    kindSelect.closest('.field-grid').insertAdjacentHTML('afterend', `<p data-note-legal hidden>${addButton('Involuntary treatment', 'data-spc-new="involuntary"')}</p>`);
    const legal = form.querySelector('[data-note-legal]'), syncLegal = () => { legal.hidden = kindSelect.value !== 'psychiatry'; };
    legal.addEventListener('click', () => preserveNoteDraft());
    kindSelect.addEventListener('change', syncLegal);
    syncLegal();
  }
  form.addEventListener('keydown', event => {
    if (![' ', 'Tab'].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing) return;
    const target = event.target.matches('.rich-text-surface') ? event.target.closest('.rich-text-editor').querySelector('textarea') : event.target;
    if (target !== body && !target.matches('textarea[data-history-field]')) return;
    if (expandRichTextPhrase(target, state.currentUser?.phrases || [], event.key === ' ' ? ' ' : '')) event.preventDefault();
  });
  // Enter in the short-code field must not submit the note.
  dialog.querySelector('#phrase-code')?.addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); });
}
function copyPreviousEntry() {
  const kind = pendingNote.id ? pendingNote.kind : dialog.querySelector('#note-kind').value, source = previousEntry(record(), kind), box = dialog.querySelector('#note-copied');
  if (!source) { box.innerHTML = `<p class="small muted">${h(t('No earlier entry of this type to copy.'))}</p>`; return; }
  insertNoteText(documentBody(source));
  markCopied(source);
}
function markCopied(source, automatic = false) {
  const box = dialog.querySelector('#note-copied');
  if (!source) {
    delete pendingNote.copiedFrom;
    delete box.dataset.sourceId;
    box.replaceChildren();
    return;
  }
  pendingNote.copiedFrom = source.id;
  box.dataset.sourceId = source.id;
  if (!automatic) copyNoteAudience(source, dialog.querySelector('#note-form'));
  // saveNote checks review for both actions and names the missing field in the error message.
  const history = source.kind === 'medical-history';
  const title = history ? recordText(historyTitle(source.historySetting, source.historyDepartment)) : recordText(source.title);
  const at = source.eventTime || source.time;
  const when = history ? date(at, { year: 'numeric' }) + ' · ' + time(at) : stamp(at);
  box.innerHTML = `<p class="badge amber">${h(t('Copied from {title} by {name}, {time}. Update what has changed before saving.', { title, name: source.author, time: when }))}</p><label class="check-row"><input type="checkbox" id="note-copy-reviewed" aria-required="true" ${history ? '' : 'required'}/> ${h(t('I have reviewed the copied text'))}</label>`;
}
let savingPhrase = false;
async function savePhrase(deleting = null) {
  if (savingPhrase) return;
  const form = dialog.querySelector('#note-form'), code = deleting || form.querySelector('#phrase-code').value.trim(), text = form.querySelector('#phrase-text').value.trim(), box = form.querySelector('#note-error');
  if (!deleting && (!code || !text)) { box.textContent = t('Enter a short code and the phrase.'); box.hidden = false; return; }
  if (deleting && !confirm(t('Delete quick phrase .{code}?', { code }))) return;
  const others = (state.currentUser?.phrases || []).filter(item => item.code.toLocaleLowerCase() !== code.toLocaleLowerCase());
  savingPhrase = true;
  for (const button of form.querySelectorAll('[data-phrase-save],[data-phrase-delete]')) button.disabled = true;
  try {
    applyWorkspace(await api('profile/phrases', { phrases: deleting ? others : [...others, { code, text }] }, 'PUT'));
    if (!form.isConnected) return;
    form.querySelector('#note-phrase').innerHTML = phraseOptions();
    form.querySelector('#note-phrase-list').innerHTML = phraseList();
    if (!deleting) {
      form.querySelector('#phrase-code').value = form.querySelector('#phrase-text').value = '';
      form.querySelector('.note-phrase-new').open = false;
    }
    box.hidden = true;
    announce(deleting ? 'Quick phrase deleted.' : 'Quick phrase saved.');
  } catch (error) { box.textContent = t(error.message); box.hidden = false; }
  finally {
    savingPhrase = false;
    for (const button of form.querySelectorAll('[data-phrase-save],[data-phrase-delete]')) button.disabled = false;
  }
}

// Administration: staff access, organisation settings and the audit log. The server checks every change.
const admin = { view: 'staff', userId: null, editing: null, search: '', role: '', access: '', page: 0, audit: { user: '', patient: '', area: '', entries: null, next: null, loading: false, error: null } };
let auditGeneration = 0;
const adminPageSize = 25;
// Audit areas group the record types saved by the server.
const auditAreas = [
  ['documentation', 'Documentation', ['note']],
  ['orders', 'Orders and workflow', ['order', 'workflow', 'procedure']],
  ['medications', 'Medications', ['medication', 'homeMedication', 'dose', 'infusion']],
  ['observations', 'Observations', ['vitals']],
  ['details', 'Patient details', patientDetailTypes],
  ['care', 'Care teams and tasks', ['team', 'assignment', 'task']],
  ['administration', 'Administration', ['settings', 'user', 'bed', 'role']],
  ['reset', 'Demo resets', ['workspace']],
  ['direct', 'Openings and disclosures', ['access']],
  ['access', 'Chart access', ['access']],
  ['security', 'Security events', ['security']],
  ['alerts', 'Unusual activity', ['alerts']],
];
const wardLabel = id => recordText(departments.flatMap(department => department.wards).find(ward => ward.id === id)?.label || id);
const hospitalLabel = id => recordText(hospitals.find(item => item.id === id)?.label || id);
function settingText(key, value) {
  const definition = settingDefinitions[key];
  if (!definition) return String(value);
  if (definition.staff) return value?.length ? value.map(id => state.demoUsers.find(person => person.id === id)?.name || id).join(', ') : '–';
  if (definition.list) return value?.length ? value.join(', ') : '–';
  if (definition.options) return recordText(definition.options().find(([id]) => id === value)?.[1] ?? value);
  return definition.unit === 'days' ? t('{days} days', { days: value }) : definition.unit === 'minutes' ? t('{minutes} min', { minutes: value }) : String(value);
}
const selectEditor = (label, items, selected, searchable = false) => (searchable ? searchableSelect : select)('admin-field-value', label, items.map(([id, text, disabled]) => [id, h(text), disabled]), selected);
// A definition-list row edited in place, like the patient details.
function editableRow(key, label, display, editor, note = '') {
  const id = 'admin-label-' + key.replace(/\W/g, '-');
  const term = `<dt id="${id}">${h(t(label))}</dt>`, hint = note ? `<small class="admin-hint">${h(t(note))}</small>` : '';
  if (state.environment === 'demo') return `${term}<dd><span>${h(display)}</span>${hint}</dd>`;
  if (admin.editing === key) return `${term}<dd><form id="admin-field-form" class="detail-edit-form" data-key="${h(key)}" aria-labelledby="${id}">${editor}${errorBox('admin-field-error')}<div class="inline-actions"><button type="button" class="secondary-button" data-action="admin-cancel">${h(t('Cancel'))}</button><button type="submit" class="primary-button">${h(t('Save'))}</button></div></form></dd>`;
  return `${term}<dd><button class="inline-edit" data-admin-edit="${h(key)}" aria-label="${h(t('Change {field}', { field: t(label) }))}"><span>${h(display)}</span>${icon('edit')}</button>${hint}</dd>`;
}
const section = (title, body, description = '') => `<section class="panel"><div class="panel-header"><div><h2>${h(t(title))}</h2>${description ? `<p>${h(t(description))}</p>` : ''}</div></div>${body}</section>`;
const adminIcons = { staff: 'people', organisation: 'home', catalogues: 'list', safety: 'warning', audit: 'clock', settings: 'settings' };
function administration() {
  if (!state.currentUser?.admin) admin.view = 'audit';
  const groups = administrationGroupsFor(state.currentUser), group = groups.find(views => views.some(([id]) => id === admin.view)) || groups[0];
  const tabs = groups.length > 1 ? viewTabs('admin-group', groups.map(([[id, label]]) => [id, label, adminIcons[id]]), group[0][0], 'Administration') : '';
  const together = group[0][0] === 'safety';
  const views = group.length > 1 && !together ? `<div class="segmented" aria-label="${h(t(group[0][1]))}">${group.map(([id, label]) => `<button data-admin-view="${id}" aria-pressed="${admin.view === id}">${h(t(label))}</button>`).join('')}</div>` : '';
  const user = admin.view === 'staff' && state.demoUsers.find(item => item.id === admin.userId);
  const locked = state.environment === 'demo' ? `<p class="feedback">${h(t('Demo environment: organisation settings, staff access and system tools are read only.'))}</p>` : '';
  return heading('Administration', '', views, tabs) + locked + (user ? adminUser(user) : together ? `<div class="stack">${renderAdminTab('safety')}${renderAdminTab('duplicates')}</div>` : admin.view === 'settings' ? adminSettings() : admin.view === 'audit' ? adminAudit() : admin.view === 'billing' ? renderBillingAdmin() : adminTabs.some(([id]) => id === admin.view) ? renderAdminTab(admin.view) : admin.view === 'interfaces' ? renderInterfaceAdmin() : admin.view === 'roles' ? adminRoles() : adminStaff());
}
// shortcut: filters and pages the whole staff directory in the browser; move search and paging to the server when the directory outgrows the workspace payload.
function adminStaff() {
  const query = admin.search.trim().toLocaleLowerCase(localeTag());
  const accessMatches = user => !admin.access || (admin.access === 'admin' ? user.admin : admin.access === 'head' ? Boolean(user.headOf) : !user.hasPassword);
  const matches = state.demoUsers.filter(user => (!query || user.name.toLocaleLowerCase(localeTag()).includes(query) || user.id.includes(query)) && (!admin.role || [user.role, ...(user.roles || [])].includes(admin.role)) && accessMatches(user));
  const pages = Math.max(1, Math.ceil(matches.length / adminPageSize));
  admin.page = Math.min(admin.page, pages - 1);
  const first = admin.page * adminPageSize, shown = matches.slice(first, first + adminPageSize);
  const filters = `<div class="panel-body admin-filters row wrap">
    <label class="field">${h(t('Search'))}<input id="admin-user-search" type="search" value="${h(admin.search)}" placeholder="${h(t('Name or staff ID'))}"/></label>
    <label class="field">${h(t('Role'))}<span class="select-wrap"><select id="admin-user-role">${selectOptions([['', t('All roles')], ...staffRoles.map(role => [role, staffRole({ role })])], admin.role)}</select></span></label>
    <label class="field">${h(t('Access'))}<span class="select-wrap"><select id="admin-user-access">${selectOptions([['', t('Anyone')], ['admin', t('Administrators')], ['head', t('Department heads')], ['nopassword', t('No password set')]], admin.access)}</select></span></label></div>`;
  const table = shown.length ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Name'))}</th><th>${h(t('Role and access'))}</th><th>${h(t('Hospital'))}</th><th>${h(t('Password'))}</th></tr></thead><tbody>${shown.map(user => `<tr><td><button class="admin-user" data-admin-user="${h(user.id)}">${avatar(user)}<strong>${h(user.name)}</strong></button></td><td>${h(accessText(user))}</td><td>${h(hospitalLabel(user.hospitalId))} · ${h(assignedWardLabel(user))}</td><td>${h(t(user.hasPassword ? 'Set' : 'Not set'))}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="empty">${h(t('No staff match these filters.'))}</p>`;
  const pager = `<div class="patient-list-note spread wrap"><span>${h(t('{from}–{to} of {count}', { from: matches.length ? first + 1 : 0, to: first + shown.length, count: matches.length }))}</span><div class="row"><button class="secondary-button" data-admin-page="-1" ${admin.page ? '' : 'disabled'}>${h(t('Previous'))}</button><button class="secondary-button" data-admin-page="1" ${admin.page < pages - 1 ? '' : 'disabled'}>${h(t('Next'))}</button></div></div>`;
  // The tab and its view switch already name this panel.
  return `<section class="panel" aria-label="${h(t('Staff'))}"><div class="panel-header"><p>${h(t('Open a person to change their role and access.'))}</p></div>${filters + table + pager}</section>`;
}
const standingHeadOf = person => Object.hasOwn(person,'standingHeadOf') ? person.standingHeadOf : person.headOf;
function assignedWardLabel(user) {
  if (!medicalAccount(user) || user.wardAssigned) return user.wardId ? wardLabel(user.wardId) : t('Unassigned');
  const units = state.admin?.config?.orgUnits || [];
  return units.filter(unit => unit.type === 'Department' && isDepartmentDoctor(user, unit.id))
    .map(unit => recordText(unit.label)).join(', ') || t('None');
}
function adminUser(user) {
  const head = departments.find(department => department.id === standingHeadOf(user));
  const roles = user.roles || [user.role], rights = Object.keys(permissionDefinitions).map(key => [key, rightLabel(key)]);
  const multiple = (label, items, selected) => `<span class="select-wrap multi"><select data-searchable id="admin-field-value" multiple size="${Math.min(items.length, 8)}" aria-label="${h(t(label))}">${selectOptions(items, selected)}</select></span>`;
  const access = editableRow('access:roles', 'Roles', roles.map(id => roleLabel(id, state.roles)).join(', '), multiple('Roles', state.roles.map(role => [role.id, roleLabel(role.id, state.roles)]), roles), 'A person can hold several roles. Their rights add up.')
    + editableRow('access:grants', 'Extra rights', (user.grants || []).map(rightLabel).join(', ') || t('None'), multiple('Extra rights', rights, user.grants || []))
    + editableRow('access:revokes', 'Removed rights', (user.revokes || []).map(rightLabel).join(', ') || t('None'), multiple('Removed rights', rights, user.revokes || []))
    + editableRow('access:idleMinutes', 'Sign out after inactivity', user.idleMinutes ? t('{minutes} min', { minutes: user.idleMinutes }) : t('Role or organisation default'), `<input id="admin-field-value" type="number" min="1" max="720" step="1" inputmode="numeric" value="${h(user.idleMinutes ?? '')}" placeholder="${h(t('Role or organisation default'))}" aria-label="${h(t('Sign out after inactivity'))}"/>`)
    + editableRow('access:disabled', 'Account disabled', t(user.disabled ? 'Yes' : 'No'), selectEditor('Account disabled', [['true', t('Yes')], ['false', t('No')]], String(Boolean(user.disabled))))
    + editableRow('access:admin', 'Administrator', t(user.admin ? 'Yes' : 'No'), selectEditor('Administrator', [['true', t('Yes')], ['false', t('No')]], String(user.admin)))
    + editableRow('access:headOf', 'Department head', head ? recordText(head.label) : t('None'), selectEditor('Department head', [['', t('None')], ...departments.map(department => [department.id, recordText(department.label)])], standingHeadOf(user) || ''), 'Changes the status of free beds in the department.')
    + editableRow('access:wardId', 'Assigned ward', assignedWardLabel(user), selectEditor('Assigned ward', [...(medicalAccount(user) ? [['', t('Organisation structure')]] : !user.wardId ? [['', t('Unassigned'), true]] : []), ...departments.flatMap(department => department.wards.map(ward => [ward.id, recordText(ward.label)]))], medicalAccount(user) && !user.wardAssigned ? '' : user.wardId), 'For doctors and residents this ward’s department overrides the staff list in Organisation structure. Other staff have access on their ward.');
  // Where the shared password exists an own password can be cleared back to it; elsewhere administrators issue one-time passwords.
  const shared = demoSignInEnvironments.includes(state.environment);
  const passwordAction = shared ? user.hasPassword && state.environment !== 'demo' && 'Reset to the demo password' : 'Issue a one-time password';
  const account = `<dt>${h(t('Password'))}</dt><dd><span class="row wrap">${h(t(user.hasPassword ? 'Own password' : shared ? 'Demo password' : 'No password yet'))}${passwordAction ? `<button class="text-button" data-action="clear-password" data-account="${h(user.id)}">${h(t(passwordAction))}</button>` : ''}</span></dd>
    <dt>${h(t('Hospital'))}</dt><dd>${h(hospitalLabel(user.hospitalId))}</dd>`
    + editableRow('access:personalCode', 'Personal identification code', user.personalCode || t('Not set'), `<input id="admin-field-value" type="text" inputmode="numeric" pattern="[0-9]{11}" maxlength="11" autocomplete="off" value="${h(user.personalCode || '')}" aria-label="${h(t('Personal identification code'))}"/>`, 'Links this account to the same person at other hospitals in the network, so their settings follow them. Clear to remove the link.')
    + accessCardRow(user);
  return `<div class="admin-user-header spread wrap"><button class="text-button" data-action="admin-staff">← ${h(t('All staff'))}</button><button class="secondary-button" data-action="audit-user" data-account="${h(user.id)}">${h(t('Changes made by {name}', { name: user.name }))}</button></div>
    <section class="panel"><div class="panel-header"><div class="profile-photo">${avatar(user)}<div><h2>${h(user.name)}</h2><p>${h(user.id)}</p></div></div></div><dl class="panel-body source-details patient-details admin-settings">${access}</dl></section>`
    + section('Account', `<dl class="panel-body source-details patient-details admin-settings">${account}</dl>`, 'The hospital is chosen by the person in their profile.');
}
function adminSettings() {
  const context = { ...state.settings, environment: state.environment };
  const tools = `<details class="panel developer-tools"><summary>${h(t('Developer tools'))}</summary><button type="button" class="secondary-button" data-action="reset">${h(t('Reset demo'))}</button></details>`;
  return renderDemoClockSettings() + policyPanel(state.interop?.reservationPolicies) + tools + settingGroups.map(group => section(group.label, `<dl class="panel-body source-details patient-details admin-settings">${group.settings.map(key => {
    const definition = settingDefinitions[key], value = context[key];
    if (key === 'aiModel' && context.aiProvider === 'off') return '';
    if (key === 'codexEffort' && context.aiProvider !== 'codex') return '';
    const choices = definition.options?.(context);
    // Only the edited row builds its editor: staff pickers register by element id, and every row uses admin-field-value.
    const editor = admin.editing !== 'setting:' + key ? '' : key === 'criticalResultDoctor'
      ? staffPicker('admin-field-value', definition.label, staff.filter(person => choices.some(([id]) => id === person.id)), value, { required: true })
      : definition.staff ? staffPicker('admin-field-value', definition.label, staff.filter(canTeamwork), value, { multiple: true })
      : choices
      ? selectEditor(definition.label, choices.map(([id, label, input, output, score]) => [id, key === 'aiModel'
        ? `${label} · $${decimalText(input)} / $${decimalText(output)} · EKI ${decimalText(score)}` : recordText(label)]), value, ['defaultHospitalId', 'defaultWardId'].includes(key))
      : definition.list ? `<input id="admin-field-value" maxlength="450" autocomplete="off" value="${h((value || []).join(', '))}" aria-label="${h(t(definition.label))}"/>`
      : definition.step ? `<input id="admin-field-value" ${decimalInput} min="${definition.min}" max="${definition.max}" required value="${h(decimalText(value))}" aria-label="${h(t(definition.label))}"/>`
      : `<input id="admin-field-value" type="number" inputmode="numeric" min="${definition.min}" max="${definition.max}" step="1" required value="${h(value)}" aria-label="${h(t(definition.label))}"/>`;
    // Generated labels (the emergency time limits) are record text translated part by part.
    const display = key === 'aiModel' && !choices.some(([id]) => id === value) ? t('Not set') : settingText(key, value);
    const hint = key === 'aiModel' ? `<small class="admin-hint">${h(t(definition.description))}</small>` : '';
    return editableRow('setting:' + key, definition.label.includes(' · ') ? recordText(definition.label) : definition.label, display, editor + hint, definition.description);
  }).join('')}${group.settings.includes('aiProvider') ? aiKeyRow() : ''}</dl>${group.settings.includes('aiProvider') ? `<dl class="source-details patient-details admin-settings" data-ai-usage aria-live="polite">${aiUsageRows()}</dl>` : ''}`, group.description)).join('') + caseSettings();
}
let usageRequest = 0;
async function loadAiUsage() {
  const request = ++usageRequest, session = privacy.id;
  const update = value => {
    if (request !== usageRequest || session !== privacy.id || !state.currentUser?.admin) return;
    admin.aiUsage = value;
    const area = root.querySelector('[data-ai-usage]');
    if (area) area.innerHTML = aiUsageRows();
  };
  update(null);
  try { update(await api('admin/ai-usage')); }
  catch { update({ error: true }); }
}
function aiUsageRows() {
  const report = admin.aiUsage;
  if (!report) return `<dt>${h(t('API spending'))}</dt><dd>${h(t('Loading…'))}</dd>`;
  const refresh = admin.editing?.startsWith('budget:') ? '' : `<button class="text-button" data-action="refresh-ai-usage">${h(t('Refresh'))}</button>`;
  if (report.error) return `<dt>${h(t('API spending'))}</dt><dd>${h(t('Could not load spending.'))} ${refresh}</dd>`;
  if (!Object.keys(report.providers).length) return '';
  const locale = getLanguage() === 'et' ? 'et-EE' : 'en-US';
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' });
  const usd = value => value > 0 && value < 0.01 ? '<' + money.format(0.01) : money.format(value);
  const month = new Date(report.month + '-01T00:00:00Z').toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return `<dt>${h(t('API spending'))}</dt><dd class="row wrap">${h(month)} (UTC) ${refresh}</dd>` + Object.entries(report.providers).map(([provider, item]) => {
    const label = provider === 'openai' ? 'OpenAI' : 'Anthropic';
    const dashboard = provider === 'openai' ? 'https://platform.openai.com/settings/organization/usage' : 'https://platform.claude.com/spending/cost';
    const cap = item.limit ?? item.budget, used = item.spent;
    const total = cap ? t('{spent} of {budget} used', { spent: usd(used), budget: usd(cap) }) : usd(used);
    const source = item.reported ? t('Reported by OpenAI for this key across all apps. Recent charges may be delayed.')
      : t('EHIS estimate for this key. Excludes earlier usage before tracking began and charges from other apps.');
    const remaining = used > cap ? t('{amount} over budget', { amount: usd(used - cap) }) : t('{amount} remaining', { amount: usd(cap - used) });
    const meter = cap ? `<progress max="${cap}" value="${Math.min(cap, Math.max(0, used))}" aria-label="${h(label + ' · ' + total)}"></progress> ${item.missing ? '' : h(remaining)}` : '';
    const budgetLabel = provider === 'openai' ? 'OpenAI monthly budget (USD)' : 'Anthropic monthly budget (USD)';
    const budget = item.limit != null ? '' : editableRow('budget:' + provider, budgetLabel, cap ? usd(cap) : t('Not set'),
      `<input id="admin-field-value" type="text" inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" value="${h(cap ? decimalText(cap) : '')}" aria-label="${h(t(budgetLabel))}"/>`,
      'For comparison only. This does not change the provider’s limit. Clear to remove.');
    return `<dt>${label} · ${h(item.reported ? t('Reported spend') : t('Estimated spend'))}</dt><dd><div class="row wrap"><strong>${h(total)}</strong> ${meter}</div>
      <small class="admin-hint">${item.billingUnavailable ? h(t('OpenAI billing unavailable.')) + ' ' : ''}${h(source)} <a href="${dashboard}" target="_blank" rel="noopener noreferrer">${h(t('View costs on {provider}', { provider: label }))} ↗</a></small>
      ${item.missing ? `<small class="admin-hint">${h(t('Requests excluded because pricing or usage was unavailable: {count}', { count: item.missing }))}</small>` : ''}</dd>${budget}`;
  }).join('');
}
// The key is write-only: the page learns only whether one is saved.
const aiKeyRow = () => [['anthropic', 'Anthropic API key'], ['openai', 'OpenAI API key']].map(([provider, label]) => editableRow('ai:' + provider, label, t(state.aiKeySet?.[provider] ? 'Saved' : 'Not set'), `<input id="admin-field-value" type="password" autocomplete="off" maxlength="300" aria-label="${h(t(label))}"/>`, 'Stored encrypted on the server and never shown again. Save an empty field to remove the key.')).join('');
async function saveAdminField(form) {
  const [scope, key] = form.dataset.key.split(':'), raw = form.querySelector('#admin-field-value').value;
  let path, body, message;
  if (scope === 'ai') {
    path = 'admin/ai-key'; body = { provider: key, apiKey: raw.trim() || null }; message = 'Organisation settings saved.';
  } else if (scope === 'budget') {
    path = 'admin/ai-usage'; body = { provider: key, budgetCents: raw ? Math.round(decimal(raw) * 100) : 0 }; message = 'Organisation settings saved.';
  } else if (scope === 'setting') {
    path = 'admin/settings/' + key; body = { value: settingDefinitions[key].staff ? staffPickerValues(form, 'admin-field-value') : settingDefinitions[key].list ? raw.split(',').map(item => item.trim()).filter(Boolean) : settingDefinitions[key].options ? raw : settingDefinitions[key].step ? decimal(raw) : Number(raw) }; message = 'Organisation settings saved.';
  } else if (scope === 'card') {
    path = 'admin/users/' + encodeURIComponent(admin.userId) + '/card'; body = { cardNumber: raw.trim() }; message = 'Access card saved.';
  } else {
    const user = state.demoUsers.find(item => item.id === admin.userId);
    body = { roles: user.roles || [user.role], admin: user.admin === true, headOf: standingHeadOf(user) || null, grants: user.grants || [], revokes: user.revokes || [], idleMinutes: user.idleMinutes ?? null };
    const selected = [...form.querySelector('#admin-field-value').selectedOptions || []].map(option => option.value);
    body[key] = ['admin', 'disabled'].includes(key) ? raw === 'true' : ['headOf', 'wardId'].includes(key) ? raw || null : ['roles', 'grants', 'revokes'].includes(key) ? selected : key === 'idleMinutes' ? (raw ? Number(raw) : null) : key === 'personalCode' ? raw.trim() || null : raw;
    path = 'admin/users/' + encodeURIComponent(user.id); message = 'Access saved.';
  }
  const controls = [...form.elements];
  for (const control of controls) control.disabled = true;
  try {
    const result = await api(path, body, 'PUT');
    if (scope === 'ai') {
      Object.assign(state, { aiKeySet: result.keySet, voiceModel: result.voiceModel });
      loadAiUsage();
    } else if (scope === 'budget') admin.aiUsage = result;
    else applyWorkspace(result);
    if (privacy.ending) return;
    admin.editing = null;
    feedback(message);
    render();
    root.querySelector(`[data-admin-edit="${CSS.escape(form.dataset.key)}"]`)?.focus();
  } catch (error) {
    for (const control of controls) control.disabled = false;
    const notice = form.querySelector('#admin-field-error');
    notice.textContent = t(error.message);
    notice.hidden = false;
  }
}
// The access card confirms bedside second checks. The server keeps only a hash: the page learns whether one is active or blocked.
function accessCardRow(user) {
  const status = t(user.accessCard === 'active' ? 'Registered' : user.accessCard === 'blocked' ? 'Blocked' : 'Not set');
  const editor = `<input id="admin-field-value" type="password" autocomplete="off" spellcheck="false" maxlength="64" required placeholder="${h(t('Tap the reader or type the number'))}" aria-label="${h(t('Access card'))}"/>`;
  const hint = 'Confirms bedside second checks with one tap. Registering a card replaces the previous one; block a lost card.';
  if (admin.editing === 'card:number' || state.environment === 'demo') return editableRow('card:number', 'Access card', status, editor, hint);
  const register = `<button class="text-button" data-admin-edit="card:number">${icon('edit')}${h(t(user.accessCard === 'active' ? 'Replace card' : 'Register card'))}</button>`;
  const block = user.accessCard === 'active' ? `<button class="text-button" data-action="block-access-card" data-account="${h(user.id)}">${h(t('Block card'))}</button>` : '';
  return `<dt>${h(t('Access card'))}</dt><dd><span class="row wrap">${h(status)}${register}${block}</span><small class="admin-hint">${h(t(hint))}</small></dd>`;
}
// Shown once: the server keeps only its hash. The person signs in with it and sets their own in the profile.
const showOneTimePassword = userId => response => {
  if (!response.oneTimePassword) return;
  const name = state.demoUsers.find(item => item.id === userId)?.name || userId;
  openDialog('One-time password', `<p class="small">${h(t('Give this password to {name} in person. It is shown only now; they should set their own after signing in.', { name }))}</p><p><code class="one-time-password">${h(response.oneTimePassword)}</code></p>`, '', 'Administration');
};
function confirmClearPassword(userId) {
  const user = state.demoUsers.find(item => item.id === userId);
  if (!user) return;
  if (!demoSignInEnvironments.includes(state.environment)) {
    openDialog('Issue a one-time password', `<p class="small">${h(t('Replace the password of {name} with a one-time password? Their current password and open sessions stop working.', { name: user.name }))}</p>`, `${cancel()}<button class="primary-button" data-action="clear-password-confirm" data-account="${h(user.id)}">${h(t('Issue a one-time password'))}</button>`, 'Administration');
    return;
  }
  openDialog('Reset to the demo password', `<p class="small">${h(t('Reset the password of {name} to the demo password? They can then sign in with it until they set their own.', { name: user.name }))}</p>`, `${cancel()}<button class="primary-button" data-action="clear-password-confirm" data-account="${h(user.id)}">${h(t('Reset to the demo password'))}</button>`, 'Administration');
}
// Title and summary for administrative changes; patient record changes use their revision titles.
function adminLogEntry(entry) {
  const name = state.demoUsers.find(user => user.id === entry.entityId)?.name || entry.entityId;
  if (entry.action === 'settings.updated') return [t('Organisation settings changed'), Object.keys(entry.after).filter(key => entry.before[key] !== entry.after[key]).map(key => `${t(settingDefinitions[key]?.label || key)}: ${settingText(key, entry.before[key])} → ${settingText(key, entry.after[key])}`).join('; ')];
  const accessAndWard = access => [accessText(access), access.wardId && wardLabel(access.wardId)].filter(Boolean).join(' · ');
  if (entry.action === 'user.accessUpdated') return [t('Access changed for {name}', { name }), `${accessAndWard(entry.before)} → ${accessAndWard(entry.after)}`];
  if (entry.action === 'user.passwordCleared') return [t('Password cleared for {name}', { name }), ''];
  if (['user.cardRegistered', 'user.cardReplaced', 'user.cardBlocked'].includes(entry.action)) return [t({ 'user.cardRegistered': 'Access card registered for {name}', 'user.cardReplaced': 'Access card replaced for {name}', 'user.cardBlocked': 'Access card blocked for {name}' }[entry.action], { name }), ''];
  if (entry.entityType === 'role') return [t('Role {role} saved', { role: t(entry.after.label) }), [workAreaLabel(entry.after.basedOn), entry.after.permissions.map(rightLabel).join(', ')].join(' · ')];
  const bed = findBed(entry.entityId);
  const planWard = wardLabel(entry.patientId.replace('ward:', ''));
  if (entry.action === 'bed.allocation') return [t('Bed allocation'), planWard + ' · ' + (entry.after.automatic ? t('Restore default allocation') : entry.after.rows.map(row => recordText(state.capacity.services.find(unit => unit.id === row.departmentId)?.label || row.departmentId) + ' ' + (row.general + row.intensive)).join(', '))];
  if (entry.action === 'ed.bedAdded' || entry.action === 'ed.bedRemoved') {
    const temporary = entry.after || entry.before;
    return [t(entry.after ? 'Temporary bed added' : 'Temporary bed removed'), recordText(bayLabel(temporary.id, [temporary]))];
  }
  if (entry.action === 'ward.rooms') return [t('Ward plan changed'), t('{ward}: rooms {before} → {after}', { ward: planWard, before: entry.before.rooms.length, after: entry.after.rooms.length })];
  if (entry.action === 'bed.added') return [t('Bed added to the plan'), `${planWard}: ${recordText('Bed ' + entry.after.number)} (${entry.after.x}, ${entry.after.y})`];
  if (entry.action === 'bed.removed') return [t('Bed removed from the plan'), `${planWard}: ${recordText('Bed ' + entry.before.number)}`];
  if (entry.action === 'bed.placed') return [t('Ward plan changed'), `${bed ? recordText(bed.ward.label) : entry.entityId}: ${recordText('Bed ' + entry.before.number)} (${entry.before.x}, ${entry.before.y}) → ${recordText('Bed ' + entry.after.number)} (${entry.after.x}, ${entry.after.y})`];
  return [t('Bed status changed'), `${bed ? `${recordText(bed.ward.label)} · ${recordText('Bed ' + bed.number)}` : entry.entityId}: ${t(entry.before.status)} → ${t(entry.after.status)}`];
}
const auditTitle = entry => entry.action === 'privacy.requested' ? h(t('Privacy request submitted')) : entry.action === 'privacy.reviewed' ? h(t('Privacy request reviewed')) : isSecurityEntry(entry) ? securityTitle(entry) : entry.entityType === 'access' && entry.action.startsWith('record.') ? h(accessActionLabel(entry.action, entry.after?.basis, releaseDeclined(entry.after))) : ['settings', 'user', 'bed', 'role'].includes(entry.entityType) ? h(adminLogEntry(entry)[0]) : revisionTitle(entry);
function auditRecord(entry) {
  if (isSecurityEntry(entry)) return securityConcerns(entry, id => records.find(item => item.patient.id === id)?.patient.name || id);
  if (entry.patientId === 'admin') return t('Organisation');
  if (entry.patientId.startsWith('ward:')) return wardLabel(entry.patientId.slice(5));
  return records.find(item => item.patient.id === entry.patientId)?.patient.name || entry.patientId;
}
function adminAudit() {
  const audit = admin.audit;
  if (!audit.entries && !audit.loading) queueMicrotask(() => loadAudit());
  const access = ['direct', 'access'].includes(audit.area);
  const filters = `<div class="panel-body admin-filters row wrap">
    ${staffPicker('audit-user', 'Person', state.demoUsers, audit.user)}
    ${patientPicker('audit-patient', 'Patient', records, audit.patient, { blankLabel: 'Any patient', extraOptions: audit.patient && !records.some(item => item.patient.id === audit.patient) ? [[audit.patient, audit.patient]] : [] })}
    <label class="field">${h(t('Area'))}<span class="select-wrap"><select id="audit-area">${selectOptions([['', t('All areas')], ...auditAreas.map(([id, label]) => [id, t(label)])], audit.area)}</select></span></label>
    ${access ? `<label class="check-row"><input type="checkbox" id="audit-workspace" ${audit.area === 'access' ? 'checked' : ''}/> ${h(t('Include staff workspace deliveries'))}</label>` : ''}
    <button class="secondary-button" data-action="audit-switch-log">${h(access ? t('Saved changes') : t('Openings and disclosures'))}</button></div>`;
  const list = audit.error ? `<p class="dialog-error" role="alert">${h(t(audit.error))}</p>`
    : !audit.entries ? `<p class="empty">${h(access ? t('Loading events…') : t('Loading saved changes…'))}</p>`
    : !audit.entries.length ? `<p class="empty">${h(access ? t('No access events match these filters.') : t('No changes match these filters.'))}</p>`
    : `<div class="table-scroll"><table><thead><tr><th>${h(t('Time'))}</th><th>${h(t('Person'))}</th><th>${h(access ? t('Action') : t('What changed'))}</th><th>${h(t('Concerns'))}</th></tr></thead><tbody>${audit.entries.map(entry => `<tr><td>${accessTimeCell(entry.time, entry.entityType === 'access' && entry.after?.occurredAt, stamp)}</td><td>${h(entry.userName || entry.role)}</td><td><button class="text-button" data-audit-entry="${h(entry.id)}">${auditTitle(entry)}</button>${entry.entityType !== 'access' ? '' : entry.after?.disclosure ? (entry.after.recipient ? `<div class="small muted">${h(entry.after.recipient)}</div>` : '') : `<div class="small muted">${h(accessReasonText(entry.after, stamp))}</div>`}</td><td>${h(auditRecord(entry))}${entry.entityType === 'privacyRequest' ? `<div><button class="text-button" data-action="audit-patient-access" data-audit-patient="${h(entry.patientId)}">${h(t('Openings and disclosures'))}</button></div>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  const more = audit.next ? `<div class="patient-list-note"><button class="secondary-button" data-action="audit-more" ${audit.loading ? 'disabled' : ''}>${h(access ? t('Load older events') : t('Load older changes'))}</button></div>` : '';
  return privacyReviewPanel() + section('Audit log', filters + `<div class="panel-body">${auditTools()}</div>` + list + more, access ? '' : 'Every saved change, newest first, with its earlier and later values.');
}
async function loadAudit(more = false) {
  const audit = admin.audit, generation = ++auditGeneration;
  audit.loading = true;
  try {
    const data = audit.area === 'alerts' ? await alertEntries() : await api('admin/audit?' + auditQuery(more));
    if (generation !== auditGeneration) return;
    Object.assign(audit, { entries: more ? [...audit.entries, ...data.entries] : data.entries, next: data.next, error: null });
  } catch (error) {
    if (generation !== auditGeneration) return;
    Object.assign(audit, { entries: audit.entries || [], error: error.message });
  }
  audit.loading = false;
  if (state.module === 'admin' && admin.view === 'audit') render();
}
function auditQuery(more = false) {
  const audit = admin.audit, area = auditAreas.find(([id]) => id === audit.area);
  return new URLSearchParams(Object.entries({ user: audit.user, patient: audit.patient, types: area?.[2].join(','), accessView: audit.area === 'direct' ? 'direct' : '', before: more ? audit.next : '' }).filter(([, value]) => value));
}
function showAudit(filters = {}) {
  Object.assign(admin, { view: 'audit', userId: null, editing: null });
  Object.assign(admin.audit, { user: '', patient: '', area: '', ...filters, entries: null, next: null, error: null, loading: false });
  auditGeneration++;
}
// Before and after values as stored; field names are the record's own keys.
function auditChanges(before, after) {
  const plain = value => value && typeof value === 'object' && !Array.isArray(value);
  const text = value => value === undefined || value === null ? '—' : typeof value === 'string' ? value : JSON.stringify(value, null, 1);
  const rows = plain(before) || plain(after)
    ? [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])].filter(key => JSON.stringify(before?.[key]) !== JSON.stringify(after?.[key])).map(key => [key, before?.[key], after?.[key]])
    : [['value', before, after]];
  return `<div class="table-scroll"><table class="audit-changes"><thead><tr><th>${h(t('Field'))}</th><th>${h(t('Before'))}</th><th>${h(t('After'))}</th></tr></thead><tbody>${rows.map(([key, old, value]) => `<tr><th scope="row"><code>${h(key)}</code></th><td><pre>${h(text(old))}</pre></td><td><pre>${h(text(value))}</pre></td></tr>`).join('')}</tbody></table></div>`;
}
function showAuditEntry(id) {
  const entry = admin.audit.entries?.find(item => item.id === id);
  if (!entry) return;
  const summary = entry.entityType === 'access' ? accessReasonText(entry.after, stamp)
    : ['settings', 'user', 'bed', 'role'].includes(entry.entityType) ? adminLogEntry(entry)[1] : entry.changeReason ? t('Reason for change: {reason}', { reason: entry.changeReason }) : '';
  if (isSecurityEntry(entry)) { openDialog(t('Audit entry {id}', { id: entry.id }), `<p class="small muted">${stamp(entry.time)} · ${h(entry.userName || entry.account || '—')}</p><h3>${auditTitle(entry)}</h3>${auditChanges(null, securityDetails(entry))}`, undefined, 'Audit log'); return; }
  openDialog(t('Audit entry {id}', { id: entry.id }), `<p class="small muted">${accessTimeCell(entry.time, entry.entityType === 'access' && entry.after?.occurredAt, stamp)} · ${h(entry.userName || entry.role)} · ${h(auditRecord(entry))}${entry.reverts ? ' · ' + h(t('Reverses')) + ' ' + h(entry.reverts) : ''}</p><h3>${auditTitle(entry)}</h3>${summary ? `<p class="small">${h(summary)}</p>` : ''}${entry.entityType === 'access' ? `<details><summary>${h(t('Technical details'))}</summary>${auditChanges(entry.before, entry.after)}</details>` : entry.before == null && entry.after == null ? '' : auditChanges(entry.before, entry.after)}`, undefined, 'Audit log');
}

function avatar(user) {
  if (user?.avatar) return `<img class="avatar" src="${h(user.avatar)}" alt=""/>`;
  const initials = (user?.name || '?').replace(/^(Dr|Nurse)\.?\s+/, '').split(/\s+/).map(part => part[0]).slice(0, 2).join('');
  return `<span class="avatar" aria-hidden="true">${h(initials)}</span>`;
}
let profileAvatar = null;
// Clinical role plus any administrative access, e.g. "Doctor · Administrator · Head of Internal medicine".
function accessText(user) {
  const head = departments.find(department => department.id === user.headOf);
  return [(user.roles || [user.role]).map(id => roleLabel(id, state.roles)).join(', '), user.admin ? t('Administrator') : null, head ? t('Head of {department}', { department: recordText(head.label) }) : null].filter(Boolean).join(' · ');
}
function showProfile(draft = null) {
  const user = state.currentUser;
  if (!user) return;
  profileAvatar = draft ? draft.avatar : user.avatar;
  const values = draft?.values || {};
  const role = values['profile-working-role'] || workingRoleFor(user);
  const proposed = { ...user, workingRole: role };
  const areas = signInAreas(proposed);
  const controls = profileControls(proposed, draft);
  const start = values['profile-start-area'] ?? user.preferences?.startArea;
  const ward = values['profile-ward'] ?? defaultWard(user);
  const mode = values['profile-ward-mode'] || user.preferences?.wardMode || 'map';
  const roles = workingRolesFor(user);
  const passwordLabel = user.hasPassword ? 'Change password' : 'Set a password';
  openDialog('Profile and settings', `<form id="profile-form" class="note-form">
    <fieldset class="profile-section"><legend>${h(t('Profile'))}</legend>
    <div class="profile-head">
      <div class="profile-photo"><span id="profile-avatar">${avatar({ ...user, avatar: profileAvatar })}</span><div class="stack"><strong>${h(user.name)}</strong>
        <div class="row wrap"><label class="secondary-button file-button">${h(t('Change photo'))}<input type="file" id="profile-file" accept="image/png,image/jpeg,image/webp"/></label><button type="button" class="text-button" data-action="remove-avatar" ${profileAvatar ? '' : 'hidden'}>${h(t('Remove photo'))}</button></div>
      </div></div>
      <div class="profile-access"><span class="small muted">${h(t('Role and access'))}</span><strong>${h(accessText(user))} · ${h(assignedWardLabel(user))}</strong><span class="small muted">${h(t('Assigned by an administrator.'))}</span></div>
      ${field('Language', select('profile-language', 'Language', LANGUAGES.map(item => [item.code, h(item.label)]), getLanguage()))}
    </div>
    <div class="field-grid">
      ${field('Hospital', searchableSelect('profile-hospital', 'Hospital', hospitals.map(item => [item.id, r(item.label)]), values['profile-hospital'] || user.hospitalId, 'required'))}
      ${roles.length > 1 ? field('Working role', select('profile-working-role', 'Working role', roles.map(id => [id, h(roleLabel(id))]), role)) : ''}
    </div>
    ${state.environment === 'demo' ? '' : `<details class="profile-password" ${draft?.passwordOpen ? 'open' : ''}><summary>${h(t(passwordLabel))}</summary>
      ${user.hasPassword ? `<label class="field">${h(t('Current password'))}<input type="password" id="profile-current" autocomplete="current-password" maxlength="128"/></label>` : `<p class="small muted">${h(t('Until you set your own password, this account signs in with the demo password.'))}</p>`}
      <div class="field-grid">
        <label class="field">${h(t('New password'))}<input type="password" id="profile-new" autocomplete="new-password" minlength="12" maxlength="128"/></label>
        <label class="field">${h(t('Repeat new password'))}<input type="password" id="profile-repeat" autocomplete="new-password" maxlength="128"/></label>
      </div>
    </details>`}
    </fieldset>
    ${areas.length > 1 || controls.work || controls.phrases ? `<fieldset class="profile-section"><legend>${h(t('Work views'))}</legend>
      <div class="field-grid">
      ${areas.length > 1 ? field('Open at sign-in', select('profile-start-area', 'Open at sign-in', [['', h(t('Role default'))], ...areas.map(area => [area.id, h(t(area.label))])], start)) : ''}
        ${controls.work}
      </div>
    ${areas.some(area => area.id === 'ward') ? `<fieldset class="profile-ward"><legend>${h(t('Ward beds'))}</legend>
      <div class="field-grid">
        ${field('Default ward', wardPicker('profile-ward', ward, 'Default ward', user))}
        ${field('Default view', select('profile-ward-mode', 'Default view', [['map', h(t('Ward layout'))], ['list', h(t('Patient list'))]], mode))}
      </div>
      <span class="small muted">${h(t('Your default ward does not change patient access.'))}</span>
    </fieldset>` : ''}
      ${controls.phrases}
    </fieldset>` : ''}
    ${controls.display}
    ${errorBox('profile-error')}</form>`,
  `<button class="secondary-button" data-action="sign-out">${h(t('Sign out'))}</button>${cancel()}<button class="primary-button" type="submit" form="profile-form">${h(t("Save profile"))}</button>`, undefined, showProfile);
  updateWardModeField();
  currentDialog.profileInitial = draft?.initial ?? formValues();
  if (draft) {
    for (const input of dialog.querySelectorAll('input[type="password"]')) input.value = values[input.id] || '';
    dialog.querySelector('#' + draft.focus)?.focus({ preventScroll: true });
    dialog.scrollTop = draft.scroll;
  }
}
function updateWardModeField() {
  const ward = dialog.querySelector('#profile-ward');
  if (ward) dialog.querySelector('#profile-ward-mode').closest('label').hidden = ward.value === 'ed';
}
function refreshProfile(control) {
  const form = dialog.querySelector('#profile-form');
  if (!form || saving) return;
  const draft = { initial: currentDialog.profileInitial, avatar: profileAvatar, scroll: dialog.scrollTop, focus: control.id, ...profileDraft(form) };
  if (control.id === 'profile-language') {
    setLanguage(control.value);
    state.feedback = null;
    render();
  }
  showProfile(draft);
}
async function loadAvatar(file) {
  const error = dialog.querySelector('#profile-error');
  try {
    const image = await createImageBitmap(file);
    const canvas = Object.assign(document.createElement('canvas'), { width: 128, height: 128 });
    const side = Math.min(image.width, image.height);
    canvas.getContext('2d').drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 128, 128);
    profileAvatar = canvas.toDataURL('image/jpeg', 0.85);
    dialog.querySelector('#profile-avatar').innerHTML = avatar({ avatar: profileAvatar });
    dialog.querySelector('[data-action="remove-avatar"]').hidden = false;
    error.hidden = true;
  } catch { error.textContent = t('The selected file could not be read as an image.'); error.hidden = false; }
}
function saveProfile() {
  const value = id => dialog.querySelector('#' + id)?.value || '';
  const error = dialog.querySelector('#profile-error');
  if (value('profile-new') !== value('profile-repeat')) { error.textContent = t('The new passwords do not match.'); error.hidden = false; return; }
  if (state.currentUser.hasPassword && value('profile-new') && !value('profile-current')) { error.textContent = t('Enter your current password to change it.'); error.hidden = false; dialog.querySelector('#profile-current').focus(); return; }
  const user = state.currentUser;
  const body = { hospitalId: value('profile-hospital'), avatar: profileAvatar, currentPassword: value('profile-current'), newPassword: value('profile-new') };
  if (dialog.querySelector('#profile-working-role')) body.workingRole = value('profile-working-role');
  Object.assign(body, profileUpdates(dialog.querySelector('#profile-form'), { ...user, workingRole: body.workingRole || user.workingRole }));
  const start = value('profile-start-area');
  if (dialog.querySelector('#profile-start-area') && start !== (user.preferences?.startArea || '')) body.startArea = start;
  const ward = value('profile-ward'), mode = value('profile-ward-mode');
  if (dialog.querySelector('#profile-ward') && ward !== (defaultWard(user) || '')) body.defaultWardId = ward;
  if (ward && ward !== 'ed' && mode !== (user.preferences?.wardMode || 'map')) body.wardMode = mode;
  saveChange('profile', body, 'Profile saved.', { method: 'PUT', errorId: 'profile-error', afterSave() {
    if (body.defaultWardId !== undefined || body.wardMode) openDefaultWard();
    if (body.viewDefaults?.patientScope !== undefined) {
      state.patientScope = null;
      const seen = seenLists.get(user.id);
      if (seen) delete seen.patients;
    }
    if (body.viewDefaults?.taskScope !== undefined) setTaskScope(body.viewDefaults.taskScope || null);
    if (body.viewDefaults?.calendarRange && state.schedule) state.schedule.range = body.viewDefaults.calendarRange;
  } });
}
function reviewNoteConflict(current) {
  if (!pendingNote || !current || current.id !== pendingNote.id) return;
  const form = dialog.querySelector('#note-form'), timeValue = form.querySelector('#note-time-value'), timeButton = form.querySelector('[data-note-time-edit]');
  const body = form.querySelector('#note-body');
  if (body.value === pendingNote.originalBody && body.value !== current.body) {
    body.value = current.body;
    body.dispatchEvent(new Event('input', { bubbles: true }));
  }
  pendingNote.originalBody = current.body;
  pendingNote.conflict = current;
  // A stale body edit must never silently undo a newer audience restriction.
  const audience = current.audience || 'all-clinical';
  const readers = current.allowedUserIds || [];
  const savedAudience = { audience, allowedUserIds: readers };
  const localAudience = readNoteAudience(form);
  const changedAudience = JSON.stringify(savedAudience) !== form.dataset.originalAudience;
  const chooseAudience = changedAudience && JSON.stringify(localAudience) !== form.dataset.originalAudience &&
    JSON.stringify(localAudience) !== JSON.stringify(savedAudience);
  function setAudience(selection) {
    form.querySelector('#note-audience').value = selection.audience;
    form.querySelector('#note-allowed-users').value = JSON.stringify(selection.allowedUserIds);
    syncNoteAudience(form);
    form.dataset.originalAudience = JSON.stringify(savedAudience);
  }
  if (changedAudience && !chooseAudience) setAudience(savedAudience);
  if (timeValue.value === timeValue.dataset.originalTime) timeValue.value = current.eventTime || '';
  timeValue.dataset.originalTime = current.eventTime || '';
  timeButton.dataset.defaultTime = current.eventTime || current.time;
  form.querySelector('[data-note-time-label]').textContent = formatInputTime(timeValue.value || timeButton.dataset.defaultTime);
  const source = records.find(item => item.patient.id === pendingNote.patientId);
  source.notes = source.notes.map(note => note.id === current.id ? { ...note, ...current } : note);
  source.events = source.events.map(event => event.noteId === current.id ? { ...event, label: current.title, status: current.status === 'Voided' ? 'Cancelled' : ['Draft', 'Awaiting signature'].includes(current.status) ? current.status : 'Done' } : event);
  render();
  const container = dialog.querySelector('#note-conflict');
  const describeAudience = selection => selection.audience === 'author-and-named'
    ? [current.author, ...selection.allowedUserIds.map(id => staffById.get(id)?.name || id)].join(', ')
    : t('Clinical readers of this chart');
  container.toggleAttribute('data-pending-audience', chooseAudience);
  showConflictReview(container, {
    description: [t('Revision'), current.version, t('was saved while this note was open. Your draft is still above. Review the saved version and combine any changes into your draft before saving.'), current.author].join(' '),
    labels: { body: 'Latest saved note', eventTime: 'Date and time', audience: 'Note audience' },
    choose: chooseAudience,
    apply: chooseAudience ? accepted => {
      if (JSON.stringify(readNoteAudience(form)) !== JSON.stringify(localAudience)) return reviewNoteConflict(current);
      setAudience(accepted.some(item => item.key === 'audience') ? savedAudience : localAudience);
      delete container.dataset.pendingAudience;
      container.querySelector('[data-apply-review]').remove();
      for (const control of container.querySelectorAll('input')) control.disabled = true;
    } : null,
    changes: [
      ...(chooseAudience ? [{ key: 'audience', mine: describeAudience(localAudience), saved: describeAudience(savedAudience), overlap: true }] : []),
      { key: 'eventTime', mine: formatInputTime(timeValue.value || current.time), saved: formatInputTime(current.eventTime || current.time) },
      { key: 'body', mine: form.querySelector('#note-body').value, saved: current.body },
    ],
    renderValue: (key, value, side) => key === 'body' ? `<textarea aria-label="${h(t(side === 'saved' ? 'Latest saved note' : 'My changes'))}" readonly rows="6">${h(value)}</textarea>` : h(value),
  });
  const submit = dialog.querySelector('[data-note-save-final]');
  submit.textContent = t(current.status === 'Voided' ? 'Note was voided' : 'Save merged note');
  for (const button of dialog.querySelectorAll('[form="note-form"],[data-note-save-draft]')) button.disabled = current.status === 'Voided';
}
function saveNote(status = 'Signed') {
  const form = dialog.querySelector('#note-form');
  const pendingAudience = form?.querySelector('[data-pending-audience]');
  if (pendingAudience) { pendingAudience.scrollIntoView({ block: 'center' }); return; }
  // SIM13 4A1: a refused note time is also named beside the save buttons, where the user clicked.
  if (form && !form.querySelector('#note-time-editor').hidden && !applyNoteTime(form)) { const notice = dialog.querySelector('#note-error'); notice.textContent = form.querySelector('#note-time-error').textContent; notice.hidden = false; return; }
  if (!pendingNote || !form) return;
  // The native "fill in this field" bubble was easy to miss (users fell back to drafts): name the missing fields and go to the first.
  const notice = dialog.querySelector('#note-error'), bodyInput = dialog.querySelector('#note-body');
  const kindNow = pendingNote.id ? pendingNote.kind : dialog.querySelector('#note-kind').value;
  if (bodyInput.maxLength > 0 && bodyInput.value.length > bodyInput.maxLength) {
    notice.dataset.validation = '';
    notice.textContent = t('Text can contain up to {count} characters.', { count: bodyInput.maxLength });
    notice.hidden = false;
    return;
  }
  if (noteIsEmpty(bodyInput.value, kindNow, t)) {
    notice.dataset.validation = '';
    notice.textContent = t(status === 'Draft' ? 'Write something before saving a draft.' : 'Write the note text before signing.');
    notice.hidden = false;
    const first = form.querySelector('.anamnesis:not([hidden]) textarea');
    if (first) first.focus();
    else if (bodyInput.reportValidity()) bodyInput.focus();
    return;
  }
  const review = form.querySelector('#note-copy-reviewed');
  if (pendingNote.copiedFrom && !review?.checked) {
    notice.dataset.validation = '';
    notice.textContent = t('Confirm that you reviewed the copied text.');
    notice.hidden = false;
    review?.focus();
    return;
  }
  const missing = status === 'Draft' ? [] : [...form.elements].filter(element => element.willValidate && !element.validity.valid);
  if (missing.length) {
    notice.textContent = t('Fill in before signing: {fields}', { fields: missing.map(element => (element.getAttribute('aria-label') || element.labels?.[0]?.textContent || element.id).trim()).join(', ') });
    notice.hidden = false;
    missing[0].reportValidity();
    return;
  }
  const note = pendingNote;
  const body = { body: dialog.querySelector('#note-body').value, status, ...readNoteAudience(form) };
  const kind = note.id ? note.kind : dialog.querySelector('#note-kind').value;
  if (documentAccessLevel(state.currentUser, kind) !== 'write') return;
  if (kind === 'medical-history' && !note.id) body.historyVisit = form.dataset.historyVisit;
  if (note.id) body.expectedVersion = note.conflict?.version || note.version;
  else Object.assign(body, { patientId: note.patientId, encounterId: dialog.querySelector('#note-encounter')?.value || '', kind });
  const timeValue = form.querySelector('#note-time-value');
  if (timeValue.value !== timeValue.dataset.originalTime) body.eventTime = timeValue.value || null;
  // SIM13 3A1: the end of a procedure or sedation (a cleared field removes it from a revised note).
  const endInput = form.querySelector('#note-end-time');
  if (endInput && !form.querySelector('#note-end-wrap').hidden) {
    try { if (endInput.value.trim()) body.endTime = readInputTime('#note-end-time'); else if (note.id) body.endTime = null; }
    catch (error) { notice.textContent = t(error.message); notice.hidden = false; endInput.focus(); return; }
  }
  if (!note.id && note.referralId) body.referralId = note.referralId;
  // SIM17 (owner): a signed procedure note completes the chosen procedure case.
  const operationId = kind === 'procedure' && status === 'Signed' && form.querySelector('#note-operation')?.value, override = form.querySelector('#note-operation-override')?.value.trim();
  if (operationId) Object.assign(body, { operationId }, override ? { operationOverride: override } : {});
  if (note.copiedFrom) Object.assign(body, { copiedFrom: note.copiedFrom, copyReviewed: dialog.querySelector('#note-copy-reviewed')?.checked === true });
  // X12: a note far outside its encounter's time is saved only on a second, deliberate click.
  const encounter = !note.id && record().encounters.find(item => item.id === body.encounterId);
  // Confirm the selected time or clock setting, not the changing milliseconds of the live clock.
  const check = `${body.encounterId}|${body.eventTime || state.clock?.version}|${status}`;
  if (outsideEncounter(encounter, body.eventTime || model.getDemoNow()) && form.dataset.outsideConfirmed !== check) {
    form.dataset.outsideConfirmed = check;
    const end = noteEncounterEnd(encounter);
    notice.dataset.validation = '';
    notice.textContent = t('The note time is outside this encounter ({start} – {end}). Choose the right encounter or note time, or save again to keep it here as a late entry.', { start: stamp(encounter.start), end: end ? stamp(end) : '…' });
    notice.hidden = false;
    return;
  }
  saveChange(note.id ? 'notes/' + encodeURIComponent(note.id) : 'notes', body, status === 'Draft' ? 'Draft saved.' : note.status === 'Draft' ? 'Entry signed.' : note.id ? 'Note saved as a new revision.' : 'Note added to the patient record.', {
    method: note.id ? 'PUT' : 'POST', errorId: 'note-error', onConflict: reviewNoteConflict,
    afterSave() {
      noteDrafts.delete(noteDraftKey(note));
      // Leave the visit and its Continue action in place when pausing from Summary.
      if (state.module === 'care' && state.careView === 'chart' && kind === 'medical-history' && status === 'Draft') {
        selectEncounter(body.encounterId || note.encounterId);
        return;
      }
      if (state.module === 'care' && state.careView === 'nursing-care' && ['nursing-history', 'nursing', 'care-plan'].includes(kind)) {
        selectEncounter(body.encounterId || note.encounterId);
        state.nursingUi.specialty = 'all';
        return;
      }
      state.module = 'care'; state.careView = 'documentation';
      state.documentKind = kind;
      selectEncounter(body.encounterId || note.encounterId);
      state.documentSearch = '';
      state.documentFiltersOpen = false;
      // An answer to a consultation request shows the request again, with its new status.
      if (note.referralId && status !== 'Draft') handleReferralClick({ dataset: { referral: note.referralId } }, referralContext());
    },
  });
}
const historyEntries = new Map();
const infusionRevision = entry => { const medication = record().medications.find(item => item.id === entry.medicationId); return medication?.infusion ? `${recordText(medication.name)} · ${stamp(entry.time)} · ${infusionEntryLabel(entry, medication)}${entry.status === 'Entered in error' ? ' · ' + t('Entered in error') : ''}` : ''; };
async function showNoteHistory(noteId, kind = 'note', patientId = state.patientId) {
  openDialog('Revision history', `<p class="small muted">${h(t("Loading saved revisions…"))}</p>`, undefined, 'Patient record history', showNoteHistory);
  const generation = dialogGeneration;
  try {
    const data = await api('patients/' + encodeURIComponent(patientId) + '/history');
    if (!dialog.open || generation !== dialogGeneration) return;
    // Several entity ids can share one history view, separated by spaces.
    const ids = noteId.split(' ');
    const revisions = data.history.filter(item => ids.includes(item.entityId) && (kind !== 'note' || item.entityType === 'note'));
    historyEntries.clear();
    for (const revision of revisions) historyEntries.set(revision.id, revision);
    openDialog('Revision history', `<p class="small muted">${h(t("Earlier versions remain in the audit history. Reversing a change creates another revision."))}</p><div class="revision-list">${revisions.map(item => item.entityType === 'note' ? `<article class="revision-item" data-revision="${h(item.id)}"><div class="spread"><h3>${revisionTitle(item)}</h3><span class="badge neutral">${h(item.id)}</span></div>${noteRevisionDetails(item, stamp)}${item.canRevert ? `<button class="text-button" data-revert-revision="${h(item.id)}">${h(t('Reverse change'))}</button>` : ''}</article>` : `<article class="revision-item" data-revision="${h(item.id)}"><div class="spread"><h3>${revisionTitle(item)}</h3><span class="badge neutral">${h(item.id)}</span></div><p class="small muted">${stamp(item.time)} · ${r(item.userName || item.after?.author || item.role)}${item.reverts ? ' · ' + t('Reverses') + ' ' + h(item.reverts) : ''}</p>${typeof item.before?.body === 'string' && typeof item.after?.body === 'string' && item.before.body !== item.after.body ? `<div class="note-diff" aria-label="${h(t('Changes from the previous version'))}">${wordDiff(item.before.body, item.after.body).map(part => part.type === 'same' ? h(part.text) : `<${part.type === 'added' ? 'ins' : 'del'}>${h(part.text)}</${part.type === 'added' ? 'ins' : 'del'}>`).join('')}</div>` : ''}${item.after ? `<details><summary>${h(t("View saved content"))}</summary>${patientDetailTypes.includes(item.entityType) ? `<p>${patientDetailHtml(item.entityType, item.after)}</p>` : `<strong>${r(item.after.title || item.after.label || (item.after.drugId ? medicationLine(item.after) + ' · ' + recordText(item.after.status) : item.entityType === 'infusion' ? infusionRevision(item.after) : ''))}</strong>${item.after.body ? richText(item.after.body) : `<p>${h(item.after.drugId || item.entityType === 'infusion' ? '' : JSON.stringify(item.after, null, 2))}</p>`}`}</details>` : ''}${item.canRevert ? `<button class="text-button" data-revert-revision="${h(item.id)}">${h(t("Reverse change"))}</button>` : ''}</article>`).join('') || `<p class="empty">${h(t("No revisions recorded."))}</p>`}</div>`, `${kind === 'note' && !dialogParents.length ? `<button class="secondary-button" data-note="${h(ids[0])}">${h(t("Open entry"))}</button>` : ''}`, 'Patient record history', showNoteHistory);
  } catch (error) { if (dialog.open && generation === dialogGeneration) openDialog('Revision history', `<p class="dialog-error" role="alert">${h(t(error.message))}</p>`, undefined, undefined, showNoteHistory); }
}

const doseTimesText = item => (model.scheduledTimes(item) ? ' · ' + h(`${item.frequency === 'Once weekly' && !item.weekdays ? date(item.start, { weekday: 'long', day: undefined, month: undefined }) + ' ' : ''}${model.scheduledTimes(item).join(', ')}`) : '') + medicationChart.prescriptionExtras(item).map(text => ' · ' + h(text)).join('');
// An intermittent IV infusion time and an as-needed dose cap.
const doseLimitText = item => `${item.infuseOverMinutes ? ' · ' + h(t('over {minutes} min', { minutes: item.infuseOverMinutes })) : ''}`;
const medicationLine = item => `${recordText(item.name)} ${item.dosePerKg ? medicationChart.perKgText(item) : recordText(item.dose)}${medicationChart.releaseText(item) ? ' · ' + medicationChart.releaseText(item) : ''} · ${recordText(item.route)} · ${item.infusion ? infusionText(item) : medicationFrequency(item)}${model.scheduledTimes(item) ? ' · ' + model.scheduledTimes(item).join(', ') : ''}${item.infuseOverMinutes ? ' · ' + t('over {minutes} min', { minutes: item.infuseOverMinutes }) : ''}${medicationChart.prescriptionExtras(item).map(text => ' · ' + text).join('')}`;
const importLabel = item => item.importedFrom && recordText(item.importedFrom.source === 'home' ? 'Home medication list' : item.importedFrom.source === 'current' ? 'Current hospital prescriptions' : record().encounters.find(stay => stay.id === item.importedFrom.source)?.label || item.importedFrom.source);
const infusionEntryLabel = (entry, medication) => entry.action === 'started' ? t('Started {rate}', { rate: rateText(medication, entry.rate) }) : entry.action === 'rate' ? t('Rate {rate}', { rate: rateText(medication, entry.rate) }) : t(entry.action === 'bag' ? (medication.infusion.unit === 'mL/h' ? 'New bag' : 'New syringe') : entry.action === 'checked' ? 'Checked: rate, volume and site' : 'Stopped');
function showMedication(id) {
  const item = record().medications.find(item => item.id === id);
  if (!item) return;
  const canChange = prescriber() && model.isCurrentMedication(item) && !!item.drugId;
  const pump = state.role === 'clinician' && canAdminister(state.currentUser) && item.infusion && (['Active', 'Stopped'].includes(item.status) || model.infusionState(record(), item).running);
  // Saved rows carry patientId; source rows hold catalog text that recordText can translate.
  const text = value => item.patientId ? h(value) : r(value);
  const linked = otherId => { const other = record().medications.find(entry => entry.id === otherId); return other ? `<button class="source-link" data-med="${h(other.id)}">${h(medicationLine(other))}</button>` : h(otherId); };
  const visit = record().encounters.find(stay => stay.id === item.encounterId);
  const rows = [
    ['Dose', `${item.dosePerKg ? h(medicationChart.perKgText(item)) : r(item.dose)}${item.form ? ' · ' + r(item.form) : ''} · ${r(item.route)}${item.infuseOverMinutes ? ' · ' + h(t('over {minutes} min', { minutes: item.infuseOverMinutes })) : ''}`, 'dose'],
    ['Encounter', visit ? `${r(visit.label)} · ${r(visit.location || visit.type)} · ${date(visit.start, { year: 'numeric' })}` : h(t('Not linked to a visit'))],
    // A fluid's rate changes in place; a titrated infusion's dose range and target change with the whole prescription.
    item.infusion ? ['Infusion', h(infusionText(item)), item.infusion.unit === 'mL/h' ? 'rate' : null] : ['Frequency', `${h(medicationFrequency(item))}${doseTimesText(item)}`, 'frequency'],
    item.infusion && (model.isCurrentMedication(item) || model.infusionState(record(), item).running) ? ['Pump', h(infusionStatus(item))] : null,
    item.importedFrom ? ['Imported from', h(importLabel(item))] : null,
    !model.prnIntervalHours(item) && item.maxDailyMg && model.prescribedDailyMg(item) !== null ? ['Daily maximum', h(model.longIntervalHours[item.frequency] ? t('{dose} per dose, one dose every {hours} hours · daily limit {limit}', { dose: recordText(model.formatMg(model.prescribedDailyMg(item))), hours: model.longIntervalHours[item.frequency], limit: recordText(model.formatMg(item.maxDailyMg)) }) : t('Up to {daily} a day · limit {limit}', { daily: recordText(model.formatMg(model.prescribedDailyMg(item))), limit: recordText(model.formatMg(item.maxDailyMg)) }))] : null,
    ['Status', r(medicationStatus(item))],
    [item.status === 'Scheduled' ? 'Starts' : 'Prescription start', stamp(item.start), item.status === 'Scheduled' ? 'start' : null],
    // SIM13 4D5: a doctor's stop reason is corrected in place; death and discharge stops keep their fixed reason.
    item.end ? [({ Stopped: 'Stopped', Replaced: 'Replaced' })[item.status] || (model.isCurrentMedication(item) ? (model.lastDoseAt(item) ? 'Last dose' : 'Ends') : 'Ended'), `${stamp(model.isCurrentMedication(item) && !['Stopped', 'Replaced'].includes(item.status) && model.lastDoseAt(item) || item.end)}${item.stopReason ? '<br>' + text(item.stopReason) : ''}`, item.status === 'Stopped' && !item.stoppedAt ? 'stopReason' : null] : null,
    ...(item.stopReasonHistory || []).map(entry => ['Reason corrected', `${stamp(entry.at)} · ${h(entry.by)}<br>${h(t('Previously: {reason}', { reason: entry.reason }))}`]),
    item.replaces ? ['Changed from', linked(item.replaces)] : null,
    // A prescription changed while paused keeps the reason it was paused, e.g. "hypoglycaemia in ICU, do not give".
    ...(() => { const previous = item.replaces && record().medications.find(entry => entry.id === item.replaces), hold = previous?.holds?.at(-1); return hold && (!hold.until || Date.parse(hold.until) >= Date.parse(previous.end)) ? [['Paused before the change', `${stamp(hold.from)}<br>${h(hold.reason)} · ${h(hold.by)}`]] : []; })(),
    item.replacedBy ? ['Changed to', linked(item.replacedBy)] : null,
    ...(item.holds || []).map(hold => ['Paused', `${stamp(hold.from)}${hold.until ? ' – ' + stamp(hold.until) : ''}<br>${h(hold.reason)} · ${h(hold.by)}`]),
    item.allergyOverride ? ['Allergy override', `${r(item.allergyOverride.allergy)}<br>${h(item.allergyOverride.reason)}`] : null,
    ['Indication', text(item.indication), 'indication'],
    ['Prescribed by', r(item.author)],
    ...medicationChart.prescriptionRows(item),
  ].filter(Boolean);
  // Paused prescriptions are resumed before changing, so a change never silently ends a pause.
  const canEdit = canChange && item.status !== 'Paused';
  const cell = (value, field) => (canEdit && field) || (field === 'stopReason' && prescriber()) ? `<button class="inline-edit" data-edit-med-field="${field}" aria-label="${h(field === 'stopReason' ? t('Correct the stop reason') : t('Change {field}', { field: t(({ dose: 'Dose', frequency: 'Frequency', rate: 'Infusion', start: 'Starts', indication: 'Indication' })[field]) }))}">${value}${icon('edit')}</button>` : value;
  openDialog(item.name, `<dl class="source-details" data-med-detail="${h(item.id)}">${rows.map(([label, value, field]) => `<dt>${h(t(label))}</dt><dd data-field-cell="${field || ''}">${cell(value, field)}</dd>`).join('')}</dl>${canChange ? `<div id="rx-action" hidden><label class="field">${h(t("Reason"))}<textarea id="rx-stop-reason" rows="2" aria-label="${h(t("Reason"))}" maxlength="200"></textarea></label>${item.status === 'Paused' ? '' : timeField('rx-resume-at', 'Resume at (optional)', null, 'Resume at')}${pump && model.infusionState(record(), item).running ? `<div id="rx-pump" class="field-grid"><label class="check-row"><input type="checkbox" id="rx-pump-stopped"/> ${h(t('I stopped the pump too'))}</label>${timeField('rx-pump-time', 'Pump stopped at', model.getDemoNow())}</div>` : ''}</div>${errorBox('rx-stop-error')}` : ''}`, `${item.patientId ? `<button class="secondary-button" data-history="${h(item.id)}" data-history-type="medication">${h(t("Revision history"))}</button>` : ''}${pump ? `<button class="secondary-button" data-infusion="${h(item.id)}">${h(t('Infusion entries'))}</button>` : ''}${canChange ? `<button class="secondary-button" ${item.status === 'Paused' ? `data-resume-med="${h(item.id)}">${h(t("Resume"))}` : `data-pause-med="${h(item.id)}">${h(t("Pause"))}`}</button>` : ''}${medicationChart.prescriptionActions(item)}${canChange && item.end && Date.parse(item.end) > nowMs() ? `<button class="secondary-button" data-follow-on="${h(item.id)}">${h(t('Follow-on order'))}</button>` : ''}${canChange ? `<button class="secondary-button" data-stop-med="${h(item.id)}">${h(t("Stop prescription"))}</button><button class="primary-button" data-change-med="${h(item.id)}">${icon('edit')}${h(t("Change prescription"))}</button>` : ''}`, 'Medication record', 'medication:' + id);
}
// Pause and stop ask for their reason only once chosen; the second press confirms. Returns true when confirming.
// In-place change of one prescription detail. Saving replaces the prescription (as Change prescription does) and reopens the new one.
function editMedicationField(field) {
  if (dialog.querySelector('[data-edit-med-save]')) return;
  const item = record().medications.find(entry => entry.id === dialog.querySelector('[data-med-detail]')?.dataset.medDetail);
  if (!item) return;
  const drug = model.formulary.find(entry => entry.id === item.drugId);
  if (!drug && field !== 'stopReason') return medicationChart.editNonFormulary(item);
  // A change to a PRN interval or dose also needs the amount and count limits in view.
  if ((field === 'frequency' || field === 'dose') && model.prnIntervalHours(item)) return showPrescription(item.drugId, item);
  const product = drug?.products.find(entry => entry.route === item.route) || drug?.products[0];
  const control = {
    stopReason: () => `${stamp(item.end)}<br><input id="edit-stop-reason" aria-label="${h(t('Stop reason'))}" value="${h(item.stopReason || '')}" maxlength="200"/>`,
    dose: () => `<div class="inline-controls"><input id="edit-dose" data-suggestions="edit-dose-list" data-explicit-choice aria-label="${h(t('Dose'))}" value="${h(item.dose)}" autocomplete="off"/><datalist id="edit-dose-list">${product.doses.map(value => `<option value="${h(value)}"></option>`).join('')}</datalist>${select('edit-route', 'Route', drug.products.map(({ route }) => [route, r(route)]), item.route)}</div><p class="small" id="edit-dose-note" role="status"></p>${timeField('edit-start', 'Change from (optional)', model.plannedDoses(item, model.today(), 8, model.getDemoNow())[0]?.plannedAt || null, 'Change from')}`,
    frequency: () => { const times = model.scheduledTimes(item); return `<div class="inline-controls">${medicationChart.frequencySelect('edit-frequency', product.frequencies, item.frequency, true)}<input id="edit-times" aria-label="${h(t('Administration times'))}" value="${h((times || []).join(', '))}" placeholder="08:00, 20:00" autocomplete="off" ${times ? '' : 'hidden'}/></div>`; },
    rate: () => `<input ${decimalInput} id="edit-rate" aria-label="${h(t('Rate (mL/h)'))}" value="${h(decimalText(item.infusion?.rate))}" min="${product.infusion?.min}" max="${model.isSingleBag(item) ? product.infusion?.singleMax : product.infusion?.max}"/>`,
    start: () => timeField('edit-start', 'Starts', item.start),
    indication: () => `<input id="edit-indication" aria-label="${h(t('Indication'))}" value="${h(item.indication)}" maxlength="200"/>`,
  }[field];
  const cellElement = dialog.querySelector(`[data-field-cell="${field}"]`);
  if (!control || !cellElement) return;
  for (const button of dialog.querySelectorAll('[data-med-detail] button')) button.disabled = true;
  for (const button of dialog.querySelectorAll('.dialog-footer button:not([data-action="close-dialog"])')) button.hidden = true;
  cellElement.innerHTML = `${control()}<div class="inline-actions"><button class="secondary-button" data-edit-med-cancel="${h(item.id)}">${h(t('Cancel'))}</button><button class="primary-button" data-edit-med-save="${field}">${h(t('Save'))}</button></div>${errorBox('inline-error')}`;
  cellElement.querySelector('select, input')?.focus();
}
function syncInlineMedication(changed) {
  const item = record().medications.find(entry => entry.id === dialog.querySelector('[data-med-detail]')?.dataset.medDetail);
  if (changed === 'edit-route') {
    const drug = model.formulary.find(entry => entry.id === item.drugId);
    const product = drug.products.find(entry => entry.route === dialog.querySelector('#edit-route').value);
    const dose = dialog.querySelector('#edit-dose');
    dialog.querySelector('#edit-dose-list').innerHTML = product.doses.map(value => `<option value="${h(value)}"></option>`).join('');
    dialog.querySelector('#edit-dose-note').textContent = rxKeepDose(drug, product, dose);
  }
  if (changed === 'edit-frequency') {
    const times = frequencyTimes(dialog.querySelector('#edit-frequency'), item.drugId, item.route), input = dialog.querySelector('#edit-times');
    input.hidden = !times;
    input.value = (times || []).join(', ');
  }
}
function saveMedicationField(field) {
  const item = record().medications.find(entry => entry.id === dialog.querySelector('[data-med-detail]')?.dataset.medDetail), notice = dialog.querySelector('#inline-error');
  if (field === 'stopReason') return saveChange(`medications/${encodeURIComponent(item.id)}/stop-reason`, { reason: dialog.querySelector('#edit-stop-reason').value }, 'Stop reason corrected.', { errorId: 'inline-error', afterSave: () => showMedication(item.id) });
  try {
    const value = id => dialog.querySelector('#' + id).value;
    const body = {
      patientId: state.patientId, drugId: item.drugId, route: item.route, dose: item.dose, frequency: item.frequency, indication: item.indication,
      ...(item.dosePerKg && field !== 'dose' ? { dosePerKg: item.dosePerKg } : {}),
      ...(model.scheduledTimes(item) ? { times: model.scheduledTimes(item) } : {}),
      ...(item.infusion ? { infusion: model.infusionInput(item.infusion) } : {}),
      ...(item.status === 'Scheduled' ? { startAt: item.start } : {}),
      ...(item.allergyOverride ? { allergyOverride: item.allergyOverride.reason } : {}),
      ...(item.supportOverride ? { supportOverride: item.supportOverride.reason } : {}), ...(item.approvalReason ? { approvalReason: item.approvalReason } : {}), ...(item.dosingIntent ? { dosingIntent: item.dosingIntent } : {}), ...(item.minimumIntervalHours ? { minimumIntervalHours: item.minimumIntervalHours, maximumDailyMg: item.maximumDailyMg } : {}),
      ...(item.maximumDoses ? { maximumDoses: item.maximumDoses } : {}), ...(item.infuseOverMinutes ? { infuseOverMinutes: item.infuseOverMinutes } : {}), ...(item.diluent ? { diluent: item.diluent, diluentMl: item.diluentMl } : {}),
      ...(item.end ? { endAt: item.end } : {}), ...(item.ownSupply ? { ownSupply: true } : {}),
      ...(item.nursingInstructions ? { nursingInstructions: item.nursingInstructions } : {}),
      ...(item.startCondition ? { startCondition: item.startCondition } : {}),
      ...(item.status === 'Scheduled' && item.firstDose ? { firstDose: item.firstDose } : {}),
      ...(item.weekdays ? { weekdays: item.weekdays } : {}), ...(item.holdParameter ? { holdParameter: item.holdParameter } : {}), ...(item.correctionScale ? { correctionScale: item.correctionScale } : {}), ...(item.spo2Target ? { spo2Target: item.spo2Target } : {}),
    };
    if (field === 'dose') Object.assign(body, { route: value('edit-route'), dose: value('edit-dose') }, readInputTime('#edit-start') ? { startAt: readInputTime('#edit-start') } : {});
    if (body.dose !== model.correctionDoseText) delete body.correctionScale;
    if (field === 'dose' && body.route !== 'IV') { delete body.infuseOverMinutes; delete body.diluent; delete body.diluentMl; }
    if (field === 'frequency') { body.frequency = value('edit-frequency'); delete body.times; if (body.frequency === 'Every other day' || !model.doseTimes[body.frequency]?.length) delete body.weekdays; if (!dialog.querySelector('#edit-times').hidden) body.times = value('edit-times').split(/[\s,;]+/).filter(Boolean); }
    if (field === 'rate') body.infusion = { ...body.infusion, rate: decimal(value('edit-rate')) };
    if (field === 'start') body.startAt = readInputTime('#edit-start');
    if (field === 'indication') body.indication = value('edit-indication');
    const draft = model.draftPrescription(body, record(), { replacing: item });
    saveChange('medications/' + encodeURIComponent(item.id), body, t('Prescription changed: {medicine} {dose}.', { medicine: recordText(draft.name), dose: recordText(draft.dose) }), { method: 'PUT', errorId: 'inline-error', afterSave() {
      const replacement = record().medications.find(entry => entry.replaces === item.id && model.isCurrentMedication(entry));
      if (replacement) showMedication(replacement.id);
    } });
  } catch (error) { notice.textContent = t(error.message); notice.hidden = false; }
}
function revealMedicationAction(mode, button) {
  const panel = dialog.querySelector('#rx-action');
  if (!panel.hidden && panel.dataset.mode === mode) return true;
  panel.hidden = false;
  panel.dataset.mode = mode;
  const resume = dialog.querySelector('#rx-resume-at-field'), pump = dialog.querySelector('#rx-pump');
  if (resume) resume.hidden = mode !== 'pause';
  if (pump) pump.hidden = mode !== 'stop';
  dialog.querySelector('#rx-stop-error').hidden = true;
  for (const other of dialog.querySelectorAll('[data-pause-med], [data-stop-med]')) {
    other.textContent = t(other.dataset.pauseMed ? 'Pause' : 'Stop prescription');
    other.classList.remove('confirm-medication');
  }
  button.classList.add('confirm-medication');
  button.textContent = t({ pause: 'Confirm pause', hold: 'Confirm withhold' }[mode] || 'Confirm stop');
  // SIM13 2W10: a hold or pause says when to restart, so the next doctor can decide.
  dialog.querySelector('#rx-stop-reason').placeholder = ['pause', 'hold'].includes(mode) ? t('Reason and when to restart, e.g. until eating again') : '';
  dialog.querySelector('#rx-stop-reason').focus({ preventScroll: true });
  panel.scrollIntoView({ block: 'center' });
  return false;
}
function pauseMedication(id) {
  const reason = dialog.querySelector('#rx-stop-reason').value.trim(), notice = dialog.querySelector('#rx-stop-error');
  try {
    const resumeAt = readInputTime('#rx-resume-at'), body = { reason, ...(resumeAt ? { resumeAt } : {}) };
    model.pauseMedication(record().medications.find(item => item.id === id), body);
    saveChange('medications/' + encodeURIComponent(id) + '/pause', body, t('Prescription paused. Its doses are held.'), { errorId: 'rx-stop-error' });
  } catch (error) { notice.textContent = t(error.message); notice.hidden = false; }
}
function showPrnDose(medicationId) {
  const medication = record().medications.find(item => item.id === medicationId);
  if (!medication || state.role !== 'clinician') return;
  const last = (record().doseRecords || []).filter(item => item.prn && item.medicationId === medicationId).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  // A withdrawal benzodiazepine is given by the CIWA-Ar total: the latest one starts the reason.
  const ciwa = ['diazepam', 'lorazepam'].includes(medication.drugId) && (record().scores || []).filter(item => item.scoreId === 'ciwaar' && item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
  openDialog(`${medication.name} · ${t(medication.repeat ? 'Repeat dose' : 'as needed')}`, `<form id="prn-form" class="note-form" data-dose-med="${h(medication.id)}">${patientIdentity()}<p class="small">${h(medicationLine(medication))}<br>${last ? ' ' + h(t('Last given {time}.', { time: stamp(last.time) })) : ''}</p>${medicationChart.nurseNote(medication)}${medicationChart.previousTimedDose(record(), medication, stamp)}${timeField('prn-time', 'Time given', model.getDemoNow())}<label class="field">${h(t('Reason'))}<textarea id="prn-reason" aria-label="${h(t('Reason'))}" rows="2" maxlength="200">${ciwa ? h(`CIWA-Ar ${ciwa.correction?.total ?? ciwa.total} · ${stamp(ciwa.at)}`) : ''}</textarea></label>${medicationChart.doseExtras(medication)}${errorBox('prn-error')}</form>`, footer('prn-form', 'Record dose'), 'Medication administration');
}
function savePrnDose() {
  const form = dialog.querySelector('#prn-form'), notice = dialog.querySelector('#prn-error');
  try {
    const body = { patientId: state.patientId, medicationId: form.dataset.doseMed, action: 'given', time: readInputTime('#prn-time'), reason: dialog.querySelector('#prn-reason').value };
    Object.assign(body, medicationChart.administrationValues(), { barcode: medicationChart.doseBarcode() });
    model.updateDose(record(), body);
    saveChange('doses', body, t('Dose recorded as given.'), { errorId: 'prn-error' });
  } catch (error) { notice.textContent = t(error.message); notice.hidden = false; }
}
// Observation values with abnormal ones flagged; blood pressure is shown as one systolic/diastolic value.
const newsBadge = (values, patient, at) => { const news = model.earlyWarningScore(values, patient, at); return news ? `<span class="badge ${newsClass(news)}" title="${h(t(news.response))}">${news.name} ${news.score}</span>` : ''; };
const vitalsLine = (values, patient) => [...model.vitalSigns.filter(sign => sign.id !== 'diastolic' && values[sign.id] !== undefined).map(sign => `<span class="${model.vitalAbnormal(sign.id, values[sign.id], patient) ? 'vital-flag' : ''}">${h(t(sign.short))} ${h(sign.id === 'systolic' ? `${values.systolic}/${values.diastolic}` : num(values[sign.id]))}${h(sign.unit === '%' ? '%' : ' ' + sign.unit)}</span>`),
  ...(model.oxygenText(values) ? [`<span class="${values.oxygen ? 'vital-flag' : ''}">${h(model.oxygenText(values))}</span>`] : []),
  ...(values.consciousness && values.consciousness !== 'A' ? [`<span class="vital-flag">${h(t(model.consciousnessLevels.find(([code]) => code === values.consciousness)[1]))}</span>`] : []),
  ...(values.rhythm && values.rhythm !== 'regular' ? [`<span class="vital-flag">${h(t(model.heartRhythms.find(([code]) => code === values.rhythm)?.[1] || values.rhythm))}</span>`] : [])].join(' · ');
const specimenTasks = item => getStaffItems({ role: 'laboratory', records: [item], orders: state.orders, staffUpdates: state.staffUpdates })
  .filter(work => ['Awaiting collection', 'Collected'].includes(work.status) && model.tallinnDate(work.time) <= model.tallinnDate(model.getDemoNow()))
  .toSorted((a, b) => Number(b.priority === 'Urgent') - Number(a.priority === 'Urgent') || Date.parse(a.time) - Date.parse(b.time));
// SIM13 0E15: a long multi-test order reads as its first two tests and a count; the full list is in the title and the dialog.
const specimenTitle = work => work.tests?.length > 3 && work.label.length > 60 ? `${work.tests.slice(0, 2).map(test => r(test)).join(', ')} +${work.tests.length - 2}` : r(work.label);
// Nursing task list: today's doses for each inpatient, grouped into rounds by administration time, then observations and specimens.
// The inpatients of the nurse's task list: her own patients, her ward or all of them.
function taskPatients() {
  const mine = new Set(patientIdsOf(state.currentUser?.id, careContext()));
  const scope = state.taskScope === 'ward' ? 'all' : state.taskScope || (mine.size ? 'mine' : 'all');
  const ward = taskWard();
  // Emergency department nurses also get their ED patients' observations, specimens and doses.
  const edUnit = state.currentUser?.wardId === 'ed' || ward === 'Emergency department';
  return records.filter(item => (item.patient.location.setting === 'Inpatient' || (edUnit && item.patient.location.setting === 'Emergency')) && (scope === 'all' || mine.has(item.patient.id)) && (!ward || item.patient.location.ward === ward));
}
function nursingTasks() {
  const today = model.tallinnDate(model.getDemoNow()), now = Date.parse(model.getDemoNow());
  const patients = taskPatients();
  const sections = patients.map(source => {
    const encounterId = source.patient.location.setting === 'Emergency' ? activeEncounter(source)?.id ?? 'current' : activeEncounter(source, 'Inpatient')?.id ?? 'current';
    const item = { ...source, medications: encounterRows(source.medications, encounterId), vitals: encounterRows(source.vitals, encounterId) };
    const patientId = item.patient.id, schedule = model.doseSchedule(item, today, 1), slots = new Map();
    // Open doses of a stopped prescription can no longer be recorded, so they leave the board.
    for (const { medication, doses } of schedule) for (const dose of doses) if (!dose.prn && !(openDoseStatuses.includes(dose.status) && !['Active', 'Scheduled'].includes(medication.status))) slots.set(dose.effectiveAt, [...(slots.get(dose.effectiveAt) || []), { dose, medication }]);
    const rounds = [...slots.entries()].toSorted(([a], [b]) => Date.parse(a) - Date.parse(b));
    const pendingAll = rounds.flatMap(([, entries]) => entries).filter(({ dose }) => openDoseStatuses.includes(dose.status));
    const observations = model.observationRounds(item, today), specimens = specimenTasks(item);
    const openObservations = observations.filter(round => !round.set && !round.notDone), openSpecimens = specimens.filter(work => work.status === 'Awaiting collection');
    const latest = (item.vitals || []).filter(set => set.status !== 'Entered in error' && model.hasVitalSigns(set.values)).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
    const latestNews = latest && model.earlyWarningScore(latest.values, item.patient, latest.time);
    // Infusions need a start, a bag or syringe before it runs empty, or a stop once the prescription has ended.
    const infusions = item.medications.filter(medication => medication.infusion).map(medication => {
      // SIM12 5N2: an Active prescription past its end date is ended too, so a still-running pump asks for its stop.
      const run = model.infusionState(item, medication), active = medication.status === 'Active' && !(medication.end && Date.parse(medication.end) <= now);
      const finished = bagFinished(medication, run), adjust = active && model.pumpAdjustment(item, medication) !== null;
      const due = adjust ? now : !active ? (run.running ? now : null) : !run.running ? (run.last || medication.infusion.whenNeeded ? null : Date.parse(medication.start)) : finished || model.isSingleBag(medication) ? null : run.emptyAt && Date.parse(run.emptyAt) - 30 * 60000;
      const label = adjust ? 'Adjust pump' : !active ? 'Stop infusion' : finished ? 'Finished' : !run.running ? (run.last ? 'Stopped' : medication.infusion.whenNeeded ? 'Start when needed' : 'Start infusion') : due !== null && due <= now ? 'Bag due' : 'Running';
      return { medication, run, due, label };
    }).filter(({ medication, run }) => medication.status === 'Active' || run.running);
    const openInfusions = infusions.filter(entry => entry.due !== null && entry.due <= now + 3600000);
    // Count only work the signed-in role can do: a care assistant gives no medicines.
    const giving = canAdminister(state.currentUser), doseWork = giving ? pendingAll : [], pumpWork = giving ? openInfusions : [];
    const openCount = doseWork.length + openObservations.length + openSpecimens.length + pumpWork.length + nursingOpenCount(item);
    const overdue = [...doseWork.map(({ dose }) => dose.effectiveAt), ...openObservations.map(round => round.at), ...openSpecimens.map(work => work.time), ...pumpWork.map(entry => entry.due)].filter(at => (typeof at === 'number' ? at : Date.parse(at)) < now).length;
    const taskState = (done, at) => done ? ['given', 'Done'] : Date.parse(at) < now ? ['missed', 'Overdue'] : ['planned', 'Due'];
    const infusionSection = infusions.length ? `<div class="task-section"><h3>${h(t('Infusions'))}</h3><ul>${infusions.map(({ medication, label, due }) => `<li><button class="dose-chip ${({ Running: 'given', Finished: 'given', Stopped: 'skipped', 'Start when needed': 'planned' })[label] || 'missed'}" data-infusion="${h(medication.id)}" data-dose-patient="${h(patientId)}" aria-label="${h(t('{medicine}: {status}', { medicine: recordText(medication.name), status: t(label) }))}">${h(t(label))}</button><span><strong>${r(medication.name)} ${r(medication.dose)}</strong> · ${h(infusionText(medication))}<br><span class="small muted">${h(infusionStatus(medication, item))}${due !== null && due < now && label === 'Start infusion' ? ` · <strong class="mc-bad">${h(t('Overdue since {time}', { time: time(due) }))}</strong>` : ''}</span></span></li>`).join('')}</ul></div>` : '';
    const canRecord = allows(state.currentUser, 'recordVitals');
    const observationSection = observations.length || latest ? `<div class="task-section"><h3>${h(t('Observations'))}</h3><div class="task-chips">${observations.filter(round => canRecord || round.set).map(round => { const [css, label] = round.notDone ? ['skipped', 'Not done'] : taskState(round.set, round.at), news = round.set && model.earlyWarningScore(round.set.values, item.patient, round.set.time); return `<button class="dose-chip ${news && newsClass(news) !== 'teal' ? 'missed' : css}" data-vitals="${h(round.at)}" data-dose-patient="${h(patientId)}" aria-label="${h(t('Observations {time}: {status}', { time: time(round.at), status: t(label) }))}">${time(round.at)} · ${news ? news.name + ' ' + news.score : h(t(label))}</button>`; }).join('')}${canRecord ? `<button class="dose-chip record" data-vitals="now" data-dose-patient="${h(patientId)}">+&nbsp;${h(t('Record observations'))}</button>` : ''}</div>${latest ? `<p class="small muted">${h(t('Latest {time}:', { time: time(latest.time) }))} ${newsBadge(latest.values, item.patient, latest.time)} ${vitalsLine(latest.values, item.patient)}</p>${latestNews && newsClass(latestNews) !== 'teal' ? `<p class="small news-response" role="note">${h(t(latestNews.response))}</p>` : ''}` : ''}</div>` : '';
    const specimenSection = specimens.length ? `<div class="task-section"><h3>${h(t('Specimens'))}</h3><ul>${specimens.map(work => { const [css, label] = taskState(work.status === 'Collected', work.time); return `<li><button class="dose-chip ${css}" data-collect="${h(work.id)}" data-dose-patient="${h(patientId)}" aria-label="${h(t('{label} {time}: {status}', { label: recordText(work.label), time: time(work.time), status: t(work.status === 'Collected' ? 'Collected' : label) }))}">${h(t(work.status === 'Collected' ? 'Collected' : label))}</button><span><strong title="${h(recordText(work.label))}">${specimenTitle(work)}</strong>${work.priority === 'Urgent' ? ` <span class="badge amber">${h(t('Urgent'))}${work.urgentTests?.length ? ': ' + h(work.urgentTests.map(test => recordText(test)).join(', ')) : ''}</span>` : ''}${isPointOfCare(work, state) ? ` <span class="badge neutral">${h(t('Bedside test'))}</span>` : ''}${work.repeatOf && work.status === 'Awaiting collection' ? ` <span class="badge red">${h(t('Rejected: collect again'))}</span> <span class="small">${r(work.repeatReason)} · ${h(t('Repeat of {id}', { id: work.repeatOf }))}</span>` : ''} · ${r(work.specimen)} · ${time(work.time)}</span></li>`; }).join('')}</ul></div>` : '';
    const prn = schedule.filter(({ medication }) => medication.status === 'Active' && model.prnIntervalHours(medication));
    const round = ([at, entries]) => {
      const pending = entries.filter(({ dose }) => openDoseStatuses.includes(dose.status)), batch = pending.filter(roundDose), late = pending.length && Date.parse(at) < now;
      return `<div class="task-round${pending.length ? '' : ' done'}${late ? ' overdue' : ''}"><div class="task-time"><time>${time(at)}</time><span>${h(t(late ? 'Overdue' : pending.length ? 'Due' : 'Done'))}</span></div><ul>${entries.map(({ dose, medication }) => `<li><button class="dose-chip ${doseClass[dose.status]}" data-dose="${h(dose.id)}" data-dose-med="${h(medication.id)}" data-dose-patient="${h(patientId)}" aria-label="${h(t('{medicine} {time}: {status}', { medicine: recordText(medication.name), time: time(doseDisplayTime(dose)), status: t(dose.status) }))}">${h(t(dose.status))}${dose.status === 'Given' && dose.record?.time ? ' ' + time(dose.record.time) : ''}</button><span><strong>${r(medication.name)} ${r(dose.prescribedDose || medication.dose)}</strong> · ${r(medication.route)}${medicationChart.nurseNote(medication)}</span></li>`).join('')}</ul>${batch.length ? `<button class="primary-button" data-give-slot="${h(at)}" data-dose-patient="${h(patientId)}">${h(t('Give all ({count})', { count: batch.length }))}</button>` : ''}</div>`;
    };
    const lastGiven = doses => doses.at(-1) ? ' · ' + t('last {time}', { time: time(doses.at(-1).effectiveAt) }) : '';
    return `<section class="panel task-patient"><div class="panel-header"><div><h2><button class="source-link" data-patient="${h(patientId)}">${h(item.patient.name)}</button> ${limitsBadge(item.patient)}</h2><p>${h(locationText(item.patient))} · ${h(t('Allergies'))}: ${realAllergies(item.patient).map(r).join(', ') || h(t(emptyAllergyLabel(item.patient)))}</p></div><div class="row">${latest ? newsBadge(latest.values, item.patient, latest.time) : ''}${model.overdueObservations(item) ? `<span class="badge red">${h(t('Observations overdue'))}</span>` : ''}${medicationChart.missedDosesButton(item)}${overdue ? `<span class="badge amber">${h(t('{count} overdue', { count: overdue }))}</span>` : ''}<span class="badge neutral">${h(t('{count} open', { count: openCount }))}</span></div></div><h3 class="task-heading">${h(t('Medications'))}</h3>${rounds.map(round).join('') || `<p class="empty">${h(t('No planned doses today.'))}</p>`}${prn.length ? `<div class="task-prn"><span>${h(t('As needed'))}</span>${prn.map(({ medication, doses }) => `<button class="dose-chip record" data-prn-med="${h(medication.id)}" data-dose-patient="${h(patientId)}">+&nbsp;${r(medication.name)} ${r(medication.dose)}${h(lastGiven(doses))}</button>`).join('')}</div>` : ''}${infusionSection}${medicationChart.nurseBloodSection(item)}${observationSection}${specimenSection}${nurseServiceSection(patientId)}${nursingTaskSection(item)}</section>`;
  });
  return `<div class="stack">${sections.join('') || `<section class="panel"><p class="empty">${h(t('No inpatients in this list.'))}</p></section>`}</div>`;
}
// Points per early warning parameter, shown next to each recorded value.
const points = (values, key, patient, at) => { const value = model.earlyWarningScore(values, patient, at)?.parts[key]; return value ? ` <span class="vital-flag">(+${value})</span>` : ''; };
const newsSummary = (values, patient, form = false, at) => {
  const news = model.earlyWarningScore(values, patient, at), child = !model.newsApplies(patient, at);
  const neonatal = child && model.isNewborn(patient) ? `<p class="small muted">${h(t('Teaching score only. Bedside PEWS was not validated for neonatal intensive care.'))}</p>` : '';
  return neonatal + (news ? `<div class="news-summary"><span class="badge ${newsClass(news)}">${news.name} ${news.score}</span><div><strong>${h(t(news.risk))}</strong><br><span class="small">${h(t(news.response))}</span>${news.name === 'NEWS2' && model.news2Scale2(patient) ? `<br><span class="small">${h(t('SpO₂ scored on NEWS2 scale 2: the SpO₂ target is {target} %.', { target: patient.observationTargets.spo2.map(decimalText).join('–') }))}</span>` : ''}</div></div>` : `<p class="small ${form ? 'feedback warning' : 'muted'}">${h(t(child ? 'Bedside PEWS is not calculated. Missing: {list}.' : 'NEWS2 is not calculated. Missing: {list}.', { list: newsMissing(values, child).map(label => t(label)).join(', ') }))}</p>`);
};
const newsMissing = (values, child) => [['respiratoryRate', 'Respiratory rate'], ['spo2', 'Oxygen saturation'], ['oxygen', 'Air or oxygen'], ['systolic', 'Systolic blood pressure'], ['heartRate', 'Heart rate'],
  ...(child ? [['capillaryRefill', 'Capillary refill (s)'], ['respiratoryEffort', 'Respiratory effort'], ...(values.oxygen && !values.fio2 ? [['oxygenFlow', 'Oxygen flow or FiO₂']] : [])]
    : [['consciousness', 'Consciousness'], ['temperature', 'Temperature']])].filter(([key]) => values[key] === undefined || values[key] === '').map(([, label]) => label);
const editableVitalSigns = () => vitalSignsFor().filter(sign => sign.id !== 'weight' || fieldAccessLevel(state.currentUser, 'weightKg') === 'write');
const vitalsFormValues = () => {
  const oxygen = dialog.querySelector('#vital-oxygen').value, consciousness = dialog.querySelector('#vital-consciousness').value, rhythm = dialog.querySelector('#vital-rhythm').value, bpSource = dialog.querySelector('#vital-bp-source').value;
  const device = dialog.querySelector('#vital-oxygen-device').value, flow = dialog.querySelector('#vital-oxygen-flow').value.trim();
  // A chosen device answers the NEWS2 air/oxygen question when it is left open.
  return { ...Object.fromEntries(editableVitalSigns().map(sign => [sign.id, dialog.querySelector('#vital-' + sign.id)?.value ?? '']).filter(([, value]) => value.trim() !== '').map(([id, value]) => [id, decimal(value)])),
    ...(oxygen ? { oxygen: oxygen === 'oxygen' } : device ? { oxygen: device !== 'none' } : {}), ...(device ? { oxygenDevice: device } : {}), ...(flow ? { oxygenFlow: decimal(flow) } : {}), ...(consciousness ? { consciousness } : {}), ...(rhythm ? { rhythm } : {}), ...(bpSource ? { bpSource } : {}),
    ...Object.fromEntries(['capillaryRefill', 'fio2'].flatMap(key => {
      const input = dialog.querySelector('#vital-' + key)?.value.trim();
      return input ? [[key, decimal(input)]] : [];
    })),
    ...(dialog.querySelector('#vital-respiratoryEffort')?.value ? { respiratoryEffort: dialog.querySelector('#vital-respiratoryEffort').value } : {}),
    ...(dialog.querySelector('#vital-reflexes')?.value ? { reflexes: dialog.querySelector('#vital-reflexes').value } : {}), ...(dialog.querySelector('#vital-clonusBeats')?.value.trim() ? { clonusBeats: decimal(dialog.querySelector('#vital-clonusBeats').value) } : {}),
    ...neuroValues() };
};
// The GCS and pupil fields of neuroFields (also in the fall event, nursing-view.js).
const neuroValues = () => Object.fromEntries(model.neuroKeys.flatMap(key => {
  const input = dialog.querySelector('#vital-' + key)?.value;
  return input ? [[key, key.startsWith('pupilReaction') ? input : Number(input)]] : [];
}));
// SIM16: GCS and pupils with the observations, open while neuro observations are planned or were charted before.
const neuroFields = open => `<details class="nu-details vitals-neuro" ${open ? 'open' : ''}><summary>${icon('chevronDown')}${h(t('GCS and pupils'))}</summary><div class="vitals-grid">${model.gcsComponents.map(([key, label, options]) => selectField('vital-' + key, label, [['', 'Choose'], ...options.map(([points, text]) => [points, `${points} · ${t(text)}`])])).join('')}${[['Right', 'Right pupil size (mm)', 'Right pupil reaction to light'], ['Left', 'Left pupil size (mm)', 'Left pupil reaction to light']].map(([side, size, reaction]) => selectField('vital-pupil' + side, size, [['', 'Choose'], ...[1, 2, 3, 4, 5, 6, 7, 8].map(mm => [mm, String(mm)])]) + selectField('vital-pupilReaction' + side, reaction, [['', 'Choose'], ...model.pupilReactionCodes])).join('')}</div></details>`;
function updateNewsPreview() { dialog.querySelector('#vitals-news').innerHTML = newsSummary(Object.fromEntries(Object.entries(vitalsFormValues()).filter(([, value]) => !Number.isNaN(value))), recordsById.get(dialog.querySelector('#vitals-form').dataset.patient)?.patient, true); }
function pewsReadings(set, patient) {
  const values = set.values;
  return [['capillaryRefill', 'Capillary refill (s)'], ['respiratoryEffort', 'Respiratory effort'], ['fio2', 'FiO₂ (%)']].filter(([key]) => values[key] !== undefined)
    .map(([key, label]) => `<dt>${h(t(label))}</dt><dd>${h(key === 'respiratoryEffort' ? t(model.respiratoryEfforts.find(([id]) => id === values[key])?.[1] || values[key]) : num(values[key]))}${points(values, key, patient, set.time)}</dd>`).join('');
}
function showVitals(at, { patientId = state.patientId, setId, entryTime = model.getDemoNow(), unscheduled = false, encounterId, round: inRound = false } = {}) {
  const patientRecord = recordsById.get(patientId);
  if (state.role !== 'clinician' || !patientRecord || patientRecord.restricted) return;
  const visitId = encounterId ?? (patientHeaderShown() ? state.encounterId : activeEncounter(patientRecord, 'Inpatient')?.id ?? activeEncounter(patientRecord)?.id);
  const source = encounterObservationRecord(patientRecord, visitId);
  const round = setId || at === 'now' ? null : model.observationRounds(source, model.tallinnDate(at)).find(item => item.at === at);
  if (at !== 'now' && !round && !setId) return;
  const set = setId ? patientRecord.vitals.find(item => item.id === setId && item.status !== 'Entered in error') : round?.set;
  if (setId && !set) return;
  if (set) {
    const next = new Date(Date.parse(set.time) + 300000).toISOString(), nextAllowed = Date.parse(next) <= nowMs() && Date.parse(next) >= nowMs() - 12 * 3600000;
    openDialog(t('Observations · {time}', { time: time(set.time) }), `${patientIdentity(patientRecord.patient)}${newsSummary(set.values, patientRecord.patient, false, set.time)}<dl class="source-details"><dt>${h(t('Taken'))}</dt><dd>${stamp(set.time)} · ${h(set.by)}</dd><dt>${h(t('Source'))}</dt><dd>${r(set.source || 'Nursing observation round')}</dd>${model.ageVitalSigns(vitalSignsFor(), patientRecord.patient).filter(sign => set.values[sign.id] !== undefined).map(sign => `<dt>${h(t(sign.label))}</dt><dd class="${sign.normal && (set.values[sign.id] < sign.normal[0] || set.values[sign.id] > sign.normal[1]) ? 'vital-flag' : ''}">${h(num(set.values[sign.id]))} ${h(sign.unit)}${points(set.values, sign.id, patientRecord.patient, set.time)}</dd>`).join('')}${set.values.oxygen !== undefined ? `<dt>${h(t('Air or oxygen'))}</dt><dd>${h(t(set.values.oxygen ? 'Supplemental oxygen' : 'Air'))}${points(set.values, 'oxygen', patientRecord.patient, set.time)}</dd>` : ''}${set.values.oxygenDevice ? `<dt>${h(t('Oxygen therapy'))}</dt><dd>${h(model.oxygenText(set.values))}</dd>` : ''}${set.values.consciousness ? `<dt>${h(t('Consciousness'))}</dt><dd>${h(t(model.consciousnessLevels.find(([code]) => code === set.values.consciousness)[1]))}${points(set.values, 'consciousness', patientRecord.patient, set.time)}</dd>` : ''}${pewsReadings(set, patientRecord.patient)}${set.values.clonusBeats !== undefined ? `<dt>${h(t('Clonus (beats)'))}</dt><dd class="${set.values.clonusBeats ? 'vital-flag' : ''}">${h(num(set.values.clonusBeats))}</dd>` : ''}${[['rhythm', 'Heart rhythm', model.heartRhythms], ['bpSource', 'Blood pressure measured by', model.bpSources], ['reflexes', 'Patellar reflexes', model.reflexGrades]].filter(([key]) => set.values[key]).map(([key, label, list]) => `<dt>${h(t(label))}</dt><dd>${h(t(list.find(([code]) => code === set.values[key])?.[1] || set.values[key]))}</dd>`).join('')}${set.values.gcsEye !== undefined ? `<dt>GCS</dt><dd>${model.gcsTotal(set.values)} (E${set.values.gcsEye} V${set.values.gcsVerbal} M${set.values.gcsMotor})</dd>` : ''}${['Right', 'Left'].filter(side => set.values['pupil' + side] !== undefined || set.values['pupilReaction' + side]).map(side => `<dt>${h(t(side === 'Right' ? 'Right pupil' : 'Left pupil'))}</dt><dd>${[set.values['pupil' + side] !== undefined && `${set.values['pupil' + side]} mm`, set.values['pupilReaction' + side] && t(model.pupilReactionCodes.find(([code]) => code === set.values['pupilReaction' + side])[1])].filter(Boolean).map(h).join(' · ')}</dd>`).join('')}</dl>`, `${set.id.startsWith('OBS-') ? `<button class="secondary-button" data-history="${h(set.id)}" data-history-type="vitals" data-history-patient="${h(patientId)}">${h(t('Revision history'))}</button>` : ''}${canAdminister(state.currentUser) && patientRecord.encounters.some(item => item.status === 'Active') ? `<button class="secondary-button" data-nu-oncall="${h(set.id)}" data-nu-patient="${h(patientId)}">${h(t('Notify doctor'))}</button>` : ''}${allows(state.currentUser, 'recordVitals') && nextAllowed ? `<button class="primary-button" data-vitals-at="${h(next)}" data-vitals-patient="${h(patientId)}" data-vitals-encounter="${h(set.encounterId === undefined ? 'current' : set.encounterId)}">${h(t('Next reading (+5 min)'))}</button>` : ''}`, 'Nursing observations');
    return;
  }
  if (!allows(state.currentUser, 'recordVitals')) return;
  // The current round (its window opens an hour before it is due) is offered while open; earlier missed rounds are not.
  if (!patientRecord.encounters.some(item => item.id === visitId && ['Active', 'Scheduled'].includes(item.status))) { feedback('Choose an active or scheduled encounter of this patient.', true); render(); return; }
  const current = round || unscheduled ? null : model.observationRounds(source, model.tallinnDate(model.getDemoNow())).filter(item => Date.parse(item.at) - 3600000 <= Date.parse(model.getDemoNow())).at(-1);
  const roundChoice = current && !current.set ? selectField('vitals-round', 'Observation round', [[current.at, t('Planned round {time}', { time: time(current.at) })], ['', 'Unscheduled observations']]) : '';
  const { lastSet, oxygenDevice, oxygenFlow, bpSource } = model.observationPrefill(source, visitId, entryTime);
  const last = lastSet?.values || {};
  const field = sign => `<label class="field">${h(t(sign.label))}${sign.id === 'pain' ? '' : ` (${h(sign.unit)})`}<input type="text" id="vital-${sign.id}" aria-label="${h(t(sign.label))}" inputmode="decimal" autocomplete="off"${last[sign.id] !== undefined ? ` placeholder="${h(num(last[sign.id]))}"` : ''}/></label>`;
  const childFields = model.newsApplies(patientRecord.patient, entryTime) ? '' : field({ id: 'capillaryRefill', label: 'Capillary refill', unit: 's' })
    + selectField('vital-respiratoryEffort', 'Respiratory effort', [['', 'Choose'], ...model.respiratoryEfforts])
    + field({ id: 'fio2', label: 'FiO₂', unit: '%' });
  // Spoken observations fill the fields below them; the nurse checks them before saving.
  const dictate = dictationButton('vital-spoken');
  const spokenField = dictate ? `<div class="vitals-voice"><label class="field">${h(t('Spoken observations'))}<input id="vital-spoken" data-dictation-own-voice autocomplete="off" placeholder="${h(t('e.g. BP 128/76, pulse 88, sats 95 on air, temp 37.2'))}"/></label>${dictate}<p class="small muted" id="vital-spoken-result" role="status"></p></div>` : '';
  const due = inRound ? roundPatients() : [], next = inRound && nextAfter(due, patientRecord);
  // The wristband field sits outside the form: a scanner's Enter must not save the set, and a scan is not an unsaved entry.
  const roundBar = inRound ? `<div class="vitals-round-bar"><p class="small"><strong>${h(t('Observation round · {count} due', { count: due.length }))}</strong>${next ? ` · ${h(t('Next: {patient}', { patient: [placeOf(next), next.patient.name].filter(Boolean).join(' ') }))}` : ''}</p>${scanField('vitals-wristband', 'Wristband (scan or type)', { attributes: 'type="search"' })}<p class="small" id="vitals-wristband-result" role="status"></p></div>` : '';
  openDialog(round ? t('Observations · {time}', { time: time(round.at) }) : t('Record observations'), `${roundBar}<form id="vitals-form" class="note-form" data-patient="${h(patientId)}" data-patient-id="${h(patientId)}" data-encounter="${h(visitId)}" data-round="${h(round?.at || '')}"${inRound ? ' data-obs-round' : ''}>${patientIdentity(patientRecord.patient)}${timeField('vitals-time', 'Time taken', entryTime)}${roundChoice}${spokenField}${lastSet ? `<p class="small muted">${h(t('Grey values are the previous set ({time}) for comparison; they are not saved.', { time: stamp(lastSet.time) }))}</p>` : ''}<div class="vitals-grid">${editableVitalSigns().map(field).join('')}${selectField('vital-oxygen', 'Air or oxygen', [['', 'Choose'], ['air', 'Air'], ['oxygen', 'Supplemental oxygen']])}${selectField('vital-oxygen-device', 'Oxygen device', [['', 'Choose'], ...model.oxygenDevices])}<label class="field">${h(t('Oxygen flow'))} (L/min)<input type="text" id="vital-oxygen-flow" aria-label="${h(t('Oxygen flow'))}" inputmode="decimal" autocomplete="off"/></label>${childFields}${selectField('vital-consciousness', 'Consciousness', [['', 'Choose'], ...model.consciousnessLevels])}${selectField('vital-rhythm', 'Heart rhythm', [['', 'Choose'], ...model.heartRhythms])}${selectField('vital-bp-source', 'Blood pressure measured by', [['', 'Choose'], ...model.bpSources])}${reflexMonitoring(patientRecord) ? `${selectField('vital-reflexes', 'Patellar reflexes', [['', 'Choose'], ...model.reflexGrades])}<label class="field">${h(t('Clonus (beats)'))}<input type="text" id="vital-clonusBeats" aria-label="${h(t('Clonus (beats)'))}" inputmode="numeric" autocomplete="off" placeholder="${h(t('0 = none'))}"/></label>` : ''}</div>${neuroFields(neuroMonitoring(patientRecord, state.nursing?.entries) || (patientRecord.vitals || []).some(item => item.status !== 'Entered in error' && item.values?.gcsEye !== undefined))}<div id="vitals-news"></div>${errorBox('vitals-error')}</form>`, footer('vitals-form', next ? 'Save and next' : 'Save observations', inRound ? `<button type="button" class="secondary-button" data-round-skip="${h(patientId)}">${h(t('Skip'))}</button>` : ''), 'Nursing observations');
  if (bpSource) dialog.querySelector('#vital-bp-source').value = bpSource;
  if (oxygenDevice) dialog.querySelector('#vital-oxygen-device').value = oxygenDevice;
  if (oxygenFlow != null) dialog.querySelector('#vital-oxygen-flow').value = decimalText(oxygenFlow);
  updateNewsPreview();
}
const selectField = (id, label, options) => `<label class="field">${h(t(label))}<span class="select-wrap"><select id="${id}" aria-label="${h(t(label))}">${options.map(([value, text]) => `<option value="${h(value)}">${h(t(text))}</option>`).join('')}</select></span></label>`;
// Each spoken value goes to its field once: a correction typed since stays unless that sign is spoken again with a new value.
const spokenBefore = new WeakMap();
const spokenTargets = { oxygen: '#vital-oxygen', oxygenDevice: '#vital-oxygen-device', oxygenFlow: '#vital-oxygen-flow', consciousness: '#vital-consciousness' };
function fillSpokenVitals(input) {
  const values = parseSpokenVitals(input.value), before = spokenBefore.get(input) || {};
  spokenBefore.set(input, values);
  const filled = new Set();
  // Named in the form's order: the vital signs, then oxygen and consciousness.
  const order = key => (index => index < 0 ? 99 : index)(model.vitalSigns.findIndex(sign => sign.id === key));
  for (const [key, value] of Object.entries(values).toSorted(([a], [b]) => order(a) - order(b))) {
    const target = dialog.querySelector(spokenTargets[key] || '#vital-' + key);
    if (!target || before[key] === value || (target.tagName === 'SELECT' && ![...target.options].some(option => option.value === value))) continue;
    target.value = typeof value === 'number' ? decimalText(value) : value;
    target.classList.add('spoken-value');
    filled.add(key in spokenTargets ? (key === 'consciousness' ? 'ACVPU' : 'O₂') : t(model.vitalSigns.find(sign => sign.id === key)?.short || key));
  }
  // Filled values are unsaved entries like typed ones.
  if (filled.size && currentDialog) { currentDialog.changed = true; delete currentDialog.discardWarned; }
  const result = dialog.querySelector('#vital-spoken-result');
  if (filled.size) result.textContent = t('Filled from speech: {list}. Check them before saving.', { list: [...filled].join(', ') });
  else if (!Object.keys(values).length && input.value.trim()) result.textContent = t('No observations recognised. Say the name before each value, e.g. pulse 88.');
}
function saveVitals() {
  const form = dialog.querySelector('#vitals-form'), notice = dialog.querySelector('#vitals-error');
  try {
    const patientRecord = recordsById.get(form.dataset.patient);
    if (!patientRecord || patientRecord.restricted) throw new Error('The work item was not found.');
    const body = { patientId: form.dataset.patient, encounterId: form.dataset.encounter, round: form.dataset.round || form.querySelector('#vitals-round')?.value || null, time: readInputTime('#vitals-time'), values: vitalsFormValues() };
    model.draftVitals(encounterObservationRecord(patientRecord, body.encounterId), body, editableVitalSigns());
    const inRound = form.hasAttribute('data-obs-round');
    saveChange('vitals', body, t('Observations recorded.'), { errorId: 'vitals-error', afterSave: () => {
      offerEscalation(body.patientId, body.time);
      // A raised score opens Notify doctor first; the round continues from Tasks afterwards.
      if (inRound && !dialog.open) continueRound(recordsById.get(body.patientId));
    } });
  } catch (error) { notice.textContent = t(error.message); notice.hidden = false; }
}

// Observation round: the task list's patients with observations due, in bed order, one form after another.
let observationRound = null; // { skipped: Set of patient ids } while a round is open
const placeOf = ({ patient: { location } }) => location.bed ? t('Bed {number}', { number: location.bed }) : location.bay ? recordText(bayLabel(location.bay)) : '';
const bedOrder = ({ patient: { location } }) => String(location.bed ?? location.bay ?? '');
const byBed = (a, b) => String(a.patient.location.ward || '').localeCompare(String(b.patient.location.ward || '')) || bedOrder(a).localeCompare(bedOrder(b), undefined, { numeric: true });
const visitOf = item => activeEncounter(item, 'Inpatient')?.id ?? activeEncounter(item)?.id;
// Due now (the current round's window opens an hour before it) or overdue, and not skipped in this round.
function roundPatients() {
  const now = model.getDemoNow(), today = model.tallinnDate(now);
  return taskPatients().filter(item => {
    if (item.restricted || observationRound?.skipped.has(item.patient.id)) return false;
    const source = encounterObservationRecord(item, visitOf(item));
    const current = model.observationRounds(source, today).filter(round => Date.parse(round.at) - 3600000 <= Date.parse(now)).at(-1);
    return Boolean((current && !current.set && !current.notDone) || model.overdueObservations(source));
  }).toSorted(byBed);
}
// The next bed along from the patient just seen, wrapping round to the first one still due.
const nextAfter = (due, item) => due.find(other => other.patient.id !== item?.patient.id && (!item || byBed(other, item) > 0)) || due.find(other => other.patient.id !== item?.patient.id);
function observationRoundButton() {
  const count = allows(state.currentUser, 'recordVitals') ? roundPatients().length : 0;
  return count ? `<button type="button" class="secondary-button" data-observation-round>${h(t(observationRound ? 'Continue observation round ({count})' : 'Observation round ({count})', { count }))}</button>` : '';
}
function continueRound(after) {
  const next = nextAfter(roundPatients(), after);
  if (next) { showVitals('now', { patientId: next.patient.id, encounterId: visitOf(next), round: true }); return; }
  const skipped = observationRound?.skipped.size || 0;
  endRound();
  feedback(skipped ? t('Observation round complete. {count} skipped.', { count: skipped }) : t('Observation round complete.'));
  render();
}
function endRound() { observationRound = null; stopBedTags(); }
// Skipping, scanning another wristband or tapping another bed moves on; entered values get the shared discard warning first.
function switchRoundPatient(open) {
  if (dialog.open && warnUnsaved()) return;
  closeDialog();
  open();
}
function scanRoundWristband(input) {
  const code = input.value.trim(), result = dialog.querySelector('#vitals-wristband-result'), patient = recordsById.get(dialog.querySelector('#vitals-form')?.dataset.patient)?.patient;
  if (!code || !patient) return;
  if (wristbandMatches(patient, code)) { result.className = 'small'; result.textContent = t('Identity confirmed: {patient}', { patient: patient.name }); return; }
  const other = taskPatients().find(item => !item.restricted && wristbandMatches(item.patient, code));
  if (other) return switchRoundPatient(() => showVitals('now', { patientId: other.patient.id, encounterId: visitOf(other), round: true }));
  result.className = 'small dialog-error';
  result.textContent = t('This wristband does not match {patient}.', { patient: patient.name });
}

// Bed tags: Android Chrome reads them while a round is open; elsewhere the phone opens the tag's link, which arrives in openLink.
let bedTagScan = null;
async function listenForBedTags() {
  if (bedTagScan || !('NDEFReader' in window)) return;
  const scan = bedTagScan = new AbortController();
  try {
    const reader = new NDEFReader();
    reader.onreading = ({ message }) => {
      const tag = message.records.filter(item => item.recordType === 'url').map(item => bedTagOf(new TextDecoder().decode(item.data), location.href)).find(Boolean);
      if (tag) openBedTag(tag.ward, tag.bed);
    };
    await reader.scan({ signal: scan.signal });
  } catch { if (bedTagScan === scan) bedTagScan = null; } // Without NFC permission the round goes on with the buttons and wristband scans.
}
function stopBedTags() { bedTagScan?.abort(); bedTagScan = null; }
function openBedTag(wardId, number) {
  if (!state.currentUser || state.role !== 'clinician') return;
  const ward = wardById(wardId), bed = ward && getWardBeds(wardId, records, state.bedStatuses).find(item => item.number === number);
  if (!bed) { feedback(t('This bed tag does not match a bed in the ward plan. Write the tag again.'), true); render(); return; }
  const item = bed.patient && recordsById.get(bed.patient.id);
  if (!item) { feedback(t('No patient on your list is in {bed}.', { bed: `${recordText(ward.label)} · ${t('Bed {number}', { number })}` }), true); render(); return; }
  // A nurse taps a bed to chart its patient's observations; anyone else opens the chart.
  if (!item.restricted && allows(state.currentUser, 'recordVitals') && (observationRound || workingRoleFor(state.currentUser) === 'nurse')) {
    switchRoundPatient(() => showVitals('now', { patientId: item.patient.id, encounterId: visitOf(item), round: Boolean(observationRound) }));
  } else openChart(item.patient.id);
}
// A bed's tag links to #ward=…&bed=…, a ward's short link (/emo on the server) to #ward=…; other links name a chart (#patient=…).
function openLink() {
  const params = new URLSearchParams(location.hash.slice(1));
  if (!params.has('ward')) return openFromLocation();
  history.replaceState(null, '', location.pathname + location.search);
  openWardLink(params);
}
function openWardLink(params) {
  const wardId = params.get('ward');
  if (params.has('bed')) return openBedTag(wardId, params.get('bed'));
  if (!wardById(wardId) || state.role !== 'clinician' || !navigationFor(state.currentUser, state.role).some(link => link.id === 'ward')) return;
  selectWard(wardId);
  setCareView('ward');
  render();
}
function showCollect(id) {
  const work = specimenTasks(record()).find(item => item.id === id);
  if (!work || state.role !== 'clinician') return;
  const collected = work.status === 'Collected';
  // A bedside test: scan or type the wristband, then enter the measured value; it is released as a point-of-care result.
  if (isPointOfCare(work, state)) {
    openDialog(work.label, `${patientIdentity()}<p class="small muted">${h(t('Planned measurement'))} ${stamp(work.time)} · ${r(work.specimen)}</p><form id="poc-form" class="note-form"><div class="field-grid">${scanField('poc-wristband', 'Wristband (scan or type)', { attributes: 'required' })}${workItemTestIds(work, state).map((id, index, all) => `<label class="field">${r(model.tests[id].shortLabel)}${model.tests[id].unit ? ` (${h(model.tests[id].unit)})` : ''}<input data-poc-test="${h(id)}" ${decimalInput} ${all.length === 1 ? 'id="poc-value" required' : ''}/></label>`).join('')}</div>${errorBox('collect-error')}</form>`, `${cancel()}<button class="primary-button" data-poc-record="${h(work.id)}">${h(t('Record result'))}</button>`, 'Bedside test');
    return;
  }
  // Wave 8: a nurse labelled today's cultures to a month-old uncollected order; an order long past its time is flagged before collection.
  const stale = !collected && Date.parse(model.getDemoNow()) - Date.parse(work.time) > 86400000;
  openDialog(work.label, `${patientIdentity()}<p class="small muted">${h(t('Planned collection'))} ${stamp(work.time)} · ${r(work.specimen)}${work.orderId ? ` · ${h(t('Order number'))} <strong data-collection-order>${h(work.orderId)}</strong>` : ''}</p>${stale ? `<p class="dialog-error" role="alert">${h(t('This order was due more than a day ago. Check that it is still wanted and is the order for this sample; a new order may exist.'))}</p>` : ''}<div class="draft-components">${work.tests.map(test => `<span>${r(test)}</span>`).join('')}</div><p class="small">${h(t(collected ? 'Collected. The laboratory records receipt and processing.' : 'Check the patient identity and label the sample at the bedside before marking it collected.'))}</p>${collected ? `<label class="field">${h(t('Reason for undoing the collection (e.g. recorded on the wrong order)'))}<input id="uncollect-reason" maxlength="500" autocomplete="off"/></label>` : scanField('collect-wristband', 'Wristband scan (optional)', { placeholder: 'Scan, or type the record number or personal code' }) + timeField('collect-at', 'Collected at', model.getDemoNow()) + `<p class="small muted">${h(t('Allowed: not in the future and up to 24 hours back.'))}</p>`}${collected || !work.tests.some(test => /culture|Gram|difficile/i.test(test)) ? '' : `<label class="field">${h(t('Collection site (e.g. left antecubital vein, CVC lumen)'))}<input id="collect-site" maxlength="120" autocomplete="off" ${/\d sets/.test(work.specimen || '') ? `placeholder="${h(t('One site per set, e.g. set 1 left arm, set 2 right arm'))}"` : ''}/></label>`}${errorBox('collect-error')}`, `<button class="secondary-button" data-history="${h(work.id)}" data-history-type="workflow">${h(t('Revision history'))}</button>${work.orderId ? `<button class="secondary-button" data-label-print="specimen|${h(work.orderId)}|${h(work.patientId)}">${h(t('Preview specimen label'))}</button>` : ''}${collected ? `<button class="secondary-button" data-undo-collect="${h(work.id)}">${h(t('Undo collection'))}</button>` : `<button class="primary-button" data-confirm-collect="${h(work.id)}">${h(t('Mark collected'))}</button>`}`, 'Specimen collection');
}
function showGiveAll(at) {
  const now = Date.parse(model.getDemoNow());
  const encounterId = ['tasks', 'worklist'].includes(state.careView) ? activeEncounter(record(), 'Inpatient')?.id ?? 'current' : state.encounterId;
  const entries = model.doseSchedule({ ...record(), medications: encounterRows(record().medications, encounterId) }, model.tallinnDate(model.getDemoNow()), 1).flatMap(({ medication, doses }) => doses.filter(dose => dose.effectiveAt === at && roundDose({ medication, dose })).map(dose => ({ dose, medication })));
  if (!entries.length || state.role !== 'clinician') return;
  openDialog(t('Medication round · {time}', { time: time(at) }), `<form id="give-form" class="note-form">${patientIdentity()}<p class="small"><strong>${h(t("Recorded allergies:"))}</strong> ${medicationChart.allergyText(person())}</p><fieldset class="give-list"><legend>${h(t('Doses to give'))}</legend>${entries.map(({ dose, medication }) => `<div class="check-row"><input type="checkbox" id="give-${h(dose.id)}" name="give-dose" value="${h(dose.id)}" data-dose-med="${h(medication.id)}" checked/><label for="give-${h(dose.id)}"><strong>${r(medication.name)} ${r(dose.prescribedDose || medication.dose)}</strong> · ${r(medication.route)}${medicationChart.nurseNote(medication)}${medication.form ? ' · ' + r(medication.form) : ''}</label><input type="text" class="give-row-time" inputmode="numeric" maxlength="5" value="${localInputTime(Math.min(Date.parse(at), now)).slice(11)}" aria-label="${h(t('Time given'))}: ${h(recordText(medication.name))}" autocomplete="off"/></div>${scanField('round-scan-' + dose.id, 'Package barcode', { detail: medication.name, attributes: `data-round-scan="${h(medication.id)}"` })}`).join('')}</fieldset>${medicationChart.administrationFields()}${timeField('give-time', 'Time given', Math.min(Date.parse(at), now))}<label class="field" id="give-late-field"${Date.parse(at) < now - 12 * 3600000 ? '' : ' hidden'}>${h(t('Reason for the late entry'))}<input id="give-late-reason" maxlength="200"/></label><details id="give-skip"><summary class="text-button">${h(t('Not given (e.g. nil by mouth)'))}</summary>${medicationChart.doseReasons()}<label class="field">${h(t('Reason details'))}<input id="give-reason" maxlength="200"/></label></details>${errorBox('give-error')}</form>`, footer('give-form', 'Record as given', `<button type="button" class="secondary-button" data-give-skip>${h(t('Record as not given'))}</button>`), 'Medication administration');
  dialog.querySelector('#give-form').addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.classList.contains('give-row-time')) {
      event.preventDefault();
      syncGiveTimes(event.target, true);
    }
  });
}
// SIM14 1M11: each dose of a round has its own time (HH:MM on the round's day). It follows the round time until the nurse
// changes it, so a dose given at another time needs no separate entry.
function giveRowTimes(checked) {
  const shared = readInputTime('#give-time');
  if (!shared) throw new Error('Choose a valid time.');
  return checked.map(input => {
    const clock = parseTimeInput(input.closest('.check-row').querySelector('.give-row-time').value);
    if (clock === null) throw new Error(t('Enter a valid time as HH:MM (24-hour clock).'));
    return clock && clock !== localInputTime(shared).slice(11) ? model.tallinnTimeToISO(`${localInputTime(shared).slice(0, 11)}${clock}`) : shared;
  });
}
function syncGiveTimes(target, finished = false) {
  const rows = [...dialog.querySelectorAll('#give-form .give-row-time')];
  if (target.classList.contains('give-row-time')) {
    target.dataset.edited = 'true';
    // Numeric phone keyboards may lack a colon.
    if (finished || /^\d{4}$/.test(target.value)) target.value = parseTimeInput(target.value) ?? target.value;
  }
  // An hour or HMM may still be the start of HHMM. Wait for confirmation before copying it.
  if (!finished && target.matches('#give-time, .give-row-time') && /(?:^|[ ,T])\d{1,3}$/.test(target.value.trim())) return;
  const clock = target.id === 'give-time' && parseDateTimeInput(target.value)?.slice(-5);
  if (clock) for (const row of rows) if (!row.dataset.edited) row.value = clock;
  // The reason field shows once a selected dose is more than 12 hours back (a late entry).
  try { dialog.querySelector('#give-late-field').hidden = !giveRowTimes([...dialog.querySelectorAll('input[name="give-dose"]:checked')]).some(at => Date.parse(at) < Date.parse(model.getDemoNow()) - 12 * 3600000); } catch { /* finished typing later */ }
}
function saveGiveAll(skip = false) {
  const notice = dialog.querySelector('#give-error'), checked = [...dialog.querySelectorAll('input[name="give-dose"]:checked')];
  try {
    if (!checked.length) throw new Error('Select at least one dose.');
    // SIM13 4N3: the selected doses of a round are skipped together with one reason (nil by mouth before a procedure).
    if (skip) {
      const reasonCode = dialog.querySelector('#dose-reason-code').value, reason = dialog.querySelector('#give-reason').value.trim() || (reasonCode && reasonCode !== 'Other' ? reasonCode : '');
      if (!reason) { dialog.querySelector('#give-skip').open = true; throw new Error('Give a reason for skipping this dose.'); }
      const body = { patientId: state.patientId, action: 'skipped', reason, ...(reasonCode ? { reasonCode } : {}), items: checked.map(input => ({ medicationId: input.dataset.doseMed, doseId: input.value })) };
      return saveChange('doses/batch', body, t('{count} doses recorded as not given.', { count: body.items.length }), { errorId: 'give-error' });
    }
    const shared = readInputTime('#give-time'), reason = dialog.querySelector('#give-late-reason').value.trim(), times = giveRowTimes(checked);
    const body = { patientId: state.patientId, action: 'given', time: shared, ...(reason ? { reason } : {}), items: checked.map((input, index) => ({ medicationId: input.dataset.doseMed, doseId: input.value, ...(times[index] !== shared ? { time: times[index] } : {}), barcode: [...dialog.querySelectorAll('[data-round-scan]')].find(field => field.dataset.roundScan === input.dataset.doseMed)?.value || '' })), ...medicationChart.administrationValues() };
    let current = record();
    for (const item of body.items) { const saved = model.updateDose(current, { ...item, action: 'given', time: item.time || body.time, reason: body.reason }); current = { ...current, doseRecords: [...(current.doseRecords || []), saved] }; }
    saveChange('doses/batch', body, t('{count} doses recorded as given.', { count: body.items.length }), { errorId: 'give-error' });
  } catch (error) { notice.textContent = t(error.message); notice.hidden = false; }
}
function stopMedication(id) {
  const reason = dialog.querySelector('#rx-stop-reason')?.value.trim();
  if (!reason) { const notice = dialog.querySelector('#rx-stop-error'); notice.textContent = t('Enter a reason for stopping this prescription.'); notice.hidden = false; return; }
  const item = record().medications.find(entry => entry.id === id), running = item?.infusion && model.infusionState(record(), item).running;
  // SIM14 5N10: the doctor who stopped the pump records it with the order, so the infusion does not read "running".
  let pumpStoppedAt = null;
  try { pumpStoppedAt = running && dialog.querySelector('#rx-pump-stopped')?.checked ? readInputTime('#rx-pump-time') || null : null; }
  catch (error) { const notice = dialog.querySelector('#rx-stop-error'); notice.textContent = error.message; notice.hidden = false; return; }
  saveChange('medications/' + encodeURIComponent(id) + '/stop', { reason, ...(pumpStoppedAt ? { pumpStoppedAt } : {}) }, running && !pumpStoppedAt ? 'Prescription stopped. The infusion still runs: the nurse has a task to stop it.' : 'Prescription stopped. It remains in the medication record.', { errorId: 'rx-stop-error' });
}
// Keep a compatible dose or use the new route's default and explain the change.
function rxKeepDose(drug, product, input) {
  // SIM17: the old route's untouched default (oral clindamycin 300 mg) is not the prescriber's choice; use the new route's default.
  const auto = input.dataset.auto !== undefined;
  if (!auto && model.doseAllowed(product, input.value)) return '';
  const before = input.value;
  input.value = doseInputText(prescriptionDefaults(drug, product, record()).dose);
  if (!input.value) return t('Enter a dose for this route.');
  // SIM14 1O7: on an infusion route the dose field is the bag; the hourly dose is entered below.
  return !before ? '' : product.infusion?.unit && product.infusion.unit !== 'mL/h' ? t('On this route {next} is the bag or syringe. Enter the dose per hour below.', { next: recordText(input.value) }) : auto ? '' : t('{dose} is not available for this route, so the dose changed to {next}.', { dose: before, next: input.value });
}
const rxSelect = (id, label, options, selected) => `<label class="field">${r(label)}<span class="select-wrap"><select id="${id}" aria-label="${r(label)}">${options.map(option => `<option value="${h(option)}" ${option === selected ? 'selected' : ''}>${r(option)}</option>`).join('')}</select></span></label>`;
// SIM14 1O13: a decimal dose is typed and shown with the reader's decimal mark ("0,4 mg"); the model accepts either.
const doseInputText = value => /^\d+\.\d+ \S+$/.test(value ?? '') ? recordText(value) : value ?? '';
// Dose and frequency come from the chosen route's product, e.g. IV paracetamol offers only 1 g.
// The home list has no administration times or infusions.
const rxHome = () => dialog.querySelector('#rx-form')?.dataset.home === 'true';
const rxVerbal = () => dialog.querySelector('#rx-form')?.dataset.verbal === 'true';
const rxFrequencies = (product, home) => product.frequencies.filter(item => !home || !(product.infusion && model.infusionFrequencies.includes(item)));
function rxFields(drug, route, selected = {}, home = rxHome()) {
  // SIM14 2N7: an infant starts on the newborn route (vitamin K intramuscularly).
  const product = drug.products.find(item => item.route === route) || (person().age < 1 && drug.products.find(item => item.newborn)) || drug.products[0];
  const defaults = prescriptionDefaults(drug, product, record(), { treatment: selected.dosingIntent === 'treatment' });
  const frequencies = rxFrequencies(product, home);
  const frequency = [selected.frequency, defaults.frequency].find(value => frequencies.includes(value)) || frequencies[0];
  const dose = selected.dose ?? defaults.dose;
  // Kept times belong to the kept frequency; a route without it (magnesium IV to a continuous infusion) has none.
  const times = home ? null : (frequency === selected.frequency && selected.times) || rxDefaultTimes(drug.id, product.route, frequency);
  const standardScale = drugInfo(drug.id, state.medication?.config)?.correctionScale;
  return `${drug.id === 'enoxaparin' ? medicationChart.enoxaparinOptions(selected.dosingIntent) : ''}<div class="field-grid">${rxSelect('rx-route', 'Route', drug.products.filter(item => rxFrequencies(item, home).length).map(item => item.route), product.route)}<label class="field"><span id="rx-dose-label">${h(rxDoseLabel(product, frequency))}</span><input id="rx-dose" required autocomplete="off" aria-label="${h(t('Dose'))}" value="${h(doseInputText(dose))}" ${selected.dose === undefined || selected.autoDose ? 'data-auto' : ''}/></label></div><div class="row wrap" role="group" aria-label="${h(t('Listed doses'))}">${product.doses.map(dose => `<button type="button" class="text-button" data-rx-dose="${h(dose)}">${r(dose)}</button>`).join('')}</div>${product.correctionScale && !home ? `<label class="field">${h(t('Correction scale (glucose from, mmol/L: IU), for the dose “By correction scale”'))}<input id="rx-scale" placeholder="8: 2; 12: 4; 16: 6; 20: 8" autocomplete="off" value="${h((selected.correctionScale || []).map(row => `${row.from}: ${row.units}`).join('; '))}"/></label>${standardScale ? `<button type="button" class="text-button" data-rx-scale="${h(standardScale)}">${h(t('Use the standard scale: {scale}', { scale: standardScale }))}</button>` : ''}` : ''}${product.spo2Targets && !home ? rxSelect('rx-spo2', 'SpO₂ target', product.spo2Targets, selected.spo2Target || product.spo2Targets.at(-1)) : ''}<div class="field-grid">${field('Frequency', medicationChart.frequencySelect('rx-frequency', frequencies, frequency, true))}${rxTimesField(times, frequency)}</div><div id="rx-infusion" class="note-form">${rxInfusionFields(product, frequency, selected.infusion)}</div>${!product.infusion && (model.acceptsMassDose(product) || product.perKg) && !person().weightKg && (product.perKg || product.maxDailyMgPerKg || person().age < 18) ? `<p class="small muted">${h(t('Record a weight to dose in mg/kg'))}</p>` : ''}${!product.infusion && (model.acceptsMassDose(product) || product.perKg) && person().weightKg ? `<div class="field-grid"><label class="field">${h(t(`Dose calculator (${model.perKgUnit(product)}/kg)`))}<input ${decimalInput} id="rx-mgkg" data-unit="${model.perKgUnit(product)}" data-weight="${model.perKgWeight(product, person().weightKg)}" value="${h(decimalText(selected.dosePerKg))}"/></label><button type="button" class="secondary-button" data-mc="weight-dose">${h(t('Apply weight dose'))}</button><output id="rx-mgkg-result" class="small" for="rx-mgkg"></output></div>${product.perKg ? `<div class="row wrap" role="group" aria-label="${h(t(`Listed doses (${model.perKgUnit(product)}/kg)`))}">${product.perKg.doses.map(mgkg => `<button type="button" class="text-button" data-mc="weight-dose-pick" data-mgkg="${mgkg}">${h(recordText(`${mgkg} ${model.perKgUnit(product)}`))}/kg</button>`).join('')}</div>` : ''}` : ''}`;
}
// Infusions (continuous or a single bag): a fluid's rate and any additives, or a titrated drug's starting dose, range and target.
function rxInfusionFields(product, frequency, infusion) {
  const spec = product.infusion;
  if (!spec || !model.infusionFrequencies.includes(frequency)) return '';
  const max = frequency === 'Single administration' ? spec.singleMax : spec.max;
  const numberField = (id, label, value, extra = '') => `<label class="field" ${extra}>${h(label)}<input ${decimalInput} id="rx-${id}" aria-label="${h(label)}" min="${spec.min}" max="${max}" value="${h(decimalText(value))}"/></label>`;
  if (spec.unit === 'mL/h') return `${frequency === 'Continuous' && product.frequencies.includes('Single administration') ? `<p class="small muted">${h(t('For one bag only, choose “Single administration” under Frequency.'))}</p>` : ''}<div class="field-grid">${spec.perKgDay && frequency === 'Continuous' ? `<label class="field">${h(t('Rate (mL/kg/day)'))}<input ${decimalInput} id="rx-mlkgday" aria-label="${h(t('Rate (mL/kg/day)'))}" min="${spec.perKgDay[0]}" max="${spec.perKgDay[1]}" value="${h(decimalText(infusion?.mlPerKgDay))}"/></label>` : ''}${numberField('rate', t('Rate (mL/h)'), infusion?.rate)}${frequency === 'Single administration' ? `<label class="field">${h(t('Run over (minutes)'))}<input type="number" min="5" max="1440" step="1" id="rx-over" aria-label="${h(t('Run over (minutes)'))}"/></label>` : ''}</div><fieldset class="give-list"><legend>${h(t('Additives'))}</legend><div id="rx-additives">${(infusion?.additives || []).map(additiveRow).join('')}</div><button type="button" class="text-button add-additive" data-add-additive>${icon('plus')}${h(t('Add additive'))}</button></fieldset>`;
  // Usual starting values for a vasopressor; the prescriber adjusts them.
  const value = infusion || { rate: spec.initial || 0.05, min: spec.unitsPerMl ? spec.min : 0.02, max: spec.unitsPerMl ? spec.max : 0.5, target: spec.protocol ? t('According to titration protocol') : spec.unitsPerMl ? t('Symptom control') : t('MAP ≥ 65 mmHg') };
  // SIM14 1O1: a fixed rate (magnesium sulfate 1 g/h) hides the range and target; min = max = rate.
  const range = value.min === value.max ? 'data-rx-range hidden' : 'data-rx-range';
  return `<div class="field-grid three">${numberField('rate', t('Starting dose ({unit})', { unit: spec.unit }), value.rate)}${numberField('min', t('Lowest dose ({unit})', { unit: spec.unit }), value.min, range)}${numberField('max', t('Highest dose ({unit})', { unit: spec.unit }), value.max, range)}</div><label class="field" ${range}>${h(t('Titration target'))}<input id="rx-target" aria-label="${h(t('Titration target'))}" value="${h(value.target)}" maxlength="200"/></label>${spec.protocol ? '' : `<label class="check-row"><input type="checkbox" id="rx-fixed" ${value.min === value.max ? 'checked' : ''}/> ${h(t('Fixed rate, no titration'))}</label>`}${frequency === 'Continuous' ? `<label class="check-row"><input type="checkbox" id="rx-when-needed" ${infusion?.whenNeeded ? 'checked' : ''}/> ${h(t('Start only when needed (write when in the instructions for the nurse)'))}</label>` : ''}`;
}
// One additive per row: a listed additive with its amount, or another medicine written out with its amount.
function additiveRow(entry = {}) {
  const other = entry.id === model.otherAdditive, additive = model.additives.find(item => item.id === entry.id);
  const amount = other
    ? `<input data-additive-text aria-label="${h(t('Medicine and amount'))}" maxlength="200" value="${h(entry.name || '')}" placeholder="${h(t('e.g. Furosemide 40 mg'))}"/>`
    : `<span class="select-wrap"><select data-additive-amount aria-label="${h(t('Amount'))}" ${additive ? '' : 'disabled'}>${(additive?.amounts || []).map(value => `<option value="${h(value)}" ${value === entry.amount ? 'selected' : ''}>${r(value)}${additive.mmolPerMl ? ` (${number(Math.round(parseFloat(value) * additive.mmolPerMl * 10) / 10)} mmol)` : ''}</option>`).join('')}</select></span>`;
  return `<div class="additive-row" data-additive-row><span class="select-wrap"><select data-searchable data-additive aria-label="${h(t('Additive'))}"><option value="">${h(t('Choose additive'))}</option>${model.additives.map(item => `<option value="${h(item.id)}" ${item.id === entry.id ? 'selected' : ''}>${r(item.name)}</option>`).join('')}<option value="${model.otherAdditive}" ${other ? 'selected' : ''}>${h(t('Other medicine'))}</option></select></span>${amount}<button type="button" class="close-button" data-remove-additive aria-label="${h(t('Remove additive'))}">${icon('close')}</button></div>`;
}
function rxInfusionValue() {
  if (!dialog.querySelector('#rx-rate')) return undefined;
  const number = id => { const value = dialog.querySelector('#rx-' + id).value; return value === '' ? undefined : decimal(value); };
  const fixed = dialog.querySelector('#rx-fixed')?.checked;
  if (dialog.querySelector('#rx-target')) return { rate: number('rate'), min: number(fixed ? 'rate' : 'min'), max: number(fixed ? 'rate' : 'max'), ...(fixed ? {} : { target: dialog.querySelector('#rx-target').value }), ...(dialog.querySelector('#rx-when-needed')?.checked ? { whenNeeded: true } : {}) };
  const additives = [...dialog.querySelectorAll('[data-additive-row]')].map(row => {
    const id = row.querySelector('[data-additive]').value;
    return !id ? null : id === model.otherAdditive ? { id, name: row.querySelector('[data-additive-text]').value } : { id, amount: row.querySelector('[data-additive-amount]').value };
  }).filter(Boolean);
  return { rate: number('rate'), additives, ...(dialog.querySelector('#rx-mlkgday')?.value ? { mlPerKgDay: number('mlkgday') } : {}) };
}
// Administration times, e.g. "08:00, 20:00"; hidden for as-needed and single administrations.
// SIM16 decision 3: the default times follow the medication rounds of the patient's department, and say so.
const rxRounds = () => roundTimes(state.medication?.config, record());
const rxDefaultTimes = (drugId, route, frequency) => model.defaultDoseTimes(drugId, route, frequency, rxRounds());
const rxTimesField = (times, frequency) => `<label class="field" id="rx-times-field" ${times ? '' : 'hidden'}><span>${h(t('Times'))}${times && rxRounds()?.[frequency] === times ? ` <span class="small muted">· ${h(t('department medication round'))}</span>` : ''}</span><input id="rx-times" aria-label="${h(t('Administration times'))}" value="${h((times || []).join(', '))}" placeholder="08:00, 20:00" autocomplete="off" spellcheck="false"/></label>`;
function frequencyTimes(select, drugId, route, home = false) {
  const time = select.selectedOptions[0]?.dataset.time;
  if (time) {
    // Keep the normal once-daily value. Its time remains editable separately.
    select.value = 'Once daily';
    if (home) dialog.querySelector('#rx-home-timing').value = time;
  }
  return home ? null : time ? [time] : rxDefaultTimes(drugId, route, select.value);
}
// SIM14 2N5: for an infusion the dose field holds the bag or syringe; the rate is entered below.
const rxDoseLabel = (product, frequency) => t(product.infusion && model.infusionFrequencies.includes(frequency) ? 'Bag or syringe' : model.acceptsMassDose(product) ? 'Dose (type or choose)' : 'Dose');
function syncRxTimes() {
  const field = dialog.querySelector('#rx-times-field'), drug = model.formulary.find(item => item.id === dialog.querySelector('#rx-drug').value), route = dialog.querySelector('#rx-route').value, select = dialog.querySelector('#rx-frequency'), frequency = select.value;
  dialog.querySelector('#rx-dose-label').textContent = rxDoseLabel(drug.products.find(item => item.route === route), frequency);
  field.outerHTML = rxTimesField(frequencyTimes(select, drug.id, route, rxHome()), select.value);
  dialog.querySelector('#rx-infusion').innerHTML = rxInfusionFields(drug.products.find(item => item.route === route), frequency, rxInfusionValue());
}
const rxReplacing = () => { const id = dialog.querySelector('#rx-form')?.dataset.replacing; return id ? (rxHome() ? record().homeMedications : record().medications).find(item => item.id === id) : undefined; };
function rxEncounterField(replacing, initial) {
  const original = replacing && (replacing.encounterId ?? activeEncounter(record())?.id ?? record().encounters[0]?.id);
  const visits = record().encounters.filter(item => ['Active', 'Scheduled'].includes(item.status) || item.id === original);
  const requested = replacing ? original : Object.hasOwn(initial, 'encounterId') ? initial.encounterId : state.encounterId;
  // SIM17 3f: with no visit chosen on the chart, the only active visit is the one meant.
  const active = visits.filter(item => item.status === 'Active');
  const selected = visits.some(item => item.id === requested) ? requested : !replacing && active.length === 1 ? active[0].id : '';
  return field('Encounter', select('rx-encounter', 'Encounter', [['', h(t('Choose a treatment visit'))], ...visits.map(item => [item.id, `${r(item.label)} · ${r(item.location || item.type)} · ${date(item.start, { year: 'numeric' })} · ${r(item.status)}`])], selected, replacing ? 'disabled' : 'required'));
}
// SIM14: the mg/kg dose, while the dose field still holds the dose it gives at the current weight.
function rxDosePerKg() {
  const input = dialog.querySelector('#rx-mgkg'), mgkg = input?.value ? decimal(input.value) : null;
  // SIM16 2f: the calculator writes the dose as shown in the current language (1350 RÜ).
  const weight = Number(input?.dataset.weight), dose = model.perKgDose(mgkg, weight, input?.dataset.unit);
  return mgkg > 0 && weight && [doseInputText(dose), recordText(dose)].includes(dialog.querySelector('#rx-dose').value) ? mgkg : null;
}
function rxValues() {
  const value = id => dialog.querySelector('#rx-' + id).value;
  if (!value('drug')) throw new Error(t('Choose a medicine from the formulary.'));
  const overrideReason = value('override-reason').trim(), override = !dialog.querySelector('#rx-override').hidden && overrideReason ? { allergyOverride: overrideReason } : {};
  const base = { patientId: state.patientId, drugId: value('drug'), route: value('route'), dose: value('dose'), frequency: value('frequency'), indication: value('indication') };
  if (rxHome()) return { ...base, source: value('source'), ...medicationChart.homeValues(), ...medicationChart.readPrnLimits(), ...(dialog.querySelector('#rx-home-change-reason') ? { changeReason: value('home-change-reason') } : {}), ...override };
  const encounterId = value('encounter'), verbal = rxVerbal();
  if (!encounterId) throw Object.assign(new Error(t(verbal ? 'Choose an active encounter of this patient.' : 'Choose an active or scheduled encounter of this patient.')), { code: 'encounter_required' });
  const start = readInputTime('#rx-start'), infusion = rxInfusionValue();
  const form = dialog.querySelector('#rx-form');
  // A start reached during composition means start on save. Never move a linked
  // switch, a verbal order or a time that was already past when the form opened.
  const due = !rxVerbal() && !form.dataset.switchFrom && Date.parse(start) >= Number(form.dataset.openedMinute) && Date.parse(start) <= Date.parse(model.getDemoNow());
  return {
    ...base,
    encounterId,
    ...medicationChart.prescriptionValues(rxVerbal()),
    ...(dialog.querySelector('#rx-times-field').hidden || dialog.querySelector('#rx-times').readOnly ? {} : { times: value('times').split(/[\s,;]+/).filter(Boolean) }),
    ...(infusion ? { infusion } : {}),
    ...(rxDosePerKg() ? { dosePerKg: rxDosePerKg() } : {}),
    ...(dialog.querySelector('#rx-spo2') ? { spo2Target: value('spo2') } : {}),
    ...(dialog.querySelector('#rx-scale') && value('dose') === model.correctionDoseText ? { correctionScale: value('scale').split(/\s*[;\n]\s*/).filter(Boolean).map(row => { const [from, units] = row.split(':'); return { from: decimal(from || ''), units: Number(units) }; }) } : {}),
    ...(start && !due ? { startAt: start } : {}),
    ...override,
  };
}
// One form serves hospital prescriptions and, with `home`, entries of the home medication list.
function showPrescription(drugId, replacing = null, home = false, verbal = false, initial = {}) {
  if (!(home ? homeRecorder() : verbal ? state.role === 'clinician' && canAdminister(state.currentUser) && !canPrescribe(state.currentUser) : prescriber()) || !state.currentUser) return;
  // initial.afterSave: what opens next once this prescription is saved (the home-medicine decisions); a cancelled form drops it.
  state.afterPrescription = initial.afterSave || null;
  const drug = rxDrugs(home).find(item => item.id === (replacing?.drugId || drugId)) || null;
  const indication = replacing ? (replacing.patientId ? replacing.indication : recordText(replacing.indication)) : initial.indication || '';
  const sources = model.homeSources.filter(source => source !== 'New prescription' || prescriber());
  // In clinic a prescriber's entry is usually a new prescription; on admission it records what the patient reports.
  const source = replacing?.source || initial.source || (prescriber() && !['Inpatient', 'Emergency'].includes(person().location.setting) ? 'New prescription' : 'Patient');
  const title = home ? (replacing ? 'Change home medicine' : 'Add home medicine') : verbal ? 'Verbal or telephone order' : replacing ? 'Change prescription' : 'New prescription';
  openDialog(title, `<form id="rx-form" class="note-form" data-home="${home}" data-verbal="${verbal}" ${replacing ? `data-replacing="${h(replacing.id)}"` : ''}>${home ? '' : rxEncounterField(replacing, initial)}<p class="small"><strong>${h(t("Recorded allergies:"))}</strong> ${medicationChart.allergyText(person())} · <strong>${h(t("Weight:"))}</strong> ${person().weightKg ? h(number(person().weightKg) + ' kg') : `<span class="badge amber">${h(t('Not recorded: record it with the observations'))}</span>`}</p>${replacing && !home ? `<p class="small">${h(t('Current: {summary}. Saving ends it and starts the changed prescription; both stay in the record.', { summary: medicationLine(replacing) }))}</p>${replacing.status === 'Paused' ? `<p class="small mc-alert-major" role="note">${h(pauseLabel(replacing))}</p>` : ''}` : ''}<label class="field">${h(t("Medicine"))}<input type="search" id="rx-search" aria-label="${h(t("Medicine"))}" aria-expanded="false" aria-controls="rx-results" placeholder="${h(t('Name, product, active ingredient or ATC code'))}" autocomplete="off" spellcheck="false" value="${drug ? r(drug.name) : ''}" ${replacing ? 'disabled' : ''}/></label><input type="hidden" id="rx-drug" value="${h(drug?.id || '')}"/><div id="rx-results" class="rx-results search-popup" popover="manual" hidden aria-label="${h(t('Matching medicines'))}"></div><div id="rx-fields" class="note-form">${drug ? rxFields(drug, replacing?.route || initial.route, replacing ? { ...replacing, times: home ? null : model.scheduledTimes(replacing) } : initial, home) : ''}</div><label class="field"><span id="rx-indication-label">${h(t('Indication (optional)'))}</span><input id="rx-indication" data-suggestions="rx-indication-list" aria-label="${h(t("Indication"))}" maxlength="200" value="${h(indication)}"/><datalist id="rx-indication-list">${indicationChoices(record()).map(choice => `<option value="${h(choice)}"></option>`).join('')}</datalist></label>${home ? `<label class="field">${h(t('Information from'))}<span class="select-wrap"><select id="rx-source" aria-label="${h(t('Information from'))}">${sources.map(item => `<option value="${h(item)}" ${item === source ? 'selected' : ''}>${h(t(item))}</option>`).join('')}</select></span></label>` : `<div class="field-grid rx-course">${timeField('rx-start', 'Start', initial.startAt || (replacing && !verbal && switchTime(replacing)))}${timeField('rx-end', 'End (optional)', replacing?.end || null, 'End')}</div>`}${medicationChart.prescriptionFields(replacing, home, verbal, initial)}<div id="rx-override" hidden><label class="field"><span id="rx-override-label"></span><textarea id="rx-override-reason" aria-label="${h(t("Allergy override reason"))}" rows="2" maxlength="200">${h(replacing?.allergyOverride?.reason || '')}</textarea></label></div><p id="rx-daily" class="small muted" hidden></p>${errorBox('rx-error')}</form>`, `${cancel()}${home && !replacing ? `<button type="submit" form="rx-form" class="secondary-button" data-rx-add-another>${h(t('Add and add another'))}</button>` : ''}<button type="submit" form="rx-form" class="primary-button">${h(t(replacing ? "Save change" : home ? 'Add to list' : "Prescribe"))}</button>`, home ? 'Home medication list' : 'Prescription');
  if (!home) {
    const start = dialog.querySelector('#rx-start');
    if (!verbal) {
      start.form.dataset.openedMinute = Math.floor(Date.parse(model.getDemoNow()) / 60000) * 60000;
      start.dataset.defaultNow = '';
    }
    start.placeholder = t('Now, when prescribed');
  }
  checkPrescription();
  const search = dialog.querySelector('#rx-search');
  bindResultSearch(search, dialog.querySelector('#rx-results'), { open: searchRxDrug });
  if (!drug) search.focus();
}
// The home list offers only medicines that can be taken outside hospital.
const rxDrugs = home => model.formulary.filter(item => !home || item.products.some(product => rxFrequencies(product, true).length));
// Search results show why a medicine matched (a product name or ingredient) and its forms.
function rxResults(results, query, home = rxHome()) {
  // SIM12 1W1: medicines the recorded allergies block are marked and listed last, so they are never picked unawares.
  const allergyOf = drug => model.findAllergy(drug.id, person());
  // SIM17: ward stock means nothing for the patient's own medicines, so the home list neither ranks nor marks by it.
  const found = model.searchFormulary(query, rxDrugs(home), drug => [drug.name, recordText(drug.name)]);
  const matches = (home ? found : medicationChart.rankByStock(found)).toSorted((a, b) => Number(Boolean(allergyOf(a.drug))) - Number(Boolean(allergyOf(b.drug))));
  const list = document.createElement('div');
  list.className = 'rx-matches';
  results.replaceChildren(list);
  renderSearchPages(results, list, matches, rows => rows.map(({ drug, match }) => `<button type="button" class="rx-result" data-rx-pick="${h(drug.id)}"><strong>${r(drug.name)}</strong>${allergyOf(drug) ? ` <span class="badge amber">${h(t('Allergy: {allergy}', { allergy: recordText(allergyOf(drug)) }))}</span>` : ''}<span class="small muted">${match ? h(match) + ' · ' : ''}${[...new Set(drug.products.map(product => recordText(product.childForm && person().age < 12 ? product.childForm : product.form)))].map(h).join(', ')}${home ? '' : medicationChart.stockNote(drug)}</span></button>`).join('') || `<p class="empty">${h(t('No medicines match.'))}</p>`);
  if (home) results.insertAdjacentHTML('beforeend', `<button type="button" class="rx-result rx-other" data-rx-pick="other-home"><strong>${h(t('Other medicine'))}</strong><span class="small muted">${h(t('Unlisted medicine or supplement'))}</span></button>`);
  // SIM13 0D1: a medicine outside the formulary is prescribed as the patient's own supply.
  else if (!rxVerbal() && !rxReplacing() && prescriber()) results.insertAdjacentHTML('beforeend', `<button type="button" class="rx-result rx-other" data-rx-pick="other-hospital"><strong>${h(t('Patient’s own medicine'))}</strong><span class="small muted">${h(t('Not in formulary'))}</span></button>`);
}
function clearRxDrug() {
  dialog.querySelector('#rx-drug').value = '';
  dialog.querySelector('#rx-fields').innerHTML = '';
  dialog.querySelector('#rx-override-reason').value = '';
  for (const input of dialog.querySelectorAll('[name="rx-weekday"], #rx-own-supply')) input.checked = false;
  const weekdays = dialog.querySelector('#rx-weekdays');
  if (weekdays) weekdays.open = false;
  for (const input of dialog.querySelectorAll('#rx-first-amount, #rx-nursing')) input.value = '';
  const condition = dialog.querySelector('#rx-start-condition');
  if (condition && !rxReplacing()) condition.value = '';
  checkPrescription();
}
function searchRxDrug(invalidate = false) {
  if (invalidate) {
    if (dialog.querySelector('#rx-drug').value) reserveSearchHeight(dialog.querySelector('#rx-form'));
    clearRxDrug();
  }
  const results = dialog.querySelector('#rx-results');
  const search = dialog.querySelector('#rx-search');
  rxResults(results, search.value);
  openSearchPopup(search, results);
}
function pickRxDrug(id) {
  if (id === 'other-home' && rxHome() && !dialog.querySelector('#rx-form').dataset.replacing) {
    const name = dialog.querySelector('#rx-drug').value ? '' : dialog.querySelector('#rx-search').value.trim();
    return medicationChart.otherHomeDialog(null, name);
  }
  if (id === 'other-hospital') return medicationChart.nonFormularyDialog(null, dialog.querySelector('#rx-search').value.trim());
  const drug = model.formulary.find(item => item.id === id);
  if (!drug) return;
  // SIM16 2f: picking the medicine already chosen keeps the dose and schedule typed for it.
  if (dialog.querySelector('#rx-drug').value === id && dialog.querySelector('#rx-fields').innerHTML) {
    dialog.querySelector('#rx-search').value = recordText(drug.name);
    closeSearchPopup(dialog.querySelector('#rx-results'));
    return;
  }
  clearRxDrug();
  dialog.querySelector('#rx-drug').value = id;
  dialog.querySelector('#rx-form').style.minHeight = '';
  dialog.querySelector('#rx-search').value = recordText(drug.name);
  closeSearchPopup(dialog.querySelector('#rx-results'));
  const homeItem = !rxHome() && (record().homeMedications || []).find(item => item.status === 'Taking' && !item.hold && !model.homeCourseEnded(item) && !model.hospitalStop(record(), item) && item.drugId === id && drug.products.some(product => product.route === item.route));
  const freeRoute = drug.routeSpecific && drug.products.find(product => !record().medications.some(item => model.isCurrentMedication(item) && item.drugId === id && item.route === product.route))?.route;
  dialog.querySelector('#rx-fields').innerHTML = homeItem ? rxFields(drug, homeItem.route, { dose: homeItem.dose, frequency: homeItem.frequency, dosingIntent: homeItem.dosingIntent }) : rxFields(drug, freeRoute);
  // SIM16: a medicine with one use (prothrombin complex concentrate: anticoagulant reversal) fills in its indication.
  const indication = dialog.querySelector('#rx-indication');
  if (drug.indication && !rxHome() && indication && !indication.value) indication.value = recordText(drug.indication);
  checkPrescription();
  dialog.querySelector('#rx-route').focus();
}
// Safety stops (allergy, duplicate, dose, weight) show as soon as the form changes; other errors wait for submit.
function checkPrescription() {
  const notice = dialog.querySelector('#rx-error'), daily = dialog.querySelector('#rx-daily');
  const disableSubmit = disabled => {
    for (const button of dialog.querySelectorAll('button[form="rx-form"]')) button.disabled = disabled;
  };
  const indication = dialog.querySelector('#rx-indication');
  indication.required = !rxHome() && /^J0[1-5]/.test(drugInfo(dialog.querySelector('#rx-drug').value, state.medication?.config)?.atc || '');
  dialog.querySelector('#rx-indication-label').textContent = t(indication.required ? 'Indication' : 'Indication (optional)');
  medicationChart.syncSchedule();
  medicationChart.syncPrnFrequency();
  // Nothing to check until a medicine is chosen.
  if (!dialog.querySelector('#rx-drug').value) {
    notice.hidden = daily.hidden = dialog.querySelector('#rx-override').hidden = true;
    medicationChart.showSupport(null);
    for (const id of ['rx-support-override', 'rx-approval-reason', 'rx-prn-interval', 'rx-prn-max', 'rx-prn-doses', 'rx-infuse-over', 'rx-diluent', 'rx-diluent-ml', 'rx-dose-count', 'rx-start-condition', 'rx-repeat-count', 'rx-repeat-after', 'rx-repeat-if', 'rx-hold-measure', 'rx-hold-below']) {
      const input = dialog.querySelector('#' + id);
      if (input) {
        if (id !== 'rx-start-condition' || !rxReplacing()) input.value = '';
        if (!id.startsWith('rx-prn-')) input.closest('.field').hidden = true;
      }
    }
    disableSubmit(true);
    return;
  }
  const allergy = model.findAllergy(dialog.querySelector('#rx-drug').value, person());
  dialog.querySelector('#rx-override').hidden = !allergy;
  if (allergy) dialog.querySelector('#rx-override-label').textContent = t('Override the recorded allergy “{allergy}”: reason', { allergy: recordText(allergy) });
  try {
    const draft = model.draftPrescription(rxValues(), record(), { replacing: rxReplacing(), home: rxHome(), verbal: rxVerbal() });
    notice.hidden = true; disableSubmit(false);
    medicationChart.showSupport(draft, rxReplacing());
    medicationChart.showSchedule(draft);
    // Daily limit, or what an infusion means at the pump.
    const bag = parseFloat(draft.dose.replace(/,/g, ''));
    const summary = model.prnIntervalHours(draft) ? medicationFrequency(draft)
      : draft.maxDailyMg ? t('This order gives up to {daily} a day · maximum daily dose {limit}', { daily: recordText(model.formatMg(draft.dailyMg)), limit: recordText(model.formatMg(draft.maxDailyMg)) })
      : draft.infusion?.unit === 'mL/h' && bag < draft.infusion.rate ? t('The bag runs in {minutes} minutes.', { minutes: Math.round(bag / draft.infusion.rate * 60) })
      : draft.infusion?.unit === 'mL/h' ? t('One bag lasts {hours} hours.', { hours: number(Math.round(bag / draft.infusion.rate * 10) / 10) })
      : draft.infusion?.weightKg ? t('Pump rate {rate} mL/h at {weight} kg.', { rate: number(model.infusionMlPerHour(draft.infusion, draft.infusion.rate, draft.infusion.weightKg)), weight: number(draft.infusion.weightKg) })
      : draft.infusion ? t('Pump rate {rate} mL/h.', { rate: number(model.infusionMlPerHour(draft.infusion, draft.infusion.rate, draft.infusion.weightKg)) }) : '';
    // SIM12 5W1: a number of doses sets the end; say when, so a course is not ended by accident.
    const ends = draft.endAt ? (model.lastDoseAt(draft) ? t('Last dose {time}', { time: stamp(model.lastDoseAt(draft)) }) : t('Ends {time}', { time: stamp(draft.endAt) })) : '';
    // SIM13 5W2: a one-time dose shows when it is due before it is saved.
    const due = draft.frequency === 'Once' ? t('Due {time}', { time: stamp(draft.startAt || model.getDemoNow()) }) : '';
    daily.hidden = !summary && !ends && !due;
    daily.textContent = [due, summary, ends].filter(Boolean).join(' · ');
  } catch (error) { notice.hidden = !error.code; notice.textContent = t(error.message); disableSubmit(!!error.code); daily.hidden = true; medicationChart.showSupport(null); }
}
// SIM12 0P16: "Add and add another" reopens an empty home-medicine form after saving, for a list of several medicines.
function savePrescription(addAnother = false) {
  const form = dialog.querySelector('#rx-form');
  if (!form?.reportValidity()) return;
  try {
    const replacing = rxReplacing(), body = rxValues(), home = rxHome(), verbal = rxVerbal();
    if (form.dataset.replacing && !replacing) throw new Error(t('This medicine is closed. Your inputs remain available to copy.'));
    const draft = model.draftPrescription(body, record(), { replacing, home, verbal });
    const path = (home ? 'home-medications' : verbal ? 'medications/verbal' : 'medications') + (replacing ? '/' + encodeURIComponent(replacing.id) : '');
    const message = home ? (replacing ? 'Home medicine changed: {medicine} {dose}.' : 'Home medicine added: {medicine} {dose}.') : replacing ? 'Prescription changed: {medicine} {dose}.' : 'Prescription saved: {medicine} {dose}.';
    saveChange(path, body, t(message, { medicine: recordText(draft.name), dose: recordText(draft.dose) }), { method: replacing ? 'PUT' : 'POST', errorId: 'rx-error', afterSave() { state.module = 'care'; state.careView = 'medications'; if (!home) selectEncounter(body.encounterId); const next = state.afterPrescription; state.afterPrescription = null; if (addAnother) return showPrescription(null, null, true, false, { afterSave: next }); next?.(); } });
  } catch (error) { const notice = dialog.querySelector('#rx-error'); notice.textContent = t(error.message); notice.hidden = false; }
}
// Home medication entry: details, and change or stop for those allowed to.
function showHomeMedication(id) {
  const item = (record().homeMedications || []).find(entry => entry.id === id);
  if (!item) return;
  const canChange = item.status === 'Taking' && homeRecorder() && (item.source !== 'New prescription' || prescriber());
  const editable = canChange;
  const inHospital = record().medications.find(med => model.isCurrentMedication(med) && (item.drugId ? med.drugId === item.drugId : med.name.toLowerCase() === item.name.toLowerCase()) && model.sameRoute(item, med));
  const rows = [
    ['Dose', `${r(item.dose)}${item.form ? ' · ' + r(item.form) : ''} · ${r(item.route)}`],
    ['Frequency', h(medicationFrequency(item))],
    ...medicationChart.homeDetailRows(item),
    ['Status', h(t(model.homeCourseEnded(item) ? 'Course ended' : item.status === 'Taking' && item.hold ? 'Withheld in hospital' : model.homePending(item) ? 'Not yet started' : item.status))],
    item.indication ? ['Indication', entryText(item, item.indication)] : null,
    ['Information from', h(t(item.source))],
    ['Recorded', `${stamp(item.recordedAt)} · ${r(item.recordedBy)}`],
    item.updatedAt ? ['Changed', `${stamp(item.updatedAt)} · ${h(item.updatedBy)}`] : null,
    item.importedFrom ? ['Imported from', h(importLabel(item))] : null,
    item.category ? ['Category', h(t(item.category))] : null,
    item.ePrescription ? ['Prescription centre', `${h(item.ePrescription.id)} · ${h(item.ePrescription.prescriber)}<br>${item.ePrescription.dispensedAt ? h(t('Dispensed {date}', { date: date(item.ePrescription.dispensedAt + 'T12:00:00Z', { year: 'numeric' }) })) : h(t('Not dispensed'))}`] : null,
    item.end ? ['Stopped', `${stamp(item.end)}<br>${entryText(item, item.stopReason)}${item.stoppedBy ? ' · ' + h(item.stoppedBy) : ''}`] : null,
    item.hold ? ['Withheld in hospital', `${stamp(item.hold.at)} · ${h(item.hold.by)}<br>${h(item.hold.reason)}`] : null,
    // SIM16 0b: in the emergency department too, each home medicine is continued from its own dialog.
    ['Inpatient', 'Emergency'].includes(person().location.setting) && item.status === 'Taking' ? ['In hospital', inHospital ? `<button class="source-link" data-med="${h(inHospital.id)}">${h(medicationLine(inHospital))}</button>` : h(t('Not prescribed in hospital'))] : null,
  ].filter(Boolean);
  openDialog(item.name, `<dl class="source-details">${rows.map(([label, value]) => `<dt>${h(t(label))}</dt><dd>${value}</dd>`).join('')}</dl>${canChange && prescriber() && item.hold ? medicationChart.homeRestartFields(item) : ''}${canChange ? `<div id="rx-action" hidden><label class="field">${h(t("Reason"))}<textarea id="rx-stop-reason" rows="2" aria-label="${h(t("Reason"))}" maxlength="200"></textarea></label></div>${errorBox('rx-stop-error')}` : ''}`, `${item.patientId ? `<button class="secondary-button" data-history="${h(item.id)}" data-history-type="homeMedication">${h(t("Revision history"))}</button>` : ''}${canChange && prescriber() ? (item.hold ? `<button class="secondary-button" data-resume-home="${h(item.id)}">${h(t('Resume'))}</button>` : `<button class="secondary-button" data-hold-home="${h(item.id)}">${h(t('Withhold'))}</button>`) : ''}${item.status === 'Taking' && prescriber() && (item.givenElsewhere || (['Inpatient', 'Emergency'].includes(person().location.setting) && !inHospital)) ? `<button class="secondary-button" data-home-fix="continue" data-id="${h(item.id)}">${h(t(item.givenElsewhere ? 'Prescribe for the care provider' : 'Continue in hospital'))}</button>` : ''}${canChange ? `<button class="secondary-button" data-stop-home="${h(item.id)}">${h(t('Stop'))}</button>${editable ? `<button class="primary-button" data-change-home="${h(item.id)}">${icon('edit')}${h(t('Change'))}</button>` : ''}` : ''}`, 'Home medication list');
}
function stopHomeMedication(id) {
  const reason = dialog.querySelector('#rx-stop-reason').value.trim();
  if (!reason) { const notice = dialog.querySelector('#rx-stop-error'); notice.textContent = t('Enter a reason for stopping this medicine.'); notice.hidden = false; return; }
  saveChange('home-medications/' + encodeURIComponent(id) + '/stop', { reason }, 'Home medicine stopped. It remains on the list as stopped.', { errorId: 'rx-stop-error' });
}
// Carries medicines from another list: home list or an earlier stay into hospital prescriptions, or hospital prescriptions onto the home list.
function showImport(target, source) {
  const sources = model.importSources(record(), target);
  if (!prescriber() || !sources.length) return;
  source = sources.some(item => item.id === source) ? source : sources[0].id;
  const candidates = model.importCandidates(record(), source, target);
  const option = candidate => `<label class="check-row"><input type="checkbox" name="import-med" value="${h(candidate.id)}" ${candidate.error ? 'disabled' : source === 'home' ? 'checked' : ''}/><span><strong>${r(candidate.item.name)} ${h(candidate.item.dose)}</strong> · ${r(candidate.item.route)} · ${candidate.item.infusion ? h(infusionText(candidate.item)) : h(medicationFrequency(candidate.item))}${candidate.item.indication ? ' · ' + entryText(candidate.item, candidate.item.indication) : ''}${candidate.error ? `<br><span class="small vital-flag">${h(t(candidate.error))}</span>` : ''}</span></label>`;
  const reasons = target === 'hospital' ? `
    <div id="import-support" class="small" aria-live="polite" hidden></div>
    ${field('Warning override reason', '<input id="import-override" name="supportOverride" maxlength="200"/>')}
    ${field('Restricted medicine justification', '<input id="import-justification" name="approvalReason" maxlength="200"/>')}
    ${timeField('import-end', 'End of selected restricted orders', null)}` : '';
  openDialog(target === 'hospital' ? 'Import into hospital prescriptions' : 'Import onto the home list', `<form id="import-form" class="note-form" data-target="${target}"><label class="field">${h(t('Source list'))}<span class="select-wrap"><select data-searchable id="import-source" aria-label="${h(t('Source list'))}">${sources.map(item => `<option value="${h(item.id)}" ${item.id === source ? 'selected' : ''}>${r(item.label)}</option>`).join('')}</select></span></label><fieldset class="give-list"><legend>${h(t('Medicines'))}</legend>${candidates.filter(candidate => !candidate.error).length > 1 ? `<label class="check-row"><input type="checkbox" id="import-all"/><strong>${h(t('Select all'))}</strong></label>` : ''}${candidates.map(option).join('') || `<p class="empty">${h(t('No medicines to import from this list.'))}</p>`}</fieldset><p class="small muted">${h(t(target === 'hospital' ? 'Imported medicines start now at the standard administration times. Medicines already prescribed or conflicting with an allergy are prescribed individually.' : 'Imported medicines are recorded on the home list as new prescriptions.'))}</p>${reasons}${errorBox('import-error')}</form>`, footer('import-form', 'Import selected'), 'Medication reconciliation', showImport);
  const form = dialog.querySelector('#import-form'), all = form.querySelector('#import-all');
  const boxes = [...form.querySelectorAll('input[name="import-med"]:enabled')];
  function syncSelection() {
    const ids = new Set(boxes.filter(input => input.checked).map(input => input.value));
    if (all) { all.checked = ids.size === boxes.length; all.indeterminate = ids.size > 0 && ids.size < boxes.length; }
    if (target === 'hospital') medicationChart.showImportSupport(form, candidates.filter(candidate => ids.has(candidate.id)));
  }
  form.addEventListener('change', event => {
    if (event.target === all) boxes.forEach(input => { input.checked = all.checked; });
    if (event.target === all || event.target.name === 'import-med') syncSelection();
  });
  syncSelection();
}
function saveImport() {
  const form = dialog.querySelector('#import-form'), data = new FormData(form), ids = data.getAll('import-med');
  if (!ids.length) { const notice = dialog.querySelector('#import-error'); notice.textContent = t('Select at least one medicine.'); notice.hidden = false; return; }
  const body = { patientId: state.patientId, source: form.querySelector('#import-source').value, target: form.dataset.target, ids };
  for (const key of ['supportOverride', 'approvalReason']) if (data.get(key)) body[key] = data.get(key);
  if (form.querySelector('#import-end:enabled')) {
    try { body.restrictedEndAt = readInputTime('#import-end'); }
    catch (error) { const notice = form.querySelector('#import-error'); notice.textContent = t(error.message); notice.hidden = false; return; }
  }
  saveChange('medications/import', body, t('{count} medicines imported.', { count: ids.length }), { errorId: 'import-error' });
}
// Pump entries for one continuous infusion: start, titrate, new bag or syringe, stop.
function showInfusion(id) {
  const medication = record().medications.find(item => item.id === id);
  if (!medication?.infusion || state.role !== 'clinician') return;
  const today = model.tallinnDate(model.getDemoNow()), run = model.infusionState(record(), medication, model.tallinnTimeToISO(today + 'T00:00'));
  const titrated = medication.infusion.unit !== 'mL/h', active = medication.status === 'Active';
  const single = model.isSingleBag(medication), adjust = model.pumpAdjustment(record(), medication);
  const stop = medication.stoppedAt || medication.end;
  const pastRun = medication.status === 'Stopped' && !run.running && !(single && run.last)
    && Date.parse(stop) > Math.max(Date.parse(run.last?.time || medication.start), nowMs() - 7 * 86400000);
  const actions = !canAdminister(state.currentUser) ? [] : run.running ? [...(active && titrated ? [['rate', 'Change rate']] : active && adjust !== null ? [['rate', 'Pump set to the prescribed rate']] : []), ...(active && !single ? [['bag', titrated ? 'New syringe' : 'New bag']] : []), ...(active ? [['checked', 'Check: rate, volume and site']] : []), ['stopped', 'Stop infusion']] : pastRun ? [['started', 'Record past infusion']] : active && !(single && run.last) ? [['started', 'Start infusion']] : [];
  const all = (record().infusionEvents || []).filter(entry => entry.medicationId === id);
  const rows = [
    ['Prescription', h(medicationLine(medication))],
    medication.nursingInstructions ? ['Instructions for the nurse', h(medication.nursingInstructions)] : null,
    ['Status', h(infusionStatus(medication))],
    ['Given today', h(t('{volume} mL', { volume: run.volume }))],
    !active && run.running ? ['Action needed', h(t('The prescription is {status}. Stop this infusion.', { status: t(medication.status).toLowerCase() }))] : null,  ].filter(Boolean);
  const log = run.events.length ? `<ol class="infusion-log">${run.events.toReversed().map(entry => `<li><time>${stamp(entry.time)}</time> ${h(infusionEntryLabel(entry, medication))} · ${h(entry.by)}${entry.lateEntry ? ' · ' + h(t('Late entry {time}', { time: stamp(entry.recordedAt) })) : ''}${entry.continued ? ' · ' + h(t('Prescription changed')) : entry.reason ? ' · ' + h(entry.reason) : ''}</li>`).join('')}</ol>` : '';
  const form = actions.length ? `<form id="infusion-form" class="note-form" data-infusion-med="${h(id)}"><label class="field">${h(t('Action'))}<span class="select-wrap"><select id="infusion-action" aria-label="${h(t('Action'))}">${actions.map(([value, label]) => `<option value="${value}">${h(t(label))}</option>`).join('')}</select></span></label>${titrated ? `<label class="field" id="infusion-rate-field">${h(t('Dose ({unit})', { unit: medication.infusion.unit }))}<input ${decimalInput} id="infusion-rate" aria-label="${h(t('Dose ({unit})', { unit: medication.infusion.unit }))}" min="${medication.infusion.min}" max="${medication.infusion.max}" value="${h(decimalText(run.rate ?? medication.infusion.rate))}"/><span class="small muted" id="infusion-pump"></span></label>` : ''}${pastRun ? '<div class="field-grid">' + timeField('infusion-time', 'Start time', null) + timeField('infusion-until', 'Pump stopped at', stop) + '</div>' : timeField('infusion-time', 'Time', model.getDemoNow())}<label class="field">${h(t(pastRun ? 'Reason for the late entry' : 'Note (optional)'))}<input id="infusion-reason" ${pastRun ? 'required' : ''} maxlength="200"/></label>${medicationChart.infusionProtocolFields(medication)}${medicationChart.administrationFields(medication, false)}${errorBox('infusion-error')}</form>` : '';
  openDialog(medication.name, `${patientIdentity()}<dl class="source-details">${rows.map(([label, value]) => `<dt>${h(t(label))}</dt><dd>${value}</dd>`).join('')}</dl>${log}${form}`, `${all.length ? `<button class="secondary-button" data-history="${h(all.map(entry => entry.id).join(' '))}" data-history-type="infusion">${h(t('Revision history'))}</button>` : ''}${actions.length ? footer('infusion-form', 'Save') : ''}`, 'Infusion');
  syncInfusionForm();
}
// The dose applies to starting and titrating; the pump rate follows it.
function syncInfusionForm() {
  const form = dialog.querySelector('#infusion-form'), field = dialog.querySelector('#infusion-rate-field');
  if (!form || !field) return;
  field.hidden = !['started', 'rate'].includes(dialog.querySelector('#infusion-action').value);
  const medication = record().medications.find(item => item.id === form.dataset.infusionMed), rate = decimal(dialog.querySelector('#infusion-rate').value);
  dialog.querySelector('#infusion-pump').textContent = rate ? `= ${number(model.infusionMlPerHour(medication.infusion, rate, model.dosingWeight(medication.infusion, state.patientId)))} mL/h · ${t('range {min}–{max}', { min: number(medication.infusion.min), max: number(medication.infusion.max) })}` : '';
}
function saveInfusion() {
  const form = dialog.querySelector('#infusion-form'), notice = dialog.querySelector('#infusion-error'), field = dialog.querySelector('#infusion-rate-field');
  try {
    const action = dialog.querySelector('#infusion-action').value;
    const body = { ...medicationChart.administrationValues(), ...(dialog.querySelector('#infusion-quantity')?.value ? { quantity: decimal(dialog.querySelector('#infusion-quantity').value) } : {}), ...(dialog.querySelector('#infusion-measured') ? { measuredValue: decimal(dialog.querySelector('#infusion-measured').value) } : {}), patientId: state.patientId, medicationId: form.dataset.infusionMed, action, time: readInputTime('#infusion-time'), ...(dialog.querySelector('#infusion-until') ? { runUntil: readInputTime('#infusion-until') } : {}), reason: dialog.querySelector('#infusion-reason').value, ...(field && !field.hidden ? { rate: decimal(dialog.querySelector('#infusion-rate').value) } : {}) };
    model.updateInfusion(record(), body);
    saveChange('infusions', body, body.runUntil ? t('Past infusion recorded.') : t({ started: 'Infusion started.', rate: 'Infusion rate changed.', bag: 'Bag or syringe change recorded.', checked: 'Infusion check recorded.', stopped: 'Infusion stopped.' }[action]), { errorId: 'infusion-error' });
  } catch (error) { notice.textContent = t(error.message); notice.hidden = false; }
}

let pendingDraft = null, pendingEventId = null, pendingEditOrderId = null, pendingEditOrderVersion = 1, pendingStaffItem = null, pendingNote = null;
// Order composer: search or browse by category, tick single tests, add panels or saved favourites.
let orderSelection = [], orderCito = [], orderTab = 'all', orderQuery = '', pendingSeries = [], pendingGroups = [];
const repeatLabel = hours => hours === 'meals' ? t('4 times daily before meals and at night ({times})', { times: model.mealTimes.join(', ') }) : hours === 24 ? t('Every day') : hours === 1 ? t('Every hour') : t('Every {hours} hours', { hours });
const labFavorites = () => (state.currentUser?.labFavorites || []).map(item => ({ ...item, testIds: model.selectedTestIds(item.testIds) }));
const orderCategories = [['all', 'All tests'], ['elhr', 'ELHR'], ['panels', 'Panels'], ['favorites', 'Favourites']];
function showOrder(command, editingOrder = null) {
  if (state.role !== 'clinician' || !allows(state.currentUser, 'orderLab')) return;
  if (!editingOrder) return showNewOrder(command);
  showLabOrder(command, editingOrder);
}
// Edits retain their original encounter and cannot switch to a different order type.
function showLabOrder(command, editingOrder = null, host = null) {
  let draft = null;
  try { if (command.panelId || command.testIds?.length) draft = model.draftOrder(command, state.patientId); }
  catch (error) { feedback(error.message, true); render(); return; }
  orderSelection = draft?.testIds || [];
  orderCito = draft?.urgentTestIds || [];
  orderQuery = ''; orderTab = labFavorites().length ? 'favorites' : 'all';
  pendingEditOrderId = editingOrder?.id || null;
  pendingEditOrderVersion = editingOrder?.version || 1;
  // SIM14 4N7: one urgency control; per-test cito only under "Urgent for selected tests".
  const timing = command.timing || 'now', priority = draft?.urgentTestIds?.length ? 'some' : command.priority || 'routine', now = nowMs();
  // A new order goes to an open stay (the chart's by default) or waits unlinked: the server links it when the sample is taken.
  const stays = editingOrder ? null : record().encounters.filter(item => item.status === 'Active');
  const stayChoice = stays ? field('Encounter', select('draft-encounter', 'Encounter', [...stays.map(item => [item.id, r(item.label)]), ['', h(t('No visit yet: link when the sample is taken'))]], stays.some(item => item.id === state.encounterId) ? state.encounterId : '')) : '';
  const research = (record().specialties || []).filter(item => item.kind === 'studyEnrolment' && item.status === 'Enrolled').map(item => clinicalStudy(item.values.studyId)).filter(item => item && ['doctor', 'resident'].includes(state.currentUser.role) && (state.currentUser.admin || item.investigatorId === state.currentUser.id || item.teamIds.includes(state.currentUser.id)));
  const fundingChoice = !editingOrder && research.length ? field('Funding', select('draft-study', 'Funding', [['', h(t('Ordinary clinical care'))], ...research.map(study => [study.id, `${h(study.id)} · ${h(study.sponsor)}`])], '')) : editingOrder?.studyId ? `<p>${h(t('Study sponsor'))}: ${h(editingOrder.studySponsor)} · ${h(editingOrder.studyId)}</p>` : '';
  const body = `${patientIdentity()}${command.reuse ? orderReuseNotice(command.reuse) : ''}<div class="order-composer"><section class="order-catalog" aria-label="${h(t('Test catalog'))}"><input type="search" id="order-search" class="order-search" placeholder="${h(t('Search tests and panels'))}" aria-label="${h(t('Search tests and panels'))}" autocomplete="off"><div class="order-tabs" id="order-tabs"></div><div class="order-options" id="order-options"></div></section><section class="order-selection"><div class="eyebrow" id="order-count"></div><div class="draft-components" id="draft-components"></div><p class="draft-summary" id="draft-summary"></p><div class="order-favorite"><input id="favorite-name" maxlength="60" placeholder="${h(t('Favourite name'))}" aria-label="${h(t('Favourite name'))}"><button class="secondary-button" data-action="save-favorite">${h(t('Save as favourite'))}</button></div></section></div><div class="field-grid lab-order-fields">${stayChoice}${fundingChoice}${labSpecimenFields(editingOrder?.material || draft?.material)}<label class="field" id="draft-sets-field" hidden>${h(t('Blood culture sets'))}<input type="number" id="draft-sets" min="1" max="4" step="1" value="${editingOrder?.sets || 2}" aria-label="${h(t('Blood culture sets'))}"></label><label class="check-row" id="draft-poc-field" hidden><input type="checkbox" id="draft-poc" ${editingOrder?.pointOfCare ? 'checked' : ''}>${h(t('Measure on the ward analyser (point of care)'))}</label><label class="field">${h(t("Collection time"))}<span class="select-wrap"><select id="draft-timing" aria-label="${h(t("Collection time"))}"><option value="now" ${timing === 'now' ? 'selected' : ''}>${h(t('Now')) + ' · ' + stamp(model.getDemoNow())}</option><option value="tomorrow" ${timing === 'tomorrow' ? 'selected' : ''}>${h(t('Tomorrow')) + ' · ' + stamp(model.tomorrowMorning())}</option><option value="scheduled" ${timing === 'scheduled' ? 'selected' : ''}>${h(t('Other time…'))}</option></select></span></label>${timeField('draft-time', 'Collection date and time', timing === 'scheduled' ? command.scheduledAt : now + 3600000 - now % 3600000)}<label class="field">${h(t("Priority"))}<span class="select-wrap"><select id="draft-priority" aria-label="${h(t("Priority"))}"><option value="routine" ${priority === 'routine' ? 'selected' : ''}>${h(t("Routine"))}</option><option value="urgent" ${priority === 'urgent' ? 'selected' : ''}>${h(t("Urgent"))}</option><option value="some" ${priority === 'some' ? 'selected' : ''}>${h(t('Urgent for selected tests'))}</option></select></span></label>${editingOrder ? '' : `<label class="field">${h(t('Repetition'))}<span class="select-wrap"><select id="draft-repeat" aria-label="${h(t('Repetition'))}"><option value="">${h(t('Once'))}</option>${[...model.repeatIntervals, 'meals'].map(hours => `<option value="${hours}">${h(repeatLabel(hours))}</option>`).join('')}</select></span></label><label class="field" id="draft-count-field">${h(t('Number of collections'))}<input type="number" id="draft-count" min="2" max="28" step="1" value="3" aria-label="${h(t('Number of collections'))}"></label>`}<label class="field lab-indication">${h(t('Indication (optional)'))}<textarea id="draft-indication" aria-label="${h(t('Indication'))}" maxlength="1000" rows="2">${h(command.indication || '')}</textarea></label></div>${errorBox('draft-error')}`;
  const actions = `${cancel()}<button class="primary-button" data-action="confirm-order">${h(t("Confirm order"))}</button>`;
  if (host) {
    host.innerHTML = `<div class="lab-workspace">${body}</div><div class="dialog-footer">${actions}</div>`;
    dialog.querySelector('.order-find').append(host.querySelector('#order-search'));
    const selection = host.querySelector('.order-selection');
    selection.append(host.querySelector('.lab-order-fields'), host.querySelector('.order-favorite'));
    const reuse = host.querySelector('[data-order-reuse]');
    if (reuse) selection.prepend(reuse);
    if (!host.closest('.lab-only')) host.querySelector('#order-options').insertAdjacentHTML('afterend',
      `<button class="text-button lab-blood-order" data-catalogue-item="blood:products">${r('Blood products (crossmatch and issue)')}</button>`);
    upgradeSearchSelects(host);
  } else openDialog('Review lab order', body, actions, 'Draft · awaiting your confirmation');
  dialog.querySelector('#order-options').insertAdjacentHTML('beforebegin',
    `<div class="lab-route-filters">${labRouteFilter('order-lab-route', 'in-house')}<span class="select-wrap" hidden><select id="order-group" data-native-select aria-label="${h(t('Test group'))}"></select></span></div>`);
  dialog.querySelector('#draft-components').insertAdjacentHTML('afterend',
    `<p id="draft-external" class="small muted" hidden>${h(t('Laboratory staff select the performing laboratory at specimen receipt.'))}</p>`);
  renderOrder(true);
  return true;
}
function addLabTests(command) {
  const draft = model.draftOrder(command, state.patientId);
  setOrderTests(draft.testIds, true);
}
function orderGroupSelected(ids) {
  if (!ids.length || !ids.every(id => orderSelection.includes(id))) return false;
  // A favourite containing CBC should also replace an already selected differential.
  return !ids.some(model.bloodCountFor) || !orderSelection.some(id => model.bloodCountFor(id) && !ids.includes(id));
}
function renderOrderCatalog(panel) {
  cancelSearch(panel);
  panel.onscroll = null;
  panel.scrollTop = 0;
  const query = orderQuery.trim().toLocaleLowerCase();
  // Search matches English and Estonian names alike.
  const matches = (...texts) => textMatches(texts.flatMap(text => [text, recordText(text, 'en'), recordText(text, 'et')]), query);
  const routeFilter = dialog.querySelector('#order-lab-route');
  routeFilter.hidden = !query && !['all', 'elhr'].includes(orderTab);
  const labRoute = routeFilter.hidden ? '' : routeFilter.value;
  const routeBadge = id => model.labRouteFor(id) === 'external' ? `<span class="lab-route-label" data-lab-route="external">${h(t('External'))}</span>` : '';
  const testOption = (id, source) => {
    const test = model.tests[id];
    const description = Array.isArray(source) ? (test.elhr ? source.slice(1, 3) : source).filter(Boolean).join(' · ') : test.label;
    return `<label class="order-option"><input type="checkbox" data-order-test="${id}" ${orderSelection.includes(id) ? 'checked' : ''}><span><strong>${r(test.shortLabel)} ${routeBadge(id)}</strong>${description === test.shortLabel ? '' : `<small>${r(description)}</small>`}${test.group === 'immunology' ? `<small>${h(t('Antibody tests are grouped in a separate order.'))}</small>` : test.report || test.poc ? `<small>${h(t('Separate order: not combined with other tests'))}</small>` : ''}</span></label>`; };
  const bundle = (item, favorite) => `<div class="order-option bundle"><button data-add-tests="${item.testIds.join(' ')}" data-panel-id="${favorite ? '' : item.id}" aria-pressed="${orderGroupSelected(item.testIds)}"><span class="order-plus" aria-hidden="true"></span><span><strong>${favorite ? h(item.name) : (item.shortLabel && labOrderLabel(item) === item.label ? r(item.shortLabel) + ' · ' : '') + r(labOrderLabel(item))} ${favorite ? '' : routeBadge(item.testIds[0])}</strong><small>${h((item.shortLabel ? item.testIds.map(id => model.tests[id].shortLabel) : model.testLabels(item.testIds)).map(label => recordText(label)).join(', '))}</small></span></button>${favorite ? `<button class="text-button" data-delete-favorite="${h(item.id)}" aria-label="${h(t('Delete favourite {name}', { name: item.name }))}">${icon('close')}</button>` : ''}</div>`;
  const testIds = !query || labRoute === 'external' || panelQuery(query) ? [] : Object.keys(model.configuredTests).filter(id => model.catalogueTest(id) && !model.panelForAnalyte(id));
  const shown = new Set();
  const panelOption = item => {
    shown.add('panel:' + item.id);
    return bundle(item);
  };
  const picker = dialog.querySelector('#order-group');
  const browse = !query && ['all', 'elhr'].includes(orderTab);
  picker.parentElement.hidden = !browse || !picker.options.length;

  // Each open group has its own cursor. Load a further page only when the
  // end of that group is visible, without reopening collapsed neighbours.
  function loadVisiblePages() {
    if (!panel.querySelector('[data-next-lab-page]')) return;
    const bounds = panel.getBoundingClientRect();
    for (const button of panel.querySelectorAll('[data-next-lab-page]')) {
      const row = button.getBoundingClientRect();
      if (row.height && row.top < bounds.bottom + 96 && row.bottom > bounds.top) button.click();
    }
  }
  function pageTests(container, params, firstPage = () => {}, initial) {
    const more = document.createElement('div');
    more.className = 'order-more';
    more.setAttribute('role', 'status');
    container.append(more);
    let page = 0, loaded = 0;
    function load() {
      more.textContent = t('Loading…');
      function receive({ rows, details, total, local = [], prices = {} }) {
        const options = [];
        for (const id of local) {
          if (!shown.has(id) && !rows.includes(id)) { shown.add(id); options.push(testOption(id)); }
        }
        rows.forEach((id, index) => {
          if (shown.has(id)) return;
          if (id.startsWith('panel:')) {
            options.push(panelOption([...model.orderGroups, ...model.labPackages].find(item => item.id === id.slice(6))));
            return;
          }
          if (details[index]) model.rememberLab(details[index]);
          shown.add(id);
          options.push(testOption(id, details[index]));
        });
        loaded += rows.length;
        page++;
        more.insertAdjacentHTML('beforebegin', options.join(''));
        // The billed price stays out of sight in the row's tooltip (SIM14 decision 2).
        for (const control of container.querySelectorAll('[data-order-test], [data-panel-id]')) {
          const price = prices[control.dataset.orderTest || 'panel:' + control.dataset.panelId];
          if (price != null) control.parentElement.title = t('Price: {price}', { price: money(price) });
        }
        if (page === 1) firstPage();
        if (rows.length && loaded < total) {
          more.innerHTML = `<button type="button" class="text-button" data-next-lab-page>${h(t('Load more tests'))}</button>`;
          more.firstElementChild.onclick = load;
          requestAnimationFrame(loadVisiblePages);
        } else if (!more.previousElementSibling) more.textContent = t('No tests match your search.');
        else more.remove();
      }
      if (!page && initial) receive(initial);
      else queueSearch(container, { ...params, page }, receive, () => retry(more, load), query && !page ? 140 : 0);
    }
    load();
  }
  function retry(target, action) {
    target.innerHTML = h(t('Could not load the reference data.')) +
      ` <button type="button" class="text-button">${h(t('Retry'))}</button>`;
    target.querySelector('button').onclick = action;
  }
  panel.onscroll = loadVisiblePages;
  if (query) {
    panel.innerHTML = [
      ...labFavorites().filter(item => (!labRoute || item.testIds.every(id => model.labRouteFor(id) === labRoute)) && matches(item.name)).map(item => bundle(item, true)),
      ...searchLabChoices([
        ...[...model.orderGroups, ...model.labPackages].filter(item => labRoute !== 'external' && model.cataloguePanel(item)),
        ...testIds.map(id => model.tests[id]),
      ], query).map(item => item.testIds ? panelOption(item) : testOption(item.id)),
    ].join('');
    for (const input of panel.querySelectorAll('[data-order-test]')) shown.add(input.dataset.orderTest);
    pageTests(panel, { kind: 'lab', query, labRoute });
    return;
  }
  if (!browse) {
    if (orderTab === 'favorites') panel.innerHTML = labFavorites().map(item => bundle(item, true)).join('') || `<p class="empty small">${h(t('No favourites yet.'))}</p>`;
    else panel.innerHTML = model.labPackages.filter(model.cataloguePanel).map(item => bundle(item)).join('');
    return;
  }
  const system = orderTab, filter = picker.value;
  function showGroups() {
    const overview = system === 'all' && labRoute === 'in-house' && state.labOverview?.day === model.today() ? state.labOverview : null;
    function receive({ groups, total }) {
      const names = groups.map(({ id, label, count }) => [id, `${t(label)} (${count})`]);
      picker.innerHTML = `<option value="">${h(t('All groups'))} (${total})</option>` + names
        .toSorted((a, b) => a[1].localeCompare(b[1], localeTag()))
        .map(([id, name]) => `<option value="${h(id)}">${h(name)}</option>`).join('');
      picker.value = filter;
      picker.parentElement.hidden = !total;
      panel.innerHTML = names.filter(([id]) => !picker.value || id === picker.value).map(([id, name]) =>
        `<details class="order-category" data-order-group="${h(id)}"><summary>${h(name)}</summary><div></div></details>`
      ).join('') || `<p class="empty small">${h(t('No tests match your search.'))}</p>`;
      for (const group of panel.querySelectorAll('details')) {
        group.addEventListener('toggle', () => {
          const content = group.lastElementChild;
          if (group.open && !content.childElementCount) {
            // SIM14 3N6: a group opened at the bottom of the list (Microbiology) scrolls up to show its tests, not just its heading.
            pageTests(content, { kind: 'lab-browse', system, filter: group.dataset.orderGroup, labRoute }, () => {
              if (group.open && !picker.value) panel.scrollTop += group.getBoundingClientRect().top - panel.getBoundingClientRect().top;
            }, overview?.small[group.dataset.orderGroup]);
          }
          loadVisiblePages();
        });
        // Selecting a category explicitly is a shortcut to its open list.
        if (picker.value) group.open = true;
      }
    }
    if (overview) return receive(overview);
    panel.textContent = t('Loading…');
    queueSearch(panel, { kind: 'lab-groups', system, labRoute }, receive, () => retry(panel, showGroups), 0);
  }
  showGroups();
}
function labSpecimenFields(material) {
  const selector = (id, label, options) => `<label class="field" id="${id}-field" hidden>${h(t(label))}${select(id, label, [['', '–'], ...options.map(value => [value, r(value)])], options.includes(material) ? material : '')}</label>`;
  return selector('draft-material', 'Specimen material', model.cultureMaterials) + selector('draft-gas-material', 'Blood gas specimen', model.gasMaterials);
}
function selectedLabOptions() {
  const culture = orderSelection.includes('culture'), gas = orderSelection.some(id => model.isGasOrder([id]));
  const material = culture && dialog.querySelector('#draft-material').value;
  const source = gas && dialog.querySelector('#draft-gas-material').value;
  const priority = dialog.querySelector('#draft-priority').value;
  return {
    ...(material ? { material } : {}),
    ...(source ? { [culture ? 'gasMaterial' : 'material']: source } : {}),
    priority: priority === 'urgent' ? 'urgent' : 'routine',
    ...(priority === 'some' ? { urgentTestIds: orderCito.filter(id => orderSelection.includes(id)) } : {}),
  };
}
function renderOrder(refreshCatalog = false) {
  const panel = dialog.querySelector('#order-options');
  if (refreshCatalog) renderOrderCatalog(panel);
  else {
    // Keep focus, scroll position and loaded registry pages while editing the draft.
    for (const input of panel.querySelectorAll('[data-order-test]')) input.checked = orderSelection.includes(input.dataset.orderTest);
    for (const button of panel.querySelectorAll('[data-add-tests]')) button.setAttribute('aria-pressed', orderGroupSelected(button.dataset.addTests.split(' ')));
  }
  if (refreshCatalog) dialog.querySelector('#order-tabs').innerHTML = orderCategories.map(([id, name]) =>
    `<button data-order-tab="${id}" aria-pressed="${!orderQuery.trim() && orderTab === id}">${h(t(name))}</button>`).join('');
  const timing = dialog.querySelector('#draft-timing').value;
  dialog.querySelector('#draft-time-field').hidden = timing !== 'scheduled';
  let problem = '';
  const every = dialog.querySelector('#draft-repeat')?.value === 'meals' ? 'meals' : Number(dialog.querySelector('#draft-repeat')?.value || 0);
  dialog.querySelector('#draft-count-field')?.toggleAttribute('hidden', !every);
  // RV4: a new repeat defaults to a week of collections (14 at most for hourly intervals), so monitoring does not stop after a day.
  const repeatField = dialog.querySelector('#draft-repeat');
  if (repeatField && repeatField.dataset.last !== repeatField.value) { repeatField.dataset.last = repeatField.value; if (every) dialog.querySelector('#draft-count').value = every === 'meals' ? 28 : Math.min(14, 7 * 24 / every); }
  const culture = orderSelection.includes('culture'), bloodCulture = orderSelection.includes('bloodculture');
  const withGas = orderSelection.some(id => model.isGasOrder([id]));
  dialog.querySelector('#draft-material-field').hidden = !culture;
  dialog.querySelector('#draft-gas-material-field').hidden = !withGas;
  dialog.querySelector('#draft-sets-field')?.toggleAttribute('hidden', !bloodCulture);
  dialog.querySelector('#draft-poc-field')?.toggleAttribute('hidden', !withGas);
  const pointOfCare = withGas && dialog.querySelector('#draft-poc')?.checked;
  // RK4: a collection days ahead (e.g. after discharge) waits unlinked and joins the visit when the sample is taken, unless the user chose a stay.
  const stayField = dialog.querySelector('#draft-encounter');
  if (stayField && !stayField.dataset.touched && timing === 'scheduled') { try { if (Date.parse(readInputTime('#draft-time')) > nowMs() + 2 * 86400000) stayField.value = ''; } catch { /* the time error shows below */ } }
  try {
    // SIM12 1D13: cultures and other own-sample tests chosen together become one order each.
    if (withGas && !dialog.querySelector('#draft-gas-material').value) throw new Error(t('Choose arterial, venous or capillary blood for the blood gas.'));
    pendingGroups = model.splitOrderCommand({ ...selectedLabOptions(), ...(pointOfCare ? { pointOfCare: true } : {}), ...(bloodCulture ? { sets: Number(dialog.querySelector('#draft-sets').value) } : {}), testIds: orderSelection, timing, indication: dialog.querySelector('#draft-indication').value, ...(timing === 'scheduled' ? { scheduledAt: readInputTime('#draft-time') } : {}), ...(every ? { repeat: { every, count: Number(dialog.querySelector('#draft-count').value) } } : {}) }).map(group => model.draftOrderSeries(group, state.patientId));
    pendingSeries = pendingGroups[0]; pendingDraft = pendingSeries[0];
  } catch (error) { pendingDraft = null; pendingSeries = []; pendingGroups = []; problem = error.message; }
  dialog.querySelector('#draft-external').hidden = !orderSelection.some(id => model.labRouteFor(id) === 'external');
  dialog.querySelector('#order-count').textContent = t('Selected tests ({count})', { count: model.testGroups(orderSelection).length });
  const perTest = dialog.querySelector('#draft-priority').value === 'some';
  dialog.querySelector('#draft-components').innerHTML = model.testGroups(orderSelection).map(({ ids, shortLabel: short, label }) => {
    const cito = ids.every(id => orderCito.includes(id));
    const urgency = perTest ? `<label class="order-urgency" title="${h(t('Cito (urgent) for this test'))}"><input type="checkbox" data-cito-test="${ids.join(' ')}" aria-label="${h(t('Mark {test} as urgent', { test: recordText(label) }))}" ${cito ? 'checked' : ''}>${h(t('CITO'))}</label>` : '';
    return `<span class="order-chip"><b>${r(short)}</b>${model.labRouteFor(ids[0]) === 'external' ? `<span class="lab-route-label" data-lab-route="external">${h(t('External'))}</span>` : ''}${urgency}<button data-remove-test="${ids.join(' ')}" aria-label="${h(t('Remove {test}', { test: recordText(label) }))}">${icon('close')}</button></span>`;
  }).join('');
  const times = pendingSeries.length > 4 ? [...pendingSeries.slice(0, 3).map(item => stamp(item.scheduledAt)), '…', stamp(pendingSeries.at(-1).scheduledAt)] : pendingSeries.map(item => stamp(item.scheduledAt));
  dialog.querySelector('#draft-summary').textContent = pendingDraft ? `${pendingGroups.length > 1 ? `${t('{count} orders, one per specimen', { count: pendingGroups.length })}: ${pendingGroups.map(group => recordText(group[0].specimen)).join(', ')}` : recordText(pendingDraft.specimen)} · ${pendingSeries.length > 1 ? `${t('{count} collections', { count: pendingSeries.length })}: ${times.join(', ')}` : `${t('One collection')} · ${times[0]}`}` : t(orderSelection.length ? problem : 'Choose at least one test.');
  dialog.querySelector('[data-action="save-favorite"]').disabled = !orderSelection.length;
  dialog.querySelector('#draft-error').hidden = true;
}
function setOrderTests(ids, selected) {
  const chosen = new Set(orderSelection);
  if (ids.some(model.bloodCountFor)) {
    const urgent = orderCito.some(model.bloodCountFor);
    for (const id of orderSelection) if (model.bloodCountFor(id)) chosen.delete(id);
    orderCito = orderCito.filter(id => !model.bloodCountFor(id));
    if (selected && urgent) orderCito.push(...ids.filter(model.bloodCountFor));
  }
  for (const id of ids) if (selected) chosen.add(id); else chosen.delete(id);
  orderSelection = model.selectedTestIds(chosen);
  orderCito = orderCito.filter(id => orderSelection.includes(id));
  renderOrder();
}
async function saveFavorites(favorites) {
  try { applyWorkspace(await api('profile/lab-favorites', { favorites }, 'PUT')); render(); orderQuery = ''; dialog.querySelector('#order-search').value = ''; orderTab = 'favorites'; renderOrder(true); }
  catch (error) { const notice = dialog.querySelector('#draft-error'); notice.textContent = t(error.message); notice.hidden = false; }
}
function saveFavorite() {
  const input = dialog.querySelector('#favorite-name'), name = input.value.trim();
  if (!name) { const notice = dialog.querySelector('#draft-error'); notice.textContent = t('Name the favourite.'); notice.hidden = false; input.focus(); return; }
  // Saving under an existing name replaces that favourite.
  const others = labFavorites().filter(item => item.name.toLocaleLowerCase() !== name.toLocaleLowerCase());
  input.value = '';
  saveFavorites([...others, { id: `fav-${Date.now().toString(36)}`, name, testIds: orderSelection }]);
}
function confirmOrder() {
  renderOrder();
  const message = dialog.querySelector('#draft-error');
  try {
    const reused = dialog.querySelector('#order-reuse-reviewed');
    if (reused && !reused.checked) throw new Error(t('Review the reused order before confirming.'));
    if (!pendingDraft) throw new Error(dialog.querySelector('#draft-summary').textContent);
    const editingId = pendingEditOrderId;
    if (editingId && pendingGroups.length > 1) throw new Error(t('These tests need another specimen. Order a new collection.'));
    pendingGroups.reduce((done, series) => [...done, ...model.confirmOrderSeries(series, done)], state.orders.filter(item => item.id !== editingId));
    const all = pendingGroups.map(series => series[0]);
    const encounterId = dialog.querySelector('#draft-encounter')?.value; // '' = unlinked
    const sourceOrderId = dialog.querySelector('[data-order-reuse][data-source-order-id]')?.dataset.sourceOrderId;
    saveChange(editingId ? 'orders/' + encodeURIComponent(editingId) : 'orders', { ...(sourceOrderId ? { sourceOrderId, reuseReviewed: Boolean(reused?.checked) } : {}), ...(dialog.querySelector('#draft-study')?.value ? { studyId: dialog.querySelector('#draft-study').value } : {}), patientId: pendingDraft.patientId, testIds: all.flatMap(item => item.testIds), ...selectedLabOptions(), ...(all.some(item => item.sets) ? { sets: all.find(item => item.sets).sets } : {}), ...(all.some(item => item.pointOfCare) ? { pointOfCare: true } : {}), indication: pendingDraft.indication, timing: pendingDraft.timing, ...(pendingDraft.timing === 'scheduled' ? { scheduledAt: pendingDraft.scheduledAt } : {}), ...(pendingSeries.length > 1 ? { repeat: pendingDraft.repeat } : {}), ...(encounterId !== undefined ? { encounterId: encounterId || null } : {}), ...(editingId ? { expectedVersion: pendingEditOrderVersion } : {}) }, editingId ? 'Lab order updated.' : pendingSeries.length > 1 ? t('Repeating lab order confirmed: {count} collections.', { count: pendingSeries.length }) : pendingGroups.length > 1 ? t('{count} lab orders confirmed, one per specimen.', { count: pendingGroups.length }) : 'Lab order confirmed.', {
      method: editingId ? 'PUT' : 'POST', errorId: 'draft-error', afterSave() {
        if (state.module !== 'lab') { state.module = 'care'; state.careView = 'chart'; state.encounterId = encounterId === '' ? 'all' : encounterId || 'current'; state.eventFilter = 'all'; }
      },
    });
  } catch (error) { message.textContent = t(error.message); message.hidden = false; message.scrollIntoView?.({ block: 'nearest' }); }
}
function toggleCompare(enabled) {
  const pair = enabled && comparisonEncounters(record(), state.encounterId);
  if (enabled && !pair) {
    feedback('There is no previous encounter recorded for this patient.', true);
    return;
  }
  if (pair && state.module === 'imaging' && (!imagingFor(pair.current.id).length || !imagingFor(pair.previous.id).length)) {
    feedback('No paired current and previous imaging reports are available for this patient.', true);
    return;
  }
  state.compare = pair;
  if (state.labTrend === 'none') state.labTrend = null;
  if (state.module !== 'imaging') state.module = 'lab';
  state.feedback = null;
  announce(enabled ? 'Showing current and previous encounters together.' : 'Comparison closed. Showing the selected date range.');
}
// Sets the opened form's controls; a value that does not fit its control is left out.
function fillDraftForm(values) {
  for (const [id, value] of Object.entries(values)) {
    const control = dialog.querySelector('#' + CSS.escape(id));
    if (!control || control.disabled || control.readOnly) continue;
    if (control.type === 'checkbox') control.checked = value === 'true';
    else if (control.tagName === 'SELECT') { if (![...control.options].some(option => option.value === value)) continue; control.value = value; }
    else control.value = control.matches('[data-calendar-datetime]') ? formatInputTime(model.tallinnTimeToISO(value)) : value;
    control.dispatchEvent(new Event('input', { bubbles: true }));
    control.dispatchEvent(new Event('change', { bubbles: true }));
  }
}
function showChatView({ view, range }) {
  const lab = ['liver', 'renal', 'all'].includes(view);
  state.compare = false;
  setCareView(lab ? 'lab' : view === 'overview' ? 'chart' : view === 'clinical' ? 'notes' : view);
  if (lab) {
    state.group = view;
    state.range = range || 'admission';
    state.labAbnormal = false;
    state.labCollapsed[view] = false;
  }
  render();
}

// A visit suggestion only opens an editor. The usual permission, save and signature paths still apply.
function reviewVisit(chart, action, item) {
  if (dialog.open || saving || state.role !== 'clinician' || !chartPatientId() || record()?.restricted ||
      record().patient.id !== chart.patientId || state.encounterId !== chart.encounterId) return false;
  if (action === 'note') {
    if (!writableDocumentTypes().some(type => type.id === item.kind) || newNoteDraft(chart.patientId, chart.encounterId)) return false;
    showNoteComposer(item.kind, null, null, item.text);
  } else if (action === 'medicine' && homeRecorder()) {
    const drug = rxDrugs(true).find(row => [row.name, recordText(row.name)].some(name => name.toLowerCase() === item.name.toLowerCase()));
    showPrescription(drug?.id, null, true, false, { source: 'Patient', dose: item.dose || '' });
    if (drug) {
      // The formulary's usual schedule is not evidence of the patient's actual schedule.
      const frequency = dialog.querySelector('#rx-frequency');
      frequency.prepend(new Option(t('Choose a frequency'), '', true, true));
      frequency.required = true;
      checkPrescription();
    } else fillDraftForm({ 'rx-search': item.name });
  } else if (action === 'diagnosis' && canDiagnose(state.currentUser)) {
    if (!newDiagnosis(item.code)) return false;
    fillDraftForm({ 'dx-certainty': 'Suspected' });
  } else return false;
  if (!dialog.open) return false;
  const source = item.transcript ? `<details class="visit-source"><summary>${h(t('Transcript'))}</summary><p>${h(item.transcript)}</p></details>` : '';
  dialog.querySelector('.dialog-body')?.insertAdjacentHTML('afterbegin', `<div class="feedback" data-ai-command>${h(t('AI-generated draft. Check it against the record before using it.'))} ${item.quote ? h(item.quote) : ''}${source}${visitChecks(item.checks)}</div>`);
  return true;
}

// Only called on a user's click on a proposal, never on arrival of a model reply.
async function runChatAction(proposal, turn, chart, active) {
  const ready = () => active() && !dialog.open && !saving && !privacy.ending && !document.hidden &&
    !document.documentElement.hasAttribute('data-staff-screen') && !(state.module === 'admin' && admin.editing) &&
    (!chart.patientId || (chartPatientId() === chart.patientId && record()?.patient.id === chart.patientId && !record().restricted &&
      (state.encounterId === 'all' ? null : state.encounterId ?? null) === chart.encounterId));
  if (!ready()) return false;
  const values = Object.fromEntries(proposal.values.map(({ field, value }) => [field, value]));
  const target = proposal.action === 'open' ? values.target : '';
  if (target.startsWith('page:') || target.startsWith('tab:') || target.startsWith('admin:') || target.startsWith('specialty:')) {
    const [area, id] = target.split(':');
    if (area === 'admin') {
      state.module = 'admin';
      Object.assign(admin, { view: id, userId: null, editing: null });
      if (id === 'settings') loadAiUsage();
    } else if (area === 'specialty') {
      if (!chart.patientId || !specialtyGroups(state.currentUser, record()).some(([key]) => key === id)) return false;
      setCareView('specialties');
      state.specialtyGroup = id;
    } else {
      if (area === 'tab' && (!chart.patientId || id === 'icu' && !hasIntensiveCare(person(), state.orIcu?.icu))) return false;
      setCareView(id);
    }
    state.feedback = null;
    render();
    return true;
  }
  if (target === 'search') { showOpenPatient(); return dialog.open; }
  if (target === 'care-teams') {
    if (['discharged', 'unfinished'].includes(state.patientStatus)) state.patientStatus = 'current';
    setCareView('patients');
    render();
    const section = root.querySelector('.care-team-settings');
    if (!section) return false;
    section.open = true;
    section.querySelector('summary').focus();
    section.scrollIntoView({ block: 'center' });
    return true;
  }
  if (target === 'new-team') { showTeamEditor(''); return dialog.open; }
  if (target === 'register') { showRegister(); return dialog.open; }
  if (!chart.patientId || state.role !== 'clinician') return false;
  // Use the same complete chart as the normal editor. Never replay a delayed click on another visit.
  if (proposal.action !== 'show-view' && record().deferredHistory && (!await expandHistory() || !ready())) return false;
  switch (proposal.action) {
    case 'open': {
      if (target.startsWith('score:')) {
        showScore(target.slice('score:'.length));
        break;
      }
      switch (target) {
        case 'new-task': taskDialog(); break;
        case 'care-assignment': showCareAssignment(chart.patientId); break;
        case 'temporary-access': showAccessGrant(); break;
        case 'scores': showScores(); break;
        case 'forms': showForms(); break;
        case 'vitals': showVitals('now'); break;
        case 'catalogue': showNewOrder(); break;
        case 'labs': showOrder({ timing: 'now', priority: 'routine' }); break;
        case 'imaging': showImagingComposer(); break;
        case 'referral':
          if (!record().encounters.length) return false;
          handleReferralClick({ dataset: { action: 'new-referral' } }, referralContext());
          break;
        case 'entry': showNoteComposer(); break;
        case 'prescription': showPrescription(); break;
        case 'diagnosis': newDiagnosis(); break;
        case 'transport': showTransports(); break;
        default: {
          const error = reviewRegistration(target);
          if (error) return error;
        }
      }
      break;
    }
    case 'show-view': showChatView(values); return true;
    case 'compare': toggleCompare(values.enabled === 'true'); render(); return true;
    case 'task': taskDialog(); fillDraftForm(values); break;
    case 'refer':
      if (!record().encounters.length) return false;
      handleReferralClick({ dataset: { action: 'new-referral' } }, referralContext());
      fillDraftForm(values);
      break;
    case 'order-imaging': {
      const { study, ...fields } = values;
      showImagingComposer(study);
      fillDraftForm(fields);
      break;
    }
    case 'order-lab': {
      const testIds = proposal.values.filter(item => item.field === 'testIds').flatMap(item => model.orderGroups.find(panel => 'panel:' + panel.id === item.value)?.testIds || [item.value]);
      showOrder({ type: 'order', testIds, timing: values.timing || 'now', priority: values.priority || 'routine' });
      break;
    }
    case 'prescribe': showPrescription(values.drugId, null, false, false, { indication: values.indication }); break;
    case 'new-note': {
      // Preserve the clinician's unfinished entry. Never overwrite a restored draft.
      if (newNoteDraft(state.patientId, composerEncounterId(record(), null, state.encounterId))) return false;
      showNoteComposer(values.kind, null, null, values['note-body']);
      break;
    }
    case 'add-diagnosis': newDiagnosis((values.code || '').toUpperCase()); break;
    case 'book-transport': showTransports(); fillDraftForm(values); break;
    default: return false;
  }
  if (!dialog.open) return false;
  const notice = target ? t('Opened by Eia for review. Check the patient and all fields before confirming.')
    : t('Prepared by AI from “{request}”. Check every field before saving.', { request: turn.question });
  const steps = target ? `<details><summary>${h(t('Eia’s instructions'))}</summary>${richText(turn.result.message)}</details>` : '';
  dialog.querySelector('.dialog-body')?.insertAdjacentHTML('afterbegin', `<div class="feedback" data-ai-command><span role="status">${h(notice)}</span>${steps}</div>`);
  return true;
}
// An explicit opening updates the shortcuts immediately. A render after changing
// hospitals must never add the previously displayed patient to the new hospital.
function rememberChart(id) {
  state.lastChartPatientId = id;
  state.recentChartIds = recentChartIds(state.recentChartIds, id, recordsById);
}
function selectPatient(id, encounterId = null, tab = 'chart') {
  if (!recordsById.has(id)) return;
  if (!canUseWorkspace(state.currentUser, 'clinician')) return;
  if (dialog.open && !allowClinicalNavigation()) return;
  state.role = 'clinician';
  if (dialog.open) { preserveNoteDraft(); closeDialog(true); }
  state.sidebarOpen = false; document.body.classList.remove('navigation-open');
  state.patientId = id; setCareView(tab); state.encounterId = chartEncounterId(record()); state.eventFilter = 'all'; state.compare = false; state.range = 'admission';
  rememberChart(id);
  // SIM13 0S4 (user decision): opening a chart keeps the user's selected unit; the patient's ward shows in the header.
  if (encounterId) selectEncounter(encounterId);
  state.documentSearch = '';
  state.encounterFiltersOpen = false;
  state.feedback = null; announce(t('Opened {patient}’s shared patient chart.', { patient: person().name })); render();
  window.scrollTo(0, 0);
}
// Chart access log: staff outside the care team and unit give a reason first, once while that access lasts (accessGiven).
// Logging does not reload the workspace. `anonymous`: opened from a bed that shows no patient, so the question names the bed.
let chartNavigation = 0;
let chartOpening;
function clearChartOpening(opening = chartOpening) {
  if (!opening || opening !== chartOpening) return;
  clearTimeout(opening.timer);
  opening.status.remove();
  chartOpening = null;
}
function clearStaleChartOpening() {
  if (chartOpening && !chartOpening.current()) clearChartOpening();
}
function showChartOpening(args, current) {
  const status = document.createElement('div');
  status.id = 'chart-opening-status';
  status.setAttribute('role', 'status');
  (dialog.open ? dialog : document.body).append(status);
  const opening = chartOpening = { args, current, status };
  opening.timer = setTimeout(() => {
    if (current()) status.textContent = t('Opening patient chart…');
    else clearChartOpening(opening);
  }, 250);
  return () => clearChartOpening(opening);
}
function openChart(id, reason = null, anonymous = false, encounterId = null, fresh = false, studyOrder = null, afterOpen = null) {
  const directory = () => currentDialog?.directory?.patient.id === id ? currentDialog.directory
    : patientPage?.session === privacy.id ? patientPage.entries?.get(id) : null;
  const target = recordsById.get(id) || directory();
  if (!target || saving) return;
  const args = [id, reason, anonymous, encounterId, fresh, studyOrder, afterOpen];
  if (chartOpening?.current() && args.every((value, i) => value === chartOpening.args[i])) return;
  const selection = target.directoryOnly ? 'patient=' + encodeURIComponent(id) : '';
  if (dialog.open && hasUnsavedDocumentation()) {
    if (!allowClinicalNavigation()) return;
    preserveNoteDraft(); closeDialog(true);
  }
  clearChartOpening();
  const navigation = ++chartNavigation;
  const previous = [state.patientId, state.module, state.careView, privacy.id, privacy.revision];
  const current = () => navigation === chartNavigation && !saving && !privacy.ending &&
    [state.patientId, state.module, state.careView, privacy.id, privacy.revision].every((value, i) => value === previous[i]);
  if (!reason && !target.accessGiven && (target.restricted || needsAccessReason(state.currentUser, target, careContext()))) {
    // SIM12 1D1: the patient may have arrived in the user's unit since this page loaded; ask for a reason only on current data.
    if (!fresh) {
      const generation = dialogGeneration;
      const selected = currentDialog?.directory;
      const valid = () => current() && generation === dialogGeneration && selected === currentDialog?.directory;
      const finish = showChartOpening(args, valid);
      api(target.restricted ? `workspace?checkAccess=${encodeURIComponent(id)}${selection ? '&' + selection : ''}` : 'workspace').then(data => {
        if (!valid()) return;
        if (target.directoryOnly && (directory() !== target || !root.querySelector('#patient-search'))) return;
        if (data.restricted) {
          if (!privacy.accept(data.session)) return;
        } else applyWorkspace(data);
        openChart(id, null, anonymous, encounterId, true, studyOrder, afterOpen);
      }).catch(error => {
        if (!current() || generation !== dialogGeneration) return;
        if (selected && showError(error)) return;
        feedback(error.message, true); render();
      }).finally(finish);
      return;
    }
    openDialog('Reason for access', accessReasonForm(target.patient, anonymous ? locationText(target.patient) : null) + (anonymous ? '' : namesakeBadge(target.patient)),footer('access-form', 'Open chart', anonymous ? '' : stayAction(true)), 'Chart access'); const form = dialog.querySelector('#access-form');
    form.dataset.encounter = encounterId || '';
    if (target.directoryOnly) currentDialog.directory = target;
    if (studyOrder) form.dataset.studyOrder = studyOrder;
    return;
  }
  if (reason) closeDialog();
  const tab = encounterId || studyOrder ? 'chart' : preferences().chartTab || 'chart';
  const open = () => {
    selectPatient(id, encounterId, tab);
    if (state.patientId !== id || dialog.open || (encounterId && state.encounterId !== encounterId)) return;
    if (studyOrder) openCatalogueOrder(studyOrder);
    else afterOpen?.();
  };
  const path = 'patients/' + encodeURIComponent(id) + '/access';
  const details = encounterId || studyOrder || afterOpen;
  const full = { 'X-EHR-Chart-Sections': historyParts.join(',') };
  // Resolve direct links to older visits or tasks before selecting the encounter.
  // Never run an action against a different chart after navigation.
  if (target.restricted || (details && target.deferredHistory)) {
    const generation = dialogGeneration;
    const valid = () => current() && generation === dialogGeneration &&
      (target.directoryOnly ? Boolean(reason) || directory() === target : recordsById.get(id) === target);
    const finish = showChartOpening(args, valid);
    const request = target.restricted
      ? api(path, { reason }).then(() => valid() && api(selection ? 'workspace?' + selection : 'workspace', undefined, 'GET', details ? full : {}))
      : api(path, { reason }, 'POST', { ...full, 'X-EHR-Chart-Only': '1' });
    request.then(data => {
      if (!data || !valid()) return;
      if (target.restricted) applyWorkspace(data);
      else if (!applyChart(data)) return;
      if (!recordsById.get(id)?.restricted) open();
    }).catch(error => { if (current() && generation === dialogGeneration) { feedback(error.message, true); render(); } }).finally(finish);
    return;
  }
  open();
  const revision = privacy.revision;
  const version = chartVersions.get(id);
  const headers = records.length > pageSize || target.deferredHistory ? { 'X-EHR-Chart-Only': '1', ...(version ? { 'X-EHR-Chart-Version': version } : {}) } : {};
  const opening = api(path, { reason }, 'POST', headers);
  pendingOpenings.add(opening);
  opening.then(data => {
    if (historyLoad?.chart === target || navigation !== chartNavigation) return;
    if (!data.record || data.unchanged || recordsById.get(id) !== target || state.patientId !== id || revision !== privacy.revision || saving || dialog.open) return;
    // The access receipt can arrive after the clinician has opened a card
    // or switched tabs. Let the next poll update a busy or expanded chart.
    if (workspaceBusy() || !patientHeaderShown() || missingHistory(data.record).length || documentPage) {
      invalidateWorkspace();
      return;
    }
    const restore = readingPosition();
    if (applyChart(data)) { render(); restore(); }
  }).catch(error => { feedback(error.message, true); render(); }).finally(() => pendingOpenings.delete(opening));
  return true;
}
function showPatientMedications(id, initial) {
  if (!openChart(id)) return;
  if (initial && Object.hasOwn(initial, 'encounterId')) selectEncounter(initial.encounterId || 'all');
  state.careView = 'medications';
  render();
  if (initial?.startAt) showPrescription(null, null, false, false, initial);
}
async function showAccessLog(patientId) {
  const patient = records.find(item => item.patient.id === patientId)?.patient;
  if (!patient) return;
  const identity = patientIdentity(patient);
  openDialog('Access log', `${identity}<p class="empty">${h(t('Loading the access log…'))}</p>`, undefined, 'Patient details');
  const generation = dialogGeneration;
  let body;
  try { const data = await api('admin/audit?' + new URLSearchParams({ patient: patientId, types: 'access' })); body = accessLogTable(data.entries, stamp, data.next); }
  catch (error) { body = `<p class="dialog-error" role="alert">${h(t(error.message))}</p>`; }
  if (generation === dialogGeneration) dialog.querySelector('.dialog-body').innerHTML = identity + body;
}

root.addEventListener('submit', event => {
  if (event.target.id === 'admin-field-form') { event.preventDefault(); saveAdminField(event.target); return; }
});

root.addEventListener('change', async event => {
  if (event.target.id === 'staff-lab-route') { state.staffLabRoute = event.target.value; render(); return; }
  if (['audit-user', 'patients-of'].includes(event.target.id) && !event.target.value && root.querySelector(`#${event.target.id}-search`)?.value.trim()) return;
  if (handleCalendarNavigation(event, 'medication-calendar', next => { state.medDate = next.date; render(); })) return;
  if (event.target.id === 'audit-workspace') {
    showAudit({ ...admin.audit, area: event.target.checked ? 'access' : 'direct' });
    render();
    root.querySelector('#audit-workspace')?.focus();
    return;
  }
  if (['admin-user-role', 'admin-user-access', 'audit-user', 'audit-patient', 'audit-area'].includes(event.target.id)) {
    const id = event.target.id;
    if (id.startsWith('audit-')) showAudit({ ...admin.audit, [id.slice(6)]: event.target.value });
    else { admin[id === 'admin-user-role' ? 'role' : 'access'] = event.target.value; admin.page = 0; }
    render();
    root.querySelector('#' + id + (id === 'audit-user' ? '-search' : ''))?.focus();
    return;
  }
  const visitFilter = { 'encounter-specialty': 'place', 'encounter-type': 'type', 'encounter-period': 'years', 'encounter-sort': 'oldestFirst' }[event.target.id];
  if (visitFilter) { state.encounterFilters[visitFilter] = visitFilter === 'years' ? Number(event.target.value) : visitFilter === 'oldestFirst' ? event.target.value === 'oldest' : event.target.value; render(); reopenVisits('#' + event.target.id); root.querySelector('#' + event.target.id)?.focus(); return; }
  if (!['date-range', 'lab-group', 'ward-filter', 'patients-of', 'patient-field', 'patient-status', 'document-kind', 'document-encounter'].includes(event.target.id)) return;
  if (event.target.id === 'document-kind') state.documentKind = event.target.value;
  if (event.target.id === 'document-encounter') selectEncounter(event.target.value);
  if (event.target.id === 'patient-field') state.patientField = event.target.value;
  if (event.target.id === 'patient-status') state.patientStatus = event.target.value;
  if (event.target.id === 'patients-of') state.patientsOf = event.target.value;
  if (event.target.id === 'ward-filter') {
    const wardId = event.target.value;
    const cover = state.currentUser.wardCover;
    // Browsing another board can end a shift. Only the confirmed sidebar action starts one.
    if (cover && wardId !== cover.wardId) {
      try {
        const data = await api('session/cover', { wardId: null }, 'POST');
        if (!privacy.accept(data.session)) return;
        state.lastChartPatientId = null;
        applyWorkspace(data);
      } catch (error) {
        feedback(t(error.message), true);
        render();
        return;
      }
    }
    selectWard(wardId);
    if (state.taskScope === 'ward') resetTaskFilters(wardById(wardId)?.label);
    render();
    return;
  }
  if (event.target.id === 'date-range') state.range = event.target.value;
  if (event.target.id === 'lab-group') state.group = event.target.value;
  render();
});
root.addEventListener('input', event => {
  if (event.target.id === 'admin-user-search') {
    admin.search = event.target.value; admin.page = 0;
    const caret = event.target.selectionStart;
    render();
    root.querySelector('#admin-user-search')?.focus();
    root.querySelector('#admin-user-search')?.setSelectionRange(caret, caret);
    return;
  }
  if (event.target.id === 'patient-search') {
    state.patientSearch = event.target.value;
    myPatients(true);
    return;
  }
  if (event.target.id !== 'document-search') return;
  state.documentSearch = event.target.value;
  if (missingHistory().length) {
    const list = root.querySelector('#document-list');
    list.innerHTML = historyStatus();
    expandHistory(['notes', 'visits']).then(loaded => { if (loaded) renderDocumentList(); });
  } else renderDocumentList();
});
const localChartActions = new Set([
  'open-sidebar', 'close-sidebar', 'toggle-sidebar', 'open-patient', 'favourite-patients', 'patient-details',
  'profile', 'administration', 'choose-unit', 'choose-workspace', 'role-switch',
  'document-filters', 'clear-document-filters',
]);
function usesLoadedChart(target) {
  if (localChartActions.has(target.dataset.action) || target.matches('[popovertarget],[data-ai-toggle]')) return true;
  if (target.matches('[data-care],[data-module],[data-patient],[data-event-filter],[data-med-view],[data-orders="new"]')) return true;
  if (target.matches('[data-nu-tab],[data-nu-mode],[data-nu-range],[data-nu-shift],[data-nu-track],[data-nu-cursor],[data-nu-plan-ahead]')) return true;
  if (target.dataset.timelineToggle) {
    // Omitted notes and reports have no timeline entry. An entry that is
    // present may still need a visit label, lab values or its addenda.
    const history = record().deferredHistory;
    return target.getAttribute('aria-expanded') === 'true' || target.hasAttribute('data-medication-day')
      || !(history.visits || history.labs || history.addenda);
  }
  return state.module === 'lab' && target.matches(
    '[data-order],[data-order-favorite],[data-lab-trend],[data-lab-group],[data-action="lab-abnormal"],[data-action="compare"],[data-source],[data-text-result]');
}
async function handleClick(event) {
  if (handleCalendarNavigation(event, 'medication-calendar', next => { state.medDate = next.date; render(); })) return;
  if (event.target.closest('[data-feedback]')) { dismissFeedback(); return; }
  const target = event.target.closest('button, [data-source]');
  if (!target) return;
  if (target.dataset.action === 'load-history') {
    historyLoad = null;
    if (missingHistory().length) return render();
    target.disabled = true;
    if (await expandHistory()) render();
    else target.disabled = false;
    return;
  }
  if (target.dataset.action === 'older-documents' && documentPage) {
    loadDocuments(documentPage);
    target.disabled = true;
    return;
  }
  if (target.dataset.keyResult) {
    const history = record()?.deferredHistory;
    if ((history?.labs || history?.visits) && !await expandHistory(['labs', 'visits'])) return;
    if (target.isConnected && !dialog.open && patientHeaderShown()) showLabTrend(target.dataset.keyResult);
    return;
  }
  // Navigation and controls backed by the current view need no extra history.
  // Clinical actions (including composing a summary) still need complete inputs.
  // Never replay a command or replace a dialog when an outstanding read ends.
  if (record()?.deferredHistory && patientHeaderShown() && root.contains(target) && !dialog.open &&
      !usesLoadedChart(target)) {
    if (!await expandHistory() || !target.isConnected || dialog.open || !patientHeaderShown()) return;
  }
  if (target.dataset.earlierStays) return toggleStays(target);
  if (target.dataset.moreStays) return loadEarlierStays(target);
  if (target.hasAttribute('data-patient-page')) { searchPage(Number(target.dataset.patientPage), patientPage.ward, patientPage.cursors); render(); return; }
  if (target.dataset.removeShortcut) return removeShortcut(target);
  if (target.hasAttribute('data-recent-page')) {
    showRecentPage(Number(target.dataset.recentPage));
    if (target.disabled) dialog.querySelector('.recent-pages button:enabled')?.focus({ preventScroll: true });
    return;
  }
  if (target.dataset.clinicalWork) { showClinicalWork(target.dataset.clinicalWork); return; }
  if (allocationClick(target, referralContext()) || handleReferralClick(target, referralContext())) return;
  if (target.dataset.reviewCall) return reviewTheatreAlert(state.tasks.find(item => item.id === target.dataset.reviewCall));
  if (target.dataset.taskComplete) {
    const task = state.tasks.find(item => item.id === target.dataset.taskComplete), outcome = dialog.open ? dialog.querySelector('#task-outcome') : null;
    if (taskNeedsOutcome(task) && !outcome) return showTaskOutcome(task);
    if (outcome && !outcome.value.trim()) { showError('Record the outcome of this high-priority task.'); outcome.focus(); return; }
    if (dialog.querySelector('[data-clinical-task]')) closeDialog();
    updateTask(target.dataset.taskComplete, 'complete', outcome?.value.trim());
    return;
  }
  if (target.dataset.taskReopen) { updateTask(target.dataset.taskReopen, 'reopen'); return; }
  if (target.dataset.scheduleMode) {
    if (target.dataset.scheduleMode === 'resources' && state.scheduleMode !== 'resources' && state.schedule) {
      state.schedule.resourceDate = state.schedule.date;
    }
    state.scheduleMode = target.dataset.scheduleMode;
    render();
    return;
  }
  if (target.dataset.rxPick) { pickRxDrug(target.dataset.rxPick); return; }
  if (target.dataset.rxDose) { const input = dialog.querySelector('#rx-dose'); input.value = doseInputText(target.dataset.rxDose); input.dispatchEvent(new Event('change', { bubbles: true })); return; }
  // X31: the organisation's standard correction scale in one click; the prescriber may still adjust it.
  if (target.dataset.rxScale) { dialog.querySelector('#rx-scale').value = target.dataset.rxScale; const input = dialog.querySelector('#rx-dose'); input.value = model.correctionDoseText; input.dispatchEvent(new Event('change', { bubbles: true })); return; }
  if (target.dataset.addAdditive !== undefined) { dialog.querySelector('#rx-additives').insertAdjacentHTML('beforeend', additiveRow()); dialog.querySelector('#rx-additives [data-additive-row]:last-child [data-additive]').focus(); return; }
  if (target.dataset.removeAdditive !== undefined) { target.closest('[data-additive-row]').remove(); checkPrescription(); dialog.querySelector('[data-add-additive]').focus(); return; }
  if (target.dataset.openChart) { openChart(target.dataset.openChart); return; }
  if (target.dataset.edRef) {
    openDialog('Reason for access', accessReasonForm({ id: '' }, target.textContent.trim()), footer('access-form', 'Open chart'), 'Chart access');
    dialog.querySelector('#access-form').dataset.edRef = target.dataset.edRef;
    return;
  }
  if (target.dataset.adminView || target.dataset.adminGroup) {
    const view = target.dataset.adminView || target.dataset.adminGroup;
    if (view === 'audit') showAudit();
    else Object.assign(admin, { view, userId: null, editing: null });
    if (admin.view === 'settings') loadAiUsage();
    render(); return;
  }
  if (target.dataset.adminUser) { Object.assign(admin, { userId: target.dataset.adminUser, editing: null }); render(); scrollTo(0, 0); return; }
  if (target.dataset.adminPage) { admin.page += Number(target.dataset.adminPage); render(); return; }
  if (target.dataset.adminEdit) { admin.editing = target.dataset.adminEdit; render(); (root.querySelector('#admin-field-value-search') || root.querySelector('#admin-field-value'))?.focus(); return; }
  if (target.dataset.auditEntry) { showAuditEntry(target.dataset.auditEntry); return; }
  if (target.dataset.assignCare) { showCareAssignment(target.dataset.assignCare); return; }
  if (target.dataset.editTeam !== undefined) { showTeamEditor(target.dataset.editTeam); return; }
  if (target.dataset.newNote) { showNoteComposer(target.dataset.newNote); return; }
  if (target.dataset.note) { showNote(target.dataset.note); return; }
  if (target.hasAttribute('data-note-save-draft')) { saveNote('Draft'); return; }
  // SIM12 0O7: a patient with no visit yet: keep the typed note, start the visit, then reopen the note in it.
  if (target.hasAttribute('data-note-start-visit')) { const kind = dialog.querySelector('#note-kind').value; preserveNoteDraft(); showVisit(() => showNoteComposer(kind)); return; }
  // The first press asks what needs correcting; the second sends the note back to its author as a draft.
  if (target.dataset.returnNote) {
    const note = record().notes.find(item => item.id === target.dataset.returnNote), field = dialog.querySelector('#note-return-field'), reason = dialog.querySelector('#note-return-reason');
    if (!note?.canSign || !field) return;
    if (field.hidden) { field.hidden = false; reason.required = true; reason.focus(); return; }
    if (!reason.reportValidity()) return;
    saveChange('notes/' + encodeURIComponent(note.id) + '/return', { expectedVersion: note.version, reason: reason.value }, 'Note returned to its author for correction.', { errorId: 'note-sign-error' });
    return;
  }
  if (target.dataset.signNote) {
    const note = record().notes.find(item => item.id === target.dataset.signNote);
    if (note?.canSign && documentAccessLevel(state.currentUser, note.kind) === 'write') saveChange('notes/' + encodeURIComponent(note.id) + '/sign', { expectedVersion: note.version }, 'Entry signed.', { errorId: 'note-sign-error', afterSave: () => showNote(note.id) });
    return;
  }
  if (target.dataset.taskConsult) { showNoteComposer('consultation'); return; }
  // An own draft is finished as written or deleted (voided) from the note view; editing stays one click away.
  if (target.dataset.noteFinish || target.dataset.noteVoid) {
    const note = record().notes.find(item => item.id === (target.dataset.noteFinish || target.dataset.noteVoid));
    if (!note?.canEdit || note.status !== 'Draft') return;
    if (target.dataset.noteVoid) saveChange('notes/' + encodeURIComponent(note.id) + '/void', { expectedVersion: note.version }, 'Draft deleted.', { errorId: 'note-sign-error' });
    else saveChange('notes/' + encodeURIComponent(note.id), { body: note.body, status: 'Signed', expectedVersion: note.version }, 'Entry signed.', { method: 'PUT', errorId: 'note-sign-error', afterSave: () => showNote(note.id) });
    return;
  }
  if (target.dataset.editNote || target.dataset.noteCorrect) {
    const note = record().notes.find(item => item.id === (target.dataset.editNote || target.dataset.noteCorrect));
    if (note?.canEdit) showNoteComposer(note.kind, note);
    return;
  }
  if (target.dataset.noteMove) { showNoteMove(target.dataset.noteMove); return; }
  if (target.dataset.noteError) { showNoteError(target.dataset.noteError); return; }
  if (target.dataset.noteInsert) { insertNoteText(target.dataset.noteInsert === 'vitals' ? todaysVitalsText(record(), t) : todaysResultsText(record(), t)); return; }
  if (target.dataset.noteCopy) { copyPreviousEntry(); return; }
  if (target.dataset.noteCompile) { for (const box of dialog.querySelectorAll('[data-note-item]:checked')) { insertNoteText(noteCompiled[box.dataset.noteItem].text); box.checked = false; } return; }
  if (target.matches('[data-profile-add-phrase],[data-profile-delete-phrase]')) { editProfilePhrases(target.form, target); return; }
  if (target.dataset.phraseSave) { savePhrase(); return; }
  if (target.dataset.phraseDelete) { savePhrase(target.dataset.phraseDelete); return; }
  if (target.dataset.noteAddendum || target.dataset.noteAppend) { showNoteAddendum(target.dataset.noteAddendum || target.dataset.noteAppend); return; }
  if (target.dataset.noteHistory || target.dataset.noteReview) { showNoteHistory(target.dataset.noteHistory || target.dataset.noteReview); return; }
  if (target.dataset.history) { showNoteHistory(target.dataset.history, target.dataset.historyType || 'event', target.dataset.historyPatient || state.patientId); return; }
  if (target.dataset.editDetail) { if (target.dataset.editDetail === 'allergies') showAllergies(); else showPatientDetails(target.dataset.editDetail); return; }
  if (target.dataset.allergiesCancel !== undefined) { if (dialogParents.length) backDialog(); else closeDialog(); return; }
  if (target.dataset.detailCancel) { showPatientDetails(null, target.dataset.detailCancel); return; }
  if (target.dataset.addRow) {
    const list = dialog.querySelector(`[data-list="${target.dataset.addRow}"]`);
    list.insertAdjacentHTML('beforeend', listRow(target.dataset.addRow));
    list.lastElementChild.querySelector('input').focus();
    return;
  }
  if (target.dataset.removeRow !== undefined) {
    const row = target.closest('.list-row'), list = row.parentElement, field = list.dataset.list;
    row.remove();
    dialog.querySelector(`[data-add-row="${field}"]`).focus();
    return;
  }
  if (target.dataset.revertRevision) {
    const revision = historyEntries.get(target.dataset.revertRevision);
    if (!revision?.canRevert) return;
    const previous = revision.before;
    const cancelledOrders = revision.action === 'encounter.admitted' ? openOrdersOf(revision.patientId, revision.entityId) : [];
    const ordersBlock = cancelledOrders.length ? `<div class="reversal-preview"><div class="eyebrow">${h(t('Open orders of this admission'))}</div><ul>${cancelledOrders.map(item => `<li>${r(item.label)} · ${r(item.status)}</li>`).join('')}</ul><label class="check-row"><input type="checkbox" id="revert-orders" required/>${h(t('Cancel these orders with the admission.'))}</label></div>` : '';
    openDialog('Reverse this change?', `<p class="small">${h(t("Reverse"))} <strong>${revisionTitle(revision)}</strong> (${h(revision.id)}${h(t(")? A new audit revision will record the reversal."))}</p>${previous ? `<div class="reversal-preview"><div class="eyebrow">${h(t("Previous saved version"))}</div>${patientDetailTypes.includes(revision.entityType) ? `<p>${patientDetailHtml(revision.entityType, previous)}</p>` : `<strong>${r(previous.title || previous.label || (previous.drugId ? medicationLine(previous) + ' · ' + recordText(previous.status) : ''))}</strong>${previous.body ? richText(previous.body) : `<p>${h(previous.drugId ? '' : JSON.stringify(previous, null, 2))}</p>`}`}</div>` : `<p class="small muted">${h(t(revision.entityType === 'medication' ? 'The prescription will be marked as entered in error. If it replaced an earlier prescription, that one becomes current again.' : ['homeMedication', 'infusion'].includes(revision.entityType) ? 'The entry will be marked as entered in error. Its content remains in the history.' : 'A newly created note will be voided, or a new order cancelled. Its original content remains in the history.'))}</p>`}${ordersBlock}`, `${cancel()}<button class="primary-button" data-revert-confirm="${h(revision.id)}">${h(t("Confirm reversal"))}</button>`, 'Review reversal');
    return;
  }
  if (target.dataset.revertConfirm) {
    const orders = dialog.querySelector('#revert-orders');
    if (orders && !orders.checked) { orders.reportValidity(); return; }
    saveChange('revisions/' + encodeURIComponent(target.dataset.revertConfirm) + '/revert', orders ? { confirmOrders: true } : {}, 'Change reversed. Both versions remain in the audit history.'); return; }
  if (target.dataset.role) {
    if (!canUseWorkspace(state.currentUser, target.dataset.role)) return;
    state.role = target.dataset.role; setCareView(defaultDestination(state.currentUser, state.role)); state.feedback = null; closeDialog(); state.sidebarOpen = false; document.body.classList.remove('navigation-open'); render(); root.querySelector('[data-action=choose-workspace]')?.focus(); return;
  }
  if (target.dataset.staffItem) { showStaffItem(target.dataset.staffItem, target.dataset.staffPatient); return; }
  if (handleLabClick(target, labContext())) return;
  if (target.dataset.timelineToggle) {
    const source = careEvents().find(item => item.id === target.dataset.timelineToggle), row = target.closest('[data-timeline-event]');
    if (!source || !row) return;
    const key = `${state.patientId}|${source.id}`, open = !(state.timelineOpen?.[key]);
    (state.timelineOpen ||= {})[key] = open;
    target.setAttribute('aria-expanded', String(open));
    const detail = row.querySelector('.chronology-detail');
    detail.hidden = !open;
    if (!target.dataset.medicationDay) detail.innerHTML = open ? timelineDetail(source, record().notes.find(note => note.id === source.noteId)) : '';
    return;
  }
  if (target.dataset.careEvent) { showCareEvent(target.dataset.careEvent); return; }
  if (target.dataset.encounter) { selectEncounter(target.dataset.encounter); render(); return; }
  if (target.dataset.eventFilter) { state.eventFilter = target.dataset.eventFilter; render(); return; }
  if (target.dataset.editOrder) {
    const order = selectedOrders().find(item => item.id === target.dataset.editOrder && item.status === 'ordered');
    if (!order) return;
    const workflow = patientLabWorkflow(record(), state).byOrder.get(order.id);
    if (workflow?.status !== 'Awaiting collection') return;
    showOrder(order, order); return;
  }
  if (target.dataset.action === 'liver-trends') { showChatView({ view: 'liver' }); return; }
  if (target.dataset.textResult) {
    const result = state.labById.get(target.dataset.textResult);
    if (result?.patientId === state.patientId) openDialog('Lab results', patientIdentity() + resultDetail(result, labContext()));
    return;
  }
  if (target.dataset.source) { showSource(target.dataset.source); return; }
  if (target.dataset.module) { if (state.role === 'clinician' || state.module === 'admin') state.module = 'care'; state.careView = 'chart'; state.feedback = null; render(); return; }
  if (target.dataset.care) { if (!navigationFor(state.currentUser, state.role).some(link => link.id === target.dataset.care) && state.role !== 'clinician') return; setCareView(target.dataset.care); state.feedback = null; state.sidebarOpen = false; document.body.classList.remove('navigation-open'); render(); if (mobileSidebar()) root.querySelector('[data-action=open-sidebar]')?.focus(); return; }
  if (target.dataset.favourite) { const [kind, id] = target.dataset.favourite.split('|'); toggleFavourite(kind, id); return; }
  if (target.dataset.patient) { openChart(target.dataset.patient, null, 'anonymous' in target.dataset, target.dataset.patientEncounter); return; }
  if (target.dataset.accessLog) { showAccessLog(target.dataset.accessLog); return; }
  if (target.dataset.ward) { state.wardMode = target.dataset.ward; render(); return; }
  if (target.dataset.labGroup) {
    const group = target.dataset.labGroup, rows = target.closest('tbody').rows;
    const collapsed = state.labCollapsed[group] = !state.labCollapsed[group];
    if (!collapsed && rows.length === 1) return render();
    target.setAttribute('aria-expanded', String(!collapsed));
    for (const row of [...rows].slice(1)) row.hidden = collapsed;
    return;
  }
  if (target.dataset.labTrend) { const id = target.dataset.labTrend; state.labTrends = id === 'none' ? [] : state.compare ? [id] : state.labTrends.includes(id) ? state.labTrends.filter(value => value !== id) : [...state.labTrends, id]; state.labTrend = state.labTrends.at(-1) || 'none'; render(); return; }
  if (target.dataset.order) { showOrder({ ...(target.dataset.order === 'new' ? {} : { panelId: target.dataset.order }), timing: 'now', priority: 'routine' }); return; }
  if (target.dataset.orderFavorite) { showOrder({ testIds: labFavorites().find(item => item.id === target.dataset.orderFavorite)?.testIds || [], timing: 'now', priority: 'routine' }); return; }
  if (target.dataset.orderTab) {
    orderTab = target.dataset.orderTab;
    dialog.querySelector('#order-lab-route').value = orderTab === 'all' ? 'in-house' : '';
    orderQuery = ''; dialog.querySelector('#order-search').value = '';
    dialog.querySelector('#order-group').replaceChildren();
    renderOrder(true);
    return;
  }
  if (target.dataset.addTests) { setOrderTests(target.dataset.addTests.split(' '), target.getAttribute('aria-pressed') !== 'true'); return; }
  if (target.dataset.removeTest) { setOrderTests(target.dataset.removeTest.split(' '), false); return; }
  if (target.dataset.deleteFavorite) { saveFavorites(labFavorites().filter(item => item.id !== target.dataset.deleteFavorite)); return; }
  if (target.dataset.med || target.dataset.recentMed) { showMedication(target.dataset.med || target.dataset.recentMed); return; }
  if (target.dataset.homeMed) { showHomeMedication(target.dataset.homeMed); return; }
  if (target.dataset.import) { showImport(target.dataset.import); return; }
  if (target.dataset.stopHome) { if (revealMedicationAction('stop', target)) stopHomeMedication(target.dataset.stopHome); return; }
  if (target.dataset.holdHome) {
    if (!revealMedicationAction('hold', target)) return;
    const reason = dialog.querySelector('#rx-stop-reason').value.trim(), notice = dialog.querySelector('#rx-stop-error');
    if (!reason) { notice.textContent = t('Enter a reason for withholding this medicine.'); notice.hidden = false; return; }
    saveChange('home-medications/' + encodeURIComponent(target.dataset.holdHome) + '/hold', { reason }, 'Home medicine withheld in hospital.', { errorId: 'rx-stop-error' });
    return;
  }
  if (target.dataset.resumeHome) {
    // Resuming a withheld home medicine opens the prescription form with its home dose when it is not prescribed in hospital.
    const item = record().homeMedications.find(entry => entry.id === target.dataset.resumeHome), prescribed = record().medications.some(med => model.isCurrentMedication(med) && med.drugId && med.drugId === item?.drugId);
    const restart = medicationChart.restartValues(target.dataset.resumeHome);
    saveChange('home-medications/' + encodeURIComponent(target.dataset.resumeHome) + '/resume', restart, 'Home medicine no longer withheld.', { errorId: 'rx-stop-error', afterSave: () => { if (item?.drugId && !prescribed && !model.homePending(restart.from ? restart : item)) showPrescription(item.drugId, null, false, false, { route: item.route, dose: item.dose, frequency: item.frequency, ...model.prnLimits(item), indication: item.indication || '' }); } });
    return;
  }
  if (target.dataset.missedDoses) { if (openChart(target.dataset.missedDoses)) { Object.assign(state, { careView: 'medications', medView: 'day', medDate: target.dataset.missedDate }); render(); } return; }
  if (target.dataset.changeHome) {
    const item = record().homeMedications.find(entry => entry.id === target.dataset.changeHome);
    // An entry typed outside the formulary changes in place, or becomes the formulary medicine of the same name.
    const listed = item?.drugId || model.formulary.find(drug => drug.name.toLowerCase() === item?.name.toLowerCase())?.id;
    if (item?.status === 'Taking') { if (listed) showPrescription(listed, item, true); else medicationChart.otherHomeDialog(item); }
    return;
  }
  if (target.dataset.editMedField) { editMedicationField(target.dataset.editMedField); return; }
  if (target.dataset.editMedSave) { saveMedicationField(target.dataset.editMedSave); return; }
  if (target.dataset.editMedCancel) { showMedication(target.dataset.editMedCancel); return; }
  if (target.dataset.medView) { state.medView = target.dataset.medView; render(); return; }
  if (target.dataset.taskScope) { setTaskScope(target.dataset.taskScope); render(); return; }
  if (target.dataset.patientScope) { state.patientScope = target.dataset.patientScope; state.patientsOf = null; render(); return; }
  // Vitals carry their own patient and visit so rounds never change the selected chart.
  if (target.matches('[data-observation-round]')) { observationRound ??= { skipped: new Set() }; listenForBedTags(); continueRound(); return; }
  if (target.dataset.roundSkip) { const skipped = recordsById.get(target.dataset.roundSkip); switchRoundPatient(() => { observationRound?.skipped.add(skipped.patient.id); render(); continueRound(skipped); }); return; }
  if (target.dataset.vitals) { showVitals(target.dataset.vitals, { patientId: target.dataset.dosePatient, unscheduled: target.hasAttribute('data-vitals-unscheduled') }); return; }
  // Task-list actions span patients: select the dose's patient before opening its dialog.
  if (target.dataset.dosePatient && records.some(item => item.patient.id === target.dataset.dosePatient)) state.patientId = target.dataset.dosePatient;
  if (target.dataset.prnMed) { showPrnDose(target.dataset.prnMed); return; }
  // SIM12 2G6: a follow-on (step-down) order of the same medicine starts when this one ends, e.g. IV infusion then tablets.
  if (target.dataset.followOn) { const item = record().medications.find(entry => entry.id === target.dataset.followOn); if (item) showPrescription(item.drugId, null, false, false, { encounterId: item.encounterId, startAt: item.end, indication: item.indication }); return; }
  if (target.dataset.infusion) { showInfusion(target.dataset.infusion); return; }
  if (target.dataset.giveSlot) { showGiveAll(target.dataset.giveSlot); return; }
  if (target.matches('[data-give-skip]')) { saveGiveAll(true); return; }
  if (target.dataset.vitalsId) { showVitals('now', { setId: target.dataset.vitalsId }); return; }
  if (target.dataset.vitalsAt) { showVitals('now', { patientId: target.dataset.vitalsPatient, entryTime: target.dataset.vitalsAt, unscheduled: true, encounterId: target.dataset.vitalsEncounter }); return; }
  if (target.dataset.collect) { showCollect(target.dataset.collect); return; }
  if (target.dataset.pocRecord) { saveChange(`lab-results/${encodeURIComponent(target.dataset.pocRecord)}/poc`, { patientId: state.patientId, wristband: dialog.querySelector('#poc-wristband').value.trim(), // A blank analyte is not reported; unreadable text goes to the check so it is named, not lost.
    values: Object.fromEntries([...dialog.querySelectorAll('[data-poc-test]')].filter(input => input.value.trim()).map(input => [input.dataset.pocTest, Number.isNaN(decimal(input.value)) ? input.value : decimal(input.value)])), ...pocDecimals(dialog) }, t('Bedside result recorded.'), { errorId: 'collect-error' }); return; }
  if (target.dataset.undoCollect) { const reason = dialog.querySelector('#uncollect-reason')?.value.trim(); if (!reason) { const notice = dialog.querySelector('#collect-error'); notice.textContent = t('Enter why the collection is undone.'); notice.hidden = false; return; } saveChange('staff', { id: target.dataset.undoCollect, patientId: state.patientId, role: 'laboratory', status: 'Awaiting collection', reason }, t('Collection undone. The order is awaiting collection again.'), { errorId: 'collect-error' }); return; }
  if (target.dataset.confirmCollect) { let at; try { at = readInputTime('#collect-at'); if (!at) throw new Error(t('Enter when the sample was taken.')); actualTime(at); } catch (error) { const notice = dialog.querySelector('#collect-error'); notice.textContent = t(error.message); notice.hidden = false; return; } const site = dialog.querySelector('#collect-site')?.value.trim(), wristband = dialog.querySelector('#collect-wristband')?.value.trim(); saveChange('staff', { id: target.dataset.confirmCollect, patientId: state.patientId, role: 'laboratory', status: 'Collected', ...(at ? { at } : {}), ...(site ? { site } : {}), ...(wristband ? { wristband } : {}) }, t('Specimen marked collected.'), { errorId: 'collect-error' }); return; }
  if (target.dataset.pauseMed) { if (revealMedicationAction('pause', target)) pauseMedication(target.dataset.pauseMed); return; }
  if (target.dataset.resumeMed) { saveChange('medications/' + encodeURIComponent(target.dataset.resumeMed) + '/resume', {}, t('Prescription resumed.'), { errorId: 'rx-stop-error' }); return; }
  if (target.dataset.dose && (target.closest('#workspace') || target.hasAttribute('data-late-dose'))) { showDose(target.dataset.doseMed, target.dataset.dose); return; }
  if (target.dataset.stopMed) { if (revealMedicationAction('stop', target)) stopMedication(target.dataset.stopMed); return; }
  if (target.dataset.changeMed) {
    const item = record().medications.find(entry => entry.id === target.dataset.changeMed);
    if (item && model.isCurrentMedication(item)) { if (item.nonFormulary) medicationChart.editNonFormulary(item); else showPrescription(item.drugId, item); }
    return;
  }
  if (target.dataset.event) {
    const item = record().events.find(item => item.id === target.dataset.event);
    if (item.type === 'imaging') { state.module = 'imaging'; state.compare = false; render(); }
    else if (item.type === 'note') { setCareView('documentation'); render(); }
    else openDialog(item.label, `${patientIdentity()}<p class="small">${h(item.detail)}</p><p class="small muted">${h(t("Recorded"))} ${stamp(item.time)}</p>`);
    return;
  }
  if (target.dataset.cancelOrder) {
    const order = selectedOrders().find(order => order.id === target.dataset.cancelOrder);
    if (!order) return;
    openDialog('Cancel lab order', `${patientIdentity()}<p class="small">${h(t("Cancel"))} <strong>${r(order.label)}</strong>${h(t(", scheduled for"))} ${stamp(order.scheduledAt)}?</p><label class="field">${h(t('Cancellation reason'))}<input id="order-cancel-reason" aria-label="${h(t('Cancellation reason'))}" maxlength="500" required/></label>${errorBox('order-cancel-error')}<p class="disclaimer">${h(t("The cancelled order will remain in this patient's local history."))}</p>`, `${cancel('Keep order')}<button class="primary-button" data-cancel-confirm="${h(order.id)}">${h(t("Cancel order"))}</button>`, 'Review cancellation'); return;
  }
  if (target.dataset.cancelSeries) {
    const workflow = patientLabWorkflow(record(), state);
    const order = workflow.selected.find(item => item.id === target.dataset.cancelSeries), remaining = workflow.remaining.get(order?.seriesId) || [];
    if (!remaining.length) return;
    openDialog('Cancel remaining collections', `${patientIdentity()}<p class="small">${h(t('Cancel {count} collections still awaiting collection? Order: {order}', { count: remaining.length, order: recordText(order.label) }))}</p><ul class="small">${remaining.map(item => `<li>${stamp(item.scheduledAt)} · ${r(item.priority)}</li>`).join('')}</ul><p class="disclaimer">${h(t('Collections already taken stay as they are. Cancelled orders remain in the local history, and each cancellation can be reversed from the revision history.'))}</p>`, `${cancel('Keep order')}<button class="primary-button" data-cancel-series-confirm="${h(order.id)}">${h(t('Cancel remaining collections ({count})', { count: remaining.length }))}</button>`, 'Review cancellation'); return;
  }
  if (target.dataset.cancelSeriesConfirm) {
    const order = selectedOrders().find(item => item.id === target.dataset.cancelSeriesConfirm);
    if (!order) return;
    saveChange('orders/' + encodeURIComponent(order.id) + '/cancel-remaining', {}, 'Remaining collections cancelled. Their history is retained.', { errorId: 'series-error' }); return;
  }
  if (target.dataset.cancelConfirm) {
    const order = selectedOrders().find(item => item.id === target.dataset.cancelConfirm);
    if (!order) return;
    const reason = dialog.querySelector('#order-cancel-reason').value.trim();
    if (!reason) { const box = dialog.querySelector('#order-cancel-error'); box.textContent = t('Enter a cancellation reason.'); box.hidden = false; return; }
    saveChange('orders/' + encodeURIComponent(order.id) + '/cancel', { reason }, 'Lab order cancelled. Its history is retained.', { errorId: 'order-cancel-error' }); return;
  }
  switch (target.dataset.action) {
    case 'retry-backend': start(); break;
    case 'new-document': showNoteComposer(); break;
    case 'document-filters': state.documentFiltersOpen = !state.documentFiltersOpen; render(); if (state.documentFiltersOpen) root.querySelector('#document-search').focus(); break;
    case 'encounter-filters': {
      state.encounterFiltersOpen = !state.encounterFiltersOpen;
      const show = () => { render(); reopenVisits('[data-action="encounter-filters"]'); };
      show();
      // Older visits arrive on request. Show them only if the menu is still open.
      if (state.encounterFiltersOpen && record().deferredHistory?.visits) expandHistory(['visits']).then(loaded => { if (loaded && root.querySelector('#chart-visits:popover-open')) show(); });
      break;
    }
    case 'clear-document-filters': state.documentKind = 'all'; state.encounterId = 'all'; state.documentSearch = ''; render(); break;
    case 'open-sidebar': setSidebarOpen(true); break;
    case 'close-sidebar': setSidebarOpen(false); break;
    case 'toggle-sidebar':
      if (tabletRecord()) {
        tabletRecordCollapsed = !tabletRecordCollapsed;
        updateSidebarWidth();
      } else {
        state.sidebarCollapsed = !state.sidebarCollapsed;
        localStorage.setItem('ehr.sidebarCollapsed', String(state.sidebarCollapsed));
        updateSidebarWidth();
      }
      break;
    case 'choose-workspace': roleChooser(); break;
    case 'choose-unit': unitChooser(); break;
    case 'open-patient': showOpenPatient(target.dataset.query); break;
    case 'favourite-patients': showPatientShortcuts(); break;
    case 'apply-unit': applyUnit(); break;
    case 'completed-tasks': state.showCompletedTasks = !state.showCompletedTasks; render(); break;
    case 'role-switch': roleChooser(); break;
    case 'profile': showProfile(); break;
    case 'refresh-ai-usage': loadAiUsage(); break;
    case 'administration': state.module = 'admin'; state.feedback = null; state.sidebarOpen = false; document.body.classList.remove('navigation-open'); if (admin.view === 'settings' && state.currentUser.admin) loadAiUsage(); render(); break;
    case 'admin-cancel': { const key = admin.editing; admin.editing = null; render(); root.querySelector(`[data-admin-edit="${CSS.escape(key)}"]`)?.focus(); break; }
    case 'admin-staff': admin.userId = null; admin.editing = null; render(); break;
    case 'audit-user': showAudit({ user: target.dataset.account }); render(); break;
    case 'audit-switch-log': showAudit({ ...admin.audit, area: ['direct', 'access'].includes(admin.audit.area) ? '' : 'direct' }); render(); break;
    case 'audit-patient-access': showAudit({ patient: target.dataset.auditPatient, area: 'direct' }); render(); break;
    case 'audit-more': loadAudit(true); render(); break;
    case 'clear-password': confirmClearPassword(target.dataset.account); break;
    case 'block-access-card': openDialog('Block card', `<p class="small">${h(t('Block the access card of {name}? The card stops working for good; register a new card to replace it.', { name: state.demoUsers.find(item => item.id === target.dataset.account)?.name || '' }))}</p>`, `${cancel()}<button class="primary-button" data-action="block-access-card-confirm" data-account="${h(target.dataset.account)}">${h(t('Block card'))}</button>`, 'Administration'); break;
    case 'block-access-card-confirm': saveChange('admin/users/' + encodeURIComponent(target.dataset.account) + '/card/block', {}, 'Access card blocked.'); break;
    case 'clear-password-confirm': saveChange('admin/users/' + encodeURIComponent(target.dataset.account) + '/clear-password', {}, demoSignInEnvironments.includes(state.environment) ? 'The password was reset to the demo password.' : 'A one-time password was issued.', { afterSave: showOneTimePassword(target.dataset.account) }); break;
    case 'patient-details': showPatientDetails(); break;
    case 'manage-allergies': showAllergies(); break;
    case 'grant-access': showAccessGrant(); break;
    case 'remove-avatar': profileAvatar = null; target.hidden = true; dialog.querySelector('#profile-avatar').innerHTML = avatar(state.currentUser && { name: state.currentUser.name }); break;
    case 'save-event': saveEvent(); break;
    case 'save-staff': saveStaffItem(); break;
    case 'all-patients': state.patientScope = 'all'; setCareView('patients'); render(); break;
    case 'all-statuses': state.patientStatus = 'all'; render(); break;
    case 'lab-abnormal': state.labAbnormal = !state.labAbnormal; render(); break;
    case 'dismiss': dismissFeedback(); break;
    case 'compare': toggleCompare(!state.compare); render(); break;
    case 'refresh-worklist': {
      if (dialog.open) break;
      const generation = dialogGeneration;
      const current = () => target.isConnected && generation === dialogGeneration && !workspaceBusy();
      api('workspace').then(data => refreshWorkspace(data, current)).catch(error => { if (current()) feedback(error.message, true); });
      break;
    }
    case 'dialog-back': backDialog(); break;
    case 'close-dialog':
      if (nestedLabelPreview() || (dialogParents.length && target.closest('.dialog-footer') && !dialog.querySelector('[data-submission-held]'))) backDialog();
      else if (!warnUnsaved()) closeDialog();
      break;
    case 'confirm-order': confirmOrder(); break;
    case 'save-favorite': saveFavorite(); break;
    case 'new-prescription': showPrescription(); break;
    case 'new-home-med': showPrescription(null, null, true); break;
    case 'reset': openDialog('Reset demo workspace', `<p class="small">${h(t("Clear demo orders and workflow changes, then return to your default work area?"))}</p><p class="disclaimer">${h(t("The synthetic source records are retained."))}</p><label class="field">${h(t('Reason for the reset'))}<input id="reset-reason" maxlength="200" required/></label>${errorBox('reset-error')}`, `${cancel()}<button class="primary-button" data-action="reset-confirm">${h(t("Reset workspace"))}</button>`, 'Local workspace'); dialog.querySelector('#reset-reason').focus(); break;
    case 'reset-confirm': {
      saveChange('reset', { reason: dialog.querySelector('#reset-reason').value.trim() }, 'Demo workspace reset.', { errorId: 'reset-error', afterSave() { state.role = workspacesFor(state.currentUser)[0]?.id || 'clinician'; state.patientId = model.patient.id; state.module = workspacesFor(state.currentUser).length ? 'care' : 'admin'; openDefaultWard(); state.careView = signInDestination(state.currentUser); state.encounterId = 'current'; state.eventFilter = 'all'; state.compare = false; state.range = 'admission'; state.group = 'all'; } });
      break;
    }
  }
}
root.addEventListener('click', handleClick);
let pressedDialogBackdrop = false;
function isDialogBackdrop(event) {
  const bounds = dialog.getBoundingClientRect();
  return event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom);
}
dialog.addEventListener('pointerdown', event => { pressedDialogBackdrop = event.button === 0 && isDialogBackdrop(event); });
dialog.addEventListener('click', event => {
  const dismiss = pressedDialogBackdrop && isDialogBackdrop(event);
  pressedDialogBackdrop = false;
  const noteEdit = event.target.closest('[data-favourite-note-edit]');
  if (noteEdit) { const input = noteEdit.parentElement.querySelector('[data-favourite-note]'); noteEdit.parentElement.querySelector('.favourite-note-text')?.remove(); input.hidden = false; input.focus(); }
  if (dismiss && nestedLabelPreview()) backDialog();
  else if (dismiss && !saving && !warnUnsaved()) closeDialog();
});
dialog.addEventListener('click', handleClick);
dialog.addEventListener('submit', event => {
  if (event.target.id === 'grant-access-form') {
    event.preventDefault();
    saveChange(`patients/${encodeURIComponent(state.patientId)}/access-grants`, { userId: staffPickerValues(dialog, 'grant-user')[0], durationHours: Number(dialog.querySelector('#grant-hours').value) * Number(dialog.querySelector('#grant-unit').value), reason: { kind: 'consultation', text: dialog.querySelector('#grant-reason').value.trim() } }, 'Temporary access granted.', { errorId: 'dialog-error' });
    return;
  }
  if (event.target.id === 'dose-form') { event.preventDefault(); saveDose(); }
  if (event.target.id === 'prn-form') { event.preventDefault(); savePrnDose(); }
  if (event.target.id === 'give-form') { event.preventDefault(); saveGiveAll(); }
  if (event.target.id === 'vitals-form') { event.preventDefault(); saveVitals(); }
  if (event.target.id === 'note-form') { event.preventDefault(); saveNote(event.submitter?.value === 'Draft' ? 'Draft' : 'Signed'); }
  if (handleReferralSubmit(event, referralContext())) return;
  if (event.target.id === 'rx-form') { event.preventDefault(); savePrescription(event.submitter?.hasAttribute('data-rx-add-another')); }
  if (event.target.id === 'import-form') { event.preventDefault(); saveImport(); }
  if (event.target.id === 'infusion-form') { event.preventDefault(); saveInfusion(); }
  if (event.target.id === 'care-form') { event.preventDefault(); saveCareAssignment(); }
  if (event.target.id === 'team-form') { event.preventDefault(); saveTeam(); }
  if (event.target.id === 'profile-form') { event.preventDefault(); saveProfile(); }
  if (event.target.id === 'detail-form') { event.preventDefault(); saveDetail(); }
  if (event.target.id === 'allergy-form') { event.preventDefault(); saveAllergies(); }
  if (event.target.id === 'access-form') {
    event.preventDefault();
    const reason = readAccessReason(event.target), { edRef, encounter, studyOrder } = event.target.dataset;
    if (!reason) return;
    if (edRef) {
      saveChange('emergency/board-access', { ref: edRef, reason }, 'Chart access recorded.', {
        errorId: 'access-error', afterSave: data => selectPatient(data.openedPatientId),
      });
    } else openChart(event.target.dataset.for, reason, false, encounter, false, studyOrder);
  }
});
dialog.addEventListener('change', event => {
  if (event.target.id === 'rx-dose') delete event.target.dataset.auto;
  if (event.target.id === 'vitals-wristband') scanRoundWristband(event.target);
  if (event.target.matches('#give-time, .give-row-time')) syncGiveTimes(event.target, true);
  const noteFor = event.target.dataset.favouriteNote;
  if (noteFor) {
    const card = currentDialog;
    card.noteSave = savePreferences({ favourites: favourites().map(item => item.id === noteFor ? { ...item, note: event.target.value } : item) });
    card.noteSave.then(saved => {
      if (saved && currentDialog === card) card.initial = formValues();
      delete card.noteSave;
    });
    const input = event.target, row = input.parentElement, focused = document.activeElement === input;
    input.hidden = true;
    row.querySelector('.favourite-note-text')?.remove();
    if (input.value) input.insertAdjacentHTML('beforebegin', `<p class="favourite-note-text">${h(input.value)}</p>`);
    if (focused) row.querySelector('[data-favourite-note-edit]').focus();
    return;
  }
  if (event.target.id === 'grant-unit') updateAccessGrantExpiry();
  if (['profile-language', 'profile-working-role'].includes(event.target.id)) { refreshProfile(event.target); return; }
  if (event.target.id === 'profile-ward') { updateWardModeField(); return; }
  if (event.target.id.startsWith('draft-')) { if (event.target.id === 'draft-encounter') event.target.dataset.touched = '1'; renderOrder(); }
  if (event.target.dataset.orderTest) setOrderTests([event.target.dataset.orderTest], event.target.checked);
  if (event.target.id === 'order-lab-route') {
    dialog.querySelector('#order-group').replaceChildren();
    renderOrder(true);
  }
  if (event.target.id === 'order-group') renderOrder(true);
  if (event.target.dataset.citoTest) {
    const ids = event.target.dataset.citoTest.split(' ');
    orderCito = [...orderCito.filter(item => !ids.includes(item)), ...(event.target.checked ? ids : [])];
    renderOrder();
    dialog.querySelector(`[data-cito-test="${event.target.dataset.citoTest}"]`)?.focus({ preventScroll: true });
  }
  if (['rx-drug', 'rx-route'].includes(event.target.id)) {
    const drug = model.formulary.find(item => item.id === dialog.querySelector('#rx-drug').value), route = dialog.querySelector('#rx-route').value, dose = dialog.querySelector('#rx-dose');
    // A new route keeps the typed dose when the route's product allows it; a new medicine starts from its own doses.
    const product = drug.products.find(item => item.route === route) || drug.products[0];
    const note = event.target.id === 'rx-route' ? rxKeepDose(drug, product, dose) : '';
    const previousFrequency = dialog.querySelector('#rx-frequency').value;
    const frequency = previousFrequency === 'Once' || (event.target.id === 'rx-route' && product.frequencies.includes(previousFrequency)) ? previousFrequency : product.defaultFrequency || previousFrequency;
    // SIM13 4W13: a new route keeps the administration times typed for the same frequency (atorvastatin at 20:00 stays at 20:00).
    const timesInput = dialog.querySelector('#rx-times'), times = event.target.id === 'rx-route' && frequency === previousFrequency && timesInput && !timesInput.closest('[hidden]') && !timesInput.readOnly ? timesInput.value.split(/[\s,;]+/).filter(Boolean) : undefined;
    dialog.querySelector('#rx-fields').innerHTML = rxFields(drug, route, { dose: event.target.id === 'rx-route' ? dose.value : undefined, autoDose: dose?.dataset.auto !== undefined, frequency, times });
    if (note) dialog.querySelector('#rx-fields').insertAdjacentHTML('afterbegin', `<p class="small" role="status">${h(note)}</p>`);
    // Replacing the route control detaches it from the form. Recheck the new fields now.
    checkPrescription();
    return;
  }
  if (event.target.id === 'import-source') showImport(dialog.querySelector('#import-form').dataset.target, event.target.value);
  if (event.target.id === 'result-analyser') labResultInput(event.target);
  // A new additive choice brings its own amounts, or a free-text field for another medicine.
  if (event.target.matches('[data-additive]')) {
    const fresh = document.createRange().createContextualFragment(additiveRow({ id: event.target.value })).firstElementChild;
    event.target.closest('[data-additive-row]').replaceWith(fresh);
    fresh.querySelector('[data-additive-amount]:enabled, [data-additive-text]')?.focus();
    checkPrescription();
    return;
  }
  if (event.target.id === 'infusion-action') syncInfusionForm();
  if (event.target.id === 'rx-frequency') {
      const interval = dialog.querySelector('#rx-prn-interval');
      if (interval && event.target.value !== event.target.dataset.intervalPreset) interval.value = '';
      syncRxTimes();
    }
  if (event.target.id === 'rx-fixed') for (const item of dialog.querySelectorAll('[data-rx-range]')) item.hidden = event.target.checked;
  if (event.target.name === 'rx-weekday' && event.target.checked && dialog.querySelector('#rx-frequency').value === 'Once weekly') {
    for (const day of dialog.querySelectorAll('[name="rx-weekday"]')) day.checked = day === event.target;
  }
  if (['edit-route', 'edit-frequency'].includes(event.target.id)) syncInlineMedication(event.target.id);
  if (event.target.form?.id === 'rx-form' && !event.target.matches('[data-product-query]')) checkPrescription();
  if (event.target.id === 'dose-action') syncDoseForm();
  if (['dose-time', 'dose-end'].includes(event.target.id)) showDoseOverlap();
  if (event.target.id === 'profile-file' && event.target.files[0]) loadAvatar(event.target.files[0]);
  if (event.target.id === 'detail-ward') dialog.querySelector('#detail-bed').innerHTML = bedOptions(event.target.value, person().location.bed);
});
// SIM14 2O18: the browser's validation bubble is easy to miss (an open picker covers the field below it): a blocked submit names the field in the dialog too.
dialog.addEventListener('click', event => {
  const button = event.target.closest?.('button'), form = button?.type === 'submit' && !button.formNoValidate ? button.form : null;
  if (!form || form.noValidate) return;
  setTimeout(() => {
    const invalid = !event.defaultPrevented && form.isConnected && [...form.elements].find(item => item.willValidate && !item.validity.valid);
    if (!invalid) return;
    const name = invalid.getAttribute('aria-label') || invalid.labels?.[0]?.firstChild?.textContent.trim();
    let notice = form.querySelector('#note-error') || form.querySelector('.dialog-error');
    if (!notice) { notice = document.createElement('div'); notice.className = 'dialog-error'; notice.setAttribute('role', 'alert'); form.append(notice); }
    if (notice.id === 'note-error') notice.dataset.validation = '';
    notice.textContent = `${name ? name + ': ' : ''}${invalid.validity.valueMissing ? t('Fill in this field.') : invalid.validationMessage}`;
    notice.hidden = false;
  });
}, true);
dialog.addEventListener('invalid', event => {
  if (!event.target.validity.valueMissing) return;
  event.target.setCustomValidity(t('Fill in this field.'));
  // SIM14 2L3: the browser's bubble is easy to miss, so the form's error box also names the first empty field.
  const form = event.target.form, box = form?.querySelector('.dialog-error');
  if (box && form.querySelector('input:invalid, select:invalid, textarea:invalid') === event.target) {
    box.textContent = [event.target.getAttribute('aria-label') || event.target.labels?.[0]?.firstChild?.textContent?.trim(), t('Fill in this field.')].filter(Boolean).join(': ');
    box.hidden = false;
  }
}, true);
dialog.addEventListener('input', event => {
  if (['dose-time', 'dose-end'].includes(event.target.id)) showDoseOverlap();
  if (!event.target.matches('input[data-calendar-date],input[data-clock-time]')) event.target.setCustomValidity?.('');
  if (event.target.id === 'rx-dose') delete event.target.dataset.auto;
  if (['grant-hours', 'grant-unit'].includes(event.target.id)) updateAccessGrantExpiry();
  if (event.target.closest('#note-form')) delete event.target.closest('#note-form').dataset.discardWarned;
  // A bag run over N minutes sets its rate.
  if (event.target.id === 'rx-over' && Number(event.target.value) > 0) dialog.querySelector('#rx-rate').value = decimalText(Math.round(parseFloat(dialog.querySelector('#rx-dose').value.replace(/,/g, '')) / Number(event.target.value) * 60));
  // SIM14: mL/kg/day sets the pump rate from the current weight; a typed rate replaces it.
  if (event.target.id === 'rx-mlkgday' && person().weightKg) dialog.querySelector('#rx-rate').value = decimalText(Math.round(decimal(event.target.value) * person().weightKg / 24 * 10) / 10);
  if (event.target.id === 'rx-rate' && dialog.querySelector('#rx-mlkgday')) dialog.querySelector('#rx-mlkgday').value = '';
  if (['rx-override-reason', 'rx-times', 'rx-rate', 'rx-mlkgday', 'rx-min', 'rx-max', 'rx-target', 'rx-over', 'rx-scale', 'rx-hold-below', 'rx-prn-interval', 'rx-prn-max', 'rx-prn-doses'].includes(event.target.id)) checkPrescription();
  if (event.target.id === 'rx-search') searchRxDrug(true);
  labResultInput(event.target);
  // Checked while typing, so the summary is current before Prescribe is pressed and the button does not move under the pointer.
  if (event.target.matches('[data-additive-text]')) checkPrescription();
  if (event.target.id === 'order-search') { orderQuery = event.target.value; renderOrder(true); }
  if (event.target.id === 'infusion-rate') syncInfusionForm();
  if (event.target.id === 'vital-spoken') fillSpokenVitals(event.target);
  else if (event.isTrusted) event.target.classList?.remove('spoken-value');
  if (event.target.form?.id === 'vitals-form') updateNewsPreview();
  if (event.target.form?.id === 'give-form') syncGiveTimes(event.target);
});

function unsavedNote(form) {
  const body = form?.querySelector('#note-body');
  if (!body) return false;
  const timeValue = form.querySelector('#note-time-value'), timeInput = form.querySelector('#note-time');
  const changedTime = timeValue.value !== timeValue.dataset.originalTime || (!timeInput.disabled && timeInput.value.trim() !== formatInputTime(timeValue.value || form.querySelector('[data-note-time-edit]').dataset.defaultTime));
  // Switching the type of a new entry swaps in that type's untouched template: nothing was written yet.
  const untouched = body.value === body.defaultValue || (!pendingNote?.id && body.value === noteTemplate(record(), form.querySelector('#note-encounter')?.value, form.querySelector('#note-kind').value, t));
  if (!untouched) return 'text';
  return changedTime || form.dataset.restoredDraft || JSON.stringify(readNoteAudience(form)) !== form.dataset.originalAudience ? 'changes' : false;
}
function hasUnsavedDocumentation() {
  if (!dialog.open) return false;
  if (unsavedNote(dialog.querySelector('#note-form'))) return true;
  const edited = card => [...card.querySelectorAll('textarea:not([readonly])')].some(input => !input.closest('#note-form') && input.value !== input.defaultValue);
  return edited(dialog) || dialogParents.some(parent => edited(parent.content) || (parent.pendingNote && parent.card.changed));
}
// History navigation and leaving this page never reuse the dialog's second-click discard consent.
function allowClinicalNavigation() {
  if (saving) return false;
  return !hasUnsavedDocumentation() || window.confirm(t('This documentation has unsaved changes. Leave without saving to the chart?'));
}
addEventListener('beforeunload', event => {
  if (document.documentElement.hasAttribute('data-staff-reset') || (!saving && !hasUnsavedDocumentation())) return;
  event.preventDefault();
  event.returnValue = true;
});
// Every dismissal (close and Cancel buttons, Escape, the back arrow, an outside click) warns once before discarding a changed entry.
// SIM14 2O13: any dialog form, not only notes; the next dismissal discards.
function warnUnsaved(closeAll = true) {
  if (!currentDialog) return false;
  const form = dialog.querySelector('#note-form');
  const changed = (card, content) => card?.changed && card.initial !== undefined && formValues(content) !== card.initial;
  const parentChanged = closeAll && dialogParents.some(parent => changed(parent.card, parent.content));
  const change = (form ? unsavedNote(form) : changed(currentDialog, dialog) && 'changes') || (parentChanged && 'changes');
  if (!change || (form ? form.dataset.discardWarned : currentDialog.discardWarned)) return false;
  if (form) form.dataset.discardWarned = 'true';
  else currentDialog.discardWarned = true;
  let box = form ? form.querySelector('#note-error') : dialog.querySelector('form .dialog-error') || dialog.querySelector('.dialog-body .dialog-error');
  if (!form && box?.parentElement?.closest('[hidden]')) box = dialog.querySelector('#discard-error');
  if (!box) {
    dialog.querySelector('.dialog-body').insertAdjacentHTML('beforeend', errorBox('discard-error'));
    box = dialog.querySelector('#discard-error');
  }
  if (!form) box.dataset.validation = '';
  if (box) {
    box.textContent = t(change === 'changes' ? 'This entry has unsaved changes. Close again to discard them, or save it.' : 'This entry has unsaved text. Close again to discard it, or save it.');
    box.hidden = false;
    box.scrollIntoView({ block: 'center' });
  }
  return true;
}
dialog.addEventListener('cancel', event => {
  if (saving) return event.preventDefault();
  if (nestedLabelPreview()) { event.preventDefault(); return backDialog(); }
  if (warnUnsaved()) event.preventDefault();
});
dialog.addEventListener('close', () => { if (!dialog.open) clearDialog(); });
// SIM14 2An5: a form check message goes once the user changes a field (capture: before a handler can show a new one).
for (const type of ['input', 'change']) dialog.addEventListener(type, () => { for (const box of dialog.querySelectorAll('.dialog-error[data-validation]')) { box.hidden = true; delete box.dataset.validation; } }, true);
for (const container of [root, dialog]) container.addEventListener('keydown', event => {
  // Only a focused result opens its source: forms carry data-source too, and their fields need Enter and Space.
  if (event.target.matches('[data-source]:not(button)') && ['Enter', ' '].includes(event.key)) { event.preventDefault(); showSource(event.target.dataset.source); }
});
root.addEventListener('change', event => {
  if (!event.target.dataset.patientColumn) return;
  const values = new Set(patientColumns());
  if (event.target.checked) values.add(event.target.dataset.patientColumn); else values.delete(event.target.dataset.patientColumn);
  root.querySelector('#patient-columns-toggle').focus();
  savePreferences({ patientColumns: [...values] });
});
document.addEventListener('keydown', event => {
  if (state.sidebarOpen && mobileSidebar() && !dialog.open) {
    if (event.key === 'Escape') { event.preventDefault(); setSidebarOpen(false); return; }
    if (event.key === 'Tab') {
      const buttons = [...root.querySelectorAll('.sidebar button:not([disabled])')].filter(button => button.getClientRects().length);
      const first = buttons[0], last = buttons.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }
});
installPatientPickers([root, dialog], code => api(`patients?q=${encodeURIComponent(code)}&limit=2`));
installCatalogueApi(api);
installSearchSelects([root, dialog], lookupOptions);
installStaffPickers([root, dialog]);
installSecondChecks([dialog], api, () => state.session);
root.addEventListener('toggle', event => {
  const detail = event.target;
  if (!detail.matches('details[data-chart-detail]') || !detail.isConnected) return;
  (state.chartDetails ||= {})[`${state.patientId}|${detail.dataset.chartDetail}`] = detail.open;
}, true);
installActionMenus();
installButtonTooltips();
installDateInputs();
installCameraScans();
installDemoClock({ root, state, api, applyWorkspace, timeField });
installRichTextEditors({ root, dialog });
installAdt({ root, dialog, state, api, openOrdersOf, records: () => records, h, r, icon, date, stamp, openDialog, resumeDialogWith, saveChange, selectPatient: id => openChart(id), patientIdentity, timeField, readInputTime, showHomeReview: then => medicationChart.showHomeReview(then),
  openMedicines: id => selectPatient(id, null, 'medications'), detailLabel: type => t(detailLabels[type] || type), detailHtml: patientDetailHtml });
installDischarge({ root, dialog, state, records: () => records, record, h, r, icon, date, stamp, openDialog, saveChange, api, applyWorkspace, patientIdentity, timeField, readInputTime, careContext, notify, showHomeReview: then => medicationChart.showHomeReview(then) });
installReservationAdmin({ root, dialog, state, timeField, readInputTime, stamp, openDialog, saveChange });
installOutpatient({ root, dialog, state, records: () => records, h, r, icon, date, time, stamp, openDialog, saveChange, feedback, render, timeField, readInputTime, patientIdentity, chartPatientId });
installEmergency({ showScore, openObservation, quickChange, root, dialog, state, records: () => records, h, r, icon, stamp, time, openDialog, saveChange, openChart, timeField, readInputTime, api, applyWorkspace, feedback, render, patientIdentity });
installOrIcu({ root, dialog, state, openStudy: (id, encounter, order) => openChart(id, null, false, encounter, false, order), records: () => records, h, r, icon, date, time, stamp, openDialog, saveChange, render, timeField, readInputTime, patientIdentity, chartPatientId, api });
installNursing({ root, dialog, state, records: () => records, record, h, r, date, time, stamp, openDialog, saveChange, render, timeField, readInputTime, announce, patientIdentity, api, neuroFields, neuroValues, additiveText });
installCareTransitions({ root, dialog, state, records: () => records, num, date, stamp, openDialog, saveChange, timeField, readInputTime, patientIdentity });
// The live directory can span a change of duty. Never replace an open editor,
// an active search, or an intervening workspace update.
let refreshingConsultants = false;
async function refreshConsultants() {
  // SIM13 2L1: the laboratory and radiology worklists also follow the wards' collections without a manual refresh.
  const active = () => !document.hidden && !dialog.open && !saving && state.module === 'care' &&
    ((state.careView === 'consultants' && state.consultantsUi?.page === 'now') || (['laboratory', 'radiology'].includes(state.role) && state.careView === 'worklist')) &&
    !document.activeElement?.matches('input,select,textarea,[contenteditable="true"]');
  if (refreshingConsultants || !active()) return;
  const previous = state.teamwork, generation = dialogGeneration, view = root.querySelector('#workspace');
  const current = () => view?.isConnected && generation === dialogGeneration && previous === state.teamwork && active() && !workspaceBusy();
  refreshingConsultants = true;
  try {
    const data = await api('workspace');
    // r16 0e: an unchanged worklist is not redrawn, so a row the user is about to open stays in place.
    if (current() && !(['laboratory', 'radiology'].includes(state.role) && workspaceUnchanged(data))) {
      const focused = document.activeElement;
      const key = focused?.matches('[data-roster-tab],[data-roster-scope]') && focused.outerHTML;
      await refreshWorkspace(data, current);
      if (key) [...root.querySelectorAll('[data-roster-tab],[data-roster-scope]')].find(button => button.outerHTML === key)?.focus({ preventScroll:true });
    }
  } catch (error) { if (active()) feedback(error.message,true); }
  finally { refreshingConsultants = false; }
}
setInterval(refreshConsultants, 60000);
window.addEventListener('focus',refreshConsultants);
installReminders({ root, dialog, state, api, chart: id => recordsById.get(id), stamp, openDialog, patientIdentity, saveChange,
  timeField, formatInputTime, readInputTime, returnFromReminder: () => dialogParents.length ? backDialog() : closeDialog() });
installTeamwork({ root, dialog, state, refreshConsultants, records: () => records, render, openDialog, saveChange, timeField, readInputTime, stamp, time, savePreferences });
installPatientCase({ scopedTasks, patientIdentity, chartPatientId, root, dialog, state, records: () => records, record, h, r, icon, date, stamp, openDialog, saveChange, render, api, applyWorkspace, refreshWorkspace, feedback, openChart, careContext, showNoteComposer, showPatientDetails, timeField, readInputTime });
installSpecialties({ root, dialog, state, records: () => records, record, h, r, icon, date, time, stamp, heading, openDialog, closeDialog, render, saveChange, timeField, readInputTime, patientIdentity, api });
installAdminView({ root, dialog, state, records: () => records, record, h, r, icon, stamp, openDialog, saveChange, render, timeField, readInputTime, patientIdentity });
installBillingView({ root, dialog, state, records: () => records, record, h, r, icon, stamp, openDialog, saveChange, render, patientIdentity });
const renderSupport = installSupport({ root, dialog, state, api, render, applyWorkspace, record, feedback, feedbackHtml, openDialog, saveChange, stamp });
installInterop({ root, dialog, closeDialog, state, record, records: () => records, h, r, icon, stamp, num, heading, openDialog, saveChange, api, fetchExport, applyWorkspace, render, feedback, patientIdentity, timeField, readInputTime });
const ordersContext = { assignableScores, showPrescription, quickChange, root, dialog, state, records: () => records, record, h, r, icon, date, time, num, stamp, openDialog, saveChange, render, timeField, readInputTime, patientIdentity, ageSexCode, showOrder, showLabOrder, addLabTests, openChart, showStaffItem, api, applyWorkspace, feedback };
installOrders(ordersContext);
installStudyScheduling(ordersContext);
installBeds(ordersContext);
installCapacity(ordersContext);
installForms(ordersContext);
installInfectionOncology({ root, dialog, api, state, records: () => records, h, r, num, icon, date, stamp, openDialog, saveChange, render, timeField, readInputTime, showStaffItem, patientIdentity, chartPatientId, showPatientMedications });
medicationChart.installMedicationChart({ root, dialog, state, record, records: () => records, h, r, num: number, icon, date, time, stamp, openDialog, closeDialog, backDialog, saveChange, render, timeField, readInputTime, patientIdentity, showPrescription, api });
function signOut() {
  if (saving) return;
  const profileChanged = dialog.open && dialog.querySelector('#profile-form') &&
    (currentDialog.profileInitial !== formValues() || profileAvatar !== state.currentUser.avatar);
  if ((profileChanged || noteDrafts.hasUnsaved()) && !window.confirm(t('Signing out will discard unsaved changes. Sign out anyway?'))) return;
  return privacy.end();
}
function clearStaffDrafts() {
  clearTimeout(searchTimer);
  patientPage = documentPage = historyLoad = null;
  chartVersions.clear();
  state.recentChartIds = [];
  noteDrafts.clear();
  chat.clear();
}
privacy = staffSession({ root, dialog, state, api, summaryProbe, flushChatDraft: chat.flushDraft, clearNoteDrafts: clearStaffDrafts, closeDialog, restore: restoreWorkspace, resumeView: resumeHistory,
  chart: () => !record()?.restricted && chartPatientId() || null });
installSecurity({ root, dialog, state, api, fetchExport, applyWorkspace, render, feedback, openDialog, closeDialog, record, stamp, patientIdentity, clearNoteDrafts: clearStaffDrafts, signedIn: () => { endRound(); privacy.signedIn(); queueMicrotask(openLink); }, signOut, saveChange, auditQuery });
installOps({ root, dialog, state, record, h, r, icon, date, stamp, heading, openDialog, closeDialog, api, applyWorkspace, feedback, render, openChart, patientName: id => records.find(item => item.patient.id === id)?.patient.name || id, demoDate: () => model.today() });
matchMedia('(max-width:780px)').addEventListener('change', () => {
  state.sidebarOpen = false;
  document.body.classList.remove('navigation-open');
  root.querySelector('.workarea-shell')?.classList.remove('sidebar-open');
  root.querySelector('#workarea-sidebar')?.toggleAttribute('inert', mobileSidebar());
  root.querySelector('main')?.removeAttribute('inert');
  root.querySelector('.sidebar-backdrop')?.remove();
  root.querySelector('[data-action="open-sidebar"]')?.setAttribute('aria-expanded', 'false');
});
start();
