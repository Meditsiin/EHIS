// r3 FHIR R4 read facade and CDA export. Resources are mapped live from the workspace, so every committed change is
// reflected at once (the "mirror" of the hospital FHIR repository in this demo). Read-only; JSON only.
import { medicationFrequency } from '../ehr/medication-frequency.js';
import { createHash } from 'node:crypto';
import { qualitativeObservations, resultReference } from '../ehr/lab-results.js';
import { tests } from '../ehr/model.js';
import { icd10Name, rhkVersion } from '../ehr/icd10.js';
import { resultLoinc } from '../ehr/lab-mappings.js';
import { labQuantity } from '../ehr/lab-codes.js';
import { documentSections, documentTitles, medicationTitles, diagnosisLine, labLine, imagingLine, labAnalyses, medicationLine, procedureLine, procedureTitle } from '../ehr/discharge.js';
import { defaultDeviceInterfaces } from '../ehr/interop.js';
import { plainText } from '../ehr/rich-text.js';
import { hospitals } from '../ehr/wards.js';

export const fhirTypes = ['Patient', 'Encounter', 'Condition', 'Observation', 'MedicationRequest', 'DiagnosticReport', 'DocumentReference'];
const personalCodeSystem = 'urn:oid:1.3.6.1.4.1.28284.6.2.2.1';
const demoTag = { system: 'urn:demo:ehis', code: 'demo', display: 'Demo data (fictional)' };
// FHIR ids allow [A-Za-z0-9.-]{1,64}; longer composite ids are hashed.
const fid = (...parts) => { const value = parts.join('.').replace(/[^A-Za-z0-9.-]/g, '-'); return value.length <= 64 ? value : createHash('sha1').update(value).digest('hex'); };
const ref = (type, id) => ({ reference: `${type}/${id}` });
const iso = value => value ? new Date(value).toISOString() : undefined;
const loinc = Object.fromEntries(defaultDeviceInterfaces[0].mappings.filter(item => item.unit !== '°F').map(item => [item.field, item.code]));
const vitalUnits = { heartRate: '/min', systolic: 'mm[Hg]', diastolic: 'mm[Hg]', respiratoryRate: '/min', spo2: '%', temperature: 'Cel' };
const encounterStatus = { Active: 'in-progress', Completed: 'finished', Finished: 'finished', Planned: 'planned', Scheduled: 'planned', Cancelled: 'cancelled' };
const encounterClass = { Inpatient: ['IMP', 'inpatient encounter'], Outpatient: ['AMB', 'ambulatory'], Emergency: ['EMER', 'emergency'] };
// SNOMED CT laterality qualifiers for a diagnosis side.
const lateralityCodes = { Left: { code: '7771000', display: 'Left' }, Right: { code: '24028007', display: 'Right' }, Bilateral: { code: '51440002', display: 'Right and left' } };
const medicationStatus = { Active: 'active', Scheduled: 'active', Paused: 'on-hold', Stopped: 'stopped', Completed: 'completed', Replaced: 'cancelled', 'Entered in error': 'entered-in-error' };

export function operationOutcome(severity, code, text) {
  return { resourceType: 'OperationOutcome', issue: [{ severity, code, diagnostics: text }] };
}

function patientResource(patient) {
  const [given, ...family] = patient.name.split(' ');
  const contact = patient.contact || {};
  return {
    resourceType: 'Patient', id: fid(patient.id), meta: { tag: [demoTag] },
    identifier: [{ system: personalCodeSystem, value: patient.personalCode }, { system: 'urn:demo:ehis:patient', value: patient.id }],
    name: [{ text: patient.name, family: family.join(' ') || undefined, given: [given] }],
    gender: { Female: 'female', Male: 'male' }[patient.sex] || 'unknown', birthDate: patient.dob,
    telecom: [contact.phone && { system: 'phone', value: contact.phone }, contact.email && { system: 'email', value: contact.email }].filter(Boolean),
    address: contact.address ? [{ text: contact.address }] : [],
    contact: contact.nextOfKin ? [{ relationship: [{ text: contact.nextOfKin.relation }], name: { text: contact.nextOfKin.name }, telecom: [{ system: 'phone', value: contact.nextOfKin.phone }] }] : [],
  };
}

// Every resource of the supported types for one patient record.
export function patientResources(record, { attachments = [], labResults = [] } = {}) {
  const patient = record.patient, pid = fid(patient.id), subject = ref('Patient', pid);
  const encounterRef = id => id ? ref('Encounter', fid(patient.id, id)) : undefined;
  const resources = [patientResource(patient)];
  for (const item of record.encounters) {
    const provider = hospitals.find(provider => provider.id === (item.providerId || 'central'));
    const [code, display] = encounterClass[item.type] || ['AMB', 'ambulatory'];
    resources.push({ resourceType: 'Encounter', id: fid(patient.id, item.id), status: encounterStatus[item.status] || 'unknown',
      class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code, display }, subject, type: [{ text: item.label }], serviceProvider: { identifier: { system: 'urn:ehis:demo:provider', value: provider?.providerCode || item.providerId }, display: provider?.label || item.providerId },
      period: { start: iso(item.start), end: item.status === 'Active' ? undefined : iso(item.end) },
      reasonCode: item.reason ? [{ text: plainText(item.reason) }] : undefined, location: item.location ? [{ location: { display: item.location } }] : undefined,
      hospitalization: item.dischargeDestination ? { dischargeDisposition: { text: item.dischargeDestination } } : undefined });
  }
  for (const item of record.diagnoses || []) {
    resources.push({ resourceType: 'Condition', id: fid(item.id), subject, encounter: encounterRef(item.encounterId),
      clinicalStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-clinical', code: item.status === 'Resolved' ? 'resolved' : 'active' }] },
      verificationStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-ver-status', code: item.status === 'Entered in error' ? 'entered-in-error' : item.certainty === 'Suspected' ? 'provisional' : 'confirmed' }] },
      category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-category', code: item.onProblemList ? 'problem-list-item' : 'encounter-diagnosis' }] }],
      code: { coding: [{ system: 'http://hl7.org/fhir/sid/icd-10', code: item.code, display: item.name?.en || icd10Name(item.code) },
        ...(rhkVersion(item.code) ? [{ system: 'https://fhir.ee/CodeSystem/rhk10', version: rhkVersion(item.code), code: item.code }] : [])], text: `${item.kind} diagnosis` },
      bodySite: item.side ? [{ coding: [{ system: 'http://snomed.info/sct', ...lateralityCodes[item.side] }], text: item.side }] : undefined,
      onsetDateTime: item.onset || undefined, recordedDate: iso(item.time), recorder: item.author ? { display: item.author } : undefined });
  }
  const observations = [...(record.observations || []), ...qualitativeObservations(labResults, patient.id)];
  for (const item of observations) {
    const test = tests[item.testId];
    if (!test || (!test.qualitative && typeof item.value !== 'number')) continue;
    const [low, high] = resultReference(item.testId, item);
    const loinc = resultLoinc(item.testId, item.material) || (/^\d+-\d$/.test(test.elhr) ? test.elhr : null);
    resources.push({ resourceType: 'Observation', id: fid(patient.id, item.id), status: item.status === 'Amended' ? 'amended' : 'final', subject, encounter: encounterRef(item.encounterId),
      category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'laboratory' }] }],
      code: { coding: [{ system: 'urn:demo:ehis:lab', code: item.testId, display: test.label },
        ...(loinc ? [{ system: 'http://loinc.org', code: loinc }] : [])], text: test.label }, effectiveDateTime: iso(item.time),
      ...(item.material ? { specimen: { display: item.material } } : {}),
      ...(item.external && item.source ? { performer: [{ display: item.source }] } : {}),
      // A censored result ("<1") keeps its sign as the FHIR comparator and flags only on its own side.
      ...(test.qualitative ? { valueString: item.value } : { valueQuantity: { ...labQuantity(item.value, test.unit), ...(item.censored ? { comparator: item.censored } : {}) } }),
      referenceRange: low !== undefined ? [{ low: labQuantity(low, test.unit), high: labQuantity(high, test.unit) }] : undefined,
      interpretation: low !== undefined && ((item.value < low && item.censored !== '>') || (item.value > high && item.censored !== '<')) ? [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation', code: item.value < low ? 'L' : 'H' }] }] : undefined });
  }
  for (const set of record.vitals || []) {
    for (const [field, value] of Object.entries(set.values || {})) {
      if (!loinc[field] || typeof value !== 'number') continue;
      resources.push({ resourceType: 'Observation', id: fid(patient.id, set.id, field), status: set.status === 'Entered in error' ? 'entered-in-error' : 'final', subject,
        category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'vital-signs' }] }],
        code: { coding: [{ system: 'http://loinc.org', code: loinc[field] }], text: field }, effectiveDateTime: iso(set.time),
        valueQuantity: { value, unit: vitalUnits[field], system: 'http://unitsofmeasure.org', code: vitalUnits[field] }, performer: [{ display: set.source || set.by }] });
    }
  }
  for (const item of record.medications || []) {
    resources.push({ resourceType: 'MedicationRequest', id: fid(patient.id, item.id), status: medicationStatus[item.status] || 'unknown', intent: 'order', subject,
      encounter: encounterRef(item.encounterId), medicationCodeableConcept: { text: item.name }, authoredOn: iso(item.start), requester: item.author ? { display: item.author } : undefined,
      dosageInstruction: [{ text: [item.dose, item.route, medicationFrequency(item, 'en')].filter(Boolean).join(' · ') }], reasonCode: item.indication ? [{ text: plainText(item.indication) }] : undefined });
  }
  for (const item of record.imaging || []) {
    resources.push({ resourceType: 'DiagnosticReport', id: fid(patient.id, item.id), status: item.status === 'Amended' ? 'amended' : 'final', subject, encounter: encounterRef(item.encounterId),
      category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v2-0074', code: 'RAD' }] }], code: { text: item.title }, effectiveDateTime: iso(item.time),
      conclusion: item.impression && plainText(item.impression), performer: item.author ? [{ display: item.author }] : undefined });
  }
  // Released laboratory results: one report per result, pointing at its observations.
  const partialReports = new Set(labResults.filter(row => row.patientId === patient.id && row.pending?.length).map(row => row.id));
  for (const [resultId, items] of Map.groupBy(observations.filter(item => item.resultId), item => item.resultId)) {
    resources.push({ resourceType: 'DiagnosticReport', id: fid(patient.id, resultId), status: partialReports.has(resultId) ? 'partial' : items[0].status === 'Amended' ? 'amended' : 'final', subject, encounter: encounterRef(items[0].encounterId),
      category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v2-0074', code: 'LAB' }] }], code: { text: 'Laboratory result' }, effectiveDateTime: iso(items[0].time),
      result: items.map(item => ref('Observation', fid(patient.id, item.id))) });
  }
  const document = (id, status, type, date, author, encounterId, attachment) => ({ resourceType: 'DocumentReference', id, status, subject, type: { text: type }, date: iso(date),
    author: author ? [{ display: author }] : undefined, context: encounterId ? { encounter: [encounterRef(encounterId)] } : undefined, content: [{ attachment }] });
  for (const note of (record.notes || []).filter(note => !['Draft', 'Awaiting signature'].includes(note.status))) resources.push(document(fid(patient.id, 'note', note.id), note.status === 'Voided' ? 'entered-in-error' : 'current', note.title, note.time, note.author, note.encounterId, { contentType: 'text/plain', title: note.title }));
  for (const doc of record.dischargeDocuments || []) {
    if (doc.status !== 'Signed') continue;
    // Only a signed discharge summary written here has a CDA export; other documents are listed by title.
    resources.push(document(fid(patient.id, doc.id), 'current', documentTitles[doc.kind], doc.signedAt, doc.signedBy || doc.author, doc.encounterId,
      doc.external || doc.kind !== 'epicrisis' ? { contentType: 'text/plain', title: doc.external ? doc.provider : documentTitles[doc.kind] } : { contentType: 'application/xml', url: `/api/ehr/discharge-documents/${encodeURIComponent(doc.id)}/cda`, title: 'HL7 CDA R2' }));
  }
  for (const item of attachments.filter(row => row.patientId === patient.id)) {
    resources.push(document(fid(item.id), item.status === 'Entered in error' ? 'entered-in-error' : 'current', item.category, item.createdAt, item.createdBy, item.encounterId,
      { contentType: item.mime, size: item.size, hash: item.sha1, title: item.title, url: `/api/ehr/attachments/${encodeURIComponent(item.id)}/content` }));
  }
  return resources.map(resource => JSON.parse(JSON.stringify(resource)));
}

export function capabilityStatement(time) {
  return {
    resourceType: 'CapabilityStatement', status: 'active', date: time, kind: 'instance', fhirVersion: '4.0.1', format: ['application/fhir+json'],
    software: { name: 'EHIS demo FHIR facade' }, implementation: { description: 'Demo: read-only FHIR R4 view of the local EHR (fictional data, no external repository).', url: '/api/ehr/fhir' },
    rest: [{ mode: 'server', security: { description: 'Requires a signed-in staff session of the demo EHR.' }, resource: fhirTypes.map(type => ({
      type, interaction: [{ code: 'read' }, { code: 'search-type' }],
      searchParam: [{ name: '_id', type: 'token' }, ...(type === 'Patient' ? [{ name: 'identifier', type: 'token' }] : [{ name: 'patient', type: 'reference' }])],
    })) }],
  };
}

// GET /fhir/... → { status, body }. `records` are the workspace records; `attachments` the chart attachment metadata.
export function fhirRead(path, query, { records, attachments, labResults, time, disclose = () => {} }) {
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'metadata' && parts.length === 1) return { status: 200, body: capabilityStatement(time) };
  const [type, id] = parts;
  if (!fhirTypes.includes(type) || parts.length > 2) return { status: 404, body: operationOutcome('error', 'not-supported', `Resource type ${type || '(none)'} is not supported by this demo facade.`) };
  const owner = new WeakMap();
  const all = (patientRecords = records) => patientRecords.flatMap(record => {
    const resources = patientResources(record, { attachments, labResults }).filter(resource => resource.resourceType === type);
    for (const resource of resources) owner.set(resource, record.patient.id);
    return resources;
  });
  if (id) {
    const resource = all().find(item => item.id === id);
    if (resource) disclose(owner.get(resource));
    return resource ? { status: 200, body: resource } : { status: 404, body: operationOutcome('error', 'not-found', `${type}/${id} was not found.`) };
  }
  const unknown = [...query.keys()].find(key => !['patient', 'subject', '_id', 'identifier', '_format'].includes(key));
  if (unknown) return { status: 400, body: operationOutcome('error', 'not-supported', `Search parameter ${unknown} is not supported.`) };
  const patientParam = (query.get('patient') || query.get('subject') || '').replace(/^Patient\//, '');
  let matches;
  if (type === 'Patient') {
    const identifier = (query.get('identifier') || '').split('|').at(-1);
    matches = all().filter(item => (!identifier || item.identifier.some(entry => entry.value === identifier)) && (!patientParam || item.id === patientParam));
  } else {
    if (!patientParam) return { status: 400, body: operationOutcome('error', 'required', 'Search by patient: add ?patient=<Patient id>.') };
    matches = all(records.filter(record => fid(record.patient.id) === patientParam));
  }
  if (query.get('_id')) matches = matches.filter(item => item.id === query.get('_id'));
  for (const patientId of new Set(matches.map(item => owner.get(item)))) disclose(patientId);
  return { status: 200, body: { resourceType: 'Bundle', type: 'searchset', total: matches.length, link: [{ relation: 'self', url: `/api/ehr/fhir/${type}${query.size ? '?' + query : ''}` }], entry: matches.map(resource => ({ fullUrl: `/api/ehr/fhir/${type}/${resource.id}`, resource, search: { mode: 'match' } })) } };
}

const xml = value => String(value ?? '').replace(/[<>&"']/g, character => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[character]);
const cdaTime = value => new Date(value).toISOString().replace(/\D/g, '').slice(0, 14) + '+0000';
// HL7 CDA R2 document of a signed discharge summary: the signed diagnoses (coded ICD-10), laboratory and imaging rows, then the narrative sections.
// `addressee` (optional) names the receiving institution or unit as the CDA informationRecipient.
export function cdaDocument(record, doc, { addressee = null } = {}) {
  const patient = record.patient, encounter = record.encounters.find(item => item.id === doc.encounterId);
  const [given, ...family] = patient.name.split(' ');
  const paragraphs = text => plainText(text).split('\n').filter(Boolean).map(line => `<paragraph>${xml(line)}</paragraph>`).join('') || '<paragraph/>';
  const section = (title, text, entries = '') => `<component><section><title>${xml(title)}</title><text>${text}</text>${entries}</section></component>`;
  const lines = items => items.map(line => `<paragraph>${xml(line)}</paragraph>`).join('') || '<paragraph/>';
  const diagnoses = doc.diagnoses || [];
  const narrative = documentSections[doc.kind].map(([key, title]) => section(title, paragraphs(doc.sections[key])));
  // TEHIK order: final diagnosis, anamnesis, procedures, radiology, laboratory, then the treatment summary onwards.
  // Laboratory: a subsection per discipline; each analysis is an organizer (TEHIK "Analüüs") with its parameters as observations.
  // shortcut: tests carry the demo catalogue's own codes (root 2.25.5), not the national laboratory nomenclature; map them before real exchange.
  const xsi = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
  const quantity = (value, unit) => `value="${xml(value)}"${unit ? ` unit="${xml(unit)}"` : ''}`;
  const parameter = row => `<observation classCode="OBS" moodCode="EVN"><code code="${xml(row.testId || row.label)}" codeSystem="2.25.5" displayName="${xml(row.label)}"/><statusCode code="completed"/><effectiveTime value="${cdaTime(row.time)}"/>${typeof row.value === 'number' ? `<value ${xsi} xsi:type="PQ" ${quantity(row.value, row.unit)}/>` : `<value ${xsi} xsi:type="ST">${xml(row.value)}</value>`}${row.flag ? `<interpretationCode code="${{ Low: 'L', High: 'H', Critical: 'AA' }[row.flag]}" codeSystem="2.16.840.1.113883.5.83"/>` : ''}${row.reference ? `<referenceRange><observationRange><value ${xsi} xsi:type="IVL_PQ"><low ${quantity(row.reference[0], row.unit)}/><high ${quantity(row.reference[1], row.unit)}/></value></observationRange></referenceRange>` : ''}</observation>`;
  const analysis = rows => `<entry><organizer classCode="BATTERY" moodCode="EVN"><code code="${xml(rows[0].panel || rows[0].label)}" codeSystem="2.25.6" displayName="${xml(rows[0].panel || rows[0].label)}"/><statusCode code="completed"/><effectiveTime value="${cdaTime(rows[0].time)}"/>${rows.map(row => `<component>${parameter(row)}</component>`).join('')}</organizer></entry>`;
  const labs = labAnalyses(doc.labs || []).map(([discipline, analyses]) => section(discipline || 'Laboratory results', lines(analyses.flat().map(labLine)), analyses.map(analysis).join(''))).join('');
  const labSection = `<component><section><title>Laboratory results</title><text>${(doc.labs || []).length ? '<paragraph/>' : '<paragraph>None recorded.</paragraph>'}</text>${labs}</section></component>`;
  // Medicines are rows from the medication list; summaries saved before that kept them as text.
  const after = documentSections[doc.kind].findIndex(([key]) => key === 'recommendations') + 1 || narrative.length;
  const medicines = medicationTitles[doc.kind] ? [section(medicationTitles[doc.kind], doc.medications ? lines(doc.medications.map(medicationLine)) : paragraphs(doc.sections?.medications || ''))] : [];
  // Procedures are rows chosen from the stay; summaries saved before that kept them as text.
  const procedures = section(procedureTitle, doc.procedures ? lines(doc.procedures.map(procedureLine)) : paragraphs(doc.sections?.procedures || ''));
  const sections = [section('Diagnoses', lines(diagnoses.map(diagnosisLine)), diagnoses.map(item => `<entry><observation classCode="OBS" moodCode="EVN"><code code="282291009" codeSystem="2.16.840.1.113883.6.96" displayName="Diagnosis"/><value xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="CD" code="${xml(item.code)}" codeSystem="2.16.840.1.113883.6.3" codeSystemName="ICD-10" displayName="${xml(icd10Name(item.code))}"/></observation></entry>`).join('')), narrative[0], procedures, section('Imaging', lines((doc.imaging || []).map(imagingLine))), labSection, ...narrative.slice(1, after), ...medicines, ...narrative.slice(after)].join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Demo: fictional patient, generated locally by the EHIS demo; not a validated national CDA profile. -->
<ClinicalDocument xmlns="urn:hl7-org:v3">
<realmCode code="EE"/>
<typeId root="2.16.840.1.113883.1.3" extension="POCD_HD000040"/>
<id root="2.25.${BigInt('0x' + createHash('sha1').update(doc.id).digest('hex').slice(0, 24))}" extension="${xml(doc.id)}"/>
<code code="18842-5" codeSystem="2.16.840.1.113883.6.1" codeSystemName="LOINC" displayName="Discharge summary"/>
<title>Discharge summary</title>
<effectiveTime value="${cdaTime(doc.signedAt)}"/>
<confidentialityCode code="N" codeSystem="2.16.840.1.113883.5.25"/>
<languageCode code="en-GB"/>
<setId extension="${xml(doc.id)}" root="2.25.1"/><versionNumber value="${doc.version || 1}"/>
<recordTarget><patientRole><id root="1.3.6.1.4.1.28284.6.2.2.1" extension="${xml(patient.personalCode)}"/>${patient.contact?.address ? `<addr>${xml(patient.contact.address)}</addr>` : ''}${patient.contact?.phone ? `<telecom value="tel:${xml(patient.contact.phone)}"/>` : ''}<patient><name><given>${xml(given)}</given><family>${xml(family.join(' '))}</family></name><administrativeGenderCode code="${patient.sex === 'Female' ? 'F' : patient.sex === 'Male' ? 'M' : 'UN'}" codeSystem="2.16.840.1.113883.5.1"/><birthTime value="${(patient.dob || '').replaceAll('-', '')}"/></patient></patientRole></recordTarget>
<author><time value="${cdaTime(doc.signedAt)}"/><assignedAuthor><id root="2.25.2" extension="${xml(doc.authorId || 'external')}"/><assignedPerson><name>${xml(doc.author)}</name></assignedPerson></assignedAuthor></author>
<custodian><assignedCustodian><representedCustodianOrganization><id root="2.25.3" extension="DEMO-HOSPITAL"/><name>Taara Regional Hospital</name></representedCustodianOrganization></assignedCustodian></custodian>
${addressee ? `<informationRecipient><intendedRecipient><receivedOrganization><name>${xml(addressee)}</name></receivedOrganization></intendedRecipient></informationRecipient>
` : ''}<legalAuthenticator><time value="${cdaTime(doc.signedAt)}"/><signatureCode code="S"/><assignedEntity><id root="2.25.2" extension="${xml(doc.authorId || 'external')}"/><assignedPerson><name>${xml(doc.author)}</name></assignedPerson></assignedEntity></legalAuthenticator>
<componentOf><encompassingEncounter><id root="2.25.4" extension="${xml(`${patient.id}.${doc.encounterId}`)}"/><effectiveTime><low value="${encounter ? cdaTime(encounter.start) : ''}"/>${encounter?.end && encounter.status !== 'Active' ? `<high value="${cdaTime(encounter.end)}"/>` : ''}</effectiveTime></encompassingEncounter></componentOf>
<component><structuredBody>${sections}</structuredBody></component>
</ClinicalDocument>
`;
}

// Text of an uncompressed or Flate-compressed PDF content stream: strings shown with Tj / TJ, one line per text block.
// shortcut: no fonts with custom encodings, no OCR of scanned pages; enough for device reports that embed plain text.
// Plain index scans, not regular expressions: a file of many unmatched "<<", "BT" or "(" made those quadratic, and a 2 MB
// upload held the server for minutes. Inflated streams and collected text are capped.
const maxPdfText = 100000, maxInflated = 4 * 1024 * 1024;
const escapes = { n: '\n', r: '', t: '\t', '(': '(', ')': ')', '\\': '\\' };
const wordCharacter = character => /[A-Za-z0-9_]/.test(character || '');
function blockLines(block, lines) {
  let line = '';
  for (let at = 0; at < block.length; at++) {
    if (block[at] === '(') {
      let end = at + 1;
      for (; end < block.length && block[end] !== ')'; end++) {
        if (block[end] === '\\' && end + 1 < block.length) { end++; line += escapes[block[end]] ?? '\\' + block[end]; } else line += block[end];
      }
      at = end;
    } else if (block[at] === 'T' && 'dD*m'.includes(block[at + 1]) && !wordCharacter(block[at - 1]) && !wordCharacter(block[at + 2])) {
      // A text-positioning operator (Td, TD, T*, Tm) starts a new line.
      if (line) lines.push(line);
      line = '';
      at++;
    }
  }
  if (line) lines.push(line);
}
export function pdfText(buffer, inflate) {
  const source = buffer.toString('latin1'), lines = [];
  let total = 0, counted = 0;
  const collected = () => { for (; counted < lines.length; counted++) total += lines[counted].length; return total; };
  for (let at = source.indexOf('stream'); at !== -1 && collected() < maxPdfText; at = source.indexOf('stream', at + 6)) {
    if (source.startsWith('end', at - 3)) continue;
    const start = source[at + 6] === '\r' && source[at + 7] === '\n' ? at + 8 : source[at + 6] === '\n' ? at + 7 : -1;
    if (start < 0) continue;
    const end = source.indexOf('endstream', start);
    if (end < 0) break;
    const dictionary = source.slice(Math.max(source.lastIndexOf('obj', at), at - 4000, 0), at);
    let content = Buffer.from(source.slice(start, end).replace(/\r?\n$/, ''), 'latin1');
    if (dictionary.includes('/FlateDecode')) { try { content = inflate(content, { maxOutputLength: maxInflated }); } catch { at = end; continue; } }
    const text = content.toString('latin1');
    for (let begin = text.indexOf('BT'); begin !== -1 && collected() < maxPdfText; ) {
      const finish = text.indexOf('ET', begin + 2);
      if (finish < 0) break;
      blockLines(text.slice(begin + 2, finish), lines);
      begin = text.indexOf('BT', finish + 2);
    }
    at = end;
  }
  return lines.join('\n').slice(0, maxPdfText);
}
// Values found as "Label: number unit" lines.
export const pdfValues = text => [...text.matchAll(/^\s*([A-Za-z][A-Za-z0-9 ()/.-]{1,40}?)\s*[:=]\s*(-?\d+(?:[.,]\d+)?)\s*([A-Za-z%/°µ0-9.]*)\s*$/gm)].map(match => ({ label: match[1].trim(), value: Number(match[2].replace(',', '.')), unit: match[3] }));
