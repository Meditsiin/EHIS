import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { patientRecords } from '../ehr/model.js';
import { staff } from '../ehr/care-teams.js';
import {
  seedConfig, seedOperations, blankCase, checkCatalogue, checkFields, draftRequest, operationConflicts, unmetPreconditions, intervals, deviceSamples, parseBarcode, draftMaterial,
  tissItems, checkTiss, anaesthesiaMissing, phaseOf, assessmentPrefill, theatreStatistics, searchImplants, monitorSets, isIntensiveCare, hasIntensiveCare, servicesFor, draftCount, countDiscrepancies, endoscopyCases,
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

test('recovery discharge can restore the earlier ward while its bed is still awaiting allocation', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    let response = await nurse(`/patients/${maya}/details/location`, 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 4B', bed: null } });
    assert.equal(response.status, 200, response.data.error);
    const op = { ...structuredClone(seedOperations[0]), id: 'OP-BEDLESS', encounterId: 'current', events: [], version: 1 };
    const db = new PostgresDatabase(app.databasePath);
    try { db.prepare('INSERT INTO operations (id,data) VALUES (?,?)').run(op.id, JSON.stringify(op)); } finally { db.close(); }
    response = await nurse(`/operations/${op.id}/event`, 'POST', { key: 'recovery-arrival', time: local('10:20'), expectedVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.records.find(item => item.patient.id === maya).patient.location.ward, 'Recovery');
    response = await nurse(`/operations/${op.id}/event`, 'POST', { key: 'recovery-discharge', time: local('10:25'), destination: 'ward', expectedVersion: 2 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.records.find(item => item.patient.id === maya).patient.location, { setting: 'Inpatient', ward: 'Ward 4B', bed: null });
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
    const request = { patientId: leo, encounterId: 'current', priority: 'Elective', urgency: null, serviceId: 'hernia', surgeonId: 'demo-mart', desiredDate: '2026-12-04', indication: 'Inguinal hernia', isolation: true, diagnosisCode: null, fields: {} };
    assert.equal((await jamie('/operations', 'POST', request)).status, 403);
    assert.equal((await alex('/operations', 'POST', { ...request, priority: 'Urgent' })).status, 400);
    response = await alex('/operations', 'POST', request);
    assert.equal(response.status, 200);
    let hernia = response.data.orIcu.operations.find(item => item.id === 'OP-000001');
    assert.deepEqual([hernia.status, hernia.requestedBy, hernia.isolation], ['Requested', 'Andres Mägi', true]);

    // Both planned into operating room 1 at overlapping times by the nurse coordinator.
    const plan = { theatreId: 'OR1', start: local('09:00'), surgeonId: 'demo-mart', anaesthetistId: 'demo-liis', nurseId: 'demo-piret', equipmentIds: [] };
    response = await jamie('/operations/OP-MAYA-CHOLE/plan', 'POST', { ...plan, expectedVersion: 1 });
    assert.equal(response.status, 200);
    response = await jamie('/operations/OP-000001/plan', 'POST', { ...plan, start: local('10:00'), surgeonId: 'demo-siim', expectedVersion: 1 });
    assert.equal(response.status, 200);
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
    const normalOccupant = await jamie(`/icu/${maya}/tiss`, 'POST', { date: '2026-12-04', items: ['t1-1'] });
    assert.equal(normalOccupant.status, 409, 'An ICU bed does not give a general-care patient the intensive profile');
    assert.match(normalOccupant.data.error, /intensive care profile/);
    for (const patientId of [maya, leo]) {
      response = await jamie(`/patients/${patientId}/details/careProfile`, 'PUT', { value: 'Intensive care' });
      assert.equal(response.status, 200);
    }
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
