// R7 medication chart rules, shared by the browser and the API: register data of the demo formulary, decision support,
// chart order and groups, the ward medication report, the prescription centre and national medication list mocks,
// adverse drug reactions and blood products. Every value here is demonstration data, not dosing guidance.
import { medicationFrequency } from './medication-frequency.js';
import { findIcd10 } from './icd10.js';
import { ageOn } from './adt.js';
import { ehifResponse } from './patient-case.js';
import { t, recordText } from './i18n.js';
import { studies } from './specialties.js';
import { departments, locatedIn } from './wards.js';
import { administrationTimes, prnLimits, formulary, tallinnMinute, defaultDoseTimes, doseAllowed, dosesPerDay, getDemoNow, isCurrentMedication, sameRoute, doseSchedule, plannedDoses, addDays, tallinnDate, infusionState, tallinnTimeToISO, homeSources, findAllergy, homeDetails, homeSequential, hospitalStop, tests, vitalSigns, homeCourseEnded, timedDose } from './model.js';

export function doseEndLabel(timing, time) {
  if (timing.outcome === 'closed') return t('Order ended {time} · dose end unconfirmed', { time });
  if (timing.outcome === 'stop') return t('Stopped early {time}', { time });
  if (timing.outcome === 'complete') return t('Finished {time}', { time });
  return t('Expected end {time}', { time });
}

// ---------------------------------------------------------------- register extract (demo)
// A demo extract shaped like the State Agency of Medicines register: ATC code, active ingredients, a pharmacy nomenclature
// code, a demo Health Insurance Fund code, ward stock and a package GTIN (EAN-13 with the Estonian GS1 prefix 474) per route.
export const registerSource = 'State Agency of Medicines register (demo extract, 1 Dec 2026)';
export const registerLink = 'https://www.ravimiregister.ee/';
export const adverseReactionLink = 'https://www.ravimiamet.ee/';
const ean = body => body + (10 - [...body].reduce((sum, digit, index) => sum + Number(digit) * (index % 2 ? 3 : 1), 0) % 10) % 10;
const entry = (atc, ingredients, number, routes, more = {}) => ({ atc, ingredients, nomenclature: `NOM-${number}`, hifCode: `HK-DEMO-${number}`, gtin: Object.fromEntries(routes.map((route, index) => [route, ean(`474000${number}${index}`.slice(0, 12).padEnd(12, '0'))])), inStock: true, restricted: false, highRisk: false, doubleCheck: false, controlled: false, instructions: '', ...more });
export const register = {
  paracetamol: entry('N02BE01', ['paracetamol'], '10101', ['Oral', 'IV', 'Nasogastric'], { instructions: 'IV: infuse over 15 minutes.' }),
  ibuprofen: entry('M01AE01', ['ibuprofen'], '10102', ['Oral'], { instructions: 'Give with or after food.' }),
  naproxen: entry('M01AE02', ['naproxen'], '10169', ['Oral'], { instructions: 'Give with or after food.' }),
  morphine: entry('N02AA01', ['morphine'], '10103', ['Oral', 'IV', 'Subcutaneous', 'IV infusion'], { highRisk: true, doubleCheckAbove: '20 mg', controlled: true, generalInstructions: 'Check respiratory rate and sedation before and after.', instructions: 'IV: give slowly over 4 to 5 minutes. Check respiratory rate and sedation before and after.' }),
  ondansetron: entry('A04AA01', ['ondansetron'], '10104', ['Oral', 'IV'], { instructions: 'IV: give slowly over at least 30 seconds.' }),
  dexamethasone: entry('H02AB02', ['dexamethasone'], '10159', ['Oral', 'IV'], { instructions: 'Give in the morning with food; it raises blood glucose.' }),
  metoclopramide: entry('A03FA01', ['metoclopramide'], '10105', ['Oral', 'IV'], { instructions: 'IV: give as a slow bolus over at least 3 minutes.' }),
  omeprazole: entry('A02BC01', ['omeprazole'], '10106', ['Oral', 'IV', 'Nasogastric'], { instructions: 'IV: reconstitute and infuse over 20 to 30 minutes.' }),
  amoxicillin: entry('J01CA04', ['amoxicillin'], '10107', ['Oral', 'IV'], { instructions: 'IV: slow injection over 3 to 4 minutes or infusion over 30 to 60 minutes.' }),
  'co-amoxiclav': entry('J01CR02', ['amoxicillin', 'clavulanic acid'], '10108', ['Oral', 'IV'], { instructions: 'IV: slow injection over 3 to 4 minutes or infusion over 30 to 40 minutes.' }),
  ceftriaxone: entry('J01DD04', ['ceftriaxone'], '10109', ['IV'], { instructions: 'Infuse over 30 minutes. Do not mix with or give in the same line as calcium-containing solutions.' }),
  meropenem: entry('J01DH02', ['meropenem'], '10110', ['IV'], { inStock: false, restricted: true, instructions: 'Reconstitute with water for injection; give as a bolus over about 5 minutes or infuse over 15 to 30 minutes.' }),
  enoxaparin: entry('B01AB05', ['enoxaparin'], '10111', ['Subcutaneous'], { instructions: 'Inject deep subcutaneously into the abdominal wall; do not expel the air bubble; rotate sites.' }),
  furosemide: entry('C03CA01', ['furosemide'], '10112', ['Oral', 'IV'], { instructions: 'IV: give slowly, no faster than 4 mg per minute.' }),
  amlodipine: entry('C08CA01', ['amlodipine'], '10113', ['Oral', 'Nasogastric']),
  ramipril: entry('C09AA05', ['ramipril'], '10114', ['Oral', 'Nasogastric'], { instructions: 'Check blood pressure before giving.' }),
  insulin: entry('A10AB01', ['insulin'], '10122', ['IV'], { highRisk: true, doubleCheckAbove: '30 IU' }),
  heparin: entry('B01AB01', ['heparin'], '10123', ['IV'], { highRisk: true, doubleCheckAbove: '10000 IU' }),
  telmisartan: entry('C09CA07', ['telmisartan'], '10121', ['Oral']),
  atorvastatin: entry('C10AA05', ['atorvastatin'], '10115', ['Oral', 'Nasogastric']),
  lactulose: entry('A06AD11', ['lactulose'], '10116', ['Oral', 'Nasogastric']),
  saline: entry('B05BB01', ['sodium chloride'], '10117', ['IV']),
  ringer: entry('B05BB01', ['sodium lactate', 'sodium chloride', 'potassium chloride', 'calcium chloride'], '10118', ['IV']),
  'plasma-lyte': entry('B05BB01', ['sodium chloride', 'sodium gluconate', 'sodium acetate', 'potassium chloride', 'magnesium chloride'], '10158', ['IV']),
  glucose: entry('B05BA03', ['glucose'], '10119', ['IV']),
  noradrenaline: entry('C01CA03', ['noradrenaline'], '10120', ['IV'], { inStock: true, instructions: 'Central line preferred, on a dedicated lumen. Never flush the line.' }),
  apixaban: entry('B01AF02', ['apixaban'], '10125', ['Oral', 'Nasogastric']), // high-alert; pharmacy may set the high-risk flag
  bisoprolol: entry('C07AB07', ['bisoprolol'], '10126', ['Oral'], { instructions: 'Check heart rate and blood pressure before giving; withhold if the pulse is under 50/min.' }),
  metoprolol: entry('C07AB02', ['metoprolol'], '10127', ['Oral', 'IV'], { instructions: 'IV: give slowly over 1 to 2 minutes with heart rate and blood pressure monitoring.' }),
  metformin: entry('A10BA02', ['metformin'], '10128', ['Oral'], { instructions: 'Give with meals. Withhold while fasting and before iodinated contrast.' }),
  colecalciferol: entry('A11CC05', ['colecalciferol'], '10129', ['Oral']),
  cefazolin: entry('J01DB04', ['cefazolin'], '10130', ['IV'], { instructions: 'Surgical prophylaxis: give within 60 minutes before incision.' }),
  clindamycin: entry('J01FF01', ['clindamycin'], '10131', ['Oral', 'IV'], { instructions: 'IV: dilute and infuse over at least 20 minutes.' }),
  codeine: entry('R05DA04', ['codeine'], '10192', ['Oral'], { highRisk: true, controlled: true, generalInstructions: 'Check respiratory rate and sedation before and after.' }),
  oxycodone: entry('N02AA05', ['oxycodone'], '10132', ['Oral'], { highRisk: true, doubleCheckAbove: '40 mg', controlled: true, generalInstructions: 'Check respiratory rate and sedation before and after.' }),
  // SIM14: the magnesium infusion for pre-eclampsia needs hourly toxicity checks.
  'magnesium-sulfate': entry('A12CC02', ['magnesium sulfate'], '10133', ['IV', 'IV infusion'], { highRisk: true, doubleCheckAbove: '4 g', instructions: 'Infuse a dose of 2 to 4 g over at least 20 minutes. During the infusion check patellar reflexes, respiratory rate and urine output every hour; stop and call the doctor if reflexes are absent, breathing is under 12/min or urine is under 30 mL/h. Keep calcium gluconate at the bedside.' }),
  haloperidol: entry('N05AD01', ['haloperidol'], '10134', ['Oral', 'Subcutaneous'], { instructions: 'Check the QT interval before regular use.' }),
  'potassium-chloride': entry('A12BA01', ['potassium chloride'], '10136', ['Oral'], { instructions: 'Swallow whole with a glass of water, with or after food. Check the latest potassium result.' }),
  'alendronic-acid': entry('M05BA04', ['alendronic acid'], '10137', ['Oral'], { instructions: 'Give on waking with a full glass of plain water, at least 30 minutes before food or other medicines; the patient stays upright for 30 minutes.' }),
  macrogol: entry('A06AD15', ['macrogol'], '10135', ['Oral'], { instructions: 'Dissolve the sachet in 125 mL of water.' }),
  // Every formulary medicine needs an entry here: the Formulary tab and barcode checks read it.
  tacrolimus: entry('L04AD02', ['tacrolimus'], '10138', ['Oral']),
  ciclosporin: entry('L04AD01', ['ciclosporin'], '10139', ['Oral']),
  mycophenolate: entry('L04AA06', ['mycophenolate mofetil'], '10140', ['Oral']),
  prednisolone: entry('H02AB06', ['prednisolone'], '10141', ['Oral']),
  // Enteral nutrition has no ATC code; it groups with Other.
  'enteral-feed': entry('', ['enteral nutrition'], '10124', ['Nasogastric'], { instructions: 'Head of bed at 30° or more. Check tube position before starting; flush with 30 mL water every 4 hours.' }),
  'breast-milk': entry('', ['breast milk'], '10190', ['Nasogastric', 'Oral'], { instructions: 'Nasogastric: check tube position and aspirate before each feed.' }),
  'infant-formula': entry('', ['infant formula'], '10191', ['Nasogastric', 'Oral'], { instructions: 'Nasogastric: check tube position and aspirate before each feed.' }),
  vancomycin: entry('J01XA01', ['vancomycin'], '10142', ['IV', 'Intraperitoneal', 'Oral'], { generalInstructions: 'Dose by vancomycin levels.', instructions: 'IV: infuse over at least 60 minutes, no faster than 10 mg per minute. Dose by vancomycin levels.' }),
  ceftazidime: entry('J01DD02', ['ceftazidime'], '10143', ['IV', 'Intraperitoneal'], { instructions: 'IV: inject over 3 to 5 minutes or infuse over 15 to 30 minutes.' }),
  clarithromycin: entry('J01FA09', ['clarithromycin'], '10144', ['Oral']),
  warfarin: entry('B01AA03', ['warfarin'], '10145', ['Oral'], { highRisk: true, instructions: 'Give at 18:00. Check the latest INR before giving.' }),
  'insulin-glargine': entry('A10AE04', ['insulin glargine'], '10146', ['Subcutaneous'], { highRisk: true, doubleCheckAbove: '80 IU', instructions: 'Check capillary glucose before giving.' }),
  'insulin-aspart': entry('A10AB05', ['insulin aspart'], '10147', ['Subcutaneous'], { highRisk: true, doubleCheckAbove: '30 IU', instructions: 'Give with the meal; correction doses by the capillary glucose scale.', correctionScale: '8: 1; 10: 2; 12: 3; 14: 4; 16: 5; 18: 6; 20: 8' }),
  phytomenadione: entry('B02BA01', ['phytomenadione'], '10148', ['Oral', 'IV', 'Intramuscular'], { instructions: 'IV: give slowly over at least 30 seconds.' }),
  'glucose-20': entry('B05BA03', ['glucose'], '10149', ['IV'], { instructions: 'Recheck capillary glucose 15 minutes after the dose.' }),
  darbepoetin: entry('B03XA02', ['darbepoetin alfa'], '10150', ['Subcutaneous', 'IV']),
  'calcium-acetate': entry('V03AE07', ['calcium acetate'], '10151', ['Oral'], { instructions: 'Give with meals.' }),
  alfacalcidol: entry('A11CC03', ['alfacalcidol'], '10152', ['Oral']),
  pantoprazole: entry('A02BC02', ['pantoprazole'], '10153', ['Oral', 'IV', 'IV infusion']),
  // Each strength is its own osmotic agent, so two bags of a regimen do not count as a duplicate.
  'physioneal-136': entry('B05DB', ['glucose 13.6 mg/mL (peritoneal dialysis)'], '10154', ['Intraperitoneal'], { instructions: 'Warm the bag to body temperature. Record the fill and drain volumes in Fluid balance (peritoneal dialysis fill and drain) with the appearance in the note; send cloudy effluent for cell count.' }),
  'physioneal-227': entry('B05DB', ['glucose 22.7 mg/mL (peritoneal dialysis)'], '10155', ['Intraperitoneal'], { instructions: 'Warm the bag to body temperature. Record the fill and drain volumes in Fluid balance (peritoneal dialysis fill and drain) with the appearance in the note; send cloudy effluent for cell count.' }),
  extraneal: entry('B05DB', ['icodextrin'], '10156', ['Intraperitoneal'], { instructions: 'Warm the bag to body temperature. Record the fill and drain volumes in Fluid balance (peritoneal dialysis fill and drain) with the appearance in the note; send cloudy effluent for cell count.' }),
  'glucose-10': entry('B05BA03', ['glucose'], '10160', ['IV'], { instructions: 'Hypoglycaemia: adults 150 to 200 mL over 15 minutes; newborns 2 mL/kg over 5 to 10 minutes. Then recheck capillary glucose.' }),
  ertapenem: entry('J01DH03', ['ertapenem'], '10161', ['IV'], { inStock: false, restricted: true, instructions: 'Reconstitute 1 g in 10 mL and dilute in 50 mL sodium chloride 0.9 %; infuse over 30 minutes.' }),
  sertraline: entry('N06AB06', ['sertraline'], '10162', ['Oral']),
  gliclazide: entry('A10BB09', ['gliclazide'], '10163', ['Oral'], { instructions: 'Give with breakfast. Withhold while fasting; check capillary glucose.' }),
  levothyroxine: entry('H03AA01', ['levothyroxine'], '10164', ['Oral'], { instructions: 'Give on an empty stomach, 30 minutes before breakfast.' }),
  tiotropium: entry('R03BB04', ['tiotropium'], '10165', ['Inhaled']),
  salbutamol: entry('R03AC02', ['salbutamol'], '10166', ['Inhaled']),
  loperamide: entry('A07DA03', ['loperamide'], '10167', ['Oral'], { instructions: 'Exclude infective diarrhoea first (C. difficile in hospital).' }),
  filgrastim: entry('L03AA02', ['filgrastim'], '10168', ['Subcutaneous'], { inStock: false }),
  aspirin: entry('B01AC06', ['acetylsalicylic acid'], '10170', ['Oral', 'Nasogastric'], { instructions: 'Give with or after food.' }),
  ticagrelor: entry('B01AC24', ['ticagrelor'], '10171', ['Oral', 'Nasogastric']),
  clopidogrel: entry('B01AC04', ['clopidogrel'], '10172', ['Oral', 'Nasogastric']),
  fondaparinux: entry('B01AX05', ['fondaparinux'], '10173', ['Subcutaneous'], { highRisk: true }),
  nitroglycerin: entry('C01DA02', ['glyceryl trinitrate'], '10174', ['Sublingual', 'IV infusion'], { instructions: 'Check blood pressure before each dose; hold if systolic pressure is 100 mmHg or below.' }),
  tamsulosin: entry('G04CA02', ['tamsulosin'], '10175', ['Oral'], { instructions: 'Give after the same meal each day; swallow whole.' }),
  cetirizine: entry('R06AE07', ['cetirizine'], '10176', ['Oral']),
  clemastine: entry('R06AA04', ['clemastine'], '10177', ['IV'], { instructions: 'IV: give slowly over 2 to 3 minutes; causes drowsiness.' }),
  methylprednisolone: entry('H02AB04', ['methylprednisolone'], '10178', ['IV'], { instructions: 'IV: give over at least 5 minutes; it raises blood glucose.' }),
  // SIM14: neonatal and obstetric medicines.
  ampicillin: entry('J01CA01', ['ampicillin'], '10179', ['IV'], { instructions: 'IV: give slowly over 3 to 5 minutes. Newborns: dose in mg/kg by the current weight.' }),
  gentamicin: entry('J01GB03', ['gentamicin'], '10180', ['IV'], { highRisk: true, generalInstructions: 'Dose by gentamicin trough levels.', instructions: 'IV: infuse over 30 minutes. Take a trough level before the next dose; extend the interval if it is 2 mg/L or above.' }),
  labetalol: entry('C07AG01', ['labetalol'], '10181', ['IV'], { instructions: 'IV: give 20 mg over 2 minutes; check blood pressure every 10 minutes and repeat as prescribed.' }),
  nifedipine: entry('C08CA05', ['nifedipine'], '10182', ['Oral'], { instructions: 'Swallow whole; do not crush or chew. Check blood pressure before giving.' }),
  betamethasone: entry('H02AB01', ['betamethasone'], '10183', ['Intramuscular'], { instructions: 'Deep intramuscular injection; the second dose 24 hours after the first.' }),
  oxytocin: entry('H01BB02', ['oxytocin'], '10184', ['IV', 'Intramuscular', 'IV infusion'], { highRisk: true, instructions: 'IV: give 5 IU slowly over 1 to 2 minutes. Check uterine tone and blood loss.' }),
  carbetocin: entry('H01BB03', ['carbetocin'], '10185', ['IV'], { inStock: false, instructions: 'IV: give slowly over 1 minute, once only.' }),
  'tranexamic-acid': entry('B02AA02', ['tranexamic acid'], '10186', ['IV', 'IV infusion'], { instructions: 'IV: give slowly over 10 minutes (1 mL per minute).' }),
  'anti-d': entry('J06BB01', ['anti-D immunoglobulin'], '10187', ['Intramuscular'], { batch: true, instructions: 'Give within 72 hours of birth or a sensitising event. Record the batch number.' }),
  'ferrous-sulfate': entry('B03AA07', ['ferrous sulfate'], '10188', ['Oral'], { instructions: 'Give 1 hour before food; not with antacids or calcium.' }),
  'folic-acid': entry('B03BB01', ['folic acid'], '10189', ['Oral']),
  // SIM16: influenza treatment and anticoagulant reversal.
  oseltamivir: entry('J05AH02', ['oseltamivir'], '10301', ['Oral', 'Nasogastric'], { instructions: 'Nasogastric: give the oral suspension and flush the tube with water.' }),
  ropivacaine: entry('N01BB09', ['ropivacaine'], '10350', ['Perineural infusion', 'Epidural infusion'], { highRisk: true, instructions: 'Label the line "Regional only". Check the block, sensation and blood pressure every 4 hours; stop the infusion and call the anaesthetist for numb lips, tinnitus, confusion or a falling blood pressure.' }),
  lidocaine: entry('N01BB02', ['lidocaine'], '10351', ['Local infiltration']),
  naloxone: entry('V03AB15', ['naloxone'], '10352', ['IV'], { instructions: 'Give 0.1 mg every 2 minutes until breathing is adequate; the effect can wear off before the opioid, so keep observing.' }),
  // Poisoning and alcohol withdrawal.
  acetylcysteine: entry('V03AB23', ['acetylcysteine'], '10370', ['IV'], { highRisk: true, instructions: 'Bag 1: 100 mg/kg in glucose 5 % 200 mL over 2 hours. Bag 2: 200 mg/kg in glucose 5 % 1,000 mL over 10 hours. Further bags as bag 2. The dosing weight is capped at 110 kg. Watch for flushing, rash or wheeze in the first hour.' }),
  charcoal: entry('A07BA01', ['activated charcoal'], '10371', ['Oral'], { instructions: 'Only within 1 hour of a toxic ingestion and with a protected airway.' }),
  diazepam: entry('N05BA01', ['diazepam'], '10372', ['Oral', 'IV'], { controlled: true, generalInstructions: 'Check sedation and respiratory rate before each dose.', instructions: 'IV: give slowly, 5 mg per minute, into a large vein.' }),
  lorazepam: entry('N05BA06', ['lorazepam'], '10373', ['Oral', 'IV'], { controlled: true, generalInstructions: 'Check sedation and respiratory rate before each dose.' }),
  thiamine: entry('A11DA01', ['thiamine'], '10374', ['IV', 'Oral'], { instructions: 'IV: give before glucose infusions; dilute in 100 mL sodium chloride 0.9 % and infuse over 30 minutes.', infuseOverMinutes: 30 }),
  // SIM17: trauma resuscitation, rapid sequence intubation and sedation, and the massive transfusion adjuncts.
  ketamine: entry('N01AX03', ['ketamine'], '10360', ['IV'], { highRisk: true, doubleCheckAbove: '200 mg', controlled: true, generalInstructions: 'Check breathing and sedation before and after.', instructions: 'IV: give over 1 minute. Check breathing and sedation; keep airway equipment at hand.' }),
  rocuronium: entry('M03AC09', ['rocuronium'], '10361', ['IV'], { highRisk: true, instructions: 'Stops breathing: give only with the airway secured or intubation ready.' }),
  fentanyl: entry('N01AH01', ['fentanyl'], '10362', ['IV', 'Intranasal', 'IV infusion'], { highRisk: true, controlled: true, generalInstructions: 'Check respiratory rate and sedation before and after.', instructions: 'Intranasal: half the dose in each nostril. Check respiratory rate and sedation before and after.' }),
  propofol: entry('N01AX10', ['propofol'], '10363', ['IV infusion'], { highRisk: true, instructions: 'For a ventilated patient only. Change the syringe and line every 12 hours.' }),
  midazolam: entry('N05CD08', ['midazolam'], '10364', ['IV', 'IV infusion'], { highRisk: true, controlled: true, generalInstructions: 'Check respiratory rate and sedation before and after.' }),
  'calcium-gluconate': entry('A12AA03', ['calcium gluconate'], '10365', ['IV'], { instructions: 'IV: give slowly over 10 minutes.' }),
  'fibrinogen-concentrate': entry('B02BB01', ['human fibrinogen'], '10366', ['IV'], { batch: true, instructions: 'Record the batch number; recheck fibrinogen after the dose.' }),
  pcc: entry('B02BD01', ['prothrombin complex concentrate'], '10302', ['IV'], { highRisk: true, batch: true, instructions: 'Dose by body weight in IU/kg. Inject slowly over 10 to 20 minutes. Record the batch number; recheck the INR after the dose.' }),
  oxygen: entry('V03AN01', ['oxygen'], '10157', ['Nasal cannula', 'Simple face mask', 'Non-rebreather mask'], { instructions: 'Titrate the flow within the prescribed range to keep SpO₂ in the target range; record the device and flow with the observations.' }),
};
// Demo summaries for healthy term infants. Sources: LactMed (https://www.ncbi.nlm.nih.gov/books/NBK501922/)
// and NHS SPS (https://www.sps.nhs.uk/articles/using-beta-blockers-during-breastfeeding/ and
// https://www.sps.nhs.uk/articles/using-codeine-dihydrocodeine-or-tramadol-during-breastfeeding/).
const milkCompatible = note => ({ level: 'Compatible', note });
const caution = note => ({ level: 'Use with caution', note });
const antibiotic = milkCompatible('Watch the infant for diarrhoea and thrush.');
const lactation = {
  labetalol: caution('Monitor feeding and heart rate, especially in premature infants.'),
  nifedipine: milkCompatible('Watch for poor feeding and unusual sleepiness.'),
  'magnesium-sulfate': milkCompatible('Prolonged postpartum infusions may delay milk production.'),
  enoxaparin: milkCompatible('Watch the infant for bruising or bleeding.'),
  paracetamol: milkCompatible('Very little passes into milk.'),
  ibuprofen: milkCompatible('Very little passes into milk.'),
  oxytocin: milkCompatible('Oxytocin occurs naturally during feeding.'),
  'tranexamic-acid': milkCompatible('Very little passes into milk.'),
  'ferrous-sulfate': milkCompatible('Oral iron has little effect on milk iron.'),
  'anti-d': milkCompatible('The infant absorbs little of this antibody.'),
  amoxicillin: antibiotic, 'co-amoxiclav': antibiotic, ampicillin: antibiotic, cefazolin: antibiotic,
  ceftriaxone: antibiotic, ceftazidime: antibiotic, meropenem: antibiotic, ertapenem: antibiotic,
  vancomycin: antibiotic, gentamicin: antibiotic, clarithromycin: antibiotic,
  clindamycin: caution('Monitor for diarrhoea, thrush or blood in the stool.'),
  metoclopramide: caution('Review maternal depression risk and monitor the infant for digestive symptoms.'),
  oxycodone: caution('Watch for infant sedation and slow breathing.'),
  codeine: { level: 'Avoid', note: 'Morphine in milk can suppress infant breathing. Choose another analgesic.' },
};
export function breastfeeding(record) {
  const latest = (record.specialties || []).findLast(item => ['birth', 'postnatal'].includes(item.kind)
    && !['Draft', 'Cancelled', 'Entered in error'].includes(item.status) && item.values?.feedingPlan);
  return Boolean(latest && latest.status !== 'Closed' && ['Breastfeeding', 'Expressing for the neonatal unit', 'Mixed'].includes(latest.values.feedingPlan));
}
// Admin-maintained values (restricted, ward stock, nurse instructions) override the extract.
export const configurableFields = ['restricted', 'inStock', 'instructions', 'highRisk', 'doubleCheck', 'doubleCheckAbove', 'controlled', 'correctionScale'];
export const drugInfo = (drugId, config = {}) => register[drugId] ? { ...register[drugId], ...(config.formulary?.[drugId] || {}), ...(lactation[drugId] ? { breastfeeding: lactation[drugId] } : {}) } : null;
export const administrationInstructions = (info, route) => /^IV:/i.test(info?.instructions || '') && !/^IV(?: infusion)?$/i.test(route || '') ? info?.generalInstructions || '' : info?.instructions || '';

export function checkFormularyConfig(items) {
  if (!items || typeof items !== 'object' || Array.isArray(items)) throw new Error('The formulary settings could not be read.');
  return Object.fromEntries(Object.entries(items).map(([drugId, value]) => {
    if (!register[drugId]) throw new Error('Choose a medicine from the formulary.');
    if (!value || typeof value !== 'object' || Object.keys(value).some(key => !configurableFields.includes(key))) throw new Error('The formulary settings could not be read.');
    if (typeof value.restricted !== 'boolean' || typeof value.inStock !== 'boolean') throw new Error('Choose yes or no for restricted and ward stock.');
    const instructions = typeof value.instructions === 'string' ? value.instructions.trim() : null;
    if (instructions === null || instructions.length > 300 || /[\u0000-\u001f\u007f]/.test(instructions)) throw new Error('Enter administration instructions of up to 300 characters.');
    if (['highRisk', 'doubleCheck', 'controlled'].some(key => value[key] !== undefined && typeof value[key] !== 'boolean')) throw new Error('Choose yes or no for medicine safety flags.');
    // A single dose above this amount ("20 mg", "30 IU") needs a second checker; empty = no limit.
    const above = typeof value.doubleCheckAbove === 'string' ? value.doubleCheckAbove.trim() : value.doubleCheckAbove;
    if (above !== undefined && above !== '' && !(doseAmount(above)?.value > 0)) throw new Error('Enter the second-check dose limit as an amount and unit, such as 20 mg or 30 IU.');
    // The organisation's standard insulin correction scale ("from: units; ..."), offered in one click when prescribing; empty = none.
    if (value.correctionScale !== undefined && (register[drugId].correctionScale === undefined || typeof value.correctionScale !== 'string' || !/^(\s*\d+([.,]\d+)?\s*:\s*\d+\s*(;|$))*$/.test(value.correctionScale) || value.correctionScale.length > 120)) throw new Error('Enter the standard correction scale as glucose from: units, separated by semicolons.');
    return [drugId, { restricted: value.restricted, inStock: value.inStock, instructions, highRisk: value.highRisk ?? register[drugId].highRisk, doubleCheck: value.doubleCheck ?? register[drugId].doubleCheck, ...(above !== undefined ? { doubleCheckAbove: above && `${doseAmount(above).value} ${doseAmount(above).unit}` } : {}), controlled: value.controlled ?? register[drugId].controlled, ...(value.correctionScale !== undefined ? { correctionScale: value.correctionScale.trim() } : {}) }];
  }));
}

// ---------------------------------------------------------------- chart order, groups and configuration
// Groups follow the ATC tree; vasoactive drugs get their own (red) group.
// SIM13 4N10/4N17: oxygen and tube feeds come first, so a nurse finds them above the medicine groups.
export const chartGroups = [['support', 'Oxygen and feeds'], ['vasoactive', 'Vasoactive drugs'], ['antimicrobial', 'Antimicrobials'], ['fluids', 'Infusion fluids'], ['anticoagulant', 'Anticoagulants'], ['analgesic', 'Analgesics'], ['diabetes', 'Diabetes medicines'], ['gastro', 'Gastrointestinal'], ['cardiovascular', 'Cardiovascular'], ['other', 'Other']];
export function groupOf(drugId) {
  const atc = register[drugId]?.atc || '';
  if (['oxygen', 'enteral-feed', 'breast-milk', 'infant-formula'].includes(drugId)) return 'support';
  if (atc.startsWith('C01CA')) return 'vasoactive';
  if (atc.startsWith('J')) return 'antimicrobial';
  if (atc.startsWith('B05')) return 'fluids';
  if (atc.startsWith('B01')) return 'anticoagulant';
  if (drugId === 'codeine' || /^(N02|M01)/.test(atc)) return 'analgesic';
  // SIM13 0D7: insulin and other ATC A10 medicines are not read as gastrointestinal.
  if (atc.startsWith('A10')) return 'diabetes';
  if (atc.startsWith('A')) return 'gastro';
  if (atc.startsWith('C')) return 'cardiovascular';
  return 'other';
}
// SIM16: current anticoagulants (ATC B01A without the antiplatelets B01AC), e.g. to fill in a fall event.
export const currentAnticoagulants = record => (record.medications || []).filter(item => isCurrentMedication(item) && /^B01A[^C]/.test(register[item.drugId]?.atc || ''));
export const chartViews = ['list', 'day', 'week'];
export const chartOrders = ['atc', 'start', 'prn'];
export const defaultChartSettings = { view: 'list', order: 'atc', group: true };
export const chartSettingsFor = (config, departmentId) => ({ ...defaultChartSettings, ...(config?.chart?.[departmentId] || {}) });
// SIM16 decision 3: a department's medication round times, the default times of new prescriptions on its wards.
export const roundFrequencies = ['Once daily', 'Twice daily', 'Three times daily', 'Every 12 hours', 'Every 8 hours', 'Every 6 hours'];
const plainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
export function checkChartSettings(value) {
  if (!plainObject(value) || Object.keys(value).some(key => !['view', 'order', 'group', 'times'].includes(key))) throw new Error('The chart settings could not be read.');
  if (!chartViews.includes(value.view) || !chartOrders.includes(value.order) || typeof value.group !== 'boolean') throw new Error('Choose a default view, an order and whether to group medicines.');
  if (value.times !== undefined && (!plainObject(value.times) || Object.keys(value.times).some(key => !roundFrequencies.includes(key)))) throw new Error('The chart settings could not be read.');
  let times;
  try { times = Object.entries(value.times || {}).map(([frequency, list]) => [frequency, administrationTimes(list, null, frequency)]); }
  catch { throw new Error('Give one round time as HH:MM for each dose, all different, and evenly spaced for doses every 6, 8 or 12 hours.'); }
  return { view: value.view, order: value.order, group: value.group, ...(times.length ? { times: Object.fromEntries(times) } : {}) };
}
// The round times of the department whose ward the patient lies on (an overflow patient follows the ward they are on).
export const roundTimes = (config, record) => config?.chart?.[departments.find(unit => unit.wards.some(ward => locatedIn(record?.patient?.location?.ward, ward)))?.id]?.times || null;
// SIM13 0D10b: a first dose now moves a single daily time to the start hour, so the next dose follows about 24 hours later.
// SIM16 decision 3: a department with its own round time for the frequency keeps that time for the later doses instead.
export const firstDoseMovesTime = (times, frequency, rounds) => times.length === 1 && !rounds?.[frequency];
// SIM16 decision 3: a new antimicrobial (ATC J01-J05, antivirals such as oseltamivir included) gives its first dose now.
export const firstDoseNowByDefault = drugId => /^J0[1-5]/.test(register[drugId]?.atc || '');
const groupIndex = drugId => chartGroups.findIndex(([id]) => id === groupOf(drugId));
// Sorts medications (or rows holding one) by group when grouping, then ATC code or start time.
export function chartOrder(items, settings, medicationOf = item => item) {
  return items.toSorted((a, b) => {
    const x = medicationOf(a), y = medicationOf(b);
    return (settings.order === 'prn' ? Number(/as needed/i.test(x.frequency)) - Number(/as needed/i.test(y.frequency)) : 0) || (settings.group ? groupIndex(x.drugId) - groupIndex(y.drugId) : 0)
      || (settings.order === 'atc' ? (register[x.drugId]?.atc || 'Z').localeCompare(register[y.drugId]?.atc || 'Z') : Date.parse(y.start) - Date.parse(x.start))
      || String(x.name).localeCompare(String(y.name));
  });
}
// A prescription whose end has passed stops by itself: shown as Completed without a stop action. A scheduled one is active once its start has passed.
export const effectiveStatus = (medication, now = getDemoNow()) => ['Active', 'Scheduled', 'Paused'].includes(medication.status) && medication.end && Date.parse(medication.end) <= Date.parse(now) ? 'Completed'
  : medication.status === 'Scheduled' && Date.parse(medication.start) <= Date.parse(now) ? 'Active' : medication.status;
export const doseDisplayTime = dose => dose.status === 'Given' && dose.record?.time ? dose.record.time : dose.effectiveAt;

// ---------------------------------------------------------------- decision support
const latest = (record, testId) => (record.observations || []).filter(item => item.testId === testId && typeof item.value === 'number').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1) || null;
// CKD-EPI 2021 (race-free) from creatinine in µmol/L.
export function ckdEpi(creatinineUmol, age, sex) {
  const female = sex === 'Female', kappa = female ? 0.7 : 0.9, alpha = female ? -0.241 : -0.302, ratio = creatinineUmol / 88.4 / kappa;
  return Math.round(142 * Math.min(ratio, 1) ** alpha * Math.max(ratio, 1) ** -1.2 * 0.9938 ** age * (female ? 1.012 : 1));
}
// The latest measured eGFR, or one calculated from a newer creatinine result.
export function renalFunction(record) {
  const egfr = latest(record, 'egfr'), creatinine = latest(record, 'creatinine');
  if (creatinine && (!egfr || Date.parse(creatinine.time) > Date.parse(egfr.time)) && record.patient.age) return { egfr: ckdEpi(creatinine.value, record.patient.age, record.patient.sex), time: creatinine.time, calculated: true, creatinine: creatinine.value };
  return egfr ? { egfr: egfr.value, time: egfr.time, calculated: false, creatinine: null } : null;
}
// ALT above three times the upper reference limit (35 U/L) counts as hepatic impairment in these demo rules.
export function liverFunction(record) {
  const alt = latest(record, 'alt');
  return alt ? { alt: alt.value, time: alt.time, impaired: alt.value > 105 } : null;
}
const mg = dose => { const match = String(dose).match(/^([\d.]+) (mg|g)$/); return match ? Number(match[1]) * (match[2] === 'g' ? 1000 : 1) : null; };
// Renal rules: the first band the eGFR falls into applies; `when` limits it to doses that need the change.
const renalRules = {
  enoxaparin: [{ below: 30, text: 'eGFR {egfr}: review the enoxaparin dose and interval for renal impairment.' }],
  ibuprofen: [{ below: 30, text: 'eGFR {egfr}: avoid NSAIDs in severe renal impairment.' }, { below: 60, text: 'eGFR {egfr}: use the lowest effective NSAID dose for the shortest time and monitor renal function.' }],
  ertapenem: [{ below: 31, when: d => mg(d.dose) > 500, text: 'eGFR {egfr}: give ertapenem 500 mg once daily.' }],
  meropenem: [{ below: 26, when: d => mg(d.dose) > 500 || d.frequency !== 'Every 12 hours', text: 'eGFR {egfr}: give 500 mg every 12 hours.' }, { below: 51, when: d => d.frequency !== 'Every 12 hours', text: 'eGFR {egfr}: give the dose every 12 hours.' }],
  metformin: [{ below: 30, text: 'eGFR {egfr}: metformin is contraindicated below 30 mL/min/1.73 m².' }, { below: 45, when: d => mg(d.dose) * ({ 'Twice daily': 2, 'Every 8 hours': 3 }[d.frequency] || 1) > 1000, text: 'eGFR {egfr}: the maximum daily metformin dose is 1,000 mg.' }],
  apixaban: [{ below: 15, text: 'eGFR {egfr}: apixaban is not recommended below 15 mL/min.' }],
  morphine: [{ below: 30, text: 'eGFR {egfr}: active metabolites accumulate. Reduce the dose and lengthen the interval, or choose another opioid.' }],
  metoclopramide: [{ below: 60, when: d => mg(d.dose) > 5, text: 'eGFR {egfr}: reduce the metoclopramide dose by half.' }],
  ramipril: [{ below: 60, when: d => mg(d.dose) > 5, text: 'eGFR {egfr}: give at most 5 mg of ramipril a day.' }],
  amoxicillin: [{ below: 30, when: d => d.frequency === 'Every 8 hours', text: 'eGFR {egfr}: give the dose every 12 hours.' }],
  vancomycin: [{ below: 50, when: d => d.route === 'IV', text: 'eGFR {egfr}: give a loading dose, then dose by vancomycin levels; on dialysis, redose after each session.' }],
  ceftazidime: [{ below: 31, when: d => d.route === 'IV' && d.frequency !== 'Once daily', text: 'eGFR {egfr}: give ceftazidime once daily (on dialysis, after the session).' }, { below: 51, when: d => d.route === 'IV' && d.frequency === 'Every 8 hours', text: 'eGFR {egfr}: give ceftazidime every 12 hours.' }],
  clarithromycin: [{ below: 30, when: d => mg(d.dose) > 250, text: 'eGFR {egfr}: halve the clarithromycin dose.' }],
  oxycodone: [{ below: 30, text: 'eGFR {egfr}: oxycodone and its metabolites accumulate. Start with a low dose at a longer interval, or choose another opioid.' }],
  paracetamol: [{ below: 30, when: d => d.frequency === 'Every 4 hours as needed', text: 'eGFR {egfr}: give paracetamol at least 6 hours apart.' }],
  // SIM16: treatment doses (demo bands).
  oseltamivir: [{ below: 30, when: d => mg(d.dose) > 30 || d.frequency !== 'Once daily', text: 'eGFR {egfr}: give oseltamivir 30 mg once daily.' }, { below: 60, when: d => mg(d.dose) > 30, text: 'eGFR {egfr}: give oseltamivir 30 mg twice daily.' }],
};
renalRules.naproxen = renalRules.ibuprofen;
// SIM12 5Ph8: a renally dosed medicine is approved on renal function from the last 72 hours.
export const renalStaleHours = 72;
export const renallyDosed = drugId => drugId === 'co-amoxiclav' || Boolean(renalRules[drugId]);
// Below this eGFR a medicine without a renal rule gets a note, so "no alerts" is not read as "no renal adjustment needed".
const renalCheckBelow = 30;
const hepaticRules = {
  atorvastatin: () => 'ALT {alt} U/L, above three times the upper limit: statins are contraindicated in active liver disease.',
  paracetamol: d => (d.dailyMg || 0) > 3000 ? 'ALT {alt} U/L: in hepatic impairment give at most 3 g of paracetamol a day.' : null,
};
const ageRules = {
  ibuprofen: [{ from: 65, text: 'Age {age}: older adults have a higher risk of gastrointestinal bleeding and kidney injury from NSAIDs. Use the lowest dose; consider a proton pump inhibitor.' }],
  morphine: [{ from: 75, text: 'Age {age}: start with the lowest dose and increase slowly.' }],
  paracetamol: [{ from: 75, when: d => (d.dailyMg || 0) > 3000, text: 'Age {age}: in frail or low-weight older adults consider at most 3 g of paracetamol a day.' }],
  metoclopramide: [{ below: 18, text: 'Age {age}: metoclopramide is second-line treatment under 18 years.' }, { from: 65, text: 'Age {age}: consider a lower dose; older adults have a higher risk of movement disorders.' }],
};
ageRules.naproxen = ageRules.ibuprofen;
// Demo interaction set (Inxbase-style): major = avoid or monitor closely, moderate = adjust or monitor.
export const interactions = [
  { drugs: ['ibuprofen', 'naproxen'], severity: 'major', text: 'Two NSAIDs increase the risk of gastrointestinal bleeding. Review concurrent use.' },
  { drugs: ['apixaban', 'enoxaparin'], severity: 'major', text: 'Two anticoagulants: stop one when switching. Give apixaban when the next enoxaparin dose would be due, not alongside it.', switch: true },
  { drugs: ['apixaban', 'heparin'], severity: 'major', text: 'Two anticoagulants: stop the heparin infusion when starting apixaban.' },
  { drugs: ['apixaban', 'ibuprofen'], severity: 'major', text: 'Bleeding risk: an NSAID with an anticoagulant raises the risk of gastrointestinal bleeding. Avoid the combination.' },
  { drugs: ['warfarin', 'ibuprofen'], severity: 'major', text: 'Bleeding risk: an NSAID with an anticoagulant raises the risk of gastrointestinal bleeding. Avoid the combination.' },
  { drugs: ['ramipril', 'telmisartan'], severity: 'major', text: 'ACE inhibitor and ARB: avoid dual blockade because of hypotension, hyperkalaemia and renal injury.' },
  { drugs: ['enoxaparin', 'ibuprofen'], severity: 'major', text: 'Bleeding risk: an NSAID adds antiplatelet effect and gastric injury to the anticoagulant. Avoid the combination or add gastric protection and monitor.' },
  { drugs: ['clarithromycin', 'warfarin'], severity: 'major', text: 'Clarithromycin inhibits warfarin metabolism and raises the INR: bleeding risk. Avoid the combination or check the INR within 3 to 5 days and adjust the warfarin dose.' },
  // SIM13 4F5/2C10: an antiplatelet with an oral anticoagulant (e.g. atrial fibrillation after a coronary stent), and two P2Y12 inhibitors.
  { drugs: ['ticagrelor', 'apixaban'], severity: 'major', text: 'Ticagrelor with an oral anticoagulant: high bleeding risk. When an anticoagulant is needed after a coronary stent, guidelines prefer clopidogrel; keep triple therapy as short as possible.' },
  { drugs: ['ticagrelor', 'warfarin'], severity: 'major', text: 'Ticagrelor with an oral anticoagulant: high bleeding risk. When an anticoagulant is needed after a coronary stent, guidelines prefer clopidogrel; keep triple therapy as short as possible.' },
  { drugs: ['clopidogrel', 'apixaban'], severity: 'moderate', text: 'Antiplatelet with an oral anticoagulant: bleeding risk. Set the duration of combined therapy (triple therapy usually up to one week after a stent) and consider a proton pump inhibitor.' },
  { drugs: ['clopidogrel', 'warfarin'], severity: 'moderate', text: 'Antiplatelet with an oral anticoagulant: bleeding risk. Set the duration of combined therapy (triple therapy usually up to one week after a stent) and consider a proton pump inhibitor.' },
  { drugs: ['aspirin', 'apixaban'], severity: 'moderate', text: 'Antiplatelet with an oral anticoagulant: bleeding risk. Set the duration of combined therapy (triple therapy usually up to one week after a stent) and consider a proton pump inhibitor.' },
  { drugs: ['aspirin', 'warfarin'], severity: 'moderate', text: 'Antiplatelet with an oral anticoagulant: bleeding risk. Set the duration of combined therapy (triple therapy usually up to one week after a stent) and consider a proton pump inhibitor.' },
  { drugs: ['ticagrelor', 'clopidogrel'], severity: 'major', text: 'Two P2Y12 inhibitors: give only one. When switching, stop the current one at the first dose of the other.' },
  { drugs: ['ceftriaxone', 'ringer'], severity: 'major', text: 'Ceftriaxone precipitates with calcium: do not give it in the same line as a calcium-containing solution; flush between them.' },
  { drugs: ['sertraline', 'apixaban'], severity: 'moderate', text: 'Bleeding risk: an SSRI impairs platelet function; with an anticoagulant it raises the risk of bleeding, mostly gastrointestinal. Monitor for bleeding; consider gastric protection.' },
  { drugs: ['sertraline', 'enoxaparin'], severity: 'moderate', text: 'Bleeding risk: an SSRI impairs platelet function; with an anticoagulant it raises the risk of bleeding, mostly gastrointestinal. Monitor for bleeding; consider gastric protection.' },
  { drugs: ['sertraline', 'warfarin'], severity: 'moderate', text: 'Bleeding risk: an SSRI impairs platelet function; with an anticoagulant it raises the risk of bleeding, mostly gastrointestinal. Monitor for bleeding; consider gastric protection.' },
  { drugs: ['ramipril', 'ibuprofen'], severity: 'moderate', text: 'An NSAID weakens the blood pressure effect of an ACE inhibitor and raises the risk of kidney injury and hyperkalaemia. Monitor creatinine and potassium.' },
  { drugs: ['furosemide', 'ibuprofen'], severity: 'moderate', text: 'An NSAID weakens the diuretic effect and adds to the risk of kidney injury.' },
  { drugs: ['noradrenaline', 'bisoprolol'], severity: 'moderate', text: 'A beta-blocker during vasopressor-dependent shock lowers cardiac output: hold it unless it is needed for rate control.' },
  { drugs: ['noradrenaline', 'metoprolol'], severity: 'moderate', text: 'A beta-blocker during vasopressor-dependent shock lowers cardiac output: hold it unless it is needed for rate control.' },
  { drugs: ['ramipril', 'furosemide'], severity: 'moderate', text: 'Started together, a loop diuretic and an ACE inhibitor can cause first-dose hypotension and kidney injury. Monitor blood pressure and creatinine.' },
  // SIM17 owner decision: a sedative or anaesthetic with an opioid is minor and informational, so RSI and ICU sedation need no override.
  ...['ketamine', 'propofol', 'midazolam'].flatMap(sedative => ['morphine', 'oxycodone', 'fentanyl', 'codeine'].map(opioid => ({ drugs: [sedative, opioid], severity: 'info', text: 'Opioid with a sedative: additive respiratory depression. Monitor breathing and sedation; keep naloxone at hand.' }))),
].flatMap(rule => rule.drugs[1] === 'ibuprofen' ? [rule, { ...rule, drugs: [rule.drugs[0], 'naproxen'] }] : [rule]);
const penicillinAllergy = /penicillin|penitsilliin|amoxicillin|amoksitsilliin|ampicillin|ampitsilliin|\bJ01C/i;
const crossAllergy = { ceftriaxone: 'cephalosporin', cefazolin: 'cephalosporin', meropenem: 'carbapenem', ertapenem: 'carbapenem', ceftazidime: 'cephalosporin' };
const nameOf = drugId => formulary.find(item => item.id === drugId)?.name || drugId;

// Each provider returns alerts for a draft prescription: { kind, severity, text, params }. The local rules always run;
// the interaction and organ-function databases are demo stand-ins for external decision support services.
export const decisionSupportProviders = [
  { id: 'local', label: 'Local prescribing rules', check: localChecks, reference: { label: 'Hospital prescribing rules (demo link)', url: 'https://example.org/prescribing-rules' } },
  { id: 'interactions', label: 'Interaction database (demo)', check: interactionChecks, reference: { label: 'Interaction monograph (demo link)', url: 'https://example.org/interactions' } },
  { id: 'dosing', label: 'Renal, hepatic and age dosing database (demo)', check: dosingChecks, reference: { label: 'Renal and hepatic dosing reference (demo link)', url: 'https://example.org/renal-dosing' } },
];
export const requiresWarningOverride = alert => ['major', 'moderate'].includes(alert.severity)
  && ['interaction', 'pregnancy', 'duplicate', 'cross-allergy', 'reaction'].includes(alert.kind);

export function decisionSupport(draft, record, context = {}) {
  if (!draft?.drugId) return [];
  // Each alert carries the evidence it rests on, so the prescriber can open it.
  return decisionSupportProviders.flatMap(provider => provider.check(draft, record, context).map(alert => ({ ...alert, source: provider.label, reference: alert.reference || provider.reference })));
}
// Current prescriptions, then home medicines the patient still takes that no hospital prescription replaces or stopped (in the
// emergency department the home list is all there is). Home alerts inform; they do not need an override.
// SIM12 0P12/5W3: a typed medicine name ("Sertraliin 50 mg", "Pantoprazole") that names a formulary medicine, in English or Estonian.
export const formularyDrugNamed = name => { const text = String(name || '').trim().toLowerCase(); return text ? formulary.find(drug => [drug.name, recordText(drug.name, 'et')].some(item => { const known = item.toLowerCase(); return text === known || text.startsWith(known + ' '); })) || null : null; };
const others = (draft, record, replacingId) => {
  const current = (record.medications || []).filter(item => isCurrentMedication(item) && item.id !== replacingId && item.drugId && item.drugId !== draft.drugId);
  // A home medicine entered as "Other medicine" is still checked when its name is a formulary medicine.
  const home = (record.homeMedications || []).map(item => item.drugId ? item : { ...item, drugId: formularyDrugNamed(item.name)?.id || null }).filter(item => item.status === 'Taking' && !item.hold && !homeCourseEnded(item) && item.drugId && item.drugId !== draft.drugId && !current.some(med => med.drugId === item.drugId) && !(record.medications && hospitalStop(record, item)));
  return [...current, ...home];
};
const fromHome = item => item.status === 'Taking' ? { home: true } : {};
function localChecks(draft, record, { config = {}, replacingId = null, reactions = [] }) {
  const alerts = [], ingredients = register[draft.drugId]?.ingredients || [];
  const milk = drugInfo(draft.drugId, config)?.breastfeeding;
  if (milk && breastfeeding(record)) alerts.push({ kind: 'breastfeeding', severity: milk.level === 'Avoid' ? 'major' : milk.level === 'Compatible' ? 'info' : 'moderate', text: '{level} · {note}', params: milk });
  for (const enrolment of (record.specialties || []).filter(item => item.kind === 'studyEnrolment' && item.status === 'Enrolled')) {
    const protocol = studies.find(study => study.id === enrolment.values.studyId);
    if (protocol?.prohibitedDrugIds?.includes(draft.drugId)) alerts.push({ kind: 'study-protocol', severity: 'major', text: 'Demo study {study} does not permit {medicine}. Contact the study team: {contact}.', params: { study: protocol.id, medicine: formulary.find(drug => drug.id === draft.drugId)?.name || draft.drugId, contact: protocol.contact } });
  }
  for (const item of others(draft, record, replacingId)) {
    // IV electrolyte solutions (ATC B05B) carry salts as a vehicle: sharing one with a supplement or another fluid is not a duplicate.
    if ([item.drugId, draft.drugId].some(id => register[id]?.atc?.startsWith('B05B'))) continue;
    const shared = (register[item.drugId]?.ingredients || []).filter(name => ingredients.includes(name));
    if (shared.length) alerts.push({ kind: 'duplicate', severity: 'major', text: item.status === 'Taking' ? 'Same active ingredient ({ingredient}) as the home medicine {medicine}.' : 'Same active ingredient ({ingredient}) as the current prescription of {medicine}.', params: { ingredient: shared.join(', '), medicine: item.name }, ...fromHome(item) });
  }
  const allergy = crossAllergy[draft.drugId] && [...(record.patient.allergies || []), ...(record.patient.allergyDetails || []).filter(item => item.certainty !== 'Refuted').map(item => `${item.allergen} · ${item.reaction}`)].find(text => penicillinAllergy.test(text.split('·')[0]));
  if (allergy) alerts.push({ kind: 'cross-allergy', severity: 'moderate', text: 'Recorded allergy “{allergy}”: cross-reactivity with a {class} is uncommon. Avoid it if the reaction was anaphylaxis.', params: { allergy, class: crossAllergy[draft.drugId] } });
  const stopped = (record.medications || []).filter(item => item.drugId === draft.drugId && item.status === 'Stopped' && item.stopReason).toSorted((a, b) => Date.parse(b.end) - Date.parse(a.end))[0];
  if (stopped) alerts.push({ kind: 'stopped', severity: 'moderate', text: 'Previously stopped on {date}: {reason}', params: { date: tallinnDate(stopped.end), reason: stopped.stopReason } });
  for (const reaction of reactions.filter(item => item.patientId === record.patient.id && item.drugId === draft.drugId && item.status !== 'Entered in error')) {
    alerts.push({ kind: 'reaction', severity: 'major', text: 'Adverse reaction recorded on {date}: {reaction} ({severity}).', params: { date: tallinnDate(reaction.onset), reaction: reaction.reaction, severity: reaction.severity } });
  }
  // A hospital dose that differs from the home dose is named, so the difference is deliberate (glargine 10 IU here, 18 IU at home).
  const home = !draft.source && draft.frequency !== 'Once' && (record.homeMedications || []).find(item => item.status === 'Taking' && item.drugId === draft.drugId && sameRoute(item, draft) && (item.dose !== draft.dose || item.frequency !== draft.frequency));
  if (home) alerts.push({ kind: 'home-dose', severity: 'moderate', text: 'Home dose {dose} {frequency} differs from this prescription.', params: { dose: home.dose, frequency: home.frequency } });
  // SIM13 3R2: another one-time dose of a medicine given or ordered once in the last 24 hours (a repeated premedication) is named.
  if (draft.frequency === 'Once') {
    const same = (record.medications || []).filter(item => item.drugId === draft.drugId && item.id !== replacingId && item.status !== 'Entered in error'), since = Date.parse(getDemoNow()) - 24 * 3600000;
    const given = (record.doseRecords || []).filter(dose => dose.action === 'given' && Date.parse(dose.time) >= since && same.some(item => item.id === dose.medicationId));
    const due = same.filter(item => item.frequency === 'Once' && isCurrentMedication(item) && !(record.doseRecords || []).some(dose => dose.medicationId === item.id && dose.action === 'given'));
    // Given times and planned starts are named apart: a next bag's start is not a dose given.
    const clock = list => list.toSorted((a, b) => Date.parse(a) - Date.parse(b)).map(at => tallinnMinute(at).slice(11)).join(', ');
    if (given.length) alerts.push({ kind: 'repeat-dose', severity: 'moderate', text: 'Also given in the last 24 hours: {times}. Check that another dose is intended.', params: { times: clock(given.map(dose => dose.time)) } });
    if (due.length) alerts.push({ kind: 'repeat-dose', severity: 'moderate', text: 'Also ordered once, not yet given, planned for {times}. Check that another dose is intended.', params: { times: clock(due.map(item => item.start)) } });
  }
  // SIM13 2C10: a P2Y12 loading dose needs its maintenance dose prescribed too.
  const maintenance = { ticagrelor: ['90 mg', 'Twice daily'], clopidogrel: ['75 mg', 'Once daily'] }[draft.drugId];
  if (maintenance && draft.frequency === 'Once' && !['ticagrelor', 'clopidogrel'].some(id => (record.medications || []).some(item => item.drugId === id && item.frequency !== 'Once' && isCurrentMedication(item)))) alerts.push({ kind: 'maintenance', severity: 'info', text: 'Loading dose: prescribe the maintenance dose too ({dose} · {frequency}).', params: { dose: maintenance[0], frequency: maintenance[1] } });
  if (drugInfo(draft.drugId, config)?.restricted) alerts.push({ kind: 'approval', severity: 'info', text: 'Restricted medicine: an infectious disease specialist or clinical pharmacist (not the prescriber) approves it before the pharmacy supplies it; it may be given for the first 24 hours while waiting.', params: {} });
  return alerts;
}
function interactionChecks(draft, record, { replacingId = null }) {
  return others(draft, record, replacingId).flatMap(item => interactions.filter(rule => rule.drugs.includes(draft.drugId) && rule.drugs.includes(item.drugId))
    .map(rule => { const at = rule.switch && switchTime(item); return { kind: 'interaction', severity: rule.severity, text: item.status === 'Taking' ? 'Home medicine {medicine}: {detail}' : '{medicine}: {detail}', params: { medicine: item.name, detail: rule.text }, ...fromHome(item), ...(at ? { switchFrom: { medicationId: item.id, at } } : {}) }; }));
}
// A switch between medicines that must not overlap (enoxaparin to apixaban): the new one starts at the next planned dose of the
// current one, which ends then. Null when the current prescription has no planned dose in the next 3 days.
export const switchTime = (medication, now = getDemoNow()) => isCurrentMedication(medication) ? plannedDoses(medication, tallinnDate(now), 3, now)[0]?.plannedAt || null : null;
export const canSwitch = (from, drugId) => interactions.some(rule => rule.switch && rule.drugs.includes(from?.drugId) && rule.drugs.includes(drugId) && from.drugId !== drugId);
// A pre-dose pain score (0 to 10) is recorded for analgesics: opioids, paracetamol and other N02 medicines, and NSAIDs.
export const painScored = drugId => drugId === 'codeine' || /^(N02|M01A)/.test(register[drugId]?.atc || '');
// An open blood order with no transfusion started a day after it was needed (or last confirmed): cancel it or confirm it is still needed.
export const staleBloodHours = 24;
export const bloodOrderStale = (order, now = getDemoNow()) => !['Completed', 'Cancelled'].includes(order.status) && !order.unitsIssued?.some(unit => unit.start)
  && Date.parse(now) - Math.max(...[order.orderedAt, order.neededAt, order.confirmed?.at].filter(Boolean).map(Date.parse)) > staleBloodHours * 3600000;
// The product information uses creatinine clearance. The chart's eGFR
// triggers review only. Never change an order or add an initial dose here.
export function coAmoxiclavAlert(draft, record, renal = renalFunction(record)) {
  const iv = draft.route === 'IV';
  const reference = { label: 'Co-amoxiclav product information', url: iv ? 'https://www.medicines.org.uk/emc/product/11108/smpc' : 'https://www.medicines.org.uk/emc/product/6544/smpc' };
  const review = { kind: 'renal', severity: 'major', reference, params: {} };
  const dialysis = record.specialties?.some(item => item.status === 'Active' && (item.kind === 'dialysisPlan' ||
    (item.kind === 'kidneyReplacement' && (item.values?.dialysisMethod || item.values?.dialysisStart))));
  if (dialysis) return { ...review, text: 'Review co-amoxiclav dosing and timing with the dialysis plan.' };
  if (!renal || renal.egfr > 30 || draft.frequency === 'Once') return null;
  if (!(record.patient.age >= 18 && record.patient.weightKg >= 40) || recentEgfr(record) === undefined) {
    return { ...review, text: 'Check current kidney function, age and weight before selecting a co-amoxiclav regimen.' };
  }
  const dose = iv ? '600 mg' : '500/125 mg', frequency = renal.egfr < 10 ? 'Once daily' : 'Every 12 hours';
  const matches = (draft.dose === dose || (!iv && draft.dose === '625 mg')) && draft.frequency === frequency;
  return {
    ...review, severity: matches ? 'info' : 'major',
    text: iv
      ? 'eGFR {egfr}. Verify creatinine clearance and whether the initial 1.2 g IV dose was given. The maintenance option is {dose} (500/100 mg) · {frequency}.'
      : 'eGFR {egfr}. Verify creatinine clearance before using the reduced oral regimen of {dose} · {frequency}.',
    params: { egfr: renal.egfr, dose, frequency },
    ...(!matches ? { suggestion: { dose, frequency } } : {}),
  };
}
function dosingChecks(draft, record) {
  const alerts = [], renal = renalFunction(record), liver = liverFunction(record), age = record.patient.age;
  if (record.patient.sex === 'Female' && age >= 12 && age <= 55 && ['ramipril', 'telmisartan', 'atorvastatin'].includes(draft.drugId)) alerts.push({ kind: 'pregnancy', severity: 'major', text: 'Pregnancy potential: exclude pregnancy and review contraception before prescribing this medicine.', params: {} });
  const band = renal && (renalRules[draft.drugId] || []).find(rule => renal.egfr < rule.below && (!rule.when || rule.when(draft)));
  if (draft.drugId === 'co-amoxiclav') {
    const alert = coAmoxiclavAlert(draft, record, renal);
    if (alert) alerts.push(alert);
  } else if (band) {
    const suggestion = draft.drugId === 'amoxicillin' ? { dose: draft.dose, frequency: 'Every 12 hours' } : draft.drugId === 'meropenem' ? { dose: renal.egfr < 26 ? '500 mg' : draft.dose, frequency: 'Every 12 hours' } : draft.drugId === 'ertapenem' ? { dose: '500 mg', frequency: 'Once daily' } : draft.drugId === 'oseltamivir' ? { dose: '30 mg', frequency: renal.egfr < 30 ? 'Once daily' : 'Twice daily' } : null;
    alerts.push({ kind: 'renal', severity: 'major', text: band.text, params: { egfr: renal.egfr }, ...(suggestion ? { suggestion } : {}) });
  } else if (renal && renal.egfr < renalCheckBelow && !renalRules[draft.drugId] && register[draft.drugId] && !/^(B05|V03AN)/.test(register[draft.drugId].atc)) {
    alerts.push({ kind: 'renal-check', severity: 'info', text: 'eGFR {egfr}: the demo dosing database has no renal rule for this medicine. Check the product information before prescribing.', params: { egfr: renal.egfr } });
  }
  if (draft.drugId === 'enoxaparin' && !band) {
    const suggestion = enoxaparinPreset(record, draft.dosingIntent === 'treatment');
    if (!suggestion) alerts.push({ kind: 'weight', severity: 'moderate', text: 'Review weight and kidney function before choosing an enoxaparin dose.', params: {} });
    else if (suggestion.dose !== draft.dose || suggestion.frequency !== draft.frequency) alerts.push({ kind: 'weight', severity: 'moderate', text: 'At {weight} kg, review the enoxaparin dose against the selected prophylaxis or treatment regimen.', params: { weight: record.patient.weightKg }, suggestion });
  }
  const hepatic = liver?.impaired && hepaticRules[draft.drugId]?.(draft);
  if (hepatic) alerts.push({ kind: 'hepatic', severity: 'major', text: hepatic, params: { alt: liver.alt } });
  const older = typeof age === 'number' && (ageRules[draft.drugId] || []).find(rule => ((rule.from !== undefined && age >= rule.from) || (rule.below !== undefined && age < rule.below)) && (!rule.when || rule.when(draft)));
  if (older) alerts.push({ kind: 'age', severity: 'moderate', text: older.text, params: { age } });
  return alerts;
}

// The same checks as at prescribing, run for every current prescription (and a recorded allergy to it), so the whole list can be reviewed.
export function currentAlerts(record, context = {}) {
  return (record.medications || []).filter(item => isCurrentMedication(item) && item.drugId).map(medication => {
    const allergy = findAllergy(medication.drugId, record.patient);
    const alerts = [...(allergy ? [{ kind: 'allergy', severity: 'major', text: medication.allergyOverride ? 'Recorded allergy “{allergy}”: prescribed with an override ({reason}).' : 'Recorded allergy “{allergy}”.', params: { allergy, reason: medication.allergyOverride?.reason || '' } }] : []),
      ...decisionSupport(medication, record, { ...context, replacingId: medication.id }).filter(alert => !['approval', 'stopped', 'renal-check'].includes(alert.kind))];
    return { medication, alerts };
  }).filter(item => item.alerts.length);
}

// SIM16: Anticholinergic Cognitive Burden (ACB) scale, demo extract by ATC, with the substance names a home list is typed with (English, Estonian).
// shortcut: a home medicine typed by brand name only is not scored; record it from the formulary or by substance name.
const acbScale = [
  [3, 'G04BD04', 'oxybutynin', 'oksübutüniin'], [3, 'N06AA09', 'amitriptyline', 'amitriptüliin'], [3, 'G04BD08', 'solifenacin', 'solifenatsiin'], [3, 'G04BD07', 'tolterodine', 'tolterodiin'],
  [3, 'N06AB05', 'paroxetine', 'paroksetiin'], [3, 'N05AH04', 'quetiapine', 'kvetiapiin'], [3, 'N05AH03', 'olanzapine', 'olansapiin'], [3, 'N05AH02', 'clozapine', 'klosapiin'],
  [3, 'R06AB04', 'chlorphenamine', 'kloorfenamiin'], [3, 'R06AD02', 'promethazine', 'prometasiin'], [3, 'N05BB01', 'hydroxyzine', 'hüdroksüsiin'], [3, 'R06AA04', 'clemastine', 'klemastiin'],
  [2, 'N03AF01', 'carbamazepine', 'karbamasepiin'], [2, 'N04BB01', 'amantadine', 'amantadiin'],
  [1, 'C03CA01', 'furosemide', 'furosemiid'], [1, 'C07AB02', 'metoprolol', 'metoprolool'], [1, 'B01AA03', 'warfarin', 'varfariin'], [1, 'C01AA05', 'digoxin', 'digoksiin'],
  [1, 'H02AB06', 'prednisolone', 'prednisoloon'], [1, 'N05AD01', 'haloperidol', 'haloperidool'], [1, 'N05AX08', 'risperidone', 'risperidoon'], [1, 'N06AX05', 'trazodone', 'trasodoon'],
  [1, 'N05BA01', 'diazepam', 'diasepaam'], [1, 'N02AA01', 'morphine', 'morfiin'], [1, 'R05DA04', 'codeine', 'kodeiin'],
];
// Current prescriptions and the home medicines still taken; a substance counts once. The alert starts at a total of 3.
// SIM16 3d: medicines stopped during the current stay are named too, so the review sees the burden the patient came in with.
export function anticholinergicBurden(record) {
  const score = items => {
    const found = new Map();
    for (const item of items) {
      const atc = register[item.drugId]?.atc, name = String(item.name || '').toLowerCase();
      const row = acbScale.find(([, code, ...names]) => code === atc || names.some(term => name.includes(term)));
      if (row) found.set(row[1], row);
    }
    const rows = [...found.values()];
    return { rows, total: rows.reduce((sum, [value]) => sum + value, 0), medicines: rows.map(([value, , name]) => `${name} ${value}`).join(', ') };
  };
  const current = score([...(record.medications || []).filter(isCurrentMedication), ...(record.homeMedications || []).filter(entry => entry.status === 'Taking')]);
  if (current.total >= 3) return { kind: 'anticholinergic', severity: 'moderate', text: 'Anticholinergic burden {total} ({medicines}): review for deprescribing, especially with delirium, falls or urinary retention.', params: { total: current.total, medicines: current.medicines } };
  // The stay starts with its emergency visit: the day before the active inpatient or emergency encounter began.
  const stay = (record.encounters || []).filter(item => item.status === 'Active' && ['Inpatient', 'Emergency'].includes(item.type)).map(item => Date.parse(item.start)).toSorted((a, b) => a - b)[0];
  const since = stay - 86400000, stoppedNow = item => item.status === 'Stopped' && Date.parse(item.end) >= since;
  const stopped = Number.isFinite(stay) ? score([...(record.medications || []), ...(record.homeMedications || [])].filter(stoppedNow)) : { rows: [] };
  const before = current.total + stopped.rows.filter(([, atc]) => !current.rows.some(row => row[1] === atc)).reduce((sum, [value]) => sum + value, 0);
  return stopped.rows.length && before >= 3 ? { kind: 'anticholinergic', severity: 'info', text: 'Anticholinergic burden {total} now; {before} before this stay. Stopped during the stay: {stopped}. Do not restart them without a review.', params: { total: current.total, before, stopped: stopped.medicines } } : null;
}

// Latest values checked before giving a medicine: its drug level, potassium and creatinine, INR, glucose, pulse and blood pressure,
// and whatever its hold parameter names. Keys are lab test ids, "vital:<sign>" and "glucose" (capillary observation, point-of-care or laboratory).
const checkedValues = {
  // Drug levels, INR and creatinine for vancomycin and warfarin come from drugLevels().
  insulin: ['glucose'], 'insulin-glargine': ['glucose'], 'insulin-aspart': ['glucose'], 'glucose-20': ['glucose'],
  furosemide: ['potassium', 'creatinine'], 'potassium-chloride': ['potassium'], ramipril: ['potassium', 'creatinine', 'vital:systolic'], telmisartan: ['potassium', 'creatinine', 'vital:systolic'],
  bisoprolol: ['vital:heartRate', 'vital:systolic'], metoprolol: ['vital:heartRate', 'vital:systolic'], amlodipine: ['vital:systolic'], enoxaparin: ['creatinine'], heparin: ['creatinine'], tacrolimus: ['creatinine', 'potassium'], ciclosporin: ['creatinine', 'potassium'],
};
const holdKey = measure => measure === 'glucose' ? 'glucose' : `vital:${measure}`;
function latestValue(record, key) {
  if (key.startsWith('vital:')) {
    const id = key.slice(6), sign = vitalSigns.find(item => item.id === id), set = (record.vitals || []).filter(item => item.status !== 'Entered in error' && typeof item.values?.[id] === 'number').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
    return set ? { key, label: sign.label, value: set.values[id], unit: sign.unit, time: set.time } : null;
  }
  const lab = (key === 'glucose' ? [latest(record, 'pocglucose'), latest(record, 'glucose')] : [latest(record, key)]).filter(Boolean).map(item => ({ key, label: tests[item.testId].shortLabel, value: item.value, ...(item.decimals ? { decimals: item.decimals } : {}), unit: tests[item.testId].unit, time: item.time }));
  // Glucose: the nurses' capillary glucose observation first, a laboratory glucose when it is newer.
  const capillary = key === 'glucose' ? latestValue(record, 'vital:capillaryGlucose') : null;
  return [...(capillary ? [{ ...capillary, key }] : []), ...lab].toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time))[0] || null;
}
// Each value is flagged when below the prescription's hold limit, or a glucose under 4 mmol/L before insulin.
export function latestValues(record, medication) {
  const hold = medication.holdParameter, keys = [...new Set([...(checkedValues[medication.drugId] || []), ...(hold ? [holdKey(hold.measure)] : [])])];
  return keys.map(key => latestValue(record, key)).filter(Boolean).map(item => ({ ...item, low: (hold && holdKey(hold.measure) === item.key && item.value < hold.below) || (item.key === 'glucose' && /^insulin/.test(medication.drugId) && item.value < 4) }));
}

// Demo recommendation sources: https://www.medicines.org.uk/emc/product/4499/smpc
// Weight bands: https://aaamedicines.org.uk/guidelines/cardiovascular-system/thromboprophylaxis-lmwh-dose-adjustment-in-extremes-of-weight-and-renal-impairment/
export function weightDose(record, treatment = false) {
  const weight = record.patient.weightKg;
  if (!weight) return null;
  if (treatment) return { dose: `${Number(weight.toFixed(1))} mg`, frequency: 'Every 12 hours' };
  return { dose: `${weight < 50 ? 20 : weight <= 150 ? 40 : 60} mg`, frequency: weight > 100 ? 'Every 12 hours' : 'Once daily' };
}
const enoxaparin = formulary.find(drug => drug.id === 'enoxaparin').products[0];
function recentEgfr(record) {
  const renal = renalFunction(record), elapsed = Date.parse(getDemoNow()) - Date.parse(renal?.time);
  return elapsed >= 0 && elapsed <= renalStaleHours * 3600000 ? renal.egfr : undefined;
}
// Use the ward's existing weight bands only for adults with recent renal data.
export function enoxaparinPreset(record, treatment = false) {
  const { age, weightKg } = record.patient;
  if (!(age >= 18 && Number.isFinite(weightKg) && weightKg > 0)) return null;
  if (!(recentEgfr(record) >= 30)) return null;
  const regimen = weightDose(record, treatment);
  if (!doseAllowed(enoxaparin, regimen.dose) || mg(regimen.dose) * dosesPerDay[regimen.frequency] > enoxaparin.maxDailyMg) return null;
  return regimen;
}

// Prefer once daily only on products that offer it. Retain the existing
// specialist regimens even when once daily is an alternative on that route.
const preferredFrequency = {
  paracetamol: 'Every 8 hours', naproxen: 'Twice daily', ibuprofen: 'Every 8 hours',
  tacrolimus: 'Twice daily', vancomycin: 'Every 12 hours', ceftazidime: 'Every 8 hours',
  'insulin-aspart': 'With meals', metoclopramide: 'Every 8 hours as needed',
  ondansetron: 'Every 8 hours as needed', loperamide: 'Every 4 hours as needed',
};
// The list of strengths stays in display order. A reviewed adult default
// belongs to a specific product and route, and only seeds a new draft.
function initialDose(drug, product, record) {
  const first = product.doses[0];
  if (drug.id === 'co-amoxiclav' && !(record.patient.age >= 18 && record.patient.weightKg >= 40)) return '';
  // SIM14 2N7: newborn vitamin K is 1 mg IM, 0.5 mg under 1.5 kg.
  if (drug.id === 'phytomenadione' && product.route === 'Intramuscular') return record.patient.weightKg < 1.5 ? '0.5 mg' : '1 mg';
  if (!product.adultDose) return first;
  const { age, weightKg } = record.patient;
  if (!(age >= 18)) return '';
  if (drug.id === 'paracetamol' && (!(weightKg >= product.perKgBelowKg) || liverFunction(record)?.impaired)) return first;
  if (drug.allergyClass === 'nsaid') {
    const egfr = renalFunction(record)?.egfr;
    if (egfr < 30) return '';
    if (egfr < 60 || age >= 65) return first;
  }
  if (drug.id === 'telmisartan' && renalFunction(record)?.egfr < 30) return first;
  if (drug.id === 'ertapenem' && !(recentEgfr(record) > 30)) return '';
  return product.adultDose;
}
export function prescriptionDefaults(drug, product, record, { direct = false, treatment = false } = {}) {
  let dose = initialDose(drug, product, record);
  let frequency = [product.defaultFrequency, preferredFrequency[drug.id], 'Once daily'].find(value => product.frequencies.includes(value)) || product.frequencies[0];
  if (drug.id === 'enoxaparin') {
    const preset = enoxaparinPreset(record, treatment);
    dose = preset?.dose || '';
    frequency = preset?.frequency || 'Once daily';
  }
  // Keep individualized outpatient doses for the prescriber to enter.
  if (direct && (!(record.patient.age >= 18) || register[drug.id]?.highRisk || ['tacrolimus', 'ciclosporin', 'mycophenolate', 'darbepoetin'].includes(drug.id))) dose = '';
  return { dose, frequency, times: defaultDoseTimes(drug.id, product.route, frequency) };
}
// RAAS and pregnancy warnings: https://www.ema.europa.eu/en/documents/product-information/micardis-epar-product-information_en.pdf
// ---------------------------------------------------------------- order workflow: approval, supply and verbal orders
export const supplyStatuses = ['Pending approval', 'Ordered', 'Compounding', 'Supplied'];
// Pharmacist recommendations: their kind, and the doctor's answers. Superseded: no longer relevant (the order changed).
// Forwarded: handed over to another doctor, still pending.
export const interventionTypes = ['Dose change', 'Stop medicine', 'Start medicine', 'Switch medicine', 'Limit supply', 'Avoid medicine', 'Monitoring or level', 'Interaction', 'Deprescribing', 'Other'];
export const interventionDecisions = ['Accepted', 'Declined', 'Superseded', 'Forwarded'];
// A protocol (standing) order is started by the nurse under a hospital protocol and countersigned by the doctor named.
export const verbalModes = ['Verbal', 'Telephone', 'Protocol order'];
// SIM13 0E16: where a subcutaneous or intramuscular dose was injected, to rotate sites.
export const injectionSites = ['Left abdomen', 'Right abdomen', 'Left thigh', 'Right thigh', 'Left upper arm', 'Right upper arm', 'Left buttock', 'Right buttock'];
export const injectedRoute = route => ['Subcutaneous', 'Intramuscular'].includes(route);
// SIM12 2N2: nurse-initiated protocols, as order templates: the nurse starts one, the responsible doctor countersigns it.
export const nurseProtocols = [
  { id: 'hypoglycaemia', label: 'Hypoglycaemia protocol', drugId: 'glucose-20', route: 'IV', dose: '100 mL', frequency: 'Once', indication: 'Hypoglycaemia (capillary glucose below 4 mmol/L): nurse-initiated protocol', repeat: { count: 2, afterMinutes: 15, criterion: 'Capillary glucose still below 4 mmol/L' },
    // SIM14 3K1: under one year the protocol gives glucose 10 % 2 mL/kg, never the adult bag.
    infant: { drugId: 'glucose-10', mlPerKg: 2, indication: 'Neonatal hypoglycaemia (capillary glucose below 2.6 mmol/L): nurse-initiated protocol', repeat: { count: 1, afterMinutes: 30, criterion: 'Capillary glucose still below 2.6 mmol/L' } } },
];
export const isInfectionSpecialist = user => user?.role === 'doctor' && user.specialty === 'Infectious diseases';
// An authorization is used once, even if its prescription is later stopped.
export function advanceApproval(record, order) {
  if (!record.medicationAuthorizations?.length) return;
  const date = tallinnDate(order.start || order.startAt || getDemoNow());
  return record.medicationAuthorizations.find(item =>
    item.encounterId === order.encounterId && item.drugId === order.drugId && item.route === order.route &&
    item.byId !== order.authorId && item.validThrough >= date && item.validThrough >= tallinnDate(getDemoNow()) &&
    !record.medications.some(med => med.approval?.authorizationId === item.id));
}
// What a new hospital prescription needs before the ward can give it from stock.
export function orderWorkflow(drugId, config) {
  const info = drugInfo(drugId, config);
  if (!info) return {};
  return { ...(info.restricted ? { approval: { status: 'Pending' } } : {}), ...(info.restricted || !info.inStock ? { supply: { status: info.restricted ? 'Pending approval' : 'Ordered' } } : {}) };
}
// Demo messages that a pharmacy system (Business Central) and the compounding system (CATO) would receive. Never sent.
export function pharmacyMessage(kind, medication, at) {
  const system = kind === 'Compounding' ? 'CATO compounding (demo)' : 'Pharmacy, Business Central (demo)';
  const type = { Ordered: 'Supply order', Compounding: 'Compounding request', Supplied: 'Supply confirmation', Approved: 'Approval notice', Rejected: 'Cancellation' }[kind];
  return { at, system, type, text: `${type} · ${medication.id} · ${medication.name} ${medication.dose} ${medication.route} ${medicationFrequency(medication, 'en')} · ${register[medication.drugId]?.nomenclature || '-'} · patient ${medication.patientId}` };
}

// ---------------------------------------------------------------- barcode scan at administration
// A restart repeats any previous bedside checks on the dose, including when
// the formulary has changed since the bag was started.
// A second checker is required only for medicines flagged for it and for doses above the medicine's limit, not for every high-risk medicine.
export function bedsideChecks(medication, config, dose) {
  const checks = dose ? [dose, ...(dose.interruptions || [])] : [];
  const info = drugInfo(medication?.drugId, config);
  return {
    wristband: checks.some(check => check.wristband),
    second: Boolean(info?.doubleCheck || largeDose(medication, info) || checks.some(check => check.secondChecker)),
  };
}
// "20 mg", "0,5 g", "30 IU" (or the Estonian "30 RÜ") as { value, unit }; null for anything else (ranges, "By correction scale").
function doseAmount(text) {
  const match = String(text ?? '').trim().match(/^(\d+(?:[.,]\d+)?) ?(mcg|mg|g|IU|RÜ|mmol)$/);
  return match ? { value: Number(match[1].replace(',', '.')), unit: match[2] === 'RÜ' ? 'IU' : match[2] } : null;
}
const massUnits = { mcg: 0.001, mg: 1, g: 1000 };
// A correction-scale dose counts as the scale's largest step, so the requirement is known before the glucose is entered.
function largeDose(medication, info) {
  const limit = doseAmount(info?.doubleCheckAbove);
  const given = medication?.correctionScale?.length ? { value: Math.max(...medication.correctionScale.map(row => row.units)), unit: 'IU' } : doseAmount(medication?.dose);
  if (!limit || !given) return false;
  const value = given.unit === limit.unit ? given.value : massUnits[given.unit] && massUnits[limit.unit] ? given.value * massUnits[given.unit] / massUnits[limit.unit] : null;
  return value !== null && value > limit.value;
}

// Empty means the optional check was omitted. A supplied but mismatched code returns null.
export function doseWristband(patient, code) {
  const band = String(code || '').trim().toUpperCase().replace(/^PAT:/, '');
  return !band || [patient.id, patient.personalCode].includes(band) ? band : null;
}

// Reads an EAN-13 / GTIN-14 or a GS1 DataMatrix string "(01)GTIN(17)expiry(10)lot". Returns the GTIN-14 or null.
export function scannedGtin(code) {
  const text = String(code || '').replace(/[\s\u001d]/g, '');
  const gs1 = text.match(/^\(?01\)?(\d{14})/);
  if (gs1) return gs1[1];
  return /^\d{8,14}$/.test(text) ? text.padStart(14, '0') : null;
}
// Checks a scanned package against the product of the medication being given.
export function checkScan(medication, code) {
  const gtin = scannedGtin(code);
  if (!gtin) throw new Error('The barcode could not be read.');
  const expected = register[medication.drugId]?.gtin[medication.route];
  if (!expected || expected.padStart(14, '0') !== gtin) {
    const other = Object.entries(register).find(([, info]) => Object.values(info.gtin).some(value => value.padStart(14, '0') === gtin));
    throw Object.assign(new Error(other ? `Wrong medicine: the package is ${nameOf(other[0])}, not ${medication.name} ${medication.route}.` : 'The package is not in the formulary. Check the medicine before giving it.'), { code: 'scan_mismatch' });
  }
  return gtin;
}

// ---------------------------------------------------------------- medication report
const dayCount = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
// Administrations per medicine for the inpatients of a ward label, a department ('unit:<id>') or all wards between two dates, both included.
export function medicationReport(records, { from, to, ward = 'all' }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) throw new Error('Choose a period that ends on or after its start.');
  const days = dayCount(from, to);
  if (days > 31) throw new Error('Choose a period of up to 31 days.');
  const unitWards = ward.startsWith('unit:') ? departments.find(unit => unit.id === ward.slice(5))?.wards || [] : null;
  const inScope = location => ward === 'all' || (unitWards ? unitWards.some(item => locatedIn(location.ward, item)) : location.ward === ward);
  const patients = records.filter(record => record.patient.location?.setting === 'Inpatient' && inScope(record.patient.location));
  const rows = new Map(), missed = [], antimicrobial = new Map();
  const startISO = tallinnTimeToISO(from + 'T00:00'), endISO = tallinnTimeToISO(addDays(to, 1) + 'T00:00');
  for (const record of patients) {
    // A single signature may both appear on its own order and cover a later slot.
    // Count administrations by the signed order and actual Tallinn date.
    const given = Map.groupBy([...new Map((record.doseRecords || []).map(item => [item.id, item])).values()]
      .filter(item => item.action === 'given' && tallinnDate(item.time) >= from && tallinnDate(item.time) <= to), item => item.medicationId);
    for (const { medication, doses } of doseSchedule(record, from, days)) {
      if (!medication.drugId) continue;
      const row = rows.get(medication.drugId) || { drugId: medication.drugId, name: medication.name, atc: register[medication.drugId]?.atc || '', group: groupOf(medication.drugId), patients: new Set(), given: 0, skipped: 0, missed: 0, held: 0, planned: 0, amountMg: 0, volumeMl: 0 };
      const administrations = given.get(medication.id) || [];
      for (const item of administrations) {
        row.given++;
        row.amountMg += item.quantity || mg(item.prescribedDose || medication.dose) || 0;
      }
      for (const dose of doses) {
        if (dose.status === 'Skipped') row.skipped++;
        if (dose.status === 'Held') row.held++;
        if (['Planned', 'Rescheduled'].includes(dose.status)) row.planned++;
        if (dose.status !== 'Not recorded') continue;
        row.missed++;
        // The list holds only doses a nurse can still record; a stopped or changed order's slots stay in the counts (as unrecordedDoses).
        if (['Active', 'Scheduled'].includes(medication.status)) missed.push({ patientId: record.patient.id, patient: record.patient.name, ward: record.patient.location.ward, name: medication.name, dose: dose.prescribedDose || medication.dose, plannedAt: dose.plannedAt });
      }
      if (administrations.length && row.group === 'antimicrobial') {
        const key = `${record.patient.id}|${medication.drugId}`, item = antimicrobial.get(key) || { patient: record.patient.name, name: medication.name, atc: row.atc, days: new Set(), doses: 0 };
        for (const entry of administrations) item.days.add(tallinnDate(entry.time));
        item.doses += administrations.length;
        antimicrobial.set(key, item);
      }
      const volume = medication.infusion ? infusionState(record, medication, startISO, endISO).volume : 0;
      row.volumeMl += volume;
      if (administrations.length || doses.some(dose => dose.status !== 'Given') || volume) row.patients.add(record.patient.id);
      if (row.patients.size) rows.set(medication.drugId, row);
    }
  }
  const list = [...rows.values()].map(row => ({ ...row, patients: row.patients.size })).toSorted((a, b) => a.atc.localeCompare(b.atc) || a.name.localeCompare(b.name));
  return {
    from, to, ward, days, patients: patients.length, rows: list,
    totals: list.reduce((sum, row) => ({ given: sum.given + row.given, skipped: sum.skipped + row.skipped, missed: sum.missed + row.missed, held: sum.held + row.held }), { given: 0, skipped: 0, missed: 0, held: 0 }),
    antimicrobials: [...antimicrobial.values()].map(item => ({ ...item, days: item.days.size })),
    missed: missed.toSorted((a, b) => Date.parse(a.plannedAt) - Date.parse(b.plannedAt)),
  };
}

// ---------------------------------------------------------------- home list: prescription centre and other medicines
export const homeCategories = ['Prescription medicine', 'Over-the-counter medicine', 'Nutritional supplement'];
export const otherRoutes = ['Oral', 'Subcutaneous', 'Intramuscular', 'Inhaled', 'Topical', 'Transdermal', 'Eye', 'Intraperitoneal', 'Other'];
const plain = (value, label, max = 200, optional = false) => {
  const text = typeof value === 'string' ? value.trim() : '';
  if (optional && !text) return '';
  if (!text || text.length > max || /[\u0000-\u001f\u007f]/.test(text)) throw new Error(`Enter ${label} of 1 to ${max} characters.`);
  return text;
};
// A home-list entry outside the formulary (depot injections, biologicals, over-the-counter medicines, supplements).
// With `replacing`, a change of that entry (the same name may stay).
export function draftOtherHomeMedicine(input, record, replacing = null) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('The medicine could not be read.');
  const name = plain(input.name, 'the medicine name', 100);
  if (formulary.some(drug => drug.name.toLowerCase() === name.toLowerCase()) && name.toLowerCase() !== replacing?.name.toLowerCase()) throw new Error('This medicine is in the formulary. Choose it from the medicine search instead.');
  if ((record.homeMedications || []).some(item => item.id !== replacing?.id && item.status === 'Taking' && item.name.toLowerCase() === name.toLowerCase() && !homeSequential(item, input))) throw Object.assign(new Error(`${name} is already on the home medication list. To change the dose from a date, give the current row a last day and the new row a first day.`), { code: 'duplicate' });
  if (!homeCategories.includes(input.category)) throw new Error('Choose whether it is a prescription medicine, an over-the-counter medicine or a supplement.');
  if (!otherRoutes.includes(input.route)) throw new Error('Choose a route.');
  if (!homeSources.includes(input.source)) throw new Error('Choose where the medicine information comes from.');
  return { drugId: null, name, form: null, dose: plain(input.dose, 'the dose', 60), route: input.route, frequency: plain(input.frequency, 'how often it is taken', 60), indication: plain(input.indication, 'an indication', 200, true), source: input.source, category: input.category, nonFormulary: true, ...homeDetails(input) };
}
// Results to read beside a prescription: the medicine's own level with the last dose given before it was taken, and the
// value its dose follows (INR for warfarin, creatinine for vancomycin). Latest result per test.
const monitoredBy = { warfarin: ['inr'], vancomycin: ['creatinine'], gentamicin: ['creatinine'] };
export function drugLevels(record, medication) {
  const ids = [...Object.values(tests).filter(test => test.drugId && test.drugId === medication.drugId).map(test => test.id), ...(monitoredBy[medication.drugId] || [])];
  const given = (record.doseRecords || []).filter(dose => dose.action === 'given' && (record.medications || []).find(item => item.id === dose.medicationId)?.drugId === medication.drugId);
  return ids.map(id => latest(record, id)).filter(Boolean).map(result => ({ testId: result.testId, value: result.value, ...(result.decimals ? { decimals: result.decimals } : {}), unit: tests[result.testId].unit, time: result.time, level: Boolean(tests[result.testId].drugId),
    lastDoseBefore: tests[result.testId].drugId ? given.filter(dose => Date.parse(dose.time) <= Date.parse(result.time)).map(dose => dose.time).toSorted((a, b) => Date.parse(a) - Date.parse(b)).at(-1) || null : null }));
}
// A printed prescription names the product, not the dose: a catalogue strength (or a form that carries its own, e.g. a suspension) and the form.
export function productStrengthForm(item) {
  const product = formulary.find(drug => drug.id === item.drugId)?.products.find(entry => sameRoute(entry, item));
  const form = item.form || product?.form || '';
  return [!/\d/.test(form) && product?.doses.includes(item.dose) ? item.dose : '', form].filter(Boolean);
}
// Fictional valid prescriptions in the national prescription centre, by personal identification code.
// dispensedAt null: prescribed but not bought at a pharmacy.
const erx = (id, drugId, name, form, dose, route, frequency, indication, prescribedAt, prescriber, dispensedAt, more = {}) => ({ id, drugId, name, form, dose, route, frequency, indication, prescribedAt, prescriber, dispensedAt, ...more });
export const prescriptionCentreSeed = {
  '99000002048': [
    erx('ERX-2026-118204', 'amlodipine', 'Amlodipine', 'Tablet', '5 mg', 'Oral', 'Once daily', 'Hypertension', '2026-09-02', 'Kadri Mets, family doctor', '2026-11-12'),
    erx('ERX-2026-120577', 'omeprazole', 'Omeprazole', 'Capsule', '20 mg', 'Oral', 'Once daily', 'Dyspepsia', '2026-10-01', 'Kadri Mets, family doctor', '2026-10-30'),
    erx('ERX-2026-124310', null, 'Colecalciferol 1000 IU', 'Tablet', '1 tablet', 'Oral', 'Once daily', 'Vitamin D deficiency', '2026-11-20', 'Kadri Mets, family doctor', null, { category: 'Prescription medicine' }),
  ],
  '99000002051': [
    erx('ERX-2026-101932', 'amlodipine', 'Amlodipine', 'Tablet', '5 mg', 'Oral', 'Once daily', 'Hypertension', '2026-06-15', 'Peeter Saar, family doctor', '2026-11-02'),
    erx('ERX-2026-101933', 'atorvastatin', 'Atorvastatin', 'Tablet', '40 mg', 'Oral', 'At night', 'Cardiovascular prevention', '2026-06-15', 'Peeter Saar, family doctor', '2026-11-02'),
    erx('ERX-2026-101934', 'ramipril', 'Ramipril', 'Capsule', '5 mg', 'Oral', 'Once daily', 'Hypertension', '2026-06-15', 'Peeter Saar, family doctor', '2026-11-02'),
    erx('ERX-2026-088410', null, 'Denosumab 60 mg/mL', 'Prefilled syringe', '60 mg', 'Subcutaneous', 'Every 6 months', 'Osteoporosis · depot injection, next dose due February 2027', '2026-08-10', 'Anu Kivi, endocrinologist', '2026-08-18', { category: 'Prescription medicine' }),
    erx('ERX-2026-125002', null, 'Bisoprolol 2.5 mg', 'Tablet', '2.5 mg', 'Oral', 'Once daily', 'Hypertension', '2026-11-20', 'Peeter Saar, family doctor', null, { category: 'Prescription medicine' }),
  ],
  '99000002062': [],
};
// Answers a query like the national service would: the person must have a personal identification code; prescriptions
// issued in this demo (e-prescriptions) are listed with the seeded ones.
export function queryPrescriptionCentre(record, issued = []) {
  const code = record.patient.personalCode;
  if (!/^\d{11}$/.test(code || '')) throw Object.assign(new Error('The prescription centre (demo) needs a valid personal identification code. Identify the patient first.'), { status: 404 });
  return [...(prescriptionCentreSeed[code] || []), ...issued.filter(item => item.patientId === record.patient.id && (!item.status || item.status === 'Accepted (demo)'))];
}
// Small oral-ingredient examples from Tervisekassa's October 2026 list. The demo has
// no package-level coverage, specialist restrictions or individual authorisations.
// https://tervisekassa.ee/partnerile/ravimitest/soodusravimid
const hypertension = ['I10', 'I11', 'I12', 'I13', 'I15'];
const demoCoverage = new Map([
  ['amlodipine', [...hypertension, 'I20']],
  ['ramipril', [...hypertension, 'I50']],
  ['telmisartan', hypertension],
  ['metformin', ['E11', 'E14']],
  ['levothyroxine', ['E03', 'E89.0', 'E89.3']],
]);
export function prescriptionCoverage(patient, at = getDemoNow()) {
  const date = tallinnDate(at);
  const age = patient.dob ? ageOn(patient.dob, date) : null;
  let insurance = patient.insurance;
  if (!insurance) {
    try { insurance = ehifResponse(patient, at); }
    catch (error) { if (error.status !== 422) throw error; }
  }
  const status = insurance?.validUntil && insurance.validUntil < date ? 'Insurance expired' : insurance?.status || 'Insurance unknown';
  return { status, age: Number.isInteger(age) && age >= 0 ? age : null, basis: insurance?.basis };
}
export function prescriptionDiscount({ status, age, basis }, drugId, diagnosisCode) {
  if (!drugId || !diagnosisCode) return { rate: null, reason: 'Choose a medicine and diagnosis.' };
  if (status === 'Not insured') return { rate: 0, reason: 'Not insured' };
  if (status !== 'Insured') return { rate: null, reason: status };
  if (age === null) return { rate: null, reason: 'Date of birth unknown' };
  const codes = demoCoverage.get(drugId);
  if (!codes) return { rate: null, reason: 'No demo rule for this medicine.' };
  if (age < 4) return { rate: 100, reason: 'Child under 4' };
  if (!codes.some(code => diagnosisCode === code || diagnosisCode.startsWith(code + '.'))) return { rate: 50, reason: 'Standard rate for this medicine' };
  if (drugId === 'levothyroxine') return { rate: 100, reason: 'Diagnosis-specific rate' };
  if (age <= 16 || age >= 63 || ['Old-age pension', 'Incapacity for work pension'].includes(basis)) return { rate: 90, reason: 'Diagnosis and age or pension entitlement' };
  return { rate: 75, reason: 'Diagnosis-specific rate' };
}
// An e-prescription issued from a hospital prescription (demo prescription centre).
export function draftEPrescription(medication, record, user, id, at, options = {}, catalogue) {
  if (!medication?.drugId || medication.infusion) throw new Error('Only formulary medicines that are not infusions can be prescribed for home.');
  if (!['Active', 'Scheduled', 'Paused', 'Taking'].includes(medication.status)) throw new Error('Choose a current hospital prescription.');
  if (medication.route !== 'Oral' && medication.route !== 'Subcutaneous') throw new Error(`${medication.name} ${medication.route} is given in hospital only.`);
  const quantity = options.quantity ?? 1, repeats = options.repeats ?? 0, validDays = options.validDays ?? 180;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000 || !Number.isInteger(repeats) || repeats < 0 || repeats > 12 || !Number.isInteger(validDays) || validDays < 1 || validDays > 366) throw new Error('Choose a quantity, validity and repeat count within the permitted limits.');
  const diagnosisCode = String(options.diagnosisCode || '').trim().toUpperCase();
  if (diagnosisCode && !findIcd10(diagnosisCode, catalogue, tallinnDate(at))) throw new Error('Choose a valid diagnosis code.');
  const assessment = prescriptionDiscount(prescriptionCoverage(record.patient, at), medication.drugId, diagnosisCode);
  if (diagnosisCode && assessment.rate === null && options.fullPrice !== true) throw new Error('Confirm prescribing at full price when the demo rate is unknown.');
  const discount = assessment.rate ?? 0;
  // Freeze the home-list start and last day with the dosing fields. The prescription's dispensing validity is independent.
  const home = medication.status === 'Taking' ? medication : record.homeMedications?.find(item => item.importedFrom?.id === medication.id || item.ePrescription?.fromMedicationId === medication.id);
  if (homeCourseEnded(home, at)) throw new Error('The last day cannot be in the past.');
  return erx(id, medication.drugId, medication.name, medication.form || null, medication.dose, medication.route, medication.frequency, medication.indication || '', tallinnDate(at), user.name, null, { patientId: record.patient.id, fromMedicationId: medication.id, ...prnLimits(medication), ...(home?.from ? { from: home.from, fromTime: home.fromTime } : {}), ...(home?.until ? { until: home.until } : {}), issuedAt: at, discount, diagnosisCode, quantity, quantityUnit: options.quantityUnit === 'Packages' ? 'Packages' : 'Units', validUntil: addDays(tallinnDate(at), validDays), repeats, prescribingBy: options.prescribingBy === 'Product' ? 'Product' : 'Active ingredient', status: options.response === 'Rejected' ? 'Rejected (demo)' : options.response === 'Unavailable' ? 'Unsent (demo)' : 'Accepted (demo)' });
}

// ---------------------------------------------------------------- national medication list (FHIR R4) export
const fhirStatus = { Active: 'active', Scheduled: 'active', Paused: 'on-hold', Stopped: 'stopped', Replaced: 'stopped', Completed: 'completed', Expired: 'cancelled', 'Entered in error': 'entered-in-error' };
const code = drugId => register[drugId] ? { coding: [{ system: 'http://www.whocc.no/atc', code: register[drugId].atc, display: nameOf(drugId) }] } : null;
// A FHIR R4 collection bundle of the patient's hospital prescriptions, home medicines and recorded administrations,
// as the national medication list (Ravimiskeem) would receive them. Generated for display; never sent.
export function fhirMedicationBundle(record) {
  const subject = { identifier: { system: 'https://fhir.ee/sid/pid/est/ni', value: record.patient.personalCode }, display: record.patient.name };
  const medicationConcept = item => code(item.drugId) || { text: item.name };
  const requests = (record.medications || []).filter(item => item.status !== 'Entered in error').map(item => ({ resource: {
    resourceType: 'MedicationRequest', id: item.id, status: item.frequency === 'Once' && item.status === 'Replaced' ? 'cancelled' : fhirStatus[effectiveStatus(item)] || 'unknown', intent: 'order', medicationCodeableConcept: medicationConcept(item), subject, authoredOn: item.start,
    requester: { display: item.author }, dosageInstruction: [{ text: `${item.firstDose ? `First ${item.firstDose}, then ` : ''}${item.dose} ${item.route} ${medicationFrequency(item, 'en')}${item.startCondition ? ` · Give only if: ${item.startCondition}` : ''}${item.nursingInstructions ? ` · ${item.nursingInstructions}` : ''}`, route: { text: item.route }, ...(item.end && Date.parse(item.end) >= Date.parse(item.start) && !(item.frequency === 'Once' && item.status === 'Replaced') ? { timing: { repeat: { boundsPeriod: { start: item.start, end: item.end } } } } : {}) }],
  } }));
  const statements = (record.homeMedications || []).filter(item => item.status !== 'Entered in error').map(item => ({ resource: {
    resourceType: 'MedicationStatement', id: item.id, status: item.status === 'Taking' ? 'active' : 'stopped', medicationCodeableConcept: medicationConcept(item), subject, dosage: [{ text: `${item.dose} ${item.route} ${medicationFrequency(item, 'en')}` }], informationSource: { display: item.source },
  } }));
  const administrations = (record.doseRecords || []).filter(item => item.action === 'given').map(item => {
    const medication = (record.medications || []).find(entry => entry.id === item.medicationId);
    const timing = timedDose(medication, item);
    let status = 'completed';
    if (['stop', 'closed'].includes(timing?.outcome)) status = 'stopped';
    else if (timing?.paused) status = 'on-hold';
    else if (timing && !timing.outcome) {
      status = Date.parse(timing.endTime) > Date.parse(getDemoNow()) ? 'in-progress' : 'unknown';
    }
    // A projected end is not a witnessed stop. Keep it separate from any recorded end.
    const effective = timing || item.endTime
      ? { effectivePeriod: { start: item.time, ...(item.endTime ? { end: item.endTime } : {}) } }
      : { effectiveDateTime: item.time };
    const note = (item.interruptions || []).map(event => ({
      time: event.time, authorString: event.by, text: (event.action === 'pause' ? 'Paused' : 'Resumed') + ': ' + event.reason,
    }));
    if (item.conditionMet === true && item.conditionEvidence) note.push({
      time: item.recordedAt || item.time, authorString: item.recordedBy || item.by, text: 'Condition met: ' + item.conditionEvidence,
    });
    if (item.finish) note.push({ time: item.endTime, authorString: item.finish.by,
      text: (item.finish.action === 'stop' ? 'Stopped early' : 'Finished') + (item.finish.reason ? ': ' + item.finish.reason : '') });
    if (timing?.outcome === 'closed') note.push({ time: medication.end, text: 'Order ended. Dose end unconfirmed.' });
    if (timing?.endTime && !timing.outcome) note.push({ text: 'Expected end: ' + timing.endTime });
    return { resource: { resourceType: 'MedicationAdministration', id: item.id.replace(/[^A-Za-z0-9.-]/g, '-').slice(0, 64), status, medicationCodeableConcept: medication ? medicationConcept(medication) : { text: item.medicationId }, subject, ...effective, ...(note.length ? { note } : {}), performer: [{ actor: { display: item.by } }], request: { reference: `MedicationRequest/${item.medicationId}` }, dosage: medication ? { text: item.prescribedDose || medication.dose, route: { text: medication.route } } : undefined } };
  });
  return { resourceType: 'Bundle', type: 'collection', timestamp: getDemoNow(), meta: { tag: [{ code: 'demo', display: 'Demonstration data, not sent' }] }, entry: [...requests, ...statements, ...administrations] };
}

// ---------------------------------------------------------------- adverse drug reactions
export const reactionSeverities = ['Mild', 'Moderate', 'Severe', 'Life-threatening'];
export const reactionActions = ['Medicine stopped', 'Dose reduced', 'Medicine continued', 'Treated with another medicine'];
export function draftAdverseReaction(input, record) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('The adverse reaction could not be read.');
  const medication = input.medicationId ? (record.medications || []).find(item => item.id === input.medicationId) : null;
  if (input.medicationId && !medication) throw new Error('Choose a prescription of this patient.');
  const named = !medication && !input.drugId && typeof input.medicine === 'string' && input.medicine.trim() ? { id: null, name: input.medicine.trim().slice(0, 100) } : null;
  const drug = formulary.find(item => item.id === (medication?.drugId || input.drugId)) || named;
  if (!drug) throw new Error('Choose the medicine that caused the reaction.');
  if (!reactionSeverities.includes(input.severity)) throw new Error('Choose how severe the reaction was.');
  if (!reactionActions.includes(input.action)) throw new Error('Choose what was done about the reaction.');
  const onset = typeof input.onset === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(input.onset) ? Date.parse(input.onset) : NaN;
  if (!Number.isFinite(onset)) throw new Error('Choose when the reaction started.');
  if (onset > Date.parse(getDemoNow())) throw new Error('The reaction cannot start in the future.');
  if (typeof input.addAllergy !== 'boolean' || typeof input.reported !== 'boolean') throw new Error('The adverse reaction could not be read.');
  return { patientId: record.patient.id, medicationId: medication?.id || null, drugId: drug.id, medicine: drug.name, reaction: plain(input.reaction, 'the reaction', 200), severity: input.severity, action: input.action, onset: new Date(onset).toISOString(), addAllergy: input.addAllergy, reported: input.reported };
}
export const reactionAllergyText = reaction => `${reaction.medicine} · ${reaction.reaction} (${reaction.severity.toLowerCase()})`;

// ---------------------------------------------------------------- blood products
export const bloodProducts = [
  { id: 'rbc', label: 'Red cells (SAGM, leucodepleted)', code: 'E0336', unitMl: 280, rule: 'cells', maxUnits: 4 },
  { id: 'plasma', label: 'Fresh frozen plasma', code: 'E2556', unitMl: 250, rule: 'plasma', maxUnits: 4 },
  { id: 'platelets', label: 'Platelets, pooled', code: 'E4544', unitMl: 300, rule: 'any', maxUnits: 2 },
  { id: 'cryo', label: 'Cryoprecipitate', code: 'E3587', unitMl: 50, rule: 'any', maxUnits: 10 },
];
// Massive transfusion protocol: every pack orders red cells, plasma and platelets in this ratio as emergency orders.
export const defaultMtpRatio = { rbc: 4, plasma: 4, platelets: 1 };
export function checkMtpRatio(ratio) {
  if (!ratio || typeof ratio !== 'object' || Array.isArray(ratio) || Object.keys(ratio).some(key => !Object.hasOwn(defaultMtpRatio, key))) throw new Error('Enter the units of red cells, plasma and platelets per pack.');
  if (Object.keys(defaultMtpRatio).some(id => !Number.isInteger(ratio[id]) || ratio[id] < 0 || ratio[id] > bloodProducts.find(item => item.id === id).maxUnits) || !Object.values(ratio).some(Boolean)) throw new Error('Enter whole units per pack: red cells and plasma 0–4, platelets 0–2, at least one unit.');
  return { rbc: ratio.rbc, plasma: ratio.plasma, platelets: ratio.platelets };
}
// Uncrossmatched emergency units: group O red cells, plasma compatible with the patient (AB when unknown), any platelets.
// Emergency red cells are group O; a patient known to be RhD negative gets RhD-negative cells.
export const emergencyGroupAllowed = (productId, patientGroup, unitGroup) => unitGroups.includes(unitGroup) && (productId === 'rbc' ? unitGroup.startsWith('O') && !(unitGroups.includes(patientGroup) && patientGroup.endsWith('-') && unitGroup.endsWith('+')) : compatible(productId, patientGroup, unitGroup));
export const bloodAttributes = ['Irradiated', 'Washed'];
export const bloodUrgencies = ['Routine', 'Urgent', 'Emergency'];
export const unitGroups = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];
export const reactionTypes = ['Febrile non-haemolytic reaction', 'Allergic reaction', 'Anaphylaxis', 'Acute haemolytic reaction', 'Transfusion-associated circulatory overload', 'Transfusion-related acute lung injury', 'Other'];
const antigens = group => new Set([...(group.replace(/[+-]$/, '') === 'AB' ? ['A', 'B'] : group.startsWith('O') ? [] : [group[0]])]);
// Red cells: the unit carries no ABO antigen the patient lacks, and an RhD-negative patient gets RhD-negative cells.
// Plasma: the donor plasma has no antibody against the patient's antigens. An unknown blood group is treated as O RhD-negative
// for cells and AB for plasma (emergency universal units). Platelets and cryoprecipitate accept any group in this demo.
export function compatible(productId, patientGroup, unitGroup) {
  const product = bloodProducts.find(item => item.id === productId);
  if (!product || !unitGroups.includes(unitGroup)) return false;
  const known = unitGroups.includes(patientGroup);
  if (product.rule === 'any') return true;
  if (product.rule === 'cells') {
    const recipient = known ? antigens(patientGroup) : new Set(), negative = !known || patientGroup.endsWith('-');
    return [...antigens(unitGroup)].every(antigen => recipient.has(antigen)) && !(negative && unitGroup.endsWith('+'));
  }
  const recipient = known ? antigens(patientGroup) : new Set(['A', 'B']);
  return [...recipient].every(antigen => antigens(unitGroup).has(antigen));
}
export function draftBloodOrder(input, record, { operations = [] } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('The blood product order could not be read.');
  const product = bloodProducts.find(item => item.id === input.productId);
  if (!product) throw new Error('Choose a blood product.');
  if (!Number.isInteger(input.units) || input.units < 1 || input.units > product.maxUnits) throw new Error(`Order 1 to ${product.maxUnits} units.`);
  if (!bloodUrgencies.includes(input.urgency)) throw new Error('Choose how urgent the order is.');
  if (!Array.isArray(input.attributes) || input.attributes.some(item => !bloodAttributes.includes(item)) || new Set(input.attributes).size !== input.attributes.length) throw new Error('Choose special requirements from the list.');
  const needed = typeof input.neededAt === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(input.neededAt) ? Date.parse(input.neededAt) : NaN, now = Date.parse(getDemoNow());
  if (!Number.isFinite(needed)) throw new Error('Choose when the blood is needed.');
  if (needed < now - 60000 || needed > now + 30 * 86400000) throw new Error('Choose a time from now up to 30 days ahead.');
  if (input.urgency === 'Emergency' && needed > now + 3600000) throw new Error('An emergency order is needed within an hour.');
  const operation = input.operationId ? operations.find(item => item.id === input.operationId && item.patientId === record.patient.id && !['Completed', 'Cancelled'].includes(item.status)) : null;
  if (input.operationId && !operation) throw new Error('Choose an open operation of this patient.');
  const encounter = (record.encounters || []).find(item => item.id === input.encounterId && ['Active', 'Scheduled'].includes(item.status));
  if (!encounter) throw new Error('Choose an open encounter of this patient.');
  return {
    patientId: record.patient.id, encounterId: encounter.id, productId: product.id, product: product.label, units: input.units, urgency: input.urgency, attributes: input.attributes,
    neededAt: new Date(needed).toISOString(), preBooking: needed > now + 24 * 3600000 || Boolean(operation), operationId: operation?.id || null, operation: operation?.label || null,
    indication: plain(input.indication, 'an indication', 200),
    // Patient characteristics printed on the order and checked at the bedside.
    patient: { name: record.patient.name, personalCode: record.patient.personalCode, recordNumber: record.patient.id, bloodType: record.patient.bloodType || 'Unknown', sex: record.patient.sex, dob: record.patient.dob || null, ward: record.patient.location?.ward || record.patient.location?.clinic || null },
  };
}
// A warning (not a block) when a blood order has no ABO/RhD group or no released group and screen from the last 72 hours.
export function groupScreenWarning(record, labResults = [], now = getDemoNow()) {
  const valid = labResults.some(row => row.patientId === record.patient.id && row.groupScreen?.bloodGroup && ['Released', 'Amended'].includes(row.status) && Date.parse(row.collectedAt || row.releasedAt) >= Date.parse(now) - 72 * 3600000);
  const unknown = !unitGroups.includes(record.patient.bloodType);
  return valid && !unknown ? null : unknown ? 'Blood group unknown and no valid group and screen: send a group and screen sample before crossmatch.' : 'No group and screen from the last 72 hours: send a new sample before crossmatch.';
}
// Bedside two-person check: the wristband and the unit are scanned and compared with the order and its crossmatch.
// Returns every mismatch; any mismatch blocks the transfusion.
export function bedsideMismatches(order, unit, { wristband, unitNumber, secondCheckerId, userId }) {
  const problems = [];
  if (String(wristband || '').trim().toUpperCase() !== order.patient.recordNumber.toUpperCase()) problems.push('The wristband does not belong to the patient on the order.');
  if (!unit || String(unitNumber || '').trim().toUpperCase() !== unit.number.toUpperCase()) problems.push('The scanned unit is not a crossmatched unit of this order.');
  if (unit && unit.crossmatch !== 'Compatible') problems.push('The unit is not crossmatch compatible.');
  if (unit && !compatible(order.productId, order.patient.bloodType, unit.group)) problems.push(`Blood group mismatch: ${unit.group} ${order.product.toLowerCase()} for a ${order.patient.bloodType} patient.`);
  if (unit && unit.expiry < tallinnDate(getDemoNow())) problems.push('The unit has expired.');
  if (!secondCheckerId || secondCheckerId === userId) problems.push('A second person must confirm the check.');
  return problems;
}
// HL7 v2.5 blood bank messages the hospital would exchange with the Blood Centre: OMB^O27 order, BPS^O29 dispense,
// BTS^O31 transfusion or return. Generated for display only.
export function bloodMessage(type, order, at, detail = '') {
  const stamp = at.replace(/[-:TZ]/g, '').slice(0, 14);
  const [surname, ...given] = order.patient.name.split(' ').reverse();
  const header = `MSH|^~\\&|EHIS|DEMO-HOSPITAL|BLOOD-CENTRE|EE-VEREKESKUS|${stamp}||${type}|${order.id}-${stamp}|P|2.5`;
  const pid = `PID|1||${order.patient.recordNumber}^^^DEMO-HOSPITAL^MR~${order.patient.personalCode}^^^EE^NI||${surname}^${given.reverse().join(' ')}||${(order.patient.dob || '').replace(/-/g, '')}|${order.patient.sex?.[0] || 'U'}`;
  const product = bloodProducts.find(item => item.id === order.productId);
  return { at, system: 'Blood Centre (demo)', type, text: [header, pid, `ORC|${type.startsWith('OMB') ? 'NW' : 'SC'}|${order.id}`, `BPO|1|${product.code}^${product.label}|${order.units}|||${order.neededAt.replace(/[-:TZ]/g, '').slice(0, 12)}|${order.attributes.join('~')}`, ...(detail ? [`NTE|1||${detail}`] : [])].join('\n') };
}
// SIM12 1E11: the diastolic pressure is recorded too (optional, so older entries and quick checks stay valid).
export const transfusionVitals = [['temperature', 'Temperature', '°C', 34, 42], ['heartRate', 'Heart rate', '/min', 20, 250], ['systolic', 'Systolic blood pressure', 'mmHg', 50, 260], ['diastolic', 'Diastolic blood pressure', 'mmHg', 20, 160, true]];
export function checkVitals(values, { partial = false } = {}) {
  if (!values || typeof values !== 'object' || Array.isArray(values) || Object.keys(values).some(key => !transfusionVitals.some(([id]) => id === key))) throw new Error('Enter temperature, heart rate and systolic blood pressure.');
  for (const [id, label, , min, max, optional] of transfusionVitals) if (!((optional || partial) && [undefined, null].includes(values[id])) && (typeof values[id] !== 'number' || !Number.isFinite(values[id]) || values[id] < min || values[id] > max)) throw new Error(`Enter ${label.toLowerCase()} from ${min} to ${max}.`);
  return Object.fromEntries(transfusionVitals.filter(([id]) => typeof values[id] === 'number').map(([id]) => [id, values[id]]));
}
