// Clinical evidence from the reader's scoped workspace. Never send the workspace itself.
import { createHash } from 'node:crypto';
import { stayEncounterIds } from '../ehr/adt.js';
import { encounterDiagnoses } from '../ehr/diagnoses.js';
import { news2Alert } from '../ehr/deterioration.js';
import { documentationType } from '../ehr/documents.js';
import { icd10Name } from '../ehr/icd10.js';
import { organisms } from '../ehr/infection-oncology.js';
import { releasedStatuses } from '../ehr/lab-results.js';
import { tests } from '../ehr/model.js';
import { noteReadable } from '../ehr/note-access.js';
import { limitsLabel } from '../ehr/patient-case.js';
import { plainText } from '../ehr/rich-text.js';

const byTime = (a, b) => Date.parse(a.time) - Date.parse(b.time);
const usable = row => !['Voided', 'Entered in error', 'Cancelled', 'Removed', 'Deleted'].includes(row.status);
const released = row => releasedStatuses.includes(row.status);

// Keep dates and every value, including subsequent normal results. An analyser-specific
// reference interval takes precedence over the catalogue's demo range.
function laboratory(sources, observations, results, snapshot) {
  const resultById = new Map(results.map(row => [row.id, row]));
  const samples = observations.filter(row => !row.status || released(row)).toSorted(byTime);
  for (const [id, rows] of Map.groupBy(samples, row => row.testId)) {
    const test = tests[id];
    const unit = test?.unit || rows[0].unit || '';
    const trend = rows.map(row => {
      const ref = resultById.get(row.resultId)?.references?.[id];
      const [low, high] = ref ? [ref.low, ref.high] : test?.reference || [];
      const sign = row.censored || '';
      const flag = sign ? '' : row.value < low ? ' low' : row.value > high ? ' high' : ' in range';
      const range = low == null || high == null ? '' : ` [${low}–${high}]${flag}`;
      // An amendment marks the entire panel, even when only one reading changed.
      track(snapshot, 'labs', row.id, [id, row.time, sign, row.value, unit, range]);
      // The value as entered (6.0 stays 6.0), so the summary quotes it with the laboratory's precision.
      return { id: row.id, time: row.time, ...(sign && { sign }), value: row.decimals ? row.value.toFixed(row.decimals) : row.value, range, amended: row.status === 'Amended' };
    });
    sources.push({ label: test?.label || id, unit: test?.unit || rows[0].unit || '', trend });
  }
}

// Drop attribution, internal links, and identifying fields from nested clinical values.
function clinicalValue(key, value) {
  if (/^(id|by|author|patient|patientName|personalCode|contact|address|phone|email|signature|signedBy|recordedBy|enteredBy|reviewedBy|attachment|attachments|history|amendments)$|Ids?$/.test(key)) return;
  if (value == null || value === '') return;
  return typeof value === 'string' ? plainText(value) : value;
}

// Compare the clinical values actually available to the writer. A backdated entry
// or correction counts even when the collection time precedes the draft.
const changeGroups = {
  Nursing: 'entries', Consultation: 'entries', 'Signed document': 'entries',
  'Laboratory report': 'labs', Microbiology: 'labs', Radiology: 'imaging',
  Diagnosis: 'diagnoses', 'Medication order': 'medicines', 'Home medication history': 'medicines',
  'Adverse reaction': 'medicines', 'Procedure result': 'procedures',
  Score: 'status',
  'Emergency visit': 'status', 'Infection or oncology': 'status', 'Cancer staging': 'status',
};
function track(snapshot, group, id, fields) {
  if (!snapshot || !group) return;
  const hash = createHash('sha256').update(JSON.stringify([id, fields])).digest('base64url').slice(0, 16);
  (snapshot[group] ??= []).push(hash);
}
export function summaryChanges(before, current) {
  const counts = {};
  for (const [group, hashes] of Object.entries(current)) {
    const known = new Set(before[group]);
    for (const hash of hashes) if (!known.has(hash)) counts[group] = (counts[group] || 0) + 1;
  }
  return counts;
}

export function summaryEvidence(record, workspace, user, scope, snapshot) {
  const { patient } = record;
  const ids = scope === null ? null : new Set(stayEncounterIds(record, scope));
  const encounters = record.encounters.filter(item => !ids || ids.has(item.id));
  const sources = [];
  const add = (label, row, fields, link = {}, group = changeGroups[label]) => {
    const values = Object.fromEntries(fields.split(' ').map(key => [key, row[key]]));
    const text = JSON.stringify(values, clinicalValue);
    if (text === '{}') return;
    sources.push({ label, fields: JSON.parse(text), ...link });
    track(snapshot, group, row.id, text);
  };
  add('Background', patient, 'age sex conditions allergies allergyDetails bloodType weightKg');
  if (limitsLabel(patient)) sources.push({ label: 'Treatment limitations', fields: { decision: limitsLabel(patient) } });
  track(snapshot, 'status', patient.id, [limitsLabel(patient), patient.careProfile, patient.allergies, patient.conditions]);
  const belongs = item => (!item.patientId || item.patientId === patient.id) && usable(item);
  const inScope = item => belongs(item) && (!ids || ids.has(item.encounterId));
  const own = rows => (rows || []).filter(item => item.patientId === patient.id && inScope(item));
  const rows = key => (record[key] || []).filter(inScope);
  // Older bedside measurements and medication administrations have only a timestamp.
  const timed = key => (record[key] || []).filter(item => {
    if (!ids || item.encounterId) return inScope(item);
    const at = Date.parse(item.time || item.plannedAt || item.at);
    return belongs(item) && encounters.some(encounter => at >= Date.parse(encounter.start) &&
      (encounter.status === 'Active' || !encounter.end || at <= Date.parse(encounter.end)));
  });
  for (const item of encounters) {
    if (item.deferred) continue;
    track(snapshot, 'status', item.id, [item.type, item.status, item.reason, item.status === 'Active' ? null : item.end]);
    add('Encounter', { ...item, end: item.status === 'Active' ? undefined : item.end }, 'label type status start end reason followUp');
    for (const dx of encounterDiagnoses(record, item.id)) {
      const name = dx.name || icd10Name(dx.code, 'en', workspace.admin?.config?.diagnosisCodes, dx.time?.slice(0, 10));
      add('Diagnosis', { ...dx, name: name === dx.code ? icd10Name(dx.code) : name, encounter: item.label }, 'encounter code name kind certainty status onset time');
    }
  }
  if (!ids) for (const item of rows('legacyCases')) add('Historical encounter', item, 'type label start end diagnoses summary');
  const results = own(workspace.labResults).filter(released);
  laboratory(sources, rows('observations'), results, snapshot);
  for (const row of new Map([...own(workspace.infectionOncology?.cultures).filter(released), ...results].map(row => [row.id, row])).values()) {
    if (row.micro) {
      const isolates = row.micro.organisms?.map(item => ({ ...item, organism: organisms.find(o => o.id === item.organismId)?.label || item.organismId }));
      add('Microbiology', { ...row, micro: { ...row.micro, organisms: isolates } }, 'time label status micro');
    }
    if (row.report || row.qualitative || row.groupScreen || row.notDone?.length) add('Laboratory report', row, 'time label status report stains snomedCodes qualitative groupScreen notDone');
  }
  for (const item of rows('imaging').filter(item => ['Final', 'Amended', 'Released', 'Signed'].includes(item.status)).sort(byTime)) {
    const event = rows('events').find(row => row.reportId === item.id);
    add('Radiology', item, 'time title modality status indication technique findings impression measurements critical', { eventId: event?.id });
  }
  for (const event of rows('events').sort(byTime)) {
    if (event.type === 'encounter' || event.type === 'procedure' || event.type === 'transfer') {
      // Service orders and consultations have their own results below.
      const procedure = event.type === 'procedure' && event.status === 'Done' && !event.serviceOrderId && !event.consiliumId;
      const transfer = event.type === 'transfer' || (event.label === 'Transferred' && (!event.wardFrom || event.wardFrom !== event.wardTo));
      add('Clinical event', event, 'time label status indication' + (event.status === 'Done' ? ' result detail' : ''), {},
        transfer ? 'transfers' : procedure ? 'procedures' : null);
    } else if (['laboratory', 'imaging'].includes(event.type) && event.status !== 'Done') add('Investigation order', event, 'time label status');
  }
  for (const row of own(workspace.serviceOrders).filter(row => row.status === 'Done')) add('Procedure result', row, 'doneAt label findings ecg echo result');
  for (const row of own(workspace.consilia).filter(row => row.status === 'Completed')) add('Consultation', row, 'at question decision conclusion');
  for (const row of own(workspace.referrals)) add('Referral', row, 'time createdAt specialty question reason status answeredAt externalAnswer');
  for (const row of own(workspace.nursing?.entries)) {
    add('Nursing', { ...row, device: row.typeId, diagnosis: row.diagnosisId, intervention: row.interventionId },
      'kind status time startedAt insertedAt removedAt device site size checks removalReason diagnosis goal interventions outcomes evaluations intervention answers direction route volume values note diet from fluidLimitMl topic teachBack response actions');
  }
  for (const row of own(workspace.infectionOncology?.rows)) {
    const label = { staging: 'Diagnosis and TNM staging', performance: 'Performance status', board: 'Tumour board referral' }[row.type] || 'Infection or oncology';
    add(label, { ...row, agent: row.agentId }, 'type kind status date time at from to agent isolation note code basis t n m stage edition scale score question meeting summary decision');
  }
  // Keep routine readings in the evidence. Only flag observations that meet
  // the chart's existing deterioration criteria as a change in patient status.
  for (const row of timed('vitals').sort(byTime)) {
    const alert = snapshot && news2Alert(row.values, workspace.settings, patient, row.time);
    add('Observations', row, 'time values note', {}, alert ? 'status' : null);
  }
  for (const row of rows('scores')) add('Score', row, 'time at label score total values interpretation correction');
  for (const row of rows('emergency')) add('Emergency visit', row, 'arrivedAt arrivalMode complaint triage assessment diagnosis disposition treatment');
  for (const row of rows('specialties')) if (row.kind !== 'studyEnrolment') add('Specialty', row, 'createdAt kind status values entries');
  for (const row of rows('careTransitions')) add('Care transition', row, 'kind status time dueAt reason plan outcome', {},
    row.kind === 'Level change' ? 'status' : row.kind === 'Transfer' && row.status !== 'Completed' ? 'transfers' : null);
  for (const row of rows('dischargeDocuments').filter(row => row.status === 'Signed')) add('Signed document', row, 'kind signedAt diagnoses labs imaging medications sections');
  for (const row of record.homeMedications || []) if (belongs(row) && (!ids || ids.has(patient.encounterId))) add('Home medication history', row, 'recordedAt name dose route frequency indication status');
  const medicines = new Map();
  for (const med of record.medications || []) {
    if (!belongs(med)) continue;
    const overlaps = item => (!med.end || Date.parse(med.end) >= Date.parse(item.start)) &&
      (item.status === 'Active' || !item.end || Date.parse(med.start) <= Date.parse(item.end));
    if (ids && !(med.encounterId ? ids.has(med.encounterId) : encounters.some(overlaps))) continue;
    medicines.set(med.id, med.name);
    add('Medication order', med, 'name dose route frequency indication start end status stopReason holds infusion');
  }
  for (const row of [...timed('doseRecords'), ...timed('infusionEvents')].sort(byTime)) {
    if (medicines.has(row.medicationId)) add('Medication administration', { ...row, drug: medicines.get(row.medicationId) }, 'time runUntil drug action dose rate volume reason');
  }
  for (const row of timed('pharmacyInterventions')) add('Pharmacy intervention', row, 'at kind message status response');
  for (const row of rows('adverseReactions')) add('Adverse reaction', row, 'recordedAt onset medicine reaction severity action outcome status');
  for (const row of rows('bloodOrders')) add('Blood product order', { ...row, product: row.productId }, 'orderedAt product units indication status');
  for (const note of rows('notes').filter(note => note.body && noteReadable(note, user)).sort(byTime)) {
    track(snapshot, 'entries', note.id, [note.title, note.eventTime || note.time, note.status, plainText(note.body)]);
    sources.push({ label: note.title || documentationType(note.kind).title, noteId: note.id,
      fields: { time: note.eventTime || note.time, status: note.status || 'Recorded', body: plainText(note.body) } });
  }
  return sources;
}

// Only opaque numbers cross the provider boundary. Links and excerpts are resolved locally.
export function numberedEvidence(sources) {
  return sources.map(({ label, fields, unit, trend }, index) => {
    const text = trend ? `(${unit}), oldest to latest: ${trend.map(row => `${row.time} ${row.sign || ''}${row.value}${row.range}${row.amended ? ' amended' : ''}`).join(' → ')}` : JSON.stringify(fields);
    return `[${index + 1}] ${label}: ${text}`;
  }).join('\n');
}

export const summarySchema = {
  type: 'object', additionalProperties: false, required: ['statements'],
  properties: { statements: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['text', 'sources', 'newParagraph'],
    properties: { text: { type: 'string' }, sources: { type: 'array', items: { type: 'integer' } }, newParagraph: { type: 'boolean' } },
  } } },
};

export function citedSummary(result, sourceCount, fail) {
  const invalid = () => fail(502, 'The summary could not be linked to the chart. Generate it again.');
  if (!Array.isArray(result?.statements) || !result.statements.length) invalid();
  const statements = result.statements.map(item => {
    if (typeof item?.text !== 'string' || !item.text.trim() || !Array.isArray(item.sources) || !item.sources.length ||
      item.sources.some(n => !Number.isInteger(n) || n < 1 || n > sourceCount)) invalid();
    return { text: item.text.trim(), sources: [...new Set(item.sources)], newParagraph: item.newParagraph === true };
  });
  const text = statements.map((item, index) => (index === 0 ? '' : item.newParagraph ? '\n\n' : ' ') + item.text).join('');
  return { text, statements };
}
