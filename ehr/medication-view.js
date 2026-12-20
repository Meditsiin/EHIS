// R7 browser views for the medication chart: the Medicines work area (report, pharmacy orders, formulary, chart settings),
// extra panels and dialogs on the patient's Medications tab, decision support in the prescription form, the package scan
// in the dose dialog, and the doctor's medication review tasks. installMedicationChart receives the app helpers once.
import { medicationFrequency } from './medication-frequency.js';
import { productBrowser, productToggle, productRow, installProductSearch } from './product-register.js';
import { barcodeSvg } from './barcode.js';
import { refreshSearchSelect } from './search-select.js';
import { staffPicker } from './staff-search.js';
import { secondCheckField, secondCheckValues, secondCheckConfirmed } from './second-check.js';
import { bloodBankWork } from './staff.js';
import { findIcd10 } from './icd10.js';
import { t, recordText, localeTag, getLanguage } from './i18n.js';
import { formulary, getDemoNow, tallinnDate, addDays, isCurrentMedication, sameMedicine, sameRoute, searchFormulary, hospitalStop, unrecordedDoses, homeListReview, repeatDue, intervalHours, doseSchedule, prnIntervalHours, prnLimits, timedDose, earlyDoseHours, lastDoseAt, diluents } from './model.js';
import { canPrescribe, canAdminister, canRecordHomeMedication, isAdmin, headsDepartment, staff, defaultNurse } from './care-teams.js';
import { departments, wardById, locatedIn } from './wards.js';
import { outOfStock } from './teamwork.js';
import { encounterRows, activeEncounter, encounterLabels } from './adt.js';
import {
  doseEndLabel, checkChartSettings, firstDoseNowByDefault, roundFrequencies, roundTimes, firstDoseMovesTime, prescriptionCoverage, prescriptionDiscount, breastfeeding, register, registerSource, productStrengthForm, adverseReactionLink, drugInfo, administrationInstructions, chartGroups, groupOf, chartOrder, chartSettingsFor, chartViews, decisionSupport, requiresWarningOverride,
  renalFunction, enoxaparinPreset, prescriptionDefaults, coAmoxiclavAlert, verbalModes, checkScan, doseWristband, bedsideChecks, scannedGtin, medicationReport, homeCategories, otherRoutes, fhirMedicationBundle, reactionSeverities, reactionActions,
  bloodProducts, bloodAttributes, bloodUrgencies, unitGroups, reactionTypes, transfusionVitals, compatible, bedsideMismatches, defaultMtpRatio, checkMtpRatio, currentAlerts, anticholinergicBurden, groupScreenWarning,
  injectionSites, injectedRoute, painScored, bloodOrderStale, staleBloodHours, interventionTypes, interventionDecisions, drugLevels, latestValues, nurseProtocols, renallyDosed, renalStaleHours, advanceApproval, isInfectionSpecialist,
} from './medication-chart.js';
import { emptyListText, perKgDose, homeSources, doseTimes, titrationProtocols, homeDetailKeys, homeStartText, homePending, tests, doseReasonCodes, holdMeasures, correctionDose, plannedDoses, isInfusion, infusionOverdue, homeCourseEnded, findAllergy, missedDose, oxygenText } from './model.js';
import { realAllergies } from './patient-case.js';
import { vaccinationList } from './interop-view.js';
import { nilByMouth as isNilByMouth } from './nursing.js';
import { addButton, viewTabs, pageHeading, inputValue, h, r, field, scanField, select, searchableSelect, footer, errorBox, showError, icon, value, decimal, decimalInput, cancel, badge, actionMenu, resultNumber } from './views.js';

let app = null;
// Match only schedules offered for this product and route. An interval is
// distinct from three daytime doses, even when both total three per day.
const frequencyKeys = {
  // SIM14 1O13: the first key is the hint shown beside the frequency: "1x" a day, or the interval "q12h".
  'Once daily': '1x x1', 'Every other day': 'q48h 48h', 'Twice daily': '2x x2 bid', 'Three times daily': '3x x3 tid',
  'Every 12 hours': 'q12h 12h 2x x2', 'Every 8 hours': 'q8h 8h 3x x3', 'Every 6 hours': 'q6h 6h 4x x4',
  'Every 4 hours': 'q4h 4h', 'Every 3 hours': 'q3h 3h', 'Every 2 hours': 'q2h 2h',
  'At night': 'ö ööseks',
  'Every 36 hours': 'q36h 36h', 'Every 48 hours': 'q48h 48h',
  'Every 4 hours as needed': 'prn v', 'Every 6 hours as needed': 'prn v', 'Every 8 hours as needed': 'prn v',
};
const dailyPresets = [
  ['h hommikul', 'Once daily in the morning', '08:00'],
  ['õ õhtul', 'Once daily in the evening', '20:00'],
  ['ö ööseks', 'Once daily at night', '22:00'],
];
const searchKeys = [...new Set([...Object.values(frequencyKeys), ...dailyPresets.map(([keys]) => keys)])].join(' ');
export function frequencySelect(id, frequencies, selected, withTimes = false) {
  const rows = frequencies.map(frequency => {
    let keys = frequencyKeys[frequency] || '';
    if (frequency === 'Three times daily' && frequencies.includes('Every 8 hours')) keys = 'tid';
    if (frequency === 'Every 12 hours' && frequencies.includes('Twice daily')) keys = 'q12h 12h';
    if (frequency === 'At night' && !frequencies.includes('Once daily')) keys += ' 1x x1';
    return `<option value="${h(frequency)}" data-keys="${keys}" data-hint="${keys.split(' ')[0]}" ${frequency === selected ? 'selected' : ''}>${r(frequency)}</option>`;
  });
  if (withTimes && frequencies.includes('Once daily')) {
    for (const [keys, label, time] of dailyPresets) {
      if (keys === frequencyKeys['At night'] && frequencies.includes('At night')) continue;
      rows.push(`<option value="Once daily" data-time="${time}" data-keys="${keys}" data-hint="${keys[0].toUpperCase()} · ${time}" label="${h(t(label))}">${r('Once daily')}</option>`);
    }
  }
  return `<span class="select-wrap"><select id="${id}" data-searchable data-search-keys="${searchKeys}" aria-label="${h(t('Frequency'))}" required>${rows.join('')}</select></span>`;
}
// The editable interval can supersede the selected preset. Keep the visible combobox
// in sync too, leaving the other presets available at their original intervals.
export function syncPrnFrequency() {
  const select = app.dialog.querySelector('#rx-frequency');
  const input = app.dialog.querySelector('#rx-prn-interval');
  if (!select || !input) return;
  input.closest('#rx-prn-limits').hidden = !prnIntervalHours({ frequency: select.value });
  select.dataset.intervalPreset = select.value;
  const hours = decimal(input.value);
  for (const option of select.options) {
    const preset = prnIntervalHours({ frequency: option.value });
    if (!preset) continue;
    const label = option.selected && hours > 0 && hours !== preset
      ? medicationFrequency({ frequency: option.value, minimumIntervalHours: hours })
      : recordText(option.value);
    if (option.textContent === label) continue;
    option.textContent = label;
    if (option.selected) refreshSearchSelect(select);
  }
}
const user = () => app.state.currentUser;
const config = () => app.state.medication?.config || { formulary: {}, chart: {}, versions: { formulary: 0, chart: 0 } };
const view = () => (app.state.medicines ||= { tab: 'report', ward: 'all', from: addDays(tallinnDate(getDemoNow()), -2), to: tallinnDate(getDemoNow()), query: '', group: '', route: '' });
const departmentOf = person => departments.find(item => item.wards.some(ward => ward.id === person?.wardId))?.id || 'medicine';
export const chartSettings = () => chartSettingsFor(config(), departmentOf(user()));
// The department whose settings the page edits: an administrator's choice, otherwise the department the user heads or works in.
const settingsDepartment = (me = user()) => isAdmin(me) && departments.some(item => item.id === view().chartDepartment) ? view().chartDepartment : me?.headOf || departmentOf(me);
const people = () => app.state.demoUsers?.length ? app.state.demoUsers : staff;
// Dates (YYYY-MM-DD) are shown in the local format; text goes through the record translations.
const translatedParams = params => Object.fromEntries(Object.entries(params || {}).map(([key, entry]) => [key, typeof entry === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry) ? new Intl.DateTimeFormat(localeTag(), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(entry)) : typeof entry === 'string' ? t(recordText(entry)) : entry]));
function lactationText(info) {
  const advice = info?.breastfeeding;
  return advice ? `<span class="mc-alert-${advice.level === 'Avoid' ? 'major' : advice.level === 'Compatible' ? 'info' : 'moderate'}"><strong>${h(t(advice.level))}</strong> · ${h(t(advice.note))}</span>` : '';
}
function lactationNote(info) {
  return info?.breastfeeding ? `<div class="small">${h(t('Breastfeeding (demo, healthy term infants)'))} · ${lactationText(info)}</div>` : '';
}
const alertText = alert => t(alert.text, translatedParams(alert.params));
// Each alert names its kind and severity, so an interaction and a pregnancy warning read differently.
const alertKinds = { breastfeeding: 'Breastfeeding (demo, healthy term infants)', allergy: 'Allergy', interaction: 'Interaction', pregnancy: 'Pregnancy', duplicate: 'Duplicate ingredient', 'cross-allergy': 'Cross-allergy', reaction: 'Adverse reaction', renal: 'Renal function', 'renal-check': 'Renal function', 'home-dose': 'Home medication', anticholinergic: 'Anticholinergic burden', hepatic: 'Liver function', age: 'Age', weight: 'Body weight', stopped: 'Stopped earlier', approval: 'Restricted medicine', 'study-protocol': 'Clinical study', 'repeat-dose': 'Repeated dose', maintenance: 'Maintenance dose' };
export const alertLabel = alert => `${t(alertKinds[alert.kind] || 'Alert')} · ${t(alert.severity === 'major' ? 'Warning' : alert.severity === 'info' ? 'For information' : 'Caution')}`;
const printHeader = () => `<div class="print-only print-header"><strong>${h(t('Taara Regional Hospital'))}</strong><span>${h(t('Demonstration document with fictional data'))}</span></div>`;
const patientLine = record => `${h(record.patient.name)} · ${h(record.patient.personalCode)} · ${h(record.patient.id)}`;

// ---------------------------------------------------------------- patient Medications tab hooks
// Hospital prescriptions in the department's chart order; the group label precedes the first medicine of each group.
export const orderMedications = (items, medicationOf) => chartOrder(items, chartSettings(), medicationOf);
export function groupLabel(item, previous) {
  if (chartSettings().order === 'prn') { const prn = /as needed/i.test(item.frequency); return previous && /as needed/i.test(previous.frequency) === prn ? '' : `<div class="mc-group-label">${h(t(prn ? 'As needed' : 'Regular medicines'))}</div>`; }
  if (!chartSettings().group || (previous && groupOf(previous.drugId) === groupOf(item.drugId))) return '';
  return `<div class="mc-group-label mc-group-${groupOf(item.drugId)}">${h(t(chartGroups.find(([id]) => id === groupOf(item.drugId))[1]))}</div>`;
}
export function marGroupRow(medication, previous, columns) {
  if (chartSettings().order === 'prn') { const label = groupLabel(medication, previous); return label ? `<tr class="mc-group-row"><th scope="rowgroup" colspan="${columns}">${label}</th></tr>` : ''; }
  if (!chartSettings().group || (previous && groupOf(previous.drugId) === groupOf(medication.drugId))) return '';
  return `<tr class="mc-group-row mc-group-${groupOf(medication.drugId)}"><th scope="rowgroup" colspan="${columns}">${h(t(chartGroups.find(([id]) => id === groupOf(medication.drugId))[1]))}</th></tr>`;
}
export const groupClass = medication => ` class="mc-group-${groupOf(medication.drugId)}"`;
const verbalOrderReceipt = order => [
  order?.receivedAt ? h(t('Order received {time}', { time: app.stamp(order.receivedAt) })) : '',
  typeof order?.readBack === 'boolean' ? h(t(order.readBack ? 'Order read-back confirmed' : 'Order read-back not confirmed')) : '',
].filter(Boolean).join(' · ');

// Badges on a prescription row: order workflow, verbal order, own supply, planned end.
export function medicationFlags(item) {
  const flags = [
    // SIM12 4N1: a replaced or stopped order no longer waits for anything; the badge made readers think the old order was current.
    item.approval?.status === 'Pending' && isCurrentMedication(item) ? ['Pending approval', 'amber'] : item.approval?.status === 'Rejected' ? ['Not approved', 'neutral'] : null,
    item.supply && item.supply.status !== 'Pending approval' && isCurrentMedication(item) ? [item.supply.status === 'Supplied' ? 'Supplied by pharmacy' : item.supply.status === 'Compounding' ? 'Being compounded' : 'Ordered from pharmacy', item.supply.status === 'Supplied' ? 'teal' : 'amber'] : null,
    item.verbalOrder ? [item.verbalOrder.countersignedAt ? 'Verbal order countersigned' : 'Awaiting countersignature', item.verbalOrder.countersignedAt ? 'neutral' : 'amber'] : null,
    item.pharmacistVerified ? ['Pharmacist verified', 'teal'] : null,
    app.record().medicationReviews?.some(review => review.medicationId === item.id) ? ['Dose review required', 'amber'] : null,
    item.approval?.reviewAt && !item.antibioticReview && Date.parse(item.approval.reviewAt) <= Date.parse(getDemoNow()) ? ['Antibiotic review due', 'amber'] : null,
    item.ownSupply ? ['Own supply, kept by patient', 'neutral'] : null,
    // SIM12 5W1: an antimicrobial's planned end stands out, so a course does not stop unnoticed.
    item.end && isCurrentMedication(item) ? [lastDoseAt(item) ? t('Last dose {time}', { time: app.stamp(lastDoseAt(item)) }) : t('Ends {time}', { time: app.stamp(item.end) }), groupOf(item.drugId) === 'antimicrobial' ? 'amber' : 'neutral'] : null,
    // SIM13 4W14: the flag names what the warning is about; the order opens with its full text.
    // SIM17 ALLERGY-ROW: an allergy recorded after prescribing is checked now; the stored alerts predate it.
    isCurrentMedication(item) && item.drugId && !item.allergyOverride && findAllergy(item.drugId, app.record().patient) ? [`${t('Decision support alert')}: ${t('Allergy')}`, 'red'] : null,
    item.decisionSupport?.alerts.some(alert => alert.severity === 'major') ? [`${t('Decision support alert')}: ${[...new Set(item.decisionSupport.alerts.filter(alert => alert.severity === 'major').map(alert => t(alertKinds[alert.kind] || 'Alert')))].join(', ')}`, 'amber'] : null,
    ...(isCurrentMedication(item) ? drugLevels(app.record(), item).filter(result => result.level).map(result => [levelText(result), 'neutral']) : []),
    doseFlag(item),
    nilByMouthFlag(item),
  ].filter(Boolean);
  return flags.length ? `<span class="mc-flags">${flags.map(([text, css]) => badge(text, css)).join('')}</span>` : '';
}
// Whether doses happen: a one-time dose due, overdue or given; a single bag not started; regular doses past their time unrecorded.
export function doseFlag(item) {
  const record = app.record(), now = Date.parse(getDemoNow());
  if (item.infuseOverMinutes) {
    const paused = record.doseRecords?.find(dose => dose.medicationId === item.id && dose.interruptions?.at(-1)?.action === 'pause');
    if (paused) return [t('Dose paused at {time}', { time: app.stamp(paused.interruptions.at(-1).time) }), 'amber'];
  }
  if (item.frequency === 'Once' && item.status !== 'Entered in error') {
    const dose = plannedDoses(item, tallinnDate(item.start), 1)[0], given = dose && (record.doseRecords || []).find(entry => entry.id === dose.id && entry.action === 'given');
    if (given) return [t('Given {time}', { time: app.stamp(given.time) }), 'neutral'];
    if (!dose || !isCurrentMedication(item)) return null;
    // SIM14 1E3: an overdue first dose stands out. A day later the order expires (onceStatus) and is no longer current.
    const due = record.doseRecords?.find(entry => entry.id === dose.id && entry.action === 'rescheduled')?.time || dose.plannedAt;
    if (item.startCondition) return [t('Conditional dose') + ' · ' + app.stamp(due), 'amber'];
    // An hour on, a running bag was probably started by someone else and not documented.
    if (Date.parse(due) < now - 3600000) return [t('Start not documented ({time}): record it, also if a colleague gave it, or record it as not given', { time: app.stamp(due) }), 'red'];
    return Date.parse(due) < now ? [t('Overdue since {time}', { time: app.stamp(due) }), 'red'] : [t('Due {time}', { time: app.stamp(due) }), 'neutral'];
  }
  if (!isCurrentMedication(item)) return null;
  // SIM17 INF-START: any infusion past its start and never started is flagged, not only a single bag. A paused or as-needed one is not due.
  if (isInfusion(item)) return infusionOverdue(record, item, now) ? [t('Not started · due {time}', { time: app.stamp(item.start) }), 'red'] : null;
  const missed = unrecordedDoses({ ...record, medications: [item] }).length;
  return missed ? [missedDoseLabel(missed), 'amber', t('{count} not recorded', { count: missed })] : null;
}
// SIM16 2a/1a: an oral medicine while the patient is nil by mouth is flagged on its row, not only in the dose dialog.
const nilByMouthFlag = item => item.route === 'Oral' && isCurrentMedication(item) && isNilByMouth(app.record(), app.state.nursing?.entries) ? ['Nil by mouth', 'amber'] : null;
const missedDoseLabel = count => count === 1 ? t('1 dose not recorded') : t('{count} doses not recorded', { count });
// Plain-text details of a prescription beyond dose, frequency and times: weekdays, first dose, oxygen target, hold parameter and
// correction scale. Shown on the order row and in the dose dialog.
const weekdayName = day => new Intl.DateTimeFormat(localeTag(), { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 4 + day)));
const holdLabels = { systolic: ['Systolic blood pressure', 'mmHg'], heartRate: ['Heart rate', '/min'], glucose: ['Capillary blood glucose', 'mmol/L'] };
const holdText = hold => t('Hold if {measure} is below {limit}', { measure: t(holdLabels[hold.measure][0]).toLowerCase(), limit: `${app.num(hold.below)} ${holdLabels[hold.measure][1]}` });
const scaleText = scale => t('Correction scale: {scale}', { scale: scale.map(row => `≥ ${app.num(row.from)} mmol/L ${recordText(`${row.units} IU`)}`).join(', ') });
// SIM13 1N1/1N2: the administration row shows the correction scale with the dose for the latest glucose (the dose dialog asks for a
// new bedside value), and whether the dose needs a second checker, before the nurse opens the dose.
export function marNotes(medication) {
  // Only a recent value (6 hours) suggests a dose; an older one would mislead.
  const glucose = medication.correctionScale && latestValues(app.record(), medication).find(item => item.key === 'glucose' && Date.parse(getDemoNow()) - Date.parse(item.time) <= 6 * 3600000);
  const units = glucose && correctionDose(medication, glucose.value);
  // SIM13 4N19: an oxygen order shows the device, flow and saturation last recorded with the observations.
  const o2 = medication.drugId === 'oxygen' && (app.record().vitals || []).filter(set => set.status !== 'Entered in error' && (set.values?.oxygenDevice || typeof set.values?.spo2 === 'number')).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  const o2Text = o2 && [oxygenText(o2.values), typeof o2.values.spo2 === 'number' ? `SpO₂ ${app.num(o2.values.spo2)}%` : ''].filter(Boolean).join(' · ');
  const npo = nilByMouthFlag(medication);
  return `${conditionNote(medication)}${npo ? badge(...npo) : ''}${o2Text ? `<span class="small">${h(t('Latest {time}:', { time: app.stamp(o2.time) }))} ${h(o2Text)}</span>` : ''}${bedsideChecks(medication, config()).second ? badge('Second checker required', 'amber') : ''}${medication.correctionScale ? `<span class="small">${h(scaleText(medication.correctionScale))}${glucose ? ' · ' + h(t('Latest glucose {value} mmol/L ({time}): {units} IU', { value: app.num(glucose.value), time: app.stamp(glucose.time), units })) : ''}</span>` : ''}`;
}
export function prescriptionExtras(item) {
  return [
    item.weekdays ? item.weekdays.toSorted((a, b) => (a + 6) % 7 - (b + 6) % 7).map(weekdayName).join(', ') : null,
    item.firstDoseNow ? t('First dose at {time}', { time: app.stamp(item.start) }) : null,
    item.diluent ? t('in {volume} mL {diluent}', { volume: item.diluentMl, diluent: t(item.diluent) }) : null,
    item.spo2Target ? t('SpO₂ target {target}', { target: item.spo2Target }) : null,
    item.holdParameter ? holdText(item.holdParameter) : null,
    item.correctionScale ? scaleText(item.correctionScale) : null,
  ].filter(Boolean);
}
// A result beside the prescription it guides, e.g. "Vancomycin level 11.8 mg/L · 13 Dec 06:00 · last dose 12 Dec 22:00".
const levelText = result => `${recordText(tests[result.testId].label)} ${resultNumber(result.value, result.decimals, app.num)}${result.unit ? ' ' + result.unit : ''} · ${app.stamp(result.time)}${result.level ? ' · ' + (result.lastDoseBefore ? t('last dose before it {time}', { time: app.stamp(result.lastDoseBefore) }) : t('no dose recorded before it')) : ''}`;
export function homeFlags(item) {
  const flags = [
    item.ePrescription ? (item.ePrescription.dispensedAt ? [t('Dispensed {date}', { date: app.date(item.ePrescription.dispensedAt + 'T12:00:00Z', { year: 'numeric' }) }), 'teal'] : ['Not dispensed', 'amber']) : null,
    item.nonFormulary ? [item.category || 'Not in formulary', 'neutral'] : null,
    item.givenElsewhere ? ['Given by a care provider, not at home', 'amber'] : null,
  ].filter(Boolean);
  return flags.length ? `<span class="mc-flags">${flags.map(([text, css]) => badge(text, css)).join('')}</span>` : '';
}
// Home-list details: when it is taken, the last day, and a care provider (e.g. the dialysis unit) giving it instead of the patient.
const homeDay = date => app.date(date + 'T12:00:00Z', { year: 'numeric' });
export const homeDetailText = item => [item.timing, item.from && t('from {date}', { date: homeStartText(item, homeDay(item.from)) }), item.until && t('until {date}', { date: homeDay(item.until) }), item.lastTaken && t('last dose {time}', { time: app.stamp(item.lastTaken) })].filter(Boolean).map(text => ' · ' + text).join('');
// Interactions found when other medicines were prescribed beside this one stay visible here, also after those were stopped.
const homeInteractions = item => app.record().medications.flatMap(med => (med.decisionSupport?.alerts || []).filter(alert => alert.kind === 'interaction' && alert.params?.medicine === item.name).map(alert => `${r(med.name)} ${r(med.dose)} · ${h(t(med.status))} · ${app.stamp(med.start)}: ${h(alertText(alert))}`));
export const homeDetailRows = item => [item.lastTaken ? ['Last dose taken', app.stamp(item.lastTaken)] : null, item.timing ? ['When taken', h(item.timing)] : null, item.from ? ['First day', h(homeStartText(item, homeDay(item.from)))] : null, item.until ? ['Last day', h(homeDay(item.until))] : null, item.givenElsewhere ? ['Given by', h(t('A care provider (e.g. the dialysis unit or the receiving hospital), not at home'))] : null, homeInteractions(item).length ? ['Interactions', homeInteractions(item).join('<br>')] : null].filter(Boolean);
// Taking first, then medicines a care provider gives, then stopped ones.
export const homeOrder = item => item.status !== 'Taking' || homeCourseEnded(item) ? 2 : item.givenElsewhere ? 1 : 0;
export const homeValues = (prefix = 'rx-home') => ({ timing: value(prefix + '-timing'), from: value(prefix + '-from'), fromTime: value(prefix + '-from-time'), until: value(prefix + '-until'), givenElsewhere: Boolean(app.dialog.querySelector(`#${prefix}-elsewhere`)?.checked), lastTaken: app.readInputTime(`#${prefix}-last`) });
const homeDetailFields = (item, prefix = 'rx-home') => `<div class="field-grid">${field('When taken (optional)', `<input id="${prefix}-timing" maxlength="200" value="${h(item?.timing || '')}" placeholder="${h(t('e.g. morning, after dialysis on Mon/Wed/Fri'))}"/>`)}${field('First day (optional)', `<input type="date" id="${prefix}-from" value="${h(item?.from || '')}"/>`)}${field('Start time (optional)', `<input type="time" id="${prefix}-from-time" value="${h(item?.fromTime || '')}"/>`)}${field('Last day (optional)', `<input type="date" id="${prefix}-until" value="${h(item?.until || '')}"/>`)}${app.timeField(prefix + '-last', 'Last dose taken (optional)', item?.lastTaken || null)}</div><label class="check-row"><input type="checkbox" id="${prefix}-elsewhere" ${item?.givenElsewhere ? 'checked' : ''}/> ${h(t('Given by a care provider (e.g. the dialysis unit or the receiving hospital), not taken at home'))}</label>`;
export function homeRestartFields(item) {
  const pending = homePending(item);
  return `<div class="row wrap">${field('Restart date (optional)', `<input type="date" id="mc-home-from-${h(item.id)}" value="${pending ? h(item.from) : ''}"/>`)}
    ${field('Start time (optional)', `<input type="time" id="mc-home-time-${h(item.id)}" value="${pending ? h(item.fromTime || '') : ''}"/>`)}</div>`;
}
export function restartValues(id) {
  const from = value('mc-home-from-' + CSS.escape(id));
  const fromTime = value('mc-home-time-' + CSS.escape(id));
  return { ...(from ? { from } : {}), ...(fromTime ? { fromTime } : {}) };
}
export function homeActions() {
  if (app.state.role !== 'clinician' || !canRecordHomeMedication(user())) return '';
  const record = app.record(), stay = activeStay(record), open = stay && canPrescribe(user()) ? homeListReview(record, stay).filter(row => row.kind !== 'new' && !row.kept).length : 0;
  return `${open ? `<button class="secondary-button" data-mc="home-review">${h(t('Decide home medicines ({count})', { count: open }))}</button>` : ''}${canPrescribe(user()) ? `<button class="secondary-button" data-mc="eprescribe">${h(t(prescribeLabel()))}</button>` : ''}<button class="secondary-button" data-mc="query-centre">${h(t('Prescription centre (demo)'))}</button>`;
}
// Nurses record a doctor's verbal or telephone order from the active medications card.
export const verbalOrderButton = () => app.state.role === 'clinician' && canAdminister(user()) && !canPrescribe(user()) ? `<button class="secondary-button" data-mc="verbal-order">${h(t('Verbal order'))}</button>${nurseProtocols.map(item => `<button class="secondary-button" data-mc-protocol="${h(item.id)}">${h(t(item.label))}</button>`).join('')}` : '';
// SIM12 2N2: a nurse-initiated protocol opens the order form filled in from the protocol; the responsible doctor countersigns it.
function startProtocol(id) {
  const protocol = nurseProtocols.find(item => item.id === id);
  if (!protocol) return;
  const { patient } = app.record(), { infant, mlPerKg, ...chosen } = patient.age < 1 && protocol.infant ? { ...protocol, ...protocol.infant } : protocol;
  const { drugId, label, indication, repeat, ...initial } = chosen;
  // Without a weight the dose stays empty for the nurse to enter.
  if (mlPerKg) initial.dose = patient.weightKg ? `${Math.round(mlPerKg * patient.weightKg * 10) / 10} mL` : '';
  app.showPrescription(drugId, null, false, true, { ...initial, indication: t(indication), repeat: { ...repeat, criterion: t(repeat.criterion) }, verbalMode: 'Protocol order', orderedById: activeEncounter(app.record())?.responsibleUserId || people().find(person => person.name === app.record().patient.clinician)?.id || null });
}

// Adverse reactions, blood products and the national exchanges, below the hospital lists.
export function medicationPanels(bloodOnly = false) {
  const record = app.record(), care = app.state.role === 'clinician';
  const reactions = (record.adverseReactions || []).toSorted((a, b) => Date.parse(b.onset) - Date.parse(a.onset));
  const reactionPanel = `<section class="panel medication-panel"><div class="panel-header"><div><h2>${h(t('Adverse drug reactions'))}<span class="badge neutral">${reactions.length}</span></h2><p>${h(t('All encounters'))}</p></div><div class="row">${care && canAdminister(user()) ? `<button class="secondary-button" data-mc="reaction">${h(t('Record adverse reaction'))}</button>` : ''}</div></div>${reactions.map(item => `<div class="med-row past mc-static"><span class="med-icon">${app.icon('pill')}</span><div><h3>${r(item.medicine)} <span class="badge ${['Severe', 'Life-threatening'].includes(item.severity) ? 'amber' : 'neutral'}">${h(t(item.severity))}</span></h3><p>${h(item.reaction)} · ${h(t(item.action))} · ${app.stamp(item.onset)} · ${h(item.recordedBy)}${item.reported ? ' · ' + h(t('Reported to the State Agency of Medicines')) : ''}</p></div></div>`).join('')}</section>`;
  const orders = encounterRows(record.bloodOrders || [], app.state.encounterId).toSorted((a, b) => Date.parse(b.orderedAt) - Date.parse(a.orderedAt));
  const protocols = encounterRows(record.bloodProtocols || [], app.state.encounterId);
  const bloodPanel = record.patient.location?.setting === 'Outpatient' && !orders.length ? '' : `<section class="panel medication-panel"><div class="panel-header"><div><h2>${h(t('Blood products'))}<span class="badge neutral">${orders.length}</span></h2></div><div class="row">${care && canPrescribe(user()) ? `${(record.bloodProtocols || []).some(item => item.status === 'Active') ? '' : `<button class="secondary-button" data-mc="mtp">${h(t('Activate massive transfusion protocol'))}</button>`}<button class="secondary-button" data-mc="blood-order">${h(t('Order blood products'))}</button>` : ''}</div></div>${mtpBlock({ ...record, bloodProtocols: protocols }, orders, care)}${staleBloodPrompt(orders, care)}${orders.map(order => `<button class="med-row${['Completed', 'Cancelled'].includes(order.status) ? ' past' : ''}" data-mc-blood="${h(order.id)}"><span class="med-icon">${app.icon('pill')}</span><div><h3>${h(t(order.product))} × ${order.units}</h3><p>${h(t(order.urgency))} · ${h(t('Needed {time}', { time: app.stamp(order.neededAt) }))}${order.preBooking ? ' · ' + h(t('Pre-booked')) : ''}${order.operation ? ' · ' + r(order.operation) : ''}${packText(order)}${issuedText(order)} · ${h(order.id)}</p></div>${badge(order.status, ['Completed', 'Cancelled'].includes(order.status) ? 'neutral' : 'amber')}</button>`).join('')}</section>`;
  const sent = [...(record.ePrescriptions || []).map(item => `<strong>${r(item.name)} ${r(item.dose)}</strong>${releaseText(item) ? ' · ' + h(releaseText(item)) : ''} · ${r(item.route)} · ${h(medicationFrequency(item))}${h(homeDetailText(item))}${item.quantity ? ` · ${h(t('Quantity'))}: ${h(String(item.quantity))} ${h(t(item.quantityUnit || 'Units'))}` : ''}<br><span class="muted">${h(item.id)}${item.diagnosisCode ? ` · ${h(item.diagnosisCode)} · ${h(t('Reimbursement'))} ${h(item.discount)}%` : ''} · ${h(t('Prescribed by'))}: ${h(item.prescriber)} · ${app.stamp(item.issuedAt)} · ${h(t(item.status || 'Accepted (demo)'))}</span>${item.paper && item.status !== 'Annulled (demo)' ? ` <button class="secondary-button" data-mc-paper-print="${h(item.id)}">${h(t('Print'))}</button>` : ''}${['Rejected (demo)', 'Unsent (demo)'].includes(item.status) ? ` <button class="secondary-button" data-mc-erx-retry="${h(item.id)}">${h(t('Retry'))}</button>` : ''}${item.status !== 'Annulled (demo)' ? ` <button class="secondary-button" data-mc-erx-annul="${h(item.id)}">${h(t('Annul'))}</button>` : ''}`), ...(record.medicationSubmissions || []).map(item => `${h(item.id)} · ${h(t('National medication list'))} · ${h(t(item.status))} · ${app.stamp(item.at)}`)];
  const exchangePanel = care ? `<section class="panel medication-panel"><div class="panel-header"><div><h2>${h(t('National exchanges (demo)'))}<span class="badge neutral">${sent.length}</span></h2></div><div class="row">${canPrescribe(user()) ? `<button class="secondary-button" data-mc="non-formulary">${h(t('Patient’s own medicine'))}</button><button class="secondary-button" data-mc="medication-sheet">${h(t('Patient medication sheet'))}</button><button class="secondary-button" data-mc="eprescribe">${h(t(prescribeLabel()))}</button>` : ''}${actionMenu(`<button class="text-button" data-mc="fhir">${h(t('Medication list (FHIR)'))}</button>`)}</div></div>${sent.length ? `<ul class="mc-list">${sent.map(line => `<li class="small">${line}</li>`).join('')}</ul>` : ''}</section>` : '';
  const vaccinations = vaccinationList(record.patient.id);
  const vaccinationPanel = care && (vaccinations.count || vaccinations.add) ? `<section class="panel medication-panel"><div class="panel-header"><div><h2>${h(t('Vaccinations'))}<span class="badge neutral">${vaccinations.count}</span></h2></div><div class="row">${vaccinations.add}</div></div>${vaccinations.count ? `<ul class="mc-list">${vaccinations.html}</ul>` : ''}</section>` : '';
  // The day and week views show blood products too, so issued units are not missed.
  if (bloodOnly) return orders.length ? bloodPanel : '';
  return reactionPanel + bloodPanel + vaccinationPanel + exchangePanel;
}

// Open blood orders with no transfusion a day after they were needed: the prescriber cancels them or confirms they are still needed.
// A recommendation still pending when its inpatient stay ended belongs to that stay's history, not to the next admission's work (wave 8).
const staleReview = (record, item) => item.status === 'Pending' && record.encounters.some(stay => stay.type === 'Inpatient' && stay.status === 'Completed' && Date.parse(stay.start) <= Date.parse(item.at) && Date.parse(item.at) <= Date.parse(stay.end));
function staleBloodPrompt(orders, care) {
  const stale = orders.filter(order => bloodOrderStale(order));
  return stale.map(order => `<p class="mc-alert-major small" role="note">${h(t('{product} × {units} ({id}): no transfusion recorded {hours} hours after it was needed. Cancel the order or confirm it is still needed.', { product: t(order.product), units: order.units, id: order.id, hours: staleBloodHours }))}${care && canPrescribe(user()) ? ` <button class="secondary-button" data-mc-blood-panel="cancel" data-mc-blood-order="${h(order.id)}">${h(t('Cancel order'))}</button> <button class="secondary-button" data-mc-blood-panel="confirm" data-mc-blood-order="${h(order.id)}">${h(t('Confirm still needed'))}</button>` : ''}</p>`).join('');
}
// Home medicines withheld during the stay (e.g. apixaban before surgery), shown in the administration chart so nobody gives or
// misses them by accident. A withheld medicine whose hospital prescription is paused shows on its own row instead.
export function withheldHomeMedicines(record) {
  const items = (record.homeMedications || []).filter(item => item.status === 'Taking' && item.hold && !record.medications.some(med => isCurrentMedication(med) && (item.drugId ? med.drugId === item.drugId : med.name.toLowerCase() === item.name.toLowerCase()) && sameRoute(item, med)));
  return items.length ? `<div class="mc-note mc-withheld" role="note"><strong>${h(t('Withheld home medicines: do not give'))}</strong><ul class="mc-list">${items.map(item => `<li class="small"><button class="source-link" data-home-med="${h(item.id)}">${r(item.name)} ${r(item.dose)}</button> · ${r(item.route)} · ${h(medicationFrequency(item))} · ${h(item.hold.reason)} · ${h(item.hold.by)} ${app.stamp(item.hold.at)}</li>`).join('')}</ul></div>` : '';
}
// Record a repeat of a one-time dose while its rule allows one (today's column only).
export function repeatDoseButton(record, medication, day) {
  const due = day === tallinnDate(getDemoNow()) && canAdminister(user()) ? repeatDue(record, medication) : null;
  return due ? `<button class="dose-chip record" data-prn-med="${h(medication.id)}" title="${h(repeatRule(medication))}">+&nbsp;${h(t('Repeat dose ({count} left)', { count: due.left }))}</button>` : '';
}
const repeatRule = medication => t('Repeat up to {count}× at least {minutes} min after the previous dose if: {criterion}', { count: medication.repeat.count, minutes: medication.repeat.afterMinutes, criterion: medication.repeat.criterion });
// Prescribing checks for the whole current list, including renal, hepatic and age dosing.
export function interactionsPanel(medications) {
  const record = app.record(), items = currentAlerts({ ...record, medications }, { config: config(), reactions: record.adverseReactions || [] }), acb = anticholinergicBurden({ ...record, medications }), renal = renalFunction(record); // SIM16 3d: an empty list says which kidney function it used
  return `<section class="panel medication-panel"><div class="panel-header"><div><h2>${h(t('Interactions and dosing checks'))}<span class="badge ${items.some(item => item.alerts.some(alert => alert.severity === 'major')) ? 'amber' : 'neutral'}">${items.reduce((sum, item) => sum + item.alerts.length, acb ? 1 : 0)}</span></h2><p>${h(t('Prescribing checks for every current prescription'))}${renal ? ' · ' + h(t('renal doses checked against eGFR {egfr} ({time})', { egfr: renal.egfr, time: app.stamp(renal.time) })) : ''}</p></div></div><div class="panel-body">${acb ? `<ul class="mc-alerts"><li class="mc-alert-${acb.severity}"><strong>${h(alertLabel(acb))}:</strong> ${h(alertText(acb))}</li></ul>` : ''}${items.map(({ medication, alerts }) => `<p><button class="source-link" data-med="${h(medication.id)}">${r(medication.name)} ${r(medication.dose)}</button></p><ul class="mc-alerts">${alerts.map(alert => `<li class="mc-alert-${alert.severity}"><strong>${h(alertLabel(alert))}:</strong> ${h(alertText(alert))}</li>`).join('')}</ul>`).join('') || (acb ? '' : `<p class="empty">${h(t('No interactions, duplicate ingredients or dose adjustments found.'))}</p>`)}</div></section>`;
}

export function reviewPanel() {
  const record = app.record();
  // Every pharmacist recommendation of the patient; the pending ones count in the header, answered ones fold away.
  const reviews = (record.pharmacyInterventions || []).toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at)), pending = reviews.filter(item => item.status === 'Pending' && !staleReview(record, item));
  const pharmacist = app.state.role === 'clinician' && user()?.role === 'pharmacist', nameOf = id => people().find(person => person.id === id)?.name || '';
  const responsible = activeEncounter(record, 'Inpatient')?.responsibleUserId;
  const canAnswer = item => item.status === 'Pending' && ([item.assignedTo, responsible].includes(user()?.id) && canPrescribe(user()) || pharmacist);
  const review = item => `<p class="small"><strong>${h(t(item.medicationId ? 'Pharmacist intervention' : 'Pharmacist review'))}</strong>${item.kind ? ' · ' + h(t(item.kind)) : ''} · ${staleReview(record, item) ? badge('Not answered before discharge', 'neutral') : badge(item.status, item.status === 'Pending' ? 'amber' : 'neutral')}${item.status === 'Pending' && item.readAt ? ' · ' + h(t('Read {time} by {name}', { time: app.stamp(item.readAt), name: item.readBy })) : ''}${item.requestId ? ' · ' + h(item.requestId) : ''} · ${h(item.by)} →${h(nameOf(item.assignedTo))} · ${app.stamp(item.at)}${item.medicationId ? ` · ${r(record.medications.find(med => med.id === item.medicationId)?.name || '')}` : ''}<br>${h(item.message)}${item.reason ? `<br>${h(item.respondedBy)}: ${h(item.reason)}` : ''}${canAnswer(item) ? ` <button class="secondary-button" data-mc-response="${h(item.id)}">${h(t(pharmacist ? 'Withdraw' : 'Respond'))}</button>` : ''}</p>`;
  const answered = reviews.filter(item => !pending.includes(item));
  const action = pharmacist ? addButton('Add recommendation', 'data-mc="pharmacist-review"') : app.state.role === 'clinician' && canPrescribe(user()) ? `<button class="secondary-button" data-mc="request-pharmacist-review">${h(t('Request pharmacist review'))}</button>` : '';
  if (!reviews.length && !action) return '';
  const count = pending.length ? `<span class="badge amber">${h(t('{count} pharmacist recommendations pending', { count: pending.length }))}</span>` : '';
  return `<section class="panel medication-panel"><div class="panel-header"><h2>${h(t('Pharmacist recommendations'))}${count}</h2>${action}</div>${reviews.length ? `<div class="panel-body">${pending.map(review).join('')}${answered.length ? `<details><summary>${h(t('Review history ({count})', { count: answered.length }))}</summary>${answered.map(review).join('')}</details>` : ''}</div>` : ''}</section>`;
}
// Planned doses past their time without an entry: a count that opens the day of the first one.
export function missedDosesButton(record) {
  const missed = unrecordedDoses(record);
  return missed.length ? `<button class="dose-chip missed" data-missed-doses="${h(record.patient.id)}" data-missed-date="${h(missed[0].date)}">${h(missedDoseLabel(missed.length))}</button>` : '';
}
function requestField(record, medicationId = '') {
  const requests = app.state.tasks.filter(task => task.id.startsWith('TASK-PRR-') && task.assignedTo === user().id &&
    task.patientId === record.patient.id && task.status === 'open' && (!task.medicationId || task.medicationId === medicationId));
  if (!requests.length) return '';
  const choices = requests.map(task => {
    const id = task.requestId || task.id.slice(5, -user().id.length - 1);
    return [id, h(id + ' · ' + task.body)];
  });
  return field('Review request', select('mc-review-request', 'Review request', [['', h(t('Separate recommendation'))], ...choices], choices.length === 1 ? choices[0][0] : ''));
}

const characterCount = (count, limit) => t('{count} / {limit} characters', { count, limit });

function limitedTextField(id, label, limit, required = false) {
  return field(label, `<textarea id="${id}" data-mc-text-limit="${limit}" ${required ? 'required' : ''} aria-describedby="${id}-count"></textarea><span id="${id}-count" class="small muted" aria-live="polite">${h(characterCount(0, limit))}</span>`);
}

function validateTextLength(input) {
  const count = input.value.trim().length, limit = Number(input.dataset.mcTextLimit);
  const excess = count - limit;
  const error = excess > 0 ? t('Remove {count} characters before submitting.', { count: excess }) : '';
  input.setCustomValidity(error);
  input.setAttribute('aria-invalid', String(Boolean(error)));
  input.nextElementSibling.textContent = [characterCount(count, limit), error].filter(Boolean).join(' · ');
  return !error;
}

function pharmacistReviewDialog(patientId = app.state.patientId) {
  const record = app.records().find(item => item.patient.id === patientId), doctors = people().filter(person => canPrescribe(person)), encounter = activeEncounter(record);
  // SIM17 RX-ADDR: in the ED the visit's doctor is responsible; with no one known the pharmacist chooses, not the first doctor listed.
  const responsible = encounter?.responsibleUserId || record.emergency?.find(visit => visit.encounterId === encounter?.id)?.doctorId;
  app.openDialog('Add recommendation', `<form id="mc-review-form" class="note-form" data-patient="${h(record.patient.id)}">${app.patientIdentity(record.patient)}${recentAdministrations(record)}${staffPicker('mc-review-doctor', 'Addressee', doctors, doctors.some(item => item.id === responsible) ? responsible : '', { required: true })}<div class="field-grid">${field('Kind', select('mc-review-type', 'Kind', interventionTypes.map(item => [item, h(t(item))]), 'Dose change'))}${field('Prescription (optional)', select('mc-review-medication', 'Prescription', [['', h(t('Whole medication list'))], ...record.medications.filter(isCurrentMedication).map(item => [item.id, orderLabel(item)])], ''))}</div><div id="mc-requests">${requestField(record)}</div>${limitedTextField('mc-review-message', 'Recommendation', 500, true)}${errorBox('mc-error')}</form>`, footer('mc-review-form', 'Send'));
}

// X40: the doctor asks the pharmacists for a review, of the whole list or one prescription, with an optional question.
function reviewRequestDialog() {
  app.openDialog('Request pharmacist review', `<form id="mc-review-request-form" class="note-form">${app.patientIdentity()}${field('Prescription (optional)', select('mc-request-medication', 'Prescription', [['', h(t('Whole medication list'))], ...app.record().medications.filter(isCurrentMedication).map(item => [item.id, orderLabel(item)])], ''))}${field('Question (optional)', '<textarea id="mc-request-message" maxlength="500"></textarea>')}${errorBox('mc-error')}</form>`, footer('mc-review-request-form', 'Send'));
}

// ---------------------------------------------------------------- prescription detail
// SIM14: a dose in mg/kg shows the weight it was calculated from: "50 mg/kg × 2,05 kg = 102,5 mg".
export const perKgText = item => t(/ IU$/.test(item.dose) ? '{perKg} IU/kg × {weight} kg = {dose}' : / mcg$/.test(item.dose) ? '{perKg} mcg/kg × {weight} kg = {dose}' : '{perKg} mg/kg × {weight} kg = {dose}', { perKg: app.num(item.dosePerKg), weight: app.num(item.dosingWeightKg), dose: recordText(item.dose) });
export const doseSummary = item => (item.firstDose
  ? h(t('First {first}, then {dose}', { first: recordText(item.firstDose), dose: recordText(item.dose) }))
  : item.dosePerKg ? h(perKgText(item))
  // SIM14 2N5: a running infusion is named by its rate (shown with it); the volume is the bag or syringe, not a dose.
  : item.infusion && item.frequency === 'Continuous' ? h(t(item.form === 'Syringe driver' ? 'syringe {volume}' : 'bag {volume}', { volume: recordText(item.dose) }))
  : r(item.dose)) + (releaseText(item) ? ' · ' + h(releaseText(item)) : '');
// SIM14 1O6: a prolonged- or modified-release form is named next to the dose (nifedipine 20 mg · prolonged-release).
export const releaseText = item => { const kind = String(item?.form || '').match(/^(Prolonged|Modified)-release/)?.[1]; return kind ? t(kind === 'Prolonged' ? 'prolonged-release' : 'modified-release') : ''; };
const conditionNote = item => item.startCondition
  ? `<span class="mc-note mc-alert-major"><strong>${h(t('Give only if'))}</strong> · ${h(item.startCondition)}</span>` : '';
export const nurseNote = item => conditionNote(item) + (item.nursingInstructions
  ? `<span class="mc-note"><strong>${h(t('Instructions for the nurse'))}</strong> · ${h(item.nursingInstructions)}</span>` : '');
export function prescriptionRows(item) {
  const info = drugInfo(item.drugId, config());
  const alerts = [...(item.decisionSupport?.alerts || []), ...(app.record().medicationReviews?.find(review => review.medicationId === item.id)?.alerts || [])].filter(alert => alert.kind !== 'breastfeeding');
  return [
    // SIM12 1N15/4Ph2: a pending approval names who approves; a replaced or stopped order no longer waits for it.
    item.approval ? ['Approval', `${h(t(item.approval.status === 'Pending' && !isCurrentMedication(item) ? 'Not needed: the order was replaced or stopped' : item.approval.status === 'Pending' ? 'Pending approval' : item.approval.status))}${item.approval.status === 'Pending' && isCurrentMedication(item) ? ' · ' + h(t('approved by an infectious disease specialist or clinical pharmacist, not the prescriber')) : ''}${item.approval.by ? ` · ${h(item.approval.by)} · ${app.stamp(item.approval.at)}` : ''}${item.approval.reason ? '<br>' + h(item.approval.reason) : ''}`] : null,
    item.supply ? ['Pharmacy order', `${h(t(item.supply.status === 'Pending approval' && !isCurrentMedication(item) ? 'Not needed: the order was replaced or stopped' : item.supply.status))}${item.supply.by ? ` · ${h(item.supply.by)} · ${app.stamp(item.supply.at)}` : ''}`] : null,
    item.verbalOrder ? ['Verbal order', `${h(t(item.verbalOrder.mode))} · ${h(t('ordered by {name}', { name: item.verbalOrder.orderedBy }))} · ${h(t('recorded by {name}', { name: item.verbalOrder.recordedBy }))} ${app.stamp(item.verbalOrder.recordedAt)}${verbalOrderReceipt(item.verbalOrder) ? '<br>' + verbalOrderReceipt(item.verbalOrder) : ''}<br>${item.verbalOrder.countersignedAt ? h(t('Countersigned {time}', { time: app.stamp(item.verbalOrder.countersignedAt) })) : h(t('Awaiting countersignature'))}`] : null,
    item.firstDose ? ['First dose', r(item.firstDose)] : null,
    item.startCondition ? ['Give only if', `<strong class="mc-alert-major">${h(item.startCondition)}</strong>`] : null,
    item.nursingInstructions ? ['Instructions for the nurse', h(item.nursingInstructions)] : null,
    item.ownSupply ? ['Supply', h(t('Own supply, kept by patient'))] : null,
    item.repeat ? ['Repeat if needed', h(repeatRule(item))] : null,
    ...priorDoses(item).length ? [['Dose given elsewhere', priorDoses(item).map(dose => `${app.stamp(dose.time)} · ${h(dose.elsewhere)} · ${h(t('recorded by {name}', { name: dose.by }))}${item.startCondition && canAdminister(user()) ? ` <button class="secondary-button" data-mc-prior-remove="${h(dose.id)}">${h(t('Remove administration'))}</button>` : ''}`).join('<br>')]] : [],
    item.timesFromStart ? ['Times', h(t('From the first dose'))] : null,
    item.switchedFrom ? ['Switched from', h(app.record().medications.find(entry => entry.id === item.switchedFrom)?.name || item.switchedFrom)] : null,
    painScored(item.drugId) || item.infuseOverMinutes ? doseHistory(item) : null,
    item.infusion ? null : lastDoseRow(item),
    drugLevels(app.record(), item).length ? ['Latest results', drugLevels(app.record(), item).map(result => h(levelText(result))).join('<br>')] : null,
    latestValues(app.record(), item).length ? ['Latest values', latestValuesHtml(item)] : null,
    alerts.length ? ['Decision support', `<ul class="mc-alerts">${alerts.map(alert => `<li class="mc-alert-${alert.severity}">${h(alertText(alert))}</li>`).join('')}</ul>${app.record().medicationReviews?.some(review => review.medicationId === item.id) && isCurrentMedication(item) ? `<p class="small muted">${h(t('To adjust, select the dose or frequency value in this list and change it; the review then clears.'))}</p>` : ''}`] : null,
    administrationInstructions(info, item.route) ? ['Administration instructions', h(t(administrationInstructions(info, item.route)))] : null,
    info?.breastfeeding ? ['Breastfeeding (demo, healthy term infants)', lactationText(info)] : null,
    info ? ['Medicine register', `ATC ${h(info.atc)} · ${h(info.nomenclature)} · ${h(info.hifCode)}${productBrowser(info.atc)}`] : null,
    item.messages?.length ? ['Pharmacy messages', `<details><summary>${h(t('Interface messages ({count}) · demo, not sent', { count: item.messages.length }))}</summary>${item.messages.map(message => `<p class="small">${h(t(message.type))} → ${h(t(message.system))} · ${app.stamp(message.at)}</p><pre class="imaging-hl7">${h(message.text)}</pre>`).join('')}</details>`] : null,
  ].filter(Boolean);
}
// SIM12 1E1: outside administrations, with where and when.
const priorDoses = item => (app.record().doseRecords || []).filter(dose => dose.medicationId === item.id && dose.elsewhere);
function priorDoseDialog(id) {
  const item = app.record().medications.find(entry => entry.id === id);
  if (!item || item.startCondition) return;
  app.openDialog('Dose given elsewhere', `<form id="mc-prior-form" class="note-form" data-id="${h(id)}">${app.patientIdentity()}<p>${r(item.name)} ${r(item.dose)} · ${r(item.route)}</p><p class="small muted">${h(t('Enter the actual time and place. A dose given elsewhere counts towards dose intervals and can cover the next planned dose.'))}</p>${app.timeField('mc-prior-time', 'Time given')}${field('Where given', `<input id="mc-prior-source" aria-label="${h(t('Where given'))}" maxlength="200" required placeholder="${h(t('e.g. Uku General Hospital, ambulance'))}"/>`)}${errorBox('mc-error')}</form>`, footer('mc-prior-form', 'Save'), 'Medication administration');
}
function removePriorDoseDialog(id) {
  const dose = app.record().doseRecords.find(entry => entry.id === id && entry.elsewhere);
  if (!dose || !canAdminister(user())) return;
  app.openDialog('Remove administration', `<form id="mc-prior-remove-form" class="note-form" data-id="${h(dose.id)}" data-medication="${h(dose.medicationId)}">${app.patientIdentity()}<p>${app.stamp(dose.time)} · ${h(dose.elsewhere)}</p>${field('Reason', '<textarea id="mc-prior-remove-reason" rows="2" maxlength="200" required></textarea>')}${errorBox('mc-error')}</form>`, footer('mc-prior-remove-form', 'Remove administration'), 'Medication administration');
}
// Bags of one regimen share name, dose and route: their start tells them apart.
const orderLabel = item => `${r(item.name)} ${r(item.dose)} · ${r(item.route)}${item.frequency === 'Once' || item.infusion ? ' · ' + app.stamp(item.start) : ''}`;
// SIM16 2c: the last dose of this medicine given under any of its orders (a change keeps the earlier doses), so the on-call
// doctor sees when the last apixaban was given without opening the administration chart.
function lastDoseRow(item) {
  const record = app.record(), orders = new Set(record.medications.filter(med => item.drugId ? med.drugId === item.drugId && sameRoute(med, item) : med.id === item.id).map(med => med.id));
  // A one-time dose (one bag of a regimen) shows only its own administration and the orders it replaced, not the previous bag.
  if (item.frequency === 'Once') { orders.clear(); for (let med = item; med && !orders.has(med.id); med = record.medications.find(other => other.id === med.replaces)) orders.add(med.id); }
  const last = (record.doseRecords || []).filter(dose => orders.has(dose.medicationId) && dose.action === 'given' && dose.time).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  return last ? ['Last dose given', `${app.stamp(last.time)}${last.by ? ' · ' + h(last.by) : ''}`] : isCurrentMedication(item) ? ['Last dose given', h(t('No dose recorded'))] : null;
}
// SIM16 0d/2a: the dose to record from the prescription: the oldest unrecorded one since yesterday (given late, or not given with a
// reason), otherwise the next planned one (given now, e.g. a first antibiotic dose before its first scheduled time).
function openDose(item) {
  if (!['Active', 'Scheduled'].includes(item.status) || item.infusion || prnIntervalHours(item)) return null;
  const doses = doseSchedule(app.record(), addDays(tallinnDate(getDemoNow()), -1), 3).find(row => row.medication.id === item.id)?.doses || [];
  // A later round can be given only from earlyDoseHours before it (the server refuses earlier).
  const from = Date.parse(getDemoNow()) + earlyDoseHours * 3600000;
  return doses.find(dose => dose.status === 'Not recorded') || doses.find(dose => ['Planned', 'Rescheduled'].includes(dose.status) && Date.parse(dose.effectiveAt) <= from) || null;
}
// The same timing and signed entries appear in the prescription history and in the MAR.
export { doseEndLabel };

// A one-time dose can suppress another planned slot. Identify the route
// actually used, especially when the row itself describes another route.
export function earlierDoseLabel(source, administration) {
  const amount = recordText(administration.prescribedDose || source.dose);
  return t('Covered by earlier dose ({amount})', { amount: [amount, source.route && recordText(source.route)].filter(Boolean).join(' · ') });
}
// The second checker must see the preceding timed administration without
// leaving the signed patient's form. A calculated finish is never a witness.
export function previousTimedDose(record, medication, stamp) {
  if (!medication.infuseOverMinutes || medication.route !== 'IV') return '';
  const orders = new Map(record.medications.filter(item => item.status !== 'Entered in error' && item.infuseOverMinutes && sameMedicine(item, medication)).map(item => [item.id, item]));
  const last = (record.doseRecords || []).filter(dose => dose.action === 'given' && !dose.elsewhere && !dose.source && orders.has(dose.medicationId))
    .toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
  if (!last) return '';
  const order = orders.get(last.medicationId), timing = timedDose(order, last);
  if (!timing) return '';
  const end = timing.paused ? t('Paused') : doseEndLabel(timing, stamp(timing.endTime));
  const confirmation = last.finish ? ' · ' + h(last.finish.by) : !timing.outcome && !timing.paused && Date.parse(timing.endTime) <= Date.parse(getDemoNow())
    ? ' · ' + badge('Actual end unconfirmed', 'amber') : '';
  return `<div class="mc-note" data-previous-dose><strong>${h(t('Previous IV dose'))}</strong> · ${r(last.prescribedDose || order.dose)} · ${h(stamp(last.time))} · ${h(end)}${confirmation}</div>`;
}
export function timedDoseHistory(item, dose) {
  const timing = timedDose(item, dose);
  if (!timing) return '';
  const summary = timing.paused ? t('{minutes} min remaining', { minutes: timing.remainingMinutes }) : doseEndLabel(timing, app.stamp(timing.endTime));
  const checker = entry => entry.secondChecker ? ' · ' + h(t('Second checker')) + ' ' + h(entry.secondChecker.name) : '';
  const entries = (dose.interruptions || []).map(event => `<li>${h(t(event.action === 'pause' ? 'Paused' : 'Resumed'))} ${app.stamp(event.time)} · ${h(event.by)}${checker(event)} · ${h(event.reason)}</li>`);
  return `${checker(dose)}${entries.length ? `<ul class="mc-list">${entries.join('')}</ul>` : ''}<div class="small"><strong>${timing.paused ? badge('Paused', 'amber') + ' ' : ''}${h(summary)}</strong>${dose.finish ? ' · ' + h([dose.finish.by, dose.finish.reason].filter(Boolean).join(' · ')) : ''}</div>`;
}
// Use actual administration times across encounters, including completed one-time orders.
export function recentAdministrations(record, { linkOrders = false } = {}) {
  const now = Date.parse(getDemoNow());
  const medications = new Map(record.medications.filter(item => item.status !== 'Entered in error').map(item => [item.id, item]));
  const visits = new Map((record.encounters || []).map(item => [item.id, item]));
  const doses = (record.doseRecords || []).filter(dose => dose.action === 'given' && dose.status !== 'Entered in error');
  const infusions = (record.infusionEvents || []).filter(event => event.status !== 'Entered in error' && ['started', 'stopped'].includes(event.action))
    .flatMap(event => event.action === 'started' && event.runUntil ? [event, { ...event, action: 'stopped', time: event.runUntil }] : [event]);
  const entries = [...doses, ...infusions].filter(entry => {
    const time = Date.parse(entry.time);
    return medications.has(entry.medicationId) && time <= now && time >= now - 48 * 60 * 60 * 1000;
  }).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
  if (!entries.length) return '';
  const rows = entries.map(dose => {
    const medication = medications.get(dose.medicationId);
    const visit = visits.get(dose.encounterId || medication.encounterId);
    const medicine = linkOrders ? `<button class="source-link" data-recent-med="${h(medication.id)}">${r(medication.name)}</button>` : `<strong>${r(medication.name)}</strong>`;
    const amount = dose.action === 'given'
      ? dose.units !== undefined ? app.num(dose.units) + ' IU' : dose.quantity !== undefined ? app.num(dose.quantity) + ' mg' : r(dose.prescribedDose || medication.dose)
      : h(t(dose.action === 'started' ? 'Infusion started' : 'Infusion stopped'));
    const detail = [amount, r(medication.route), dose.elsewhere ? h(dose.elsewhere) : visit ? h(encounterLabels[visit.type] ? t(encounterLabels[visit.type]) : recordText(visit.label)) : '', h(dose.by || '')].filter(Boolean).join(' · ');
    return `<li class="small"><strong>${app.stamp(dose.time)}</strong> · ${medicine}${detail ? ' · ' + detail : ''}${dose.action === 'given' ? timedDoseHistory(medication, dose) : ''}</li>`;
  }).join('');
  return `<details class="panel medication-panel"><summary class="panel-body"><strong>${h(t('Recent administrations (48 h)'))} <span class="badge neutral">${entries.length}</span></strong></summary><div class="panel-body"><ul class="mc-list">${rows}</ul></div></details>`;
}

// Recent administrations, newest first.
function doseHistory(item) {
  const given = (app.record().doseRecords || []).filter(dose => dose.medicationId === item.id && dose.action === 'given').toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, 10);
  if (!given.length) return null;
  const rows = given.map(dose => {
    // Keep an overnight administration reachable from its order after the day changes.
    const time = timedDose(item, dose) ? `<button class="source-link" data-late-dose data-dose="${h(dose.id)}" data-dose-med="${h(item.id)}">${app.stamp(dose.time)}</button>` : app.stamp(dose.time);
    return `<li class="small">${time} · ${h(dose.by || '')}${dose.painScore !== undefined ? ' · ' + h(t('Pain {score}/10', { score: dose.painScore })) : ''}${dose.repeat ? ' · ' + h(t('Repeat dose')) : ''}${dose.elsewhere ? ' · ' + h(t('Dose given elsewhere')) + ': ' + h(dose.elsewhere) : ''}${timedDoseHistory(item, dose)}</li>`;
  });
  return ['Administrations', `<ul class="mc-list">${rows.join('')}</ul>`];
}
export function prescriptionActions(item) {
  if (app.state.role !== 'clinician') return '';
  const me = user();
  const open = canAdminister(me) && openDose(item), prn = canAdminister(me) && item.status === 'Active' && prnIntervalHours(item);
  const repeat = canAdminister(me) && !open && repeatDue(app.record(), item);
  const record = open ? `<button class="secondary-button" data-late-dose data-dose="${h(open.id)}" data-dose-med="${h(item.id)}">${h(t('Record dose'))}</button>` : prn ? `<button class="secondary-button" data-prn-med="${h(item.id)}">${h(t('Record dose'))}</button>`
    : repeat ? `<button class="secondary-button" data-prn-med="${h(item.id)}" title="${h(repeatRule(item))}">+&nbsp;${h(t('Repeat dose ({count} left)', { count: repeat.left }))}</button>` : '';
  if (!item.patientId) return record;
  const late = canAdminister(me) && item.status === 'Expired' && plannedDoses(item, tallinnDate(item.start), 1)[0];
  return [
    late ? `<button class="secondary-button" data-late-dose data-dose="${h(late.id)}" data-dose-med="${h(item.id)}">${h(t('Record late dose'))}</button>` : '',
    record,
    item.verbalOrder && !item.verbalOrder.countersignedAt && item.verbalOrder.orderedById === me?.id ? `<button class="secondary-button" data-mc-countersign="${h(item.id)}">${h(t('Countersign'))}</button>` : '',
    item.approval?.status === 'Pending' && isCurrentMedication(item) && (me?.role === 'pharmacist' || me?.specialty === 'Infectious diseases') && me.id !== item.authorId ? `<button class="secondary-button" data-mc-reject="${h(item.id)}">${h(t('Reject'))}</button><button class="secondary-button" data-mc-approve="${h(item.id)}">${h(t('Approve'))}</button>` : '',
    item.approval?.reviewAt && canPrescribe(me) ? `<button class="secondary-button" data-mc-antibiotic="${h(item.id)}">${h(t('Antibiotic review'))}</button>` : '',
    drugInfo(item.drugId, config())?.controlled && canAdminister(me) ? `<button class="secondary-button" data-mc-controlled="${h(item.id)}">${h(t('Controlled drug register'))}</button>` : '',
    canAdminister(me) ? `<button class="secondary-button" data-mc-reaction="${h(item.id)}">${h(t('Adverse reaction'))}</button>` : '',
    canAdminister(me) && isCurrentMedication(item) && !item.startCondition ? `<button class="secondary-button" data-mc-prior="${h(item.id)}">${h(t('Dose given elsewhere'))}</button>` : '',
    `<button class="secondary-button" data-mc-label="${h(item.id)}">${h(t('Print label'))}</button>`,
  ].join('');
}

// ---------------------------------------------------------------- prescription form
function scheduleFields(replacing) {
  const choice = (mode, label) => `<label class="check-row"><input type="radio" name="rx-timing" value="${mode}" ${mode === (replacing?.timesFromStart ? 'interval' : 'regular') ? 'checked' : ''}/>${h(t(label))}</label>`;
  return `<section id="rx-schedule" hidden>
    <fieldset class="rx-timing"><legend>${h(t('Dose schedule'))}</legend>
      ${choice('regular', 'At listed times')}
      ${!replacing ? choice('first', 'At start, then at listed times') : missedDose(app.record(), replacing) ? choice('first', 'Missed dose now, then at listed times') : `<p class="small muted">${h(t('For an extra dose now, add a separate one-time prescription.'))}</p>`}
      ${choice('interval', 'Repeat at intervals from start')}
    </fieldset>
    ${!replacing || replacing.status === 'Scheduled' ? field('First dose if different', `<input id="rx-first-amount" autocomplete="off" value="${h(replacing?.firstDose || '')}"/>`) : ''}
    <details id="rx-weekdays" ${replacing?.weekdays ? 'open' : ''}>
      <summary>${h(t('Administration days'))} · <strong></strong></summary>
      <div>${[1, 2, 3, 4, 5, 6, 0].map(day => `<label class="check-row"><input type="checkbox" name="rx-weekday" value="${day}" ${replacing?.weekdays?.includes(day) ? 'checked' : ''}/>${h(weekdayName(day))}</label>`).join('')}</div>
    </details>
    <output id="rx-next-doses" class="small"></output>
    <p id="rx-first-warning" class="small mc-alert-major" role="note" hidden></p>
  </section>`;
}

// Schedule choices depend on frequency, not on whether the other fields validate.
export function syncSchedule() {
  const form = app.dialog.querySelector('#rx-form'), schedule = form.querySelector('#rx-schedule');
  if (!schedule) return;
  const ownSupply = form.querySelector('#rx-own-supply'), route = value('rx-route');
  ownSupply.disabled = !route || route.startsWith('IV');
  ownSupply.closest('label').hidden = ownSupply.disabled;
  if (ownSupply.disabled) ownSupply.checked = false;
  const frequency = value('rx-frequency'), times = form.querySelector('#rx-times');
  const condition = form.querySelector('#rx-start-condition');
  if (condition) condition.closest('.field').hidden = frequency !== 'Once' && !condition.value.trim();
  const first = form.querySelector('#rx-first-amount');
  if (first) {
    const product = formulary.find(drug => drug.id === value('rx-drug'))?.products.find(item => item.route === route);
    first.closest('.field').hidden = !product?.doses.some(dose => /^[\d.]+ (mg|g)$/.test(dose));
    first.placeholder = value('rx-dose');
  }
  // The register's usual infusion time, prefilled once per medicine; the prescriber may change or clear it.
  const over = form.querySelector('#rx-infuse-over'), usual = route === 'IV' && register[value('rx-drug')]?.infuseOverMinutes;
  if (over && usual && !form.dataset.replacing && over.dataset.usualFor !== value('rx-drug')) { over.dataset.usualFor = value('rx-drug'); if (!over.value) over.value = usual; }
  schedule.hidden = !times || form.querySelector('#rx-times-field').hidden;
  form.querySelector('#rx-next-doses').textContent = '';
  form.querySelector('#rx-first-warning').hidden = true;
  const interval = form.querySelector('[name="rx-timing"][value="interval"]');
  interval.parentElement.hidden = !intervalHours(frequency);
  if (schedule.hidden || (interval.checked && interval.parentElement.hidden)) form.querySelector('[name="rx-timing"][value="regular"]').checked = true;
  if (schedule.hidden) return;
  // SIM13 0D10b: a first dose now on a once-a-day schedule moves its time to the start, rounded to the hour, so the next dose
  // follows about 24 hours later instead of skipping a day. Leaving the choice restores the time; several times stay as they are.
  const atStart = form.querySelector('[name="rx-timing"][value="first"]');
  // SIM16 decision 3: a new antimicrobial starts with its first dose now, other medicines at the listed times. Set once per medicine
  // and frequency. A medicine given several times a day and started now also starts now, so the first listed time is not given early.
  const timingFor = value('rx-drug') + '|' + frequency;
  if (atStart && !form.dataset.replacing && form.dataset.timingFor !== timingFor) {
    form.dataset.timingFor = timingFor;
    const now = !form.querySelector('#rx-start')?.value.trim() && times.value.split(/[\s,;]+/).filter(Boolean).length > 1;
    (firstDoseNowByDefault(value('rx-drug')) || now ? atStart : form.querySelector('[name="rx-timing"][value="regular"]')).checked = true;
  }
  // SIM13 4W13: a missed dose given now with a change starts the changed prescription now and keeps its usual times.
  const start = form.querySelector('#rx-start');
  if (form.dataset.replacing && start) {
    if (atStart?.checked && !('missedStart' in start.dataset)) { start.dataset.missedStart = start.value; start.value = ''; }
    else if (!atStart?.checked && 'missedStart' in start.dataset) { start.value = start.dataset.missedStart; delete start.dataset.missedStart; }
  } else if (atStart?.checked && !('firstMoved' in times.dataset) && firstDoseMovesTime(times.value.split(/[\s,;]+/).filter(Boolean), frequency, roundTimes(config(), app.record()))) {
    const at = new Date(Math.round(Date.parse(app.readInputTime('#rx-start') || getDemoNow()) / 3600000) * 3600000).toISOString();
    times.dataset.firstMoved = times.value;
    times.value = app.time(at);
  } else if (!atStart?.checked && 'firstMoved' in times.dataset) {
    times.value = times.dataset.firstMoved;
    delete times.dataset.firstMoved;
  }
  if (interval.checked && !times.readOnly) times.dataset.regular = times.value;
  if (!interval.checked && times.readOnly) times.value = times.dataset.regular;
  times.readOnly = interval.checked;
  // The department round hint goes when a first dose now or interval timing replaces the round times.
  const round = form.querySelector('#rx-times-field .muted');
  if (round) round.hidden = 'firstMoved' in times.dataset || interval.checked;
  const days = [...form.querySelectorAll('[name="rx-weekday"]:checked')].map(input => weekdayName(Number(input.value)));
  form.querySelector('#rx-weekdays').hidden = frequency === 'Every other day';
  const weekly = frequency === 'Once weekly';
  form.querySelector('#rx-weekdays strong').textContent = days.length ? days.join(', ') : t(weekly ? 'Same weekday as start' : 'Every day');
}

export function showSchedule(draft) {
  const schedule = app.dialog.querySelector('#rx-schedule');
  if (!schedule || schedule.hidden) return;
  if (draft.timesFromStart) app.dialog.querySelector('#rx-times').value = draft.times.join(', ');
  const start = draft.startAt || new Date(Math.floor(Date.parse(getDemoNow()) / 60000) * 60000).toISOString();
  const doses = plannedDoses({ ...draft, start, end: draft.endAt }, tallinnDate(start), draft.weekdays || draft.frequency === 'Once weekly' ? 22 : 7);
  schedule.querySelector('output').textContent = doses.length
    ? t('Next doses: {times}', { times: doses.slice(0, 3).map(dose => `${app.date(dose.plannedAt)} ${app.time(dose.plannedAt)}${draft.firstDose ? ' (' + recordText(dose.prescribedDose || draft.dose) + ')' : ''}`).join(' · ') })
    : t('No scheduled doses in this period.');
  // SIM13 0D10/0D16/0E11: a daily order started after today's last time has no dose today. Say so and offer a first dose now,
  // unless a dose of the changed prescription was already given today.
  const form = app.dialog.querySelector('#rx-form'), day = tallinnDate(start);
  const givenToday = (app.record().doseRecords || []).some(dose => dose.medicationId === form.dataset.replacing && dose.action === 'given' && tallinnDate(dose.time) === day);
  const warning = schedule.querySelector('#rx-first-warning'), first = form.querySelector('[name="rx-timing"][value="first"]');
  // SIM13 4W13: a change offers today's missed dose of the current prescription now.
  const replacing = form.dataset.replacing && app.record().medications.find(item => item.id === form.dataset.replacing), missed = replacing && first && !draft.firstDoseNow && missedDose(app.record(), replacing);
  // SIM13 4N18: a first dose now followed by a much longer gap (every 8 hours from 03:45: 14:00) offers times from the first dose.
  const hours = intervalHours(draft.frequency), gap = draft.firstDoseNow && hours && doses.length > 1 ? (Date.parse(doses[1].plannedAt) - Date.parse(doses[0].plannedAt)) / 3600000 : 0, longGap = gap > hours * 1.25;
  warning.hidden = !missed && !longGap && (!doses.length || tallinnDate(doses[0].plannedAt) === day || draft.weekdays || ['Once weekly', 'Every other day'].includes(draft.frequency) || draft.firstDoseNow || draft.timesFromStart || givenToday);
  if (warning.hidden) return;
  warning.innerHTML = longGap
    ? `${h(t('The second dose follows {hours} hours after the first.', { hours: app.num(Math.round(gap * 10) / 10) }))} <button type="button" class="secondary-button" data-mc="times-from-first">${h(t('Time the doses from the first dose'))}</button>`
    : `${h(missed ? t('The {time} dose of the current prescription was not given.', { time: app.time(missed.plannedAt) }) : t('No dose today: the first dose is {time}.', { time: `${app.date(doses[0].plannedAt)} ${app.time(doses[0].plannedAt)}` }))}${first ? ` <button type="button" class="secondary-button" data-mc="first-dose-now">${h(t(missed ? 'Give the missed dose now' : 'Give the first dose now'))}</button>` : ''}`;
}

// End date and own supply; a verbal order adds who gave it and how.
export function prescriptionFields(replacing, home, verbal, initial = {}) {
  const limits = replacing || initial;
  const prnFields = `<div class="field-grid" id="rx-prn-limits" hidden>${field('As-needed minimum interval (hours)', `<input ${decimalInput} id="rx-prn-interval" value="${limits.minimumIntervalHours || ''}"/>`)}${field('As-needed maximum (mg / 24 h)', `<input ${decimalInput} id="rx-prn-max" value="${limits.maximumDailyMg || ''}"/>`)}${field('As-needed maximum doses in 24 h', `<input type="number" min="1" max="48" step="1" id="rx-prn-doses" value="${limits.maximumDoses || ''}"/>`)}</div>`;
  if (home) return prnFields + homeDetailFields(replacing) + (replacing ? field('Change reason', '<input id="rx-home-change-reason" maxlength="200"/>') : '');
  const doctors = people().filter(person => ['doctor', 'resident'].includes(person.role));
  return `${verbal ? `<div class="field-grid">${staffPicker('rx-ordered-by', 'Order given by', doctors, initial.orderedById || null, { required: true, placeholder: 'Doctor who gave the order' })}${field('Order type', select('rx-verbal-mode', 'Order type', verbalModes.map(mode => [mode, h(t(mode))]), initial.verbalMode || 'Telephone'))}${app.timeField('rx-order-received', 'Order received (optional)', initial.receivedAt || null)}${field('Order read-back (optional)', select('rx-order-read-back', 'Order read-back (optional)', [['', h(t('Not recorded'))], ['confirmed', h(t('Order read-back confirmed'))], ['unconfirmed', h(t('Order read-back not confirmed'))]], initial.readBack === true ? 'confirmed' : initial.readBack === false ? 'unconfirmed' : ''))}</div><p class="small muted">${h(t('The doctor countersigns the order later. It may have started up to 24 hours ago.'))}</p>` : ''}${scheduleFields(replacing)}${field('Give only if (optional)', `<textarea id="rx-start-condition" rows="2">${h((replacing || initial).startCondition || '')}</textarea>`)}${field('Instructions for the nurse', `<textarea id="rx-nursing" rows="2" maxlength="500">${h(replacing?.nursingInstructions || '')}</textarea>`)}<div class="field-grid rx-course">${field('Total number of doses (optional, sets the end)', '<input type="number" min="1" max="100" step="1" id="rx-dose-count"/>')}${field('Infuse over (minutes)', `<input type="number" min="1" max="1440" step="1" id="rx-infuse-over" value="${replacing?.infuseOverMinutes || ''}"/>`)}</div><div class="field-grid">${field('Diluent (optional)', select('rx-diluent', 'Diluent (optional)', [['', h(t('None'))], ...diluents.map(item => [item, h(t(item))])], replacing?.diluent || ''))}${field('Diluent volume (mL)', `<input type="number" min="1" max="5000" step="1" id="rx-diluent-ml" value="${replacing?.diluentMl || ''}"/>`)}</div><label class="check-row"><input type="checkbox" id="rx-own-supply" ${replacing?.ownSupply ? 'checked' : ''}/> ${h(t('Own supply, kept by patient'))}</label><div class="field-grid">${field('Hold if (optional)', select('rx-hold-measure', 'Hold if (optional)', [['', h(t('No hold parameter'))], ...Object.keys(holdMeasures).map(id => [id, h(t(holdLabels[id][0]))])], replacing?.holdParameter?.measure || ''))}${field('is below', `<input ${decimalInput} id="rx-hold-below" value="${replacing?.holdParameter?.below ?? ''}"/>`)}</div><div class="field-grid three">${field('Repeat if needed (times)', `<input type="number" min="1" max="9" step="1" id="rx-repeat-count" value="${(replacing || initial).repeat?.count || ''}"/>`)}${field('Repeat after (minutes)', `<input type="number" min="5" max="240" step="1" id="rx-repeat-after" value="${(replacing || initial).repeat?.afterMinutes || ''}"/>`)}${field('Repeat if', `<input id="rx-repeat-if" maxlength="200" value="${h((replacing || initial).repeat?.criterion || '')}" placeholder="${h(t('e.g. pain score above 6'))}"/>`)}</div><div id="rx-support" class="mc-support" aria-live="polite"></div>${field('Warning override reason', `<input id="rx-support-override" maxlength="200" value="${h(replacing?.supportOverride?.reason || '')}"/>`)}${field('Restricted medicine justification', `<input id="rx-approval-reason" maxlength="200" value="${h(replacing?.approvalReason || '')}"/>`)}${prnFields}`;
}
export function readPrnLimits() {
  if (!/as needed/i.test(value('rx-frequency'))) return {};
  return {
    ...(value('rx-prn-interval') ? { minimumIntervalHours: decimal(value('rx-prn-interval')) } : {}),
    ...(value('rx-prn-max') ? { maximumDailyMg: decimal(value('rx-prn-max')) } : {}),
    ...(value('rx-prn-doses') ? { maximumDoses: Number(value('rx-prn-doses')) } : {}),
  };
}
export function prescriptionValues(verbal) {
  const end = app.readInputTime('#rx-end');
  const receivedAt = verbal && value('rx-order-received') ? app.readInputTime('#rx-order-received') : '';
  const readBack = verbal ? value('rx-order-read-back') : '';
  const timing = app.dialog.querySelector('#rx-schedule:not([hidden]) [name="rx-timing"]:checked')?.value;
  return { ...(value('rx-dosing-intent') ? { dosingIntent: value('rx-dosing-intent') } : {}), ...(value('rx-support-override') ? { supportOverride: value('rx-support-override') } : {}), ...(value('rx-approval-reason') && !app.dialog.querySelector('#rx-approval-reason').closest('.field').hidden ? { approvalReason: value('rx-approval-reason') } : {}), ...readPrnLimits(), ...(value('rx-infuse-over') && value('rx-route') === 'IV' ? { infuseOverMinutes: Number(value('rx-infuse-over')) } : {}), ...((value('rx-diluent') || value('rx-diluent-ml')) && value('rx-route') === 'IV' ? { diluent: value('rx-diluent') || null, diluentMl: value('rx-diluent-ml') ? Number(value('rx-diluent-ml')) : null } : {}), ...(value('rx-dose-count') && !app.dialog.querySelector('#rx-times-field')?.hidden ? { doseCount: Number(value('rx-dose-count')) } : {}), ...(end ? { endAt: end } : {}), ...(app.dialog.querySelector('#rx-own-supply')?.checked ? { ownSupply: true } : {}), ...(timing === 'interval' ? { timesFromStart: true } : {}),
    ...(timing === 'first' ? { firstDoseNow: true } : {}),
    ...(timing && app.dialog.querySelector('.field:not([hidden]) > #rx-first-amount') && value('rx-first-amount') ? { firstDose: value('rx-first-amount') } : {}),
    ...(value('rx-start-condition') ? { startCondition: value('rx-start-condition') } : {}),
    ...(value('rx-nursing') ? { nursingInstructions: value('rx-nursing') } : {}),
    ...(timing && app.dialog.querySelector('#rx-weekdays:not([hidden]) [name="rx-weekday"]:checked') ? { weekdays: [...app.dialog.querySelectorAll('[name="rx-weekday"]:checked')].map(input => Number(input.value)) } : {}),
    ...(value('rx-hold-measure') ? { holdParameter: { measure: value('rx-hold-measure'), below: decimal(value('rx-hold-below')) } } : {}),
    ...(value('rx-repeat-count') && value('rx-frequency') === 'Once' ? { repeat: { count: Number(value('rx-repeat-count')), afterMinutes: Number(value('rx-repeat-after')), criterion: value('rx-repeat-if') } } : {}), ...(app.dialog.querySelector('#rx-form')?.dataset.switchFrom ? { switchFrom: app.dialog.querySelector('#rx-form').dataset.switchFrom } : {}), ...(verbal ? { orderedById: value('rx-ordered-by'), mode: value('rx-verbal-mode'), ...(receivedAt ? { receivedAt } : {}), ...(readBack ? { readBack: readBack === 'confirmed' } : {}) } : {}) };
}
// Check in submission order, as each imported prescription can affect the next one.
export function showImportSupport(form, selected) {
  const record = app.record(), medications = [...record.medications];
  const context = { config: config(), reactions: record.adverseReactions || [] };
  const warnings = [], restricted = [], needsReason = [];
  for (const { id, item, body } of selected) {
    const alerts = decisionSupport(body, { ...record, medications }, context);
    for (const alert of alerts.filter(requiresWarningOverride)) {
      warnings.push(`<li class="mc-alert-${alert.severity}"><strong>${r(item.name)}</strong> · ${h(alertText(alert))}</li>`);
    }
    if (drugInfo(body.drugId, context.config)?.restricted) {
      const approval = advanceApproval(record, { ...body, encounterId: activeEncounter(record)?.id ?? record.encounters[0]?.id, authorId: user().id });
      restricted.push(r(item.name) + (approval ? ' · ' + authorizationLabel(approval) : ''));
      if (!approval) needsReason.push(item);
    }
    medications.push({ ...body, id, name: item.name, status: 'Active', start: getDemoNow() });
  }
  for (const [id, messages] of [['import-override', warnings], ['import-justification', needsReason], ['import-end', restricted]]) {
    const input = form.querySelector('#' + id);
    input.disabled = input.closest('label').hidden = !messages.length;
  }
  const support = form.querySelector('#import-support');
  support.hidden = !warnings.length && !restricted.length;
  support.innerHTML = `${warnings.length ? `<ul class="mc-alerts">${warnings.join('')}</ul>` : ''}${restricted.length ? `<strong>${h(t('Restricted medicine'))}</strong> · ${restricted.join(', ')}` : ''}`;
}

// Decision support and register data for the medicine chosen in the form.
export function showSupport(draft, replacing) {
  if (draft) {
    // An empty as-needed limit takes the default shown as its placeholder.
    for (const [id, number] of [['rx-prn-interval', draft.minimumIntervalHours], ['rx-prn-max', draft.maximumDailyMg]]) { const input = app.dialog.querySelector('#' + id); if (input) input.placeholder = number ? app.num(number) : ''; }
  }
  const box = app.dialog.querySelector('#rx-support');
  if (!box) return;
  if (!draft) { box.innerHTML = ''; return; }
  const form = app.dialog.querySelector('#rx-form'), switching = app.record().medications.find(item => item.id === form?.dataset.switchFrom);
  // During a switch the current medicine ends when the new one starts, so the two are not checked against each other.
  const record = switching ? { ...app.record(), medications: app.record().medications.filter(item => item !== switching) } : app.record(), info = drugInfo(draft.drugId, config()), renal = renalFunction(record);
  const authorization = info?.restricted && advanceApproval(record, { ...draft, authorId: value('rx-ordered-by') || user().id, encounterId: value('rx-encounter') });
  const alerts = decisionSupport(draft, record, { config: config(), replacingId: replacing?.id, reactions: record.adverseReactions || [] })
    .filter(alert => !authorization || alert.kind !== 'approval');
  const switchable = !replacing && form?.dataset.verbal !== 'true';
  for (const [id, show] of [['rx-support-override', alerts.some(alert => !alert.home && requiresWarningOverride(alert))], ['rx-approval-reason', info?.restricted], ['rx-infuse-over', draft.route === 'IV' && !draft.infusion], ['rx-diluent', draft.route === 'IV' && !draft.infusion], ['rx-diluent-ml', draft.route === 'IV' && !draft.infusion], ['rx-dose-count', Boolean(draft.times?.length)], ['rx-repeat-count', draft.frequency === 'Once'], ['rx-repeat-after', draft.frequency === 'Once'], ['rx-repeat-if', draft.frequency === 'Once']]) {
    const input = app.dialog.querySelector('#' + id);
    if (input) input.closest('.field').hidden = !show || (id === 'rx-approval-reason' && Boolean(authorization));
  }
  const renalLine = renal ? t(renal.calculated ? 'eGFR {egfr} mL/min/1.73 m², calculated from creatinine {creatinine} µmol/L (CKD-EPI 2021) · {time}' : 'eGFR {egfr} mL/min/1.73 m² · {time}', { egfr: renal.egfr, creatinine: renal.creatinine, time: app.stamp(renal.time) }) : t('No eGFR or creatinine result recorded.');
  box.innerHTML = `${authorization ? `<p class="mc-ok">${authorizationLabel(authorization)} · ${h(authorization.reason)}</p>` : ''}<div class="mc-support-head"><strong>${h(t('Decision support'))}</strong><span class="small muted">${h(renalLine)}</span></div>${alerts.length ? `<ul class="mc-alerts">${alerts.map(alert => `<li class="mc-alert-${alert.severity}"><strong>${h(alertLabel(alert))}:</strong> ${h(alertText(alert))} <span class="muted">· ${h(t(alert.source))}</span>${alert.suggestion ? ` <button type="button" class="secondary-button" data-mc-adjust="${h(JSON.stringify(alert.suggestion))}">${h(t('Apply recommendation'))}</button>` : ''}${alert.switchFrom && switchable ? ` <button type="button" class="secondary-button" data-mc-switch="${h(alert.switchFrom.medicationId)}" data-at="${h(alert.switchFrom.at)}">${h(t('Stop {current} and start {new} at the next due time of {current} ({time})', { current: recordText(alert.params.medicine), new: recordText(draft.name), time: app.stamp(alert.switchFrom.at) }))}</button>` : ''}${alert.reference ? ` · <a href="${h(alert.reference.url)}" target="_blank" rel="noopener noreferrer">${h(t(alert.reference.label))}</a>` : ''}</li>`).join('')}</ul>` : `<p class="small muted">${h(t('No interactions, duplicate ingredients or dose adjustments found.'))}</p>`}${switching ? `<p class="small mc-ok">${h(t('{current} stops at {time}, when {new} starts.', { current: recordText(switching.name), new: recordText(draft.name), time: app.stamp(switching && draft.startAt ? draft.startAt : getDemoNow()) }))}</p>` : ''}${info ? `<p class="small muted">ATC ${h(info.atc)} · ${h(info.ingredients.map(name => t(name)).join(', '))} · ${h(t(info.inStock ? 'Ward stock' : 'Ordered from pharmacy'))}</p>${productBrowser(info.atc)}` : ''}`;
}
// Search results: ward stock first, with stock and restriction shown.
export function rankByStock(matches) {
  const stock = drug => drugInfo(drug.id, config())?.inStock ? 0 : 1;
  return matches.toSorted((a, b) => stock(a.drug) - stock(b.drug));
}
export function stockNote(drug) {
  const info = drugInfo(drug.id, config());
  if (!info) return '';
  const out = outOfStock(app.record(), drug.id, app.state.teamwork?.stock), names = out?.replacements.map(id => recordText(formulary.find(item => item.id === id).name)).join(', ');
  return ` · ${h(t(info.inStock ? 'Ward stock' : 'Ordered from pharmacy'))}${info.restricted ? ' · ' + h(t('Restricted')) : ''}${out ? ' · ' + h(t('Out of department stock.')) + (names ? ' ' + h(t('Replacement in stock: {list}', { list: names })) : '') : ''}`;
}

// ---------------------------------------------------------------- dose dialog
export function doseExtras(medication) {
  const info = drugInfo(medication.drugId, config()), instructions = administrationInstructions(info, medication.route);
  // SIM12 3N1: late documentation of a dose another nurse gave.
  const givenBy = staffPicker('dose-given-by', 'Given by (if someone else gave it)', people().filter(person => person.id !== user().id && canAdminister(person)).toSorted((a, b) => (b.wardId === user().wardId) - (a.wardId === user().wardId)), null);
  const conditionCheck = medication.startCondition ? `<div id="dose-condition-check" class="stack"><label class="check-row"><input type="checkbox" id="dose-condition-met"/> ${h(t('Condition met'))}</label>${field('Supporting details', '<input id="dose-condition-evidence" autocomplete="off"/>')}</div>` : '';
  return `${conditionCheck}${medication.repeat ? `<p class="small mc-note">${h(repeatRule(medication))}</p>` : ''}${doseChecks(medication)}${administrationFields(medication, true, true)}${info?.batch ? field('Batch number', '<input id="dose-batch" maxlength="30" autocomplete="off" required/>') : ''}${injectedRoute(medication.route) ? field('Injection site (optional)', select('dose-site', 'Injection site', [['', ''], ...injectionSites.map(site => [site, h(t(site))])], '')) : ''}${givenBy}${painScored(medication.drugId) ? field('Pain score before the dose (0–10, optional)', '<input type="number" min="0" max="10" step="1" id="dose-pain"/>') : ''}${info?.controlled ? controlledQuantity(medication.dose) : ''}${instructions ? `<div class="mc-note"><strong>${h(t('Administration instructions'))}</strong><p class="small">${h(t(instructions))}</p></div>` : ''}${info ? `${scanField('dose-scan', 'Scan package (optional)', { placeholder: 'Scan or type the GTIN', attributes: `aria-label="${h(t('Package barcode'))}"` })}<p id="dose-scan-result" class="small" aria-live="polite"></p>` : ''}`;
}
// SIM17 2g: a controlled dose is entered in the prescribed unit (45 mcg); the register keeps mg, so mcg is converted on save.
export function controlledQuantity(dose) {
  const [, amount, unit] = String(dose).replace(',', '.').match(/^([\d.]+)\s*(mcg|mg|g)\b/) || [];
  const mcg = unit === 'mcg', mg = Number(amount) * (unit === 'g' ? 1000 : 1);
  const hint = mcg ? `<p class="small muted">${r(dose)} = ${h((Number(amount) / 1000).toLocaleString(localeTag(), { maximumFractionDigits: 6 }))} mg</p>` : '';
  return field(mcg ? 'Quantity given (mcg)' : 'Quantity given (mg)', `<input ${decimalInput} id="dose-quantity" data-per-mg="${mcg ? 1000 : 1}" value="${amount ? h(mcg ? Number(amount) : mg) : ''}"/>`) + hint;
}
// What to check before giving: latest values (flagged below a hold limit), the hold parameter, nil by mouth for an oral dose,
// the correction scale with the glucose it needs, and the end of a short IV infusion.
function latestValuesHtml(medication) {
  const values = latestValues(app.record(), medication);
  return values.length ? `<ul class="mc-list">${values.map(item => `<li class="small${item.low ? ' mc-bad' : ''}">${h(t(item.label))} ${resultNumber(item.value, item.decimals, app.num)} ${h(item.unit)} · ${app.stamp(item.time)}${item.low ? ' · ' + h(t('below the limit: check before giving')) : ''}</li>`).join('')}</ul>` : '';
}
// SIM12 1N15: before saving, the nurse sees the patient's allergies (flagged when they match this medicine) and a restricted
// medicine's approval: who approves it, and until when it may be given while approval is pending.
// SIM16 0b/2a: "nothing recorded" is not "no known allergies". An allergy history nobody took is a visible warning (not a block)
// when prescribing or giving a medicine.
export const allergyText = patient => realAllergies(patient).map(r).join(', ') || (patient.allergies?.includes(emptyListText.allergies) ? h(t(emptyListText.allergies)) : badge('Allergies not asked: ask the patient or family before a new medicine', 'amber'));
function doseSafety(record, medication) {
  const match = medication.drugId && findAllergy(medication.drugId, record.patient), approval = medication.approval;
  const pending = approval?.status === 'Pending' && t('Restricted medicine awaiting approval by an infectious disease specialist or clinical pharmacist. It may be given until {time}.', { time: app.stamp(new Date(Date.parse(medication.start) + 24 * 3600000).toISOString()) });
  const approved = approval?.status === 'Approved' && t('Restricted medicine approved by {name} · {time}', { name: approval.by, time: app.stamp(approval.at) });
  return `<p class="small ${match ? 'mc-alert-major' : 'mc-note'}" role="note"><strong>${h(t('Allergies'))}:</strong> ${allergyText(record.patient)}${match ? ` · ${h(t('Matches this medicine'))}${medication.allergyOverride ? ': ' + h(t('prescribed with an override ({reason})', { reason: medication.allergyOverride.reason })) : ''}` : ''}</p>${pending || approved ? `<p class="small ${pending ? 'mc-alert-major' : 'mc-ok'}" role="note">${h(pending || approved)}</p>` : ''}`;
}
export function restartFields(medication, dose) {
  const allowed = ['Active', 'Scheduled'].includes(medication.status) && (!medication.end || Date.parse(medication.end) > Date.parse(getDemoNow()));
  return `<div id="dose-restart" class="stack" data-allowed="${allowed}">${allowed ? doseChecks(medication, true) + administrationFields(medication, true, false, dose)
    : `<p class="mc-alert-major" role="note">${h(t('Resume a dose only on a current prescription that is not on hold.'))}</p>`}</div>`;
}
function doseChecks(medication, restarting = false) {
  const record = app.record(), levels = drugLevels(record, medication), values = latestValuesHtml(medication);
  const nilByMouth = medication.route === 'Oral' && isNilByMouth(record, app.state.nursing?.entries);
  const scale = medication.correctionScale ? `<div class="mc-note"><strong>${h(scaleText(medication.correctionScale))}</strong>${field('Capillary glucose (mmol/L)', `<input ${decimalInput} id="dose-glucose" required/>`)}<output id="dose-units" class="small" for="dose-glucose" aria-live="polite"></output></div>` : '';
  const iv = !restarting && medication.route === 'IV' && !medication.infusion ? `${medication.infuseOverMinutes ? `<p class="small">${h(t('Infuse over {minutes} minutes.', { minutes: medication.infuseOverMinutes }))}</p>` : ''}${app.timeField('dose-end', 'Infusion end (optional)', null, 'Infusion end')}` : '';
  return `${doseSafety(record, medication)}${levels.length || values ? `<div class="mc-note"><strong>${h(t('Latest values'))}</strong>${levels.length ? `<p class="small">${levels.map(result => h(levelText(result))).join('<br>')}</p>` : ''}${values}</div>` : ''}${medication.holdParameter ? `<p class="small mc-note"><strong>${h(holdText(medication.holdParameter))}</strong></p>` : ''}${nilByMouth ? `<p class="mc-alert-major small" role="note">${h(t('Nil by mouth: check before giving an oral medicine.'))}</p>` : ''}${scale}${iv}`;
}
// The units the correction scale gives for the glucose typed in the dose dialog.
function showCorrectionDose(input) {
  const medication = app.record().medications.find(item => item.id === app.dialog.querySelector('#dose-form')?.dataset.doseMed), out = app.dialog.querySelector('#dose-units');
  if (!medication?.correctionScale || !out) return;
  if (!input.value.trim()) { out.textContent = ''; return; }
  try { const units = correctionDose(medication, decimal(input.value)); out.textContent = units ? t('Give {units} IU.', { units }) : t('No insulin is due at this glucose on the correction scale. Record the dose as skipped.'); out.className = units ? 'small mc-ok' : 'small mc-bad'; }
  catch (error) { out.textContent = t(error.message); out.className = 'small mc-bad'; }
}
export function effectFields(dose) {
  return `<div class="mc-note">${dose.effect ? h(dose.effect.text) : ''}${field('Effect evaluation', '<textarea id="mc-dose-effect" maxlength="500"></textarea>')}<button type="button" class="secondary-button" data-mc-effect="${h(dose.id)}">${h(t('Save effect evaluation'))}</button></div>`;
}
export function infusionProtocolFields(medication) {
  const protocol = titrationProtocols[medication.infusion?.protocol];
  if (!protocol) return drugInfo(medication.drugId, config())?.controlled ? field('Administered quantity at stop (mg)', `<input ${decimalInput} id="infusion-quantity"/>`) : '';
  return `<div class="mc-note"><strong>${h(t('Titration protocol (demo)'))}</strong><a href="${h(protocol.reference)}" target="_blank" rel="noopener">${h(t('Source'))}</a><table><thead><tr><th>${h(t(protocol.label))}</th><th>${h(t(protocol.delta ? 'Rate change ({unit})' : 'Rate ({unit})', { unit: medication.infusion.unit }))}</th></tr></thead><tbody>${protocol.bands.map(([upper, rate], index) => `<tr><td>${upper === Infinity ? `> ${app.num(protocol.bands[index - 1][0])}` : `≤ ${app.num(upper)}`}</td><td>${rate === null || rate === 0 && !protocol.delta ? h(t('Stop and review')) : h(`${protocol.delta && rate > 0 ? '+' : ''}${app.num(rate)} ${medication.infusion.unit}`)}</td></tr>`).join('')}</tbody></table><p>${h(t('Next check after {hours} hours', { hours: protocol.nextHours }))}</p></div>${field(protocol.label, `<input ${decimalInput} id="infusion-measured"/>`)}`;
}
// SIM14 3K7: documenting a dose another nurse gave ("Given by"), the recorder may name themselves as its second checker.
export function administrationFields(medication, band = true, self = false, restarting = null) {
  const { wristband, second: high } = bedsideChecks(medication, config(), restarting);
  return `${band ? scanField('dose-wristband', wristband ? 'Wristband scan' : 'Wristband scan (optional)', { placeholder: 'Scan or type the record number' }) : ''}${high || !medication ? secondCheckField('dose-second', high ? 'Second checker (required)' : 'Second checker (optional)', people().filter(person => (self || person.id !== user().id) && canAdminister(person)).toSorted((a, b) => (b.wardId === user().wardId) - (a.wardId === user().wardId))) + (high ? `<p class="small muted">${h(t('The second nurse or doctor checks the medicine, dose and patient with you at the bedside and confirms here. They do not need to sign in separately.'))}</p>` : '') : ''}`;
}
export function administrationValues() {
  const condition = app.dialog.querySelector('#dose-condition-met');
  const given = (app.dialog.querySelector('#dose-action')?.value ?? 'given') === 'given';
  // Catch a missing checker password at the field; the signed-in user checks only a dose someone else gave.
  const second = value('dose-second'), recorder = second === user().id && given && value('dose-given-by');
  if (second === user().id && !recorder) { app.dialog.querySelector('#dose-second')?.focus(); throw new Error('Choose the second checker: a different nurse or doctor who checks this dose with you.'); }
  if (second && !recorder && !secondCheckConfirmed('dose-second')) { app.dialog.querySelector('#dose-second-card, [data-second-check="dose-second"] button:not([disabled]), #dose-second-password')?.focus(); throw new Error('The second checker confirms their identity in this dialog.'); }
  return { ...(condition && given ? { conditionMet: condition.checked, conditionEvidence: value('dose-condition-evidence') } : {}),
    ...(value('dose-pain') ? { painScore: Number(value('dose-pain')) } : {}), ...(value('dose-quantity') ? { quantity: decimal(value('dose-quantity')) / Number(app.dialog.querySelector('#dose-quantity').dataset.perMg || 1) } : {}), ...(value('dose-wristband') ? { wristband: value('dose-wristband') } : {}), ...secondCheckValues('dose-second'), ...(value('dose-glucose') ? { glucose: decimal(value('dose-glucose')) } : {}), ...(value('dose-site') ? { site: value('dose-site') } : {}), ...(value('dose-batch') ? { batch: value('dose-batch') } : {}), ...(value('dose-given-by') && given ? { givenById: value('dose-given-by') } : {}), ...(app.dialog.querySelector('#dose-end') && app.readInputTime('#dose-end') ? { endTime: app.readInputTime('#dose-end') } : {}) };
}
// SIM13 4N7: one reason (the code) with optional details, not two fields both called a reason.
export const doseReasons = () => field('Reason', select('dose-reason-code', 'Reason', ['', ...doseReasonCodes].map(item => [item, h(t(item || 'Choose'))]), ''));
export const doseBarcode = () => app.dialog.querySelector('#dose-scan')?.value.trim() || '';
function checkDoseScan(input) {
  const medication = app.record().medications.find(item => item.id === app.dialog.querySelector('#dose-form')?.dataset.doseMed), out = app.dialog.querySelector('#dose-scan-result');
  if (!medication || !out) return;
  if (!input.value.trim()) { out.textContent = ''; return; }
  try { checkScan(medication, input.value); out.textContent = t('Package matches {medicine} {route}.', { medicine: recordText(medication.name), route: t(medication.route) }); out.className = 'small mc-ok'; }
  catch (error) { out.textContent = scannedGtin(input.value) ? t(error.message) : t('The barcode could not be read.'); out.className = 'small mc-bad'; }
}

// ---------------------------------------------------------------- doctor's tasks
function countersignDetails(record, item) {
  const order = item.verbalOrder;
  const visit = record.encounters?.find(visit => visit.id === item.encounterId);
  const source = [
    order.mode && h(t(order.mode)),
    order.recordedBy && h(t('recorded by {name}', { name: order.recordedBy })),
    order.recordedAt && app.stamp(order.recordedAt),
  ].filter(Boolean).join(' · ');
  const encounter = visit ? [r(visit.label || encounterLabels[visit.type]), app.stamp(visit.start)].join(' · ') : h(item.encounterId || '');
  const instructions = [
    item.times?.length && h(item.times.join(', ')), item.indication && h(item.indication),
    item.repeat && h(repeatRule(item)), item.stopReason && h(item.stopReason),
  ].filter(Boolean).join(' · ');
  return [encounter, source, verbalOrderReceipt(order), instructions, nurseNote(item)].filter(Boolean).join('<br>');
}

export function medicationTasks() {
  const me = user();
  if (app.state.role !== 'clinician' || !canPrescribe(me)) return '';
  const needsSignature = item => item.verbalOrder && !item.verbalOrder.countersignedAt && item.verbalOrder.orderedById === me.id;
  const needsApproval = item => item.approval?.status === 'Pending' && isCurrentMedication(item) && isInfectionSpecialist(me) && item.authorId !== me.id;
  const items = app.records().flatMap(record => record.medications
    .filter(item => needsSignature(item) || needsApproval(item))
    .map(item => ({ record, item, countersign: needsSignature(item) })));
  const interventions = app.records().flatMap(record => (record.pharmacyInterventions || []).filter(item => item.assignedTo === me.id && item.status === 'Pending' && !staleReview(record, item)).map(item => `<article class="work-task"><div><strong>${h(t('Pharmacist intervention'))}</strong><p><button class="source-link" data-patient="${h(record.patient.id)}">${h(record.patient.name)}</button> · ${r(record.medications.find(medication => medication.id === item.medicationId)?.name || '')}</p><p>${h(item.message)}</p></div><div class="work-task-actions"><button class="secondary-button" data-mc-response="${h(item.id)}">${h(t('Respond'))}</button></div></article>`)).join('');
  if (!items.length && !interventions) return '';
  return `${interventions}<section class="panel"><div class="panel-header"><div><h2>${h(t('Medication orders to review'))}</h2><p>${h(t('Verbal orders to countersign and restricted medicines to approve'))}</p></div><span class="badge amber">${items.length}</span></div><div class="work-task-list">${items.map(({ record, item, countersign }) => `<article class="work-task"><div><strong>${!isCurrentMedication(item) ? r(item.status) + ' · ' : ''}${r(item.name)} ${doseSummary(item)} · ${r(item.route)} · ${h(medicationFrequency(item))}</strong><p><button class="source-link" data-patient="${h(record.patient.id)}">${h(record.patient.name)}</button> · ${h(item.author)} · ${app.stamp(item.start)}</p><p class="small muted">${h(t(countersign ? 'Verbal order to countersign' : 'Restricted medicine waiting for approval'))}${countersign ? '<br>' + countersignDetails(record, item) : ''}</p></div><div class="work-task-actions">${countersign ? `<button class="secondary-button" data-mc-countersign="${h(item.id)}">${h(t('Countersign'))}</button>` : `<button class="secondary-button" data-mc-reject="${h(item.id)}">${h(t('Reject'))}</button><button class="secondary-button" data-mc-approve="${h(item.id)}">${h(t('Approve'))}</button>`}</div></article>`).join('')}</div></section>`;
}

// ---------------------------------------------------------------- Medicines work area
const tabs = [['report', 'Medication report', 'chart'], ['pharmacy', 'Pharmacy orders', 'send'], ['formulary', 'Formulary', 'pill'], ['settings', 'Chart settings', 'settings'], ['controlled', 'Controlled drug register', 'key']];
// Tabs by role: the hospital-wide report for pharmacy and infection specialists, chart settings for department heads,
// the controlled drug register for ward nurses and pharmacists; heads and administrators see every tab.
export function medicinesTabShown(id, me) {
  const role = me?.role, infection = me?.specialty === 'Infectious diseases';
  return isAdmin(me) || Boolean(me?.headOf) || { report: role === 'pharmacist' || infection, pharmacy: ['pharmacist', 'nurse'].includes(role) || infection, formulary: true, settings: false, controlled: ['pharmacist', 'nurse'].includes(role) }[id] === true;
}
export function medicinesWorkspace() {
  const settings = view(), shown = tabs.filter(([id]) => medicinesTabShown(id, user()));
  const cover = user().role === 'pharmacist' && user().wardCover?.wardId;
  if (cover !== settings.cover && (cover || settings.cover)) {
    settings.cover = cover;
    settings.ward = wardById(cover)?.label || 'all';
  }
  if (!shown.some(([id]) => id === settings.tab)) settings.tab = shown[0][0];
  const body = { report: reportView, pharmacy: pharmacyView, formulary: formularyView, settings: settingsView, controlled: controlledView }[settings.tab]();
  return pageHeading(h(t('Medicine management')), viewTabs('mc-tab', shown, settings.tab, 'Medicines views')) + body;
}
function reportView() {
  const settings = view(), wards = [...new Set(app.records().filter(record => record.patient.location?.setting === 'Inpatient').map(record => record.patient.location.ward))];
  // Each department with inpatients, then its wards; a ward outside the structure comes last.
  const scopes = departments.flatMap(unit => {
    const own = wards.filter(ward => unit.wards.some(item => locatedIn(ward, item)));
    return own.length ? [[`unit:${unit.id}`, h(t('{department} · all wards', { department: recordText(unit.label) }))], ...own.map(ward => [ward, r(ward)])] : [];
  });
  const scopeOptions = [['all', h(t('All wards'))], ...scopes, ...wards.filter(ward => !scopes.some(([id]) => id === ward)).map(ward => [ward, r(ward)])];
  let report, error = '';
  try { report = medicationReport(app.records(), settings); } catch (problem) { error = problem.message; }
  const controls = `<div class="row wrap mc-controls">${field('Department or ward', searchableSelect('mc-ward', 'Department or ward', scopeOptions, settings.ward))}${field('Period start', `<input type="date" id="mc-from" aria-label="${h(t('Period start'))}" value="${h(settings.from)}"/>`)}${field('Period end', `<input type="date" id="mc-to" aria-label="${h(t('Period end'))}" value="${h(settings.to)}"/>`)}<button class="secondary-button" data-mc="print-page">${h(t('Print'))}</button></div>`;
  if (!report) return `${controls}<p class="dialog-error">${h(t(error))}</p>`;
  const rows = report.rows.map(row => `<tr class="mc-group-${row.group}"><td>${r(row.name)}</td><td>${h(row.atc)}</td><td>${row.patients}</td><td>${row.given}</td><td>${row.skipped}</td><td>${row.held}</td><td>${row.missed}</td><td>${row.amountMg ? h(row.amountMg >= 1000 ? `${row.amountMg / 1000} g` : `${row.amountMg} mg`) : row.volumeMl ? h(`${row.volumeMl} mL`) : '–'}</td></tr>`).join('');
  // One row per patient, by ward and oldest dose; the count opens the medication chart on the day of the oldest dose to record it.
  const missed = Object.values(Object.groupBy(report.missed, item => item.patientId)).toSorted((a, b) => a[0].ward.localeCompare(b[0].ward) || Date.parse(a[0].plannedAt) - Date.parse(b[0].plannedAt)).map(doses => {
    const medicines = [...Map.groupBy(doses, item => `${item.name}|${item.dose}`).values()].map(list => `${r(list[0].name)} ${r(list[0].dose)}${list.length > 1 ? ` ×${list.length}` : ''}`).join(', ');
    return `<tr><td>${r(doses[0].ward)}</td><td><button class="source-link" data-patient="${h(doses[0].patientId)}">${h(doses[0].patient)}</button></td><td><button class="dose-chip missed" data-missed-doses="${h(doses[0].patientId)}" data-missed-date="${h(tallinnDate(doses[0].plannedAt))}">${h(missedDoseLabel(doses.length))}</button></td><td>${medicines}</td><td>${app.stamp(doses[0].plannedAt)}</td></tr>`;
  }).join('');
  return `${controls}<section class="panel"><div class="panel-header"><div><h2>${h(t('Doses not recorded'))}</h2><p>${h(t('Doses of current orders past their time without an entry'))}</p></div><span class="badge ${report.missed.length ? 'amber' : 'neutral'}">${report.missed.length}</span></div>${missed ? `<div class="table-scroll"><table class="mc-table"><thead><tr>${['Ward', 'Patient', 'Not recorded', 'Medicines', 'Oldest dose'].map(label => `<th scope="col">${h(t(label))}</th>`).join('')}</tr></thead><tbody>${missed}</tbody></table></div>` : `<div class="panel-body"><p class="empty">${h(t('Every planned dose has an entry.'))}</p></div>`}</section>
  <section class="panel"><div class="panel-header"><div><h2>${h(t('Administrations and consumption'))}</h2><p>${h(t('{patients} inpatients · {days} days · given {given}, skipped {skipped}, held {held}, not recorded {missed}', { patients: report.patients, days: report.days, ...report.totals }))}</p></div></div><div class="table-scroll"><table class="mc-table"><thead><tr>${['Medicine', 'ATC', 'Patients', 'Given', 'Skipped', 'Held', 'Not recorded', 'Amount given'].map(label => `<th scope="col">${h(t(label))}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="8" class="empty">${h(t('No administrations in this period.'))}</td></tr>`}</tbody></table></div></section>
  <section class="panel"><div class="panel-header"><div><h2>${h(t('Antimicrobial use'))}</h2><p>${h(t('Days of therapy per patient and medicine'))}</p></div></div><div class="table-scroll"><table class="mc-table"><thead><tr>${['Patient', 'Medicine', 'ATC', 'Days of therapy', 'Doses given'].map(label => `<th scope="col">${h(t(label))}</th>`).join('')}</tr></thead><tbody>${report.antimicrobials.map(item => `<tr><td>${h(item.patient)}</td><td>${r(item.name)}</td><td>${h(item.atc)}</td><td>${item.days}</td><td>${item.doses}</td></tr>`).join('') || `<tr><td colspan="5" class="empty">${h(t('No antimicrobials given in this period.'))}</td></tr>`}</tbody></table></div></section>`;
}
function controlledView() {
  const rows = app.records().flatMap(record => record.medications.filter(item => drugInfo(item.drugId, config())?.controlled).map(medication => {
    const entries = (record.controlledDrugEntries || []).filter(item => item.medicationId === medication.id), amount = action => entries.filter(item => item.action === action).reduce((sum, item) => sum + item.quantity, 0);
    const given = (record.doseRecords || []).filter(item => item.medicationId === medication.id && item.action === 'given').reduce((sum, item) => sum + (item.quantity || parseFloat(item.prescribedDose || medication.dose)), 0) + (record.infusionEvents || []).filter(item => item.medicationId === medication.id).reduce((sum, item) => sum + (item.quantity || 0), 0);
    // Each movement with its time, recorder and independent co-confirmer.
    const movements = entries.length ? `<details><summary>${h(t('Movements ({count})', { count: entries.length }))}</summary>${entries.map(item => `<p class="small">${app.stamp(item.at)} · ${h(t(item.action))} ${app.num(item.quantity)} mg · ${h(item.by)}${item.secondBy ? ` · ${h(t('Confirmed by {name}', { name: item.secondBy }))}` : ''} · ${r(item.reason)}</p>`).join('')}</details>` : '';
    return `<tr><td>${r(record.patient.location?.ward || '')}</td><td>${h(record.patient.name)}</td><td>${r(medication.name)}${movements}</td><td>${app.num(amount('Issued'))}</td><td>${app.num(given)}</td><td>${app.num(amount('Returned'))}</td><td>${app.num(amount('Destroyed'))}</td><td>${app.num(amount('Issued') - given - amount('Returned') - amount('Destroyed'))}</td><td><button class="secondary-button" data-mc-controlled="${h(medication.id)}">${h(t('Record movement'))}</button></td></tr>`;
  })).join('');
  return `<section class="panel"><div class="panel-header"><h2>${h(t('Controlled drug register'))}</h2></div><div class="table-scroll"><table><thead><tr>${['Ward', 'Patient', 'Medicine', 'Issued (mg)', 'Administered (mg)', 'Returned (mg)', 'Destroyed (mg)', 'Balance (mg)', ''].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div></section>`;
}
function pharmacyView() {
  const me = user();
  // Verifications of today stay listed so they can be undone; high-risk medicines come first.
  const highRisk = item => Boolean(drugInfo(item.drugId, config())?.highRisk);
  const cover = me.role === 'pharmacist' && wardById(me.wardCover?.wardId);
  const patients = cover ? app.records().filter(record => record.patient.location?.ward === cover.label) : app.records();
  const items = patients.flatMap(record => record.medications.filter(item => isCurrentMedication(item) && (!item.pharmacistVerified || tallinnDate(item.pharmacistVerified.at) === tallinnDate(getDemoNow()) || item.approval?.status === 'Pending' || (item.supply && item.supply.status !== 'Supplied'))).map(item => ({ record, item })))
    .toSorted((a, b) => Number(highRisk(b.item)) - Number(highRisk(a.item)));
  const flags = (record, item) => [highRisk(item) ? badge('High-risk medicine', 'news-high') : '', ...(record.pharmacyInterventions || []).filter(entry => entry.medicationId === item.id).map(entry => badge(entry.status === 'Pending' ? 'Intervention sent' : `Intervention ${entry.status.toLowerCase()}`, 'amber') + (entry.reason ? ` <span class="small">${h(entry.respondedBy || '')}: ${h(entry.reason)}</span>` : '')), item.pharmacistVerified ? badge('Pharmacist verified', 'teal') : ''].join(' ');
  const actions = item => [
    me?.role === 'pharmacist' ? `${item.pharmacistVerified ? `<button class="secondary-button" data-mc-unverify="${h(item.id)}">${h(t('Undo verification'))}</button>` : `<button class="secondary-button" data-mc-verify="${h(item.id)}">${h(t('Verify'))}</button>`}${addButton('Add recommendation', `data-mc-intervene="${h(item.id)}"`)}` : '',
    item.approval?.status === 'Pending' && (me?.role === 'pharmacist' || me?.specialty === 'Infectious diseases') && me.id !== item.authorId ? `<button class="secondary-button" data-mc-reject="${h(item.id)}">${h(t('Reject'))}</button><button class="secondary-button" data-mc-approve="${h(item.id)}">${h(t('Approve'))}</button>` : '',
    item.supply?.status === 'Ordered' && canAdminister(me) ? `<button class="secondary-button" data-mc-supply="${h(item.id)}" data-status="Compounding">${h(t('Compounding'))}</button>` : '',
    ['Ordered', 'Compounding'].includes(item.supply?.status) && canAdminister(me) ? `<button class="secondary-button" data-mc-supply="${h(item.id)}" data-status="Supplied">${h(t('Supplied'))}</button>` : '',
  ].join('');
  return `<section class="panel"><div class="panel-header"><div><h2>${h(t('Pharmacy orders'))}${cover ? ' · ' + r(cover.label) : ''}</h2></div><span class="badge neutral">${items.length}</span></div><div class="work-task-list">${items.map(({ record, item }) => `<article class="work-task"><div><strong>${r(item.name)} ${doseSummary(item)} · ${r(item.route)} · ${h(medicationFrequency(item))}</strong><p><button class="source-link" data-patient="${h(record.patient.id)}">${h(record.patient.name)}</button> · ${r(record.patient.location.ward || record.patient.location.clinic)} · ${r(item.author)} · ${app.stamp(item.start)}</p><p class="small">${item.supply || item.approval?.status === 'Pending' ? badge(item.supply?.status || 'Pending approval', 'amber') : ''} ${flags(record, item)} ${h(register[item.drugId]?.nomenclature || '')}</p></div><div class="work-task-actions">${actions(item)}</div></article>`).join('') || `<p class="empty">${h(t('No open pharmacy orders.'))}</p>`}</div></section>`;
}
// The pharmacist sees the order, its decision support and any override before confirming the verification.
function verifyDialog(id) {
  const record = app.records().find(entry => entry.medications.some(item => item.id === id)), item = record?.medications.find(entry => entry.id === id);
  if (!item) return;
  const alerts = decisionSupport(item, record, { config: config(), replacingId: item.id, reactions: record.adverseReactions || [] });
  const list = alerts.length ? `<ul class="mc-alerts">${alerts.map(alert => `<li class="mc-alert-${alert.severity}"><strong>${h(alertLabel(alert))}:</strong> ${h(alertText(alert))} <span class="muted">· ${h(t(alert.source))}</span></li>`).join('')}</ul>` : `<p class="small muted">${h(t('No interactions, duplicate ingredients or dose adjustments found.'))}</p>`;
  const override = item.supportOverride ? `<p class="small">${h(t('Warning override reason'))}: ${h(item.supportOverride.reason)} · ${h(item.supportOverride.by)}</p>` : '';
  app.openDialog('Verify prescription', `${app.patientIdentity(record.patient)}<p><strong>${r(item.name)} ${doseSummary(item)} · ${r(item.route)} · ${item.infusion ? '' : h(medicationFrequency(item))}</strong></p><p class="small">${r(item.author)} · ${app.stamp(item.start)}${item.indication ? ' · ' + r(item.indication) : ''}${drugInfo(item.drugId, config())?.highRisk ? ' · ' + badge('High-risk medicine', 'news-high') : ''}</p><div class="mc-support"><strong>${h(t('Decision support'))}</strong>${list}${override}</div>${recentAdministrations(record)}${errorBox('mc-error')}`, `${cancel()}<button class="primary-button" data-mc-verify-confirm="${h(item.id)}">${h(t('Verify'))}</button>`, 'Pharmacy orders');
}
function formularyView() {
  const settings = view(), cfg = config();
  const forms = [...new Set(formulary.flatMap(drug => drug.products.map(product => product.form)))], routes = [...new Set(formulary.flatMap(drug => drug.products.map(product => product.route)))];
  const matches = rankByStock(searchFormulary(settings.query, formulary, drug => [drug.name, recordText(drug.name)])).filter(({ drug }) => (!settings.group || groupOf(drug.id) === settings.group) && (!settings.route || drug.products.some(product => product.route === settings.route || product.form === settings.route)));
  const admin = isAdmin(user());
  // The labels caption each value when a narrow screen stacks the row (.mc-formulary).
  const columns = ['Medicine', 'ATC', 'Active ingredients', 'Routes and forms', 'Ward stock', 'Restricted', 'Administration instructions', ''], label = index => `data-label="${h(t(columns[index]))}"`;
  return `<section class="panel"><div class="panel-header"><div><h2>${h(t('Formulary'))}</h2><p>${h(t(registerSource))}</p></div></div><div class="panel-body"><div class="row wrap mc-controls">${field('Search', `<input type="search" id="mc-query" aria-label="${h(t('Search'))}" value="${h(settings.query)}" placeholder="${h(t('Name, product, active ingredient or ATC code'))}" autocomplete="off"/>`)}${field('Group', select('mc-group', 'Group', [['', h(t('All groups'))], ...chartGroups.map(([id, label]) => [id, h(t(label))])], settings.group))}${field('Route or form', searchableSelect('mc-route', 'Route or form', [['', h(t('All routes and forms'))], ...routes.map(item => [item, r(item)]), ...forms.map(item => [item, r(item)])], settings.route))}</div>
  ${productBrowser('', settings.query, Boolean(settings.query) && !matches.length, true)}
  <div class="table-scroll mc-formulary"><table class="mc-table"><thead><tr>${columns.map(label => `<th scope="col">${label ? h(t(label)) : ''}</th>`).join('')}</tr></thead><tbody>${matches.map(({ drug }) => { const info = drugInfo(drug.id, cfg); return `<tr class="mc-group-${groupOf(drug.id)}"><td><strong>${r(drug.name)}</strong><br><span class="small muted">${h(info.nomenclature)} · ${h(info.hifCode)}</span>${productToggle(info.atc)}</td><td ${label(1)}>${h(info.atc)}</td><td ${label(2)}>${h(info.ingredients.map(name => t(name)).join(', '))}</td><td ${label(3)}>${drug.products.map(product => `${r(product.route)} · ${r(product.form)} <span class="small muted">GTIN ${h(info.gtin[product.route])}</span>`).join('<br>')}</td><td ${label(4)}>${h(t(info.inStock ? 'Yes' : 'No'))}</td><td ${label(5)}>${h(t(info.restricted ? 'Yes' : 'No'))}</td><td class="small" ${label(6)}>${h(t(info.instructions || '–'))}${lactationNote(info)}</td><td>${admin ? `<button class="text-button" data-mc-drug="${h(drug.id)}">${icon('edit')}${h(t('Edit'))}</button>` : ''}</td></tr>${productRow(info.atc, 8, 'mc-group-' + groupOf(drug.id))}`; }).join('') || `<tr><td colspan="8" class="empty">${h(t('No medicines match. Try a product name, active ingredient or ATC code.'))}</td></tr>`}</tbody></table></div></div></section>`;
}
function settingsView() {
  const admin = isAdmin(user()), department = settingsDepartment(), settings = chartSettingsFor(config(), department), editable = headsDepartment(user(), department);
  const label = departments.find(item => item.id === department)?.label;
  return `<section class="panel"><div class="panel-header"><div><h2>${h(t('Medication chart settings'))}</h2>${admin ? '' : `<p>${h(t('For {department}. The department head or an administrator changes them.', { department: recordText(label) }))}</p>`}</div></div><div class="panel-body"><form id="mc-settings-form" class="note-form">${admin ? field('Department', searchableSelect('mc-department', 'Department', departments.map(item => [item.id, r(item.label)]), department)) : ''}${field('Default view', select('mc-view', 'Default view', chartViews.map(id => [id, h(t(({ list: 'List', day: 'Day', week: 'Week' })[id]))]), settings.view))}${field('Sort order', select('mc-order', 'Sort order', [['atc', h(t('By ATC code'))], ['start', h(t('By start time'))], ['prn', h(t('Regular and as-needed'))]], settings.order))}<label class="check-row"><input type="checkbox" id="mc-grouping" ${settings.group ? 'checked' : ''}/> ${h(t('Group medicines by therapeutic group'))}</label><fieldset class="note-form"><legend>${h(t('Medication round times'))}</legend><p class="small muted">${h(t('Default times of new prescriptions on the department’s wards. Leave empty for the hospital times shown.'))}</p><div class="field-grid three">${roundFrequencies.map(frequency => `<label class="field">${r(frequency)}<input data-round="${h(frequency)}" value="${h(settings.times?.[frequency]?.join(', ') || '')}" placeholder="${h(doseTimes[frequency].join(', '))}" autocomplete="off" spellcheck="false" ${editable ? '' : 'readonly'}/></label>`).join('')}</div></fieldset>${errorBox('mc-settings-error')}${editable ? `<div><button type="submit" class="primary-button">${h(t('Save'))}</button></div>` : ''}</form><div class="row wrap mc-legend">${chartGroups.map(([id, text]) => `<span class="mc-group-label mc-group-${id}">${h(t(text))}</span>`).join('')}</div></div></section>`;
}

// ---------------------------------------------------------------- dialogs
function reactionDialog(medicationId = '') {
  const record = app.record(), meds = record.medications.filter(item => item.drugId && item.status !== 'Entered in error');
  app.openDialog('Record adverse reaction', `<form id="mc-reaction-form" class="note-form">${field('Medicine', searchableSelect('mc-reaction-med', 'Medicine', [...meds.map(item => [`rx:${item.id}`, `${r(item.name)} ${r(item.dose)} · ${r(item.route)}`]), ...formulary.filter(drug => !meds.some(item => item.drugId === drug.id)).map(drug => [`drug:${drug.id}`, r(drug.name)])], medicationId ? `rx:${medicationId}` : ''))}${field('Reaction', `<input id="mc-reaction-text" aria-label="${h(t('Reaction'))}" maxlength="200" placeholder="${h(t('e.g. urticaria, angioedema, nausea'))}"/>`)}<div class="field-grid">${field('Severity', select('mc-reaction-severity', 'Severity', reactionSeverities.map(item => [item, h(t(item))]), 'Moderate'))}${field('Action taken', select('mc-reaction-action', 'Action taken', reactionActions.map(item => [item, h(t(item))]), 'Medicine stopped'))}</div>${app.timeField('mc-reaction-onset', 'Onset', getDemoNow())}<label class="check-row"><input type="checkbox" id="mc-reaction-allergy" checked/> ${h(t('Add to the allergy list'))}</label><label class="check-row"><input type="checkbox" id="mc-reaction-reported"/> ${h(t('Reported to the State Agency of Medicines'))}</label><p class="small"><a href="${adverseReactionLink}" target="_blank" rel="noopener">${h(t('State Agency of Medicines: report a suspected adverse reaction'))}</a></p>${errorBox('mc-error')}</form>`, footer('mc-reaction-form', 'Save'), 'Adverse drug reaction');
}
function saveReaction() {
  try {
    const [kind, id] = value('mc-reaction-med').split(':');
    const body = { patientId: app.state.patientId, ...(kind === 'rx' ? { medicationId: id } : { drugId: id }), reaction: value('mc-reaction-text'), severity: value('mc-reaction-severity'), action: value('mc-reaction-action'), onset: app.readInputTime('#mc-reaction-onset'), addAllergy: app.dialog.querySelector('#mc-reaction-allergy').checked, reported: app.dialog.querySelector('#mc-reaction-reported').checked };
    app.saveChange('adverse-reactions', body, 'Adverse reaction recorded.', { errorId: 'mc-error' });
  } catch (error) { showError(error.message, 'mc-error'); }
}
// With `replacing`, changes that entry in place (dose, frequency, details) instead of stop and add.
export function otherHomeDialog(replacing = null, name = '') {
  const sources = homeSources.filter(source => source !== 'New prescription' || canPrescribe(user()) || replacing?.source === source);
  app.openDialog(replacing ? 'Change home medicine' : 'Other medicine', `<form id="mc-other-form" class="note-form" ${replacing ? `data-replacing="${h(replacing.id)}"` : ''}><p class="small muted">${h(t('Use this option for unlisted medicines and supplements. Choose listed medicines from the search results to check their route, form and interactions.'))}</p>${field('Name', `<input id="mc-other-name" data-suggestions="mc-products" value="${h(name)}" aria-label="${h(t('Name'))}" maxlength="100"/><datalist id="mc-products"></datalist>`)}<div class="field-grid">${field('Category', select('mc-other-category', 'Category', homeCategories.map(item => [item, h(t(item))]), replacing?.category || 'Prescription medicine'))}${field('Route', select('mc-other-route', 'Route', otherRoutes.map(item => [item, h(t(item))]), 'Oral'))}</div><div class="field-grid">${field('Dose', `<input id="mc-other-dose" aria-label="${h(t('Dose'))}" maxlength="60"/>`)}${field('How often', `<input id="mc-other-frequency" aria-label="${h(t('How often'))}" maxlength="60"/>`)}</div>${field('Indication (optional)', `<input id="mc-other-indication" aria-label="${h(t('Indication'))}" maxlength="200"/>`)}${field('Information from', select('mc-other-source', 'Information from', sources.map(item => [item, h(t(item))]), replacing?.source || 'Patient'))}${homeDetailFields(replacing, 'mc-other')}${replacing ? field('Change reason', '<input id="mc-other-change-reason" maxlength="200"/>') : ''}${errorBox('mc-error')}</form>`, footer('mc-other-form', replacing ? 'Save change' : 'Add to list'), 'Home medication list');
  if (!replacing) app.dialog.querySelector('#mc-other-name').focus();
  if (replacing) for (const key of ['name', 'category', 'route', 'dose', 'frequency', 'indication']) { const input = app.dialog.querySelector('#mc-other-' + key); if (replacing[key] && input) input.value = replacing[key]; }
}
function saveOtherHome() {
  const id = app.dialog.querySelector('#mc-other-form').dataset.replacing;
  let details;
  try { details = homeValues('mc-other'); } catch (error) { return showError(error.message, 'mc-error'); }
  const body = { patientId: app.state.patientId, name: value('mc-other-name'), category: value('mc-other-category'), route: value('mc-other-route'), dose: value('mc-other-dose'), frequency: value('mc-other-frequency'), indication: value('mc-other-indication'), source: value('mc-other-source'), ...details, ...(id ? { changeReason: value('mc-other-change-reason') } : {}) };
  app.saveChange(id ? `home-medications/${encodeURIComponent(id)}` : 'home-medications/other', body, t(id ? 'Home medicine changed: {medicine} {dose}.' : 'Home medicine added: {medicine} {dose}.', { medicine: body.name, dose: body.dose }), { errorId: 'mc-error', ...(id ? { method: 'PUT' } : {}) });
}
// The query is saved with its answer, so the import refers to what the user saw.
async function queryCentre() {
  await app.saveChange('medication/prescription-centre', { patientId: app.state.patientId }, 'Prescription centre queried (demo).', { afterSave: () => setTimeout(centreDialog) });
}
function centreDialog() {
  const record = app.record(), query = record.prescriptionCentre;
  if (!query) return;
  const listed = item => (record.homeMedications || []).some(entry => entry.status === 'Taking' && (entry.ePrescription?.id === item.id || entry.name.toLowerCase() === item.name.toLowerCase()));
  app.openDialog('Prescription centre (demo)', `<form id="mc-centre-form" class="note-form">${app.patientIdentity()}<p class="small muted">${h(t('Valid prescriptions for personal code {code}, answered {time} · {id}. Fictional demo data; no national service was contacted.', { code: query.personalCode, time: app.stamp(query.at), id: query.id }))}</p>${query.items.map(item => `<label class="check-row mc-centre-item"><input type="checkbox" name="mc-centre" value="${h(item.id)}" ${listed(item) ? 'disabled' : ''}/> <span><strong>${r(item.name)} ${r(item.dose)}</strong> · ${r(item.route)} · ${h(medicationFrequency(item))}${h(homeDetailText(item))}${item.quantity ? ` · ${h(t('Quantity'))}: ${h(String(item.quantity))} ${h(t(item.quantityUnit || 'Units'))}` : ''}<br><span class="small muted">${h(item.id)} · ${r(item.prescriber)} · ${h(t('prescribed {date}', { date: app.date(item.prescribedAt + 'T12:00:00Z', { year: 'numeric' }) }))}${item.drugId ? '' : ' · ' + h(t('Not in formulary'))}${listed(item) ? ' · ' + h(t('Already on the home list')) : ''}</span></span>${item.dispensedAt ? badge(t('Dispensed {date}', { date: app.date(item.dispensedAt + 'T12:00:00Z', { year: 'numeric' }) }), 'teal') : badge('Not dispensed', 'amber')}</label>`).join('') || `<p class="empty">${h(t('No valid prescriptions.'))}</p>`}${errorBox('mc-error')}</form>`, footer('mc-centre-form', 'Add to home list'), 'Home medication list');
}
function saveCentre() {
  const ids = [...app.dialog.querySelectorAll('input[name="mc-centre"]:checked')].map(input => input.value);
  if (!ids.length) return showError('Choose 1 to 20 prescriptions.', 'mc-error');
  app.saveChange('medication/prescription-centre/import', { patientId: app.state.patientId, queryId: app.record().prescriptionCentre.id, ids }, 'Prescriptions added to the home medication list.', { errorId: 'mc-error' });
}
function fhirDialog() {
  const record = app.record(), bundle = fhirMedicationBundle(record), json = JSON.stringify(bundle, null, 2);
  const count = type => bundle.entry.filter(item => item.resource.resourceType === type).length;
  const counts = t('{requests} prescriptions · {statements} home medicines · {administrations} administrations', { requests: count('MedicationRequest'), statements: count('MedicationStatement'), administrations: count('MedicationAdministration') });
  app.openDialog('Medication list (FHIR)', `${app.patientIdentity()}<p class="small">${h(t('HL7 FHIR R4 bundle for the national medication list (Ravimiskeem) and the hospital medication chart: prescriptions, home medicines and administrations. Demo: shown and downloadable, sent only to a local mock.'))}</p><p class="small muted">${h(counts)}</p><details><summary>${h(t('Show the bundle'))}</summary><pre class="imaging-hl7 mc-json">${h(json)}</pre></details>${errorBox('mc-error')}`, `<button class="secondary-button" data-mc="download-fhir">${h(t('Download'))}</button>${canAdminister(user()) ? `<button class="primary-button" data-mc="send-national">${h(t('Send to national medication list (demo)'))}</button>` : ''}`, 'National exchanges (demo)');
}
function downloadFhir() {
  const record = app.record(), link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(fhirMedicationBundle(record), null, 2)], { type: 'application/fhir+json' }));
  link.download = `medication-list-${record.patient.id}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
// SIM17: a patient without an Estonian personal code (a tourist) gets a printed prescription for use abroad, not an e-prescription.
const paperOnly = record => !/^\d{11}$/.test(record.patient.personalCode || '');
const prescribeLabel = () => paperOnly(app.record()) ? 'Paper prescription (for use abroad)' : 'Create e-prescriptions';
function ePrescriptionDialog() {
  const record = app.record(), paper = paperOnly(record), issued = new Set((record.ePrescriptions || []).filter(item => item.status !== 'Annulled (demo)').map(item => item.fromMedicationId));
  // The home medication list is the patient's list after discharge, so its entries come first, whatever the hospital prescribes
  // now; a current hospital prescription not on the home list follows. Medicines a care provider gives are not prescribed.
  const home = (record.homeMedications || []).filter(item => item.status === 'Taking' && !item.givenElsewhere), current = encounterRows(record.medications, app.state.encounterId).filter(isCurrentMedication);
  const eligible = [...home.filter(item => !homeCourseEnded(item)), ...current.filter(med => !home.some(item => item.drugId === med.drugId))].filter(item => item.drugId && !item.infusion && ['Oral', 'Subcutaneous'].includes(item.route));
  const coverage = paper ? { ...prescriptionCoverage(record.patient), status: 'Not insured' } : prescriptionCoverage(record.patient);
  const choices = eligible.map((item, index) => {
    const disabled = issued.has(item.id);
    return `<div class="mc-erx-line" data-index="${index}" data-drug="${h(item.drugId)}">
      <label class="check-row"><input type="checkbox" name="mc-erx" value="${h(item.id)}" ${disabled ? 'disabled' : ''}/>
      <span><strong>${r(item.name)} ${r(item.dose)}</strong>${releaseText(item) ? ' · ' + h(releaseText(item)) : ''} · ${r(item.route)} · ${h(medicationFrequency(item))}${h(homeDetailText(item))}${breastfeeding(record) ? lactationNote(drugInfo(item.drugId)) : ''}${disabled ? ' · ' + h(t('Already prescribed')) : ''}</span></label>
    </div>`;
  }).join('');
  const drugs = formulary.filter(drug => drug.products.some(item => ['Oral', 'Subcutaneous'].includes(item.route)));
  app.openDialog(prescribeLabel(), `<form id="mc-erx-form" class="note-form" ${paper ? 'data-paper' : ''}>${app.patientIdentity()}
    ${paper ? `<p class="small">${h(t('No Estonian personal code: the prescription is printed for use abroad. It is not sent to the prescription centre and is not reimbursed.'))}</p>` : `<div class="small"><strong>${h(t('EHIF insurance (demo)'))}</strong> · ${coverage.status === 'Insured' ? h(t(coverage.status)) : `<span class="badge amber">${h(t(coverage.status))}</span>`} · ${h(t('Age'))} ${coverage.age ?? '–'}
    <p class="muted">${h(t('Choose a diagnosis for each medicine. Demo rates cover selected medicines only. The prescription centre determines the actual rate.'))}</p></div>`}
    <div>${choices || `<p class="empty">${h(t('No current prescriptions can be prescribed for home.'))}</p>`}</div>
    <details class="mc-erx-line" data-index="direct"><summary>${h(t('Direct outpatient prescription'))}</summary>
      ${field('Medicine', searchableSelect('mc-erx-drug', 'Medicine', [['', h(t('Choose'))], ...drugs.map(drug => [drug.id, r(drug.name)])], ''))}
      <div class="field-grid" data-erx-regimen></div>
    </details>
    ${paper ? '' : field('Demo exchange response', select('mc-erx-response', 'Demo exchange response', ['Accepted', 'Rejected', 'Unavailable'].map(item => [item, h(t(item))]), 'Accepted'))}
    ${errorBox('mc-error')}</form>`, footer('mc-erx-form', paper ? 'Print paper prescription' : 'Create e-prescriptions'), 'National exchanges (demo)');

  const form = app.dialog.querySelector('#mc-erx-form');
  function showRenalOption(line) {
    if (line.dataset.drug !== 'co-amoxiclav' || !line.querySelector('#mc-erx-dose')) return;
    const alert = coAmoxiclavAlert({ route: 'Oral', dose: value('mc-erx-dose'), frequency: value('mc-erx-frequency') }, record);
    line.querySelector('[data-erx-renal]')?.remove();
    if (alert) line.querySelector('[data-erx-regimen]').insertAdjacentHTML('afterend',
      `<p data-erx-renal class="small mc-alert-${alert.severity}">${h(alertText(alert))} ${alert.suggestion ? `<button type="button" class="secondary-button" data-mc-adjust="${h(JSON.stringify(alert.suggestion))}">${h(t('Apply recommendation'))}</button>` : ''}</p>`);
  }
  const active = new Set((record.diagnoses || []).filter(item => item.status === 'Active').map(item => item.code));
  const codes = [...active].map(code => findIcd10(code, app.state.admin?.config?.diagnosisCodes, tallinnDate(getDemoNow()))).filter(Boolean)
    .map(item => [item.code, h(item.code + ' · ' + (getLanguage() === 'et' ? item.et : item.name))]);
  form.addEventListener('change', ({ target }) => {
    const line = target.closest('.mc-erx-line');
    if (!line) return;
    if (target.name === 'mc-erx' || target.id === 'mc-erx-drug') {
      const direct = target.id === 'mc-erx-drug';
      const selected = direct ? target.value : target.checked;
      const previous = line.querySelector('fieldset');
      if (direct) {
        if (target.value && target.value === line.dataset.drug) return;
        line.querySelector('[data-erx-renal]')?.remove();
        line.dataset.drug = target.value;
        previous?.remove();
        const regimen = line.querySelector('[data-erx-regimen]');
        regimen.replaceChildren();
        const drug = drugs.find(item => item.id === target.value);
        const product = drug?.products.find(item => ['Oral', 'Subcutaneous'].includes(item.route));
        if (product) {
          const defaults = prescriptionDefaults(drug, product, record, { direct: true });
          regimen.innerHTML = (drug.id === 'enoxaparin' ? enoxaparinOptions() : '')
            // SIM17 ERX-DOSE: the listed doses under the field, as in the prescription form (a weight-based dose may still be typed).
            + `<div>${field('Dose', `<input id="mc-erx-dose" value="${h(defaults.dose)}" required/>`)}<div class="row wrap" role="group" aria-label="${h(t('Listed doses'))}">${product.doses.map(dose => `<button type="button" class="text-button" data-mc="erx-dose" data-dose="${h(dose)}">${r(dose)}</button>`).join('')}</div></div>`
            + field('Frequency', frequencySelect('mc-erx-frequency', product.frequencies, defaults.frequency))
            + (breastfeeding(record) ? lactationNote(drugInfo(drug.id)) : '');
          showRenalOption(line);
        }
      }
      if (!selected) {
        if (previous) previous.disabled = previous.hidden = true;
        return;
      }
      if (!line.querySelector('fieldset')) line.insertAdjacentHTML('beforeend', ePrescriptionOptions(line.dataset.index, codes));
      const fields = line.querySelector('fieldset');
      fields.disabled = fields.hidden = false;
    } else if (target.id === 'mc-erx-frequency') return showRenalOption(line);
    else if (!target.matches('[data-erx-code]')) return;
    updateDiscount(line, coverage);
  });
  // An uncommitted search invalidates the displayed rate until a choice or Escape.
  form.addEventListener('input', ({ target }) => {
    // Refresh while typing so blur cannot replace the recommendation button mid-click.
    if (target.id === 'mc-erx-dose') return showRenalOption(target.closest('.mc-erx-line'));
    if (target.matches('[data-choice-search]') && target.id !== 'mc-erx-frequency-search') updateDiscount(target.closest('.mc-erx-line'), coverage, true);
  });
  form.addEventListener('keydown', event => {
    if (event.key === 'Escape' && event.target.closest('[data-search-select]')) {
      const line = event.target.closest('.mc-erx-line');
      // The dialog's search handler restores the committed selection after this form handler.
      setTimeout(() => updateDiscount(line, coverage), 0);
    }
  });
}
function updateDiscount(line, coverage, pending = false) {
  const output = line.querySelector('output');
  if (!output) return;
  const diagnosis = line.querySelector('[data-erx-code]');
  const code = pending ? '' : diagnosis.value;
  const { rate, reason } = prescriptionDiscount(coverage, line.dataset.drug, code);
  output.textContent = rate === null ? '–' : rate + '%';
  const summary = line.querySelector('[data-erx-diagnosis]');
  summary.textContent = code ? diagnosis.selectedOptions[0].textContent : '';
  line.querySelector('[data-erx-reason]').textContent = t(reason);
  const fullPrice = line.querySelector('[data-erx-full]');
  fullPrice.checked = false;
  fullPrice.required = Boolean(code && rate === null);
  fullPrice.closest('label').hidden = !fullPrice.required;
}
function ePrescriptionOptions(index, codes) {
  const prefix = 'mc-erx-' + index + '-';
  return `<fieldset class="mc-erx-options">
    <div class="mc-erx-rate">
      ${field('Diagnosis code', searchableSelect(prefix + 'diagnosis', 'Diagnosis code', [['', h(t('Choose')), true], ...codes], '', 'required data-erx-code data-reference="rhk10"'))}
      ${field('Reimbursement', '<output aria-live="polite">–</output>')}
    </div>
    <small data-erx-diagnosis></small>
    <small class="muted" data-erx-reason></small>
    <label class="check-row" hidden><input type="checkbox" data-erx-full/>${h(t('Prescribe at full price without reimbursement'))}</label>
    <div class="field-grid three">
      ${field('Quantity', `<input id="${prefix}quantity" type="number" min="1" max="1000" value="1" required/>`)}
      ${field('Quantity unit', select(prefix + 'unit', 'Quantity unit', ['Units', 'Packages'].map(item => [item, h(t(item))]), 'Packages'))}
      ${field('Valid for (days)', `<input id="${prefix}days" type="number" min="1" max="366" value="180" required/>`)}
      ${field('Repeats', `<input id="${prefix}repeats" type="number" min="0" max="12" value="0" required/>`)}
      ${field('Prescribe by', select(prefix + 'by', 'Prescribe by', ['Active ingredient', 'Product'].map(item => [item, h(t(item))]), 'Active ingredient'))}
    </div>
  </fieldset>`;
}
function saveEPrescriptions() {
  const paper = app.dialog.querySelector('#mc-erx-form').hasAttribute('data-paper'), response = paper ? 'Accepted' : value('mc-erx-response');
  const items = [...app.dialog.querySelectorAll('#mc-erx-form fieldset:enabled')].map(fields => {
    const line = fields.closest('.mc-erx-line'), prefix = 'mc-erx-' + line.dataset.index + '-';
    const options = { diagnosisCode: value(prefix + 'diagnosis'), fullPrice: fields.querySelector('[data-erx-full]').checked,
      quantity: Number(value(prefix + 'quantity')), quantityUnit: value(prefix + 'unit'), validDays: Number(value(prefix + 'days')),
      repeats: Number(value(prefix + 'repeats')), prescribingBy: value(prefix + 'by'), response };
    const source = line.querySelector('[name="mc-erx"]');
    if (source) return { id: source.value, options };
    const drugId = value('mc-erx-drug');
    const route = formulary.find(drug => drug.id === drugId)?.products.find(item => ['Oral', 'Subcutaneous'].includes(item.route))?.route;
    return { prescription: { drugId, route, dose: value('mc-erx-dose'), frequency: value('mc-erx-frequency') }, options };
  });
  if (!items.length || items.length > 20) return showError('Choose 1 to 20 prescriptions.', 'mc-error');
  if (paper) {
    const before = new Set((app.record().ePrescriptions || []).map(item => item.id));
    return app.saveChange('medication/e-prescriptions', { patientId: app.state.patientId, items, paper: true }, 'Paper prescription saved. Print it for the patient.', { errorId: 'mc-error', afterSave: () => paperPrescription((app.record().ePrescriptions || []).filter(item => !before.has(item.id)).map(item => item.id)) });
  }
  app.saveChange('medication/e-prescriptions', { patientId: app.state.patientId, items }, { Rejected: 'The prescription centre rejected the e-prescriptions (demo).', Unavailable: 'The prescription centre is unavailable; the e-prescriptions are kept unsent (demo).' }[response] || 'E-prescriptions created (demo).', { errorId: 'mc-error' });
}
// The printed prescription names the active ingredient (INN) and ATC code, so a pharmacy abroad can dispense it; printing logs who received it.
function paperPrescription(ids) {
  const record = app.record(), items = (record.ePrescriptions || []).filter(item => ids.includes(item.id));
  if (!items.length) return;
  const rows = items.map(item => {
    const entry = register[item.drugId];
    return `<tr><td><strong>${h((entry?.ingredients || [recordText(item.name)]).join(' + '))}</strong>${entry?.controlled ? ` <span class="badge red">${h(t('Controlled medicine'))}</span>` : ''}</td><td>${h(entry?.atc || '–')}</td><td>${productStrengthForm(item).map(value => r(value)).join(' · ') || '–'}</td><td>${r(item.dose)} · ${r(item.route)} · ${h(medicationFrequency(item))}${h(homeDetailText(item))}</td><td>${h(String(item.quantity))} ${h(t(item.quantityUnit || 'Units'))}</td></tr>`;
  }).join('');
  const [first] = items, controlled = items.some(item => register[item.drugId]?.controlled);
  app.openDialog('Paper prescription (for use abroad)', `${printHeader()}<div class="stack">${app.patientIdentity()}<div class="table-scroll"><table><thead><tr>${['Active ingredient (INN)', 'ATC code', 'Strength and form', 'Dosage', 'Quantity'].map(label => `<th scope="col">${h(t(label))}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div><p class="small">${h(t('Prescribed by'))}: ${h(first.prescriber)} · ${app.stamp(first.issuedAt)} · ${h(t('Valid until'))} ${app.date(first.validUntil + 'T12:00:00Z', { year: 'numeric' })} · ${items.map(item => h(item.id)).join(', ')}</p>${controlled ? `<p class="small">${h(t('A controlled medicine is dispensed in Estonia before departure: this prescription cannot be used for it abroad.'))}</p>` : ''}${field('Given to', `<input data-print-recipient maxlength="160" autocomplete="off" value="${h(record.patient.name)}"/>`)}</div>`, `<button class="primary-button" data-epi-print>${h(t('Print'))}</button>`, 'Medication record');
}
function labelDialog(id) {
  const record = app.record(), item = record.medications.find(entry => entry.id === id);
  if (!item) return;
  app.openDialog('Medicine label', `${printHeader()}<div class="mc-label"><strong>${h(record.patient.name)}</strong><span>${h(record.patient.personalCode)} · ${h(record.patient.id)} · ${r(record.patient.location?.ward || record.patient.location?.clinic || '')}</span><strong>${r(item.name)} ${doseSummary(item)}</strong>${nurseNote(item)}<span>${r(item.route)} · ${h(medicationFrequency(item))}${item.times ? ' · ' + h(item.times.join(', ')) : ''}</span>${item.infusion ? `<span>${h(t('Additives'))}: ${(item.infusion.additives || []).map(additive => h(`${recordText(additive.name)} ${additive.amount || ''}`)).join(', ') || h(t('None'))}</span><span>${h(t('Rate'))}: ${h(item.infusion.rate)} ${h(item.infusion.unit)}</span><span>${h(t('Expires'))}: ${app.stamp(new Date(Date.parse(getDemoNow()) + 24 * 3600000).toISOString())}</span>` : ''}<span>${h(t('Prepared by {name}', { name: user()?.name || '' }))} · ${app.stamp(getDemoNow())}</span><span class="small">${h(item.id)} · GTIN ${h(register[item.drugId]?.gtin[item.route] || '–')}</span>${barcodeSvg(item.id)}</div>`, `<button class="primary-button" data-epi-print>${h(t('Print'))}</button>`, 'Medication record');
}
const authorizationLabel = item => h(t('Authorized by {name} for a start through {date}', { name: item.by, date: app.date(item.validThrough, { year: 'numeric' }) }));
const mayAuthorize = () => app.state.role === 'clinician' && isInfectionSpecialist(user()) && canPrescribe(user());
const approvalVisit = () => app.record().encounters.find(item => item.id === app.state.encounterId && ['Active', 'Scheduled'].includes(item.status));
export function authorizationButton() {
  return mayAuthorize() && approvalVisit() ? addButton('Advance authorization', 'data-mc="authorize"') : '';
}
export function authorizationList() {
  const record = app.record(), visit = approvalVisit();
  if (!visit || !canPrescribe(user())) return '';
  return (record.medicationAuthorizations || []).filter(item => item.encounterId === visit.id && advanceApproval(record, { ...item, start: getDemoNow() })?.id === item.id)
    .map(item => `<div class="mc-note"><strong>${r(formulary.find(drug => drug.id === item.drugId)?.name)} · ${r(item.route)}</strong> · ${authorizationLabel(item)} · ${h(item.reason)}
      ${mayAuthorize() ? `<button class="text-button" data-mc="revoke-authorization" data-id="${h(item.id)}">${h(t('Revoke authorization'))}</button>` : ''}</div>`).join('');
}
function authorizationDialog() {
  const visit = approvalVisit();
  if (!visit || !mayAuthorize()) return;
  const options = formulary.filter(drug => drugInfo(drug.id, config())?.restricted)
    .flatMap(drug => drug.products.map(product => [drug.id + '|' + product.route, r(drug.name) + ' · ' + r(product.route)]));
  app.openDialog('Advance authorization', `<form id="mc-authorize-form" class="note-form" data-visit="${h(visit.id)}">
    ${app.patientIdentity(app.record().patient)}
    <p class="small">${r(visit.label)} · ${h(t('Valid for one order by another prescriber during this visit.'))}</p>
    ${field('Restricted medicine', searchableSelect('mc-authorize-drug', 'Restricted medicine', [['', ''], ...options], '', 'required'))}
    ${field('Latest start date', `<input id="mc-authorize-through" type="date" min="${tallinnDate(getDemoNow())}" required/>`)}
    ${field('Approval justification', '<textarea id="mc-authorize-reason" maxlength="200" required></textarea>')}
    ${errorBox('mc-error')}</form>`, footer('mc-authorize-form', 'Authorize'));
}
function revokeAuthorization(id) {
  const item = app.record().medicationAuthorizations.find(entry => entry.id === id);
  if (!item || !mayAuthorize()) return;
  app.openDialog('Revoke authorization', `<form id="mc-revoke-form" class="note-form" data-id="${h(item.id)}">${app.patientIdentity(app.record().patient)}
    <strong>${r(formulary.find(drug => drug.id === item.drugId).name)} · ${r(item.route)}</strong>
    <p>${authorizationLabel(item)} · ${h(item.reason)}</p>${errorBox('mc-error')}</form>`, footer('mc-revoke-form', 'Revoke authorization'));
}
// The approver sees the prescriber's justification and records their own.
// SIM12 5Ph8: a renally dosed medicine is approved on a recent renal function; an older or missing one prompts fresh tests.
function renalPrompt(record, item) {
  if (!renallyDosed(item.drugId)) return '';
  const renal = renalFunction(record), stale = !renal || Date.parse(getDemoNow()) - Date.parse(renal.time) > renalStaleHours * 3600000;
  return `<p class="small${stale ? ' mc-alert-major' : ''}" ${stale ? 'role="note"' : ''}>${renal ? h(t('eGFR {egfr} · {time}', { egfr: app.num(Math.round(renal.egfr)), time: app.stamp(renal.time) })) : h(t('No renal function result.'))}${stale ? ' ' + h(t('The dose depends on renal function: ask for a creatinine from the last {hours} hours before approving.', { hours: renalStaleHours })) : ''}</p>`;
}
function approveDialog(id) {
  const record = app.records().find(record => record.medications.some(item => item.id === id)), item = record?.medications.find(entry => entry.id === id);
  if (!item) return;
  app.openDialog('Approve restricted medicine', `<form id="mc-approve-form" class="note-form" data-id="${h(id)}">${app.patientIdentity(record.patient)}<p><strong>${r(item.name)} ${doseSummary(item)} · ${r(item.route)} · ${h(medicationFrequency(item))}</strong></p><p class="small">${h(t('Restricted medicine justification'))}: ${h(item.approvalReason || '–')} · ${h(item.author)}</p><p class="small">${h(t('Indication'))}: ${h(item.indication || '–')} · ${h(item.end ? t('Ends {time}', { time: app.stamp(item.end) }) : t('No planned end'))}</p>${renalPrompt(record, item)}${field('Approval justification', `<textarea id="mc-approve-reason" maxlength="200" required></textarea>`)}${errorBox('mc-error')}</form>`, footer('mc-approve-form', 'Approve'), 'Pharmacy orders');
}
function rejectDialog(id) {
  const record = app.records().find(record => record.medications.some(item => item.id === id)), item = record?.medications.find(entry => entry.id === id);
  if (!item) return;
  app.openDialog('Reject prescription', `<form id="mc-reject-form" class="note-form" data-id="${h(id)}">${app.patientIdentity(record.patient)}<p><strong>${r(item.name)} ${doseSummary(item)} · ${r(item.route)} · ${h(medicationFrequency(item))}</strong></p>${field('Reason', `<input id="mc-reject-reason" aria-label="${h(t('Reason'))}" maxlength="200"/>`)}${errorBox('mc-error')}</form>`, footer('mc-reject-form', 'Reject'), 'Pharmacy orders');
}
function formularyDialog(drugId) {
  const info = drugInfo(drugId, config()), drug = formulary.find(item => item.id === drugId);
  app.openDialog('Formulary settings', `<form id="mc-drug-form" class="note-form" data-drug="${h(drugId)}"><p><strong>${r(drug.name)}</strong> · ATC ${h(info.atc)}</p><label class="check-row"><input type="checkbox" id="mc-drug-restricted" ${info.restricted ? 'checked' : ''}/> ${h(t('Restricted: needs approval by another doctor'))}</label><label class="check-row"><input type="checkbox" id="mc-drug-stock" ${info.inStock ? 'checked' : ''}/> ${h(t('Ward stock'))}</label><label class="check-row"><input type="checkbox" id="mc-drug-high-risk" ${info.highRisk ? 'checked' : ''}/> ${h(t('High-risk medicine'))}</label><label class="check-row"><input type="checkbox" id="mc-drug-double-check" ${info.doubleCheck ? 'checked' : ''}/> ${h(t('Independent second check required'))}</label>${field('Second check above single dose', `<input id="mc-drug-double-above" maxlength="20" autocomplete="off" placeholder="20 mg" value="${h(info.doubleCheckAbove || '')}"/>`)}<label class="check-row"><input type="checkbox" id="mc-drug-controlled" ${info.controlled ? 'checked' : ''}/> ${h(t('Controlled medicine'))}</label>${field('Administration instructions', `<textarea id="mc-drug-instructions" aria-label="${h(t('Administration instructions'))}" rows="3" maxlength="300">${h(t(info.instructions))}</textarea>`)}${info.correctionScale !== undefined ? field('Standard correction scale (glucose from, mmol/L: IU)', `<input id="mc-drug-scale" maxlength="120" autocomplete="off" value="${h(info.correctionScale)}"/>`) : ''}${errorBox('mc-error')}</form>`, footer('mc-drug-form', 'Save'), 'Formulary');
}
function saveFormulary() {
  const form = app.dialog.querySelector('#mc-drug-form'), cfg = config();
  const items = { ...cfg.formulary, [form.dataset.drug]: { highRisk: app.dialog.querySelector('#mc-drug-high-risk').checked, doubleCheck: app.dialog.querySelector('#mc-drug-double-check').checked, doubleCheckAbove: value('mc-drug-double-above'), controlled: app.dialog.querySelector('#mc-drug-controlled').checked, restricted: app.dialog.querySelector('#mc-drug-restricted').checked, inStock: app.dialog.querySelector('#mc-drug-stock').checked, instructions: value('mc-drug-instructions'), ...(app.dialog.querySelector('#mc-drug-scale') ? { correctionScale: value('mc-drug-scale') } : {}) } };
  app.saveChange('medication/config/formulary', { items, expectedVersion: cfg.versions.formulary }, 'Formulary settings saved.', { errorId: 'mc-error' });
}
function saveSettings() {
  const cfg = config(), settings = { view: app.root.querySelector('#mc-view').value, order: app.root.querySelector('#mc-order').value, group: app.root.querySelector('#mc-grouping').checked, times: Object.fromEntries([...app.root.querySelectorAll('[data-round]')].map(input => [input.dataset.round, input.value.split(/[\s,;]+/).filter(Boolean)]).filter(([, times]) => times.length)) };
  // Checked here as well, so a mistyped round time keeps the typed values (a refused save outside a dialog redraws the page).
  try { checkChartSettings(settings); } catch (error) { return showError(error.message, 'mc-settings-error'); }
  app.saveChange('medication/config/chart', { departmentId: settingsDepartment(), settings, expectedVersion: cfg.versions.chart }, 'Medication chart settings saved.', { errorId: 'mc-settings-error' });
}

// ---------------------------------------------------------------- blood products
// Massive transfusion protocols: ratio, packs, timeline, and the emergency units whose data is still to be completed.
function mtpBlock(record, orders, care) {
  const incomplete = orders.flatMap(order => order.unitsIssued.filter(unit => unit.incomplete && unit.start).map(unit => ({ order, unit })));
  const protocols = (record.bloodProtocols || []).toSorted((a, b) => Date.parse(b.activatedAt) - Date.parse(a.activatedAt)).map(protocol => {
    const units = orders.filter(order => order.mtpId === protocol.id).flatMap(order => order.unitsIssued.filter(unit => unit.start).flatMap(unit => [
      { at: unit.start.at, by: unit.start.by, text: t('Unit {number} ({product}) started', { number: unit.number, product: t(order.product) }) },
      ...(unit.reaction ? [{ at: unit.reaction.at, by: unit.reaction.by, text: t('Transfusion reaction · unit {number} · {severity}', { number: unit.number, severity: t(unit.reaction.severity) }) }] : []),
    ]));
    const timeline = [...protocol.timeline.map(item => ({ at: item.at, by: item.by, text: `${t(item.event)}${item.pack ? ' ' + item.pack : ''}${item.note ? ' · ' + item.note : ''}` })), ...units].toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const actions = care && canPrescribe(user()) && protocol.status === 'Active' ? `<button class="secondary-button" data-mc-mtp="pack|${h(protocol.id)}">${h(t('Next pack'))}</button><button class="secondary-button" data-mc-mtp="stop|${h(protocol.id)}">${h(t('Stop protocol'))}</button>` : '';
    return `<div class="report-block"><div class="row wrap"><strong>${h(t('Massive transfusion protocol'))}</strong>${badge(protocol.status, protocol.status === 'Active' ? 'red' : 'neutral')}<span class="small">${h(t('Ratio {rbc}:{plasma}:{platelets} (red cells : plasma : platelets) · {packs} packs', { ...protocol.ratio, packs: protocol.packs }))}</span>${actions}</div><ol class="mc-list">${timeline.map(item => `<li class="small">${app.stamp(item.at)} · ${h(item.text)} · ${h(item.by)}</li>`).join('')}</ol></div>`;
  }).join('');
  const later = incomplete.length ? `<div class="report-block"><strong>${h(t('Complete later'))}</strong><ul class="mc-list">${incomplete.map(({ order, unit }) => {
    const missing = unit.end?.volume != null ? 'Missing: bedside check' : unit.check ? 'Missing: volume' : 'Missing: bedside check, volume';
    return `<li class="small">${h(unit.number)} · ${h(t(order.product))} · ${h(t('Started {time}', { time: app.stamp(unit.start.at) }))} · ${h(t(missing))} ${care && canAdminister(user()) ? `<button class="text-button" data-mc-blood-panel="complete" data-mc-blood-order="${h(order.id)}">${h(t('Complete'))}</button>` : ''}</li>`;
  }).join('')}</ul></div>` : '';
  return protocols + later;
}
function mtpDialog() {
  const open = app.record().encounters.filter(item => ['Active', 'Scheduled'].includes(item.status));
  app.openDialog('Activate massive transfusion protocol', `<form id="mc-mtp-form" class="note-form">${app.patientIdentity()}<p class="small">${h(t('Each pack is ordered at once as emergency blood orders. Uncrossmatched group O red cells may be given; the missing data is completed later.'))}</p><div class="field-grid three">${bloodProducts.filter(item => Object.hasOwn(defaultMtpRatio, item.id)).map(item => field(item.label, `<input ${decimalInput} id="mc-mtp-${item.id}" aria-label="${h(t(item.label))}" value="${defaultMtpRatio[item.id]}"/>`)).join('')}</div>${field('Encounter', searchableSelect('mc-mtp-encounter', 'Encounter', [['', h(t('Choose a treatment visit'))], ...open.map(item => [item.id, r(item.label)])], open.some(item => item.id === app.state.encounterId) ? app.state.encounterId : '', 'required'))}${field('Indication', `<input id="mc-mtp-indication" aria-label="${h(t('Indication'))}" maxlength="200" placeholder="${h(t('e.g. haemorrhagic shock after trauma'))}"/>`)}${errorBox('mc-error')}</form>`, footer('mc-mtp-form', 'Activate'), 'Blood products');
}
function saveMtp() {
  try {
    const ratio = checkMtpRatio(Object.fromEntries(Object.keys(defaultMtpRatio).map(id => [id, decimal(value(`mc-mtp-${id}`))])));
    app.saveChange('blood-orders/mtp', { patientId: app.state.patientId, encounterId: value('mc-mtp-encounter'), ratio, indication: value('mc-mtp-indication') }, 'Massive transfusion protocol activated; the first pack is ordered.', { errorId: 'mc-error' });
  } catch (error) { showError(error.message, 'mc-error'); }
}
function mtpAction(spec) {
  const [action, id] = spec.split('|');
  if (action === 'pack') return app.saveChange(`blood-orders/mtp/${encodeURIComponent(id)}/pack`, {}, 'Next pack ordered.', { errorId: 'mc-error' });
  app.openDialog('Stop protocol', `<form id="mc-mtp-stop" class="note-form" data-id="${h(id)}">${field('Reason (optional)', `<input id="mc-mtp-reason" aria-label="${h(t('Reason'))}" maxlength="200"/>`)}${errorBox('mc-error')}</form>`, footer('mc-mtp-stop', 'Stop protocol'), 'Blood products');
}
// Looked up across patients: the laboratory's blood bank list opens orders of every patient.
const held = unit => !['Returned', 'Released to stock'].includes(unit.status);
// SIM17: emergency-released units count too, so the blood bank never allocates a unit twice.
const matched = order => order.unitsIssued.filter(unit => (unit.crossmatch === 'Compatible' || unit.emergency || unit.incomplete) && held(unit)).length;
const bloodOrder = id => app.records().flatMap(record => record.bloodOrders || []).find(item => item.id === id);
// SIM14 2L13: how many units were issued, and when the last one left the blood bank.
const issuedText = order => {
  const times = order.unitsIssued.filter(unit => unit.issue).map(unit => unit.issue.at).sort();
  const issued = times.length ? ' · ' + h(t('{count} issued · last {time}', { count: times.length, time: app.stamp(times.at(-1)) })) : '';
  return issued + (order.unitsIssued.some(unit => unit.hold) ? ' ' + badge('Issue on hold', 'red') : '');
};
// SIM17 3e/3i: which massive transfusion pack an order belongs to.
const packText = order => order.mtpId ? ` · ${h(order.mtpId)} · ${h(t('pack {number}', { number: order.mtpPack }))}` : '';
// SIM12 1L1/2L3: the blood bank (laboratory workspace) sees every open blood order and crossmatches and issues its units.
export function bloodBankList() {
  const orders = app.records().flatMap(record => (record.bloodOrders || []).filter(bloodBankWork)).toSorted((a, b) => Date.parse(a.neededAt) - Date.parse(b.neededAt));
  return orders.map(order => `<button class="med-row" data-mc-blood="${h(order.id)}"><span class="med-icon">${app.icon('pill')}</span><div><h3>${h(order.patient.name)} · ${h(t(order.patient.bloodType))} · ${h(t(order.product))} × ${order.units}</h3><p>${h(t(order.urgency))} · ${h(t('Needed {time}', { time: app.stamp(order.neededAt) }))} · ${h(t('{count} of {units} units crossmatched', { count: matched(order), units: order.units }))}${packText(order)}${issuedText(order)}${order.attributes.length ? ' · ' + h(order.attributes.map(item => t(item)).join(', ')) : ''} · ${h(order.id)}</p></div>${badge(order.status, order.urgency === 'Emergency' ? 'red' : 'amber')}</button>`).join('') || `<p class="empty">${h(t('No open blood product orders.'))}</p>`;
}
function bloodOrderDialog() {
  const record = app.record(), open = record.encounters.filter(item => ['Active', 'Scheduled'].includes(item.status));
  const operations = (app.state.orIcu?.operations || []).filter(item => item.patientId === record.patient.id && !['Completed', 'Cancelled'].includes(item.status));
  app.openDialog('Order blood products', `<form id="mc-blood-form" class="note-form">${app.patientIdentity()}<p class="small">${h(t('Blood group'))}: <strong>${h(t(record.patient.bloodType || 'Unknown'))}</strong> · ${h(t('The order asks the blood bank to crossmatch the units against the latest group and screen sample.'))}</p>${groupScreenWarning(record, app.state.labResults || []) ? `<p class="mc-alert-major small" role="note">${h(t(groupScreenWarning(record, app.state.labResults || [])))}</p>` : ''}<div class="field-grid">${field('Blood product', select('mc-blood-product', 'Blood product', bloodProducts.map(item => [item.id, h(t(item.label))]), 'rbc'))}${field('Units', `<input type="number" id="mc-blood-units" aria-label="${h(t('Units'))}" min="1" max="10" value="1"/>`)}</div><fieldset class="give-list"><legend>${h(t('Special requirements'))}</legend>${bloodAttributes.map(item => `<label class="check-row"><input type="checkbox" name="mc-blood-attr" value="${h(item)}"/> ${h(t(item))}</label>`).join('')}</fieldset><div class="field-grid">${field('Urgency', select('mc-blood-urgency', 'Urgency', [['', h(t('Choose'))], ...bloodUrgencies.map(item => [item, h(t(item))])], ''))}${app.timeField('mc-blood-needed', 'Needed at', Date.parse(getDemoNow()) + 2 * 3600000)}</div><p class="small muted">${h(t('An emergency order is needed within an hour.'))}</p>${field('Encounter', searchableSelect('mc-blood-encounter', 'Encounter', [['', h(t('Choose a treatment visit'))], ...open.map(item => [item.id, r(item.label)])], open.some(item => item.id === app.state.encounterId) ? app.state.encounterId : '', 'required'))}${field('Linked operation (pre-booking, optional)', searchableSelect('mc-blood-operation', 'Linked operation', [['', h(t('None'))], ...operations.map(item => [item.id, `${r(item.label)} · ${item.start ? app.stamp(item.start) : h(t(item.status))}`])], ''))}${field('Indication', `<input id="mc-blood-indication" aria-label="${h(t('Indication'))}" maxlength="200" placeholder="${h(t('e.g. Hb 68 g/L with symptoms'))}"/>`)}${errorBox('mc-error')}</form>`, footer('mc-blood-form', 'Place order'), 'Blood products');
}
function saveBloodOrder() {
  try {
    const body = { patientId: app.state.patientId, encounterId: value('mc-blood-encounter'), productId: value('mc-blood-product'), units: Number(value('mc-blood-units')), urgency: value('mc-blood-urgency'), attributes: [...app.dialog.querySelectorAll('input[name="mc-blood-attr"]:checked')].map(input => input.value), neededAt: app.readInputTime('#mc-blood-needed'), operationId: value('mc-blood-operation') || null, indication: value('mc-blood-indication') };
    // SIM14 2O4: opened from the lab order, it returns there with the selected tests still to confirm.
    const parent = app.dialog.querySelector('.dialog-back');
    app.saveChange('blood-orders', body, 'Blood product order sent to the Blood Centre (demo).', { errorId: 'mc-error', ...(parent ? { keepDialog: true, afterSave: () => app.backDialog(true) } : {}) });
  } catch (error) { showError(error.message, 'mc-error'); }
}
// Issued blood units waiting for the bedside check, and running transfusions, beside the nurse's other timed tasks.
export function nurseBloodSection(record) {
  const units = (record.bloodOrders || []).filter(order => !['Cancelled', 'Completed'].includes(order.status)).flatMap(order => order.unitsIssued.filter(unit => ['Issued', 'Transfusing'].includes(unit.status)).map(unit => ({ order, unit })));
  return units.length ? `<div class="task-section"><h3>${h(t('Blood products'))}</h3><ul>${units.map(({ order, unit }) => `<li><button class="dose-chip ${unit.status === 'Transfusing' ? 'given' : 'planned'}" data-mc-blood="${h(order.id)}" data-dose-patient="${h(record.patient.id)}">${r(bloodProducts.find(product => product.id === order.productId)?.label || order.productId)} · ${h(unit.number)} · ${h(t(unit.status))}</button></li>`).join('')}</ul></div>` : '';
}
function bloodDialog(id, panel = '') {
  const order = bloodOrder(id), me = user();
  if (!order) return;
  const vitalsText = vitals => vitals ? transfusionVitals.filter(([key]) => typeof vitals[key] === 'number').map(([key, label, unit]) => `${t(label)} ${app.num(vitals[key])} ${unit}`).join(' · ') : '';
  const endText = unit => {
    if (!unit.end) return '';
    const end = unit.end, readings = vitalsText(end.vitals);
    const time = app.stamp(end.at);
    const volume = end.volume == null ? t('Volume given unknown') : `${app.num(end.volume)} mL`;
    const label = unit.status === 'Stopped (reaction)' ? 'Transfusion stopped {time}' : 'Ended {time}';
    return `<br>${h(t(label, { time }))} · ${h(volume)}${readings ? '<br>' + h(readings) : ''}${end.noReaction && !unit.reaction ? '<br>' + h(t('No transfusion reaction observed')) : ''}`;
  };
  const holdLabel = item => `${h(item.by)} · ${app.stamp(item.at)} · ${h(item.reason)}`;
  const unitRow = unit => `<tr><td>${h(unit.number)}${unit.hold ? `<br>${badge('Issue on hold', 'red')}<br>${holdLabel(unit.hold)}` : ''}${unit.holdHistory?.length ? `<details><summary>${h(t('Unit hold history'))}</summary>${unit.holdHistory.map(item => `<p>${holdLabel(item)}<br>${h(t('Hold lifted'))} · ${holdLabel(item.cleared)}</p>`).join('')}</details>` : ''}</td><td>${h(unit.group)}</td><td>${unit.expiry ? h(app.date(unit.expiry + 'T12:00:00Z', { year: 'numeric' })) : ''}</td><td>${h(t(unit.crossmatch))} <br><span class="small muted">${h(unit.crossmatchedBy)}${unit.crossmatchedAt ? ' · ' + app.stamp(unit.crossmatchedAt) : ''}</span></td><td>${badge(unit.status, ['Issued', 'Transfusing'].includes(unit.status) ? 'amber' : 'neutral')}${unit.incomplete && unit.start ? ' ' + badge('Complete later', 'amber') : ''}${unit.issue ? `<br><span class="small muted">${h(t('Issued {time} to {name}', { time: app.stamp(unit.issue.at), name: unit.issue.receivedBy }))}</span>` : ''}${unit.check ? `<br><span class="small muted">${h(t('Checked by {first} and {second}', { first: unit.check.by, second: unit.check.secondBy }))}</span>` : ''}</td><td class="small">${unit.status === 'Issued' && !unit.start ? `<span class="muted">${h(t(unit.crossmatch === 'Incompatible' ? 'The unit is not crossmatch compatible.' : unit.incomplete ? 'Uncrossmatched emergency unit: start it with “Start uncrossmatched unit”.' : 'Waiting for the bedside check and transfusion on the ward.'))}</span>` : ''}${unit.start ? `${h(t('Started {time}', { time: app.stamp(unit.start.at) }))}<br>${h(vitalsText(unit.start.vitals))}` : ''}${endText(unit)}${unit.reaction ? `<br><strong>${h(t(unit.reaction.type))}</strong> · ${h(t(unit.reaction.severity))} · ${h(app.stamp(unit.reaction.at))} · ${h(unit.reaction.note)}` : ''}${unit.returned ? `<br>${h(t('Returned'))} · ${h(unit.returned.reason)}` : ''}${unit.released ? `<br>${h(t('Released to stock {time} by {name}', { time: app.stamp(unit.released.at), name: unit.released.by }))} · ${h(unit.released.reason)}` : ''}</td></tr>`;
  const open = !['Completed', 'Cancelled'].includes(order.status), act = open && canAdminister(me);
  const held = order.unitsIssued.filter(unit => unit.hold);
  const crossmatched = order.unitsIssued.filter(unit => unit.status === 'Crossmatched' && !unit.hold), issued = order.unitsIssued.filter(unit => unit.status === 'Issued' && !unit.incomplete), emergencyIssued = order.unitsIssued.filter(unit => unit.status === 'Issued' && unit.incomplete), unmatched = order.unitsIssued.filter(unit => unit.crossmatch === 'Not done (emergency)'), running = order.unitsIssued.filter(unit => unit.status === 'Transfusing'), releasable = order.unitsIssued.filter(unit => !unit.hold && ['Crossmatched', 'Returned'].includes(unit.status)), given = order.unitsIssued.filter(unit => ['Transfusing', 'Transfused'].includes(unit.status));
  const emergencyStartable = emergencyIssued.filter(unit => unit.crossmatch !== 'Incompatible');
  const patientRecord = app.records().find(item => item.patient.id === order.patientId), caringNurse = defaultNurse(people().filter(person => person.role === 'nurse'), patientRecord, { teams: app.state.teams || [], assignments: app.state.assignments || [] })?.id;
  const reactionUnits = given.filter(unit => !unit.reaction);
  const maxVolume = bloodProducts.find(item => item.id === order.productId).unitMl * 1.5;
  // SIM17 2c-2: the next emergency unit usually goes to the same nurse as the last one.
  const lastReceiver = (patientRecord?.bloodOrders || [order]).flatMap(item => item.unitsIssued).filter(unit => unit.emergency && unit.issue).toSorted((a, b) => Date.parse(a.issue.at) - Date.parse(b.issue.at)).at(-1)?.issue.receivedById;
  // SIM17 decision 4: at the start of an emergency unit the wristband and second checker are optional; both given, completion skips them.
  const lateCheck = optional => `<div class="field-grid">${scanField('mc-check-wristband', optional ? 'Wristband scan (optional)' : 'Wristband', { placeholder: 'Scan or type the record number' })}</div>${secondCheckField('mc-check-second', optional ? 'Second checker (optional)' : 'Second checker', people().filter(person => person.id !== me?.id && canAdminister(person)))}`;
  const unitChoice = (units, id = 'mc-unit') => searchableSelect(id, 'Unit', units.map(unit => [unit.number, h(`${unit.number} · ${unit.group}`)]), units[0]?.number);
  const vitalsFields = prefix => `<div class="field-grid three">${transfusionVitals.map(([key, label, unit]) => field(`${label} (${unit})`, `<input ${decimalInput} id="${prefix}-${key}" aria-label="${h(t(label))}"/>`)).join('')}</div>`;
  const holdFields = units => `${field('Unit', unitChoice(units))}${field('Reason', `<input id="mc-blood-reason" aria-label="${h(t('Reason'))}" maxlength="200" required/>`)}`;
  const forms = {
    'hold-unit': () => holdFields(crossmatched),
    'clear-hold': () => holdFields(held),
    // SIM12 2N10: unit number, group and expiry come from the issued bag's label, never from a made-up default.
    crossmatch: () => `${groupScreenLine(order)}<p class="small">${h(t('Copy the unit number, group and expiry date from the unit label, one unit per entry.'))}</p><div class="field-grid">${scanField('mc-xm-number', 'Unit number', { placeholder: 'Scan or type the unit number', attributes: 'maxlength="30" required' })}${field('Unit blood group', select('mc-xm-group', 'Unit blood group', [['', h(t('Choose'))], ...unitGroups.map(group => [group, group])], ''))}</div><div class="field-grid">${field('Expiry date', `<input type="date" id="mc-xm-expiry" aria-label="${h(t('Expiry date'))}" required/>`)}${field('Crossmatch result', select('mc-xm-result', 'Crossmatch result', crossmatchResults, '', 'required'))}</div><p id="mc-xm-abo" class="small" aria-live="polite"></p>`,
    issue: () => `<fieldset class="give-list"><legend>${h(t('Units to issue'))}</legend>${crossmatched.map(unit => `<label class="check-row"><input type="checkbox" name="mc-issue-unit" value="${h(unit.number)}"/> ${h(`${unit.number} · ${unit.group}`)}</label>`).join('')}</fieldset><div class="field-grid">${app.timeField('mc-blood-time', 'Issued at', getDemoNow())}</div>${staffPicker('mc-issue-received', 'Received by', people().filter(canAdminister), null, { required: true })}<p class="small muted">${h(t('Units issued before the paperwork: enter the actual issue time, up to 12 hours back.'))}</p>`,
    check: () => `<p class="small">${h(t('Scan the wristband and the unit label at the bedside. A second nurse or doctor confirms.'))}</p><div class="field-grid">${scanField('mc-check-wristband', 'Wristband', { placeholder: 'Scan or type the record number' })}${scanField('mc-check-unit', 'Unit label', { placeholder: 'Scan or type the unit number' })}</div>${secondCheckField('mc-check-second', 'Second checker', people().filter(person => person.id !== me?.id && canAdminister(person)))}<p id="mc-check-preview" class="small" aria-live="polite"></p>`,
    start: () => `${field('Unit', unitChoice(issued.filter(unit => unit.check)))}${app.timeField('mc-blood-time', 'Start', getDemoNow())}${vitalsFields('mc-vital')}`,
    finish: () => `${field('Unit', unitChoice(running))}${app.timeField('mc-blood-time', 'End', getDemoNow())}${field('Volume given (mL)', `<input type="number" id="mc-blood-volume" aria-label="${h(t('Volume given (mL)'))}" min="1" value="${bloodProducts.find(item => item.id === order.productId).unitMl}"/>`)}${vitalsFields('mc-vital')}<label class="check-row"><input type="checkbox" id="mc-blood-no-reaction"/> ${h(t('No transfusion reaction observed'))}</label>`,
    reaction: () => `${field('Unit', unitChoice(reactionUnits))}${app.timeField('mc-blood-time', 'Time', getDemoNow())}<div class="field-grid">${field('Reaction', select('mc-reaction-type', 'Reaction', reactionTypes.map(item => [item, h(t(item))]), reactionTypes[0]))}${field('Severity', select('mc-reaction-severity', 'Severity', reactionSeverities.map(item => [item, h(t(item))]), 'Moderate'))}</div>${field('Actions taken', `<input id="mc-reaction-note" aria-label="${h(t('Actions taken'))}" maxlength="300" placeholder="${h(t('e.g. transfusion stopped, line kept open, doctor informed'))}"/>`)}<fieldset id="mc-reaction-stop"><legend>${h(t('Stop details (optional)'))}</legend>${field('Volume given (mL)', `<input type="number" id="mc-blood-volume" aria-label="${h(t('Volume given (mL)'))}" min="1" max="${maxVolume}"/>`)}${vitalsFields('mc-vital')}</fieldset>`,
    return: () => `${field('Unit', unitChoice([...issued, ...emergencyIssued]))}${field('Reason', `<input id="mc-blood-reason" aria-label="${h(t('Reason'))}" maxlength="200"/>`)}`,
    release: () => `${field('Unit', unitChoice(releasable))}${field('Reason', `<input id="mc-blood-reason" aria-label="${h(t('Reason'))}" maxlength="200" required placeholder="${h(t('e.g. order cancelled, unit back in the blood bank'))}"/>`)}`,
    cancel: () => field('Reason', `<input id="mc-blood-reason" aria-label="${h(t('Reason'))}" maxlength="200"/>`),
    confirm: () => `<p class="small">${h(t('The order stays open for another {hours} hours.', { hours: staleBloodHours }))}</p>`,
    // SIM17: the blood bank releases uncrossmatched units (group O red cells) for an emergency order or the massive transfusion protocol.
    'emergency-release': () => `<p class="small">${h(t('Uncrossmatched emergency unit: copy the unit number, group and expiry date from the label. The crossmatch is done retrospectively.'))}</p><div class="field-grid">${scanField('mc-xm-number', 'Unit number', { placeholder: 'Scan or type the unit number', attributes: 'maxlength="30" required' })}${field('Unit blood group', select('mc-xm-group', 'Unit blood group', unitGroups.map(group => [group, group]), order.productId === 'plasma' ? 'AB-' : 'O-'))}</div><div class="field-grid">${field('Expiry date', `<input type="date" id="mc-xm-expiry" aria-label="${h(t('Expiry date'))}" required/>`)}${app.timeField('mc-blood-time', 'Issued at', getDemoNow())}</div>${staffPicker('mc-issue-received', 'Received by', people().filter(canAdminister), lastReceiver || caringNurse, { required: true })}`,
    'retro-crossmatch': () => `${groupScreenLine(order)}<div class="field-grid">${field('Unit', unitChoice(unmatched))}${field('Crossmatch result', select('mc-xm-result', 'Crossmatch result', crossmatchResults, '', 'required'))}</div>`,
    emergency: () => `<p class="small">${h(t('Uncrossmatched emergency unit: choose the unit issued by the blood bank and record the start; complete the bedside check and volume after stabilisation.'))}</p>${field('Unit', unitChoice(emergencyStartable))}${app.timeField('mc-blood-time', 'Start', getDemoNow())}${lateCheck(true)}`,
    complete: () => `${field('Unit', unitChoice(order.unitsIssued.filter(unit => unit.incomplete && unit.start)))}${order.unitsIssued.some(unit => unit.incomplete && unit.start && !unit.check) ? lateCheck() : ''}<div class="field-grid">${app.timeField('mc-blood-time', 'End', getDemoNow())}${field('Volume given (mL)', `<input ${decimalInput} id="mc-blood-volume" aria-label="${h(t('Volume given (mL)'))}" value="${bloodProducts.find(item => item.id === order.productId).unitMl}"/>`)}</div>`,
  };
  const stopped = order.mtpId && !patientRecord?.bloodProtocols?.some(item => item.id === order.mtpId && item.status === 'Active');
  const bank = app.state.role === 'laboratory' && me?.role === 'laboratory';
  const allocating = open && !stopped && bank;
  const allowed = {
    emergency: act && emergencyStartable.length > 0,
    complete: canAdminister(me) && order.unitsIssued.some(unit => unit.incomplete && unit.start),
    'emergency-release': allocating && (Boolean(order.mtpId) || order.urgency === 'Emergency') && matched(order) < order.units,
    'retro-crossmatch': app.state.role === 'laboratory' && me?.role === 'laboratory' && unmatched.length > 0,
    crossmatch: allocating && matched(order) < order.units,
    issue: allocating && crossmatched.length > 0,
    'hold-unit': bank && crossmatched.length > 0,
    'clear-hold': bank && held.length > 0,
    release: bank && releasable.length > 0,
    check: act && issued.some(unit => !unit.check), start: act && issued.some(unit => unit.check), finish: act && running.length > 0,
    reaction: canAdminister(me) && reactionUnits.length > 0, return: act && issued.length + emergencyIssued.length > 0, cancel: open && canPrescribe(me) && !held.length && !given.length && !order.unitsIssued.some(unit => unit.status === 'Transfused'),
    confirm: !stopped && canPrescribe(me) && bloodOrderStale(order),
  };
  const labels = { crossmatch: 'Record crossmatch', issue: 'Issue units', 'hold-unit': 'Hold unit', 'clear-hold': 'Lift unit hold', release: 'Release to stock', check: 'Bedside check', start: 'Start transfusion', finish: 'End transfusion', reaction: 'Transfusion reaction', return: 'Return unused unit', cancel: 'Cancel order', confirm: 'Confirm still needed', emergency: 'Start uncrossmatched unit', complete: 'Complete emergency unit', 'emergency-release': 'Release uncrossmatched unit', 'retro-crossmatch': 'Retrospective crossmatch' };
  // Matching reserves the units. Keep entering labels until complete, then show the order without initiating issue.
  const details = `${printHeader()}<dl class="source-details"><dt>${h(t('Patient'))}</dt><dd>${patientLine({ patient: { name: order.patient.name, personalCode: order.patient.personalCode, id: order.patient.recordNumber } })} · ${h(order.patient.dob || '')}</dd><dt>${h(t('Blood group'))}</dt><dd><strong>${h(t(order.patient.bloodType))}</strong></dd><dt>${h(t('Blood product'))}</dt><dd>${h(t(order.product))} × ${order.units}${order.attributes.length ? ' · ' + h(order.attributes.map(item => t(item)).join(', ')) : ''}</dd><dt>${h(t('Urgency'))}</dt><dd>${h(t(order.urgency))} · ${h(t('Needed {time}', { time: app.stamp(order.neededAt) }))}${order.preBooking ? ' · ' + h(t('Pre-booked')) : ''}${order.operation ? ' · ' + r(order.operation) : ''}</dd><dt>${h(t('Indication'))}</dt><dd>${r(order.indication)}</dd><dt>${h(t('Ordered by'))}</dt><dd>${h(order.orderedBy)} · ${app.stamp(order.orderedAt)} · ${h(order.id)}</dd><dt>${h(t('Status'))}</dt><dd>${h(t(order.status))}${order.cancellation ? ' · ' + h(order.cancellation.reason) : ''}${order.confirmed ? ' · ' + h(t('Confirmed still needed by {name} {time}', { name: order.confirmed.by, time: app.stamp(order.confirmed.at) })) : ''}</dd></dl>`;
  const units = order.unitsIssued.length ? `<div class="table-scroll"><table class="mc-table"><thead><tr>${['Unit', 'Group', 'Expiry date', 'Crossmatch', 'Status', 'Transfusion record'].map(label => `<th scope="col">${h(t(label))}</th>`).join('')}</tr></thead><tbody>${order.unitsIssued.map(unitRow).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No units crossmatched yet.'))}</p>`;
  const messages = `<details><summary>${h(t('Interface messages ({count}) · demo, not sent', { count: order.messages.length }))}</summary>${order.messages.map(message => `<p class="small"><strong>${h(message.type)}</strong> → ${h(t(message.system))} · ${app.stamp(message.at)}</p><pre class="imaging-hl7">${h(message.text)}</pre>`).join('')}</details>`;
  const form = panel && allowed[panel] ? `<form id="mc-blood-action" class="note-form mc-action" data-order="${h(order.id)}" data-action-name="${panel}"><h3>${h(t(labels[panel]))}</h3>${forms[panel]()}${errorBox('mc-error')}<div class="row"><button type="submit" class="primary-button">${h(t(panel === 'check' ? 'Confirm check' : panel === 'issue' ? 'Issue units' : 'Save'))}</button></div></form>` : '';
  const buttons = Object.entries(allowed).filter(([key, can]) => can && key !== panel).map(([key]) => `<button class="secondary-button" data-mc-blood-panel="${key}" data-mc-blood-order="${h(order.id)}">${h(t(labels[key]))}</button>`).join('');
  app.openDialog('Blood product order', `${details}${stopped ? `<p class="feedback warning">${h(t('The massive transfusion protocol has been stopped.'))}</p>` : ''}${units}${form}${messages}`, `<button class="secondary-button" data-epi-print>${h(t('Print'))}</button>${buttons}`, 'Blood products', 'blood:' + id);
  if (panel === 'crossmatch') previewCrossmatch(order);
  if (panel === 'reaction' && allowed.reaction) {
    const stop = app.dialog.querySelector('#mc-reaction-stop');
    const sync = () => {
      const running = reactionUnits.some(unit => unit.number === value('mc-unit') && unit.status === 'Transfusing');
      stop.hidden = !running;
      stop.disabled = !running;
    };
    app.dialog.querySelector('#mc-unit').addEventListener('change', sync);
    sync();
  }
  if (panel === 'complete' && allowed.complete) {
    const volume = app.dialog.querySelector('#mc-blood-volume');
    const sync = () => {
      const selected = order.unitsIssued.find(unit => unit.number === value('mc-unit'));
      volume.readOnly = selected?.end?.volume != null;
      volume.value = selected?.end?.volume ?? (selected?.status === 'Stopped (reaction)' ? '' : maxVolume / 1.5);
    };
    app.dialog.querySelector('#mc-unit').addEventListener('change', sync);
    sync();
  }
}
function previewCrossmatch(order) {
  const out = app.dialog.querySelector('#mc-xm-abo');
  const rule = bloodProducts.find(item => item.id === order.productId)?.rule;
  // SIM14 3L3: plasma follows the antibody rule (AB plasma suits everyone), not the red-cell rule.
  if (out) out.textContent = !value('mc-xm-group') ? '' : !compatible(order.productId, order.patient.bloodType, value('mc-xm-group')) ? t('Not compatible with the patient’s blood group.')
    : rule === 'plasma' ? t('ABO compatible plasma: it has no antibodies against the patient’s red cells. AB plasma suits every patient; RhD does not apply.') : rule === 'any' ? t('Any blood group is accepted for this product.') : t('ABO and RhD compatible with the patient.');
}
const crossmatchResults = [['', 'Choose'], ['Compatible', 'Compatible'], ['Incompatible', 'Incompatible']].map(([id, label]) => [id, h(t(label))]);
// SIM14 2L2: the latest released group and screen of the patient, so the blood bank confirms the antibody screen before crossmatching.
function groupScreenLine(order) {
  const rows = (app.state.labResults || []).filter(row => row.patientId === order.patientId && row.groupScreen?.antibodyScreen && ['Released', 'Amended'].includes(row.status));
  const latest = rows.toSorted((a, b) => Date.parse(b.collectedAt || b.releasedAt) - Date.parse(a.collectedAt || a.releasedAt))[0];
  const warning = groupScreenWarning({ patient: { id: order.patientId, bloodType: order.patient.bloodType } }, app.state.labResults || []);
  return `${latest ? `<p class="small${latest.groupScreen.antibodyScreen === 'Positive' ? ' mc-alert-major' : ''}">${h(t('Group and screen {time}: {group} · antibody screen {screen}', { time: app.stamp(latest.collectedAt || latest.releasedAt), group: t(latest.groupScreen.bloodGroup || 'Unknown'), screen: t(latest.groupScreen.antibodyScreen) }))}</p>` : ''}${warning ? `<p class="mc-alert-major small" role="note">${h(t(warning))}</p>` : ''}`;
}
function previewCheck(order) {
  const out = app.dialog.querySelector('#mc-check-preview'), unitNumber = value('mc-check-unit').toUpperCase();
  if (!out || !value('mc-check-wristband') || !unitNumber) return;
  const problems = bedsideMismatches(order, order.unitsIssued.find(unit => unit.number === unitNumber), { wristband: value('mc-check-wristband'), unitNumber, secondCheckerId: value('mc-check-second') || null, userId: user()?.id });
  out.textContent = problems.length ? `${t('Do not transfuse')}: ${problems.map(problem => t(problem)).join(' ')}` : t('Patient, unit and crossmatch match.');
  out.className = problems.length ? 'small mc-bad' : 'small mc-ok';
}
function saveBloodAction(form) {
  const order = bloodOrder(form.dataset.order), action = form.dataset.actionName;
  try {
    const check = () => app.dialog.querySelector('#mc-check-wristband') ? { wristband: value('mc-check-wristband'), ...secondCheckValues('mc-check-second') } : {};
    const vitals = () => Object.fromEntries(transfusionVitals.filter(([key, , , , , optional]) => !optional || value(`mc-vital-${key}`) !== '').map(([key]) => [key, value(`mc-vital-${key}`) === '' ? null : decimal(value(`mc-vital-${key}`))]));
    const body = {
      crossmatch: () => ({ unitNumber: value('mc-xm-number'), group: value('mc-xm-group'), expiry: value('mc-xm-expiry'), result: value('mc-xm-result') }),
      issue: () => ({ unitNumbers: [...app.dialog.querySelectorAll('input[name="mc-issue-unit"]:checked')].map(input => input.value), time: app.readInputTime('#mc-blood-time'), receivedById: value('mc-issue-received') }),
      'hold-unit': () => ({ unitNumber: value('mc-unit'), reason: value('mc-blood-reason') }),
      'clear-hold': () => ({ unitNumber: value('mc-unit'), reason: value('mc-blood-reason') }),
      release: () => ({ unitNumber: value('mc-unit'), reason: value('mc-blood-reason') }),
      check: () => ({ unitNumber: value('mc-check-unit'), wristband: value('mc-check-wristband'), secondCheckerId: value('mc-check-second') || null, ...secondCheckValues('mc-check-second') }),
      start: () => ({ unitNumber: value('mc-unit'), time: app.readInputTime('#mc-blood-time'), vitals: vitals() }),
      finish: () => ({ unitNumber: value('mc-unit'), time: app.readInputTime('#mc-blood-time'), volume: Number(value('mc-blood-volume')), vitals: vitals(), noReaction: Boolean(app.dialog.querySelector('#mc-blood-no-reaction')?.checked) }),
      reaction: () => {
        const unitNumber = value('mc-unit');
        const details = { unitNumber, time: app.readInputTime('#mc-blood-time'), type: value('mc-reaction-type'), severity: value('mc-reaction-severity'), note: value('mc-reaction-note') };
        if (order.unitsIssued.some(unit => unit.number === unitNumber && unit.status === 'Transfusing')) {
          const volume = value('mc-blood-volume');
          if (volume !== '') details.volume = Number(volume);
          // Retain invalid input for server validation. JSON would serialize NaN as a missing reading.
          details.vitals = Object.fromEntries(Object.entries(vitals()).filter(([, reading]) => reading !== null)
            .map(([key, reading]) => [key, Number.isFinite(reading) ? reading : value(`mc-vital-${key}`)]));
        }
        return details;
      },
      return: () => ({ unitNumber: value('mc-unit'), reason: value('mc-blood-reason') }),
      cancel: () => ({ reason: value('mc-blood-reason') }),
      confirm: () => ({}),
      'emergency-release': () => ({ unitNumber: value('mc-xm-number'), group: value('mc-xm-group'), expiry: value('mc-xm-expiry'), time: app.readInputTime('#mc-blood-time'), receivedById: value('mc-issue-received') }),
      'retro-crossmatch': () => ({ unitNumber: value('mc-unit'), result: value('mc-xm-result') }),
      emergency: () => ({ unitNumber: value('mc-unit'), time: app.readInputTime('#mc-blood-time'), ...check() }),
      complete: () => ({ unitNumber: value('mc-unit'), ...check(), time: app.readInputTime('#mc-blood-time'), volume: decimal(value('mc-blood-volume')) }),
    }[action]();
    if (action === 'issue' && !body.unitNumbers.length) return showError(t('Choose crossmatched units that are not yet issued.'), 'mc-error');
    app.saveChange(`blood-orders/${encodeURIComponent(order.id)}/${action}`, { ...body, expectedVersion: order.version || 1 }, 'Blood product order updated.', { errorId: 'mc-error', afterSave: () => setTimeout(() => bloodDialog(order.id, ['crossmatch', 'emergency-release'].includes(action) ? action : '')) });
  } catch (error) { showError(error.message, 'mc-error'); }
}

export function enoxaparinOptions(intent = 'prophylaxis') {
  const record = app.record();
  const buttons = ['prophylaxis', 'treatment'].map(kind => {
    const treatment = kind === 'treatment', preset = enoxaparinPreset(record, treatment);
    if (!preset) return '';
    const label = treatment ? t('Treatment') : t('Prophylaxis');
    return `<button type="button" class="secondary-button" data-mc="enoxaparin-${kind}" aria-pressed="${intent === kind}">${h(label)} · ${r(preset.dose)} · ${r(preset.frequency)}</button>`;
  }).join('');
  return `<input type="hidden" id="rx-dosing-intent" value="${h(intent)}"/><div class="row wrap rx-regimens" role="group" aria-label="${h(t('Weight-based demo recommendation'))}">${buttons || h(t('Review weight and kidney function before choosing an enoxaparin dose.'))}</div>`;
}
function applyWeightDose(treatment) {
  const result = enoxaparinPreset(app.record(), treatment);
  if (!result) return;
  const intent = app.dialog.querySelector('#rx-dosing-intent');
  intent.value = treatment ? 'treatment' : 'prophylaxis';
  for (const button of app.dialog.querySelectorAll('.rx-regimens button')) button.setAttribute('aria-pressed', String(button.dataset.mc === 'enoxaparin-' + intent.value));
  const prefix = intent.closest('#mc-erx-form') ? '#mc-erx-' : '#rx-';
  app.dialog.querySelector(prefix + 'dose').value = result.dose;
  const frequency = app.dialog.querySelector(prefix + 'frequency');
  frequency.value = result.frequency;
  frequency.dispatchEvent(new Event('change', { bubbles: true }));
}
function medicineActionDialog(kind, id) {
  const record = app.records().find(record => kind === 'response' ? record.pharmacyInterventions?.some(item => item.id === id) : record.medications.some(item => item.id === id));
  if (!record) return;
  const intervention = kind === 'response' ? record.pharmacyInterventions.find(item => item.id === id) : null;
  const medication = record.medications.find(item => item.id === (intervention?.medicationId || id));
  // The pharmacist may only withdraw a recommendation that is no longer relevant.
  const choices = kind === 'antibiotic' ? ['Continue', 'Change', 'Stop'] : kind === 'response' ? (user()?.role === 'pharmacist' ? ['Superseded'] : interventionDecisions) : ['Issued', 'Returned', 'Destroyed'];
  const doctors = people().filter(person => canPrescribe(person) && person.id !== intervention?.assignedTo);
  const extra = kind === 'response' && user()?.role !== 'pharmacist' ? `<p class="small muted">${h(t('To hand it over, choose Forwarded and the doctor who takes it over.'))}</p>${staffPicker('mc-medicine-forward', 'Hand over to', doctors, null)}` : kind === 'intervene' ? requestField(record, id) + field('Kind', select('mc-medicine-type', 'Kind', interventionTypes.map(item => [item, h(t(item))]), 'Dose change')) : '';
  app.openDialog(kind === 'controlled' ? 'Controlled drug register' : kind === 'antibiotic' ? 'Antibiotic review' : 'Pharmacist intervention', `<form id="mc-medicine-action" data-kind="${kind}" data-id="${h(id)}" class="note-form">${app.patientIdentity(record.patient)}${medication ? `<p>${r(medication.name)} ${r(medication.dose)} · ${r(medication.route)} · ${h(medicationFrequency(medication))}</p>` : ''}${kind === 'intervene' ? recentAdministrations(record) : ''}${intervention ? `<p class="epi-text">${h(intervention.message)}</p>` : ''}${kind === 'intervene' ? '' : field('Decision', select('mc-medicine-decision', 'Decision', choices.map(item => [item, h(t(item))]), choices[0]))}${extra}${kind === 'controlled' ? field('Quantity (mg)', `<input ${decimalInput} id="mc-medicine-quantity"/>`) + administrationFields(null, false) : ''}${limitedTextField('mc-medicine-reason', kind === 'intervene' ? 'Recommendation' : kind === 'controlled' ? 'Reason (required)' : kind === 'response' ? 'Reason (optional when accepted)' : 'Reason', kind === 'intervene' ? 500 : 200, ['intervene', 'controlled'].includes(kind))}${errorBox('mc-error')}</form>`, footer('mc-medicine-action', 'Save'));
  // SIM13 4F7: the doctor opening it marks the recommendation read for the pharmacist (the server keeps the first opening).
  // A failed read receipt must not interrupt the answer, so it is not reported.
  if (intervention && !intervention.readAt && user()?.role !== 'pharmacist') app.api(`medication/interventions/${encodeURIComponent(id)}/read`, { patientId: record.patient.id }).catch(() => {});
}
function saveMedicineAction(form) {
  const kind = form.dataset.kind, id = encodeURIComponent(form.dataset.id), reason = value('mc-medicine-reason');
  const route = kind === 'response' ? `medication/interventions/${id}` : `medications/${id}/${({ intervene: 'intervene', controlled: 'controlled', antibiotic: 'antibiotic-review' })[kind]}`;
  const body = kind === 'intervene' ? { message: reason, requestId: value('mc-review-request') || null, type: value('mc-medicine-type') } : kind === 'response' && value('mc-medicine-decision') === 'Forwarded' ? { decision: 'Forwarded', reason, assignedTo: value('mc-medicine-forward') } : kind === 'controlled' ? { action: value('mc-medicine-decision'), quantity: decimal(value('mc-medicine-quantity')), reason, ...administrationValues() } : { decision: value('mc-medicine-decision'), reason };
  app.saveChange(route, body, 'Medication review saved.', { errorId: 'mc-error' });
}
export const editNonFormulary = item => nonFormularyDialog(item);
const activeStay = record => record.encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
// Discharge prompt: the doctor fixes the home medication list itself, one click per difference from the stay's prescriptions.
// `then` (e.g. back to the discharge dialog) runs when the doctor is done.
let reviewThen = null;
export function showHomeReview(then = reviewThen) {
  reviewThen = then;
  const record = app.record(), stay = activeStay(record);
  if (!stay) return;
  const rows = homeListReview(record, stay), dose = item => `${recordText(item.dose)} · ${recordText(item.route)} · ${medicationFrequency(item)}`;
  const button = (action, label, row, primary = false) => `<button type="button" class="${primary ? 'primary' : 'secondary'}-button" data-home-fix="${action}" data-id="${h(row.home?.id || row.medication.id)}"${row.medication ? ` data-fix-med="${h(row.medication.id)}"` : ''}>${h(t(label))}</button>`;
  const reason = (row, text = '', label = 'Stop reason') => `<input id="mc-home-reason-${h(row.home.id)}" maxlength="200" value="${h(text)}" placeholder="${h(t(label))}" aria-label="${h(t(label))}"/>`;
  const item = row => {
    const name = `<strong>${r((row.home || row.medication).name)}</strong>`;
    const [text, actions] = {
      change: () => [`${name}: ${h(t('home'))} ${h(dose(row.home))} · ${h(t('hospital'))} ${h(dose(row.medication))}`, button('update', 'Use the hospital dose', row, true) + button('confirm', 'Keep the home dose', row)],
      // SIM12 1W5: an already withheld medicine (apixaban held in the ED) can stay withheld for the stay; discharge asks again.
      withheld: () => [`${name} ${h(dose(row.home))}: ${h(t(row.kept ? 'Kept withheld in hospital' : 'Withheld in hospital'))}${(row.home.hold || row.medication?.holds?.at(-1))?.reason ? ' · ' + h((row.home.hold || row.medication.holds.at(-1)).reason) : ''}`, (row.home.hold && !row.kept ? button('keep-hold', 'Keep withheld in hospital', row, true) : '') + homeRestartFields(row.home) + button('confirm', 'Restart after discharge', row) + reason(row) + button('stop', 'Stop', row)],
      stopped: () => [`${name} ${h(dose(row.home))}: ${h(t('Stopped in hospital'))}${row.medication.stopReason ? ' · ' + h(row.medication.stopReason) : ''}`, reason(row, row.medication.stopReason || '') + button('stop', 'Stop at home', row, true) + button('confirm', 'Continue after discharge', row)],
      // On admission each home medicine is continued, withheld or stopped; at discharge kept or stopped.
      unprescribed: () => [`${name} ${h(dose(row.home))}: ${h(t('Not prescribed in hospital'))}`, (listedDrug(row.home) ? button('continue', 'Prescribe in hospital', row, true) : '') + button('confirm', 'Continue after discharge', row) + reason(row, '', 'Reason; for a hold, when to restart') + button('hold', 'Withhold in hospital', row) + button('stop', 'Stop', row)],
      new: () => [`${name} ${h(dose(row.medication))}: ${h(t('Hospital medicine, not on the home list'))}`, button('add', 'Add to the home list', row)],
    }[row.kind]();
    return `<li class="stack"><span>${text}</span><span class="row wrap">${actions}</span></li>`;
  };
  // SIM13 5D1: a hold kept for the stay still needs restart or stop at discharge, as the discharge summary counts it.
  const open = rows.filter(row => row.kind !== 'new').length, unprescribed = rows.filter(row => row.kind === 'unprescribed');
  app.openDialog('Home medicine decisions', `${app.patientIdentity()}<p class="small muted">${h(t('On admission, decide for each home medicine whether it continues in hospital, is withheld or stopped. After discharge the home medication list is the patient’s medicine list: the discharge summary and the next visit read it. Settle each difference from the hospital prescriptions.'))}</p>${rows.length ? `<ul class="stack">${rows.map(item).join('')}</ul>` : `<p class="empty">${h(t('The home medication list matches the hospital prescriptions.'))}</p>`}${open ? `<p class="small mc-alert-major" role="note">${h(t('{count} home medicines are still undecided. They stay on the list unchanged, and the discharge asks to confirm them.', { count: open }))}</p>` : ''}${errorBox('mc-error')}`,
    `${unprescribed.length > 1 ? `<button type="button" class="secondary-button" data-mc="home-review-keep-all" data-ids="${h(unprescribed.map(row => row.home.id).join(' '))}">${h(t('Keep all {count} on the home list, not given in hospital', { count: unprescribed.length }))}</button>` : ''}<button type="button" class="primary-button" data-mc="home-review-done">${h(t('Done'))}</button>`, 'Medications');
}
// SIM12 1W9: one click keeps every home medicine not prescribed in hospital on the list, one save after another.
function keepAllHome(ids, versions = new Map(app.record().homeMedications.map(item => [item.id, item.version]))) {
  const [id, ...rest] = ids;
  if (id) app.saveChange(`home-medications/${encodeURIComponent(id)}/confirm`, { expectedVersion: versions.get(id) }, 'Home medicine kept.', { errorId: 'mc-error', afterSave: () => rest.length ? keepAllHome(rest, versions) : showHomeReview() });
}
function fixHome(target) {
  const record = app.record(), home = (record.homeMedications || []).find(item => item.id === target.dataset.id), medication = record.medications.find(item => item.id === target.dataset.fixMed);
  const again = { errorId: 'mc-error', afterSave: () => showHomeReview() }, path = `home-medications/${encodeURIComponent(target.dataset.id)}`;
  // SIM17 HOME-ADD: the hospital order (IV, every 6 h) opens prefilled; the doctor sets the home form and frequency before it is saved.
  if (target.dataset.homeFix === 'add') return app.showPrescription(medication.drugId, null, true, false, { route: medication.route, dose: medication.dose, frequency: medication.frequency, ...prnLimits(medication), indication: recordText(medication.indication || ''), source: 'New prescription', afterSave: () => showHomeReview() });
  // SIM17 HOME-RESTART: a withheld medicine (apixaban) may restart on a set day.
  if (target.dataset.homeFix === 'confirm') return app.saveChange(`${path}/confirm`, restartValues(target.dataset.id), 'Home medicine kept.', again);
  if (target.dataset.homeFix === 'keep-hold') return app.saveChange(`${path}/confirm`, { keepHold: true }, 'Home medicine withheld in hospital.', again);
  if (target.dataset.homeFix === 'stop') return app.saveChange(`${path}/stop`, { reason: value(`mc-home-reason-${home.id}`) }, 'Home medicine stopped.', again);
  if (target.dataset.homeFix === 'hold') return app.saveChange(`${path}/hold`, { reason: value(`mc-home-reason-${home.id}`) }, 'Home medicine withheld in hospital.', again);
  // Continue in hospital: the prescription form opens with the home dose, to check and prescribe.
  if (target.dataset.homeFix === 'continue') { return app.showPrescription(listedDrug(home), null, false, false, { route: home.route, dose: home.dose, frequency: home.frequency, ...prnLimits(home), indication: home.indication || '', afterSave: () => showHomeReview() }); }
  // The hospital dose replaces the home dose; when, until when and who gives it stay as recorded.
  const { drugId, dose, route, frequency } = medication, details = Object.fromEntries(homeDetailKeys.filter(key => home[key] !== undefined).map(key => [key, home[key]]));
  return app.saveChange(path, { patientId: record.patient.id, drugId, dose, route, frequency, ...prnLimits(medication), indication: home.indication || medication.indication || '', source: home.source, ...details, changeReason: t('Changed in hospital') }, 'Home medication list updated.', { ...again, method: 'PUT' });
}
// The formulary medicine of a home entry: its own, or one of the same name for an entry typed before it was listed.
const listedDrug = home => home.drugId || formulary.find(drug => drug.name.toLowerCase() === home.name.toLowerCase() && drug.products.some(product => product.route === home.route))?.id || null;
export function nonFormularyDialog(replacing = null, name = '') {
  app.openDialog('Patient’s own medicine', `<form id="mc-non-formulary" class="note-form">${app.patientIdentity()}${field('Medicine', '<input id="mc-own-name" data-suggestions="mc-products" maxlength="200"/><datalist id="mc-products"></datalist>')}${field('Dose', '<input id="mc-own-dose" maxlength="200"/>')}${field('Route', select('mc-own-route', 'Route', otherRoutes.map(item => [item, h(t(item))]), 'Oral'))}${field('Frequency', frequencySelect('mc-own-frequency', Object.keys(doseTimes), replacing?.frequency || 'Once daily'))}${field('Allergy override reason', '<input id="mc-own-override" maxlength="200"/>')}${errorBox('mc-error')}</form>`, footer('mc-non-formulary', 'Prescribe'));
  if (!replacing) app.dialog.querySelector('#mc-own-name').value = name;
  if (replacing) { const form = app.dialog.querySelector('#mc-non-formulary'); form.dataset.replacing = replacing.id; for (const key of ['name', 'dose', 'route']) form.querySelector('#mc-own-' + key).value = replacing[key]; }
}
function patientMedicationSheet() {
  const record = app.record(), meds = (record.homeMedications || []);
  app.openDialog('Patient medication sheet', `${printHeader()}${app.patientIdentity()}<table><thead><tr>${['Medicine', 'Dose', 'Route', 'Frequency', 'Status', 'Reason'].map(item => `<th>${h(t(item))}</th>`).join('')}</tr></thead><tbody>${meds.map(item => { const stop = hospitalStop(record, item); return `<tr><td>${r(item.name)}</td><td>${r(item.dose)}</td><td>${r(item.route)}</td><td>${h(medicationFrequency(item))}</td><td>${h(t(stop ? 'Stopped in hospital' : homeCourseEnded(item) ? 'Course ended' : item.status))}</td><td>${h(stop?.stopReason || item.stopReason || item.changeReason || '')}</td></tr>`; }).join('')}</tbody></table>`, `<button class="primary-button" data-epi-print>${h(t('Print'))}</button>`);
}
// ---------------------------------------------------------------- install
export function installMedicationChart(context) {
  app = context;
  installProductSearch(app.root);
  installProductSearch(app.dialog);
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./medication-chart.css', import.meta.url).href }));
  const click = event => {
    const target = event.target.closest('[data-mc], [data-home-fix], [data-mc-tab], [data-mc-adjust], [data-mc-switch], [data-mc-erx-retry], [data-mc-paper-print], [data-mc-erx-annul], [data-mc-verify], [data-mc-verify-confirm], [data-mc-unverify], [data-mc-intervene], [data-mc-controlled], [data-mc-antibiotic], [data-mc-response], [data-mc-effect], [data-mc-mtp], [data-mc-blood], [data-mc-blood-panel], [data-mc-countersign], [data-mc-approve], [data-mc-reject], [data-mc-supply], [data-mc-reaction], [data-mc-label], [data-mc-drug], [data-mc-prior], [data-mc-prior-remove], [data-mc-protocol]');
    if (!target) return;
    const { dataset } = target;
    if (dataset.mcAdjust) {
      const result = JSON.parse(dataset.mcAdjust), prefix = target.closest('#mc-erx-form') ? '#mc-erx-' : '#rx-';
      app.dialog.querySelector(prefix + 'dose').value = result.dose;
      const frequency = app.dialog.querySelector(prefix + 'frequency');
      frequency.value = result.frequency;
      return frequency.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (dataset.mcSwitch) {
      // The new medicine starts at the current one's next dose; saving also ends the current one then.
      const holder = document.createElement('div'), start = app.dialog.querySelector('#rx-start');
      holder.innerHTML = app.timeField('rx-start', 'Start', dataset.at);
      start.value = holder.querySelector('input').value;
      app.dialog.querySelector('#rx-form').dataset.switchFrom = dataset.mcSwitch;
      return start.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (dataset.mcEffect) return app.saveChange(`doses/${encodeURIComponent(dataset.mcEffect)}/effect`, { patientId: app.state.patientId, effect: value('mc-dose-effect') }, 'Effect evaluation saved.', { errorId: 'dose-error' });
    if (dataset.mcPaperPrint) return paperPrescription([dataset.mcPaperPrint]);
    if (dataset.mcErxRetry) return app.saveChange(`medication/e-prescriptions/${encodeURIComponent(dataset.mcErxRetry)}/retry`, {}, 'E-prescription retried (demo).');
    if (dataset.mcErxAnnul) return app.openDialog('Annul e-prescription', `<form id="mc-erx-annul" data-id="${h(dataset.mcErxAnnul)}">${field('Reason', '<input id="mc-erx-annul-reason" maxlength="200"/>')}${errorBox('mc-error')}</form>`, footer('mc-erx-annul', 'Annul'));
    if (dataset.mcVerify) return verifyDialog(dataset.mcVerify);
    if (dataset.mcVerifyConfirm) return app.saveChange(`medications/${encodeURIComponent(dataset.mcVerifyConfirm)}/verify`, {}, 'Pharmacist verification saved.', { errorId: 'mc-error' });
    if (dataset.mcUnverify) return app.saveChange(`medications/${encodeURIComponent(dataset.mcUnverify)}/unverify`, {}, 'Pharmacist verification undone.');
    for (const kind of ['intervene', 'controlled', 'antibiotic', 'response']) if (dataset['mc' + kind[0].toUpperCase() + kind.slice(1)]) return medicineActionDialog(kind, dataset['mc' + kind[0].toUpperCase() + kind.slice(1)]);
    if (dataset.mcTab) { view().tab = dataset.mcTab; return app.render(); }
    if (dataset.homeFix) return fixHome(target);
    if (dataset.mc === 'home-review') return showHomeReview(null);
    if (dataset.mc === 'home-review-keep-all') return keepAllHome(dataset.ids.split(' '));
    if (dataset.mc === 'home-review-done') { const then = reviewThen; reviewThen = null; app.closeDialog(); return then?.(); }
    if (dataset.mcMtp) return mtpAction(dataset.mcMtp);
    if (dataset.mcBlood) return bloodDialog(dataset.mcBlood);
    if (dataset.mcBloodPanel) return bloodDialog(dataset.mcBloodOrder, dataset.mcBloodPanel);
    if (dataset.mcCountersign) return app.saveChange(`medications/${encodeURIComponent(dataset.mcCountersign)}/countersign`, {}, 'Verbal order countersigned.');
    if (dataset.mcApprove) return approveDialog(dataset.mcApprove);
    if (dataset.mc === 'authorize') return authorizationDialog();
    if (dataset.mc === 'revoke-authorization') return revokeAuthorization(dataset.id);
    if (dataset.mcReject) return rejectDialog(dataset.mcReject);
    if (dataset.mcSupply) return app.saveChange(`medications/${encodeURIComponent(dataset.mcSupply)}/supply`, { status: dataset.status }, 'Pharmacy order updated.');
    if (dataset.mcReaction) return reactionDialog(dataset.mcReaction);
    if (dataset.mcPrior) return priorDoseDialog(dataset.mcPrior);
    if (dataset.mcPriorRemove) return removePriorDoseDialog(dataset.mcPriorRemove);
    if (dataset.mcProtocol) return startProtocol(dataset.mcProtocol);
    if (dataset.mcLabel) return labelDialog(dataset.mcLabel);
    if (dataset.mcDrug) return formularyDialog(dataset.mcDrug);
    ({
      'enoxaparin-prophylaxis': () => applyWeightDose(false), 'enoxaparin-treatment': () => applyWeightDose(true), 'non-formulary': () => nonFormularyDialog(), 'first-dose-now': () => { const first = app.dialog.querySelector('[name="rx-timing"][value="first"]'); first.checked = true; first.dispatchEvent(new Event('change', { bubbles: true })); }, 'times-from-first': () => { const interval = app.dialog.querySelector('[name="rx-timing"][value="interval"]'); interval.checked = true; interval.dispatchEvent(new Event('change', { bubbles: true })); }, 'medication-sheet': patientMedicationSheet, 'pharmacist-review': () => pharmacistReviewDialog(dataset.patientId), 'request-pharmacist-review': reviewRequestDialog,
      // A listed mg/kg dose fills the calculator first; the order then keeps the mg/kg dose (see rxValues in app.js).
      'weight-dose-pick': () => { app.dialog.querySelector('#rx-mgkg').value = app.num(Number(dataset.mgkg)); click({ target: app.dialog.querySelector('[data-mc="weight-dose"]') }); },
      'weight-dose': () => { const mgkg = decimal(value('rx-mgkg')), weight = Number(app.dialog.querySelector('#rx-mgkg').dataset.weight); if (mgkg > 0 && weight) { const input = app.dialog.querySelector('#rx-dose'); input.value = recordText(perKgDose(mgkg, weight, app.dialog.querySelector('#rx-mgkg').dataset.unit)); input.dispatchEvent(new Event('input', { bubbles: true })); app.dialog.querySelector('#rx-mgkg').dispatchEvent(new Event('input', { bubbles: true })); } },
      'erx-dose': () => { const input = app.dialog.querySelector('#mc-erx-dose'); input.value = dataset.dose; input.dispatchEvent(new Event('change', { bubbles: true })); },
      'verbal-order': () => app.showPrescription(null, null, false, true), reaction: () => reactionDialog(), 'query-centre': queryCentre,
      fhir: fhirDialog, 'download-fhir': downloadFhir, eprescribe: ePrescriptionDialog, 'blood-order': bloodOrderDialog, mtp: mtpDialog, 'print-page': () => print(),
      'send-national': () => app.saveChange('medication/national-list', { patientId: app.state.patientId }, 'Medication list sent to the national medication list (demo).', { errorId: 'mc-error' }),
    })[dataset.mc]?.();
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  const submit = event => {
    const handlers = { 'mc-erx-annul': () => app.saveChange(`medication/e-prescriptions/${encodeURIComponent(event.target.dataset.id)}/annul`, { reason: value('mc-erx-annul-reason') }, 'E-prescription annulled (demo).', { errorId: 'mc-error' }), 'mc-medicine-action': () => saveMedicineAction(event.target), 'mc-non-formulary': () => app.saveChange('medications' + (event.target.dataset.replacing ? '/' + encodeURIComponent(event.target.dataset.replacing) : ''), { patientId: app.state.patientId, nonFormulary: true, name: value('mc-own-name'), dose: value('mc-own-dose'), route: value('mc-own-route'), frequency: value('mc-own-frequency'), allergyOverride: value('mc-own-override') }, 'Prescription saved.', { errorId: 'mc-error', method: event.target.dataset.replacing ? 'PUT' : 'POST' }), 'mc-reaction-form': saveReaction, 'mc-review-form': () => app.saveChange('medication/reviews', { requestId: value('mc-review-request') || null, patientId: event.target.dataset.patient, assignedTo: value('mc-review-doctor'), type: value('mc-review-type'), ...(value('mc-review-medication') ? { medicationId: value('mc-review-medication') } : {}), message: value('mc-review-message') }, 'Pharmacist recommendation sent.', { errorId: 'mc-error' }), 'mc-review-request-form': () => app.saveChange('medication/review-requests', { patientId: app.state.patientId, ...(value('mc-request-medication') ? { medicationId: value('mc-request-medication') } : {}), ...(value('mc-request-message') ? { message: value('mc-request-message') } : {}) }, 'Pharmacist review requested.', { errorId: 'mc-error' }), 'mc-other-form': saveOtherHome, 'mc-centre-form': saveCentre, 'mc-erx-form': saveEPrescriptions, 'mc-drug-form': saveFormulary, 'mc-blood-form': saveBloodOrder, 'mc-settings-form': saveSettings,
      'mc-authorize-form': () => {
        const [drugId, route] = value('mc-authorize-drug').split('|');
        app.saveChange('medication/authorizations', { patientId: app.state.patientId, encounterId: event.target.dataset.visit, drugId, route, validThrough: value('mc-authorize-through'), reason: value('mc-authorize-reason') }, 'Medicine authorized in advance.', { errorId: 'mc-error' });
      },
      'mc-revoke-form': () => app.saveChange('medication/authorizations/revoke', { patientId: app.state.patientId, id: event.target.dataset.id }, 'Authorization revoked.', { errorId: 'mc-error' }),
      'mc-approve-form': () => app.saveChange(`medications/${encodeURIComponent(event.target.dataset.id)}/approve`, { reason: value('mc-approve-reason') }, 'Prescription approved and ordered from the pharmacy.', { errorId: 'mc-error' }),
      'mc-reject-form': () => app.saveChange(`medications/${encodeURIComponent(event.target.dataset.id)}/reject`, { reason: value('mc-reject-reason') }, 'Prescription rejected.', { errorId: 'mc-error' }),
      'mc-blood-action': () => saveBloodAction(event.target), 'mc-mtp-form': saveMtp,
      'mc-prior-remove-form': () => app.saveChange('doses', { patientId: app.state.patientId, medicationId: event.target.dataset.medication, doseId: event.target.dataset.id, action: 'planned', reason: value('mc-prior-remove-reason') }, 'Administration removed.', { errorId: 'mc-error' }),
      'mc-prior-form': () => { try { app.saveChange('doses', { patientId: app.state.patientId, medicationId: event.target.dataset.id, action: 'given', time: app.readInputTime('#mc-prior-time'), elsewhere: value('mc-prior-source') }, 'Dose given elsewhere recorded.', { errorId: 'mc-error' }); } catch (error) { showError(error.message, 'mc-error'); } },
      'mc-mtp-stop': () => app.saveChange(`blood-orders/mtp/${encodeURIComponent(event.target.dataset.id)}/stop`, value('mc-mtp-reason') ? { reason: value('mc-mtp-reason') } : {}, 'Massive transfusion protocol stopped.', { errorId: 'mc-error' }) };
    if (!handlers[event.target.id]) return;
    event.preventDefault();
    const limitedText = event.target.querySelector('[data-mc-text-limit]');
    if (limitedText && !validateTextLength(limitedText)) {
      limitedText.reportValidity();
      return;
    }
    handlers[event.target.id]();
  };
  app.root.addEventListener('submit', submit);
  app.dialog.addEventListener('submit', submit);
  // The mg/kg helper shows the dose it would apply before Apply is pressed.
  app.dialog.addEventListener('input', event => {
    if (event.target.matches('[data-mc-text-limit]')) validateTextLength(event.target);
    if (event.target.id !== 'rx-mgkg') return;
    const weight = Number(event.target.dataset.weight), dose = decimal(event.target.value) * weight;
    // SIM16: an IU/kg dose is given in whole IU.
    if (event.target.dataset.unit === 'IU') { app.dialog.querySelector('#rx-mgkg-result').textContent = dose > 0 ? t('= {dose} IU for {weight} kg', { dose: Math.round(dose), weight: app.num(weight) }) : ''; return; }
    if (event.target.dataset.unit === 'mcg') { app.dialog.querySelector('#rx-mgkg-result').textContent = dose > 0 ? t('= {dose} mcg for {weight} kg', { dose: app.num(Math.round(dose * 10) / 10), weight: app.num(weight) }) : ''; return; }
    // SIM14 2N6: the order rounds to 0.1 mg; show the exact product too when they differ (5 mg/kg × 2.05 kg = 10.25 mg → 10.3 mg).
    const exact = Number(dose.toFixed(3)), rounded = Number(dose.toFixed(1));
    app.dialog.querySelector('#rx-mgkg-result').textContent = dose > 0 ? t(exact === rounded ? '= {dose} mg for {weight} kg' : '= {exact} mg for {weight} kg, rounded to {dose} mg', { exact: app.num(exact), dose: app.num(rounded), weight: app.num(weight) }) : '';
  });
  app.root.addEventListener('change', event => {
    const keys = { 'mc-ward': 'ward', 'mc-from': 'from', 'mc-to': 'to', 'mc-group': 'group', 'mc-route': 'route', 'mc-department': 'chartDepartment' };
    if (keys[event.target.id]) { view()[keys[event.target.id]] = inputValue(event.target); app.render(); }
  });
  app.root.addEventListener('input', event => {
    if (event.target.id !== 'mc-query') return;
    view().query = event.target.value;
    app.render();
    const input = app.root.querySelector('#mc-query');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  app.dialog.addEventListener('input', event => {
    if (event.target.id === 'dose-scan') checkDoseScan(event.target);
    if (event.target.id === 'dose-glucose') showCorrectionDose(event.target);
    const form = event.target.closest('#mc-blood-action');
    if (form?.dataset.actionName === 'check') previewCheck(bloodOrder(form.dataset.order));
  });
  app.dialog.addEventListener('change', event => {
    if (event.target.id === 'mc-review-medication') {
      const record = app.records().find(item => item.patient.id === event.target.form.dataset.patient);
      app.dialog.querySelector('#mc-requests').innerHTML = requestField(record, event.target.value);
    }
    // SIM14 2O5: an emergency order is needed now unless the doctor already chose a time within the hour.
    if (event.target.id === 'mc-blood-urgency' && event.target.value === 'Emergency') {
      let needed = NaN;
      try { needed = Date.parse(app.readInputTime('#mc-blood-needed')); } catch { /* replaced below */ }
      if (!(needed <= Date.parse(getDemoNow()) + 3600000)) app.dialog.querySelector('#mc-blood-needed-field').outerHTML = app.timeField('mc-blood-needed', 'Needed at', getDemoNow());
    }
    if (event.target.id === 'dose-wristband') {
      const notice = event.target.form?.querySelector('.dialog-error');
      const mismatch = t('Wrong patient: the wristband does not match this chart.');
      if (notice && (notice.hidden || notice.textContent === mismatch)) {
        notice.hidden = doseWristband(app.record().patient, event.target.value) !== null;
        notice.textContent = notice.hidden ? '' : mismatch;
      }
    }
    const form = event.target.closest('#mc-blood-action');
    if (form?.dataset.actionName === 'crossmatch') previewCrossmatch(bloodOrder(form.dataset.order));
    if (form?.dataset.actionName === 'check') previewCheck(bloodOrder(form.dataset.order));
  });
}
