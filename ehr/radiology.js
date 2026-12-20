import { acceptSearchResult, renderSearchPages, openSearchPopup, closeSearchPopup, reserveSearchHeight } from './search-popup.js';
import { queueSearchPages, cancelSearch } from './catalogue-client.js';
import { rememberChoice } from './catalogue-pickers.js';
// W9 Radiology (RIS): imaging orders, safety warnings, radiation history, report entry and a mock PACS/RIS interface.
// The order and report checks are shared by the browser and the API, which repeats every one of them.
import { sample } from './catalogue-data.js';
import { imagingChoices } from './demo-catalogues.js';
import { implantsOf } from './or-icu.js';
import { activeIsolation } from './infection-oncology.js';
import { caseDetail } from './patient-case.js';
import { getDemoNow, tallinnDate, addDays, isCurrentMedication } from './model.js';
import { t, recordText } from './i18n.js';
import { plainText } from './rich-text.js';
import { canPrescribe } from './care-teams.js';
import { getStaffItems } from './staff.js';
import { activeEncounter, encounterRows } from './adt.js';
import { releasedStatuses, isAcknowledged, mayAcknowledge, acknowledgeButton, criticalImagingRecipients, escalationDue } from './lab-results.js';
import { approversOf, machinesOf, checkStudyMachine, imagingAvailableAt, imagingHospitalsFor, isProcedure, isProcedureStudy } from './orders.js';
import { studyAnswerRows } from './study-scheduling.js';
import { commentThread, orderGuides, renderOrderLifecycle, protocolFields, readProtocol, protocolRows } from './orders-view.js';
import { actionMenu, addButton, footer, inputValue, h, r, richText, icon, errorBox, showError, selectOptions } from './views.js';
import { externalInstitutions } from './referrals.js';
import { textMatches } from './search.js';
import { staffPicker } from './staff-search.js';
import { refreshSearchSelect } from './search-select.js';
import { hospitals } from './wards.js';
import { allows, isRadiographer } from './permissions.js';

export const imagingHospitals = [...hospitals, ...externalInstitutions.filter(item => !hospitals.some(hospital => hospital.id === item.id))];

// Demo catalogue; effective doses (mSv) are typical textbook values, not dosimetry.
export const imagingModalities = [
  { id: 'xr', label: 'Radiograph', code: 'XR', doseMsv: 0.1 },
  { id: 'us', label: 'Ultrasound', code: 'US', doseMsv: 0 },
  { id: 'ct', label: 'CT', code: 'CT', doseMsv: 7, contrast: 'Iodinated contrast (iohexol)' },
  { id: 'mr', label: 'MRI', code: 'MR', doseMsv: 0, contrast: 'Gadolinium contrast (gadoterate)' },
  { id: 'nm', label: 'Nuclear medicine', code: 'NM' },
];
// Other names clinicians search by (X-ray for a radiograph); body regions find the studies they apply to.
export const modalityTerms = { Radiograph: ['X-ray', 'XR', 'Röntgen', 'Radiography'], Ultrasound: ['US', 'Sonography', 'Ultraheli'], CT: ['Computed tomography', 'KT'], MRI: ['MR', 'Magnetic resonance', 'MRT'], 'Nuclear medicine': ['NM', 'Scintigraphy'] };
const procedureTerms = {
  'imaging-us-pleural': ['Pleural tap', 'Pleural taps', 'Thoracentesis', 'Thoracocentesis', 'Pleurapunktsioon', 'Pleuraõõne punktsioon'],
  'imaging-ct-biopsy': ['Biopsy', 'Biopsies', 'Biopsia', 'KT juhitud biopsia'],
  'imaging-ct-trauma': ['Trauma', 'Traumaprotokoll', 'Trauma protocol', 'Polytrauma', 'Polütrauma', 'Whole-body CT', 'Kogu keha KT', 'Trauma-KT', 'Pan-scan'],
};
export const studyTerms = study => [...(procedureTerms[study.id] || []), ...(modalityTerms[study.modality] || []), ...(study.code ? [study.code, study.alias, study.modality, study.synonyms] : study.modality === 'Nuclear medicine' || isProcedureStudy(study) ? [] : imagingRegions.map(item => item.label))];
// SIM12 0O22: chest, abdomen and pelvis is one CT examination (one order, one report).
export const imagingRegions = [['head', 'Head'], ['chest', 'Chest'], ['abdomen', 'Abdomen'], ['pelvis', 'Pelvis'], ['cap', 'Chest, abdomen and pelvis'], ['abdomen-pelvis', 'Abdomen and pelvis'], ['hip', 'Hip'], ['spine', 'Spine'], ['extremity', 'Extremity']].map(([id, label]) => ({ id, label }));
// Paired regions take an optional side, shown in the examination name (Radiograph · Hip · Left).
export const imagingSides = ['Left', 'Right', 'Bilateral'];
export const lateralRegion = region => ['hip', 'extremity'].includes(region);
// Nuclear medicine examinations with their radiopharmaceutical, typical adult activity and preparation (demo values).
export const nuclearExams = [
  { id: 'bone', label: 'Bone scintigraphy', agent: 'Tc-99m MDP', activityMBq: 600, doseMsv: 3, preparation: 'Drink 1 litre of water after the injection; imaging after 3 hours.' },
  { id: 'lung', label: 'Lung perfusion scintigraphy', agent: 'Tc-99m MAA', activityMBq: 100, doseMsv: 1.1, preparation: 'A chest radiograph from the last 24 hours is needed.' },
  { id: 'thyroid', label: 'Thyroid scintigraphy', agent: 'Tc-99m pertechnetate', activityMBq: 80, doseMsv: 1, preparation: 'No iodinated contrast in the last 6 weeks.' },
  { id: 'pet', label: 'FDG PET-CT', agent: 'F-18 FDG', activityMBq: 250, doseMsv: 7, preparation: 'Fast for 6 hours; blood glucose below 11 mmol/L before the injection.' },
];
export const imagingPriorities = ['Routine', 'Urgent', 'Emergency'];
export const pregnancyStatuses = ['Not pregnant', 'Possibly pregnant', 'Pregnant', 'Unknown'];
// Report measurements in their base unit with a demo reference interval; lengths may be entered in mm or cm.
export const imagingMeasures = {
  cbd: { label: 'Common bile duct diameter', unit: 'mm', reference: [0, 6], region: 'abdomen' },
  spleen: { label: 'Spleen length', unit: 'mm', reference: [0, 120], region: 'abdomen' },
  aorta: { label: 'Abdominal aorta diameter', unit: 'mm', reference: [0, 30], region: 'abdomen' },
  nodule: { label: 'Largest lung nodule', unit: 'mm', reference: [0, 6], region: 'chest' },
  ctr: { label: 'Cardiothoracic ratio', unit: '', reference: [0, 0.5], region: 'chest' },
};
const unitFactors = { mm: { mm: 1, cm: 10 }, '': { '': 1 } };
export const reportSections = [['technique', 'Technique'], ['findings', 'Findings'], ['impression', 'Impression']];

const modalityOf = id => imagingModalities.find(item => item.id === id);
export const modalityId = label => imagingModalities.find(item => item.label === label)?.id || 'xr';
export const modalityCode = label => imagingModalities.find(item => item.label === label)?.code || 'XR';
const nuclearExam = id => nuclearExams.find(item => item.id === id);
// FDG PET-CT is ordered only as its own study (which carries the approval chain), not under general nuclear medicine.
export const examsOf = study => nuclearExams.filter(item => (item.id === 'pet') === (study?.label === 'PET-CT'));
const ionising = id => ['xr', 'ct', 'nm'].includes(id);
export const examDose = ({ modality, exam }) => modality === 'nm' ? nuclearExam(exam)?.doseMsv ?? 0 : modalityOf(modality)?.doseMsv ?? 0;
export const canOrderImaging = user => canPrescribe(user);
// The pregnancy question is asked for female patients of 12 to 55 years before ionising imaging.
export const asksPregnancy = patient => patient.sex === 'Female' && patient.age >= 12 && patient.age <= 55;
// SIM16: a portable (bedside) radiograph, answered on the order form (fields-radiology-portable).
export const portableField = 'Portable (bedside) examination';
export const imagingLabel = input => [modalityOf(input.modality).label, input.modality === 'nm' ? nuclearExam(input.exam).label : imagingRegions.find(item => item.id === input.region).label, ...(input.side ? [input.side] : []), ...(input.contrast ? ['With contrast'] : [])].join(' · ');
const procedureCode = input => `${modalityOf(input.modality).code}-${(input.modality === 'nm' ? input.exam : input.region).toUpperCase()}${input.contrast ? '-C' : ''}`;

// Allergy texts naming a contrast agent (English or Estonian) match the contrast of CT (iodinated) or MRI (gadolinium).
const contrastTerms = { us: ['contrast', 'kontrast'], xr: ['contrast', 'kontrast', 'jood', 'iodin'], ct: ['contrast', 'kontrast', 'iodin', 'jood', 'iohexol', 'iodixanol', 'omnipaque'], mr: ['contrast', 'kontrast', 'gadolin', 'gadoter', 'dotarem'] };
export const contrastAllergy = (modality, patient) => (patient.allergies || []).find(allergy => contrastTerms[modality]?.some(term => allergy.split('·')[0].toLowerCase().includes(term))) || null;
const conditionRules = [
  { pattern: /pacemaker|stimulaator|defibrill/i, modalities: ['mr'], text: 'Pacemaker or implanted device recorded: {condition}. Check its type and MRI conditionality.' },
  { pattern: /implant|prosthe|protee?s/i, modalities: ['mr', 'ct'], text: 'Implant recorded: {condition}. Check MRI safety and expect artefacts.' },
  { pattern: /claustroph|klaustrofoob/i, modalities: ['mr'], text: 'Claustrophobia recorded: {condition}. Plan sedation or an open scanner.' },
];
const medicationRules = [
  { pattern: /metformin|ibuprofen|naproxen|diclofenac|ketoprofen/i, applies: input => input.contrast && input.modality === 'ct', text: 'Active medication {medicine}: review it before iodinated contrast.' },
  { pattern: /levothyrox|amiodaron/i, applies: input => input.exam === 'thyroid', text: 'Active medication {medicine} can interfere with thyroid scintigraphy.' },
];
const anticoagulants = /apixaban|rivaroxaban|dabigatran|edoxaban|warfarin|enoxaparin|dalteparin|tinzaparin|heparin|fondaparinux/i;
const latestEgfr = record => record.observations.filter(item => item.testId === 'egfr').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1) || null;

// Ionising examinations on record (reports), newest first, with the total of the last 12 months.
// Fluoroscopy in procedure protocols (dose-area product, Gy cm²) counts with 0.2 mSv per Gy cm² (demo factor for cardiac procedures).
export function radiationHistory(record, operations = []) {
  const procedures = operations.filter(op => op.patientId === record.patient.id && op.procedureProtocol?.fluoroscopyDose > 0).map(op => ({ label: `${op.label} · ${op.procedureProtocol.fluoroscopyDose} Gy cm²`, time: op.procedureProtocol.at || op.start, doseMsv: Math.round(op.procedureProtocol.fluoroscopyDose * 0.2 * 100) / 100 }));
  const rows = [...record.imaging.map(report => ({ label: report.title, time: report.time, doseMsv: report.doseMsv ?? modalityOf(modalityId(report.modality))?.doseMsv ?? 0, reportId: report.id })), ...procedures].filter(row => row.doseMsv > 0).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
  const recent = rows.filter(row => Date.parse(getDemoNow()) - Date.parse(row.time) <= 365 * 86400000);
  return { rows, count: recent.length, totalMsv: Math.round(recent.reduce((sum, row) => sum + row.doseMsv, 0) * 100) / 100 };
}

export function imagingImplants(record, operations = [], config = {}) {
  const surgical = implantsOf(operations).filter(item => item.patientId === record.patient.id).map(item => ({ label: item.label, identifier: item.serial || item.lot, mrStatus: item.mrStatus || config.materials?.find(row => row.id === item.itemId)?.mrStatus || 'Unknown', mrConditions: item.mrConditions || config.materials?.find(row => row.id === item.itemId)?.mrConditions || '' }));
  return [...(record.patient.implants || []), ...surgical];
}
// Warnings for an order (or a draft): level 'stop' needs an override reason; text is an English key with params.
export function imagingWarnings(input, record, operations = app?.state?.orIcu?.operations || [], infections = app?.state?.infectionOncology?.rows || []) {
  const patient = record.patient, list = [];
  const add = (level, text, params = {}) => list.push({ level, text, params });
  // Radiographers and porters need the precautions before the patient comes to the department.
  // Register entries and the Patient details precautions (e.g. suspected influenza in the ED, before any register entry).
  const register = activeIsolation(patient.id, infections), covered = new Set(register.map(row => row.isolation));
  for (const row of [...register.map(item => ({ category: item.isolation, reason: item.agent })), ...caseDetail(patient, 'isolation').filter(item => !covered.has(item.category))]) add('warn', '{isolation}: {agent}. Plan precautions for transport, the examination room and cleaning afterwards.', { isolation: t(`${row.category} isolation`), agent: row.reason });
  const allergy = input.contrast ? contrastAllergy(input.modality, patient) : null;
  if (allergy) add('stop', 'Recorded contrast allergy: {allergy}. Ordering contrast needs an override reason.', { allergy });
  // SIM13 3R9: with a contrast allergy the order names the premedication prescribed in the last 24 hours, or its absence.
  if (allergy) {
    const since = Date.parse(getDemoNow()) - 24 * 3600000, premeds = record.medications.filter(item => ['methylprednisolone', 'prednisolone', 'dexamethasone', 'clemastine', 'cetirizine'].includes(item.drugId) && item.status !== 'Entered in error' && (isCurrentMedication(item) || Date.parse(item.start) >= since));
    if (premeds.length) for (const item of premeds) add('info', 'Premedication: {medicine} {dose} · {route} · {frequency}', { medicine: item.name, dose: item.dose, route: item.route, frequency: item.frequency });
    else add('warn', 'No premedication (corticosteroid or antihistamine) is prescribed.');
  }
  if (input.contrast) {
    const egfr = latestEgfr(record);
    if (!egfr) add('warn', 'No eGFR on record. Check renal function before contrast.');
    else add(egfr.value < 30 ? 'warn' : 'info', 'Latest eGFR {value} mL/min/1.73 m² on {date}.', { value: egfr.value, date: tallinnDate(egfr.time) });
    // SIM12 4W3: reduced or old renal function before iodinated contrast: recheck creatinine and plan hydration.
    if (egfr && input.modality === 'ct' && (egfr.value < 45 || Date.parse(getDemoNow()) - Date.parse(egfr.time) > 7 * 86400000)) add('warn', 'eGFR below 45 or older than 7 days: check creatinine before iodinated contrast and plan IV hydration.');
  }
  for (const item of record.medications.filter(isCurrentMedication)) for (const rule of medicationRules) if (rule.pattern.test(item.name) && rule.applies(input)) add('warn', rule.text, { medicine: item.name });
  // SIM16 2d: an anticoagulant (also a paused one) matters for a head injury, a puncture or a biopsy, not only in the free-text question.
  for (const item of record.medications.filter(item => isCurrentMedication(item) && anticoagulants.test(item.name))) add('warn', 'Anticoagulant: {medicine} ({status}). Consider the bleeding risk.', { medicine: item.name, status: item.status });
  for (const condition of patient.conditions || []) for (const rule of conditionRules) if (rule.pattern.test(condition) && rule.modalities.includes(input.modality)) add('warn', rule.text, { condition });
  // MRI: "Yes" answers of the safety questionnaire and the recorded MR status of known implants.
  if (input.modality === 'mr') {
    for (const question of ['Pacemaker or ICD', 'Other implants', 'Metal fragments']) if (input.fields?.[question] === true) add('warn', 'MRI safety questionnaire: {question}. Check the device type and its MRI conditionality before scanning.', { question });
    for (const implant of input.mriImplants || []) add(implant.mrStatus === 'Safe' ? 'info' : 'warn', 'Implant {implant} ({identifier}): MR status {status}. {conditions}', { implant: implant.label, identifier: implant.identifier || '–', status: implant.mrStatus, conditions: implant.mrConditions || '' });
  }
  if (ionising(input.modality) && asksPregnancy(patient) && ['Pregnant', 'Possibly pregnant', 'Unknown'].includes(input.pregnancy)) add('warn', 'Pregnancy status: {status}. Justify ionising radiation or consider ultrasound or MRI.', { status: input.pregnancy });
  if (ionising(input.modality)) {
    const history = radiationHistory(record, operations);
    add('info', 'Estimated effective dose {dose} mSv. Ionising examinations in the last 12 months: {count} ({total} mSv).', { dose: examDose(input), count: history.count, total: history.totalMsv });
  }
  return list;
}

// A small labelled demonstration of referral support, not a complete appropriateness engine.
export function imagingAppropriateness(input) {
  const source = 'https://acsearch.acr.org/docs/69446/Narrative/';
  // Suspected peripheral arterial disease of the leg: contrast CT angiography or duplex ultrasound first.
  if (input.region === 'extremity' && /claudica|lonka|isch?aem|isheem|arter|perifeer|peripheral/i.test(input.question || '')) return { rating: (input.modality === 'ct' && input.contrast) || input.modality === 'us' ? 'Usually appropriate' : input.modality === 'mr' ? 'May be appropriate' : 'Usually not appropriate', source: 'https://acsearch.acr.org/list' };
  if (input.region !== 'chest' || !/pneumoni|kopsupõletik|respiratory|hingamis/i.test(input.question || '')) return { rating: 'No demo rule for this indication', source: 'https://acsearch.acr.org/list' };
  if (input.modality === 'xr') return { rating: 'Usually appropriate', source };
  if (input.modality === 'ct' && /abscess|abstsess|effusion|efusioon|complicat|tüsist/i.test(input.question || '')) return { rating: 'Usually appropriate', source };
  return { rating: input.modality === 'mr' ? 'Usually not appropriate' : 'May be appropriate', source };
}
const appropriatenessHtml = input => { const rule = imagingAppropriateness(input); return `<p class="small">${h(t('Indication support'))}: <strong>${h(t(rule.rating))}</strong> · <a href="${rule.source}" target="_blank" rel="noopener">ACR</a></p>`; };

const controlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
// Validates a new order; returns the fields to store. Throws with a message the API repeats as a 400.
export function draftImagingOrder(input, record, study = null) {
  // A coded exam already identifies the anatomy, side and contrast protocol.
  if (study?.code && (input.region !== undefined || input.side !== undefined || input.exam !== undefined || input.contrast !== study.contrast || input.modality !== modalityId(study.modality))) throw new Error('The study and imaging modality do not match.');
  const modality = modalityOf(input?.modality), nm = modality?.id === 'nm';
  if (!modality) throw new Error('Choose an imaging modality.');
  if (!study?.code && (nm ? !nuclearExam(input.exam) || input.region !== undefined : !imagingRegions.some(item => item.id === input.region) || input.exam !== undefined)) throw new Error(nm ? 'Choose a nuclear medicine examination.' : 'Choose a body region.');
  if (input.side !== undefined && (!lateralRegion(input.region) || !imagingSides.includes(input.side))) throw new Error('Choose left, right or bilateral for a hip or limb examination.');
  if (typeof input.contrast !== 'boolean' || (input.contrast && !modality.contrast && !study?.code)) throw new Error('Contrast can be ordered for CT and MRI only.');
  if (!imagingPriorities.includes(input.priority)) throw new Error('Choose a priority.');
  if (!record.encounters.some(item => item.id === input.encounterId)) throw new Error('Choose an encounter belonging to this patient.');
  const question = typeof input.question === 'string' ? input.question.trim() : '';
  if (!question || input.question.length > 2000 || controlCharacters.test(input.question)) throw new Error('Clinical question must contain 1 to 2000 valid characters.');
  const planned = Date.parse(input.scheduledAt), now = Date.parse(getDemoNow());
  if (input.scheduledAt !== null && (typeof input.scheduledAt !== 'string' || !Number.isFinite(planned) || planned < now || tallinnDate(planned) > addDays(tallinnDate(getDemoNow()), 90))) throw new Error('Choose a planned time from now up to 90 days ahead.');
  const pregnancyNeeded = (ionising(modality.id) || modality.id === 'mr') && asksPregnancy(record.patient);
  if (pregnancyNeeded ? !pregnancyStatuses.includes(input.pregnancy) : input.pregnancy !== undefined) throw new Error(pregnancyNeeded ? 'Record the pregnancy status before ionising imaging.' : 'The request contains an unsupported field.');
  const allergy = input.contrast ? contrastAllergy(modality.id, record.patient) : null;
  const reason = typeof input.allergyOverride === 'string' ? input.allergyOverride.trim() : '';
  if (allergy ? !reason || input.allergyOverride.length > 200 || controlCharacters.test(reason) : input.allergyOverride !== undefined) throw new Error(allergy ? 'Enter an override reason of 1 to 200 characters for the contrast allergy.' : 'The request contains an unsupported field.');
  const exam = { modality: modality.id, ...(study?.code ? {} : nm ? { exam: input.exam } : { region: input.region }), ...(input.side ? { side: input.side } : {}), contrast: input.contrast };
  return { encounterId: input.encounterId, ...exam, label: study?.code ? study.label : imagingLabel(exam), procedureCode: study?.code || procedureCode(exam), doseMsv: examDose(exam), priority: input.priority, question, scheduledAt: input.scheduledAt === null ? null : new Date(planned).toISOString(), appropriateness: imagingAppropriateness(input), ...(pregnancyNeeded ? { pregnancy: input.pregnancy } : {}), ...(allergy ? { allergyOverride: { allergy, reason } } : {}) };
}

// Validates report content; `complete` (sign, amend) needs findings and an impression. Measurements are converted to the base unit.
export function draftImagingReport(input, complete = false, region = null) {
  const sections = input?.report;
  if (!sections || typeof sections !== 'object' || Array.isArray(sections) || Object.keys(sections).some(key => !reportSections.some(([id]) => id === key))) throw new Error('Enter the report sections.');
  const report = {};
  for (const [id] of reportSections) {
    const value = sections[id] ?? '';
    if (typeof value !== 'string' || value.length > 4000 || controlCharacters.test(value)) throw new Error('Each report section can contain up to 4000 characters.');
    if (value.trim()) report[id] = value.trim();
  }
  if (complete && (!report.findings || !report.impression)) throw new Error('Enter the findings and the impression before signing.');
  if (!Object.keys(report).length) throw new Error('Enter at least one report section.');
  const list = input.measurements ?? [];
  if (!Array.isArray(list) || list.length > 10) throw new Error('Enter valid measurements.');
  const measurements = {}, entered = {};
  for (const item of list) {
    const measure = imagingMeasures[item?.id], factor = unitFactors[measure?.unit]?.[item?.unit];
    if (!measure || (region && measure.region !== region) || Object.hasOwn(measurements, item.id) || Object.keys(item).some(key => !['id', 'value', 'unit'].includes(key))) throw new Error('Enter valid measurements.');
    if (factor === undefined || typeof item.value !== 'number' || !Number.isFinite(item.value) || item.value < 0 || item.value >= 10000) throw new Error(`Enter a valid number and unit for ${measure.label}.`);
    measurements[item.id] = Math.round(item.value * factor * 1000) / 1000;
    if (item.unit !== measure.unit) entered[item.id] = `${item.value} ${item.unit}`;
  }
  for (const flag of ['critical', 'registry']) if (input[flag] !== undefined && typeof input[flag] !== 'boolean') throw new Error('The request contains an unsupported field.');
  return { report, measurements, entered, critical: input.critical === true, registry: input.registry === true };
}
// SIM13 3X3: contrast given for the examination: volume, batch and any reaction (null clears it).
export const contrastReactions = [['None', 'None'], ['Mild', 'Mild'], ['Moderate', 'Moderate'], ['Severe', 'Severe']];
export function draftContrastUse(input) {
  if (input === null) return undefined;
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['volumeMl', 'lot', 'reaction'].includes(key))) throw new Error('The request contains an unsupported field.');
  if (!Number.isInteger(input.volumeMl) || input.volumeMl < 1 || input.volumeMl > 500) throw new Error('Enter the contrast volume as a whole number from 1 to 500 ml.');
  if (typeof input.lot !== 'string' || input.lot.length > 40 || controlCharacters.test(input.lot)) throw new Error('Enter a batch number of up to 40 characters.');
  if (!contrastReactions.some(([id]) => id === input.reaction)) throw new Error('Choose the contrast reaction.');
  return { volumeMl: input.volumeMl, lot: input.lot.trim(), reaction: input.reaction };
}
export const measureFlag = (id, value) => { const [low, high] = imagingMeasures[id].reference; return value > high ? '↑' : value < low ? '↓' : ''; };

// Seeded order from outside the hospital (a family doctor's referral received through the national system), for the filler's view.
export const seededImagingOrders = [{
  id: 'IMG-EXT-0001', accession: 'RIS-EXT-0001', patientId: 'DEMO-2062', encounterId: 'visit-referral', modality: 'mr', region: 'spine', contrast: false,
  label: 'MRI · Spine', procedureCode: 'MR-SPINE', doseMsv: 0, priority: 'Routine', scheduledAt: '2026-12-04T14:30:00+02:00',
  question: 'Low back pain radiating to the left leg for eight weeks despite physiotherapy. Disc herniation?',
  source: 'External', requesterId: null, requester: 'Mari Kask', requesterDepartment: 'Tartu family health centre', createdAt: '2026-12-02T09:10:00+02:00', status: 'ordered', version: 1,
}];
// Chart event of an order; the radiology worklist picks it up like the seeded imaging events.
export const imagingEvent = order => ({
  id: `imaging-${order.id}`, patientId: order.patientId, encounterId: order.encounterId, time: order.createdAt, plannedAt: order.scheduledAt, type: 'imaging', imagingOrderId: order.id,
  label: order.label, status: order.status === 'cancelled' ? 'Cancelled' : 'Ordered', detail: `${order.priority} · ${order.requester}`, indication: order.question,
  studyId: order.studyId, contrast: order.contrast, exam: order.exam, fieldStrength: order.fieldStrength,
  requestingClinician: order.requester, modality: modalityOf(order.modality).label, region: order.region || null, priority: order.priority, external: order.source === 'External', ...(order.destinationId ? { destinationId: order.destinationId } : {}),
  untimed: order.scheduledAt === null, ...(order.fields?.[portableField] === true ? { portable: true } : {}),
});
// A signed report as an entry of the chart's imaging list, beside the seeded reports.
export const reportEntry = row => ({
  id: row.id, version: row.version, resultId: row.id, imagingOrderId: row.imagingOrderId, title: row.label, modality: row.modality, time: row.time, encounterId: row.encounterId,
  status: row.status === 'Amended' ? 'Amended' : 'Final', indication: row.indication, technique: row.report.technique, findings: row.report.findings || '', impression: row.report.impression || '',
  author: `${row.releasedBy} · Radiologist`, requester: row.requester, accession: row.accession, measurements: row.measurements, entered: row.entered, critical: row.critical, doseMsv: row.doseMsv, contrastUse: row.contrastUse,
});

// Mock HL7 v2.5 messages to the national PACS / RIS, the health information system and the cancer registry. Nothing is sent.
export function interfaceMessages(order, row, patient) {
  const stamp = iso => iso ? new Date(iso).toISOString().replace(/\D/g, '').slice(0, 14) : '';
  const [given, ...family] = patient.name.split(' '), accession = order?.accession || row?.accession;
  const destination = imagingHospitals.find(item => item.id === order?.destinationId);
  const msh = (type, at, id) => `MSH|^~\\&|EHIS|DEMO-HOSPITAL|RIS-PACS|${destination?.id || 'EE-NATIONAL-PACS'}|${stamp(at)}||${type}|${id}|P|2.5`;
  const pid = `PID|1||${patient.personalCode}^^^EE^NI||${family.join(' ')}^${given}||${(patient.dob || '').replaceAll('-', '')}|${patient.sex?.[0] || 'U'}`;
  const messages = [];
  if (order) messages.push({ at: order.createdAt, system: destination ? `${destination.label} · RIS` : 'National PACS · RIS', type: 'ORM^O01', text: [msh('ORM^O01', order.createdAt, order.id), pid, `ORC|${order.status === 'cancelled' ? 'CA' : 'NW'}|${order.id}|${accession}`, `OBR|1|${order.id}|${accession}|${order.procedureCode}^${order.label}|${order.priority === 'Routine' ? 'R' : 'S'}||${stamp(order.scheduledAt)}|||||||||${order.requester}`].join('\n') });
  if (row && releasedStatuses.includes(row.status)) {
    const observations = [`OBX|1|TX|FINDINGS||${plainText(row.report.findings)}||||||F`, `OBX|2|TX|IMPRESSION||${plainText(row.report.impression)}||||||F`,
      ...Object.entries(row.measurements).map(([id, value], index) => `OBX|${index + 3}|NM|${id}^${imagingMeasures[id].label}||${value}|${imagingMeasures[id].unit}|${imagingMeasures[id].reference.join('-')}|${measureFlag(id, value) === '↑' ? 'H' : measureFlag(id, value) ? 'L' : 'N'}|||${row.status === 'Amended' ? 'C' : 'F'}`)];
    const result = [msh('ORU^R01', row.releasedAt, row.id), pid, `OBR|1|${row.imagingOrderId || ''}|${accession}|^${row.label}|||${stamp(row.time)}||||||||||||||||${row.status === 'Amended' ? 'C' : 'F'}`, ...observations].join('\n');
    messages.push({ at: row.releasedAt, system: 'National PACS · RIS', type: 'ORU^R01', text: result });
    messages.push({ at: row.releasedAt, system: 'Health information system (Terviseportaal)', type: 'Consolidated report', text: result });
    if (row.registry) messages.push({ at: row.releasedAt, system: 'Cancer registry', type: 'Notification', text: `${patient.personalCode} · ${row.label} · ${accession}\n${plainText(row.report.impression)}` });
  }
  return messages;
}

// Browser: composer, order and work-item dialogs, report entry, filters and the placeholder image viewer.
// `bindRadiology` receives the app's helpers once (state, records(), record(), h, r, num, stamp, icon, openDialog, saveChange, showStaffItem, timeField, readInputTime, render, reportCard, root, dialog).
let app = null, currentItem = null, composerAnswers = new Map();
const tr = (text, params = {}) => t(text, Object.fromEntries(Object.entries(params).map(([key, value]) => [key, typeof value === 'number' ? app.num(value) : recordText(value)])));
const orderer = () => app.state.role === 'clinician' && canOrderImaging(app.state.currentUser);
const recordOf = patientId => app.records().find(item => item.patient.id === patientId);
const radiologyItems = () => getStaffItems({ role: 'radiology', records: app.records(), staffUpdates: app.state.staffUpdates });
const itemOf = order => radiologyItems().find(item => item.sourceEventId === `imaging-${order.id}` && item.patientId === order.patientId);
const priorityBadge = priority => priority && priority !== 'Routine' ? ` <span class="badge ${priority === 'Emergency' ? 'news-high' : 'amber'}">${h(t(priority))}</span>` : '';
const identity = patient => app.patientIdentity(patient);
const rows = list => `<dl class="source-details">${list.filter(([, value]) => value).map(([label, value]) => `<dt>${h(t(label))}</dt><dd>${value}</dd>`).join('')}</dl>`;
const currentHospital = () => hospitals.find(item => item.id === (app.state.hospitalId || app.state.currentUser?.hospitalId)) || hospitals[0];
const localHospital = () => hospitals.find(item => item.id === app.state.currentUser?.hospitalId) || hospitals[0];
const composerHospital = () => imagingHospitals.find(item => item.id === (app.dialog.querySelector('#img-destination')?.value || currentHospital().id));
const externalComposer = () => composerHospital().id !== localHospital().id;
const destinationName = order => imagingHospitals.find(item => item.id === (order.hospitalId || order.destinationId))?.label || localHospital().label;
const machineName = order => {
  const configured = app.state.orderConfig?.machines?.find(machine => machine.id === order.machineId);
  const label = order.machineLabel || configured?.label || order.machineId || '', strength = order.fieldStrength || configured?.fieldStrength;
  return strength && !label.includes(strength) ? `${recordText(label)} · ${strength}` : recordText(label);
};
const orderStatus = (order, item) => order.status === 'cancelled' ? 'Cancelled' : order.approvalState === 'Awaiting approval' ? 'Awaiting approval' : item?.status || (order.destinationId ? 'Ordered at another hospital' : 'Cancelled');

export function warningsHtml(warnings) {
  if (!warnings.length) return `<p class="small muted">${h(t('No imaging safety warnings for this patient.'))}</p>`;
  return `<ul class="imaging-warnings">${warnings.map(item => `<li class="${item.level}">${h(tr(item.text, item.params))}</li>`).join('')}</ul>`;
}
// A report opened in place, so a report being written in the same dialog stays (there is no PACS, only the reports).
const reportDetails = (report, summary) => `<details class="imaging-prior"><summary class="small">${summary}</summary>${app.reportCard(report)}</details>`;
function radiationHtml(record) {
  const history = radiationHistory(record, app.state.orIcu?.operations);
  const line = row => `${app.stamp(row.time)} · ${r(row.label)} · ${app.num(row.doseMsv)} mSv`, reportOf = row => row.reportId && record.imaging.find(report => report.id === row.reportId);
  return `<details><summary>${h(t('Radiation history ({count})', { count: history.rows.length }))}</summary>${history.rows.map(row => reportOf(row) ? reportDetails(reportOf(row), line(row)) : `<p class="small">${line(row)}</p>`).join('') || `<p class="small muted">${h(t('No ionising examinations on record.'))}</p>`}</details>`;
}
// The patient's earlier imaging reports for comparison, newest first; the study being reported is left out.
export const priorStudies = (record, item) => record.imaging.filter(report => report.id !== item.id && report.id !== item.report?.id && !(item.imagingOrderId && report.imagingOrderId === item.imagingOrderId) && Date.parse(report.time) < Date.parse(item.time))
  .toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
function priorHtml(record, item) {
  const list = priorStudies(record, item);
  return `<div class="eyebrow">${h(t('Previous imaging studies ({count})', { count: list.length }))}</div>${list.map(report => reportDetails(report, `${app.stamp(report.time)} · ${r(report.title)} · ${r(report.modality)}`)).join('') || `<p class="small muted">${h(t('No earlier imaging studies for this patient.'))}</p>`}`;
}
// SIM13 3X7: raw interface messages are a technical tool for administrators, not part of the clinical study view.
function messagesHtml(order, row, patient) {
  const messages = app.state.currentUser?.admin ? interfaceMessages(order, row, patient) : [];
  return messages.length ? `<details><summary>${h(t('Interface messages ({count}) · demo, not sent', { count: messages.length }))}</summary>${messages.map(item => `<p class="small"><strong>${h(item.type)}</strong> → ${r(item.system)} · ${app.stamp(item.at)}</p><pre class="imaging-hl7">${h(item.text)}</pre>`).join('')}</details>` : '';
}
// SIM16: a critical finding phoned before or after signing; the ward sees what was read out.
// SIM17: until the report is signed, what was phoned is a preliminary report.
const phonedLabel = row => releasedStatuses.includes(row?.status) ? 'Phoned' : 'Preliminary (phoned)';
const phoneCallsHtml = row => (row?.phoneCalls || []).map(call => `<p class="small"><span class="badge teal">${h(t(phonedLabel(row)))}</span> ${h(call.recipient)} · ${app.stamp(call.at)} · ${h(call.by)} · ${h(t(call.readBack ? 'Read-back confirmed' : 'Read-back not confirmed'))}</p>${richText(call.impression)}`).join('');
const viewButton = (accession, modality) => `<button class="secondary-button" data-img-view="${h(accession)}" data-img-modality="${h(modality)}">${h(t('View images'))}</button>`;

// Order details for the ordering clinician and the radiology filler: order, patient and nuclear medicine specifics.
function orderDetails(order, record, item) {
  const exam = order.modality === 'nm' ? nuclearExam(order.exam) : null, row = app.state.imagingReports.find(report => report.id === item?.id);
  const performed = row?.performedBy ? `${h(row.performedBy)} · ${app.stamp(row.time)}` : item?.status === 'Performed' && item.statusBy ? `${h(item.statusBy)} · ${app.stamp(item.statusAt)}` : '';
  return rows([
    ['Clinical question', richText(order.question)], ['Workflow status', r(orderStatus(order, item))],
    ['Planned time', order.asap ? `${h(t('As soon as possible'))} · ${app.stamp(order.scheduledAt)}` : order.scheduledAt ? app.stamp(order.scheduledAt) : h(t('Without a time'))], ['Priority', priorityBadge(order.priority) || r(order.priority)],
    ['Accession number', h(order.accession)], ['Procedure code', h(order.procedureCode)],
    ['Imaging machine', h(machineName(order))], ['Duration (min)', order.minutes ? h(app.num(order.minutes)) : ''],
    ['Contrast agent', order.contrast ? r(modalityOf(order.modality).contrast) : modalityOf(order.modality).contrast ? h(t('None')) : ''],
    ['Performing hospital', r(destinationName(order))], ['Approval chain', (order.approvalChain || []).map(r).join(' → ')], ['Approved by', (order.approvals || []).map(entry => `${h(entry.by)} · ${r(entry.specialty)} · ${app.stamp(entry.at)}`).join('<br>')], ['Ordered', app.stamp(order.createdAt)],
    ['Ordered by', h(order.requester)], ['Department', order.requesterDepartment ? r(order.requesterDepartment) : ''], ['Order source', r(order.source)],
    ['Indication support', order.appropriateness ? h(t(order.appropriateness.rating)) : ''], ['Pregnancy status', order.pregnancy ? r(order.pregnancy) : ''],
    ...studyAnswerRows(order, record, app.stamp, app.num),
    ['Allergy override', order.allergyOverride ? `${h(order.allergyOverride.allergy)} · ${h(order.allergyOverride.reason)}` : ''], ['Performed', performed],
    ['Rejection reason', item?.status === 'Cancelled' && item.reason ? r(item.reason) : order.reason ? h(order.reason) : ''], ['Priority changed', order.priorityChangedBy ? `${h(order.priorityChangedBy)} · ${app.stamp(order.priorityChangedAt)}` : ''],
    ['Implants and MRI safety', (order.mriImplants || []).map(item => `${h(item.label)} · ${h(item.identifier)} · ${h(t(item.mrStatus))}${item.mrConditions ? ' · ' + h(item.mrConditions) : ''}`).join('<br>')],
    ['Added to order', order.addedTo ? `${h(order.addedTo)} · ${h(order.addedBy)}` : ''],
  ]) + (exam ? `<section class="report-block"><div class="eyebrow">${h(t('Nuclear medicine'))}</div>${rows([['Radiopharmaceutical', h(exam.agent)], ['Planned activity', `${app.num(exam.activityMBq)} MBq`], ['Effective dose', `${app.num(exam.doseMsv)} mSv`], ['Patient preparation', h(t(exam.preparation))]])}</section>` : '');
}

// Extra report content for the shared report card: accession, measurements, critical flag, amendments, images and acknowledgement.
export function imagingReportExtras(report) {
  if (!app) return '';
  const row = report.resultId ? app.state.imagingReports.find(item => item.id === report.resultId) : null;
  const measures = Object.entries(report.measurements || {}).map(([id, value]) => { const measure = imagingMeasures[id], flag = measureFlag(id, value); return `<span class="result-chip"><span>${r(measure.label)}</span><strong>${app.num(value)} ${h(measure.unit)}${flag ? ` ${flag}` : ''}</strong>${report.entered?.[id] ? `<small class="muted">${h(t('entered as {value}', { value: report.entered[id] }))}</small>` : ''}${flag ? `<small>${h(t('Outside the reference range'))}</small>` : ''}</span>`; }).join('');
  // SIM13 3X1: who the signed critical finding was sent to (the same rule as the server's notification).
  const notified = row?.critical && releasedStatuses.includes(row.status) ? criticalImagingRecipients(row, { records: app.records(), imagingOrders: app.state.imagingOrders, people: app.state.demoUsers }).map(id => app.state.demoUsers.find(person => person.id === id)?.name).filter(Boolean) : [];
  return `${report.critical ? `<p><span class="badge news-high">${h(t('Critical finding'))}</span>${notified.length ? ` <span class="small">${h(t('Notified: {names}', { names: notified.join(', ') }))}</span>` : ''}</p>` : ''}${row?.protocol ? rows(protocolRows(row.protocol, row.patientId)) : ''}${report.contrastUse ? `<p class="small">${h(t('Contrast given'))}: ${h(report.contrastUse.volumeMl)} ml${report.contrastUse.lot ? ` · ${h(t('Batch number'))} ${h(report.contrastUse.lot)}` : ''} · ${h(t('Contrast reaction'))}: ${report.contrastUse.reaction === 'None' ? h(t('None')) : `<strong>${h(t(report.contrastUse.reaction))}</strong>`}</p>` : ''}${measures ? `<div class="event-results">${measures}</div>` : ''}`
    + `<p class="small muted">${[report.accession ? `${h(t('Accession number'))} ${h(report.accession)}` : '', report.requester ? h(t('Requested by {name}', { name: report.requester })) : ''].filter(Boolean).join(' · ')}</p>`
    + (row?.amendments.length ? `<details><summary>${h(t('Earlier versions ({count})', { count: row.amendments.length }))}</summary>${row.amendments.map(item => `<p class="small muted">${app.stamp(item.at)} · ${h(item.by)} · ${h(t('Reason'))}: ${h(item.reason)}</p>${richText(item.report.impression || '')}`).join('')}</details>` : '')
    + (row?.escalation && !isAcknowledged({ sourceType: 'imaging', sourceId: row.id, version: row.version }, app.state.acknowledgements) ? `<p class="small">${h(t(escalationDue(row) ? 'Escalated to {name}' : 'Escalates to {name} unless a doctor acknowledges it first', { name: row.escalation.userName }))} · ${app.stamp(row.escalation.dueAt)}</p>` : '')
    + `<div class="row wrap">${viewButton(report.accession || report.id, report.modality)}${row ? acknowledgeButton({ ...app.state, records: app.records(), h: app.h }, 'imaging', row) : ''}</div>`
    + (row ? ackHtml(row) : '');
}
// Whether the ordering team has acknowledged the released version; the radiologist sees it in the work item too.
function ackHtml(row) {
  const ack = app.state.acknowledgements.filter(item => item.sourceType === 'imaging' && item.sourceId === row.id && item.sourceVersion === row.version).at(-1);
  return `<p class="small muted">${ack ? `${h(t('Acknowledged by {name}', { name: ack.userName }))} · ${app.stamp(ack.at)}` : h(t('Not yet acknowledged'))}</p>${ack?.comment ? richText(ack.comment) : ''}`;
}

// Signed imaging reports as acknowledgement sources for the shared Tasks list, banner and dialog (lab-results.js).
export const imagingSources = () => (app?.state.imagingReports || []).filter(row => releasedStatuses.includes(row.status)).map(row => ({
  sourceType: 'imaging', sourceId: row.id, patientId: row.patientId, version: row.version, row, critical: row.critical,
  detail: () => `${row.critical ? `<p><span class="badge news-high">${h(t('Critical finding'))}</span></p>` : ''}${row.report.findings ? `<div class="report-block"><div class="eyebrow">${h(t('Findings'))}</div>${richText(row.report.findings)}</div>` : ''}<div class="report-block"><div class="eyebrow">${h(t('Impression'))}</div>${richText(row.report.impression)}</div><p class="small muted">${h(t('Released by {name}', { name: row.releasedBy }))} · ${app.stamp(row.releasedAt)}</p>`,
}));

// Imaging tab: filters, the patient's orders and the measurement cross table with trend lines.
export function imagingControls() {
  const record = app.record(), filter = app.state.imagingFilter || {};
  const orders = encounterRows(app.state.imagingOrders.filter(order => order.patientId === record.patient.id), app.state.encounterId), reports = encounterRows(record.imaging, app.state.encounterId);
  const modalities = [...new Set([...reports.map(item => item.modality), ...orders.map(order => modalityOf(order.modality).label)])];
  const requesters = [...new Set([...reports.map(item => item.requester), ...orders.map(order => order.requester)].filter(Boolean))].map(name => {
    const person = app.state.demoUsers?.find(person => person.name === name);
    return { ...person, id: name, name, roles: person?.roles || (person?.role ? [person.role] : []) };
  });
  const select = (id, label, values, selected = 'all') => `<span class="select-wrap"><select id="${id}" aria-label="${h(t(label))}"><option value="all">${h(t(label))}: ${h(t('All'))}</option>${values.map(value => `<option value="${h(value)}" ${value === selected ? 'selected' : ''}>${id === 'img-filter-modality' ? r(value) : h(value)}</option>`).join('')}</select></span>`;
  return `${select('img-filter-modality', 'Modality', modalities, filter.modality)}${staffPicker('img-filter-requester', 'Ordered by', requesters, filter.requester, { compact: true, placeholder: 'Orderer name or role' })}${orderer() ? addButton('New imaging order', 'data-img-new') : ''}`;
}
export const filterImaging = (list, encounterId = 'all') => encounterRows(list, encounterId).filter(item => { const filter = app.state.imagingFilter || {}; return (!filter.modality || filter.modality === 'all' || item.modality === filter.modality) && (!filter.requester || filter.requester === 'all' || item.requester === filter.requester); });
export function imagingOrdersPanel() {
  const record = app.record();
  const orders = filterImaging(app.state.imagingOrders.filter(order => order.patientId === record.patient.id).map(order => ({ ...order, modality: modalityOf(order.modality).label, order })), app.state.encounterId).toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  if (!orders.length) return '';
  return `<section class="panel"><div class="panel-header"><h2>${h(t('Imaging orders'))}</h2></div><div class="work-task-list">${orders.map(({ order }) => { const item = itemOf(order), status = orderStatus(order, item); const phonedRow = (app.state.imagingReports || []).find(row => row.id === item?.id), phoned = phonedRow?.phoneCalls?.length; return `<article class="work-task"><div><strong>${r(order.label)}</strong>${priorityBadge(order.priority)}${phoned ? ` <span class="badge news-high">${h(t('Critical finding'))}: ${h(t(phonedLabel(phonedRow)))}</span>` : ''}<p>${order.asap ? h(t('As soon as possible')) : order.scheduledAt ? app.stamp(order.scheduledAt) : h(t('Without a time'))} · ${h(order.requester)} · ${h(order.accession)}${order.destinationId ? ` · ${r(destinationName(order))}` : ''}</p></div><div class="work-task-actions"><span class="badge ${status === 'Released' ? 'teal' : status === 'Cancelled' ? 'neutral' : 'amber'}">${r(status)}</span><button class="secondary-button" data-img-order="${h(order.id)}">${h(t('Open order'))}</button></div></article>`; }).join('')}</div></section>`;
}
export function imagingTrends(reports) {
  const timed = reports.filter(item => Object.keys(item.measurements || {}).length).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const ids = [...new Set(timed.flatMap(item => Object.keys(item.measurements)))];
  if (!ids.length) return '';
  const line = values => { const points = values.filter(value => value !== undefined), max = Math.max(...points), min = Math.min(...points), span = max - min || 1; return points.length < 2 ? '' : `<svg class="imaging-trend" viewBox="0 0 80 24" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="2" points="${points.map((value, index) => `${Math.round(index * 76 / (points.length - 1)) + 2},${Math.round(22 - (value - min) * 20 / span)}`).join(' ')}"/></svg>`; };
  return `<section class="panel"><div class="panel-header"><div><h2>${h(t('Measurements over time'))}</h2><p>${h(t('Values in one unit; entries in other units are converted.'))}</p></div></div><div class="table-scroll"><table class="lab-table"><thead><tr><th class="lab-name">${h(t('Measurement'))}</th><th>${h(t('Trend'))}</th>${timed.map(item => `<th>${app.stamp(item.time)}<br><span class="muted">${r(item.modality)}</span></th>`).join('')}</tr></thead><tbody>${ids.map(id => { const measure = imagingMeasures[id], values = timed.map(item => item.measurements[id]); return `<tr><td class="lab-name">${r(measure.label)}<br><small class="muted">${h(measure.unit)}${measure.unit ? ' · ' : ''}${measure.reference.map(app.num).join('–')}</small></td><td>${line(values)}</td>${values.map(value => `<td>${value === undefined ? '' : `${app.num(value)}${measureFlag(id, value) ? ` ${measureFlag(id, value)}` : ''}`}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div></section>`;
}

// Order dialog from the chart, the Imaging tab or a task.
function showOrder(id) {
  const order = app.state.imagingOrders.find(item => item.id === id), record = order && recordOf(order.patientId);
  if (!record) return;
  // Approval tasks can be opened from a different patient's chart. The guide, label and reuse tools use this context.
  if (app.state.role === 'clinician') app.state.patientId = order.patientId;
  const item = itemOf(order), report = record.imaging.find(entry => entry.imagingOrderId === order.id);
  const cancellable = orderer() && order.status === 'ordered' && (order.destinationId || item?.status === 'Scheduled');
  // The orderer may change the priority while the examination waits in the queue.
  const priority = cancellable ? `<div class="row wrap"><span class="select-wrap"><select id="img-new-priority" aria-label="${h(t('Priority'))}">${imagingPriorities.map(value => `<option value="${value}" ${value === order.priority ? 'selected' : ''}>${h(t(value))}</option>`).join('')}</select></span><button class="secondary-button" data-img-priority="${h(order.id)}">${icon('edit')}${h(t('Change priority'))}</button></div>` : '';
  const approval = app.state.role === 'clinician' && order.approvalState === 'Awaiting approval' && approversOf(null, order).includes(app.state.currentUser.id) ? `<label class="field">${h(t('Reason for declining'))}<input id="img-approval-reason" maxlength="500"/></label><div class="row wrap"><button class="secondary-button" data-img-approval="decline" data-img-id="${h(order.id)}">${h(t('Decline'))}</button><button class="primary-button" data-img-approval="approve" data-img-id="${h(order.id)}">${h(t('Approve'))}</button></div>` : '';
  const history = `<button class="secondary-button" data-history="${h(order.id)}" data-history-patient="${h(order.patientId)}">${h(t('Revision history'))}</button>`;
  const label = `<button class="secondary-button" data-label-print="order|imaging|${h(id)}">${h(t('Print order label'))}</button>`;
  const again = orderer() ? `<button class="secondary-button" data-order-again="imaging|${h(id)}">${h(t('Order again'))}</button>` : '';
  const cancel = cancellable ? `<button class="secondary-button" data-img-cancel="${h(id)}">${h(t('Cancel order'))}</button>` : '';
  // SIM16 3e: the orderer moves a waiting local examination to another time (an urgent one to any agreed time).
  const retime = cancellable && order.scheduledAt && !order.destinationId && order.approvalState !== 'Awaiting approval' ? `<button class="secondary-button" data-study-assign="imaging|${h(id)}">${icon('edit')}${h(t('Change time'))}</button>` : '';
  const warnings = imagingWarnings(order, record);
  app.openDialog(order.label, `${identity(record.patient)}
    <div class="imaging-order-detail">
      <section class="stack">
        ${warnings.length ? warningsHtml(warnings) : ''}
        ${orderDetails(order, record, item)}
        ${approval}${priority}${retime}${errorBox('img-error')}
      </section>
      <section class="stack">
        ${commentThread('imaging', id, order.patientId)}
        ${app.state.role === 'clinician' ? orderGuides('imaging', id) : ''}
        ${renderOrderLifecycle('imaging', order, item || {})}
      </section>
    </div>
    ${report ? app.reportCard(report) : phoneCallsHtml(app.state.imagingReports.find(row => row.id === item?.id))}
    ${radiationHtml(record)}${messagesHtml(order, app.state.imagingReports.find(row => row.id === item?.id), record.patient)}`,
    `${app.state.role === 'clinician' ? actionMenu(history + label, 'secondary-button') : history}${again}${cancel}`, 'Imaging order');
}

// Radiology work item: order details, warnings and the report form (draft, sign) or amendment of a signed report.
export function imagingWorkItem(item) {
  currentItem = item;
  const record = recordOf(item.patientId), order = item.imagingOrderId && app.state.imagingOrders.find(entry => entry.id === item.imagingOrderId);
  const event = record.events.find(entry => entry.id === item.sourceEventId);
  const input = order || { modality: modalityId(event?.modality || item.report?.modality), region: event?.region, contrast: false };
  const row = app.state.imagingReports.find(entry => entry.id === item.id), released = releasedStatuses.includes(row?.status);
  // SIM16 0f/4a2: warnings and the order on the left; the latest comparable report, the report form and the comments on the right.
  const left = `<section class="stack"><div class="eyebrow">${h(t('Warnings'))}</div>${warningsHtml(imagingWarnings(input, record))}${order ? orderDetails(order, record, item) : rows([['Requested by', h(event?.requestingClinician || '')], ['Clinical question', r(item.indication || '')]])}${radiationHtml(record)}${priorHtml(record, item)}</section>`;
  const priors = priorStudies(record, item), comparable = priors.find(report => report.title === item.label) || priors.find(report => report.modality === modalityOf(input.modality).label);
  const layout = right => `<div class="imaging-order-detail imaging-work-item">${left}<section class="stack">${comparable ? `<div class="eyebrow">${h(t('Previous comparable report'))}</div>${app.reportCard(comparable)}` : ''}${right}${order ? commentThread('imaging', order.id, order.patientId) : ''}</section></div>`;
  let html = '';
  if (order && order.approvalState !== 'Awaiting approval' && item.status === 'Scheduled') html += `<button type="button" class="secondary-button" data-study-assign="imaging|${h(order.id)}">${icon('calendar')}${h(t('Schedule examination'))}</button>`;
  // SIM16: a radiographer performs the examination; adding examinations and reports belong to the radiologist (reportImaging).
  const reporting = allows(app.state.currentUser, 'reportImaging');
  // The radiologist adds another examination to the order (a linked order without a time).
  if (reporting && order && ['Scheduled', 'In progress'].includes(item.status)) html += `<div class="row wrap"><span class="select-wrap"><select data-searchable id="img-add-study" aria-label="${h(t('Examination'))}">${app.state.orderConfig.imaging.filter(study => study.modality !== 'Nuclear medicine').map(study => `<option value="${h(study.id)}" ${study.id === `imaging-${order.modality}` ? 'selected' : ''}>${r(study.label)}</option>`).join('')}</select></span><span class="select-wrap"><select id="img-add-region" aria-label="${h(t('Body region'))}">${imagingRegions.map(region => `<option value="${region.id}" ${region.id === order.region ? 'selected' : ''}>${h(t(region.label))}</option>`).join('')}</select></span>${addButton('Add examination', `data-img-add-study="${h(order.id)}"`)}</div>`;
  if (['Performed', 'Released'].includes(item.status) && !item.report) html += `<div class="row wrap">${viewButton(row?.accession || order?.accession || item.id, modalityOf(input.modality).label)}</div>`;
  if (item.report && !row) return layout('') + html;
  // SIM16: the radiographer keeps the technique, acquisitions and contrast of an unsigned report.
  const technical = !reporting && isRadiographer(app.state.currentUser) && !released;
  if (item.status === 'Cancelled' || (!reporting && !technical)) return layout(phoneCallsHtml(row)) + html;
  if (!row && !['In progress', 'Performed'].includes(item.status)) return layout(`<p class="small muted">${h(t('The report can be written once the examination has started.'))}</p>`) + html;
  const region = order?.region || event?.region, measures = Object.entries(imagingMeasures).filter(([, measure]) => measure.region === region);
  const content = row || { report: {}, measurements: {}, entered: {} };
  const fields = technical ? `<label class="field">${h(t('Technique'))}<textarea data-rich-text data-img-section="technique" rows="2" maxlength="4000">${h(content.report.technique || '')}</textarea></label>` : reportSections.map(([id, label]) => `<label class="field">${h(t(label))}<textarea data-rich-text data-img-section="${id}" rows="${id === 'technique' ? 2 : 4}" maxlength="4000">${h(content.report[id] || '')}</textarea></label>`).join('')
    + `<details ${Object.keys(content.measurements).length || content.registry ? 'open' : ''}><summary>${h(t('Measurements and cancer registry notification'))}</summary>`
    + (measures.length ? `<div class="result-entry">${measures.map(([id, measure]) => `<label class="field">${r(measure.label)}<small class="muted">${h(measure.unit)}${measure.unit ? ' · ' : ''}${measure.reference.map(app.num).join('–')}</small><span class="row"><input data-img-measure="${id}" inputmode="decimal" autocomplete="off" value="${content.measurements[id] === undefined ? '' : h(app.num(content.measurements[id]))}" aria-label="${h(recordText(measure.label))}"/>${measure.unit ? `<span class="select-wrap"><select data-img-unit="${id}" aria-label="${h(t('Unit'))}">${Object.keys(unitFactors[measure.unit]).map(unit => `<option>${unit}</option>`).join('')}</select></span>` : ''}</span></label>`).join('')}</div>` : '')
    + `<label class="check-row"><input type="checkbox" id="img-registry" ${content.registry ? 'checked' : ''}/>${h(t('Notify the cancer registry (suspected malignancy)'))}</label></details>`
    + `<label class="check-row"><input type="checkbox" id="img-critical" ${content.critical ? 'checked' : ''}/>${h(t('Critical finding: the ordering team must acknowledge it'))}</label>`;
  const actions = released
    ? `<label class="field">${h(t('Amendment reason'))}<input id="img-reason" maxlength="200"/></label><div class="row wrap"><button class="secondary-button" data-img-report="amend">${icon('edit')}${h(t('Amend report'))}</button></div>`
    : `<div class="row wrap"><button class="secondary-button" data-img-report="save">${h(t('Save draft'))}</button>${technical ? '' : `<button class="primary-button" data-img-report="sign">${h(t('Sign report'))}</button>`}</div>`;
  // Saving the report of an examination still in progress marks it performed at this time (SIM13 3X4: the end of the examination; its start is the In progress status time).
  const performed = item.status === 'In progress' && !released ? app.timeField('img-performed-at', 'Examination finished at', getDemoNow()) : '';
  const countLabel = order?.modality === 'xr' ? 'Standard X-ray views (optional)' : order?.modality === 'mr' ? 'Standard single-coil MRI work units (leave blank for other protocols)' : '';
  const count = countLabel ? `<label class="field">${h(t(countLabel))}<input type="number" id="img-acquisition-count" min="1" max="99" step="1" value="${h(row?.acquisitionCount ?? '')}"/></label>` : '';
  const protocol = order && isProcedure(order) && !released && !row?.protocol && !technical ? protocolFields() : '';
  const used = row?.contrastUse;
  const contrast = order?.contrast ? `<div class="field-grid three"><label class="field">${h(t('Contrast given (ml)'))}<input type="number" id="img-contrast-ml" min="1" max="500" step="1" value="${h(used?.volumeMl ?? '')}"/></label><label class="field">${h(t('Batch number'))}<input id="img-contrast-lot" maxlength="40" value="${h(used?.lot ?? '')}"/></label><label class="field">${h(t('Contrast reaction'))}<select id="img-contrast-reaction">${contrastReactions.map(([id, label]) => `<option value="${id}" ${id === (used?.reaction || 'None') ? 'selected' : ''}>${h(t(label))}</option>`).join('')}</select></label></div>` : '';
  // SIM16: the phone call of a saved critical finding, before signing too.
  const phone = technical ? phoneCallsHtml(row) : row?.critical && row.report.impression?.trim() ? `<section class="stack"><div class="eyebrow">${h(t('Critical finding'))}</div>${phoneCallsHtml(row)}${staffPicker('img-call-recipient', 'Recipient', (app.state.demoUsers || []).filter(person => ['doctor', 'resident', 'nurse'].includes(person.role) && !person.disabled && person.id !== app.state.currentUser?.id), order?.requesterId || null, { required: true })}<div class="field-grid">${app.timeField('img-call-at', 'Time', null)}<label class="check-row"><input id="img-call-readback" type="checkbox"/>${h(t('Read-back confirmed'))}</label></div><div class="row wrap"><button class="secondary-button" data-img-phone="${h(row.id)}">${h(t(row.phoneCalls?.length ? 'Record another phone call' : 'Record phone notification'))}</button></div>${errorBox('img-call-error')}</section>` : '';
  // The report buttons (data-img-report) move to the dialog footer, so signing never needs scrolling (app.js showStaffItem).
  return layout(`<section class="stack"><div class="eyebrow">${h(t('Radiology report'))}${row ? ` · ${r(row.status)}` : ''}</div>${performed}${fields}${count}${contrast}${protocol}${actions}${errorBox('img-report-error')}${released ? ackHtml(row) : ''}</section>${phone}`) + html + messagesHtml(order, row, record.patient);
}
function readReport() {
  const { dialog } = app, value = selector => dialog.querySelector(selector);
  const measurements = [...dialog.querySelectorAll('[data-img-measure]')].filter(field => field.value.trim()).map(field => {
    const text = field.value.trim().replace(',', '.');
    return { id: field.dataset.imgMeasure, value: /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN, unit: value(`[data-img-unit="${field.dataset.imgMeasure}"]`)?.value ?? '' };
  });
  const report = Object.fromEntries([...dialog.querySelectorAll('[data-img-section]')].map(field => [field.dataset.imgSection, field.value]));
  // The radiographer's form holds the technique only (no measurements or flags).
  return value('#img-critical') ? { report, measurements, critical: value('#img-critical').checked, registry: value('#img-registry').checked } : { report };
}
function saveReport(action) {
  const item = currentItem, row = app.state.imagingReports.find(entry => entry.id === item?.id);
  if (!item) return;
  const event = recordOf(item.patientId).events.find(entry => entry.id === item.sourceEventId);
  try {
    const input = readReport();
    const count = app.dialog.querySelector('#img-acquisition-count');
    if (count) input.acquisitionCount = count.value === '' ? null : Number(count.value);
    const ml = app.dialog.querySelector('#img-contrast-ml');
    if (ml) input.contrastUse = ml.value === '' ? null : { volumeMl: Number(ml.value), lot: app.dialog.querySelector('#img-contrast-lot').value, reaction: app.dialog.querySelector('#img-contrast-reaction').value };
    if (input.contrastUse) draftContrastUse(input.contrastUse);
    draftImagingReport(input, action !== 'save', event?.region || null);
    if (action !== 'save' && !input.report.technique?.trim()) throw new Error(action === 'amend' ? 'Enter the technique before amending.' : 'Enter the technique before signing.');
    const performedAt = app.dialog.querySelector('#img-performed-at') ? app.readInputTime('#img-performed-at') : '';
    const body = { patientId: item.patientId, expectedVersion: row?.version || 0, ...input, ...(action === 'amend' ? { reason: app.dialog.querySelector('#img-reason').value } : {}), ...(performedAt ? { performedAt } : {}), ...(action === 'sign' && app.dialog.querySelector('#protocol-operator') ? { protocol: readProtocol() } : {}) };
    app.saveChange(`imaging-reports/${encodeURIComponent(item.id)}/${action}`, body, { save: 'Report draft saved.', sign: 'Report signed.', amend: 'Report amended.' }[action], { errorId: 'img-report-error', ...(action === 'save' ? { afterSave: () => app.showStaffItem(item.id, item.patientId) } : {}) });
  // SIM13 3K1/3X10: a refused sign shows beside the report buttons, and no earlier success message stays on screen.
  } catch (error) { app.dismissFeedback?.(); showError(error, 'img-report-error'); }
}

// Composer: modality, region (or nuclear medicine examination), contrast, priority, time, question; live safety warnings.
export function showImagingComposer(studyId) {
  if (!orderer()) return;
  composerAnswers = new Map();
  const record = app.record(), encounterId = record.encounters.some(item => item.id === app.state.encounterId) ? app.state.encounterId : activeEncounter(record)?.id ?? record.encounters[0]?.id;
  const studies = app.studyScheduling.studiesOf(app.state.orderConfig).filter(item => item.kind === 'imaging');
  if (!studies.length) return app.openDialog('New imaging order', `<p class="empty">${h(t('No imaging studies configured.'))}</p>`);
  const firstStudy = studies.find(study => imagingAvailableAt(app.state.orderConfig, study, currentHospital().id));
  const options = (list, selected) => selectOptions(list.map(item => [item.id, item.label]), selected, r);
  const select = (id, label, inner) => `<label class="field" id="img-${id}-field">${h(t(label))}<span class="select-wrap"><select id="img-${id}" ${['destination', 'exam', 'encounter'].includes(id) ? 'data-searchable' : ''} aria-label="${h(t(label))}">${inner}</select></span></label>`;
  const studyPicker = `<section class="imaging-study-picker"><input type="hidden" id="img-study" value="${h(firstStudy?.id || '')}"/><label class="field">${h(t('Study'))}<input type="search" id="img-study-search" aria-label="${h(t('Search studies'))}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="img-study-results" placeholder="${h(t('Study name or modality'))}" value="${firstStudy ? r(firstStudy.label) : ''}" autocomplete="off" required/></label><div id="img-study-browser" class="search-popup" popover="manual" hidden><div class="row wrap imaging-study-modalities search-popup-header" role="group" aria-label="${h(t('Modality'))}">${[['all', 'All'], ...imagingModalities.map(item => [item.id, item.label])].map(([id, label]) => `<button type="button" class="text-button" data-img-study-modality="${id}" aria-pressed="${id === 'all'}">${h(t(label))}</button>`).join('')}</div><div id="img-study-results" class="imaging-study-results" role="listbox" aria-label="${h(t('Matching studies'))}"></div><p id="img-study-empty" class="small muted" role="status" hidden>${h(t('No matching studies.'))}</p><p id="img-study-count" class="small muted" role="status"></p></div></section>`;
  app.openDialog('New imaging order', `<form id="img-form" class="note-form">${identity(record.patient)}${select('destination', 'Performing hospital', `<option value="">${r(currentHospital().label)}</option>${options(imagingHospitals.filter(item => item.id !== currentHospital().id))}`)}<p id="img-hospital-context" class="small muted" role="status"></p>${studyPicker}<div class="field-grid">${select('region', 'Body region', options(imagingRegions, 'chest'))}${select('side', 'Side', `<option value="">–</option>${imagingSides.map(item => `<option value="${h(item)}">${r(item)}</option>`).join('')}`)}${select('exam', 'Nuclear medicine examination', options(nuclearExams))}${select('priority', 'Priority', imagingPriorities.map(item => `<option value="${h(item)}">${r(item)}</option>`).join(''))}${select('encounter', 'Encounter', record.encounters.map(item => `<option value="${h(item.id)}" ${item.id === encounterId ? 'selected' : ''}>${r(item.label)}</option>`).join(''))}${asksPregnancy(record.patient) ? select('pregnancy', 'Pregnancy status', `<option value="">${h(t('Choose…'))}</option>${pregnancyStatuses.map(item => `<option value="${h(item)}">${r(item)}</option>`).join('')}`) : ''}</div>`
    + `<div id="img-calendar"></div><div id="img-asap" class="stack" hidden><p class="small muted">${h(t('Urgent orders are not booked into a slot: leave the time empty for as soon as possible, or enter the agreed time.'))}</p>${app.timeField('img-urgent-at', 'Agreed time (optional)', null)}</div><div id="img-prerequisites"></div><label class="check-row" id="img-contrast-row"><input type="checkbox" id="img-contrast"/><span id="img-contrast-label"></span></label><label class="field">${h(t('Clinical question'))}<textarea data-rich-text id="img-question" aria-label="${h(t('Clinical question'))}" maxlength="2000" rows="3" required></textarea></label>`
    + `<div class="eyebrow">${h(t('Warnings'))}</div><div id="img-safety" aria-live="polite"></div><label class="field" id="img-override-field" hidden>${h(t('Reason for ordering contrast despite the allergy'))}<input id="img-override" maxlength="200"/></label>${radiationHtml(record)}${errorBox('img-error')}`
    + `</form>`,
  footer('img-form', 'Send imaging order'), 'Imaging order');
  if (studyId) chooseComposerStudy(studyId);
  else syncComposer();
}
function readComposer() {
  const { dialog } = app, value = id => dialog.querySelector('#img-' + id)?.value;
  const study = app.studyScheduling.studiesOf(app.state.orderConfig).find(item => item.id === value('study'));
  const modality = modalityId(study?.modality), contrast = study?.code ? study.contrast : !dialog.querySelector('#img-contrast-row').hidden && dialog.querySelector('#img-contrast').checked;
  const pregnancy = dialog.querySelector('#img-pregnancy-field:not([hidden]) select')?.value;
  return { patientId: app.state.patientId, encounterId: value('encounter'), studyId: study?.id, ...(externalComposer() ? { destinationId: composerHospital().id } : {}), modality, ...(study?.code ? {} : modality === 'nm' ? { exam: value('exam') } : { region: value('region') }), ...(!study?.code && !dialog.querySelector('#img-side-field').hidden && value('side') ? { side: value('side') } : {}), contrast, priority: value('priority'), question: value('question'),
    ...(pregnancy !== undefined && pregnancy !== '' ? { pregnancy } : {}), ...(!dialog.querySelector('#img-override-field').hidden ? { allergyOverride: value('override') } : {}) };
}
// F13: urgent and emergency local examinations skip the slot calendar (the server queues them as soon as possible).
const asapComposer = () => !externalComposer() && app.dialog.querySelector('#img-priority')?.value !== 'Routine';
function composerStudy() {
  return app.studyScheduling.studiesOf(app.state.orderConfig).find(item => item.id === app.dialog.querySelector('#img-study')?.value && imagingAvailableAt(app.state.orderConfig, item, composerHospital().id));
}
export function findImagingStudies(config, query = '', modality = 'all', hospitalId = null) {
  const terms = new Map();
  const matches = imagingChoices(config).filter(item => {
    if (modality !== 'all' && modalityId(item.modality) !== modality) return false;
    if (!query.trim()) return true;
    if (!terms.has(item.modality)) terms.set(item.modality, [item.modality, recordText(item.modality), modalityCode(item.modality), ...(modalityTerms[item.modality] || [])]);
    const names = item.code ? [item.alias, item.code, item.synonyms, item.site, recordText(item.site || '')] : [recordText(item.label), ...studyTerms(item).flatMap(term => [term, recordText(term)])];
    return textMatches([item.id, item.label, ...terms.get(item.modality), ...names], query);
  });
  return hospitalId ? matches.filter(item => query.trim() || modality !== 'all' || imagingAvailableAt(config, item, hospitalId))
    .sort((a, b) => Number(imagingAvailableAt(config, b, hospitalId)) - Number(imagingAvailableAt(config, a, hospitalId))) : matches;
}
function studyPickerOpen(open) {
  const popup = app.dialog.querySelector('#img-study-browser'), search = app.dialog.querySelector('#img-study-search');
  if (open) {
    popup.scrollTop = 0;
    openSearchPopup(search, popup);
  } else {
    cancelSearch(search);
    closeSearchPopup(popup);
    search.removeAttribute('aria-activedescendant');
  }
}
const imagingMatches = new WeakMap();
function filterComposerStudies() {
  const { dialog } = app, search = dialog.querySelector('#img-study-search'), selected = composerStudy();
  const query = selected && search.value === recordText(selected.label) ? '' : search.value;
  const modality = dialog.querySelector('#img-form').dataset.studyModality || 'all';
  const hospital = composerHospital(), config = app.state.orderConfig;
  const local = findImagingStudies({ ...config, nationalStudies: false }, query, modality, hospital.id)
    .filter(item => sample || !config.nationalStudies || isProcedureStudy(item));
  cancelSearch(search);
  const popup = dialog.querySelector('#img-study-browser'), results = dialog.querySelector('#img-study-results');
  const empty = dialog.querySelector('#img-study-empty'), count = dialog.querySelector('#img-study-count');
  const available = item => imagingAvailableAt(config, item, hospital.id);
  const matches = [];
  imagingMatches.set(search, matches);
  search.removeAttribute('aria-activedescendant');
  let option = 0;
  function render(shown) {
    matches.push(...shown);
    const pick = (item, destination) => `<button type="button" id="img-study-option-${option}" class="${destination ? 'text-button' : 'imaging-study-result'} ${option++ === 0 ? 'active' : ''}" role="option" tabindex="-1" data-img-study-pick="${h(item.id)}" ${destination ? `data-img-study-hospital="${h(destination.id)}" aria-label="${h(t('Choose {study} at {hospital}', { study: recordText(item.label), hospital: recordText(destination.label) }))}"` : ''} aria-selected="${!destination && item.id === selected?.id}">${destination ? r(destination.label) : `<span>${r(item.label)}</span>${item.modality === item.label ? '' : `<small>${r(item.modality)}</small>`}`}</button>`;
    const html = shown.map(item => {
      if (imagingAvailableAt(config, item, hospital.id)) return pick(item);
      const destinations = imagingHospitalsFor(config, item);
      return `<div class="imaging-study-unavailable" role="group" aria-label="${r(item.label)}" data-img-study-unavailable="${h(item.id)}"><strong>${r(item.label)}</strong><p class="small muted">${h(t('Unavailable at {hospital}', { hospital: recordText(hospital.label) }))}</p>${destinations.length ? `<span class="small">${h(t('Available at:'))}</span><div class="row wrap">${destinations.map(destination => pick(item, destination)).join('')}</div>` : `<p class="small muted">${h(t('No hospitals configured for this study.'))}</p>`}</div>`;
    }).join('');
    if (option && !search.hasAttribute('aria-activedescendant')) search.setAttribute('aria-activedescendant', 'img-study-option-0');
    return html;
  }
  function showCount(total) {
    empty.hidden = Boolean(total);
    count.textContent = total ? t('{count} matching studies', { count: total }) : '';
  }
  empty.textContent = !query.trim() && modality === 'all' ? t('No studies available at {hospital}. Search for a study at another hospital.', { hospital: recordText(hospital.label) }) : t('No matching studies.');
  dialog.querySelectorAll('[data-img-study-modality]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.imgStudyModality === modality)));
  if (!config.nationalStudies) {
    renderSearchPages(popup, results, local, render);
    showCount(local.length);
  } else {
    // Both sources put available studies first. Insert the remaining local
    // studies at the availability boundary, even when it falls on a later page.
    // With a single modality every result has the same availability.
    const here = modality === 'all' ? local.filter(available) : local, elsewhere = local.slice(here.length);
    empty.hidden = true;
    count.textContent = '';
    const load = () => {
      count.textContent = t('Loading…');
      queueSearchPages(search, { kind: 'imaging', query, modality, hospital: hospital.id }, (rows, next, total) => {
        const boundary = rows.findIndex(item => !available(item));
        if (elsewhere.length && (boundary >= 0 || !next)) rows.splice(boundary < 0 ? rows.length : boundary, 0, ...elsewhere.splice(0));
        append(rows, next);
        showCount(local.length + total);
        openSearchPopup(search, popup);
      }, () => {
        append(elsewhere);
        count.textContent = t('Could not load the reference data.');
        openSearchPopup(search, popup);
      });
    };
    const append = renderSearchPages(popup, results, here, render, { next: here.length >= 20 ? load : null });
    if (here.length < 20) load();
  }
  studyPickerOpen(true);
}
function chooseComposerStudy(id, hospitalId) {
  const match = imagingMatches.get(app.dialog.querySelector('#img-study-search'))?.find(item => item.id === id);
  if (match?.id.startsWith('tehik-')) rememberChoice('imaging', match);
  const study = imagingChoices(app.state.orderConfig).find(item => item.id === id);
  if (!study) return;
  if (hospitalId && imagingAvailableAt(app.state.orderConfig, study, hospitalId)) {
    const destination = app.dialog.querySelector('#img-destination');
    destination.value = hospitalId === currentHospital().id ? '' : hospitalId;
    refreshSearchSelect(destination);
  }
  if (!imagingAvailableAt(app.state.orderConfig, study, composerHospital().id)) {
    app.dialog.querySelector('#img-study').value = '';
    const search = app.dialog.querySelector('#img-study-search');
    search.value = recordText(study.label);
    search.setCustomValidity(t('Choose a study from the list.'));
    syncComposer();
    search.scrollIntoView({ block: 'nearest' });
    search.focus({ preventScroll: true });
    filterComposerStudies();
    return;
  }
  app.dialog.querySelector('#img-study').value = study.id;
  const search = app.dialog.querySelector('#img-study-search');
  // SIM13 4W9: a body region typed in the search ("head CT", "pea KT") becomes the region of the study.
  const typed = search.value.toLowerCase(), region = study.code ? null : imagingRegions.filter(item => [item.label, t(item.label)].some(label => typed.includes(label.toLowerCase()))).sort((a, b) => b.label.length - a.label.length)[0];
  if (region) app.dialog.querySelector('#img-region').value = region.id;
  search.value = recordText(study.label);
  search.setCustomValidity('');
  search.focus({ preventScroll: true });
  studyPickerOpen(false);
  syncComposer();
}
function refreshImagingCalendar(day, requestedMachine) {
  if (externalComposer()) {
    app.dialog.querySelector('#img-calendar').innerHTML = app.timeField('img-external-time', 'Planned time (optional)', null) + `<p class="small muted">${h(t('Leave the time empty if it is not arranged. This demo saves the referral; the receiving hospital confirms the appointment separately.'))}</p>`;
    return;
  }
  const study = composerStudy();
  const previous = requestedMachine === undefined ? app.studyScheduling.readStudyMachine(app.dialog, 'img-slot') : requestedMachine;
  const machineId = machinesOf(app.state.orderConfig, study).some(machine => machine.id === previous) ? previous : undefined;
  // SIM16 2f: a time outside the booking hours (a 04:00 CT) is agreed as an urgent order.
  app.dialog.querySelector('#img-calendar').innerHTML = app.studyScheduling.studyTimeFields(study, app.studyScheduling.bookOf(app.state), { prefix: 'img-slot', day, machineId }) + `<p class="small muted">${h(t('For a time outside the booking hours, choose Urgent priority and enter the agreed time.'))}</p>`;
}
function syncComposer() {
  const { dialog } = app, study = composerStudy();
  const form = dialog.querySelector('#img-form');
  if (study) form.style.minHeight = '';
  else reserveSearchHeight(form);
  const previousStudy = app.studyScheduling.studiesOf(app.state.orderConfig).find(item => item.id === form.dataset.study);
  const tools = app.studyScheduling;
  const answerKey = definition => definition.id || `${definition.form}|${definition.label}|${definition.type}`;
  if (previousStudy && previousStudy.id !== study?.id) {
    const answers = tools.readPrerequisites(dialog, previousStudy, app.state.orderConfig, 'img-prereq');
    for (const definition of tools.prerequisites(app.state.orderConfig, previousStudy)) {
      if (Object.hasOwn(answers, definition.label)) composerAnswers.set(answerKey(definition), answers[definition.label]);
      else composerAnswers.delete(answerKey(definition));
    }
  }
  dialog.querySelector('#img-hospital-context').textContent = t('Studies at {hospital}. Search also finds studies at other hospitals.', { hospital: recordText(composerHospital().label) });
  dialog.querySelector('[form="img-form"][type="submit"]').disabled = !study;
  for (const id of ['img-calendar', 'img-prerequisites', 'img-safety']) dialog.querySelector('#' + id).hidden = !study;
  dialog.querySelector('#img-asap').hidden = !study || !asapComposer();
  if (study && asapComposer()) dialog.querySelector('#img-calendar').hidden = true;
  if (!study) return;
  const destination = composerHospital().id;
  if (form.dataset.destination !== destination || form.dataset.study !== study.id || !dialog.querySelector('#img-calendar').children.length) refreshImagingCalendar();
  form.dataset.destination = destination;
  if (form.dataset.study !== study.id) {
    form.dataset.study = study.id;
    dialog.querySelector('#img-study-search').value = recordText(study.label);
    dialog.querySelector('#img-study-search').setCustomValidity('');
    if (previousStudy && previousStudy.modality !== study.modality) dialog.querySelector('#img-contrast').checked = false;
    if (study.id === 'imaging-cta-legs') { dialog.querySelector('#img-region').value = 'extremity'; dialog.querySelector('#img-contrast').checked = true; }
    if (study.id === 'imaging-xr-hip') dialog.querySelector('#img-region').value = 'hip';
    if (study.id === 'imaging-cta-head-neck') { dialog.querySelector('#img-region').value = 'head'; dialog.querySelector('#img-contrast').checked = true; }
    if (study.id === 'imaging-ct-trauma') { dialog.querySelector('#img-region').value = 'cap'; dialog.querySelector('#img-contrast').checked = true; }
    dialog.querySelector('#img-exam').innerHTML = examsOf(study).map(item => `<option value="${h(item.id)}">${r(item.label)}</option>`).join('');
    const answers = Object.fromEntries(tools.prerequisites(app.state.orderConfig, study).filter(definition => composerAnswers.has(answerKey(definition))).map(definition => [definition.label, composerAnswers.get(answerKey(definition))]));
    dialog.querySelector('#img-prerequisites').innerHTML = tools.prerequisiteFields(study, app.state.orderConfig, answers, 'img-prereq', app.record());
  }
  const input = readComposer(), modality = modalityOf(input.modality);
  dialog.querySelector('#img-region-field').hidden = Boolean(study.code) || modality.id === 'nm';
  dialog.querySelector('#img-side-field').hidden = modality.id === 'nm' || !lateralRegion(input.region);
  dialog.querySelector('#img-exam-field').hidden = modality.id !== 'nm';
  dialog.querySelector('#img-contrast-row').hidden = Boolean(study.code) || !modality.contrast;
  if (modality.contrast) dialog.querySelector('#img-contrast-label').textContent = t('With contrast: {agent}', { agent: recordText(modality.contrast) });
  const pregnancy = dialog.querySelector('#img-pregnancy-field');
  if (pregnancy) pregnancy.hidden = !(ionising(modality.id) || modality.id === 'mr');
  const implants = modality.id === 'mr' ? imagingImplants(app.record(), app.state.orIcu?.operations || [], app.state.orIcu?.config || {}) : [];
  const warnings = imagingWarnings({ ...readComposer(), fields: app.studyScheduling.readPrerequisites(dialog, study, app.state.orderConfig, 'img-prereq'), mriImplants: implants }, app.record());
  dialog.querySelector('#img-override-field').hidden = !warnings.some(item => item.level === 'stop');
  const exam = modality.id === 'nm' ? nuclearExam(input.exam) : null;
  dialog.querySelector('#img-safety').innerHTML = appropriatenessHtml(input) + warningsHtml(warnings) + (exam ? `<p class="small">${h(t('Nuclear medicine'))}: ${h(exam.agent)} · ${app.num(exam.activityMBq)} MBq · ${h(t(exam.preparation))}</p>` : '');
}
function submitComposer() {
  const notice = app.dialog.querySelector('#img-error');
  try {
    const tools = app.studyScheduling, study = composerStudy();
    if (!study) throw new Error('Choose a study from the list.');
    const body = { ...readComposer(), scheduledAt: externalComposer() ? app.readInputTime('#img-external-time') || null : asapComposer() ? app.readInputTime('#img-urgent-at') || null : tools.readStudyTime(app.dialog, 'img-slot'), fields: tools.readPrerequisites(app.dialog, study, app.state.orderConfig, 'img-prereq') };
    const reused = app.dialog.querySelector('[data-order-reuse][data-source-order-id]');
    if (reused) Object.assign(body, { sourceOrderId: reused.dataset.sourceOrderId, reuseReviewed: app.dialog.querySelector('#order-reuse-reviewed').checked });
    if (!body.destinationId && !asapComposer()) body.machineId = tools.readStudyMachine(app.dialog, 'img-slot');
    tools.checkFieldValues(body.fields, tools.prerequisites(app.state.orderConfig, study));
    if (!body.destinationId && !asapComposer()) {
      if (body.machineId) checkStudyMachine(study, body.machineId, app.state.orderConfig);
      tools.checkStudyTime(study, body.scheduledAt, tools.bookOf(app.state), null, body.machineId);
    }
    draftImagingOrder(body, app.record(), study);
    app.saveChange('imaging-orders', body, study.approvalChain ? 'Imaging order sent for approval.' : 'Imaging order sent.', { errorId: 'img-error' });
  } catch (error) { notice.textContent = t(error.message); notice.hidden = false; }
}

// Placeholder viewer standing in for the national PACS viewer: no real images exist in the demo.
function showViewer(accession, modality) {
  const report = app.record().imaging.find(row => (row.accession || row.id) === accession) || app.state.imagingReports.find(row => row.accession === accession);
  const sections = report?.report || report?.sections || {};
  const reportHtml = Object.entries(sections).map(([label, value]) => `<div class="report-block"><strong>${h(t(label[0].toUpperCase() + label.slice(1)))}</strong>${richText(value)}</div>`).join('') || (report ? reportSections.filter(([id]) => report[id]).map(([id, label]) => `<div class="report-block"><strong>${h(t(label))}</strong>${richText(report[id])}</div>`).join('') : `<p>${h(t('No final report yet.'))}</p>`);
  const shape = { Ultrasound: '<path d="M40 30 L200 30 L170 190 L70 190 Z" fill="url(#img-grain)"/>', 'Nuclear medicine': '<ellipse cx="120" cy="110" rx="45" ry="90" fill="url(#img-glow)"/>' }[modality] || '<ellipse cx="120" cy="110" rx="80" ry="90" fill="url(#img-glow)"/><rect x="112" y="30" width="16" height="160" fill="#ddd" opacity=".55"/>';
  app.openDialog('Image viewer', `<div class="field-grid"><div class="imaging-viewer"><svg viewBox="0 0 240 220" role="img" aria-label="${h(t('Placeholder image for {accession}', { accession: recordText(report?.title || report?.label || modality) }))}"><defs><radialGradient id="img-glow"><stop offset="0" stop-color="#bbb"/><stop offset="1" stop-color="#222"/></radialGradient><linearGradient id="img-grain" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#777"/><stop offset="1" stop-color="#111"/></linearGradient></defs><rect width="240" height="220" fill="#000"/>${shape}</svg></div><section class="stack">${reportHtml}</section></div><p class="small">${h(t('Accession number'))} ${h(accession)} · ${r(modality)}</p><p class="disclaimer">${h(t('Placeholder for the national PACS viewer. The demo stores no images; a real system opens the study by its accession number.'))}</p>`, undefined, 'National PACS');
}

export function bindRadiology(context) {
  app = context;
  const click = event => {
    const target = event.target.closest('[data-img-study-pick], [data-img-study-modality], [data-img-approval], [data-img-new], [data-img-order], [data-img-cancel], [data-img-report], [data-img-view], [data-img-priority], [data-img-add-study], [data-img-phone]');
    if (!target) return;
    const { dataset } = target;
    if (dataset.imgStudyPick) return chooseComposerStudy(dataset.imgStudyPick, dataset.imgStudyHospital);
    if (dataset.imgStudyModality) {
      app.dialog.querySelector('#img-form').dataset.studyModality = dataset.imgStudyModality;
      const search = app.dialog.querySelector('#img-study-search');
      if (app.dialog.querySelector('#img-study').value) search.value = '';
      app.dialog.querySelector('#img-study').value = '';
      search.setCustomValidity(t('Choose a study from the list.'));
      filterComposerStudies();
      syncComposer();
      search.focus({ preventScroll: true });
      return;
    }
    if (dataset.imgApproval) { const order = app.state.imagingOrders.find(row => row.id === dataset.imgId); return app.saveChange(`imaging-orders/${encodeURIComponent(order.id)}/${dataset.imgApproval}`, { expectedVersion: order.version, ...(dataset.imgApproval === 'decline' ? { reason: app.dialog.querySelector('#img-approval-reason').value } : {}) }, 'Approval recorded.', { errorId: 'img-error' }); }
    if (dataset.imgNew !== undefined) showImagingComposer();
    else if (dataset.imgOrder) showOrder(dataset.imgOrder);
    else if (dataset.imgView) showViewer(dataset.imgView, dataset.imgModality);
    else if (dataset.imgReport) saveReport(dataset.imgReport);
    else if (dataset.imgPriority) { const order = app.state.imagingOrders.find(item => item.id === dataset.imgPriority); if (order) app.saveChange(`imaging-orders/${encodeURIComponent(order.id)}/priority`, { expectedVersion: order.version, priority: app.dialog.querySelector('#img-new-priority').value }, 'Priority changed.', { errorId: 'img-error' }); }
    else if (dataset.imgAddStudy) app.saveChange(`imaging-orders/${encodeURIComponent(dataset.imgAddStudy)}/add-study`, { studyId: app.dialog.querySelector('#img-add-study').value, region: app.dialog.querySelector('#img-add-region').value }, 'Examination added to the order.', { errorId: 'staff-error' });
    else if (dataset.imgPhone) { const item = currentItem; app.saveChange(`imaging-reports/${encodeURIComponent(dataset.imgPhone)}/phone`, { recipientId: app.dialog.querySelector('#img-call-recipient').value, at: app.readInputTime('#img-call-at') || getDemoNow(), readBack: app.dialog.querySelector('#img-call-readback').checked }, 'Phone notification saved.', { errorId: 'img-call-error', afterSave: () => app.showStaffItem(item.id, item.patientId) }); }
    // SIM16 3e: cancelling asks for a reason, so a mis-click does not cancel the order; Keep order returns to it.
    else if (dataset.imgCancel) { const order = app.state.imagingOrders.find(item => item.id === dataset.imgCancel); if (order) app.openDialog('Cancel imaging order', `<form id="img-cancel-form" class="stack" data-id="${h(order.id)}">${identity(recordOf(order.patientId).patient)}<p><strong>${r(order.label)}</strong> · ${order.scheduledAt ? app.stamp(order.scheduledAt) : h(t('Without a time'))} · ${h(order.accession)}</p><label class="field">${h(t('Cancellation reason'))}<textarea id="img-cancel-reason" maxlength="500" rows="2" required></textarea></label>${errorBox('img-cancel-error')}</form>`, `<button type="button" class="secondary-button" data-action="dialog-back">${h(t('Keep order'))}</button><button type="submit" form="img-cancel-form" class="primary-button">${h(t('Cancel order'))}</button>`, 'Imaging order'); }
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.root.addEventListener('change', event => {
    if (!['img-filter-modality', 'img-filter-requester'].includes(event.target.id)) return;
    if (event.target.id === 'img-filter-requester' && !event.target.value && app.root.querySelector('#img-filter-requester-search')?.value.trim()) return;
    app.state.imagingFilter = { ...app.state.imagingFilter, [event.target.id === 'img-filter-modality' ? 'modality' : 'requester']: event.target.value };
    app.render();
  });
  app.dialog.addEventListener('change', event => {
    if (!event.target.closest('#img-form')) return;
    if (event.target.id === 'img-study') return chooseComposerStudy(event.target.value);
    if (event.target.id === 'img-destination') {
      const selectedId = app.dialog.querySelector('#img-study').value;
      if (selectedId && !composerStudy()) return chooseComposerStudy(selectedId);
      syncComposer();
      if (app.dialog.querySelector('#img-study-search').getAttribute('aria-expanded') === 'true' || !composerStudy()) filterComposerStudies();
      return;
    }
    if (event.target.id === 'img-slot-day') refreshImagingCalendar(inputValue(event.target));
    if (event.target.id === 'img-slot-machine') refreshImagingCalendar(undefined, event.target.value);
    syncComposer();
  });
  app.dialog.addEventListener('input', event => {
    if (!event.target.closest('#img-form')) return;
    if (event.target.id === 'img-study-search') {
      app.dialog.querySelector('#img-study').value = '';
      event.target.setCustomValidity(t('Choose a study from the list.'));
      filterComposerStudies();
      syncComposer();
    }
    else if (['img-contrast', 'img-pregnancy', 'img-question'].includes(event.target.id)) syncComposer();
  });
  app.dialog.addEventListener('focusin', event => { if (event.target.id === 'img-study-search') { filterComposerStudies(); event.target.select(); } });
  app.dialog.addEventListener('click', event => { if (event.target.id === 'img-study-search') filterComposerStudies(); });
  app.dialog.addEventListener('focusout', event => {
    if (!event.target.closest('.imaging-study-picker')) return;
    if (!event.relatedTarget?.closest('.imaging-study-picker')) studyPickerOpen(false);
  });
  app.dialog.addEventListener('keydown', event => {
    if (event.target.id !== 'img-study-search') return;
    const search = event.target, open = search.getAttribute('aria-expanded') === 'true';
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); studyPickerOpen(false); return; }
    if (event.key === 'Enter' || event.key === 'Tab') return acceptSearchResult(event, search, app.dialog.querySelector('#img-study-browser'));
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    if (!open && ['Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    if (!open) filterComposerStudies();
    const options = [...app.dialog.querySelectorAll('[data-img-study-pick]')];
    if (!options.length) return;
    const current = options.findIndex(item => item.id === search.getAttribute('aria-activedescendant'));
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : !open ? (event.key === 'ArrowUp' ? options.length - 1 : 0) : (current + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length;
    options.forEach((item, position) => item.classList.toggle('active', position === index));
    search.setAttribute('aria-activedescendant', options[index].id);
    options[index].scrollIntoView({ block: 'nearest' });
  });
  app.dialog.addEventListener('submit', event => { if (event.target.id === 'img-form') { event.preventDefault(); if (event.target.reportValidity()) submitComposer(); } });
  app.dialog.addEventListener('submit', event => {
    if (event.target.id !== 'img-cancel-form') return;
    event.preventDefault();
    const order = app.state.imagingOrders.find(item => item.id === event.target.dataset.id);
    if (order) app.saveChange(`imaging-orders/${encodeURIComponent(order.id)}/cancel`, { expectedVersion: order.version, reason: app.dialog.querySelector('#img-cancel-reason').value }, 'Imaging order cancelled.', { errorId: 'img-cancel-error' });
  });
}
export const showImagingOrder = id => showOrder(id);
