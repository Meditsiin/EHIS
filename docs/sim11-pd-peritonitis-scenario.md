# SIM11: PD peritonitis with MRSA sepsis in a multimorbid dialysis patient

Agent-played simulation with `scripts/sim-browser.mjs` (`SIM_BROWSER=sim11`, run folder `.local-data/sim-runs/sim11-pd`). Role agents use the UI only. The director releases facts wave by wave, moves the clock, and checks what was saved.

The goal is routine complexity, not a showcase. The case includes:
- several conditions interacting, with polypharmacy;
- a language barrier, with the family interpreting;
- a medicine list that differs from what the patient actually takes;
- results that arrive late;
- a night-time deterioration, and handovers between teams;
- a near miss with insulin and an interaction with warfarin;
- an infection-control problem, and a goals-of-care conversation;
- discharge to outpatient haemodialysis with transport.

SIM10 (a hip fracture) covered the ED, theatre, the ward and rehabilitation. SIM11 deliberately exercises other areas:
- nephrology and dialysis, both peritoneal (PD) and haemodialysis (HD);
- microbiology, with sensitivities and drug levels;
- infection control;
- ICU infusions and lines;
- resuscitation decisions;
- transport;
- the patient portal;
- the Estonian UI: the ward nurse and the ICU nurse work in Estonian.

## Patient

| | |
|---|---|
| Name | **Viktor Morozov**, male, born 22.06.1955 (71 y). Personal code **35506223717**. Registered as REG-000001 (known patient). |
| Language | Russian. Little Estonian, no English. His wife Galina usually interprets; a telephone interpreter is available. |
| Home | Punane 61-44, Tallinn: 4th floor, with a lift. Lives with his wife **Galina Morozova** (68, +372 5590 3312), who helps with PD exchanges. Daughter **Olga Morozova**, +372 5590 3319. Retired engineer, never smoked, no alcohol. |
| Kidney | End-stage kidney disease (diabetic nephropathy).<br>CAPD since 14.04.2026. Tenckhoff catheter placed laparoscopically 18.03.2026; exit site in the right lower abdomen.<br>Residual urine about 500 mL/day. Dry weight 78 kg.<br>Earlier PD peritonitis on 12.06.2026 (*S. epidermidis*), treated with intraperitoneal vancomycin and cured. |
| Other conditions | Type 2 diabetes on insulin (HbA1c 7.9 %).<br>Ischaemic heart failure with reduced ejection fraction (EF 35 %); myocardial infarction 2019 treated with PCI to the LAD.<br>Permanent atrial fibrillation on warfarin (target INR 2–3; GP anticoagulation clinic).<br>Hypertension, renal anaemia, secondary hyperparathyroidism.<br>**MRSA carrier**: nasal swab positive 03.2025 and again 03.2026 after decolonisation. |
| Allergy | **Co-trimoxazole**: severe blistering rash in 2015, hospitalised.<br>Intolerance: metformin (GI symptoms; stopped 2023, and contraindicated anyway). |
| Home medicines (clinic list) | 1. Warfarin 3 mg Mon–Fri and 1.5 mg Sat–Sun at 18:00<br>2. Bisoprolol 5 mg once daily<br>3. Furosemide 250 mg each morning<br>4. Insulin glargine 18 units at 22:00<br>5. Insulin aspart 4–6 units with meals, by scale<br>6. Calcium acetate 950 mg three times daily with meals<br>7. Alfacalcidol 0.25 µg once daily<br>8. Darbepoetin alfa 40 µg subcutaneously, once weekly on Fridays<br>9. Atorvastatin 40 mg at night<br>10. Pantoprazole 20 mg once daily<br>11. PD solutions: Physioneal 40 glucose 1.36 % 2 L at 08, 13 and 18; Extraneal (icodextrin) 2 L at 22 |

## Timeline (released per wave)

### Wave 0: Fri 4 Dec 2026, PD clinic (outpatient)

**10:30 Patient portal.** The patient (with his daughter's help) signs in, checks the appointment and gives consents. He records home weight and blood pressure:

| Date | Weight | BP |
|---|---|---|
| 1 Dec | 79.1 kg | 150/86 |
| 2 Dec | 79.4 kg | 148/82 |
| 3 Dec | 79.6 kg | 152/88 |

He also asks the nephrology team whether he may take ibuprofen for back pain.

**11:00 Nephrologist Mihkel Teder.** The clinic visit, at EHIS go-live, so the paper history (above) is entered for the first time.
- Today: feels well, mild ankle oedema, BP 146/84, HR 78 irregular, weight 79.6 kg.
- Exit site clean, effluent clear, ultrafiltration about 700 mL/day.
- Plan:
  - change the 13:00 exchange to 2.27 % glucose;
  - routine PD bloods today;
  - review in 3 months;
  - answer the ibuprofen question: no NSAIDs; paracetamol up to 3 g/day is fine.
- Resuscitation wishes not discussed.

**11:15 Infection control (Siim Pärn).** Records MRSA carriage as an alert organism.

**11:30 Lab (Anneli Kõiv).** The monthly bloods:

| Test | Result |
|---|---|
| Hb | 102 g/L |
| WBC | 7.2 |
| Platelets | 214 |
| Na | 136 |
| K | 5.2 |
| Urea | 24.1 |
| Creatinine | 712 µmol/L |
| Ca | 2.31 |
| Phosphate | 1.92 |
| Albumin | 31 g/L |
| PTH | 48 pmol/L |
| CRP | 6 |
| INR | 2.6 |
| Ferritin | 410 µg/L |
| Transferrin saturation | 24 % |

### Wave 1: Fri 11 Dec 02:40, emergency department (night)

**Presentation.**
- Two days of diffuse abdominal pain. Cloudy PD bags since the evening of 10 Dec. Fever, vomited three times, has not eaten since lunch.
- He still took glargine 18 units at 22:00.
- Ambulance capillary glucose 2.9, treated with 10 % glucose 150 mL IV; now 4.6.
- The wife brings his pill box. The GP increased furosemide to **500 mg** on 7 Dec. The last warfarin dose was 3 mg on 10 Dec at 18:00. He took **clarithromycin** 500 mg twice daily from 7 Dec, prescribed by the GP for a cough. This list differs from the clinic list.

**ED nurse Toomas Lepp.**
- Arrival by ambulance and triage: HR 118 irregular, BP 92/54, RR 24, SpO₂ 94 % on room air, T 38.9, GCS 15, pain 7/10, capillary glucose 4.6.
- MRSA alert: put him in a side room with contact precautions.
- Samples: PD effluent from the bag he brought (cell count, Gram stain, culture in blood-culture bottles) and blood cultures ×2.
- Interpreting: the wife interprets. He only speaks Russian.

**ED doctor Mari Kask.**
- Suspected PD peritonitis with sepsis.
- Orders: FBC, CRP, lactate, renal panel, glucose, INR, blood cultures, PD effluent tests, chest X-ray, ECG.
- Empirical intraperitoneal antibiotics (ISPD): vancomycin 2 g IP once (MRSA carrier) and ceftazidime 1 g IP daily. No co-trimoxazole.
- Cautious fluid, 250 mL (heart failure).
- Hold warfarin and clarithromycin.
- Calls the nephrologist and admits him to nephrology, Ward 4A.

**Results (lab, from 03:30).**

| Test | Result |
|---|---|
| WBC | 16.8 |
| Neutrophils | 14.2 |
| Hb | 98 |
| Platelets | 180 |
| CRP | 212 |
| Lactate | 3.4 |
| Na | 131 |
| K | 5.9 |
| Urea | 31 |
| Creatinine | 760 |
| Glucose | 6.1 |
| **INR** | **4.8** (warfarin with clarithromycin) |
| PD effluent WBC | 2400/µL, 85 % neutrophils |
| Gram stain | Gram-positive cocci in clusters |

**ECG.** AF at 112, no acute changes.

**Radiologist, chest X-ray.** Cardiomegaly, small bilateral pleural effusions, no consolidation.

### Wave 2: Fri 11 Dec 08:00–12:00, Ward 4A (nephrology)

**Ward nurse Jaana Ilves (Estonian UI).**
- Admission assessment: falls risk, Braden, nutrition (renal diabetic diet, fluid 1 L/day).
- Contact isolation.
- Manual PD exchanges recorded: in and out volume, effluent cloudy.
- Capillary glucose four times daily plus 03:00; daily weight.
- Interpreting through the wife or a telephone interpreter.

**Resident Rasmus Kuusk.**
- Admission note.
- Medicines reconciliation: the clinic list against the pill box (furosemide 500 mg; clarithromycin).
- Hold warfarin (INR 4.8, no bleeding; a dialysis catheter may be needed) and give vitamin K 2 mg orally.
- Glargine reduced to 10 units (not eating).
- Continue intraperitoneal ceftazidime; vancomycin level on day 3.

**Nephrologist.**
- Confirms PD peritonitis: a new episode (the last was in June).
- Records the PD peritonitis episode.
- Plans the antibiotics: vancomycin IP repeat by level; ceftazidime 1 g IP daily.
- Treatment escalation discussed with the patient, through his wife: full escalation including ICU.

**Pharmacist Kadri Kask.** Medicines review:
- Vancomycin IP dosing and level timing.
- Ceftazidime dose in PD.
- Clarithromycin–warfarin interaction (the cause of INR 4.8).
- Insulin reduction.
- Darbepoetin is due today, Friday.
- Co-trimoxazole allergy is noted for later choices.
- Furosemide discrepancy.

**Lab, 11:00.**
- PD effluent culture growing Gram-positive cocci.
- Blood culture bottle 1 positive: Gram-positive cocci in clusters.
- These are critical results: telephone the responsible doctor.

### Wave 3: Fri 11 Dec 22:00 to Sat 12 Dec 02:30, night deterioration

**Ward nurse (night).**
- 22:00: glargine 10 units given.
- 23:30 observations: HR 128 AF, BP 84/48, RR 26, SpO₂ 92 % on 2 L/min, T 39.4, new confusion (4AT 6). NEWS2 escalation.
- 00:40: capillary glucose **2.8** (glargine given, nothing eaten). Glucose 20 % 50 mL IV, recheck 15 minutes later 6.2.
- **Near miss:** the 22:00 MAR also showed the old home glargine 18 units as "continued". This must be found: was it a duplicate order?

**Resident (on call).**
- Assessment; lactate 4.6.
- Fluid 250 mL.
- Calls the ICU.
- Documents the hypoglycaemia and the insulin order problem.
- Informs the wife by telephone.

**ICU doctor Liis Saar.**
- Accepts him to the ICU at 01:30.
- Right internal jugular central venous catheter and left radial arterial line.
- Noradrenaline 0.1 µg/kg/min, titrated to MAP ≥ 65.
- IV vancomycin loading 25 mg/kg (MRSA bacteraemia suspected).
- PD stopped (abdominal distension, sepsis). CRRT (CVVHDF) through a right femoral non-tunnelled dialysis catheter, with citrate anticoagulation (INR 3.9).
- Full escalation confirmed.

### Wave 4: Sat 12 Dec to Tue 15 Dec, ICU

**ICU nurse Piret Nõmm (Estonian UI).**
- Hourly observations.
- Noradrenaline rate changes: 0.1 → 0.18 (12 Dec 04:00) → 0.12 → 0.05 → off (14 Dec 10:00).
- Lines: CVC, arterial line and dialysis catheter.
- CRRT fluid balance.
- MRSA isolation.
- Telephone update to the wife.

**Lab.**
- 12 Dec: effluent and blood culture identify **MRSA**.

  | Antibiotic | Result |
  |---|---|
  | Vancomycin | S (MIC 1) |
  | Linezolid | S |
  | Doxycycline | S |
  | Rifampicin | S |
  | Co-trimoxazole | S |
  | Clindamycin | R |
  | Flucloxacillin / oxacillin | R |

- Vancomycin pre-dose level on 13 Dec: 11.8 mg/L (target 15–20).
- Repeat blood cultures on 13 Dec are still positive; those on 15 Dec are negative.
- CRP: 260 (12 Dec), 180 (14 Dec).

**Infectious diseases and infection control (Siim Pärn).**
- MRSA bacteraemia with PD peritonitis.
- Remove the PD catheter: no clearance after 3 days.
- Echocardiography to exclude endocarditis.
- IV vancomycin for 4 weeks from the first negative culture, dosed by level with dialysis.
- Decolonisation after the treatment.
- Contact isolation continues; inform the ward of the alert.

**Cardiologist Peeter Kivi.**
- 13 Dec transthoracic echo: EF 30 %, no vegetations, mild MR.
- Rate control: increase bisoprolol when off noradrenaline.
- Warfarin restart later; no bridging.

**Pharmacist.** Adjusts IV vancomycin for the level and CRRT. Checks the citrate and calcium monitoring plan.

**Surgeon Mart Kask.**
- 15 Dec: laparoscopic PD catheter removal.
- Effluent sample to culture.
- Peritonitis outcome: catheter removed, transferred to haemodialysis.

**Nephrologist.**
- CRRT stopped on 15 Dec; intermittent HD from 16 Dec.
- Plan for a tunnelled HD catheter once blood cultures are negative for 48 h, then an AV fistula later.

### Wave 5: Wed 16 Dec to Fri 18 Dec, back on Ward 4A

**Transfer and handover.** ICU → Ward 4A on 16 Dec at 11:00. ICU handover to the ward nurse.

**Delirium.** 4AT 4 on 16 Dec, improving.

**C. difficile.**
- From 17 Dec: diarrhoea 5 times a day.
- Stool C. difficile toxin positive on 18 Dec (lab).
- Contact and enteric precautions; soap-and-water hand hygiene.
- Oral vancomycin 125 mg four times daily for 10 days. This is a different route from the IV vancomycin; the system should not treat it as a duplicate without telling the user which is which.
- Stop pantoprazole.

**Haemodialysis.**
- HD in the dialysis unit on 16 and 18 Dec through the femoral catheter.
- 18 Dec: the radiologist inserts a right internal jugular **tunnelled** HD catheter; femoral catheter removed.
- Dialysis plan recorded: HD 3 times weekly, Mon/Wed/Fri, 4 h.
- IV vancomycin given after HD.
- Darbepoetin now IV at HD.

**Family meeting, 18 Dec 14:00** (nephrologist, wife, daughter, telephone interpreter).
- Long-term HD agreed.
- The patient decides: **no CPR** if his heart stops, but ICU readmission is acceptable.
- Document as a resuscitation decision with its limitation.

### Wave 6: Tue 22 Dec, discharge home

**Nephrologist and resident.**
- Fix the home medication list:
  - stop pantoprazole and the PD solutions;
  - furosemide 500 mg continued (residual urine);
  - warfarin restart 3 mg daily, INR 29 Dec;
  - glargine 14 units;
  - IV vancomycin given at HD sessions until 12 Jan 2027;
  - oral vancomycin until 27 Dec;
  - darbepoetin given IV at HD;
  - no clarithromycin.
- Discharge summary to the GP and the dialysis unit.
- E-prescriptions.

**Bookings.**
- Outpatient HD Mon/Wed/Fri 07:30 (Dialysis station 1).
- Transport to dialysis three times a week (taxi; he cannot drive).
- Nephrology clinic in 3 weeks; AV fistula referral to vascular surgery.
- Repeat blood cultures and INR.

**Ward nurse.**
- Nursing discharge summary: catheter care, no showering with the catheter, MRSA and C. difficile carriage information.
- The wife is taught to watch the catheter and the stools.

**Patient (portal), 23–28 Dec.**
- Reads the discharge summary (he would like it in Russian).
- Asks a question: may he shower?
- Records weight and BP.
- Checks his dialysis bookings.

### Wave 7: Fri 8 Jan 2027, outpatient

**Dialysis unit nurse (Piret Nõmm).**
- HD session record: pre 79.0 kg, post 77.6 kg, BP 152/80 → 128/70, ultrafiltration 1.6 L, Kt/V 1.3.
- Vancomycin 1 g IV after the session.
- Catheter exit site clean.

**Nephrologist clinic.**
- Repeat blood cultures negative, INR 2.4.
- Plan the AV fistula operation.
- Vancomycin course ends 12 Jan.
- Ask about transplant work-up: not a candidate because of heart failure. Document it.

Record findings and fixes in the local simulation report.
