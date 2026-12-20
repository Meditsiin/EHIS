import { rfk } from './catalogue-data.js';
// R8 Specialty records: nutrition, obstetrics, dialysis, organ donation, psychiatry, clinical studies, screening and telemedicine.
// Every record is a form from `kinds` below; the browser and the API share these checks, and the API repeats them.
import { getDemoNow, tallinnDate, tallinnMinute, tallinnTimeToISO, searchFormulary, tests } from './model.js';
import { staff } from './care-teams.js';
import { isNurse, isCareAssistant, releasesRecords } from './permissions.js';
import { departments } from './wards.js';
import { parsePersonalCode } from './adt.js';
import { recordText } from './i18n.js';
import { searchRows } from './reference-search.js';
import { releasedStatuses } from './lab-results.js';
import { gestation } from './perinatal.js';
import { rrtPlans, dialysisMethods, accessTypes, accessTechniques, accessChanges, accessComplications, peritonitisEpisodes, followingEpisodes, peritonitisOutcomes, plannedFollowUp, nephrologyVisitWithin, predialysisCandidate, followUpState, krtEvents, krtPaused } from './nephrology.js';

// Messages carry their values in English; ehr/i18n.js translates them through the matching {placeholder} template.
const fail = (status, message, params = {}) => { throw Object.assign(new Error(message.replace(/\{(\w+)\}/g, (match, name) => params[name] ?? match)), { status }); };
const day = 86400000;
export const addDays = (date, days) => new Date(Date.parse(date + 'T12:00:00Z') + days * day).toISOString().slice(0, 10);
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T12:00:00Z')) && new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value;
const unsafe = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

// Editable catalogues (kept on Reset demo); labels are demo products, not real brands.
export const seedCatalogues = {
  menus: [
    { id: 'standard', label: 'Standard menu', kcalPerDay: 2000 }, { id: 'diabetic', label: 'Diabetic menu', kcalPerDay: 1800 },
    { id: 'gluten-free', label: 'Gluten-free menu', kcalPerDay: 2000 }, { id: 'lactose-free', label: 'Lactose-free menu', kcalPerDay: 2000 },
    { id: 'low-fat', label: 'Low-fat menu', kcalPerDay: 1800 }, { id: 'low-salt', label: 'Low-salt menu', kcalPerDay: 2000 },
    { id: 'soft', label: 'Soft (puréed) menu', kcalPerDay: 1900 }, { id: 'renal', label: 'Renal menu', kcalPerDay: 2000 },
    { id: 'vegetarian', label: 'Vegetarian menu', kcalPerDay: 2000 },
  ],
  enteral: [
    { id: 'en-standard', label: 'Enteral standard 1.0 kcal/mL', kcalPerMl: 1, proteinPerMl: 0.04 },
    { id: 'en-energy', label: 'Enteral high-energy 1.5 kcal/mL', kcalPerMl: 1.5, proteinPerMl: 0.06 },
    { id: 'en-peptide', label: 'Enteral peptide-based 1.0 kcal/mL', kcalPerMl: 1, proteinPerMl: 0.04 },
    { id: 'ons-compact', label: 'Oral supplement drink 2.4 kcal/mL', kcalPerMl: 2.4, proteinPerMl: 0.096 },
  ],
  parenteral: [
    { id: 'pn-peripheral', label: 'Parenteral three-chamber bag, peripheral 0.7 kcal/mL', kcalPerMl: 0.7, proteinPerMl: 0.032 },
    { id: 'pn-central', label: 'Parenteral three-chamber bag, central 1.1 kcal/mL', kcalPerMl: 1.1, proteinPerMl: 0.05 },
  ],
  // Addressees of involuntary-treatment notices.
  courts: [{ id: 'harju', label: 'Harju County Court (demo)' }, { id: 'tartu', label: 'Tartu County Court (demo)' }],
};
export const catalogueFields = {
  menus: [['label', 'Name', 'text'], ['kcalPerDay', 'Energy per day (kcal)', 'number', 500, 4000]],
  enteral: [['label', 'Name', 'text'], ['kcalPerMl', 'Energy (kcal/mL)', 'number', 0.1, 5], ['proteinPerMl', 'Protein (g/mL)', 'number', 0, 1]],
  parenteral: [['label', 'Name', 'text'], ['kcalPerMl', 'Energy (kcal/mL)', 'number', 0.1, 5], ['proteinPerMl', 'Protein (g/mL)', 'number', 0, 1]],
  courts: [['label', 'Name', 'text']],
};
export const catalogueTitles = { menus: 'Menus', enteral: 'Enteral products', parenteral: 'Parenteral products', courts: 'Courts (notice addressees)' };
// Validates an edited catalogue; new rows get an id from their position.
export function checkCatalogue(key, items) {
  const columns = catalogueFields[key];
  if (!columns) fail(404, 'The catalogue was not found.');
  if (!Array.isArray(items) || !items.length || items.length > 60) fail(400, 'A catalogue holds 1 to 60 entries.');
  const result = items.map((item, index) => {
    if (!item || typeof item !== 'object' || Object.keys(item).some(name => name !== 'id' && !columns.some(([column]) => column === name))) fail(400, 'The request contains an unsupported field.');
    const row = { id: typeof item.id === 'string' && /^[\w-]{1,40}$/.test(item.id) ? item.id : `${key}-${index + 1}` };
    for (const [column, label, type, min, max] of columns) {
      const value = item[column];
      if (type === 'text' && (typeof value !== 'string' || !value.trim() || value.length > 120 || unsafe.test(value))) fail(400, 'Enter “{field}” in entry {number}.', { field: label, number: index + 1 });
      if (type === 'number' && (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)) fail(400, 'Enter “{field}” in entry {number}.', { field: label, number: index + 1 });
      row[column] = type === 'text' ? value.trim() : value;
    }
    return row;
  });
  if (new Set(result.map(row => row.label.toLocaleLowerCase())).size !== result.length) fail(400, 'Each entry can be listed once.');
  if (new Set(result.map(row => row.id)).size !== result.length) fail(400, 'Each entry can be listed once.');
  return result;
}
export const canEditCatalogues = user => user?.admin === true || Boolean(user?.headOf);

// Dietary restrictions (structured, from a fixed catalogue) and the menu each one orders automatically.
export const restrictions = [
  ['nbm', 'Nil by mouth', null], ['diabetic', 'Diabetic', 'diabetic'], ['gluten', 'Gluten-free', 'gluten-free'], ['lactose', 'Lactose-free', 'lactose-free'],
  ['low-fat', 'Low-fat', 'low-fat'], ['low-salt', 'Low-salt', 'low-salt'], ['soft', 'Soft or puréed texture', 'soft'], ['renal', 'Renal (low potassium)', 'renal'], ['vegetarian', 'Vegetarian', 'vegetarian'],
];
export const meals = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner']];
// SIM16: IDDSI texture-modified food and thickened drink levels, set by the speech therapist or dietitian.
export const iddsiFood = { 3: 'IDDSI 3 Liquidised', 4: 'IDDSI 4 Puréed', 5: 'IDDSI 5 Minced and moist', 6: 'IDDSI 6 Soft and bite-sized', 7: 'IDDSI 7 Regular' };
export const iddsiDrink = { 0: 'IDDSI 0 Thin', 1: 'IDDSI 1 Slightly thick', 2: 'IDDSI 2 Mildly thick', 3: 'IDDSI 3 Moderately thick', 4: 'IDDSI 4 Extremely thick' };
// Every restriction with a menu in the catalogue counts (diabetic + gluten-free gives both menus); null means no meal.
export function automaticMenu(restrictionIds, menus) {
  if (restrictionIds.includes('nbm')) return null;
  const ids = restrictions.filter(([id, , menu]) => restrictionIds.includes(id) && menus.some(item => item.id === menu)).map(rule => rule[2]);
  return ids.length ? ids : ['standard'];
}

// Clinical studies (fictional), with inclusion and exclusion criteria used by the candidate search.
export const studies = [
  { id: 'HEART-EE', label: 'HEART-EE: SGLT2 inhibitor in hypertensive heart and kidney disease (demo)', sponsor: 'Nordic Cardiorenal Trials (demo)', payerId: 'payer-heart-ee', investigatorId: 'demo-eleri', teamIds: ['demo-eleri', 'demo-piret'], contact: '+000 5550 0900', from: '2026-01-01', to: '2028-12-31', arms: ['Study drug', 'Placebo', 'Blinded'], studyDrug: 'HEART-EE study drug 10 mg or placebo, once daily',
    prohibitedDrugIds: ['ibuprofen'], // Fictional protocol restriction for the study workflow demonstration.
    criteria: { ageMin: 50, ageMax: 85, sex: '', include: ['I10', 'I50'], exclude: ['N18.5'], testId: 'egfr', operator: '>=', value: 30 },
    visits: [[0, 'Baseline visit'], [14, 'Week 2 visit'], [28, 'Week 4 visit'], [90, 'Month 3 visit']] },
  { id: 'LIVER-EE', label: 'LIVER-EE: biliary disease outcomes registry study (demo)', sponsor: 'EHIS research unit (demo)', payerId: 'payer-liver-ee', investigatorId: 'demo-siim', teamIds: ['demo-siim', 'demo-rasmus'], contact: '+000 5550 0910', from: '2026-03-01', to: '2027-12-31', arms: ['Observational'], studyDrug: null,
    criteria: { ageMin: 18, ageMax: 80, sex: '', include: ['K80', 'K81', 'R74'], exclude: [], testId: 'alt', operator: '>', value: 35 },
    visits: [[0, 'Baseline visit'], [30, 'Month 1 visit'], [180, 'Month 6 visit']] },
];
export const study = id => studies.find(item => item.id === id);

// Screening programmes with the eligible sex, age and interval (a mock of the national invitation rules).
export const programmes = [
  { id: 'cervical', label: 'Cervical cancer screening', sex: 'Female', ageMin: 30, ageMax: 65, years: 5 },
  { id: 'breast', label: 'Breast cancer screening', sex: 'Female', ageMin: 50, ageMax: 69, years: 2 },
  { id: 'colorectal', label: 'Colorectal cancer screening', sex: '', ageMin: 60, ageMax: 69, years: 2 },
];

const f = (key, label, type, extra = {}) => ({ key, label, type, ...extra });
const feedingPlan = f('feedingPlan', 'Infant feeding plan', 'select', { options: ['Breastfeeding', 'Expressing for the neonatal unit', 'Formula', 'Mixed'] });
export const ctgLabels = { Normal: 'Normal CTG', Suspicious: 'Suspicious CTG', Pathological: 'Pathological CTG' };
// SIM14 1M1: a CTG is an entry of the open labour record, else of the pregnancy record; its baseline is the fetal heart rate field.
// SIM14 2N8: the trace's duration, from the entry time (its start).
const ctgFields = [f('ctgMinutes', 'CTG duration (min)', 'number', { min: 10, max: 240, integer: true, ctg: true }), f('ctgVariability', 'Variability', 'select', { options: ['<5 bpm', '5–25 bpm', '>25 bpm'], ctg: true }), f('ctgAccelerations', 'Accelerations', 'select', { options: ['Yes', 'No'], ctg: true }),
  f('ctgDecelerations', 'Decelerations', 'select', { options: ['None', 'Early', 'Variable', 'Late', 'Prolonged'], ctg: true }), f('ctgCategory', 'CTG category (FIGO)', 'select', { options: ['Normal', 'Suspicious', 'Pathological'], labels: ctgLabels, ctg: true })];
const yesNo = ['Yes', 'No'];
const hearingResults = ['Pass', 'Refer (repeat the test)'];
export const caesareanCategories = { 1: 'Category 1: immediate threat to the life of the woman or fetus', 2: 'Category 2: maternal or fetal compromise, not immediately life-threatening', 3: 'Category 3: no compromise, early birth needed', 4: 'Category 4: at a time to suit the woman and the team' };
const bloodGroups = ['O', 'A', 'B', 'AB'];
const serology = ['Negative', 'Positive', 'Pending'];
export const organs = ['Kidneys', 'Liver', 'Heart', 'Lungs', 'Pancreas', 'Corneas', 'Tissues'];
export const brainDeathTests = ['No pupillary light reflex', 'No corneal reflex', 'No oculocephalic reflex', 'No vestibulo-ocular reflex', 'No gag or cough reflex', 'No motor response to pain in cranial nerve areas', 'Apnoea test positive'];
export const resuscitationEvents = ['CPR started', 'Rhythm check', 'Shock', 'Adrenaline', 'Amiodarone', 'Intubation', 'ROSC', 'Imaging ordered', 'Blood products', 'Resuscitation stopped', 'Primary survey completed', 'Pelvic binder applied', 'Tranexamic acid', 'Massive transfusion protocol activated', 'FAST scan', 'Chest drain'];
// writers: who may create and change the record ('clinical' = doctors, residents and nurses; 'doctor' = doctors and residents; 'social' = social workers).
export const kinds = {
  respiratorySupport: { group: 'intensiveCare', title: 'Respiratory support', writers: 'clinical', status: 'Active', transitions: { Active: ['Stopped'] }, fields: [
    f('changedAt', 'Support changed at', 'datetime', { required: true }),
    f('mode', 'Respiratory support mode', 'select', { options: ['CPAP', 'Non-invasive ventilation', 'Invasive mechanical ventilation', 'Nasal cannula', 'Oxygen mask', 'Room air'], required: true }),
    f('flow', 'Oxygen flow (L/min)', 'number', { min: 0, max: 100 }), f('fio2', 'Inspired oxygen (%)', 'number', { min: 21, max: 100 }),
    f('pressure', 'CPAP pressure (cmH2O)', 'number', { min: 0, max: 30 }),
    f('ventilatorMode', 'Ventilator mode', 'select', { options: ['VCV', 'PCV', 'PSV'] }), f('pressureSupport', 'Pressure support (cmH2O)', 'number', { min: 0, max: 40 }), f('tidalVolume', 'Tidal volume (mL)', 'number', { min: 1, max: 2000 }),
    f('setRate', 'Set respiratory rate (breaths/min)', 'number', { min: 1, max: 100 }), f('peep', 'PEEP (cmH2O)', 'number', { min: 0, max: 30 }), f('note', 'Note', 'area'),
  ] },
  // SIM16 decision 13: retired; the NRS-2002 score is the single source. Old records stay readable.
  nutritionScreening: { group: 'nutrition', title: 'Nutrition screening (NRS-2002)', writers: 'clinical', status: 'Recorded', retired: true, fields: [
    f('bmiLow', 'BMI below 20.5', 'check'), f('weightLoss', 'Weight loss in the last 3 months', 'check'), f('intakeLow', 'Reduced dietary intake in the last week', 'check'), f('severelyIll', 'Severely ill', 'check'),
    f('nutrition', 'Impaired nutritional status (0–3)', 'select', { options: ['0', '1', '2', '3'], required: true }), f('disease', 'Severity of disease (0–3)', 'select', { options: ['0', '1', '2', '3'], required: true }),
  ] },
  nutritionPlan: { group: 'nutrition', title: 'Nutrition therapy plan', writers: 'clinical', status: 'Draft', sign: 'Confirm plan', fields: [
    f('weightKg', 'Weight (kg)', 'number', { min: 2, max: 300, required: true }), f('heightCm', 'Height (cm)', 'number', { min: 40, max: 230, required: true }),
    f('kcalPerKg', 'Energy (kcal/kg/day)', 'number', { min: 10, max: 50, required: true }), f('proteinPerKg', 'Protein (g/kg/day)', 'number', { min: 0.5, max: 2.5, required: true }), f('fluidPerKg', 'Fluid (mL/kg/day)', 'number', { min: 15, max: 60, required: true }),
    f('overrideReason', 'Reason for targets outside the usual range', 'text'),
    f('route', 'Route', 'select', { options: ['Oral', 'Enteral', 'Parenteral', 'Oral and enteral', 'Enteral and parenteral'], required: true }), f('productId', 'Product', 'select', { source: 'products' }), f('hours', 'Hours of feeding per day', 'number', { min: 1, max: 24 }),
    f('goals', 'Goals and instructions', 'area', { required: true }), f('reassessOn', 'Reassessment date', 'date', { required: true }),
  ], entries: [
    f('time', 'Time', 'datetime', { required: true }), f('meal', 'Meal', 'select', { options: meals.map(([id]) => id), labels: Object.fromEntries(meals) }), f('eatenPercent', 'Portion eaten (%)', 'select', { options: ['0', '25', '50', '75', '100'] }),
    f('oralMl', 'Oral fluids (mL)', 'number', { min: 0, max: 5000 }), f('enteralMl', 'Enteral (mL)', 'number', { min: 0, max: 5000 }), f('parenteralMl', 'Parenteral (mL)', 'number', { min: 0, max: 5000 }),
    f('outputMl', 'Urine or stoma output (mL)', 'number', { min: 0, max: 10000 }), f('weightKg', 'Weight (kg)', 'number', { min: 2, max: 300 }), f('enteredBy', 'Entered by', 'select', { options: ['Staff', 'Patient', 'Carer'], required: true }), f('note', 'Note', 'text'),
  ] },
  dietOrder: { group: 'nutrition', title: 'Diet order', writers: 'clinical', status: 'Active', transitions: { Active: ['Stopped'] }, fields: [
    f('restrictions', 'Dietary restrictions', 'multi', { options: restrictions.map(([id]) => id), labels: Object.fromEntries(restrictions.map(([id, label]) => [id, label])) }),
    f('textureLevel', 'Food texture (IDDSI)', 'select', { options: Object.keys(iddsiFood), labels: iddsiFood }), f('drinkLevel', 'Drinks (IDDSI)', 'select', { options: Object.keys(iddsiDrink), labels: iddsiDrink }),
    f('menuId', 'Menu (empty: chosen from the restrictions)', 'select', { source: 'menus' }), f('meals', 'Meals', 'multi', { options: meals.map(([id]) => id), labels: Object.fromEntries(meals), required: true }),
    // SIM16 1e: the supplement's amount and times are structured with the order, not only a kitchen note.
    f('supplementId', 'Supplement or tube feed', 'select', { source: 'products' }), f('supplementDose', 'Supplement amount and times', 'text'), f('from', 'From date', 'date', { required: true }), f('note', 'Note for the kitchen', 'area'),
  ] },
  homeNutrition: { group: 'nutrition', title: 'Home nutrition service', writers: 'clinical', status: 'Active', transitions: { Active: ['Paused', 'Stopped'], Paused: ['Active', 'Stopped'] }, fields: [
    f('service', 'Service', 'select', { options: ['Home enteral nutrition', 'Home parenteral nutrition', 'Oral nutritional supplements'], required: true }), f('productId', 'Product', 'select', { source: 'products' }),
    f('responsibleId', 'Responsible', 'select', { source: 'staff', required: true }), f('nextContact', 'Next contact', 'date', { required: true }), f('note', 'Note', 'area'),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('weightKg', 'Weight (kg)', 'number', { min: 2, max: 300 }), f('intakeMl', 'Feed given (mL)', 'number', { min: 0, max: 5000 }), f('outputMl', 'Urine or stoma output (mL)', 'number', { min: 0, max: 10000 }), f('enteredBy', 'Entered by', 'select', { options: ['Staff', 'Patient', 'Carer'], required: true }), f('note', 'Note', 'text')] },
  pregnancy: { group: 'obstetrics', title: 'Pregnancy record', writers: 'clinical', status: 'Active', transitions: { Active: ['Closed'] }, sex: 'Female', fields: [
    f('lmp', 'First day of last menstrual period', 'date', { required: true }), f('gravida', 'Gravida', 'number', { min: 1, max: 20, required: true }), f('para', 'Para', 'number', { min: 0, max: 20, required: true }),
    f('bloodGroup', 'Blood group', 'select', { options: bloodGroups }), f('rhesus', 'Rhesus', 'select', { options: ['Positive', 'Negative'] }), f('risks', 'Risk factors', 'area'), f('birthplace', 'Planned place of birth', 'text'),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('systolic', 'Systolic BP (mmHg)', 'number', { min: 50, max: 250 }), f('diastolic', 'Diastolic BP (mmHg)', 'number', { min: 30, max: 150 }), f('weightKg', 'Weight (kg)', 'number', { min: 30, max: 250 }), f('fundusCm', 'Symphysis–fundus height (cm)', 'number', { min: 5, max: 50 }), f('fetalHeart', 'Fetal heart rate (/min)', 'number', { min: 50, max: 220 }), f('contractions', 'Contractions per 10 min', 'number', { min: 0, max: 10, ctg: true }), ...ctgFields,
    // SIM14 0A3: the pre-eclampsia screen at an antenatal visit.
    f('urineProtein', 'Urine protein (dipstick)', 'select', { options: ['Negative', 'Trace', '1+', '2+', '3+', '4+'] }), f('symptoms', 'Symptoms', 'multi', { options: ['Headache', 'Visual disturbance', 'Oedema', 'Epigastric pain'] }), f('note', 'Note', 'text')],
    messages: [['pregnancyRegistration', 'Pregnancy registration', 'Health Insurance Fund']] },
  labour: { group: 'obstetrics', title: 'Labour record (partogram)', writers: 'clinical', status: 'Active', transitions: { Active: ['Completed'] }, sex: 'Female', fields: [
    f('onset', 'Onset of labour', 'select', { options: ['Spontaneous', 'Induced', 'Elective caesarean, no labour'], required: true }), f('start', 'Start of active labour', 'datetime', { required: true }),
    f('membranes', 'Membranes', 'select', { options: ['Intact', 'Ruptured, clear liquor', 'Ruptured, meconium-stained'] }), f('note', 'Note', 'area'),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('dilatation', 'Cervical dilatation (cm)', 'number', { min: 0, max: 10 }), f('fetalHeart', 'Fetal heart rate (/min)', 'number', { min: 50, max: 220 }), f('contractions', 'Contractions per 10 min', 'number', { min: 0, max: 10 }), f('pulse', 'Maternal pulse (/min)', 'number', { min: 30, max: 220 }), f('systolic', 'Systolic BP (mmHg)', 'number', { min: 50, max: 250 }), f('descent', 'Descent (fifths palpable)', 'select', { options: ['5/5', '4/5', '3/5', '2/5', '1/5', '0/5'] }), ...ctgFields, f('note', 'Note', 'text')] },
  birth: { group: 'obstetrics', title: 'Birth record', writers: 'clinical', status: 'Draft', sign: 'Sign', sex: 'Female', fields: [
    f('birthTime', 'Time of birth', 'datetime', { required: true }), f('fullDilatation', 'Full dilatation', 'datetime'), f('placentaTime', 'Placenta delivered', 'datetime'),
    f('mode', 'Mode of delivery', 'select', { options: ['Spontaneous vaginal', 'Vacuum extraction', 'Forceps', 'Elective caesarean section', 'Emergency caesarean section'], required: true }),
    // SIM14 2M4: urgency category (RCOG/NICE); asked for a caesarean only.
    f('caesareanCategory', 'Caesarean category', 'select', { options: ['1', '2', '3', '4'], labels: caesareanCategories }),
    // SIM14 2M3: a midwife signs alone; the obstetrician who attended is named, without a countersignature.
    f('obstetricianId', 'Obstetrician present', 'select', { source: 'doctors' }),
    f('bloodLossMl', 'Blood loss (mL)', 'number', { min: 0, max: 10000, required: true }), f('perineum', 'Perineum', 'select', { options: ['Intact', 'First-degree tear', 'Second-degree tear', 'Third-degree tear', 'Fourth-degree tear', 'Episiotomy', 'Not applicable (caesarean)'] }),
    f('babySex', 'Sex of the newborn', 'select', { options: ['Female', 'Male'], required: true }), f('weightG', 'Birth weight (g)', 'number', { min: 300, max: 6500, required: true }), f('lengthCm', 'Length (cm)', 'number', { min: 20, max: 65, required: true }), f('headCm', 'Head circumference (cm)', 'number', { min: 15, max: 45 }),
    feedingPlan, f('apgar1', 'Apgar at 1 min', 'number', { min: 0, max: 10, integer: true, required: true }), f('apgar5', 'Apgar at 5 min', 'number', { min: 0, max: 10, integer: true, required: true }), f('apgar10', 'Apgar at 10 min', 'number', { min: 0, max: 10, integer: true }), f('note', 'Note', 'area'),
  ], messages: [['birthCard', 'Birth card', 'Medical birth registry'], ['birthSummary', 'Birth discharge summary', 'Health information system (demo)']] },
  // SIM14 3I5/4P5/3P1: postnatal and post-caesarean checks and breast-milk expression, one entry per check (expressed milk is not fluid output).
  postnatal: { group: 'obstetrics', title: 'Postnatal checks', writers: 'clinical', status: 'Active', transitions: { Active: ['Closed'] }, sex: 'Female', fields: [
    feedingPlan, f('note', 'Plan', 'area'),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('uterineTone', 'Uterine tone', 'select', { options: ['Firm (contracted)', 'Soft (boggy)'] }), f('fundus', 'Fundal height', 'select', { options: ['Below the umbilicus', 'At the umbilicus', 'Above the umbilicus'] }),
    f('lochia', 'Lochia', 'select', { options: ['Normal', 'Heavy', 'With clots', 'Offensive'] }), f('wound', 'Wound or perineum', 'select', { options: ['Clean and dry', 'Redness', 'Swelling or tenderness', 'Discharge or pus', 'Bleeding'] }),
    f('expressedMl', 'Breast milk expressed (mL)', 'number', { min: 0, max: 500 }), f('milkToNicu', 'Expressed milk sent to the neonatal unit', 'check'), f('note', 'Note', 'text')] },
  newborn: { group: 'obstetrics', title: 'Newborn record', writers: 'clinical', status: 'Active', transitions: { Active: ['Closed'] }, fields: [
    f('gestationalWeeks', 'Gestational age at birth (completed weeks)', 'number', { min: 20, max: 44, integer: true }),
    f('feeding', 'Feeding', 'select', { options: ['Breastfeeding', 'Formula', 'Mixed'], required: true }),
    // SIM14 5K2: newborn screening. Vaccinations are recorded and sent to the immunisation register (IMU), not ticked here.
    f('hearingRight', 'Hearing screening (OAE), right ear', 'select', { options: hearingResults }), f('hearingLeft', 'Hearing screening (OAE), left ear', 'select', { options: hearingResults }),
    f('metabolicSample', 'Metabolic screening (heel-prick sample)', 'select', { options: ['Sample taken', 'Sample sent to the screening laboratory'] }), f('metabolicAt', 'Heel-prick sample taken at', 'datetime'),
    f('vitaminK', 'Vitamin K given', 'check'), f('note', 'Note', 'area'),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('weightG', 'Weight (g)', 'number', { min: 300, max: 9000 }), f('temperature', 'Temperature (°C)', 'number', { min: 30, max: 42 }), f('jaundice', 'Jaundice', 'select', { options: ['None', 'Mild', 'Moderate', 'Severe'] }), f('note', 'Note', 'text')] },
  // Nephrology: one open record per patient keeps the replacement therapy plan and its milestones (revision history keeps changes).
  kidneyReplacement: { group: 'nephrology', title: 'Kidney replacement therapy', writers: 'doctor', entryWriters: 'clinical', status: 'Active', transitions: { Active: ['Closed'] }, fields: [
    // The plan is the long-term choice; the current method can differ (CRRT in intensive care for a patient on PD or HD).
    f('plan', 'Long-term kidney replacement plan', 'select', { options: rrtPlans, required: true }), f('responsibleId', 'Responsible nephrologist', 'select', { source: 'doctors', required: true }),
    f('dialysisStart', 'Dialysis start date', 'date', { past: true }), f('dialysisMethod', 'Current dialysis method', 'select', { options: dialysisMethods }),
    f('dryWeight', 'Target (dry) weight (kg)', 'number', { min: 20, max: 250 }), f('residualUrineMl', 'Residual urine output (mL/24 h)', 'number', { min: 0, max: 5000 }),
    f('transplantCandidacy', 'Kidney transplant candidacy', 'select', { options: ['Being assessed', 'Candidate', 'Temporarily unsuitable', 'Not a candidate', 'Declined by the patient'] }), f('candidacyReason', 'Candidacy decision reason', 'text'),
    f('waitlistedOn', 'Placed on the kidney transplant waiting list', 'date', { past: true }), f('transplantedOn', 'Kidney transplantation date', 'date', { past: true }),
    // Continuous kidney replacement therapy (intensive care): optional prescription details.
    f('crrtDose', 'CRRT dose (mL/kg/h)', 'number', { min: 0, max: 100 }), f('crrtFluidRemoval', 'CRRT fluid removal (mL/h)', 'number', { min: 0, max: 1000 }),
    f('crrtAnticoagulation', 'CRRT anticoagulation', 'select', { options: ['None', 'Citrate', 'Heparin'] }), f('crrtAccess', 'CRRT access', 'select', { options: accessTypes }),
    f('predialysis', 'Predialysis programme (eGFR below 20 mL/min/1.73 m²)', 'check'), f('note', 'Note', 'area'),
  // Timed therapy events: start and modality change (they set the current method), pause and resume, and the hourly CRRT balance with citrate calcium checks.
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('event', 'Event', 'select', { options: krtEvents, required: true }), f('method', 'Dialysis method', 'select', { options: dialysisMethods }),
    f('netUfMl', 'Net fluid removal (mL)', 'number', { min: -2000, max: 5000 }), f('systemicCa', 'Systemic ionised calcium (mmol/L)', 'number', { min: 0.3, max: 3 }), f('postFilterCa', 'Post-filter ionised calcium (mmol/L)', 'number', { min: 0.1, max: 3 }), f('detail', 'Details', 'text')] },
  // A shared follow-up plan: immunosuppression, control tests at an interval and planned items (biopsies) that are marked done.
  transplantFollowUp: { group: 'nephrology', title: 'Transplant follow-up plan', writers: 'doctor', status: 'Active', transitions: { Active: ['Closed'] }, planned: true, fields: [
    f('transplantedOn', 'Transplantation date', 'date', { required: true, past: true }), f('organ', 'Graft', 'select', { options: ['Kidney', 'Kidney and pancreas', 'Liver', 'Heart', 'Lungs'], required: true }),
    f('donor', 'Donor', 'select', { options: ['Deceased donor', 'Living donor'] }), f('responsibleId', 'Responsible', 'select', { source: 'doctors', required: true }),
    f('monitoringTests', 'Control tests', 'multi', { source: 'labTests', required: true }), f('monitoringDays', 'Control test interval (days)', 'number', { min: 1, max: 365, integer: true, required: true }),
    f('immunosuppression', 'Immunosuppression and target levels', 'area', { required: true }), f('note', 'Note', 'area'),
  ], entries: [f('due', 'Planned date', 'date', { required: true }), f('event', 'Planned item', 'select', { options: plannedFollowUp, required: true }), f('detail', 'Details', 'text')] },
  dialysisPlan: { group: 'dialysis', title: 'Dialysis booking permission', writers: 'doctor', status: 'Active', transitions: { Active: ['Stopped'] }, fields: [
    f('sessionsPerWeek', 'Sessions per week', 'number', { min: 1, max: 7, integer: true, required: true }),
    f('from', 'From date', 'date', { required: true }), f('to', 'Until date', 'date', { required: true }),
    f('allowPatientBooking', 'Allow patient booking', 'check'), f('note', 'Note', 'area'),
  ] },
  dialysisSession: { group: 'dialysis', title: 'Dialysis session', writers: 'clinical', status: 'Recorded', fields: [
    f('appointmentId', 'Appointment', 'select', { source: 'dialysisAppointments' }),
    f('location', 'Dialysis location', 'text'),
    f('start', 'Start', 'datetime', { required: true }), f('minutes', 'Duration (min)', 'number', { min: 30, max: 600, required: true }), f('access', 'Vascular access', 'select', { options: ['Arteriovenous fistula', 'Arteriovenous graft', 'Central venous catheter', 'Tunnelled dialysis catheter', 'Non-tunnelled dialysis catheter'], required: true }),
    f('dryWeight', 'Target (dry) weight (kg)', 'number', { min: 20, max: 250, required: true }), f('preWeight', 'Weight before (kg)', 'number', { min: 20, max: 250, required: true }), f('postWeight', 'Weight after (kg)', 'number', { min: 20, max: 250 }),
    f('ufMl', 'Ultrafiltration (mL)', 'number', { min: 0, max: 8000 }),
    // Blood pressures before and after also go to the observation chart, with the weights.
    f('preSystolic', 'Systolic BP before (mmHg)', 'number', { min: 50, max: 260, integer: true }), f('preDiastolic', 'Diastolic BP before (mmHg)', 'number', { min: 20, max: 160, integer: true }),
    f('lowestSystolic', 'Lowest systolic BP during dialysis (mmHg)', 'number', { min: 40, max: 260, integer: true }),
    f('postSystolic', 'Systolic BP after (mmHg)', 'number', { min: 50, max: 260, integer: true }), f('postDiastolic', 'Diastolic BP after (mmHg)', 'number', { min: 20, max: 160, integer: true }),
    f('bloodFlow', 'Blood flow (mL/min)', 'number', { min: 50, max: 600 }), f('anticoagulation', 'Anticoagulation', 'select', { options: ['None', 'Unfractionated heparin', 'Low-molecular-weight heparin', 'Citrate'] }),
    f('ktv', 'Kt/V (dialysis adequacy)', 'number', { min: 0.1, max: 4 }), f('lock', 'Catheter lock solution (e.g. citrate 4%)', 'text'),
    // X24: the lock volume per lumen (it follows the catheter's lumen fill volumes, e.g. citrate 4% 1.9 mL arterial, 2.0 mL venous).
    f('lockArterialMl', 'Lock volume, arterial lumen (mL)', 'number', { min: 0.1, max: 10 }), f('lockVenousMl', 'Lock volume, venous lumen (mL)', 'number', { min: 0.1, max: 10 }), f('note', 'Note', 'area'),
  ] },
  // Haemodialysis and peritoneal dialysis access: creation linked to the operation or angiography, later changes as entries.
  dialysisAccess: { group: 'dialysis', title: 'Dialysis access', writers: 'clinical', status: 'Active', transitions: { Active: ['Ended'] }, fields: [
    f('type', 'Access type', 'select', { options: accessTypes, required: true }), f('site', 'Site', 'text'), f('technique', 'Insertion technique', 'select', { options: accessTechniques }), f('created', 'Created or inserted on', 'date', { required: true, past: true }),
    f('procedureId', 'Operation or angiography description', 'select', { source: 'procedures' }), f('note', 'Note', 'area'),
  ], entries: [f('date', 'Date', 'date', { required: true, past: true }), f('change', 'Change', 'select', { options: accessChanges, required: true }), f('procedureId', 'Operation or angiography description', 'select', { source: 'procedures' }), f('detail', 'Details', 'text')] },
  accessComplication: { group: 'dialysis', title: 'Dialysis access complication', writers: 'clinical', status: 'Recorded', fields: [
    f('date', 'Date', 'date', { required: true, past: true }), f('complication', 'Complication', 'select', { options: accessComplications.map(([id]) => id), labels: Object.fromEntries(accessComplications.map(([id, label]) => [id, label])), required: true }),
    f('accessId', 'Access', 'select', { source: 'dialysisAccesses' }), f('detail', 'Details', 'text'),
  ] },
  peritonitis: { group: 'dialysis', title: 'PD peritonitis episode', writers: 'clinical', status: 'Recorded', fields: [
    f('onset', 'Onset', 'date', { required: true, past: true }), f('episode', 'Episode', 'select', { options: peritonitisEpisodes, required: true }),
    f('cultureId', 'Effluent culture result', 'select', { source: 'cultures' }), f('organism', 'Organism (when no culture result is linked)', 'select', { options: ['Coagulase-negative staphylococci', 'Staphylococcus aureus (MSSA or MRSA)', 'Streptococci', 'Enterococci', 'Escherichia coli or other Enterobacterales', 'Pseudomonas or other non-fermenters', 'Fungi (Candida)', 'Several organisms', 'Culture negative'] }), f('catheterId', 'PD catheter', 'select', { source: 'pdCatheters' }),
    f('resolvedOn', 'Resolved on', 'date', { past: true }), f('outcome', 'Outcome', 'select', { options: peritonitisOutcomes }), f('note', 'Note', 'area'),
  ] },
  donation: { group: 'donation', title: 'Organ donation case', writers: 'doctor', status: 'Potential donor', transitions: { 'Potential donor': ['Brain death confirmed', 'Not proceeding'], 'Brain death confirmed': ['Consent obtained', 'Not proceeding'], 'Consent obtained': ['Organs allocated', 'Not proceeding'], 'Organs allocated': ['Recovery completed', 'Not proceeding'] }, fields: [
    f('coordinatorId', 'Donor coordinator', 'select', { source: 'staff', required: true }), f('bloodGroup', 'Blood group', 'select', { options: bloodGroups }), f('hiv', 'HIV', 'select', { options: serology }), f('hbv', 'Hepatitis B (HBsAg)', 'select', { options: serology }), f('hcv', 'Hepatitis C', 'select', { options: serology }), f('cmv', 'CMV IgG', 'select', { options: serology }),
    f('organsOffered', 'Organs and tissues offered', 'multi', { options: organs }), f('organsRecovered', 'Organs and tissues recovered', 'multi', { options: organs }), f('recipientCentre', 'Recipient centre', 'text'),
    f('relativeName', 'Relative consulted', 'text'), f('relation', 'Relation', 'select', { options: ['Spouse', 'Partner', 'Parent', 'Daughter', 'Son', 'Sibling', 'Other'] }),
    f('decision', 'Decision', 'select', { options: ['Agrees to donation', 'Objects to donation', 'Known wish of the deceased to donate', 'Known objection of the deceased'] }), f('decisionTime', 'Time of decision', 'datetime'), f('witness', 'Witness', 'text'),
  ], planned: true, entries: [f('task', 'Task', 'text', { required: true }), f('assigneeId', 'Assigned to', 'select', { source: 'staff', required: true }), f('due', 'Due', 'datetime', { required: true })] },
  brainDeath: { group: 'donation', title: 'Brain death protocol', writers: 'doctor', status: 'Draft', sign: 'Sign', fields: [
    f('cause', 'Cause of brain injury', 'text', { required: true }), f('preconditions', 'Preconditions excluded (sedation, hypothermia, metabolic causes)', 'check', { required: true }),
    f('exam1Time', 'First examination', 'datetime', { required: true }), f('exam1ById', 'First examiner', 'select', { source: 'doctors', required: true }),
    f('exam2Time', 'Second examination', 'datetime', { required: true }), f('exam2ById', 'Second examiner', 'select', { source: 'doctors', required: true }),
    f('tests', 'Clinical tests (all must be present)', 'multi', { options: brainDeathTests, required: true }), f('paco2', 'PaCO₂ at the end of the apnoea test (kPa)', 'number', { min: 2, max: 20, required: true }),
    f('ancillary', 'Ancillary test', 'select', { options: ['None', 'CT angiography', 'EEG', 'Perfusion scintigraphy'] }), f('note', 'Note', 'area'),
  ] },
  // NICE NG225 sections 1.6 and 1.11: a collaborative safety plan, never a suicide prediction score.
  safetyPlan: { group: 'psychiatry', title: 'Safety assessment and plan', writers: 'clinical', status: 'Active', transitions: { Active: ['Closed'] }, fields: [
    f('time', 'Assessment time', 'datetime', { required: true }), f('risks', 'Risk areas', 'multi', { options: ['Suicide', 'Self-harm', 'Violence to others', 'Absconding', 'Self-neglect', 'Vulnerability'] }),
    f('riskLevel', 'Clinical risk level', 'select', { options: ['Low', 'Medium', 'High'] }), f('concerns', 'Current concerns and formulation', 'area', { required: true }), f('warningSigns', 'Warning signs', 'area', { required: true }), f('coping', 'Coping strategies', 'area', { required: true }), f('support', 'People and places that support safety', 'area', { required: true }), f('contact', 'Professional contacts and crisis plan', 'area', { required: true }), f('meansSafety', 'Environment and access to means', 'area'), f('responsibleId', 'Responsible', 'select', { source: 'doctors', required: true }), f('reviewAt', 'Review due', 'datetime', { required: true, future: true }),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('riskLevel', 'Clinical risk level', 'select', { options: ['Low', 'Medium', 'High'] }), f('assessment', 'Review and agreed changes', 'area', { required: true }),
    // A next review date re-arms the review task (server/ehr-specialties.mjs).
    f('nextReview', 'Next review', 'datetime', { future: true })] },
  rehabilitation: { group: 'rehabilitation', title: 'Shared rehabilitation plan', writers: 'rehabilitation', status: 'Active', transitions: { Active: ['Completed'] }, fields: [
    f('rfk', 'Functioning categories (ICF)', 'multi', { source: 'rfk' }),
    f('baseline', 'Functional baseline', 'area', { required: true }), f('goals', 'Rehabilitation goals', 'area', { required: true }), f('activities', 'Planned activities', 'area', { required: true }), f('frequency', 'Therapy frequency', 'select', { options: ['Once a day', 'Twice a day', '3 times a week', 'Once a week', 'As needed'] }), f('responsibleId', 'Responsible', 'select', { source: 'rehabStaff', required: true }), f('handover', 'Follow-up care handover', 'area'),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('discipline', 'Discipline', 'select', { options: ['Physiotherapy', 'Occupational therapy'], required: true }), f('goal', 'Goal reviewed', 'text', { required: true }), f('result', 'Achieved result and next activities', 'area', { required: true })], messages: [['rehabilitationHandover', 'Rehabilitation handover', 'Follow-up care (demo)']] },
  // SIM12 4I6: the infectious disease specialist's running plan (antimicrobials, duration, source control such as line removal, isolation).
  infectionPlan: { group: 'infectious', title: 'Infectious disease treatment plan', writers: 'doctor', status: 'Active', transitions: { Active: ['Completed'] }, fields: [
    f('infection', 'Infection or working diagnosis', 'area', { required: true }), f('organism', 'Organism and resistance', 'text'), f('antimicrobials', 'Antimicrobial treatment (medicine, dose, route)', 'area', { required: true }),
    f('until', 'Planned treatment until', 'date'), f('sourceControl', 'Source control (e.g. line or port removal)', 'area'), f('isolation', 'Isolation', 'select', { options: ['None', 'Contact', 'Droplet', 'Airborne'] }),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('review', 'Review and changes', 'area', { required: true })] },
  // PsAS § 11: a psychiatrist decides; the independent assessment is by another psychiatry doctor (the demo lets a psychiatry resident do it).
  involuntary: { group: 'psychiatry', title: 'Involuntary treatment', writers: 'psychiatrist', status: 'Active', fields: [
    f('start', 'Start', 'datetime', { required: true }), f('basis', 'Legal basis', 'select', { options: ['Emergency decision (up to 48 hours)', 'Court order'], required: true }),
    f('courtId', 'Court', 'select', { source: 'courts', required: true }), f('courtOrder', 'Court order number', 'text'), f('courtUntil', 'Court order valid until', 'date'),
    f('grounds', 'Grounds (danger to self or others, no other means)', 'area', { required: true }),
    f('patientInformedAt', 'Patient informed of the decision and rights', 'datetime'), f('representative', 'Relative or representative notified (name, relation)', 'text'),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('examinerId', 'Independent assessing doctor', 'select', { source: 'psychiatrists', required: true }), f('assessment', 'Medical assessment and decision', 'area', { required: true })], messages: [['courtNotice', 'Notice of involuntary treatment', 'court'], ['relativeNotice', 'Notice to relatives or legal representative', 'Relatives or legal representative (demo)']] },
  // Leave from a (closed) ward, authorised ahead; the ward records leaving and return as entries.
  leave: { group: 'psychiatry', title: 'Leave from the ward', writers: 'clinical', status: 'Active', transitions: { Active: ['Returned from leave', 'Did not return', 'Cancelled'], 'Did not return': ['Returned from leave'] }, fields: [
    f('type', 'Leave type', 'select', { options: ['Escorted leave', 'Unescorted leave'], required: true }), f('from', 'From', 'datetime', { required: true, future: true }), f('until', 'Back by', 'datetime', { required: true, future: true }),
    f('escort', 'Escort (name, relation)', 'text'), f('authorisedById', 'Authorised by', 'select', { source: 'doctors', required: true }), f('conditions', 'Leave conditions', 'area'),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('event', 'Event', 'select', { options: ['Left the ward', 'Returned to the ward', 'Did not return on time'], required: true }), f('note', 'Note', 'text')] },
  restraint: { group: 'psychiatry', area: 'Patient safety', title: 'Restraint', writers: 'clinical', status: 'Active', transitions: { Active: ['Ended'] }, fields: [
    f('start', 'Start', 'datetime', { required: true }), f('method', 'Method', 'select', { options: ['Physical holding', 'Mechanical restraint', 'Seclusion', 'Chemical restraint'], required: true }),
    f('orderedById', 'Ordered by', 'select', { source: 'doctors', required: true }), f('observationLevel', 'Observation level', 'select', { options: ['Continuous 1:1', 'Continuous visual', 'Intermittent checks'] }), f('observationMinutes', 'Observation interval (min)', 'number', { min: 1, max: 60 }), f('nurseId', 'Observer', 'select', { source: 'observers' }), f('reason', 'Reason', 'area', { required: true }),
    // Security guards hold patients without an account, so the staff involved are named as text.
    f('participants', 'Staff involved (incl. security)', 'text'),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('checks', 'Checks', 'multi', { options: ['Breathing', 'Circulation of limbs', 'Skin', 'Fluids offered', 'Toilet offered'] }), f('observation', 'Observation note', 'area', { required: true, preserveWhitespace: true, plain: true })], messages: [['restraintNotice', 'Notice of restraint', 'Health Board (demo)']] },
  // Enhanced observation without a restraint measure (e.g. 1:1 for delirium or suicide risk); its badge lasts until it is ended.
  observation: { group: 'psychiatry', area: 'Patient safety', title: 'Enhanced observation', writers: 'clinical', status: 'Active', transitions: { Active: ['Ended'] }, fields: [
    f('start', 'Start', 'datetime', { required: true }), f('observationLevel', 'Observation level', 'select', { options: ['Continuous 1:1', 'Continuous visual', 'Intermittent checks'], required: true }), f('observationMinutes', 'Observation interval (min)', 'number', { min: 1, max: 60 }),
    f('orderedById', 'Ordered by', 'select', { source: 'doctors', required: true }), f('nurseId', 'Observer', 'select', { source: 'observers' }), f('reason', 'Reason', 'area', { required: true }),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('observation', 'Observation note', 'area', { required: true, preserveWhitespace: true, plain: true })] },
  // Child Protection Act § 27: a child in need of help is reported to the local government; later contacts are entries.
  childProtection: { group: 'social', title: 'Child protection notification', writers: 'social', status: 'Active', transitions: { Active: ['Closed'] }, fields: [
    f('children', 'Children (names and ages)', 'area', { required: true }), f('carer', 'Children are cared for by', 'text', { required: true }), f('carerPhone', 'Carer phone', 'text'),
    f('notifiedAt', 'Notified at', 'datetime', { required: true }), f('municipality', 'Local government', 'text', { required: true }), f('officer', 'Child protection officer', 'text'), f('officerPhone', 'Officer phone', 'text'),
    f('method', 'Notification method', 'select', { options: ['Phone', 'E-mail', 'Child helpline 116111'], required: true }), f('concern', 'Concern', 'area', { required: true }),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('contact', 'Contact and agreed actions', 'area', { required: true })], messages: [['childProtectionNotice', 'Notice of a child in need of help', 'Local government child protection (demo)']] },
  studyEnrolment: { group: 'research', title: 'Clinical study enrolment', writers: 'doctor', status: 'Screening', transitions: { Screening: ['Enrolled', 'Withdrawn'], Enrolled: ['Completed', 'Withdrawn'] }, fields: [
    f('studyId', 'Study', 'select', { source: 'studies', required: true }), f('arm', 'Study arm', 'select', { source: 'arms', required: true }), f('consentDate', 'Informed consent signed', 'date', { required: true }), f('subjectId', 'Subject number', 'text', { required: true }),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('procedure', 'Study procedure or visit', 'text', { required: true }), f('billing', 'Billed to', 'select', { options: ['Study sponsor', 'Health insurance'], required: true })] },
  screening: { group: 'screening', title: 'Screening programme record', writers: 'clinical', status: 'Recorded', fields: [
    f('programmeId', 'Programme', 'select', { source: 'programmes', required: true }), f('referralId', 'Referral', 'select', { source: 'referrals' }), f('invited', 'Invitation date', 'date', { required: true }), f('attended', 'Attended on', 'date'),
    f('result', 'Result', 'select', { options: ['Normal', 'Abnormal, further tests needed', 'Inconclusive, repeat needed', 'Not attended'] }), f('followUp', 'Follow-up', 'area'),
  ] },
  telemedicine: { group: 'telemedicine', title: 'Video visit', writers: 'doctor', status: 'Recorded', fields: [
    f('appointmentId', 'Appointment', 'select', { source: 'appointments' }), f('authMethod', 'Patient authentication', 'select', { options: ['Smart-ID (demo)', 'Mobile-ID (demo)', 'ID card (demo)'], required: true }),
    f('authConfirmed', 'The patient confirmed the verification code', 'check', { required: true }), f('verificationCode', 'Verification code', 'text', { required: true }), f('note', 'Visit note', 'area', { required: true }),
  ] },
  // Resuscitation or trauma: team roles and a timed event log (one tap per event in the view); entries made later are marked retrospective.
  // SIM13 3R1: onset (or last known well) is the one required item; the anaesthetist is called only for a thrombectomy.
  stroke: { group: 'emergency', title: 'Stroke pathway', writers: 'clinical', status: 'Active', transitions: { Active: ['Completed'] }, fields: [
    f('onset', 'Stroke onset', 'datetime', { required: true }), f('advanceNotification', 'Advance notification', 'datetime'), f('ctOrderId', 'CT angiography order', 'text'), f('angiographyAt', 'Cerebral angiography', 'datetime'), f('thrombectomyAt', 'Thrombectomy', 'datetime'), f('anaesthetistId', 'On-call anaesthetist', 'select', { source: 'doctors' }), f('callAt', 'Anaesthetist called', 'datetime'), f('note', 'Note', 'area'),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('event', 'Event', 'text', { required: true })] },
  // A draft opened by mistake is discarded as entered in error (NW5); a signed protocol stays.
  resuscitation: { group: 'emergency', title: 'Resuscitation / trauma protocol', writers: 'clinical', status: 'Draft', sign: 'Sign protocol', transitions: { Draft: ['Entered in error'] }, fields: [
    f('type', 'Protocol', 'select', { options: ['Cardiac arrest', 'Multiple trauma', 'Cardiac arrest and trauma'], required: true }), f('start', 'Start', 'datetime', { required: true }),
    f('leaderId', 'Team leader', 'select', { source: 'doctors', required: true }), f('airwayId', 'Airway', 'select', { source: 'staff' }), f('compressionsId', 'Compressions', 'select', { source: 'staff' }),
    f('medicationId', 'Medication', 'select', { source: 'staff' }), f('documenterId', 'Documenter', 'select', { source: 'staff' }), f('note', 'Note', 'area'),
  ], entries: [f('time', 'Time', 'datetime', { required: true }), f('event', 'Event', 'select', { options: resuscitationEvents, required: true }), f('joules', 'Energy (J)', 'number', { min: 1, max: 400 }), f('detail', 'Dose or detail', 'text')] },
};
export const groups = [['nutrition', 'Nutrition'], ['obstetrics', 'Obstetrics'], ['nephrology', 'Nephrology'], ['dialysis', 'Dialysis'], ['donation', 'Organ donation'], ['psychiatry', 'Psychiatry'], ['social', 'Social work'], ['rehabilitation', 'Rehabilitation'], ['infectious', 'Infectious diseases'], ['research', 'Clinical studies'], ['screening', 'Screening'], ['telemedicine', 'Telemedicine'], ['cardiology', 'Cardiology'], ['emergency', 'Emergency'], ['intensiveCare', 'Intensive care']];
// Nurses add timed entries (pauses, hourly CRRT balance) to some doctor-owned records.
// SIM16: a care assistant (hooldaja) charts food and fluid intake on the nutrition plan and writes no specialty record.
// As a 1:1 sitter the care assistant also charts the observation and restraint checks, but never starts or ends them.
export const canAddEntry = (kind, user) => canWrite(kind, user) || (kinds[kind]?.entryWriters === 'clinical' && ['doctor', 'resident', 'nurse'].includes(user?.role) && !isCareAssistant(user)) || (['nutritionPlan', 'observation', 'restraint'].includes(kind) && isCareAssistant(user));

// Without a chart, describe only groups the role can create records in.
export function specialtyGroups(user, record) {
  return groups.filter(([id]) => record?.specialties?.some(item => kinds[item.kind].group === id) ||
    Object.entries(kinds).some(([kind, definition]) => definition.group === id && canWrite(kind, user) &&
      (!record || !definition.sex || definition.sex === record.patient.sex)));
}
// One open record of these kinds per patient: a new one is refused while another is open, so the form edits the open one instead.
export const singleOpenKinds = ['pregnancy', 'involuntary', 'labour', 'postnatal', 'kidneyReplacement', 'transplantFollowUp'];
const holds = (user, roleId) => user?.role === roleId || Boolean(user?.roles?.includes(roleId));
// SIM16: the speech therapist sets the diet order (IDDSI levels); the dietitian keeps the nutrition records.
const nutritionWriters = { dietOrder: ['dietitian', 'speech-therapist'], nutritionScreening: ['dietitian'], nutritionPlan: ['dietitian'], homeNutrition: ['dietitian'] };
// Only the social worker records a child-protection notification.
const socialWriters = { childProtection: ['social-worker'] };
// The clinical psychologist draws up the safety plan with the patient.
const psychologyWriters = { safetyPlan: ['psychologist'] };
export const isPsychiatrist = user => ['doctor', 'resident'].includes(user?.role) && user?.specialty === 'Psychiatry';
export const canWrite = (kind, user) => !kinds[kind]?.retired && !isCareAssistant(user) && ((kinds[kind]?.writers === 'psychiatrist' ? (isPsychiatrist(user) ? ['doctor', 'resident'] : []) : kinds[kind]?.writers === 'doctor' ? ['doctor', 'resident'] : kinds[kind]?.writers === 'rehabilitation' ? ['doctor', 'resident', 'physiotherapist'] : kinds[kind]?.writers === 'social' ? [] : ['doctor', 'resident', 'nurse']).includes(user?.role)
  || (nutritionWriters[kind] || socialWriters[kind] || psychologyWriters[kind] || []).some(roleId => holds(user, roleId)));

const rehabRoles = ['doctor', 'resident', 'physiotherapist'];
// F170: a new shared rehabilitation plan is owned by its author when they may own one, else by the stay's responsible clinician.
export const rehabResponsible = (user, record) => rehabRoles.includes(user?.role) ? user.id : (record?.encounters || []).find(item => item.status === 'Active' && item.responsibleUserId)?.responsibleUserId ?? null;

// RFK chapters and ranges are for browsing. Store the selected category codes alongside the narrative.
const categories = rfk.rows.filter(([code]) => /^[bsde]\d{3,5}$/.test(code));
const rfkOption = ([code, et, en, , uri]) => [code, [code, et, en].filter(Boolean).join(' · '), ...(uri ? [uri] : [])];
const rfkOptions = categories.map(rfkOption);
export function clearRfkSelections() { rfkOptions.length = 0; }
export function rememberRfk(option) {
  if (!rfkOptions.some(row => row[0] === option[0])) rfkOptions.push(option);
}
export const searchRfk = (query, limit) => searchRows(categories, query, limit).map(rfkOption);

// Select options as [value, label]; sources depend on the catalogues, staff, the patient and the other values.
export function optionsFor(field, { catalogues = seedCatalogues, people = staff, appointments = [], referrals = [], labResults = [], record = null, patientId = null, values = {} } = {}) {
  if (field.options) return field.options.map(value => [value, field.labels?.[value] || value]);
  if (field.source === 'rfk') return rfkOptions;
  const list = items => items.map(item => [item.id, item.label]);
  if (field.source === 'menus' || field.source === 'courts') return list(catalogues[field.source]);
  if (field.source === 'products') return list([...catalogues.enteral, ...catalogues.parenteral]);
  if (field.source === 'rehabStaff') return people.filter(person => rehabRoles.includes(person.role)).map(person => [person.id, person.name]);
  if (field.source === 'nurses') return people.filter(isNurse).map(person => [person.id, person.name]);
  if (field.source === 'observers') return people.filter(person => isNurse(person) || isCareAssistant(person)).map(person => [person.id, person.name]);
  if (field.source === 'staff') return people.filter(person => ['doctor', 'resident', 'nurse'].includes(person.role)).map(person => [person.id, person.name]);
  if (field.source === 'doctors') return people.filter(person => ['doctor', 'resident'].includes(person.role)).map(person => [person.id, person.name]);
  if (field.source === 'psychiatrists') return people.filter(isPsychiatrist).map(person => [person.id, person.name]);
  if (field.source === 'studies') return list(studies);
  if (field.source === 'arms') return (study(values.studyId)?.arms || []).map(arm => [arm, arm]);
  if (field.source === 'programmes') return list(programmes);
  if (field.source === 'referrals') return referrals.filter(item => item.patientId === patientId).map(item => [item.id, `${item.id} · ${item.createdAt ? tallinnDate(item.createdAt) : ''} · ${item.status}`]);
  if (field.source === 'labTests') return Object.values(tests).filter(test => test.reference && !test.poc).map(test => [test.id, test.label]);
  // Patient-scoped links: documented operations and imaging, dialysis accesses and released culture results of this chart.
  const chart = record?.patient?.id === patientId ? record : null;
  if (field.source === 'procedures') return (chart?.events || []).filter(item => ['procedure', 'imaging'].includes(item.type) && item.status !== 'Cancelled').toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time)).map(item => [item.id, `${item.label} · ${tallinnDate(item.time)}`]);
  if (['dialysisAccesses', 'pdCatheters'].includes(field.source)) return (chart?.specialties || []).filter(item => item.kind === 'dialysisAccess' && item.status !== 'Entered in error' && (field.source === 'dialysisAccesses' || item.values.type === 'Peritoneal dialysis catheter')).map(item => [item.id, [item.values.type, item.values.site, item.values.created].filter(Boolean).join(' · ')]);
  if (field.source === 'cultures') return labResults.filter(row => row.patientId === patientId && typeof row.micro?.growth === 'boolean' && releasedStatuses.includes(row.status)).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time)).map(row => [row.id, `${row.micro.material} · ${tallinnDate(row.time)}`]);
  if (['appointments', 'dialysisAppointments'].includes(field.source)) return appointments.filter(item => item.patientId === patientId && (field.source === 'dialysisAppointments' ? item.clinic === 'Dialysis' : item.visitType === 'Virtual visit') && !['Cancelled', 'No-show'].includes(item.status)).map(item => [item.id, item.start]);
  return [];
}

// Checks one set of field values; returns them normalised (empty → null).
export function checkFields(fieldList, input, context = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !fieldList.some(field => field.key === key))) fail(400, 'The request contains an unsupported field.');
  const result = {};
  for (const field of fieldList) {
    let value = input[field.key];
    const empty = value === undefined || value === null || value === '' || value === false || (Array.isArray(value) && !value.length);
    if (empty) {
      if (field.required) fail(400, 'Complete “{field}”.', { field: field.label });
      result[field.key] = field.type === 'check' ? false : field.type === 'multi' ? [] : null;
      continue;
    }
    const invalid = () => fail(400, 'Check “{field}”.', { field: field.label });
    if (field.type === 'text' || field.type === 'area') {
      if (typeof value !== 'string' || !value.trim() || value.length > (field.type === 'area' ? 4000 : 160) || unsafe.test(value) || (field.type === 'text' && /[\r\n\t]/.test(value))) invalid();
      if (!field.preserveWhitespace) value = value.trim();
    } else if (field.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < field.min || value > field.max || (field.integer && !Number.isInteger(value))) invalid();
    } else if (field.type === 'check') {
      if (value !== true) invalid();
    } else if (field.type === 'date') {
      if (!validDate(value)) invalid();
    } else if (field.type === 'datetime') {
      if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) invalid();
      value = new Date(Date.parse(value)).toISOString();
    } else {
      const allowed = optionsFor(field, { ...context, values: input }).map(([option]) => option);
      if (field.type === 'multi' ? !Array.isArray(value) || new Set(value).size !== value.length || value.some(item => !allowed.includes(item)) : !allowed.includes(value)) invalid();
    }
    result[field.key] = value;
  }
  return result;
}

// Checks a record's values, including the rules that span several fields. `context.record` is the patient's record.
export function checkValues(kind, input, context = {}) {
  const definition = kinds[kind];
  if (!definition) fail(400, 'Choose a record type.');
  const patient = context.record?.patient;
  if (definition.sex && patient && patient.sex !== definition.sex) fail(400, 'This record is for female patients.');
  const values = checkFields(definition.fields, input, { ...context, patientId: patient?.id });
  if (kind === 'dialysisPlan') {
    if (values.to < values.from) fail(400, 'The permission end date must be on or after its start date.');
    if (context.record?.specialties?.some(item => item.id !== context.id && item.kind === kind && item.status === 'Active' && item.values.from <= values.to && item.values.to >= values.from)) fail(409, 'The patient already has a dialysis booking permission for these dates.');
  }
  if (kind === 'dialysisSession' && values.appointmentId && context.record?.specialties?.some(item => item.id !== context.id && item.kind === kind && item.values.appointmentId === values.appointmentId && item.status !== 'Entered in error')) fail(409, 'This dialysis appointment already has a session record.');
  const now = Date.parse(context.now || getDemoNow()), later = (a, b) => !a || !b || Date.parse(a) >= Date.parse(b);
  for (const field of definition.fields) if (field.type === 'datetime' && !field.future && values[field.key] && Date.parse(values[field.key]) > now + 60000) fail(400, '“{field}” cannot be in the future.', { field: field.label });
  for (const field of definition.fields) if (field.type === 'date' && field.past && values[field.key] && values[field.key] > tallinnDate(new Date(now).toISOString())) fail(400, '“{field}” cannot be in the future.', { field: field.label });
  const own = (context.record?.specialties || []).filter(item => item.id !== context.id && item.status !== 'Entered in error');
  if (kind === 'kidneyReplacement') {
    if (Boolean(values.dialysisStart) !== Boolean(values.dialysisMethod)) fail(400, 'Record the dialysis start date together with the dialysis method.');
    if (values.predialysis && values.dialysisStart) fail(400, 'A patient on dialysis is no longer in the predialysis programme.');
    if (values.waitlistedOn && values.transplantedOn && values.transplantedOn < values.waitlistedOn) fail(400, 'The transplantation cannot be before the waiting-list date.');
    if (['Temporarily unsuitable', 'Not a candidate'].includes(values.transplantCandidacy) && !values.candidacyReason) fail(400, 'Enter the reason for the transplant candidacy decision.');
    const before = context.record?.specialties?.find(item => item.id === context.id);
    if (values.predialysis && !before?.values.predialysis && !predialysisCandidate(context.record)) fail(400, 'The predialysis programme is for patients whose latest eGFR is below 20 mL/min/1.73 m².');
  }
  if (kind === 'accessComplication') {
    const type = accessComplications.find(([id]) => id === values.complication)[2], access = own.find(item => item.id === values.accessId);
    if (values.complication.endsWith('-other') && !values.detail) fail(400, 'Describe the other complication.');
    if (access && access.values.type !== type) fail(400, 'The complication does not match the type of the chosen access.');
    if (access && values.date < access.values.created) fail(400, 'The complication cannot be before the access was created.');
  }
  if (kind === 'peritonitis') {
    if (values.resolvedOn && values.resolvedOn < values.onset) fail(400, 'The episode cannot resolve before its onset.');
    if (followingEpisodes.includes(values.episode) && !own.some(item => item.kind === 'peritonitis' && item.values.onset < values.onset)) fail(400, 'A relapsing, recurrent or repeat episode follows an earlier episode of this patient.');
  }
  if (kind === 'nutritionPlan') {
    const usual = values.kcalPerKg >= 20 && values.kcalPerKg <= 35 && values.proteinPerKg >= 0.8 && values.proteinPerKg <= 2 && values.fluidPerKg >= 25 && values.fluidPerKg <= 40;
    if (!usual && !values.overrideReason) fail(400, 'Give a reason for targets outside the usual range.');
    if (/Enteral|Parenteral/.test(values.route) && !values.productId) fail(400, 'Choose the enteral or parenteral product.');
  }
  if (kind === 'pregnancy' && (values.lmp > tallinnDate(context.now || getDemoNow()) || values.lmp < addDays(tallinnDate(context.now || getDemoNow()), -310))) fail(400, 'The last menstrual period must be within the last 44 weeks.');
  if (kind === 'pregnancy' && values.para >= values.gravida) fail(400, 'Para must be lower than gravida during a pregnancy.');
  if (kind === 'birth' && (!later(values.birthTime, values.fullDilatation) || !later(values.placentaTime, values.birthTime))) fail(400, 'Record the stages of labour in order.');
  if (kind === 'birth' && values.mode === 'Emergency caesarean section' && !values.caesareanCategory) fail(400, 'Choose the caesarean category.');
  if (kind === 'birth' && !values.mode.endsWith('caesarean section')) values.caesareanCategory = null;
  if (kind === 'dialysisSession' && values.postWeight !== null && values.postWeight > values.preWeight + 2) fail(400, 'The weight after dialysis is unexpectedly high. Check the weights.');
  if (kind === 'dialysisSession' && [['preSystolic', 'preDiastolic'], ['postSystolic', 'postDiastolic']].some(([high, low]) => (values[high] === null) !== (values[low] === null) || values[high] !== null && values[high] <= values[low])) fail(400, 'Enter both blood pressure values, the systolic higher than the diastolic.');
  if (kind === 'brainDeath') {
    if (!later(values.exam2Time, values.exam1Time) || values.exam2Time === values.exam1Time) fail(400, 'The second examination must follow the first.');
    if (values.exam1ById === values.exam2ById) fail(400, 'Two different doctors examine the patient.');
  }
  if (kind === 'involuntary') {
    if (values.basis === 'Court order' && (!values.courtOrder || !values.courtUntil)) fail(400, 'Enter the court order number and its end date.');
    if (values.courtUntil && values.courtUntil < tallinnDate(values.start)) fail(400, 'The court order must end after the start.');
  }
  if (kind === 'leave' && Date.parse(values.until) <= Date.parse(values.from)) fail(400, 'The leave must end after it starts.');
  if (kind === 'studyEnrolment') {
    const chosen = study(values.studyId);
    if (values.consentDate < chosen.from || values.consentDate > chosen.to) fail(400, 'Consent must fall within the study period.');
    if (values.consentDate > tallinnDate(context.now || getDemoNow())) fail(400, 'Consent cannot be in the future.');
  }
  if (kind === 'screening' && values.attended && values.attended < values.invited) fail(400, 'The attendance cannot be before the invitation.');
  if (kind === 'telemedicine' && !/^\d{4}$/.test(values.verificationCode)) fail(400, 'Check “{field}”.', { field: 'Verification code' });
  // Settings that do not apply to the mode are cleared, so a change from CPAP keeps no stale pressure.
  if (kind === 'respiratorySupport') {
    const shown = respiratoryKeysFor(values.mode, values.ventilatorMode);
    for (const key of respiratorySettingKeys) if (!shown.includes(key)) values[key] = null;
    if (values.mode === 'Invasive mechanical ventilation' && shown.some(key => values[key] == null)) fail(400, 'Complete the invasive ventilation settings.');
  }
  return values;
}

// NRS-2002 (Kondrup 2003): nutritional status + disease severity, +1 from age 70; 3 or more means nutritional risk.
export function nrsScore(values, age) {
  const score = Number(values.nutrition) + Number(values.disease) + (age >= 70 ? 1 : 0);
  return { score, atRisk: score >= 3, prescreen: Boolean(values.bmiLow || values.weightLoss || values.intakeLow || values.severelyIll) };
}
// Requirements from the plan, with the product volume and rate that meet the energy target.
export function nutritionNeeds(values, catalogues = seedCatalogues) {
  const product = [...catalogues.enteral, ...catalogues.parenteral].find(item => item.id === values.productId) || null;
  const round = (value, step = 1) => Math.round(value / step) * step;
  const energy = round(values.weightKg * values.kcalPerKg, 10), protein = round(values.weightKg * values.proteinPerKg), fluid = round(values.weightKg * values.fluidPerKg, 10);
  const bmi = Math.round(values.weightKg / (values.heightCm / 100) ** 2 * 10) / 10;
  const volume = product ? round(energy / product.kcalPerMl, 10) : null;
  return { energy, protein, fluid, bmi, product, volume, rate: volume ? round(volume / (values.hours || 24)) : null, productProtein: volume ? round(volume * product.proteinPerMl) : null };
}
// Intake entries of one Tallinn day against the plan: energy from feeds and the portion of the menu eaten, fluid in and out.
export function intakeSummary(plan, date, catalogues = seedCatalogues, menuKcal = 2000) {
  const needs = nutritionNeeds(plan.values, catalogues), rows = (plan.entries || []).filter(item => tallinnDate(item.time) === date);
  const feeds = rows.reduce((total, item) => total + (item.enteralMl || 0) + (item.parenteralMl || 0), 0);
  const eaten = rows.reduce((total, item) => total + (item.eatenPercent ? Number(item.eatenPercent) / 100 * menuKcal / 3 : 0), 0);
  const energy = Math.round(feeds * (needs.product?.kcalPerMl || 0) + eaten);
  const fluidIn = rows.reduce((total, item) => total + (item.oralMl || 0) + (item.enteralMl || 0) + (item.parenteralMl || 0), 0), fluidOut = rows.reduce((total, item) => total + (item.outputMl || 0), 0);
  return { entries: rows.length, energy, energyPercent: needs.energy ? Math.round(energy / needs.energy * 100) : 0, fluidIn, fluidOut, balance: fluidIn - fluidOut, needs };
}

// The settings each respiratory support mode records (nasal cannula FiO₂ for high flow); the form hides the others.
export const respiratorySettingKeys = ['flow', 'fio2', 'pressure', 'ventilatorMode', 'pressureSupport', 'tidalVolume', 'setRate', 'peep'];
export const respiratoryFields = { 'Invasive mechanical ventilation': ['ventilatorMode', 'pressureSupport', 'tidalVolume', 'setRate', 'peep', 'fio2'], CPAP: ['fio2', 'pressure'], 'Non-invasive ventilation': ['fio2', 'pressure'], 'Nasal cannula': ['flow', 'fio2'],'Oxygen mask': ['flow', 'fio2'], 'Room air': [] };
// Respiratory support of a chart in time order: every setting of every record (Edit keeps the earlier ones in `settings`, server side).
// Ventilator mode narrows invasive ventilation: VCV sets volume and rate, PCV rate, PSV only pressure support (all with PEEP and FiO₂).
const ventilatorKeys = { VCV: ['tidalVolume', 'setRate'], PCV: ['setRate'], PSV: ['pressureSupport'] };
export const respiratoryKeysFor = (mode, ventilatorMode) => mode === 'Invasive mechanical ventilation' ? ['ventilatorMode', ...(ventilatorKeys[ventilatorMode] || ventilatorKeys.VCV), 'peep', 'fio2'] : respiratoryFields[mode] || [];
export const respiratoryTimeline = record => (record.specialties || []).filter(item => item.kind === 'respiratorySupport').flatMap(item => item.settings || [{ ...item.values, by: item.author }]).toSorted((a, b) => Date.parse(a.changedAt) - Date.parse(b.changedAt));
export const respiratoryText = setting => [setting.mode, setting.ventilatorMode, setting.pressureSupport != null && `PS ${setting.pressureSupport} cmH₂O`, setting.tidalVolume != null && `${setting.tidalVolume} mL`, setting.setRate != null && `${setting.setRate} breaths/min`, setting.peep != null && `PEEP ${setting.peep} cmH₂O`, setting.flow != null && `${setting.flow} L/min`, setting.fio2 != null && `FiO₂ ${setting.fio2} %`, setting.pressure != null && `${setting.pressure} cmH₂O`].filter(Boolean).join(' · ');

// What the kitchen gets for one patient on a date: the active diet order's menu (ordered, or one per restriction), restrictions, meals, supplement and note.
// SIM16: nil by mouth from a later time leaves the diet order active until then (stopsAt); the kitchen stops it from that day on.
// shortcut: meals have no set times, so the whole day of the stop is nil by mouth (no dinner before a 22:00 start); add meal times when wards ask.
export const liveDietOrder = (item, at = getDemoNow()) => item.kind === 'dietOrder' && item.status === 'Active' && item.values?.from <= tallinnDate(at) && !(item.stopsAt && Date.parse(item.stopsAt) <= Date.parse(at));
export function kitchenDiet(record, date = tallinnDate(getDemoNow()), catalogues = seedCatalogues) {
  const order = (record.specialties || []).filter(item => item.kind === 'dietOrder' && item.status === 'Active' && item.values.from <= date && !(item.stopsAt && tallinnDate(item.stopsAt) <= date)).at(-1);
  const ids = order?.values.restrictions || [], menuIds = order?.values.menuId ? [order.values.menuId] : automaticMenu(ids, catalogues.menus);
  const menus = (menuIds || []).map(id => catalogues.menus.find(item => item.id === id)?.label || id);
  return { menuId: menuIds?.[0] || null, menus, menu: menus.join(' + ') || null, restrictions: ids, meals: order?.values.meals || meals.map(([id]) => id),
    supplement: order?.values.supplementId ? [...catalogues.enteral, ...catalogues.parenteral].find(item => item.id === order.values.supplementId)?.label : null, supplementDose: order?.values.supplementDose || null, note: order?.values.note || null, automatic: !order?.values.menuId, ordered: Boolean(order),
    texture: iddsiFood[order?.values.textureLevel] || null, drinks: iddsiDrink[order?.values.drinkLevel] || null, orderId: order?.id || null, from: order?.values.from || null };
}
// Kitchen order list for a date and meal: inpatients with their ordered or automatic menu, grouped by department, ward, floor or menu.
export function kitchenList(records, { date = tallinnDate(getDemoNow()), meal = 'lunch', groupBy = 'ward', catalogues = seedCatalogues } = {}) {
  const rows = records.filter(record => record.patient.location?.setting === 'Inpatient').map(record => {
    const diet = kitchenDiet(record, date, catalogues);
    if (!diet.meals.includes(meal)) return null;
    const ward = record.patient.location.ward, department = departments.find(item => item.wards.some(entry => entry.label === ward));
    const floor = ward.match(/\d+/)?.[0] || '–';
    return { patientId: record.patient.id, name: record.patient.name, ward, bed: record.patient.location.bed, department: department?.label || '–', floor, ...diet };
  }).filter(Boolean);
  const key = row => groupBy === 'department' ? row.department : groupBy === 'floor' ? row.floor : groupBy === 'menu' ? (row.menu || 'Nil by mouth') : row.ward;
  const grouped = new Map();
  for (const row of rows.toSorted((a, b) => key(a).localeCompare(key(b)) || a.ward.localeCompare(b.ward) || a.bed.localeCompare(b.bed, undefined, { numeric: true }))) grouped.set(key(row), [...(grouped.get(key(row)) || []), row]);
  return [...grouped].map(([group, items]) => ({ group, items }));
}

// Pregnancy dating from the last menstrual period (Naegele): due date and weeks+days on a date.
export const dueDate = lmp => addDays(lmp, 280);
export { gestation };
// Rules across the fields of one entry. A CTG needs its baseline and category; a labour entry without a CTG needs the dilatation.
export function checkEntry(kind, entry) {
  const ctg = kinds[kind].entries.some(field => field.ctg && entry[field.key] != null);
  if (ctg && (entry.fetalHeart == null || !entry.ctgCategory)) fail(400, 'Record the baseline fetal heart rate and the CTG category.');
  if (kind === 'labour' && !ctg && entry.dilatation == null) fail(400, 'Complete “{field}”.', { field: 'Cervical dilatation (cm)' });
  return entry;
}
// The open record a CTG is stored with: labour while it runs, else the pregnancy record.
export const ctgRecord = record => ['labour', 'pregnancy'].map(kind => (record?.specialties || []).find(item => item.kind === kind && item.status === 'Active')).find(Boolean) || null;
// Partogram alert: dilatation in active labour (from 4 cm) slower than 1 cm per hour.
export function partogramAlerts(entries) {
  const active = entries.filter(item => item.dilatation >= 4).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  if (active.length < 2) return [];
  const first = active[0], last = active.at(-1), hours = (Date.parse(last.time) - Date.parse(first.time)) / 3600000;
  return hours >= 2 && (last.dilatation - first.dilatation) / hours < 1 ? ['Cervical dilatation is slower than 1 cm per hour (alert line crossed).'] : [];
}
// Simulated newborns use reserved codes. Their birth details come from the signed birth record.
export function newbornCode(birthDate, sex, serial) {
  return '97' + String(serial).padStart(9, '0');
}

// Demo deadline support: PsAS ??12(4),13(2?3), https://www.riigiteataja.ee/akt/111032023073.pdf ; verify the current statutory form and psychiatric qualifications separately.
export const specialtyClinicalSources = { safety: 'https://www.nice.org.uk/guidance/NG225/chapter/recommendations', involuntary: 'https://www.riigiteataja.ee/akt/111032023073.pdf', restraint: 'https://www.riigiteataja.ee/et/dyn/131122024024/id/125072012003', death: 'https://www.riigiteataja.ee/akt/104032015046' };
// Involuntary treatment: the permitted end (48 hours, or the court order's last day) and the hours left.
export function involuntaryDetails(item) {
  const { basis, courtOrder, courtUntil } = item.values;
  return item.extension
    ? { basis: 'Court order', courtOrder: item.extension.courtOrder, courtUntil: item.extension.until }
    : { basis, courtOrder, courtUntil };
}

export function permittedEnd(record) {
  // A status-only copy (care assistant) carries the end instead of the legal basis.
  if (!record.values.basis && record.permittedUntil) return record.permittedUntil;
  const values = record.values, court = record.extension || (values.basis === 'Court order' ? { until: values.courtUntil } : null);
  return court ? tallinnTimeToISO(court.until + 'T23:59') : new Date(Date.parse(values.start) + 48 * 3600000).toISOString();
}
// The same limited extract feeds the preview and the saved court message. A holding
// may precede the decision by up to a day. Unlinked records need a separate release.
export function courtNoticePayload(item, record, at = getDemoNow()) {
  const { start, grounds, patientInformedAt, representative, courtId } = item.values;
  const { basis } = involuntaryDetails(item);
  const from = Date.parse(start) - 86400000, until = Math.min(Date.parse(at), Date.parse(item.endedAt || at));
  const restraints = (record.specialties || []).filter(entry => entry.kind === 'restraint' &&
    item.encounterId && entry.encounterId === item.encounterId && entry.patientId === item.patientId &&
    ['Active', 'Ended'].includes(entry.status) && Date.parse(entry.values.start) >= from && Date.parse(entry.values.start) <= until)
    .map(entry => ({ method: entry.values.method, start: entry.values.start, endedAt: Date.parse(entry.endedAt) <= until ? entry.endedAt : null }));
  return {
    kind: item.kind, patient: { name: record.patient.name, personalCode: record.patient.personalCode },
    values: { start, basis, grounds, patientInformedAt, representative, courtId },
    entries: item.entries.filter(entry => Date.parse(entry.time) <= until).map(({ time, examinerId, by }) => ({ time, examinerId, by })),
    restraints, permittedUntil: permittedEnd(item), author: item.author,
  };
}
export const contactKey = name => (name || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const phoneKey = contact => {
  const digits = (contact.phone || '').replace(/\D/g, '').replace(/^00/, '');
  return digits.replace(/^372(?=\d{7,8}$)/, '');
};
// A legacy contact with a different spelling or an old phone number can link
// two entries. Carry a refusal through each match, independent of list order.
function matchingContacts(contacts, selected) {
  const matches = new Set(selected);
  for (const known of matches) {
    const key = contactKey(known.name), phone = phoneKey(known);
    for (const item of contacts) {
      if ((key && key === contactKey(item.name)) || (phone && phone === phoneKey(item))) matches.add(item);
    }
  }
  return matches;
}
export function disclosureContacts(patient) {
  const people = new Map(), primary = patient.contact?.nextOfKin;
  const contacts = [...(primary?.name ? [primary] : []), ...(patient.contacts || [])];
  const refused = matchingContacts(contacts, contacts.filter(item => item.information === 'No'));
  for (const contact of contacts) {
    const key = contactKey(contact.name);
    if (!key) continue;
    const previous = people.get(key);
    if (previous && contact.information !== 'Yes') continue;
    people.set(key, refused.has(contact) ? { ...contact, information: 'No' } : contact);
  }
  return [...people.values()];
}
// A typed recipient such as "Kaido Tamm, former partner" or "Kaido" names a refused contact.
export function refusedContact(patient, recipient) {
  const key = contactKey(recipient);
  return key ? disclosureContacts(patient).find(item => item.information === 'No' && (key.includes(contactKey(item.name)) || contactKey(item.name).startsWith(key))) : undefined;
}
export function relativeNoticeRecipients(patient) {
  const contacts = disclosureContacts(patient), primary = patient.contact?.nextOfKin;
  const kin = primary?.name ? matchingContacts(contacts, [primary]) : new Set();
  return contacts.filter(contact => contact.information === 'Yes' || (!kin.has(contact) && contact.information !== 'No'));
}

export function involuntaryState(record, now = getDemoNow()) {
  const end = permittedEnd(record), hoursLeft = (Date.parse(end) - Date.parse(now)) / 3600000;
  const noticeSent = (record.messages || []).some(item => item.key === 'courtNotice');
  const relativeNoticeDue = new Date(Date.parse(record.values.start) + 12 * 3600000).toISOString(), assessmentDue = new Date(Date.parse(record.values.start) + 24 * 3600000).toISOString();
  const assessed = (record.entries || []).some(entry => entry.examinerId && entry.examinerId !== record.authorId), relativeNotified = (record.messages || []).some(entry => entry.key === 'relativeNotice');
  return { end, hoursLeft, relativeNoticeDue, assessmentDue, assessed, relativeNotified, expired: record.status === 'Active' && hoursLeft <= 0, noticeSent, courtNeeded: record.status === 'Active' && !record.extension && record.values.basis === 'Emergency decision (up to 48 hours)' };
}

// Candidate search: patients matching age, sex, active diagnoses (ICD-10 prefixes) and a latest laboratory value.
const compare = { '>': (a, b) => a > b, '>=': (a, b) => a >= b, '<': (a, b) => a < b, '<=': (a, b) => a <= b };
export const operators = Object.keys(compare);
// Criteria as the server accepts them: thresholds are numbers or empty, the rest short text (codes may be a list).
export function checkCandidateCriteria(input) {
  const numbers = ['ageMin', 'ageMax', 'value', 'fieldValue'], texts = ['sex', 'include', 'exclude', 'testId', 'operator', 'medication', 'fieldId', 'fieldOperator'];
  const shortText = value => typeof value === 'string' && value.length <= 120;
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !numbers.includes(key) && !texts.includes(key))
    || numbers.some(key => input[key] != null && !Number.isFinite(input[key]))
    || texts.some(key => input[key] != null && !shortText(input[key]) && !(Array.isArray(input[key]) && input[key].length <= 30 && input[key].every(shortText)))) fail(400, 'Choose the candidate search criteria.');
  return input;
}
export function studyCandidates(records, criteria, formValues = []) {
  if ((criteria.testId && !Number.isFinite(criteria.value)) || (criteria.fieldId && !Number.isFinite(criteria.fieldValue))) fail(400, 'Enter a numeric threshold for every selected field.');
  const codes = value => (Array.isArray(value) ? value : String(value || '').split(/[\s,;]+/)).map(item => item.trim().toUpperCase()).filter(Boolean);
  const include = codes(criteria.include), exclude = codes(criteria.exclude);
  const medication = String(criteria.medication || '').trim();
  return records.flatMap(record => {
    const { patient } = record, active = (record.diagnoses || []).filter(item => item.status === 'Active').map(item => item.code);
    if (patient.unknown || patient.mergedInto || record.restricted) return [];
    if (Number.isFinite(criteria.ageMin) && patient.age < criteria.ageMin) return [];
    if (Number.isFinite(criteria.ageMax) && patient.age > criteria.ageMax) return [];
    if (criteria.sex && patient.sex !== criteria.sex) return [];
    const matched = active.filter(code => include.some(prefix => code.startsWith(prefix)));
    if (include.length && !matched.length) return [];
    if (active.some(code => exclude.some(prefix => code.startsWith(prefix)))) return [];
    if (medication) {
      const medicines = (record.medications || []).filter(item => item.status === 'Active' && Date.parse(item.start) <= Date.parse(getDemoNow()) && (!item.end || Date.parse(item.end) > Date.parse(getDemoNow())))
        .map(item => ({ id: item.drugId || item.id, name: item.name, products: [{ form: item.form || '', route: item.route || '' }] }));
      if (!searchFormulary(medication, medicines, drug => [drug.name, recordText(drug.name, 'en'), recordText(drug.name, 'et'), drug.id]).length) return [];
    }
    let field = null;
    if (criteria.fieldId) {
      field = formValues.filter(item => item.patientId === patient.id && item.fieldId === criteria.fieldId && item.type === 'Number').toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
      if (!field || !Number.isFinite(field.value) || !compare[criteria.fieldOperator]?.(field.value, criteria.fieldValue)) return [];
    }
    let lab = null;
    if (criteria.testId) {
      lab = (record.observations || []).filter(item => item.testId === criteria.testId && (!item.status || releasedStatuses.includes(item.status))).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1) || null;
      if (!lab || !compare[criteria.operator]?.(lab.value, criteria.value)) return [];
    }
    const enrolled = (record.specialties || []).filter(item => item.kind === 'studyEnrolment' && ['Screening', 'Enrolled'].includes(item.status)).map(item => item.values.studyId);
    return [{ patientId: patient.id, name: patient.name, age: patient.age, sex: patient.sex, diagnoses: matched, lab: lab ? { value: lab.value, time: lab.time } : null, field: field ? { label: field.label, value: field.value, time: field.at, code: field.code } : null, enrolled }];
  });
}
// Study visits from the consent date, with the visit entries already documented.
export function studyVisits(enrolment) {
  const chosen = study(enrolment.values.studyId);
  return (chosen?.visits || []).map(([offset, label]) => ({ label, date: addDays(enrolment.values.consentDate, offset), done: (enrolment.entries || []).some(item => item.procedure === label) }));
}

export function screeningDue(record, on = tallinnDate(getDemoNow())) {
  const { patient } = record, done = (record.specialties || []).filter(item => item.kind === 'screening');
  return programmes.filter(item => (!item.sex || item.sex === patient.sex) && patient.age >= item.ageMin && patient.age <= item.ageMax && !patient.unknown)
    .filter(item => !done.some(entry => entry.values.programmeId === item.id && (entry.values.attended || entry.values.invited) > addDays(on, -365 * item.years)));
}

// Badges for the chart header.
const tallinnClock = instant => { const value = tallinnMinute(instant); return `${value.slice(8, 10)}.${value.slice(5, 7)} ${value.slice(11)}`; };
// SIM14 0A2, 4O1: after the birth of an RhD-negative mother's baby whose group is RhD positive or not yet known (cord blood result,
// else the baby's recorded group), anti-D is due within 72 hours until a dose is recorded on her chart.
export function antiDDue(record, { records = [], labResults = [] } = {}) {
  const items = record.specialties || [], pregnancy = items.findLast(item => item.kind === 'pregnancy' && item.status !== 'Entered in error');
  if (pregnancy?.values.rhesus !== 'Negative' && !/-$/.test(record.patient.bloodType || '')) return null;
  const birth = items.findLast(item => item.kind === 'birth' && item.status !== 'Entered in error' && item.values?.birthTime);
  if (!birth) return null;
  const baby = records.find(item => item.patient.id === birth.newbornId);
  const babyGroup = labResults.filter(row => baby && row.patientId === baby.patient.id && row.groupScreen?.bloodGroup && ['Released', 'Amended'].includes(row.status)).at(-1)?.groupScreen.bloodGroup || baby?.patient.bloodType;
  if (/-$/.test(babyGroup || '')) return null;
  const antiD = new Set((record.medications || []).filter(item => item.drugId === 'anti-d').map(item => item.id));
  if ((record.doseRecords || []).some(dose => dose.action === 'given' && antiD.has(dose.medicationId) && Date.parse(dose.time) >= Date.parse(birth.values.birthTime))) return null;
  return { birthId: birth.id, dueAt: new Date(Date.parse(birth.values.birthTime) + 72 * 3600000).toISOString(), babyGroup: babyGroup && babyGroup !== 'Unknown' ? babyGroup : null };
}
// A checked order describes all observations in its log. Changing its terms
// would retrospectively relabel those checks. Assignment remains editable.
export const fixedObservationFields = item => item?.kind === 'observation' && item.entries?.length
  ? ['start', 'observationLevel', 'observationMinutes', 'orderedById'] : [];
export const isObserverOrder = item => ['observation', 'restraint'].includes(item.kind);
export const observerOrderForTask = (task, record) => (record?.specialties || [])
  .find(item => isObserverOrder(item) && item.taskIds?.includes(task.id));

// An active observation or restraint with an interval: the next check falls due one interval after the last entry (or the start).
export function observationCheckDue(item) {
  if (!['observation', 'restraint'].includes(item.kind) || item.status !== 'Active' || !item.values.observationMinutes) return null;
  return new Date(Math.max(Date.parse(item.values.start), ...(item.entries || []).map(entry => Date.parse(entry.time))) + item.values.observationMinutes * 60000).toISOString();
}
// The time of the next check entered after one was saved: one interval later, never past now, so missed checks are caught up in order.
export function nextCheckTime(item, savedAt, now) {
  const next = Date.parse(savedAt) + (item.values?.observationMinutes || 0) * 60000;
  return new Date(item.values?.observationMinutes && Number.isFinite(next) ? Math.min(next, Date.parse(now)) : Date.parse(now)).toISOString();
}
const checkOverdue = (item, now) => { const due = observationCheckDue(item); return due && Date.parse(due) < Date.parse(now) ? due : null; };
const wardId = record => departments.flatMap(unit => unit.wards).find(ward => ward.label === record.patient.location?.ward)?.id;
export function specialtyBadges(record, now = getDemoNow(), context = {}) {
  const active = (record.specialties || []).filter(item => !['Withdrawn', 'Completed', 'Closed', 'Ended', 'Stopped', 'Not proceeding', 'Recovery completed', 'Returned from leave', 'Cancelled'].includes(item.status));
  const badges = [];
  // SIM14 4O17: the pregnancy ends with its birth record.
  const born = (record.specialties || []).some(item => item.kind === 'birth' && item.status !== 'Entered in error' && item.values?.birthTime);
  const antiD = antiDDue(record, context);
  if (antiD) badges.push({ text: 'RhD negative · anti-D due by {time}', params: { time: tallinnClock(antiD.dueAt) }, tone: 'red', id: antiD.birthId });
  for (const item of active) {
    if (item.kind === 'safetyPlan') badges.push({ text: 'Safety plan active', tone: 'teal', id: item.id });
    if (item.kind === 'restraint') badges.push({ text: 'Restraint: {method}', params: { method: item.values.method }, tone: 'red', id: item.id });
    if (item.kind === 'observation') badges.push({ text: 'Observation: {level}', params: { level: item.values.observationLevel }, tone: 'amber', id: item.id });
    if (checkOverdue(item, now)) badges.push({ text: 'Observation check overdue', tone: 'red', id: item.id });
    if (item.kind === 'studyEnrolment') badges.push({ text: 'Clinical study: {study}', params: { study: item.values.studyId }, tone: 'teal', id: item.id });
    // Away: the latest entry is leaving the ward; overdue once the agreed return time has passed.
    if (item.kind === 'leave') {
      const event = (item.entries || []).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1)?.event;
      const missing = item.status === 'Did not return' || event === 'Did not return on time' || (event === 'Left the ward' && Date.parse(item.values.until) < Date.parse(now));
      if (missing) badges.push({ text: 'Did not return from leave', tone: 'red', id: item.id });
      else if (event === 'Left the ward') badges.push({ text: 'On leave until {time}', params: { time: tallinnClock(item.values.until) }, tone: 'amber', id: item.id });
    }
    // Under a court order the badge names its last day instead of the 48-hour countdown.
    if (item.kind === 'involuntary') {
      const state = involuntaryState(item, now);
      badges.push(state.expired ? { text: 'Involuntary treatment: time limit passed', tone: 'red', id: item.id } : state.courtNeeded ? { text: 'Involuntary treatment: {hours} h left (until {time})', params: { hours: Math.floor(state.hoursLeft), time: tallinnClock(state.end) }, tone: 'amber', id: item.id } : { text: 'Involuntary treatment until {date}', params: { date: tallinnClock(state.end).slice(0, 5) }, tone: 'amber', id: item.id });
      // Legal deadlines; status-only copies (no grounds) cannot tell, so they get none.
      if (item.values.grounds && item.status === 'Active') {
        if (!state.relativeNotified && Date.parse(state.relativeNoticeDue) < Date.parse(now)) badges.push({ text: 'Relatives not notified: deadline passed', tone: 'red', id: item.id, legal: true });
        if (!state.assessed && Date.parse(state.assessmentDue) < Date.parse(now)) badges.push({ text: 'Independent assessment overdue', tone: 'red', id: item.id, legal: true });
      }
    }
    if (item.kind === 'pregnancy' && !born) { const age = gestation(item.values.lmp, tallinnDate(now)); badges.push({ text: item.values.rhesus === 'Negative' ? 'Pregnancy {weeks}+{days} weeks · RhD negative' : 'Pregnancy {weeks}+{days} weeks', params: age, tone: 'teal', id: item.id }); }
    if (item.kind === 'dietOrder' && item.values.restrictions.includes('nbm')) badges.push({ text: 'Nil by mouth', tone: 'amber', id: item.id });
    // SIM13 3N1: an active stroke pathway is a time-critical flag for everyone who opens the chart.
    if (item.kind === 'stroke' && item.status === 'Active') badges.push({ text: 'Stroke pathway · onset {time}', params: { time: tallinnClock(item.values.onset) }, tone: 'red', id: item.id });
    if (item.kind === 'kidneyReplacement') {
      const values = item.values;
      if (values.transplantedOn) badges.push({ text: 'Kidney transplant', tone: 'teal', id: item.id });
      else if (values.dialysisStart) badges.push(krtPaused(item) ? { text: 'Dialysis paused: {method}', params: { method: values.dialysisMethod }, tone: 'amber', id: item.id } : { text: 'Dialysis: {method}', params: { method: values.dialysisMethod }, tone: 'teal', id: item.id });
      else if (values.predialysis) badges.push({ text: 'Predialysis programme', tone: 'teal', id: item.id });
      if (values.waitlistedOn && !values.transplantedOn) badges.push({ text: 'Kidney transplant waiting list', tone: 'teal', id: item.id });
    }
    if (item.kind === 'peritonitis' && !item.values.resolvedOn) badges.push({ text: 'PD peritonitis', tone: 'amber', id: item.id });
  }
  for (const item of screeningDue(record, tallinnDate(now))) badges.push({ text: 'Screening due: {programme}', params: { programme: item.label }, tone: 'neutral', group: 'screening' });
  return badges;
}

// Work items derived from the records, for the signed-in user's Tasks.
export function specialtyTasks(records, user, now = getDemoNow(), { appointments = [], people = staff } = {}) {
  const today = tallinnDate(now), soon = addDays(today, 7), tasks = [];
  for (const record of records) {
    const patientId = record.patient.id;
    for (const item of record.specialties || []) {
      // Donation tasks may legitimately continue after a death; routine care reminders do not.
      if (record.encounters?.some(encounter => encounter.dischargeDestination === 'Deceased') && item.kind !== 'donation') continue;
      if (item.kind === 'nutritionPlan' && item.authorId === user?.id && item.values.reassessOn <= addDays(today, 1)) tasks.push({ patientId, id: item.id, time: item.values.reassessOn + 'T09:00:00+02:00', text: 'Nutrition reassessment due' });
      if (item.kind === 'homeNutrition' && item.status !== 'Stopped' && item.values.responsibleId === user?.id && item.values.nextContact <= addDays(today, 1)) tasks.push({ patientId, id: item.id, time: item.values.nextContact + 'T09:00:00+02:00', text: 'Home nutrition contact due' });
      // A missed check reaches the observer, the author and the nurses of the patient's ward (the observer may be busy elsewhere).
      const overdue = checkOverdue(item, now);
      if (overdue && (item.values.nurseId === user?.id || item.authorId === user?.id || (isNurse(user) && wardId(record) && wardId(record) === (user.wardCover?.wardId ?? user.wardId)))) tasks.push({ patientId, id: item.id, time: overdue, text: 'Observation check overdue' });
      // The deciding psychiatrist and the stay's responsible doctor get the deadlines; the records office sends the court notice.
      if (item.kind === 'involuntary' && item.status === 'Active' && releasesRecords(user)) {
        const state = involuntaryState(item, now);
        if (state.courtNeeded && !state.noticeSent) tasks.push({ patientId, id: item.id, time: state.end, text: 'Send the court notice and apply for a court order' });
      } else if (item.kind === 'involuntary' && item.status === 'Active' && (item.authorId === user?.id || record.encounters?.some(encounter => encounter.status === 'Active' && encounter.responsibleUserId === user?.id))) {
        const state = involuntaryState(item, now);
        if (!state.relativeNotified) tasks.push({ patientId, id: item.id, time: state.relativeNoticeDue, text: 'Record notification of relatives or the legal representative' });
        if (!state.assessed) tasks.push({ patientId, id: item.id, time: state.assessmentDue, text: 'Independent psychiatric assessment due' });
        if (state.expired) tasks.push({ patientId, id: item.id, time: state.end, text: 'Involuntary treatment time limit passed: end it or record a court order' });
        else if (state.courtNeeded && state.hoursLeft <= 24) tasks.push({ patientId, id: item.id, time: state.end, text: state.noticeSent ? 'Court decision needed before the 48-hour limit' : 'Send the court notice and apply for a court order' });
      }
      if (item.kind === 'kidneyReplacement' && item.status === 'Active' && item.values.responsibleId === user?.id && item.values.predialysis && !nephrologyVisitWithin(record, appointments, people, now)) tasks.push({ patientId, id: item.id, time: now, text: 'Predialysis: no nephrology visit in 6 months, order control tests' });
      if (item.kind === 'transplantFollowUp' && item.status === 'Active' && item.values.responsibleId === user?.id) {
        const state = followUpState(item, record, now), due = state.controls.filter(control => control.overdue);
        if (due.length) tasks.push({ patientId, id: item.id, time: due[0].due + 'T09:00:00+02:00', text: 'Transplant follow-up: control tests due' });
        for (const entry of state.planned.filter(entry => entry.due <= soon)) tasks.push({ patientId, id: item.id, time: entry.due + 'T09:00:00+02:00', text: 'Transplant follow-up: {visit}', params: { visit: entry.event } });
      }
      if (item.kind === 'donation') (item.entries || []).forEach((entry, index) => { if (!entry.done && entry.assigneeId === user?.id) tasks.push({ patientId, id: item.id, time: entry.due, text: 'Donation task: {task}', params: { task: entry.task }, entry: index }); });
      if (item.kind === 'studyEnrolment' && ['Screening', 'Enrolled'].includes(item.status)) {
        const chosen = study(item.values.studyId);
        if (!chosen?.teamIds.includes(user?.id)) continue;
        for (const visit of studyVisits(item)) if (!visit.done && visit.date >= addDays(today, -14) && visit.date <= soon) tasks.push({ patientId, id: item.id, time: visit.date + 'T09:00:00+02:00', text: 'Study visit due: {visit} ({study})', params: { visit: visit.label, study: chosen.id } });
        // A study patient admitted after enrolment: the study team is told.
        for (const encounter of record.encounters.filter(entry => entry.type === 'Inpatient' && entry.status === 'Active' && tallinnDate(entry.start) >= item.values.consentDate)) tasks.push({ patientId, id: item.id, time: encounter.start, text: 'Study patient admitted ({study})', params: { study: chosen.id } });
      }
    }
  }
  return tasks.toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

// Demo modality worklist (DICOM MWL) entries for cath-lab and echocardiography bookings.
export function modalityWorklist({ operations = [], appointments = [], records = [] }) {
  const patient = id => records.find(item => item.patient.id === id)?.patient;
  const rows = [
    ...operations.filter(item => item.theatreId === 'ANGIO' && item.start && item.status !== 'Cancelled').map(item => ({ id: item.id, patientId: item.patientId, start: item.start, modality: 'XA', station: 'ANGIO-1', procedure: item.label })),
    ...appointments.filter(item => item.deviceId === 'echo' && !['Cancelled', 'No-show'].includes(item.status)).map(item => ({ id: item.id, patientId: item.patientId, start: item.start, modality: 'US', station: 'ECHO-1', procedure: item.reason || item.visitType })),
  ];
  return rows.filter(row => patient(row.patientId)).toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start)).map(row => {
    const person = patient(row.patientId), [family, ...given] = person.name.split(' ').reverse();
    const when = row.start.replace(/[-:]/g, '');
    return { ...row, name: person.name, tags: [['0008,0050', 'Accession number', `MWL-${row.id}`], ['0010,0010', 'Patient name', `${family.toUpperCase()}^${given.reverse().join(' ').toUpperCase()}`], ['0010,0020', 'Patient ID', person.personalCode], ['0010,0030', 'Birth date', (person.dob || '').replace(/-/g, '')], ['0040,0001', 'Scheduled station', row.station], ['0040,0002', 'Scheduled start date', when.slice(0, 8)], ['0040,0003', 'Scheduled start time', when.slice(9, 13)], ['0008,0060', 'Modality', row.modality], ['0040,0007', 'Procedure description', row.procedure]] };
  });
}

export { parsePersonalCode };
