// Fictional care during Maya's ongoing admission, which began on 9 November.
// 17–21 November: acute cholangitis with septic shock, treated in intensive care (ICU bed 2) with urgent ERCP.
const stay = 'current';

const samples = [
  ['2026-11-09T08:20:00+02:00', stay, { hb: 131, wbc: 12.4, plt: 284, sodium: 135, potassium: 3.6, creatinine: 91, urea: 7.8, egfr: 60, alt: 326, ast: 241, alp: 214, ggt: 318, bilirubin: 42, albumin: 39, crp: 58, lipase: 48, inr: 1.1 }],
  ['2026-11-09T18:00:00+02:00', stay, { potassium: 3.8, creatinine: 86, alt: 351, bilirubin: 45, crp: 62 }],
  ['2026-11-10T07:00:00+02:00', stay, { hb: 126, wbc: 10.9, plt: 263, sodium: 137, potassium: 3.9, creatinine: 80, urea: 6.4, egfr: 71, alt: 298, ast: 187, alp: 208, ggt: 304, bilirubin: 36, albumin: 36, crp: 49 }],
  ['2026-11-11T07:00:00+02:00', stay, { sodium: 138, potassium: 4, creatinine: 76, egfr: 76, alt: 234, ast: 136, alp: 192, ggt: 277, bilirubin: 30, crp: 34, inr: 1 }],
  ['2026-11-12T07:00:00+02:00', stay, { hb: 125, wbc: 8.6, plt: 251, alt: 181, ast: 92, alp: 177, ggt: 241, bilirubin: 25, albumin: 36, crp: 23 }],
  ['2026-11-13T07:00:00+02:00', stay, { sodium: 139, potassium: 4.1, creatinine: 72, urea: 5.2, egfr: 82, alt: 142, ast: 71, bilirubin: 22, crp: 16 }],
  ['2026-11-14T07:00:00+02:00', stay, { alt: 109, ast: 52, alp: 151, ggt: 198, bilirubin: 19, crp: 10 }],
  ['2026-11-15T07:00:00+02:00', stay, { hb: 127, wbc: 7.2, sodium: 139, potassium: 4.2, creatinine: 71, alt: 83, ast: 43, bilirubin: 17, crp: 7 }],
  ['2026-11-16T07:00:00+02:00', stay, { alt: 64, ast: 35, alp: 128, ggt: 156, bilirubin: 16, albumin: 38, creatinine: 70, crp: 5 }],
  ['2026-11-17T07:00:00+02:00', stay, { hb: 128, wbc: 6.9, sodium: 139, potassium: 4, creatinine: 71, urea: 5.3, crp: 4 }],
  // Septic shock: ward sample at the emergency review, then intensive care monitoring.
  ['2026-11-17T21:45:00+02:00', stay, { hb: 121, wbc: 18.6, plt: 142, neut: 16.9, sodium: 135, potassium: 3.4, creatinine: 128, urea: 9.4, egfr: 40, glucose: 9.8, alt: 268, ast: 301, alp: 236, ggt: 290, bilirubin: 58, lipase: 52, crp: 96, pct: 12.4, inr: 1.4, aptt: 36, ph: 7.29, pco2: 4.1, po2: 8.9, hco3: 17.6, be: -7.8, lactate: 4.1 }],
  ['2026-11-18T03:00:00+02:00', stay, { ph: 7.31, pco2: 4.3, po2: 10.8, hco3: 18.9, be: -6.1, lactate: 3.4, potassium: 3.6, glucose: 10.6 }],
  ['2026-11-18T07:00:00+02:00', stay, { hb: 112, wbc: 21.4, plt: 118, neut: 19.6, sodium: 136, potassium: 3.7, creatinine: 142, urea: 11.2, egfr: 35, calcium: 2.04, magnesium: 0.66, phosphate: 0.82, alt: 241, ast: 196, alp: 251, ggt: 302, bilirubin: 71, albumin: 29, crp: 212, pct: 18.7, inr: 1.5, aptt: 38, fibrinogen: 5.6, lactate: 2.6 }],
  ['2026-11-18T16:00:00+02:00', stay, { ph: 7.36, pco2: 4.8, po2: 11.6, hco3: 21.2, be: -3, lactate: 1.9, potassium: 3.9, glucose: 11.8, bilirubin: 52 }],
  ['2026-11-19T06:00:00+02:00', stay, { hb: 108, wbc: 16.2, plt: 104, sodium: 138, potassium: 3.7, creatinine: 118, urea: 10.1, egfr: 44, magnesium: 0.71, phosphate: 0.61, glucose: 12.4, alt: 168, ast: 102, alp: 214, ggt: 255, bilirubin: 38, albumin: 27, crp: 184, pct: 9.8, inr: 1.3, lactate: 1.4 }],
  ['2026-11-19T18:00:00+02:00', stay, { potassium: 3.5, magnesium: 0.88, phosphate: 0.52, glucose: 9.1 }],
  ['2026-11-20T06:00:00+02:00', stay, { hb: 106, wbc: 11.8, plt: 112, sodium: 139, potassium: 3.9, creatinine: 96, urea: 8.6, egfr: 57, magnesium: 0.84, phosphate: 0.74, glucose: 8.2, alt: 112, ast: 64, bilirubin: 26, albumin: 27, crp: 118, pct: 4.1, lactate: 1.1 }],
  ['2026-11-21T06:00:00+02:00', stay, { hb: 109, wbc: 9.4, plt: 146, sodium: 139, potassium: 4, creatinine: 84, urea: 7.1, egfr: 66, phosphate: 0.91, glucose: 7.2, alt: 81, ast: 46, alp: 162, ggt: 198, bilirubin: 21, crp: 72 }],
  ['2026-11-22T07:00:00+02:00', stay, { sodium: 138, potassium: 3.8, creatinine: 76, urea: 6, egfr: 76, phosphate: 0.96, crp: 48 }],
  ['2026-11-23T10:10:00+02:00', stay, { hb: 112, wbc: 8.4, plt: 236, sodium: 140, potassium: 4, creatinine: 72, egfr: 82, alt: 54, ast: 38, alp: 141, ggt: 172, bilirubin: 18, albumin: 30, crp: 31 }],
  ['2026-11-24T07:00:00+02:00', stay, { alt: 49, ast: 33, bilirubin: 17, crp: 22 }],
  ['2026-11-25T07:00:00+02:00', stay, { alt: 57, ast: 42, bilirubin: 19, albumin: 31, crp: 15 }],
  ['2026-11-26T07:00:00+02:00', stay, { sodium: 137, potassium: 3.7, creatinine: 75, urea: 5.9, egfr: 77 }],
  ['2026-11-27T07:00:00+02:00', stay, { alt: 66, ast: 45, alp: 148, ggt: 180, bilirubin: 20, crp: 11 }],
  ['2026-11-28T07:00:00+02:00', stay, { alt: 79, ast: 54, bilirubin: 21, crp: 9 }],
  ['2026-11-29T07:00:00+02:00', stay, { alt: 96, ast: 66, bilirubin: 23, crp: 11 }],
  ['2026-11-30T09:10:00+02:00', stay, { hb: 117, wbc: 9.2, sodium: 138, potassium: 3.8, creatinine: 76, egfr: 76, alt: 118, ast: 82, alp: 163, ggt: 212, bilirubin: 25, albumin: 33, crp: 14, lipase: 41 }],
  ['2026-12-01T07:00:00+02:00', stay, { hb: 118, wbc: 10.1, sodium: 137, potassium: 3.7, creatinine: 79, alt: 194, ast: 126, alp: 198, ggt: 279, bilirubin: 32, crp: 27 }],
].map(([time, encounterId, values]) => ({ time, encounterId, values }));

const icu = 'Liis Saar · Anaesthesia and intensive care';
const notes = [
  ['admission', '2026-11-09T09:00:00+02:00', stay, 'clinical', 'Admission assessment', 'Andres Mägi · Internal medicine', 'Three days of episodic right upper abdominal pain, nausea and reduced intake. Similar episode in September. Mild right upper quadrant tenderness without guarding. Afebrile. Penicillin rash confirmed. Liver results and inflammatory markers raised; renal function slightly above baseline. Ultrasound requested. Medication history checked with the patient.'],
  ['first-evening', '2026-11-09T20:00:00+02:00', stay, 'nursing', 'Evening nursing handover', 'Riina Org · Ward 4B', 'Nausea eased after prescribed antiemetic. Drank 600 mL this shift and passed urine independently. Pain 4/10 before relief, 2/10 afterwards. Peripheral cannula site clean. Daughter updated with patient consent.'],
  ['ultrasound-review', '2026-11-10T10:15:00+02:00', stay, 'clinical', 'Imaging reviewed', 'Siim Pärn · Internal medicine', 'Ultrasound shows mobile gallstones with borderline common bile duct prominence, without gallbladder inflammatory changes. Bilirubin remains raised despite improving pain. Discussed at ward round; MRCP requested to clarify the bile ducts. Patient informed of the investigation plan.'],
  ['nutrition', '2026-11-10T18:30:00+02:00', stay, 'nursing', 'Nutrition and fluid review', 'Jaana Ilves · Ward 4B', 'Ate about half of lunch and a small evening meal. No vomiting. Oral fluids encouraged in small amounts; food and fluid chart continued. Independently mobile. Reports anxiety about another admission; investigation plan explained.'],
  ['mrcp-review', '2026-11-11T15:00:00+02:00', stay, 'clinical', 'MRCP reviewed', 'Eleri Raud · Internal medicine', 'MRCP report reviewed with the radiologist: no retained duct stone or biliary dilatation. Liver results continue to fall. Abdomen soft with mild residual tenderness. Continue observation of intake and symptoms; surgical opinion requested about recurrent symptomatic gallstones.'],
  ['recovery', '2026-11-12T19:30:00+02:00', stay, 'nursing', 'Evening nursing handover', 'Riina Org · Ward 4B', 'No nausea or vomiting. Eating small meals; intake remains below usual. Pain 1/10 at rest. Walked along the corridor independently. Patient would like written information about follow-up and whom to contact if pain returns.'],
  ['surgical-opinion', '2026-11-13T11:00:00+02:00', stay, 'consultation', 'Surgical consultation', 'Mart Kask · General surgery', 'Recurrent episodes of pain with gallstones on imaging. No retained common bile duct stone on MRCP. Discussed elective gallbladder surgery assessment after recovery. Continue medical investigation and nutritional support; repeat surgical review if symptoms persist. No procedure date confirmed.'],
  ['weekend', '2026-11-14T09:30:00+02:00', stay, 'clinical', 'Morning review', 'Andres Mägi · Internal medicine', 'Pain-free overnight and liver results improving. Oral intake still variable, so continue food and fluid monitoring. IV fluids completed. Home amlodipine and omeprazole reconciled. Plan discharge once tolerating regular meals with follow-up blood tests arranged.'],
  ['pre-discharge', '2026-11-15T18:00:00+02:00', stay, 'nursing', 'Nutrition and fluid review', 'Jaana Ilves · Ward 4B', 'Still tolerating only small meals. Abdominal discomfort recurred when the lunch portion was increased. Independent with washing and dressing but tires on longer walks. Food and fluid chart continued. Patient and spouse understand that discharge depends on more reliable intake and symptom control.'],
  ['discharge', '2026-11-16T11:00:00+02:00', stay, 'clinical', 'Progress review', 'Eleri Raud · Internal medicine', 'ALT fell from 326 to 64 U/L and bilirubin from 42 to 16 µmol/L. Ultrasound showed gallstones; MRCP showed no retained duct stone. Pain is mild at rest but recurs after larger meals, with intake below requirements. Continue inpatient nutritional support and observation. Discharge deferred until intake and symptoms are stable.'],
  ['intake', '2026-11-17T18:30:00+02:00', stay, 'nursing', 'Nutrition and fluid review', 'Riina Org · Ward 4B', 'Ate less than half of the main meals. Accepted oral supplement drinks in small portions. No vomiting. Fluid balance and weight monitoring continued. Walked to the bathroom independently; rests between longer walks.'],
  ['deterioration', '2026-11-17T22:15:00+02:00', stay, 'clinical', 'Medical emergency review', 'Rasmus Kuusk · Internal medicine', 'Called at 21:40 for rigors, new confusion and low blood pressure. Temperature 39.4 °C, heart rate 128/min, blood pressure 82/46 mmHg, respiratory rate 26/min, SpO₂ 91% on air; NEWS2 16. Jaundiced, with right upper quadrant tenderness. Suspected acute cholangitis with septic shock. Two sets of blood cultures taken, then meropenem (penicillin allergy) and 1,000 mL Ringer’s lactate over 30 minutes. Oxygen 4 L/min by nasal cannula. Lactate 4.1 mmol/L. Intensive care outreach called; patient and spouse informed.'],
  ['icu-admission', '2026-11-17T23:45:00+02:00', stay, 'clinical', 'Intensive care admission', icu, 'Admitted from Ward 4B with acute cholangitis (Tokyo grade III) and septic shock. Mean arterial pressure 58 mmHg after 1.5 L of crystalloid; noradrenaline started. Ultrasound-guided right internal jugular central venous catheter and left radial arterial line inserted. Bilirubin 58 µmol/L, creatinine 128 µmol/L, platelets 142 ×10⁹/L, lactate 4.1 mmol/L. Meropenem continued after microbiology advice because of the penicillin allergy. Documented difficult airway at the September ERCP (Cormack–Lehane grade 3, videolaryngoscope). Plan: urgent ERCP for biliary drainage in the morning, mean arterial pressure 65 mmHg or more, hourly urine output, nil by mouth, home amlodipine and omeprazole held. Spouse updated by telephone.'],
  ['icu-night', '2026-11-18T07:15:00+02:00', stay, 'nursing', 'Intensive care nursing handover', 'Piret Nõmm · ICU', 'Noradrenaline titrated between 0.08 and 0.14 µg/kg/min to keep the mean arterial pressure at 65 mmHg or more; 0.10 at handover. Urine output 25–40 mL/h via urinary catheter. Temperature down from 39.2 to 38.2 °C after IV paracetamol. Intermittently confused, reorients easily. Central and arterial line sites clean. Nil by mouth; prepared for ERCP. Fluid balance about +1.7 L since the evening review.'],
  ['icu-day1', '2026-11-18T17:30:00+02:00', stay, 'clinical', 'Intensive care review', icu, 'ERCP this morning: purulent bile, common bile duct stone extracted and a plastic stent placed. Airway managed as planned. Noradrenaline weaned from 0.14 to 0.06 µg/kg/min since the procedure; lactate 4.1 → 1.9 mmol/L. Remains drowsy and confused at times, with an unsafe swallow, so a nasogastric tube was placed at 15:30; position confirmed on chest radiograph. Magnesium 0.66 mmol/L replaced IV. Poor intake for over a week: high refeeding risk. Plan: thiamine before feeding, trophic nasogastric feed from tomorrow with twice-daily phosphate checks, enoxaparin tonight, continue meropenem.'],
  ['icu-day2', '2026-11-19T10:30:00+02:00', stay, 'clinical', 'Intensive care ward round', icu, 'Noradrenaline 0.04 µg/kg/min and falling; plan to stop today. Blood cultures from 17 November show no growth so far. Bilirubin 71 → 38 µmol/L, CRP 184 mg/L (peak 212), creatinine improving with urine output above 0.5 mL/kg/h. Glucose 11–13 mmol/L as feeding starts: soluble insulin infusion by protocol. Trophic feed 20 mL/h via nasogastric tube; gastric aspirate 180 mL at 06:00, so metoclopramide as needed. Paracetamol moves to the nasogastric tube today and omeprazole tomorrow; lactulose for constipation. Phosphate 0.61 mmol/L: recheck this evening and replace.'],
  ['icu-nursing-19', '2026-11-19T19:30:00+02:00', stay, 'nursing', 'Intensive care nursing handover', 'Piret Nõmm · ICU', 'Noradrenaline stopped at 16:00; mean arterial pressure 70–78 mmHg since. Feed at 20 mL/h, aspirate 60 mL at 18:00, returned. Insulin infusion 1–2 IU/h with capillary glucose 8–10 mmol/L. Alert and oriented for most of the afternoon. Mouth care and two-hourly repositioning; skin intact. Phosphate replacement starts at 20:00 via the central line. Spouse visited.'],
  ['icu-day3', '2026-11-20T10:00:00+02:00', stay, 'clinical', 'Intensive care ward round', icu, 'Off vasopressors for 18 hours; blood pressure rising towards her usual values. Alert and oriented, CAM-ICU negative. Feed increased to the target of 60 mL/h (about 20 kcal/kg/day) with low aspirates. Phosphate 0.74 mmol/L after replacement. Insulin infusion to stop this evening as feed and glucose stabilise. Arterial line removed. Plan transfer to Ward 4B tomorrow after a swallow assessment; home amlodipine to restart via the tube.'],
  ['icu-transfer', '2026-11-21T11:30:00+02:00', stay, 'clinical', 'Intensive care discharge summary', icu, 'Intensive care 17–21 November for acute cholangitis with septic shock. Noradrenaline for 40 hours (peak 0.14 µg/kg/min). Urgent ERCP on 18 November: stone extracted and a plastic biliary stent placed; difficult airway managed with a videolaryngoscope. Blood cultures no growth. Bilirubin 71 → 21 µmol/L, CRP 212 → 72 mg/L, creatinine 142 → 84 µmol/L. Swallow screen passed this morning: soft diet with supplements, nasogastric feed overnight until intake is adequate. Medicines: meropenem until 24 November 14:00 (7 days), enoxaparin, paracetamol and lactulose via the tube; amlodipine given via the tube today and orally from tomorrow; omeprazole orally from tomorrow. Central line and urinary catheter removed. Gastroenterology to plan stent removal or exchange; surgical review for interval cholecystectomy.'],
  ['ward-return', '2026-11-21T19:00:00+02:00', stay, 'nursing', 'Evening nursing handover', 'Jaana Ilves · Ward 4B', 'Returned from intensive care at 14:00 to bed 12. Observations stable on air. Nasogastric feed running at 60 mL/h overnight; tube position checked by aspirate pH before restarting. Ate a few spoons of soup and drank 200 mL. Peripheral cannula for meropenem, site clean. Sat out in the chair with the help of one; tires quickly. Passed urine since catheter removal. Patient and spouse updated on the plan.'],
  ['tube-removed', '2026-11-22T11:00:00+02:00', stay, 'nursing', 'Nutrition and fluid review', 'Riina Org · Ward 4B', 'Ate half of breakfast and two supplement drinks since yesterday evening; dietitian agreed to stop tube feeding. Nasogastric tube removed at 10:00 without difficulty. Food and fluid chart continued; weigh twice weekly. Walked to the bathroom with a frame.'],
  ['surgery-clinic', '2026-11-23T10:45:00+02:00', stay, 'consultation', 'Surgical consultation', 'Mart Kask · General surgery', 'Reviewed on the ward after the intensive care stay for cholangitis. Discussed gallstones, the stented bile duct, the proposed interval cholecystectomy, alternatives and expected recovery. Operation to be planned once she has recovered from sepsis and her nutrition has improved. Patient wishes to discuss the options with family.'],
  ['investigation-plan', '2026-11-24T11:00:00+02:00', stay, 'clinical', 'Progress review', 'Eleri Raud · Internal medicine', 'Meropenem course completes today. Recovering after the intensive care stay, but upper abdominal symptoms are limiting intake. Enoxaparin stopped as she is walking on the ward. Reviewed medication history and prior investigations. Continue nutritional support; plan repeat imaging and endoscopic assessment if symptoms persist.'],
  ['mobilisation', '2026-11-26T18:30:00+02:00', stay, 'nursing', 'Evening nursing handover', 'Riina Org · Ward 4B', 'Walked two short lengths of the corridor with rest between. Independent with personal care. Food chart shows variable intake; evening supplement accepted. No vomiting or new fever. Patient remains on the ward awaiting further assessment.'],
  ['rising-results', '2026-11-28T09:30:00+02:00', stay, 'clinical', 'Laboratory follow-up', 'Andres Mägi · Internal medicine', 'ALT and bilirubin are rising gradually again. Patient describes recurrent discomfort after meals but is comfortable at rest. No fever or guarding. Repeat abdominal ultrasound requested and the investigation plan discussed with the patient.'],
  ['recurrence', '2026-11-30T09:45:00+02:00', stay, 'clinical', 'Laboratory follow-up', 'Andres Mägi · Internal medicine', 'Two brief episodes of upper abdominal pain after meals over the weekend. No fever or vomiting. ALT and bilirubin have risen again. Repeat ultrasound shows gallstones and the biliary stent without duct dilatation. Surgical team updated; serial blood tests and further inpatient assessment planned.'],
  ['december-review', '2026-12-01T10:00:00+02:00', stay, 'clinical', 'Progress review', 'Eleri Raud · Internal medicine', 'Upper abdominal symptoms and liver results have worsened over the past few days. Repeat liver, renal and inflammatory tests planned for tomorrow. Continue intake monitoring and reassess the need for IV fluids. Gastroscopy remains part of the investigation plan.'],
].map(([id, time, encounterId, kind, title, author, body]) => ({ id: `note-maya-nov-${id}`, time, encounterId, kind, title, author, body }));

const imaging = [
  { id: 'image-maya-nov-us', title: 'Abdominal ultrasound', modality: 'Ultrasound', time: '2026-11-09T13:00:00+02:00', encounterId: stay, status: 'Final', indication: 'Recurrent right upper abdominal pain and raised bilirubin.', findings: 'Several mobile gallstones. Gallbladder wall 2 mm with no pericholecystic fluid. Common bile duct measures 7 mm; distal duct partly obscured by bowel gas. No intrahepatic duct dilatation. Mildly increased liver echotexture.', impression: 'Cholelithiasis without sonographic inflammatory changes. Borderline duct prominence; distal duct not fully visualised.', author: 'Indrek Lill · Consultant radiologist', requester: 'Andres Mägi', measurements: { cbd: 7 }, doseMsv: 0 },
  { id: 'image-maya-nov-mrcp', title: 'MRCP', modality: 'MRI', time: '2026-11-11T11:00:00+02:00', encounterId: stay, status: 'Final', indication: 'Persistent cholestatic liver results and incompletely visualised distal bile duct on ultrasound.', technique: 'Non-contrast MRI with heavily T2-weighted cholangiographic sequences.', findings: 'Common bile duct measures 5 mm with no filling defect. No intrahepatic duct dilatation. Multiple gallbladder stones. Pancreatic duct is not dilated. No peripancreatic fluid collection.', impression: 'Cholelithiasis. No retained common bile duct stone or biliary dilatation.', author: 'Tõnu Rebane · Consultant radiologist', requester: 'Eleri Raud', measurements: { cbd: 5 }, doseMsv: 0 },
  { id: 'image-maya-nov-icu-cxr', title: 'Chest radiograph', modality: 'Radiograph', time: '2026-11-18T16:10:00+02:00', encounterId: stay, status: 'Final', indication: 'Position of new nasogastric tube and right internal jugular central venous catheter.', technique: 'Supine portable AP radiograph in intensive care.', findings: 'Nasogastric tube passes below the diaphragm with its tip in the gastric body. Right internal jugular central venous catheter tip at the cavoatrial junction. Plastic biliary stent projected over the right upper quadrant. Small bibasal atelectasis. No pneumothorax or pleural effusion.', impression: 'Nasogastric tube in the stomach; safe to use. Central venous catheter satisfactorily placed. No pneumothorax.', author: 'Tõnu Rebane · Consultant radiologist', requester: 'Liis Saar', doseMsv: 0.02 },
  { id: 'image-maya-nov-repeat-us', title: 'Abdominal ultrasound', modality: 'Ultrasound', time: '2026-11-30T09:30:00+02:00', encounterId: stay, status: 'Final', indication: 'Recurrent pain and rising liver results during the current admission.', findings: 'Mobile gallstones again demonstrated. No wall thickening or pericholecystic fluid. Plastic stent in the common bile duct with a little pneumobilia; the duct measures 5 mm. No intrahepatic duct dilatation. No free fluid.', impression: 'Cholelithiasis. Biliary stent in place without duct dilatation.', author: 'Indrek Lill · Consultant radiologist', requester: 'Andres Mägi', measurements: { cbd: 5 }, doseMsv: 0 },
];

// Prescriptions of the stay that have ended. The ICU set covers every route: IV boluses and infusions, a titrated
// vasopressor, insulin by protocol, electrolyte additives, subcutaneous, and tablets and feed via the nasogastric tube.
const nor = { unit: 'mcg/kg/min', rate: 0.08, min: 0.02, max: 0.5, target: 'Mean arterial pressure 65 mmHg or more', mcgPerMl: 80, weightKg: 72 };
const fluid = (rate, ...additives) => ({ unit: 'mL/h', rate, additives });
const medications = [
  { id: 'nov-saline', drugId: 'saline', name: 'Sodium chloride 0.9%', form: 'Infusion', dose: '1,000 mL', route: 'IV', frequency: 'Single administration', infusion: fluid(125), start: '2026-11-09T09:00:00+02:00', end: '2026-11-09T17:00:00+02:00', indication: 'Reduced intake on admission', author: 'Andres Mägi' },
  { id: 'nov-ondansetron', drugId: 'ondansetron', name: 'Ondansetron', form: 'Injection', dose: '4 mg', route: 'IV', frequency: 'Every 8 hours as needed', start: '2026-11-09T09:00:00+02:00', end: '2026-11-12T09:00:00+02:00', indication: 'Nausea', author: 'Andres Mägi' },
  { id: 'nov-paracetamol', drugId: 'paracetamol', name: 'Paracetamol', form: 'Tablet', dose: '500 mg', route: 'Oral', frequency: 'Every 6 hours as needed', start: '2026-11-09T10:00:00+02:00', end: '2026-11-16T12:00:00+02:00', indication: 'Abdominal pain', author: 'Eleri Raud' },
  { id: 'icu-ringer-bolus', drugId: 'ringer', name: "Ringer's lactate", form: 'Infusion', dose: '1,000 mL', route: 'IV', frequency: 'Single administration', infusion: fluid(2000), start: '2026-11-17T21:50:00+02:00', end: '2026-11-17T22:20:00+02:00', indication: 'Septic shock · fluid resuscitation', author: 'Rasmus Kuusk' },
  { id: 'icu-meropenem', drugId: 'meropenem', name: 'Meropenem', form: 'Infusion', dose: '1 g', route: 'IV', frequency: 'Every 8 hours', times: ['06:00', '14:00', '22:00'], start: '2026-11-17T22:00:00+02:00', end: '2026-11-24T22:00:00+02:00', indication: 'Acute cholangitis with septic shock · penicillin allergy (rash)', author: 'Liis Saar', approvalReason: 'Septic shock with penicillin allergy; microbiology advice' },
  { id: 'icu-ringer-bolus-2', drugId: 'ringer', name: "Ringer's lactate", form: 'Infusion', dose: '500 mL', route: 'IV', frequency: 'Single administration', infusion: fluid(1000), start: '2026-11-17T23:20:00+02:00', end: '2026-11-17T23:50:00+02:00', indication: 'Septic shock · fluid resuscitation', author: 'Liis Saar' },
  { id: 'icu-noradrenaline', drugId: 'noradrenaline', name: 'Noradrenaline', form: 'Syringe driver', dose: '4 mg in 50 mL', route: 'IV', frequency: 'Continuous', infusion: nor, start: '2026-11-17T23:40:00+02:00', end: '2026-11-19T16:00:00+02:00', indication: 'Septic shock', author: 'Liis Saar' },
  { id: 'icu-morphine', drugId: 'morphine', name: 'Morphine', form: 'Injection', dose: '2.5 mg', route: 'IV', frequency: 'Every 4 hours as needed', start: '2026-11-17T23:45:00+02:00', end: '2026-11-21T14:00:00+02:00', indication: 'Abdominal pain', author: 'Liis Saar' },
  { id: 'icu-paracetamol-iv', drugId: 'paracetamol', name: 'Paracetamol', form: 'Infusion', dose: '1 g', route: 'IV', frequency: 'Every 6 hours', times: ['00:00', '06:00', '12:00', '18:00'], start: '2026-11-18T00:00:00+02:00', end: '2026-11-19T12:00:00+02:00', indication: 'Fever and pain', author: 'Liis Saar' },
  { id: 'icu-ringer-maintenance', drugId: 'ringer', name: "Ringer's lactate", form: 'Infusion', dose: '1,000 mL', route: 'IV', frequency: 'Continuous', infusion: fluid(80, { id: 'kcl', name: 'Potassium chloride 7.4%', amount: '20 mL', mmol: 20 }), start: '2026-11-18T02:00:00+02:00', end: '2026-11-20T10:00:00+02:00', indication: 'Maintenance fluids while nil by mouth', author: 'Liis Saar' },
  { id: 'icu-omeprazole-iv', drugId: 'omeprazole', name: 'Omeprazole', form: 'Infusion', dose: '40 mg', route: 'IV', frequency: 'Once daily', times: ['08:00'], start: '2026-11-18T08:00:00+02:00', end: '2026-11-19T12:00:00+02:00', indication: 'Stress ulcer prophylaxis · home omeprazole held', author: 'Liis Saar' },
  { id: 'icu-magnesium', drugId: 'saline', name: 'Sodium chloride 0.9%', form: 'Infusion', dose: '250 mL', route: 'IV', frequency: 'Single administration', infusion: fluid(125, { id: 'magnesium', name: 'Magnesium sulfate 25%', amount: '10 mL', mmol: 10 }), start: '2026-11-18T09:00:00+02:00', end: '2026-11-18T11:00:00+02:00', indication: 'Low magnesium', author: 'Liis Saar' },
  { id: 'icu-enoxaparin', drugId: 'enoxaparin', name: 'Enoxaparin', form: 'Prefilled syringe', dose: '40 mg', route: 'Subcutaneous', frequency: 'Once daily', times: ['21:00'], dosingIntent: 'prophylaxis', start: '2026-11-18T18:00:00+02:00', end: '2026-11-24T12:00:00+02:00', indication: 'Venous thromboembolism prophylaxis', author: 'Liis Saar' },
  { id: 'icu-thiamine', drugId: 'saline', name: 'Sodium chloride 0.9%', form: 'Infusion', dose: '250 mL', route: 'IV', frequency: 'Single administration', infusion: fluid(250, { id: 'thiamine', name: 'Thiamine', amount: '200 mg', mmol: null }), start: '2026-11-19T08:30:00+02:00', end: '2026-11-19T09:30:00+02:00', indication: 'Refeeding risk before enteral feeding', author: 'Liis Saar' },
  { id: 'icu-insulin', drugId: 'insulin', name: 'Soluble insulin', form: 'Syringe driver', dose: '50 IU in 50 mL', route: 'IV', frequency: 'Continuous', infusion: { unit: 'IU/h', rate: 2, min: 0.5, max: 10, target: 'Glucose 6–10 mmol/L', unitsPerMl: 1, protocol: 'insulin' }, start: '2026-11-19T09:00:00+02:00', end: '2026-11-20T20:00:00+02:00', indication: 'Stress hyperglycaemia during feeding', author: 'Liis Saar' },
  { id: 'icu-feed-trophic', drugId: 'enteral-feed', name: 'Enteral feed 1.0 kcal/mL', form: 'Feed bag', dose: '500 mL', route: 'Nasogastric', frequency: 'Continuous', infusion: fluid(20), start: '2026-11-19T10:00:00+02:00', end: '2026-11-20T10:00:00+02:00', indication: 'Trophic feeding · unsafe swallow', author: 'Liis Saar' },
  { id: 'icu-metoclopramide', drugId: 'metoclopramide', name: 'Metoclopramide', form: 'Injection', dose: '10 mg', route: 'IV', frequency: 'Every 8 hours as needed', start: '2026-11-19T10:30:00+02:00', end: '2026-11-21T14:00:00+02:00', indication: 'Gastric aspirate over 150 mL', author: 'Liis Saar' },
  { id: 'icu-paracetamol-ng', drugId: 'paracetamol', name: 'Paracetamol', form: 'Soluble tablet', dose: '1 g', route: 'Nasogastric', frequency: 'Every 6 hours', times: ['00:00', '06:00', '12:00', '18:00'], start: '2026-11-19T12:00:00+02:00', end: '2026-11-22T00:00:00+02:00', indication: 'Fever and pain', author: 'Liis Saar' },
  { id: 'icu-lactulose-ng', drugId: 'lactulose', name: 'Lactulose', form: 'Oral solution', dose: '15 mL', route: 'Nasogastric', frequency: 'Twice daily', times: ['08:00', '20:00'], start: '2026-11-19T20:00:00+02:00', end: '2026-11-22T10:00:00+02:00', indication: 'Constipation', author: 'Liis Saar' },
  { id: 'icu-phosphate', drugId: 'glucose', name: 'Glucose 5%', form: 'Infusion', dose: '500 mL', route: 'IV', frequency: 'Single administration', infusion: fluid(83, { id: 'phosphate', name: 'Sodium glycerophosphate', amount: '20 mL', mmol: 20 }), start: '2026-11-19T20:00:00+02:00', end: '2026-11-20T02:00:00+02:00', indication: 'Refeeding hypophosphataemia', author: 'Liis Saar' },
  { id: 'icu-omeprazole-ng', drugId: 'omeprazole', name: 'Omeprazole', form: 'Dispersible tablet', dose: '20 mg', route: 'Nasogastric', frequency: 'Once daily', times: ['08:00'], start: '2026-11-20T08:00:00+02:00', end: '2026-11-21T14:00:00+02:00', indication: 'Home omeprazole via the feeding tube', author: 'Liis Saar' },
  { id: 'icu-feed-target', drugId: 'enteral-feed', name: 'Enteral feed 1.0 kcal/mL', form: 'Feed bag', dose: '1,000 mL', route: 'Nasogastric', frequency: 'Continuous', infusion: fluid(60), start: '2026-11-20T10:00:00+02:00', end: '2026-11-22T08:00:00+02:00', indication: 'Target 20 kcal/kg/day · unsafe swallow', author: 'Liis Saar' },
  { id: 'icu-amlodipine-ng', drugId: 'amlodipine', name: 'Amlodipine', form: 'Tablet', dose: '5 mg', route: 'Nasogastric', frequency: 'Once daily', times: ['08:00'], start: '2026-11-21T08:00:00+02:00', end: '2026-11-21T14:00:00+02:00', indication: 'Hypertension · tablet crushed via the feeding tube', author: 'Liis Saar' },
].map(item => ({ ...item, encounterId: stay, status: 'Completed' }));
// Home medicines held from the septic shock until the return to the ward.
const icuHold = reason => ({ from: '2026-11-17T22:00:00+02:00', until: '2026-11-21T14:00:00+02:00', reason, by: 'Liis Saar', previousStatus: 'Active' });
// Pump entries of the ICU infusions (local time; rate in the prescription's unit) and the as-needed doses given.
const pump = (medicationId, by, entries) => entries.map(([clock, action, rate = null, reason = null, measuredValue]) => {
  const time = new Date(`2026-11-${clock}:00+02:00`).toISOString();
  return { id: `INF-MAYA-${medicationId}-${clock.replace(/\D/g, '')}`, patientId: 'DEMO-2048', medicationId, action, time, rate, reason, ...(measuredValue ? { measuredValue, nextCheckAt: new Date(Date.parse(time) + 3600000).toISOString() } : {}), by, recordedAt: time };
});
const infusionEvents = [
  ...pump('icu-ringer-bolus', 'Riina Org', [['17T21:50', 'started', 2000], ['17T22:20', 'stopped', null, 'Bolus given']]),
  ...pump('icu-ringer-bolus-2', 'Piret Nõmm', [['17T23:20', 'started', 1000], ['17T23:50', 'stopped', null, 'Bolus given']]),
  ...pump('icu-noradrenaline', 'Piret Nõmm', [
    ['17T23:40', 'started', 0.08], ['18T01:30', 'rate', 0.12, 'MAP 58 mmHg'], ['18T03:00', 'rate', 0.14, 'MAP 60 mmHg'], ['18T06:30', 'rate', 0.1, 'MAP 72 mmHg'],
    ['18T07:30', 'bag'], ['18T12:30', 'rate', 0.08, 'After ERCP, MAP 74 mmHg'], ['18T16:00', 'rate', 0.06, 'MAP 75 mmHg'], ['18T18:00', 'bag'],
    ['19T02:00', 'rate', 0.05, 'MAP 76 mmHg'], ['19T08:00', 'rate', 0.04, 'MAP 78 mmHg'], ['19T10:00', 'bag'], ['19T12:00', 'rate', 0.02, 'MAP 80 mmHg'], ['19T16:00', 'stopped', null, 'MAP 70 mmHg or more without support'],
  ]),
  ...pump('icu-ringer-maintenance', 'Piret Nõmm', [['18T02:00', 'started', 80], ['18T14:30', 'bag'], ['19T03:00', 'bag'], ['19T15:30', 'bag'], ['20T04:00', 'bag'], ['20T10:00', 'stopped', null, 'Feed at target']]),
  ...pump('icu-magnesium', 'Piret Nõmm', [['18T09:00', 'started', 125], ['18T11:00', 'stopped', null, 'Bag finished']]),
  ...pump('icu-thiamine', 'Piret Nõmm', [['19T08:30', 'started', 250], ['19T09:30', 'stopped', null, 'Bag finished']]),
  ...pump('icu-insulin', 'Piret Nõmm', [
    ['19T09:00', 'started', 2, null, 11.6], ['19T12:00', 'rate', 2, null, 10.4], ['19T15:00', 'rate', 1, null, 7.9], ['19T18:00', 'rate', 2, null, 9.1],
    ['19T22:00', 'rate', 1, null, 7.6], ['20T03:00', 'rate', 1, null, 7.2], ['20T08:00', 'rate', 1, null, 8], ['20T14:00', 'rate', 1, null, 6.8], ['20T20:00', 'stopped', null, 'Glucose stable on full feed'],
  ]),
  ...pump('icu-feed-trophic', 'Piret Nõmm', [['19T10:00', 'started', 20], ['20T10:00', 'stopped', null, 'Rate increased: new prescription']]),
  ...pump('icu-phosphate', 'Piret Nõmm', [['19T20:00', 'started', 83], ['20T02:00', 'stopped', null, 'Bag finished']]),
  ...pump('icu-feed-target', 'Piret Nõmm', [['20T10:00', 'started', 60], ['21T02:40', 'bag'], ['21T13:30', 'stopped', null, 'Transfer to Ward 4B']]),
  ...pump('icu-feed-target', 'Jaana Ilves', [['21T15:00', 'started', 60], ['22T08:00', 'stopped', null, 'Eating; tube feeding stopped']]),
];
const prn = (medicationId, clock, reason, by = 'Piret Nõmm') => ({ id: `${medicationId}@prn@2026-11-${clock}`, medicationId, patientId: 'DEMO-2048', plannedAt: null, action: 'given', time: new Date(`2026-11-${clock}:00+02:00`).toISOString(), reason, prn: true, by });
// Fixed fictional administration rounds in November and December 2026, before the
// opening day of the demo. These entries are independent of the clock and orders.
function rounds(patientId, medicationId, dates, hours) {
  return dates.flatMap(date => hours.map(hour => {
    const slot = `2026-${date}T${hour}:00`;
    const time = new Date(slot + ':00+02:00').toISOString();
    return { id: `${medicationId}@${slot}`, medicationId, patientId, plannedAt: time,
      action: 'given', time, by: 'Nursing medication record', reason: null, source: true };
  }));
}
const wardDays = ['11-27', '11-28', '11-29', '11-30', '12-01', '12-02', '12-03'];
export const leoDoseRecords = [
  ...rounds('DEMO-2051', 'leo-med', wardDays, ['08']),
  ...rounds('DEMO-2051', 'leo-atorvastatin', wardDays, ['22']),
];
const mayaWardDays = ['11-09', '11-10', '11-11', '11-12', '11-13', '11-14', '11-15', '11-16', '11-17',
  '11-22', '11-23', '11-24', '11-25', '11-26', ...wardDays];
const doseRecords = [
  ...rounds('DEMO-2048', 'med-amlodipine', mayaWardDays, ['08']),
  ...rounds('DEMO-2048', 'med-omeprazole', mayaWardDays, ['08']),
  ...rounds('DEMO-2048', 'med-enoxaparin', ['12-02', '12-03'], ['21']),
  ...rounds('DEMO-2048', 'icu-meropenem', ['11-17'], ['22']),
  ...rounds('DEMO-2048', 'icu-meropenem', ['11-18', '11-19', '11-20', '11-21', '11-22', '11-23'], ['06', '14', '22']),
  ...rounds('DEMO-2048', 'icu-meropenem', ['11-24'], ['06', '14']),
  ...rounds('DEMO-2048', 'icu-paracetamol-iv', ['11-18'], ['00', '06', '12', '18']),
  ...rounds('DEMO-2048', 'icu-paracetamol-iv', ['11-19'], ['00', '06']),
  ...rounds('DEMO-2048', 'icu-omeprazole-iv', ['11-18', '11-19'], ['08']),
  ...rounds('DEMO-2048', 'icu-enoxaparin', ['11-18', '11-19', '11-20', '11-21', '11-22', '11-23'], ['21']),
  ...rounds('DEMO-2048', 'icu-paracetamol-ng', ['11-19'], ['12', '18']),
  ...rounds('DEMO-2048', 'icu-paracetamol-ng', ['11-20', '11-21'], ['00', '06', '12', '18']),
  ...rounds('DEMO-2048', 'icu-lactulose-ng', ['11-19'], ['20']),
  ...rounds('DEMO-2048', 'icu-lactulose-ng', ['11-20', '11-21'], ['08', '20']),
  ...rounds('DEMO-2048', 'icu-lactulose-ng', ['11-22'], ['08']),
  ...rounds('DEMO-2048', 'icu-omeprazole-ng', ['11-20', '11-21'], ['08']),
  ...rounds('DEMO-2048', 'icu-amlodipine-ng', ['11-21'], ['08']),
  prn('icu-morphine', '18T00:30', 'Abdominal pain NRS 7'), prn('icu-morphine', '18T05:10', 'Abdominal pain NRS 6'), prn('icu-morphine', '18T14:00', 'Pain after ERCP NRS 5'), prn('icu-morphine', '19T09:30', 'Pain on repositioning NRS 5'),
  prn('icu-metoclopramide', '19T06:30', 'Gastric aspirate 180 mL'), prn('icu-metoclopramide', '19T14:30', 'Gastric aspirate 160 mL'),
];
const holds = {
  'med-amlodipine': [icuHold('Septic shock on noradrenaline; nil by mouth')],
  'med-omeprazole': [icuHold('Given IV and via the nasogastric tube in intensive care')],
};

const vitals = [
  ['2026-11-09', stay, 96, 142, 84, 18, 97, 37.5],
  ['2026-11-10', stay, 88, 136, 82, 17, 98, 37.2],
  ['2026-11-11', stay, 82, 132, 78, 16, 98, 37.0],
  ['2026-11-12', stay, 80, 130, 78, 16, 98, 36.9],
  ['2026-11-13', stay, 76, 128, 76, 15, 98, 36.8],
  ['2026-11-14', stay, 74, 126, 76, 15, 98, 36.7],
  ['2026-11-15', stay, 76, 128, 78, 16, 98, 36.8],
  ['2026-11-16', stay, 72, 126, 74, 15, 98, 36.7],
  ['2026-11-17', stay, 76, 126, 76, 16, 98, 36.8],
  ['2026-11-22', stay, 82, 134, 80, 16, 98, 37.0],
  ['2026-11-23', stay, 78, 130, 78, 16, 98, 36.8],
  ['2026-11-24', stay, 78, 132, 78, 16, 98, 36.8],
  ['2026-11-25', stay, 80, 130, 80, 16, 98, 36.9],
  ['2026-11-26', stay, 78, 128, 78, 15, 98, 36.8],
  ['2026-11-27', stay, 82, 132, 80, 16, 98, 36.9],
  ['2026-11-28', stay, 84, 134, 80, 16, 98, 37.0],
  ['2026-11-29', stay, 86, 136, 82, 17, 98, 37.1],
  ['2026-11-30', stay, 84, 134, 80, 16, 98, 37.0],
  ['2026-12-01', stay, 90, 140, 84, 17, 97, 37.2],
  ['2026-12-02', stay, 94, 146, 86, 18, 97, 37.4],
  ['2026-12-03', stay, 86, 136, 82, 16, 98, 37.1],
].flatMap(([date, encounterId, heartRate, systolic, diastolic, respiratoryRate, spo2, temperature]) => ['10:00', '18:00'].map((clock, index) => ({
  id: `vitals-maya-${date}-${clock.replace(':', '')}`, patientId: 'DEMO-2048', encounterId,
  round: `${date}T${clock}:00+02:00`, time: `${date}T${clock}:00+02:00`,
  values: { heartRate: heartRate - index * 2, systolic, diastolic, respiratoryRate, spo2, temperature, oxygen: false, consciousness: 'A' },
  by: index ? 'Riina Org' : 'Jaana Ilves', status: 'Recorded',
})));
// Intensive care: two-hourly sets interpolated between these points (local time; heart rate, blood pressure,
// respiratory rate, SpO₂, temperature, supplemental oxygen, ACVPU).
const icuPoints = [
  ['2026-11-17T22:00', 126, 84, 48, 26, 93, 39.2, true, 'C'],
  ['2026-11-18T00:00', 118, 92, 52, 24, 95, 38.9, true, 'C'],
  ['2026-11-18T04:00', 112, 98, 56, 22, 96, 38.6, true, 'C'],
  ['2026-11-18T08:00', 106, 104, 58, 21, 96, 38.2, true, 'C'],
  ['2026-11-18T12:00', 98, 108, 60, 20, 97, 37.9, true, 'C'],
  ['2026-11-18T18:00', 94, 112, 62, 19, 97, 37.8, true, 'C'],
  ['2026-11-19T00:00', 90, 114, 64, 18, 97, 37.6, true, 'C'],
  ['2026-11-19T08:00', 88, 118, 66, 18, 97, 37.5, true, 'A'],
  ['2026-11-19T16:00', 86, 122, 68, 17, 97, 37.3, false, 'A'],
  ['2026-11-20T00:00', 84, 128, 72, 17, 97, 37.2, false, 'A'],
  ['2026-11-20T08:00', 84, 136, 76, 16, 97, 37.1, false, 'A'],
  ['2026-11-20T20:00', 82, 146, 84, 16, 98, 37.0, false, 'A'],
  ['2026-11-21T08:00', 80, 142, 82, 16, 98, 36.9, false, 'A'],
  ['2026-11-21T12:00', 80, 138, 80, 16, 98, 36.9, false, 'A'],
].map(([clock, ...values]) => [Date.parse(`${clock}:00+02:00`), values]);
const localClock = ms => new Date(ms + 2 * 3600000).toISOString().slice(0, 16);
const icuVitals = icuPoints.flatMap(([from, a], index) => {
  const [to, b] = icuPoints[index + 1] || [from + 1, a], sets = [];
  for (let at = from; at < to; at += 2 * 3600000) {
    const share = (at - from) / (to - from), mix = (i, decimals = 0) => Number((a[i] + (b[i] - a[i]) * share).toFixed(decimals));
    sets.push({
      id: `vitals-maya-icu-${localClock(at).replace(/[-:T]/g, '')}`, patientId: 'DEMO-2048', encounterId: stay, time: `${localClock(at)}:00+02:00`,
      values: { heartRate: mix(0), systolic: mix(1), diastolic: mix(2), respiratoryRate: mix(3), spo2: mix(4), temperature: mix(5, 1), oxygen: a[6], consciousness: a[7] },
      by: 'Piret Nõmm', status: 'Recorded',
    });
  }
  return sets;
});
vitals.push(
  { id: 'vitals-maya-2026-11-17-2140', patientId: 'DEMO-2048', encounterId: stay, time: '2026-11-17T21:40:00+02:00', values: { heartRate: 128, systolic: 82, diastolic: 46, respiratoryRate: 26, spo2: 91, temperature: 39.4, oxygen: false, consciousness: 'C' }, by: 'Riina Org', status: 'Recorded' },
  ...icuVitals,
  { id: 'vitals-maya-2026-11-21-1800', patientId: 'DEMO-2048', encounterId: stay, round: '2026-11-21T18:00:00+02:00', time: '2026-11-21T18:00:00+02:00', values: { heartRate: 84, systolic: 136, diastolic: 80, respiratoryRate: 16, spo2: 98, temperature: 37, oxygen: false, consciousness: 'A' }, by: 'Jaana Ilves', status: 'Recorded' },
);

const events = [
  ...notes.map(note => ({ id: `event-${note.id}`, encounterId: note.encounterId, time: note.time, label: note.title, type: 'note', status: 'Done', detail: note.author, noteId: note.id })),
  ...imaging.map(report => ({ id: `event-${report.id}`, encounterId: report.encounterId, time: report.time, label: report.title, type: 'imaging', status: 'Done', detail: 'Final report available', reportId: report.id, requestingClinician: report.requester })),
  ...medications.map(medication => ({ id: `event-${medication.id}`, encounterId: stay, time: medication.start, label: medication.name, type: 'medication', status: 'Done', detail: `${medication.dose} · ${medication.route}`, medicationId: medication.id })),
  { id: 'event-maya-icu-transfer', encounterId: stay, time: '2026-11-17T23:10:00+02:00', label: 'Transferred to ICU', wardFrom: 'Ward 4B', wardTo: 'ICU', type: 'encounter', status: 'Done', detail: 'Anaesthesia and intensive care · ICU bed 2 · septic shock' },
  { id: 'event-maya-icu-ercp', encounterId: stay, time: '2026-11-18T10:20:00+02:00', label: 'ERCP with stone extraction and stent', type: 'procedure', status: 'Done', detail: 'Signed procedure report available', plannedAt: '2026-11-18T10:00:00+02:00', indication: 'Acute cholangitis with septic shock: urgent biliary drainage.', result: 'Under general anaesthesia (Liis Saar); intubated at the first attempt with a videolaryngoscope, Cormack–Lehane grade 3 as before. Previous sphincterotomy patent. Purulent bile drained from a dilated common bile duct. One 8 mm stone extracted with a balloon; occlusion cholangiogram showed no further filling defect. 10 Fr × 7 cm plastic biliary stent placed. Extubated in the endoscopy suite and returned to intensive care on noradrenaline 0.08 µg/kg/min. This is a fictional example procedure report.', author: 'Kaido Roos · Endoscopy' },
  { id: 'event-maya-ward-return', encounterId: stay, time: '2026-11-21T14:00:00+02:00', label: 'Transferred to Ward 4B', wardFrom: 'ICU', wardTo: 'Ward 4B', type: 'encounter', status: 'Done', detail: 'Internal medicine · Bed 12 · from intensive care' },
];

export const mayaHistory = { samples, notes, imaging, medications, holds, infusionEvents, doseRecords, vitals, events };
