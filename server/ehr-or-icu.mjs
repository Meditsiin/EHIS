// W10 Operating room and intensive care: catalogues, surgery requests and the operation plan, the shared case record
// (assessment, timestamps, checklists, anaesthesia, operation note, materials, recovery) and ICU entries.
import { getDemoNow, tallinnTimeToISO, tallinnDate, tallinnMinute } from '../ehr/model.js';
import { readScan } from '../ehr/barcode.js';
import { canAdmit, activeEncounter } from '../ehr/adt.js';
import { getWardBeds, wardIdOf } from '../ehr/wards.js';
import { careTeamFor } from '../ehr/care-teams.js';
import { isNurse } from '../ehr/permissions.js';
import {
  catalogues, seedConfig, seedOperations, blankCase, premedicationAllergies, checkCatalogue, checkFields, draftRequest, draftPlan, checkConfirm, draftAssessment, assessmentPrefill, recoveryBeds, returnCases,
  canRequestSurgery, isAnaesthetist, canManageTheatres, canDocumentTheatre, openStatuses, closedAdmission, bookingOnly, timestampEvents, eventTime, deviceParameters, defaultParameters, recoveryParameters,
  drugUnits, deviceSamples, mergeSamples, sampleSource, preopFields, canPerformOutside, readinessGaps, consentGivers, consentMethods, consentItems, onCallAnaesthetists, phaseOf, phaseLabels, needsAnaesthetist, premedicationItems, independentActions, operationCodes, operationDescription, importWindow, pumpEntries, currentForm, anaesthesiaMissing, servicesFor, draftMaterial, draftCount, countPhases, countDiscrepancies, autoSamples, checkTiss, checkActivity, monitorSets, pumpReadings, isIntensiveCare, monitorDevices,
} from '../ehr/or-icu.js';

const overlay = (seed, saved) => [...seed.map(item => saved.find(row => row.id === item.id) || item), ...saved.filter(row => !seed.some(item => item.id === row.id))];
const documenting = ['Scheduled', 'In progress', 'Completed'];
// Task and message text is plain: Tallinn wall-clock time, not a UTC instant.
const clock = iso => iso ? tallinnMinute(iso).replace('T', ' ') : '–';
import { isProcedure } from '../ehr/procedure-codes.js';
import { canScore } from './ehr-patient-case.mjs';
import { findIcd10 } from '../ehr/icd10.js';
// Who may take each case action, in which statuses, and with which fields.
const actions = {
  protocol: { fields: ['punctureSite', 'lesions', 'contrastMl', 'fluoroscopyDose', 'complications'], can: canRequestSurgery, statuses: documenting },
  'implant-instructions': { fields: ['serial', 'instructions', 'diagnosisCode'], can: canRequestSurgery, statuses: documenting },
  sterilise: { fields: ['itemId', 'lot', 'destination', 'note'], can: canDocumentTheatre, statuses: documenting },
  specimens: { fields: ['specimens'], can: canDocumentTheatre, statuses: documenting },
  'specimen-transfer': { fields: ['container', 'time'], can: canDocumentTheatre, statuses: documenting },
  'specimen-remove': { fields: ['container'], can: canDocumentTheatre, statuses: documenting },
  'specimen-correct': { fields: ['container', 'specimen', 'reason'], can: canDocumentTheatre, statuses: documenting },
  'post-care': { fields: ['nurseId', 'bedRestHours', 'punctureChecks', 'antithrombotic'], can: canRequestSurgery, statuses: documenting },
  readmit: { fields: ['encounterId'], can: canRequestSurgery, statuses: openStatuses },
  plan: { fields: ['theatreId', 'start', 'surgeonId', 'assistantIds', 'anaesthetistId', 'nurseId', 'nurseName', 'equipmentIds', 'reason', 'minutes'], can: canDocumentTheatre, statuses: openStatuses },
  prepare: { fields: ['itemId', 'done', 'time', 'na', 'givenBy', 'method', 'interpreter'], can: canDocumentTheatre, statuses: [...openStatuses, 'In progress'] },
  // SIM17: an emergency assessment may be written after the surgeon completes, until the anaesthesia case is completed.
  assess: { fields: ['asa', 'airway', 'plannedForm', 'plannedBlock', 'risks', 'recommendations', 'fields', 'sign', ...preopFields], can: canAdmit, statuses: [...openStatuses, 'In progress', 'Completed'] },
  // An emergency confirmed before the anaesthetist saw it can still be approved in the plan.
  approve: { fields: [], can: isAnaesthetist, statuses: ['Requested', 'Scheduled'] },
  confirm: { fields: ['override'], can: canDocumentTheatre, statuses: ['Requested', 'Approved'] },
  cancel: { fields: ['reasonId', 'reason'], can: canRequestSurgery, statuses: openStatuses },
  premedicate: { fields: ['setId', 'items'], can: canAdmit, statuses: openStatuses },
  // The ward records "Patient ready in ward" before the plan is confirmed; the rest needs a confirmed case.
  event: { fields: ['key', 'time', 'destination', 'wardBed', 'returnOperationId'], can: canDocumentTheatre, statuses: ['Requested', 'Approved', ...documenting] },
  'event-correct': { fields: ['key', 'time', 'reason'], can: canDocumentTheatre, statuses: documenting },
  checklist: { fields: ['checklistId', 'item', 'done', 'time'], can: canDocumentTheatre, statuses: documenting },
  counts: { fields: ['phase', 'swabs', 'needles', 'instruments', 'explanation'], can: canDocumentTheatre, statuses: documenting },
  form: { fields: ['formId', 'time'], can: canDocumentTheatre, statuses: documenting },
  parameters: { fields: ['parameters'], can: canDocumentTheatre, statuses: documenting },
  drug: { fields: ['drug', 'dose', 'unit', 'time'], can: canDocumentTheatre, statuses: documenting },
  sample: { fields: ['phase', 'time', 'values'], can: canDocumentTheatre, statuses: documenting },
  import: { fields: ['device', 'phase'], can: canDocumentTheatre, statuses: documenting },
  critical: { fields: ['eventId', 'note', 'time'], can: canDocumentTheatre, statuses: documenting },
  'complete-anaesthesia': { fields: [], can: canDocumentTheatre, statuses: documenting },
  note: { fields: ['primary', 'secondary', 'description', 'fields', 'sign'], can: canAdmit, statuses: documenting },
  // SIM17: a further surgeon's own note in a combined operation (e.g. the orthopaedic fixation after a splenectomy).
  'surgeon-note': { fields: ['primary', 'secondary', 'description', 'sign'], can: canAdmit, statuses: documenting },
  material: { fields: ['source', 'barcode', 'itemId', 'label', 'quantity', 'lot', 'serial', 'expiry', 'size', 'noTraceReason'], can: canDocumentTheatre, statuses: documenting },
  complete: { fields: ['override'], can: canAdmit, statuses: ['In progress'] },
};
// SIM14 2O20: an operation under way is "In progress", not a pending result; once the patient has left the room it is done.
const chartStatus = op => op.status === 'In progress' ? (eventTime(op, 'out-room') ? 'Done' : 'In progress') : { Requested: 'Ordered', Approved: 'Ordered', Scheduled: 'Ordered', Completed: 'Done', Cancelled: 'Cancelled' }[op.status];

export function createOrIcu(db, { saveTask, theatreBedFilter, fail, fields, text, change, currentTime, nextId, roleRequired, saveDetail, people, post, sterileKit, profileFor = () => [] }) {
  db.exec(`CREATE TABLE IF NOT EXISTS or_config (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS operations (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS icu_entries (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);`);
  const statement = (table, kind) => kind === 'read' ? table === 'or_config' ? db.input('or_config', 'SELECT data FROM or_config ORDER BY rowid') : db.patientRows(table) : db.prepare(`INSERT INTO ${table} (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data`);
  const [readConfig, saveConfig, readOperations, saveOperation, readIcu, saveIcu] = ['or_config', 'operations', 'icu_entries'].flatMap(table => [statement(table, 'read'), statement(table, 'save')]);
  const rows = read => read.all().map(row => JSON.parse(row.data));

  // Seeded catalogues and cases with saved rows over them.
  function configuration() {
    const saved = rows(readConfig), config = { versions: {} };
    for (const key of Object.keys(catalogues)) { const row = saved.find(item => item.id === key); config[key] = row?.items || seedConfig[key]; config.versions[key] = row?.version || 0; }
    // Upgrade the former default service in saved catalogues without touching historical cases.
    if (config.versions.services) config.services = config.services.map(item =>
      item.id === 'cvc' && item.label === 'Central venous catheter insertion' && item.category === 'Anaesthesia procedure'
        ? { ...item, category: 'Operation' } : item);
    return config;
  }
  function data() {
    return { config: configuration(), operations: overlay(seedOperations, rows(readOperations)).map(op => autoSamples(op, getDemoNow())), icu: rows(readIcu) };
  }

  // Cases become procedure events (with their service codes); monitor imports join the shared observation chart.
  function applyTo(records) {
    const { config, operations, icu } = data();
    const cases = Map.groupBy(operations, item => item.patientId), monitors = Map.groupBy(icu.filter(item => item.kind === 'monitor'), item => item.patientId);
    for (const record of records) {
      for (const op of cases.get(record.patient.id) || []) {
        // SIM13 2C2: before a plan exists, the chart shows the requested time, not when the request was sent.
        const room = config.theatres.find(item => item.id === op.theatreId)?.label;
        record.events.push({ id: `operation-${op.id}`, patientId: op.patientId, encounterId: op.encounterId, time: eventTime(op, 'incision') || op.start || (op.desiredTime ? tallinnTimeToISO(`${op.desiredDate}T${op.desiredTime}`) : op.requestedAt), type: 'procedure', label: op.label, status: chartStatus(op), operationId: op.id, orderedAt: op.requestedAt, plannedAt: op.start || null, desiredAt: op.desiredTime ? tallinnTimeToISO(`${op.desiredDate}T${op.desiredTime}`) : op.desiredDate, detail: [op.priority, op.urgency, room, op.status === 'In progress' ? phaseLabels[phaseOf(op)] : op.status].filter(Boolean).join(' · '), ...(op.note?.signedAt ? { result: operationDescription(op) } : {}), ...(op.note ? { procedureCodes: operationCodes(op) } : {}) });
        record.events.push(...op.services.map((service, index) => ({ id: `operation-${op.id}-service-${index}`, patientId: op.patientId, encounterId: op.encounterId, time: service.at, type: 'workflow', label: `Service ${service.code} · ${service.label}`, status: 'Done', operationId: op.id, detail: service.trigger })));
      }
      for (const row of monitors.get(record.patient.id) || []) {
        record.vitals.push(...row.sets.map((set, index) => ({ id: `${row.id}-${index}`, patientId: row.patientId, encounterId: row.encounterId, time: set.time, values: set.values, by: row.by, source: row.deviceLabel || 'Bedside monitor (demo)', status: 'Recorded' })));
      }
    }
  }

  function saveCatalogue(key, body, user) {
    if (!canManageTheatres(user)) fail(403, 'Only the operating room manager or an administrator can change the catalogues.');
    fields(body, ['items', 'expectedVersion']);
    const { config } = data();
    if (!(key in catalogues)) fail(404, 'The catalogue was not found.');
    if (body.expectedVersion !== config.versions[key]) fail(409, 'This catalogue changed in another session. Review the current entries.', { code: 'version_conflict' });
    const items = checkCatalogue(key, body.items).map(item => item.id ? item : { id: `${key}-${nextId('orCatalogue')}`, ...item });
    const services = key === 'services' ? items : config.services, extraFields = key === 'fields' ? items : config.fields;
    if (extraFields.some(field => field.serviceId && (field.form !== 'Operation' || !services.some(service => service.id === field.serviceId)))) fail(400, 'Choose a known procedure for the operation-note field.');
    const after = { id: key, items, version: config.versions[key] + 1, updatedBy: user.name, updatedAt: currentTime() };
    saveConfig.run(key, JSON.stringify(after));
    return change('theatre.catalogue-updated', 'theatreCatalogue', key, 'theatre:config', { items: config[key] }, after);
  }

  // Only the theatre service can attach a source. Ordinary tasks with the same wording stay independent.
  function alert(op, kind, body, user) {
    const entries = [post('/tasks', { patientId: op.patientId, priority: 'High', ...body }, user)].flat();
    for (const { after } of entries) {
      after.operationId = op.id;
      after.operationAlert = kind;
      saveTask.run(after.id, JSON.stringify(after));
    }
    return entries;
  }

  function withdrawAlerts(op, snapshot, user, time, reason, kinds) {
    return snapshot.tasks.filter(task => task.patientId === op.patientId && task.operationId === op.id &&
      task.status === 'open' && kinds.includes(task.operationAlert)).map(task => {
      const after = { ...task, status: 'Cancelled', cancelReason: reason, cancelledBy: user.name, cancelledAt: time, version: task.version + 1 };
      saveTask.run(task.id, JSON.stringify(after));
      return change('task.cancelled', 'task', task.id, task.patientId, task, after);
    });
  }

  function request(body, user, snapshot) {
    if (!canRequestSurgery(user)) fail(403, 'Only doctors and residents register patients for surgery.');
    fields(body, ['patientId', 'encounterId', 'priority', 'urgency', 'serviceId', 'surgeonId', 'desiredDate', 'desiredTime', 'indication', 'isolation', 'diagnosisCode', 'fields', 'duplicateReason', 'minutes']);
    const record = snapshot.records.find(item => item.patient.id === body.patientId);
    const op = { ...blankCase(), id: `OP-${String(nextId('operation')).padStart(6, '0')}`, ...draftRequest(body, { record, config: snapshot.orIcu.config, people: people(), diagnosisCodes: snapshot.admin?.config?.diagnosisCodes, operations: snapshot.orIcu.operations }), status: 'Requested', requestedBy: user.name, requestedById: user.id, requestedAt: currentTime(), version: 1 };
    saveOperation.run(op.id, JSON.stringify(op));
    // SIM14 2An1: an emergency calls the on-call anaesthetist at once; the open task also gives her the chart, so the case is on her board.
    const anaesthetists = op.priority === 'Emergency' && needsAnaesthetist(op) && canScore(user) ? onCallAnaesthetists(snapshot.orIcu.config, people(), tallinnDate(op.requestedAt)).filter(person => person.id !== user.id) : [];
    const called = anaesthetists.flatMap(person => alert(op, 'anaesthetist', { assignedTo: person.id, label: 'Emergency operation: anaesthetist called', body: `${op.label} · ${op.urgency}`, dueAt: op.requestedAt }, user));
    return [...callIn(op, { surgeonId: op.surgeonId }, user, op.requestedAt), ...called, change('operation.requested', 'operation', op.id, op.patientId, null, op)];
  }
  // SIM13 3X11: an emergency (e.g. a thrombectomy at night) calls in the named operator and nurse through Tasks;
  // a radiologist has no task list and finds the case on the radiology worklist instead.
  // shortcut: staff who cannot assign tasks (a radiologist) book the team without the call-in task; phone the team until radiologists can assign tasks.
  function callIn(op, team, user, time) {
    if (op.priority !== 'Emergency' || !canScore(user)) return [];
    return Object.entries(team).filter(([, id]) => id && id !== user.id && canScore(people().find(person => person.id === id)))
      .flatMap(([, id]) => alert(op, 'call', { assignedTo: id, label: 'Emergency procedure: you are called in', body: `${op.label} · ${op.urgency || ''}`, dueAt: time }, user));
  }

  // Tasks the theatre team (before and after a change) and the patient's ward nurses, not the person who made the change.
  function notifyTeam(op, plan, snapshot, user, time, label, body) {
    const wardNurses = careTeamFor(op.patientId, snapshot).filter(person => person.role === 'nurse').map(person => person.id);
    return [...new Set([op.surgeonId, op.anaesthetistId, op.nurseId, plan.surgeonId, plan.anaesthetistId, plan.nurseId, ...wardNurses].filter(id => id && id !== user.id))]
      .flatMap(assignedTo => alert(op, label === 'Operation plan changed' ? 'plan' : 'cancellation', { assignedTo, label, body, dueAt: time }, user));
  }

  // Moves an inpatient to a bed: the first free one of the recovery room or ICU, or back to the bed before recovery.
  // The location revision becomes a transfer on the chart and can be reversed like any other move; the care profile follows the ward (SIM17).
  function move(record, target, snapshot) {
    // SIM17: a patient still on the emergency board has no inpatient bed to leave; the ED departure admits them first.
    if (record.patient.location.setting === 'Emergency') fail(409, 'Admit the patient from the emergency department first (ED departure: Admitted to ward).');
    if (Object.hasOwn(target, 'bed') && target.bed === null) {
      const after = { setting: 'Inpatient', ward: target.ward, bed: null };
      saveDetail.run(record.patient.id, 'location', JSON.stringify(after));
      return [change('location.updated', 'location', `${record.patient.id}-location`, record.patient.id, record.patient.location, after), ...profileFor(record, target.ward)];
    }
    const wardId = wardIdOf(target);
    const eligible = theatreBedFilter(record, target.ward);
    const bed = getWardBeds(wardId, snapshot.records, snapshot.bedStatuses).find(item => !item.patient && item.status === 'Available' && (!target.bed || item.number === target.bed) && eligible(item));
    if (!bed) fail(409, target.bed ? 'The earlier bed is no longer free. Move the patient from Patient details.' : wardId === 'recovery' ? 'No recovery room bed is free.' : 'No intensive care bed is free.');
    const before = record.patient.location, after = { setting: 'Inpatient', ward: target.ward, bed: bed.label.replace('Bed ', '') };
    saveDetail.run(record.patient.id, 'location', JSON.stringify(after));
    return [change('location.updated', 'location', `${record.patient.id}-location`, record.patient.id, before, after), ...profileFor(record, target.ward)];
  }

  // One labelled surgical specimen; its container must not be one of the taken ones.
  function specimenOf(item, taken) {
    fields(item, ['site', 'side', 'container', 'material']);
    const site = text(item.site, 'Site', 120), container = text(item.container, 'Container', 60), material = text(item.material, 'Material', 120);
    if (!['Left', 'Right', 'Bilateral', 'Not applicable'].includes(item.side) || taken.has(container)) fail(400, 'Choose a side and a unique specimen container.');
    return { site, side: item.side, container, material };
  }

  // Each case action returns the changed fields and any extra revisions.
  function apply(action, op, body, user, snapshot, time) {
    const { config } = snapshot.orIcu, record = snapshot.records.find(item => item.patient.id === op.patientId);
    const when = value => {
      const at = typeof value === 'string' ? Date.parse(value) : NaN;
      if (!Number.isFinite(at) || at > Date.parse(time) || at < Date.parse(time) - 24 * 3600000) fail(400, 'Choose a time within the last 24 hours.');
      return new Date(at).toISOString();
    };
    const anaesthesia = op.anaesthesia, locked = () => { if (anaesthesia.completedAt) fail(409, 'The anaesthesia case is completed.'); };
    const stamp = { by: user.name, at: time };
    switch (action) {
      case 'protocol': {
        for (const key of ['contrastMl', 'fluoroscopyDose']) if (!Number.isFinite(body[key]) || body[key] < 0 || body[key] > 100000) fail(400, 'Enter non-negative contrast volume and fluoroscopy dose.');
        return { procedureProtocol: { punctureSite: text(body.punctureSite, 'Puncture site', 120), lesions: text(body.lesions, 'Lesions', 2000, true), contrastMl: body.contrastMl, fluoroscopyDose: body.fluoroscopyDose, complications: text(body.complications, 'Complications', 1000, true), ...stamp } };
      }
      case 'implant-instructions': {
        const material = op.materials.find(item => item.kind === 'Implant' && item.serial === body.serial);
        if (!material) fail(400, 'Choose an implant serial number from this operation.');
        if (!findIcd10(body.diagnosisCode)) fail(400, 'Choose an implant diagnosis from the ICD-10 catalogue.');
        return { materials: op.materials.map(item => item === material ? { ...item, instructions: text(body.instructions, 'Implant instructions', 1000, true), diagnosisCode: body.diagnosisCode, instructionsBy: user.name, instructionsAt: time } : item) };
      }
      case 'sterilise': {
        const material = config.materials.find(item => item.id === body.itemId && item.kind === 'Instrument set');
        if (!material) fail(400, 'Choose an instrument set from the catalogue.');
        const entry = { id: 'STER-DEMO-' + nextId('sterilisation'), itemId: material.id, label: material.label, barcode: material.barcode, lot: text(body.lot, 'Batch', 80), destination: text(body.destination, 'Destination', 120), note: body.note ? text(body.note, 'Note', 500) : '', status: 'Sent (demo)', ...stamp };
        return { sterilisation: [...(op.sterilisation || []), entry] };
      }
      case 'specimens': {
        if (!Array.isArray(body.specimens) || body.specimens.length < 1 || body.specimens.length > 10) fail(400, 'Enter one to ten labelled surgical specimens.');
        const containers = new Set((op.specimens || []).map(item => item.container)), extra = [];
        const specimens = body.specimens.map(({ takenAt, ...item }) => {
          // LQ1: a specimen for culture (catheter tip, pus, effluent) goes to microbiology, not to histology in formalin.
          const { examination = 'histology', ...rest } = item;
          if (!['histology', 'culture'].includes(examination)) fail(400, 'Choose histology or culture for the specimen.');
          const { site, container, material } = specimenOf(rest, containers); containers.add(container);
          const changes = [post('/orders', { patientId: op.patientId, encounterId: op.encounterId, testIds: [examination], timing: 'now', priority: 'routine', surgicalSpecimen: { site, side: item.side, container, material } }, user)].flat(); extra.push(...changes);
          const order = changes.find(entry => entry.entityType === 'order')?.after;
          if (!order) fail(409, 'The pathology order could not be linked.');
          return { site, side: item.side, container, material, ...(examination === 'culture' ? { examination } : {}), orderId: order.id, status: 'Awaiting transfer', takenAt: takenAt === undefined ? time : when(takenAt), ...stamp };
        });
        return { specimens: [...(op.specimens || []), ...specimens], extra };
      }
      case 'specimen-transfer': {
        const specimen = (op.specimens || []).find(item => item.container === body.container);
        if (!specimen || specimen.status !== 'Awaiting transfer') fail(409, 'Choose a specimen awaiting transfer.');
        // The laboratory's collection time is when the specimen was taken (if the lab still accepts it: within 24 hours).
        const sentAt = body.time === undefined ? time : when(body.time), takenAt = specimen.takenAt && Date.parse(specimen.takenAt) > Date.parse(time) - 24 * 3600000 ? specimen.takenAt : null;
        if (specimen.takenAt && Date.parse(sentAt) < Date.parse(specimen.takenAt)) fail(400, 'The transfer cannot precede specimen collection.');
        const extra = post('/staff', { id: `order:${op.patientId}:${specimen.orderId}`, patientId: op.patientId, role: 'laboratory', status: 'Collected', ...(takenAt ? { at: takenAt } : {}) }, user);
        return { specimens: op.specimens.map(item => item === specimen ? { ...item, status: 'Transferred', transferredBy: user.name, transferredAt: sentAt } : item), extra: [extra].flat() };
      }
      case 'specimen-correct': {
        // Fixes a mistyped row in place before it leaves the theatre: the pathology order keeps its id and gets the same details.
        const specimen = (op.specimens || []).find(item => item.container === body.container);
        if (!specimen || specimen.status !== 'Awaiting transfer') fail(409, 'Only a specimen awaiting transfer can be corrected.');
        const corrected = specimenOf(body.specimen, new Set(op.specimens.filter(item => item !== specimen).map(item => item.container)));
        const reason = text(body.reason, 'Correction reason', 200), from = { site: specimen.site, side: specimen.side, container: specimen.container, material: specimen.material };
        if (JSON.stringify(corrected) === JSON.stringify(from)) fail(400, 'No changes to save.');
        const extra = [post(`/orders/${specimen.orderId}/surgical-specimen`, { surgicalSpecimen: corrected, reason }, user)].flat();
        return { specimens: op.specimens.map(item => item === specimen ? { ...item, ...corrected, corrections: [...(item.corrections || []), { from, reason, by: user.name, at: time }] } : item), extra };
      }
      case 'specimen-remove': {
        // A row entered by mistake goes before it leaves the theatre, and its pathology order is cancelled with it.
        const specimen = (op.specimens || []).find(item => item.container === body.container);
        if (!specimen || specimen.status !== 'Awaiting transfer') fail(409, 'Only a specimen awaiting transfer can be removed.');
        return { specimens: op.specimens.filter(item => item !== specimen), extra: [post(`/orders/${specimen.orderId}/cancel`, { reason: 'Surgical specimen removed before transfer' }, user)].flat() };
      }
      case 'post-care': {
        if (op.postCare) fail(409, 'Post-procedure care has already been ordered.');
        if (!people().some(person => person.id === body.nurseId && isNurse(person)) || !Number.isFinite(body.bedRestHours) || body.bedRestHours <= 0 || body.bedRestHours > 24) fail(400, 'Choose a nurse and bed rest duration up to 24 hours.');
        const checks = text(body.punctureChecks, 'Puncture site checks', 500), antithrombotic = text(body.antithrombotic, 'Antithrombotic regimen', 500), extra = [];
        // SIM13 2N10: puncture checks are hourly check entries over the bed rest (a recorded check closes each), not one task closed at once.
        const hourly = { scoreId: 'puncture', repeat: { count: Math.min(14, Math.ceil(body.bedRestHours) + 1), everyHours: 1 } };
        for (const [label, detail, extraFields] of [['Post-procedure puncture site checks', checks, hourly], ['Post-procedure bed rest', `${body.bedRestHours} h`], ['Post-procedure antithrombotic regimen', antithrombotic]]) extra.push(...[post('/tasks', { patientId: op.patientId, assignedTo: body.nurseId, label, body: detail, dueAt: time, priority: 'Normal', ...extraFields }, user)].flat());
        extra.push(...[post('/orders', { patientId: op.patientId, encounterId: op.encounterId, panelId: 'renal', timing: 'tomorrow', priority: 'routine' }, user)].flat());
        return { postCare: { nurseId: body.nurseId, bedRestHours: body.bedRestHours, punctureChecks: checks, antithrombotic, ...stamp }, extra };
      }
      case 'readmit': {
        const previous = closedAdmission(op, record), stay = activeEncounter(record, 'Inpatient');
        if (!previous || !stay || stay.id !== body.encounterId || !(Date.parse(stay.start) >= Date.parse(previous.end))
          || (previous.providerId || 'central') !== (stay.providerId || 'central')) fail(409, 'Choose the current admission of this patient.');
        if (!bookingOnly(op)) fail(409, 'A case with operative documentation cannot change admissions.');
        const admissionChanges = [...(op.admissionChanges || []), { ...stamp, from: previous.id, to: stay.id, version: op.version + 1 }];
        // The preceding revision retains all old attestations and orders. Keep the booked slot and team.
        return { encounterId: stay.id, admissionChanges, status: 'Requested', confirmation: null, approval: null,
          preparation: {}, events: [], assessment: null, premedication: [], anaesthesia: blankCase().anaesthesia };
      }
      case 'plan': {
        const plan = draftPlan(body, { config, people: people(), category: op.category });
        const moved = op.start && op.start !== plan.start;
        const reason = moved && op.status === 'Scheduled' ? text(body.reason, 'Postponement reason', 200) : body.reason ? text(body.reason, 'Postponement reason', 200) : '';
        // Bedside readiness belongs to the operating day. Keep earlier attestations in the plan history.
        const newDay = tallinnDate(op.start || op.desiredDate + 'T12:00:00Z') !== tallinnDate(plan.start);
        const preparation = { ...op.preparation }, priorChecks = { preparation: {} };
        if (newDay) {
          for (const id of ['fasting', 'id-band', 'site', 'removables', 'preop-obs']) {
            if (preparation[id]) priorChecks.preparation[id] = preparation[id];
            delete preparation[id];
          }
          priorChecks.ready = op.events.find(item => item.key === 'ready-ward');
        }
        const reset = newDay && (priorChecks.ready || Object.keys(priorChecks.preparation).length > 0);
        const history = moved || reset ? [...(op.planChanges || []), { from: op.start, to: plan.start, reason, ...stamp,
          ...(reset ? { priorChecks } : {}) }] : op.planChanges || [];
        // The theatre team and the patient's ward nurses get a task; the patient a demo message when an e-mail address is known.
        const extra = moved && reason ? notifyTeam(op, plan, snapshot, user, time, 'Operation plan changed', `${op.label}: ${clock(op.start)} → ${clock(plan.start)}. ${reason}`) : [];
        // Booking or changing the anaesthetist of an emergency operation calls her through Tasks.
        extra.push(...callIn(op, Object.fromEntries(['surgeonId', 'nurseId'].map(key => [key, plan[key] !== op[key] && plan[key]])), user, time));
        // SIM14: not herself, and not again when the request already called her.
        const called = snapshot.tasks.some(task => task.status === 'open' && task.patientId === op.patientId && task.operationId === op.id && task.assignedTo === plan.anaesthetistId && task.operationAlert === 'anaesthetist');
        if (op.priority === 'Emergency' && canScore(user) && plan.anaesthetistId && plan.anaesthetistId !== op.anaesthetistId && plan.anaesthetistId !== user.id && !called) extra.push(...alert(op, 'anaesthetist', { assignedTo: plan.anaesthetistId, label: 'Emergency operation: anaesthetist called', body: `${op.label} · ${op.urgency || ''} · ${clock(plan.start)}`, dueAt: time }, user));
        if (moved && reason) try { extra.push(...[post('/order-instructions/send', { patientId: op.patientId, label: 'Operation time changed', instructions: `${op.label}: ${clock(plan.start)}. ${reason}` }, user)].flat()); } catch { /* no e-mail address: the ward nurse tells the patient */ }
        // A changed plan needs confirming again.
        return { ...plan, planChanges: history, extra, ...(reset ? { preparation, events: op.events.filter(item => item.key !== 'ready-ward') } : {}), ...(op.status === 'Scheduled' ? { status: op.approval ? 'Approved' : 'Requested', confirmation: null } : {}) };
      }
      case 'prepare': {
        const item = config.preparation.find(entry => entry.id === body.itemId);
        if (!item || typeof body.done !== 'boolean') fail(400, 'Choose a preparatory activity.');
        // Optional items can be marked not applicable; consent records who gave it and any interpreter.
        if (body.na !== undefined && (body.na !== true || !body.done || item.required === 'Yes')) fail(400, 'Only an optional preparation can be marked not applicable.');
        if ((body.givenBy !== undefined || body.method !== undefined || body.interpreter !== undefined) && (!consentItems.includes(item.id) || !body.done)) fail(400, 'The request contains an unsupported field.');
        if (body.givenBy !== undefined && !consentGivers.includes(body.givenBy)) fail(400, 'Choose who gave the consent.');
        if (body.method !== undefined && !consentMethods.includes(body.method)) fail(400, 'Choose whether the consent was written or verbal.');
        const interpreter = body.interpreter ? text(body.interpreter, 'Interpreter', 120) : '';
        const preparation = { ...op.preparation };
        if (body.done) preparation[body.itemId] = { ...stamp, ...(body.time !== undefined ? { time: when(body.time) } : {}), ...(body.na ? { na: true } : {}), ...(body.givenBy ? { givenBy: body.givenBy } : {}), ...(body.method ? { method: body.method } : {}), ...(interpreter ? { interpreter } : {}) }; else delete preparation[body.itemId];
        return { preparation };
      }
      case 'assess': {
        if (op.assessment?.signedAt) fail(409, 'The assessment is signed.');
        if (op.status === 'Completed') locked();
        if (typeof body.sign !== 'boolean') fail(400, 'The request contains an unsupported field.');
        const assessment = draftAssessment(body, { config, sign: body.sign, now: time });
        return { assessment: { ...assessment, savedBy: user.name, savedAt: time, ...(body.sign ? { signedBy: user.name, signedAt: time, prefill: assessmentPrefill(op, record, snapshot.orIcu.operations) } : {}) } };
      }
      case 'approve': {
        if (op.approval) fail(409, 'The operation is already approved.');
        return { ...(op.status === 'Requested' ? { status: 'Approved' } : {}), approval: stamp };
      }
      case 'confirm': {
        const override = checkConfirm(op, { user, override: body.override, operations: snapshot.orIcu.operations, outpatient: snapshot.outpatient, config, people: people() });
        return { status: 'Scheduled', confirmation: { ...stamp, ...(override ? { override } : {}) } };
      }
      case 'cancel': {
        // A catalogue reason is counted in the statistics; the free text adds detail and is enough on its own (counted as Other reason).
        const category = body.reasonId === undefined ? null : config.cancellationReasons.find(item => item.id === body.reasonId) || fail(400, 'Choose a cancellation reason from the list.');
        const reason = category && !body.reason ? category.label : text(body.reason, 'Cancellation reason', 200);
        // SIM17 OR-4: the theatre team and the ward nurses learn of the cancellation as they learn of a move.
        return { status: 'Cancelled', cancellation: { ...stamp, reason, category: category?.label || 'Other reason' }, extra: notifyTeam(op, {}, snapshot, user, time, 'Operation cancelled', `${op.label}${op.start ? ` (${clock(op.start)})` : ''}: ${reason}`) };
      }
      case 'premedicate': {
        const set = config.premedication.find(item => item.id === body.setId);
        if (!set) fail(400, 'Choose a premedication order set.');
        if (op.premedication.some(item => item.setId === set.id)) fail(409, 'This order set is already ordered.');
        // Dose and timing of each line may be edited before ordering; the allergy check runs on the edited lines.
        const items = premedicationItems(set, body.items, { start: op.start, now: time }), lines = items.map(item => item.text).join('; ');
        const blocked = premedicationAllergies({ lines }, snapshot.records.find(item => item.patient.id === op.patientId)?.patient).find(item => item.block);
        if (blocked) fail(409, 'This order set contains a medicine the patient is allergic to. Order an alternative instead.');
        // Each line becomes a timed task for the patient's ward nurses (by default an hour before the planned start), so the ward gives it.
        // shortcut: tasks, not chart prescriptions, because the premedication drugs are not in the demo formulary; prescribe when they are.
        const extra = careTeamFor(op.patientId, snapshot).filter(person => person.role === 'nurse').flatMap(person => items.flatMap(item => alert(op, 'premedication', { assignedTo: person.id, label: 'Premedication', body: `${item.text}${item.timing === 'on-call' ? ' · On call to theatre' : ''} · ${op.label}`, dueAt: item.dueAt }, user)));
        return { premedication: [...op.premedication, { setId: set.id, label: set.label, lines, items, ...stamp }], extra };
      }
      case 'event': {
        const definition = timestampEvents.find(item => item.id === body.key);
        if (!definition) fail(400, 'Choose a key event.');
        if (eventTime(op, body.key)) fail(409, 'This timestamp is already recorded.');
        if (['Requested', 'Approved'].includes(op.status) && body.key !== 'ready-ward') fail(409, 'Confirm the operation into the plan first. Only “Patient ready in ward” can be recorded before.'); // an emergency is confirmed in update()
        // A missing anaesthesia time (extubation, anaesthesia end) can be added after the surgeon completed the operation, until the anaesthesia case is completed.
        if (op.status === 'Completed' && !body.key.startsWith('recovery-') && anaesthesia.completedAt) fail(409, 'The operation and its anaesthesia case are completed. Only recovery room events can be added.');
        const at = when(body.time ?? time), extra = [];
        if (op.admissionChanges?.length && Date.parse(at) < Date.parse(record.encounters.find(row => row.id === op.encounterId)?.start)) {
          fail(400, 'The operation event cannot precede readmission.');
        }
        let changes = { events: [...op.events, { key: body.key, time: at, by: user.name, role: user.role }].toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)), ...(op.status === 'Scheduled' && body.key !== 'ready-ward' ? { status: 'In progress' } : {}) };
        if (!['recovery-discharge', 'out-room'].includes(body.key) && body.destination !== undefined) fail(400, 'The request contains an unsupported field.');
        if (body.returnOperationId !== undefined && (body.key !== 'recovery-discharge' || body.destination !== 'theatre')) fail(400, 'The request contains an unsupported field.');
        if (body.key === 'in-room') {
          const previous = snapshot.orIcu.operations.find(item => item.patientId === op.patientId && item.encounterId === op.encounterId && item.returnOperationId === op.id);
          if (previous && Date.parse(at) < Date.parse(eventTime(previous, 'recovery-discharge'))) fail(400, 'The return to theatre cannot precede leaving recovery.');
        }
        if (body.wardBed !== undefined && (body.key !== 'recovery-discharge' || body.destination !== 'ward' || typeof body.wardBed !== 'string' || !body.wardBed.trim())) fail(400, 'Choose a bed in this ward.');
        if (body.key.startsWith('recovery-') && op.recoveryDestination === 'icu' && !eventTime(op, 'recovery-arrival')) {
          fail(409, 'Went from the operating room straight to intensive care.');
        }
        // A direct move from theatre to ICU skips the recovery stay.
        if (body.key === 'out-room' && body.destination !== undefined) {
          if (!['recovery', 'icu'].includes(body.destination)) fail(400, 'Choose the recovery room or intensive care.');
          if (body.destination === 'icu') {
            if (record.patient.location.ward !== 'ICU') extra.push(...move(record, { ward: 'ICU' }, snapshot));
            changes.recoveryDestination = 'icu';
          }
        }
        if (body.key === 'recovery-arrival') {
          changes.services = servicesFor(op, 'Recovery room arrival', config, at);
          // Arrival in the recovery room is a location change for an inpatient.
          if (['Inpatient', 'Emergency'].includes(record.patient.location.setting) && record.patient.location.ward !== 'Recovery') { changes.recoveryFrom = record.patient.location; extra.push(...move(record, { ward: 'Recovery' }, snapshot)); }
        }
        if (body.key === 'recovery-discharge') {
          if (!eventTime(op, 'recovery-arrival')) fail(409, 'Record the arrival in the recovery room first.');
          if (Date.parse(at) < Date.parse(eventTime(op, 'recovery-arrival'))) fail(400, 'Discharge cannot precede arrival in recovery.');
          if (body.destination === 'theatre') {
            if (record.patient.location.ward !== 'Recovery' || !canDocumentTheatre(user)
              || !returnCases(op, snapshot.orIcu.operations, at).some(next => next.id === body.returnOperationId)) {
              fail(409, 'Choose an open operation in this stay for the return to theatre.');
            }
            return { ...changes, recoveryDestination: 'theatre', returnOperationId: body.returnOperationId };
          }
          if (!['ward', 'icu'].includes(body.destination)) fail(400, 'Choose the ward or intensive care.');
          const inRecovery = record.patient.location.ward === 'Recovery';
          if (!inRecovery && (body.wardBed !== undefined || op.recoveryFrom)) fail(409, 'The patient was moved meanwhile. Open the transfer again.');
          if (inRecovery || record.patient.location.setting === 'Emergency') {
            let target = { ward: 'ICU' };
            if (body.destination === 'ward') {
              const from = op.recoveryFrom || fail(409, 'The earlier bed is no longer free. Move the patient from Patient details.');
              const bed = body.wardBed ?? from.bed ?? null;
              if (bed !== null && !recoveryBeds(from, record, user, snapshot).some(item => item.number === bed)) fail(409, 'The bed is unavailable. Choose a ready bed on the original ward.');
              target = { ward: from.ward, bed };
            }
            extra.push(...move(record, target, snapshot));
          }
          changes.recoveryDestination = body.destination;
        }
        return { ...changes, extra };
      }
      case 'event-correct': {
        // The original time stays in the event; the revision history keeps the whole change.
        const entry = op.events.find(item => item.key === body.key);
        if (!entry) fail(409, 'This timestamp is not recorded yet.');
        // A correction may come days later: it must fall within the case (from a day before its first event) and not in the future.
        const at = typeof body.time === 'string' ? Date.parse(body.time) : NaN, first = Math.min(...op.events.map(item => Date.parse(item.time)));
        if (!Number.isFinite(at) || at > Date.parse(time) || at < first - 24 * 3600000) fail(400, 'Choose a time during the operation, not in the future.');
        const reason = text(body.reason, 'Correction reason', 200);
        if (new Date(at).toISOString() === entry.time) fail(400, 'No changes to save.');
        return { events: op.events.map(item => item === entry ? { ...item, time: new Date(at).toISOString(), corrections: [...(item.corrections || []), { from: item.time, reason, by: user.name, at: time }] } : item).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)) };
      }
      case 'counts': {
        try { return { counts: draftCount(op.counts, body, stamp) }; } catch (error) { fail(400, error.message); }
      }
      case 'checklist': {
        const list = config.checklists.find(item => item.id === body.checklistId), items = String(list?.items || '').split(';').filter(item => item.trim());
        if (!list || !Number.isInteger(body.item) || body.item < 0 || body.item >= items.length || typeof body.done !== 'boolean') fail(400, 'Choose a checklist item.');
        const entries = { ...(op.checklists[list.id] || {}) };
        if (body.done) entries[body.item] = { ...stamp, role: user.role, ...(body.time !== undefined ? { time: when(body.time) } : {}) }; else delete entries[body.item];
        return { checklists: { ...op.checklists, [list.id]: entries } };
      }
      case 'form': {
        const form = config.anaesthesiaForms.find(item => item.id === body.formId);
        if (!form) fail(400, 'Choose an anaesthesia form.');
        const previous = currentForm(op), same = previous?.formId === form.id;
        if (!same) locked();
        const from = body.time ?? (same ? previous.from : !previous && eventTime(op, 'anaesthesia-start') || time);
        if (typeof from !== 'string' || !Number.isFinite(Date.parse(from))) fail(400, 'Choose a valid form start time.');
        const at = Date.parse(from), start = eventTime(op, 'anaesthesia-start'), end = eventTime(op, 'anaesthesia-end');
        if (at > Date.parse(time) || start && at < Date.parse(start) || end && at > Date.parse(end)) fail(400, 'The form start must be within the anaesthesia period and cannot be in the future.');
        const earlier = anaesthesia.forms.at(same ? -2 : -1);
        if (earlier && at < Date.parse(earlier.from)) fail(400, 'The form start cannot precede the previous form.');
        if (same) {
          if (at === Date.parse(previous.from)) fail(400, 'No changes to save.');
          return { anaesthesia: { ...anaesthesia, forms: [...anaesthesia.forms.slice(0, -1), { ...previous, from: new Date(at).toISOString(), correctedBy: user.name, correctedAt: time }] } };
        }
        // Switching forms keeps every drug, value and event; the new form adds its drugs and parameters.
        return { anaesthesia: { ...anaesthesia, forms: [...anaesthesia.forms, { formId: form.id, label: form.label, kind: form.kind, drugs: form.drugs, from: new Date(at).toISOString(), by: user.name }], parameters: [...new Set([...anaesthesia.parameters, ...defaultParameters(form.kind)])] } };
      }
      case 'parameters': {
        locked();
        const allowed = deviceParameters.filter(item => item.device !== 'manual').map(item => item.id);
        if (!Array.isArray(body.parameters) || !body.parameters.length || body.parameters.some(id => !allowed.includes(id)) || new Set(body.parameters).size !== body.parameters.length) fail(400, 'Choose the device parameters in use.');
        return { anaesthesia: { ...anaesthesia, parameters: body.parameters } };
      }
      case 'drug': {
        locked();
        if (!currentForm(op)) fail(409, 'Choose the anaesthesia form first.');
        const drug = text(body.drug, 'Drug', 80);
        if (typeof body.dose !== 'number' || !(body.dose > 0) || body.dose > 100000) fail(400, 'Enter a dose greater than zero.');
        if (!drugUnits.includes(body.unit)) fail(400, 'Choose a unit.');
        return { anaesthesia: { ...anaesthesia, drugs: [...anaesthesia.drugs, { time: when(body.time), drug, dose: body.dose, unit: body.unit, source: 'manual', by: user.name }].toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)) } };
      }
      case 'sample': {
        if (!['anaesthesia', 'recovery'].includes(body.phase)) fail(400, 'Choose anaesthesia or recovery.');
        if (body.phase === 'anaesthesia') locked();
        const inUse = body.phase === 'recovery' ? recoveryParameters : anaesthesia.parameters;
        const values = body.values && typeof body.values === 'object' && !Array.isArray(body.values) ? body.values : fail(400, 'Enter at least one value.');
        const entries = Object.entries(values);
        if (!entries.length || entries.some(([id, value]) => { const parameter = deviceParameters.find(item => item.id === id); return !inUse.includes(id) || typeof value !== 'number' || value < parameter.range[0] || value > parameter.range[1]; })) fail(400, 'Enter values of the parameters in use within their plausible range.');
        const at = when(body.time), previous = anaesthesia.samples.find(item => item.phase === body.phase && item.time === at);
        if (previous && body.expectedVersion !== op.version && entries.some(([id]) => Object.hasOwn(previous.values, id) && sampleSource(previous, id) === 'manual')) {
          fail(409, 'This operation changed in another session. Review its current state.', { code: 'version_conflict', current: op });
        }
        const authors = Object.fromEntries(entries.map(([id]) => [id, stamp]));
        return { anaesthesia: { ...anaesthesia, samples: mergeSamples(anaesthesia.samples, [{ time: at, phase: body.phase, source: 'manual', values, authors }]) } };
      }
      case 'import': {
        if (!['monitor', 'machine', 'pump'].includes(body.device) || !['anaesthesia', 'recovery'].includes(body.phase) || (body.phase === 'recovery' && body.device !== 'monitor')) fail(400, 'Choose a connected device.');
        if (body.phase === 'anaesthesia') locked();
        const window = importWindow(op, body.phase, time);
        // Without a form there is nothing to file the values into; with one, no new values is a status, not a refusal.
        if (body.phase === 'anaesthesia' && !currentForm(op)) fail(409, 'Choose the anaesthesia form first.');
        if (body.device === 'pump') {
          const last = anaesthesia.drugs.filter(item => item.source === 'pump').at(-1)?.time || window.from;
          const added = pumpEntries(op, record.patient.weightKg, last, window.to).map(item => ({ ...item, by: 'Syringe pump (demo)' }));
          if (!added.length) return {};
          return { anaesthesia: { ...anaesthesia, drugs: [...anaesthesia.drugs, ...added].toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)) } };
        }
        // The device memory covers the whole case, so values from before the record was opened are imported too.
        const parameters = body.phase === 'recovery' ? recoveryParameters : anaesthesia.parameters;
        const added = deviceSamples(`${op.id}:${body.phase}`, window.from, window.to, parameters, body.device).map(item => ({ ...item, phase: body.phase }));
        if (!added.length) return {};
        return { anaesthesia: { ...anaesthesia, samples: mergeSamples(anaesthesia.samples, added) } };
      }
      case 'critical': {
        const event = config.criticalEvents.find(item => item.id === body.eventId);
        if (!event) fail(400, 'Choose a critical event.');
        const note = body.note === '' || body.note === undefined ? '' : text(body.note, 'Note', 200);
        return { anaesthesia: { ...anaesthesia, critical: [...anaesthesia.critical, { id: event.id, label: event.label, time: when(body.time), note, by: user.name }] } };
      }
      case 'complete-anaesthesia': {
        locked();
        const missing = anaesthesiaMissing(op);
        if (missing.length) fail(409, 'Fill in the mandatory fields before completing the anaesthesia case.', { code: 'missing', missing });
        return { anaesthesia: { ...anaesthesia, completedAt: time, completedBy: user.name }, services: servicesFor(op, 'Anaesthesia completed', config, time) };
      }
      case 'note':
      case 'surgeon-note': {
        const second = action === 'surgeon-note', mine = (op.surgeonNotes || []).find(item => item.byId === user.id);
        if (second && !op.note?.signedAt) fail(409, 'Sign the operation note first.');
        if (second && op.note.signedBy === user.name) fail(409, 'You signed the operation note of this case.');
        if ((second ? mine : op.note)?.signedAt) fail(409, 'The operation note is signed.');
        const codes = new Set([op.ncsp, ...config.services.map(item => item.ncsp)]);
        codes.delete('');
        if (!codes.has(body.primary) && !isProcedure(body.primary, true)) fail(400, 'Choose the primary procedure code.');
        if (!Array.isArray(body.secondary) || body.secondary.length > 10 || body.secondary.some(code => (!codes.has(code) && !isProcedure(code)) || code === body.primary) || new Set(body.secondary).size !== body.secondary.length) fail(400, 'Choose secondary procedure codes from the catalogue, each once.');
        if (typeof body.sign !== 'boolean') fail(400, 'The request contains an unsupported field.');
        const description = body.description === '' && !body.sign ? '' : text(body.description, 'Operation description', 4000, true);
        const note = { primary: body.primary, secondary: body.secondary, description, ...(second ? { byId: user.id } : { fields: checkFields(body.fields, config, 'Operation', op.serviceId) }), savedBy: user.name, savedAt: time, ...(body.sign ? { signedBy: user.name, signedAt: time } : {}) };
        if (!second) return { note };
        const surgeonNotes = [...(op.surgeonNotes || []).filter(item => item !== mine), note];
        // Signed after the operation was completed, its codes become services now; before that, completion adds them.
        return { surgeonNotes, ...(body.sign && op.status === 'Completed' ? { services: servicesFor({ ...op, surgeonNotes }, 'Operation note signed · ' + user.name, config, time) } : {}) };
      }
      case 'material': {
        for (const key of ['barcode', 'itemId', 'lot', 'serial']) if (body[key] !== undefined && typeof body[key] !== 'string') fail(400, 'The request contains an unsupported field.');
        let used = { ...draftMaterial(body, config), ...stamp };
        // An instrument set's batch is checked in the sterile supply system (demo), which fills cycle, release and expiry.
        const lookup = used.kind === 'Instrument set' ? sterileKit(used.lot, used.itemId, record, user, snapshot) : null;
        if (lookup?.kit) used = { ...draftMaterial(body, config, lookup.kit), ...stamp };
        const item = config.materials.find(entry => entry.id === used.itemId);
        // Write-off: a stocked catalogue item goes down by the quantity used (not below zero; recording is never refused for stock).
        if (Number.isInteger(item?.stock)) saveConfig.run('materials', JSON.stringify({ id: 'materials', items: config.materials.map(entry => entry === item ? { ...entry, stock: Math.max(0, entry.stock - used.quantity) } : entry), version: config.versions.materials + 1, updatedBy: user.name, updatedAt: time }));
        return { materials: [...op.materials, used], extra: lookup?.changes || [] };
      }
      case 'complete': {
        if (!eventTime(op, 'out-room')) fail(409, 'Record when the patient left the operating room first.');
        if (!op.note?.signedAt) fail(409, 'Sign the operation note first.');
        if (countDiscrepancies(op.counts).length && !op.counts.explanation) fail(409, 'The surgical count does not match. Resolve it or explain the discrepancy first.');
        const gaps = readinessGaps(op, 'complete');
        if (gaps.length && !body.override) fail(409, 'Give a reason to complete the operation with consent missing.', { code: 'readiness', gaps });
        return { status: 'Completed', completedBy: user.name, completedAt: time, services: servicesFor(op, 'Operation completed', config, time), ...(gaps.length ? { completionOverride: { gaps, reason: text(body.override, 'Reason', 200) } } : {}) };
      }
    }
  }

  function update(id, action, body, user, snapshot) {
    const definition = actions[action];
    fields(body, [...definition.fields, 'expectedVersion']);
    const before = snapshot.orIcu.operations.find(item => item.id === id);
    if (!before) fail(404, 'The operation was not found.');
    let op = before;
    if (!definition.can(user) && !(canPerformOutside(user, op) && !['approve', 'assess', 'premedicate', 'readmit'].includes(action))) fail(403, action === 'approve' ? 'Only an anaesthetist can approve an operation.' : 'Your staff role cannot change this part of the operation.');
    // Adding to the case (timestamps, drugs, values, materials) does not wait for another team member's save; replacing a section does.
    // First entry of a separate count phase appends data. Recounts and explanations still require the current case.
    const newCount = action === 'counts' && countPhases.includes(body.phase) && !op.counts?.[body.phase]
      && !op.counts?.explanation && !body.explanation && body.expectedVersion > 0 && body.expectedVersion < op.version;
    if (!Number.isInteger(body.expectedVersion) || body.expectedVersion < (op.admissionChanges?.at(-1)?.version ?? 0) || (body.expectedVersion !== op.version && !independentActions.includes(action) && !newCount)) fail(409, 'This operation changed in another session. Review its current state.', { code: 'version_conflict', current: op });
    const time = currentTime();
    if (!['plan', 'cancel', 'readmit'].includes(action) && closedAdmission(op, snapshot.records.find(row => row.patient.id === op.patientId))) {
      fail(409, 'Link this operation to the new admission first.');
    }
    // SIM17 OR-1 (owner Q1): an emergency is documented as it happens. Its first documenting entry confirms it into the plan
    // (the 24/7 room when none is planned), logging the missing readiness items; consent is still enforced at completion.
    if (op.priority === 'Emergency' && ['Requested', 'Approved'].includes(op.status) && (action === 'event' ? body.key !== 'ready-ward' : !definition.statuses.includes(op.status) && definition.statuses.includes('Scheduled'))) {
      const room = op.category === 'Outside operating centre' ? null : snapshot.orIcu.config.theatres.find(item => item.weekdays === '1,2,3,4,5,6,7' && item.from === '00:00' && item.to === '23:59')?.id;
      op = { ...op, status: 'Scheduled', theatreId: op.theatreId || room || null, start: op.start || (action === 'event' && Number.isFinite(Date.parse(body.time)) ? new Date(body.time).toISOString() : time), confirmation: { by: user.name, at: time, override: { gaps: readinessGaps(op), conflicts: [], override: 'Emergency: documented as it happened' } } };
    }
    if (!definition.statuses.includes(op.status)) fail(409, ['Requested', 'Approved'].includes(op.status) && definition.statuses.includes('Scheduled') ? 'Confirm the operation into the plan on the Planning tab first.' : 'The operation is not in a state that allows this.');
    const { extra = [], ...changes } = apply(action, op, body, user, snapshot, time);
    const after = { ...op, ...changes, version: op.version + 1, updatedBy: user.name, updatedAt: time };
    const reason = { complete: 'Operation completed', cancel: 'Operation cancelled', readmit: 'Operation linked to new admission' }[action];
    if (reason) extra.push(...withdrawAlerts(op, snapshot, user, time, reason,
      ['anaesthetist', 'call', 'plan', ...(action === 'complete' ? [] : ['premedication'])]));
    else if (action === 'plan' && op.start && op.start !== after.start) {
      extra.push(...withdrawAlerts(op, snapshot, user, time, 'Operation plan superseded', ['plan']));
    }
    saveOperation.run(after.id, JSON.stringify(after));
    return [...extra, change(`operation.${action}`, 'operation', after.id, after.patientId, before, after)];
  }

  function icuEntry(patientId, kind, body, user, snapshot) {
    if (!canDocumentTheatre(user)) fail(403, 'Only doctors, residents and nurses record intensive care data.');
    const record = snapshot.records.find(item => item.patient.id === patientId);
    if (!record) fail(404, 'The patient was not found.');
    if (record.patient.location.setting !== 'Inpatient') fail(409, 'Intensive care entries need an inpatient.');
    if (!isIntensiveCare(record.patient)) fail(409, 'Intensive care entries need the intensive care profile.');
    const time = currentTime(), base = { patientId, encounterId: activeEncounter(record)?.id || record.encounters[0]?.id, kind, by: user.name, recordedAt: time };
    let row;
    if (kind === 'monitor-link') {
      fields(body, ['action', 'deviceId', 'wristband', 'expectedVersion']);
      const device = monitorDevices.find(item => item.id === body.deviceId) || fail(400, 'Choose a known bedside monitor.');
      const previous = rows(readIcu).find(item => item.kind === 'monitorBinding' && item.deviceId === device.id) || null;
      if (body.expectedVersion !== (previous?.version || 0)) fail(409, 'This monitor assignment changed. Review the current patient.');
      if (!['link', 'unlink'].includes(body.action)) fail(400, 'Choose link or unlink.');
      if (body.action === 'link') {
        if (previous?.status === 'Linked') fail(409, 'This monitor is already linked. Unlink it from its patient first.');
        const scanned = readScan(body.wristband);
        if (![record.patient.id, record.patient.personalCode].filter(Boolean).includes(scanned)) fail(409, 'The wristband does not belong to this patient.');
        if (rows(readIcu).some(item => item.kind === 'monitorBinding' && item.patientId === patientId && item.status === 'Linked')) fail(409, 'Unlink the current bedside monitor before choosing another.');
      } else if (previous?.status !== 'Linked' || previous.patientId !== patientId) fail(409, 'This monitor is not linked to this patient.');
      row = { id: `MONITOR-${device.id}`, ...base, kind: 'monitorBinding', deviceId: device.id, deviceLabel: device.label, encounterId: activeEncounter(record)?.id || record.encounters[0]?.id, location: { ...record.patient.location }, status: body.action === 'link' ? 'Linked' : 'Unlinked', linkedAt: body.action === 'link' ? getDemoNow() : previous.linkedAt, lastImportedAt: null, version: (previous?.version || 0) + 1 };
      saveIcu.run(row.id, JSON.stringify(row));
      return change('icu.monitor-' + body.action, 'icuBinding', row.id, patientId, previous, row);
    } else if (kind === 'monitor') {
      fields(body, ['deviceId']);
      const binding = rows(readIcu).find(item => item.kind === 'monitorBinding' && item.status === 'Linked' && item.patientId === patientId && (!body.deviceId || item.deviceId === body.deviceId));
      if (!binding) fail(409, 'Link a bedside monitor to this patient before importing readings.');
      if (JSON.stringify(binding.location) !== JSON.stringify(record.patient.location) || binding.encounterId !== (activeEncounter(record)?.id || record.encounters[0]?.id)) fail(409, 'The monitor assignment no longer matches the encounter or bed. Unlink and link it again.');
      const sets = monitorSets(record, getDemoNow()).filter(set => Date.parse(set.time) >= Date.parse(binding.linkedAt) && (!binding.lastImportedAt || Date.parse(set.time) > Date.parse(binding.lastImportedAt)));
      if (!sets.length && !binding.lastImportedAt) { const sample = monitorSets({ ...record, vitals: [] }, getDemoNow()).at(-1); if (sample) sets.push({ ...sample, time: getDemoNow() }); }
      if (!sets.length) fail(409, 'The monitor has no new hourly values since the last observations.');
      row = { id: `ICU-${String(nextId('icu')).padStart(6, '0')}`, ...base, deviceId: binding.deviceId, deviceLabel: binding.deviceLabel, by: `${user.name} · ${binding.deviceLabel}`, sets };
      saveIcu.run(binding.id, JSON.stringify({ ...binding, lastImportedAt: sets.at(-1).time, version: binding.version + 1 }));
    } else if (kind === 'pumps') {
      fields(body, []);
      const readings = pumpReadings(record, time);
      if (!readings.length) fail(409, 'No infusion is prescribed for this patient.');
      row = { id: `ICU-${String(nextId('icu')).padStart(6, '0')}`, ...base, time, readings };
    } else if (kind === 'tiss') {
      fields(body, ['date', 'items']);
      // One score per patient and day; scoring the day again replaces it.
      row = { id: `TISS-${patientId}-${body.date}`, ...base, ...checkTiss(body, time) };
    } else {
      fields(body, ['category', 'label', 'time', 'note']);
      row = { id: `ICU-${String(nextId('icu')).padStart(6, '0')}`, ...base, ...checkActivity(body, time) };
    }
    const before = snapshot.orIcu.icu.find(item => item.id === row.id) || null;
    saveIcu.run(row.id, JSON.stringify(row));
    return change(`icu.${kind}`, 'icu', row.id, patientId, before, row);
  }

  function unlinkMonitors(patientId, user) {
    return rows(readIcu).filter(item => item.kind === 'monitorBinding' && item.patientId === patientId && item.status === 'Linked').map(before => {
      const after = { ...before, status: 'Unlinked', by: user.name, recordedAt: currentTime(), lastImportedAt: null, version: before.version + 1 };
      saveIcu.run(after.id, JSON.stringify(after));
      return change('icu.monitor-unlink', 'icuBinding', after.id, patientId, before, after);
    });
  }

  // Handles the theatre and intensive care routes; returns null for every other route.
  function mutate(method, route, body, role, user, snapshot) {
    if (method !== 'POST' || !/^\/(or|operations|icu)(\/|$)/.test(route)) return null;
    roleRequired(role, 'clinician');
    let match = route.match(/^\/or\/config\/([^/]+)$/);
    if (match) return saveCatalogue(match[1], body, user);
    if (route === '/operations') return request(body, user, snapshot);
    match = route.match(/^\/operations\/([^/]+)\/([a-z-]+)$/);
    if (match && Object.hasOwn(actions, match[2])) return update(match[1], match[2], body, user, snapshot);
    match = route.match(/^\/icu\/([^/]+)\/(monitor-link|monitor|pumps|tiss|activity)$/);
    if (match) return icuEntry(match[1], match[2], body, user, snapshot);
    return null;
  }

  return { data, configuration, applyTo, mutate, unlinkMonitors, reset: () => db.exec('DELETE FROM operations; DELETE FROM icu_entries;') };
}
