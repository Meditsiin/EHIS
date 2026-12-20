import { medicationFrequency } from '../ehr/medication-frequency.js';
import { profileRequest, profile, measure } from './ehr-profile.mjs';
import { projectCharts, sections, summaryNotes, summaryImaging, summaryLabs, summaryVisits } from './ehr-chart-sections.mjs';
import { createDirectoryFilters, createPatientPages } from './ehr-patient-pages.mjs';
import { searchCatalogues, linkedCatalogues, labOverview } from './ehr-catalogue-search.mjs';
import { addressDetails, searchAddresses } from './ehr-addresses.mjs';
import { reusedOrderSource } from '../ehr/order-context.js';
import { createCareTransitions } from './ehr-care-transitions.mjs';
import { caseItems, draftSections, dischargeStopReason } from '../ehr/discharge.js';
import { noteReadable, consultationServices, withConsultationPolicy, noteServices, isPsychiatryNarrative, checkNoteAudience, deniedNotes, scopeNoteValues, scopeNotes } from '../ehr/note-access.js';
import { hasRestrictedDataAccess } from '../ehr/data-access.js';
import { setTimeout as delay } from 'node:timers/promises';
import { PostgresDatabase, identifier, defaultLocation as defaultDatabase } from './ehr-postgres.mjs';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { tests as labTests, patientRecords, kinRelations, bloodTypes, emptyListText, getDemoNow, tallinnDate, tallinnTimeToISO, workTasks, draftOrder, confirmOrder, draftOrderSeries, confirmOrderSeries, splitOrderCommand, isGasOrder, addOnTests, updateCareEvent, draftPrescription, isCurrentMedication, updateDose, pauseMedication, draftVitals, latestMeasuredWeight, vitalSummary, warningText, updateInfusion, plannedDoses, infusionState, singleBagDone, onceStatus, importCandidates, activeObservationPlan, homeDetails, homeSequential } from '../ehr/model.js';
import { createDemoClock } from './ehr-clock.mjs';
import { getStaffItems, staffStatuses, withWorkflowHistory, partnerLab, partnerLabs } from '../ehr/staff.js';
import { actualTime, criticalImagingRecipients } from '../ehr/lab-results.js';
import { staff as demoUsers, staffRoles, seedWardAssignments, isAdmin, canManageBeds, canFinishCleaning,mergeTeams, mergeAssignments, careTeamFor, defaultNurse, canManageCare, canPrescribe, canRecordHomeMedication, canAdminister } from '../ehr/care-teams.js';
import { agentLabel, alertOrganismTasks, exposedContactTasks, isolatesFrom, canManageLabCatalogues, canReviewRoomHistory, worksheetAnalytics } from '../ehr/infection-oncology.js';
import { roomAssignmentReview } from './ehr-room-assignments.mjs';
import { departments, bedDepartments, visitDepartment, hospitals, clinics, getWardBeds, bedChoices, findBed, settableBedStatuses, useWardLayouts, useWardStructure, wardStructure, wardLayout, wardRooms, roomKinds, validBedName, canCoverWard, canReadWard, canReadWardPatient, medicalAccount, wardIdOf } from '../ehr/wards.js';
import { bedLabel, cohortAgent } from '../ehr/beds.js';
import { documentationTypes, documentationType, authoredDocumentKinds, referralAnswerKinds, historySettingFor, historyVisitKey, historyForVisit, historyTitle } from '../ehr/documents.js';
import { legacyHistory } from '../ehr/history-sections.js';
import { canUseWorkspace, signInAreas, workingRoleFor, workingRolesFor } from '../ehr/navigation.js';
import { checkViewDefaults } from '../ehr/profile-settings.js';
import { defaultSettings, settingDefinitions, settingError, demoSignInEnvironments, localAiEnvironments } from '../ehr/settings.js';
import { activeEncounter, encounterObservationRecord, parsePersonalCode, dischargeClosesTask } from '../ehr/adt.js';
import { news2Alert } from '../ehr/deterioration.js';
import { createAdt } from './ehr-adt.mjs';
import { chartRecord, createAccessLog } from './ehr-access-log.mjs';
import { chartReader } from './ehr-chart-read.mjs';
import { createDiagnoses } from './ehr-diagnoses.mjs';
import { createReferrals } from './ehr-referrals.mjs';
import { createDischarge } from './ehr-discharge.mjs';
import { referralEvents } from '../ehr/referrals.js';
import { createLabResults } from './ehr-lab-results.mjs';
import { createOutpatient } from './ehr-outpatient.mjs';
import { createRadiology } from './ehr-radiology.mjs';
import { createEmergency } from './ehr-emergency.mjs';
import { emergencyVisit } from '../ehr/emergency.js';
import { seedEmergencyDemo } from './ehr-demo-emergency.mjs';
import { createOrIcu } from './ehr-or-icu.mjs';
import { createNursing } from './ehr-nursing.mjs';
import { observationTargetsValue } from '../ehr/nursing.js';
import { escalationFor } from './ehr-escalation.mjs';
import { createTeamwork } from './ehr-teamwork.mjs';
import { createPatientCase } from './ehr-patient-case.mjs';
import { patientMatches, searchTerms, legacyCases, caseDetailTypes, caseDetailValue, decidesLimits, careProfiles, allergyEntries, allergySummary, taskNeedsOutcome } from '../ehr/patient-case.js';
import { canDocumentTheatre, openProcedureCases } from '../ehr/or-icu.js';
import { kinds as specialtyKinds, observerOrderForTask, isPsychiatrist, study as clinicalStudy, refusedContact } from '../ehr/specialties.js';
import { createSpecialties } from './ehr-specialties.mjs';
import { createAdmin } from './ehr-admin.mjs';
import { createBilling } from './ehr-billing.mjs';
import { createInterop } from './ehr-interop.mjs';
import { createOrders } from './ehr-orders.mjs';
import { createCapacity } from './ehr-capacity.mjs';
import { capacityCensus } from '../ehr/bed-capacity.js';
import { createBeds } from './ehr-beds.mjs';
import { createInfectionOncology } from './ehr-infection-oncology.mjs';
import { createMedication } from './ehr-medication.mjs';
import { canSwitch, switchTime, draftOtherHomeMedicine, drugInfo, requiresWarningOverride, doseWristband, roundTimes } from '../ehr/medication-chart.js';
import { createSecurity, openSecurity, demoPassword, hashPassword, passwordMatches, needsRehash, newTotpSecret, totp, totpStep, ocspCheck, securityHeaders, toCsv } from './ehr-security.mjs';
import { needsAccessReason, stayIdOf, releaseBases } from '../ehr/access-log.js';
import { effectiveHead, isAllocator, isSupervisor, openConsultation } from '../ehr/consultation-coverage.js';
import { isReferralRecipient } from '../ehr/referrals.js';
import { unitOfRecord } from '../ehr/teamwork.js';
import { allows, supportRoles, permissionDefinitions, fieldAccessLevel, documentAccessLevel, isCareAssistant, isRadiographer } from '../ehr/permissions.js';
import { supportWorkspace, supportAccess, supportRoute, supportOwner, directoryAccess, careAssistantRoute } from './ehr-support.mjs';
import { createOps } from './ehr-ops.mjs';
import { createSync, pauseSync, resumeSyncInNewEpoch, syncTables } from './ehr-sync.mjs';
import { createHospitalIncidents } from './ehr-hospital-incidents.mjs';
import { createAi } from './ehr-ai.mjs';

const maximumBody = 64 * 1024;
// Nurses may order tests by protocol; a doctor's order is cancelled by a prescriber, a nurse cancels only their own.
const mayCancelOrder = (user, order) => allows(user, 'prescribe') || order.requesterId === user.id;
const roles = ['clinician', 'laboratory', 'radiology'];
const medicationFields = ['patientId', 'encounterId', 'drugId', 'dose', 'dosePerKg', 'route', 'frequency', 'times', 'timesFromStart', 'repeat', 'infusion', 'indication', 'startAt', 'endAt', 'ownSupply', 'allergyOverride', 'minimumIntervalHours', 'maximumDailyMg', 'maximumDoses', 'infuseOverMinutes', 'diluent', 'diluentMl', 'doseCount', 'supportOverride', 'approvalReason', 'nonFormulary', 'name', 'dosingIntent', 'weekdays', 'firstDoseNow', 'firstDose', 'nursingInstructions', 'startCondition', 'holdParameter', 'correctionScale', 'spo2Target'];
const homeMedicationFields = ['minimumIntervalHours', 'maximumDailyMg', 'maximumDoses', 'changeReason', 'patientId', 'drugId', 'dose', 'route', 'frequency', 'indication', 'source', 'allergyOverride', 'timing', 'from', 'fromTime', 'until', 'givenElsewhere', 'lastTaken'];
const encounterFor = record => activeEncounter(record)?.id ?? record.encounters[0]?.id ?? null;
const sessionHash = token => createHash('sha256').update(token).digest('hex');
const sessionToken = req => (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('ehr_session='))?.slice('ehr_session='.length);
const ownsNote = (note, user) => Boolean(user && note.authorId === user.id);
// Editable patient details; identity (name, personal code, birth date, sex) is not among them.
const patientDetailTypes = ['contact', 'allergies', 'conditions', 'bloodType', 'weightKg', 'location', 'careProfile', 'observationTargets', ...caseDetailTypes];
const allergyFields = ['allergies', 'allergyDetails'];
const allergyState = patient => ({ allergies: patient.allergies ?? null, allergyDetails: patient.allergyDetails ?? null });
const combinedAllergyRevision = entry => entry.entityType === 'allergies' && !Array.isArray(entry.after) && Array.isArray(entry.after?.allergies);
const allergyKey = value => String(value).normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
const rawAllergyKey = value => allergyKey(value.split('·')[0]);
const listMessages = {
  allergies: { label: 'Allergy', many: 'Record up to 30 allergies.', duplicate: 'Each allergy can be listed once.', empty: 'Leave the allergy list empty to record no known drug allergies.' },
  conditions: { label: 'Condition', many: 'Record up to 30 conditions.', duplicate: 'Each condition can be listed once.', empty: 'Leave the condition list empty to record no active conditions.' },
};
function optionalText(value, label, maximum, pattern, message) {
  if (value === null || value === '') return null;
  const result = text(value, label, maximum);
  if (pattern && !pattern.test(result)) fail(400, message);
  return result;
}
const phoneValue = value => optionalText(value, 'Phone', 24, /^\+?[0-9][0-9 ()-]{4,22}$/, 'Enter a valid phone number.');
// A location change moves the patient within the current setting: another ward bed, or another consultation room.
// Admission and discharge change the setting and are separate workflows.
function locationValue(value, record, { records, bedStatuses }) {
  const current = record.patient.location;
  if (!value || typeof value !== 'object' || value.setting !== current.setting) fail(400, 'Admission and discharge are not changed here.');
  if (current.setting === 'Inpatient') {
    fields(value, ['setting', 'ward', 'bed', 'away']);
    // A temporary stay elsewhere (examination or procedure room) keeps the ward bed; the PUT route adds who and when.
    if (value.away !== undefined && value.away !== null) {
      if (value.ward !== current.ward || (value.bed ?? null) !== (current.bed ?? null) || !current.bed) fail(400, 'A temporary location keeps the patient’s current ward bed.');
      if (typeof value.away !== 'string' || !value.away.trim() || value.away.trim().length > 80 || /[\u0000-\u001f\u007f]/.test(value.away)) fail(400, 'Temporary location must contain 1 to 80 valid characters.');
      return { setting: current.setting, ward: current.ward, bed: current.bed, away: { place: value.away.trim() } };
    }
    // A unit without beds (Radiology) takes no patients.
    const ward = bedDepartments().flatMap(department => department.wards).find(item => item.label === value.ward);
    if (!ward) fail(400, 'Choose a known ward.');
    if (value.bed == null || value.bed === '') return { setting: current.setting, ward: ward.label, bed: null };
    const bed = getWardBeds(ward.id, records, bedStatuses).find(item => item.label === `Bed ${value.bed}`);
    if (!bed) fail(400, 'Choose a bed in this ward.');
    if (bed.patient && bed.patient.id !== record.patient.id) fail(409, 'This bed is occupied by another patient.');
    if (!bed.patient && bed.status !== 'Available') fail(409, 'This bed is not ready for a patient.');
    return { setting: current.setting, ward: ward.label, bed: value.bed };
  }
  fields(value, ['setting', 'clinic', 'room']);
  const clinic = clinics.find(item => item.label === value.clinic);
  if (!clinic || !clinic.rooms.includes(value.room)) fail(400, 'Choose a known consultation room.');
  return { setting: current.setting, clinic: clinic.label, room: value.room };
}
// Validates one editable patient detail and returns the value to store.
function patientDetailValue(field, value, record, snapshot) {
  if (field === 'location') return locationValue(value, record, snapshot);
  if (field === 'observationTargets') return observationTargetsValue(value);
  if (field === 'careProfile') {
    if (!careProfiles.includes(value)) fail(400, 'Choose a listed care profile.');
    return value;
  }
  if (caseDetailTypes.includes(field)) return caseDetailValue(field, value);
  if (field === 'contact') {
    fields(value, ['address', 'phone', 'email', 'nextOfKin']);
    let nextOfKin = null;
    if (value.nextOfKin !== null) {
      fields(value.nextOfKin, ['name', 'relation', 'phone', 'portalProxy', 'information']);
      if (!kinRelations.includes(value.nextOfKin.relation)) fail(400, 'Choose a known relationship.');
      if (![undefined, true, false].includes(value.nextOfKin.portalProxy)) fail(400, 'The request contains an unsupported field.');
      nextOfKin = { name: text(value.nextOfKin.name, 'Next of kin name', 80), relation: value.nextOfKin.relation, phone: phoneValue(value.nextOfKin.phone) };
      const information = value.nextOfKin.information;
      if (![undefined, null, 'Yes', 'No'].includes(information)) fail(400, 'Choose Yes or No for information permission.');
      if (information != null) nextOfKin.information = information;
      // SIM16: the patient's consent lets this next of kin read the chart in the patient portal (read-only, logged per view).
      if (value.nextOfKin.portalProxy === true) {
        if (!nextOfKin.phone) fail(400, 'Next of kin needs a phone number to be a portal proxy.');
        nextOfKin.portalProxy = true;
      }
    }
    const address = optionalText(value.address, 'Address', 160), details = addressDetails(address);
    return { address, ...(details && { addressDetails: details }), phone: phoneValue(value.phone), email: optionalText(value.email, 'Email', 120, /^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address.'), nextOfKin };
  }
  if (field === 'bloodType') {
    if (!bloodTypes.includes(value)) fail(400, 'Choose a known blood type.');
    return value;
  }
  if (field === 'weightKg') {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.5 || value > 400 || Math.abs(Math.round(value * 10) - value * 10) > 1e-6) fail(400, 'Enter a weight from 0.5 to 400 kg with at most one decimal.');
    return Math.round(value * 10) / 10;
  }
  const message = listMessages[field];
  if (!Array.isArray(value) || value.length > 30) fail(400, message.many);
  const entries = value.map(item => text(item, message.label, field === 'allergies' && record?.patient.allergies?.includes(item) ? Math.max(120, item.length) : 120));
  if (new Set(entries.map(item => item.toLowerCase())).size !== entries.length) fail(400, message.duplicate);
  if (entries.some(item => item.toLowerCase() === emptyListText[field].toLowerCase())) fail(400, message.empty);
  return entries.length ? entries : [emptyListText[field]];
}
// Small client-resized photos only; SVG is excluded because it can carry script.
const avatarPattern = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

class ApiError extends Error {
  constructor(status, message, details = {}) { super(message); this.status = status; this.details = details; }
}
const fail = (status, message, details) => { throw new ApiError(status, message, details); };
function checkFieldChange(user, field, before, after) {
  if (field === 'contact') {
    for (const key of ['address', 'phone', 'email', 'nextOfKin']) {
      if (Object.hasOwn(after || {}, key) && !isDeepStrictEqual(before?.[key], after[key]) && fieldAccessLevel(user, `contact.${key}`) !== 'write') fail(403, 'Your role cannot change this patient field.');
    }
  } else if (fieldAccessLevel(user, field === 'allergyDetails' ? 'allergies' : field) !== 'write') fail(403, 'Your role cannot change this patient field.');
}
const send = (res, status, value, type = 'application/json; charset=utf-8') => {
  if ((status < 400 || status === 409) && typeof value === 'object' && res.scopeClinicalValues) value = res.scopeClinicalValues(value);
  res.writeHead(status, { ...securityHeaders(), 'Content-Type': type, 'Cache-Control': 'no-store' });
  const output = measure('serializeMs', () => typeof value === 'string' ? value : JSON.stringify(value));
  if (profile()) profile().bytes += Buffer.byteLength(output || '');
  res.end(output);
};
// Messages shown to people: API errors and plain validation errors from the shared model code (no system error code).
// Anything else (PostgreSQL, programming or system errors) is internal: logged, and answered with a generic message.
const userFacing = error => Number.isInteger(error.status) || (error.constructor === Error && (error.code === undefined || /^[a-z_]+$/.test(error.code)));
// Hosts the API answers: loopback, plus any listed in EHR_ALLOWED_HOSTS (for example a reverse proxy or WAF in front).
const allowedHosts = (process.env.EHR_ALLOWED_HOSTS || '').split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
const hostAllowed = host => /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) || allowedHosts.includes(host.toLowerCase().replace(/:\d+$/, ''));
function fields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Send a JSON object.');
  if (Object.keys(value).some(key => !allowed.includes(key))) fail(400, 'The request contains an unsupported field.');
}
function text(value, label, maximum, multiline = false) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value) || (!multiline && /[\r\n\t]/.test(value))) fail(400, `${label} must contain 1 to ${maximum} valid characters.`);
  return value.trim();
}
function staffIds(value, label, known) {
  if (!Array.isArray(value) || value.length > 20 || value.some(id => typeof id !== 'string' || !known.includes(id)) || new Set(value).size !== value.length) fail(400, `Choose each ${label} once from the known list.`);
  return value;
}
function roleRequired(role, expected) {
  if (!roles.includes(role) || (expected && role !== expected)) fail(403, 'This demo role cannot perform that action.');
}
async function json(req, limit = maximumBody) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') fail(415, 'Use application/json for this request.');
  if (Number(req.headers['content-length']) > limit) { req.resume(); fail(413, 'The request is too large.'); }
  return new Promise((resolve, reject) => {
    let size = 0, finished = false;
    const chunks = [];
    req.on('data', chunk => {
      if (finished) return;
      size += chunk.length;
      if (size > limit) { finished = true; reject(new ApiError(413, 'The request is too large.')); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (finished) return;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new ApiError(400, 'The request does not contain valid JSON.')); }
    });
    req.on('error', () => reject(new ApiError(400, 'The request could not be read.')));
  });
}

export function createEhrApi({ deferStartup = false, background = true, postgres, databasePath = process.env.EHR_DB_PATH || defaultDatabase, syslog, simulation = process.env.EHR_SIMULATION === '1', clockMode = 'fixed' } = {}) {
  if (databasePath !== ':memory:') mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
  const db = new PostgresDatabase(databasePath, postgres);
  const normalizePath = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
  const privateFiles = databasePath === ':memory:' ? [] : ['', '.audit-key', '.backup-key', '.sync-key', '.locator-key', '.log-heads', '.log-heads.tmp'].map(suffix => normalizePath(databasePath + suffix));
  db.exec(`
    CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS event_updates (patient_id TEXT NOT NULL, event_id TEXT NOT NULL, data TEXT NOT NULL CHECK(data IS JSON), PRIMARY KEY(patient_id, event_id), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS staff_updates (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS task_updates (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS medications (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS doses (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS vitals (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS home_medications (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS infusion_events (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS audit (id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, patient_id TEXT NOT NULL, data TEXT NOT NULL CHECK(data IS JSON), hash TEXT NOT NULL, rowid BIGINT GENERATED BY DEFAULT AS IDENTITY);
    CREATE INDEX IF NOT EXISTS audit_patient ON audit(patient_id,id);
    CREATE INDEX IF NOT EXISTS audit_care_history ON audit(id) WHERE ehr_text(data,'$.entityType') IN ('assignment','team');
    CREATE INDEX IF NOT EXISTS audit_reset ON audit(id) WHERE ehr_text(data,'$.action')='workspace.reset';
    CREATE TABLE IF NOT EXISTS sequences (name TEXT PRIMARY KEY, value BIGINT NOT NULL, rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at BIGINT NOT NULL, last_seen BIGINT, data TEXT NOT NULL DEFAULT '{}', rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS teams (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS care_assignments (patient_id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS profiles (user_id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS staff_access (user_id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS app_settings (id BIGINT PRIMARY KEY CHECK(id = 1), data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS bed_statuses (bed_id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS ward_layouts (ward_id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS patient_details (patient_id TEXT NOT NULL, field TEXT NOT NULL, data TEXT NOT NULL CHECK(data IS JSON), PRIMARY KEY(patient_id, field), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS referrals (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
`);
  const sealing = openSecurity(db, databasePath);
  const clock = createDemoClock(db, { mode: clockMode, simulation });

  const readNotes = db.patientRows('notes');
  const readNote = db.prepare('SELECT data FROM notes WHERE id=?');
  const noteById = id => JSON.parse(readNote.get(id)?.data ?? 'null');
  db.exec("CREATE INDEX IF NOT EXISTS notes_addendum ON notes(ehr_text(data,'$.addendumTo')) WHERE ehr_text(data,'$.addendumTo') IS NOT NULL");
  const readAddenda = db.prepare("SELECT data FROM notes WHERE ehr_text(data,'$.addendumTo')=? ORDER BY rowid");
  const readOrders = db.patientRows('orders');
  const readEvents = db.patientRows('event_updates', { key: 'patient_id' });
  const readStaff = db.patientRows('staff_updates');
  const readTasks = db.patientRows('task_updates');
  const saveTask = db.prepare('INSERT INTO task_updates (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  const readMedications = db.patientRows('medications');
  const readTeams = db.input('teams', 'SELECT data FROM teams ORDER BY rowid');
  for (const table of db.tables().filter(name => ['patient_contacts','patient_lists'].includes(name))) {
    const field = table === 'patient_contacts' ? "'contact'" : 'field';
    db.exec(`INSERT INTO patient_details(patient_id,field,data)
      SELECT patient_id,${field},data FROM ${table} ON CONFLICT DO NOTHING;
      DROP TABLE ${table}`);
  }
  const readDetails = db.patientRows('patient_details', { key: 'patient_id', columns: ['patient_id', 'field', 'data'], ordered: false });
  const saveDetail = db.prepare('INSERT INTO patient_details (patient_id,field,data) VALUES (?,?,?) ON CONFLICT(patient_id,field) DO UPDATE SET data=excluded.data');
  const readAssignments = db.patientRows('care_assignments', { key: 'patient_id' });
  const saveTeam = db.prepare('INSERT INTO teams (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  const saveAssignment = db.prepare('INSERT INTO care_assignments (patient_id,data) VALUES (?,?) ON CONFLICT(patient_id) DO UPDATE SET data=excluded.data');
  // Rows are new prescriptions or overrides of source medications with the same id.
  const saveMedication = db.prepare('INSERT INTO medications (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  const readDoses = db.patientRows('doses');
  const saveDose = db.prepare('INSERT INTO doses (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  const deleteDose = db.prepare('DELETE FROM doses WHERE id=?');
  const readVitals = db.patientRows('vitals');
  const saveVitals = db.prepare('INSERT INTO vitals (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  // Rows are new home medications or overrides of source entries with the same id.
  const readHome = db.patientRows('home_medications');
  const saveHome = db.prepare('INSERT INTO home_medications (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  const readInfusions = db.patientRows('infusion_events');
  const saveInfusion = db.prepare('INSERT INTO infusion_events (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  const insertNote = db.prepare('INSERT INTO notes (id,data) VALUES (?,?)');
  const saveNote = db.prepare('UPDATE notes SET data=? WHERE id=?');
  const insertOrder = db.prepare('INSERT INTO orders (id,data) VALUES (?,?)');
  const saveOrder = db.prepare('UPDATE orders SET data=? WHERE id=?');
  const saveEvent = db.prepare('INSERT INTO event_updates (patient_id,event_id,data) VALUES (?,?,?) ON CONFLICT(patient_id,event_id) DO UPDATE SET data=excluded.data');
  const saveStaff = db.prepare('INSERT INTO staff_updates (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  const clearOrderWorkflow = db.prepare('DELETE FROM staff_updates WHERE id=?');
  // Log rows stay under the patient they were written for; a record's history also shows those of temporary records merged into it.
  db.exec('CREATE TABLE IF NOT EXISTS patient_merges (source_id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);');
  const readAudit = db.prepare(`SELECT id,data FROM audit WHERE patient_id=?1 OR patient_id IN (SELECT source_id FROM patient_merges WHERE ehr_text(data,'$.targetId')=?1) ORDER BY id DESC`);
  const careHistorySql = `SELECT data FROM audit WHERE id > (SELECT coalesce(max(id),0) FROM audit WHERE ehr_text(data,'$.action')='workspace.reset')
    AND ehr_text(data,'$.entityType') IN ('assignment','team')`;
  const readCareHistory = db.prepare(careHistorySql + ' ORDER BY id DESC');
  const chartCareHistory = db.prepare(careHistorySql + " AND (patient_id=ANY(?::text[]) OR ehr_text(data,'$.entityType')='team') ORDER BY id DESC");
  const nextSequence = db.prepare('INSERT INTO sequences(name,value) VALUES (?,1) ON CONFLICT(name) DO UPDATE SET value=sequences.value+1 RETURNING value');
  const readSession = db.prepare(`SELECT s.user_id, s.last_seen, s.expires_at, s.data AS session_data, p.data AS profile, a.data AS access, cfg.data AS settings,
      ARRAY(SELECT data FROM role_definitions ORDER BY rowid) AS roles,
      ARRAY(SELECT data FROM teamwork_records WHERE ehr_text(data,'$.kind')='leadership' ORDER BY rowid) AS leadership
    FROM sessions s LEFT JOIN profiles p USING(user_id) LEFT JOIN staff_access a USING(user_id)
    LEFT JOIN app_settings cfg ON cfg.id=1 WHERE s.token_hash=?`);
  const insertSession = db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,last_seen,data) VALUES (?,?,?,?,?)');
  const touchSession = db.prepare('UPDATE sessions SET last_seen=? WHERE token_hash=?');
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash=?');
  const deleteUserSessions = db.prepare('DELETE FROM sessions WHERE user_id=?');
  const deleteOtherSessions = db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?');
  // One-time passwords issued by a request, keyed by its body, for the response to show once.
  const issuedPasswords = new WeakMap();
  const deleteExpiredSessions = db.prepare('DELETE FROM sessions WHERE expires_at<=?');
  const readProfile = db.prepare('SELECT data FROM profiles WHERE user_id=?');
  const saveProfile = db.prepare('INSERT INTO profiles (user_id,data) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data');
  const readAccess = db.prepare('SELECT data FROM staff_access WHERE user_id=?');
  const saveAccess = db.prepare('INSERT INTO staff_access (user_id,data) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data');
  const readSettings = db.input('app_settings', 'SELECT data FROM app_settings WHERE id=1');
  const saveSettings = db.prepare('INSERT INTO app_settings (id,data) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  const readBedStatuses = db.input('bed_statuses', 'SELECT bed_id, data FROM bed_statuses');
  const saveBedStatus = db.prepare('INSERT INTO bed_statuses (bed_id,data) VALUES (?,?) ON CONFLICT(bed_id) DO UPDATE SET data=excluded.data');
  // Beds renamed or moved on a ward's floor plan: the ward's whole bed list replaces the sample plan's.
  const readWardLayouts = db.input('layouts', 'SELECT ward_id, data FROM ward_layouts');
  const saveWardLayout = db.prepare('INSERT INTO ward_layouts (ward_id,data) VALUES (?,?) ON CONFLICT(ward_id) DO UPDATE SET data=excluded.data');
  const renameBedStatus = db.prepare('UPDATE bed_statuses SET bed_id=? WHERE bed_id=?');
  const deleteBedStatus = db.prepare('DELETE FROM bed_statuses WHERE bed_id=?');
  // shortcut: JSON filters scan the audit table; add indexed columns when the log reaches millions of rows.
  const readAuditPage = db.prepare(`SELECT id,data FROM audit WHERE ($user = '' OR ehr_text(data,'$.userId') = $user) AND ($patient = '' OR patient_id = $patient)
    AND ($types = '[]' OR ehr_text(data,'$.entityType') IN (SELECT value FROM jsonb_array_elements_text($types::jsonb))) AND ($before = 0 OR id < $before) ORDER BY id DESC LIMIT $limit`);
  // Profiles, staff access and organisation settings are account data, so Reset demo keeps them.
  const storedProfile = id => JSON.parse(readProfile.get(id)?.data || '{}');
  const storedAccess = id => JSON.parse(readAccess.get(id)?.data || '{}');
  // An access card (NFC badge) is kept only as a keyed hash of its number. Desk readers type the number, so separators are dropped.
  const cardNumber = value => { const number = typeof value === 'string' ? value.replace(/[\s:-]/g, '').toUpperCase() : ''; if (!/^[0-9A-Z]{4,32}$/.test(number)) fail(400, 'Enter or scan the access card number.'); return number; };
  const cardHash = value => sealing.credentials.sign(['access-card', cardNumber(value)]);
  const cardHolder = db.prepare("SELECT user_id FROM profiles WHERE ehr_text(data,'$.accessCard.hash')=?");
  // Only values an administrator set are stored, so the others follow the defaults.
  const storedSettings = () => JSON.parse(readSettings.get()?.data || '{}');
  // Filled in below, once the environment is known: the shared demo's AI service.
  let deploymentSettings = {};
  const settings = () => ({ ...defaultSettings, ...deploymentSettings, ...storedSettings() });
  // Roles, administrator flag, department headship, ward, extra and removed rights and an own inactivity time: seeded in the staff
  // directory, assigned by administrators. Earlier stored access had one `role`; it becomes the only role.
  const staffById = new Map(demoUsers.map(user => [user.id, user]));
  const storedAccessOf = (user, access = storedAccess(user.id)) => {
    const { role, ...stored } = access;
    return { roles: role ? [role] : user.roles || [user.role], admin: user.admin === true, headOf: user.headOf || null, grants: user.grants || [], revokes: [], idleMinutes: null, ...stored };
  };
  const accessOf = user => security.access(storedAccessOf(user));
  function validateWorkAreas(account, definitions) {
    const areas = new Set(definitions.filter(role => account.roles.includes(role.id) && role.basedOn).map(role => role.basedOn));
    if ((areas.size > 1 && supportRoles.some(area => areas.has(area))) ||
        (account.admin && security.access(account, definitions).supportRole)) {
      fail(400, 'Assign one support work area separately from clinical and administrator access.');
    }
  }
  // Another user's view preferences (favourite patients included), quick phrases and lab favourites are theirs alone.
  // The personal code links the account to the person (see the shared settings below); only administrators see a colleague's.
  const withoutPersonal = ({ preferences, caseNotifications, phrases, labFavorites, avatar, hasPassword, personalCode, accessCard, ...person }, viewer) =>
    isAdmin(viewer) ? { ...person, hasPassword, ...(personalCode ? { personalCode } : {}), ...(accessCard ? { accessCard } : {}) } : person;
  const leadershipRows = () => teamwork.appointments();
  const withProfile = user => effectiveHead(resolveProfile(user, storedProfile(user.id), storedAccess(user.id), settings()), leadershipRows());

  // --- Settings that follow a person to the other hospitals where they work (server/ehr-sync.mjs carries them) ---
  // An administrator links the account to the person by personal code. Each section below keeps the time it last
  // changed, here or at another hospital, and the newest wins, section by section. The rest of a profile stays here:
  // favourite patients (their ids are local), the hospital, ward and working role, rights and credentials.
  const idList = (list, max, message) => { if (!Array.isArray(list) || list.length > max || list.some(id => typeof id !== 'string' || !/^[\w.-]{1,60}$/.test(id))) fail(400, message); return [...new Set(list)]; };
  function checkFavourites(list) {
    if (!Array.isArray(list) || list.length > 20) fail(400, 'Pin up to 20 favourites.');
    return list.map(item => {
      fields(item, ['kind', 'id', 'note']); if (!['view', 'patient'].includes(item?.kind)) fail(400, 'A favourite is a view or a patient.');
      // A blank note is no note, so clearing the field removes it.
      const note = item.note === undefined || (typeof item.note === 'string' && !item.note.trim()) ? undefined : text(item.note, 'Favourite note', 120);
      return { kind: item.kind, id: idList([item.id], 1, 'The favourite could not be read.')[0], ...(note && { note }) };
    });
  }
  function checkLabFavorites(list) {
    if (!Array.isArray(list) || list.length > 30) fail(400, 'Save up to 30 favourite orders.');
    const favorites = list.map(item => {
      fields(item, ['id', 'name', 'testIds']);
      if (typeof item.id !== 'string' || !/^[\w-]{1,40}$/.test(item.id)) fail(400, 'The favourite could not be read.');
      return { id: item.id, name: text(item.name, 'Favourite name', 60), testIds: draftOrder({ testIds: item.testIds, timing: 'now', priority: 'routine' }).testIds };
    });
    if (new Set(favorites.map(item => item.name.toLocaleLowerCase())).size !== favorites.length || new Set(favorites.map(item => item.id)).size !== favorites.length) fail(400, 'Favourite names must be different.');
    return favorites;
  }
  function checkPhrases(list) {
    if (!Array.isArray(list) || list.length > 50) fail(400, 'Save up to 50 quick phrases.');
    const phrases = list.map(item => {
      fields(item, ['code', 'text']);
      if (typeof item.code !== 'string' || !/^[\p{L}\d-]{1,20}$/u.test(item.code)) fail(400, 'A short code has 1 to 20 letters, digits or hyphens.');
      return { code: item.code, text: text(item.text, 'Phrase', 2000, true) };
    });
    if (new Set(phrases.map(item => item.code.toLocaleLowerCase())).size !== phrases.length) fail(400, 'Short codes must be different.');
    return phrases;
  }
  const checkAvatar = value => { if (value !== null && (typeof value !== 'string' || value.length > 48000 || !avatarPattern.test(value))) fail(400, 'The profile image must be a small PNG, JPEG or WebP picture.'); return value; };
  const preference = (key, check) => ({ get: profile => profile.preferences?.[key], set: (profile, value) => ({ ...profile, preferences: { ...profile.preferences, [key]: value ?? undefined } }), check });
  const ownSetting = (key, check) => ({ get: profile => profile[key], set: (profile, value) => ({ ...profile, [key]: value ?? undefined }), check });
  const sharedSections = {
    patientColumns: preference('patientColumns', list => idList(list, 20, 'The patient list columns could not be read.')),
    showHolidays: preference('showHolidays', value => { if (typeof value !== 'boolean') fail(400, 'The public holiday setting could not be read.'); return value; }),
    // The favourite views. An empty list counts as none, or pinning a first patient would look like a change to the views.
    views: { get: profile => { const views = profile.preferences?.favourites?.filter(item => item.kind === 'view'); return views?.length ? views : null; },
      set: (profile, views) => ({ ...profile, preferences: { ...profile.preferences, favourites: [...(views ?? []), ...(profile.preferences?.favourites ?? []).filter(item => item.kind === 'patient')] } }),
      check: list => { const views = checkFavourites(list); if (views.some(item => item.kind !== 'view')) fail(400, 'A favourite is a view or a patient.'); return views; } },
    phrases: ownSetting('phrases', checkPhrases), labFavorites: ownSetting('labFavorites', checkLabFavorites), avatar: ownSetting('avatar', checkAvatar),
  };
  const sharedValue = (profile, name) => sharedSections[name].get(profile) ?? null;
  // 1: saved before the times were kept, so any dated change at another hospital wins.
  const sharedAtOf = (profile, name) => profile.sharedAt?.[name] ?? (sharedValue(profile, name) === null ? 0 : 1);
  // Saves a person's own profile and dates the shared sections they changed. The time is never earlier than the one
  // kept, or a change made on a slow clock would lose to the value it replaced.
  function saveOwnProfile(id, next) {
    const before = storedProfile(id), sharedAt = { ...before.sharedAt };
    for (const name of Object.keys(sharedSections)) if (!isDeepStrictEqual(sharedValue(before, name), sharedValue(next, name))) sharedAt[name] = Math.max(Date.now(), sharedAtOf(before, name) + 1);
    saveProfile.run(id, JSON.stringify({ ...next, sharedAt }));
  }
  const readLinks = db.prepare('SELECT user_id, data FROM staff_access'), readProfiles = db.prepare('SELECT user_id, data FROM profiles WHERE user_id = ANY(?::text[])');
  const staffSettings = {
    // [personal code, user id] of every active account an administrator linked to a person.
    linked: () => readLinks.all().map(row => [JSON.parse(row.data), row.user_id]).filter(([access, id]) => access.personalCode && !access.disabled && staffById.has(id)).map(([access, id]) => [access.personalCode, id]),
    // Per user id, the shared sections that have a time, as { at, value }.
    // shortcut: reads the whole profile, picture included, of each person asked about at each pull; keep the times in a column of their own when hundreds of staff are shared with one hospital.
    of: ids => new Map(readProfiles.all(ids).map(row => {
      const profile = JSON.parse(row.data);
      return [row.user_id, Object.fromEntries(Object.keys(sharedSections).map(name => [name, { at: sharedAtOf(profile, name), value: sharedValue(profile, name) }]).filter(([, section]) => section.at > 0))];
    })),
    // What another hospital sent for one person: a section is taken when it is newer than the one here and valid here.
    apply(id, received) {
      let profile = storedProfile(id), changed = false;
      const sharedAt = { ...profile.sharedAt };
      for (const [name, section] of Object.entries(sharedSections)) {
        const sent = received[name];
        // A time in the future would win for ever.
        if (!sent || !Number.isSafeInteger(sent.at) || sent.at > Date.now() + 5 * 60e3 || sent.at <= sharedAtOf(profile, name)) continue;
        // Not valid here (a lab test this hospital's catalogue lacks, for one): left as it is, and offered again at the next pull.
        try { profile = section.set(profile, sent.value === null || sent.value === undefined ? null : section.check(sent.value)); } catch { continue; }
        sharedAt[name] = sent.at;
        changed = true;
      }
      if (changed) saveProfile.run(id, JSON.stringify({ ...profile, sharedAt }));
      return changed;
    },
  };
  function allStaff() {
    const profiles = new Map(db.prepare('SELECT user_id,data FROM profiles').all().map(row => [row.user_id, JSON.parse(row.data)]));
    const permissions = new Map(db.prepare('SELECT user_id,data FROM staff_access').all().map(row => [row.user_id, JSON.parse(row.data)]));
    const organisation = settings(), roles = security.roles(), appointments = leadershipRows();
    return demoUsers.map(user => effectiveHead(resolveProfile(user, profiles.get(user.id) || {}, permissions.get(user.id) || {}, organisation, roles), appointments));
  }
  const resolveProfile = (user, saved, access, organisation, roles) => {
    // Credentials never leave the server: not to colleagues, and not to the person's own browser.
    // sharedAt (when each shared setting last changed) is bookkeeping for the exchange between hospitals.
    const { passwordHash, workingRole, totpSecret, encryptedTotp, totpStep, sharedAt, accessCard, ...profile } = saved;
    const staffMember = staffById.get(user.id);
    const resolved = { hospitalId: organisation.defaultHospitalId, avatar: null, ...user, ...profile, ...security.access(storedAccessOf(user, access), roles), hasPassword: Boolean(passwordHash), ...(accessCard ? { accessCard: accessCard.blocked ? 'blocked' : 'active' } : {}) };
    const medical = medicalAccount(resolved);
    // Keep established demo ward teams without assigning unrelated accounts or overriding saved choices.
    const seedWard = !medical && !profile.wardId && !organisation.defaultWardId && resolved.role === staffMember?.role
      ? seedWardAssignments.get(user.id) : undefined;
    const wardId = access.wardId === undefined ? staffMember?.wardId ?? seedWard : access.wardId;
    // A cleared assignment returns to the organisation default, ignoring any legacy profile ward.
    resolved.wardId = wardId || (wardId !== null && profile.wardId) || organisation.defaultWardId || null;
    resolved.wardAccess = Boolean(wardId || resolved.baseRoles.some(role => ['doctor', 'resident', 'nurse', 'student', 'physiotherapist'].includes(role)));
    // A legacy profile preference must never confer a doctor's clinical assignment.
    resolved.wardAssigned = Boolean(wardId || (profile.wardId && !medical));
    // Capacity changes require an assigned ER unit, independent of the selected ward.
    resolved.edBedManager = wardId === 'ed' && allows(resolved, 'register') && !resolved.supervised && !resolved.studyIds;
    delete resolved.workingRole;
    return workingRolesFor(resolved).includes(workingRole) ? { ...resolved, workingRole } : resolved;
  };
  // Roles were once chosen in the profile; administrators now assign them, so a self-chosen role becomes the assigned one.
  for (const row of db.prepare('SELECT user_id, data FROM profiles').all()) {
    const { role, ...profile } = JSON.parse(row.data);
    if (role === undefined && !profile.totpSecret) continue;
    if (profile.totpSecret) {
      profile.encryptedTotp = sealing.credentials.encrypt(row.user_id, profile.totpSecret).toString('base64');
      delete profile.totpSecret;
    }
    db.exec('BEGIN');
    try {
      if (!readAccess.get(row.user_id) && staffRoles.includes(role)) saveAccess.run(row.user_id, JSON.stringify({ role }));
      saveProfile.run(row.user_id, JSON.stringify(profile));
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  const decode = statement => statement.all().map(row => JSON.parse(row.data));
  const nextId = name => Number(nextSequence.get(name).value);
  const demoTime = sequence => new Date(Date.parse(getDemoNow()) + sequence).toISOString();
  const currentTime = () => clock.run(() => clock.current().mode === 'live' ? getDemoNow() : demoTime(nextId('clock')));
  const saveObservationTimeHistory = (record, after, frequency) => saveDetail.run(record.patient.id, 'observationTimeHistory', JSON.stringify([...(record.patient.observationTimeHistory || []), { at: getDemoNow(), recordedAt: currentTime(), before: record.patient.observationTimes || [], after, ...(frequency ? { frequency } : {}) }]));
  // Legacy detail clients and adverse-reaction additions must keep both allergy representations coherent.
  function synchronizeAllergyChange(entry, snapshot) {
    if (!allergyFields.includes(entry.entityType) || combinedAllergyRevision(entry)) return entry;
    const patient = snapshot?.records.find(record => record.patient.id === entry.patientId)?.patient;
    if (!patient) return entry;
    const before = allergyState(patient), previousDetails = patient.allergyDetails || [];
    let after;
    if (entry.entityType === 'allergyDetails') {
      const previousNames = new Set(previousDetails.map(item => allergyKey(item.allergen)));
      const legacy = (patient.allergies || []).filter(text => !previousNames.has(rawAllergyKey(text)));
      const listed = allergyEntries({ allergies: legacy, allergyDetails: entry.after }).map(allergySummary);
      after = { allergies: listed.length ? listed : [emptyListText.allergies], allergyDetails: entry.after };
    } else if (Array.isArray(entry.after) && previousDetails.length) {
      const previousRaw = new Set(entry.before || []), present = new Set(entry.after.map(rawAllergyKey));
      const changed = new Set(entry.after.filter(text => !previousRaw.has(text)).map(rawAllergyKey));
      const details = previousDetails.filter(item => !changed.has(allergyKey(item.allergen)) && (item.certainty === 'Refuted' || present.has(allergyKey(item.allergen))));
      after = { allergies: entry.after, allergyDetails: details };
    } else return entry;
    if (isDeepStrictEqual(before, after)) fail(400, 'No changes to save.');
    for (const field of allergyFields) saveDetail.run(entry.patientId, field, JSON.stringify(after[field]));
    return { ...entry, entityType: 'allergies', entityId: `${entry.patientId}-allergies`, before, after };
  }
  let diagnosisCatalogueEpoch = randomBytes(8).toString('hex');
  const change = (action, entityType, entityId, patientId, before, after) => ({ action, entityType, entityId, patientId, before, after });
  const trainee = role => ['student', 'resident'].includes(role);
  const noteStatus = (requested, role) => {
    if (requested !== undefined && !['Draft', 'Signed'].includes(requested)) fail(400, 'Choose Draft or Signed.');
    return requested === 'Draft' ? 'Draft' : trainee(role) ? 'Awaiting signature' : 'Signed';
  };
  // SIM12: an empty draft could not be finished or found again; a draft needs text like a signed note.
  const noteBody = content => text(content, 'Note', 20000, true);
  const noteEventTime = (value, time) => {
    if (value == null) return null;
    const instant = typeof value === 'string' ? Date.parse(value) : NaN;
    if (Number.isFinite(instant) && instant > Date.parse(time) + 60000) fail(400, 'The time cannot be in the future.');
    if (!Number.isFinite(instant) || instant < Date.parse(time) - 7 * 86400000) fail(400, 'Choose an event time within the last 7 days.');
    return new Date(instant).toISOString();
  };
  // SIM13 3A1: a procedure or sedation note can carry its end time: after the start, within 24 hours, not in the future.
  const noteEndTime = (value, start, time) => {
    if (value == null || value === '') return null;
    const instant = typeof value === 'string' ? Date.parse(value) : NaN;
    if (!Number.isFinite(instant) || instant <= Date.parse(start) || instant > Date.parse(start) + 86400000) fail(400, 'The end time must be after the start and within 24 hours.');
    if (instant > Date.parse(time) + 60000) fail(400, 'The time cannot be in the future.');
    return new Date(instant).toISOString();
  };
  const isClinical = id => staffById.has(id) && accessOf(staffById.get(id)).baseRoles.length > 0;
  const authorRole = note => note.authorRole || (staffById.has(note.authorId) ? accessOf(staffById.get(note.authorId)).role : undefined);
  // Trainee notes are countersigned by a doctor; a supervised student's (nursing student's) notes by a mentor of their base role.
  const needsCosign = note => trainee(authorRole(note)) || note.supervised === true;
  const mayReviseAnswer = (note, user, snapshot) => {
    const linked = note.pendingReferralId && snapshot.referrals.find(item => item.id === note.pendingReferralId);
    return !linked?.routing || linked.status === 'Accepted' && isReferralRecipient(linked,user);
  };
  const requireAnswerAudience = (item, audience, user) => {
    if (item?.routing && audience.audience === 'author-and-named' &&
      [item.requesterId,item.routing.supervisorId].some(id => id && id !== user.id && !audience.allowedUserIds.includes(id))) fail(400, 'Include the requester and supervising doctor in the consultation audience.');
  };
  const cosigner = (note, user) => !ownsNote(note, user) && (note.supervised ? user.role === authorRole(note) && !user.supervised : user.role === 'doctor');
  function historyMetadata(record, visit, body) {
    if (body.kind !== 'medical-history') {
      if (body.historySetting !== undefined || body.historyVisit !== undefined) fail(400, 'Choose a valid care setting for a medical history.');
      return {};
    }
    const historySetting = historySettingFor(visit), historyVisit = historyVisitKey(visit);
    if (body.historySetting !== undefined && body.historySetting !== historySetting) fail(400, 'Choose a valid care setting for a medical history.');
    if (body.historyVisit !== undefined && body.historyVisit !== historyVisit) fail(409, 'The treating department changed. Reopen the visit before starting a history.');
    if (['Scheduled', 'Cancelled'].includes(visit.status)) fail(400, 'Choose an encounter belonging to this patient.');
    // Checked inside the patient write transaction, including other authors' drafts.
    if (historyForVisit(record, visit)) fail(409, 'A medical history already exists for this department visit.');
    return { historySetting, historyVisit, historyDepartment: visitDepartment(visit)?.label };
  }
  function noteHeading(kind, setting, timestamp, department) {
    const at = new Date(timestamp);
    const noteDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Tallinn', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
    const dateLabel = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', day: '2-digit', month: 'short', year: 'numeric' }).format(at);
    const title = kind === 'medical-history' ? historyTitle(setting, department) : documentationType(kind).title;
    return { title: title + ' · ' + dateLabel, noteDate };
  }
  function createNote(patientId, encounterId, kind, content, user, extra = {}, time = currentTime()) {
    const status = extra.status || noteStatus(undefined, user.role);
    const body = noteBody(content, status);
    // The title and date follow the clinical (event) time when the author chose one; `time` stays the recording time.
    const { title, noteDate } = noteHeading(kind, extra.historySetting, extra.eventTime || time, extra.historyDepartment);
    const note = { id: `NOTE-${String(nextId('note')).padStart(6, '0')}`, patientId, encounterId, kind, title, noteDate, body, authorId: user.id, author: user.name, authorRole: user.role, time, status, editable: true, version: 1, ...extra };
    // Include addenda, which can be written by a different service from the original author.
    if (isPsychiatryNarrative(kind) && isPsychiatrist(user)) {
      note.sourceServices = [...new Set([...(note.sourceServices || []), 'psychiatry'])];
    }
    insertNote.run(note.id, JSON.stringify(note));
    return change('note.created', 'note', note.id, note.patientId, null, note);
  }
  // SIM17 (owner): signing a procedure note may complete the patient's open procedure case outside the operating centre.
  function procedureCase(body, patientId, kind, status) {
    if (body.operationId === undefined) return null;
    const op = openProcedureCases(orIcu.data().operations, patientId).find(item => item.id === body.operationId);
    if (!op || kind !== 'procedure' || status !== 'Signed') fail(400, 'Choose an open procedure of this patient outside the operating centre.');
    return op;
  }
  // Each step goes through the case's own rights, rules and revision history; any refusal saves neither the note nor the case.
  function completeProcedure(op, note, override, user) {
    let version = op.version;
    const run = (action, body) => { const changes = [post(`/operations/${op.id}/${action}`, { ...body, expectedVersion: version }, user)].flat(); version = changes.at(-1).after.version; return changes; };
    const recorded = key => op.events?.some(item => item.key === key);
    return [
      ...(op.note?.signedAt ? [] : run('note', { primary: op.ncsp, secondary: [], description: note.body.slice(0, 4000), fields: op.note?.fields || {}, sign: true })),
      ...(note.eventTime && !recorded('incision') ? run('event', { key: 'incision', time: note.eventTime }) : []),
      ...(recorded('out-room') ? [] : run('event', { key: 'out-room', time: note.endTime || currentTime() })),
      ...run('complete', override === undefined ? {} : { override }),
    ];
  }
  // Registration and ADT: registered patients and stored encounters join the seeded records.
  const assignCare = (assignment, before) => { saveAssignment.run(assignment.patientId, JSON.stringify(assignment)); return change('assignment.updated', 'assignment', assignment.patientId, assignment.patientId, before, assignment); };
  const capacity = createCapacity(db, { fail, fields, change });
  const adt = createAdt(db, { capacity, fail, fields, text, roleRequired, contactValue: value => patientDetailValue('contact', value), locationValue, nextId, currentTime, change, saveDetail, saveBedStatus, people: allStaff, assignCare, noteEventTime });
  const patient = id => adt.record(id);
  const reserveTimes = db.prepare("INSERT INTO sequences(name,value) VALUES ('clock',?) ON CONFLICT(name) DO UPDATE SET value=sequences.value+excluded.value RETURNING value");
  const accessLog = createAccessLog(db, currentTime, count => clock.run(() => {
    if (clock.current().mode === 'live') return Array(count).fill(getDemoNow());
    const last = Number(reserveTimes.get(count).value);
    return Array.from({ length: count }, (_, i) => demoTime(last - count + i + 1));
  }));
  const security = createSecurity(db, { ...sealing, settings, syslog });
  if (security.keyPath) privateFiles.push(normalizePath(security.keyPath), normalizePath(security.headsPath));
  const diagnoses = createDiagnoses({ db, fail, fields, change, currentTime, nextId, orderConfig: () => orderBook.config() });
  const referrals = createReferrals(db, { coverage: () => teamwork.data(), people: allStaff, notice: (...args) => teamwork.notice(...args), fail, fields, text, change, currentTime, nextId, roleRequired, settings, consultationFields: input => orderBook.consultationFields(input) });
  const labResults = createLabResults({ db, fail, fields, text, change, currentTime, nextId, referenceRanges: () => infectionOncology.config().referenceRanges, settings: () => settings(), message: (...args) => teamwork.message(...args) });
  const discharge = createDischarge({ db, fail, fields, change, currentTime, nextId, roleRequired, canRead });
  const outpatient = createOutpatient(db, { canRead, notifyPatient: message => orderBook.queueMessage(message), mutateAdt, fail, fields, text, change, currentTime, nextId, roleRequired, adt, referrals, saveDetail, people: allStaff, vdr: (...args) => interop.vdrNotice(...args), audit: entry => appendAudit(entry, 'system', { id: 'system', name: 'EHIS' }, { ip: null, sessionId: null }) });
  const radiology = createRadiology({ db, fail, fields, text, change, currentTime, nextId, studyBook: () => orderBook.book(), notify: (...args) => orderBook.notify(...args), post: (...args) => post(...args), settings: () => settings(), people: allStaff, message: (...args) => teamwork.message(...args) });
  labResults.acknowledgementSources.imaging = radiology.acknowledgementSource;
  // Triage observations reuse the vitals route inside the same transaction.
  const emergency = createEmergency(db, { fail, fields, text, roleRequired, change, currentTime, nextId, adt, saveDetail, post: (route, body, user) => mutate('POST', route, body, 'clinician', user), settings, people: allStaff,
    assignCare, notice: (...args) => teamwork.notice(...args) });
  const orIcu = createOrIcu(db, { saveTask, theatreBedFilter: (record, ward) => beds.theatreBedFilter(record, ward), fail, fields, text, change, currentTime, nextId, roleRequired, saveDetail, profileFor: adt.profileFor, sterileKit: (...args) => interop.sterileKit(...args), people: allStaff, post: (route, body, user, role = 'clinician') => mutate('POST', route, body, role, user) });
  const nursing = createNursing(db, { fail, fields, change, currentTime, nextId, roleRequired, saveTask, people: allStaff, stopDietOrders: (...args) => specialties.stopDietOrders(...args), releaseDietOrders: (...args) => specialties.releaseDietOrders(...args), stopVentilation: (...args) => specialties.stopVentilation(...args) });
  // Department stock follows administration; an empty stock never blocks a dose (the dose dialog warns).
  const doseStock = (record, medicationId, previous, after, user) => {
    // A dose given before admission (elsewhere) did not come from the ward stock.
    const delta = (after?.action === 'given' && !after.elsewhere) - (previous?.action === 'given' && !previous.elsewhere), drugId = record.medications.find(item => item.id === medicationId)?.drugId;
    return delta && drugId ? teamwork.adjustStock(unitOfRecord(record), drugId, -delta, user) : [];
  };
  const teamwork = createTeamwork(db, { fail, fields, text, change, currentTime, nextId, people: allStaff, saveTask, settings,
    standingHead: id => storedAccessOf(staffById.get(id)).headOf });
  const patientCase = createPatientCase(db, { fail, fields, text, change, currentTime, nextId, roleRequired, saveDetail, saveTask, notice: teamwork.notice, people: allStaff, post: (route, body, user) => mutate('POST', route, body, 'clinician', user) });
  // Newborn registration and dialysis series reuse the patient and appointment routes inside the same transaction.
  const specialties = createSpecialties(db, { fail, fields, change, currentTime, nextId, roleRequired, saveTask, canRead, labRows: () => labResults.rows(), people: allStaff, post: (route, body, user) => mutate('POST', route, body, 'clinician', user), disclose: (...args) => accessLog.disclose(...args) });
  const admin = createAdmin(db, { fail, fields, text, change, currentTime, nextId, people: () => demoUsers, checkStructure, canRead });
  // A ward's name is how patient locations and bed bookings refer to it, and staff are assigned to wards and departments, so a
  // change of the organisation structure may not rename or remove a ward or department that is in use.
  function checkStructure(beforeUnits, afterUnits, snapshot) {
    capacity.checkStructure(afterUnits, snapshot, beds.bookings());
    const before = wardStructure(beforeUnits), after = wardStructure(afterUnits), wardsAfter = after.flatMap(item => item.wards), staff = allStaff();
    for (const row of snapshot.teamwork) {
      if (!['consultTeam','leadership','consultDuty'].includes(row.kind) || Date.parse(row.end) <= Date.parse(getDemoNow())) continue;
      const unit = after.find(item => item.id === row.unitId);
      if (!unit || row.wardId && !unit.wards.some(ward => ward.id === row.wardId) ||
        row.source?.startsWith('ward:') && !wardsAfter.some(ward => 'ward:' + ward.id === row.source) ||
        row.source?.startsWith('unit:') && !after.some(item => 'unit:' + item.id === row.source)) fail(409, 'Update consultation coverage before removing this unit.');
    }
    const inUse = ward => snapshot.records.some(record => record.patient.location?.setting === 'Inpatient' && record.patient.location.ward === ward.label) || beds.bookings().some(item => item.status === 'Booked' && item.ward === ward.label);
    for (const ward of before.flatMap(item => item.wards)) {
      const kept = wardsAfter.find(item => item.id === ward.id);
      if (kept?.label === ward.label) continue;
      if (inUse(ward)) fail(409, kept ? `${ward.label} has patients or open bed bookings, so it keeps its name.` : `${ward.label} has patients or open bed bookings, so it stays.`);
      if (!kept && (staff.some(person => person.wardId === ward.id) || settings().defaultWardId === ward.id)) fail(409, `Staff work on ${ward.label}, so it stays. Assign them another ward first.`);
    }
    for (const department of before) if (!after.some(item => item.id === department.id) && staff.some(person => person.headOf === department.id)) fail(409, `${department.label} has a department head, so it stays.`);
  }
  const billing = createBilling(db, { fail, fields, text, change, currentTime, nextId, volumePages,
    labRows: snapshot => departmentRows.get(snapshot)?.panels ?? snapshot.labResults ?? [] });
  // r3: interfaces, FHIR/CDA, attachments and the patient portal; inbound messages act through mutate() like people do.
  const interop = createInterop(db, { clockMode: () => clock.current().mode, scheduling: { outpatient, orders: () => orderBook, radiology, people: allStaff, canRead }, defaultLanguage: () => settings().defaultLanguage, disclose: accessLog.disclose, fail, fields, text, change, currentTime, nextId, roleRequired, post: (route, body, role, user) => mutate('POST', route, body, role, user), workspace: selectedSnapshot, currentSnapshot, byCode: adt.byCode, patientBatches, audit: appendAudit, readJson: json, send, readableBy: (user, snapshot) => readableBy(user, snapshot), fileDetail: (patientId, field, value) => saveDetail.run(patientId, field, JSON.stringify(value)), labResultRows: labResults.rows, labPayload: labResults.payload, bedPlans: () => beds.payload().bedPlans, demoSignIn: () => demoSignIn(), event: (...args) => security.event(...args), locked: (...args) => security.locked(...args), notice: (...args) => teamwork.notice(...args) });
  // r5: order catalogue, service orders, order sets, consilia, forms and bed bookings; their nested saves reuse mutate() like the ED does.
  const post = (route, body, user) => mutate('POST', route, body, 'clinician', user);
  const beds = createBeds(db, { capacity, fail, fields, text, change, currentTime, nextId, roleRequired, post, config: () => orderBook.config(), notify: (...args) => orderBook.notify(...args), canRead });
  const orderBook = createOrders(db, { fail, fields, text, change, currentTime, nextId, roleRequired, post, put: (route, body, user) => mutate('PUT', route, body, 'clinician', user), sources: () => ({ ...radiology.payload(null), staffUpdates: decode(readStaff) }), people: allStaff, beds, cancelPendingLabResults: labResults.cancelPending });
  const infectionOncology = createInfectionOncology(db, { fail, fields, change, currentTime, nextId, roleRequired, labRows: () => labResults.rows(), post: (route, body, user, role) => mutate('POST', route, body, role, user), verifySecond, people: allStaff });
  const medicationChart = createMedication(db, { fail, fields, text, change, currentTime, nextId, roleRequired, saveDetail, saveMedication, saveHome, saveTask, saveDose, prescriptionEncounter, verifySecond, people: allStaff });
  const careTransitions = createCareTransitions(db, { fail, fields, text, change, currentTime, nextId, roleRequired, post, completeTask: (task, user, outcome) => updateTask(task, user, 'done', { expectedVersion: task.version, outcome }), put: (route, body, user) => mutate('PUT', route, body, 'clinician', user), people: allStaff, canRead: (...args) => canRead(...args), results: () => labResults.rows(), acknowledgements: () => labResults.payload().acknowledgements, bedPlans: () => beds.payload().bedPlans, bedBookings: () => beds.bookings(), aftercareFields: input => orderBook.consultationFields(input, 'Aftercare'), serviceOrders: () => orderBook.book().serviceOrders, infections: () => infectionOncology.data().rows });
  // Inactivity time: the person's own, else their role's, else the organisation's.
  // Reuse settings only for the user object resolved by this session read.
  // Refreshing a writer after taking its lock creates a new user object.
  const sessionSettings = new WeakMap();
  const settingsFor = user => sessionSettings.get(user) ?? settings();
  const idleMinutesOf = user => user.idleMinutes ?? user.roleIdle ?? settingsFor(user).idleMinutes;
  // r2 Operations: monitoring, backup and restore, archiving, reports, search and documentation.
  // Ops and reports audit with the request's context (IP, session), kept per signed-in user object of the request.
  // A colleague confirms a double check with their own password, or beforehand with an access card, ID-card or Smart-ID (POST /second-check),
  // which gives a single-use token for that checker and the signed-in user. Outside the demo environments an account without a password
  // cannot use one; failures count towards the same lock as sign-in and are logged after the refused write is rolled back.
  // A token is spent only when the write commits, so a save refused for another reason can be retried.
  const secondFailures = [], secondTokens = new Map(), spentSecondTokens = [];
  let activeAddress, activeUser;
  function verifySecond(id, password, token) {
    if (storedAccess(id).disabled) return false;
    if (token) {
      const grant = secondTokens.get(token);
      if (grant && grant.checkerId === id && grant.requester === activeUser?.id && grant.expires > Date.now()) { spentSecondTokens.push(token); return true; }
      secondFailures.push({ account: id, reason: 'invalid second-check confirmation' });
      return false;
    }
    const stored = storedProfile(id).passwordHash || (demoSignIn() ? hashOfDemoPassword : null);
    if (security.locked(id, activeAddress)) { secondFailures.push({ account: id, reason: 'second checker locked' }); return false; }
    const matches = checkPassword(password, stored || hashOfDemoPassword) && Boolean(stored);
    if (!matches) secondFailures.push({ account: id, reason: 'wrong second-checker password' });
    return matches;
  }
  const auditContext = new WeakMap();
  const ops = createOps(db, { background,
    openIncidents: () => hospitalIncidents.count(),
    readablePatients,
    storage: () => sync.storage, roles: () => security.roles(), disclose: accessLog.disclose,
    databasePath, fail, fields, text, json, send, change, currentTime, nextId,
    audit: (entry, user) => appendAudit(entry, 'clinician', user, auditContext.get(user) ?? { ip: null, sessionId: null }),
    checkpoint: security.checkpoint, pruneLog: (...args) => security.prune(...args), chartBatches, clinicalWorkspace: currentView,
    searchScope, people: allStaff, notice: (...args) => teamwork.notice(...args), runWithClock: clock.run, resetDemo,
    retireSync: now => sync.retireExpired(now), syncPull: () => sync.pull(), afterBackup: manifest => sync.sendBackup(manifest),
  });
  // The shared demo locks the settings page, so there an API key in the environment turns its service on (with both keys
  // Anthropic writes and OpenAI only dictates). Elsewhere an administrator turns it on, and the audit log records who did.
  const keyedAi = process.env.ANTHROPIC_API_KEY ? 'anthropic' : process.env.OPENAI_API_KEY ? 'openai' : null;
  // The shared demo starts in Estonian until a person chooses a language (its settings page is locked).
  if (ops.environment === 'demo') deploymentSettings = { defaultLanguage: 'et' };
  if (ops.environment === 'demo' && keyedAi) {
    const models = settingDefinitions.aiModel.options({ aiProvider: keyedAi });
    const aiModel = process.env.EHR_AI_MODEL || (models.some(([id]) => id === defaultSettings.aiModel) ? defaultSettings.aiModel : models[0][0]);
    if (settingError('aiModel', aiModel, { aiProvider: keyedAi })) throw new Error(`EHR_AI_MODEL must be one of the models of the service whose API key is set (${keyedAi}).`);
    deploymentSettings = { ...deploymentSettings, aiProvider: keyedAi, aiModel };
  }
  const ai = createAi(db, { scoreConfig: patientCase.scoreConfig, orderConfig: orderBook.config, publishedFields: admin.publishedFields, billingAllowed: () => ops.environment !== 'demo', roles: () => security.roles(), localAllowed: () => localAiEnvironments.includes(ops.environment), processingAllowed: id => interop.processingAllowed(id), fail, fields, text, json, send, settings, seal: sealing.seal, isAdmin, event: (...args) => security.event(...args),
    canRead: (...args) => canRead(...args), patientExists: id => Boolean(adt.record(id, true)), presentedWorkspace: (user, id) => selectedView(user, id ? [id] : []), disclose: (...args) => accessLog.disclose(...args), currentTime });
  // Every module above has created its tables: the change log for sharing can now watch the clinical ones.
  const syncAudit = (entry, user) => appendAudit(entry, 'clinician', user, auditContext.get(user));
  const hospitalIncidents = createHospitalIncidents(db, { partners: () => sync.partners(), fail, fields, text, change, audit: syncAudit });
  const sync = createSync(db, { databasePath, backupDirectory: ops.backupDirectory, event: (...args) => security.event(...args), fail, fields, text, json, send, change, isAdmin, incidents: hospitalIncidents, audit: syncAudit,
    records: (id, code) => [id ? adt.record(id, true) : adt.byCode(code)].filter(Boolean), personalCodes: adt.personalCodes, staff: staffSettings, canRead: (...args) => canRead(...args), disclose: (...args) => accessLog.disclose(...args) });
  privateFiles.push(...sync.keyPaths.map(normalizePath));
  // The signed logs use id (or seq) as their only ordering key. Older
  // backups also carry rowid. Keep that identity for round trips, but avoid
  // paying for two unique integer indexes on every appended log row.
  const legacyLogIndexes = db.prepare(`SELECT t.relname, c.conname
    FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
    JOIN pg_attribute a ON a.attrelid=t.oid AND a.attname='rowid'
    WHERE t.relnamespace=current_schema()::regnamespace AND t.relname IN ('audit','chart_access','security_events','sync_events')
    AND c.conname=t.relname||'_rowid_key' AND c.contype='u' AND c.conkey=ARRAY[a.attnum]`).all();
  for (const { relname, conname } of legacyLogIndexes) {
    db.exec(`ALTER TABLE ${identifier(relname)} DROP CONSTRAINT IF EXISTS ${identifier(conname)}`);
  }
  // The exchange already indexes its clinical tables. These local-only rows
  // also contribute to a chart or its care relationship.
  for (const table of ['staff_updates', 'task_updates', 'appointments', 'suggestion_feedback', 'result_acknowledgements', 'interop_rows', 'case_closures', 'transports', 'service_rows', 'invoices', 'billing_messages', 'billing_plans', 'order_comments', 'notification_outbox', 'bed_bookings', 'bed_plans', 'teamwork_records', 'incidents']) {
    db.exec(`CREATE INDEX IF NOT EXISTS ${identifier(table + '_patient')} ON ${identifier(table)}(ehr_text(data,'$.patientId'))`);
  }
  // The standard local workspace and the hosted demo use the same cases.
  // Keep simulations, test sites and other installations independent.
  const demoCases = ops.environment === 'demo' ||
    (ops.environment === 'development' && !simulation && path.resolve(databasePath) === defaultDatabase);
  function populateDemo() {
    return clock.run(() => seedEmergencyDemo(post, withProfile(staffById.get('demo-mari'))));
  }
  // The nightly demo reset: the same reset as the administrators' button, by the system.
  function resetDemo(reason) {
    const system = { id: 'system', name: 'EHIS', admin: true };
    db.exec('BEGIN');
    try {
      db.prepare("SELECT pg_advisory_xact_lock(hashtext(?),hashtext('clinical'))").get(db.schema);
      const context = { ip: null, sessionId: null };
      for (const entry of mutate('POST', '/reset', { reason }, 'clinician', system, undefined, context)) appendAudit(entry, 'clinician', system, context);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    cachedWorkspace = null;
    return 'Demo data reset.';
  }
  // Cover belongs to this sign-in only. Never change the person's profile, administrative rights or home department.
  const updateCover = db.prepare('UPDATE sessions SET data=? WHERE token_hash=? AND data=?');
  function setCover(hash, user, context, next, reason) {
    const standalone = !db.isTransaction;
    if (standalone) db.exec('BEGIN');
    try {
      updateSessionCover(hash, user, context, next, reason);
      if (standalone) db.exec('COMMIT');
    } catch (error) {
      if (standalone && db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }
  function updateSessionCover(hash, user, context, next, reason) {
    const row = readSession.get(hash);
    if (!row) fail(401, 'Sign in to continue.');
    const data = JSON.parse(row.session_data || '{}'), previous = data.wardCover;
    if (!next && !previous) return;
    if (next) data.wardCover = next;
    else delete data.wardCover;
    if (!updateCover.run(JSON.stringify(data), hash, row.session_data).changes) fail(409, 'Your access changed. Refresh the workspace.');
    const log = (action, before, after) => appendAudit(change(action, 'wardCover', context.sessionId, `staff:${user.id}`, before, after), 'clinician', user, context, reason);
    if (previous) log('ward.cover-ended', previous, null);
    if (next) log('ward.cover-started', null, next);
    if (next) user.wardCover = next;
    else delete user.wardCover;
  }
  async function authenticate(req, context, touch) {
    const token = sessionToken(req);
    if (!/^[a-f0-9]{64}$/.test(token || '')) return null;
    const rows = await readSession.read(sessionHash(token));
    return userFor(req, context, touch, rows);
  }
  function userFor(req, context, touch = true, foundRows) {
    const token = sessionToken(req);
    if (!/^[a-f0-9]{64}$/.test(token || '')) return null;
    const hash = sessionHash(token), now = Date.now();
    const session = foundRows ? foundRows[0] : readSession.get(hash);
    if (!session) return null;
    const found = staffById.get(session.user_id);
    const access = JSON.parse(session.access || '{}');
    if (!found || access.disabled || session.expires_at <= now) {
      deleteSession.run(hash);
      context.expired = true;
      return null;
    }
    const organisation = { ...defaultSettings, ...deploymentSettings, ...JSON.parse(session.settings || '{}') };
    const user = effectiveHead(resolveProfile(found, JSON.parse(session.profile || '{}'), access, organisation, security.roles(session.roles.map(value => JSON.parse(value)))), session.leadership.map(value => JSON.parse(value)));
    sessionSettings.set(user, organisation);
    context.sessionId = hash.slice(0, 16);
    const cover = JSON.parse(session.session_data || '{}').wardCover;
    if (cover) {
      if (canCoverWard(user) && Date.parse(cover.start) <= Date.parse(getDemoNow()) && Date.parse(cover.until) > Date.parse(getDemoNow())) user.wardCover = cover;
      else setCover(hash, user, context, null, 'Expired');
    }
    const idle = idleMinutesOf(user) * 60000;
    if (!session.last_seen || now - session.last_seen >= idle) {
      if (user.wardCover) setCover(hash, user, context, null, 'Session expired');
      deleteSession.run(hash);
      security.event('session.idleExpired', context, { userId: user.id, userName: user.name, idleMinutes: idleMinutesOf(user) });
      context.expired = true;
      return null;
    }
    // The browser's label can reject a stale tab. Only the HttpOnly cookie authenticates.
    const expected = req.headers['x-ehis-session'];
    if (expected !== undefined && expected !== context.sessionId) fail(409, 'The signed-in account changed. Reload this page.', { code: 'session_changed' });
    if (touch) touchSession.run(now, hash);
    context.expiresAt = Math.min(session.expires_at, (touch ? now : session.last_seen) + idle);
    return user;
  }
  function sessionInfo(user, context) {
    // Exclude personal preferences and activity so normal saves do not invalidate another tab.
    const rights = [user.admin, user.hospitalId, user.wardId, user.wardAssigned, user.wardAccess, user.headOf,
      user.roles, user.supportRole, user.baseRoles, user.permissions, user.documentAccess, user.fieldAccess, user.studyIds, user.supervised];
    return { sessionId: context.sessionId, expiresAt: context.expiresAt, serverNow: Date.now(),
      idleMinutes: idleMinutesOf(user), accessVersion: createHash('sha256').update(JSON.stringify(rights)).digest('hex').slice(0, 16),
      // The bedside second check offers the ID-card and phone stand-ins where sign-in does.
      ...(openSignIn() ? { eidStandIns: true } : {}) };
  }
  function startSession(req, res, user, context, method = 'password') {
    if (user.disabled) fail(403, 'This account is disabled.');
    const previous = sessionToken(req);
    if (/^[a-f0-9]{64}$/.test(previous || '')) deleteSession.run(sessionHash(previous));
    const token = randomBytes(32).toString('hex'), hash = sessionHash(token);
    const now = Date.now();
    deleteExpiredSessions.run(now);
    const lifetime = Math.min(7, settings().sessionDays) * 24 * 60 * 60;
    insertSession.run(hash, user.id, now + lifetime * 1000, now, JSON.stringify({ method, ip: context.ip }));
    context.expiresAt = now + Math.min(lifetime * 1000, idleMinutesOf(user) * 60000);
    // Secure is set whenever the server runs over HTTPS; on plain loopback HTTP browsers would drop such a cookie.
    res.setHeader('Set-Cookie', `ehr_session=${token}; Path=/api/ehr; Max-Age=${lifetime}; HttpOnly; SameSite=Strict${context.secure ? '; Secure' : ''}`);
    context.sessionId = hash.slice(0, 16);
    security.event('signin.succeeded', context, { userId: user.id, userName: user.name, account: user.id, signInMethod: method });
    return user;
  }
  function appendAudit(entry, role, user, context, reason) {
    const changeReason = entry.changeReason ?? reason;
    db.appendLog('audit', entry.patientId, JSON.stringify({ ...entry, role, userId: user.id, userName: user.name, time: currentTime(), recordedAt: Date.now(), ip: context.ip, sessionId: context.sessionId, ...(changeReason ? { changeReason } : {}) }));
  }
  function recordRoutingChanges(user = {id:'system', name:'EHIS'}, context = {ip:null,sessionId:null}) {
    for (const entry of referrals.routingChanges()) appendAudit(entry,'clinician',user,context);
  }
  // Chart reading follows the care relationship: care team, ward, today's booking, a referral, the person's lab or imaging work,
  // or a reason logged in the access log (break-glass): within the configured hours, and for a patient in hospital until the end of
  // that stay. Staff without a clinical role read no charts.
  // Exclude personal reminders and appointment administration from evidence of clinical treatment.
  // One indexed query per check gives every chart the person has written in (per chart it was one query per patient).
  db.exec("CREATE INDEX IF NOT EXISTS audit_user ON audit(ehr_text(data,'$.userId'), patient_id)");
  const clinicalEntries = `FROM audit WHERE ehr_text(data,'$.userId')=?
    AND ehr_text(data,'$.action') NOT IN ('referral.assign', 'referral.offer', 'referral.override', 'referral.rerouted', 'workspace.reset', 'appointment.booked', 'appointment.moved', 'appointment.cancelled', 'appointment.no-show', 'referral.booked', 'referral.unbooked', 'bed.booked', 'bed.booking-cancelled', 'reminder.created', 'reminder.snoozed', 'reminder.completed')
    AND coalesce(ehr_text(data,'$.entityType'),'') <> 'waitingList'
    AND NOT (ehr_text(data,'$.action') = 'notification.queued' AND coalesce(ehr_text(data,'$.after.event'),'') = 'Appointment booked')
    AND NOT (coalesce(ehr_text(data,'$.entityType'),'') = 'interfaceMessage'
      AND coalesce(ehr_text(data,'$.after.system'),'') = 'vdr'
      AND coalesce(ehr_text(data,'$.after.exchange'),'') = 'appointment')`;
  const authoredBy = db.prepare(`SELECT DISTINCT patient_id ${clinicalEntries} AND patient_id=ANY(?::text[])`);
  const authoredHere = db.prepare(`SELECT 1 ${clinicalEntries} AND patient_id=? LIMIT 1`);
  // Keep the shared care rules, but give each check just this patient's work.
  function accessContexts(snapshot) {
    const group = rows => Map.groupBy(rows || [], row => row.patientId);
    const appointments = group(snapshot.outpatient?.appointments), referrals = group(snapshot.referrals);
    const tasks = group(snapshot.tasks), orders = group(snapshot.orders), imaging = group(snapshot.imagingOrders), updates = group(snapshot.staffUpdates), operations = group(snapshot.orIcu?.operations);
    return id => ({
      teams: snapshot.teams, assignments: snapshot.assignments, teamwork: snapshot.teamwork, orIcu: { operations: operations.get(id) },
      outpatient: { appointments: appointments.get(id) }, referrals: referrals.get(id) || [],
      tasks: tasks.get(id), orders: orders.get(id), imagingOrders: imaging.get(id), staffUpdates: updates.get(id),
    });
  }
  function chartRules(user, snapshot, single = false, viewer) {
    const since = Date.now() - settingsFor(user).breakGlassHours * 3600000;
    const clinicalContext = user?.baseRoles?.includes('radiologist') && !snapshot.imagingOrders
      ? { ...snapshot, imagingOrders: radiology.payload(user).imagingOrders } : snapshot;
    const contextFor = single ? () => clinicalContext : accessContexts(clinicalContext);
    let written, reasons;
    const wrote = id => single ? viewer?.wrote ?? Boolean(authoredHere.get(user.id, id)) : (written ||= new Set(authoredBy.all(user.id, snapshot.records.map(record => record.patient.id)).map(row => row.patient_id))).has(id);
    const logged = record => {
      if (viewer) return viewer.given;
      if (!single) return (reasons ||= accessLog.reasonsFor(user.id, since))(record.patient.id, stayIdOf(record));
      // A single response checks both visibility and the reason badge.
      if (reasons?.record !== record) reasons = { record, given: accessLog.reasonGivenSince(record.patient.id, user.id, since, stayIdOf(record)) };
      return reasons.given;
    };
    // SIM13 5C8: the responsible clinician and anyone who documented this patient's care (clinical audit entries:
    // notes, operation notes, orders, observations) keep the chart after discharge without a reason. Openings stay logged.
    const treated = record => record.encounters.some(item => item.responsibleUserId === user.id && ['Active', 'Planned'].includes(item.status)) || wrote(record.patient.id);
    const readable = record => {
      const id = record.patient.id;
      if (!user?.baseRoles?.length) return false;
      if (Array.isArray(user.studyIds)) return record.specialties?.some(item => item.kind === 'studyEnrolment' && item.status === 'Enrolled' && user.studyIds.includes(item.values.studyId)) || false;
      const context = contextFor(id);
      if (!needsAccessReason(user, record, context)) return true;
      // SIM16: a radiographer reads only charts with open imaging work: no reason, earlier documentation or referral opens another.
      if (isRadiographer(user)) return false;
      if (treated(record)) return true;
      if (context.referrals.some(item => item.patientId === id && (item.requesterId === user.id || (!item.routing && isReferralRecipient(item, user))))) return true;
      return logged(record);
    };
    // accessGiven tells the browser to open the chart without asking for a reason.
    return { readable, treated, accessGiven: record => (logged(record) || treated(record)) && needsAccessReason(user, record, contextFor(record.patient.id)) };
  }
  const readableBy = (user, snapshot) => chartRules(user, snapshot).readable;
  function canRead(user, patientId, snapshot) {
    // Entity-keyed requests can refer to an older chart outside the worklist.
    // Missing from a partial snapshot is never evidence of permission.
    if (!snapshot || !chartRecord(snapshot, patientId)) snapshot = chartSnapshot(patientId);
    const record = chartRecord(snapshot, patientId);
    if (user.supportRole) return supportAccess(user, record, snapshot);
    return !record || chartRules(user, snapshot, true).readable(record);
  }
  const recordWard = record => record.patient.location?.ward ? departments.flatMap(department => department.wards).find(ward => ward.label === record.patient.location.ward)?.id : undefined;
  // No join key to the patient directory. A move, departure or change of user
  // invalidates the selection before access can be recorded.
  const canBrowseEd = user => !user.supervised && !user.studyIds && ['doctor', 'resident'].includes(workingRoleFor(user));
  function* maskedEmergency(records, user, hidden) {
    if (!canBrowseEd(user)) return;
    for (const record of records) {
      const { id, location } = record.patient;
      if (!hidden.has(id)) continue;
      const encounter = record.encounters.find(item => item.type === 'Emergency' && item.status === 'Active');
      const admission = !encounter && location?.setting === 'Inpatient' && !location.bed && activeEncounter(record, 'Inpatient');
      const visit = encounter ? emergencyVisit(record, encounter) :
        admission && record.emergency.find(item => item.transfer?.admissionId === admission.id && !item.transfer.cancelledAt);
      if (!visit) continue;
      const place = encounter ? { bay: location?.bay ?? null, status: visit.status } : { ward: location.ward };
      const ref = sealing.credentials.sign(['ed-board', user.id, id, encounter?.id ?? admission.id, visit.version, place]);
      // Only the category belongs on the board. The rest of triage includes free text and clinical observations.
      const { triage, doctor, nurse, arrivedAt, expectedAt, doctorAt } = visit;
      const details = encounter ? {
        triage: triage ? { system: triage.system, level: triage.level } : null,
        doctor: doctor ?? null, nurse: nurse ?? null, arrivedAt, expectedAt, seenByDoctor: Boolean(doctorAt),
      } : { departedAt: visit.departedAt };
      yield { id, row: { ref, ...place, ...details } };
    }
  }
  function readablePatients(user, ids) {
    const visible = new Set(), distinct = [...new Set(ids)];
    for (let i = 0; i < distinct.length; i += 128) {
      const page = distinct.slice(i, i + 128);
      const snapshot = selectedSnapshot(page);
      for (const record of snapshot.records.filter(readableBy(user, snapshot))) visible.add(record.patient.id);
    }
    return visible;
  }
  function searchScope(user, ids) {
    return db.forPatients(ids, () => readScope.build(ids, () => searchPageScope(user, ids)));
  }
  function searchPageScope(user, ids) {
    useWardStructure(admin.organisation());
    // Reports need care relationships and encounters, not every note, medicine and imaging report.
    const records = adt.records(ids), byId = new Map(records.map(record => [record.patient.id, record]));
    for (const row of readDetails.all()) if (row.field === 'location' && byId.has(row.patient_id)) byId.get(row.patient_id).patient.location = JSON.parse(row.data);
    specialties.attach(records);
    diagnoses.attach(records);
    const tasks = decode(readTasks), snapshot = { records, teamwork: teamwork.data(), tasks: [...workTasks.filter(task => !tasks.some(item => item.id === task.id)), ...tasks], teams: mergeTeams(decode(readTeams)), assignments: mergeAssignments(decode(readAssignments)), referrals: referrals.list(), outpatient: outpatient.data(), orIcu: orIcu.data(), orders: decode(readOrders) };
    snapshot.staffUpdates = decode(readStaff);
    const readable = readableBy(user, snapshot);
    return { ...snapshot, records: records.map(record => ({ ...record, restricted: !readable(record), wardRestricted: !canReadWardPatient(user, record) })), bedStatuses: Object.fromEntries(readBedStatuses.all().map(row => [row.bed_id, JSON.parse(row.data).status])), wardLayouts: Object.fromEntries(readWardLayouts.all().map(row => [row.ward_id, JSON.parse(row.data)])) };
  }
  const pages = createPatientPages(db, { fail, searchScope, canRead, presentNote, workspaceDelivery: accessLog.workspaceDelivery,
    prepareWards: () => useWardStructure(admin.organisation()) });
  function history(patientId, role = 'clinician', user = null, snapshot = chartSnapshot(patientId)) {
    if (!snapshot.records.some(record => record.patient.id === patientId)) fail(400, 'Choose a known demo patient.');
    const denied = deniedNotes(snapshot, user);
    const revisions = revisionHistory(patientId);
    let census;
    // Personal reminders are audited but excluded from the shared chart and its exports.
    return revisions.entries.filter(entry => !entry.action.startsWith('reminder.')).map(entry => {
      // Only placement checks need other patients, including occupied beds.
      const placement = ['location', 'encounter'].includes(entry.entityType);
      if (placement && !census) {
        const ids = workingIds([patientId]);
        census = ids ? db.forPatients(ids, () => workspace(2, ids)) : workspace();
      }
      try { reversal(entry, placement ? census : snapshot, role, user, entry.patientId === patientId ? revisions : undefined); return { ...entry, canRevert: true }; }
      catch { return { ...entry, canRevert: false }; }
    }).map(entry => scopeNoteValues(entry, user, denied)).filter(Boolean);
  }

  let cachedWorkspace = null, watchingChanges = false;
  const revision = db.prepare("SELECT coalesce((SELECT value FROM sequences WHERE name='workspace_revision'),0) AS version, coalesce(max(rowid),0) AS note FROM notes");
  const appendedNotes = db.prepare('SELECT data FROM notes WHERE rowid > ? AND rowid <= ? ORDER BY rowid');
  const workspaceVersion = () => revision.get().version;
  function watchWorkspaceTables() {
    // Session and audit traffic must not invalidate unrelated clinical reads.
    const excluded = new Set(['sessions','security_events','chart_access','recent_charts','log_anchors','sequences','ops_alerts', ...syncTables]);
    const triggers = [];
    for (const table of db.tables()) {
      if (excluded.has(table)) continue;
      const events = table === 'notes' || table === 'audit' ? 'UPDATE OR DELETE' : 'INSERT OR UPDATE OR DELETE';
      triggers.push(`CREATE OR REPLACE TRIGGER workspace_change AFTER ${events} ON ${identifier(table)}
        FOR EACH STATEMENT EXECUTE FUNCTION ehr_invalidate();`);
      const owner = db.chartOwners.get(table);
      if (owner) {
        // Note appends use the indexed note watermark. Only movement
        // history is cached from audit. Authorship is always read fresh.
        if (table === 'audit') {
          for (const [event, row] of [['INSERT','NEW'], ['DELETE','OLD']]) {
            triggers.push(`CREATE OR REPLACE TRIGGER chart_change_${event} AFTER ${event} ON audit
              FOR EACH ROW WHEN (ehr_text(${row}.data,'$.entityType')='location' OR ehr_text(${row}.data,'$.action')='workspace.reset')
              EXECUTE FUNCTION ehr_chart_change('column');`);
          }
        } else triggers.push(`CREATE OR REPLACE TRIGGER chart_change AFTER ${events} ON ${identifier(table)}
          FOR EACH ROW EXECUTE FUNCTION ehr_chart_change('${owner}');`);
      } else if (['admin_config','teams','calendar_entries','ward_layouts','case_config','or_config','nursing_config','patient_merges'].includes(table)) {
        triggers.push(`CREATE OR REPLACE TRIGGER chart_change AFTER INSERT OR UPDATE OR DELETE ON ${identifier(table)}
          FOR EACH STATEMENT EXECUTE FUNCTION ehr_chart_change();`);
      }
    }
    triggers.push(`CREATE OR REPLACE TRIGGER audit_change AFTER INSERT ON audit FOR EACH ROW
      WHEN (ehr_text(NEW.data,'$.action') <> 'note.created' AND ehr_text(NEW.data,'$.action') NOT LIKE 'sync.%')
      EXECUTE FUNCTION ehr_invalidate();`);
    db.exec(triggers.join('\n'));
    watchingChanges = true;
  }
  const deepFreeze = value => { if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); for (const item of Object.values(value)) deepFreeze(item); } return value; };
  // Keep the access snapshot coherent while avoiding a worker round trip per
  // component. Tasks are read later because medication review can create them.
  const readScope = db.inputReader([
    'organisation', 'patients', 'encounters', 'locations', 'patient_details',
    'specialty_records', 'diagnoses', 'suggestion_feedback', 'task_updates', 'teamwork_records',
    'teams', 'care_assignments', 'referrals', 'calendar', 'appointments', 'or_config', 'operations',
    'icu_entries', 'orders', 'staff_updates', 'bed_statuses', 'layouts',
  ]);
  const chartInputs = [
    'notes', 'medications', 'doses', 'vitals', 'home_medications', 'infusion_events', 'diagnoses', 'referrals',
    'orders', 'staff_updates', 'lab_results', 'imaging_orders', 'imaging_reports', 'ed_visits', 'appointments',
    'discharge_documents', 'work_certificates', 'nursing_entries', 'specialty_records', 'interop_rows', 'attachments',
    'service_orders', 'medication_entries', 'care_transitions', 'form_values', 'operations', 'icu_entries',
    'admin_config', 'layouts', 'patient_details', 'suggestion_feedback', 'lab_collections', 'result_acknowledgements',
    'case_closures', 'transports', 'or_config', 'nursing_config', 'case_scores', 'body_marks',
    'case_config', 'consilia', 'archived_encounters', 'teams', 'care_assignments',
    'teamwork_records', 'calendar', 'chart_incidents',
  ];
  const chartRevision = db.prepare(`SELECT coalesce((SELECT value FROM sequences WHERE name='charts'),0)::text || ':' ||
    coalesce((SELECT value FROM sequences WHERE name='chart:' || ?1),0)::text AS version,
    coalesce(max(rowid),0) AS note FROM notes WHERE ehr_text(data,'$.patientId')=?1`);
  const reader = chartReader(db, { chartRevision, readSession, authoredHere, chartCareHistory });
  const chartKeys = [...chartInputs, 'patient', 'visits', 'moves', 'merged', 'task_updates'];
  const readChart = db.inputReader(chartKeys, { single: true, watermark: chartRevision, label: 'chart' });
  const projections = { notes: summaryNotes, imaging_reports: summaryImaging, lab_results: summaryLabs,
    visits: summaryVisits(true), encounters: summaryVisits(false) };
  const readSummary = db.inputReader(chartKeys, { single: true, watermark: chartRevision, projections, asOf: getDemoNow, label: 'summary' });
  // Build at most one plan per subset of the four allowed sections. Loading
  // the laboratory tab must not pull the remaining note or report bodies.
  const chartReaders = new Map();
  function chartPlan(view) {
    if (!view) return readChart;
    if (view === true) return readSummary;
    if (!chartReaders.has(view)) {
      const selected = { ...projections };
      for (const section of view.split(',')) {
        delete selected[({ labs: 'lab_results', imaging: 'imaging_reports' })[section] || section];
      }
      chartReaders.set(view, db.inputReader(chartKeys, { single: true, watermark: chartRevision,
        projections: selected, asOf: selected.lab_results ? getDemoNow : undefined, label: 'sections' }));
    }
    return chartReaders.get(view);
  }
  // Workspace reads take every incident (admin.data without a chart), not the chart's own.
  const workspaceInputs = [...chartInputs.filter(key => key !== 'chart_incidents'), 'medication_config', 'event_updates', 'bed_statuses', 'incidents'];
  const selectedInputs = [...workspaceInputs, 'patients', 'encounters', 'locations'];
  const readSummaries = db.inputReader(selectedInputs, { projections, asOf: getDemoNow, label: 'summaries' });
  const readSelected = db.inputReader(selectedInputs, { label: 'workspace' });
  const readDemo = db.inputReader(workspaceInputs, { whole: true, label: 'demo' });
  // The clinical snapshot is built first. Reuse read-only presentation inputs
  // across modules, without caching a user's rights or results across requests.
  const displayInputs = ['app_settings', 'role_definitions', 'case_config', 'bed_bookings', 'bed_plans',
    'interface_config', 'interface_messages', 'interop_rows', 'attachments', 'order_config', 'study_slots',
    'service_orders', 'consilia', 'patient_forms', 'order_comments', 'notification_outbox', 'care_transitions'];
  const displaySelected = db.inputReader(displayInputs, { label: 'display' });
  const displayDemo = db.inputReader([...displayInputs, 'lab_results', 'result_acknowledgements',
    'staff_updates', 'imaging_reports', 'imaging_orders'], { whole: true, label: 'display_demo' });
  // Cache only unpresented input rows. A hit still requires an in-transaction
  // revision check and fresh permissions, clock, note audience and access log.
  const inputCache = new Map(), pendingInputs = new Map();
  let cacheBytes = 0;
  async function prefetchChart(id, brief = false) {
    if (!watchingChanges || !id || id.length > 120 || id.includes('\0')) return;
    const key = (brief ? 'summary:' + brief + ':' + clock.current().version + ':' : 'chart:') + id;
    const cached = inputCache.get(key);
    if (cached) {
      const [current] = await chartRevision.read(id);
      if (current.version === cached.input.version.version && current.note === cached.input.version.note) {
        if (profile()) profile().hits++;
        if (cached === inputCache.get(key)) { inputCache.delete(key); inputCache.set(key, cached); }
        return cached.input;
      }
    }
    if (pendingInputs.has(key)) return pendingInputs.get(key);
    if (profile()) profile().misses++;
    const pending = chartPlan(brief).prefetch(id);
    pendingInputs.set(key, pending);
    try {
      const input = await pending;
      let bytes = 0;
      for (const rows of input.rows.values()) for (const row of rows) bytes += 96 + 2 * (row.data?.length ?? JSON.stringify(row).length);
      cacheBytes -= inputCache.get(key)?.bytes || 0;
      inputCache.delete(key);
      if (bytes <= 4 * 1024 ** 2) {
        inputCache.set(key, { input, bytes });
        cacheBytes += bytes;
        while (inputCache.size > 128 || cacheBytes > 32 * 1024 ** 2) {
          const oldest = inputCache.keys().next().value;
          cacheBytes -= inputCache.get(oldest).bytes;
          inputCache.delete(oldest);
        }
      }
      return input;
    } finally { pendingInputs.delete(key); }
  }
  function chartSnapshot(id, prefetched, brief = false) {
    if (typeof id !== 'string' || !id) fail(400, 'Choose a known demo patient.');
    return db.forPatients([id], () => workspace(2, id, prefetched, brief));
  }
  function assembleInputs(id, inputs, view = false) {
    if (!inputs) return;
    return db.detached(() => db.forPatients([id], () => chartPlan(view).build(id,
      () => measure('chartMs', () => deepFreeze(buildWorkspace(id))), inputs)));
  }
  function workspace(retries = 2, patientId, prefetched, brief = false) {
    if (!clock.inScope()) return clock.run(() => workspace(retries, patientId, prefetched, brief));
    const read = !db.isTransaction;
    // A cold rebuild can create medication follow-up tasks. Keep it atomic.
    const cacheKey = current => watchingChanges ? `${current.version}:${clock.current().version}:${Math.floor(Date.parse(getDemoNow()) / 60000)}` : null;
    if (patientId === undefined && read && cachedWorkspace) {
      const current = revision.get();
      if (cachedWorkspace.key === cacheKey(current) && current.note === cachedWorkspace.note) {
        useWardStructure(cachedWorkspace.value.admin.config.orgUnits);
        useWardLayouts(cachedWorkspace.value.wardLayouts);
        return cachedWorkspace.value;
      }
    }
    if (read) db.exec('BEGIN ISOLATION LEVEL REPEATABLE READ');
    let value;
    try {
      const current = patientId === undefined ? revision.get() : null;
      // Clinical calculations follow the application clock. Access expiry is
      // evaluated separately against wall time, even in a fixed simulation.
      const key = patientId === undefined ? cacheKey(current) : null;
      if (key && cachedWorkspace?.key === key && current.note >= cachedWorkspace.note) {
        value = cachedWorkspace.value;
        if (current.note > cachedWorkspace.note) {
          const notes = appendedNotes.all(cachedWorkspace.note, current.note).map(row => JSON.parse(row.data));
          value = withAddedNotes(value, notes);
        }
      } else {
        const build = () => measure('chartMs', () => buildWorkspace(patientId));
        if (typeof patientId === 'string') {
          if (prefetched) {
            const latest = chartRevision.get(patientId);
            if (latest.version !== prefetched.version.version || latest.note !== prefetched.version.note) prefetched = null;
          }
          value = deepFreeze(chartPlan(brief).build(patientId, build, prefetched));
        } else {
          const reader = !patientId ? readDemo : brief ? readSummaries : readSelected;
          value = deepFreeze(reader.build(patientId, build));
        }
      }
      if (read) db.exec('COMMIT');
      if (key && read) cachedWorkspace = { key, value, note: current.note };
    } catch (error) {
      if (read && db.isTransaction) db.exec('ROLLBACK');
      if (read && retries && error.code === '40001') return workspace(retries - 1, patientId, null, brief);
      throw error;
    }
    // Ward and bed lookups (ehr/wards.js) read this workspace's organisation structure and ward layouts.
    useWardStructure(value.admin.config.orgUnits);
    useWardLayouts(value.wardLayouts);
    return value;
  }
  // Keep the editable detail separate from the effective weight without sending a second field to clients.
  const manualWeights = new WeakMap();
  function detailWeight(record) {
    let value = record.patient.weightKg;
    if (!Number.isFinite(value) || !record.vitals.some(item => item.values?.weight === value)) return value;
    // Older versions copied each observation to patient details in the very next audit row.
    // Unwind only those pairs, stopping at an independent edit or a reset. Leave saved history intact.
    const rows = readAudit.all(record.patient.id);
    for (const [index, row] of rows.entries()) {
      const entry = JSON.parse(row.data);
      if (entry.action === 'workspace.reset') break;
      if (entry.entityType !== 'weightKg') continue;
      const previous = rows[index + 1];
      if (entry.action !== 'weightKg.updated' || entry.manual || entry.after !== value || previous?.id !== row.id - 1) break;
      const observation = JSON.parse(previous.data);
      if (observation.action !== 'vitals.recorded' || observation.patientId !== entry.patientId || observation.after.values?.weight !== value || observation.userId !== entry.userId) break;
      value = entry.before;
    }
    return value;
  }
  const afterNotes = new WeakMap();
  const departmentRows = new WeakMap();
  const noteEvent = note => ({
    id: `note-${note.id}`, patientId: note.patientId, encounterId: note.encounterId,
    label: note.title, time: note.eventTime || note.time, type: 'note', status: note.status === 'Voided' ? 'Cancelled' : ['Draft', 'Awaiting signature'].includes(note.status) ? note.status : 'Done',
    detail: `${documentationType(note.kind).title} · ${note.author}`,
    noteId: note.id, noteKind: note.kind || 'clinical',
  });
  function withAddedNotes(value, notes) {
    const byPatient = Map.groupBy(notes, note => note.patientId);
    const updatedWorkspace = deepFreeze({ ...value, records: value.records.map(record => {
      const added = byPatient.get(record.patient.id);
      if (!added) return record;
      const events = record.events.slice(), index = afterNotes.get(record);
      events.splice(index, 0, ...added.map(noteEvent));
      const updated = { ...record, notes: [...record.notes, ...added], events };
      afterNotes.set(updated, index + added.length);
      manualWeights.set(updated, manualWeights.get(record));
      return updated;
    }) });
    if (departmentRows.has(value)) departmentRows.set(updatedWorkspace, departmentRows.get(value));
    return updatedWorkspace;
  }
  function buildWorkspace(patientId) {
    const adminData = admin.data({ chart: typeof patientId === 'string' && patientId });
    // Ward lookups (ehr/wards.js) read the organisation structure of this workspace.
    useWardStructure(adminData.config.orgUnits);
    const wardLayouts = Object.fromEntries(readWardLayouts.all().map(row => [row.ward_id, JSON.parse(row.data)]));
    useWardLayouts(wardLayouts);
    const referralRows = referrals.list();
    const notes = withConsultationPolicy(decode(readNotes), referralRows), prescriptions = decode(readMedications), doses = decode(readDoses), vitalSets = decode(readVitals), homeRows = decode(readHome), infusionRows = decode(readInfusions);
    const [notesBy, prescriptionsBy, dosesBy, vitalsBy, homeBy, infusionsBy] =
      [notes, prescriptions, doses, vitalSets, homeRows, infusionRows].map(rows => Map.groupBy(rows, item => item.patientId));
    const records = adt.records(patientId).map(record => {
      const id = record.patient.id, additions = notesBy.get(id) || [], stored = prescriptionsBy.get(id) || [];
      const storedHome = homeBy.get(id) || [], sourceHome = record.homeMedications || [];
      const sourceIds = new Set(record.medications.map(item => item.id));
      const storedVitals = vitalsBy.get(id) || [], patientDoses = dosesBy.get(id) || [];
      // A saved entry (including a skip or reschedule) supersedes any demo entry for that slot.
      const doseRecords = [...new Map([...(record.doseRecords || []), ...patientDoses].map(dose => [dose.id, dose])).values()];
      const infusionEvents = [...(record.infusionEvents || []), ...(infusionsBy.get(id) || [])];
      const medicationEvents = stored.flatMap(item => [
        ...(sourceIds.has(item.id) ? [] : [{
          id: `medication-${item.id}`, patientId: item.patientId, encounterId: item.encounterId, time: item.start, type: 'medication', medicationId: item.id,
          label: `${item.replaces ? 'Changed' : 'Prescribed'}: ${item.name}`, status: item.status === 'Entered in error' || (item.status === 'Replaced' && item.frequency === 'Once') || onceStatus(item, patientDoses) === 'Expired' ? 'Cancelled' : (item.status === 'Scheduled' && Date.parse(item.start) > Date.parse(getDemoNow())) || (item.status === 'Active' && item.frequency === 'Once' && onceStatus(item, patientDoses) === 'Active') ? 'Ordered' : 'Done',
          detail: `${item.dose} · ${item.route} · ${medicationFrequency(item, 'en')}${item.status === 'Entered in error' ? ' · entered in error' : ''}`,
        }]),
        ...(item.holds || []).map((hold, index) => ({ id: `medication-${item.id}-hold-${index}`, patientId: item.patientId, encounterId: item.encounterId || encounterFor(record), time: hold.from, type: 'medication', medicationId: item.id, label: `Paused: ${item.name}`, status: 'Done', detail: hold.reason })),
        ...(item.status === 'Stopped' ? [{ id: `medication-${item.id}-stop`, patientId: item.patientId, encounterId: item.encounterId || encounterFor(record), time: item.end, type: 'medication', medicationId: item.id, label: `Stopped: ${item.name}`, status: 'Done', detail: item.stopReason }] : []),
      ]);
      for (const dose of patientDoses.filter(item => item.action === 'skipped')) {
        const medication = [...record.medications, ...stored].find(item => item.id === dose.medicationId);
        medicationEvents.push({ id: 'omitted-' + dose.id, patientId: dose.patientId, encounterId: medication?.encounterId || encounterFor(record), time: dose.recordedAt || dose.plannedAt, type: 'medication', medicationId: dose.medicationId, label: 'Omitted dose: review the medication', status: 'Done', detail: `${medication?.name || ''}: ${dose.reason}` });
      }
      const assembled = {
        ...record,
        patient: { ...record.patient, careProfile: record.patient.careProfile ?? 'General care' },
        notes: [...record.notes, ...additions],
        medications: [...record.medications.map(item => stored.find(saved => saved.id === item.id) || item), ...stored.filter(item => !sourceIds.has(item.id))].map(item => {
          const status = isCurrentMedication(item) && singleBagDone({ patient: record.patient, infusionEvents }, item) ? 'Completed' : onceStatus(item, doseRecords);
          return status === item.status ? item : { ...item, status };
        }),
        doseRecords,
        homeMedications: [...sourceHome.map(item => storedHome.find(saved => saved.id === item.id) || item), ...storedHome.filter(item => !sourceHome.some(source => source.id === item.id))].map(item => ({ version: 1, ...item })),
        infusionEvents,
        vitals: [...(record.vitals || []), ...storedVitals],
        events: [...record.events, ...additions.filter(n => !n.deferred).map(noteEvent), ...medicationEvents, ...storedVitals.map(item => ({
          id: `vitals-${item.id}`, patientId: item.patientId, encounterId: item.encounterId ?? encounterFor(record), time: item.time, type: 'observation',
          label: 'Observations recorded', status: item.status === 'Entered in error' ? 'Cancelled' : 'Done', values: item.values, by: item.by, detail: [warningText(item.values, record.patient, item.time), vitalSummary(item.values), item.by].filter(Boolean).join(' · '),
        }))],
      };
      afterNotes.set(assembled, record.events.length + additions.filter(n => !n.deferred).length);
      return assembled;
    });
    // Saved patient details replace the source record's values.
    const byId = new Map(records.map(record => [record.patient.id, record]));
    for (const row of readDetails.all()) { const record = byId.get(row.patient_id); if (record && (patientDetailTypes.includes(row.field) || ['declarations', 'observationTimeHistory'].includes(row.field))) record.patient[row.field] = JSON.parse(row.data); }
    diagnoses.attach(records);
    for (const [id, rows] of Map.groupBy(referralRows, item => item.patientId)) byId.get(id)?.events.push(...referralEvents(rows, id));
    const panels = labResults.applyTo(byId);
    discharge.attach(records);
    const reports = radiology.applyTo(records);
    emergency.attach(records);
    orIcu.applyTo(records);
    nursing.applyTo(records);
    patientCase.applyTo(records);
    specialties.attach(records);
    interop.applyTo(records);
    // Include device imports as well as charted observations before computing prescription reviews.
    const now = getDemoNow();
    for (const record of records) {
      const measured = latestMeasuredWeight(record, now);
      const fallback = detailWeight(record);
      manualWeights.set(record, fallback);
      record.patient.weightKg = measured?.values.weight ?? fallback;
    }
    orderBook.attach(records);
    medicationChart.applyTo(records);
    const savedTasks = decode(readTasks);
    careTransitions.applyTo(records, savedTasks);
    ops.applyTo(records);
    const clinical = { records, teams: mergeTeams(decode(readTeams)), assignments: mergeAssignments(decode(readAssignments)),
      referrals: referralRows, orders: decode(readOrders), staffUpdates: decode(readStaff), teamwork: teamwork.data(),
      outpatient: outpatient.data(), orIcu: orIcu.data(), admin: adminData, wardLayouts,
      tasks: [...workTasks.map(task => savedTasks.find(item => item.id === task.id) || { ...task }), ...savedTasks.filter(item => !workTasks.some(task => task.id === item.id))] };
    // Never use a partial chart to compute a census or populate the shared cache.
    if (typeof patientId === 'string') return { ...clinical, ...reports, ...labResults.payload(null, panels) };
    const bedStatuses = Object.fromEntries(readBedStatuses.all().map(row => [row.bed_id, JSON.parse(row.data).status]));
    const census = capacityCensus(records, adminData.config.orgUnits, capacity.plans());
    const assembled = { ...clinical, capacity: census, bedStatuses, edBeds: emergency.beds(), majorIncident: emergency.majorIncident(), eventUpdates: decode(readEvents), nursing: nursing.data(), specialties: specialties.data(), billing: billing.data(), infectionOncology: infectionOncology.data(), medication: medicationChart.data(), careTransitions: careTransitions.data() };
    departmentRows.set(assembled, { panels, reports });
    return assembled;
  }
  function previousCareUsers(snapshot, scoped = false, historyRows) {
    const records = new Map(snapshot.records.map(record => [record.patient.id, record]));
    const users = new Map(snapshot.records.map(record => [record.patient.id, new Set([
      ...record.encounters.filter(item => ['Active', 'Completed'].includes(item.status)).flatMap(item => [item.responsibleUserId,
        item.dischargedById || (item.dischargedBy && demoUsers.find(person => person.name === item.dischargedBy)?.id)]),
      ...(record.notes || []).filter(item => item.status !== 'Voided' && !item.movedOut).map(item => item.authorId),
      ...(record.dischargeDocuments || []).filter(item => !item.external).flatMap(item => [item.authorId, item.updatedById, item.signedById]),
    ].filter(Boolean))]));
    const assignments = new Map(snapshot.assignments.map(item => [item.patientId, item]));
    const teams = new Map(snapshot.teams.map(item => [item.id, item]));
    const patientsByTeam = new Map(), until = new Map(), now = Date.parse(getDemoNow()); // read-only: currentTime() writes in a fixed clock and would break the workspace cache
    const link = (assignment, add) => {
      for (const id of assignment?.teamIds || []) {
        if (!patientsByTeam.has(id)) patientsByTeam.set(id, new Set());
        if (add) patientsByTeam.get(id).add(assignment.patientId);
        else patientsByTeam.get(id).delete(assignment.patientId);
      }
    };
    for (const assignment of assignments.values()) link(assignment, true);
    const retain = (patientId, from) => {
      const record = records.get(patientId), end = until.get(patientId) ?? now, assignment = assignments.get(patientId);
      if (record && assignment && record.encounters.some(item => ['Active', 'Completed'].includes(item.status)
        && Date.parse(item.start) <= end && (item.status === 'Active' || Date.parse(item.end) >= from))) {
        for (const id of [...assignment.staffIds, ...assignment.teamIds.flatMap(id => teams.get(id)?.memberIds || [])]) users.get(patientId).add(id);
      }
      until.set(patientId, from);
    };
    // Replay membership backwards: a later reassignment must not erase the team that treated a completed stay.
    const history = historyRows ?? (scoped || records.size === 1 ? chartCareHistory.all([...records.keys()]) : readCareHistory.all());
    for (const row of history) {
      const entry = JSON.parse(row.data), time = Date.parse(entry.time);
      if (entry.entityType === 'assignment') {
        retain(entry.patientId, time);
        link(assignments.get(entry.patientId), false);
        if (entry.before) assignments.set(entry.patientId, entry.before);
        else assignments.delete(entry.patientId);
        link(entry.before, true);
      } else {
        for (const patientId of patientsByTeam.get(entry.entityId) || []) retain(patientId, time);
        if (entry.before) teams.set(entry.entityId, entry.before);
        else teams.delete(entry.entityId);
      }
    }
    for (const patientId of records.keys()) retain(patientId, -Infinity);
    return new Map([...users].map(([id, ids]) => [id, [...ids].sort()]));
  }
  // Profiles, role definitions and settings all invalidate the frozen workspace.
  let cachedDirectory;
  const careHistory = new WeakMap();
  function presentNote(note, user, snapshot) {
    return { ...note, canEdit: documentAccessLevel(user, note.kind) === 'write' && ownsNote(note, user) && mayReviseAnswer(note,user,snapshot) && note.editable === true && note.status !== 'Voided', canSign: documentAccessLevel(user, note.kind) === 'write' && note.editable === true && cosigner(note, user) && needsCosign(note) && ['Awaiting signature', 'Signed'].includes(note.status) && !note.signedById && (!note.pendingReferralId || referrals.maySign(snapshot.referrals.find(item => item.id === note.pendingReferralId), user, note)) };
  }
  function presentRecord(record, snapshot, user, accessGiven, outsideIds, profile) {
    const doctors = careTeamFor(record.patient.id, snapshot).map(person => profile(person)).filter(person => person.role === 'doctor');
    // A doctor's unsigned discharge summary is the medical team's working copy: staff who do not write summaries see it once signed.
    const summaries = allows(user, 'writeSummary') ? {} : { dischargeDocuments: (record.dischargeDocuments || []).filter(doc => doc.kind !== 'epicrisis' || doc.external || doc.status !== 'Draft') };
    return { ...record, ...summaries, ...(outsideIds?.has(record.patient.id) ? { hasOutsideSources: true } : {}), ...(accessGiven(record) ? { accessGiven: true } : {}), patient: doctors.length ? { ...record.patient, clinician: doctors.map(person => person.name).join(', ') } : record.patient,
      notes: record.notes.map(note => presentNote(note, user, snapshot)) };
  }
  // Apply the same policies as the full workspace before hashing or returning
  // a chart. A version from a different audience cannot bypass this check.
  function chartResponse(snapshot, record, user, context, known, requested, viewer) {
    const rules = chartRules(user, snapshot, true, viewer);
    if (!rules.readable(record)) fail(403, 'Open this patient’s chart with a reason for access first.');
    const single = { records: [record], referrals: snapshot.referrals };
    const denied = deniedNotes(single, user);
    const scoped = scopeNotes({ records: single.records, teams: snapshot.teams, assignments: snapshot.assignments, referrals: snapshot.referrals }, user, denied);
    const previousCareUserIds = previousCareUsers(scoped, false, viewer?.history.map(data => ({ data }))).get(record.patient.id) || [];
    const outsideIds = viewer ? new Set(viewer.outside ? [record.patient.id] : []) : null;
    const presented = presentRecord({ ...scoped.records[0], previousCareUserIds, wardRestricted: !canReadWardPatient(user, record) },
      scoped, user, rules.accessGiven, allows(user, 'exchangeData') ? outsideIds ?? sync.outsidePatientIds(record.patient.id) : null, viewer?.profile ?? withProfile);
    const payload = { records: [presented] };
    if (requested) for (const key of ['labResults', 'imagingReports', 'acknowledgements']) {
      payload[key] = snapshot[key].filter(row => row.patientId === record.patient.id);
    }
    const scopedPayload = scopeNoteValues(payload, user, denied);
    if (requested) projectCharts(scopedPayload, requested);
    const { records: [chart], ...parts } = scopedPayload;
    const version = createHash('sha256').update(JSON.stringify(requested ? scopedPayload : chart)).digest('hex');
    const result = { patientId: record.patient.id, version, session: sessionInfo(user, context) };
    if (known === version) return { ...result, unchanged: true };
    if (!viewer) accessLog.workspaceDelivery([chart], user, context.sessionId);
    return { ...result, ...parts, record: chart, clock: clock.current(), catalogueSelections: linkedCatalogues({ records: [chart] }) };
  }
  // Page directory rows in PostgreSQL. Clinical search terms are only a
  // candidate filter: the final match must use the viewer's scoped chart.
  db.exec(`CREATE INDEX IF NOT EXISTS patients_code ON patients(lower(ehr_text(data,'$.personalCode')));
    CREATE INDEX IF NOT EXISTS patients_directory ON patients(id COLLATE "C")
      WHERE ehr_text(data,'$.mergedInto') IS NULL`);
  const directoryFields = `id, ehr_text(data,'$.name') AS name, ehr_text(data,'$.initials') AS initials`;
  const byId = db.prepare(`SELECT ${directoryFields} FROM patients WHERE id=? AND ehr_text(data,'$.mergedInto') IS NULL`);
  const byCode = db.prepare(`SELECT ${directoryFields} FROM patients WHERE lower(ehr_text(data,'$.personalCode'))=?
    AND ehr_text(data,'$.mergedInto') IS NULL ORDER BY id COLLATE "C" LIMIT 101`);
  const seededDirectory = patientRecords.map(record => {
    const {id, name, initials, personalCode} = record.patient;
    const terms = searchTerms({...record, legacyCases: legacyCases(id)}).join('\n').toLowerCase();
    return {id, name, initials, personalCode, terms, dob: record.patient.dob, visits: record.encounters.map(item => item.id)};
  });
  const firstPage = db.prepare(`SELECT id,name,initials FROM (
    (SELECT ${directoryFields} FROM patients WHERE ehr_text(data,'$.mergedInto') IS NULL ORDER BY id COLLATE "C" LIMIT $count)
    UNION ALL SELECT * FROM jsonb_to_recordset($seed::jsonb) AS s(id text,name text,initials text)
  ) d ORDER BY id COLLATE "C" LIMIT $size OFFSET $skip`);
  const directoryPage = db.prepare(`SELECT id, name, initials, exact, dob FROM (
      SELECT ${directoryFields}, lower(ehr_text(data,'$.name') COLLATE "pg_c_utf8")=$query AS exact, ehr_text(data,'$.dob') AS dob
      FROM patients p WHERE ehr_text(data,'$.mergedInto') IS NULL AND (
        $term='' OR strpos(lower(p.id),$term)>0 OR strpos(lower(ehr_text(data,'$.name') COLLATE "pg_c_utf8"),$term)>0
        OR strpos(lower(ehr_text(data,'$.personalCode')),$term)>0 OR strpos(lower(ehr_text(data,'$.identityDocument.number')),$term)>0
        OR strpos(ehr_text(data,'$.dob'),$term)>0
        OR ($date AND strpos(substr(ehr_text(data,'$.dob'),9,2) || '.' ||
          substr(ehr_text(data,'$.dob'),6,2) || '.' || left(ehr_text(data,'$.dob'),4),replace($term,'/','.'))>0)
        OR EXISTS (SELECT FROM encounters e WHERE e.patient_id=p.id AND strpos(lower(e.id),$term)>0)
        OR EXISTS (SELECT FROM imaging_reports r WHERE ehr_text(r.data,'$.patientId')=p.id AND strpos(lower(ehr_text(r.data,'$.accession')),$term)>0))
      UNION ALL SELECT id,name,initials,lower(name COLLATE "pg_c_utf8")=$query,dob FROM jsonb_to_recordset($seed::jsonb) AS s(id text,name text,initials text,terms text,dob text)
      WHERE strpos(terms,$term)>0
        OR EXISTS (SELECT FROM encounters e WHERE e.patient_id=s.id AND strpos(lower(e.id),$term)>0)
        OR EXISTS (SELECT FROM imaging_reports r WHERE ehr_text(r.data,'$.patientId')=s.id AND strpos(lower(ehr_text(r.data,'$.accession')),$term)>0)
    ) d WHERE (NOT exact, id COLLATE "C") > ($later::boolean, $after)
    ORDER BY NOT exact, id COLLATE "C" LIMIT 100`);
  const filterDirectory = createDirectoryFilters(db, { fail, searchScope, seededDirectory });
  // Match identity only, never chart terms or visit IDs. Return a bounded page,
  // with contact details available only after selection and access logging.
  const registrationPage = db.prepare(`SELECT id, name, dob FROM (
    SELECT id, ehr_text(data,'$.name') AS name, ehr_text(data,'$.dob') AS dob, ehr_text(data,'$.personalCode') AS code
      FROM patients WHERE ehr_text(data,'$.mergedInto') IS NULL
    UNION ALL SELECT id,name,dob,"personalCode" FROM jsonb_to_recordset($seed::jsonb) AS s(id text,name text,dob text,"personalCode" text)
    ) directory WHERE strpos(lower(name COLLATE "pg_c_utf8"),$term)>0 OR lower(id)=$term OR ($codes AND lower(code)=$term)
    ORDER BY COALESCE($codes AND lower(code)=$term,false) DESC, lower(name COLLATE "pg_c_utf8")=$term DESC, id LIMIT $size OFFSET $skip`);
  async function searchPatients(url, user) {
    if (!user.baseRoles?.length && !directoryAccess(user)) fail(403, 'Your role cannot open patient charts.');
    const query = (url.searchParams.get('q') || '').trim();
    const limit = Number(url.searchParams.get('limit') ?? 25), offset = Number(url.searchParams.get('offset') ?? 0);
    if (query.length > 120 || query.includes('\0') || !Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset + limit + 1) || !Number.isInteger(offset) || offset < 0) fail(400, 'Invalid patient search or page.');
    const field = url.searchParams.get('field');
    if (directoryAccess(user)) {
      if (!query || field !== null) fail(400, 'Invalid patient search or page.');
      const rows = await registrationPage.read({ term: query.toLowerCase(), seed: JSON.stringify(seededDirectory),
        codes: fieldAccessLevel(user, 'personalCode') !== 'none', size: limit + 1, skip: offset });
      return { patients: rows.slice(0, limit), nextOffset: rows.length > limit ? offset + limit : null };
    }
    if (field !== null) return filterDirectory(user, field, query, offset, limit);
    const lower = query.toLowerCase();
    const directoryEntry = ({id,name,initials}) => ({id,name,initials});
    const page = rows => ({ patients: rows.slice(0,limit).map(directoryEntry), nextOffset: rows.length > limit ? offset+limit : null });
    // Exact registration identifiers resolve directly, including on a cold
    // worker. A whole personal code reveals only the directory entry.
    if (query && !/[?*]/.test(query)) {
      const match = seededDirectory.find(p => p.id === query) || (await byId.read(query))[0];
      if (match) return page(offset ? [] : [match]);
      if (/^\d{11}$/.test(query)) {
        const matches = [...seededDirectory.filter(p => p.personalCode === query), ...await byCode.read(lower)];
        if (matches.length) return page(matches.filter(row => {
          if (fieldAccessLevel(user, 'personalCode') !== 'none') return true;
          const snapshot = chartSnapshot(row.id), record = chartRecord(snapshot, row.id);
          return record && !chartRules(user, snapshot, true).readable(record);
        }).slice(offset));
      }
    }
    if (!query) return page(await firstPage.read({count: offset + limit + 1, seed: JSON.stringify(seededDirectory.map(directoryEntry)), size: limit+1, skip: offset}));
    const term = lower.split(/[\s*?]+/).sort((a,b) => b.length-a.length)[0];
    const args = { query: lower, term, date: /[./]/.test(term), seed: JSON.stringify(seededDirectory), later: false, after: '' };
    let skip = offset;
    const matches = [];
    for (;;) {
      const batch = await directoryPage.read(args);
      // Check birth-date matches as a group. Only public directory fields
      // can match without a care relationship or a logged access reason.
      const directoryMatches = new Set(batch.filter(row => patientMatches({ patient: directoryEntry(row), encounters: [] }, query)));
      const byBirth = new Set(batch.filter(row => !directoryMatches.has(row) && row.dob && patientMatches({ patient: row, encounters: [] }, query)));
      const readable = byBirth.size && new Set(searchScope(user, [...byBirth].map(row => row.id))
        .records.filter(record => !record.restricted).map(record => record.patient.id));
      for (const row of batch) {
        if (byBirth.has(row)) {
          if (!readable.has(row.id)) continue;
        } else if (!directoryMatches.has(row)) {
          const snapshot = chartSnapshot(row.id), record = chartRecord(snapshot,row.id);
          if (!record || !chartRules(user,snapshot,true).readable(record)) continue;
          if (!patientMatches(scopeNotes({records:[record],referrals:snapshot.referrals},user).records[0],query)) continue;
        }
        if (skip) { skip--; continue; }
        matches.push(row);
        if (matches.length > limit) return page(matches);
      }
      if (batch.length < 100) return page(matches);
      args.after = batch.at(-1).id;
      args.later = !batch.at(-1).exact;
    }
  }
  // The directory is paged independently of the current census. Keep open
  // work visible even if the patient has no active encounter (e.g. a booking).
  const largeDirectory = db.prepare('SELECT 1 FROM patients ORDER BY rowid LIMIT 1 OFFSET 100');
  const currentWork = [
    ['encounters', "IN ('Active','Planned')"],
    ['referrals', "IN ('Requested','Accepted')"],
    ['appointments', "= 'Booked'"],
    ['calendar_entries', "= 'Waiting'"],
    ['bed_bookings', "= 'Booked'"],
    ['transports', "IN ('Booked','Accepted','Departed')"],
    ['discharge_documents', "= 'Draft'"],
    ['notes', "IN ('Draft','Awaiting signature')"],
    ['orders', "= 'ordered'", "'order:' || ehr_text(data,'$.patientId') || ':' || id"],
    ['imaging_orders', "= 'ordered'", "'event:' || ehr_text(data,'$.patientId') || ':imaging-' || id"],
    ['task_updates', "= 'open'"],
    ['operations', "NOT IN ('Done','Cancelled','Completed')"],
    ['service_orders', "NOT IN ('Done','Cancelled','Declined')"],
  ].map(([table, status, workflow]) => {
    const key = table === 'encounters' ? 'patient_id' : "ehr_text(data,'$.patientId')";
    const condition = "ehr_text(data,'$.status') " + status;
    db.exec(`CREATE INDEX IF NOT EXISTS ${identifier(table + '_current_work')} ON ${identifier(table)}(${key}) WHERE ${condition}`);
    const rows = `SELECT ${key} AS id${workflow ? ', ' + workflow + ' AS workflow' : ''} FROM ${identifier(table)} WHERE ${condition}`;
    // A signed result closes the staff workflow without changing the order.
    return workflow ? `SELECT pending.id FROM (${rows}) pending WHERE NOT EXISTS (
      SELECT FROM staff_updates s WHERE s.id=pending.workflow AND ehr_text(s.data,'$.status') IN ('Released','Cancelled'))` : rows;
  });
  // Completed visits and referrals can still need action after the patient leaves the ward.
  const awaitingReview = "ehr_text(data,'$.status') IN ('Answered','Declined') AND ehr_text(data,'$.acknowledgedAt') IS NULL";
  const dischargedHere = `ehr_text(data,'$.type')='Inpatient' AND ehr_text(data,'$.status')='Completed'
    AND ehr_text(data,'$.dischargedBy') IS NOT NULL`;
  db.exec(`CREATE INDEX IF NOT EXISTS referrals_awaiting_review ON referrals(ehr_text(data,'$.patientId')) WHERE ${awaitingReview};
    CREATE INDEX IF NOT EXISTS encounters_discharged_here ON encounters(patient_id,id) WHERE ${dischargedHere}`);
  const workingPatients = db.prepare(`(SELECT id FROM patients ORDER BY rowid DESC LIMIT 50)
    UNION SELECT patient_id FROM care_assignments
    UNION SELECT ehr_text(data,'$.patientId') FROM referrals WHERE ${awaitingReview}
    UNION SELECT patient_id FROM encounters e WHERE ${dischargedHere} AND NOT EXISTS (
      SELECT FROM discharge_documents d WHERE ehr_text(d.data,'$.patientId')=e.patient_id
        AND ehr_text(d.data,'$.encounterId')=e.id AND ehr_text(d.data,'$.kind')='epicrisis'
        AND ehr_text(d.data,'$.status')='Signed')
    UNION ${currentWork.join(' UNION ')}`);
  function workingIds(requested) {
    return largeDirectory.get() && activeIds(requested);
  }
  function activeIds(requested) {
    return [...new Set([...patientRecords.map(r => r.patient.id), ...workingPatients.all().map(row => row.id).filter(Boolean), ...requested])];
  }
  // Chart IDs are always selected before any clinical data is decoded.
  // Keep the scope synchronous so that another request cannot inherit it.
  function selectedSnapshot(ids) {
    return db.forPatients(ids, () => workspace(2, ids));
  }
  function selectedView(user, ids) {
    return db.forPatients(ids, () => presentedWorkspace(user, undefined, undefined, false, ids));
  }
  function currentSnapshot(requested = []) {
    const ids = workingIds(requested);
    return ids ? selectedSnapshot(ids) : workspace();
  }
  function currentView(user) {
    const ids = workingIds([]);
    return ids ? selectedView(user, ids) : presentedWorkspace(user);
  }
  const nextPatients = db.prepare(`SELECT rowid, id FROM patients WHERE rowid > ?
    AND ehr_text(data,'$.mergedInto') IS NULL ORDER BY rowid LIMIT 128`);
  function* patientBatches() {
    yield patientRecords.map(record => record.patient.id);
    let cursor = 0;
    for (;;) {
      const rows = nextPatients.all(cursor);
      if (!rows.length) return;
      yield rows.map(row => row.id);
      cursor = rows.at(-1).rowid;
    }
  }
  function* chartBatches(user) {
    for (const ids of patientBatches()) yield user ? selectedView(user, ids) : selectedSnapshot(ids);
  }

  // Volume limits apply across the hospital. Bound ordinary visits by the
  // service month, allowing a day either side for timestamps with offsets.
  // serviceRows determines the exact Tallinn day and applies coding overrides.
  db.exec("CREATE INDEX IF NOT EXISTS encounters_start ON encounters(ehr_text(data,'$.start'))");
  const volumeOwners = condition => db.prepare(`SELECT id FROM (
    SELECT patient_id AS id FROM encounters WHERE ${condition}
    UNION SELECT ehr_text(data,'$.patientId') FROM service_rows
  ) candidates WHERE id > $after ORDER BY id LIMIT 128`);
  const visitOwners = volumeOwners(`ehr_text(data,'$.type') <> 'Inpatient'
    AND ehr_text(data,'$.start') >= to_char(($period || '-01')::date - 1,'YYYY-MM-DD')
    AND ehr_text(data,'$.start') < to_char(($period || '-01')::date + interval '1 month 1 day','YYYY-MM-DD')`);
  const bedOwners = volumeOwners(`ehr_text(data,'$.type')='Inpatient'
    AND coalesce(nullif(ehr_text(data,'$.end'),''),'9999') >= to_char(($period || '-01')::date - 1,'YYYY-MM-DD')`);
  function* volumePages(snapshot, kind, period) {
    if (!largeDirectory.get()) { yield snapshot; return; }
    const candidates = kind === 'Visit' ? visitOwners : kind === 'Bed day' ? bedOwners : null;
    const prefix = kind === 'Visit' ? 'visit:' : 'bedday:';
    if (!candidates || snapshot.admin.config.services.some(service => service.kind === kind && !service.source?.startsWith(prefix))) {
      yield* chartBatches();
      return;
    }
    yield snapshot;
    const included = new Set(snapshot.records.map(record => record.patient.id));
    let after = '';
    for (;;) {
      const rows = candidates.all({ period, after });
      const ids = rows.map(row => row.id).filter(id => !included.has(id));
      if (ids.length) yield selectedSnapshot(ids);
      if (rows.length < 128) return;
      after = rows.at(-1).id;
    }
  }

  // An old discharged chart can be referenced by an entity path rather
  // than a patient ID. Resolve the persisted owner under the write lock.
  const ownerTables = ['notes', 'orders', 'medications', 'doses', 'vitals', 'home_medications', 'infusion_events',
    'task_updates', 'care_transitions', 'staff_updates', 'service_orders', 'imaging_orders', 'imaging_reports', 'lab_results', 'referrals',
    'appointments', 'transports', 'discharge_documents', 'work_certificates', 'diagnoses', 'operations', 'consilia', 'patient_forms',
    'nursing_entries', 'medication_entries', 'specialty_records', 'attachments', 'bed_bookings', 'service_rows', 'invoices'];
  const owners = db.prepare(ownerTables.map(table =>
    `SELECT ehr_text(data,'$.patientId') AS id FROM ${identifier(table)} WHERE id=ANY(?1::text[])`).join(' UNION '));
  // Only edits whose entire effect is confined to the persisted owner can
  // take the shared gate. Keep signing and referral transitions exclusive.
  const writeOwners = new Map([
    ['home-medications', 'home_medications'], ['discharge-documents', 'discharge_documents'], ['notes', 'notes'],
  ].map(([area, table]) => [area, db.prepare(`SELECT ehr_text(data,'$.patientId') AS id
    FROM ${identifier(table)} WHERE id=?${area === 'discharge-documents' ? " AND ehr_text(data,'$.status')='Draft'" : ''}`)]));
  async function editOwner(method, route, body) {
    const [, area, id, action, extra] = route.split('/');
    if (!id || extra !== undefined || !writeOwners.has(area)) return;
    const edit = method === 'PUT' && !action;
    const local = area === 'home-medications' ? edit || (method === 'POST' && ['stop','hold','resume','confirm'].includes(action))
      : area === 'discharge-documents' ? edit && body.sign === false
      : method === 'POST' && action === 'addendum';
    if (!local) return;
    const query = writeOwners.get(area);
    const [row] = await query.read(id);
    if (row?.id && (!body.patientId || body.patientId === row.id)) return { query, id, patient: row.id };
  }
  const revisionOwner = db.prepare('SELECT patient_id FROM audit WHERE id=?');
  function mutationIds(route, body) {
    const parts = route.split('/').slice(2);
    const requested = [body?.patientId, body?.targetId, body?.duplicateOf, body?.motherId, body?.sourceId];
    if (route.startsWith('/patients/')) requested.push(parts[0]);
    if (route.startsWith('/billing/debt/')) requested.push(parts[1]);
    if (route.startsWith('/billing/services/') && parts[1]?.includes('|')) requested.push(parts[1].split('|')[0]);
    const revision = /^\/revisions\/REV-(\d+)\//.exec(route);
    if (revision && Number.isSafeInteger(Number(revision[1]))) requested.push(revisionOwner.get(Number(revision[1]))?.patient_id);
    const references = [...parts, ...Object.entries(body || {}).filter(([key]) => key !== 'patientId' && key.endsWith('Id')).map(([, value]) => value)]
      .filter(id => typeof id === 'string' && !id.includes('\0'));
    if (references.length) requested.push(...owners.all(references).map(row => row.id));
    return requested.filter(id => typeof id === 'string' && id && !id.includes('\0'));
  }
  function mutationSnapshot(route, body) {
    if (route === '/reset') return selectedSnapshot([]);
    if (!largeDirectory.get()) return workspace();
    return selectedSnapshot(activeIds(mutationIds(route, body)));
  }
  function presentedWorkspace(user, knownDiagnosisTag, knownStaffTag, compact = false, ids, brief = false, checkOnly = false) {
    user = withProfile(user);
    // The shared workspace is frozen: this person's view is built from copies.
    const source = workspace(2, ids, null, brief), denied = deniedNotes(source, user);
    const base = scopeNotes(source, user, denied);
    // Validate the entire visible note audience, including paged notes, without
    // assembling or resending the staff directory, worklists or chart bodies.
    if (checkOnly) {
      const { readable } = chartRules(user, base);
      return { currentUser: { id: user.id }, records: base.records.map(record => {
        const patient = { id: record.patient.id };
        return readable(record) ? { patient, noteIds: record.notes.map(note => note.id) } : { patient, restricted: true };
      }) };
    }
    // Take the revision before fetching directory inputs. A concurrent role
    // change must not label a cached directory with a newer revision.
    const key = workspaceVersion() + ':' + clock.current().version + ':' + Math.floor(Date.parse(getDemoNow()) / 60000);
    return (ids ? displaySelected : displayDemo).build(ids, () =>
      presentClinicalWorkspace(user, knownDiagnosisTag, knownStaffTag, compact, ids, source, denied, base, key));
  }
  function presentClinicalWorkspace(user, knownDiagnosisTag, knownStaffTag, compact, ids, source, denied, base, key) {
    const staffData = cachedDirectory?.key === key ? cachedDirectory : {
      key, version: randomBytes(12).toString('hex'),
      directory: new Map(allStaff().map(person => [person.id, person])),
    };
    if (!db.isTransaction) cachedDirectory = staffData;
    const { directory, version } = staffData;
    const staffTag = version + '-' + user.id;
    const leadership = source.teamwork.some(row => row.kind === 'leadership' && !row.wardId);
    const standing = isAdmin(user) && leadership && knownStaffTag !== staffTag
      ? new Map(db.prepare('SELECT user_id,data FROM staff_access').all().map(row => [row.user_id, JSON.parse(row.data)])) : null;
    const people = knownStaffTag === staffTag ? {} : {
      demoUsers: Array.from(directory.values(), person => {
        const profile = person.id === user.id ? person : withoutPersonal(person,user);
        if (!standing) return profile;
        const standingHeadOf = storedAccessOf(staffById.get(person.id),standing.get(person.id) || {}).headOf;
        return standingHeadOf === person.headOf ? profile : { ...profile, standingHeadOf };
      }),
    };
    // A note audience or field policy can give the viewer a different history.
    // Reuse only results for the same immutable snapshot.
    const previousCare = careHistory.get(base) ?? previousCareUsers(base, Boolean(ids));
    if (base === source) careHistory.set(base, previousCare);
    // Unreadable charts retain directory identification; clinical content and bed mappings stay on the server.
    const { readable, accessGiven } = chartRules(user, base), hidden = new Set(base.records.filter(record => !readable(record)).map(record => record.patient.id));
    // An unrelated row from a shared feed is outside this view too. Never
    // treat absence from the restricted set as permission to disclose it.
    const included = ids && new Set(base.records.map(record => record.patient.id));
    const outsideView = id => hidden.has(id) || (included && id && !included.has(id));
    const waitingByWard = new Map();
    const wardRecords = base.records.filter(record => record.patient.location?.setting === 'Inpatient').map(record => {
      if (canReadWardPatient(user, record) && !hidden.has(record.patient.id)) return { patient: record.patient, encounters: record.encounters, restricted: false, wardRestricted: false };
      const location = record.patient.location;
      const ward = recordWard(record);
      if (!location.bed) waitingByWard.set(ward, (waitingByWard.get(ward) || 0) + 1);
      return { patient: { id: `occupied-${ward}-${location.bed || `waiting-${waitingByWard.get(ward)}`}`, name: 'Occupied', initials: '', location: { setting: 'Inpatient', ward: location.ward, bed: location.bed } }, encounters: [], restricted: true, wardRestricted: true };
    }).sort((a, b) => String(a.patient.location.ward).localeCompare(String(b.patient.location.ward), 'en') || String(a.patient.location.bed || '').localeCompare(String(b.patient.location.bed || ''), 'en', { numeric: true }) || a.patient.id.localeCompare(b.patient.id, 'en', { numeric: true }));
    const incomingTransfers = [];
    for (const plan of beds.plans()) {
      if (!plan.transfer) continue;
      const record = chartRecord(base, plan.patientId), target = departments.flatMap(unit => unit.wards).find(ward => ward.label === plan.transfer.ward);
      if (!target || !canReadWard(user, target.id) || !record || record.patient.location?.ward !== plan.transfer.from ||
          !record.encounters.some(stay => stay.id === plan.encounterId && stay.type === 'Inpatient' && stay.status === 'Active')) continue;
      incomingTransfers.push({ wardId: target.id, at: plan.transfer.at, ...(!hidden.has(plan.patientId) ? { name: record.patient.name, patientId: plan.patientId } : {}) });
    }
    const wardBookings = beds.bookings().map(booking => {
      const wardId = departments.flatMap(department => department.wards).find(ward => ward.label === booking.ward)?.id;
      // Whoever made a booking keeps seeing it in another ward, as long as they can read the chart.
      if ((canReadWard(user, wardId) || booking.bookedById === user.id) && !outsideView(booking.patientId)) return booking;
      // SIM17: a bed manager (head nurse) sees who her department's bookings are for, without reading the charts.
      if (allows(user, 'manageBeds') && canManageBeds(user, departments.find(department => department.wards.some(ward => ward.id === wardId))?.id)) return booking;
      const id = `occupied-booking-${wardId}-${booking.bed}-${booking.from}`;
      return { id, patientId: id, patientName: 'Occupied', ...(booking.expectedAt && canReadWard(user, wardId) ? { expectedAt: booking.expectedAt } : {}), ward: booking.ward, bed: booking.bed, from: booking.from, to: booking.to, nights: booking.nights, status: booking.status, anonymous: true };
    });
    // Browser clients can restore the same empty lists from a shared set of field names.
    const emptyLists = new Set();
    const edOccupancy = Array.from(maskedEmergency(base.records, user, hidden), item => item.row)
      .sort((a, b) => a.ref.localeCompare(b.ref));
    const snapshot = { ...base, wardRecords, wardBookings, incomingTransfers, edOccupancy, records: base.records.map(record => {
      const { id, name, initials, unknown, mergedInto } = record.patient;
      const previousCareUserIds = previousCare.get(id) || [];
      if (!hidden.has(id)) return { ...record, previousCareUserIds, wardRestricted: !canReadWardPatient(user, record) };
      // Keep directory identifiers and empty lists. Never copy a hidden chart's location.
      const withheld = { patient: { id, ...(user.baseRoles?.length ? { name, initials, unknown, mergedInto } : {}), allergies: [], conditions: [], observationTimes: [], location: {} },
        restricted: true, wardRestricted: true, previousCareUserIds: previousCareUserIds.filter(person => person === user.id) };
      for (const key of Object.keys(record)) if (Array.isArray(record[key])) {
        if (compact) emptyLists.add(key);
        else withheld[key] = [];
      }
      return withheld;
    }) };
    for (const key of ['orders', 'eventUpdates', 'staffUpdates', 'tasks', 'referrals']) snapshot[key] = snapshot[key].filter(item => !outsideView(item.patientId));
    const feeds = departmentRows.get(source);
    const images = feeds && user.role !== 'radiologist' && !isRadiographer(user) ? feeds.reports : radiology.payload(user);
    const departmental = Object.fromEntries(Object.entries({ ...labResults.payload(user, feeds?.panels), ...images }).map(([key, rows]) => [key, rows.filter(item => !outsideView(item.patientId))]));
    // Outside subscriptions change independently of the cached clinical workspace.
    const outsideIds = allows(user, 'exchangeData') ? sync.outsidePatientIds() : null;
    snapshot.records = snapshot.records.map(record => {
      if (record.restricted) return record;
      return presentRecord(record, snapshot, user, accessGiven, outsideIds, person => directory.get(person.id));
    });
    // Round 2 workstreams add their own patient rows; drop those of charts the person may not read, at any depth.
    const scrub = value => Array.isArray(value) ? value.filter(item => !outsideView(item?.patientId)).map(scrub) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrub(item)])) : value;
    // Reference releases and their historical entries contain no patient data. Strip unchanged rows before the deep clinical scoping passes.
    const diagnosisCodesTag = `${diagnosisCatalogueEpoch}:${snapshot.admin.config.versions.diagnosisCodes}`;
    snapshot.admin = { ...admin.payload(snapshot.admin, user), diagnosisCodesTag };
    if (knownDiagnosisTag === diagnosisCodesTag) { const { diagnosisCodes, ...config } = snapshot.admin.config; snapshot.admin = { ...snapshot.admin, config }; }
    for (const key of ['nursing', 'specialties', 'billing', 'infectionOncology', 'medication', 'admin', 'careTransitions', 'orIcu', 'outpatient']) snapshot[key] = scrub(snapshot[key]);
    if (!allows(user, 'book')) snapshot.outpatient.waiting = [];
    // Booking staff need occupied slots and versions to move or cancel them. Do not send the
    // patient, reason, referral, encounter, or annotations for charts outside their care.
    if (allows(user, 'book')) {
      snapshot.outpatient.appointments = base.outpatient.appointments.map(item => {
        if (!outsideView(item.patientId)) return item;
        const { id, templateId, userId, room, start, end, status, version } = item;
        return { id, templateId, userId, room, start, end, status, version, anonymous: true };
      });
    }
    if (!user.baseRoles?.length) snapshot.records = [];
    else if (emptyLists.size) snapshot.restrictedLists = [...emptyLists];
    const staffWork = teamwork.payload(user, snapshot.records);
    if (snapshot.referrals.some(item => item.routing && openConsultation(item) && (isAllocator(item,user) || isReferralRecipient(item,user)))) {
      staffWork.consultationLoad = {};
      for (const item of source.referrals) if (item.routing && !item.routing.shared && openConsultation(item)) {
        for (const id of item.routing.recipientIds) {
          const counts = staffWork.consultationLoad[id] ||= { open:0, urgent:0 };
          counts.open++;
          if (item.priority === 'Urgent') counts.urgent++;
        }
      }
    }
    const clinical = scrub({ teamwork: staffWork, ...patientCase.payload(user), billing: billing.payload(snapshot.billing, user), ...interop.payload(user), ...orderBook.payload(user, base) });
    // SIM16 decision 9: work counted per person goes only to the laboratory lead; every reader still sees who did each step.
    const labWorkload = user.role === 'laboratory' && canManageLabCatalogues(user) ? { labWorkload: worksheetAnalytics(getStaffItems({ role: 'laboratory', records: snapshot.records, orders: snapshot.orders, staffUpdates: snapshot.staffUpdates }), departmental.labResults || []).byPerson } : {};
    const visible = scopeNoteValues({ ...snapshot, now: getDemoNow(), clock: clock.current(), currentUser: user, environment: ops.environment, staffTag, ...people, settings: settings(), voiceModel: ai.voiceModel(), ...(isAdmin(user) ? { aiKeySet: ai.keySet() } : {}), roles: security.roles(), session: { idleMinutes: idleMinutesOf(user) }, ...departmental, ...labWorkload, ...clinical, careTransitions: { ...scrub(snapshot.careTransitions), flow: careTransitions.flow(snapshot, user) }, admin: snapshot.admin, ...scrub(beds.payload()) }, user, denied);
    visible.catalogueSelections = linkedCatalogues(visible);
    return visible;
  }
  function orderById(snapshot, id) {
    const order = snapshot.orders.find(order => order.id === id);
    if (!order) fail(404, 'The lab order was not found.');
    return order;
  }
  function currentWorkflow(snapshot, order) {
    return getStaffItems({ role: 'laboratory', ...snapshot }).find(item => item.orderId === order.id && item.patientId === order.patientId);
  }
  // A lab order placed without a visit is billed with the visit open when its specimen is taken. With none open,
  // a lab-only visit under the ordering doctor is opened and closed at once, so no collected test goes unbilled.
  function linkOrder(order, snapshot, user, at) {
    if (order.encounterId !== null) return [];
    const record = snapshot.records.find(item => item.patient.id === order.patientId);
    let encounter = activeEncounter(record);
    const changes = [];
    if (!encounter) {
      encounter = { id: `ENC-${String(nextId('encounter')).padStart(6, '0')}`, patientId: record.patient.id, label: 'Laboratory visit', type: 'Outpatient', status: 'Completed', start: at, end: at, reason: 'Specimen collection', location: 'Laboratory', responsibleUserId: order.requesterId ?? null, responsible: order.requester ?? null, unit: order.requesterUnit || '', dischargeDestination: 'Home', openedBy: user.name, labOnly: true };
      adt.storeEncounter(record.patient.id, encounter);
      changes.push(change('encounter.lab-visit', 'encounter', encounter.id, record.patient.id, null, encounter));
    }
    const linked = { ...order, encounterId: encounter.id };
    saveOrder.run(JSON.stringify(linked), order.id);
    changes.push(change('order.linked', 'order', order.id, order.patientId, order, linked));
    return changes;
  }
  function researchFunding(record, studyId, user) {
    if (studyId === undefined || studyId === null || studyId === '') return {};
    const definition = typeof studyId === 'string' && clinicalStudy(studyId), today = tallinnDate(currentTime());
    const enrolment = definition && record.specialties?.find(item => item.kind === 'studyEnrolment' && item.status === 'Enrolled' && item.values.studyId === definition.id && item.values.consentDate <= today);
    if (!definition || !enrolment || today < definition.from || today > definition.to) fail(400, 'Choose an active consented study enrolment for this patient.');
    if (!['doctor', 'resident'].includes(user.role) || !(isAdmin(user) || definition.investigatorId === user.id || definition.teamIds.includes(user.id))) fail(403, 'Only the study clinical team or an administrator assigns sponsor funding.');
    return { studyId: definition.id, studySponsor: definition.sponsor, sponsorPayerId: definition.payerId };
  }
  function orderDraft(body, id, series = false) {
    fields(body, ['patientId', 'panelId', 'testIds', 'timing', 'scheduledAt', 'priority', 'urgentTestIds', 'repeat', 'encounterId', 'surgicalSpecimen', 'studyId', 'indication', 'material', 'sets', 'pointOfCare']);
    if (body.patientId !== id) fail(400, 'The order patient cannot be changed.');
    const command = { panelId: body.panelId, testIds: body.testIds, timing: body.timing, scheduledAt: body.scheduledAt, priority: body.priority, urgentTestIds: body.urgentTestIds, repeat: body.repeat, surgicalSpecimen: body.surgicalSpecimen, indication: body.indication, material: body.material, sets: body.sets, pointOfCare: body.pointOfCare };
    const result = series ? draftOrderSeries(command, id) : draftOrder(command, id);
    const draft = series ? result[0] : result;
    // Catalogue previews and old records can lack material. A new or edited syringe cannot.
    if (draft.testIds.some(test => isGasOrder([test])) && (!isGasOrder(draft.testIds) || !draft.material))
      fail(400, 'Choose arterial, venous or capillary blood for the blood gas.');
    return result;
  }
  function medicationFor(snapshot, patientId, id) {
    return snapshot.records.find(record => record.patient.id === patientId)?.medications.find(item => item.id === id) || null;
  }
  function homeMedicationFor(snapshot, patientId, id) {
    return snapshot.records.find(record => record.patient.id === patientId)?.homeMedications.find(item => item.id === id) || null;
  }
  function validDraft(body, record, options) {
    // SIM17: prescriptions without times (order sets, API callers) default to the department's round times like the form.
    try { return draftPrescription(body, record, { ...options, rounds: roundTimes(medicationChart.data().config, record) }); }
    catch (error) { fail(error.code ? 409 : 400, error.message, error.code ? { code: error.code } : {}); }
  }
  function prescriptionEncounter(record, requested, replacing) {
    if (replacing) {
      const original = replacing.encounterId ?? encounterFor(record);
      if (requested !== undefined && requested !== original) fail(400, 'A change keeps the prescription encounter.');
      return original;
    }
    if (requested === undefined) return encounterFor(record);
    const encounter = record.encounters.find(item => item.id === requested && ['Active', 'Scheduled'].includes(item.status));
    if (!encounter) fail(400, 'Choose an active or scheduled encounter of this patient.');
    return encounter.id;
  }
  function prescription(body, record, user, replacing) {
    if (!canPrescribe(user)) fail(403, 'Only doctors prescribe medicines.');
    const encounterId = prescriptionEncounter(record, body.encounterId, replacing);
    const { startAt, endAt, ...details } = validDraft(body, record, { replacing });
    // Start on the minute, so a dose due this minute is planned on the new prescription, unless the one it replaces already plans it.
    const now = currentTime(), minute = new Date(Math.floor(Date.parse(now) / 60000) * 60000).toISOString();
    const start = startAt || (replacing && plannedDoses(replacing, tallinnDate(minute), 1).some(dose => Date.parse(dose.plannedAt) === Date.parse(minute)) ? now : minute);
    return medicationChart.decorate({ ...details, id: `RX-${String(nextId('medication')).padStart(6, '0')}`, encounterId, start, ...(endAt ? { end: endAt } : {}), status: startAt ? 'Scheduled' : 'Active', authorId: user.id, author: user.name, ...(replacing ? { replaces: replacing.id } : {}) }, record, replacing, user);
  }
  // A home medication entry. Nurses record what the patient takes; a new prescription needs a prescriber.
  function restartDetails(input, current) {
    if (input.from === undefined && input.fromTime === undefined) return {};
    if (!input.from) fail(400, 'Choose a valid first day.');
    try {
      const { from, fromTime } = homeDetails({ from: input.from, fromTime: input.fromTime, until: current.until });
      return { from, fromTime };
    } catch (error) { fail(400, error.message); }
  }
  function homeEntry(body, record, user, replacing) {
    if (!canRecordHomeMedication(user)) fail(403, 'Students cannot change the home medication list.');
    if (body.source === 'New prescription' && !canPrescribe(user)) fail(403, 'Only doctors prescribe medicines.');
    const { drugId, name, form, dose, route, frequency, minimumIntervalHours, maximumDailyMg, maximumDoses, indication, source, allergyOverride, timing, from, fromTime, until, givenElsewhere, lastTaken } = validDraft(body, record, { replacing, home: true });
    const time = currentTime();
    // An entry typed outside the formulary becomes a formulary entry when changed to the listed medicine.
    const { nonFormulary, category, ...kept } = replacing || {};
    return { version: 1, ...(replacing ? (replacing.drugId ? replacing : kept) : { id: `HOME-${String(nextId('home')).padStart(6, '0')}`, status: 'Taking', recordedAt: time, recordedBy: user.name, authorId: user.id }), patientId: record.patient.id, drugId, name, form, dose, route, frequency, minimumIntervalHours, maximumDailyMg, maximumDoses, indication, source, allergyOverride, timing, from, fromTime, until, givenElsewhere, lastTaken, ...(replacing ? { changeReason: text(body.changeReason, 'Change reason', 200), updatedAt: time, updatedBy: user.name } : {}) };
  }
  function currentEntity(snapshot, entry) {
    if (entry.entityType === 'medication') return medicationFor(snapshot, entry.patientId, entry.entityId);
    if (entry.entityType === 'homeMedication') return homeMedicationFor(snapshot, entry.patientId, entry.entityId);
    if (entry.entityType === 'infusion') return snapshot.records.find(record => record.patient.id === entry.patientId)?.infusionEvents.find(item => item.id === entry.entityId) || null;
    if (entry.entityType === 'vitals') return snapshot.records.find(record => record.patient.id === entry.patientId)?.vitals.find(item => item.id === entry.entityId) || null;
    if (entry.entityType === 'encounter') return snapshot.records.find(record => record.patient.id === entry.patientId)?.encounters.find(item => item.id === entry.entityId) || null;
    if (entry.entityType === 'note') return snapshot.records.flatMap(record => record.notes).find(note => note.id === entry.entityId && note.patientId === entry.patientId) || null;
    if (entry.entityType === 'order') return snapshot.orders.find(order => order.id === entry.entityId && order.patientId === entry.patientId) || null;
    if (entry.entityType === 'procedure') {
      const record = patient(entry.patientId);
      return snapshot.eventUpdates.find(update => update.patientId === entry.patientId && update.eventId === entry.entityId) || updateCareEvent(record, entry.entityId, {});
    }
    if (entry.entityType === 'weightKg') return manualWeights.get(snapshot.records.find(record => record.patient.id === entry.patientId));
    if (combinedAllergyRevision(entry)) return allergyState(snapshot.records.find(record => record.patient.id === entry.patientId).patient);
    if (patientDetailTypes.includes(entry.entityType)) return snapshot.records.find(record => record.patient.id === entry.patientId)?.patient[entry.entityType] ?? null;
    if (entry.entityType === 'workflow') {
      const item = getStaffItems({ role: entry.workflowRole || entry.role, ...snapshot }).find(item => item.id === entry.entityId && item.patientId === entry.patientId);
      if (!item) return null;
      return { status: item.status, ...(item.performingLabId ? { performingLabId: item.performingLabId } : {}), orderId: item.orderId || null, order: item.orderId ? snapshot.orders.find(order => order.id === item.orderId && order.patientId === item.patientId) : null };
    }
    return null;
  }
  // The SQL result is newest first. Index it once for all reversal checks
  // on a history page, including revisions shared by both allergy fields.
  const revisionKey = entry => allergyFields.includes(entry.entityType) ? 'allergies' : JSON.stringify([entry.entityType, entry.entityId]);
  // A mistaken allocation can be corrected while its own cleaning flag is
  // still current. Never undo another team's subsequent bed decision.
  const latestBedRevision = db.prepare("SELECT id, data FROM audit WHERE patient_id=? AND ehr_text(data,'$.entityType')='bed' AND ehr_text(data,'$.entityId')=? ORDER BY id DESC LIMIT 1");
  function reversibleCleaning(entry, snapshot) {
    const release = entry.bedRelease;
    if (!release || snapshot.bedStatuses[release.bedId] !== 'Cleaning') return null;
    const latest = latestBedRevision.get(release.wardId, release.bedId);
    if (!latest || JSON.parse(latest.data).bedReleaseId !== release.id) return null;
    return { ...release, revision: `REV-${String(latest.id).padStart(6, '0')}` };
  }
  function revisionHistory(patientId) {
    const rows = readAudit.all(patientId), latest = new Map();
    let reset;
    const entries = rows.map(row => {
      const entry = { id: `REV-${String(row.id).padStart(6, '0')}`, ...JSON.parse(row.data) };
      if (!reset && entry.action === 'workspace.reset') reset = row;
      const key = revisionKey(entry);
      if (!latest.has(key)) latest.set(key, row);
      return entry;
    });
    return { rows, entries, reset, latest };
  }
  function reversal(entry, snapshot, role, user, history) {
    if (!canUseWorkspace(user, role)) fail(403, 'Your staff role cannot use this workspace.');
    roleRequired(role, entry.entityType === 'workflow' ? entry.role : 'clinician');
    if (entry.entityType === 'note' && documentAccessLevel(user, (entry.after || entry.before)?.kind) !== 'write') fail(403, 'Your role cannot change this document type.');
    if (entry.entityType === 'vitals' && !allows(user, 'recordVitals')) fail(403, 'Your role cannot record observations.');
    if (entry.entityType === 'order' && !allows(user, 'orderLab')) fail(403, 'Your role cannot order laboratory tests.');
    if (patientDetailTypes.includes(entry.entityType) && !allows(user, 'editPatient')) fail(403, 'Your role cannot edit patient details.');
    if (entry.entityType === 'vitals' && Object.hasOwn((entry.after || entry.before)?.values || {}, 'weight')) checkFieldChange(user, 'weightKg');
    if (patientDetailTypes.includes(entry.entityType)) checkFieldChange(user, entry.entityType, entry.after, entry.before);
    if (entry.entityType === 'careProfile' && !canDocumentTheatre(user)) fail(403, 'Only doctors, residents and nurses change care profiles.');
    if (entry.entityType === 'observationTargets' && !allows(user, 'prescribe')) fail(403, 'Only doctors and residents set observation targets.');
    if (['dose', 'infusion'].includes(entry.entityType) && !canAdminister(user)) fail(403, 'Your staff role cannot record medication administration.');
    if (entry.entityType === 'diagnosis') return diagnoses.reversal(entry, snapshot, user, history?.rows ?? readAudit.all(entry.patientId));
    if (entry.action === 'patient.merged') return emergency.unmergeCheck(entry, user);
    if (!['note', 'order', 'procedure', 'workflow', 'medication', 'homeMedication', 'infusion', 'vitals', 'encounter', ...patientDetailTypes].includes(entry.entityType)) fail(409, 'This revision cannot be reversed.');
    if (entry.entityType === 'medication' && !canPrescribe(user)) fail(403, 'Only doctors prescribe medicines.');
    if (entry.entityType === 'homeMedication' && !(entry.after?.source === 'New prescription' || entry.before?.source === 'New prescription' ? canPrescribe(user) : canRecordHomeMedication(user))) fail(403, 'Only doctors prescribe medicines.');
    if (entry.entityType === 'note' && !ownsNote(currentEntity(snapshot, entry) || {}, user)) fail(403, 'Only the note author can revise this note.');
    if (entry.action === 'note.moved') fail(409, 'A moved entry is corrected by moving it again.');
    if (entry.entityType === 'note' && entry.before?.pendingReferralId && !entry.after?.pendingReferralId) fail(409, 'A note that answered a referral cannot be reversed here.');
    const revisions = history ?? revisionHistory(entry.patientId);
    const { reset } = revisions;
    if (reset && Number(reset.id) > Number(entry.id.slice(4))) fail(409, 'This revision belongs to an earlier demo workspace.');
    const latest = revisions.latest.get(revisionKey(entry));
    if (!latest || `REV-${String(latest.id).padStart(6, '0')}` !== entry.id) fail(409, 'This item has a newer revision. Review the latest change instead.');
    const current = currentEntity(snapshot, entry);
    const saved = entry.entityType === 'homeMedication' && entry.after ? { version: 1, ...entry.after } : entry.after;
    if (!current || !isDeepStrictEqual(current, saved)) fail(409, 'The saved item has changed since this revision.');
    if (entry.entityType === 'encounter') return { current, linked: null, ...adt.reversal(entry, current, snapshot, user) };
    let restored = entry.before, linked = null;
    if (patientDetailTypes.includes(entry.entityType)) {
      if (!restored) fail(409, 'The earlier patient details are unavailable.');
      if (entry.entityType === 'location') {
        const release = reversibleCleaning(entry, snapshot);
        const bedStatuses = release ? { ...snapshot.bedStatuses, [release.bedId]: 'Available' } : snapshot.bedStatuses;
        locationValue(restored, snapshot.records.find(record => record.patient.id === entry.patientId), { ...snapshot, bedStatuses });
      }
    } else if (entry.entityType === 'vitals') {
      if (current.status === 'Entered in error') fail(409, 'These observations are already marked as entered in error.');
      restored = { ...current, status: 'Entered in error' };
    } else if (entry.entityType === 'infusion') {
      // Entries build on each other, so only the latest valid entry of an infusion can be undone.
      if (current.status === 'Entered in error') fail(409, 'This infusion entry is already marked as entered in error.');
      const latest = snapshot.records.find(record => record.patient.id === entry.patientId).infusionEvents.filter(item => item.medicationId === current.medicationId && item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.id.localeCompare(b.id)).at(-1);
      if (latest?.id !== current.id) fail(409, 'Undo the later entries of this infusion first.');
      restored = { ...current, status: 'Entered in error' };
    } else if (entry.entityType === 'homeMedication') {
      if (current.status === 'Entered in error') fail(409, 'This home medication entry is already marked as entered in error.');
      restored = restored ? { ...restored, patientId: entry.patientId } : { ...current, status: 'Entered in error' };
      const others = snapshot.records.find(record => record.patient.id === entry.patientId).homeMedications.filter(item => item.id !== current.id);
      if (restored.status === 'Taking' && others.some(item => item.status === 'Taking' && item.name.toLowerCase() === restored.name.toLowerCase() && !homeSequential(item, restored))) fail(409, `${restored.name} is already on the home medication list.`);
    } else if (entry.entityType === 'medication') {
      if (['Replaced', 'Entered in error'].includes(current.status) || restored?.status === 'Replaced') fail(409, current.status === 'Entered in error' ? 'A prescription entered in error stays closed. Prescribe again if needed.' : 'Reverse the replacement prescription to undo this change.');
      if (!restored) {
        // Undoing a new prescription marks it entered in error; undoing a change also reactivates the prescription it replaced.
        restored = { ...current, status: 'Entered in error' };
        if (current.replaces) {
          const previous = medicationFor(snapshot, entry.patientId, current.replaces);
          const replacedEntry = revisions.entries.find(value => value.entityType === 'medication' && value.entityId === current.replaces && value.action === 'medication.replaced');
          if (!previous || !replacedEntry || !isDeepStrictEqual(previous, replacedEntry.after)) fail(409, 'The replaced prescription has changed since this change.');
          linked = { current: previous, restored: { ...replacedEntry.before, patientId: entry.patientId } };
        }
      } else {
        restored = { ...restored, patientId: entry.patientId };
        const others = snapshot.records.find(record => record.patient.id === entry.patientId).medications.filter(item => item.id !== current.id);
        if (isCurrentMedication(restored) && others.some(item => isCurrentMedication(item) && item.name === restored.name)) fail(409, `${restored.name} is already prescribed. Stop it before restoring this prescription.`);
      }
    } else if (entry.entityType === 'note') {
      restored = restored ? { ...restored, version: current.version + 1, updatedAt: null } : { ...current, status: 'Voided', editable: false, version: current.version + 1, updatedAt: null };
      if (restored.signedById && entry.action !== 'note.signed') {
        const { signedById, signedBy, signedAt, ...unsigned } = restored;
        restored = { ...unsigned, status: 'Awaiting signature' };
      }
    } else if (entry.entityType === 'order') {
      restored = restored || { ...current, status: 'cancelled' };
      const workflow = currentWorkflow(snapshot, current);
      if (current.status === 'ordered' && workflow?.status !== 'Awaiting collection') fail(409, 'An order already being processed cannot be reversed here.');
      if (entry.workflowBefore && entry.workflowBefore !== 'Awaiting collection') fail(409, 'This cancellation followed specimen processing and cannot be reversed.');
      if (restored.status === 'ordered') {
        confirmOrder(draftOrder(restored), snapshot.orders.filter(order => order.id !== current.id));
      }
    } else if (entry.entityType === 'procedure') {
      restored = updateCareEvent(patient(entry.patientId), entry.entityId, restored || {});
    } else {
      if (!restored) fail(409, 'The earlier workflow state is unavailable.');
      if (current.orderId) {
        if (current.status === 'Released' || restored.status === 'Released') fail(409, 'Released specimen workflows cannot be reversed.');
        if (current.status === 'Cancelled' && restored.status !== 'Awaiting collection') fail(409, 'Cancellation after specimen processing cannot be reversed.');
        if (!current.order || !restored.order) fail(409, 'The linked order is unavailable.');
        if (restored.order.status === 'ordered') confirmOrder(draftOrder(restored.order), snapshot.orders.filter(order => order.id !== current.orderId));
      } else if (['Released', 'Cancelled'].includes(current.status) || ['Released', 'Cancelled'].includes(restored.status)) fail(409, 'Closed departmental records cannot be reopened here.');
    }
    return { current, restored, linked };
  }
  function updateTask(task, user, status, body) {
    if (task.assignedTo !== user.id) fail(403, 'Only the assigned staff member can update this work item.');
    if (task.operationAlert && (task.status === 'Cancelled' || (status === 'open' && ['anaesthetist', 'call', 'plan'].includes(task.operationAlert)))) fail(409, 'This theatre notification cannot be reopened.');
    if (task.cancelReason === 'Patient died') fail(409, 'This work item was cancelled after the patient died.');
    if (task.cancelReason === 'Laboratory result amended') fail(409, 'This work item was withdrawn after the laboratory result was amended.');
    // Medication work items (pharmacist reviews, omitted doses, dose reviews) are closed by their owner too.
    const allowedKinds = user.role === 'physiotherapist' ? ['physiotherapy'] : ['doctor', 'resident', 'student', 'radiologist'].includes(user.role) ? ['review', 'consultation', 'deterioration', 'medication'] : user.role === 'nurse' ? ['deterioration', 'nursing', 'medication'] : user.role === 'pharmacist' ? ['medication'] : [];
    // SIM16: an alert-organism item also goes to the patient's nurse and the infection control nurse, who close it themselves.
    if (!allowedKinds.includes(task.kind) && !task.id.startsWith('TASK-ALERT-')) fail(403, 'Your staff role cannot update this work item.');
    if (!Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) fail(400, 'Include the work item version being updated.');
    if (body.expectedVersion !== task.version) fail(409, 'This work item changed in another session. Review its current status.', { code: 'version_conflict', current: task });
    if (task.status === status) fail(409, 'This work item already has that status.');
    if (status === 'done' && taskNeedsOutcome(task) && !String(body.outcome ?? '').trim()) fail(400, 'Record the outcome of this high-priority task.');
    const { outcome: _previous, ...rest } = task;
    const after = { ...rest, status, version: task.version + 1, updatedAt: currentTime(), ...(status === 'done' && body.outcome !== undefined ? { outcome: text(body.outcome, 'Outcome', 300, true) } : {}) };
    saveTask.run(task.id, JSON.stringify(after));
    // SIM12 4I9: the person who assigned the work (e.g. a consultation) hears that it is done.
    if (status === 'done' && task.assignedById && task.assignedById !== user.id) teamwork.notice(task.assignedById, 'A task you assigned was completed', task.id);
    return change(status === 'done' ? 'task.completed' : 'task.reopened', 'task', task.id, task.patientId, task, after);
  }
  function mutate(method, route, body, role, user, prepared, context) {
    // Only the specific operations in the support allowlist can call shared
    // workflow handlers. The client cannot choose a broader workspace.
    if (user.supportRole) {
      if (!supportRoute(user, method, route)) fail(403, 'Your staff role cannot use this workspace.');
    } else if (user.careAssistant && !isAdmin(user) && !careAssistantRoute(method, route)) fail(403, 'A care assistant records observations, basic care and fluids only.');
    else if (route !== '/reset' && !route.startsWith('/admin/') && !(method === 'PUT' && /^\/wards\/[^/]+\/allocation$/.test(route) && isAdmin(user)) && !(method === 'POST' && route === '/study-hours' && isAdmin(user)) && !canUseWorkspace(user, role)) fail(403, 'Your staff role cannot use this workspace.');
    const accessGrant = route.match(/^\/patients\/([^/]+)\/access-grants$/);
    if (method === 'POST' && accessGrant) {
      fields(body, ['userId', 'durationHours', 'reason']);
      if (!allows(user, 'grantAccess') || !canRead(user, accessGrant[1])) fail(403, 'Only a treating doctor or resident grants temporary chart access.');
      const candidate = staffById.get(body.userId);
      const recipient = candidate && candidate.id !== user.id && withProfile(candidate);
      if (!recipient?.baseRoles.length) fail(400, 'Choose another clinical colleague.');
      const granted = accessLog.grant(accessGrant[1], body, user, recipient, prepared ?? chartSnapshot(accessGrant[1]));
      return change('access.granted', 'accessGrant', granted.id, accessGrant[1], null, granted.after);
    }
    const snapshot = prepared ?? mutationSnapshot(route, body);
    const mayReadNote = note => noteReadable(note, user) && !deniedNotes(snapshot, user).has(note.id);
    const adminChange = admin.mutate(method, route, body, role, user, snapshot) || billing.mutate(method, route, body, role, user, snapshot);
    if (adminChange) return adminChange;
    const allocation = route.match(/^\/wards\/([^/]+)\/allocation$/);
    if (method === 'PUT' && allocation) return capacity.update(allocation[1], body, user, snapshot);
    beds.check(method, route, body, snapshot, user);
    const orderChange = orderBook.mutate(method, route, body, role, user, snapshot) || beds.mutate(method, route, body, role, user, snapshot);
    if (orderChange) return orderChange;
    const transitionChange = careTransitions.mutate(method, route, body, role, user, snapshot);
    if (transitionChange) return transitionChange;
    const referralChange = referrals.mutate(method, route, body, role, user, snapshot);
    if (referralChange) return referralChange;
    const emergencyChange = emergency.mutate(method, route, body, role, user, snapshot);
    if (emergencyChange) return emergencyChange;
    // The responsible doctor and the patient's nurse of a stay (SIM12 4L2: the nurse sets up isolation).
    const treatingTeam = (patientId, encounterId) => {
      const record = snapshot.records.find(item => item.patient.id === patientId), encounter = record?.encounters.find(item => item.id === encounterId);
      return [encounter?.responsibleUserId || careTeamFor(patientId, snapshot).find(person => person.role === 'doctor')?.id, record && defaultNurse(demoUsers.filter(person => person.role === 'nurse'), record, snapshot)?.id];
    };
    const labChange = labResults.mutate(method, route, body, role, user, snapshot);
    if (labChange) {
      const entries = [labChange].flat();
      if (['result.released', 'result.amended'].includes(labChange.action) && !labChange.after.pending?.length) entries.push(...interop.labResultReleased(labChange.after, user, snapshot));
      // Alert organisms (MRSA, C. difficile…) are a work item for the responsible doctor and infection control, not only a worklist row.
      if (['result.released', 'result.amended'].includes(labChange.action) && (labChange.after.micro || labChange.after.qualitative)) {
        // SIM16 0e: an ED visit has no responsible doctor yet, so the ordering doctor is told too.
        const requesterId = snapshot.orders.find(item => item.id === labChange.after.orderId)?.requesterId;
        const time = currentTime(), result = labChange.after;
        const isolates = isolatesFrom([result]), findings = new Map(isolates.flatMap(isolate => isolate.alerts.map(agent => [agent, isolate.material])));
        const earlier = new Set(isolatesFrom(labChange.before ? [labChange.before] : []).flatMap(isolate => isolate.alerts));
        const openByOwner = new Map();
        const recordTask = (action, previous, task) => {
          saveTask.run(task.id, JSON.stringify(task));
          entries.push(change(action, 'task', task.id, task.patientId, previous, task));
        };
        for (const task of snapshot.tasks.filter(task => task.patientId === result.patientId && task.resultId === result.id &&
          task.id.startsWith('TASK-ALERT-') && task.status === 'open')) {
          // Legacy tasks combined all new agents in one body. Match the names used when the task was created.
          const agents = task.alertAgents || [...earlier].filter(agent => task.body?.split(': ').at(-1)?.split(', ').includes(agentLabel(agent)));
          if (!agents.length) continue;
          const remaining = agents.filter(agent => findings.has(agent));
          if (remaining.length !== agents.length) {
            const updated = { ...task, alertAgents: remaining.length ? remaining : agents, version: (task.version || 0) + 1, updatedAt: time };
            if (remaining.length) {
              updated.body = `${findings.get(remaining[0])}: ${remaining.map(agentLabel).join(', ')}`;
              recordTask('task.alert-corrected', task, updated);
            } else {
              recordTask('task.alert-withdrawn', task, { ...updated, status: 'cancelled', cancelReason: 'Laboratory result amended', cancelledAt: time, cancelledBy: user.name });
            }
          }
          const owned = openByOwner.get(task.assignedTo) || new Set();
          remaining.forEach(agent => owned.add(agent));
          openByOwner.set(task.assignedTo, owned);
        }
        const recipients = [...treatingTeam(labChange.patientId, result.encounterId), requesterId, ...demoUsers.filter(person => ['Infectious diseases', 'Infection control'].includes(person.specialty)).map(person => person.id)];
        for (const task of alertOrganismTasks(result, labChange.before, recipients, time)) {
          for (const [agent, material] of findings) {
            if (earlier.has(agent) || openByOwner.get(task.assignedTo)?.has(agent)) continue;
            recordTask('task.created', null, { ...task, id: `${task.id}-${agent}`, alertAgents: [agent], body: `${material}: ${agentLabel(agent)}` });
          }
        }
      }
      if (!labChange.after?.pending?.length && (labChange.action === 'result.released' || (labChange.action === 'result.amended' && labChange.before?.pending?.length))) entries.push(...orderBook.notifyOrder('Laboratory order completed', patient(labChange.patientId), snapshot.orders.find(item => item.id === labChange.after.orderId)?.requester, labChange.after.label, '', { orderKind: 'laboratory', orderId: labChange.after.orderId }));
      return entries.length === 1 ? labChange : entries;
    }
    const dischargeChange = discharge.mutate(method, route, body, role, user, snapshot);
    if (dischargeChange) return dischargeChange;
    const outpatientChange = outpatient.mutate(method, route, body, role, user, snapshot);
    if (outpatientChange) return outpatientChange;
    // A signed procedure report may come with its histology order first (SIM12 4X2).
    const imagingResult = radiology.mutate(method, route, body, role, user, snapshot);
    const imagingExtra = Array.isArray(imagingResult) && imagingResult.at(-1)?.entityType === 'imagingReport' ? imagingResult.slice(0, -1) : [];
    const imagingChange = imagingExtra.length ? imagingResult.at(-1) : imagingResult;
    // F26: a critical finding is an active staff notification for the requesting clinician and the responsible doctor, besides the work list.
    if (imagingChange?.after?.critical && (imagingChange.action === 'imaging.signed' || imagingChange.action === 'imaging.amended' && !imagingChange.before?.critical)) {
      for (const id of criticalImagingRecipients(imagingChange.after, { records: snapshot.records, imagingOrders: radiology.payload(null).imagingOrders, people: demoUsers })) teamwork.notice(id, 'Critical imaging finding', imagingChange.after.id);
    }
    if (imagingChange) return imagingChange.action === 'imaging.signed' ? [...imagingExtra, imagingChange, ...orderBook.notifyOrder('Imaging report signed', patient(imagingChange.patientId), imagingChange.after.requester, imagingChange.after.label, '', { orderKind: 'imaging', orderId: imagingChange.after.imagingOrderId })] : imagingExtra.length ? [...imagingExtra, imagingChange] : imagingChange;
    const theatreChange = orIcu.mutate(method, route, body, role, user, snapshot);
    if (theatreChange) return theatreChange;
    const nursingChange = nursing.mutate(method, route, body, role, user, snapshot);
    if (nursingChange) return nursingChange;
    const teamworkChange = teamwork.mutate(method, route, body, role, user, snapshot);
    if (teamworkChange) return teamworkChange;
    // Only the matching handover action closes its task, including for batch requests.
    const taskAction = route.match(/^\/tasks\/([^/]+)\//);
    const taskForAction = taskAction && snapshot.tasks.find(task => task.id === taskAction[1]);
    if (taskForAction?.pendingResultOrderId) fail(409, 'Review this task through the pending result.');
    if (taskForAction?.careTransitionId) fail(409, 'Update this task through the handover.');
    if (taskForAction) {
      const record = snapshot.records.find(row => row.patient.id === taskForAction.patientId);
      if (taskForAction.specialtyObservationId || observerOrderForTask(taskForAction, record)) fail(409, 'Update this task through the observation order.');
    }
    const caseChange = patientCase.mutate(method, route, body, role, user, snapshot);
    if (caseChange) return caseChange;
    const specialtyChange = specialties.mutate(method, route, body, role, user, snapshot);
    if (specialtyChange) return specialtyChange;
    const interopChange = interop.mutate(method, route, body, role, user, scopeNotes(snapshot, user));
    if (interopChange) return interopChange;
    const infectionChange = infectionOncology.mutate(method, route, body, role, user, snapshot);
    if (infectionChange) {
      const contact = [infectionChange].flat().find(entry => entry.action === 'infection.created' && entry.after.kind === 'Exposed contact');
      if (!contact) return infectionChange;
      const tasks = exposedContactTasks(contact.after, treatingTeam(contact.patientId, contact.after.encounterId).filter(id => id !== user.id), currentTime())
        .map(task => { saveTask.run(task.id, JSON.stringify(task)); return change('task.created', 'task', task.id, task.patientId, null, task); });
      return [infectionChange, ...tasks].flat();
    }
    const medicationChange = medicationChart.mutate(method, route, body, role, user, snapshot);
    // SIM17: an incompatible retrospective crossmatch of an emergency-released unit is an urgent message to the transfusing team.
    if (medicationChange?.action === 'bloodOrder.retro-crossmatch' && body.result === 'Incompatible') {
      const order = medicationChange.after, given = order.unitsIssued.find(item => item.number === body.unitNumber)?.start?.by;
      const ids = [...new Set([...treatingTeam(order.patientId, order.encounterId), order.orderedById, allStaff().find(person => person.name === given)?.id])].filter(id => id && id !== user.id);
      return [medicationChange, ...teamwork.message(user, ids, order.patientId, `${body.unitNumber} · Retrospective crossmatch incompatible · Stop the unit if it is running, check the patient for a haemolytic reaction and contact the blood bank.`, true, snapshot, true)];
    }
    if (medicationChange) return medicationChange;
    const taskMatch = route.match(/^\/tasks\/([^/]+)\/(complete|reopen)$/);
    if (method === 'POST' && taskMatch) {
      roleRequired(role, 'clinician');
      fields(body, ['expectedVersion', 'outcome']);
      const task = snapshot.tasks.find(item => item.id === taskMatch[1]);
      if (!task) fail(404, 'The work item was not found.');
      return updateTask(task, user, taskMatch[2] === 'complete' ? 'done' : 'open', body);
    }
    if (method === 'POST' && route === '/notes') {
      roleRequired(role, 'clinician');
      fields(body, ['patientId', 'encounterId', 'kind', 'body', 'referralId', 'eventTime', 'endTime', 'historySetting', 'historyVisit', 'copiedFrom', 'copyReviewed', 'audience', 'allowedUserIds', 'status', 'operationId', 'operationOverride']);
      const record = chartRecord(snapshot, body.patientId) || fail(400, 'Choose a known demo patient.');
      if (!record.encounters.some(encounter => encounter.id === body.encounterId)) fail(400, 'Choose an encounter belonging to this patient.');
      if (!documentationTypes.some(type => type.id === body.kind)) fail(400, 'Choose a documentation type.');
      if (documentAccessLevel(user, body.kind) !== 'write') fail(403, 'Your role cannot change this document type.');
      // Each working role writes its own documentation (nurses nursing notes, doctors medical notes), as the composer offers.
      // Rights follow the assigned roles, not the selected view: a doctor with the nurse working role may write nursing notes.
      if (!workingRolesFor(user).some(item => authoredDocumentKinds(item, user.roles).includes(body.kind))) fail(403, 'Your role does not write this document type.');
      const time = currentTime();
      // A note written after the event (resuscitation, stabilisation) carries the event's time, up to 7 days back.
      const eventTime = noteEventTime(body.eventTime, time), endTime = noteEndTime(body.endTime, eventTime || time, time);
      // Text copied forward from an earlier entry keeps its source and date, and is saved only after the author confirms reviewing it.
      const source = body.copiedFrom === undefined ? null : record.notes.find(item => item.id === body.copiedFrom && !['Voided', 'Draft', 'Awaiting signature'].includes(item.status)) ||
        (body.kind === 'nursing-history' && legacyHistory(nursing.data().entries, record.patient.id, body.copiedFrom));
      if (body.copiedFrom !== undefined && !source) fail(400, "Copy from an entry in this patient's chart.");
      if (source && !mayReadNote(source)) fail(403, 'This note is not in your selected audience.');
      if (source && body.copyReviewed !== true) fail(400, 'Confirm that you reviewed the copied text.');
      let audience; try { audience = checkNoteAudience(source?.audience === 'author-and-named' ? { audience: source.audience, allowedUserIds: [...new Set([source.authorId, ...(source.allowedUserIds || [])])] } : body, isClinical); } catch (error) { fail(400, error.message); }
      const status = noteStatus(body.status, user.supervised ? 'student' : user.role);
      const services = new Set(noteServices(source));
      if (body.referralId !== undefined) {
        const referral = referrals.list().find(item => item.id === body.referralId);
        for (const service of consultationServices(referral)) services.add(service);
        if (!referral) fail(404, 'The referral was not found.');
        requireAnswerAudience(referral,audience,user);
        if (referral.routing && referral.status !== 'Accepted') fail(409, 'Accept the consultation before answering.');
        if (!isReferralRecipient(referral, user)) fail(403, 'Only a recipient of this referral can answer it.');
        if (referral.patientId !== record.patient.id || !referralAnswerKinds.includes(body.kind)) fail(400, 'Answer the referral with a consultation note or your own therapy note in the referred patient’s chart.');
        if (!['Requested', 'Accepted'].includes(referral.status)) fail(409, 'This referral is closed and cannot be answered.');
      }
      const procedure = procedureCase(body, record.patient.id, body.kind, status);
      const created = createNote(record.patient.id, body.encounterId, body.kind, body.body, user, { ...historyMetadata(record, record.encounters.find(item => item.id === body.encounterId), body), ...audience, status, ...(services.size ? { sourceServices: [...services] } : {}), ...(user.supervised ? { supervised: true } : {}), ...(body.referralId !== undefined && status !== 'Signed' ? { pendingReferralId: body.referralId } : {}), ...(eventTime ? { eventTime } : {}), ...(endTime ? { endTime } : {}), ...(source ? { copiedFrom: { id: source.id, time: source.time, author: source.author } } : {}), ...(procedure ? { operationId: procedure.id } : {}) }, time);
      if (procedure) return [created, ...completeProcedure(procedure, created.after, body.operationOverride, user)];
      // A consultation note can answer a referral; both are saved or neither.
      if (body.referralId === undefined || status !== 'Signed') return created;
      const reply = interop.referralReply(referrals.list().find(item => item.id === body.referralId), created.after, user, snapshot);
      return [created, referrals.answer(body.referralId, created.after, user, reply[0]?.after), ...reply];
    }
    // An addendum is a separate dated entry linked to a signed note; the author or a colleague may add one, the note stays unchanged.
    let match = route.match(/^\/notes\/([^/]+)\/addendum$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      fields(body, ['body']);
      const note = noteById(match[1]);
      if (note && documentAccessLevel(user, note.kind) !== 'write') fail(403, 'Your role cannot change this document type.');
      if (!note || note.status !== 'Signed') fail(404, 'Only signed notes created in this demo take an addendum.');
      if (!mayReadNote(note)) fail(403, 'This note is not in your selected audience.');
      if (note.addendumTo) fail(400, 'Add the addendum to the original note.');
      patient(note.patientId);
      return createNote(note.patientId, note.encounterId, note.kind, body.body, user, { addendumTo: note.id, addendumToTitle: note.title, ...(note.sourceServices ? { sourceServices: note.sourceServices } : {}), audience: note.audience || 'all-clinical', allowedUserIds: [...new Set([note.authorId, ...(note.allowedUserIds || [])])] });
    }
    match = route.match(/^\/notes\/([^/]+)\/sign$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      fields(body, ['expectedVersion']);
      const note = noteById(match[1]);
      if (!note) fail(404, 'The note was not found.');
      if (documentAccessLevel(user, note.kind) !== 'write') fail(403, 'Your role cannot change this document type.');
      if (!mayReadNote(note)) fail(403, 'This note is not in your selected audience.');
      if (!cosigner(note, user)) fail(403, 'Only another doctor can sign this note.');
      if (!Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) fail(400, 'Include the note version being signed.');
      if (body.expectedVersion !== note.version || !needsCosign(note) || !['Awaiting signature', 'Signed'].includes(note.status) || note.signedById) fail(409, 'This note cannot be signed or has changed in another session.', { code: 'version_conflict' });
      const { pendingReferralId, ...withoutPending } = note;
      const updated = { ...withoutPending, status: 'Signed', signedById: user.id, signedBy: user.name, signedAt: currentTime(), version: note.version + 1 };
      saveNote.run(JSON.stringify(updated), note.id);
      const signed = change('note.signed', 'note', note.id, note.patientId, note, updated);
      if (!pendingReferralId) return signed;
      const reply = interop.referralReply(referrals.list().find(item => item.id === pendingReferralId), updated, user, snapshot);
      return [signed, referrals.answer(pendingReferralId, updated, user, reply[0]?.after), ...reply];
    }
    // The supervising doctor sends a trainee's note back as a draft with the reason; the author corrects it and saves it for signing again.
    match = route.match(/^\/notes\/([^/]+)\/return$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      fields(body, ['expectedVersion', 'reason']);
      const note = noteById(match[1]);
      if (!note) fail(404, 'The note was not found.');
      if (documentAccessLevel(user, note.kind) !== 'write') fail(403, 'Your role cannot change this document type.');
      if (!mayReadNote(note)) fail(403, 'This note is not in your selected audience.');
      if (!cosigner(note, user) || note.pendingReferralId && !referrals.maySign(snapshot.referrals.find(row => row.id === note.pendingReferralId), user, note)) fail(403, 'Only another doctor can sign this note.');
      const reason = text(body.reason, 'Reason', 500);
      if (body.expectedVersion !== note.version || !needsCosign(note) || note.status !== 'Awaiting signature') fail(409, 'This note cannot be signed or has changed in another session.', { code: 'version_conflict' });
      const updated = { ...note, status: 'Draft', returned: { byId: user.id, by: user.name, at: currentTime(), reason }, version: note.version + 1 };
      saveNote.run(JSON.stringify(updated), note.id);
      return change('note.returned', 'note', note.id, note.patientId, note, updated);
    }
    // The author deletes an own unfinished draft: it is voided (the text stays in the revision history).
    match = route.match(/^\/notes\/([^/]+)\/void$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      fields(body, ['expectedVersion']);
      const note = noteById(match[1]);
      if (!note) fail(404, 'The note was not found.');
      if (!ownsNote(note, user)) fail(403, 'Only the note author can revise this note.');
      if (!mayReadNote(note)) fail(403, 'This note is not in your selected audience.');
      if (!mayReviseAnswer(note,user,snapshot)) fail(403, 'Only a recipient of this referral can answer it.');
      if (body.expectedVersion !== note.version || note.status !== 'Draft') fail(409, 'Only an unfinished draft can be deleted.', { code: 'version_conflict' });
      const updated = { ...note, status: 'Voided', editable: false, version: note.version + 1, updatedAt: currentTime() };
      saveNote.run(JSON.stringify(updated), note.id);
      return change('note.voided', 'note', note.id, note.patientId, note, updated);
    }
    // A finished entry that should not exist (duplicate, wrong visit) is marked entered in error with a reason.
    // It leaves the chart with its addenda; the text stays in the revision history. A draft is deleted instead.
    match = route.match(/^\/notes\/([^/]+)\/error$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      fields(body, ['expectedVersion', 'reason']);
      const note = noteById(match[1]);
      if (!note || note.movedOut) fail(404, 'The note was not found.');
      if (documentAccessLevel(user, note.kind) !== 'write') fail(403, 'Your role cannot change this document type.');
      if (!mayReadNote(note)) fail(403, 'This note is not in your selected audience.');
      if (!ownsNote(note, user) && !isAdmin(user)) fail(403, 'Only the note author or an administrator can mark this note as entered in error.');
      const reason = text(body.reason, 'Reason', 200);
      if (body.expectedVersion !== note.version || ['Draft', 'Voided'].includes(note.status)) fail(409, note.status === 'Draft' ? 'Delete the draft instead.' : 'This note was changed in another session. Review the saved version before merging.', { code: 'version_conflict' });
      const error = { status: 'Voided', editable: false, voidedAt: currentTime(), voidedBy: user.name, voidReason: reason };
      const addenda = note.addendumTo ? [] : readAddenda.all(note.id).map(row => JSON.parse(row.data)).filter(item => item.status !== 'Voided' && !item.movedOut);
      return [note, ...addenda].map(entry => {
        const updated = { ...entry, ...error, version: entry.version + 1, updatedAt: error.voidedAt };
        saveNote.run(JSON.stringify(updated), entry.id);
        return change('note.voided', 'note', entry.id, entry.patientId, entry, updated);
      });
    }
    // An entry saved under the wrong patient moves to the right one with a reason, keeping its id, author and time.
    // The wrong chart keeps an "entered in error" placeholder without the text; both charts' histories record the move.
    match = route.match(/^\/notes\/([^/]+)\/move$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      fields(body, ['patientId', 'encounterId', 'reason']);
      const note = noteById(match[1]);
      if (!note || note.movedOut) fail(404, 'Only notes created in this demo can be moved.');
      if (documentAccessLevel(user, note.kind) !== 'write') fail(403, 'Your role cannot change this document type.');
      if (!mayReadNote(note)) fail(403, 'This note is not in your selected audience.');
      if (!ownsNote(note, user) && !isAdmin(user)) fail(403, 'Only the note author or an administrator can move this note.');
      if (note.status === 'Voided') fail(409, 'This note has been voided. Its earlier content is retained in history.');
      if (note.addendumTo) fail(400, 'Move the original note; its addenda move with it.');
      const reason = text(body.reason, 'Reason', 200);
      if (body.patientId === note.patientId) fail(400, 'Choose another patient.');
      const target = patient(body.patientId);
      const encounterId = body.encounterId === 'current' ? activeEncounter(target)?.id : body.encounterId;
      if (!target.encounters.some(item => item.id === encounterId)) fail(400, 'Choose an encounter belonging to this patient.');
      const move = { movedAt: currentTime(), movedBy: user.name, moveReason: reason };
      const history = note.kind === 'medical-history' && historyMetadata(
        chartRecord(snapshot, body.patientId) || chartRecord(chartSnapshot(body.patientId), body.patientId),
        target.encounters.find(item => item.id === encounterId), { kind: note.kind });
      // Addenda move with their note; each leaves its own placeholder under the note's placeholder.
      const addenda = readAddenda.all(note.id).map(row => JSON.parse(row.data)).filter(item => !item.movedOut);
      return [note, ...addenda].flatMap(entry => {
        const moved = { ...entry, patientId: target.patient.id, encounterId, version: entry.version + 1, ...move };
        if (history) Object.assign(moved, history, noteHeading(entry.kind, history.historySetting, entry.eventTime || entry.time, history.historyDepartment));
        const placeholder = { id: `${entry.id}-E`, patientId: entry.patientId, encounterId: entry.encounterId, kind: entry.kind, title: entry.title, noteDate: entry.noteDate, body: '', authorId: entry.authorId, author: entry.author, time: entry.time, status: 'Voided', editable: false, version: 1, movedOut: true, ...(entry.addendumTo && { addendumTo: `${entry.addendumTo}-E` }), ...move };
        saveNote.run(JSON.stringify(moved), entry.id);
        insertNote.run(placeholder.id, JSON.stringify(placeholder));
        return [change('note.moved', 'note', entry.id, entry.patientId, entry, placeholder), change('note.moved', 'note', entry.id, moved.patientId, null, moved)];
      });
    }
    match = route.match(/^\/notes\/([^/]+)$/);
    if (method === 'PUT' && match) {
      roleRequired(role, 'clinician');
      fields(body, ['body', 'expectedVersion', 'audience', 'allowedUserIds', 'status', 'eventTime', 'endTime', 'historySetting', 'operationId', 'operationOverride']);
      const note = noteById(match[1]);
      if (!note) fail(404, 'Only notes created in this demo can be edited.');
      if (documentAccessLevel(user, note.kind) !== 'write') fail(403, 'Your role cannot change this document type.');
      if (!mayReadNote(note)) fail(403, 'This note is not in your selected audience.');
      if (!ownsNote(note, user)) fail(403, 'Only the note author can revise this note.');
      if (!Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) fail(400, 'Include the note version being edited.');
      if (body.expectedVersion !== note.version || note.status === 'Voided') fail(409, note.status === 'Voided' ? 'This note has been voided. Its earlier content is retained in history.' : 'This note was changed in another session. Review the saved version before merging.', { code: 'version_conflict', current: { ...note, canEdit: note.editable === true && note.status !== 'Voided', canSign: false } });
      let audience; try { audience = checkNoteAudience({ audience: body.audience ?? note.audience, allowedUserIds: body.allowedUserIds ?? note.allowedUserIds }, isClinical); } catch (error) { fail(400, error.message); }
      if (!mayReviseAnswer(note,user,snapshot)) fail(403, 'Only a recipient of this referral can answer it.');
      if (note.pendingReferralId) requireAnswerAudience(snapshot.referrals.find(item => item.id === note.pendingReferralId),audience,user);
      const status = noteStatus(body.status, note.supervised ? 'student' : authorRole(note));
      const time = currentTime();
      const eventTime = body.eventTime === undefined || body.eventTime === note.eventTime ? note.eventTime : noteEventTime(body.eventTime, time);
      const endTime = body.endTime === undefined ? note.endTime : noteEndTime(body.endTime, eventTime || note.time, time);
      const { signedById, signedBy, signedAt, eventTime: previousEventTime, endTime: previousEndTime, ...unsigned } = note;
      const updated = { ...unsigned, ...audience, ...(eventTime ? { eventTime } : {}), ...(endTime ? { endTime } : {}), status, body: noteBody(body.body, status), updatedAt: time, version: note.version + 1 };
      if (body.historySetting !== undefined && (note.kind !== 'medical-history' || body.historySetting !== note.historySetting)) {
        fail(400, 'Choose a valid care setting for a medical history.');
      }
      // A draft procedure note may complete its procedure case when signed; a signed note's revision does not.
      const procedure = procedureCase(body, note.patientId, note.kind, note.status === 'Signed' ? null : status);
      if (procedure) {
        updated.operationId = procedure.id;
        saveNote.run(JSON.stringify(updated), note.id);
        return [change('note.updated', 'note', note.id, note.patientId, note, updated), ...completeProcedure(procedure, updated, body.operationOverride, user)];
      }
      if (status === 'Signed' && updated.pendingReferralId) {
        const referralId = updated.pendingReferralId;
        delete updated.pendingReferralId;
        saveNote.run(JSON.stringify(updated), note.id);
        const revised = change('note.updated', 'note', note.id, note.patientId, note, updated);
        const reply = interop.referralReply(referrals.list().find(item => item.id === referralId), updated, user, snapshot);
        return [revised, referrals.answer(referralId, updated, user, reply[0]?.after), ...reply];
      }
      saveNote.run(JSON.stringify(updated), note.id);
      return change('note.updated', 'note', note.id, note.patientId, note, updated);
    }
    if ((route === '/orders' || /^\/orders\/[^/]+(?:\/(?:add-tests|cancel|cancel-remaining|surgical-specimen))?$/.test(route)) && !allows(user, 'orderLab')) fail(403, 'Your role cannot order laboratory tests.');
    if (method === 'POST' && route === '/orders') {
      roleRequired(role, 'clinician');
      // A repeating order saves one linked order per collection, all or none.
      // An order belongs to the chosen active encounter, else the patient's active one, so results of an emergency visit stay with that visit.
      // null (or no active encounter) leaves it unlinked until the specimen is taken; see linkOrder.
      const orderRecord = snapshot.records.find(item => item.patient.id === body.patientId);
      if (!orderRecord) fail(400, 'Choose a known demo patient.');
      if (body.encounterId != null && !orderRecord.encounters.some(item => item.id === body.encounterId && item.status === 'Active')) fail(400, 'Choose an active encounter of this patient.');
      const encounterId = body.encounterId === undefined ? activeEncounter(orderRecord)?.id ?? null : body.encounterId;
      const funding = researchFunding(orderRecord, body.studyId, user);
      const { sourceOrderId, reuseReviewed, sameSampleOf, ...orderBody } = body;
      // L9/RS5: cultures and stains of a sample already taken: one order per test, collected (and received) with that sample.
      if (sameSampleOf !== undefined) {
        const source = snapshot.orders.find(order => order.id === sameSampleOf && order.patientId === body.patientId), sample = source && currentWorkflow(snapshot, source);
        if (!sample?.collectedAt || source.status !== 'ordered' || ['Cancelled'].includes(sample.status)) fail(409, 'Choose a sample that has been collected.');
        if (!Array.isArray(body.testIds) || !body.testIds.length || body.testIds.some(id => !labTests[id]?.micro || labTests[id].specimen !== source.specimen) || body.repeat !== undefined) fail(400, 'Choose cultures or stains of this specimen.');
        const created = [];
        for (const testId of body.testIds) {
          const [draft] = confirmOrderSeries(orderDraft({ ...orderBody, testIds: [testId] }, body.patientId, true), [...snapshot.orders, ...created]);
          const order = { ...draft, encounterId: source.encounterId, id: `ORD-${String(nextId('order')).padStart(4, '0')}`, createdAt: currentTime(), requestedBy: user.name, requesterRole: user.role, requesterUnit: user.wardId || '', requesterId: user.id, requester: user.name, placedBy: user.name, placerWardId: user.wardId || wardIdOf(orderRecord?.patient.location), sameSampleOf: source.id };
          insertOrder.run(order.id, JSON.stringify(order));
          const id = `order:${order.patientId}:${order.id}`, received = sample.receivedAt ? { status: 'Specimen received', receivedAt: sample.receivedAt } : { status: 'Collected' };
          saveStaff.run(id, JSON.stringify(withWorkflowHistory(null, { id, patientId: order.patientId, role: 'laboratory', by: user.name, at: currentTime(), ...(sample.collectedBy ? { collectedBy: sample.collectedBy } : {}), collectedAt: sample.collectedAt, ...received })));
          created.push(order);
        }
        return created.map(order => change('order.created', 'order', order.id, order.patientId, null, order));
      }
      let reusedFrom;
      if (sourceOrderId !== undefined) { if (reuseReviewed !== true) fail(400, 'Review the reused order before confirming.'); try { reusedFrom = reusedOrderSource('laboratory', sourceOrderId, body.patientId, snapshot.orders); } catch (error) { fail(400, error.message); } }
      else if (reuseReviewed !== undefined) fail(400, 'Choose a previous order of this patient.');
      // SIM12 1D13: cultures, stains and other own-sample tests chosen together are saved as one order each (all or none).
      const placed = [];
      for (const group of splitOrderCommand(orderBody)) placed.push(confirmOrderSeries(orderDraft(group, body.patientId, true), [...snapshot.orders, ...placed.flat()]).map(order => ({ ...order, ...funding, ...(reusedFrom ? { reusedFrom, reuseReviewedAt: currentTime(), reuseReviewedBy: user.name } : {}), encounterId, id: `ORD-${String(nextId('order')).padStart(4, '0')}`, createdAt: currentTime(), requestedBy: user.name, requesterRole: user.role, requesterUnit: user.wardId || '', requesterId: user.id, requester: user.name, placedBy: user.name, placerWardId: user.wardId || wardIdOf(orderRecord?.patient.location) })));
      return placed.flatMap(orders => orders.map((order, index) => {
        const saved = orders.length > 1 ? { ...order, seriesId: orders[0].id, seriesIndex: index + 1 } : order;
        insertOrder.run(saved.id, JSON.stringify(saved));
        return change('order.created', 'order', saved.id, saved.patientId, null, saved);
      }));
    }
    match = route.match(/^\/orders\/([^/]+)$/);
    if (method === 'PUT' && match) {
      roleRequired(role, 'clinician');
      const order = orderById(snapshot, match[1]);
      if (order.status !== 'ordered' || currentWorkflow(snapshot, order)?.status !== 'Awaiting collection') fail(409, 'Only orders awaiting collection can be edited.');
      if (body?.repeat !== undefined) fail(400, 'A repeat can only be set on a new order.');
      if (body?.encounterId !== undefined) fail(400, 'The encounter can only be set on a new order.');
      if (body.studyId !== undefined && body.studyId !== order.studyId) fail(400, 'Study funding is set on a new order only.');
      const { expectedVersion, ...orderBody } = body || {};
      if (!Number.isInteger(expectedVersion) || expectedVersion < 1) fail(400, 'Include the order version being edited.');
      if (expectedVersion !== (order.version || 1)) fail(409, 'Another user changed this order after you opened it. Review the current version.', { code: 'version_conflict', current: order, changedBy: order.updatedBy || null, changedAt: order.updatedAt || null });
      const draft = orderDraft(orderBody, order.patientId);
      // Editing changes this collection only; it stays in its series.
      const { seriesId, seriesIndex, repeat } = order;
      const updated = { ...confirmOrder(draft, snapshot.orders.filter(item => item.id !== order.id)), id: order.id, ...(order.reusedFrom ? { reusedFrom: order.reusedFrom, reuseReviewedAt: order.reuseReviewedAt, reuseReviewedBy: order.reuseReviewedBy } : {}), ...(order.studyId ? { studyId: order.studyId, studySponsor: order.studySponsor, sponsorPayerId: order.sponsorPayerId } : {}), createdAt: order.createdAt, placedBy: order.placedBy, placerWardId: order.placerWardId, requestedBy: order.requestedBy, requesterRole: order.requesterRole, requesterUnit: order.requesterUnit, ...(order.requester ? { requesterId: order.requesterId, requester: order.requester } : {}), ...(seriesId ? { seriesId, seriesIndex, repeat } : {}), version: (order.version || 1) + 1, updatedBy: user.name, updatedAt: currentTime() };
      saveOrder.run(JSON.stringify(updated), order.id);
      clearOrderWorkflow.run(`order:${order.patientId}:${order.id}`);
      return change('order.updated', 'order', order.id, order.patientId, order, updated);
    }
    match = route.match(/^\/orders\/([^/]+)\/cancel$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      fields(body, ['reason']);
      const order = orderById(snapshot, match[1]);
      if (!mayCancelOrder(user, order)) fail(403, 'Only the clinician who placed the order or a doctor can cancel it.');
      if (currentWorkflow(snapshot, order)?.status === 'Partially released') fail(409, 'Resolve pending analytes in result entry.');
      if (order.status !== 'ordered' || ['Released', 'Cancelled'].includes(currentWorkflow(snapshot, order)?.status)) fail(409, 'This order is already closed.');
      const cancelled = { ...order, status: 'cancelled', cancelReason: text(body.reason, 'Cancellation reason', 500), cancelledBy: user.name };
      saveOrder.run(JSON.stringify(cancelled), order.id);
      clearOrderWorkflow.run(`order:${order.patientId}:${order.id}`);
      return { ...change('order.cancelled', 'order', order.id, order.patientId, order, cancelled), workflowBefore: currentWorkflow(snapshot, order)?.status };
    }
    // A surgical specimen corrected in the operating room before it leaves: the order keeps its id, only the specimen details change.
    match = route.match(/^\/orders\/([^/]+)\/surgical-specimen$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      fields(body, ['surgicalSpecimen', 'reason']);
      const order = orderById(snapshot, match[1]);
      if (!order.surgicalSpecimen || order.status !== 'ordered' || currentWorkflow(snapshot, order)?.status !== 'Awaiting collection') fail(409, 'Only a surgical specimen not yet sent to pathology can be corrected.');
      const { surgicalSpecimen } = draftOrder({ testIds: order.testIds, timing: 'now', priority: 'routine', surgicalSpecimen: body.surgicalSpecimen }, order.patientId);
      const at = currentTime(), updated = { ...order, surgicalSpecimen, specimenCorrections: [...(order.specimenCorrections || []), { from: order.surgicalSpecimen, reason: text(body.reason, 'Correction reason', 200), by: user.name, at }], version: (order.version || 1) + 1, updatedBy: user.name, updatedAt: at };
      saveOrder.run(JSON.stringify(updated), order.id);
      return change('order.updated', 'order', order.id, order.patientId, order, updated);
    }
    // Add-on tests on a collected specimen: the ordering side (doctors) from the order, the laboratory from its work item.
    match = route.match(/^\/orders\/([^/]+)\/add-tests$/);
    if (method === 'POST' && match) {
      if (role === 'laboratory' ? user.role !== 'laboratory' : role !== 'clinician' || !canPrescribe(user)) fail(403, 'Only doctors and laboratory staff add tests to a collected specimen.');
      fields(body, ['testIds', 'expectedVersion']);
      const order = orderById(snapshot, match[1]), item = currentWorkflow(snapshot, order);
      if (order.status !== 'ordered' || !item || ['Awaiting collection', 'Released', 'Cancelled'].includes(item.status)) fail(409, 'Tests are added to a collected specimen before its results are released.');
      if (body.expectedVersion !== (order.version || 1)) fail(409, 'Another user changed this order after you opened it. Review the current version.', { code: 'version_conflict', current: order });
      const at = currentTime();
      let added;
      try { added = addOnTests(order, body.testIds, item.collectedAt || item.statusAt, at); } catch (error) { fail(400, error.message); }
      const updated = { ...order, ...added, addOns: [...(order.addOns || []), { testIds: body.testIds, at, by: user.name, from: role === 'laboratory' ? 'Laboratory' : 'Ward' }], version: (order.version || 1) + 1, updatedBy: user.name, updatedAt: at };
      saveOrder.run(JSON.stringify(updated), order.id);
      return change('order.add-on', 'order', order.id, order.patientId, order, updated);
    }
    // Cancels the collections of a series not yet collected; collected or processed ones stay. Each cancellation is its own reversible revision.
    match = route.match(/^\/orders\/([^/]+)\/cancel-remaining$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      fields(body, []);
      const order = orderById(snapshot, match[1]);
      if (!mayCancelOrder(user, order)) fail(403, 'Only the clinician who placed the order or a doctor can cancel it.');
      if (!order.seriesId) fail(400, 'This order is not part of a repeating series.');
      const remaining = snapshot.orders.filter(item => item.seriesId === order.seriesId && item.patientId === order.patientId && item.status === 'ordered' && currentWorkflow(snapshot, item)?.status === 'Awaiting collection');
      if (!remaining.length) fail(409, 'No collections in this series are awaiting collection.');
      return remaining.map(item => {
        const cancelled = { ...item, status: 'cancelled' };
        saveOrder.run(JSON.stringify(cancelled), item.id);
        clearOrderWorkflow.run(`order:${item.patientId}:${item.id}`);
        return { ...change('order.cancelled', 'order', item.id, item.patientId, item, cancelled), workflowBefore: 'Awaiting collection' };
      });
    }
    if (method === 'POST' && route === '/medications') {
      roleRequired(role, 'clinician');
      fields(body, [...medicationFields, 'switchFrom']);
      patient(body.patientId);
      const record = snapshot.records.find(item => item.patient.id === body.patientId);
      // A switch (enoxaparin to apixaban): the new medicine starts at the current one's next planned dose, and the current one ends then.
      const { switchFrom, ...rest } = body, from = switchFrom === undefined ? null : medicationFor(snapshot, body.patientId, switchFrom);
      if (switchFrom !== undefined && (!from || !isCurrentMedication(from) || !canSwitch(from, body.drugId) || !body.startAt || Date.parse(body.startAt) !== Date.parse(switchTime(from)))) fail(409, 'The switch must start at the next planned dose of the current anticoagulant. Review the prescription.');
      const medication = prescription(rest, from ? { ...record, medications: record.medications.filter(item => item.id !== from.id) } : record, user);
      saveMedication.run(medication.id, JSON.stringify(from ? { ...medication, switchedFrom: from.id } : medication));
      const prescribed = change('medication.prescribed', 'medication', medication.id, medication.patientId, null, from ? { ...medication, switchedFrom: from.id } : medication);
      if (!from) return prescribed;
      const ended = { ...from, patientId: record.patient.id, end: medication.start, stoppedBy: user.name, stopReason: `Switched to ${medication.name}` };
      saveMedication.run(from.id, JSON.stringify(ended));
      return [prescribed, change('medication.switched', 'medication', from.id, record.patient.id, from, ended)];
    }
    match = route.match(/^\/medications\/([^/]+)$/);
    if (method === 'PUT' && match) {
      roleRequired(role, 'clinician');
      if (!canPrescribe(user)) fail(403, 'Only doctors prescribe medicines.');
      fields(body, [...medicationFields, 'expectedStatus', 'expectedHoldCount']);
      const { expectedStatus, expectedHoldCount = 0, ...input } = body;
      if ((expectedStatus !== undefined && !['Active', 'Scheduled', 'Paused'].includes(expectedStatus))
        || !Number.isSafeInteger(expectedHoldCount) || expectedHoldCount < 0) fail(400, 'Invalid prescription revision.');
      patient(body.patientId);
      const record = snapshot.records.find(item => item.patient.id === body.patientId);
      const current = medicationFor(snapshot, body.patientId, match[1]);
      if (!current) fail(404, 'The prescription was not found for this patient.');
      const newer = current.replacedBy && medicationFor(snapshot, body.patientId, current.replacedBy);
      if (newer) fail(409, 'Another user changed this prescription after you opened it. Review the current version.', { code: 'version_conflict', current: newer, changedBy: newer.author || null, changedAt: newer.start || null });
      if (!isCurrentMedication(current)) fail(409, 'Only active or scheduled prescriptions can be changed.');
      // Pausing and resuming keep the prescription ID. Check both the status
      // and the hold history so a second pause cannot pass as the first one.
      if (current.status === 'Paused' || (expectedStatus !== undefined && expectedStatus !== current.status)
        || expectedHoldCount !== (current.holds?.length ?? 0)) {
        const hold = current.status === 'Paused' && current.holds?.at(-1);
        fail(409, 'Another user changed this prescription after you opened it. Review the current version.', {
          code: 'version_conflict', current, changedBy: hold?.by || null, changedAt: hold?.from || null,
        });
      }
      // Editing a running one-time dose would strand the current administration and authorise a second start.
    if (current.frequency === 'Once' && current.infuseOverMinutes && record.doseRecords.some(dose => dose.medicationId === current.id && dose.action === 'given')) {
      fail(409, 'This one-time infusion has already started. Check its administration before changing treatment.', { code: 'dose_changed' });
    }
    // A change closes the old prescription and starts a linked new one, so administrations stay attributable.
      const replacement = prescription(input, record, user, current);
      // SIM14 4N1: a changed 36/48-hour interval starts from the last dose given; the old interval ends now, not then.
      const replaced = { ...current, patientId: body.patientId, status: 'Replaced', end: (current.frequency === 'Once' || !body.startAt) && Date.parse(replacement.start) > Date.parse(currentTime()) ? currentTime() : replacement.start, replacedBy: replacement.id };
      saveMedication.run(current.id, JSON.stringify(replaced));
      saveMedication.run(replacement.id, JSON.stringify(replacement));
      // A running infusion whose solution is unchanged (a rate change) keeps running on the new prescription at the pump's
      // current rate (who and when recorded); pumpAdjustment() then cues the nurse to set the prescribed rate.
      // A changed solution (dose or additives) needs a new bag, so the nurse stops the old one and starts the new one as before.
      // shortcut: the bag volume used restarts with the carried entry, so "empty at" counts from the change; carry the volume if bag timing matters.
      const sameSolution = replacement.infusion && replacement.dose === current.dose && JSON.stringify(replacement.infusion.additives || []) === JSON.stringify(current.infusion?.additives || []);
      // Timed to the minute, like nurse entries, so a nurse entry for the same minute is not "before the previous entry".
      const run = sameSolution && replacement.status === 'Active' ? infusionState(record, current) : null, at = currentTime(), minute = new Date(Math.floor(Date.parse(at) / 60000) * 60000).toISOString();
      const carried = run?.running ? [['stopped', current.id, null], ['started', replacement.id, run.rate]].map(([action, medicationId, rate]) => ({ id: `INF-${String(nextId('infusion')).padStart(6, '0')}`, patientId: body.patientId, medicationId, action, time: minute, rate, reason: 'Prescription changed', continued: true, by: user.name, recordedAt: at })) : [];
      for (const entry of carried) saveInfusion.run(entry.id, JSON.stringify(entry));
      return [change('medication.replaced', 'medication', current.id, body.patientId, current, replaced), change('medication.prescribed', 'medication', replacement.id, body.patientId, null, replacement), ...carried.map(entry => change('infusion.' + entry.action, 'infusion', entry.id, entry.patientId, null, entry))];
    }
    if (method === 'POST' && route === '/medications/import') {
      roleRequired(role, 'clinician');
      if (!canPrescribe(user)) fail(403, 'Only doctors prescribe medicines.');
      fields(body, ['patientId', 'source', 'target', 'ids', 'supportOverride', 'approvalReason', 'restrictedEndAt']);
      patient(body.patientId);
      if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 30 || new Set(body.ids).size !== body.ids.length) fail(400, 'Choose 1 to 30 medicines to import.');
      // Each medicine is validated against the list as imported so far (duplicates within the batch too); one failure imports nothing.
      let record = snapshot.records.find(item => item.patient.id === body.patientId), candidates;
      try { candidates = importCandidates(record, body.source, body.target); } catch (error) { fail(400, error.message); }
      const importedFrom = { source: body.source };
      return body.ids.map(id => {
        const candidate = candidates.find(item => item.id === id);
        if (!candidate) fail(400, 'Choose medicines from the selected list.');
        if (body.target === 'home') {
          const entry = { ...homeEntry(candidate.body, record, user), importedFrom: { ...importedFrom, id } };
          saveHome.run(entry.id, JSON.stringify(entry));
          record = { ...record, homeMedications: [...record.homeMedications, entry] };
          return change('homeMedication.imported', 'homeMedication', entry.id, record.patient.id, null, entry);
        }
        const restricted = drugInfo(candidate.body.drugId, snapshot.medication.config)?.restricted;
        const order = { ...candidate.body, ...(body.supportOverride ? { supportOverride: body.supportOverride } : {}),
          ...(restricted ? { approvalReason: body.approvalReason, endAt: body.restrictedEndAt } : {}) };
        const medication = { ...prescription(order, record, user), importedFrom: { ...importedFrom, id } };
        // The form collects one reason per batch. Only attach it to the prescriptions that need it.
        if (!medication.decisionSupport.alerts.some(requiresWarningOverride)) delete medication.supportOverride;
        if (!medication.approval) delete medication.approvalReason;
        saveMedication.run(medication.id, JSON.stringify(medication));
        record = { ...record, medications: [...record.medications, medication] };
        return change('medication.imported', 'medication', medication.id, record.patient.id, null, medication);
      });
    }
    if (method === 'POST' && route === '/home-medications') {
      roleRequired(role, 'clinician');
      fields(body, homeMedicationFields);
      patient(body.patientId);
      const entry = homeEntry(body, snapshot.records.find(item => item.patient.id === body.patientId), user);
      saveHome.run(entry.id, JSON.stringify(entry));
      return change('homeMedication.recorded', 'homeMedication', entry.id, entry.patientId, null, entry);
    }
    match = route.match(/^\/home-medications\/([^/]+)(\/stop|\/hold|\/resume|\/confirm)?$/);
    if (match && ((method === 'PUT' && !match[2]) || (method === 'POST' && match[2]))) {
      roleRequired(role, 'clinician');
      const record = snapshot.records.find(item => item.homeMedications.some(entry => entry.id === match[1]) && (match[2] || item.patient.id === body?.patientId));
      const current = record && homeMedicationFor(snapshot, record.patient.id, match[1]);
      if (!current) fail(404, 'The home medication was not found for this patient.');
      if (!canRead(user, record.patient.id, snapshot)) fail(403, 'Open this patient’s chart with a reason for access first.');
      const doctorOnly = ['/hold', '/resume', '/confirm'].includes(match[2]) || current.source === 'New prescription';
      if (doctorOnly ? !canPrescribe(user) : !canRecordHomeMedication(user)) fail(403, 'Only doctors change a prescribed medicine.');
      const { expectedVersion, ...input } = body;
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) fail(400, 'Include the home medicine version being changed.');
      if (expectedVersion !== current.version) fail(409, 'This home medicine changed. Review the saved version before continuing.', {
        code: 'version_conflict', current, changedBy: current.updatedBy || null, changedAt: current.updatedAt || null,
      });
      if (current.status !== 'Taking') fail(409, 'Only medicines the patient is taking can be changed or stopped.');
      let updated;
      if (match[2] === '/confirm') {
        // Discharge reconciliation: the doctor keeps this home medicine as it is (a withheld one restarts) for after discharge.
        if (!canPrescribe(user)) fail(403, 'Only doctors and residents confirm the home medication list.');
        fields(input, ['keepHold', 'from', 'fromTime']);
        const { hold, ...rest } = current;
        // SIM12 1W5: "keep withheld in hospital" settles a hold for the stay without restarting it.
        if (input.keepHold !== undefined && (input.keepHold !== true || !hold)) fail(400, 'Only a withheld medicine is kept withheld.');
        // SIM17 HOME-RESTART: a withheld medicine (apixaban) restarts on a set day after discharge.
        if (input.keepHold && (input.from !== undefined || input.fromTime !== undefined)) fail(400, 'A medicine kept withheld has no restart date.');
        const from = restartDetails(input, current);
        updated = input.keepHold ? { ...current, patientId: record.patient.id, hold: { ...hold, keptAt: currentTime(), keptBy: user.name } } : { ...rest, ...from, patientId: record.patient.id, confirmed: { at: currentTime(), by: user.name } };
      } else if (match[2] === '/hold' || match[2] === '/resume') {
        // Withheld during the stay (e.g. before surgery): still the patient's medicine, resumed or reviewed at discharge.
        if (!canPrescribe(user)) fail(403, 'Only doctors and residents withhold a home medicine.');
        if (match[2] === '/hold') {
          fields(input, ['reason']);
          if (current.hold) fail(409, 'This medicine is already withheld.');
          const { confirmed, ...unconfirmed } = current;
          updated = { ...unconfirmed, patientId: record.patient.id, hold: { reason: text(input.reason, 'Reason', 200), at: currentTime(), by: user.name, ...(activeEncounter(record, 'Inpatient') ? { keptAt: currentTime(), keptBy: user.name } : {}) } };
        } else {
          fields(input, ['from', 'fromTime']);
          if (!current.hold) fail(409, 'This medicine is not withheld.');
          const { hold, ...rest } = current;
          updated = { ...rest, ...restartDetails(input, current), patientId: record.patient.id, confirmed: { at: currentTime(), by: user.name } };
        }
      } else if (match[2]) {
        fields(input, ['reason']);
        if (!canRecordHomeMedication(user) || (current.source === 'New prescription' && !canPrescribe(user))) fail(403, 'Only doctors stop a prescribed medicine.');
        updated = { ...current, patientId: record.patient.id, status: 'Stopped', end: currentTime(), stopReason: text(input.reason, 'Stop reason', 200), stoppedBy: user.name };
      } else if (current.nonFormulary && input?.drugId === undefined) {
        // A medicine outside the formulary is changed in place (dose, frequency, details), like a formulary entry.
        fields(input, ['patientId', 'name', 'category', 'dose', 'route', 'frequency', 'indication', 'source', 'changeReason', 'timing', 'from', 'fromTime', 'until', 'givenElsewhere', 'lastTaken']);
        if (!canRecordHomeMedication(user) || ((current.source === 'New prescription' || input.source === 'New prescription') && !canPrescribe(user))) fail(403, 'Only doctors change a prescribed medicine.');
        let draft;
        try { draft = draftOtherHomeMedicine(input, record, current); } catch (error) { fail(error.code ? 409 : 400, error.message); }
        const { timing, from, fromTime, until, givenElsewhere, lastTaken, ...rest } = current;
        updated = { ...rest, ...draft, patientId: record.patient.id, changeReason: text(input.changeReason, 'Change reason', 200), updatedAt: currentTime(), updatedBy: user.name };
      } else {
        fields(input, homeMedicationFields);
        if (current.source === 'New prescription' && !canPrescribe(user)) fail(403, 'Only doctors change a prescribed medicine.');
        updated = homeEntry(input, record, user, current);
      }
      updated = { ...updated, version: current.version + 1, updatedAt: currentTime(), updatedBy: user.name };
      saveHome.run(current.id, JSON.stringify(updated));
      return change({ '/stop': 'homeMedication.stopped', '/hold': 'homeMedication.held', '/resume': 'homeMedication.resumed', '/confirm': 'homeMedication.confirmed' }[match[2]] || 'homeMedication.changed', 'homeMedication', current.id, record.patient.id, current, updated);
    }
    if (method === 'POST' && route === '/infusions') {
      roleRequired(role, 'clinician');
      if (!canAdminister(user)) fail(403, 'Your staff role cannot record medication administration.');
      fields(body, ['patientId', 'medicationId', 'action', 'time', 'rate', 'reason', 'secondCheckerId', 'secondPassword', 'secondCheckToken', 'measuredValue', 'quantity', 'runUntil']);
      patient(body.patientId);
      let saved;
      const infusionBefore = snapshot.records.find(item => item.patient.id === body.patientId), infused = infusionBefore.medications.find(item => item.id === body.medicationId);
      const previousEntry = infused?.infusion ? infusionState(infusionBefore, infused).last : null;
      try { saved = updateInfusion(infusionBefore, body); } catch (error) { fail(400, error.message); }
      const administration = medicationChart.administration(snapshot.records.find(item => item.patient.id === body.patientId), body, user, true);
      const entry = { ...administration, id: `INF-${String(nextId('infusion')).padStart(6, '0')}`, ...saved, by: user.name, recordedAt: currentTime() };
      saveInfusion.run(entry.id, JSON.stringify(entry));
      const infusionRecord = snapshot.records.find(item => item.patient.id === body.patientId);
      medicationChart.issueInfusion(infusionRecord, infusionRecord.medications.find(item => item.id === body.medicationId), entry, user);
      medicationChart.infusionTasks(infusionRecord, infused, entry, previousEntry, user);
      if (entry.nextCheckAt) saveTask.run('TASK-TITRATION-' + entry.id, JSON.stringify({ id: 'TASK-TITRATION-' + entry.id, patientId: entry.patientId, assignedTo: user.id, kind: 'medication', label: 'Infusion protocol: repeat the measurement', body: entry.medicationId, dueAt: entry.nextCheckAt, createdAt: currentTime(), status: 'open', version: 1 }));
      return change('infusion.' + entry.action, 'infusion', entry.id, entry.patientId, null, entry);
    }
    match = route.match(/^\/medications\/([^/]+)\/stop$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      if (!canPrescribe(user)) fail(403, 'Only doctors prescribe medicines.');
      fields(body, ['reason', 'pumpStoppedAt']);
      const record = snapshot.records.find(item => item.medications.some(medication => medication.id === match[1]));
      const current = record && medicationFor(snapshot, record.patient.id, match[1]);
      if (!current) fail(404, 'The prescription was not found.');
      if (!isCurrentMedication(current)) fail(409, 'Only active or scheduled prescriptions can be stopped.');
      const stopped = { ...current, patientId: record.patient.id, status: 'Stopped', end: currentTime(), stoppedBy: user.name, stopReason: text(body.reason, 'Stop reason', 200) };
      // SIM14 5N10: a doctor who stopped the pump too records when, so the infusion does not read "running" until a nurse does.
      let pump = null;
      if (body.pumpStoppedAt !== undefined) {
        if (!canAdminister(user)) fail(403, 'Your staff role cannot record medication administration.');
        if (!current.infusion || !infusionState(record, current).running) fail(409, 'This infusion is not running.');
        const chart = { ...record, medications: record.medications.map(item => item.id === current.id ? stopped : item) };
        try { pump = { id: `INF-${String(nextId('infusion')).padStart(6, '0')}`, ...updateInfusion(chart, { medicationId: current.id, action: 'stopped', time: body.pumpStoppedAt, reason: stopped.stopReason }), by: user.name, recordedAt: currentTime() }; } catch (error) { fail(400, error.message); }
        medicationChart.infusionTasks(chart, stopped, pump, infusionState(record, current).last, user);
      }
      saveMedication.run(current.id, JSON.stringify(stopped));
      const changed = change('medication.stopped', 'medication', current.id, record.patient.id, current, stopped);
      if (!pump) return changed;
      saveInfusion.run(pump.id, JSON.stringify(pump));
      return [changed, change('infusion.stopped', 'infusion', pump.id, pump.patientId, null, pump)];
    }
    match = route.match(/^[/]medications[/]([^/]+)[/](pause|resume)$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      if (!canPrescribe(user)) fail(403, 'Only doctors prescribe medicines.');
      fields(body, match[2] === 'pause' ? ['reason', 'resumeAt'] : []);
      const record = snapshot.records.find(item => item.medications.some(medication => medication.id === match[1]));
      const current = record && medicationFor(snapshot, record.patient.id, match[1]);
      if (!current) fail(404, 'The prescription was not found.');
      let updated;
      if (match[2] === 'pause') {
        if (!['Active', 'Scheduled'].includes(current.status)) fail(409, 'Only active or scheduled prescriptions can be paused.');
        let hold;
        try { hold = pauseMedication(current, body); } catch (error) { fail(400, error.message); }
        updated = { ...current, patientId: record.patient.id, status: 'Paused', holds: [...(current.holds || []), { from: currentTime(), until: hold.until, reason: hold.reason, by: user.name, previousStatus: current.status }] };
      } else {
        if (current.status !== 'Paused') fail(409, 'This prescription is not paused.');
        const now = currentTime(), last = current.holds.at(-1);
        updated = { ...current, status: last.previousStatus, holds: [...current.holds.slice(0, -1), { ...last, until: last.until && Date.parse(last.until) < Date.parse(now) ? last.until : now }] };
      }
      saveMedication.run(current.id, JSON.stringify(updated));
      return change(`medication.${match[2] === 'pause' ? 'paused' : 'resumed'}`, 'medication', current.id, record.patient.id, current, updated);
    }
    if (method === 'POST' && route === '/doses/batch') {
      roleRequired(role, 'clinician');
      if (!canAdminister(user)) fail(403, 'Your staff role cannot record medication administration.');
      fields(body, ['patientId', 'action', 'time', 'reason', 'reasonCode', 'wristband', 'secondCheckerId', 'secondPassword', 'secondCheckToken', 'items']);
      patient(body.patientId);
      if (!['given', 'skipped'].includes(body.action)) fail(400, 'Record the doses as given or skipped.');
      if (!Array.isArray(body.items) || !body.items.length || body.items.length > 50) fail(400, 'Choose 1 to 50 doses.');
      // Each dose is validated against the records saved so far; one failure rolls back the whole round.
      let record = snapshot.records.find(item => item.patient.id === body.patientId);
      return body.items.flatMap(item => {
        fields(item, ['medicationId', 'doseId', 'barcode', 'quantity', 'time']);
        const previous = record.doseRecords.find(entry => entry.id === item.doseId) || null;
        let saved;
        try { saved = updateDose(record, { ...item, action: body.action, time: item.time === undefined ? body.time : item.time, reason: body.reason }); } catch (error) { fail(error.code ? 409 : 400, error.message, error.code ? { code: error.code } : {}); }
        const administration = medicationChart.administration(record, { ...body, ...item, prescribedDose: saved.prescribedDose }, user);
        const after = { ...saved, ...administration, by: user.name, recordedAt: currentTime() };
        medicationChart.administrationTasks(record, after, user);
        saveDose.run(after.id, JSON.stringify(after));
        record = { ...record, doseRecords: [...record.doseRecords.filter(entry => entry.id !== after.id), after] };
        return [change('dose.' + body.action, 'dose', after.id, body.patientId, previous, after), ...doseStock(record, item.medicationId, previous, after, user)];
      });
    }
    if (method === 'POST' && route === '/doses') {
      roleRequired(role, 'clinician');
      if (!canAdminister(user)) fail(403, 'Your staff role cannot record medication administration.');
      const interruption = ['pause', 'resume', 'complete', 'stop'].includes(body.action);
      fields(body, interruption
        ? ['patientId', 'medicationId', 'doseId', 'action', 'time', 'reason', 'timingVersion', ...(body.action === 'resume' ? ['wristband', 'secondCheckerId', 'secondPassword', 'secondCheckToken'] : [])]
        : ['patientId', 'medicationId', 'doseId', 'action', 'time', 'reason', 'barcode', 'wristband', 'secondCheckerId', 'secondPassword', 'secondCheckToken', 'reasonCode', 'quantity', 'painScore', 'glucose', 'endTime', ...(body.action === 'given' ? ['conditionMet', 'conditionEvidence'] : []), 'givenById', 'elsewhere', 'site', 'batch', ...(body.action === 'planned' ? ['timingVersion'] : [])]);
      // SIM12 3N1: late documentation names the nurse who gave the dose; the signed-in user stays the recorder.
      const givenBy = body.givenById === undefined ? null : demoUsers.find(item => item.id === body.givenById && item.id !== user.id && canAdminister(item)) || fail(400, 'Choose the nurse or doctor who gave the dose.');
      if (givenBy && body.action !== 'given') fail(400, 'Choose the nurse or doctor who gave the dose.');
      delete body.givenById;
      patient(body.patientId);
      const record = snapshot.records.find(item => item.patient.id === body.patientId);
      const previous = record.doseRecords.find(item => item.id === body.doseId) || null;
      let saved;
      try { saved = updateDose(record, body); } catch (error) { fail(error.code ? 409 : 400, error.message, error.code ? { code: error.code } : {}); }
      const administration = saved ? medicationChart.administration(record, { ...body, prescribedDose: saved.prescribedDose }, user, false, givenBy) : {};
      // Interruptions sign an event on the existing administration. Do not book stock, create tasks or sign the dose again.
      if (interruption) {
        const event = saved.finish || saved.interruptions.at(-1);
        Object.assign(event, administration, { by: user.name, byId: user.id, recordedAt: currentTime() });
        saved.timingVersion = randomBytes(16).toString('hex');
        saveDose.run(saved.id, JSON.stringify(saved));
        return { ...change('dose.' + body.action, 'dose', saved.id, body.patientId, previous, saved), reason: event.reason };
      }
      const after = saved && { ...saved, ...administration, by: givenBy?.name || user.name, ...(givenBy ? { givenById: givenBy.id, recordedBy: user.name } : {}), recordedAt: currentTime() };
      if (after) medicationChart.administrationTasks(record, after, user);
      if (after) saveDose.run(after.id, JSON.stringify(after)); else deleteDose.run(body.doseId);
      const dose = { ...change('dose.' + body.action, 'dose', body.doseId, body.patientId, previous, after), ...(body.reason ? { reason: body.reason.trim() } : {}) };
      const stock = doseStock(record, body.medicationId, previous, after, user);
      return stock.length ? [dose, ...stock] : dose;
    }
    if (method === 'POST' && route === '/vitals') {
      if (!allows(user, 'recordVitals')) fail(403, 'Your role cannot record observations.');
      roleRequired(role, 'clinician');
      fields(body, ['patientId', 'encounterId', 'round', 'time', 'values']);
      if (Object.hasOwn(body.values || {}, 'weight')) checkFieldChange(user, 'weightKg');
      patient(body.patientId);
      const source = snapshot.records.find(item => item.patient.id === body.patientId);
      const encounterId = body.encounterId === undefined ? activeEncounter(source)?.id ?? null : prescriptionEncounter(source, body.encounterId);
      const encounter = source.encounters.find(item => item.id === encounterId);
      let draft;
      try { draft = draftVitals(encounterObservationRecord(source, encounterId), body, nursing.vitalSigns()); } catch (error) { fail(400, error.message); }
      const set = { id: `OBS-${String(nextId('vitals')).padStart(6, '0')}`, ...draft, encounterId: encounter?.id ?? null, providerId: encounter?.providerId || 'central', by: user.name, recordedAt: currentTime(), status: 'Recorded' };
      saveVitals.run(set.id, JSON.stringify(set));
      const measured = change('vitals.recorded', 'vitals', set.id, set.patientId, null, set);
      // A NEWS2 alert is a work item for the responsible doctor and the patient's nurses, so nobody has to open the chart to see it.
      const alert = news2Alert(set.values, settings(), source.patient, set.time);
      if (!alert) return measured;
      const record = snapshot.records.find(item => item.patient.id === set.patientId), team = careTeamFor(set.patientId, snapshot);
      const doctorId = encounter?.responsibleUserId || team.find(person => person.role === 'doctor')?.id;
      const assignees = [...new Set([doctorId, ...team.filter(person => person.role === 'nurse').map(person => person.id)].filter(Boolean))];
      return [measured].concat(assignees.map(assignedTo => {
        const task = { id: `TASK-NEWS-${set.id}-${assignedTo}`, patientId: set.patientId, assignedTo, kind: 'deterioration', vitalsId: set.id, label: alert.name === 'NEWS2' ? 'NEWS2 alert: review the patient' : 'Bedside PEWS alert: review the patient', body: alert.response, [alert.name === 'NEWS2' ? 'news2' : 'pews']: alert.score, priority: 'High', status: 'open', createdAt: currentTime(), dueAt: set.time, version: 1 };
        saveTask.run(task.id, JSON.stringify(task));
        return change('task.created', 'task', task.id, task.patientId, null, task);
      }));
    }
    if (method === 'POST' && route === '/events') {
      roleRequired(role, 'clinician');
      fields(body, ['patientId', 'eventId', 'status', 'plannedAt', 'indication']);
      const record = patient(body.patientId);
      const previous = snapshot.eventUpdates.find(item => item.patientId === body.patientId && item.eventId === body.eventId) || updateCareEvent(record, body.eventId, {});
      const update = updateCareEvent(record, body.eventId, body);
      saveEvent.run(update.patientId, update.eventId, JSON.stringify(update));
      return change('procedure.updated', 'procedure', update.eventId, update.patientId, previous, update);
    }
    if (method === 'POST' && route === '/staff') {
      // SIM14 1L6: one draw, one step: the laboratory records collection or receipt for the patient's other work items from the same draw too (audited one by one, all or none).
      if (body?.sameDraw !== undefined) {
        const { sameDraw, performingLabId, ...step } = body;
        roleRequired(role, 'laboratory');
        if (step.role !== 'laboratory' || !['Collected', 'Specimen received'].includes(step.status) || !Array.isArray(sameDraw) || !sameDraw.length || sameDraw.length > 20 || sameDraw.some(id => typeof id !== 'string' || id === step.id) || new Set(sameDraw).size !== sameDraw.length) fail(400, 'Choose up to 20 other work items from the same draw.');
        const group = new Set([step.id, ...sameDraw]);
        if (getStaffItems({ role: 'laboratory', ...snapshot }).some(item => item.patientId === step.patientId && group.has(item.id) && item.surgicalSpecimen)) {
          fail(400, 'Record each surgical container separately.');
        }
        return [mutate('POST', '/staff', { ...step, ...(performingLabId === undefined ? {} : { performingLabId }) }, role, user), ...sameDraw.map(id => mutate('POST', '/staff', { ...step, id }, role, user))].flat();
      }
      fields(body, ['id', 'patientId', 'role', 'status', 'reason', 'at', 'lateReason', 'collectedBy', 'site', 'performingLabId', 'wristband']);
      // Ward staff (clinician role) may record specimen collection; every later step belongs to the department.
      const collecting = role === 'clinician' && body.role === 'laboratory' && body.status === 'Collected';
      // X18: the ward undoes a collection recorded on the wrong order, with a reason, until the laboratory receives the sample.
      const uncollecting = role === 'clinician' && body.role === 'laboratory' && body.status === 'Awaiting collection';
      if (!collecting && !uncollecting) roleRequired(role, body.role);
      const department = body.role;
      if (!staffStatuses[department]?.includes(body.status)) fail(400, 'Choose a valid departmental workflow status.');
      const item = getStaffItems({ role: department, ...snapshot }).find(item => item.id === body.id && item.patientId === body.patientId);
      if (!item) fail(404, 'The department work item was not found.');
      if (['Released', 'Cancelled'].includes(item.status)) fail(409, 'Released and cancelled work items are read-only.');
      // Intake owns the destination. A collection, rejection or later status
      // update cannot assign or silently change the performing laboratory.
      const routing = role === 'laboratory' && department === 'laboratory' && item.labRoute === 'external' && body.status === 'Specimen received';
      if (body.performingLabId !== undefined && (!routing || !partnerLab(body.performingLabId))) fail(400, 'Choose a partner laboratory at specimen receipt.');
      const performingLabId = routing ? body.performingLabId || partnerLabs[0].id : item.performingLabId;
      if (collecting && item.status !== 'Awaiting collection') fail(409, 'Only specimens awaiting collection can be marked collected.');
      // SIM13 0E12: an optional wristband scan at collection, checked like a dose's.
      if (body.wristband !== undefined && (!collecting || doseWristband(snapshot.records.find(record => record.patient.id === item.patientId).patient, body.wristband) === null)) fail(409, 'Wrong patient: the wristband does not match this chart.');
      if (uncollecting && item.status !== 'Collected') fail(409, 'Only a collection the laboratory has not yet received can be undone.');
      if (body.status === 'Released' && !item.results.length && !item.report) fail(409, 'A result or report is required before release.');
      const before = currentEntity(snapshot, { entityType: 'workflow', entityId: item.id, patientId: item.patientId, role: department });
      // r5: the filler may give a reason for cancelling (free text or one from the rejection reasons catalogue).
      const reason = body.status === 'Cancelled' && body.reason ? text(body.reason, 'Cancellation reason', 500) : uncollecting ? text(body.reason, 'Reason for undoing the collection', 500) : null;
      // The laboratory and radiology reject an order only with a reason from the rejection reasons catalogue, which the orderer sees.
      if (body.status === 'Cancelled' && role === department && ['laboratory', 'radiology'].includes(department) && !orderBook.config().reasons.some(item => item.label === reason)) fail(400, 'Choose a cancellation reason from the list.');
      // R9: who collected the specimen, and when, stays with the work item through later steps.
      // Collection, receipt, processing (SIM13 0L1) and performance keep the actual time given (default now); receipt also keeps its time through later steps.
      if ((body.at !== undefined || body.lateReason !== undefined) && !['Collected', 'Specimen received', 'In progress', 'Performed'].includes(body.status)) fail(400, 'The request contains an unsupported field.');
      // M6/L4: the collector is whoever drew the sample (a clinic or ward nurse), named when the laboratory records it; receipt of an uncollected sample records its collection too.
      const namesCollector = body.status === 'Collected' || (body.status === 'Specimen received' && !item.collectedAt);
      if ((body.collectedBy !== undefined || body.site !== undefined) && !namesCollector) fail(400, 'The request contains an unsupported field.');
      // E14: where a culture was drawn (vein, line lumen) matters for reading a positive bottle.
      const site = body.site ? text(body.site, 'Collection site', 120) : uncollecting ? null : item.collectionSite || null;
      const lateReason = body.lateReason ? text(body.lateReason, 'Late-entry reason', 200) : '';
      let at = currentTime();
      if (body.at !== undefined) try { at = actualTime(body.at, at, body.status === 'Collected' ? null : body.status === 'In progress' && item.receivedAt || item.collectedAt, lateReason); } catch (error) { fail(400, error.message); }
      const collectedBy = body.collectedBy ? text(body.collectedBy, 'Collected by', 120) : body.status === 'Collected' ? user.name : null;
      // Receipt of a sample nobody marked collected keeps the named collector; its collection time stays unknown (the planned time stands).
      // In fixed mode the audit sequence adds milliseconds to at. A sample collected now must already be visible at the clinical clock time.
      const collectedAt = body.at === undefined ? getDemoNow() : at;
      const collected = uncollecting ? {} : { ...(body.status === 'Collected' ? { ...(collectedBy ? { collectedBy } : {}), collectedAt } : { ...(collectedBy || item.collectedBy ? { collectedBy: collectedBy || item.collectedBy } : {}), ...(item.collectedAt ? { collectedAt: item.collectedAt } : {}) }), ...(body.status === 'Specimen received' ? { receivedAt: at } : item.receivedAt ? { receivedAt: item.receivedAt } : {}) };
      saveStaff.run(item.id, JSON.stringify(withWorkflowHistory(snapshot.staffUpdates.find(row => row.id === item.id && row.patientId === item.patientId), { id: item.id, patientId: item.patientId, role: department, status: body.status, by: user.name, at, ...collected, ...(performingLabId ? { performingLabId } : {}), ...(reason ? { reason } : {}), ...(site ? { collectionSite: site } : {}), ...(lateReason && Date.parse(currentTime()) - Date.parse(at) > 86400000 ? { lateReason } : {}) })));
      // SIM16 (owner decision 8): an urgent or emergency examination, once performed, is announced to the reporting radiologists.
      if (department === 'radiology' && body.status === 'Performed' && item.status !== 'Performed' && ['Urgent', 'Emergency'].includes(item.priority))
        for (const person of allStaff().filter(person => person.id !== user.id && allows(person, 'reportImaging'))) teamwork.notice(person.id, 'Urgent study performed', item.id);
      const repeats = [];
      if (item.orderId && body.status === 'Cancelled') {
        const order = orderById(snapshot, item.orderId);
        // A specimen the laboratory rejects after collection is collected again: a replacement order for now, linked both ways.
        const repeat = department === 'laboratory' && role === 'laboratory' && item.status !== 'Awaiting collection' ? (({ id, status, cancelReason, cancelledBy, version, updatedBy, updatedAt, seriesId, seriesIndex, repeat: series, repeatedBy, ...rest }) => ({ ...rest, id: `ORD-${String(nextId('order')).padStart(4, '0')}`, timing: 'now', scheduledAt: at, createdAt: at, status: 'ordered', repeatOf: order.id, repeatReason: reason || 'Specimen rejected' }))(order) : null;
        const cancelled = { ...order, status: 'cancelled', ...(reason ? { cancelReason: reason } : {}), ...(repeat ? { repeatedBy: repeat.id } : {}) };
        saveOrder.run(JSON.stringify(cancelled), order.id);
        if (repeat) { insertOrder.run(repeat.id, JSON.stringify(repeat)); repeats.push(change('order.created', 'order', repeat.id, repeat.patientId, null, repeat)); }
      }
      const linked = department === 'laboratory' && item.orderId && item.status === 'Awaiting collection' && body.status !== 'Cancelled' ? linkOrder(orderById(snapshot, item.orderId), snapshot, user, at) : [];
      const after = currentEntity(selectedSnapshot([item.patientId]), { entityType: 'workflow', entityId: item.id, patientId: item.patientId, role: department });
      const entry = collecting || uncollecting ? { ...change(collecting ? 'specimen.collected' : 'specimen.collection-undone', 'workflow', item.id, item.patientId, before, after), workflowRole: department } : change('workflow.updated', 'workflow', item.id, item.patientId, before, after);
      // The filler's rejection is announced by the notification rules (the ward for a laboratory sample, the orderer for imaging).
      const rejected = body.status === 'Cancelled' && role === department && (department === 'radiology' || repeats.length) ? orderBook.notifyOrder(department === 'laboratory' ? 'Laboratory order rejected' : 'Imaging order rejected', patient(item.patientId), item.requester || radiology.payload(null).imagingOrders.find(order => order.id === item.imagingOrderId)?.requester, item.label, reason || '', { orderKind: department === 'laboratory' ? 'laboratory' : 'imaging', orderId: item.orderId || item.imagingOrderId }) : [];
      return linked.length || repeats.length || rejected.length ? [entry, ...linked, ...repeats, ...rejected] : entry;
    }
    const diagnosisChange = diagnoses.mutate(method, route, body, role, user, snapshot);
    if (diagnosisChange) return diagnosisChange;
    match = route.match(/^\/revisions\/(REV-\d+)\/revert$/);
    if (method === 'POST' && match) {
      fields(body, ['confirmOrders']);
      const row = db.prepare('SELECT id,data FROM audit WHERE id=?').get(Number(match[1].slice(4)));
      if (!row) fail(404, 'The revision was not found.');
      const entry = { id: `REV-${String(row.id).padStart(6, '0')}`, ...JSON.parse(row.data) };
      const { current, restored, linked } = reversal(entry, snapshot, role, user);
      // A cancelled admission takes its open orders with it, so nothing stays on a worklist (confirmed by the user).
      const ordersCancelled = entry.entityType === 'encounter' ? orderBook.afterAdmissionCancel(entry, body, user, snapshot) : [];
      let restoredDetails = [];
      if (entry.action === 'patient.merged') return { ...emergency.unmerge(entry, user), reverts: entry.id };
      if (entry.entityType === 'diagnosis') { diagnoses.save(restored); return { ...change('diagnosis.reverted', 'diagnosis', entry.entityId, entry.patientId, current, restored), reverts: entry.id }; }
      if (entry.entityType === 'note') {
        if (restored.kind === 'medical-history' && current.status === 'Voided' && restored.status !== 'Voided' && !restored.addendumTo) {
          const record = chartRecord(snapshot, entry.patientId);
          const visit = record.encounters.find(item => item.id === restored.encounterId);
          if (historyForVisit(record, visit, restored.historyVisit, restored.id)) fail(409, 'A medical history already exists for this department visit.');
        }
        restored.updatedAt = currentTime();
        saveNote.run(JSON.stringify(restored), entry.entityId);
      } else if (entry.entityType === 'order') {
        saveOrder.run(JSON.stringify(restored), entry.entityId);
        clearOrderWorkflow.run(`order:${entry.patientId}:${entry.entityId}`);
      } else if (entry.entityType === 'procedure') {
        saveEvent.run(entry.patientId, entry.entityId, JSON.stringify(restored));
      } else if (entry.entityType === 'encounter') {
        restoredDetails = adt.restore(entry, restored, snapshot);
      } else if (combinedAllergyRevision(entry)) {
        for (const field of allergyFields) saveDetail.run(entry.patientId, field, JSON.stringify(restored[field]));
      } else if (patientDetailTypes.includes(entry.entityType)) {
        if (entry.entityType === 'directives' && !decidesLimits(user)) fail(403, 'Only doctors and residents record treatment limitations.');
        if (entry.entityType === 'observationTimes') saveObservationTimeHistory(snapshot.records.find(item => item.patient.id === entry.patientId), restored, entry.observationPlanBefore?.frequency);
        saveDetail.run(entry.patientId, entry.entityType, JSON.stringify(restored));
        const release = entry.entityType === 'location' && reversibleCleaning(entry, snapshot);
        if (release) {
          if (release.previous) saveBedStatus.run(release.bedId, JSON.stringify({ status: release.previous }));
          else db.prepare('DELETE FROM bed_statuses WHERE bed_id=?').run(release.bedId);
          restoredDetails.push({ ...change('bed.updated', 'bed', release.bedId, release.wardId,
            { status: 'Cleaning' }, { status: 'Occupied' }), reverts: release.revision });
        }
      } else if (entry.entityType === 'vitals') {
        saveVitals.run(entry.entityId, JSON.stringify(restored));
      } else if (entry.entityType === 'infusion') {
        saveInfusion.run(entry.entityId, JSON.stringify(restored));
      } else if (entry.entityType === 'homeMedication') {
        restored.version = (current.version ?? 1) + 1;
        saveHome.run(entry.entityId, JSON.stringify(restored));
      } else if (entry.entityType === 'medication') {
        saveMedication.run(entry.entityId, JSON.stringify(restored));
        if (linked) saveMedication.run(linked.restored.id, JSON.stringify(linked.restored));
      } else {
        saveStaff.run(entry.entityId, JSON.stringify(withWorkflowHistory(snapshot.staffUpdates.find(row => row.id === entry.entityId && row.patientId === entry.patientId), { id: entry.entityId, patientId: entry.patientId, role: entry.workflowRole || role, status: restored.status, ...(restored.performingLabId ? { performingLabId: restored.performingLabId } : {}), at: currentTime(), by: user.name })));
        if (restored.order) saveOrder.run(JSON.stringify(restored.order), restored.order.id);
      }
      const reverted = { ...change(`${entry.entityType}.reverted`, entry.entityType, entry.entityId, entry.patientId, current, restored), reverts: entry.id, ...(entry.entityType === 'observationTimes' ? { observationPlanBefore: activeObservationPlan(snapshot.records.find(item => item.patient.id === entry.patientId)) || null } : {}), ...(entry.workflowRole ? { workflowRole: entry.workflowRole } : {}) };
      if (ordersCancelled.length || restoredDetails.length) return [reverted, ...ordersCancelled, ...restoredDetails];
      return linked ? [reverted, { ...change('medication.reverted', 'medication', linked.restored.id, entry.patientId, linked.current, linked.restored), reverts: entry.id }] : reverted;
    }
    match = route.match(/^\/teams(?:\/([^/]+))?$/);
    if (match && ((method === 'POST' && !match[1]) || (method === 'PUT' && match[1]))) {
      roleRequired(role, 'clinician');
      if (!canManageCare(user)) fail(403, 'Only doctors and nurses can change care teams.');
      fields(body, ['name', 'memberIds']);
      const before = match[1] ? snapshot.teams.find(team => team.id === match[1]) : null;
      if (match[1] && !before) fail(404, 'The care team was not found.');
      const name = text(body.name, 'Team name', 80);
      if (snapshot.teams.some(team => team.id !== before?.id && team.name.toLowerCase() === name.toLowerCase())) fail(409, 'Another care team already uses this name.');
      const memberIds = staffIds(body.memberIds, 'team member', demoUsers.map(person => person.id));
      if (!memberIds.length) fail(400, 'A care team needs at least one member.');
      // Joining a team gives its patients' charts, so people do not add themselves; a department head or an administrator does.
      if (before && memberIds.includes(user.id) && !before.memberIds.includes(user.id) && !isAdmin(user) && !user.headOf) fail(403, 'Ask a department head or an administrator to add you to this care team.');
      const team = { id: before?.id || `TEAM-${String(nextId('team')).padStart(6, '0')}`, name, memberIds, ...(before?.wardId ? { wardId: before.wardId } : {}) };
      saveTeam.run(team.id, JSON.stringify(team));
      // Team history is keyed by team id: a membership change applies to every patient the team cares for.
      return change(before ? 'team.updated' : 'team.created', 'team', team.id, team.id, before, team);
    }
    match = route.match(/^\/patients\/([^/]+)\/care-team$/);
    if (method === 'PUT' && match) {
      roleRequired(role, 'clinician');
      if (!canManageCare(user)) fail(403, 'Only doctors and nurses can change care teams.');
      fields(body, ['teamIds', 'staffIds']);
      const record = patient(match[1]);
      const assignment = { patientId: record.patient.id, teamIds: staffIds(body.teamIds, 'team', snapshot.teams.map(team => team.id)), staffIds: staffIds(body.staffIds, 'staff member', demoUsers.map(person => person.id)) };
      saveAssignment.run(assignment.patientId, JSON.stringify(assignment));
      return change('assignment.updated', 'assignment', assignment.patientId, assignment.patientId, snapshot.assignments.find(item => item.patientId === assignment.patientId) || null, assignment);
    }
    // A second doctor confirms the current treatment limitation decision with their own name and time.
    match = route.match(/^\/patients\/([^/]+)\/details\/directives\/confirm$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      fields(body, []);
      if (!decidesLimits(user)) fail(403, 'Only doctors and residents record treatment limitations.');
      const record = snapshot.records.find(item => item.patient.id === patient(match[1]).patient.id), before = record.patient.directives;
      if (!before) fail(404, 'No treatment limitation is recorded.');
      if (before.confirmedBy) fail(409, 'This decision is already confirmed.');
      if (before.decidedBy === user.name) fail(409, 'A second doctor confirms the decision.');
      const after = { ...before, confirmedBy: user.name, confirmedAt: currentTime() };
      saveDetail.run(record.patient.id, 'directives', JSON.stringify(after));
      return change('directives.confirmed', 'directives', `${record.patient.id}-directives`, record.patient.id, before, after);
    }
    match = route.match(/^\/patients\/([^/]+)\/details\/([^/]+)$/);
    if (method === 'PUT' && match) {
      roleRequired(role, 'clinician');
      const field = match[2];
      fields(body, field === 'observationTargets' ? ['value', 'hourlyUrine', 'encounterId'] : ['value']);
      // SIM17: contact details and contact persons have their own right (the social worker records them).
      if (!allows(user, ['contact', 'contacts'].includes(field) ? 'recordContacts' : 'editPatient')) fail(403, 'Your role cannot edit patient details.');
      if (!patientDetailTypes.includes(field)) fail(404, 'This patient detail cannot be edited.');
      const record = snapshot.records.find(item => item.patient.id === patient(match[1]).patient.id);
      if (field === 'careProfile' && !canDocumentTheatre(user)) fail(403, 'Only doctors, residents and nurses change care profiles.');
      if (field === 'directives' && !decidesLimits(user)) fail(403, 'Only doctors and residents record treatment limitations.');
      if (field === 'observationTargets' && !allows(user, 'prescribe')) fail(403, 'Only doctors and residents set observation targets.');
      const current = field === 'weightKg' ? manualWeights.get(record) : record.patient[field] ?? null;
      checkFieldChange(user, field, current, body.value);
      if (field === 'allergies' && body.value && typeof body.value === 'object' && !Array.isArray(body.value)) {
        fields(body.value, ['entries']);
        const entries = caseDetailValue('allergyDetails', body.value.entries);
        const listed = entries.filter(entry => entry.certainty !== 'Refuted').map(entry => allergySummary(entry));
        const before = allergyState(record.patient), after = { allergies: listed.length ? listed : [emptyListText.allergies], allergyDetails: entries };
        if (isDeepStrictEqual(before, after)) fail(400, 'No changes to save.');
        for (const key of allergyFields) saveDetail.run(record.patient.id, key, JSON.stringify(after[key]));
        return change('allergies.updated', 'allergies', `${record.patient.id}-allergies`, record.patient.id, before, after);
      }
      let input = body.value;
      if (field === 'contact' && input && typeof input === 'object' && !Array.isArray(input)) {
        // Only merge editable fields. Derived address data is rebuilt from the saved text.
        const { addressDetails: previousMatch, ...contact } = current || {};
        input = { ...contact, ...input };
      }
      // SIM13 2N12: leaving for and returning from a temporary location may be back-dated.
      let movedAt = null;
      if (field === 'location' && input && typeof input === 'object' && Object.hasOwn(input, 'at')) { const { at, ...rest } = input; input = rest; movedAt = noteEventTime(at, currentTime()); }
      let after = patientDetailValue(field, input, record, snapshot);
      // SIM17 owner decision: recording contacts never grants, moves or removes portal proxy access; that needs editPatient.
      const proxyOf = contact => contact?.nextOfKin?.portalProxy === true ? [contact.nextOfKin.name, contact.nextOfKin.phone] : null;
      if (field === 'contact' && !allows(user, 'editPatient') && !isDeepStrictEqual(proxyOf(current), proxyOf(after))) fail(403, 'Only staff who can edit patient details change portal proxy access.');
      if (field === 'location' && after.away) after = { ...after, away: { ...after.away, since: movedAt || currentTime(), by: user.name } };
      else if (field === 'location' && current?.away && after.ward === current.ward && after.bed === current.bed) {
        const until = movedAt || currentTime();
        if (Date.parse(until) < Date.parse(current.away.since)) fail(400, 'The return time must be after the patient left.');
        after = { ...after, lastAway: { ...current.away, until, returnedBy: user.name } };
      } else if (movedAt) fail(400, 'A time is only recorded for a temporary location.');
      const before = current;
      if (field === 'directives' && after) {
        if (after.consiliumId && !orderBook.payload(user).consilia.some(item => item.id === after.consiliumId && item.patientId === record.patient.id)) fail(400, 'Choose a consilium of this patient.');
        // A second doctor's confirmation stays while the decision itself is unchanged.
        const decision = value => value && JSON.stringify([value.resuscitation, value.limitations, value.decidedAt || value.decidedOn, value.decidedBy]);
        if (before?.confirmedBy && decision(before) === decision(after)) after = { ...after, confirmedBy: before.confirmedBy, confirmedAt: before.confirmedAt };
      }
      const urine = field === 'observationTargets' && body.hourlyUrine !== undefined
        ? nursing.mutate('POST', `/nursing/patients/${record.patient.id}/urine-monitoring`, { enabled: body.hourlyUrine, encounterId: body.encounterId }, role, user, snapshot) : null;
      if (urine && isDeepStrictEqual(after, before)) return urine;
      if (isDeepStrictEqual(after, before) && field !== 'allergyDetails' && !(field === 'observationTimes' && activeObservationPlan(record)?.frequency)) fail(400, 'No changes to save.');
      if (field === 'observationTimes') saveObservationTimeHistory(record, after);
      saveDetail.run(record.patient.id, field, JSON.stringify(after));
      const detailChange = { ...change(`${field}.updated`, field, `${record.patient.id}-${field}`, record.patient.id, before, after), ...(field === 'weightKg' ? { manual: true } : {}), ...(field === 'observationTimes' ? { observationPlanBefore: activeObservationPlan(record) || null } : {}) };
      return urine ? [detailChange, urine] : detailChange;
    }
    match = route.match(/^\/admin\/settings\/([^/]+)$/);
    if (method === 'PUT' && match) {
      if (!isAdmin(user)) fail(403, 'Only administrators can change organisation settings.');
      const key = match[1];
      if (!Object.hasOwn(settingDefinitions, key)) fail(404, 'The setting was not found.');
      fields(body, ['value']);
      const current = settings();
      const error = settingError(key, body.value, { ...current, environment: ops.environment });
      if (error) fail(400, error);
      if (isDeepStrictEqual(current[key], body.value)) fail(400, 'No changes to save.');
      const before = { [key]: current[key] }, after = { [key]: body.value };
      if (key === 'aiProvider' && body.value !== 'off') {
        const models = settingDefinitions.aiModel.options({ ...current, aiProvider: body.value });
        if (!models.some(([id]) => id === current.aiModel)) {
          before.aiModel = current.aiModel;
          after.aiModel = models[0][0];
        }
      }
      saveSettings.run(JSON.stringify({ ...storedSettings(), ...after }));
      return change('settings.updated', 'settings', key, 'admin', before, after);
    }
    match = route.match(/^\/admin\/users\/([^/]+)\/card(\/block)?$/);
    if (match && ((method === 'PUT' && !match[2]) || (method === 'POST' && match[2]))) {
      if (!isAdmin(user)) fail(403, 'Only administrators can change staff access.');
      const target = demoUsers.find(person => person.id === match[1]);
      if (!target) fail(404, 'The staff member was not found.');
      const { accessCard, ...profile } = storedProfile(target.id), before = accessCard ? { card: accessCard.blocked ? 'blocked' : 'active' } : { card: null };
      if (match[2]) {
        fields(body, []);
        if (!accessCard || accessCard.blocked) fail(409, 'This staff member has no active access card.');
        // The hash stays, so the lost card keeps being refused and cannot be registered to someone else.
        saveProfile.run(target.id, JSON.stringify({ ...profile, accessCard: { ...accessCard, blocked: true, blockedAt: currentTime(), blockedBy: user.name } }));
        return change('user.cardBlocked', 'user', target.id, 'admin', before, { card: 'blocked' });
      }
      fields(body, ['cardNumber']);
      const hash = cardHash(body.cardNumber), holder = cardHolder.get(hash)?.user_id;
      if (holder && holder !== target.id) fail(409, 'This access card is registered to another account.');
      if (holder === target.id && !accessCard.blocked) fail(400, 'No changes to save.');
      if (holder === target.id) fail(409, 'This card is blocked. Register a new card.');
      saveProfile.run(target.id, JSON.stringify({ ...profile, accessCard: { hash, registeredAt: currentTime(), registeredBy: user.name } }));
      return change(accessCard ? 'user.cardReplaced' : 'user.cardRegistered', 'user', target.id, 'admin', before, { card: 'active' });
    }
    match = route.match(/^\/admin\/users\/([^/]+)(\/clear-password)?$/);
    if (match && ((method === 'PUT' && !match[2]) || (method === 'POST' && match[2]))) {
      if (!isAdmin(user)) fail(403, 'Only administrators can change staff access.');
      const target = demoUsers.find(person => person.id === match[1]);
      if (!target) fail(404, 'The staff member was not found.');
      if (match[2]) {
        fields(body, []);
        const { passwordHash, ...profile } = storedProfile(target.id);
        // Where the shared password exists the account falls back to it; elsewhere it gets a one-time password, shown once to the administrator.
        if (demoSignIn()) {
          if (!passwordHash) fail(409, 'This account already uses the demo password.');
          saveProfile.run(target.id, JSON.stringify(profile));
        } else {
          const oneTime = randomBytes(12).toString('base64url');
          issuedPasswords.set(body, oneTime);
          saveProfile.run(target.id, JSON.stringify({ ...profile, passwordHash: hashPassword(oneTime) }));
        }
        // Whoever held the old password loses the sessions it opened.
        deleteUserSessions.run(target.id);
        return change('user.passwordCleared', 'user', target.id, 'admin', { hasPassword: Boolean(passwordHash) }, { hasPassword: !demoSignIn(), oneTime: !demoSignIn() });
      }
      // One role (`role`, as before) or several (`roles`); extra and removed rights and an own inactivity time are optional.
      fields(body, ['role', 'roles', 'admin', 'headOf', 'wardId', 'grants', 'revokes', 'idleMinutes', 'disabled', 'personalCode']);
      const known = security.roles(), rights = list => list === undefined || (Array.isArray(list) && list.every(key => Object.hasOwn(permissionDefinitions, key)) && new Set(list).size === list.length);
      const roleIds = body.roles ?? (body.role === undefined ? undefined : [body.role]);
      if (!Array.isArray(roleIds) || !roleIds.length || new Set(roleIds).size !== roleIds.length || roleIds.some(id => !known.some(role => role.id === id))) fail(400, 'Choose a known staff role.');
      if (typeof body.admin !== 'boolean') fail(400, 'Choose whether the account is an administrator.');
      if (body.headOf !== null && !departments.some(department => department.id === body.headOf)) fail(400, 'Choose a known department.');
      if (body.headOf && body.headOf !== storedAccessOf(target).headOf && leadershipRows().some(row => !row.wardId && row.userId === target.id && row.unitId !== body.headOf && (!row.end || Date.parse(row.end) > Date.parse(getDemoNow())))) fail(409, 'Leadership appointments overlap.');
      if (body.wardId === null && !medicalAccount(security.access({ ...storedAccessOf(target), roles: roleIds }, known))) fail(400, 'Choose a known ward.');
      if (body.wardId != null && !departments.some(department => department.wards.some(ward => ward.id === body.wardId))) fail(400, 'Choose a known ward.');
      if (!rights(body.grants) || !rights(body.revokes)) fail(400, 'Choose rights from the list.');
      if (body.idleMinutes !== undefined && body.idleMinutes !== null && !(Number.isInteger(body.idleMinutes) && body.idleMinutes >= 1 && body.idleMinutes <= 720)) fail(400, 'Enter a whole number from 1 to 720, or leave it empty.');
      if (body.disabled !== undefined && typeof body.disabled !== 'boolean') fail(400, 'Choose whether the account is disabled.');
      // The person's personal code (null removes it): their settings then follow them between the hospitals where an
      // administrator entered the same code. Never set by the person, or anyone could claim a colleague's settings.
      if (body.personalCode !== undefined && body.personalCode !== null) {
        if (!parsePersonalCode(body.personalCode)) fail(400, 'Enter a valid personal code.');
        if (demoUsers.some(person => person.id !== target.id && storedAccess(person.id).personalCode === body.personalCode)) fail(409, 'Another account has this personal code.');
      }
      const before = storedAccessOf(target), after = { ...before, ...(body.disabled === undefined ? {} : { disabled: body.disabled }), ...(body.personalCode === undefined ? {} : { personalCode: body.personalCode }), roles: roleIds, admin: body.admin, headOf: body.headOf, ...(body.wardId === undefined ? {} : { wardId: body.wardId }), grants: body.grants ?? before.grants, revokes: body.revokes ?? before.revokes, idleMinutes: body.idleMinutes === undefined ? before.idleMinutes : body.idleMinutes };
      validateWorkAreas(after, known);
      if (isDeepStrictEqual(before, after)) fail(400, 'No changes to save.');
      if (before.admin && (!after.admin || after.disabled) && !demoUsers.some(person => person.id !== target.id && accessOf(person).admin && !accessOf(person).disabled)) fail(409, 'At least one administrator is required.');
      if (after.disabled) deleteUserSessions.run(target.id);
      saveAccess.run(target.id, JSON.stringify(after));
      sync.staffChanged();
      return change('user.accessUpdated', 'user', target.id, 'admin', before, after);
    }
    match = route.match(/^\/admin\/roles\/([^/]+)$/);
    if (method === 'PUT' && match) {
      if (!isAdmin(user)) fail(403, 'Only administrators can change roles.');
      fields(body, ['label', 'basedOn', 'permissions', 'adGroup', 'idleMinutes', 'studyIds', 'fieldAccess', 'documentAccess', 'chatModels', 'chatEffort']);
      const { before, after } = security.saveRole(match[1], body, fail);
      if (before && before.basedOn !== after.basedOn) {
        const definitions = security.roles();
        for (const person of demoUsers) {
          const account = storedAccessOf(person);
          if (account.roles.includes(after.id)) validateWorkAreas(account, definitions);
        }
      }
      return change(before ? 'role.updated' : 'role.created', 'role', match[1], 'admin', before, after);
    }
    // /beds/:id sets a free bed's status; /beds/:id/layout also renames the bed and moves it on the ward's floor plan.
    match = route.match(/^\/beds\/([^/]+?)(\/layout)?$/);
    if (method === 'PUT' && match) {
      const layout = Boolean(match[2]);
      fields(body, layout ? ['number', 'x', 'y', 'status'] : ['status']);
      const bed = findBed(match[1]);
      if (!bed) fail(404, 'The bed was not found.');
      const wardBeds = getWardBeds(bed.ward.id, snapshot.records, snapshot.bedStatuses), current = wardBeds.find(item => item.id === match[1]);
      const cleaned = !layout && current.status === 'Cleaning' && body.status === 'Available' && canFinishCleaning(user, bed.department.id);
      if (!canManageBeds(user, bed.department.id) && !cleaned) fail(403, layout ? 'Only the department head or an administrator can change the ward plan.' : 'Only the department head or an administrator can change bed status.');
      const status = layout ? body.status ?? current.status : body.status, changes = [];
      if (status !== current.status) {
        if (!settableBedStatuses.includes(status)) fail(400, 'Choose a known bed status.');
        if (current.patient) fail(409, 'An occupied bed keeps its status until the patient moves.');
      }
      let id = current.id;
      if (layout) {
        if (!validBedName(body.number)) fail(400, 'A bed name has up to 8 letters and digits with at most one hyphen, like 12, 4-1 or INT-2.');
        if (![body.x, body.y].every(value => typeof value === 'number' && value >= 0 && value <= 100)) fail(400, 'Place the bed inside the ward plan.');
        const before = { number: current.number, x: current.x, y: current.y }, after = { number: body.number, x: Math.round(body.x * 10) / 10, y: Math.round(body.y * 10) / 10 };
        if (after.number !== before.number) {
          capacity.checkBed(bed.ward.id, before.number, snapshot);
          if (wardBeds.some(item => item.number === after.number)) fail(409, 'Another bed in this ward has this name.');
          if (current.patient || beds.bookings().some(item => item.status === 'Booked' && item.ward === bed.ward.label && item.bed === before.number)) fail(409, 'Rename a bed while it is free and has no open booking.');
          // The bed's saved status and bed profile follow it to the new name.
          id = `${bed.ward.id}-${after.number}`;
          renameBedStatus.run(id, current.id);
          orderBook.renameBed(bedLabel(bed.ward.label, before.number), bedLabel(bed.ward.label, after.number), user);
        }
        if (Object.keys(after).some(key => after[key] !== before[key])) {
          saveWardLayout.run(bed.ward.id, JSON.stringify({ rooms: wardRooms(bed.ward.id), beds: wardLayout(bed.ward.id).map(item => item.number === before.number ? { ...item, ...after } : item) }));
          changes.push(change('bed.placed', 'bed', id, `ward:${bed.ward.id}`, before, after));
        }
      }
      if (status !== current.status) {
        saveBedStatus.run(id, JSON.stringify({ status }));
        changes.push(change('bed.updated', 'bed', id, `ward:${bed.ward.id}`, { status: current.status }, { status }));
      }
      if (!changes.length) fail(400, 'No changes to save.');
      return changes;
    }
    // Rooms, added beds and removed beds of a ward's floor plan; renaming and moving a bed is /beds/:id/layout above.
    match = route.match(/^\/wards\/([^/]+)\/(rooms|beds)$/) || route.match(/^\/beds\/([^/]+?)\/(remove)$/);
    if (method === (match?.[2] === 'rooms' ? 'PUT' : 'POST') && match) {
      const removing = match[2] === 'remove', found = removing ? findBed(match[1]) : null;
      const department = departments.find(item => item.wards.some(ward => ward.id === (found ? found.ward.id : match[1]))), ward = found?.ward || department?.wards.find(item => item.id === match[1]);
      if (!ward || department.emergency) fail(404, removing ? 'The bed was not found.' : 'The ward was not found.');
      if (!canManageBeds(user, department.id)) fail(403, 'Only the department head or an administrator can change the ward plan.');
      const wardBeds = getWardBeds(ward.id, snapshot.records, snapshot.bedStatuses), rooms = wardRooms(ward.id), save = (newRooms, newBeds) => saveWardLayout.run(ward.id, JSON.stringify({ rooms: newRooms, beds: newBeds }));
      const position = value => typeof value === 'number' && value >= 0 && value <= 100 ? Math.round(value * 10) / 10 : fail(400, 'Place the bed inside the ward plan.');
      if (match[2] === 'rooms') {
        fields(body, ['rooms', 'before']);
        if (!Array.isArray(body.rooms) || body.rooms.length > 100) fail(400, 'Send the ward’s rooms as a list of at most 100.');
        const after = body.rooms.map(room => {
          fields(room, ['label', 'kind', 'x', 'y', 'w', 'h']);
          if (typeof room.label !== 'string' || room.label.length > 40 || /[\u0000-\u001f\u007f]/.test(room.label)) fail(400, 'A room name has up to 40 characters.');
          if (!roomKinds.includes(room.kind)) fail(400, 'Choose a known room kind.');
          const [x, y, w, h] = ['x', 'y', 'w', 'h'].map(key => typeof room[key] === 'number' ? Math.round(room[key] * 10) / 10 : NaN);
          // A tenth of a percent of rounding is allowed past the edge.
          if (!(x >= 0 && y >= 0 && w >= 1 && h >= 1 && x + w <= 100.1 && y + h <= 100.1)) fail(400, 'Place the room inside the ward plan.');
          return { label: room.label.trim(), kind: room.kind, x, y, w, h };
        });
        // The editor sends the rooms it started from, so a plan someone else changed meanwhile is not overwritten.
        const key = list => JSON.stringify(Array.isArray(list) ? list.map(room => [room?.label, room?.kind, room?.x, room?.y, room?.w, room?.h]) : null);
        if (key(body.before) !== key(rooms)) fail(409, 'Someone else changed this plan. Reload it and try again.');
        if (key(after) === key(rooms)) fail(400, 'No changes to save.');
        save(after, wardLayout(ward.id));
        return [change('ward.rooms', 'bed', ward.id, `ward:${ward.id}`, { rooms }, { rooms: after })];
      }
      if (removing) {
        fields(body, []);
        const current = wardBeds.find(item => item.id === match[1]);
        if (current.patient || beds.bookings().some(item => item.status === 'Booked' && item.ward === ward.label && item.bed === current.number)) fail(409, 'Remove a bed while it is free and has no open booking.');
        capacity.checkBed(ward.id, current.number, snapshot);
        save(rooms, wardLayout(ward.id).filter(item => item.number !== current.number));
        deleteBedStatus.run(current.id);
        orderBook.renameBed(bedLabel(ward.label, current.number), null, user);
        return [change('bed.removed', 'bed', current.id, `ward:${ward.id}`, { number: current.number, x: current.x, y: current.y }, null)];
      }
      fields(body, ['number', 'x', 'y', 'temporary']);
      if (body.temporary !== undefined && typeof body.temporary !== 'boolean') fail(400, 'Choose whether this bed is temporary.');
      if (!validBedName(body.number)) fail(400, 'A bed name has up to 8 letters and digits with at most one hyphen, like 12, 4-1 or INT-2.');
      if (wardBeds.some(item => item.number === body.number)) fail(409, 'Another bed in this ward has this name.');
      const added = { number: body.number, x: position(body.x), y: position(body.y), ...(body.temporary ? { temporary: true } : {}) };
      save(rooms, [...wardLayout(ward.id), { ...added, status: 'Available' }]);
      // A bed of this name removed earlier may have left a status behind.
      deleteBedStatus.run(`${ward.id}-${added.number}`);
      return [change('bed.added', 'bed', `${ward.id}-${added.number}`, `ward:${ward.id}`, null, added)];
    }
    if (method === 'POST' && route === '/reset') {
      roleRequired(role);
      // Deleting workspace data is blocked for everyone but administrators, and needs a reason kept in every reset entry.
      if (!isAdmin(user)) fail(403, 'Only administrators can reset the demo.');
      fields(body, ['reason']);
      const reason = text(body.reason, 'Reason for the reset', 200);
      // Preserve the before-images in the same transaction, one page at
      // a time. Any failure rolls back both the audit and the reset.
      for (const page of chartBatches()) for (const record of page.records) {
        const patientId = record.patient.id;
        const before = { notes: record.notes.filter(note => note.editable), medications: record.medications.filter(item => item.patientId), doseRecords: record.doseRecords, homeMedications: record.homeMedications.filter(item => item.patientId), infusionEvents: record.infusionEvents, vitals: record.vitals.filter(item => item.id.startsWith('OBS-')), orders: page.orders.filter(order => order.patientId === patientId), eventUpdates: page.eventUpdates.filter(item => item.patientId === patientId), staffUpdates: page.staffUpdates.filter(item => item.patientId === patientId), tasks: page.tasks.filter(task => task.patientId === patientId) };
        appendAudit({ ...change('workspace.reset', 'workspace', patientId, patientId, before, { notes: [], medications: [], doseRecords: [], homeMedications: [], infusionEvents: [], vitals: [], orders: [], eventUpdates: [], staffUpdates: [], tasks: workTasks.filter(task => task.patientId === patientId) }), changeReason: reason }, role, user, context);
      }
      // The change log starts again in a new epoch: a reset replaces the data, it is not thousands of clinical deletions.
      db.exec(pauseSync);
      db.exec('DELETE FROM notes; DELETE FROM orders; DELETE FROM event_updates; DELETE FROM staff_updates; DELETE FROM task_updates; DELETE FROM medications; DELETE FROM doses; DELETE FROM vitals; DELETE FROM home_medications; DELETE FROM infusion_events; DELETE FROM teams; DELETE FROM care_assignments; DELETE FROM patient_details; DELETE FROM bed_statuses; DELETE FROM ward_layouts;');
      adt.reset();
      diagnoses.reset();
      referrals.reset();
      labResults.reset();
      discharge.reset();
      outpatient.reset();
      radiology.reset();
      emergency.reset();
      orIcu.reset();
      nursing.reset();
      patientCase.reset(); teamwork.reset();
      specialties.reset(); careTransitions.reset();
      admin.reset(); ai.reset(); diagnosisCatalogueEpoch = randomBytes(8).toString('hex');
      billing.reset();
      interop.reset();
      orderBook.reset();
      beds.reset();
      capacity.reset();
      infectionOncology.reset();
      medicationChart.reset();
      // What other hospitals sent and who follows whom go with the data; the partner hospitals themselves stay.
      db.exec("DELETE FROM sync_events; DELETE FROM remote_rows; DELETE FROM sync_subscriptions; DELETE FROM locator WHERE hospital = ''");
      const arrivals = demoCases ? populateDemo() : [];
      db.exec(resumeSyncInNewEpoch);
      return arrivals;
    }
    return mutateAdt(method, route, body, role, user, snapshot);
  }

  function mutateAdt(method, route, body, role, user, snapshot, appointmentId) {
    const adtChanges = adt.mutate(method, route, body, role, user, snapshot, appointmentId);
    // Keep a single change as it is: internal callers (newborn and emergency registration) read .after from it.
    const cancelled = adtChanges ? orderBook.afterDischarge(route, body, user, snapshot) : [];
    if (adtChanges) {
      const entries = [adtChanges].flat();
      const death = entries.find(entry => ['encounter.discharged', 'encounter.visit-ended'].includes(entry.action) && entry.after.dischargeDestination === 'Deceased');
      if (death) {
        const record = chartRecord(chartSnapshot(death.patientId), death.patientId);
        const deathTime = death.after.end;
        cancelled.push(...specialties.stopRespiratoryOnDeath(death.patientId, deathTime, user));
        for (const task of snapshot.tasks.filter(item => item.patientId === death.patientId && item.status === 'open' && ['deterioration', 'nursing', 'medication', 'score', 'physiotherapy'].includes(item.kind))) {
          const after = { ...task, status: 'Cancelled', cancelReason: 'Patient died', cancelledBy: user.name, cancelledAt: currentTime(), version: (task.version || 0) + 1 };
          saveTask.run(task.id, JSON.stringify(after));
          cancelled.push(change('task.cancelled-on-death', 'task', task.id, task.patientId, task, after));
        }
        // The death stops current prescriptions and running infusions, with who, when and why.
        const atDeath = { ...record, infusionEvents: record.infusionEvents.filter(event => Date.parse(event.time) <= Date.parse(deathTime)) };
        for (const medication of record.medications.filter(item => isCurrentMedication(item) || item.status === 'Stopped' && item.end && Date.parse(item.start) <= Date.parse(deathTime) && Date.parse(item.end) > Date.parse(deathTime))) {
          if (medication.infusion && infusionState(atDeath, medication, deathTime, deathTime).running) {
            const entry = { id: `INF-${String(nextId('infusion')).padStart(6, '0')}`, patientId: death.patientId, medicationId: medication.id, action: 'stopped', time: deathTime, rate: null, reason: 'Patient died', by: user.name, recordedAt: currentTime() };
            saveInfusion.run(entry.id, JSON.stringify(entry));
            cancelled.push(change('infusion.stopped', 'infusion', entry.id, entry.patientId, null, entry));
          }
          const stopped = { ...medication, patientId: death.patientId, status: 'Stopped', end: Date.parse(medication.start) > Date.parse(deathTime) ? medication.start : deathTime, stoppedAt: deathTime, stoppedBy: user.name, stopReason: 'Patient died' };
          saveMedication.run(medication.id, JSON.stringify(stopped));
          cancelled.push(change('medication.stopped', 'medication', medication.id, death.patientId, medication, stopped));
        }
        if (!record.dischargeDocuments.some(doc => doc.encounterId === death.entityId && doc.kind === 'autopsy')) cancelled.push(discharge.mutate('POST', '/discharge-documents', { patientId: death.patientId, encounterId: death.entityId, kind: 'autopsy', sections: draftSections(caseItems(record, death.entityId, 'autopsy'), 'autopsy'), sign: false }, role, user, selectedSnapshot([death.patientId])));
      }
      // A discharge may end the stay's hospital prescriptions (the dialog ticks this by default), through the usual stop route.
      const chosen = (value, id) => value === true || Array.isArray(value) && value.includes(id);
      const discharged = !death && body?.stopMedications && entries.find(entry => entry.action === 'encounter.discharged' && entry.after.type === 'Inpatient');
      if (discharged) {
        const record = chartRecord(chartSnapshot(discharged.patientId), discharged.patientId);
        for (const medication of record.medications.filter(item => isCurrentMedication(item) && chosen(body.stopMedications, item.id))) {
          const stoppedAt = discharged.after.end;
          const end = Date.parse(medication.start) > Date.parse(stoppedAt) ? medication.start : stoppedAt;
          const stopped = { ...medication, patientId: discharged.patientId, status: 'Stopped', end, stoppedAt, stoppedBy: user.name, stopReason: dischargeStopReason };
          saveMedication.run(medication.id, JSON.stringify(stopped));
          cancelled.push(change('medication.stopped', 'medication', medication.id, discharged.patientId, medication, stopped));
        }
      }
      // SIM13 5D20: the aftercare package of the stay carries the settled discharge (home) list.
      const left = !death && entries.find(entry => entry.action === 'encounter.discharged' && entry.after.type === 'Inpatient');
      if (left) cancelled.push(...careTransitions.refreshAtDischarge(chartRecord(chartSnapshot(left.patientId), left.patientId), left.entityId));
      // SIM13 5D12: the stay's open tasks (old alerts, dose and infusion checks) close with the discharge when the dialog ticks this.
      // SIM14 5N1: "all" leaves a high-priority request to a doctor open; the dialog lists it for an explicit tick.
      if (left && body?.closeTasks) {
        const after = currentSnapshot([left.patientId]), record = chartRecord(after, left.patientId);
        // The task route's own rule: a doctor cancels any task, others their own.
        for (const task of after.tasks.filter(task => dischargeClosesTask(task, record) && (Array.isArray(body.closeTasks) ? body.closeTasks.includes(task.id) : !taskNeedsOutcome(task)) && (['doctor', 'resident'].includes(user.role) || [task.assignedTo, task.assignedById].includes(user.id)))) cancelled.push(...[post(`/tasks/${task.id}/cancel`, { expectedVersion: task.version, reason: 'Patient discharged' }, user)].flat());
      }
      return cancelled.length ? [...entries, ...cancelled] : adtChanges;
    }
    fail(404, 'The requested demo API endpoint was not found.');
  }

  // Demo sign-in page data: the preset accounts and how they sign in. Public, like a login page.
  // Fictional codes starting with 9 identify local demo accounts, never real people.
  const demoPersonalCode = index => '9' + String(index + 1).padStart(10, '0');
  // The stand-ins (shared password, ID-card, Smart-ID and Mobile-ID without a credential, the demo authenticator) exist only
  // where the data is fictional. Production and preproduction refuse them; accounts there need their own password.
  const demoSignIn = () => demoSignInEnvironments.includes(ops.environment);
  // The shared demo is open to strangers: its accounts are listed, but signing in takes the password, which the page no longer gives away.
  const openSignIn = () => demoSignIn() && ops.environment !== 'demo';
  const signInInfo = (user, { twoFactor, defaultLanguage } = settings()) => ({ currentUser: user, demo: openSignIn(), twoFactor, defaultLanguage,
    ...(demoSignIn() ? { ...(openSignIn() ? { demoPassword } : {}), accounts: allStaff().map((person, index) => ({ id: person.id, name: person.name, personalCode: demoPersonalCode(index), role: person.role, roles: person.roles, ownPassword: person.hasPassword })) } : { accounts: [] }) });
  const needsSecondFactor = user => ({ all: true, admins: isAdmin(user), off: false })[settings().twoFactor];
  // Password sign-in, then the demo authenticator's code when two-factor sign-in applies. Failures count towards the lock.
  // The demo shares its accounts and their password, so failures lock only the address they come from, not the account for everyone.
  // Use a non-account marker that PostgreSQL can store as text.
  const signInLocked = (account, ip) => security.locked(ops.environment === 'demo' ? ':shared-demo:' : account, ip);
  function signIn(req, res, body, context) {
    fields(body, ['userId', 'password', 'code']);
    const account = staffById.get(body.userId?.trim?.().toLowerCase())?.id || 'unknown';
    const refuse = (reason, status = 401, message = 'The user name or password is incorrect.', details) => {
      security.event('signin.failed', context, { account, reason });
      fail(status, message, details);
    };
    if (signInLocked(account, context.ip)) { security.event('signin.locked', context, { account }); fail(429, 'Too many failed sign-ins. Try again in 15 minutes.'); }
    const found = staffById.get(account);
    const profile = found ? storedProfile(found.id) : {};
    const stored = profile.passwordHash || (found && demoSignIn() ? hashOfDemoPassword : null);
    // The password is checked even when there is nothing to match, so the answer takes as long for an unknown account.
    const matches = checkPassword(body.password, stored || hashOfDemoPassword) && Boolean(stored);
    if (!found) refuse('unknown account');
    if (!matches) refuse(stored ? 'wrong password' : 'no own password');
    const user = withProfile(found);
    if (user.disabled) fail(403, 'This account is disabled.');
    if (needsSecondFactor(user)) {
      const secret = profile.encryptedTotp ? sealing.credentials.decrypt(found.id, Buffer.from(profile.encryptedTotp, 'base64')).toString() : newTotpSecret();
      if (!profile.encryptedTotp) saveProfile.run(found.id, JSON.stringify({ ...profile, encryptedTotp: sealing.credentials.encrypt(found.id, secret).toString('base64') }));
      // The demo authenticator shows the current code, as a phone app would show it to its owner. Elsewhere the key is shown
      // only until the first code is accepted (enrolment), so the person can add it to their own app.
      const key = { secret, uri: `otpauth://totp/EHIS:${found.id}?secret=${secret}&issuer=EHIS` };
      const authenticator = demoSignIn() ? { ...key, code: totp(secret) } : profile.totpStep === undefined ? key : undefined;
      if (body.code === undefined || body.code === '') fail(401, 'Enter the code from your authenticator app.', { code: 'second_factor', authenticator });
      const step = totpStep(secret, body.code);
      // A code is accepted once: a step at or before the last accepted one is a replay.
      if (step === null || step <= (profile.totpStep ?? -Infinity)) refuse('wrong code', 401, 'The code is not valid. Enter the current code.', { code: 'second_factor', authenticator });
      saveProfile.run(found.id, JSON.stringify({ ...storedProfile(found.id), totpStep: step }));
    } else if (body.code !== undefined && body.code !== '') fail(400, 'Two-factor sign-in is not in use.');
    if (profile.passwordHash && needsRehash(profile.passwordHash)) saveProfile.run(found.id, JSON.stringify({ ...storedProfile(found.id), passwordHash: hashPassword(body.password) }));
    return startSession(req, res, user, context, needsSecondFactor(user) ? 'password+totp' : 'password');
  }
  const hashOfDemoPassword = hashPassword(demoPassword);
  // Where the sign-in page shows the shared password and lists the accounts, the slow hash protects nothing.
  const demoDigest = createHash('sha256').update(demoPassword).digest();
  const checkPassword = (password, stored) => stored === hashOfDemoPassword && openSignIn()
    ? typeof password === 'string' && timingSafeEqual(createHash('sha256').update(password).digest(), demoDigest)
    : passwordMatches(password, stored);
  // Without the shared password, the first administrator signs in with EHR_ADMIN_PASSWORD until they set their own;
  // administrators then issue one-time passwords to the others.
  if (!demoSignIn() && process.env.EHR_ADMIN_PASSWORD) {
    if (process.env.EHR_ADMIN_PASSWORD.length < 12) throw new Error('EHR_ADMIN_PASSWORD must have at least 12 characters.');
    const first = demoUsers.find(person => isAdmin(withProfile(person)));
    if (first && !storedProfile(first.id).passwordHash) saveProfile.run(first.id, JSON.stringify({ ...storedProfile(first.id), passwordHash: hashPassword(process.env.EHR_ADMIN_PASSWORD) }));
  }
  // Demo ID-card sign-in: the certificate's status comes from a local OCSP stand-in; only "good" certificates (eIDAS high) are accepted.
  function idCardSignIn(req, res, body, context) {
    fields(body, ['userId']);
    const account = staffById.get(body.userId?.trim?.().toLowerCase())?.id || 'unknown';
    if (signInLocked(account, context.ip)) fail(429, 'Too many failed sign-ins. Try again in 15 minutes.');
    const found = staffById.get(account);
    if (!found) { security.event('signin.failed', context, { account, reason: 'unknown account' }); fail(401, 'No ID-card certificate is registered for this user name.'); }
    const ocsp = ocspCheck(found.id);
    if (ocsp.status !== 'good') { security.event('signin.failed', context, { account, reason: `certificate ${ocsp.status}`, certificate: ocsp }); fail(401, 'The ID-card certificate has been revoked. Sign in with a password or contact the service desk.', { certificate: ocsp }); }
    return startSession(req, res, withProfile(found), context, 'id-card');
  }
  // Local phone-confirmation stand-in: challenges expire, bind to the account/method/address/phone and are single-use.
  const phoneChallenges = new Map();
  function phoneSignIn(req, res, body, context, method) {
    fields(body, ['userId', 'personalCode', 'phone', 'challengeId', 'verificationCode', 'confirmed']);
    const userId = typeof body.userId === 'string' ? body.userId.trim().toLowerCase().slice(0, 60) : '';
    const personalCode = body.personalCode === undefined ? undefined : typeof body.personalCode === 'string' ? body.personalCode.trim() : '';
    if (personalCode !== undefined && !/^[0-9]{11}$/.test(personalCode)) fail(400, 'Enter an 11-digit personal code.');
    const found = personalCode === undefined ? demoUsers.find(candidate => candidate.id === userId) : demoUsers.find((candidate, index) => demoPersonalCode(index) === personalCode);
    const account = found?.id || 'unknown';
    if (signInLocked(account, context.ip)) fail(429, 'Too many failed sign-ins. Try again in 15 minutes.');
    const refuse = () => { security.event('signin.failed', context, { account, reason: 'invalid phone confirmation' }); fail(401, 'The demo phone confirmation is invalid or expired. Start again.'); };
    if (!found || (body.userId !== undefined && found.id !== userId)) refuse();
    const phone = method === 'mobile-id' && typeof body.phone === 'string' ? body.phone.trim() : '';
    if (!body.challengeId && method === 'mobile-id' && !/^\+[0-9]{7,15}$/.test(phone)) fail(400, 'Enter a phone number with country code.');
    return phoneChallenge(body, { account, method, phone, ip: context.ip, requester: null }, refuse) || startSession(req, res, withProfile(found), context, method);
  }
  // Without a challenge id, issues one (the code the person compares on their phone); with one, checks it against the binding
  // and returns nothing, or calls refuse. Sign-in (requester null) and a second check for a signed-in user never accept each other's.
  function phoneChallenge(body, binding, refuse) {
    if (!body.challengeId) {
      for (const [id, challenge] of phoneChallenges) if (challenge.expires <= Date.now()) phoneChallenges.delete(id);
      const challengeId = randomBytes(24).toString('hex'), verificationCode = String(randomBytes(2).readUInt16BE() % 10000).padStart(4, '0'), expires = Date.now() + 120000;
      phoneChallenges.set(challengeId, { ...binding, verificationCode, expires });
      return { demo: true, challengeId, verificationCode, expiresAt: new Date(expires).toISOString() };
    }
    const challenge = phoneChallenges.get(body.challengeId);
    phoneChallenges.delete(body.challengeId);
    if (!challenge || Object.entries(binding).some(([key, value]) => challenge[key] !== value) || challenge.expires <= Date.now() || body.confirmed !== true || body.verificationCode !== challenge.verificationCode) refuse();
    return null;
  }
  // A bedside second check: the colleague confirms with their own access card, ID-card or Smart-ID without the signed-in user signing out.
  // Gives a single-use token for 5 minutes, bound to the checker and the signed-in user; the save then passes it as secondCheckToken.
  function secondCheck(body, user, context) {
    fields(body, ['checkerId', 'method', 'challengeId', 'verificationCode', 'confirmed', 'cardNumber']);
    if (!['smart-id', 'id-card', 'card'].includes(body.method)) fail(400, 'Choose how the second checker confirms.');
    // A registered access card works everywhere; the eID stand-ins and the card tap without a card only in development and tests.
    const tapped = body.method === 'card' && body.cardNumber !== undefined;
    if (!tapped && !openSignIn()) fail(404, 'This sign-in method is not available here.');
    if (tapped && body.checkerId !== undefined && typeof body.checkerId !== 'string') fail(400, 'Choose the second checker: a different nurse or doctor who checks this dose with you.');
    const hash = tapped && cardHash(body.cardNumber), holderId = tapped && cardHolder.get(hash)?.user_id;
    const checker = staffById.get(tapped ? holderId || body.checkerId : body.checkerId) || null, account = checker?.id || 'unknown';
    if (tapped && checker?.id === user.id) fail(400, 'Your own card cannot confirm your second check. Ask the colleague to tap theirs.');
    // 409, not 401: the browser treats 401 as the signed-in user's session ending.
    const refuse = (reason, message, details = {}) => { security.event('signin.failed', context, { account, reason, requestedBy: user.id, ...details }); fail(409, message); };
    if (security.locked(account, context.ip)) { security.event('signin.failed', context, { account, reason: 'second checker locked', requestedBy: user.id }); fail(429, 'Too many failed sign-ins. Try again in 15 minutes.'); }
    if (tapped && (!holderId || storedProfile(holderId).accessCard?.blocked)) refuse(holderId ? 'blocked access card' : 'unknown access card', 'This access card is not registered or is blocked.');
    if (tapped && body.checkerId && body.checkerId !== holderId) refuse('access card of another person', 'This card belongs to someone else. Clear the second checker or ask them to tap their own card.', { checkerId: body.checkerId });
    if (!checker || checker.id === user.id) fail(400, 'Choose the second checker: a different nurse or doctor who checks this dose with you.');
    if (storedAccess(account).disabled) refuse('second checker disabled', 'This account is disabled.');
    if (body.method === 'card') {
      if (!canAdminister(withProfile(checker))) refuse('second checker cannot administer', 'This colleague cannot check medication administration.');
    } else if (body.method === 'id-card') {
      const certificate = ocspCheck(account);
      if (certificate.status !== 'good') refuse(`second checker certificate ${certificate.status}`, 'The second checker’s ID-card certificate is not valid.', { certificate });
    } else {
      const challenge = phoneChallenge(body, { account, method: body.method, ip: context.ip, requester: user.id }, () => refuse('invalid second-check phone confirmation', 'The demo phone confirmation is invalid or expired. Start again.'));
      if (challenge) return challenge;
    }
    for (const [token, grant] of secondTokens) if (grant.expires <= Date.now()) secondTokens.delete(token);
    const secondCheckToken = randomBytes(24).toString('hex'), expires = Date.now() + 300000;
    secondTokens.set(secondCheckToken, { checkerId: account, requester: user.id, expires });
    security.event('secondCheck.confirmed', context, { userId: user.id, userName: user.name, account, checkerName: checker.name, signInMethod: body.method });
    return { secondCheckToken, checkerId: account, method: body.method, expiresAt: new Date(expires).toISOString() };
  }
  // One patient's record as a machine-readable extract (data portability and access requests). Logged as a disclosure.
  function extract(patientId, user, recipient) {
    const presented = selectedView(user, [patientId]), record = presented.records.find(item => item.patient.id === patientId);
    accessLog.disclose(patientId, user, 'exported', recipient);
    return { format: 'ehis-ehr-extract', version: 1, exportedAt: new Date().toISOString(), exportedBy: { id: user.id, name: user.name }, recipient: recipient || null, record,
      orders: presented.orders.filter(item => item.patientId === patientId), referrals: presented.referrals.filter(item => item.patientId === patientId), history: history(patientId, 'clinician', user).map(({ canRevert, ...entry }) => entry) };
  }
  const logReaders = user => isAdmin(user) || allows(user, 'readLogs');
  function auditEntries(url, user, limit) {
    const query = url.searchParams;
    const types = (query.get('types') || '').split(',').filter(Boolean);
    const before = Number(query.get('before') || 0);
    if (!Number.isSafeInteger(before) || before < 0 || types.some(type => !/^[A-Za-z]+$/.test(type))) fail(400, 'The audit filter is not valid.');
    const area = types.join();
    const direct = query.has('accessView');
    if (direct && (area !== 'access' || query.get('accessView') !== 'direct')) fail(400, 'The audit filter is not valid.');
    const filters = { user: query.get('user') || '', patient: query.get('patient') || '', types: JSON.stringify(types), before, limit: limit + 1 };
    const rows = area === 'access' ? accessLog.page({ ...filters, direct }) : (area === 'security' ? security.page : readAuditPage).all(filters);
    // People without a clinical role (IT administrators, auditors) see who changed what and when, without the clinical values;
    // clinicians see the values only of charts they may open, as in the chart itself.
    const page = rows.slice(0, limit).map(row => ({ id: `REV-${String(row.id).padStart(6, '0')}`, ...JSON.parse(row.data) }));
    const ids = [...new Set(page.map(entry => entry.patientId).filter(Boolean))];
    const snapshot = area === 'security' || !ids.length ? { records: [] } : selectedSnapshot(ids);
    const readable = snapshot.records.length ? readableBy(user, snapshot) : null;
    const records = new Map(snapshot.records.map(record => [record.patient.id, record]));
    const showsValues = id => Boolean(user.baseRoles?.length) && (!records.has(id) || readable(records.get(id)));
    // Chart access entries hold who, why and to whom (no clinical values): the privacy officer reviews them in full.
    const entries = page.map(entry => !entry.patientId || entry.patientId === 'admin' || entry.patientId.startsWith('ward:') || entry.entityType === 'access' || showsValues(entry.patientId) ? entry : { ...entry, before: null, after: null, valuesHidden: true });
    const denied = ['security', 'access'].includes(area) ? new Set() : deniedNotes(snapshot, user);
    return { entries: entries.map(entry => scopeNoteValues(entry, user, denied)).filter(Boolean), next: rows.length > limit ? rows[limit - 1].id : null };
  }
  const changeReasonOf = req => {
    const raw = req.headers['x-change-reason'];
    if (raw === undefined || raw === '') return undefined;
    let reason;
    try { reason = decodeURIComponent(String(raw)).trim(); } catch { fail(400, 'Give a reason of up to 200 characters.'); }
    if (reason.length > 200 || /[\u0000-\u001f\u007f]/.test(reason)) fail(400, 'Give a reason of up to 200 characters.');
    return reason || undefined;
  };

  // Give queued writers a short turn in PostgreSQL's lock queue. Polling
  // with try-lock alone can starve an older save behind newer requests.
  // On contention release the connection so this worker can serve reads.
  async function waitForWrite(domain, id, deadline, patientId) {
    const start = performance.now();
    const text = patientId
      ? 'WITH gate AS MATERIALIZED (SELECT pg_advisory_xact_lock_shared(hashtext($1),hashtext($2))) SELECT pg_advisory_xact_lock(hashtext($3),hashtext($4)) FROM gate'
      : 'SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))';
    const values = patientId ? [domain, id, domain + ':patient', patientId] : [domain, id];
    try {
      while (performance.now() < deadline) {
        try {
          const enter = await db.reserveWrite(text, values);
          if (enter) return enter;
        } catch (error) { if (error.code !== '55P03') throw error; }
        await delay(3);
      }
      fail(503, 'The database is busy. Please try again.');
    } finally { if (profile()) profile().lockMs += performance.now() - start; }
  }
  function beginWrite(domain, id, deadline, patientId) {
    return measure('lockMs', () => acquireWrite(domain, id, deadline, patientId));
  }
  function acquireWrite(domain, id, deadline, patientId) {
    // On a busy worker a timer retry may sit behind seconds of other chart
    // work. Give PostgreSQL time to serve an already queued clinical write.
    // Keep probes and access-log retries short. Preserve the request deadline.
    const queued = domain === db.schema && id === 'clinical' && Number.isFinite(deadline);
    const timeout = queued ? Math.max(1, Math.min(125, Math.ceil(deadline - performance.now()))) : 25;
    db.exec(`BEGIN; SET LOCAL lock_timeout = '${timeout}ms'`);
    try {
      if (patientId) {
        // Independent chart writes share the gate, then serialize per patient.
        // Moves, grants, resets and all cross-chart changes take it exclusively.
        db.prepare('SELECT pg_advisory_xact_lock_shared(hashtext(?),hashtext(?))').get(domain, id);
        db.prepare('SELECT pg_advisory_xact_lock(hashtext(?),hashtext(?))').get(domain + ':patient', patientId);
      } else db.prepare('SELECT pg_advisory_xact_lock(hashtext(?),hashtext(?))').get(domain, id);
      db.exec('SET LOCAL lock_timeout = DEFAULT');
      return true;
    } catch (error) {
      db.exec('ROLLBACK');
      if (error.code !== '55P03') throw error;
      if (performance.now() >= deadline) fail(503, 'The database is busy. Please try again.');
      return false;
    }
  }
  const handle = (req, res, url) => profileRequest(() => clock.runRequest(() => handleRequest(req, res, url)));
  async function handleRequest(req, res, url = new URL(req.url, 'http://localhost')) {
    if (!url.pathname.startsWith('/api/ehr/')) return false;
    for (const [name, value] of Object.entries(securityHeaders())) res.setHeader(name, value);
    res.setHeader('Cache-Control', 'no-store');
    const context = security.context(req, url.pathname.slice('/api/ehr'.length));
    // The sidebar hospital is navigation context only. Chart rights always use the authenticated profile.
    const hospitalId = req.headers['x-ehr-hospital'];
    function workspaceTag(person, recent) {
      // Read the watermark before assembling a response. A concurrent change
      // can force a refresh but cannot label an old snapshot as up to date.
      const current = revision.get(), session = sessionInfo(person, context);
      const since = Date.now() - settings().breakGlassHours * 3600000;
      const inputs = [current, session.sessionId, session.accessVersion, person.id, person.wardCover, recent, clock.current().version,
        Math.floor(Date.now() / 60000), Math.floor(Date.parse(getDemoNow()) / 60000),
        accessLog.decisions(person.id, since), allows(person, 'exchangeData') ? [...sync.outsidePatientIds()] : null];
      return createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
    }
    // Legacy clients and exports receive complete charts. The browser
    // explicitly requests a summary, optionally with expanded sections.
    const view = req.headers['x-ehr-chart-sections'];
    const expanded = view === undefined ? null : new Set(view === 'summary' ? [] : view.split(','));
    const brief = expanded?.size === 0 || (expanded && expanded.size < sections.length && sections.filter(key => expanded.has(key)).join(','));
    const clientWorkspace = (person, known, requested = [], check) => {
      if (person.supportRole) {
        const selected = requested[0] || req.headers['x-ehr-support-patient'];
        if (selected && (typeof selected !== 'string' || selected.length > 120 || selected.includes('\0'))) fail(400, 'Invalid patient search or page.');
        const snapshot = currentSnapshot(selected ? [selected] : []);
        const data = supportWorkspace(person, snapshot, selected, billing, beds.plans());
        accessLog.workspaceDelivery(data.records, person, context.sessionId);
        const { defaultLanguage, changeReason } = settingsFor(person);
        return { ...data, currentUser: person, settings: { defaultLanguage, changeReason }, majorIncident: emergency.majorIncident(),
          now: getDemoNow(), clock: clock.current(), session: sessionInfo(person, context) };
      }
      const hospital = person.hospitalId !== user?.hospitalId ? person.hospitalId : hospitalId ?? person.hospitalId;
      const recent = accessLog.recentCharts(person.id, hospital);
      if (requested.length > 100 || requested.some(id => !id || id.length > 120 || id.includes('\0'))) fail(400, 'Invalid patient search or page.');
      const tag = workspaceTag(person, [hospital, recent, requested, view]);
      if (tag && tag === known) return { unchanged: true, session: sessionInfo(person, context) };
      const clinical = !['radiologist', 'laboratory'].includes(person.role);
      const summarize = expanded && clinical, compact = req.headers['x-ehr-compact-directory'] === '1';
      const present = ids => presentedWorkspace(person, req.headers['x-ehr-diagnosis-catalogue'], req.headers['x-ehr-staff-directory'], compact, ids, summarize && brief === true, check === 'access');
      // A pinned historical chart remains reachable after its recent shortcut is removed.
      const pinned = (person.preferences?.favourites || []).filter(item => item.kind === 'patient').map(item => item.id);
      const ids = largeDirectory.get() && activeIds([...recent, ...pinned, ...requested, ...teamwork.reminders(person).map(row => row.patientId)]);
      const result = ids ? db.forPatients(ids, () => present(ids)) : present();
      if (check === 'access') return { ...result, workspaceTag: tag, session: sessionInfo(person, context) };
      if (ids) result.directoryPaged = true;
      if (clinical && (expanded || compact)) result.aiSummaries = ai.chartSummaries(result);
      if (summarize) projectCharts(result, expanded, check === 'navigate');
      if (summarize && allows(result.currentUser, 'orderLab')) result.labOverview = labOverview(result.admin.config);
      // Only include charts that passed the workspace's current care and role checks.
      const readable = new Set(result.records.filter(record => !record.restricted).map(record => record.patient.id));
      result.recentChartIds = recent.filter(id => readable.has(id));
      result.recentHospitalId = hospital;
      accessLog.workspaceDelivery(result.records, person, context.sessionId);
      result.session = sessionInfo(person, context);
      if (tag) result.workspaceTag = tag;
      return result;
    };
    let user = null;
    function loadChart(id, snapshot = chartSnapshot(id, null, brief)) {
      const record = chartRecord(snapshot, id);
      if (!record) fail(404, 'The patient was not found.');
      return chartResponse(snapshot, record, user, context, req.headers['x-ehr-chart-version'], expanded);
    }
    // Assemble only from already-fetched rows. Rules which must write (for
    // example a medication follow-up) restart on the pinned transaction path.
    async function readChartRequest(id, inputs, body) {
      if (!inputs) return;
      const snapshot = assembleInputs(id, inputs, brief);
      const target = snapshot && chartRecord(snapshot, id);
      if (!target) return;
      const hash = sessionHash(sessionToken(req));
      const hours = settingsFor(user).breakGlassHours;
      const since = Date.now() - hours * 3600000;
      const members = careTeamFor(id, snapshot).map(person => person.id);
      const viewer = await reader.viewer(id, user, hash, stayIdOf(target), since, context.sessionId, members);
      if (!viewer || viewer.version !== inputs.version.version || viewer.note !== inputs.version.note) return;
      const current = userFor(req, context, false, [viewer.session]);
      if (!current) fail(401, 'Sign in to continue.');
      if (current.id !== user.id || settingsFor(current).breakGlassHours !== hours) return;
      user = current;
      auditContext.set(user, context);
      if (members.length) {
        const byId = new Map(viewer.members.map(row => [row.id, row]));
        const roles = security.roles(viewer.session.roles.map(value => JSON.parse(value)));
        const leadership = viewer.session.leadership.map(value => JSON.parse(value));
        viewer.profile = person => {
          const row = byId.get(person.id);
          return effectiveHead(resolveProfile(person, JSON.parse(row.profile || '{}'), JSON.parse(row.access || '{}'),
            settingsFor(user), roles), leadership);
        };
      }
      useWardStructure(snapshot.admin.config.orgUnits);
      useWardLayouts(snapshot.wardLayouts);
      const rules = chartRules(user, snapshot, true, viewer);
      let opening, repeat;
      if (body !== undefined) {
        if (!allows(user, 'breakGlass') && !rules.readable(target)) fail(403, 'Your role cannot open patient charts.');
        opening = accessLog.prepareOpening(id, body, user, snapshot, since, rules.treated(target), viewer.given);
        repeat = accessLog.repeatOf(viewer.previous, opening);
        if (opening.after.reason) viewer.given = true;
      }
      const logOnly = opening && req.headers['x-ehr-chart-only'] !== '1';
      const result = logOnly ? {} : db.detached(() => chartResponse(snapshot, target, user, context,
        req.headers['x-ehr-chart-version'], expanded, viewer));
      if (!result) return;
      const delivery = !logOnly && !result.unchanged && !viewer.delivered && accessLog.delivery(id, user, context.sessionId);
      if (!opening && !delivery) return result;
      const saved = await reader.commit({ id, user, hash, hospital: hospitalId ?? user.hospitalId,
        sessionId: context.sessionId, opening, delivery, repeat, viewer, clock: clock.current(),
        stay: stayIdOf(target), hours, expiresAt: context.expiresAt });
      if (saved.stale) return;
      if (!opening) return result;
      if (!logOnly) result.session.expiresAt = Math.min(viewer.session.expires_at, opening.seenAt + idleMinutesOf(user) * 60000);
      return { ...(repeat || { id: 'ACC-' + String(saved.id).padStart(6, '0'), repeat: false }), ...result };
    }
    // Include conflict responses and module JSON responses in the same data policy.
    res.scopeClinicalValues = value => user && (hasRestrictedDataAccess(user) || Object.values(user.documentAccess || {}).includes('read')) ? scopeNoteValues(value, user) : value;
    try {
      if (!hostAllowed(req.headers.host || '')) fail(403, 'The demo API is available only through a local host.');
      if (req.headers.origin && ![`http://${req.headers.host}`, `https://${req.headers.host}`].includes(req.headers.origin)) fail(403, 'Cross-origin requests are not allowed.');
      if (security.rateLimited(context.ip)) fail(429, 'Too many requests. Wait a moment and try again.');
      let route;
      try { route = decodeURIComponent(url.pathname.slice('/api/ehr'.length)); }
      catch { fail(400, 'The request path could not be read.'); }
      ops.observe(req, res, route);
      if (expanded && [...expanded].some(key => !sections.includes(key))) fail(400, 'Invalid chart section.');
      if (hospitalId !== undefined && !hospitals.some(item => item.id === hospitalId)) fail(400, 'Choose a known hospital.');
      const activity = req.method === 'POST' && route === '/session/activity';
      const ending = req.method === 'POST' && route === '/session/end';
      if (activity || ending) {
        fields(await json(req), []);
        if (activity && !req.headers['x-ehis-session']) fail(400, 'The session label is required.');
      }
      // Portal requests can carry both cookies. They must never refresh or inherit staff access.
      const touchOnWrite = req.method === 'POST' && (route === '/notes' || /^\/patients\/[^/]+\/access$/.test(route));
      if (!route.startsWith('/portal/')) user = await authenticate(req, context, req.method !== 'GET' && !ending && !touchOnWrite && route !== '/client-log');
      function refreshWriter() {
        user = userFor(req, context, touchOnWrite);
        if (!user) fail(401, 'Sign in to continue.');
        auditContext.set(user, context);
      }
      if (user) auditContext.set(user, context);
      if ((req.method === 'GET' && route === '/session/status') || activity) {
        if (!user && activity) fail(401, 'Sign in to continue.', { code: 'signin_required' });
        const status = user ? { authenticated: true, userId: user.id, ...sessionInfo(user, context) } : { authenticated: false };
        const chart = req.headers['x-ehis-chart'];
        if (user && chart !== undefined) {
          // Recheck the open chart against current assignments without delivering it again.
          const inputs = await prefetchChart(chart, true);
          refreshWriter();
          const snapshot = chartSnapshot(chart, inputs, true), record = chartRecord(snapshot, chart);
          status.chartAccess = Boolean(record && chartRules(user, snapshot, true).readable(record));
          // A visible draft can pick up incoming results on the normal session check.
          // Only read the full, permission-scoped chart when its revision has changed.
          const probe = req.headers['x-ehis-summary'];
          if (status.chartAccess && probe && !user.supportRole) {
            let query;
            try { query = JSON.parse(decodeURIComponent(probe)); } catch {}
            if (!Array.isArray(query) || query.length !== 3 || !['en', 'et'].includes(query[0]) ||
                !(query[1] === null || typeof query[1] === 'string' && query[1].length <= 120) ||
                typeof query[2] !== 'string') fail(400, 'Invalid request.');
            const [lang, scope, known] = query;
            const revision = chartRevision.get(chart);
            const version = createHash('sha256').update(JSON.stringify([chart, lang, scope, revision])).digest('hex');
            if (!watchingChanges || known !== version) {
              status.summary = { version, changes: ai.savedSummaryChanges(user, chart, scope, lang) };
            }
          }
        }
        send(res, 200, status);
        return true;
      }
      if (user?.supportRole && !['/session', '/session/end', '/session/id-card', '/session/smart-id', '/session/mobile-id', '/client-log'].includes(route)
          && !supportRoute(user, req.method, route)) fail(403, 'Your staff role cannot use this workspace.');
      // The demo is shared: organisation settings, system tools and ward plans stay as seeded for everyone.
      if (ops.environment === 'demo' && req.method !== 'GET' && /^\/(admin|ops|order-config|io-config|teams)(?:\/|$)|^\/(nursing|medication|or)\/config(?:\/|$)|^\/specialties\/catalogues\/|^\/beds\/[^/]+\/(layout|remove)$|^\/wards\/[^/]+\/(rooms|beds|allocation)$/.test(route)) fail(403, 'This setting cannot be changed in the demo environment.', { code: 'demo_locked' });
      if (await ops.handle(req, res, route, url, user, request => { const token = sessionToken(request); return token ? sessionHash(token) : null; })) return true;
      if (await interop.handle(req, res, route, url, user, context)) return true;
      if (await sync.handle(req, res, route, url, user)) return true;
      if (req.method === 'GET' && route === '/session') {
        // A returning tab does not need the account picker. The cookie has
        // already been authenticated. A different login needs the full form.
        const resume = req.headers['x-ehr-resume'];
        const info = user && (resume === 'current' || resume === context.sessionId) ? { currentUser: user } : signInInfo(user);
        send(res, 200, { ...info, ...(user ? { session: sessionInfo(user, context) } : {}) });
        return true;
      }
      if (req.method === 'POST' && route === '/session') { user = signIn(req, res, await json(req), context); send(res, 200, clientWorkspace(user)); return true; }
      if (req.method === 'POST' && /^\/session\/(id-card|smart-id|mobile-id)$/.test(route) && !openSignIn()) fail(404, 'This sign-in method is not available here.');
      if (req.method === 'POST' && route === '/session/id-card') { user = idCardSignIn(req, res, await json(req), context); send(res, 200, req.headers['x-ehr-session-only'] === '1' ? { userId: user.id, session: sessionInfo(user, context) } : clientWorkspace(user)); return true; }
      if (req.method === 'POST' && ['/session/smart-id', '/session/mobile-id'].includes(route)) { const result = phoneSignIn(req, res, await json(req), context, route.split('/').at(-1)); send(res, 200, result.demo ? result : clientWorkspace(result)); return true; }
      if (ending) {
        const token = sessionToken(req);
        if (user?.wardCover) setCover(sessionHash(token), user, context, null, 'Signed out');
        if (user && deleteSession.run(sessionHash(token)).changes) {
          security.event('signout', context, { userId: user.id, userName: user.name, account: user.id });
          res.setHeader('Set-Cookie', 'ehr_session=; Path=/api/ehr; Max-Age=0; HttpOnly; SameSite=Strict');
        }
        send(res, 200, signInInfo(null)); return true;
      }
      if (req.method === 'POST' && route === '/session/cover') {
        const body = await json(req);
        fields(body, ['wardId']);
        refreshWriter();
        if (!canCoverWard(user)) fail(403, 'Your role cannot cover another ward.');
        if (body.wardId !== null && !departments.some(unit => unit.wards.some(ward => ward.id === body.wardId))) fail(400, 'Choose a known ward.');
        const start = getDemoNow();
        const cover = body.wardId === null ? null : { wardId: body.wardId, start, until: new Date(Date.parse(start) + 12 * 3600000).toISOString() };
        setCover(sessionHash(sessionToken(req)), user, context, cover, 'Shift cover');
        send(res, 200, clientWorkspace(user));
        return true;
      }
      // Only authenticated browser errors enter the technical log.
      if (user && req.method === 'POST' && route === '/client-log') {
        const body = await json(req);
        fields(body, ['message', 'source', 'line']);
        const clip = value => typeof value === 'string' ? value.slice(0, 500) : null;
        security.event('client.error', context, { userId: user?.id ?? null, userName: user?.name ?? null, message: clip(body.message), source: clip(body.source), line: Number.isInteger(body.line) ? body.line : null });
        send(res, 200, { logged: true }); return true;
      }
      if (simulation && ['development', 'test'].includes(ops.environment) && route === '/simulation/clock') {
        if (req.method === 'POST') {
          const body = await json(req);
          fields(body, ['now']);
          db.exec('BEGIN');
          let before, after;
          try {
            db.prepare('SELECT pg_advisory_xact_lock(hashtext(?),hashtext(?))').get(db.schema, 'clinical');
            ({ before, after } = clock.advance(body.now));
            interop.reconcile();
            recordRoutingChanges();
            db.exec('COMMIT');
          } catch (error) { db.exec('ROLLBACK'); clock.refresh(); throw error; }
          security.event('simulation.clock', context, { from: before.now, to: after.now });
          cachedWorkspace = null;
        } else if (req.method !== 'GET') fail(405, 'Use GET or POST for the simulation clock.');
        send(res, 200, { now: getDemoNow() }); return true;
      }
      if (!user) fail(401, context.expired ? 'You were signed out after a period of inactivity. Sign in again.' : 'Sign in to continue.', { code: context.expired ? 'signed_out' : 'signin_required' });
      // The card and phone stand-ins exist where they do for sign-in; elsewhere the second checker types their own password.
      if (req.method === 'POST' && route === '/second-check') { send(res, 200, secondCheck(await json(req), user, context)); return true; }
      const transferBeds =route.match(/^\/patients\/([^/]+)\/encounters\/([^/]+)\/transfer\/bed-choices$/);
      if (req.method === 'GET' && transferBeds) {
        const [, patientId, encounterId] = transferBeds;
        if (!allows(user, 'register')) fail(403, 'Only doctors, residents and nurses transfer patients.');
        if (!canRead(user, patientId)) fail(403, 'Open this patient’s chart with a reason for access first.');
        const snapshot = currentSnapshot([patientId]);
        const current = chartRecord(snapshot, patientId);
        const encounter = current?.encounters.find(item => item.id === encounterId);
        if (current?.patient.location.setting !== 'Inpatient' || encounter?.type !== 'Inpatient' || encounter.status !== 'Active')
          fail(409, 'Choose an active inpatient stay for the transfer.');
        const ward = bedDepartments().filter(department => !department.emergency).flatMap(department => department.wards).find(item => item.label === url.searchParams.get('ward'));
        if (!ward) fail(400, 'Choose a known ward.');
        const all = getWardBeds(ward.id, snapshot.records, snapshot.bedStatuses);
        const choices = bedChoices(ward.id, snapshot.records, patientId, snapshot.bedStatuses);
        // Keep masked occupants in the room, but only use infection data visible in the ward view.
        const { readable } = chartRules(user, snapshot);
        const visiblePatients = new Set([patientId]);
        for (const bed of all) {
          if (!bed.patient || bed.patient.id === patientId) continue;
          const occupant = chartRecord(snapshot, bed.patient.id);
          if (occupant && canReadWardPatient(user, occupant) && readable(occupant)) visiblePatients.add(bed.patient.id);
        }
        const cohortRows = snapshot.infectionOncology.rows.filter(row => visiblePatients.has(row.patientId));
        send(res, 200, { beds: choices.map(bed => ({
          number: bed.number, current: Boolean(bed.patient),
          cohort: bed.patient ? '' : cohortAgent(patientId, bed.number, all, cohortRows),
        })) });
        return true;
      }
      if (route === '/addresses/search') {
        if (req.method !== 'POST') fail(405, 'Use POST for catalogue searches.');
        if ((!allows(user, 'register') && !allows(user, 'editPatient') && !allows(user, 'recordContacts')) || fieldAccessLevel(user, 'contact.address') !== 'write') fail(403, 'Your role cannot change this patient field.');
        const input = await json(req, 4096);
        fields(input, ['query', 'page']);
        const { query, page = 0 } = input;
        if (typeof query !== 'string' || query.trim().length < 3 || query.length > 160 || /[\u0000-\u001f\u007f]/.test(query)
          || !Number.isSafeInteger(page) || page < 0 || page > 100000) fail(400, 'Invalid catalogue query.');
        send(res, 200, searchAddresses(query, page));
        return true;
      }
      if (route === '/catalogues/search') {
        if (req.method !== 'POST') fail(405, 'Use POST for catalogue searches.');
        const input = await json(req, 4096);
        send(res, 200, searchCatalogues(input, { publishedCatalogue: admin.publishedCatalogue,
          theatreConfig: orIcu.configuration, orderConfig: orderBook.config, fail }));
        return true;
      }
      if (req.method === 'GET' && route === '/teamwork/reminders') {
        const pending = teamwork.reminders(user);
        const ids = [...new Set(pending.map(row => row.patientId))];
        if (!ids.length) { send(res, 200, []); return true; }
        const snapshot = selectedSnapshot(ids);
        send(res, 200, teamwork.reminderFeed(pending, snapshot.records.filter(record => canRead(user, record.patient.id, snapshot))));
        return true;
      }
      if (req.method === 'GET' && route === '/clock') { send(res, 200, clock.current()); return true; }
      if (await ai.handle(req, res, route, user, context)) return true;
      const hospitalIncident = route.match(/^\/admin\/hospital-incidents(?:\/(\d+))?$/);
      if (hospitalIncident) {
        if (!isAdmin(user)) fail(403, 'Only administrators can manage partner hospitals.');
        if (req.method === 'POST' && hospitalIncident[1]) hospitalIncidents.record(Number(hospitalIncident[1]), await json(req), user);
        else if (req.method !== 'GET' || hospitalIncident[1]) fail(405, 'Use GET for the register or POST for an incident decision.');
        send(res, 200, hospitalIncidents.dashboard());
        return true;
      }
      if (req.method === 'PUT' && route === '/admin/clock') {
        if (!isAdmin(user)) fail(403, 'Only administrators can change the demo clock.');
        const body = await json(req);
        fields(body, ['mode', 'now', 'expectedVersion']);
        db.exec('BEGIN');
        try {
          db.prepare('SELECT pg_advisory_xact_lock(hashtext(?),hashtext(?))').get(db.schema, 'clinical');
          const { before, after } = clock.update(body);
          interop.reconcile();
          recordRoutingChanges();
          appendAudit(change('clock.updated', 'clock', 'demo', '', before, after), 'clinician', user, context);
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); clock.refresh(); throw error; }
        cachedWorkspace = null;
        send(res, 200, clientWorkspace(user)); return true;
      }
      if (req.method === 'GET' && route === '/reports/bed-capacity') {
        if (!isAdmin(user) && !allows(user, 'searchRecords') && !allows(user, 'manageBeds') && !user.headOf) fail(403, 'You cannot view bed allocation history.');
        send(res, 200, { history: capacity.history() });
        return true;
      }
      if (req.method === 'GET' && route === '/workspace') {
        // A directory click rechecks a withheld chart in case care has started.
        // Deliver a fresh workspace only when the chart may now be visible.
        const check = url.searchParams.get('checkAccess');
        const inputs = check && await prefetchChart(check, true);
        if (check) refreshWriter();
        if (check && !canRead(user, check, chartSnapshot(check, inputs, true))) send(res, 200, { restricted: true, session: sessionInfo(user, context) });
        else send(res, 200, clientWorkspace(user, check ? undefined : req.headers['x-ehr-workspace-version'], url.searchParams.getAll('patient'), req.headers['x-ehr-workspace-check']));
        return true;
      }
      if (req.method === 'GET' && route === '/admin/audit') {
        if (!logReaders(user)) fail(403, 'Only administrators can browse the audit log.');
        const format = url.searchParams.get('format');
        if (!format) { send(res, 200, auditEntries(url, user, 50)); return true; }
        if (!['csv', 'json'].includes(format)) fail(400, 'The audit filter is not valid.');
        // Exports carry every matching entry (up to 10,000) and, in JSON, the integrity check of the sealed logs.
        const { entries } = auditEntries(url, user, 10000);
        security.event('log.exported', context, { userId: user.id, userName: user.name, format, filter: Object.fromEntries(url.searchParams), count: entries.length });
        if (format === 'csv') {
          res.setHeader('Content-Disposition', 'attachment; filename="audit.csv"');
          send(res, 200, toCsv(entries), 'text/csv; charset=utf-8');
        }
        else { const body = { exportedAt: new Date().toISOString(), exportedBy: user.id, filter: Object.fromEntries(url.searchParams), integrity: security.verify(), entries }; send(res, 200, { ...body, sha256: createHash('sha256').update(JSON.stringify(body)).digest('hex') }); }
        return true;
      }
      if (req.method === 'GET' && route === '/admin/audit/verify') { if (!logReaders(user)) fail(403, 'Only administrators can browse the audit log.'); send(res, 200, { ...security.verify(), sync_events: sync.verify() }); return true; }
      if (req.method === 'GET' && route === '/admin/alerts') { if (!logReaders(user)) fail(403, 'Only administrators can browse the audit log.'); send(res, 200, { alerts: security.alerts() }); return true; }
      async function revalidateReader() {
        const current = await authenticate(req, context, false);
        if (!current) fail(401, 'Sign in to continue.');
        if (sessionInfo(current, context).accessVersion !== sessionInfo(user, context).accessVersion ||
            JSON.stringify(current.wardCover) !== JSON.stringify(user.wardCover)) fail(409, 'Your access changed. Refresh the workspace.');
      }
      // SIM16 (owner decision 8): radiology staff find their patients on the imaging worklist, not in a patient or ward list.
      if (req.method === 'GET' && (route === '/patients' || /^\/wards\/[^/]+\/patients$/.test(route)) && workingRolesFor(user).length && workingRolesFor(user).every(item => item === 'radiologist')) fail(403, 'Radiology staff find their patients on the imaging worklist.');
      if (req.method === 'GET' && route === '/patients') {
        const result = await searchPatients(url, user);
        await revalidateReader();
        send(res, 200, { ...result, session: sessionInfo(user, context) });
        return true;
      }
      const wardList = route.match(/^\/wards\/([^/]+)\/patients$/);
      const historyList = route.match(/^\/patients\/([^/]+)\/(notes|stays)$/);
      if (req.method === 'GET' && (wardList || historyList)) {
        const result = wardList ? await pages.wardPage(url, user, context.sessionId, wardList[1], revalidateReader)
          : historyList[2] === 'stays' ? await pages.stayPage(url, user, context.sessionId, historyList[1], revalidateReader)
          : await pages.notePage(url, user, context.sessionId, historyList[1], revalidateReader);
        send(res, 200, { ...result, session: sessionInfo(user, context) });
        return true;
      }
      const chart = route.match(/^\/patients\/([^/]+)\/chart$/);
      if (req.method === 'GET' && chart) {
        const inputs = await prefetchChart(chart[1], brief);
        const response = await readChartRequest(chart[1], inputs);
        if (response) { send(res, 200, response); return true; }
        refreshWriter();
        send(res, 200, loadChart(chart[1], chartSnapshot(chart[1], inputs, brief)));
        return true;
      }
      const roomHistory = route.match(/^\/infection\/register\/([^/]+)\/room-history$/);
      if (req.method === 'GET' && roomHistory) {
        refreshWriter();
        if (!canReviewRoomHistory(user)) fail(403, 'Only infection control staff can review earlier room assignments.');
        const from = url.searchParams.get('from'), to = url.searchParams.get('to');
        const utc = value => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value) &&
          Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z');
        if (url.searchParams.size !== 2 || !utc(from) || !utc(to) || Date.parse(from) >= Date.parse(to) || Date.parse(to) > Date.parse(getDemoNow())) {
          fail(400, 'Choose a review period ending no later than now.');
        }
        const snapshot = workspace();
        const entry = snapshot.infectionOncology.rows.find(row => row.id === roomHistory[1] && row.type === 'infection' && row.status === 'Active' && row.kind !== 'Exposed contact');
        if (!entry) fail(404, 'The record was not found.');
        const readable = id => chartRecord(snapshot, id) && canRead(user, id, snapshot);
        if (!readable(entry.patientId)) fail(403, 'Open this patient’s chart with a reason for access first.');
        const review = roomAssignmentReview(snapshot.records, adt.placementRevisions(), entry.patientId, from, to);
        const matches = review.matches.filter(match => readable(match.patientId));
        for (const id of new Set([entry.patientId, ...matches.map(match => match.patientId)])) {
          accessLog.disclose(id, user, 'roomHistory', null, undefined, { from, to });
        }
        send(res, 200, { ...review, matches, withheld: matches.length !== review.matches.length }); return true;
      }
      const patientHistory = route.match(/^\/patients\/([^/]+)\/history$/);
      if (req.method === 'GET' && patientHistory) {
        const inputs = await prefetchChart(patientHistory[1]);
        refreshWriter();
        const snapshot = chartSnapshot(patientHistory[1], inputs);
        if (!canRead(user, patientHistory[1], snapshot)) fail(403, 'Open this patient’s chart with a reason for access first.');
        accessLog.disclose(patientHistory[1], user, 'history');
        send(res, 200, { history: history(patientHistory[1], req.headers['x-demo-role'] || 'clinician', user, snapshot) }); return true;
      }
      const patientExtract = route.match(/^\/patients\/([^/]+)\/extract$/);
      if (req.method === 'GET' && patientExtract) {
        patient(patientExtract[1]);
        if (!allows(user, 'exportRecord')) fail(403, 'Your role does not export whole patient records.');
        if (!canRead(user, patientExtract[1])) fail(403, 'Open this patient’s chart with a reason for access first.');
        const recipient = (url.searchParams.get('recipient') || '').trim();
        if (recipient.length > 120 || /[\u0000-\u001f]/.test(recipient)) fail(400, 'The recipient can have up to 120 characters.');
        send(res, 200, extract(patientExtract[1], user, recipient)); return true;
      }
      // A dates-only release never serializes a chart, department, diagnosis or clinical document.
      const stayOptions = id => {
        if (!allows(user, 'exportRecord') || !user.baseRoles?.length) fail(403, 'Your role does not release patient records.');
        const snapshot = chartSnapshot(id), record = chartRecord(snapshot, id);
        if (!record || !canRead(user, id, snapshot)) fail(403, 'Open this patient’s chart with a reason for access first.');
        const issuer = hospitals.find(item => item.id === user.hospitalId);
        if (!issuer || (hospitalId && hospitalId !== issuer.id)) fail(403, 'Choose the hospital that provided the care.');
        const stays = record.encounters.filter(item => item.type === 'Inpatient' && item.status === 'Completed' &&
          !item.external && (item.providerId || 'central') === issuer.id && Date.parse(item.start) <= Date.parse(item.end) &&
          tallinnDate(item.end) <= tallinnDate(getDemoNow())).map(item => ({ encounterId: item.id, from: tallinnDate(item.start), until: tallinnDate(item.end) }));
        return { name: record.patient.name, hospital: issuer.label, stays };
      };
      const certificate = route.match(/^\/patients\/([^/]+)\/stay-certificate$/);
      if (req.method === 'GET' && certificate) {
        send(res, 200, stayOptions(certificate[1]));
        return true;
      }
      // Earlier releases, refusals and verbal disclosures for the release dialog.
      const releaseHistory = route.match(/^\/patients\/([^/]+)\/disclosure$/);
      if (req.method === 'GET' && releaseHistory) {
        if (!allows(user, 'exportRecord')) fail(403, 'Your role does not release patient records.');
        patient(releaseHistory[1]);
        if (!canRead(user, releaseHistory[1])) fail(403, 'Open this patient’s chart with a reason for access first.');
        const rows = db.prepare("SELECT data FROM chart_access WHERE patient_id=? AND ehr_text(data,'$.action') IN ('record.released','record.told') ORDER BY id DESC LIMIT 50").all(releaseHistory[1]);
        send(res, 200, { releases: rows.map(row => JSON.parse(row.data)).map(({ time, userName, after }) => ({ time, userName, after })) });
        return true;
      }
      if (!['POST', 'PUT'].includes(req.method)) fail(405, 'This API supports GET, POST, and PUT on its defined endpoints.');
      if (req.method === 'POST' && route === '/emergency/board-access') {
        const body = await json(req);
        fields(body, ['ref', 'reason']);
        if (!body.reason || typeof body.ref !== 'string') fail(400, 'Choose a reason for access.');
        const deadline = performance.now() + 10000;
        if (db.canReserve) (await waitForWrite(db.schema, 'clinical', deadline))();
        else while (!beginWrite(db.schema, 'clinical', deadline)) await delay(3);
        let selection;
        try {
          refreshWriter();
          if (!canBrowseEd(user) || !allows(user, 'breakGlass')) fail(403, 'Your role cannot open patient charts.');
          const current = currentSnapshot(), { readable } = chartRules(user, current);
          const hidden = new Set(current.records.filter(record => !readable(record)).map(record => record.patient.id));
          selection = [...maskedEmergency(current.records, user, hidden)].find(item => item.row.ref === body.ref);
          if (!selection) fail(409, 'The ED board changed. Refresh and select the patient again.');
          accessLog.record(selection.id, { reason: body.reason }, user, current, Date.now() - settingsFor(user).breakGlassHours * 3600000, hospitalId);
          db.exec('COMMIT');
        } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
        send(res, 200, { ...clientWorkspace(user), openedPatientId: selection.id });
        return true;
      }
      const chartAccess = route.match(/^\/patients\/([^/]+)\/access$/);
      if (req.method === 'POST' && chartAccess) {
        const body = await json(req);
        const id = chartAccess[1];
        const inputs = await prefetchChart(id, brief);
        const response = await readChartRequest(id, inputs, body);
        if (response) { send(res, 200, response); return true; }
        const deadline = performance.now() + 10000;
        if (db.canReserve) (await waitForWrite(user.id, id, deadline))();
        else while (!beginWrite(user.id, id, deadline)) await delay(3);
        const includeChart = req.headers['x-ehr-chart-only'] === '1';
        let access, current, version;
        try {
          refreshWriter();
          if (includeChart) version = chartRevision.get(id);
          current = chartSnapshot(id, inputs, brief);
          const target = chartRecord(current, id);
          if (!allows(user, 'breakGlass') && !canRead(user, id, current)) fail(403, 'Your role cannot open patient charts.');
          access = accessLog.record(id, body, user, current, Date.now() - settingsFor(user).breakGlassHours * 3600000, hospitalId, Boolean(target) && chartRules(user, current, true).treated(target));
          db.exec('COMMIT');
        } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
        if (includeChart) {
          // Recheck access after committing the opening. Reuse its clinical
          // rows only when no concurrent edit changed the snapshot.
          const latest = chartRevision.get(id);
          const unchanged = latest.version === version.version && latest.note === version.note;
          access = { ...access, ...loadChart(id, unchanged ? current : undefined) };
        }
        send(res, 200, access);
        return true;
      }
      const disclosure = route.match(/^\/patients\/([^/]+)\/disclosure$/);
      if (req.method === 'POST' && disclosure) {
        const body = await json(req);
        if (body.action === 'stay-certificate') {
          fields(body, ['action', 'encounterId', 'verified', 'name', 'hospital', 'from', 'until']);
          const { name, hospital, stays } = stayOptions(disclosure[1]);
          const stay = stays.find(item => item.encounterId === body.encounterId);
          if (!stay) fail(400, 'Choose a completed inpatient stay at this hospital.');
          if (body.verified !== true) fail(400, 'Verify the patient’s identity and request first.');
          if (name !== body.name || hospital !== body.hospital || stay.from !== body.from || stay.until !== body.until) {
            fail(409, 'The stay or patient details changed. Open the certificate again.');
          }
          const issued = tallinnDate(getDemoNow());
          accessLog.disclose(disclosure[1], user, 'released', name, undefined, { basis: 'Patient consent', verified: true,
            scope: ['stay-certificate/' + stay.encounterId], feature: 'Hospital stay certificate', hospital, from: stay.from, until: stay.until, issued });
          send(res, 200, { name, hospital, from: stay.from, until: stay.until, issued });
          return true;
        }
        // Information given (or refused) by phone or in person: the recipient, the basis or "Declined" and a short detail.
        if (body.action === 'told') {
          fields(body, ['action', 'recipient', 'basis', 'detail', 'occurredAt']);
          if (!user.baseRoles?.length || isCareAssistant(user)) fail(403, 'Only clinical staff log information given about a patient.');
          const recipient = text(body.recipient, 'Recipient', 160), detail = body.detail === undefined || body.detail === '' ? null : text(body.detail, 'Details', 300);
          if (![...releaseBases, 'Declined'].includes(body.basis)) fail(400, 'Choose the basis for giving information, or Declined.');
          patient(disclosure[1]);
          if (!canRead(user, disclosure[1])) fail(403, 'Open this patient’s chart with a reason for access first.');
          let occurredAt;
          if (body.occurredAt !== undefined && body.occurredAt !== '') {
            try { occurredAt = tallinnTimeToISO(body.occurredAt); }
            catch (error) { fail(400, error.message); }
            if (Date.parse(occurredAt) > Date.parse(getDemoNow())) fail(400, 'Call or disclosure time cannot be in the future.');
          }
          send(res, 200, accessLog.disclose(disclosure[1], user, 'told', recipient, undefined, { basis: body.basis, ...(detail ? { detail } : {}), ...(occurredAt ? { occurredAt } : {}) })); return true;
        }
        // SIM17: a release of information names the recipient, the legal basis and the documents released (a subset of the chart).
        const released = body.action === 'released';
        fields(body, released ? ['action', 'recipient', 'basis', 'scope', 'decision'] : ['action', 'recipient']);
        if (!released && body.action !== 'printed') fail(400, 'Choose a known disclosure.');
        if (released && !allows(user, 'exportRecord')) fail(403, 'Your role does not release patient records.');
        const recipient = released || body.recipient !== undefined ? text(body.recipient, 'Recipient', 160) : null;
        if (released && !releaseBases.includes(body.basis)) fail(400, 'Choose the legal basis of the release.');
        // A refused police request is logged with its decision and no documents.
        const decision = released && body.decision !== undefined && body.decision !== '' ? text(body.decision, 'Decision', 200) : null;
        if (released && (!Array.isArray(body.scope) || (!body.scope.length && !(body.basis === 'Police request' && decision)) || body.scope.length > 100 || new Set(body.scope).size !== body.scope.length || body.scope.some(id => typeof id !== 'string'))) fail(400, 'Choose the documents to release.');
        patient(disclosure[1]);
        if (!canRead(user, disclosure[1])) fail(403, 'Open this patient’s chart with a reason for access first.');
        if (released) {
          const record = chartRecord(scopeNotes(chartSnapshot(disclosure[1]), user), disclosure[1]);
          // Mirrors releasableDocuments (ehr/security.js): also non-draft specialty records and signed discharge documents.
          // A note closed to the releaser (the records office and psychiatric notes) cannot be released by them.
          const documents = new Set([...record.notes.filter(note => !['Voided', 'Draft', 'Awaiting signature'].includes(note.status) && noteReadable(note, user)).map(note => note.id), ...(record.imaging || []).map(item => item.id), ...record.events.filter(event => event.operationId).map(event => event.operationId),
            ...(record.specialties || []).filter(item => !['Draft', 'Entered in error'].includes(item.status)).map(item => item.id), ...(record.dischargeDocuments || []).filter(item => !item.external && item.status === 'Signed').map(item => item.id)]);
          if (body.scope.some(id => !documents.has(id))) fail(400, 'Choose the documents to release.');
          // The patient's consent cannot cover a contact the patient refused information to. Other bases, such as a court, stay allowed.
          if (body.basis === 'Patient consent' && refusedContact(record.patient, recipient)) fail(400, 'The patient refused information to this contact. Patient consent does not cover this release.');
          // The basis must match the existing warning in the release form. Check
          // only readable documents, after rejecting inaccessible identifiers.
          if (body.basis === 'Police request' && (
            record.notes.some(note => body.scope.includes(note.id) && noteServices(note).includes('psychiatry')) ||
            record.specialties?.some(item => body.scope.includes(item.id) && specialtyKinds[item.kind]?.group === 'psychiatry')
          )) fail(403, 'The selection includes psychiatric records. A police request alone does not allow their release: it needs a court order or the patient’s consent.');
          send(res, 200, accessLog.disclose(disclosure[1], user, 'released', recipient, undefined, { basis: body.basis, scope: body.scope, ...(decision ? { decision } : {}) })); return true;
        }
        send(res, 200, accessLog.disclose(disclosure[1], user, 'printed', recipient)); return true;
      }
      if (req.method === 'PUT' && route === '/profile') {
        const body = await json(req);
        // Working roles choose a presentation; assigned roles, rights and ward stay under administration.
        fields(body, ['hospitalId', 'avatar', 'currentPassword', 'newPassword', 'workingRole', 'startArea', 'defaultWardId', 'wardMode', 'viewDefaults', 'phrases', 'caseNotifications']);
        if (body.workingRole !== undefined && !workingRolesFor(user).includes(body.workingRole)) fail(400, 'Choose an available working role.');
        if (!hospitals.some(item => item.id === body.hospitalId)) fail(400, 'Choose a known hospital.');
        checkAvatar(body.avatar);
        const stored = storedProfile(user.id);
        const proposed = { ...user, workingRole: body.workingRole ?? user.workingRole };
        const areas = signInAreas(proposed);
        const preferences = { ...stored.preferences };
        if (body.viewDefaults !== undefined) Object.assign(preferences, checkViewDefaults(proposed, body.viewDefaults, fail));
        if (body.caseNotifications !== undefined) discharge.checkCaseNotifications(user, body.caseNotifications);
        const phrases = body.phrases === undefined ? undefined : checkPhrases(body.phrases);
        if (body.startArea !== undefined) {
          if (body.startArea !== '' && !areas.some(area => area.id === body.startArea)) fail(400, 'Choose an available work area.');
          if (body.startArea) preferences.startArea = body.startArea;
          else delete preferences.startArea;
        }
        if (body.defaultWardId !== undefined || body.wardMode !== undefined) {
          if (!areas.some(area => area.id === 'ward')) fail(403, 'Ward beds is unavailable for this working role.');
          // All wards are browsable. Selecting one here never changes wardId or the masking of occupants.
          if (body.defaultWardId !== undefined) {
            if (body.defaultWardId !== '' && !departments.some(department => department.wards.some(ward => ward.id === body.defaultWardId))) fail(400, 'Choose a known ward.');
            if (!body.defaultWardId || body.defaultWardId === user.wardId) delete preferences.defaultWardId;
            else preferences.defaultWardId = body.defaultWardId;
          }
          if (body.wardMode !== undefined) {
            if (!['map', 'list'].includes(body.wardMode)) fail(400, 'Choose a valid ward view.');
            preferences.wardMode = body.wardMode;
          }
        }
        const preferencesChanged = !isDeepStrictEqual(stored.preferences ?? {}, preferences);
        let { passwordHash } = stored;
        if (body.newPassword !== undefined && body.newPassword !== '') {
          if (ops.environment === 'demo') fail(403, 'Passwords cannot be changed in the demo environment.', { code: 'demo_locked' });
          if (typeof body.newPassword !== 'string' || body.newPassword.length < 12 || body.newPassword.length > 128) fail(400, 'The new password must contain 12 to 128 characters.');
          if (body.newPassword === demoPassword) fail(400, 'Choose a password other than the demo password.');
          if (passwordHash && !passwordMatches(body.currentPassword, passwordHash)) { security.event('password.changeRefused', context, { userId: user.id, userName: user.name }); fail(403, 'The current password is incorrect.'); }
          passwordHash = hashPassword(body.newPassword);
          security.event('password.changed', context, { userId: user.id, userName: user.name });
          // Sessions opened with the old password end; this one stays.
          deleteOtherSessions.run(user.id, sessionHash(sessionToken(req) || ''));
        }
        const profile = { ...stored, hospitalId: body.hospitalId, avatar: body.avatar };
        if (preferencesChanged) profile.preferences = preferences;
        if (phrases) profile.phrases = phrases;
        if (body.caseNotifications) profile.caseNotifications = body.caseNotifications;
        if (body.workingRole !== undefined) profile.workingRole = body.workingRole;
        if (passwordHash) profile.passwordHash = passwordHash;
        saveOwnProfile(user.id, profile);
        if (body.caseNotifications) appendAudit(change('notifications.updated', 'notifications', user.id, 'admin', stored.caseNotifications || null, body.caseNotifications), 'clinician', user, context);
        if (phrases) security.event('profile.phrasesChanged', context, { userId: user.id, userName: user.name });
        if (preferencesChanged) security.event('profile.defaultsChanged', context, { userId: user.id, userName: user.name });
        send(res, 200, clientWorkspace(withProfile(user))); return true;
      }
      // Personal lab order sets: account settings like the rest of the profile, so Reset demo keeps them.
      if (req.method === 'PUT' && route === '/profile/lab-favorites') {
        const body = await json(req);
        fields(body, ['favorites']);
        saveOwnProfile(user.id, { ...storedProfile(user.id), labFavorites: checkLabFavorites(body.favorites) });
        send(res, 200, clientWorkspace(withProfile(user))); return true;
      }
      // Personal quick phrases for the note editor, inserted by picking them or typing their short code.
      if (req.method === 'PUT' && route === '/profile/phrases') {
        const body = await json(req);
        fields(body, ['phrases']);
        saveOwnProfile(user.id, { ...storedProfile(user.id), phrases: checkPhrases(body.phrases) });
        send(res, 200, clientWorkspace(withProfile(user))); return true;
      }
      // Only mutate the caller's navigation list. Never return membership or change chart access.
      if (req.method === 'PUT' && route === '/profile/recent-charts') {
        const body = await json(req);
        fields(body, ['remove']);
        const id = text(body.remove, 'Patient ID', 120);
        refreshWriter();
        if (!canUseWorkspace(user, 'clinician')) fail(403, 'Your staff role cannot use this workspace.');
        if (accessLog.forgetRecentChart(user.id, hospitalId ?? user.hospitalId, id)) {
          security.event('profile.shortcutRemoved', context, { userId: user.id, userName: user.name });
        }
        send(res, 200, { session: sessionInfo(user, context) });
        return true;
      }
      // View preferences that follow the user to any computer; only the keys sent change.
      if (req.method === 'PUT' && route === '/profile/preferences') {
        const body = await json(req), preferences = { ...storedProfile(user.id).preferences };
        fields(body, ['patientColumns', 'showHolidays', 'favourites']);
        if (body.patientColumns !== undefined) preferences.patientColumns = sharedSections.patientColumns.check(body.patientColumns);
        if (body.showHolidays !== undefined) preferences.showHolidays = sharedSections.showHolidays.check(body.showHolidays);
        if (body.favourites !== undefined) preferences.favourites = checkFavourites(body.favourites);
        saveOwnProfile(user.id, { ...storedProfile(user.id), preferences });
        send(res, 200, clientWorkspace(withProfile(user))); return true;
      }
      const requestedRole = req.headers['x-demo-role'];
      const role = user.supportRole && requestedRole === 'support' ? 'clinician' : requestedRole;
      roleRequired(role);
      // A full classification release (ICD-10, the HIF service list) is saved in one catalogue request.
      const body = await json(req, route === '/attachments' ? 3 * 1024 * 1024 : route.startsWith('/admin/catalogues/') ? 8 * 1024 * 1024 : maximumBody);
      fields(body, Object.keys(body && typeof body === 'object' ? body : {}));
      // Revisions of saved clinical data (PUT) and reversals carry the reason for the change; the organisation can make it
      // mandatory. Administration and the person's own profile are logged by their own entries.
      const reason = changeReasonOf(req);
      if (!reason && settingsFor(user).changeReason === 'required' && !/^\/(admin|profile)/.test(route) && (req.method === 'PUT' || /\/revert$/.test(route))) fail(400, 'Give a reason for this change.', { code: 'reason_required' });
      // Patient-scoped changes need the same care relationship (or logged reason) as reading the chart, except the steps that
      // start one: an emergency arrival, an admission or visit (also from a bed booking or an outpatient arrival), and booking an appointment,
      // a dialysis series or a bed. Inbound interface messages stand in for a device or another system, which names the patient.
      const patientId = typeof body?.patientId === 'string' ? body.patientId : route.match(/^\/patients\/([^/]+)\//)?.[1];
      const startsCare = req.method === 'POST' && !(route === '/bed-bookings' && body?.expectedAt !== undefined) && (['/emergency/arrivals', '/appointments', '/specialties/dialysis-series', '/bed-bookings'].includes(route) || /^\/patients\/[^/]+\/encounters$|^\/bed-bookings\/[^/]+\/admit$|^\/appointments\/[^/]+\/arrive$|^\/interfaces\/[^/]+\/messages$/.test(route));
      // These change scheduling metadata only; the outpatient module checks the booking right, version and slot rules.
      // The bed module checks chart access for a bed booking cancellation itself (a bed manager needs none).
      const schedulesAppointment = req.method === 'POST' && /^\/appointments\/[^/]+\/(move|cancel|no-show)$|^\/bed-bookings\/[^/]+\/cancel$/.test(route);
      // Reset and administration act on the whole system and are limited by role instead.
      let registeredPatientId, merged;
      const posting = req.method === 'POST' && Boolean(patientId);
      const singleNote = posting && route === '/notes' && body.referralId === undefined && body.operationId === undefined;
      // A routine lab order only checks this patient's orders and visit.
      // Keep the exclusive gate for linked samples, research, stock, tasks
      // and multi-record transitions. Signed appends and ID allocation keep
      // their existing transaction-scoped ordering.
      const singleOrder = posting && route === '/orders';
      const owner = await editOwner(req.method, route, body);
      const independent = singleNote || (singleOrder && body.sameSampleOf === undefined &&
        body.sourceOrderId === undefined && body.studyId === undefined) ||
        (posting && (route === '/vitals' || route === '/home-medications' ||
          (route === '/discharge-documents' && body.sign === false)));
      const lockPatient = owner?.patient ?? (independent ? patientId : undefined);
      const oneChart = posting && ['/vitals', '/medications', '/doses', '/events'].includes(route);
      const prepare = () => singleOrder ? chartSnapshot(patientId) : oneChart ? selectedSnapshot([patientId]) : mutationSnapshot(route, body);
      const prefetch = !lockPatient && route !== '/reset' && !route.startsWith('/admin/');
      const returnChart = (singleNote || singleOrder) && req.headers['x-ehr-chart-only'] === '1';
      let appended;
      const inputs = (lockPatient || singleOrder) && await prefetchChart(lockPatient || patientId);
      const readVersion = () => lockPatient || singleOrder ? chartRevision.get(lockPatient || patientId) : revision.get();
      const version = lockPatient ? inputs?.version : prefetch && readVersion();
      // Move pure assembly outside the lock. A stale snapshot or any rule
      // requiring database work falls back to in-transaction assembly.
      const prior = lockPatient ? assembleInputs(lockPatient, inputs)
        : prefetch && (singleOrder ? chartSnapshot(patientId, inputs) : prepare());
      const deadline = performance.now() + 10000;
      if (db.canReserve) (await waitForWrite(db.schema, 'clinical', deadline, lockPatient))();
      else while (!beginWrite(db.schema, 'clinical', deadline, lockPatient)) await delay(3);
      try {
        refreshWriter();
        const latest = prior && readVersion();
        const unchanged = prior && version.version === latest.version && version.note === latest.note;
        if (owner && owner.query.get(owner.id)?.id !== lockPatient) fail(409, 'Your access changed. Refresh the workspace.');
        const prepared = unchanged ? prior : lockPatient ? chartSnapshot(lockPatient, prior ? null : inputs) : prepare();
        if (unchanged && lockPatient) {
          useWardStructure(prepared.admin.config.orgUnits);
          useWardLayouts(prepared.wardLayouts);
        }
        if (user.supportRole) {
          if (role !== 'clinician' || !supportRoute(user, req.method, route)) fail(403, 'Your staff role cannot use this workspace.');
          if (route !== '/patients') {
            const target = supportOwner(route, body, prepared);
            if (!target || !canRead(user, target, prepared)) fail(403, 'Your staff role cannot use this workspace.');
            // An open transport permits only transport work for another ward's patient.
            if (user.supportRole === 'ward-assistant' && !route.startsWith('/transports') && !canReadWardPatient(user, chartRecord(prepared, target) || chartRecord(chartSnapshot(target), target))) fail(403, 'Your staff role cannot use this workspace.');
          }
          if (route.endsWith('/details/contact')) fields(body.value, ['address', 'email', 'phone', 'nextOfKin']);
          if (route === '/patients' && body.contact) {
            if (body.contact.nextOfKin) fail(403, 'Your role cannot change this patient field.');
            checkFieldChange(user, 'contact', {}, Object.fromEntries(Object.entries(body.contact).filter(([, value]) => value != null)));
          }
        }
        const before = startsCare || schedulesAppointment || route === '/reset' || route.startsWith('/admin/') ? null : prepared;
        // Starting care opens the chart without a reason; the access log shows who did it for a patient they could not read.
        const beforeStart = startsCare ? prepared : null;
        if (patientId && !startsCare && !schedulesAppointment && !canRead(user, patientId, before || undefined)) fail(403, 'Open this patient’s chart with a reason for access first.');
        activeAddress = context.ip; activeUser = user;
        const changes = [mutate(req.method, route, body, role, user, prepared, context)].flat().map(entry => synchronizeAllergyChange(entry, before));
        // Transfers, direct bed allocations and theatre moves all record the same location revision.
        for (const move of changes.filter(entry => entry.action === 'location.updated')) {
          for (const bed of adt.cleanVacatedBed(move.before, move.after)) {
            const id = randomBytes(12).toString('hex');
            move.bedRelease = { id, bedId: bed.entityId, wardId: bed.patientId, previous: before?.bedStatuses[bed.entityId] ?? null };
            changes.push({ ...bed, bedReleaseId: id });
          }
        }
        if (lockPatient && changes.some(entry => entry.patientId !== lockPatient)) fail(409, 'Your access changed. Refresh the workspace.');
        changes.push(...beds.placementChanges(changes));
        // Tasks also come from nursing, theatre and orders. Schedule on all creation paths and reassignment.
        for (const { entityType, before: previous, after: task } of changes) {
          if (entityType !== 'task' || task?.priority !== 'High' || task.status !== 'open' || !Number.isFinite(Date.parse(task.dueAt))) continue;
          if (previous?.status === 'open' && previous.assignedTo === task.assignedTo && previous.dueAt === task.dueAt && previous.priority === task.priority) continue;
          const record = chartRecord(prepared, task.patientId);
          task.escalation = escalationFor(record, task.assignedTo, task.dueAt, settings(), allStaff());
          saveTask.run(task.id, JSON.stringify(task));
        }
        // Birth registration also creates a patient, alongside changes to the mother's existing chart.
        registeredPatientId = changes.find(entry => entry.action === 'patient.registered')?.patientId;
        // SIM17 B2: a clinician adds the case to the identified person's record without having opened it, given its personal code (the merge checks it).
        merged = changes.find(entry => entry.action === 'patient.merged');
        // Imports and secondary modules must respect the same structured-field policy.
        for (const entry of changes) {
          if (patientDetailTypes.includes(entry.entityType)) checkFieldChange(user, entry.entityType, entry.before, entry.after);
          // The registration desk sets the code when registering or identifying a temporary identity (SIM17), not otherwise.
          if (!(directoryAccess(user) && ['patient.registered', 'patient.identified'].includes(entry.action)) && entry.entityType === 'patient') for (const key of ['personalCode', 'contact', 'bloodType', 'weightKg', 'allergies', 'conditions']) {
            if (!isDeepStrictEqual(entry.before?.[key], entry.after?.[key])) checkFieldChange(user, key, entry.before?.[key], entry.after?.[key]);
          }
        }
        for (const entry of changes.filter(item => item.entityType === 'careProfile' && item.after === 'General care')) {
          const unlinks = orIcu.unlinkMonitors(entry.patientId, user);
          changes.push(...unlinks.map(unlink => entry.admissionId ? { ...unlink, admissionId: entry.admissionId } : unlink));
        }
        // Routes keyed by a record id (an entry, an answer, an invoice) are checked by the patients their changes touch, as before the change.
        // A newly assigned registration ID has no pre-existing chart. All
        // existing patients touched by the same transaction still need access.
        if (before) for (const id of new Set(changes.map(entry => entry.patientId))) if (id && id !== patientId && id !== registeredPatientId && !(merged?.identified && id === merged.patientId) && !canRead(user, id, before)) fail(403, 'Open this patient’s chart with a reason for access first.');
        // Log derived responsibility changes separately. Scheduling staff never receive the affected charts.
        if (['/teamwork/coverage','/teamwork/absences'].includes(route) || route.startsWith('/admin/users/') || route.startsWith('/admin/roles/')) recordRoutingChanges(user,context);
        for (const entry of changes) appendAudit(entry, user.supportRole || role, user, context, reason);
        if (!lockPatient && changes.some(entry => ['appointment', 'serviceOrder', 'imagingOrder', 'calendar', 'studySlot', 'studyHours', 'staffUpdate', 'teamwork', 'orderCatalogue'].includes(entry.entityType)
          || entry.action.startsWith('reservation.') || route.startsWith('/study-') || route.startsWith('/specialties') || route.startsWith('/calendar/') || route.startsWith('/teamwork/'))) interop.reconcile();
        if (changes.some(item => item.entityType === 'location' || item.entityType === 'bed' ||
          item.entityType === 'encounter' && [item.before, item.after].some(stay => stay?.type === 'Inpatient'))) {
          const census = currentSnapshot().capacity;
          for (const entry of changes) if (['bed.placed', 'ward.rooms', 'bed.removed'].includes(entry.action)) {
            capacity.checkLayout(census, entry.patientId.slice('ward:'.length));
          }
          capacity.record(census);
        }
        // The per-patient lock still protects the insertion here. Only a
        // standalone note can use the same incremental assembly as polling.
        if (returnChart && singleNote && inputs && changes.length === 1 && changes[0].action === 'note.created') {
          const version = chartRevision.get(patientId);
          if (inputs.version.version === version.version) appended = { prepared, note: changes[0].after, version };
        }
        if (beforeStart) for (const id of new Set(changes.map(entry => entry.patientId))) if (id && !canRead(user, id, beforeStart)) accessLog.disclose(id, user, 'careStarted');
        db.exec('COMMIT');
        for (const token of spentSecondTokens) secondTokens.delete(token);
      }
      catch (error) { db.exec('ROLLBACK'); throw error; }
      finally { activeAddress = activeUser = undefined; spentSecondTokens.length = 0; for (const failure of secondFailures.splice(0)) security.event('signin.failed', context, failure); }
      if (returnChart) {
        const latest = appended && chartRevision.get(patientId);
        const snapshot = appended && latest.version === appended.version.version && latest.note === appended.version.note
          ? withAddedNotes(appended.prepared, [appended.note]) : chartSnapshot(patientId);
        const result = chartResponse(snapshot, chartRecord(snapshot, patientId), user, context, undefined, expanded);
        if (route === '/orders') result.orders = snapshot.orders.filter(order => order.patientId === patientId);
        send(res, 200, result);
        return true;
      }
      const oneTimePassword = issuedPasswords.get(body);
      // Changing the fallback can change the administrator's own ward and access version.
      if (route === '/admin/settings/defaultWardId') {
        user = userFor(req, context, false);
        if (!user) fail(401, 'Sign in to continue.', { code: 'signin_required' });
      }
      const response = clientWorkspace(user, undefined, [registeredPatientId || patientId].filter(id => id && id.length <= 120 && !id.includes('\0')));
      if (registeredPatientId) response.registeredPatientId = registeredPatientId;
      if (merged?.checks) response.merge = { checks: merged.checks, allergyMatches: merged.allergyMatches };
      if (oneTimePassword) response.oneTimePassword = oneTimePassword;
      send(res, 200, response);
    } catch (error) {
      const status = userFacing(error) ? error.status || (/already ordered/i.test(error.message) ? 409 : 400) : 500;
      try {
        if (status === 500) {
          console.error('EHR API failed:', error);
          security.event('server.error', context, { userId: user?.id ?? null, userName: user?.name ?? null, status, message: String(error.message).slice(0, 500), errorType: error.constructor?.name ?? null, errorCode: error.code ?? null });
        } else if (user && [401, 403, 429].includes(status) && !context.route.startsWith('/session')) {
          security.event('request.refused', context, { userId: user?.id ?? null, userName: user?.name ?? null, status, message: error.message });
        }
      } catch (logError) { console.error('EHR security log failed:', logError); }
      if (user?.supportRole && error.details && !['booking_warnings', 'service_warnings', 'reason_required', 'session_changed'].includes(error.details.code)) {
        send(res, status, { error: status === 500 ? 'The demo request could not be saved.' : error.message, code: error.details.code });
        return true;
      }
      if (error.details?.current?.patientId && (!user || !canRead(user, error.details.current.patientId))) {
        send(res, status, { error: error.message, code: error.details.code });
        return true;
      }
      send(res, status, { error: status === 500 ? 'The demo request could not be saved.' : error.message, ...(status === 500 ? {} : error.details || {}) });
    } finally {
      try {
        if (db.dirtyLogs) security.checkpoint();
      } catch (checkpointError) { console.error('EHR log head checkpoint failed:', checkpointError); }
      if (background && !deferStartup) flushLogs();
    }
    return true;
  }
  watchWorkspaceTables();
  if (demoCases) {
    db.exec('BEGIN');
    try {
      // Only a fresh workspace gets the board. Reopening an existing
      // database must preserve practice edits, including an emptied board.
      const fresh = db.prepare(`INSERT INTO ops_meta (key,value)
        SELECT 'emergencyDemo','1' WHERE NOT EXISTS (SELECT 1 FROM audit)
          AND NOT EXISTS (SELECT 1 FROM patients) AND NOT EXISTS (SELECT 1 FROM ed_visits)
        ON CONFLICT (key) DO NOTHING`).run();
      if (fresh.changes) {
        const system = { id: 'system', name: 'EHIS' };
        for (const entry of populateDemo()) appendAudit(entry, 'clinician', system, { ip: null, sessionId: null }, 'Initial demo cases');
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); db.close(); throw error; }
  }
  security.checkpoint();
  // One worker publishes locator updates and forwards logs from all writers.
  // Wait for every worker's schema setup before starting the background seal.
  function flushLogs() {
    try { security.forward(); } catch (error) { console.error('EHR syslog forwarding failed:', error); }
    try { sync.seal(); } catch (error) { console.error('EHR change log sealing failed:', error); }
  }
  // Live transitions need an audit even when nobody has the chart open.
  // Use the same writer lock as clinical mutations and retry a busy tick.
  let timer, routingTimer, observedMinute;
  function checkDutyChanges() {
    if (db.isTransaction) return;
    try {
      clock.run(() => {
        const minute = Math.floor(Date.parse(getDemoNow()) / 60000);
        if (clock.current().mode !== 'live' || observedMinute === minute || !beginWrite(db.schema,'clinical',Infinity)) return;
        try {
          recordRoutingChanges();
          interop.reconcile();
          db.exec('COMMIT');
          observedMinute = minute;
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      });
    } catch (error) { console.error('Consultation schedule refresh failed',error); }
  }
  function start() {
    if (!background) return;
    if (!routingTimer) routingTimer = setInterval(checkDutyChanges,15000).unref();
    sync.seal();
    if (deferStartup && !timer) timer = setInterval(flushLogs, 100).unref();
  }
  if (!deferStartup) start();
  return { handle, start, warmUp: () => db.warmUp(), privatePaths: { files: privateFiles, folders: ops.privateFolders }, integrity: () => ({ ...security.verify(), sync_events: sync.verify() }), workspace: currentSnapshot, history: (...args) => clock.run(() => history(...args)), ops, isDatabaseFile: filename => privateFiles.includes(normalizePath(filename)) || ops.privateFolders.some(folder => normalizePath(filename).startsWith(normalizePath(folder) + path.sep)), close: () => { clearInterval(timer); clearInterval(routingTimer); ops.close(); db.close(); } };
}
