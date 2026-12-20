// Round 2 orders: the unified order catalogue, configurable order types, order sets and service orders
// (ECG, EEG, dialysis, wound nurse, social worker), consilia and the cross-type list of a patient's orders.
// Shared by the browser and the API.
import { immunologyTerms } from './immunology.js';
import { imagingChoices, serviceChoices, operationChoices } from './demo-catalogues.js';
import { foldTerm } from './reference-search.js';
import { textMatches } from './search.js';
import { recordText } from './i18n.js';
import { demoNow, getDemoNow, tallinnDate, tallinnTimeToISO, addDays, panels, labPackages, orderGroups, testLabels, cataloguePanel, catalogueTest, panelForAnalyte, bloodCountPanels, renalPair, tests, configuredTests, labGroupLabels, formulary } from './model.js';
import { imagingModalities, imagingHospitals, nuclearExams, imagingRegions, examsOf, studyTerms } from './radiology.js';
import { actualTime } from './lab-results.js';
import { referralSpecialties, referralLabel, externalInstitutions } from './referrals.js';
import { getStaffItems } from './staff.js';
import { departments, bedDepartments, getWardBeds } from './wards.js';
import { staff } from './care-teams.js';
import { clinicalRoles, isCareAssistant } from './permissions.js';
import { encounterDiagnoses } from './diagnoses.js';
import { icd10Name } from './icd10.js';
import { labCodeTerms, labTerms, labLoinc } from './lab-codes.js';

const fail = (status, message, details) => { throw Object.assign(new Error(message), { status, details }); };
const clean = (value, maximum, multiline = false) => typeof value === 'string' && value.trim() && value.length <= maximum && !(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(value) ? value.trim() : null;
export const listOf = value => String(value || '').split(';').map(item => item.trim()).filter(Boolean);

export const canOrderServices = user => ['doctor', 'resident'].includes(user?.role);
// SIM13 1N15: a nurse takes an ECG at once for chest pain (nurse-initiated under protocol) and records it on its own order.
// SIM17: a nurse also books an interpreter for a patient who needs one.
export const canOrderService = (user, service) => canOrderServices(user) || (user?.role === 'nurse' && (service?.label === 'ECG' || service?.id === 'services-interpreter'));
export const serviceFillers = ['Nurse', 'Doctor', 'Physiotherapist', 'Any clinician'];
const fillerRoles = { Nurse: ['nurse'], Doctor: ['doctor', 'resident'], Physiotherapist: ['physiotherapist'], 'Any clinician': ['doctor', 'resident', 'nurse', 'physiotherapist'] };
export const fillsService = (user, service) => Boolean(service) && (user?.baseRoles || [user?.role]).some(role => (fillerRoles[service.filler] || []).includes(role));
export const servicePriorities = ['Routine', 'Urgent'];
export const serviceSpecialties = ['Cardiology', 'Neurology', 'Nephrology', 'Endoscopy', 'Nursing', 'Social care', 'Rehabilitation', 'Internal medicine', 'Surgery'];
// The specialty rota whose members approve an order (referral specialties), or none.
export const approvalOptions = ['Not needed', ...referralSpecialties.map(item => item.label)];
export const approvalChainOf = service => listOf(service?.approvalChain || (service?.approval === 'Not needed' ? '' : service?.approval));
export const approversOf = (service, order = null) => referralSpecialties.find(item => item.label === (order?.approvalChain || approvalChainOf(service))[order?.approvals?.length || 0])?.memberIds || [];
// Synthetic local device results exercise data flow; no diagnostic interpretation is generated.
export const functionalDeviceResults = {
  'services-spirography': [['FEV1', 2.4, 'L'], ['FVC', 3.2, 'L'], ['FEV1/FVC', 75, '%']],
  'services-enmg': [['Motor conduction velocity', 52, 'm/s'], ['Distal latency', 3.6, 'ms']],
};
export const functionalMeasurements = order => functionalDeviceResults[order.serviceId] || (order.label === 'ECG' ? [['Ventricular rate', 74, '/min'], ['PR interval', 160, 'ms'], ['QRS duration', 90, 'ms'], ['QTc', 420, 'ms']] : null);
// A 12-lead ECG is recorded on completion: when it was taken, the rhythm, the ventricular rate and the interpretation.
export const isEcg = order => order?.label === 'ECG';
export const ecgRhythms = ['Sinus rhythm', 'Sinus tachycardia', 'Sinus bradycardia', 'Atrial fibrillation', 'Atrial flutter', 'Paced rhythm', 'Other rhythm'];
export function draftEcg(input, now = getDemoNow()) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['performedAt', 'rhythm', 'rate', 'interpretation'].includes(key))) fail(400, 'Record the ECG time, rhythm, rate and interpretation.');
  let performedAt;
  try { performedAt = actualTime(input.performedAt, now); } catch (error) { fail(400, error.message); }
  if (!ecgRhythms.includes(input.rhythm)) fail(400, 'Choose the ECG rhythm.');
  if (!Number.isInteger(input.rate) || input.rate < 15 || input.rate > 300) fail(400, 'Enter a ventricular rate of 15 to 300 per minute.');
  return { performedAt, rhythm: input.rhythm, rate: input.rate, interpretation: clean(input.interpretation, 2000, true) ?? fail(400, 'Enter the ECG interpretation (up to 2,000 characters).') };
}
// Transthoracic echocardiography is reported on completion like the ECG: time, left ventricular ejection fraction, findings and conclusion.
export const isEcho = order => order?.serviceId === 'services-echo';
export function draftEcho(input, now = getDemoNow()) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['performedAt', 'lvef', 'findings', 'conclusion'].includes(key))) fail(400, 'Record the echocardiography time, ejection fraction and conclusion.');
  let performedAt;
  try { performedAt = actualTime(input.performedAt, now); } catch (error) { fail(400, error.message); }
  if (!Number.isInteger(input.lvef) || input.lvef < 5 || input.lvef > 90) fail(400, 'Enter a left ventricular ejection fraction of 5 to 90 %.');
  const findings = input.findings === undefined || input.findings === '' ? null : clean(input.findings, 4000, true) ?? fail(400, 'Findings can contain up to 4,000 characters.');
  return { performedAt, lvef: input.lvef, findings, conclusion: clean(input.conclusion, 2000, true) ?? fail(400, 'Enter the echocardiography conclusion (up to 2,000 characters).') };
}
// SIM12 4X2: a procedure (gastroscopy, port removal) is completed with its protocol: end time, operator, anaesthesia or
// sedation, a specimen sent for histology (the server orders it) and a device inserted or removed. Start is the time performed.
export const isProcedure = order => order?.specialty === 'Endoscopy' || ['imaging-us-pleural', 'imaging-ct-biopsy', 'imaging-port-insertion', 'imaging-port-removal'].includes(order?.studyId);
// Locally scheduled procedures have their own calendar even with the national registry enabled.
export const isProcedureStudy = item => isProcedure({ specialty: item.specialty || item.unit, studyId: item.id });
export const procedureQuestion = 'Anticoagulant or antiplatelet medicine in use';
export const reportedMedicine = 'Reported medicine';
export const reportedDoseTime = 'Reported last dose at';
const procedureFields = [
  { id: 'procedure-antithrombotic', label: procedureQuestion, type: 'Yes/No', required: 'Yes' },
  { id: 'procedure-medicine', label: reportedMedicine, type: 'Text', required: 'No' },
  { id: 'procedure-dose-at', label: reportedDoseTime, type: 'Time', required: 'No' },
];
export const hasFastingCheck = order => order.specialty === 'Endoscopy' &&
  ['services-gastroscopy', 'services-colonoscopy', 'tk-7551', 'tk-7558', 'tk-7597'].includes(order.serviceId);
export const sedationLevels = ['None', 'Local anaesthesia', 'Conscious sedation', 'Deep sedation', 'General anaesthesia'];
export function draftProcedureProtocol(input, startAt, now = getDemoNow()) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['endAt', 'operator', 'sedation', 'specimen', 'device'].includes(key))) fail(400, 'Check the procedure protocol.');
  const optional = value => value === undefined || value === '' ? null : clean(value, 120) ?? fail(400, 'The specimen and the device can contain up to 120 characters.');
  let endAt = null;
  if (input.endAt !== undefined && input.endAt !== '') { try { endAt = actualTime(input.endAt, now, startAt); } catch (error) { fail(400, error.message); } }
  if (!sedationLevels.includes(input.sedation)) fail(400, 'Choose the anaesthesia or sedation.');
  const operator = clean(input.operator, 120) ?? fail(400, 'Enter the operator.'), specimen = optional(input.specimen), device = optional(input.device);
  return { ...(endAt ? { endAt } : {}), operator, sedation: input.sedation, ...(specimen ? { specimen } : {}), ...(device ? { device } : {}) };
}
// Other names an order is searched by.
const searchTerms = {
  Gastroscopy: ['Gastroskoopia', 'Upper endoscopy', 'UJD02'],
  Colonoscopy: ['Koloskoopia', 'Kolonoskoopia', 'Coloscopy', 'UJF32'],
  ECG: ['EKG', 'Electrocardiogram', 'Electrocardiography', '12-lead ECG'], 'Transthoracic echocardiography': ['Echo', 'TTE', 'Echocardiogram', 'Cardiac ultrasound', 'Ehhokardiograafia'], groupscreen: ['G&S', 'Type and screen', 'Blood group', 'Crossmatch', 'Ristsobivus', 'Sobivusproov'],
  cordgroup: ['Cord blood', 'Nabaväädiveri', 'DAT', 'Coombs', 'Direct antiglobulin test', 'Otsene antiglobuliintest', 'Newborn blood group', 'Vastsündinu veregrupp'],
  // SIM12 2R6/0O4: blood gas and tumour markers by their ward names, in English and Estonian.
  gas: ['ABG', 'VBG', 'Blood gases', 'Arterial blood gas', 'Venous blood gas', 'Veregaas', 'Veregaasid', 'Happe-aluse', 'Astrup', 'Lactate', 'Laktaat'], cea: ['Tumour marker', 'Kasvajamarker', 'Tuumorimarker'], ca199: ['Tumour marker', 'Kasvajamarker', 'Tuumorimarker', 'CA19-9'],
  // F83/F106, F110: bedside glucose and single electrolytes by their ward names and symbols.
  pocglucose: ['CBG', 'Capillary glucose', 'Blood sugar', 'BM', 'Fingerprick glucose', 'Glucometer', 'Veresuhkur'], glucose: ['Blood sugar', 'Veresuhkur'],
  magnesium: ['Mg'], phosphate: ['PO4', 'Phos'], calcium: ['Ca'],
  // Kidney failure and peritoneal dialysis.
  pth: ['Parathormone', 'iPTH', 'Parathormoon'], ferritin: ['Iron studies', 'Ferritiin'], tsat: ['Iron studies', 'Transferrin saturation', 'Transferriini küllastus'],
  vancomycin: ['Vanco', 'Trough', 'Drug level', 'TDM', 'Vankomütsiin'],
  gentamicin: ['Genta', 'Trough', 'Drug level', 'TDM', 'Gentamütsiin', 'Gentamitsiin'],
  pdwbc: ['Dialysate', 'Effluent', 'PD fluid', 'Peritonitis', 'Dialüsaat'], pdneut: ['Dialysate', 'Effluent', 'PD fluid', 'Peritonitis', 'Dialüsaat'],
  fluab: ['Gripp', 'Gripi PCR', 'Influenza', 'Flu', 'Ninaneelu'],
  pdgram: ['Dialysate', 'Effluent', 'PD fluid', 'Gram', 'Dialüsaat'], pdculture: ['Dialysate', 'Effluent', 'PD fluid', 'Peritonitis', 'Dialüsaat', 'Külv'],
  // SIM13 2C6: catheter procedures by their common names and spellings.
  'coronary-angio': ['Coronarography', 'Koronarograafia', 'Koronaarangiograafia', 'Cath lab', 'Südame kateteriseerimine'], pci: ['PCI', 'Angioplasty', 'Stenting', 'Koronarograafia', 'Koronaarangioplastika', 'Stentimine', 'PTCA'],
  'cerebral-thrombectomy': ['Thrombectomy', 'Trombektoomia', 'Stroke', 'Insult', 'EVT'],
  // SIM17 2n: the bedside chest drain (procedure and service order) by its ward names.
  'chest-drain': ['Drain', 'Dreen', 'Drenaaž', 'Pleuradrenaaž', 'Pleuradreen', 'Rindkere dreen', 'Torakostoomia', 'Thoracostomy'], 'Chest drain insertion': ['Drain', 'Dreen', 'Drenaaž', 'Pleuradrenaaž', 'Pleuradreen', 'Rindkere dreen', 'Torakostoomia', 'Thoracostomy'],
  // SIM14 0O7/2N2: Estonian ward names and spellings.
  bloodculture: ['Blood cultures', 'Verekülv', 'Verekultuur', 'Hemokultuur', 'Kultuur', 'Külv', 'Sepsis'], culture: ['Kultuur', 'Külv', 'Bakteriaalne külv'],
  alt: ['ALAT', 'GPT', 'Alaniinaminotransferaas', 'Transaminaas'], ast: ['ASAT', 'GOT', 'Aspartaat', 'Aspartaataminotransferaas', 'Transaminaas'], cdiff: ['C. diff', 'C. difficile', 'Clostridium difficile', 'CDT', 'Stool toxin', 'Väljaheide'] };
export const labSearchTerms = id => [...(searchTerms[id] || []), ...(immunologyTerms[id] || []), ...labTerms(id)];
// Short queries otherwise match unrelated registry names such as HbA1c.
export const panelQuery = query => /^(?:hb|wbc|cbc|egfr)$/i.test(query.trim());
export const labOrderLabel = item => item === renalPair ? 'Creatinine (serum/plasma) + eGFR' : item.label;
// Searching an analyte, abbreviation or identifier offers its containing panels.
export const panelSearchTerms = panel => [
  ...(searchTerms[panel.id] || []),
  ...labCodeTerms(panel.code),
  ...(panel === renalPair ? ['kreatiniin', 'seerumi kreatiniin', 'plasma kreatiniin', 'glomerulaarfiltratsioon', '62238-1', 'CKD-EPI', 'Crea', 'S-Crea', 'P-Crea', 'S,P-Crea', 'eGFR'] : []),
  ...(bloodCountPanels.includes(panel) ? ['hemogramm', 'haemogram', 'hemoglobin', 'hemoglobiin', 'leukotsüüdid'] : []),
  ...(panel.shortLabel ? [panel.shortLabel, panel.code,
    ...panel.testIds.flatMap(id => [tests[id].label, tests[id].shortLabel, labLoinc[id], ...labSearchTerms(id)])].filter(Boolean) : []),
];
const bilingualLabTerms = values => values.filter(Boolean).flatMap(value => [value, recordText(value, 'et')]).map(foldTerm);
export function searchLabChoices(items, query) {
  const phrase = foldTerm(query).trim().replace(/\s+/g, ' ');
  return items.flatMap(item => {
    const names = bilingualLabTerms([labOrderLabel(item), item.label, item.shortLabel]);
    const terms = bilingualLabTerms(item.testIds ? panelSearchTerms(item) : labSearchTerms(item.id));
    if (!textMatches([...names, ...terms, ...bilingualLabTerms([item.specimen])], phrase)) return [];
    const rank = names.includes(phrase) ? 0 : terms.includes(phrase) ? 1 : names.some(name => name.startsWith(phrase)) ? 2 : 3;
    return [{ item, rank }];
  }).sort((a, b) => a.rank - b.rank).map(({ item }) => item);
}
export const monitoringKind = id => ({ 'services-weight-monitor': 'weight', 'services-urine-monitor': 'urine' })[id] || null;
export const monitoringHours = id => monitoringKind(id) === 'urine' ? [1, 2, 4, 6, 12] : monitoringKind(id) ? [6, 12] : [];
export const closedServiceStatuses = ['Done', 'Cancelled', 'Declined'];
// Performing units: Radiology for imaging studies; a service's specialty is its unit.
export const studyUnits = ['Radiology', ...serviceSpecialties];
export const allStudiesForm = unit => `${unit} · all studies`;
// Requested (or Awaiting approval) → Accepted → configured intermediate statuses → Done; Declined / Cancelled end it.
export const serviceStatuses = config => ['Awaiting approval', 'Requested', 'Accepted', ...config.statuses.map(item => item.label), ...closedServiceStatuses];
const wardLabels = () => bedDepartments().filter(item => !item.emergency).flatMap(item => item.wards.map(ward => ward.label));

// ---- Configurable catalogues (edited like the operating room catalogues, validated by checkCatalogue) ----
const field = (id, label, more = {}) => ({ id, label, ...more });
const name = field('label', 'Name');
export const notificationEvents = ['Service order requested', 'Service order completed', 'Order cancelled', 'Bed booked', 'Consilium invitation', 'Order instructions', 'Laboratory order completed', 'Laboratory order rejected', 'Imaging report signed', 'Imaging order rejected', 'Order approval requested', 'Order approval recorded', 'Order approval declined'];
export function orderCatalogues(config) {
  const gap = field('gap', 'Minimum gap (min)', { number: [0, 1440], optional: true });
  return {
    rooms: { label: 'Procedure rooms', fields: [name, field('specialty', 'Default for specialty', { options: serviceSpecialties, optional: true }), gap] },
    services: { label: 'Service orders', fields: [name, field('specialty', 'Specialty', { options: serviceSpecialties }), field('roomId', 'Procedure room', { options: (config.rooms || []).map(room => room.id), optional: true }), field('filler', 'Performed by', { options: serviceFillers }), field('minutes', 'Duration (min)', { number: [5, 480] }), field('approval', 'Approval', { options: approvalOptions }), field('approvalChain', 'Approval chain', { list: true, optional: true }), field('instructions', 'Instructions', { list: true, optional: true })] },
    imaging: { label: 'Imaging studies', fields: [name, field('modality', 'Modality', { options: imagingModalities.map(item => item.label) }), field('approvalChain', 'Approval chain', { list: true, optional: true }), field('minutes', 'Duration (min)', { number: [5, 480] })] },
    imagingSites: { label: 'Hospital imaging availability (demo)', fields: [field('label', 'Hospital', { options: imagingHospitals.map(item => item.label) }), field('modalities', 'Available modalities', { list: true, pattern: /^(Radiograph|Ultrasound|CT|MRI|Nuclear medicine)$/ }),
      field('portalHours', 'Partner booking hours (Mon–Fri, 08:00-16:00)', { optional: true, pattern: /^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/ })] },
    machines: { label: 'Imaging machines', fields: [name, field('modality', 'Modality', { options: imagingModalities.map(item => item.label) }), field('fieldStrength', 'Field strength (optional)', { optional: true }), gap] },
    // The questions of an order form; for a study they are its prerequisites, asked of one study or of every study of a unit.
    fields: { label: 'Order form fields', fields: [name, field('form', 'Form', { options: ['All service orders', 'Consultation', 'MDT decision', 'Aftercare', ...studyUnits.map(allStudiesForm), ...config.services.map(item => item.label), ...config.imaging.map(item => item.label)] }), field('type', 'Type', { options: ['Text', 'Number', 'Yes/No'] }), field('required', 'Required', { options: ['Yes', 'No'] })] },
    medicationOrders: { label: 'Medication orders in sets', fields: [name, field('drugId', 'Drug', { options: formulary.map(item => item.id) }), field('dose', 'Dose'), field('route', 'Route', { options: [...new Set(formulary.flatMap(item => item.products.map(product => product.route)))] }), field('frequency', 'Frequency', { options: [...new Set(formulary.flatMap(item => item.products.flatMap(product => product.frequencies)))] })] },
    nursingOrders: { label: 'Nursing orders in sets', fields: [name, field('body', 'Instructions'), field('hours', 'Hours after the start', { number: [0, 48] }), field('priority', 'Priority', { options: ['Normal', 'High', 'Low'] }), field('repeat', 'Repeat (for example 15 min ×4; 30 min ×2)', { list: true, optional: true, pattern: /^\d{1,3} (min|h) ×\d{1,2}$/ }), field('scoreId', 'Score recorded at each check (score ID, for example puncture)', { optional: true, pattern: /^[a-z0-9-]{1,40}$/ })] },
    sets: { label: 'Order sets', fields: [name, field('items', 'Orders', { list: true }), field('dayOffset', 'Days after the start date', { number: [0, 60] }), field('bedNights', 'Bed nights', { number: [0, 14] }), field('ward', 'Ward', { options: ['None', ...wardLabels()] })] },
    statuses: { label: 'Service order statuses', fields: [name] },
    reasons: { label: 'Rejection reasons', fields: [name] },
    instructions: { label: 'Order instructions', fields: [field('label', 'Order', { options: instructionTargets(config) }), field('text', 'Instructions', { list: true })] },
    notifications: { label: 'Notification rules', fields: [field('label', 'Event', { options: notificationEvents }), field('channel', 'Channel', { options: ['SMS', 'E-mail'] }), field('recipient', 'Recipient', { options: ['Patient', 'Requester', 'Participants', 'Ward'] }), field('active', 'Active', { options: ['Yes', 'No'] }), field('text', 'Message')] },
    forms: { label: 'Information and consent forms', fields: [name, field('kind', 'Type', { options: ['Consent', 'Information', 'Leaflet'] }), field('text', 'Text', { list: true }), field('signer', 'Signed by', { options: ['Patient', 'Patient or representative', 'Not signed'] })] },
    bedProfiles: { label: 'Bed profiles', fields: [name, field('sex', 'Sex', { options: ['Any', 'Female', 'Male'] }), field('ages', 'Ages', { options: ['All ages', 'Adults', 'Children'] }), field('isolation', 'Isolation room', { options: ['Yes', 'No'] }), field('alert', 'Alert', { optional: true })] },
    beds: { label: 'Bed profile assignments', fields: [field('label', 'Bed', { options: allBedLabels() }), field('profile', 'Bed profile', { options: config.bedProfiles.map(item => item.label) })] },
  };
}
// Who edits which catalogue: bed catalogues also department heads (checked per bed elsewhere), the rest administrators.
export const bedCatalogueKeys = ['bedProfiles', 'beds'];
const instructionTargets = config => [...panels.map(item => item.label), ...new Set([...imagingModalities, ...config.imaging].map(item => item.label)), ...nuclearExams.map(item => item.label)];
// shortcut: bed labels come from the fixed ward fixtures; extend when beds become a stored resource.
export const allBedLabels = () => departments.filter(item => !item.emergency).flatMap(item => item.wards.flatMap(ward => getWardBeds(ward.id, []).map(bed => `${ward.label} · ${bed.label}`)));

let seq = 0;
const seed = (key, rows) => rows.map(row => ({ id: `${key}-seed-${++seq}`, ...row }));
export const defaultOrderConfig = {
  nationalStudies: true,
  // Synthetic teaching configuration; these are not verified real-world hospital capabilities.
  imagingSites: [
    { id: 'imaging-site-central', portalHours: '08:00-16:00', label: 'Taara Regional Hospital', modalities: 'Radiograph; Ultrasound; CT; MRI; Nuclear medicine' },
    { id: 'imaging-site-lakeside', portalHours: '08:00-16:00', label: 'Uku General Hospital', modalities: 'Radiograph; Ultrasound; CT' },
    { id: 'imaging-site-north-coast', portalHours: '08:00-16:00', label: 'Ilmarine General Hospital', modalities: 'Radiograph; Ultrasound; CT' },
    { id: 'imaging-site-harbour-rehab', portalHours: '08:00-16:00', label: 'Koit General Hospital', modalities: 'Radiograph; Ultrasound' },
  ],
  rooms: [{ id: 'room-endoscopy', label: 'Endoscopy room', specialty: 'Endoscopy', gap: 0 }],
  machines: [
    { id: 'machine-xr', label: 'Radiograph 1', modality: 'Radiograph', fieldStrength: '' },
    { id: 'machine-us', label: 'Ultrasound 1', modality: 'Ultrasound', fieldStrength: '' },
    { id: 'machine-ct', label: 'CT 1', modality: 'CT', fieldStrength: '' },
    { id: 'machine-mr-15', label: 'MRI 1.5 T', modality: 'MRI', fieldStrength: '1.5 T' },
    { id: 'machine-mr-3', label: 'MRI 3 T', modality: 'MRI', fieldStrength: '3 T' },
    { id: 'machine-nm', label: 'Nuclear medicine 1', modality: 'Nuclear medicine', fieldStrength: '' },
  ],
  services: seed('services', [
    { label: 'ECG', specialty: 'Cardiology', filler: 'Nurse', minutes: 15, approval: 'Not needed', instructions: 'Remove metal jewellery from the chest; Rest lying down for 5 minutes before the recording' },
    { label: 'EEG', specialty: 'Neurology', filler: 'Doctor', minutes: 60, approval: 'Not needed', approvalChain: 'Internal medicine; Cardiology', instructions: 'Wash hair the evening before, no hair products; Take usual medicines unless told otherwise' },
    { label: 'Haemodialysis', specialty: 'Nephrology', filler: 'Nurse', minutes: 240, approval: 'Not needed', instructions: 'Weigh the patient before and after the session; Do not use the access arm for blood pressure' },
    { label: 'Wound nurse consultation', specialty: 'Nursing', filler: 'Nurse', minutes: 30, approval: 'Not needed', instructions: '' },
    { label: 'Social worker consultation', specialty: 'Social care', filler: 'Any clinician', minutes: 45, approval: 'Not needed', instructions: '' },
  ]).concat([
    // Later seeds carry their own id, so the numbered ids above stay as they were stored.
    { id: 'services-spirography', label: 'Spirography', specialty: 'Internal medicine', filler: 'Any clinician', minutes: 30, approval: 'Not needed', instructions: '' },
    { id: 'services-enmg', label: 'Electroneuromyography', specialty: 'Neurology', filler: 'Doctor', minutes: 45, approval: 'Not needed', instructions: '' },
    { id: 'services-weight-monitor', label: 'Daily weighing', specialty: 'Nursing', filler: 'Nurse', minutes: 5, approval: 'Not needed', instructions: '' },
    { id: 'services-urine-monitor', label: 'Urine output monitoring', specialty: 'Nursing', filler: 'Nurse', minutes: 5, approval: 'Not needed', instructions: '' },
    { id: 'services-gastroscopy', label: 'Gastroscopy', specialty: 'Endoscopy', filler: 'Doctor', minutes: 30, approval: 'Not needed', instructions: 'Nothing to eat for 6 hours and nothing to drink for 2 hours before the procedure; Arrange an escort home after sedation' },
    { id: 'services-colonoscopy', label: 'Colonoscopy', specialty: 'Endoscopy', filler: 'Doctor', minutes: 60, approval: 'Not needed', instructions: 'Bowel preparation as instructed the day before; Clear fluids only on the day of the procedure; Arrange an escort home after sedation' },
    { id: 'services-echo', label: 'Transthoracic echocardiography', specialty: 'Cardiology', filler: 'Doctor', minutes: 30, approval: 'Not needed', instructions: '' },
    // SIM16: physiotherapy sessions are ordered (and repeated) like any service; the physiotherapist's worklist fills them.
    { id: 'services-physio-session', label: 'Physiotherapy session', specialty: 'Rehabilitation', filler: 'Physiotherapist', minutes: 30, approval: 'Not needed', instructions: '' },
    { id: 'services-chest-physio', label: 'Chest physiotherapy', specialty: 'Rehabilitation', filler: 'Physiotherapist', minutes: 30, approval: 'Not needed', instructions: '' },
    // SIM17: a bedside chest drain is a coded procedure (NCSP in or-icu.js seedConfig.services, billed in admin.js); a nurse books an interpreter.
    { id: 'services-chest-drain', label: 'Chest drain insertion', specialty: 'Surgery', filler: 'Doctor', minutes: 30, approval: 'Not needed', instructions: '' },
    { id: 'services-interpreter', label: 'Interpreter', specialty: 'Social care', filler: 'Any clinician', minutes: 30, approval: 'Not needed', instructions: 'Book a phone or video interpreter for the agreed time; Note the interpreter in the record' },
  ]),
  imaging: [['xr', 'Radiograph', 10], ['us', 'Ultrasound', 20], ['ct', 'CT', 20], ['mr', 'MRI', 40], ['nm', 'Nuclear medicine', 60]].map(([id, label, minutes]) => ({ id: `imaging-${id}`, label, modality: label, minutes }))
    .concat([{ id: 'imaging-us-pleural', label: 'Ultrasound-guided pleural puncture', modality: 'Ultrasound', minutes: 45 }, { id: 'imaging-pet-ct', label: 'PET-CT', modality: 'Nuclear medicine', minutes: 60, approvalChain: 'Internal medicine; Cardiology' }, { id: 'imaging-ct-biopsy', label: 'CT-guided biopsy', modality: 'CT', minutes: 60 }, { id: 'imaging-cta-legs', label: 'Lower-limb CT angiography', modality: 'CT', minutes: 30 }, { id: 'imaging-cta-head-neck', label: 'Head and neck CT angiography', modality: 'CT', minutes: 20 }, { id: 'imaging-xr-hip', label: 'Hip radiograph', modality: 'Radiograph', minutes: 10 },
      // SIM17 2b: the trauma team's whole-body CT, in the sample catalogue too.
      { id: 'imaging-ct-trauma', label: 'Whole-body trauma CT', modality: 'CT', minutes: 20 },
      // SIM12 4W1: interventional radiology line procedures, on the radiologists' worklist like any imaging order.
      { id: 'imaging-port-insertion', label: 'Implanted port insertion', modality: 'Ultrasound', minutes: 60 }, { id: 'imaging-port-removal', label: 'Implanted port or central venous catheter removal', modality: 'Ultrasound', minutes: 45 }]),
  fields: seed('fields', [
    { label: 'Dialysis access', form: 'Haemodialysis', type: 'Text', required: 'Yes' },
    { label: 'Wound location', form: 'Wound nurse consultation', type: 'Text', required: 'Yes' },
    { label: 'Mobility and transport needs', form: 'All service orders', type: 'Text', required: 'No' },
    { label: 'Interpreter needed', form: 'Consultation', type: 'Yes/No', required: 'No' },
  ]).concat([
    // NK1: the haemodialysis prescription travels with the order to the dialysis nurse.
    ...[['hd-hours', 'Session length (h)', 'Number'], ['hd-qb', 'Blood flow (mL/min)', 'Number'], ['hd-k', 'Dialysate potassium (mmol/L)', 'Number'], ['hd-ca', 'Dialysate calcium (mmol/L)', 'Number'], ['hd-na', 'Dialysate sodium (mmol/L)', 'Number'],
      ['hd-uf', 'Ultrafiltration goal (mL)', 'Number'], ['hd-dry', 'Target (dry) weight (kg)', 'Number'], ['hd-anticoagulation', 'Anticoagulation', 'Text']].map(([id, label, type]) => ({ id: `fields-${id}`, label, form: 'Haemodialysis', type, required: 'No' })),
    { id: 'fields-mdt-service', label: 'Responsible clinical service', form: 'MDT decision', type: 'Text', required: 'Yes' },
    // SIM16: a care home outside the hospital confirms the place by phone; the aftercare request records who and when.
    { id: 'fields-aftercare-contact', label: 'Care home contact', form: 'Aftercare', type: 'Text', required: 'No' },
    { id: 'fields-aftercare-confirmed', label: 'Place confirmed on', form: 'Aftercare', type: 'Text', required: 'No' },
    { id: 'fields-interpreter-language', label: 'Language and how (phone, video or on site)', form: 'Interpreter', type: 'Text', required: 'Yes' },
    { id: 'fields-endoscopy-allergy', label: 'Allergy to sedatives, latex or local anaesthetics', form: 'Endoscopy · all studies', type: 'Text', required: 'No' },
    ...['Pacemaker or ICD', 'Other implants', 'Metal fragments', 'Claustrophobia', 'Pregnancy possible'].map((label, index) => ({ id: `fields-mri-safety-${index}`, label, form: 'MRI', type: 'Yes/No', required: index < 4 ? 'Yes' : 'No' })),
    { id: 'fields-radiology-transport', label: 'Arrives on a bed or in a wheelchair', form: 'Radiology · all studies', type: 'Yes/No', required: 'No' },
    // SIM16: a portable radiograph is taken at the bedside (an isolated or immobile patient); the worklist row says so.
    { id: 'fields-radiology-portable', label: 'Portable (bedside) examination', form: 'Radiograph', type: 'Yes/No', required: 'No' },
  ]),
  medicationOrders: [],
  nursingOrders: [
    { id: 'nursing-puncture', label: 'Post-procedure puncture site checks', body: 'Follow the signed procedure instructions; document findings and escalate complications.', hours: 0, priority: 'High', repeat: '15 min ×4; 30 min ×2', scoreId: 'puncture' },
    { id: 'nursing-bedrest', label: 'Post-procedure bed rest', body: 'Confirm duration and mobilisation instructions with the procedure doctor.', hours: 0, priority: 'Normal' },
  ],
  sets: seed('sets', [
    { label: 'Elective surgery work-up', items: 'Full blood count; Renal panel; Coagulation screen; ECG', dayOffset: 0, bedNights: 2, ward: 'Ward 3A' },
    { label: 'Dialysis start', items: 'Renal panel; Electrolytes; Haemodialysis', dayOffset: 1, bedNights: 0, ward: 'None' },
  ]).concat([
    { id: 'sets-post-pci', label: 'Post-procedure care (demo)', items: 'Post-procedure puncture site checks; Post-procedure bed rest; Renal panel +24 h', dayOffset: 0, bedNights: 0, ward: 'None' },
    { id: 'sets-sepsis', label: 'Sepsis', items: 'Blood culture ×2; Lactate; C-reactive protein; Full blood count; Renal panel; Radiograph · Chest', dayOffset: 0, bedNights: 0, ward: 'None' },
    // F16: the standard emergency department admission bloods.
    { id: 'sets-ed-bloods', label: 'ED bloods', items: 'Full blood count; Renal panel; Glucose; C-reactive protein; Coagulation screen; Group & screen', dayOffset: 0, bedNights: 0, ward: 'None' },
    // SIM14 2O7: severe pre-eclampsia and HELLP work-up in one step.
    { id: 'sets-preeclampsia', label: 'Pre-eclampsia and HELLP', items: 'Full blood count; Renal panel; Uric acid; Liver panel; Lactate dehydrogenase; Coagulation screen; Urine protein/creatinine ratio; Group & screen', dayOffset: 0, bedNights: 0, ward: 'None' },
    { id: 'sets-acs', label: 'Acute coronary syndrome', items: 'High-sensitivity troponin T; High-sensitivity troponin T +1 h; ECG; Full blood count; Renal panel; Coagulation screen; Radiograph · Chest', dayOffset: 0, bedNights: 0, ward: 'None' },
  ]),
  statuses: seed('statuses', [{ label: 'Scheduled' }, { label: 'In progress' }]),
  reasons: seed('reasons', [{ label: 'Duplicate order' }, { label: 'Not indicated' }, { label: 'Patient not available' }, { label: 'Patient declined' }, { label: 'Sample unsuitable (haemolysed)' }]),
  instructions: seed('instructions', [
    { label: 'Liver panel', text: 'Fasting for 8 hours before the sample is preferred' },
    { label: 'CT', text: 'Check kidney function before iodinated contrast; Nothing to eat for 4 hours before a contrast study' },
  ]),
  notifications: seed('notifications', [
    { label: 'Service order requested', channel: 'SMS', recipient: 'Patient', active: 'Yes', text: '{patient}: {service} is planned for {time}.' },
    { label: 'Service order completed', channel: 'E-mail', recipient: 'Requester', active: 'Yes', text: '{service} for {patient} is done.' },
    { label: 'Order cancelled', channel: 'E-mail', recipient: 'Requester', active: 'Yes', text: '{service} for {patient} was cancelled.' },
    { label: 'Bed booked', channel: 'SMS', recipient: 'Patient', active: 'Yes', text: '{patient}: a bed is booked in {ward} from {time}.' },
    { label: 'Consilium invitation', channel: 'E-mail', recipient: 'Participants', active: 'Yes', text: 'Consilium for {patient} on {time}.' },
    { label: 'Order instructions', channel: 'E-mail', recipient: 'Patient', active: 'Yes', text: 'Instructions for {service}.' },
  ]).concat([
    ...['Order approval requested', 'Order approval recorded', 'Order approval declined'].flatMap((label, index) => ['Requester', 'Participants'].map(recipient => ({ id: `notifications-approval-${index}-${recipient}`, label, channel: 'E-mail', recipient, active: 'Yes', text: '{patient}: {service} - ' + label }))),
    // Laboratory and imaging events; the ward recipient is the patient's ward (its nurses' shared address).
    { id: 'notifications-lab-completed', label: 'Laboratory order completed', channel: 'E-mail', recipient: 'Requester', active: 'Yes', text: 'Results of {service} for {patient} are released.' },
    { id: 'notifications-lab-rejected', label: 'Laboratory order rejected', channel: 'E-mail', recipient: 'Ward', active: 'Yes', text: '{patient}: {service} was rejected by the laboratory ({reason}). Collect a new sample.' },
    { id: 'notifications-imaging-signed', label: 'Imaging report signed', channel: 'E-mail', recipient: 'Requester', active: 'Yes', text: 'The report of {service} for {patient} is signed.' },
    { id: 'notifications-imaging-rejected', label: 'Imaging order rejected', channel: 'E-mail', recipient: 'Requester', active: 'Yes', text: '{service} for {patient} was rejected by radiology: {reason}.' },
  ]),
  forms: seed('forms', [
    // SIM17: worded so that a parent or representative can sign it for the patient (the relation is recorded with the signature).
    { label: 'General consent to a procedure', kind: 'Consent', text: 'I, the undersigned, as the patient or on behalf of {patient} ({code}), have been told about the planned procedure, its benefits, risks and alternatives; I have been able to ask questions; I consent to the procedure', signer: 'Patient or representative' },
    { label: 'MRI safety questionnaire and consent', kind: 'Consent', text: 'I have no pacemaker, metal implant or metal fragments in my body; I have told staff about any pregnancy; I consent to the MRI examination', signer: 'Patient' },
    { label: 'Health declaration', kind: 'Information', text: 'I have declared my current medicines and allergies truthfully; I will tell staff if my health changes', signer: 'Patient' },
    { label: 'Receipt of belongings', kind: 'Information', text: 'The hospital has received my belongings for safekeeping; They will be returned on discharge', signer: 'Patient or representative' },
    { label: 'Appointment leaflet', kind: 'Leaflet', text: 'Dear {patient}; Your appointment: {appointment}; Place: {place}; Please bring your identity document and a list of your medicines', signer: 'Not signed' },
  // Added with fixed ids so the numbered seed ids after them stay the same.
  ]).concat([
    { id: 'forms-refusal-of-treatment', label: 'Refusal of treatment', kind: 'Consent', text: 'I, {patient} ({code}), refuse the proposed treatment; The doctor has explained the treatment, its benefits and the consequences of refusing it; I know that I can change my decision at any time', signer: 'Patient or representative' },
    { id: 'forms-home-abdominal-pain', label: 'Home instructions: abdominal pain', kind: 'Leaflet', text: 'Dear {patient}; Rest and drink plenty of fluids; Take paracetamol for pain as instructed; Come back at once if the pain gets worse, you vomit blood, have black stools or a fever over 38 °C; See your family doctor in 2–3 days if you are not better', signer: 'Not signed' },
    { id: 'forms-home-head-injury', label: 'Home instructions: minor head injury', kind: 'Leaflet', text: 'Dear {patient}; An adult should stay with you for the next 24 hours; Do not drink alcohol, drive or do sport until you feel well; Come back at once if you have a worsening headache, repeated vomiting, drowsiness, confusion, weakness or a fit', signer: 'Not signed' },
    { id: 'forms-home-wound-care', label: 'Home instructions: wound care', kind: 'Leaflet', text: 'Dear {patient}; Keep the dressing clean and dry for 48 hours; Stitches come out at your family doctor’s practice in 7–10 days; Come back if the wound becomes red, hot, swollen or discharges pus, or if you get a fever', signer: 'Not signed' },
    { id: 'forms-discharge-instructions', label: 'Discharge instructions and medication plan', kind: 'Leaflet', text: 'Dear {patient}; Medicines: {medications}; Warning signs: [clinician to complete]; Contacts: [clinician to complete]; Follow-up: [clinician to complete]', signer: 'Not signed' },
    { id: 'forms-stay-confirmation', label: 'Confirmation of hospital stay', kind: 'Information', text: 'Confirmation of hospital stay for the patient’s insurer; We confirm that {patient}, born {dob}, identity {code}, was treated as an inpatient from {admission} to {discharge}; Diagnoses: {diagnosis}; Issued on {date}', signer: 'Not signed' },
    // SIM17: a child's school certificate and plaster-cast leaflet; the doctor fills in the [bracketed] dates before issuing.
    { id: 'forms-school-certificate', label: 'Certificate for school', kind: 'Information', text: 'Certificate for school; {patient}, born {dob}, was treated at the hospital from {admission} to {discharge}; Absent from school from [date] to [date] for health reasons; Exempt from physical education until [date]; Issued on {date}', signer: 'Not signed' },
    { id: 'forms-home-plaster-care', label: 'Home instructions: plaster cast', kind: 'Leaflet', text: 'Dear {patient}; Keep the plaster dry and do not push anything under it; Keep the arm or leg raised for the first 2–3 days and move the fingers or toes often; Come back at once if the fingers or toes become numb, blue, cold or swollen, if the pain gets worse or the plaster feels tight, cracks or gets wet; Fracture clinic: {appointment}, {place}', signer: 'Not signed' },
    // SIM17: fitness to fly after a pneumothorax; the doctor fills in the [bracketed] date and conditions before issuing.
    { id: 'forms-fit-to-fly', label: 'Fitness to fly certificate', kind: 'Information', text: 'Fitness to fly certificate; We confirm that {patient}, born {dob}, identity {code}, was treated at the hospital from {admission} to {discharge}; Diagnoses: {diagnosis}; Not fit to fly before [date]; Travel by ferry, car or train is allowed [with an escort]; Conditions for flying after that date: [escort, oxygen, seating]; Issued on {date}', signer: 'Not signed' },
    // SIM17 V1: a generic certificate (fitness to fly, travel, work or study); the addressee and the valid-until date are asked separately.
    // For the employer: the stay and the incapacity dates, never the diagnosis (the e-sick-leave certificate carries that for the insurance fund).
    { id: 'forms-employer-certificate', label: 'Certificate for employer', kind: 'Information', text: 'Certificate for employer; {patient}, born {dob}, was treated at the hospital from {admission} to {discharge}; Unable to work from [date] to [date]; Issued on {date}', signer: 'Not signed' },
    { id: 'forms-medical-certificate', label: 'Medical certificate', kind: 'Information', text: 'Medical certificate; {patient}, born {dob}, identity {code}; [Statement: the doctor’s medical opinion]; Issued on {date}', signer: 'Not signed' },
  ]),
  bedProfiles: seed('bedProfiles', [
    { label: 'General', sex: 'Any', ages: 'All ages', isolation: 'No', alert: '' },
    { label: 'Isolation room', sex: 'Any', ages: 'All ages', isolation: 'Yes', alert: 'Single room with its own toilet. Contact precautions: gown and gloves' },
    { label: 'Monitored bed', sex: 'Any', ages: 'All ages', isolation: 'No', alert: 'Telemetry monitoring available' },
    { label: 'Monitored isolation cubicle', sex: 'Any', ages: 'All ages', isolation: 'Yes', alert: 'Single monitored cubicle. Contact precautions: gown and gloves' },
    { label: 'Women’s room', sex: 'Female', ages: 'Adults', isolation: 'No', alert: '' },
    { label: 'Men’s room', sex: 'Male', ages: 'Adults', isolation: 'No', alert: '' },
    { label: 'Paediatric', sex: 'Any', ages: 'Children', isolation: 'No', alert: 'Parent may stay overnight' },
    { label: 'Closed psychiatric ward', sex: 'Any', ages: 'Adults', isolation: 'No', alert: 'Ligature-safe room, locked ward' },
  ]),
  beds: seed('beds', [
    { label: 'Ward 4B · Bed 13', profile: 'Isolation room' }, { label: 'Ward 4A · Bed 21', profile: 'Isolation room' }, { label: 'Ward 3A · Bed 1', profile: 'Isolation room' }, { label: 'Ward 4B · Bed 15', profile: 'Monitored bed' },
    { label: 'Ward 4A · Bed 25', profile: 'Men’s room' }, { label: 'Ward 3A · Bed 3', profile: 'Women’s room' }, { label: 'Ward 3A · Bed 5', profile: 'Paediatric' },
    // Wave 8: an MRSA patient needing ICU had no isolation-capable ICU bed; Bed 4 is the single cubicle.
    ...['1', '2', '3', '4'].map(number => ({ label: `ICU · Bed ${number}`, profile: number === '4' ? 'Monitored isolation cubicle' : 'Monitored bed' })),
    ...['1', '2', '3', '4', '5', '6'].map(number => ({ label: `Paediatric ward · Bed ${number}`, profile: 'Paediatric' })),
    ...['1', '2', '3', '4', '5', '6', '7', '8'].map(number => ({ label: `Psychiatric ward · Bed ${number}`, profile: 'Closed psychiatric ward' })),
  ]),
};
export const orderConfigKeys = Object.keys(defaultOrderConfig).filter(key => key !== 'nationalStudies');

// ---- Configured form fields ----
export const formFields = (config, form, all = false) => config.fields.filter(item => item.form === form || (all && item.form === 'All service orders'));
// Values typed by the field type; required fields must be filled. Returns only filled fields.
export function checkFieldValues(input, definitions) {
  if (input === undefined || input === null) input = {};
  if (typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !definitions.some(item => item.label === key))) fail(400, 'The request contains an unsupported field.');
  const result = {};
  for (const definition of definitions) {
    const value = input[definition.label];
    const empty = value === undefined || value === null || value === '';
    if (empty) { if (definition.required === 'Yes') fail(400, `Fill in the required field “${definition.label}”.`); continue; }
    const valid = definition.type === 'Number' ? Number.isFinite(value) : definition.type === 'Yes/No' ? typeof value === 'boolean' : Boolean(clean(value, 200));
    if (!valid) fail(400, `Check the field “${definition.label}”.`);
    result[definition.label] = typeof value === 'string' ? value.trim() : value;
  }
  if (definitions.some(item => item.id === 'procedure-antithrombotic') && (result[reportedMedicine] || result[reportedDoseTime])) {
    if (!result[procedureQuestion] || !result[reportedMedicine] || !result[reportedDoseTime]) fail(400, 'For a reported dose, select Yes and enter both the medicine and the time.');
    let at;
    try { at = tallinnTimeToISO(result[reportedDoseTime]); } catch { fail(400, 'Enter a valid last dose time.'); }
    if (Date.parse(at) > Date.parse(getDemoNow())) fail(400, 'The last dose cannot be in the future.');
  }
  return result;
}

// ---- Study scheduling: the performing unit opens time slots per day; an order takes a free time or waits "without a time" ----
// A study is an imaging study or a service. book: { config, slots, serviceOrders, imagingOrders }, the workspace under its own keys.
function serviceRoom(config, item) {
  if (monitoringKind(item.id)) return null;
  return config.rooms?.find(room => item.roomId ? room.id === item.roomId : room.specialty && room.specialty === item.specialty);
}
export const studiesOf = config => [
  ...imagingChoices(config).map(item => ({ ...item, kind: 'imaging', unit: 'Radiology', approvalChain: item.approvalChain || '' })),
  ...serviceChoices(config).map(item => ({ id: item.id, kind: 'service', label: item.label, unit: item.specialty, roomId: serviceRoom(config, item)?.id, minutes: item.minutes, filler: item.filler })),
];
export const bookOf = data => ({ config: data.orderConfig, slots: data.studySlots, serviceOrders: data.serviceOrders, imagingOrders: data.imagingOrders, imagingReports: data.imagingReports, staffUpdates: data.staffUpdates, busy: data.studyBusy });
// The study of an imaging order; an order from before the study list falls back to the first study of its modality.
export const imagingStudyOf = (config, order) => studiesOf(config).find(item => item.kind === 'imaging' && (order.studyId ? item.id === order.studyId : item.modality === imagingModalities.find(entry => entry.id === order.modality)?.label)) || null;
export function imagingAvailableAt(config, study, hospitalId) {
  const hospital = imagingHospitals.find(item => item.id === hospitalId);
  if (!hospital || !study?.modality || (study.kind && study.kind !== 'imaging')) return false;
  const site = (config.imagingSites ?? defaultOrderConfig.imagingSites).find(item => item.label === hospital.label);
  return Boolean(site && listOf(site.modalities).includes(study.modality));
}
export const imagingHospitalsFor = (config, study) => imagingHospitals.filter(hospital => imagingAvailableAt(config, study, hospital.id));
export const machinesOf = (config, study) => study?.kind === 'imaging' ? (config?.machines ?? defaultOrderConfig.machines).filter(machine => machine.modality === study.modality) : [];
export const machineOf = (config, study, id) => id ? machinesOf(config, study).find(machine => machine.id === id) || null : machinesOf(config, study)[0] || null;
export function checkStudyMachine(study, id, config) {
  if (study?.kind !== 'imaging') {
    if (id) fail(400, 'Only imaging studies use a machine.');
    return null;
  }
  if (id !== undefined && id !== null && typeof id !== 'string') fail(400, 'Choose a compatible imaging machine.');
  const machine = machineOf(config, study, id);
  if (!machine) fail(400, 'Choose a compatible imaging machine.');
  return machine.id;
}
// Prerequisites: the configured questions of the study, of every study of its unit and, for a service, of every service order.
export function prerequisites(config, study) {
  const fields = config.fields.filter(item => item.form === study.label || item.form === allStudiesForm(study.unit) || (study.kind === 'imaging' && study.modality === 'MRI' && item.form === 'MRI') || (study.kind === 'service' && item.form === 'All service orders'));
  if (!isProcedureStudy(study)) return fields;
  // Saved catalogues may still contain the original endoscopy and CT biopsy questions.
  return [...procedureFields, ...fields.filter(item => item.label !== 'Anticoagulation in use before the biopsy' && !procedureFields.some(field => field.label === item.label))];
}
// The performing side opens time slots and schedules orders: radiology staff in their workspace, for a service the staff role that performs it.
export const performsStudy = (user, workspace, study) => Boolean(study) && (study.kind === 'imaging' ? workspace === 'radiology' && (user?.baseRoles || [user?.role]).includes('radiologist') : workspace === 'clinician' && fillsService(user, study));
// Besides administrators, the performing side keeps its own study list and prerequisites: radiology staff the imaging studies and
// their questions, a department head the services and theirs. `changed` are the rows a save adds, alters or removes.
// shortcut: any department head edits every service; scope per unit when performing units get their own rosters.
export function configuresStudies(user, workspace, key, config, changed = []) {
  const radiology = performsStudy(user, workspace, { kind: 'imaging' }), head = workspace === 'clinician' && Boolean(user?.headOf);
  if (key === 'imaging' || key === 'machines') return radiology;
  if (key === 'services' || key === 'rooms') return head;
  const forms = radiology ? [allStudiesForm('Radiology'), ...config.imaging.map(item => item.label)] : ['All service orders', ...serviceSpecialties.map(allStudiesForm), ...config.services.map(item => item.label)];
  return key === 'fields' && (radiology || head) && changed.every(item => forms.includes(item.form));
}

// Open orders of a study with their time (null: without a time).
export function studyOrders(study, book, machineId = null) {
  if (study.kind !== 'imaging') return book.serviceOrders.filter(item => item.serviceId === study.id && !closedServiceStatuses.includes(item.status)).map(item => ({ kind: 'service', id: item.id, at: item.plannedAt, order: item }));
  if (machineId && !machinesOf(book.config, study).some(machine => machine.id === machineId)) return [];
  const closed = new Set([...(book.imagingReports || []).filter(item => ['Released', 'Amended'].includes(item.status)).map(item => item.imagingOrderId), ...(book.staffUpdates || []).filter(item => ['Released', 'Cancelled'].includes(item.status)).map(item => item.id)]);
  return book.imagingOrders.filter(item => {
    if (item.destinationId || item.status !== 'ordered' || closed.has(item.id) || closed.has(`event:${item.patientId}:imaging-${item.id}`)) return false;
    if (!machineId && item.studyId) return item.studyId === study.id;
    const bookedStudy = imagingStudyOf(book.config, item);
    return machineId ? (item.machineId ? item.machineId === machineId : bookedStudy?.modality === study.modality) : bookedStudy?.id === study.id;
  }).map(item => ({ kind: 'imaging', id: item.id, at: item.scheduledAt, minutes: item.minutes ?? imagingStudyOf(book.config, item)?.minutes, order: item }));
}
const clockPattern = /^([01]\d|2[0-3]):[0-5]\d$/, minutesOf = clock => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
// Seeded opening hours so the demo calendar is not empty: every seeded study, 08:00–16:00 for `days` days from `from`. A saved row with the same id replaces its seed.
export const openingSeed = (from, days) => Array.from({ length: days }, (_, day) => addDays(from, day)).flatMap(date => [
  ...studiesOf({ ...defaultOrderConfig, nationalStudies: false }).map(study => ({ id: `SLOT-${study.id}-${date}`, studyId: study.id, date, from: '08:00', to: '16:00', status: 'Open' })),
  ...defaultOrderConfig.rooms.map(room => ({ id: `SLOT-${room.id}-${date}`, roomId: room.id, date, from: '08:00', to: '16:00', status: 'Open' })),
  ...defaultOrderConfig.machines.map(machine => ({ id: `SLOT-${machine.id}-${date}`, studyId: defaultOrderConfig.imaging.find(study => study.modality === machine.modality).id, machineId: machine.id, date, from: '08:00', to: '16:00', status: 'Open' })),
]);
export const seedSlots = openingSeed(tallinnDate(demoNow), 14);
// SIM12 0O23/1G3: the demo clock moves on, so the server also opens the seeded hours for the coming weeks of the current demo date.
export const seedSlotsAround = now => [...new Map([...seedSlots, ...openingSeed(tallinnDate(now), 42)].map(row => [row.id, row])).values()];
function dayRows(study, date, slots, machineId) {
  const legacy = studyHoursRows(slots, { studyId: study.id, date });
  const resource = machineId || study.roomId ? studyHoursRows(slots, { machineId, roomId: study.roomId, date }) : [];
  // A saved study restriction still applies. Untouched demo hours must not cap an extra room opening.
  const custom = legacy.some(row => row.status !== 'Open' || row.id !== 'SLOT-' + study.id + '-' + date);
  // Preserve explicit openings from study-only calendars until a room day has been saved.
  const inheritStudy = !resource.length && (!study.roomId || custom);
  return { primary: inheritStudy ? legacy : resource, constraint: resource.length && custom ? legacy : [] };
}
export function blockedHours(study, date, slots, machineId = null) {
  const { primary, constraint } = dayRows(study, date, slots, machineId);
  return [...primary, ...constraint].filter(row => row.status === 'Blocked');
}
export function openingHours(study, date, slots, machineId = null) {
  const { primary, constraint } = dayRows(study, date, slots, machineId);
  const open = rows => rows.filter(item => item.status === 'Open');
  let intervals = open(primary);
  if (constraint.length) intervals = intervals.flatMap(period => open(constraint).map(row => ({ from: [period.from, row.from].sort().at(-1), to: [period.to, row.to].sort()[0] })).filter(row => row.from < row.to));
  for (const block of [...primary, ...constraint].filter(row => row.status === 'Blocked')) {
    intervals = intervals.flatMap(row => row.to <= block.from || block.to <= row.from ? [row] : [
      ...(row.from < block.from ? [{ from: row.from, to: block.from }] : []),
      ...(block.to < row.to ? [{ from: block.to, to: row.to }] : []),
    ]);
  }
  return intervals.map(({ from, to }) => ({ from, to })).sort((a, b) => a.from.localeCompare(b.from)).reduce((result, row) => {
    const previous = result.at(-1);
    if (previous && row.from <= previous.to) previous.to = [previous.to, row.to].sort().at(-1);
    else result.push(row);
    return result;
  }, []);
}
// Start times the open slots of a study give on one day, every five minutes, with the whole duration inside an opening.
export function slotTimes(study, date, slots, machineId = null) {
  const intervals = openingHours(study, date, slots, machineId);
  if (!intervals.length) return [];
  // Resolve the day once. On a Tallinn clock-change day validate each local start separately.
  const midnight = Date.parse(tallinnTimeToISO(date + 'T00:00'));
  const regular = Date.parse(tallinnTimeToISO(date + 'T23:59')) - midnight === 1439 * 60000;
  return intervals.flatMap(item => {
    const times = [];
    for (let minute = Math.ceil(minutesOf(item.from) / 5) * 5; minute + study.minutes <= minutesOf(item.to); minute += 5) {
      if (regular) times.push(new Date(midnight + minute * 60000).toISOString());
      else {
        const clock = String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
        try { times.push(tallinnTimeToISO(date + 'T' + clock)); } catch {} // skipped or ambiguous local time
      }
    }
    return times;
  }).sort();
}
export function studyResource(study, config, machineId) {
  return study.kind === 'imaging' ? machineOf(config, study, machineId) : config?.rooms?.find(room => room.id === study.roomId);
}
// The client receives masked reservations for the whole room, including charts it cannot open.
export function studyOccupancy(study, book, except = null, machineId = null) {
  const machine = study.kind === 'imaging' && machineOf(book.config, study, machineId);
  const occupied = book.busy ?? (machine ? studyOrders(study, book, machine.id) : (book.serviceOrders || [])
    .filter(order => !closedServiceStatuses.includes(order.status))
    .map(order => ({ id: order.id, studyId: order.serviceId, at: order.plannedAt, order })));
  let catalogue;
  return occupied.flatMap(item => {
    if (!item.at || item.id === except || item.destinationId || item.order?.destinationId || (item.kind && item.kind !== study.kind)) return [];
    const id = item.studyId || item.order?.studyId;
    const source = () => id === study.id ? study : (catalogue ??= new Map(studiesOf(book.config).map(row => [row.id, row]))).get(id);
    if (machine) {
      const booked = item.machineId || item.order?.machineId;
      if (booked ? booked !== machine.id : !item.order && source()?.modality !== study.modality) return [];
    } else if (study.roomId) {
      const roomId = item.roomId === undefined ? source()?.roomId : item.roomId;
      if (roomId !== study.roomId) return [];
    } else if (id !== study.id) return [];
    const minutes = item.minutes ?? item.order?.minutes ?? source()?.minutes ?? study.minutes;
    return [{ ...item, minutes, start: Date.parse(item.at) }];
  });
}
function fitsBetweenBookings(study, book, except, machineId) {
  const gap = Number(studyResource(study, book.config, machineId)?.gap || 0) * 60000;
  const taken = studyOccupancy(study, book, except, machineId);
  return time => {
    const at = Date.parse(time);
    return !taken.some(({ start, minutes }) => start < at + study.minutes * 60000 + gap && at < start + minutes * 60000 + gap);
  };
}
export function freeTimes(study, date, book, except = null, machineId = null) {
  const machine = study.kind === 'imaging' ? machineOf(book.config, study, machineId) : null;
  if (study.kind === 'imaging' && !machine) return [];
  const now = Date.parse(getDemoNow()), fits = fitsBetweenBookings(study, book, except, machine?.id);
  return slotTimes(study, date, book.slots, machine?.id).filter(time => Date.parse(time) >= now && fits(time));
}
// Agreed urgent times can be outside normal opening hours, but cannot override a reservation or block.
// queue: an as-soon-as-possible examination joins the worklist, so other bookings do not block it; blocked hours still do.
export function checkUrgentCapacity(study, time, book, machineId = null, queue = false) {
  const start = Date.parse(time), end = start + study.minutes * 60000;
  for (const date of new Set([tallinnDate(start), tallinnDate(end)])) {
    if (blockedHours(study, date, book.slots, machineId).some(row => start < Date.parse(tallinnTimeToISO(date + 'T' + row.to)) && end > Date.parse(tallinnTimeToISO(date + 'T' + row.from)))) fail(409, 'This time is blocked.');
  }
  if (!queue && !fitsBetweenBookings(study, book, null, machineId)(time)) fail(409, 'This time is already booked or has passed. Choose a free time.');
}
// The time of an order: a free time of its study, or null for "without a time" (the performing unit schedules it).
export function checkStudyTime(study, value, book, except = null, machineId = null) {
  if (value === null) return null;
  if (monitoringKind(study.id)) { const at = Date.parse(value); if (!Number.isFinite(at) || at < Date.parse(getDemoNow()) || at > Date.parse(getDemoNow()) + 90 * 86400000) fail(400, 'Choose a monitoring time within the next 90 days.'); return new Date(at).toISOString(); }
  const selectedMachine = study.kind === 'imaging' ? checkStudyMachine(study, machineId, book.config) : null;
  const at = typeof value === 'string' ? Date.parse(value) : NaN, time = Number.isFinite(at) ? new Date(at).toISOString() : '';
  if (!time || !slotTimes(study, tallinnDate(at), book.slots, selectedMachine).includes(time)) fail(400, 'Choose a free time from the calendar or order without a time.');
  if (!freeTimes(study, tallinnDate(at), book, except, selectedMachine).includes(time)) fail(409, 'This time is already booked or has passed. Choose a free time.');
  return time;
}
// Validates the hours a performing unit opens for a study on one day.
export function checkSlot(input, book, blocked = false) {
  const roomId = input?.roomId;
  if (roomId !== undefined && (input.studyId !== undefined || input.machineId !== undefined || !book.config.rooms?.some(room => room.id === roomId))) fail(400, 'Choose a procedure room.');
  const study = studiesOf(book.config).find(item => item.id === input?.studyId), today = tallinnDate(getDemoNow());
  if ((!study && input?.studyId !== undefined) || (!study && !roomId && input?.machineId === undefined)) fail(400, 'Choose a study from the list.');
  if (input.machineId !== undefined && (typeof input.machineId !== 'string' || !input.machineId)) fail(400, 'Choose a compatible imaging machine.');
  const machineId = input.machineId === undefined ? null : study ? checkStudyMachine(study, input.machineId, book.config) : (book.config.machines ?? defaultOrderConfig.machines).find(machine => machine.id === input.machineId)?.id;
  if (!study && !roomId && !machineId) fail(400, 'Choose a compatible imaging machine.');
  if (typeof input.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date + 'T00:00:00Z')) || addDays(input.date, 0) !== input.date || input.date < today || input.date > addDays(today, 90)) fail(400, 'Choose a day within the next 90 days.');
  const flexible = machineId || roomId || blocked;
  if (![input.from, input.to].every(clock => typeof clock === 'string' && clockPattern.test(clock)) || minutesOf(input.to) - minutesOf(input.from) < (flexible ? 1 : study.minutes)) fail(400, flexible ? 'Enter the hours as HH:MM, with the end after the start.' : 'Enter the hours as HH:MM, with room for at least one study.');
  if (studyHoursRows(book.slots, input).some(item => item.status === 'Open' && minutesOf(item.from) < minutesOf(input.to) && minutesOf(input.from) < minutesOf(item.to))) fail(409, blocked || roomId ? 'These intervals overlap.' : machineId ? 'These hours overlap time slots already open for this machine.' : 'These hours overlap time slots already open for this study.');
  return { ...(roomId ? { roomId } : {}), ...(study ? { studyId: study.id } : {}), ...(machineId ? { machineId } : {}), date: input.date, from: input.from, to: input.to, status: 'Open' };
}

export function studyHoursRows(slots, target) {
  const rows = slots.filter(slot => slot.date === target.date && (target.roomId ? slot.roomId === target.roomId : target.machineId ? slot.machineId === target.machineId : !slot.roomId && !slot.machineId && slot.studyId === target.studyId));
  // Materialise the default service day on demand instead of shipping thousands of slots per snapshot.
  const id = 'SLOT-' + target.studyId + '-' + target.date;
  if (!target.machineId && target.studyId?.startsWith('tk-') && !rows.some(row => row.id === id) && slots.some(slot => slot.date === target.date && slot.id?.startsWith('SLOT-services-'))) {
    return [{ id, studyId: target.studyId, date: target.date, from: '08:00', to: '16:00', status: 'Open' }, ...rows];
  }
  return rows;
}
export function openSlotById(slots, id) {
  const match = /^SLOT-(tk-\w+)-(\d{4}-\d{2}-\d{2})$/.exec(id);
  const rows = match ? studyHoursRows(slots, { studyId: match[1], date: match[2] }) : slots;
  return rows.find(slot => slot.id === id && slot.status === 'Open');
}
export function studyHoursVersion(slots, target) {
  const rows = studyHoursRows(slots, target).map(({ id, from, to, status }) => [id, from, to, status]).sort((a, b) => a[0].localeCompare(b[0], 'en'));
  let version = 14695981039346656037n;
  for (const character of JSON.stringify(rows)) version = BigInt.asUintN(64, (version ^ BigInt(character.charCodeAt(0))) * 1099511628211n);
  return version.toString(16);
}
export function checkStudyHours(input, book) {
  const { from, to, status, ...target } = checkSlot({ ...(input.roomId === undefined ? {} : { roomId: input.roomId }), ...(input.machineId === undefined ? {} : { machineId: input.machineId }), ...(input.studyId === undefined ? {} : { studyId: input.studyId }), date: input.date, from: '00:00', to: '23:59' }, { ...book, slots: [] });
  function intervals(periods, blocked) {
    if (!Array.isArray(periods) || periods.length > 24) fail(400, 'Save up to 24 opening intervals for one day.');
    const checked = [];
    for (const period of periods) {
      if (!period || typeof period !== 'object' || Array.isArray(period) || Object.keys(period).some(key => !['from', 'to'].includes(key))) fail(400, 'Enter a start and end time for each opening interval.');
      checked.push(checkSlot({ ...target, ...period }, { ...book, slots: checked }, blocked));
    }
    return checked.map(({ from, to }) => ({ from, to })).sort((a, b) => a.from.localeCompare(b.from));
  }
  return { ...target, periods: intervals(input.periods, false), blocks: intervals(input.blocks === undefined ? [] : input.blocks, true) };
}

// ---- Service orders ----
export function urgentTime(value, now = getDemoNow()) {
  const at = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(at) || at < Date.parse(now) - 60000 || at > Date.parse(now) + 7 * 86400000) fail(400, 'Choose the time of the urgent order from now to 7 days ahead.');
  return new Date(at).toISOString();
}
// Times on the chosen weekdays (1 = Monday … 7 = Sunday) at the Tallinn clock time of `start`, `start` first: a Mon/Wed/Fri series.
export function weekdayTimes(start, weekdays, count) {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(start));
  const times = [new Date(Date.parse(start)).toISOString()];
  for (let offset = 1; times.length < count && offset <= 7 * count; offset++) {
    const date = addDays(tallinnDate(start), offset);
    if (weekdays.includes(new Date(date + 'T12:00:00Z').getUTCDay() || 7)) times.push(new Date(Date.parse(tallinnTimeToISO(`${date}T${clock}`))).toISOString());
  }
  return times;
}
export const validWeekdays = value => Array.isArray(value) && value.length > 0 && new Set(value).size === value.length && value.every(day => Number.isInteger(day) && day >= 1 && day <= 7);
// Validates a new service order; repeats become one order per date (every N hours or days, or on chosen weekdays). A repeat whose time is not free on its day waits without a time.
// An urgent order without a time is done as soon as possible: it is planned for now, outside the bookable slots.
export function draftServiceOrders(input, { record, book }) {
  const config = book.config, service = serviceChoices(config).find(item => item.id === input.serviceId);
  if (!service) fail(400, 'Choose a service from the catalogue.');
  const study = studiesOf(config).find(item => item.id === service.id);
  if (!record.encounters.some(item => item.id === input.encounterId)) fail(400, 'Choose an encounter belonging to this patient.');
  if (!servicePriorities.includes(input.priority)) fail(400, 'Choose a priority.');
  const asap = input.priority === 'Urgent' && input.plannedAt === null && !monitoringKind(service.id);
  // SIM12 2R4: an urgent procedure may carry its agreed time (gastroscopy at 06:30) outside the bookable slots; it shows on the unit's day plan.
  const requested = typeof input.plannedAt === 'string' ? Date.parse(input.plannedAt) : NaN;
  const urgentAt = input.priority === 'Urgent' && Number.isFinite(requested) && !monitoringKind(service.id) && !slotTimes(study, tallinnDate(requested), book.slots).includes(new Date(requested).toISOString());
  const planned = asap ? new Date(Date.parse(getDemoNow())).toISOString() : urgentAt ? urgentTime(input.plannedAt) : checkStudyTime(study, input.plannedAt, book);
  if (urgentAt || asap) checkUrgentCapacity(study, planned, book);
  const note = input.note === undefined || input.note === null || input.note === '' ? null : clean(input.note, 1000, true) ?? fail(400, 'The note can have up to 1,000 characters.');
  const values = checkFieldValues(input.fields, prerequisites(config, study));
  const repeat = input.repeat ?? { count: 1, everyDays: 1 };
  const intervals = [...monitoringHours(service.id), 6, 12, 24, 48, 72, 168];
  if (!repeat || !Number.isInteger(repeat.count) || repeat.count < 1 || repeat.count > 10 || (repeat.weekdays !== undefined ? !validWeekdays(repeat.weekdays) || repeat.everyHours !== undefined || repeat.everyDays !== undefined : repeat.everyHours !== undefined ? !intervals.includes(repeat.everyHours) || repeat.everyDays !== undefined : !Number.isInteger(repeat.everyDays) || repeat.everyDays < 1 || repeat.everyDays > 7)) fail(400, 'Choose 1 to 10 orders and a valid repeat interval or weekdays.');
  if (repeat.weekdays && repeat.count > 1 && !planned) fail(400, 'Choose the time of the first order to repeat it on weekdays.');
  const weekly = repeat.weekdays && planned ? weekdayTimes(planned, repeat.weekdays, repeat.count) : null;
  let nextStart = 0;
  const spacing = (study.minutes + Number(studyResource(study, config)?.gap || 0)) * 60000;
  return Array.from({ length: repeat.count }, (_, index) => {
    const at = weekly ? weekly[index] : planned && index ? new Date(Date.parse(planned) + index * (repeat.everyHours ?? repeat.everyDays * 24) * 3600000).toISOString() : planned;
    const plannedAt = index && at && !monitoringKind(service.id) && (Date.parse(at) < nextStart || !freeTimes(study, tallinnDate(at), book).includes(at)) ? null : at;
    if (plannedAt) nextStart = Date.parse(plannedAt) + spacing;
    return { patientId: record.patient.id, encounterId: input.encounterId, serviceId: service.id, label: service.label, specialty: service.specialty, filler: service.filler, priority: input.priority, plannedAt, ...(asap && !index ? { asap: true } : {}), note, fields: values, approvalChain: approvalChainOf(service), approvals: [], status: approversOf(service).length ? 'Awaiting approval' : 'Requested', ...(repeat.count > 1 ? { repeat: { ...repeat, index: index + 1 } } : {}) };
  });
}

export function studyCatalogue(config) {
  const instructions = label => config.instructions.find(item => item.label === label)?.text || '';
  return [
    ...imagingChoices(config).map(item => ({ site: ['imaging-cta-legs', 'imaging-xr-hip'].includes(item.id) ? 'Lower limb' : item.site, procedure: isProcedureStudy(item), id: `imaging:${item.id}`, type: 'imaging', modality: item.modality, specialty: 'Radiology', group: isProcedureStudy(item) ? 'Interventional radiology' : 'Diagnostic imaging', label: item.label, open: { studyId: item.id }, instructions: instructions(item.label), terms: studyTerms(item) })),
    ...serviceChoices(config).map(item => ({ procedure: !item.id.startsWith('tk-') && isProcedureStudy(item), id: `service:${item.id}`, type: 'service', specialty: item.specialty, group: 'Services', label: item.label, open: { serviceId: item.id }, instructions: item.instructions || '', terms: searchTerms[item.label] || [] })),
  ];
}

export const cvcTerms = ['CVC insertion', 'CVC', 'CVK', 'TVK', 'Tsentraalveenikateetri paigaldamine', 'Tsentraalse veenikateetri paigaldamine'];

// ---- The unified catalogue: every orderable item with its type, specialty, group and the composer it opens ----
export function orderCatalogue(config, theatreServices = []) {
  const instructions = label => config.instructions.find(item => item.label === label)?.text || '';
  const nuclear = config.imaging.find(item => item.modality === 'Nuclear medicine');
  return [
    ...[...orderGroups, ...labPackages].filter(cataloguePanel).map(item => ({
      id: `lab:panel:${item.id}`, type: 'laboratory', specialty: 'Laboratory', label: labOrderLabel(item),
      group: item.shortLabel ? labGroupLabels[tests[item.testIds[0]].group] : 'Panels',
      open: panels.includes(item) ? { panelId: item.id } : { testIds: item.testIds },
      children: item.shortLabel ? item.tests : testLabels(item.testIds),
      instructions: instructions(item.label), terms: panelSearchTerms(item), ...(item.shortLabel ? { code: item.shortLabel } : {}),
    })),
    // SIM12 1D7: blood products are ordered (and crossmatched by the blood bank) from the medication chart's blood order.
    { id: 'blood:products', type: 'blood', specialty: 'Laboratory', group: 'Blood bank', label: 'Blood products (crossmatch and issue)', open: {}, instructions: '', terms: ['Crossmatch', 'Ristsobivus', 'Sobivusproov', 'Transfusion', 'Vereülekanne', 'Red cells', 'Erütrotsüüdid', 'Platelets', 'Trombotsüüdid', 'Plasma', 'Veretoode'] },
    // SIM17 2b-3: the massive transfusion protocol opens the medication chart's MTP activation.
    { id: 'blood:mtp', type: 'blood', specialty: 'Laboratory', group: 'Blood bank', label: 'Massive transfusion protocol', open: {}, instructions: '', terms: ['MTP', 'Massiivne transfusioon', 'Massiivse transfusiooni protokoll', 'Major haemorrhage', 'Massive bleeding', 'Massiivne verejooks'] },
    // SIM17 ORD-OBS: neuro observations and plaster checks open the nursing care plan with the matching problem.
    { id: 'nursing:neuro-obs', type: 'nursing', specialty: 'General nursing', group: 'General nursing', label: 'Neuro observations (GCS, pupils)', open: { diagnosisId: 'ND-NEURO' }, instructions: '', terms: ['GCS', 'Glasgow', 'Pupils', 'Pupillid', 'Neuroloogiline jälgimine', 'Neuro obs', 'Jälgimine'] },
    { id: 'nursing:cast-check', type: 'nursing', specialty: 'General nursing', group: 'General nursing', label: 'Plaster check', open: { diagnosisId: 'ND-CAST' }, instructions: '', terms: ['Kips', 'Kipsikontroll', 'Plaster', 'Cast', 'Jälgimine'] },
    // SIM17 ORD-DIET and ORD-DEVRM: the diet order and a planned device removal open their nursing forms.
    { id: 'nursing:diet', type: 'nursing', specialty: 'General nursing', group: 'General nursing', label: 'Diet order', open: {}, instructions: '', terms: ['Dieet', 'Diet', 'Toit', 'Toitumine', 'Kerge dieet', 'Light diet'] },
    { id: 'nursing:device-removal', type: 'nursing', specialty: 'General nursing', group: 'General nursing', label: 'Remove a line, drain or catheter', open: {}, instructions: '', terms: ['Dreen', 'Drenaaž', 'Dreeni eemaldamine', 'Kateetri eemaldamine', 'Eemaldamine', 'Remove drain'] },
    // Patient safety records open their specialty form; the order picker lists only those the user may start.
    { id: 'nursing:observation', type: 'nursing', specialty: 'General nursing', group: 'Patient safety', label: 'Enhanced observation', open: { specialtyKind: 'observation' }, instructions: '', terms: ['1:1', 'Pidev jälgimine', 'Tõhustatud jälgimine', 'Valvur', 'Sitter', 'Jälgija', 'Jälgimine', 'Constant observation'] },
    { id: 'nursing:restraint', type: 'nursing', specialty: 'General nursing', group: 'Patient safety', label: 'Restraint', open: { specialtyKind: 'restraint' }, instructions: '', terms: ['Ohjeldamine', 'Kinnihoidmine', 'Kinnipidamine', 'Fikseerimine', 'Eraldamine', 'Physical holding', 'Seclusion'] },
    { id: 'legal:involuntary', type: 'nursing', specialty: 'Psychiatry', group: 'Patient safety', label: 'Involuntary treatment', open: { specialtyKind: 'involuntary' }, instructions: '', terms: ['Tahtest olenematu ravi', 'Tahtevastane ravi', 'Sundravi', 'PsAS', 'Kohus', '48 h', 'Involuntary admission'] },
    { id: 'nursing:safety-plan', type: 'nursing', specialty: 'Psychiatry', group: 'Patient safety', label: 'Safety assessment and plan', open: { specialtyKind: 'safetyPlan' }, instructions: '', terms: ['Suitsiidirisk', 'Enesetapurisk', 'Ohutusplaan', 'Riskihinnang', 'Suicide risk', 'Safety plan'] },
    { id: 'nursing:leave', type: 'nursing', specialty: 'Psychiatry', group: 'Patient safety', label: 'Leave from the ward', open: { specialtyKind: 'leave' }, instructions: '', terms: ['Väljaluba', 'Väljaminek', 'Lubatud väljaminek', 'Puhkus', 'Escorted leave', 'Day leave'] },
    // A repeating score (e.g. CIWA-Ar every 4 hours) is an assigned assessment task.
    { id: 'nursing:recurring-assessment', type: 'nursing', specialty: 'General nursing', group: 'Scores', label: 'Recurring assessment', open: { task: true }, instructions: '', terms: ['Korduv hindamine', 'Skoor', 'Skaala', 'CIWA', 'CIWA-Ar', 'iga 4 h', 'Assessment task', 'Score'] },
    ...Object.values(configuredTests).filter(item => catalogueTest(item.id) && !panelForAnalyte(item.id)).map(item => ({ id: `lab:test:${item.id}`, type: 'laboratory', specialty: 'Laboratory', group: labGroupLabels[item.group], label: item.label, open: { testIds: [item.id] }, instructions: '', terms: [item.shortLabel, ...labSearchTerms(item.id)] })),
    ...studyCatalogue(config),
    ...(nuclear ? examsOf(nuclear) : []).map(item => ({ id: `imaging:nm:${item.id}`, type: 'imaging', modality: nuclear.modality, specialty: 'Radiology', group: 'Nuclear medicine', label: item.label, open: { studyId: nuclear.id, exam: item.id }, instructions: [item.preparation, instructions(item.label)].filter(Boolean).join('; ') })),
    ...referralSpecialties.map(item => ({ id: `consultation:${item.id}`, type: 'consultation', specialty: item.label, group: 'Consultations', label: `Consultation request · ${item.label}`, open: { target: `specialty:${item.id}` }, instructions: '' })),
    { id: 'consultation:colleague', type: 'consultation', specialty: 'Consultations', group: 'Consultations', label: 'Named colleague', open: { target: 'colleague' }, instructions: '' },
    { id: 'consultation:external', type: 'consultation', specialty: 'Consultations', group: 'Consultations', label: 'External consultation (demo)', open: { target: 'external' }, instructions: '' },
    ...externalInstitutions.map(item => ({ id: `consultation:external:${item.id}`, type: 'consultation', specialty: 'Consultations', group: 'Consultations', label: `Referral · ${item.label}`, open: { target: `external:${item.id}` }, instructions: '' })),
    { id: 'consilium', type: 'consilium', specialty: 'Multidisciplinary', group: 'Consilium', label: 'Consilium or tumour board', open: {}, instructions: '', terms: ['MDT', 'Multidisciplinary team meeting', 'Meeskonnakoosolek', 'Konsiilium', 'Discharge planning meeting', 'Väljakirjutamise koosolek'] },
    // SIM16 1b: the pharmacist's medication review is asked where the other consultations are (also Medicines → Interactions and dosing checks).
    { id: 'pharmacist-review', type: 'pharmacist-review', specialty: 'Pharmacy', group: 'Consilium', label: 'Request pharmacist review', open: {}, instructions: '', terms: ['Pharmacist', 'Proviisor', 'Farmatseut', 'Apteeker', 'Medication review', 'Ravimite ülevaatus'] },
    ...operationChoices(theatreServices).map(item => ({ id: `surgery:${item.id}`, type: 'surgery', specialty: 'Surgery', group: item.category, label: item.label, code: item.ncsp || item.hif, open: { serviceId: item.id }, instructions: '', terms: [item.ncsp, item.hif, item.english, ...(item.id === 'cvc' ? cvcTerms : []), ...(searchTerms[item.id] || [])].filter(Boolean) })),
    // Outpatient haemodialysis is booked on the dialysis stations' calendar, not as a service order.
    { id: 'appointment:dialysis-series', type: 'appointment', specialty: 'Nephrology', group: 'Appointments', label: 'Dialysis series (dialysis station sessions)', open: {}, instructions: '', terms: ['Haemodialysis', 'HD', 'Dialysis', 'Dialüüs', 'Hemodialüüs'] },
  ];
}
// The same sections drive the local picker and the national search before pagination.
export function orderSection(entry) {
  switch (entry.type) {
    case 'blood': case 'laboratory': return 'laboratory';
    case 'imaging': return 'radiology';
    case 'consultation': case 'consilium': case 'pharmacist-review': return 'consultations';
    case 'service':
      if (entry.specialty === 'Endoscopy') return 'endoscopy';
      if (/\bconsultation\b|konsultatsioon/i.test(entry.label)) return 'consultations';
      return 'services';
    case 'appointment': case 'nursing': case 'score': return 'services';
    case 'surgery': return 'surgery';
  }
}

// Presentation only. These groups do not determine scheduling or preparation.
const scopeGroups = new Map([
  ['Gastrointestinal endoscopy', ['services-gastroscopy', 'services-colonoscopy', ...[7547, 7551, 7556, 7558, 7560, 7562, 7566, 7567, 7568, 7571, 7573, 7583, 7584, 7588, 7589, 7590, 7597].map(code => 'tk-' + code)]],
  ['Airway endoscopy', [7320, 7321, 7336, 7545, 7555, 7559, 7591, 7592, 7593, 7594, 7599].map(code => 'tk-' + code)],
  ['Gynaecological endoscopy', ['tk-7549', 'tk-7550', 'tk-7563']],
].flatMap(([group, ids]) => ids.map(id => [id, group])));

export function orderBrowseGroup(entry) {
  if (entry.specialty === 'Endoscopy') return scopeGroups.get(entry.open.serviceId) || 'Other endoscopic procedures';
  if (entry.type === 'imaging') return entry.procedure ? 'Interventional radiology' : entry.modality;
  if (entry.type === 'surgery') return entry.group;
  return entry.specialty;
}

export const searchCatalogue = (entries, query, translate = value => value) => {
  const words = foldTerm(query || '').split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  const translated = new Map();
  function term(text) {
    if (!translated.has(text)) translated.set(text, foldTerm(text + '\n' + translate(text)));
    return translated.get(text);
  }
  // SIM17 ORD-RANK: a label (or its translation) equal to the query comes first, then labels that start with it; otherwise catalogue order.
  const phrase = words.join(' ');
  const rank = entry => {
    const names = term(entry.label).split('\n');
    if (names.includes(phrase)) return 0;
    if (entry.type === 'laboratory' && entry.terms?.some(value => term(value).split('\n').includes(phrase))) return 1;
    return names.some(name => name.startsWith(phrase)) ? 2 : 3;
  };
  return entries.filter(entry => {
    if (entry.type === 'laboratory' && words.length === 1 && panelQuery(words[0])) {
      return words[0] === 'egfr' ? entry.open.panelId === renalPair.id : bloodCountPanels.some(panel => panel.id === entry.open.panelId);
    }
    // Official labels and codes already carry the available languages. Only translate local fields.
    const national = /^(surgery|service|imaging):(tk|tehik|ncsp)-/.test(entry.id);
    const names = [entry.label, ...(entry.children || []), ...(entry.terms || [])];
    const text = [term(entry.specialty), term(entry.group), entry.site ? term(entry.site) : '', national ? foldTerm(names.join('\n')) : names.map(term).join('\n')].join('\n');
    return words.every(word => text.includes(word));
  }).map(entry => [rank(entry), entry]).sort((a, b) => a[0] - b[0]).map(([, entry]) => entry);
};

// Order sets name lab panels, single tests, imaging studies with a region ("Radiograph · Chest") and services from the catalogue;
// "×2" orders a test twice at once (blood cultures), "+1 h" an hour after the others. An unknown entry is refused when the set is saved.
// Minutes after the start for each check of a repeating nursing order: "15 min ×4; 30 min ×2" is 15, 30, 45, 60, 90, 120.
export function repeatOffsets(repeat) {
  const out = [];
  for (const part of listOf(repeat || '')) { const [, every, unit, times] = part.match(/^(\d{1,3}) (min|h) ×(\d{1,2})$/) || []; for (let index = 0; index < Number(times || 0); index++) out.push((out.at(-1) || 0) + Number(every) * (unit === 'h' ? 60 : 1)); }
  return out.length ? out : [0];
}
export function orderSetPlan(set, config) {
  return listOf(set.items).map(label => {
    const [, name, count = '1', hours = '0'] = label.match(/^(.*?)(?: ×([2-4]))?(?: \+(\d{1,2}) h)?$/);
    const panel = panels.find(item => item.label === name || item.shortLabel === name), test = !panel && Object.values(tests).find(item => !panelForAnalyte(item.id) && (item.label === name || item.shortLabel === name));
    const service = config.services.find(item => item.label === name), medication = config.medicationOrders?.find(item => item.label === name), nursing = config.nursingOrders?.find(item => item.label === name);
    if (medication) return { kind: 'medication', label, medication };
    if (nursing) return { kind: 'nursing', label, nursing };
    const region = imagingRegions.find(item => name.endsWith(` · ${item.label}`)), study = region && config.imaging.find(item => item.modality !== 'Nuclear medicine' && `${item.label} · ${region.label}` === name);
    const lab = panel ? { panelId: panel.id } : test ? { testIds: [test.id] } : null;
    if (!lab && !service && !study) fail(400, `“${label}” is not a laboratory panel, test, imaging study or service in the catalogue.`);
    if (!lab && (count !== '1' || hours !== '0')) fail(400, `“${label}”: repeats and later times are for laboratory tests only.`);
    return lab ? { kind: 'laboratory', ...lab, count: Number(count), hours: Number(hours), label }
      : study ? { kind: 'imaging', studyId: study.id, modality: imagingModalities.find(item => item.label === study.modality).id, region: region.id, label } : { kind: 'service', serviceId: service.id, label };
  });
}

export const orderSetStudies = (set, config) => orderSetPlan(set, config).flatMap(item => {
  const study = studiesOf(config).find(study => study.id === (item.serviceId || item.studyId));
  return study ? [{ ...study, setLabel: item.label }] : [];
});

// ---- One list of a patient's orders across every order type ----
// data: { records, orders, staffUpdates, imagingOrders, referrals, operations, appointments, serviceOrders, consilia, bedBookings }.
const labStatus = item => item?.status || 'Awaiting collection';
export function patientOrders(patientId, data) {
  const lab = getStaffItems({ role: 'laboratory', records: data.records, orders: data.orders, staffUpdates: data.staffUpdates });
  const imaging = getStaffItems({ role: 'radiology', records: data.records, orders: data.orders, staffUpdates: data.staffUpdates });
  const mine = list => (list || []).filter(item => item.patientId === patientId);
  const nameOf = id => staff.find(person => person.id === id)?.name || null;
  return [
    ...mine(data.orders).map(order => {
      const item = lab.find(entry => entry.orderId === order.id && entry.patientId === patientId), status = order.status === 'cancelled' ? 'Cancelled' : labStatus(item);
      return { kind: 'laboratory', id: order.id, label: order.label, labRoute: item?.labRoute || order.labRoute, performingLabId: item?.performingLabId, status, open: !['Released', 'Cancelled'].includes(status), time: order.scheduledAt, priority: order.priority === 'urgent' ? 'Urgent' : 'Routine', requester: order.requester || null, requesterId: order.requesterId || null, encounterId: order.encounterId, reason: item?.reason || order.cancelReason || null, staffItemId: item?.id, repeatOf: order.repeatOf || null, repeatedBy: order.repeatedBy || null };
    }),
    ...mine(data.imagingOrders).map(order => {
      const item = imaging.find(entry => entry.imagingOrderId === order.id), status = order.status === 'cancelled' ? 'Cancelled' : order.approvalState === 'Awaiting approval' ? order.approvalState : order.destinationId ? 'Ordered at another hospital' : item?.status || 'Scheduled';
      return { kind: 'imaging', id: order.id, label: order.label, status, open: ['Scheduled', 'Awaiting approval', 'Ordered at another hospital'].includes(status), time: order.scheduledAt || order.createdAt, untimed: !order.scheduledAt, priority: order.priority, requester: order.requester, requesterId: order.requesterId, encounterId: order.encounterId, accession: order.accession, reason: item?.reason || order.reason || null, staffItemId: item?.id, hospitalId: order.hospitalId, destinationId: order.destinationId, destination: imagingHospitals.find(item => item.id === order.destinationId)?.label, machineId: order.machineId, machineLabel: order.machineLabel, fieldStrength: order.fieldStrength, minutes: order.minutes };
    }),
    ...mine(data.referrals).map(item => ({ kind: 'consultation', id: item.id, label: referralLabel(item), status: item.status, open: ['Requested', 'Accepted'].includes(item.status), time: item.createdAt, priority: item.priority, requester: item.requester, requesterId: item.requesterId, encounterId: item.encounterId })),
    ...mine(data.operations).map(op => ({ kind: 'surgery', id: op.id, label: op.label, status: op.status, open: ['Requested', 'Approved', 'Scheduled'].includes(op.status), time: op.start || op.desiredDate || op.requestedAt, priority: op.priority, requester: op.requestedBy || null, requesterId: op.requestedById || null, encounterId: op.encounterId })),
    ...mine(data.appointments).map(item => ({ kind: 'appointment', id: item.id, label: item.visitType ? `Appointment · ${item.visitType}` : 'Appointment', status: item.status, open: item.status === 'Booked', time: item.start, priority: item.priority, requester: item.createdBy || null, requesterId: item.createdById || null, encounterId: item.encounterId })),
    ...mine(data.serviceOrders).map(item => ({ kind: 'service', id: item.id, label: item.label, status: item.status, open: !closedServiceStatuses.includes(item.status), time: item.plannedAt || item.createdAt, untimed: !item.plannedAt, priority: item.priority, requester: item.requester, requesterId: item.requesterId, encounterId: item.encounterId })),
    ...mine(data.consilia).map(item => ({ kind: 'consilium', id: item.id, label: 'Consilium or tumour board', status: item.status, open: item.status === 'Invited', time: item.at, priority: 'Routine', requester: item.requester, requesterId: item.requesterId, encounterId: item.encounterId, participants: item.participants.map(entry => nameOf(entry.id)) })),
    // SIM14 2O6: blood product orders (record.bloodOrders, server/ehr-medication.mjs) are orders too.
    ...mine((data.records || []).find(record => record.patient.id === patientId)?.bloodOrders).map(item => ({ kind: 'blood', id: item.id, label: `${item.product} · ×${item.units}`, status: item.status, open: !['Completed', 'Cancelled'].includes(item.status), time: item.neededAt, priority: item.urgency, requester: item.orderedBy, requesterId: item.orderedById, encounterId: item.encounterId })),
    ...mine(data.bedBookings).map(item => ({ kind: 'bed', id: item.id, label: `Bed booking · ${item.ward} · Bed ${item.bed}`, status: item.status, open: item.status === 'Booked', time: item.from, priority: 'Routine', requester: item.bookedBy, requesterId: item.bookedById, encounterId: null })),
  ].toSorted((a, b) => Number(b.open) - Number(a.open) || Date.parse(b.time) - Date.parse(a.time));
}
// SIM16: an MDT invites any clinical staff except the laboratory; convening and the decision stay with doctors (canAdmit).
// A care assistant cannot answer (server/ehr-support.mjs careAssistantRoute), so is not invited.
export const joinsConsilium = person => Boolean(person) && !isCareAssistant(person) && (person.baseRoles || [person.role]).some(role => role !== 'laboratory' && clinicalRoles.includes(role));
// The convener records the plan once every invitee has answered or the meeting time has come: who did not answer stays visible.
export const canRecordMdtDecision = (item, user, now) => item.requesterId === user?.id && (item.status === 'Completed' || (item.status === 'Invited' && Date.parse(item.at) <= Date.parse(now)));
export const orderKinds = ['laboratory', 'blood', 'imaging', 'consultation', 'surgery', 'appointment', 'service', 'consilium', 'bed'];
export const orderKindLabels = { laboratory: 'Laboratory', blood: 'Blood products', imaging: 'Imaging', consultation: 'Consultation', surgery: 'Surgery', appointment: 'Appointment', service: 'Service order', consilium: 'Consilium', bed: 'Bed booking' };

// Fills {placeholders} of a notification or form template.
export const fillTemplate = (text, values) => String(text).replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match);
// Record facts a form can use: {dob}, and {admission}, {discharge}, {diagnosis} and {ward} of the latest hospital stay.
export const latestInpatientStay = record => record.encounters.filter(item => item.type === 'Inpatient' && item.status !== 'Cancelled').toSorted((a, b) => Date.parse(b.start) - Date.parse(a.start))[0];
export function stayPlaceholders(record, language = 'en') {
  const stay = latestInpatientStay(record);
  const day = value => value ? tallinnDate(value).split('-').reverse().join('.') : '–';
  const diagnoses = stay ? encounterDiagnoses(record, stay.id).map(item => item.code + ' ' + icd10Name(item.code, language)).join(', ') : '';
  return { dob: day(record.patient.dob), admission: day(stay?.start), discharge: stay && stay.status !== 'Active' ? day(stay.end) : '–', diagnosis: diagnoses || '–', ward: stay?.location || '–' };
}
export const isoDay = instant => tallinnDate(instant);
