// W10 Operating room and intensive care: catalogues, surgery requests, the operation plan with resource conflicts,
// pre-anaesthesia assessment, timestamps, anaesthesia and recovery records, materials and the ICU (TISS-76) rules.
// Shared by the browser and the API. Device data comes from labelled demo generators, never from real devices.
import { tariffLinks } from './catalogue-data.js';
import { nationalOperations } from './demo-catalogues.js';
import { getDemoNow, tallinnDate, tallinnTimeToISO, addDays, isCurrentMedication, homeCourseEnded, sameMedicine, tests as labTests, infusionState, isInfusion, formulary, findAllergy, orderTestIds, emptyListText } from './model.js';
import { realAllergies } from './patient-case.js';
import { groupOf } from './medication-chart.js';
import { holidayOn, weekdayOf, isBooked } from './outpatient.js';
import { canAdmit } from './adt.js';
import { headsDepartment, canManageBeds } from './care-teams.js';
import { getWardBeds, wardIdOf, treatingId } from './wards.js';
import { effectiveRows } from './bed-capacity.js';
import { encounterDiagnoses } from './diagnoses.js';
import { allows } from './permissions.js';
import { findIcd10 } from './icd10.js';

const fail = (status, message, details) => { throw Object.assign(new Error(message), { status, details }); };
// The return ward is fixed by arrival. Recheck the same options on submission, including protected beds.
export function recoveryBeds(from, record, user, { records, bedStatuses, capacity }) {
  const wardId = wardIdOf(from), ward = capacity?.wards.find(item => item.wardId === wardId);
  if (!ward) return [];
  const rows = effectiveRows(ward.plan), department = treatingId(record) || ward.owner;
  return getWardBeds(wardId, records, bedStatuses).filter(bed => {
    if (bed.status !== 'Available' || bed.patient) return false;
    const reservation = rows.find(row => row.protectedBeds.includes(bed.number));
    return !reservation || reservation.departmentId === department || canManageBeds(user, ward.owner);
  });
}
const clock = /^([01]\d|2[0-3]):[0-5]\d$/, datePattern = /^\d{4}-\d{2}-\d{2}$/;
const minutesOf = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const overlapping = (a, b) => Date.parse(a.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(a.end);
const validDate = value => typeof value === 'string' && datePattern.test(value) && new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value;
const cleanText = (value, maximum = 200, multiline = false) => typeof value === 'string' && value.trim() && value.length <= maximum && !(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(value) ? value.trim() : null;
const optionalText = (value, label, maximum, multiline = false) => {
  if (value === '' || value === null || value === undefined) return '';
  return cleanText(value, maximum, multiline) ?? fail(400, `${label} can have at most ${maximum} characters.`);
};
const instant = (value, message) => { const at = typeof value === 'string' ? Date.parse(value) : NaN; if (!Number.isFinite(at)) fail(400, message); return new Date(at).toISOString(); };
const procedureDuration = value => {
  if (!Number.isInteger(value) || value < 10 || value > 720) fail(400, 'Enter a duration from 10 to 720 whole minutes.');
  return value;
};
export const listOf = value => String(value || '').split(';').map(item => item.trim()).filter(Boolean);

// ---- Roles ----
export const canRequestSurgery = user => canAdmit(user);
export const isAnaesthetist = user => canAdmit(user) && user.specialty === 'Anaesthesiology';
// The operating room manager (head of surgery) and administrators configure catalogues and may confirm despite conflicts.
export const canManageTheatres = user => headsDepartment(user, 'surgery');
// Timestamps, checklists, anaesthesia, recovery and ICU entries are shared by doctors, residents and nurses.
export const canDocumentTheatre = user => allows(user, 'documentTheatre');
// An interventional radiologist performs and documents procedures outside the operating centre (e.g. a tunnelled dialysis catheter).
export const canPerformOutside = (user, op) => user?.role === 'radiologist' && op?.category === 'Outside operating centre';
// A procedure outside the operating centre without a booked anaesthetist is done under local anaesthesia by the operator.
export const needsAnaesthetist = op => op.category !== 'Outside operating centre' || Boolean(op.anaesthetistId);

export const isIntensiveCare = patient => patient?.location?.setting === 'Inpatient' && patient.careProfile === 'Intensive care';
export const hasIntensiveCare = (patient, entries = []) => isIntensiveCare(patient) || entries.some(item => item.patientId === patient?.id);

// ---- Configurable catalogues ----
export const serviceCategories = ['Operation', 'Outside operating centre', 'Anaesthesia procedure'];
export const workflowChecks = ['Anaesthesia assessment signed', 'Approved by anaesthetist', 'Required preparations done'];
export const codeTriggers = ['Operation completed', 'Anaesthesia completed', 'Recovery room arrival'];
const field = (id, label, more = {}) => ({ id, label, ...more });
const name = field('label', 'Name');
export const catalogues = {
  theatres: { label: 'Operating and procedure rooms', fields: [name, field('block', 'Block'), field('equipment', 'Fixed equipment', { list: true, optional: true }), field('weekdays', 'Weekdays (1–7)', { pattern: /^[1-7](,[1-7])*$/ }), field('from', 'Opens', { pattern: clock }), field('to', 'Closes', { pattern: clock })] },
  equipment: { label: 'Shared equipment and additional tools', fields: [name, field('kind', 'Type', { options: ['Device', 'Additional tool'] })] },
  services: { label: 'Service list', fields: [name, field('category', 'Category', { options: serviceCategories }), field('ncsp', 'NCSP code', { pattern: /^[A-Z]{3}\d{2}$/ }), field('hif', 'Health Insurance Fund code (demo)', { pattern: /^\d{4}$/ }), field('minutes', 'Duration (min)', { number: [10, 720] }), field('cleaning', 'Cleaning time (min)', { number: [0, 120] })] },
  materials: { label: 'Instruments and materials', fields: [name, field('kind', 'Type', { options: ['Material', 'Instrument set', 'Implant'] }), field('barcode', 'Barcode', { pattern: /^\d{8,14}$/ }), field('mrStatus', 'MR status', { options: ['Safe', 'Conditional', 'Unsafe', 'Unknown'], optional: true }), field('mrConditions', 'MR conditions', { optional: true }), field('stock', 'In stock', { number: [0, 100000], optional: true }), field('minimum', 'Minimum stock', { number: [0, 100000], optional: true })] },
  preparation: { label: 'Preparatory activities', fields: [name, field('owner', 'Responsible', { options: ['Surgeon', 'Anaesthetist', 'Ward nurse'] }), field('required', 'Required', { options: ['Yes', 'No'] })] },
  premedication: { label: 'Premedication order sets', fields: [name, field('lines', 'Orders', { list: true })] },
  anaesthesiaForms: { label: 'Anaesthesia documentation forms', fields: [name, field('kind', 'Type', { options: ['General', 'Regional', 'Sedation'] }), field('drugs', 'Drug preselection', { list: true })] },
  checklists: { label: 'Checklists', fields: [name, field('items', 'Items', { list: true })] },
  fields: { label: 'Additional data fields', fields: [name, field('form', 'Form', { options: ['Request', 'Assessment', 'Operation'] }), field('type', 'Type', { options: ['Text', 'Number', 'Yes/No', 'Date and time', 'Choice'] }), field('choices', 'Choices', { list: true, optional: true }), field('serviceId', 'Procedure (operation note)', { procedure: true, optional: true, pattern: /^[\w-]{1,40}$/ })] },
  workflow: { label: 'Preconditions for the operation plan', fields: [field('label', 'Precondition', { options: workflowChecks }), field('appliesTo', 'Applies to', { options: ['Elective operations', 'All operations'] })] },
  criticalEvents: { label: 'Critical anaesthesia events', fields: [name] },
  cancellationReasons: { label: 'Cancellation reasons', fields: [name] },
  onCall: { label: 'On-call anaesthetists', fields: [field('label', 'Anaesthetist'), field('weekdays', 'Weekdays (1–7)', { pattern: /^[1-7](,[1-7])*$/ }), field('phone', 'Phone', { optional: true })] },
  codes: { label: 'Automatic service codes', fields: [name, field('code', 'Health Insurance Fund code (demo)', { pattern: /^\d{4}$/ }), field('trigger', 'Entered when', { options: codeTriggers })] },
};
const weekdays = '1,2,3,4,5';
const who = 'Sign in: identity, site, procedure and consent confirmed; Sign in: site marked; Sign in: anaesthesia safety check completed; Sign in: known allergy reviewed; Sign in: difficult airway or aspiration risk assessed; Time out: team members introduced by name and role; Time out: patient, site and procedure confirmed; Time out: antibiotic prophylaxis given within 60 minutes; Time out: anticipated critical events reviewed; Sign out: procedure name recorded; Sign out: instrument, sponge and needle counts correct; Sign out: specimen labelled; Sign out: key concerns for recovery reviewed';
// Demo catalogues; codes are illustrative, not the official Health Insurance Fund list.
export const seedConfig = {
  theatres: [
    { id: 'OR1', label: 'Operating room 1', block: 'Central operating block', equipment: 'Anaesthesia machine; patient monitor; laparoscopy tower', weekdays, from: '08:00', to: '16:00' },
    { id: 'OR2', label: 'Operating room 2', block: 'Central operating block', equipment: 'Anaesthesia machine; patient monitor; orthopaedic table', weekdays, from: '08:00', to: '16:00' },
    { id: 'OR3', label: 'Emergency operating room', block: 'Central operating block', equipment: 'Anaesthesia machine; patient monitor', weekdays: '1,2,3,4,5,6,7', from: '00:00', to: '23:59' },
    { id: 'ENDO', label: 'Endoscopy suite', block: 'Outside the operating centre', equipment: 'Anaesthesia machine; patient monitor; endoscopy tower', weekdays: '2,4', from: '09:00', to: '14:00' },
    { id: 'ANGIO', label: 'Angiography suite', block: 'Outside the operating centre', equipment: 'Patient monitor; angiography system', weekdays: '1,3,5', from: '09:00', to: '15:00' },
    { id: 'EYE', label: 'Eye surgery room', block: 'Outside the operating centre', equipment: 'Patient monitor; operating microscope', weekdays: '3', from: '08:00', to: '14:00' },
  ],
  equipment: [
    { id: 'c-arm', label: 'C-arm (mobile X-ray)', kind: 'Device' },
    { id: 'cell-saver', label: 'Cell saver', kind: 'Device' },
    { id: 'us-block', label: 'Ultrasound for regional blocks', kind: 'Additional tool' },
    { id: 'warmer', label: 'Forced-air warming blanket', kind: 'Additional tool' },
  ],
  services: [
    { id: 'lap-chole', label: 'Laparoscopic cholecystectomy', category: 'Operation', ncsp: 'JKA21', hif: '7101', minutes: 90, cleaning: 20 },
    // SIM14 2O: obstetric theatre; NCSP MCA10 is the lower-segment caesarean, the HIF code is a demo value.
    { id: 'caesarean', label: 'Caesarean section', category: 'Operation', ncsp: 'MCA10', hif: '7118', minutes: 60, cleaning: 20 },
    { id: 'hernia', label: 'Inguinal hernia repair with mesh', category: 'Operation', ncsp: 'JAB30', hif: '7102', minutes: 60, cleaning: 15 },
    { id: 'appendix', label: 'Laparoscopic appendicectomy', category: 'Operation', ncsp: 'JEA01', hif: '7103', minutes: 60, cleaning: 15 },
    { id: 'hip', label: 'Total hip replacement', category: 'Operation', ncsp: 'NFB49', hif: '7104', minutes: 120, cleaning: 30 },
    { id: 'hip-hemi', label: 'Hip hemiarthroplasty, cemented', category: 'Operation', ncsp: 'NFB12', hif: '7111', minutes: 100, cleaning: 30 },
    { id: 'hip-screw', label: 'Internal fixation of hip fracture (sliding hip screw)', category: 'Operation', ncsp: 'NFJ64', hif: '7112', minutes: 75, cleaning: 20 },
    { id: 'femur-nail', label: 'Intramedullary nailing of femur', category: 'Operation', ncsp: 'NFJ84', hif: '7113', minutes: 90, cleaning: 20 },
    { id: 'radius-plate', label: 'Plate fixation of distal radius fracture', category: 'Operation', ncsp: 'NCJ62', hif: '7114', minutes: 60, cleaning: 15 },
    { id: 'ercp', label: 'ERCP with sphincterotomy', category: 'Outside operating centre', ncsp: 'JKE18', hif: '7105', minutes: 45, cleaning: 10 },
    { id: 'cataract', label: 'Cataract extraction with lens implant', category: 'Outside operating centre', ncsp: 'CJE20', hif: '7106', minutes: 30, cleaning: 10 },
    { id: 'epidural', label: 'Epidural catheter insertion', category: 'Anaesthesia procedure', ncsp: 'ABE10', hif: '7107', minutes: 20, cleaning: 5 },
    { id: 'coronary-angio', label: 'Coronary angiography', category: 'Outside operating centre', ncsp: 'FYA00', hif: '7109', minutes: 45, cleaning: 15 },
    // SIM13: catheter interventions; NCSP codes are demo values, the HIF code 7811 is the national tariff for cerebral thrombectomy.
    { id: 'pci', label: 'Percutaneous coronary intervention with stent', category: 'Outside operating centre', ncsp: 'FNG05', hif: '7117', minutes: 60, cleaning: 15 },
    { id: 'cerebral-thrombectomy', label: 'Mechanical thrombectomy of cerebral arteries', category: 'Outside operating centre', ncsp: 'AAL10', hif: '7811', minutes: 90, cleaning: 15 },
    { id: 'pacemaker', label: 'Pacemaker implantation', category: 'Outside operating centre', ncsp: 'FPE10', hif: '7110', minutes: 60, cleaning: 15 },
    { id: 'cvc', label: 'Central venous catheter insertion', category: 'Operation', ncsp: 'TPX40', hif: '7108', minutes: 30, cleaning: 5 },
    // Dialysis access work for kidney patients; the NCSP codes here are demo values, not checked against the classification.
    { id: 'pd-catheter-removal', label: 'Laparoscopic removal of peritoneal dialysis catheter', category: 'Operation', ncsp: 'JAL21', hif: '7115', minutes: 45, cleaning: 15 },
    { id: 'hd-catheter-tunnelled', label: 'Tunnelled haemodialysis catheter insertion', category: 'Outside operating centre', ncsp: 'PAP20', hif: '7116', minutes: 45, cleaning: 10 },
    { id: 'av-fistula', label: 'Arteriovenous fistula formation for haemodialysis', category: 'Operation', ncsp: 'PAH10', hif: '7117', minutes: 90, cleaning: 15 },
    // SIM17: trauma surgery; the HIF codes are demo values.
    { id: 'trauma-splenectomy', label: 'Laparotomy with splenectomy', category: 'Operation', ncsp: 'JMA10', hif: '7131', minutes: 120, cleaning: 30 },
    { id: 'pelvic-exfix', label: 'External fixation of pelvic fracture', category: 'Operation', ncsp: 'NEJ29', hif: '7132', minutes: 60, cleaning: 20 },
    // SIM17: a bedside chest drain (service order services-chest-drain); the discharge summary finds its NCSP code by label. HIF code is a demo value.
    { id: 'chest-drain', label: 'Chest drain insertion', category: 'Outside operating centre', ncsp: 'GAA10', hif: '7133', minutes: 30, cleaning: 5 },
  ],
  materials: [
    { id: 'coronary-stent', label: 'Coronary stent', kind: 'Implant', barcode: '04012345000086', stock: 5, minimum: 5 },
    { id: 'clip', label: 'Laparoscopic clip cartridge', kind: 'Material', barcode: '04012345000048', stock: 40, minimum: 10 },
    { id: 'suture', label: 'Absorbable suture 2-0', kind: 'Material', barcode: '04012345000062' },
    { id: 'lap-set', label: 'Laparoscopy instrument set', kind: 'Instrument set', barcode: '04012345000055' },
    { id: 'mesh', label: 'Polypropylene mesh 10 × 15 cm', kind: 'Implant', barcode: '04012345000031' },
    { id: 'hip-stem', label: 'Cementless hip stem, size 12', kind: 'Implant', barcode: '04012345000017' },
    { id: 'hip-cup', label: 'Acetabular cup 52 mm', kind: 'Implant', barcode: '04012345000024' },
    { id: 'iol', label: 'Intraocular lens 21 D', kind: 'Implant', barcode: '04012345000079' },
    { id: 'hemi-stem', label: 'Cemented hip stem for bipolar hemiarthroplasty, size 3', kind: 'Implant', barcode: '04012345000093' },
    { id: 'bipolar-head', label: 'Bipolar femoral head 46 mm', kind: 'Implant', barcode: '04012345000109' },
    { id: 'bone-cement', label: 'Bone cement with gentamicin 40 g', kind: 'Material', barcode: '04012345000116' },
    { id: 'pelvic-fixator', label: 'Pelvic external fixator frame', kind: 'Implant', barcode: '04012345000123' },
  ].map(item => item.kind === 'Implant' ? { ...item, mrStatus: 'Unknown', mrConditions: '' } : item),
  preparation: [
    { id: 'indication', label: 'Surgical indication confirmed', owner: 'Surgeon', required: 'Yes' },
    { id: 'findings', label: 'Objective findings recorded', owner: 'Surgeon', required: 'Yes' },
    { id: 'consent', label: 'Informed consent for surgery', owner: 'Surgeon', required: 'Yes' },
    { id: 'site', label: 'Operation site marked', owner: 'Surgeon', required: 'No' },
    { id: 'blood-group', label: 'Blood group and antibody screen', owner: 'Anaesthetist', required: 'No' },
    { id: 'anaesthesia-consent', label: 'Anaesthesia consent', owner: 'Anaesthetist', required: 'Yes' },
    // SIM12 1G6: the same fasting rule as the procedure preparation texts (6 h food, 2 h clear fluids), not "from midnight".
    { id: 'fasting', label: 'Fasting: no food for 6 hours, clear fluids until 2 hours before', owner: 'Ward nurse', required: 'No' },
    { id: 'id-band', label: 'Identity and allergy wristbands checked', owner: 'Ward nurse', required: 'No' },
    { id: 'removables', label: 'Dentures, hearing aids and jewellery removed', owner: 'Ward nurse', required: 'No' },
    { id: 'preop-obs', label: 'Pre-operative observations recorded', owner: 'Ward nurse', required: 'No' },
  ],
  premedication: [
    { id: 'standard', label: 'Standard adult premedication', lines: 'Midazolam 7.5 mg orally 1 hour before surgery; Paracetamol 1 g orally 1 hour before surgery' },
    { id: 'ponv', label: 'Nausea prophylaxis', lines: 'Dexamethasone 4 mg IV at induction; Ondansetron 4 mg IV at the end of surgery' },
    { id: 'antibiotic', label: 'Antibiotic prophylaxis', lines: 'Cefazolin 2 g IV 30–60 minutes before incision' },
  ],
  anaesthesiaForms: [
    { id: 'ga', label: 'General anaesthesia', kind: 'General', drugs: 'Propofol mg; Fentanyl mcg; Rocuronium mg; Sevoflurane %' },
    { id: 'ga-ett', label: 'General anaesthesia · endotracheal intubation', kind: 'General', drugs: 'Propofol mg; Fentanyl mcg; Rocuronium mg; Sevoflurane %; Sugammadex mg' },
    { id: 'ga-lma', label: 'General anaesthesia · laryngeal mask', kind: 'General', drugs: 'Propofol mg; Fentanyl mcg; Sevoflurane %' },
    { id: 'spinal', label: 'Spinal anaesthesia', kind: 'Regional', drugs: 'Bupivacaine heavy 0.5% mg; Fentanyl intrathecal mcg' },
    { id: 'block', label: 'Peripheral nerve block', kind: 'Regional', drugs: 'Ropivacaine 0.5% mg; Lidocaine 1% mg' },
    { id: 'sedation', label: 'Sedation', kind: 'Sedation', drugs: 'Propofol mg; Midazolam mg; Remifentanil mcg' },
  ],
  checklists: [
    { id: 'who', label: 'WHO surgical safety checklist', items: who },
    { id: 'count', label: 'Instrument and swab count', items: 'Count before incision; Count before closure; Final count correct' },
  ],
  fields: [
    // Wrong-site surgery prevention: the side travels with the request into the plan and the checklist.
    { id: 'side', label: 'Operated side', form: 'Request', type: 'Choice', choices: 'Left; Right; Both sides; Not applicable' },
    { id: 'position', label: 'Patient position', form: 'Request', type: 'Text' },
    { id: 'anaesthesia-wish', label: 'Requested anaesthesia', form: 'Request', type: 'Choice', choices: 'General; Regional; Sedation; Local by the operator; Anaesthetist decides' },
    { id: 'last-on-list', label: 'Last on the list (terminal cleaning)', form: 'Request', type: 'Yes/No' },
    { id: 'frailty', label: 'Frailty assessment done', form: 'Assessment', type: 'Yes/No' },
    { id: 'blood-loss', label: 'Estimated blood loss (mL)', form: 'Operation', type: 'Number' },
  ],
  workflow: [
    { id: 'wf-assessment', label: 'Anaesthesia assessment signed', appliesTo: 'Elective operations' },
    { id: 'wf-approval', label: 'Approved by anaesthetist', appliesTo: 'Elective operations' },
    { id: 'wf-preparation', label: 'Required preparations done', appliesTo: 'Elective operations' },
  ],
  onCall: [{ id: 'liis', label: 'Liis Saar', weekdays: '1,2,3,4,5,6,7', phone: '5123 4567' }],
  cancellationReasons: [
    { id: 'unfit', label: 'Patient not fit for surgery' }, { id: 'declined', label: 'Patient declined' }, { id: 'no-bed', label: 'No ward or intensive care bed' },
    { id: 'emergency', label: 'Room taken by an emergency' }, { id: 'equipment', label: 'Equipment or material not available' }, { id: 'time', label: 'Session time ran out' }, { id: 'other', label: 'Other reason' },
  ],
  criticalEvents: [
    { id: 'airway', label: 'Difficult airway' }, { id: 'allergy', label: 'Allergic reaction' }, { id: 'mh', label: 'Malignant hyperthermia' },
    { id: 'arrest', label: 'Cardiac arrest' }, { id: 'bleeding', label: 'Massive haemorrhage' }, { id: 'aspiration', label: 'Aspiration' },
  ],
  codes: [
    { id: 'anaesthesia', label: 'Anaesthesia care', code: '7201', trigger: 'Anaesthesia completed' },
    { id: 'recovery', label: 'Recovery room care', code: '7301', trigger: 'Recovery room arrival' },
  ],
};

// Validates a whole catalogue as the editor saves it; entries without an id are new.
export function checkCatalogue(key, items, schemas = catalogues) {
  const schema = schemas[key];
  if (!schema) fail(404, 'The catalogue was not found.');
  const maximum = key === 'imaging' ? 500 : 60;
  if (!Array.isArray(items) || !items.length || items.length > maximum) fail(400, key === 'imaging' ? 'Keep 1 to 500 imaging studies in the catalogue.' : 'Keep 1 to 60 entries in a catalogue.');
  const result = items.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(id => id !== 'id' && !schema.fields.some(entry => entry.id === id))) fail(400, 'The request contains an unsupported field.');
    if (item.id !== undefined && (typeof item.id !== 'string' || !/^[\w-]{1,40}$/.test(item.id))) fail(400, 'The request contains an unsupported field.');
    const entry = item.id ? { id: item.id } : {};
    for (const definition of schema.fields) {
      const value = item[definition.id];
      const valid = definition.optional && (value === '' || value === undefined) ? true : definition.number ? Number.isInteger(value) && value >= definition.number[0] && value <= definition.number[1]
        : definition.options ? definition.options.includes(value)
        : (definition.optional && (value === '' || value === undefined)) || (cleanText(value, definition.list ? 1000 : 120) && (!definition.pattern || (definition.list ? listOf(value).every(part => definition.pattern.test(part)) : definition.pattern.test(value.trim()))));
      if (!valid) fail(400, `Check the field “${definition.label}” in entry ${index + 1}.`);
      entry[definition.id] = typeof value === 'string' ? value.trim() : value ?? '';
    }
    return entry;
  });
  const labels = result.map(item => item.label.toLocaleLowerCase());
  if (new Set(labels).size !== labels.length || new Set(result.filter(item => item.id).map(item => item.id)).size !== result.filter(item => item.id).length) fail(400, 'Each entry can be listed once.');
  if (key === 'imagingSites') {
    if (result.some(item => item.portalHours && item.portalHours.slice(0, 5) >= item.portalHours.slice(6))) fail(400, 'Partner booking hours must end after they start.');
    if (result.some(item => !listOf(item.modalities).length)) fail(400, 'Choose at least one imaging modality for each hospital.');
    if (result.some(item => new Set(listOf(item.modalities)).size !== listOf(item.modalities).length)) fail(400, 'Each imaging modality can be listed once per hospital.');
  }
  if (key === 'theatres' && result.some(item => minutesOf(item.to) <= minutesOf(item.from))) fail(400, 'A room must close after it opens.');
  if (key === 'fields' && result.some(item => item.type === 'Choice' && listOf(item.choices).length < 2)) fail(400, 'A choice field needs at least two choices.');
  return result;
}

// Configured extra fields of one form: values typed by the field type, empty ones left out.
export const fieldsFor = (config, form, serviceId = null) => config.fields.filter(item => item.form === form && (!item.serviceId || item.serviceId === serviceId));
export function checkFields(input = {}, config, form, serviceId = null) {
  const defined = fieldsFor(config, form, serviceId);
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(id => !defined.some(item => item.id === id))) fail(400, 'The request contains an unsupported field.');
  const values = {};
  for (const item of defined) {
    const value = input[item.id];
    if (value === undefined || value === '' || value === null) continue;
    const valid = item.type === 'Number' ? typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e6 : item.type === 'Yes/No' ? ['Yes', 'No'].includes(value)
      : item.type === 'Choice' ? listOf(item.choices).includes(value) : item.type === 'Date and time' ? typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)) : Boolean(cleanText(value));
    if (!valid) fail(400, `Check the field “${item.label}”.`);
    values[item.id] = typeof value === 'string' ? value.trim() : value;
  }
  return values;
}

// ---- Operations ----
export const priorities = ['Elective', 'Emergency'];
export const urgencies = ['Immediate', 'Within 6 hours', 'Within 24 hours'];
// SIM14 2O14: a caesarean is requested by its RCOG/NICE category; categories 1–2 are emergencies, 3–4 planned (elective priority).
export const caesareanUrgencies = ['Category 1 (within 30 min)', 'Category 2 (within 75 min)', 'Category 3', 'Category 4 (elective)'];
export const isCaesarean = service => service?.ncsp === 'MCA10';
export const openStatuses = ['Requested', 'Approved', 'Scheduled'];
export const closedAdmission = (op, record) => openStatuses.includes(op.status) && record?.encounters.find(item =>
  item.id === op.encounterId && item.type === 'Inpatient' && item.status === 'Completed');
// A booking may follow the patient. Operative documentation belongs to the original stay.
export const bookingOnly = op => !op.events.some(event => event.key !== 'ready-ward')
  && ![op.note, op.counts, op.procedureProtocol, op.postCare, op.anaesthesia.completedAt].some(Boolean)
  && !Object.keys(op.checklists).length && ![op.surgeonNotes, op.specimens, op.materials, op.services, op.sterilisation,
    op.anaesthesia.forms, op.anaesthesia.drugs, op.anaesthesia.samples, op.anaesthesia.critical].some(rows => rows?.length);
// SIM17 (owner): a patient's open procedures outside the operating centre (a bedside chest drain) that a signed procedure note may complete.
export const openProcedureCases = (operations, patientId) => operations.filter(op => op.patientId === patientId && op.category === 'Outside operating centre' && [...openStatuses, 'In progress'].includes(op.status));
// SIM17 OR-1: an emergency is documented as it happens; its first entry confirms it into the plan (server update()).
export const documentable = op => ['Scheduled', 'In progress', 'Completed'].includes(op.status) || op.priority === 'Emergency' && ['Requested', 'Approved'].includes(op.status);
// Time-stamped key events, in the order they normally happen, with the phase each one starts.
export const timestampEvents = [
  ['ready-ward', 'Patient ready in ward', 'ready'], ['in-room', 'Patient in operating room', 'anaesthesia'], ['anaesthesia-start', 'Anaesthesia start', 'anaesthesia'],
  ['intubation', 'Intubation', 'anaesthesia'], ['block-done', 'Regional block performed', 'anaesthesia'], ['ready-surgery', 'Patient ready for surgery', 'ready-surgery'],
  ['incision', 'Skin incision', 'surgery'], ['closure', 'Skin closure', 'closing'], ['extubation', 'Extubation', 'closing'], ['anaesthesia-end', 'Anaesthesia end', 'closing'],
  ['out-room', 'Patient out of operating room', 'closing'], ['recovery-arrival', 'Arrived in recovery room', 'recovery'], ['recovery-discharge', 'Discharged from recovery room', 'done'],
].map(([id, label, phase]) => ({ id, label, phase }));
export const phaseLabels = { planned: 'Planned', ready: 'Ready in ward', anaesthesia: 'Anaesthesia', 'ready-surgery': 'Ready for surgery', surgery: 'Surgery in progress', closing: 'Surgery finished', recovery: 'In recovery', done: 'Finished', cancelled: 'Cancelled' };
// Case actions that only add to or check the current case themselves, so a concurrent save by another team member does not refuse them.
export const independentActions = ['event', 'event-correct', 'checklist', 'prepare', 'premedicate', 'drug', 'sample', 'import', 'critical', 'form', 'complete-anaesthesia', 'material', 'specimens', 'specimen-transfer', 'specimen-remove', 'specimen-correct', 'sterilise', 'post-care'];
// SIM17: in a combined operation each further surgeon writes and signs an own note with own procedure codes, after the first note.
export const surgeonNotes = op => (op.surgeonNotes || []).filter(note => note.signedAt);
export const operationCodes = op => [...new Set([op.note?.primary || op.ncsp, ...(op.note?.secondary || []), ...surgeonNotes(op).flatMap(note => [note.primary, ...note.secondary])].filter(Boolean))];
export const operationDescription = op => [op.note?.description, ...surgeonNotes(op).map(note => `${note.signedBy}: ${note.description}`)].filter(Boolean).join('\n\n');
// What completing the operation still needs (checked again by the API).
export const completionMissing = op => [!eventTime(op, 'out-room') && 'Patient out of operating room', !op.note?.signedAt && 'Signed operation note', countDiscrepancies(op.counts).length && !op.counts.explanation && 'Explanation of the count discrepancy'].filter(Boolean);
export const eventTime = (op, key) => op.events?.find(item => item.key === key)?.time || null;
// The recovery bed remains assigned during the return, just as a ward bed does for a first operation.
export function returnCases(op, operations, time) {
  return operations.filter(next => next.id !== op.id && next.patientId === op.patientId
    && op.encounterId && next.encounterId === op.encounterId && next.category !== 'Outside operating centre'
    && ['Requested', 'Approved', 'Scheduled', 'In progress'].includes(next.status)
    && (next.priority === 'Emergency' || (next.start && tallinnDate(next.start) === tallinnDate(time)))
    && !eventTime(next, 'out-room') && !eventTime(next, 'recovery-arrival')
    && (!eventTime(next, 'in-room') || Date.parse(eventTime(next, 'in-room')) >= Date.parse(time)));
}
export function phaseOf(op) {
  if (op.status === 'Cancelled') return 'cancelled';
  const last = timestampEvents.filter(item => eventTime(op, item.id)).at(-1);
  return last?.phase || (op.status === 'Completed' ? 'done' : 'planned');
}
// Planned end; with cleaning, the time the room is free again.
export const endOf = (op, cleaning = false) => new Date(Date.parse(op.start) + (op.minutes + (cleaning ? op.cleaning : 0)) * 60000).toISOString();
const nameIn = people => id => people.find(person => person.id === id)?.name || id;

// Open requests of the same operation for the patient, so a second request is not registered by mistake.
export const openDuplicates = (operations, patientId, serviceId) => operations.filter(op => op.patientId === patientId && op.serviceId === serviceId && openStatuses.includes(op.status));
export function draftRequest(input, { record, config, people, now = getDemoNow(), diagnosisCodes, operations = [] }) {
  if (!record) fail(400, 'Choose a known demo patient.');
  if (!record.encounters.some(item => item.id === input.encounterId && ['Active', 'Scheduled'].includes(item.status))) fail(400, 'Choose an open encounter of the patient.');
  const service = nationalOperations.get(input.serviceId) || config.services.find(item => item.id === input.serviceId);
  if (!service) fail(400, 'Choose an operation or procedure from the service list.');
  if (!priorities.includes(input.priority)) fail(400, 'Choose elective or emergency.');
  const urgencyIndex = caesareanUrgencies.indexOf(input.urgency);
  if (urgencyIndex >= 0) {
    if (!isCaesarean(service)) fail(400, 'Caesarean categories apply to a caesarean section only.');
    if (input.priority !== priorities[urgencyIndex < 2 ? 1 : 0]) fail(400, 'Caesarean categories 1 and 2 are emergencies; categories 3 and 4 are planned.');
  } else if (input.priority === 'Emergency' ? !urgencies.includes(input.urgency) : input.urgency !== null) fail(400, 'Choose how urgent the emergency operation is.');
  // The operating surgeon may be left for the operating service to assign (e.g. a nephrologist asking for a fistula).
  // SIM13 3K9: an interventional radiologist may be named as the operator of a procedure outside the operating centre.
  if (input.surgeonId !== null && !(person => canAdmit(person) || canPerformOutside(person, service))(people.find(person => person.id === input.surgeonId))) fail(400, 'Choose a doctor or resident as the operating surgeon.');
  const duplicateReason = optionalText(input.duplicateReason, 'Reason for a second request', 200);
  const duplicates = openDuplicates(operations, record.patient.id, service.id);
  if (duplicates.length && !duplicateReason) fail(409, 'The patient already has an open request for this operation. Open it, or give a reason for a second request.', { code: 'duplicate', duplicates: duplicates.map(op => op.id) });
  const today = tallinnDate(now);
  if (!validDate(input.desiredDate) || input.desiredDate < today || input.desiredDate > addDays(today, 365)) fail(400, 'Choose a desired date from today within a year.');
  if (input.desiredTime !== undefined && !clock.test(input.desiredTime)) fail(400, 'Choose a desired time as HH:MM.');
  const indication = cleanText(input.indication, 1000, true) ?? fail(400, 'Enter the indication (1 to 1000 characters).');
  if (typeof input.isolation !== 'boolean') fail(400, 'State whether contact isolation is needed.');
  // An encounter diagnosis or any code of the ICD-10 catalogue (the surgical diagnosis may not be on the chart yet).
  if (input.diagnosisCode !== null && !encounterDiagnoses(record, input.encounterId).some(item => item.code === input.diagnosisCode) && !findIcd10(input.diagnosisCode, diagnosisCodes, tallinnDate(now))) fail(400, 'Choose a diagnosis from the ICD-10 catalogue.');
  const { id: serviceId, label, category, ncsp, hif, cleaning } = service;
  const minutes = input.minutes === undefined ? service.minutes : procedureDuration(input.minutes);
  return { patientId: record.patient.id, encounterId: input.encounterId, priority: input.priority, urgency: input.urgency, serviceId, label, category, ncsp, hif, minutes, cleaning, surgeonId: input.surgeonId, desiredDate: input.desiredDate, ...(input.desiredTime ? { desiredTime: input.desiredTime } : {}), indication, isolation: input.isolation, diagnosisCode: input.diagnosisCode, fields: checkFields(input.fields, config, 'Request'), ...(duplicates.length ? { duplicateReason } : {}) };
}

// Room, start and team of a planned operation.
export function draftPlan(input, { config, people, category = null }) {
  if (!config.theatres.some(item => item.id === input.theatreId)) fail(400, 'Choose an operating or procedure room.');
  const start = instant(input.start, 'Choose the planned start time.');
  const pick = (id, allowed, message) => { if (id === null) return null; if (!allowed(people.find(person => person.id === id))) fail(400, message); return id; };
  const surgeonId = pick(input.surgeonId, person => canAdmit(person) || canPerformOutside(person, { category }), 'Choose a doctor or resident as the operating surgeon.');
  if (!surgeonId) fail(400, 'Choose a doctor or resident as the operating surgeon.');
  const anaesthetistId = pick(input.anaesthetistId, canAdmit, 'Choose a doctor or resident as the anaesthetist.');
  const nurseId = pick(input.nurseId, person => person?.role === 'nurse', 'Choose a nurse as the operating room nurse.');
  // A nurse without a user account (agency, another hospital) is named in free text instead.
  const nurseName = optionalText(input.nurseName, 'Operating room nurse name', 80);
  if (nurseId && nurseName) fail(400, 'Choose the operating room nurse from the list or type a name, not both.');
  if (!Array.isArray(input.equipmentIds) || input.equipmentIds.some(id => !config.equipment.some(item => item.id === id)) || new Set(input.equipmentIds).size !== input.equipmentIds.length) fail(400, 'Choose equipment from the list.');
  // SIM17: assisting surgeons (a second specialty in the same session), doctors other than the operating surgeon.
  const assistantIds = input.assistantIds ?? [];
  if (!Array.isArray(assistantIds) || assistantIds.length > 3 || new Set(assistantIds).size !== assistantIds.length || assistantIds.some(id => id === surgeonId || !canAdmit(people.find(person => person.id === id)))) fail(400, 'Choose up to three assisting surgeons, other than the operating surgeon.');
  return { theatreId: input.theatreId, start, surgeonId, assistantIds, anaesthetistId, nurseId, nurseName, equipmentIds: input.equipmentIds, ...(input.minutes === undefined ? {} : { minutes: procedureDuration(input.minutes) }) };
}

// Resource conflicts of a planned operation: opening hours, room (with cleaning), team, equipment, the patient,
// and the team's outpatient appointments and blocked times from the W6 calendar.
export function operationConflicts(op, { operations, outpatient = { appointments: [], blocks: [] }, config, people }) {
  if (!op.theatreId || !op.start || ['Cancelled', 'Completed'].includes(op.status)) return [];
  const found = [], add = (text, params = {}) => { if (!found.some(item => item.text === text && JSON.stringify(item.params) === JSON.stringify(params))) found.push({ text, params }); };
  const nameOf = nameIn(people), span = { start: op.start, end: endOf(op) }, room = { start: op.start, end: endOf(op, true) };
  const theatre = config.theatres.find(item => item.id === op.theatreId);
  const teamOf = item => [item.surgeonId, item.anaesthetistId, item.nurseId, ...(item.assistantIds || [])].filter(Boolean);
  const roomName = theatre?.label || op.theatreId, team = teamOf(op);
  if (!theatre) add('The room is no longer in the room list.');
  else if (op.priority !== 'Emergency') {
    const date = tallinnDate(op.start), open = tallinnTimeToISO(`${date}T${theatre.from}`), close = tallinnTimeToISO(`${date}T${theatre.to}`);
    if (holidayOn(date) || !theatre.weekdays.split(',').map(Number).includes(weekdayOf(date)) || Date.parse(op.start) < Date.parse(open) || Date.parse(room.end) > Date.parse(close)) add('The operation is outside the opening hours of {room}.', { room: roomName });
  }
  for (const other of operations.filter(item => item.id !== op.id && item.theatreId && item.start && item.status !== 'Cancelled')) {
    const otherSpan = { start: other.start, end: endOf(other) };
    if (other.theatreId === op.theatreId && overlapping(room, { start: other.start, end: endOf(other, true) })) add('{room} is booked for another operation at this time, including cleaning.', { room: roomName });
    if (!overlapping(span, otherSpan)) continue;
    for (const id of team.filter(id => teamOf(other).includes(id))) add('{name} is planned for another operation at this time.', { name: nameOf(id) });
    for (const id of op.equipmentIds.filter(id => other.equipmentIds?.includes(id))) add('{equipment} is used in another operation at this time.', { equipment: config.equipment.find(item => item.id === id)?.label || id });
    if (other.patientId === op.patientId) add('The patient has another operation at this time.');
  }
  for (const block of outpatient.blocks.filter(item => item.status !== 'Removed' && team.includes(item.userId) && overlapping(item, span))) add('{name} has blocked this time: {reason}.', { name: nameOf(block.userId), reason: block.reason });
  for (const appointment of outpatient.appointments.filter(item => isBooked(item) && team.includes(item.userId) && overlapping(item, span))) add('{name} has an outpatient appointment at this time.', { name: nameOf(appointment.userId) });
  return found;
}

// Preconditions from the configured workflow that the operation does not meet yet; emergencies skip elective-only rules.
export function unmetPreconditions(op, config) {
  const anaesthesia = needsAnaesthetist(op);
  const met = {
    'Anaesthesia assessment signed': !anaesthesia || Boolean(op.assessment?.signedAt),
    'Approved by anaesthetist': !anaesthesia || Boolean(op.approval),
    'Required preparations done': config.preparation.filter(item => item.required === 'Yes' && (anaesthesia || item.owner !== 'Anaesthetist')).every(item => op.preparation?.[item.id]),
  };
  return config.workflow.filter(rule => (rule.appliesTo === 'All operations' || op.priority !== 'Emergency') && !met[rule.label]).map(rule => rule.label);
}

// Confirming an operation into the plan: preconditions, then missing readiness (consent, anaesthetist) and conflicts, which need a reason;
// only the operating room manager may override conflicts.
export function checkConfirm(op, { user, override, operations, outpatient, config, people }) {
  if (!['Requested', 'Approved'].includes(op.status)) fail(409, 'Only requested or approved operations can be confirmed into the plan.');
  if (!op.theatreId || !op.start) fail(409, 'Plan a room and a start time first.');
  const unmet = unmetPreconditions(op, config);
  if (unmet.length) fail(409, 'Complete the preconditions before confirming the operation.', { code: 'preconditions', unmet });
  const conflicts = operationConflicts(op, { operations, outpatient, config, people }), gaps = readinessGaps(op);
  if (conflicts.length && !canManageTheatres(user)) fail(409, 'Resolve the resource conflicts first. Only the operating room manager can confirm despite conflicts.', { code: 'conflicts', conflicts });
  if (gaps.length && !cleanText(override)) fail(409, 'Give a reason to confirm with readiness items missing.', { code: 'readiness', gaps, conflicts });
  if (conflicts.length && !cleanText(override)) fail(409, 'Give a reason to confirm despite the conflicts.', { code: 'conflicts', conflicts });
  return conflicts.length || gaps.length ? { conflicts, gaps, override: override.trim() } : null;
}

// ---- Pre-anaesthesia assessment ----
// E: emergency modifier (ASA IIIE).
export const asaClasses = ['I', 'II', 'III', 'IV', 'V', 'IE', 'IIE', 'IIIE', 'IVE', 'VE'];
// SIM17 AN-3: an airway already secured (e.g. RSI in the ED) cannot be graded.
export const mallampati = ['I', 'II', 'III', 'IV', 'Not assessable'];
export const mouthOpenings = ['3 fingers or more', 'Less than 3 fingers'], neckMovements = ['Full', 'Reduced', 'Fixed'];
// Optional structured pre-operative findings: airway, fasting, the last anticoagulant dose and the morning medicines.
export const preopFields = ['mouthOpening', 'neckMovement', 'dentition', 'lastSolids', 'lastClear', 'anticoagulant', 'anticoagulantAt', 'morningMedicines'];
export function draftAssessment(input, { config, sign, now = getDemoNow() }) {
  const asa = input.asa === '' ? '' : asaClasses.includes(input.asa) ? input.asa : fail(400, 'Choose the ASA class.');
  const airway = input.airway === '' ? '' : mallampati.includes(input.airway) ? input.airway : fail(400, 'Choose the Mallampati class.');
  const plannedForm = input.plannedForm === '' ? '' : config.anaesthesiaForms.some(item => item.id === input.plannedForm) ? input.plannedForm : fail(400, 'Choose the planned anaesthesia.');
  const plannedBlock = !input.plannedBlock ? '' : config.anaesthesiaForms.some(item => item.id === input.plannedBlock && item.kind === 'Regional') ? input.plannedBlock : fail(400, 'Choose a regional technique for the additional block.');
  const choice = (value, options, message) => !value ? '' : options.includes(value) ? value : fail(400, message);
  const past = (value, message) => { if (!value) return ''; const at = instant(value, message); return Date.parse(at) > Date.parse(now) ? fail(400, message) : at; };
  const preop = {
    mouthOpening: choice(input.mouthOpening, mouthOpenings, 'Choose the mouth opening.'), neckMovement: choice(input.neckMovement, neckMovements, 'Choose the neck movement.'), dentition: optionalText(input.dentition, 'Dentition', 120),
    lastSolids: past(input.lastSolids, 'Choose when the patient last ate, not in the future.'), lastClear: past(input.lastClear, 'Choose when the patient last drank clear fluids, not in the future.'),
    anticoagulant: optionalText(input.anticoagulant, 'Anticoagulant', 80), anticoagulantAt: past(input.anticoagulantAt, 'Choose the time of the last anticoagulant dose, not in the future.'), morningMedicines: optionalText(input.morningMedicines, 'Morning medicines', 600, true),
  };
  if (preop.anticoagulantAt && !preop.anticoagulant) fail(400, 'Name the anticoagulant of the last dose.');
  const result = { asa, airway, plannedForm, ...(plannedBlock ? { plannedBlock } : {}), risks: optionalText(input.risks, 'Risks', 600, true), recommendations: optionalText(input.recommendations, 'Recommendations', 600, true), fields: checkFields(input.fields, config, 'Assessment'), ...Object.fromEntries(Object.entries(preop).filter(([, value]) => value)) };
  if (sign && (!asa || !airway || !plannedForm)) fail(400, 'Complete the ASA class, Mallampati class and planned anaesthesia before signing.');
  return result;
}
const latestObservation = (record, testId) => (record?.observations || []).filter(item => item.testId === testId).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
// Latest results with their time, so their age against the pre-operative criteria is visible.
export const latestLabs = (record, ids = ['hb', 'potassium', 'creatinine', 'egfr', 'glucose', 'inr']) => ids.map(id => latestObservation(record, id)).filter(Boolean).map(item => ({ label: labTests[item.testId].shortLabel, value: item.value, ...(item.decimals ? { decimals: item.decimals } : {}), unit: labTests[item.testId].unit, time: item.time }));
// The last antimicrobial dose recorded as given, for the prophylaxis check before incision.
// shortcut: dose records only; an antibiotic infusion documented only as an infusion start is not found.
export function lastAntimicrobial(record) {
  const medicines = new Map((record?.medications || []).map(item => [item.id, item]));
  const dose = (record?.doseRecords || []).filter(item => item.action === 'given' && groupOf(medicines.get(item.medicationId)?.drugId) === 'antimicrobial').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  return dose ? { name: medicines.get(dose.medicationId).name, time: dose.time } : null;
}
// Earlier anaesthesia summaries of the same patient, newest first, with their critical events.
export const previousAnaesthesia = (op, operations) => operations.filter(item => item.patientId === op.patientId && item.id !== op.id && item.anaesthesia?.completedAt)
  .toSorted((a, b) => Date.parse(b.anaesthesia.completedAt) - Date.parse(a.anaesthesia.completedAt));
export const criticalHistory = (op, operations) => previousAnaesthesia(op, operations).flatMap(item => item.anaesthesia.critical.map(event => ({ ...event, operation: item.label, date: item.start })));
// What the assessment form shows prefilled from the request and the electronic record.
export function assessmentPrefill(op, record, operations) {
  const patient = record.patient, vitals = (record.vitals || []).filter(item => item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  const today = tallinnDate(getDemoNow());
  const currentMedicines = record.medications.filter(item => isCurrentMedication(item) && (!item.encounterId || item.encounterId === op.encounterId));
  const homeMedicines = (record.homeMedications || [])
    .filter(item => item.status === 'Taking' && !homeCourseEnded(item) && (!item.from || item.from <= today))
    .filter(item => item.hold || item.lastTaken || !currentMedicines.some(medicine => sameMedicine(item, medicine) && item.dose === medicine.dose))
    .map(item => ({ id: item.id, name: item.name, dose: item.dose, route: item.route, source: item.source,
      ...(item.lastTaken ? { lastTaken: item.lastTaken } : {}),
      ...(item.hold ? { hold: { reason: item.hold.reason, at: item.hold.at, by: item.hold.by } } : {}) }));
  const critical = criticalHistory(op, operations);
  const allergies = realAllergies(patient);
  const risks = [
    ...allergies.map(allergy => ({ text: 'Allergy: {allergy}', params: { allergy } })),
    ...(patient.age >= 70 ? [{ text: 'Age 70 or over', params: {} }] : []),
    ...(op.isolation ? [{ text: 'Contact isolation needed', params: {} }] : []),
    ...critical.map(event => ({ text: 'Earlier critical event: {event}', params: { event: event.label } })),
  ];
  return {
    operation: op.label, date: op.start || op.desiredDate, priority: op.priority,
    patient: { age: patient.age, sex: patient.sex, weightKg: patient.weightKg, bloodType: patient.bloodType },
    allergies: !allergies.length && patient.allergies?.includes(emptyListText.allergies) ? [emptyListText.allergies] : allergies, conditions: patient.conditions,
    diagnoses: encounterDiagnoses(record, op.encounterId).map(item => item.code),
    medications: currentMedicines.map(item => `${item.name} ${item.dose}`),
    homeMedicines,
    vitals: vitals ? vitals.values : null,
    labs: latestLabs(record),
    previous: previousAnaesthesia(op, operations).map(item => ({ id: item.id, label: item.label, date: item.start, form: item.anaesthesia.forms.at(-1)?.label || '' })),
    risks,
  };
}

// ---- Anaesthesia record ----
export const drugUnits = ['mg', 'mcg', 'g', 'mL', '%', 'IU', 'mmol'];
// Device parameters the demo generators produce; base and spread give plausible adult values.
export const deviceParameters = [
  { id: 'hr', label: 'Heart rate', unit: '/min', device: 'monitor', base: 72, spread: 8, range: [20, 250] },
  { id: 'sbp', label: 'Systolic BP', unit: 'mmHg', device: 'monitor', base: 118, spread: 12, range: [40, 260] },
  { id: 'dbp', label: 'Diastolic BP', unit: 'mmHg', device: 'monitor', base: 68, spread: 8, range: [20, 160] },
  { id: 'spo2', label: 'SpO₂', unit: '%', device: 'monitor', base: 98, spread: 1.5, range: [50, 100] },
  { id: 'rr', label: 'Respiratory rate', unit: '/min', device: 'monitor', base: 12, spread: 2, range: [0, 60] },
  { id: 'temp', label: 'Temperature', unit: '°C', device: 'monitor', base: 36.4, spread: 0.3, decimals: 1, range: [30, 43] },
  { id: 'bis', label: 'BIS', unit: '', device: 'monitor', base: 45, spread: 6, range: [0, 100] },
  { id: 'etco2', label: 'EtCO₂', unit: 'kPa', device: 'machine', base: 4.8, spread: 0.3, decimals: 1, range: [0, 15] },
  { id: 'tv', label: 'Tidal volume', unit: 'mL', device: 'machine', base: 480, spread: 30, range: [0, 2000] },
  { id: 'peep', label: 'PEEP', unit: 'cmH₂O', device: 'machine', base: 5, spread: 0, range: [0, 30] },
  { id: 'ppeak', label: 'Peak pressure', unit: 'cmH₂O', device: 'machine', base: 18, spread: 2, range: [0, 60] },
  { id: 'fio2', label: 'FiO₂', unit: '%', device: 'machine', base: 50, spread: 0, range: [21, 100] },
  { id: 'mac', label: 'MAC', unit: '', device: 'machine', base: 1, spread: 0.1, decimals: 1, range: [0, 3] },
  { id: 'pain', label: 'Pain (NRS 0–10)', unit: '', device: 'manual', base: 2, spread: 0, range: [0, 10] },
  { id: 'aldrete', label: 'Aldrete score (0–10)', unit: '', device: 'manual', base: 9, spread: 0, range: [0, 10] },
  { id: 'ponv', label: 'PONV (0 none, 1 mild, 2 severe)', unit: '', device: 'manual', base: 0, spread: 0, range: [0, 2] },
];
// Parameters in use by default: the full machine set under general anaesthesia, monitoring only otherwise.
export const defaultParameters = kind => kind === 'General' ? deviceParameters.filter(item => item.device !== 'manual').map(item => item.id) : ['hr', 'sbp', 'dbp', 'spo2', 'rr', 'temp'];
export const recoveryParameters = ['hr', 'sbp', 'dbp', 'spo2', 'rr', 'temp', 'pain', 'aldrete', 'ponv'];
// Deterministic noise so a demo import always yields the same values for the same case and minute.
function noise(seed) {
  let hash = 2166136261;
  for (const character of seed) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return ((hash >>> 0) % 2001) / 1000 - 1;
}
// Five-minute samples of the given parameters between two instants, as a connected device would store them.
export function deviceSamples(seed, from, to, parameterIds, device) {
  const parameters = deviceParameters.filter(item => parameterIds.includes(item.id) && item.device === device), samples = [];
  if (!parameters.length) return samples;
  for (let at = Math.ceil(Date.parse(from) / 300000) * 300000; at <= Date.parse(to); at += 300000) {
    samples.push({ time: new Date(at).toISOString(), source: device, values: Object.fromEntries(parameters.map(item => {
      const value = Math.min(item.range[1], item.base + item.spread * noise(`${seed}:${item.id}:${at}`));
      return [item.id, Number(value.toFixed(item.decimals || 0))];
    })) });
  }
  return samples;
}
// A manual observation takes precedence over a device value at the same instant.
export const sampleSource = (sample, id) => sample.sources?.[id] || sample.source;
export function mergeSamples(existing, added) {
  const key = item => item.phase + '|' + item.time;
  const byTime = new Map(existing.map(item => [key(item), item]));
  for (const sample of added) {
    const row = byTime.get(key(sample));
    if (!row) { byTime.set(key(sample), sample); continue; }
    const values = { ...row.values }, sources = { ...row.sources }, authors = { ...row.authors };
    let changed = false;
    for (const [id, value] of Object.entries(sample.values)) {
      if (Object.hasOwn(values, id) && sample.source !== 'manual') continue;
      values[id] = value;
      if (sample.source === row.source) delete sources[id]; else sources[id] = sample.source;
      if (sample.authors?.[id]) authors[id] = sample.authors[id];
      changed = true;
    }
    if (changed) byTime.set(key(sample), { ...row, values, sources, authors });
  }
  return [...byTime.values()].toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
}
// Window a device import covers: from the device start (in the room or recovery arrival) to the end event or now.
// While an anaesthesia record is open, the demo monitor and machine file a five-minute set by themselves (source 'auto').
export function autoSamples(op, now) {
  const anaesthesia = op.anaesthesia, start = ['anaesthesia-start', 'in-room'].map(key => eventTime(op, key)).find(Boolean);
  if (!anaesthesia?.forms?.length || anaesthesia.completedAt || !start) return op;
  const end = ['anaesthesia-end', 'out-room'].map(key => eventTime(op, key)).find(Boolean), to = end && Date.parse(end) < Date.parse(now) ? end : now;
  const added = ['monitor', 'machine'].flatMap(device => deviceSamples(`${op.id}:anaesthesia`, start, to, anaesthesia.parameters, device).map(item => ({ ...item, source: 'auto', phase: 'anaesthesia' })));
  return { ...op, anaesthesia: { ...anaesthesia, samples: mergeSamples(anaesthesia.samples, added) } };
}
export function importWindow(op, phase, now = getDemoNow()) {
  const [startKeys, endKeys] = phase === 'recovery' ? [['recovery-arrival'], ['recovery-discharge']] : [['anaesthesia-start', 'in-room'], ['anaesthesia-end', 'out-room']];
  const from = startKeys.map(key => eventTime(op, key)).find(Boolean);
  if (!from) fail(409, phase === 'recovery' ? 'Record the arrival in the recovery room first.' : 'Record the patient in the operating room or the anaesthesia start first.');
  const end = endKeys.map(key => eventTime(op, key)).find(Boolean);
  return { from, to: end && Date.parse(end) < Date.parse(now) ? end : now };
}
// Syringe pumps report the amount given since the last reading (demo rates per kg).
const pumpDrugs = { Propofol: { unit: 'mg', perKgHour: 6 }, Remifentanil: { unit: 'mcg', perKgHour: 9 } };
export function pumpEntries(op, weightKg, from, to) {
  const form = currentForm(op), hours = Math.max(0, (Date.parse(to) - Date.parse(from)) / 3600000);
  return listOf(form?.drugs).map(line => Object.entries(pumpDrugs).find(([drug]) => line.startsWith(drug))).filter(Boolean)
    .map(([drug, rate]) => ({ time: to, drug: `${drug} (infusion)`, dose: Math.round(rate.perKgHour * (weightKg || 70) * hours), unit: rate.unit, source: 'pump' })).filter(item => item.dose > 0);
}
export const currentForm = op => op.anaesthesia?.forms.at(-1) || null;
export function drugTotals(op) {
  const totals = new Map();
  for (const item of op.anaesthesia?.drugs || []) { const key = `${item.drug.replace(/ \(infusion\)$/, '')}|${item.unit}`; totals.set(key, (totals.get(key) || 0) + item.dose); }
  return [...totals].map(([key, dose]) => { const [drug, unit] = key.split('|'); return { drug, unit, dose: Number(dose.toFixed(2)) }; });
}
// Predefined mandatory fields checked before the anaesthesia case can be completed.
export function anaesthesiaMissing(op) {
  return [
    !op.assessment?.signedAt && 'Signed pre-anaesthesia assessment with ASA class',
    !currentForm(op) && 'Anaesthesia form',
    !op.anaesthesia?.drugs.length && 'At least one administered drug',
    !eventTime(op, 'anaesthesia-start') && 'Anaesthesia start',
    !eventTime(op, 'anaesthesia-end') && 'Anaesthesia end',
    !op.anaesthesia?.samples.some(item => item.phase !== 'recovery') && 'Monitoring values',
  ].filter(Boolean);
}
// Time intervals calculated from the recorded timestamps.
const intervalDefinitions = [['Time in operating room', 'in-room', 'out-room'], ['Anaesthesia time', 'anaesthesia-start', 'anaesthesia-end'], ['Surgery time (incision to closure)', 'incision', 'closure'], ['Anaesthesia start to incision', 'anaesthesia-start', 'incision'], ['Closure to leaving the room', 'closure', 'out-room'], ['Recovery room stay', 'recovery-arrival', 'recovery-discharge']];
export function intervals(op) {
  const rows = intervalDefinitions.map(([label, from, to]) => ({ label, minutes: eventTime(op, from) && eventTime(op, to) ? Math.round((Date.parse(eventTime(op, to)) - Date.parse(eventTime(op, from))) / 60000) : null }));
  rows.push({ label: 'Start delay against the plan', minutes: op.start && eventTime(op, 'in-room') ? Math.round((Date.parse(eventTime(op, 'in-room')) - Date.parse(op.start)) / 60000) : null });
  return rows;
}
// Health Insurance Fund services entered automatically when a trigger happens; each trigger once per case.
export function servicesFor(op, trigger, config, at) {
  if (op.services?.some(item => item.trigger === trigger)) return op.services;
  const own = [];
  const addProcedure = (ncsp, service) => {
    const key = 'ncsp:' + ncsp;
    const seed = seedConfig.services.find(item => item.id === service?.serviceId || item.id === service?.id);
    const explicit = service?.hif && (!seed || seed.ncsp !== ncsp || seed.hif !== service.hif);
    const mapped = !explicit && tariffLinks.get(key);
    if (!service?.hif && !mapped) return;
    const label = service?.label || nationalOperations.get('ncsp-' + ncsp)?.label || ncsp;
    own.push({ code: service?.hif || mapped.slice(3), label, ...(ncsp ? { ncsp } : {}), ...(mapped ? { tariffKey: key } : {}) });
  };
  const local = code => config.services?.find(item => item.ncsp === code && item.hif);
  if (trigger === 'Operation completed') {
    // The operative note describes the procedure performed. A directly ordered tariff
    // or an explicit local HIF mapping retains its original operating-room code.
    const primary = op.note?.primary || op.ncsp;
    if (op.serviceId?.startsWith('tk-') || !primary || primary === op.ncsp) addProcedure(op.ncsp, op);
    else addProcedure(primary, local(primary));
    for (const code of new Set(op.note?.secondary || [])) if (code !== primary) addProcedure(code, local(code));
  }
  // A further surgeon's signed note adds its own codes: at completion, or when signed after it ("Operation note signed · name").
  const extra = surgeonNotes(op).filter(note => trigger === 'Operation completed' || trigger === 'Operation note signed · ' + note.signedBy);
  const billed = new Set([...(op.services || []), ...own].map(item => item.ncsp));
  for (const code of new Set(extra.flatMap(note => [note.primary, ...note.secondary]))) if (!billed.has(code)) addProcedure(code, local(code));
  const automatic = config.codes.filter(item => item.trigger === trigger).map(({ code, label }) => ({ code, label }));
  return [...(op.services || []), ...[...own, ...automatic].map(item => ({ ...item, trigger, at }))];
}

// ---- Surgical counts ----
export const countPhases = ['before', 'closure', 'end'], countItems = ['swabs', 'needles', 'instruments'];
// Items whose closure or end count differs from the count before incision.
export const countDiscrepancies = counts => countItems.filter(item => counts?.before && ['closure', 'end'].some(phase => counts[phase] && counts[phase][item] !== counts.before[item]));
export function draftCount(counts, body, stamp) {
  if (!countPhases.includes(body.phase) || countItems.some(item => !Number.isInteger(body[item]) || body[item] < 0 || body[item] > 999)) throw new Error('Enter whole counts of swabs, needles and instruments for a count phase.');
  const explanation = typeof body.explanation === 'string' ? body.explanation.trim().slice(0, 500) : counts?.explanation || '';
  return { ...counts, [body.phase]: { ...Object.fromEntries(countItems.map(item => [item, body[item]])), ...stamp }, explanation };
}

// ---- Materials and implants ----
// Reads a scanned code: GS1 human-readable "(01)GTIN(10)LOT(21)SERIAL" or the bare item number.
export function parseBarcode(code) {
  const text = String(code || '').trim();
  if (/^\d{8,14}$/.test(text)) return { gtin: text.padStart(14, '0'), lot: '', serial: '' };
  const parts = [...text.matchAll(/\((01|10|17|21)\)([^()]*)/g)];
  if (!parts.length || parts.map(match => match[0]).join('') !== text || parts[0][1] !== '01' || new Set(parts.map(match => match[1])).size !== parts.length) fail(400, 'The barcode could not be read.');
  const values = Object.fromEntries(parts.map(match => [match[1], match[2]]));
  if (!/^\d{14}$/.test(values['01']) || ['10', '21'].some(key => values[key] && !/^[\w-]{1,20}$/.test(values[key]))) fail(400, 'The barcode could not be read.');
  let expiry;
  if (values['17'] !== undefined) {
    if (!/^\d{6}$/.test(values['17'])) fail(400, 'Scan an expiry date with a real calendar day.');
    const currentYear = Number(tallinnDate(getDemoNow()).slice(0, 4)), shortYear = Number(values['17'].slice(0, 2));
    let year = Math.floor(currentYear / 100) * 100 + shortYear;
    if (year > currentYear + 49) year -= 100;
    if (year < currentYear - 50) year += 100;
    const month = Number(values['17'].slice(2, 4)), day = Number(values['17'].slice(4));
    expiry = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!day || !month || month > 12 || new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) !== expiry) fail(400, 'Scan an expiry date with a real calendar day.');
  }
  return { gtin: values['01'], lot: values['10'] || '', serial: values['21'] || '', ...(expiry ? { expiry } : {}) };
}
// Catalogue items whose stock is below their minimum (both entered).
export const lowStock = materials => materials.filter(item => Number.isInteger(item.stock) && Number.isInteger(item.minimum) && item.stock < item.minimum);
// kit: the sterile supply system's answer for an instrument set batch (cycle, release, expiry); its expiry replaces a typed one.
export function draftMaterial(input, config, kit = null) {
  const scanned = input.source === 'scanner' ? parseBarcode(input.barcode) : null;
  if (!['scanner', 'manual'].includes(input.source)) fail(400, 'Choose manual entry or the barcode scanner.');
  // 'other': an implant not in the catalogue, named by hand; its lot or serial number is still required.
  const item = scanned ? config.materials.find(entry => entry.barcode.padStart(14, '0') === scanned.gtin) : input.itemId === 'other' ? { id: null, label: cleanText(input.label, 120) ?? fail(400, 'Enter the name of the implant (1 to 120 characters).'), kind: 'Implant', barcode: '' } : config.materials.find(entry => entry.id === input.itemId);
  if (input.label !== undefined && input.itemId !== 'other') fail(400, 'The request contains an unsupported field.');
  if (!item) fail(400, scanned ? 'No catalogue item has this barcode.' : 'Choose an item from the catalogue.');
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 50) fail(400, 'Enter a quantity from 1 to 50.');
  const lot = scanned?.lot || optionalText(input.lot, 'Lot', 20), serial = scanned?.serial || optionalText(input.serial, 'Serial number', 20);
  const expiry = kit?.expiry || scanned?.expiry || input.expiry || null;
  if (expiry && (!/^\d{4}-\d\d-\d\d$/.test(expiry) || !Number.isFinite(Date.parse(expiry)) || new Date(expiry).toISOString().slice(0, 10) !== expiry)) fail(400, 'Choose a valid material expiry date.');
  const expired = expiry && expiry < tallinnDate(getDemoNow());
  if (expired && item.kind !== 'Instrument set') fail(409, 'This material has expired and cannot be used.');
  const warnings = [...(kit && !kit.released ? ['Sterile kit not released. Use recorded.'] : []), ...(expired ? ['Sterile kit expired. Use recorded.'] : [])];
  if (item.kind === 'Instrument set' && !lot) fail(400, 'Record the lot of a sterile instrument set.');
  // An implant whose label is unreadable is recorded with the reason instead of a made-up lot; a size when the catalogue name has none.
  const size = optionalText(input.size, 'Size', 40), noTraceReason = optionalText(input.noTraceReason, 'Reason', 200);
  if ((size || input.noTraceReason !== undefined) && item.kind !== 'Implant') fail(400, 'A size or a missing lot and serial number is recorded for implants only.');
  if (input.noTraceReason !== undefined && (lot || serial)) fail(400, 'Leave lot and serial empty when they are not available.');
  if (item.kind === 'Implant' && !lot && !serial && !noTraceReason) fail(400, input.noTraceReason !== undefined ? 'Enter why the lot or serial number is not available.' : 'Record the lot or serial number of an implant.');
  return { itemId: item.id, label: item.label, kind: item.kind, barcode: item.barcode, quantity: input.quantity, lot, serial, ...(size ? { size } : {}), ...(noTraceReason ? { noTraceReason } : {}), ...(expiry ? { expiry } : {}), source: input.source, ...(kit ? { cycleId: kit.cycleId, releaseStatus: kit.released ? 'Released' : 'Not released' } : {}), ...(warnings.length ? { warnings } : {}), ...(item.kind === 'Implant' ? { mrStatus: item.mrStatus || 'Unknown', mrConditions: item.mrConditions || '' } : {}) };
}
export const implantsOf = operations => operations.flatMap(op => (op.materials || []).filter(item => item.kind === 'Implant').map(item => ({ ...item, operationId: op.id, patientId: op.patientId, operation: op.label, date: eventTime(op, 'incision') || op.start })));
export function searchImplants(operations, records, query) {
  const words = String(query || '').toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return implantsOf(operations).filter(item => {
    const patient = records.find(record => record.patient.id === item.patientId)?.patient;
    const text = [item.label, item.lot, item.serial, item.barcode, item.operation, patient?.name, patient?.personalCode].join(' ').toLocaleLowerCase();
    return words.every(word => text.includes(word));
  });
}

// ---- Overview and statistics ----
// Gastroscopies and colonoscopies booked in Schedule > Procedures, as Endoscopy suite cases for the statistics (done: planned start to planned end).
export function endoscopyCases(serviceOrders = [], services = []) {
  const endoscopy = services.filter(item => item.specialty === 'Endoscopy');
  return serviceOrders.filter(order => order.plannedAt && endoscopy.some(item => item.id === order.serviceId)).map(order => {
    const service = endoscopy.find(item => item.id === order.serviceId), end = new Date(Date.parse(order.plannedAt) + service.minutes * 60000).toISOString();
    return { id: order.id, label: service.label, theatreId: 'ENDO', start: order.plannedAt, minutes: service.minutes, cleaning: 0, priority: 'Elective', status: order.status === 'Cancelled' ? 'Cancelled' : 'Scheduled', events: order.status === 'Done' ? [{ key: 'in-room', time: order.plannedAt }, { key: 'out-room', time: end }] : [], cancellation: { reason: order.reason || '', category: 'Other reason' } };
  });
}
export function theatreStatistics(operations, config, from, days) {
  const end = addDays(from, days), inRange = op => op.start && tallinnDate(op.start) >= from && tallinnDate(op.start) < end;
  return config.theatres.map(theatre => {
    let open = 0;
    for (let day = 0; day < days; day++) { const date = addDays(from, day); if (!holidayOn(date) && theatre.weekdays.split(',').map(Number).includes(weekdayOf(date))) open += minutesOf(theatre.to) - minutesOf(theatre.from); }
    const ops = operations.filter(op => op.theatreId === theatre.id && inRange(op)), active = ops.filter(op => op.status !== 'Cancelled');
    const used = active.reduce((sum, op) => sum + (eventTime(op, 'in-room') && eventTime(op, 'out-room') ? (Date.parse(eventTime(op, 'out-room')) - Date.parse(eventTime(op, 'in-room'))) / 60000 : 0), 0);
    const surgery = active.map(op => intervals(op)[2].minutes).filter(value => value !== null);
    return { theatre, open, cancellationReasons: ops.filter(op => op.status === 'Cancelled').map(op => ({ operationId: op.id, label: op.label, reason: op.cancellation?.reason || '', category: op.cancellation?.category || 'Other reason' })), planned: active.reduce((sum, op) => sum + op.minutes + op.cleaning, 0), used: Math.round(used), count: active.length, emergency: active.filter(op => op.priority === 'Emergency').length, cancelled: ops.length - active.length, averageSurgery: surgery.length ? Math.round(surgery.reduce((a, b) => a + b, 0) / surgery.length) : null };
  });
}
export function materialUse(operations, from, days) {
  const end = addDays(from, days), rows = new Map();
  for (const op of operations.filter(item => item.start && tallinnDate(item.start) >= from && tallinnDate(item.start) < end)) {
    for (const item of op.materials || []) { const row = rows.get(item.itemId || item.label) || { label: item.label, kind: item.kind, quantity: 0, operations: new Set() }; row.quantity += item.quantity; row.operations.add(op.id); rows.set(item.itemId || item.label, row); }
    for (const id of op.equipmentIds || []) { const row = rows.get(`equipment:${id}`) || { label: id, kind: 'Additional tool', quantity: 0, operations: new Set() }; row.quantity += 1; row.operations.add(op.id); rows.set(`equipment:${id}`, row); }
  }
  return [...rows.values()].map(row => ({ ...row, operations: row.operations.size }));
}

// ---- Intensive care (high-dependency units, levels 1 and 2) ----
// TISS-76 (Keene and Cullen 1983) with the Estonian item names in the locale file; points 1–4 per intervention and day.
const tiss = {
  4: ['Cardiac arrest or countershock within 48 hours', 'Controlled ventilation with or without PEEP', 'Controlled ventilation with muscle relaxants', 'Balloon tamponade of varices', 'Continuous arterial infusion', 'Pulmonary artery catheter', 'Atrial or ventricular pacing', 'Haemodialysis in an unstable patient', 'Peritoneal dialysis', 'Induced hypothermia', 'Pressure-activated blood infusion', 'G-suit', 'Intracranial pressure monitoring', 'Platelet transfusion', 'Intra-aortic balloon pump', 'Emergency operation within 24 hours', 'Lavage of acute gastrointestinal bleeding', 'Emergency endoscopy or bronchoscopy', 'Vasoactive infusion, more than one drug'],
  3: ['Central parenteral nutrition', 'Pacemaker on standby', 'Chest drains', 'Intermittent mandatory or assisted ventilation', 'CPAP', 'Concentrated potassium via central line', 'Nasotracheal or orotracheal intubation', 'Blind intratracheal suctioning', 'Complex metabolic balance', 'More than 4 blood gas, coagulation or urgent tests per shift', 'More than 5 units of blood products in 24 hours', 'Unscheduled intravenous bolus medication', 'Vasoactive infusion, one drug', 'Continuous antiarrhythmic infusion', 'Cardioversion for arrhythmia', 'Hypothermia blanket', 'Arterial line', 'Acute digitalisation within 48 hours', 'Cardiac output measurement', 'Active diuresis for fluid overload or cerebral oedema', 'Active treatment of metabolic alkalosis', 'Active treatment of metabolic acidosis', 'Emergency thoracentesis, paracentesis or pericardiocentesis', 'Active anticoagulation in the first 48 hours', 'Phlebotomy for volume overload', 'More than 2 intravenous antibiotics', 'Treatment of seizures or metabolic encephalopathy within 48 hours', 'Complicated orthopaedic traction'],
  2: ['Central venous pressure monitoring', 'Two peripheral intravenous catheters', 'Haemodialysis in a stable patient', 'Tracheostomy within 48 hours', 'Spontaneous breathing via tracheal tube or tracheostomy', 'Enteral tube feeding', 'Replacement of excess fluid loss', 'Parenteral chemotherapy', 'Hourly neurological observations', 'Multiple dressing changes', 'Vasopressin infusion'],
  1: ['ECG monitoring', 'Hourly vital signs', 'One peripheral intravenous catheter', 'Chronic anticoagulation', 'Standard 24-hour intake and output', 'Urgent blood tests', 'Scheduled intermittent intravenous medication', 'Routine dressing changes', 'Standard orthopaedic traction', 'Tracheostomy care', 'Pressure ulcer care', 'Urinary catheter', 'Supplemental oxygen', 'Two or fewer intravenous antibiotics', 'Chest physiotherapy', 'Extensive wound, fistula or stoma irrigation, packing or debridement', 'Gastrointestinal decompression', 'Peripheral parenteral nutrition or lipid infusion'],
};
export const tissItems = Object.entries(tiss).toSorted(([a], [b]) => b - a).flatMap(([points, labels]) => labels.map((label, index) => ({ id: `t${points}-${index + 1}`, points: Number(points), label })));
// Care level classes: I under 10, II 10–19, III 20–39, IV 40 and over.
export const tissClass = total => total >= 40 ? 'IV' : total >= 20 ? 'III' : total >= 10 ? 'II' : 'I';
export function checkTiss(input, now = getDemoNow()) {
  if (!validDate(input.date) || input.date > tallinnDate(now) || input.date < addDays(tallinnDate(now), -7)) fail(400, 'Score a day within the last week.');
  if (!Array.isArray(input.items) || !input.items.length || input.items.some(id => !tissItems.some(item => item.id === id)) || new Set(input.items).size !== input.items.length) fail(400, 'Choose at least one TISS-76 intervention.');
  const total = tissItems.filter(item => input.items.includes(item.id)).reduce((sum, item) => sum + item.points, 0);
  return { date: input.date, items: tissItems.filter(item => input.items.includes(item.id)).map(item => item.id), total, level: tissClass(total) };
}
export const monitorDevices = [{ id: 'monitor-1', label: 'Bedside monitor 1 (demo)' }, { id: 'monitor-2', label: 'Bedside monitor 2 (demo)' }, { id: 'monitor-3', label: 'Bedside monitor 3 (demo)' }];
export const activityCategories = ['Procedure', 'Investigation', 'Nursing'];
export const commonActivities = {
  Procedure: ['Arterial line insertion', 'Central venous catheter insertion', 'Intubation', 'Extubation', 'Chest drain insertion', 'Bronchoscopy'],
  Investigation: ['Arterial blood gas', 'Bedside chest radiograph', 'Bedside ultrasound', 'Blood culture'],
  Nursing: ['Repositioning', 'Oral care', 'Endotracheal suctioning', 'Wound care', 'Fluid balance check'],
};
export function checkActivity(input, now = getDemoNow()) {
  if (!activityCategories.includes(input.category)) fail(400, 'Choose procedure, investigation or nursing.');
  const label = cleanText(input.label, 120) ?? fail(400, 'Name the activity (1 to 120 characters).');
  const time = instant(input.time, 'Choose the time of the activity.');
  if (Date.parse(time) > Date.parse(now) || Date.parse(time) < Date.parse(now) - 48 * 3600000) fail(400, 'Record activities of the last 48 hours.');
  return { category: input.category, label, time, note: optionalText(input.note, 'Note', 200) };
}
// Hourly sets from the bedside monitor (demo) since the last observation, at most 12 hours back; complete sets get NEWS2 on the chart.
export function monitorSets(record, now = getDemoNow()) {
  const recorded = (record.vitals || []).filter(item => item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const base = { heartRate: 80, systolic: 120, diastolic: 70, respiratoryRate: 16, spo2: 96, temperature: 37, ...Object.fromEntries(Object.entries(recorded.at(-1)?.values || {}).filter(([, value]) => typeof value === 'number')) };
  const from = Math.max(Date.parse(now) - 12 * 3600000, recorded.length ? Date.parse(recorded.at(-1).time) + 3600000 : 0), sets = [];
  // SIM17: oxygen under active respiratory support; ACVPU from the latest RASS (-1 to -3 voice, -4 pain, -5 unresponsive).
  const support = (record.specialties || []).findLast(item => item.kind === 'respiratorySupport' && item.status === 'Active');
  const rass = (record.scores || []).filter(item => item.scoreId === 'rass' && item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
  const level = rass ? rass.correction?.total ?? rass.total : 0;
  const oxygen = Boolean(support && support.values?.mode !== 'Room air'), consciousness = level >= 0 ? 'A' : level >= -3 ? 'V' : level === -4 ? 'P' : 'U';
  for (let at = Math.ceil(from / 3600000) * 3600000; at <= Date.parse(now); at += 3600000) {
    const vary = (key, spread, decimals = 0) => Number((base[key] + spread * noise(`${record.patient.id}:${key}:${at}`)).toFixed(decimals));
    sets.push({ time: new Date(at).toISOString(), values: { heartRate: vary('heartRate', 6), systolic: vary('systolic', 8), diastolic: vary('diastolic', 5), respiratoryRate: vary('respiratoryRate', 2), spo2: Math.min(100, vary('spo2', 1)), temperature: vary('temperature', 0.2, 1), oxygen, consciousness } });
  }
  return sets;
}
// What the connected infusion pumps report for the patient's running infusions (demo: rates from the prescriptions).
export function pumpReadings(record, now = getDemoNow()) {
  return record.medications.filter(item => isInfusion(item) && item.status === 'Active').map(item => {
    const state = infusionState(record, item, new Date(Date.parse(now) - 3600000).toISOString(), now);
    const rate = state.rate ?? item.infusion.rate ?? null;
    const bagMl = Number(String(item.dose).match(/([\d,]+) mL$/)?.[1]?.replace(/,/g, '')) || null;
    const additives = (item.infusion.additives || []).map(additive => ({ ...additive, concentrationMmolL: bagMl && Number.isFinite(additive.mmol) ? Math.round(additive.mmol / bagMl * 10000) / 10 : null }));
    return { medicationId: item.id, name: item.name, running: state.running, rate, unit: item.infusion.unit, additives, volumeLastHour: Math.round(state.volume || 0) };
  });
}

// ---- Seeded cases ----
// Empty case sections every new request starts with.
// Premedication lines are free text given by the ward nurses, so the prescribing allergy checks run on the medicines they name:
// a recorded allergy blocks the set; a penicillin allergy with a cephalosporin is a caution to confirm.
export function premedicationAllergies(set, patient) {
  const allergies = [...(patient?.allergies || []), ...(patient?.allergyDetails || []).map(item => item.allergen)].join(' ').toLowerCase();
  return listOf(set?.lines).flatMap(line => formulary.filter(drug => line.toLowerCase().includes(drug.name.toLowerCase())).map(drug => {
    const allergy = findAllergy(drug.id, patient || { allergies: [] });
    if (allergy) return { line, medicine: drug.name, allergy, block: true };
    return drug.allergyClass === 'cephalosporin' && /penicil|penitsill/.test(allergies) ? { line, medicine: drug.name, allergy: 'Penicillin', block: false } : null;
  })).filter(Boolean);
}
// Lines of a premedication set with their edited text (medicine, dose, route) and timing: an hour before the planned start,
// on call to theatre (due at the planned start), or a set time. Without edits the set is ordered as configured.
export const premedicationTimings = ['plan', 'on-call', 'time'];
export function premedicationItems(set, input, { start, now = getDemoNow() }) {
  const lines = listOf(set.lines), items = input ?? lines.map(text => ({ text, timing: 'plan' }));
  if (!Array.isArray(items) || items.length !== lines.length) fail(400, 'Give each line of the order set its dose and timing.');
  return items.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(key => !['text', 'timing', 'time'].includes(key)) || !premedicationTimings.includes(item.timing) || (item.timing !== 'time' && item.time !== undefined)) fail(400, 'The request contains an unsupported field.');
    const text = cleanText(item.text, 200);
    if (!text || text.includes(';')) fail(400, 'Enter each premedication line with 1 to 200 characters and no semicolons.');
    const dueAt = item.timing === 'time' ? instant(item.time, 'Choose the time to give the premedication.') : item.timing === 'on-call' ? start || now : start ? new Date(Date.parse(start) - 3600000).toISOString() : now;
    if (item.timing === 'time' && (Date.parse(dueAt) < Date.parse(now) - 3600000 || Date.parse(dueAt) > Date.parse(now) + 30 * 86400000)) fail(400, 'Choose a premedication time from the last hour up to 30 days ahead.');
    return { text, timing: item.timing, dueAt };
  });
}

// Readiness of a case for theatre, derived from what is already recorded, with the owner of each item.
// gate: confirming without the item needs a reason; 'always': completing the operation too.
export function readiness(op, { record, orders = [], labResults = [] } = {}) {
  const prep = op.preparation || {}, assessment = op.assessment || {}, anaesthesia = needsAnaesthetist(op);
  const groupScreen = orders.filter(order => order.patientId === op.patientId && (!op.admissionChanges?.length || order.encounterId === op.encounterId) && order.status !== 'cancelled' && orderTestIds(order).includes('groupscreen'));
  const anticoagulated = (record?.medications || []).some(item => isCurrentMedication(item) && groupOf(item.drugId) === 'anticoagulant');
  // by: who actually recorded a done item (SIM14 2An6: not the owner role when someone else recorded it).
  return [
    { label: 'Consent for surgery', owner: 'Surgeon', done: Boolean(prep.consent), by: prep.consent?.by, gate: 'always' },
    anaesthesia && { label: 'Anaesthesia consent', owner: 'Anaesthetist', done: Boolean(prep['anaesthesia-consent']), by: prep['anaesthesia-consent']?.by, gate: 'always' },
    op.fields?.side !== 'Not applicable' && { label: 'Operation site marked', owner: 'Surgeon', done: Boolean(prep.site), by: prep.site?.by },
    anaesthesia && { label: 'Anaesthetist assigned', owner: 'Planning', done: Boolean(op.anaesthetistId), gate: 'confirm' },
    anaesthesia && { label: 'Anaesthesia assessment signed', owner: 'Anaesthetist', done: Boolean(assessment.signedAt), by: assessment.signedBy, gate: 'confirm' },
    anaesthesia && { label: 'Approved by anaesthetist', owner: 'Anaesthetist', done: Boolean(op.approval), by: op.approval?.by, gate: 'confirm' },
    { label: 'Fasting recorded', owner: 'Ward nurse', done: Boolean(assessment.lastSolids || prep.fasting), by: prep.fasting?.by || (assessment.lastSolids && assessment.savedBy) },
    (groupScreen.length || prep['blood-group']) && { label: 'Group and screen available', owner: anaesthesia ? 'Anaesthetist' : '', done: Boolean(prep['blood-group'] || groupScreen.some(order => labResults.some(row => row.orderId === order.id && row.status === 'Released'))) },
    anaesthesia && (anticoagulated || assessment.anticoagulant) && { label: 'Timing of the last anticoagulant dose', owner: 'Anaesthetist', done: Boolean(assessment.anticoagulantAt) },
  ].filter(Boolean);
}
// Gated readiness items still missing: at 'confirm' all gates, at 'complete' only consent.
export const readinessGaps = (op, stage = 'confirm') => readiness(op).filter(item => !item.done && item.gate && (stage === 'confirm' || item.gate === 'always')).map(item => item.label);
// Consent: who gave it; an emergency without capacity or a representative is recorded as such.
export const consentGivers = ['Patient', 'Legal representative', 'Not obtainable: emergency without capacity'];
// SIM14 2An11: how consent was given; an emergency without capacity is recorded by the giver above.
export const consentMethods = ['Written', 'Verbal'];
export const consentItems = ['consent', 'anaesthesia-consent'];
// SIM14 2An1: the on-call anaesthetists of a day (the roster names them) with their user accounts.
export const onCallAnaesthetists = (config, people, date) => config.onCall.filter(item => item.weekdays.split(',').map(Number).includes(weekdayOf(date)))
  .map(item => people.find(person => person.name === item.label && isAnaesthetist(person))).filter(Boolean);
export const blankCase = () => ({ theatreId: null, start: null, anaesthetistId: null, nurseId: null, nurseName: '', equipmentIds: [], preparation: {}, assessment: null, approval: null, confirmation: null, premedication: [], events: [], checklists: {}, anaesthesia: { forms: [], parameters: [], drugs: [], samples: [], critical: [], completedAt: null, completedBy: null }, note: null, materials: [], services: [], cancellation: null });
const at = (time, key, by) => ({ key, time, by });
const ercpForm = seedConfig.anaesthesiaForms.find(item => item.id === 'ga-ett'), ercpParameters = defaultParameters('General');
const anaesthesiaPhase = samples => samples.map(item => ({ ...item, phase: 'anaesthesia' }));
const ercpSamples = mergeSamples(anaesthesiaPhase(deviceSamples('OP-MAYA-ERCP', '2026-09-13T06:00:00.000Z', '2026-09-13T07:00:00.000Z', ercpParameters, 'monitor')), anaesthesiaPhase(deviceSamples('OP-MAYA-ERCP', '2026-09-13T06:05:00.000Z', '2026-09-13T06:55:00.000Z', ercpParameters, 'machine')));
const recoverySamples = deviceSamples('OP-MAYA-ERCP-R', '2026-09-13T07:10:00.000Z', '2026-09-13T08:10:00.000Z', recoveryParameters, 'monitor').map(item => ({ ...item, phase: 'recovery' }));
// Maya's September ERCP (with a difficult airway that later cases show) and her waiting-list cholecystectomy.
export const seedOperations = [
  {
    ...blankCase(), id: 'OP-MAYA-ERCP', patientId: 'DEMO-2048', encounterId: 'previous', priority: 'Elective', urgency: null, serviceId: 'ercp', label: 'ERCP with sphincterotomy', category: 'Outside operating centre', ncsp: 'JKE18', hif: '7105', minutes: 45, cleaning: 10,
    surgeonId: 'demo-siim', anaesthetistId: 'demo-liis', nurseId: 'demo-piret', theatreId: 'ENDO', start: '2026-09-13T06:00:00.000Z', desiredDate: '2026-09-13', indication: 'Common bile duct stones', isolation: false, diagnosisCode: null, fields: {},
    status: 'Completed', requestedBy: 'Siim Pärn', requestedById: 'demo-siim', requestedAt: '2026-09-12T09:00:00.000Z', approval: { by: 'Liis Saar', at: '2026-09-12T12:05:00.000Z' }, confirmation: { by: 'Mart Kask', at: '2026-09-12T12:30:00.000Z' },
    assessment: { asa: 'II', airway: 'II', plannedForm: 'ga-ett', risks: 'Penicillin allergy.', recommendations: 'Prone position; have a videolaryngoscope ready.', fields: {}, signedBy: 'Liis Saar', signedAt: '2026-09-12T12:00:00.000Z' },
    events: [['05:30', 'ready-ward'], ['05:55', 'in-room'], ['06:00', 'anaesthesia-start'], ['06:06', 'intubation'], ['06:10', 'ready-surgery'], ['06:12', 'incision'], ['06:50', 'closure'], ['06:55', 'extubation'], ['07:00', 'anaesthesia-end'], ['07:05', 'out-room'], ['07:10', 'recovery-arrival'], ['08:10', 'recovery-discharge']].map(([clock, key]) => at(`2026-09-13T${clock}:00.000Z`, key, 'Piret Nõmm')),
    anaesthesia: {
      forms: [{ formId: ercpForm.id, label: ercpForm.label, kind: ercpForm.kind, drugs: ercpForm.drugs, from: '2026-09-13T06:00:00.000Z', by: 'Liis Saar' }], parameters: ercpParameters,
      drugs: [['06:01', 'Fentanyl', 100, 'mcg'], ['06:02', 'Propofol', 150, 'mg'], ['06:03', 'Rocuronium', 40, 'mg'], ['06:08', 'Sevoflurane', 2, '%'], ['06:52', 'Sugammadex', 200, 'mg']].map(([clock, drug, dose, unit]) => ({ time: `2026-09-13T${clock}:00.000Z`, drug, dose, unit, source: 'manual', by: 'Liis Saar' })),
      samples: [...ercpSamples, ...recoverySamples], critical: [{ id: 'airway', label: 'Difficult airway', time: '2026-09-13T06:06:00.000Z', note: 'Cormack–Lehane grade 3; intubated with a videolaryngoscope at the second attempt.', by: 'Liis Saar' }],
      completedAt: '2026-09-13T07:02:00.000Z', completedBy: 'Liis Saar',
    },
    note: { primary: 'JKE18', secondary: [], description: 'Cannulation of the common bile duct after sphincterotomy; two small stones extracted with a balloon. Free drainage at the end.', fields: {}, signedBy: 'Siim Pärn', signedAt: '2026-09-13T07:20:00.000Z' },
    services: [['7105', 'ERCP with sphincterotomy', 'Operation completed'], ['7201', 'Anaesthesia care', 'Anaesthesia completed'], ['7301', 'Recovery room care', 'Recovery room arrival']].map(([code, label, trigger]) => ({ code, label, trigger, at: '2026-09-13T07:10:00.000Z' })),
    version: 1,
  },
  {
    ...blankCase(), id: 'OP-MAYA-CHOLE', patientId: 'DEMO-2048', encounterId: 'current', priority: 'Elective', urgency: null, serviceId: 'lap-chole', label: 'Laparoscopic cholecystectomy', category: 'Operation', ncsp: 'JKA21', hif: '7101', minutes: 90, cleaning: 20,
    surgeonId: 'demo-mart', desiredDate: '2026-12-07', indication: 'Symptomatic gallstones with abnormal liver tests', isolation: false, diagnosisCode: 'K80.2', fields: { position: 'Supine, reverse Trendelenburg' },
    status: 'Requested', requestedBy: 'Mart Kask', requestedById: 'demo-mart', requestedAt: '2026-12-03T13:00:00.000Z', preparation: { indication: { by: 'Mart Kask', at: '2026-12-03T13:00:00.000Z' } }, version: 1,
  },
];
