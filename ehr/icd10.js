import { rhk } from './catalogue-data.js';
import { foldTerm as fold, searchRows } from './reference-search.js';

// Local bilingual labels and legacy codes retained for the teaching scenarios.
// Names follow the WHO English and the Estonian RHK-10 wording, shortened where the full title is unwieldy.
const entry = (code, name, et) => ({ code, name, et });
export const demoIcd10 = [
  entry('A02.0', 'Salmonella enteritis', 'Salmonellaenteriit'),
  entry('A04.7', 'Enterocolitis due to Clostridioides difficile', 'Clostridioides difficile põhjustatud enterokoliit'),
  entry('A08.1', 'Acute gastroenteropathy due to norovirus', 'Noroviiruse põhjustatud äge gastroenteropaatia'),
  entry('A15.0', 'Tuberculosis of lung', 'Kopsutuberkuloos'),
  entry('A39.0', 'Meningococcal meningitis', 'Meningokokkmeningiit'),
  entry('B16.9', 'Acute hepatitis B', 'äge B-viirushepatiit'),
  // SIM16: the geriatric scenario's diagnoses, so the sample catalogue finds them too.
  entry('J10.0', 'Influenza with pneumonia, virus identified', 'Gripp koos pneumooniaga, gripiviirus tuvastatud'),
  entry('J10.1', 'Influenza with other respiratory manifestations, virus identified', 'Gripp muude hingamiselundite nähtudega, viirus tuvastatud'),
  // Infections
  entry('A09', 'Gastroenteritis and colitis of infectious origin, unspecified', 'Nakkusliku päritoluga gastroenteriit ja koliit, täpsustamata'),
  entry('A41.9', 'Sepsis, unspecified', 'Sepsis, täpsustamata'),
  entry('A41.0', 'Sepsis due to Staphylococcus aureus', 'Staphylococcus aureus\'est põhjustatud sepsis'),
  entry('B95.6', 'Staphylococcus aureus as the cause of diseases classified to other chapters', 'Staphylococcus aureus kui mujal klassifitseeritud haiguste põhjus'),
  entry('A46', 'Erysipelas', 'Roos'),
  entry('B34.9', 'Viral infection, unspecified', 'Viirusinfektsioon, täpsustamata'),
  entry('J06.9', 'Acute upper respiratory infection, unspecified', 'Ülemiste hingamisteede äge infektsioon, täpsustamata'),
  entry('J18.9', 'Pneumonia, unspecified', 'Pneumoonia, täpsustamata'),
  entry('L03.1', 'Cellulitis of other parts of limb', 'Jäseme muude osade flegmoon'),
  entry('N10', 'Acute pyelonephritis', 'Äge püelonefriit'),
  entry('N39.0', 'Urinary tract infection, site not specified', 'Kuseteede infektsioon, paikmeta'),
  entry('U07.1', 'COVID-19, virus identified', 'COVID-19, viirus tuvastatud'),
  // Neoplasms
  entry('C34.1', 'Malignant neoplasm of upper lobe, bronchus or lung', 'Ülasagara, bronhi või kopsu pahaloomuline kasvaja'),
  // WHO ICD-10 C25.9; Estonian term: TEHIK RHK-10 11.0.0.
  // https://icd.who.int/browse10/2019/en/GetConcept?ConceptId=C25.9
  // https://teabekeskus.tehik.ee/et/loendid/rhk10/11.0.0
  entry('C25.9', 'Malignant neoplasm of pancreas, unspecified', 'Kõhunäärme pahaloomuline kasvaja. Täpsustamata kõhunääre'),
  // Blood, endocrine and metabolic
  entry('D50.9', 'Iron deficiency anaemia, unspecified', 'Rauavaegusaneemia, täpsustamata'),
  entry('D64.9', 'Anaemia, unspecified', 'Aneemia, täpsustamata'),
  entry('D69.6', 'Thrombocytopenia, unspecified', 'Trombotsütopeenia, täpsustamata'),
  entry('E03.9', 'Hypothyroidism, unspecified', 'Hüpotüreoos, täpsustamata'),
  entry('E05.9', 'Thyrotoxicosis, unspecified', 'Türeotoksikoos, täpsustamata'),
  entry('E10.9', 'Type 1 diabetes mellitus without complications', '1. tüüpi suhkurtõbi tüsistusteta'),
  entry('E11.9', 'Type 2 diabetes mellitus without complications', '2. tüüpi suhkurtõbi tüsistusteta'),
  entry('E11.2', 'Type 2 diabetes mellitus with kidney complications', '2. tüüpi suhkurtõbi neerutüsistustega'),
  entry('E55.9', 'Vitamin D deficiency, unspecified', 'D-vitamiini vaegus, täpsustamata'),
  entry('E66.9', 'Obesity, unspecified', 'Rasvumus, täpsustamata'),
  entry('E78.0', 'Pure hypercholesterolaemia', 'Puhas hüperkolesteroleemia'),
  entry('E86', 'Volume depletion', 'Hüpovoleemia'),
  entry('E87.1', 'Hypo-osmolality and hyponatraemia', 'Hüpoosmolaalsus ja hüponatreemia'),
  entry('E87.5', 'Hyperkalaemia', 'Hüperkaleemia'),
  entry('E87.6', 'Hypokalaemia', 'Hüpokaleemia'),
  entry('E16.2', 'Hypoglycaemia, unspecified', 'Hüpoglükeemia, täpsustamata'),
  // Mental and nervous system
  entry('F03', 'Unspecified dementia', 'Täpsustamata dementsus'),
  entry('F05.8', 'Other delirium (incl. postoperative delirium)', 'Muu deliirium (sh operatsioonijärgne deliirium)'),
  entry('F05.9', 'Delirium, unspecified', 'Deliirium, täpsustamata'),
  entry('F10.2', 'Alcohol dependence syndrome', 'Alkoholisõltuvus'),
  entry('F32.9', 'Depressive episode, unspecified', 'Depressiivne episood, täpsustamata'),
  entry('G40.9', 'Epilepsy, unspecified', 'Epilepsia, täpsustamata'),
  entry('G43.9', 'Migraine, unspecified', 'Migreen, täpsustamata'),
  entry('G45.9', 'Transient cerebral ischaemic attack, unspecified', 'Mööduv ajuisheemiahoog, täpsustamata'),
  // Circulatory
  entry('I10', 'Essential (primary) hypertension', 'Essentsiaalne (primaarne) hüpertensioon'),
  entry('I20.0', 'Unstable angina', 'Ebastabiilne stenokardia'),
  entry('I21.4', 'Acute subendocardial myocardial infarction', 'Äge subendokardiaalne müokardiinfarkt'),
  entry('I21.9', 'Acute myocardial infarction, unspecified', 'Äge müokardiinfarkt, täpsustamata'),
  entry('I25.1', 'Atherosclerotic heart disease', 'Aterosklerootiline südamehaigus'),
  entry('I25.2', 'Old myocardial infarction', 'Põetud müokardiinfarkt'),
  entry('I26.9', 'Pulmonary embolism without acute cor pulmonale', 'Kopsuarteri trombemboolia ägeda kopsusüdameta'),
  entry('I48.0', 'Paroxysmal atrial fibrillation', 'Paroksüsmaalne kodade virvendus'),
  entry('I48.1', 'Persistent atrial fibrillation', 'Püsiv kodade virvendus'),
  entry('I48.2', 'Chronic atrial fibrillation', 'Krooniline kodade virvendus'),
  entry('I48.9', 'Atrial fibrillation and atrial flutter, unspecified', 'Kodade virvendus ja laperdus, täpsustamata'),
  entry('I50.0', 'Congestive heart failure', 'Kongestiivne südamepuudulikkus'),
  // WHO ICD-10 (used in Estonia) has no HFrEF code; left ventricular (systolic) failure is I50.1, the ejection fraction goes in the echo report.
  entry('I50.1', 'Left ventricular failure', 'Vasaku vatsakese puudulikkus'),
  entry('I50.9', 'Heart failure, unspecified', 'Südamepuudulikkus, täpsustamata'),
  entry('I61.9', 'Intracerebral haemorrhage, unspecified', 'Ajusisene verejooks, täpsustamata'),
  entry('I63.9', 'Cerebral infarction, unspecified', 'Ajuinfarkt, täpsustamata'),
  entry('I80.2', 'Deep vein thrombosis of lower extremity', 'Alajäseme süvaveenide tromboos'),
  entry('I95.1', 'Orthostatic hypotension', 'Ortostaatiline hüpotensioon'),
  entry('I95.9', 'Hypotension, unspecified', 'Hüpotensioon, täpsustamata'),
  // Respiratory
  entry('J44.1', 'Chronic obstructive pulmonary disease with acute exacerbation', 'Krooniline obstruktiivne kopsuhaigus ägenemisega'),
  entry('J45.9', 'Asthma, unspecified', 'Astma, täpsustamata'),
  entry('J90', 'Pleural effusion, not elsewhere classified', 'Pleuraefusioon, mujal klassifitseerimata'),
  entry('J96.0', 'Acute respiratory failure', 'Äge hingamispuudulikkus'),
  // Digestive
  entry('K21.9', 'Gastro-oesophageal reflux disease without oesophagitis', 'Gastroösofageaalne reflukshaigus ösofagiidita'),
  entry('K25.9', 'Gastric ulcer, unspecified', 'Maohaavand, täpsustamata'),
  entry('K29.7', 'Gastritis, unspecified', 'Gastriit, täpsustamata'),
  entry('K30', 'Functional dyspepsia', 'Funktsionaalne düspepsia'),
  entry('K35.8', 'Acute appendicitis, other and unspecified', 'Äge apenditsiit, muu ja täpsustamata'),
  entry('K40.9', 'Unilateral inguinal hernia without obstruction or gangrene', 'Ühepoolne kubemesong sulguse ja gangreenita'),
  entry('K56.6', 'Intestinal obstruction, other and unspecified', 'Soolesulgus, muu ja täpsustamata'),
  entry('K57.3', 'Diverticular disease of large intestine without perforation or abscess', 'Jämesoole divertikulaarhaigus perforatsiooni ja abstsessita'),
  entry('K59.0', 'Constipation', 'Kõhukinnisus'),
  entry('K70.3', 'Alcoholic cirrhosis of liver', 'Alkohoolne maksatsirroos'),
  entry('K76.0', 'Fatty liver, not elsewhere classified', 'Maksa rasvtõbi, mujal klassifitseerimata'),
  entry('K80.0', 'Calculus of gallbladder with acute cholecystitis', 'Sapipõiekivitõbi ägeda koletsüstiidiga'),
  entry('K80.2', 'Calculus of gallbladder without cholecystitis', 'Sapipõiekivitõbi koletsüstiidita'),
  entry('K80.5', 'Calculus of bile duct without cholangitis or cholecystitis', 'Sapijuhakivitõbi kolangiidi ja koletsüstiidita'),
  entry('K81.0', 'Acute cholecystitis', 'Äge koletsüstiit'),
  entry('K83.0', 'Cholangitis', 'Kolangiit'),
  entry('K65.0', 'Acute peritonitis', 'Äge peritoniit'),
  entry('K85.1', 'Biliary acute pancreatitis', 'Biliaarne äge pankreatiit'),
  entry('K85.9', 'Acute pancreatitis, unspecified', 'Äge pankreatiit, täpsustamata'),
  entry('K92.2', 'Gastrointestinal haemorrhage, unspecified', 'Seedetrakti verejooks, täpsustamata'),
  // Skin, musculoskeletal, kidney and urinary
  entry('L89', 'Decubitus ulcer and pressure area', 'Lamatis- e survehaavand'),
  entry('L89.1', 'Pressure ulcer, stage 2', 'Lamatis, II staadium'),
  entry('M16.9', 'Coxarthrosis, unspecified', 'Koksartroos, täpsustamata'),
  entry('M17.9', 'Gonarthrosis, unspecified', 'Gonartroos, täpsustamata'),
  entry('M54.5', 'Low back pain', 'Alaseljavalu'),
  entry('M81.0', 'Postmenopausal osteoporosis', 'Postmenopausaalne osteoporoos'),
  entry('N17.9', 'Acute kidney failure, unspecified', 'Äge neerupuudulikkus, täpsustamata'),
  entry('N18.3', 'Chronic kidney disease, stage 3', 'Krooniline neeruhaigus, 3. staadium'),
  entry('N18.5', 'Chronic kidney disease, stage 5', 'Krooniline neeruhaigus, 5. staadium'),
  entry('N25.8', 'Other disorders resulting from impaired renal tubular function (secondary hyperparathyroidism of renal origin)', 'Muud neerutuubulite talitluse häirest tingitud seisundid (renaalse päritoluga sekundaarne hüperparatüreoos)'),
  entry('N20.0', 'Calculus of kidney', 'Neerukivitõbi'),
  entry('N40', 'Hyperplasia of prostate', 'Eesnäärme hüperplaasia'),
  // Symptoms, signs and abnormal findings
  entry('R00.1', 'Bradycardia, unspecified', 'Bradükardia, täpsustamata'),
  entry('R07.4', 'Chest pain, unspecified', 'Valu rindkeres, täpsustamata'),
  entry('R10.1', 'Pain localised to upper abdomen', 'Ülakõhuvalu'),
  entry('R10.4', 'Other and unspecified abdominal pain', 'Muu ja täpsustamata kõhuvalu'),
  entry('R11', 'Nausea and vomiting', 'Iiveldus ja oksendamine'),
  entry('R13', 'Dysphagia', 'Düsfaagia e neelamisraskus'),
  entry('R17', 'Unspecified jaundice', 'Täpsustamata ikterus'),
  entry('R33', 'Retention of urine', 'Kusepeetus'),
  entry('R42', 'Dizziness and giddiness', 'Peapööritus ja uimasus'),
  entry('R51', 'Headache', 'Peavalu'),
  entry('R55', 'Syncope and collapse', 'Minestus ja kollaps'),
  entry('R56.8', 'Other and unspecified convulsions', 'Muud ja täpsustamata krambid'),
  entry('R57.2', 'Septic shock', 'Septiline šokk'),
  entry('R74.0', 'Elevation of levels of liver transaminase and lactic acid dehydrogenase', 'Maksa transaminaaside ja laktaatdehüdrogenaasi aktiivsuse tõus'),
  // Injuries and complications
  entry('S06.0', 'Concussion', 'Ajupõrutus'),
  entry('S06.5', 'Traumatic subdural haemorrhage', 'Subduraalne traumaatiline hemorraagia (hematoom)'),
  // SIM17: the polytrauma scenario's injuries, so the sample catalogue finds them too.
  entry('S22.4', 'Multiple fractures of ribs', 'Roiete hulgimurd'),
  entry('S27.0', 'Traumatic pneumothorax', 'Traumaatiline pneumotooraks [õhkrind]'),
  entry('S32.8', 'Fracture of other and unspecified parts of lumbar spine and pelvis', 'Lülisamba nimmeosa ja vaagna muude ja täpsustamata osade murd'),
  entry('S36.0', 'Injury of spleen', 'Põrnavigastus'),
  entry('S52.5', 'Fracture of lower end of radius', 'Kodarluu alaosa murd'),
  entry('S52.6', 'Fracture of lower end of both ulna and radius', 'Küünar- ja kodarluu distaalsete otsade murd'),
  entry('S72.0', 'Fracture of neck of femur', 'Reieluukaela murd'),
  entry('T78.4', 'Allergy, unspecified', 'Allergia, täpsustamata'),
  entry('T81.4', 'Infection following a procedure', 'Protseduurijärgne infektsioon'),
  entry('T82.7', 'Infection and inflammatory reaction due to other cardiac and vascular devices, implants and grafts', 'Muu südame- või veresoonteseadme, implantaadi või siirikuga seotud infektsioon ja põletikuline reaktsioon'),
  entry('T85.7', 'Infection and inflammatory reaction due to other internal prosthetic devices, implants and grafts', 'Muu sisemise proteesi, implantaadi või siirikuga seotud infektsioon ja põletikuline reaktsioon'),
  entry('T88.7', 'Unspecified adverse effect of drug or medicament', 'Ravimi täpsustamata kõrvaltoime'),
  // External causes
  entry('W01', 'Fall on same level from slipping, tripping and stumbling', 'Kukkumine samal tasapinnal libisemise, komistamise või komberdamise tõttu'),
  entry('W19', 'Unspecified fall', 'Täpsustamata kukkumine'),
  entry('X59', 'Exposure to unspecified factor', 'Kokkupuude täpsustamata teguriga'),
  entry('Y45.2', 'Propionic acid derivatives causing adverse effects in therapeutic use', 'Propioonhappe derivaatide kõrvaltoime raviotstarbelisel kasutamisel'),
  entry('Y52.4', 'Angiotensin-converting-enzyme inhibitors causing adverse effects in therapeutic use', 'AKE inhibiitorite kõrvaltoime raviotstarbelisel kasutamisel'),
  entry('Y42.3', 'Insulin and oral hypoglycaemic drugs causing adverse effects in therapeutic use', 'Insuliini ja suukaudsete hüpoglükeemiliste ravimite kõrvaltoime raviotstarbelisel kasutamisel'),
  // Factors influencing health status
  entry('Z01.7', 'Laboratory examination', 'Laboratoorne uuring'),
  entry('Z09.8', 'Follow-up examination after other treatment', 'Järelkontroll muu ravi järel'),
  entry('Z88.0', 'Personal history of allergy to penicillin', 'Penitsilliiniallergia anamneesis'),
  entry('Z22.3', 'Carrier of other specified bacterial diseases', 'Muu täpsustatud bakteriaalse haiguse kandlus'),
  entry('Z99.2', 'Dependence on renal dialysis', 'Sõltuvus neerudialüüsist'),
  entry('Z92.1', 'Personal history of long-term use of anticoagulants', 'Pikaajaline antikoagulantravi anamneesis'),
  entry('Z96.6', 'Presence of orthopaedic joint implants', 'Ortopeediliste liigesimplantaatide olemasolu'),
  entry('Z95.0', 'Presence of cardiac pacemaker', 'Südamestimulaatori olemasolu'),
  // SIM14: obstetric and newborn codes, so the women's clinic and the NICU can code a stay without the national snapshot.
  entry('O13', 'Gestational hypertension', 'Rasedusaegne hüpertensioon'),
  entry('O14.1', 'Severe pre-eclampsia', 'Raske preeklampsia'),
  entry('O14.2', 'HELLP syndrome', 'HELLP-sündroom'),
  entry('O14.9', 'Pre-eclampsia, unspecified', 'Preeklampsia, täpsustamata'),
  entry('O72.1', 'Other immediate postpartum haemorrhage', 'Muu varajane sünnitusjärgne verejooks'),
  entry('O82.1', 'Delivery by emergency caesarean section', 'Sünnitus erakorralise keisrilõikega'),
  entry('O99.0', 'Anaemia complicating pregnancy, childbirth and the puerperium', 'Rasedust, sünnitust ja sünnitusjärgset perioodi tüsistav aneemia'),
  entry('Z37.0', 'Single live birth', 'Üksik elussünd'),
  entry('P07.1', 'Other low birth weight', 'Muu väike sünnikaal'),
  entry('P07.3', 'Other preterm infants', 'Muud enneaegsed vastsündinud'),
  entry('P22.1', 'Transient tachypnoea of newborn', 'Vastsündinu mööduv tahhüpnoe'),
  entry('P59.0', 'Neonatal jaundice associated with preterm delivery', 'Enneaegsusega seotud vastsündinu kollasus'),
  entry('P70.4', 'Other neonatal hypoglycaemia', 'Muu vastsündinu hüpoglükeemia'),
  entry('Z38.0', 'Singleton, born in hospital', 'Üksiksündinu, sündinud haiglas'),
];

// Chapter and block ranges are useful in the reference browser only.
const release = 'RHK-10 ' + rhk.version;
const national = new Map(rhk.rows.filter(([code]) => !code.includes('-')).map(row => [row[0], row]));
export const rhkVersion = code => national.has(code) ? rhk.version : undefined;
const localCodes = new Set(demoIcd10.map(item => item.code));
const nationalEntries = new Map();
for (const [code, et, en] of national.values()) {
  nationalEntries.set(code, { code, name: en || et, et, release });
}
export function clearDiagnosisSelections() { nationalEntries.clear(); }
export function rememberDiagnosis(item) {
  if (item?.code && !localCodes.has(item.code)) nationalEntries.set(item.code, item);
}
const localEntries = new Map(demoIcd10.map(item => [item.code, item]));
export const icd10 = [...demoIcd10, ...nationalEntries.values().filter(item => !localCodes.has(item.code))];
const active = (item, date) => (!item.validFrom || item.validFrom <= date) && (!item.validTo || item.validTo >= date);
const configured = item => ({ ...item, name: item.label });
// Local releases take precedence for the whole code, even across gaps in validity.
export function validIcd10(catalogue, date) {
  if (!catalogue) return icd10;
  const local = new Set(catalogue.map(item => item.code));
  return [...catalogue.filter(item => active(item, date)).map(configured), ...nationalEntries.values().filter(item => !local.has(item.code))];
}
export function findIcd10(code, catalogue, date) {
  if (!catalogue) return localEntries.get(code) || nationalEntries.get(code) || null;
  const local = catalogue.filter(item => item.code === code);
  if (!local.length) return nationalEntries.get(code) || null;
  const item = local.find(row => active(row, date));
  return item ? configured(item) : null;
}
export const icd10Name = (code, language = 'en', catalogue, date) => { const item = findIcd10(code, catalogue, date); return item ? (language === 'et' ? item.et : item.name) : code; };

// Everyday names for the patient portal (English, Estonian), by exact code or by category; codes without one show the clinical name.
const icd10LayNames = {
  'A02': ['Salmonella food poisoning', 'Salmonella toidumürgitus'], 'A04.7': ['Bowel infection with C. difficile bacteria', 'C. difficile bakteri põhjustatud soolepõletik'],
  'A08': ['Stomach flu (norovirus)', 'Kõhugripp (noroviirus)'], 'A09': ['Stomach and bowel infection', 'Mao- ja soolenakkus'],
  'A41': ['Blood infection (sepsis)', 'Vereinfektsioon (sepsis)'], 'A46': ['Skin infection (erysipelas)', 'Nahapõletik (roos)'], 'B16': ['Hepatitis B (liver infection)', 'B-hepatiit (maksapõletik)'],
  'C18': ['Bowel cancer', 'Jämesoolevähk'], 'C25': ['Pancreatic cancer', 'Kõhunäärmevähk'], 'C34': ['Lung cancer', 'Kopsuvähk'], 'C50': ['Breast cancer', 'Rinnavähk'],
  'C61': ['Prostate cancer', 'Eesnäärmevähk'], 'C67': ['Bladder cancer', 'Kusepõievähk'], 'C83': ['Lymphoma (cancer of the lymph nodes)', 'Lümfoom (lümfisõlmede vähk)'], 'C92': ['Leukaemia (blood cancer)', 'Leukeemia (verevähk)'],
  'D50': ['Anaemia from lack of iron', 'Rauapuudusest tingitud kehvveresus'], 'D64': ['Anaemia (too few red blood cells)', 'Kehvveresus (vähe punaliblesid)'], 'D69.6': ['Low platelet count', 'Vereliistakute vähesus'],
  'E03': ['Underactive thyroid', 'Kilpnäärme alatalitlus'], 'E05': ['Overactive thyroid', 'Kilpnäärme ületalitlus'], 'E10': ['Type 1 diabetes', '1. tüüpi diabeet'], 'E11': ['Type 2 diabetes', '2. tüüpi diabeet'],
  'E16.2': ['Low blood sugar', 'Madal veresuhkur'], 'E66': ['Overweight (obesity)', 'Ülekaal (rasvumine)'], 'E78': ['High cholesterol', 'Kõrge kolesterool'], 'E86': ['Dehydration', 'Vedelikupuudus'],
  'E87.1': ['Low sodium in the blood', 'Madal naatriumisisaldus veres'], 'E87.5': ['High potassium in the blood', 'Kõrge kaaliumisisaldus veres'], 'E87.6': ['Low potassium in the blood', 'Madal kaaliumisisaldus veres'],
  'F05': ['Sudden confusion (delirium)', 'Äkiline segasusseisund (deliirium)'], 'G45': ['Mini-stroke (TIA)', 'Mööduv ajuvereringe häire'],
  'I10': ['High blood pressure', 'Kõrge vererõhk'], 'I20': ['Chest pain from the heart (angina)', 'Südamest tingitud rinnavalu (stenokardia)'], 'I21': ['Heart attack', 'Südameinfarkt'],
  'I25.1': ['Narrowed heart arteries', 'Südame pärgarterite ahenemine'], 'I25.2': ['Previous heart attack', 'Varem põetud südameinfarkt'], 'I26': ['Blood clot in the lungs', 'Verehüüve kopsuarteris'],
  'I48': ['Irregular heartbeat (atrial fibrillation)', 'Südame rütmihäire (kodade virvendus)'], 'I50': ['Heart failure (the heart pumps too weakly)', 'Südamepuudulikkus (süda pumpab liiga nõrgalt)'],
  'I61': ['Bleeding in the brain', 'Verejooks ajus'], 'I63': ['Stroke', 'Insult (ajuinfarkt)'], 'I80': ['Blood clot in a leg vein', 'Verehüüve jala veenis'], 'I95': ['Low blood pressure', 'Madal vererõhk'],
  'J18': ['Pneumonia (lung infection)', 'Kopsupõletik'], 'J44': ['Flare-up of long-term lung disease (COPD)', 'Kroonilise kopsuhaiguse (KOK) ägenemine'], 'J90': ['Fluid around the lung', 'Vedelik kopsu ümber'],
  'J96': ['Breathing failure', 'Hingamispuudulikkus'], 'K21': ['Acid reflux', 'Kõrvetised (reflukshaigus)'], 'K25': ['Stomach ulcer', 'Maohaavand'], 'K29': ['Inflamed stomach lining', 'Maolimaskesta põletik'],
  'K35': ['Appendicitis', 'Pimesoolepõletik'], 'K40': ['Groin hernia', 'Kubemesong'], 'K56': ['Blocked bowel', 'Soolesulgus'], 'K70.3': ['Liver scarring from alcohol (cirrhosis)', 'Alkoholist tingitud maksakahjustus (tsirroos)'],
  'K80': ['Gallstones', 'Sapikivid'], 'K81': ['Inflamed gallbladder', 'Sapipõiepõletik'], 'K85': ['Inflamed pancreas (pancreatitis)', 'Kõhunäärmepõletik'], 'K92.2': ['Bleeding in the stomach or bowel', 'Verejooks maost või soolest'],
  'N17': ['Sudden kidney failure', 'Äkiline neerupuudulikkus'], 'N18': ['Long-term kidney disease', 'Krooniline neeruhaigus'], 'N20': ['Kidney stones', 'Neerukivid'], 'N39.0': ['Urine infection', 'Kuseteede põletik'],
  'N40': ['Enlarged prostate', 'Eesnäärme suurenemine'], 'R07.4': ['Chest pain', 'Rinnavalu'], 'R11': ['Feeling sick and vomiting', 'Iiveldus ja oksendamine'], 'R55': ['Fainting', 'Minestus'],
  'S72.0': ['Broken hip', 'Puusaluumurd'], 'Z95.0': ['Has a pacemaker', 'Südamestimulaator'], 'Z99.2': ['Needs dialysis', 'Vajab dialüüsravi'],
};
export const icd10LayName = (code, language = 'en') => { const item = icd10LayNames[code] || icd10LayNames[String(code).split('.')[0]]; return item ? item[language === 'et' ? 1 : 0] : null; };

// Everyday and abbreviated names (English and Estonian) by code prefix, so "heart attack", "AF" or "COPD" find their codes.
export const icd10Synonyms = {
  I21: ['heart attack', 'myocardial infarction', 'MI', 'STEMI', 'NSTEMI', 'südameinfarkt', 'infarkt'],
  I48: ['AF', 'AFib', 'atrial fibrillation', 'kodade virvendus'],
  I50: ['heart failure', 'CHF', 'südamepuudulikkus'],
  I10: ['hypertension', 'high blood pressure', 'HTN', 'kõrgvererõhutõbi', 'hüpertensioon'],
  I63: ['stroke', 'insult', 'CVA', 'ajuinfarkt'],
  I26: ['PE', 'pulmonary embolism', 'kopsuarteri trombemboolia'],
  I80: ['DVT', 'deep vein thrombosis', 'süvaveenitromboos'],
  N17: ['kidney failure', 'renal failure', 'AKI', 'acute kidney injury', 'äge neerupuudulikkus'],
  N18: ['CKD', 'chronic kidney disease', 'kidney failure', 'krooniline neeruhaigus'],
  N39: ['UTI', 'urinary infection', 'kuseteede infektsioon'],
  J44: ['COPD', 'KOK', 'chronic obstructive', 'krooniline obstruktiivne kopsuhaigus'],
  J45: ['asthma', 'astma'],
  J18: ['pneumonia', 'kopsupõletik'],
  E11: ['diabetes', 'type 2 diabetes', 'T2DM', 'suhkurtõbi', 'diabeet'],
  A41: ['sepsis', 'blood poisoning', 'veremürgitus'],
  K35: ['appendicitis', 'pimesoolepõletik'],
  K80: ['gallstones', 'sapikivid', 'sapikivitõbi'],
  // SIM17: injuries by their ward names; whole phrases, so a note mentioning the spleen or a pneumothorax alone suggests nothing.
  S22: ['rib fracture', 'rib fractures', 'broken ribs', 'ribimurd', 'roidemurd', 'ribide murd'],
  S27: ['traumatic pneumothorax', 'traumaatiline pneumotoraks', 'haemopneumothorax', 'hemopneumotooraks'],
  S32: ['pelvic fracture', 'broken pelvis', 'vaagnamurd', 'vaagnaluumurd'],
  S36: ['ruptured spleen', 'splenic injury', 'splenic rupture', 'põrnarebend'],
};
// Match whole words and omit simple preceding negations in either interface language.
export function notePhrase(text, terms) {
  const source = fold(text);
  for (const term of [...new Set(terms)].filter(Boolean).toSorted((a, b) => b.length - a.length)) {
    const escaped = fold(term).replace(/[.*+?^{}$()|[\]\\]/g, '\\$&');
    const expression = new RegExp('(^|[^\\p{L}\\p{N}])(' + escaped + ')(?=$|[^\\p{L}\\p{N}])', 'gu');
    for (const match of source.matchAll(expression)) {
      const before = source.slice(0, match.index + match[1].length).split(/[.;!?\n]|\b(?:but|aga)\b/).at(-1);
      if (!/\b(?:no|not|without|denies|ei|eita|puudub|puuduvad)\s+(?:[\p{L}]+\s+){0,3}$/u.test(before)) return String(text).slice(match.index + match[1].length, match.index + match[0].length);
    }
  }
  return '';
}
export function suggestIcd10(text, limit = 10, catalogue, date) {
  return Object.entries(icd10Synonyms).flatMap(([prefix, terms]) => {
    const phrase = notePhrase(text, terms);
    if (!phrase) return [];
    // Keep the reviewed note suggestions separate from the much larger manual search.
    const candidates = demoIcd10.filter(item => item.code.startsWith(prefix)).map(item => findIcd10(item.code, catalogue, date)).filter(Boolean);
    const unspecified = candidates.find(item => item.code.endsWith('.9'));
    return (unspecified ? [unspecified] : candidates).map(item => ({ ...item, phrase }));
  }).slice(0, limit);
}
function termsOf({ code, name, et }) {
  const category = code.slice(0, 3);
  // TEHIK often supplies English only at category level. Let a search for
  // "cholera" find the A00 subcodes without presenting it as their translation.
  const terms = new Set([name, et, ...(national.get(code)?.slice(1) || []),
    national.get(category)?.[2], ...(icd10Synonyms[category] || [])]);
  return [code, ...[...terms].filter(Boolean)];
}
let nationalSearch;
// Same pattern as the formulary search: every word must occur in the code (with or without its dot) or either name.
// A code or name starting with the query ranks first, so "K80" lists K80.x before names that merely contain it.
export function searchIcd10(query, limit = 20, catalogue, date) {
  const local = catalogue ? catalogue.filter(item => active(item, date)).map(configured) : demoIcd10;
  const overrides = catalogue ? new Set(catalogue.map(item => item.code)) : localCodes;
  if (!query.trim() && local.length >= limit) return local.slice(0, limit);
  nationalSearch ??= [...nationalEntries.values()].map(termsOf);
  const rows = searchRows(nationalSearch, query, limit, ([code]) => !overrides.has(code));
  const candidates = new Map(local.map(item => [item.code, item]));
  const terms = [...local.map(termsOf), ...rows].sort(([a], [b]) => a.localeCompare(b));
  return searchRows(terms, query, limit).map(([code]) => candidates.get(code) || nationalEntries.get(code));
}
