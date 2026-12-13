# SIM10 — Hip fracture on apixaban: ED → theatre → ward → rehab → outpatient

Agent-played hospital simulation run with `scripts/sim-browser.mjs` (SIM_BROWSER=sim10, English UI).
Role agents use the UI only; the director verifies persisted data and moves the clock between waves.

## Patient (not in the EHR before the simulation)

| | |
|---|---|
| Name | **Aino Lepik**, female, born 14.03.1946 (80 y) |
| Personal code | **44603140275** |
| Address | Raatuse 22-5, 51009 Tartu · phone +372 5550 0411 · lives alone, 2nd floor, no lift |
| Next of kin | Kristiina Lepik (daughter) +372 5550 0412 |
| Weight / height | 62 kg / 160 cm |
| Allergy | **Penicillin — generalised rash (1998)**, not anaphylaxis |
| Conditions | Persistent atrial fibrillation (I48.1), hypertension (I10), type 2 diabetes (E11.9), CKD stage 3a (N18.3), osteoporosis (M81.0) |
| Home medicines | Apixaban 5 mg twice daily (**last dose today 08:00**) · bisoprolol 5 mg once daily · ramipril 5 mg once daily · metformin 500 mg twice daily · alendronic acid 70 mg once weekly (Mondays) · colecalciferol 800 IU once daily |
| Function before | Independent at home, walks with a stick outdoors |

## Timeline and clinical facts (director releases these per wave)

**Wave 1 — 4 Dec, Emergency department**
- 09:30 tripped on a rug at home, fell on the left hip, could not stand. Ambulance; arrives ED **10:40**.
- Left leg shortened and externally rotated; no head injury, no loss of consciousness.
- ED observations 10:45: HR 112 irregular, BP 148/86, RR 18, SpO2 95 % room air, T 36.8 °C, GCS 15, pain 8/10.
- Orders: FBC, U&E/creatinine, glucose, INR/APTT, CRP, group & screen; X-ray pelvis + left hip, chest X-ray; ECG.
- Analgesia: paracetamol 1 g IV, morphine 2 mg IV (repeatable once). Hold apixaban, metformin and ramipril.
- Results: Hb 118 g/L, WBC 9.8, Plt 210, Na 136, K 4.9, creatinine 98 µmol/L, urea 9.2, glucose 9.6 mmol/L, INR 1.3, APTT 34 s, CRP 6; group A Rh+, antibody screen negative.
- X-ray: displaced intracapsular (subcapital) fracture of the left femoral neck, Garden IV. Chest: no acute findings, mild cardiomegaly.
- ECG: atrial fibrillation, ventricular rate 108, no acute ischaemia.
- Diagnosis S72.0 (fracture of neck of femur), W18 fall. Admit under surgery (orthopaedics).

**Wave 2 — 4 Dec 14:00, surgical ward + preoperative**
- Surgeon: left hip hemiarthroplasty, booked **5 Dec 14:00**, consent obtained, side marked (LEFT).
- Anaesthetist: ASA 3. Last apixaban 4 Dec 08:00 → spinal not safe before 72 h → **general anaesthesia**. Fasting from midnight (clear fluids until 12:00). Prophylaxis: cefazolin 2 g IV at induction (penicillin rash, not anaphylaxis → acceptable).
- Ward nurse: admission assessment, falls risk high, pressure-injury risk (Braden 14), pain, cannula (left forearm, 20G, inserted ED 10:50), urinary catheter not inserted.
- Resident: admission orders; continue bisoprolol; hold apixaban, ramipril, metformin; capillary glucose 4×/day; VTE prophylaxis to start after surgery.
- Pharmacist: medicines reconciliation; flags penicillin allergy vs. cefazolin, apixaban timing, metformin with contrast/fasting, renal dosing (CrCl ≈ 40 mL/min).

**Wave 3 — 5 Dec 14:00–16:30, theatre and recovery**
- Theatre start 14:10, incision 14:35, end 15:40. Cemented hemiarthroplasty, left. Blood loss 350 mL. No complications.
- Post-op: enoxaparin 40 mg SC once daily from 5 Dec 22:00; cefazolin 2 g IV two more doses (8-hourly); paracetamol 1 g QID; oxycodone 5 mg PO up to 4-hourly PRN.
- Back on the ward 16:30: HR 88 AF, BP 126/70, SpO2 96 % 2 L O2, pain 3/10, wound dressing dry.

**Wave 4 — 6 Dec, night deterioration and day review**
- 03:00 ward nurse: confused, pulling at cannula, 4AT score 6; HR 138 irregular, BP 104/62, RR 22, SpO2 94 % on 2 L, T 37.6 °C. Escalates to on-call doctor.
- 08:30 resident: post-op delirium + AF with rapid ventricular response. Orders FBC, U&E, Mg, CRP, ECG; requests cardiology consult.
- Results: Hb 92 g/L, K 3.6, Mg 0.68 mmol/L, creatinine 110 µmol/L, CRP 88. ECG AF 132.
- Cardiology: bisoprolol 5 → 7.5 mg, magnesium sulphate 2 g IV, potassium to 4.0–4.5, restart apixaban when the surgeon agrees (48 h post-op), outpatient echocardiogram.
- Physiotherapy: first mobilisation, full weight-bearing with walking frame, stood and walked 3 m.

**Wave 5 — 7 Dec 10:00**
- Surgeon agrees; resident restarts apixaban 5 mg BID from 7 Dec 20:00 and stops enoxaparin. Pharmacist checks the switch (dose criteria: age ≥ 80 + creatinine < 133 → only 1 criterion, full dose stays).
- Physio: walked 20 m with frame, stairs not attempted.

**Wave 6 — 10 Dec 10:00, discharge to rehabilitation**
- Delirium resolved (4AT 0), HR 78 AF. Discharge to inpatient rehabilitation (Tartu rehabilitation unit).
- Discharge medicines: apixaban 5 mg BID, bisoprolol 7.5 mg daily, ramipril restarted 2.5 mg daily, metformin restarted, alendronic acid + colecalciferol continued, paracetamol 1 g QID PRN.
- Follow-up: orthopaedic outpatient visit with X-ray **15 Jan 2027**; outpatient echocardiogram (cardiology); remove clips day 14 at rehab.

**Wave 7 — 15 Jan 2027 09:00, outpatient**
- Surgeon's clinic: walks with a stick, wound healed, X-ray: prosthesis in good position. Discharged from orthopaedic follow-up; continue osteoporosis treatment via GP.

## Roles

| Agent | Account | Role |
|---|---|---|
| ed_nurse | Toomas Lepp | ED triage nurse |
| ed_doctor | Mari Kask | ED physician |
| lab | Anneli Kõiv | Laboratory |
| radiologist | Indrek Lill | Radiologist |
| pharmacist | Kadri Kask | Clinical pharmacist |
| surgeon | Mart Kask | Orthopaedic surgeon / head of surgery |
| anaesthetist | Liis Saar | Anaesthetist |
| ward_nurse | Piret Nõmm | Surgical ward nurse |
| resident | Rasmus Kuusk | Ward resident (orthogeriatrics) |
| cardiologist | Peeter Kivi | Cardiology consultant |
| physio | Katrin Rand | Physiotherapist (tablet viewport) |

Record findings and fixes in the local simulation report.
