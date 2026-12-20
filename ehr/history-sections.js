import { translate, recordText } from './i18n.js';
import { documentationType } from './documents.js';
import { mayCompileNote } from './note-access.js';
import { plainText } from './rich-text.js';

export const background = ['Past medical history', 'Family history', 'Social history'];
export const previousHeading = 'Medications and allergies';
const forms = new Map();
export const historyForm = kind => ['medical-history', 'nursing-history'].includes(kind) ? sectionForm(kind) : null;
// Every note type with section headings; null for free-form notes.
export function sectionForm(kind) {
  if (forms.has(kind)) return forms.get(kind);
  const headings = documentationType(kind).sections;
  if (!headings) return null;
  const medical = kind === 'medical-history';
  const keys = medical ? [...headings, previousHeading] : headings;
  const labels = new Map(keys.flatMap(key => [key, translate('et', key)].map(label => [label.toLowerCase(), key])));
  // Admission reason and current problems are specific to this stay.
  const reusable = medical ? background : headings.filter(key => !['Reason for admission', 'Nursing problems'].includes(key));
  forms.set(kind, { headings, labels, reusable });
  return forms.get(kind);
}

// Read both older free-text templates and new sectioned entries. Unstructured text
// and repeated headings stay in the original full editor, without conversion.
// With `lead`, text before the first heading is returned under an empty key.
export function readAnamnesis(body, kind = 'medical-history', { lead = false } = {}) {
  const { labels } = sectionForm(kind);
  const values = lead ? { '': '' } : {};
  let heading = lead ? '' : undefined;
  for (const line of String(body || '').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:#{1,4}\s+)?(?:\*\*)?([^:]+):(?:\*\*)?\s*(.*)$/);
    const key = match && labels.get(match[1].trim().replace(/\*\*$/, '').toLowerCase());
    if (key) {
      if (Object.hasOwn(values, key)) return null;
      heading = key;
      values[key] = match[2];
    } else if (heading !== undefined) values[heading] += '\n' + line;
    else if (line.trim()) return null;
  }
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]));
}

export function historyBody(note) {
  return note.version ? note.body : recordText(note.body);
}

export function earlierHistories(record, encounterId, kind = 'medical-history') {
  // A late entry from a previous admission still belongs to that admission.
  const starts = new Map(record.encounters?.map(visit => [visit.id, visit.start]));
  const start = starts.get(encounterId);
  return (record.notes || []).filter(note => note.kind === kind && note.body && !note.addendumTo &&
    (!note.status || note.status === 'Signed') && (!encounterId || (kind === 'nursing-history' && note.encounterId === encounterId) || (note.encounterId !== encounterId &&
      (!start || Date.parse(starts.get(note.encounterId) || note.eventTime || note.time) < Date.parse(start)))))
    .toSorted((a, b) => Date.parse(b.eventTime || b.time) - Date.parse(a.eventTime || a.time))
    .map(note => ({ note, values: readAnamnesis(historyBody(note), kind) })).filter(item => item.values);
}

export const assessmentItems = [
  { id: 'mobility', label: 'Mobility', options: [['independent', 'Independent'], ['aid', 'Walks with an aid'], ['assisted', 'Needs help to move'], ['bed', 'Confined to bed']] },
  { id: 'falls', label: 'Falls in the last 3 months', options: [['no', 'No'], ['yes', 'Yes']] },
  { id: 'pain', label: 'Pain (NRS 0–10)', options: [['none', '0–3'], ['moderate', '4–6'], ['severe', '7–10']] },
  { id: 'skin', label: 'Skin', options: [['intact', 'Intact'], ['risk', 'Intact but fragile or moist'], ['red', 'Redness that does not blanch'], ['wound', 'Wound or pressure injury']] },
  { id: 'nutrition', label: 'Eating and drinking', options: [['normal', 'Normal'], ['reduced', 'Eats less than half of meals'], ['nil', 'Nil by mouth'], ['swallow', 'Difficulty swallowing']] },
  { id: 'continence', label: 'Continence', options: [['continent', 'Continent'], ['urine', 'Urinary incontinence'], ['catheter', 'Urinary catheter'], ['bowel', 'Bowel incontinence']] },
  { id: 'breathing', label: 'Breathing', options: [['normal', 'Normal'], ['breathless', 'Breathless on exertion'], ['oxygen', 'Needs oxygen']] },
  { id: 'orientation', label: 'Orientation', options: [['oriented', 'Oriented'], ['time', 'Disoriented to time (date)'], ['confused', 'Confused at times'], ['disoriented', 'Disoriented']] },
  { id: 'selfCare', label: 'Washing and dressing', options: [['independent', 'Independent'], ['some', 'Needs some help'], ['full', 'Needs full help']] },
  { id: 'sleep', label: 'Sleep', options: [['normal', 'Normal'], ['poor', 'Sleeps poorly']] },
  { id: 'mood', label: 'Mood', options: [['calm', 'Calm'], ['anxious', 'Anxious or worried']] },
  // SIM13 1N7: aids and the home situation; the contact person is the next of kin in the patient's registration.
  { id: 'aids', label: 'Glasses and hearing aids', options: [['none', 'None'], ['glasses', 'Glasses'], ['hearing', 'Hearing aid'], ['both', 'Glasses and hearing aid']] },
  { id: 'home', label: 'Home situation', options: [['family', 'Lives with family'], ['alone', 'Lives alone'], ['help', 'Lives alone with home help'], ['care-home', 'Care home']] },
];

const groups = {
  'Daily living and self-care': ['selfCare'],
  'Mobility and fall risk': ['mobility', 'falls'],
  'Nutrition and swallowing': ['nutrition'],
  'Elimination': ['continence'],
  'Skin and pressure areas': ['skin'],
  'Sleep and rest': ['sleep'],
  'Communication, senses and aids': ['aids', 'orientation'],
  'Psychosocial needs and family': ['home', 'mood'],
  'Nursing problems': ['pain', 'breathing'],
};
export const nursingQuestions = key => (groups[key] || []).map(id => assessmentItems.find(item => item.id === id));

// Keep the choices readable in the signed note. Only exact, leading catalogue
// rows in the corresponding section are answers. Leave all other text intact.
export function nursingSection(key, answers, detail, localize) {
  const rows = nursingQuestions(key).flatMap(item => {
    const option = item.options.find(([id]) => id === answers[item.id]);
    return option ? ['- ' + localize(item.label) + ': ' + localize(option[1])] : [];
  });
  return [...rows, detail].filter(Boolean).join('\n');
}

export function nursingFields(values) {
  const answers = {}, details = { ...values };
  for (const [key, value] of Object.entries(values)) {
    const lines = value.split('\n');
    for (const item of nursingQuestions(key)) {
      const match = item.options.find(([, label]) => ['en', 'et'].some(lang =>
        lines[0] === '- ' + translate(lang, item.label) + ': ' + translate(lang, label)));
      if (!match) continue;
      answers[item.id] = match[0];
      lines.shift();
    }
    details[key] = lines.join('\n').trim();
  }
  return { answers, details };
}

// Old checklist assessments predate the unified history note.
const legacySource = entry => ({ id: entry.id, kind: 'nursing-history', title: 'Nursing assessment', author: entry.by, time: entry.time });
export function legacyHistory(entries, patientId, id) {
  const entry = entries.find(item => item.patientId === patientId && item.id === id && item.kind === 'assessment' && item.status !== 'Entered in error');
  return entry && legacySource(entry);
}

export function carryHistory(record, encounterId, kind, entries = []) {
  const { reusable } = historyForm(kind);
  const sources = earlierHistories(record, encounterId, kind);
  if (kind === 'nursing-history') {
    const start = record.encounters?.find(visit => visit.id === encounterId)?.start;
    for (const entry of entries) {
      if (entry.kind !== 'assessment' || entry.patientId !== record.patient.id || entry.status === 'Entered in error') continue;
      if ((entry.encounterId ?? 'current') !== encounterId && !(Date.parse(entry.time) < Date.parse(start))) continue;
      const values = Object.fromEntries(reusable.map(key => [key, nursingSection(key, entry.answers, '', s => s)]));
      sources.push({ note: legacySource(entry), values });
    }
    sources.sort((a, b) => Date.parse(b.note.eventTime || b.note.time) - Date.parse(a.note.eventTime || a.note.time));
  }
  for (const { note, values } of sources) {
    if (kind === 'medical-history' && !mayCompileNote(note)) continue;
    const { answers, details } = kind === 'nursing-history' ? nursingFields(values) : { answers: {}, details: values };
    // Reassess immediate findings. Never carry the current problem or admission reason.
    for (const id of ['pain', 'breathing', 'orientation', 'mood']) delete answers[id];
    const text = Object.fromEntries(reusable.filter(key => details[key]).map(key => [key, details[key]]));
    if (Object.keys(text).length || Object.keys(answers).length) return { note, answers, text };
  }
}

// Resolve the assessment from the current signed version, so drafts, corrections,
// voiding and note access follow the existing documentation workflow.
export function nursingAssessments(record, entries) {
  const legacy = entries.filter(item => item.kind === 'assessment' && item.status !== 'Entered in error' && (!item.patientId || item.patientId === record.patient?.id));
  const histories = (record.notes || []).flatMap(note => {
    if (note.kind !== 'nursing-history' || note.addendumTo || !mayCompileNote(note) || (note.status && note.status !== 'Signed')) return [];
    const values = readAnamnesis(note.body, note.kind);
    const source = { time: note.eventTime || note.time, by: note.author, noteId: note.id };
    // A signed free-text history still counts as the assessment; show its text without inferred answers.
    if (!values) return [{ ...source, answers: {}, details: {}, note: plainText(historyBody(note)) }];
    return [{ ...source, ...nursingFields(values) }];
  });
  return [...legacy, ...histories].toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).reverse();
}
