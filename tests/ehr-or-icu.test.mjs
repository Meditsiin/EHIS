import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { patientRecords, demoNow } from '../ehr/model.js';
import { chartEncounterId, encounterObservationRecord } from '../ehr/adt.js';
import { patientContext } from '../ehr/patient-context.js';
import { staff } from '../ehr/care-teams.js';
import {
  seedConfig, seedOperations, blankCase, checkCatalogue, checkFields, draftRequest, operationConflicts, unmetPreconditions, intervals, deviceSamples, parseBarcode, draftMaterial,
  tissItems, checkTiss, anaesthesiaMissing, phaseOf, assessmentPrefill, theatreStatistics, searchImplants, monitorSets, isIntensiveCare, hasIntensiveCare, servicesFor, draftCount, countDiscrepancies, endoscopyCases,
  readiness, readinessGaps, completionMissing, draftAssessment, openProcedureCases,
} from '../ehr/or-icu.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';
const config = { ...seedConfig };
test('procedure-specific note fields keep common fields and reject another procedure or an unknown catalogue target', async () => {
  const scoped = { ...config, fields: [...config.fields, { id: 'cvc-depth', label: 'Catheter depth (cm)', form: 'Operation', type: 'Number', serviceId: 'cvc' }, { id: 'scope-findings', label: 'Endoscopy findings', form: 'Operation', type: 'Text', serviceId: 'ercp' }] };
  assert.deepEqual(checkFields({ 'blood-loss': 5, 'cvc-depth': 15 }, scoped, 'Operation', 'cvc'), { 'blood-loss': 5, 'cvc-depth': 15 });
  assert.throws(() => checkFields({ 'cvc-depth': 15 }, scoped, 'Operation', 'ercp'), /unsupported/);
  assert.throws(() => checkFields({ 'scope-findings': 'Normal' }, scoped, 'Operation', 'cvc'), /unsupported/);
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    let response = await doctor('/or/config/fields', 'POST', { items: scoped.fields, expectedVersion: 0 });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await doctor('/or/config/fields', 'POST', { items: scoped.fields.map(field => field.serviceId ? { ...field, serviceId: 'unknown' } : field), expectedVersion: 1 });
    assert.equal(response.status, 400);
  } finally { await app.close(); }
});
const local = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();

test('a return to theatre closes the original recovery stay and retains its bed until the actual ICU move', async () => {
  const cases = [
    { id: 'OP-FIRST', status: 'Completed' },
    { id: 'OP-AGAIN', status: 'Scheduled', priority: 'Emergency' },
    { id: 'OP-OLD', status: 'Scheduled', encounterId: 'previous' },
    { id: 'OP-CANCEL', status: 'Cancelled' },
    { id: 'OP-OTHER', status: 'Scheduled', patientId: leo },
  ].map(item => ({ ...structuredClone(seedOperations[1]), encounterId: 'current', events: [], start: local('10:25'), version: 1, ...item }));
  const app = await withOperations(...cases);
  try {
    const nurse = await app.as('demo-jaana');
    const event = (id, body) => nurse(`/operations/${id}/event`, 'POST', { expectedVersion: 1, ...body });
    const arrival = await event('OP-FIRST', { key: 'recovery-arrival', time: local('10:10') });
    assert.equal(arrival.status, 200, arrival.data.error);
    const location = response => response.data.records.find(row => row.patient.id === maya).patient.location;
    const discharge = { key: 'recovery-discharge', time: local('10:23'), destination: 'theatre', returnOperationId: 'OP-AGAIN', expectedVersion: 2 };
    for (const id of ['OP-OTHER', 'OP-CANCEL', 'OP-FIRST', 'OP-OLD', 'OP-UNKNOWN', '']) {
      assert.equal((await event('OP-FIRST', { ...discharge, returnOperationId: id })).status, 409);
    }
    assert.equal((await event('OP-FIRST', { ...discharge, time: local('10:05') })).status, 400);
    assert.equal((await event('OP-FIRST', { ...discharge, destination: 'icu' })).status, 400);
    const back = await event('OP-FIRST', discharge);
    assert.equal(back.status, 200, back.data.error);
    assert.equal(opIn(back, 'OP-FIRST').returnOperationId, 'OP-AGAIN');
    assert.equal(phaseOf(opIn(back, 'OP-FIRST')), 'done');
    assert.deepEqual(location(back), location(arrival));
    assert.equal((await event('OP-FIRST', discharge)).status, 409);
    assert.equal((await event('OP-AGAIN', { key: 'in-room', time: local('10:22') })).status, 400);
    assert.equal((await event('OP-AGAIN', { key: 'in-room', time: local('10:25') })).status, 200);
    const intensive = await event('OP-AGAIN', { key: 'out-room', time: local('10:30'), destination: 'icu' });
    assert.equal(intensive.status, 200, intensive.data.error);
    assert.equal(location(intensive).ward, 'ICU');
    assert.deepEqual(opIn(intensive, 'OP-AGAIN').events.map(row => row.key), ['in-room', 'out-room']);
  } finally { await app.close(); }
});

test('recovery discharge requires a ready bed on the original ward and never chooses a substitute silently', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    const op = { ...structuredClone(seedOperations[0]), id: 'OP-RETURN', encounterId: 'current', events: [], version: 1 };
    const db = new PostgresDatabase(app.databasePath);
    try { db.prepare('INSERT INTO operations (id,data) VALUES (?,?)').run(op.id, JSON.stringify(op)); } finally { db.close(); }
    const event = body => nurse(`/operations/${op.id}/event`, 'POST', body);
    const arrival = await event({ key: 'recovery-arrival', time: local('10:20'), expectedVersion: 1 });
    assert.equal(arrival.status, 200, arrival.data.error);
    assert.equal(arrival.data.bedStatuses['4b-12'], 'Cleaning');
    const discharge = { key: 'recovery-discharge', time: local('10:25'), destination: 'ward', expectedVersion: 2 };
    assert.equal((await event(discharge)).status, 409);
    for (const wardBed of ['12', '14', '15', '16', 'unknown']) assert.equal((await event({ ...discharge, wardBed })).status, 409);
    for (const wardBed of [null, '', ['11']]) assert.equal((await event({ ...discharge, wardBed })).status, 400);
    assert.equal((await event({ ...discharge, destination: 'icu', wardBed: '11' })).status, 400);
    const returned = await event({ ...discharge, wardBed: '11' });
    assert.equal(returned.status, 200, returned.data.error);
    assert.deepEqual(returned.data.records.find(item => item.patient.id === maya).patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: '11' });
    assert.equal(returned.data.bedStatuses['4b-12'], 'Cleaning');
    assert.equal(returned.data.bedStatuses['recovery-1'], 'Cleaning');
  } finally { await app.close(); }
});

test('recovery discharge can restore the earlier ward while its bed is still awaiting allocation', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    let response = await nurse(`/patients/${maya}/details/location`, 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 4B', bed: null } });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.bedStatuses['4b-12'], 'Cleaning');
    const op = { ...structuredClone(seedOperations[0]), id: 'OP-BEDLESS', encounterId: 'current', events: [], version: 1 };
    const db = new PostgresDatabase(app.databasePath);
    try { db.prepare('INSERT INTO operations (id,data) VALUES (?,?)').run(op.id, JSON.stringify(op)); } finally { db.close(); }
    response = await nurse(`/operations/${op.id}/event`, 'POST', { key: 'recovery-arrival', time: local('10:20'), expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.records.find(item => item.patient.id === maya).patient.location.ward, 'Recovery');
    response = await nurse(`/operations/${op.id}/event`, 'POST', { key: 'recovery-discharge', time: local('10:25'), destination: 'ward', expectedVersion: 2 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.records.find(item => item.patient.id === maya).patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: null });
    assert.equal(response.data.bedStatuses['recovery-1'], 'Cleaning');
  } finally { await app.close(); }
});

test('catalogues, requests, conflicts, preconditions and calculated values are shared rules', () => {
  assert.equal(checkCatalogue('services', seedConfig.services).length, seedConfig.services.length);
  assert.throws(() => checkCatalogue('services', [{ ...seedConfig.services[0], minutes: 5 }]), /Duration \(min\)” in entry 1/);
  assert.throws(() => checkCatalogue('services', [seedConfig.services[0], { ...seedConfig.services[1], label: seedConfig.services[0].label }]), /listed once/);
  assert.throws(() => checkCatalogue('theatres', [{ ...seedConfig.theatres[0], to: '07:00' }]), /close after it opens/);
  assert.throws(() => checkCatalogue('unknown', []), /not found/);

  const record = { ...patientRecords[0], diagnoses: [{ code: 'K80.2', encounterId: 'current', kind: 'Main', status: 'Active', time: '2026-12-03T10:00:00Z' }] };
  const input = { patientId: maya, encounterId: 'current', priority: 'Elective', urgency: null, serviceId: 'hernia', surgeonId: 'demo-mart', desiredDate: '2026-12-07', indication: 'Inguinal hernia', isolation: false, diagnosisCode: 'K80.2', fields: { position: 'Supine' } };
  const request = draftRequest(input, { record, config, people: staff });
  assert.deepEqual([request.label, request.ncsp, request.minutes, request.cleaning], ['Inguinal hernia repair with mesh', 'JAB30', 60, 15]);
  assert.equal(request.desiredTime, undefined);
  assert.equal(draftRequest({ ...input, desiredTime: '15:30' }, { record, config, people: staff }).desiredTime, '15:30');
  for (const minutes of [9, 721, 120.5, '120', null]) {
    assert.throws(() => draftRequest({ ...input, minutes }, { record, config, people: staff }), /10 to 720 whole minutes/);
  }
  assert.throws(() => draftRequest({ ...input, priority: 'Emergency' }, { record, config, people: staff }), /how urgent/);
  assert.throws(() => draftRequest({ ...input, surgeonId: 'demo-jaana' }, { record, config, people: staff }), /operating surgeon/);
  assert.throws(() => draftRequest({ ...input, encounterId: 'previous' }, { record, config, people: staff }), /open encounter/);
  assert.throws(() => draftRequest({ ...input, fields: { invented: 'x' } }, { record, config, people: staff }), /unsupported/);

  // Room with cleaning time, team, equipment, opening hours and the W6 calendar (blocked time).
  const op = { ...blankCase(), ...request, id: 'A', status: 'Requested', theatreId: 'OR1', start: local('09:00'), surgeonId: 'demo-mart', anaesthetistId: 'demo-liis', nurseId: null, equipmentIds: ['c-arm'] };
  const other = { ...op, id: 'B', patientId: leo, start: local('10:10'), surgeonId: 'demo-siim', anaesthetistId: 'demo-liis' };
  const outpatient = { appointments: [], blocks: [{ userId: 'demo-mart', start: local('09:30'), end: local('09:45'), reason: 'Meeting', status: 'Active' }] };
  const texts = operationConflicts(op, { operations: [op, other], outpatient, config, people: staff }).map(item => item.text);
  assert.deepEqual(texts, ['{room} is booked for another operation at this time, including cleaning.', '{name} has blocked this time: {reason}.']);
  const clash = { ...other, start: local('09:30') };
  assert.deepEqual(operationConflicts(op, { operations: [op, clash], config, people: staff }).map(item => item.params.name || item.params.equipment || item.params.room), ['Operating room 1', 'Liis Saar', 'C-arm (mobile X-ray)']);
  const evening = { ...op, start: local('15:30') };
  assert.equal(operationConflicts(evening, { operations: [evening], config, people: staff })[0].text, 'The operation is outside the opening hours of {room}.');
  assert.deepEqual(operationConflicts({ ...evening, priority: 'Emergency' }, { operations: [evening], config, people: staff }), [], 'Emergency operations may run outside the opening hours');

  assert.deepEqual(unmetPreconditions(op, config), ['Anaesthesia assessment signed', 'Approved by anaesthetist', 'Required preparations done']);
  assert.deepEqual(unmetPreconditions({ ...op, priority: 'Emergency' }, config), [], 'Emergencies skip elective-only preconditions');

  // The seeded ERCP: intervals from timestamps, phases, prefilled risks from its critical event.
  const [ercp, chole] = seedOperations;
  assert.deepEqual(intervals(ercp).map(row => row.minutes), [70, 60, 38, 12, 15, 60, -5]);
  assert.equal(phaseOf(ercp), 'done');
  assert.equal(phaseOf({ ...chole, events: [{ key: 'incision', time: local('09:00') }] }), 'surgery');
  const prefill = assessmentPrefill(chole, { ...patientRecords[0], diagnoses: record.diagnoses }, seedOperations);
  assert.equal(prefill.operation, 'Laparoscopic cholecystectomy');
  assert.deepEqual(prefill.previous.map(item => item.label), ['ERCP with sphincterotomy']);
  assert.ok(prefill.risks.some(item => item.params.event === 'Difficult airway'));
  assert.ok(prefill.risks.some(item => item.params.allergy === 'Penicillin · rash'));
  assert.ok(prefill.labs.some(item => item.label === 'Hb'));
  assert.deepEqual(anaesthesiaMissing(chole), ['Signed pre-anaesthesia assessment with ASA class', 'Anaesthesia form', 'At least one administered drug', 'Anaesthesia start', 'Anaesthesia end', 'Monitoring values']);
  assert.deepEqual(anaesthesiaMissing(ercp), []);

  // Device demo data: deterministic five-minute samples of the parameters in use only.
  const samples = deviceSamples('x', local('09:00'), local('09:20'), ['hr', 'etco2'], 'monitor');
  assert.equal(samples.length, 5);
  assert.deepEqual(Object.keys(samples[0].values), ['hr']);
  assert.deepEqual(samples, deviceSamples('x', local('09:00'), local('09:20'), ['hr', 'etco2'], 'monitor'));

  assert.deepEqual(parseBarcode('(01)04012345000031(10)LOT42(21)S9'), { gtin: '04012345000031', lot: 'LOT42', serial: 'S9' });
  assert.equal(parseBarcode('4012345000031').gtin, '04012345000031');
  assert.throws(() => parseBarcode('abc'), /could not be read/);
  assert.throws(() => draftMaterial({ source: 'manual', itemId: 'mesh', quantity: 1 }, config), /lot or serial/);
  assert.equal(draftMaterial({ source: 'manual', itemId: 'clip', quantity: 2 }, config).kind, 'Material');

  assert.equal(tissItems.length, 76);
  assert.deepEqual([4, 3, 2, 1].map(points => tissItems.filter(item => item.points === points).length), [19, 28, 11, 18]);
  const scored = checkTiss({ date: '2026-12-04', items: ['t4-2', 't3-17', 't1-1', 't1-2'] });
  assert.deepEqual([scored.total, scored.level], [9, 'I']);
  assert.equal(checkTiss({ date: '2026-12-04', items: tissItems.filter(item => item.points === 4).slice(0, 5).map(item => item.id) }).level, 'III');
  assert.throws(() => checkTiss({ date: '2026-12-05', items: ['t1-1'] }), /within the last week/);

  const stats = theatreStatistics([ercp], config, '2026-09-13', 1);
  assert.deepEqual([stats.find(row => row.theatre.id === 'ENDO').used, stats.find(row => row.theatre.id === 'ENDO').count], [70, 1]);
  assert.equal(monitorSets(patientRecords[1]).length, 3, 'Hourly sets since the 06:15 round');
});

test('intensive care tab follows the explicit care profile and retains only the patient’s saved history', () => {
  const patient = (location, careProfile = 'General care') => ({ id: maya, location, careProfile });
  for (const [location, profile, intensive] of [
    [{ setting: 'Inpatient', ward: 'Ward 4B', bed: '11' }, 'General care', false],
    [{ setting: 'Inpatient', ward: 'ICU', bed: '1' }, undefined, false],
    [{ setting: 'Inpatient', ward: 'ICU', bed: '1' }, 'General care', false],
    [{ setting: 'Inpatient', ward: 'Ward 4B', bed: 'INT-1' }, 'General care', false],
    [{ setting: 'Inpatient', ward: 'Ward 4B', bed: '11' }, 'Intensive care', true],
    [{ setting: 'Inpatient', ward: 'ICU', bed: '1' }, 'Intensive care', true],
    [{ setting: 'Inpatient', ward: 'Recovery', bed: '1' }, 'Intensive care', true],
    [{ setting: 'Outpatient', ward: 'ICU', bed: 'INT-1' }, 'Intensive care', false],
    [{ setting: 'Emergency', ward: 'Emergency department', bed: 'INT-1' }, 'Intensive care', false],
    [{ setting: 'Not in care' }, 'Intensive care', false],
  ]) {
    assert.equal(isIntensiveCare(patient(location, profile)), intensive, JSON.stringify([location, profile]));
    assert.equal(hasIntensiveCare(patient(location, profile)), intensive, 'The profile determines visibility independently of the bed');
  }
  assert.equal(isIntensiveCare({ id: maya, location: { setting: 'Inpatient', ward: 'ICU', bed: '1' } }), false, 'A missing profile does not follow ICU placement');
  const saved = [{ patientId: maya, kind: 'tiss' }], other = [{ patientId: leo, kind: 'tiss' }];
  for (const location of [{ setting: 'Inpatient', ward: 'Ward 4B', bed: '11' }, { setting: 'Not in care' }]) {
    assert.equal(isIntensiveCare(patient(location)), false);
    assert.equal(hasIntensiveCare(patient(location), saved), true, 'Own history remains available after transfer or discharge');
    assert.equal(hasIntensiveCare(patient(location), other), false, 'Another patient’s history does not expose a tab');
  }
});

test('operation cycle: request, plan, conflicts, approval, confirmation, anaesthesia, operation note, materials, recovery and ICU', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), mart = await app.as('demo-mart'), liis = await app.as('demo-liis'), jamie = await app.as('demo-jaana'), kai = await app.as('demo-kai');
    let response = await jamie('/workspace');
    let ops = response.data.orIcu.operations, chole = ops.find(item => item.id === 'OP-MAYA-CHOLE');
    assert.equal(chole.status, 'Requested');
    assert.ok(response.data.records.find(item => item.patient.id === maya).events.some(event => event.operationId === 'OP-MAYA-ERCP' && event.result), 'Completed cases are chart procedure events with the operation note');

    // Requests: doctors and residents only, validated on the server.
    const request = { patientId: leo, encounterId: 'current', priority: 'Elective', urgency: null, serviceId: 'hernia', surgeonId: 'demo-mart', desiredDate: '2026-12-04', minutes: 120, indication: 'Inguinal hernia', isolation: true, diagnosisCode: null, fields: {} };
    assert.equal((await jamie('/operations', 'POST', request)).status, 403);
    assert.equal((await alex('/operations', 'POST', { ...request, priority: 'Urgent' })).status, 400);
    response = await alex('/operations', 'POST', request);
    assert.equal(response.status, 200);
    let hernia = response.data.orIcu.operations.find(item => item.id === 'OP-000001');
    assert.deepEqual([hernia.status, hernia.requestedBy, hernia.isolation], ['Requested', 'Andres Mägi', true]);
    assert.equal(hernia.minutes, 120);
    assert.equal(hernia.cleaning, 15);
    assert.equal(hernia.desiredTime, undefined);

    // Both planned into operating room 1 at overlapping times by the nurse coordinator.
    const plan = { theatreId: 'OR1', start: local('09:00'), surgeonId: 'demo-mart', anaesthetistId: 'demo-liis', nurseId: 'demo-piret', equipmentIds: [] };
    assert.equal((await jamie('/operations/OP-MAYA-CHOLE/plan', 'POST', { ...plan, minutes: 120.5, expectedVersion: 1 })).status, 400);
    response = await jamie('/operations/OP-MAYA-CHOLE/plan', 'POST', { ...plan, minutes: 120, expectedVersion: 1 });
    assert.equal(response.status, 200);
    assert.equal(response.data.orIcu.operations.find(item => item.id === 'OP-MAYA-CHOLE').minutes, 120);
    response = await jamie('/operations/OP-000001/plan', 'POST', { ...plan, start: local('10:50'), surgeonId: 'demo-siim', expectedVersion: 1 });
    assert.equal(response.status, 200);
    assert.equal(response.data.orIcu.operations.find(item => item.id === hernia.id).minutes, 120, 'A plan from an older client preserves the duration');
    assert.equal((await jamie('/operations/OP-000001/plan', 'POST', { ...plan, expectedVersion: 1 })).status, 409, 'Version check');

    // Preconditions first: assessment, anaesthetist approval and required preparations.
    response = await jamie('/operations/OP-MAYA-CHOLE/confirm', 'POST', { expectedVersion: 2 });
    assert.equal(response.status, 409);
    assert.deepEqual(response.data.unmet, ['Anaesthesia assessment signed', 'Approved by anaesthetist', 'Required preparations done']);
    assert.equal((await alex('/operations/OP-MAYA-CHOLE/approve', 'POST', { expectedVersion: 2 })).status, 403, 'Only an anaesthetist approves');
    assert.equal((await liis('/operations/OP-MAYA-CHOLE/assess', 'POST', { asa: '', airway: 'II', plannedForm: 'ga-ett', risks: '', recommendations: '', fields: {}, sign: true, expectedVersion: 2 })).status, 400);
    response = await liis('/operations/OP-MAYA-CHOLE/assess', 'POST', { asa: 'II', airway: 'III', plannedForm: 'ga-ett', risks: 'Difficult airway in September', recommendations: 'Videolaryngoscope ready; awake extubation.', fields: { frailty: 'No' }, sign: true, expectedVersion: 2 });
    assert.equal(response.status, 200);
    chole = response.data.orIcu.operations.find(item => item.id === 'OP-MAYA-CHOLE');
    assert.equal(chole.assessment.signedBy, 'Liis Saar');
    assert.ok(chole.assessment.prefill.risks.some(item => item.params.event === 'Difficult airway'), 'The signed form keeps what was prefilled');
    assert.equal((await liis('/operations/OP-MAYA-CHOLE/approve', 'POST', { expectedVersion: 3 })).status, 200);
    let version = 4;
    for (const itemId of ['findings', 'consent', 'anaesthesia-consent']) assert.equal((await jamie('/operations/OP-MAYA-CHOLE/prepare', 'POST', { itemId, done: true, expectedVersion: version++ })).status, 200);

    // Now the conflict with the hernia repair (room incl. cleaning, anaesthetist, nurse) blocks the nurse; the manager needs a reason.
    response = await jamie('/operations/OP-MAYA-CHOLE/confirm', 'POST', { expectedVersion: version });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'conflicts');
    assert.ok(response.data.conflicts.some(item => item.params.name === 'Liis Saar'));
    assert.equal((await mart('/operations/OP-MAYA-CHOLE/confirm', 'POST', { expectedVersion: version })).status, 409);
    // Moving the other case resolves the conflict.
    assert.equal((await jamie('/operations/OP-000001/plan', 'POST', { ...plan, start: local('12:00'), surgeonId: 'demo-siim', anaesthetistId: null, nurseId: null, expectedVersion: 2 })).status, 200);
    response = await jamie('/operations/OP-MAYA-CHOLE/confirm', 'POST', { expectedVersion: version++ });
    assert.equal(response.status, 200);
    assert.equal(response.data.orIcu.operations.find(item => item.id === 'OP-MAYA-CHOLE').status, 'Scheduled');
    assert.equal((await alex('/operations/OP-MAYA-CHOLE/premedicate', 'POST', { setId: 'standard', expectedVersion: version++ })).status, 200);

    // Timestamps by the ward nurse; anaesthesia starts regional and converts to general without losing entries.
    const call = (user, action, body) => user(`/operations/OP-MAYA-CHOLE/${action}`, 'POST', { ...body, expectedVersion: version });
    const ok = async (user, action, body = {}) => { const result = await call(user, action, body); assert.equal(result.status, 200, `${action}: ${result.data.error}`); version++; return result.data.orIcu.operations.find(item => item.id === 'OP-MAYA-CHOLE'); };
    assert.equal((await call(kai, 'event', { key: 'in-room', time: local('08:55') })).status, 403, 'Students read only');
    chole = await ok(jamie, 'event', { key: 'in-room', time: local('08:55') });
    assert.equal(chole.status, 'In progress');
    assert.equal((await call(jamie, 'event', { key: 'in-room', time: local('08:56') })).status, 409);
    assert.equal((await call(jamie, 'event', { key: 'incision', time: local('11:00') })).status, 400, 'No future timestamps');
    assert.equal((await call(liis, 'import', { device: 'monitor', phase: 'anaesthesia' })).status, 409, 'No form, no parameters in use, nothing to import');
    await ok(liis, 'form', { formId: 'spinal', time: local('09:00') });
    chole = await ok(liis, 'drug', { drug: 'Bupivacaine heavy 0.5%', dose: 12.5, unit: 'mg', time: local('09:00') });
    assert.deepEqual(chole.anaesthesia.parameters, ['hr', 'sbp', 'dbp', 'spo2', 'rr', 'temp']);
    await ok(liis, 'event', { key: 'anaesthesia-start', time: local('09:00') });
    chole = await ok(liis, 'form', { formId: 'ga-ett', time: local('09:10') });
    assert.deepEqual(chole.anaesthesia.forms.map(item => item.formId), ['spinal', 'ga-ett']);
    assert.equal(chole.anaesthesia.forms.at(-1).from, local('09:10'), 'Late documentation retains the supplied actual form start');
    assert.equal((await call(liis, 'form', { formId: 'ga-ett', time: local('11:00') })).status, 400, 'No future form start');
    assert.equal((await call(liis, 'form', { formId: 'ga-ett', time: local('08:59') })).status, 400, 'No form start before anaesthesia');
    assert.equal(chole.anaesthesia.drugs[0].drug, 'Bupivacaine heavy 0.5%', 'Earlier drugs stay after the change of form');
    assert.ok(chole.anaesthesia.parameters.includes('etco2'), 'General anaesthesia adds the machine parameters');
    await ok(liis, 'event', { key: 'intubation', time: local('09:10') });
    chole = await ok(liis, 'import', { device: 'monitor', phase: 'anaesthesia' });
    assert.ok(chole.anaesthesia.samples.length >= 18 && chole.anaesthesia.samples.some(item => item.source === 'auto' && 'etco2' in item.values), 'Monitor and machine values since the anaesthesia start arrive by themselves while the record is open');
    chole = await ok(liis, 'import', { device: 'machine', phase: 'anaesthesia' });
    assert.ok(chole.anaesthesia.samples.some(item => 'etco2' in item.values && 'hr' in item.values));
    await ok(liis, 'import', { device: 'machine', phase: 'anaesthesia' }); // Values already filed automatically: importing again is not refused.
    chole = await ok(liis, 'import', { device: 'pump', phase: 'anaesthesia' });
    assert.ok(chole.anaesthesia.drugs.some(item => item.source === 'pump' && item.drug === 'Propofol (infusion)'));
    await ok(liis, 'parameters', { parameters: ['hr', 'sbp', 'dbp', 'spo2', 'etco2'] });
    assert.equal((await call(liis, 'sample', { phase: 'anaesthesia', time: local('09:12'), values: { tv: 500 } })).status, 400, 'Only parameters in use');
    await ok(liis, 'sample', { phase: 'anaesthesia', time: local('09:12'), values: { hr: 64 } });
    const observed = { phase: 'anaesthesia', time: local('09:15'), values: { hr: 103, sbp: 115 } };
    const seenVersion = version;
    const updated = await ok(liis, 'sample', observed);
    const atQuarter = op => op.anaesthesia.samples.find(row => row.phase === observed.phase && row.time === observed.time);
    assert.equal(atQuarter(updated).values.hr, 103);
    assert.equal(atQuarter(updated).sources.hr, 'manual');
    assert.equal(atQuarter(updated).authors.sbp.by, 'Liis Saar');
    assert.equal((await jamie('/operations/OP-MAYA-CHOLE/sample', 'POST', { ...observed, expectedVersion: seenVersion, values: { hr: 90 } })).status, 409);
    const reimported = await ok(liis, 'import', { device: 'monitor', phase: 'anaesthesia' });
    assert.equal(atQuarter(reimported).values.hr, 103);
    assert.equal(atQuarter(reimported).values.sbp, 115);
    assert.equal(typeof atQuarter(reimported).values.spo2, 'number');
    chole = await ok(liis, 'critical', { eventId: 'allergy', note: 'Urticaria after cefazolin', time: local('09:20') });
    response = await call(liis, 'complete-anaesthesia', {});
    assert.equal(response.status, 409);
    assert.deepEqual(response.data.missing, ['Anaesthesia end']);
    for (const [key, clock] of [['incision', '09:30'], ['closure', '10:05'], ['anaesthesia-end', '10:15']]) await ok(jamie, 'event', { key, time: local(clock) });
    chole = await ok(liis, 'complete-anaesthesia');
    assert.deepEqual(chole.services.map(item => item.code), ['7201']);
    chole = await ok(liis, 'form', { formId: 'ga-ett', time: local('09:05') });
    assert.equal(chole.anaesthesia.forms.at(-1).from, local('09:05'), 'A completed form can correct its actual start without changing treatment');
    assert.equal(chole.anaesthesia.forms.at(-1).correctedBy, 'Liis Saar');
    assert.ok(chole.anaesthesia.completedAt);
    assert.equal((await call(liis, 'form', { formId: 'spinal', time: local('09:06') })).status, 409, 'Completed treatment cannot change form');
    assert.equal((await call(liis, 'form', { formId: 'ga-ett', time: local('10:16') })).status, 400, 'Correction cannot follow the recorded end');
    assert.equal((await call(liis, 'drug', { drug: 'Propofol', dose: 10, unit: 'mg', time: local('10:20') })).status, 409, 'A completed anaesthesia record is locked');

    // Checklist, materials (scanner and manual) and the structured operation note.
    chole = await ok(jamie, 'checklist', { checklistId: 'who', item: 6, done: true });
    assert.equal(chole.checklists.who[6].by, 'Jaana Ilves');
    assert.equal((await call(jamie, 'checklist', { checklistId: 'who', item: 99, done: true })).status, 400);
    chole = await ok(jamie, 'material', { source: 'scanner', barcode: '(01)04012345000048(10)C-17', quantity: 2 });
    assert.equal((await call(jamie, 'material', { source: 'manual', itemId: 'mesh', quantity: 1 })).status, 400);
    chole = await ok(jamie, 'material', { source: 'manual', itemId: 'mesh', quantity: 1, lot: 'M-2026-11', serial: '' });
    assert.deepEqual(chole.materials.map(item => [item.label, item.quantity, item.source]), [['Laparoscopic clip cartridge', 2, 'scanner'], ['Polypropylene mesh 10 × 15 cm', 1, 'manual']]);
    // An instrument set's batch is looked up in the sterile supply system (demo): cycle, release and expiry come from it.
    const kit = lot => ({ source: 'manual', itemId: 'lap-set', quantity: 1, lot, serial: '', expiry: null });
    chole = await ok(jamie, 'material', kit('STER-2026-1188'));
    assert.deepEqual(['cycleId', 'releaseStatus', 'expiry'].map(key => chole.materials.at(-1)[key]), ['CYC-2026-0412', 'Released', '2027-01-15']);
    chole = await ok(jamie, 'material', kit('STER-2026-1201'));
    assert.equal(chole.materials.at(-1).releaseStatus, 'Not released');
    assert.deepEqual(chole.materials.at(-1).warnings, ['Sterile kit not released. Use recorded.']);
    assert.equal(chole.materials.at(-1).by, 'Jaana Ilves', 'Use retains the recorder and time');
    assert.ok(chole.materials.at(-1).at);
    chole = await ok(jamie, 'material', kit('STER-2026-0870'));
    assert.deepEqual(chole.materials.at(-1).warnings, ['Sterile kit expired. Use recorded.']);
    const materialHistory = (await alex(`/patients/${maya}/history`)).data.history;
    assert.ok(materialHistory.some(item => item.action === 'operation.material' && item.after.materials.at(-1).warnings?.includes('Sterile kit expired. Use recorded.')), 'The warning is retained in the operation audit history');
    chole = await ok(jamie, 'material', kit('LOCAL-7'));
    assert.equal(chole.materials.at(-1).cycleId, undefined, 'A batch unknown to the sterile supply system is recorded as entered');    assert.equal((await call(jamie, 'note', { primary: 'JKA21', secondary: [], description: 'x', fields: {}, sign: true })).status, 403);
    assert.equal((await call(mart, 'note', { primary: 'JKA21', secondary: ['JKA21'], description: 'x', fields: {}, sign: true })).status, 400);
    assert.equal((await call(mart, 'note', { primary: 'ZCG50', secondary: [], description: '', fields: {}, sign: false })).status, 400);
    const draft = await ok(mart, 'note', { primary: 'AAA00', secondary: ['ZCG50'], description: '', fields: {}, sign: false });
    assert.equal(draft.note.primary, 'AAA00');
    assert.deepEqual(draft.note.secondary, ['ZCG50']);
    assert.equal((await call(mart, 'complete', {})).status, 409, 'The patient has not left the room');
    await ok(mart, 'note', { primary: 'JKA21', secondary: ['JAB30'], description: 'Four-port cholecystectomy.\nCritical view of safety obtained.', fields: { 'blood-loss': 50 }, sign: true });
    await ok(jamie, 'event', { key: 'out-room', time: local('10:20') });
    chole = await ok(mart, 'complete');
    assert.deepEqual([chole.status, chole.services.map(item => item.code)], ['Completed', ['7201', '7101', '7102']]);

    // Recovery: the same case continues; arrival moves the inpatient to a recovery bed and adds the recovery code.
    chole = await ok(jamie, 'event', { key: 'recovery-arrival', time: local('10:25') });
    response = await jamie('/workspace');
    let record = response.data.records.find(item => item.patient.id === maya);
    assert.deepEqual(record.patient.location, { setting: 'Inpatient', ward: 'Recovery', bed: '1' });
    assert.equal(response.data.bedStatuses['4b-12'], 'Cleaning');
    assert.equal((await call(jamie, 'event', { key: 'recovery-discharge', time: local('10:26'), destination: 'ward' })).status, 409, 'Return requires a clean bed');
    assert.ok(record.events.some(event => event.label === 'Transferred'));
    assert.ok(chole.services.some(item => item.code === '7301'));
    assert.equal((await call(jamie, 'import', { device: 'machine', phase: 'recovery' })).status, 400);
    chole = await ok(jamie, 'import', { device: 'monitor', phase: 'recovery' });
    assert.ok(chole.anaesthesia.samples.some(item => item.phase === 'recovery' && !('pain' in item.values)));
    await ok(jamie, 'sample', { phase: 'recovery', time: local('10:28'), values: { pain: 3 } });
    chole = await ok(jamie, 'event', { key: 'recovery-discharge', time: local('10:29'), destination: 'icu' });
    response = await jamie('/workspace');
    record = response.data.records.find(item => item.patient.id === maya);
    assert.deepEqual(record.patient.location, { setting: 'Inpatient', ward: 'ICU', bed: '1' });
    const event = record.events.find(item => item.operationId === 'OP-MAYA-CHOLE' && item.type === 'procedure');
    assert.equal(event.status, 'Done');
    assert.equal(searchImplants(response.data.orIcu.operations, response.data.records, 'mesh bennett').length, 1, 'Implants can be found later');

    // Intensive care: the same chart data follows the patient; monitor and pump imports, TISS-76 and activities.
    // Entering ICU sets the intensive care profile; elsewhere it is chosen explicitly.
    assert.equal(record.patient.careProfile, 'Intensive care', 'Entering ICU sets the intensive care profile');
    response = await jamie(`/patients/${leo}/details/careProfile`, 'PUT', { value: 'Intensive care' });
    assert.equal(response.status, 200);
    assert.equal(response.data.records.find(item => item.patient.id === leo).patient.location.ward, 'Ward 4B', 'Intensive care can be provided on an ordinary ward');
    const vitalsBefore = record.vitals.length;
    const linkedMonitor = await jamie(`/icu/${maya}/monitor-link`, 'POST', { action: 'link', deviceId: 'monitor-1', wristband: maya, expectedVersion: 0 });
    assert.equal(linkedMonitor.status, 200, JSON.stringify(linkedMonitor.data));
    response = await jamie(`/icu/${maya}/monitor`, 'POST', {});
    assert.equal(response.status, 200);
    record = response.data.records.find(item => item.patient.id === maya);
    assert.ok(record.vitals.length > vitalsBefore && record.vitals.at(-1).values.consciousness === 'A', 'Monitor sets join the shared observation chart');
    assert.equal((await jamie(`/icu/${maya}/monitor`, 'POST', {})).status, 409);
    response = await jamie(`/icu/${leo}/pumps`, 'POST', {});
    assert.equal(response.status, 200);
    assert.equal(response.data.orIcu.icu.at(-1).readings[0].name, "Ringer's lactate");
    assert.equal((await jamie(`/icu/${maya}/pumps`, 'POST', {})).status, 409);
    response = await jamie(`/icu/${maya}/tiss`, 'POST', { date: '2026-12-04', items: ['t4-2', 't4-16', 't3-7', 't3-17', 't1-1'] });
    assert.deepEqual([response.data.orIcu.icu.at(-1).total, response.data.orIcu.icu.at(-1).level], [15, 'II']);
    response = await jamie(`/icu/${maya}/tiss`, 'POST', { date: '2026-12-04', items: ['t1-1'] });
    assert.equal(response.data.orIcu.icu.filter(item => item.kind === 'tiss').length, 1, 'Scoring the day again replaces the score');
    assert.equal((await jamie(`/icu/${maya}/activity`, 'POST', { category: 'Nursing', label: 'Repositioning', time: local('10:00'), note: '' })).status, 200);
    assert.equal((await kai(`/icu/${maya}/activity`, 'POST', { category: 'Nursing', label: 'Repositioning', time: local('10:00'), note: '' })).status, 403);
    assert.equal((await jamie(`/icu/${nora}/tiss`, 'POST', { date: '2026-12-04', items: ['t1-1'] })).status, 409, 'Outpatients have no ICU record');
    const bindingBefore = response.data.orIcu.icu.find(item => item.kind === 'monitorBinding' && item.patientId === maya);
    response = await jamie(`/patients/${maya}/details/careProfile`, 'PUT', { value: 'General care' });
    assert.ok(response.data.orIcu.icu.some(item => item.patientId === maya && item.kind === 'tiss'), 'Changing profile keeps prior monitoring records');
    const unlinked = response.data.orIcu.icu.find(item => item.id === bindingBefore.id);
    assert.deepEqual([unlinked.status, unlinked.version], ['Unlinked', bindingBefore.version + 1], 'Ending intensive care releases the bedside monitor in the same save');
    const history = (await jamie(`/patients/${maya}/history`)).data.history;
    assert.ok(history.some(item => item.action === 'icu.monitor-unlink' && item.before.status === 'Linked' && item.after.status === 'Unlinked'), 'Automatic unlink is audited like manual unlink');
    assert.equal((await jamie(`/icu/${maya}/activity`, 'POST', { category: 'Nursing', label: 'Repositioning', time: local('10:00'), note: '' })).status, 409, 'Historical monitoring is read-only through the API too');
    response = await jamie(`/icu/${leo}/monitor-link`, 'POST', { action: 'link', deviceId: unlinked.deviceId, wristband: leo, expectedVersion: unlinked.version });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.orIcu.icu.find(item => item.id === unlinked.id).patientId, leo, 'The released device is available to another intensive-care patient');
    const profileChange = history.find(item => item.entityType === 'careProfile');
    response = await jamie(`/revisions/${profileChange.id}/revert`, 'POST', {});
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.records.find(item => item.patient.id === maya).patient.careProfile, 'Intensive care');
    assert.equal(response.data.orIcu.icu.find(item => item.id === unlinked.id).patientId, leo, 'Reversing the profile change never relinks a monitor without a wristband check');

    // Cancelling, catalogue changes by the manager only, and reset.
    assert.equal((await jamie('/operations/OP-000001/cancel', 'POST', { reason: 'Patient unwell', expectedVersion: 3 })).status, 403);
    assert.equal((await alex('/operations/OP-000001/cancel', 'POST', { reason: 'Patient unwell', expectedVersion: 3 })).status, 200);
    const services = [...seedConfig.services, { label: 'Carpal tunnel release', category: 'Operation', ncsp: 'ACC51', hif: '7109', minutes: 30, cleaning: 10 }];
    assert.equal((await jamie('/or/config/services', 'POST', { items: services, expectedVersion: 0 })).status, 403);
    response = await mart('/or/config/services', 'POST', { items: services, expectedVersion: 0 });
    assert.equal(response.status, 200);
    assert.equal(response.data.orIcu.config.services.at(-1).id, 'services-1');
    assert.equal((await mart('/or/config/services', 'POST', { items: services, expectedVersion: 0 })).status, 409);
    assert.equal((await alex('/reset', 'POST', { reason: 'Test reset' })).status, 200);
    response = await alex('/workspace');
    assert.deepEqual(response.data.orIcu.operations.map(item => [item.id, item.status]), [['OP-MAYA-ERCP', 'Completed'], ['OP-MAYA-CHOLE', 'Requested']]);
    assert.equal(response.data.orIcu.icu.length, 0);
    assert.equal(response.data.orIcu.config.services.length, services.length, 'Catalogues are configuration and survive a reset');
  } finally { await app.close(); }
});

test('procedure fields validate timezone offsets and structured protocols enforce role, bounds and revision checks', async () => {
 const extra={...config,fields:[{id:'performed',label:'Performed',form:'Operation',type:'Date and time'}]};
 assert.equal(checkFields({performed:'2026-12-04T10:00:00+02:00'},extra,'Operation').performed,'2026-12-04T10:00:00+02:00');
 assert.throws(()=>checkFields({performed:'2026-12-04T10:00'},extra,'Operation'));
 const app=await fixture();
 try {
  const doctor=await app.as('demo-andres'),nurse=await app.as('demo-jaana');
  const path='/operations/OP-MAYA-ERCP/protocol',body={punctureSite:'Right radial',lesions:'LAD',contrastMl:80,fluoroscopyDose:12.5,complications:'None',expectedVersion:1};
  assert.equal((await nurse(path,'POST',body)).status,403);
  assert.equal((await doctor(path,'POST',{...body,contrastMl:-1})).status,400);
  const result=await doctor(path,'POST',body);assert.equal(result.status,200,result.data.error);
  assert.equal(result.data.orIcu.operations.find(item=>item.id==='OP-MAYA-ERCP').procedureProtocol.fluoroscopyDose,12.5);
  assert.equal((await doctor(path,'POST',body)).status,409,'Stale edits cannot silently replace protocol data');
 } finally {await app.close();}
});

test('completion services include the HIF code of each secondary procedure', () => {
  const op = { hif: '7101', label: 'Cholecystectomy', services: [], note: { secondary: ['JAB30', 'ZZZ99'] } };
  assert.deepEqual(servicesFor(op, 'Operation completed', { ...seedConfig, codes: [] }, 't').map(item => item.code), ['7101', '7102']);
});

test('surgical counts flag items that differ from the count before incision', () => {
  let counts = draftCount(undefined, { phase: 'before', swabs: 10, needles: 3, instruments: 40 }, { by: 'A', at: 't' });
  counts = draftCount(counts, { phase: 'end', swabs: 9, needles: 3, instruments: 40 }, { by: 'A', at: 't' });
  assert.deepEqual(countDiscrepancies(counts), ['swabs']);
  assert.equal(draftCount(counts, { phase: 'end', swabs: 9, needles: 3, instruments: 40, explanation: 'X-ray negative' }, {}).explanation, 'X-ray negative');
  assert.throws(() => draftCount(counts, { phase: 'end', swabs: null, needles: 3, instruments: 40 }, {}));
});

test('endoscopies booked in study scheduling count in the Endoscopy suite statistics', () => {
  const services = [{ id: 'services-gastroscopy', label: 'Gastroscopy', specialty: 'Endoscopy', minutes: 30 }, { id: 'services-ecg', label: 'ECG', specialty: 'Cardiology', minutes: 15 }];
  const orders = [{ id: 'S1', serviceId: 'services-gastroscopy', plannedAt: '2026-12-08T08:00:00.000Z', status: 'Done' }, { id: 'S2', serviceId: 'services-gastroscopy', plannedAt: '2026-12-08T09:00:00.000Z', status: 'Cancelled', reason: 'Not fasting' }, { id: 'S3', serviceId: 'services-ecg', plannedAt: '2026-12-08T09:00:00.000Z', status: 'Done' }];
  const week = theatreStatistics(endoscopyCases(orders, services), seedConfig, '2026-12-07', 7).find(row => row.theatre.id === 'ENDO');
  assert.deepEqual([week.count, week.planned, week.used, week.cancellationReasons.map(item => item.reason)], [1, 30, 30, ['Not fasting']]);
});

async function withOperations(...ops) {
  const app = await fixture();
  const db = new PostgresDatabase(app.databasePath);
  try { for (const op of ops) db.prepare('INSERT INTO operations (id,data) VALUES (?,?)').run(op.id, JSON.stringify(op)); } finally { db.close(); }
  return app;
}
const opIn = (response, id) => response.data.orIcu.operations.find(item => item.id === id);
const caseFrom = extra => ({ ...structuredClone(seedOperations[1]), preparation: {}, version: 1, ...extra });

test('readiness, completion, implant traceability and pre-anaesthesia findings follow shared rules', () => {
  const op = caseFrom({ priority: 'Emergency', anaesthetistId: null, approval: null, assessment: null });
  assert.deepEqual(readinessGaps(op), ['Consent for surgery', 'Anaesthesia consent', 'Anaesthetist assigned', 'Anaesthesia assessment signed', 'Approved by anaesthetist']);
  assert.deepEqual(readinessGaps(op, 'complete'), ['Consent for surgery', 'Anaesthesia consent'], 'Completing checks consent only');
  const outside = { ...op, priority: 'Elective', category: 'Outside operating centre', preparation: { indication: {}, findings: {}, consent: {} } };
  assert.deepEqual(readinessGaps(outside), [], 'Local anaesthesia by the operator needs no anaesthesia items');
  assert.deepEqual(unmetPreconditions({ ...outside, anaesthetistId: 'demo-liis' }, seedConfig), ['Anaesthesia assessment signed', 'Approved by anaesthetist', 'Required preparations done']);
  const items = readiness({ patientId: 'P1', fields: { side: 'Not applicable' }, preparation: {}, assessment: { signedAt: local('10:00'), lastSolids: local('00:00') } }, { record: { medications: [{ drugId: 'apixaban', status: 'Active' }] }, orders: [], labResults: [] });
  assert.equal(items.find(item => item.label === 'Timing of the last anticoagulant dose').done, false, 'An anticoagulant on the chart needs its last dose timed');
  assert.deepEqual(completionMissing({ events: [], note: null, counts: null }), ['Patient out of operating room', 'Signed operation note']);
  assert.deepEqual(completionMissing({ events: [{ key: 'out-room', time: local('10:00') }], note: { signedAt: local('10:00') }, counts: { before: { swabs: 10 }, end: { swabs: 9 } } }), ['Explanation of the count discrepancy']);
  const implant = { source: 'manual', itemId: 'mesh', quantity: 1, lot: '', serial: '', expiry: null };
  assert.throws(() => draftMaterial(implant, seedConfig), /lot or serial number of an implant/);
  assert.throws(() => draftMaterial({ ...implant, lot: 'L1', noTraceReason: 'Label unreadable' }, seedConfig), /Leave lot and serial empty/);
  assert.equal(draftMaterial({ ...implant, noTraceReason: 'Label unreadable' }, seedConfig).noTraceReason, 'Label unreadable');
  const now = local('10:40'), assessment = { asa: 'II', airway: 'II', plannedForm: 'ga-ett', risks: '', recommendations: '', fields: {} };
  assert.throws(() => draftAssessment({ ...assessment, lastSolids: local('11:00') }, { config: seedConfig, sign: false, now }), /last ate/);
  assert.throws(() => draftAssessment({ ...assessment, anticoagulantAt: local('08:00') }, { config: seedConfig, sign: false, now }), /Name the anticoagulant/);
  assert.equal(draftAssessment({ ...assessment, airway: 'Not assessable' }, { config: seedConfig, sign: true }).airway, 'Not assessable');
  assert.throws(() => draftAssessment({ ...assessment, airway: 'V' }, { config: seedConfig, sign: true }), /Mallampati/);
});

test('the theatre team documents one case at once; corrected timestamps, specimens and implants keep their trail', async () => {
  const app = await withOperations(caseFrom({ id: 'OP-OPEN', status: 'In progress', theatreId: 'OR1', start: local('08:30'), anaesthetistId: 'demo-liis', nurseId: 'demo-jaana', events: [] }));
  try {
    const [mart, liis, jaana] = [await app.as('demo-mart'), await app.as('demo-liis'), await app.as('demo-jaana')];
    // Everyone opened the case at version 1: adding entries is not refused by the others' saves.
    const post = (user, action, body) => user(`/operations/OP-OPEN/${action}`, 'POST', { ...body, expectedVersion: 1 });
    const ok = async (user, action, body) => { const response = await post(user, action, body); assert.equal(response.status, 200, `${action}: ${response.data.error}`); return response; };
    await ok(jaana, 'event', { key: 'in-room', time: local('08:40') });
    const baselineCount = { phase: 'before', swabs: 20, needles: 6, instruments: 38, explanation: '' };
    await ok(jaana, 'counts', baselineCount);
    assert.equal((await post(jaana, 'counts', { ...baselineCount, needles: 5 })).status, 409, 'A stale count cannot overwrite an existing phase');
    assert.equal((await post(jaana, 'counts', { ...baselineCount, phase: 'closure', explanation: 'Recounted' })).status, 409, 'An explanation affects the whole case');
    const withClosure = opIn(await ok(jaana, 'counts', { ...baselineCount, phase: 'closure' }), 'OP-OPEN');
    assert.deepEqual([withClosure.counts.before.swabs, withClosure.counts.closure.needles], [20, 6]);
    await ok(liis, 'form', { formId: 'ga-ett', time: local('08:45') });
    await ok(liis, 'drug', { drug: 'Propofol', dose: 150, unit: 'mg', time: local('08:46') });
    await ok(mart, 'event', { key: 'incision', time: local('09:10') });
    let op = opIn(await ok(jaana, 'event', { key: 'closure', time: local('10:25') }), 'OP-OPEN');
    assert.deepEqual([op.anaesthesia.drugs.length, op.events.map(item => item.key)], [1, ['in-room', 'incision', 'closure']]);
    const stale = await post(liis, 'assess', { asa: 'II', airway: 'II', plannedForm: 'ga-ett', risks: '', recommendations: '', fields: {}, sign: false });
    assert.deepEqual([stale.status, stale.data.code], [409, 'version_conflict'], 'Replacing a section still needs the current version');

    assert.equal((await post(jaana, 'event-correct', { key: 'closure', time: local('09:35'), reason: '' })).status, 400, 'A reason is required');
    assert.equal((await post(jaana, 'event-correct', { key: 'out-room', time: local('09:35'), reason: 'Typo' })).status, 409, 'Only recorded timestamps');
    const closure = opIn(await ok(jaana, 'event-correct', { key: 'closure', time: local('09:35'), reason: 'Entered at the end of the case' }), 'OP-OPEN').events.find(item => item.key === 'closure');
    assert.deepEqual([closure.time, closure.corrections[0].from, closure.corrections[0].by], [local('09:35'), local('10:25'), 'Jaana Ilves']);
    const history = (await mart(`/patients/${maya}/history`)).data.history;
    assert.ok(history.some(item => item.action === 'operation.event-correct' && item.before.events.some(event => event.key === 'closure' && event.time === local('10:25'))), 'The audit keeps the original time');

    // Specimens: corrected in place with their pathology order, removed with it, locked once sent; culture goes to microbiology.
    let response = await ok(jaana, 'specimens', { specimens: [{ site: 'Gallbladder', side: 'Not applicable', container: 'A1', material: 'Gallbladder' }, { site: 'Lymph node', side: 'Right', container: 'A2', material: 'Node' }, { site: 'Drain', side: 'Not applicable', container: 'M1', material: 'Pus', examination: 'culture' }] });
    const [first, second, culture] = opIn(response, 'OP-OPEN').specimens.map(item => item.orderId);
    assert.deepEqual(response.data.orders.find(item => item.id === culture).testIds, ['culture']);
    const correction = { container: 'A1', specimen: { site: 'Gallbladder and cystic duct', side: 'Not applicable', container: 'A1-B', material: 'Gallbladder' }, reason: 'Wrong container label' };
    assert.equal((await post(jaana, 'specimen-correct', { ...correction, reason: '' })).status, 400, 'A reason is required');
    assert.equal((await post(jaana, 'specimen-correct', { ...correction, specimen: { ...correction.specimen, container: 'A2' } })).status, 400, 'Containers stay unique');
    response = await ok(jaana, 'specimen-correct', correction);
    const specimen = opIn(response, 'OP-OPEN').specimens[0], order = response.data.orders.find(item => item.id === first);
    assert.deepEqual([specimen.container, specimen.orderId, specimen.corrections[0].reason], ['A1-B', first, 'Wrong container label']);
    assert.deepEqual([order.status, order.surgicalSpecimen], ['ordered', correction.specimen], 'The pathology order follows, no new order');
    const premature = await post(jaana, 'specimen-transfer', { container: 'A1-B', time: local('09:00') });
    assert.equal(premature.status, 400, 'Dispatch cannot precede collection');
    await ok(jaana, 'specimen-transfer', { container: 'A1-B' });
    assert.equal((await post(jaana, 'specimen-correct', { ...correction, container: 'A1-B', specimen: { ...correction.specimen, site: 'Gallbladder' } })).status, 409, 'Sent to pathology');
    response = await ok(jaana, 'specimen-remove', { container: 'A2' });
    assert.deepEqual(opIn(response, 'OP-OPEN').specimens.map(item => item.container), ['A1-B', 'M1']);
    assert.equal(response.data.orders.find(item => item.id === second).status, 'cancelled', 'The order goes with a row entered by mistake');

    // Implants outside the catalogue need a lot or serial number, or the reason why it cannot be read.
    const implant = { source: 'manual', itemId: 'other', label: 'Bipolar head 48 mm (loan set)', quantity: 1, lot: '', serial: 'BH-48-0091', expiry: null };
    assert.equal((await post(jaana, 'material', { ...implant, serial: '' })).status, 400);
    op = opIn(await ok(jaana, 'material', implant), 'OP-OPEN');
    assert.deepEqual(['label', 'kind', 'serial', 'itemId'].map(key => op.materials.at(-1)[key]), ['Bipolar head 48 mm (loan set)', 'Implant', 'BH-48-0091', null]);
    op = opIn(await ok(jaana, 'material', { source: 'manual', itemId: 'mesh', quantity: 1, lot: '', serial: '', expiry: null, noTraceReason: 'Label torn, unreadable' }), 'OP-OPEN');
    assert.equal(op.materials.at(-1).noTraceReason, 'Label torn, unreadable');
  } finally { await app.close(); }
});

test('the anaesthetist edits premedication for the ward and signs a structured assessment; a nurse cannot sign it', async () => {
  const app = await fixture();
  try {
    const liis = await app.as('demo-liis'), jaana = await app.as('demo-jaana'), route = action => `/operations/OP-MAYA-CHOLE/${action}`;
    const lines = [{ text: 'Midazolam 3.75 mg orally', timing: 'on-call' }, { text: 'Paracetamol 1 g orally 1 hour before surgery', timing: 'plan' }];
    assert.equal((await liis(route('premedicate'), 'POST', { setId: 'standard', items: lines.slice(0, 1), expectedVersion: 1 })).status, 400, 'Every line of the set');
    let response = await liis(route('premedicate'), 'POST', { setId: 'standard', items: lines, expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(opIn(response, 'OP-MAYA-CHOLE').premedication[0].items.map(item => item.timing), ['on-call', 'plan']);
    assert.ok(response.data.tasks.some(task => task.label === 'Premedication' && task.body.startsWith('Midazolam 3.75 mg orally · On call to theatre')), 'The ward task carries the edited dose and timing');
    const body = { asa: 'II', airway: 'Not assessable', plannedForm: 'ga-ett', risks: '', recommendations: '', fields: {}, sign: true, lastSolids: local('00:00'), anticoagulant: 'Enoxaparin 40 mg', anticoagulantAt: local('07:00'), expectedVersion: 2 };
    assert.equal((await jaana(route('assess'), 'POST', body)).status, 403, 'Only an anaesthetist signs');
    assert.equal((await liis(route('assess'), 'POST', { ...body, airway: 'V' })).status, 400);
    response = await liis(route('assess'), 'POST', body);
    assert.equal(response.status, 200, response.data.error);
    const assessment = opIn(response, 'OP-MAYA-CHOLE').assessment;
    assert.deepEqual([assessment.airway, assessment.lastSolids, assessment.anticoagulantAt, Boolean(assessment.signedAt)], ['Not assessable', local('00:00'), local('07:00'), true]);
  } finally { await app.close(); }
});

test('a caesarean request by category: anaesthetists read elective requests, category 1 calls the on-call anaesthetist, confirming without readiness needs a reason', async () => {
  const app = await fixture();
  try {
    const helen = await app.as('demo-helenorg'), liis = await app.as('demo-liis'), marko = await app.as('demo-marko');
    await helen(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    const called = response => response.data.tasks.filter(task => task.assignedTo === 'demo-liis' && task.label === 'Emergency operation: anaesthetist called').length;
    const restricted = async user => (await user('/workspace')).data.records.find(item => item.patient.id === nora).restricted;
    const request = { patientId: nora, encounterId: 'current', priority: 'Elective', urgency: 'Category 4 (elective)', serviceId: 'caesarean', surgeonId: 'demo-helenorg', desiredDate: '2026-12-10', indication: 'Planned caesarean', isolation: false, diagnosisCode: null, fields: {} };
    assert.equal((await helen('/operations', 'POST', { ...request, serviceId: 'hernia' })).status, 400, 'Categories only for a caesarean');
    assert.equal((await helen('/operations', 'POST', { ...request, urgency: 'Category 1 (within 30 min)' })).status, 400, 'Category 1 is not elective');
    assert.ok(await restricted(liis));
    let response = await helen('/operations', 'POST', request);
    assert.equal(response.status, 200, response.data.error);
    assert.equal(called(response), 0, 'An elective request calls nobody');
    assert.ok(!await restricted(liis), 'Every anaesthetist reads the chart for the pre-assessment');
    assert.ok(await restricted(marko), 'A doctor outside anaesthesia gets no access from the request');
    assert.equal((await marko(`/patients/${nora}/access`, 'POST', {})).status, 400);

    const emergency = { ...request, priority: 'Emergency', urgency: 'Category 1 (within 30 min)', desiredDate: '2026-12-04' };
    response = await helen('/operations', 'POST', emergency);
    assert.deepEqual([response.status, response.data.code], [409, 'duplicate'], 'An open caesarean request exists');
    response = await helen('/operations', 'POST', { ...emergency, duplicateReason: 'Fetal bradycardia' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(called(response), 1);
    let op = response.data.orIcu.operations.at(-1);
    const prepare = body => helen(`/operations/${op.id}/prepare`, 'POST', { expectedVersion: op.version, ...body });
    assert.equal((await prepare({ itemId: 'consent', done: true, givenBy: 'Patient', method: 'Shouted' })).status, 400);
    op = opIn(await prepare({ itemId: 'consent', done: true, givenBy: 'Patient', method: 'Verbal' }), op.id);
    assert.deepEqual([op.preparation.consent.givenBy, op.preparation.consent.method, op.preparation.consent.by], ['Patient', 'Verbal', 'Helen Org']);
    response = await liis(`/operations/${op.id}/plan`, 'POST', { theatreId: 'OR3', start: '2026-12-04T08:30:00.000Z', surgeonId: 'demo-helenorg', anaesthetistId: 'demo-liis', nurseId: null, nurseName: '', equipmentIds: [], expectedVersion: op.version });
    assert.equal(response.status, 200, response.data.error);
    op = opIn(response, op.id);
    response = await liis(`/operations/${op.id}/confirm`, 'POST', { expectedVersion: op.version });
    assert.equal(response.status, 409);
    assert.ok(!response.data.gaps.includes('Consent for surgery'), 'Recorded consent satisfies the check');
    op = opIn(await liis(`/operations/${op.id}/confirm`, 'POST', { override: 'Category 1 caesarean at night', expectedVersion: op.version }), op.id);
    assert.deepEqual([op.status, op.confirmation.by, op.confirmation.override.override], ['Scheduled', 'Liis Saar', 'Category 1 caesarean at night']);
  } finally { await app.close(); }
});

test('the first documented step of an emergency confirms it with the gaps logged; consent still gates completion', async () => {
  const emergency = caseFrom({ id: 'OP-EMERG', priority: 'Emergency', urgency: 'Immediate', theatreId: null, start: null, anaesthetistId: null });
  const app = await withOperations(emergency, caseFrom({ id: 'OP-ELECT' }));
  try {
    const [jaana, mart, indrek] = [await app.as('demo-jaana'), await app.as('demo-mart'), await app.as('demo-indrek')];
    let version = 1;
    const call = (user, action, body = {}, id = 'OP-EMERG') => user(`/operations/${id}/${action}`, 'POST', { ...body, expectedVersion: id === 'OP-EMERG' ? version : 1 });
    const ok = async (user, action, body) => { const response = await call(user, action, body); assert.equal(response.status, 200, `${action}: ${response.data.error}`); version++; return opIn(response, 'OP-EMERG'); };
    assert.equal((await call(indrek, 'event', { key: 'in-room', time: local('09:05') })).status, 403, 'A radiologist does not document in the operating centre');
    assert.equal((await call(jaana, 'event', { key: 'no-such-event' })).status, 400);
    assert.equal((await call(jaana, 'prepare', { itemId: 'consent', done: true, na: true })).status, 400, 'Consent is never not applicable');
    assert.equal(opIn(await jaana('/workspace'), 'OP-EMERG').status, 'Requested', 'A refused entry confirms nothing');

    let op = await ok(jaana, 'event', { key: 'in-room', time: local('09:05') });
    assert.deepEqual([op.status, op.theatreId, op.start, op.confirmation.by, op.confirmation.override.override], ['In progress', 'OR3', local('09:05'), 'Jaana Ilves', 'Emergency: documented as it happened'], 'The back-dated first event, not now, gives the start');
    assert.deepEqual(op.confirmation.override.gaps, readinessGaps(emergency), 'The missing readiness items are logged');
    await ok(jaana, 'event', { key: 'out-room', time: local('09:50') });
    await ok(mart, 'note', { primary: 'JKA21', secondary: [], description: 'Done.', fields: {}, sign: true });
    const refused = await call(mart, 'complete');
    assert.deepEqual([refused.status, refused.data.code, refused.data.gaps.includes('Consent for surgery')], [409, 'readiness', true]);
    op = await ok(mart, 'complete', { override: 'Consent given verbally, form to follow' });
    assert.equal(op.completionOverride.reason, 'Consent given verbally, form to follow');

    // An elective request still waits for confirmation into the plan; the ward may report it ready meanwhile.
    assert.equal((await call(jaana, 'event', { key: 'in-room', time: local('09:05') }, 'OP-ELECT')).status, 409);
    const ready = await call(jaana, 'event', { key: 'ready-ward', time: local('09:00') }, 'OP-ELECT');
    assert.equal(opIn(ready, 'OP-ELECT').status, 'Requested', ready.data.error);
  } finally { await app.close(); }
});

test('ward readiness does not begin surgery or prevent postponement, and a new day requires fresh bedside preparation', async () => {
  const prior = { by: 'Ward nurse', at: local('08:15') };
  const makeCase = id => caseFrom({ id, status: 'Scheduled', theatreId: 'OR1', start: local('12:00'), events: [],
    confirmation: prior, preparation: { consent: prior, fasting: prior, 'preop-obs': prior, site: prior, 'id-band': prior, removables: prior } });
  const app = await withOperations(makeCase('OP-WARD'), makeCase('OP-STARTED'));
  try {
    const mart = await app.as('demo-mart'), nurse = await app.as('demo-jaana');
    const event = (id, key) => nurse('/operations/' + id + '/event', 'POST', { key, time: local('09:00'), expectedVersion: 1 });
    const ready = await event('OP-WARD', 'ready-ward');
    assert.equal(ready.status, 200, ready.data.error);
    assert.equal(opIn(ready, 'OP-WARD').status, 'Scheduled');
    const plan = { theatreId: 'OR1', start: local('13:00'), surgeonId: 'demo-mart', anaesthetistId: 'demo-liis', nurseId: 'demo-jaana', equipmentIds: [], expectedVersion: 2, reason: 'Delayed by emergency' };
    const sameDay = await mart('/operations/OP-WARD/plan', 'POST', plan);
    assert.equal(sameDay.status, 200, sameDay.data.error);
    assert.equal(opIn(sameDay, 'OP-WARD').events[0].key, 'ready-ward');
    const later = await mart('/operations/OP-WARD/plan', 'POST', { ...plan, start: '2026-12-07T10:00:00.000Z', expectedVersion: 3 });
    assert.equal(later.status, 200, later.data.error);
    const changed = opIn(later, 'OP-WARD');
    assert.deepEqual(changed.preparation, { consent: prior });
    assert.equal(changed.events.length, 0);
    assert.deepEqual(changed.planChanges.at(-1).priorChecks.preparation.fasting, prior);
    assert.equal(changed.planChanges.at(-1).priorChecks.ready.time, local('09:00'));
    const started = await event('OP-STARTED', 'in-room');
    assert.equal(opIn(started, 'OP-STARTED').status, 'In progress');
    assert.equal((await mart('/operations/OP-STARTED/plan', 'POST', plan)).status, 409);
  } finally { await app.close(); }
});

test('moving or cancelling an operation tasks the team in Tallinn time, never the person acting; a cancellation needs a reason', async () => {
  const app = await withOperations(caseFrom({ id: 'OP-TEAM', surgeonId: 'demo-mart', anaesthetistId: 'demo-liis', nurseId: 'demo-jaana', theatreId: 'OR1', start: local('12:00') }));
  try {
    const mart = await app.as('demo-mart'), isoInstant = /\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(\.\d+)?Z/;
    const tasks = (response, label) => response.data.tasks.filter(task => task.label === label && task.patientId === maya);
    let response = await mart('/operations/OP-TEAM/plan', 'POST', { theatreId: 'OR1', start: local('13:00'), surgeonId: 'demo-mart', anaesthetistId: 'demo-liis', nurseId: 'demo-jaana', nurseName: '', equipmentIds: [], reason: 'Previous case overran', expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    const moved = tasks(response, 'Operation plan changed');
    assert.ok(moved.some(task => task.assignedTo === 'demo-jaana') && !moved.some(task => task.assignedTo === 'demo-mart'));
    assert.ok(moved.every(task => task.body.includes('12:00 → 2026-12-04 13:00') && !isoInstant.test(task.body)), moved.map(task => task.body).join(' | '));
    const cancel = body => mart('/operations/OP-TEAM/cancel', 'POST', { ...body, expectedVersion: 2 });
    assert.equal((await cancel({})).status, 400, 'Neither a category nor a detail');
    assert.equal((await cancel({ reasonId: 'nonsense' })).status, 400);
    response = await cancel({ reasonId: 'emergency' });
    assert.equal(response.status, 200, response.data.error);
    const op = opIn(response, 'OP-TEAM'), cancelled = tasks(response, 'Operation cancelled');
    assert.ok(tasks(response, 'Operation plan changed').every(task => task.status === 'Cancelled' && task.operationId === op.id));
    assert.ok(cancelled.every(task => task.status === 'open'));
    assert.deepEqual([op.status, op.cancellation.reason], ['Cancelled', 'Room taken by an emergency']);
    assert.ok(['demo-liis', 'demo-jaana'].every(id => cancelled.some(task => task.assignedTo === id)) && !cancelled.some(task => task.assignedTo === 'demo-mart'));
    assert.ok(cancelled.every(task => !isoInstant.test(task.body) && task.body.includes('13:00')));
  } finally { await app.close(); }
});

test('procedures outside the operating centre: a radiologist books them without anaesthesia, and a signed procedure note completes the bedside case', async () => {
  const outside = caseFrom({ id: 'OP-OUT', serviceId: 'hd-catheter-tunnelled', label: 'Tunnelled haemodialysis catheter insertion', category: 'Outside operating centre', ncsp: 'PAP20', hif: '7116', minutes: 45, cleaning: 10, theatreId: 'ANGIO' });
  const drain = { ...structuredClone(seedOperations.find(op => op.id === 'OP-MAYA-CHOLE')), id: 'OP-DRAIN', serviceId: 'chest-drain', label: 'Chest drain insertion', category: 'Outside operating centre', ncsp: 'GAA10', hif: '7133', minutes: 30, cleaning: 5, priority: 'Emergency', urgency: 'Immediate', theatreId: null, start: null, anaesthetistId: null, preparation: {}, version: 1 };
  const app = await withOperations(outside, drain);
  try {
    const indrek = await app.as('demo-indrek'), eleri = await app.as('demo-eleri'), doctor = await app.as('demo-andres');
    let version = 1;
    const ok = async (action, body = {}) => { const response = await indrek(`/operations/OP-OUT/${action}`, 'POST', { ...body, expectedVersion: version }); assert.equal(response.status, 200, `${action}: ${response.data.error}`); version++; return opIn(response, 'OP-OUT'); };
    assert.equal((await indrek('/operations/OP-OUT/approve', 'POST', { expectedVersion: 1 })).status, 403);
    await ok('plan', { theatreId: 'ANGIO', start: local('11:00'), surgeonId: 'demo-indrek', anaesthetistId: null, nurseId: null, nurseName: 'Angiography nurse', equipmentIds: [] });
    for (const itemId of ['indication', 'findings']) await ok('prepare', { itemId, done: true });
    await ok('prepare', { itemId: 'consent', done: true, givenBy: 'Patient' });
    assert.equal((await ok('confirm')).status, 'Scheduled', 'No anaesthesia preconditions under local anaesthesia');
    // A radiologist may book an emergency team; each newly booked member is called in.
    let response = await eleri('/operations', 'POST', { patientId: maya, encounterId: 'current', priority: 'Emergency', urgency: 'Immediate', serviceId: 'cerebral-thrombectomy', surgeonId: 'demo-indrek', desiredDate: '2026-12-04', indication: 'M1 occlusion', isolation: false, diagnosisCode: null, fields: {} });
    assert.equal(response.status, 200, response.data.error);
    const thrombectomy = response.data.orIcu.operations.at(-1);
    const book = (user, nurseId, version) => user(`/operations/${thrombectomy.id}/plan`, 'POST', { theatreId: 'ANGIO', start: local('23:30'), surgeonId: 'demo-indrek', anaesthetistId: 'demo-liis', nurseId, nurseName: '', equipmentIds: [], expectedVersion: version });
    response = await book(indrek, 'demo-jaana', thrombectomy.version);
    assert.equal(response.status, 200, response.data.error);
    response = await book(eleri, 'demo-piret', thrombectomy.version + 1);
    assert.ok(response.data.tasks.some(task => task.assignedTo === 'demo-piret' && task.label === 'Emergency procedure: you are called in'), response.data.error);

    // Signing a procedure note offers the open bedside case and completes it through the case's own rules.
    const note = extra => ({ patientId: maya, encounterId: 'current', kind: 'procedure', body: 'Procedure: Chest drain insertion\nTechnique and findings: 28 Fr drain, 5th intercostal space.', status: 'Signed', operationId: 'OP-DRAIN', ...extra });
    const notes = response => response.data.records.find(item => item.patient.id === maya).notes.filter(item => item.kind === 'procedure');
    response = await doctor('/workspace');
    const offered = openProcedureCases(response.data.orIcu.operations, maya).map(op => op.id);
    assert.ok(offered.includes('OP-DRAIN') && !offered.includes('OP-MAYA-CHOLE'), 'Open cases outside the operating centre are offered, theatre operations are not');
    response = await doctor('/notes', 'POST', note());
    assert.deepEqual([response.status, response.data.code], [409, 'readiness'], 'Missing consent refuses');
    response = await doctor('/workspace');
    assert.deepEqual([opIn(response, 'OP-DRAIN').status, notes(response).length], ['Requested', 0], 'Nothing is saved');
    const revoke = revokes => doctor('/admin/users/demo-andres', 'PUT', { roles: ['doctor'], admin: true, headOf: null, grants: [], revokes, idleMinutes: null });
    assert.equal((await revoke(['admit'])).status, 200);
    assert.equal((await doctor('/notes', 'POST', note({ operationOverride: 'Emergency without capacity' }))).status, 403, 'The right to complete operations is checked');
    assert.equal((await revoke([])).status, 200);
    response = await doctor('/notes', 'POST', note({ operationOverride: 'Emergency without capacity' }));
    assert.equal(response.status, 200, response.data.error);
    const op = opIn(response, 'OP-DRAIN');
    assert.deepEqual([op.status, notes(response)[0].operationId, op.completionOverride.reason], ['Completed', 'OP-DRAIN', 'Emergency without capacity']);
    assert.ok(op.services.some(item => item.code === '7133' && item.trigger === 'Operation completed'), 'The service is billed');
    assert.ok((await doctor(`/patients/${maya}/history`)).data.history.some(item => item.action === 'operation.complete'));
    assert.equal((await doctor('/notes', 'POST', note())).status, 400, 'A completed case is no longer offered');
  } finally { await app.close(); }
});

test('bedside monitor and device-interface observations belong to the stay and lead the header', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), doctor = await app.as('demo-andres'), clerk = await app.as('demo-kai');
    assert.equal((await nurse(`/patients/${leo}/details/careProfile`, 'PUT', { value: 'Intensive care' })).status, 200);
    assert.equal((await nurse(`/icu/${leo}/monitor-link`, 'POST', { action: 'link', deviceId: 'monitor-1', wristband: leo, expectedVersion: 0 })).status, 200);
    assert.equal((await clerk(`/icu/${leo}/monitor`, 'POST', {})).status, 403, 'No import without ICU documentation rights');
    let response = await nurse(`/icu/${leo}/monitor`, 'POST', {});
    assert.equal(response.status, 200, response.data.error);
    let record = response.data.records.find(item => item.patient.id === leo);
    const binding = response.data.orIcu.icu.find(item => item.kind === 'monitorBinding' && item.patientId === leo);
    const imported = record.vitals.filter(item => item.source?.includes(binding.deviceLabel)).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
    assert.ok(imported.length && imported.every(set => set.encounterId === binding.encounterId), 'Monitor sets belong to the stay');
    const stay = chartEncounterId(record), newest = imported.at(-1);
    assert.ok(encounterObservationRecord(record, stay).vitals.some(item => item.id === newest.id));
    assert.equal(patientContext(record, { encounterId: stay, now: newest.time }).vital.id, newest.id, 'The header shows the monitor set');

    const patient = (await doctor('/workspace')).data.records.find(item => item.patient.id === maya).patient;
    const stamp = new Date(Date.parse(demoNow) - 20 * 60000).toISOString().replace(/\D/g, '').slice(0, 14);
    response = await doctor('/interfaces/monitor/messages', 'POST', { message: `MSH|^~\\&|MON|DEMO|EHR|H|${stamp}||ORU^R01|M1|P|2.5\nPID|1||${patient.personalCode}^^^EE^NI\nOBR|1||M|||${stamp}\nOBX|1|NM|8867-4||91|/min|||||F` });
    assert.equal(response.data.interop.messages.at(-1).status, 'Processed', response.data.interop.messages.at(-1).reason);
    record = response.data.records.find(item => item.patient.id === maya);
    const device = record.vitals.find(item => item.source?.includes('device interface'));
    assert.equal(device.encounterId, chartEncounterId(record), 'A device-interface set is filed under the active stay');
  } finally { await app.close(); }
});

test('a postponed booking transfers only to the same patient’s active readmission with fresh readiness', async () => {
  const prior = { by: 'Ward nurse', at: local('08:15') };
  const op = caseFrom({ id: 'OP-POSTPONED', status: 'Scheduled', theatreId: 'OR1', start: '2026-12-07T10:00:00.000Z',
    approval: prior, confirmation: prior, events: [{ key: 'ready-ward', time: prior.at }], preparation: { consent: prior }, assessment: { signedAt: prior.at } });
  const app = await withOperations(op, { ...op, id: 'OP-OTHER', note: { description: 'Existing documentation' } });
  try {
    const doctor = await app.as('demo-mart'), nurse = await app.as('demo-jaana');
    const base = '/patients/' + maya + '/encounters', route = '/operations/' + op.id;
    const link = (user, encounterId, id = op.id) => user('/operations/' + id + '/readmit', 'POST', { encounterId, expectedVersion: 1 });
    const close = await doctor(base + '/current/discharge', 'POST', { destination: 'Home', confirmWarnings: true });
    assert.equal(close.status, 200, close.data.error);
    const start = () => doctor(route + '/event', 'POST', { key: 'in-room', expectedVersion: 1 });
    assert.equal((await start()).status, 409);
    assert.equal((await link(doctor, 'current')).status, 409);
    const admitted = await doctor(base, 'POST', { type: 'Inpatient', ward: 'Ward 4B', bed: null, reason: 'Delayed surgery', responsibleUserId: 'demo-mart' });
    assert.equal(admitted.status, 200, admitted.data.error);
    const stay = admitted.data.records.find(row => row.patient.id === maya).encounters.find(row => row.type === 'Inpatient' && row.status === 'Active');
    assert.equal((await start()).status, 409);
    assert.equal((await link(nurse, stay.id)).status, 403);
    assert.equal((await link(doctor, 'another-patient')).status, 409);
    assert.equal((await link(doctor, stay.id, 'OP-OTHER')).status, 409);
    const linked = await link(doctor, stay.id);
    assert.equal(linked.status, 200, linked.data.error);
    const saved = opIn(linked, op.id);
    assert.deepEqual([saved.encounterId, saved.start, saved.status, saved.preparation, saved.events, saved.approval, saved.confirmation, saved.assessment],
      [stay.id, op.start, 'Requested', {}, [], null, null, null]);
    assert.equal(saved.admissionChanges[0].from, 'current');
    assert.equal(opIn(linked, 'OP-OTHER').encounterId, 'current');
    assert.equal((await doctor(route + '/event', 'POST', { key: 'ready-ward', time: local('09:00'), expectedVersion: 2 })).status, 400);
    assert.equal((await doctor(route + '/prepare', 'POST', { itemId: 'consent', done: true, expectedVersion: 1 })).status, 409);
    assert.equal((await doctor(route + '/prepare', 'POST', { itemId: 'consent', done: true, expectedVersion: 2 })).status, 200);
  } finally { await app.close(); }
});

test('completing an emergency withdraws only its own open calls and keeps other work actionable', async () => {
  const app = await withOperations(...['OP-CALL-A', 'OP-CALL-B'].map(id => caseFrom({ id, priority: 'Emergency', urgency: 'Immediate' })));
  try {
    const doctor = await app.as('demo-mart'), liis = await app.as('demo-liis');
    const plan = { theatreId: 'OR1', surgeonId: 'demo-mart', anaesthetistId: 'demo-liis', nurseId: 'demo-jaana', equipmentIds: [], expectedVersion: 1 };
    const manual = await doctor('/tasks', 'POST', { patientId: maya, assignedTo: 'demo-liis', label: 'Emergency operation: anaesthetist called', priority: 'High', dueAt: local('10:00') });
    assert.equal(manual.status, 200, manual.data.error);
    const act = async (id, action, body) => {
      const result = await doctor('/operations/' + id + '/' + action, 'POST', body);
      assert.equal(result.status, 200, result.data.error);
      return result.data.tasks;
    };
    await act('OP-CALL-A', 'plan', { ...plan, start: local('11:00') });
    await act('OP-CALL-B', 'plan', { ...plan, start: local('12:00') });
    await act('OP-CALL-A', 'event', { key: 'out-room', expectedVersion: 2 });
    await act('OP-CALL-A', 'note', { primary: 'JKA21', secondary: [], description: 'Done.', fields: {}, sign: true, expectedVersion: 3 });
    const tasks = await act('OP-CALL-A', 'complete', { override: 'Verbal consent recorded', expectedVersion: 4 });
    const calls = tasks.filter(task => task.operationId === 'OP-CALL-A');
    assert.equal(calls.length, 2);
    assert.ok(calls.every(task => task.status === 'Cancelled' && task.cancelReason === 'Operation completed' && !task.outcome));
    assert.equal(tasks.filter(task => task.operationId === 'OP-CALL-B' && task.status === 'open').length, 2);
    assert.ok(tasks.some(task => !task.operationId && task.label === 'Emergency operation: anaesthetist called' && task.status === 'open'));
    const call = calls.find(task => task.assignedTo === 'demo-liis');
    assert.equal((await liis('/tasks/' + call.id + '/reopen', 'POST', { expectedVersion: call.version })).status, 409);
  } finally { await app.close(); }
});
