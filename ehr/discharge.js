import { medicationFrequency } from './medication-frequency.js';
import { versionedEditor } from './conflict-review.js';
import { mayCompileNote } from './note-access.js';
// W8 Discharge: discharge summaries (epicrisis) and autopsy referrals, case closure, incapacity for work certificates,
// patient and cadaver transport, and case notifications. The checks are shared by the browser and the API, which repeats them.
import { getDemoNow, tallinnDate, addDays, tests, panels, homeListReview, sameRoute, dischargeStopReason, homeCourseEnded, homeStartText } from './model.js';
import { t, translate, getLanguage, localeTag, recordText, inLanguage } from './i18n.js';
import { icd10Name, findIcd10 } from './icd10.js';
import { encounterDiagnoses, mainDiagnosis, problemList, newDiagnosis, portalHold, portalHoldFields } from './diagnoses.js';
import { criticalFlag, resultFlag, resultReference } from './lab-results.js';
import { careTeamFor } from './care-teams.js';
import { activeEncounter, stayEncounterIds, parsePersonalCode } from './adt.js';
import { seedConfig } from './or-icu.js';
import { procedureLabel } from './procedure-codes.js';
import { limitsLabel } from './patient-case.js';
import { allows, documentAccessLevel } from './permissions.js';
import { plainText } from './rich-text.js';
import { documentationType, withoutSections } from './documents.js';
import { icon, addButton, inputValue, richText, h, errorBox, showError, sectionHeader, menuItem, menuGroup, cancel, dictationButton, footer, field, select, resultNumber } from './views.js';
import { aiEnabled, aiFormatButton, aiNotice, sourceCard, summaryText } from './ai.js';

export const documentSections = {
  // The narrative sections of an inpatient discharge summary, in the order of TEHIK's "Statsionaarne epikriis" 10.1 format;
  // every section is required before signing. Diagnoses, procedures, laboratory results, imaging and medicines are structured rows
  // (doc.diagnoses, doc.procedures, doc.labs, doc.imaging, doc.medications) that documentParts places between them.
  // Summaries saved before procedures became rows keep them as text in sections.procedures.
  epicrisis: [['anamnesis', 'Anamnesis'], ['course', 'Hospital course'], ['treatment', 'Treatment in hospital'], ['condition', 'Condition at discharge'], ['recommendations', 'Recommendations and follow-up'], ['incapacity', 'Incapacity for work']],
  // An interim summary during a long stay: the summary's sections so far, without incapacity, with the same keys so the final summary can start from it.
  interim: [['anamnesis', 'Anamnesis'], ['course', 'Hospital course'], ['treatment', 'Treatment in hospital'], ['condition', 'Current condition'], ['recommendations', 'Further plan']],
  autopsy: [['clinical', 'Clinical summary'], ['causeOfDeath', 'Presumed cause of death'], ['question', 'Question for the pathologist']],
  // Medical certificate of cause of death: the chain a) to d), the underlying cause last.
  'death-certificate': [['timeOfDeath', 'Time of death'], ['causeA', 'a) Immediate cause'], ['causeB', 'b) Due to'], ['causeC', 'c) Due to'], ['causeD', 'd) Underlying cause'], ['otherConditions', 'Other significant conditions'], ['manner', 'Manner of death']],
};
export const documentTitles = { epicrisis: 'Discharge summary', interim: 'Interim summary', autopsy: 'Autopsy referral', 'death-certificate': 'Death certificate' };
// Summaries list diagnoses, laboratory results and imaging as rows chosen from the record.
export const hasParts = kind => kind === 'epicrisis' || kind === 'interim';
// Anamnesis comes from existing work or direct entry, including verbatim dictation.
export const aiDocumentSection = (kind, key) => key !== 'anamnesis' && Object.hasOwn(documentSections, kind)
  && documentSections[kind].find(([id]) => id === key);
// Draft with AI writes the narrative sections only; treatment and incapacity are lists compiled from the record.
export const aiDraftSection = (kind, key) => hasParts(kind) && ['course', 'condition', 'recommendations'].includes(key) && aiDocumentSection(kind, key);
// The medicines part is the medication list itself, never text to edit: the home list at discharge, the hospital prescriptions in an interim summary.
export const medicationTitles = { epicrisis: 'Medications at discharge', interim: 'Current medications' };
// Sections that may stay empty when signing (a short cause-of-death chain).
const optionalSections = { 'death-certificate': ['causeB', 'causeC', 'otherConditions'] };
// The stop reason of hospital prescriptions ended by the discharge: they are still the medicines at discharge (model.hospitalStop).
export { dischargeStopReason };
export const certificateTypes = ['Sick leave', 'Care leave'];
export const transportModes = ['Sitting', 'Wheelchair', 'Stretcher', 'In bed', 'Ambulance', 'Taxi', 'Mortuary vehicle'];
export const transportNext = status => ({ Booked: ['Accepted', 'Cancelled'], Accepted: ['Departed', 'Cancelled'], Departed: ['Done', 'Cancelled'] })[status] || [];
export const noticeKinds = [['admittedOutpatient', 'An outpatient is admitted for inpatient care'], ['longOutpatient', 'An outpatient case has lasted more than a month'], ['openCase', 'A case stays open after discharge']];
export const canWriteSummary = user => allows(user, 'writeSummary');
// Any doctor or resident continues a draft; a signed document is amended only by the doctor who signed it.
export const canEditDocument = (doc, user) => Boolean(user) && !doc.external && canWriteSummary(user) && (doc.status !== 'Signed' || (doc.signedById || doc.authorId) === user.id);
export const canBookTransport = user => allows(user, 'bookTransport');
export const isDeceased = record => record.encounters.some(item => item.dischargeDestination === 'Deceased');
export function transportOrigin(record) {
  const current = record.patient.location, encounter = record.encounters.find(item => item.dischargeDestination === 'Deceased');
  const place = current.setting === 'Inpatient' ? current : encounter?.dischargeLocation;
  return place?.setting === 'Inpatient' ? `${recordText(place.ward)} · ${place.bed || t('Awaiting bed allocation')}` : recordText(encounter?.location || '');
}
// A stay discharged in this demo stays open until it is closed; seeded completed encounters are closed cases.
export const caseOpen = (record, encounter) => encounter?.status === 'Completed' && Boolean(encounter.dischargedBy) && !(record.caseClosures || []).some(item => item.encounterId === encounter.id);

// Fictional summaries and a certificate from other providers, as a query to the national systems would return them.
const external = { kind: 'epicrisis', status: 'Signed', external: true, source: 'Health information system (demo query)' };
export const externalDocuments = [
  { ...external, id: 'ext-leo-2025', patientId: 'DEMO-2051', encounterId: null, provider: 'Ilmarine General Hospital', author: 'Mari Kask', signedAt: '2025-02-14T12:00:00+02:00',
    diagnoses: [{ code: 'I10', kind: 'Main', certainty: 'Confirmed' }, { code: 'E78.0', kind: 'Secondary', certainty: 'Confirmed' }],
    labs: [{ label: 'LDL cholesterol', value: 4.9, unit: 'mmol/L', reference: [0, 3], time: '2025-02-10T09:00:00+02:00', flag: 'High' }, { label: 'Creatinine', value: 81, unit: 'µmol/L', reference: [45, 90], time: '2025-02-10T09:00:00+02:00', flag: '' }, { label: 'Potassium', value: 4.1, unit: 'mmol/L', reference: [3.5, 5.1], time: '2025-02-10T09:00:00+02:00', flag: '' }],
    imaging: [], sections: {
    course: '10.02.2025 Admitted with headache and blood pressure 196/104 mmHg. No end-organ damage on ECG or echocardiography.\nBlood pressure controlled with oral treatment over four days.',
    medications: 'Amlodipine 5 mg once daily (new)\nRamipril 5 mg once daily (new)\nAtorvastatin 40 mg at night (new)',
    recommendations: 'Home blood pressure diary for two weeks. Family doctor review in two weeks with creatinine and potassium after starting ramipril.',
  } },
  { ...external, id: 'ext-maya-2024', patientId: 'DEMO-2048', encounterId: null, provider: 'Uku General Hospital', author: 'Peeter Saar', signedAt: '2024-05-22T15:00:00+03:00',
    diagnoses: [{ code: 'K29.7', kind: 'Main', certainty: 'Confirmed' }],
    labs: [{ label: 'Haemoglobin', value: 131, unit: 'g/L', reference: [120, 160], time: '2024-05-20T09:00:00+03:00', flag: '' }, { label: 'Helicobacter pylori stool antigen', value: 'Negative', unit: '', reference: null, time: '2024-05-20T09:00:00+03:00', flag: '' }],
    imaging: [], sections: {
    course: '20.05.2024 Admitted with epigastric pain after a course of ibuprofen. Gastroscopy: antral erythema, no ulcer.',
    medications: 'Omeprazole 20 mg once daily for eight weeks (new)',
    recommendations: 'Avoid NSAIDs where possible. Family doctor review if symptoms return.',
  } },
];
export const externalCertificates = [
  { id: 'ext-tvl-leo', patientId: 'DEMO-2051', encounterId: null, external: true, type: 'Sick leave', start: '2026-11-26', end: null, status: 'Active', diagnosisCode: 'R42', issuedBy: 'Family doctor (other provider)', source: 'Health Insurance Fund (demo query)' },
];

function invalid(message, conflict = false) { const error = new Error(message); if (conflict) error.code = 'conflict'; throw error; }
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const unsafe = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const shortText = (value, message, maximum = 120) => {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum || unsafe.test(value) || /[\r\n\t]/.test(value)) invalid(message);
  return value.trim();
};

// Rows a discharge summary can carry: the encounter's diagnoses, released laboratory values (grouped by test) and final imaging reports.
const shownImaging = ['Final', 'Released', 'Amended'];
const testOrder = Object.keys(tests);
export const labFlag = (testId, value, item) => criticalFlag(testId, value, item) ? 'Critical' : { low: 'Low', high: 'High' }[resultFlag(testId, value, item)] || '';
// An admission from the emergency department includes the ED visit's diagnoses, results and reports (e.g. the X-rays).
// Laboratory disciplines in the order a summary lists them (TEHIK groups analyses, not single values): the test's own, else its catalogue group's.
export const labDisciplines = ['Haematology', 'Clinical chemistry', 'Immunology', 'Coagulation', 'Blood gases'];
const disciplineOf = test => test.discipline || ({ blood: 'Haematology', coagulation: 'Coagulation', gas: 'Blood gases' })[test.group] || 'Clinical chemistry';
// The analyses of one sample, as TEHIK's analysis with its parameters: the catalogue panel covering most of the sample's tests first
// (a partial panel still reports under its name), then single tests. Returns testId → analysis name.
function sampleAnalyses(testIds) {
  const remaining = new Set(testIds), analysis = {};
  for (;;) {
    const [panel, covered] = panels.map(item => [item, item.testIds.filter(id => remaining.has(id))]).reduce((best, next) => next[1].length > best[1].length ? next : best);
    if (covered.length < 2) break;
    for (const id of covered) { analysis[id] = panel.label; remaining.delete(id); }
  }
  for (const id of remaining) analysis[id] = tests[id].label;
  return analysis;
}
// Lab rows by discipline, then by analysis (one sample's panel or single test) with its parameters. Summaries saved before rows
// named their analysis get one analysis per value.
export function labAnalyses(rows) {
  const discipline = row => row.discipline || (tests[row.testId] ? disciplineOf(tests[row.testId]) : '');
  return [...Map.groupBy(rows, discipline)].map(([name, items]) => [name, [...Map.groupBy(items, row => `${row.sample || row.time}|${row.panel || row.label}`).values()]]);
}
export function epicrisisCandidates(record, encounterId) {
  const byTime = (a, b) => Date.parse(a.time) - Date.parse(b.time), stay = stayEncounterIds(record, encounterId);
  // A released result is one sample; values recorded without one share a sample by time.
  const observations = record.observations.filter(item => stay.includes(item.encounterId) && tests[item.testId]), sampleOf = item => item.resultId || `${item.encounterId}|${item.time}`;
  const analyses = Object.assign({}, ...[...Map.groupBy(observations, sampleOf)].map(([sample, items]) => Object.fromEntries(Object.entries(sampleAnalyses(items.map(item => item.testId))).map(([testId, name]) => [`${sample}|${testId}`, name]))));
  // Discipline, then analysis (catalogue panels first, then single tests in catalogue order), then time: an analysis's samples stay together.
  const rank = item => labDisciplines.indexOf(disciplineOf(tests[item.testId]));
  const analysisRank = item => { const name = analyses[`${sampleOf(item)}|${item.testId}`], panel = panels.findIndex(entry => entry.label === name); return panel >= 0 ? panel : panels.length + testOrder.indexOf(item.testId); };
  return {
    diagnoses: summaryDiagnoses(record, stay),
    labs: observations.toSorted((a, b) => rank(a) - rank(b) || analysisRank(a) - analysisRank(b) || byTime(a, b) || sampleOf(a).localeCompare(sampleOf(b)) || testOrder.indexOf(a.testId) - testOrder.indexOf(b.testId))
      .map(item => { const test = tests[item.testId], reference = resultReference(item.testId, item); return { id: item.id, testId: item.testId, label: item.material !== undefined ? `${test.label} · ${item.material || 'Unknown blood sample type'}` : test.label, panel: analyses[`${sampleOf(item)}|${item.testId}`], discipline: disciplineOf(test), sample: sampleOf(item), value: item.value, ...(item.decimals ? { decimals: item.decimals } : {}), unit: test.unit, reference: reference.length ? reference : null, time: item.time, flag: labFlag(item.testId, item.value, item) }; }),
    imaging: (record.imaging || []).filter(item => stay.includes(item.encounterId) && shownImaging.includes(item.status)).toSorted(byTime)
      .map(({ id, title, modality, time, impression }) => ({ id, title, modality, time, impression })),
    // A performed procedure counts while its report is pending. SIM13 5D3: an operation or procedure case lists every
    // procedure its note records (primary and secondary, e.g. PCI after angiography), one row per NCSP code.
    // shortcut: codes come from the seeded service list, not services an administrator added later.
    procedures: record.events.filter(event => stay.includes(event.encounterId) && event.type === 'procedure' && ['Done', 'Result pending'].includes(event.status)).toSorted(byTime)
      .flatMap(event => event.procedureCodes?.length
        ? event.procedureCodes.map(code => ({ id: `${event.id}:${code}`, time: event.time, label: ncspName(code) || procedureLabel(code, 'en') || code, code }))
        : [{ id: event.id, time: event.time, label: event.label, code: seedConfig.services.find(item => item.label === event.label)?.ncsp || null }]),
  };
}
const ncspName = code => seedConfig.services.find(item => item.ncsp === code)?.label;
export const procedureTitle = 'Procedures (NCSP codes)';
// A coded procedure is named in the reader's language; the stored label is the English fallback.
export const procedureLine = row => `${day(row.time)} ${(row.code && !ncspName(row.code) && procedureLabel(row.code, getLanguage())) || recordText(row.label)}${row.code ? ` (NCSP ${row.code})` : ''}`;
// The stay's diagnoses (the encounter's own first), then the problem list's chronic conditions. A summary has one main
// diagnosis: an earlier encounter's main one (the ED working diagnosis) is listed as secondary once the stay has its own.
export function summaryDiagnoses(record, stay) {
  const rows = [...stay.flatMap(id => encounterDiagnoses(record, id)), ...problemList(record)].filter((item, index, all) => all.findIndex(other => other.code === item.code) === index);
  return rows.map(({ id, code, kind, certainty }, index) => ({ id, code, kind: kind === 'Main' && rows.findIndex(item => item.kind === 'Main') !== index ? 'Secondary' : kind, certainty }));
}
// A new summary starts with every diagnosis, procedure and imaging report, and the first and last value of each abnormal test.
export function defaultSelection(candidates) {
  // An analyte can move between panels and standalone orders during the same stay.
  const chronological = candidates.labs.toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const abnormal = Object.values(Object.groupBy(chronological, row => row.testId)).filter(rows => rows.some(row => row.flag)).flatMap(rows => [rows[0].id, rows.at(-1).id]);
  return { diagnosisIds: candidates.diagnoses.map(row => row.id), procedureIds: candidates.procedures.map(row => row.id), labIds: [...new Set(abnormal)], imagingIds: candidates.imaging.map(row => row.id) };
}
// Diagnoses keep the author's order; laboratory and imaging rows keep the record's.
function pickRows(ids, rows, ordered) {
  if (!Array.isArray(ids) || ids.length > 2000 || ids.some(id => typeof id !== 'string' || !rows.some(row => row.id === id)) || new Set(ids).size !== ids.length) invalid('Choose diagnoses, results and reports recorded in this encounter.');
  return ordered ? ids.map(id => rows.find(row => row.id === id)) : rows.filter(row => ids.includes(row.id));
}

// Validates a new document, or a change to `current`; returns { sections } and, for a summary, its diagnoses, labs and imaging rows.
// input: { kind, encounterId, sections: { key: text }, sign } plus, for a summary, { diagnosisIds, procedureIds, labIds, imagingIds }.
// procedureIds may be left out (clients from before procedures became rows): the summary then lists none.
export function draftDocument(input, record, current = null) {
  const kind = current ? current.kind : input?.kind;
  if (!documentSections[kind]) invalid('Choose a document type.');
  const encounterId = current ? current.encounterId : input.encounterId;
  const encounter = record.encounters.find(item => item.id === encounterId);
  if (!encounter || encounter.status === 'Cancelled') invalid('Choose an encounter belonging to this patient.');
  if (typeof input.sign !== 'boolean') invalid('Choose whether to sign the document.');
  if (current?.status === 'Signed' && !input.sign) invalid('A signed document cannot return to draft.');
  if (!current) {
    // A stay may have several interim summaries, but one discharge summary, autopsy referral and death certificate.
    const own = (record.dischargeDocuments || []).filter(item => !item.external && item.kind === kind && item.encounterId === encounterId);
    if (kind === 'interim' && encounter.status !== 'Active') invalid('An interim summary is written during an ongoing visit or stay.');
    if (own.length && kind !== 'interim') invalid({ autopsy: 'An autopsy referral already exists for this case. Open it instead.', 'death-certificate': 'A death certificate already exists for this case. Open it instead.' }[kind] || 'This encounter already has a discharge summary. Open it instead.', true);
    if (['autopsy', 'death-certificate'].includes(kind) && encounter.dischargeDestination !== 'Deceased') invalid(kind === 'autopsy' ? 'An autopsy referral needs a recorded death.' : 'A death certificate needs a recorded death.');
  }
  const sections = input.sections;
  const keys = documentSections[kind].map(([key]) => key);
  if (!sections || typeof sections !== 'object' || Array.isArray(sections) || Object.keys(sections).some(key => !keys.includes(key))) invalid('Enter the document sections.');
  const result = {};
  for (const key of keys) {
    const value = sections[key] ?? '';
    if (typeof value !== 'string' || value.length > 8000 || unsafe.test(value)) invalid('Each section can contain up to 8000 characters.');
    result[key] = value.trim();
  }
  let parts = {};
  if (hasParts(kind)) {
    const candidates = epicrisisCandidates(record, encounterId);
    // Medicines are copied from the list on every save, never typed: a signed summary keeps the list as it was when signed.
    parts = { diagnoses: pickRows(input.diagnosisIds, candidates.diagnoses, true), procedures: pickRows(input.procedureIds ?? [], candidates.procedures), labs: pickRows(input.labIds, candidates.labs), imaging: pickRows(input.imagingIds, candidates.imaging), medications: medicationRows(record, encounterId, kind) };
    if (input.sign && !parts.diagnoses.length) throw Object.assign(new Error('Choose at least one diagnosis before signing.'), { section: 'diagnoses' });
    // TEHIK: the laboratory section is mandatory when tests were done during the stay.
    if (input.sign && candidates.labs.length && !parts.labs.length) throw Object.assign(new Error('Choose at least one laboratory result before signing.'), { section: 'labs' });
  } else if (['diagnosisIds', 'procedureIds', 'labIds', 'imagingIds'].some(key => input[key] !== undefined)) invalid('Only a discharge summary lists diagnoses, results and reports.');
  // Name the first empty section; the dialog scrolls to it.
  const empty = input.sign && documentSections[kind].find(([key]) => !result[key] && !optionalSections[kind]?.includes(key));
  if (empty) throw Object.assign(new Error(`Complete “${empty[1]}” before signing.`), { section: empty[0] });
  if (!keys.some(key => result[key]) && !parts.diagnoses?.length) invalid('Enter at least one section.');
  // SIM17: a summary in another language (English for a doctor abroad) and its addressee, who is logged when it is printed.
  if (input.language !== undefined && !['et', 'en'].includes(input.language)) invalid('Choose the document language.');
  if (input.addressee !== undefined && (typeof input.addressee !== 'string' || input.addressee.length > 160 || unsafe.test(input.addressee))) invalid('Enter the addressee in up to 160 characters.');
  // A hold keeps the signed document out of the patient portal until its date; stored only while set or when removed.
  const hold = input.portalHoldUntil === undefined && input.portalHoldReason === undefined ? null : portalHold(input, current);
  return { sections: result, ...parts, ...(input.language ? { language: input.language } : {}), ...(input.addressee !== undefined ? { addressee: input.addressee.trim() } : {}),
    ...(hold && (hold.portalHoldUntil || current?.portalHoldUntil) ? hold : {}) };
}

// Case data a document can be compiled from: one { section, text } line per diagnosis, event, result or medicine.
const day = value => new Intl.DateTimeFormat(localeTag(), { timeZone: 'Europe/Tallinn', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value));
const clock = value => new Intl.DateTimeFormat(localeTag(), { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value));
const number = value => new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 2 }).format(value);
export const diagnosisLine = item => `${item.code} ${icd10Name(item.code, getLanguage())} (${[item.kind, ...(item.side ? [item.side] : []), ...(item.certainty === 'Suspected' ? ['Suspected'] : [])].map(value => t(value)).join(', ')})`;
export const labValue = row => typeof row.value === 'number' ? resultNumber(row.value, row.decimals, number) : recordText(row.value);
export const labLine = row => `${day(row.time)} ${clock(row.time)} ${recordText(row.label)} ${labValue(row)}${row.unit ? ' ' + row.unit : ''}${row.reference ? ` (${t('reference')} ${row.reference.map(number).join('–')})` : ''}${row.flag ? ' · ' + t(row.flag) : ''}`;
export const imagingLine = row => `${day(row.time)} ${recordText(row.title)}: ${recordText(row.impression || '')}`;
// A summary's medicines as rows. An interim summary lists what the patient gets in hospital now. The discharge summary lists the
// home medication list, which the doctor settles at discharge (homeListReview): there is no separate discharge list. Entries added or
// changed during the stay are marked, as are home medicines stopped during the stay or still withheld.
export function medicationRows(record, encounterId, kind) {
  const encounter = record.encounters.find(item => item.id === encounterId);
  if (!encounter || !medicationTitles[kind]) return [];
  const base = item => ({ name: item.name, dose: item.dose, route: item.route, frequency: item.frequency, ...Object.fromEntries(['timing', 'from', 'fromTime', 'until', 'givenElsewhere', 'minimumIntervalHours', 'maximumDailyMg', 'maximumDoses'].filter(key => item[key]).map(key => [key, item[key]])) });
  const lastHold = med => med.holds?.at(-1)?.reason || null;
  if (kind === 'interim') return (record.medications || []).filter(item => ['Active', 'Paused'].includes(item.status))
    .map(item => ({ ...base(item), status: item.status, ...(item.status === 'Paused' ? { hold: 'Paused', holdReason: lastHold(item) } : {}) }));
  const home = (record.homeMedications || []).filter(item => item.status !== 'Entered in error');
  const during = time => Date.parse(time) >= Date.parse(encounter.start);
  // Until the doctor settles it, a home medicine whose hospital prescription is paused says so.
  const paused = item => !during(item.confirmed?.at) && (record.medications || []).find(med => med.status === 'Paused' && ((item.drugId && med.drugId === item.drugId) || med.name.toLowerCase() === item.name.toLowerCase()) && sameRoute(item, med));
  return [
    // Medicines a care provider gives (e.g. the dialysis unit) follow the ones the patient takes at home.
    // A finished course (last day passed) is not a medicine to continue after discharge.
    ...home.filter(item => item.status === 'Taking' && !homeCourseEnded(item)).toSorted((a, b) => Number(Boolean(a.givenElsewhere)) - Number(Boolean(b.givenElsewhere))).map(item => {
      // SIM17 7h: confirming or withholding also bumps updatedAt; only a real change carries a reason (the API requires one).
      // shortcut: a reason left from an earlier stay still reads 'changed' if the entry is confirmed this stay; store changedAt to fix.
      const change = item.source === 'New prescription' && during(item.recordedAt) ? { change: 'new' } : item.changeReason && during(item.updatedAt) ? { change: 'changed', reason: item.changeReason } : {};
      const hold = item.hold ? { hold: 'Withheld in hospital', holdReason: item.hold.reason || null } : paused(item) ? { hold: 'Paused', holdReason: lastHold(paused(item)) } : {};
      return { ...base(item), status: 'Taking', ...change, ...hold };
    }),
    ...home.filter(item => item.status === 'Stopped' && during(item.end)).map(item => ({ ...base(item), status: 'Stopped', reason: item.stopReason || null })),
  ];
}
export const medicationLine = row => row.status === 'Stopped' ? `${recordText(row.name)} · ${recordText(row.route)}: ${t('Stopped')}${row.reason ? ' · ' + row.reason : ''}`
  : `${recordText(row.name)} ${recordText(row.dose)} · ${recordText(row.route)} · ${medicationFrequency(row)}${row.timing ? ' · ' + row.timing : ''}${row.from ? ' · ' + t('from {date}', { date: homeStartText(row, day(row.from + 'T12:00:00Z')) }) : ''}${row.until ? ' · ' + t('until {date}', { date: day(row.until + 'T12:00:00Z') }) : ''}${row.givenElsewhere ? ' · ' + t('given by a care provider such as the dialysis unit, not at home') : ''}${row.change === 'new' ? ` (${t('new')})` : row.change === 'changed' ? ` (${t('changed')}${row.reason ? ': ' + row.reason : ''})` : ''}${row.hold ? ` · ${t(row.hold)}${row.holdReason ? ': ' + row.holdReason : ''}` : ''}`;
// The medicines as a table: what to take in columns, what changed as a badge with its reason.
export function medicationTable(rows) {
  const badge = (tone, label, reason) => `<span class="badge ${tone}">${h(t(label))}</span>${reason ? ' ' + h(reason) : ''}`;
  const note = row => [
    row.status === 'Stopped' ? badge('neutral', 'Stopped', row.reason) : row.change === 'new' ? badge('teal', 'new') : row.change === 'changed' ? badge('amber', 'changed', row.reason) : '',
    row.hold ? badge('amber', row.hold, row.holdReason) : '',
    // SIM17: a home medicine restarted after discharge (apixaban after a chest drain) shows its first day.
    row.from ? h(t('from {date}', { date: homeStartText(row, day(row.from + 'T12:00:00Z')) })) : '',
    row.until ? h(t('until {date}', { date: day(row.until + 'T12:00:00Z') })) : '',
    row.givenElsewhere ? h(t('given by a care provider such as the dialysis unit, not at home')) : '',
  ].filter(Boolean).join('<br>');
  return `<div class="table-scroll"><table class="epi-meds"><thead><tr>${['Medicine', 'Dose', 'Route', 'Frequency', 'Note'].map(label => `<th scope="col">${h(t(label))}</th>`).join('')}</tr></thead><tbody>${rows.map(row => row.status === 'Stopped'
    ? `<tr class="epi-stopped"><th scope="row">${h(recordText(row.name))}</th><td></td><td>${h(recordText(row.route))}</td><td></td><td>${note(row)}</td></tr>`
    : `<tr><th scope="row">${h(recordText(row.name))}</th><td>${h(recordText(row.dose))}</td><td>${h(recordText(row.route))}</td><td>${h(medicationFrequency(row))}${row.timing ? `<br><span class="small">${h(row.timing)}</span>` : ''}</td><td>${note(row)}</td></tr>`).join('')}</tbody></table></div>`;
}
// Prefer a dedicated history. Otherwise take the first arrival note, including a linked ED visit.
const historyExclusions = {
  'medical-history': ['Complaints', 'Assessment and plan'],
  admission: ['Complaints', 'Working diagnosis', 'Treatment plan', 'Information and consent'],
  emergency: ['Investigations', 'Treatment given', 'Disposition'],
  outpatient: ['Assessment', 'Plan', 'Follow-up'],
};
function caseHistory(record, stay, encounter) {
  const at = note => note.eventTime || note.time;
  const notes = (record.notes || []).filter(note => stay.includes(note.encounterId) && mayCompileNote(note)
    && !['Voided', 'Entered in error', 'Cancelled'].includes(note.status) && !note.addendumTo && note.body)
    .sort((a, b) => Date.parse(at(a)) - Date.parse(at(b)));
  // Use the latest eligible account as a single draft. The ward may
  // have clarified the ER history. Keep arrival-note fallbacks chronological.
  const histories = notes.filter(note => note.kind === 'medical-history').reverse();
  const arrivals = notes.filter(note => ['emergency', 'admission', 'outpatient'].includes(note.kind));
  // Earlier demo records stored admission assessments as ordinary clinical notes.
  const legacy = notes.filter(note => note.kind === 'clinical' && note.title === 'Admission assessment');
  const et = label => translate('et', label);
  for (const note of [...histories, ...arrivals, ...legacy]) {
    const kind = note.kind === 'clinical' ? 'admission' : note.kind;
    const body = withoutSections(plainText(note.version ? note.body : recordText(note.body)), kind, historyExclusions[kind], et);
    const headings = documentationType(kind).sections.flatMap(label => [label + ':', et(label) + ':']);
    if (!body.split('\n').some(line => line.trim() && !headings.includes(line.trim()))) continue;
    // The section is the anamnesis, so its own heading goes; later headings (past history) stay.
    const lead = ['History of present illness:', et('History of present illness') + ':'].find(head => body.toLocaleLowerCase().startsWith(head.toLocaleLowerCase()));
    return lead ? body.slice(lead.length).trim() : body;
  }
  const visit = record.emergency?.find(item => stay.includes(item.encounterId) && item.triage?.complaint);
  const arrival = record.encounters.find(item => stay.includes(item.id) && item.type === 'Emergency');
  const reason = visit?.triage.complaint || recordText(arrival?.reason || encounter.reason || '');
  return reason ? `${day(visit?.triage.time || arrival?.start || encounter.start)} ${t('Presenting complaint')}: ${reason}` : '';
}

// appointments: the outpatient calendar's appointments (with `doctor` names), for the follow-up already booked.
export function caseItems(record, encounterId, kind = 'epicrisis', appointments = []) {
  const encounter = record.encounters.find(item => item.id === encounterId);
  if (!encounter) return [];
  const diagnoses = encounterDiagnoses(record, encounterId);
  // A summary lists procedures and imaging reports in their own parts, so its course leaves them out.
  const stay = stayEncounterIds(record, encounterId);
  const events = record.events.filter(event => stay.includes(event.encounterId) && ['encounter', ...(hasParts(kind) ? [] : ['procedure', 'imaging'])].includes(event.type) && event.status === 'Done'
    // SIM17 6g: the ED pre-arrival notice is not part of the clinical course the patient reads.
    && event.label !== 'Expected arrival registered')
    .toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const eventText = event => {
    const report = event.reportId && (record.imaging || []).find(item => item.id === event.reportId);
  const detail = report?.impression || event.result || event.detail;
    // SIM14 5Pt5: the summary (the patient reads it too) names the ward of a transfer, not the bed.
    if (event.label === 'Transferred' && event.wardTo) return `${day(event.time)} ${t('Transferred to {ward}', { ward: recordText(event.wardTo) })}`;
    return `${day(event.time)} ${recordText(event.label)}${detail ? ': ' + recordText(detail) : ''}`;
  };
  const course = [`${day(encounter.start)} ${t('Reason')}: ${recordText(encounter.reason || encounter.label)}`, ...events.map(eventText)];
  if (kind === 'death-certificate') {
    const main = mainDiagnosis(record, encounterId);
    return [
      { section: 'timeOfDeath', text: encounter.end ? `${day(encounter.end)} ${new Intl.DateTimeFormat(localeTag(), { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit' }).format(new Date(encounter.end))}` : '' },
      ...(main ? [{ section: 'causeA', text: diagnosisLine(main) }] : []),
      ...diagnoses.filter(item => item !== main).map(item => ({ section: 'otherConditions', text: diagnosisLine(item) })),
      { section: 'manner', text: t('Natural') },
    ].filter(item => item.text);
  }
  if (kind === 'autopsy') {
    const main = mainDiagnosis(record, encounterId);
    return [
      ...course.map(text => ({ section: 'clinical', text })),
      ...diagnoses.map(item => ({ section: 'clinical', text: diagnosisLine(item) })),
      ...(main ? [{ section: 'causeOfDeath', text: diagnosisLine(main) }] : []),
      { section: 'question', text: t('Confirm the cause of death and contributing conditions.') },
    ];
  }
  const keys = documentSections[kind].map(([key]) => key);
  const history = caseHistory(record, stay, encounter);
  // Medicines given during the stay, one line per medicine: its routes, the dose and frequency when they never changed,
  // and the days given within the stay (overlapping or next-day prescriptions merge).
  const stayStart = Date.parse(encounter.start), stayEnd = Date.parse(encounter.end || getDemoNow());
  const given = (record.medications || []).filter(item => item.status !== 'Entered in error' && Date.parse(item.start) <= stayEnd && (!item.end || Date.parse(item.end) >= stayStart))
    .toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const dateOf = ms => tallinnDate(new Date(ms).toISOString()), showDate = date => day(date + 'T12:00:00Z');
  const treatment = [...Map.groupBy(given, item => item.drugId || recordText(item.name).toLocaleLowerCase()).values()].map(items => {
    const periods = [];
    for (const item of items) {
      const from = dateOf(Math.max(Date.parse(item.start), stayStart));
      const end = item.end ? Math.min(Date.parse(item.end), stayEnd) : encounter.end ? stayEnd : null, to = end === null ? null : dateOf(end);
      const last = periods.at(-1);
      if (last && (last.to === null || Date.parse(from) - Date.parse(last.to) <= 86400000)) last.to = last.to === null || to === null ? null : to > last.to ? to : last.to;
      else periods.push({ from, to });
    }
    const same = key => new Set(items.map(item => item[key])).size === 1 ? recordText(items[0][key]) : '';
    const held = items.find(item => item.status === 'Paused'), paused = held ? ` (${t('Paused')}${held.holds?.at(-1)?.reason ? ': ' + held.holds.at(-1).reason : ''})` : '';
    return [`${recordText(items[0].name)}${same('dose') ? ' ' + same('dose') : ''}`, [...new Set(items.map(item => recordText(item.route)))].join(', '), same('frequency'),
      periods.map(({ from, to }) => to === null ? t('from {date}', { date: showDate(from) }) : to === from ? showDate(from) : `${showDate(from)}–${showDate(to)}`).join(', ') + paused].filter(Boolean).join(' · ');
  });
  const certificates = (record.workCertificates || []).filter(item => item.status !== 'Cancelled' && item.start <= tallinnDate(encounter.end || getDemoNow()) && (!item.end || item.end >= tallinnDate(encounter.start)))
    .map(item => `${t(item.type)} ${item.start}–${item.end || t('open')} · ${item.diagnosisCode}`);
  return [
    ...(history ? [{ section: 'anamnesis', text: history }] : []),
    ...course.map(text => ({ section: 'course', text })),
    ...treatment.map(text => ({ section: 'treatment', text })),
    ...certificates.map(text => ({ section: 'incapacity', text })),
    // The current treatment limitations, so the condition never repeats an older decision copied from a note.
    ...(limitsLabel(record.patient) ? [{ section: 'condition', text: `${t('Treatment limitations')}: ${limitsLabel(record.patient)}` }] : []),
    ...(encounter.followUp ? [{ section: 'recommendations', text: encounter.followUp }] : []),
    ...bookedFollowUp(record, appointments).map(text => ({ section: 'recommendations', text })),
    ...(record.careTransitions || []).filter(item => item.kind === 'Follow-up' && stay.includes(item.encounterId) && item.status === 'Active').map(item => ({ section: 'recommendations', text: item.reason })),
    ...(record.careTransitions || []).filter(item => item.kind === 'Pending result' && item.encounterId === encounterId && item.status === 'Active').map(item => ({ section: 'recommendations', text: `${t('Pending response')}: ${item.orderId} · ${item.responsible} · ${day(item.dueAt)} · ${item.reason}` })),
  ].filter(item => keys.includes(item.section));
}
// Booked future appointments, one line per clinic and visit type: "Haemodialysis session · Dialysis · 23.12.2026 07:30, 25.12.2026 07:30".
export function bookedFollowUp(record, appointments = [], now = getDemoNow()) {
  const booked = appointments.filter(item => item.patientId === record.patient.id && item.status === 'Booked' && Date.parse(item.start) > Date.parse(now)).toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return [...Map.groupBy(booked, item => [item.visitType, item.clinic, item.room, item.doctor].join('|')).values()]
    .map(items => `${[recordText(items[0].visitType), recordText(items[0].clinic), items[0].doctor].filter(Boolean).join(' · ')}: ${items.map(item => `${day(item.start)} ${clock(item.start)}`).join(', ')}`);
}
// Groups compiled lines into section text; a section without data says so rather than staying blank.
export function draftSections(items, kind = 'epicrisis') {
  return Object.fromEntries(documentSections[kind].map(([key]) => {
    const lines = items.filter(item => item.section === key).map(item => item.text);
    return [key, lines.length ? lines.join('\n') : ['treatment', 'incapacity'].includes(key) ? t('None recorded.') : ''];
  }));
}
// Use the panel recorded on each row, even when only one component was chosen.
// A column is one sample, never a calendar day. Keep repeated results from the same time distinct.
function labTable(rows, selected) {
  const first = rows[0], panel = first.panel && first.panel !== first.label ? first.panel : '';
  const short = panels.find(item => item.label === panel)?.shortLabel;
  const title = [short, recordText(panel || first.label)].filter(Boolean).join(' · ');
  const key = row => JSON.stringify([row.testId, row.label, row.unit, row.reference]);
  const columns = [];
  for (const sample of Map.groupBy(rows, row => row.sample || row.time).values()) {
    const repeats = [];
    for (const row of sample) {
      let column = repeats.find(item => !item.has(key(row)));
      if (!column) { column = new Map(); repeats.push(column); }
      column.set(key(row), row);
    }
    columns.push(...repeats);
  }
  const time = column => column.values().next().value.time;
  columns.sort((a, b) => Date.parse(time(a)) - Date.parse(time(b)));
  if (selected) columns.reverse();
  const toggle = (group, label) => selected ? `<input type="checkbox" data-epi-group="${group}" aria-label="${h(label)}"/>` : '';
  const heading = row => `${h(recordText(row.label))}<small>${h([row.unit, row.reference && t('reference') + ' ' + row.reference.map(number).join('–')].filter(Boolean).join(' · '))}</small>`;
  const cell = row => {
    if (!row) return '<td>—</td>';
    const flag = row.flag ? `<small class="epi-flag${row.flag === 'Critical' ? ' critical' : ''}">${h(t(row.flag))}</small>` : '';
    const stamp = panel ? '' : `<small class="epi-stamp">${h(day(row.time))}<br>${h(clock(row.time))}</small>`;
    const value = `<span>${stamp}${h(labValue(row))}${flag}</span>`;
    return selected ? `<td><label><input type="checkbox" data-epi-lab="${h(row.id)}" aria-label="${h(labLine(row))}" ${selected.has(row.id) ? 'checked' : ''}/>${value}</label></td>` : `<td>${value}</td>`;
  };
  // Bound the width of signed/printed tables. The picker scrolls horizontally with fixed test names.
  const width = selected ? columns.length : 4;
  let html = '';
  for (let start = 0; start < columns.length; start += width) {
    const slice = columns.slice(start, start + width);
    const parameters = new Map(slice.flatMap(column => [...column]));
    const header = panel ? slice.map(column => {
      const date = day(time(column)), hour = clock(time(column));
      const stamp = `<span class="epi-stamp">${h(date)}<small>${h(hour)}</small></span>`;
      return `<th scope="col">${selected ? `<label>${toggle('sample', title + ' · ' + date + ' ' + hour)}${stamp}</label>` : stamp}</th>`;
    }).join('') : '';
    const body = [...parameters].sort(([, a], [, b]) => testOrder.indexOf(a.testId) - testOrder.indexOf(b.testId)).map(([id, row]) => {
      const label = selected ? `<label>${toggle('test', panel ? title + ' · ' + recordText(row.label) : title)}<span>${heading(row)}</span></label>` : heading(row);
      return `<tr><th scope="row">${label}</th>${slice.map(column => cell(column.get(id))).join('')}</tr>`;
    }).join('');
    const name = selected ? `<label>${toggle('panel', title)}<span>${h(title)}</span></label>` : h(title);
    const head = panel ? `<thead><tr><th scope="col">${name}</th>${header}</tr></thead>` : '';
    html += `<div class="table-scroll"><table class="epi-labs" aria-label="${h(title)}">${head}<tbody>${body}</tbody></table></div>`;
  }
  return html;
}

function laboratoryTables(rows, selected) {
  return labAnalyses(rows).map(([discipline, samples]) => {
    const groups = Map.groupBy(samples.flat(), row => row.panel || row.label);
    return `<section class="epi-discipline">${discipline ? `<h4>${h(t(discipline))}</h4>` : ''}${[...groups.values()].map(group => labTable(group, selected)).join('')}</section>`;
  }).join('');
}

// Align dates for compiled timelines. Edited prose and Markdown keep their normal formatting.
function narrativeBlock(key, text) {
  const lines = text.split('\n');
  if (['course', 'procedures'].includes(key) && lines.every(line => /^\d{2}[./]\d{2}[./]\d{4} .+/.test(line))) {
    return `<dl class="epi-timeline">${lines.map(line => `<dt>${h(line.slice(0, 10))}</dt><dd>${richText(line.slice(11))}</dd>`).join('')}</dl>`;
  }
  if (key === 'treatment' && lines.length > 1 && lines.every(line => line.includes(' · '))) {
    return `<ul class="epi-rows">${lines.map(line => `<li>${richText(line)}</li>`).join('')}</ul>`;
  }
  return richText(text);
}

// The document as [key, label, html] parts.
// Shared by the viewer, the editor's summary tab and the patient portal. The short form prints only `shortForm`.
export const shortForm = ['diagnoses', 'recommendations'];
export function documentParts(doc) {
  const narrative = documentSections[doc.kind].map(([key, label]) => [key, label, narrativeBlock(key, doc.sections?.[key] || '—')]);
  if (!hasParts(doc.kind)) return narrative;
  const none = `<p class="small muted">${h(t('None recorded.'))}</p>`;
  // Summaries saved before diagnoses and results became rows kept them as text.
  const diagnoses = doc.diagnoses ? (doc.diagnoses.length ? `<ol class="epi-rows">${doc.diagnoses.map(item => `<li>${h(diagnosisLine(item))}</li>`).join('')}</ol>` : none) : richText(doc.sections?.diagnoses || '—');
  const labs = doc.labs ? (doc.labs.length ? laboratoryTables(doc.labs) : none) : richText(doc.sections?.results || '—');
  const procedures = doc.procedures ? (doc.procedures.length ? narrativeBlock('procedures', doc.procedures.map(procedureLine).join('\n')) : none) : narrativeBlock('procedures', doc.sections?.procedures || '—');
  const imaging = doc.imaging?.length ? `<ul class="epi-rows">${doc.imaging.map(row => `<li><strong>${h(day(row.time))} ${h(recordText(row.title))}</strong>${row.modality ? ` · ${h(t(row.modality))}` : ''}<br>${h(recordText(row.impression || ''))}</li>`).join('')}</ul>` : none;
  // Summaries saved before the medicines became rows kept them as text.
  const medications = doc.medications ? (doc.medications.length ? medicationTable(doc.medications) : none) : richText(doc.sections?.medications || '—');
  // TEHIK order: final diagnosis, anamnesis, procedures, radiology, laboratory, then the treatment summary onwards; medicines follow the recommendations.
  const after = narrative.findIndex(([key]) => key === 'recommendations') + 1;
  return [['diagnoses', 'Diagnoses', diagnoses], narrative[0], ['procedures', procedureTitle, procedures], ['imaging', 'Imaging', imaging], ['labs', 'Laboratory results', labs], ...narrative.slice(1, after), ['medications', medicationTitles[doc.kind], medications], ...narrative.slice(after)];
}
const documentPart = ([key, label, html]) => `<section class="report-block${shortForm.includes(key) ? ' epi-short' : ''}" data-epi-part="${key}"><h3>${h(t(label))}</h3>${html}</section>`;
function documentBlocks(doc, preview = false) {
  const parts = documentParts(doc);
  const jump = hasParts(doc.kind) ? `<div class="epi-jump print-hide"><span class="select-wrap"><select data-native-select data-epi-jump aria-label="${h(t('Jump to section'))}">
    <option value="">${h(t('Jump to section'))}</option>
    ${parts.map(([key, label]) => `<option value="${key}">${h(t(label))}</option>`).join('')}
  </select></span>${preview ? printButtons(doc.kind) : ''}</div>` : '';
  const addressee = doc.addressee ? `<p class="epi-addressee"><strong>${h(t('Addressee'))}:</strong> ${h(doc.addressee)}</p>` : '';
  return `<article class="epi-document">${jump}${addressee}${parts.map(documentPart).join('')}</article>`;
}

// Signed summaries of the patient's other encounters and from other providers, newest first: sources to copy from.
// Interim summaries of this encounter, newest first: the final summary can start from one.
export const interimSummaries = (record, encounterId) => (record.dischargeDocuments || []).filter(item => !item.external && item.kind === 'interim' && item.encounterId === encounterId).toSorted(newestDocument);
export const priorSummaries = (record, encounterId) => (record.dischargeDocuments || [])
  .filter(item => item.kind === 'epicrisis' && item.status === 'Signed' && (item.external || item.encounterId !== encounterId))
  .toSorted((a, b) => Date.parse(b.signedAt) - Date.parse(a.signedAt));

// The newest signed summary in this hospital by a doctor of the given specialty: the basis for the next one (e.g. a dialysis patient's).
export const latestSpecialtySummary = (record, encounterId, specialty, people) => specialty ? priorSummaries(record, encounterId).find(item => !item.external && people.find(person => person.id === item.authorId)?.specialty === specialty) || null : null;

// Incapacity for work certificate, opened from the record. input: { encounterId, type, start, diagnosisCode, caregiver }.
// Care leave is issued on the patient's chart for the person caring for them (SIM17: a parent), named with their personal code.
export function draftCertificate(input, record) {
  if (!record.encounters.some(item => item.id === input?.encounterId)) invalid('Choose an encounter belonging to this patient.');
  if (!certificateTypes.includes(input.type)) invalid('Choose the certificate type.');
  if (!validDate(input.start) || input.start > tallinnDate(getDemoNow())) invalid('Enter a start date that is not in the future.');
  if (!findIcd10(input.diagnosisCode)) invalid('Choose a diagnosis from the ICD-10 list.');
  if (input.type !== 'Care leave') return { encounterId: input.encounterId, type: input.type, start: input.start, diagnosisCode: input.diagnosisCode };
  const caregiver = input.caregiver;
  if (!caregiver || typeof caregiver !== 'object' || Array.isArray(caregiver)) invalid('Enter the caregiver’s name and personal code.');
  const name = shortText(caregiver.name, 'Enter the caregiver’s name and personal code.', 80);
  if (!parsePersonalCode(caregiver.personalCode)) invalid('Enter a valid Estonian personal code for the caregiver.');
  if (caregiver.personalCode === record.patient.personalCode) invalid('The caregiver is someone other than the patient.');
  return { encounterId: input.encounterId, type: input.type, start: input.start, diagnosisCode: input.diagnosisCode, caregiver: { name, personalCode: caregiver.personalCode } };
}
// Demo stand-in for the Health Insurance Fund query: certificates of the patient that cover days from `start` on.
export const certificateOverlaps = (record, start) => (record.workCertificates || []).filter(item => item.status !== 'Cancelled' && (item.end ?? '9999-12-31') >= start);
export function closeCertificate(certificate, end) {
  if (certificate.external) invalid('Certificates from other providers are read-only.');
  if (certificate.status !== 'Active') invalid('Only an active certificate can be changed.', true);
  if (end === undefined) return null;
  if (!validDate(end) || end < certificate.start || end > tallinnDate(getDemoNow())) invalid('Enter an end date from the start date to today.');
  return end;
}

// Patient or cadaver transport. input: { mode, from, to, time, note }.
export function draftTransport(input, record) {
  if (!transportModes.includes(input?.mode)) invalid('Choose a transport type.');
  if ((input.mode === 'Mortuary vehicle') !== isDeceased(record)) invalid(isDeceased(record) ? 'A deceased patient is transported by mortuary vehicle.' : 'A mortuary vehicle is only for a deceased patient.');
  const from = shortText(input.from, 'Enter where the transport starts.'), to = shortText(input.to, 'Enter the destination.');
  if (typeof input.time !== 'string' || !Number.isFinite(Date.parse(input.time)) || Math.abs(Date.parse(input.time) - Date.parse(getDemoNow())) > 30 * 86400000) invalid('Choose a transport time within 30 days.');
  const note = input.note ? shortText(input.note, 'The note can contain up to 300 characters.', 300) : null;
  for (const key of ['oxygen', 'isolation', 'attendant']) if (input[key] !== undefined && typeof input[key] !== 'boolean') invalid('Confirm oxygen, isolation and attendant requirements.');
  return { mode: input.mode, from, to, time: new Date(Date.parse(input.time)).toISOString(), note, oxygen: input.oxygen === true, isolation: input.isolation === true, attendant: input.attendant === true };
}
// Transports from `from` (a Tallinn date) for `days` days, grouped by day.
export function transportCalendar(transports, from = tallinnDate(getDemoNow()), days = 7) {
  const dates = Array.from({ length: days }, (_, index) => new Date(Date.parse(from + 'T12:00:00Z') + index * 86400000).toISOString().slice(0, 10));
  return dates.map(date => ({ date, items: transports.filter(item => tallinnDate(item.time) === date).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)) }));
}

// Case notifications for a doctor or resident about their care-team patients and the stays they are responsible for.
// Each kind is on unless the user switched it off (user.caseNotifications).
export function caseNotices(records, user, context, now = getDemoNow()) {
  if (!user) return [];
  const enabled = kind => user.caseNotifications?.[kind] !== false, day = 86400000;
  return records.filter(record => careTeamFor(record.patient.id, context).some(person => person.id === user.id) || record.encounters.some(item => item.responsibleUserId === user.id))
    .flatMap(record => {
      const notices = [], admitted = activeEncounter(record, 'Inpatient');
      const notice = (kind, encounter, time) => notices.push({ kind, patientId: record.patient.id, encounterId: encounter.id, time });
      // An outpatient or emergency visit that was still open (or ended within a day) when the stay began.
      if (enabled('admittedOutpatient') && admitted && record.encounters.some(item => item.type !== 'Inpatient' && item.status !== 'Cancelled' && Date.parse(item.start) <= Date.parse(admitted.start) && (item.status !== 'Completed' || Date.parse(item.end) >= Date.parse(admitted.start) - day))) notice('admittedOutpatient', admitted, admitted.start);
      for (const item of record.encounters) {
        if (enabled('longOutpatient') && item.type === 'Outpatient' && item.status === 'Active' && Date.parse(now) - Date.parse(item.start) > 30 * day) notice('longOutpatient', item, item.start);
        if (enabled('openCase') && caseOpen(record, item)) notice('openCase', item, item.end);
      }
      return notices;
    }).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
}

// ---- Browser: chart block, document editor and viewer, certificates, transport, case notifications ----
let app = null;
const writer = () => app.state.role === 'clinician' && canWriteSummary(app.state.currentUser);
const docsOf = record => record.dischargeDocuments || [];
const encounterName = (record, id) => recordText(record.encounters.find(item => item.id === id)?.label || '');
const submissionsOf = (record, doc) => (record.caseClosures || []).flatMap(item => item.submissions).filter(item => item.documentId === doc.id);
const shortDay = value => app.date(value, { year: 'numeric' });
const openDocument = doc => `${doc.note ? 'data-note' : 'data-epi-open'}="${h(doc.id)}"`;
const docItem = doc => menuItem(documentTitles[doc.kind], openDocument(doc), { state: [doc.external ? t(doc.provider) : t(doc.status), shortDay(doc.signedAt || doc.createdAt)].join(' · ') });
// Certificates of incapacity for work, among the documents in the chart's More menu.
export function certificateItems() {
  const record = app.record(), id = app.state.encounterId, encounter = record.encounters.find(item => item.id === id);
  return (record.workCertificates || []).filter(item => !encounter || item.encounterId === id).map(item => menuItem(item.type, `data-tvl-open="${h(item.id)}"`, { state: [t(item.status), `${shortDay(item.start + 'T12:00:00Z')} – ${item.end ? shortDay(item.end + 'T12:00:00Z') : t('open')}`].join(' · ') })).join('')
    + (encounter && writer() ? menuItem(record.patient.age < 18 ? 'New care leave certificate' : 'New certificate of incapacity for work', 'data-tvl-new', { glyph: 'plus' }) : '');
}
const newestDocument = (a, b) => Date.parse(b.signedAt || b.updatedAt || b.createdAt) - Date.parse(a.signedAt || a.updatedAt || a.createdAt);
// Only a stay discharged here misses its summary; imported history never had one.
const missingSummary = (record, encounter) => Boolean(encounter?.type === 'Inpatient' && encounter.status === 'Completed' && encounter.dischargedBy && writer())
  && !docsOf(record).some(doc => !doc.external && doc.kind === 'epicrisis' && doc.encounterId === encounter.id);
// The written summaries of the selected stay in the chart's action row: one opens directly, several open as a menu, newest first.
// All visits together list every document. menu is the chart's own menu builder.
export function summaryActions(menu) {
  const record = app.record(), id = app.state.encounterId, encounter = record.encounters.find(item => item.id === id);
  // An imported stay keeps its discharge summary as a note.
  const imported = record.events.filter(event => event.label === documentTitles.epicrisis && (!encounter || event.encounterId === id)
    && record.notes.some(note => note.id === event.noteId && documentAccessLevel(app.state.currentUser, note.kind) !== 'none'))
    .map(event => ({ id: event.noteId, kind: 'epicrisis', status: 'Signed', signedAt: event.time, note: true }));
  const docs = [...docsOf(record).filter(doc => !encounter || (!doc.external && hasParts(doc.kind) && doc.encounterId === id)), ...imported].toSorted(newestDocument), [doc] = docs;
  const label = doc && [t(documentTitles[doc.kind]), doc.status === 'Draft' ? t('Draft') : '', doc.kind === 'interim' || !encounter ? app.date(doc.signedAt || doc.createdAt) : ''].filter(Boolean).join(' · ');
  return (docs.length > 1 ? menu('chart-summaries', h(t('Summaries')), docs.map(docItem).join(''), '', 'action-menu-list')
    : doc ? `<button type="button" class="secondary-button record-action" ${openDocument(doc)}>${h(label)}</button>` : '')
    + (missingSummary(record, encounter) ? addButton('Prepare discharge summary', 'data-epi-new="epicrisis"') : '');
}
// A signed document as one line of text for the clinical course, and in full when its row is open.
export const documentText = doc => documentSections[doc.kind].filter(([key]) => doc.sections?.[key]).map(([key, label]) => `${t(label)}: ${plainText(doc.sections[key]).replace(/\s+/g, ' ').trim()}`).join(' ');
export const documentHtml = doc => `<article class="epi-document">${documentParts(doc).map(documentPart).join('')}</article>`;

// Writing the stay's summaries, case closure and death documents, in the chart's discharge menu.
export function dischargeItems() {
  const record = app.record(), id = app.state.encounterId, encounter = record.encounters.find(item => item.id === id);
  if (!encounter) return '';
  const own = kind => docsOf(record).find(doc => !doc.external && doc.kind === kind && doc.encounterId === id);
  const summary = own('epicrisis'), closure = (record.caseClosures || []).find(item => item.encounterId === id), write = writer();
  const note = parts => `<p class="menu-note">${parts.filter(Boolean).map(h).join(' · ')}</p>`;
  const basis = !summary && write ? latestSpecialtySummary(record, id, app.state.currentUser?.specialty, app.state.demoUsers || []) : null;
  // The discharge summary compiles from the current record; an interim summary's text (a state since passed) is offered under
  // "Compile from the record" rather than copied in.
  const summaries = (!summary && write ? (missingSummary(record, encounter) ? '' : menuItem('Prepare discharge summary', 'data-epi-new="epicrisis"', { glyph: 'plus', state: t('Not started') }))
    + (basis ? menuItem(t('From the latest {specialty} summary', { specialty: t(app.state.currentUser.specialty) }), `data-epi-basis="${h(basis.id)}"`, { glyph: 'plus' }) : '') : '')
    + (write && encounter.status === 'Active' ? menuItem('Interim summary', 'data-epi-new="interim"', { glyph: 'plus' }) : '');
  // The stay's discharge status where nurses look.
  const status = encounter.type !== 'Inpatient' ? '' : encounter.status === 'Active' ? note([t('Discharge by doctor pending'), t(summary?.status === 'Signed' ? 'Summary signed' : 'Summary not signed')])
    : encounter.dischargedBy ? note([t('Discharged'), app.stamp(encounter.end), recordText(encounter.dischargeDestination || ''), encounter.receivingHospital, encounter.departureTransport && `${t('Departure transport')}: ${encounter.departureTransport}`, encounter.escort && `${t('Escort')}: ${encounter.escort}`, encounter.dischargedBy]) : '';
  const caseState = closure ? note([t('Case closed'), app.stamp(closure.closedAt), closure.closedBy]) : !caseOpen(record, encounter) ? '' : write ? menuItem('Close case', 'data-case-close', { state: t('Case open') }) : note([t('Case open')]);
  const deathDocument = (kind, label) => own(kind) ? docItem(own(kind)) : write ? menuItem(label, `data-epi-new="${kind}"`) : '';
  const death = encounter.dischargeDestination === 'Deceased' ? menuGroup('Death recorded', deathDocument('autopsy', 'Review autopsy referral') + deathDocument('death-certificate', 'Death certificate')
    + (canBookTransport(app.state.currentUser) ? menuItem('Book mortuary transport', 'data-transport-calendar') : '')) : '';
  return summaries + status + caseState + death;
}

// Document viewer: also the print layout.
export function showDocument(id) {
  const record = app.record(), doc = docsOf(record).find(item => item.id === id);
  if (!doc) return;
  const identity = app.patientIdentity() || `<div class="print-only">${app.patientIdentity(record.patient, true)}</div>`;
  const sent = doc.sentTo ? [doc.sentTo] : submissionsOf(record, doc);
  const meta = doc.external
    ? `${h(t(doc.provider))} · ${h(doc.author)} · ${app.stamp(doc.signedAt)}<br><span class="badge neutral">${h(t(doc.source))}</span>`
    : `${h(doc.author)} · ${h(t(doc.status))}${doc.signedBy && doc.signedBy !== doc.author ? ' · ' + h(t('Signed by {name}', { name: doc.signedBy })) : ''}${doc.status === 'Draft' && doc.updatedBy && doc.updatedBy !== doc.author ? ' · ' + h(t('Last edited by {name}', { name: doc.updatedBy })) : ''}${doc.signedAt ? ' · ' + app.stamp(doc.signedAt) : ''} · ${h(t('Revision {number}', { number: doc.version }))}${doc.amendedAt ? ' · ' + h(t('Amended {time}', { time: app.stamp(doc.amendedAt) })) : ''}${doc.kind === 'epicrisis' && doc.status === 'Signed' && !sent.length ? `<br><span class="badge amber">${h(t('Marked for sending'))}</span> ${h(t('Sent to the health information system when the case is closed.'))}` : ''}${sent.map(item => `<br><span class="badge teal">${h(t('Sent (demo)'))}</span> ${h(t(item.registry))} · ${h(item.messageId)}`).join('')}`;
  const editable = app.state.role === 'clinician' && canEditDocument(doc, app.state.currentUser);
  // A draft shows the medication list as it is now; signing keeps a copy.
  const shown = doc.status === 'Draft' && medicationTitles[doc.kind] ? { ...doc, medications: medicationRows(record, doc.encounterId, doc.kind) } : doc;
  // SIM17: the document prints in its own language; the addressee field logs who the printed copy is for.
  const recipient = doc.kind === 'epicrisis' && !doc.external ? `<label class="field print-hide">${h(t('Addressee (optional)'))}<input data-print-recipient maxlength="160" autocomplete="off" value="${h(doc.addressee || '')}"/></label>` : '';
  app.openDialog(documentTitles[doc.kind], `${inLanguage(doc.language, () => `<div class="print-only print-header"><strong>${h(t('Taara Regional Hospital'))}</strong><span>${h(t('Demonstration document with fictional data'))}</span></div>`)}${identity}<p class="small muted">${doc.external ? '' : h(encounterName(record, doc.encounterId)) + '<br>'}${meta}</p>${recipient}${inLanguage(doc.language, () => documentBlocks(shown))}`,
    `${doc.external ? '' : `<button class="secondary-button" data-history="${h(doc.id)}">${h(t('Revision history'))}</button>`}${printButtons(doc.kind)}${editable ? `<button class="primary-button" data-epi-edit="${h(doc.id)}">${app.icon('edit')}${h(t(doc.status === 'Signed' ? 'Amend' : 'Edit draft'))}</button>` : ''}`, 'Discharge');
}

// Editor: sections prefilled from the case; lines from this encounter or an earlier summary can be inserted again.
let compiled = [];
// The prefill follows the document language chosen in the open editor.
const documentLanguage = () => app.dialog.querySelector('#epi-form')?.dataset.language || getLanguage();
const compile = (record, encounterId, kind, language = documentLanguage()) => inLanguage(language, () => caseItems(record, encounterId, kind, (app.state?.outpatient?.appointments || []).map(item => ({ ...item, doctor: (app.state?.demoUsers || []).find(person => person.id === item.userId)?.name }))));
const sectionBackups = new Map();
function sourceItems(record, encounterId, kind, source) {
  if (source === 'case') return compile(record, encounterId, kind);
  const prior = [...interimSummaries(record, encounterId), ...priorSummaries(record, encounterId)].find(item => item.id === source);
  return prior ? documentSections[kind].filter(([key]) => prior.sections[key]).map(([key]) => ({ section: key, text: prior.sections[key] })) : [];
}
function renderItems(kind) {
  const labels = Object.fromEntries(documentSections[kind]);
  app.dialog.querySelector('#epi-items').innerHTML = compiled.map((item, index) => `<label class="check-row"><input type="checkbox" data-epi-item="${index}"/><span><strong>${h(t(labels[item.section]))}</strong> · <span class="epi-text">${h(plainText(item.text))}</span></span></label>`).join('') || `<p class="empty">${h(t('Nothing to insert from this source.'))}</p>`;
}
function sectionEditor(kind, key, label, value, canRefresh) {
  const title = h(t(label)), id = `epi-section-${key}`;
  const allowAI = aiEnabled(app.state) && aiDocumentSection(kind, key);
  const ai = allowAI && aiDraftSection(kind, key);
  const generate = ai ? `<button type="button" class="text-button" data-epi-generate="${key}" aria-label="${title} · ${h(t('Draft with AI'))}">${app.icon('sparkle')}${h(t('Draft with AI'))}</button>` : '';
  const input = kind === 'death-certificate'
    ? `<label class="field">${title}<input id="${id}" data-section="${key}" aria-label="${title}" maxlength="300" value="${h(value)}"/></label>`
    : `<div class="spread wrap"><label for="${id}">${title}</label>${generate}</div>
      ${ai ? '<div data-epi-suggestion role="status" hidden></div>' : ''}
      <textarea data-rich-text id="${id}" data-section="${key}" aria-label="${title}" rows="4" maxlength="8000">${h(value)}</textarea>
      ${dictationButton(id)}${allowAI ? aiFormatButton(id, { kind, section: key }) : ''}`;
  const replace = canRefresh ? `<button type="button" class="text-button" data-epi-refresh="${key}" aria-label="${title} · ${h(t('Replace from current record'))}">${h(t('Replace from current record'))}</button>` : '';
  const undo = `<button type="button" class="text-button" data-epi-undo="${key}" aria-label="${title} · ${h(t('Undo replacement'))}" hidden>${h(t('Undo replacement'))}</button>`;
  return `<div class="epi-field">${input}<div class="row wrap">${replace}${undo}</div></div>`;
}

async function generateSection(button) {
  const form = button.closest('form'), field = button.closest('.epi-field');
  const area = field.querySelector('[data-section]'), preview = field.querySelector('[data-epi-suggestion]');
  const before = area.value, patientId = app.record().patient.id;
  const { kind, encounter: encounterId } = form.dataset, section = area.dataset.section;
  button.disabled = true;
  preview.hidden = false;
  preview.textContent = t('Writing the summary…');
  try {
    const draft = await app.api('ai/discharge-section', { patientId, encounterId, kind, section, language: form.dataset.language || getLanguage() });
    if (!form.isConnected || patientId !== app.record().patient.id) return;
    preview.innerHTML = `<div class="spread wrap">${aiNotice()}<span class="small muted">${app.stamp(draft.createdAt)}</span></div>
      ${summaryText(draft, 'data-epi-reference')}<div data-epi-sources></div>
      <div class="row wrap"><button type="button" class="secondary-button" data-epi-apply>${h(t(before.trim() ? 'Replace with draft' : 'Use draft'))}</button>
      <button type="button" class="text-button" data-epi-discard>${h(t('Discard draft'))}</button></div>`;
    preview.onclick = event => {
      const ref = event.target.closest('[data-epi-reference]');
      if (ref) {
        const statement = draft.statements[Number(ref.dataset.epiReference)];
        preview.querySelector('[data-epi-sources]').innerHTML = statement.sources.map(n => sourceCard(draft.sources[n], false)).join('');
        return;
      }
      if (event.target.closest('[data-epi-apply]')) {
        if (before !== area.value) {
          preview.textContent = t('This section changed. Generate a new draft to keep your edits.');
          return;
        }
        sectionBackups.set(section, before);
        area.value = draft.text;
        area.dispatchEvent(new Event('input', { bubbles: true }));
        field.querySelector('[data-epi-undo]').hidden = false;
      } else if (!event.target.closest('[data-epi-discard]')) return;
      preview.hidden = true;
      preview.replaceChildren();
      preview.onclick = null;
    };
    if (field.closest('[data-epi-panel]').hidden) app.notify(t('AI draft ready · {section}', { section: t(Object.fromEntries(documentSections[kind])[section]) }));
  } catch (error) { preview.textContent = t(error.message); }
  finally { button.disabled = false; }
}

// An open editor owns the revision it actually displayed, even after a
// background refresh. Compare each narrative and each ordered selection
// independently. Applying a review never saves or signs a document.
const editing = new WeakMap();
const selectedParts = [
  ['diagnosisIds', 'diagnoses', 'data-epi-dx', 'Diagnoses'],
  ['procedureIds', 'procedures', 'data-epi-proc', procedureTitle],
  ['labIds', 'labs', 'data-epi-lab', 'Laboratory results'],
  ['imagingIds', 'imaging', 'data-epi-img', 'Imaging'],
];
function savedParts(doc) {
  return { ...doc.sections, ...Object.fromEntries(selectedParts.map(([key, group]) =>
    [key, (doc[group] || []).map(row => row.id)])) };
}
function documentEditor(form, doc) {
  function read() {
    const input = formInput(form);
    const mine = { ...input.sections };
    for (const [key] of selectedParts) if (input[key]) mine[key] = input[key];
    return mine;
  }
  const labels = Object.fromEntries(documentSections[doc.kind]);
  for (const [key, , , label] of selectedParts) labels[key] = label;
  const renderValue = (key, value, side, latest) => {
    if (!Array.isArray(value)) return value ? richText(value) : h(t('None recorded.'));
    const [, group] = selectedParts.find(([name]) => name === key);
    return value.map(id => {
      const row = candidates[group].find(item => item.id === id) || latest[group].find(item => item.id === id);
      return h(row?.code || row?.label || row?.title || row?.name || id);
    }).join(', ') || h(t('None recorded.'));
  };
  return versionedEditor({
    original: doc, panel: form.querySelector('[data-epi-conflict]'), read, project: savedParts, labels, renderValue,
    canApply: (latest, base) => latest.status === base.status && canEditDocument(latest, app.state.currentUser),
    write: applyChanges,
    afterReview() {
      form.querySelector('#epi-error').hidden = true;
      if (hasParts(doc.kind)) { syncLabSelection(form); showTab('documentation'); }
      form.dispatchEvent(new Event('input', { bubbles: true }));
      app.notify(t('Changes combined. Review the draft before saving.'));
    },
  });
  function applyChanges(apply) {
    const updates = [];
    for (const { key, saved } of apply) {
      if (!Array.isArray(saved)) {
        const area = form.querySelector(`[data-section="${key}"]`);
        updates.push(() => { area.value = saved || ''; });
        continue;
      }
      const [, , attr] = selectedParts.find(([name]) => name === key);
      const boxes = new Map([...form.querySelectorAll(`[${attr}]`)].map(box => [box.getAttribute(attr), box]));
      if (saved.some(id => !boxes.has(id))) {
        showError('A saved item is missing from this chart. Keep your draft and refresh the chart.', 'epi-error');
        return false;
      }
      updates.push(() => {
        for (const [id, box] of boxes) box.checked = saved.includes(id);
        if (key === 'diagnosisIds') for (const id of saved.toReversed()) {
          const row = boxes.get(id).closest('li');
          row.parentNode.prepend(row);
        }
      });
    }
    for (const update of updates) update();
  }
}
function showEditor(kind, doc = null, basisId = null) {
  const record = app.record(), encounterId = doc?.encounterId || app.state.encounterId;
  if (!writer() || !record.encounters.some(item => item.id === encounterId)) return;
  const language = doc?.language || getLanguage();
  compiled = compile(record, encounterId, kind, language);
  sectionBackups.clear();
  // A new summary may start from an earlier one or from this stay's interim summary: its sections replace the compiled text where it has any.
  const earlier = [...interimSummaries(record, encounterId), ...priorSummaries(record, encounterId)];
  const basis = !doc && basisId ? earlier.find(item => item.id === basisId) : null;
  const values = doc?.sections || { ...inLanguage(language, () => draftSections(compiled, kind)), ...Object.fromEntries(Object.entries(basis?.sections || {}).filter(([, text]) => text)) };
  const sources = [['case', t('This encounter')], ...interimSummaries(record, encounterId).filter(item => item.id !== doc?.id).map(item => [item.id, `${t('Interim summary')} · ${item.author} · ${app.date(item.signedAt || item.updatedAt || item.createdAt, { year: 'numeric' })}`]), ...(hasParts(kind) ? priorSummaries(record, encounterId).map(item => [item.id, `${t('Discharge summary')} · ${item.external ? t(item.provider) : encounterName(record, item.encounterId)} · ${app.date(item.signedAt, { year: 'numeric' })}`]) : [])];
  const signed = doc?.status === 'Signed', summary = hasParts(kind);
  // The medicines part is the home medication list itself, so the doctor fixes that list first (one list, no discharge copy).
  const stay = record.encounters.find(item => item.id === encounterId), homeOpen = kind === 'epicrisis' && !signed && stay?.type === 'Inpatient' && stay.status === 'Active' ? homeListReview(record, stay).filter(row => row.kind !== 'new').length : 0;
  const homeNotice = homeOpen ? `<div class="reversal-preview"><p><strong>${h(t('Home medication list: {count} differences from the hospital prescriptions', { count: homeOpen }))}</strong></p><p class="small">${h(t('The medicines are the home medication list itself. Fix the list first; the draft is saved and reopened afterwards.'))}</p><button type="button" class="secondary-button" data-epi-home-review>${h(t('Fix the home medication list'))}</button></div>` : '';
  const medicines = summary ? medicationRows(record, encounterId, kind) : [];
  const medicineBlock = summary ? `<div class="field"><span>${h(t(medicationTitles[kind]))}</span>${medicines.length ? medicationTable(medicines) :`<p class="small muted">${h(t('None recorded.'))}</p>`}<p class="small muted">${h(t(kind === 'interim' ? 'From the hospital prescriptions. Change them in Medications; the summary copies them when it is saved.' : 'From the home medication list. Change the list, not the summary; the summary copies it when it is saved.'))}</p></div>` : '';
  const panel = (id, html) => summary ? `<section data-epi-panel="${id}" ${id === 'diagnoses' ? '' : 'hidden'}>${html}</section>` : html;
  const letter = kind === 'epicrisis' ? `<div class="field-grid">${field('Document language', select('epi-language', 'Document language', [['et', 'Eesti'], ['en', 'English']], language))}${field('Addressee (optional)', `<input id="epi-addressee" data-print-recipient maxlength="160" autocomplete="off" value="${h(doc?.addressee || '')}" placeholder="${h(t('e.g. family doctor abroad'))}"/>`)}</div>${portalHoldFields('epi-', doc)}` : '';
  app.openDialog(doc ? (signed ? 'Amend document' : 'Edit draft') : documentTitles[kind], `<form id="epi-form" class="note-form" data-kind="${kind}" data-id="${h(doc?.id || '')}" data-encounter="${h(encounterId)}" data-language="${h(language)}">${app.patientIdentity()}<p class="small muted">${h(encounterName(record, encounterId))}${signed ? ' · ' + h(t('Signed documents keep every earlier revision.')) : ''}</p>${letter}`
    + (summary ? partsEditor(record, encounterId, doc, homeNotice) : '')
    + panel('documentation', `<details class="reversal-preview"><summary>${h(t('Compile from the record'))}</summary><label class="field">${h(t('Source'))}<span class="select-wrap"><select data-searchable id="epi-source" aria-label="${h(t('Source'))}">${sources.map(([value, label]) => `<option value="${h(value)}">${h(label)}</option>`).join('')}</select></span></label><div id="epi-items" class="stack"></div><button type="button" class="secondary-button" data-epi-insert>${h(t('Insert selected'))}</button></details>`
    + documentSections[kind].map(([key, label]) => sectionEditor(kind, key, label, values[key] || '', compiled.some(item => item.section === key)) + (key === 'anamnesis' && summary ? procedurePicker(doc) : '') + (key === 'recommendations' ? medicineBlock : '')).join(''))
    + panel('summary', `<div class="print-only print-header"><strong>${h(t('Taara Regional Hospital'))}</strong><span>${h(t('Demonstration document with fictional data'))}</span></div><p class="feedback print-hide" role="status">${h(t('Review the whole document here. Pressing the sign button now signs it as shown.'))}</p><div id="epi-preview"></div>`)
    + `<section class="note-conflict" data-epi-conflict hidden></section>${errorBox('epi-error')}</form>`,
  `${cancel()}${signed ? '' : `<button class="secondary-button" data-epi-save="draft">${h(t('Save draft'))}</button>`}<button class="primary-button" data-epi-save="sign">${h(t(signed ? 'Save amendment' : kind === 'autopsy' ? 'Sign and send' : kind === 'epicrisis' ? 'Sign and mark for sending' : 'Sign'))}</button>`, 'Discharge');
  const form = app.dialog.querySelector('#epi-form');
  if (doc) editing.set(form, documentEditor(form, doc));
  renderItems(kind);
  if (summary) { showTab('diagnoses'); syncLabSelection(app.dialog); }
}

// Discharge summary tabs: diagnoses, laboratory results and imaging are chosen from the record; the summary tab previews the whole document.
const epicrisisTabs = [['diagnoses', 'Diagnoses'], ['labs', 'Laboratory results'], ['imaging', 'Imaging'], ['documentation', 'Documentation'], ['summary', 'Summary']];
let candidates = null;
const printButtons = kind => `<button type="button" class="secondary-button" data-epi-print>${h(t('Print'))}</button>${kind === 'epicrisis' ? `<button type="button" class="secondary-button" data-epi-print="short">${h(t('Print short form'))}</button>` : ''}`;
function labPicker(chosen) {
  if (!candidates.labs.length) return `<p class="empty">${h(t('No laboratory results in this encounter.'))}</p>`;
  return `<div class="epi-lab-tools">
    <input type="search" data-epi-search placeholder="${h(t('Find test or panel'))}" aria-label="${h(t('Find test or panel'))}"/>
    <button type="button" class="text-button" data-epi-select="all">${h(t('Select all'))}</button>
    <button type="button" class="text-button" data-epi-select="abnormal">${h(t('Abnormal only'))}</button>
    <button type="button" class="text-button" data-epi-select="default" title="${h(t('Ticked results are listed in the summary. The first and last value of each abnormal test are ticked to start with.'))}">${h(t('Restore defaults'))}</button>
    <button type="button" class="text-button" data-epi-select="none">${h(t('Clear selection'))}</button>
    <span class="small muted" role="status" data-epi-count></span>
  </div><p class="empty" data-epi-no-match hidden>${h(t('No matching tests.'))}</p>${laboratoryTables(candidates.labs, new Set(chosen.labIds))}`;
}
function groupResults(toggle) {
  const table = toggle.closest('table');
  if (toggle.dataset.epiGroup === 'test') return toggle.closest('tr').querySelectorAll('[data-epi-lab]');
  if (toggle.dataset.epiGroup === 'sample') return table.querySelectorAll(`td:nth-child(${toggle.closest('th').cellIndex + 1}) [data-epi-lab]`);
  return table.querySelectorAll('[data-epi-lab]');
}
function syncLabSelection(root) {
  for (const toggle of root.querySelectorAll('[data-epi-group]')) {
    const boxes = groupResults(toggle), count = [...boxes].filter(box => box.checked).length;
    toggle.checked = count === boxes.length;
    toggle.indeterminate = count > 0 && !toggle.checked;
  }
  const status = app.dialog.querySelector('[data-epi-count]');
  if (status) status.textContent = t('{count} selected', { count: app.dialog.querySelectorAll('[data-epi-lab]:checked').length });
}
function selectLabs(mode) {
  const ids = new Set(mode === 'default' ? defaultSelection(candidates).labIds : candidates.labs.filter(row => mode === 'all' || (mode === 'abnormal' && row.flag)).map(row => row.id));
  for (const box of app.dialog.querySelectorAll('.epi-discipline .table-scroll:not([hidden]) [data-epi-lab]')) box.checked = ids.has(box.dataset.epiLab);
  syncLabSelection(app.dialog);
}
function filterLabs(input) {
  const query = input.value.trim().toLocaleLowerCase();
  const panel = input.closest('[data-epi-panel]');
  const names = new Map(candidates.labs.map(row => [row.id, tests[row.testId].shortLabel]));
  for (const group of panel.querySelectorAll('.epi-discipline')) {
    for (const table of group.querySelectorAll('.table-scroll')) {
      const aliases = [...table.querySelectorAll('[data-epi-lab]')].map(box => names.get(box.dataset.epiLab));
      table.hidden = ![table.textContent, ...aliases].join(' ').toLocaleLowerCase().includes(query);
    }
    group.hidden = !group.querySelector('.table-scroll:not([hidden])');
  }
  panel.querySelector('[data-epi-no-match]').hidden = !!panel.querySelector('.epi-discipline:not([hidden])');
  panel.scrollTop = 0;
}
// The stay's procedures, ticked by default; a summary saved before procedures became rows starts with all of them too.
function procedurePicker(doc) {
  const ids = doc?.procedures ? doc.procedures.map(row => row.id) : candidates.procedures.map(row => row.id);
  const rows = candidates.procedures.map(row => `<label class="check-row"><input type="checkbox" data-epi-proc="${h(row.id)}" ${ids.includes(row.id) ? 'checked' : ''}/><span>${h(procedureLine(row))}</span></label>`).join('');
  return `<div class="epi-field" role="group" aria-labelledby="epi-procedures-title"><div class="spread wrap"><span id="epi-procedures-title">${h(t(procedureTitle))}</span></div>${rows ? `<div class="stack">${rows}</div>` : `<p class="small muted">${h(t('No procedures in this encounter.'))}</p>`}</div>`;
}
function partsEditor(record, encounterId, doc, homeNotice) {
  candidates = epicrisisCandidates(record, encounterId);
  // A diagnosis coded after the draft was saved (Add diagnosis) joins the draft's list.
  const added = doc?.status === 'Draft' ? candidates.diagnoses.filter(row => Date.parse((record.diagnoses || []).find(item => item.id === row.id)?.time) > Date.parse(doc.updatedAt || doc.createdAt)).map(row => row.id) : [];
  const chosen = doc ? { diagnosisIds: [...new Set([...(doc.diagnoses || []).map(row => row.id), ...added])], labIds: (doc.labs || []).map(row => row.id), imagingIds: (doc.imaging || []).map(row => row.id) } : defaultSelection(candidates);
  const box = (attribute, row, ids, label) => `<input type="checkbox" ${attribute}="${h(row.id)}" aria-label="${h(label)}" ${ids.includes(row.id) ? 'checked' : ''}/>`;
  // Chosen diagnoses first, in the document's order; the encounter's other diagnoses follow unticked.
  const diagnoses = [...chosen.diagnosisIds.map(id => candidates.diagnoses.find(row => row.id === id)).filter(Boolean), ...candidates.diagnoses.filter(row => !chosen.diagnosisIds.includes(row.id))];
  const diagnosisList = diagnoses.length ? `<ol class="epi-order">${diagnoses.map(row => `<li><label class="check-row">${box('data-epi-dx', row, chosen.diagnosisIds, diagnosisLine(row))}<span>${h(diagnosisLine(row))}</span></label><span class="row"><button type="button" class="text-button" data-epi-move="-1" aria-label="${h(t('Move up'))}: ${h(row.code)}">↑</button><button type="button" class="text-button" data-epi-move="1" aria-label="${h(t('Move down'))}: ${h(row.code)}">↓</button></span></li>`).join('')}</ol>` : `<p class="empty">${h(t('Record a diagnosis for this encounter first.'))}</p>`;
  const imaging = candidates.imaging.map(row => `<label class="check-row">${box('data-epi-img', row, chosen.imagingIds, imagingLine(row))}<span><strong>${h(day(row.time))} ${h(recordText(row.title))}</strong> · ${h(t(row.modality))}<br><span class="small">${h(recordText(row.impression || ''))}</span></span></label>`).join('');
  return `<div class="segmented print-hide" aria-label="${h(t('Discharge summary parts'))}">${epicrisisTabs.map(([id, label]) => `<button type="button" data-epi-tab="${id}" aria-pressed="${id === 'diagnoses'}">${h(t(label))}</button>`).join('')}</div>`
    + `<section data-epi-panel="diagnoses">${homeNotice}<p class="small muted">${h(t('Diagnoses are recorded and changed in the chart. Choose which ones the summary lists and their order; the main diagnosis comes first.'))}</p>${diagnosisList}${writer() ? addButton('Add diagnosis', 'data-epi-dx-new') : ''}<p class="small muted">${h(t('The course, treatment and recommendations are written under Documentation.'))} <button type="button" class="text-button" data-epi-goto="documentation">${h(t('Go to Documentation'))}</button></p></section>`
    + `<section data-epi-panel="labs" hidden>${labPicker(chosen)}</section>`
    + `<section data-epi-panel="imaging" hidden>${imaging ? `<div class="stack">${imaging}</div>` : `<p class="empty">${h(t('No imaging reports in this encounter.'))}</p>`}</section>`;
}
// The form's current content as a document: what the summary tab shows and prints.
function formInput(form, sign = false) {
  const ids = attribute => [...form.querySelectorAll(`[${attribute}]:checked`)].map(box => box.getAttribute(attribute));
  const sections = Object.fromEntries([...form.querySelectorAll('[data-section]')].map(area => [area.dataset.section, area.value]));
  const letter = form.querySelector('#epi-addressee') ? { language: form.querySelector('#epi-language').value, addressee: form.querySelector('#epi-addressee').value,
    portalHoldUntil: form.querySelector('#epi-portalHoldUntil').value || null, portalHoldReason: form.querySelector('#epi-portalHoldReason').value || null } : {};
  return { kind: form.dataset.kind, encounterId: form.dataset.encounter, sections, sign, ...letter, ...(hasParts(form.dataset.kind) ? { diagnosisIds: ids('data-epi-dx'), procedureIds: ids('data-epi-proc'), labIds: ids('data-epi-lab'), imagingIds: ids('data-epi-img') } : {}) };
}
function showTab(id) {
  for (const button of app.dialog.querySelectorAll('[data-epi-tab]')) button.setAttribute('aria-pressed', String(button.dataset.epiTab === id));
  for (const section of app.dialog.querySelectorAll('[data-epi-panel]')) section.hidden = section.dataset.epiPanel !== id;
  if (id !== 'summary') return;
  const input = formInput(app.dialog.querySelector('#epi-form')), pick = (rows, ids) => ids.map(item => rows.find(row => row.id === item));
  app.dialog.querySelector('#epi-preview').innerHTML = inLanguage(input.language, () => documentBlocks({ kind: input.kind, addressee: input.addressee, sections: input.sections, diagnoses: pick(candidates.diagnoses, input.diagnosisIds), procedures: candidates.procedures.filter(row => input.procedureIds.includes(row.id)), labs: candidates.labs.filter(row => input.labIds.includes(row.id)), imaging: candidates.imaging.filter(row => input.imagingIds.includes(row.id)), medications: medicationRows(app.record(), input.encounterId, input.kind) }, true));
}
// A new document language rewrites the prefilled sections the user has not edited, and the lines offered for insertion.
function changeLanguage(language) {
  const form = app.dialog.querySelector('#epi-form'), { kind, encounter } = form.dataset;
  const before = inLanguage(form.dataset.language, () => draftSections(compiled, kind));
  form.dataset.language = language;
  compiled = compile(app.record(), encounter, kind, language);
  const after = inLanguage(language, () => draftSections(compiled, kind));
  for (const area of form.querySelectorAll('[data-section]')) {
    if (area.value.trim() !== (before[area.dataset.section] || '').trim()) continue;
    area.value = after[area.dataset.section] || '';
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }
  form.querySelector('#epi-source').value = 'case';
  renderItems(kind);
}
function moveDiagnosis(target) {
  const row = target.closest('li');
  if (target.dataset.epiMove === '-1') row.previousElementSibling?.before(row); else row.nextElementSibling?.after(row);
  target.focus();
}
function insertSelected() {
  for (const box of app.dialog.querySelectorAll('[data-epi-item]:checked')) {
    const item = compiled[box.dataset.epiItem], area = app.dialog.querySelector(`[data-section="${item.section}"]`);
    area.value = area.value.trim() ? `${area.value.trimEnd()}${area.tagName === 'INPUT' ? '; ' : '\n'}${item.text}` : item.text;
    box.checked = false;
  }
}
async function refreshSection(key, target) {
  const form = app.dialog.querySelector('#epi-form'), area = form?.querySelector(`[data-section="${key}"]`);
  if (!area) return;
  target.disabled = true;
  try {
    app.applyWorkspace(await app.api('workspace'));
    if (!area.isConnected) return;
    if (!sectionBackups.has(key)) sectionBackups.set(key, area.value);
    area.value = inLanguage(form.dataset.language, () => draftSections(compile(app.record(), form.dataset.encounter, form.dataset.kind), form.dataset.kind))[key] || '';
    app.dialog.querySelector(`[data-epi-undo="${key}"]`).hidden = false;
  } catch (error) { showError(error.message, 'epi-error'); }
  finally { target.disabled = false; }
}
function undoSection(key, target) {
  const area = app.dialog.querySelector(`[data-section="${key}"]`);
  if (!area || !sectionBackups.has(key)) return;
  area.value = sectionBackups.get(key);
  sectionBackups.delete(key);
  target.hidden = true;
}
// Returns false after showing what blocks saving (or signing): a missing part opens its tab, narrative sections are under Documentation.
function checkDocument(form, sign) {
  const record = app.record(), current = editing.get(form)?.current || null;
  try { draftDocument(formInput(form, sign), record, current); return true; } catch (error) {
    if (error.section && hasParts(form.dataset.kind)) showTab(['diagnoses', 'labs'].includes(error.section) ? error.section : 'documentation');
    const section = error.section && app.dialog.querySelector(`#epi-section-${error.section}`);
    if (section) {
      const field = section.closest('.epi-field');
      field.scrollIntoView({ block: 'center' });
      (field.querySelector('.rich-text-surface:not([hidden])') || section).focus();
    }
    showError(error.message, 'epi-error');
    return false;
  }
}
function saveDocument(sign, afterSave) {
  const form = app.dialog.querySelector('#epi-form'), record = app.record(), current = editing.get(form)?.current || null;
  if (editing.get(form)?.pending) return;
  const input = formInput(form, sign);
  if (!checkDocument(form, sign)) return;
  const message = current?.status === 'Signed' ? 'Amendment saved as a new revision.' : sign ? (input.kind === 'epicrisis' ? 'Discharge summary signed and marked for sending.' : 'Document signed.') : 'Draft saved.';
  const { kind, encounterId, ...change } = input;
  app.saveChange(current ? `discharge-documents/${encodeURIComponent(current.id)}` : 'discharge-documents', current ? { ...change, expectedVersion: current.version } : { patientId: record.patient.id, ...input }, message, { method: current ? 'PUT' : 'POST', errorId: 'epi-error', afterSave, onConflict: editing.get(form)?.review });
}
// Saves the draft, opens the home medication review, then reopens the draft, which shows the list as fixed.
// open(reopen) starts the other task; reopen() shows the saved draft again.
function aside(open) {
  const form = app.dialog.querySelector('#epi-form'), { kind, encounter } = form.dataset, known = new Set(docsOf(app.record()).map(item => item.id));
  saveDocument(false, () => open(() => {
    const doc = docsOf(app.record()).find(item => item.id === form.dataset.id) || docsOf(app.record()).find(item => !known.has(item.id) && item.kind === kind && item.encounterId === encounter);
    showEditor(kind, doc || null);
  }));
}
const fixHomeList = () => aside(app.showHomeReview);
// SIM13 5D4: a condition found only in notes is coded from the summary; the draft is saved and reopens with it listed.
const addDiagnosis = () => aside(reopen => newDiagnosis(null, reopen));

// Closing the case sends the signed summary (and a death notice) to the national systems: local demo messages only.
function showCloseCase() {
  const record = app.record(), encounter = record.encounters.find(item => item.id === app.state.encounterId);
  const summary = docsOf(record).find(doc => !doc.external && doc.kind === 'epicrisis' && doc.encounterId === encounter.id && doc.status === 'Signed');
  const sends = [...(summary ? ['Discharge summary → Health information system'] : []), ...(encounter.dischargeDestination === 'Deceased' ? ['Death notice → Cause of death register'] : [])];
  const missing = encounter.type === 'Inpatient' && !summary;
  app.openDialog('Close case', `<form id="case-form" class="stack">${app.patientIdentity()}<p class="small muted">${h(recordText(encounter.label))} · ${app.date(encounter.start, { year: 'numeric' })} – ${app.date(encounter.end, { year: 'numeric' })}</p>${missing ? `<p class="dialog-error">${h(t('Sign the discharge summary before closing the case.'))}</p>` : `<div class="reversal-preview"><div class="eyebrow">${h(t('Sent when the case is closed (demo, no real transfer)'))}</div><ul>${sends.map(item => `<li>${h(item.split(' → ').map(part => t(part)).join(' → '))}</li>`).join('') || `<li>${h(t('Nothing to send for this case.'))}</li>`}</ul></div>`}${errorBox('case-error')}</form>`,
    `${cancel()}${missing ? '' : `<button type="submit" form="case-form" class="primary-button">${h(t('Close case'))}</button>`}`, 'Discharge');
}

// Incapacity for work certificate: opened from the chart; the demo Health Insurance Fund check warns about overlaps.
function showCertificateForm() {
  const record = app.record(), encounterId = app.state.encounterId, diagnoses = encounterDiagnoses(record, encounterId);
  // A child is not on sick leave: the certificate is care leave for the parent.
  const type = record.patient.age < 18 ? 'Care leave' : certificateTypes[0];
  const options = diagnoses.map(item => `<option value="${h(item.code)}">${h(item.code)} · ${h(icd10Name(item.code, getLanguage()))}</option>`).join('');
  app.openDialog('Incapacity for work certificate', `<form id="tvl-form" class="stack" data-encounter="${h(encounterId)}">${app.patientIdentity()}${diagnoses.length ? `<div class="field-grid"><label class="field">${h(t('Certificate type'))}<span class="select-wrap"><select id="tvl-type" aria-label="${h(t('Certificate type'))}">${certificateTypes.map(item => `<option value="${h(item)}" ${item === type ? 'selected' : ''}>${h(t(item))}</option>`).join('')}</select></span></label><label class="field">${h(t('Start date'))}<input type="date" id="tvl-start" aria-label="${h(t('Start date'))}" max="${tallinnDate(getDemoNow())}" value="${tallinnDate(getDemoNow())}" required/></label></div><div class="field-grid" id="tvl-caregiver" ${type === 'Care leave' ? '' : 'hidden'}><label class="field">${h(t('Caregiver’s name'))}<input id="tvl-caregiver-name" aria-label="${h(t('Caregiver’s name'))}" maxlength="80" autocomplete="off" value="${h(record.patient.contact?.nextOfKin?.name || '')}"/></label><label class="field">${h(t('Caregiver’s personal code'))}<input id="tvl-caregiver-code" aria-label="${h(t('Caregiver’s personal code'))}" inputmode="numeric" maxlength="11" autocomplete="off"/></label></div><label class="field">${h(t('Diagnosis'))}<span class="select-wrap"><select data-searchable id="tvl-diagnosis" aria-label="${h(t('Diagnosis'))}">${options}</select></span></label><div id="tvl-overlap"></div>` : `<p class="empty">${h(t('Record a diagnosis for this encounter first.'))}</p>`}${errorBox('tvl-error')}</form>`,
    `${cancel()}${diagnoses.length ? `<button type="submit" form="tvl-form" class="primary-button">${h(t('Open certificate'))}</button>` : ''}`, 'Incapacity for work');
  if (diagnoses.length) checkOverlap();
}
function checkOverlap() {
  const start = inputValue(app.dialog.querySelector('#tvl-start')), box = app.dialog.querySelector('#tvl-overlap');
  const overlaps = start ? certificateOverlaps(app.record(), start) : [];
  box.innerHTML = overlaps.length ? `<div class="reversal-preview"><div class="eyebrow">${h(t('Health Insurance Fund check (demo)'))}</div><p>${h(t('The patient already has a certificate covering these dates:'))}</p><ul>${overlaps.map(item => `<li>${h(t(item.type))} · ${h(item.start)} – ${h(item.end || t('open'))} · ${h(item.external ? t(item.issuedBy) : item.issuedBy)}</li>`).join('')}</ul><label class="check-row"><input type="checkbox" id="tvl-confirm" required/> ${h(t('I have checked the existing certificate and want to open another one.'))}</label></div>` : '';
}
function showCertificate(id) {
  const record = app.record(), item = (record.workCertificates || []).find(entry => entry.id === id);
  if (!item) return;
  const changeable = writer() && !item.external && item.status === 'Active';
  app.openDialog('Incapacity for work certificate', `<form id="tvl-close-form" class="stack" data-id="${h(item.id)}">${app.patientIdentity()}<dl class="source-details"><dt>${h(t('Certificate type'))}</dt><dd>${h(t(item.type))}</dd><dt>${h(t('Status'))}</dt><dd>${h(t(item.status))}</dd><dt>${h(t('Start date'))}</dt><dd>${h(item.start)}</dd><dt>${h(t('End date'))}</dt><dd>${h(item.end || t('open'))}</dd><dt>${h(t('Diagnosis'))}</dt><dd>${h(item.diagnosisCode)} · ${h(icd10Name(item.diagnosisCode, getLanguage()))}</dd>${item.caregiver ? `<dt>${h(t('Caregiver'))}</dt><dd>${h(item.caregiver.name)} · ${h(item.caregiver.personalCode)}</dd>` : ''}<dt>${h(t('Issued by'))}</dt><dd>${h(item.external ? t(item.issuedBy) : item.issuedBy)}</dd><dt>${h(t('Health Insurance Fund'))}</dt><dd>${item.external ? h(t(item.source)) : `<span class="badge teal">${h(t('Sent (demo)'))}</span> ${h(item.messageId)}`}</dd></dl>${changeable ? `<label class="field">${h(t('Last day of incapacity'))}<input type="date" id="tvl-end" aria-label="${h(t('Last day of incapacity'))}" min="${h(item.start)}" max="${tallinnDate(getDemoNow())}" value="${tallinnDate(getDemoNow())}"/></label>` : ''}${errorBox('tvl-error')}</form>`,
    `${item.external ? '' : `<button class="secondary-button" data-history="${h(item.id)}">${h(t('Revision history'))}</button>`}${changeable ? `<button class="secondary-button" data-tvl-cancel="${h(item.id)}">${h(t('Cancel certificate'))}</button><button type="submit" form="tvl-close-form" class="primary-button">${h(t('Close certificate'))}</button>` : ''}`, 'Incapacity for work');
}
function showCancelCertificate(id) {
  const record = app.record(), item = record.workCertificates.find(entry => entry.id === id);
  app.openDialog('Cancel certificate', `<form id="tvl-cancel-form" class="stack" data-id="${h(id)}">${app.patientIdentity()}<p>${h(t('Cancel this certificate?'))}</p><p>${h(t(item.type))} · ${h(item.start)} · ${h(item.diagnosisCode)} · ${h(item.id)}</p>${errorBox('tvl-error')}</form>`, `<button class="secondary-button" data-tvl-open="${h(id)}">${h(t('Keep certificate'))}</button><button type="submit" form="tvl-cancel-form" class="primary-button">${h(t('Cancel certificate'))}</button>`, 'Incapacity for work');
}

// Transport calendar for the next seven days, all patients; the selected patient can be booked from here.
export function transportActions(item) {
  if (!canBookTransport(app.state.currentUser)) return '';
  const move = item.status === 'Booked' ? `<button class="text-button" data-transport-move="${h(item.id)}">${icon('edit')}${h(t('Change transport time'))}</button>` : '';
  const back = item.status !== 'Cancelled' && item.mode !== 'Mortuary vehicle' && item.patientId === app.state.patientId ?
    addButton('Return trip', `data-transport-return="${h(item.id)}"`) : '';
  return move + back + transportNext(item.status).map(status => `<button class="text-button" data-transport-status="${status}|${h(item.id)}">${h(t(status))}</button>`).join('');
}
export function showTransports(returnFrom = null) {
  const records = app.records(), record = app.record(), transports = records.flatMap(item => item.transports || []);
  const name = id => records.find(item => item.patient.id === id)?.patient.name || id;
  const row = item => `<article class="work-task ${item.status === 'Booked' ? '' : 'completed'}"><div><strong>${app.date(item.time, { day: undefined, month: undefined, hour: '2-digit', minute: '2-digit', hour12: false })} · ${h(t(item.mode))}</strong><p>${h(name(item.patientId))} · ${h(item.from)} → ${h(item.to)}</p><p>${[item.oxygen && t('Oxygen required'), item.isolation && t('Isolation required'), item.attendant && t('Attendant required')].filter(Boolean).map(h).join(' \u00b7 ')}</p>${(item.timeline || []).map(event => `<small>${h(t(event.status))} · ${app.stamp(event.at)} · ${h(event.by)}</small>`).join('<br>')}</div><div class="work-task-actions"><span class="badge ${item.status === 'Booked' ? 'amber' : 'neutral'}">${h(t(item.status))}</span><button class="text-button" data-transport-slip="${h(item.id)}">${h(t('Transport document'))}</button>${transportActions(item)}</div></article>`;
  // Only booked days are listed: seven empty day headings read as a broken calendar.
  const calendar = transportCalendar(transports).filter(group => group.items.length).map(group => `<h3 class="eyebrow">${app.date(group.date + 'T12:00:00Z', { weekday: 'long', year: 'numeric' })}</h3><div class="work-task-list">${group.items.map(row).join('')}</div>`).join('') || `<p class="empty small">${h(t('No transport booked for the next 7 days.'))}</p>`;
  // SIM17 7e: after a status change the patient may have left the user's scope (e.g. transport done); show the calendar only.
  if (!record) return app.openDialog('Transport calendar', calendar, '', 'Patient transport');
  const deceased = isDeceased(record), modes = deceased ? ['Mortuary vehicle'] : transportModes.filter(item => item !== 'Mortuary vehicle');
  const place = transportOrigin(record);
  // SIM16 decision 1: the departure goes to the receiving institution of the planned discharge (e.g. the care home),
  // cut to the 120 characters a transport destination allows (the receiving institution allows 160).
  const stay = activeEncounter(record, 'Inpatient'), receiving = stay && (app.state.bedPlans || []).find(item => item.patientId === record.patient.id && item.encounterId === stay.id)?.receiving;
  const form = canBookTransport(app.state.currentUser) && ['clinician', 'support'].includes(app.state.role) ? `<form id="transport-form" class="stack reversal-preview"><div class="eyebrow">${h(t('Book transport for {name}', { name: record.patient.name }))}</div><div class="field-grid"><label class="field">${h(t('Transport type'))}<span class="select-wrap"><select id="transport-mode" aria-label="${h(t('Transport type'))}">${modes.map(item => `<option value="${h(item)}" ${item === returnFrom?.mode ? "selected" : ""}>${h(t(item))}</option>`).join('')}</select></span></label>${app.timeField('transport-time', 'Transport time', new Date(Math.max(Date.parse(getDemoNow()), Date.parse(returnFrom?.time) || 0) + 3600000).toISOString())}<label class="field">${h(t('From (place)'))}<input id="transport-from" aria-label="${h(t('From (place)'))}" maxlength="120" value="${h(returnFrom?.to || place)}" required/></label><label class="field">${h(t('To (place)'))}<input id="transport-to" aria-label="${h(t('To (place)'))}" maxlength="120" value="${deceased ? h(t('Pathology department mortuary')) : h(returnFrom?.from || receiving?.slice(0, 120) || '')}" required/></label></div><label class="field">${h(t('Note (optional)'))}<input id="transport-note" aria-label="${h(t('Note (optional)'))}" maxlength="300"/></label><fieldset><legend>${h(t('Repeat on weekdays (for example to dialysis)'))}</legend><div class="row wrap">${[1, 2, 3, 4, 5, 6, 7].map(day => `<label class="check-row"><input type="checkbox" name="transport-weekday" value="${day}"/>${h(app.date(addDays('2026-11-30', day - 1) + 'T12:00:00Z', { day: undefined, month: undefined, weekday: 'short' }))}</label>`).join('')}</div><label class="field">${h(t('Number of transports'))}<input id="transport-count" type="number" min="1" max="12" value="1" aria-label="${h(t('Number of transports'))}"/></label></fieldset>${['oxygen', 'isolation', 'attendant'].map(key => `<label class="check-row"><input id="transport-${key}" type="checkbox" ${returnFrom?.[key] ? 'checked' : ''}/>${h(t(({ oxygen: 'Oxygen required', isolation: 'Isolation required', attendant: 'Attendant required' })[key]))}</label>`).join('')}${errorBox('transport-error')}</form>` : '';
  app.openDialog('Transport calendar', `${calendar}${form}`, `${form ? `<button type="submit" form="transport-form" class="primary-button">${h(t('Book transport'))}</button>` : ''}`, 'Patient transport');
}
function showTransportSlip(id) {
  const records = app.records(), item = records.flatMap(record => record.transports || []).find(entry => entry.id === id);
  if (!item) return;
  const patient = records.find(record => record.patient.id === item.patientId).patient;
  app.openDialog('Transport document', `<div class="print-only print-header"><strong>${h(t('Taara Regional Hospital'))}</strong><span>${h(t('Demonstration document with fictional data'))}</span></div><dl class="source-details"><dt>${h(t('Patient'))}</dt><dd>${h(patient.name)} · ${h(patient.personalCode)}</dd>${limitsLabel(patient) ? `<dt>${h(t('Treatment limitations'))}</dt><dd><strong>${h(limitsLabel(patient))}</strong></dd>` : ''}<dt>${h(t('Transport type'))}</dt><dd>${h(t(item.mode))}</dd><dt>${h(t('Transport time'))}</dt><dd>${app.stamp(item.time)}</dd><dt>${h(t('From (place)'))}</dt><dd>${h(item.from)}</dd><dt>${h(t('To (place)'))}</dt><dd>${h(item.to)}</dd><dt>${h(t('Status'))}</dt><dd>${h(t(item.status))}</dd><dt>${h(t('Transport requirements'))}</dt><dd>${[item.oxygen && t('Oxygen required'), item.isolation && t('Isolation required'), item.attendant && t('Attendant required')].filter(Boolean).map(h).join(' \u00b7 ') || h(t('None'))}</dd>${item.note ? `<dt>${h(t('Note (optional)'))}</dt><dd>${h(item.note)}</dd>` : ''}<dt>${h(t('Booked by'))}</dt><dd>${h(item.bookedBy)} · ${h(item.id)}</dd></dl>`,
    `<button class="secondary-button" data-transport-calendar>${h(t('Transport calendar'))}</button><button class="secondary-button" data-epi-print>${h(t('Print'))}</button>`, 'Patient transport');
}
function showCancelTransport(item) {
  const patient = app.records().find(record => record.patient.id === item.patientId)?.patient;
  app.openDialog('Cancel transport', `<form id="transport-cancel-form" class="stack" data-id="${h(item.id)}">${app.patientIdentity(patient)}<p>${h(t('Cancel this transport?'))}</p><p>${app.stamp(item.time)} · ${h(t(item.mode))}<br>${h(item.from)} → ${h(item.to)}</p>${errorBox('transport-error')}</form>`, `<button class="secondary-button" data-transport-calendar>${h(t('Keep transport'))}</button><button type="submit" form="transport-cancel-form" class="primary-button">${h(t('Cancel transport'))}</button>`, 'Patient transport');
}

// Tasks: case notifications for doctors and residents, with per-user settings.
export function caseNoticesBlock() {
  const user = app.state.currentUser;
  if (!canWriteSummary(user)) return '';
  const records = app.records(), labels = Object.fromEntries(noticeKinds);
  const notices = caseNotices(records, user, app.careContext());
  return `<section class="panel">${sectionHeader('Case notifications', `<button class="text-button" data-case-settings>${h(t('Notification settings'))}</button>`)}<div class="work-task-list">${notices.map(item => {
    const record = records.find(entry => entry.patient.id === item.patientId);
    return `<article class="work-task"><div><strong>${h(t(labels[item.kind]))}</strong><p><button class="source-link" data-patient="${h(item.patientId)}">${h(record.patient.name)}</button> · ${h(encounterName(record, item.encounterId))} · ${app.stamp(item.time)}</p></div></article>`;
  }).join('') || `<p class="empty">${h(t('No case notifications.'))}</p>`}</div></section>`;
}
export const caseNoticeFields = settings => noticeKinds.map(([kind, label]) => `<label class="check-row"><input type="checkbox" data-notice="${kind}" ${settings[kind] === false ? '' : 'checked'}/>${h(t(label))}</label>`).join('');
function showNoticeSettings() {
  const settings = app.state.currentUser.caseNotifications || {};
  app.openDialog('Notification settings', `<form id="notice-form" class="stack">${caseNoticeFields(settings)}${errorBox('notice-error')}</form>`,
    footer('notice-form', 'Save settings'), 'Case notifications');
}

function submit(form) {
  const value = id => inputValue(app.dialog.querySelector('#' + id)).trim(), record = app.record();
  const patientPath = `patients/${encodeURIComponent(record.patient.id)}`;
  if (form.id === 'case-form') return app.saveChange(`${patientPath}/encounters/${encodeURIComponent(app.state.encounterId)}/close-case`, {}, 'Case closed.', { errorId: 'case-error' });
  if (form.id === 'tvl-form') {
    const input = { patientId: record.patient.id, encounterId: form.dataset.encounter, type: value('tvl-type'), start: value('tvl-start'), diagnosisCode: value('tvl-diagnosis'), ...(value('tvl-type') === 'Care leave' ? { caregiver: { name: value('tvl-caregiver-name'), personalCode: value('tvl-caregiver-code') } } : {}) };
    try { draftCertificate(input, record); } catch (error) { return showError(error.message, 'tvl-error'); }
    return app.saveChange('work-certificates', { ...input, confirmOverlap: Boolean(app.dialog.querySelector('#tvl-confirm')?.checked) }, 'Certificate opened and sent (demo).', { errorId: 'tvl-error' });
  }
  if (form.id === 'tvl-close-form') {
    const item = record.workCertificates.find(entry => entry.id === form.dataset.id);
    try { closeCertificate(item, value('tvl-end')); } catch (error) { return showError(error.message, 'tvl-error'); }
    return app.saveChange(`work-certificates/${encodeURIComponent(item.id)}/close`, { end: value('tvl-end'), expectedVersion: item.version }, 'Certificate closed.', { errorId: 'tvl-error' });
  }
  if (form.id === 'tvl-cancel-form') {
    const item = record.workCertificates.find(entry => entry.id === form.dataset.id);
    return app.saveChange(`work-certificates/${encodeURIComponent(item.id)}/cancel`, { expectedVersion: item.version }, 'Certificate cancelled.', { errorId: 'tvl-error' });
  }
  if (form.id === 'transport-move-form') {
    let time;
    try { time = app.readInputTime('#transport-move-time'); }
    catch (error) { return showError(error.message, 'transport-error'); }
    return app.saveChange(`transports/${encodeURIComponent(form.dataset.id)}/move`, { time, expectedVersion: Number(form.dataset.version) },
      'Transport status updated.', { errorId: 'transport-error' });
  }
  if (form.id === 'transport-cancel-form') {
    const item = app.records().flatMap(record => record.transports || []).find(entry => entry.id === form.dataset.id);
    return app.saveChange(`transports/${encodeURIComponent(item.id)}/status`, { status: 'Cancelled', expectedVersion: item.version }, 'Transport status updated.', { errorId: 'transport-error', afterSave: showTransports });
  }
  if (form.id === 'transport-form') {
    let time;
    try { time = app.readInputTime('#transport-time'); draftTransport({ mode: value('transport-mode'), from: value('transport-from'), to: value('transport-to'), time, note: value('transport-note') || null, ...Object.fromEntries(['oxygen', 'isolation', 'attendant'].map(key => [key, app.dialog.querySelector('#transport-' + key).checked])) }, record); }
    catch (error) { return showError(error.message, 'transport-error'); }
    const weekdays = [...app.dialog.querySelectorAll('[name="transport-weekday"]:checked')].map(box => Number(box.value)), count = Number(value('transport-count')) || 1;
    return app.saveChange('transports', { patientId: record.patient.id, mode: value('transport-mode'), from: value('transport-from'), to: value('transport-to'), time, note: value('transport-note') || null, ...Object.fromEntries(['oxygen', 'isolation', 'attendant'].map(key => [key, app.dialog.querySelector('#transport-' + key).checked])), ...(weekdays.length && count > 1 ? { repeat: { count, weekdays } } : {}) }, 'Transport booked.', { errorId: 'transport-error' });
  }
  if (form.id === 'notice-form') return app.saveChange('case-notifications', Object.fromEntries([...form.querySelectorAll('[data-notice]')].map(box => [box.dataset.notice, box.checked])), 'Notification settings saved.', { method: 'PUT', errorId: 'notice-error' });
}

export function installDischarge(context) {
  app = context;
  // The print stylesheet belongs to this module, so it is added here rather than in index.html.
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./discharge.css', import.meta.url).href }));
  addEventListener('afterprint', () => document.body.classList.remove('printing-document', 'printing-short'));
  const click = event => {
    const target = event.target.closest('[data-epi-goto], [data-epi-generate], [data-epi-select], [data-epi-open], [data-epi-new], [data-epi-tab], [data-epi-move], [data-epi-basis], [data-epi-edit], [data-epi-save], [data-epi-insert], [data-epi-refresh], [data-epi-home-review], [data-epi-dx-new], [data-epi-undo], [data-epi-print], [data-case-close], [data-tvl-new], [data-tvl-open], [data-tvl-cancel], [data-transport-move], [data-transport-return], [data-transport-calendar], [data-transport-slip], [data-transport-status], [data-case-settings]');
    if (!target) return;
    const data = target.dataset, record = app.record();
    if (data.epiOpen) return showDocument(data.epiOpen);
    if (data.epiNew) return showEditor(data.epiNew);
    if (data.epiGenerate) return generateSection(target);
    if (data.epiSelect) return selectLabs(data.epiSelect);
    if (data.epiTab || data.epiGoto) return showTab(data.epiTab || data.epiGoto);
    if (data.epiMove) return moveDiagnosis(target);
    if (data.epiBasis) return showEditor('epicrisis', null, data.epiBasis);
    if (data.epiEdit) { const doc = docsOf(record).find(item => item.id === data.epiEdit); return doc && showEditor(doc.kind, doc); }
    // Signing marks the summary for sending: the first click elsewhere shows the whole document for review, the next one signs.
    const preview = app.dialog.querySelector('[data-epi-panel="summary"]');
    // What would block signing shows now, not after the review; the review then says the next press signs.
    if (data.epiSave === 'sign' && preview?.hidden) {
      if (!checkDocument(app.dialog.querySelector('#epi-form'), true)) return;
      app.dialog.querySelector('#epi-error').hidden = true;
      return showTab('summary');
    }
    // SIM14 5N8: a saved draft stays open on the same part, so the writer sees it saved and carries on.
    if (data.epiSave === 'draft') { const tab = app.dialog.querySelector('[data-epi-tab][aria-pressed="true"]')?.dataset.epiTab; return aside(reopen => { reopen(); if (tab) showTab(tab); }); }
    if (data.epiSave) return saveDocument(data.epiSave === 'sign');
    if (data.epiRefresh) return refreshSection(data.epiRefresh, target);
    if (target.hasAttribute('data-epi-home-review')) return fixHomeList();
    if (target.hasAttribute('data-epi-dx-new')) return addDiagnosis();
    if (data.epiUndo) return undoSection(data.epiUndo, target);
    if (target.hasAttribute('data-epi-insert')) return insertSelected();
    if (target.hasAttribute('data-epi-print')) { document.body.classList.add('printing-document'); document.body.classList.toggle('printing-short', data.epiPrint === 'short'); return print(); }
    if (target.hasAttribute('data-case-close')) return showCloseCase();
    if (target.hasAttribute('data-tvl-new')) return showCertificateForm();
    if (data.tvlOpen) return showCertificate(data.tvlOpen);
    if (data.tvlCancel) return showCancelCertificate(data.tvlCancel);
    if (data.transportMove || data.transportReturn) {
      const item = app.records().flatMap(row => row.transports || []).find(trip => trip.id === (data.transportMove || data.transportReturn));
      if (!item) return;
      if (data.transportReturn) return showTransports(item);
      const patient = app.records().find(row => row.patient.id === item.patientId).patient;
      return app.openDialog('Change transport time', `<form id="transport-move-form" class="stack" data-id="${h(item.id)}" data-version="${item.version}">
        ${app.patientIdentity(patient)}<div>${h(item.from)} → ${h(item.to)}</div>${app.timeField('transport-move-time', 'Transport time', item.time)}${errorBox('transport-error')}</form>`, footer('transport-move-form', 'Save'));
    }
    if (target.hasAttribute('data-transport-calendar')) return showTransports();
    if (data.transportSlip) return showTransportSlip(data.transportSlip);
    if (data.transportStatus) {
      const [status, id] = data.transportStatus.split('|'), item = app.records().flatMap(entry => entry.transports || []).find(entry => entry.id === id);
      if (status === 'Cancelled') return showCancelTransport(item);
      return app.saveChange(`transports/${encodeURIComponent(id)}/status`, { status, expectedVersion: item.version }, 'Transport status updated.', { afterSave: showTransports });
    }
    if (target.hasAttribute('data-case-settings')) return showNoticeSettings();
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('submit', event => { if (['case-form', 'tvl-form', 'tvl-close-form', 'tvl-cancel-form', 'transport-form', 'transport-move-form', 'transport-cancel-form', 'notice-form'].includes(event.target.id)) { event.preventDefault(); submit(event.target); } });
  app.dialog.addEventListener('input', event => {
    if (event.target.matches('[data-epi-search]')) filterLabs(event.target);
  });
  app.dialog.addEventListener('change', event => {
    const box = event.target;
    if (box.matches('[data-epi-jump]') && box.value) {
      const article = box.closest('.epi-document');
      article.querySelector(`[data-epi-part="${box.value}"]`).scrollIntoView({ block: 'start' });
      box.value = '';
    }
    if (box.matches('[data-epi-group]')) for (const child of groupResults(box)) child.checked = box.checked;
    if (box.matches('[data-epi-group], [data-epi-lab]')) syncLabSelection(box.closest('table'));
    if (event.target.id === 'tvl-start') checkOverlap();
    if (event.target.id === 'tvl-type') app.dialog.querySelector('#tvl-caregiver').hidden = event.target.value !== 'Care leave';
    if (event.target.id === 'epi-language') changeLanguage(event.target.value);
    if (event.target.id === 'epi-source') { const form = app.dialog.querySelector('#epi-form'); compiled = sourceItems(app.record(), form.dataset.encounter, form.dataset.kind, event.target.value); renderItems(form.dataset.kind); }
  });
}
