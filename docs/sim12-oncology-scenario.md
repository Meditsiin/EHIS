# SIM12: febrile neutropenia and upper GI bleeding in a woman on palliative chemotherapy

This is an agent-played simulation, run with `scripts/sim-browser.mjs`. The daemon is started as `SIM_BROWSER=sim12 node scripts/sim-browser.mjs start --lang et --no-help` with the run folder `.local-data/sim-runs/sim12-onc`.

**How it is played:**
- The role agents use the UI only, and **every role works in the Estonian UI**.
- The agents have no access to the repository documents or to the in-app Help (the daemon's `--no-help` flag). They cannot use the `api` command or move the clock; both are reserved for the director (`SIM_DIRECTOR=1`).
- The director releases the facts step by step, moves the clock and checks what was saved.

**What the agents evaluate:**
- Number of clicks and amount of scrolling for common actions.
- Whether the UI can be used without a manual.
- Logic and consistency between screens.
- Consistent Estonian: untranslated text, the same concept named with different words, and mixed languages.

SIM10 covered a hip fracture: the emergency department, theatre, the ward and rehabilitation. SIM11 covered nephrology, dialysis, the ICU and microbiology. SIM12 deliberately exercises other areas:
- the oncology clinic and day unit, with chemotherapy prescribing, pharmacist verification and administration;
- an implanted port;
- febrile neutropenia;
- blood transfusion and the blood bank;
- endoscopy with a biopsy;
- an inpatient fall with an incident report;
- hypoglycaemia;
- ESBL infection control;
- port removal by interventional radiology;
- a CT staging report;
- tumour board, goals of care and treatment limitations;
- physiotherapy;
- a nursing student working under supervision;
- transfer to another hospital (Kärdla);
- the patient portal.

## Patient

| | |
|---|---|
| Name | **Helgi Laur**, female, born 14.03.1958 (68 y), personal code **45803142745**. |
| Home | Vabrikuväljak 9-4, 92411 Kärdla, Hiiumaa; phone +372 5340 2218.<br>Retired teacher, lives alone; widowed.<br>Son **Marko Laur** (Tallinn, +372 5340 7731) is the contact person.<br>Former smoker, 30 pack-years, stopped in 2015.<br>**Hard of hearing:** wears hearing aids in both ears. |
| Body | Height 162 cm, weight 61.0 kg. She weighed 66 kg in 05/2026. |
| Oncology | **Sigmoid adenocarcinoma.**<br>Sigmoid resection 14.02.2025: pT3N1aM0, stage IIIB.<br>Adjuvant CAPOX ×4, completed 07/2025.<br>**Liver metastases** (segments 6–8) found 05/2026: KRAS G12D, MSS.<br>Palliative **FOLFOX** since 01.06.2026, through a **port** in the right subclavian vein (placed 26.05.2026). Cycle 7 of 12 is due 11.01.2027.<br>CEA 112 µg/L (05/2026), then 48 (12/2026). ECOG 1.<br>Oxaliplatin neuropathy grade 1: tingling fingertips in the cold. |
| Other conditions | Cancer-associated DVT, left popliteal vein (19.08.2026).<br>COPD GOLD 2.<br>Type 2 diabetes (HbA1c 7.4 %).<br>Depression.<br>Hypothyroidism. |
| Allergy | **Penicillin (amoxicillin): anaphylaxis in 1998**, treated in ICU.<br>Intolerance: codeine (nausea). |
| Home medicines (the patient's own list) | 1. Apixaban 5 mg twice daily<br>2. Metformin 1000 mg twice daily<br>3. Gliclazide MR 60 mg in the morning<br>4. Sertraline 50 mg once daily<br>5. Levothyroxine 75 µg in the morning<br>6. Tiotropium 18 µg inhaled once daily<br>7. Salbutamol 100 µg, 2 puffs when needed<br>8. Ondansetron 8 mg twice daily on days 1–3 after chemotherapy<br>9. Dexamethasone 4 mg in the morning on days 2–3 after chemotherapy<br>10. Loperamide 2 mg when needed (no more than 16 mg a day) |
| Wishes | Not discussed. In her words: "I want to fight as long as I can live at home." |

## Timeline

### Step 0: Mon 11 Jan 2027, oncology clinic and day unit (Tallinn)

- **07:45 Day-unit nurse.**
  - Arrival.
  - Weight 61.0 kg, height 162 cm.
  - Vitals: T 36.6, HR 84, BP 128/76, RR 16, SpO2 95 % on room air.
  - Accesses the port with a Huber needle; blood return is good.
  - Takes the pre-chemotherapy bloods: FBC, creatinine, liver tests, Mg, CEA.
- **08:15 Lab.** Results:

  | Test | Result |
  |---|---|
  | Hb | 108 |
  | WBC | 3.9 |
  | Neutrophils | 1.6 |
  | Platelets | 112 |
  | Creatinine | 84 |
  | Bilirubin | 14 |
  | ALT | 38 |
  | ALP | 180 |
  | Mg | 0.72 |
  | CEA | 52 |

- **08:30 Oncologist.** EHIS has just gone live, so this is the first visit recorded in it. She enters the history:
  - diagnoses: C18.7 and C78.7;
  - the other problems;
  - the penicillin allergy.

  Then she reviews the toxicity: neuropathy grade 1, so full doses continue. She prescribes **FOLFOX cycle 7** on today's weight (BSA 1.66 m²). She orders a CT of the chest, abdomen and pelvis with contrast for 25 Jan (after cycle 8) and books the next cycle for 25 Jan.
- **09:30 Pharmacist.** Verifies the chemotherapy:
  - doses against BSA;
  - laboratory limits: neutrophils ≥ 1.5 and platelets ≥ 100.

  Then records the home medicines from the patient's own list, and flags the interaction between sertraline and apixaban (bleeding).
- **10:00 Day-unit nurse.**
  - Premedication: ondansetron 8 mg IV and dexamethasone 8 mg IV.
  - Oxaliplatin 140 mg in 500 mL glucose 5 % over 2 h.
  - Calcium folinate 50 mg IV.
  - Fluorouracil 660 mg IV bolus, then 3980 mg as a 46-hour home infusion with an elastomeric pump.
  - Patient education. The pump is disconnected at the Kärdla health centre on 13 Jan. She goes home at 14:30.
- **11:00 Patient (portal).** Checks the next appointment. Asks: "Can I take metformin as usual on chemotherapy days? Who should I call if I get a fever?"
- **14:00 Oncologist.** Answers the portal message.

### Step 1: Mon 18 Jan 2027 (day 8 after chemotherapy), emergency department

Kärdla Hospital transfers her by ambulance. The transfer letter says:
- Fever 38.9 since the night, two black stools and dizziness.
- Kärdla labs at 10:05:

  | Test | Result |
  |---|---|
  | Hb | 76 |
  | WBC | 0.9 |
  | Neutrophils | 0.3 |
  | Platelets | 52 |
  | Creatinine | 131 |
  | K | 5.2 |
  | Glucose | 17.4 |
  | Lactate | 3.4 |
  | CRP | 168 |
  | INR | 1.4 |

- Two blood cultures were taken at Kärdla at 10:30.
- Given at Kärdla: paracetamol 1 g IV (10:20), NaCl 0.9 % 1000 mL, and **meropenem 1 g IV at 10:45**.
- Taken at home at 08:00: apixaban, metformin and gliclazide.

What happens:
- **13:40 ED nurse.**
  - Arrival and triage.
  - Vitals: T 38.6, HR 118, BP 94/56, RR 24, SpO2 93 %, GCS 15, glucose 16.2.
  - Protective isolation for neutropenia.
  - Oxygen.
  - Blood cultures from the port and from a peripheral vein.
  - Group and screen.
- **13:50 ED doctor.** Febrile neutropenia with sepsis, and upper GI bleeding. He orders:
  - bloods;
  - crossmatch;
  - cultures;
  - chest X-ray;
  - meropenem, continued every 8 h;
  - a crystalloid bolus;
  - pantoprazole 80 mg IV, then 8 mg/h;
  - holding apixaban, metformin and gliclazide;
  - 1 unit of red cells and 1 dose of platelets;
  - an urgent gastroenterology consult;
  - admission to Ward 4B.
- **14:10 Lab.** Results:

  | Test | Result |
  |---|---|
  | Hb | 74 |
  | WBC | 0.8 |
  | Neutrophils | 0.2 |
  | Platelets | 48 |
  | INR | 1.4 |
  | APTT | 36 |
  | Creatinine | 138 |
  | Urea | 18.2 |
  | K | 5.1 |
  | Na | 133 |
  | Glucose | 15.8 |
  | Lactate | 3.6 |
  | CRP | 182 |

  Blood group O RhD positive; antibody screen negative. 2 units of red cells are crossmatched, and platelets are issued.
- **14:30 Gastroenterologist.**
  - Glasgow–Blatchford score 14.
  - Gastroscopy tomorrow at 08:30 in the endoscopy room, or sooner if she becomes unstable.
  - Nil by mouth from midnight.
- **15:00 ED nurse.**
  - Transfusion: bedside check and observations.
  - Meropenem, and the PPI infusion.
  - Handover to Ward 4B.
- **17:30 Ward doctor.**
  - Admission.
  - Decisions on the home medicines.
  - Mechanical VTE prophylaxis only.
  - Insulin by correction scale.
  - The sertraline decision.
- **18:00 Ward nurse.**
  - Admission assessment: falls risk, Braden, hearing aids.
  - Neutropenia precautions in the care plan.
  - Devices: the port and a peripheral cannula.
  - Observations every 2 h.
  - Meropenem at 18:45.

### Step 2: night of Tue 19 Jan

- **02:20 Ward nurse.**
  - HR 128, BP 86/50, RR 24, SpO2 94 %, T 38.1.
  - New confusion (4AT 6).
  - Fresh melaena, about 300 mL.
  - **Glucose 3.1** (gliclazide plus AKI): treats it and escalates.
- **02:30 Night resident.**
  - Venous gas: Hb 63.
  - 2 urgent units of red cells.
  - Ringer's lactate 500 mL.
  - Glucose 10 % at 50 mL/h, with glucose checks every hour.
  - Calls the gastroenterologist; an urgent gastroscopy is booked at 06:30.
  - No sedatives (delirium).
  - Informs the responsible consultant.
- **02:45 Lab.** Hb 63; 2 more units crossmatched.
- **03:30 Ward nurse.** Transfuses the units; glucose now 5.8.
- **04:10** The patient is **found on the floor next to her bed**. She did not hit her head. She has a 3 cm skin tear on the left forearm.
  - Nurse: incident report, neuro observations, wound care.
  - Resident: examination and a note.
- **06:30 Gastroenterologist: urgent gastroscopy.**
  - Duodenal bulb ulcer, 12 mm, Forrest IIa (visible vessel), treated with adrenaline injection and 2 clips.
  - Antral biopsy for *H. pylori*; rapid urease test positive.
  - Procedure report.
  - Afterwards: PPI infusion for 72 h, then 40 mg twice daily; nothing by mouth for 6 h; watch for rebleeding.

### Step 3: Tue 19 Jan, daytime

- **09:00 Lab.** The ED blood cultures are positive at 14 h (port) and 16 h (peripheral): Gram-negative rods. Preliminary release, with a phone call.
- **10:00 Ward doctor round.**
  - Requests an infectious diseases consult from Siim Pärn.
  - Chemotherapy on hold.
  - Plans a conversation about wishes.
  - Diabetes, skin tear and delirium.
- **13:00 Physiotherapist.**
  - Assessment after the fall.
  - Falls prevention.
  - Breathing exercises (COPD).
- **14:00 Nursing student**, supervised by the ward nurse.
  - Observations, fluid balance and care documentation.
  - The ward nurse confirms the student's entries.
- **15:00 Pharmacist: medication review.**
  - Meropenem dose for an eGFR of about 38.
  - Sertraline and bleeding.
  - Metformin and gliclazide.
  - A plan for restarting anticoagulation.

### Step 4: Wed 20 and Thu 21 Jan

- **Wed 09:00 Lab.**
  - ***E. coli* ESBL** in both sets. The port set turned positive 2 h earlier, which points to a catheter-related infection.
  - Susceptibilities:

    | Antibiotic | Result |
    |---|---|
    | Meropenem | S |
    | Ertapenem | S |
    | Piperacillin/tazobactam | I |
    | Ceftriaxone | R |
    | Ciprofloxacin | R |
    | Gentamicin | S |
    | Amikacin | S |
    | Co-trimoxazole | R |
    | Fosfomycin | S |

  - The biopsy is positive for *H. pylori*.
- **Wed 10:00 Infectious diseases doctor.**
  - Remove the port.
  - Meropenem, then ertapenem 1 g once daily when she is stable; 14 days from the first negative culture.
  - Repeat cultures.
  - ESBL contact isolation.
- **Wed 11:00 Ward nurse.**
  - ESBL contact isolation and a move to a single room.
  - Repeat cultures.
- **Wed 14:00 Radiologist.**
  - **Port removal** in interventional radiology under local anaesthetic; the tip goes for culture.
  - **CT of the chest, abdomen and pelvis with contrast**: progression. The largest liver metastasis is 6.1 cm (it was 4.2 cm), there are new lung nodules in both lungs up to 14 mm, and a small amount of ascites. No abscess.
- **Thu 10:00 Oncologist.**
  - Progression on FOLFOX; ECOG 3.
  - Tumour board decision: best supportive care. Second line is not suitable after the bleed and with this performance status.
  - Conversation with the patient and her son. She wants to go home to Hiiumaa. She does not want ICU or resuscitation. She does want antibiotics continued.
  - Records the treatment limitations.
  - Ends the FOLFOX course (reason: progression).
  - Refers her to palliative care.
- **Thu 14:00 Ward doctor.**
  - Family meeting note.
  - Plans the transfer to the nursing care unit at Kärdla Hospital.
  - Enoxaparin: prophylactic dose now, therapeutic dose after 7 days without rebleeding.
  - *H. pylori* treatment that avoids penicillin: bismuth quadruple therapy, starting after discharge.

### Step 5: Mon 25 Jan 2027, transfer

- **09:00 Ward doctor.**
  - Fixes the home medicine list:
    - stop metformin, gliclazide and apixaban;
    - pantoprazole 40 mg twice daily for 8 weeks;
    - ertapenem 1 g IV once daily until 02.02;
    - enoxaparin;
    - continue sertraline, levothyroxine and tiotropium.
  - Transfer summary to Kärdla.
  - Transport.
  - Oncology clinic follow-up on 15 Feb.
  - Prescriptions.
- **09:30 Pharmacist.** Checks the discharge medicines.
- **10:00 Ward nurse.**
  - Nursing transfer summary.
  - Devices: a peripheral cannula for ertapenem.
  - Belongings.
  - Departure.
- **12:00 Patient (portal).**
  - Reads the summary, the next appointment and the medicine list.
  - Asks about the enoxaparin injections.
- **Oncologist.** Answers.

## Roles

| Agent | Account | Role |
|---|---|---|
| oncologist | demo-sirje, Sirje Kallas | Doctor (oncology) |
| dayunit_nurse | demo-piret, Piret Nõmm | Nurse, oncology day unit |
| pharmacist | demo-apteek, Kadri Kask | Pharmacist |
| ed_doctor | demo-mari, Mari Kask | ED doctor |
| ed_nurse | demo-toomas, Toomas Lepp | ED nurse |
| gastro | demo-jaan, Jaan Koppel | Gastroenterologist (Ward 4B) |
| ward_doctor | demo-helen, Helen Vaher | Responsible doctor, Ward 4B |
| resident | demo-rasmus, Rasmus Kuusk | Night resident |
| ward_nurse | demo-jaana, Jaana Ilves | Nurse, Ward 4B |
| student | demo-kai, Kai Tamm | Nursing student |
| physio | demo-katrin, Katrin Rand | Physiotherapist |
| lab | demo-anneli, Anneli Kõiv | Laboratory and blood bank |
| radiologist | demo-indrek, Indrek Lill | Radiologist |
| id_doctor | demo-siim, Siim Pärn | Infectious diseases |
| patient | Helgi Laur | Patient portal |
