// r4 Patient case: overview alerts and icons, extra patient details (height, isolation, disabilities, treatment limitations,
// contact persons, insurance, studies, belongings), the EHIF insurance mock, patient search, case duration, prior cases
// from the legacy archive, body diagram markers and prescription-change notices. Shared by the browser and the API.
import { getDemoNow, tallinnDate, kinRelations, patientRecords, emptyListText } from './model.js';
import { departments } from './wards.js';
import { parsePersonalCode, ageOn } from './adt.js';
import { patientIdsOf } from './care-teams.js';
import { recordText } from './i18n.js';
import { textMatches } from './search.js';
import { calculateScore, findScore } from './scores.js';

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const today = () => tallinnDate(getDemoNow());

// ---- Extra patient details, stored with the other details (patient_details) and their revisions ----
export const isolationCategories = ['Contact', 'Droplet', 'Airborne', 'Protective', 'Contact and droplet'];
export const dischargeDelayReasons = ['Awaiting care placement', 'Clinical instability', 'Transport unavailable', 'Social barrier', 'Other'];
export const careProfiles = ['General care', 'Intensive care'];
export const resuscitationChoices = ['Full resuscitation', 'Do not attempt resuscitation'];
// NIV as the ceiling: non-invasive ventilation is given, intubation is not (FF3).
export const limitationChoices = ['No intensive care', 'No intubation', 'NIV as the ceiling of treatment', 'No non-invasive ventilation', 'No vasopressors', 'No dialysis', 'No surgery', 'Comfort care only'];
export const languageChoices = ['Estonian', 'Russian', 'English', 'Ukrainian', 'Finnish', 'Latvian', 'Other'];
export const donorChoices = ['Not recorded', 'Consents to organ donation', 'Refuses organ donation'];
export const contactRoles = ['Contact person', 'Legal representative', 'Guardian'];
export const storagePlaces = ['With the patient', 'Held by unit', 'Ward safe', 'Hospital safe', 'Given to next of kin'];
export const belongingStatuses = ['Stored', 'Returned'];
// Planned observation rounds: quarter-hour times of day; a monitoring interval gives rounds every N hours from 06:00.
export const quarterHours = Array.from({ length: 96 }, (_, index) => `${String(Math.floor(index / 4)).padStart(2, '0')}:${String(index % 4 * 15).padStart(2, '0')}`);
export const observationTimesEvery = hours => [...new Set(Array.from({ length: Math.ceil(24 / hours) }, (_, index) => quarterHours[Math.round((6 + index * hours) * 4) % 96]))].toSorted().map(time => ({ time }));
// columns: { key, label, options | multi | max | type: 'date', past (not after today), optional }
export const caseDetails = {
  implants: { label: 'Implants', rows: 20, columns: [{ key: 'label', label: 'Implant', max: 120 }, { key: 'identifier', label: 'Implant identifier', max: 120 }, { key: 'mrStatus', label: 'MR status', options: ['Safe', 'Conditional', 'Unsafe', 'Unknown'] }, { key: 'mrConditions', label: 'MR conditions', max: 300, optional: true }] },
  allergyDetails: { label: 'Structured allergies', rows: 30, columns: [
    { key: 'allergen', label: 'Allergen or ATC code', max: 120 }, { key: 'reaction', label: 'Reaction', options: ['Unknown', 'Rash', 'Urticaria', 'Anaphylaxis', 'Angioedema', 'Bronchospasm', 'Gastrointestinal symptoms', 'Other'] },
    { key: 'reactionDetails', label: 'Reaction description', max: 300, optional: true },
    { key: 'severity', label: 'Severity', options: ['Unknown', 'Mild', 'Moderate', 'Severe'] }, { key: 'certainty', label: 'Allergy certainty', options: ['Unknown', 'Suspected', 'Confirmed', 'Refuted'] },
    { key: 'type', label: 'Reaction category', options: ['Unknown', 'Allergy', 'Intolerance'], optional: true },
    { key: 'timing', label: 'Reaction timing', options: ['Unknown', 'Immediate', 'Delayed'], optional: true },
    { key: 'onset', label: 'Reaction date', type: 'partialDate', past: true, optional: true },
    { key: 'naranjo', label: 'Naranjo causality assessment', type: 'naranjo', optional: true },
  ] },
  heightCm: { label: 'Height', number: { min: 30, max: 250, step: 0.5, unit: 'cm' } },
  isolation: { label: 'Isolation precautions', rows: 6, columns: [{ key: 'category', label: 'Precaution', options: isolationCategories }, { key: 'reason', label: 'Reason', max: 120 }, { key: 'since', label: 'Since', type: 'date', past: true }] },
  // Preferred language and whether an interpreter is needed (N7), shown in the header when it matters.
  language: { label: 'Language and interpreter', single: true, columns: [{ key: 'language', label: 'Preferred language', options: languageChoices }, { key: 'interpreter', label: 'Interpreter needed', options: ['No', 'Yes'] }, { key: 'note', label: 'Note', max: 120, optional: true }] },
  disabilities: { label: 'Disabilities and impairments', rows: 10, columns: [{ key: 'text', label: 'Disability or impairment', max: 120 }] },
  // SIM13 4N2: a short safety note every staff member sees in the chart header (e.g. aphasia: use yes/no questions).
  staffAlerts: { label: 'Staff alerts', rows: 5, columns: [{ key: 'text', label: 'Alert for staff', max: 160 }] },
  directives: { label: 'Treatment limitations and directives', single: true, columns: [
    { key: 'resuscitation', label: 'Resuscitation', options: resuscitationChoices }, { key: 'limitations', label: 'Treatment limitations', multi: limitationChoices },
    { key: 'organDonor', label: 'Organ donation wish', options: donorChoices }, { key: 'advanceDirective', label: 'Advance directive', max: 300, optional: true },
    { key: 'decidedAt', label: 'Decided at', type: 'datetime', past: true }, { key: 'decidedBy', label: 'Decided by', max: 80 }, { key: 'consiliumId', label: 'Consilium', type: 'consilium', optional: true },
  ] },
  contacts: { label: 'Other contact persons', rows: 6, columns: [{ key: 'name', label: 'Name', max: 80 }, { key: 'role', label: 'Role', options: contactRoles }, { key: 'relation', label: 'Relationship', options: kinRelations, choose: true }, { key: 'phone', label: 'Phone', max: 24, optional: true, phone: true },
    // The patient's consent to tell this person about her care (e.g. by phone); "No" shows in red wherever the contact is listed.
    { key: 'information', label: 'May receive information', options: ['Yes', 'No'], optional: true }] },
  // SIM17: the kind tells billing which cover applies; an EHIC (European health insurance card) bills the Health Insurance Fund.
  otherInsurance: { label: 'Other insurance', rows: 5, columns: [{ key: 'kind', label: 'Insurance type', options: ['Private insurance', 'EHIC', 'Replacement certificate'], optional: true }, { key: 'insurer', label: 'Insurer', max: 80 }, { key: 'policy', label: 'Policy or card number', max: 40 }, { key: 'validUntil', label: 'Valid until', type: 'date', optional: true }] },
  studies: { label: 'Clinical studies', rows: 5, columns: [{ key: 'study', label: 'Study', max: 120 }, { key: 'since', label: 'Since', type: 'date', past: true, optional: true }] },
  belongings: { label: 'Belongings', rows: 20, columns: [{ key: 'item', label: 'Item', max: 120 }, { key: 'place', label: 'Stored at', options: storagePlaces, choose: true }, { key: 'storageDetail', label: 'Unit or storage details', max: 120, optional: true }, { key: 'status', label: 'Status', options: belongingStatuses }] },
  insurance: { label: 'EHIF insurance (demo)', readOnly: true },
  observationTimes: { label: 'Planned observation times', rows: 96, columns: [{ key: 'time', label: 'Time', options: quarterHours }] },
};
export const caseDetailTypes = Object.keys(caseDetails);

function columnValue(column, value) {
  if (column.type === 'naranjo') {
    if (value === null || value === undefined || value === '') return null;
    calculateScore(findScore({}, 'naranjo'), value);
    return { ...value };
  }
  const empty = value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length && !column.multi);
  if (empty) { if (column.optional) return null; fail(400, `Enter ${column.label.toLowerCase()}.`); }
  if (column.options) { if (!column.options.includes(value)) fail(400, `Choose a listed ${column.label.toLowerCase()}.`); return value; }
  if (column.multi) {
    if (!Array.isArray(value) || value.some(item => !column.multi.includes(item)) || new Set(value).size !== value.length) fail(400, `Choose listed ${column.label.toLowerCase()}.`);
    return column.multi.filter(item => value.includes(item));
  }
  if (column.type === 'datetime') {
    const at = typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
    if (!Number.isFinite(at)) fail(400, `Enter ${column.label.toLowerCase()} as a date and time.`);
    if (column.past && at > Date.parse(getDemoNow()) + 60000) fail(400, `${column.label} cannot be in the future.`);
    return new Date(at).toISOString();
  }
  if (column.type === 'consilium') { if (typeof value !== 'string' || !/^[\w-]{1,40}$/.test(value)) fail(400, 'Choose a consilium of this patient.'); return value; }
  // A reaction often remembered only by year or month: YYYY, YYYY-MM or YYYY-MM-DD.
  if (column.type === 'partialDate') {
    if (typeof value !== 'string' || !/^\d{4}(-\d{2}){0,2}$/.test(value) || value < '1900' || !isDate((value + '-01-01').slice(0, 10))) fail(400, `Enter the ${column.label.toLowerCase()} as a year, a month and year, or a full date.`);
    if (column.past && value > today().slice(0, value.length)) fail(400, `${column.label} cannot be in the future.`);
    return value;
  }
  if (column.type === 'date') {
    if (!isDate(value)) fail(400, `Enter ${column.label.toLowerCase()} as a date.`);
    if (column.past && value > today()) fail(400, `${column.label} cannot be in the future.`);
    return value;
  }
  if (typeof value !== 'string' || !value.trim() || value.trim().length > column.max || /[\u0000-\u001f\u007f]/.test(value)) fail(400, `${column.label} must contain 1 to ${column.max} valid characters.`);
  if (column.phone && !/^\+?[0-9][0-9 ()-]{4,22}$/.test(value.trim())) fail(400, 'Enter a valid phone number.');
  return value.trim();
}
const rowValue = (definition, row) => {
  if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).some(key => !definition.columns.some(column => column.key === key))) fail(400, 'The request contains an unsupported field.');
  return Object.fromEntries(definition.columns.map(column => [column.key, columnValue(column, row[column.key])]));
};
// Validates one extra detail; returns the value to store. Empty lists and cleared values are stored as [] or null.
export function caseDetailValue(field, value) {
  const definition = caseDetails[field];
  if (!definition) fail(404, 'This patient detail cannot be edited.');
  if (definition.readOnly) fail(400, 'The EHIF insurance status comes from the insurance query.');
  if (definition.number) {
    if (value === null) return null;
    const { min, max } = definition.number;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || Math.abs(Math.round(value * 2) - value * 2) > 1e-6) fail(400, `Enter a height from ${min} to ${max} cm in steps of 0.5.`);
    return value;
  }
  if (definition.single) return value === null ? null : rowValue(definition, value);
  if (!Array.isArray(value) || value.length > definition.rows) fail(400, `Record up to ${definition.rows} entries.`);
  const rows = value.map(row => rowValue(definition, row));
  return field === 'observationTimes' ? rows.toSorted((a, b) => a.time.localeCompare(b.time)) : rows;
}
// Undefined details read as empty; the seeded records do not carry them.
export const caseDetail = (patient, field) => patient[field] ?? (caseDetails[field].rows ? [] : null);

// ---- EHIF insurance status (demo) ----
// A local stand-in for the Estonian Health Insurance Fund query: the answer is derived from the personal code, no network.
export function ehifResponse(patient, now = getDemoNow()) {
  const parsed = patient?.personalCode && patient.identityDocument?.number !== patient.personalCode &&
    (parsePersonalCode(patient.personalCode) || patientRecords.find(item => item.patient.personalCode === patient.personalCode)?.patient);
  if (!parsed) fail(422, 'The EHIF query needs a valid Estonian personal identification code.');
  const age = ageOn(parsed.dob, tallinnDate(now)), sum = [...patient.personalCode].reduce((total, digit) => total + Number(digit), 0);
  const base = { insurer: 'Estonian Health Insurance Fund', checkedAt: now, reference: `EHIF-DEMO-${patient.personalCode.slice(-4)}-${String(sum).padStart(3, '0')}`, source: 'Demo' };
  if (age >= 65) return { ...base, status: 'Insured', basis: 'Old-age pension', validUntil: null };
  if (age < 19) return { ...base, status: 'Insured', basis: 'Child under 19', validUntil: `${Number(parsed.dob.slice(0, 4)) + 19}${parsed.dob.slice(4)}` };
  if (patient.personalCode === '99000002062' || sum % 11 === 9) return { ...base, status: 'Not insured', basis: null, validUntil: null };
  // SIM14 4O15: the demo cover runs to the end of January of next year, so a later demo date never reads as expired.
  return { ...base, status: 'Insured', basis: 'Employment contract', validUntil: `${Number(tallinnDate(now).slice(0, 4)) + 1}-01-31` };
}

// A local lookup has no side effects. Keep explicit query results and their audit trail separate.
export function insuranceAt(patient, at = getDemoNow()) {
  if (!patient?.personalCode || patient.identityDocument?.number === patient.personalCode) return null;
  const saved = patient.insurance;
  if (saved && (!saved.checkedAt || tallinnDate(saved.checkedAt) === tallinnDate(at))) {
    return saved.validUntil && saved.validUntil < tallinnDate(at) ? { ...saved, status: 'Insurance expired' } : saved;
  }
  try { return ehifResponse(patient, at); }
  catch (error) { if (error.status !== 422) throw error; return null; }
}

// ---- Age under one year in months and days ----
export function ageParts(dob, on = today()) {
  if (!dob) return null;
  const years = ageOn(dob, on);
  if (years >= 1) return { years };
  const [y, m, d] = dob.split('-').map(Number), [ty, tm, td] = on.split('-').map(Number);
  let months = (ty - y) * 12 + (tm - m) - (td < d ? 1 : 0);
  const anchor = new Date(Date.UTC(y, m - 1 + months, d));
  const days = Math.round((Date.parse(on + 'T00:00:00Z') - anchor.getTime()) / 86400000);
  return { years: 0, months, days };
}

// ---- Patient search: every word must match; * and ? are wildcards ----
export function searchTerms(record) {
  const { patient } = record, dob = patient.dob || '';
  const [y, m, d] = dob.split('-');
  return [patient.name, ...patient.name.split(/\s+/), patient.personalCode, patient.identityDocument?.number, patient.id, dob, dob && `${d}.${m}.${y}`, dob && `${d}/${m}/${y}`,
    ...record.encounters.map(item => item.id), ...(record.legacyCases || []).map(item => item.id), ...(record.imaging || []).map(item => item.accession)].filter(Boolean);
}
export function patientMatches(record, query, locale = 'en') {
  return !String(query || '').trim() || textMatches(searchTerms(record), query, locale);
}

// ---- Case type, duration and prior cases ----
// An admission straight from an emergency visit (within 12 hours) is an emergency case; otherwise it is elective.
export function admissionKind(record, encounter) {
  if (!encounter) return null;
  if (encounter.type === 'Emergency') return 'Emergency';
  if (encounter.type !== 'Inpatient') return null;
  const start = Date.parse(encounter.start);
  const fromEmergency = record.encounters.some(item => item.type === 'Emergency' && Date.parse(item.start) <= start && (!item.end || Date.parse(item.end) >= start - 12 * 3600000));
  return fromEmergency || /emergency|acute|ER\b|EMO/i.test(encounter.reason || '') ? 'Emergency' : 'Elective';
}
export const hourUnitChoices = () => departments.flatMap(department => department.wards.map(ward => [ward.id, ward.label]));
const wardIdOf = label => departments.flatMap(department => department.wards).find(ward => ward.label === label)?.id || null;
// Length of the active case: hours for the units configured to count hours (and emergency visits), else bed days.
// Visit list filters: place (clinic or ward, the location before " · "), encounter type, period in years and date order.
export const encounterPlace = item => (item.location || '').split(' · ')[0];
export const encounterPeriods = [0, 1, 5, 10];
export function filterEncounters(encounters, { place = '', type = '', years = 0, oldestFirst = false } = {}, now = getDemoNow()) {
  const since = years ? Date.parse(now) - years * 365.25 * 86400000 : -Infinity;
  return encounters.filter(item => (!place || encounterPlace(item) === place) && (!type || item.type === type) && Date.parse(item.start) >= since)
    .toSorted((a, b) => (Date.parse(a.start) - Date.parse(b.start)) * (oldestFirst ? 1 : -1));
}
export function caseDuration(record, config, now = getDemoNow()) {
  // A day care case counts hours; other outpatient visits have no case duration.
  const encounter = record.encounters.find(item => item.status === 'Active' && item.type !== 'Outpatient') || record.encounters.find(item => item.status === 'Active' && item.label === 'Day hospital');
  if (!encounter) return null;
  const hours = Math.max(0, Math.floor((Date.parse(now) - Date.parse(encounter.start)) / 3600000));
  if (encounter.type === 'Outpatient') return { unit: 'hours', value: hours, encounterId: encounter.id };
  const wardId = encounter.type === 'Emergency' ? 'ed' : wardIdOf(record.patient.location?.ward);
  if ((config?.hourUnits || []).includes(wardId)) return { unit: 'hours', value: hours, encounterId: encounter.id };
  const days = Math.round((Date.parse(tallinnDate(now) + 'T00:00:00Z') - Date.parse(tallinnDate(encounter.start) + 'T00:00:00Z')) / 86400000);
  return { unit: 'days', value: days + 1, bedDays: days, encounterId: encounter.id };
}

// Fictional earlier cases from the previous hospital information system, read-only.
export const legacyArchive = [
  { id: 'LEG-2024-01187', patientId: 'DEMO-2048', type: 'Emergency', label: 'Emergency visit', start: '2024-03-14T21:10:00+02:00', end: '2024-03-15T02:40:00+02:00', department: 'Emergency department', diagnoses: ['K80.2', 'R10.1'], summary: 'Biliary colic after a fatty meal. Ultrasound showed gallbladder stones without cholecystitis. Discharged home with analgesia and a surgical outpatient referral.' },
  { id: 'LEG-2018-00452', patientId: 'DEMO-2051', type: 'Outpatient', label: 'Outpatient visit', start: '2018-05-09T10:00:00+03:00', end: '2018-05-09T10:30:00+03:00', department: 'Internal medicine', diagnoses: ['I10'], summary: 'Essential hypertension confirmed with home readings. Ramipril started; follow-up with the family doctor.' },
  { id: 'LEG-2021-02210', patientId: 'DEMO-2051', type: 'Inpatient', label: 'Hospital admission', start: '2021-11-02T14:00:00+02:00', end: '2021-11-05T11:00:00+02:00', department: 'Internal medicine', diagnoses: ['R55', 'I95.1'], summary: 'Admitted after a syncope. Orthostatic hypotension on standing tests; the antihypertensive dose was reduced. No arrhythmia on telemetry.' },
  { id: 'LEG-2016-00931', patientId: 'DEMO-2062', type: 'Outpatient', label: 'Outpatient visit', start: '2016-02-18T09:00:00+02:00', end: '2016-02-18T09:20:00+02:00', department: 'Internal medicine', diagnoses: ['M54.5'], summary: 'Low back pain without red flags. Physiotherapy referral and advice to stay active.' },
];
export const legacyCases = patientId => legacyArchive.filter(item => item.patientId === patientId);

// ---- Overview configuration ----
export const overviewIcons = [['allergy', 'Allergies'], ['isolation', 'Isolation'], ['disability', 'Disabilities'], ['implant', 'Implants'], ['directives', 'Treatment limitations'], ['critical', 'Critical diagnoses'], ['conditions', 'Important conditions'], ['study', 'Clinical studies'], ['forms', 'Signed consents and refusals']];
export const overviewFields = [['caseKind', 'Emergency or elective case'], ['duration', 'Case duration'], ['insurance', 'EHIF insurance'], ['otherInsurance', 'Other insurance'], ['bloodType', 'Blood type'], ['weightKg', 'Weight'], ['heightCm', 'Height'], ['bmi', 'Body mass index'], ['dob', 'Date of birth'], ['address', 'Address'], ['phone', 'Phone'], ['email', 'Email'], ['nextOfKin', 'Next of kin'], ['contacts', 'Other contact persons'], ['studies', 'Clinical studies'], ['belongings', 'Belongings'], ['responsible', 'Responsible clinician']];
export const defaultCriticalCodes = ['A41.9', 'I21.4', 'I21.9', 'I26.9', 'I61.9', 'I63.9', 'J96.0', 'K92.2', 'N17.9', 'Z92.1', 'Z95.0'];
export const defaultOverview = { icons: overviewIcons.map(([id]) => id).filter(id => id !== 'critical'), fields: ['caseKind', 'duration', 'insurance', 'bmi'], hourUnits: ['ed', 'recovery'], criticalCodes: defaultCriticalCodes };
export function checkOverview(input, knownCode) {
  if (!input || typeof input !== 'object') fail(400, 'Send a JSON object.');
  const list = (value, choices, label) => {
    if (!Array.isArray(value) || value.some(item => !choices.includes(item)) || new Set(value).size !== value.length) fail(400, `Choose listed ${label}.`);
    return choices.filter(item => value.includes(item));
  };
  const criticalCodes = Array.isArray(input.criticalCodes) ? [...new Set(input.criticalCodes)] : fail(400, 'Choose critical diagnoses from the ICD-10 list.');
  if (criticalCodes.length > 60 || criticalCodes.some(code => !knownCode(code))) fail(400, 'Choose critical diagnoses from the ICD-10 list.');
  return { icons: list(input.icons, overviewIcons.map(([id]) => id), 'icons'), fields: list(input.fields, overviewFields.map(([id]) => id), 'fields'), hourUnits: list(input.hourUnits, hourUnitChoices().map(([id]) => id), 'units'), criticalCodes };
}

// ---- Alerts shown as icons in the patient header ----
const allergyName = value => String(value).normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
// Structured assessments supersede the corresponding legacy entry, including a recorded refutation.
export function allergyEntries(patient, { includeRefuted = false } = {}) {
  const details = patient.allergyDetails || [], assessed = new Set(details.map(item => allergyName(item.allergen)));
  const defaults = { reaction: 'Unknown', severity: 'Unknown', certainty: 'Unknown', type: 'Unknown', timing: 'Unknown', reactionDetails: null, onset: null, naranjo: null };
  const legacy = (patient.allergies || []).filter(item => item !== 'No known drug allergies').map(text => {
    const separator = text.indexOf('·');
    return { ...defaults, allergen: (separator < 0 ? text : text.slice(0, separator)).trim(), reactionDetails: separator < 0 ? null : text.slice(separator + 1).trim() || null };
  }).filter(item => !assessed.has(allergyName(item.allergen)));
  const structured = details.map(item => {
    const entry = { ...defaults, ...item };
    for (const key of ['reaction', 'severity', 'certainty', 'type', 'timing']) entry[key] ||= 'Unknown';
    return entry;
  });
  return [...legacy, ...structured].filter(item => includeRefuted || item.certainty !== 'Refuted');
}
export function allergySummary(entry) {
  const known = value => value && value !== 'Unknown';
  const reaction = known(entry.reaction) ? recordText(entry.reaction) : '', severity = known(entry.severity) ? recordText(entry.severity).toLocaleLowerCase() : '';
  const parts = [entry.allergen];
  if (reaction) parts.push(reaction + (severity ? ` (${severity})` : ''));
  else if (severity) parts.push(`${recordText('Severity')}: ${recordText(entry.severity)}`);
  if (entry.reactionDetails) parts.push(entry.reactionDetails);
  if (known(entry.type)) parts.push(recordText(entry.type));
  if (known(entry.timing)) parts.push(recordText(entry.timing + ' reaction'));
  if (entry.naranjo) {
    const result = calculateScore(findScore({}, 'naranjo'), entry.naranjo);
    parts.push(`Naranjo: ${result.display}${result.band ? ' · ' + recordText(result.band) : ''}`);
  }
  return parts.join(' · ');
}
export function isSevereAllergy(entry) {
  if (entry.certainty === 'Refuted') return false;
  if (entry.severity === 'Severe' || entry.reaction === 'Anaphylaxis') return true;
  const description = String(entry.reactionDetails || '').normalize('NFKC').trim();
  // SIM17: a year may follow ("anaphylaxis (2019)"); any other trailing text ("ruled out") keeps it unclassified.
  return /^(?:anaphylaxis|anafülaksia)(?:\s*\(?\d{4}\)?)?$/i.test(description) || /\((?:severe|raske)\)$/i.test(description);
}
// Full summaries for existing clinical views; header labels use the separate substance field.
export const realAllergies = patient => allergyEntries(patient).map(allergySummary);
// Use after checking the active entries. A refuted substance alone is not a negative history.
export const emptyAllergyLabel = patient => patient?.allergies?.includes(emptyListText.allergies)
  ? emptyListText.allergies : patient?.allergyDetails?.length ? 'No active allergies recorded' : 'Allergies not recorded';
const realConditions = patient => (patient.conditions || []).filter(item => item !== 'No active conditions recorded');
// Each alert: { kind, entries: [{ text, user }] } where user marks entered text that is shown as typed.
export function patientAlerts(record, overview = defaultOverview, implants = [], forms = []) {
  const { patient } = record, alerts = [], add = (kind, entries) => { if (overview.icons.includes(kind) && entries.length) alerts.push({ kind, entries }); };
  add('allergy', allergyEntries(patient).map(entry => {
    const details = [allergySummary(entry)];
    if (entry.certainty !== 'Unknown') details.push(`${recordText('Allergy certainty')}: ${recordText(entry.certainty)}`);
    if (entry.onset) details.push(`${recordText('Reaction date')}: ${entry.onset}`);
    return { allergen: entry.allergen, text: details.join(' · '), severe: isSevereAllergy(entry), user: true };
  }));
  add('isolation', caseDetail(patient, 'isolation').map(item => ({ text: item.category, detail: item.reason, user: false })));
  add('directives', directiveEntries(caseDetail(patient, 'directives')));
  const codes = (record.diagnoses || []).filter(item => item.status === 'Active' && overview.criticalCodes.includes(item.code));
  add('critical', [...new Set(codes.map(item => item.code))].map(code => ({ code })));
  add('disability', caseDetail(patient, 'disabilities').map(item => ({ text: item.text, user: true })));
  // SIM13 2C14: a catalogue implant label is translated; serial and size identify it (the operation label stays on the case).
  add('implant', implants.filter(item => item.patientId === patient.id).map(item => ({ text: item.label || item.name, detail: [item.serial || item.lot, item.size].filter(Boolean).join(' · ') || item.operation, user: !item.itemId || item.itemId === 'other' })));
  add('conditions', realConditions(patient).map(text => ({ text, user: true })));
  add('study', caseDetail(patient, 'studies').map(item => ({ text: item.study, user: true })));
  // Signed consent and refusal forms (chart → Forms), so a refusal of treatment is visible in every view.
  add('forms', forms.filter(item => item.patientId === patient.id && item.kind === 'Consent' && item.status === 'Signed').map(item => ({ text: item.label, signedAt: item.recordedAt, by: item.signer, formId: item.id })));
  return alerts;
}
// Each limitation carries when it was decided and by whom (decidedOn: entries saved before the time was recorded).
function directiveEntries(directives) {
  if (!directives) return [];
  const decision = { date: directives.decidedAt || directives.decidedOn, by: directives.decidedBy, confirmedBy: directives.confirmedBy || null, consiliumId: directives.consiliumId || null };
  return [...(directives.resuscitation === 'Do not attempt resuscitation' ? [{ text: 'Do not attempt resuscitation', ...decision }] : []), ...directives.limitations.map(text => ({ text, ...decision })),
    ...(directives.organDonor !== 'Not recorded' ? [{ text: directives.organDonor }] : []), ...(directives.advanceDirective ? [{ text: directives.advanceDirective, user: true }] : [])];
}
// Short marker for lists, boards and transfer documents: 'DNR' and the limitations, or null.
export function treatmentLimits(patient) {
  const directives = caseDetail(patient, 'directives');
  if (!directives || (directives.resuscitation !== 'Do not attempt resuscitation' && !directives.limitations.length)) return null;
  return { dnr: directives.resuscitation === 'Do not attempt resuscitation', limitations: directives.limitations, decidedAt: directives.decidedAt || directives.decidedOn, decidedBy: directives.decidedBy, confirmedBy: directives.confirmedBy || null, consiliumId: directives.consiliumId || null };
}
// Short decision for badges and tiles: "05.12 A. Mägi / S. Pärn" (second doctor) or "… · Konsiilium" (council decision).
export function limitsDecision(patient) {
  const limits = treatmentLimits(patient);
  if (!limits) return '';
  const day = limits.decidedAt ? tallinnDate(limits.decidedAt).slice(5).split('-').reverse().join('.') : '';
  // "Dr. Alex Morgan" → "A. Morgan": drop a leading title, then shorten the first name.
  const short = name => name ? name.replace(/^(dr|prof|med)\.?\s+/i, '').replace(/^(\S)\S*\s+/, '$1. ') : '';
  return [[day, [limits.decidedBy, limits.confirmedBy].filter(Boolean).map(short).join(' / ')].filter(Boolean).join(' '), limits.consiliumId ? recordText('Consilium') : ''].filter(Boolean).join(' · ');
}
// "DNR · No intensive care" for boards, bed plans, lists and transfer documents ('' when nothing is limited).
export function limitsLabel(patient) {
  const limits = treatmentLimits(patient);
  return limits ? [limits.dnr ? 'DNR' : '', ...limits.limitations.map(item => recordText(item))].filter(Boolean).join(' · ') : '';
}
// The decision about resuscitation and limitations is a doctor's (doctors and residents).
export const decidesLimits = user => ['doctor', 'resident'].includes(user?.role);
export const bmiOf = patient => patient.weightKg && patient.heightCm ? Math.round(patient.weightKg / (patient.heightCm / 100) ** 2 * 10) / 10 : null;

// ---- Body diagram ----
export const bodyViews = ['Front', 'Back'];
export const markKinds = ['Pain', 'Wound', 'Pressure ulcer', 'Rash', 'Bruise', 'Cannula', 'Drain', 'Stoma', 'Fracture', 'Other'];
// SIM16: the category of a pressure injury (international NPIAP/EPUAP classification), kept on each wound measurement.
export const pressureCategories = ['Category 1', 'Category 2', 'Category 3', 'Category 4', 'Unstageable', 'Deep tissue injury'];
// SIM16 3b: the wound bed and exudate a wound nurse records with each measurement.
export const woundBeds = ['Intact skin, non-blanching redness', 'Granulation', 'Slough', 'Necrotic tissue (eschar)', 'Epithelialising', 'Mixed wound bed'];
export const exudateLevels = ['No exudate', 'Low exudate', 'Moderate exudate', 'High exudate'];
// Coordinates are in the 200 × 400 body outline. Front view: the patient's right side is on the viewer's left.
export function bodyRegion(view, x, y) {
  const back = view === 'Back', side = (x < 100) !== back ? 'right' : 'left';
  if (y < 52) return back ? 'Back of the head' : 'Head and face';
  if (y < 72) return 'Neck';
  if (y < 230 && Math.abs(x - 100) > 42) return side === 'right' ? 'Right arm' : 'Left arm';
  if (y < 150) return back ? 'Upper back' : 'Chest';
  if (y < 205) return back ? 'Lower back' : 'Abdomen';
  if (y < 240) return back ? 'Buttocks' : 'Pelvis and groin';
  if (y < 360) return side === 'right' ? 'Right leg' : 'Left leg';
  return side === 'right' ? 'Right foot' : 'Left foot';
}
export function draftBodyMark(input, record) {
  if (!input || typeof input !== 'object') fail(400, 'Send a JSON object.');
  if (!record.encounters.some(item => item.id === input.encounterId)) fail(400, 'Choose an encounter belonging to this patient.');
  if (!bodyViews.includes(input.view)) fail(400, 'Choose the front or back view.');
  if (![input.x, input.y].every(Number.isFinite) || input.x < 0 || input.x > 200 || input.y < 0 || input.y > 400) fail(400, 'Place the marker on the body diagram.');
  if (!markKinds.includes(input.kind)) fail(400, 'Choose a marker type.');
  const comment = input.comment === null || input.comment === '' ? null : typeof input.comment === 'string' && input.comment.trim().length <= 300 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(input.comment) ? input.comment.trim() : fail(400, 'The comment must contain at most 300 valid characters.');
  const x = Math.round(input.x * 10) / 10, y = Math.round(input.y * 10) / 10;
  return { encounterId: input.encounterId, view: input.view, x, y, region: bodyRegion(input.view, x, y), kind: input.kind, comment };
}

// ---- Prescription-change notices for the nurse ----
// Medication events (prescribed, changed, paused, stopped) of the user's patients since they last marked the list as seen.
// A patient's changes marked seen from their chart (patients: id → time) stay hidden for that patient only.
export function prescriptionNotices(records, user, context, seenAt, now = getDemoNow(), patients = {}) {
  if (!user) return [];
  const mine = new Set(patientIdsOf(user.id, context)), since = Date.parse(seenAt || new Date(Date.parse(now) - 86400000).toISOString());
  return records.filter(record => mine.has(record.patient.id)).flatMap(record => record.events.filter(event => event.type === 'medication' && event.status !== 'Cancelled' && Date.parse(event.time) > Math.max(since, Date.parse(patients[record.patient.id]) || -Infinity)).map(event => ({ ...event, patientName: record.patient.name })))
    .toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
}

// ---- Coded allergen suggestions: ATC codes (WHO Anatomical Therapeutic Chemical classification), demo subset ----
export const allergenCatalogue = [
  ['J01C', 'Penicillins'], ['J01CA04', 'Amoxicillin'], ['J01CR02', 'Amoxicillin and clavulanic acid'], ['J01CE01', 'Benzylpenicillin'], ['J01D', 'Cephalosporins'], ['J01DB01', 'Cefalexin'],
  ['J01F', 'Macrolides'], ['J01FA10', 'Azithromycin'], ['J01M', 'Quinolones'], ['J01MA02', 'Ciprofloxacin'], ['J01EE01', 'Sulfamethoxazole and trimethoprim'], ['J01XA01', 'Vancomycin'],
  ['M01A', 'NSAIDs'], ['M01AE01', 'Ibuprofen'], ['M01AB05', 'Diclofenac'], ['N02BA01', 'Acetylsalicylic acid'], ['N02BE01', 'Paracetamol'], ['N02AA01', 'Morphine'],
  ['B01AB05', 'Enoxaparin'], ['C09AA05', 'Ramipril'], ['N01AX10', 'Propofol'], ['V08', 'Contrast media'],
  // Common names a clinician types, so the suggestion list offers the coded entry for them too.
  ['J01EE01', 'Co-trimoxazole'], ['J01FA09', 'Clarithromycin'], ['J01DD02', 'Ceftazidime'], ['J01GB03', 'Gentamicin'], ['A10BA02', 'Metformin'], ['B01AA03', 'Warfarin'], ['B01AB01', 'Heparin'],
];

// SIM14 5N9: a high-priority request to a doctor (e.g. a nurse's "glucose 2,4, needs assessment") is completed with a short outcome, not one click.
export const taskNeedsOutcome = task => task?.priority === 'High' && task.kind === 'review';
// SIM12 3P8: a repeated task is stored as one open task per occurrence; task lists show the next one and count the later ones.
export function nextOccurrences(tasks) {
  const key = task => task.status === 'open' && !task.referralId ? JSON.stringify([task.patientId, task.assignedTo, task.kind, task.scoreId, task.assignedById, task.label, task.body]) : task.id;
  const series = Map.groupBy(tasks.toSorted((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt)), key);
  return tasks.filter(task => series.get(key(task))[0] === task).map(task => {
    const group = series.get(key(task));
    return { ...task, later: group.length - 1, nextDueAt: group[1]?.dueAt };
  });
}
