// R10 administration rules, shared by the browser and the API: configurable catalogues (services with demo Health Insurance
// Fund codes, resources, organisation structure, document templates, user-defined data fields, incident types, billing
// rules, customers and payers, planned treatment volumes and a demo SNOMED CT subset), CSV import, code validity history,
// user-defined field validation and patient safety incidents.
import { getDemoNow, tallinnDate, addDays, panels, tests, validDate } from './model.js';
import { documentationTypes } from './documents.js';
import { clinics, fixedUnits } from './wards.js';
import { devices } from './outpatient.js';
import { demoIcd10 } from './icd10.js';

const fail = (status, message, details) => { throw Object.assign(new Error(message), { status, details }); };
export { validDate };
const cleanText = (value, maximum, multiline = false) => typeof value === 'string' && value.trim() && value.length <= maximum && !(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(value) ? value.trim() : null;
export const listOf = value => String(value || '').split(';').map(item => item.trim()).filter(Boolean);
const cents = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(Math.round(value * 100) - value * 100) < 1e-6;

// ---- Roles ----
export const isAdministrator = user => user?.admin === true;
export const canFillForms = user => ['doctor', 'resident', 'nurse', 'physiotherapist'].includes(user?.role);
export const canReportIncident = user => Boolean(user?.role);
export const canCorrectIncidentTime = (user, incident) => isAdministrator(user)
  ? ['Reported', 'Under review'].includes(incident.status)
  : canReportIncident(user) && incident.reportedById === user.id && incident.status === 'Reported';

// ---- Catalogue schemas ----
export const serviceKinds = ['Visit', 'Bed day', 'Lab test', 'Imaging', 'Procedure', 'Medicine', 'Operation', 'Co-payment'];
export const fieldTypes = ['Text', 'Number', 'Yes/No', 'Choice', 'Multiple choice', 'Date', 'Date and time', 'SNOMED CT concept'];
export const shownWhenOptions = ['Always', 'Female patients', 'Male patients', 'Adults (18+)', 'Children (under 18)'];
export const unitTypes = ['Hospital', 'Partner hospital', 'Centre', 'Department', 'Clinic', 'Ward'];
// Hospital levels of the hospital network (haigla liigid), highest first; a local hospital is entered as a general hospital.
// The member list of the hospital exchange carries the same value (server/ehr-membership.mjs).
export const hospitalLevels = ['Regional hospital', 'Central hospital', 'General hospital'];
export const resourceKinds = ['Room', 'Device', 'Bed', 'Material'];
export const payerTypes = ['Insurer', 'Organisation', 'Person'];
export const ruleChecks = ['Duplicate on the same day', 'Uncoded service', 'More than the limit per encounter'];
export const ruleLevels = ['Warn', 'Block entry', 'Block invoice'];
export const volumeLimits = ['Monitor only', 'Warn', 'Block'];
export const snomedHierarchies = ['Disorder', 'Finding', 'Procedure', 'Organism', 'Substance', 'Event'];
export const documentTypeOptions = ['Any', ...documentationTypes.map(item => item.id)];

const field = (id, label, more = {}) => ({ id, label, ...more });
const name = field('label', 'Name');
const optionalNumber = (id, label, range) => field(id, label, { number: range, optional: true });
export const adminCatalogues = {
  diagnosisCodes: { label: 'Local ICD-10 terms and releases', validity: true, fields: [name, field('code', 'ICD-10 code', { pattern: /^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/ }), field('et', 'Estonian term'), field('release', 'Classification release')] },
  services: { label: 'Services and Health Insurance Fund codes (demo)', validity: true, fields: [
    name, field('kind', 'Service kind', { options: serviceKinds }),
    field('source', 'Generated from', { optional: true, pattern: /^(?:(?:visit|bedday|lab|imaging|procedure|medicine|or|copay):[\w*-]+|radiotherapy:fraction)$/ }),
    field('codes', 'Codes (first: Health Insurance Fund)', { list: true, pattern: /^[A-Z0-9.]{3,10}$/ }),
    field('price', 'Price (€)', { decimal: [0, 100000] }), field('studyPrice', 'Clinical study price (€)', { decimal: [0, 100000], optional: true }),
    optionalNumber('minutes', 'Workload (min)', [1, 1440]), field('resource', 'Resource', { ref: 'resources', optional: true }),
    field('required', 'Required data', { list: true, optional: true }), field('linked', 'Linked materials and medicines', { list: true, optional: true }),
  ] },
  resources: { label: 'Rooms, devices, beds and materials', fields: [name, field('kind', 'Type', { options: resourceKinds }), field('unit', 'Unit', { ref: 'orgUnits' }), optionalNumber('stock', 'In stock', [0, 100000]), optionalNumber('minimum', 'Minimum stock', [0, 100000])] },
  orgUnits: { label: 'Organisation structure', fields: [name, field('type', 'Type', { options: unitTypes }), field('parent', 'Part of', { ref: 'orgUnits', optional: true }), field('staff', 'Staff', { staff: true, optional: true }), field('extraHomes', 'Additional home departments', { list: true, optional: true }), field('level', 'Hospital level', { options: hospitalLevels, optional: true })] },
  templates: { label: 'Document templates', validity: true, fields: [name, field('documentType', 'Document type', { options: documentTypeOptions }), field('body', 'Template text', { multiline: true })] },
  fields: { label: 'User-defined data fields', fields: [
    name, field('form', 'Form'), field('type', 'Type', { options: fieldTypes }), field('options', 'Options', { list: true, optional: true }),
    field('required', 'Required', { options: ['No', 'Yes'] }), optionalNumber('min', 'Minimum', [-100000, 100000]), optionalNumber('max', 'Maximum', [-100000, 100000]),
    field('shownWhen', 'Shown when', { options: shownWhenOptions }), field('code', 'Terminology code (system|code)', { optional: true, pattern: /^[A-Za-z][\w .-]{1,30}\|[\w.-]{1,30}$/ }),
  ] },
  incidentTypes: { label: 'Patient safety incident types', validity: true, fields: [name, field('category', 'Category', { options: ['Patient', 'Medication', 'Care process', 'Infection', 'Equipment', 'Other'] })] },
  rules: { label: 'Billing verification rules', fields: [name, field('check', 'Check', { options: ruleChecks }), field('kind', 'Service kind', { options: ['Any', ...serviceKinds] }), optionalNumber('limit', 'Limit', [1, 100]), field('level', 'Level', { options: ruleLevels })] },
  payers: { label: 'Customers and payers', fields: [name, field('type', 'Type', { options: payerTypes }), field('code', 'Registry or personal code', { pattern: /^\d{8,11}$/ }), field('email', 'E-mail', { optional: true, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ }), field('discount', 'Discount (%)', { number: [0, 100] })] },
  volumes: { label: 'Planned treatment volumes', fields: [name, field('kind', 'Service kind', { options: serviceKinds }), field('period', 'Month (YYYY-MM)', { pattern: /^20\d{2}-(0[1-9]|1[0-2])$/ }), field('planned', 'Planned volume', { number: [0, 100000] }), field('limit', 'Limit', { options: volumeLimits })] },
  snomed: { label: 'SNOMED CT subset (demo)', validity: true, fields: [field('conceptId', 'Concept ID', { pattern: /^\d{6,18}$/ }), field('label', 'English term'), field('et', 'Estonian term'), field('hierarchy', 'Hierarchy', { options: snomedHierarchies })] },
};
const validityFields = [field('validFrom', 'Valid from', { date: true, optional: true }), field('validTo', 'Valid to', { date: true, optional: true })];
export const fieldsOf = key => adminCatalogues[key].validity ? [...adminCatalogues[key].fields, ...validityFields] : adminCatalogues[key].fields;

// An entry is in use on a date when the date is inside its optional validity period. Expired entries stay readable on old records.
export const activeOn = (item, date = tallinnDate(getDemoNow())) => (!item.validFrom || item.validFrom <= date) && (!item.validTo || item.validTo >= date);

// ---- Demo seeds (fictional codes and prices, not the official Health Insurance Fund list) ----
const units = [
  ['central', 'Taara Regional Hospital', 'Hospital', '', '', 'Regional hospital'], ['lakeside', 'Uku General Hospital', 'Partner hospital', 'central', '', 'General hospital'],
  ['internal-centre', 'Internal medicine centre', 'Centre', 'central', ''], ['medicine', 'Internal medicine', 'Department', 'internal-centre', 'demo-andres; demo-siim; demo-eleri; demo-rasmus; demo-kai'],
  ['4b', 'Ward 4B', 'Ward', 'medicine', 'demo-jaana; demo-piret'], ['4a', 'Ward 4A', 'Ward', 'medicine', ''],
  ['clinic-medicine', 'Internal medicine outpatient clinic', 'Clinic', 'medicine', 'demo-eleri'], ['clinic-cardiology', 'Cardiology clinic', 'Clinic', 'internal-centre', ''], ['clinic-gastro', 'Gastroenterology clinic', 'Clinic', 'internal-centre', ''], ['clinic-dialysis', 'Dialysis unit', 'Clinic', 'internal-centre', ''],
  ['oncology', 'Oncology', 'Department', 'central', ''], ['clinic-oncology', 'Oncology outpatient clinic', 'Clinic', 'oncology', ''],
  ['surgery', 'General surgery', 'Department', 'central', 'demo-mart'], ['3a', 'Ward 3A', 'Ward', 'surgery', ''], ['clinic-surgery', 'Surgical outpatient clinic', 'Clinic', 'surgery', 'demo-mart'],
  ['emergency', 'Emergency medicine', 'Department', 'central', 'demo-mari; demo-toomas'], ['ed', 'Emergency department', 'Ward', 'emergency', ''],
  ['intensive-care', 'Anaesthesia and intensive care', 'Department', 'central', 'demo-liis'], ['icu', 'ICU', 'Ward', 'intensive-care', ''], ['recovery', 'Recovery', 'Ward', 'intensive-care', ''],
  // After intensive care, so the ward list keeps its order: departments with wards come in catalogue order.
  ['palliative-care', 'Palliative and hospice care', 'Department', 'central', ''], ['hospice', 'Hospice', 'Ward', 'palliative-care', ''],
  // SIM14: the women's clinic (centre) with obstetrics and neonatology.
  ['womens-centre', 'Women’s clinic', 'Centre', 'central', ''], ['obstetrics', 'Obstetrics', 'Department', 'womens-centre', 'demo-helenorg'],
  ['delivery', 'Delivery unit', 'Ward', 'obstetrics', 'demo-maret; demo-epp'], ['postnatal', 'Postnatal ward', 'Ward', 'obstetrics', 'demo-tiina'],
  ['clinic-obstetrics', 'Antenatal clinic', 'Clinic', 'obstetrics', 'demo-epp; demo-helenorg'],
  ['neonatology', 'Neonatology', 'Department', 'womens-centre', 'demo-marko'], ['nicu', 'NICU', 'Ward', 'neonatology', 'demo-kertu'],
  ['rheumatology', 'Rheumatology', 'Department', 'internal-centre', ''], ['nephrology', 'Nephrology', 'Department', 'internal-centre', ''],
  ['renal', 'Nephrology ward', 'Ward', 'nephrology', 'demo-renal-nurse'],
  ['diagnostics', 'Diagnostics centre', 'Centre', 'central', 'demo-anneli; demo-indrek'], ['rehabilitation', 'Rehabilitation', 'Department', 'central', 'demo-katrin'],
  // SIM16 (owner decision 8): radiology staff work in their own unit, not on the default ward.
  ['radiology', 'Radiology', 'Department', 'diagnostics', ''], ['radiology-unit', 'Radiology unit', 'Ward', 'radiology', 'demo-indrek; demo-radiographer'],
  // SIM17: a children's department with its own ward (single rooms, a parent may stay).
  ['paediatrics', 'Paediatric department', 'Department', 'central', ''], ['paed', 'Paediatric ward', 'Ward', 'paediatrics', ''],
  // A psychiatric department with a closed ward and an outpatient clinic.
  ['psychiatry', 'Psychiatric department', 'Department', 'central', 'demo-psychiatrist; demo-psych-resident'],
  ['psych', 'Psychiatric ward', 'Ward', 'psychiatry', 'demo-psych-nurse; demo-psych-nightnurse'],
  ['clinic-psychiatry', 'Psychiatric outpatient clinic', 'Clinic', 'psychiatry', 'demo-psychiatrist'],
];
const clinicUnit = { 'Internal medicine': 'clinic-medicine', Cardiology: 'clinic-cardiology', Gastroenterology: 'clinic-gastro', Dialysis: 'clinic-dialysis', Nephrology: 'clinic-dialysis', Oncology: 'clinic-oncology', Orthopaedics: 'clinic-surgery', 'General surgery': 'clinic-surgery', Obstetrics: 'clinic-obstetrics', Neonatology: 'neonatology', Psychiatry: 'clinic-psychiatry' };
const service = (id, label, kind, source, codes, price, more = {}) => ({ id, label, kind, source, codes, price, studyPrice: '', minutes: '', resource: '', required: '', linked: '', validFrom: '', validTo: '', ...more });
export const seedAdminConfig = {
  diagnosisCodes: demoIcd10.map(item => ({ id: 'icd-' + item.code.replace('.', '-'), label: item.name, code: item.code, et: item.et, release: 'Demo subset 2026', validFrom: '', validTo: '' })),
  services: [
    service('visit-outpatient', 'Specialist outpatient visit', 'Visit', 'visit:Outpatient', '3002', 31.5, { minutes: 20 }),
    service('visit-virtual', 'Virtual visit (demo)', 'Visit', 'visit:Virtual', 'DEMOVID', 15),
    service('visit-emergency', 'Emergency department visit', 'Visit', 'visit:Emergency', '3035', 64, { minutes: 45 }),
    service('bed-day', 'Bed day, general ward', 'Bed day', 'bedday:*', '2009', 128.4, { validFrom: '2026-01-01' }),
    service('bed-day-icu', 'Bed day, intensive care', 'Bed day', 'bedday:ICU', '2061', 980),
    // Psychiatric ward days (billing.js serviceRows passes the ward's department); the code is a demo placeholder.
    service('bed-day-psych', 'Bed day, psychiatry', 'Bed day', 'bedday:psychiatry', 'DEMOPSY', 142),
    // shortcut: TISS class mappings use explicit demo codes; replace them with the hospital-approved billing catalogue before real use.
    ...['I', 'II', 'III', 'IV'].map((level, index) => service(`tiss-${level}`, `Intensive care, TISS class ${level} (placeholder code, replace with the hospital's service code)`, 'Procedure', `procedure:tiss-${level}`, `DEMOTISS${index + 1}`, 0)),
    service('lab-sodium', 'Sodium', 'Lab test', 'lab:sodium', '66102', 1.38), service('lab-potassium', 'Potassium', 'Lab test', 'lab:potassium', '66103', 1.38),
    service('lab-creatinine', 'Creatinine', 'Lab test', 'lab:creatinine', '66104', 1.47), service('lab-crp', 'C-reactive protein', 'Lab test', 'lab:crp', '66111', 3.64),
    service('lab-hb', 'Haemoglobin', 'Lab test', 'lab:hb', '66200', 1.2), service('lab-other', 'Laboratory test, other', 'Lab test', 'lab:*', '66000', 2.5, { studyPrice: 1.9 }),
    service('img-radiograph', 'Radiograph', 'Imaging', 'imaging:Radiograph', '7901', 18.9, { resource: 'res-xray' }), service('img-ultrasound', 'Ultrasound examination', 'Imaging', 'imaging:Ultrasound', '7920', 34.6),
    service('img-ct', 'Computed tomography', 'Imaging', 'imaging:CT', '7940', 112.3, { studyPrice: 95 }), service('img-mri', 'Magnetic resonance imaging', 'Imaging', 'imaging:MRI', '7960', 189.7),
    service('img-other', 'Imaging examination, other', 'Imaging', 'imaging:*', '7900', 40),
    service('proc-endoscopy', 'Endoscopic procedure', 'Procedure', 'procedure:*', '7520', 96.2, { codes: '7520; UJD02', minutes: 30, resource: 'res-endoscopy', linked: 'Biopsy forceps; Lidocaine spray' }),
    service('proc-ecg', 'ECG recording', 'Procedure', '', '6301', 12.4, { minutes: 15 }),
    service('proc-wound', 'Wound care by a nurse', 'Procedure', '', '3110', 15.8, { minutes: 20, required: 'Wound location; Dressing used', linked: 'Dressing pack, sterile' }),
    service('proc-physio', 'Physiotherapy session', 'Procedure', '', '7710', 22.1, { minutes: 30, resource: 'res-gym' }),
    service('proc-consult', 'Consultation by another specialist', 'Procedure', '', '3004', 28.9, { minutes: 30 }),
    // SIM17: service orders coded by their own id (billing.js serviceRows); the chest drain uses its demo HIF code, an interpreter is not billed.
    service('proc-chest-drain', 'Chest drain insertion', 'Procedure', 'procedure:services-chest-drain', '7133', 86.4, { codes: '7133; GAA10', minutes: 30 }),
    service('proc-interpreter', 'Interpreter (not billed)', 'Procedure', 'procedure:services-interpreter', 'DEMOTLK', 0, { minutes: 30 }),
    service('medicine', 'Medicine administered in hospital', 'Medicine', 'medicine:*', '8000', 0),
    service('medicine-ceftriaxone', 'Ceftriaxone treatment day', 'Medicine', 'medicine:ceftriaxone', '8101', 9.6),
    service('rt-fraction', 'Radiotherapy fraction (demo)', 'Procedure', 'radiotherapy:fraction', '7501', 0),
    service('or-default', 'Operating room service', 'Operation', 'or:*', '7100', 350),
    service('copay-bedday', 'Bed-day fee (patient co-payment)', 'Co-payment', 'copay:bedday', 'OM01', 5),
    service('copay-visit', 'Visit fee (patient co-payment)', 'Co-payment', 'copay:visit', 'OM02', 5),
  ],
  resources: [
    ...clinics.flatMap(clinic => clinic.rooms.map(room => ({ id: `room-${room.toLowerCase().replace(/\W+/g, '-')}`, label: room, kind: 'Room', unit: clinicUnit[clinic.label], stock: '', minimum: '' }))),
    ...devices.map(device => ({ id: `device-${device.id}`, label: device.label, kind: 'Device', unit: clinicUnit[device.clinic] || (device.label.includes('ndoscop') ? 'clinic-gastro' : 'clinic-cardiology'), stock: '', minimum: '' })),
    { id: 'res-xray', label: 'X-ray room 1', kind: 'Room', unit: 'diagnostics', stock: '', minimum: '' },
    { id: 'res-endoscopy', label: 'Endoscopy tower 2', kind: 'Device', unit: 'clinic-gastro', stock: '', minimum: '' },
    { id: 'res-gym', label: 'Rehabilitation gym', kind: 'Room', unit: 'rehabilitation', stock: '', minimum: '' },
    { id: 'res-dressing', label: 'Dressing pack, sterile', kind: 'Material', unit: '4b', stock: 120, minimum: 40 },
    { id: 'res-cannula', label: 'IV cannula 20G', kind: 'Material', unit: '4b', stock: 35, minimum: 50 },
    { id: 'res-catheter', label: 'Urinary catheter 14 Ch', kind: 'Material', unit: '3a', stock: 18, minimum: 10 },
  ],
  orgUnits: units.map(([id, label, type, parent, staff, level = '']) => ({ id, label, type, parent, staff, level, extraHomes: id === '4b' ? 'rheumatology' : '' })),
  templates: [
    { id: 'tpl-anamnesis', label: 'Admission anamnesis', documentType: 'clinical', body: 'Complaints:\n\nHistory of present illness:\n\nPast medical history:\n\nMedicines:\n\nAllergies:\n\nStatus:\n\nPlan:', validFrom: '', validTo: '' },
    { id: 'tpl-daily', label: 'Daily progress note', documentType: 'clinical', body: 'Subjective:\n\nObjective:\n\nAssessment:\n\nPlan:', validFrom: '', validTo: '' },
    { id: 'tpl-nursing', label: 'Nursing admission assessment', documentType: 'nursing', body: 'Mobility:\n\nNutrition:\n\nSkin condition:\n\nFall risk:\n\nNursing plan:', validFrom: '', validTo: '' },
    { id: 'tpl-physio', label: 'Physiotherapy assessment', documentType: 'physiotherapy', body: 'Function:\n\nGoals:\n\nExercises:', validFrom: '', validTo: '' },
  ],
  fields: [
    { id: 'fld-smoking', label: 'Smoking status', form: 'Admission anamnesis', type: 'Choice', options: 'Never; Former; Current', required: 'Yes', min: '', max: '', shownWhen: 'Always', code: '' },
    { id: 'fld-alcohol', label: 'Alcohol units per week', form: 'Admission anamnesis', type: 'Number', options: '', required: 'No', min: 0, max: 200, shownWhen: 'Always', code: '' },
    { id: 'fld-symptoms', label: 'Presenting symptoms', form: 'Admission anamnesis', type: 'Multiple choice', options: 'Pain; Fever; Nausea; Shortness of breath', required: 'No', min: '', max: '', shownWhen: 'Always', code: '' },
    { id: 'fld-finding', label: 'Main finding', form: 'Admission anamnesis', type: 'SNOMED CT concept', options: '', required: 'No', min: '', max: '', shownWhen: 'Always', code: '' },
    { id: 'fld-pregnant', label: 'Pregnancy possible', form: 'Admission anamnesis', type: 'Yes/No', options: '', required: 'Yes', min: '', max: '', shownWhen: 'Female patients', code: '' },
    { id: 'fld-lmp', label: 'Last menstrual period', form: 'Admission anamnesis', type: 'Date', options: '', required: 'No', min: '', max: '', shownWhen: 'Female patients', code: '' },
    { id: 'fld-temperature', label: 'Body temperature on arrival', form: 'Nursing admission assessment', type: 'Number', options: '', required: 'No', min: 30, max: 43, shownWhen: 'Always', code: 'LOINC|8310-5' },
    { id: 'fld-fall-risk', label: 'Fall risk', form: 'Nursing admission assessment', type: 'Choice', options: 'Low; Medium; High', required: 'Yes', min: '', max: '', shownWhen: 'Always', code: '' },
    { id: 'fld-assessed', label: 'Assessed at', form: 'Nursing admission assessment', type: 'Date and time', options: '', required: 'No', min: '', max: '', shownWhen: 'Always', code: '' },
    { id: 'fld-ef', label: 'Ejection fraction (EF, %)', form: 'Echocardiography', type: 'Number', options: '', required: 'No', min: 0, max: 100, shownWhen: 'Always', code: 'LOCAL|EF' },
    { id: 'fld-safeguarding', label: 'Safeguarding check', form: 'Admission anamnesis', type: 'Choice', options: 'No concerns; Concern: social worker and child protection informed', required: 'Yes', min: '', max: '', shownWhen: 'Children (under 18)', code: '' },
  ],
  incidentTypes: [
    ['inc-fall', 'Fall', 'Patient'], ['inc-pressure', 'Pressure ulcer', 'Care process'], ['inc-medication', 'Medication error', 'Medication'],
    ['inc-identification', 'Wrong patient identification', 'Patient'], ['inc-infection', 'Wound infection', 'Infection'], ['inc-equipment', 'Equipment failure', 'Equipment'],
    ['inc-aggression', 'Violence or aggression', 'Patient'], ['inc-self-harm', 'Self-harm', 'Patient'], ['inc-other', 'Other incident', 'Other'],
  ].map(([id, label, category]) => ({ id, label, category, validFrom: '', validTo: '' })),
  rules: [
    { id: 'rule-duplicate', label: 'Same service twice on one day', check: 'Duplicate on the same day', kind: 'Any', limit: '', level: 'Warn' },
    { id: 'rule-uncoded', label: 'Service without a code', check: 'Uncoded service', kind: 'Any', limit: '', level: 'Block invoice' },
    { id: 'rule-procedure-limit', label: 'Same procedure more than four times in one encounter', check: 'More than the limit per encounter', kind: 'Procedure', limit: 4, level: 'Block entry' },
  ],
  payers: [
    { id: 'payer-hif', label: 'Health Insurance Fund (demo)', type: 'Insurer', code: '74000091', email: '', discount: 0 },
    { id: 'payer-heart-ee', label: 'Nordic Cardiorenal Trials (demo)', type: 'Organisation', code: '99900001', email: 'heart@example.test', discount: 0 },
    { id: 'payer-liver-ee', label: 'EHIS research unit (demo)', type: 'Organisation', code: '99900002', email: 'research@example.test', discount: 0 },
    { id: 'payer-northwind', label: 'Northwind Insurance (demo)', type: 'Insurer', code: '10000001', email: 'claims@northwind.example', discount: 0 },
    { id: 'payer-harbour', label: 'Harbour Logistics Ltd (demo)', type: 'Organisation', code: '10000002', email: 'billing@harbour.example', discount: 10 },
  ],
  volumes: [
    { id: 'vol-visits', label: 'Outpatient visits, December 2026', kind: 'Visit', period: '2026-12', planned: 120, limit: 'Block' },
    { id: 'vol-beddays', label: 'Bed days, December 2026', kind: 'Bed day', period: '2026-12', planned: 300, limit: 'Warn' },
    { id: 'vol-imaging', label: 'Imaging, December 2026', kind: 'Imaging', period: '2026-12', planned: 60, limit: 'Monitor only' },
  ],
  snomed: [],
};

// ---- Catalogue validation ----
function validValue(definition, value, { config, people, items }) {
  if (definition.number) return Number.isInteger(value) && value >= definition.number[0] && value <= definition.number[1];
  if (definition.decimal) return cents(value) && value >= definition.decimal[0] && value <= definition.decimal[1];
  if (definition.options) return definition.options.includes(value);
  if (definition.date) return validDate(value);
  if (definition.ref) return typeof value === 'string' && [...(config[definition.ref] || []), ...(definition.ref === 'orgUnits' ? items : [])].some(item => item.id === value.trim());
  if (definition.staff) return cleanText(value, 1000) && listOf(value).every(id => people.some(person => person.id === id)) && new Set(listOf(value)).size === listOf(value).length;
  if (!cleanText(value, definition.multiline ? 4000 : definition.list ? 1000 : 120, definition.multiline)) return false;
  return !definition.pattern || (definition.list ? listOf(value).every(part => definition.pattern.test(part)) : definition.pattern.test(value.trim()));
}

export const catalogueLimit = 20000;
// True when two entries of the same ICD-10 code have overlapping validity; sorted per code so a full release checks quickly.
export function overlapping(items) {
  const sorted = items.toSorted((a, b) => a.code < b.code ? -1 : a.code > b.code ? 1 : (a.validFrom || '0000') < (b.validFrom || '0000') ? -1 : 1);
  return sorted.some((item, index) => index > 0 && sorted[index - 1].code === item.code && (item.validFrom || '0000') <= (sorted[index - 1].validTo || '9999'));
}
// Validates a whole catalogue as the editor saves it; entries without an id are new. Throws with the entry and field.
export function checkItems(key, items, { config = {}, people = [] } = {}) {
  if (!Object.hasOwn(adminCatalogues, key)) fail(404, 'The catalogue was not found.');
  const definitions = fieldsOf(key);
  // Large enough for a full ICD-10 release or the Health Insurance Fund service list in one save, with the same checks per entry.
  if (!Array.isArray(items) || (!items.length && key !== 'snomed') || items.length > catalogueLimit) fail(400, 'Keep 1 to 20000 entries in a catalogue.');
  const result = items.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(id => id !== 'id' && !definitions.some(entry => entry.id === id))) fail(400, 'The request contains an unsupported field.');
    if (item.id !== undefined && (typeof item.id !== 'string' || !/^[\w-]{1,40}$/.test(item.id))) fail(400, 'The request contains an unsupported field.');
    const entry = item.id ? { id: item.id } : {};
    for (const definition of definitions) {
      const value = item[definition.id];
      if (definition.optional && (value === '' || value === undefined || value === null)) { entry[definition.id] = ''; continue; }
      if (!validValue(definition, value, { config, people, items })) fail(400, `Check the field “${definition.label}” in entry ${index + 1}.`, { code: 'field', entry: index + 1, field: definition.id });
      entry[definition.id] = typeof value === 'string' ? value.trim() : value;
    }
    if (entry.validFrom && entry.validTo && entry.validTo < entry.validFrom) fail(400, `Entry ${index + 1} must end on or after its start date.`);
    if (key === 'orgUnits' && entry.parent && entry.parent === entry.id) fail(400, `Entry ${index + 1} cannot be part of itself.`);
    if (key === 'fields' && ['Choice', 'Multiple choice'].includes(entry.type) && listOf(entry.options).length < 2) fail(400, `Entry ${index + 1} needs at least two options.`);
    if (key === 'fields' && entry.min !== '' && entry.max !== '' && entry.max < entry.min) fail(400, `Entry ${index + 1} must have a maximum of at least the minimum.`);
    return entry;
  });
  const labels = result.map(item => key === 'diagnosisCodes' ? `${item.code}|${item.release}` : item.label.toLocaleLowerCase());
  const ids = result.filter(item => item.id).map(item => item.id);
  if (new Set(labels).size !== labels.length || new Set(ids).size !== ids.length) fail(400, 'Each entry can be listed once.');
  if (key === 'diagnosisCodes' && overlapping(result)) fail(400, 'Validity periods of the same ICD-10 code must not overlap.');
  if (key === 'orgUnits') {
    // Every chain of parents must end at a top-level unit.
    for (const item of result.filter(entry => entry.id)) {
      const seen = new Set();
      for (let unit = item; unit?.parent; unit = result.find(entry => entry.id === unit.parent)) { if (seen.has(unit.id)) fail(400, 'A unit cannot be part of its own sub-unit.'); seen.add(unit.id); }
    }
    // Wards are where patients lie and beds stand (ehr/wards.js), so each one belongs to a department.
    const unit = id => result.find(entry => entry.id === id);
    result.forEach((entry, index) => { if (entry.type === 'Ward' && unit(entry.parent)?.type !== 'Department') fail(400, `Entry ${index + 1} is a ward, so it must be part of a department.`); });
    for (const entry of result.filter(item => item.extraHomes)) {
      const homes = listOf(entry.extraHomes);
      if (entry.type !== 'Ward' || entry.id === 'ed' || !homes.length || new Set(homes).size !== homes.length ||
          homes.some(id => id === entry.parent || id === 'emergency' || unit(id)?.type !== 'Department'))
        fail(400, 'Choose distinct additional home departments for an inpatient ward.');
    }
    for (const fixed of fixedUnits) if (unit(fixed.id)?.type !== fixed.type || (fixed.label && unit(fixed.id).label !== fixed.label)) fail(400, `Keep the unit ${fixed.label || 'Emergency medicine'} with its type and name: other modules use it.`);
  }
  return result;
}

// Changing the codes or price of a service never rewrites the past: the earlier values are kept with their validity period,
// and the new ones apply from the entry's own start date (or from today). Services added or unchanged keep their history.
export function withCodeHistory(before, after, today) {
  return after.map(item => {
    const previous = before.find(entry => entry.id === item.id);
    if (!previous) return item;
    const history = previous.history || [];
    if (previous.codes === item.codes && previous.price === item.price) return history.length ? { ...item, history } : item;
    const from = item.validFrom && item.validFrom > (previous.validFrom || '') ? item.validFrom : today;
    return { ...item, validFrom: from, history: [...history, { codes: previous.codes, price: previous.price, validFrom: previous.validFrom || '', validTo: addDays(from, -1) }] };
  });
}

// Codes and price of a service on a date, from the current entry or from its history; null when none was valid.
export function codeOn(item, date) {
  if (activeOn(item, date)) return { codes: listOf(item.codes), price: item.price };
  if (item.validTo && item.validTo < date) return null;
  const earlier = (item.history || []).findLast(entry => (!entry.validFrom || entry.validFrom <= date) && entry.validTo >= date);
  return earlier ? { codes: listOf(earlier.codes), price: earlier.price } : null;
}

// The service generated for a source ("lab:sodium") on a date: an exact source first, then the kind's catch-all ("lab:*").
export function serviceFor(services, source, date) {
  const generic = source.replace(/:.*$/, ':*');
  for (const key of [source, generic]) {
    for (const item of services.filter(entry => entry.source === key)) {
      const coded = codeOn(item, date);
      if (coded) return { service: item, ...coded };
    }
  }
  return null;
}

// ---- CSV import ----
// Reads comma-, semicolon- or tab-separated text with quoted values, or a JSON array of objects.
export function parseTable(text) {
  const source = String(text || '').replace(/^﻿/, '');
  if (/^\s*\[/.test(source)) {
    let rows;
    try { rows = JSON.parse(source); } catch { fail(400, 'The file could not be read as JSON.'); }
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) fail(400, 'The JSON file must be a list of entries.');
    const header = [...new Set(rows.flatMap(Object.keys))];
    return { header, rows: rows.map(row => header.map(key => row[key] === undefined || row[key] === null ? '' : String(row[key]))) };
  }
  const firstLine = source.split(/\r?\n/, 1)[0];
  const delimiter = ['\t', ';', ','].map(character => [character, firstLine.split(character).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], value = '', quoted = false;
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') { value += '"'; index++; }
      else if (character === '"') quoted = false;
      else value += character;
    } else if (character === '"' && value === '') quoted = true;
    else if (character === delimiter) { row.push(value); value = ''; }
    else if (character === '\n' || character === '\r') {
      if (character === '\r' && source[index + 1] === '\n') index++;
      row.push(value); value = '';
      if (row.some(cell => cell.trim())) rows.push(row);
      row = [];
    } else value += character;
  }
  row.push(value);
  if (row.some(cell => cell.trim())) rows.push(row);
  if (rows.length < 2) fail(400, 'The file needs a header row and at least one entry.');
  return { header: rows[0].map(cell => cell.trim()), rows: rows.slice(1).map(cells => cells.map(cell => cell.trim())) };
}

// Maps imported columns to catalogue fields by field id or by label (any language given), converts numbers and validates
// each row on its own with the catalogue's check. Returns entries to merge and per-row errors for the preview; nothing is
// saved here. Works for any catalogue described as { fields, items, check }, including the operating room catalogues.
export function importRows({ fields, items = [], check }, text, labels = {}) {
  const { header, rows } = parseTable(text);
  const normal = value => String(value).trim().toLocaleLowerCase();
  const columns = header.map(column => fields.find(entry => [entry.id, entry.label, labels[entry.id]].filter(Boolean).some(name => normal(name) === normal(column)))?.id ?? null);
  const byLabel = new Map(items.toReversed().map(item => [normal(item.label), item]));
  if (!columns.includes('label')) fail(400, 'The file needs a column for the name.');
  const ignored = header.filter((_, index) => !columns[index]);
  const entries = rows.map((cells, index) => {
    const values = {};
    columns.forEach((id, column) => { if (id) values[id] = cells[column] ?? ''; });
    const match = byLabel.get(normal(values.label || ''));
    const item = match ? { ...match } : {};
    delete item.history;
    for (const definition of fields) {
      if (!(definition.id in values)) { if (!match) item[definition.id] = ''; continue; }
      const raw = values[definition.id];
      item[definition.id] = (definition.number || definition.decimal) && raw !== '' && /^-?\d+([.,]\d+)?$/.test(raw) ? Number(raw.replace(',', '.')) : raw;
    }
    let error = null;
    try { check([item]); } catch (problem) { error = problem.message.replace(/ in entry 1\.$/, ` in row ${index + 2}.`); }
    return { row: index + 2, item, update: Boolean(match), error };
  });
  return { entries, ignored };
}

// Merges valid imported entries into a catalogue: matching entries are updated in place, others are added at the end.
export function mergeImport(items, entries) {
  const result = items.map(item => { const { history, ...rest } = item; return rest; }), position = new Map(result.map((item, index) => [item.id, index]));
  for (const { item, error } of entries) {
    if (error) continue;
    const index = item.id ? position.get(item.id) ?? -1 : -1;
    if (index >= 0) result[index] = item; else result.push(item);
  }
  return result;
}

// ---- User-defined data fields ----
export const fieldShown = (definition, patient) => definition.shownWhen === 'Female patients' ? patient?.sex === 'Female'
  : definition.shownWhen === 'Male patients' ? patient?.sex === 'Male'
  : definition.shownWhen === 'Adults (18+)' ? patient?.age >= 18
  : definition.shownWhen === 'Children (under 18)' ? patient?.age < 18 : true;
export const formNames = config => [...new Set((config.fields || []).map(item => item.form))];
export const formFields = (config, form, patient) => (config.fields || []).filter(item => item.form === form && fieldShown(item, patient));

// One value of a configured field, typed and checked against the field's options and limits.
export function checkFieldValue(definition, value, config) {
  const bad = () => fail(400, `Check the field “${definition.label}”.`, { code: 'field', field: definition.id });
  const options = listOf(definition.options);
  switch (definition.type) {
    case 'Number':
      if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) >= 1e6) bad();
      if ((definition.min !== '' && value < definition.min) || (definition.max !== '' && value > definition.max)) fail(400, `Enter “${definition.label}” between ${definition.min === '' ? '–' : definition.min} and ${definition.max === '' ? '–' : definition.max}.`, { code: 'field', field: definition.id });
      return value;
    case 'Yes/No': return ['Yes', 'No'].includes(value) ? value : bad();
    case 'Choice': return options.includes(value) ? value : bad();
    case 'Multiple choice': return Array.isArray(value) && value.length && value.every(item => options.includes(item)) && new Set(value).size === value.length ? options.filter(item => value.includes(item)) : bad();
    case 'Date': return validDate(value) ? value : bad();
    case 'Date and time': return typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : bad();
    case 'SNOMED CT concept': return (config.snomed || []).some(item => item.conceptId === value) ? value : bad();
    default: return cleanText(value, 500, true) ?? bad();
  }
}

// Checks a partial save of one form: only the given fields change, each against the version the user saw, so people
// filling different fields of the same form in parallel do not overwrite each other. Required fields must be filled
// once the save is merged with the stored values.
export function checkFormSave(input, { config, patient, stored }) {
  const definitions = formFields(config, input.form, patient);
  if (!definitions.length) fail(400, 'Choose a form.');
  if (!input.values || typeof input.values !== 'object' || Array.isArray(input.values) || !Object.keys(input.values).length) fail(400, 'No changes to save.');
  if (!input.versions || typeof input.versions !== 'object' || Array.isArray(input.versions)) fail(400, 'The request contains an unsupported field.');
  const changes = {};
  for (const [id, value] of Object.entries(input.values)) {
    const definition = definitions.find(item => item.id === id);
    if (!definition) fail(400, 'The request contains an unsupported field.');
    const current = stored.find(item => item.fieldId === id);
    if ((current?.version || 0) !== input.versions[id]) fail(409, `“${definition.label}” was changed by someone else. Review the current value.`, { code: 'version_conflict', field: id, current: current || null });
    changes[id] = value === '' || value === null || (Array.isArray(value) && !value.length) ? null : checkFieldValue(definition, value, config);
  }
  const missing = definitions.filter(item => item.required === 'Yes' && (item.id in changes ? changes[item.id] === null : !stored.some(row => row.fieldId === item.id))).map(item => item.label);
  if (missing.length) fail(400, `Fill in the required fields: ${missing.join(', ')}.`, { code: 'missing', missing });
  return changes;
}

export const snomedTerm = (config, conceptId, language = 'en') => { const item = (config.snomed || []).find(entry => entry.conceptId === conceptId); return item ? (language === 'et' ? item.et : item.label) : conceptId; };
export function searchSnomed(config, query, date = tallinnDate(getDemoNow())) {
  const words = String(query || '').toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return (config.snomed || []).filter(item => activeOn(item, date) && words.every(word => `${item.conceptId} ${item.label} ${item.et}`.toLocaleLowerCase().includes(word))).slice(0, 12);
}

// Value counts and numeric summaries per field, across every stored value: statistics for the data-field view.
export function fieldStatistics(definition, values) {
  const rows = values.filter(item => item.fieldId === definition.id);
  if (definition.type === 'Number') {
    const numbers = rows.map(item => item.value);
    return { count: rows.length, min: numbers.length ? Math.min(...numbers) : null, max: numbers.length ? Math.max(...numbers) : null, mean: numbers.length ? Math.round(numbers.reduce((sum, value) => sum + value, 0) / numbers.length * 10) / 10 : null };
  }
  const counts = {};
  for (const row of rows) for (const value of [row.value].flat()) counts[value] = (counts[value] || 0) + 1;
  return { count: rows.length, counts: Object.entries(counts).sort((a, b) => b[1] - a[1]) };
}

// ---- Patient safety incidents ----
export const harmLevels = ['No harm', 'Minor harm', 'Moderate harm', 'Severe harm', 'Death'];
// The medicines and orders of a patient an incident can name (value "medication:ID" or "order:ID"), newest first.
export const incidentRelated = (record, orders = []) => [
  ...(record?.medications || []).toSorted((a, b) => Date.parse(b.start) - Date.parse(a.start)).map(item => ({ value: `medication:${item.id}`, label: `${item.name} · ${item.dose} · ${item.route} · ${item.frequency}` })),
  ...orders.filter(item => item.patientId === record?.patient.id).toReversed().map(item => ({ value: `order:${item.id}`, label: `${item.id} · ${panels.find(panel => panel.id === item.panelId)?.label || (item.testIds || []).map(id => tests[id]?.shortLabel || id).join(', ')}` })),
];
export function incidentTime(value, referenceTime, invalidMessage = 'Choose when it happened, within the last 30 days.') {
  const at = typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
  const reference = Date.parse(referenceTime);
  if (!Number.isFinite(at) || at > reference || at < reference - 30 * 86400000) fail(400, invalidMessage);
  return new Date(at).toISOString();
}

export function draftIncident(input, { config, records, orders = [], entries = [], now = getDemoNow() }) {
  const type = (config.incidentTypes || []).find(item => item.id === input.typeId);
  if (!type || !activeOn(type, tallinnDate(now))) fail(400, 'Choose an incident type.');
  let patientId = null, encounterId = null, record = null;
  if (input.patientId) {
    record = records.find(item => item.patient.id === input.patientId);
    if (!record) fail(400, 'Choose a known demo patient.');
    patientId = record.patient.id;
    if (input.encounterId) { if (!record.encounters.some(item => item.id === input.encounterId)) fail(400, 'Choose an encounter of this patient.'); encounterId = input.encounterId; }
  }
  const time = incidentTime(input.time, now);
  if (!harmLevels.includes(input.harm)) fail(400, 'Choose the harm to the patient.');
  const description = cleanText(input.description, 2000, true) ?? fail(400, 'Describe what happened in at most 2000 characters.');
  const action = input.action === '' || input.action === undefined ? '' : cleanText(input.action, 1000, true) ?? fail(400, 'Immediate action can have at most 1000 characters.');
  // The unit defaults to the patient's ward or the encounter's location, so the reporter does not retype it.
  const unit = input.unit === undefined || input.unit === '' ? (record?.patient.location?.ward || record?.encounters.find(item => item.id === encounterId)?.location || null) : cleanText(input.unit, 100) ?? fail(400, 'The unit can have at most 100 characters.');
  const related = input.relatedId === undefined || input.relatedId === '' ? null : incidentRelated(record, orders).find(item => item.value === input.relatedId) ?? fail(400, 'Choose a medicine or order of this patient.');
  // SIM16: a report filed from a fall entry links to it, so the entry knows it was reported even when the time is edited.
  const fallId = input.fallId === undefined || input.fallId === '' ? null : entries.find(item => item.id === input.fallId && item.kind === 'fall' && item.patientId === patientId)?.id ?? fail(400, 'Choose a fall of this patient.');
  return { typeId: type.id, type: type.label, patientId, encounterId, time, harm: input.harm, description, action, unit, related: related && { id: related.value, label: related.label }, ...(fallId ? { fallId } : {}) };
}
