# EHR demo database

PostgreSQL 17 stores all application tables. The server connects with `pg` using `EHR_POSTGRES_URL` or the local development settings. The default installation uses schema `ehis`. `EHR_DB_PATH` is the prefix for key files and log checkpoints. A custom prefix selects a schema based on its absolute path. Keep that path stable across restarts. `:memory:` selects a disposable PostgreSQL schema that the application drops on close.

**JSON in PostgreSQL.** Almost every table has the form `id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON)`. The `data` column holds one JSON object (in `patient_details`, any JSON value). The key column repeats the object's `id` (or another key from it). Writes are upserts (`INSERT ... ON CONFLICT DO UPDATE SET data=excluded.data`) unless noted. Filtering inside the JSON uses `ehr_text`.

**Seeds live in code.** The demo patients, their encounters, notes, prescriptions, observations and events are assembled in `ehr/model.js` (`patientRecords`). `ehr/demo-history.js` supplies Maya Bennett's ongoing hospitalization history from 9 November through the 4 December demo date, all linked to her `current` encounter; `ehr/demo-ward-data.js` supplies the additional internal medicine doctors and sparse ward charts. The seed includes 16 inpatients on Ward 4A, 24 on Ward 4B, 6 on surgical Ward 3A, 2 in Hospice and one outpatient. The 46 sparse ward charts deliberately have no care entries. Other seeds are in `ehr/diagnoses.js` (`seedDiagnoses`), `ehr/outpatient.js` (templates, blocks, appointments), `ehr/radiology.js` (`seededImagingOrders`), `ehr/or-icu.js` (`seedConfig`, `seedOperations`), `ehr/discharge.js` (documents and certificates from other providers) and `workTasks` in `ehr/model.js`. They are never written to the database. When the workspace is built, stored rows are laid over the seeds: a row with the same id as a seeded item replaces it, and rows with new ids are added.

**Demo clock.** Clinical times are ISO 8601 strings from a fixed demo clock: `demoNow` is `2026-12-04T10:30:00+02:00`, and every call to `currentTime()` returns `demoNow` plus one more millisecond (the `clock` sequence), written in UTC (`2026-12-04T08:30:00.042Z`). Times therefore stay in order, and the clock does not move between server restarts. Seeded times use `+02:00`/`+03:00` offsets. Only a few values use the real clock: `sessions.expires_at`, `chart_access.seenAt`, `ops_alerts.at` and backup file names.

**Ids.** Readable ids come from the `sequences` table (`NOTE-000001`, `ORD-0001`, `ENC-000001`, and so on). Each prefix has its own counter.

**Reset demo.** `POST /reset` deletes the rows of every clinical table and writes one `workspace.reset` audit entry per patient. Revisions written before the reset can no longer be reversed. Reset keeps `profiles`, `staff_access`, `app_settings`, `sessions`, `audit` and `sequences`, and it also keeps `chart_access`, `or_config` and all operations tables (`ops_meta`, `ops_config`, `ops_alerts`, `archived_encounters`, `saved_reports`). Each table below says whether Reset clears it.

**Audit.** Every change made through the API is appended to `audit` in the same transaction as the change itself (see Core).

In the field tables, "(inferred)" marks a meaning read from how the code uses a field rather than from code that states it.

## Core

Tables created in `server/ehr-api.mjs`.

### notes

Key: `id` (`NOTE-000001`). Written by: `ehr-api.mjs` (`insertNote` on `POST /notes`, `saveNote` on `PUT /notes/:id` and on revert). Reset demo: clears. Seeded notes from `patientRecords` are not stored, and only notes created in the demo can be edited.

| Field | Type | Meaning |
|---|---|---|
| id | string | `NOTE-` + six digits. |
| patientId | string | Patient the note belongs to. |
| encounterId | string | Encounter of that patient. |
| kind | string | Documentation type id from `ehr/documents.js` (`clinical`, `nursing`, `physiotherapy`, `consultation`, ...). |
| title | string | Type title and date, for example `Clinical note · 04 Dec 2026`. |
| noteDate | string | Date in Tallinn time, `YYYY-MM-DD`. |
| body | string | Note text, up to 20,000 characters. |
| authorId | string | Staff id of the author. Only the author may edit the note. |
| author | string | Author name. |
| time | string | Creation time. |
| status | string | `Signed`, or `Voided` after a revert of the creation. |
| editable | boolean | `true` for demo notes, `false` once voided. |
| version | integer | Starts at 1 and increases with each edit (optimistic locking). |
| updatedAt | string or null | Time of the last edit or revert. |

### orders

Key: `id` (`ORD-0001`). Written by: `ehr-api.mjs` (`insertOrder` on `POST /orders`, `saveOrder` on edit, cancel, cancel-remaining, revert, and when a laboratory work item is cancelled). Reset demo: clears. The shape is built by `draftOrder`/`confirmOrder`/`confirmOrderSeries` in `ehr/model.js`.

| Field | Type | Meaning |
|---|---|---|
| id | string | `ORD-` + four digits. |
| patientId | string | Patient. |
| encounterId | string | The patient's active encounter when ordered (`current` if there is none). |
| panelId | string, optional | Panel id when the tests match a whole panel (for example `liver`). |
| testIds | string[] | Test ids from the `tests` catalogue in `ehr/model.js`. |
| label | string | Display name of the order. |
| tests | string[] | Short labels of the tests. |
| specimen | string | Specimen and tube description. |
| timing | string | `now`, `tomorrow` or `scheduled`. |
| scheduledAt | string | Planned collection time. |
| priority | string | `routine` or `urgent`. |
| status | string | `ordered` or `cancelled`. |
| createdAt | string | Time the order was saved. |
| repeat | object, optional | `{ every, count }`: a repeat every 6, 8, 12 or 24 hours, 2 to 14 collections. |
| seriesId | string, optional | Id of the first order of a repeating series. |
| seriesIndex | integer, optional | Position of this collection in the series (starting at 1). |
| reusedFrom | object, optional | Server-derived source of a reused clinical order: `{ kind, id, label, at, by }`. The source must belong to the same patient and order kind. Imaging orders use the same metadata. |
| reuseReviewedAt, reuseReviewedBy | string, optional | Server time and signed-in author of explicit reuse review. |

### event_updates

Key: `(patient_id, event_id)`. Written by: `ehr-api.mjs` (`saveEvent` on `POST /events` and on revert). Reset demo: clears. Overrides a seeded editable procedure event. The shape comes from `updateCareEvent` in `ehr/model.js`.

| Field | Type | Meaning |
|---|---|---|
| patientId | string | Patient. |
| eventId | string | Id of the seeded procedure event. |
| status | string | `Ordered`, `Result pending`, `Done` or `Cancelled`. |
| plannedAt | string | Planned time, with a time zone. |
| indication | string | Indication, 1 to 500 characters. |

### staff_updates

Key: `id`, the departmental work item id. Written by: `ehr-api.mjs` (`saveStaff` on `POST /staff` and on revert, `clearOrderWorkflow` deletes it when an order is edited or cancelled), `ehr-lab-results.mjs` (on release) and `ehr-radiology.mjs` (on signing). Reset demo: clears. Holds the latest workflow status of a laboratory or radiology work item. The work items themselves are derived from events and orders (`getStaffItems` in `ehr/staff.js`).

| Field | Type | Meaning |
|---|---|---|
| id | string | Work item id: `order:<patientId>:<orderId>` (lab order), `event:<patientId>:<eventId>` (seeded lab or imaging event, or an imaging order shown as event `imaging-<IMG id>`), or `report:<patientId>:<reportId>`. |
| patientId | string | Patient. |
| role | string | Department: `laboratory` or `radiology`. |
| status | string | Laboratory: `Awaiting collection`, `Collected`, `Specimen received`, `In progress`, `Released`, `Cancelled`. Radiology: `Scheduled`, `In progress`, `Performed`, `Released`, `Cancelled`. |
| by | string, optional | Name of the staff member who set the status. Missing on rows written by a lab release or a revert. |
| at | string, optional | Time of the status change. Missing on the same rows. |
| history | object[], optional | Recorded transitions `{ status, at, by, reason? }`, appended by new workflow changes, result release and workflow reversal. Older unrecorded transitions are not inferred. |

### task_updates

Key: `id` (a seeded work task id such as `TASK-CONSULT-MAYA`). Written by: `ehr-api.mjs` (`saveTask` on `POST /tasks/:id/complete|reopen`). Reset demo: clears. Each row is a full copy of a seeded `workTasks` entry with its new status.

| Field | Type | Meaning |
|---|---|---|
| id | string | Task id. |
| patientId | string | Patient. |
| assignedTo | string | Staff id of the assignee. |
| kind | string | `consultation`, `review` or `physiotherapy`. |
| label | string | Short title. |
| body | string | Description. |
| status | string | `open` or `done`. |
| createdAt | string | Creation time (seeded). |
| dueAt | string | Due time (seeded). |
| version | integer | Increases with each status change. |
| updatedAt | string | Time of the last status change. |

### medications

Key: `id`. Written by: `ehr-api.mjs` (`saveMedication` on prescribe, change, import, stop, pause, resume and revert). Reset demo: clears. A row is either a new prescription (`RX-000001`) or an override of a seeded prescription with the same id (for example `med-enoxaparin`). Overrides keep the seeded fields and gain `patientId` and the changed status fields. New prescriptions are built by `draftPrescription` in `ehr/model.js` and `prescription()` in `ehr-api.mjs`.

| Field | Type | Meaning |
|---|---|---|
| id | string | `RX-` + six digits, or the seeded id. |
| patientId | string | Patient. |
| encounterId | string or null | Encounter the prescription was written in. |
| drugId | string | Formulary drug id. |
| name | string | Medicine name. |
| form | string | Product form, for example `Tablet` or `Infusion`. |
| dose | string | Dose as listed for the product, for example `40 mg` or `1,000 mL`. |
| route | string | Route, for example `Oral`, `IV`, `Subcutaneous`. |
| frequency | string | Frequency, for example `Once daily`, `Every 8 hours as needed`, `Continuous`. |
| times | string[] or null | Administration times `HH:MM` for scheduled doses. |
| indication | string | Indication, empty if not given. |
| dailyMg | number or null | Highest daily amount in mg that the dose and frequency allow. |
| maxDailyMg | number or null | Daily limit applied (weight-based where the product has one). |
| infusion | object, optional | Pump settings. Fluids: `{ unit: 'mL/h', rate, additives: [{ id, name, amount, mmol }] }`. Titrated drugs: `{ unit, rate, min, max, target, mcgPerMl, weightKg }`. |
| allergyOverride | object, optional | `{ allergy, reason }` when prescribed despite a recorded allergy. |
| start | string | Start time (`startAt` from the request, or now). |
| status | string | `Active`, `Scheduled`, `Paused`, `Stopped`, `Replaced`, `Entered in error` (seeded rows may also be `Completed`). |
| authorId | string | Staff id of the prescriber. |
| author | string | Prescriber name. |
| replaces | string, optional | Id of the prescription this one replaced (a change). |
| replacedBy | string, optional | Id of the replacing prescription. |
| end | string, optional | End time (stop or replacement). |
| stopReason | string, optional | Reason given when stopped. |
| holds | object[], optional | Pauses: `{ from, until, reason, by, previousStatus }`. |
| importedFrom | object, optional | `{ source, id }`: the list and item it was imported from. |

### doses

Key: `id`, the dose slot. Written by: `ehr-api.mjs` (`saveDose` on `POST /doses` and `/doses/batch`. `deleteDose` removes the row when a dose is reset to planned). Reset demo: clears. The shape comes from `updateDose` in `ehr/model.js`.

| Field | Type | Meaning |
|---|---|---|
| id | string | `<medicationId>@<YYYY-MM-DDTHH:mm>` for a planned slot, or `<medicationId>@prn@<YYYY-MM-DDTHH:mm>` for an as-needed dose (Tallinn time). |
| medicationId | string | Prescription. |
| patientId | string | Patient. |
| plannedAt | string or null | Planned time of the slot, `null` for as-needed doses. |
| action | string | `given`, `skipped` or `rescheduled`. |
| time | string or null | Time given, or the new time of a rescheduled dose. `null` when skipped. |
| reason | string or null | Reason (required when skipped). |
| prn | boolean, optional | `true` for an as-needed dose. |
| by | string | Name of the nurse who recorded it. |
| recordedAt | string | Time recorded. |

### vitals

Key: `id` (`OBS-000001`). Written by: `ehr-api.mjs` (`saveVitals` on `POST /vitals`, also used for emergency triage, and on revert). Reset demo: clears. The shape comes from `draftVitals` in `ehr/model.js`. Seeded observation sets live in `patientRecords`.

| Field | Type | Meaning |
|---|---|---|
| id | string | `OBS-` + six digits. |
| patientId | string | Patient. |
| round | string or null | Planned observation round this set answers. |
| time | string | Time the observations were taken. |
| values | object | Any of `heartRate`, `systolic`, `diastolic`, `respiratoryRate`, `spo2`, `temperature` (numbers), `oxygen` (boolean, supplemental oxygen) and `consciousness` (ACVPU letter). |
| by | string | Name of the recorder. |
| recordedAt | string | Time saved. |
| status | string | `Recorded`, or `Entered in error` after a revert. |

### home_medications

Key: `id`. Written by: `ehr-api.mjs` (`saveHome` on record, change, stop, import and revert). Reset demo: clears. A row is a new entry (`HOME-000001`) or an override of a seeded entry with the same id.

| Field | Type | Meaning |
|---|---|---|
| id | string | `HOME-` + six digits, or the seeded id. |
| patientId | string | Patient. |
| drugId, name, form, dose, route, frequency, indication | string | Same meaning as in `medications`. |
| source | string | `Patient`, `Relative or carer`, `Prescription centre` or `New prescription`. |
| allergyOverride | object, optional | `{ allergy, reason }`. |
| status | string | `Taking`, `Stopped` or `Entered in error`. |
| recordedAt | string | Time first recorded. |
| recordedBy | string | Name of the person who recorded it. |
| authorId | string | Staff id of that person. |
| updatedAt, updatedBy | string, optional | Last change. |
| end, stopReason, stoppedBy | string, optional | Set when stopped. |
| importedFrom | object, optional | `{ source, id }` when imported from a prescription list. |

### infusion_events

Key: `id` (`INF-000001`). Written by: `ehr-api.mjs` (`saveInfusion` on `POST /infusions` and on revert). Reset demo: clears. The shape comes from `updateInfusion` in `ehr/model.js`.

| Field | Type | Meaning |
|---|---|---|
| id | string | `INF-` + six digits. |
| patientId | string | Patient. |
| medicationId | string | The continuous infusion prescription. |
| action | string | `started`, `rate` (titration), `bag` (new bag or syringe) or `stopped`. |
| time | string | Time of the entry. |
| rate | number or null | Rate in the prescription's unit when starting or titrating. |
| reason | string or null | Optional reason. |
| by | string | Nurse name. |
| recordedAt | string | Time saved. |
| status | string, optional | `Entered in error` after a revert. Missing otherwise. |

### audit

Key: `id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY`, plus column `patient_id TEXT NOT NULL`. Written by: `appendAudit` in `ehr-api.mjs` (every mutation, in the same transaction), and the operations and reports modules through the same function. Reset demo: keeps. The API shows a row as `REV-` + its id padded to six digits. `patient_id` is usually a patient id, but can also be `admin` (settings, users, system, reports, search), `ward:<wardId>` (bed status), `calendar:<userId>` (calendar entries), `theatre:config` (OR catalogues) or a team id (team changes). The row is built by `change()` and completed by `appendAudit`.

| Field | Type | Meaning |
|---|---|---|
| action | string | What happened, for example `note.created`, `order.cancelled`, `encounter.discharged`, `workspace.reset`. |
| entityType | string | Kind of record: `note`, `order`, `medication`, `dose`, `encounter`, `location`, `workflow`, `diagnosis`, `operation`, `system`, and others. |
| entityId | string | Id of the changed record. |
| patientId | string | Same value as the `patient_id` column. |
| before | any | The record before the change, or `null` for a creation. |
| after | any | The record after the change, or `null` for a deletion. |
| role | string | Demo role of the request (`clinician`, `laboratory` or `radiology`, from the `X-Demo-Role` header). Entries from the operations and reports modules always use `clinician`. |
| userId | string | Staff id of the user. |
| userName | string | User name. |
| time | string | Demo-clock time of the change. |
| reverts | string, optional | `REV-` id of the revision this change reverses. |
| workflowBefore | string, optional | Work item status before an order cancellation. |
| workflowRole | string, optional | Department of a specimen collection recorded by ward staff. |
| locationBefore | object, optional | Patient location before an admission, visit start or discharge (used to reverse it). |
| bedStatusBefore | string or null, optional | Bed status before a discharge freed the bed. |
| reason | string, optional | Reason given when a dose administration was removed. |

### sequences

Columns: `name TEXT PRIMARY KEY, value INTEGER NOT NULL` (not JSON). Written by: `nextId()` in `ehr-api.mjs` (`INSERT ... ON CONFLICT DO UPDATE SET value=value+1 RETURNING value`), used by every module. Reset demo: keeps, so ids and the demo clock continue after a reset. Names in use: `clock`, `note`, `order`, `medication`, `home`, `infusion`, `vitals`, `team`, `patient`, `temporary-patient`, `encounter`, `diagnosis`, `referral`, `acknowledgement`, `discharge-document`, `work-certificate`, `transport`, `registry-message`, `appointment`, `template`, `block`, `queue`, `imagingOrder`, `accession`, `ed-visit`, `operation`, `orCatalogue`, `icu`, `report`.

### sessions

Columns: `token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL` (not JSON). Written by: `startSession` in `ehr-api.mjs` (on first workspace load and on sign-in). Rows are deleted on sign-in replacement, after expiry, by an administrator in the System view, and by the retention job. Reset demo: keeps.

| Column | Type | Meaning |
|---|---|---|
| token_hash | text | SHA-256 hex of the `ehr_session` cookie token. The token itself is not stored. |
| user_id | text | Staff id from `ehr/care-teams.js`. |
| expires_at | integer | Expiry in Unix milliseconds, real clock (`sessionDays` setting). |

### teams

Key: `id` (`TEAM-000001`, or a seeded team id). Written by: `ehr-api.mjs` (`saveTeam` on `POST /teams` and `PUT /teams/:id`). Reset demo: clears. Seeded teams in `ehr/care-teams.js` are merged with these rows (`mergeTeams`).

| Field | Type | Meaning |
|---|---|---|
| id | string | Team id. |
| name | string | Team name, unique ignoring case. |
| memberIds | string[] | Staff ids of the members. |

### care_assignments

Key: `patient_id`. Written by: `ehr-api.mjs` (`saveAssignment` on `PUT /patients/:id/care-team`). Reset demo: clears. Seeded assignments are merged with these rows (`mergeAssignments`).

| Field | Type | Meaning |
|---|---|---|
| patientId | string | Patient. |
| teamIds | string[] | Care teams responsible for the patient. |
| staffIds | string[] | Individually assigned staff. |

### profiles

Key: `user_id`. Written by: `ehr-api.mjs` (`saveProfile` on `PUT /profile`, `PUT /profile/lab-favorites`, password clearing by an administrator) and `ehr-discharge.mjs` (`PUT /case-notifications`). Reset demo: keeps. Staff identities come from `ehr/care-teams.js`. This row adds personal settings and authentication data.

| Field | Type | Meaning |
|---|---|---|
| hospitalId | string | Chosen hospital. |
| wardId | string | Chosen ward. |
| workingRole | string, optional | Selected work-view role from the account's available roles; doctors/residents with administration rights may select `nurse`. This preference does not change assigned roles, permissions or author identity. |
| avatar | string or null | Profile picture as a `data:image/png|jpeg|webp;base64,...` URL, at most 48,000 characters. |
| passwordHash | string, optional | `scrypt$N$r$p$salt$hash` with a 32-byte derived key. Missing when the account has no password. |
| encryptedTotp | string, optional | Encrypted authenticator secret bound to the account. |
| totpStep | integer, optional | Last accepted time step. |
| labFavorites | object[], optional | Personal lab order sets: `{ id, name, testIds }`. |
| caseNotifications | object, optional | `{ admittedOutpatient, longOutpatient, openCase }` booleans. |
| sharedAt | object, optional | When each shared section last changed, in milliseconds: `patientColumns`, `showHolidays`, `views`, `phrases`, `labFavorites`, `avatar`. See [Staff settings](#staff-settings). |

Older databases may have a `role` field here. At start-up it is moved to `staff_access` and removed.

### staff_access

Key: `user_id`. Written by: `ehr-api.mjs` (`saveAccess` on `PUT /admin/users/:id`, and the start-up migration of profile roles). Reset demo: keeps. Overrides the seeded access of a staff member.

| Field | Type | Meaning |
|---|---|---|
| role | string | Staff role, for example `doctor`, `resident`, `nurse`, `student`, `physiotherapist`, `radiologist`. |
| admin | boolean | Administrator flag. |
| headOf | string or null | Department id the user heads, if any. |
| personalCode | string or null, optional | The person's Estonian personal code, entered by an administrator. It links the account to the same person's account at other hospitals. See [Staff settings](#staff-settings). Colleagues who are not administrators do not see it. |

### ai_usage

`server/ehr-ai-usage.mjs` stores one row per provider and key. The primary key is a keyed digest. The row contains the latest UTC month, estimated spend in billionths of a US dollar, a count of unpriced requests, and an optional comparison budget in cents. A new month resets the totals while preserving the budget. Neither demo reset nor point-in-time restore rewinds spending. Only administrators can read the totals or change budgets through `/admin/ai-usage`. OpenAI billing responses are never saved here.

### app_settings

Key: `id INTEGER PRIMARY KEY CHECK(id = 1)`, a single row. Written by: `ehr-api.mjs` (`saveSettings` on `PUT /admin/settings/:key`). Reset demo: keeps. Only values an administrator changed are stored. All others follow `defaultSettings` in `ehr/settings.js`.

| Field | Type | Meaning |
|---|---|---|
| defaultLanguage | string | Default user interface language. |
| defaultHospitalId | string | Hospital for users without a profile choice. |
| defaultWardId | string | Ward for users without a profile choice. |
| identificationCheck | string | `required` or `off`: whether emergency triage and departure need a wristband scan. |
| sessionDays | integer | Session length in days (1 to 7, default 1). |
| referralHoursUrgent | integer | Hours until an urgent referral is due. |
| referralHoursSameDay | integer | Hours until a same-day referral is due. |
| referralHoursRoutine | integer | Hours until a routine referral is due. |

### bed_statuses

Key: `bed_id` (`<wardId>-<bed number>`). Written by: `ehr-api.mjs` (`PUT /beds/:id`; a renamed bed's row follows it, a removed or newly added bed's row is deleted), `ehr-adt.mjs` (discharge sets `Cleaning`, a reversed discharge restores or deletes the row). Reset demo: clears. Occupied beds are derived from patient locations, not stored.

| Field | Type | Meaning |
|---|---|---|
| status | string | `Available`, `Cleaning`, `Reserved` or `Closed`. |

### admin_config: orgUnits

The organisation structure catalogue (`{ id, label, type, parent, staff, level }`; `level` is the hospital level of a hospital unit, `Regional hospital`, `Central hospital` or `General hospital`, and empty on other units; schema version 5 gives a structure saved before it the sample hospitals' levels) is also the ward list: each `Ward` unit directly under a `Department` unit is a ward, keyed by the unit's `id` (used in `ward_layouts.ward_id` and `bed_statuses.bed_id`), and its `label` is the ward name that patient locations and bed bookings store. Schema version 4 adds back any sample ward or ward department missing from a structure saved before.

### ward_layouts

Key: `ward_id`. Written by: `ehr-api.mjs` (`PUT /beds/:id/layout`, `POST /beds/:id/remove`, `PUT /wards/:id/rooms`, `POST /wards/:id/beds`). Reset demo: clears, which restores the sample plans in `ehr/wards.js`. A row replaces the ward's whole sample plan. Positions are percent of the plan; a bed's `x` and `y` are its centre, a room's its top left corner. Rows saved before rooms could be edited hold only the bed list; their rooms come from the sample plan.

| Field | Type | Meaning |
|---|---|---|
| rooms | array | `{ label, kind, x, y, w, h }`; `kind` is `patient`, `intensive`, `service` or `corridor` (a corridor has no walls to snap to). |
| beds | array | `{ number, status, x, y }`; `status` is the bed's starting status, overridden by `bed_statuses`. |

### patient_details

Key: `(patient_id, field)`. Written by: `ehr-api.mjs` (`saveDetail` on `PUT /patients/:id/details/:field` and on revert). Location rows are also written by `ehr-adt.mjs`, `ehr-outpatient.mjs`, `ehr-emergency.mjs` and `ehr-or-icu.mjs`. Reset demo: clears. Each row replaces one editable field of the patient record. Identity fields (name, personal code, birth date, sex) are never stored here. `data` is the value itself, which may be a JSON string, number, array or object.

| field | Value type | Meaning |
|---|---|---|
| contact | object | `{ address, phone, email, nextOfKin: { name, relation, phone } or null }`. Each text may be `null`. |
| allergies | string[] | Allergy list, or `["No known drug allergies"]`. |
| conditions | string[] | Condition list, or `["No active conditions recorded"]`. |
| bloodType | string | `O+`, `O-`, `A+`, `A-`, `B+`, `B-`, `AB+`, `AB-` or `Unknown`. |
| weightKg | number | Weight, 0.5 to 400 kg with one decimal. |
| careProfile | string | `General care` (default) or `Intensive care`, independent of ward and bed. Doctors, residents and nurses may change it. A new inpatient admission starts with `General care`; transfers preserve it. Changes have audit revisions. |
| location | object | Current place. Ward: `{ setting: 'Inpatient', ward, bed }` (`bed` may be `null` while awaiting ward allocation). Clinic: `{ setting: 'Outpatient', clinic, room }`. Emergency: `{ setting: 'Emergency', ward: 'Emergency department', bay }` (`bay` may be `null`, meaning the waiting room). Not in care: `{ setting: 'Not in care' }`. |

Older databases had `patient_contacts` and `patient_lists`. At start-up their rows are copied here and the tables are dropped.

## Registration and ADT

Tables created in `server/ehr-adt.mjs`.

### patients

Key: `id` (`REG-000001`). Written by: `ehr-adt.mjs` (`savePatient` on `POST /patients` and `POST /patients/:id/identify`) and `ehr-emergency.mjs` (merge and unmerge). Reset demo: clears. Only registered patients are stored. Seeded patients (`DEMO-2048`, `DEMO-2051`, `DEMO-2062`) live in `patientRecords`. Later changes to editable fields go to `patient_details`, not to this row.

| Field | Type | Meaning |
|---|---|---|
| id | string | `REG-` + six digits. |
| name | string | Full name (a placeholder name for an unknown patient). |
| initials | string | First and last initials. |
| personalCode | string | Estonian personal identification code, or `TEMP-0001` for an unknown patient. |
| dob | string or null | Birth date from the code, `null` for an unknown patient. |
| sex | string | `Female` or `Male`. |
| age | integer | Age on the demo date (estimated for an unknown patient). |
| unknown | boolean, optional | `true` while the identity is temporary. |
| temporaryCode | string, optional | The former `TEMP-` code, set when the patient is identified. |
| contact | object | Contact details at registration (same shape as in `patient_details`). |
| bloodType | string | `Unknown` at registration. |
| weightKg | null | Not known at registration. |
| location | object | `{ setting: 'Not in care' }` at registration. |
| allergies, conditions | string[] | Empty at registration. |
| registeredAt | string | Registration time. |
| registeredBy | string | Name of the registering user. |
| mergedInto | string, optional | Patient id this temporary record was merged into. Merged records are hidden from lists. |
| mergedAt, mergedBy | string, optional | When and by whom the merge was done. |

### encounters

Key: `(patient_id, id)`. Written by: `ehr-adt.mjs` (`saveEncounter` on admission, visit start, discharge and revert), `ehr-outpatient.mjs` (arrival and finish) and `ehr-emergency.mjs` (arrival and departure). Reset demo: clears. A row is a new encounter (`ENC-000001`) or an override of a seeded encounter with the same id (for example a discharged `current`). Overrides have the seeded shape, with no `patientId` field. New encounters are built by `openEncounter` in `ehr/adt.js`.

| Field | Type | Meaning |
|---|---|---|
| id | string | `ENC-` + six digits, or a seeded id such as `current`. |
| patientId | string | Patient (new encounters only). |
| label | string | `Hospital admission`, `Outpatient visit`, `Emergency visit`, or the visit type of an appointment. |
| type | string | `Inpatient`, `Outpatient` or `Emergency`. |
| status | string | `Active`, `Completed` or `Cancelled` (seeds also use `Scheduled`). |
| start | string | Start time. |
| end | string or null | End time, `null` while active. |
| reason | string | Reason for admission or visit, or the presenting complaint. |
| location | string | Display text, for example `Internal medicine · Ward 4B`. |
| responsibleUserId | string or null | Responsible doctor or resident (may be `null` for an emergency visit). |
| responsible | string or null | That clinician's name. |
| dischargeDestination | string or null | `Home`, `Other hospital`, `Nursing care`, `Deceased`, or an emergency disposition such as `Admitted to ward` or `Left without being seen`. |
| openedBy | string, optional | Name of the user who opened it. |
| dischargedBy | string, optional | Name of the user who closed it. |
| appointmentId | string, optional | Appointment whose arrival opened the visit. |

## Diagnoses

### diagnoses

Key: `id` (`DX-000001`, or a seeded id such as `dx-maya-gallstones`). Written by: `server/ehr-diagnoses.mjs` (`save` on `POST /diagnoses`, `PUT /diagnoses/:id` and revert). Reset demo: clears. The values are validated by `draftDiagnosis` in `ehr/diagnoses.js`. Saved rows replace seeded diagnoses with the same id.

| Field | Type | Meaning |
|---|---|---|
| id | string | Diagnosis id. |
| patientId | string | Patient. |
| encounterId | string | Encounter. It cannot change after creation. |
| code | string | ICD-10 code from `ehr/icd10.js`. |
| kind | string | `Main`, `Secondary`, `Complication` or `External cause`. One main diagnosis per encounter. |
| certainty | string | `Confirmed` or `Suspected`. |
| onset | string or null | Onset date `YYYY-MM-DD`, not in the future. |
| status | string | `Active`, `Resolved` or `Entered in error`. |
| onProblemList | boolean | Whether it appears on the patient's problem list. |
| copiedFrom | object, optional | Server-derived provenance of a reused diagnosis: `{ id, encounterId, recordedAt, recordedBy }`. The source must have the same patient and code in another encounter; editing retains this source. |
| authorId | string | Staff id of the author (missing on seeds). |
| author | string | Author name. |
| time | string | Recording time. |
| version | integer | Increases with each change. |
| updatedBy, updatedAt | string, optional | Last change. |

## Referrals

### referrals

Key: `id` (`REF-000001`). The table is created in `ehr-api.mjs` and written by `server/ehr-referrals.mjs` (`POST /referrals`, `/referrals/:id/accept|decline|cancel|acknowledge`, answering through a consultation note, and booking or unbooking from outpatient scheduling). Reset demo: clears.

| Field | Type | Meaning |
|---|---|---|
| id | string | `REF-` + six digits. |
| patientId | string | Patient. |
| encounterId | string | Encounter the referral was written in. |
| requesterId | string | Staff id of the requesting doctor. |
| requester | string | Requester name. |
| targetType | string | `specialty`, `colleague` or `outpatient`. |
| targetId | string | Specialty or clinic id, or a colleague's staff id. |
| priority | string | `Routine`, `Same day` or `Urgent`. |
| question | string | Clinical question, up to 2000 characters. |
| status | string | `Requested`, `Accepted`, `Declined`, `Cancelled` or `Answered`. |
| createdAt | string | Creation time. |
| dueAt | string | Due time from the priority and the referral settings. |
| version | integer | Increases with each change. |
| updatedAt | string, optional | Last change. |
| handledBy, handledById | string, optional | Who accepted, declined, cancelled or answered it. |
| reason | string, optional | Reason for declining or cancelling. |
| noteId | string, optional | Consultation note that answered it. |
| answeredAt | string, optional | Time of that note. |
| acknowledgedAt | string, optional | When the requester acknowledged the answer or decline. |
| appointmentId | string or null, optional | Appointment booked from this referral. Set to `null` when the booking is cancelled or missed. |

## Laboratory

Tables created in `server/ehr-lab-results.mjs`.

### lab_results

Key: `id`, the laboratory work item id (`order:<patientId>:<orderId>` or `event:<patientId>:<eventId>`). Written by: `ehr-lab-results.mjs` (`saveResult` on `POST /lab-results/:id/save|release|amend`). Reset demo: clears. Released and amended values are added to the patient's observations when the workspace is built. The content is validated by `draftResult` in `ehr/lab-results.js`.

| Field | Type | Meaning |
|---|---|---|
| id | string | Work item id. |
| patientId | string | Patient. |
| orderId | string or null | Lab order (`orders.id`), if the item came from an order. |
| sourceEventId | string or null | Seeded laboratory event, if the item came from one. |
| encounterId | string | Encounter. |
| label | string | Order or panel label. |
| time | string | Planned or collection time of the work item. |
| values | object, optional | Numeric results by test id, for example `{ "alt": 185 }`. |
| report | object, optional | Pathology report instead of values: `{ specimen, macroscopy, microscopy, conclusion }`. |
| status | string | `Entered`, `Released` or `Amended`. |
| version | integer | Increases with each save. |
| enteredBy, enteredAt | string | Last entry. |
| releasedBy, releasedAt | string, optional | Release. |
| amendments | object[] | Earlier content: `{ at, by, reason, values }` or `{ at, by, reason, report }`. |

### result_acknowledgements

Key: `id` (`ACK-000001`). Written by: `ehr-lab-results.mjs` (`insertAcknowledgement` on `POST /acknowledgements`, which serves laboratory and imaging results). Reset demo: clears. Rows are only inserted, never updated.

| Field | Type | Meaning |
|---|---|---|
| id | string | `ACK-` + six digits. |
| sourceType | string | `lab` or `imaging`. |
| sourceId | string | `lab_results.id` or `imaging_reports.id`. |
| sourceVersion | integer | Version of the result that was acknowledged. A newer amendment needs a new acknowledgement. |
| patientId | string | Patient. |
| userId, userName | string | Acknowledging doctor. |
| at | string | Time. |
| comment | string or null | Optional comment, up to 500 characters. |

## Discharge

`server/ehr-discharge.mjs` creates its four tables from a `tables` array with the same `id`/`data` layout. All four are cleared by Reset demo. "Registry" submissions are local demo records with a generated message id. Nothing is sent.

A submission object is `{ registry, document, documentId, messageId, status: 'Sent (demo)', at }`. `registry` is `Health information system`, `Health Insurance Fund`, `Cause of death register` or `Pathology department`, and `messageId` looks like `TIS-DEMO-000001`.

### discharge_documents

Key: `id` (`EPI-000001`). Written by: `POST /discharge-documents`, `PUT /discharge-documents/:id`.

| Field | Type | Meaning |
|---|---|---|
| id | string | `EPI-` + six digits. |
| patientId | string | Patient. |
| encounterId | string | Encounter. |
| kind | string | `epicrisis` (discharge summary) or `autopsy` (autopsy referral). |
| sections | object | Section texts. Epicrisis: `diagnoses`, `course`, `results`, `medications`, `recommendations`. Autopsy: `clinical`, `causeOfDeath`, `question`. Up to 8000 characters each. |
| status | string | `Draft` or `Signed`. |
| authorId, author | string | Author. |
| createdAt | string | Creation time. |
| signedAt | string or null | Signing time. |
| updatedAt | string, optional | Last save. |
| amendedAt | string, optional | Last change after signing. |
| version | integer | Increases with each save. |
| sentTo | object, optional | Submission to the pathology department (signed autopsy referral). |

### case_closures

Key: `id` = `<patientId>|<encounterId>`. Written by: `POST /patients/:id/encounters/:id/close-case`, and by an amended summary (adds a resubmission).

| Field | Type | Meaning |
|---|---|---|
| id | string | Patient and encounter id joined by `|`. |
| patientId | string | Patient. |
| encounterId | string | Closed encounter. |
| closedAt | string | Time. |
| closedById, closedBy | string | Closing doctor. |
| submissions | object[] | Submissions sent at closure and later (discharge summary, death notice, amended summary). |

### work_certificates

Key: `id` (`TVL-000001`). Written by: `POST /work-certificates`, `POST /work-certificates/:id/close|cancel`.

| Field | Type | Meaning |
|---|---|---|
| id | string | `TVL-` + six digits. |
| patientId | string | Patient. |
| encounterId | string | Encounter. |
| type | string | `Sick leave` or `Care leave`. |
| start | string | Start date `YYYY-MM-DD`. |
| end | string or null | End date, set when closed. |
| diagnosisCode | string | ICD-10 code. |
| status | string | `Active`, `Closed` or `Cancelled`. |
| issuedById, issuedBy | string | Issuing doctor. |
| createdAt | string | Creation time. |
| overlapConfirmed | boolean | Whether an overlapping certificate was confirmed. |
| messageId | string | Demo Health Insurance Fund message id (`HIF-DEMO-...`). |
| changedBy, changedAt | string, optional | Close or cancel. |
| version | integer | Increases with each change. |

### transports

Key: `id` (`TR-000001`). Written by: `POST /transports`, `POST /transports/:id/status`.

| Field | Type | Meaning |
|---|---|---|
| id | string | `TR-` + six digits. |
| patientId | string | Patient. |
| encounterId | string or null | Active encounter, or else the latest one. |
| mode | string | `Sitting`, `Wheelchair`, `Stretcher`, `Ambulance` or `Mortuary vehicle`. |
| from, to | string | Start and destination. |
| time | string | Planned time. |
| note | string or null | Note, up to 300 characters. |
| status | string | `Booked`, `Done` or `Cancelled`. |
| bookedById, bookedBy | string | Booking user. |
| createdAt | string | Booking time. |
| changedBy, changedAt | string, optional | Status change. |
| version | integer | Increases with each change. |

## Outpatient

Tables created in `server/ehr-outpatient.mjs`. Seeded templates, blocks and appointments are in `ehr/outpatient.js`, and saved rows with the same id replace them.

### appointments

Key: `id` (`APT-000001`). Written by: `POST /appointments` and `POST /appointments/:id/arrive|call|finish|no-show|cancel`. Reset demo: clears.

| Field | Type | Meaning |
|---|---|---|
| id | string | `APT-` + six digits. |
| patientId | string | Patient. |
| templateId | string | Slot template the slot came from. |
| userId | string | Calendar owner (doctor or resident). |
| clinic, room | string | Place. |
| deviceId | string or null | Medical device of the slot, if any. |
| start, end | string | Slot times. |
| visitType | string | `Outpatient visit`, `Follow-up visit`, `Virtual visit`, `Day hospital`, `Consultation`, `Tumour board` or `Procedure`. |
| priority | string | `Routine` or `Urgent`. |
| reason | string | Reason, up to 200 characters (may be empty). |
| referralId | string or null | Referral booked by this appointment. |
| encounterId | string or null | Encounter opened or joined on arrival. |
| status | string | `Booked`, `Arrived`, `Called in`, `Finished`, `No-show` or `Cancelled`. |
| warningsConfirmed | string[], optional | Booking warnings the user confirmed. |
| createdAt, createdBy, createdById | string | Booking. |
| arrivedAt | string, optional | Arrival time. |
| queueNumber | string, optional | Queue number, for example `Q001`. |
| calledAt | string, optional | Last call-in time. |
| calls | integer, optional | Number of call-ins. |
| finishedAt | string, optional | End of the visit. |
| cancelReason | string, optional | Cancellation reason. |
| updatedAt, updatedBy | string, optional | Last status change. |
| version | integer | Increases with each change. |

### calendar_entries

Key: `id` (`TPL-000001` or `BLK-000001`, or a seeded id). Written by: `POST /calendar/templates`, `POST /calendar/blocks`, `POST /calendar/templates|blocks/:id/remove`. Reset demo: clears. Holds two kinds of row, told apart by `kind`.

| Field | Type | Meaning |
|---|---|---|
| id | string | Entry id. |
| kind | string | `template` (slot template) or `block` (blocked time). |
| userId | string | Calendar owner. |
| status | string | `Active` or `Removed`. |
| createdBy, createdAt | string | Creation (missing on seeded entries). |
| removedBy | string, optional | Who removed it. |
| clinic, room | string | Template: place. |
| deviceId | string or null | Template: device. |
| weekdays | integer[] | Template: weekdays 1 to 7 (1 = Monday, inferred). |
| from, to | string | Template: daily opening times `HH:MM`. |
| slotMinutes | integer | Template: slot length (10, 15, 20, 30, 45 or 60). |
| validFrom, validTo | string | Template: validity dates. |
| restriction | string or null | Template: `cito`, `follow-up`, `own` or `referral`. |
| ruleMode | string | Template: `block` or `warn` when the restriction is broken. |
| start, end | string | Block: blocked period. |
| reason | string | Block: reason. |

## Radiology

Tables created in `server/ehr-radiology.mjs`.

### imaging_orders

Key: `id` (`IMG-000001`). Written by: `POST /imaging-orders` and `POST /imaging-orders/:id/cancel`. Reset demo: clears. The external seeded order `IMG-EXT-0001` is in code, and a saved row with that id replaces it. The shape comes from `draftImagingOrder` in `ehr/radiology.js`.

| Field | Type | Meaning |
|---|---|---|
| id | string | `IMG-` + six digits. |
| accession | string | Accession number `RIS-000001`. |
| patientId | string | Patient. |
| encounterId | string | Encounter. |
| modality | string | `xr`, `us`, `ct`, `mr` or `nm`. |
| region | string, optional | Body region (all modalities except nuclear medicine). |
| exam | string, optional | Nuclear medicine examination id. |
| contrast | boolean | Contrast requested (CT and MRI only). |
| label | string | Display name, for example `MRI · Spine`. |
| procedureCode | string | Procedure code, for example `MR-SPINE`. |
| doseMsv | number | Typical effective dose in mSv. |
| priority | string | `Routine`, `Urgent` or `Emergency`. |
| question | string | Clinical question. |
| scheduledAt | string | Planned time. |
| pregnancy | string, optional | `Not pregnant`, `Possibly pregnant`, `Pregnant` or `Unknown` (ionising imaging of patients who may be pregnant). |
| allergyOverride | object, optional | `{ allergy, reason }` for contrast despite an allergy. |
| source | string | `Internal` (or `External` for the seed). |
| requesterId, requester | string | Ordering doctor. |
| requesterDepartment | string or null | Department and ward of the requester. |
| createdAt | string | Order time. |
| status | string | `ordered` or `cancelled`. |
| cancelledBy, cancelledAt | string, optional | Cancellation. |
| version | integer | Increases with each change. |

### imaging_reports

Key: `id`, the radiology work item id (`event:<patientId>:<eventId>` or `report:<patientId>:<reportId>`). Written by: `POST /imaging-reports/:id/save|sign|amend`. Reset demo: clears. The content comes from `draftImagingReport` in `ehr/radiology.js`.

| Field | Type | Meaning |
|---|---|---|
| id | string | Work item id. |
| patientId | string | Patient. |
| sourceEventId | string | Chart event of the examination. |
| imagingOrderId | string or null | Imaging order, if any. |
| encounterId | string | Encounter. |
| label | string | Examination name. |
| modality | string | Modality label, for example `MRI`. |
| region | string or null | Body region. |
| time | string | Time performed. |
| performedBy | string or null | Who recorded the examination as performed. |
| indication | string or null | Clinical question. |
| requester | string or null | Ordering clinician. |
| accession | string | Accession number. |
| doseMsv | number | Effective dose in mSv. |
| report | object | `{ technique, findings, impression }`. Findings and impression are required to sign. |
| measurements | object | Measurements by id in the base unit. |
| entered | object | Measurements as typed when another unit was used, for example `"4.2 cm"`. |
| critical | boolean | Critical finding flag. |
| registry | boolean | Flag for a registry report (cancer registry, inferred from the interface messages). |
| status | string | `Entered`, `Released` or `Amended`. |
| version | integer | Increases with each save. |
| enteredBy, enteredAt | string | Last save. |
| releasedBy, releasedAt | string, optional | Signing. |
| amendments | object[] | Earlier content: `{ at, by, reason, report, measurements, entered, critical, registry }`. |

## Emergency

Tables created in `server/ehr-emergency.mjs`.

### ed_visits

Key: `(patient_id, encounter_id)`. Written by: `POST /emergency/arrivals` and `POST /emergency/:patientId/:encounterId/arrive|call|triage|update|depart`. Reset demo: clears. The default shape comes from `emergencyVisit` in `ehr/emergency.js`. The visit's encounter is in `encounters`, and the bay is in the `location` row of `patient_details`.

| Field | Type | Meaning |
|---|---|---|
| patientId | string | Patient. |
| encounterId | string | Emergency encounter. |
| number | string | Visit number, for example `E-0001`. |
| status | string | `Expected`, `Waiting for triage`, `Waiting for doctor`, `In treatment`, `Awaiting results` or `Ready for disposition`. |
| arrivalMode | string | `Self-presented`, `Ambulance` or `Referred`. |
| careLevel | string | `Ambulatory`, `General` or `Intensive`. |
| flags | string[] | Any of `Foreigner`, `Infection risk`, `Intoxicated`, `Police escort`. |
| expectedAt | string or null | Expected arrival (pre-registration). |
| arrivedAt | string or null | Arrival time. |
| calledAt | string or null | Last call-in. |
| triage | object or null | `{ system, level, complaint, discriminator, news2, vitalsId, time, by }`. `system` is `mts`, `esi` or `paediatric`, `level` is 1 to 5, and `vitalsId` points to `vitals`. |
| doctorId, doctor | string or null | Assigned doctor. |
| doctorAt | string or null | First time a doctor was assigned. |
| departedAt | string, optional | Departure time. |
| log | object[] | Board history: `{ time, label, detail, by }`. Shown as chart events. |
| version | integer | Increases with each change. |
| updatedAt | string | Last change. |

### patient_merges

Key: `source_id`, the temporary patient's id. Written by: `POST /patients/:id/merge`. The row is deleted when the merge is reversed from revision history. Reset demo: clears. It records enough to undo the merge of an unknown patient into an identified one.

| Field | Type | Meaning |
|---|---|---|
| sourceId | string | Temporary patient (`REG-...`). |
| targetId | string | Identified patient. |
| encounterIds | string[] | Encounters of the temporary record at the time of the merge. |
| moved | object[] | Rows moved to the target: `{ table, rowid, column?, json? }`. `column` means the `patient_id` column changed, and `json` means `data.patientId` changed. |
| removed | object[] | Rows deleted because they could not move: `{ table, row }`, with a full copy of the row's columns. |
| patientBefore | object | The temporary `patients` row before the merge. |

## Operating rooms and ICU

Tables created in `server/ehr-or-icu.mjs`. Seeded catalogues (`seedConfig`) and cases (`seedOperations`) are in `ehr/or-icu.js`. Saved rows with the same id replace them.

### or_config

Key: `id`, a catalogue key. Written by: `POST /or/config/:key` (operating room manager or administrator). Reset demo: keeps. Included in configuration export and import.

| Field | Type | Meaning |
|---|---|---|
| id | string | Catalogue: `theatres`, `equipment`, `services`, `materials`, `preparation`, `premedication`, `anaesthesiaForms`, `checklists`, `fields`, `workflow`, `criticalEvents` or `codes`. |
| items | object[] | The whole catalogue. Each item has an `id` (`<key>-<n>` for new items), a `label` and the columns of that catalogue (see `catalogues` in `ehr/or-icu.js`), for example a service has `category`, `ncsp`, `hif`, `minutes`, `cleaning`. |
| version | integer | Increases with each save (optimistic locking). |
| updatedBy, updatedAt | string | Last save. |

### operations

Key: `id` (`OP-000001`). Written by: `POST /operations` (request) and `POST /operations/:id/<action>` (plan, prepare, assess, approve, confirm, cancel, premedicate, event, checklist, form, parameters, drug, sample, import, critical, complete-anaesthesia, note, material, complete). Reset demo: clears. The shape is `blankCase()` plus `draftRequest` from `ehr/or-icu.js`.

| Field | Type | Meaning |
|---|---|---|
| id | string | `OP-` + six digits. |
| patientId, encounterId | string | Patient and open encounter. |
| priority | string | `Elective` or `Emergency`. |
| urgency | string or null | Emergency only: `Immediate`, `Within 6 hours` or `Within 24 hours`. |
| serviceId, label, category | string | Operation from the service catalogue. |
| ncsp | string | NCSP procedure code. |
| hif | string | Demo Health Insurance Fund service code. |
| minutes, cleaning | integer | Planned duration and cleaning time. |
| surgeonId | string | Operating surgeon. |
| desiredDate | string | Desired date `YYYY-MM-DD`. |
| indication | string | Indication. |
| isolation | boolean | Contact isolation needed. |
| diagnosisCode | string or null | One of the encounter's diagnoses. |
| fields | object | Values of configured extra fields for the request form. |
| status | string | `Requested`, `Approved`, `Scheduled`, `In progress`, `Completed` or `Cancelled`. |
| requestedBy, requestedById, requestedAt | string | Request. |
| theatreId | string or null | Planned room. |
| start | string or null | Planned start. |
| anaesthetistId, nurseId | string or null | Planned team. |
| equipmentIds | string[] | Shared equipment. |
| preparation | object | Done preparatory activities: item id to `{ by, at }`. |
| assessment | object or null | Pre-anaesthesia assessment: `asa`, `airway` (Mallampati), `plannedForm`, `risks`, `recommendations`, `fields`, `savedBy`, `savedAt`, and once signed `signedBy`, `signedAt`, `prefill` (a snapshot of record data shown on the form). |
| approval | object or null | Anaesthetist approval `{ by, at }`. |
| confirmation | object or null | Confirmation into the plan `{ by, at, override? }`. `override` is `{ conflicts, override }` when confirmed despite conflicts. |
| premedication | object[] | Ordered sets: `{ setId, label, lines, by, at }`. |
| events | object[] | Key timestamps: `{ key, time, by, role }`. `key` is one of `timestampEvents` (`in-room`, `incision`, `out-room`, `recovery-arrival`, ...). |
| checklists | object | Checklist id to `{ <item index>: { by, at, role } }`. |
| anaesthesia | object | `forms` (`{ formId, label, kind, drugs, from, by }`), `parameters` (device parameter ids), `drugs` (`{ time, drug, dose, unit, source, by }`, where `source` is `manual` or `pump`), `samples` (`{ time, phase, source, values }`), `critical` (`{ id, label, time, note, by }`), `completedAt`, `completedBy`. |
| note | object or null | Operation note `{ primary, secondary, description, fields, savedBy, savedAt, signedBy?, signedAt? }`. |
| materials | object[] | Used items `{ itemId, label, kind, barcode, quantity, lot, serial, source, by, at }`. |
| services | object[] | Service codes entered automatically: `{ code, label, trigger, at }`. |
| cancellation | object or null | `{ by, at, reason }`. |
| recoveryFrom | object, optional | Patient location before the recovery room, used to move the patient back. |
| recoveryDestination | string, optional | `ward` or `icu`. |
| completedBy, completedAt | string, optional | Completion of the operation. |
| updatedBy, updatedAt | string | Last change. |
| version | integer | Increases with each change. |

### icu_entries

Key: `id` (`ICU-000001`, or `TISS-<patientId>-<date>`). Written by: `POST /icu/:patientId/monitor|pumps|tiss|activity`. Reset demo: clears. Monitor sets also appear among the patient's observations, but they are not copied to `vitals`.

| Field | Type | Meaning |
|---|---|---|
| id | string | Entry id. A TISS score has one row per patient and day, so scoring the day again replaces it. |
| patientId | string | Patient. |
| kind | string | `monitor`, `pumps`, `tiss` or `activity`. |
| by | string | Recorder (for `monitor`, with the suffix `· bedside monitor (demo)`). |
| recordedAt | string | Time saved. |
| sets | object[] | `monitor`: hourly `{ time, values }` from the demo bedside monitor. |
| time | string | `pumps`: reading time. `activity`: time of the activity. |
| readings | object[] | `pumps`: `{ medicationId, name, running, rate, unit, volumeLastHour }`. |
| date | string | `tiss`: scored day. |
| items | string[] | `tiss`: TISS-76 intervention ids (for example `t4-2`). |
| total | integer | `tiss`: points. |
| level | string | `tiss`: care class `I` to `IV`. |
| category | string | `activity`: `Procedure`, `Investigation` or `Nursing`. |
| label | string | `activity`: activity name. |
| note | string or null | `activity`: note. |

## Chart access log

### chart_access

Key: `id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY`, plus column `patient_id TEXT NOT NULL`. Written by: `server/ehr-access-log.mjs` (`POST /patients/:id/access` when a chart is opened). Disclosures include history, FHIR, CDA, HL7, attachments, raw messages, downtime, AI and research. A repeat opening by the same user with the same reason within 15 minutes is not stored again. Reset demo: keeps. The retention job deletes rows older than the access log retention period. The API shows a row as `ACC-` + six digits, and the admin audit page reads it when filtered to type `access`. The row has the same shape as an audit entry.

| Field | Type | Meaning |
|---|---|---|
| action | string | `chart.opened`, `chart.accessGranted` or a disclosure such as `record.workspace`. |
| entityType | string | Always `access`. |
| entityId | string | Patient id. |
| patientId | string | Patient id. |
| userId, userName | string | Reader. |
| role | string | The reader's staff role (not the demo role). |
| time | string | Demo-clock time. |
| seenAt | integer | Real time in Unix milliseconds, used for the 15-minute window and retention. |
| before | null | Always `null`. |
| after | object | `{ reason }`, `null` when the reader is on the care team or ward, otherwise `treatment`, `consultation`, `emergency` or `other`, with an optional `detail` text. |

The first delivery of a readable chart to each staff session records `record.workspace` with `after.sessionId`. A directory click can recheck one withheld chart with `GET /workspace?checkAccess=<patient id>`. While the chart remains restricted the response contains only the decision and session metadata. A normal workspace response follows once the chart is readable. A client with the current `staffTag` can send it in `X-EHR-Staff-Directory` to omit the unchanged staff list. The tag is specific to the viewer and underlying data version. The browser sends `X-EHR-Compact-Directory: 1` to receive empty chart list names once as `restrictedLists` and restores fresh empty arrays for each restricted record. Other clients still receive those empty lists on each record.

Indexes support lookup by reader and patient, opening time, grant recipient and expiry, and session delivery. A logged reason lasts for the configured hours or the same inpatient stay. Temporary grants require both an unexpired `after.expiresAt` and a matching `after.stayId`, including a null stay outside hospital.

When a partner hospital receives the patient's records, the row has action `record.shared`, the reader is the clinician there (`userId` is `<hospital id>:<their user id>`, `userName` ends with the hospital's name), and `after` is `{ reason, disclosure: "shared", recipient }`. See Change log for sharing.

### recent_charts

Each staff account has a separate row per hospital, keyed by `(user_id, hospital_id)`. The `patient_ids` text array holds at most 100 distinct IDs in most recently opened order. A successful chart opening updates the row in the same transaction as the access check and log, including repeat openings within 15 minutes. Workspace delivery alone leaves the list unchanged. Reset and restore preserve it. Partner synchronization excludes it.

The staff browser sends the selected sidebar hospital in `X-EHR-Hospital`. The server validates that selection against the hospital list and defaults to the profile hospital. It uses the authenticated account and existing chart permissions for access decisions. Workspace responses include `recentHospitalId` and only the currently readable `recentChartIds` for that account and hospital.

## Operations and reports

Tables created in `server/ehr-ops.mjs` and `server/ehr-reports.mjs`. Reset demo clears none of them. Restore preserves the live staff sessions, profiles, staff access, role definitions, application settings, AI keys, operations state, sealed logs and partner state except `sync_events`. It clears portal sessions. PostgreSQL maintains the full-text index as notes are restored. Configuration export and import cover `app_settings`, `or_config`, `staff_access`, `teams` and `ops_config`. Backups are encrypted logical PostgreSQL snapshots with authenticated JSON manifests in `backups/` beside the key prefix (or `EHR_BACKUP_DIR`). Archive extracts are encrypted `.enc` files in `archive/`.

### ops_meta

Columns: `key TEXT PRIMARY KEY, value TEXT NOT NULL` (not JSON). Written by: `ehr-ops.mjs` at start-up.

| key | Meaning |
|---|---|
| environment | The environment the database was created for: `development`, `demo`, `test`, `preproduction` or `production` (from `EHR_ENVIRONMENT`, default `development`). The server refuses to open the file under a different `EHR_ENVIRONMENT`. |
| demoClock | Shared demo clock `{mode, now, version}`. Normal preview defaults to live wall time; administrators set live or fixed Tallinn time through `PUT /api/ehr/admin/clock`. `GET /api/ehr/clock` returns the authenticated current snapshot without refreshing inactivity expiry. Clock edits are versioned and audited; saved historical records are unchanged. |
| simulationClock | Explicit simulation runs only (`EHR_SIMULATION=1`): a separate fixed clock advanced by `POST /api/ehr/simulation/clock`. Stored as `{mode, now, version}`; older plain timestamp values remain readable. Restored at start-up and restricted to forward changes. |

### ops_config

Key: `id INTEGER PRIMARY KEY CHECK(id = 1)`, a single row. Written by: `PUT /ops/config` (administrator) and configuration import. When the row is missing, `defaultOpsConfig` applies. The stored object is always complete.

| Field | Type | Meaning |
|---|---|---|
| backupIntervalHours | integer | Scheduled backup interval, 0 to 168 (0 turns it off). |
| backupKeepDays | integer | Days to keep backups (the newest is always kept). |
| retention | object | `{ clinicalYears, accessLogYears, sessionDays, alertDays }`. |
| archiveRules | object[] | `{ id, icd10Prefix, monthsAfterClosure }`: archive closed encounters with a matching diagnosis code (empty prefix = every code) this many months after closure. |
| alerts | object | `{ errorThreshold, slowRequestMs, webhookUrl, email }`. |
| notice | string | Maintenance notice shown to users, up to 300 characters. |
| exportTemplates | object[] | `{ id, name, sections, anonymise }`. `sections` come from `patient`, `diagnoses`, `notes`, `medications`, `results`, `events`, `imaging`. |

### ops_alerts

Key: `id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY`. Written by: `raise()` in `ehr-ops.mjs` (server errors, slow requests, failed or overdue backups, a failed database check, a restore), and `POST /ops/alerts/:id/acknowledge`. The same kind is not raised again within 15 minutes while unacknowledged. The retention job deletes old rows.

| Field | Type | Meaning |
|---|---|---|
| kind | string | `errors`, `slow`, `backupFailed`, `backupOverdue`, `databaseCheck` or `restored`. |
| params | object | Details for the message, for example `{ count, minutes }` or `{ route, ms }`. |
| severity | string | `info`, `warning` or `critical`. |
| at | string | Real time (ISO). |
| acknowledged | boolean | Whether an administrator acknowledged it. |
| acknowledgedBy | string, optional | Administrator name. |
| channels | string[] | Where it was "delivered": `In-app`, plus the configured webhook or e-mail (demo, not sent). |

### Backup and log files

Local `.pgbackup` backups are encrypted envelopes. The adjacent manifest authenticates the filename, ciphertext hash and table counts. Verify and restore with the application and the original `EHR_BACKUP_KEY`. Trusted legacy backups with matching manifests can be converted by `ops:backup -- migrate-legacy --apply`. The live PostgreSQL database, WAL and temporary files remain outside the application encryption envelope. The `.log-heads` file checkpoints the sealed logs. The audit key also protects TOTP and AI credentials. In production and preproduction, `EHR_ADMIN_PASSWORD` can initialise the first administrator.

### Retention and privacy decisions

- `retention_decisions` records a hold or erasure by patient and encounter. Restore checks for holds and reapplies erasures in the same transaction. The current patient and encounter sequence counters provide lower bounds for restored counters.
- `archive_cleanup` queues generated filenames for removal after commit and for retries during maintenance. `archive_moves` maps old archive paths to encrypted files so older backups can resolve the current files.
- `privacy_requests` stores a request kind, patient, time, decision and decision time. At most one open request of each kind is allowed for each patient. Staff review references stay in the sealed audit log. The patient sees only their own request history. The queue survives restore.

### archived_encounters

Key: `(patient_id, encounter_id)`. Written by: the archiving step of the daily maintenance job (`archive()` in `ehr-ops.mjs`). Archiving inserts once (`ON CONFLICT DO NOTHING`). Reviewed erasure removes the encounter's archive entry. When the workspace is built, the object is attached to the encounter as `encounter.archived`, and the encounter stays readable.

| Field | Type | Meaning |
|---|---|---|
| archivedAt | string | Demo-clock time of archiving. |
| ruleId | string | Archiving rule that matched. |
| icd10Prefix | string | That rule's code prefix. |
| monthsAfterClosure | integer | That rule's delay. |
| file | string or null | Archive extract path relative to the database directory, `null` for an in-memory database. |

### saved_reports

Key: `id` (`REP-00001`). Written by: `POST /reports/saved` and `POST /reports/saved/:id/delete` in `ehr-reports.mjs`. Doctors and administrators can save reports.

| Field | Type | Meaning |
|---|---|---|
| id | string | `REP-` + five digits. |
| name | string | Report name, unique per owner. |
| shared | boolean | Visible to every user when `true`, otherwise to the owner only. |
| spec | object | Report definition `{ dataset, from, to, groupBy, measure, filterField?, filterValue? }`. `dataset` is a key of `reportDatasets` in `ehr/reports.js`, `groupBy` is `none`, `day`, `month`, `year` or a dataset field, and `measure` is `count` or `patients`. |
| ownerId, ownerName | string | Author. |
| createdAt | string | Creation time. |

### note_search

PostgreSQL maintains the GIN expression index `notes_full_text_v2` on `ehr_note_vector(data)`. The function normalizes accents and indexes stored titles and bodies. The application searches seeded notes separately.

| Column | Meaning |
|---|---|
| patient_id | `data.patientId` of the note (not indexed). |
| note_id | `notes.id` (not indexed). |
| title | `data.title`, searchable. |
| body | `data.body`, searchable. |

## Change log for sharing

Tables created in `server/ehr-sync.mjs`. They share records between hospitals: every change to a patient's clinical rows is logged, the log is hash-chained and signed, and a partner hospital that asked for a patient's records with a reason receives the rows and then the changes. No clinical row is sent to a hospital that did not ask, and received rows are kept apart from this hospital's own. Every partner does receive the locator entries: which patients this hospital holds, as tokens that only hospitals with the shared locator key can match to a personal code.

### sync_events

Key: `seq BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY`. Written by: triggers on the shared tables (see Indexes and triggers), in the same transaction as the change. The triggers are plain SQL, so a write from any connection is logged. Reset demo: empties. Restore: takes the backup's rows, like the records.

The shared tables are the `sharedTables` list in `ehr-sync.mjs`: the patient, visits, notes, diagnoses, orders, results, medicines, observations and procedures. A table that is not listed is never logged. Logs, sign-ins, tasks, messages, beds, scheduling, billing and configuration stay out, and so do `patient_merges` and `attachment_files`. A row is logged only when it belongs to a patient: `patients.id`, else the `patient_id` column, else `data.patientId`.

| Column | Meaning |
|---|---|
| seq | Order of the events. It keeps counting across epochs. |
| epoch | The value of `sync_state.epoch` when the event was written. |
| tbl | The table that changed, or `locator` for a locator entry (see `locator` below). |
| key | The row's primary key as a JSON array, for example `["NOTE-000001"]` or `["DEMO-2048","allergies"]`. |
| patient_id | The patient the row belongs to. Empty for a locator entry. |
| data | The row's `data` after the change, or `NULL` when the row was deleted. A row that moves to another patient is logged as deleted for the first patient and saved for the second. |
| at | Real time of the event in UTC, used to calculate payload expiry. |
| retirement_sig | Ed25519 signature over a retirement marker, predecessor digest, sequence, epoch, event time and original hash. Present only for retired rows. |
| hash | SHA-256 over the previous entry's `hash` (`null` for the first) and this entry's other columns above, as `chainHash` in `ehr-sync.mjs` computes it. `NULL` until the entry is sealed. |
| sig | Ed25519 signature of `hash` (base64), on the entry that was the latest when it was sealed. `unverified` marks an entry the chain went on from although it did not carry this hospital's signature. Otherwise `NULL`. |

**Sealing.** The triggers cannot hash, so entries are sealed by the server: at start and after every request, the unsealed entries get their hashes in order and the last one is signed. At most 500 entries are sealed at a time; a backlog (a bulk import, or a first start on existing data) is sealed in such batches between requests, each signed, so no request waits for all of it. An event written by another connection is therefore sealed a little later. The signing key is `EHR_SYNC_KEY` or the file `<database>.sync-key`, never the database. The chain is a plain hash, unlike the keyed seal of the audit logs, because other hospitals must be able to check it with the public key. **Check log integrity** (Administration > Audit log) also checks this log.

**Limits.** Someone who can read the key file can rewrite and re-sign the log, and removing the newest entries leaves a valid shorter chain. This hospital's own check does not notice either; its partners do (see Witnesses).

Saving a row with unchanged content logs nothing. Daily maintenance verifies the chain before removing clinical payloads older than the subscription period. Active followers keep the events needed since their snapshot. Held patients are excluded. Retired entries use `tbl='retired'`, an empty key array and patient identifier, and `NULL` data. They keep the original digest and any original head signature. Locator entries continue to support partner discovery. The indexes that keep answers to other hospitals fast (see Sharing does not delay local work) add about 0.04 ms to each saved row, which doubled the time of a bulk import of 20,000 notes (0.7 s to 1.4 s).

### sync_state

One row (`id = 1`). Reset demo: keeps. Restore: keeps.

| Column | Meaning |
|---|---|
| epoch | Starts at 1 and rises by one after each restore, demo reset or network locator key change. |
| locator_key_id | Fingerprint of the last installed network locator key. The secret stays encrypted in the membership chain. |
| paused | `1` while a restore or Reset demo replaces the rows inside its transaction, so the rewrite itself is not logged. Otherwise `0`. |

### sync_membership and sync_votes

The [membership and joining guide](hospital-membership.md) describes the API, admission procedure and limits. `server/ehr-membership.mjs` verifies the chain at each height, and that the preceding roster decided the change. An admission needs more than half of its core hospitals (regional and central; all members when it has fewer than three). A removal or replacement needs that and more than half of all members, or the signature of the hospital that leaves and of one other member. `sync_membership(height, hash, entry)` stores each committed change and its signatures. `sync_votes(signer, hash, entry)` holds votes for the current round, with one row per signer. Advancing the head installs the new peer list and clears the votes in one transaction. Both tables survive restore and reset and are excluded from test copies and workspace invalidation.

### sync_peers

Key: `id TEXT PRIMARY KEY`, the partner hospital's id. Enrolled sites derive the peer list from committed membership entries. Manual changes are disabled on these sites. Reset and restore keep the current peers.

A hospital's id is the first 16 hexadecimal characters of the SHA-256 of its public signing key, so it cannot be claimed without the key. Outside a network, an administrator adds a partner by address and id; the id is told through another channel (phone, contract), and the partner is saved only when the key served at the address has that id. Each hospital adds the other.

| Field | Type | Meaning |
|---|---|---|
| id | string | The partner's id. |
| name | string | The name this hospital's administrator gave it. It appears in the access log and on received rows. |
| url | string | `http(s)://host[:port]` of the partner's EHIS. |
| publicKey | string | The partner's Ed25519 public key (PEM). Requests from it and answers by it are checked against this key. |
| addedBy, addedAt | string, integer | The administrator and the real time (Unix milliseconds). |
| epoch, seq | integer | How far this hospital has read the partner's change log. Absent until the first request. |
| head, headAt | object, integer | `{ seq, hash, sig }` of the partner's latest sealed entry as last received, with its signature checked, and the real time it was received. |
| earlier | array | The last head seen in each epoch of the partner that has ended: `{ epoch, seq, hash, sig, at }`, the newest ten. |
| witness | array | What the partner says it saw of this hospital's log: `{ epoch, seq, hash, at, countersig, held }`. `held` is false when the entry is not in the log here. |
| backup | object | The last backup copy sent to the partner: `{ name, at, error, errorAt }`. |
| held | array | The backup copies kept here for the partner: `{ name, size, sha256, at, manifest }`, where `manifest` is sealed with the partner's key. The files are in `<backups>/partners/<partner id>/`. |
| lastPullAt | integer | Real time of the last successful pull. |
| lastError, lastErrorAt | string, integer | The last failed pull; `lastError` is `null` after a successful one. |

### sync_quarantine and sync_incidents

These are local administrative records. Recovery through the application's clinical restore keeps the current restrictions and incident register. A separate offline snapshot contains only the decisions saved when it was taken.

- `sync_quarantine` records a locally isolated installation by peer ID, URL and, for enrolled hospitals, registry code. A recorded false alarm and clearance release the original identity. A confirmed compromise keeps that identity excluded.
- `sync_incidents` records the affected peer, a snapshot of contacts and aggregate counts, decisions, references, operator IDs and timestamps. Its numeric ID distinguishes successive incidents. Approval of a replacement names the reviewed new installation. Partner notices are delivered separately. Keep clinical details and correspondence outside the register.

See the [incident procedure](hospital-incident-response.md) for recording, monitoring and reviewing decisions.

### sync_subscriptions

Key: `(peer, direction, patient_id)`. Written by: `server/ehr-sync.mjs`. Reset demo: empties. Restore keeps the current subscriptions. A subscription lasts 30 days from the request; it is not renewed by reading.

`direction` is `in` at the hospital that holds the records (a partner follows this patient here) and `out` at the hospital that asked (this hospital follows the patient there). `patient_id` is always this hospital's own id for the patient; the two hospitals match the patient by personal code.

| Field | Direction | Meaning |
|---|---|---|
| reason | both | The reason for access the clinician chose, as in `chart_access`. |
| user | both | `{ id, name, role }` of the clinician who asked. |
| until | both | Real time (Unix milliseconds) when the subscription ends. |
| at | both | Real time of the request. |
| fromSeq | in | The end of `sync_events` when the rows were sent. Later events of the patient are served to the partner. |
| personalCode | out | The code the patient was asked by, used to ask again after the partner's epoch changes. |
| remotePatientId | out | The partner's id for the patient, as its events name it. |

### remote_rows

Key: `(origin, tbl, key)`: the partner's id, and the table and key of the row there. Other columns: `patient_id` (this hospital's id for the patient), `data` (the row as the partner holds it), `seq` (the partner's log position it was received at). Index `remote_rows_patient`. Written by: `server/ehr-sync.mjs`. Reset demo: empties. Restore keeps the current cache together with its peer cursors.

Rows received from partner hospitals. They are not merged into the clinical tables, are not logged in `sync_events`, and are never passed on to a third hospital: every hospital shares only what it wrote. A patient's rows from a partner are deleted when the subscription ends, when the partner no longer has a running subscription for this hospital (for example after its Reset demo), and when the partner is removed.

### locator

Key: `(token, hospital)`. Written by: `server/ehr-sync.mjs`. Reset demo: deletes this hospital's own rows, which are published again in the new epoch; keeps the partners' rows. Restore keeps the network index and reconciles this installation's entries with its restored patients.

Which hospital holds which patient. The table holds pointers only, no clinical data and no personal code.

| Column | Meaning |
|---|---|
| token | HMAC-SHA256 of the patient's personal code under the locator key (from the membership chain, or `EHR_LOCATOR_KEY` or `<database>.locator-key` for manual pairs), 64 hexadecimal characters. The same patient gives the same token at every hospital with the same key. |
| hospital | Empty for this hospital's own patients. Otherwise the id of the hospital that published the entry. |
| epoch, seq | For another hospital's entry: the position in that hospital's own log where it published the entry (for a copied snapshot, the head of its log at the copy). 0 for own entries. |

**Own entries.** This hospital has one entry for every patient with a valid Estonian personal code. The development, demo and test environments also accept the fictional ID ranges reserved for demo patients. The triggers cannot compute a token, so the server brings the entries in line before each sealing: at start, in a new epoch, and when a row of `patients` was sealed. It reads only the personal codes, not the charts; if that fails, the log is still sealed and the entries are brought in line at the next sealing. Each new or withdrawn entry is also an event in `sync_events`: `tbl` is `locator`, `key` is `["<token>"]`, `patient_id` is empty, and `data` is `{}` while the hospital holds the patient and `NULL` once it no longer does. The entries are therefore hash-chained and signed with the rest of the log.

**Partners' entries.** On the first pull or an epoch change, enrolled sites fetch a signed snapshot directly from each origin in pages of 500, using the `locator_hospital(hospital, token)` index. Manual pairs replay the log. Subsequent pulls copy every new locator event, whether or not a patient is followed there. Removing a peer deletes its entries.

**Core routing.** A hospital whose level in the signed member list is `Regional hospital` or `Central hospital` is a core hospital. A core hospital pulls from every member, as every hospital did before, and passes on what it learns: each change to another hospital's entry becomes an event in its own signed log, with `key` `["<token>","<hospital>",<epoch>,<seq>]` and `data` `{}` or `NULL`, and `["<hospital>",<epoch>,<seq>]` with `NULL` when everything that hospital published before the position is gone (after a fresh snapshot of it). `GET /api/ehr/sync/locator?passedOn=1&hospital=<id>&after=<token>` pages through the entries it holds of other hospitals, for a first copy. Every other hospital pulls the member list and the locator from the core hospitals only, and patient records and their changes from the hospital that holds them. Without a core hospital in the member list, and between manually paired hospitals, every hospital pulls from every other one. Each backup copy goes to core hospitals first.

**Fallback.** The core hospitals are asked for the member list at the same time. When none of them answers, the hospital pulls from every member in that run, as before core routing, and tries the core hospitals again at the next run. `GET /api/ehr/admin/sync` shows `routing.mode`: `core`, `fallback`, or `everyone` (a core hospital, or a network without one). The first fallback copies each hospital's snapshot once; later ones continue from where the last one stopped.

**Order.** The same entry can arrive from the hospital that published it and from every core hospital, in any order. An entry is added or replaced only by a newer position (`epoch`, then `seq`), and withdrawn only by a position at or after the one stored, so an old message that arrives late changes nothing.

**Limits.** Between manually paired hospitals nothing is passed on for a third hospital. In a network, a core hospital is trusted to pass entries on unchanged: what it passes on is in its signed log, but nothing compares the core hospitals' logs with each other yet. The copy is as old as the last pull (two pulls when it comes through a core hospital), so a patient registered elsewhere a moment ago is not found yet. A patient without a valid personal code is not in the locator. Whoever holds the locator key can test a personal code against the table.

### Staff settings

A person who works at several hospitals keeps one set of personal settings. Nothing new is stored in tables: the link is `personalCode` in `staff_access`, and the times are `sharedAt` in `profiles`.

**Link.** An administrator at each hospital enters the person's personal code on the account, in Administration → Staff under Account (`PUT /api/ehr/admin/users/:id` with `personalCode`, or `null` to remove it). The person cannot set it, or anyone could claim a colleague's settings. Each linked, active account is published in the locator as a token, an HMAC of the personal code under the locator key, made from other text than a patient's token so the two cannot be matched. Removing the link or disabling the account withdraws the entry.

**Exchange.** At each pull a hospital looks up, in its own copy of the locator, which hospitals published one of its linked accounts. It sends each of them one signed request, `POST /api/ehr/sync/staff-settings`, with `staff`: a list of `[token, { section: time }]`. The answer holds only the sections that changed later there, as `{ at, value }`. The newest change wins, section by section. Each value is checked like the person's own save before it is kept, and a time more than five minutes ahead is ignored. The holder writes a `sync.settingsSent` security event naming the hospital and the accounts.

| Section | Where in the profile | Shared |
|---|---|---|
| patientColumns, showHolidays | `preferences` | Yes |
| views | `preferences.favourites` of kind `view` | Yes |
| phrases, labFavorites, avatar | the fields of the same name | Yes |
| Favourite patients | `preferences.favourites` of kind `patient` | No: patient ids are local to a hospital |
| hospitalId, wardId, workingRole, caseNotifications | | No: they describe the work at one hospital |
| Roles, rights, password, authenticator secret, sessions | | Never |

**Limits.** Any hospital of the network that knows a person's personal code can ask for their settings; nothing proves the person has an account there. A lab favourite with a test the receiving hospital's catalogue lacks is refused whole there and offered again at every pull. At the receiving hospital the favourite views come before the favourite patients. Settings saved before the times were kept travel, but any later change elsewhere replaces them. `GET /api/ehr/admin/sync` shows `staffSettingsError` per hospital when the exchange failed.

### Witnesses

Each hospital is a witness of its partners' change logs. Nothing new is stored in tables; the fields are in `sync_peers`.

- **Keeping.** At every pull the hospital keeps the partner's signed head. When the partner's epoch changes, the last head of the epoch that ended is kept as well.
- **Countersigning.** In every answer to a poll, the hospital returns the heads it keeps of the caller's log, each with its own signature over the caller's id, the epoch, the entry number, the hash and the time. The caller keeps them in `witness`: proof, signed by another hospital, that the entry existed at that time.
- **A partner's log must only grow.** With each poll the hospital names the entry it last saw as the head, and the partner answers with its hash at that entry. If the hash differs or the entry is gone, without a new epoch, the pull stops with an error and the security log gets `sync.rewritten`. This is where a log rewritten by someone with the key file, or cut short, is noticed. The pull from that partner stays stopped until an administrator removes the partner and adds it again.
- **A hospital's own log against its witnesses.** A head a partner saw that is not in the log here is marked `held: false`, and the security log gets `sync.missing` once. After a restore this shows where the backup ends: the partner saw entries up to that number, and the restored log does not have them.

**Limits.** A partner answers for its own log, so a hospital whose software is changed to answer with remembered hashes is not caught; the witnesses catch changes to the database. The witnesses' heads are not compared with each other, so a hospital that shows different logs to different partners is not noticed yet.

### Backups kept by partner hospitals

After every backup (`server/ehr-ops.mjs`), the hospital encrypts the backup file and sends it to its first partners (`EHR_BACKUP_COPIES`, default 2; `0` turns it off). The backup itself does not wait for the partners.

- **Sealing.** AES-256-GCM with the backup key (`EHR_BACKUP_KEY` or `<database>.backup-key`), which no partner has. The file is the text `EHISBK1`, a 12-byte IV, the ciphertext and a 16-byte tag. The backup's manifest travels sealed the same way.
- **Keeping.** The partner stores the file as `<backups>/partners/<sender id>/<backup name>` and keeps the two newest copies of each partner, each up to `EHR_PARTNER_BACKUP_MAX_MB` (default 2048). It accepts a copy only from a paired partner, signed, and whole (SHA-256 checked on arrival).
- **Bringing one back.** `GET /api/ehr/admin/sync/backups` lists the copies at each partner. `POST /api/ehr/admin/sync/backups { peer, name }` fetches one, opens it and puts it with its manifest among this hospital's backups, where the usual restore takes it. A copy that was changed, or sealed with another key, does not open and nothing of it is kept.

**After losing the whole site.** A new installation needs three things kept outside the hospital: the backup key (to open the copy), the change log signing key (to be recognised by the partners) and the locator key. With them: start with those keys, add the partner by address and id, fetch the copy, restore.

**Limits.** One request carries a whole copy, so the receiving web server's request timeout (5 minutes by default in Node.js) bounds its size on a slow link. The key files are not part of the copy. After a restore at the keeping hospital, `held` may name files that are gone; such entries are not listed. Events written after the last backup are not collected back from partners that received them.

### What is exchanged

| Request | Does |
|---|---|
| `GET /api/ehr/sync/identity` | Returns this hospital's id, its public key and a fingerprint of its locator key. Open to anyone. |
| `POST /api/ehr/sync/subscriptions` | A partner asks for a patient by personal code, with the reason and the clinician. The holder writes `record.shared` to the patient's access log, starts or renews the subscription and returns the patient's rows in the shared tables. 404 when it has no such patient. |
| `GET`, `PUT /api/ehr/sync/backups`, `/api/ehr/sync/backups/:name` | A partner lists, stores and fetches its own sealed backup copies. See Backups kept by partner hospitals. |
| `GET /api/ehr/sync/events?after=&epoch=&seen=` | Returns the sealed events after a position, at most 500 a call, with the signed head: every locator entry, and the events of the patients the partner follows. Also returns this hospital's hash at entry `seen`, and the countersigned heads it keeps of the caller's log (see Witnesses). An epoch other than the caller's returns no events, and the caller asks for each patient's rows again. |
| `GET`, `POST /api/ehr/patients/:id/outside-records` | For this hospital's clinicians, with the chart open: `POST { reason }` asks the partners the locator names for the patient and returns what each answered; `GET` returns those partners (`holders`) and the rows kept, each with its origin. |
| `GET /api/ehr/admin/sync`, `POST /api/ehr/admin/sync/peers`, `POST /api/ehr/admin/sync/peers/:id/remove` | For administrators: this hospital's id, and the partners, each with what it saw of this hospital's log (`witness`), the last backup copy sent to it (`backup`) and the number of copies kept for it (`holding`). Removing a partner deletes everything kept from it, its backup copies too. |
| `GET`, `POST /api/ehr/admin/sync/backups` | For administrators: the backup copies at the partners, and fetching one back. |

The scheduled job **Pull from other hospitals** asks every partner for new events every `EHR_SYNC_INTERVAL` seconds (default 60, `0` turns it off). Each event is checked against its hash and the head against the partner's signature before anything is saved.

**Sharing does not delay local work.** Opening a chart never waits for another hospital: it reads this hospital's own tables, and the rows and locator entries already copied here. The server answers one request at a time, so everything done for another hospital is kept short. Measured with 10,000 patients and 200,000 notes:

| Work | What bounds it | Time |
|---|---|---|
| Answering a partner's poll (`/sync/events`) | Read by the indexes `sync_events_locator` and `sync_events_patient`, at most 500 events | 2–5 ms |
| Sending a patient's rows (`/sync/subscriptions`) | Each shared table is read by its patient index | 1–3 ms |
| Sealing after a request | At most 500 entries at a time | about 10 ms a batch |
| Publishing locator entries after a patient row is saved | Tokens are kept in memory, so only a new personal code is hashed | 2–3 ms; about 1 s once after 10,000 new patients (a bulk import or a first start) |
| The pull, and asking other hospitals for records | The network wait does not hold up other requests; the holders are asked at the same time, 15 seconds at most | — |

Writes to the tables of this section do not make the server rebuild its in-memory copy of the patients (the workspace); the pull writes to them every minute. Only the clinician who asks other hospitals for records waits for their answers.

**Not shared.** A note for its author and named people only (`audience: author-and-named`) never enters the change log. Rows of tables outside `sharedTables` are never sent. Rights by role and by document kind are not applied to what a partner receives; that is decided by the receiving hospital's screens, which do not exist yet.

**Limits.** Seeded charts live in code, so a partner receives only what was saved for them. Sharing is API-only and matches patients by personal code. Only manually paired hospitals need to copy the locator key by hand.

## Relationships

Database foreign keys are not declared. All links are by id values, mostly inside the JSON.

- **Patients.** Almost every object has `patientId`. Seeded patients have ids `DEMO-2048`, `DEMO-2051` and `DEMO-2062` in code, and registered patients have ids `REG-...` in `patients`. Key columns `patient_id` in `encounters`, `ed_visits`, `patient_details`, `care_assignments`, `archived_encounters`, `audit` and `chart_access` hold the same value. A merge (`patient_merges`) rewrites both the column and `data.patientId`.
- **Encounters by (patientId, encounterId).** Encounter ids are only unique per patient (every seeded patient has a `current` encounter), so an encounter is always identified by the pair. It is the primary key of `encounters`, `ed_visits` and `archived_encounters`, it forms the id of `case_closures` (`<patientId>|<encounterId>`), and it is the `(patientId, encounterId)` field pair in notes, orders, medications, diagnoses, referrals, discharge documents, certificates, transports, appointments, imaging orders and reports, lab results and operations.
- **Lab orders and the laboratory workflow.** An order `ORD-n` of patient `P` becomes work item `order:P:ORD-n`. Its status is in `staff_updates` with that id, and its result in `lab_results` with the same id (`lab_results.orderId` points back to the order). Editing, cancelling or reverting an order deletes its `staff_updates` row, so the workflow starts again at `Awaiting collection`. Cancelling the work item also sets the order's status to `cancelled`. Seeded lab events use `event:P:<eventId>`.
- **Imaging.** An imaging order `IMG-n` becomes chart event `imaging-IMG-n` and radiology work item `event:P:imaging-IMG-n`. Its status is in `staff_updates`, and its report in `imaging_reports` with the work item id (`imagingOrderId` points back to the order).
- **Acknowledgements.** `result_acknowledgements.sourceId` is a `lab_results.id` (`sourceType: lab`) or an `imaging_reports.id` (`imaging`), and `sourceVersion` is that row's `version`.
- **Referrals.** `referrals.noteId` points to the answering consultation note in `notes`. `referrals.appointmentId` and `appointments.referralId` link a booking both ways.
- **Appointments.** `templateId` points to a template in `calendar_entries` or the seeds. `encounterId` points to the encounter opened on arrival, and that encounter has `appointmentId`.
- **Medicines.** `medications.replaces` and `replacedBy` link a changed prescription to its successor. `doses.medicationId` and `infusion_events.medicationId` point to a prescription (stored or seeded).
- **Emergency.** `ed_visits.triage.vitalsId` points to the `vitals` row saved at triage. A ward admission from the emergency department creates a second encounter.
- **Discharge.** Submissions carry `documentId` (a `discharge_documents.id`). `work_certificates.diagnosisCode` is one of the encounter's ICD-10 codes.
- **Operating rooms.** `operations.theatreId`, `serviceId`, `equipmentIds`, checklist ids, form ids and material `itemId` refer to items in `or_config` (or `seedConfig`).
- **Staff.** `userId`, `authorId`, `requesterId`, `surgeonId` and similar fields, and the key columns of `profiles`, `staff_access` and `sessions`, refer to the staff directory in `ehr/care-teams.js`. `teams.memberIds`, `care_assignments.teamIds` and `care_assignments.staffIds` link patients to staff.
- **Beds.** `bed_statuses.bed_id` is `<wardId>-<bed>`. Bed occupancy comes from the `location` rows in `patient_details`.
- **Audit.** `entityType` and `entityId` name the changed row, and `before` and `after` hold full copies of it. Reverting revision `REV-n` writes a new entry with `reverts: 'REV-n'`. Transfers on the chart are read back from `location` audit entries.

## Indexes and triggers

Besides the automatic indexes of the primary keys:

| Name | Definition | Purpose |
|---|---|---|
| audit_patient | `CREATE INDEX audit_patient ON audit(patient_id, id)` | Revision history of a patient, newest first. |
| chart_access_patient | `CREATE INDEX chart_access_patient ON chart_access(patient_id, id)` | A patient's access log, and the latest entry of a user for the 15-minute window. |
| notes_full_text_v2 | `GIN (ehr_note_vector(data))` | Full-text search across titles and bodies. |
| sync_events_unsealed | `CREATE INDEX sync_events_unsealed ON sync_events(seq) WHERE hash IS NULL` | Finds the entries still to seal without scanning the log. |
| sync_events_patient | `CREATE INDEX sync_events_patient ON sync_events(patient_id, seq)` | The events of the patients a partner follows, without reading the whole log. |
| sync_events_locator | `CREATE INDEX sync_events_locator ON sync_events(seq) WHERE tbl = 'locator'` | The locator entries for a partner's poll, without reading the clinical events between them. |
| *table*_patient | `CREATE INDEX "<table>_patient" ON "<table>"(ehr_text(data,'$.patientId'))` on each shared table whose patient is in the JSON (all but `patients`, `patient_details`, `encounters`, `ed_visits` and `event_updates`, which have it in the key) | One patient's rows for a partner hospital, without reading the whole table. |
| sync_row | `AFTER INSERT`, `AFTER UPDATE` and `AFTER DELETE` on each shared table: append a row to `sync_events` unless `sync_state.paused` is 1 | The change log for sharing. Dropped and created again at every start from the `sharedTables` list. |

Filters on JSON fields (for example the admin audit page by `userId` or `entityType`, transfers by `entityType = 'location'`, reports by dataset fields) use `ehr_text` without an index and scan the table. The code marks this as a known shortcut for large data sets.
