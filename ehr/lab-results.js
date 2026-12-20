// W3 laboratory result cycle: result entry, release, critical values, amendments and acknowledgement.
// The checks here are shared by the browser and the API, which repeats every one of them.
import { gasMaterials, tests, panels, orderTestIds, getDemoNow, tallinnDate, addDays, bloodTypes } from './model.js';
import { t, recordText } from './i18n.js';
import { allows } from './permissions.js';
import { patientPicker } from './patient-search.js';
import { careTeamFor, canPrescribe, staff } from './care-teams.js';
import { departments } from './wards.js';
import { readScan } from './barcode.js';
import { draftMicro, microTest, materials, growthQuantities, gramFindings, cdiffTests, cdiffResults, organisms, antibiotics, interpret, interpretations, analysers, alertsFor, agentLabel, agentShort, referenceFor, seedConfig as labSeedConfig } from './infection-oncology.js';
import { h, field, select, addButton, richText, icon, showError, surgicalSpecimenText, cancel, errorBox, decimal, resultNumber } from './views.js';
import { activeEncounter, ageOn, encounterRows } from './adt.js';

// Only the arterial panel has configured intervals for these analytes.
// Other measurements (e.g. lactate) keep their independent demo limits.
export const gasIntervalMissing = (id, row) => ['ph', 'pco2', 'po2', 'hco3', 'be'].includes(id)
  && row?.material !== 'Arterial blood';
export function gasSample(order) {
  return gasMaterials.includes(order?.material) ? { material: order.material, specimen: order.specimen } : { material: null };
}
export function sampleReference(id, sample, ref) {
  return gasIntervalMissing(id, sample)
    ? { low: null, high: null, unavailable: true, analyser: ref.analyser, method: ref.method }
    : ref;
}

// Demo critical limits [low, high] (null: none), not clinical guidance.
// SIM12 1L2: also neutropenia, severe thrombocytopenia, lactate and blood gas pH, and the blood gas potassium and glucose; SIM16: pCO2 and pO2; also toxicology levels.
export const criticalLimits = { potassium: [2.8, 6.2], gask: [2.8, 6.2], sodium: [120, 160], glucose: [2.5, 25], gasglucose: [2.5, 25], pocglucose: [2.5, 25], hb: [70, null], gashb: [70, null], troponin: [null, 52], inr: [null, 4.5], neut: [0.5, null], plt: [20, null], wbc: [1, 50], lactate: [null, 4], ph: [7.2, 7.6], pco2: [2.7, 8], po2: [6, null], paracetamol: [null, 150], ethanol: [null, 3.5], salicylate: [null, 700] };
const referenceOf = (id, row) => row?.references?.[id] || row?.perinatal;
const signOf = (id, row) => typeof row?.censored === 'string' ? row.censored : row?.censored?.[id];
const exceeds = (value, limit, sign) => sign !== '<' && (value > limit || (sign === '>' && value === limit));
export function criticalFlag(testId, value, row) {
  if (row && gasIntervalMissing(testId, row)) return '';
  const exchange = referenceOf(testId, row)?.exchange;
  if (exchange) return exceeds(value, exchange, signOf(testId, row)) ? 'high' : '';
  const [low = null, high = null] = criticalLimits[testId] || [];
  return low !== null && value < low ? 'low' : high !== null && value > high ? 'high' : '';
}
// R9: growth in a blood culture is a critical result; the server stores it as `critical` at release, like a critical imaging finding.
export const positiveBloodCulture = micro => micro?.growth === true && micro.material === 'Blood culture';
export const pathologyFields = [['specimen', 'Specimen'], ['macroscopy', 'Macroscopy'], ['microscopy', 'Microscopy'], ['conclusion', 'Conclusion']];
export const isReportTest = id => tests[id]?.report === true;
export const releasedStatuses = ['Released', 'Amended'];
const antibodyResults = ['Negative', 'Positive', 'Equivocal', 'Not done'];

// Text results share the cumulative table and exports, but never enter numeric trends or reference calculations.
export function qualitativeObservations(labResults, patientId) {
  return labResults.filter(row => row.patientId === patientId && row.qualitative && releasedStatuses.includes(row.status))
    .flatMap(row => Object.entries(row.qualitative).map(([testId, value]) => ({
      id: `${row.id}:${testId}`, testId, value, time: row.time, encounterId: row.encounterId, resultId: row.id, status: row.status,
      ...(row.external ? { external: true, source: row.external.lab } : {}),
    })));
}
// Group and screen: the ABO/RhD group and the antibody screen are chosen, not measured.
export const isGroupScreen = id => tests[id]?.groupScreen === true;
export const bloodGroups = bloodTypes.filter(item => item !== 'Unknown'), antibodyScreens = ['Negative', 'Positive'];
// SIM14 4L3: the cord blood test reports a direct antiglobulin test (DAT) beside the group instead of an antibody screen.
const screenKey = testIds => testIds.some(id => tests[id]?.dat) ? 'dat' : 'antibodyScreen';
const screenLabel = { antibodyScreen: 'Antibody screen', dat: 'Direct antiglobulin test (DAT)' };
// Analysers report the haematocrit as a fraction (L/L); 0.28 is stored as 28 %.
export const enteredValue = (id, value) => id === 'hct' && value > 0 && value < 1 ? Math.round(value * 1000) / 10 : value;
// A typed result: "12,5", "<1" or "> 2000" gives [sign or '', number]; unreadable text gives NaN.
export const typedNumber = text => { const match = /^([<>]?)\s*([-+]?(\d+\.?\d*|\.\d+))$/.exec(String(text).trim().replace(',', '.')); return match ? [match[1], Number(match[2])] : ['', NaN]; };
// The decimals typed ("6,0" gives 1), kept with the value so a trailing zero is shown as entered.
export const typedDecimals = text => /[.,](\d+)$/.exec(String(text).trim())?.[1].length || 0;
// The actual time of a workflow step (collected, received, performed): not in the future, at most 24 hours back, not before `earliest`.
// LW1: a late entry (e.g. an outpatient sample received days later) may go up to 30 days back with a reason, which the caller audits.
export const lateEntryDays = 30;
export function actualTime(value, now = getDemoNow(), earliest = null, lateReason = '') {
  const at = typeof value === 'string' ? Date.parse(value) : NaN, back = Date.parse(now) - at;
  if (!Number.isFinite(at) || back < -60000 || (earliest && at < Date.parse(earliest))) throw new Error('Enter the actual time: not in the future and not before the previous step.');
  if (back > lateEntryDays * 86400000) throw new Error('Enter a time within the last 30 days.');
  if (back > 86400000 && !String(lateReason || '').trim()) throw new Error('More than 24 hours back: enter a late-entry reason.');
  return new Date(at).toISOString();
}

// Tests of a laboratory work item: an order's own tests, or the panel of a seeded event.
export function workItemTestIds(item, { orders = [], records = [] }) {
  if (item.orderId) return orderTestIds(orders.find(order => order.id === item.orderId && order.patientId === item.patientId));
  const event = records.find(record => record.patient.id === item.patientId)?.events.find(event => event.id === item.sourceEventId);
  return event?.testIds || panels.find(panel => panel.id === event?.panelId)?.testIds || [];
}

// A bedside (point-of-care) order: the nurse checks the wristband and records the value herself.
// SIM16: a blood gas ordered for the ward analyser (order.pointOfCare) is a bedside panel with one value per analyte.
export const isPointOfCare = (item, context) => item.pointOfCare === true || workItemTestIds(item, context).some(id => tests[id]?.poc);
export function draftPocResult(item, context, { wristband, value, values, decimals } = {}) {
  if (!isPointOfCare(item, context)) throw new Error('This is not a bedside test.');
  const patient = context.records?.find(record => record.patient.id === item.patientId)?.patient;
  const code = readScan(wristband)?.toUpperCase();
  if (!code || ![item.patientId, patient?.personalCode].filter(Boolean).some(value => value.toUpperCase() === code)) throw new Error('The wristband does not belong to this patient.');
  const testIds = workItemTestIds(item, context);
  return draftResult(testIds, { values: values ?? { [testIds[0]]: value }, decimals }, true);
}
// The typed decimals of the bedside values in the form, as { decimals } when any.
export const pocDecimals = dialog => {
  const decimals = Object.fromEntries([...dialog.querySelectorAll('[data-poc-test]')].filter(input => Number.isFinite(decimal(input.value)) && typedDecimals(input.value)).map(input => [input.dataset.pocTest, typedDecimals(input.value)]));
  return Object.keys(decimals).length ? { decimals } : {};
};

// LQ4: eGFR is calculated from creatinine (CKD-EPI 2021, no race term), not typed; null when age or sex is unknown.
export function egfrFrom(creatinine, patient) {
  const age = patient?.dob ? ageOn(patient.dob) : patient?.age, female = patient?.sex === 'Female';
  if (!(creatinine > 0) || !(age >= 18) || !['Female', 'Male'].includes(patient?.sex)) return null;
  const ratio = creatinine / 88.4 / (female ? 0.7 : 0.9);
  return Math.round(142 * Math.min(ratio, 1) ** (female ? -0.241 : -0.302) * Math.max(ratio, 1) ** -1.2 * 0.9938 ** age * (female ? 1.012 : 1));
}
// Validates entered values, or a pathology report; `complete` (release, amendment) needs every report section or choice.
// `patient` (optional) lets a blank eGFR be calculated from the creatinine of the same sample.
// Use the original stored report, never a submitted growth value, to retain a legacy culture editor.
function dedicatedAssay(testIds, prior) {
  if (testIds.length !== 1 || testIds[0] !== 'cdiff') return false;
  return !prior || (prior.growth == null && !prior.gram && !prior.positiveSets && prior.timeToPositivity == null &&
    !prior.organisms?.some(entry => entry.organismId !== 'cdif' || entry.quantity || Object.keys(entry.susceptibility || {}).length));
}
export function draftResult(testIds, input, complete = false, patient = null, priorMicro = null) {
  if (testIds.some(id => tests[id]?.qualitative)) {
    const entries = input?.qualitative;
    const elhr = tests[testIds[0]]?.elhr;
    const valid = value => elhr ? typeof value === 'string' && value.trim() && value.length <= 2000 : antibodyResults.includes(value);
    if ((elhr && testIds.length !== 1) || !testIds.every(id => tests[id]?.qualitative) || !entries || typeof entries !== 'object' || Array.isArray(entries)
      || ['values', 'notDone', 'censored', 'report', 'snomedCodes', 'micro', 'groupScreen', 'analyserId'].some(key => input[key] !== undefined)
      || Object.entries(entries).some(([id, value]) => !testIds.includes(id) || !valid(value))
      || (complete && testIds.some(id => !Object.hasOwn(entries, id)))) throw new Error(elhr ? 'Enter a result for the ordered test.' : 'Choose a valid result for each ordered antibody test.');
    if (!Object.keys(entries).length) throw new Error('Enter at least one result.');
    return { qualitative: Object.fromEntries(testIds.filter(id => Object.hasOwn(entries, id)).map(id => [id, entries[id].trim()])) };
  }
  if (input?.qualitative !== undefined) throw new Error('Enter results only for the ordered tests.');
  // R9: a culture carries organisms and susceptibility instead of values or a report.
  if (testIds.some(microTest)) return draftMicro(input, complete, dedicatedAssay(testIds, priorMicro));
  if (testIds.some(isGroupScreen)) {
    const key = screenKey(testIds), entry = input?.groupScreen, { bloodGroup } = entry || {}, screen = entry?.[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || input.values !== undefined || input.report !== undefined || Object.keys(entry).some(item => !['bloodGroup', key].includes(item))
      || (bloodGroup !== undefined && !bloodGroups.includes(bloodGroup)) || (screen !== undefined && !antibodyScreens.includes(screen)) || (!bloodGroup && !screen) || (complete && (!bloodGroup || !screen))) throw new Error(key === 'dat' ? 'Enter the blood group and the DAT.' : 'Enter the blood group and the antibody screen.');
    return { groupScreen: { ...(bloodGroup ? { bloodGroup } : {}), ...(screen ? { [key]: screen } : {}) } };
  }
  if (testIds.some(isReportTest)) {
    const report = input?.report;
    if (!report || typeof report !== 'object' || Array.isArray(report) || input.values !== undefined || Object.keys(report).some(key => !pathologyFields.some(([id]) => id === key))) throw new Error('Enter the pathology report sections.');
    const result = {};
    for (const [id] of pathologyFields) {
      const value = report[id] ?? '';
      if (typeof value !== 'string' || value.length > 4000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw new Error('Each report section can contain up to 4000 characters.');
      if (value.trim()) result[id] = value.trim();
      else if (complete) throw new Error('Complete every report section before signing.');
    }
    if (!Object.keys(result).length) throw new Error('Enter at least one result.');
    const codes = input.snomedCodes || [];
    if (!Array.isArray(codes) || codes.length > 10 || new Set(codes).size !== codes.length || codes.some(code => typeof code !== 'string' || !/^\d{6,18}$/.test(code))) throw new Error('Choose valid SNOMED CT concepts.');
    return { report: result, ...(codes.length ? { snomedCodes: codes } : {}) };
  }
  let values = input?.values;
  const notDone = input.notDone ?? [], pending = input.pending ?? [];
  if (!Array.isArray(notDone) || notDone.some(id => !testIds.includes(id) || values?.[id] !== undefined) || new Set(notDone).size !== notDone.length) throw new Error('Mark only ordered tests without a value as not done.');
  if (!Array.isArray(pending) || pending.some(id => !testIds.includes(id) || values?.[id] != null || notDone.includes(id)) || new Set(pending).size !== pending.length) throw new Error('Mark only ordered tests without a value as pending.');
  if (patient && testIds.includes('egfr') && values?.egfr === undefined && !notDone.includes('egfr') && !pending.includes('egfr') && Number.isFinite(values?.creatinine)) {
    const egfr = egfrFrom(values.creatinine, patient);
    if (egfr !== null) values = { ...values, egfr };
  }
  if (!testIds.length || !values || typeof values !== 'object' || Array.isArray(values) || input.report !== undefined || Object.keys(values).some(id => !testIds.includes(id))) throw new Error('Enter results only for the ordered tests.');
  // Analytes marked not done are released without a value. SIM14 1L2: other blank analytes of a panel are simply not reported.
  // SIM14 3L1: a value outside the measuring range ("<1") keeps its sign; the limit is the stored value, so flags and trends use it.
  const censored = input.censored ?? {};
  if (!censored || typeof censored !== 'object' || Array.isArray(censored) || Object.entries(censored).some(([id, sign]) => !['<', '>'].includes(sign) || typeof values[id] !== 'number')) throw new Error('Use < or > only before an entered number.');
  // The typed decimals of a value (1 to 6) must not round it: 6 may be "6,0", 6.25 may not be "6,3".
  const decimals = input.decimals ?? {};
  if (!decimals || typeof decimals !== 'object' || Array.isArray(decimals) || Object.entries(decimals).some(([id, count]) => !Number.isInteger(count) || count < 1 || count > 6 || typeof values[id] !== 'number' || Number(values[id].toFixed(count)) !== values[id])) throw new Error('Check the decimals of the entered values.');
  const result = {}, shown = {};
  for (const id of testIds) {
    const value = enteredValue(id, values[id]);
    if (notDone.includes(id) || value === undefined || value === null) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) >= 1e6 || (value < 0 && tests[id].reference[0] >= 0)) throw new Error(`Enter a valid number for ${tests[id].shortLabel}.`);
    result[id] = value;
    // A haematocrit typed as a fraction is stored in %, so its typed decimals no longer apply.
    if (decimals[id] && value === values[id]) shown[id] = decimals[id];
  }
  if (!Object.keys(result).length) throw new Error('Enter at least one result.');
  return { values: result, ...(notDone.length ? { notDone } : {}), ...(pending.length ? { pending } : {}), ...(Object.keys(censored).length ? { censored } : {}), ...(Object.keys(shown).length ? { decimals: shown } : {}) };
}

// Doctors and residents on the patient's care team acknowledge released results.
export const escalationDue = (row, at = getDemoNow()) => Boolean(row?.escalation && Date.parse(row.escalation.dueAt) <= Date.parse(at));
// The clinician who ordered the test may acknowledge it even when not on the care team (e.g. the ED doctor after admission).
const orderOf = (row, context) => (context.orders || []).find(item => item.id === row?.orderId) || (context.imagingOrders || []).find(item => item.id === row?.imagingOrderId);
const orderedBy = (user, row, context) => {
  const order = orderOf(row, context);
  return order ? order.requesterId === user.id : Boolean(row?.requester) && row.requester === user.name;
};
// The responsible clinician of the patient's active stay (e.g. the admitting surgeon) owns its results too.
const responsibleFor = (user, patientId, context) => (context.records || []).find(record => record.patient.id === patientId)?.encounters?.some(item => item.status === 'Active' && item.responsibleUserId === user.id);
// A critical result may also be acknowledged by a doctor assigned to the ward the patient is on (the ward doctor on duty).
// Only an assigned ward counts (wardAssigned, set by the server): the organisation's default ward is not an assignment.
export const isCritical = row => row?.critical === true || Boolean(row?.aki) || criticalValues(row).length > 0;
const onPatientWard = (user, patientId, context) => { const ward = (context.records || []).find(record => record.patient.id === patientId)?.patient.location?.ward; return Boolean(user.wardAssigned && user.wardId && ward) &&departments.some(department => department.wards.some(item => item.id === user.wardId && item.label === ward)); };
// SIM13 1R2: a doctor covering the patient (e.g. on call at night) may acknowledge a critical result on behalf of its owner; their name is kept.
export const mayAcknowledgeOnBehalf = (user, patientId, row) => canPrescribe(user) && row?.patientId === patientId && isCritical(row);
const pendingOwner = (row, context) => row?.orderId && context.careTransitions?.rows?.find(item =>
  item.kind === 'Pending result' && item.status === 'Active' && item.patientId === row.patientId && item.orderId === row.orderId);
export const mayAcknowledge = (user, patientId, context, row = null, now = getDemoNow()) => canPrescribe(user) && (careTeamFor(patientId, context).some(person => person.id === user.id) || row?.patientId === patientId && orderedBy(user, row, context) || responsibleFor(user, patientId, context) || row?.patientId === patientId && isCritical(row) && onPatientWard(user, patientId, context) || row?.patientId === patientId && escalationDue(row, now) && row.escalation.userId === user.id || row?.patientId === patientId && pendingOwner(row, context)?.responsibleId === user.id);
// F139: who answers for an unacknowledged result: the escalation doctor once due, else the responsible doctor of a current admission, else the orderer.
export const resultOwner = (row, context, now = getDemoNow()) => {
  const record = (context.records || []).find(item => item.patient.id === row.patientId);
  // Wave 8: an inpatient's result goes to the doctor now responsible for the stay (a take-over moves it), not an orderer who may be off shift.
  // SIM12 2L2/3P4: a critical result goes first to the clinician who ordered it (e.g. the on-call resident), who acts on it now.
  const order = orderOf(row, context), orderer = order?.requester || row.requester;
  if (escalationDue(row, now)) return row.escalation.userName;
  // SIM13 4L6: a nurse's order (e.g. a culture on a verbal order) reports to the responsible doctor, not to the nurse.
  const stay = record && activeEncounter(record, 'Inpatient'), assigned = pendingOwner(row, context);
  if (assigned && !stay) return assigned.responsible;
  if (orderer && isCritical(row) && order?.requesterRole !== 'nurse') return orderer;
  return stay?.responsible || orderer || (record && activeEncounter(record)?.responsible) || record?.patient.clinician || '';
};
// SIM13 5X2/3X1: a critical imaging finding goes to the requester and to the doctor responsible for the current stay. people: staff.
export const criticalImagingRecipients = (row, context) => {
  const record = (context.records || []).find(item => item.patient.id === row.patientId);
  const requester = orderOf(row, context)?.requesterId || (context.people || []).find(person => person.name === row.requester)?.id;
  return [...new Set([requester, record && activeEncounter(record)?.responsibleUserId].filter(Boolean))];
};
// SIM14 4L1: the doctors a laboratory message about a result reaches: the orderer and the doctor responsible for the current stay.
export const resultDoctors = (row, context) => {
  const ids = criticalImagingRecipients(row, { ...context, people: staff });
  const ownerId = pendingOwner(row, context)?.responsibleId;
  if (ownerId && !ids.includes(ownerId)) ids.push(ownerId);
  return ids.filter(id => canPrescribe(staff.find(person => person.id === id)));
};
// One acknowledgement per source version: an amendment asks for a new one. Sources: { sourceType, sourceId, version }.
export const isAcknowledged = (source, acknowledgements = []) => acknowledgements.some(item => item.sourceType === source.sourceType && item.sourceId === source.sourceId && item.sourceVersion === source.version);
const criticalValues = row => Object.entries(row?.values || {}).filter(([id, value]) => criticalFlag(id, value, row));
// The values one chart entry names. No abnormal value is ever cut and critical ones lead; normal values fill the rest of the limit.
export function entryValues(values, limit = 12) {
  const critical = item => Boolean(criticalFlag(item.testId, item.value, item.row || item));
  const flagged = values.filter(item => item.flag).toSorted((a, b) => Number(critical(b)) - Number(critical(a)));
  return [...flagged, ...values.filter(item => !item.flag).slice(0, Math.max(0, limit - flagged.length))];
}
// Results the laboratory phones through: critical values, values outside the stored reference range or a positive antibody screen.
export function resultReference(id, row) {
  const ref = referenceOf(id, row);
  if (ref?.needsGestation || ref?.unavailable || (row && gasIntervalMissing(id, row))) return [];
  return ref ? [ref.low, ref.high] : tests[id]?.reference || [];
}
export function resultFlag(id, value, row) {
  const [low, high] = resultReference(id, row), sign = signOf(id, row);
  // "<10" against an upper limit of 5 may still be normal, so a censored value flags only on its own side.
  return exceeds(value, high, sign) ? 'high' : sign !== '>' && (value < low || (sign === '<' && value <= low)) ? 'low' : '';
}
const outside = (row, id, value) => Boolean(resultFlag(id, value, row));
// SIM16: a positive local PCR of a register agent (influenza) is an abnormal result the ward is told about.
const positiveAgents = row => [...new Set(Object.entries(row?.qualitative || {}).filter(([id, value]) => tests[id]?.agentId && value === 'Positive').map(([id]) => tests[id].agentId))];
export const notifiable = row => criticalValues(row).length > 0 || row?.critical === true || row?.groupScreen?.antibodyScreen === 'Positive' || row?.groupScreen?.dat === 'Positive' || positiveAgents(row).length > 0 || Object.entries(row?.values || {}).some(([id, value]) => outside(row, id, value));
// SIM12 0L2: only critical results (and a positive antibody screen) must be phoned.
const phoneRequired = row => Boolean(criticalValues(row).length || row?.critical || row?.groupScreen?.antibodyScreen === 'Positive');
// SIM17 B4a: the release message asks for a call or message only where the notification section does (an alert organism too).
export const callRequired = row => phoneRequired(row) || positiveAgents(row).length > 0;
// SIM12 1L3/3L3: a phone call keeps what was read out: the critical (else abnormal) values, or the culture finding.
export function phonedContent(row) {
  const critical = criticalValues(row), values = Object.fromEntries(critical.length ? critical : Object.entries(row?.values || {}).filter(([id, value]) => outside(row, id, value)));
  const micro = row?.micro, finding = micro ? [micro.material, micro.positiveSets && `${micro.positiveSets}`, micro.gram, ...micro.organisms.map(entry => organisms.find(item => item.id === entry.organismId)?.label), ...micro.organisms.flatMap(entry => alertsFor(entry).map(agentShort))].filter(Boolean).join(' · ') : row?.groupScreen?.antibodyScreen === 'Positive' ? 'Antibody screen positive' : row?.groupScreen?.dat === 'Positive' ? 'DAT positive' : positiveAgents(row).map(agentLabel).join(' · ');
  return { ...(Object.keys(values).length ? { values } : {}), ...(finding ? { finding } : {}) };
}
const labSources = labResults => labResults.filter(row => releasedStatuses.includes(row.status)).map(row => ({ sourceType: 'lab', sourceId: row.id, patientId: row.patientId, version: row.version, row, critical: isCritical(row) }));
// Acute kidney injury warning stored by the server at release (ehr/deterioration.js akiAlert).
const akiText = (ctx, aki) => ctx.h(t('Acute kidney injury warning: creatinine {value} µmol/L, {ratio}× the lowest of 7 days, +{rise} µmol/L within 48 h', aki));
// Lab results plus W9 imaging reports (ctx.imagingSources: the same shape, with critical and detail()).
const allSources = ctx => [...labSources(ctx.labResults), ...(ctx.imagingSources || [])];
export const resultForEvent = (event, patientId, labResults = []) => labResults.find(row => row.patientId === patientId && (event.orderId ? row.orderId === event.orderId : row.sourceEventId === event.id));
// The latest values of these tests are loaded with every chart, however many newer panels it has.
export const keyResultTests = ['hb', 'creatinine', 'egfr', 'potassium', 'sodium', 'crp', 'glucose'];
// F155: the chart's review summary: which results are abnormal and whether they move towards or away from the reference range,
// and the latest recorded 12-lead ECG. Covers the three days up to the latest sample.
const reviewOrder = ['troponin', 'lactate', 'potassium', 'sodium', 'glucose', 'hb', 'creatinine', 'crp', 'pct', 'wbc', 'neut', 'plt', 'inr', 'alt', 'ast', 'bilirubin', 'alp', 'ggt'];
export function resultTrend(latest, previous, rowOf = () => null) {
  const source = rowOf(latest.resultId) || latest;
  if (gasIntervalMissing(latest.testId, source)) return 'unknown';
  const flag = resultFlag(latest.testId, latest.value, source);
  if (!flag) return 'normal';
  if (!previous || previous.material !== latest.material || latest.censored || previous.censored) return 'abnormal';
  const [low, high] = resultReference(latest.testId, source), moved = latest.value - previous.value;
  // shortcut: one rule for every test, a tenth of the range plus the distance outside it, until the laboratory supplies reference change values.
  const distance = Math.max(previous.value - high, low - previous.value, 0);
  if (Math.abs(moved) < (high - low + distance) / 10) return 'abnormal';
  return (moved > 0) === (flag === 'high') ? 'worsening' : 'improving';
}
export function reviewSummary(record, now = getDemoNow(), encounterId = 'all', rowOf = () => null) {
  const past = time => Date.parse(time) <= Date.parse(now);
  const observations = encounterRows(record?.observations || [], encounterId).filter(item => tests[item.testId] && Number.isFinite(item.value) && past(item.time))
    .toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const since = Date.parse(observations.at(-1)?.time) - 3 * 864e5, rank = list => id => (list.indexOf(id) + 1) || 99;
  const labs = [...Map.groupBy(observations, item => item.testId)].flatMap(([testId, rows]) => {
    const latest = rows.at(-1), previous = rows.at(-2) || null, trend = resultTrend(latest, previous, rowOf);
    // The header shows the eGFR.
    return testId !== 'egfr' && Date.parse(latest.time) > since ? [{ testId, latest, previous, trend }] : [];
  }).toSorted((a, b) => rank(reviewOrder)(a.testId) - rank(reviewOrder)(b.testId));
  // An ECG event carries its interpretation as `result` once the recording is saved (server/ehr-orders.mjs).
  const ecg = encounterRows(record?.events || [], encounterId).filter(event => event.label === 'ECG' && event.status === 'Done' && event.result && past(event.doneAt || event.time))
    .toSorted((a, b) => Date.parse(b.doneAt || b.time) - Date.parse(a.doneAt || a.time))[0] || null;
  return { labs, ecg };
}

export function changesSinceYesterday(observations, now = getDemoNow()) {
  const today = tallinnDate(now), yesterday = addDays(today, -1), cutoff = Date.parse(now);
  const previous = new Map(), current = new Map();
  for (const sample of observations) {
    const time = Date.parse(sample.time);
    if (!Number.isFinite(sample.value) || !Number.isFinite(time) || time > cutoff) continue;
    const day = tallinnDate(time);
    if (day !== yesterday && day !== today) continue;
    const samples = day === today ? current : previous, last = samples.get(sample.testId);
    if (!last || time >= Date.parse(last.time)) samples.set(sample.testId, sample);
  }
  const pairs = Object.keys(tests).filter(id => previous.has(id) && current.has(id))
    .map(id => ({ test: tests[id], previous: previous.get(id), current: current.get(id) }));
  return { yesterday, pairs };
}

// Two specimens can share a collection time. Keep their source records and reference intervals separate.
export function sampleColumns(observations) {
  const samples = Map.groupBy(observations, item => JSON.stringify([item.encounterId, item.time, item.resultId]));
  return Array.from(samples.values(), rows => ({
    time: rows[0].time, ...(rows[0].material !== undefined ? { material: rows[0].material } : {}), encounterId: rows[0].encounterId, cells: new Map(rows.map(item => [item.testId, item])),
  }));
}

// Browser rendering; ctx is the app state plus its helpers (h, num, stamp, dialog, openDialog, saveChange, item).
const r = (ctx, value) => ctx.h(recordText(value));
export function labRangeText(ref, num) {
  if (ref.unavailable) return t('Reference interval unavailable');
  if (ref.needsGestation) return recordText(ref.basis);
  if (ref.exchange) {
    const text = t('Phototherapy >{high}, exchange transfusion >{exchange} ({weeks} weeks, {hours} h)', {
      high: num(ref.high), exchange: num(ref.exchange), weeks: ref.weeks, hours: num(ref.hours),
    });
    return ref.estimated ? text + ' · ' + t('Age estimated from date of birth') : text;
  }
  return [ref.low, ref.high].map(num).join('–') + (ref.trimester ? ' · ' + recordText(ref.basis) : '');
}
const thresholdMessage = (id, value, row) => {
  if (!referenceOf(id, row)?.exchange || resultFlag(id, value, row) !== 'high') return '';
  return criticalFlag(id, value, row) ? t('Above the exchange transfusion threshold') : t('Above the phototherapy threshold');
};
const valueText = (ctx, id, value, badge = true, row = null) => {
  const test = tests[id], flag = { high: '↑', low: '↓' }[resultFlag(id, value, row)];
  const message = thresholdMessage(id, value, row);
  // SIM14 2N9: a unitless value (INR) has no trailing space before a following comma.
  return `${ctx.h(row?.censored?.[id] || '')}${resultNumber(value, row?.decimals?.[id], ctx.num)}${test.unit ? ` ${ctx.h(test.unit)}` : ''}${flag ? ` ${flag}` : ''}${badge && criticalFlag(id, value, row) ? ` <span class="badge news-high">${ctx.h(t('Critical'))}</span>` : ''}${message ? ' · ' + ctx.h(message) : ''}`;
};
// LR3/ID3: an antibiotic reported against an organism that the patient is allergic to (by name or class).
const antibioticAllergyTerms = {
  amp: ['penicillin', 'penitsilliin', 'ampicillin', 'ampitsilliin'], oxa: ['penicillin', 'penitsilliin', 'oxacillin', 'flucloxacillin'], tzp: ['penicillin', 'penitsilliin', 'piperacillin'],
  cxm: ['cephalosporin', 'tsefalosporiin', 'cefuroxime'], cro: ['cephalosporin', 'tsefalosporiin', 'ceftriaxone'],
  sxt: ['co-trimoxazole', 'cotrimoxazole', 'kotrimoksasool', 'trimethoprim', 'sulfamethoxazole', 'sulfonamide', 'sulpha', 'sulfa'],
};
export function susceptibilityAllergy(antibioticId, patient) {
  const terms = antibioticAllergyTerms[antibioticId] || [antibiotics.find(item => item.id === antibioticId)?.label.toLowerCase()].filter(Boolean);
  const texts = [...(patient?.allergies || []).filter(text => !/No known/i.test(text)), ...(patient?.allergyDetails || []).filter(item => item.certainty !== 'Refuted').map(item => item.allergen || '')];
  return texts.find(text => terms.some(term => text.toLowerCase().includes(term))) || null;
}
// R9: culture results as an antibiogram (organism, quantity, MIC and S/I/R per antibiotic); LT6: preliminary or final.
export function microText(ctx, micro, patient = null) {
  const { h } = ctx, name = list => id => r(ctx, list.find(item => item.id === id)?.label || id);
  const cdiff = cdiffTests.filter(([id]) => micro.cdiff?.[id]).map(([id, label]) => `${h(t(label))}: <strong>${h(t(micro.cdiff[id]))}</strong>`).join(' · ');
  const head = `<p class="small"><span class="badge ${micro.preliminary ? 'amber' : 'teal'}">${h(t(micro.preliminary ? 'Preliminary' : 'Final'))}</span> <strong>${r(ctx, micro.material)}</strong>${micro.growth == null ? '' : ` · ${ctx.h(t(micro.growth ? 'Growth' : 'No growth'))}`}${micro.gram ? ` · ${h(t('Gram stain'))}: ${h(t(micro.gram))}` : ''}${micro.positiveSets ? ` · ${h(t('Positive sets'))}: ${h(micro.positiveSets)}${!micro.preliminary && micro.positiveSets[0] < micro.positiveSets[2] ? ` · ${h(t('No growth in the other sets'))}` : ''}` : ''}${micro.timeToPositivity ? ` · ${h(t('Time to positivity {hours} h', { hours: ctx.num(micro.timeToPositivity) }))}` : ''}${micro.comment ? ` · ${h(micro.comment)}` : ''}</p>${cdiff ? `<p class="small">${cdiff}</p>` : ''}`;
  return head + micro.organisms.map(entry => {
    const alerts = alertsFor(entry).map(id => ` <span class="badge news-high" title="${ctx.h(recordText(agentLabel(id)))}">${r(ctx, agentShort(id))}</span>`).join('');
    const allergy = id => { const found = susceptibilityAllergy(id, patient); return found ? ` <span class="badge news-high" title="${h(recordText(found))}">${h(t('Patient allergy'))}</span>` : ''; };
    const rows = Object.entries(entry.susceptibility).map(([id, item]) => `<tr><td>${name(antibiotics)(id)}${allergy(id)}</td><td>${item.mic === undefined ? '–' : ctx.num(item.mic)}</td><td><span class="badge ${item.sir === 'R' ? 'news-high' : item.sir === 'I' ? 'amber' : 'teal'}">${h(item.sir)}</span></td></tr>`).join('');
    return `<div class="report-block"><div class="eyebrow"><em>${name(organisms)(entry.organismId)}</em>${entry.quantity ? ` · ${r(ctx, entry.quantity)}` : ''}${alerts}</div>${rows ? `<div class="table-scroll"><table class="antibiogram"><thead><tr><th>${h(t('Antibiotic'))}</th><th>${h(t('MIC (mg/L)'))}</th><th>${h(t('Interpretation'))}</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}</div>`;
  }).join('');
}
const referenceText = (ctx, entry) => {
  if (!entry.references) return '';
  const ranges = Object.entries(entry.references).map(([id, ref]) => {
    const basis = ref.unavailable || ref.exchange || ref.trimester || ref.needsGestation ? '' : ` (${r(ctx, ref.basis)})`;
    return `${r(ctx, tests[id].shortLabel)} ${ctx.h(labRangeText(ref, ctx.num))}${basis}`;
  });
  const { analyser, method } = Object.values(entry.references)[0];
  return `<p class="small muted">${ctx.h(t('Reference ranges by method'))}: ${[ranges.join(', '), analyser && r(ctx, analyser), method && r(ctx, method)].filter(Boolean).join(' · ')}</p>`;
};
const contentText = (ctx, entry) => entry.custom
  ? `<div class="report-block"><strong>${h(entry.custom.name)}</strong><p>${h(entry.custom.value)} ${h(entry.custom.unit || '')}</p>${entry.custom.reference ? `<p class="small muted">${h(t('Reference interval'))} · ${h(entry.custom.reference)}</p>` : ''}</div>`
  : entry.qualitative
  ? `<div class="event-results">${Object.entries(entry.qualitative).map(([id, value]) => `<span class="result-chip"><span>${r(ctx, tests[id].shortLabel)}</span><strong>${ctx.h(tests[id].elhr ? value : t(value))}</strong></span>`).join('')}</div>`
  : entry.groupScreen ? `<div class="event-results">${[['Blood group', entry.groupScreen.bloodGroup], ['Antibody screen', entry.groupScreen.antibodyScreen], [screenLabel.dat, entry.groupScreen.dat]].filter(([, value]) => value).map(([label, value]) => `<span class="result-chip"><span>${ctx.h(t(label))}</span><strong>${value === 'Positive' ? `<span class="badge news-high">${ctx.h(t('Positive'))}</span>` : ctx.h(t(value))}</strong></span>`).join('')}</div>`
  : entry.micro ? microText(ctx, entry.micro, (ctx.records || []).find(record => record.patient.id === entry.patientId)?.patient) : entry.report
  ? (entry.surgicalSpecimen ? `<p class="small"><strong>${ctx.h(t('Surgical specimens'))}</strong>: ${surgicalSpecimenText(entry.surgicalSpecimen)}</p>` : '') + pathologyFields.filter(([id]) => entry.report[id]).map(([id, label]) => `<div class="report-block"><div class="eyebrow">${ctx.h(t(label))}</div>${richText(entry.report[id])}</div>`).join('') + `<p class="small">${ctx.h(t('Stains'))}: ${ctx.h((entry.stains || []).join(', '))}</p>${entry.snomedCodes?.length ? `<p class="small">SNOMED CT: ${entry.snomedCodes.map(ctx.h).join(', ')}</p>` : ''}`
  : `<div class="event-results">${Object.entries(entry.values).map(([id, value]) => `<span class="result-chip"><span>${r(ctx, tests[id].shortLabel)}</span><strong>${valueText(ctx, id, value, true, entry)}</strong></span>`).join('')}</div>${referenceText(ctx, entry)}`;
export const acknowledgeButton = (ctx, sourceType, row) => (mayAcknowledge(ctx.currentUser, row.patientId, ctx, row) || mayAcknowledgeOnBehalf(ctx.currentUser, row.patientId, row)) && !isAcknowledged({ sourceType, sourceId: row.id, version: row.version }, ctx.acknowledgements)
  ? `<button class="secondary-button" data-acknowledge="${sourceType}|${ctx.h(row.id)}">${ctx.h(t('Review and acknowledge'))}</button>` : '';

// Where and when the sample was taken: another laboratory (SIM12 1E3), or the collection and receipt times.
function sampleSource({ h, stamp, orders }, row) {
  // A requested tube is useful context, but does not confirm the material actually received.
  const requested = row.orderId && orders?.find(order => order.id === row.orderId && order.patientId === row.patientId)?.specimen;
  return (row.material !== undefined ? `<p class="small">${h(recordText(row.material || 'Unknown blood sample type'))}${!row.references && Object.keys(row.values || {}).some(id => gasIntervalMissing(id, row)) ? ' · ' + h(t('Reference interval unavailable')) : ''}</p>`
    : requested && !row.micro ? `<p class="small">${h(t('Ordered specimen'))} · ${h(recordText(requested))}</p>` : '')
  + (row.external ? `<p class="small"><span class="badge neutral">${h(t('External'))}</span> ${h(row.external.lab)} · ${h(t('Sample time'))} ${stamp(row.time)}</p>` : '')
  + (row.collectedAt || row.receivedAt ? `<p class="small muted">${[row.collectedAt && `${h(t('Collected'))} ${stamp(row.collectedAt)}`, row.receivedAt && `${h(t('Specimen received'))} ${stamp(row.receivedAt)}`].filter(Boolean).join(' · ')}</p>` : '');
}
// Review ownership for routine reports visible in the patient's results table.
export function routineReviewHandoffs(results, ctx) {
  return [...new Set(results)].filter(row => row && row.patientId === ctx.patientId && releasedStatuses.includes(row.status) &&
    !isCritical(row) && !isAcknowledged({ sourceType: 'lab', sourceId: row.id, version: row.version }, ctx.acknowledgements) &&
    !mayAcknowledge(ctx.currentUser, row.patientId, ctx, row)).map(row => {
    const owner = resultOwner(row, ctx), { h, stamp } = ctx;
    return `<p class="small"><button class="source-link" data-text-result="${h(row.id)}">${row.custom ? h(row.custom.name) : r(ctx, row.label)}</button> · ${stamp(row.time)} · ${h(t(owner ? 'Awaiting clinical acknowledgement by {name}' : 'Clinical acknowledgement pending', { name: owner }))}</p>`;
  }).join('');
}

// A released result: values or report, amendment history and acknowledgement state.
export function resultDetail(row, ctx, { acknowledge = true } = {}) {
  if (!row || !releasedStatuses.includes(row.status)) return '';
  const { h, stamp } = ctx;
  const ack = ctx.acknowledgements.filter(item => item.sourceType === 'lab' && item.sourceId === row.id && item.sourceVersion === row.version).at(-1);
  const review = acknowledge && !ack ? acknowledgeButton(ctx, 'lab', row) : '';
  const reviewOwner = acknowledge && !ack && !review && !isCritical(row) ? resultOwner(row, ctx) : '';
  const handoff = reviewOwner ? `<p class="small muted">${h(t('Contact {name} to review the result or arrange cover.', { name: reviewOwner }))}</p>` : '';
  const amendments = row.amendments.length ? `<details><summary>${h(t('Earlier versions ({count})', { count: row.amendments.length }))}</summary>${row.amendments.map(item => `<p class="small muted">${stamp(item.at)} · ${h(item.by)} · ${h(t('Reason'))}: ${h(['Partial report update', 'Final report'].includes(item.reason) ? t(item.reason) : item.reason)}</p>${numericDisposition(item, h)}${contentText(ctx, item)}`).join('')}</details>` : '';
  return `<div class="lab-result-detail stack"><p class="small"><span class="badge ${row.pending?.length || row.status === 'Amended' ? 'amber' : 'teal'}">${h(t(row.pending?.length ? 'Partially released' : row.status))}</span> ${h(t(row.external && !row.orderId ? 'Entered by {name}' : 'Released by {name}', { name: row.releasedBy }))} · ${stamp(row.releasedAt)}</p>${sampleSource(ctx, row)}${numericDisposition(row, h)}${row.pointOfCare ? `<p class="small"><span class="badge neutral">${h(t('Point of care'))}</span> ${h(t('Measured at the bedside by {name}, wristband checked', { name: row.pointOfCare.by }))}</p>` : ''}${contentText(ctx, row)}${row.report ? `<button class="secondary-button" data-pathology-slides="${h(row.id)}">${h(t('View slides (demo)'))}</button>` : ''}${criticalNotification(ctx, row)}${amendments}<p class="small muted">${ack ? `${h(t('Acknowledged by {name}', { name: ack.userName }))} · ${stamp(ack.at)}` : h(t('Not yet acknowledged'))}</p>${ack?.comment ? richText(ack.comment) : ''}${review}${handoff}</div>`;
}

// SIM14 4L1: the laboratory messages the ordering and responsible doctors about any result that needs action (a trough above target, advice on anti-D).
const doctorMessages = (ctx, row) => (row.doctorMessages || []).map(item => `<p class="small"><span class="badge teal">${ctx.h(t('Messaged'))}</span> ${ctx.h(item.recipients.join(', '))} · ${ctx.stamp(item.at)} · ${ctx.h(item.by)}${item.urgent ? ` · ${ctx.h(t('Urgent'))}` : ''}</p><p class="small">${ctx.h(item.text)}</p>`).join('');
const messageButton = (ctx, row) => ctx.currentUser?.role === 'laboratory' ? `<button class="secondary-button" data-lab-message="${ctx.h(row.id)}">${ctx.h(t('Message the responsible doctor'))}</button>` : '';
const criticalNotification = (ctx, row) => {
  if (!notifiable(row)) return row.doctorMessages?.length || ctx.currentUser?.role === 'laboratory' ? `<section class="stack">${doctorMessages(ctx, row)}<div class="row wrap">${messageButton(ctx, row)}</div></section>` : '';
  // LX2/LX6: the first person to phone is the orderer or responsible clinician; the escalation doctor comes after the delay.
  // SIM13 2W4: the same owner as the banner and the work list (the escalation doctor once due).
  const owner = resultOwner(row, ctx), lab = ctx.currentUser?.role === 'laboratory';
  // An abnormal value shows its calls, if any.
  const critical = phoneRequired(row);
  if (!critical && !lab && !(row.phoneCalls || []).length && !row.doctorMessages?.length) return '';
  return `<section class="stack"><strong>${ctx.h(t(criticalValues(row).length || row.critical ? 'Critical result notification' : 'Abnormal result notification'))}</strong>${critical ? '' : positiveAgents(row).length ? `<p class="small"><strong>${ctx.h(t('Alert organism: phone or message the responsible doctor so the ward can isolate.'))}</strong></p>` : `<p class="small muted">${ctx.h(t('No phone call is required for a non-critical result.'))}</p>`}${(row.phoneCalls || []).map(call => `<p class="small"><span class="badge teal">${ctx.h(t('Phoned'))}</span> ${ctx.h(call.recipient)} · ${ctx.stamp(call.at)} · ${ctx.h(call.by)} · ${ctx.h(t(call.readBack ? 'Read-back confirmed' : 'Read-back not confirmed'))}${call.values || call.finding ? ` · ${[...Object.entries(call.values || {}).map(([id, value]) => `${r(ctx, tests[id]?.shortLabel || id)} ${valueText(ctx, id, value, false, row)}`), ...(call.finding ? [call.finding.split(' · ').map(part => r(ctx, part)).join(' · ')] : [])].join(', ')}` : ''}</p>`).join('')}${owner && critical ? `<p class="small">${ctx.h(t('Responsible: {name}', { name: owner }))}</p>` : ''}${(row.phoneCalls || []).length || !critical ? '' : `<p class="small muted">${ctx.h(t(isAcknowledged({ sourceType: 'lab', sourceId: row.id, version: row.version }, ctx.acknowledgements) ? 'No phone call recorded; a doctor has acknowledged the result' : 'Not yet phoned'))}</p>`}${row.escalation ? `<p class="small">${ctx.h(t(escalationDue(row) ? 'Escalated to {name}' : 'Escalates to {name} unless a doctor acknowledges it first', { name: row.escalation.userName }))} · ${ctx.stamp(row.escalation.dueAt)}</p>` : ''}${doctorMessages(ctx, row)}${lab ? `<div class="row wrap"><button class="secondary-button" data-lab-call="${ctx.h(row.id)}">${ctx.h(t((row.phoneCalls || []).length ? 'Record another phone call' : 'Record phone notification'))}</button>${messageButton(ctx, row)}</div>` : ''}</section>`;
};

// R9: the analyser (method and laboratory) decides which reference range is stored with the result.
export const defaultAnalyser = testIds => ({ blood: 'sysmex', gas: 'abl' })[tests[testIds[0]]?.group] || 'cobas';
const analyserField = (ctx, testIds, row) => `<label class="field">${ctx.h(t('Analyser and method'))}<span class="select-wrap"><select data-searchable id="result-analyser" aria-label="${ctx.h(t('Analyser and method'))}">${analysers.map(item => `<option value="${item.id}" ${(row?.analyserId || defaultAnalyser(testIds)) === item.id ? 'selected' : ''}>${r(ctx, item.label)} · ${r(ctx, item.method)}</option>`).join('')}</select></span></label>`;
// MIC inputs for the antibiotics tested against one organism: an MIC, or S/I/R when no MIC is available; blank is not tested.
// The S/I/R an MIC gives and the alert organism (MRSA, ESBL, ...) show while typing (labResultInput).
export const micInputs = (ctx, index, organismId, given = {}) => { const alerts = organismId ? alertsFor({ organismId, susceptibility: given }).map(id => r(ctx, agentLabel(id))).join(' · ') : ''; return `<strong class="result-flag critical" data-micro-alert="${index}" aria-live="polite" ${alerts ? '' : 'hidden'}>${alerts}</strong>` + (organisms.find(item => item.id === organismId)?.panel || []).map(id => {
  const label = r(ctx, antibiotics.find(item => item.id === id).label), item = given[id], mic = item?.mic !== undefined;
  return `<label class="field">${label}<input data-micro-mic="${index}|${id}" inputmode="decimal" autocomplete="off" value="${mic ? ctx.h(ctx.num(item.mic)) : ''}"/><span class="select-wrap"><select data-micro-sir="${index}|${id}" aria-label="${label}: ${ctx.h(t('S, I or R without MIC'))}"><option value="">–</option>${interpretations.map(sir => `<option ${!mic && item?.sir === sir ? 'selected' : ''}>${sir}</option>`).join('')}</select></span><small class="result-flag" data-micro-flag="${index}|${id}">${mic ? item.sir : ''}</small></label>`;
}).join(''); };
// No defaults that could be released unread: organism, amount and growth start blank; the material follows the ordered specimen.
function microEntry(ctx, micro, specimen = '', assayOnly = false) {
  const { h } = ctx, options = (list, selected, blank) => `${blank ? '<option value="">–</option>' : ''}${list.map(([id, label]) => `<option value="${h(id)}" ${id === selected ? 'selected' : ''}>${r(ctx, label)}</option>`).join('')}`;
  const row = index => { const entry = micro?.organisms?.[index]; return `<fieldset class="micro-organism"><legend>${h(t('Organism {number}', { number: index + 1 }))}</legend><div class="field-grid"><label class="field">${h(t('Organism'))}<span class="select-wrap"><select data-searchable id="micro-organism-${index}" data-micro-organism="${index}" aria-label="${h(t('Organism'))}">${options(organisms.map(item => [item.id, item.label]), entry?.organismId ?? '', true)}</select></span></label><label class="field">${h(t('Amount (optional)'))}<span class="select-wrap"><select data-micro-quantity="${index}" aria-label="${h(t('Amount'))}">${options(growthQuantities.map(item => [item, item]), entry?.quantity || '', true)}</select></span></label></div><div class="result-entry" data-micro-mics="${index}">${micInputs(ctx, index, entry?.organismId ?? '', entry?.susceptibility)}</div></fieldset>`; };
  const growth = micro?.growth === true ? 'true' : micro?.growth === false ? 'false' : '';
  const setCount = +(/(\d) sets/.exec(specimen)?.[1] || micro?.positiveSets?.split('/')[1] || 1);
  const assayFields = `<div class="field-grid">${cdiffTests.map(([id, label]) => `<label class="field">${h(t(label))}<span class="select-wrap"><select data-micro-cdiff="${id}" aria-label="${h(t(label))}">${options(cdiffResults.map(item => [item, item]), micro?.cdiff?.[id] || '', true)}</select></span></label>`).join('')}</div>`;
  const comment = `<label class="field">${h(t('Comment (optional)'))}<input id="micro-comment" maxlength="500" value="${h(micro?.comment || '')}"/></label>`;
  if (assayOnly) return `<strong>${r(ctx, 'Stool')}</strong>${assayFields}${comment}`;
  return `<div class="field-grid"><label class="field">${h(t('Specimen material'))}<span class="select-wrap"><select data-searchable id="micro-material" aria-label="${h(t('Specimen material'))}">${options(materials.map(item => [item, item]), micro?.material || materials.find(item => specimen.startsWith(item)) || '', true)}</select></span></label><label class="field">${h(t('Growth'))}<span class="select-wrap"><select id="micro-growth" aria-label="${h(t('Growth'))}">${options([['true', 'Growth'], ['false', 'No growth']], growth, true)}</select></span></label><label class="field">${h(t('Gram stain'))}<span class="select-wrap"><select id="micro-gram" aria-label="${h(t('Gram stain'))}">${options(gramFindings.map(item => [item, item]), micro?.gram || '', true)}</select></span></label>${setCount > 1 ? `<label class="field">${h(t('Positive sets'))}<span class="select-wrap"><select id="micro-sets" aria-label="${h(t('Positive sets'))}">${options(Array.from({ length: setCount }, (_, i) => [`${i + 1}/${setCount}`, `${i + 1}/${setCount}`]), micro?.positiveSets || '', true)}</select></span></label>` : ''}${specimen.startsWith('Blood culture') || micro?.material === 'Blood culture' ? `<label class="field">${h(t('Time to positivity (h, optional)'))}<input id="micro-ttp" inputmode="decimal" autocomplete="off" value="${micro?.timeToPositivity ? h(ctx.num(micro.timeToPositivity)) : ''}"/></label>` : ''}</div>${specimen.startsWith('Stool') || micro?.cdiff ? `${assayFields}` : ''}${row(0)}${row(1)}<p class="small muted">${h(t('MIC in mg/L; S, I or R follows from the demo breakpoints.'))} ${h(t('Leave an antibiotic blank when it was not tested. Growth without an identified organism is released as preliminary with the Gram stain or the finding in the comment; no growth is released as final.'))}</p>${comment}`;
}

// Entry form in the laboratory work item: values or report sections, then release; released results are amended with a reason.
// The range the release will apply (analyser, sex, and age at collection as the server takes it), so a value reads the same before and after release.
export const entryReference = (ctx, item, analyserId, id) => {
  const record = ctx.records?.find(record => record.patient.id === item.patientId);
  const order = item.orderId && ctx.orders?.find(order => order.id === item.orderId && order.patientId === item.patientId);
  return { ...(order?.material ? { material: order.material } : {}), ...sampleReference(id, order, referenceFor(id, analyserId, record?.patient, (ctx.infectionOncology?.config || labSeedConfig).referenceRanges || [], item.collectedAt || item.time || undefined, record?.specialties)) };
};
// The flag a typed value gets against the range the form shows, so High, Low and Critical are visible before release.
const entryFlag = (id, value, ref, sign) => {
  const entered = enteredValue(id, value);
  if (!Number.isFinite(entered) || ref.needsGestation || ref.unavailable) return '';
  const row = { material: ref.material, references: { [id]: ref }, censored: { [id]: sign } };
  const critical = criticalFlag(id, entered, row), message = thresholdMessage(id, entered, row);
  if (critical) return `${t('Critical')} ${critical === 'low' ? '↓' : '↑'}${message ? ' · ' + message : ''}`;
  return message || { high: `${t('High')} ↑`, low: `${t('Low')} ↓` }[resultFlag(id, entered, row)] || '';
};
export function labResultInput(target) {
  // F121: another analyser changes the range the release stores, so the shown range and flags follow the choice.
  if (target.id === 'result-analyser') {
    for (const input of target.closest('section')?.querySelectorAll('[data-result-test]') || []) {
      const [low, high, text] = JSON.parse(input.dataset.refs || '{}')[target.value] || [];
      if (text === undefined) continue;
      Object.assign(input.dataset, { refLow: low, refHigh: high });
      const range = input.parentElement.querySelector('[data-result-range]');
      if (range) range.textContent = text;
      labResultInput(input);
    }
    return;
  }
  if (target.dataset?.microMic || target.dataset?.microSir) {
    const box = target.closest('[data-micro-mics]'), index = box.dataset.microMics, organismId = box.closest('fieldset')?.querySelector('[data-micro-organism]')?.value, susceptibility = {};
    for (const input of box.querySelectorAll('[data-micro-mic]')) {
      const id = input.dataset.microMic.split('|')[1], text = input.value.trim().replace(',', '.'), mic = /^(\d+\.?\d*|\.\d+)$/.test(text) && Number(text) > 0 ? Number(text) : NaN;
      const sir = Number.isFinite(mic) ? interpret(id, mic) : box.querySelector(`[data-micro-sir="${index}|${id}"]`)?.value;
      box.querySelector(`[data-micro-flag="${index}|${id}"]`).textContent = Number.isFinite(mic) ? sir : '';
      if (sir) susceptibility[id] = { sir };
    }
    const alert = box.querySelector('[data-micro-alert]');
    alert.textContent = organismId ? alertsFor({ organismId, susceptibility }).map(id => recordText(agentLabel(id))).join(' · ') : '';
    alert.hidden = !alert.textContent;
    return;
  }
  if (!target.dataset?.resultTest) return;
  // SIM12 0L6: a blank eGFR shows the value the release will calculate from the typed creatinine (same formula as the server).
  const egfr = target.dataset.resultTest === 'creatinine' && target.closest('section')?.querySelector('[data-result-test="egfr"]');
  if (egfr) { const number = Number(target.value.trim().replace(',', '.')), value = target.value.trim() ? egfrFrom(number, JSON.parse(egfr.dataset.egfrPatient || '{}')) : null; egfr.placeholder = value === null ? '' : t('Calculated: {value}', { value }); }
  const [sign, value] = typedNumber(target.value);
  const flag = entryFlag(target.dataset.resultTest, value, { material: target.dataset.material, low: Number(target.dataset.refLow), high: Number(target.dataset.refHigh), exchange: Number(target.dataset.exchange), needsGestation: target.dataset.refHigh === 'null' }, sign);
  const output = target.parentElement.querySelector('[data-result-flag]');
  if (output) { output.textContent = flag; output.classList.toggle('critical', flag.startsWith(t('Critical'))); }
}
function pathologyCodes(ctx, row) {
  const { h } = ctx;
  const choices = new Map((ctx.admin?.config?.snomed || []).map(item => [item.conceptId, item.label]));
  const selected = row?.snomedCodes || [];
  for (const code of selected) if (!choices.has(code)) choices.set(code, '');
  if (!choices.size) return '';
  const options = [...choices].map(([code, label]) => `<option value="${h(code)}" ${selected.includes(code) ? 'selected' : ''}>${h(code)}${label ? ' · ' + r(ctx, label) : ''}</option>`);
  return `<label class="field">SNOMED CT<select data-searchable id="result-snomed" aria-label="SNOMED CT" multiple>${options.join('')}</select></label>`;
}

const analyteDisposition = (id, row) => {
  const selected = row?.pending?.includes(id) ? 'pending' : row?.notDone?.includes(id) ? 'notDone' : '';
  return `<select data-result-disposition="${id}" aria-label="${h(t('If {name} has no value', { name: recordText(tests[id].shortLabel) }))}"><option value="">${h(t('Omit if blank'))}</option><option value="pending" ${selected === 'pending' ? 'selected' : ''}>${h(t('Pending analysis'))}</option><option value="notDone" ${selected === 'notDone' ? 'selected' : ''}>${h(t('Not done'))}</option></select>`;
};

function numericDisposition(row, h) {
  if (!row.values) return '';
  const omitted = row.orderId && !row.pointOfCare
    ? Object.keys(row.references || {}).filter(id => row.values[id] === undefined && !row.pending?.includes(id) && !row.notDone?.includes(id) && !row.cancelledAnalyses?.ids.includes(id)) : [];
  return [['Pending analyses', row.pending], ['Not done', row.notDone], ['Omitted analytes', omitted], ['Cancelled analyses', row.cancelledAnalyses?.ids, row.cancelledAnalyses?.reason]].map(([label, ids, reason]) => ids?.length
    ? `<p class="small ${label === 'Pending analyses' ? '' : 'muted'}"><strong>${h(t(label))}</strong> · ${ids.map(id => h(recordText(tests[id]?.shortLabel || id))).join(', ')}${reason ? ` · ${h(t(reason))}` : ''}</p>` : '').join('');
}

// The last released value of the analyte for this patient, so the laboratory sees the change while entering.
export function previousText(ctx, item, id) {
  const previous = ctx.labResults.filter(row => row.patientId === item.patientId && row.id !== item.id && releasedStatuses.includes(row.status) && typeof row.values?.[id] === 'number')
    .reduce((latest, row) => !latest || Date.parse(row.time) > Date.parse(latest.time) ? row : latest, null);
  return previous ? ` · ${ctx.h(t('Previous {value}, {time}', { value: (previous.censored?.[id] || '') + resultNumber(previous.values[id], previous.decimals?.[id], ctx.num), time: ctx.stamp(previous.time) }))}` : '';
}
export function resultEntry(item, ctx) {
  const { h, num } = ctx;
  const row = ctx.labResults.find(result => result.id === item.id && result.patientId === item.patientId);
  const released = releasedStatuses.includes(row?.status);
  if (item.results.length || (!released && ['Released', 'Cancelled'].includes(item.status))) return '';
  // Before receipt the entry is hidden until the work item's status is set to received; one Save then records both (app.js showStaffItem).
  const early = !row && !['Specimen received', 'In progress'].includes(item.status);
  const testIds = workItemTestIds(item, ctx), groupScreen = testIds.some(isGroupScreen), micro = testIds.some(microTest), qualitative = testIds.some(id => tests[id].qualitative), report = !qualitative && !micro && !groupScreen && testIds.some(isReportTest);
  const choice = (id, label, list, selected) => `<label class="field">${h(t(label))}<span class="select-wrap"><select id="${id}" aria-label="${h(t(label))}"><option value="">–</option>${list.map(value => `<option value="${h(value)}" ${value === selected ? 'selected' : ''}>${h(t(value))}</option>`).join('')}</select></span></label>`;
  const fields = tests[testIds[0]]?.elhr
    ? `<label class="field">${r(ctx, tests[testIds[0]].label)}<small>${h(t('Enter the result with units and reference interval if applicable.'))}</small><textarea id="result-elhr" rows="4" maxlength="2000">${h(row?.qualitative?.[testIds[0]] || '')}</textarea></label>`
    : qualitative ? `<div class="field-grid">${testIds.map(id => choice('result-antibody-' + id, tests[id].label, antibodyResults, row?.qualitative?.[id])).join('')}</div>`
    : groupScreen ? `<div class="field-grid">${choice('result-blood-group', 'Blood group', bloodGroups, row?.groupScreen?.bloodGroup)}${choice('result-antibody-screen', screenLabel[screenKey(testIds)], antibodyScreens, row?.groupScreen?.[screenKey(testIds)])}</div>`
    : micro ? microEntry(ctx, row?.micro, item.specimen, dedicatedAssay(testIds, row?.micro)) : report
    ? pathologyFields.map(([id, label]) => `<label class="field">${h(t(label))}<textarea data-rich-text data-result-report="${id}" rows="3" maxlength="4000">${h(row?.report?.[id] || '')}</textarea></label>`).join('') + pathologyCodes(ctx, row)
    : `${analyserField(ctx, testIds, row)}<div class="result-entry">${testIds.map(id => { const test = tests[id], value = row?.values?.[id], ref = entryReference(ctx, item, row?.analyserId || defaultAnalyser(testIds), id), refs = Object.fromEntries(analysers.map(analyser => { const other = entryReference(ctx, item, analyser.id, id); return [analyser.id, [other.low, other.high, labRangeText(other, num)]]; })); return `<div class="field"><label class="field">${r(ctx, test.shortLabel)}<small class="muted">${h(test.unit)}${test.unit ? ' · ' : ''}<span data-result-range>${h(labRangeText(ref, num))}</span>${id === 'hct' ? ` · ${h(t('0.28 L/L is saved as 28 %'))}` : ''}${previousText(ctx, item, id)}</small><input data-result-test="${id}"${id === 'egfr' ? ` data-egfr-patient="${h(JSON.stringify((({ dob, age, sex }) => ({ dob, age, sex }))((ctx.records || []).find(record => record.patient.id === item.patientId)?.patient || {})))}"` : ''} data-material="${h(ref.material || '')}" data-ref-low="${ref.low}"${ref.exchange ? ` data-exchange="${ref.exchange}"` : ''} data-ref-high="${ref.high}" data-refs="${h(JSON.stringify(refs))}" inputmode="decimal" autocomplete="off" value="${value === undefined ? '' : h((row.censored?.[id] || '') + resultNumber(value, row.decimals?.[id], num))}" aria-label="${h(recordText(test.label))}"/><small class="result-flag" data-result-flag="${id}" aria-live="polite">${h(entryFlag(id, value, ref, row?.censored?.[id]))}</small></label>${testIds.length > 1 ? analyteDisposition(id, row) : ''}</div>`; }).join('')}</div>${testIds.includes('egfr') ? `<p class="small muted">${h(t('eGFR is calculated from creatinine when left blank.'))}</p>` : ''}`;
  const actions = row?.pending?.length
    ? `<label class="field">${h(t('Amendment reason (required to change a released value)'))}<input id="result-reason" maxlength="200"/></label><button class="primary-button" data-lab-result="amend">${h(t('Release updated results'))}</button>`
    : released
    ? `<label class="field">${h(t(row.micro?.preliminary ? 'Amendment reason (optional for the final report)' : 'Amendment reason'))}<input id="result-reason" maxlength="200"/></label><div class="row wrap"><button class="${row.micro?.preliminary ? 'primary' : 'secondary'}-button" data-lab-result="amend">${icon('edit')}${h(t(row.micro?.preliminary ? 'Release final report' : 'Amend result'))}</button></div>`
    : `<div class="row wrap"><button class="secondary-button" data-lab-result="save">${h(t('Save results'))}</button><button class="primary-button" data-lab-result="release">${h(t(report ? 'Sign and release' : 'Release results'))}</button></div>`;
  // SIM13 0L3: a blocked save or release says why right under its buttons.
  const notice = errorBox('lab-result-error');
  const entry = `<section class="stack"${early ? ' hidden' : ''}><div class="eyebrow">${report ? h(t('Pathology report')) : micro ? (testIds.length === 1 ? r(ctx, tests[testIds[0]].label) : h(t('Culture and susceptibility'))) : h(t('Results'))}${row && !released ? ` · ${r(ctx, row.status)}` : ''}</div>${released ? resultDetail(row, ctx, { acknowledge: false }) : row ? criticalNotification(ctx, row) : ''}${fields}${actions}${notice}</section>`;
  return early ? `<div data-lab-early><p class="small muted">${h(t('Results can be entered once the specimen is received.'))}</p>${entry}</div>` : entry;
}
// Whether the result entry in `box` holds anything typed or chosen (the analyser and blank-analyte choices alone do not count).
export const entryChanged = box => [...box.querySelectorAll('input, textarea, select:not(#result-analyser):not([data-result-disposition])')]
  .some(field => field.tagName === 'SELECT' ? [...field.options].some(option => option.selected !== option.defaultSelected) : field.type === 'checkbox' ? field.checked !== field.defaultChecked : field.value !== field.defaultValue);

// Reads the entry form; unparsable numbers stay NaN so the shared check rejects them.
function readResult(dialog, testIds) {
  if (tests[testIds[0]]?.elhr) return { qualitative: { [testIds[0]]: dialog.querySelector('#result-elhr').value } };
  if (testIds.some(id => tests[id].qualitative)) {
    return { qualitative: Object.fromEntries(testIds.map(id => [id, dialog.querySelector('#result-antibody-' + id).value]).filter(([, value]) => value)) };
  }
  const number = text => /^[-+]?(\d+\.?\d*|\.\d+)$/.test(text.trim().replace(',', '.')) ? Number(text.trim().replace(',', '.')) : NaN;
  if (testIds.some(isGroupScreen)) return { groupScreen: Object.fromEntries([['bloodGroup', '#result-blood-group'], [screenKey(testIds), '#result-antibody-screen']].map(([key, selector]) => [key, dialog.querySelector(selector).value]).filter(([, value]) => value)) };
  if (testIds.some(microTest)) {
    const found = [0, 1].map(index => {
      const organismId = dialog.querySelector(`[data-micro-organism="${index}"]`)?.value;
      if (!organismId) return null;
      const typed = (selector, read) => Object.fromEntries([...dialog.querySelectorAll(`[${selector}^="${index}|"]`)].filter(field => field.value.trim()).map(field => [field.getAttribute(selector).split('|')[1], read(field.value)]));
      return { organismId, quantity: dialog.querySelector(`[data-micro-quantity="${index}"]`).value, mic: typed('data-micro-mic', number), sir: typed('data-micro-sir', value => value) };
    }).filter(Boolean);
    const growth = { true: true, false: false }[dialog.querySelector('#micro-growth')?.value] ?? null;
    const cdiff = Object.fromEntries([...dialog.querySelectorAll('[data-micro-cdiff]')].filter(field => field.value).map(field => [field.dataset.microCdiff, field.value]));
    return { micro: { material: dialog.querySelector('#micro-material')?.value ?? (testIds.length === 1 && testIds[0] === 'cdiff' ? 'Stool' : ''), growth, organisms: growth === false ? [] : found, comment: dialog.querySelector('#micro-comment').value, ...(dialog.querySelector('#micro-gram')?.value ? { gram: dialog.querySelector('#micro-gram').value } : {}), ...(dialog.querySelector('#micro-sets')?.value && growth ? { positiveSets: dialog.querySelector('#micro-sets').value } : {}), ...(dialog.querySelector('#micro-ttp')?.value.trim() ? { timeToPositivity: number(dialog.querySelector('#micro-ttp').value) } : {}), ...(Object.keys(cdiff).length ? { cdiff } : {}) } };
  }
  if (testIds.some(isReportTest)) return { report: Object.fromEntries([...dialog.querySelectorAll('[data-result-report]')].map(field => [field.dataset.resultReport, field.value])), snomedCodes: [...(dialog.querySelector('#result-snomed')?.selectedOptions || [])].map(option => option.value) };
  const values = {}, notDone = [], pending = [], censored = {}, decimals = {};
  for (const field of dialog.querySelectorAll('[data-result-test]')) {
    const id = field.dataset.resultTest, [sign, value] = typedNumber(field.value);
    if (field.value.trim()) { values[id] = value; if (sign) censored[id] = sign; if (typedDecimals(field.value) && Number.isFinite(value)) decimals[id] = typedDecimals(field.value); }
    else {
      const disposition = dialog.querySelector(`[data-result-disposition="${id}"]`)?.value;
      if (disposition === 'pending') pending.push(id);
      if (disposition === 'notDone') notDone.push(id);
    }
  }
  return { values, ...(notDone.length ? { notDone } : {}), ...(pending.length ? { pending } : {}), ...(Object.keys(censored).length ? { censored } : {}), ...(Object.keys(decimals).length ? { decimals } : {}) };
}

// Red banner on the chart for each released critical result not yet acknowledged.
export function criticalBanner(ctx) {
  return allSources(ctx).filter(source => source.patientId === ctx.patientId && !isAcknowledged(source, ctx.acknowledgements) && source.critical).map(({ sourceType, row }) => `<div class="feedback error critical-banner" role="alert"><span><strong>${ctx.h(t('Critical result'))}</strong> · ${r(ctx, row.label)} · ${sourceType === 'lab' ? [...criticalValues(row).map(([id, value]) => `${r(ctx, tests[id].shortLabel)} ${valueText(ctx, id, value, false, row)}`), ...(row.aki ? [akiText(ctx, row.aki)] : []), ...(row.critical ? [ctx.h(t('Positive blood culture'))] : [])].join(', ') : ctx.h(t('Critical finding'))} · ${ctx.h(t('Not yet acknowledged'))}${resultOwner(row, ctx) ? ` · ${ctx.h(t('Responsible: {name}', { name: resultOwner(row, ctx) }))}` : ''}</span>${acknowledgeButton(ctx, sourceType, row) || `<button class="secondary-button" data-acknowledge="${sourceType}|${ctx.h(row.id)}">${ctx.h(t('Open result'))}</button>`}</div>`).join('');
}

// Tasks: released results of the user's care-team patients awaiting acknowledgement.
// DE2/DD3: also shown in the chart's results view for one patient; results without a critical flag can be acknowledged together.
export function acknowledgementTasks(ctx, patientId = null) {
  const { h, stamp } = ctx;
  const sources = allSources(ctx).filter(source => (!patientId || source.patientId === patientId) && !isAcknowledged(source, ctx.acknowledgements) && mayAcknowledge(ctx.currentUser, source.patientId, ctx, source.row));
  if (!sources.length) return '';
  const routine = sources.filter(source => !source.critical && !source.row.aki && !source.row.critical);
  const bulk = routine.length > 1 ? `<button class="secondary-button" data-acknowledge-all="${h(routine.map(source => `${source.sourceType}|${source.sourceId}|${source.version}`).join(' '))}">${h(t('Acknowledge {count} non-critical results', { count: routine.length }))}</button>` : '';
  return `<section class="panel"><div class="panel-header"><h2>${h(t('Results to acknowledge'))}</h2>${bulk}</div><div class="work-task-list">${sources.map(({ sourceType, row, critical }) => {
    const patient = ctx.records.find(record => record.patient.id === row.patientId)?.patient;
    // A result can be both critical and an AKI warning; show both.
    const flags = sourceType === 'lab' ? [(criticalValues(row).length || row.critical) && 'Critical', row.aki && 'Acute kidney injury'] : [critical && 'Critical'];
    // SIM14 1L1: an abnormal, non-critical result stands out from normal ones in the doctor's list too.
    const badges = `${flags.filter(Boolean).map(flag => ` <span class="badge news-high">${h(t(flag))}</span>`).join('')}${sourceType === 'lab' && !critical && notifiable(row) ? ` <span class="badge amber">${h(t('Abnormal'))}</span>` : ''}${row.status === 'Amended' ? ` <span class="badge amber">${h(t('Amended'))}</span>` : ''}`;
    return `<article class="work-task"><div><strong>${row.custom ? h(row.custom.name) : r(ctx, row.label)}</strong>${badges}${escalationDue(row) ? ` <span class="badge news-high">${h(t('Escalated to {name}', { name: row.escalation.userName }))}</span>` : ''}<p><button class="source-link" data-patient="${h(row.patientId)}">${h(patient?.name)}</button> · ${h(t('Released by {name}', { name: row.releasedBy }))} · ${stamp(row.releasedAt)}</p></div><div class="work-task-actions">${acknowledgeButton(ctx, sourceType, row)}</div></article>`;
  }).join('')}</div></section>`;
}

// A manual external report has no local order. Bind it to the explicitly selected patient.
export const canEnterExternalResult = (role, user) => role === 'laboratory' && allows(user, 'enterExternalResult');
export const externalResultButton = ctx => canEnterExternalResult(ctx.role, ctx.currentUser) ? addButton('Enter external result', 'data-lab-external=""') : '';
const externalNumericTest = id => Object.hasOwn(tests, id) && !tests[id].report && !tests[id].poc && !tests[id].qualitative && !isGroupScreen(id) && !microTest(id);
const externalPanels = () => panels.filter(panel => panel.testIds.every(externalNumericTest));
const externalTests = kind => kind === 'culture' ? ['culture'] : externalPanels().find(panel => panel.id === kind)?.testIds || [];
const customFields = [
  ['name', 'Test name', 120], ['value', 'Result', 500],
  ['unit', 'Unit (optional)', 40], ['reference', 'Reference interval (optional)', 120],
];
const validPlainText = (value, limit) => typeof value === 'string' && value.length <= limit && !/[\u0000-\u001f\u007f]/.test(value);

export function draftExternalResult({ lab, time, values, micro, custom, censored, decimals }, now = getDemoNow()) {
  if (!validPlainText(lab, 120) || !lab.trim()) throw new Error('Enter the laboratory name.');
  const at = typeof time === 'string' ? Date.parse(time) : NaN;
  if (!Number.isFinite(at) || at > Date.parse(now) + 60000 || at < Date.parse(now) - 365 * 86400000) throw new Error('Enter the sample time: not in the future and within the last year.');
  if ([values, micro, custom].filter(item => item !== undefined).length !== 1) throw new Error('Choose one result type.');
  const source = { external: { lab: lab.trim() }, time: new Date(at).toISOString(), label: micro !== undefined ? 'External culture' : 'External laboratory results' };
  if (custom !== undefined) {
    // Preserve the reporting laboratory's notation. Unmapped values have no local limits or trend.
    if (!custom || typeof custom !== 'object' || Array.isArray(custom)
      || Object.keys(custom).some(key => !customFields.some(([id]) => id === key))
      || customFields.some(([id, , limit]) => custom[id] !== undefined && !validPlainText(custom[id], limit))) throw new Error('Check the external result fields.');
    if (!custom.name?.trim() || !custom.value?.trim()) throw new Error('Enter a test name and result.');
    return { ...source, custom };
  }
  if (micro !== undefined) return { ...source, ...draftResult(['culture'], { micro }, true) };
  const ids = values && typeof values === 'object' && !Array.isArray(values) ? Object.keys(values) : [];
  if (!ids.length) throw new Error('Enter at least one result.');
  if (!ids.every(externalNumericTest)) throw new Error('Enter results only for tests of the catalogue.');
  return { ...source, ...draftResult(ids, { values, censored, decimals }, true) };
}

function externalEntry(ctx, target) {
  if (!canEnterExternalResult(ctx.role, ctx.currentUser)) return;
  const { h, dialog } = ctx;
  const eligible = ctx.records.filter(record => !record.restricted && !record.patient.mergedInto);
  if (target.dataset.labExternal !== undefined) {
    const options = [...externalPanels().map(panel => [panel.id, r(ctx, panel.label)]), ['culture', h(t('Culture and susceptibility'))], ['custom', h(t('Other test (outside the catalogue)'))]];
    ctx.openDialog('Enter external result', patientPicker('lab-external-patient', 'Patient', eligible, '') +
      field('Results', select('lab-external-kind', 'Results', options, options[0][0])) + errorBox('lab-external-error'),
      `${cancel()}<button class="primary-button" data-lab-external-next="">${h(t('Continue'))}</button>`);
    return;
  }
  const value = id => dialog.querySelector('#lab-external-' + id).value;
  const patientId = target.dataset.externalPatient || value('patient');
  const patient = eligible.find(record => record.patient.id === patientId)?.patient;
  if (!patient) throw new Error('Choose patient');
  const kind = target.dataset.labExternalSave || value('kind'), testIds = externalTests(kind);
  if (target.dataset.labExternalNext !== undefined) {
    const fields = kind === 'culture' ? microEntry(ctx, null, '')
      : kind === 'custom' ? `<div class="field-grid">${customFields.map(([id, label, limit]) => field(label, `<input id="lab-external-${id}" maxlength="${limit}" autocomplete="off" ${['name', 'value'].includes(id) ? 'required' : ''}/>`)).join('')}</div>`
      : `<div class="result-entry">${testIds.map(id => `<label class="field">${r(ctx, tests[id].shortLabel)}<small class="muted">${h(tests[id].unit)}</small><input data-result-test="${id}" inputmode="decimal" autocomplete="off" aria-label="${h(recordText(tests[id].label))}"/></label>`).join('')}</div>`;
    ctx.openDialog('Enter external result', `${ctx.patientIdentity(patient)}<div class="field-grid">${field('Laboratory (e.g. the referring hospital)', '<input id="lab-external-lab" maxlength="120" autocomplete="off" required/>')}${ctx.timeField('lab-external-time', 'Sample time', '')}</div>${fields}${errorBox('lab-external-error')}`,
      `${cancel()}<button class="primary-button" data-lab-external-save="${h(kind)}" data-external-patient="${h(patientId)}">${h(t('Save'))}</button>`);
    return;
  }
  const time = ctx.readInputTime('#lab-external-time');
  if (!time) throw new Error('Enter the sample time.');
  const input = kind === 'custom' ? { custom: Object.fromEntries(customFields.map(([id]) => [id, value(id)])) } : readResult(dialog, testIds);
  const body = { patientId, lab: value('lab'), time, ...input };
  draftExternalResult(body);
  ctx.saveChange('lab-results/external', body, 'External result saved.', { errorId: 'lab-external-error' });
}

// SIM13 1L1: unsaved result entry (values, Mark empty analytes as not done) survives the phone notification dialog and the reload after it.
let keptEntry = [];
const entryFields = dialog => [...dialog.querySelectorAll('[data-result-test], [data-result-disposition], #result-analyser, #result-reason')];
const entryKey = field => field.dataset.resultTest || (field.dataset.resultDisposition ? `disposition:${field.dataset.resultDisposition}` : field.id);
const restoreEntry = dialog => { for (const field of entryFields(dialog)) { const kept = keptEntry.find(([key]) => key === entryKey(field)); if (kept) { field.value = kept[1]; labResultInput(field); } } keptEntry = []; };

// Clicks on result entry and acknowledgement controls; returns true when handled.
export function handleLabClick(target, ctx) {
  const { h, dialog } = ctx;
  if (target.dataset.labExternal !== undefined || target.dataset.labExternalNext !== undefined || target.dataset.labExternalSave) {
    try { externalEntry(ctx, target); } catch (error) { showError(error, 'lab-external-error'); }
    return true;
  }
  if (target.dataset.pathologySlides) {
    const row = ctx.labResults.find(result => result.id === target.dataset.pathologySlides);
    if (row) ctx.openDialog('Pathology slides (demo)', `${ctx.patientIdentity(ctx.records.find(record => record.patient.id === row.patientId)?.patient)}<p>${h(t('Demonstration slide viewer; no scanned slides are stored.'))}</p><p>${h(row.label)} · ${h(row.id)}</p><p>${h(t('Stains'))}: ${h((row.stains || []).join(', '))}</p><div class="imaging-viewer"><svg viewBox="0 0 240 120" role="img" aria-label="${h(t('Slide placeholder'))}"><rect width="240" height="120" fill="#f5d6e5"/><ellipse cx="120" cy="60" rx="80" ry="40" fill="#ab72a9"/></svg></div>`);
    return true;
  }
  if (target.dataset.labCall) {
    const row = ctx.labResults.find(result => result.id === target.dataset.labCall);
    if (!row) return true;
    keptEntry = entryFields(dialog).map(field => [entryKey(field), field.value]);
    ctx.openDialog('Record phone notification', `${ctx.patientIdentity(ctx.records.find(record => record.patient.id === row.patientId)?.patient)}<p>${h(recordText(row.label))}</p><label class="field">${h(t('Recipient'))}<input id="lab-call-recipient" maxlength="120" required/></label>${ctx.timeField('lab-call-at', 'Time', null)}<label class="check-row"><input id="lab-call-readback" type="checkbox"/>${h(t('Read-back confirmed'))}</label>${errorBox('lab-call-error')}`, `${cancel()}<button class="primary-button" data-lab-call-save="${h(row.id)}">${h(t('Save'))}</button>`);
    return true;
  }
  if (target.dataset.labCallSave) {
    try { ctx.saveChange(`lab-results/${encodeURIComponent(target.dataset.labCallSave)}/phone`, { recipient: dialog.querySelector('#lab-call-recipient').value, at: ctx.readInputTime('#lab-call-at') || getDemoNow(), readBack: dialog.querySelector('#lab-call-readback').checked }, 'Phone notification saved.', { errorId: 'lab-call-error', ...(ctx.item && ctx.showStaffItem ? { afterSave: () => { ctx.showStaffItem(ctx.item.id, ctx.item.patientId); restoreEntry(dialog); } } : {}) }); }
    catch (error) { showError(error, 'lab-call-error'); }
    return true;
  }
  if (target.dataset.labResult && ctx.item) {
    const item = ctx.item, action = target.dataset.labResult, testIds = workItemTestIds(item, ctx);
    const row = ctx.labResults.find(result => result.id === item.id && result.patientId === item.patientId), early = !row && !['Specimen received', 'In progress'].includes(item.status);
    // A first release with blank analytes asks once whether to omit them, so a half-entered panel does not look complete.
    const blank = action === 'release' ? [...dialog.querySelectorAll('[data-result-test]')].filter(field => !field.value.trim() && field.dataset.resultTest !== 'egfr' && !dialog.querySelector(`[data-result-disposition="${field.dataset.resultTest}"]`)?.value) : [];
    if (blank.length && !target.dataset.omitConfirmed) {
      target.dataset.omitConfirmed = 'true';
      const notice = dialog.querySelector('#lab-result-error');
      notice.textContent = t('{count} analytes are blank and will be omitted. Mark them Pending analysis or Not done, or release again to omit them.', { count: blank.length });
      notice.hidden = false;
      blank[0].focus();
      return true;
    }
    try {
      const input = readResult(dialog, testIds), analyserId = dialog.querySelector('#result-analyser')?.value;
      // 3f: "Release final report" finalises the preliminary culture as shown; it needs no other change.
      if (action === 'amend' && row?.micro?.preliminary && input.micro) input.micro.final = true;
      // A culture is checked here but sent as entered (mic, sir): its checked form is the stored shape (susceptibility), which the API does not accept.
      const checked = draftResult(testIds, input, action !== 'save', (ctx.records || []).find(record => record.patient.id === item.patientId)?.patient, row?.micro);
      const body = { patientId: item.patientId, expectedVersion: row?.version || 0, ...(input.micro ? input : checked), ...(analyserId ? { analyserId } : {}) };
      if (action === 'amend') body.reason = dialog.querySelector('#result-reason').value;
      // SIM13 0L1: the actual time typed in the work item is the analysis time when results start processing.
      else if (item.status === 'Specimen received') { const at = ctx.readInputTime?.('#staff-at', { useServerNow: true }), lateReason = dialog.querySelector('#staff-late-reason')?.value.trim(); Object.assign(body, at ? { at } : {}, at && lateReason ? { lateReason } : {}); }
      // SIM12 0L4/4L4: the work item stays open after every step, showing the saved or released result; a preliminary culture's final report says so.
      // SIM14 1L3/1L4: the reopened work item says what was saved under its buttons, including that saving started the analysis.
      const message = checked.pending?.length && action !== 'save' ? 'Partial results released. Pending analyses remain open.' : action === 'amend' && row?.pending?.length ? 'Final report released.' : action === 'amend' && row?.micro?.preliminary ? 'Final report released.' : action === 'release' && checked.micro?.preliminary ? 'Preliminary report released. Release the final report once the organism is identified.' : action === 'release' && callRequired({ ...row, ...checked }) ? 'Results released. Notify the responsible doctor by phone or message.' : action === 'save' && (early || item.status === 'Specimen received') ? 'Results saved. The analysis is now in progress.' : { save: 'Results saved.', release: 'Results released.', amend: 'Result amended.' }[action];
      dialog.querySelector('[data-lab-saved]')?.remove();
      const submit = () => ctx.saveChange(`lab-results/${encodeURIComponent(item.id)}/${action}`, body, message, { errorId: 'lab-result-error', ...(ctx.showStaffItem ? { afterSave: () => { ctx.showStaffItem(item.id, item.patientId); dialog.querySelector('#lab-result-error')?.insertAdjacentHTML('beforebegin', `<p class="feedback" role="status" data-lab-saved>${h(t(message))}</p>`); if (action === 'release') dialog.querySelector('.lab-result-detail')?.scrollIntoView({ block: 'start' }); } } : {}) });
      // Results typed with the receipt: the work item's status is saved first, then the results (the server accepts them once received).
      if (early) ctx.saveStaffItem(submit); else submit();
    } catch (error) {
      // SIM14 4L8: a blocked step must not leave the previous step's success message standing.
      dialog.querySelector('[data-lab-saved]')?.remove(); ctx.dismissFeedback?.();
      const notice = dialog.querySelector('#lab-result-error'); notice.textContent = t(error.message); notice.hidden = false; notice.scrollIntoView?.({ block: 'center' });
    }
    return true;
  }
  if (target.dataset.labMessage) {
    const row = ctx.labResults.find(result => result.id === target.dataset.labMessage);
    if (!row) return true;
    keptEntry = entryFields(dialog).map(field => [field.dataset.resultTest || field.id, field.type === 'checkbox' ? field.checked : field.value]);
    const names = resultDoctors(row, ctx).map(id => staff.find(person => person.id === id)?.name).filter(Boolean);
    const values = Object.entries(phonedContent(row).values || {}).map(([id, value]) => `${recordText(tests[id].shortLabel)} ${row.censored?.[id] || ''}${resultNumber(value, row.decimals?.[id], ctx.num)}${tests[id].unit ? ' ' + tests[id].unit : ''} ${{ high: '↑', low: '↓' }[resultFlag(id, value, row)] || ''}`.trim());
    ctx.openDialog('Message the responsible doctor', `${ctx.patientIdentity(ctx.records.find(record => record.patient.id === row.patientId)?.patient)}<p>${h(recordText(row.label))}</p><p class="small">${h(t('Recipients'))}: ${h(names.join(', ') || '–')}</p><label class="field">${h(t('Message'))}<textarea id="lab-message-text" rows="4" maxlength="2000" required>${h(values.join(', '))}</textarea></label><label class="check-row"><input type="checkbox" id="lab-message-urgent"/>${h(t('Urgent: shown first in their My work overview'))}</label>${errorBox('lab-message-error')}`, `${cancel()}<button class="primary-button" data-lab-message-send="${h(row.id)}">${h(t('Send'))}</button>`);
    return true;
  }
  if (target.dataset.labMessageSend) {
    ctx.saveChange(`lab-results/${encodeURIComponent(target.dataset.labMessageSend)}/message`, { text: dialog.querySelector('#lab-message-text').value, urgent: dialog.querySelector('#lab-message-urgent').checked }, 'Message sent.', { errorId: 'lab-message-error', ...(ctx.item && ctx.showStaffItem ? { afterSave: () => { ctx.showStaffItem(ctx.item.id, ctx.item.patientId); restoreEntry(dialog); } } : {}) });
    return true;
  }
  if (target.dataset.acknowledge) {
    const [type, id] = target.dataset.acknowledge.split('|'), source = allSources(ctx).find(item => item.sourceType === type && item.sourceId === id);
    if (!source) return true;
    const { row } = source, patient = ctx.records.find(record => record.patient.id === row.patientId)?.patient;
    // The banner opens the result for everyone; only those who may acknowledge it get the action.
    const allowed = (mayAcknowledge(ctx.currentUser, row.patientId, ctx, row) || mayAcknowledgeOnBehalf(ctx.currentUser, row.patientId, row)) && !isAcknowledged(source, ctx.acknowledgements);
    ctx.openDialog(allowed ? 'Acknowledge result' : 'Critical result', `${ctx.patientIdentity(patient)}<p class="small">${r(ctx, row.label)}</p>${type === 'lab' ? resultDetail(row, ctx, { acknowledge: false }) : source.detail()}${allowed ? `<label class="field">${h(t('Comment (optional)'))}<textarea data-rich-text id="acknowledge-comment" rows="2" maxlength="500"></textarea></label>` : `<p class="small muted">${h(t(isAcknowledged(source, ctx.acknowledgements) ? 'This result has already been acknowledged.' : 'Doctors and residents of the care team, the ordering or responsible clinician and the doctors of the patient’s ward acknowledge this result.'))}</p>`}${errorBox('acknowledge-error')}`, `${allowed ? cancel() : ''}${allowed ? `<button class="primary-button" data-acknowledge-confirm="${h(target.dataset.acknowledge)}" data-acknowledge-version="${row.version}">${h(t('Acknowledge'))}</button>` : ''}`);
    return true;
  }
  if (target.dataset.acknowledgeAll) {
    const items = target.dataset.acknowledgeAll.split(' ').map(entry => { const [sourceType, sourceId, version] = entry.split('|'); return { sourceType, sourceId, expectedVersion: Number(version) }; });
    ctx.saveChange('acknowledgements', { items }, t('{count} results acknowledged.', { count: items.length }));
    return true;
  }
  if (target.dataset.acknowledgeConfirm) {
    const [sourceType, sourceId] = target.dataset.acknowledgeConfirm.split('|'), comment = dialog.querySelector('#acknowledge-comment').value.trim();
    ctx.saveChange('acknowledgements', { sourceType, sourceId, expectedVersion: Number(target.dataset.acknowledgeVersion), ...(comment ? { comment } : {}) }, 'Result acknowledged.', { errorId: 'acknowledge-error', keepDialog: true, afterSave: response => {
      // SIM17 ACK-BACK: back to the card it was opened from (the discharge review keeps its typed text), without the done line.
      ctx.back();
      const done = dialog.querySelector(`[data-acknowledge="${CSS.escape(target.dataset.acknowledgeConfirm)}"]`);
      const detail = done?.closest('.lab-result-detail');
      const row = ctx.labResults.find(item => item.id === sourceId);
      if (sourceType === 'lab' && detail && row && response.acknowledgements) {
        detail.outerHTML = resultDetail(row, { ...ctx, acknowledgements: response.acknowledgements });
      } else {
        (done?.closest('.reversal-preview li') || done)?.remove();
      }
    } });
    return true;
  }
  return false;
}

// Result table cell mark: critical values and amended results.
export const labCellMark = (id, item) => ({ css: criticalFlag(id, item.value, item) ? ' critical' : '', label: `${item.material !== undefined ? ', ' + recordText(item.material || 'Unknown blood sample type') : ''}${criticalFlag(id, item.value, item) ? ', ' + t('Critical') : ''}${item.status === 'Amended' ? ', ' + t('Amended') : ''}`, html: `${item.status === 'Amended' ? `<i aria-hidden="true" title="${t('Amended')}">*</i>` : ''}${item.external ? ` <small title="${h(item.source)}">${t('External')}</small>` : ''}` });
