// r3 Interoperability: demo interfaces to national registries, hospital systems and medical devices, plus chart attachments
// and the patient portal catalogues. Shared by the browser and the API. Every external system is a local mock: fictional
// data, no network calls, labelled "Demo" wherever it is shown.
import { vitalSigns, formulary, tests } from './model.js';
import { recordText } from './i18n.js';
import { bedDepartments } from './wards.js';
import { releasedStatuses } from './lab-results.js';
import { hasRestrictedDataAccess } from './data-access.js';

export const canReadExchangeDiagnostics = user => (user?.admin === true || user?.roles?.includes('itadmin') === true) && !hasRestrictedDataAccess(user);

// Keep patient context local. Ignore incompatible templates saved by older releases.
export function validLaunchUrl(template) {
  if (typeof template !== 'string' || !template || template.length > 300 || /[\s"<>\\\u0000-\u001f]/.test(template)) return false;
  if (template.startsWith('/')) return !template.startsWith('//') && !/[{}]/.test(template.replaceAll('{patientId}', ''));
  if (!template.startsWith('https://') || /[{}]/.test(template)) return false;
  try {
    const url = new URL(template);
    return Boolean(url.hostname) && !url.username && !url.password;
  } catch { return false; }
}

export const interfaceGroups = { national: 'National registries (X-Road)', hospital: 'Hospital systems', device: 'Medical devices' };
// `service` is the X-Road service identifier the demo security server would call (fictional member codes).
const xroad = (code, subsystem, service) => `EE-DEMO/GOV/${code}/${subsystem}/${service}/v1`;
export const interfaceSystems = [
  { id: 'tjt', label: 'Health management dashboard (TJT)', group: 'national', protocol: 'Web browser', launchUrl: 'https://tjt.tis.ee/' },
  { id: 'rr', label: 'Population register', group: 'national', protocol: 'X-Road REST', service: xroad('90000001', 'population-register', 'personQuery') },
  { id: 'tis', label: 'Health information system', group: 'national', protocol: 'X-Road · HL7 CDA', service: xroad('90000002', 'health-information-system', 'documents') },
  { id: 'rx', label: 'Prescription centre', group: 'national', protocol: 'X-Road · HL7 CDA', service: xroad('90000002', 'prescription-centre', 'prescriptions') },
  { id: 'reek', label: 'Treatment invoices (REEK)', group: 'national', protocol: 'X-Road REST', service: xroad('90000003', 'reek', 'invoiceSubmit') },
  { id: 'imu', label: 'Immunisation register (IMU)', group: 'national', protocol: 'X-Road REST', service: xroad('90000002', 'imu', 'immunisationNotice') },
  { id: 'ekk', label: 'Ambulance chart', group: 'national', protocol: 'X-Road REST', service: xroad('90000004', 'ambulance-chart', 'chartQuery') },
  { id: 'tai', label: 'Health statistics registers (TAI)', group: 'national', protocol: 'X-Road REST', service: xroad('90000005', 'tai-registers', 'notices') },
  { id: 'vdr', label: 'Digital registration (VDR)', group: 'national', protocol: 'X-Road REST', service: xroad('90000002', 'vdr', 'bookings') },
  { id: 'evisiit', label: 'E-Visiit e-consultation', group: 'national', protocol: 'X-Road REST', service: xroad('90000002', 'evisiit', 'consultations') },
  { id: 'dose', label: 'Radiation dose register', group: 'national', protocol: 'X-Road REST', service: xroad('90000006', 'dose-register', 'doseQuery') },
  { id: 'fhir', label: 'Hospital FHIR repository', group: 'hospital', protocol: 'FHIR R4 REST', launchUrl: '/api/ehr/fhir/Patient/{patientId}' },
  { id: 'pacs', label: 'National PACS · RIS', group: 'hospital', protocol: 'HL7 v2.5' },
  { id: 'lis', label: 'Laboratory information system (LIS)', group: 'hospital', protocol: 'HL7 v2.5' },
  { id: 'pis', label: 'Pathology information system (PIS)', group: 'hospital', protocol: 'HL7 v2.5 · ASCII' },
  { id: 'medipost', label: 'Medipost', group: 'hospital', protocol: 'HL7 v2.5' },
  { id: 'kir', label: 'Radiotherapy resource planning (KIR)', group: 'hospital', protocol: 'HL7 v2.5' },
  { id: 'tps', label: 'Radiotherapy planning system', group: 'hospital', protocol: 'HL7 v2.5', vendors: ['RaySearch RayStation · RayCare', 'Varian Eclipse', 'Elekta Monaco'] },
  { id: 'rv', label: 'Radiotherapy record and verify', group: 'hospital', protocol: 'HL7 v2.5', vendors: ['Elekta Mosaiq', 'Varian Aria', 'RaySearch RayTreat'] },
  { id: 'cato', label: 'Chemotherapy (CATO)', group: 'hospital', protocol: 'HL7 v2.5' },
  { id: 'chacc', label: 'GE Centricity High Acuity Critical Care', group: 'hospital', protocol: 'HL7 v2.5' },
  { id: 'uvis', label: 'Blood bank (ÜVIS)', group: 'hospital', protocol: 'HL7 v2.5' },
  { id: 'erp', label: 'Invoicing system (ERP)', group: 'hospital', protocol: 'REST JSON' },
  { id: 'bc', label: 'Pharmacy stock (MS Business Central)', group: 'hospital', protocol: 'REST JSON' },
  { id: 'cssd', label: 'Sterile supply system (CSSD)', group: 'hospital', protocol: 'REST JSON' },
  { id: 'kitchen', label: 'Kitchen system', group: 'hospital', protocol: 'REST JSON' },
  { id: 'sis', label: 'Day hospital system (SIS)', group: 'hospital', protocol: 'HL7 v2.5' },
  { id: 'nexadia', label: 'Nexadia Expert · Monitor (dialysis)', group: 'hospital', protocol: 'HL7 v2.5' },
  { id: 'research', label: 'Research network (PNEx · TriNetX)', group: 'hospital', protocol: 'REST JSON' },
  { id: 'portal', label: 'Patient portal', group: 'hospital', protocol: 'REST JSON', launchUrl: '/portal/' },
  { id: 'monitor', label: 'Bedside patient monitors', group: 'device', protocol: 'HL7 v2.5' },
  { id: 'analyser', label: 'Laboratory analysers', group: 'device', protocol: 'HL7 v2.5' },
  { id: 'modality', label: 'Imaging modalities (worklist)', group: 'device', protocol: 'DICOM MWL' },
  { id: 'pdf', label: 'Device PDF reports', group: 'device', protocol: 'PDF' },
];
export const systemOf = id => interfaceSystems.find(item => item.id === id) || null;
// Demo sterile supply system: sterilisation cycle, release and expiry per kit (instrument set) batch. Fictional kits.
export const sterileKits = {
  'STER-2026-1188': { cycleId: 'CYC-2026-0412', released: true, expiry: '2027-01-15' },
  'STER-2026-1201': { cycleId: 'CYC-2026-0419', released: false, expiry: '2027-01-20' },
  'STER-2026-0870': { cycleId: 'CYC-2026-0201', released: true, expiry: '2026-11-30' },
};
export const interfaceModes = ['Online', 'Simulated outage', 'Off'];

// National document types sent through the health information system or the TAI registers (2.1.3.3).
// `query` types ask for data; `female` types are refused by the registry for other patients; `summary` types need a main diagnosis.
export const nationalDocuments = [
  { id: 'inpatient-epicrisis', label: 'Inpatient discharge summary', system: 'tis', summary: true, signedSummary: true },
  { id: 'outpatient-epicrisis', label: 'Outpatient discharge summary', system: 'tis', summary: true },
  { id: 'daycare-epicrisis', label: 'Day-care discharge summary', system: 'tis', summary: true },
  { id: 'nursing-epicrisis', label: 'Nursing discharge summary', system: 'tis' },
  { id: 'birth-epicrisis', label: 'Birth discharge summary', system: 'tis', summary: true, female: true },
  { id: 'referral', label: 'Referral', system: 'tis' },
  { id: 'referral-reply', label: 'Referral reply', system: 'tis' },
  { id: 'e-consultation', label: 'E-consultation request', system: 'tis' },
  { id: 'immunisation-passport', label: 'Immunisation passport', system: 'tis' },
  { id: 'case-open', label: 'Case opening notice', system: 'tis' },
  { id: 'case-close', label: 'Case closing notice', system: 'tis', finished: true },
  { id: 'death-notice', label: 'Death notice', system: 'tis', deceased: true },
  { id: 'perinatal-death', label: 'Perinatal death notice', system: 'tis', female: true },
  { id: 'nakis', label: 'Communicable disease notice (NAKIS)', system: 'tis', summary: true },
  { id: 'prescription', label: 'Digital prescription', system: 'rx' },
  { id: 'pregnancy-registration', label: 'Pregnancy registration', system: 'tai', female: true },
  { id: 'birth-card', label: 'Birth card', system: 'tai', female: true },
  { id: 'abortion-card', label: 'Abortion card', system: 'tai', female: true },
  { id: 'birth-certificate', label: 'Birth notice to the population register', system: 'rr', female: true },
  { id: 'due-date', label: 'Expected due date notice', system: 'tis', female: true },
  { id: 'will-query', label: 'Intention declarations query', system: 'tis', query: true },
  { id: 'time-critical', label: 'Time-critical data query', system: 'tis', query: true },
];

export const vaccines = ['Influenza (inactivated)', 'Tetanus and diphtheria (Td)', 'Hepatitis B', 'BCG (tuberculosis)', 'Pneumococcal (PCV)', 'COVID-19 (mRNA)'];
export const vaccinationSites = ['Left upper arm', 'Right upper arm', 'Left thigh', 'Right thigh', 'Oral'];
export const payers = ['Health Insurance Fund', 'Patient', 'Employer', 'Hospital'];
export const bloodProducts = ['Red blood cells', 'Fresh frozen plasma', 'Platelets'];
export const externalTests = ['Borrelia IgG antibodies', 'Vitamin D (25-OH)', 'HLA-B27', 'Coeliac antibodies (tTG IgA)'];
export const treatmentIntents = ['Curative', 'Palliative'];
export const radiotherapyTechniques = ['VMAT', 'IMRT', '3D conformal', 'Stereotactic'];
export const chemotherapyRegimens = ['FOLFOX', 'Carboplatin · paclitaxel', 'AC (doxorubicin · cyclophosphamide)', 'Gemcitabine'];
// Pharmacy stock in the demo ERP: a fixed quantity per formulary item (0 = out of stock).
export const stockLevel = drugId => { const index = formulary.findIndex(item => item.id === drugId); return index < 0 ? null : index % 7 === 3 ? 0 : 40 + (index * 37) % 260; };

// Outbound exchanges offered in the chart's Data exchange view (`scope`: patient, encounter or global).
// Field types: select (options), number (min, max), text (max), appointment / imagingOrder / diagnosis (chosen from the record).
export const exchangeTypes = [
  { id: 'registry-lab', system: 'research', label: 'Send structured laboratory result (demo)', scope: 'patient', fields: [{ id: 'resultId', label: 'Result ID', type: 'text' }] },
  { id: 'rr-person', system: 'rr', label: 'Check personal data', scope: 'patient', fields: [] },
  { id: 'tis-document', system: 'tis', label: 'Send a national document', scope: 'encounter', fields: [{ id: 'documentType', label: 'Document type', type: 'select', options: nationalDocuments.map(item => [item.id, item.label]) }, { id: 'addressee', label: 'Addressee (institution/unit, optional)', type: 'text', max: 160 }] },
  { id: 'tis-labs', system: 'tis', label: 'Query external laboratory results (demo)', scope: 'patient', fields: [] },
  { id: 'imu-passport', system: 'imu', label: 'Query immunisation passport (demo)', scope: 'patient', fields: [] },
  { id: 'tis-query', system: 'tis', label: 'Query documents from other providers', scope: 'patient', fields: [] },
  { id: 'ekk-chart', system: 'ekk', label: 'Query the ambulance chart', scope: 'encounter', fields: [] },
  { id: 'imu-notice', system: 'imu', label: 'Record and send an immunisation', scope: 'encounter', fields: [{ id: 'vaccine', label: 'Vaccine', type: 'select', options: vaccines.map(item => [item, item]) }, { id: 'givenAt', label: 'Time given', type: 'datetime' }, { id: 'doseNumber', label: 'Dose number', type: 'number', min: 1, max: 10 }, { id: 'doseMl', label: 'Dose (mL)', type: 'decimal' }, { id: 'site', label: 'Injection site', type: 'select', options: vaccinationSites.map(item => [item, item]) }, { id: 'batch', label: 'Batch number', type: 'text', max: 20 }, { id: 'payer', label: 'Payer', type: 'select', options: payers.map(item => [item, item]) }] },
  { id: 'reek-invoice', system: 'reek', label: 'Send the treatment invoice', scope: 'encounter', fields: [] },
  { id: 'erp-invoice', system: 'erp', label: 'Start invoicing', scope: 'encounter', fields: [{ id: 'payer', label: 'Payer', type: 'select', options: payers.map(item => [item, item]) }] },
  { id: 'uvis-request', system: 'uvis', label: 'Request blood products', scope: 'encounter', fields: [{ id: 'product', label: 'Blood product', type: 'select', options: bloodProducts.map(item => [item, item]) }, { id: 'units', label: 'Units', type: 'number', min: 1, max: 6 }] },
  { id: 'bc-request', system: 'bc', label: 'Request medicine from the pharmacy', scope: 'patient', fields: [{ id: 'drugId', label: 'Medicine', type: 'select', options: formulary.map(item => [item.id, item.name]) }, { id: 'quantity', label: 'Quantity', type: 'number', min: 1, max: 100 }] },
  { id: 'medipost-order', system: 'medipost', label: 'Order an external laboratory test', scope: 'encounter', fields: [{ id: 'test', label: 'Test', type: 'select', options: externalTests.map(item => [item, item]) }] },
  { id: 'kir-plan', system: 'kir', label: 'Send the tumour board decision', scope: 'encounter', fields: [{ id: 'diagnosis', label: 'Diagnosis', type: 'diagnosis' }, { id: 'tnm', label: 'TNM stage', type: 'text', max: 20 }, { id: 'intent', label: 'Treatment intent', type: 'select', options: treatmentIntents.map(item => [item, item]) }, { id: 'technique', label: 'Technique', type: 'select', options: radiotherapyTechniques.map(item => [item, item]) }, { id: 'fractions', label: 'Fractions', type: 'number', min: 1, max: 40 }, { id: 'doseGy', label: 'Dose per fraction (Gy)', type: 'number', min: 1, max: 25 }] },
  { id: 'tps-plan', system: 'tps', label: 'Request a radiotherapy plan', scope: 'encounter', fields: [] },
  { id: 'rv-course', system: 'rv', label: 'Send the treatment course to record and verify', scope: 'encounter', fields: [] },
  { id: 'cato-order', system: 'cato', label: 'Order chemotherapy', scope: 'encounter', fields: [{ id: 'diagnosis', label: 'Diagnosis', type: 'diagnosis' }, { id: 'regimen', label: 'Regimen', type: 'select', options: chemotherapyRegimens.map(item => [item, item]) }, { id: 'heightCm', label: 'Height (cm)', type: 'number', min: 100, max: 220 }, { id: 'cycles', label: 'Cycles', type: 'number', min: 1, max: 12 }] },
  { id: 'chacc-transfer', system: 'chacc', label: 'Transfer to critical care (CHA CC)', scope: 'encounter', fields: [] },
  { id: 'kitchen-diet', system: 'kitchen', label: 'Order a diet', scope: 'encounter', fields: [] }, // sends the active diet order
  { id: 'nexadia-patient', system: 'nexadia', label: 'Send the dialysis patient to Nexadia Expert', scope: 'patient', fields: [] },
  { id: 'sis-visit', system: 'sis', label: 'Send the day-hospital visit', scope: 'patient', fields: [{ id: 'appointmentId', label: 'Appointment', type: 'appointment' }] },
  { id: 'modality-worklist', system: 'modality', label: 'Send to the device worklist', scope: 'patient', fields: [{ id: 'imagingOrderId', label: 'Imaging order', type: 'imagingOrder' }] },
  { id: 'kitchen-meals', system: 'kitchen', label: 'Send the ward meal list', scope: 'global', fields: [{ id: 'ward', label: 'Ward', type: 'select', get options() { return bedDepartments().filter(item => !item.emergency).flatMap(item => item.wards.map(ward => [ward.label, ward.label])); } }] },
  { id: 'research-export', system: 'research', label: 'Send the de-identified research export', scope: 'global', fields: [] },
  { id: 'tai-statistics', system: 'tai', label: 'Send the monthly statistics report', scope: 'global', fields: [] },
];
export const exchangeType = id => exchangeTypes.find(item => item.id === id) || null;

// Inbound message kinds per system, with a sample builder used by the test console (context: { patient, accession, workItemId, ... }).
export const inboundSystems = ['pacs', 'lis', 'monitor', 'rv', 'kir', 'cato', 'chacc', 'evisiit', 'nexadia'];

// Device interface definitions an administrator can change (2.1.24.3): field mapping with unit conversion and alarm limits.
// value in the chart = received value × factor + offset.
export const vitalFields = vitalSigns.map(sign => sign.id);
export const defaultDeviceInterfaces = [
  { id: 'monitor', name: 'Bedside monitor (demo)', system: 'monitor', messageType: 'ORU^R01', enabled: true, alarms: true, mappings: [
    { code: '8867-4', field: 'heartRate', unit: '/min', factor: 1, offset: 0 },
    { code: '8480-6', field: 'systolic', unit: 'mmHg', factor: 1, offset: 0 },
    { code: '8462-4', field: 'diastolic', unit: 'mmHg', factor: 1, offset: 0 },
    { code: '9279-1', field: 'respiratoryRate', unit: '/min', factor: 1, offset: 0 },
    { code: '59408-5', field: 'spo2', unit: '%', factor: 1, offset: 0 },
    { code: '8310-5', field: 'temperature', unit: '°C', factor: 1, offset: 0 },
    // Some monitors send temperature in Fahrenheit: (°F − 32) × 5/9.
    { code: '8331-1', field: 'temperature', unit: '°F', factor: 0.5556, offset: -17.78 },
  ] },
];
// Follow-up commands run on received data (2.1.24.11).
export const defaultInterfaceRules = [
  { id: 'lab-registry', label: 'Released laboratory result → structured research registry (demo)', on: 'lab:released', target: 'research', enabled: false },
  { id: 'ct-dose', label: 'CT examination performed → query the radiation dose register', on: 'pacs:completed:CT', target: 'dose', enabled: true },
  { id: 'monitor-alarm', label: 'Monitor value outside alarm limits → open a device alarm for the ward', on: 'monitor:out-of-range', target: 'alarm', enabled: true },
  { id: 'analysis-failed', label: 'Analyser reports a failed analysis → open a re-collection follow-up', on: 'lis:failed', target: 'alarm', enabled: true },
];

// Chart attachments (1.3.2): scanned documents and clinical photos.
export const attachmentCategories = ['Scanned document', 'External document', 'Clinical photo', 'Consent form', 'Device report'];
export const attachmentTypes = { 'application/pdf': 'PDF', 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP', 'image/gif': 'GIF', 'image/tiff': 'TIFF' };
export const maximumAttachmentBytes = 2 * 1024 * 1024;
// Magic numbers: the declared type must match the file's first bytes.
const signatures = { 'application/pdf': [0x25, 0x50, 0x44, 0x46], 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/gif': [0x47, 0x49, 0x46, 0x38], 'image/webp': [0x52, 0x49, 0x46, 0x46] };
export function fileTypeMatches(mime, bytes) {
  if (mime === 'image/tiff') return (bytes[0] === 0x49 && bytes[1] === 0x49) || (bytes[0] === 0x4d && bytes[1] === 0x4d);
  if (mime === 'application/pdf' && !/%%EOF\s*$/.test(String.fromCharCode(...bytes.slice(-1024)))) return false;
  if (mime === 'image/gif' && bytes.at(-1) !== 0x3b) return false;
  return Object.hasOwn(signatures, mime) && signatures[mime].every((value, index) => bytes[index] === value);
}
export const keywordList = value => [...new Set(String(value || '').split(/[,;]/).map(item => item.trim().toLocaleLowerCase()).filter(Boolean))];

// Patient portal (4.1.16).
export const privacyRequestTypes = { copy: 'Full record copy', correction: 'Record correction', restriction: 'Processing restriction', erasure: 'Data erasure', accessReview: 'Review of who opened my record' };
export const consentTypes = [
  { id: 'data-sharing', label: 'Share my health data with other providers' },
  { id: 'restrictProcessing', label: 'Restrict optional processing' },
  { id: 'objectResearch', label: 'Object to research use' },
  { id: 'research', label: 'Use my de-identified data for research' },
  { id: 'reminders', label: 'Send me reminders about planned care' },
];
// Whether a relative may receive information is recorded per contact person, not as a portal-wide consent.
export const defaultConsents = { 'data-sharing': true, research: false, reminders: true };
export const selfMeasurements = [
  { id: 'bloodPressure', label: 'Home blood pressure', unit: 'mmHg', fields: [['systolic', 70, 250], ['diastolic', 40, 150]], normal: { systolic: [90, 139], diastolic: [60, 89] } },
  { id: 'glucose', label: 'Blood glucose', unit: 'mmol/L', fields: [['glucose', 1, 35]], normal: { glucose: [4, 7.8] } },
  { id: 'weight', label: 'Body weight', unit: 'kg', fields: [['weight', 20, 300]], normal: {} },
  // A peritoneal dialysis exchange: each value has its own unit (the fourth item); ultrafiltration may be negative.
  { id: 'pdExchange', label: 'Peritoneal dialysis exchange', unit: '', fields: [['bagStrength', 0.5, 4.25, '%'], ['drainVolume', 0, 5000, 'mL'], ['ultrafiltration', -2000, 3000, 'mL']], normal: {} },
];
export const measurementFieldLabels = { systolic: 'Systolic', diastolic: 'Diastolic', glucose: 'Glucose', weight: 'Weight', bagStrength: 'Bag strength', drainVolume: 'Drain volume', ultrafiltration: 'Ultrafiltration' };
// "120/80 mmHg", or for values with their own units "Bag strength 1.36 % · Drain volume 2300 mL".
export const measurementText = (type, values, label = key => measurementFieldLabels[key], number = String) => type.fields.some(field => field[3])
  ? type.fields.map(([key, , , unit]) => `${label(key)} ${number(values[key])} ${unit}`).join(' · ')
  : `${type.fields.map(([key]) => number(values[key])).join('/')} ${type.unit}`;
// A short demo questionnaire written for this demo (not a validated instrument): five items scored 0–3.
export const questionnaires = [
  { id: 'wellbeing', label: 'Wellbeing check (demo)', items: ['Pain during the last week', 'Shortness of breath', 'Tiredness', 'Difficulty sleeping', 'Worry about my health'],
    options: ['Not at all', 'A little', 'Quite a lot', 'Very much'], bands: [[0, 4, 'Low burden'], [5, 9, 'Moderate burden'], [10, 15, 'High burden']] },
];
export const questionnaireScore = (questionnaire, answers) => {
  const score = answers.reduce((total, value) => total + value, 0);
  return { score, band: questionnaire.bands.find(([low, high]) => score >= low && score <= high)[2] };
};
export const measurementFlag = (type, values) => Object.entries(type.normal).some(([key, [low, high]]) => values[key] < low || values[key] > high);

// HL7 v2.5 helpers in the style of the radiology mock.
export const hl7Stamp = iso => new Date(iso).toISOString().replace(/\D/g, '').slice(0, 14);
// TJT overview: everything the record sent to the health information system, oldest first: documents sent from Data exchange
// (accepted only), discharge summaries sent by Close case and released imaging reports (consolidated report). English record text.
export const tjtSubmissions = (record, messages) => [
  ...messages.filter(message => message.patientId === record.patient.id && message.system === 'tis' && message.exchange === 'tis-document' && message.status === 'Accepted' && !message.documentQuery).map(message => ({ at: message.at, label: message.documentLabel || message.label, status: 'Accepted', messageId: message.id, logged: true })),
  ...(record.caseClosures || []).flatMap(item => item.submissions).filter(item => item.registry === 'Health information system').map(item => ({ at: item.at, label: item.document, status: item.status, messageId: item.messageId })),
  ...(record.imaging || []).filter(row => releasedStatuses.includes(row.status)).map(row => ({ at: row.releasedAt || row.time, label: `Consolidated report · ${row.label}`, status: 'Sent (demo)' })),
].toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at));

export const hl7Escape = value => String(value ?? '').replace(/\\/g, '\\E\\').replace(/\|/g, '\\F\\').replace(/\^/g, '\\S\\').replace(/&/g, '\\T\\').replace(/~/g, '\\R\\').replace(/\r?\n/g, '\\.br\\');
export const msh = (receiver, type, at, id) => `MSH|^~\\&|EHIS|DEMO-HOSPITAL|${receiver}|DEMO|${hl7Stamp(at)}||${type}|${id}|P|2.5`;
export function pid(patient) {
  const [given, ...family] = patient.name.split(' ');
  return `PID|1||${patient.personalCode}^^^EE^NI||${hl7Escape(family.join(' '))}^${hl7Escape(given)}||${(patient.dob || '').replaceAll('-', '')}|${patient.sex?.[0] || 'U'}`;
}
// Splits a message into segments (accepts \r, \n or \r\n); fields by |, components by ^.
export function parseHl7(text) {
  if (typeof text !== 'string' || !text.startsWith('MSH|')) throw new Error('The message is not HL7 v2: it must start with an MSH segment.');
  const segments = text.split(/\r\n|\r|\n/).map(line => line.trim()).filter(Boolean).map(line => line.split('|'));
  if (segments.some(fields => !/^[A-Z][A-Z0-9]{2}$/.test(fields[0]))) throw new Error('Every segment must start with a three-letter segment name.');
  // MSH-1 is the field separator itself, so MSH fields are shifted by one.
  const header = segments[0];
  return { type: header[8] || '', control: header[9] || '', segments, all: name => segments.filter(fields => fields[0] === name), first: name => segments.find(fields => fields[0] === name) || null };
}

// Sample inbound messages for the test console: built from the selected patient so they are processed, not rejected.
// ctx: { patient, at, order (imaging), labItem: { id, testIds }, course, chemo, refTests }.
const inMsh = (sender, type, at, control) => `MSH|^~\&|${sender}|DEMO|EHIS|DEMO-HOSPITAL|${hl7Stamp(at)}||${type}|${control}|P|2.5`;
export function inboundSample(system, { patient, at, order = null, labItem = null, course = null, chemo = null, refTests = {} }) {
  const control = `${system.toUpperCase()}-${hl7Stamp(at).slice(8)}`;
  const samples = {
    pacs: () => [inMsh('RIS-PACS', 'ORM^O01', at, control), pid(patient), `ORC|SC|${order?.id || ''}|${order?.accession || ''}||CM`, `OBR|1|${order?.id || ''}|${order?.accession || ''}`],
    lis: () => [inMsh('LIS', 'ORU^R01', at, control), pid(patient), `OBR|1||${labItem?.id || ''}`, ...(labItem?.testIds || []).map((testId, index) => { const test = refTests[testId]; const value = test?.reference ? Math.round((test.reference[0] + test.reference[1]) / 2 * 10) / 10 : 1; return `OBX|${index + 1}|NM|${testId}||${value}|${test?.unit || ''}|||||F`; })],
    monitor: () => [inMsh('MONITOR-ICU3', 'ORU^R01', at, control), pid(patient), `OBR|1||MON-${hl7Stamp(at)}|||${hl7Stamp(at)}`, 'OBX|1|NM|8867-4^Heart rate^LN||88|/min|||||F', 'OBX|2|NM|8480-6^Systolic BP^LN||118|mmHg|||||F', 'OBX|3|NM|8462-4^Diastolic BP^LN||72|mmHg|||||F', 'OBX|4|NM|9279-1^Respiratory rate^LN||18|/min|||||F', 'OBX|5|NM|59408-5^SpO2^LN||89|%|||||F', 'OBX|6|NM|8331-1^Temperature^LN||98.8|°F|||||F'],
    rv: () => [inMsh('RV', 'ORU^R01', at, control), pid(patient), `OBR|1||${course?.rvCourseId || ''}|RTFX^Radiotherapy fraction delivered`, `OBX|1|NM|FRACTION||${(course?.delivered || 0) + 1}`, `OBX|2|NM|DOSE||${course?.doseGy || ''}|Gy`],
    kir: () => [inMsh('KIR', 'SIU^S13', at, control), ['SCH', '1', course?.kirBookingId || '', '', '', '', '', '', '', '', '', `^^^${hl7Stamp(new Date(Date.parse(course?.firstFractionAt || at) + 86400000).toISOString())}`].join('|'), pid(patient)],
    cato: () => [inMsh('CATO', 'RAS^O17', at, control), pid(patient), `ORC|RE|${chemo?.orderId || ''}`, ['RXA', '0', String((chemo?.administered || 0) + 1), hl7Stamp(at), '', `^${hl7Escape(chemo?.regimen || '')}`, '', '', '', '', '^Oncology nurse (demo)'].join('|')],
    chacc: () => [inMsh('GE-CHA-CC', 'MDM^T02', at, control), pid(patient), `TXA|1|DS|TX|${hl7Stamp(at)}`, 'OBX|1|TX|SUMMARY||Two days of intensive care for observation after hypotension. No vasopressors needed.', 'OBX|2|TX|SUMMARY||Transferred back to the ward stable. Continue fluid balance charting for 24 hours.'],
    nexadia: () => [inMsh('NEXADIA', 'ORU^R01', at, control), pid(patient), `OBR|1||NXD-${hl7Stamp(at)}|DIALYSIS^Dialysis treatment report|||${hl7Stamp(at)}`, 'OBX|1|TX|REPORT||Haemodialysis 240 min on station 1 via the arteriovenous fistula, blood flow 300 mL/min.', 'OBX|2|TX|REPORT||Weight 74.3 kg before and 72.2 kg after (dry weight 72.0 kg), ultrafiltration 2.1 L, Kt/V 1.35.', 'OBX|3|TX|REPORT||Blood pressure 148/82 mmHg before and 132/76 mmHg after. No complications.'],
    evisiit: () => [inMsh('EVISIIT', 'REF^I12', at, control), ['RF1', 'A', 'R', '', '', '', '', 'internal-medicine'].join('|'), pid(patient), 'DG1|1||R10.1^Upper abdominal pain^I10', 'NTE|1||Family doctor asks: recurrent upper abdominal pain for two months, please assess in the outpatient clinic.'],
  };
  return samples[system]?.().join('\n') || '';
}

// Study dataset extract (REDCap-style flat file): one row per subject enrolled in the study, record_id = the study subject
// number; no name, personal code or birth date. An administrator picks the variables; names follow REDCap rules.
const variableName = text => text.toLowerCase().replace(/[^a-z0-9_]/g, '_');
export const datasetVariables = (config = {}) => [
  ['age', 'Age'], ['sex', 'Sex'], ['enrolment_status', 'Status'], ['consent_date', 'Informed consent signed'], ['study_arm', 'Study arm'],
  ['main_diagnosis', 'Main diagnosis'], ['active_diagnoses', 'Active diagnoses'], ['active_medicines', 'Active medicines'], ['systolic_bp', 'Systolic blood pressure'], ['heart_rate', 'Heart rate'],
  ...Object.entries(tests).filter(([, test]) => test.reference).map(([id, test]) => [variableName(`lab_${id}`), test.label]),
  ...(config.fields || []).filter(field => field.type === 'Number').map(field => [variableName(`form_${field.id}`), field.label, field.id]),
].map(([id, label, fieldId]) => ({ id, label, ...(fieldId ? { fieldId } : {}) }));
export function datasetRows(records, studyId, variableIds, { config = {}, formValues = [], labResults = [] } = {}) {
  const variables = datasetVariables(config), latest = (items, time) => items.toSorted((a, b) => Date.parse(a[time]) - Date.parse(b[time])).at(-1);
  const labOf = id => Object.keys(tests).find(test => variableName(`lab_${test}`) === id);
  const columns = id => labOf(id) ? [id, `${id}_unit`, `${id}_measured_at`, `${id}_source`] : ['main_diagnosis', 'active_diagnoses'].includes(id) ? [id, `${id}_certainty`] : [id];
  const rows = records.flatMap(record => {
    const enrolment = (record.specialties || []).filter(item => item.kind === 'studyEnrolment' && item.values.studyId === studyId).at(-1);
    if (!['Enrolled', 'Completed'].includes(enrolment?.status)) return [];
    const active = (record.diagnoses || []).filter(item => item.status === 'Active'), main = latest(active.filter(item => item.kind === 'Main'), 'time'), vitals = latest((record.vitals || []).filter(item => item.status !== 'Entered in error'), 'time')?.values || {};
    const value = id => {
      const variable = variables.find(item => item.id === id), lab = labOf(id);
      if (variable.fieldId) return [latest(formValues.filter(item => item.patientId === record.patient.id && item.fieldId === variable.fieldId), 'at')?.value];
      if (lab) {
        const observation = latest((record.observations || []).filter(item => item.testId === lab && (!item.status || releasedStatuses.includes(item.status))), 'time');
        if (!observation) return ['', '', '', ''];
        const result = labResults.find(item => item.id === observation.resultId && item.patientId === record.patient.id), reference = result?.references?.[lab];
        const source = observation.source || [reference?.analyser, reference?.method].filter(Boolean).join(' · ') || (result ? 'EHIS laboratory' : 'EHIS chart (source not recorded)');
        return [observation.value, observation.unit ?? tests[lab].unit, observation.time, source];
      }
      if (id === 'main_diagnosis') return [main?.code, main ? main.certainty || 'Not recorded' : ''];
      if (id === 'active_diagnoses') return [[...new Set(active.map(item => item.code))].join('; '), [...new Set(active.map(item => `${item.code}: ${item.certainty || 'Not recorded'}`))].join('; ')];
      return [{ age: record.patient.age, sex: record.patient.sex, enrolment_status: enrolment.status, consent_date: enrolment.values.consentDate, study_arm: enrolment.values.arm,
        active_medicines: (record.medications || []).filter(item => item.status === 'Active').map(item => recordText(item.name, 'en')).join('; '), systolic_bp: vitals.systolic, heart_rate: vitals.heartRate }[id]];
    };
    return [[enrolment.values.subjectId, ...variableIds.flatMap(value).map(item => item ?? '')]];
  });
  return [['record_id', ...variableIds.flatMap(columns)], ...rows];
}
