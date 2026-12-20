import { elhr, sample } from './catalogue-data.js';
import { labLoinc, orderCodes } from './lab-mappings.js';
import { immunologyTests } from './immunology.js';
import { recordText, translate, getLanguage, localeTag } from './i18n.js';
import { leoDoseRecords, mayaHistory } from './demo-history.js';
import { createSparseWardRecords } from './demo-ward-data.js';
// All people, records, observations, and reference intervals in this demo are fictional.
// Seed data stays fixed; runtime readers use the request clock or the browser's live clock.
export let demoNow = '2026-12-04T10:30:00+02:00';
let demoClock = null, demoNowProvider = null;
const clockMilliseconds = () => globalThis.performance?.now() ?? Date.now();
export const setDemoNow = value => { demoNow = value; demoClock = null; };
export const setDemoNowProvider = provider => { demoNowProvider = provider; };
export function setDemoClock({ mode, now }, elapsedNow = clockMilliseconds) {
  if (!['fixed', 'live'].includes(mode) || typeof now !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/.test(now) || !Number.isFinite(Date.parse(now))) throw new Error('Choose a valid demo clock.');
  setDemoNow(now);
  if (mode === 'live') demoClock = { instant: Date.parse(now), elapsed: elapsedNow(), elapsedNow };
}
export function tickDemoClock() {
  if (demoClock) demoNow = new Date(demoClock.instant + Math.max(0, demoClock.elapsedNow() - demoClock.elapsed)).toISOString();
  return demoNow;
}
export const getDemoNow = () => demoNowProvider?.() ?? tickDemoClock();
export const today = () => tallinnDate(getDemoNow());

const tallinnWallTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Tallinn', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
export function tallinnTimeToISO(value) {
  const match = typeof value === 'string' && value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) throw new Error('Choose a valid local date and time.');
  const [, year, month, day, hour, minute, second = '0'] = match;
  const wanted = { year: Number(year), month: Number(month), day: Number(day), hour: Number(hour), minute: Number(minute), second: Number(second) };
  const asUTC = parts => {
    const instant = new Date(0);
    instant.setUTCFullYear(parts.year, parts.month - 1, parts.day);
    instant.setUTCHours(parts.hour, parts.minute, parts.second, 0);
    return instant.getTime();
  };
  const wall = asUTC(wanted);
  const normalized = new Date(wall);
  if (wanted.year < 1 || normalized.getUTCFullYear() !== wanted.year || normalized.getUTCMonth() + 1 !== wanted.month || normalized.getUTCDate() !== wanted.day || normalized.getUTCHours() !== wanted.hour || normalized.getUTCMinutes() !== wanted.minute || normalized.getUTCSeconds() !== wanted.second) throw new Error('Choose a valid local date and time.');
  const localParts = instant => Object.fromEntries(tallinnWallTime.formatToParts(new Date(instant)).filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
  const offsets = new Set([-86400000, 0, 86400000].map(distance => {
    const probe = wall + distance;
    return asUTC(localParts(probe)) - probe;
  }));
  const candidates = [...offsets].map(offset => wall - offset).filter(instant => {
    const parts = localParts(instant);
    return Object.entries(wanted).every(([key, number]) => parts[key] === number);
  });
  if (!candidates.length) throw new Error('This local time does not exist in Tallinn because the clocks change. Choose another time.');
  if (candidates.length > 1) throw new Error('This local time occurs twice in Tallinn because the clocks change. Choose another time.');
  return new Date(candidates[0]).toISOString();
}

// Empty lists are recorded as explicit statements, matching the source records.
export const emptyListText = { allergies: 'No known drug allergies', conditions: 'No active conditions recorded' };
export const bloodTypes = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'Unknown'];
export const kinRelations = ['Spouse', 'Partner', 'Parent', 'Daughter', 'Son', 'Sibling', 'Former partner', 'Friend', 'Other'];

export const patient = {
  id: 'DEMO-2048', name: 'Maya Bennett', initials: 'MB', age: 58, sex: 'Female',
  dob: '1968-04-17', personalCode: '99000002048', bloodType: 'O+', weightKg: 72, location: { setting: 'Inpatient', ward: 'Ward 4B', bed: '12' },
  clinician: 'Andres Mägi', encounterId: 'current', admission: '2026-11-09T08:00:00+02:00',
  observationTimes: ['02:00', '06:00', '10:00', '14:00', '18:00', '22:00'].map(time => ({ time })),
  admissionReason: 'Abdominal discomfort and abnormal liver results',
  allergies: ['Penicillin · rash'], conditions: ['Hypertension', 'Previous gallstones'],
  contact: { address: 'Näidise tn 12-4, 10115 Tallinn', phone: '+000 5550 0101', email: 'maya.bennett@example.com', nextOfKin: { name: 'Daniel Bennett', relation: 'Spouse', phone: '+000 5550 0102' } },
};

export const encounters = [
  { id: 'current', label: 'Current admission', type: 'Inpatient', reason: 'Abdominal discomfort', location: 'Internal medicine · Ward 4B', status: 'Active', start: patient.admission, end: demoNow },
  { id: 'previous', label: 'Previous admission · September', type: 'Inpatient', reason: 'Abdominal discomfort', location: 'Internal medicine · Ward 4B', status: 'Completed', start: '2026-09-11T08:00:00+03:00', end: '2026-09-14T12:00:00+03:00' },
  { id: 'visit-july', label: 'Medication review', type: 'Outpatient', reason: 'Hypertension follow-up', location: 'Primary care clinic', status: 'Completed', start: '2026-07-07T08:00:00+03:00', end: '2026-07-07T08:45:00+03:00' },
  { id: 'visit-april', label: 'Routine review', type: 'Outpatient', reason: 'Routine blood pressure review', location: 'Primary care clinic', status: 'Completed', start: '2026-04-20T08:00:00+03:00', end: '2026-04-20T08:45:00+03:00' },
  { id: 'visit-january', label: 'Annual health review', type: 'Outpatient', reason: 'Annual review', location: 'Primary care clinic', status: 'Completed', start: '2026-01-15T08:00:00+02:00', end: '2026-01-15T09:00:00+02:00' },
];

// Shared display order for the lab composer, result table and order catalogue.
export const labGroupLabels = {
  blood: 'Blood count', renal: 'Kidneys and electrolytes', liver: 'Liver and pancreas',
  inflammation: 'Inflammation', coagulation: 'Coagulation', gas: 'Blood gases',
  cardiac: 'Cardiac markers', glucose: 'Glucose metabolism', hormones: 'Hormones',
  iron: 'Iron studies', tumour: 'Tumour markers', drug: 'Drug levels',
  fluid: 'Body fluids', immunology: 'Immunology', pathology: 'Pathology', microbiology: 'Microbiology',
};

// Demo reference intervals.
export const configuredTests = {
  hb: { id: 'hb', label: 'Haemoglobin', shortLabel: 'Hb', unit: 'g/L', reference: [120, 160], group: 'blood' },
  wbc: { id: 'wbc', label: 'White blood cell count', shortLabel: 'WBC', unit: '×10⁹/L', reference: [3.5, 8.8], group: 'blood' },
  plt: { id: 'plt', label: 'Platelet count', shortLabel: 'PLT', unit: '×10⁹/L', reference: [150, 400], group: 'blood' },
  rbc: { id: 'rbc', label: 'Red blood cell count', shortLabel: 'RBC', unit: '×10¹²/L', reference: [3.9, 5.2], group: 'blood' },
  hct: { id: 'hct', label: 'Haematocrit', shortLabel: 'Hct', unit: '%', reference: [35, 46], group: 'blood' },
  mcv: { id: 'mcv', label: 'Mean corpuscular volume', shortLabel: 'MCV', unit: 'fL', reference: [82, 98], group: 'blood' },
  mch: { id: 'mch', label: 'Mean corpuscular haemoglobin', shortLabel: 'MCH', unit: 'pg', reference: [27, 33], group: 'blood' },
  mchc: { id: 'mchc', label: 'Mean corpuscular haemoglobin concentration', shortLabel: 'MCHC', unit: 'g/L', reference: [317, 357], group: 'blood' },
  rdw: { id: 'rdw', label: 'Red cell distribution width', shortLabel: 'RDW', unit: '%', reference: [11.5, 14.5], group: 'blood' },
  neut: { id: 'neut', label: 'Neutrophils', shortLabel: 'Neut', unit: '×10⁹/L', reference: [1.8, 6.3], group: 'blood' },
  lymph: { id: 'lymph', label: 'Lymphocytes', shortLabel: 'Lymph', unit: '×10⁹/L', reference: [1, 3.5], group: 'blood' },
  mono: { id: 'mono', label: 'Monocytes', shortLabel: 'Mono', unit: '×10⁹/L', reference: [0.2, 0.8], group: 'blood' },
  eos: { id: 'eos', label: 'Eosinophils', shortLabel: 'Eos', unit: '×10⁹/L', reference: [0, 0.45], group: 'blood' },
  baso: { id: 'baso', label: 'Basophils', shortLabel: 'Baso', unit: '×10⁹/L', reference: [0, 0.1], group: 'blood' },
  // Adult demo intervals for the count and fraction on CBC-5Diff-Ret.
  ret: { id: 'ret', label: 'Reticulocyte count', shortLabel: 'Ret', unit: '×10⁹/L', reference: [50, 100], group: 'blood' },
  retpct: { id: 'retpct', label: 'Reticulocyte percentage', shortLabel: 'Ret%', unit: '%', reference: [0.5, 2.5], group: 'blood' },
  sodium: { id: 'sodium', label: 'Sodium', shortLabel: 'Sodium', unit: 'mmol/L', reference: [135, 145], group: 'renal' },
  potassium: { id: 'potassium', label: 'Potassium', shortLabel: 'Potassium', unit: 'mmol/L', reference: [3.5, 5.1], group: 'renal' },
  chloride: { id: 'chloride', label: 'Chloride', shortLabel: 'Chloride', unit: 'mmol/L', reference: [98, 107], group: 'renal' },
  creatinine: { id: 'creatinine', label: 'Creatinine', shortLabel: 'Creatinine', unit: 'µmol/L', reference: [45, 90], group: 'renal' },
  // SIM14 0O: pre-eclampsia work-up.
  urate: { id: 'urate', label: 'Uric acid', shortLabel: 'Urate', unit: 'µmol/L', reference: [155, 357], group: 'renal' },
  upcr: { id: 'upcr', label: 'Urine protein/creatinine ratio', shortLabel: 'Urine PCR', unit: 'mg/mmol', reference: [0, 30], group: 'renal', specimen: 'Urine · spot sample' },
  urea: { id: 'urea', label: 'Urea', shortLabel: 'Urea', unit: 'mmol/L', reference: [3.2, 7.4], group: 'renal' },
  egfr: { id: 'egfr', label: 'Estimated glomerular filtration rate', shortLabel: 'eGFR', unit: 'mL/min/1.73 m²', reference: [60, 120], group: 'renal' },
  calcium: { id: 'calcium', label: 'Calcium', shortLabel: 'Calcium', unit: 'mmol/L', reference: [2.15, 2.55], group: 'renal' },
  magnesium: { id: 'magnesium', label: 'Magnesium', shortLabel: 'Magnesium', unit: 'mmol/L', reference: [0.7, 1], group: 'renal' },
  phosphate: { id: 'phosphate', label: 'Phosphate', shortLabel: 'Phosphate', unit: 'mmol/L', reference: [0.81, 1.45], group: 'renal' },
  glucose: { id: 'glucose', label: 'Glucose', shortLabel: 'Glucose', unit: 'mmol/L', reference: [4.1, 6], group: 'glucose' },
  // Point of care: the nurse measures it at the bedside and records the value (lab-results.js pocResult).
  pocglucose: { id: 'pocglucose', label: 'Capillary blood glucose (point of care)', shortLabel: 'POC glucose', unit: 'mmol/L', reference: [4.1, 6], group: 'glucose', poc: true, specimen: 'Capillary blood · glucometer' },
  alt: { id: 'alt', label: 'Alanine aminotransferase', shortLabel: 'ALT', unit: 'U/L', reference: [0, 35], group: 'liver' },
  ast: { id: 'ast', label: 'Aspartate aminotransferase', shortLabel: 'AST', unit: 'U/L', reference: [0, 35], group: 'liver' },
  alp: { id: 'alp', label: 'Alkaline phosphatase', shortLabel: 'ALP', unit: 'U/L', reference: [35, 105], group: 'liver' },
  ggt: { id: 'ggt', label: 'Gamma-glutamyl transferase', shortLabel: 'GGT', unit: 'U/L', reference: [0, 40], group: 'liver' },
  bilirubin: { id: 'bilirubin', label: 'Total bilirubin', shortLabel: 'Bilirubin', unit: 'µmol/L', reference: [3, 21], group: 'liver' },
  albumin: { id: 'albumin', label: 'Albumin', shortLabel: 'Albumin', unit: 'g/L', reference: [35, 52], group: 'liver' },
  protein: { id: 'protein', label: 'Total protein', shortLabel: 'Total protein', unit: 'g/L', reference: [64, 83], group: 'liver' },
  lipase: { id: 'lipase', label: 'Lipase', shortLabel: 'Lipase', unit: 'U/L', reference: [13, 60], group: 'liver' },
  ldh: { id: 'ldh', label: 'Lactate dehydrogenase', shortLabel: 'LDH', unit: 'U/L', reference: [0, 247], group: 'liver' },
  crp: { id: 'crp', label: 'C-reactive protein', shortLabel: 'CRP', unit: 'mg/L', reference: [0, 5], group: 'inflammation' },
  pct: { id: 'pct', label: 'Procalcitonin', shortLabel: 'PCT', unit: 'µg/L', reference: [0, 0.5], group: 'inflammation' },
  inr: { id: 'inr', label: 'International normalised ratio', shortLabel: 'INR', unit: '', reference: [0.8, 1.2], group: 'coagulation' },
  aptt: { id: 'aptt', label: 'Activated partial thromboplastin time', shortLabel: 'aPTT', unit: 's', reference: [25, 37], group: 'coagulation' },
  fibrinogen: { id: 'fibrinogen', label: 'Fibrinogen', shortLabel: 'Fibrinogen', unit: 'g/L', reference: [2, 4], group: 'coagulation' },
  ddimer: { id: 'ddimer', label: 'D-dimer', shortLabel: 'D-dimer', unit: 'mg/L FEU', reference: [0, 0.5], group: 'coagulation' },
  ph: { id: 'ph', label: 'pH', shortLabel: 'pH', unit: '', reference: [7.35, 7.45], group: 'gas' },
  pco2: { id: 'pco2', label: 'Partial pressure of carbon dioxide', shortLabel: 'pCO₂', unit: 'kPa', reference: [4.7, 6], group: 'gas' },
  po2: { id: 'po2', label: 'Partial pressure of oxygen', shortLabel: 'pO₂', unit: 'kPa', reference: [10, 13.3], group: 'gas' },
  hco3: { id: 'hco3', label: 'Bicarbonate', shortLabel: 'HCO₃⁻', unit: 'mmol/L', reference: [22, 26], group: 'gas' },
  be: { id: 'be', label: 'Base excess', shortLabel: 'BE', unit: 'mmol/L', reference: [-2, 2], group: 'gas' },
  lactate: { id: 'lactate', label: 'Lactate', shortLabel: 'Lactate', unit: 'mmol/L', reference: [0.5, 2.2], group: 'gas' },
  // SIM12 2L4: the blood gas analyser also reports potassium and glucose from the same syringe.
  gask: { id: 'gask', label: 'Potassium (blood gas)', shortLabel: 'K⁺ (blood gas)', unit: 'mmol/L', reference: [3.5, 5.1], group: 'gas' },
  gasglucose: { id: 'gasglucose', label: 'Glucose (blood gas)', shortLabel: 'Glucose (blood gas)', unit: 'mmol/L', reference: [4.1, 6], group: 'gas' },
  // SIM17: the trauma bay follows haemoglobin on the point-of-care blood gas.
  gashb: { id: 'gashb', label: 'Haemoglobin (blood gas)', shortLabel: 'Hb (blood gas)', unit: 'g/L', reference: [120, 160], group: 'gas' },
  // PI3: ionised calcium measured at the bedside blood gas analyser; post-filter iCa monitors citrate anticoagulation of CRRT.
  ica: { id: 'ica', label: 'Ionised calcium (systemic, point of care)', shortLabel: 'iCa', unit: 'mmol/L', reference: [1.15, 1.3], group: 'gas', poc: true, specimen: 'Arterial blood · blood gas analyser' },
  icapf: { id: 'icapf', label: 'Ionised calcium post-filter (CRRT citrate, point of care)', shortLabel: 'Post-filter iCa', unit: 'mmol/L', reference: [0.25, 0.35], group: 'gas', poc: true, specimen: 'CRRT circuit post-filter · blood gas analyser' },
  troponin: { id: 'troponin', label: 'High-sensitivity troponin T', shortLabel: 'hs-TnT', unit: 'ng/L', reference: [0, 14], group: 'cardiac' },
  ck: { id: 'ck', label: 'Creatine kinase', shortLabel: 'CK', unit: 'U/L', reference: [0, 170], group: 'cardiac' },
  ntprobnp: { id: 'ntprobnp', label: 'N-terminal pro-B-type natriuretic peptide', shortLabel: 'NT-proBNP', unit: 'ng/L', reference: [0, 125], group: 'cardiac' },
  tsh: { id: 'tsh', label: 'Thyroid-stimulating hormone', shortLabel: 'TSH', unit: 'mU/L', reference: [0.27, 4.2], group: 'hormones', discipline: 'Immunology' },
  hba1c: { id: 'hba1c', label: 'Glycated haemoglobin', shortLabel: 'HbA1c', unit: 'mmol/mol', reference: [20, 42], group: 'glucose' },
  // SIM12 0O4: tumour markers for oncology follow-up.
  cea: { id: 'cea', label: 'Carcinoembryonic antigen', shortLabel: 'CEA', unit: 'µg/L', reference: [0, 5], group: 'tumour' },
  ca199: { id: 'ca199', label: 'Cancer antigen 19-9', shortLabel: 'CA 19-9', unit: 'kU/L', reference: [0, 37], group: 'tumour' },
  // Therapeutic drug monitoring (trough levels): shown with the sample time and the last dose given before it (ehr/nephrology.js drugLevel).
  tacrolimus: { id: 'tacrolimus', label: 'Tacrolimus (trough level)', shortLabel: 'Tacrolimus', unit: 'µg/L', reference: [5, 10], group: 'drug', drugId: 'tacrolimus', specimen: 'Whole blood · EDTA' },
  ciclosporin: { id: 'ciclosporin', label: 'Ciclosporin (trough level)', shortLabel: 'Ciclosporin', unit: 'µg/L', reference: [100, 200], group: 'drug', drugId: 'ciclosporin', specimen: 'Whole blood · EDTA' },
  // The reference range is the usual trough target.
  vancomycin: { id: 'vancomycin', label: 'Vancomycin level', shortLabel: 'Vancomycin level', unit: 'mg/L', reference: [15, 20], group: 'drug', drugId: 'vancomycin' },
  // SIM14: extended-interval gentamicin; the range is the trough target (4L2: below 2 mg/L), above it the interval lengthens.
  gentamicin: { id: 'gentamicin', label: 'Gentamicin (trough level)', shortLabel: 'Gentamicin', unit: 'mg/L', reference: [0, 2], group: 'drug', drugId: 'gentamicin' },
  // Toxicology levels measured in-house; a level below the measuring range is released as a censored value (< 50 mg/L).
  paracetamol: { id: 'paracetamol', label: 'Paracetamol level', shortLabel: 'Paracetamol level', unit: 'mg/L', reference: [0, 20], group: 'drug' },
  ethanol: { id: 'ethanol', label: 'Ethanol level', shortLabel: 'Ethanol', unit: 'g/L', reference: [0, 0.2], group: 'drug' },
  salicylate: { id: 'salicylate', label: 'Salicylate level', shortLabel: 'Salicylate', unit: 'mg/L', reference: [0, 300], group: 'drug' },
  hcg: { id: 'hcg', label: 'Human chorionic gonadotropin (serum)', shortLabel: 'hCG', unit: 'IU/L', reference: [0, 5], group: 'hormones' },
  // Kidney disease: mineral bone disorder and anaemia (iron status).
  pth: { id: 'pth', label: 'Parathyroid hormone', shortLabel: 'PTH', unit: 'pmol/L', reference: [1.6, 6.9], group: 'hormones' },
  ferritin: { id: 'ferritin', label: 'Ferritin', shortLabel: 'Ferritin', unit: 'µg/L', reference: [30, 400], group: 'iron' },
  tsat: { id: 'tsat', label: 'Transferrin saturation', shortLabel: 'TSAT', unit: '%', reference: [20, 50], group: 'iron' },
  // Peritoneal dialysis effluent: peritonitis is likely above 100 white cells/µL with over 50 % neutrophils.
  pdwbc: { id: 'pdwbc', label: 'PD effluent cell count', shortLabel: 'PD effluent WBC', unit: '/µL', reference: [0, 100], group: 'fluid', specimen: 'Peritoneal dialysis effluent' },
  pdneut: { id: 'pdneut', label: 'PD effluent neutrophils', shortLabel: 'PD effluent neutrophils', unit: '%', reference: [0, 50], group: 'fluid', specimen: 'Peritoneal dialysis effluent' },
  ...immunologyTests,
  // Pathology specimens get a written report instead of a value (see lab-results.js).
  histology: { id: 'histology', label: 'Histology (biopsy)', shortLabel: 'Histology', unit: '', group: 'pathology', report: true, specimen: 'Tissue · formalin' },
  cytology: { id: 'cytology', label: 'Cytology', shortLabel: 'Cytology', unit: '', group: 'pathology', report: true, specimen: 'Cells · fixative' },
  // Blood bank: ABO/RhD group and antibody screen, chosen from lists rather than measured (see lab-results.js).
  groupscreen: { id: 'groupscreen', label: 'Group and screen (ABO/RhD group, antibody screen)', shortLabel: 'Group & screen', unit: '', group: 'blood', report: true, groupScreen: true, specimen: 'Whole blood · EDTA' },
  // SIM14 4L3: a newborn's ABO/RhD group and direct antiglobulin test from cord blood, ordered at birth on the baby's chart.
  cordgroup: { id: 'cordgroup', label: 'Newborn blood group and DAT (cord blood)', shortLabel: 'Cord group & DAT', unit: '', group: 'blood', report: true, groupScreen: true, dat: true, specimen: 'Cord blood · EDTA' },
  // R9: a culture is reported as organisms with susceptibility (see infection-oncology.js).
  culture: { id: 'culture', label: 'Bacterial culture and susceptibility', shortLabel: 'Culture', unit: '', group: 'microbiology', report: true, micro: true, specimen: 'Sample · transport medium' },
  bloodculture: { id: 'bloodculture', label: 'Blood culture', shortLabel: 'Blood culture', unit: '', group: 'microbiology', report: true, micro: true, specimen: 'Blood culture bottles' },
  // A Gram stain is reported like a culture: the organisms seen and a comment.
  pdgram: { id: 'pdgram', label: 'PD effluent Gram stain', shortLabel: 'PD Gram stain', unit: '', group: 'microbiology', report: true, micro: true, specimen: 'Peritoneal dialysis effluent' },
  pdculture: { id: 'pdculture', label: 'PD effluent culture', shortLabel: 'PD culture', unit: '', group: 'microbiology', report: true, micro: true, specimen: 'Peritoneal dialysis effluent' },
  cdiff: { id: 'cdiff', label: 'Clostridioides difficile toxin and PCR', shortLabel: 'C. difficile', unit: '', group: 'microbiology', report: true, micro: true, specimen: 'Stool' },
  // SIM16: a local respiratory virus PCR; a positive result proposes the infection register entry of its agent (infection-oncology.js).
  // F7: influenza A and B are separate results of one swab order (fluPcr); `flupcr` keeps its ID for results saved before the split.
  flupcr: { id: 'flupcr', label: 'Influenza A RNA (PCR)', shortLabel: 'Influenza A PCR', unit: '', group: 'microbiology', report: true, qualitative: true, agentId: 'influenza', specimen: 'Nasopharyngeal swab' },
  flubpcr: { id: 'flubpcr', label: 'Influenza B RNA (PCR)', shortLabel: 'Influenza B PCR', unit: '', group: 'microbiology', report: true, qualitative: true, agentId: 'influenza', specimen: 'Nasopharyngeal swab' },
};

// The server validates against the loaded release. Browsers receive only paged matches and saved selections.
export const tests = { ...configuredTests };
const mappedTests = new Map(Object.entries({ ...labLoinc, ...orderCodes }).map(([id, code]) => [code, id]));
export const labIdForCode = code => mappedTests.get(code) || 'elhr-' + code;
// After canonicalisation a configured test has a local ID, even in the full
// registry. Only unmatched ELHR rows need an external laboratory report.
export const labRouteFor = id => id.startsWith('elhr-') ? 'external' : 'in-house';
// Full-mode forms enrich the matching ELHR row, never append a second local list.
// Cultures and stains have no ELHR row of their own (SIM16): the local microbiology form stays orderable.
export const catalogueTest = id => sample || !!(labLoinc[id] || orderCodes[id] || tests[id]?.elhr || tests[id]?.micro || id === 'egfr');
// The blood-gas form uses one specimen selector for the three ELHR ABB panels.
export const cataloguePanel = panel => panel.id === 'gas' || panel.testIds.every(catalogueTest);
export const referenceOnlyLab = id => !!tests[id]?.referenceOnly;
export function rememberLab(row) {
  const [code, et, en, aliases] = row;
  if (!/^(?:ELHR-\d+|\d+-\d)$/.test(code) || mappedTests.has(code) && !Object.hasOwn(orderCodes, mappedTests.get(code))) return;
  // Keep the original generic ID readable on orders placed before a mapping was added.
  const id = 'elhr-' + code;
  const referenceOnly = /^(?:eGFR\b|B-CBC-)/.test(aliases) && !['57021-8', '62238-1'].includes(code);
  const name = aliases?.split(' · ')[0] || et || en;
  tests[id] = { id, referenceOnly, label: et || en, shortLabel: name + ' · ' + code, group: 'elhr', elhr: code,
    unit: '', report: true, qualitative: true, specimen: 'See ELHR entry' };
}
export function clearLabSelections() {
  for (const id of Object.keys(tests)) if (tests[id].elhr) delete tests[id];
}
for (const row of elhr.rows) rememberLab(row);

// Keep selected entries in the same order on the server and across browser search pages.
export function selectedTestIds(requested) {
  const ids = new Set();
  for (const id of requested) {
    const canonical = tests[id]?.elhr ? labIdForCode(tests[id].elhr) : id;
    const group = panelForAnalyte(canonical);
    if (group) for (const value of group.testIds) ids.add(value);
    else ids.add(canonical);
  }
  return [...Object.keys(configuredTests).filter(id => ids.has(id)), ...[...ids].filter(id => tests[id]?.elhr).sort()];
}

const observationsAt = (time, encounterId, values) => Object.entries(values).map(([testId, value]) => ({
  id: `${encounterId}-${time.slice(0, 16)}-${testId}`, testId, time, value, encounterId,
}));
// Each tube is one specimen; an order lists the tubes its tests need.
const tubeByGroup = { blood: 'EDTA', coagulation: 'citrate', gas: 'blood gas syringe' };
const specimenFor = testIds => tests[testIds[0]]?.specimen || ['Blood', ...new Set(testIds.map(id => tubeByGroup[tests[id].group] || 'serum'))].join(' · ');

export const observations = [
  ...observationsAt('2026-01-15T08:00:00+02:00', 'visit-january', { alt: 24, ast: 22, bilirubin: 12, creatinine: 69, sodium: 140, crp: 2 }),
  ...observationsAt('2026-04-20T08:00:00+03:00', 'visit-april', { alt: 29, ast: 25, bilirubin: 14, creatinine: 71, sodium: 139, crp: 3 }),
  ...observationsAt('2026-07-07T08:00:00+03:00', 'visit-july', { alt: 27, ast: 23, bilirubin: 13, creatinine: 68, sodium: 140, crp: 2 }),
  ...observationsAt('2026-09-11T08:00:00+03:00', 'previous', { alt: 238, ast: 174, bilirubin: 38, creatinine: 77, sodium: 137, crp: 31 }),
  ...observationsAt('2026-09-12T08:00:00+03:00', 'previous', { alt: 178, ast: 112, bilirubin: 30, creatinine: 73, sodium: 138, crp: 22 }),
  ...observationsAt('2026-09-13T08:00:00+03:00', 'previous', { alt: 104, ast: 63, bilirubin: 22, creatinine: 70, sodium: 139, crp: 12 }),
  ...observationsAt('2026-09-14T08:00:00+03:00', 'previous', { alt: 69, ast: 40, bilirubin: 18, creatinine: 70, sodium: 140, crp: 6 }),
  ...mayaHistory.samples.flatMap(({ time, encounterId, values }) => observationsAt(time, encounterId, values)),
  // Repeat work-up during the December flare, then focused daily monitoring.
  ...observationsAt('2026-12-02T08:00:00+02:00', 'current', {
    alt: 412, ast: 286, bilirubin: 46, creatinine: 82, sodium: 137, crp: 43,
    hb: 119, wbc: 11.8, plt: 268, rbc: 4.02, hct: 35.9, mcv: 89.6, mch: 29.7, mchc: 332, rdw: 13.1, neut: 9.4, lymph: 1.5, mono: 0.7, eos: 0.12, baso: 0.03,
    potassium: 3.9, chloride: 101, urea: 5.8, egfr: 68, calcium: 2.31, magnesium: 0.82, phosphate: 1.05, glucose: 6.9,
    alp: 248, ggt: 386, albumin: 34, protein: 66, lipase: 74, ldh: 312,
    inr: 1.1, aptt: 31, fibrinogen: 4.6, ddimer: 0.62,
    ph: 7.41, pco2: 5.1, po2: 11.2, hco3: 24.1, be: 0.3, lactate: 1.6, troponin: 6,
  }),
  ...observationsAt('2026-12-02T20:00:00+02:00', 'current', { alt: 376, ast: 241, bilirubin: 42, crp: 39, potassium: 4 }),
  ...observationsAt('2026-12-03T08:00:00+02:00', 'current', { alt: 294, ast: 179, bilirubin: 36, alp: 221, ggt: 352, creatinine: 75, sodium: 139, crp: 30 }),
  ...observationsAt('2026-12-03T20:00:00+02:00', 'current', { alt: 231, bilirubin: 31 }),
  ...observationsAt('2026-12-04T08:00:00+02:00', 'current', { alt: 185, ast: 97, bilirubin: 27, alp: 176, ggt: 298, creatinine: 72, sodium: 140, crp: 18, hb: 120, wbc: 8.1 }),
];

export const medications = [
  { id: 'med-amlodipine', drugId: 'amlodipine', name: 'Amlodipine', dose: '5 mg', route: 'Oral', frequency: 'Once daily', start: '2025-03-10T08:00:00+02:00', status: 'Active', indication: 'Home medication', author: 'Medication reconciliation' },
  { id: 'med-ondansetron', drugId: 'ondansetron', name: 'Ondansetron', form: 'Tablet', dose: '4 mg', route: 'Oral', frequency: 'Every 8 hours as needed', start: '2026-12-02T10:00:00+02:00', status: 'Active', indication: 'Admission prescription', author: 'Andres Mägi' },
  { id: 'med-saline', drugId: 'saline', name: 'Sodium chloride 0.9%', dose: '1,000 mL', route: 'IV', frequency: 'Single administration', start: '2026-12-02T09:00:00+02:00', end: '2026-12-02T17:00:00+02:00', status: 'Completed', indication: 'Recorded administration', author: 'Nursing medication record' },
  { id: 'med-omeprazole', drugId: 'omeprazole', name: 'Omeprazole', form: 'Capsule', dose: '20 mg', route: 'Oral', frequency: 'Once daily', start: '2025-09-20T08:00:00+03:00', status: 'Active', indication: 'Home medication · dyspepsia', author: 'Medication reconciliation' },
  { id: 'med-enoxaparin', drugId: 'enoxaparin', name: 'Enoxaparin', form: 'Prefilled syringe', dose: '40 mg', route: 'Subcutaneous', frequency: 'Once daily', times: ['21:00'], start: '2026-12-02T18:00:00+02:00', status: 'Active', indication: 'Venous thromboembolism prophylaxis', author: 'Andres Mägi' },
  { id: 'med-ibuprofen', drugId: 'ibuprofen', name: 'Ibuprofen', form: 'Tablet', dose: '400 mg', route: 'Oral', frequency: 'Every 8 hours', start: '2026-11-02T08:00:00+02:00', end: '2026-11-09T08:40:00+02:00', status: 'Stopped', stopReason: 'Stopped on admission: abdominal pain and abnormal liver results', indication: 'Home medication · back pain', author: 'Medication reconciliation' },
  // September admission: its prescriptions can be imported into a later stay.
  ...[
    { id: 'prev-paracetamol', drugId: 'paracetamol', name: 'Paracetamol', form: 'Tablet', dose: '1 g', route: 'Oral', frequency: 'Every 6 hours as needed', indication: 'Abdominal pain' },
    { id: 'prev-ondansetron', drugId: 'ondansetron', name: 'Ondansetron', form: 'Injection', dose: '4 mg', route: 'IV', frequency: 'Every 8 hours as needed', indication: 'Nausea' },
    { id: 'prev-omeprazole', drugId: 'omeprazole', name: 'Omeprazole', form: 'Infusion', dose: '40 mg', route: 'IV', frequency: 'Once daily', indication: 'Dyspepsia' },
    { id: 'prev-fluids', drugId: 'saline', name: 'Sodium chloride 0.9%', form: 'Infusion', dose: '1,000 mL', route: 'IV', frequency: 'Continuous', infusion: { unit: 'mL/h', rate: 83, additives: [{ id: 'kcl', name: 'Potassium chloride 7.4%', amount: '20 mL', mmol: 20 }] }, indication: 'Maintenance fluids' },
  ].map(item => ({ ...item, encounterId: 'previous', start: '2026-09-11T10:00:00+03:00', end: '2026-09-14T12:00:00+03:00', status: 'Completed', author: 'Eleri Raud' })),
  ...mayaHistory.medications,
].map(item => mayaHistory.holds[item.id] ? { ...item, holds: mayaHistory.holds[item.id] } : item);
// Medicines taken at home, recorded per patient so every encounter shares them. Source rows carry no patientId, like source prescriptions.
const homeMedication = (id, drugId, name, form, dose, frequency, indication, source) => ({ id, drugId, name, form, dose, route: 'Oral', frequency, indication, source, status: 'Taking', recordedAt: '2026-12-02T08:30:00+02:00', recordedBy: 'Medication reconciliation' });

export const notes = [
  { id: 'note-nursing-morning', kind: 'nursing', title: 'Morning nursing assessment', author: 'Jaana Ilves · Ward 4B', time: '2026-12-04T07:45:00+02:00', encounterId: 'current', body: 'Comfortable at rest. Independently mobile to the bathroom. Patient aware that the gastroscopy report is awaited. Handover completed with the day team.' },
  { id: 'note-nursing-evening', kind: 'nursing', title: 'Evening nursing handover', author: 'Riina Org · Ward 4B', time: '2026-12-03T20:30:00+02:00', encounterId: 'current', body: 'No vomiting this shift. Oral intake and fluid chart updated. Procedure preparation discussed with the patient according to the recorded local plan.' },
  { id: 'note-round', title: 'Morning review', author: 'Andres Mägi · Internal medicine', time: '2026-12-04T09:15:00+02:00', encounterId: 'current', body: 'Patient reports less abdominal discomfort and no nausea this morning. Eating and drinking. Abdomen soft on examination. Latest laboratory results reviewed with the patient. Awaiting senior review of the investigation plan.' },
  { id: 'note-ultrasound', title: 'Imaging reviewed', author: 'Siim Pärn · Internal medicine', time: '2026-12-03T14:20:00+02:00', encounterId: 'current', body: 'Abdominal ultrasound report available. Prior September imaging retrieved for comparison. Findings discussed at the afternoon team review. No new prescriptions recorded in this note.' },
  { id: 'note-admission', title: 'Clinical reassessment', author: 'Andres Mägi · Internal medicine', time: '2026-12-02T08:40:00+02:00', encounterId: 'current', body: 'Ongoing admission since 9 November, with recurrent upper abdominal discomfort and nausea worsening over the past two days. Intensive care stay 17–21 November for cholangitis with septic shock; ERCP removed a duct stone and placed a biliary stent. Intake remains variable. Medication history reviewed; ibuprofen was stopped on admission. Repeat blood samples collected, IV fluids prescribed and further abdominal ultrasound requested.' },
  { id: 'note-previous', title: 'September discharge summary', author: 'Eleri Raud · Internal medicine', time: '2026-09-14T11:00:00+03:00', encounterId: 'previous', body: 'Abdominal discomfort settled during admission. Liver results decreased over serial samples. Ultrasound showed gallstones. Discharged with outpatient follow-up arranged. This is a fictional example record.' },
  ...mayaHistory.notes,
].map(note => ({ kind: 'clinical', ...note }));

const bundle = (id, label, testIds) => ({ id, label, testIds, tests: testIds.map(test => tests[test].shortLabel), specimen: specimenFor(testIds) });
const fbcTests = ['hb', 'wbc', 'plt', 'rbc', 'hct', 'mcv', 'mch', 'mchc', 'rdw'];
const diffTests = [...fbcTests, 'neut', 'lymph', 'mono', 'eos', 'baso'];
export const bloodCountPanels = [
  { ...bundle('fbc', 'Full blood count', fbcTests), shortLabel: 'CBC', code: '58410-2' },
  { ...bundle('fbcdiff', 'Full blood count with differential', diffTests), shortLabel: 'CBC-5Diff', code: '57021-8' },
  { ...bundle('fbcdiffret', 'Full blood count with differential and reticulocytes', [...diffTests, 'ret', 'retpct']), shortLabel: 'CBC-5Diff-Ret' },
];
// Components remain independent results. New orders, including older shortcuts
// and previously saved ELHR aliases, resolve to the smallest containing count.
export const bloodCountFor = id => bloodCountPanels.find(panel => panel.testIds.includes(id) || panel.code && id === 'elhr-' + panel.code);
export const renalPair = { ...bundle('creagfr', 'Creatinine with estimated glomerular filtration rate', ['creatinine', 'egfr']),
  shortLabel: 'Creatinine + eGFR', code: '14682-9' };
// F7: one swab, two results; the combined ELHR A+B entry orders the same pair.
export const fluPcr = { ...bundle('fluab', 'Influenza A/B RNA (PCR)', ['flupcr', 'flubpcr']), shortLabel: 'Influenza PCR', code: '62462-7' };
export const orderGroups = [...bloodCountPanels, renalPair, fluPcr];
export const panelForAnalyte = id => renalPair.testIds.includes(id) || id === 'elhr-62238-1' ? renalPair
  : fluPcr.testIds.includes(id) || id === 'elhr-' + fluPcr.code ? fluPcr : bloodCountFor(id);
export const panels = [
  ...orderGroups,
  bundle('renal', 'Renal panel', ['sodium', 'potassium', 'creatinine', 'urea', 'egfr']),
  bundle('electrolytes', 'Electrolytes', ['sodium', 'potassium', 'chloride', 'calcium', 'magnesium', 'phosphate']),
  bundle('liver', 'Liver panel', ['alt', 'ast', 'alp', 'ggt', 'bilirubin', 'albumin']),
  bundle('crp', 'C-reactive protein', ['crp']),
  bundle('coag', 'Coagulation screen', ['inr', 'aptt', 'fibrinogen']),
  bundle('gas', 'Blood gas', ['ph', 'pco2', 'po2', 'hco3', 'be', 'lactate', 'gask', 'gasglucose', 'gashb']),
  bundle('cardiac', 'Cardiac markers', ['troponin', 'ck', 'ntprobnp']),
];
// Picker shortcuts stay separate from the panel IDs on saved orders. Count
// orderable analyses, so a CBC or creatinine with eGFR is a single choice.
export const labPackages = [
  bundle('ward', 'Ward blood tests', [...fbcTests, 'crp', 'sodium', 'potassium', ...renalPair.testIds, 'glucose']),
  bundle('inflammation', 'Blood count and inflammation', [...diffTests, 'crp']),
  bundle('anaemia', 'Anaemia and iron studies', [...bloodCountPanels[2].testIds, 'ferritin', 'tsat', 'crp']),
  bundle('glycaemia', 'Glucose and HbA1c', ['glucose', 'hba1c']),
  bundle('minerals', 'Mineral metabolism', ['calcium', 'phosphate', 'albumin', 'pth']),
  ...panels.filter(panel => testGroups(panel.testIds).length > 1),
];

export const events = [
  ...mayaHistory.events,
  ...mayaHistory.samples.map(({ time, encounterId, values }) => ({
    id: `event-maya-labs-${time.slice(0, 16)}`, encounterId, time, label: 'Laboratory results', type: 'laboratory', status: 'Done',
    detail: 'Results available', testIds: Object.keys(values), tests: testLabels(Object.keys(values)), specimen: specimenFor(Object.keys(values)),
    observationIds: observationsAt(time, encounterId, values).map(item => item.id), requestingClinician: 'Andres Mägi',
  })),
  { id: 'event-arrival', encounterId: 'current', time: '2026-11-09T07:35:00+02:00', label: 'Arrived at ER', type: 'encounter', status: 'Done', detail: 'Emergency department registration · abdominal discomfort' },
  { id: 'event-admission', encounterId: 'current', time: patient.admission, label: 'Admitted to Internal medicine', type: 'encounter', status: 'Done', detail: 'Transferred to Ward 4B · Bed 12' },
  { id: 'event-initial-lab', encounterId: 'current', time: '2026-12-02T07:50:00+02:00', label: 'Liver panel', type: 'laboratory', status: 'Done', detail: 'Repeat sample · results available', panelId: 'liver', tests: ['ALT', 'AST', 'ALP', 'GGT', 'Total bilirubin', 'Albumin'], specimen: 'Blood · serum', observationIds: observations.filter(item => item.encounterId === 'current' && item.time.startsWith('2026-12-02T08:00') && ['alt', 'ast', 'bilirubin'].includes(item.testId)).map(item => item.id) },
  { id: 'event-fluid', encounterId: 'current', time: '2026-12-02T09:00:00+02:00', label: 'IV fluid recorded', type: 'medication', status: 'Done', detail: 'Sodium chloride 0.9% · 1,000 mL', medicationId: 'med-saline' },
  { id: 'event-ultrasound', encounterId: 'current', time: '2026-12-03T11:30:00+02:00', label: 'Abdominal ultrasound', type: 'imaging', status: 'Done', detail: 'Final report available', reportId: 'image-ultrasound-current' },
  { id: 'event-chest-order', encounterId: 'current', time: '2026-12-04T10:00:00+02:00', label: 'Chest radiograph', type: 'imaging', status: 'Ordered', detail: 'Requested examination · no report available', plannedAt: '2026-12-04T13:00:00+02:00', indication: 'Recorded admission investigation.', requestingClinician: 'Andres Mägi', modality: 'Radiograph', region: 'chest' },
  { id: 'event-renal-order', encounterId: 'current', time: '2026-12-04T09:20:00+02:00', label: 'Renal panel', type: 'laboratory', status: 'Ordered', detail: 'Requested at morning review · collection pending', plannedAt: '2026-12-04T12:00:00+02:00', panelId: 'renal', tests: ['Sodium', 'Potassium', 'Creatinine', 'Urea', 'eGFR'], specimen: 'Blood · serum', requestingClinician: 'Andres Mägi' },
  { id: 'event-gastroscopy', encounterId: 'current', time: '2026-12-04T09:00:00+02:00', label: 'Gastroscopy', type: 'procedure', status: 'Result pending', detail: 'Procedure performed · report not yet available', editable: true, plannedAt: '2026-12-04T09:00:00+02:00', indication: 'Investigation of recurrent upper abdominal discomfort.', result: '' },
  { id: 'event-review', encounterId: 'current', time: '2026-12-04T09:15:00+02:00', label: 'Morning review', type: 'note', status: 'Done', detail: 'Clinical note · Andres Mägi', noteId: 'note-round' },
  { id: 'event-nursing', encounterId: 'current', time: '2026-12-04T07:45:00+02:00', label: 'Morning nursing assessment', type: 'note', status: 'Done', detail: 'Nursing note · Jaana Ilves', noteId: 'note-nursing-morning' },
  { id: 'event-prior-arrival', encounterId: 'previous', time: '2026-09-11T08:00:00+03:00', label: 'Arrived at ER', type: 'encounter', status: 'Done', detail: 'September admission · abdominal discomfort' },
  { id: 'event-prior-ultrasound', encounterId: 'previous', time: '2026-09-11T13:00:00+03:00', label: 'Abdominal ultrasound', type: 'imaging', status: 'Done', detail: 'Final report available', reportId: 'image-ultrasound-previous' },
  { id: 'event-prior-gastroscopy', encounterId: 'previous', time: '2026-09-12T10:00:00+03:00', label: 'Gastroscopy', type: 'procedure', status: 'Done', detail: 'Signed procedure report available', plannedAt: '2026-09-12T10:00:00+03:00', indication: 'Upper abdominal symptoms during the September admission.', result: 'No ulcer or bleeding identified. Mild antral erythema recorded. This is a fictional example procedure report.', author: 'Kaido Roos · Endoscopy' },
  { id: 'event-prior-discharge', encounterId: 'previous', time: '2026-09-14T11:00:00+03:00', label: 'Discharge summary', type: 'note', status: 'Done', detail: 'Clinical note · Eleri Raud', noteId: 'note-previous' },
  ...encounters.filter(encounter => encounter.type === 'Outpatient').map(encounter => ({ id: `event-${encounter.id}`, encounterId: encounter.id, time: encounter.start, label: encounter.label, type: 'encounter', status: 'Done', detail: `${encounter.reason} · ${encounter.location}` })),
];

export const imaging = [
  { id: 'image-ultrasound-current', title: 'Abdominal ultrasound', modality: 'Ultrasound', time: '2026-12-03T11:30:00+02:00', encounterId: 'current', status: 'Final', indication: 'Upper abdominal discomfort and abnormal liver results.', findings: 'Several mobile gallstones within the gallbladder. No gallbladder wall thickening or pericholecystic fluid. Plastic biliary stent in the common bile duct, which measures 5 mm. No intrahepatic duct dilatation. Liver echotexture is mildly increased.', impression: 'Cholelithiasis. Biliary stent in place; no biliary duct dilatation. Similar appearances to the examination on 30 November.', author: 'Indrek Lill · Consultant radiologist', requester: 'Andres Mägi', measurements: { cbd: 5 } },
  { id: 'image-ultrasound-previous', title: 'Abdominal ultrasound', modality: 'Ultrasound', time: '2026-09-11T13:00:00+03:00', encounterId: 'previous', status: 'Final', indication: 'Abdominal discomfort during September admission.', findings: 'Mobile gallstones. Gallbladder wall is not thickened. Common bile duct measures 5 mm. No intrahepatic duct dilatation. Mildly increased liver echotexture.', impression: 'Cholelithiasis without sonographic inflammatory changes.', author: 'Tõnu Rebane · Consultant radiologist', requester: 'Eleri Raud', measurements: { cbd: 5 } },
  { id: 'image-chest', title: 'Chest radiograph', modality: 'Radiograph', time: '2026-09-11T10:00:00+03:00', encounterId: 'previous', status: 'Final', indication: 'Recorded admission investigation.', findings: 'Cardiomediastinal silhouette within normal size limits. Lungs are clear. No pleural effusion or pneumothorax.', impression: 'No acute cardiopulmonary abnormality.', author: 'Tõnu Rebane · Consultant radiologist', requester: 'Eleri Raud' },
  ...mayaHistory.imaging,
];

// A blood count is one analysis: "CBC-5Diff, CRP" rather than its 14 components. Largest panel first.
export function testGroups(testIds) {
  const left = new Set(testIds), groups = [];
  for (const panel of panels.filter(item => item.shortLabel).toSorted((a, b) => b.testIds.length - a.testIds.length)) {
    if (panel.testIds.every(id => left.has(id))) { groups.push({ ids: panel.testIds, shortLabel: panel.shortLabel, label: panel.label }); panel.testIds.forEach(id => left.delete(id)); }
  }
  return [...groups, ...[...left].map(id => ({ ids: [id], shortLabel: tests[id].shortLabel, label: tests[id].label }))];
}
export function testLabels(testIds) { return testGroups(testIds).map(group => group.shortLabel); }
// Specimen materials a general culture can be ordered on (the laboratory's list is in infection-oncology.js).
// SIM12 2R2: a blood gas is ordered on arterial, venous or capillary blood; the material travels with the sample.
export const gasMaterials = ['Arterial blood', 'Venous blood', 'Capillary blood'];
export const isGasOrder = testIds => testIds.length > 0 && testIds.every(id => tests[id]?.group === 'gas' && !tests[id].poc);
export const cultureMaterials = ['Urine', 'Peritoneal dialysis effluent', 'Wound swab', 'Sputum', 'Stool', 'Catheter tip', 'Tissue or pus', 'Nasal screening swab', 'Rectal screening swab'];
// Older stored orders name only a panel.
export const orderTestIds = order => order?.testIds || panels.find(panel => panel.id === order?.panelId)?.testIds || [];
// "Liver panel · CRP · INR": whole panels first (largest first), then single tests. Parts translate separately.
function orderLabel(testIds) {
  const remaining = new Set(testIds), parts = [];
  for (const panel of panels.toSorted((a, b) => b.testIds.length - a.testIds.length)) {
    if (panel.testIds.every(id => remaining.has(id))) { parts.push(panel.label); panel.testIds.forEach(id => remaining.delete(id)); }
  }
  return [...parts, ...[...remaining].map(id => tests[id].shortLabel)].join(' · ');
}

const wardPatient = {
  id: 'DEMO-2051', name: 'Leo Anders', initials: 'LA', age: 67, sex: 'Male', dob: '1959-06-22', personalCode: '99000002051',
  bloodType: 'A+', weightKg: 84, location: { setting: 'Inpatient', ward: 'Ward 4B', bed: '14' },
  clinician: 'Andres Mägi', encounterId: 'current', admission: '2026-11-27T08:00:00+02:00',
  observationTimes: ['06:00', '14:00', '22:00'].map(time => ({ time })),
  admissionReason: 'Observation following an episode of dizziness', allergies: ['No known drug allergies'], conditions: ['Hypertension'],
  contact: { address: 'Proovi tee 3, 50103 Tartu', phone: '+000 5550 0201', email: 'leo.anders@example.com', nextOfKin: { name: 'Eva Anders', relation: 'Daughter', phone: '+000 5550 0202' } },
};
const outpatient = {
  id: 'DEMO-2062', name: 'Nora Williams', initials: 'NW', age: 42, sex: 'Female', dob: '1984-08-09', personalCode: '99000002062',
  bloodType: 'B+', weightKg: 47, location: { setting: 'Outpatient', clinic: 'Internal medicine', room: 'Consultation 2' },
  clinician: 'Eleri Raud', encounterId: 'current', admission: '2026-12-04T11:30:00+02:00',
  admissionReason: 'Scheduled review of routine laboratory results', allergies: ['No known drug allergies'], conditions: ['No active conditions recorded'],
  contact: { address: 'Katse 7-15, 80010 Pärnu', phone: '+000 5550 0301', email: 'nora.williams@example.com', nextOfKin: null },
};

export const patientRecords = [
  { patient, observations, medications, notes, events, imaging, encounters, infusionEvents: mayaHistory.infusionEvents, doseRecords: mayaHistory.doseRecords, homeMedications: [
    homeMedication('home-maya-amlodipine', 'amlodipine', 'Amlodipine', 'Tablet', '5 mg', 'Once daily', 'Hypertension', 'Prescription centre'),
    homeMedication('home-maya-omeprazole', 'omeprazole', 'Omeprazole', 'Capsule', '20 mg', 'Once daily', 'Dyspepsia', 'Prescription centre'),
    homeMedication('home-maya-ibuprofen', 'ibuprofen', 'Ibuprofen', 'Tablet', '400 mg', 'Every 8 hours', 'Back pain', 'Patient'),
  ], vitals: [
    { id: 'vitals-maya-0200', patientId: patient.id, round: '2026-12-04T02:00:00+02:00', time: '2026-12-04T02:10:00+02:00', values: { heartRate: 84, systolic: 132, diastolic: 80, respiratoryRate: 16, spo2: 97, temperature: 37.2, oxygen: false, consciousness: 'A' }, by: 'Riina Org', status: 'Recorded' },
    { id: 'vitals-maya-0600', patientId: patient.id, round: '2026-12-04T06:00:00+02:00', time: '2026-12-04T06:05:00+02:00', values: { heartRate: 78, systolic: 128, diastolic: 78, respiratoryRate: 15, spo2: 98, temperature: 36.9, oxygen: false, consciousness: 'A' }, by: 'Riina Org', status: 'Recorded' },
    ...mayaHistory.vitals,
  ] },
  {
    patient: wardPatient,
    observations: [
      // A week of results: a ~50-result admission work-up, then 3–10 a day as the kidney injury recovers.
      ...observationsAt('2026-11-27T08:00:00+02:00', 'current', {
        hb: 138, wbc: 7.9, plt: 212, rbc: 4.62, hct: 41.8, mcv: 90.5, mch: 29.9, mchc: 330, rdw: 13.4, neut: 5.2, lymph: 1.9, mono: 0.6, eos: 0.15,
        sodium: 131, potassium: 6.1, chloride: 97, creatinine: 168, urea: 14.2, egfr: 36, calcium: 2.36, magnesium: 0.86, phosphate: 1.52, glucose: 7.4,
        alt: 31, ast: 28, alp: 82, ggt: 38, bilirubin: 15, albumin: 41, protein: 74, lipase: 32, ldh: 198, crp: 7,
        inr: 1, aptt: 29, fibrinogen: 3.3, ddimer: 0.41,
        ph: 7.31, pco2: 4.6, po2: 11.8, hco3: 18.2, be: -6.4, lactate: 1.9,
        troponin: 18, ck: 142, ntprobnp: 410, tsh: 2.4, hba1c: 44,
      }),
      ...observationsAt('2026-11-27T11:00:00+02:00', 'current', { troponin: 19, potassium: 5.6 }),
      ...observationsAt('2026-11-27T16:00:00+02:00', 'current', { potassium: 5.3 }),
      ...observationsAt('2026-11-28T06:00:00+02:00', 'current', { sodium: 133, potassium: 5.2, creatinine: 141, urea: 11.6, egfr: 45, glucose: 6.4, magnesium: 0.84 }),
      ...observationsAt('2026-11-28T18:00:00+02:00', 'current', { potassium: 4.9 }),
      ...observationsAt('2026-11-29T06:00:00+02:00', 'current', { sodium: 134, potassium: 4.8, chloride: 100, creatinine: 124, urea: 9.3, egfr: 52 }),
      ...observationsAt('2026-11-30T06:00:00+02:00', 'current', { sodium: 135, potassium: 4.6, creatinine: 112, urea: 8.1, egfr: 59, hb: 133, wbc: 7.1, plt: 205, crp: 5 }),
      ...observationsAt('2026-12-01T06:00:00+02:00', 'current', { sodium: 136, potassium: 4.5, creatinine: 104, urea: 7.2, egfr: 65 }),
      ...observationsAt('2026-12-02T06:00:00+02:00', 'current', { sodium: 136, potassium: 4.4, creatinine: 99, urea: 6.8, egfr: 69, magnesium: 0.88, phosphate: 1.18 }),
      ...observationsAt('2026-12-03T08:00:00+02:00', 'current', { alt: 29, ast: 25, bilirubin: 14, creatinine: 94, sodium: 137, crp: 7, potassium: 4.3, egfr: 73 }),
      ...observationsAt('2026-12-04T08:00:00+02:00', 'current', { alt: 27, ast: 24, bilirubin: 13, creatinine: 86, sodium: 139, crp: 5, potassium: 4.2, egfr: 79, urea: 6.1, hb: 135 }),
    ].map(item => ({ ...item, id: `${wardPatient.id}-${item.id}` })),
    medications: [
      { id: 'leo-med', drugId: 'amlodipine', name: 'Amlodipine', form: 'Tablet', dose: '5 mg', route: 'Oral', frequency: 'Once daily', start: '2025-02-01T08:00:00+02:00', status: 'Active', indication: 'Home medication', author: 'Medication reconciliation' },
      { id: 'leo-atorvastatin', drugId: 'atorvastatin', name: 'Atorvastatin', form: 'Tablet', dose: '40 mg', route: 'Oral', frequency: 'At night', start: '2024-06-12T08:00:00+03:00', status: 'Active', indication: 'Home medication · cardiovascular prevention', author: 'Medication reconciliation' },
      { id: 'leo-ramipril', drugId: 'ramipril', name: 'Ramipril', form: 'Capsule', dose: '5 mg', route: 'Oral', frequency: 'Once daily', start: '2025-02-01T08:00:00+02:00', end: '2026-11-27T08:00:00+02:00', status: 'Stopped', stopReason: 'Held after dizziness on admission', indication: 'Home medication · hypertension', author: 'Medication reconciliation' },
      { id: 'leo-fluids', drugId: 'ringer', name: "Ringer's lactate", form: 'Infusion', dose: '1,000 mL', route: 'IV', frequency: 'Continuous', infusion: { unit: 'mL/h', rate: 80, additives: [] }, start: '2026-12-04T09:40:00+02:00', status: 'Active', indication: 'Oral intake below target', author: 'Andres Mägi' },
    ],
    doseRecords: leoDoseRecords,
    homeMedications: [
      homeMedication('home-leo-amlodipine', 'amlodipine', 'Amlodipine', 'Tablet', '5 mg', 'Once daily', 'Hypertension', 'Prescription centre'),
      homeMedication('home-leo-atorvastatin', 'atorvastatin', 'Atorvastatin', 'Tablet', '40 mg', 'At night', 'Cardiovascular prevention', 'Prescription centre'),
      homeMedication('home-leo-ramipril', 'ramipril', 'Ramipril', 'Capsule', '5 mg', 'Once daily', 'Hypertension', 'Prescription centre'),
    ],
    notes: [
      { id: 'leo-review', kind: 'clinical', title: 'Morning review', author: 'Andres Mägi · Internal medicine', time: '2026-12-04T09:30:00+02:00', encounterId: 'current', body: 'No further dizziness reported overnight. Walking independently on the ward. Routine observations and laboratory results reviewed. This is a fictional demonstration record.' },
      { id: 'leo-nursing', kind: 'nursing', title: 'Overnight nursing assessment', author: 'Jaana Ilves · Ward 4B', time: '2026-12-04T07:20:00+02:00', encounterId: 'current', body: 'Settled overnight. Call bell within reach. Patient reports no dizziness when mobilising to the bathroom this morning.' },
      { id: 'leo-pulmonology', kind: 'consultation', title: 'Pulmonology consultation', author: 'Katrin Saar · Pulmonology', time: '2026-12-01T15:00:00+02:00', encounterId: 'current', status: 'Signed',
        body: 'Suspected right upper lobe lung cancer. CT on 30 November showed a 34 mm mass and a suspicious right hilar node. Neither malignancy nor nodal involvement has been confirmed by biopsy. Provisional clinical stage cT2a cN1 cM0 (IIB, TNM 8) based on available imaging. Distant staging is incomplete. ECOG 1. Referred for thoracic tumour board review on 8 December to discuss tissue sampling and further staging.' },
      { id: 'leo-er-history', kind: 'medical-history', historySetting: 'emergency', historyVisit: 'emergency:0', title: 'ER history', author: 'Eleri Raud', time: '2026-11-27T08:15:00+02:00', encounterId: 'current', status: 'Signed',
        body: "Complaints: Dizziness on standing.\n\nHistory of present illness: This morning, on getting out of bed, he felt light-headed and had to sit down. The episode lasted a few minutes. He reports no fall or loss of consciousness. He has eaten and drunk less than usual over the past two days.\n\nPast medical history: Hypertension. He recalls taking two blood pressure medicines but is unsure of the doses.\n\nFamily history: Not yet discussed.\n\nSocial history: Lives alone and usually walks without assistance. His daughter can bring his medication list.\n\nObjective findings: Alert and able to describe the episode. No dizziness while seated.\n\nAssessment and plan: Admitted for observation after an episode of dizziness. Medication history to be clarified on the ward." },
    ],
    events: [
      { id: 'leo-admission', encounterId: 'current', time: '2026-11-27T08:00:00+02:00', label: 'Arrived at ER', type: 'encounter', status: 'Done', detail: 'Dizziness assessment · admitted to Ward 4B, Bed 14' },
      { id: 'leo-er-history-event', encounterId: 'current', time: '2026-11-27T08:15:00+02:00', label: 'ER history', type: 'note', status: 'Done', detail: 'Medical history · Eleri Raud', noteId: 'leo-er-history' },
      { id: 'leo-chest-ct-event', encounterId: 'current', time: '2026-11-30T14:00:00+02:00', label: 'Chest CT', type: 'imaging', status: 'Done', detail: 'Final report available', reportId: 'leo-chest-ct', requestingClinician: 'Andres Mägi' },
      { id: 'leo-pulmonology-event', encounterId: 'current', time: '2026-12-01T15:00:00+02:00', label: 'Pulmonology consultation', type: 'note', status: 'Done', detail: 'Katrin Saar · Pulmonology', noteId: 'leo-pulmonology' },
      { id: 'leo-review-event', encounterId: 'current', time: '2026-12-04T09:30:00+02:00', label: 'Morning review', type: 'note', status: 'Done', detail: 'Clinical note · Andres Mägi', noteId: 'leo-review' },
      { id: 'leo-nursing-event', encounterId: 'current', time: '2026-12-04T07:20:00+02:00', label: 'Overnight nursing assessment', type: 'note', status: 'Done', detail: 'Nursing note · Jaana Ilves', noteId: 'leo-nursing' },
    ],
    vitals: [{ id: 'vitals-leo-0600', patientId: wardPatient.id, round: '2026-12-04T06:00:00+02:00', time: '2026-12-04T06:15:00+02:00', values: { heartRate: 66, systolic: 104, diastolic: 64, respiratoryRate: 14, spo2: 97, temperature: 36.6, oxygen: false, consciousness: 'A' }, by: 'Riina Org', status: 'Recorded' }],
    imaging: [{ id: 'leo-chest-ct', encounterId: 'current', title: 'Chest CT', modality: 'CT', time: '2026-11-30T14:00:00+02:00', status: 'Final',
      indication: 'Persistent cough. Assess for a pulmonary lesion.', technique: 'Non-contrast CT of the chest.',
      findings: 'Spiculated 34 mm mass in the right upper lobe. Enlarged right hilar lymph node measuring 14 mm in short axis. No enlarged mediastinal nodes, pleural effusion or distant lesions in the imaged region.',
      impression: 'Suspected primary lung malignancy with possible right hilar nodal involvement. Tissue confirmation and further staging are needed.',
      author: 'Indrek Lill · Consultant radiologist', requester: 'Andres Mägi', measurements: {} }],
    encounters: [{ id: 'current', label: 'Current admission', type: 'Inpatient', reason: 'Observation following dizziness', location: 'Internal medicine · Ward 4B', status: 'Active', start: '2026-11-27T08:00:00+02:00', end: demoNow }],
  },
  {
    patient: outpatient,
    observations: [
      ...observationsAt('2026-09-10T08:00:00+03:00', 'previous', { alt: 38, ast: 30, bilirubin: 16, creatinine: 68, sodium: 140, crp: 3 }),
      ...observationsAt('2026-12-03T08:00:00+02:00', 'current', { alt: 28, ast: 24, bilirubin: 12, creatinine: 66, sodium: 140, crp: 2 }),
    ].map(item => ({ ...item, id: `${outpatient.id}-${item.id}` })),
    medications: [], homeMedications: [],
    notes: [
      { id: 'nora-referral', kind: 'clinical', title: 'Clinic referral', author: 'Eleri Raud · Internal medicine', time: '2026-11-20T14:00:00+02:00', encounterId: 'visit-referral', body: 'Scheduled clinic review to discuss routine laboratory results. Repeat samples available ahead of the visit. No active prescriptions recorded in this demonstration chart.' },
      { id: 'nora-nursing', kind: 'nursing', title: 'Pre-visit telephone check', author: 'Riina Org · Outpatient clinic', time: '2026-12-03T15:00:00+02:00', encounterId: 'current', body: 'Appointment time and clinic location confirmed by telephone. Patient reports no new concerns and plans to attend tomorrow.' },
    ],
    events: [
      { id: 'nora-sample', encounterId: 'current', time: '2026-12-03T08:00:00+02:00', label: 'Pre-visit blood sample', type: 'laboratory', status: 'Done', detail: 'Routine outpatient collection · results available', panelId: 'liver' },
      { id: 'nora-nursing-event', encounterId: 'current', time: '2026-12-03T15:00:00+02:00', label: 'Pre-visit telephone check', type: 'note', status: 'Done', detail: 'Nursing note · Riina Org', noteId: 'nora-nursing' },
      { id: 'nora-referral-event', encounterId: 'visit-referral', time: '2026-11-20T14:00:00+02:00', label: 'Clinic referral', type: 'note', status: 'Done', detail: 'Clinical note · Eleri Raud', noteId: 'nora-referral' },
      { id: 'nora-previous-visit', encounterId: 'previous', time: '2026-09-10T08:00:00+03:00', label: 'September clinic review', type: 'encounter', status: 'Done', detail: 'Routine laboratory review · Internal medicine clinic' },
    ],
    imaging: [], encounters: [
      { id: 'current', label: 'Current clinic visit', type: 'Outpatient', reason: 'Laboratory follow-up', location: 'Internal medicine · Consultation 2', status: 'Scheduled', start: '2026-12-03T08:00:00+02:00', end: '2026-12-04T12:00:00+02:00' },
      { id: 'visit-referral', label: 'Referral review', type: 'Outpatient', reason: 'Referral for clinic follow-up', location: 'Primary care clinic', status: 'Completed', start: '2026-11-20T14:00:00+02:00', end: '2026-11-20T14:30:00+02:00' },
      { id: 'previous', label: 'September clinic review', type: 'Outpatient', reason: 'Routine laboratory review', location: 'Internal medicine clinic', status: 'Completed', start: '2026-09-10T08:00:00+03:00', end: '2026-09-10T12:00:00+03:00' },
    ],
  },
  // SIM17: the existing record of the man who arrives unidentified after the bus crash (fictional), with no active encounter.
  {
    patient: { id: 'DEMO-2070', name: 'Raivo Kangur', initials: 'RK', age: 40, sex: 'Male', dob: '1986-07-23', personalCode: '38607230279',
      bloodType: 'O+', weightKg: 88, location: { setting: 'Not in care' }, allergies: ['Penicillin · anaphylaxis (2019)'], conditions: ['Hypertension', 'Hypercholesterolaemia'],
      contact: { address: 'Proovi tee 8, 75101 Kose', phone: '+000 5550 2070', email: null, nextOfKin: { name: 'Triin Kangur', relation: 'Spouse', phone: '+372 5553 2290' } } },
    observations: [], medications: [], notes: [], imaging: [],
    homeMedications: [
      ['ramipril', 'Ramipril', 'Capsule', '5 mg', 'Once daily', 'Hypertension'], ['atorvastatin', 'Atorvastatin', 'Tablet', '20 mg', 'At night', 'Hypercholesterolaemia'], ['omeprazole', 'Omeprazole', 'Capsule', '20 mg', 'Once daily', 'Dyspepsia'],
    ].map(([drugId, ...rest]) => ({ ...homeMedication(`home-raivo-${drugId}`, drugId, ...rest, 'Prescription centre'), recordedAt: '2025-11-14T10:20:00+02:00', recordedBy: 'Eleri Raud' })),
    vitals: [{ id: 'vitals-raivo-2025', patientId: 'DEMO-2070', round: '2025-11-14T10:00:00+02:00', time: '2025-11-14T10:05:00+02:00', values: { systolic: 146, diastolic: 92, heartRate: 72, weight: 88 }, by: 'Eleri Raud', status: 'Recorded' }],
    events: [{ id: 'raivo-bp-review', encounterId: 'raivo-2025', time: '2025-11-14T10:00:00+02:00', label: 'Blood pressure review', type: 'encounter', status: 'Done', detail: 'Internal medicine clinic' }],
    encounters: [{ id: 'raivo-2025', label: 'Blood pressure review', type: 'Outpatient', reason: 'Blood pressure review', location: 'Internal medicine clinic', status: 'Completed', start: '2025-11-14T10:00:00+02:00', end: '2025-11-14T10:30:00+02:00' }],
  },
  ...createSparseWardRecords(demoNow),
];

// Demo formulary: each route is its own product with its own doses and frequencies, so entries never need free-text parsing.
// Doses and limits are simplified demo rules, not dosing guidance.
// perKgBelowKg: the per-kg limit applies only under that weight (paracetamol: 60 mg/kg a day under 50 kg, else 4 g).
// childForm: the liquid a child under 12 is given instead (SIM17); the dose stays in mg.
// perKg: a dose prescribed in mg/kg (SIM14 neonates): the usual mg/kg doses to pick and the allowed mg/kg range of one dose.
const daily = (maxDailyMg, maxDailyMgPerKg) => ({ maxDailyMg, ...(maxDailyMgPerKg ? { maxDailyMgPerKg } : {}) });
// Infusion fluids run at a prescribed mL/h, continuously or as one bag, and may carry any combination of additives.
// A single bag may run as a bolus (500 mL over 15 minutes = 2,000 mL/h); a continuous rate stays at or below 500 mL/h.
const fluid = { unit: 'mL/h', min: 10, max: 500, singleMax: 2000 };
// The dose of an insulin prescribed by a capillary glucose correction scale.
export const correctionDoseText = 'By correction scale';
export const formulary = [
  { id: 'paracetamol', name: 'Paracetamol', products: [
    { route: 'Oral', form: 'Tablet', childForm: 'Oral suspension 24 mg/mL', doses: ['500 mg', '1 g'], adultDose: '1 g', frequencies: ['Every 6 hours', 'Every 8 hours', 'Every 6 hours as needed', 'Every 8 hours as needed', 'Every 4 hours as needed'], ...daily(4000, 60), perKgBelowKg: 50 },
    { route: 'IV', form: 'Infusion', doses: ['1 g'], frequencies: ['Every 6 hours', 'Every 8 hours', 'Every 6 hours as needed', 'Every 8 hours as needed'], ...daily(4000, 60), perKgBelowKg: 50 },
    { route: 'Nasogastric', form: 'Soluble tablet', doses: ['500 mg', '1 g'], adultDose: '1 g', frequencies: ['Every 6 hours', 'Every 8 hours', 'Every 6 hours as needed', 'Every 8 hours as needed'], ...daily(4000, 60), perKgBelowKg: 50 },
  ] },
  { id: 'ibuprofen', name: 'Ibuprofen', allergyClass: 'nsaid', products: [
    // SIM17: 30 mg/kg a day under 40 kg (a child), else 2.4 g.
    { route: 'Oral', form: 'Tablet', childForm: 'Oral suspension 20 mg/mL', doses: ['200 mg', '400 mg', '600 mg', '800 mg'], adultDose: '400 mg', frequencies: ['Every 8 hours', 'Every 8 hours as needed', 'Every 6 hours as needed'], ...daily(2400, 30), perKgBelowKg: 40 },
  ] },
  { id: 'naproxen', name: 'Naproxen', allergyClass: 'nsaid', products: [
    { route: 'Oral', form: 'Tablet', doses: ['250 mg', '500 mg'], adultDose: '500 mg', frequencies: ['Twice daily'], ...daily(1000) },
  ] },
  { id: 'morphine', name: 'Morphine', products: [
    { route: 'Oral', form: 'Oral solution', doses: ['5 mg', '10 mg'], frequencies: ['Every 4 hours as needed'] },
    { route: 'IV', form: 'Injection', doses: ['2.5 mg', '5 mg'], frequencies: ['Every 4 hours as needed'] },
    { route: 'IV infusion', form: 'Syringe driver', doses: ['50 mg in 50 mL'], frequencies: ['Continuous'], infusion: { unit: 'mg/h', min: 0.5, max: 20, unitsPerMl: 1, initial: 1 } },
    { route: 'Subcutaneous', form: 'Injection', doses: ['5 mg'], frequencies: ['Every 4 hours as needed'] },
  ] },
  { id: 'ondansetron', name: 'Ondansetron', products: [
    { route: 'Oral', form: 'Tablet', doses: ['4 mg', '8 mg'], frequencies: ['Every 8 hours as needed', 'Every 12 hours'], ...daily(24) },
    { route: 'IV', form: 'Injection', doses: ['4 mg', '8 mg'], frequencies: ['Every 8 hours as needed'], ...daily(24) },
  ] },
  // SIM12: chemotherapy premedication and the take-home antiemetic course.
  { id: 'dexamethasone', name: 'Dexamethasone', products: [
    { route: 'Oral', form: 'Tablet', doses: ['0.5 mg', '4 mg', '8 mg'], frequencies: ['Once daily', 'Twice daily'], ...daily(40) },
    { route: 'IV', form: 'Injection', doses: ['4 mg', '8 mg', '12 mg'], frequencies: ['Once daily'], ...daily(40) },
  ] },
  { id: 'metoclopramide', name: 'Metoclopramide', products: [
    { route: 'Oral', form: 'Tablet', doses: ['10 mg'], frequencies: ['Every 8 hours as needed', 'Three times daily', 'Every 8 hours'], ...daily(30, 0.5) },
    { route: 'IV', form: 'Injection', doses: ['10 mg'], frequencies: ['Every 8 hours as needed', 'Three times daily', 'Every 8 hours'], ...daily(30, 0.5) },
  ] },
  { id: 'omeprazole', name: 'Omeprazole', products: [
    { route: 'Oral', form: 'Capsule', doses: ['20 mg', '40 mg'], frequencies: ['Once daily', 'Twice daily'] },
    { route: 'IV', form: 'Infusion', doses: ['40 mg'], frequencies: ['Once daily'] },
    { route: 'Nasogastric', form: 'Dispersible tablet', doses: ['20 mg', '40 mg'], frequencies: ['Once daily', 'Twice daily'] },
  ] },
  { id: 'amoxicillin', name: 'Amoxicillin', allergyClass: 'penicillin', products: [
    { route: 'Oral', form: 'Capsule', doses: ['500 mg'], frequencies: ['Every 8 hours', 'Every 12 hours'] },
    { route: 'IV', form: 'Injection', doses: ['1 g'], frequencies: ['Every 8 hours', 'Every 12 hours'] },
  ] },
  { id: 'co-amoxiclav', name: 'Co-amoxiclav', allergyClass: 'penicillin', products: [
    // Keep historical 625 mg orders readable. New tablets show both components.
    { route: 'Oral', form: 'Tablet', doses: ['875/125 mg', '500/125 mg'], legacyDoses: ['625 mg'], fixedStrengths: true, defaultFrequency: 'Every 12 hours', frequencies: ['Every 12 hours', 'Every 8 hours', 'Once daily'] },
    { route: 'IV', form: 'Injection', doses: ['1.2 g', '600 mg'], fixedStrengths: true, defaultFrequency: 'Every 8 hours', frequencies: ['Every 8 hours', 'Every 12 hours', 'Once daily'] },
  ] },
  { id: 'ceftriaxone', name: 'Ceftriaxone', products: [{ route: 'IV', form: 'Infusion', doses: ['1 g', '2 g'], frequencies: ['Once daily'] }] },
  // A reserve antibiotic: restricted in the demo formulary settings, so a prescription waits for approval (ehr/medication-chart.js).
  { id: 'meropenem', name: 'Meropenem', products: [{ route: 'IV', form: 'Infusion', doses: ['500 mg', '1 g'], frequencies: ['Every 8 hours', 'Every 12 hours'], ...daily(6000) }] },
  { id: 'enoxaparin', name: 'Enoxaparin', products: [{ route: 'Subcutaneous', form: 'Prefilled syringe', doses: ['20 mg', '40 mg'], frequencies: ['Once daily', 'Every 12 hours'], maxDoseMg: 400, maxDailyMg: 800, times: { 'Once daily': ['21:00'] } }] },
  { id: 'apixaban', name: 'Apixaban', products: [{ route: 'Oral', form: 'Tablet', doses: ['2.5 mg', '5 mg', '10 mg'], frequencies: ['Twice daily'], maxDailyMg: 20 }] },
  { id: 'bisoprolol', name: 'Bisoprolol', products: [{ route: 'Oral', form: 'Tablet', doses: ['1.25 mg', '2.5 mg', '5 mg', '7.5 mg', '10 mg'], frequencies: ['Once daily'], maxDailyMg: 20 }] },
  { id: 'metoprolol', name: 'Metoprolol', products: [
    { route: 'Oral', form: 'Prolonged-release tablet', doses: ['23.75 mg', '47.5 mg', '95 mg', '190 mg'], frequencies: ['Once daily'], maxDailyMg: 190 },
    { route: 'IV', form: 'Injection', doses: ['2.5 mg', '5 mg'], frequencies: ['Every 6 hours as needed'], maxDailyMg: 15 },
  ] },
  { id: 'metformin', name: 'Metformin', products: [{ route: 'Oral', form: 'Tablet', doses: ['500 mg', '850 mg', '1 g'], frequencies: ['Once daily', 'Twice daily', 'Every 8 hours'], maxDailyMg: 3000 }] },
  { id: 'colecalciferol', name: 'Colecalciferol', products: [{ route: 'Oral', form: 'Tablet', doses: ['400 IU', '800 IU', '1000 IU', '2000 IU'], frequencies: ['Once daily'] }] },
  // Cephalosporin: penicillin allergy gives a cross-reactivity warning, not a block (ehr/medication-chart.js).
  { id: 'cefazolin', name: 'Cefazolin', allergyClass: 'cephalosporin', products: [{ route: 'IV', form: 'Injection', doses: ['1 g', '2 g', '3 g'], frequencies: ['Every 8 hours'], maxDailyMg: 12000 }] },
  { id: 'clindamycin', name: 'Clindamycin', products: [
    { route: 'Oral', form: 'Capsule', doses: ['150 mg', '300 mg'], adultDose: '300 mg', frequencies: ['Every 6 hours', 'Every 8 hours'], maxDailyMg: 1800 },
    { route: 'IV', form: 'Infusion', doses: ['600 mg', '900 mg'], frequencies: ['Every 8 hours'], maxDailyMg: 2700 },
  ] },
  // Adult demo tablet. https://www.medicines.org.uk/emc/product/2616/smpc
  { id: 'codeine', name: 'Codeine', products: [{ route: 'Oral', form: 'Tablet', doses: ['30 mg'], fixedStrengths: true, frequencies: ['Every 6 hours as needed'], ...daily(120) }] },
  { id: 'oxycodone', name: 'Oxycodone', products: [{ route: 'Oral', form: 'Capsule', doses: ['5 mg', '10 mg'], frequencies: ['Every 4 hours as needed', 'Every 6 hours as needed'] }] },
  // SIM14: pre-eclampsia: a 4 g loading dose over 20 minutes (Once), then 1 g/h from a 20 g in 500 mL bag (0.04 g/mL).
  { id: 'magnesium-sulfate', name: 'Magnesium sulfate', products: [
    { route: 'IV', form: 'Infusion', doses: ['1 g', '2 g', '4 g'], frequencies: ['Once daily'], maxDailyMg: 8000 },
    { route: 'IV infusion', form: 'Infusion', doses: ['20 g in 500 mL'], frequencies: ['Continuous'], infusion: { unit: 'g/h', min: 0.5, max: 2, unitsPerMl: 0.04, initial: 1 } },
  ] },
  { id: 'haloperidol', name: 'Haloperidol', products: [
    { route: 'Oral', form: 'Tablet', doses: ['0.5 mg', '1 mg'], frequencies: ['Every 12 hours', 'Every 6 hours as needed'], maxDailyMg: 5 },
    { route: 'Subcutaneous', form: 'Injection', doses: ['0.5 mg', '1 mg'], frequencies: ['Every 6 hours as needed'], maxDailyMg: 5 },
  ] },
  // Modified-release potassium chloride: 1 g is 13.4 mmol of potassium.
  { id: 'potassium-chloride', name: 'Potassium chloride', products: [{ route: 'Oral', form: 'Modified-release tablet', doses: ['1 g'], frequencies: ['Once daily', 'Twice daily', 'Every 8 hours'], maxDailyMg: 6000 }] },
  { id: 'alendronic-acid', name: 'Alendronic acid', products: [{ route: 'Oral', form: 'Tablet', doses: ['70 mg'], frequencies: ['Once weekly'] }] },
  { id: 'macrogol', name: 'Macrogol', products: [{ route: 'Oral', form: 'Oral powder', doses: ['13.8 g'], frequencies: ['Once daily', 'Twice daily'] }] },
  { id: 'furosemide', name: 'Furosemide', products: [
    { route: 'Oral', form: 'Tablet', doses: ['20 mg', '40 mg', '80 mg', '250 mg', '500 mg'], adultDose: '40 mg', frequencies: ['Once daily', 'Twice daily'] },
    // High IV doses (up to 250 mg, infused over an hour) are used in advanced kidney failure.
    { route: 'IV', form: 'Injection', doses: ['20 mg', '40 mg', '80 mg', '120 mg', '250 mg'], frequencies: ['Once daily', 'Twice daily'] },
  ] },
  { id: 'amlodipine', name: 'Amlodipine', products: [
    { route: 'Oral', form: 'Tablet', doses: ['5 mg', '10 mg'], frequencies: ['Once daily'] },
    { route: 'Nasogastric', form: 'Tablet', doses: ['5 mg', '10 mg'], frequencies: ['Once daily'] },
  ] },
  { id: 'ramipril', name: 'Ramipril', products: [{ route: 'Oral', form: 'Capsule', doses: ['2.5 mg', '5 mg', '10 mg'], frequencies: ['Once daily'] }] },
  { id: 'telmisartan', name: 'Telmisartan', products: [{ route: 'Oral', form: 'Tablet', doses: ['20 mg', '40 mg', '80 mg'], adultDose: '40 mg', frequencies: ['Once daily'], maxDailyMg: 80 }] },
  { id: 'tacrolimus', name: 'Tacrolimus', products: [{ route: 'Oral', form: 'Capsule', doses: ['0.5 mg', '1 mg', '2 mg', '5 mg'], frequencies: ['Twice daily', 'Once daily'] }] },
  { id: 'ciclosporin', name: 'Ciclosporin', products: [{ route: 'Oral', form: 'Capsule', doses: ['25 mg', '50 mg', '100 mg'], frequencies: ['Twice daily'] }] },
  { id: 'mycophenolate', name: 'Mycophenolate mofetil', products: [{ route: 'Oral', form: 'Tablet', doses: ['250 mg', '500 mg', '1 g'], frequencies: ['Twice daily'] }] },
  // SIM13 2W8: every 6 hours from the first dose with a number of doses gives a premedication course (13, 7 and 1 hours before contrast).
  { id: 'prednisolone', name: 'Prednisolone', products: [{ route: 'Oral', form: 'Tablet', doses: ['5 mg', '10 mg', '20 mg', '50 mg'], frequencies: ['Once daily', 'Every 6 hours'] }] },
  { id: 'atorvastatin', name: 'Atorvastatin', products: [{ route: 'Oral', form: 'Tablet', doses: ['20 mg', '40 mg', '80 mg'], frequencies: ['At night', 'Once daily'] }] },
  { id: 'lactulose', name: 'Lactulose', products: [
    { route: 'Oral', form: 'Oral solution', doses: ['15 mL'], frequencies: ['Twice daily'] },
    { route: 'Nasogastric', form: 'Oral solution', doses: ['15 mL'], frequencies: ['Twice daily'] },
  ] },
  { id: 'saline', name: 'Sodium chloride 0.9%', products: [{ route: 'IV', form: 'Infusion', doses: ['250 mL', '500 mL', '1,000 mL'], frequencies: ['Continuous', 'Single administration', 'Over 8 hours', 'Over 12 hours'], infusion: fluid }] },
  { id: 'ringer', name: "Ringer's lactate", products: [{ route: 'IV', form: 'Infusion', doses: ['250 mL', '500 mL', '1,000 mL'], frequencies: ['Continuous', 'Single administration'], infusion: fluid }] },
  { id: 'plasma-lyte', name: 'Plasma-Lyte 148', products: [{ route: 'IV', form: 'Infusion', doses: ['250 mL', '500 mL', '1,000 mL'], frequencies: ['Continuous', 'Single administration'], infusion: fluid }] },
  { id: 'glucose', name: 'Glucose 5%', products: [{ route: 'IV', form: 'Infusion', doses: ['250 mL', '500 mL', '1,000 mL'], frequencies: ['Continuous', 'Single administration'], infusion: fluid }] },
  // Titrated by the nurse within the prescribed range; the syringe holds 4 mg in 50 mL (80 mcg/mL).
  { id: 'insulin', name: 'Soluble insulin', products: [{ route: 'IV', form: 'Syringe driver', doses: ['50 IU in 50 mL'], frequencies: ['Continuous'], infusion: { unit: 'IU/h', min: 0.5, max: 10, unitsPerMl: 1, initial: 1, protocol: 'insulin' } }] },
  { id: 'heparin', name: 'Unfractionated heparin', products: [{ route: 'IV', form: 'Syringe driver', doses: ['25000 IU in 50 mL'], frequencies: ['Continuous'], infusion: { unit: 'IU/h', min: 100, max: 4000, unitsPerMl: 500, initial: 1000, protocol: 'heparin' } }] },
  { id: 'noradrenaline', name: 'Noradrenaline', products: [{ route: 'IV', form: 'Syringe driver', doses: ['4 mg in 50 mL'], frequencies: ['Continuous'], infusion: { unit: 'mcg/kg/min', min: 0.01, max: 1, mcgPerMl: 80 } }] },
  // Tube feed run by a feeding pump at a prescribed mL/h; a rate change is a changed prescription, as for fluids.
  { id: 'enteral-feed', name: 'Enteral feed 1.0 kcal/mL', products: [{ route: 'Nasogastric', form: 'Feed bag', doses: ['500 mL', '1,000 mL'], frequencies: ['Continuous'], infusion: { unit: 'mL/h', min: 10, max: 150 } }] },
  // Kidney failure and peritoneal dialysis. Intraperitoneal antibiotics are added to a dialysis bag; an empty frequency list leaves 'Once' (a loading or level-guided dose).
  // Oral vancomycin stays in the gut (C. difficile) and runs beside IV vancomycin; the duplicate check compares routes.
  { id: 'vancomycin', name: 'Vancomycin', routeSpecific: true, products: [
    { route: 'IV', form: 'Infusion', doses: ['500 mg', '750 mg', '1 g', '1.25 g', '1.5 g', '2 g'], frequencies: ['Every 12 hours', 'Once daily'] },
    { route: 'Intraperitoneal', form: 'Injection', doses: ['1 g', '1.5 g', '2 g'], frequencies: [] },
    { route: 'Oral', form: 'Capsule', doses: ['125 mg', '250 mg'], frequencies: ['Every 6 hours'] },
  ] },
  { id: 'ceftazidime', name: 'Ceftazidime', allergyClass: 'cephalosporin', products: [
    { route: 'IV', form: 'Injection', doses: ['1 g', '2 g'], frequencies: ['Every 8 hours', 'Every 12 hours', 'Once daily'] },
    { route: 'Intraperitoneal', form: 'Injection', doses: ['1 g'], frequencies: ['Once daily'] },
  ] },
  { id: 'clarithromycin', name: 'Clarithromycin', products: [{ route: 'Oral', form: 'Tablet', doses: ['250 mg', '500 mg'], frequencies: ['Every 12 hours'] }] },
  { id: 'warfarin', name: 'Warfarin', products: [{ route: 'Oral', form: 'Tablet', doses: ['1 mg', '1.5 mg', '2 mg', '2.5 mg', '3 mg', '4 mg', '5 mg'], frequencies: ['Once daily'], times: { 'Once daily': ['18:00'] } }] },
  { id: 'insulin-glargine', name: 'Insulin glargine', products: [{ route: 'Subcutaneous', form: 'Prefilled pen', doses: ['4 IU', '6 IU', '8 IU', '10 IU', '12 IU', '14 IU', '16 IU', '18 IU', '20 IU', '24 IU'], frequencies: ['Once daily'], times: { 'Once daily': ['22:00'] } }] },
  // Correction doses follow the capillary glucose scale.
  // "By correction scale": the dose follows the prescribed capillary glucose scale (correctionScale), checked at each dose.
  { id: 'insulin-aspart', name: 'Insulin aspart', products: [{ route: 'Subcutaneous', form: 'Prefilled pen', doses: ['2 IU', '4 IU', '6 IU', '8 IU', '10 IU', correctionDoseText], frequencies: ['With meals', 'With meals and at night', 'Three times daily', 'Every 4 hours as needed'], correctionScale: true }] },
  { id: 'phytomenadione', name: 'Phytomenadione (vitamin K)', products: [
    { route: 'Oral', form: 'Oral solution', doses: ['2 mg', '10 mg'], frequencies: [] },
    { route: 'IV', form: 'Injection', doses: ['2 mg', '10 mg'], frequencies: [] },
    // SIM14: newborn prophylaxis, 1 mg once (0.5 mg under 1.5 kg).
    { route: 'Intramuscular', form: 'Injection', doses: ['0.5 mg', '1 mg'], frequencies: [], newborn: true },
  ] },
  // Hypoglycaemia: given once as a slow IV injection (recorded as a dose) or run as one bag at a pump rate.
  { id: 'glucose-20', name: 'Glucose 20%', products: [{ route: 'IV', form: 'Infusion', doses: ['50 mL', '100 mL'], frequencies: ['Once', 'Single administration'], infusion: fluid }] },
  { id: 'darbepoetin', name: 'Darbepoetin alfa', products: [{ route: 'Subcutaneous', form: 'Prefilled syringe', doses: ['20 mcg', '30 mcg', '40 mcg', '60 mcg'], frequencies: ['Once weekly'] }, { route: 'IV', form: 'Prefilled syringe', doses: ['20 mcg', '30 mcg', '40 mcg', '60 mcg'], frequencies: ['Once weekly'] }] },
  { id: 'calcium-acetate', name: 'Calcium acetate', products: [{ route: 'Oral', form: 'Tablet', doses: ['950 mg'], frequencies: ['With meals'] }] },
  { id: 'alfacalcidol', name: 'Alfacalcidol', products: [{ route: 'Oral', form: 'Capsule', doses: ['0.25 mcg', '0.5 mcg'], frequencies: ['Once daily'] }] },
  { id: 'pantoprazole', name: 'Pantoprazole', products: [
    { route: 'Oral', form: 'Tablet', doses: ['20 mg', '40 mg'], frequencies: ['Once daily'] },
    { route: 'IV', form: 'Injection', doses: ['40 mg', '80 mg'], frequencies: ['Once daily', 'Twice daily'] },
    // SIM12: high-dose infusion after endoscopic haemostasis or for suspected peptic ulcer bleeding (80 mg in 50 mL).
    { route: 'IV infusion', form: 'Syringe driver', doses: ['80 mg in 50 mL'], frequencies: ['Continuous'], infusion: { unit: 'mg/h', min: 1, max: 8, unitsPerMl: 1.6, initial: 8 } },
  ] },
  // Peritoneal dialysis exchanges: one 2-litre bag per exchange.
  { id: 'physioneal-136', name: 'Physioneal 40 glucose 1.36%', products: [{ route: 'Intraperitoneal', form: 'Dialysis solution', doses: ['2,000 mL'], frequencies: ['Once daily', 'Twice daily', 'Three times daily', 'Every 8 hours', 'Every 6 hours'], times: { 'Three times daily': ['08:00', '13:00', '18:00'] } }] },
  { id: 'physioneal-227', name: 'Physioneal 40 glucose 2.27%', products: [{ route: 'Intraperitoneal', form: 'Dialysis solution', doses: ['2,000 mL'], frequencies: ['Once daily', 'Twice daily', 'Three times daily', 'Every 8 hours', 'Every 6 hours'], times: { 'Three times daily': ['08:00', '13:00', '18:00'] } }] },
  // Oxygen: a flow, or a range the nurse titrates within, to keep the prescribed SpO₂ target; no planned doses.
  // SIM13 4R3/4N20: the delivery device is the route, with a fixed flow or a range for that device.
  { id: 'oxygen', name: 'Oxygen', products: [
    ['Nasal cannula', ['1 L/min', '2 L/min', '3 L/min', '4 L/min', '1–2 L/min', '1–4 L/min', '2–4 L/min']],
    ['Simple face mask', ['5 L/min', '6 L/min', '8 L/min', '10 L/min', '5–10 L/min']],
    ['Non-rebreather mask', ['10 L/min', '15 L/min', '10–15 L/min']],
  ].map(([route, doses]) => ({ route, form: 'Medical gas', doses, frequencies: ['Continuously'], spo2Targets: ['88–92%', '92–96%', '94–98%'] })) },
  { id: 'extraneal', name: 'Extraneal (icodextrin)', products: [{ route: 'Intraperitoneal', form: 'Dialysis solution', doses: ['2,000 mL'], frequencies: ['Once daily'] }] },
  // SIM12: glucose 10 % (hypoglycaemia, insulin infusions), the ESBL step-down carbapenem, and common home medicines.
  // SIM14: neonatal maintenance glucose runs at a few mL/h, prescribed in mL/kg/day (perKgDay: the allowed range).
  // SIM14 3K1: a neonatal hypoglycaemia bolus is 2 mL/kg given once, so a typed volume is accepted (maxVolumeMl).
  { id: 'glucose-10', name: 'Glucose 10%', products: [{ route: 'IV', form: 'Infusion', doses: ['50 mL', '100 mL', '250 mL', '500 mL', '1,000 mL'], maxVolumeMl: 1000, frequencies: ['Continuous', 'Single administration', 'Once'], infusion: { ...fluid, min: 0.5, perKgDay: [30, 180] } }] },
  // SIM14 3K4: milk feeds are ordered like a scheduled medicine, so the nurse records each feed as given or not given.
  // Demo water content: WHO Baby-friendly Hospital Initiative p.88 (https://iris.who.int/handle/10665/43593)
  // and a prepared formula example, 133 g water per 148 mL (https://www.abbottnutrition.com/our-products/similac-alimentum).
  ...[['breast-milk', 'Expressed breast milk', 88], ['infant-formula', 'Infant formula', 90]].map(([id, name, fluidPercent]) => ({ id, name, products: ['Nasogastric', 'Oral'].map(route => ({ route, form: 'Milk feed', fluidPercent, doses: ['2 mL', '5 mL', '10 mL', '20 mL', '40 mL'], maxVolumeMl: 250, frequencies: ['Every 3 hours', 'Every 2 hours', 'Every 4 hours'] })) })),
  { id: 'ertapenem', name: 'Ertapenem', products: [{ route: 'IV', form: 'Infusion', doses: ['500 mg', '1 g'], adultDose: '1 g', frequencies: ['Once daily'], ...daily(1000) }] },
  { id: 'sertraline', name: 'Sertraline', products: [{ route: 'Oral', form: 'Tablet', doses: ['25 mg', '50 mg', '100 mg', '150 mg', '200 mg'], frequencies: ['Once daily'], maxDailyMg: 200 }] },
  { id: 'gliclazide', name: 'Gliclazide', products: [{ route: 'Oral', form: 'Modified-release tablet', doses: ['30 mg', '60 mg', '90 mg', '120 mg'], frequencies: ['Once daily'], maxDailyMg: 120 }] },
  { id: 'levothyroxine', name: 'Levothyroxine', products: [{ route: 'Oral', form: 'Tablet', doses: ['25 mcg', '50 mcg', '75 mcg', '100 mcg', '125 mcg', '150 mcg'], frequencies: ['Once daily'], times: { 'Once daily': ['06:00'] } }] },
  { id: 'tiotropium', name: 'Tiotropium', products: [{ route: 'Inhaled', form: 'Inhalation powder', doses: ['18 mcg'], frequencies: ['Once daily'] }] },
  { id: 'salbutamol', name: 'Salbutamol', products: [{ route: 'Inhaled', form: 'Pressurised inhaler', doses: ['100 mcg', '200 mcg'], frequencies: ['Every 4 hours as needed', 'Every 6 hours as needed'] }] },
  { id: 'loperamide', name: 'Loperamide', products: [{ route: 'Oral', form: 'Capsule', doses: ['2 mg', '4 mg'], frequencies: ['Every 4 hours as needed', 'Twice daily'], ...daily(16) }] },
  // SIM13 0D: acute coronary syndrome, stroke and contrast-allergy premedication medicines.
  // SIM13 0D1b: the daily limits of the antiplatelets allow the day-one loading dose plus a maintenance dose.
  // SIM14: 150 mg at night is pre-eclampsia prophylaxis in pregnancy.
  { id: 'aspirin', name: 'Acetylsalicylic acid', allergyClass: 'nsaid', products: [{ route: 'Oral', form: 'Tablet', doses: ['75 mg', '100 mg', '150 mg', '300 mg'], frequencies: ['Once daily', 'At night'], maxDailyMg: 400 }] },
  { id: 'ticagrelor', name: 'Ticagrelor', products: [{ route: 'Oral', form: 'Tablet', doses: ['60 mg', '90 mg', '180 mg'], frequencies: ['Twice daily'], maxDailyMg: 270 }] },
  { id: 'clopidogrel', name: 'Clopidogrel', products: [{ route: 'Oral', form: 'Tablet', doses: ['75 mg', '300 mg', '600 mg'], frequencies: ['Once daily'], maxDailyMg: 675 }] },
  { id: 'fondaparinux', name: 'Fondaparinux', products: [{ route: 'Subcutaneous', form: 'Prefilled syringe', doses: ['2.5 mg'], frequencies: ['Once daily'], maxDailyMg: 2.5 }] },
  { id: 'nitroglycerin', name: 'Nitroglycerin', products: [
    { route: 'Sublingual', form: 'Sublingual spray', doses: ['0.4 mg'], frequencies: ['Every 4 hours as needed'] },
    { route: 'IV infusion', form: 'Syringe driver', doses: ['50 mg in 50 mL'], frequencies: ['Continuous'], infusion: { unit: 'mg/h', min: 0.6, max: 6, unitsPerMl: 1, initial: 0.6 } },
  ] },
  { id: 'tamsulosin', name: 'Tamsulosin', products: [{ route: 'Oral', form: 'Prolonged-release capsule', doses: ['0.4 mg'], frequencies: ['Once daily'] }] },
  { id: 'cetirizine', name: 'Cetirizine', products: [{ route: 'Oral', form: 'Tablet', doses: ['10 mg'], frequencies: ['Once daily'] }] },
  { id: 'clemastine', name: 'Clemastine', products: [{ route: 'IV', form: 'Injection', doses: ['2 mg'], frequencies: ['Every 12 hours'] }] },
  { id: 'methylprednisolone', name: 'Methylprednisolone', products: [{ route: 'IV', form: 'Injection', doses: ['40 mg', '125 mg'], frequencies: ['Once daily', 'Every 6 hours'] }] },
  { id: 'filgrastim', name: 'Filgrastim', products: [{ route: 'Subcutaneous', form: 'Prefilled syringe', doses: ['300 mcg', '480 mcg'], frequencies: ['Once daily'] }] },
  // SIM14: neonatal antibiotics dosed in mg/kg. The per-kg daily limits stop an adult dose for a newborn.
  { id: 'ampicillin', name: 'Ampicillin', allergyClass: 'penicillin', products: [{ route: 'IV', form: 'Injection', doses: ['500 mg', '1 g', '2 g'], frequencies: ['Every 12 hours', 'Every 8 hours', 'Every 6 hours'], ...daily(12000, 300), perKgBelowKg: 50, perKg: { doses: [50, 100], min: 25, max: 100 } }] },
  // Extended interval: every 36 or 48 hours in preterm newborns, guided by the trough level (tests.gentamicin).
  { id: 'gentamicin', name: 'Gentamicin', products: [{ route: 'IV', form: 'Injection', doses: ['80 mg', '160 mg', '240 mg', '320 mg', '400 mg'], maxDoseMg: 560, frequencies: ['Once daily', 'Every 36 hours', 'Every 48 hours'], ...daily(560, 7), perKg: { doses: [4, 5], min: 2.5, max: 7 } }] },
  // SIM14: obstetric medicines (pre-eclampsia, preterm birth, postpartum haemorrhage, Rh-negative mother, pregnancy supplements).
  // SIM14 1O5: an IV antihypertensive starts as a single dose; repeats are a separate decision.
  { id: 'labetalol', name: 'Labetalol', products: [{ route: 'IV', form: 'Injection', doses: ['10 mg', '20 mg', '40 mg', '80 mg'], defaultFrequency: 'Once', frequencies: ['Every 6 hours as needed'], maxDailyMg: 300 }] },
  { id: 'nifedipine', name: 'Nifedipine', products: [{ route: 'Oral', form: 'Prolonged-release tablet', doses: ['10 mg', '20 mg', '30 mg'], frequencies: ['Every 12 hours', 'Once daily'], maxDailyMg: 120 }] },
  // Two doses 24 hours apart: once daily with two doses.
  { id: 'betamethasone', name: 'Betamethasone', products: [{ route: 'Intramuscular', form: 'Injection', doses: ['12 mg'], frequencies: ['Once daily'], maxDailyMg: 12 }] },
  { id: 'oxytocin', name: 'Oxytocin', products: [
    { route: 'IV', form: 'Injection', doses: ['5 IU', '10 IU'], frequencies: [] },
    { route: 'Intramuscular', form: 'Injection', doses: ['10 IU'], frequencies: [] },
    // 40 IU in 500 mL over 4 hours is one bag at 125 mL/h.
    { route: 'IV infusion', form: 'Infusion', doses: ['40 IU in 500 mL'], frequencies: ['Single administration', 'Continuous'], infusion: fluid },
  ] },
  { id: 'carbetocin', name: 'Carbetocin', products: [{ route: 'IV', form: 'Injection', doses: ['100 mcg'], frequencies: [] }] },
  { id: 'tranexamic-acid', name: 'Tranexamic acid', products: [{ route: 'IV', form: 'Injection', doses: ['500 mg', '1 g'], frequencies: ['Every 8 hours'], maxDailyMg: 4000 }] },
  { id: 'anti-d', name: 'Anti-D immunoglobulin', products: [{ route: 'Intramuscular', form: 'Prefilled syringe', doses: ['1500 IU'], frequencies: [] }] },
  { id: 'ferrous-sulfate', name: 'Ferrous sulfate', products: [{ route: 'Oral', form: 'Prolonged-release tablet', doses: ['100 mg'], frequencies: ['Once daily', 'Twice daily'], maxDailyMg: 200 }] },
  { id: 'folic-acid', name: 'Folic acid', products: [{ route: 'Oral', form: 'Tablet', doses: ['0.4 mg', '1 mg', '5 mg'], frequencies: ['Once daily'], maxDailyMg: 5 }] },
  // SIM16: influenza treatment (the renal dose is in medication-chart.js) and anticoagulant reversal dosed in IU/kg.
  { id: 'oseltamivir', name: 'Oseltamivir', products: [
    { route: 'Oral', form: 'Capsule', doses: ['30 mg', '75 mg'], adultDose: '75 mg', defaultFrequency: 'Twice daily', frequencies: ['Twice daily', 'Once daily'], maxDailyMg: 150 },
    { route: 'Nasogastric', form: 'Oral suspension', doses: ['30 mg', '75 mg'], adultDose: '75 mg', defaultFrequency: 'Twice daily', frequencies: ['Twice daily', 'Once daily'], maxDailyMg: 150 },
  ] },
  { id: 'pcc', name: 'Prothrombin complex concentrate', indication: 'Anticoagulant reversal', products: [
    { route: 'IV', form: 'Injection', doses: ['500 IU', '1000 IU', '1500 IU', '2000 IU'], frequencies: [], maxUnits: 5000, perKg: { doses: [25, 35, 50], min: 10, max: 50, unit: 'IU' } },
  ] },
  // SIM17: trauma resuscitation, rapid sequence intubation, sedation and the massive transfusion adjuncts. maxMcg: the largest
  // single dose a microgram product accepts, as maxUnits does for IU (fentanyl 1.5 mcg/kg intranasally at 30 kg is 45 mcg).
  { id: 'ketamine', name: 'Ketamine', products: [{ route: 'IV', form: 'Injection', doses: ['25 mg', '50 mg', '100 mg'], frequencies: [], maxDoseMg: 200, perKg: { doses: [1, 1.5, 2], min: 0.5, max: 2 } }] },
  { id: 'rocuronium', name: 'Rocuronium', products: [{ route: 'IV', form: 'Injection', doses: ['50 mg', '100 mg'], frequencies: [], maxDoseMg: 150 }] },
  { id: 'fentanyl', name: 'Fentanyl', products: [
    { route: 'IV', form: 'Injection', doses: ['50 mcg', '100 mcg'], frequencies: [], maxMcg: 200 },
    { route: 'Intranasal', form: 'Nasal spray', doses: ['50 mcg'], frequencies: [], maxMcg: 100, perKg: { doses: [1.5], min: 1, max: 2, unit: 'mcg' } },
    { route: 'IV infusion', form: 'Syringe driver', doses: ['2500 mcg in 50 mL'], frequencies: ['Continuous'], infusion: { unit: 'mcg/h', min: 10, max: 300, unitsPerMl: 50, initial: 50 } },
  ] },
  { id: 'propofol', name: 'Propofol', products: [{ route: 'IV infusion', form: 'Syringe driver', doses: ['500 mg in 50 mL'], frequencies: ['Continuous'], infusion: { unit: 'mg/h', min: 20, max: 400, unitsPerMl: 10, initial: 100 } }] },
  { id: 'midazolam', name: 'Midazolam', products: [
    { route: 'IV', form: 'Injection', doses: ['1 mg', '2 mg', '5 mg'], frequencies: [], maxDoseMg: 10 },
    { route: 'IV infusion', form: 'Syringe driver', doses: ['50 mg in 50 mL'], frequencies: ['Continuous'], infusion: { unit: 'mg/h', min: 0.5, max: 15, unitsPerMl: 1, initial: 2 } },
  ] },
  { id: 'calcium-gluconate', name: 'Calcium gluconate 10%', products: [{ route: 'IV', form: 'Injection', doses: ['10 mL', '20 mL', '30 mL'], frequencies: [] }] },
  { id: 'fibrinogen-concentrate', name: 'Fibrinogen concentrate', products: [{ route: 'IV', form: 'Injection', doses: ['1 g', '2 g', '4 g'], frequencies: [], maxDoseMg: 4000 }] },
  // SIM17: regional analgesia for rib fractures (a block catheter infusion from ward stock), local infiltration and opioid reversal.
  { id: 'ropivacaine', name: 'Ropivacaine', products: [
    { route: 'Perineural infusion', form: 'Infusion bag 2 mg/mL', doses: ['400 mg in 200 mL'], frequencies: ['Continuous'], infusion: { unit: 'mg/h', min: 2, max: 30, unitsPerMl: 2, initial: 16 } },
    { route: 'Epidural infusion', form: 'Infusion bag 2 mg/mL', doses: ['400 mg in 200 mL'], frequencies: ['Continuous'], infusion: { unit: 'mg/h', min: 2, max: 30, unitsPerMl: 2, initial: 12 } },
  ] },
  { id: 'lidocaine', name: 'Lidocaine', products: [{ route: 'Local infiltration', form: 'Injection 10 mg/mL (1 %)', doses: ['50 mg', '100 mg', '200 mg'], frequencies: [], maxDailyMg: 200 }] },
  { id: 'naloxone', name: 'Naloxone', products: [{ route: 'IV', form: 'Injection', doses: ['0.1 mg', '0.2 mg', '0.4 mg'], frequencies: ['Every 4 hours as needed'] }] },
  // Poisoning and alcohol withdrawal. Each acetylcysteine bag is one 'Once' dose in mg/kg with its start time and infusion time;
  // maxWeightKg caps the dosing weight (110 kg), so one bag stays at or below 22 g.
  { id: 'acetylcysteine', name: 'Acetylcysteine', products: [{ route: 'IV', form: 'Infusion', doses: ['1 g', '2 g', '5 g', '10 g'], frequencies: [], maxDoseMg: 22000, perKg: { doses: [100, 200], min: 50, max: 200, maxWeightKg: 110 } }] },
  { id: 'charcoal', name: 'Activated charcoal', products: [{ route: 'Oral', form: 'Oral suspension', doses: ['25 g', '50 g'], frequencies: [], maxDoseMg: 50000 }] },
  // As needed by the withdrawal score: the prescriber sets the minimum interval and the 24-hour maximum.
  { id: 'diazepam', name: 'Diazepam', products: [
    { route: 'Oral', form: 'Tablet', doses: ['5 mg', '10 mg', '20 mg'], frequencies: ['Every 6 hours', 'Every 4 hours as needed'], maxDailyMg: 120 },
    { route: 'IV', form: 'Injection', doses: ['5 mg', '10 mg'], frequencies: ['Every 4 hours as needed', 'Once'], maxDailyMg: 120 },
  ] },
  { id: 'lorazepam', name: 'Lorazepam', products: [
    { route: 'Oral', form: 'Tablet', doses: ['1 mg', '2 mg'], frequencies: ['Every 6 hours as needed'], maxDailyMg: 8 },
    { route: 'IV', form: 'Injection', doses: ['1 mg', '2 mg'], frequencies: ['Every 6 hours as needed', 'Once'], maxDailyMg: 8 },
  ] },
  { id: 'thiamine', name: 'Thiamine', products: [
    { route: 'IV', form: 'Injection', doses: ['100 mg', '200 mg', '500 mg'], frequencies: ['Three times daily'], maxDailyMg: 1500 },
    { route: 'Oral', form: 'Tablet', doses: ['100 mg'], frequencies: ['Three times daily', 'Once daily'], maxDailyMg: 300 },
  ] },
];
// SIM17: the trauma regimen's second gram of tranexamic acid, 1 g in 100 mL as one bag over 8 hours (12.5 mL/h).
formulary.find(drug => drug.id === 'tranexamic-acid').products.push({ route: 'IV infusion', form: 'Infusion', doses: ['1 g in 100 mL'], frequencies: ['Single administration'], infusion: fluid });
// SIM13 4W: tablets that may be crushed and given via a nasogastric tube share the oral doses.
for (const id of ['aspirin', 'ticagrelor', 'clopidogrel', 'atorvastatin', 'ramipril', 'apixaban']) {
  const drug = formulary.find(item => item.id === id), oral = drug.products.find(product => product.route === 'Oral');
  drug.products.push({ ...oral, route: 'Nasogastric', form: 'Tablet', frequencies: [...oral.frequencies] });
}
for (const drug of formulary) for (const product of drug.products) {
  if (product.infusion || product.frequencies.includes('Continuously')) continue;
  if (product.frequencies.includes('Once daily') && !product.frequencies.includes('Every 48 hours')) product.frequencies.push('Every other day');
  product.frequencies.push('Once');
}
// What a prescriber may type besides the generic name: ATC code, active ingredients (English and Estonian), product names and classes.
// Product names are examples of products on the Estonian market; a demo search aid, not a product register.
const searchTerms = {
  oseltamivir: ['J05AH02', 'oseltamiviir', 'Tamiflu', 'influenza', 'gripp', 'antiviral', 'viirusevastane'],
  ropivacaine: ['N01BB09', 'ropivakaiin', 'Naropin', 'local anaesthetic', 'lokaalanesteetikum', 'nerve block', 'närviblokaad', 'epidural'],
  lidocaine: ['N01BB02', 'lidokaiin', 'Lidocaine Grindeks', 'local anaesthetic', 'lokaalanesteetikum'],
  naloxone: ['V03AB15', 'naloksoon', 'opioid reversal', 'opioidi antidoot'],
  acetylcysteine: ['V03AB23', 'atsetüültsüsteiin', 'NAC', 'Acetylcysteine Sandoz', 'antidote', 'antidoot'],
  charcoal: ['A07BA01', 'aktiivsüsi', 'activated carbon', 'Carbomix', 'poisoning', 'mürgistus'],
  diazepam: ['N05BA01', 'diasepaam', 'Diazepeks', 'Diazepam Accord', 'benzodiazepine', 'bensodiasepiin', 'alcohol withdrawal', 'alkoholi võõrutus'],
  lorazepam: ['N05BA06', 'lorasepaam', 'Temelor', 'benzodiazepine', 'bensodiasepiin', 'alcohol withdrawal', 'alkoholi võõrutus'],
  thiamine: ['A11DA01', 'tiamiin', 'vitamin B1', 'B1-vitamiin', 'Thiamine Kabi', 'Wernicke'],
  pcc: ['B02BD01', 'PCC', 'protrombiini kompleksi kontsentraat', 'Octaplex', 'Beriplex', 'anticoagulant reversal', 'antikoagulandi toime pööramine'],
  aspirin: ['B01AC06', 'aspiriin', 'atsetüülsalitsüülhape', 'acetylsalicylic acid', 'ASA', 'Aspirin Cardio', 'Cardiomagnyl', 'antiplatelet', 'antiagregant'],
  ticagrelor: ['B01AC24', 'tikagrelor', 'Brilique', 'P2Y12', 'antiplatelet', 'antiagregant'],
  clopidogrel: ['B01AC04', 'klopidogreel', 'Plavix', 'Zyllt', 'P2Y12', 'antiplatelet', 'antiagregant'],
  fondaparinux: ['B01AX05', 'fondaparinuks', 'Arixtra', 'anticoagulant', 'antikoagulant'],
  nitroglycerin: ['C01DA02', 'nitroglütseriin', 'glyceryl trinitrate', 'GTN', 'Nitrolingual', 'Nitro Pohl', 'nitrate', 'nitraat'],
  tamsulosin: ['G04CA02', 'tamsulosiin', 'Omnic', 'Tamsulosin Teva', 'alpha blocker', 'alfablokaator'],
  cetirizine: ['R06AE07', 'tsetirisiin', 'Zyrtec', 'Cetirizin', 'antihistamine', 'antihistamiin'],
  clemastine: ['D04AA14', 'klemastiin', 'Tavegyl', 'antihistamine', 'antihistamiin'],
  methylprednisolone: ['H02AB04', 'metüülprednisoloon', 'Solu-Medrol', 'corticosteroid', 'kortikosteroid'],
  paracetamol: ['N02BE01', 'acetaminophen', 'Panadol', 'Perfalgan', 'Efferalgan', 'Paracetamol Kabi'],
  ibuprofen: ['M01AE01', 'Ibumetin', 'Nurofen', 'Ibustar', 'NSAID', 'MSPVA'],
  naproxen: ['M01AE02', 'naprokseen', 'Nalgesin', 'NSAID', 'MSPVA'],
  tacrolimus: ['L04AD02', 'takroliimus', 'Prograf', 'Advagraf', 'immunosuppressant'],
  ciclosporin: ['L04AD01', 'tsüklosporiin', 'Sandimmun', 'immunosuppressant'],
  mycophenolate: ['L04AA06', 'mükofenolaatmofetiil', 'CellCept', 'immunosuppressant'],
  prednisolone: ['H02AB06', 'prednisoloon', 'Prednisolon', 'corticosteroid'],
  morphine: ['N02AA01', 'morfiin', 'Sevredol', 'opioid'],
  ondansetron: ['A04AA01', 'Zofran', 'Ondansetron Kabi', 'antiemetic', 'antiemeetikum'],
  metoclopramide: ['A03FA01', 'metoklopramiid', 'Cerucal', 'antiemetic', 'antiemeetikum'],
  omeprazole: ['A02BC01', 'omeprasool', 'Losec', 'Omeprazol Actavis', 'PPI', 'proton pump inhibitor', 'prootonpumba inhibiitor'],
  amoxicillin: ['J01CA04', 'amoksitsilliin', 'Ospamox', 'Amoxil', 'penicillin', 'antibiotic', 'antibiootikum'],
  'co-amoxiclav': ['J01CR02', 'amoxicillin', 'amoksitsilliin', 'amoxicillin/clavulanate', 'clavulanic acid', 'klavulaanhape', 'Amoksiklav', 'Augmentin', 'penicillin', 'antibiotic', 'antibiootikum', '625 mg'],
  ceftriaxone: ['J01DD04', 'keftriaksoon', 'Rocephin', 'cephalosporin', 'tsefalosporiin', 'antibiotic', 'antibiootikum'],
  meropenem: ['J01DH02', 'meropeneem', 'Meronem', 'carbapenem', 'karbapeneem', 'antibiotic', 'antibiootikum'],
  enoxaparin: ['B01AB05', 'enoksapariin', 'Clexane', 'Inhixa', 'LMWH', 'heparin', 'hepariin'],
  furosemide: ['C03CA01', 'furosemiid', 'Lasix', 'Furosemide Sopharma', 'diuretic', 'diureetikum'],
  amlodipine: ['C08CA01', 'amlodipiin', 'Norvasc', 'Amlodipin-ratiopharm'],
  ramipril: ['C09AA05', 'Cardace', 'Tritace', 'ACE inhibitor', 'AKE inhibiitor'],
  apixaban: ['B01AF02', 'apiksabaan', 'Eliquis', 'DOAC', 'NOAC', 'anticoagulant', 'antikoagulant'],
  bisoprolol: ['C07AB07', 'bisoprolool', 'Concor', 'Bisoprolol-ratiopharm', 'beta blocker', 'beetablokaator'],
  metoprolol: ['C07AB02', 'metoprolool', 'Betaloc', 'Betaloc ZOK', 'Metoprolol Sandoz', 'beta blocker', 'beetablokaator'],
  metformin: ['A10BA02', 'metformiin', 'Glucophage', 'Siofor', 'Metformin Sandoz', 'antidiabetic', 'diabeedivastane'],
  colecalciferol: ['A11CC05', 'kolekaltsiferool', 'vitamin D', 'D-vitamiin', 'Vigantol', 'Devisol'],
  cefazolin: ['J01DB04', 'tsefasoliin', 'Cefazolin Sandoz', 'cephalosporin', 'tsefalosporiin', 'antibiotic', 'antibiootikum', 'surgical prophylaxis'],
  clindamycin: ['J01FF01', 'klindamütsiin', 'Dalacin', 'Klimicin', 'antibiotic', 'antibiootikum'],
  codeine: ['R05DA04', 'kodeiin', 'opioid'],
  oxycodone: ['N02AA05', 'oksükodoon', 'OxyNorm', 'OxyContin', 'opioid'],
  'potassium-chloride': ['A12BA01', 'kaaliumkloriid', 'KCl', 'potassium', 'kaalium', '13.4 mmol', 'Kalium-R', 'Kaleorid'],
  'alendronic-acid': ['M05BA04', 'alendronate', 'alendronaat', 'alendroonhape', 'Fosamax', 'bisphosphonate', 'bisfosfonaat', 'osteoporosis', 'osteoporoos'],
  'magnesium-sulfate': ['A12CC02', 'magneesiumsulfaat', 'magnesium', 'magneesium', 'MgSO4'],
  haloperidol: ['N05AD01', 'haloperidool', 'Haldol', 'antipsychotic', 'antipsühhootikum', 'delirium'],
  macrogol: ['A06AD15', 'makrogool', 'Forlax', 'Movicol', 'laxative', 'lahtisti'],
  atorvastatin: ['C10AA05', 'atorvastatiin', 'Lipitor', 'Atoris', 'Torvacard', 'statin', 'statiin'],
  lactulose: ['A06AD11', 'laktuloos', 'Duphalac', 'Portalak', 'laxative', 'lahtisti'],
  saline: ['B05BB01', 'sodium chloride', 'naatriumkloriid', 'NaCl', 'normal saline', 'füsioloogiline lahus', 'crystalloid', 'kristalloid'],
  ringer: ['B05BB01', 'Hartmann', 'Ringer-Lactate', 'Ringeri laktaat', 'crystalloid', 'kristalloid'],
  'plasma-lyte': ['B05BB01', 'Plasmalyte', 'balanced crystalloid', 'tasakaalustatud kristalloid', 'crystalloid', 'kristalloid'],
  glucose: ['B05BA03', 'dextrose', 'glükoos', 'Glucose B. Braun'],
  noradrenaline: ['C01CA03', 'norepinephrine', 'norepinefriin', 'Levophed', 'vasopressor'],
  'enteral-feed': ['enteral nutrition', 'enteraalne toitmine', 'tube feed', 'sondtoit', 'Nutrison', 'Fresubin'],
  'breast-milk': ['EBM', 'breast milk', 'rinnapiim', 'emapiim', 'feed', 'toitmine', 'enteral nutrition', 'enteraalne toitmine'],
  'infant-formula': ['formula', 'piimasegu', 'preterm formula', 'enneaegse piimasegu', 'feed', 'toitmine', 'enteral nutrition', 'enteraalne toitmine'],
  vancomycin: ['J01XA01', 'vankomütsiin', 'Vancomycin Kabi', 'Vancocin', 'glycopeptide', 'glükopeptiid', 'antibiotic', 'antibiootikum', 'MRSA'],
  ceftazidime: ['J01DD02', 'tseftasidiim', 'Fortum', 'Ceftazidime Kabi', 'cephalosporin', 'tsefalosporiin', 'antibiotic', 'antibiootikum'],
  clarithromycin: ['J01FA09', 'klaritromütsiin', 'Klacid', 'Fromilid', 'macrolide', 'makroliid', 'antibiotic', 'antibiootikum'],
  warfarin: ['B01AA03', 'varfariin', 'Marevan', 'Warfarin Orion', 'vitamin K antagonist', 'K-vitamiini antagonist', 'anticoagulant', 'antikoagulant'],
  'insulin-glargine': ['A10AE04', 'glargiininsuliin', 'Lantus', 'Abasaglar', 'Toujeo', 'basal insulin', 'basaalinsuliin', 'insulin', 'insuliin'],
  'insulin-aspart': ['A10AB05', 'asparaatinsuliin', 'NovoRapid', 'Fiasp', 'rapid-acting insulin', 'kiiretoimeline insuliin', 'insulin', 'insuliin', 'correction scale', 'korrektsiooniskaala', 'korrektsioonidoos', 'sliding scale', 'insuliiniskeem'],
  phytomenadione: ['B02BA01', 'fütomenadioon', 'vitamin K', 'K-vitamiin', 'Konakion', 'warfarin reversal'],
  'glucose-20': ['B05BA03', 'dextrose', 'glükoos', 'hypoglycaemia', 'hüpoglükeemia'],
  darbepoetin: ['B03XA02', 'darbepoetiin alfa', 'Aranesp', 'ESA', 'erythropoiesis-stimulating agent', 'erütropoeesi stimuleeriv aine'],
  'calcium-acetate': ['V03AE07', 'kaltsiumatsetaat', 'Renepho', 'phosphate binder', 'fosfaadisiduja'],
  alfacalcidol: ['A11CC03', 'alfakaltsidool', 'Alpha D3', 'Etalpha', 'vitamin D', 'D-vitamiin'],
  pantoprazole: ['A02BC02', 'pantoprasool', 'Controloc', 'Nolpaza', 'PPI', 'proton pump inhibitor', 'prootonpumba inhibiitor'],
  'physioneal-136': ['B05DB', 'peritoneal dialysis', 'peritoneaaldialüüs', 'PD fluid', 'dialysate', 'dialüüsilahus', 'Baxter'],
  'physioneal-227': ['B05DB', 'peritoneal dialysis', 'peritoneaaldialüüs', 'PD fluid', 'dialysate', 'dialüüsilahus', 'Baxter'],
  extraneal: ['B05DB', 'icodextrin', 'ikodekstriin', 'peritoneal dialysis', 'peritoneaaldialüüs', 'PD fluid', 'dialysate', 'dialüüsilahus', 'Baxter'],
  dexamethasone: ['H02AB02', 'deksametasoon', 'Dexamethasone Krka', 'Fortecortin', 'corticosteroid', 'kortikosteroid', 'antiemetic', 'antiemeetikum'],
  'glucose-10': ['B05BA03', 'dextrose', 'glükoos', 'hypoglycaemia', 'hüpoglükeemia'],
  ertapenem: ['J01DH03', 'ertapeneem', 'Invanz', 'carbapenem', 'karbapeneem', 'ESBL', 'antibiotic', 'antibiootikum'],
  sertraline: ['N06AB06', 'sertraliin', 'Zoloft', 'Serlift', 'SSRI', 'antidepressant', 'antidepressant'],
  gliclazide: ['A10BB09', 'gliklasiid', 'Diaprel', 'Gliclada', 'sulfonylurea', 'sulfonüüluurea', 'antidiabetic', 'diabeedivastane'],
  levothyroxine: ['H03AA01', 'levotüroksiin', 'Euthyrox', 'L-Thyroxin', 'thyroxine', 'türoksiin'],
  tiotropium: ['R03BB04', 'tiotroopium', 'Spiriva', 'inhaler', 'inhalaator', 'COPD', 'KOK'],
  salbutamol: ['R03AC02', 'salbutamool', 'Ventolin', 'Buventol', 'inhaler', 'inhalaator', 'bronchodilator', 'bronhodilataator'],
  loperamide: ['A07DA03', 'loperamiid', 'Imodium', 'Stopperan', 'antidiarrhoeal', 'kõhulahtisus'],
  filgrastim: ['L03AA02', 'filgrastiim', 'Zarzio', 'Neupogen', 'Nivestim', 'G-CSF', 'neutropenia', 'neutropeenia'],
  ampicillin: ['J01CA01', 'ampitsilliin', 'Ampicillin Sandoz', 'penicillin', 'antibiotic', 'antibiootikum', 'neonatal sepsis', 'vastsündinu sepsis'],
  gentamicin: ['J01GB03', 'gentamitsiin', 'Gentamicin Krka', 'aminoglycoside', 'aminoglükosiid', 'antibiotic', 'antibiootikum'],
  labetalol: ['C07AG01', 'labetalool', 'Trandate', 'beta blocker', 'beetablokaator', 'pre-eclampsia', 'preeklampsia'],
  nifedipine: ['C08CA05', 'nifedipiin', 'Corinfar', 'Corinfar Retard', 'retard', 'calcium channel blocker', 'kaltsiumikanali blokaator'],
  betamethasone: ['H02AB01', 'beetametasoon', 'Celestone', 'Diprophos', 'antenatal corticosteroid', 'antenataalne kortikosteroid'],
  oxytocin: ['H01BB02', 'oksütotsiin', 'Syntocinon', 'Oxytocin', 'uterotonic', 'uterotoonik', 'postpartum haemorrhage', 'sünnitusjärgne verejooks'],
  carbetocin: ['H01BB03', 'karbetotsiin', 'Duratocin', 'Pabal', 'uterotonic', 'uterotoonik'],
  'tranexamic-acid': ['B02AA02', 'traneksaamhape', 'Cyklokapron', 'Exacyl', 'antifibrinolytic', 'antifibrinolüütikum'],
  ketamine: ['N01AX03', 'ketamiin', 'Ketalar', 'Ketamine Hameln', 'anaesthetic', 'anesteetikum', 'RSI', 'sedation', 'sedatsioon'],
  rocuronium: ['M03AC09', 'rokuroonium', 'Esmeron', 'neuromuscular blocker', 'lihasrelaksant', 'RSI'],
  fentanyl: ['N01AH01', 'fentanüül', 'Fentanyl-Hameln', 'Instanyl', 'opioid', 'intranasal', 'ninasisene'],
  propofol: ['N01AX10', 'propofool', 'Diprivan', 'Propofol-Lipuro', 'sedation', 'sedatsioon', 'anaesthetic', 'anesteetikum'],
  midazolam: ['N05CD08', 'midasolaam', 'Dormicum', 'benzodiazepine', 'bensodiasepiin', 'sedation', 'sedatsioon'],
  'calcium-gluconate': ['A12AA03', 'kaltsiumglükonaat', 'calcium', 'kaltsium', 'hypocalcaemia', 'hüpokaltseemia'],
  'fibrinogen-concentrate': ['B02BB01', 'fibrinogeen', 'fibrinogeeni kontsentraat', 'Fibryga', 'RiaSTAP', 'fibrinogen', 'massive transfusion', 'massiivne transfusioon'],
  'anti-d': ['J06BB01', 'anti-D', 'anti-D immunoglobuliin', 'Rhophylac', 'RhD immunoglobulin', 'Rh-negative', 'Rh-negatiivne'],
  'ferrous-sulfate': ['B03AA07', 'raudsulfaat', 'Tardyferon', 'Sorbifer', 'iron', 'raud'],
  'folic-acid': ['B03BB01', 'foolhape', 'Folic acid Auxilia', 'folate', 'folaat', 'pregnancy', 'rasedus'],
};
const fold = text => String(text).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
// SIM13 2W6/5W5: Estonian spellings vary in doubled letters and z/s ("apiksaban", "metüülprednisolon", "tsetiriz"), so a word that
// does not match as typed is compared with doubled letters collapsed.
const loose = text => fold(text).replace(/z/g, 's').replace(/(.)\1+/g, '$1');
// Free-form formulary search: every word of the query must occur in the name, a search term, a form or a route,
// e.g. "panadol", "amoks iv", "B05BB01". `names` adds the names shown to the user (the Estonian name).
// Returns each match with the term that matched when it is not the name, so the list can say why it matched.
export function searchFormulary(query, drugs = formulary, names = drug => [drug.name]) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return drugs.map(drug => {
    // Strengths count too, so "ramipril 5 mg" or "ramipril 5mg" still finds the medicine.
    const shown = names(drug), terms = searchTerms[drug.id] || [], extra = drug.products.flatMap(product => [product.form, product.childForm || '', product.route, ...(product.doses || []).flatMap(dose => [dose, dose.replace(/\s+/g, '')])]);
    const all = [...shown, ...terms, ...extra].map(term => [term, fold(term), loose(term)]);
    if (!words.every(word => all.some(([, folded, loosened]) => folded.includes(word) || loosened.includes(loose(word))))) return null;
    const whole = words.join(' '), match = words.length ? terms.find(term => fold(term).includes(words[0])) : null;
    const rank = !words.length ? 0 : shown.some(name => fold(name).startsWith(whole)) ? 0 : all.some(([, folded]) => folded.startsWith(words[0])) ? 1 : 2;
    // SIM17 6e: ties sort by the name shown (the last of `names`, e.g. the Estonian one), not the English name.
    return { drug, match: match && !shown.some(name => fold(name).includes(words[0])) ? match : null, rank, label: shown.at(-1) };
  }).filter(Boolean).toSorted((a, b) => a.rank - b.rank || a.label.localeCompare(b.label)).map(({ drug, match }) => ({ drug, match }));
}
// Concentrates are never prescribed alone, only added to an infusion bag. Limits are demo rules for a peripheral line.
export const additives = [
  { id: 'kcl', name: 'Potassium chloride 7.4%', mmolPerMl: 1, amounts: ['10 mL', '20 mL', '30 mL', '40 mL'], maxMmolPerL: 40, maxMmolPerHour: 10 },
  { id: 'magnesium', name: 'Magnesium sulfate 25%', mmolPerMl: 1, amounts: ['4 mL', '8 mL', '10 mL', '20 mL'] },
  { id: 'calcium', name: 'Calcium gluconate 10%', mmolPerMl: 0.22, amounts: ['10 mL', '20 mL', '30 mL'] },
  { id: 'phosphate', name: 'Sodium glycerophosphate', mmolPerMl: 1, amounts: ['10 mL', '20 mL'] },
  { id: 'thiamine', name: 'Thiamine', amounts: ['100 mg', '200 mg', '300 mg'] },
  { id: 'vitamins', name: 'Water-soluble vitamins', amounts: ['1 vial'] },
];
// Any medicine outside the list goes in one free-text entry, e.g. "Furosemide 40 mg"; it has no limit checks.
export const otherAdditive = 'other';
// Frequencies with a rate at the pump: running continuously, or one bag given once.
export const infusionFrequencies = ['Continuous', 'Single administration'];
// Most administrations a frequency allows in 24 hours; "as needed" counts the maximum.
export const dosesPerDay = { Once: 1, 'Once daily': 1, 'Every other day': 1, 'Every 36 hours': 1, 'Every 48 hours': 1, 'At night': 1, 'Twice daily': 2, 'Every 12 hours': 2, 'Over 12 hours': 2, 'Every 8 hours': 3, 'Every 8 hours as needed': 3, 'Over 8 hours': 3, 'Every 6 hours': 4, 'Every 4 hours': 6, 'Every 3 hours': 8, 'Every 2 hours': 12, 'Every 6 hours as needed': 4, 'Every 4 hours as needed': 6, 'Once weekly': 1 / 7, 'With meals': 3, 'With meals and at night': 4, 'Three times daily': 3 };
// Terms naming an allergy class or a member of it, in English or Estonian (MSPVA: mittesteroidsed põletikuvastased ained).
// Class members err towards blocking: an override with a documented reason remains possible.
const allergyClassTerms = {
  penicillin: ['penicillin', 'penitsilliin', 'amoxicillin', 'amoksitsilliin', 'ampicillin', 'ampitsilliin', 'flucloxacillin', 'flukloksatsilliin', 'piperacillin', 'piperatsilliin'],
  nsaid: ['nsaid', 'mspva', 'mittesteroid', 'ibuprofen', 'ibuprofeen', 'aspirin', 'aspiriin', 'acetylsalicylic', 'atsetüülsalitsüül', 'diclofenac', 'diklofenak', 'naproxen', 'naprokseen', 'ketoprofen', 'ketoprofeen'],
};
// An allergy blocks a medicine when its text names the medicine (in either language) or the medicine's allergy class.
// A coded allergen (ATC code, at least the 4-character pharmacological subgroup such as J01C) blocks every medicine whose ATC code starts with it.
const atcCode = /^[A-Z]\d{2}[A-Z]{1,2}(\d{2})?$/;
export const drugAtc = drugId => (searchTerms[drugId] || []).find(term => atcCode.test(term)) || '';
const allergyMatches = (allergy, drug) => {
  const substance = allergy.split('·')[0], text = substance.toLowerCase();
  const terms = [drug.name, recordText(drug.name, 'et'), ...(allergyClassTerms[drug.allergyClass] || [])].map(term => term.toLowerCase());
  const atc = (searchTerms[drug.id] || []).find(term => atcCode.test(term));
  return terms.some(term => text.includes(term)) || Boolean(atc && substance.toUpperCase().split(/[^A-Z0-9]+/).some(code => atcCode.test(code) && atc.startsWith(code)));
};
export function findAllergy(drugId, patient) {
  const drug = formulary.find(item => item.id === drugId);
  return (drug && [...patient.allergies, ...(patient.allergyDetails || []).filter(item => item.certainty !== 'Refuted').map(item => `${item.allergen} · ${item.reaction} (${item.severity})`)].find(item => allergyMatches(item, drug))) || null;
}
export const medicinesBlockedBy = allergy => formulary.filter(drug => allergyMatches(allergy, drug));
// Store the formulary spelling for equivalent doses. Never interpret a concentration,
// combination or unitless number as a single mass.
export const acceptsMassDose = product => !product.fixedStrengths && product.doses.some(value => amountMg(value) !== null);
function prescriptionDose(product, dose) {
  if (typeof dose !== 'string') return null;
  // An Estonian thousands space (12 400 mg, also a no-break space) groups digits, it does not separate them.
  const text = dose.trim().replace(/\s+/g, ' ').replace(/(\d) (?=\d{3}(?!\d))/g, '$1');
  const listed = [...product.doses, ...(product.legacyDoses || [])];
  if (listed.includes(text)) return text;
  // SIM16 2f: the Estonian unit RÜ (as the form shows it) is IU.
  const match = text.match(/^(\d{1,9}(?:[.,]\d{1,6})?) ?(mg|g|micrograms?|[µμu]g|mcg|iu|rü|ml)$/i);
  if (!match) return null;
  const amount = Number(match[1].replace(',', '.'));
  if (!amount) return null;
  const unit = { mg: 'mg', g: 'g', iu: 'IU', rü: 'IU', ml: 'mL' }[match[2].toLowerCase()] || 'mcg';
  const normalized = `${amount} ${unit}`;
  if (listed.includes(normalized)) return normalized;
  if (unit === 'mL') return amount <= (product.maxVolumeMl ?? 0) ? normalized : null;
  // An IU/kg product takes whole IU up to its single-dose limit (SIM16 prothrombin complex concentrate).
  if (unit === 'IU') return product.maxUnits && Number.isInteger(amount) && amount <= product.maxUnits ? normalized : null;
  // SIM17: a microgram product (fentanyl) takes micrograms up to its single-dose limit.
  if (unit === 'mcg' && product.maxMcg) return amount <= product.maxMcg ? normalized : null;
  const mg = amountMg(normalized);
  if (mg === null) return null;
  const equivalent = listed.find(value => amountMg(value) === mg);
  if (equivalent) return equivalent;
  if (!acceptsMassDose(product)) return null;
  const limit = product.maxDoseMg || Math.max(...product.doses.map(amountMg));
  return mg <= limit ? normalized : null;
}
export const doseAllowed = (product, dose) => prescriptionDose(product, dose) !== null;
// Oral and IV vancomycin are different treatments (gut vs systemic): for routeSpecific drugs the same medicine also means the same route.
export const sameRoute = (a, b) => !formulary.find(drug => drug.id === (a.drugId || b.drugId))?.routeSpecific || a.route === b.route;
export const isCurrentMedication = item => ['Active', 'Scheduled', 'Paused'].includes(item?.status);
// A one-time dose completes when given or skipped, or at the projected end of a timed IV dose.
// Never recorded, it expires 24 hours after its planned (or moved)
// time, as nurses can be hours late; a late dose may still be recorded against it. Computed when the record is read, never stored.
export function onceStatus(item, doseRecords, now = getDemoNow()) {
  if (item.frequency !== 'Once' || !(isCurrentMedication(item) || item.status === 'Expired')) return item.status;
  const own = doseRecords.filter(dose => dose.medicationId === item.id);
  if (own.some(dose => dose.action === 'skipped')) return 'Completed';
  if (item.infuseOverMinutes && own.some(dose => {
    const timing = timedDose(item, dose);
    return timing && (timing.paused || Date.parse(timing.endTime) > Date.parse(now));
  })) return item.status === 'Expired' ? 'Active' : item.status;
  // A first dose may still authorise repeats. Only a never-given order expires.
  if (own.some(dose => dose.action === 'given')) return item.repeat && own.filter(dose => dose.repeat).length < item.repeat.count ? item.status : 'Completed';
  const moved = own.find(dose => dose.action === 'rescheduled');
  const planned = moved ? Date.parse(moved.time) : startMinute(item);
  // A saved change (e.g. a countersignature) may have stored the computed Expired; it reopens if the clock is set back.
  return planned + 24 * 3600000 <= Date.parse(now) ? 'Expired' : item.status === 'Expired' ? 'Active' : item.status;
}
// A home medicine still marked Taking whose hospital prescription was stopped (and not replaced): the stopped prescription, else null.
// The discharge ends every hospital prescription; that is not a decision about the home medicine.
export const dischargeStopReason = 'Ended at discharge';
export function hospitalStop(record, item) {
  const same = record.medications.filter(med => ((item.drugId && med.drugId === item.drugId) || med.name.toLowerCase() === item.name.toLowerCase()) && sameRoute(item, med));
  // A stop the doctor settled later on the home list (kept, changed or confirmed) no longer counts.
  const settled = Math.max(Date.parse(item.confirmed?.at) || 0, Date.parse(item.updatedAt) || 0);
  return item.status === 'Taking' && !same.some(isCurrentMedication) ? same.filter(med => med.status === 'Stopped' && med.stopReason !== dischargeStopReason && !(settled >= Date.parse(med.end))).at(-1) || null : null;
}
// The home medication list is the patient's one medicine list after discharge (no separate discharge list), so before discharge
// the doctor settles where it differs from the stay's prescriptions. Kinds: change (other hospital dose), withheld, stopped (in
// hospital), unprescribed (not given in hospital) and new (a hospital medicine not on the home list: optional). Confirming a
// home entry during the stay settles it; changing or stopping it removes the difference.
export function homeListReview(record, encounter) {
  const since = Date.parse(encounter.start), same = (a, b) => ((a.drugId && a.drugId === b.drugId) || a.name.toLowerCase() === b.name.toLowerCase()) && sameRoute(a, b);
  const current = record.medications.filter(med => isCurrentMedication(med) && !isInfusion(med) && med.frequency !== 'Once' && !/intraven/i.test(med.route));
  const taking = (record.homeMedications || []).filter(item => item.status === 'Taking');
  return [
    ...taking.filter(home => home.hold || !(Date.parse(home.confirmed?.at) >= since)).flatMap(home => {
      const medication = current.find(med => same(home, med));
      if (home.hold) return [{ kind: 'withheld', home, medication, ...(home.hold.keptAt ? { kept: true } : {}) }];
      // A hospital prescription paused now is a withheld medicine: restart it at home or stop it.
      if (medication?.status === 'Paused') return [{ kind: 'withheld', home, medication }];
      if (medication) return medication.dose !== home.dose || medication.frequency !== home.frequency || medication.route !== home.route ? [{ kind: 'change', home, medication }] : [];
      const stopped = hospitalStop(record, home);
      return [{ kind: stopped ? 'stopped' : 'unprescribed', home, medication: stopped }];
    }),
    ...current.filter(med => med.drugId && !taking.some(home => same(home, med))).map(medication => ({ kind: 'new', medication })),
  ];
}
const parseInstant = value => typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
// Validates a pause (hold). The server records it in medication.holds; doses inside a hold are not given.
export function pauseMedication(medication, input = {}) {
  if (!['Active', 'Scheduled'].includes(medication?.status)) throw new Error('Only active or scheduled prescriptions can be paused.');
  const reason = cleanText(input.reason);
  if (!validText(reason)) throw new Error('Give a reason for pausing of 1 to 200 characters.');
  if (input.resumeAt === undefined || input.resumeAt === null || input.resumeAt === '') return { reason, until: null };
  const time = parseInstant(input.resumeAt), now = Date.parse(getDemoNow());
  if (!Number.isFinite(time)) throw new Error('Choose a valid resume time.');
  if (time <= now) throw new Error('The resume time must be in the future.');
  if (time > now + 30 * 86400000) throw new Error('Choose a resume time within the next 30 days.');
  if (medication.end && time >= Date.parse(medication.end)) throw new Error('The resume time is after the prescription ends.');
  return { reason, until: new Date(time).toISOString() };
}
// Entries are typed to the minute, so an administration counts from the minute the prescription started.
const startMinute = medication => Math.floor(Date.parse(medication.start) / 60000) * 60000;
const inHold = (medication, instant) => (medication.holds || []).some(hold => instant >= Date.parse(hold.from) && (!hold.until || instant < Date.parse(hold.until)));
// Only the dosing limits cross from hospital orders to the home list, portal and prescription centre.
export const prnLimits = item => Object.fromEntries(['minimumIntervalHours', 'maximumDailyMg', 'maximumDoses']
  .filter(key => item[key] != null).map(key => [key, item[key]]));
// Minimum hours between as-needed doses, from the most doses the frequency allows per day.
export const prnIntervalHours = medication => /as needed/i.test(medication?.frequency || '') && dosesPerDay[medication.frequency] ? medication.minimumIntervalHours || 24 / dosesPerDay[medication.frequency] : null;
// A naturally ended scheduled course can still have undocumented doses in this open visit.
// Never reopen a stopped prescription or authorise a new dose after the end.
export function endedCourse(record, medication) {
  return medication.status === 'Completed' && Date.parse(medication.end) <= Date.parse(getDemoNow())
    && !medication.stoppedBy && !medication.stoppedAt && !medication.stopReason
    && medication.frequency !== 'Once' && !medication.infusion && !prnIntervalHours(medication)
    && record.encounters?.some(item => item.id === medication.encounterId && item.status === 'Active');
}
export function checkDoseAdministration(record, medication, input) {
  const given = Date.parse(input.time);
  if (endedCourse(record, medication) && input.action === 'given' && input.elsewhere === undefined
    && /^.+@\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input.doseId) && given >= startMinute(medication) && given < Date.parse(medication.end)) {
    if (!cleanText(input.reason)) throw new Error('A dose on an expired order needs a late entry reason.');
    // Check the original interval, pauses and approvals without changing the saved order.
    return checkAdministration({ ...medication, status: 'Active' }, input.time);
  }
  return checkAdministration(medication, input.time);
}
export function checkAdministration(medication, time, pastRun = false) {
  // A replaced prescription (a dose change) still takes the doses given before the change: late documentation. So does an expired one-time dose. A stop closes it.
  if ((!['Active', 'Scheduled', 'Replaced', 'Expired'].includes(medication.status) && !(pastRun && medication.status === 'Stopped')) || (medication.end && Date.parse(time) >= Date.parse(medication.end))) throw safetyError('prescription_closed', `Stopped by ${medication.stoppedBy || medication.holds?.at(-1)?.by || medication.author || 'prescriber'} at ${tallinnMinute(medication.end || medication.holds?.at(-1)?.from || medication.start).replace('T', ' ')}.`);
  // SIM12 1N14: sepsis cannot wait for the stewardship approval at night: a pending restricted medicine may be given for its first 24 h.
  const grace = medication.approval?.status === 'Pending' && Date.parse(time) < Date.parse(medication.start) + 24 * 3600000;
  if (medication.approval && medication.approval.status !== 'Approved' && !grace) throw safetyError('approval_pending', 'This restricted medicine must be approved within 24 hours of its start; ask an infectious disease specialist or pharmacist to approve it.');
  if (inHold(medication, Date.parse(time))) throw safetyError('prescription_closed', 'This prescription is paused. Resume it before recording a dose.');
}
export const tallinnMinute = instant => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Tallinn', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant)).replace(' ', 'T');
// SIM13 0E17: name the EHR time, which may be a fixed demo clock.
const futureDose = now => new Error(`A dose cannot be recorded as given in the future. The EHR time is ${tallinnMinute(now).slice(11)}.`);
const safetyError = (code, message) => Object.assign(new Error(message), { code });
const amountMg = dose => { const match = String(dose).match(/^([\d.]+) (mg|g)$/); return match ? Number(match[1]) * (match[2] === 'g' ? 1000 : 1) : null; };
// SIM17 2g: the controlled-drug register counts mg, so a microgram dose (fentanyl 45 mcg) is 0.045 mg there.
export const doseMg = dose => { const match = String(dose).match(/^([\d.]+) mcg$/); return match ? Number(match[1]) / 1000 : amountMg(dose); };
// A timed IV dose stays one administration. Only the running segments consume the
// prescribed time. There is no projected end while waiting for a restart.
export function timedDose(medication, dose) {
  if (medication?.route !== 'IV' || (!medication.infuseOverMinutes && !dose?.endTime) || medication.infusion ||
    dose?.action !== 'given' || !dose.time || dose.elsewhere || dose.source ||
    dose.medicationId !== medication.id) return null;
  const segments = [];
  let from = dose.time, remaining = (medication.infuseOverMinutes || 0) * 60000;
  for (const event of dose.interruptions || []) {
    if (event.action === 'pause') {
      segments.push({ from, to: event.time });
      remaining -= Date.parse(event.time) - Date.parse(from);
      from = null;
    } else from = event.time;
  }
  const expected = from && !dose.endTime ? new Date(Date.parse(from) + remaining).toISOString() : null;
  // A closed order limits projected running time, but is not a witnessed end.
  const closed = ['Stopped', 'Replaced'].includes(medication.status) && medication.end &&
    (!expected || Date.parse(medication.end) < Date.parse(expected));
  const outcome = dose.endTime ? dose.finish?.action || 'complete' : closed ? 'closed' : null;
  const endTime = dose.endTime || (closed ? medication.end : expected);
  if (from && Date.parse(from) < Date.parse(endTime)) segments.push({ from, to: endTime });
  return { segments, endTime, outcome, paused: !from && !outcome, remainingMs: remaining, remainingMinutes: Math.ceil(remaining / 60000) };
}
export const doseEnd = (medication, dose) => dose?.endTime || timedDose(medication, dose)?.endTime || null;

// Compare the actual intervals, including a late entry before an already recorded dose.
// A paused, current course reserves its unfinished dose until it is resumed or stopped.
export function timedDoseConflict(record, medication, time, resuming = null, endTime = null) {
  if (medication?.route !== 'IV' || (!medication.infuseOverMinutes && !endTime) || medication.infusion || !Number.isFinite(time)) return null;
  const end = endTime ? Date.parse(endTime) : time + (resuming ? timedDose(medication, resuming)?.remainingMs : medication.infuseOverMinutes * 60000);
  for (const dose of record.doseRecords || []) {
    if (dose.action !== 'given' || dose.id === resuming?.id || Date.parse(dose.time) >= end) continue;
    const other = record.medications.find(item => item.id === dose.medicationId);
    if (!other || other.route !== 'IV' || (other.id !== medication.id && !sameMedicine(medication, other))) continue;
    const running = timedDose(other, dose);
    if (!running) continue;
    if (running.segments.some(segment => Date.parse(segment.from) < end && Date.parse(segment.to) > time)
      || (running.paused && isCurrentMedication(other) && Date.parse(dose.interruptions.at(-1).time) < end)) return running;
  }
  return null;
}

// A restart changes the projected finish, never the next prescription.
export function nextTimedOverlap(record, medication, dose, time) {
  const timing = timedDose(medication, dose);
  if (!timing?.paused || !Number.isFinite(time)) return null;
  const end = time + timing.remainingMs;
  const next = doseSchedule(record, addDays(tallinnDate(time), -1), 4)
    .filter(row => isCurrentMedication(row.medication) && row.medication.route === 'IV'
      && row.medication.infuseOverMinutes && sameMedicine(medication, row.medication))
    .flatMap(row => row.doses)
    .filter(slot => slot.id !== dose.id && ['Planned', 'Rescheduled', 'Not recorded'].includes(slot.status)
      && Date.parse(slot.effectiveAt) >= Date.parse(dose.time) && Date.parse(slot.effectiveAt) < end)
    .toSorted((a, b) => Date.parse(a.effectiveAt) - Date.parse(b.effectiveAt))[0];
  return next ? { next: next.effectiveAt, end: new Date(end).toISOString() } : null;
}

function checkTimedDose(record, medication, time, resuming, endTime) {
  if (timedDoseConflict(record, medication, time, resuming, endTime)) {
    throw safetyError('dose_overlap', 'Another IV dose of this medicine overlaps or is paused. Check the administration times with the prescriber.');
  }
}

function updateTimedDose(record, medication, dose, input) {
  const timing = timedDose(medication, dose);
  const finishing = ['complete', 'stop'].includes(input.action);
  if (finishing && (!timing || dose.endTime)) throw safetyError('dose_changed', 'This dose has changed. Reopen the administration to check it.');
  if (!finishing && timing?.outcome === 'closed') throw safetyError('prescription_closed', 'This dose cannot be paused or resumed. Reopen the administration to check its status.');
  if (!finishing && (!timing || dose.endTime || timing.paused !== (input.action === 'resume'))) throw safetyError('dose_changed', 'This dose cannot be paused or resumed. Reopen the administration to check its status.');
  const reason = cleanText(input.reason);
  if ((input.reason !== undefined && typeof input.reason !== 'string') || ((input.action !== 'complete' || reason) && !validText(reason))) throw new Error('Enter a reason of 1 to 200 characters.');
  const at = parseInstant(input.time);
  if (!Number.isFinite(at) || !validDate(input.time.slice(0, 10)) || !/^T(?:[01]\d|2[0-3]):\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(input.time.slice(10))) throw new Error('Choose a valid time.');
  const now = Date.parse(getDemoNow());
  if (at > now) throw futureDose(now);
  if (at < now - 7 * 86400000 || (!reason && at < now - 12 * 3600000)) throw new Error('Record doses within 12 hours. An older entry is a late entry: give the reason, up to 7 days back.');
  if (at <= Date.parse(dose.interruptions?.at(-1)?.time || dose.time)) throw new Error('Enter a time after the last entry for this dose.');
  if (medication.status === 'Entered in error') throw safetyError('prescription_closed', 'This dose cannot be paused or resumed. Reopen the administration to check its status.');
  if (finishing) {
    const endTime = new Date(at).toISOString();
    if (dose.interruptions?.at(-1)?.action !== 'pause') {
      checkTimedDose(record, medication, Date.parse(dose.interruptions?.at(-1)?.time || dose.time), dose, endTime);
    }
    return { ...dose, endTime, finish: { action: input.action, time: endTime, reason } };
  }
  if (timing.paused) {
    if (!['Active', 'Scheduled'].includes(medication.status) || inHold(medication, now) || (medication.end && now >= Date.parse(medication.end))) throw safetyError('prescription_closed', 'Resume a dose only on a current prescription that is not on hold.');
    checkAdministration(medication, input.time);
    checkTimedDose(record, medication, at, dose);
  } else if (at >= Date.parse(timing.endTime)) throw new Error('The pause must be before the expected end of this dose.');
  const event = { action: input.action, time: new Date(at).toISOString(), reason };
  return { ...dose, interruptions: [...(dose.interruptions || []), event] };
}
// Most mg a prescription allows in 24 hours at its current dose; an as-needed order counts its maximum number of doses.
function maximumScheduledMg(dose, count, firstDose) {
  const mg = amountMg(dose);
  if (mg === null) return null;
  const first = amountMg(firstDose);
  return first === null ? mg * count : Math.max(mg * count, first + mg * Math.max(0, count - 1));
}
export const prescribedDailyMg = item => maximumScheduledMg(item?.dose, item?.maximumDoses ?? dosesPerDay[item?.frequency] ?? 1, item?.firstDose);
export const formatMg = mg => mg >= 1000 && Number.isInteger(mg) ? `${mg / 1000} g` : `${Number(mg.toFixed(6))} mg`;
// A dose in mg/kg at a weight, to 0.1 mg: 50 mg/kg at 2.05 kg is 102.5 mg.
// SIM16: a product dosed in IU/kg (prothrombin complex concentrate) gives whole IU: 25 IU/kg at 62 kg is 1550 IU.
export const perKgUnit = product => product?.perKg?.unit || 'mg';
// The weight a mg/kg dose uses: the recorded weight, capped where the product sets a maximum (acetylcysteine at 110 kg).
export const perKgWeight = (product, weightKg) => weightKg && Math.min(weightKg, product?.perKg?.maxWeightKg ?? Infinity);
// SIM17: a dose in mcg/kg gives micrograms to 0.1 mcg: 1.5 mcg/kg at 30 kg is 45 mcg.
export const perKgDose = (mgPerKg, weightKg, unit = 'mg') => unit === 'IU' ? `${Math.round(mgPerKg * weightKg)} IU` : unit === 'mcg' ? `${Math.round(mgPerKg * weightKg * 10) / 10} mcg` : formatMg(Math.round(mgPerKg * weightKg * 10) / 10);
const cleanText = value => typeof value === 'string' ? value.trim() : '';
const validText = value => value.length >= 1 && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value);

// Values a hold parameter can name, with the limits a prescriber may set: observations, and capillary glucose (mmol/L).
export const holdMeasures = { systolic: [50, 200], heartRate: [30, 150], glucose: [2, 15] };
// The units a correction scale gives for a capillary glucose: the highest row the glucose reaches, else none.
export function correctionDose(medication, glucose) {
  if (typeof glucose !== 'number' || !Number.isFinite(glucose) || glucose < 0.5 || glucose > 40) throw new Error('Enter the capillary glucose (0.5 to 40 mmol/L) for the correction scale.');
  return medication.correctionScale.filter(row => glucose >= row.from).at(-1)?.units ?? 0;
}
// Where a home medication entry comes from. Only prescribers record a new prescription.
export const homeSources = ['Patient', 'Relative or carer', 'Pill box or packaging', 'GP prescription', 'Prescription centre', 'New prescription'];
// Home-list details beyond dose and frequency: when it is taken (e.g. "morning", "after dialysis Mon/Wed/Fri"), the last day of a
// course, and whether a care provider gives it (e.g. the dialysis unit) instead of the patient at home.
export const homeDetailKeys = ['timing', 'from', 'fromTime', 'until', 'givenElsewhere', 'lastTaken'];
// A course whose last day has passed: still Taking until someone stops it, but shown as ended everywhere.
export const homeCourseEnded = (item, now = getDemoNow()) => item?.status === 'Taking' && Boolean(item.until) && item.until < tallinnDate(now);
export const homeStartText = (item, date) => date + (item.fromTime ? ' ' + item.fromTime : '');
export const homePending = (item, now = getDemoNow()) => Boolean(item.from && item.status !== 'Stopped' &&
  (item.fromTime ? Date.parse(tallinnTimeToISO(item.from + 'T' + item.fromTime)) > Date.parse(now) : item.from > tallinnDate(now)));
export function homeDetails(input) {
  const timing = cleanText(input.timing), until = input.until ?? '', from = input.from ?? '';
  const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
  if (timing && !validText(timing)) throw new Error('Enter when the medicine is taken in up to 200 characters.');
  if (until !== '' && !day(until)) throw new Error('Choose a valid last day.');
  if (until && until < tallinnDate(getDemoNow())) throw new Error('The last day cannot be in the past.');
  // SIM12 0O25/0P6: a course on set days (e.g. days 1–3 after chemotherapy) has a first day as well as a last day.
  if (from !== '' && !day(from)) throw new Error('Choose a valid first day.');
  const fromTime = input.fromTime === undefined ? '' : input.fromTime;
  if (fromTime !== '') {
    if (!from || typeof fromTime !== 'string' || !/^\d{2}:\d{2}$/.test(fromTime)) throw new Error('Choose a first day and a valid time.');
    tallinnTimeToISO(from + 'T' + fromTime);
  }
  if (from && until && from > until) throw new Error('The first day must not be after the last day.');
  if (![undefined, null, true, false].includes(input.givenElsewhere)) throw new Error('Choose whether a care provider gives the medicine.');
  // SIM17: when the patient last took it (an anticoagulant before a procedure), as an instant not after now.
  const lastTaken = input.lastTaken ?? '';
  if (lastTaken !== '' && (typeof lastTaken !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/.test(lastTaken) || !Number.isFinite(Date.parse(lastTaken)) || Date.parse(lastTaken) > Date.parse(getDemoNow()) + 60000)) throw new Error('Enter when the last dose was taken, not in the future.');
  return { ...(timing ? { timing } : {}), ...(from ? { from } : {}), ...(fromTime ? { fromTime } : {}), ...(until ? { until } : {}), ...(input.givenElsewhere ? { givenElsewhere: true } : {}), ...(lastTaken ? { lastTaken } : {}) };
}
// A planned dose step (sertraline 25 mg until 21.03, then 50 mg) is two home rows whose periods do not overlap.
export const homeSequential = (a, b) => Boolean((a.until && b.from && a.until < b.from) || (b.until && a.from && b.until < a.from));
// Validates a new prescription, or a change when `replacing` is the current prescription. Errors with a `code` are safety stops.
// With `home`, validates an entry of the home medication list instead: no administration times, start or infusion.
// With `verbal`, a nurse records a doctor's verbal or telephone order, which may have started up to 24 hours ago.
// rounds: the department's medication round times (medication-chart.js roundTimes), the default when no times are given.
export function draftPrescription(input, record, { replacing, home = false, verbal = false, rounds = null } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Choose a medicine from the formulary.');
  const startCondition = cleanText(input.startCondition);
  if (input.startCondition !== undefined && (home || input.nonFormulary === true || input.frequency !== 'Once' || !startCondition || startCondition.length > 500 || /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/.test(startCondition))) throw new Error('Enter a condition of 1 to 500 characters for a one-time dose only.');
  if (input.nonFormulary === true) {
    const name = cleanText(input.name), dose = cleanText(input.dose), frequency = cleanText(input.frequency), route = cleanText(input.route);
    if (![name, dose, frequency, route].every(validText)) throw new Error('Enter the medicine name, dose, route and frequency.');
    if (!doseTimes[frequency] && !/as needed/i.test(frequency)) throw new Error('Choose a supported administration frequency for the non-formulary medicine.');
    if (record.medications.some(item => item.id !== replacing?.id && isCurrentMedication(item) && item.name.toLowerCase() === name.toLowerCase())) throw safetyError('duplicate', 'This medicine is already prescribed.');
    const allergy = [...record.patient.allergies, ...(record.patient.allergyDetails || []).filter(item => item.certainty !== 'Refuted').map(item => item.allergen)].find(item => name.toLowerCase().includes(item.split('·')[0].trim().toLowerCase()));
    if (allergy && !cleanText(input.allergyOverride)) throw safetyError('allergy', 'The non-formulary medicine conflicts with a recorded allergy. Give an override reason.');
    return { drugId: null, name, dose, route, frequency, nonFormulary: true, ownSupply: true, patientId: record.patient.id, indication: cleanText(input.indication), times: administrationTimes(input.times, doseTimes[frequency], frequency), startAt: null, ...(allergy ? { allergyOverride: { allergy, reason: cleanText(input.allergyOverride) } } : {}) };
  }
  const drug = formulary.find(item => item.id === input.drugId);
  if (!drug) throw new Error('Choose a medicine from the formulary.');
  if (drug.id === 'codeine' && !(ageMonths(record.patient) >= 216)) throw new Error('The demo codeine tablet is for adults only.');
  // A home entry typed before its medicine was in the formulary may take the formulary medicine of the same name.
  if (replacing && (replacing.drugId || !home ? replacing.drugId !== drug.id : replacing.name.toLowerCase() !== drug.name.toLowerCase())) throw new Error('A change keeps the same medicine. Prescribe a different medicine separately.');
  // Safety conflicts first, so the form can flag them as soon as a medicine is selected.
  const current = home ? (record.homeMedications || []).filter(item => item.status === 'Taking') : record.medications.filter(isCurrentMedication);
  // Different doses on different weekdays (warfarin 3 mg Monday to Friday, 1.5 mg at the weekend) are prescriptions on separate weekdays.
  const otherDays = item => !home && Array.isArray(input.weekdays) && Array.isArray(item.weekdays) && !item.weekdays.some(day => input.weekdays.includes(day));
  // A one-time dose beside a regular prescription is a loading dose or a bolus before an infusion (pantoprazole 80 mg, then 8 mg/h).
  // Single bags run one after another or side by side (bags of an acetylcysteine regimen, saline with potassium beside another bag).
  const oneOff = item => !home && [item.frequency, input.frequency].some(frequency => frequency === 'Once' || frequency === 'Single administration');
  // A symptom-triggered as-needed line beside a regular course (diazepam in alcohol withdrawal) needs its own 24-hour maximum.
  const cappedPrn = item => {
    if (home) return false;
    if (/as needed/i.test(input.frequency)) return !/as needed/i.test(item.frequency) && ![undefined, null, ''].includes(input.maximumDailyMg);
    // Changing the regular course keeps its existing capped rescue order. Starting a second course is still a duplicate.
    return replacing && doseTimes[replacing.frequency]?.length && doseTimes[input.frequency]?.length && prnIntervalHours(item) && item.maximumDailyMg > 0;
  };
  if (current.some(item => item.id !== replacing?.id && item.name === drug.name && (!drug.routeSpecific || item.route === input.route) && !otherDays(item) && !oneOff(item) && !cappedPrn(item) && !(home && homeSequential(item, input)))) throw safetyError('duplicate', home ? `${drug.name} is already on the home medication list. To change the dose from a date, give the current row a last day and the new row a first day.` : drug.routeSpecific ? `${drug.name} is already prescribed by the ${input.route} route. Choose another route, or change or stop the current prescription. For a single dose, choose the frequency “Once”.` : `${drug.name} is already prescribed. Change or stop the current prescription instead. For a single dose, choose the frequency “Once”.`);
  const allergy = findAllergy(drug.id, record.patient);
  const override = cleanText(input.allergyOverride);
  if (allergy && !override) throw safetyError('allergy', `${drug.name} conflicts with the recorded allergy “${allergy}”. Prescribing requires an override reason.`);
  if (allergy && !validText(override)) throw new Error('Enter an override reason of 1 to 200 characters.');
  const product = drug.products.find(item => item.route === input.route);
  if (!product) throw new Error(`Choose a route available for ${drug.name}.`);
  // SIM14: a dose in mg/kg uses the current recorded weight; the order keeps the mg/kg dose and the dosing weight.
  let dosePerKg = null, dosingWeightKg = null;
  if (![undefined, null, ''].includes(input.dosePerKg)) {
    dosePerKg = input.dosePerKg;
    const unit = perKgUnit(product);
    if (home || typeof dosePerKg !== 'number' || !Number.isFinite(dosePerKg) || dosePerKg <= 0 || !(unit === 'IU' || unit === 'mcg' || acceptsMassDose(product))) throw new Error(`Enter a dose in ${unit}/kg for ${drug.name}.`);
    dosingWeightKg = perKgWeight(product, record.patient.weightKg);
    if (!dosingWeightKg) throw safetyError('weight', `Record a weight before prescribing ${drug.name}: its dose depends on body weight.`);
    if (product.perKg && (dosePerKg < product.perKg.min || dosePerKg > product.perKg.max)) throw safetyError('dose', `${dosePerKg} ${unit}/kg is outside the ${product.perKg.min}–${product.perKg.max} ${unit}/kg range for one dose of ${drug.name}.`);
    input = { ...input, dose: perKgDose(dosePerKg, dosingWeightKg, unit) };
  }
  const dose = prescriptionDose(product, input.dose);
  if (!dose) throw new Error(`Choose a listed dose for ${drug.name} ${product.route}.`);
  input = { ...input, dose };
  if (!product.frequencies.includes(input.frequency)) throw new Error(`Choose a listed frequency for ${drug.name} ${product.route}.`);
  // An as-needed order may cap its doses in 24 hours (e.g. paracetamol 1 g, at most 3 doses); the daily amount follows from it.
  const prn = /as needed/i.test(input.frequency), maximumDoses = prn && ![undefined, null, ''].includes(input.maximumDoses) ? input.maximumDoses : null;
  // The prescriber's minimum interval, not the preset frequency, sets how many as-needed doses fit in 24 h.
  const interval = input.minimumIntervalHours, perDay = prn && typeof interval === 'number' && interval >= 0.5 && interval <= 24 ? Math.floor(24 / interval) : dosesPerDay[input.frequency];
  if (maximumDoses !== null && !(Number.isInteger(maximumDoses) && maximumDoses >= 1 && maximumDoses <= perDay)) throw new Error(`Enter a maximum of 1 to ${perDay} doses in 24 hours.`);
  // A one-time dose may be repeated if needed, e.g. morphine 2 mg IV, repeat once after 10 minutes if pain is above 6/10.
  let repeat = null;
  if (input.repeat !== undefined && input.repeat !== null) {
    const value = input.repeat;
    if (home || input.frequency !== 'Once' || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['count', 'afterMinutes', 'criterion'].includes(key))) throw new Error('A repeat rule applies to a one-time dose only.');
    const criterion = cleanText(value.criterion);
    if (!Number.isInteger(value.count) || value.count < 1 || value.count > 9 || !Number.isInteger(value.afterMinutes) || value.afterMinutes < 5 || value.afterMinutes > 240 || !validText(criterion)) throw new Error('Enter 1 to 9 repeats, 5 to 240 minutes after the previous dose, and when to repeat.');
    repeat = { count: value.count, afterMinutes: value.afterMinutes, criterion };
  }
  const firstDose = input.firstDose == null ? null : prescriptionDose(product, input.firstDose);
  if (input.firstDose != null && (home || !doseTimes[input.frequency]?.length || !firstDose || !amountMg(firstDose) || !amountMg(dose))) throw new Error('Enter a valid first dose for a scheduled medicine in mg or g.');
  const nursingInstructions = cleanText(input.nursingInstructions);
  // SIM16 2c: instructions (e.g. a swallowing rule) may run to 500 characters over several lines; 200 cut them off mid-sentence.
  if (input.nursingInstructions != null && (home || !nursingInstructions || nursingInstructions.length > 500 || /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/.test(nursingInstructions))) throw new Error('Enter nursing instructions of 1 to 500 characters.');
  const perDose = amountMg(dose), scheduledMg = maximumScheduledMg(dose, (maximumDoses ?? perDay) + (repeat?.count || 0), firstDose);
  const dailyMg = prn && scheduledMg !== null && typeof input.maximumDailyMg === 'number' && input.maximumDailyMg > 0 ? Math.min(scheduledMg, input.maximumDailyMg) : scheduledMg;
  let maxDailyMg = product.maxDailyMg ?? null;
  if (product.maxDailyMgPerKg) {
    if (!record.patient.weightKg) throw safetyError('weight', `Record a weight before prescribing ${drug.name}: its daily limit depends on body weight.`);
    if (!product.perKgBelowKg || record.patient.weightKg < product.perKgBelowKg) maxDailyMg = Math.min(maxDailyMg ?? Infinity, product.maxDailyMgPerKg * record.patient.weightKg);
  }
  // An explicit as-needed maximum is checked against the limit below, with its own message.
  if (maxDailyMg !== null && dailyMg > maxDailyMg && dailyMg !== input.maximumDailyMg) throw safetyError('dose', `${input.dose} ${input.frequency.toLowerCase()} allows up to ${formatMg(dailyMg)} a day, above the ${formatMg(maxDailyMg)} limit${maxDailyMg < (product.maxDailyMg ?? Infinity) ? ` for ${record.patient.weightKg} kg` : ''}.`);
  const pumped = Boolean(product.infusion) && infusionFrequencies.includes(input.frequency);
  if (home && pumped) throw new Error('Infusions are prescribed for a hospital stay only.');
  const infusion = pumped ? draftInfusion(input, product, record, drug) : null;
  if (!infusion && input.infusion !== undefined && input.infusion !== null) throw new Error('Infusion details apply only to infusions.');
  let times = home ? null : administrationTimes(input.times, defaultDoseTimes(drug.id, product.route, input.frequency, rounds), input.frequency, drug.id);
  // The indication is optional; when given it is 1 to 200 characters.
  const indication = cleanText(input.indication);
  if (indication && !validText(indication)) throw new Error('Enter an indication of up to 200 characters.');
  if (home && !homeSources.includes(input.source)) throw new Error('Choose where the medicine information comes from.');
  let startAt = null;
  if (!home && input.startAt !== undefined && input.startAt !== null && input.startAt !== '') {
    const time = typeof input.startAt === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(input.startAt) ? Date.parse(input.startAt) : NaN;
    const now = Date.parse(getDemoNow()), minute = Math.floor(now / 60000) * 60000;
    if (!Number.isFinite(time)) throw new Error('Choose a valid start time.');
    // The form and the administration record both use minute precision.
    // SIM14 2O16: a one-time dose or an infusion already given (in theatre, in an emergency) is ordered at the time it was given,
    // up to 24 hours back within the current stay, so the nurse records it with its real time.
    const given = !replacing && (input.frequency === 'Once' || infusionFrequencies.includes(input.frequency)) && time >= now - 24 * 3600000 && !(record.patient.location?.setting === 'Inpatient' && Date.parse(record.patient.admission) > time);
    if (time < minute && !given && !(verbal && time >= now - 24 * 3600000)) throw new Error(verbal ? 'A verbal order is recorded within 24 hours.' : input.frequency === 'Once' || infusionFrequencies.includes(input.frequency) ? 'A dose or infusion already given is ordered at its time, up to 24 hours back within this stay.' : 'A prescription cannot start in the past.');
    if (time > now + 30 * 86400000) throw new Error('Choose a start time within the next 30 days.');
    if (time < minute || time > now) startAt = new Date(time).toISOString();
  }
  // SIM14 4N1: a changed 36- or 48-hour interval counts from the last dose given, so the next dose is not due at the change.
  const lastGiven = replacing && !startAt && longIntervalHours[input.frequency] && (record.doseRecords || []).filter(dose => dose.medicationId === replacing.id && dose.action === 'given').map(dose => Date.parse(dose.time)).toSorted((a, b) => a - b).at(-1);
  const anchored = lastGiven && lastGiven + longIntervalHours[input.frequency] * 3600000 > Date.parse(getDemoNow());
  if (anchored) startAt = new Date(lastGiven + longIntervalHours[input.frequency] * 3600000).toISOString();
  // Every-N-hours doses may follow the first dose instead of the standard times: cefazolin at induction 14:22, then 22:22 and 06:22.
  // The given times are then ignored.
  if (input.timesFromStart !== undefined && typeof input.timesFromStart !== 'boolean') throw new Error('Choose whether the times follow the first dose.');
  const timesFromStart = input.timesFromStart === true;
  if (timesFromStart) {
    const hours = intervalHours(input.frequency);
    if (home || !hours || longIntervalHours[input.frequency]) throw new Error('Times from the first dose apply to doses every 2 to 24 hours.');
    const [hour, minute] = tallinnMinute(startAt || getDemoNow()).slice(11).split(':').map(Number);
    times = Array.from({ length: 24 / hours }, (_, index) => { const at = (hour * 60 + minute + index * hours * 60) % 1440; return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`; }).toSorted();
  }
  // Weekdays (0 Sunday to 6 Saturday) limit a regular frequency to days of the week, e.g. after haemodialysis on Monday, Wednesday and Friday.
  let weekdays = null;
  if (![undefined, null].includes(input.weekdays)) {
    if (input.frequency === 'Every other day') throw new Error('Choose the weekdays of a regular scheduled dose.');
    const days = input.weekdays;
    if (!Array.isArray(days) || !days.length || days.some(day => !Number.isInteger(day) || day < 0 || day > 6) || new Set(days).size !== days.length || !doseTimes[input.frequency]?.length || (input.frequency === 'Once weekly' && days.length !== 1)) throw new Error(input.frequency === 'Once weekly' ? 'Choose one weekday for a weekly dose.' : 'Choose the weekdays of a regular scheduled dose.');
    weekdays = days.length === 7 ? null : days.toSorted();
  }
  // First dose at the start time (e.g. an antibiotic now), then the regular times; see plannedDoses.
  if (input.firstDoseNow !== undefined && typeof input.firstDoseNow !== 'boolean') throw new Error('Choose whether the first dose is given at the start.');
  const firstDoseNow = input.firstDoseNow === true;
  if (firstDoseNow && (home || !times?.length || timesFromStart)) throw new Error('A first dose at the start applies to regular scheduled doses.');
  if (firstDoseNow && replacing && !missedDose(record, replacing)) throw new Error('A change gives a first dose now only when today’s last dose of the current prescription was not given.');
  // A hold parameter: the nurse withholds the dose when the latest value is below the limit (bisoprolol if the pulse is under 50/min).
  let holdParameter = null;
  if (![undefined, null].includes(input.holdParameter)) {
    const value = input.holdParameter, range = holdMeasures[value?.measure];
    if (home || !range || typeof value.below !== 'number' || !(value.below >= range[0] && value.below <= range[1]) || Object.keys(value).some(key => !['measure', 'below'].includes(key))) throw new Error('Choose a hold measure and a limit within its range.');
    holdParameter = { measure: value.measure, below: value.below };
  }
  // An insulin dose by correction scale: rising glucose limits (mmol/L) with the units to give from each.
  let correctionScale = null;
  if (!home && (input.dose === correctionDoseText || ![undefined, null].includes(input.correctionScale))) {
    const rows = input.correctionScale;
    if (!product.correctionScale || input.dose !== correctionDoseText || !Array.isArray(rows) || !rows.length || rows.length > 8 || rows.some((row, index) => !row || typeof row !== 'object' || Object.keys(row).length !== 2 || typeof row.from !== 'number' || !(row.from >= 4 && row.from <= 30) || !Number.isInteger(row.units) || row.units < 1 || row.units > 20 || (index > 0 && (row.from <= rows[index - 1].from || row.units < rows[index - 1].units)))) throw new Error('Enter the correction scale as rising glucose limits (4 to 30 mmol/L) with whole insulin units (1 to 20).');
    correctionScale = rows.map(({ from, units }) => ({ from, units }));
  }
  // Oxygen: a flow range with a target oxygen saturation.
  let spo2Target = null;
  if (product.spo2Targets && !home) {
    if (!product.spo2Targets.includes(input.spo2Target)) throw new Error('Choose the oxygen saturation target.');
    spo2Target = input.spo2Target;
  } else if (![undefined, null, ''].includes(input.spo2Target)) throw new Error('An oxygen saturation target applies to oxygen only.');
  // Prescriptions are open-ended unless an end is set; doses stop at the end and the prescription then completes.
  let endAt = null;
  if (!home && input.endAt !== undefined && input.endAt !== null && input.endAt !== '') {
    const time = parseInstant(input.endAt), from = startAt ? Date.parse(startAt) : Date.parse(getDemoNow());
    if (!Number.isFinite(time)) throw new Error('Choose a valid end time.');
    if (time <= from) throw new Error('The prescription must end after it starts.');
    if (time > from + 366 * 86400000) throw new Error('Choose an end within a year of the start.');
    endAt = new Date(time).toISOString();
  }
  if (input.ownSupply !== undefined && typeof input.ownSupply !== 'boolean') throw new Error('Choose whether the patient keeps their own supply.');
  const ownSupply = !home && !product.route.startsWith('IV') && input.ownSupply === true;
  const minimumIntervalHours = input.minimumIntervalHours ?? (prn ? 24 / dosesPerDay[input.frequency] : null);
  // A dose-count limit must never overwrite a stricter amount entered by the prescriber.
  const maximumDailyMg = input.maximumDailyMg ?? (prn && perDose ? Math.min(maxDailyMg || Infinity, perDose * (maximumDoses ?? perDay)) : null);
  // SIM17 2h: say which field failed; minute-by-minute titration is a one-time dose with repeats.
  if (prn && (typeof minimumIntervalHours !== 'number' || !Number.isFinite(minimumIntervalHours) || !(minimumIntervalHours >= 0.5 && minimumIntervalHours <= 24))) throw new Error('Enter an as-needed minimum interval of 0.5 to 24 hours. For doses minutes apart, prescribe once with repeats.');
  if (prn && maximumDailyMg !== null && (typeof maximumDailyMg !== 'number' || !Number.isFinite(maximumDailyMg) || !(maximumDailyMg > 0) || maximumDailyMg > (maxDailyMg || Infinity))) throw new Error('Enter an as-needed daily maximum above 0 and within the daily limit of this medicine.');
  // An intermittent IV dose may run as a short infusion, e.g. magnesium sulfate 2 g over 20 minutes.
  const infuseOverMinutes = input.infuseOverMinutes ?? null;
  if (infuseOverMinutes !== null && (home || pumped || input.route !== 'IV' || !Number.isInteger(infuseOverMinutes) || infuseOverMinutes < 1 || infuseOverMinutes > 1440)) throw new Error('Enter an infusion time of 1 to 1440 minutes for an IV dose.');
  // Its diluent and volume may be structured too (acetylcysteine in 1000 mL glucose 5%), both or neither.
  const diluent = input.diluent ?? null, diluentMl = input.diluentMl ?? null;
  if ((diluent !== null || diluentMl !== null) && (infuseOverMinutes === null || !diluents.includes(diluent) || !Number.isInteger(diluentMl) || diluentMl < 1 || diluentMl > 5000)) throw new Error('Choose a diluent and enter its volume of 1 to 5000 mL for an IV dose given over a set time.');
  // A number of doses sets the end just after the last one, e.g. two doses of an 8-hourly antibiotic.
  if (!home && ![undefined, null, ''].includes(input.doseCount)) {
    if (!Number.isInteger(input.doseCount) || input.doseCount < 1 || input.doseCount > 100 || !times?.length) throw new Error('Enter a number of doses from 1 to 100 for a scheduled frequency.');
    // The saved order starts on the minute, including a slot due in the current minute.
    const from = startAt || new Date(Math.floor(Date.parse(getDemoNow()) / 60000) * 60000).toISOString();
    const doses = plannedDoses({ id: 'draft', frequency: input.frequency, times, start: from, status: 'Active', weekdays, firstDoseNow }, tallinnDate(from), 7 * Math.ceil(input.doseCount / times.length) + 7);
    endAt = new Date(Date.parse(doses[input.doseCount - 1].plannedAt) + 60000).toISOString();
  }
  if (drug.id === 'metoclopramide' && firstDoseNow) {
    const start = startAt || getDemoNow();
    const doses = plannedDoses({ frequency: input.frequency, times, start, end: endAt, weekdays, firstDoseNow }, tallinnDate(start), 2);
    const elapsed = doses.map(dose => (Date.parse(dose.plannedAt) - Date.parse(doses[0].plannedAt)) / 3600000);
    if (elapsed[1] < 6 || elapsed[3] < 24)
      throw safetyError('dose', 'The extra first dose conflicts with the metoclopramide schedule. Review the start and administration times.');
  }
  const supportOverride = cleanText(input.supportOverride), approvalReason = cleanText(input.approvalReason);
  if (supportOverride && !validText(supportOverride)) throw new Error('Enter an override reason of 1 to 200 characters.');
  const draft = { ...(drug.id === 'enoxaparin' ? { dosingIntent: input.dosingIntent === 'treatment' ? 'treatment' : 'prophylaxis' } : {}), ...(prn ? { minimumIntervalHours, maximumDailyMg, ...(maximumDoses ? { maximumDoses } : {}), effectAfterMinutes: 60 } : {}), ...(infuseOverMinutes ? { infuseOverMinutes } : {}), ...(supportOverride ? { supportOverride } : {}), ...(approvalReason ? { approvalReason } : {}), drugId: drug.id, name: drug.name, form: product.childForm && record.patient.age < 12 ? product.childForm : product.form, dose: input.dose, ...(dosePerKg ? { dosePerKg, dosingWeightKg } : {}), route: input.route, frequency: input.frequency, times, ...(timesFromStart ? { timesFromStart } : {}), ...(weekdays ? { weekdays } : {}), ...(firstDoseNow ? { firstDoseNow } : {}), ...(holdParameter ? { holdParameter } : {}), ...(correctionScale ? { correctionScale } : {}), ...(spo2Target ? { spo2Target } : {}), ...(repeat ? { repeat } : {}), indication, patientId: record.patient.id, startAt, dailyMg, maxDailyMg, ...(endAt ? { endAt } : {}), ...(ownSupply ? { ownSupply } : {}), ...(infusion ? { infusion } : {}), ...(home ? { source: input.source, ...homeDetails(input) } : {}), ...(allergy ? { allergyOverride: { allergy, reason: override } } : {}) };
  if (firstDose && firstDose !== dose) draft.firstDose = firstDose;
  if (diluent) Object.assign(draft, { diluent, diluentMl });
  if (startCondition) draft.startCondition = startCondition;
  if (nursingInstructions) draft.nursingInstructions = nursingInstructions;
  if (infusion?.whenNeeded && !nursingInstructions) throw new Error('Write when to start the infusion in the instructions for the nurse.');
  const same = ['route', 'dose', 'dosePerKg', 'firstDose', 'nursingInstructions', 'startCondition', 'frequency', 'indication', 'source', 'infuseOverMinutes', 'diluent', 'diluentMl', 'minimumIntervalHours', 'maximumDailyMg', 'maximumDoses', 'timesFromStart', 'spo2Target', ...(home ? homeDetailKeys : []), 'drugId'].every(key => draft[key] === replacing?.[key]) && JSON.stringify(repeat) === JSON.stringify(replacing?.repeat ?? null)
    && ['weekdays', 'holdParameter', 'correctionScale'].every(key => JSON.stringify(draft[key] ?? null) === JSON.stringify(replacing?.[key] ?? null)) && String(times) === String(home ? null : replacing && scheduledTimes(replacing)) && JSON.stringify(infusion) === JSON.stringify(replacing?.infusion ?? null)
    && (home || ((endAt ?? null) === (replacing?.end ? new Date(replacing.end).toISOString() : null) && ownSupply === Boolean(replacing?.ownSupply)));
  if (replacing && (!startAt || anchored) && same) throw new Error(home ? 'Change at least one detail of the medicine.' : 'Change at least one detail of the prescription.');
  return draft;
}

export const isInfusion = medication => infusionFrequencies.includes(medication?.frequency) && Boolean(medication.infusion);
// One bag given once: it ends when the bag is empty and is never replaced.
export const isSingleBag = medication => isInfusion(medication) && medication.frequency === 'Single administration';
// SIM17 INF-START: an active infusion past its start that was never started; a paused or as-needed one is not due.
export const infusionOverdue = (record, medication, now = Date.parse(getDemoNow())) => isInfusion(medication) && ['Active', 'Scheduled'].includes(medication.status) && !medication.infusion.whenNeeded
  && Date.parse(medication.start) < now && !infusionState(record, medication).last;
// Bag or syringe volume in mL: "1,000 mL" and "4 mg in 50 mL" both name it last.
const volumeMl = dose => { const match = String(dose).match(/([\d,.]+) mL$/); return match ? Number(match[1].replace(/,/g, '')) : null; };
const round1 = value => Math.round(value * 10) / 10;
// Pump rate in mL/h: fluids are prescribed in mL/h; a titrated drug converts its dose with the syringe concentration.
// A weight-based infusion keeps the weight it was prescribed with, so a later weight edit never changes its pump rate or past volumes.
// Prescriptions saved before weights became editable were dosed with the source record's weight.
export const dosingWeight = (infusion, patientId) => infusion.weightKg ?? patientRecords.find(item => item.patient.id === patientId)?.patient.weightKg;
export const infusionMlPerHour = (infusion, rate, weightKg) => infusion.unit === 'mL/h' ? rate : infusion.unitsPerMl ? round1(rate / infusion.unitsPerMl) : round1(rate * weightKg * 60 / infusion.mcgPerMl);
function draftInfusion(input, product, record, drug) {
  const spec = product.infusion, value = input.infusion;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Enter the infusion rate.');
  const inRange = (number, message) => {
    if (typeof number !== 'number' || !Number.isFinite(number) || number < spec.min || number > spec.max) throw new Error(message);
    return number;
  };
  if (spec.unit === 'mL/h') {
    if (Object.keys(value).some(key => !['rate', 'additives', 'mlPerKgDay'].includes(key))) throw new Error('A fluid infusion has a rate and optional additives only.');
    const max = input.frequency === 'Single administration' ? spec.singleMax : spec.max;
    // SIM14: a neonatal fluid in mL/kg/day sets the rate from the current weight: 60 mL/kg/day at 2.05 kg is 5.1 mL/h.
    let perKg = null;
    if (![undefined, null].includes(value.mlPerKgDay)) {
      const [low, high] = spec.perKgDay || [];
      if (!spec.perKgDay || typeof value.mlPerKgDay !== 'number' || !(value.mlPerKgDay >= low && value.mlPerKgDay <= high)) throw new Error(spec.perKgDay ? `Enter ${low} to ${high} mL/kg/day.` : `${drug.name} is not prescribed in mL/kg/day.`);
      if (!record.patient.weightKg) throw safetyError('weight', `Record a weight before prescribing ${drug.name}: its dose depends on body weight.`);
      perKg = { mlPerKgDay: value.mlPerKgDay, weightKg: record.patient.weightKg };
    }
    const rate = perKg ? round1(perKg.mlPerKgDay * perKg.weightKg / 24) : value.rate, bag = volumeMl(input.dose);
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < spec.min || rate > max) throw new Error(`Enter a rate from ${spec.min} to ${max} mL/h.`);
    const chosen = value.additives ?? [];
    const unknown = () => new Error('Choose each additive and its amount from the list.');
    if (!Array.isArray(chosen)) throw unknown();
    // A listed additive appears once; free-text entries may repeat.
    const listed = chosen.map(entry => entry?.id).filter(id => id !== otherAdditive);
    if (new Set(listed).size !== listed.length) throw new Error('Each listed additive can be added once.');
    const added = chosen.map(entry => {
      if (entry?.id === otherAdditive) {
        const name = cleanText(entry.name);
        if (Object.keys(entry).length !== 2 || !validText(name)) throw new Error('Enter each other medicine with its amount, in up to 200 characters.');
        return { id: otherAdditive, name, amount: null, mmol: null };
      }
      const additive = additives.find(item => item.id === entry?.id);
      if (!additive || !additive.amounts.includes(entry.amount) || Object.keys(entry).length !== 2) throw unknown();
      const mmol = additive.mmolPerMl ? round1(volumeMl(entry.amount) * additive.mmolPerMl) : null;
      const perLitre = round1(mmol * 1000 / bag), perHour = round1(mmol * rate / bag);
      if (additive.maxMmolPerL && perLitre > additive.maxMmolPerL) throw safetyError('dose', `${additive.name}: ${entry.amount} in ${input.dose} gives ${perLitre} mmol/L, above the ${additive.maxMmolPerL} mmol/L limit.`);
      if (additive.maxMmolPerHour && perHour > additive.maxMmolPerHour) throw safetyError('dose', `At ${rate} mL/h, ${additive.name} runs at ${perHour} mmol/h, above the ${additive.maxMmolPerHour} mmol/h limit.`);
      return { id: additive.id, name: additive.name, amount: entry.amount, mmol };
    });
    return { unit: 'mL/h', rate, additives: added, ...perKg };
  }
  if (Object.keys(value).some(key => !['rate', 'min', 'max', 'target', 'whenNeeded'].includes(key))) throw new Error('A titrated infusion has a starting dose, a dose range and a target.');
  // SIM13 0D9: a conditional infusion (IV nitroglycerin if chest pain recurs) waits for the nurse to start it; see draftPrescription.
  if (![undefined, false, true].includes(value.whenNeeded) || (value.whenNeeded && input.frequency !== 'Continuous')) throw new Error('Only a continuous infusion can be started when needed.');
  if (spec.unit === 'mcg/kg/min' && !record.patient.weightKg) throw safetyError('weight', `Record a weight before prescribing ${drug.name}: its dose depends on body weight.`);
  const message = `Enter doses from ${spec.min} to ${spec.max} ${spec.unit}.`;
  const rate = inRange(value.rate, message), min = inRange(value.min, message), max = inRange(value.max, message);
  if (min > max || rate < min || rate > max) throw new Error('The starting dose must lie within the titration range.');
  // SIM14 1O1: a fixed rate (magnesium sulfate 1 g/h) has no range and no titration target.
  const fixed = min === max, target = cleanText(value.target);
  if (fixed && spec.protocol) throw new Error('A protocol infusion is titrated within a range.');
  if ((!fixed || target) && !validText(target)) throw new Error('Enter a titration target of 1 to 200 characters.');
  return { unit: spec.unit, rate, min, max, target, ...(value.whenNeeded ? { whenNeeded: true } : {}), ...(spec.unitsPerMl ? { unitsPerMl: spec.unitsPerMl } : { mcgPerMl: spec.mcgPerMl, weightKg: record.patient.weightKg }), ...(spec.protocol ? { protocol: spec.protocol } : {}) };
}

// Nursing entries of a continuous infusion: start, rate change (titrated only), new bag or syringe, and stop.
export const titrationProtocols = {
  insulin: { label: 'Glucose (mmol/L)', reference: 'https://www.dbth.nhs.uk/document/patt76/', nextHours: 1, bands: [[4, 0], [8, 1], [12, 2], [16, 4], [20, 5], [24, 6], [Infinity, 8]] },
  heparin: { label: 'APTT ratio', reference: 'https://aaamedicines.org.uk/guidelines/cardiovascular-system/iv-unfractionated-heparin-ufh/', nextHours: 4, delta: true, bands: [[1.19, 400], [1.79, 200], [2.8, 0], [Infinity, null]] },
};
export function titrationRate(medication, measured, currentRate) {
  const protocol = titrationProtocols[medication.infusion?.protocol];
  if (!protocol || !Number.isFinite(measured) || measured < 0) throw new Error('Enter the measured value for the titration protocol.');
  const value = protocol.bands.find(([upper]) => measured <= upper)[1];
  if (value === null || (!protocol.delta && value === 0)) throw new Error('Stop the infusion and review the patient before restarting this protocol.');
  return protocol.delta ? currentRate + value : value;
}
// SIM12 3N4: 'checked' records the hourly check of a running infusion (rate, volume infused, site) without changing it.
export const infusionActions = ['started', 'rate', 'bag', 'checked', 'stopped'];
const byTime = (a, b) => Date.parse(a.time) - Date.parse(b.time) || String(a.id).localeCompare(String(b.id));
// Running state from the entries, with the volume given between `from` and `to`. A bag stops giving fluid once empty.
export function infusionState(record, medication, from = getDemoNow(), to = getDemoNow()) {
  // A retrospectively documented run is one reversible entry. Expand both ends together for the pump log and balance.
  const events = (record.infusionEvents || []).filter(item => item.medicationId === medication.id && item.status !== 'Entered in error')
    .flatMap(item => item.runUntil ? [item, { ...item, action: 'stopped', time: item.runUntil, rate: null }] : [item]).toSorted(byTime);
  const applicable = medication.stopReason === 'Patient died' && medication.stoppedAt ? events.filter(event => Date.parse(event.time) <= Date.parse(medication.stoppedAt)) : events;
  const capacity = volumeMl(medication.dose) || Infinity, start = Date.parse(from), end = Date.parse(to);
  let running = false, rate = null, used = 0, volume = 0, emptyAt = null;
  applicable.forEach((event, index) => {
    if (event.action === 'started' || event.action === 'bag') used = 0;
    if (event.action === 'started') running = true;
    if (event.action === 'stopped') running = false;
    if (event.rate !== null && event.rate !== undefined) rate = event.rate;
    if (!running) { emptyAt = null; return; }
    const mlPerHour = infusionMlPerHour(medication.infusion, rate, dosingWeight(medication.infusion, record.patient.id));
    const begin = Date.parse(event.time), next = index + 1 < applicable.length ? Date.parse(applicable[index + 1].time) : Math.max(end, begin);
    emptyAt = begin + (capacity - used) / mlPerHour * 3600000;
    const until = Math.min(next, emptyAt);
    volume += Math.max(0, Math.min(until, end) - Math.max(begin, start)) * mlPerHour / 3600000;
    used += Math.max(0, until - begin) * mlPerHour / 3600000;
  });
  // A single bag stops by itself once it has run empty.
  const finishedAt = isSingleBag(medication) && running && Number.isFinite(emptyAt) && emptyAt <= end ? new Date(emptyAt).toISOString() : null;
  if (finishedAt) running = false;
  return { events, last: events.at(-1) || null, running, finishedAt, rate: running ? rate : null, mlPerHour: running ? infusionMlPerHour(medication.infusion, rate, dosingWeight(medication.infusion, record.patient.id)) : null, emptyAt: (running || finishedAt) && Number.isFinite(emptyAt) ? new Date(emptyAt).toISOString() : null, volume: Math.round(volume) };
}
// A single bag is done once it has run empty or its stop is recorded; the prescription then completes.
export function singleBagDone(record, medication, now = getDemoNow()) {
  if (!isSingleBag(medication)) return false;
  const run = infusionState(record, medication, now, now);
  return Boolean(run.finishedAt) || (!run.running && Boolean(run.last));
}
// The rate to set on the pump when a running infusion was carried over to a changed prescription, else null:
// a fluid rate must match the prescription, a titrated dose must be within the new range.
export function pumpAdjustment(record, medication) {
  const run = infusionState(record, medication), { unit, rate, min, max } = medication.infusion || {};
  if (!run.running || !run.last?.continued) return null;
  return (unit === 'mL/h' ? run.rate !== rate : run.rate < min || run.rate > max) ? rate : null;
}
// Validates one nursing entry for a continuous infusion. Stopping stays possible after the prescription ends.
export function updateInfusion(record, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('The infusion entry could not be read.');
  const medication = record.medications.find(item => item.id === input.medicationId);
  if (!isInfusion(medication) || !medication.infusion) throw new Error('Choose a continuous infusion of this patient.');
  if (!infusionActions.includes(input.action)) throw new Error('Choose start, rate change, new bag, check or stop.');
  const state = infusionState(record, medication), titrated = medication.infusion.unit !== 'mL/h';
  const time = parseInstant(input.time), now = Date.parse(getDemoNow());
  if (!Number.isFinite(time)) throw new Error('Choose a valid time.');
  if (time > now) throw new Error('Infusion entries cannot be in the future.');
  // SIM14 4I1/3I2: an entry older than 12 hours (a run given in theatre, a pump stopped but never recorded) is a late entry: it keeps
  // its actual time and needs a reason, up to 7 days back.
  const pastRun = medication.status === 'Stopped' && input.action === 'started' && input.runUntil !== undefined;
  if (!pastRun && input.runUntil !== undefined) throw new Error('Record a past run only for a stopped infusion.');
  if (pastRun && !cleanText(input.reason)) throw new Error('Give the reason for recording the past infusion.');
  const lateEntry = pastRun || time < now - 12 * 3600000;
  if (lateEntry && !(cleanText(input.reason) && time >= now - 7 * 86400000)) throw new Error('Record infusion entries within 12 hours. An older entry is a late entry: write the reason in the note, up to 7 days back.');
  if (state.last && time < Date.parse(state.last.time)) throw new Error('The time is before the previous entry of this infusion.');
  const reason = cleanText(input.reason);
  if (reason && !validText(reason)) throw new Error('Enter a reason of 1 to 200 characters.');
  if (isSingleBag(medication) && (input.action === 'bag' || (input.action === 'started' && state.last))) throw new Error('A single bag is given once. Prescribe another bag instead.');
  // A single bag that ran empty can still get its actual stop time recorded.
  if (input.action === 'started' ? state.running : !state.running && !(input.action === 'stopped' && state.finishedAt)) throw new Error(state.running ? 'The infusion is already running.' : 'The infusion is not running.');
  if (input.action !== 'stopped') {
    if (pastRun) {
      const until = parseInstant(input.runUntil);
      const stop = Date.parse(medication.stoppedAt || medication.end);
      if (!(until > time && until <= Math.min(now, stop)) || (medication.holds || []).some(hold => Date.parse(hold.from) < until && (!hold.until || Date.parse(hold.until) > time))) throw new Error('Enter a past run within the prescription period, ending by the stop time and outside any pause.');
    } else if (medication.status !== 'Active') throw new Error('Only an active prescription can be started or changed. Stop the infusion instead.');
    checkAdministration(medication, input.time, pastRun);
    if (time < startMinute(medication)) throw new Error('The time is before the prescription starts.');
  }
  const rated = input.action === 'started' || input.action === 'rate';
  if (input.rate !== undefined && input.rate !== null && !(titrated && rated)) throw new Error('A rate is entered only when starting or titrating a titrated infusion.');
  let rate = null;
  if (rated && !titrated) {
    // After a prescription change the pump still runs at the old rate; the nurse records setting the new one.
    if (input.action === 'rate' && state.rate === medication.infusion.rate) throw new Error('A fluid rate changes with a changed prescription.');
    rate = medication.infusion.rate;
  } else if (rated) {
    const { min, max, unit } = medication.infusion;
    rate = input.rate;
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < min || rate > max) throw new Error(`Titrate within the prescribed ${min}–${max} ${unit}.`);
    if (medication.infusion.protocol && rate !== titrationRate(medication, input.measuredValue, state.rate ?? medication.infusion.rate)) throw new Error('The entered rate does not match the titration protocol.');
    if (input.action === 'rate' && rate === state.rate && !medication.infusion.protocol) throw new Error('Enter a different rate.');
  }
  return { patientId: record.patient.id, medicationId: medication.id, action: input.action, time: new Date(time).toISOString(), rate, ...(pastRun ? { runUntil: new Date(input.runUntil).toISOString() } : {}), ...(medication.infusion.protocol && rated ? { measuredValue: input.measuredValue, ...(!pastRun ? { nextCheckAt: new Date(time + titrationProtocols[medication.infusion.protocol].nextHours * 3600000).toISOString() } : {}) } : {}), reason: reason || null, ...(lateEntry ? { lateEntry: true } : {}) };
}

// The request form of a saved infusion, for changing or importing it.
export const infusionInput = infusion => infusion.unit === 'mL/h' ? { rate: infusion.rate, additives: infusion.additives.map(({ id, amount, name }) => id === otherAdditive ? { id, name } : { id, amount }) } : { rate: infusion.rate, min: infusion.min, max: infusion.max, target: infusion.target, ...(infusion.whenNeeded ? { whenNeeded: true } : {}) };
// Medicines another list can supply: the home list or a previous stay for the hospital prescriptions (target 'hospital'),
// and the current or a previous stay for the home list (target 'home', e.g. at discharge).
export function importSources(record, target) {
  const stays = record.encounters.filter(stay => stay.type === 'Inpatient' && stay.status === 'Completed' && record.medications.some(item => item.encounterId === stay.id && item.drugId));
  const own = target === 'hospital' ? [{ id: 'home', label: 'Home medication list' }] : record.patient.location?.setting === 'Inpatient' ? [{ id: 'current', label: 'Current hospital prescriptions' }] : [];
  return [...own, ...stays.map(stay => ({ id: stay.id, label: stay.label }))];
}
// Each candidate carries the request body to import it and, when it cannot be imported as is, the reason.
export function importCandidates(record, source, target) {
  if (!['hospital', 'home'].includes(target)) throw new Error('Choose where to import the medicines.');
  if (!importSources(record, target).some(item => item.id === source)) throw new Error('Choose a medication list to import from.');
  const home = target === 'home';
  const items = source === 'home' ? (record.homeMedications || []).filter(item => item.status === 'Taking')
    : source === 'current' ? record.medications.filter(item => isCurrentMedication(item) && item.drugId && !isInfusion(item))
    : record.medications.filter(item => item.encounterId === source && item.drugId && item.status !== 'Entered in error' && !(home && isInfusion(item)));
  return items.map(item => {
    const infusion = item.infusion && infusionInput(item.infusion);
    const body = { ...(item.nonFormulary ? { nonFormulary: true, name: item.name } : {}), patientId: record.patient.id, drugId: item.drugId, route: item.route, dose: item.dose, frequency: item.frequency, ...prnLimits(item), indication: item.indication || '',...(home ? { source: 'New prescription' } : {}), ...(infusion ? { infusion } : {}) };
    if (item.startCondition) body.startCondition = item.startCondition;
    if (!home && item.nursingInstructions) body.nursingInstructions = item.nursingInstructions;
    try { draftPrescription(body, record, { home }); return { id: item.id, item, body, error: null, code: null }; }
    catch (error) { return { id: item.id, item, body, error: error.message, code: error.code || null }; }
  });
}

// Standard administration times (Tallinn wall clock) per frequency. "As needed" frequencies have no planned doses.
export const doseTimes = {
  'Every other day': ['08:00'],
  'Every 36 hours': [], 'Every 48 hours': [], // from the first dose; see longIntervalHours
  Once: [], // The prescription start supplies its single time; no daily slots.
  'Once daily': ['08:00'], 'At night': ['22:00'], 'Twice daily': ['08:00', '20:00'], 'Every 12 hours': ['08:00', '20:00'], 'Over 12 hours': ['08:00', '20:00'],
  'Every 8 hours': ['06:00', '14:00', '22:00'], 'Over 8 hours': ['06:00', '14:00', '22:00'], 'Every 6 hours': ['00:00', '06:00', '12:00', '18:00'],
  // SIM14 3K4: milk feeds every 2, 3 or 4 hours.
  ...Object.fromEntries([2, 3, 4].map(hours => [`Every ${hours} hours`, Array.from({ length: 24 / hours }, (_, index) => `${String(index * hours).padStart(2, '0')}:00`)])),
  'Once weekly': ['08:00'], // on the weekday of the prescription start
  'With meals': ['08:00', '13:00', '18:00'],
  // SIM13 0D5: correction insulin before meals and at bedtime.
  'With meals and at night': ['08:00', '13:00', '18:00', '22:00'],
  // Unlike every 8 hours, the times need not be evenly spaced (e.g. peritoneal dialysis exchanges at 08:00, 13:00 and 18:00).
  'Three times daily': ['08:00', '14:00', '20:00'],
};
// A medicine's product may set its own usual times (enoxaparin in the evening); otherwise the frequency's standard times.
// SIM14: intervals longer than a day (neonatal gentamicin every 36 or 48 hours) repeat from the first dose, not at clock times.
export const longIntervalHours = { 'Every 36 hours': 36, 'Every 48 hours': 48 };
// Hours between doses that may be timed from the first dose; SIM14 1O2: once daily repeats 24 hours after a first dose at 11:40.
export const intervalHours = frequency => frequency === 'Once daily' ? 24 : Number(frequency.match(/^(?:Every|Over) (\d+) hours$/)?.[1]) || 0;
// SIM16 decision 3: `rounds` are the department's medication round times by frequency; a product's own times still come first.
export const defaultDoseTimes = (drugId, route, frequency, rounds = null) => frequency === 'Once' || longIntervalHours[frequency] ? null : formulary.find(item => item.id === drugId)?.products.find(item => item.route === route)?.times?.[frequency] || rounds?.[frequency] || doseTimes[frequency] || null;
export const scheduledTimes = medication => medication.frequency === 'Once' || longIntervalHours[medication.frequency] ? null : medication.times || doseTimes[medication.frequency] || null;
// A course of a set number of doses ends a minute after its last dose: show that dose, not the minute after it.
export const lastDoseAt = item => { const end = Date.parse(item?.end ?? item?.endAt), last = end - 60000; return Number.isFinite(end) && scheduledTimes(item)?.includes(tallinnMinute(last).slice(11)) ? new Date(last).toISOString() : null; };
// Validates the administration times of a scheduled frequency: one per dose, HH:MM, and evenly spaced for "every/over N hours".
export function administrationTimes(value, defaults, frequency, drugId) {
  if (frequency === 'Once' || longIntervalHours[frequency]) {
    if (value !== undefined && value !== null && (!Array.isArray(value) || value.length)) throw new Error('A one-time dose uses the prescription start time.');
    return null;
  }
  const standard = doseTimes[frequency];
  if (!standard) return null;
  const times = value === undefined || value === null ? defaults : value;
  const label = frequency.toLowerCase();
  if (!Array.isArray(times) || times.length !== standard.length || times.some(item => typeof item !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(item))) throw new Error(`Give ${standard.length === 1 ? 'one administration time' : `${standard.length} administration times`} as HH:MM for ${label}.`);
  const sorted = times.toSorted(), minutes = sorted.map(item => Number(item.slice(0, 2)) * 60 + Number(item.slice(3)));
  if (new Set(sorted).size !== sorted.length) throw new Error('Each administration time must be different.');
  const hours = frequency.match(/^(?:Every|Over) (\d+) hours$/)?.[1];
  // Include the gap between the last dose and the next day's first dose.
  const intervals = minutes.map((minute, i) => (minutes[i + 1] ?? minutes[0] + 1440) - minute);
  if (hours && intervals.some(gap => gap !== hours * 60)) throw new Error(`Doses ${label} must be exactly ${hours} hours apart.`);
  if (drugId === 'metoclopramide' && intervals.some(gap => gap < 6 * 60)) throw safetyError('dose', 'Schedule metoclopramide doses at least 6 hours apart.');
  return sorted;
}
export const doseReasonCodes = ['Patient refused', 'Patient absent', 'Not eating or nil by mouth', 'Clinical hold', 'Medicine unavailable', 'Other'];
export const doseActions = ['given', 'skipped', 'rescheduled', 'planned'];
export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
const tallinnDateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Tallinn', year: 'numeric', month: '2-digit', day: '2-digit' });
export const tallinnDate = instant => tallinnDateFormat.format(new Date(instant));
export const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
const weekdayOf = date => new Date(date + 'T12:00:00Z').getUTCDay();
// F109: ward morning bloods are taken on the 06:00 round.
export const tomorrowMorning = () => tallinnTimeToISO(addDays(today(), 1) + 'T06:00');

// Planned doses of one medication for `days` local dates from `fromDate`, limited to its prescription period.
export function plannedDoses(medication, fromDate, days, notBefore = null) {
  const slots = plannedSlots(medication, fromDate, days, notBefore);
  if (medication.firstDose && slots.length) {
    // Find the original slot, even in a later chart window. Skipping or rescheduling
    // that slot must never transfer the first dose to another administration.
    const first = plannedSlots(medication, tallinnDate(medication.start), 15)[0];
    if (slots[0].id === first?.id) slots[0].prescribedDose = medication.firstDose;
  }
  return slots;
}
function plannedSlots(medication, fromDate, days, notBefore) {
  if (medication.frequency === 'Once') {
    // Changing a one-time order moves its only slot even if the new start is later.
    if (['Replaced', 'Entered in error'].includes(medication.status) || !/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) return [];
    const at = startMinute(medication), date = tallinnDate(at);
    if (date < fromDate || date >= addDays(fromDate, days) || (notBefore && at < Date.parse(notBefore)) || (medication.end && at >= Date.parse(medication.end))) return [];
    const slot = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));
    return [{ id: `${medication.id}@${date}T${slot}`, medicationId: medication.id, date, plannedAt: new Date(at).toISOString() }];
  }
  const interval = longIntervalHours[medication.frequency] * 3600000;
  if (interval) {
    if (medication.status === 'Entered in error' || !/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) return [];
    const anchor = startMinute(medication), from = Math.max(Date.parse(tallinnTimeToISO(fromDate + 'T00:00')), notBefore ? Date.parse(notBefore) : -Infinity);
    const until = Math.min(Date.parse(tallinnTimeToISO(addDays(fromDate, days) + 'T00:00')), medication.end ? Date.parse(medication.end) : Infinity), doses = [];
    for (let at = anchor + Math.max(0, Math.ceil((from - anchor) / interval)) * interval; at < until; at += interval) {
      const local = tallinnMinute(at);
      doses.push({ id: `${medication.id}@${local}`, medicationId: medication.id, date: local.slice(0, 10), plannedAt: new Date(at).toISOString() });
    }
    return doses;
  }
  const times = scheduledTimes(medication);
  if (!times || medication.status === 'Entered in error' || !/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) return [];
  // Times counted from the first dose start on its minute, so the first dose itself is planned.
  // A first dose at the start is followed by the regular times from half a dosing interval later: once daily started at 03:10
  // next gives 08:00 tomorrow, not 08:00 today.
  const first = medication.firstDoseNow ? startMinute(medication) : null;
  // An immediate change may carry seconds from signing. Fixed round times and
  // intervals must agree on the first minute of the replacement.
  const anchor = medication.timesFromStart || medication.replaces ? startMinute(medication) : Date.parse(medication.start);
  const start = Math.max(first !== null ? first + 12 * 3600000 / (dosesPerDay[medication.frequency] || 1) : anchor, notBefore ? Date.parse(notBefore) : -Infinity), end = medication.end ? Date.parse(medication.end) : Infinity;
  const weekdays = medication.weekdays || (medication.frequency === 'Once weekly' ? [weekdayOf(tallinnDate(medication.start))] : null);
  const doses = [];
  const firstDate = first !== null ? tallinnDate(first) : null;
  // Anchor the cycle to the first dose, independent of the chart window and clock changes.
  // Compare calendar dates, since two Tallinn days can span 47 or 49 hours.
  let alternateFrom = null;
  if (medication.frequency === 'Every other day') {
    const startLocal = tallinnMinute(Math.ceil(anchor / 60000) * 60000);
    alternateFrom = firstDate || addDays(startLocal.slice(0, 10), startLocal.slice(11) > times[0] ? 1 : 0);
  }
  if (firstDate && firstDate >= fromDate && firstDate < addDays(fromDate, days) && !(notBefore && first < Date.parse(notBefore)) && first < end) doses.push({ id: `${medication.id}@${firstDate}T${tallinnMinute(first).slice(11)}`, medicationId: medication.id, date: firstDate, plannedAt: new Date(first).toISOString() });
  for (let day = 0; day < days; day++) {
    const date = addDays(fromDate, day);
    if (alternateFrom && (date === firstDate || (Date.parse(date) - Date.parse(alternateFrom)) % (2 * 86400000))) continue;
    if (weekdays && !weekdays.includes(weekdayOf(date))) continue;
    for (const slot of times) {
      let plannedAt;
      try { plannedAt = tallinnTimeToISO(`${date}T${slot}`); } catch { continue; } // skips a slot lost to a clock change
      if (Date.parse(plannedAt) >= start && Date.parse(plannedAt) < end) doses.push({ id: `${medication.id}@${date}T${slot}`, medicationId: medication.id, date, plannedAt });
    }
  }
  return doses;
}
// Only an administration entry can mark a dose given, including for demo prescriptions.
function doseState(dose, saved, medication) {
  if (!saved && inHold(medication, Date.parse(dose.plannedAt))) return { ...dose, record: null, effectiveAt: dose.plannedAt, status: 'Held' };
  if (saved?.action === 'rescheduled' && inHold(medication, Date.parse(saved.time))) return { ...dose, record: saved, effectiveAt: saved.time, status: 'Held' };
  const effectiveAt = saved?.action === 'rescheduled' ? saved.time : dose.plannedAt;
  const status = saved?.action === 'given' ? 'Given' : saved?.action === 'skipped' ? 'Skipped'
    : Date.parse(effectiveAt) < Date.parse(getDemoNow()) ? 'Not recorded' : saved?.action === 'rescheduled' ? 'Rescheduled' : 'Planned';
  return { ...dose, record: saved || null, effectiveAt, status };
}
export const diluents = ['Glucose 5%', 'Sodium chloride 0.9%'];
// A dose given up to this long before a planned time satisfies it (see earlyDoses).
export const earlyDoseHours = 2;
export const sameMedicine = (a, b) => (a.drugId ? a.drugId === b.drugId : !b.drugId && a.name.toLowerCase() === b.name.toLowerCase()) && sameRoute(a, b);
// At an exact minute boundary the exclusive end can otherwise orphan a
// decision already recorded against the old round (including an early dose).
function signedSchedule(medication, saved) {
  if (medication.status !== 'Replaced' || !medication.replacedBy || !medication.end || medication.frequency === 'Once') return medication;
  const end = Date.parse(medication.end);
  return end % 60000 === 0 && saved.has(`${medication.id}@${tallinnMinute(end)}`)
    ? { ...medication, end: new Date(end + 1).toISOString() } : medication;
}
// Several edits may be signed in one dosing minute. Follow only the changes
// at that boundary, in either direction, without assuming record order.
function* roundChanges(byId, medication, direction, at) {
  const seen = new Set([medication]);
  for (let next = byId.get(medication[direction]); next && !seen.has(next); next = byId.get(next[direction])) {
    if (next.frequency === 'Once') break;
    if (direction === 'replaces' ? next.status !== 'Replaced' || Math.floor(Date.parse(next.end) / 60000) * 60000 !== at : startMinute(next) !== at) break;
    seen.add(next);
    yield next;
  }
}
// Given doses that no planned time of their own prescription accounts for: a one-time dose of the medicine (e.g. a pre-operative
// dose), or a dose recorded before the prescription was changed or stopped. Each satisfies the first open planned time of the same
// medicine up to earlyDoseHours after it, so the regular dose is not shown as missed and given twice.
function earlyDoses(record, saved, fromDate, to) {
  if (!saved.size) return [];
  const medicines = new Map(record.medications.map(item => [item.id, item]));
  const window = earlyDoseHours * 3600000;
  let start = Date.parse(tallinnTimeToISO(fromDate + 'T00:00'));
  let end = Date.parse(tallinnTimeToISO(to + 'T00:00'));
  // Walk back over overlapping windows. A dose just before midnight may already
  // have covered an earlier slot, even when only tomorrow is on screen.
  const early = [];
  while (start - window < end) {
    const lower = start - window;
    for (const item of saved.values()) {
      if (item.action !== 'given' || item.prn || item.repeat) continue;
      const medication = medicines.get(item.medicationId), at = Date.parse(item.time);
      if (!medication || !(at >= lower && at < end)) continue;
      const slotDate = item.id.match(/@(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}$/)?.[1];
      if (medication.frequency !== 'Once' && slotDate && plannedSlots(signedSchedule(medication, saved), slotDate, 1).some(dose => dose.id === item.id)) continue;
      early.push({ item, medication, at });
      start = Math.min(start, at);
    }
    end = lower;
  }
  return early.sort((a, b) => a.at - b.at || a.item.id.localeCompare(b.item.id));
}
function sameStay(record, source, target) {
  const { encounterId: from = 'current' } = source, { encounterId: to = 'current' } = target;
  if (!from || !to) return source.id === target.id;
  return from === to || record.emergency?.some(visit => !visit.transfer?.cancelledAt &&
    ((visit.encounterId === from && visit.transfer?.admissionId === to) || (visit.encounterId === to && visit.transfer?.admissionId === from)));
}
// Every medication of a record with its doses (and their recorded state) in the date range.
export function doseSchedule(record, fromDate, days) {
  const saved = new Map((record.doseRecords || []).map(item => [item.id, item]));
  // Inpatient doses start at admission; earlier home doses are not part of this administration record.
  // Doses are planned to the minute; an admission stamped 08:50:09 still includes a dose prescribed for 08:50 (wave 8).
  const notBefore = record.patient.location?.setting === 'Inpatient' && record.patient.admission ? new Date(Math.floor(Date.parse(record.patient.admission) / 60000) * 60000).toISOString() : null;
  const to = addDays(fromDate, days), early = earlyDoses(record, saved, fromDate, to);
  const start = early.length ? tallinnDate(early[0].at) : fromDate;
  const first = start < fromDate ? start : fromDate;
  const span = days + (Date.parse(fromDate) - Date.parse(first)) / 86400000;
  const slots = medication => {
    // Admission changes the start of open work, not the history signed in Emergency.
    // Keep scheduled administrations attached to their own slot (including first-dose
    // amounts) so the same entry cannot also satisfy a later dose after transfer.
    const planned = plannedDoses(signedSchedule(medication, saved), first, span).filter(dose => !notBefore ||
      Date.parse(dose.plannedAt) >= Date.parse(notBefore) || ['given', 'skipped'].includes(saved.get(dose.id)?.action) ||
      (saved.get(dose.id)?.action === 'rescheduled' && Date.parse(saved.get(dose.id).time) >= Date.parse(notBefore)));
    // An order may close before the planned start of a dose already given early.
    // Keep signed first doses without restoring a superseded open slot.
    if (!planned.length && medication.frequency === 'Once' && ['Stopped', 'Replaced'].includes(medication.status)) {
      return plannedDoses({ ...medication, status: 'Active', end: null }, first, span)
        .filter(dose => ['given', 'skipped'].includes(saved.get(dose.id)?.action));
    }
    return planned;
  };
  const planned = new Map(record.medications.map(medication => [medication, prnIntervalHours(medication) ? [] : slots(medication)]));
  // A change signed seconds into a round can put the same minute on both
  // prescriptions. Keep decisions on their own order, never credit the new
  // strength as given. A move on a closed order is history, not a decision
  // to give or skip the new strength or to move its administration time.
  const byId = new Map(record.medications.map(item => [item.id, item]));
  for (const medication of record.medications) {
    if (!medication.replaces || medication.frequency === 'Once') continue;
    const at = startMinute(medication);
    const current = planned.get(medication).find(dose => Date.parse(dose.plannedAt) === at);
    if (!current) continue;
    for (const previous of roundChanges(byId, medication, 'replaces', at)) {
      const old = planned.get(previous).find(dose => Date.parse(dose.plannedAt) === at);
      if (!old) continue;
      const decision = saved.get(old.id)?.action;
      if (!decision) planned.set(previous, planned.get(previous).filter(dose => dose !== old));
      if (!saved.has(current.id) && (decision === 'given' || (decision === 'skipped' && !medication.firstDoseNow))) {
        planned.set(medication, planned.get(medication).filter(dose => dose !== current));
      }
    }
  }
  if (early.length) {
    const open = record.medications.filter(medication => medication.frequency !== 'Once')
      .flatMap(medication => planned.get(medication).filter(dose => !saved.has(dose.id) && !inHold(medication, Date.parse(dose.plannedAt)))
        .map(dose => ({ dose, medication, at: Date.parse(dose.plannedAt) })))
      .sort((a, b) => a.at - b.at || a.dose.id.localeCompare(b.dose.id));
    for (const { item, medication, at } of early) {
      const match = open.find(slot => slot.at >= at && slot.at <= at + earlyDoseHours * 3600000 && !saved.has(slot.dose.id)
        && sameMedicine(medication, slot.medication) && sameStay(record, medication, slot.medication));
      if (match) saved.set(match.dose.id, item);
    }
  }
  return record.medications.map(medication => ({ medication, doses: prnIntervalHours(medication)
    ? [...saved.values()].filter(item => item.prn && item.medicationId === medication.id && tallinnDate(item.time) >= fromDate && tallinnDate(item.time) < to)
      .map(item => ({ id: item.id, medicationId: medication.id, date: tallinnDate(item.time), plannedAt: null, effectiveAt: item.time, status: 'Given', record: item, prn: true }))
      .toSorted((a, b) => Date.parse(a.effectiveAt) - Date.parse(b.effectiveAt))
    : [...planned.get(medication).filter(dose => dose.date >= fromDate).map(dose => doseState(dose, saved.get(dose.id), medication)),
      // Repeats of a one-time dose, recorded when given.
      ...(medication.repeat ? [...saved.values()].filter(item => item.repeat && item.medicationId === medication.id && tallinnDate(item.time) >= fromDate && tallinnDate(item.time) < to)
        .map(item => ({ id: item.id, medicationId: medication.id, date: tallinnDate(item.time), plannedAt: null, effectiveAt: item.time, status: 'Given', record: item, repeat: true }))
        .toSorted((a, b) => Date.parse(a.effectiveAt) - Date.parse(b.effectiveAt)) : [])] }));
}

function nearbyDoseSchedule(record, medication, date, minimumHistoryDays = 0) {
  const radius = medication.weekdays || medication.frequency === 'Once weekly' ? 7
    : longIntervalHours[medication.frequency] || medication.frequency === 'Every other day' ? 2 : 1;
  const medications = medication.replaces || medication.replacedBy ? record.medications : record.medications.filter(item => sameMedicine(item, medication));
  const historyDays = Math.max(radius, minimumHistoryDays);
  return doseSchedule({ ...record, medications }, addDays(date, -historyDays), historyDays + radius + 1);
}

function nearbyDoses(record, medication, date) {
  return nearbyDoseSchedule(record, medication, date)
    .find(row => row.medication.id === medication.id).doses.filter(item => item.plannedAt);
}

// The first round on a replacement can still be close to a dose given under
// an earlier order. Follow explicit changes and use the signed round's time.
function priorOrderDose(record, medication, rows, current) {
  const byId = new Map(rows.map(row => [row.medication.id, row]));
  const seen = new Set([medication.id]);
  let latest = null;
  for (let row = byId.get(medication.replaces); row && !seen.has(row.medication.id); row = byId.get(row.medication.replaces)) {
    const previous = row.medication;
    if (previous.status !== 'Replaced' || previous.frequency === 'Once' || !sameMedicine(previous, medication) || !sameStay(record, previous, medication)) break;
    seen.add(previous.id);
    for (const dose of row.doses) {
      if (dose.status === 'Given' && dose.plannedAt && Date.parse(dose.plannedAt) < current
        && (!latest || Date.parse(dose.plannedAt) > Date.parse(latest.plannedAt))) latest = dose;
    }
  }
  return latest;
}

// A late administration can compress the interval on either side of the
// selected dose. Show the real adjacent time without changing the order.
export function shortenedInterval(record, medication, dose, at) {
  if (!dose?.plannedAt || medication.frequency === 'Once' || !Number.isFinite(at)) return null;
  const rows = nearbyDoseSchedule(record, medication, dose.date, medication.replaces ? 7 : 0);
  const nearby = rows.find(row => row.medication.id === medication.id).doses.filter(item => item.plannedAt);
  const index = nearby.findIndex(item => item.id === dose.id);
  if (index < 0) return null;
  const current = Date.parse(dose.plannedAt);
  const previous = nearby[index - 1] || priorOrderDose(record, medication, rows, current), next = nearby[index + 1];
  if (previous?.status === 'Given' && at - Date.parse(previous.record.time) < current - Date.parse(previous.plannedAt) - 1800000) {
    return { previous: previous.record.time };
  }
  if (next && !['Skipped', 'Held'].includes(next.status)) {
    const time = next.status === 'Given' ? next.record.time : next.effectiveAt;
    if (Date.parse(time) - at < Date.parse(next.plannedAt) - current - 1800000) return { next: time, given: next.status === 'Given' };
  }
  return null;
}

// Doses past their time with no entry (given or skipped) in the last `days` days, oldest first. A stopped prescription's doses can no longer be recorded.
// SIM14 4N1/4N8: once an order is changed or stopped its open slots stop counting; the chart still shows them as not recorded.
export const unrecordedDoses = (record, days = 2) => doseSchedule(record, addDays(today(), 1 - days), days)
  .flatMap(({ medication, doses }) => ['Active', 'Scheduled'].includes(medication.status) ? doses.filter(dose => dose.status === 'Not recorded') : [])
  .toSorted((a, b) => Date.parse(a.effectiveAt) - Date.parse(b.effectiveAt));
// SIM13 4W13: today's last planned dose before now when it was not given (not recorded or skipped). A change of route or dose may
// give it now as the first dose of the changed prescription, so a dose held for a route problem is not lost.
export function missedDose(record, medication, now = getDemoNow()) {
  if (!['Active', 'Scheduled'].includes(medication?.status) || !scheduledTimes(medication)) return null;
  const last = doseSchedule({ ...record, medications: record.medications.filter(item => sameMedicine(item, medication)) }, tallinnDate(now), 1).find(row => row.medication.id === medication.id).doses.filter(dose => dose.plannedAt && Date.parse(dose.plannedAt) <= Date.parse(now)).at(-1);
  return last && ['Not recorded', 'Skipped'].includes(last.status) ? last : null;
}
// Validates a change to one dose. Returns the record to store, or null when the dose returns to planned.
export function updateDose(record, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('The dose update could not be read.');
  const medication = record.medications.find(item => item.id === input.medicationId);
  if (!medication) throw new Error('Choose a medication belonging to this patient.');
  if (['pause', 'resume', 'complete', 'stop', 'planned'].includes(input.action)) {
    const previous = record.doseRecords?.find(dose => dose.id === input.doseId && dose.medicationId === medication.id);
    // Both an interruption and removal must refer to the entry the nurse opened.
    // A timed dose recorded before versioning uses the empty token until its first update.
    const checkVersion = input.action !== 'planned' || previous?.timingVersion || input.timingVersion !== undefined;
    if (checkVersion && (!previous || input.timingVersion !== (previous.timingVersion || ''))) throw safetyError('dose_changed', 'This dose has changed. Reopen the administration to check it.');
    if (input.action !== 'planned') return updateTimedDose(record, medication, previous, input);
  }
  const priorEntry = String(input.doseId || '').startsWith(`${medication.id}@prior@`);
  if (priorEntry && input.action === 'planned') return updatePriorDose(record, medication, input);
  if (medication.frequency === 'Once' && medication.status === 'Replaced') throw safetyError('dose_changed', 'This dose has changed. Reopen the administration to check it.');
  if (medication.status === 'Expired' && (input.action !== 'given' || !input.doseId || input.elsewhere !== undefined || !cleanText(input.reason))) throw new Error('A dose on an expired order needs a late entry reason.');
  if (input.action === 'given') checkDoseAdministration(record, medication, input);
  if (input.elsewhere !== undefined || priorEntry) return updatePriorDose(record, medication, input);
  if (prnIntervalHours(medication)) return updatePrnDose(record, medication, input);
  if (medication.repeat && (!input.doseId || String(input.doseId).startsWith(`${medication.id}@repeat@`))) return updateRepeatDose(record, medication, input);
  const slot = typeof input.doseId === 'string' && input.doseId.match(/^(.+)@(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}$/);
  if (!slot || slot[1] !== medication.id) throw new Error('Choose a planned dose of this medication.');
  // An early round may precede the scheduled time, but the new strength
  // cannot be documented while its predecessor was still in force.
  if (input.action === 'given' && medication.replaces && medication.frequency !== 'Once' && Date.parse(input.time) < startMinute(medication)) {
    throw new Error('The time is before the prescription starts.');
  }
  const nearby = nearbyDoses(record, medication, slot[2]);
  const index = nearby.findIndex(item => item.id === input.doseId);
  let dose = nearby[index];
  if (medication.status === 'Replaced' && medication.replacedBy && medication.end && input.doseId === `${medication.id}@${tallinnMinute(medication.end)}` && input.action !== 'planned') {
    // A nurse may still document an earlier administration. A minute-only
    // timestamp in the change minute cannot establish that it came first.
    const boundary = Math.floor(Date.parse(medication.end) / 60000) * 60000;
    const byId = new Map(record.medications.map(item => [item.id, item]));
    const successors = new Set([...roundChanges(byId, medication, 'replacedBy', boundary)].map(item => item.id));
    const round = tallinnMinute(boundary);
    if (input.action !== 'given' || !(Date.parse(input.time) < boundary) || record.doseRecords?.some(item => successors.has(item.medicationId) && item.id === `${item.medicationId}@${round}`)) {
      throw safetyError('dose_changed', 'This dose has changed. Reopen the administration to check it.');
    }
    if (!dose) {
      const historical = { ...medication, end: new Date(boundary + 1).toISOString() };
      dose = nearbyDoses({ ...record, medications: record.medications.filter(item => !successors.has(item.id)).map(item => item === medication ? historical : item) }, historical, slot[2]).find(item => item.id === input.doseId);
    }
  }
  if (!dose) throw new Error('Choose a planned dose of this medication.');
  if (!doseActions.includes(input.action)) throw new Error('Choose given, skipped, rescheduled or planned.');
  const reason = cleanText(input.reason) || (input.reasonCode && input.reasonCode !== 'Other' ? input.reasonCode : '');
  if (input.reasonCode && !doseReasonCodes.includes(input.reasonCode)) throw new Error('Choose a listed medication administration reason.');
  if (reason && !validText(reason)) throw new Error('Enter a reason of 1 to 200 characters.');
  if (dose.status === 'Held') throw new Error('This dose is held while the prescription is paused. Resume it first.');
  if (dose.record?.source) throw new Error('Administrations in the source record cannot be changed.');
  if (dose.record && dose.record.id !== dose.id) throw new Error('An earlier dose of this medicine covers this time. Change that administration instead.');
  const wasGiven = dose.record?.action === 'given';
  if (wasGiven && input.action !== 'planned') throw new Error('This dose is recorded as given. Remove the administration first, with a reason.');
  if (input.action === 'planned') {
    if (!dose.record) throw new Error('This dose is already planned.');
    if (wasGiven && !reason) throw new Error('Give a reason for removing a recorded administration.');
    return null;
  }
  const saved = { id: dose.id, medicationId: medication.id, patientId: record.patient.id, plannedAt: dose.plannedAt, action: input.action, time: null, reason: reason || null, ...(['skipped', 'rescheduled'].includes(input.action) ? { reasonCode: input.reasonCode || 'Other' } : {}) };
  if (medication.firstDose) saved.prescribedDose = dose.prescribedDose || medication.dose;
  if (input.action === 'skipped') {
    if (!reason) throw new Error('Give a reason for skipping this dose.');
    return saved;
  }
  const time = typeof input.time === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(input.time) ? Date.parse(input.time) : NaN;
  if (!Number.isFinite(time)) throw new Error('Choose a valid time.');
  const now = Date.parse(getDemoNow());
  if (input.action === 'given') {
    if (time > now) throw futureDose(now);
    if (Math.abs(time - Date.parse(dose.effectiveAt)) > 12 * 3600000) throw new Error('The administration time must be within 12 hours of the planned time.');
    // A much earlier dose would use up a later round and leave the day one dose short.
    const from = Date.parse(dose.effectiveAt) - earlyDoseHours * 3600000;
    if (time < from) throw new Error(`The ${tallinnMinute(dose.effectiveAt).slice(11)} dose can be recorded from ${tallinnMinute(from).slice(11)}. Record an earlier dose on an overdue time, or ask the prescriber for a one-time dose.`);
    // SIM14 4O2/1M11: as for infusions, a dose given more than 12 hours ago is a late entry with a reason, up to 7 days back.
    if (time < now - 12 * 3600000 && !(reason && time >= now - 7 * 86400000)) throw new Error('Record doses within 12 hours. An older entry is a late entry: give the reason, up to 7 days back.');
    checkDoseLimits(record, medication, time, saved.prescribedDose, input.endTime);
  } else {
    const previous = nearby[index - 1], next = nearby[index + 1];
    if (time < now) throw new Error('A dose cannot be rescheduled into the past.');
    if (!reason) throw new Error('Give a reason for moving this dose.');
    if (time === Date.parse(dose.plannedAt)) throw new Error('This is the planned time. Reset the dose to planned instead.');
    if ((previous && time <= Date.parse(previous.effectiveAt)) || (next && time >= Date.parse(next.effectiveAt))) throw new Error('A rescheduled dose must stay between the previous and the next dose.');
    if (time < Date.parse(medication.start) || (medication.end && time >= Date.parse(medication.end))) throw new Error('The new time is outside the prescription period.');
  }
  return { ...saved, time: new Date(time).toISOString() };
}

// Outside administrations may have occurred during the same encounter. They count toward dose intervals and limits
// and can cover a planned slot, so a conditional order must use the regular administration workflow.
function updatePriorDose(record, medication, input) {
  const reason = cleanText(input.reason);
  if (input.action === 'planned') {
    if (!(record.doseRecords || []).some(item => item.id === input.doseId && item.elsewhere)) throw new Error('Choose a recorded dose of this medication.');
    if (!reason) throw new Error('Give a reason for removing a recorded administration.');
    return null;
  }
  if (medication.startCondition) throw new Error('Use the administration chart to record a conditional dose.');
  const source = cleanText(input.elsewhere);
  if (input.action !== 'given' || !validText(source)) throw new Error('Name where the dose was given (1 to 200 characters).');
  const time = parseInstant(input.time), now = Date.parse(getDemoNow());
  if (!Number.isFinite(time)) throw new Error('Choose a valid time.');
  if (time > now || time < now - 48 * 3600000) throw new Error('Record a dose given elsewhere within the last 48 hours.');
  return { id: `${medication.id}@prior@${tallinnMinute(time)}`, medicationId: medication.id, patientId: record.patient.id, plannedAt: null, action: 'given', time: new Date(time).toISOString(), reason: reason || null, elsewhere: source, ...(prnIntervalHours(medication) ? { prn: true } : {}) };
}
// A repeat of a one-time dose: after the previous dose, no sooner than the rule's interval, up to its number of repeats.
function updateRepeatDose(record, medication, input) {
  const { count, afterMinutes } = medication.repeat, given = (record.doseRecords || []).filter(item => item.medicationId === medication.id && item.action === 'given');
  const reason = cleanText(input.reason);
  if (reason && !validText(reason)) throw new Error('Enter a reason of 1 to 200 characters.');
  if (input.action === 'planned') {
    if (!given.some(item => item.repeat && item.id === input.doseId)) throw new Error('Choose a recorded dose of this medication.');
    if (!reason) throw new Error('Give a reason for removing a recorded administration.');
    return null;
  }
  if (input.action !== 'given') throw new Error('A repeat dose is recorded when given.');
  const time = parseInstant(input.time), now = Date.parse(getDemoNow()), last = given.toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  if (!Number.isFinite(time)) throw new Error('Choose a valid time.');
  if (time > now) throw futureDose(now);
  if (!last) throw new Error('Record the first dose before a repeat.');
  if (given.filter(item => item.repeat).length >= count) throw new Error('All repeats allowed by the prescription are recorded.');
  if (time < Date.parse(last.time) + afterMinutes * 60000) throw new Error(`Repeat no sooner than ${afterMinutes} minutes after the previous dose.`);
  if (time < now - 12 * 3600000) throw new Error('Record a repeat dose within 12 hours of giving it.');
  checkDoseLimits(record, medication, time, medication.dose, input.endTime);
  return { id: `${medication.id}@repeat@${tallinnMinute(time)}`, medicationId: medication.id, patientId: record.patient.id, plannedAt: null, action: 'given', time: new Date(time).toISOString(), reason: reason || null, repeat: true };
}
// Repeats still allowed for a one-time dose with a repeat rule, and from when the next may be given; null when none is left.
export function repeatDue(record, medication) {
  if (!medication.repeat || !['Active', 'Scheduled'].includes(medication.status)) return null;
  const given = (record.doseRecords || []).filter(item => item.medicationId === medication.id && item.action === 'given').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const left = medication.repeat.count - given.filter(item => item.repeat).length;
  return given.length && left > 0 ? { left, from: new Date(Date.parse(given.at(-1).time) + medication.repeat.afterMinutes * 60000).toISOString() } : null;
}

function updatePrnDose(record, medication, input) {
  const reason = cleanText(input.reason);
  if (reason && !validText(reason)) throw new Error('Enter a reason of 1 to 200 characters.');
  if (input.action === 'planned') {
    if (!(record.doseRecords || []).some(item => item.id === input.doseId && item.medicationId === medication.id && item.action === 'given')) throw new Error('Choose a recorded dose of this medication.');
    if (!reason) throw new Error('Give a reason for removing a recorded administration.');
    return null;
  }
  if (input.action !== 'given') throw new Error('As-needed doses are recorded when given.');
  const time = parseInstant(input.time), now = Date.parse(getDemoNow());
  if (!Number.isFinite(time)) throw new Error('Choose a valid time.');
  if (time > now) throw futureDose(now);
  if (time < now - 12 * 3600000) throw new Error('Record as-needed doses within 12 hours of giving them.');
  if (time < startMinute(medication) || (medication.end && time >= Date.parse(medication.end))) throw new Error('The time is outside the prescription period.');
  if (inHold(medication, time)) throw new Error('This prescription is paused. Resume it before recording a dose.');
  checkDoseLimits(record, medication, time, medication.dose, input.endTime);
  return { id: `${medication.id}@prn@${tallinnMinute(time)}`, medicationId: medication.id, patientId: record.patient.id, plannedAt: null, action: 'given', time: new Date(time).toISOString(), reason: reason || null, prn: true };
}

// Check each rolling window changed by a late entry. A PRN must follow the preceding dose
// by its prescribed interval. A later one-time dose or repeat has its own timing rule.
function checkDoseLimits(record, medication, time, dose = medication.dose, endTime) {
  checkTimedDose(record, medication, time, null, endTime);
  const medicines = new Map(record.medications.filter(item => medication.drugId ? item.drugId === medication.drugId : item.name === medication.name).map(item => [item.id, item]));
  const day = 86400000, interval = prnIntervalHours(medication);
  const products = formulary.find(drug => drug.id === medication.drugId)?.products;
  const commonLimit = products?.every(product => product.maxDailyMg === products[0].maxDailyMg) && products[0]?.maxDailyMg;
  const doses = [{ time, medication, mg: amountMg(dose || '') || 0 }];
  for (const item of record.doseRecords || []) {
    const order = medicines.get(item.medicationId);
    if (!order || item.action !== 'given') continue;
    const at = Date.parse(item.time), gap = at - time;
    if (Math.abs(gap) >= day) continue;
    const spacing = (gap <= 0 && interval) || (gap >= 0 && !item.elsewhere && prnIntervalHours(order));
    if (spacing && Math.abs(gap) < spacing * 3600000) throw new Error(`Doses must be at least ${spacing} hours apart; one was given at ${tallinnMinute(at).slice(11)}.`);
    doses.push({ time: at, medication: order, mg: amountMg(item.prescribedDose || order.dose || '') || 0 });
  }
  for (const end of doses) {
    if (end.time < time) continue;
    const window = doses.filter(item => item.time <= end.time && item.time > end.time - day);
    const total = window.reduce((sum, item) => sum + item.mg, 0);
    // An earlier PRN dose still counts when a scheduled or one-time dose closes the window.
    // Once that PRN course ends its rule no longer governs new doses, but its amount still counts.
    for (const prn of new Set(window.map(item => item.medication))) {
      if (!prnIntervalHours(prn) || (prn.end && Date.parse(prn.end) <= end.time)) continue;
      const maximum = prn.maximumDailyMg ?? (amountMg(prn.dose) || 0) * dosesPerDay[prn.frequency];
      if (maximum && total > maximum) throw new Error('The maximum as-needed dose in 24 hours would be exceeded.');
      if (prn.maximumDoses && window.length > prn.maximumDoses) throw new Error(`At most ${prn.maximumDoses} doses in 24 hours are prescribed.`);
    }
    // A replacement cannot reset a route-specific limit. Combine different routes only when
    // they share a ceiling. Preserve the existing scheduling rules within a single course.
    const routeLimit = commonLimit || products?.find(product => product.route === medication.route)?.maxDailyMg;
    const applicable = commonLimit ? window : window.filter(item => item.medication.route === medication.route);
    if (routeLimit && applicable.some(item => item.medication.repeat || item.medication !== medication)
      && applicable.reduce((sum, item) => sum + item.mg, 0) > routeLimit) {
      throw new Error('The maximum dose of this medicine in 24 hours would be exceeded.');
    }
  }
}

// Nursing observations. min/max bound what can be entered; values outside `normal` are flagged.
export const vitalSigns = [
  { id: 'heartRate', label: 'Heart rate', short: 'HR', unit: '/min', min: 20, max: 250, normal: [51, 90] },
  { id: 'systolic', label: 'Systolic blood pressure', short: 'BP', unit: 'mmHg', min: 50, max: 260, normal: [111, 219] },
  { id: 'diastolic', label: 'Diastolic blood pressure', short: 'BP', unit: 'mmHg', min: 20, max: 160 },
  { id: 'respiratoryRate', label: 'Respiratory rate', short: 'RR', unit: '/min', min: 4, max: 60, normal: [12, 20] },
  { id: 'spo2', label: 'Oxygen saturation', short: 'SpO₂', unit: '%', min: 50, max: 100, normal: [96, 100] },
  { id: 'temperature', label: 'Temperature', short: 'T', unit: '°C', min: 30, max: 43, normal: [36.1, 38], decimals: 1 },
  // Not part of NEWS2: charted with the observations (R6 flowsheet).
  { id: 'pain', label: 'Pain (NRS 0–10)', short: 'Pain', unit: '/10', min: 0, max: 10, normal: [0, 3] },
  // SIM14 5K1: three decimals record an infant's weight to the gram (2,145 kg).
  { id: 'weight', label: 'Weight', short: 'Wt', unit: 'kg', min: 0.5, max: 400, decimals: 3 },
  { id: 'capillaryGlucose', label: 'Capillary glucose', short: 'CBG', unit: 'mmol/L', min: 0.5, max: 40, normal: [4, 10], decimals: 1 },
];
// Use measurement time even when a previous round is charted late. A tie goes to the last entry.
export function latestMeasuredWeight(record, now = getDemoNow()) {
  const range = vitalSigns.find(sign => sign.id === 'weight'), until = Date.parse(now);
  let latest = null;
  for (const item of record.vitals || []) {
    const weight = item.values?.weight;
    if (item.status === 'Entered in error' || !Number.isFinite(weight) || weight < range.min || weight > range.max) continue;
    const time = Date.parse(item.time);
    if (time <= until && (!latest || time >= Date.parse(latest.time))) latest = item;
  }
  // SIM14: a newborn's birth weight and the weights of the newborn record (in grams) are measured weights too.
  for (const item of (record.specialties || []).filter(entry => entry.kind === 'newborn')) {
    for (const entry of [{ time: item.birth?.birthTime, weightG: item.birth?.weightG, by: item.author }, ...(item.entries || [])]) {
      const weight = entry.weightG / 1000, time = Date.parse(entry.time);
      if (!(weight >= range.min && weight <= range.max) || !(time <= until) || (latest && time < Date.parse(latest.time))) continue;
      latest = { time: entry.time, values: { weight }, by: entry.by || '' };
    }
  }
  return latest;
}

// Recorded with the observations as codes, not scored: heart rhythm and where the blood pressure was measured.
export const heartRhythms = [['regular', 'Regular'], ['irregular', 'Irregular'], ['af', 'Atrial fibrillation'], ['paced', 'Paced rhythm']];
export const bpSources = [['cuff', 'Cuff'], ['arterial', 'Arterial line']];
// SIM14 1M2: patellar reflexes and clonus (beats, 0 = none), for magnesium sulfate monitoring and pre-eclampsia.
export const reflexGrades = [['absent', 'Absent'], ['reduced', 'Diminished'], ['normal', 'Normal'], ['brisk', 'Brisk']];
// SIM16: neurological observations with the vital signs: GCS components (points, labels as in the GCS score) and pupils (size in mm, light reaction).
export const gcsComponents = [
  ['gcsEye', 'Eye opening', [[4, 'Spontaneous'], [3, 'To sound'], [2, 'To pressure'], [1, 'None']]],
  ['gcsVerbal', 'Verbal response', [[5, 'Oriented'], [4, 'Confused'], [3, 'Words'], [2, 'Sounds'], [1, 'None']]],
  ['gcsMotor', 'Motor response', [[6, 'Obeys commands'], [5, 'Localising'], [4, 'Normal flexion'], [3, 'Abnormal flexion'], [2, 'Extension'], [1, 'None']]],
];
export const pupilReactionCodes = [['brisk', 'Brisk reaction'], ['sluggish', 'Sluggish reaction'], ['fixed', 'No reaction (fixed)']];
export const gcsTotal = values => values.gcsEye + values.gcsVerbal + values.gcsMotor;
// Age at measurement, using calendar months for Bedside PEWS and days for the neonatal range.
const ageDays = (patient, at = getDemoNow()) => patient?.dob ? (Date.parse(tallinnDate(at)) - Date.parse(patient.dob)) / 864e5 : Number.isFinite(patient?.age) ? patient.age * 365.25 : null;
export function ageMonths(patient, at = getDemoNow()) {
  if (!patient?.dob) return Number.isFinite(patient?.age) ? Math.floor(patient.age * 12) : null;
  const [year, month, day] = tallinnDate(at).split('-').map(Number), [y, m, d] = patient.dob.split('-').map(Number);
  return 12 * (year - y) + month - m - Number(day < d);
}
export const newsApplies = (patient, at) => { const months = ageMonths(patient, at); return months === null || months >= 192; };
export const isNewborn = patient => { const days = ageDays(patient); return days !== null && days < 28; };
const childRanges = [
  [28, { heartRate: [100, 180], respiratoryRate: [30, 60], spo2: [91, 100], temperature: [36.5, 37.5], capillaryGlucose: [2.6, 10] }],
  [365.25, { heartRate: [100, 160], respiratoryRate: [30, 50], systolic: [70, 100] }],
  [5 * 365.25, { heartRate: [90, 140], respiratoryRate: [24, 40], systolic: [80, 110] }],
  [12 * 365.25, { heartRate: [70, 120], respiratoryRate: [20, 30], systolic: [90, 120] }],
  [16 * 365.25, { heartRate: [60, 100], respiratoryRate: [12, 20], systolic: [90, 130] }],
];
export function ageVitalSigns(signs, patient, at = getDemoNow()) {
  const days = ageDays(patient, at), band = days !== null && days >= 0 && childRanges.find(([limit]) => days < limit)?.[1];
  return band ? signs.map(sign => band[sign.id] ? { ...sign, normal: band[sign.id] } : ['heartRate', 'respiratoryRate', 'systolic'].includes(sign.id) ? { ...sign, normal: undefined } : sign) : signs;
}
export const vitalAbnormal = (id, value, patient) => { const range = (patient ? ageVitalSigns(vitalSigns, patient) : vitalSigns).find(sign => sign.id === id)?.normal; return Boolean(range) && (value < range[0] || value > range[1]); };
// Values are stored as numbers; this text is for display, in the current language and its number format.
// SIM13 1N3: a glucose, pain or weight entry on its own is not the latest set of vital signs: NEWS2 and the summary stay with the last real set.
export const neuroKeys = ['gcsEye', 'gcsVerbal', 'gcsMotor', 'pupilRight', 'pupilLeft', 'pupilReactionRight', 'pupilReactionLeft'];
const adjunctObservations = ['capillaryGlucose', 'pain', 'weight', 'reflexes', 'clonusBeats', ...neuroKeys];
export const hasVitalSigns = values => Object.keys(values || {}).some(key => !adjunctObservations.includes(key));

// Use the encounter-scoped chart. A support change invalidates a previous bedside device and flow.
export function observationPrefill(record, encounterId, at) {
  const until = Date.parse(at);
  const lastSet = (record.vitals || []).filter(item => item.status !== 'Entered in error'
    && Date.parse(item.time) <= until && hasVitalSigns(item.values))
    .toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  const values = lastSet?.values || {};
  const defaults = { lastSet, bpSource: values.bpSource };
  if (!values.oxygenDevice || values.oxygenDevice === 'none') return defaults;
  const supportChanged = (record.specialties || []).some(item => {
    if (item.kind !== 'respiratorySupport' || item.encounterId !== encounterId || item.status === 'Entered in error') return false;
    const changed = Date.parse(item.values?.changedAt || item.createdAt);
    return changed <= until && (changed >= Date.parse(lastSet.time) || item.status === 'Active');
  });
  if (supportChanged) return defaults;
  return { ...defaults, oxygenDevice: values.oxygenDevice, oxygenFlow: values.oxygenFlow };
}
export const vitalSummary = values => {
  const number = value => new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 3, useGrouping: false }).format(value);
  const say = (key, variables) => translate(getLanguage(), key, Object.fromEntries(Object.entries(variables).map(([name, value]) => [name, number(value)])));
  return [
    values.heartRate !== undefined && say('HR {value}', { value: values.heartRate }),
    values.systolic !== undefined && say('BP {systolic}/{diastolic}', { systolic: values.systolic, diastolic: values.diastolic }),
    values.respiratoryRate !== undefined && say('RR {value}', { value: values.respiratoryRate }),
    values.spo2 !== undefined && say('SpO₂ {value}%', { value: values.spo2 }),
    values.temperature !== undefined && say('T {value} °C', { value: values.temperature }),
    values.pain !== undefined && say('Pain {value}/10', { value: values.pain }),
    values.weight !== undefined && say('Wt {value} kg', { value: values.weight }),
    values.capillaryGlucose !== undefined && say('CBG {value} mmol/L', { value: values.capillaryGlucose }),
    values.gcsEye !== undefined && say('GCS {value}', { value: gcsTotal(values) }),
    values.rhythm && values.rhythm !== 'regular' && translate(getLanguage(), heartRhythms.find(([code]) => code === values.rhythm)?.[1] || values.rhythm),
    oxygenText(values),
  ].filter(Boolean).join(' · ');
};
// Oxygen therapy recorded with the observations: device (code) and flow; 'none' records that oxygen was stopped.
export const oxygenDevices = [['none', 'None: oxygen stopped'], ['NC', 'Nasal cannula'], ['FM', 'Simple face mask'], ['VM', 'Venturi mask'], ['NRB', 'Non-rebreather mask'], ['HFNC', 'High-flow nasal cannula']];
// "O₂ 2 L/min NC", "O₂ stopped", or "on oxygen" for a set with only the NEWS2 air/oxygen answer; '' on air.
export function oxygenText(values = {}) {
  const say = (key, variables = {}) => translate(getLanguage(), key, Object.fromEntries(Object.entries(variables).map(([name, value]) => [name, typeof value === 'number' ? new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 1 }).format(value) : value])));
  if (values.oxygenDevice === 'none') return say('O₂ stopped');
  // English charts use the device code (NC); other languages name the device, since the codes are English abbreviations.
  const device = getLanguage() === 'en' ? values.oxygenDevice : translate(getLanguage(), oxygenDevices.find(([code]) => code === values.oxygenDevice)?.[1] || values.oxygenDevice).toLocaleLowerCase(localeTag());
  if (values.oxygenDevice) return typeof values.oxygenFlow === 'number' ? say('O₂ {flow} L/min {device}', { flow: values.oxygenFlow, device }) : say('O₂ {device}', { device });
  return values.oxygen === true ? say('on oxygen') : '';
}
// ACVPU: alert, new confusion, or responds to voice / pain / unresponsive.
export const consciousnessLevels = [['A', 'Alert'], ['C', 'New confusion'], ['V', 'Responds to voice'], ['P', 'Responds to pain'], ['U', 'Unresponsive']];
const newsBand = (value, bands) => bands.find(([max]) => value <= max)[1];
// NEWS2 (Royal College of Physicians, 2017) from a complete set; null when a parameter is missing.
// SpO₂ scale 2 applies when a doctor set the patient's SpO₂ target to 88–92 % (hypercapnic respiratory failure; SIM13 observation targets).
export const news2Scale2 = patient => patient?.observationTargets?.spo2?.[1] <= 92;
export function news2(values = {}, patient = null, at) {
  if (patient && !newsApplies(patient, at)) return null;
  if (['respiratoryRate', 'spo2', 'systolic', 'heartRate', 'temperature'].some(key => typeof values[key] !== 'number') || typeof values.oxygen !== 'boolean' || !consciousnessLevels.some(([code]) => code === values.consciousness)) return null;
  const parts = {
    respiratoryRate: newsBand(values.respiratoryRate, [[8, 3], [11, 1], [20, 0], [24, 2], [Infinity, 3]]),
    spo2: !news2Scale2(patient) ? newsBand(values.spo2, [[91, 3], [93, 2], [95, 1], [Infinity, 0]])
      : values.spo2 <= 87 || !values.oxygen ? newsBand(values.spo2, [[83, 3], [85, 2], [87, 1], [Infinity, 0]]) : newsBand(values.spo2, [[92, 0], [94, 1], [96, 2], [Infinity, 3]]),
    oxygen: values.oxygen ? 2 : 0,
    systolic: newsBand(values.systolic, [[90, 3], [100, 2], [110, 1], [219, 0], [Infinity, 3]]),
    heartRate: newsBand(values.heartRate, [[40, 3], [50, 1], [90, 0], [110, 1], [130, 2], [Infinity, 3]]),
    consciousness: values.consciousness === 'A' ? 0 : 3,
    temperature: newsBand(values.temperature, [[35, 3], [36, 1], [38, 0], [39, 1], [Infinity, 2]]),
  };
  const score = Object.values(parts).reduce((sum, value) => sum + value, 0), single = Object.values(parts).includes(3);
  const [risk, response] = score >= 7 ? ['High', 'Emergency assessment by a clinical team with critical-care skills; continuous monitoring.']
    : score >= 5 ? ['Medium', 'Urgent review by a clinician; observations at least hourly.']
    : single ? ['Low–medium', 'Urgent ward-based review by a clinician; observations at least hourly.']
    : score >= 1 ? ['Low', 'Inform the registered nurse; observations at least every 4–6 hours.']
    : ['Low', 'Routine monitoring; observations at least every 12 hours.'];
  return { score, parts, risk, response };
}
// Bedside PEWS, Parshuram et al., Critical Care 2011 Table 1 (https://doi.org/10.1186/cc10337).
// Saturation 90% follows the original 2009 Table 1 (https://doi.org/10.1186/cc7998).
// Age bands in months. Each row gives the inclusive low/high cutoffs for 1, 2 and 4 points.
// Teaching use only. The validation cohort was hospital ward patients, not NICU patients.
const pewsBands = [
  { until: 3, hr: [110,150,90,180,80,190], bp: [60,80,50,100,45,130], rr: [29,61,19,81,15,91] },
  { until: 12, hr: [100,150,80,170,70,180], bp: [80,100,70,120,60,150], rr: [24,51,19,71,15,81] },
  { until: 60, hr: [90,120,70,150,60,170], bp: [90,110,75,125,65,160], rr: [19,41,15,61,12,71] },
  { until: 156, hr: [70,110,60,130,50,150], bp: [90,120,80,140,70,170], rr: [19,31,14,41,10,51] },
  { until: 192, hr: [60,100,50,120,40,140], bp: [100,130,85,150,75,190], rr: [11,17,10,23,9,30] },
];
export const respiratoryEfforts = [['normal', 'Normal'], ['mild', 'Mild increase'], ['moderate', 'Moderate increase'], ['severe', 'Severe increase or apnoea']];
const pewsPoints = (v, [l1,h1,l2,h2,l4,h4]) => v <= l4 || v >= h4 ? 4 : v <= l2 || v >= h2 ? 2 : v <= l1 || v >= h1 ? 1 : 0;
export function bedsidePews(values = {}, patient, at) {
  const age = ageMonths(patient, at), band = age !== null && age >= 0 && pewsBands.find(item => age < item.until);
  const effort = respiratoryEfforts.findIndex(([code]) => code === values.respiratoryEffort);
  if (!band || effort < 0 || ['heartRate', 'systolic', 'respiratoryRate', 'spo2', 'capillaryRefill'].some(key => !Number.isFinite(values[key]))
    || typeof values.oxygen !== 'boolean' || (values.oxygen && !Number.isFinite(values.oxygenFlow) && !Number.isFinite(values.fio2))) return null;
  const parts = {
    heartRate: pewsPoints(values.heartRate, band.hr), systolic: pewsPoints(values.systolic, band.bp),
    respiratoryRate: pewsPoints(values.respiratoryRate, band.rr), respiratoryEffort: [0,1,2,4][effort],
    capillaryRefill: values.capillaryRefill >= 3 ? 4 : 0, spo2: values.spo2 <= 90 ? 2 : values.spo2 <= 94 ? 1 : 0,
    oxygen: !values.oxygen ? 0 : values.oxygenFlow >= 4 || values.fio2 >= 50 ? 4 : 2,
  };
  const score = Object.values(parts).reduce((sum, n) => sum + n, 0);
  // Demo alert threshold 8, the threshold tested in both studies.
  return { name: 'Bedside PEWS', score, parts, risk: score >= 8 ? 'High' : 'Below alert threshold',
    response: score >= 8 ? 'Request urgent paediatric review.' : 'Follow the paediatric observation plan.' };
}
export function earlyWarningScore(values, patient, at) {
  if (!newsApplies(patient, at)) return bedsidePews(values, patient, at);
  const result = news2(values, patient, at);
  return result && { name: 'NEWS2', ...result };
}
export function warningText(values, patient, at) {
  const result = earlyWarningScore(values, patient, at);
  return result ? `${result.name} ${result.score}` : '';
}
export const observationIntervals = { 'Every 15 minutes': 15, 'Every 30 minutes': 30, Hourly: 60, 'Every 2 hours': 120, 'Every 4 hours': 240 };
export const activeObservationPlan = (record, at = getDemoNow()) => (record?.observationPlans || []).filter(plan => !plan.at || Date.parse(plan.at) <= Date.parse(at)).at(-1);
// Monitoring changes apply from their documented time; completed rounds remain in the chart.
export function observationRounds(record, date) {
  const sets = (record.vitals || []).filter(item => item.status !== 'Entered in error' && item.round);
  // Marked not done with a reason: the rounds already over 30 minutes late at that time, never a later one.
  const notDone = at => (record.observationsNotDone || []).some(item => Date.parse(at) >= Date.parse(item.since) && Date.parse(at) < Date.parse(item.time) - 1800000);
  const routine = record.patient.observationTimes || [];
  const slots = [...new Set([...routine.map(slot => slot.time), ...(record.observationPlans || []).flatMap(plan => {
    const interval = observationIntervals[plan.frequency];
    return interval ? Array.from({ length: 1440 / interval }, (_, i) => {
      const minute = (360 + i * interval) % 1440;
      return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    }) : (plan.times || []).map(slot => slot.time);
  })])];
  const rounds = slots.flatMap(slot => {
    let at;
    try { at = tallinnTimeToISO(`${date}T${slot}`); } catch { return []; }
    if (record.patient.admission && Date.parse(at) < Math.floor(Date.parse(record.patient.admission) / 60000) * 60000) return [];
    const plan = activeObservationPlan(record, at), interval = observationIntervals[plan?.frequency];
    const minutes = Number(slot.slice(0, 2)) * 60 + Number(slot.slice(3));
    if (interval ? (minutes - 360 + 1440) % interval !== 0 : !(plan?.times || routine).some(item => item.time === slot)) return [];
    return [at];
  });
  return [...new Set([...rounds, ...sets.filter(item => tallinnDate(item.round) === date).map(item => new Date(item.round).toISOString())])].toSorted().map(at => {
    const set = sets.find(item => Date.parse(item.round) === Date.parse(at)) || null;
    return { at, set, ...(!set && notDone(at) ? { notDone: true } : {}) };
  });
}
// Planned rounds of the last 24 hours, due over 30 minutes ago, not marked not done and with no vital signs recorded since
// (from an hour before each round; a weight, pain or glucose entry alone does not count): { since: first missed round, count } or null.
export function overdueObservations(record, now = getDemoNow()) {
  // Rounds are owed only while the patient is in hospital (inpatient stay or emergency visit), never after discharge.
  if (!['Inpatient', 'Emergency'].includes(record.patient?.location?.setting)) return null;
  const at = Date.parse(now), vitals = (record.vitals || []).filter(item => item.status !== 'Entered in error' && Date.parse(item.time) <= at && hasVitalSigns(item.values));
  const last = Math.max(-Infinity, ...vitals.map(item => Date.parse(item.time)));
  // A new observation frequency or a transfer to another ward starts the count again: rounds missed before belong to the old plan.
  const plan = activeObservationPlan(record, now), moved = (record.events || []).filter(event => event.type === 'encounter' && event.label === 'Transferred' && Date.parse(event.time) <= at).map(event => Date.parse(event.time));
  // SIM14 2N1: with no planned times the NEWS2 minimum frequency applies from the last set (not before admission):
  // hourly from a score of 5 or a single 3, every 4 hours from 1, else every 12 hours (also without a score).
  if (!plan && !(record.patient.observationTimes || []).length) {
    const latest = vitals.toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
    if (!latest) return null;
    const news = earlyWarningScore(latest.values, record.patient, latest.time), hours = !news ? 12 : news.name === 'Bedside PEWS' ? (news.risk === 'High' ? 1 : 4) : news.score >= 5 || Object.values(news.parts).includes(3) ? 1 : news.score ? 4 : 12;
    let due = Math.max(Date.parse(latest.time), Date.parse(record.patient.admission) || -Infinity) + hours * 3600000;
    // Measurements marked not done move the due time to the next one.
    const marked = Math.max(-Infinity, ...(record.observationsNotDone || []).map(item => Date.parse(item.time)).filter(time => time <= at)) - 1800000;
    if (marked >= due) due += (Math.floor((marked - due) / (hours * 3600000)) + 1) * hours * 3600000;
    return at - due >= 1800000 ? { since: new Date(due).toISOString(), count: Math.floor((at - due) / (hours * 3600000)) + 1, hours, last: latest.time } : null;
  }
  const reset = Math.max(-Infinity, plan?.at ? Date.parse(plan.at) : -Infinity, ...moved);
  // A 24-hour window can touch one, two or three Tallinn dates across clock changes.
  const dates = [], today = tallinnDate(now);
  for (let date = tallinnDate(at - 86400000); date <= today; date = addDays(date, 1)) dates.push(date);
  const missed = dates.flatMap(date => observationRounds({ ...record, vitals }, date))
    .filter(round => !round.set && !round.notDone && Date.parse(round.at) > at - 86400000 && Date.parse(round.at) >= reset && Date.parse(round.at) < at - 1800000 && Date.parse(round.at) - 3600000 > last);
  return missed.length ? { since: missed[0].at, count: missed.length } : null;
}
// Validates one set of observations, for a planned round or (round null) unscheduled.
export function draftVitals(record, input, signs = vitalSigns) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !input.values || typeof input.values !== 'object' || Array.isArray(input.values)) throw new Error('The observations could not be read.');
  const time = parseInstant(input.time), now = Date.parse(getDemoNow());
  const child = !newsApplies(record.patient, Number.isFinite(time) ? input.time : getDemoNow());
  if (Object.keys(input.values).some(key => !['oxygen', 'consciousness', 'oxygenDevice', 'oxygenFlow', 'rhythm', 'bpSource', 'reflexes', 'clonusBeats', 'respiratoryEffort', 'capillaryRefill', 'fio2', ...neuroKeys].includes(key) && !vitalSigns.some(sign => sign.id === key))) throw new Error('Record only the listed observations.');
  const values = {};
  if (input.values.oxygen !== undefined && input.values.oxygen !== null) {
    if (typeof input.values.oxygen !== 'boolean') throw new Error('Record air or supplemental oxygen.');
    values.oxygen = input.values.oxygen;
  }
  // The device implies the NEWS2 air/oxygen answer; a contradicting answer is refused.
  const device = input.values.oxygenDevice, flow = input.values.oxygenFlow;
  if (device !== undefined && device !== null && device !== '') {
    if (!oxygenDevices.some(([code]) => code === device)) throw new Error('Choose an oxygen device from the list.');
    if (values.oxygen === (device === 'none')) throw new Error('The oxygen device and the air or oxygen answer disagree.');
    Object.assign(values, { oxygen: device !== 'none', oxygenDevice: device });
  }
  if (flow !== undefined && flow !== null && flow !== '') {
    if (!values.oxygenDevice || values.oxygenDevice === 'none') throw new Error('Choose the oxygen device for the flow rate.');
    if (typeof flow !== 'number' || !Number.isFinite(flow) || flow < 0.5 || flow > 60 || Math.abs(Math.round(flow * 10) - flow * 10) > 1e-9) throw new Error('Oxygen flow must be from 0.5 to 60 L/min, with at most one decimal place.');
    values.oxygenFlow = flow;
  }
  if (['respiratoryEffort', 'capillaryRefill', 'fio2'].some(key => input.values[key] !== undefined)) {
    if (!child) throw new Error('Bedside PEWS observations apply only under age 16.');
    const { respiratoryEffort, capillaryRefill, fio2 } = input.values;
    if (respiratoryEffort !== undefined) {
      if (!respiratoryEfforts.some(([code]) => code === respiratoryEffort)) throw new Error('Choose a respiratory effort from the list.');
      values.respiratoryEffort = respiratoryEffort;
    }
    if (capillaryRefill !== undefined) {
      if (!Number.isFinite(capillaryRefill) || capillaryRefill < 0 || capillaryRefill > 60) throw new Error('Enter capillary refill from 0 to 60 seconds.');
      values.capillaryRefill = capillaryRefill;
    }
    if (fio2 !== undefined) {
      if (!values.oxygen || !Number.isFinite(fio2) || fio2 < 21 || fio2 > 100) throw new Error('Record supplemental oxygen and FiO₂ from 21 to 100%.');
      values.fio2 = fio2;
    }
  }
  if (input.values.consciousness !== undefined && input.values.consciousness !== null && input.values.consciousness !== '') {
    if (!consciousnessLevels.some(([code]) => code === input.values.consciousness)) throw new Error('Choose a consciousness level from ACVPU.');
    values.consciousness = input.values.consciousness;
  }
  for (const [key, list, message] of [['rhythm', heartRhythms, 'Choose a heart rhythm from the list.'], ['bpSource', bpSources, 'Choose where the blood pressure was measured.'], ['reflexes', reflexGrades, 'Choose the reflexes from the list.']]) {
    const code = input.values[key];
    if (code === undefined || code === null || code === '') continue;
    if (!list.some(([id]) => id === code)) throw new Error(message);
    values[key] = code;
  }
  const clonus = input.values.clonusBeats;
  if (clonus !== undefined && clonus !== null && clonus !== '') {
    if (!Number.isInteger(clonus) || clonus < 0 || clonus > 20) throw new Error('Clonus must be a whole number of beats from 0 to 20.');
    values.clonusBeats = clonus;
  }
  const given = key => ![undefined, null, ''].includes(input.values[key]);
  const gcs = gcsComponents.filter(([key]) => given(key));
  if (gcs.length && gcs.length < 3) throw new Error('Enter all three GCS components: eye, verbal and motor.');
  for (const [key, , options] of gcs) {
    if (!options.some(([points]) => points === input.values[key])) throw new Error('Choose each GCS component from the list.');
    values[key] = input.values[key];
  }
  for (const key of ['pupilRight', 'pupilLeft'].filter(given)) {
    if (!Number.isInteger(input.values[key]) || input.values[key] < 1 || input.values[key] > 8) throw new Error('Pupil size must be a whole number from 1 to 8 mm.');
    values[key] = input.values[key];
  }
  for (const key of ['pupilReactionRight', 'pupilReactionLeft'].filter(given)) {
    if (!pupilReactionCodes.some(([code]) => code === input.values[key])) throw new Error('Choose the pupil reaction from the list.');
    values[key] = input.values[key];
  }
  // The default adult entry bounds exclude some of the highest scoring PEWS bands.
  // Preserve explicitly configured limits and the adult defaults for adults.
  for (const original of signs) {
    const sign = child && original.id === 'respiratoryRate' && original.max === 60 ? { ...original, max: 150 }
      : child && original.id === 'systolic' && original.min === 50 ? { ...original, min: 20 } : original;
    const value = input.values[sign.id];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < sign.min || value > sign.max) throw new Error(`${sign.label} must be between ${sign.min} and ${sign.max} ${sign.unit}.`);
    if (sign.decimals !== undefined && Math.abs(Math.round(value * 10 ** sign.decimals) - value * 10 ** sign.decimals) > 1e-9) throw new Error(`${sign.label} can have at most ${sign.decimals} decimal places.`);
    values[sign.id] = value;
  }
  if (!Object.keys(values).length) throw new Error('Enter at least one observation.');
  if (('systolic' in values) !== ('diastolic' in values)) throw new Error('Enter both systolic and diastolic blood pressure.');
  if (values.systolic <= values.diastolic) throw new Error('Systolic pressure must be higher than diastolic.');
  if (!Number.isFinite(time)) throw new Error('Choose a valid time.');
  if (time > now) throw new Error(`Observations cannot be recorded in the future. It is now ${tallinnMinute(now).slice(11)}.`);
  if (time < now - 12 * 3600000) throw new Error('Record observations within 12 hours of taking them.');
  let round = null;
  if (input.round !== undefined && input.round !== null) {
    const at = parseInstant(input.round);
    const planned = Number.isFinite(at) ? observationRounds(record, tallinnDate(at)).find(item => Date.parse(item.at) === at) : null;
    if (!planned) throw new Error('Choose a planned observation round.');
    if (planned.set) throw new Error('Observations for this round are already recorded.');
    if (time < at - 3600000) throw new Error('A round can be recorded from one hour before it is due.');
    round = new Date(at).toISOString();
  }
  return { patientId: record.patient.id, round, time: new Date(time).toISOString(), values };
}

export const careEventStatuses = ['Ordered', 'Result pending', 'Done', 'Cancelled'];

export function updateCareEvent(record, eventId, patch) {
  const event = record?.events?.find(item => item.id === eventId);
  if (!event || event.type !== 'procedure' || !event.editable) throw new Error('Only the current editable procedure can be modified.');
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('The procedure update could not be read.');
  if (Object.keys(patch).some(key => !['patientId', 'eventId', 'status', 'plannedAt', 'indication'].includes(key))) throw new Error('Only status, planned time, and indication can be changed.');
  if (patch.patientId !== undefined && patch.patientId !== record.patient.id) throw new Error('The procedure belongs to a different patient.');
  if (patch.eventId !== undefined && patch.eventId !== eventId) throw new Error('The procedure reference changed.');
  const status = patch.status ?? event.status;
  const plannedAt = patch.plannedAt ?? event.plannedAt;
  const indication = patch.indication ?? event.indication;
  if (!careEventStatuses.includes(status)) throw new Error('Choose an available procedure status.');
  const parts = typeof plannedAt === 'string' && plannedAt.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/);
  if (!parts) throw new Error('Choose a valid planned time with a timezone.');
  const [, year, month, date, hour, minute, second = '0', zone] = parts;
  const zoneParts = zone === 'Z' ? [0, 0] : zone.slice(1).split(':').map(Number);
  if (Number(month) < 1 || Number(month) > 12 || Number(date) < 1 || Number(date) > new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate() || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59 || zoneParts[0] > 23 || zoneParts[1] > 59 || !Number.isFinite(Date.parse(plannedAt))) throw new Error('Choose a valid planned time.');
  if (typeof indication !== 'string' || !indication.trim() || indication.length > 500) throw new Error('Enter an indication of 1 to 500 characters.');
  return { patientId: record.patient.id, eventId: event.id, status, plannedAt, indication: indication.trim() };
}

export function getCareEvents(record, orders = [], overrides = []) {
  if (!record?.patient || !Array.isArray(record.events) || !Array.isArray(orders) || !Array.isArray(overrides)) throw new Error('The patient event list could not be read.');
  const updates = new Map(overrides.filter(update => update.patientId === record.patient.id).map(update => [update.eventId, updateCareEvent(record, update.eventId, update)]));
  const recorded = record.events.map(event => {
    const update = updates.get(event.id);
    const { patientId, eventId, ...changes } = update || {};
    const status = changes.status || event.status;
    const procedureDetail = {
      Ordered: 'Procedure ordered · awaiting performance',
      'Result pending': 'Procedure performed · report not yet available',
      Done: event.result ? 'Signed procedure report available' : 'Procedure marked done · no report recorded',
      Cancelled: 'Procedure cancelled',
    };
    return {
      ...event, ...changes, patientId: record.patient.id,
      // SIM13 2C17: an operation or catheter case keeps its own detail (priority · room · case status).
      ...(event.type === 'procedure' && !event.operationId ? { detail: procedureDetail[status] } : {}),
      ...(event.tests ? { tests: [...event.tests] } : {}),
      ...(event.observationIds ? { observationIds: [...event.observationIds] } : {}),
      ...(event.type === 'laboratory' ? { requestingClinician: event.requestingClinician || record.patient.clinician } : {}),
      ...(event.noteId ? { noteKind: record.notes.find(note => note.id === event.noteId)?.kind || 'clinical' } : {}),
    };
  });
  const localOrders = orders.filter(order => order.patientId === record.patient.id && ['ordered', 'cancelled'].includes(order.status)).map(order => {
    if (!orderTestIds(order).length) throw new Error('The event references an unknown laboratory panel.');
    return {
      id: `order-${order.id}`, orderId: order.id, patientId: record.patient.id,
      // null: not linked to a visit yet. Older orders without the field belong to the seeded current stay.
      encounterId: order.encounterId === undefined ? 'current' : order.encounterId, time: order.createdAt, plannedAt: order.scheduledAt,
      label: order.label, type: 'laboratory', status: order.status === 'cancelled' ? 'Cancelled' : 'Ordered',
      detail: order.status === 'cancelled' ? 'Cancelled demo lab order' : 'Confirmed demo lab order · collection pending',
      panelId: order.panelId, testIds: [...orderTestIds(order)], tests: [...order.tests], specimen: order.specimen,
      indication: order.indication || '',
      requestingClinician: order.requester || record.patient.clinician, priority: order.priority,
    };
  });
  return [...recorded, ...localOrders].sort((a, b) => Date.parse(b.time) - Date.parse(a.time) || a.id.localeCompare(b.id));
}

// Work acknowledgements and referrals; completing one does not create clinical documentation.
export const workTasks = [
  { id: 'TASK-CONSULT-MAYA', patientId: 'DEMO-2048', assignedTo: 'demo-andres', kind: 'consultation', label: 'Review consultation request', body: 'Review the consultation request and coordinate the next patient review.', status: 'open', createdAt: '2026-12-04T08:30:00+02:00', dueAt: '2026-12-04T11:00:00+02:00', version: 1 },
  { id: 'TASK-REVIEW-LEO', patientId: 'DEMO-2051', assignedTo: 'demo-rasmus', kind: 'review', label: 'Review observation results', body: 'Review the recorded observations before the ward round.', status: 'open', createdAt: '2026-12-04T08:00:00+02:00', dueAt: '2026-12-04T10:45:00+02:00', version: 1 },
  { id: 'TASK-REVIEW-MAYA', patientId: 'DEMO-2048', assignedTo: 'demo-kai', kind: 'review', label: 'Prepare documentation review', body: 'Review the existing documentation with the supervising clinician.', status: 'open', createdAt: '2026-12-04T09:00:00+02:00', dueAt: '2026-12-04T12:00:00+02:00', version: 1 },
  { id: 'TASK-CONSULT-NORA', patientId: 'DEMO-2062', assignedTo: 'demo-eleri', kind: 'consultation', label: 'Review follow-up request', body: 'Review the follow-up request ahead of the scheduled visit.', status: 'open', createdAt: '2026-12-04T08:30:00+02:00', dueAt: '2026-12-04T11:30:00+02:00', version: 1 },
  { id: 'TASK-PHYSIO-MAYA', patientId: 'DEMO-2048', assignedTo: 'demo-katrin', kind: 'physiotherapy', label: 'Mobility assessment', body: 'Review the mobility referral and assess readiness for discharge planning.', status: 'open', createdAt: '2026-12-04T08:45:00+02:00', dueAt: '2026-12-04T13:00:00+02:00', version: 1 },
];

export const schedule = [
  { id: 'visit-maya', time: '2026-12-04T09:15:00+02:00', patientId: patient.id, patientName: patient.name, type: 'Ward review', status: 'Completed', setting: 'Inpatient', location: 'Ward 4B · Bed 12' },
  { id: 'visit-leo', time: '2026-12-04T10:45:00+02:00', patientId: wardPatient.id, patientName: wardPatient.name, type: 'Ward review', status: 'Upcoming', setting: 'Inpatient', location: 'Ward 4B · Bed 14' },
  { id: 'visit-nora', time: '2026-12-04T11:30:00+02:00', patientId: outpatient.id, patientName: outpatient.name, type: 'Laboratory follow-up', status: 'Expected', setting: 'Outpatient', location: 'Internal medicine · Consultation 2' },
];

const orderHelp = 'Try “order liver panel tomorrow morning”, “order renal panel now”, “order full blood count”, or “order CRP”. Only one panel and one collection time are supported per request.';
const unknownHelp = 'This prototype recognises a small set of commands. Try “show liver results”, “compare with previous admission”, or “help”.';
const rangeHelp = 'Supported ranges are this admission, the last 24 hours, 7 days, 30 days, or the past year. Choose one range.';
const durationRanges = {
  '24 hour': '24h', '24 hr': '24h', '24 h': '24h', '1 day': '24h', '1 d': '24h',
  '7 day': '7d', '7 d': '7d', '1 week': '7d', '30 day': '30d', '30 d': '30d',
  '1 month': '30d', '12 month': 'year', '1 year': 'year', '1 y': 'year',
};

export function parseCommand(input) {
  if (typeof input !== 'string' || input.trim().length > 300) return { type: 'unknown', message: unknownHelp };
  const text = input.toLowerCase().replace(/[“”‘’]/g, "'").replace(/[.!?]+$/, '').replace(/\s+/g, ' ').trim();
  if (!text || /^(help|commands|what can (?:i|you) do|show commands)$/.test(text)) return { type: 'help' };
  // SIM12 2N11: the patient safety incident report is reachable from the command bar.
  if (/^(?:please )?(?:report|record|file|open)(?: an?| the)? (?:incident|adverse event|near miss|patient safety incident)(?: report)?$|^incident(?: report)?$/.test(text)) return { type: 'incident' };

  if (/\b(order|request|arrange|prescribe|book)\b/.test(text)) {
    if (/\b(not|never|cancel|stop|without|avoid)\b|\bdon't\b/.test(text)) return { type: 'clarify', message: 'No order prepared. Negated or cancellation requests need direct review; use the order list to review existing orders.' };
    if (/^(?:please )?prescribe\b/.test(text)) {
      const drug = formulary.find(item => text.includes(item.name.toLowerCase()) || text.includes(item.id));
      return { type: 'prescribe', ...(drug ? { drugId: drug.id } : {}) };
    }
    const request = text.match(/^(?:please )?(?:can you )?(?:please )?(?:order|request|arrange)(?: an?| the)? (.+)$/);
    if (!request) return { type: 'clarify', message: orderHelp };
    const match = request[1].match(/^(?:(urgent|routine|stat) )?(liver(?: function)? (?:panel|tests?)|lfts?|renal(?: function)? (?:panel|tests?)|kidney(?: function)? (?:panel|tests?)|full blood count|complete blood count|fbc|cbc|c-reactive protein|crp|capillary (?:blood )?glucose|cbg|bm|blood sugar|poc glucose|bedside glucose)(.*)$/);
    if (!match) return { type: 'clarify', message: orderHelp };
    const [, prefixPriority, name, suffix] = match;
    const modifiers = suffix.trim();
    const suffixMatch = modifiers.match(/^(?:(now|today|tomorrow(?: morning)?)(?: (urgent|routine|stat))?|(urgent|routine|stat)(?: (now|today|tomorrow(?: morning)?))?)?$/);
    if (!suffixMatch) return { type: 'clarify', message: 'No order prepared: I could not match the entire request. Repeating orders, extra tests, and custom collection times need separate review. ' + orderHelp };
    const suffixPriority = suffixMatch[2] || suffixMatch[3];
    if (prefixPriority && suffixPriority && (prefixPriority === 'routine') !== (suffixPriority === 'routine')) return { type: 'clarify', message: 'No order prepared. Please choose either routine or urgent priority.' };
    const timingText = suffixMatch[1] || suffixMatch[4] || 'now';
    const panelId = /^(liver|lft)/.test(name) ? 'liver' : /^(renal|kidney)/.test(name) ? 'renal' : /^(full|complete|fbc|cbc)/.test(name) ? 'fbc' : 'crp';
    // F83: the bedside capillary glucose is a single point-of-care test, not a panel.
    const target = /^(capillary|cbg|bm|blood sugar|poc|bedside)/.test(name) ? { testIds: ['pocglucose'] } : { panelId };
    return { type: 'order', ...target, timing: timingText.startsWith('tomorrow') ? 'tomorrow' : 'now', priority: /^(urgent|stat)$/.test(prefixPriority || suffixPriority || '') ? 'urgent' : 'routine' };
  }

  if (/\b(no|not|never|without|avoid|except|excluding|cannot)\b|\b(?:don'?t|can'?t|won'?t)\b/.test(text)) return { type: 'clarify', message: 'No view changed. Negated requests and exclusions are not supported; choose a view using the visible controls or enter one positive command.' };

  if (/\b(compare|comparison)\b/.test(text)) {
    if (/\b(stop|hide|close|clear|exit|disable|remove|cancel|off)\b/.test(text)) return { type: 'compare', enabled: false };
    if (/\b(previous|prior|last|september)\b/.test(text)) return { type: 'compare', enabled: true };
    return { type: 'clarify', message: 'Try “compare with previous admission” to align the current and September encounters by admission day.' };
  }

  if (/\b(stop|hide|close|clear|exit|disable|remove|cancel)\b/.test(text)) return { type: 'clarify', message: 'No view changed. Use the visible controls to close or change a view.' };

  if (/\b(changed?|changes)\b/.test(text)) {
    if (/\d|\b(years?|months?|weeks?|hours?|days?|today|tomorrow)\b/.test(text)) return { type: 'clarify', message: 'The changes view compares the latest result with the latest sample from yesterday. Use Laboratory for other date ranges.' };
    return { type: 'view', view: 'changes' };
  }
  if (/\b(imaging|radiology|scans?|ultrasound|radiographs?)\b/.test(text)) return { type: 'view', view: 'imaging' };
  if (/\b(overview|patient care|patient summary)\b/.test(text) || /^(?:(?:show|list|open|view) )?(?:(?:the|my|patient|previous|past|all) )?(?:events?|visits?|encounters?|hospitali[sz]ations?)(?: history)?$/.test(text)) return { type: 'view', view: 'overview' };
  if (/\binteractions?\b/.test(text)) return { type: 'clarify', message: 'Interaction checks run when a medicine is prescribed or verified and are shown with each prescription. Try “show medications”.' };
  if (/\b(medications?|medicines?|meds)\b/.test(text)) return { type: 'view', view: 'medications' };
  if (/\b(physiotherapy|physio)\b/.test(text) && /\b(notes?|documentation|documents?)\b/.test(text)) return { type: 'view', view: 'physiotherapy' };
  if (/\bconsultation\b/.test(text) && /\b(notes?|documentation|documents?)\b/.test(text)) return { type: 'view', view: 'consultation' };
  if (/^(?:(?:show|list|open|view) )?(?:(?:the|all|patient) )?(?:documentation|documents?)$/.test(text)) return { type: 'view', view: 'documentation' };
  if (/\b(nursing|nurse)\b/.test(text) && /\b(notes?|documentation)\b/.test(text)) return { type: 'view', view: 'nursing' };
  if (/\b(notes?|documentation)\b/.test(text)) return { type: 'view', view: 'notes' };

  if (/\b(liver|renal|kidney|labs?|laboratory|results?|bloods?|alt|ast|bilirubin|creatinine|sodium|crp)\b/.test(text)) {
    const temporalText = text.replace(/\b(?:from|since|during) (?:(?:this|current) )?(?:admission|visit|encounter)\b/g, 'admission');
    if (/\b(yesterday|tomorrow|next|between|before|after|until|since|from|on|previous|prior|half|quarter|january|february|march|april|may|june|july|august|september|october|november|december)\b|\b\d{4}\b|\bthis (?:week|month|year)\b/.test(temporalText)) return { type: 'clarify', message: rangeHelp };
    const ranges = new Set();
    let remainingRangeText = text;
    for (const [phrase, amount, unit] of text.matchAll(/\b(\d+)\s*(hours?|hrs?|h|days?|d|weeks?|months?|years?|y)\b/g)) {
      const range = durationRanges[`${Number(amount)} ${unit.replace(/s$/, '')}`];
      if (!range) return { type: 'clarify', message: rangeHelp };
      ranges.add(range);
      remainingRangeText = remainingRangeText.replace(phrase, '');
    }
    remainingRangeText = remainingRangeText.replace(/\b(?:(?:last|past)|one|a) (year|month|week)\b/g, (_, unit) => {
      ranges.add(({ year: 'year', month: '30d', week: '7d' })[unit]);
      return '';
    });
    if (/\b(hours?|hrs?|days?|weeks?|months?|years?)\b/.test(remainingRangeText)) return { type: 'clarify', message: rangeHelp };
    for (const [pattern, range] of [[/\btoday\b/, '24h'], [/\b(admission|visit|encounter)\b/, 'admission']]) {
      if (pattern.test(remainingRangeText)) ranges.add(range);
    }
    if (ranges.size > 1) return { type: 'clarify', message: rangeHelp };
    const range = [...ranges][0];
    const view = /\b(liver|alt|ast|bilirubin)\b/.test(text) ? 'liver' : /\b(renal|kidney|creatinine|sodium)\b/.test(text) ? 'renal' : 'all';
    return { type: 'view', view, ...(range ? { range } : {}) };
  }
  return { type: 'unknown', message: unknownHelp };
}

// Seeded patients, or registered ones (W1/W7, e.g. emergency arrivals); the API checks that a registered record exists.
const orderablePatient = id => patientRecords.some(record => record.patient.id === id) || /^REG-(?:\d{6}|[1-9]\d{6,14})$/.test(id);
export function draftOrder(command, patientId = command?.patientId || patient.id) {
  const requested = Array.isArray(command?.testIds) ? command.testIds : panels.find(panel => panel.id === command?.panelId)?.testIds;
  if (!requested) throw new Error('Choose a panel from the demo catalog.');
  if (!requested.length) throw new Error('Choose at least one test.');
  if (requested.length > 60 || requested.some(id => typeof id !== 'string' || !Object.hasOwn(tests, id) || referenceOnlyLab(id))) throw new Error('Choose tests from the demo catalog.');
  const testIds = selectedTestIds(requested);
  if (testIds.length > 60) throw new Error('Choose tests from the demo catalog.');
  if (testIds.length > 1 && testIds.some(id => tests[id].report) && !testIds.every(id => tests[id].group === 'immunology') && testIds.join() !== fluPcr.testIds.join()) throw new Error('Order each culture, Gram stain or pathology specimen as a separate order: keep one of them in this order.');
  // D2: a general culture names its specimen material; ID8/RK5: a blood culture order may take 2 to 4 sets drawn together.
  const material = command.material, sets = command.sets;
  const gas = isGasOrder(testIds);
  if (gas && material !== undefined && !gasMaterials.includes(material)) throw new Error('Choose arterial, venous or capillary blood for the blood gas.');
  if (!gas && material !== undefined && !(testIds.join() === 'culture' && cultureMaterials.includes(material))) throw new Error('Choose the specimen material of the culture from the list.');
  if (sets !== undefined && (testIds.join() !== 'bloodculture' || ![1, 2, 3, 4].includes(sets))) throw new Error('Choose 1 to 4 blood culture sets.');
  if (testIds.length > 1 && testIds.some(id => tests[id].poc)) throw new Error('Order a bedside test as a separate order.');
  // SIM16: a blood gas measured on the ward analyser; the nurse records the panel at the bedside (lab-results.js draftPocResult).
  if (command.pointOfCare !== undefined && (command.pointOfCare !== true || !gas)) throw new Error('Only a blood gas can be measured on the ward analyser.');
  const panel = panels.find(item => item.testIds.length === testIds.length && item.testIds.every(id => testIds.includes(id)));
  if (!orderablePatient(patientId)) throw new Error('Choose a known demo patient.');
  if (!['now', 'tomorrow', 'scheduled'].includes(command.timing)) throw new Error('Choose a collection time.');
  let scheduledAt = command.timing === 'tomorrow' ? tomorrowMorning() : getDemoNow();
  if (command.timing === 'scheduled') {
    const time = typeof command.scheduledAt === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(command.scheduledAt) ? Date.parse(command.scheduledAt) : NaN;
    if (!Number.isFinite(time)) throw new Error('Choose a valid collection time.');
    if (time < Date.parse(getDemoNow())) throw new Error('A collection time cannot be in the past.');
    if (time > Date.parse(getDemoNow()) + 30 * 86400000) throw new Error('Choose a collection time within the next 30 days.');
    scheduledAt = new Date(time).toISOString();
  }
  if (!['routine', 'urgent'].includes(command.priority)) throw new Error('Choose routine or urgent priority.');
  if (command.indication !== undefined && (typeof command.indication !== 'string' || command.indication.length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(command.indication))) throw new Error('Enter an indication of up to 1000 characters.');
  // Cito for single tests (or tubes) of a routine order: the specimen is collected and processed as urgent.
  const cito = command.urgentTestIds ?? [];
  if (!Array.isArray(cito) || cito.some(id => !testIds.includes(id)) || new Set(cito).size !== cito.length) throw new Error('Mark only ordered tests as cito.');
  const urgentTestIds = command.priority === 'urgent' ? [] : testIds.filter(id => cito.includes(id) ||
    (bloodCountFor(id) && cito.some(bloodCountFor)) || (renalPair.testIds.includes(id) && cito.some(value => renalPair.testIds.includes(value))));
  let surgicalSpecimen;
  if (command.surgicalSpecimen !== undefined) {
    const item = command.surgicalSpecimen;
    // A theatre specimen goes to pathology, or to microbiology for culture.
    if (testIds.length !== 1 || !(tests[testIds[0]].group === 'pathology' || testIds[0] === 'culture') || !item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(key => !['site', 'side', 'container', 'material'].includes(key)) || !['Left', 'Right', 'Bilateral', 'Not applicable'].includes(item.side) || ['site', 'container', 'material'].some(key => typeof item[key] !== 'string' || !item[key].trim() || item[key].length > 120)) throw new Error('Enter a labelled pathology specimen with site, side, container and material.');
    surgicalSpecimen = { ...item, site: item.site.trim(), container: item.container.trim(), material: item.material.trim() };
  }
  // SIM13 4R1: an order whose every test is cito is an urgent order, so it is not shown as routine.
  const allCito = urgentTestIds.length === testIds.length;
  return {
    ...(surgicalSpecimen ? { surgicalSpecimen } : {}),
    ...(panel ? { panelId: panel.id } : {}), testIds, labRoute: labRouteFor(testIds[0]), label: orderLabel(testIds), tests: testLabels(testIds), specimen: gas && material ? `${material} · blood gas syringe` : material || specimenFor(testIds),
    ...(material ? { material } : {}), ...(sets > 1 ? { sets, specimen: `${specimenFor(testIds)} · ${sets} sets` } : {}), ...(command.pointOfCare ? { pointOfCare: true } : {}),
    timing: command.timing, scheduledAt, indication: (command.indication || '').trim(),
    priority: allCito ? 'urgent' : command.priority, ...(urgentTestIds.length && !allCito ? { urgentTestIds } : {}), patientId, encounterId: 'current', status: 'draft', createdAt: getDemoNow(),
  };
}

// SIM12 1D13: cultures, stains, pathology, group and screen and bedside tests keep one order each (own sample label and
// result); chosen together in one dialog they become one order each, the other tests one order. The material goes to the
// general culture (or the blood gas), the sets to the blood culture.
export function splitOrderCommand(command) {
  // Do not silently drop unknown IDs or bypass the order size limit by splitting the request.
  if (!Array.isArray(command?.testIds) || command.testIds.length > 60 || command.testIds.some(id => typeof id !== 'string' || !Object.hasOwn(tests, id))) return [command];
  const ids = selectedTestIds(command.testIds);
  const screens = ids.filter(id => tests[id].group === 'immunology');
  const alone = ids.filter(id => !screens.includes(id) && (tests[id].report || tests[id].poc));
  // SIM14 1O4: a test with its own specimen (e.g. a urine PCR beside blood tests) gets its own order and label.
  // A gas syringe needs its own material and label, whether it goes to the laboratory or the ward analyser.
  const rest = Map.groupBy(ids.filter(id => !screens.includes(id) && !alone.includes(id)), id => isGasOrder([id]) ? 'gas' : tests[id].specimen || '').values();
  const groups = [...rest, screens, ...Map.groupBy(alone, id => panelForAnalyte(id)?.id || id).values()].filter(group => group.length);
  if (groups.length < 2) return [command];
  const { material, gasMaterial, sets, urgentTestIds, pointOfCare, ...base } = command;
  const hasCulture = ids.includes('culture'), hasGas = groups.some(isGasOrder);
  // A combined gas and culture request has two independent specimen selectors. Never discard an invalid field while splitting.
  if ((gasMaterial !== undefined && !(hasGas && hasCulture)) || (material !== undefined && !hasCulture && !hasGas)
    || (sets !== undefined && !ids.includes('bloodculture')) || (pointOfCare !== undefined && !hasGas)
    || (Array.isArray(urgentTestIds) && urgentTestIds.some(id => !ids.includes(id)))) return [command];
  const gasSource = hasCulture ? gasMaterial : material;
  return groups.map(testIds => ({ ...base, testIds,
    ...(material !== undefined && testIds.join() === 'culture' ? { material } : {}),
    ...(gasSource !== undefined && isGasOrder(testIds) ? { material: gasSource } : {}),
    ...(pointOfCare !== undefined && isGasOrder(testIds) ? { pointOfCare } : {}),
    ...(sets !== undefined && testIds.join() === 'bloodculture' ? { sets } : {}),
    ...(Array.isArray(urgentTestIds) ? { urgentTestIds: urgentTestIds.filter(id => testIds.includes(id)) } : urgentTestIds !== undefined ? { urgentTestIds } : {}) }));
}

export function confirmOrder(draft, existingOrders = []) {
  if (!draft || !orderablePatient(draft.patientId)) throw new Error('The order does not belong to a known demo patient.');
  if (!Array.isArray(existingOrders)) throw new Error('The order list could not be read.');
  const validated = draftOrder(draft);
  // "Now" is resolved again at confirmation. The live clock has advanced since the last selection.
  if (draft.timing !== 'now' && draft.scheduledAt !== validated.scheduledAt) throw new Error('Collection time changed. Review the order draft again.');
  if (existingOrders.some(order => order.patientId === validated.patientId && Date.parse(order.scheduledAt) === Date.parse(validated.scheduledAt) && order.status === 'ordered' && !(validated.surgicalSpecimen && order.surgicalSpecimen && validated.surgicalSpecimen.container !== order.surgicalSpecimen.container) && orderTestIds(order).some(id => validated.testIds.includes(id) && !tests[id].micro))) throw new Error('A selected test is already ordered for that collection time.');
  let sequence = 1;
  const ids = new Set(existingOrders.map(order => order.id));
  while (ids.has(`ORD-${String(sequence).padStart(4, '0')}`)) sequence++;
  return { ...validated, id: `ORD-${String(sequence).padStart(4, '0')}`, status: 'ordered' };
}

// Add-on tests on a specimen already collected: the same tubes, no pathology, culture or bedside test, within the
// demo stability window (24 h; an arterial blood gas 1 h). Returns the order's new tests.
export function addOnTests(order, testIds, collectedAt, now = getDemoNow()) {
  const current = orderTestIds(order);
  if (!Array.isArray(testIds) || !testIds.length || testIds.some(id => typeof id !== 'string' || !Object.hasOwn(tests, id) || referenceOnlyLab(id) || current.includes(id))) throw new Error('Choose tests that are not yet on the order.');
  const all = selectedTestIds([...current, ...testIds]);
  if (all.some(id => tests[id].report || tests[id].poc) || specimenFor(all) !== specimenFor(current)) throw new Error('These tests need another specimen. Order a new collection.');
  const hours = all.some(id => tests[id].group === 'gas') ? 1 : 24;
  if (!collectedAt || Date.parse(now) - Date.parse(collectedAt) > hours * 3600000) throw new Error('The specimen is past its stability window. Order a new collection.');
  return { testIds: all, label: orderLabel(all), tests: testLabels(all), panelId: undefined };
}

// A repeat becomes one order per collection, so each one is collected, resulted and cancelled on its own.
// SIM12 1W7/2R15: hourly to 4-hourly capillary glucose monitoring (up to 24 collections).
export const repeatIntervals = [1, 2, 4, 6, 8, 12, 24];
// "meals": four times a day before meals and at night, at fixed clock times, for up to seven days.
export const mealTimes = ['07:30', '11:30', '17:30', '21:30'];
export function draftOrderSeries(command, patientId = command?.patientId || patient.id) {
  const first = draftOrder(command, patientId), repeat = command?.repeat, meals = repeat?.every === 'meals';
  if (repeat === undefined || repeat === null) return [first];
  if (typeof repeat !== 'object' || Array.isArray(repeat) || Object.keys(repeat).some(key => !['every', 'count'].includes(key)) || !(meals || repeatIntervals.includes(repeat.every)) || !Number.isInteger(repeat.count) || repeat.count < 2 || repeat.count > (meals ? 28 : repeat.every < 6 ? 24 : 14)) throw new Error('Choose a repeat of 2 to 14 collections every 6 to 24 hours, 2 to 24 every 1 to 4 hours, or 2 to 28 before meals and at night.');
  // Daily repeats keep the wall-clock time; shorter intervals count hours; meal times start at the first one not before the chosen time.
  const [day, clock] = tallinnMinute(first.scheduledAt).split('T'), start = Date.parse(first.scheduledAt);
  const slots = meals ? Array.from({ length: 8 }, (_, offset) => mealTimes.map(time => tallinnTimeToISO(`${addDays(day, offset)}T${time}`))).flat().filter(time => Date.parse(time) >= start) : [];
  const at = index => meals ? slots[index] : repeat.every === 24 ? tallinnTimeToISO(`${addDays(day, index)}T${clock}`) : new Date(start + index * repeat.every * 3600000).toISOString();
  return Array.from({ length: repeat.count }, (_, index) => ({ ...(index || meals ? draftOrder({ ...command, timing: 'scheduled', scheduledAt: at(index) }, patientId) : first), repeat: { every: repeat.every, count: repeat.count } }));
}
// Confirms every collection of a series against existing orders and the earlier ones in the same series.
export function confirmOrderSeries(drafts, existingOrders = []) {
  const confirmed = [];
  for (const draft of drafts) confirmed.push({ ...confirmOrder(draft, [...existingOrders, ...confirmed]), ...(draft.repeat ? { repeat: draft.repeat } : {}) });
  return confirmed;
}

// Without a type: the current stay first (admission, then emergency visit), so a clinic visit left open does not take over (N11).
export const activeEncounter = (record, type = null) => {
  const open = record.encounters.filter(item => item.status === 'Active' && (!type || item.type === type));
  return open.find(item => item.type === 'Inpatient') || open.find(item => item.type === 'Emergency') || open[0] || null;
};
