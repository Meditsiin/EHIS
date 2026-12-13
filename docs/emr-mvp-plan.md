# EMR MVP implementation plan

Goal: turn the EHR prototype (`ehr/`, `server/ehr-api.mjs`) into a minimally viable EMR demo that covers the full patient journey: registration → ER or outpatient visit → admission → orders and results → discharge with an epicrisis.

Everything stays a local demo: fictional data, PostgreSQL, the fixed demo clock (`demoNow`, 4 Dec 2026 10:30 Tallinn), preset accounts, no national integrations (population register, prescription centre, health information system, DigiRegistratuur and sick-leave certificates are out of scope or mocked).

## Ground rules for every workstream

These exist so parallel branches merge cleanly.

1. **New code goes in new files.** Name them after the workstream: `server/ehr-<ws>.mjs`, `ehr/<ws>.js`, `ehr/locales-<ws>.js`, `tests/ehr-<ws>.test.mjs` (matched by `npm run test:ehr`).
2. **Keep shared files to small, local hooks.** `server/ehr-api.mjs` (tables, one dispatch line in `mutate()`, one key in the workspace payload, reset), `ehr/app.js` (one render/dispatch call), `ehr/model.js`, `ehr/navigation.js`, `ehr/i18n.js` (one locale import). Never reformat, reorder or rename existing code.
3. **Follow the house patterns.** JSON-in-PostgreSQL tables (`id TEXT PRIMARY KEY, data TEXT CHECK(data IS JSON)`), changes recorded through the existing `change(...)` / audit revision history with reversal where it makes sense, version checks on editable items, server-side validation that mirrors client checks, role checks in the API (not only the UI), `fail(status, message)` errors.
4. **Both languages.** Every visible string goes through i18n with an Estonian translation; `tests/ehr-i18n-coverage.test.mjs` must pass.
5. **Reset demo** clears the workstream's mutable rows and keeps profiles/assigned access, like the existing tables.
6. **Encounters are referenced by `(patientId, encounterId)`.** Seeded encounter ids (`current`, `visit-referral`) are only unique per patient.
7. **Done means:** `npm run test:ehr` green, new API tests for the workstream, a short section appended to the end of `ehr/README.md`, and a commit on the workstream branch.

## Waves and dependencies

```
Wave 1 (parallel, now)            Wave 2 (after W1 merges)           Wave 3
W1 Registration & ADT  ────────┬─> W6 Outpatient scheduling ─────>  W10 Operating room
W2 Diagnoses (ICD-10) ─────────┼─> W8 Discharge summary
W3 Lab result cycle + pathology┼─> W9 Radiology (RIS)
W4 Referrals & consults ───────┴─> W7 Emergency department
W5 Chart access log
```

Merge order into `emr-mvp`: W1 first (largest model change), then W2–W5. Wave 2 branches start from the merged result.

---

## Wave 1

### W1 Registration and ADT (admission, discharge, transfer)

The foundation: patients and encounters become creatable at runtime instead of only seeded.

- **Data.** `patients` table for registered patients (same shape as `patientRecords[].patient`), `encounters` table (`patientId`, `id`, `type`: Inpatient / Outpatient / Emergency, `status`: Planned / Active / Finished / Cancelled, `start`, `end`, `reason`, `location`, `responsibleUserId`, `dischargeDestination`). The workspace payload merges seeded records with stored ones; seeded records stay read-only sources.
- **Registration.** `POST /patients`: name, Estonian personal identification code (validate checksum; derive birth date and sex as the existing code does), address, phone, next of kin. Refuse a duplicate personal code and offer the existing record instead. **Unknown patient**: temporary identity (`TEMP-0001`, "Unknown man, about 40"), later **Identify patient** sets the real identity on the same record (refused if that code already exists; merging two records is out of scope).
- **Admit.** `POST /patients/:id/encounters` with type Inpatient, ward + free bed (reuse the bed-status rules from location change), reason, responsible doctor. One active inpatient encounter per patient. Also used for outpatient visits (W6) and ER arrivals (W7), so export a model helper `openEncounter(...)` and `activeEncounter(record)`.
- **Discharge.** `POST /patients/:id/encounters/:eid/discharge`: time (not in the future, not before admission), destination (home, other hospital, nursing care, deceased), frees the bed (status Cleaning). Active infusions or prescriptions produce a warning list that must be confirmed; W8 later adds the epicrisis check.
- **Transfer.** Keep the existing location change; record it as an encounter event so it shows on the chart.
- **UI.** **Register patient** in Patients (and the unknown-patient variant); **Admit** / **Discharge** on the encounter list in the chart; registered patients appear in Patients, Ward and search.
- **Roles.** Doctors and residents admit/discharge; doctors, residents and nurses register. Students read.
- **Tests.** Checksum validation, duplicate refusal, unknown → identify, admit into occupied/closed bed refused, second active admission refused, discharge frees bed, reversal through revision history where offered, reset removes registered patients.
- **Out of scope.** Record merging, population-register lookup, insurance status.

### W2 Diagnoses (ICD-10) and problem list

- **Catalogue.** `ehr/icd10.js`: about 80 common codes relevant to the demo patients and internal medicine/surgery/ER, with English and Estonian names; search by code or any word (reuse the formulary search pattern).
- **Data.** `diagnoses` table: `patientId`, `encounterId`, `code`, `kind` (Main / Secondary / Complication / External cause), `certainty` (Confirmed / Suspected), `onset`, `status` (Active / Resolved), `onProblemList` (bool), author, time.
- **Rules.** At most one Main diagnosis per encounter; the same code once per encounter; only doctors and residents write; revision history with reversal. Seed the demo patients' current encounters with plausible diagnoses.
- **UI.** Diagnoses block on the selected encounter in the Chart, an add/edit dialog with code search, and a compact **Problem list** (active problem-list diagnoses across encounters) in the chart overview. The existing free-text **conditions** field in patient details stays as it is.
- **Exports for later waves.** `mainDiagnosis(record, encounterId)`, `encounterDiagnoses(record, encounterId)`.

### W3 Laboratory result cycle and pathology (LIS)

Close the loop that now stops at "Collected".

- **Lab workflow.** Laboratory staff move a work item Collected → Received → In progress, enter results per test (numeric with the test's unit; reference interval from the existing `tests` catalogue), then **Release**. Released values appear in **Lab results** beside seeded results, with the existing ↑ / ↓ flags.
- **Critical values.** Add critical limits to the catalogue for a few analytes (e.g. K, Na, glucose, Hb, troponin). A released critical value is marked in the results table and raises a banner on the patient's chart until acknowledged.
- **Corrections.** A released result can be amended by laboratory staff with a reason; the earlier value stays in history and the result shows as Amended.
- **Acknowledgement (shared).** Generic `result_acknowledgements` table keyed by `sourceType` + `sourceId` so W9 reuses it. Unacknowledged released results for the ordering doctor's (and their team's) patients appear in **Tasks**; **Acknowledge** per order, with an optional comment.
- **Pathology.** Orderable histology/cytology specimen (e.g. gastroscopy biopsy) with a structured free-text report (specimen, macroscopy, microscopy, conclusion) entered and signed by laboratory staff; it appears in the chart like other reports and goes through the same acknowledgement.
- **Tests.** Status order enforced, only laboratory role may enter/release, release makes the value visible, critical flag and banner state, amendment history, acknowledgement by the right users.

### W4 Referrals and consultation requests

Replace seeded consult tasks with real ones.

- **Data.** `referrals` table: patient, encounter, from user, target (specialty such as cardiology, surgery, physiotherapy; or a named colleague), priority (Routine / Urgent / Same day), question, status (Requested → Accepted → Answered, or Declined with reason / Cancelled).
- **Flow.** Doctors and residents create a referral from the chart. It appears in the target's **Tasks** / physiotherapist **Worklist** using the existing work-item presentation. **Answer** opens the existing documentation editor with type Consultation, linked to the referral; saving the note answers it. The requester sees the answer on the chart and in their Tasks.
- **Outpatient referral.** Target "Outpatient clinic: <specialty>" creates an open referral that W6 can book from; export `openReferrals(...)`.
- **Tests.** Permissions, status transitions, the answer link to the note, cancellation by requester only.

### W5 Chart access log and justified access

Estonian patients can see who opened their record, so the demo should show it.

- **Logging.** When a chart is opened, the client sends `POST /patients/:id/access`; the server records user, role, time, and the reason if one was given, and collapses repeats by the same user within 15 minutes.
- **Justified access.** Opening a patient who is neither on the user's care team nor on their current ward asks for a reason (treatment, consultation, emergency, other with text); the reason is logged. This is a demo prompt, not enforcement of chart-level access control.
- **Viewing.** **Access log** in Patient details for administrators, also filterable in the existing administration audit page.
- **Tests.** Dedupe window, reason required in the out-of-team case, log visible only to administrators.

---

## Wave 2 (starts after W1 is merged)

### W6 Outpatient scheduling
Doctor and room calendars with seeded weekly templates (slot length, clinic hours); booking dialog (patient search or register, slot, visit type, optional referral from W4); statuses Booked → Arrived (opens an outpatient encounter through W1) → Finished, plus No-show and Cancelled with reason; server refuses double booking of doctor or room; Schedule view by day/week per doctor or clinic. Out of scope: waiting lists, patient self-booking.

### W7 Emergency department
An ED unit with treatment bays in `wards.js`; **Emergency** destination with a tracking board (waiting for triage, waiting for doctor, in treatment, awaiting results, ready for disposition) and time since arrival; arrival registration for known or unknown patients (W1) opening an Emergency encounter; triage (ESI 1–5, presenting complaint, vitals with NEWS2 reuse) with target-time overrun highlighting; doctor and bay assignment; disposition: discharge, admit to a ward bed (W1 admit), or transfer.

### W8 Discharge summary (epicrisis)
Draft generated from the encounter: diagnoses (W2), procedures and key events, significant results (W3), medications at discharge (existing home-medication import), recommendations and follow-up as free text; the author signs it; later amendments keep revisions; a print stylesheet. W1 discharge warns when there is no signed summary.

### W9 Radiology (RIS)
Imaging order composer (modality, region, contrast, clinical question, priority; contrast warns on recorded contrast allergy); radiology worklist Scheduled → Performed → Reported; the radiologist writes and signs the report; the report appears in the Imaging tab and goes through W3's acknowledgement.

## Wave 3

### W10 Operating room (minimal)
Theatre booking using W6 calendars with operating rooms as resources; daily theatre list; WHO surgical safety checklist (sign in, time out, sign out); operation note in documentation. Anaesthesia record and instrument counts are out of scope.

## Explicitly not in the MVP
Billing and health-insurance service codes, national integrations (mocked at most), patient portal, real authentication, interaction/renal dosing checks beyond the current formulary rules.
