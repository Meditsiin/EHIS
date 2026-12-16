// r4 Scores, scales and calculators: the built-in catalogue, the generic calculation and the format of scores added by administrators.
// Shared by the browser (score dialog, configuration) and the API (validation). Values are keyed by item id:
// a choice item stores the index of the chosen option, a check item a boolean, a number item a number.
import { ageOn } from './adt.js';
import { configuredTests, tests, vitalSigns, drugAtc, isCurrentMedication } from './model.js';
import { scoreFormula } from './score-formula.js';
import { nursingAssessments } from './history-sections.js';

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const yesNo = points => [[0, 'No'], [points, 'Yes']];
const ranges = (labels, points) => labels.map((label, index) => [points[index], label]);
const scale = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => [from + index, String(from + index)]);
const choice = (id, label, options) => ({ id, label, options });
const check = (id, label, points = 1) => ({ id, label, points });
const number = (id, label, unit, min, max, step = 1) => ({ id, label, unit, min, max, step });
const labNumber = (testId, label, unit, min, max, step) => ({ ...number(testId, label, unit, min, max, step), binding: 'lab:' + testId });
const bilirubin = labNumber('bilirubin', 'Total bilirubin', 'µmol/L', 0.1, 2000, 0.1);
const inr = labNumber('inr', 'INR', '', 0.1, 30, 0.01);
const ageIndex = (patient, limits) => { const age = patient?.dob ? ageOn(patient.dob) : patient?.age; return Number.isFinite(age) ? limits.filter(limit => age >= limit).length : undefined; };
const female = patient => patient?.sex === 'Female';

const frequency = [[0, 'Never'], [1, 'Less than monthly'], [2, 'Monthly'], [3, 'Weekly'], [4, 'Daily or almost daily']];
const harm = [[0, 'No'], [2, 'Yes, but not in the last year'], [4, 'Yes, during the last year']];
const dozing = [[0, 'Would never doze'], [1, 'Slight chance of dozing'], [2, 'Moderate chance of dozing'], [3, 'High chance of dozing']];
const problems = [[1, 'No problems'], [2, 'Slight problems'], [3, 'Moderate problems'], [4, 'Severe problems'], [5, 'Unable or extreme problems']];

// Use the same editable expressions for the built-ins and their local versions.
const childPugh = `bili = if(bilirubin < 34.2, 1, if(bilirubin <= 51.3, 2, 3))
alb = if(albumin > 35, 1, if(albumin >= 28, 2, 3))
coag = if(inr < 1.7, 1, if(inr <= 2.3, 2, 3))
bili + alb + coag + ascites + encephalopathy`;

// OPTN 2016 uses mg/dL and adjusts the rounded initial MELD for sodium.
const meldNa = `cr = if(index_dialysis, 4, min(4, max(1, creatinine / 88.4)))
bili = max(1, bilirubin / 17.1)
initial = round(9.57 * ln(cr) + 3.78 * ln(bili) + 11.2 * ln(max(1, inr)) + 6.43)
deficit = 137 - min(137, max(125, sodium))
if(initial <= 11, initial, min(40, round(initial + 1.32 * deficit - 0.033 * initial * deficit)))`;

// Published scores. `bands` are [lowest total, label, tone]; the last band whose lowest total is reached applies.
export const builtInScores = [
  { id: 'naranjo', label: 'Naranjo adverse drug reaction probability scale', short: 'Naranjo', group: 'Medication safety', reference: 'https://www.ncbi.nlm.nih.gov/books/NBK548069/', note: 'Assess one suspected drug at a time using documented observations. This estimates drug causality, not allergy or severity. Use “Do not know” when re-exposure, placebo testing or drug levels were not assessed; never perform these procedures just to complete the score.', items: [
    ['Conclusive published reports support this drug–reaction link', 1, 0],
    ['Symptoms began after administration of this drug', 2, -1],
    ['Symptoms eased after withdrawal or a specific antagonist', 1, 0],
    ['A repeat exposure reproduced the reaction', 2, -1],
    ['Another cause could independently explain the reaction', -1, 2],
    ['A placebo exposure reproduced the reaction', -1, 1],
    ['Body-fluid testing found a toxic drug concentration', 1, 0],
    ['Greater dosing worsened symptoms or dose reduction improved them', 1, 0],
    ['Earlier exposure to this or a similar drug caused comparable symptoms', 1, 0],
    ['Objective findings confirm that the reaction occurred', 1, 0],
  ].map(([label, yes, no], index) => choice('q' + (index + 1), label, [[yes, 'Yes'], [no, 'No'], [0, 'Do not know']])), bands: [[-4, 'Doubtful', 'neutral'], [1, 'Possible', 'neutral'], [5, 'Probable', 'neutral'], [9, 'Definite', 'neutral']] },
  // Kroenke et al. 2001: scoring only; this demo wording/translation is not a validated instrument form.
  { id: 'phq9', label: 'Depression symptom questionnaire (PHQ-9 demo)', short: 'PHQ-9', group: 'Psychiatry', reference: 'https://onlinelibrary.wiley.com/doi/full/10.1046/j.1525-1497.2001.016009606.x', note: 'Review symptoms over the last two weeks. Demo wording and translation; this score does not diagnose depression or predict suicide.', items: ['Reduced interest or pleasure', 'Depressed mood', 'Sleep disturbance', 'Low energy', 'Appetite change', 'Negative feelings about oneself', 'Difficulty concentrating', 'Psychomotor change', 'Thoughts of death or self-harm'].map((label, index) => choice('q' + (index + 1), label, [[0, 'Not at all'], [1, 'Several days'], [2, 'More than half the days'], [3, 'Nearly every day']])), bands: [[0, 'Minimal symptoms', 'neutral'], [5, 'Mild symptoms', 'neutral'], [10, 'Moderate symptoms', 'amber'], [15, 'Moderately severe symptoms', 'amber'], [20, 'Severe symptoms', 'amber']] },

  { id: 'nrs2002', label: 'Nutritional Risk Screening 2002', short: 'NRS-2002', group: 'Nursing', reference: 'https://www.espen.org/documents/Screening.pdf', note: 'Grade nutritional impairment and disease severity using the NRS-2002 criteria. Age 70 or older adds one point; a total of 3 or more indicates nutritional risk.', prefill: patient => ({ age: ageIndex(patient, [70]), ...(patient.weightKg && patient.heightCm ? { bmi: Math.round(patient.weightKg / (patient.heightCm / 100) ** 2 * 10) / 10 } : {}) }), items: [
    { ...number('bmi', 'Body mass index (for review)', 'kg/m²', 5, 100, 0.1), optional: true },
    choice('nutrition', 'Nutritional impairment', [[0, 'None'], [1, 'Mild'], [2, 'Moderate'], [3, 'Severe']]),
    choice('disease', 'Disease severity affecting nutrition', [[0, 'None'], [1, 'Mild'], [2, 'Moderate'], [3, 'Severe']]),
    choice('age', 'Age 70 or older', yesNo(1)),
  ], bands: [[0, 'Below nutritional risk threshold', 'teal'], [3, 'Nutritional risk', 'red']] },
  { id: 'camicu', label: 'Confusion Assessment Method for the ICU', short: 'CAM-ICU', group: 'Intensive care', reference: 'https://www.icudelirium.org/medical-professionals/delirium/monitoring-delirium-in-the-icu', note: 'Assess acute change and inattention, then altered consciousness or disorganised thinking. RASS -4 or -5 means the patient cannot be assessed.', items: [
    choice('acute', 'Acute mental status change or fluctuating course', yesNo(1)),
    choice('inattention', 'Inattention present', yesNo(1)),
    choice('rass', 'Current RASS', scale(-5, 4)),
    choice('thinking', 'Disorganised thinking present', yesNo(1)),
  ], formula: 'if(rass < -3, -1, acute && inattention && (rass != 0 || thinking))', format: '{band}', bands: [[-1, 'Unable to assess', 'neutral'], [0, 'CAM-ICU negative', 'teal'], [1, 'CAM-ICU positive', 'red']] },
  // 4AT (MacLullich et al.): rapid delirium screen for ward patients; demo wording, not the official test form.
  { id: 'fourat', label: '4AT rapid assessment test for delirium', short: '4AT', group: 'Nursing', quickTotal: true, reference: 'https://www.the4at.com/', note: 'Screen for delirium and cognitive impairment. Score each item by observation and short questions; 4 or more suggests possible delirium. Demo wording; use the official 4AT form.', items: [
    choice('alertness', 'Alertness', [[0, 'Normal, or mild sleepiness under 10 seconds after waking'], [4, 'Clearly abnormal']]),
    choice('amt4', 'AMT4: age, date of birth, place, current year', [[0, 'No mistakes'], [1, '1 mistake'], [2, '2 or more mistakes, or untestable']]),
    choice('attention', 'Attention: months of the year backwards', [[0, '7 months or more correctly'], [1, 'Starts but under 7 months, or refuses'], [2, 'Untestable: cannot start because unwell, drowsy or inattentive']]),
    choice('acute', 'Acute change or fluctuating course', [[0, 'No'], [4, 'Yes']]),
  ], bands: [[0, 'Delirium or severe cognitive impairment unlikely', 'teal'], [1, 'Possible cognitive impairment', 'amber'], [4, 'Possible delirium', 'red']] },
  { id: 'gcs', label: 'Glasgow Coma Scale', short: 'GCS', group: 'Neurology', items: [
    choice('eye', 'Eye opening', [[4, 'Spontaneous'], [3, 'To sound'], [2, 'To pressure'], [1, 'None']]),
    choice('verbal', 'Verbal response', [[5, 'Oriented'], [4, 'Confused'], [3, 'Words'], [2, 'Sounds'], [1, 'None']]),
    choice('motor', 'Motor response', [[6, 'Obeys commands'], [5, 'Localising'], [4, 'Normal flexion'], [3, 'Abnormal flexion'], [2, 'Extension'], [1, 'None']]),
  ], bands: [[3, 'Severe', 'red'], [9, 'Moderate', 'amber'], [13, 'Mild', 'teal']] },
  { id: 'rass', label: 'Richmond Agitation-Sedation Scale', short: 'RASS', group: 'Intensive care', signed: true, items: [
    choice('level', 'Level', [[4, '+4 Combative'], [3, '+3 Very agitated'], [2, '+2 Agitated'], [1, '+1 Restless'], [0, '0 Alert and calm'], [-1, '-1 Drowsy'], [-2, '-2 Light sedation'], [-3, '-3 Moderate sedation'], [-4, '-4 Deep sedation'], [-5, '-5 Unarousable']]),
  ], bands: [[-5, 'Deep sedation', 'red'], [-3, 'Sedated', 'amber'], [0, 'Alert and calm', 'teal'], [1, 'Agitated', 'amber'], [3, 'Very agitated or combative', 'red']] },
  { id: 'braden', label: 'Braden scale', short: 'Braden', group: 'Nursing', quickTotal: true, items: [
    choice('sensory', 'Sensory perception', [[1, 'Completely limited'], [2, 'Very limited'], [3, 'Slightly limited'], [4, 'No impairment']]),
    choice('moisture', 'Moisture', [[1, 'Constantly moist'], [2, 'Very moist'], [3, 'Occasionally moist'], [4, 'Rarely moist']]),
    choice('activity', 'Activity', [[1, 'Bedfast'], [2, 'Chairfast'], [3, 'Walks occasionally'], [4, 'Walks frequently']]),
    choice('mobility', 'Mobility', [[1, 'Completely immobile'], [2, 'Very limited'], [3, 'Slightly limited'], [4, 'No limitation']]),
    choice('nutrition', 'Nutrition', [[1, 'Very poor'], [2, 'Probably inadequate'], [3, 'Adequate'], [4, 'Excellent']]),
    choice('friction', 'Friction and shear', [[1, 'Problem'], [2, 'Potential problem'], [3, 'No apparent problem']]),
  ], bands: [[6, 'Very high risk', 'red'], [10, 'High risk', 'red'], [13, 'Moderate risk', 'amber'], [15, 'Mild risk', 'amber'], [19, 'No risk', 'teal']] },
  { id: 'morse', label: 'Morse Fall Scale', short: 'Morse', group: 'Nursing', items: [
    choice('history', 'History of falling (3 months)', yesNo(25)),
    choice('secondary', 'Secondary diagnosis', yesNo(15)),
    choice('aid', 'Ambulatory aid', [[0, 'None, bed rest or nurse assistance'], [15, 'Crutches, cane or walker'], [30, 'Clutches furniture']]),
    choice('iv', 'Intravenous therapy or saline lock', yesNo(20)),
    choice('gait', 'Gait', [[0, 'Normal, bed rest or wheelchair'], [10, 'Weak'], [20, 'Impaired']]),
    choice('mental', 'Mental status', [[0, 'Oriented to own ability'], [15, 'Overestimates or forgets limitations']]),
  ], bands: [[0, 'Low risk', 'teal'], [25, 'Moderate risk', 'amber'], [45, 'High risk', 'red']] },
  { id: 'news2', label: 'National Early Warning Score 2', short: 'NEWS2', group: 'Observations', reference: 'https://www.rcp.ac.uk/resources/national-early-warning-score-news-2/', note: 'Royal College of Physicians, NEWS2 (2017). Rule-based scoring, not a probability prediction. No local calibration is provided; this demo translation has not been approved by the RCP.', items: [
    choice('rr', 'Respiratory rate (/min)', ranges(['≤ 8', '9–11', '12–20', '21–24', '≥ 25'], [3, 1, 0, 2, 3])),
    choice('spo2', 'SpO₂ scale 1 (%)', ranges(['≤ 91', '92–93', '94–95', '≥ 96'], [3, 2, 1, 0])),
    choice('oxygen', 'Air or oxygen', [[0, 'Air'], [2, 'Oxygen']]),
    choice('sbp', 'Systolic blood pressure (mmHg)', ranges(['≤ 90', '91–100', '101–110', '111–219', '≥ 220'], [3, 2, 1, 0, 3])),
    choice('pulse', 'Pulse (/min)', ranges(['≤ 40', '41–50', '51–90', '91–110', '111–130', '≥ 131'], [3, 1, 0, 1, 2, 3])),
    choice('consciousness', 'Consciousness', [[0, 'Alert'], [3, 'New confusion, voice, pain or unresponsive']]),
    choice('temp', 'Temperature (°C)', ranges(['≤ 35.0', '35.1–36.0', '36.1–38.0', '38.1–39.0', '≥ 39.1'], [3, 1, 0, 1, 2])),
  ], bands: [[0, 'Low', 'teal'], [5, 'Medium', 'amber'], [7, 'High', 'red']] },
  { id: 'sofa', label: 'Sequential Organ Failure Assessment', short: 'SOFA', group: 'Intensive care', items: [
    choice('respiration', 'Respiration: PaO₂/FiO₂ (mmHg)', [[0, '≥ 400'], [1, '< 400'], [2, '< 300'], [3, '< 200 with respiratory support'], [4, '< 100 with respiratory support']]),
    choice('coagulation', 'Coagulation: platelets (×10⁹/L)', ranges(['≥ 150', '< 150', '< 100', '< 50', '< 20'], [0, 1, 2, 3, 4])),
    choice('liver', 'Liver: bilirubin (µmol/L)', ranges(['< 20', '20–32', '33–101', '102–204', '> 204'], [0, 1, 2, 3, 4])),
    choice('cardiovascular', 'Cardiovascular (doses in µg/kg/min)', [[0, 'MAP ≥ 70 mmHg'], [1, 'MAP < 70 mmHg'], [2, 'Dopamine ≤ 5 or dobutamine (any dose)'], [3, 'Dopamine > 5, adrenaline ≤ 0.1 or noradrenaline ≤ 0.1'], [4, 'Dopamine > 15, adrenaline > 0.1 or noradrenaline > 0.1']]),
    choice('cns', 'Central nervous system: GCS', ranges(['15', '13–14', '10–12', '6–9', '< 6'], [0, 1, 2, 3, 4])),
    choice('renal', 'Renal: creatinine (µmol/L) or urine output', [[0, '< 110'], [1, '110–170'], [2, '171–299'], [3, '300–440 or urine < 500 mL/day'], [4, '> 440 or urine < 200 mL/day']]),
  ], bands: [] },
  { id: 'qsofa', label: 'Quick SOFA', short: 'qSOFA', group: 'Intensive care', items: [
    check('rr', 'Respiratory rate ≥ 22/min'), check('mentation', 'Altered mentation (GCS < 15)'), check('sbp', 'Systolic blood pressure ≤ 100 mmHg'),
  ], bands: [[0, 'Low risk', 'teal'], [2, 'High risk of poor outcome', 'red']] },
  { id: 'tiss28', label: 'Therapeutic Intervention Scoring System 28', short: 'TISS-28', group: 'Intensive care', items: [
    check('monitoring', 'Standard monitoring (hourly vital signs, fluid balance)', 5), check('laboratory', 'Laboratory investigations', 1), check('single', 'Single medication', 2),
    check('multipleIv', 'Multiple intravenous medications', 3), check('dressing', 'Routine dressing changes', 1), check('frequentDressing', 'Frequent dressing changes', 1), check('drains', 'Care of drains', 3),
    check('ventilation', 'Mechanical ventilation', 5), check('support', 'Supplementary ventilatory support', 2), check('airway', 'Care of artificial airway', 1), check('lung', 'Treatment to improve lung function', 1),
    check('vasoactive', 'Single vasoactive medication', 3), check('multipleVasoactive', 'Multiple vasoactive medications', 4), check('fluid', 'Intravenous replacement of large fluid losses', 4),
    check('arterial', 'Peripheral arterial catheter', 5), check('pulmonary', 'Pulmonary artery catheter', 8), check('cvc', 'Central venous line', 2), check('cpr', 'Cardiopulmonary resuscitation in the past 24 hours', 3),
    check('dialysis', 'Haemofiltration or dialysis', 3), check('urine', 'Quantitative urine output measurement', 2), check('diuresis', 'Active diuresis', 3), check('icp', 'Intracranial pressure measurement', 4),
    check('acidosis', 'Treatment of complicated metabolic acidosis or alkalosis', 4), check('parenteral', 'Intravenous hyperalimentation', 3), check('enteral', 'Enteral feeding', 2),
    check('specific', 'Single specific intervention in the ICU', 3), check('multipleSpecific', 'Multiple specific interventions in the ICU', 5), check('outside', 'Specific interventions outside the ICU', 5),
  ], bands: [[0, 'Class I', 'teal'], [10, 'Class II', 'teal'], [20, 'Class III', 'amber'], [40, 'Class IV', 'red']] },
  { id: 'cha2ds2vasc', label: 'CHA₂DS₂-VASc', short: 'CHA₂DS₂-VASc', group: 'Cardiology', note: 'Female sex alone does not count towards the risk band.', items: [
    check('chf', 'Congestive heart failure'), check('hypertension', 'Hypertension'),
    choice('age', 'Age', [[0, '< 65 years'], [1, '65–74 years'], [2, '≥ 75 years']]),
    check('diabetes', 'Diabetes mellitus'), check('stroke', 'Stroke, TIA or thromboembolism', 2), check('vascular', 'Vascular disease (myocardial infarction, peripheral artery disease, aortic plaque)'),
    choice('sex', 'Sex', [[0, 'Male'], [1, 'Female']]),
  ], bandFormula: 'total - sex', bands: [[0, 'Low risk', 'teal'], [1, 'Consider anticoagulation', 'amber'], [2, 'Anticoagulation recommended', 'red']],
  prefill: patient => ({ age: ageIndex(patient, [65, 75]), sex: patient?.sex ? (female(patient) ? 1 : 0) : undefined }) },
  { id: 'hasbled', label: 'HAS-BLED', short: 'HAS-BLED', group: 'Cardiology', items: [
    check('hypertension', 'Hypertension (uncontrolled, systolic > 160 mmHg)'), check('renal', 'Abnormal renal function'), check('liver', 'Abnormal liver function'), check('stroke', 'Stroke'),
    check('bleeding', 'Bleeding history or predisposition'), check('inr', 'Labile INR'), check('elderly', 'Elderly (> 65 years)'),
    check('drugs', 'Drugs predisposing to bleeding (antiplatelets, NSAIDs)'), check('alcohol', 'Alcohol use (≥ 8 drinks a week)'),
  ], bands: [[0, 'Low risk', 'teal'], [1, 'Moderate risk', 'amber'], [3, 'High risk', 'red']], prefill: patient => ({ elderly: patient?.dob ? ageOn(patient.dob) > 65 : undefined }) },
  { id: 'grace', label: 'GRACE (in-hospital mortality)', short: 'GRACE', group: 'Cardiology', items: [
    choice('age', 'Age (years)', ranges(['< 30', '30–39', '40–49', '50–59', '60–69', '70–79', '80–89', '≥ 90'], [0, 8, 25, 41, 58, 75, 91, 100])),
    choice('hr', 'Heart rate (/min)', ranges(['< 50', '50–69', '70–89', '90–109', '110–149', '150–199', '≥ 200'], [0, 3, 9, 15, 24, 38, 46])),
    choice('sbp', 'Systolic blood pressure (mmHg)', ranges(['< 80', '80–99', '100–119', '120–139', '140–159', '160–199', '≥ 200'], [58, 53, 43, 34, 24, 10, 0])),
    choice('creatinine', 'Creatinine (µmol/L)', ranges(['0–34', '35–70', '71–105', '106–140', '141–176', '177–353', '≥ 354'], [1, 4, 7, 10, 13, 21, 28])),
    choice('killip', 'Killip class', [[0, 'I · No heart failure'], [20, 'II · Rales or jugular venous distension'], [39, 'III · Pulmonary oedema'], [59, 'IV · Cardiogenic shock']]),
    check('arrest', 'Cardiac arrest at admission', 39), check('st', 'ST-segment deviation', 28), check('enzymes', 'Elevated cardiac enzymes', 14),
  ], bands: [[0, 'Low risk (in-hospital death < 1%)', 'teal'], [109, 'Intermediate risk (1–3%)', 'amber'], [141, 'High risk (> 3%)', 'red']],
  prefill: patient => ({ age: ageIndex(patient, [30, 40, 50, 60, 70, 80, 90]) }) },
  { id: 'crusade', label: 'CRUSADE bleeding score', short: 'CRUSADE', group: 'Cardiology', items: [
    choice('haematocrit', 'Baseline haematocrit (%)', ranges(['< 31', '31–33.9', '34–36.9', '37–39.9', '≥ 40'], [9, 7, 3, 2, 0])),
    choice('clearance', 'Creatinine clearance (mL/min)', ranges(['≤ 15', '> 15–30', '> 30–60', '> 60–90', '> 90–120', '> 120'], [39, 35, 28, 17, 7, 0])),
    choice('hr', 'Heart rate (/min)', ranges(['≤ 70', '71–80', '81–90', '91–100', '101–110', '111–120', '≥ 121'], [0, 1, 3, 6, 8, 10, 11])),
    choice('sex', 'Sex', [[0, 'Male'], [8, 'Female']]),
    check('heartFailure', 'Signs of heart failure at presentation', 7), check('vascular', 'Prior vascular disease', 6), check('diabetes', 'Diabetes mellitus', 6),
    choice('sbp', 'Systolic blood pressure (mmHg)', ranges(['≤ 90', '91–100', '101–120', '121–180', '181–200', '≥ 201'], [10, 8, 5, 1, 3, 5])),
  ], bands: [[0, 'Very low bleeding risk', 'teal'], [21, 'Low bleeding risk', 'teal'], [31, 'Moderate bleeding risk', 'amber'], [41, 'High bleeding risk', 'red'], [51, 'Very high bleeding risk', 'red']],
  prefill: patient => ({ sex: patient?.sex ? (female(patient) ? 1 : 0) : undefined }) },
  { id: 'nyha', label: 'NYHA functional classification', short: 'NYHA', group: 'Cardiology', items: [
    choice('class', 'Class', [[1, 'I · No limitation of physical activity'], [2, 'II · Slight limitation; ordinary activity causes symptoms'], [3, 'III · Marked limitation; less than ordinary activity causes symptoms'], [4, 'IV · Symptoms at rest']]),
  ], bands: [[1, 'Class I', 'teal'], [2, 'Class II', 'amber'], [3, 'Class III', 'red'], [4, 'Class IV', 'red']] },
  { id: 'childpugh', label: 'Child-Pugh score for cirrhosis', short: 'Child-Pugh', group: 'Hepatology',
    reference: 'https://sps.nhs.uk/articles/calculating-and-using-the-child-pugh-score/',
    note: 'Use the standard bilirubin thresholds for cirrhosis. Check the sample dates and assess ascites and hepatic encephalopathy.',
    items: [
      bilirubin, labNumber('albumin', 'Albumin', 'g/L', 0.1, 100, 0.1), inr,
      choice('ascites', 'Ascites', [[1, 'None'], [2, 'Mild'], [3, 'Moderate or severe']]),
      choice('encephalopathy', 'Hepatic encephalopathy', [[1, 'None'], [2, 'Grade I–II'], [3, 'Grade III–IV']]),
    ], formula: childPugh, bands: [[5, 'Class A', 'teal'], [7, 'Class B', 'amber'], [10, 'Class C', 'red']] },
  { id: 'meldna', label: 'MELD-Na score for end-stage liver disease', short: 'MELD-Na', group: 'Hepatology',
    reference: 'https://optn.transplant.hrsa.gov/media/1575/policynotice_20151101.pdf#page=4',
    note: 'Historical OPTN formula (2016) for ages 12 and over. Use labs from the same assessment. The score ranges from 6 to 40. Current US transplant allocation uses MELD 3.0.',
    items: [
      bilirubin, inr, labNumber('creatinine', 'Creatinine', 'µmol/L', 0.1, 5000, 0.1), labNumber('sodium', 'Sodium', 'mmol/L', 50, 250, 0.1),
      choice('dialysis', 'At least 2 dialysis sessions or 24 hours of continuous venovenous haemodialysis (CVVHD) in the past 7 days', yesNo(0)),
    ], formula: meldNa, bands: [] },
  { id: 'wells', label: 'Wells score for pulmonary embolism', short: 'Wells PE', group: 'Emergency', items: [
    check('dvt', 'Clinical signs of deep vein thrombosis', 3), check('likely', 'Pulmonary embolism is the most likely diagnosis', 3), check('hr', 'Heart rate > 100/min', 1.5),
    check('immobile', 'Immobilisation ≥ 3 days or surgery in the previous 4 weeks', 1.5), check('previous', 'Previous DVT or pulmonary embolism', 1.5), check('haemoptysis', 'Haemoptysis', 1),
    check('malignancy', 'Malignancy (treated within 6 months or palliative)', 1),
  ], bands: [[0, 'Low probability', 'teal'], [2, 'Moderate probability', 'amber'], [6.5, 'High probability', 'red']] },
  { id: 'curb65', label: 'CURB-65', short: 'CURB-65', group: 'Emergency', items: [
    check('confusion', 'Confusion'), check('urea', 'Urea > 7 mmol/L'), check('rr', 'Respiratory rate ≥ 30/min'), check('bp', 'Systolic < 90 or diastolic ≤ 60 mmHg'), check('age', 'Age ≥ 65 years'),
  ], bands: [[0, 'Low risk', 'teal'], [2, 'Moderate risk', 'amber'], [3, 'High risk', 'red']], prefill: patient => ({ age: patient?.dob ? ageOn(patient.dob) >= 65 : undefined }) },
  { id: 'bmi', label: 'Body mass index', short: 'BMI', group: 'Calculators', unit: 'kg/m²', items: [number('weight', 'Weight', 'kg', 0.5, 400, 0.1), number('height', 'Height', 'cm', 30, 250, 0.5)],
    formula: 'round(weight / pow(height / 100, 2) * 10) / 10',
    bands: [[0, 'Underweight', 'amber'], [18.5, 'Normal weight', 'teal'], [25, 'Overweight', 'amber'], [30, 'Obesity', 'red']], prefill: patient => ({ weight: patient?.weightKg, height: patient?.heightCm }) },
  { id: 'bsa', label: 'Body surface area (Mosteller)', short: 'BSA', group: 'Calculators', unit: 'm²', items: [number('weight', 'Weight', 'kg', 0.5, 400, 0.1), number('height', 'Height', 'cm', 30, 250, 0.5)],
    formula: 'round(sqrt(weight * height / 3600) * 100) / 100', bands: [], prefill: patient => ({ weight: patient?.weightKg, height: patient?.heightCm }) },
  { id: 'apgar', label: 'Apgar score', short: 'Apgar', group: 'Paediatrics', items: [
    choice('appearance', 'Appearance (skin colour)', [[0, 'Blue or pale all over'], [1, 'Blue extremities, pink body'], [2, 'Pink all over']]),
    choice('pulse', 'Pulse', [[0, 'Absent'], [1, '< 100/min'], [2, '≥ 100/min']]),
    choice('grimace', 'Grimace (reflex irritability)', [[0, 'No response'], [1, 'Grimace'], [2, 'Cry or active withdrawal']]),
    choice('activity', 'Activity (muscle tone)', [[0, 'Limp'], [1, 'Some flexion'], [2, 'Active motion']]),
    choice('respiration', 'Respiration', [[0, 'Absent'], [1, 'Slow or irregular, weak cry'], [2, 'Good, crying']]),
  ], bands: [[0, 'Low', 'red'], [4, 'Moderately abnormal', 'amber'], [7, 'Reassuring', 'teal']] },
  { id: 'nrs', label: 'Numeric pain rating scale', short: 'NRS', group: 'Pain', items: [choice('pain', 'Pain intensity (0 = no pain, 10 = worst imaginable)', scale(0, 10))],
    bands: [[0, 'No pain', 'teal'], [1, 'Mild pain', 'teal'], [4, 'Moderate pain', 'amber'], [7, 'Severe pain', 'red']] },
  { id: 'vas', label: 'Visual analogue scale for pain', short: 'VAS', group: 'Pain', unit: 'mm', items: [number('vas', 'Distance from the “no pain” end of a 100 mm line', 'mm', 0, 100)], formula: 'vas',
    bands: [[0, 'No pain', 'teal'], [5, 'Mild pain', 'teal'], [45, 'Moderate pain', 'amber'], [75, 'Severe pain', 'red']] },
  { id: 'guss', label: 'Gugging Swallowing Screen', short: 'GUSS', group: 'Neurology', note: 'Enter the points of each subtest from the GUSS form.', items: [
    choice('indirect', 'Indirect swallowing test', scale(0, 5)), choice('semisolid', 'Semisolid swallowing', scale(0, 5)), choice('liquid', 'Liquid swallowing', scale(0, 5)), choice('solid', 'Solid swallowing', scale(0, 5)),
  ], bands: [[0, 'Severe dysphagia, high aspiration risk', 'red'], [10, 'Moderate dysphagia, aspiration risk', 'amber'], [15, 'Slight dysphagia, low aspiration risk', 'amber'], [20, 'No or slight dysphagia', 'teal']] },
  { id: 'audit', label: 'Alcohol Use Disorders Identification Test', short: 'AUDIT', group: 'Questionnaires', items: [
    choice('q1', 'How often do you have a drink containing alcohol?', [[0, 'Never'], [1, 'Monthly or less'], [2, '2–4 times a month'], [3, '2–3 times a week'], [4, '4 or more times a week']]),
    choice('q2', 'How many drinks containing alcohol do you have on a typical day when you are drinking?', [[0, '1 or 2'], [1, '3 or 4'], [2, '5 or 6'], [3, '7 to 9'], [4, '10 or more']]),
    choice('q3', 'How often do you have six or more drinks on one occasion?', frequency),
    choice('q4', 'How often during the last year have you found that you were not able to stop drinking once you had started?', frequency),
    choice('q5', 'How often during the last year have you failed to do what was normally expected of you because of drinking?', frequency),
    choice('q6', 'How often during the last year have you needed a first drink in the morning to get yourself going after a heavy drinking session?', frequency),
    choice('q7', 'How often during the last year have you had a feeling of guilt or remorse after drinking?', frequency),
    choice('q8', 'How often during the last year have you been unable to remember what happened the night before because you had been drinking?', frequency),
    choice('q9', 'Have you or someone else been injured as a result of your drinking?', harm),
    choice('q10', 'Has a relative, friend, doctor or other health worker been concerned about your drinking or suggested you cut down?', harm),
  ], bands: [[0, 'Low risk', 'teal'], [8, 'Hazardous drinking', 'amber'], [16, 'Harmful drinking', 'red'], [20, 'Possible dependence', 'red']] },
  { id: 'ess', label: 'Epworth Sleepiness Scale', short: 'ESS', group: 'Questionnaires', items: [
    choice('reading', 'Sitting and reading', dozing), choice('tv', 'Watching TV', dozing), choice('public', 'Sitting inactive in a public place', dozing),
    choice('passenger', 'As a passenger in a car for an hour without a break', dozing), choice('afternoon', 'Lying down to rest in the afternoon', dozing),
    choice('talking', 'Sitting and talking to someone', dozing), choice('lunch', 'Sitting quietly after lunch without alcohol', dozing), choice('traffic', 'In a car, while stopped for a few minutes in traffic', dozing),
  ], bands: [[0, 'Normal daytime sleepiness', 'teal'], [11, 'Mild excessive daytime sleepiness', 'amber'], [13, 'Moderate excessive daytime sleepiness', 'amber'], [16, 'Severe excessive daytime sleepiness', 'red']] },
  { id: 'basfi', label: 'Bath Ankylosing Spondylitis Functional Index', short: 'BASFI', group: 'Questionnaires', note: '0 = easy, 10 = impossible. The index is the mean of the ten answers.', items: [
    ['socks', 'Putting on socks or tights without help or aids'], ['pen', 'Bending forward to pick up a pen from the floor without an aid'], ['shelf', 'Reaching up to a high shelf without help or aids'],
    ['chair', 'Getting up from an armless chair without using hands or other help'], ['floor', 'Getting up off the floor from lying on the back without help'], ['standing', 'Standing unsupported for 10 minutes without discomfort'],
    ['steps', 'Climbing 12–15 steps without a handrail or walking aid'], ['shoulder', 'Looking over the shoulder without turning the body'],
    ['demanding', 'Doing physically demanding activities (physiotherapy exercises, gardening, sports)'], ['day', 'Doing a full day’s activities at home or at work'],
  ].map(([id, label]) => number(id, label, '', 0, 10, 0.1)), formula: 'round(socks + pen + shelf + chair + floor + standing + steps + shoulder + demanding + day) / 10', bands: [] },
  { id: 'eq5d', label: 'EQ-5D-5L health profile', short: 'EQ-5D-5L', group: 'Questionnaires', note: 'The result is the five-digit health state and the EQ VAS; no national value set is applied in this demo.', items: [
    choice('mobility', 'Mobility', problems), choice('selfCare', 'Self-care', problems), choice('activities', 'Usual activities', problems),
    choice('pain', 'Pain or discomfort', problems), choice('anxiety', 'Anxiety or depression', problems), number('vas', 'EQ VAS (0 = worst, 100 = best health)', '', 0, 100),
  ], formula: 'vas', format: '{mobility}{selfCare}{activities}{pain}{anxiety} · VAS {vas}', bands: [] },
  { id: 'ecog', label: 'ECOG performance status', short: 'ECOG', group: 'Oncology', items: [
    choice('status', 'Performance status', [[0, '0 · Fully active'], [1, '1 · Restricted in strenuous activity, ambulatory'], [2, '2 · Ambulatory and capable of self-care, unable to work'], [3, '3 · Limited self-care, in bed or chair more than half of waking hours'], [4, '4 · Completely disabled'], [5, '5 · Dead']]),
  ], bands: [] },
  { id: 'karnofsky', label: 'Karnofsky performance status', short: 'Karnofsky', group: 'Oncology', unit: '%', items: [
    choice('status', 'Performance status', [[100, '100 · Normal, no complaints'], [90, '90 · Normal activity, minor symptoms'], [80, '80 · Normal activity with effort, some symptoms'], [70, '70 · Cares for self, unable to work'], [60, '60 · Requires occasional assistance'], [50, '50 · Requires considerable assistance and frequent care'], [40, '40 · Disabled, requires special care'], [30, '30 · Severely disabled, hospitalisation indicated'], [20, '20 · Very sick, active supportive treatment needed'], [10, '10 · Moribund'], [0, '0 · Dead']]),
  ], bands: [[0, 'Unable to care for self', 'red'], [50, 'Unable to work, cares for most needs', 'amber'], [80, 'Able to carry on normal activity', 'teal']] },
  // SIM12 3P6: physiotherapy mobility measures. TUG (Podsiadlo & Richardson 1991): 13.5 s or more indicates fall risk in older adults.
  { id: 'tug', label: 'Timed Up and Go test', short: 'TUG', group: 'Physiotherapy', unit: 's', note: 'Rise from a chair, walk 3 m, turn, walk back and sit down at a usual pace with the usual walking aid.', items: [
    number('seconds', 'Time', 's', 1, 300, 0.1), choice('aid', 'Walking aid', [[0, 'None'], [0, 'Stick or crutches'], [0, 'Walking frame or rollator']]),
  ], formula: 'seconds', bands: [[0, 'Normal mobility', 'teal'], [13.5, 'Increased risk of falls', 'amber'], [30, 'Dependent in mobility', 'red']] },
  // Functional Ambulation Category (Holden et al. 1984): the level of help a patient needs to walk.
  { id: 'fac', label: 'Functional Ambulation Category', short: 'FAC', group: 'Physiotherapy', items: [
    choice('level', 'Mobility level', [[0, '0 · Cannot walk, or needs two helpers'], [1, '1 · Needs continuous support of one person'], [2, '2 · Needs intermittent help of one person'], [3, '3 · Needs supervision or verbal cues only'], [4, '4 · Walks independently on level ground'], [5, '5 · Walks independently everywhere, including stairs']]),
  ], bands: [[0, 'Needs physical assistance', 'red'], [3, 'Needs supervision', 'amber'], [4, 'Independent', 'teal']] },
  // SIM13 4P3: Medical Research Council muscle power grade (0–5) of the weakest key muscle group of each limb.
  { id: 'mrc', label: 'MRC muscle strength (four limbs)', short: 'MRC', group: 'Physiotherapy', note: 'Grade the weakest key muscle group of each limb. The total is 0–20.', items: [['rightArm', 'Right arm'], ['leftArm', 'Left arm'], ['rightLeg', 'Right leg'], ['leftLeg', 'Left leg']].map(([id, label]) => choice(id, label, [[0, '0 · No contraction'], [1, '1 · Flicker of contraction'], [2, '2 · Movement with gravity eliminated'], [3, '3 · Movement against gravity'], [4, '4 · Movement against some resistance'], [5, '5 · Normal power']])), bands: [] },
  // SIM13 3N9: NIH Stroke Scale for the stroke pathway and repeated neurological checks (trend under Scores). Demo wording.
  { id: 'nihss', label: 'NIH Stroke Scale', short: 'NIHSS', group: 'Neurology', reference: 'https://www.ninds.nih.gov/health-information/stroke/assess-and-treat/nih-stroke-scale', note: 'Score what the patient does at the first attempt. An item that cannot be tested (amputation, intubation) scores 0; explain it in the note. Demo wording; use the official form.', items: [
    choice('loc', '1a Level of consciousness', [[0, 'Alert'], [1, 'Not alert, arousable by minor stimulation'], [2, 'Not alert, needs repeated or strong stimulation'], [3, 'Unresponsive or reflex responses only']]),
    choice('questions', '1b Questions: month and age', [[0, 'Answers both correctly'], [1, 'Answers one correctly'], [2, 'Answers neither correctly']]),
    choice('commands', '1c Commands: open and close eyes, grip and release', [[0, 'Performs both correctly'], [1, 'Performs one correctly'], [2, 'Performs neither correctly']]),
    choice('gaze', '2 Best gaze', [[0, 'Normal'], [1, 'Partial gaze palsy'], [2, 'Forced deviation']]),
    choice('visual', '3 Visual fields', [[0, 'No visual loss'], [1, 'Partial hemianopia'], [2, 'Complete hemianopia'], [3, 'Bilateral hemianopia or blindness']]),
    choice('facial', '4 Facial palsy', [[0, 'Normal'], [1, 'Minor paralysis'], [2, 'Partial paralysis'], [3, 'Complete paralysis']]),
    ...[['armLeft', '5a Motor: left arm'], ['armRight', '5b Motor: right arm'], ['legLeft', '6a Motor: left leg'], ['legRight', '6b Motor: right leg']].map(([id, label]) => choice(id, label, [[0, 'No drift'], [1, 'Drift'], [2, 'Some effort against gravity'], [3, 'No effort against gravity'], [4, 'No movement'], [0, 'Untestable: amputation or joint fusion']])),
    choice('ataxia', '7 Limb ataxia', [[0, 'Absent'], [1, 'Present in one limb'], [2, 'Present in two limbs']]),
    choice('sensory', '8 Sensory', [[0, 'Normal'], [1, 'Mild to moderate loss'], [2, 'Severe or total loss']]),
    choice('language', '9 Best language', [[0, 'No aphasia'], [1, 'Mild to moderate aphasia'], [2, 'Severe aphasia'], [3, 'Mute or global aphasia']]),
    choice('dysarthria', '10 Dysarthria', [[0, 'Normal'], [1, 'Mild to moderate'], [2, 'Severe'], [0, 'Untestable: intubated or other barrier']]),
    choice('extinction', '11 Extinction and inattention', [[0, 'No abnormality'], [1, 'Inattention in one sensory modality'], [2, 'Profound hemi-inattention or in more than one modality']]),
  ], bands: [[0, 'No stroke symptoms', 'teal'], [1, 'Minor stroke', 'amber'], [5, 'Moderate stroke', 'red'], [16, 'Moderate to severe stroke', 'red'], [21, 'Severe stroke', 'red']] },
  // SIM13 2N14: timed checks of an arterial puncture site and the limb after angiography, PCI or thrombectomy.
  { id: 'puncture', label: 'Puncture site and limb check', short: 'Puncture check', group: 'Nursing', note: 'Check the site, the pulse below it, colour, warmth, sensation and movement of the limb. A large or growing haematoma, active bleeding or an absent pulse: press on the site and call the doctor.', items: [
    choice('site', 'Puncture site', [[0, 'Radial artery'], [0, 'Femoral artery'], [0, 'Other site']]),
    choice('bleeding', 'Bleeding', [[0, 'None'], [1, 'Oozing'], [3, 'Active bleeding']]),
    choice('haematoma', 'Haematoma', [[0, 'None'], [1, 'Small, under 5 cm'], [3, 'Large or growing']]),
    choice('pulse', 'Pulse below the site', [[0, 'Present'], [1, 'Weak'], [3, 'Absent']]),
    choice('limb', 'Colour and warmth of the limb', [[0, 'Normal'], [2, 'Pale, cool or cyanotic']]),
    choice('sensation', 'Sensation and movement', [[0, 'Normal'], [2, 'Numbness, tingling or weakness']]),
  ], bands: [[0, 'No complications', 'teal'], [1, 'Minor finding: check again sooner', 'amber'], [3, 'Call the doctor', 'red']] },
];

// The catalogue a hospital uses: built-in scores (minus the disabled ones) and the scores its administrators added.
export function scoreCatalogue(config = {}) {
  const local = new Map((config.custom || []).map(item => [item.id, item]));
  return [...builtInScores.map(item => local.get(item.id) || item), ...(config.custom || []).filter(item => !builtInScores.some(base => base.id === item.id))];
}
export const enabledScores = (config = {}) => scoreCatalogue(config).filter(item => !(config.disabled || []).includes(item.id));
export const findScore = (config, id) => scoreCatalogue(config).find(item => item.id === id) || null;
export function recordedScore(config, entry) {
  return config.history?.find(item => item.id === entry.scoreId && (item.revision || 0) === (entry.revision || 0)) || findScore(config, entry.scoreId);
}

// Total, display text and band for complete values; throws (status 400) when an answer is missing or out of range.
// Running total of the answered choice items, shown while a points scale is being filled in (SIM12 1N7); null for other scales.
export function partialScore(definition, values = {}) {
  if (definition.formula || !definition.items.every(item => item.options)) return null;
  const answered = definition.items.filter(item => Number.isInteger(values[item.id]) && item.options[values[item.id]]);
  return { sum: answered.reduce((sum, item) => sum + item.options[values[item.id]][0], 0), answered: answered.length, count: definition.items.length };
}
export function calculateScore(definition, values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) fail(400, 'Answer every item of the score.');
  // quickTotal scales also take a total alone, e.g. transcribed from a paper form; it must lie within the scale.
  const quick = Boolean(definition.quickTotal) && Object.keys(values).length === 1 && Object.hasOwn(values, 'total');
  if (quick) {
    const [low, high] = [Math.min, Math.max].map(pick => definition.items.reduce((sum, item) => sum + pick(...item.options.map(([points]) => points)), 0));
    if (!Number.isInteger(values.total) || values.total < low || values.total > high) fail(400, `Enter a total from ${low} to ${high}.`);
  } else if (Object.keys(values).some(key => !definition.items.some(item => item.id === key))) fail(400, 'The score contains an unknown item.');
  let sum = quick ? values.total : 0;
  for (const item of quick ? [] : definition.items) {
    const value = values[item.id];
    if (item.optional && (value === undefined || value === null || Number.isNaN(value))) continue;
    if (item.options) {
      if (!Number.isInteger(value) || value < 0 || value >= item.options.length) fail(400, 'Answer every item of the score.');
      sum += item.options[value][0];
    } else if (item.points !== undefined) {
      if (value !== undefined && typeof value !== 'boolean') fail(400, 'Answer every item of the score.');
      sum += value ? item.points : 0;
    } else {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < item.min || value > item.max) fail(400, `Enter ${item.label} from ${item.min} to ${item.max}.`);
    }
  }
  return scoreFormula(definition, values, sum);
}

// Binding names are an allowlist, not property paths into the workspace.
export function scoreSources() {
  return [
    ['patient:age', 'Age', 'years'], ['patient:weightKg', 'Weight', 'kg'], ['patient:heightCm', 'Height', 'cm'],
    ['patient:female', 'Female', ''],
    ...vitalSigns.map(sign => ['vital:' + sign.id, sign.label, sign.unit]),
    ...Object.values(configuredTests).filter(test => test.reference).map(test => ['lab:' + test.id, test.label, test.unit || '']),
  ];
}

function boundValue({ binding, sourceRevision }, record) {
  const [type, key] = binding.split(':');
  if (type === 'patient') {
    const patient = record.patient || {};
    const value = key === 'age' ? patient.dob ? ageOn(patient.dob) : patient.age
      : key === 'female' ? ['Male', 'Female'].includes(patient.sex) ? Number(female(patient)) : undefined : patient[key];
    return [value, { label: 'Patient details' }];
  }
  if (type === 'diagnosis') {
    const diagnosis = record.diagnoses?.find(row => !['Resolved', 'Entered in error'].includes(row.status) && row.code?.startsWith(key));
    if (diagnosis) return [true, { label: 'Diagnosis', detail: diagnosis.code }];
  }
  if (type === 'lab') {
    const row = latestBy((record.observations || []).filter(entry => entry.testId === key && (!entry.status || ['Released', 'Amended'].includes(entry.status))));
    if (row && (row.unit == null || row.unit === tests[key].unit)) return [row.value, { label: 'Latest lab result', time: row.time }];
  }
  if (type === 'vital') {
    const row = latestBy((record.vitals || []).filter(entry => entry.status !== 'Entered in error' && Number.isFinite(entry.values?.[key])));
    if (row) return [row.values[key], { label: 'Latest observations', time: row.time }];
  }
  if (type === 'score') {
    const row = (record.scores || []).filter(entry => entry.scoreId === key && entry.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
    if (row && (sourceRevision == null || sourceRevision === (row.revision || 0))) return [row.correction?.total ?? row.total, { label: 'Previous assessment', detail: row.label, time: row.at }];
  }
  return [];
}

// Local versions and copies can reuse the original clinical prefill rules on unchanged fields.
function resolvedInputs(definition, patient, record) {
  const profile = builtInScores.find(item => item.id === (definition.profile ?? definition.id));
  const result = {};
  if (profile) {
    const details = Object.fromEntries(Object.entries(profile.prefill?.(patient || {}) || {}).map(([id, value]) => [id, [value, { label: 'Patient details' }]]));
    const previous = profileInputs(profile, record, definition);
    for (const item of definition.items) {
      const original = profile.items.find(field => field.id === item.id);
      if (!original || item.binding || original.label !== item.label || original.unit !== item.unit || (original.points === undefined) !== (item.points === undefined)) continue;
      if (JSON.stringify(original.options?.map(option => option[1])) !== JSON.stringify(item.options?.map(option => option[1]))) continue;
      const pair = previous[item.id] || details[item.id];
      if (pair?.[0] != null) result[item.id] = pair;
    }
  }
  for (const item of definition.items) {
    if (!item.binding) continue;
    const [value, source] = boundValue(item, { ...record, patient: patient ?? record?.patient });
    if (item.points !== undefined ? value !== true : !Number.isFinite(value) || value < item.min || value > item.max) continue;
    if (typeof value === 'number' && !source.detail) source.detail = `${value} ${item.unit}`.trim();
    result[item.id] = [value, source];
  }
  return result;
}
export const recordPrefill = (definition, record) => resolvedInputs(definition, record?.patient, record);
export const prefillScore = (definition, patient, record) => Object.fromEntries(Object.entries(resolvedInputs(definition, patient, record)).map(([id, [value]]) => [id, value]));
export const prefillSources = (definition, patient, record) => Object.fromEntries(Object.entries(resolvedInputs(definition, patient, record)).map(([id, [, source]]) => [id, source]));

// Conditions found in coded diagnoses (this and earlier cases) or the condition list: ICD-10 prefixes and words.
const conditionRules = {
  hypertension: [/^I1[0-5]/, /hypertension|hüpertoon/i], diabetes: [/^E1[0-4]/, /diabet/i], chf: [/^I50/, /heart failure|südamepuudulikkus/i],
  stroke: [/^(I6[3-4]|I69\.[34]|G45|I74)/, /stroke|\bTIA\b|insult|thromboembol/i], vascular: [/^(I2[1-2]|I25\.2|I70|I73\.9)/, /myocardial infarction|müokardiinfarkt|peripheral arter/i],
};
function condition(record, id) {
  const [codes, words] = conditionRules[id];
  const coded = (record.diagnoses || []).find(item => !['Resolved', 'Entered in error'].includes(item.status) && codes.test(item.code || ''));
  if (coded) return { label: 'Diagnosis', detail: coded.code };
  const legacy = (record.legacyCases || []).flatMap(item => item.diagnoses || []).find(code => codes.test(code));
  if (legacy) return { label: 'Diagnosis', detail: legacy };
  const listed = (record.patient?.conditions || []).find(text => words.test(text));
  return listed ? { label: 'Condition', detail: listed } : null;
}
const latestBy = items => items.toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
const bandOf = (value, bounds) => bounds.filter(bound => value >= bound).length;
// { itemId: [value, source] } for the scores that use conditions or measurements.
function profileInputs(definition, record, target) {
  if (!record) return {};
  const vitals = latestBy((record.vitals || []).filter(item => item.status !== 'Entered in error' && typeof item.values?.systolic === 'number'));
  const result = testId => latestBy((record.observations || []).filter(item => item.testId === testId && typeof item.value === 'number'));
  const creatinine = result('creatinine'), urea = result('urea'), v = vitals?.values || {};
  const seen = vitals && { label: 'Latest observations', time: vitals.time }, lab = item => item && { label: item.testId === 'creatinine' ? 'Latest creatinine' : 'Latest urea', detail: String(item.value), time: item.time };
  const out = {}, put = (id, value, source) => { if (source && value !== undefined && definition.items.some(item => item.id === id)) out[id] = [value, source]; };
  const taken = [...(record.medications || []).filter(isCurrentMedication), ...(record.homeMedications || []).filter(item => item.status === 'Taking')];
  const medicines = map => Object.entries(map).forEach(([itemId, classes]) => { const item = taken.find(entry => classes.some(code => drugAtc(entry.drugId).startsWith(code))); if (item) put(itemId, true, { label: 'Active medicine', detail: item.name }); });
  const conditions = (map = {}) => Object.entries(map).forEach(([itemId, ruleId]) => { const source = condition(record, ruleId); if (source) put(itemId, true, source); });
  if (definition.id === 'camicu') {
    const previous = (record.scores || []).filter(item => item.scoreId === 'rass' && !item.revision && item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
    const level = previous && builtInScores.find(item => item.id === 'rass').items[0].options[previous.values.level]?.[0];
    put('rass', level === undefined ? undefined : level + 5, previous && { label: 'Latest RASS', time: previous.at });
  }
  // SIM13 4F4: an active hospital order or a home medicine taken also answers the item (ATC class); a diagnosis, when coded, is the source shown.
  if (definition.id === 'cha2ds2vasc') { medicines({ hypertension: ['C02', 'C03', 'C07', 'C08', 'C09'], diabetes: ['A10'] }); conditions({ chf: 'chf', hypertension: 'hypertension', diabetes: 'diabetes', stroke: 'stroke', vascular: 'vascular' }); }
  if (definition.id === 'hasbled') { medicines({ drugs: ['B01AC', 'M01A'] }); conditions({ stroke: 'stroke' }); put('hypertension', v.systolic > 160, seen); put('renal', creatinine?.value >= 200, lab(creatinine)); }
  if (definition.id === 'grace') { put('hr', bandOf(v.heartRate, [50, 70, 90, 110, 150, 200]), seen); put('sbp', bandOf(v.systolic, [80, 100, 120, 140, 160, 200]), seen); put('creatinine', creatinine && bandOf(creatinine.value, [35, 71, 106, 141, 177, 354]), lab(creatinine)); }
  if (definition.id === 'crusade') { conditions({ heartFailure: 'chf', vascular: 'vascular', diabetes: 'diabetes' }); put('hr', bandOf(v.heartRate, [71, 81, 91, 101, 111, 121]), seen); put('sbp', bandOf(v.systolic, [91, 101, 121, 181, 201]), seen); }
  if (definition.id === 'qsofa') { put('rr', v.respiratoryRate >= 22, seen); put('mentation', v.consciousness ? v.consciousness !== 'A' : undefined, seen); put('sbp', v.systolic <= 100, seen); }
  if (definition.id === 'curb65') { put('confusion', v.consciousness ? v.consciousness !== 'A' : undefined, seen); put('rr', v.respiratoryRate >= 30, seen); put('bp', v.systolic < 90 || v.diastolic <= 60, seen); put('urea', urea?.value > 7, lab(urea)); }
  // Nursing scores: answers of the previous assessment, overridden by the latest nursing history and the lines in place
  // (`record.nursing`: the patient's nursing entries). Values are option indexes.
  if (['braden', 'morse', 'guss'].includes(definition.id)) {
    const before = (record.scores || []).filter(item => item.scoreId === target.id && (item.revision || 0) === (target.revision || 0) && item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
    for (const [id, value] of Object.entries(before?.values || {})) put(id, value, { label: 'Previous assessment', time: before.at });
    const nursing = (record.nursing || []).filter(item => item.status !== 'Entered in error');
    const assessment = nursingAssessments(record, nursing)[0], answers = assessment?.answers || {}, history = assessment && { label: 'Nursing assessment', time: assessment.time };
    const pick = (id, answer, map) => put(id, map[answer], history);
    if (definition.id === 'braden') {
      pick('activity', answers.mobility, { bed: 0, assisted: 1, aid: 2, independent: 3 });
      pick('mobility', answers.mobility, { bed: 1, assisted: 2, aid: 2, independent: 3 });
      pick('moisture', answers.continence, { urine: 1, bowel: 1, catheter: 3, continent: 3 });
      pick('nutrition', answers.nutrition, { nil: 0, reduced: 1, swallow: 1, normal: 2 });
      pick('friction', ['red', 'wound'].includes(answers.skin) ? 'skin' : answers.mobility, { skin: 0, bed: 1, assisted: 1, aid: 2, independent: 2 });
    }
    if (definition.id === 'morse') {
      pick('history', answers.falls, { no: 0, yes: 1 });
      pick('aid', answers.mobility, { independent: 0, aid: 1, assisted: 0, bed: 0 });
      pick('mental', answers.orientation, { oriented: 0, time: 1, confused: 1, disoriented: 1 });
      const line = nursing.find(item => item.kind === 'device' && !item.removedAt && ['pvc', 'cvc'].includes(item.typeId));
      put('iv', line ? 1 : undefined, line && { label: 'Line in place', detail: line.site, time: line.insertedAt });
    }
  }
  return out;
}

// ---- Scores added by administrators ----
// Items, one per line: "Question: Answer A = 0; Answer B = 2" (one choice) or "Finding = 3" (a check worth 3 points).
// The original line format remains available for simple points scales.
const clean = (value, label, maximum) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maximum || /[\u0000-\u001f\u007f]/.test(value)) fail(400, `${label} must contain 1 to ${maximum} valid characters.`);
  return value.trim();
};
const points = (value, line) => {
  const result = Number(String(value).trim().replace(',', '.'));
  if (!String(value).trim() || !Number.isFinite(result) || Math.abs(result) > 1000) fail(400, `Give points as a number in “${line}”.`);
  return result;
};
// The editable definition excludes identity, publication metadata and executable prefill functions.
export function editableScore(score) {
  const { label, short, group, note, reference, unit, signed, quickTotal, items, bands, formula, bandFormula, format } = score;
  const profile = score.profile ?? (builtInScores.some(base => base.id === score.id) ? score.id : '');
  return { label, short, group, note, reference, unit, signed, quickTotal, items, bands, formula, bandFormula, format, profile };
}

const invalidDefinition = () => fail(400, 'Check the score fields, ranges, choices and bands.');
const validNumber = value => Number.isFinite(value) && Math.abs(value) <= 1e9;
const optionalText = (value, max) => value == null || value === '' ? '' : clean(value, 'Text', max);

// Drafts may be incomplete. Bound their size and shape so the editor can always reopen them.
export function validateScoreDraft(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || JSON.stringify(input).length > 64000) invalidDefinition();
  for (const key of ['label', 'short', 'group', 'note', 'reference', 'unit', 'formula', 'bandFormula', 'format', 'profile']) {
    if (input[key] != null && typeof input[key] !== 'string') invalidDefinition();
  }
  if (typeof input.items === 'string' && typeof input.bands === 'string') return;
  if (!Array.isArray(input.items) || input.items.length > 64 || !Array.isArray(input.bands) || input.bands.length > 32) invalidDefinition();
  for (const item of input.items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) invalidDefinition();
    if (['id', 'label', 'binding', 'unit'].some(key => item[key] != null && typeof item[key] !== 'string')) invalidDefinition();
    if (item.options != null && (!Array.isArray(item.options) || item.options.length > 64 || item.options.some(row => !Array.isArray(row)))) invalidDefinition();
  }
  if (input.bands.some(row => !Array.isArray(row))) invalidDefinition();
}

function structuredScore(input) {
  validateScoreDraft(input);
  const label = clean(input.label, 'Score name', 120);
  const short = optionalText(input.short, 30) || label.slice(0, 20);
  const group = optionalText(input.group, 80) || 'Added by the hospital';
  const unit = optionalText(input.unit, 30), note = optionalText(input.note, 1200), reference = optionalText(input.reference, 500);
  if (reference && (!URL.canParse(reference) || new URL(reference).protocol !== 'https:')) fail(400, 'Use an HTTPS reference link.');
  const profile = input.profile || '';
  if (profile && !builtInScores.some(base => base.id === profile)) invalidDefinition();
  const ids = new Set(['total', 'points', 'band', 'constructor', 'prototype']);
  if (!input.items.length) invalidDefinition();
  const sources = new Map(scoreSources().map(([key, , unit]) => [key, unit]));
  const items = input.items.map(item => {
    const id = clean(item.id, 'ID', 48), label = clean(item.label, 'Item', 240);
    if (!/^[a-zA-Z]\w*$/.test(id) || id.startsWith('index_') || ids.has(id)) fail(400, 'Use unique item identifiers starting with a letter.');
    ids.add(id);
    const binding = optionalText(item.binding, 80);
    if (item.options) {
      if (item.options.length < 2 || binding || item.points !== undefined) invalidDefinition();
      return choice(id, label, item.options.map(([value, name]) => {
        if (!validNumber(value)) invalidDefinition();
        return [value, clean(name, 'Answer', 200)];
      }));
    }
    if (item.points !== undefined) {
      if (!validNumber(item.points) || binding && !/^diagnosis:[A-Z]\d{1,2}(?:\.\w{1,4})?$/.test(binding)) invalidDefinition();
      return { ...check(id, label, item.points), binding };
    }
    const unit = optionalText(item.unit, 30);
    if (![item.min, item.max, item.step].every(validNumber) || item.max <= item.min || item.step <= 0) invalidDefinition();
    if (binding && !/^score:[a-zA-Z0-9_-]+$/.test(binding) && sources.get(binding) !== unit) fail(400, 'Check the data source and its unit.');
    return { ...number(id, label, unit, item.min, item.max, item.step), optional: item.optional === true, binding };
  });
  const bands = input.bands.map(([value, name, tone]) => {
    if (!validNumber(value) || !['teal', 'amber', 'red', 'neutral'].includes(tone)) invalidDefinition();
    return [value, clean(name, 'Band', 120), tone];
  }).toSorted((a, b) => a[0] - b[0]);
  if (new Set(bands.map(band => band[0])).size !== bands.length) fail(400, 'Each band needs its own lowest total.');
  const formula = input.formula?.trim() || '', bandFormula = input.bandFormula?.trim() || '', format = optionalText(input.format, 200);
  const quickTotal = input.quickTotal === true;
  if (!formula && items.every(item => !item.options && item.points === undefined)) fail(400, 'Enter a formula for numeric items.');
  if (quickTotal && (formula || bandFormula || format || !items.every(item => item.options?.every(([p]) => Number.isInteger(p))))) fail(400, 'Total-only entry requires integer choices without a formula or custom display.');
  const definition = { label, short, group, note, reference, unit, profile, signed: input.signed === true, quickTotal, items, bands, formula, bandFormula, format };
  scoreFormula(definition, {}, 0, true);
  return definition;
}

export function parseCustomScore(input) {
  if (Array.isArray(input?.items)) return structuredScore(input);
  if (!input || typeof input !== 'object') fail(400, 'Send a JSON object.');
  const label = clean(input.label, 'Score name', 80);
  const lines = value => String(value ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const itemLines = lines(input.items), bandLines = lines(input.bands);
  if (!itemLines.length || itemLines.length > 30) fail(400, 'Enter 1 to 30 items, one per line.');
  if (bandLines.length > 10) fail(400, 'Enter at most 10 bands.');
  const items = itemLines.map((line, index) => {
    const id = `i${index + 1}`, colon = line.indexOf(':');
    if (colon < 0) {
      const [name, value] = line.split(/=(?=[^=]*$)/);
      if (value === undefined) fail(400, `Use “Question: answer = points; …” or “Finding = points” in “${line}”.`);
      return { id, label: clean(name, 'Item', 160), points: points(value, line) };
    }
    const options = line.slice(colon + 1).split(';').map(part => part.trim()).filter(Boolean).map(part => {
      const [name, value] = part.split(/=(?=[^=]*$)/);
      if (value === undefined) fail(400, `Give each answer its points, like “Yes = 1”, in “${line}”.`);
      return [points(value, line), clean(name, 'Answer', 120)];
    });
    if (options.length < 2 || options.length > 10) fail(400, `Give 2 to 10 answers in “${line}”.`);
    return { id, label: clean(line.slice(0, colon), 'Item', 160), options };
  });
  const bands = bandLines.map(line => {
    const [minimum, name] = line.split(/=(.*)/s);
    if (name === undefined) fail(400, `Use “lowest total = label” in “${line}”.`);
    return [points(minimum, line), clean(name, 'Band', 80), 'neutral'];
  }).toSorted((a, b) => a[0] - b[0]);
  if (new Set(bands.map(band => band[0])).size !== bands.length) fail(400, 'Each band needs its own lowest total.');
  const short = input.short ? clean(input.short, 'Short name', 20) : label.slice(0, 20);
  return { label, short, group: 'Added by the hospital', items, bands, source: { items: itemLines.join('\n'), bands: bandLines.join('\n') } };
}
