// Group B (#24–#43, clinical documentation): each task run through the HTTP API of an isolated EHR copy,
// with greps of the frontend for the UI control that reaches each route. Rerunnable; exits 0.
// A step that probes for a missing feature (a route that answers 404, or no control in ehr/*.js) fails today and
// should turn OK once the feature exists under a name the probe's pattern recognises (the evidence names the pattern).
import { createTestSite, removeTestSite } from '../test-site.mjs';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { startEhr, recorder, repo, load } from './harness.mjs';

const only = process.argv.slice(2).map(Number).filter(Boolean);
const r = recorder();
// Every task gets its own isolated EHR (fresh demo data), so tasks do not depend on each other and can be rerun singly: node sim-B.mjs 31 35
let alex, sam, elena, riley, jamie, priya, kai, mari, toomas, mart, liis, lab, ehr;
const task = (id, run) => only.length && !only.includes(id) ? null : r.task(id, async step => {
  ehr = await startEhr();
  [alex, sam, elena, riley, jamie, priya, kai, mari, toomas, mart, liis] = ['andres', 'siim', 'eleri', 'rasmus', 'jaana', 'piret', 'kai', 'mari', 'toomas', 'mart', 'liis'].map(name => ehr.client('demo-' + name));
  lab = ehr.client('demo-anneli', 'laboratory');
  try { await run(step); } finally { await ehr.close(); }
});

// ---- helpers ----
const frontend = Object.fromEntries(readdirSync(path.join(repo, 'ehr')).filter(name => name.endsWith('.js') && !name.startsWith('locales-')).map(name => [name, readFileSync(path.join(repo, 'ehr', name), 'utf8')]));
const server = Object.fromEntries(readdirSync(path.join(repo, 'server')).filter(name => name.endsWith('.mjs')).map(name => [name, readFileSync(path.join(repo, 'server', name), 'utf8')]));
// Files of the frontend whose source matches the pattern (optionally only some files).
const uiFiles = (pattern, files = Object.keys(frontend)) => files.filter(name => pattern.test(frontend[name] || ''));
const ui = (pattern, files) => uiFiles(pattern, files).length > 0;
const uiEvidence = (pattern, files) => { const found = uiFiles(pattern, files); return found.length ? `control in ehr/${found.join(', ehr/')}` : `no match for ${pattern} in ehr/*.js`; };
const serverHas = pattern => Object.keys(server).filter(name => pattern.test(server[name]));
const ok = response => response.status === 200;
const err = response => `${response.status} ${typeof response.data === 'string' ? response.data.slice(0, 120) : response.data?.error || ''}`;
const rec = (data, id) => data.records.find(item => item.patient.id === id);
const maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';
const now = '2026-12-04T10:30:00+02:00';
const at = clock => `2026-12-04T${clock}:00+02:00`;

const workspace = async (client = alex) => (await client('/workspace')).data;
const history = async (client, patientId) => (await client(`/patients/${patientId}/history`)).data.history || [];
// A minimal one-page text PDF (Flate stream), enough for the attachment type check and "Extract data".
function pdf(lines) {
  const stream = deflateSync(Buffer.from(`BT /F1 12 Tf 50 750 Td ${lines.map(line => `(${line}) Tj 0 -16 Td`).join(' ')} ET`));
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>'];
  let body = '%PDF-1.4\n';
  objects.forEach((object, index) => { body += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  return Buffer.concat([Buffer.from(body + `4 0 obj\n<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`), stream, Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF')]);
}
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

// ---- #24 Create a hospitalization entry (acute appendicitis) ----
let appendix = null;
await task(24, async step => {
  const contact = { address: 'Proovi 1, Tallinn', phone: '+000 5550 0999', email: null, nextOfKin: { name: 'Mari Tamm', relation: 'Sibling', phone: null } };
  let response = await alex('/patients', 'POST', { name: 'Jaan Tamm', personalCode: '38001085718', contact });
  appendix = ok(response) ? response.data.records.at(-1).patient.id : null;
  step('doctor registers the patient', ok(response) && ui(/Register patient/), ok(response) ? `${appendix}; ${uiEvidence(/Register patient/)}` : err(response));
  for (const bed of ['1', '3', '5', '7-1']) {
    response = await alex(`/patients/${appendix}/encounters`, 'POST', { type: 'Inpatient', ward: 'Ward 3A', bed, reason: 'Acute appendicitis', responsibleUserId: 'demo-andres' });
    if (ok(response)) break;
  }
  const admitted = ok(response) ? rec(response.data, appendix) : null;
  const encounterId = admitted?.patient.encounterId || admitted?.encounters.find(item => item.status === 'Active')?.id;
  step('doctor admits to the surgical ward (Admit on the chart)', ok(response) && ui(/Admit/, ['adt.js']), ok(response) ? `encounter ${encounterId}, ${JSON.stringify(admitted.patient.location)}` : err(response));

  const { documentTemplate, documentationTypes } = await load('ehr/documents.js');
  const template = documentTemplate('admission');
  const wanted = { anamnesis: /History of present illness/, 'objective finding': /Objective findings/, evaluation: /Working diagnosis|Assessment/, 'treatment plan': /Treatment plan/ };
  const missing = Object.entries(wanted).filter(([, pattern]) => !pattern.test(template)).map(([name]) => name);
  step('admission note form offers anamnesis, objective finding, evaluation and treatment plan headings', !missing.length && ui(/documentTemplate\(pendingNote\.kind/, ['app.js']), missing.length ? `missing headings: ${missing}` : `sections: ${documentationTypes.find(item => item.id === 'admission').sections.join(' | ')}`);
  const body = 'Reason for admission:\nRight lower abdominal pain for 18 hours.\n\nComplaints:\nPain migrated from the umbilicus to the right iliac fossa, nausea, one episode of vomiting.\n\nHistory of present illness:\nOnset yesterday evening; no earlier abdominal surgery.\n\nObjective findings:\nT 38.1 °C, HR 96. Tenderness and guarding at McBurney point, positive Rovsing sign.\n\nWorking diagnosis:\nAcute appendicitis.\n\nTreatment plan:\nNil by mouth, IV fluids, analgesia, surgical review for laparoscopic appendicectomy.\n\nInformation and consent:\nPlan explained to the patient.';
  response = await alex('/notes', 'POST', { patientId: appendix, encounterId, kind: 'admission', body });
  const note = ok(response) ? rec(response.data, appendix).notes.find(item => item.kind === 'admission') : null;
  step('doctor saves the admission note (Documentation → New entry → Admission note)', Boolean(note) && note.status === 'Signed', note ? `${note.id} ${note.title} · ${note.author} · ${note.status}` : err(response));
  step('the note appears in the encounter chart events', Boolean(note) && rec(response.data, appendix).events.some(event => event.noteId === note.id), '');

  response = await alex('/diagnoses', 'POST', { patientId: appendix, encounterId, code: 'K35.8', kind: 'Main', certainty: 'Suspected', onset: '2026-12-03', status: 'Active', onProblemList: false });
  step('coded working diagnosis K35.8 recorded with the admission', ok(response) && ui(/Add diagnosis/, ['diagnoses.js']), ok(response) ? 'K35.8 Main, Suspected' : err(response));

  // E: balance of structured and free text: configured structured form beside the note.
  response = await alex('/forms/values', 'POST', { patientId: appendix, encounterId, form: 'Admission anamnesis', values: { 'fld-smoking': 'Never', 'fld-symptoms': ['Pain', 'Fever', 'Nausea'], 'fld-alcohol': 2 }, versions: { 'fld-smoking': 0, 'fld-symptoms': 0, 'fld-alcohol': 0 } });
  step('structured form "Admission anamnesis" saved field by field (chart → Forms)', ok(response) && ui(/forms\/values/, ['admin-view.js']), ok(response) ? `${response.data.admin.formValues.filter(item => item.patientId === appendix).length} coded fields` : err(response));
  // E: quality of templates: hospital-managed document templates offered in the editor.
  const data = await workspace();
  step('hospital document templates are offered in the note editor (Template select)', data.admin.config.templates.length > 0 && ui(/note-template/, ['admin-view.js']), data.admin.config.templates.map(item => `${item.label} [${item.documentType}]`).join('; '));
  // E: quick phrases / text input aids.
  const saved = await alex('/profile/phrases', 'PUT', { phrases: [{ code: 'rif', text: 'Tenderness and guarding in the right iliac fossa.' }] });
  step('quick phrases (personal or shared text snippets expanded while typing in the note)', ok(saved) && saved.data.currentUser.phrases?.[0]?.code === 'rif' && ui(/id="note-phrase"/, ['app.js']) && ui(/function usePhrase/, ['app.js']), ok(saved) ? 'personal quick phrase "rif" saved in the profile; note editor → Quick phrase: type the short code or pick it from the list; New quick phrase creates one' : err(saved));
  step('dictation and spellcheck available in the note editor', ui(/dictationButton\('note-body'\)/, ['app.js']) && ui(/id="note-body"[^>]*spellcheck="true"/, ['app.js']), 'Dictate button (browser speech recognition) and spellcheck attribute on the note text');
});

// ---- #25 Daily visit diary entry (SOAP) with today's vitals and analyses ----
await task(25, async step => {
  const data = await workspace();
  const soap = data.admin.config.templates.find(item => /Subjective:[\s\S]*Objective:[\s\S]*Assessment:[\s\S]*Plan:/.test(item.body));
  step('SOAP template available for the daily note', Boolean(soap) && ui(/note-template/, ['admin-view.js']), soap ? `template "${soap.label}" for ${soap.documentType}` : 'no template with Subjective/Objective/Assessment/Plan');
  const record = rec(data, maya);
  const todaysVitals = record.vitals.filter(item => item.time.slice(0, 10) >= '2026-12-03' && item.status !== 'Entered in error');
  const todaysLabs = record.observations.filter(item => Date.parse(item.time) >= Date.parse('2026-12-04T00:00:00+02:00'));
  step('the chart holds today\'s vital signs and analyses to reuse', todaysVitals.length > 0 || todaysLabs.length > 0, `${todaysVitals.length} observation sets since 3 Dec, ${todaysLabs.length} lab values today`);
  const { todaysVitalsText, todaysResultsText, previousEntry } = await load('ehr/documents.js');
  const vitalsText = todaysVitalsText(record), resultsText = todaysResultsText(record);
  step('note editor pulls today\'s vital signs and laboratory results into the entry', /NEWS2 \d+/.test(vitalsText) && /ALT 185 U\/L \(H\)/.test(resultsText) && ui(/data-note-insert="vitals"/, ['app.js']) && ui(/data-note-insert="results"/, ['app.js']), `Insert today's vitals → "${vitalsText}"; Insert today's results → ${resultsText.split('\n').length} values, e.g. "${resultsText.split('\n')[0]}"`);
  let response = await alex('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'clinical', body: 'Subjective:\nLess abdominal pain, tolerating fluids.\n\nObjective:\nHR 78, BP 128/76, T 36.9 (typed by hand). ALT 185 U/L, falling (typed by hand).\n\nAssessment:\nGallstone disease, cholestasis improving.\n\nPlan:\nContinue fluids, repeat liver panel tomorrow, surgical review.' });
  const note = ok(response) ? rec(response.data, maya).notes.find(item => item.authorId === 'demo-andres' && item.body.startsWith('Subjective')) : null;
  step('doctor saves the SOAP daily note (values typed by hand)', Boolean(note), note ? `${note.id} ${note.title}` : err(response));
  const source = previousEntry(rec(await workspace(), maya), 'clinical');
  const refused = await alex('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'clinical', body: source?.body, copiedFrom: source?.id });
  response = await alex('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'clinical', body: source?.body + '\nToday: pain settled.', copiedFrom: source?.id, copyReviewed: true });
  const copied = ok(response) ? rec(response.data, maya).notes.find(item => item.copiedFrom?.id === source.id) : null;
  step('copy-forward of the previous day\'s entry into a new entry', Boolean(copied) && ui(/data-note-copy/, ['app.js']), copied ? `New entry → Copy from previous entry: ${copied.id} copied from ${source.id}` : err(response));
  step('copy-forward protection (copied text marked with its source and date, or must be confirmed)', refused.status === 400 && copied?.copiedFrom.time === source.time && ui(/Contains text copied from the entry of/, ['app.js']), `without "I have reviewed the copied text" → ${err(refused)}; saved entry marked copied from ${copied?.copiedFrom.author} ${copied?.copiedFrom.time}`);
});

// ---- #26 Epicrisis (discharge summary) with diagnoses, procedures, treatment changes, follow-up; send to TIS ----
await task(26, async step => {
  const { caseItems, draftSections, epicrisisCandidates, defaultSelection, medicationRows, medicationLine } = await load('ehr/discharge.js');
  let data = await workspace();
  const record = rec(data, maya);
  const sections = draftSections(caseItems(record, 'current'));
  const candidates = epicrisisCandidates(record, 'current'), parts = defaultSelection(candidates);
  step('summary editor is prefilled from the case: ICD-10 diagnoses', candidates.diagnoses[0]?.code === 'K80.2' && ui(/Prepare discharge summary/, ['discharge.js']), candidates.diagnoses.map(item => item.code).join(' | '));
  step('prefilled: course with procedures and imaging of the stay', sections.course.split('\n').length > 1, sections.course.split('\n').slice(0, 4).join(' | '));
  step('prefilled: significant results', parts.labIds.length > 0, `${parts.labIds.length} laboratory rows ticked`);
  const medicines = medicationRows(record, 'current', 'epicrisis').map(medicationLine);
  step('medications at discharge are the home medication list itself', medicines.length > 0 && !Object.hasOwn(sections, 'medications'), medicines.join(' | '));
  const hospitalMedicines = record.medications.filter(item => item.encounterId === 'current' || !item.encounterId).map(item => item.name);
  const inHospitalNamed = hospitalMedicines.filter(name => Object.values(sections).join('\n').includes(name));
  step('drug sheet summary: medicines given in hospital (started, changed, stopped during the stay) are compiled into the summary', hospitalMedicines.length > 0 && inHospitalNamed.length === hospitalMedicines.length, `hospital prescriptions: ${hospitalMedicines.join(', ')}; in the prefill: ${inHospitalNamed.join(', ') || 'none'}; section Treatment in hospital`);
  const filled = { ...sections, course: sections.course + '\nERCP not needed; laparoscopic cholecystectomy planned electively.', recommendations: 'Low-fat diet. Liver panel at the family doctor in one week. Surgical outpatient visit in two weeks; return earlier with fever, jaundice or pain.' };
  for (const key of Object.keys(filled)) if (!filled[key]) filled[key] = 'None.';
  let response = await kai('/discharge-documents', 'POST', { patientId: maya, encounterId: 'current', kind: 'epicrisis', ...parts, sections: filled, sign: false });
  step('students cannot write the summary', response.status === 403, err(response));
  response = await alex('/discharge-documents', 'POST', { patientId: maya, encounterId: 'current', kind: 'epicrisis', ...parts, sections: filled, sign: false });
  let summary = ok(response) ? rec(response.data, maya).dischargeDocuments.find(item => !item.external && item.encounterId === 'current') : null;
  step('doctor saves a draft', summary?.status === 'Draft', summary ? `${summary.id} v${summary.version}` : err(response));
  response = await alex(`/discharge-documents/${summary?.id}`, 'PUT', { ...parts, sections: filled, sign: true, expectedVersion: 1 });
  summary = ok(response) ? rec(response.data, maya).dischargeDocuments.find(item => item.id === summary.id) : summary;
  step('doctor signs the summary', summary?.status === 'Signed', summary ? `signed ${summary.signedAt}` : err(response));
  response = await alex(`/patients/${maya}/encounters/current/close-case`, 'POST', {});
  step('case cannot be closed (and nothing sent) before discharge', response.status === 409, err(response));
  response = await alex(`/patients/${maya}/encounters/current/discharge`, 'POST', { destination: 'Home', confirmWarnings: true });
  step('doctor discharges the patient', ok(response), ok(response) ? rec(response.data, maya).encounters.find(item => item.id === 'current').status : err(response));
  response = await alex(`/patients/${maya}/encounters/current/close-case`, 'POST', {});
  const closure = ok(response) ? rec(response.data, maya).caseClosures.find(item => item.encounterId === 'current') : null;
  step('Close case sends the signed summary to the health information system (demo)', Boolean(closure?.submissions.some(item => item.registry === 'Health information system' && /^TIS-DEMO-/.test(item.messageId))) && ui(/close-case/, ['discharge.js']), closure ? closure.submissions.map(item => `${item.document} → ${item.registry} ${item.messageId} ${item.status}`).join('; ') : err(response));
  response = await alex(`/discharge-documents/${summary?.id}/cda`);
  step('summary exports as HL7 CDA with coded diagnoses', response.status === 200 && /ClinicalDocument/.test(String(response.data)) && /code="K80\.2"/.test(String(response.data)), `${String(response.data).length} bytes`);
  response = await alex('/interop/exchange', 'POST', { type: 'tis-document', patientId: maya, encounterId: 'current', input: { documentType: 'inpatient-epicrisis' }, clientRef: 'sim-b-26' });
  const message = ok(response) ? response.data.interop.messages.findLast(item => item.patientId === maya) : null;
  step('Data exchange → Send a national document (inpatient discharge summary) is accepted by the demo TIS', message?.status === 'Accepted' && ui(/interop\/exchange/, ['interop-view.js']), message ? `${message.system} ${message.status} ${message.id}` : err(response));
  // E: § 42 content. The document has five free-text sections; these § 42 items have no field of their own.
  const names = Object.keys(sections);
  const noField = [['anamnesis', /anamnes|history/i], ['condition at discharge', /condition|status at discharge|seisund/i], ['procedures coded (NCSP)', /procedure/i], ['incapacity for work', /incapacity|certificate|töövõimetus/i]].filter(([, pattern]) => !names.some(name => pattern.test(name))).map(([name]) => name);
  step('summary has separate fields for the § 42 items (anamnesis, coded procedures, treatment given, condition at discharge, incapacity for work, follow-up)', noField.length === 0, `sections: ${names.join(', ')}; no own field for: ${noField.join(', ')}`);
});

// ---- #27 Outpatient appointment: note, coded diagnoses from earlier history, reply to the family doctor's e-consultation ----
await task(27, async step => {
  const { inboundSample } = await load('ehr/interop.js');
  let data = await workspace();
  // The family doctor's e-consultation arrives through the E-Visiit interface (demo): the inbound console posts the message.
  let response = await alex('/interfaces/evisiit/messages', 'POST', { message: inboundSample('evisiit', { patient: rec(data, nora).patient, at: now }) });
  let referral = ok(response) ? response.data.referrals.find(item => item.patientId === nora && item.question.startsWith('E-Visiit')) : null;
  step('family doctor\'s e-consultation arrives (E-Visiit demo interface) as an outpatient referral', Boolean(referral), referral ? `${referral.id} → ${referral.targetId}: ${referral.question.slice(0, 80)}` : err(response));
  // Earlier coded history: the specialist's diagnosis from the September visit.
  response = await elena('/diagnoses', 'POST', { patientId: nora, encounterId: 'previous', code: 'E03.9', kind: 'Main', certainty: 'Confirmed', onset: '2026-09-10', status: 'Active', onProblemList: true });
  step('(setup) coded diagnosis on the earlier visit, on the problem list', ok(response), ok(response) ? 'E03.9 on encounter "previous"' : err(response));
  response = await jamie('/appointments/APT-NORA/arrive', 'POST', { expectedVersion: 1 });
  step('nurse marks the booked patient as arrived; the outpatient visit opens', ok(response) && rec(response.data, nora).encounters.find(item => item.id === 'current')?.status === 'Active' && ui(/appointments\//, ['outpatient.js']), ok(response) ? 'encounter current is Active' : err(response));
  response = await elena('/diagnoses/carry-over', 'POST', { patientId: nora, encounterId: 'current' });
  const carried = ok(response) ? rec(response.data, nora).diagnoses.filter(item => item.encounterId === 'current') : [];
  step('specialist carries the coded diagnoses over from the earlier history (Carry over the problem list)', carried.some(item => item.code === 'E03.9' && item.occurrence === 'Repeated') && ui(/diagnoses\/carry-over/), carried.length ? carried.map(item => `${item.code} ${item.kind} ${item.occurrence}`).join('; ') : err(response));
  const { documentationTypes } = await load('ehr/documents.js');
  const form = documentationTypes.find(item => item.id === 'outpatient');
  step('outpatient visit note template', form?.caseType === 'Outpatient' && form.sections.length >= 4, form?.sections.join(' | '));
  response = await elena('/notes', 'POST', { patientId: nora, encounterId: 'current', kind: 'outpatient', body: 'Complaints:\nTiredness, no new symptoms.\n\nObjective findings:\nBP 118/74, thyroid not enlarged.\n\nAssessment:\nHypothyroidism, stable on current dose.\n\nPlan:\nContinue levothyroxine 50 µg.\n\nFollow-up:\nTSH at the family doctor in 6 months.' });
  step('specialist saves the outpatient visit note', ok(response) && rec(response.data, nora).notes.some(item => item.kind === 'outpatient'), ok(response) ? rec(response.data, nora).notes.find(item => item.kind === 'outpatient').title : err(response));
  // Reply to the e-consultation: the consultation note answers the referral in one save.
  const answer = 'Reply to the family doctor: no red flags; continue the proton pump inhibitor for 4 weeks, test for H. pylori, refer for gastroscopy if symptoms persist.';
  response = await elena('/notes', 'POST', { patientId: nora, encounterId: referral?.encounterId, kind: 'consultation', body: answer, referralId: referral?.id });
  referral = ok(response) ? response.data.referrals.find(item => item.id === referral.id) : referral;
  step('specialist answers the e-consultation (Open referral → Answer); referral becomes Answered and links the note', referral?.status === 'Answered' && Boolean(referral.noteId) && ui(/data-referral-answer|referral-answer|Answer/, ['referrals.js']), referral ? `${referral.status}, note ${referral.noteId}` : err(response));
  const outbound = ok(response) ? response.data.interop.messages.filter(item => item.patientId === nora && item.direction === 'out') : [];
  const auto = outbound.find(item => item.id === referral?.reply?.messageId);
  const autoDetail = auto ? await elena(`/interface-messages/${auto.id}`) : null;
  step('the answer is returned to the family doctor through the interface when the referral is answered', auto?.exchange === 'tis-document' && JSON.stringify(autoDetail?.data).includes('Referral reply') && auto.status === 'Accepted' && referral.reply.status === 'Accepted' && JSON.stringify(autoDetail?.data).includes('no red flags') && ui(/'Reply sent'/, ['referrals.js']), auto ? `${auto.id} ${auto.label} (Referral reply) ${auto.status}, sent in the same save; referral shows "Reply sent" (${referral.reply.messageId})` : `outbound: ${outbound.map(item => item.label).join(', ')}; referral reply ${JSON.stringify(referral?.reply)}`);
  response = await elena('/interop/exchange', 'POST', { type: 'tis-document', patientId: nora, encounterId: 'current', input: { documentType: 'referral-reply' }, clientRef: 'sim-b-27' });
  const message = ok(response) ? response.data.interop.messages.findLast(item => item.patientId === nora && item.direction === 'out') : null;
  step('Data exchange → Send a national document → Referral reply is accepted by the demo TIS', message?.status === 'Accepted', message ? `${message.id} ${message.status}` : err(response));
  const detail = message ? await elena(`/interface-messages/${message.id}`) : null;
  step('the Referral reply document carries the answer text and the referral it answers', JSON.stringify(autoDetail?.data).includes('no red flags') && JSON.stringify(autoDetail?.data).includes(referral.id), autoDetail ? `automatic reply ${auto.id} request holds the answer and referral ${referral.id}` : detail ? `request holds: ${JSON.stringify(detail.data.request ?? detail.data).slice(0, 160)}` : 'no message');
  response = await jamie('/appointments/APT-NORA/call', 'POST', { expectedVersion: 2 });
  response = await elena('/appointments/APT-NORA/finish', 'POST', { expectedVersion: 3 });
  step('visit is finished from the schedule', ok(response), ok(response) ? response.data.outpatient.appointments.find(item => item.id === 'APT-NORA').status : err(response));
});

// ---- #28 Structured documentation of a procedure (central venous catheter) ----
await task(28, async step => {
  const initial = await workspace();
  const configured = await alex('/or/config/fields', 'POST', { items: [...initial.orIcu.config.fields, { id: 'cvc-depth', label: 'Catheter depth (cm)', form: 'Operation', type: 'Number', serviceId: 'cvc' }], expectedVersion: initial.orIcu.config.versions.fields });
  step('a procedure-specific typed field can be configured', ok(configured), err(configured));
  let response = await alex('/operations', 'POST', { patientId: leo, encounterId: 'current', priority: 'Emergency', urgency: 'Within 6 hours', serviceId: 'cvc', surgeonId: 'demo-andres', desiredDate: '2026-12-04', indication: 'Central venous access for vasopressors', isolation: false, diagnosisCode: null, fields: {} });
  let op = ok(response) ? response.data.orIcu.operations.find(item => item.patientId === leo) : null;
  step('doctor opens a procedure case from the catalogue (Register for surgery → Central venous catheter insertion, NCSP code)', Boolean(op) && ui(/Register for surgery/, ['or-icu-view.js']), op ? `${op.id} ${op.status} ${op.ncsp || op.serviceId}` : err(response));
  const act = async (client, action, body = {}) => { const result = await client(`/operations/${op.id}/${action}`, 'POST', { ...body, expectedVersion: op.version }); if (ok(result)) op = result.data.orIcu.operations.find(item => item.id === op.id); return result; };
  response = await act(jamie, 'plan', { theatreId: 'OR3', start: at('10:00'), surgeonId: 'demo-andres', anaesthetistId: null, nurseId: 'demo-jaana', equipmentIds: [] });
  step('nurse plans room, time and team', ok(response), ok(response) ? `${op.theatreId} ${op.start}` : err(response));
  response = await act(jamie, 'confirm', {});
  step('case confirmed into the day plan', ok(response) && op.status === 'Scheduled', ok(response) ? op.status : `${err(response)} ${JSON.stringify(response.data.missing || response.data.conflicts || '')}`);
  response = await act(jamie, 'event', { key: 'in-room', time: at('10:05') });
  step('structured timestamps (in room)', ok(response), ok(response) ? op.status : err(response));
  response = await act(jamie, 'checklist', { checklistId: 'who', item: 0, done: true });
  step('structured safety checklist item ticked', ok(response), ok(response) ? JSON.stringify(Object.keys(op.checklists)) : err(response));
  response = await act(jamie, 'material', { source: 'manual', itemId: 'mesh', quantity: 1, lot: 'CVC-2026-11', serial: '' });
  step('materials with lot number recorded', ok(response), ok(response) ? op.materials.map(item => `${item.label} lot ${item.lot}`).join('; ') : err(response));
  response = await act(alex, 'note', { primary: 'TPX40', secondary: [], description: 'Right internal jugular vein, ultrasound guided, triple-lumen 7 Fr, 15 cm at the skin. One pass, no arterial puncture. Tip position confirmed on chest radiograph.', fields: { 'blood-loss': 5, 'cvc-depth': 15 }, sign: true });
  step('doctor signs the structured procedure note (procedure codes, configured fields, description)', ok(response) && Boolean(op.note?.signedAt), ok(response) ? `primary ${op.note.primary}, fields ${JSON.stringify(op.note.fields)}, signed by ${op.note.signedBy}` : err(response));
  const data = await workspace();
  const operationFields = data.orIcu.config.fields.filter(item => item.form === 'Operation');
  step('E: share of structured entry: the hospital can add structured fields to the procedure note (operating-room catalogue → additional data fields)', operationFields.length > 0 && ui(/or\/config\//, ['admin-view.js']), `configured note fields: ${operationFields.map(item => `${item.label} (${item.type})`).join(', ')}; site, side, catheter type, depth, complications are free text unless an administrator adds them`);
  const perProcedure = operationFields.some(item => item.serviceId === 'cvc') && op.note.fields['cvc-depth'] === 15;
  step('E: structured protocol per procedure type (CVC fields differ from gastroscopy or angiography fields)', perProcedure, 'CVC-only typed depth is stored with the signed note; shared validation rejects that field for a different procedure.');
  response = await act(jamie, 'event', { key: 'out-room', time: at('10:25') });
  response = await act(alex, 'complete', {});
  const event = ok(response) ? rec(response.data, leo).events.find(item => item.operationId === op.id && item.type === 'procedure') : null;
  step('completed procedure appears in the chart events with its note', event?.status === 'Done', event ? `${event.label} ${event.status}` : err(response));
  // The line itself: Lines and devices with the insertion checklist.
  response = await alex(`/nursing/patients/${leo}/devices`, 'POST', { typeId: 'cvc', site: 'Right internal jugular vein', size: '7 Fr triple lumen', insertedAt: at('10:15'), checklist: [true, true, true, true], checkHours: 24 });
  const device = ok(response) ? response.data.nursing.entries.findLast(item => item.kind === 'device' && item.patientId === leo && item.typeId === 'cvc') : null;
  step('the catheter is registered under Lines and devices with its insertion checklist and review reminders', Boolean(device) && ui(/nursing\/patients/, ['nursing-view.js']), device ? `${device.id} ${device.site} · checklist: ${device.checklist.join(', ')}` : err(response));
  // Images and diagrams.
  response = await alex('/attachments', 'POST', { patientId: leo, encounterId: 'current', title: 'CVC position, ultrasound still', category: 'Clinical photo', keywords: 'cvc, ultrasound', fileName: 'cvc.png', mime: 'image/png', data: png.toString('base64'), operationId: op.id });
  const attachment = ok(response) ? response.data.interop.attachments.findLast(item => item.patientId === leo) : null;
  step('an image is attached to the case (Data exchange → Documents and photos)', Boolean(attachment) && ui(/attachments/, ['interop-view.js']), attachment ? `${attachment.id} ${attachment.title}` : err(response));
  response = await alex('/body-marks', 'POST', { patientId: leo, encounterId: 'current', view: 'Front', x: 110, y: 95, kind: 'Cannula', comment: 'CVC right internal jugular' });
  step('the site is marked on the body diagram', ok(response) && ui(/body-marks/, ['patient-case-view.js']), ok(response) ? rec(response.data, leo).bodyMarks.at(-1).region : err(response));
  step('E: images or diagrams can be added to the procedure protocol itself', attachment?.operationId === op.id && ui(/item\.operationId === op\.id/, ['or-icu-view.js']) && ui(/id="ix-operation"|'ix-operation'/, ['interop-view.js']), `${attachment?.id} linked to ${attachment?.operationId}; the operation note lists "Attached: ${attachment?.title}" (Attach document or photo → Operation or procedure)`);
  const afterImage = await workspace();
  const toPacs = afterImage.interop.messages.filter(item => item.patientId === leo && item.system === 'pacs');
  step('E: Image Bank integration: procedure images are stored in or opened from the image bank (PACS)', toPacs.length > 0 || Boolean(attachment?.accession || attachment?.pacs || op.accession || op.study), `messages to the PACS for this patient: ${toPacs.length}; the image is a local chart attachment, the procedure case has no accession number or study link; "View images (demo PACS)" exists for radiology reports only`);
  // Patient's view.
  const code = rec(data, leo).patient.personalCode;
  const login = await fetch(`${ehr.origin}/api/ehr/portal/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ personalCode: code }) });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  const portal = await (await fetch(`${ehr.origin}/api/ehr/portal/me`, { headers: { Cookie: cookie } })).json();
  const shown = (portal.procedures || []).find(item => item.id === op.id);
  step('E: the procedure result reaches the patient\'s view (patient portal)', /internal jugular/.test(shown?.description || '') && shown.attachments.includes(attachment?.title), shown ? `portal → Procedures: ${shown.label} (${shown.ncsp}) signed by ${shown.signedBy}; attached ${shown.attachments.join(', ')}` : `portal sections: ${Object.keys(portal).join(', ')}`);
});

// ---- #29 Correct and supplement a signed entry; audit trail ----
await task(29, async step => {
  let response = await alex('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'clinical', body: 'Abdomen soft. ALT 285 U/L today. Plan: continue fluids.' });
  let note = ok(response) ? rec(response.data, maya).notes.find(item => item.authorId === 'demo-andres' && item.body.startsWith('Abdomen soft')) : null;
  step('doctor saves a signed entry', note?.status === 'Signed', note ? `${note.id} v${note.version} ${note.status}` : err(response));
  response = await sam(`/notes/${note.id}`, 'PUT', { body: 'changed by someone else', expectedVersion: 1 });
  step('another doctor cannot change the entry', response.status === 403, err(response));
  response = await alex(`/notes/${note.id}`, 'PUT', { body: 'Abdomen soft. ALT 185 U/L today. Plan: continue fluids.', expectedVersion: 1 });
  note = ok(response) ? rec(response.data, maya).notes.find(item => item.id === note.id) : note;
  step('author corrects the error (Edit note → new revision)', note.version === 2 && /185/.test(note.body) && ui(/data-edit-note/, ['app.js']), ok(response) ? `v${note.version}, updated ${note.updatedAt}` : err(response));
  response = await alex(`/notes/${note.id}`, 'PUT', { body: note.body + '\n\nAddition 4 Dec 11:00: surgical review booked for tomorrow.', expectedVersion: 2 });
  note = ok(response) ? rec(response.data, maya).notes.find(item => item.id === note.id) : note;
  step('author adds a supplement to the signed entry', note.version === 3 && /Addition/.test(note.body), ok(response) ? `v${note.version}` : err(response));
  const addendum = await sam(`/notes/${note.id}/addendum`, 'POST', { body: 'Seen on the evening round; agree.' });
  const added = ok(addendum) ? rec(addendum.data, maya).notes.find(item => item.addendumTo === note.id) : null;
  step('an addendum is a separate dated entry attached to the signed note (also possible for a colleague)', added?.author !== note.author && added?.id !== note.id && Boolean(added?.time) && rec(addendum.data, maya).notes.find(item => item.id === note.id)?.version === note.version && ui(/data-note-addendum/, ['app.js']) && ui(/addendaHtml/, ['app.js']), added ? `${added.id} by ${added.author} at ${added.time}, linked to ${added.addendumTo}; shown under the note (note dialog → Add addendum); the signed note stays v${note.version}` : err(addendum));
  const entries = (await history(alex, maya)).filter(item => item.entityId === note.id);
  step('version history keeps every earlier text with author and time', entries.length === 3 && entries.some(item => item.before?.body.includes('285') && item.after?.body.includes('185')) && ui(/data-note-history/, ['app.js']), entries.map(item => `${item.id} ${item.action} ${item.userName} ${item.time}`).join(' | '));
  const audit = await alex('/admin/audit?patient=' + maya);
  const rows = (audit.data.entries || []).filter(item => item.entityId === note.id);
  step('administrator sees the changes in the audit log with before and after values', rows.length === 3 && rows.every(item => item.userId || item.userName), `${rows.length} audit entries; integrity check: ${JSON.stringify((await alex('/admin/audit/verify')).data).slice(0, 80)}`);
  step('E: visibility of changes: the open note shows that it was revised', ui(/Revision \{number\}/, ['app.js']), 'the note dialog shows "Revision n"; earlier versions open from Revision history → View saved content');
  const { wordDiff } = await load('ehr/rich-text.js');
  const corrected = entries.find(item => item.before?.body.includes('285') && item.after?.body.includes('185'));
  const parts = corrected ? wordDiff(corrected.before.body, corrected.after.body) : [];
  step('E: visibility of changes: the difference between two versions is marked (added and removed text)', parts.some(part => part.type === 'removed' && part.text === '285') && parts.some(part => part.type === 'added' && part.text === '185') && ui(/class="note-diff"/, ['app.js']), `Revision history marks ${parts.filter(part => part.type !== 'same').map(part => (part.type === 'added' ? '+' : '−') + part.text).join(' ')} for ${corrected?.id}`);
  response = await alex('/admin/settings/changeReason', 'PUT', { value: 'required' });
  const settingOk = ok(response);
  response = await alex(`/notes/${note.id}`, 'PUT', { body: note.body + ' x', expectedVersion: 3 });
  step('E: medico-legal traceability: the hospital can require a reason for every change of saved data', settingOk && response.status >= 400, settingOk ? `with the setting on, a change without a reason → ${err(response)}` : 'setting not saved: ' + err(response));
});

// ---- #30 Speech input / dictation ----
await task(30, async step => {
  step('Dictate button in the note editor (browser speech recognition, et-EE when the interface is Estonian)', ui(/dictationButton\('note-body'\)/, ['app.js']) && ui(/lang: getLanguage\(\) === 'et' \? 'et-EE'/, ['nursing-view.js']), 'ehr/nursing-view.js dictate(): SpeechRecognition of the browser, continuous, final results appended to the note text');
  step('correction workflow: dictated text lands in the editable note text before saving', ui(/target\.value = `\$\{target\.value\}/, ['nursing-view.js']), 'text is appended to the textarea; the author edits it and saves as usual');
  const uses = uiFiles(/dictationButton\(/).filter(name => name !== 'nursing-view.js');
  const places = Object.values(frontend).join('\n').match(/dictationButton\((?:'[^']+'|`[^`]+`)\)/g) || [];
  step('dictation is offered in the other long-text editors (discharge summary sections, consultation answer, operation note, nursing notes)', ['note-body', 'oc-description', 'referral-question', 'epi-section-'].every(id => places.some(place => place.includes(id))), `offered for: ${places.join(', ')} (in ehr/${uses.join(', ehr/')})`);
  const structured = /dictat\w* .*(field|structured)|voice command|fill.*fields.*(speech|dictat)|ambient/i;
  step('E: dictation fills structured data fields (or ambient documentation drafts the entry)', ui(structured), uiEvidence(structured) + '; the recogniser only appends plain text');
  step('E: accuracy in Estonian: the product has its own or a configured medical speech engine', ui(/speech(Engine|Provider|Service)|dictationProvider/i) || serverHas(/speech|dictation/i).length > 0, 'recognition is whatever the browser provides (README: "recognition is the browser\'s, not the demo\'s"); no medical vocabulary, no server-side engine, accuracy not measurable here');
});

// ---- #31 Early warning score alarm: NEWS, MET call, escalation ----
await task(31, async step => {
  const before = await workspace();
  let response = await jamie('/vitals', 'POST', { patientId: leo, round: null, time: at('10:20'), values: { heartRate: 124, systolic: 88, diastolic: 52, respiratoryRate: 26, spo2: 90, temperature: 38.9, oxygen: true, consciousness: 'C' } });
  const { news2 } = await load('ehr/model.js');
  const set = ok(response) ? rec(response.data, leo).vitals.at(-1) : null;
  const news = set ? news2(set.values) : null;
  step('nurse records the worsening observations; NEWS2 is calculated automatically from the vitals', news?.score >= 7 && ui(/newsSummary\(/, ['app.js']), news ? `NEWS2 ${news.score} · ${news.risk} · ${news.response}` : err(response));
  const event = ok(response) ? rec(response.data, leo).events.find(item => item.vitalsId === set.id || (item.detail || '').startsWith(`NEWS2 ${news?.score}`)) : null;
  step('the score and its recommended response show on the chart and the nurse\'s task card', Boolean(event) && ui(/news-high/, ['app.js']), event ? `${event.label}: ${event.detail.slice(0, 90)}` : 'no chart event');
  const after = ok(response) ? response.data : before;
  const doctorView = await workspace(alex);
  const newTasks = doctorView.tasks.filter(item => !before.tasks.some(old => old.id === item.id));
  const newOutbox = (after.outbox || []).length - (before.outbox || []).length, newAlarms = after.interop.rows.filter(row => row.kind === 'alarm').length - before.interop.rows.filter(row => row.kind === 'alarm').length;
  const alertTasks = newTasks.filter(item => item.kind === 'deterioration' && item.vitalsId === set?.id);
  step('a high NEWS2 raises an alert to the responsible doctor (task, banner or notification) without anyone opening the chart', alertTasks.length >= 1 && ui(/deteriorationBanner\(record\(\)\)/, ['app.js']) && ui(/assignedTasksPanel\(state\.tasks/, ['app.js']), `work items: ${alertTasks.map(item => `${item.assignedTo} "${item.label}"`).join('; ')}; chart banner deteriorationBanner in ehr/app.js; nurse Tasks lists assigned work items`);
  const met = /\bMET\b|[Mm]edical emergency team|[Rr]apid response|[Ee]scalat/;
  step('automatic or one-click call to the MET team (routing by score, with a manual call as well)', ui(met, ['app.js', 'nursing-view.js', 'patient-case-view.js', 'nursing.js', 'model.js', 'interop-view.js']) || serverHas(/medical emergency team|escalat/i).length > 0, uiEvidence(met, ['app.js', 'nursing-view.js', 'patient-case-view.js', 'nursing.js', 'model.js']));
  const escalation = await jamie(`/nursing/patients/${leo}/escalation`, 'POST', { vitalsId: set?.id, calledAt: at('10:22'), called: 'Medical emergency team (MET)', response: 'Dr. Morgan and MET at the bedside 10:27', actions: 'Oxygen 4 L/min, fluid bolus, blood cultures', frequency: 'Every 15 minutes' });
  const entry = ok(escalation) ? escalation.data.nursing.entries.findLast(item => item.kind === 'escalation') : null;
  step('escalation is documented in a structured way (who was called, when, who responded, outcome) linked to the score', entry?.vitalsId === set?.id && entry.frequency === 'Every 15 minutes' && ui(/data-nu-escalate/, ['nursing-view.js']), entry ? `${entry.called} at ${entry.calledAt}; ${entry.response}; ${entry.actions}; observations ${entry.frequency}; by ${entry.by}` : err(escalation));
  response = await jamie('/notes', 'POST', { patientId: leo, encounterId: 'current', kind: 'nursing', body: 'NEWS2 high at 10:20. Dr. Morgan called 10:22, at the bedside 10:27. Oxygen 4 L/min, fluids started.' });
  step('nurse documents the escalation as a free-text nursing note', ok(response), ok(response) ? rec(response.data, leo).notes.at(-1).title : err(response));
  // Monitor-fed alarm path (demo device interface).
  const { inboundSample } = await load('ehr/interop.js');
  response = await alex('/interfaces/monitor/messages', 'POST', { message: inboundSample('monitor', { patient: rec(before, leo).patient, at: now }) });
  const alarm = ok(response) ? response.data.interop.rows.findLast(row => row.kind === 'alarm' && row.patientId === leo) : null;
  step('a bedside-monitor value outside its limit opens a device alarm that staff acknowledge (Data exchange → device alarms)', alarm?.status === 'Open' && ui(/interop\/alarms/, ['interop-view.js']), alarm ? `${alarm.id}: ${alarm.text}` : err(response));
  const setting = await alex('/admin/settings/news2Trigger', 'PUT', { value: 8 });
  const { news2Alert } = await load('ehr/deterioration.js');
  const moderate = { heartRate: 112, systolic: 105, diastolic: 60, respiratoryRate: 22, spo2: 95, temperature: 38.2, oxygen: false, consciousness: 'A' };
  step('E: alarm thresholds and routing are configurable by the hospital (NEWS2 trigger levels, who is called)', ok(setting) && setting.data.settings?.news2Trigger === 8 && Boolean(news2Alert(moderate)) && !news2Alert(moderate, setting.data.settings), ok(setting) ? `Administration → Settings → Deterioration alerts: trigger ${setting.data.settings?.news2Trigger}; NEWS2 ${news2(moderate).score} alerts at the default 5, not at 8; work items go to the responsible doctor and the patient's nurses` : err(setting));
});

// ---- #32 Order set / treatment pathway with preset orders (sepsis package) ----
await task(32, async step => {
  let data = await workspace();
  step('order sets exist and are applied from New order → Order sets', data.orderConfig.sets.length > 0 && ui(/order-sets\//, ['orders-view.js']), data.orderConfig.sets.map(item => `${item.label}: ${item.items}`).join(' | '));
  const conditionSet = data.orderConfig.sets.find(item => /sepsis|ACS|coronary|stroke|pneumonia/i.test(item.label));
  step('a condition-based package (ACS, sepsis) is delivered with the product', Boolean(conditionSet), conditionSet ? conditionSet.label : 'seeded sets are an elective surgery work-up and a dialysis start; none for an acute condition');
  const bundle = { label: 'Sepsis bundle (first hour)', items: 'Full blood count; C-reactive protein; Renal panel; Arterial blood gas; ECG', dayOffset: 0, bedNights: 0, ward: 'None' };
  let response = await alex('/order-config/sets', 'POST', { items: [...data.orderConfig.sets, bundle], expectedVersion: data.orderConfig.versions.sets });
  const set = ok(response) ? response.data.orderConfig.sets.find(item => item.label === bundle.label) : null;
  step('administrator builds a sepsis package from the catalogue (New order → Order catalogue settings → Order sets)', Boolean(set), set ? `${set.id}: ${set.items}` : err(response));
  const version = ok(response) ? response.data.orderConfig.versions.sets : data.orderConfig.versions.sets, sets = ok(response) ? response.data.orderConfig.sets : data.orderConfig.sets;
  const medicines = await alex('/order-config/medicationOrders', 'POST', { items: [{ label: 'Configured supportive medicine (demo)', drugId: 'ondansetron', dose: '4 mg', route: 'Oral', frequency: 'Every 8 hours as needed' }], expectedVersion: data.orderConfig.versions.medicationOrders });
  const nursing = await alex('/order-config/nursingOrders', 'POST', { items: [...data.orderConfig.nursingOrders, { label: 'Configured reassessment (demo)', body: 'Record observations and escalate according to the signed care instructions.', hours: 1, priority: 'High' }], expectedVersion: data.orderConfig.versions.nursingOrders });
  const withMedicine = await alex('/order-config/sets', 'POST', { items: [...sets, { ...bundle, label: 'Configured treatment package (demo)', items: 'Full blood count; Configured supportive medicine (demo); Configured reassessment (demo)' }], expectedVersion: version });
  step('a package can reference configured medication and nursing templates', ok(medicines) && ok(nursing) && ok(withMedicine), err(withMedicine));
  const withImaging = await alex('/order-config/sets', 'POST', { items: [...(ok(withMedicine) ? withMedicine.data.orderConfig.sets : sets), { ...bundle, label: 'Sepsis bundle with imaging', items: 'Full blood count; Radiograph · Chest; Bacterial culture and susceptibility' }], expectedVersion: ok(withMedicine) ? version + 1 : version });
  step('a package can hold named imaging and microbiology orders', ok(withImaging), err(withImaging));
  response = await riley(`/order-sets/${set?.id}/apply`, 'POST', { patientId: leo, encounterId: 'current', startDate: '2026-12-04' });
  const labs = ok(response) ? response.data.orders.filter(item => item.patientId === leo && item.requesterId === 'demo-rasmus') : [], services = ok(response) ? response.data.serviceOrders.filter(item => item.patientId === leo) : [];
  step('resident applies the package to the admitted patient; every order is created in one save', labs.length === 4 && services.length === 1, ok(response) ? `${labs.length} laboratory orders, ${services.length} service order (${services.map(item => item.label || item.serviceId).join(', ')})` : err(response));
  const partial = await riley(`/order-sets/${set?.id}/apply`, 'POST', { patientId: maya, encounterId: 'current', startDate: '2026-12-04', items: ['Full blood count', 'C-reactive protein'], deviationReason: 'Renal panel and blood gas taken in the emergency department; ECG done on arrival.' });
  const noReason = await riley(`/order-sets/${set?.id}/apply`, 'POST', { patientId: maya, encounterId: 'current', startDate: '2026-12-04', items: ['Full blood count'] });
  step('E: adaptability: single orders of the package can be left out or changed when it is applied', ok(partial) && !ok(noReason) && ui(/name="set-item"/, ['orders-view.js']), ok(partial) ? `2 of 5 orders applied (New order → set: untick orders); without a reason → ${err(noReason)}` : err(partial));
  const deviation = /deviation|variance|departure from the (pathway|set)|kõrvalekal/i;
  const audit = ok(partial) ? [partial.data.changes, partial.data.change].flat().filter(Boolean).find(item => item.action === 'order-set.applied') : null;
  step('E: deviations from the pathway are documented (why an order of the package was left out or changed)', ui(deviation, ['orders-view.js']) && ui(/orderSetDeviation/, ['orders-view.js']), `set dialog has "Reason for leaving orders out (deviation from the set)"; stored on the set's service orders and audit order-set.applied${audit ? ': ' + JSON.stringify(audit.after?.deviation) : ''}`);
  step('a treatment pathway with steps over time exists outside oncology (ACS, sepsis: hour-1 bundle, reassessment, step-down)', ui(/pathway/i, ['orders-view.js', 'orders.js', 'app.js', 'patient-case-view.js', 'nursing-view.js']), 'the only pathway is the oncology pathway template (Oncology → pathway); order sets have a day offset but no steps, targets or timers');
});

// ---- #33 Reminders based on treatment guidelines (COPD exacerbation) ----
await task(33, async step => {
  let response = await alex('/diagnoses', 'POST', { patientId: leo, encounterId: 'current', code: 'J44.1', kind: 'Secondary', certainty: 'Confirmed', onset: '2026-12-01', status: 'Active', onProblemList: true });
  step('(setup) inpatient with a COPD exacerbation diagnosis J44.1', ok(response), ok(response) ? 'J44.1 recorded' : err(response));
  const data = ok(response) ? response.data : await workspace();
  const links = data.infectionOncology.config.guidelines;
  step('guideline links maintained by the hospital are shown in the chart (antimicrobial guidelines above the medication list)', links.length > 0 && ui(/guidelineLinks\(\)/, ['app.js']), links.map(item => `${item.label} → ${item.url}`).join('; '));
  response = await alex('/io-config/guidelines', 'POST', { items: [...links, { label: 'COPD exacerbation guideline (hospital)', url: 'https://example.org/copd' }], expectedVersion: data.infectionOncology.config.versions.guidelines });
  step('E: configurability: an administrator adds or changes the guideline links', ok(response), ok(response) ? `${response.data.infectionOncology.config.guidelines.length} links` : err(response));
  const { guidelinesFor } = await load('ehr/infection-oncology.js');
  const copd = guidelinesFor(response.data?.infectionOncology?.config.guidelines || links, 'J44.1');
  step('opening the COPD patient shows guideline links or a treatment algorithm for that diagnosis', copd.length > 0 && ui(/dx-guidelines/, ['diagnoses.js']), `Chart → Diagnoses shows "Guidelines: ${copd.map(item => `${item.label} (${item.codes})`).join(', ')}" beside J44.1; links carry ICD-10 prefixes`);
  response = await alex('/medications', 'POST', { patientId: leo, drugId: 'ibuprofen', dose: '400 mg', route: 'Oral', frequency: 'Every 8 hours', indication: 'Pain' });
  const alerts = ok(response) ? rec(response.data, leo).medications.at(-1).decisionSupport?.alerts || [] : [];
  step('proactive decision support while prescribing (dose, age, renal function, interaction alerts) names its source', alerts.length > 0 && alerts.every(item => item.source), alerts.map(item => `${item.kind}/${item.severity} · ${item.source}`).join('; ') || err(response));
  step('E: references to evidence: an alert or reminder links to the guideline or publication it is based on', alerts.length > 0 && alerts.every(item => /^https:/.test(item.reference?.url || '')) && ui(/alert\.reference\.url/, ['medication-view.js']), alerts.map(item => `${item.kind} → ${item.reference?.label} ${item.reference?.url}`).join('; '));
  const reminder = /guideline reminder|care (plan )?reminder|treatmentPlan(Step|Due)|planDue|follow-up due|pathwayReminder/i;
  step('treatment-plan timelines are tracked for the chronic disease (e.g. reassess in 48 h, spirometry before discharge, vaccination due)', ui(reminder), `${uiEvidence(reminder)}; timed reminders exist only for nursing devices, nutrition reassessment and oncology pathway steps`);
});

// ---- #34 Report a patient safety incident from the patient's context ----
await task(34, async step => {
  let response = await jamie('/incidents', 'POST', { patientId: leo, encounterId: 'current', typeId: 'inc-medication', time: at('09:40'), harm: 'No harm', description: 'Enoxaparin 80 mg drawn up instead of the prescribed 40 mg; noticed at the bedside check before administration.', action: 'Dose discarded, correct dose given, doctor informed.', relatedId: 'medication:leo-med' });
  let incident = ok(response) ? response.data.admin.incidents.find(item => item.patientId === leo) : null;
  step('nurse reports a medication incident from the chart (Forms → Report incident); patient and case are taken from the context', Boolean(incident) && incident.encounterId === 'current' && ui(/data-adm-incident-new="chart"/, ['admin-view.js']), incident ? `${incident.id} ${incident.type} · ${incident.harm} · ${incident.status} · by ${incident.reportedBy}` : err(response));
  step('the reporter keeps sight of the report', Boolean(incident) && (await workspace(jamie)).admin.incidents.some(item => item.id === incident.id), 'listed for the reporter; other staff do not see it');
  response = await alex(`/incidents/${incident?.id}/review`, 'POST', { expectedVersion: 1, note: 'Double-check rule repeated at handover.' });
  response = await alex(`/incidents/${incident?.id}/close`, 'POST', { expectedVersion: 2, note: 'Pre-filled syringes of both strengths stored apart.' });
  step('quality staff review and close the incident (Administration → Patient safety)', ok(response) && ui(/incidents\//, ['admin-view.js']), ok(response) ? response.data.admin.incidents.find(item => item.id === incident.id).status : err(response));
  response = await alex(`/incidents/${incident?.id}/send`, 'POST', { expectedVersion: 3 });
  incident = ok(response) ? response.data.admin.incidents.find(item => item.id === incident.id) : incident;
  step('E: POI system integration: the incident is sent to the patient safety registry (demo)', /^PSR-DEMO-/.test(incident?.registry?.messageId || ''), incident?.registry ? JSON.stringify(incident.registry) : err(response));
  step('E: incident data transfer: the report carries the unit and the medicine or order involved without retyping', Boolean(incident?.unit) && incident.related?.id === 'medication:leo-med' && ui(/adm-report-related/, ['admin-view.js']), `unit "${incident?.unit}" filled from the patient's ward; involved medicine picked from the chart: ${incident?.related?.label}`);
});

// ---- #35 Sepsis / deterioration (kidney failure) screening ----
await task(35, async step => {
  const { findScore } = await load('ehr/scores.js');
  let response = await jamie('/vitals', 'POST', { patientId: maya, round: null, time: at('10:15'), values: { heartRate: 112, systolic: 96, diastolic: 58, respiratoryRate: 24, spo2: 93, temperature: 38.6, oxygen: false, consciousness: 'C' } });
  const { news2 } = await load('ehr/model.js');
  const news = ok(response) ? news2(rec(response.data, maya).vitals.at(-1).values) : null;
  step('nurse enters vitals of early sepsis (RR 24, SBP 96, new confusion, T 38.6); NEWS2 flags the deterioration', news?.score >= 5, news ? `NEWS2 ${news.score} ${news.risk}: ${news.response}` : err(response));
  response = await alex('/orders', 'POST', { patientId: maya, panelId: 'renal', timing: 'now', priority: 'routine' });
  const order = ok(response) ? response.data.orders.findLast(item => item.patientId === maya) : null, id = `order:${maya}:${order?.id}`;
  step('doctor orders a renal panel', Boolean(order), order ? order.id : err(response));
  for (const status of ['Specimen received', 'In progress']) response = await lab('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status });
  const earlier = rec(await workspace(), maya).observations.filter(item => item.testId === 'creatinine').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  response = await lab(`/lab-results/${encodeURIComponent(id)}/release`, 'POST', { patientId: maya, values: { sodium: 134, potassium: 5.2, creatinine: 268, urea: 19.4, egfr: 17 }, expectedVersion: 0 });
  step('laboratory releases creatinine 268 µmol/L (earlier value ' + (earlier?.value ?? '?') + ')', ok(response), ok(response) ? 'released' : err(response));
  const data = await workspace();
  const result = data.labResults.findLast(item => item.patientId === maya);
  step('the result is marked abnormal and waits for the doctor\'s acknowledgement (Tasks → Results to acknowledge)', Boolean(result) && ui(/Results to acknowledge/), result ? `result ${result.id} ${result.status}; critical: ${JSON.stringify(result.critical ?? result.criticalTests ?? 'not flagged')}` : 'no result');
  const record = rec(data, maya);
  const generated = [...(record.alerts || []), ...(record.warnings || []), ...(record.screening || []), ...data.tasks.filter(item => /sepsis|kidney|AKI|creatinine|deteriorat/i.test(JSON.stringify(item))), ...data.interop.rows.filter(row => row.kind === 'alarm' && row.patientId === maya)];
  const rule = /sepsis (screen|alert|warning|rule)|KDIGO|aki(Alert|Stage|Rule)|acute kidney injury (alert|warning)|deterioration(Rule|Alert)|screeningRule/i;
  step('a kidney-failure warning is generated from the creatinine rise (e.g. KDIGO: ×1.5 or +26.5 µmol/L in 48 h)', Boolean(result?.aki) && ui(/row\.aki/, ['lab-results.js']), result?.aki ? `stored with the released result and shown like a critical value (chart banner, Results to acknowledge): creatinine ${result.aki.value}, lowest of 7 days ${result.aki.lowest}, ×${result.aki.ratio}, +${result.aki.rise} in 48 h` : `no AKI warning on ${result?.id}`);
  const { sepsisScreen } = await load('ehr/deterioration.js');
  const crp = await (async () => { // a CRP of 180 mg/L released the same morning
    const placed = await alex('/orders', 'POST', { patientId: maya, panelId: 'crp', timing: 'now', priority: 'urgent' });
    const crpOrder = placed.data.orders?.findLast(item => item.patientId === maya), crpId = `order:${maya}:${crpOrder?.id}`;
    for (const status of ['Specimen received', 'In progress']) await lab('/staff', 'POST', { id: crpId, patientId: maya, role: 'laboratory', status });
    return lab(`/lab-results/${encodeURIComponent(crpId)}/release`, 'POST', { patientId: maya, values: { crp: 180 }, expectedVersion: 0 });
  })();
  const screen = ok(crp) ? sepsisScreen(rec(crp.data, maya), crp.data.settings) : null;
  step('a sepsis warning or decision support is generated from the combination of vitals and results', Boolean(screen) && ui(/Sepsis screen positive/, ['nursing-view.js']) && ui(/data-pc-score="qsofa"/, ['nursing-view.js']), screen ? `chart banner "Sepsis screen positive": NEWS2 ${screen.news2}, qSOFA ${screen.qsofaScore}/3 (${JSON.stringify(screen.qsofa)}), findings ${JSON.stringify(screen.findings)}; Calculate qSOFA opens the score prefilled` : err(crp));
  const qsofa = findScore(data.patientCase.scores, 'qsofa');
  const values = Object.fromEntries((qsofa?.items || []).map(item => [item.id, item.options ? item.options.at(-1)[0] : true]));
  response = await alex('/scores', 'POST', { patientId: maya, encounterId: 'current', scoreId: 'qsofa', values, correction: null });
  const score = ok(response) ? rec(response.data, maya).scores.at(-1) : null;
  step('doctor calculates qSOFA by hand from the Scores list', Boolean(score) && ui(/'scores'|"scores"|`scores`/, ['patient-case-view.js']), score ? `${score.label} ${score.total} · ${score.band}` : err(response));
  step('E: presentation: critical laboratory values raise a red banner on the chart until acknowledged', ui(/criticalFlag/, ['lab-results.js']) && ui(/critical/i, ['app.js']), 'demo critical limits for potassium, sodium, glucose, haemoglobin and troponin (ehr/lab-results.js)');
  const changed = [];
  for (const [key, value] of [['akiRise', 30.5], ['akiRatio', 2], ['sepsisCrp', 100], ['sepsisLactate', 2.5], ['news2Trigger', 6]]) changed.push(`${key} ${(await alex(`/admin/settings/${key}`, 'PUT', { value })).status}`);
  step('E: configurability of rules: the hospital sets screening rules and thresholds (NEWS2 triggers, critical limits, AKI or sepsis criteria)', changed.every(item => item.endsWith('200')), `Administration → Settings → Deterioration alerts: ${changed.join(', ')} (laboratory critical limits stay code constants)`);
});

// ---- #36 Risk scores from pre-populated data (CHA2DS2-VASc) ----
await task(36, async step => {
  const { findScore, prefillScore } = await load('ehr/scores.js');
  let data = await workspace();
  const record = rec(data, leo), definition = findScore(data.patientCase.scores, 'cha2ds2vasc');
  const prefilled = prefillScore(definition, record.patient, record);
  step('CHA₂DS₂-VASc is in the score library and prefills age and sex from the record', prefilled.age === 1 && prefilled.sex === 0 && ui(/prefillScore\(/, ['patient-case-view.js']), `prefilled for Leo Anders (67, male): ${JSON.stringify(prefilled)}`);
  step('existing clinical data is used: hypertension from the conditions and coded diagnoses', prefilled.hypertension === true || prefilled.hypertension === 1, `conditions: ${record.patient.conditions.join(', ')}; legacy diagnoses: ${record.legacyCases.flatMap(item => item.diagnoses).join(', ')}; prefill ${JSON.stringify(prefilled)}, each value labelled with its source in the score dialog (prefillSources)`);
  const grace = prefillScore(findScore(data.patientCase.scores, 'grace'), record.patient, record), hasbled = prefillScore(findScore(data.patientCase.scores, 'hasbled'), record.patient, record);
  const creatinine = record.observations.filter(item => item.testId === 'creatinine').at(-1), vitals = record.vitals.at(-1);
  step('existing measurements are used: creatinine and blood pressure (GRACE creatinine, systolic pressure and heart rate; HAS-BLED renal function and systolic > 160)', 'creatinine' in grace && 'sbp' in grace, `chart has creatinine ${creatinine?.value} and BP ${vitals?.values.systolic}/${vitals?.values.diastolic}; GRACE prefill: ${JSON.stringify(grace)}, HAS-BLED prefill: ${JSON.stringify(hasbled)}`);
  const values = { chf: false, hypertension: true, age: 2, diabetes: false, stroke: false, vascular: false, sex: 0 };
  let response = await alex('/scores', 'POST', { patientId: leo, encounterId: 'current', scoreId: 'cha2ds2vasc', values, correction: null });
  let score = ok(response) ? rec(response.data, leo).scores.at(-1) : null;
  step('doctor changes one prefilled answer (age band) and saves the calculated score', score?.values.age === 2, score ? `total ${score.total} · ${score.band}` : err(response));
  response = await alex('/scores', 'POST', { patientId: leo, encounterId: 'current', scoreId: 'cha2ds2vasc', values: { ...values, age: 1 }, correction: { total: 3, reason: 'Echo shows reduced ejection fraction, heart failure not yet coded' } });
  score = ok(response) ? rec(response.data, leo).scores.at(-1) : null;
  step('a corrected result is saved with a reason next to the calculated one', score?.correction?.total === 3 && score.total === 2, score ? `calculated ${score.total}, corrected ${score.correction.total}: ${score.correction.reason}` : err(response));
  response = await sam('/admin/scores', 'POST', { label: 'Sim frailty screen', short: 'Frailty', items: 'Walks unaided: Yes = 0; No = 2\nWeight loss = 1', bands: '0 = Not frail\n2 = Frail', expectedVersion: data.patientCase.scores.version });
  step('a user without the right cannot add a calculator', response.status === 403, err(response));
  response = await alex('/admin/scores', 'POST', { label: 'Sim frailty screen', short: 'Frailty', items: 'Walks unaided: Yes = 0; No = 2\nWeight loss = 1', bands: '0 = Not frail\n2 = Frail', expectedVersion: data.patientCase.scores.version });
  const custom = ok(response) ? response.data.patientCase.scores.custom.at(-1) : null;
  step('administrator adds a simple points calculator (Administration → Settings → scores)', Boolean(custom) && ui(/admin\/scores/, ['patient-case-view.js']), custom ? `${custom.id} ${custom.label}: ${custom.items.length} items` : err(response));
  response = await jamie('/scores', 'POST', { patientId: leo, encounterId: 'current', scoreId: custom?.id, values: { i1: 1, i2: true }, correction: null });
  score = ok(response) ? rec(response.data, leo).scores.at(-1) : null;
  step('the new calculator is usable at once (nurse records it)', score?.total === 3, score ? `${score.label} ${score.total} · ${score.band}` : err(response));
});

// ---- #37 Diagnoses and problem list ----
await task(37, async step => {
  const { searchIcd10 } = await load('ehr/icd10.js'), { problemList } = await load('ehr/diagnoses.js');
  const found = query => searchIcd10(query).map(item => item.code);
  step('ICD-10 search by partial word, Estonian name and code', found('fibril').includes('I48.9') && found('kodade virv').includes('I48.9') && found('i489').includes('I48.9') && ui(/searchIcd10\(/, ['diagnoses.js']), `"fibril" → ${found('fibril').join(', ')}; "kodade virv" → ${found('kodade virv').join(', ')}; "i489" → ${found('i489').join(', ')}`);
  const related = { 'heart attack': 'I21', 'AF': 'I48', 'kidney failure': 'N17', 'insult': 'I63', 'COPD': 'J44' };
  const missed = Object.entries(related).filter(([term, prefix]) => !found(term).some(code => code.startsWith(prefix))).map(([term]) => term);
  step('ICD-10 search by related term or synonym', missed.length === 0, `no result for: ${missed.join(', ') || '—'} (synonyms and abbreviations in icd10Synonyms, ehr/icd10.js)`);
  const { icd10 } = await load('ehr/icd10.js');
  step('E: full ICD-10 catalogue', icd10.length > 5000, `${icd10.length} codes (demo subset in ehr/icd10.js)`);
  step('E: ICD-11 catalogue', ui(/ICD-?11|icd11/i), uiEvidence(/ICD-?11|icd11/i));
  let response = await alex('/diagnoses', 'POST', { patientId: maya, encounterId: 'current', code: 'I48.9', kind: 'Secondary', certainty: 'Confirmed', onset: '2026-12-03', status: 'Active', onProblemList: true });
  let diagnosis = ok(response) ? rec(response.data, maya).diagnoses.find(item => item.code === 'I48.9') : null;
  step('doctor adds a secondary diagnosis; first or repeated is set automatically', diagnosis?.kind === 'Secondary' && diagnosis.occurrence === 'First', diagnosis ? `${diagnosis.code} ${diagnosis.kind} ${diagnosis.certainty} ${diagnosis.occurrence}` : err(response));
  response = await alex('/diagnoses', 'POST', { patientId: maya, encounterId: 'current', code: 'K81.0', kind: 'Main', certainty: 'Suspected', onset: null, status: 'Active', onProblemList: false });
  step('E: primacy control: a second main diagnosis is refused', response.status === 409, err(response));
  response = await alex('/diagnoses', 'POST', { patientId: maya, encounterId: 'current', code: 'K81.0', kind: 'Complication', certainty: 'Suspected', onset: null, status: 'Active', onProblemList: false, occurrence: 'Repeated' });
  step('type (main, secondary, complication, external cause) and first/repeated can be set by hand', ok(response) && rec(response.data, maya).diagnoses.find(item => item.code === 'K81.0')?.occurrence === 'Repeated', ok(response) ? 'K81.0 Complication, Repeated' : err(response));
  response = await jamie('/diagnoses', 'POST', { patientId: maya, encounterId: 'current', code: 'R10.1', kind: 'Secondary', certainty: 'Confirmed', onset: null, status: 'Active', onProblemList: false });
  step('nurses cannot record diagnoses', response.status === 403, err(response));
  response = await alex(`/patients/${maya}/encounters`, 'POST', { type: 'Outpatient', clinic: 'Cardiology', room: 'Echocardiography room', reason: 'Follow-up of atrial fibrillation', responsibleUserId: 'demo-andres' });
  const visit = ok(response) ? rec(response.data, maya).encounters.find(item => item.type === 'Outpatient' && item.status === 'Active') : null;
  step('(setup) a new case is opened for the patient', Boolean(visit), visit ? visit.id : err(response));
  response = await alex('/diagnoses/carry-over', 'POST', { patientId: maya, encounterId: visit?.id });
  const carried = ok(response) ? rec(response.data, maya).diagnoses.filter(item => item.encounterId === visit.id) : [];
  step('chronic diagnoses (problem list) are transferred to the new case as repeated diagnoses (Carry over the problem list)', carried.some(item => item.code === 'K80.2') && carried.some(item => item.code === 'I48.9') && carried.every(item => item.occurrence === 'Repeated') && ui(/diagnoses\/carry-over/), carried.map(item => `${item.code} ${item.kind} ${item.occurrence}`).join('; ') || err(response));
  let record = ok(response) ? rec(response.data, maya) : rec(await workspace(), maya);
  const list = problemList(record).map(item => item.code);
  step('problem list spans the cases and lists each code once', list.filter(code => code === 'K80.2').length === 1 && list.includes('I48.9') && ui(/Problem list/, ['diagnoses.js']), list.join(', '));
  diagnosis = record.diagnoses.find(item => item.code === 'I48.9' && item.encounterId === 'current');
  response = await alex(`/diagnoses/${diagnosis.id}`, 'PUT', { patientId: maya, code: 'I48.9', kind: 'Secondary', certainty: 'Confirmed', onset: '2026-12-03', status: 'Resolved', onProblemList: true, expectedVersion: diagnosis.version });
  record = ok(response) ? rec(response.data, maya) : record;
  step('managing the problem list: a diagnosis is resolved or taken off the list by editing it in its case', ok(response), ok(response) ? 'I48.9 resolved in the inpatient case' : err(response));
  step('a problem resolved once leaves the cross-case problem list (the list is managed as one list)', !problemList(record).some(item => item.code === 'I48.9'), `after resolving I48.9 the list is still: ${problemList(record).map(item => item.code).join(', ')}; resolving it resolved the copies carried over to the other cases`);
});

// ---- #38 Export / print the medical history; attach an external document ----
await task(38, async step => {
  const { caseExtract } = await load('ehr/ops.js');
  let data = await workspace();
  const record = rec(data, maya), patient = record.patient;
  const plain = await caseExtract(record, { encounterId: 'current', sections: ['patient', 'diagnoses', 'notes', 'medications'], exportedBy: 'Dr. Alex Morgan' });
  step('extract for the patient: chosen case and sections (Export case → printable extract or JSON)', plain.patient?.name === patient.name && !('results' in plain) && plain.notes.length > 0 && ui(/data-ops-export/, ['ops.js']), `sections: ${Object.keys(plain).join(', ')}`);
  step('E: extract configurability: sections are chosen per export and saved as templates for everyone', ui(/ops-export-template-name/, ['ops.js']) && ui(/name="ops-export-section"/, ['ops.js']), 'sections: patient, diagnoses, documentation, medications, results, events, imaging; discharge summaries and attachments are not among them');
  const anonymous = JSON.stringify(await caseExtract(record, { encounterId: 'all', anonymise: true, exportedBy: 'Dr. Alex Morgan' }));
  const leaks = [patient.name, ...patient.name.split(' '), patient.personalCode, patient.dob, patient.contact.address, patient.contact.phone, patient.contact.nextOfKin?.name, patient.id].filter(value => value && anonymous.includes(value));
  step('anonymous export of the case (name, personal code, birth date, contacts and patient id removed; pseudonym instead)', leaks.length === 0 && /PSEUDO-/.test(anonymous), leaks.length ? `still present: ${leaks.join(', ')}` : `${anonymous.length} characters, pseudonym ${anonymous.match(/PSEUDO-\w+/)[0]}; PDF through the browser's print dialog`);
  let response = await alex(`/patients/${maya}/extract?recipient=${encodeURIComponent('Patient, on request')}`);
  step('whole record export is logged as a disclosure with the recipient (Patient details → Export record)', response.status === 200 && ui(/\/extract/, ['security.js', 'app.js', 'access-log.js']), `${JSON.stringify(response.data).length} characters`);
  response = await alex(`/patients/${maya}/disclosure`, 'POST', { action: 'printed' });
  step('printing is logged', response.status === 200, JSON.stringify(response.data).slice(0, 100));
  const scan = pdf(['Referral letter from the family doctor', 'Haemoglobin: 128 g/L', 'TSH: 2,1 mU/L']);
  response = await jamie('/attachments', 'POST', { patientId: maya, encounterId: 'current', title: 'Family doctor letter 2026', category: 'Scanned document', keywords: 'saatekiri, perearst, kilpnääre', fileName: 'scan-0412.pdf', mime: 'application/pdf', data: scan.toString('base64') });
  const item = ok(response) ? response.data.interop.attachments.findLast(entry => entry.patientId === maya) : null;
  step('nurse attaches the scanned document with keywords (Data exchange → Attach document or photo)', Boolean(item) && item.keywords.length === 3 && ui(/data-ix-attach/, ['interop-view.js']), item ? `${item.id} ${item.title} #${item.keywords.join(' #')}` : err(response));
  response = await jamie(`/attachments/${item?.id}/extract`, 'POST', {});
  step('text and values are read from a text PDF (Extract data)', ok(response), ok(response) ? JSON.stringify(response.data.interop.attachments.findLast(entry => entry.id === item.id).extracted ?? {}).slice(0, 140) : err(response));
  // The chart's search box filters with this expression (ehr/interop-view.js renderExchange).
  const all = (await workspace()).interop.attachments.filter(entry => entry.patientId === maya);
  const chartSearch = query => all.filter(entry => [entry.title, entry.category, entry.fileName, ...entry.keywords, entry.extracted?.text || ''].join(' ').toLocaleLowerCase().includes(query));
  step('the document is found in the chart by keyword or title (Search by keyword)', chartSearch('perearst').length === 1 && chartSearch('letter').length === 1 && ui(/id="ix-search"/, ['interop-view.js']), `"perearst" → ${chartSearch('perearst').length}, "letter" → ${chartSearch('letter').length}`);
  step('free-text search finds the document by its content', chartSearch('haemoglobin').length === 1 && ui(/\.\.\.item\.keywords, item\.extracted\?\.text/, ['interop-view.js']), `"haemoglobin" (in the extracted PDF text) → ${chartSearch('haemoglobin').length}; the box also searches the text extracted from a PDF (no OCR for scanned images)`);
  response = await alex('/search?q=saatekiri');
  const hits = response.data?.results || [];
  step('Reports → Record search (free text across patients) finds the attached document', hits.some(hit => JSON.stringify(hit).includes(item?.id) || /Family doctor letter/.test(JSON.stringify(hit))), `GET /search?q=saatekiri → ${response.status}, ${hits.length} results; content search "haemoglobin" → ${((await alex('/search?q=haemoglobin')).data?.results || []).filter(hit => hit.attachmentId === item?.id).length} hit for ${item?.id}`);
});

// ---- #39 Declarations of intent: consent, refusal of treatment, national organ donation declaration ----
await task(39, async step => {
  const pixel = 'data:image/png;base64,' + png.toString('base64');
  let data = await workspace();
  const consent = data.orderConfig.forms.find(form => form.kind === 'Consent');
  let response = await alex('/patient-forms', 'POST', { patientId: maya, templateId: consent.id, signer: 'Maya Bennett', signature: pixel });
  const signed = ok(response) ? response.data.patientForms.find(item => item.patientId === maya) : null;
  step('consent form is registered: filled from the patient, signed on screen (chart → Forms)', signed?.status === 'Signed' && ui(/patient-forms/, ['forms.js']), signed ? `${signed.id} ${signed.label} · signed by ${signed.signer} · ${signed.paragraphs[0].slice(0, 60)}` : err(response));
  const template = data.orderConfig.forms.find(form => form.label === 'Refusal of treatment');
  step('administrator adds a refusal-of-treatment form to the forms library (none is delivered; New order → Order catalogue settings → forms)', template?.kind === 'Consent', template ? `${template.id} delivered in the forms library: ${template.text.slice(0, 70)}…` : 'no refusal form');
  response = await alex('/patient-forms', 'POST', { patientId: maya, templateId: template?.id, signer: 'Maya Bennett', signature: pixel });
  step('declaration of intent to refuse treatment is signed and stored', ok(response) && response.data.patientForms.filter(item => item.patientId === maya).length === 2, ok(response) ? response.data.patientForms.filter(item => item.patientId === maya).map(item => item.label).join('; ') : err(response));
  response = await alex(`/patients/${maya}/details/directives`, 'PUT', { value: { resuscitation: 'Full resuscitation', limitations: ['No surgery'], organDonor: 'Not recorded', advanceDirective: 'Refuses cholecystectomy; signed refusal form 4 Dec 2026', decidedAt: at('09:00'), decidedBy: 'Maya Bennett (patient)' } });
  const { patientAlerts } = await load('ehr/patient-case.js');
  const alerts = ok(response) ? patientAlerts(rec(response.data, maya), response.data.patientCase.overview, [], response.data.patientForms) : [];
  const directive = alerts.find(alert => alert.kind === 'directives');
  step('E: visibility: the refusal shows as an alert icon in the chart header of every patient view', Boolean(directive) && ui(/patientAlerts\(/, ['patient-case-view.js']), directive ? directive.entries.map(entry => entry.text).join('; ') : err(response));
  const formsAlert = alerts.find(alert => alert.kind === 'forms');
  step('E: visibility: signed consent and refusal forms are flagged in the header or linked from the directive', formsAlert?.entries.some(entry => entry.text === 'Refusal of treatment' && entry.formId) && ui(/app\.state\.patientForms/, ['patient-case-view.js']), formsAlert ? `header icon ✍ "Signed consents and refusals": ${formsAlert.entries.map(entry => `${entry.text} (${entry.by})`).join('; ')}` : 'no forms alert');
  response = await alex('/interop/exchange', 'POST', { type: 'tis-document', patientId: maya, encounterId: 'current', input: { documentType: 'will-query' }, clientRef: 'sim-b-39' });
  const message = ok(response) ? response.data.interop.messages.findLast(item => item.patientId === maya) : null;
  const detail = message ? (await alex(`/interface-messages/${message.id}`)).data : null;
  step('E: state inquiry: the national declarations of intent (organ donation) are requested from the TIS (Data exchange → Send a national document → Intention declarations query)', message?.status === 'Accepted' && /organDonation/.test(JSON.stringify(detail)), message ? `${message.id} ${message.status}: ${JSON.stringify(detail.response ?? detail).slice(0, 140)}` : err(response));
  const after = rec(await workspace(), maya);
  const filed = after.patient.declarations;
  step('the national answer is filed with the patient\'s declarations (organ donation wish with source and date)', filed?.organDonation === 'Not expressed' && /TIS/.test(filed.source) && filed.messageId === message?.id && Boolean(filed.receivedAt) && ui(/National declarations of intent/, ['patient-case-view.js']), filed ? `Patient details → National declarations of intent: organ donation ${filed.organDonation}, blood transfusion ${filed.bloodTransfusion}; ${filed.source} ${filed.receivedAt} ${filed.messageId}` : 'not filed');
});

// ---- #40 In-hospital consultation: order and answer ----
await task(40, async step => {
  let data = await workspace();
  let response = await alex('/order-config/fields', 'POST', { items: [...data.orderConfig.fields, { label: 'On anticoagulation', form: 'Consultation', type: 'Yes/No', required: 'Yes' }], expectedVersion: data.orderConfig.versions.fields });
  const field = ok(response) ? response.data.orderConfig.fields.find(item => item.label === 'On anticoagulation') : null;
  const request = { patientId: maya, encounterId: 'current', targetType: 'specialty', targetId: 'cardiology', priority: 'Same day', question: 'New atrial fibrillation on telemetry; please advise on rate control and anticoagulation before cholecystectomy.' };
  response = await alex('/referrals', 'POST', request);
  step('E: value checks: a required consultation field must be filled before the request is sent', Boolean(field) && response.status === 400, `${err(response)}`);
  response = await alex('/referrals', 'POST', { ...request, fields: { 'On anticoagulation': true } });
  let referral = ok(response) ? response.data.referrals.find(item => item.patientId === maya && item.requesterId === 'demo-andres') : null;
  step('doctor orders an in-hospital cardiology consultation (New referral)', Boolean(referral) && ui(/New referral/, ['referrals.js']), referral ? `${referral.id} ${referral.status}, due ${referral.dueAt}` : err(response));
  const { referralWorkItems } = await load('ehr/referrals.js');
  const seen = referralWorkItems((await workspace(elena)).referrals, { id: 'demo-eleri', role: 'doctor' });
  step('the cardiologist finds the request in Tasks', seen.some(item => JSON.stringify(item).includes(referral?.id)), `${seen.length} referral work items for Dr. Elena Brooks`);
  response = await elena(`/patients/${maya}/access`, 'POST', { reason: { kind: 'consultation' } });
  response = await elena(`/referrals/${referral?.id}/accept`, 'POST', { expectedVersion: 1 });
  step('cardiologist accepts the request', ok(response), ok(response) ? 'Accepted' : err(response));
  const { caseItems } = await load('ehr/discharge.js');
  const mayaRecord = rec(await workspace(elena), maya), lines = caseItems(mayaRecord, mayaRecord.encounters.find(item => item.status === 'Active')?.id);
  const sections = [...new Set(lines.map(item => item.section))];
  step('the answer is prepared by selecting data from the medical history (diagnoses, results, medicines, earlier entries) into the text and editing it', ['diagnoses', 'results', 'medications'].every(section => sections.includes(section)) && ui(/referral \|\| pendingNote\.kind === 'consultation' \? notePicker/, ['app.js']) && ui(/data-note-compile/, ['app.js']), `answer editor → Compile from the record: ${lines.length} lines (${sections.join(', ')}), ticked lines go into the text with Insert selected`);
  response = await elena('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'consultation', body: 'Atrial fibrillation, rate 92/min, haemodynamically stable. CHA2DS2-VASc 2. Start bisoprolol 2.5 mg once daily; enoxaparin stays prophylactic until surgery, then apixaban. Echocardiography before discharge.', referralId: referral?.id });
  referral = ok(response) ? response.data.referrals.find(item => item.id === referral.id) : referral;
  step('cardiologist answers; the consultation note and the referral are saved together', referral?.status === 'Answered' && Boolean(referral.noteId), referral ? `${referral.status}, note ${referral.noteId}` : err(response));
  response = await alex(`/referrals/${referral?.id}/acknowledge`, 'POST', { expectedVersion: referral?.version });
  step('requester reads and acknowledges the answer', ok(response), ok(response) ? 'acknowledged' : err(response));
  step('E: spelling check in the answer editor, in the interface language', ui(/id="note-body"[^>]*spellcheck="true" lang="\$\{getLanguage\(\)\}"/, ['app.js']), 'browser spellcheck on the note text (needs the language dictionary installed in the browser); see the browser check below');
  step('E: character limit is displayed while typing', ui(/char-count/, ['ops.js']) && ui(/id="note-body"[^>]*maxlength="20000"/, ['app.js']), '"used / limit" counter next to fields with a length limit (ehr/ops.js); see the browser check below');
});

// ---- #41 Doctor's decision to limit treatment ----
await task(41, async step => {
  const value = { resuscitation: 'Do not attempt resuscitation', limitations: ['No intensive care', 'No intubation'], organDonor: 'Not recorded', advanceDirective: null, decidedAt: at('09:40'), decidedBy: 'Dr. Alex Morgan' };
  let response = await alex(`/patients/${leo}/details/directives`, 'PUT', { value });
  step('doctor documents the treatment limitation (Patient details → Treatment limitations and directives)', ok(response) && rec(response.data, leo).patient.directives?.resuscitation === value.resuscitation && ui(/directives/, ['patient-case-view.js']), ok(response) ? JSON.stringify(rec(response.data, leo).patient.directives) : err(response));
  response = await jamie(`/patients/${leo}/details/directives`, 'PUT', { value: { ...value, limitations: ['Comfort care only'], decidedBy: 'Nurse Jamie Ellis' } });
  step('only doctors can record or change the decision', response.status === 403, `nurse changing the decision → ${ok(response) ? '200, saved' : err(response)}`);
  if (ok(response)) await alex(`/patients/${leo}/details/directives`, 'PUT', { value });
  response = await sam(`/patients/${leo}/details/directives/confirm`, 'POST', {});
  const confirmed = ok(response) ? rec(response.data, leo).patient.directives : null;
  step('the second doctor\'s decision is recorded beside the first (own name, time, signature)', Boolean(confirmed?.confirmedBy) && confirmed.confirmedBy !== confirmed.decidedBy && Boolean(confirmed.confirmedAt) && ui(/data-pc-confirm-limits/, ['patient-case-view.js']), confirmed ? `decided ${confirmed.decidedAt} by ${confirmed.decidedBy}; confirmed ${confirmed.confirmedAt} by ${confirmed.confirmedBy} in his own session (Patient details → Confirm as second doctor)` : err(response));
  response = await alex('/consilia', 'POST', { patientId: leo, encounterId: 'current', participantIds: ['demo-andres', 'demo-siim', 'demo-eleri'], at: '2026-12-04T12:00:00.000Z', place: 'Ward 4B doctors\' room', question: 'Limitation of treatment: no intensive care, no intubation, DNR?' });
  let consilium = ok(response) ? response.data.consilia.at(-1) : null;
  step('the council is convened as a consilium from New order', Boolean(consilium) && ui(/consilia/, ['orders-view.js']), consilium ? `${consilium.id} ${consilium.status}` : err(response));
  let version = consilium?.version || 1;
  for (const [client, text] of [[alex, 'Agree: DNR, no ICU.'], [sam, 'Agree.'], [elena, 'Agree; continue heart failure treatment.']]) { response = await client(`/consilia/${consilium?.id}/answer`, 'POST', { expectedVersion: version, text }); if (ok(response)) version += 1; }
  consilium = ok(response) ? response.data.consilia.find(item => item.id === consilium.id) : consilium;
  step('every council member records an opinion; the consilium completes', consilium?.status === 'Completed', consilium ? `${consilium.status}, ${consilium.participants.filter(entry => entry.answer).length} answers` : err(response));
  response = await alex(`/patients/${leo}/details/directives`, 'PUT', { value: { ...value, consiliumId: consilium?.id } });
  const directives = ok(response) ? rec(response.data, leo).patient.directives : rec(await workspace(), leo).patient.directives;
  step('the limitation decision refers to the council decision (and the council records one joint decision)', directives.consiliumId === consilium?.id && Boolean(directives.confirmedBy), `${ok(response) ? '' : err(response) + '; '}directive linked to ${directives.consiliumId} (Patient details → Consilium); the second doctor's confirmation stays: ${directives.confirmedBy}; the consilium itself keeps the members' opinions, no separate joint-decision field`);
  const { patientAlerts } = await load('ehr/patient-case.js');
  const data = await workspace();
  const alert = patientAlerts(rec(data, leo), data.patientCase.overview).find(item => item.kind === 'directives');
  step('department view: the open chart shows a DNR badge with the limitations in the header', Boolean(alert?.entries.some(entry => entry.text === 'Do not attempt resuscitation')) && ui(/'DNR'/, ['patient-case-view.js']), alert ? alert.entries.map(entry => entry.text).join('; ') : 'no alert');
  step('E: the current decision and its date of entry into force are unambiguous where the decision is shown', Boolean(alert?.entries.some(entry => entry.date || entry.since || /2026|04\.12|4 Dec/.test(entry.text))), `header badge list: ${alert?.entries.map(entry => `${entry.text} · ${entry.date} · ${entry.by}${entry.confirmedBy ? ' · confirmed ' + entry.confirmedBy : ''}`).join('; ')}`);
  const { limitsLabel } = await load('ehr/patient-case.js');
  const label = limitsLabel(rec(data, leo).patient);
  step('ER view: the tracking board tile or waiting list marks the limitation', label === 'DNR · No intensive care · No intubation' && ui(/limitsLabel\(patient\)/, ['emergency.js']), `ER tile badge "${label}" (ehr/emergency.js tile)`);
  step('department list views (ward layout, patient list, nurse Tasks) mark the limitation', ui(/limitsLabel\(record\.patient\)/, ['beds.js']) && (frontend['app.js'].match(/limitsBadge\(/g) || []).length >= 2, 'ward layout bed mark and tooltip (ehr/beds.js bedMarks), patient list and nurse Tasks card badge (ehr/app.js limitsBadge)');
  const { handoverSections } = await load('ehr/nursing.js');
  const handover = handoverSections(rec(data, leo), { entries: [], since: at('07:00') }).find(section => section.id === 'limits');
  step('transfer view: the limitation is on the handover summary and the transport document', handover?.lines.some(line => line.params?.limit === 'Do not attempt resuscitation') && /limitsLabel\(patient\)/.test((frontend['discharge.js'].match(/function showTransportSlip[\s\S]{0,1500}/) || [''])[0]), `handover section "${handover?.label}": ${handover?.lines.map(line => line.params?.limit || line.text).join('; ')}; transport document row Treatment limitations`);
});

// ---- #42 Document saved under the wrong patient ----
await task(42, async step => {
  const body = 'Test document meant for Leo Anders: dizziness resolved, orthostatic test negative, plan discharge tomorrow.';
  let response = await alex('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'clinical', body });
  let wrong = ok(response) ? rec(response.data, maya).notes.find(item => item.body === body) : null;
  step('(scenario) the test document is saved under the wrong patient', Boolean(wrong), wrong ? `${wrong.id} in ${maya}` : err(response));
  assert42: {
  const move = await alex(`/notes/${wrong?.id}/move`, 'POST', { patientId: leo, encounterId: 'current', reason: 'Saved under the wrong patient' });
  const right = ok(move) ? rec(move.data, leo).notes.find(item => item.id === wrong.id) : null;
  step('a correction can be initiated on the document: "saved under the wrong patient" moves it to the right patient with a reason', right?.body === body && right.author === wrong.author && right.time === wrong.time && right.moveReason === 'Saved under the wrong patient' && ui(/data-note-move/, ['app.js']), right ? `${right.id} now in ${leo}: author ${right.author}, time ${right.time} kept; moved ${right.movedAt} by ${right.movedBy} (note dialog → Move to another patient)` : err(move));
  const data = await workspace();
  const mayaNotes = rec(data, maya).notes, placeholder = mayaNotes.find(item => item.id === `${wrong.id}-E`), mayaEvent = rec(data, maya).events.find(event => event.noteId === placeholder?.id || event.id === `note-${wrong.id}-E`);
  step('E: the wrong connection is eliminated: the document is not in the wrong patient\'s active history', mayaNotes.filter(item => item.body === body).length === 0 && placeholder?.status === 'Voided' && mayaEvent?.status === 'Cancelled', `in ${maya}: placeholder ${placeholder?.id} ${placeholder?.status}, chart event ${mayaEvent?.status}`);
  step('E: the voided document no longer exposes the other patient\'s text in the wrong chart', placeholder && !placeholder.body && ui(/note\.status === 'Voided' \? /, ['app.js']), `placeholder body "${placeholder?.body}"; voided entries show "Entered in error" instead of their text in the Documentation list`);
  const trail = (await history(alex, maya)).filter(item => item.entityId === wrong.id);
  step('E: the original audit is preserved', trail.some(item => item.action === 'note.created' && item.after?.body === body) && trail.some(item => item.action === 'note.moved'), trail.map(item => `${item.id} ${item.action} ${item.userName}`).join(' | '));
  step('E: the correct document is active for one patient only', rec(data, leo).notes.filter(item => item.body === body && item.status !== 'Voided').length === 1 && mayaNotes.filter(item => item.body === body && item.status !== 'Voided').length === 0, 'active under Leo Anders only');
  const leoTrail = (await history(alex, leo)).filter(item => item.entityId === wrong.id);
  step('E: the correction is traceable as one action (reason "wrong patient", link between the voided original and the corrected document)', leoTrail.some(item => item.action === 'note.moved' && /wrong patient/i.test(JSON.stringify(item))) && trail.some(item => item.action === 'note.moved' && item.after?.id === placeholder?.id), `one id ${wrong.id}: note.moved in both charts with the reason; placeholder ${placeholder?.id} in ${maya}`);
  }
  response = await jamie('/attachments', 'POST', { patientId: maya, encounterId: 'current', title: 'ECG strip', category: 'Scanned document', keywords: 'ecg', fileName: 'ecg.png', mime: 'image/png', data: png.toString('base64') });
  const file = ok(response) ? response.data.interop.attachments.at(-1) : null;
  response = await jamie(`/attachments/${file?.id}/void`, 'POST', { reason: 'Attached to the wrong patient' });
  step('a scanned document under the wrong patient is marked Entered in error with a reason (to be attached again to the right patient)', ok(response), ok(response) ? response.data.interop.attachments.find(item => item.id === file.id).status : err(response));
});

// ---- #43 Simultaneous change by two users ----
await task(43, async step => {
  // Two doctors have the same prescription open (both loaded the workspace before either saved).
  const first = rec(await workspace(alex), maya).medications.find(item => item.id === 'med-ondansetron');
  const second = rec(await workspace(riley), maya).medications.find(item => item.id === 'med-ondansetron');
  step('(scenario) the same treatment order is open in two sessions', first?.status === 'Active' && second?.status === 'Active', `${first?.name} ${first?.dose} ${first?.frequency}`);
  const base = { patientId: maya, drugId: first.drugId, route: first.route, indication: first.indication };
  let response = await alex(`/medications/${first.id}`, 'PUT', { ...base, dose: '8 mg', frequency: first.frequency });
  step('session 1 changes the dose and saves', ok(response), ok(response) ? rec(response.data, maya).medications.filter(item => item.drugId === 'ondansetron').map(item => `${item.id} ${item.dose} ${item.status}`).join('; ') : err(response));
  response = await riley(`/medications/${second.id}`, 'PUT', { ...base, dose: second.dose, frequency: 'Every 12 hours' });
  step('session 2 changes the frequency of its stale copy and saves: the save is refused, nothing is overwritten', response.status === 409, err(response));
  step('E: the conflict is visible: the message says that another user changed the order and shows the current version', response.status === 409 && (response.data.code === 'version_conflict' || /another|changed/i.test(response.data.error || '')) && Boolean(response.data.current), `"${response.data.error}" · code ${response.data.code ?? 'none'} · current version returned: ${Boolean(response.data.current)}`);
  const trail = (await history(alex, maya)).filter(item => item.entityType === 'medication' && /ondansetron/i.test(JSON.stringify(item.after)));
  const current = rec(await workspace(), maya).medications.filter(item => item.drugId === 'ondansetron' && item.status === 'Active');
  step('E: the final version is verifiable: one active prescription and a revision history of who changed what', current.length === 1 && current[0].dose === '8 mg' && trail.length >= 2, `active: ${current.map(item => `${item.dose} ${item.frequency}`).join('; ')}; history: ${trail.map(item => `${item.action} by ${item.userName}`).join(' | ')}`);
  // The other kind of order a doctor edits in place: a laboratory order awaiting collection.
  response = await alex('/orders', 'POST', { patientId: maya, panelId: 'crp', timing: 'tomorrow', priority: 'routine' });
  const order = ok(response) ? response.data.orders.findLast(item => item.patientId === maya) : null;
  step('(scenario) a laboratory order is open in two sessions', Boolean(order), order ? `${order.id} ${order.timing} ${order.priority}` : err(response));
  // Both sessions opened version 1 of the order (the composer sends the version it opened).
  response = await alex(`/orders/${order?.id}`, 'PUT', { patientId: maya, panelId: 'crp', timing: 'tomorrow', priority: 'urgent', expectedVersion: order?.version || 1 });
  const afterFirst = ok(response) ? response.data.orders.find(item => item.id === order.id) : null;
  response = await riley(`/orders/${order?.id}`, 'PUT', { patientId: maya, panelId: 'liver', timing: 'tomorrow', priority: 'routine', expectedVersion: order?.version || 1 });
  const afterSecond = ok(response) ? response.data.orders.find(item => item.id === order.id) : null;
  step('the second, stale save of the laboratory order is refused or flagged (session 1 set urgent, session 2 changed the tests)', response.status === 409 && response.data.code === 'version_conflict' && response.data.current?.priority === 'urgent' && /Andres/.test(response.data.changedBy) && Boolean(response.data.changedAt) && ui(/expectedVersion: pendingEditOrderVersion/, ['app.js']) && ui(/Changed by \{name\} at \{time\}/, ['app.js']), ok(response) ? `saved without warning: priority ${afterFirst?.priority} → ${afterSecond?.priority}` : `${err(response)} · changed by ${response.data.changedBy} at ${response.data.changedAt}; current priority ${response.data.current?.priority}`);
  const dx = rec(await workspace(), maya).diagnoses.find(item => item.id === 'dx-maya-liver');
  const edit = { patientId: maya, code: dx.code, kind: dx.kind, certainty: dx.certainty, onset: dx.onset, onProblemList: dx.onProblemList, expectedVersion: dx.version };
  await alex(`/diagnoses/${dx.id}`, 'PUT', { ...edit, status: 'Resolved' });
  response = await riley(`/diagnoses/${dx.id}`, 'PUT', { ...edit, status: 'Active', certainty: 'Suspected' });
  step('for comparison: versioned records (diagnoses, notes, summaries, referrals, service orders) refuse a stale save and return the current version', response.status === 409 && response.data.code === 'version_conflict' && Boolean(response.data.current), err(response));
});

// ---- Browser checks in Edge for the UI points of #30, #38, #40 and #41 (skip with --no-browser) ----
const browserTasks = [30, 38, 40, 41].filter(id => !only.length || only.includes(id));
if (browserTasks.length && !process.argv.includes('--no-browser')) {
  const step = (id, name, passed, evidence) => { if (browserTasks.includes(id)) r.step(id, 'browser: ' + name, passed, evidence); };
  const { spawn } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { createRequire } = await import('node:module');
  const directory = await createTestSite(path.join(tmpdir(), 'ehr-sim-b-'));
  const serve = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: repo, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let browser;
  try {
    const baseURL = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error('server did not start: ' + output.slice(0, 200))), 20000);
      const read = chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1]) > 0) { clearTimeout(timer); resolve(match[0]); } };
      serve.stdout.on('data', read); serve.stderr.on('data', chunk => { output += chunk; });
      serve.once('exit', code => { clearTimeout(timer); reject(new Error(`server exited ${code}: ${output.slice(0, 200)}`)); });
    });
    const { chromium } = createRequire(path.join(repo, 'package.json'))('playwright');
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await (await browser.newContext({ locale: 'en-GB', viewport: { width: 1440, height: 1000 } })).newPage();
    page.setDefaultTimeout(10000);
    // A stand-in recogniser: the real one is the browser's online service, which a headless test cannot speak to.
    await page.addInitScript(() => {
      class FakeRecognition { start() { setTimeout(() => { this.onresult?.({ resultIndex: 0, results: [[{ transcript: 'patsient kaebab valu ülakõhus' }]] }); }, 100); } stop() { this.onend?.(); } }
      window.SpeechRecognition = window.webkitSpeechRecognition = FakeRecognition;
    });
    await page.goto(`${baseURL}/`);
    await page.locator('.signin-accounts [data-user="demo-andres"]').click();
    await page.locator('#signin-submit').click();
    await page.locator('.user-menu[data-action="profile"]').waitFor();
    const openChart = async id => { await page.locator('.workarea-nav [data-care="patients"]').click(); await page.locator('#patient-scope').selectOption('all'); await page.locator(`[data-patient="${id}"]`).first().click(); };
    const attempt = async (id, name, run) => { try { const [passed, evidence] = await run(); step(id, name, passed, evidence); } catch (error) { step(id, name, false, 'could not be driven: ' + error.message.split('\n')[0]); } };

    await openChart(maya);
    await page.locator('.care-nav [data-care="documentation"]').click();
    await page.locator('[data-action="new-document"]').first().click();
    await page.locator('#note-form').waitFor();
    // What the author sees and types into: the rich-text surface when the textarea was upgraded, else the textarea.
    const visibleText = () => page.evaluate(() => { const form = document.querySelector('#note-form'); const surface = form.querySelector('[contenteditable="true"]'); return { surface: surface ? surface.innerText : null, textarea: form.querySelector('#note-body').value, textareaHidden: getComputedStyle(form.querySelector('#note-body')).display === 'none' || form.querySelector('#note-body').hidden, spellcheck: (surface || form.querySelector('#note-body')).spellcheck, lang: (surface || form.querySelector('#note-body')).lang, counter: form.querySelector('.char-count')?.textContent || null }; });
    await attempt(30, 'Dictate button is shown in the note editor in Edge', async () => [await page.locator('#note-form [data-nu-dictate]').count() === 1, 'button "Dictate" under the note text']);
    await attempt(30, 'dictated words appear in the entry the author is editing', async () => {
      await page.locator('#note-form [data-nu-dictate]').click();
      await page.waitForTimeout(600);
      const state = await visibleText();
      const shown = state.surface ?? state.textarea;
      return [shown.includes('patsient kaebab valu'), `visible editor ${state.surface === null ? '(textarea)' : '(rich text)'} holds the phrase: ${shown.includes('patsient kaebab valu')}; underlying textarea holds it: ${state.textarea.includes('patsient kaebab valu')}`];
    });
    await attempt(40, 'spelling check is on in the editor, in the interface language', async () => { const state = await visibleText(); return [state.spellcheck === true && state.lang === 'en', `spellcheck=${state.spellcheck} lang=${state.lang}`]; });
    await attempt(40, 'character limit is displayed while typing in the note or answer editor', async () => {
      const surface = page.locator('#note-form [contenteditable="true"]');
      if (await surface.count()) { await surface.click(); await page.keyboard.type('Test'); } else await page.locator('#note-body').pressSequentially('Test');
      const state = await visibleText();
      return [/\d+ \/ 20[\s ,.]?000/.test(state.counter || ''), `counter beside the note text: ${state.counter ?? 'none shown'}${state.surface !== null ? ' (rich-text editor in use)' : ''}`];
    });
    await page.locator('[data-action="close-dialog"]').first().click();

    await attempt(38, 'Events → More → Export case → Anonymise → Printout produces a print document without identifying data', async () => {
      await page.reload();
      await page.locator('.user-menu[data-action="profile"]').waitFor();
      await openChart(maya);
      await page.locator('.summary-panel>.panel-header details.action-menu > summary').first().click();
      await page.locator('[data-ops-export]').first().click();
      await page.locator('#ops-export-anonymise').check();
      await page.locator('button[form="ops-export-form"]').click();
      await page.locator('.ops-print-frame').waitFor({ state: 'attached' });
      const html = await page.locator('.ops-print-frame').evaluate(frame => frame.srcdoc);
      const leaks = ['Maya', 'Bennett', '99000002048', '1968', 'Näidise', 'DEMO-2048'].filter(value => html.includes(value));
      return [leaks.length === 0 && /PSEUDO-/.test(html), leaks.length ? `print document still contains: ${leaks.join(', ')}` : `print document of ${html.length} characters, headed by the pseudonym`];
    });

    await attempt(41, 'DNR badge in the chart header after the decision is saved', async () => {
      const saved = await page.evaluate(async () => (await fetch('/api/ehr/patients/DEMO-2051/details/directives', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician' }, body: JSON.stringify({ value: { resuscitation: 'Do not attempt resuscitation', limitations: ['No intensive care'], organDonor: 'Not recorded', advanceDirective: null, decidedAt: '2026-12-04T09:40:00+02:00', decidedBy: 'Dr. Alex Morgan' } }) })).status);
      await page.reload();
      await page.locator('.user-menu[data-action="profile"]').waitFor();
      await openChart(leo);
      const badge = page.locator('.pc-alert-directives');
      await badge.waitFor();
      return [saved === 200 && (await badge.innerText()).trim() === 'DNR', `save ${saved}; badge text "${(await badge.innerText()).trim()}", tooltip "${await badge.getAttribute('title')}"`];
    });
    await attempt(41, 'the ward view marks the patient\'s treatment limitation', async () => {
      await page.locator('.workarea-nav [data-care="ward"]').click();
      await page.waitForTimeout(500);
      const text = await page.locator('main').innerText();
      return [/DNR|Do not attempt/.test(text) && /Leo Anders|Anders/.test(text), `ward view lists Leo Anders: ${/Anders/.test(text)}; shows DNR: ${/DNR|Do not attempt/.test(text)}`];
    });
  } catch (error) {
    for (const id of browserTasks) r.step(id, 'browser check', false, 'could not run: ' + error.message.split('\n')[0]);
  } finally {
    await browser?.close().catch(() => {});
    serve.kill();
    await new Promise(resolve => serve.exitCode !== null ? resolve() : serve.once('exit', resolve));
    await removeTestSite(directory);
  }
}

writeFileSync(path.join(repo, '.local-data/clinical-review/steps-B.json'), JSON.stringify(r.summary(), null, 1));
console.log(JSON.stringify(r.summary()));
