import { mayCompileNote } from './note-access.js';
import { recordText } from './i18n.js';
import { assessmentItems, nursingAssessments } from './history-sections.js';
// R6 nursing process and chart: needs assessment, a demo nursing-diagnosis catalogue written for this demo (not NANDA-I),
// care plan, interventions and evaluation; inserted devices with dwell times and reminders; fluid balance; the flowsheet
// (configurable rows, limits and timeline) and compiled handover and nursing discharge summaries. Shared by the browser and the API.
import { formulary, timedDose, getDemoNow, tallinnDate, tallinnMinute, tallinnTimeToISO, addDays, infusionState, activeEncounter, latestMeasuredWeight, ageMonths, vitalSigns, vitalSummary, earlyWarningScore, newsApplies, hasVitalSigns, overdueObservations, ageVitalSigns, isNewborn, tests as labTests, doseSchedule, getCareEvents, observationIntervals, oxygenText, reflexGrades, gcsTotal } from './model.js';
import { plainText as unformatText } from './rich-text.js';
import { treatmentLimits } from './patient-case.js';
import { respiratoryTimeline, respiratoryText, kinds as specialtyKinds, ctgLabels as specialtyLabels, kitchenDiet, liveDietOrder, restrictions as dietRestrictions, iddsiFood, observationCheckDue } from './specialties.js';

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const hour = 3600000, day = 24 * hour;
const plainText = (value, label, maximum = 200, optional = true) => {
  if ((value === undefined || value === null || value === '') && optional) return '';
  if (typeof value !== 'string' || !value.trim() || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) fail(400, `${label} can have 1 to ${maximum} characters.`);
  return value.trim();
};
// A time in the past, at most `back` hours ago.
function pastTime(value, now, back = 24) {
  const at = typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
  if (at > Date.parse(now) + 60000) fail(400, 'The time cannot be in the future.');
  if (!Number.isFinite(at) || at < Date.parse(now) - back * hour) fail(400, back > 24 ? `Choose a time within the last ${back / 24} days.` : 'Choose a time within the last 24 hours.');
  return new Date(at).toISOString();
}
const live = item => item.status !== 'Entered in error';
const byTime = key => (a, b) => Date.parse(a[key]) - Date.parse(b[key]);

export const canNurse = user => ['doctor', 'resident', 'nurse'].includes(user?.role);
// Physiotherapists plan and record mobility care (diagnosis Reduced mobility) on the nursing care plan.
export const mobilityDiagnosis = 'ND-MOB';
// SIM16: the social worker (based on physiotherapist) plans and records no care, as with scores (server/ehr-patient-case.mjs recordsScores).
export const canPlanCare = (user, diagnosisId) => canNurse(user) || (user?.role === 'physiotherapist' && !user?.roles?.includes('social-worker') && diagnosisId === mobilityDiagnosis);

// ---- Catalogues (demo content written for this prototype) ----
export { assessmentItems };
// Interventions: how often they are planned, the nursing specialty and the outcome they work towards.
export const nursingInterventions = [
  { id: 'reposition', label: 'Reposition and relieve pressure', everyHours: 2, specialty: 'General nursing', outcome: 'skin-intact' },
  { id: 'skin-check', label: 'Inspect skin at pressure points', everyHours: 12, specialty: 'Wound care', outcome: 'skin-intact' },
  { id: 'wound-care', label: 'Wound care and dressing', everyHours: 24, specialty: 'Wound care', outcome: 'wound-healing' },
  // SIM16: pressure injury care and a dressing changed every few days.
  { id: 'air-mattress', label: 'Alternating-air pressure mattress in use and working', everyHours: 8, specialty: 'Wound care', outcome: 'skin-intact' },
  { id: 'heel-offload', label: 'Heels off-loaded (pillow or heel boots)', everyHours: 4, specialty: 'Wound care', outcome: 'skin-intact' },
  { id: 'dressing-change', label: 'Change the dressing', everyHours: 72, specialty: 'Wound care', outcome: 'wound-healing' },
  { id: 'mobilise', label: 'Help to walk or sit out of bed', everyHours: 8, specialty: 'General nursing', outcome: 'mobility-kept' },
  { id: 'fall-check', label: 'Fall precautions: bed low, call bell in reach', everyHours: 8, specialty: 'General nursing', outcome: 'no-falls' },
  { id: 'bed-alarm', label: 'Bed or chair exit alarm on and working', everyHours: 8, specialty: 'General nursing', outcome: 'no-falls' },
  { id: 'pain-check', label: 'Assess pain (NRS) and effect of relief', everyHours: 4, specialty: 'General nursing', outcome: 'pain-controlled' },
  { id: 'comfort', label: 'Comfort measures: position, cold or warmth', everyHours: 8, specialty: 'General nursing', outcome: 'pain-controlled' },
  { id: 'food-chart', label: 'Record food and fluid intake', everyHours: 8, specialty: 'Nutrition', outcome: 'intake-adequate' },
  { id: 'meal-help', label: 'Help with meals and drinks', everyHours: 8, specialty: 'Nutrition', outcome: 'intake-adequate' },
  { id: 'upright-meals', label: 'Sit upright for meals; thickened fluids as advised', everyHours: 8, specialty: 'Nutrition', outcome: 'safe-swallow' },
  { id: 'toileting', label: 'Offer toilet at set times', everyHours: 4, specialty: 'Continence', outcome: 'continence-managed' },
  { id: 'perineal-care', label: 'Perineal skin care', everyHours: 12, specialty: 'Continence', outcome: 'skin-intact' },
  { id: 'catheter-care', label: 'Catheter care and drainage bag check', everyHours: 12, specialty: 'Continence', outcome: 'no-infection' },
  { id: 'breathing-position', label: 'Upright positioning and breathing exercises', everyHours: 4, specialty: 'Respiratory care', outcome: 'breathing-eased' },
  { id: 'reorient', label: 'Reorientation: clock, glasses, familiar items', everyHours: 8, specialty: 'Mental health nursing', outcome: 'oriented' },
  // SIM16: delirium care.
  { id: 'hearing-aid', label: 'Hearing aid and glasses in place and working', everyHours: 8, specialty: 'Mental health nursing', outcome: 'oriented' },
  { id: 'no-restraints', label: 'Avoid physical restraints: low bed, close observation instead', everyHours: 8, specialty: 'Mental health nursing', outcome: 'no-falls' },
  { id: 'mouth-care', label: 'Mouth care (nil by mouth or swallowing problem)', everyHours: 4, specialty: 'General nursing', outcome: 'self-care-met' },
  { id: 'hygiene', label: 'Bed bath or assisted washing, and mouth care', everyHours: 24, specialty: 'General nursing', outcome: 'self-care-met' },
  { id: 'sleep-routine', label: 'Quiet night routine, lights dimmed', everyHours: 24, specialty: 'General nursing', outcome: 'sleep-improved' },
  { id: 'reassure', label: 'Explain care and listen to worries', everyHours: 8, specialty: 'Mental health nursing', outcome: 'anxiety-reduced' },
  { id: 'safe-environment', label: 'Safe environment: ligature points, cords and sharp objects removed, belongings checked', everyHours: 12, specialty: 'Mental health nursing', outcome: 'kept-safe' },
  { id: 'safety-reassessment', label: 'Reassess suicide and self-harm risk', specialty: 'Mental health nursing', outcome: 'kept-safe' },
  { id: 'isolation-care', label: 'Isolation precautions: single room, gloves and gown, own equipment, hand hygiene', everyHours: 8, specialty: 'General nursing', outcome: 'no-spread' },
  { id: 'droplet-care', label: 'Droplet precautions: surgical mask within 1–2 m, single room or cohort, hand hygiene', everyHours: 8, specialty: 'General nursing', outcome: 'no-spread' },
  { id: 'protective-isolation', label: 'Protective (neutropenic) precautions: single room, strict hand hygiene, no visitors with infections, temperature check', everyHours: 4, specialty: 'General nursing', outcome: 'no-infection' },
  { id: 'neuro-obs', label: 'Neurological observations: GCS, pupils, limb strength', everyHours: 1, specialty: 'General nursing', outcome: 'neuro-stable' },
  { id: 'cbg', label: 'Capillary blood glucose', everyHours: 4, specialty: 'General nursing', outcome: 'glucose-in-range' },
  { id: 'avoid-medicines', label: 'Medicines to avoid (named in the goal, e.g. sedatives): check before each dose', everyHours: 24, specialty: 'General nursing', outcome: 'no-avoided-medicine' },
  { id: 'physio-exercise', label: 'Exercise and transfer training (physiotherapist)', everyHours: 24, specialty: 'General nursing', outcome: 'mobility-kept' },
  // SIM14 4N10/4N11: phototherapy orders as planned nursing care; the interval is the check interval (temperature every 2 hours).
  { id: 'phototherapy-single', label: 'Phototherapy, single lights, continuous: eye protection on, lights and skin checked', everyHours: 3, specialty: 'General nursing', outcome: 'bilirubin-falling' },
  { id: 'phototherapy-double', label: 'Phototherapy, double lights, continuous: eye protection on, lights and skin checked', everyHours: 3, specialty: 'General nursing', outcome: 'bilirubin-falling' },
  { id: 'phototherapy-intermittent', label: 'Phototherapy, intermittent: lights off only for feeds and care, eye protection on under the lights', everyHours: 3, specialty: 'General nursing', outcome: 'bilirubin-falling' },
  { id: 'temperature-check', label: 'Check and record temperature', everyHours: 2, specialty: 'General nursing', outcome: 'temperature-normal' },
  // SIM17: the neurovascular check of a limb in plaster.
  { id: 'cast-check', label: 'Limb in plaster: circulation, sensation, movement and swelling', everyHours: 1, specialty: 'General nursing', outcome: 'limb-perfused' },
];
export const nursingOutcomes = [
  { id: 'skin-intact', label: 'Skin stays intact' }, { id: 'wound-healing', label: 'Wound shows signs of healing' }, { id: 'mobility-kept', label: 'Moves as before admission' },
  { id: 'no-falls', label: 'No falls during the stay' }, { id: 'pain-controlled', label: 'Pain at a tolerable level (NRS 3 or less)' }, { id: 'intake-adequate', label: 'Eats and drinks enough' },
  { id: 'safe-swallow', label: 'Swallows without choking' }, { id: 'continence-managed', label: 'Stays dry and comfortable' }, { id: 'no-infection', label: 'No signs of infection' }, { id: 'no-spread', label: 'No spread of infection to other patients' },
  { id: 'breathing-eased', label: 'Breathes comfortably' }, { id: 'oriented', label: 'Oriented to time and place' }, { id: 'self-care-met', label: 'Personal care needs met' },
  { id: 'sleep-improved', label: 'Sleeps through most of the night' }, { id: 'anxiety-reduced', label: 'Feels calmer and informed' }, { id: 'kept-safe', label: 'Stays safe from self-harm' },
  { id: 'neuro-stable', label: 'No neurological deterioration' }, { id: 'glucose-in-range', label: 'Blood glucose in the target range' }, { id: 'no-avoided-medicine', label: 'No medicine to avoid is given' },
  { id: 'bilirubin-falling', label: 'Bilirubin falls below the treatment line' }, { id: 'temperature-normal', label: 'Temperature stays in the normal range' },
  { id: 'limb-perfused', label: 'Limb in plaster stays warm and pink, with normal sensation and movement' },
];
// Demo nursing diagnoses: the assessment answers that suggest each one and the interventions it suggests.
export const nursingDiagnoses = [
  { id: 'ND-MOB', label: 'Reduced mobility', when: { mobility: ['assisted', 'bed'] }, interventions: ['mobilise', 'reposition'] },
  { id: 'ND-PRS', label: 'Risk of pressure injury', when: { mobility: ['bed'], skin: ['risk', 'red'], continence: ['urine', 'bowel'] }, interventions: ['reposition', 'skin-check'] },
  { id: 'ND-SKN', label: 'Damaged skin or wound', when: { skin: ['wound'] }, interventions: ['wound-care', 'skin-check'] },
  { id: 'ND-PIN', label: 'Pressure injury', when: {}, interventions: ['reposition', 'air-mattress', 'heel-offload', 'dressing-change', 'skin-check', 'food-chart'] },
  { id: 'ND-FAL', label: 'Risk of falling', when: { falls: ['yes'], mobility: ['aid', 'assisted'], orientation: ['disoriented'] }, interventions: ['fall-check', 'bed-alarm', 'mobilise'] },
  { id: 'ND-PAI', label: 'Pain needing relief', when: { pain: ['moderate', 'severe'] }, interventions: ['pain-check', 'comfort'] },
  { id: 'ND-NUT', label: 'Eating and drinking too little', when: { nutrition: ['reduced', 'nil'] }, interventions: ['food-chart', 'meal-help'] },
  { id: 'ND-SWA', label: 'Risk of choking when swallowing', when: { nutrition: ['swallow'] }, interventions: ['upright-meals', 'food-chart', 'mouth-care'] },
  { id: 'ND-CON', label: 'Bladder or bowel control problem', when: { continence: ['urine', 'bowel'] }, interventions: ['toileting', 'perineal-care'] },
  { id: 'ND-INF', label: 'Risk of infection from an invasive device', when: { continence: ['catheter'] }, interventions: ['catheter-care'] },
  { id: 'ND-BRE', label: 'Breathing difficulty', when: { breathing: ['breathless', 'oxygen'] }, interventions: ['breathing-position'] },
  { id: 'ND-ORI', label: 'Acute confusion or delirium', when: { orientation: ['time', 'confused', 'disoriented'] }, interventions: ['reorient', 'hearing-aid', 'no-restraints', 'sleep-routine', 'fall-check'] },
  { id: 'ND-SLF', label: 'Needs help with personal care', when: { selfCare: ['some', 'full'] }, interventions: ['hygiene'] },
  { id: 'ND-SLP', label: 'Disturbed sleep', when: { sleep: ['poor'] }, interventions: ['sleep-routine'] },
  { id: 'ND-ANX', label: 'Anxiety', when: { mood: ['anxious'] }, interventions: ['reassure'] },
  { id: 'ND-SUI', label: 'Risk of suicide or self-harm', search: 'suicide self harm enesetapp enesetapurisk suitsiidirisk enesevigastusrisk enesevigastamise enesevigastuse', when: {}, interventions: ['safe-environment', 'reassure'] },
  { id: 'ND-ISO', label: 'Risk of spreading infection: carrier or in isolation', when: {}, interventions: ['isolation-care', 'droplet-care'] },
  { id: 'ND-NEU', label: 'Risk of infection: low neutrophil count', when: {}, interventions: ['protective-isolation'] },
  { id: 'ND-NEURO', label: 'Risk of neurological deterioration (after a fall or head injury)', when: {}, interventions: ['neuro-obs', 'fall-check', 'bed-alarm'] },
  { id: 'ND-GLU', label: 'Risk of unstable blood glucose', when: {}, interventions: ['cbg'] },
  { id: 'ND-AVOID', label: 'Medicines to avoid (e.g. sedatives in delirium or after a fall)', when: {}, interventions: ['avoid-medicines'] },
  { id: 'ND-JAUNDICE', label: 'Neonatal jaundice needing phototherapy', when: {}, interventions: ['phototherapy-single', 'temperature-check'] },
  { id: 'ND-CAST', label: 'Risk of impaired circulation in a limb in plaster', when: {}, interventions: ['cast-check', 'pain-check'] },
];
export const evaluationRatings = ['Achieved', 'Partly achieved', 'Not achieved'];
// SIM16: the care a care assistant (hooldaja) records; washing includes mouth care. Nurses plan it; the API enforces the list.
export const careAssistantInterventions = ['hygiene', 'mouth-care', 'reposition', 'food-chart', 'bed-alarm', 'toileting'];
// The position a patient is turned to, and how much of a meal was eaten, kept on the intervention entry.
export const repositionSides = ['Left side', 'Right side', 'On the back', 'In a chair'];
export const eatenShares = [0, 25, 50, 75, 100];
export const nursingSpecialties = [...new Set(nursingInterventions.map(item => item.specialty))];
// Half-hourly: neurological observations in the first hours after a head injury (SIM17).
export const intervalChoices = [0.5, 1, 2, 3, 4, 6, 8, 12, 24, 48, 72];

// Free text (`text:<label>`, 1–120 plain characters) stands in when the catalogue has no match.
const freeText = (id, list) => { if (typeof id !== 'string' || !id.startsWith('text:')) return list.find(item => item.id === id); const label = id.slice(5).trim(); return label && label.length <= 120 && !/[\u0000-\u001f\u007f]/.test(label) ? { id: `text:${label}`, label } : undefined; };
// A draft care plan problem is approved by a nurse other than its author.
export const diagnosisById = id => freeText(id, nursingDiagnoses);
export const interventionById = id => freeText(id, nursingInterventions);
export const outcomeById = id => nursingOutcomes.find(item => item.id === id);
// Diagnoses suggested by the assessment answers, catalogue order.
export const suggestDiagnoses = (answers = {}) => nursingDiagnoses.filter(item => Object.entries(item.when).some(([key, values]) => values.includes(answers[key]))).map(item => item.id);
// SIM16: the latest risk scores suggest problems too: Braden 18 or less, Morse 45 or more, 4AT 4 or more, NRS-2002 3 or more, GUSS below 20.
const scoreRules = [['braden', total => total <= 18, 'ND-PRS'], ['morse', total => total >= 45, 'ND-FAL'], ['fourat', total => total >= 4, 'ND-ORI'], ['nrs2002', total => total >= 3, 'ND-NUT'], ['guss', total => total < 20, 'ND-SWA']];
export const suggestFromScores = (scores = []) => scoreRules.filter(([id, risky]) => {
  const last = scores.filter(item => item.scoreId === id && item.status !== 'Entered in error').toSorted(byTime('at')).at(-1);
  return last && risky(last.correction?.total ?? last.total);
}).map(([, , diagnosisId]) => diagnosisId);
// Interventions suggested for diagnoses, and the outcomes suggested for interventions.
export const suggestInterventions = diagnosisIds => [...new Set(diagnosisIds.flatMap(id => diagnosisById(id)?.interventions || []))];
export const suggestOutcomes = interventionIds => [...new Set(interventionIds.map(id => interventionById(id)?.outcome).filter(Boolean))];

// ---- Inserted devices ----
// checkHours: how often the site is checked; changeHours: maximum dwell time before a change (null: no fixed limit);
// reviewDays: how often someone must confirm the device is still needed.
export const deviceTypes = [
  { id: 'pvc', label: 'Peripheral venous cannula', checkHours: 8, changeHours: 96, reviewDays: 1, checklist: ['Hand hygiene done', 'Skin disinfected with chlorhexidine-alcohol and left to dry', 'Flushed with saline', 'Sterile transparent dressing applied', 'Insertion date on the dressing'] },
  { id: 'cvc', label: 'Central venous catheter', checkHours: 24, changeHours: null, reviewDays: 1, checklist: ['Full barrier precautions', 'Chlorhexidine skin preparation', 'Ultrasound guidance used', 'Tip position confirmed'] },
  { id: 'arterial', label: 'Arterial line', checkHours: 8, changeHours: null, reviewDays: 1, checklist: ['Allen test or ultrasound check', 'Aseptic technique', 'Transducer zeroed', 'Line labelled as arterial'] },
  { id: 'urinary', label: 'Urinary catheter', checkHours: 24, changeHours: 30 * 24, reviewDays: 1, checklist: ['Indication documented', 'Aseptic insertion', 'Closed drainage system', 'Balloon filled with sterile water'] },
  { id: 'ngt', label: 'Nasogastric tube', checkHours: 8, changeHours: 30 * 24, reviewDays: 3, checklist: ['Position confirmed (aspirate pH or X-ray)', 'Length at the nose marked', 'Tube secured'] },
  { id: 'drain', label: 'Wound drain', checkHours: 8, changeHours: null, reviewDays: 1, checklist: ['Drain secured', 'Drainage bag labelled', 'Output recorded'] },
  { id: 'chest', label: 'Chest drain', checkHours: 4, changeHours: null, reviewDays: 1, checklist: ['Underwater seal or valve checked', 'Drain secured', 'Clamps at the bedside'] },
  // SIM17 3o-3: an abdominal drain is charted like a wound drain; pin sites of an external fixator are checked daily.
  { id: 'abdominal-drain', label: 'Abdominal drain', checkHours: 8, changeHours: null, reviewDays: 1, checklist: ['Drain secured', 'Drainage bag labelled', 'Output recorded'] },
  { id: 'fixator', label: 'External fixator (pin sites)', checkHours: 24, changeHours: null, reviewDays: 7, checklist: ['Pin sites cleaned', 'Dressing applied', 'Frame secure'] },
  // SIM17: a regional anaesthesia catheter (epidural or nerve block, e.g. a serratus anterior catheter) with its local anaesthetic infusion.
  { id: 'regional', label: 'Epidural or nerve block catheter', checkHours: 4, changeHours: 120, reviewDays: 1, checklist: ['Catheter secured', 'Insertion mark checked', 'Block level or sensory check documented'] },
  { id: 'dialysis-nt', label: 'Non-tunnelled dialysis catheter', checkHours: 24, changeHours: null, reviewDays: 1, checklist: ['Full barrier precautions', 'Chlorhexidine skin preparation', 'Ultrasound guidance used', 'Tip position confirmed'] },
  { id: 'dialysis-t', label: 'Tunnelled dialysis catheter', checkHours: 24, changeHours: null, reviewDays: 7, longTerm: true, checklist: ['Full barrier precautions', 'Chlorhexidine skin preparation', 'Ultrasound guidance used', 'Tip position confirmed'] },
  // Exit sites and surgical wounds are checked like lines: the check records how the site looks.
  { id: 'pd', label: 'Peritoneal dialysis catheter', checkHours: 24, changeHours: null, reviewDays: 7, longTerm: true, checklist: ['Exit site dressing applied', 'Catheter secured', 'Transfer set and cap checked'] },
  // longTerm: stays in place between visits, so it is also registered (and removed) at an outpatient visit.
  { id: 'port', label: 'Implanted venous port', checkHours: 24, changeHours: null, reviewDays: 30, longTerm: true, checklist: ['Aseptic technique', 'Non-coring needle used', 'Blood return checked', 'Flushed with saline'] },
  // SIM12 0N40: a portable chemotherapy pump the patient goes home with; its disconnection is planned like a device removal.
  { id: 'pump', label: 'Portable infusion pump (home)', checkHours: 24, changeHours: null, reviewDays: 7, longTerm: true, checklist: ['Connected with a non-coring needle', 'Pump programme checked', 'Line secured', 'Patient taught pump care'] },
  { id: 'wound', label: 'Surgical wound', checkHours: 24, changeHours: null, reviewDays: 7, checklist: ['Wound closed and dressed', 'Dressing dated'] },
  // SIM17: removing the tube is the extubation; it stops the active invasive ventilation record (server/ehr-nursing.mjs).
  { id: 'ett', label: 'Endotracheal tube', checkHours: 8, changeHours: null, reviewDays: 1, checklist: ['Tube depth at the lips recorded', 'Cuff pressure 20–30 cmH2O', 'Endotracheal tube secured'] },
];
export const deviceType = id => deviceTypes.find(item => item.id === id);
// X13: active dialysis accesses of the nephrology KRT record are shown with the devices (one record, not copied). A catheter
// also registered as a nursing device of the same type stands for it, so it is not listed twice.
const accessDeviceTypes = { 'Tunnelled dialysis catheter': 'dialysis-t', 'Non-tunnelled dialysis catheter': 'dialysis-nt', 'Peritoneal dialysis catheter': 'pd' };
export const krtAccesses = (record, devices = []) => (record.specialties || []).filter(item => item.kind === 'dialysisAccess' && item.status === 'Active'
  && !devices.some(device => device.kind === 'device' && device.patientId === record.patient.id && live(device) && !device.removedAt && device.typeId === accessDeviceTypes[item.values.type]));
const accessLine = access => ({ text: '{device} ({site}), since {date} · dialysis access record', params: { device: access.values.type, site: access.values.site || '–', date: access.values.created } });
export const removalReasons = ['No longer needed', 'Scheduled change', 'Blocked or dislodged', 'Signs of infection', 'Patient discharged'];
export const siteAppearances = ['Clean and dry', 'Redness', 'Swelling or tenderness', 'Discharge or pus', 'Bleeding'];
export const tipStates = ['Tip intact', 'Tip damaged or incomplete', 'Tip not checked'];
// A device registered after insertion elsewhere: steps nobody documented are kept as "not documented".
export const canRegisterDevice = user => canNurse(user) || user?.role === 'radiologist';

// Days in place and open reminders (check due, maximum dwell reached, still-needed review) of one device.
export function deviceStatus(device, now = getDemoNow()) {
  const type = deviceType(device.typeId), end = Date.parse(device.removedAt || now), inserted = Date.parse(device.insertedAt);
  const checks = (device.checks || []).toSorted(byTime('time'));
  const lastCheck = Date.parse(checks.at(-1)?.time || device.insertedAt);
  const lastReview = Date.parse(checks.filter(item => item.stillNeeded).at(-1)?.time || device.insertedAt);
  const reminders = [], changeHours = device.changeHours === undefined ? type.changeHours : device.changeHours;
  if (!device.removedAt) {
    const checkAt = lastCheck + (device.checkHours || type.checkHours) * hour, changeAt = changeHours ? inserted + changeHours * hour : null, reviewAt = lastReview + type.reviewDays * day;
    reminders.push({ kind: 'check', label: 'Site check', at: new Date(checkAt).toISOString(), due: checkAt <= Date.parse(now) });
    if (changeAt) reminders.push({ kind: 'change', label: 'Change or remove: maximum dwell time', at: new Date(changeAt).toISOString(), due: changeAt <= Date.parse(now) });
    reminders.push({ kind: 'review', label: 'Is this device still needed?', at: new Date(reviewAt).toISOString(), due: reviewAt <= Date.parse(now) });
  }
  return { type, changeHours, days: Math.max(0, (end - inserted) / day), reminders, due: reminders.filter(item => item.due) };
}

// ---- Fluid balance ----
// SIM14 2M2/4K2: blood loss is its own output; breast milk (fed or expressed milk given to an infant) its own intake.
export const fluidRoutes = { in: ['Oral', 'Meal', 'Breast milk', 'Enteral', 'Intravenous fluid', 'Blood product', 'Peritoneal dialysis fill'], out: ['Urine', 'Catheter urine', 'Blood loss', 'Stool', 'Drain', 'Vomit', 'Gastric aspirate', 'Peritoneal dialysis drain', 'Ultrafiltration (CRRT or haemodialysis)', 'Other loss', 'Bladder scan (residual)', 'Not passed urine'] };
// Findings recorded with the output that are not losses: a bladder scan volume stays in the bladder; "not passed urine" has no volume.
// SIM16 1f/3a: a meal is charted with intake as the share eaten (and texture), without a volume in the balance.
export const notOutput = ['Bladder scan (residual)', 'Not passed urine', 'Meal'];
// Use the administration as the source for milk water. A matching manual entry (same patient, minute,
// route and whole feed volume) describes the same feed. Pair one-to-one without changing either record.
function addFeeds(record, rows, inRange) {
  const feeds = new Map();
  for (const order of record.medications || []) {
    if (!live(order) || !['breast-milk', 'infant-formula'].includes(order.drugId)) continue;
    const product = formulary.find(drug => drug.id === order.drugId)?.products.find(item => item.route === order.route);
    if (product?.fluidPercent) feeds.set(order.id, { order, percent: product.fluidPercent });
  }
  if (!feeds.size) return;
  const minute = time => Math.floor(Date.parse(time) / 60000);
  const given = [];
  for (const dose of record.doseRecords || []) {
    if (dose.action !== 'given' || !live(dose) || !feeds.has(dose.medicationId) || !inRange(dose.time)) continue;
    const { order, percent } = feeds.get(dose.medicationId);
    const volume = Number.parseFloat(dose.prescribedDose || order.dose);
    if (!(volume > 0)) continue;
    const route = order.drugId === 'breast-milk' ? 'Breast milk' : 'Enteral';
    const match = rows.findIndex(item => item.direction === 'in' && item.volume === volume && minute(item.time) === minute(dose.time)
      && (item.route === route || item.route === (order.route === 'Oral' ? 'Oral' : 'Enteral')));
    if (match >= 0) rows.splice(match, 1);
    given.push({ direction: 'in', route, volume: volume * percent / 100 });
  }
  rows.push(...given);
}
// Intake, output and net in mL between two instants: recorded entries, milk water and continuous infusions.
// shortcut: intravenous bolus doses are not counted; add their volumes when the prescription carries one.
export function fluidBalance(record, entries, from, to, includeEnd = false) {
  const start = Date.parse(from), end = Date.parse(to);
  const inRange = time => Date.parse(time) >= start && (Date.parse(time) < end || (includeEnd && Date.parse(time) === end));
  const rows = entries.filter(item => item.kind === 'fluid' && item.patientId === record.patient.id && live(item) && !notOutput.includes(item.route) && inRange(item.time));
  addFeeds(record, rows, inRange);
  // SIM16: oral and enteral intake charted on a nutrition plan counts here, so it is entered once.
  for (const plan of (record.specialties || []).filter(item => item.kind === 'nutritionPlan' && live(item))) {
    for (const entry of (plan.entries || []).filter(item => inRange(item.time))) rows.push(...[['Oral', entry.oralMl], ['Enteral', entry.enteralMl]].filter(([, volume]) => volume > 0).map(([route, volume]) => ({ direction: 'in', route, volume })));
  }
  const byRoute = {};
  for (const item of rows) byRoute[item.route] = (byRoute[item.route] || 0) + item.volume;
  const infusion = (record.medications || []).filter(item => item.infusion).reduce((sum, medication) => sum + infusionState(record, medication, from, to).volume, 0);
  if (infusion) byRoute['Infusions'] = infusion;
  // Actual dialysis removal belongs to its completion time, once, including after a session correction.
  const dialysis = (record.specialties || []).filter(item => item.kind === 'dialysisSession' && live(item)).reduce((sum, item) => {
    const endTime = Date.parse(item.values.start) + item.values.minutes * 60000;
    return sum + (endTime >= start && (endTime < end || (includeEnd && endTime === end)) ? item.values.ufMl || 0 : 0);
  }, 0);
  if (dialysis) byRoute['Dialysis ultrafiltration'] = dialysis;
  const intake = rows.filter(item => item.direction === 'in').reduce((sum, item) => sum + item.volume, 0) + infusion;
  const output = rows.filter(item => item.direction === 'out').reduce((sum, item) => sum + item.volume, 0) + dialysis;
  return { intake, output, net: intake - output, byRoute };
}
// The balance day (24 h from the configured start time) containing `now` and its shifts.
// `pattern` is the start time, with `/12` for two 12-hour shifts instead of three 8-hour shifts.
export function balanceDay(pattern = '07:00', now = getDemoNow(), offsetDays = 0) {
  const [dayStart, length] = pattern.split('/');
  let date = tallinnDate(now);
  if (Date.parse(tallinnTimeToISO(`${date}T${dayStart}`)) > Date.parse(now)) date = addDays(date, -1);
  date = addDays(date, offsetDays);
  // The clock change belongs to the shift spanning it. Keep the next balance day contiguous.
  const [hours, minutes] = dayStart.split(':');
  const labels = length === '12' ? ['Day shift', 'Night shift'] : ['Day shift', 'Evening shift', 'Night shift'];
  const boundaries = [...labels.keys(), labels.length].map(index => {
    const hour = Number(hours) + index * 24 / labels.length;
    return tallinnTimeToISO(`${addDays(date, Math.floor(hour / 24))}T${String(hour % 24).padStart(2, '0')}:${minutes}`);
  });
  const shifts = labels.map((label, index) => ({ label, from: boundaries[index], to: boundaries[index + 1] }));
  return { date, from: boundaries[0], to: boundaries.at(-1), shifts };
}
export const currentShift = (dayStart, now = getDemoNow()) => balanceDay(dayStart, now).shifts.find(item => Date.parse(item.from) <= Date.parse(now) && Date.parse(now) < Date.parse(item.to));
// Hourly intake, output and the running (cumulative) net balance from `from`, up to `until`.
export function hourlyBalance(record, entries, from, until) {
  const rows = []; let running = 0;
  for (let at = Date.parse(from); at < Date.parse(until); at += hour) {
    const balance = fluidBalance(record, entries, new Date(at).toISOString(), new Date(Math.min(at + hour, Date.parse(until))).toISOString());
    running += balance.net;
    rows.push({ time: new Date(at).toISOString(), ...balance, running });
  }
  return rows;
}

// ---- Care plan: planned slots and statistics ----
// Planned times of every intervention of a problem between two instants; a slot is done when the intervention
// was performed within half an interval of it.
// `vitals`: a GCS recorded with the observations also counts as the planned neurological observations.
export function interventionSlots(problem, entries, from, to, vitals = [], { includeOverdue = false } = {}) {
  const stop = Math.min(Date.parse(to), Date.parse(problem.resolvedAt || to));
  return problem.interventions.flatMap(planned => {
    if (planned.dueAt) {
      const at = Date.parse(planned.dueAt);
      const done = entries.some(item => item.kind === 'intervention' && live(item) && item.problemId === problem.id && item.interventionId === planned.id && item.dueAt === planned.dueAt);
      return at < stop && (at >= Date.parse(from) || (includeOverdue && !done && problem.status === 'Active'))
        ? [{ problemId: problem.id, interventionId: planned.id, at: planned.dueAt, done }] : [];
    }
    // An intervention added or re-timed on a running plan is due from that change (planned.from), not from the problem start.
    const start = Date.parse(planned.from || problem.startedAt), every = planned.everyHours * hour, done = entries.filter(item => item.kind === 'intervention' && live(item) && item.problemId === problem.id && item.interventionId === planned.id).map(item => Date.parse(item.time))
      .concat(planned.id === 'neuro-obs' ? vitals.filter(item => live(item) && item.values?.gcsEye !== undefined).map(item => Date.parse(item.time)) : []);
    const slots = [];
    for (let at = start + Math.max(0, Math.ceil((Date.parse(from) - start) / every)) * every; at < stop; at += every) {
      slots.push({ problemId: problem.id, interventionId: planned.id, at: new Date(at).toISOString(), done: done.some(time => time >= at - every / 2 && time < at + every / 2) });
    }
    return slots;
  });
}
export function interventionSlotSummary(slots, now) {
  const pending = slots.filter(slot => !slot.done).toSorted(byTime('at'));
  const overdue = pending.filter(slot => Date.parse(slot.at) < Date.parse(now));
  return { overdue, next: pending[overdue.length] };
}
export function nextInterventionSlot(problem, interventionId, entries, now, vitals = []) {
  const planned = problem.interventions.find(item => item.id === interventionId);
  if (!planned?.everyHours || problem.status !== 'Active') return null;
  const end = new Date(Date.parse(now) + 2 * planned.everyHours * hour).toISOString();
  return interventionSlots({ ...problem, interventions: [planned] }, entries, now, end, vitals).find(slot => !slot.done);
}
// Planned versus performed interventions due before `to` for the given patients.
export function interventionStatistics(entries, patientIds, from, to) {
  const slots = entries.filter(item => item.kind === 'problem' && patientIds.includes(item.patientId)).flatMap(problem => interventionSlots(problem, entries, from, to));
  const performed = slots.filter(item => item.done).length;
  return { planned: slots.length, performed, rate: slots.length ? Math.round(performed / slots.length * 100) : null };
}

// Device-days per type and patient-days per ward between two instants, with device use per 1,000 patient-days.
// shortcut: patient-days count each inpatient stay in the patient's current ward; use ward history once transfers carry it.
export function deviceUse(records, entries, from, to) {
  const start = Date.parse(from), end = Date.parse(to), overlap = (a, b) => Math.max(0, Math.min(b, end) - Math.max(a, start)) / day;
  const wards = new Map();
  const wardOf = name => { if (!wards.has(name)) wards.set(name, { ward: name, patientDays: 0, devices: {} }); return wards.get(name); };
  for (const record of records) {
    for (const encounter of record.encounters || []) {
      if (encounter.type !== 'Inpatient' || record.patient.location.setting !== 'Inpatient') continue;
      wardOf(record.patient.location.ward).patientDays += overlap(Date.parse(encounter.start || record.patient.admission), encounter.end ? Date.parse(encounter.end) : end);
    }
  }
  for (const device of entries.filter(item => item.kind === 'device' && live(item))) {
    const row = wardOf(device.ward || '–');
    row.devices[device.typeId] = (row.devices[device.typeId] || 0) + overlap(Date.parse(device.insertedAt), device.removedAt ? Date.parse(device.removedAt) : end);
  }
  const total = { ward: 'All wards', patientDays: [...wards.values()].reduce((sum, row) => sum + row.patientDays, 0), devices: {} };
  for (const row of wards.values()) for (const [id, days] of Object.entries(row.devices)) total.devices[id] = (total.devices[id] || 0) + days;
  return [...wards.values(), total].map(row => ({ ...row, patientDays: Math.round(row.patientDays * 10) / 10, devices: Object.fromEntries(Object.entries(row.devices).map(([id, days]) => [id, { days: Math.round(days * 10) / 10, per1000: row.patientDays ? Math.round(days / row.patientDays * 1000) : null }])) }));
}

// ---- Validation, shared by the dialogs and the API ----
export function checkAssessment(input, now = getDemoNow()) {
  if (!input || typeof input.answers !== 'object' || Array.isArray(input.answers) || !input.answers) fail(400, 'Answer the assessment questions.');
  const answers = {};
  for (const [key, value] of Object.entries(input.answers)) {
    const item = assessmentItems.find(entry => entry.id === key);
    if (!item || !item.options.some(([id]) => id === value)) fail(400, 'Choose answers from the listed options.');
    answers[key] = value;
  }
  // A partial assessment is kept; unanswered questions read as not assessed.
  if (!Object.keys(answers).length) fail(400, 'Answer at least one assessment question.');
  // SIM13 1N5: the assessment time can be set back, like observations (within 24 hours).
  return { answers, note: plainText(input.note, 'Note', 1000), ...(input.time !== undefined ? { time: pastTime(input.time, now) } : {}) };
}
export function checkProblem(input, problems = []) {
  const diagnosis = diagnosisById(input?.diagnosisId) || fail(400, 'Choose a nursing diagnosis from the catalogue.');
  if (problems.some(item => item.diagnosisId === diagnosis.id && item.status === 'Active')) fail(409, 'This nursing diagnosis is already on the care plan.');
  if (!Array.isArray(input.interventions) || !input.interventions.length || input.interventions.length > 8) fail(400, 'Plan 1 to 8 interventions.');
  const interventions = input.interventions.map(item => {
    if (!interventionById(item?.id)) fail(400, 'Choose interventions from the catalogue and how often they are done.');
    if (item.dueAt !== undefined || item.id === 'safety-reassessment') {
      const at = typeof item.dueAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(item.dueAt) ? Date.parse(item.dueAt) : NaN;
      if (item.id === 'neuro-obs' || !Number.isFinite(at) || item.everyHours !== undefined) fail(400, 'Enter the due date and time for a one-time intervention.');
      return { id: item.id, dueAt: new Date(at).toISOString() };
    }
    if (!intervalChoices.includes(item.everyHours)) fail(400, 'Choose interventions from the catalogue and how often they are done.');
    return { id: item.id, everyHours: item.everyHours };
  });
  if (new Set(interventions.map(item => item.id)).size !== interventions.length) fail(400, 'Plan each intervention once.');
  if (!Array.isArray(input.outcomes) || !input.outcomes.length || input.outcomes.some(id => !outcomeById(id)) || new Set(input.outcomes).size !== input.outcomes.length) fail(400, 'Choose at least one expected outcome.');
  return { diagnosisId: diagnosis.id, goal: plainText(input.goal, 'Goal', 300), interventions, outcomes: input.outcomes };
}
export function checkPerformed(input, problem, now = getDemoNow(), entries = []) {
  if (!problem || problem.status !== 'Active') fail(409, 'Choose an active care plan problem.');
  const planned = problem.interventions.find(item => item.id === input.interventionId);
  if (!planned) fail(400, 'Choose an intervention planned for this problem.');
  if (planned.dueAt && entries.some(item => item.kind === 'intervention' && live(item) && item.problemId === problem.id && item.interventionId === planned.id && item.dueAt === planned.dueAt)) fail(409, 'This one-time intervention is already recorded.');
  const time = pastTime(input.time, now);
  if (Date.parse(time) < Date.parse(problem.startedAt) - hour) fail(400, 'The time is before the problem was planned.');
  const given = value => value !== undefined && value !== null && value !== '';
  if (given(input.position) && (input.interventionId !== 'reposition' || !repositionSides.includes(input.position))) fail(400, 'Choose the position the patient was turned to.');
  if (given(input.eatenPercent) && (input.interventionId !== 'food-chart' || !eatenShares.includes(input.eatenPercent))) fail(400, 'Choose how much of the meal was eaten.');
  return { problemId: problem.id, interventionId: input.interventionId, time, note: plainText(input.note, 'Note'), ...(planned.dueAt ? { dueAt: planned.dueAt } : {}), ...(given(input.position) ? { position: input.position } : {}), ...(given(input.eatenPercent) ? { eatenPercent: input.eatenPercent } : {}) };
}
export function checkEvaluation(input) {
  if (!evaluationRatings.includes(input?.rating)) fail(400, 'Rate whether the expected outcome was achieved.');
  if (typeof input.resolve !== 'boolean') fail(400, 'The request contains an unsupported field.');
  return { rating: input.rating, note: plainText(input.note, 'Note', 500), resolve: input.resolve };
}
export function checkDevice(input, now = getDemoNow()) {
  const type = deviceType(input?.typeId) || fail(400, 'Choose a device type.');
  const site = plainText(input.site, 'Site', 80, false), size = plainText(input.size, 'Size', 40);
  if ([input.insertedElsewhere, input.insertedTimeUnknown].some(flag => flag !== undefined && typeof flag !== 'boolean')) fail(400, 'The request contains an unsupported field.');
  const elsewhere = input.insertedElsewhere === true, insertedAt = pastTime(input.insertedAt, now, (elsewhere ? 365 : 30) * 24);
  // SIM14 4P2: a device first found at its removal (e.g. a catheter from theatre that nobody registered) is registered already removed.
  let removal = {};
  if (input.removedAt !== undefined && input.removedAt !== null && input.removedAt !== '') {
    removal = { removedAt: pastTime(input.removedAt, now, (elsewhere ? 365 : 30) * 24), removalReason: input.removalReason, status: 'Removed' };
    if (Date.parse(removal.removedAt) < Date.parse(insertedAt)) fail(400, 'The time is before the device was inserted.');
    if (!removalReasons.includes(input.removalReason)) fail(400, 'Choose why the device was removed.');
  }
  // A step is done (true) or not applicable ('na', recorded), e.g. no cannula steps for an emergency catheter.
  // For a device inserted elsewhere an unticked step (false) is recorded as not documented.
  if (!Array.isArray(input.checklist) || input.checklist.length !== type.checklist.length || input.checklist.some(item => item !== true && item !== 'na' && !((elsewhere || removal.removedAt) && item === false))) fail(400, 'Tick every step of the safety checklist or mark it not applicable.');
  const notApplicable = type.checklist.filter((_, index) => input.checklist[index] === 'na'), notDocumented = type.checklist.filter((_, index) => input.checklist[index] === false);
  // The check interval is a nursing order for this device; the catalogue gives the default.
  if (!intervalChoices.includes(input.checkHours)) fail(400, 'Choose how often the site is checked.');
  // The maximum dwell time can be set per device (null: no fixed limit); left out, the type's value applies.
  const changeHours = input.changeHours === undefined ? type.changeHours : input.changeHours;
  if (changeHours !== null && !(Number.isInteger(changeHours) && changeHours >= 1 && changeHours <= 90 * 24)) fail(400, 'Enter a change interval of up to 90 days, or leave it empty for no fixed limit.');
  // SIM13 4N5: a nasogastric tube records its length at the nose and the aspirate pH that confirmed the position.
  const tube = {};
  for (const [key, min, max] of [['lengthCm', 10, 150], ['ph', 1, 14]]) {
    if (input[key] === undefined || input[key] === null) continue;
    if (type.id !== 'ngt' || typeof input[key] !== 'number' || !Number.isFinite(input[key]) || input[key] < min || input[key] > max) fail(400, 'Enter the tube length from 10 to 150 cm and the aspirate pH from 1 to 14.');
    tube[key] = input[key];
  }
  return { typeId: type.id, site, size, insertedAt, ...tube, checklist: type.checklist, ...(notApplicable.length ? { checklistNotApplicable: notApplicable } : {}), ...(elsewhere ? { insertedElsewhere: true } : {}), ...(input.insertedTimeUnknown ? { insertedTimeUnknown: true } : {}), ...(notDocumented.length ? { checklistNotDocumented: notDocumented } : {}), checkHours: input.checkHours, changeHours, ...removal };
}
// Correcting the type, site or size of a registered device; the earlier values are kept on the entry.
export function checkDeviceCorrection(input, device, now = getDemoNow()) {
  if (!device) fail(404, 'The nursing entry was not found.');
  const type = deviceType(input?.typeId) || fail(400, 'Choose a device type.');
  const after = { typeId: type.id, site: plainText(input.site, 'Site', 80, false), size: plainText(input.size, 'Size', 40) };
  // The insertion time can be corrected too (left out: unchanged); it cannot move after the first site check.
  const sameMinute = Math.floor(Date.parse(input.insertedAt) / 60000) === Math.floor(Date.parse(device.insertedAt) / 60000);
  after.insertedAt = input.insertedAt === undefined || sameMinute ? device.insertedAt : pastTime(input.insertedAt, now, (device.insertedElsewhere ? 365 : 30) * 24);
  if ((device.checks || []).some(check => Date.parse(check.time) < Date.parse(after.insertedAt))) fail(400, 'The insertion time is after a recorded site check.');
  if (after.typeId === device.typeId && after.site === device.site && after.size === (device.size || '') && after.insertedAt === device.insertedAt) fail(400, 'Change the type, site, size or insertion time to save a correction.');
  return { ...after, reason: plainText(input.reason, 'Reason', 200, false) };
}
// Devices in place at the same site (case and spacing ignored), offered for reconciliation when a new one is registered.
export const demoDevice = device => device.id?.startsWith('NUR-SEED-') && !device.corrections?.length;
export const sameSiteDevices = (devices, site) => devices.filter(item => item.kind === 'device' && live(item) && !item.removedAt && item.site.trim().toLocaleLowerCase() === String(site || '').trim().toLocaleLowerCase());
// SIM17: the drain chart of a chest or wound drain. Output is what drained since the last check; it also counts as drain output.
export const drainTypes = ['chest', 'drain', 'abdominal-drain'];
export const drainCharacters = ['Serous', 'Haemoserous', 'Frank blood', 'Purulent'];
export const drainBubbling = ['None', 'On coughing', 'Continuous leak'];
export const drainSuction = ['Underwater seal', 'Flutter valve', 'Suction'];
const drainKeys = ['outputMl', 'character', 'swinging', 'bubbling', 'suction'];
function drainCheck(input, device) {
  const given = drainKeys.filter(key => input[key] !== undefined && input[key] !== null && input[key] !== '');
  if (!given.length) return {};
  if (!drainTypes.includes(device.typeId)) fail(400, 'Drain values are recorded for chest and wound drains only.');
  if (input.outputMl !== undefined && input.outputMl !== null && input.outputMl !== '' && !(Number.isInteger(input.outputMl) && input.outputMl >= 0 && input.outputMl <= 5000)) fail(400, 'Enter a drain output from 0 to 5000 mL.');
  for (const [key, list] of [['character', drainCharacters], ['bubbling', drainBubbling], ['suction', drainSuction]]) if (given.includes(key) && !list.includes(input[key])) fail(400, 'Choose the drain values from the lists.');
  if (given.includes('swinging') && typeof input.swinging !== 'boolean') fail(400, 'Choose the drain values from the lists.');
  return Object.fromEntries(given.map(key => [key, input[key]]));
}
export function checkDeviceCheck(input, device, now = getDemoNow()) {
  if (!device || device.removedAt) fail(409, 'The device has been removed.');
  if (typeof input.stillNeeded !== 'boolean') fail(400, 'Confirm whether the device is still needed.');
  const time = pastTime(input.time, now);
  if (Date.parse(time) < Date.parse(device.insertedAt)) fail(400, 'The time is before the device was inserted.');
  if (input.appearance !== undefined && input.appearance !== '' && !siteAppearances.includes(input.appearance)) fail(400, 'Choose how the site looks from the list.');
  return { time, stillNeeded: input.stillNeeded, ...(input.appearance ? { appearance: input.appearance } : {}), ...drainCheck(input, device), note: plainText(input.note, 'Note') };
}
// The drain's output: fluid entries that name it (a check with output adds one), in the last 24 hours and since insertion.
export function drainOutput(device, entries, now = getDemoNow()) {
  const own = entries.filter(item => item.kind === 'fluid' && item.deviceId === device.id && item.status !== 'Entered in error');
  const since = Date.parse(now) - 24 * hour, sum = rows => rows.reduce((total, item) => total + item.volume, 0);
  return { day: sum(own.filter(item => Date.parse(item.time) > since && Date.parse(item.time) <= Date.parse(now))), total: sum(own) };
}
export function checkRemoval(input, device, now = getDemoNow()) {
  if (!device || device.removedAt) fail(409, 'The device has been removed.');
  if (!removalReasons.includes(input?.reason)) fail(400, 'Choose why the device was removed.');
  const time = pastTime(input.time, now);
  if (Date.parse(time) < Date.parse(device.insertedAt)) fail(400, 'The time is before the device was inserted.');
  if (input.tip !== undefined && input.tip !== '' && !tipStates.includes(input.tip)) fail(400, 'Choose the state of the tip from the list.');
  if (input.appearance !== undefined && input.appearance !== '' && !siteAppearances.includes(input.appearance)) fail(400, 'Choose how the site looks from the list.');
  if (input.culture !== undefined && typeof input.culture !== 'boolean') fail(400, 'The request contains an unsupported field.');
  return { removedAt: time, removalReason: input.reason, ...(input.tip ? { removalTip: input.tip } : {}), ...(input.appearance ? { removalSite: input.appearance } : {}), ...(input.culture ? { tipCulture: true } : {}), ...(input.note ? { removalNote: plainText(input.note, 'Note') } : {}) };
}
export function checkFluid(input, now = getDemoNow()) {
  if (!['in', 'out'].includes(input?.direction) || !fluidRoutes[input.direction].includes(input.route)) fail(400, 'Choose intake or output and its route.');
  // A stool is counted with its Bristol type; its volume is optional (0: not measured).
  const stool = input.route === 'Stool', meal = input.route === 'Meal';
  if (meal ? !eatenShares.includes(input.eatenPercent) : input.eatenPercent !== undefined) fail(400, 'Choose how much of the meal was eaten.');
  if (input.texture !== undefined && input.texture !== null && input.texture !== '' && !(meal && typeof input.texture === 'string' && Object.hasOwn(iddsiFood, input.texture))) fail(400, 'Choose a food texture from the list.');
  if (meal) return { direction: 'in', route: 'Meal', volume: 0, eatenPercent: input.eatenPercent, ...(input.texture ? { texture: input.texture } : {}), time: pastTime(input.time, now), note: plainText(input.note, 'Note') };
  if (input.route === 'Not passed urine' ? input.volume !== 0 : !Number.isInteger(input.volume) || input.volume < (stool ? 0 : 1) || input.volume > 5000) fail(400, input.route === 'Not passed urine' ? 'Record “not passed urine” without a volume.' : 'Enter a volume from 1 to 5000 mL.');
  if (input.bristol !== undefined && input.bristol !== null && !(stool && Number.isInteger(input.bristol) && input.bristol >= 1 && input.bristol <= 7)) fail(400, 'Choose a Bristol stool type from 1 to 7 for a stool.');
  // SIM17: drain output may name the drain it came from (checked against the patient's devices by the server).
  const deviceId = input.deviceId ?? '';
  if (deviceId !== '' && (input.route !== 'Drain' || typeof deviceId !== 'string' || deviceId.length > 40)) fail(400, 'Choose a drain of this patient.');
  return { direction: input.direction, route: input.route, volume: input.volume, ...(stool && input.bristol ? { bristol: input.bristol } : {}), ...(deviceId ? { deviceId } : {}), time: pastTime(input.time, now), note: plainText(input.note, 'Note') };
}
// Escalation of a deterioration (NEWS2 alert): who was called and when, the response, actions and the new observation frequency.
export const metTeam = 'Medical emergency team (MET)';
// Hourly assessments (e.g. CIWA-Ar) run for two days before renewal; longer intervals keep the 14-occurrence cap.
export const taskOccurrenceLimit = everyHours => everyHours <= 2 ? 48 : everyHours === 4 ? 24 : 14;
// The responsible doctor's day hours (weekdays 08–16, Tallinn); otherwise Notify doctor offers the on-call doctor first.
export function inDayHours(instant) {
  const minute = tallinnMinute(instant);
  const weekday = new Date(minute.slice(0, 10) + 'T12:00:00Z').getUTCDay();
  return weekday >= 1 && weekday <= 5 && minute.slice(11) >= '08:00' && minute.slice(11) < '16:00';
}
export const observationFrequencies = ['Continuous', ...Object.keys(observationIntervals)];
export function checkEscalation(input, now = getDemoNow()) {
  if (input?.frequency && !observationFrequencies.includes(input.frequency)) fail(400, 'Choose an observation frequency from the list.');
  return { vitalsId: plainText(input?.vitalsId, 'Observation set', 40), called: plainText(input?.called, 'Called', 120, false), calledAt: pastTime(input?.calledAt, now), response: plainText(input?.response, 'Response', 300), actions: plainText(input?.actions, 'Actions', 500), frequency: input?.frequency || '' };
}
// A doctor (or nurse) acknowledges a NEWS2 or sepsis alert with an optional comment and takes it on.
export function checkAcknowledgement(input, record) {
  if (!['news2', 'sepsis'].includes(input?.alert)) fail(400, 'Choose the alert to acknowledge.');
  if (!record.vitals.some(set => set.id === input.vitalsId)) fail(404, 'The observation set was not found.');
  return { vitalsId: input.vitalsId, alert: input.alert, ...(input.alert === 'news2' && !newsApplies(record.patient, record.vitals.find(set => set.id === input.vitalsId).time) && { scoreName: 'Bedside PEWS' }), comment: plainText(input.comment, 'Comment', 500) };
}
// Patient education with teach-back: what was taught, to whom, and how well it was explained back.
export const educationRecipients = ['Patient', 'Family member or carer', 'Patient and family'];
export const teachBackResults = ['Explained back correctly', 'Partly explained back', 'Could not explain back', 'Not assessed'];
export function checkEducation(input, now = getDemoNow()) {
  if (!educationRecipients.includes(input?.recipient)) fail(400, 'Choose who was taught.');
  if (!teachBackResults.includes(input.teachBack)) fail(400, 'Choose the teach-back result.');
  return { topic: plainText(input.topic, 'Topic', 200, false), recipient: input.recipient, teachBack: input.teachBack, time: pastTime(input.time, now), note: plainText(input.note, 'Note', 500) };
}
// SIM16 decision 4: a fall is entered once; its facts fill in the incident report, Notify doctor and the care-plan change.
// GCS and pupils are saved as an observation set (draftVitals) and linked by vitalsId.
export const fallFindings = ['Found on the floor', 'Witnessed fall'];
export const headStrikeAnswers = [['Yes', 'Head strike'], ['No', 'No head strike'], ['Unknown', 'Head strike unknown']];
export function checkFall(input, now = getDemoNow()) {
  if (!fallFindings.includes(input?.found)) fail(400, 'Choose how the fall was found.');
  if (!headStrikeAnswers.some(([code]) => code === input.headStrike)) fail(400, 'Choose whether the head was struck.');
  if (typeof input.anticoagulant !== 'boolean') fail(400, 'Choose whether the patient takes an anticoagulant.');
  return { time: pastTime(input.time, now), found: input.found, headStrike: input.headStrike, anticoagulant: input.anticoagulant, injuries: plainText(input.injuries, 'Injuries', 500) };
}
// The facts as record text parts (English; recordText translates them), with the GCS of the linked set.
export const fallSummary = (fall, values = {}) => [fall.found, headStrikeAnswers.find(([code]) => code === fall.headStrike)?.[1], fall.anticoagulant ? 'On an anticoagulant' : 'No anticoagulant',
  values.gcsEye !== undefined && `GCS ${gcsTotal(values)} (E${values.gcsEye}V${values.gcsVerbal}M${values.gcsMotor})`].filter(Boolean);
// Dismissing a NEWS2 or sepsis alert of one of the patient's observation sets needs a reason.
export function checkDismissal(input, record) {
  if (!['news2', 'sepsis'].includes(input?.alert)) fail(400, 'Choose the alert to dismiss.');
  if (!record.vitals.some(set => set.id === input.vitalsId)) fail(404, 'The observation set was not found.');
  return { vitalsId: input.vitalsId, alert: input.alert, ...(input.alert === 'news2' && !newsApplies(record.patient, record.vitals.find(set => set.id === input.vitalsId).time) && { scoreName: 'Bedside PEWS' }), reason: plainText(input.reason, 'Reason', 500, false) };
}
// Missed observations are marked not done with a reason, only as the user saw them: a round missed meanwhile needs its own decision.
export function checkObservationsNotDone(input, record, now = getDemoNow()) {
  const overdue = activeEncounter(record) && overdueObservations(record, now);
  if (!overdue || overdue.since !== input?.since || overdue.count !== input.count) fail(409, 'The missed observations have changed. Review the chart and try again.');
  return { since: overdue.since, reason: plainText(input.reason, 'Reason', 500, false), time: new Date(now).toISOString() };
}
// The medical response to an escalation: when the patient was reviewed, by whom, and the plan.
export function checkMedicalResponse(input, escalation, now = getDemoNow()) {
  if (!escalation || escalation.kind !== 'escalation' || !live(escalation)) fail(404, 'The escalation was not found.');
  const time = pastTime(input?.time, now);
  if (Date.parse(time) < Date.parse(escalation.calledAt)) fail(400, 'The review time is before the escalation.');
  return { time, reviewer: plainText(input.reviewer, 'Reviewer', 120, false), plan: plainText(input.plan, 'Plan', 500, false) };
}
// Diet instruction on the care plan; the latest one applies from its time.
export const dietOptions = ['Normal diet', 'Diet as tolerated', 'Diabetic diet', 'Renal diet', 'Soft diet', 'Fluids only', 'Nil by mouth'];
export function checkDiet(input, now = getDemoNow()) {
  if (!dietOptions.includes(input?.diet)) fail(400, 'Choose a diet from the list.');
  const from = typeof input.from === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(input.from) ? Date.parse(input.from) : NaN;
  if (!Number.isFinite(from) || Math.abs(from - Date.parse(now)) > 7 * day) fail(400, 'Choose a start time within 7 days of now.');
  // A fluid restriction is part of the diet instruction (mL per 24 hours), so the ward, kitchen and handover see one limit.
  const limit = input.fluidLimitMl;
  if (limit !== undefined && limit !== null && (!Number.isInteger(limit) || limit < 250 || limit > 5000)) fail(400, 'Enter a fluid restriction of 250 to 5000 mL per 24 hours.');
  return { diet: input.diet, from: new Date(from).toISOString(), note: plainText(input.note, 'Note', 300), fluidLimitMl: limit ?? null };
}
export const currentDiet = (entries, patientId) => entries.filter(item => item.kind === 'diet' && item.patientId === patientId && live(item)).toSorted(byTime('recordedAt')).at(-1) || null;
// SIM16 1d/3a: the newer of the nursing diet instruction and the active diet order applies, so a speech therapist's
// IDDSI order after a failed swallow screen ends nil by mouth, and a later nil-by-mouth instruction overrides the order.
// An instruction from a later time is upcoming: the latest one recorded that has started applies now.
export function dietState(record, entries = [], now = getDemoNow()) {
  const rows = entries.filter(item => item.kind === 'diet' && item.patientId === record.patient.id && live(item)).toSorted(byTime('recordedAt'));
  const instruction = rows.findLast(item => !(Date.parse(item.from) > Date.parse(now))) || null, upcoming = rows.at(-1) && rows.at(-1) !== instruction ? rows.at(-1) : null;
  const order = (record.specialties || []).filter(item => liveDietOrder(item, now)).at(-1) || null;
  const orderNewer = Boolean(order) && (!instruction || Date.parse(order.updatedAt || order.createdAt) > Date.parse(instruction.recordedAt));
  return { instruction, upcoming, order, orderNewer, nilByMouth: orderNewer ? order.values.restrictions?.includes('nbm') === true : instruction?.diet === 'Nil by mouth' };
}
// SIM13 4N4: nil by mouth for the chart header and the oral dose check.
export const nilByMouth = (record, entries = []) => dietState(record, entries).nilByMouth;
const dietLine = diet => ({ text: '{diet} from {time}{note}', params: { diet: diet.diet, time: diet.from, note: [diet.fluidLimitMl ? ` · ≤ ${diet.fluidLimitMl} mL/24 h` : '', diet.note ? ` · ${diet.note}` : ''].join('') } });
// SIM16: the active diet order as the kitchen gets it (restrictions, IDDSI levels, supplement), so the ward reads the same diet.
export function dietOrderText(record, now = getDemoNow()) {
  const diet = kitchenDiet(record, tallinnDate(now));
  return diet.ordered ? [...dietRestrictions.filter(([id]) => diet.restrictions.includes(id)).map(([, label]) => label), diet.texture, diet.drinks, diet.supplement, diet.supplementDose].filter(Boolean).join(' · ') || diet.menu : null;
}

// ---- Flowsheet: configurable rows, limits and the observation variables ----
export const flowsheetRows = [
  { id: 'news2', label: 'NEWS2', group: 'Observations' },
  { id: 'heartRate', label: 'Heart rate', group: 'Observations' },
  { id: 'bp', label: 'Blood pressure', group: 'Observations' },
  { id: 'respiratoryRate', label: 'Respiratory rate', group: 'Observations' },
  { id: 'spo2', label: 'Oxygen saturation', group: 'Observations' },
  { id: 'oxygen', label: 'Oxygen therapy', group: 'Observations' },
  { id: 'temperature', label: 'Temperature', group: 'Observations' },
  { id: 'pain', label: 'Pain (NRS 0–10)', group: 'Observations' },
  { id: 'weight', label: 'Weight', group: 'Observations' },
  { id: 'capillaryGlucose', label: 'Capillary glucose', group: 'Observations' },
  { id: 'score:rass', label: 'RASS', group: 'Observations' },
  { id: 'score:gcs', label: 'GCS score', group: 'Observations' },
  { id: 'intake', label: 'Intake', group: 'Fluid balance' },
  { id: 'output', label: 'Output', group: 'Fluid balance' },
  { id: 'net', label: 'Net balance', group: 'Fluid balance' },
  ...['hb', 'wbc', 'crp', 'sodium', 'potassium', 'creatinine', 'glucose', 'lactate', 'alt', 'bilirubin'].map(id => ({ id: `lab:${id}`, label: labTests[id].label, group: 'Laboratory' })),
  { id: 'medications', label: 'Doses given', group: 'Treatment' },
  { id: 'interventions', label: 'Nursing interventions', group: 'Treatment' },
  { id: 'respiratory', label: 'Respiratory support', group: 'Treatment' },
];
// SIM14: rows shown with the observations of a patient with a pregnancy or labour record (and reflexes also on magnesium sulfate).
export const obstetricRows = [
  { id: 'fetalHeart', label: 'Fetal heart rate', group: 'Observations' }, { id: 'ctg', label: 'CTG', group: 'Observations' },
  { id: 'reflexes', label: 'Patellar reflexes', group: 'Observations' }, { id: 'clonusBeats', label: 'Clonus (beats)', group: 'Observations' },
];
const obstetricEntries = record => (record.specialties || []).filter(item => ['pregnancy', 'labour'].includes(item.kind) && live(item))
  .flatMap(item => (item.entries || []).map(entry => ({ ...entry, source: specialtyKinds[item.kind].title })));
export const obstetricChart = record => (record.specialties || []).some(item => ['pregnancy', 'labour'].includes(item.kind) && live(item));
// Hourly urine monitoring is scoped to the current stay. A plan ends at discharge.
export function urinePlan(record, entries) {
  const stay = record.encounters && activeEncounter(record, 'Inpatient');
  if (!stay) return null;
  const plan = entries.findLast(item => item.patientId === record.patient.id && item.kind === 'urineMonitoring' && item.encounterId === stay.id && live(item));
  return plan?.enabled ? plan : null;
}
export const suggestUrineMonitoring = record => (record.diagnoses || []).some(item => live(item) && item.status !== 'Resolved' && /^O1[45]/.test(item.code))
  || (record.medications || []).some(item => item.infusion && item.drugId === 'magnesium-sulfate' && infusionState(record, item).running);

// MSF Paediatric Care 2024, ch. 8 (https://medicalguidelines.msf.org/sites/default/files/2024-10/MSF_Paediatric%20care_2024.pdf).
// Two consecutive low hours and the 30 mL/h fallback are SIM14 demo alert settings, not diagnostic criteria.
export function urineThreshold(record, at = getDemoNow()) {
  const kg = latestMeasuredWeight(record, at)?.values.weight ?? record.patient.weightKg;
  const months = ageMonths(record.patient, at);
  return kg > 0 ? kg * (months !== null && months < 12 ? 1 : 0.5) : 30;
}

// Measure full elapsed hours from activation (including across Tallinn clock changes).
// A reading on the hour closes that hour. An explicit zero differs from missing data.
export function urineHours(record, entries, from, until = getDemoNow()) {
  const plan = urinePlan(record, entries);
  if (!plan) return [];
  const start = Date.parse(plan.time), first = Math.max(1, Math.ceil((Date.parse(from) - start) / hour));
  const last = Math.floor((Date.parse(until) - start) / hour), rows = [];
  if (last < first) return rows;
  const readings = Map.groupBy(entries.filter(item => item.kind === 'fluid' && item.patientId === plan.patientId && live(item)
    && (item.encounterId ?? 'current') === plan.encounterId && item.direction === 'out' && ['Urine', 'Catheter urine', 'Not passed urine'].includes(item.route)
    && Date.parse(item.time) >= start).toSorted(byTime('time')), item => Math.max(1, Math.ceil((Date.parse(item.time) - start) / hour)));
  let previousLow = false;
  for (let n = Math.max(1, first - 1); n <= last; n++) {
    const group = readings.get(n), time = new Date(start + n * hour).toISOString(), threshold = urineThreshold(record, time);
    const volume = group?.reduce((sum, item) => sum + item.volume, 0), low = volume !== undefined && volume < threshold;
    const warning = !group ? 'Missing urine entry' : low && previousLow ? 'Low urine output for two hours' : '';
    if (n >= first) rows.push({ time, threshold, volume, warning, id: group?.at(-1).id });
    previousLow = low;
  }
  return rows;
}
// SIM14 2O2/3K2: findings to report to a doctor at once, from the latest reading of the last 24 hours: severe hypertension (from 160/110)
// with a pregnancy record, and a newborn's capillary glucose below 2.6 mmol/L. Each stays until an escalation is recorded for its set.
export function doctorAlerts(record, entries = [], now = getDemoNow()) {
  const sets = (record.vitals || []).filter(item => live(item) && Date.parse(item.time) <= Date.parse(now) && Date.parse(now) - Date.parse(item.time) <= day).toSorted(byTime('time'));
  const latest = key => sets.findLast(item => typeof item.values[key] === 'number');
  const bp = obstetricChart(record) && latest('systolic'), glucose = isNewborn(record.patient) && latest('capillaryGlucose');
  const urine = urineHours(record, entries, new Date(Date.parse(now) - hour).toISOString(), now).at(-1);
  return [urine?.id && urine.warning && { set: urine, label: urine.warning, key: 'urine' },
    bp && (bp.values.systolic >= 160 || bp.values.diastolic >= 110) && { set: bp, label: 'Severe hypertension in pregnancy', key: 'systolic' },
    glucose && glucose.values.capillaryGlucose < 2.6 && { set: glucose, label: 'Low blood glucose in a newborn', key: 'capillaryGlucose' }]
    .filter(item => item && !entries.some(entry => entry.kind === 'escalation' && entry.vitalsId === item.set.id && live(entry)));
}
// SIM16: GCS and pupils are offered with the observations while the care plan has neurological observations.
export const neuroMonitoring = (record, entries = []) => entries.some(item => item.kind === 'problem' && item.status === 'Active' && item.patientId === record.patient.id && item.interventions.some(planned => planned.id === 'neuro-obs'));
export const neuroRows = [{ id: 'gcs', label: 'GCS', group: 'Observations' }, { id: 'pupils', label: 'Pupils', group: 'Observations' }];
export const reflexMonitoring = record => obstetricChart(record) || (record.medications || []).some(item => item.status === 'Active' && (item.drugId === 'magnesium-sulfate' || /^magnesium sulfate/i.test(item.name || '')));
export const limitFields = ['min', 'max', 'normalLow', 'normalHigh', 'decimals'];
export const seedNursingConfig = {
  rows: ['news2', 'heartRate', 'bp', 'respiratoryRate', 'spo2', 'oxygen', 'temperature', 'pain', 'weight', 'capillaryGlucose', 'intake', 'output', 'net', 'lab:hb', 'lab:wbc', 'lab:crp', 'lab:lactate', 'lab:sodium', 'lab:potassium', 'lab:creatinine', 'medications', 'interventions', 'respiratory'],
  limits: Object.fromEntries(vitalSigns.map(sign => [sign.id, { min: sign.min, max: sign.max, normalLow: sign.normal?.[0] ?? null, normalHigh: sign.normal?.[1] ?? null, decimals: sign.decimals ?? 0 }])),
  version: 0,
};
// The observation variables with the configured limits, for entry validation and highlighting.
export const configuredVitalSigns = (config = seedNursingConfig) => vitalSigns.map(sign => {
  const limit = config.limits?.[sign.id];
  return limit ? { ...sign, min: limit.min, max: limit.max, normal: limit.normalLow !== null && limit.normalHigh !== null ? [limit.normalLow, limit.normalHigh] : undefined, decimals: limit.decimals } : sign;
});
export function checkNursingConfig(input) {
  if (!Array.isArray(input?.rows) || !input.rows.length || input.rows.some(id => !flowsheetRows.some(row => row.id === id)) || new Set(input.rows).size !== input.rows.length) fail(400, 'Choose the flowsheet rows from the list, each once.');
  if (!input.limits || typeof input.limits !== 'object' || Array.isArray(input.limits) || Object.keys(input.limits).some(id => !vitalSigns.some(sign => sign.id === id))) fail(400, 'The request contains an unsupported field.');
  const limits = {};
  for (const sign of vitalSigns) {
    const limit = input.limits[sign.id];
    if (!limit) { limits[sign.id] = seedNursingConfig.limits[sign.id]; continue; }
    const number = value => typeof value === 'number' && Number.isFinite(value);
    if (Object.keys(limit).some(key => !limitFields.includes(key)) || !number(limit.min) || !number(limit.max) || limit.min >= limit.max || ![0, 1, 2, 3].includes(limit.decimals)
      || [limit.normalLow, limit.normalHigh].some(value => value !== null && (!number(value) || value < limit.min || value > limit.max)) || (limit.normalLow === null) !== (limit.normalHigh === null) || (limit.normalLow !== null && limit.normalLow > limit.normalHigh)) fail(400, `Check the limits of “${sign.label}”.`);
    limits[sign.id] = { min: limit.min, max: limit.max, normalLow: limit.normalLow, normalHigh: limit.normalHigh, decimals: limit.decimals };
  }
  return { rows: input.rows, limits };
}
// SIM13 3N11: per-patient observation targets. A doctor's [low, high] replaces the configured normal range
// (seeded from the NEWS2 zero-score bands) of that observation for this patient; the others keep the default.
export const targetSigns = vitalSigns.filter(sign => sign.id !== 'weight');
export function observationTargetsValue(value) {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(id => !targetSigns.some(sign => sign.id === id))) fail(400, 'The request contains an unsupported field.');
  for (const sign of targetSigns) {
    const range = value[sign.id], step = 10 ** (sign.decimals ?? 0);
    if (range !== undefined && (!Array.isArray(range) || range.length !== 2 || range[0] >= range[1]
      || range.some(number => typeof number !== 'number' || !Number.isFinite(number) || number < sign.min || number > sign.max || Math.abs(Math.round(number * step) - number * step) > 1e-6))) fail(400, `Check the target of “${sign.label}”.`);
  }
  const targets = Object.fromEntries(targetSigns.filter(sign => value[sign.id]).map(sign => [sign.id, [...value[sign.id]]]));
  return Object.keys(targets).length ? targets : null;
}
// SIM14 3K3/2O2: ranges for the patient's age; with a pregnancy record, blood pressure from 140/90 is flagged. A doctor's target wins.
export const targetVitalSigns = (config, targets, patient = null, obstetric = false) => ageVitalSigns(configuredVitalSigns(config), patient).map(sign => targets?.[sign.id] ? { ...sign, normal: targets[sign.id], target: true }
  : obstetric && sign.id === 'systolic' ? { ...sign, normal: [sign.normal?.[0] ?? 90, 139] } : obstetric && sign.id === 'diastolic' ? { ...sign, normal: [40, 89] } : sign);
// Time-stamped values of one flowsheet row between two instants. Observation rows include anaesthesia and recovery samples.
const sampleKeys = { heartRate: 'hr', systolic: 'sbp', diastolic: 'dbp', spo2: 'spo2', respiratoryRate: 'rr', temperature: 'temp' };
// Prepare the observation rounds once for all vital-sign traces.
// SIM14 0O1: blood pressure, pulse and weight from the pregnancy and labour records join them, read-only (no second entry).
const obstetricValues = { systolic: 'systolic', diastolic: 'diastolic', heartRate: 'pulse', weight: 'weightKg' };
export function flowsheetObservations({ record, operations = [] }) {
  return [...(record.vitals || []).filter(item => live(item)).map(item => ({ time: item.time, values: item.values, vitalsId: item.id, source: item.source || 'Nursing observation round' })),
    ...obstetricEntries(record).map(entry => ({ time: entry.time, source: entry.source, values: Object.fromEntries(Object.entries(obstetricValues).filter(([, key]) => typeof entry[key] === 'number').map(([id, key]) => [id, entry[key]])) }))
      .filter(item => Object.keys(item.values).length),
    ...operations.filter(op => op.patientId === record.patient.id).flatMap(op => (op.anaesthesia?.samples || []).map(sample => ({ time: sample.time, source: sample.phase === 'recovery' ? 'Recovery room' : 'Anaesthesia', values: Object.fromEntries(Object.entries(sampleKeys).filter(([, key]) => typeof sample.values[key] === 'number').map(([id, key]) => [id, sample.values[key]])) })))]
    .sort(byTime('time'));
}

// `samples`: laboratory samples taken but not yet resulted ({ time, status, testIds }); they mark the row as "result pending".
export function rowPoints(rowId, source, from, to) {
  const { record, entries = [], samples = [], balances } = source;
  const start = Date.parse(from), end = Date.parse(to);
  const inRange = time => Date.parse(time) >= start && Date.parse(time) < end;
  if (rowId === 'hourlyUrine') return urineHours(record, entries, from, new Date(Math.min(Date.parse(getDemoNow()), end - 1)).toISOString())
    .map(({ time, volume, warning }) => ({ time, ...(warning && { warning }), ...(volume === undefined ? { label: 'Missing urine entry', event: true } : { value: volume }) }));
  if (['intake', 'output', 'net'].includes(rowId)) return (balances ?? flowsheetBalances(record, entries, from, to))
    // SIM14 2N2: an hour with no intake (or no output) stays blank instead of showing 0.
    .filter(item => rowId === 'net' || item[rowId]).map(item => ({ time: item.time, until: item.until, partial: item.partial, value: item[rowId], sum: true }));
  if (rowId.startsWith('lab:')) return [...(record.observations || []).filter(item => item.testId === rowId.slice(4) && typeof item.value === 'number' && inRange(item.time)).map(item => ({ time: item.time, value: item.value, ...(item.resultId && { resultId: item.resultId }) })),
    ...samples.filter(item => item.testIds.includes(rowId.slice(4)) && inRange(item.time)).map(item => ({ time: item.time, pending: item.status }))].toSorted(byTime('time'));
  // SIM17: RASS and GCS recorded with Scores.
  if (rowId.startsWith('score:')) return (record.scores || []).filter(item => item.scoreId === rowId.slice(6) && item.status !== 'Entered in error' && inRange(item.at)).map(item => ({ time: item.at, value: item.correction?.total ?? item.total })).toSorted(byTime('time'));
  if (rowId === 'interventions') return entries.filter(item => item.kind === 'intervention' && live(item) && item.patientId === record.patient.id && inRange(item.time)).map(item => ({ time: item.time, label: interventionById(item.interventionId)?.label, event: true }));
  // `shown`: the table cell shows the setting itself rather than a count.
  if (rowId === 'respiratory') return respiratoryTimeline(record).filter(item => inRange(item.changedAt)).map(item => ({ time: item.changedAt, label: respiratoryText(item), event: true, shown: true }));
  if (rowId === 'fetalHeart') return obstetricEntries(record).filter(item => typeof item.fetalHeart === 'number' && inRange(item.time)).map(item => ({ time: item.time, value: item.fetalHeart, source: item.source })).toSorted(byTime('time'));
  // `warning`: the reading stands out like a value outside its range.
  if (rowId === 'ctg') return obstetricEntries(record).filter(item => item.ctgCategory && inRange(item.time)).map(item => ({ time: item.time, label: specialtyLabels[item.ctgCategory], event: true, source: item.source, ...(item.ctgCategory === 'Pathological' && { warning: 'Needs urgent review' }) })).toSorted(byTime('time'));
  const sets = (source.rounds ?? flowsheetObservations(source)).filter(item => inRange(item.time));
  if (rowId === 'reflexes') return sets.filter(item => item.values.reflexes).map(item => ({ time: item.time, label: reflexGrades.find(([code]) => code === item.values.reflexes)?.[1] || item.values.reflexes, event: true, vitalsId: item.vitalsId, source: item.source, ...(['absent', 'brisk'].includes(item.values.reflexes) && { warning: item.values.reflexes === 'absent' ? 'Possible magnesium toxicity' : 'Hyperreflexia' }) }));
  if (rowId === 'clonusBeats') return sets.filter(item => typeof item.values.clonusBeats === 'number').map(item => ({ time: item.time, value: item.values.clonusBeats, vitalsId: item.vitalsId, source: item.source, ...(item.values.clonusBeats > 0 && { warning: 'Clonus present' }) }));
  if (rowId === 'gcs') return sets.filter(item => typeof item.values.gcsEye === 'number').map(item => ({ time: item.time, value: gcsTotal(item.values), text: `${gcsTotal(item.values)} (E${item.values.gcsEye}V${item.values.gcsVerbal}M${item.values.gcsMotor})`, vitalsId: item.vitalsId, source: item.source, ...(gcsTotal(item.values) < 15 && { warning: 'GCS below 15' }) }));
  if (rowId === 'pupils') return sets.filter(item => typeof item.values.pupilRight === 'number' || typeof item.values.pupilLeft === 'number').map(item => {
    const { pupilRight: right, pupilLeft: left, pupilReactionRight: rightReaction, pupilReactionLeft: leftReaction } = item.values;
    const warning = [rightReaction, leftReaction].includes('fixed') ? 'Fixed pupil' : [rightReaction, leftReaction].includes('sluggish') || (right && left && right !== left) ? 'Unequal or sluggish' : null;
    return { time: item.time, label: `${right ?? '–'}/${left ?? '–'} mm`, event: true, vitalsId: item.vitalsId, source: item.source, ...(warning && { warning }) };
  });
  if (rowId === 'news2') return sets.flatMap(item => {
    const score = earlyWarningScore(item.values, record.patient, item.time);
    return score ? [{ time: item.time, value: score.score, vitalsId: item.vitalsId, source: item.source, ...(score.name === 'Bedside PEWS' && score.risk === 'High' && { warning: score.response }) }] : [];
  });
  if (rowId === 'bp') return sets.filter(item => typeof item.values.systolic === 'number').map(item => ({ time: item.time, value: item.values.systolic, low: item.values.diastolic, text: `${item.values.systolic}/${item.values.diastolic ?? '–'}`, vitalsId: item.vitalsId, source: item.source }));
  // Oxygen: the flow (0 when stopped or unknown) with the device as text, e.g. "O₂ 2 L/min NC".
  if (rowId === 'oxygen') return sets.filter(item => item.values.oxygenDevice || item.values.oxygen === true).map(item => ({ time: item.time, value: item.values.oxygenFlow ?? 0, text: oxygenText(item.values), vitalsId: item.vitalsId, source: item.source }));
  if (vitalSigns.some(sign => sign.id === rowId)) return sets.filter(item => typeof item.values[rowId] === 'number').map(item => ({ time: item.time, value: item.values[rowId], vitalsId: item.vitalsId, source: item.source }));
  return [];
}

// Keep neighbouring samples separate from the readings in the window. Only
// the connecting lines can use them, never labels, selections or summaries.
export function flowsheetTrend(rowId, source, span, admission, until) {
  const start = Date.parse(span.from), end = Date.parse(span.exclusive);
  const history = rowPoints(rowId, source, new Date(Math.min(admission, start)).toISOString(),
    new Date(Date.parse(until) + 1).toISOString());
  const points = history.filter(p => Date.parse(p.time) >= start && Date.parse(p.time) < end);
  const neighbours = {};
  for (const key of rowId === 'bp' ? ['value', 'low'] : ['value']) {
    if (!points.some(p => Number.isFinite(p[key]))) continue;
    neighbours[key] = {
      before: history.findLast(p => Date.parse(p.time) < start && Number.isFinite(p[key])),
      after: history.find(p => Date.parse(p.time) >= end && Number.isFinite(p[key])),
    };
  }
  return { points, neighbours };
}
// Keep clock-hour boundaries even when the rolling window starts at e.g. 10:30.
// The first and last hours include only the visible portion. All three rows share the calculation.
export function flowsheetBalances(record, entries, from, to) {
  const start = Date.parse(from), end = Date.parse(to), rows = [];
  for (let at = start; at < end; at += hour - at % hour) {
    const time = new Date(at).toISOString();
    const stop = Math.min(at + hour - at % hour, end), until = new Date(stop).toISOString();
    const balance = fluidBalance(record, entries, time, until);
    if (balance.intake || balance.output) rows.push({ time, until, partial: stop - at < hour, ...balance });
  }
  return rows;
}

// The flowsheet's "medications" row is one row per medicine with a dose or a running infusion between two instants. A dose is a
// mark at the time it was given (or was due, when skipped, held or not recorded). An infusion is one segment per rate from its
// pump entries; `running` marks the segment still running now. Orders of the same medicine and route (a changed prescription,
// regular and as-needed doses) share a row, so each mark and segment names its own prescription.
export function medicationRows({ record, operations = [], plannedUntil }, from, to, now = getDemoNow()) {
  const start = Date.parse(from), end = Date.parse(to), until = new Date(Math.min(end, Date.parse(now))).toISOString();
  const inRange = time => Date.parse(time) >= start && Date.parse(time) < end;
  // Include adjacent dates so a late or early administration crossing midnight
  // is found by its scheduled date. Use its actual time for the final filter.
  const first = addDays(tallinnDate(from), -1), last = addDays(tallinnDate(plannedUntil || to), 1);
  const days = Math.round((Date.parse(last) - Date.parse(first)) / day) + 1;
  // An early administration may satisfy two slots. Count the source record once
  // on its own prescription, even if a replacement removed its original slot.
  const actual = Map.groupBy((record.doseRecords || []).filter(d => d.action === 'given' && inRange(d.time)), d => d.medicationId);
  const orders = doseSchedule(record, first, days).filter(({ medication }) => medication.status !== 'Entered in error').map(({ medication, doses }) => {
    const marks = [], recorded = new Set();
    const given = (entry, slot) => {
      if (recorded.has(entry.id) || !inRange(entry.time)) return;
      recorded.add(entry.id);
      const timing = timedDose(medication, entry);
      marks.push({ time: entry.time, endTime: entry.endTime || null, status: 'Given', medicationId: medication.id,
        ...(timing ? { ...timing, interruptions: entry.interruptions || [] } : {}),
        doseId: entry.id, plannedAt: entry.plannedAt ?? slot?.plannedAt, elsewhere: entry.elsewhere,
        dose: entry.units ? `${entry.units} IU` : entry.quantity ? `${entry.quantity} mg` : entry.prescribedDose || slot?.prescribedDose || medication.dose });
    };
    for (const dose of doses) {
      if (dose.status === 'Given') {
        if (dose.record.id === dose.id) given(dose.record, dose);
        continue;
      }
      const planned = ['Planned', 'Rescheduled'].includes(dose.status), time = dose.effectiveAt;
      if (planned ? !plannedUntil || !['Active', 'Scheduled'].includes(medication.status) ||
        Date.parse(time) < Date.parse(now) || Date.parse(time) > Date.parse(plannedUntil) : !inRange(time)) continue;
      marks.push({ time, status: dose.status, planned, dose: dose.prescribedDose || medication.dose,
        doseId: dose.id, medicationId: medication.id, plannedAt: dose.plannedAt });
    }
    for (const entry of actual.get(medication.id) || []) given(entry);
    const state = medication.infusion ? infusionState(record, medication, from, until) : null, segments = [];
    let open = null;
    for (const event of state?.events || []) {
      const rate = event.rate ?? open?.rate, stopped = event.action === 'stopped';
      if (open && !stopped && rate === open.rate) continue;
      if (open) segments.push({ ...open, to: event.time, stopped });
      open = stopped || !(open || event.action === 'started') ? null : { from: event.time, rate, medicationId: medication.id };
    }
    if (open) segments.push({ ...open, to: state.finishedAt || until, stopped: Boolean(state.finishedAt), running: !state.finishedAt && end > Date.parse(now) });
    return { medication, marks, segments: segments.filter(item => Date.parse(item.from) < end &&
      (Date.parse(item.to) > start || (item.stopped || item.running) && Date.parse(item.to) === start)), volume: state?.volume || 0 };
  }).filter(row => row.marks.length || row.segments.length);
  const medicines = Map.groupBy(orders, ({ medication }) => `${medication.drugId || medication.name.toLowerCase()}|${medication.route}|${medication.infusion ? medication.dose : ''}`);
  const anaesthesia = Map.groupBy(operations.filter(op => op.patientId === record.patient.id).flatMap(op => op.anaesthesia?.drugs || []).filter(drug => inRange(drug.time)).toSorted(byTime('time')), drug => drug.drug);
  return [...[...medicines.values()].map(rows => {
    const { medication } = rows.toSorted((a, b) => Date.parse(b.medication.start) - Date.parse(a.medication.start))[0];
    return { id: medication.id, name: medication.name, medication, marks: rows.flatMap(row => row.marks).toSorted(byTime('time')), segments: rows.flatMap(row => row.segments).toSorted(byTime('from')), volume: rows.reduce((sum, row) => sum + row.volume, 0) };
  }), ...[...anaesthesia].map(([name, drugs]) => ({ id: `anaesthesia:${name}`, name, marks: drugs.map(drug => ({ time: drug.time, status: 'Given', dose: `${drug.dose} ${drug.unit}` })), segments: [], volume: 0 }))];
}
// A rolling period ends at the shared clock (or discharge). History is half-open so
// paging never repeats a boundary reading. The live period includes the endpoint.
export const flowsheetRanges = {
  '1h': { hours: 1, column: 1 / 12, wheelMinutes: 10 },
  '6h': { hours: 6, column: 0.5, wheelMinutes: 30 },
  '24h': { hours: 24, column: 2, wheelMinutes: 60 },
  '72h': { hours: 72, column: 6, wheelMinutes: 180 },
  '7d': { hours: 168, column: 24, wheelMinutes: 360 },
};

// Offsets are fractions of a window relative to the live clock or discharge.
// On zoom, keep the selected instant near the middle, within the visit bounds.
export function flowsheetOffset(range, anchor, until) {
  const period = flowsheetRanges[range]?.hours * hour;
  return period && anchor ? Math.min(0, 0.5 + (Date.parse(anchor) - Date.parse(until)) / period) : 0;
}

export function flowsheetWindow(range, offset = 0, now = getDemoNow(), admission = null) {
  const { hours, column } = flowsheetRanges[range] || flowsheetRanges['24h'];
  const whole = range === 'encounter', end = Date.parse(now) + (whole ? 0 : offset * hours * hour);
  const start = whole ? Math.min(Date.parse(admission || now), end) : end - hours * hour;
  const iso = at => new Date(at).toISOString();
  const step = whole ? Math.max(1, Math.ceil((end - start) / hour / 12)) : column;
  return { from: iso(start), to: iso(end), exclusive: iso(end + (whole || !offset ? 1 : 0)),
    columns: Array.from({ length: Math.ceil((end - start) / (step * hour)) }, (_, i) => iso(start + i * step * hour)), columnHours: step };
}
// The distinct recorded instants of a window, for its count of recorded times.
export function flowsheetColumns(points, from, to) {
  const start = Date.parse(from), end = Date.parse(to);
  return [...new Set(points.map(point => Date.parse(point.time)).filter(time => time >= start && time < end))]
    .sort((a, b) => a - b).map(time => new Date(time).toISOString());
}

// ---- Compiled summaries ----
// Sections compiled from recorded data for the shift handover of one patient since `since`.
// SIM12 4N2/0N40: the open "remove device" task of a device in place (e.g. port removal for CRBSI, home pump disconnection).
const plannedRemoval = (device, tasks) => tasks.find(task => task.status === 'open' && task.source?.deviceId === device.id);
const removalLines = (device, tasks) => { const task = !device.removedAt && plannedRemoval(device, tasks); return task ? [{ text: 'Removal planned {time}: {details}', params: { time: task.dueAt, details: task.body || task.label } }] : []; };
// SIM12 3P7: the active shared rehabilitation plan (specialty record) goes into the nursing handover with the care plan.
const rehabLines = record => (record.specialties || []).filter(item => item.kind === 'rehabilitation' && item.status === 'Active').map(item => ({ text: 'Rehabilitation plan: {goals} · {activities}', params: { goals: String(item.values?.goals || '').slice(0, 160), activities: String(item.values?.activities || '').slice(0, 160) } }));
function enhancedObservationLines(record, staff, now) {
  return (record.specialties || []).filter(item => item.kind === 'observation' && item.status === 'Active' && Date.parse(item.values.start) <= Date.parse(now)).flatMap(item => {
    const { observationLevel, observationMinutes, nurseId, reason } = item.values;
    const last = (item.entries || []).filter(entry => live(entry) && Date.parse(entry.time) <= Date.parse(now)).toSorted(byTime('time')).at(-1);
    const due = observationCheckDue({ ...item, entries: last ? [last] : [] });
    const name = staff.find(person => person.id === nurseId)?.name || nurseId;
    return [
      { text: 'Enhanced observation: {level}', params: { level: observationLevel } },
      name ? { text: 'Observer: {name}', params: { name } } : { text: 'No observer assigned.' },
      ...(reason ? [{ text: 'Reason: {details}', params: { details: reason } }] : []),
      ...(observationMinutes ? [{ text: 'Check every {minutes} min', params: { minutes: observationMinutes } }] : []),
      last ? { text: 'Last observation check {time}: {details}', params: { time: last.time, details: last.observation } } : { text: 'No observation checks recorded.' },
      ...(due ? [{ text: Date.parse(due) < Date.parse(now) ? 'Observation check overdue since {time}' : 'Next observation check {time}', params: { time: due } }] : []),
    ];
  });
}

// An ICU procedure is not a device record. Flag a recent insertion for reconciliation
// without asserting that the line is still present or creating a second device.
const insertedDevices = new Map([
  ['Arterial line insertion', 'arterial'], ['Central venous catheter insertion', 'cvc'],
  ['Chest drain insertion', 'chest'], ['Intubation', 'ett'],
]);
function deviceChecks(activities, entries, patientId, now) {
  const end = Date.parse(now);
  const recent = activities.filter(row => row.patientId === patientId && row.kind === 'activity' && live(row) &&
    row.category === 'Procedure' && Date.parse(row.time) <= end && Date.parse(row.time) > end - day);
  return recent.filter(row => {
    const type = insertedDevices.get(row.label);
    if (!type || (type === 'ett' && recent.some(event => event.label === 'Extubation' && Date.parse(event.time) >= Date.parse(row.time)))) return false;
    return !entries.some(entry => entry.kind === 'device' && entry.typeId === type &&
      (!entry.removedAt || Date.parse(entry.removedAt) >= Date.parse(row.time)));
  }).map(row => ({ attention: true, text: '{time} {procedure} · check device status', params: { time: row.time, procedure: row.label } }));
}

export function handoverSections(record, { treatment = record, staff = [], chemo = [], bloodOrders = [], entries = [], orders = [], tasks = [], activities = [], labResults = [], acknowledgements = [], dayStart = '07:00', since, now = getDemoNow() }) {
  const mine = entries.filter(item => item.patientId === record.patient.id && live(item));
  const latest = (record.vitals || []).filter(item => live(item) && Date.parse(item.time) <= Date.parse(now) && hasVitalSigns(item.values)).toSorted(byTime('time')).at(-1), score = latest && earlyWarningScore(latest.values, record.patient, latest.time);
  // Include yesterday's unresolved doses and planned doses across midnight.
  const doses = doseSchedule(record, addDays(tallinnDate(now), -1), 3).flatMap(({ medication, doses }) => doses.filter(dose => !dose.prn && (Date.parse(dose.effectiveAt) >= Date.parse(since) || (['Not recorded', 'Planned', 'Rescheduled'].includes(dose.status) && Date.parse(dose.effectiveAt) >= Date.parse(now) - day && ['Active', 'Scheduled'].includes(medication.status))) && Date.parse(dose.effectiveAt) <= Date.parse(now) + 4 * hour).map(dose => ({ medication, dose })))
    .sort((a, b) => Date.parse(a.dose.effectiveAt) - Date.parse(b.dose.effectiveAt));
  const ended = medication => !['Active', 'Scheduled', 'Paused'].includes(medication.status) || (medication.end && Date.parse(medication.end) <= Date.parse(now));
  const infusionLines = chemo.map(medicine => ({ text: '{medicine}: chemotherapy infusion running', params: { medicine } }));
  const administrations = Map.groupBy((treatment.doseRecords || []).filter(item => live(item) && Date.parse(item.time) <= Date.parse(now)), item => item.medicationId);
  for (const medication of (treatment.medications || []).filter(live)) {
    if (medication.infusion) {
      const state = infusionState(treatment, medication, now, now);
      if (state.running) {
        const line = ended(medication)
          ? { text: '{medicine}: prescription ended; record the stop of the pump', params: { medicine: medication.name } }
          : { text: '{medicine} running at {rate} mL/h', params: { medicine: medication.name, rate: Math.round(state.mlPerHour * 10) / 10 } };
        // Name the contents of the running bag and distinguish a calculated empty time from a stop order.
        if (medication.infusion.unit === 'mL/h') line.bag = {
          dose: medication.dose, frequency: medication.frequency, additives: medication.infusion.additives || [],
          emptyAt: state.emptyAt, instructions: medication.nursingInstructions,
        };
        infusionLines.push(line);
      }
      continue;
    }
    for (const dose of administrations.get(medication.id) || []) {
      const timing = timedDose(medication, dose);
      if (!timing || timing.outcome) continue;
      if (timing.paused) infusionLines.push({ text: '{medicine} paused with {minutes} min remaining', params: { medicine: medication.name, minutes: timing.remainingMinutes } });
      else if (Date.parse(timing.endTime) > Date.parse(now)) infusionLines.push({ text: '{medicine} running, expected to end at {time}', params: { medicine: medication.name, time: timing.endTime } });
    }
  }
  // Keep the reported concern across a shift change without counting the volume a second time.
  for (const order of bloodOrders) {
    if (order.patientId !== record.patient.id) continue;
    for (const unit of order.unitsIssued || []) {
      if (unit.hold && Date.parse(unit.hold.at) <= Date.parse(now)) {
        infusionLines.push({ text: '{time} · Issue on hold · {unit} · {details}',
          params: { time: unit.hold.at, unit: unit.number, details: unit.hold.reason }, attention: true });
      }
      const reaction = unit.reaction, elapsed = Date.parse(now) - Date.parse(reaction?.at);
      if (elapsed >= 0 && elapsed <= day) {
        const volume = unit.end?.volume;
        infusionLines.push({ text: volume == null ? '{time} · Transfusion reaction · {unit} · {severity} · {details}'
          : '{time} · Transfusion reaction · {unit} · {severity} · {volume} mL · {details}',
          params: { time: reaction.at, unit: unit.number, severity: reaction.severity, ...(volume == null ? {} : { volume }), details: reaction.note }, attention: true });
      } else if (unit.status === 'Transfusing' && Date.parse(unit.start?.at) <= Date.parse(now)) {
        infusionLines.push({ text: '{time} · Transfusion in progress · {unit}', params: { time: unit.start.at, unit: unit.number } });
      }
    }
  }
  const observationLines = enhancedObservationLines(treatment, staff, now);
  if (latest) observationLines.unshift({ text: 'Latest {time}: {values}', params: { time: latest.time, values: `${score ? `${score.name} ${score.score} · ` : ''}${vitalSummary(latest.values)}` } });
  const balance = fluidBalance(record, entries, since, now, true);
  const problems = mine.filter(item => item.kind === 'problem' && item.status === 'Active');
  const slots = problems.flatMap(problem => interventionSlots(problem, entries, since, now, record.vitals, { includeOverdue: true })).filter(item => !item.done);
  const upcomingOnce = problems.flatMap(problem => problem.interventions.filter(planned => planned.dueAt && Date.parse(planned.dueAt) >= Date.parse(now))
    .flatMap(planned => interventionSlots({ ...problem, interventions: [planned] }, entries, now, new Date(Date.parse(planned.dueAt) + 1).toISOString()))).filter(item => !item.done).sort(byTime('at'));
  const devices = mine.filter(item => item.kind === 'device' && !item.removedAt), accesses = krtAccesses(record, mine);
  const unlinked = deviceChecks(activities, mine, record.patient.id, now);
  const limits = treatmentLimits(record.patient), inShift = time => Date.parse(time) >= Date.parse(since) && Date.parse(time) <= Date.parse(now);
  const results = (record.observations || []).filter(item => live(item) && item.status !== 'Cancelled' && inShift(item.time));
  // A report may arrive on a later shift than its specimen. Show recent reports
  // with the acknowledgement of that specific version.
  const reports = labResults.filter(row => row.patientId === record.patient.id && (row.micro || row.qualitative) &&
    ['Released', 'Amended'].includes(row.status)).flatMap(row => {
      const time = row.amendments?.at(-1)?.at || row.releasedAt;
      if (!(Date.parse(time) > Date.parse(now) - day && Date.parse(time) <= Date.parse(now))) return [];
      const review = acknowledgements.find(item => item.patientId === row.patientId && item.sourceType === 'lab' &&
        item.sourceId === row.id && item.sourceVersion === row.version && Date.parse(item.at) <= Date.parse(now));
      const status = row.micro?.preliminary ? 'Preliminary' : row.status;
      return [{ text: '{time} {test} · {status}', params: { time, test: row.label || row.micro?.material, status },
        report: { cdiff: row.micro?.cdiff, reviewedBy: review?.userName, reviewedAt: review?.at }, attention: !review }];
    });
  const notes = (record.notes || []).filter(note => mayCompileNote(note) && ['nursing', 'nursing-history', 'care-plan'].includes(note.kind) && note.status !== 'Voided' && inShift(note.time));
  const excerpt = note => {
    const body = unformatText(note.version ? note.body : recordText(note.body));
    return { noteId: note.id, authored: Boolean(note.version), text: '{time} {author}: {text}', params: { time: note.time, author: note.author || '', text: body.length > 200 ? body.slice(0, 199) + '…' : body } };
  };
  // What doctors wrote or changed in the shift: their notes, and new, changed, paused, stopped or cancelled prescriptions and orders.
  const doctorNotes = (record.notes || []).filter(note => mayCompileNote(note) && !['nursing', 'nursing-history', 'care-plan', 'physiotherapy'].includes(note.kind) && note.status !== 'Voided' && inShift(note.time));
  const changes = getCareEvents(record, orders).filter(event => inShift(event.time) && (event.type === 'medication' ? /^(Prescribed|Changed|Paused|Stopped):/.test(event.label) : ['laboratory', 'imaging', 'procedure'].includes(event.type) && ['Ordered', 'Cancelled'].includes(event.status)));
  const doctor = [...doctorNotes.map(note => ({ time: note.time, line: excerpt(note) })),
    ...changes.map(event => ({ time: event.time, line: { text: '{time}: {text}', params: { time: event.time, text: `${event.label}${event.status === 'Cancelled' ? ' · Cancelled' : ''}` } } }))].toSorted(byTime('time')).map(item => item.line);
  return [
    { id: 'limits', label: 'Treatment limitations', lines: limits ? [...(limits.dnr ? ['Do not attempt resuscitation'] : []), ...limits.limitations].map(limit => ({ text: '{limit}', params: { limit } })).concat(limits.decidedAt ? [{ text: 'Decided {time} by {name}', params: { time: limits.decidedAt, name: limits.decidedBy } }] : []) : [{ text: 'No treatment limitations recorded.' }] },
    { id: 'doctor', label: 'Doctor notes and order changes', lines: doctor.length ? doctor : [{ text: 'No doctor notes or order changes in this shift.' }] },
    { id: 'observations', label: 'Observations', lines: observationLines.length ? observationLines : [{ text: 'No observations recorded.' }] },
    { id: 'medications', label: 'Medications', lines: doses.length ? doses.map(({ medication, dose }) => ({ text: '{medicine} {dose} at {time}: {status}', params: { medicine: medication.name, dose: dose.prescribedDose || medication.dose, time: dose.effectiveAt, status: dose.status } })) : [{ text: 'No planned doses in this shift.' }] },
    { id: 'infusions', label: 'Infusions', lines: infusionLines.length ? infusionLines : [{ text: 'No infusion running.' }] },
    { id: 'fluids', label: 'Fluid balance', lines: [Object.keys(balance.byRoute).length ? { text: 'In {intake} mL · out {output} mL · net {net} mL', params: balance } : { text: 'Not recorded' }] },
    { id: 'plan', label: 'Care plan', lines: [
      ...(dietOrderText(record, now) ? [{ text: 'Diet order: {diet}', params: { diet: dietOrderText(record, now) } }] : []),
      ...(currentDiet(entries, record.patient.id) ? [dietLine(currentDiet(entries, record.patient.id))] : []),
      ...(problems.length ? problems.flatMap(problem => {
        const open = slots.filter(item => item.problemId === problem.id).sort(byTime('at'));
        const grouped = Map.groupBy(open, slot => slot.interventionId);
        return [{ text: '{diagnosis}: {open} interventions not done', params: { diagnosis: diagnosisById(problem.diagnosisId).label, open: open.length } },
          ...open.flatMap(slot => {
            const id = slot.interventionId, slots = grouped.get(id);
            const activity = interventionById(id).label;
            if (slots.length <= 3) return [{ text: 'Due {time}: {activity}', params: { time: slot.at, activity } }];
            if (slots[0] !== slot) return [];
            const next = nextInterventionSlot(problem, id, entries, now, record.vitals);
            return [{
              text: next ? '{activity}: {open} overdue ({fromTime}–{toTime}), next due {nextTime}' : '{activity}: {open} overdue ({fromTime}–{toTime})',
              params: { activity, open: slots.length, fromTime: slots[0].at, toTime: slots.at(-1).at, ...(next && { nextTime: next.at }) },
              slots, diagnosisId: problem.diagnosisId,
            }];
          })];
      }) : [{ text: 'No active nursing diagnoses.' }]),
      ...upcomingOnce.map(slot => ({ text: 'Due {time}: {activity}', params: { time: slot.at, activity: interventionById(slot.interventionId).label } })),
      ...rehabLines(record),
    ] },
    { id: 'devices', label: 'Lines and devices', lines: devices.length || accesses.length || unlinked.length ? devices.flatMap(device => {
      const status = deviceStatus(device, now), reminders = status.due.map(item => item.label);
      return [{ reminders, authored: !demoDevice(device), text: '{device} ({site}), day {days}{due}',
        params: { device: status.type.label, site: device.site, days: Math.floor(status.days) + 1, due: reminders.map(label => ' · ' + label).join('') } },
      ...removalLines(device, tasks)];
    }).concat(accesses.map(accessLine), unlinked) : [{ text: 'No active devices recorded.' }] },
    { id: 'results', label: 'New results', lines: results.length || reports.length ? [...reports, ...results.map(item => ({ text: '{test} {value} {unit}', params: { test: labTests[item.testId]?.label || item.testId, value: item.value, unit: labTests[item.testId]?.unit || '' } }))] : [{ text: 'No new results.' }] },
    { id: 'notes', label: 'Nursing notes', lines: notes.length ? notes.map(excerpt) : [{ text: 'No nursing notes in this shift.' }] },
  ];
}
// Sections of a nursing discharge summary compiled from the stay.
// Fall reports ({ patientId, encounterId, time }) of a stay (stay: its encounter ids); one without a visit counts from the admission.
// Recorded fall events (nursing entries) count too; a report of the same fall is not counted twice.
// A report filed from the fall entry links to it by fallId; an unlinked report matches by time.
export const reportsFall = (report, fall) => report.patientId === fall.patientId && (report.fallId ? report.fallId === fall.id : Date.parse(report.time) === Date.parse(fall.time));
export function fallsInStay(record, stay, falls = [], entries = []) {
  const start = Math.min(...record.encounters.filter(item => stay.includes(item.id)).map(item => Date.parse(item.start)));
  const events = entries.filter(item => item.kind === 'fall' && live(item));
  return [...events, ...falls.filter(item => !events.some(event => reportsFall(item, event)))]
    .filter(item => item.patientId === record.patient.id && (item.encounterId ? stay.includes(item.encounterId) : Date.parse(item.time) >= start)).toSorted(byTime('time'));
}
// isolation: activeIsolation rows (infection-oncology.js); falls: fall reports of this stay ({ time }).
export function nursingDischargeSections(record, { entries = [], tasks = [], now = getDemoNow(), isolation = [], falls = [] }) {
  // SIM16: the transfer letter carries the isolation, the latest pressure, fall and delirium risk scores and any fall in the stay.
  const latestScore = id => (record.scores || []).filter(item => item.scoreId === id && item.status !== 'Entered in error').toSorted(byTime('at')).at(-1);
  const risks = [['Braden', 'braden'], ['Morse', 'morse'], ['4AT', 'fourat']].flatMap(([label, id]) => { const score = latestScore(id);
    return score ? [[label, [score.correction ? score.correction.total : score.display, score.band, tallinnDate(score.at)].filter(item => item !== null && item !== undefined && item !== '').join(' · ')]] : []; });
  const mine = entries.filter(item => item.patientId === record.patient.id && live(item));
  const assessment = nursingAssessments(record, mine)[0];
  const problems = mine.filter(item => item.kind === 'problem');
  const devices = mine.filter(item => item.kind === 'device');
  const performed = mine.filter(item => item.kind === 'intervention');
  const answer = id => { const item = assessmentItems.find(entry => entry.id === id); return item.options.find(([key]) => key === assessment?.answers[id])?.[1] || 'Not assessed'; };
  const education = mine.filter(item => item.kind === 'education').toSorted(byTime('time'));
  const notes = (record.notes || []).filter(note => mayCompileNote(note) && note.kind === 'nursing' && note.status !== 'Voided').toSorted(byTime('time'));
  const diet = currentDiet(entries, record.patient.id), wounds = (record.bodyMarks || []).filter(mark => mark.status === 'Active' && ['Wound', 'Pressure ulcer'].includes(mark.kind));
  return [
    { id: 'assessment', label: 'Nursing assessment', lines: assessment ? [{ text: 'Assessed {time} by {name}; check that it is still current.', params: { time: assessment.time, name: assessment.by } }, ...assessmentItems.filter(item => assessment.answers[item.id]).map(item => ({ text: '{question}: {answer}', params: { question: item.label, answer: answer(item.id) } }))] : [{ text: 'No nursing assessment recorded.' }] },
    // Structured items for the next carer, from the latest assessment, the diet instruction and the body diagram.
    { id: 'transfer', label: 'For the next carer', lines: [...[['Mobility', answer('mobility')], ['Continence', answer('continence')], ['Skin and pressure areas', answer('skin')], ['Diet', [dietOrderText(record, now), diet && `${diet.diet}${diet.note ? ` · ${diet.note}` : ''}`].filter(Boolean).join(' · ') || 'Not recorded'],
      ['Wounds', wounds.map(mark => `${mark.kind} · ${mark.region}${mark.comment ? ` · ${mark.comment}` : ''}`).join('; ') || 'None marked on the body diagram'],
      ['Isolation', isolation.flatMap(row => [row.agent, row.isolation]).join(' · ') || 'None'], ...risks,
      ...(falls.length ? [['Falls in this stay', falls.map(item => tallinnDate(item.time)).join(' · ')]] : [])].map(([question, value]) => ({ text: '{question}: {answer}', params: { question, answer: value } })),
      // SIM12 5N3: copied values can be days old (e.g. nil by mouth); the nurse confirms each before it goes out.
      ...(diet ? [{ text: 'Diet ordered from {time} by {name}; check that it is still current.', params: { time: diet.from, name: diet.by } }] : []), { text: 'Check each item against the patient today; edit what has changed.' }] },
    { id: 'notes', label: 'Nursing notes', lines: notes.length ? [...notes.slice(-3).map(note => ({ text: '{time}: {text}', params: { time: note.time, text: unformatText(note.body).slice(0, 200) } })), ...(notes.length > 3 ? [{ text: 'See nursing notes ({count})', params: { count: notes.length } }] : [])] : [{ text: 'No nursing notes recorded.' }] },
    { id: 'problems', label: 'Nursing problems and outcomes', lines: problems.length ? problems.map(problem => ({ text: '{diagnosis} · {status} · {rating}', params: { diagnosis: diagnosisById(problem.diagnosisId).label, status: problem.status, rating: problem.evaluations?.at(-1)?.rating || 'Not evaluated' } })) : [{ text: 'No nursing diagnoses recorded.' }] },
    { id: 'care', label: 'Care given', lines: performed.length ? Object.entries(Object.groupBy(performed, item => item.interventionId)).map(([id, items]) => ({ text: '{intervention}: {count} times', params: { intervention: interventionById(id).label, count: items.length } })) : [{ text: 'No nursing interventions recorded.' }] },
    { id: 'devices', label: 'Lines and devices', lines: devices.length ? devices.flatMap(device => [{ authored: !demoDevice(device), text: device.removedAt ? '{device} ({site}) removed {time}' : '{device} ({site}) still in place, day {days}: confirm the patient goes home with it or record its removal', params: { device: deviceType(device.typeId).label, site: device.site, time: device.removedAt, days: Math.floor(deviceStatus(device, now).days) + 1 } }, ...removalLines(device, tasks)]) : [{ text: 'No devices recorded.' }] },
    { id: 'education', label: 'Patient education', lines: education.length ? education.map(item => ({ text: '{time}: {topic} · {recipient} · {result}', params: { time: item.time, topic: item.topic, recipient: item.recipient, result: item.teachBack } })) : [{ text: 'No patient education recorded.' }] },
  ];
}

// Seeded demo data: devices, a care plan and fluid entries for the ward patients.
const at = clock => `2026-12-${clock}:00+02:00`;
export const seedNursingEntries = [
  { id: 'NUR-SEED-1', kind: 'assessment', patientId: 'DEMO-2048', encounterId: 'current', answers: { mobility: 'aid', falls: 'no', pain: 'moderate', skin: 'intact', nutrition: 'reduced', continence: 'continent', breathing: 'normal', orientation: 'oriented', selfCare: 'some', sleep: 'poor', mood: 'anxious' }, note: '', time: at('02T09:10'), by: 'Riina Org', status: 'Recorded' },
  { id: 'NUR-SEED-2', kind: 'problem', patientId: 'DEMO-2048', encounterId: 'current', diagnosisId: 'ND-PAI', goal: 'Abdominal pain kept at NRS 3 or less', interventions: [{ id: 'pain-check', everyHours: 4 }, { id: 'comfort', everyHours: 8 }], outcomes: ['pain-controlled'], startedAt: at('02T10:00'), by: 'Riina Org', status: 'Active', evaluations: [], version: 1 },
  { id: 'NUR-SEED-3', kind: 'intervention', patientId: 'DEMO-2048', encounterId: 'current', problemId: 'NUR-SEED-2', interventionId: 'pain-check', time: at('04T06:10'), note: 'NRS 4, paracetamol given', by: 'Riina Org', status: 'Recorded' },
  { id: 'NUR-SEED-4', kind: 'device', patientId: 'DEMO-2048', encounterId: 'current', ward: 'Ward 4B', typeId: 'pvc', site: 'Left forearm', size: '20 G', insertedAt: at('02T08:40'), checklist: deviceTypes[0].checklist, checks: [{ time: at('04T02:15'), stillNeeded: true, note: '', by: 'Riina Org' }], removedAt: null, removalReason: null, by: 'Riina Org', status: 'In place', version: 1 },
  { id: 'NUR-SEED-5', kind: 'device', patientId: 'DEMO-2051', encounterId: 'current', ward: 'Ward 4B', typeId: 'urinary', site: 'Urethral', size: 'Ch 14', insertedAt: at('01T16:00'), checklist: deviceTypes[3].checklist, checks: [], removedAt: null, removalReason: null, by: 'Riina Org', status: 'In place', version: 1 },
  { id: 'NUR-SEED-6', kind: 'fluid', patientId: 'DEMO-2048', encounterId: 'current', direction: 'out', route: 'Urine', volume: 350, time: at('04T07:30'), note: '', by: 'Riina Org', status: 'Recorded' },
  { id: 'NUR-SEED-7', kind: 'fluid', patientId: 'DEMO-2048', encounterId: 'current', direction: 'in', route: 'Oral', volume: 250, time: at('04T08:15'), note: '', by: 'Riina Org', status: 'Recorded' },
  // Maya's intensive care stay, 17–21 November: lines and tubes (all removed) and shift fluid totals.
  ...[
    ['cvc', 'Right internal jugular vein', '7 Fr, triple lumen', '17T23:30', '21T10:00', 'Liis Saar', 'ICU'],
    ['arterial', 'Left radial artery', '20 G', '17T23:35', '20T11:00', 'Liis Saar', 'ICU'],
    ['urinary', 'Urethral', 'Ch 14', '17T23:50', '21T06:00', 'Piret Nõmm', 'ICU'],
    ['ngt', 'Right nostril, 60 cm at the nose', 'Ch 12', '18T15:30', '22T10:00', 'Piret Nõmm', 'ICU'],
    ['pvc', 'Right forearm', '20 G', '21T14:30', '24T16:00', 'Jaana Ilves', 'Ward 4B'],
  ].map(([typeId, site, size, inserted, removed, by, ward], index) => ({
    id: `NUR-SEED-ICU-${index + 1}`, kind: 'device', patientId: 'DEMO-2048', encounterId: 'current', ward, typeId, site, size, insertedAt: `2026-11-${inserted}:00+02:00`,
    checklist: deviceType(typeId).checklist, checks: [], removedAt: `2026-11-${removed}:00+02:00`, removalReason: 'No longer needed', removedBy: by, by, status: 'Removed', version: 2,
  })),
  ...[
    // Intake comes from the seeded pump entries of the infusions and the feed; these are the outputs.
    ['18T07:00', 'out', 'Urine', 260], ['18T15:00', 'out', 'Urine', 290], ['18T23:00', 'out', 'Urine', 420], ['18T23:00', 'out', 'Gastric aspirate', 150],
    ['19T07:00', 'out', 'Urine', 520], ['19T07:00', 'out', 'Gastric aspirate', 180], ['19T15:00', 'out', 'Urine', 610], ['19T23:00', 'out', 'Urine', 700],
    ['20T07:00', 'out', 'Urine', 640], ['20T15:00', 'out', 'Urine', 720], ['20T15:00', 'out', 'Stool', 150], ['20T23:00', 'out', 'Urine', 680], ['21T07:00', 'out', 'Urine', 590],
  ].map(([clock, direction, route, volume], index) => ({ id: `NUR-SEED-ICU-F${index + 1}`, kind: 'fluid', patientId: 'DEMO-2048', encounterId: 'current', direction, route, volume, time: `2026-11-${clock}:00+02:00`, note: 'Shift total', by: 'Piret Nõmm', status: 'Recorded' })),
];
