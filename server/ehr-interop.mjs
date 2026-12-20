import { releaseDeclined } from '../ehr/access-log.js';
import { operationDescription } from '../ehr/or-icu.js';
import { scopeNotes, mayCompileNote } from '../ehr/note-access.js';
import { hasRestrictedDataAccess } from '../ehr/data-access.js';
// r3 Interoperability: interface registry with a shared message log, demo X-Road envelopes, mocks of national registries,
// hospital systems and medical devices (request → response or rejection, simulated outage), inbound HL7 processing,
// the FHIR R4 read facade and CDA export, chart attachments, and the patient portal API.
// Every external system is a local mock: no network calls, fictional data.
import { createHash, randomBytes } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { getDemoNow, patientRecords, draftVitals, vitalAbnormal, vitalSigns, tallinnDate, tests, formulary, homeCourseEnded, homePending, hospitalStop, sameRoute, prnLimits as doseLimits } from '../ehr/model.js';
import { nursingDischargeSections, fallsInStay } from '../ehr/nursing.js';
import { activeIsolation, cdiffTests, cdiffResults } from '../ehr/infection-oncology.js';
import { getStaffItems } from '../ehr/staff.js';
import { qualitativeObservations, releasedStatuses, workItemTestIds, criticalFlag, isAcknowledged, resultReference } from '../ehr/lab-results.js';
import { seededImagingOrders } from '../ehr/radiology.js';
import { mainDiagnosis, portalHeld } from '../ehr/diagnoses.js';
import { icd10Name, icd10LayName } from '../ehr/icd10.js';
import { parsePersonalCode, activeEncounter, stayEncounterIds } from '../ehr/adt.js';
import { workspacesFor } from '../ehr/navigation.js';
import { isAdmin, staff, careTeamFor } from '../ehr/care-teams.js';
import { plainText } from '../ehr/rich-text.js';
import { kitchenDiet, restrictions as dietRestrictions, studies, addDays } from '../ehr/specialties.js';
import { createReservations } from './ehr-reservations.mjs';
import { canBook, checkBooking, templateSlots, holidayOn } from '../ehr/outpatient.js';
import { dialysisBookingProblem } from '../ehr/dialysis.js';
import { receivingPD } from '../ehr/nephrology.js';
import { canReadWard, departments, wardById } from '../ehr/wards.js';
import { csvText } from '../ehr/views.js';
import {
  canReadExchangeDiagnostics, validLaunchUrl, datasetVariables, datasetRows, interfaceSystems, systemOf, interfaceModes, nationalDocuments, exchangeType, inboundSystems, defaultDeviceInterfaces, defaultInterfaceRules, vitalFields,
  attachmentCategories, attachmentTypes, maximumAttachmentBytes, fileTypeMatches, keywordList, privacyRequestTypes, consentTypes, defaultConsents, selfMeasurements, questionnaires,
  questionnaireScore, measurementFlag, msh, pid, hl7Stamp, hl7Escape, parseHl7, stockLevel, vaccines, vaccinationSites, payers, bloodProducts, externalTests, treatmentIntents,
  radiotherapyTechniques, chemotherapyRegimens, sterileKits, measurementText,
} from '../ehr/interop.js';
import { fhirRead, cdaDocument, pdfText, pdfValues } from './ehr-fhir.mjs';

const canAttach = user => ['doctor', 'resident', 'nurse', 'physiotherapist'].includes(user?.role);
import { allows } from '../ehr/permissions.js';
const canExchange = user => allows(user, 'exchangeData');
const service = (id, name, role) => ({ id: `svc-${id}`, name, role, admin: false, hospitalId: null, wardId: null });
// Interface service accounts: inbound messages act through the same API rules as people do.
const services = {
  pacs: service('pacs', 'National PACS · RIS interface (service)', 'radiologist'), lis: service('lis', 'LIS interface (service)', 'laboratory'),
  evisiit: service('evisiit', 'E-Visiit interface (service)', 'doctor'), vdr: service('vdr', 'Digital registration (VDR) interface (service)', 'nurse'),
};
const plusDays = (days, hour = 8) => { const at = new Date(Date.parse(getDemoNow()) + days * 86400000); at.setUTCHours(hour - 2, 0, 0, 0); return at.toISOString(); };
const json = value => JSON.stringify(value, null, 2);
const gasSpecimenCodes = new Map([
  ['Arterial blood', 'BLDA'], ['Capillary blood', 'BLDC'], ['Venous blood', 'BLDV'],
]);
// OBR-15 carries the legacy specimen source for the demo's HL7 v2.5 messages.
const specimenSource = material => gasSpecimenCodes.has(material)
  ? `${gasSpecimenCodes.get(material)}&${material}&HL70070` : undefined;
const kitchenMessage = (record, snapshot) => {
  const diet = kitchenDiet(record, tallinnDate(getDemoNow()), snapshot.specialties?.catalogues);
  return { menu: diet.menu, restrictions: dietRestrictions.filter(([id]) => diet.restrictions.includes(id)).map(([, label]) => label), texture: diet.texture, drinks: diet.drinks, meals: diet.meals, supplement: diet.supplement, note: diet.note };
};

export function createInterop(db, { clockMode = () => 'fixed', scheduling, defaultLanguage = () => 'browser', disclose, fail, fields, text, change, currentTime, nextId, roleRequired, post, workspace, currentSnapshot, byCode, patientBatches, audit, readJson, send, readableBy, fileDetail, labResultRows, labPayload, bedPlans = () => [], notice = () => {}, demoSignIn = () => true, event = () => {}, locked = () => false }) {
  db.exec(`CREATE TABLE IF NOT EXISTS interface_messages (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS interface_config (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS interop_rows (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS attachments (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE INDEX IF NOT EXISTS attachments_full_text ON attachments USING gin(ehr_attachment_vector(data))
      WHERE ehr_text(data,'$.status')='Current';
    CREATE TABLE IF NOT EXISTS attachment_files (id TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BYTEA NOT NULL, rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS privacy_requests (id TEXT PRIMARY KEY, patient_id TEXT NOT NULL, kind TEXT NOT NULL, requested TEXT NOT NULL, decision TEXT, decided TEXT, rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE UNIQUE INDEX IF NOT EXISTS privacy_request_open ON privacy_requests(patient_id,kind) WHERE decision IS NULL;
    CREATE TABLE IF NOT EXISTS portal_sessions (token_hash TEXT PRIMARY KEY, patient_id TEXT NOT NULL, expires_at BIGINT NOT NULL, rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);`);
  if (!db.columns('portal_sessions').some(c => c.name === 'last_seen')) db.exec('ALTER TABLE portal_sessions ADD COLUMN last_seen BIGINT');
  db.exec('ALTER TABLE privacy_requests ADD COLUMN IF NOT EXISTS details TEXT, ADD COLUMN IF NOT EXISTS outcome TEXT');
  const upsert = table => db.prepare(`INSERT INTO ${table} (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data`);
  const saveMessage = upsert('interface_messages'), saveConfig = upsert('interface_config'), saveRow = upsert('interop_rows'), saveAttachment = upsert('attachments');
  const readMessages = db.input('interface_messages', 'SELECT data FROM (SELECT data,rowid FROM interface_messages ORDER BY rowid DESC LIMIT 300) recent ORDER BY rowid');
  const messageById = db.prepare('SELECT data FROM interface_messages WHERE id=?');
  const attachmentById = db.prepare('SELECT data FROM attachments WHERE id=?');
  const resultById = db.prepare('SELECT data FROM lab_results WHERE id=?');
  const readConfig = db.input('interface_config', 'SELECT id,data FROM interface_config'), readRows = db.patientRows('interop_rows'), readAttachments = db.patientRows('attachments'), readForms = db.patientRows('patient_forms');
  const patientMessages = db.prepare("SELECT data FROM interface_messages WHERE ehr_text(data,'$.patientId')=? ORDER BY rowid");
  const readFile = db.prepare('SELECT mime, bytes FROM attachment_files WHERE id=?'), saveFile = db.prepare('INSERT INTO attachment_files (id,mime,bytes) VALUES (?,?,?)');
  const readImagingOrders = db.prepare("SELECT tablename FROM pg_tables WHERE schemaname=current_schema() AND tablename='imaging_orders'");
  const accessEntries = db.prepare("SELECT data FROM chart_access WHERE patient_id=? ORDER BY id DESC");
  // The patient sees each person's ward to tell staff apart.
  // shortcut: read from the demo staff list, not accounts an administrator added later; record the ward on the entry if staff move.
  const staffWard = id => wardById(staff.find(person => person.id === id)?.wardId)?.label || null;
  const portalSession = db.prepare('SELECT patient_id, expires_at, last_seen FROM portal_sessions WHERE token_hash=?');
  const insertPortalSession = db.prepare('INSERT INTO portal_sessions (token_hash,patient_id,expires_at,last_seen) VALUES (?,?,?,?)');
  const touchPortalSession = db.prepare('UPDATE portal_sessions SET last_seen=? WHERE token_hash=?');
  const deletePortalSession = db.prepare('DELETE FROM portal_sessions WHERE token_hash=?');
  const decode = statement => statement.all().map(row => JSON.parse(row.data));
  const messages = () => decode(readMessages), rows = () => decode(readRows), attachments = () => decode(readAttachments);
  const config = () => Object.fromEntries(readConfig.all().map(row => [row.id, JSON.parse(row.data)]));
  const id = (prefix, name) => `${prefix}-${String(nextId(name)).padStart(6, '0')}`;

  const reservations = createReservations({ ...scheduling, db, disclose, workspace, service: services.vdr, fields, fail, text, change, rowChange, audit, id, currentTime, saveConfig });
  // Administrator configuration (kept by Reset demo, like organisation settings).
  const systemConfig = (systemId, stored = config()) => ({ mode: 'Online', vendor: systemOf(systemId)?.vendors?.[0] || null, launchUrl: systemOf(systemId)?.launchUrl || '', ...stored[`system:${systemId}`] });
  const devices = (stored = config()) => [...defaultDeviceInterfaces.map(item => stored[`device:${item.id}`] || item), ...Object.entries(stored).filter(([key, value]) => key.startsWith('device:') && !defaultDeviceInterfaces.some(item => `device:${item.id}` === key)).map(([, value]) => value)];
  const rules = (stored = config()) => defaultInterfaceRules.map(item => ({ ...item, ...stored[`rule:${item.id}`] }));
  const ruleOn = key => rules().find(item => item.on === key || item.on.startsWith(key))?.enabled === true;

  const recordOf = (snapshot, patientId) => { const record = snapshot.records.find(item => item.patient.id === patientId); if (!record) fail(400, 'Choose a known demo patient.'); return record; };
  const encounterOf = (record, encounterId) => { const encounter = record.encounters.find(item => item.id === encounterId); if (!encounter) fail(400, 'Choose an encounter belonging to this patient.'); return encounter; };
  const imagingOrders = () => { const saved = readImagingOrders.get() ? decode(db.patientRows('imaging_orders')) : []; return [...seededImagingOrders.filter(seed => !saved.some(row => row.id === seed.id)), ...saved]; };
  const rowsOf = (kind, patientId) => (patientId ? db.forPatients([patientId], rows) : rows()).filter(row => row.kind === kind);
  const choice = (value, list, message) => { if (!list.includes(value)) fail(400, message); return value; };
  const integer = (value, min, max, message) => { if (!Number.isInteger(value) || value < min || value > max) fail(400, message); return value; };
  const number = (value, min, max, message) => { if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail(400, message); return value; };
  const rejected = reason => ({ status: 'Rejected', reason, response: json({ status: 'REJECTED', error: reason }) });
  const accepted = (response, effects, warning) => ({ status: 'Accepted', response: json(response), effects, warning });

  // Outbound builders: validate input (400 on bad input) and return the request and the mock system's reply.
  const builders = {
    'registry-lab': ({ record, input }) => {
      const result = labResultRows().find(result => result.id === input.resultId && result.patientId === record.patient.id && ['Released', 'Amended'].includes(result.status));
      if (!result) fail(400, 'Choose a released laboratory result of this patient.');
      const report = { resultId: result.id, ...(result.material ? { material: result.material, specimen: result.specimen } : {}), version: result.version, status: result.pending?.length ? 'Partially released' : result.status, ...(result.pending?.length ? { pending: result.pending } : {}), releasedAt: result.releasedAt, analyserId: result.analyserId || null, observations: Object.entries(result.values || result.qualitative || {}).map(([testId, value]) => ({ testId, value, unit: tests[testId]?.unit || '', reference: result.references?.[testId] || null })), micro: result.micro || null, pathology: result.report || null };
      return { request: json(report), respond: () => accepted({ receipt: `REG-DEMO-${result.id}-${result.version}`, resultId: result.id, version: result.version }) };
    },
    'rr-person': ({ record }) => {
      const patient = record.patient;
      return { request: json({ personalCode: patient.personalCode || null, purpose: 'Treatment' }), respond: () => {
        if (!patient.personalCode) return rejected('Person not found in the population register (demo): the patient has no personal identification code.');
        if (!parsePersonalCode(patient.personalCode) && !(demoSignIn() && /^99\d{9}$/.test(patient.personalCode))) return rejected('Invalid personal identification code.');
        // The demo register holds a newer address for Leo Anders, so the comparison has something to show.
        const address = patient.id === 'DEMO-2051' ? 'Uus tn 5-2, 50104 Tartu' : patient.contact?.address || null;
        const differences = address !== (patient.contact?.address || null) ? ['address'] : [];
        return accepted({ personalCode: patient.personalCode, name: patient.name, dateOfBirth: patient.dob, sex: patient.sex, address, status: 'Living', differences }, null, differences.length ? 'The register address differs from the chart.' : null);
      } };
    },
    'tis-document': ({ record, encounter, input, user, snapshot }) => {
      const doc = nationalDocuments.find(item => item.id === input.documentType);
      if (!doc) fail(400, 'Choose a document type.');
      if (input.addressee != null && (typeof input.addressee !== 'string' || input.addressee.length > 160)) fail(400, 'Enter the addressee in at most 160 characters.');
      const addressee = input.addressee?.trim() || null;
      const main = mainDiagnosis(record, encounter.id), signed = (record.dischargeDocuments || []).find(item => !item.external && item.kind === 'epicrisis' && item.encounterId === encounter.id && item.status === 'Signed');
      const stay = stayEncounterIds(record, encounter.id);
      const inStay = item => stay.includes(item.encounterId === undefined ? 'current' : item.encounterId);
      const content = doc.id === 'inpatient-epicrisis' && signed ? cdaDocument(record, signed, { addressee }) : json({ documentType: doc.label, ...(addressee ? { addressee } : {}), patient: { personalCode: record.patient.personalCode, name: record.patient.name }, encounter: { id: `${record.patient.id}.${encounter.id}`, type: encounter.type, start: encounter.start, end: encounter.status === 'Active' ? null : encounter.end }, diagnoses: (record.diagnoses || []).filter(item => item.encounterId === encounter.id && item.status !== 'Entered in error').map(item => ({ code: item.code, name: icd10Name(item.code), kind: item.kind })), ...(doc.id === 'nursing-epicrisis' ? { nursingSummary: { sections: nursingDischargeSections({ ...record, notes: (record.notes || []).filter(inStay) }, { entries: snapshot.nursing.entries.filter(inStay), tasks: snapshot.tasks || [], isolation: activeIsolation(record.patient.id, snapshot.infectionOncology?.rows || []), falls: fallsInStay(record, stay, snapshot.admin?.falls, snapshot.nursing.entries) }), notes: (record.notes || []).filter(note => note.kind === 'nursing' && inStay(note) && note.status !== 'Voided' && mayCompileNote(note)).map(note => ({ id: note.id, time: note.time, author: note.author, body: plainText(note.body) })) } } : {}), ...(doc.id === 'referral-reply' && input.referralId ? { referral: input.referralId, answer: input.answer || null } : {}), author: user.name });
      return { request: content, respond: () => {
        if (doc.female && record.patient.sex !== 'Female') return rejected('The registry accepts this document only for female patients.');
        if (doc.summary && !main) return rejected('Validation failed: the main diagnosis (ICD-10) is missing.');
        if (doc.signedSummary && !signed) return rejected('Validation failed: there is no signed discharge summary for this case.');
        if (doc.finished && encounter.status === 'Active') return rejected('The case is still open.');
        if (doc.deceased && encounter.dischargeDestination !== 'Deceased') return rejected('No death is recorded for this case.');
        // The national declarations of intent are filed into Patient details with their source, date and message id.
        if (doc.id === 'will-query') {
          const answer = { organDonation: 'Not expressed', bloodTransfusion: 'Consents', intentionDeclarations: [] };
          return { ...accepted(answer), filed: message => {
            const after = { ...answer, source: 'Health information system (TIS)', receivedAt: message.at, messageId: message.id };
            fileDetail(record.patient.id, 'declarations', after);
            return [change('declarations.received', 'declarations', `${record.patient.id}-declarations`, record.patient.id, record.patient.declarations || null, after)];
          } };
        }
        if (doc.id === 'time-critical') return accepted({ allergies: record.patient.allergies || [], bloodType: record.patient.bloodType || null, chronicConditions: record.patient.conditions || [], implants: [] });
        return accepted({ documentId: `2.25.${nextId('tis-document')}${Date.parse(getDemoNow()) % 100000}`, status: 'Registered' });
      } };
    },
    'tis-labs': ({ record }) => ({ request: json({ patient: record.patient.personalCode, resource: 'Observation' }), respond: () => accepted({ source: 'National laboratory results (demo)', count: 4 }, message => ['creatinine', 'potassium'].flatMap((testId, index) => [90, 180].map(days => ({ id: `TIS-LAB-${record.patient.id}-${testId}-${days}`, kind: 'externalLab', patientId: record.patient.id, encounterId: null, testId, value: index ? 4.1 + days / 1000 : 80 + days / 10, time: new Date(Date.parse(getDemoNow()) - days * 86400000).toISOString(), source: 'National laboratory results (demo)', at: message.at, messageId: message.id })))) }),
    'imu-passport': ({ record }) => ({ request: json({ patient: record.patient.personalCode, resource: 'Immunization' }), respond: () => accepted({ source: 'National immunisation register (demo)' }, message => [{ id: `IMU-EXTERNAL-${record.patient.id}`, kind: 'immunisation', patientId: record.patient.id, encounterId: null, vaccine: 'Tetanus and diphtheria (Td)', doseNumber: 1, batch: 'DEMO-2022', payer: 'Health Insurance Fund', at: '2022-05-04T08:00:00Z', by: 'National immunisation register (demo)', source: 'National immunisation register (demo)', messageId: message.id }]) }),
    'tis-query': ({ record }) => ({ request: json({ personalCode: record.patient.personalCode, documentTypes: ['Discharge summaries'] }), respond: () => accepted({ documents: (record.dischargeDocuments || []).filter(item => item.external).map(item => ({ id: item.id, provider: item.provider, author: item.author, date: item.signedAt })) }) }),
    'ekk-chart': ({ record, encounter }) => ({ request: json({ personalCode: record.patient.personalCode, arrival: encounter.start }), respond: () => {
      const visit = (record.emergency || []).find(item => item.encounterId === encounter.id);
      if (encounter.type !== 'Emergency' || visit?.arrivalMode !== 'Ambulance') return rejected('No ambulance chart found for this case.');
      const card = { chartNumber: `EKK-DEMO-${String(nextId('ambulance-chart')).padStart(5, '0')}`, brigade: 'Demo brigade 12', calledAt: new Date(Date.parse(visit.arrivedAt || encounter.start) - 45 * 60000).toISOString(), complaint: encounter.reason || null, atScene: { heartRate: 104, systolic: 98, diastolic: 62, spo2: 93, gcs: 15 }, treatment: ['Oxygen 4 L/min', 'Sodium chloride 0.9% 500 mL IV'] };
      // Filed in the chart as a received document, like the ICU summary; the JSON stays in the message log.
      const scene = card.atScene, text = [`Chart ${card.chartNumber} · ${card.brigade}`, `Called ${new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Tallinn', dateStyle: 'short', timeStyle: 'short' }).format(new Date(card.calledAt))}`, `Complaint: ${card.complaint || '—'}`, `At scene: HR ${scene.heartRate}/min, BP ${scene.systolic}/${scene.diastolic} mmHg, SpO2 ${scene.spo2} %, GCS ${scene.gcs}`, `Treatment: ${card.treatment.join('; ')}`].join('\n');
      return accepted(card, message => [{ id: id('DOC', 'received-document'), kind: 'received', patientId: record.patient.id, encounterId: encounter.id, title: 'Ambulance chart (EKK)', text, source: 'Emergency medical services chart (EKK, demo)', at: message.at, messageId: message.id }]);
    } }),
    'imu-notice': ({ record, encounter, input, user }) => {
      const vaccine = choice(input.vaccine, vaccines, 'Choose a vaccine.'), doseNumber = integer(input.doseNumber, 1, 10, 'Enter a dose number from 1 to 10.'), payer = choice(input.payer, payers, 'Choose a payer.');
      if (typeof input.batch !== 'string' || !/^[A-Za-z0-9-]{3,20}$/.test(input.batch.trim())) fail(400, 'Enter the batch number (3 to 20 letters, digits or dashes).');
      // SIM14 5K3: time, dose and site are optional for older callers; the chart form always sends them.
      const now = Date.parse(currentTime()), empty = value => value === undefined || value === null || value === '';
      const givenAt = empty(input.givenAt) ? null : typeof input.givenAt === 'string' && Date.parse(input.givenAt) <= now + 60000 && Date.parse(input.givenAt) >= now - 30 * 86400000 ? new Date(Date.parse(input.givenAt)).toISOString() : fail(400, 'Enter when the vaccine was given: within the last 30 days, not in the future.');
      const doseMl = empty(input.doseMl) ? null : typeof input.doseMl === 'number' && input.doseMl >= 0.05 && input.doseMl <= 2 ? input.doseMl : fail(400, 'Enter the dose from 0.05 to 2 mL.');
      const site = empty(input.site) ? null : choice(input.site, vaccinationSites, 'Choose the injection site.');
      const previous = rowsOf('immunisation', record.patient.id);
      return { request: json({ patient: record.patient.personalCode, case: `${record.patient.id}.${encounter.id}`, vaccine, doseNumber, givenAt, doseMl, site, batch: input.batch.trim(), payer, previous: previous.map(item => ({ vaccine: item.vaccine, doseNumber: item.doseNumber, at: item.at })) }), respond: () => {
        if (previous.some(item => item.vaccine === vaccine && item.doseNumber === doseNumber)) return rejected('The register already holds this dose of this vaccine.');
        return accepted({ immunisationId: `IMU-DEMO-${String(nextId('imu')).padStart(6, '0')}`, status: 'Registered' }, message => [{ kind: 'immunisation', patientId: record.patient.id, encounterId: encounter.id, vaccine, doseNumber, givenAt, doseMl, site, batch: input.batch.trim(), payer, at: message.at, by: user.name, messageId: message.id }]);
      } };
    },
    'reek-invoice': ({ record, encounter }) => {
      const main = mainDiagnosis(record, encounter.id), days = Math.max(1, Math.round((Date.parse(encounter.end || getDemoNow()) - Date.parse(encounter.start)) / 86400000));
      const services = encounter.type === 'Inpatient' ? [{ code: '2069', name: 'Bed-day, internal medicine (demo price list)', quantity: days, price: 98.5 }] : [{ code: '3002', name: 'Specialist outpatient visit (demo price list)', quantity: 1, price: 34.2 }];
      return { request: json({ case: `${record.patient.id}.${encounter.id}`, patient: record.patient.personalCode, mainDiagnosis: main?.code || null, services }), respond: () => {
        if (encounter.status === 'Active') return rejected('Treatment invoices are sent for finished cases only.');
        if (!main) return rejected('Validation failed: the main diagnosis (ICD-10) is missing.');
        return accepted({ invoiceId: `REEK-DEMO-${String(nextId('reek')).padStart(6, '0')}`, status: 'Accepted for processing', amount: Number(services.reduce((sum, item) => sum + item.quantity * item.price, 0).toFixed(2)) });
      } };
    },
    'erp-invoice': ({ record, encounter, input }) => {
      const payer = choice(input.payer, payers, 'Choose a payer.');
      return { request: json({ case: `${record.patient.id}.${encounter.id}`, patient: record.patient.personalCode, payer }), respond: () => {
        const debt = record.patient.id === 'DEMO-2051' ? 45 : 0;
        return accepted({ invoiceNumber: `ERP-DEMO-${String(nextId('erp')).padStart(6, '0')}`, status: payer === 'Health Insurance Fund' ? 'Waiting for case closure' : 'Invoice created', debt: { overdue: debt, currency: 'EUR' } }, null, debt ? 'The patient has an overdue debt of 45.00 EUR (demo).' : null);
      } };
    },
    'uvis-request': ({ record, encounter, input }) => {
      const product = choice(input.product, bloodProducts, 'Choose a blood product.'), units = integer(input.units, 1, 6, 'Request 1 to 6 units.');
      return { request: json({ patient: record.patient.personalCode, case: `${record.patient.id}.${encounter.id}`, bloodType: record.patient.bloodType || null, product, units }), respond: () => {
        if (!record.patient.bloodType) return rejected('Blood type unknown: send a type and screen sample first.');
        if (product === 'Platelets' && units > 2) return rejected('Platelets: at most 2 units per request.');
        return accepted({ requestId: `UVIS-DEMO-${String(nextId('uvis')).padStart(6, '0')}`, crossmatch: 'Electronic crossmatch compatible', reservedUnits: Array.from({ length: units }, (_, index) => `E0001-26-${String(400100 + nextId('blood-unit') + index).padStart(6, '0')}`), reservedUntil: plusDays(2, 10) });
      } };
    },
    'bc-request': ({ record, input }) => {
      const drug = formulary.find(item => item.id === input.drugId);
      if (!drug) fail(400, 'Choose a medicine from the formulary.');
      const quantity = integer(input.quantity, 1, 100, 'Enter a quantity from 1 to 100.'), stock = stockLevel(drug.id);
      return { request: json({ item: drug.id, name: drug.name, quantity, ward: record.patient.location?.ward || null }), respond: () => {
        if (!stock) return rejected('Out of stock at the central pharmacy (demo stock).');
        if (quantity > stock) return rejected(`Only ${stock} in stock.`);
        return accepted({ orderNumber: `BC-SO-${String(nextId('bc')).padStart(6, '0')}`, inStock: stock, expectedDelivery: plusDays(1, 10) });
      } };
    },
    'medipost-order': ({ record, encounter, input, user }) => {
      const test = choice(input.test, externalTests, 'Choose a test.');
      const order = id('MP', 'medipost-order'), at = currentTime();
      return { request: [msh('MEDIPOST', 'OML^O21', at, order), pid(record.patient), `ORC|NW|${order}`, `OBR|1|${order}||^${hl7Escape(test)}|R||||||||||||${hl7Escape(user.name)}`].join('\n'), respond: () => accepted({ orderId: order, laboratory: 'Demo reference laboratory', status: 'Received', expectedResult: plusDays(3, 12) }) };
    },
    'kir-plan': ({ record, encounter, input, user }) => {
      const diagnosis = (record.diagnoses || []).find(item => item.code === input.diagnosis && item.status !== 'Entered in error');
      if (!diagnosis) fail(400, 'Choose a diagnosis recorded for this patient.');
      if (typeof input.tnm !== 'string' || !/^T[0-4X](?:is|[a-d])?\s?N[0-3X][a-c]?\s?M[01X][a-c]?$/i.test(input.tnm.trim())) fail(400, 'Enter the TNM stage, for example T2N0M0.');
      const intent = choice(input.intent, treatmentIntents, 'Choose the treatment intent.'), technique = choice(input.technique, radiotherapyTechniques, 'Choose the technique.');
      const fractions = integer(input.fractions, 1, 40, 'Enter 1 to 40 fractions.'), doseGy = number(input.doseGy, 1, 25, 'Enter a dose per fraction from 1 to 25 Gy.');
      const decision = { diagnosis: diagnosis.code, tnm: input.tnm.trim().toUpperCase(), intent, technique, fractions, doseGy };
      return { request: json({ patient: record.patient.personalCode, name: record.patient.name, referringPhysician: user.name, tumourBoardDecision: decision }), respond: () => {
        const booking = `KIR-DEMO-${String(nextId('kir')).padStart(6, '0')}`, start = plusDays(7);
        return accepted({ bookingId: booking, firstFraction: start, linac: 'Linac 2 (demo)' }, message => [{ id: `course:${record.patient.id}|${encounter.id}`, kind: 'course', patientId: record.patient.id, encounterId: encounter.id, ...decision, kirBookingId: booking, firstFractionAt: start, delivered: 0, status: 'Booked', decidedBy: user.name, at: message.at, fractionLog: [] }]);
      } };
    },
    'tps-plan': ({ record, encounter, vendor }) => {
      const course = rowsOf('course', record.patient.id).find(item => item.encounterId === encounter.id);
      return { request: json({ patient: record.patient.personalCode, course: course ? { diagnosis: course.diagnosis, tnm: course.tnm, technique: course.technique, fractions: course.fractions, doseGy: course.doseGy } : null, vendor }), respond: () => {
        if (!course) return rejected('No tumour board decision has been sent for this case.');
        const planId = `PLAN-DEMO-${String(nextId('tps')).padStart(5, '0')}`;
        return accepted({ planId, vendor, status: 'Plan approved' }, () => [{ ...course, planId, planVendor: vendor, status: 'Planned' }]);
      } };
    },
    'rv-course': ({ record, encounter, vendor }) => {
      const course = rowsOf('course', record.patient.id).find(item => item.encounterId === encounter.id);
      return { request: json({ patient: record.patient.personalCode, planId: course?.planId || null, fractions: course?.fractions, doseGy: course?.doseGy, vendor }), respond: () => {
        if (!course?.planId) return rejected('The plan is not approved in the planning system yet.');
        const rvCourseId = `RV-DEMO-${String(nextId('rv')).padStart(5, '0')}`;
        return accepted({ courseId: rvCourseId, vendor, status: 'Ready for treatment' }, () => [{ ...course, rvCourseId, rvVendor: vendor, status: 'Ready for treatment' }]);
      } };
    },
    'cato-order': ({ record, encounter, input, user }) => {
      const diagnosis = (record.diagnoses || []).find(item => item.code === input.diagnosis && item.status !== 'Entered in error');
      if (!diagnosis) fail(400, 'Choose a diagnosis recorded for this patient.');
      const regimen = choice(input.regimen, chemotherapyRegimens, 'Choose a regimen.'), heightCm = integer(input.heightCm, 100, 220, 'Enter a height from 100 to 220 cm.'), cycles = integer(input.cycles, 1, 12, 'Enter 1 to 12 cycles.');
      const weight = record.patient.weightKg, bsa = weight ? Math.round(Math.sqrt(heightCm * weight / 3600) * 100) / 100 : null;
      return { request: json({ patient: record.patient.personalCode, department: encounter.location || null, diagnosis: diagnosis.code, regimen, cycles, heightCm, weightKg: weight || null, bsa, orderedBy: user.name }), respond: () => {
        if (!weight) return rejected('Weight missing: record the weight in patient details.');
        const orderId = `CATO-DEMO-${String(nextId('cato')).padStart(5, '0')}`;
        return accepted({ orderId, bsa, status: 'Prescription verified by pharmacy' }, message => [{ id: `chemo:${orderId}`, kind: 'chemo', patientId: record.patient.id, encounterId: encounter.id, orderId, regimen, cycles, bsa, diagnosis: diagnosis.code, administered: 0, log: [], at: message.at, by: user.name }]);
      } };
    },
    'chacc-transfer': ({ record, encounter }) => {
      const latest = (record.vitals || []).filter(item => item.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
      return { request: [msh('GE-CHA-CC', 'ADT^A02', currentTime(), id('CHA', 'chacc-message')), pid(record.patient), `PV1|1|I|ICU^^^DEMO|||${hl7Escape(encounter.location || '')}`,
        ...(record.diagnoses || []).filter(item => item.encounterId === encounter.id && item.status !== 'Entered in error').map((item, index) => `DG1|${index + 1}||${item.code}^${hl7Escape(icd10Name(item.code))}^I10||${hl7Stamp(item.time)}|${item.kind === 'Main' ? 'A' : 'W'}`),
        ...(record.medications || []).filter(item => item.status === 'Active').map((item, index) => `RXE|${index + 1}|^${hl7Escape(item.name)}|${hl7Escape(item.dose)}||||||${hl7Escape(item.route)}`),
        ...Object.entries(latest?.values || {}).filter(([key]) => vitalFields.includes(key)).map(([key, value], index) => `OBX|${index + 1}|NM|${key}||${value}|${vitalSigns.find(sign => sign.id === key).unit}|||||F|||${hl7Stamp(latest.time)}`)].join('\n'),
      respond: () => encounter.status !== 'Active' || encounter.type !== 'Inpatient' ? rejected('Only patients in an active hospital stay can be transferred.') : accepted({ chaccCaseId: `CHA-DEMO-${String(nextId('chacc')).padStart(5, '0')}`, bed: 'ICU 3 (demo)', status: 'Admitted to CHA CC' }) };
    },
    // A new dialysis patient: identity, allergies, diagnoses, dialysis start and method, accesses in use and the latest dry weight.
    'nexadia-patient': ({ record }) => {
      const own = kind => (record.specialties || []).filter(item => item.kind === kind && !['Closed', 'Ended', 'Entered in error'].includes(item.status));
      const therapy = own('kidneyReplacement').at(-1), accesses = own('dialysisAccess'), session = own('dialysisSession').toSorted((a, b) => Date.parse(a.values.start) - Date.parse(b.values.start)).at(-1);
      const results = [['DT', 'DIALYSIS_START', (therapy?.values.dialysisStart || '').replaceAll('-', '')], ['ST', 'DIALYSIS_METHOD', hl7Escape(therapy?.values.dialysisMethod || '')], ...accesses.map(item => ['ST', 'ACCESS', hl7Escape([item.values.type, item.values.site].filter(Boolean).join(', '))]), ...(session ? [['NM', 'DRY_WEIGHT', `${session.values.dryWeight}|kg`]] : [])];
      return { request: [msh('NEXADIA', 'ADT^A28', currentTime(), id('NXD', 'nexadia-message')), pid(record.patient),
        ...(record.patient.allergies || []).map((text, index) => `AL1|${index + 1}||^${hl7Escape(text)}`),
        ...(record.diagnoses || []).filter(item => item.status !== 'Entered in error').map((item, index) => `DG1|${index + 1}||${item.code}^${hl7Escape(icd10Name(item.code))}^I10`),
        ...results.map(([type, code, value], index) => `OBX|${index + 1}|${type}|${code}||${value}`)].join('\n'),
      respond: () => therapy?.values.dialysisStart ? accepted({ nexadiaPatientId: `NXD-DEMO-${String(nextId('nexadia')).padStart(5, '0')}`, status: 'Patient created in Nexadia Expert' }) : rejected('Record the dialysis start date and method in the kidney replacement therapy record first.') };
    },
    // Both kitchen messages carry the patient's active diet order (Specialty records · Nutrition), as the Kitchen order list shows it.
    'kitchen-diet': ({ record, encounter, user, snapshot }) => {
      const diet = kitchenMessage(record, snapshot);
      return { request: json({ patient: record.patient.name, ward: record.patient.location?.ward || null, bed: record.patient.location?.bed || null, ...diet, allergies: record.patient.allergies || [] }), respond: () => {
        if (encounter.status !== 'Active' || encounter.type !== 'Inpatient') return rejected('The kitchen accepts diet orders for inpatients only.');
        return accepted({ orderId: `KITCHEN-${String(nextId('kitchen')).padStart(5, '0')}`, firstMeal: 'Lunch today' }, message => [{ id: `diet:${record.patient.id}|${encounter.id}`, kind: 'diet', patientId: record.patient.id, encounterId: encounter.id, diet: diet.menu || 'Nil by mouth', at: message.at, by: user.name }]);
      } };
    },
    'kitchen-meals': ({ input, snapshot, user }) => {
      const ward = choice(input.ward, exchangeType('kitchen-meals').fields[0].options.map(([value]) => value), 'Choose a ward.');
      const wardId = departments.flatMap(department => department.wards).find(item => item.label === ward)?.id;
      if (!canReadWard(user, wardId)) fail(403, 'Your ward assignment does not allow this meal list.');
      const readable = readableBy(user, snapshot);
      const records = snapshot.records.filter(record => record.patient.location?.setting === 'Inpatient' && record.patient.location.ward === ward && readable(record));
      const list = records.map(record => ({ bed: record.patient.location.bed, initials: record.patient.initials, ...kitchenMessage(record, snapshot), allergies: record.patient.allergies || [] }));
      return { patientIds: records.map(record => record.patient.id), request: json({ ward, date: tallinnDate(getDemoNow()), meals: list }), respond: () => accepted({ received: list.length, status: list.length ? 'Meal list received' : 'Empty list received' }) };
    },
    'sis-visit': ({ record, input, snapshot }) => {
      const appointment = (snapshot.outpatient?.appointments || []).find(item => item.id === input.appointmentId && item.patientId === record.patient.id);
      if (!appointment || appointment.visitType !== 'Day hospital') fail(400, 'Choose a day-hospital appointment of this patient.');
      return { request: [msh('SIS', 'SIU^S12', currentTime(), id('SIS', 'sis-message')), `SCH|1|${appointment.id}|||||${hl7Escape(appointment.reason || '')}|DAY^Day hospital|||^^^${hl7Stamp(appointment.start)}^${hl7Stamp(appointment.end)}`, pid(record.patient), `AIL|1||${hl7Escape(appointment.clinic)}^${hl7Escape(appointment.room)}`].join('\n'),
        respond: () => appointment.status === 'Cancelled' ? rejected('The appointment is cancelled.') : accepted({ sisVisitId: `SIS-DEMO-${String(nextId('sis')).padStart(5, '0')}`, status: 'Visit registered' }) };
    },
    'modality-worklist': ({ record, input }) => {
      const order = imagingOrders().find(item => item.id === input.imagingOrderId && item.patientId === record.patient.id);
      if (!order) fail(400, 'Choose an imaging order of this patient.');
      if (!order.scheduledAt) fail(409, 'Schedule the examination before sending it to the modality.');
      const [given, ...family] = record.patient.name.split(' ');
      return { request: [`(0008,0050) AccessionNumber: ${order.accession}`, `(0010,0010) PatientName: ${family.join(' ')}^${given}`, `(0010,0020) PatientID: ${record.patient.personalCode}`, `(0010,0030) PatientBirthDate: ${(record.patient.dob || '').replaceAll('-', '')}`, `(0010,0040) PatientSex: ${record.patient.sex?.[0] || 'O'}`, `(0040,0100) ScheduledProcedureStepSequence: Modality ${order.modality.toUpperCase()} · AE DEMO-${order.modality.toUpperCase()}1 · ${hl7Stamp(order.scheduledAt)}`, `(0032,1060) RequestedProcedureDescription: ${order.label}`].join('\n'),
        respond: () => order.status === 'cancelled' ? rejected('The order is cancelled: the modality removed the worklist entry.') : accepted({ worklistEntry: order.accession, station: `DEMO-${order.modality.toUpperCase()}1`, status: 'Scheduled on the modality' }) };
    },
    'research-export': ({ snapshot }) => {
      const counts = new Map();
      for (const record of snapshot.records.filter(item => researchAllowed(item.patient.id))) for (const item of (record.diagnoses || []).filter(entry => entry.status !== 'Entered in error')) {
        const age = record.patient.age ?? null, key = `${item.code.slice(0, 3)}|${record.patient.sex || 'Unknown'}|${age === null ? 'unknown' : `${Math.floor(age / 10) * 10}-${Math.floor(age / 10) * 10 + 9}`}`;
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      // Small cells are suppressed, as aggregate research networks require.
      const cohort = [...counts].map(([key, count]) => { const [code, sex, ageBand] = key.split('|'); return { icd10: code, sex, ageBand, patients: count < 3 ? '<3' : count }; });
      return { request: json({ format: 'TriNetX-style aggregate (demo)', deidentified: true, smallCellSuppression: '<3', cohort }), respond: () => accepted({ datasetId: `RES-DEMO-${String(nextId('research')).padStart(4, '0')}`, rows: cohort.length }) };
    },
    'tai-statistics': ({ snapshot }) => {
      const month = tallinnDate(getDemoNow()).slice(0, 7), finished = snapshot.records.flatMap(record => record.encounters.filter(item => item.status !== 'Active' && item.end && tallinnDate(item.end).startsWith(month)));
      const report = { period: month, encountersFinished: finished.length, byType: Object.fromEntries(['Inpatient', 'Outpatient', 'Emergency'].map(type => [type, finished.filter(item => item.type === type).length])) };
      return { request: json(report), respond: () => accepted({ reportId: `TAI-DEMO-${month}`, status: 'Report received' }) };
    },
    'cssd-kit': ({ input }) => ({ request: json({ kitBatch: input.lot, itemId: input.itemId }), respond: () => {
      const kit = sterileKits[input.lot];
      return kit ? accepted({ kitBatch: input.lot, cycleId: kit.cycleId, releaseStatus: kit.released ? 'Released' : 'Not released', expiry: kit.expiry }) : rejected('Kit batch not found in the sterile supply system.');
    } }),
    'dose-query': ({ record, input }) => ({ request: json({ patient: record.patient.personalCode, accession: input.accession, examDoseMsv: input.doseMsv }), respond: () => {
      const previous = imagingOrders().filter(item => item.patientId === record.patient.id && item.accession !== input.accession && item.status !== 'cancelled').reduce((sum, item) => sum + (item.doseMsv || 0), 0);
      return accepted({ registered: true, cumulativeDose12MonthsMsv: previous + (input.doseMsv || 0) });
    } }),
  };

  const xroadHeaders = (system, messageId, user) => system.service ? { 'X-Road-Client': 'EE-DEMO/GOV/90009999/ehis-ehr', 'X-Road-Service': system.service, 'X-Road-Id': createHash('sha1').update(messageId).digest('hex').slice(0, 32), 'X-Road-UserId': `EE${user.id}`, 'X-Road-Issue': '', 'X-Road-Protocol-Version': '4.0', 'X-Road-Security-Server': 'ss1.demo-hospital (local demo)' } : null;

  function logExchange(message, changes, start) {
    message.processingMs = Math.round((performance.now() - start) * 1000) / 1000;
    message.records = changes.filter(item => item.patientId === message.patientId && item.entityId)
      .map(item => ({ id: item.entityId, kind: item.after?.kind || item.entityType }));
    saveMessage.run(message.id, JSON.stringify(message));
  }

  // External rejections and outages are logged results of the exchange.
  function exchange(typeId, input, { record = null, encounter = null, user, snapshot, clientRef = null, retryOf = null, automatic = false }) {
    const start = performance.now();
    const type = exchangeType(typeId) || ({ 'dose-query': { id: typeId, system: 'dose', label: 'Radiation dose query' }, 'cssd-kit': { id: typeId, system: 'cssd', label: 'Sterile kit query' } })[typeId] || null;
    if (!type) fail(400, 'Choose a known exchange.');
    if (typeId === 'registry-lab') {
      if (!researchAllowed(record.patient.id)) fail(403, 'Research consent is required.');
      disclose(record.patient.id, user, 'research', type.system);
    }
    const system = systemOf(type.system), settings = systemConfig(system.id);
    if (settings.mode === 'Off' && !automatic) fail(409, 'This interface is switched off. An administrator can switch it on under Administration · Interfaces.');
    const built = builders[typeId]({ record, encounter, input: input || {}, user, snapshot, vendor: settings.vendor });
    const messageId = id('MSG', 'interface-message'), at = currentTime();
    const result = settings.mode !== 'Online' ? { status: 'Failed', reason: 'No response from the external system (demo outage). Try again later.', response: system.service ? 'HTTP 504 · security server timeout (demo)' : 'Connection refused (demo)' } : built.respond();
    const message = { id: messageId, direction: 'out', system: system.id, exchange: typeId, label: type.label, patientId: record?.patient.id || null, encounterId: encounter?.id || null, at, by: user.name, byId: user.id,
      status: result.status, reason: result.reason || null, warning: result.warning || null, input: input || {}, request: built.request, response: result.response, envelope: xroadHeaders(system, messageId, user), vendor: system.vendors ? settings.vendor : null, clientRef, retryOf };
    if (built.patientIds) message.patientIds = built.patientIds;
    const effects = (result.effects?.(message) || []).map(row => {
      const saved = { id: row.id || id('ROW', 'interop-row'), ...row }, before = rows().find(item => item.id === saved.id) || null;
      saveRow.run(saved.id, JSON.stringify(saved));
      return change(`${saved.kind}.saved`, 'interopRow', saved.id, saved.patientId || 'interfaces', before, saved);
    });
    effects.push(...(result.filed?.(message) || []));
    logExchange(message, effects, start);
    return [change(`interface.${message.status.toLowerCase()}`, 'interfaceMessage', message.id, message.patientId || 'interfaces', null, summary(message)), ...effects];
  }
  const summary = ({ request, response, input, envelope, patientIds, records, processingMs, ...rest }) => ({ ...rest, ...(rest.exchange === 'tis-document' && input?.documentType ? { documentType: input.documentType, documentLabel: nationalDocuments.find(doc => doc.id === input.documentType)?.label || input.documentType, documentQuery: Boolean(nationalDocuments.find(doc => doc.id === input.documentType)?.query), ...(typeof input.addressee === 'string' && input.addressee.trim() ? { addressee: input.addressee.trim() } : {}) } : {}) });
  // An answered E-Visiit e-consultation goes back to the family doctor as a "Referral reply" national document (demo).
  function referralReply(referral, note, user, snapshot) {
    // A switched-off interface does not block the answer; the reply can then be sent from Data exchange.
    if (referral?.requesterId !== services.evisiit.id || systemConfig(systemOf(exchangeType('tis-document').system).id).mode === 'Off') return [];
    const record = recordOf(snapshot, referral.patientId), encounter = record.encounters.find(item => item.id === note.encounterId) || record.encounters[0];
    return exchange('tis-document', { documentType: 'referral-reply', referralId: referral.id, answer: plainText(note.body) }, { record, encounter, user, snapshot });
  }

  // Inbound processing. Each handler returns { note, changes } or throws; a thrown error rejects the message (with a savepoint rollback).
  const field = (segment, index, component = 0) => (segment?.[index] || '').split('^')[component] || '';
  const patientByCode = (snapshot, parsed) => {
    const code = field(parsed.first('PID'), 3);
    const current = snapshot.records.find(item => item.patient.personalCode === code);
    if (current) return current;
    const owner = byCode(code);
    if (!owner) throw new Error(`Unknown patient ${code || '(no PID-3)'}.`);
    return workspace([owner.patient.id]).records[0];
  };
  const hl7Time = value => { const match = String(value || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?$/); if (!match) throw new Error('A time is missing or not in YYYYMMDDHHMMSS form.'); return new Date(Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5], +(match[6] || 0))).toISOString(); };
  const alarm = (record, text, source, at) => ({ id: id('ALM', 'device-alarm'), kind: 'alarm', patientId: record.patient.id, encounterId: activeEncounter(record)?.id || record.encounters[0]?.id || null, text, source, at, status: 'Open' });
  const inbound = {
    pacs: (parsed, { snapshot, user }) => {
      if (!parsed.type.startsWith('ORM^O01')) throw new Error('PACS sends ORM^O01 status messages only.');
      const orc = parsed.first('ORC'), accession = field(parsed.first('OBR'), 3) || field(orc, 3), status = field(orc, 5);
      const order = imagingOrders().find(item => item.accession === accession);
      if (!order) throw new Error(`Unknown accession number ${accession || '(none)'}.`);
      const target = { IP: 'In progress', CM: 'Performed' }[status];
      if (!target) throw new Error('ORC-5 must be IP (in progress) or CM (completed).');
      const item = getStaffItems({ role: 'radiology', ...snapshot }).find(entry => entry.imagingOrderId === order.id && entry.patientId === order.patientId);
      if (!item) throw new Error('The examination has no open radiology work item.');
      const changes = [post('/staff', { id: item.id, patientId: order.patientId, role: 'radiology', status: target }, 'radiology', services.pacs)].flat();
      const record = snapshot.records.find(entry => entry.patient.id === order.patientId);
      // Follow-up rule: a performed CT is reported to the dose register.
      if (target === 'Performed' && order.modality === 'ct' && ruleOn('pacs:completed:CT')) changes.push(...exchange('dose-query', { accession, doseMsv: order.doseMsv || 0 }, { record, encounter: record.encounters.find(entry => entry.id === order.encounterId) || null, user, snapshot }));
      return { patientId: order.patientId, note: `Examination ${accession} set to ${target}.`, changes };
    },
    lis: (parsed, { snapshot }) => {
      if (!parsed.type.startsWith('ORU^R01')) throw new Error('The LIS sends ORU^R01 result messages only.');
      if (parsed.all('OBR').length !== 1) throw new Error('Send one laboratory work item per message.');
      const obr = parsed.first('OBR'), itemId = field(obr, 3), item = getStaffItems({ role: 'laboratory', ...snapshot }).find(entry => entry.id === itemId);
      if (!item) throw new Error(`Unknown laboratory work item ${itemId || '(no OBR-3)'}.`);
      const record = snapshot.records.find(entry => entry.patient.id === item.patientId), allowed = workItemTestIds(item, snapshot), observations = parsed.all('OBX');
      const patientCode = field(parsed.first('PID'), 3);
      if (patientCode && patientCode !== record.patient.personalCode) throw new Error('The message patient does not match the laboratory work item.');
      const order = snapshot.orders.find(row => row.id === item.orderId && row.patientId === item.patientId);
      const expectedSpecimen = gasSpecimenCodes.get(order?.material);
      if (expectedSpecimen) {
        const source = field(obr, 15).split('&');
        const specimens = [source, ...parsed.all('SPM').map(segment => (segment[4] || '').split('^'))];
        if (specimens.some(([code, , system]) => code
          && (!system || ['HL70070', 'HL70487'].includes(system))
          && code !== expectedSpecimen)) throw new Error('The message specimen type does not match the laboratory work item.');
      }
      if (!observations.length) throw new Error('The message has no OBX results.');
      const failed = observations.filter(segment => segment[11] === 'X');
      if (failed.length) {
        const text = `Analysis failed: ${failed.map(segment => tests[field(segment, 3)]?.label || field(segment, 3)).join(', ')} · re-collect the specimen`;
        if (!ruleOn('lis:failed')) return { patientId: item.patientId, note: text, changes: [] };
        const row = alarm(record, text, 'Laboratory analyser (demo)', currentTime());
        saveRow.run(row.id, JSON.stringify(row));
        return { patientId: item.patientId, note: text, changes: [change('alarm.opened', 'interopRow', row.id, row.patientId, null, row)] };
      }
      const values = {};
      for (const segment of observations) {
        const testId = field(segment, 3), rawValue = (segment[5] || '').trim(), value = Number(rawValue.replace(',', '.'));
        if (!allowed.includes(testId)) throw new Error(`Test ${testId} was not ordered on this work item.`);
        if (segment[11] && segment[11] !== 'F') throw new Error(`Send a final observation value for ${testId}.`);
        if (!rawValue || !Number.isFinite(value)) throw new Error(`The value of ${testId} is not a number.`);
        if (Object.hasOwn(values, testId)) throw new Error(`Send only one observation for ${testId}.`);
        values[testId] = value;
      }
      const draft = JSON.parse(resultById.get(item.id)?.data || 'null');
      const reportStatus = field(obr, 25);
      if (reportStatus && !['A', 'F'].includes(reportStatus)) throw new Error('Send a partial or final laboratory report.');
      if (item.status === 'Partially released') {
        if (!draft?.pending?.length || Object.keys(values).some(id => !draft.pending.includes(id))) throw new Error('Send only the remaining pending analyses for this report.');
        const pending = draft.pending.filter(id => !Object.hasOwn(values, id));
        if (reportStatus === 'F' && pending.length) throw new Error('A final report must resolve all pending analyses.');
        if (reportStatus === 'A' && !pending.length) throw new Error('A partial report must leave an ordered analysis pending.');
        const changes = post(`/lab-results/${item.id}/amend`, { patientId: item.patientId, values: { ...draft.values, ...values }, pending, expectedVersion: draft.version, ...(draft.notDone ? { notDone: draft.notDone } : {}), ...(draft.censored ? { censored: draft.censored } : {}) }, 'laboratory', services.lis);
        return { patientId: item.patientId, note: pending.length ? 'Partial report updated.' : 'Final report released.', changes: [changes].flat() };
      }
      const pending = reportStatus === 'A' ? allowed.filter(id => !Object.hasOwn(values, id)) : [];
      if (reportStatus === 'A' && !pending.length) throw new Error('A partial report must leave an ordered analysis pending.');
      const steps = ['Collected', 'Specimen received', 'In progress'], changes = [];
      for (const status of steps.slice(steps.indexOf(item.status) + 1)) changes.push(post('/staff', { id: item.id, patientId: item.patientId, role: 'laboratory', status }, 'laboratory', services.lis));
      changes.push(post(`/lab-results/${item.id}/release`, { patientId: item.patientId, values, pending, expectedVersion: draft?.version || 0 }, 'laboratory', services.lis));
      return { patientId: item.patientId, note: pending.length ? 'Partial report released.' : `${Object.keys(values).length} results released.`, changes: changes.flat() };
    },
    monitor: (parsed, { snapshot }) => {
      const device = devices().find(item => item.system === 'monitor' && item.enabled);
      if (!device) throw new Error('No enabled monitor interface is configured.');
      if (parsed.type.split('^').slice(0, 2).join('^') !== device.messageType) throw new Error(`The interface expects ${device.messageType} messages.`);
      const record = patientByCode(snapshot, parsed), at = hl7Time(field(parsed.first('OBR'), 7) || parsed.segments[0][6]);
      const values = {}, ignored = [];
      for (const segment of parsed.all('OBX')) {
        const code = field(segment, 3), unit = segment[6] || '', mapping = device.mappings.find(item => item.code === code && (!unit || item.unit === unit));
        const raw = Number(String(segment[5] || '').replace(',', '.'));
        if (!mapping) { ignored.push(code); continue; }
        if (!Number.isFinite(raw)) throw new Error(`The value of ${code} is not a number.`);
        const converted = raw * mapping.factor + mapping.offset;
        values[mapping.field] = mapping.field === 'temperature' ? Math.round(converted * 10) / 10 : Math.round(converted);
      }
      if (!Object.keys(values).length) throw new Error('No observation in the message is mapped for this device.');
      // Partial messages for the same patient and observation time are merged into one set.
      const earlier = rowsOf('deviceVitals', record.patient.id).find(item => item.time === at);
      const merged = { ...(earlier?.values || {}), ...values };
      let draft;
      try { draft = draftVitals(record, { time: at, values: merged }); } catch (error) { throw new Error(error.message); }
      const row = { id: earlier?.id || id('DEV', 'device-vitals'), kind: 'deviceVitals', patientId: record.patient.id, encounterId: earlier?.encounterId || activeEncounter(record)?.id || record.encounters[0]?.id || null, time: draft.time, values: draft.values, device: device.name };
      saveRow.run(row.id, JSON.stringify(row));
      const changes = [change(earlier ? 'deviceVitals.merged' : 'deviceVitals.received', 'interopRow', row.id, row.patientId, earlier || null, row)];
      const abnormal = Object.entries(values).filter(([key, value]) => vitalAbnormal(key, value));
      if (abnormal.length && device.alarms && ruleOn('monitor:out-of-range')) {
        const entry = alarm(record, abnormal.map(([key, value]) => `${vitalSigns.find(sign => sign.id === key).short} ${value} ${vitalSigns.find(sign => sign.id === key).unit}`).join(', ') + ' outside the alarm limits', device.name, draft.time);
        saveRow.run(entry.id, JSON.stringify(entry));
        changes.push(change('alarm.opened', 'interopRow', entry.id, entry.patientId, null, entry));
      }
      return { patientId: record.patient.id, note: `${Object.keys(values).length} values filed${earlier ? ' (merged with the earlier partial message)' : ''}${ignored.length ? ` · ignored unmapped ${ignored.join(', ')}` : ''}.`, changes };
    },
    rv: parsed => {
      const courseId = field(parsed.first('OBR'), 3), course = rowsOf('course').find(item => item.rvCourseId === courseId);
      if (!course) throw new Error(`Unknown treatment course ${courseId || '(no OBR-3)'}.`);
      const values = Object.fromEntries(parsed.all('OBX').map(segment => [field(segment, 3), Number(segment[5])]));
      if (values.FRACTION !== course.delivered + 1) throw new Error(`Fraction ${values.FRACTION} received, but fraction ${course.delivered + 1} was expected.`);
      if (!(Math.abs(values.DOSE - course.doseGy) <= course.doseGy * 0.05)) throw new Error(`Delivered dose ${values.DOSE} Gy differs from the prescribed ${course.doseGy} Gy by more than 5%.`);
      const at = currentTime(), after = { ...course, delivered: course.delivered + 1, status: course.delivered + 1 === course.fractions ? 'Completed' : 'In treatment', fractionLog: [...course.fractionLog, { fraction: values.FRACTION, doseGy: values.DOSE, at, serviceCode: '2620' }] };
      saveRow.run(after.id, JSON.stringify(after));
      return { patientId: course.patientId, note: `Fraction ${values.FRACTION} of ${course.fractions} recorded.`, changes: [change('course.fraction', 'interopRow', after.id, after.patientId, course, after)] };
    },
    kir: parsed => {
      const sch = parsed.first('SCH'), booking = field(sch, 2), course = rowsOf('course').find(item => item.kirBookingId === booking);
      if (!course) throw new Error(`Unknown KIR booking ${booking || '(no SCH-2)'}.`);
      const start = hl7Time(field(sch, 11, 3)), after = { ...course, firstFractionAt: start };
      saveRow.run(after.id, JSON.stringify(after));
      return { patientId: course.patientId, note: 'First fraction moved.', changes: [change('course.rescheduled', 'interopRow', after.id, after.patientId, course, after)] };
    },
    cato: parsed => {
      const orderId = field(parsed.first('ORC'), 2), chemo = rowsOf('chemo').find(item => item.orderId === orderId);
      if (!chemo) throw new Error(`Unknown chemotherapy order ${orderId || '(no ORC-2)'}.`);
      if (chemo.administered >= chemo.cycles) throw new Error('Every ordered cycle is already administered.');
      const rxa = parsed.first('RXA'), at = hl7Time(rxa?.[3]), after = { ...chemo, administered: chemo.administered + 1, log: [...chemo.log, { cycle: chemo.administered + 1, at, by: field(rxa, 10, 1) || 'CATO' }] };
      saveRow.run(after.id, JSON.stringify(after));
      return { patientId: chemo.patientId, note: `Cycle ${after.administered} of ${chemo.cycles} administered.`, changes: [change('chemo.administered', 'interopRow', after.id, after.patientId, chemo, after)] };
    },
    chacc: (parsed, { snapshot }) => {
      if (!parsed.type.startsWith('MDM^T02')) throw new Error('CHA CC sends its ICU summary as MDM^T02.');
      const record = patientByCode(snapshot, parsed), lines = parsed.all('OBX').map(segment => (segment[5] || '').replace(/\\\.br\\/g, '\n'));
      if (!lines.join('').trim()) throw new Error('The summary text is empty.');
      const row = { id: id('DOC', 'received-document'), kind: 'received', patientId: record.patient.id, encounterId: activeEncounter(record)?.id || record.encounters[0]?.id || null, title: 'ICU discharge summary (CHA CC)', text: lines.join('\n'), source: 'GE Centricity High Acuity Critical Care (demo)', at: currentTime() };
      saveRow.run(row.id, JSON.stringify(row));
      return { patientId: record.patient.id, note: 'ICU summary filed in the chart.', changes: [change('document.received', 'interopRow', row.id, row.patientId, null, row)] };
    },
    // The dialysis report is filed as a performed procedure, so it reads in the chart and compiles into the discharge summary.
    nexadia: (parsed, { snapshot }) => {
      if (!parsed.type.startsWith('ORU^R01')) throw new Error('Nexadia Monitor sends its dialysis report as ORU^R01.');
      const record = patientByCode(snapshot, parsed), lines = parsed.all('OBX').map(segment => (segment[5] || '').replace(/\\\.br\\/g, '\n'));
      if (!lines.join('').trim()) throw new Error('The dialysis report text is empty.');
      const performed = field(parsed.first('OBR'), 7), at = performed ? hl7Time(performed) : currentTime();
      if (Date.parse(at) > Date.parse(currentTime()) + 60000) throw new Error('The dialysis report time is in the future.');
      const row = { id: id('DOC', 'received-document'), kind: 'received', procedure: true, patientId: record.patient.id, encounterId: activeEncounter(record)?.id || record.encounters[0]?.id || null, title: 'Dialysis report (Nexadia)', text: lines.join('\n'), source: 'Nexadia Monitor (demo)', at };
      saveRow.run(row.id, JSON.stringify(row));
      return { patientId: record.patient.id, note: 'Dialysis report filed in the chart.', changes: [change('document.received', 'interopRow', row.id, row.patientId, null, row)] };
    },
    evisiit: (parsed, { snapshot }) => {
      if (!parsed.type.startsWith('REF^I12')) throw new Error('E-Visiit sends REF^I12 referrals.');
      const record = patientByCode(snapshot, parsed), specialty = field(parsed.first('RF1'), 7) || 'internal-medicine', question = (parsed.all('NTE').map(segment => segment[3]).join('\n') || '').trim();
      if (!question) throw new Error('The e-consultation question (NTE) is missing.');
      const encounter = activeEncounter(record) || record.encounters[0];
      const changes = [post('/referrals', { patientId: record.patient.id, encounterId: encounter?.id ?? null, targetType: 'outpatient', targetId: specialty, priority: field(parsed.first('RF1'), 2) === 'S' ? 'Urgent' : 'Routine', question: `E-Visiit (demo): ${question}` }, 'clinician', services.evisiit)].flat();
      return { patientId: record.patient.id, note: 'Outpatient referral created.', changes };
    },
  };

  function receive(systemId, text, { user, snapshot }) {
    const start = performance.now();
    const system = systemOf(systemId);
    if (!system || !inboundSystems.includes(systemId)) fail(404, 'This system has no inbound interface in the demo.');
    if (typeof text !== 'string' || !text.trim() || text.length > 20000) fail(400, 'Paste a message of up to 20000 characters.');
    const settings = systemConfig(systemId);
    if (settings.mode === 'Off') fail(409, 'This interface is switched off. An administrator can switch it on under Administration · Interfaces.');
    const message = { id: id('MSG', 'interface-message'), direction: 'in', system: systemId, exchange: 'inbound', label: 'Inbound message', patientId: null, encounterId: null, at: currentTime(), by: user.name, byId: user.id, request: text.trim(), envelope: null };
    let result, changes = [];
    db.exec('SAVEPOINT interface_inbound');
    try {
      const parsed = parseHl7(text.trim());
      message.label = parsed.type || 'Inbound message';
      result = inbound[systemId](parsed, { snapshot, user });
      changes = result.changes;
      db.exec('RELEASE interface_inbound');
      Object.assign(message, { status: 'Processed', patientId: result.patientId || null, reason: null, warning: result.note, response: `MSH|^~\\&|EHIS|DEMO-HOSPITAL|${systemId.toUpperCase()}|DEMO|${hl7Stamp(message.at)}||ACK|${message.id}|P|2.5\nMSA|AA|${parsed.control}|${hl7Escape(result.note)}` });
    } catch (error) {
      db.exec('ROLLBACK TO interface_inbound; RELEASE interface_inbound');
      // Validation errors of the message are logged as a rejection (error detection), not returned as API errors.
      Object.assign(message, { status: 'Rejected', reason: error.message, response: `MSH|^~\\&|EHIS|DEMO-HOSPITAL|${systemId.toUpperCase()}|DEMO|${hl7Stamp(message.at)}||ACK|${message.id}|P|2.5\nMSA|AE||${hl7Escape(error.message)}` });
    }
    logExchange(message, changes, start);
    return [change(`interface.${message.status.toLowerCase()}`, 'interfaceMessage', message.id, message.patientId || 'interfaces', null, summary(message)), ...changes];
  }

  // Generated HL7 for one patient (not sent): ADT per encounter, lab orders and results, pathology reports as ASCII.
  function generated(record, snapshot, labResults) {
    const patient = record.patient, out = [];
    for (const encounter of record.encounters.filter(item => item.status !== 'Cancelled')) {
      out.push({ system: 'pacs', type: 'ADT^A01', at: encounter.start, text: [msh('RIS-PACS', 'ADT^A01', encounter.start, `ADT-${patient.id}-${encounter.id}`), pid(patient), `PV1|1|${{ Inpatient: 'I', Emergency: 'E' }[encounter.type] || 'O'}|${hl7Escape(encounter.location || '')}||||||||||||||||${patient.id}.${encounter.id}|||||||||||||||||||||||||${hl7Stamp(encounter.start)}`].join('\n') });
      if (encounter.status !== 'Active' && encounter.end) out.push({ system: 'pacs', type: 'ADT^A03', at: encounter.end, text: [msh('RIS-PACS', 'ADT^A03', encounter.end, `ADT-${patient.id}-${encounter.id}-D`), pid(patient), `PV1|1|${{ Inpatient: 'I', Emergency: 'E' }[encounter.type] || 'O'}|${hl7Escape(encounter.location || '')}||||||||||||||||${patient.id}.${encounter.id}|||||||||||||||||||||${hl7Escape(encounter.dischargeDestination || '')}||||||${hl7Stamp(encounter.start)}|${hl7Stamp(encounter.end)}`].join('\n') });
    }
    for (const order of snapshot.orders.filter(item => item.patientId === patient.id)) {
      const source = specimenSource(order.material);
      const requests = (order.testIds || []).map((testId, index) => {
        const obr = ['OBR', index + 1, order.id, '', `${testId}^${hl7Escape(tests[testId]?.label || testId)}`, order.priority === 'urgent' ? 'S' : 'R', '', hl7Stamp(order.scheduledAt || getDemoNow())];
        if (source) obr[15] = source;
        return obr.join('|');
      });
      out.push({ system: 'lis', type: 'ORM^O01', at: order.createdAt || order.scheduledAt, text: [msh('LIS', 'ORM^O01', order.createdAt || order.scheduledAt || getDemoNow(), order.id), pid(patient), `ORC|${order.status === 'cancelled' ? 'CA' : 'NW'}|${order.id}`, ...requests].join('\n') });
    }
    for (const row of labResults.filter(item => item.patientId === patient.id && ['Released', 'Amended'].includes(item.status))) {
      const final = row.status === 'Amended' ? 'C' : 'F';
      // A censored result ("<1") goes out as structured numeric (SN "<^1"), never as the bare limit.
      const obx = row.values ? Object.entries(row.values).map(([testId, value], index) => `OBX|${index + 1}|${row.censored?.[testId] ? 'SN' : 'NM'}|${testId}^${hl7Escape(tests[testId]?.label || testId)}||${row.censored?.[testId] ? `${row.censored[testId]}^` : ''}${row.decimals?.[testId] ? value.toFixed(row.decimals[testId]) : value}|${hl7Escape(tests[testId]?.unit || '')}|${resultReference(testId, row).join('-')}||||${final}`)
        : Object.entries(row.qualitative || row.report || {}).map(([key, value], index) => `OBX|${index + 1}|TX|${key.toUpperCase()}||${hl7Escape(plainText(value))}||||||${final}`);
      const reportStatus = row.pending?.length ? 'A' : final;
      const obr = ['OBR', '1', row.orderId || '', row.id, `^${hl7Escape(row.material ? row.label + ' · ' + row.material : row.label)}`, '', '', hl7Stamp(row.time)];
      const source = specimenSource(row.material);
      if (source) obr[15] = source;
      obr[25] = reportStatus;
      out.push({ system: row.report ? 'pis' : 'lis', type: 'ORU^R01', at: row.releasedAt, text: [msh(row.report ? 'PIS' : 'LIS', 'ORU^R01', row.releasedAt, row.id), pid(patient), obr.join('|'), ...obx].join('\n') });
      if (row.report) out.push({ system: 'pis', type: 'ASCII report', at: row.releasedAt, text: [`PATHOLOGY REPORT (demo) · ${row.id}`, `Patient: ${patient.name} · ${patient.personalCode}`, `Examination: ${row.label}`, `Released: ${row.releasedAt} by ${row.releasedBy}`, '', ...Object.entries(row.report).map(([key, value]) => `${key.toUpperCase()}:\n${plainText(value)}\n`)].join('\n') });
    }
    return out.toSorted((a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0));
  }

  // Attachments: scanned documents and photos, stored in PostgreSQL with type and size checks.
  function attach(body, user, snapshot) {
    if (!canAttach(user)) fail(403, 'Students cannot add documents to the chart.');
    fields(body, ['patientId', 'encounterId', 'title', 'category', 'keywords', 'fileName', 'mime', 'data', 'operationId', 'bodyMarkId']);
    const record = recordOf(snapshot, body.patientId), encounter = encounterOf(record, body.encounterId);
    // An image or document can belong to an operation or procedure case; its note then lists it.
    const operation = body.operationId === undefined || body.operationId === '' ? null : (snapshot.orIcu?.operations || []).find(item => item.id === body.operationId && item.patientId === record.patient.id && item.status !== 'Cancelled');
    if (body.operationId !== undefined && body.operationId !== '' && !operation) fail(400, 'Choose an operation or procedure of this patient.');
    const bodyMark = body.bodyMarkId && record.bodyMarks?.find(mark => mark.id === body.bodyMarkId && mark.status === 'Active');
    if (body.bodyMarkId && (!bodyMark || !body.mime?.startsWith('image/'))) fail(400, 'Choose an active body marker of this patient and an image file.');
    const title = text(body.title, 'Title', 120), category = choice(body.category, attachmentCategories, 'Choose a document category.');
    const keywords = keywordList(typeof body.keywords === 'string' ? body.keywords : '');
    if (typeof body.keywords !== 'string' || body.keywords.length > 300 || keywords.length > 10 || keywords.some(item => item.length > 40)) fail(400, 'Enter up to 10 keywords of at most 40 characters, separated by commas.');
    const fileName = text(body.fileName, 'File name', 160).replace(/[\\/]/g, '_');
    if (!attachmentTypes[body.mime]) fail(415, 'Attach a PDF, JPEG, PNG, WebP, GIF or TIFF file.');
    if (typeof body.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.data)) fail(400, 'The file could not be read.');
    const bytes = Buffer.from(body.data, 'base64');
    if (!bytes.length) fail(400, 'The file is empty.');
    if (bytes.length > maximumAttachmentBytes) fail(413, 'The file is larger than 2 MB.');
    if (!fileTypeMatches(body.mime, bytes)) fail(415, 'The file content does not match its type.');
    const item = { id: id('ATT', 'attachment'), patientId: record.patient.id, encounterId: encounter.id, ...(bodyMark ? { bodyMarkId: bodyMark.id } : {}), ...(operation ? { operationId: operation.id } : {}), title, category, keywords, fileName, mime: body.mime, size: bytes.length, sha1: createHash('sha1').update(bytes).digest('base64'), createdAt: currentTime(), createdBy: user.name, createdById: user.id, status: 'Current', version: 1 };
    saveFile.run(item.id, item.mime, bytes);
    saveAttachment.run(item.id, JSON.stringify(item));
    return change('attachment.added', 'attachment', item.id, item.patientId, null, item);
  }
  const attachmentOf = attachmentId => { const item = JSON.parse(attachmentById.get(attachmentId)?.data || 'null'); if (!item) fail(404, 'The document was not found.'); return item; };

  function rowChange(row, before, action) { saveRow.run(row.id, JSON.stringify(row)); return change(action, 'interopRow', row.id, row.patientId || 'interfaces', before, row); }

  // Staff routes inside the shared transaction; returns the audit change(s) or null.
  function mutate(method, route, body, role, user, snapshot) {
    if (method === 'POST' && route === '/admin/reservations') return reservations.admin(body, user);
    if (method === 'POST' && route === '/reservations/resolve') return reservations.resolve(body, user, snapshot);
    if (method === 'POST' && route === '/interop/exchange') {
      roleRequired(role, 'clinician');
      fields(body, ['type', 'patientId', 'encounterId', 'input', 'clientRef']);
      const type = exchangeType(body.type);
      if (!type) fail(400, 'Choose a known exchange.');
      if (type.scope === 'global' ? !isAdmin(user) && !canExchange(user) : !canExchange(user)) fail(403, 'Only doctors, residents and nurses send to external systems.');
      if (body.input !== undefined && (!body.input || typeof body.input !== 'object' || Array.isArray(body.input))) fail(400, 'The request could not be read.');
      const record = type.scope === 'global' ? null : recordOf(snapshot, body.patientId);
      const encounter = type.scope === 'encounter' ? encounterOf(record, body.encounterId) : null;
      return exchange(type.id, body.input || {}, { record, encounter, user, snapshot, clientRef: typeof body.clientRef === 'string' ? body.clientRef.slice(0, 40) : null });
    }
    let match = route.match(/^\/interface-messages\/([^/]+)\/retry$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      fields(body, ['clientRef']);
      if (hasRestrictedDataAccess(user)) fail(403, 'Your role cannot read raw interface messages with restricted patient fields or note types.');
      const earlier = JSON.parse(messageById.get(match[1])?.data || 'null');
      if (!earlier || earlier.direction !== 'out') fail(404, 'The message was not found.');
      if (earlier.status !== 'Failed') fail(409, 'Only failed messages are sent again.');
      if (!canExchange(user) && !isAdmin(user)) fail(403, 'Only doctors, residents and nurses send to external systems.');
      const record = earlier.patientId ? recordOf(snapshot, earlier.patientId) : null;
      return exchange(earlier.exchange, earlier.input, { record, encounter: earlier.encounterId ? encounterOf(record, earlier.encounterId) : null, user, snapshot, clientRef: typeof body.clientRef === 'string' ? body.clientRef.slice(0, 40) : null, retryOf: earlier.id });
    }
    match = route.match(/^\/interfaces\/([^/]+)\/messages$/);
    if (method === 'POST' && match) {
      // The console stands in for a connected system, which names the patient and so starts care without a relationship.
      // Real systems need their own credential; until then only administrators, and only where the data is fictional.
      if (!allows(user, 'exchangeData')) fail(403, 'Your role cannot exchange patient data.');
      if (!demoSignIn()) fail(404, 'Connected systems are not available here.');
      roleRequired(role, 'clinician');
      if (!isAdmin(user)) fail(403, 'Only administrators post interface messages.');
      fields(body, ['message']);
      return receive(match[1], body.message, { user, snapshot });
    }
    if (method === 'POST' && route === '/attachments') { roleRequired(role, 'clinician'); return attach(body, user, snapshot); }
    match = route.match(/^\/attachments\/([^/]+)\/(void|extract)$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      const before = attachmentOf(match[1]);
      if (before.status !== 'Current') fail(409, 'This document is marked as entered in error.');
      if (match[2] === 'void') {
        fields(body, ['reason']);
        if (before.createdById !== user.id && !isAdmin(user)) fail(403, 'Only the person who added the document or an administrator can mark it as entered in error.');
        const after = { ...before, status: 'Entered in error', voidReason: text(body.reason, 'Reason', 200), voidedBy: user.name, voidedAt: currentTime(), version: before.version + 1 };
        saveAttachment.run(after.id, JSON.stringify(after));
        return change('attachment.voided', 'attachment', after.id, after.patientId, before, after);
      }
      fields(body, []);
      if (before.mime !== 'application/pdf') fail(409, 'Data can be extracted from PDF files only.');
      const content = pdfText(Buffer.from(readFile.get(before.id).bytes), inflateSync);
      if (!content.trim()) fail(409, 'No text was found in this PDF. Scanned pages without a text layer cannot be read.');
      const after = { ...before, extracted: { at: currentTime(), text: content.slice(0, 4000), values: pdfValues(content).slice(0, 40) }, version: before.version + 1 };
      saveAttachment.run(after.id, JSON.stringify(after));
      return change('attachment.extracted', 'attachment', after.id, after.patientId, before, after);
    }
    match = route.match(/^\/interop\/alarms\/([^/]+)\/acknowledge$/);
    if (method === 'POST' && match) {
      roleRequired(role, 'clinician');
      fields(body, []);
      if (!canExchange(user)) fail(403, 'Only doctors, residents and nurses acknowledge device alarms.');
      const before = rowsOf('alarm').find(item => item.id === match[1]);
      if (!before) fail(404, 'The alarm was not found.');
      if (before.status !== 'Open') fail(409, 'This alarm is already acknowledged.');
      return rowChange({ ...before, status: 'Acknowledged', acknowledgedBy: user.name, acknowledgedAt: currentTime() }, before, 'alarm.acknowledged');
    }
    if (method === 'POST' && route === '/portal-messages') {
      roleRequired(role, 'clinician');
      fields(body, ['patientId', 'text']);
      if (!canExchange(user)) fail(403, 'Only doctors, residents and nurses answer patient messages.');
      const record = recordOf(snapshot, body.patientId);
      return rowChange({ id: id('PMS', 'portal-message'), kind: 'portalMessage', patientId: record.patient.id, from: 'staff', author: user.name, text: text(body.text, 'Message', 2000, true), at: currentTime() }, null, 'portalMessage.sent');
    }
    if (method === 'POST' && route === '/questionnaires') {
      roleRequired(role, 'clinician');
      fields(body, ['patientId', 'questionnaireId']);
      if (!canExchange(user)) fail(403, 'Only doctors, residents and nurses assign questionnaires.');
      const record = recordOf(snapshot, body.patientId), questionnaire = questionnaires.find(item => item.id === body.questionnaireId);
      if (!questionnaire) fail(400, 'Choose a questionnaire.');
      if (rowsOf('questionnaire', record.patient.id).some(item => item.questionnaireId === questionnaire.id && item.status === 'Assigned')) fail(409, 'This questionnaire is already waiting for the patient.');
      return rowChange({ id: id('PRM', 'questionnaire'), kind: 'questionnaire', patientId: record.patient.id, encounterId: activeEncounter(record)?.id || record.encounters[0]?.id || null, questionnaireId: questionnaire.id, status: 'Assigned', assignedBy: user.name, assignedAt: currentTime() }, null, 'questionnaire.assigned');
    }
    match = route.match(/^\/admin\/interfaces\/([^/]+)$/);
    if (method === 'PUT' && match) {
      if (!isAdmin(user)) fail(403, 'Only administrators configure interfaces.');
      const system = systemOf(match[1]);
      if (!system) fail(404, 'The interface was not found.');
      fields(body, ['mode', 'vendor', 'launchUrl']);
      const before = systemConfig(system.id);
      const launchUrl = typeof body.launchUrl === 'string' ? body.launchUrl.trim() : '';
      if (launchUrl && !validLaunchUrl(launchUrl)) fail(400, 'Enter an https:// address or a local path starting with /.');
      const after = { mode: choice(body.mode, interfaceModes, 'Choose a connection mode.'), vendor: system.vendors ? choice(body.vendor, system.vendors, 'Choose a vendor.') : null, launchUrl };
      if (JSON.stringify(before) === JSON.stringify(after)) fail(400, 'No changes to save.');
      saveConfig.run(`system:${system.id}`, JSON.stringify(after));
      return change('interface.configured', 'interfaceConfig', system.id, 'interfaces', before, after);
    }
    match = route.match(/^\/admin\/device-interfaces\/([^/]+)$/);
    if (method === 'PUT' && match) {
      if (!isAdmin(user)) fail(403, 'Only administrators configure interfaces.');
      fields(body, ['name', 'enabled', 'alarms', 'mappings']);
      const before = devices().find(item => item.id === match[1]) || null;
      if (!before && !/^[a-z0-9-]{2,30}$/.test(match[1])) fail(400, 'Use 2 to 30 lowercase letters, digits or dashes for the interface id.');
      if (typeof body.enabled !== 'boolean' || typeof body.alarms !== 'boolean') fail(400, 'Choose whether the interface and its alarms are on.');
      if (!Array.isArray(body.mappings) || !body.mappings.length || body.mappings.length > 20) fail(400, 'Map 1 to 20 device codes.');
      const mappings = body.mappings.map(item => {
        if (!item || typeof item !== 'object' || Object.keys(item).some(key => !['code', 'field', 'unit', 'factor', 'offset'].includes(key))) fail(400, 'Each mapping needs a code, field, unit, factor and offset.');
        if (typeof item.code !== 'string' || !/^[A-Za-z0-9.^_-]{1,30}$/.test(item.code)) fail(400, 'Device codes use 1 to 30 letters, digits, dots or dashes.');
        if (typeof item.unit !== 'string' || item.unit.length > 12) fail(400, 'Enter a unit of at most 12 characters.');
        return { code: item.code, field: choice(item.field, vitalFields, 'Map each code to a known observation.'), unit: item.unit, factor: number(item.factor, -1000, 1000, 'Enter a conversion factor.'), offset: number(item.offset, -1000, 1000, 'Enter a conversion offset.') };
      });
      if (new Set(mappings.map(item => `${item.code}|${item.unit}`)).size !== mappings.length) fail(400, 'Map each code and unit once.');
      const after = { id: match[1], name: text(body.name, 'Name', 80), system: 'monitor', messageType: 'ORU^R01', enabled: body.enabled, alarms: body.alarms, mappings };
      if (JSON.stringify(before) === JSON.stringify(after)) fail(400, 'No changes to save.');
      saveConfig.run(`device:${after.id}`, JSON.stringify(after));
      return change('deviceInterface.configured', 'interfaceConfig', after.id, 'interfaces', before, after);
    }
    match = route.match(/^\/admin\/interface-rules\/([^/]+)$/);
    if (method === 'PUT' && match) {
      if (!isAdmin(user)) fail(403, 'Only administrators configure interfaces.');
      fields(body, ['enabled']);
      const before = rules().find(item => item.id === match[1]);
      if (!before) fail(404, 'The rule was not found.');
      if (typeof body.enabled !== 'boolean' || body.enabled === before.enabled) fail(400, 'No changes to save.');
      saveConfig.run(`rule:${before.id}`, JSON.stringify({ enabled: body.enabled }));
      return change('interfaceRule.configured', 'interfaceConfig', before.id, 'interfaces', before, { ...before, enabled: body.enabled });
    }
    return null;
  }

  // Chart events and device observations from the stored rows.
  function applyTo(records) {
    const allRows = Map.groupBy(rows(), row => row.patientId), files = Map.groupBy(attachments(), row => row.patientId);
    for (const record of records) {
      const own = allRows.get(record.patient.id) || [], events = record.events, fallback = activeEncounter(record)?.id || record.encounters[0]?.id || null;
      // Keep the full sensor trace in Home measurements without filling the timeline with five-minute entries.
      const sensorDays = new Map();
      const add = (row, label, detail, extra = {}) => events.push({ id: `interop-${row.id}${extra.suffix || ''}`, patientId: record.patient.id, encounterId: row.encounterId || fallback, time: extra.time || row.at, type: extra.type || 'interface', label, status: extra.status || 'Done', detail, ...(extra.attachmentId ? { attachmentId: extra.attachmentId } : {}) });
      for (const file of files.get(record.patient.id) || []) add({ ...file, at: file.createdAt }, `Attachment: ${file.title}`, `${file.category} · ${file.createdBy}`, { type: 'note', status: file.status === 'Current' ? 'Done' : 'Cancelled', attachmentId: file.id });
      for (const row of own) {
        if (row.kind === 'externalLab') record.observations.push({ id: row.id, testId: row.testId, time: row.time, value: row.value, encounterId: null, source: row.source, external: true });
        if (row.kind === 'deviceVitals') {
          record.vitals.push({ id: row.id, patientId: row.patientId, encounterId: row.encounterId || fallback, time: row.time, values: row.values, by: row.device, source: `${row.device} · device interface`, status: 'Recorded' });
          add({ ...row, at: row.time }, 'Device observations received', row.device, { type: 'observation' });
        }
        if (row.kind === 'immunisation') add(row, `Immunisation: ${row.vaccine}`, `Dose no. ${row.doseNumber} · ${row.batch} · ${row.by}`);
        if (row.kind === 'diet') add(row, `Diet ordered: ${row.diet}`, row.by);
        if (row.kind === 'course') {
          add(row, 'Tumour board decision sent', `${row.diagnosis} · ${row.tnm} · ${row.fractions} × ${row.doseGy} Gy`);
          row.fractionLog.forEach((entry, index) => add({ ...row, at: entry.at }, `Radiotherapy fraction ${entry.fraction} of ${row.fractions}`, `${entry.doseGy} Gy · service ${entry.serviceCode}`, { suffix: `-${index}` }));
        }
        if (row.kind === 'chemo') {
          add(row, `Chemotherapy ordered: ${row.regimen}`, `${row.cycles} cycles · BSA ${row.bsa} m²`);
          row.log.forEach((entry, index) => add({ ...row, at: entry.at }, `Chemotherapy cycle ${entry.cycle} administered`, row.regimen, { suffix: `-${index}` }));
        }
        if (row.kind === 'alarm') add(row, 'Device alarm', `${row.text} · ${row.source}`, { status: row.status === 'Open' ? 'Ordered' : 'Done' });
        if (row.kind === 'received') row.procedure ? add(row, row.title, row.text, { type: 'procedure' }) : add(row, `Received document: ${row.title}`, row.source, { type: 'note' });
        if (row.kind === 'measurement' && row.source === 'demoCGM') {
          const day = tallinnDate(row.at);
          if (!sensorDays.has(day) || row.at > sensorDays.get(day).at) sensorDays.set(day, row);
        } else if (row.kind === 'measurement') add(row, `Home measurement: ${selfMeasurements.find(item => item.id === row.type)?.label || row.type}`, `${row.summary} · Patient (portal)`, { type: 'observation' });
        if (row.kind === 'questionnaire' && row.status === 'Completed') add({ ...row, at: row.completedAt }, `Questionnaire completed: ${questionnaires.find(item => item.id === row.questionnaireId)?.label}`, `Score ${row.score} · ${row.band}`, { type: 'note' });
        // A patient's message is done only once staff have replied after it; until then the chart shows it awaiting a reply.
        if (row.kind === 'portalMessage' && row.from === 'patient') add(row, 'Message from the patient (portal)', row.text.slice(0, 80), { status: own.some(other => other.kind === 'portalMessage' && other.from === 'staff' && Date.parse(other.at) >= Date.parse(row.at)) ? 'Done' : 'Awaiting reply' });
      }
      for (const latest of sensorDays.values()) add(latest, 'Sensor glucose (demo CGM)', latest.summary, { type: 'observation' });
    }
  }

  const payload = user => {
    const stored = config();
    return { interop: {
      systems: interfaceSystems.map(system => ({ id: system.id, ...systemConfig(system.id, stored) })), devices: devices(stored), rules: rules(stored),
      messages: messages().map(summary), rows: rows().filter(row => !['reservation', 'reservationNotice'].includes(row.kind) || canBook(user)), attachments: attachments(),
      ...(isAdmin(user) ? { reservationPolicies: reservations.policies() } : {}),
    } };
  };

  // Patient portal view: the patient's own data, processing (access log), consents, reminders, messages and forms.
  const processingAllowed = patientId => !rowsOf('consents', patientId)[0]?.values.restrictProcessing;
  function researchAllowed(patientId) {
    const values = rowsOf('consents', patientId)[0]?.values;
    return values?.research === true && !values.restrictProcessing && !values.objectResearch;
  }
  // Legacy confirmations predate versioning and apply only to the original time.
  const confirms = (row, appointment) => row.appointmentId === appointment.id && (row.appointmentVersion ?? 1) === appointment.version;
  function portalView(patientId, dialysisFrom) {
    return db.forPatients([patientId], () => portalPage(patientId, dialysisFrom));
  }
  function portalPage(patientId, dialysisFrom) {
    const snapshot = scopeNotes(workspace([patientId]), { id: `portal:${patientId}` }), record = snapshot.records.find(item => item.patient.id === patientId);
    if (!record) fail(401, 'Sign in to the patient portal.');
    const diagnoses = record.diagnoses || [];
    const heldDiagnoses = diagnoses.filter(portalHeld);
    const heldDiagnosisIds = new Set(heldDiagnoses.map(item => item.id).filter(Boolean));
    const heldDiagnosisCodes = new Set(heldDiagnoses.map(item => item.code));
    // Older summaries have code-only diagnosis rows. Identified rows refer to their specific chart diagnosis.
    const summaryDiagnosisHeld = item => item.id ? heldDiagnosisIds.has(item.id) : heldDiagnosisCodes.has(item.code);
    const own = kind => rowsOf(kind, patientId), consents = { ...defaultConsents, ...(own('consents')[0]?.values || {}) };
    // shortcut: doctor names come from the demo staff list, not accounts an administrator added later.
    const appointments = (snapshot.outpatient?.appointments || []).filter(item => item.patientId === patientId).map(item => ({ ...item, doctor: staff.find(person => person.id === item.userId)?.name || null, confirmed: own('confirmation').some(row => confirms(row, item)) }));
    reservations.view(patientId, snapshot, appointments, own('reservation'));
    const upcoming = [...appointments.filter(item => item.status === 'Booked' && Date.parse(item.start) > Date.parse(getDemoNow())).map(item => ({ kind: 'appointment', id: item.id, at: item.start, text: `${item.visitType} · ${item.clinic}` })),
      ...imagingOrders().filter(item => !appointments.some(row => row.id === item.id) && item.patientId === patientId && item.status === 'ordered' && Date.parse(item.scheduledAt) > Date.parse(getDemoNow())).map(item => ({ kind: 'imaging', id: item.id, at: item.scheduledAt, text: item.label }))].toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at));
    // A critical result reaches the patient only after a clinician has acknowledged it (and so can explain it first).
    const { labResults, acknowledgements } = labPayload();
    const results = new Map(labResults.filter(row => row.patientId === patientId).map(row => [row.id, row]));
    const reviewed = (sourceType, row) => row && isAcknowledged({ sourceType, sourceId: row.id, version: row.version }, acknowledgements);
    const latest = new Map();
    // Clinicians the patient may write to by name: the care team and the doctors of their appointments (SIM12 5H5).
    const addressable = careTeamFor(patientId, snapshot).map(person => person.id).concat(appointments.map(item => item.userId));
    const observations = [...record.observations, ...qualitativeObservations(labResults, patientId)];
    // Preserve the reported panel as a unit. Never combine components from different
    // specimens or publish a preliminary, superseded or unreviewed report.
    const stool = [...results.values()].filter(row => releasedStatuses.includes(row.status) && row.micro?.cdiff)
      .toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
    const assays = stool && !stool.micro.preliminary && reviewed('lab', stool)
      ? cdiffTests.filter(([id]) => cdiffResults.includes(stool.micro.cdiff[id])).map(([id, label]) => ({
          testId: 'cdiff-' + id, label, value: stool.micro.cdiff[id], time: stool.time, unit: '', reference: null,
        })) : [];
    const stay = record.encounters.filter(item => item.type === 'Inpatient' && item.status !== 'Cancelled').toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start)).at(-1);
    const duringStay = time => Boolean(stay && time) && Date.parse(time) >= Date.parse(stay.start);
    const plans = bedPlans().filter(item => item.patientId === patientId);
    // SIM16 4e: a home medicine withheld, paused or stopped in hospital is not shown as taken (as in the discharge summary, until the doctor settles it).
    const same = (home, med) => ((home.drugId && med.drugId === home.drugId) || med.name.toLowerCase() === home.name.toLowerCase()) && sameRoute(home, med);
    const hospitalHold = home => home.hold ? 'Withheld in hospital' : !duringStay(home.confirmed?.at) && record.medications.some(med => med.status === 'Paused' && same(home, med)) ? 'Paused'
      : hospitalStop(record, home) ? 'Stopped in hospital' : null;
    for (const item of observations.toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time))) {
      if (!tests[item.testId]) continue;
      if (tests[item.testId].qualitative) { latest.set(item.testId, item); continue; }
      if (typeof item.value !== 'number') continue;
      if (criticalFlag(item.testId, item.value, results.get(item.resultId)) && !reviewed('lab', results.get(item.resultId))) continue;
      latest.set(item.testId, item);
    }
    return {
      now: getDemoNow(), clockMode: clockMode(),
      patient: { name: record.patient.name, personalCode: record.patient.personalCode, dob: record.patient.dob, contact: record.patient.contact || {}, allergies: record.patient.allergies || [], conditions: record.patient.conditions || [] },
      // SIM16 4e: the planned discharge of the current stay, with where the patient goes when the team recorded it.
      encounters: record.encounters.filter(item => item.status !== 'Cancelled').map(({ id: encounterId, label, type, status, start, end, location }) => {
        const plan = status === 'Active' && type === 'Inpatient' ? plans.find(item => item.encounterId === encounterId && item.plannedDischarge) : null;
        return { id: encounterId, label, type, status, start, end: status === 'Active' ? null : end, location, ...(plan ? { plannedDischarge: plan.plannedDischarge, destination: plan.destination || null, receiving: plan.receiving || null } : {}) };
      }),
      // Everyday names where the catalogue has one (SIM12 5H4); the clinical name stays alongside.
      // A diagnosis or document a doctor held back appears from the hold date (the hold is audited with the record).
      diagnoses: diagnoses.filter(item => item.status === 'Active' && !portalHeld(item)).map(item => ({ code: item.code, name: icd10Name(item.code), nameEt: icd10Name(item.code, 'et'), lay: icd10LayName(item.code), layEt: icd10LayName(item.code, 'et'), kind: item.kind })),
      // SIM14 5Pt3: orders of a finished visit or stay are not current for the patient, even when nobody stopped them.
      medications: record.medications.filter(item => ['Active', 'Scheduled', 'Paused'].includes(item.status) && !record.encounters.some(entry => entry.id === item.encounterId && entry.status !== 'Active')).map(item => ({ name: item.name, dose: item.dose, route: item.route, frequency: item.frequency, status: item.status, ...doseLimits(item) })),
      // SIM13 5P2: new and changed medicines are marked against the latest hospital stay, and the ones stopped during it are listed with the reason.
      homeMedications: (record.homeMedications || []).filter(item => item.status === 'Taking').map(item => { const { name, dose, route, frequency, status, indication, source, timing, from, fromTime, until, givenElsewhere, recordedAt, updatedAt, changeReason } = item; return { name, dose, route, frequency, status: homePending(item) && !hospitalHold(item) ? 'Not yet started' : status, ...doseLimits(item), indication, source, timing: timing || null, from: from || null, ...(fromTime ? { fromTime } : {}), until: until || null, givenElsewhere: Boolean(givenElsewhere), ended: homeCourseEnded({ status, until }), change: source === 'New prescription' && duringStay(recordedAt) ? 'new' : changeReason && duringStay(updatedAt) ? 'changed' : null, changeReason: duringStay(updatedAt) && changeReason || null, hold: hospitalHold(item) }; }),
      stoppedMedications: (record.homeMedications || []).filter(item => item.status === 'Stopped' && duringStay(item.end)).map(({ name, dose, route, stopReason, end }) => ({ name, dose, route, reason: stopReason || null, end })),
      results: [...assays, ...[...latest.values()].map(item => ({ testId: item.testId, label: item.material ? `${tests[item.testId].label} · ${item.material}` : tests[item.testId].label, value: item.value, ...(item.censored ? { censored: item.censored } : {}), ...(item.decimals ? { decimals: item.decimals } : {}), unit: tests[item.testId].unit, reference: tests[item.testId].qualitative || !resultReference(item.testId, item).length ? null : resultReference(item.testId, results.get(item.resultId) || item), time: item.time }))],
      // Signed "Patient instructions" notes (treatment plan, when to call), written for the patient (SIM12 0H3).
      instructions: (record.notes || []).filter(item => item.kind === 'patient-instructions' && item.status === 'Signed').map(item => ({ id: item.id, time: item.eventTime || item.time, author: item.author, body: item.body })).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time)),
      // SIM17: leaflets and certificates issued from Forms; signed consents stay in the chart.
      forms: decode(readForms).filter(item => item.patientId === patientId && item.status === 'Issued').map(({ id, label, recordedAt, recordedBy, paragraphs }) => ({ id, label, recordedAt, recordedBy, paragraphs })).toSorted((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt)),
      careTeam: staff.filter(person => addressable.includes(person.id) && ['doctor', 'resident', 'nurse'].includes(person.role)).map(({ id, name, role }) => ({ id, name, role })),
      // Keep the signed content intact and withhold the whole document if a diagnosis in it is held.
      documents: (record.dischargeDocuments || []).filter(item => item.status === 'Signed' && !portalHeld(item) && !item.diagnoses?.some(summaryDiagnosisHeld)).map(item => ({ id: item.id, kind: item.kind, author: item.author, provider: item.provider || null, signedAt: item.signedAt, sections: item.sections, diagnoses: item.diagnoses, labs: item.labs, imaging: item.imaging, medications: item.medications })),
      imaging: record.imaging.filter(item => !item.critical || reviewed('imaging', item)).map(({ title, time, impression }) => ({ title, time, impression })),
      // Completed operations and procedures with their signed note, and the images or documents attached to them.
      procedures: (snapshot.orIcu?.operations || []).filter(item => item.patientId === patientId && item.status === 'Completed' && item.note?.signedAt).map(item => ({ id: item.id, label: item.label, ncsp: item.ncsp || null, date: item.start, signedBy: item.note.signedBy, signedAt: item.note.signedAt, description: operationDescription(item), attachments: attachments().filter(file => file.operationId === item.id && file.status === 'Current').map(file => file.title) })),
      appointments, reservationNotices: own('reservationNotice').slice(-10).reverse(), dialysis: portalDialysis(snapshot, record, dialysisFrom),
      // Public holidays in the next four weeks: clinics close; dialysis stations run.
      holidays: Array.from({ length: 28 }, (_, offset) => addDays(tallinnDate(getDemoNow()), offset)).filter(holidayOn).map(date => ({ date, name: holidayOn(date) })), reminders: consents.reminders ? upcoming.map(item => ({ ...item, email: record.patient.contact?.email || null })) : [],
      access: accessEntries.all(patientId).map(row => JSON.parse(row.data)).map(item => ({ time: item.time, ...(item.after?.occurredAt ? { occurredAt: item.after.occurredAt } : {}), userName: item.userName, role: item.role, unit: staffWard(item.userId), action: item.action, recipient: item.after?.recipient || item.after?.recipientName || null, basis: item.after?.basis || null, reason: item.after?.reason || null,
        ...(item.action === 'record.released' && Array.isArray(item.after?.scope) && item.after.scope.length ? { documentCount: item.after.scope.length } : {}),
        ...(item.action === 'record.released' && releaseDeclined(item.after) ? { declined: true } : {}),
        ...(item.action === 'chart.opened' && item.after?.treated ? { treated: true } : {}) })),
      privacyRequests: db.prepare('SELECT id,kind,requested,details,decision,decided,outcome FROM privacy_requests WHERE patient_id=? ORDER BY requested DESC').all(patientId),
      consents, consentTypes, messages: own('portalMessage'), measurements: own('measurement'), questionnaires: own('questionnaire'), questionnaireCatalogue: questionnaires,
      selfMeasurements: selfMeasurements.filter(type => type.id !== 'pdExchange' || receivingPD(record)),
      vaccinations: own('immunisation').map(({ vaccine, doseNumber, at, givenAt }) => ({ vaccine, doseNumber, at: givenAt || at })), children: childrenOf(patientId, record.patient),
    };
  }
  // P6: a parent sees a child under 18 linked by the newborn record (the mother) or, without one, by a next-of-kin entry
  // "Parent" with the parent's name and phone. No other proxy access exists.
  // Candidate links are only a prefilter. Recheck the effective contact
  // (including overrides), age and the newborn relationship on the chart.
  db.exec(`CREATE INDEX IF NOT EXISTS newborn_mother ON specialty_records(ehr_text(data,'$.motherId')) WHERE ehr_text(data,'$.kind')='newborn';
    CREATE INDEX IF NOT EXISTS kin_phone ON patients(ehr_text(data,'$.contact.nextOfKin.phone')) WHERE ehr_text(data,'$.contact.nextOfKin.phone') IS NOT NULL;
    CREATE INDEX IF NOT EXISTS detail_kin_phone ON patient_details(ehr_text(data,'$.nextOfKin.phone')) WHERE field='contact'`);
  const linkedChildren = db.prepare(`SELECT ehr_text(data,'$.patientId') AS id FROM specialty_records
      WHERE ehr_text(data,'$.kind')='newborn' AND ehr_text(data,'$.motherId')=$parent
    UNION SELECT id FROM patients WHERE ehr_text(data,'$.contact.nextOfKin.phone')=$phone
    UNION SELECT patient_id FROM patient_details WHERE field='contact' AND ehr_text(data,'$.nextOfKin.phone')=$phone`);
  function childrenOf(parentId, parent = workspace([parentId]).records[0]?.patient) {
    const matches = linkedChildren.all({ parent: parentId, phone: parent?.contact?.phone || null });
    const records = workspace([...new Set([...patientRecords.map(r => r.patient.id), ...matches.map(row => row.id)])]).records;
    // SIM16: an adult who recorded their consent names a next of kin as portal proxy; name and phone must still match the signed-in person.
    const kinMatches = kin => kin?.name === parent?.name && Boolean(parent?.contact?.phone) && kin.phone === parent.contact.phone;
    const linked = record => (record.specialties || []).some(item => item.kind === 'newborn') ? record.patient.age < 18 && record.specialties.some(item => item.kind === 'newborn' && item.motherId === parentId)
      : kinMatches(record.patient.contact?.nextOfKin) && ((record.patient.contact.nextOfKin.relation === 'Parent' && record.patient.age < 18) || record.patient.contact.nextOfKin.portalProxy === true);
    return records.filter(record => record.patient.id !== parentId && !record.patient.mergedInto && linked(record)).map(record => ({ id: record.patient.id, name: record.patient.name, ...(record.patient.age >= 18 ? { proxy: true } : {}) }));
  }
  function portalDialysis(snapshot, record, requestedFrom) {
    const today = tallinnDate(currentTime());
    const permissions = (record.specialties || []).filter(item => item.kind === 'dialysisPlan' && item.status === 'Active' && item.values.allowPatientBooking && item.values.to >= today)
      .map(item => ({ id: item.id, ...item.values, author: item.author })).toSorted((a, b) => a.from.localeCompare(b.from));
    const first = permissions[0]?.from || today;
    const from = requestedFrom || (first > today ? first : today);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !Number.isFinite(Date.parse(from + 'T12:00:00Z')) || new Date(from + 'T12:00:00Z').toISOString().slice(0, 10) !== from || from < today) fail(400, 'Choose a start date from today.');
    const through = addDays(from, 27), slots = [];
    const calendar = { ...snapshot.outpatient, staffEntries: snapshot.teamwork || [] };
    if (permissions.length) {
      // Occupied dialysis slots from other charts are used for conflict checks only.
      const booked = db.prepare("SELECT data FROM appointments WHERE ehr_text(data,'$.status')='Booked'").all();
      calendar.appointments = booked.map(row => JSON.parse(row.data));
    }
    const held = permissions.length && reservations.dialysisHolds();
    for (let offset = 0; permissions.length && offset < 28; offset++) {
      const date = addDays(from, offset);
      for (const template of calendar.templates.filter(item => item.clinic === 'Dialysis')) {
        for (const slot of templateSlots(template, date)) {
          if (held(slot) || Date.parse(slot.start) <= Date.parse(getDemoNow()) || dialysisBookingProblem(record, calendar.appointments, slot.start)) continue;
          try { checkBooking({ patientId: record.patient.id, templateId: template.id, start: slot.start, visitType: 'Procedure', priority: 'Routine', reason: 'Haemodialysis session' }, { user: services.vdr, records: [record], calendar, referrals: snapshot.referrals, now: getDemoNow() }); }
          catch { continue; }
          slots.push({ templateId: template.id, start: slot.start, end: slot.end, room: slot.room });
        }
      }
    }
    return { permissions, from, through, slots: slots.toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start)) };
  }
  const portalToken = req => (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('ehr_portal='))?.slice('ehr_portal='.length);
  const portalLifetime = 3600 * 1000, portalIdle = 15 * 60000;
  const portalHash = value => createHash('sha256').update(value).digest('hex');
  const portalSessionInfo = (hash, expiresAt, seen) => ({ sessionId: hash.slice(0, 16), expiresAt, idleExpiresAt: Math.min(expiresAt, seen + portalIdle), serverNow: Date.now() });
  function portalSessionOf(req, context, touch) {
    const token = portalToken(req);
    if (!/^[a-f0-9]{64}$/.test(token || '')) return null;
    const hash = portalHash(token), row = portalSession.get(hash);
    if (!row) return null;
    const now = Date.now(), seen = row.last_seen ?? row.expires_at - portalLifetime;
    context.sessionId = hash.slice(0, 16);
    if (row.expires_at <= now || seen + portalIdle <= now) {
      deletePortalSession.run(hash);
      event('portal.expired', context, { patientId: row.patient_id });
      return null;
    }
    const expected = req.headers['x-ehis-session'];
    if (expected !== undefined && expected !== context.sessionId) fail(409, 'The signed-in account changed. Reload this page.', { code: 'session_changed' });
    if (touch) touchPortalSession.run(now, hash);
    return { patientId: row.patient_id, ...portalSessionInfo(hash, row.expires_at, touch ? now : seen) };
  }
  function startPortalSession(req, res, patientId, context, method) {
    const previous = portalToken(req);
    if (/^[a-f0-9]{64}$/.test(previous || '')) deletePortalSession.run(portalHash(previous));
    const token = randomBytes(32).toString('hex'), hash = portalHash(token);
    const now = Date.now(), expiresAt = now + portalLifetime;
    insertPortalSession.run(hash, patientId, expiresAt, now);
    context.sessionId = hash.slice(0, 16);
    res.setHeader('Set-Cookie', `ehr_portal=${token}; Path=/api/ehr/portal; Max-Age=3600; HttpOnly; SameSite=Strict${context.secure ? '; Secure' : ''}`);
    event('portal.signin', context, { patientId, method });
    return { ...portalView(patientId), ...portalSessionInfo(hash, expiresAt, now) };
  }
  // Failed portal sign-ins lock the address: a personal code is not a secret, so guessing must be slow and visible.
  const portalAccount = context => `portal@${context.ip}`;
  // Only unknown codes count towards the lock: a failed phone confirmation consumes its single-use challenge instead.
  const refusePortal = (context, reason, message) => { event(reason === 'unknown personal code' ? 'signin.failed' : 'portal.confirmation.failed', context, { account: portalAccount(context), reason }); fail(401, message); };
  // The local phone stand-in has the same explicit confirmation step as staff sign-in.
  const portalChallenges = new Map();
  function portalIdentitySignIn(req, res, body, context, method) {
    fields(body, method === 'id-card' ? ['personalCode'] : ['personalCode', 'phone', 'challengeId', 'verificationCode', 'confirmed']);
    const personalCode = typeof body.personalCode === 'string' ? body.personalCode.trim() : '';
    if (!/^[0-9]{11}$/.test(personalCode)) fail(400, 'Enter an 11-digit personal code.');
    const candidate = byCode(personalCode);
    const record = candidate?.patient.unknown ? undefined : candidate;
    if (!record) refusePortal(context, 'unknown personal code', 'No demo patient has this personal identification code.');
    if (method === 'id-card') return startPortalSession(req, res, record.patient.id, context, method);
    const phone = method === 'mobile-id' && typeof body.phone === 'string' ? body.phone.trim() : '';
    if (body.challengeId === undefined) {
      if (method === 'mobile-id' && !/^\+[0-9]{7,15}$/.test(phone)) fail(400, 'Enter a phone number with country code.');
      for (const [id, challenge] of portalChallenges) if (challenge.expires <= Date.now()) portalChallenges.delete(id);
      const challengeId = randomBytes(24).toString('hex'), verificationCode = String(randomBytes(2).readUInt16BE() % 10000).padStart(4, '0'), expires = Date.now() + 120000;
      portalChallenges.set(challengeId, { patientId: record.patient.id, method, phone, ip: context.ip, verificationCode, expires });
      return { demo: true, challengeId, verificationCode, expiresAt: new Date(expires).toISOString() };
    }
    const challenge = portalChallenges.get(body.challengeId);
    portalChallenges.delete(body.challengeId);
    if (!challenge || challenge.patientId !== record.patient.id || challenge.method !== method || challenge.phone !== phone || challenge.ip !== context.ip || challenge.expires <= Date.now() || body.confirmed !== true || body.verificationCode !== challenge.verificationCode) refusePortal(context, 'invalid phone confirmation', 'The demo phone confirmation is invalid or expired. Start again.');
    return startPortalSession(req, res, record.patient.id, context, method);
  }
  function recordMeasurement(patientId, type, values, at, source = 'manual') {
    const flagged = measurementFlag(type, values);
    const summary = measurementText(type, values) + (source === 'demoCGM' ? ' · CGM (demo)' : '') + (flagged ? ' · outside the target range' : '');
    return rowChange({ id: id('HOM', 'home-measurement'), kind: 'measurement', patientId, type: type.id, source, values, flagged, summary, at }, null, 'measurement.recorded');
  }
  // `by` is the signed-in parent or proxy when they write to a linked person's record (V2); otherwise the patient writes.
  function portalWrite(context, patientId, action, by = patientId) {
    db.exec('BEGIN');
    try {
      db.prepare('SELECT pg_advisory_xact_lock(hashtext(?),hashtext(?))').get(db.schema, 'clinical');
      const record = workspace([patientId]).records.find(item => item.patient.id === patientId), author = by === patientId ? record : workspace([by]).records.find(item => item.patient.id === by), actor = { id: `portal:${by}`, name: `${author.patient.name} (patient portal)` };
      const changes = [action(record, actor)].flat();
      for (const entry of changes) audit(entry, 'portal', actor, context);
      if (changes.some(entry => entry.action.startsWith('reservation.'))) reservations.reconcile();
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  async function portal(req, res, route, context) {
    const identityMethod = route.match(/^\/portal\/session\/(smart-id|mobile-id|id-card)$/)?.[1];
    // Every portal sign-in here is a stand-in (personal code, demo card, demo phone): production waits for national authentication.
    if (req.method === 'POST' && (identityMethod || route === '/portal/session')) {
      if (!demoSignIn()) fail(404, 'This sign-in method is not available here.');
      if (locked(portalAccount(context), context.ip)) fail(429, 'Too many failed sign-ins. Try again in 15 minutes.');
    }
    if (req.method === 'POST' && identityMethod) {
      send(res, 200, portalIdentitySignIn(req, res, await readJson(req), context, identityMethod)); return true;
    }
    if (req.method === 'POST' && route === '/portal/session') {
      const body = await readJson(req);
      fields(body, ['personalCode']);
      const candidate = byCode(body.personalCode);
      const record = candidate?.patient.unknown ? undefined : candidate;
      if (!record) refusePortal(context, 'unknown personal code', 'No demo patient has this personal identification code.');
      send(res, 200, startPortalSession(req, res, record.patient.id, context, 'personal-code')); return true;
    }
    const body = req.method === 'POST' ? await readJson(req) : null;
    const activity = req.method === 'POST' && route === '/portal/session/activity';
    if (activity) {
      fields(body, []);
      if (!req.headers['x-ehis-session']) fail(400, 'The session label is required.');
    }
    const { patientId, ...timing } = portalSessionOf(req, context, req.method === 'POST' && route !== '/portal/logout') || {};
    if ((req.method === 'GET' && route === '/portal/session/status') || activity) {
      if (!patientId && activity) fail(401, 'Sign in to the patient portal.');
      send(res, 200, { ...(patientId ? { authenticated: true, ...timing } : { authenticated: false }), defaultLanguage: defaultLanguage() });
      return true;
    }
    if (!patientId) fail(401, 'Sign in to the patient portal.');
    // A child's view is read-only; the parent link is checked on every request and each view is logged in the child's access log.
    const childRoute = route.match(/^\/portal\/children\/([^/]+)$/);
    const linkedChild = childId => childrenOf(patientId).find(item => item.id === childId) || fail(403, 'You can only view the information of your own child under 18 or of a person who named you as their portal proxy.');
    const childView = childId => {
      const linked = linkedChild(childId), parent = workspace([patientId]).records.find(item => item.patient.id === patientId).patient;
      disclose(childId, { id: `portal:${patientId}`, name: `${parent.name} (patient portal)`, role: linked.proxy ? 'proxy' : 'parent' }, 'portal');
      return { ...portalView(childId), child: true, childId, children: childrenOf(patientId), ...timing };
    };
    if (req.method === 'GET' && childRoute) { send(res, 200, childView(childRoute[1])); return true; }
    // V2: a parent or proxy may also message the linked person's care team; nothing else in a child's view is writable.
    const childMessages = req.method === 'POST' && route.match(/^\/portal\/children\/([^/]+)\/messages$/)?.[1];
    if (childMessages) linkedChild(childMessages);
    const availability = route.match(/^\/portal\/appointments\/([^/]+)\/slots$/);
    if (req.method === 'GET' && availability) {
      send(res, 200, reservations.slots(patientId, availability[1], new URL(req.url, 'http://localhost').searchParams.get('from')));
      return true;
    }
    if (req.method === 'GET' && route === '/portal/me') { send(res, 200, { ...portalView(patientId, new URL(req.url, 'http://localhost').searchParams.get('dialysisFrom') || undefined), ...timing }); return true; }
    if (req.method !== 'POST') fail(405, 'This API supports GET, POST, and PUT on its defined endpoints.');
    if (route === '/portal/logout') {
      fields(body, []);
      deletePortalSession.run(portalHash(portalToken(req)));
      event('portal.signout', context, { patientId });
      res.setHeader('Set-Cookie', 'ehr_portal=; Path=/api/ehr/portal; Max-Age=0; HttpOnly; SameSite=Strict');
      send(res, 200, { signedOut: true }); return true;
    }
    if (route === '/portal/privacy-requests') {
      fields(body, ['kind', 'details']);
      if (typeof body.kind !== 'string' || !Object.hasOwn(privacyRequestTypes, body.kind)) fail(400, 'Choose a request type.');
      const details = body.details === undefined || body.details === '' ? null : text(body.details, 'Details', 500, true);
      portalWrite(context, patientId, () => {
        const requestId = randomBytes(12).toString('hex'), requested = currentTime();
        const result = db.prepare('INSERT INTO privacy_requests(id,patient_id,kind,requested,details) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING').run(requestId, patientId, body.kind, requested, details);
        if (!result.changes) fail(409, 'This request is already open.');
        return change('privacy.requested', 'privacyRequest', requestId, patientId, null, { kind: body.kind, requested, ...(details ? { details } : {}) });
      });
    } else if (route === '/portal/consents') {
      fields(body, ['consents']);
      if (!body.consents || typeof body.consents !== 'object' || Object.keys(body.consents).some(key => !consentTypes.some(item => item.id === key)) || Object.values(body.consents).some(value => typeof value !== 'boolean')) fail(400, 'Choose yes or no for each consent.');
      portalWrite(context, patientId, (record, actor) => { const before = rowsOf('consents', patientId)[0] || null; return rowChange({ id: `consents:${patientId}`, kind: 'consents', patientId, values: { ...defaultConsents, ...before?.values, ...body.consents }, at: currentTime(), by: actor.name }, before, 'consents.updated'); });
    } else if (route === '/portal/dialysis-bookings') {
      fields(body, ['templateId', 'start']);
      portalWrite(context, patientId, (record, actor) => {
        const snapshot = currentSnapshot([patientId]), calendar = snapshot.outpatient;
        if (!calendar.templates.some(item => item.id === body.templateId && item.clinic === 'Dialysis')) fail(400, 'Choose a dialysis calendar.');
        if (typeof body.start !== 'string' || !Number.isFinite(Date.parse(body.start)) || Date.parse(body.start) <= Date.parse(currentTime())) fail(400, 'Choose a future dialysis session.');
        const template = calendar.templates.find(item => item.id === body.templateId);
        if (reservations.dialysisHolds()({ ...template, start: body.start })) fail(409, 'This time is no longer available.');
        const problem = dialysisBookingProblem(record, calendar.appointments, body.start);
        if (problem) fail(409, problem);
        const changes = post('/appointments', { patientId, templateId: body.templateId, start: body.start, visitType: 'Procedure', priority: 'Routine', reason: 'Haemodialysis session', confirmWarnings: true }, 'clinician', services.vdr);
        const message = { id: id('MSG', 'interface-message'), direction: 'in', system: 'vdr', exchange: 'inbound', label: 'Dialysis appointment booked by the patient', patientId, encounterId: null, at: currentTime(), by: actor.name, byId: actor.id, status: 'Processed', reason: null, warning: null, request: json({ action: 'book-dialysis', ...body }), response: json({ status: 'OK' }), envelope: null };
        saveMessage.run(message.id, JSON.stringify(message));
        return [changes, change('interface.processed', 'interfaceMessage', message.id, patientId, null, summary(message))].flat();
      });
    } else if (route === '/portal/messages' || childMessages) {
      fields(body, ['text', 'toId']);
      const subject = childMessages || patientId;
      // A message may name one clinician of the patient's care team; it then also reaches that person's notifications.
      const to = body.toId === undefined || body.toId === '' ? null : portalView(subject).careTeam.find(person => person.id === body.toId);
      if (to === undefined) fail(400, 'Choose a clinician of your care team.');
      portalWrite(context, subject, (record, actor) => { const row = { id: id('PMS', 'portal-message'), kind: 'portalMessage', patientId: subject, from: 'patient', author: actor.name, text: text(body.text, 'Message', 2000, true), ...(to ? { toId: to.id, to: to.name } : {}), at: currentTime() }; if (to) notice(to.id, 'A patient sent you a message in the portal', row.id); return rowChange(row, null, 'portalMessage.sent'); }, patientId);
      if (childMessages) { send(res, 200, childView(childMessages)); return true; }
    } else if (route === '/portal/measurements/demo-cgm') {
      fields(body, []);
      // Fictional sensor only. Repeating a sync fills missing five-minute samples without replacing manual readings.
      portalWrite(context, patientId, () => {
        const glucose = selfMeasurements.find(item => item.id === 'glucose');
        const existing = new Set(rowsOf('measurement', patientId).filter(row => row.source === 'demoCGM').map(row => row.at));
        const step = 5 * 60000, last = Math.floor(Date.parse(getDemoNow()) / step);
        const changes = [];
        for (let slot = last - 11; slot <= last; slot++) {
          const at = new Date(slot * step).toISOString();
          if (existing.has(at)) continue;
          const value = Math.round(65 + 14 * Math.sin(slot / 4) + 3 * Math.cos(slot)) / 10;
          changes.push(recordMeasurement(patientId, glucose, { glucose: value }, at, 'demoCGM'));
        }
        return changes;
      });
    } else if (route === '/portal/measurements') {
      fields(body, ['type', 'values', 'at']);
      const type = selfMeasurements.find(item => item.id === body.type);
      // A reading taken earlier keeps its own time: up to 30 days back, never in the future.
      const at = body.at === undefined || body.at === null ? currentTime() : body.at;
      if (typeof at !== 'string' || !Number.isFinite(Date.parse(at)) || Date.parse(at) > Date.parse(currentTime()) + 60000 || Date.parse(at) < Date.parse(currentTime()) - 30 * 86400000) fail(400, 'Enter when it was measured: within the last 30 days, not in the future.');
      if (!type) fail(400, 'Choose a measurement.');
      if (!body.values || typeof body.values !== 'object' || Object.keys(body.values).length !== type.fields.length) fail(400, 'Enter every value of the measurement.');
      const values = Object.fromEntries(type.fields.map(([key, min, max]) => [key, number(body.values[key], min, max, `Enter a value from ${min} to ${max}.`)]));
      if (type.id === 'bloodPressure' && values.systolic <= values.diastolic) fail(400, 'Systolic pressure must be higher than diastolic.');
      portalWrite(context, patientId, record => {
        if (type.id === 'pdExchange' && !receivingPD(record)) fail(409, 'Peritoneal dialysis is not active.');
        return recordMeasurement(patientId, type, values, new Date(at).toISOString());
      });
    } else if (route.match(/^\/portal\/questionnaires\/([^/]+)$/)) {
      fields(body, ['answers']);
      const row = rowsOf('questionnaire', patientId).find(item => item.id === route.split('/').at(-1));
      if (!row) fail(404, 'The questionnaire was not found.');
      if (row.status !== 'Assigned') fail(409, 'This questionnaire is already completed.');
      const questionnaire = questionnaires.find(item => item.id === row.questionnaireId);
      if (!Array.isArray(body.answers) || body.answers.length !== questionnaire.items.length || body.answers.some(value => !Number.isInteger(value) || value < 0 || value >= questionnaire.options.length)) fail(400, 'Answer every question.');
      portalWrite(context, patientId, () => rowChange({ ...row, status: 'Completed', answers: body.answers, ...questionnaireScore(questionnaire, body.answers), completedAt: currentTime() }, row, 'questionnaire.completed'));
    } else {
      const match = route.match(/^\/portal\/appointments\/([^/]+)\/(confirm|cancel|move|request|withdraw|report|accept)$/);
      if (!match) fail(404, 'The requested demo API endpoint was not found.');
      const [, bookingId, action] = match;
      portalWrite(context, patientId, (record, actor) => {
        let changes;
        if (action === 'confirm') {
          fields(body, ['expectedVersion']);
          const appointment = workspace([patientId]).outpatient.appointments.find(item => item.id === bookingId && item.patientId === patientId);
          if (!appointment) fail(404, 'The appointment was not found.');
          if (appointment.status !== 'Booked' || Date.parse(appointment.start) <= Date.parse(getDemoNow())) fail(409, 'Only upcoming booked appointments can be confirmed or cancelled.');
          if (body.expectedVersion !== appointment.version) fail(409, 'This appointment changed in another session. Review its current status.', { code: 'version_conflict' });
          if (rowsOf('confirmation', patientId).some(item => confirms(item, appointment))) fail(409, 'This appointment is already confirmed.');
          changes = rowChange({ id: id('CNF', 'appointment-confirmation'), kind: 'confirmation', patientId, appointmentId: appointment.id, appointmentVersion: appointment.version, at: currentTime() }, null, 'appointment.confirmed');
        } else changes = reservations.act(patientId, bookingId, action, body, actor);
        const label = { confirm: 'Appointment confirmed by the patient', cancel: 'Appointment cancelled by the patient', move: 'Appointment moved', accept: 'Appointment moved' }[action];
        if (!label) return changes;
        const message = { id: id('MSG', 'interface-message'), direction: 'in', system: 'vdr', exchange: 'inbound', label, patientId, encounterId: null, at: currentTime(), by: actor.name, byId: actor.id, status: 'Processed', reason: null, warning: null, request: json({ appointmentId: bookingId, action }), response: json({ status: 'OK' }), envelope: null };
        saveMessage.run(message.id, JSON.stringify(message));
        return [changes, change('interface.processed', 'interfaceMessage', message.id, patientId, null, summary(message))].flat();
      });
    }
    send(res, 200, { ...portalView(patientId), ...timing }); return true;
  }

  // GET routes and the patient portal; returns true when the request was handled.
  async function handle(req, res, route, url, user, context) {
    if (route.startsWith('/portal/')) return portal(req, res, route, context);
    if (req.method !== 'GET') return false;
    const staff = () => { if (!user) fail(401, 'Open the demo workspace to start a local session.'); if (!workspacesFor(user).length) fail(403, 'Your staff role cannot use this workspace.'); };
    // Exports follow the chart's care relationship (r1-security): charts the person may not read are left out or refused.
    const readable = snapshot => { const can = readableBy(user, snapshot), known = new Map(snapshot.records.map(record => [record.patient.id, record])); return patientId => !known.has(patientId) || can(known.get(patientId)); };
    const mayRead = patientId => { if (!readable(workspace([patientId]))(patientId)) fail(403, 'Open this patient’s chart with a reason for access first.'); };
    if (route === '/fhir' || route.startsWith('/fhir/')) {
      staff();
      const path = route.slice('/fhir'.length), query = url.searchParams;
      const [type, resource] = path.split('/').filter(Boolean);
      const patient = (query.get('patient') || query.get('subject') || '').replace(/^Patient\//, '');
      const identifier = query.get('identifier')?.split('|').at(-1);
      const owner = type === 'Patient' ? resource || patient || query.get('_id') : !resource && patient;
      // An unfiltered Bundle can span batches. Only the response resources
      // survive each iteration, and a single-resource read stops at its match.
      let pages;
      if (type === 'metadata' || (!resource && type !== 'Patient' && !patient)) pages = [[]];
      else if (owner) pages = [[owner]];
      else if (!resource && type === 'Patient' && identifier) pages = [[identifier, byCode(identifier)?.patient.id].filter(Boolean)];
      else pages = patientBatches();
      let result;
      const time = new Date().toISOString();
      for (const ids of pages) {
        const part = db.forPatients(ids, () => {
          const snapshot = scopeNotes(workspace(ids), user), can = readable(snapshot);
          return fhirRead(path, query, { disclose: id => disclose(id, user, 'fhir'), records: snapshot.records.filter(record => can(record.patient.id)),
            labResults: labPayload().labResults, attachments: attachments().filter(item => can(item.patientId)), time });
        });
        if (resource || part.body.resourceType !== 'Bundle') {
          result = part;
          if (part.status !== 404 || !resource) break;
        } else if (!result) result = part;
        else {
          result.body.entry.push(...part.body.entry);
          result.body.total += part.body.total;
        }
      }
      res.writeHead(result.status, { 'Content-Type': 'application/fhir+json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(result.body, null, 2)); return true;
    }
    let match = route.match(/^\/discharge-documents\/([^/]+)\/cda$/);
    if (match) {
      staff();
      const owner = db.prepare("SELECT ehr_text(data,'$.patientId') AS id FROM discharge_documents WHERE id=?").get(match[1]);
      const record = scopeNotes(workspace(owner ? [owner.id] : patientRecords.map(r => r.patient.id)), user).records.find(item => (item.dischargeDocuments || []).some(doc => doc.id === match[1]));
      const doc = record?.dischargeDocuments.find(item => item.id === match[1]);
      if (!doc || doc.external || doc.status !== 'Signed' || doc.kind !== 'epicrisis') fail(404, 'Only signed discharge summaries written here can be exported.');
      mayRead(record.patient.id);
      disclose(record.patient.id, user, 'cda');
      res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Content-Disposition': `attachment; filename="${doc.id}.cda.xml"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(cdaDocument(record, doc)); return true;
    }
    match = route.match(/^\/attachments\/([^/]+)\/content$/);
    if (match) {
      staff();
      const item = attachmentOf(match[1]);
      mayRead(item.patientId);
      const file = readFile.get(item.id);
      disclose(item.patientId, user, 'attachment');
      res.writeHead(200, { 'Content-Type': item.mime, 'Content-Length': file.bytes.length, 'Content-Disposition': `attachment; filename="${item.fileName.replace(/[^\w.-]/g, '_')}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox; frame-ancestors 'none'" });
      res.end(Buffer.from(file.bytes)); return true;
    }
    match = route.match(/^\/patients\/([^/]+)\/exchange-diagnostics$/);
    if (match) {
      staff();
      if (!canReadExchangeDiagnostics(user)) fail(403, 'Only authorised administrators can view exchange diagnostics.');
      const patientId = match[1], snapshot = workspace([patientId]);
      const record = snapshot.records.find(row => row.patient.id === patientId);
      if (!record) fail(404, 'The patient was not found.');
      if (!readable(snapshot)(patientId)) fail(403, 'Open this patient’s chart with a reason for access first.');
      // Older exchanges sometimes have a link only on the filed row.
      const linked = new Map();
      for (const row of rows()) {
        if (row.patientId !== patientId || !row.messageId) continue;
        if (!linked.has(row.messageId)) linked.set(row.messageId, []);
        linked.get(row.messageId).push({ id: row.id, kind: row.kind });
      }
      if (record.patient.declarations?.messageId) linked.set(record.patient.declarations.messageId, [{ id: patientId + '-declarations', kind: 'declarations' }]);
      const history = patientMessages.all(patientId).map(row => JSON.parse(row.data))
        .filter(item => !item.patientIds?.length)
        .map(item => ({ ...summary(item), records: item.records ?? linked.get(item.id) ?? [], processingMs: item.processingMs ?? null }));
      disclose(patientId, user, 'interface');
      const stored = config();
      send(res, 200, { messages: history, systems: interfaceSystems.map(({ id }) => ({ id, mode: systemConfig(id, stored).mode })) });
      return true;
    }
    match = route.match(/^\/interface-messages\/([^/]+)$/);
    if (match) {
      staff();
      if (hasRestrictedDataAccess(user)) fail(403, 'Your role cannot read raw interface messages with restricted patient fields or note types.');
      const message = JSON.parse(messageById.get(match[1])?.data || 'null');
      if (!message) fail(404, 'The message was not found.');
      if (message.exchange === 'kitchen-meals') {
        const wardId = departments.flatMap(department => department.wards).find(ward => ward.label === message.input?.ward)?.id;
        if (!canReadWard(user, wardId)) fail(403, 'Your ward assignment does not allow this meal list.');
        if (!Array.isArray(message.patientIds)) fail(403, 'This older meal list has no patient access scope. Send a new list.');
        const snapshot = workspace(message.patientIds), can = readable(snapshot);
        if (message.patientIds.some(id => !snapshot.records.some(record => record.patient.id === id) || !can(id))) fail(403, 'Open this patient’s chart with a reason for access first.');
      }
      const patients = new Set([message.patientId, ...(message.patientIds || [])].filter(Boolean));
      for (const id of patients) mayRead(id);
      for (const id of patients) disclose(id, user, 'interface');
      if (url.searchParams.get('download') === '1') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="${message.id}.txt"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        res.end(`${message.request}\n\n--- response ---\n${message.response}\n`); return true;
      }
      const { records, processingMs, ...detail } = message;
      send(res, 200, canReadExchangeDiagnostics(user) ? { ...detail, processingMs } : detail); return true;
    }
    // Study dataset extract for a registry or REDCap import: administrators choose the variables; charts they may not read are left out.
    if (route === '/interop/dataset') {
      staff();
      if (!isAdmin(user)) fail(403, 'Only administrators extract study datasets.');
      const studyId = url.searchParams.get('study'), ids = (url.searchParams.get('fields') || '').split(',').filter(Boolean);
      const enrolled = db.prepare(`SELECT DISTINCT ehr_text(data,'$.patientId') AS id FROM specialty_records
        WHERE ehr_text(data,'$.kind')='studyEnrolment' AND ehr_text(data,'$.values.studyId')=?`).all(studyId);
      const cohort = [...new Set([...patientRecords.map(r => r.patient.id), ...enrolled.map(row => row.id)])];
      const snapshot = scopeNotes(workspace(cohort), user), can = readable(snapshot);
      if (!studies.some(item => item.id === studyId)) fail(400, 'Choose a listed study.');
      if (!ids.length || new Set(ids).size !== ids.length || ids.some(id => !datasetVariables(snapshot.admin.config).some(item => item.id === id))) fail(400, 'Choose the variables to extract.');
      const participants = snapshot.records.filter(record => can(record.patient.id) && researchAllowed(record.patient.id)
        && ['Enrolled', 'Completed'].includes(record.specialties?.filter(item => item.kind === 'studyEnrolment' && item.values.studyId === studyId).at(-1)?.status));
      for (const record of participants) disclose(record.patient.id, user, 'research', studyId);
      const table = datasetRows(participants, studyId, ids, { config: snapshot.admin.config, formValues: snapshot.admin.formValues, labResults: db.forPatients(cohort, labResultRows) });
      audit(change('dataset.extracted', 'dataset', studyId, 'admin', null, { studyId, variables: ids, subjects: table.length - 1 }), 'clinician', user, context);
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${studyId}-dataset-${tallinnDate(getDemoNow())}.csv"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(csvText(table)); return true;
    }
    match = route.match(/^\/patients\/([^/]+)\/hl7$/);
    if (match) {
      staff();
      const snapshot = scopeNotes(workspace([match[1]]), user), record = snapshot.records.find(item => item.patient.id === match[1]);
      if (!record) fail(404, 'The patient was not found.');
      mayRead(record.patient.id);
      disclose(record.patient.id, user, 'hl7');
      send(res, 200, { messages: db.forPatients([record.patient.id], () => generated(record, snapshot, labResultRows())) }); return true;
    }
    return false;
  }

  const reset = () => {
    db.exec('DELETE FROM privacy_requests; DELETE FROM interface_messages; DELETE FROM interop_rows; DELETE FROM attachments; DELETE FROM attachment_files; DELETE FROM portal_sessions;');
    portalChallenges.clear();
  };
  // A clinician's booking, move or cancellation is reported to the national digital registration (demo VDR).
  function vdrNotice(appointment, label, user) {
    const message = { id: id('MSG', 'interface-message'), direction: 'out', system: 'vdr', exchange: 'appointment', label, patientId: appointment.patientId, encounterId: null, at: currentTime(), by: user.name, byId: user.id, status: 'Accepted', reason: null, warning: null, input: {},
      request: json({ appointmentId: appointment.id, status: appointment.status, start: appointment.start, end: appointment.end, clinic: appointment.clinic, room: appointment.room }), response: json({ status: 'OK' }), envelope: null };
    saveMessage.run(message.id, JSON.stringify(message));
    return change('interface.accepted', 'interfaceMessage', message.id, appointment.patientId, null, summary(message));
  }

  function labResultReleased(result, user, snapshot) {
    if (!ruleOn('lab:released') || !researchAllowed(result.patientId)) return [];
    const record = snapshot.records.find(record => record.patient.id === result.patientId);
    return exchange('registry-lab', { resultId: result.id }, { record, user, snapshot, automatic: true, clientRef: `lab-result:${result.id}:${result.version}` });
  }
  // Theatre material: a sterile kit batch is looked up in the sterile supply system and logged like any exchange.
  // Switched off or no answer: nothing is filled in and the kit is recorded as entered.
  function sterileKit(lot, itemId, record, user, snapshot) {
    if (systemConfig('cssd').mode === 'Off') return { changes: [], kit: null };
    const changes = exchange('cssd-kit', { lot, itemId }, { record, user, snapshot, automatic: true });
    return { changes, kit: changes[0].after.status === 'Accepted' ? sterileKits[lot] : null };
  }
  return { reconcile: reservations.reconcile, mutate, applyTo, payload, handle, reset, generated, vdrNotice, referralReply, labResultReleased, sterileKit, processingAllowed };
}
