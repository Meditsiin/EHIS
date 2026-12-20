import { tests, earlyWarningScore, vitalSummary, tallinnDate, getDemoNow, activeEncounter } from './model.js';
import { criticalFlag, resultFlag } from './lab-results.js';
import { localeTag } from './i18n.js';
import { resultNumber } from './views.js';
import { therapyNoteKinds, referralAnswerKinds } from './permissions.js';

export const documentationTypes = [
  { id: 'clinical', label: 'Medical daily note', title: 'Clinical note' },
  { id: 'nursing', label: 'Nursing note', title: 'Nursing note' },
  { id: 'physiotherapy', label: 'Physiotherapy note', title: 'Physiotherapy note', sections: ['Mobility level', 'Walking aid', 'Assistance needed', 'Walking distance', 'Pain on activity', 'Orthostatic symptoms', 'Respiratory assessment', 'Treatment given', 'Precautions', 'Plan'] },
  { id: 'consultation', label: 'Consultation note', title: 'Consultation note' },
  // Advice by phone from a poison information centre or a tertiary centre.
  { id: 'telephone-advice', label: 'Telephone advice', title: 'Telephone advice', sections: ['Service and adviser', 'Question', 'Advice', 'Action taken'] },
  // r4 structured forms: the editor starts with the section headings, so each form is a note like the others.
  { id: 'medical-history', label: 'Medical history', title: 'Medical history', sections: ['Complaints', 'History of present illness', 'Past medical history', 'Family history', 'Social history', 'Objective findings', 'Assessment and plan'] },
  { id: 'nursing-history', label: 'Nursing history', title: 'Nursing history', sections: ['Reason for admission', 'Daily living and self-care', 'Mobility and fall risk', 'Nutrition and swallowing', 'Elimination', 'Skin and pressure areas', 'Sleep and rest', 'Communication, senses and aids', 'Psychosocial needs and family', 'Nursing problems'] },
  { id: 'care-plan', label: 'Nursing care plan', title: 'Nursing care plan', sections: ['Nursing problems', 'Goals', 'Interventions', 'Evaluation'] },
  { id: 'admission', label: 'Admission note', title: 'Admission note', caseType: 'Inpatient', sections: ['Reason for admission', 'Complaints', 'History of present illness', 'Objective findings', 'Working diagnosis', 'Treatment plan', 'Information and consent'] },
  { id: 'outpatient', label: 'Outpatient visit note', title: 'Outpatient visit note', caseType: 'Outpatient', sections: ['Complaints', 'Objective findings', 'Assessment', 'Plan', 'Follow-up'] },
  { id: 'emergency', label: 'Emergency visit note', title: 'Emergency visit note', caseType: 'Emergency', sections: ['Presenting complaint', 'Triage and observations', 'Objective findings', 'Investigations', 'Treatment given', 'Disposition'] },
  // SIM17: trauma primary survey (ABCDE) and eFAST. No caseType, so the emergency visit note stays the case's form.
  { id: 'trauma', label: 'Trauma primary survey', title: 'Trauma primary survey', sections: ['Catastrophic haemorrhage', 'Airway and cervical spine', 'Breathing', 'Circulation', 'Disability (GCS, pupils, glucose)', 'Exposure', 'Adjuncts (FAST, X-ray)', 'Secondary survey', 'Plan'] },
  { id: 'fast', label: 'eFAST scan', title: 'eFAST scan', sections: ['Pericardium', 'Right upper quadrant', 'Left upper quadrant', 'Pelvis', 'Right pleura', 'Left pleura', 'Conclusion'] },
  { id: 'procedure', label: 'Procedure note', title: 'Procedure note', sections: ['Procedure', 'Indication', 'Operator and assistants', 'Consent', 'Anaesthesia', 'Technique and findings', 'Device or implant inserted', 'Complications', 'Aftercare and plan'] },
  { id: 'day-care', label: 'Day care note', title: 'Day care note', sections: ['Planned treatment', 'Arrival and assessment', 'Treatment given', 'Observation after treatment', 'Discharge and instructions'] },
  // Written for the patient in plain words; once signed it is shown in the patient portal (SIM12 0H3).
  { id: 'patient-instructions', label: 'Patient instructions', title: 'Patient instructions', sections: ['Your treatment plan', 'Medicines and side effects', 'When to contact us', 'Next visit'] },
  // SIM14 3F6: the pharmacist's medication review.
  { id: 'medication-review', label: 'Medication review note', title: 'Medication review', sections: ['Medicines reviewed', 'Problems found', 'Recommendations'] },
  // Decision-specific capacity: the four abilities, the conclusion for this decision and what was done in the patient's best interests.
  { id: 'capacity', label: 'Capacity assessment', title: 'Capacity assessment', sections: ['Decision in question', 'Understands the information', 'Retains the information', 'Uses and weighs the information', 'Communicates a decision', 'Conclusion on capacity for this decision', 'Action taken in best interests'] },
  // A psychiatrist's assessment with the mental state examination; care assistants, the records office and billing do not read it (permissions.js).
  { id: 'psychiatry', label: 'Psychiatric note', title: 'Psychiatric note', sections: ['Reason for assessment', 'History and precipitants', 'Psychiatric and substance use history', 'Mental state – appearance and behaviour', 'Mental state – speech, mood and affect', 'Mental state – thought and perception', 'Mental state – cognition and insight', 'Risk', 'Diagnosis and formulation', 'Plan'] },
  // SIM16: allied health notes; each is written only by its own role (therapyNoteKinds).
  { id: 'speech-therapy', label: 'Speech therapy note', title: 'Speech therapy note', sections: ['Oral-motor examination', 'Trial textures and fluids', 'Signs of aspiration', 'Recommended IDDSI food level', 'Recommended IDDSI drink level', 'Positioning and supervision', 'Plan'] },
  { id: 'occupational-therapy', label: 'Occupational therapy note', title: 'Occupational therapy note', sections: ['Function and ADL', 'Cognition and safety', 'Home situation', 'Equipment', 'Plan'] },
  { id: 'dietetics', label: 'Dietetics note', title: 'Dietetics note', sections: ['Nutrition screening', 'Intake', 'Requirements', 'Plan'] },
  { id: 'social-work', label: 'Social work note', title: 'Social work note', sections: ['Living situation', 'Support network and family', 'Dependants and safeguarding', 'Employment and income', 'Functional and care needs', 'Patient and family wishes', 'Placement plan'] },
  { id: 'psychology', label: 'Psychology note', title: 'Psychology note', sections: ['Reason for referral', 'Assessment and tests', 'Formulation', 'Intervention', 'Plan'] },
  { id: 'addiction-counselling', label: 'Addiction counselling note', title: 'Addiction counselling note', sections: ['Substance use history', 'Readiness to change', 'Agreed goals', 'Relapse prevention', 'Plan'] },
];

// The form for a case type, offered when that case starts.
export const caseForm = type => (type && documentationTypes.find(item => item.caseType === type)) || null;
// The editor's starting text for a structured form; `translate` gives the headings in the user's language.
export const documentTemplate = (kind, translate = text => text) => documentationType(kind).sections?.map(section => `${translate(section)}:\n`).join('\n') || '';

// Separate histories share the same access rights, template and document filter.
export const historySettings = {
  emergency: { label: 'Emergency department', title: 'ER history' },
  ward: { label: 'Ward', title: 'Ward history' },
  other: { label: 'Other', title: 'Medical history' },
};
export const historyTitle = (setting, department) => [historySettings[setting]?.title || 'Medical history', department].filter(Boolean).join(' · ');
export const historySettingFor = visit => visit?.type === 'Inpatient' ? 'ward' : visit?.type === 'Emergency' ? 'emergency' : 'other';
// The encounter id separates admissions. Within an admission each change of
// treating service starts a new visit, even on a return to the same service.
export const historyVisitKey = visit => historySettingFor(visit) + ':' + (visit?.departmentVisit ?? 0);

export function historyForVisit(record, visit, key = historyVisitKey(visit), excludeId) {
  if (!visit) return;
  return record.notes?.find(note => note.kind === 'medical-history' && note.encounterId === visit.id &&
    note.id !== excludeId && !note.addendumTo && note.status !== 'Voided' &&
    // Legacy entries predate department tracking. Leo's ER assessment shares
    // the admission id with his first inpatient visit.
    (note.historyVisit ?? (note.historySetting === 'emergency' ? 'emergency:0' : historySettingFor(visit) + ':0')) === key);
}

export function canStartHistory(record, visit) {
  return Boolean(visit && !['Scheduled', 'Cancelled'].includes(visit.status) && !historyForVisit(record, visit));
}

export function documentationType(kind = 'clinical') {
  return documentationTypes.find(type => type.id === kind)
    || { id: kind, label: 'Other documentation', title: 'Note' };
}

// The document types a working role writes (every type stays readable). Nurses write nursing documentation, not doctors' notes.
// The server refuses a new note of another role's type (POST /notes); the admin-configurable document access policy applies on top.
const nursingKinds = ['nursing', 'nursing-history', 'care-plan', 'day-care'];
// SIM16: roles based on physiotherapist write their own discipline's note; `roles` are the person's assigned role ids.
const therapyKinds = (roles = []) => { const kinds = [...new Set(roles.map(id => therapyNoteKinds[id]).filter(Boolean))]; return kinds.length ? kinds : ['physiotherapy']; };
export { referralAnswerKinds };
export const authoredDocumentKinds = (role, roles) => role === 'nurse' ? [...nursingKinds, 'patient-instructions'] : role === 'physiotherapist' ? therapyKinds(roles) : role === 'pharmacist' ? ['medication-review', 'consultation']
  // SIM16: a radiographer (based on radiologist) writes no reports or consultation notes.
  : role === 'radiologist' ? (roles?.includes('radiographer') && !roles.includes('radiologist') ? [] : ['procedure', 'consultation']) : documentationTypes.map(type => type.id).filter(id => id === 'day-care' || ![...nursingKinds, ...Object.values(therapyNoteKinds)].includes(id));
// A note with no text, or only the untouched headings of its form, is empty: neither signed nor kept as a draft.
export const noteIsEmpty = (text, kind, translate = value => value) => { const body = String(text || '').trim(); return !body || body === documentTemplate(kind, translate).trim(); };
// Drops the named "Heading:" blocks (up to the next heading of the form) from a note's plain text, headings in English or translated.
export function withoutSections(text, kind, drop, translate = value => value) {
  const names = section => [section, translate(section)].map(name => `${name}:`.toLocaleLowerCase());
  const all = (documentationType(kind).sections || []).flatMap(names), dropped = drop.flatMap(names);
  let skipping = false;
  return String(text).split('\n').filter(line => {
    const head = line.trim().toLocaleLowerCase();
    const heading = all.find(name => head.startsWith(name));
    if (heading) skipping = dropped.includes(heading);
    return !skipping;
  }).join('\n').trim();
}
// A patient with no entries yet starts with the history (anamnesis) form of the role.
export function defaultDocumentationType(role, firstEntry = false, specialty = '') {
  if (specialty === 'Psychiatry' && ['doctor', 'resident'].includes(role)) return 'psychiatry';
  if (firstEntry && role !== 'physiotherapist') return role === 'nurse' ? 'nursing-history' : 'medical-history';
  return role === 'nurse' ? 'nursing' : role === 'physiotherapist' ? 'physiotherapy' : role === 'pharmacist' ? 'medication-review' : 'clinical';
}

// Note editor inserts: today's latest observation set with its NEWS2, and today's laboratory values with their flags.
const live = item => !['Entered in error', 'Cancelled'].includes(item.status);
const fill = (value, params = {}) => value.replace(/\{(\w+)\}/g, (match, key) => params[key] ?? match);
const clock = time => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit' }).format(new Date(time));
export function todaysVitalsText(record, translate = fill, now = getDemoNow()) {
  const set = (record.vitals || []).filter(item => live(item) && tallinnDate(item.time) === tallinnDate(now) && Date.parse(item.time) <= Date.parse(now)).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  if (!set) return translate('No observations recorded today.');
  const news = earlyWarningScore(set.values, record.patient, set.time);
  return translate('Observations {time}: {values}', { time: clock(set.time), values: vitalSummary(set.values) }) + (news ? translate(news.name === 'NEWS2' ? ' · NEWS2 {score} ({risk})' : ' · Bedside PEWS {score} ({risk})', { score: news.score, risk: translate(news.risk) }) : '');
}
export function todaysResultsText(record, translate = fill, now = getDemoNow()) {
  const rows = (record.observations || []).filter(item => typeof item.value === 'number' && tests[item.testId] && tallinnDate(item.time) === tallinnDate(now) && Date.parse(item.time) <= Date.parse(now)).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  if (!rows.length) return translate('No laboratory results today.');
  return rows.map(item => {
    const test = tests[item.testId], critical = criticalFlag(item.testId, item.value, item);
    const flag = critical ? translate(critical === 'low' ? 'critically low' : 'critically high') : { low: 'L', high: 'H' }[resultFlag(item.testId, item.value, item)] || '';
    return `${clock(item.time)} ${translate(test.shortLabel || test.label)}${item.material !== undefined ? ' · ' + translate(item.material || 'Unknown blood sample type') : ''} ${resultNumber(item.value, item.decimals, value => new Intl.NumberFormat(localeTag(), { useGrouping: false, maximumFractionDigits: 3 }).format(value))} ${test.unit}${flag ? ` (${flag})` : ''}`;
  }).join('\n');
}
// Copy forward: the latest earlier entry of the same type in this chart that can be copied.
export const previousEntry = (record, kind) => (record.notes || []).filter(item => item.kind === kind && !['Voided', 'Draft', 'Awaiting signature'].includes(item.status) && !item.addendumTo && item.body).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1) || null;
// A consult reply goes in the referral's visit only while it is open: an ED consult answered on the ward belongs to the ward stay.
// Without an open visit, a new note defaults to the latest one, so a note after discharge does not land in an earlier ED visit.
export function composerEncounterId(record, referralEncounterId = null, selected = null) {
  const visits = record.encounters || [], open = id => visits.some(item => item.id === id && item.status === 'Active');
  if (referralEncounterId && open(referralEncounterId)) return referralEncounterId;
  if (visits.some(item => item.id === selected)) return selected;
  return (activeEncounter(record, 'Inpatient') || activeEncounter(record) || visits.toSorted((a, b) => Date.parse(b.start) - Date.parse(a.start))[0])?.id ?? 'current';
}
// An active demo stay can carry the snapshot time in its end field.
export const noteEncounterEnd =encounter => encounter.status === 'Active' ? null : encounter.end;
// X12: a note timed before its encounter began, or more than a day after it ended, probably belongs to another encounter.
// Minute precision: a visit opened at 07:45:20 takes a note timed 07:45 (SIM12 0N12).
export function outsideEncounter(encounter, time) {
  if (!encounter) return false;
  const at = Date.parse(time), end = noteEncounterEnd(encounter);
  return at < Math.floor(Date.parse(encounter.start) / 60000) * 60000 || Boolean(end && at > Date.parse(end) + 86400000);
}
