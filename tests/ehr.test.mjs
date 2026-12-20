import test from 'node:test';
import assert from 'node:assert/strict';
import { doseAllowed, sameRoute, hospitalStop, parseCommand, draftOrder, confirmOrder, draftOrderSeries, confirmOrderSeries, patient, patientRecords, schedule, panels, observations, tests, imaging, demoNow, getCareEvents, updateCareEvent, tallinnTimeToISO } from '../ehr/model.js';
import { documentationTypes, documentationType, defaultDocumentationType, caseForm } from '../ehr/documents.js';

test('EHR planned local times use Tallinn offsets and reject impossible or ambiguous wall times', () => {
  assert.equal(tallinnTimeToISO('2026-12-04T10:00'), '2026-12-04T08:00:00.000Z');
  assert.equal(tallinnTimeToISO('2027-07-01T10:00'), '2027-07-01T07:00:00.000Z');
  assert.equal(tallinnTimeToISO('2026-12-04T00:00'), '2026-12-03T22:00:00.000Z');
  assert.equal(tallinnTimeToISO('2026-12-04T10:00:30'), '2026-12-04T08:00:30.000Z');
  assert.throws(() => tallinnTimeToISO('2026-03-29T03:30'), /does not exist in Tallinn/);
  assert.throws(() => tallinnTimeToISO('2026-10-25T03:30'), /occurs twice in Tallinn/);
  for (const value of ['2026-02-30T10:00', '2026-12-04T24:00', '2026-13-04T10:00', '2026-12-04T10:60', '2026-12-04T10:00Z', 'not a date', null]) {
    assert.throws(() => tallinnTimeToISO(value), /valid local date and time/, String(value));
  }
});

test('EHR commands select visual views and ranges', () => {
  assert.deepEqual(parseCommand('Show liver results over the past year'), { type: 'view', view: 'liver', range: 'year' });
  assert.deepEqual(parseCommand('show renal labs for the last 24 hours'), { type: 'view', view: 'renal', range: '24h' });
  assert.deepEqual(parseCommand('compare with previous admission'), { type: 'compare', enabled: true });
  assert.deepEqual(parseCommand('stop comparison'), { type: 'compare', enabled: false });
  assert.deepEqual(parseCommand('show imaging'), { type: 'view', view: 'imaging' });
  assert.deepEqual(parseCommand('show patient overview'), { type: 'view', view: 'overview' });
  assert.deepEqual(parseCommand('show events'), { type: 'view', view: 'overview' });
  assert.deepEqual(parseCommand('show previous visits'), { type: 'view', view: 'overview' });
  assert.deepEqual(parseCommand('show clinical notes'), { type: 'view', view: 'notes' });
  assert.deepEqual(parseCommand('show nursing notes'), { type: 'view', view: 'nursing' });
  assert.deepEqual(parseCommand('show documentation'), { type: 'view', view: 'documentation' });
  assert.deepEqual(parseCommand('show documents'), { type: 'view', view: 'documentation' });
  assert.deepEqual(parseCommand('show physiotherapy notes'), { type: 'view', view: 'physiotherapy' });
  assert.deepEqual(parseCommand('show consultation notes'), { type: 'view', view: 'consultation' });
  assert.equal(parseCommand('do not show documentation').type, 'clarify');
  assert.deepEqual(parseCommand('show renal labs from this visit'), { type: 'view', view: 'renal', range: 'admission' });
  assert.deepEqual(parseCommand('what changed since yesterday?'), { type: 'view', view: 'changes' });
  assert.equal(parseCommand('show liver results for the last 3 years').type, 'clarify');
  assert.deepEqual(parseCommand('show liver results for the last 12 months'), { type: 'view', view: 'liver', range: 'year' });
  assert.deepEqual(parseCommand('show renal labs from this admission'), { type: 'view', view: 'renal', range: 'admission' });
  for (const command of ["don't compare with previous admission", 'no comparison with previous admission', 'do not show medications', 'hide liver results', 'show liver results without AST', 'show liver results for 2 days', 'show liver results for two days', 'show liver results for half a year', 'show liver results from 2025', 'show liver results yesterday', 'show liver results on December 1', 'show liver results for 7 days and 30 days', 'show changes over the past year']) {
    assert.equal(parseCommand(command).type, 'clarify', command);
  }
});

test('documentation types use stable record values and retain readable legacy classifications', () => {
  assert.deepEqual(documentationTypes.map(type => type.id), ['clinical', 'nursing', 'physiotherapy', 'consultation', 'telephone-advice', 'medical-history', 'nursing-history', 'care-plan', 'admission', 'outpatient', 'emergency', 'trauma', 'fast', 'procedure', 'day-care', 'patient-instructions', 'medication-review', 'capacity', 'psychiatry', 'speech-therapy', 'occupational-therapy', 'dietetics', 'social-work', 'psychology', 'addiction-counselling']);
  assert.equal(documentationType().id, 'clinical', 'Legacy source notes use the medical classification');
  for (const type of documentationTypes) assert.equal(documentationType(type.id), type);
  assert.deepEqual(documentationType('future-type'), { id: 'future-type', label: 'Other documentation', title: 'Note' });
});

test('documentation defaults follow the account role without extending account permissions', () => {
  assert.equal(defaultDocumentationType('nurse'), 'nursing');
  for (const role of ['doctor', 'resident']) {
    assert.equal(defaultDocumentationType(role, false, 'Psychiatry'), 'psychiatry');
    assert.equal(defaultDocumentationType(role, false, 'Internal medicine'), 'clinical');
  }
  assert.equal(defaultDocumentationType('nurse', false, 'Psychiatry'), 'nursing');
  assert.equal(defaultDocumentationType('physiotherapist'), 'physiotherapy');
  for (const role of ['doctor', 'resident', 'student', 'unknown', '__proto__', undefined, null]) {
    assert.equal(defaultDocumentationType(role), 'clinical', String(role));
  }
  assert.equal(caseForm('Inpatient').id, 'admission');
  assert.equal(caseForm(undefined), null, 'No visit has no visit form');
  assert.equal(defaultDocumentationType('doctor', true), 'medical-history');
  assert.equal(defaultDocumentationType('nurse', true), 'nursing-history');
  assert.equal(defaultDocumentationType('physiotherapist', true), 'physiotherapy');
  for (const role of ['doctor', 'nurse', 'resident', 'student', 'physiotherapist']) {
    assert.ok(documentationTypes.some(type => type.id === defaultDocumentationType(role)), role);
  }
});

test('EHR parser only prepares fully matched single-panel orders', () => {
  assert.deepEqual(parseCommand('Please order liver panel tomorrow morning'), { type: 'order', panelId: 'liver', timing: 'tomorrow', priority: 'routine' });
  assert.deepEqual(parseCommand('order urgent renal panel now'), { type: 'order', panelId: 'renal', timing: 'now', priority: 'urgent' });
  assert.deepEqual(parseCommand('order full blood count'), { type: 'order', panelId: 'fbc', timing: 'now', priority: 'routine' });
  assert.deepEqual(parseCommand('order CRP tomorrow urgent'), { type: 'order', panelId: 'crp', timing: 'tomorrow', priority: 'urgent' });
  for (const command of ["don't order liver panel", 'do not order liver panel', 'order liver panel and renal panel', 'order liver panel without bilirubin', 'order liver panel every morning', 'order liver panel next week', 'order liver panel at 3pm', 'order liver panel tomorrow and discharge patient', 'order liver panel urgent routine', 'order urgent liver panel routine', 'order MRI']) {
    assert.equal(parseCommand(command).type, 'clarify', command);
  }
  assert.equal(parseCommand('hello').type, 'unknown');
});

test('EHR order confirmation validates catalog, patient, timing, and duplicate orders', () => {
  const command = parseCommand('order liver panel tomorrow morning');
  const draft = draftOrder(command);
  assert.equal(draft.status, 'draft');
  assert.equal(draft.patientId, patient.id);
  assert.equal(draft.encounterId, 'current');
  assert.equal(Date.parse(draft.scheduledAt), Date.parse('2026-12-05T06:00:00+02:00'));
  const order = confirmOrder(draft, []);
  assert.equal(order.status, 'ordered');
  assert.equal(order.id, 'ORD-0001');
  assert.deepEqual(order.tests, panels.find(panel => panel.id === 'liver').tests);
  assert.throws(() => confirmOrder(draft, [order]), /already ordered/);
  assert.throws(() => confirmOrder({ ...draft, patientId: 'OTHER' }), /known demo patient/);
  assert.throws(() => confirmOrder({ ...draft, scheduledAt: demoNow }), /Collection time changed/);
  const immediate = draftOrder({ ...command, timing: 'now' });
  assert.equal(confirmOrder({ ...immediate, scheduledAt: new Date(Date.parse(demoNow) - 1000).toISOString() }).scheduledAt, demoNow);
  assert.throws(() => draftOrder({ ...command, panelId: 'invented' }), /catalog/);
  assert.throws(() => draftOrder({ ...command, timing: 'next week' }), /collection/);
  assert.throws(() => draftOrder({ ...command, priority: 'optional' }), /priority/);
  const repaired = confirmOrder({ ...draft, tests: ['Invented test'], label: 'Invented panel' });
  assert.equal(repaired.label, 'Liver panel');
  assert.ok(!repaired.tests.includes('Invented test'));
  const next = confirmOrder(draftOrder({ ...command, panelId: 'renal' }), [order]);
  assert.equal(next.id, 'ORD-0002');
  const cancelled = { ...order, status: 'cancelled' };
  assert.equal(confirmOrder(draft, [cancelled]).id, 'ORD-0002');
  const mixed = draftOrder({ testIds: ['inr', 'crp', 'alt', 'ast', 'alp', 'ggt', 'bilirubin', 'albumin'], timing: 'tomorrow', priority: 'routine' });
  assert.equal(mixed.label, 'Liver panel · C-reactive protein · INR', 'Whole panels are named, extra tests listed');
  assert.equal(mixed.panelId, undefined);
  assert.equal(draftOrder({ testIds: ['crp'], timing: 'now', priority: 'routine' }).panelId, 'crp', 'A selection equal to a panel keeps its panel');
  assert.throws(() => confirmOrder(mixed, [order]), /already ordered/, 'Overlapping tests at the same time are refused');
  assert.equal(confirmOrder(draftOrder({ testIds: ['inr'], timing: 'tomorrow', priority: 'routine' }), [order]).id, 'ORD-0002', 'Non-overlapping tests can share a collection time');
  assert.throws(() => draftOrder({ testIds: [], timing: 'now', priority: 'routine' }), /at least one test/);
  assert.throws(() => draftOrder({ testIds: ['alt', 'invented'], timing: 'now', priority: 'routine' }), /catalog/);
  const scheduled = { testIds: ['crp'], timing: 'scheduled', priority: 'routine' };
  assert.equal(draftOrder({ ...scheduled, scheduledAt: '2026-12-04T14:00:00+02:00' }).scheduledAt, '2026-12-04T12:00:00.000Z');
  assert.throws(() => draftOrder({ ...scheduled, scheduledAt: '2026-12-04T09:00:00+02:00' }), /past/);
  assert.throws(() => draftOrder({ ...scheduled, scheduledAt: '2027-01-10T08:00:00+02:00' }), /30 days/);
  for (const scheduledAt of [undefined, '2026-12-05 08:00', 'soon']) assert.throws(() => draftOrder({ ...scheduled, scheduledAt }), /valid collection time/);
  assert.throws(() => confirmOrder(draftOrder({ testIds: ['alt'], timing: 'scheduled', scheduledAt: '2026-12-05T04:00:00Z', priority: 'routine' }), [order]), /already ordered/, 'The same instant written differently is still a duplicate');
  const daily = draftOrderSeries({ testIds: ['crp'], timing: 'tomorrow', priority: 'routine', repeat: { every: 24, count: 3 } });
  assert.deepEqual(daily.map(item => Date.parse(item.scheduledAt)), ['2026-12-05T06:00:00+02:00', '2026-12-06T06:00:00+02:00', '2026-12-07T06:00:00+02:00'].map(Date.parse), 'Daily repeats keep the clock time');
  assert.deepEqual(draftOrderSeries({ testIds: ['potassium'], timing: 'now', priority: 'routine', repeat: { every: 8, count: 3 } }).map(item => item.scheduledAt.slice(11, 16)), ['10:30', '16:30', '00:30'], '8-hourly in UTC from 10:30 Tallinn');
  const series = confirmOrderSeries(daily, []);
  assert.deepEqual(series.map(item => item.id), ['ORD-0001', 'ORD-0002', 'ORD-0003']);
  assert.deepEqual(series[2].repeat, { every: 24, count: 3 });
  assert.throws(() => confirmOrderSeries(daily, series), /already ordered/, 'A repeat clashing with an existing collection is refused as a whole');
  for (const repeat of [{ every: 5, count: 3 }, { every: 24, count: 1 }, { every: 24, count: 15 }, { every: 24, count: 2.5 }, { every: 24, count: 3, extra: 1 }]) assert.throws(() => draftOrderSeries({ testIds: ['crp'], timing: 'now', priority: 'routine', repeat }), /repeat/, JSON.stringify(repeat));
  assert.throws(() => draftOrderSeries({ testIds: ['crp'], timing: 'scheduled', scheduledAt: '2026-12-30T08:00:00+02:00', priority: 'routine', repeat: { every: 24, count: 7 } }), /30 days/, 'Every collection must fall within 30 days');
  assert.equal(draftOrderSeries({ testIds: ['crp'], timing: 'now', priority: 'routine' }).length, 1);
  assert.equal(cancelled.status, 'cancelled');
  const secondPatientDraft = draftOrder(command, patientRecords[1].patient.id);
  assert.equal(confirmOrder(secondPatientDraft, [order]).patientId, patientRecords[1].patient.id);
  assert.throws(() => draftOrder(command, 'OTHER'), /known demo patient/);
});

test('EHR sample data consistently references known tests and includes comparison imaging', () => {
  assert.ok(observations.length > 40);
  for (const observation of observations) {
    assert.ok(tests[observation.testId]);
    assert.ok(Number.isFinite(observation.value));
    assert.ok(Number.isFinite(Date.parse(observation.time)));
  }
  assert.ok(imaging.some(report => report.encounterId === 'current'));
  assert.ok(imaging.some(report => report.encounterId === 'previous'));
  assert.equal(patientRecords.length, 50, 'Raivo Kangur (DEMO-2070) has an existing record');
  assert.ok(patientRecords.some(record => record.patient.location.setting === 'Outpatient'));
  assert.ok(schedule.every(visit => patientRecords.some(record => record.patient.id === visit.patientId)));
  for (const record of patientRecords) {
    const encounterIds = new Set(record.encounters.map(encounter => encounter.id));
    assert.ok(record.encounters.every(encounter => encounter.type && encounter.reason && encounter.location && encounter.status));
    assert.ok(record.observations.every(observation => encounterIds.has(observation.encounterId)));
    assert.ok(record.events.every(event => encounterIds.has(event.encounterId)));
    assert.ok(record.notes.every(note => encounterIds.has(note.encounterId)));
    assert.ok(record.events.filter(event => event.noteId).every(event => record.notes.some(note => note.id === event.noteId)));
  }
  for (const record of patientRecords.slice(0, 3)) {
    assert.ok(record.notes.some(note => note.kind === 'clinical'));
    assert.ok(record.notes.some(note => note.kind === 'nursing'));
  }
});

test('EHR care events combine source records and confirmed orders for the selected patient', () => {
  const maya = patientRecords[0], leo = patientRecords[1];
  const order = confirmOrder(draftOrder(parseCommand('order liver panel tomorrow morning')));
  const otherOrder = confirmOrder(draftOrder(parseCommand('order renal panel now'), leo.patient.id), [order]);
  const before = JSON.stringify(maya.events);
  const events = getCareEvents(maya, [order, otherOrder]);
  assert.ok(events.every((event, index) => !index || Date.parse(events[index - 1].time) >= Date.parse(event.time)));
  assert.equal(events.find(event => event.orderId === order.id).encounterId, 'current');
  assert.equal(events.find(event => event.orderId === order.id).status, 'Ordered');
  assert.ok(!events.some(event => event.orderId === otherOrder.id));
  assert.equal(events.filter(event => event.encounterId === 'previous' && event.type === 'procedure')[0].status, 'Done');
  assert.equal(events.find(event => event.id === 'event-nursing').noteKind, 'nursing');
  const cancelled = getCareEvents(maya, [{ ...order, status: 'cancelled' }]);
  assert.equal(cancelled.find(event => event.orderId === order.id).status, 'Cancelled');
  assert.equal(JSON.stringify(maya.events), before, 'Composing the stream does not mutate source records');
});

test('EHR procedure changes validate identity and scheduling without inventing reports', () => {
  const maya = patientRecords[0], leo = patientRecords[1];
  const update = updateCareEvent(maya, 'event-gastroscopy', { status: 'Ordered', plannedAt: '2026-12-05T09:30:00+02:00', indication: '  Rescheduled demo procedure  ' });
  assert.equal(update.patientId, maya.patient.id);
  assert.equal(update.indication, 'Rescheduled demo procedure');
  const changed = getCareEvents(maya, [], [update]).find(event => event.id === 'event-gastroscopy');
  assert.equal(changed.status, 'Ordered');
  assert.equal(changed.detail, 'Procedure ordered · awaiting performance');
  assert.equal(changed.plannedAt, '2026-12-05T09:30:00+02:00');
  assert.equal(maya.events.find(event => event.id === 'event-gastroscopy').status, 'Result pending');
  const done = updateCareEvent(maya, 'event-gastroscopy', { status: 'Done' });
  const completed = getCareEvents(maya, [], [done]).find(event => event.id === 'event-gastroscopy');
  assert.equal(completed.result, '');
  assert.equal(completed.detail, 'Procedure marked done · no report recorded');
  const cancelledProcedure = updateCareEvent(maya, 'event-gastroscopy', { status: 'Cancelled' });
  assert.equal(getCareEvents(maya, [], [cancelledProcedure]).find(event => event.id === 'event-gastroscopy').detail, 'Procedure cancelled');
  const prior = getCareEvents(maya).find(event => event.id === 'event-prior-gastroscopy');
  assert.equal(prior.detail, 'Signed procedure report available');
  assert.ok(prior.result.includes('No ulcer or bleeding identified'));
  assert.ok(!getCareEvents(leo, [], [update]).some(event => event.id === 'event-gastroscopy'));
  for (const patch of [{ status: 'invented' }, { plannedAt: 'not a date' }, { plannedAt: '2026-02-30T09:00:00+02:00' }, { plannedAt: '2026-12-05T09:00' }, { indication: '' }, { indication: 'x'.repeat(501) }, { patientId: leo.patient.id }, { eventId: 'other' }, { result: 'Invented result' }]) {
    assert.throws(() => updateCareEvent(maya, 'event-gastroscopy', patch));
  }
  assert.throws(() => updateCareEvent(maya, 'event-prior-gastroscopy', { status: 'Ordered' }), /editable procedure/);
  assert.throws(() => updateCareEvent(maya, 'event-initial-lab', { status: 'Ordered' }), /editable procedure/);
});

test('EHR prescriptions validate route products, safety stops, overrides, start times and changes', async () => {
  const { draftPrescription, findAllergy } = await import('../ehr/model.js');
  const [maya, leo, nora] = patientRecords;
  const paracetamol = { drugId: 'paracetamol', route: 'Oral', dose: '500 mg', frequency: 'Every 6 hours', indication: 'Pain' };
  const code = expected => error => error.code === expected;
  assert.deepEqual(draftPrescription(paracetamol, maya), { drugId: 'paracetamol', name: 'Paracetamol', form: 'Tablet', dose: '500 mg', route: 'Oral', frequency: 'Every 6 hours', times: ['00:00', '06:00', '12:00', '18:00'], indication: 'Pain', patientId: maya.patient.id, startAt: null, dailyMg: 2000, maxDailyMg: 4000 });
  assert.equal(draftPrescription({ ...paracetamol, route: 'IV', dose: '1 g' }, maya).form, 'Infusion');
  assert.equal(draftPrescription({ ...paracetamol, route: 'IV' }, maya).dose, '500 mg', 'A typed dose within the product limit is accepted');
  assert.throws(() => draftPrescription({ ...paracetamol, route: 'IV', dose: '2 g' }, maya), /listed dose/, 'A typed dose above the product limit is refused');
  assert.throws(() => draftPrescription({ ...paracetamol, route: 'Rectal' }, maya), /route/);
  assert.throws(() => draftPrescription({ ...paracetamol, frequency: 'Hourly' }, maya), /frequency/);
  assert.equal(draftPrescription({ ...paracetamol, indication: ' ' }, maya).indication, '', 'The indication is optional');
  assert.throws(() => draftPrescription({ ...paracetamol, indication: 'x'.repeat(201) }, maya), /indication/);
  assert.throws(() => draftPrescription({ ...paracetamol, drugId: 'unknown' }, maya), /formulary/);

  // Daily limits: a flat maximum, and a lower weight-based one for a 47 kg patient.
  assert.throws(() => draftPrescription({ ...paracetamol, dose: '1 g', frequency: 'Every 4 hours as needed' }, maya), code('dose'));
  assert.equal(draftPrescription({ ...paracetamol, dose: '1 g' }, maya).dailyMg, 4000);
  assert.throws(() => draftPrescription({ ...paracetamol, dose: '1 g' }, nora), error => error.code === 'dose' && /2\.82 g limit for 47 kg/.test(error.message));
  assert.equal(draftPrescription(paracetamol, nora).maxDailyMg, 2820);
  assert.throws(() => draftPrescription({ drugId: 'ibuprofen', route: 'Oral', dose: '800 mg', frequency: 'Every 6 hours as needed', indication: 'Pain' }, leo), code('dose'));
  assert.throws(() => draftPrescription(paracetamol, { ...nora, patient: { ...nora.patient, weightKg: undefined } }), code('weight'));
  assert.equal(draftPrescription({ drugId: 'morphine', route: 'IV', dose: '5 mg', frequency: 'Every 4 hours as needed', indication: 'Pain' }, nora).maxDailyMg, null, 'Products without a limit are not capped');

  // Allergy: a stop that a documented reason can override.
  const coAmoxiclav = { drugId: 'co-amoxiclav', route: 'Oral', dose: '625 mg', frequency: 'Every 8 hours', indication: 'Infection' };
  assert.equal(findAllergy('amoxicillin', maya.patient), 'Penicillin · rash');
  assert.equal(findAllergy('amoxicillin', leo.patient), null);
  const { medicinesBlockedBy } = await import('../ehr/model.js');
  const blocked = allergy => medicinesBlockedBy(allergy).map(drug => drug.id).sort();
  for (const [allergy, expected] of [
    ['Penicillin · rash', ['amoxicillin', 'ampicillin', 'co-amoxiclav']], ['Penitsilliin · lööve', ['amoxicillin', 'ampicillin', 'co-amoxiclav']],
    ['Amoxicillin · hives', ['amoxicillin', 'ampicillin', 'co-amoxiclav']], ['Amoksitsilliin', ['amoxicillin', 'ampicillin', 'co-amoxiclav']],
    ['Ibuprofen', ['aspirin', 'ibuprofen', 'naproxen']], ['MSPVA-d', ['aspirin', 'ibuprofen', 'naproxen']], ['Aspirin · bronchospasm', ['aspirin', 'ibuprofen', 'naproxen']],
    ['Naprokseen', ['aspirin', 'ibuprofen', 'naproxen']], ['M01AE02', ['naproxen']],
    ['Paracetamol · rash', ['paracetamol']], ['Latex', []], ['No known drug allergies', []],
    // Coded allergens from the allergy editor's ATC suggestions, as structured allergies store them.
    ['J01C · Anaphylaxis (Severe)', ['amoxicillin', 'ampicillin', 'co-amoxiclav']], ['J01CR02 · Rash (Mild)', ['co-amoxiclav']], ['N02BE01', ['paracetamol']],
  ]) assert.deepEqual(blocked(allergy), expected, allergy);
  assert.ok(findAllergy('amoxicillin', { allergies: [], allergyDetails: [{ allergen: 'J01C', reaction: 'Anaphylaxis', severity: 'Severe', certainty: 'Confirmed' }] }));
  assert.throws(() => draftPrescription(coAmoxiclav, maya), error => error.code === 'allergy' && /Penicillin/.test(error.message));
  assert.deepEqual(draftPrescription({ ...coAmoxiclav, allergyOverride: ' Tolerated in 2024 ' }, maya).allergyOverride, { allergy: 'Penicillin · rash', reason: 'Tolerated in 2024' });
  assert.equal(draftPrescription({ ...coAmoxiclav, allergyOverride: 'Not needed' }, leo).allergyOverride, undefined, 'No override is stored without an allergy');

  // Duplicates, including an existing source medication.
  const amlodipine = { drugId: 'amlodipine', route: 'Oral', dose: '10 mg', frequency: 'Once daily', indication: 'Blood pressure' };
  assert.throws(() => draftPrescription(amlodipine, maya), code('duplicate'));
  const current = maya.medications.find(item => item.id === 'med-amlodipine');
  assert.equal(draftPrescription(amlodipine, maya, { replacing: current }).dose, '10 mg', 'A change is not its own duplicate');
  // Oral vancomycin (C. difficile) runs beside IV vancomycin; the same route is still a duplicate.
  const ivVanc = { ...current, id: 'med-vanc-iv', drugId: 'vancomycin', name: 'Vancomycin', route: 'IV', dose: '1.5 g' }, withVanc = { ...maya, medications: [...maya.medications, ivVanc] };
  assert.equal(draftPrescription({ drugId: 'vancomycin', route: 'Oral', dose: '125 mg', frequency: 'Every 6 hours', indication: 'C. difficile' }, withVanc).route, 'Oral');
  assert.throws(() => draftPrescription({ drugId: 'vancomycin', route: 'IV', dose: '1 g', frequency: 'Once daily', indication: 'MRSA' }, withVanc), code('duplicate'));
  // a one-time bolus beside the regular prescription of the same medicine is not a duplicate.
  const bolus = { ...current, id: 'med-ppi-bolus', drugId: 'pantoprazole', name: 'Pantoprazole', route: 'IV', dose: '80 mg', frequency: 'Once' };
  assert.equal(draftPrescription({ drugId: 'pantoprazole', route: 'IV', dose: '40 mg', frequency: 'Twice daily', indication: 'Ulcer bleeding' }, { ...maya, medications: [...maya.medications, bolus] }).frequency, 'Twice daily');
  // The home oral course is not matched to the IV order: no "changed"/"stopped in hospital" from the other route.
  assert.equal(doseAllowed({ doses: ['0.25 mcg'] }, '0.25 microgram'), true, 'Microgram spellings match the listed mcg dose');
  assert.equal(doseAllowed({ doses: ['0.25 mcg'] }, '0.5 microgram'), false);
  const oralHome = { drugId: 'vancomycin', name: 'Vancomycin', route: 'Oral', dose: '125 mg', status: 'Taking' };
  assert.equal(sameRoute(oralHome, ivVanc), false);
  assert.equal(sameRoute({ drugId: 'amlodipine', route: 'Oral' }, { drugId: 'amlodipine', route: 'IV' }), true, 'Only routeSpecific drugs compare routes');
  assert.equal(hospitalStop({ medications: [{ ...ivVanc, status: 'Stopped', stopReason: 'Course complete', end: '2027-01-12T10:00:00Z' }] }, oralHome), null);
  assert.throws(() => draftPrescription({ ...amlodipine, dose: '5 mg', indication: current.indication }, maya, { replacing: current }), /at least one detail/);
  assert.throws(() => draftPrescription({ ...paracetamol, indication: current.indication }, maya, { replacing: current }), /same medicine/);
  assert.equal(draftPrescription({ drugId: 'ibuprofen', route: 'Oral', dose: '400 mg', frequency: 'Every 8 hours', indication: 'Pain' }, maya).name, 'Ibuprofen', 'Stopped home medicines can be prescribed again');

  // The form sends Tallinn wall time to the minute, even when the clock has seconds.
  const { setDemoNowProvider } = await import('../ehr/model.js');
  setDemoNowProvider(() => '2026-12-04T08:30:57.999Z');
  try {
    assert.equal(draftPrescription({ ...paracetamol, startAt: '2026-12-04T08:30:00Z' }, maya).startAt, null);
    assert.equal(draftPrescription({ ...paracetamol, times: ['04:30', '10:30', '16:30', '22:30'], doseCount: 1 }, maya).endAt, '2026-12-04T08:31:00.000Z');
    assert.throws(() => draftPrescription({ ...paracetamol, startAt: '2026-12-04T08:29:00Z' }, maya), /past/);
    assert.equal(draftPrescription({ ...paracetamol, startAt: '2026-12-04T08:31:00Z' }, maya).startAt, '2026-12-04T08:31:00.000Z');
  } finally { setDemoNowProvider(null); }
  // Start time: now, scheduled within 30 days, never in the past.
  assert.equal(draftPrescription({ ...paracetamol, startAt: '2026-12-04T08:30:00.000Z' }, maya).startAt, null, 'The current minute means now');
  assert.equal(draftPrescription({ ...paracetamol, startAt: '2026-12-05T06:00:00.000Z' }, maya).startAt, '2026-12-05T06:00:00.000Z');
  assert.throws(() => draftPrescription({ ...paracetamol, startAt: '2026-12-04T08:00:00.000Z' }, maya), /past/);
  assert.throws(() => draftPrescription({ ...paracetamol, startAt: '2027-02-01T08:00:00.000Z' }, maya), /30 days/);
  assert.throws(() => draftPrescription({ ...paracetamol, startAt: 'tomorrow' }, maya), /valid start/);

  assert.deepEqual(parseCommand('prescribe paracetamol'), { type: 'prescribe', drugId: 'paracetamol' });
  assert.deepEqual(parseCommand('Report incident'), { type: 'incident' });
  assert.deepEqual(parseCommand('prescribe something'), { type: 'prescribe' });
  assert.equal(parseCommand("don't prescribe paracetamol").type, 'clarify');
});

test('EHR dose schedule plans standard times within admission and validates single-dose changes', async () => {
  const { doseSchedule, updateDose, plannedDoses, addDays } = await import('../ehr/model.js');
  const [maya, leo] = patientRecords;
  const schedule = (record, from, days) => Object.fromEntries(doseSchedule(record, from, days).map(row => [row.medication.id, row.doses]));
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  let week = schedule(maya, '2026-11-30', 7);
  assert.deepEqual(week['med-amlodipine'].map(dose => [dose.date, dose.status]), [['2026-11-30', 'Given'], ['2026-12-01', 'Given'], ['2026-12-02', 'Given'], ['2026-12-03', 'Given'], ['2026-12-04', 'Not recorded'], ['2026-12-05', 'Planned'], ['2026-12-06', 'Planned']], 'The ongoing November admission includes the full week; earlier days come from the source record');
  assert.equal(week['med-ondansetron'].length, 0, 'As-needed medicines have no planned doses');
  assert.equal(week['med-ibuprofen'].length, 0, 'Stopped before its first inpatient dose');
  assert.deepEqual(schedule(leo, '2026-12-03', 1)['leo-ramipril'], [], 'Held at admission');
  // A one-time dose prescribed for the admission minute (admission stamped with seconds) is still planned.
  const once = { id: 'rx-once', name: 'Vancomycin', drugId: 'vancomycin', dose: '1.5 g', route: 'IV', frequency: 'Once', status: 'Active', start: '2027-01-11T06:50:00.000Z' };
  const admitted = { ...maya, patient: { ...maya.patient, admission: '2027-01-11T06:50:09.734Z', location: { ...maya.patient.location, setting: 'Inpatient' } }, medications: [once], doseRecords: [] };
  assert.equal(schedule(admitted, '2027-01-11', 1)['rx-once']?.length, 1);
  assert.deepEqual(plannedDoses({ id: 'x', frequency: 'Every 8 hours', start: '2026-12-04T10:30:00+02:00' }, '2026-12-04', 1).map(dose => dose.id), ['x@2026-12-04T14:00', 'x@2026-12-04T22:00']);

  const dose = (medicationId, slot, action, extra = {}) => ({ patientId: maya.patient.id, medicationId, doseId: `${medicationId}@${slot}`, action, ...extra });
  assert.throws(() => updateDose(maya, dose('med-amlodipine', '2026-12-03T08:00', 'skipped', { reason: 'x' })), /source record/);
  assert.throws(() => updateDose(maya, dose('med-amlodipine', '2026-12-04T09:00', 'skipped', { reason: 'x' })), /planned dose/);
  assert.throws(() => updateDose(maya, dose('med-amlodipine', '2026-12-04T08:00', 'skipped')), /reason for skipping/);
  assert.equal(updateDose(maya, dose('med-amlodipine', '2026-12-04T08:00', 'skipped', { reason: ' Nil by mouth ' })).reason, 'Nil by mouth');
  assert.equal(updateDose(maya, dose('med-amlodipine', '2026-12-04T08:00', 'given', { time: '2026-12-04T06:15:00.000Z' })).time, '2026-12-04T06:15:00.000Z');
  assert.throws(() => updateDose(maya, dose('med-amlodipine', '2026-12-04T08:00', 'given', { time: '2026-12-04T09:00:00.000Z' })), /future/);
  assert.throws(() => updateDose(maya, dose('med-amlodipine', '2026-12-05T08:00', 'rescheduled', { reason: 'Patient attending imaging', time: '2026-12-04T08:00:00.000Z' })), /past/);
  assert.equal(updateDose(maya, dose('med-amlodipine', '2026-12-05T08:00', 'rescheduled', { reason: 'Patient attending imaging', time: '2026-12-05T04:30:00.000Z' })).action, 'rescheduled', 'A dose can move earlier');
  assert.throws(() => updateDose(maya, dose('med-amlodipine', '2026-12-05T08:00', 'rescheduled', { reason: 'Patient attending imaging', time: '2026-12-04T05:00:00.000Z' })), /past/);
  assert.throws(() => updateDose(maya, dose('med-amlodipine', '2026-12-05T08:00', 'rescheduled', { reason: 'Patient attending imaging', time: '2026-12-06T07:00:00.000Z' })), /between the previous and the next/);
  assert.throws(() => updateDose(maya, dose('med-amlodipine', '2026-12-05T08:00', 'planned')), /already planned/);

  const given = { ...maya, doseRecords: [{ ...updateDose(maya, dose('med-amlodipine', '2026-12-04T08:00', 'given', { time: '2026-12-04T06:15:00.000Z' })) }] };
  assert.equal(schedule(given, '2026-12-04', 1)['med-amlodipine'][0].status, 'Given');
  assert.throws(() => updateDose(given, dose('med-amlodipine', '2026-12-04T08:00', 'skipped', { reason: 'x' })), /Remove the administration first/);
  assert.throws(() => updateDose(given, dose('med-amlodipine', '2026-12-04T08:00', 'planned')), /reason for removing/);
  assert.equal(updateDose(given, dose('med-amlodipine', '2026-12-04T08:00', 'planned', { reason: 'Wrong patient' })), null);
  const moved = { ...maya, doseRecords: [updateDose(maya, dose('med-amlodipine', '2026-12-05T08:00', 'rescheduled', { reason: 'Patient attending imaging', time: '2026-12-05T04:30:00.000Z' }))] };
  assert.deepEqual(['effectiveAt', 'status'].map(key => schedule(moved, '2026-12-05', 1)['med-amlodipine'][0][key]), ['2026-12-05T04:30:00.000Z', 'Rescheduled']);
});

test('EHR pauses hold doses and as-needed doses respect the minimum interval', async () => {
  const { doseSchedule, updateDose, pauseMedication, prnIntervalHours, isCurrentMedication } = await import('../ehr/model.js');
  const maya = patientRecords[0];
  const omeprazole = maya.medications.find(item => item.id === 'med-omeprazole');
  assert.throws(() => pauseMedication(omeprazole, {}), /reason for pausing/);
  assert.deepEqual(pauseMedication(omeprazole, { reason: ' Nil by mouth ' }), { reason: 'Nil by mouth', until: null });
  assert.equal(pauseMedication(omeprazole, { reason: 'x', resumeAt: '2026-12-06T05:00:00.000Z' }).until, '2026-12-06T05:00:00.000Z');
  assert.throws(() => pauseMedication(omeprazole, { reason: 'x', resumeAt: '2026-12-04T08:00:00.000Z' }), /future/);
  assert.throws(() => pauseMedication({ ...omeprazole, status: 'Stopped' }, { reason: 'x' }), /Only active/);
  const paused = { ...maya, medications: maya.medications.map(item => item.id === omeprazole.id ? { ...item, status: 'Paused', holds: [{ from: '2026-12-04T08:30:00.000Z', until: '2026-12-06T06:00:00.000Z', reason: 'x' }] } : item) };
  assert.ok(isCurrentMedication(paused.medications.find(item => item.id === omeprazole.id)), 'A paused prescription is still current');
  assert.deepEqual(doseSchedule(paused, '2026-12-04', 3).find(row => row.medication.id === omeprazole.id).doses.map(dose => dose.status), ['Not recorded', 'Held', 'Planned'], 'Doses before the pause stay due; held until the resume time');
  assert.throws(() => updateDose(paused, { medicationId: omeprazole.id, doseId: `${omeprazole.id}@2026-12-05T08:00`, action: 'skipped', reason: 'x' }), /held/);

  const ondansetron = maya.medications.find(item => item.id === 'med-ondansetron');
  assert.equal(prnIntervalHours(ondansetron), 8);
  assert.equal(prnIntervalHours(omeprazole), null);
  const prn = extra => ({ patientId: maya.patient.id, medicationId: ondansetron.id, action: 'given', time: '2026-12-04T07:00:00.000Z', ...extra });
  const first = updateDose(maya, prn({ reason: 'Nausea' }));
  assert.deepEqual([first.id, first.prn, first.reason], ['med-ondansetron@prn@2026-12-04T09:00', true, 'Nausea']);
  const withFirst = { ...maya, doseRecords: [first] };
  assert.throws(() => updateDose(withFirst, prn({ time: '2026-12-04T08:00:00.000Z' })), /8 hours apart; one was given at 09:00/);
  assert.throws(() => updateDose(maya, prn({ time: '2026-12-04T09:00:00.000Z' })), /future/);
  assert.throws(() => updateDose(maya, prn({ time: '2026-12-03T20:00:00.000Z' })), /within 12 hours/);
  assert.throws(() => updateDose(maya, prn({ action: 'skipped' })), /recorded when given/);
  assert.deepEqual(doseSchedule(withFirst, '2026-12-04', 1).find(row => row.medication.id === ondansetron.id).doses.map(dose => [dose.status, dose.effectiveAt]), [['Given', '2026-12-04T07:00:00.000Z']]);
  assert.throws(() => updateDose(withFirst, prn({ action: 'planned', doseId: first.id })), /reason for removing/);
  assert.equal(updateDose(withFirst, prn({ action: 'planned', doseId: first.id, reason: 'Wrong patient' })), null);
});

test('EHR observation rounds follow the patient schedule and vital signs are range-checked', async () => {
  const { observationRounds, draftVitals, vitalSummary, vitalAbnormal, news2 } = await import('../ehr/model.js');
  const [maya, leo, nora] = patientRecords;
  assert.deepEqual(observationRounds(maya, '2026-12-04').map(round => [round.at.slice(11, 16), Boolean(round.set)]), [['00:00', true], ['04:00', true], ['08:00', false], ['12:00', false], ['16:00', false], ['20:00', false]], 'UTC times of the 02:00–22:00 Tallinn rounds');
  assert.deepEqual(observationRounds(leo, '2026-11-27').map(round => round.at), ['2026-11-27T12:00:00.000Z', '2026-11-27T20:00:00.000Z'], 'No round before admission');
  assert.deepEqual(observationRounds(nora, '2026-12-04'), []);
  const full = { heartRate: 88, systolic: 130, diastolic: 80, respiratoryRate: 18, spo2: 96, temperature: 37.4, oxygen: false, consciousness: 'A' };
  const input = extra => ({ round: '2026-12-04T08:00:00.000Z', time: '2026-12-04T08:20:00.000Z', values: full, ...extra });
  assert.deepEqual(draftVitals(maya, input()), { patientId: maya.patient.id, round: '2026-12-04T08:00:00.000Z', time: '2026-12-04T08:20:00.000Z', values: full });
  assert.equal(draftVitals(maya, input({ round: null, values: { spo2: 94 } })).round, null, 'Unscheduled sets may be partial');
  assert.throws(() => draftVitals(maya, input({ values: {} })), /at least one/);
  assert.deepEqual(draftVitals(maya, input({ values: { heartRate: 88 } })).values, { heartRate: 88 }, 'A partial planned round is saved; NEWS2 is then not calculated');
  assert.equal(news2({ heartRate: 88 }), null);
  assert.throws(() => draftVitals(maya, input({ values: { ...full, oxygen: 'yes' } })), /air or supplemental oxygen/);
  assert.throws(() => draftVitals(maya, input({ values: { ...full, consciousness: 'X' } })), /ACVPU/);
  assert.throws(() => draftVitals(maya, input({ values: { heartRate: 400 } })), /Heart rate must be between 20 and 250/);
  assert.throws(() => draftVitals(maya, input({ values: { heartRate: '80' } })), /Heart rate/);
  assert.throws(() => draftVitals(maya, input({ values: { systolic: 120 } })), /both systolic and diastolic/);
  assert.throws(() => draftVitals(maya, input({ values: { systolic: 80, diastolic: 90 } })), /higher than diastolic/);
  assert.throws(() => draftVitals(maya, input({ values: { glucose: 5 } })), /listed observations/);
  assert.throws(() => draftVitals(maya, input({ time: '2026-12-04T09:00:00.000Z' })), /future/);
  assert.throws(() => draftVitals(maya, input({ round: '2026-12-04T04:00:00.000Z' })), /already recorded/);
  assert.throws(() => draftVitals(maya, input({ round: '2026-12-04T09:00:00.000Z' })), /planned observation round/);
  assert.throws(() => draftVitals(maya, input({ round: '2026-12-04T12:00:00.000Z' })), /one hour before/);
  assert.equal(vitalSummary(full), 'HR 88 · BP 130/80 · RR 18 · SpO₂ 96% · T 37.4 °C');
  assert.deepEqual([vitalAbnormal('systolic', 104), vitalAbnormal('spo2', 96), vitalAbnormal('diastolic', 20)], [true, false, false]);
});

test('NEWS2 scores each band, needs a complete set and grades the clinical response', async () => {
  const { news2 } = await import('../ehr/model.js');
  const normal = { respiratoryRate: 16, spo2: 97, oxygen: false, systolic: 125, heartRate: 75, consciousness: 'A', temperature: 37 };
  assert.deepEqual([news2(normal).score, news2(normal).risk], [0, 'Low']);
  assert.equal(news2({ ...normal, temperature: undefined }), null);
  assert.equal(news2({ ...normal, oxygen: undefined }), null);
  const score = change => news2({ ...normal, ...change }).score;
  for (const [change, expected] of [
    [{ respiratoryRate: 8 }, 3], [{ respiratoryRate: 9 }, 1], [{ respiratoryRate: 11 }, 1], [{ respiratoryRate: 20 }, 0], [{ respiratoryRate: 21 }, 2], [{ respiratoryRate: 24 }, 2], [{ respiratoryRate: 25 }, 3],
    [{ spo2: 91 }, 3], [{ spo2: 92 }, 2], [{ spo2: 94 }, 1], [{ spo2: 96 }, 0], [{ oxygen: true }, 2],
    [{ systolic: 90 }, 3], [{ systolic: 91 }, 2], [{ systolic: 101 }, 1], [{ systolic: 111 }, 0], [{ systolic: 219 }, 0], [{ systolic: 220 }, 3],
    [{ heartRate: 40 }, 3], [{ heartRate: 41 }, 1], [{ heartRate: 51 }, 0], [{ heartRate: 91 }, 1], [{ heartRate: 111 }, 2], [{ heartRate: 131 }, 3],
    [{ consciousness: 'C' }, 3], [{ consciousness: 'U' }, 3],
    [{ temperature: 35 }, 3], [{ temperature: 35.1 }, 1], [{ temperature: 36 }, 1], [{ temperature: 36.1 }, 0], [{ temperature: 38 }, 0], [{ temperature: 38.1 }, 1], [{ temperature: 39.1 }, 2],
  ]) assert.equal(score(change), expected, JSON.stringify(change));
  assert.equal(news2({ ...normal, heartRate: 95, temperature: 38.5 }).risk, 'Low', 'Score 2 without a single 3');
  assert.equal(news2({ ...normal, consciousness: 'V' }).risk, 'Low–medium', 'A single parameter scoring 3');
  assert.deepEqual([news2({ ...normal, heartRate: 115, respiratoryRate: 22, oxygen: true }).score, news2({ ...normal, heartRate: 115, respiratoryRate: 22, oxygen: true }).risk], [6, 'Medium']);
  assert.equal(news2({ ...normal, heartRate: 135, respiratoryRate: 26, spo2: 93 }).risk, 'High');
  assert.equal(news2(patientRecords[1].vitals[0].values).score, 1, "Leo's systolic 104 scores 1");
});

test('prescriptions carry administration times with medicine defaults and spacing checks', async () => {
  const { draftPrescription, doseSchedule, defaultDoseTimes } = await import('../ehr/model.js');
  const [maya, leo] = patientRecords;
  assert.deepEqual(defaultDoseTimes('enoxaparin', 'Subcutaneous', 'Once daily'), ['21:00'], 'Ward routine for enoxaparin');
  assert.deepEqual(defaultDoseTimes('amoxicillin', 'Oral', 'Every 8 hours'), ['06:00', '14:00', '22:00']);
  assert.equal(defaultDoseTimes('ondansetron', 'Oral', 'Every 8 hours as needed'), null);
  assert.deepEqual(doseSchedule(maya, '2026-12-04', 1).find(row => row.medication.id === 'med-enoxaparin').doses.map(dose => dose.id), ['med-enoxaparin@2026-12-04T21:00']);
  const base = { drugId: 'enoxaparin', route: 'Subcutaneous', dose: '40 mg', frequency: 'Once daily', indication: 'VTE prophylaxis' };
  assert.deepEqual(draftPrescription(base, leo).times, ['21:00']);
  assert.deepEqual(draftPrescription({ ...base, times: ['18:00'] }, leo).times, ['18:00']);
  for (const [times, message] of [[['8:00'], /HH:MM/], [['18:00', '20:00'], /one administration time/], [[], /one administration time/]]) assert.throws(() => draftPrescription({ ...base, times }, leo), message);
  const amoxicillin = { drugId: 'amoxicillin', route: 'Oral', dose: '500 mg', frequency: 'Every 8 hours', indication: 'Infection' };
  assert.deepEqual(draftPrescription({ ...amoxicillin, times: ['23:00', '07:00', '15:00'] }, leo).times, ['07:00', '15:00', '23:00'], 'Sorted');
  assert.throws(() => draftPrescription({ ...amoxicillin, times: ['06:00', '12:00', '22:00'] }, leo), /exactly 8 hours apart/);
  const enoxaparin = maya.medications.find(item => item.id === 'med-enoxaparin');
  assert.throws(() => draftPrescription({ ...base, indication: enoxaparin.indication }, maya, { replacing: enoxaparin }), /Change at least one/);
  assert.deepEqual(draftPrescription({ ...base, indication: enoxaparin.indication, times: ['20:00'] }, maya, { replacing: enoxaparin }).times, ['20:00'], 'Changing only the time is a change');
});

test('formulary search finds medicines by name, product, ingredient, ATC code, form and route', async () => {
  const { searchFormulary, formulary } = await import('../ehr/model.js');
  const ids = (query, names) => searchFormulary(query, formulary, names).map(item => item.drug.id);
  assert.equal(ids('').length, formulary.length, 'An empty search lists every medicine');
  assert.deepEqual(searchFormulary('panadol')[0], { drug: formulary.find(item => item.id === 'paracetamol'), match: 'Panadol' });
  assert.deepEqual(ids('amoxi'), ['amoxicillin', 'co-amoxiclav'], 'An ingredient finds combination products');
  assert.deepEqual(ids('klavulaan'), ['co-amoxiclav'], 'Estonian ingredient names, diacritics ignored');
  assert.deepEqual(ids('B05BB01'), ['plasma-lyte', 'ringer', 'saline']);
  assert.deepEqual(ids('para iv'), ['paracetamol'], 'Every word must match: name and route');
  assert.deepEqual(ids('morfiin oral'), ['morphine']);
  assert.deepEqual(ids('paratse', drug => [drug.name, drug.id === 'paracetamol' ? 'Paratsetamool' : drug.name]), ['paracetamol'], 'The shown name counts');
  assert.equal(searchFormulary('paracetamol')[0].match, null, 'A name match needs no explanation');
  assert.deepEqual(ids('xyz'), []);
});

test('continuous infusions validate rates, additives and titration ranges', async () => {
  const { draftPrescription, infusionMlPerHour, infusionState, dosingWeight } = await import('../ehr/model.js');
  const [maya, leo] = patientRecords;
  const fluids = { patientId: leo.patient.id, drugId: 'saline', route: 'IV', dose: '1,000 mL', frequency: 'Continuous', indication: 'Maintenance fluids', infusion: { rate: 125, additives: [{ id: 'kcl', amount: '40 mL' }] } };
  const saline = draftPrescription(fluids, leo);
  assert.deepEqual([saline.times, saline.infusion], [null, { unit: 'mL/h', rate: 125, additives: [{ id: 'kcl', name: 'Potassium chloride 7.4%', amount: '40 mL', mmol: 40 }] }]);
  assert.throws(() => draftPrescription({ ...fluids, dose: '500 mL' }, leo), error => error.code === 'dose' && /80 mmol\/L/.test(error.message), 'KCl concentration limit');
  assert.throws(() => draftPrescription({ ...fluids, infusion: { ...fluids.infusion, rate: 300 } }, leo), error => error.code === 'dose' && /12 mmol\/h/.test(error.message), 'KCl rate limit');
  assert.throws(() => draftPrescription({ ...fluids, infusion: { rate: 125, additives: [{ id: 'kcl', amount: '15 mL' }] } }, leo), /additive/);
  assert.throws(() => draftPrescription({ ...fluids, infusion: { rate: 125, additives: [{ id: 'kcl', amount: '10 mL' }, { id: 'kcl', amount: '10 mL' }] } }, leo), /additive/);
  assert.throws(() => draftPrescription({ ...fluids, infusion: { rate: 900 } }, leo), /rate from 10 to 500/);
  assert.throws(() => draftPrescription({ ...fluids, infusion: undefined }, leo), /infusion rate/);
  assert.throws(() => draftPrescription({ ...fluids, frequency: 'Over 8 hours' }, leo), /apply only to infusions/);
  // Any combination of listed additives plus free text; a single bag may run as a bolus.
  const mixed = draftPrescription({ ...fluids, dose: '500 mL', frequency: 'Single administration', infusion: { rate: 1000, additives: [{ id: 'calcium', amount: '30 mL' }, { id: 'thiamine', amount: '100 mg' }, { id: 'other', name: ' Furosemide 40 mg ' }, { id: 'other', name: 'Insulin 10 units' }] } }, leo);
  assert.deepEqual(mixed.infusion.additives.map(entry => [entry.id, entry.mmol, entry.name]), [['calcium', 6.6, 'Calcium gluconate 10%'], ['thiamine', null, 'Thiamine'], ['other', null, 'Furosemide 40 mg'], ['other', null, 'Insulin 10 units']]);
  assert.throws(() => draftPrescription({ ...fluids, infusion: { rate: 1000 } }, leo), /rate from 10 to 500/, 'A continuous rate stays lower');
  assert.throws(() => draftPrescription({ ...fluids, infusion: { rate: 125, additives: [{ id: 'other', name: ' ' }] } }, leo), /other medicine/);
  assert.throws(() => draftPrescription({ ...fluids, infusion: { rate: 125, additives: [{ id: 'other', name: 'x', amount: '1 mL' }] } }, leo), /other medicine/);
  assert.throws(() => draftPrescription({ ...fluids, frequency: 'Single administration', source: 'Patient', infusion: undefined }, leo, { home: true }), /hospital stay only/);
  const nor = { patientId: maya.patient.id, drugId: 'noradrenaline', route: 'IV', dose: '4 mg in 50 mL', frequency: 'Continuous', indication: 'Septic shock', infusion: { rate: 0.1, min: 0.02, max: 0.5, target: 'MAP ≥ 65 mmHg' } };
  const draft = draftPrescription(nor, maya);
  assert.equal(infusionMlPerHour(draft.infusion, 0.1, 72), 5.4, '0.1 mcg/kg/min at 72 kg with 80 mcg/mL');
  assert.equal(draft.infusion.weightKg, 72, 'A weight-based infusion records its dosing weight');
  // A later weight edit must not change a running infusion's pump rate or the volume already given.
  const { weightKg, ...legacyInfusion } = draft.infusion;
  const started = [{ id: 'INF-1', medicationId: 'rx-nor', action: 'started', rate: 0.1, time: '2026-12-04T06:00:00.000Z' }];
  const reweighed = { ...maya, patient: { ...maya.patient, weightKg: 90 }, infusionEvents: started };
  for (const infusion of [draft.infusion, legacyInfusion]) {
    const state = infusionState(reweighed, { ...draft, id: 'rx-nor', infusion }, '2026-12-04T06:00:00.000Z', '2026-12-04T08:00:00.000Z');
    assert.equal(state.mlPerHour, 5.4, infusion.weightKg ? 'Recorded dosing weight' : 'Legacy prescriptions use the source record weight');
  }
  assert.equal(dosingWeight(legacyInfusion, maya.patient.id), 72);
  assert.throws(() => draftPrescription({ ...nor, infusion: { ...nor.infusion, rate: 0.6 } }, maya), /within the titration range/);
  assert.throws(() => draftPrescription({ ...nor, infusion: { ...nor.infusion, target: '' } }, maya), /titration target/);
  assert.throws(() => draftPrescription(nor, { ...maya, patient: { ...maya.patient, weightKg: null } }), error => error.code === 'weight');
  assert.throws(() => draftPrescription({ ...nor, infusion: { ...nor.infusion, additives: [] } }, maya), /titrated infusion/);
  const running = { ...draft, id: 'rx-nor', status: 'Active', start: '2026-12-04T06:00:00.000Z' };
  assert.throws(() => draftPrescription(nor, { ...maya, medications: [...maya.medications, running] }, { replacing: running }), /Change at least one/);
  assert.equal(draftPrescription({ ...nor, infusion: { ...nor.infusion, max: 0.4 } }, { ...maya, medications: [...maya.medications, running] }, { replacing: running }).infusion.max, 0.4, 'A changed range is a change');
});

test('infusion entries track the running rate, the volume given and an emptied bag', async () => {
  const { updateInfusion, infusionState, draftPrescription, pumpAdjustment } = await import('../ehr/model.js');
  const maya = patientRecords[0];
  const nor = { ...draftPrescription({ patientId: maya.patient.id, drugId: 'noradrenaline', route: 'IV', dose: '4 mg in 50 mL', frequency: 'Continuous', indication: 'Shock', infusion: { rate: 0.1, min: 0.02, max: 0.5, target: 'MAP ≥ 65 mmHg' } }, maya), id: 'nor', status: 'Active', start: '2026-12-04T06:00:00.000Z' };
  let record = { ...maya, medications: [...maya.medications, nor], infusionEvents: [] };
  const entry = (action, time, extra = {}) => ({ medicationId: 'nor', action, time, ...extra });
  const add = (input, id) => { const saved = { ...updateInfusion(record, input), id }; record = { ...record, infusionEvents: [...record.infusionEvents, saved] }; return saved; };
  assert.throws(() => updateInfusion(record, entry('rate', '2026-12-04T07:00:00.000Z', { rate: 0.2 })), /not running/);
  assert.throws(() => updateInfusion(record, entry('started', '2026-12-04T07:00:00.000Z', { rate: 0.6 })), /0.02–0.5/);
  assert.throws(() => updateInfusion(record, entry('started', '2026-12-04T09:00:00.000Z', { rate: 0.1 })), /future/);
  assert.throws(() => updateInfusion(record, entry('started', '2026-12-04T05:00:00.000Z', { rate: 0.1 })), /before the prescription starts/);
  add(entry('started', '2026-12-04T07:00:00.000Z', { rate: 0.1 }), 'INF-1');
  assert.throws(() => updateInfusion(record, entry('started', '2026-12-04T07:30:00.000Z', { rate: 0.1 })), /already running/);
  assert.throws(() => updateInfusion(record, entry('rate', '2026-12-04T06:30:00.000Z', { rate: 0.2 })), /before the previous entry/);
  assert.throws(() => updateInfusion(record, entry('rate', '2026-12-04T07:30:00.000Z', { rate: 0.1 })), /different rate/);
  add(entry('rate', '2026-12-04T08:00:00.000Z', { rate: 0.2 }), 'INF-2');
  let state = infusionState(record, nor, '2026-12-04T00:00:00.000Z');
  assert.deepEqual([state.running, state.rate, state.mlPerHour, state.volume], [true, 0.2, 10.8, 11], '1 h at 5.4 mL/h, then 30 min at 10.8 mL/h');
  assert.ok(Date.parse(state.emptyAt) > Date.parse(demoNow), 'The syringe is not yet empty');
  add(entry('stopped', '2026-12-04T08:20:00.000Z'), 'INF-3');
  state = infusionState(record, nor, '2026-12-04T00:00:00.000Z');
  assert.deepEqual([state.running, state.rate, state.emptyAt, state.volume], [false, null, null, 9], 'Stopped at 10:20');
  assert.equal(infusionState({ ...record, infusionEvents: record.infusionEvents.map(item => item.id === 'INF-3' ? { ...item, status: 'Entered in error' } : item) }, nor).running, true, 'An entry in error is ignored');

  // A 500 mL bag at 250 mL/h empties after two hours; a new bag restarts the count. Fluid rates are fixed by the prescription.
  const leo = patientRecords[1], fluid = { ...leo.medications.find(item => item.id === 'leo-fluids'), dose: '500 mL', infusion: { unit: 'mL/h', rate: 250, additives: [] }, start: '2026-12-04T04:00:00.000Z' };
  record = { ...leo, medications: [fluid], infusionEvents: [] };
  const fluidEntry = (action, time, extra = {}) => ({ medicationId: fluid.id, action, time, ...extra });
  assert.throws(() => updateInfusion(record, fluidEntry('started', '2026-12-04T04:30:00.000Z', { rate: 100 })), /rate is entered only/);
  assert.equal(updateInfusion(record, fluidEntry('started', '2026-12-04T04:30:00.000Z')).rate, 250, 'A fluid starts at the prescribed rate');
  record.infusionEvents.push({ ...updateInfusion(record, fluidEntry('started', '2026-12-04T04:30:00.000Z')), id: 'F-1' });
  assert.throws(() => updateInfusion(record, fluidEntry('rate', '2026-12-04T05:00:00.000Z')), /changed prescription/);
  assert.equal(infusionState(record, fluid, '2026-12-04T00:00:00.000Z').volume, 500, 'The bag gives no more than it holds');
  assert.equal(infusionState(record, fluid).emptyAt, '2026-12-04T06:30:00.000Z');
  record.infusionEvents.push({ ...updateInfusion(record, fluidEntry('bag', '2026-12-04T07:00:00.000Z')), id: 'F-2' });
  assert.equal(infusionState(record, fluid, '2026-12-04T00:00:00.000Z').volume, 875, 'A new bag at 09:00 gives 375 mL by 10:30');
  assert.throws(() => updateInfusion({ ...record, medications: [{ ...fluid, status: 'Stopped' }] }, fluidEntry('bag', '2026-12-04T08:00:00.000Z')), /Stop the infusion instead/);
  assert.equal(updateInfusion({ ...record, medications: [{ ...fluid, status: 'Stopped' }] }, fluidEntry('stopped', '2026-12-04T08:00:00.000Z')).action, 'stopped', 'An ended prescription can still be stopped at the pump');

  // A running fluid carried over to a changed prescription runs at the old pump rate until the nurse sets the new one.
  const changed = { ...fluid, id: 'leo-fluids-2', infusion: { ...fluid.infusion, rate: 125 } };
  const carried = { ...record, medications: [changed], infusionEvents: [{ id: 'C-1', medicationId: changed.id, action: 'started', time: '2026-12-04T08:00:00.000Z', rate: 250, continued: true }] };
  assert.equal(pumpAdjustment(carried, changed), 125);
  const adjusted = { ...carried, infusionEvents: [...carried.infusionEvents, { ...updateInfusion(carried, { medicationId: changed.id, action: 'rate', time: '2026-12-04T08:10:00.000Z' }), id: 'C-2' }] };
  assert.equal(infusionState(adjusted, changed).rate, 125);
  assert.equal(pumpAdjustment(adjusted, changed), null);

  // A single bag runs once: no new bag, and no restart once stopped.
  const single = { ...fluid, frequency: 'Single administration' };
  record = { ...leo, medications: [single], infusionEvents: [{ ...updateInfusion({ ...record, medications: [single], infusionEvents: [] }, fluidEntry('started', '2026-12-04T04:30:00.000Z')), id: 'S-1' }] };
  assert.equal(infusionState(record, single).emptyAt, '2026-12-04T06:30:00.000Z');
  assert.throws(() => updateInfusion(record, fluidEntry('bag', '2026-12-04T07:00:00.000Z')), /single bag/);
  record.infusionEvents.push({ ...updateInfusion(record, fluidEntry('stopped', '2026-12-04T07:00:00.000Z')), id: 'S-2' });
  assert.throws(() => updateInfusion(record, fluidEntry('started', '2026-12-04T07:30:00.000Z')), /single bag/);
});

test('home medication entries and imports between the home list and hospital stays', async () => {
  const { draftPrescription, importSources, importCandidates } = await import('../ehr/model.js');
  const [maya, , nora] = patientRecords;
  const entry = { patientId: nora.patient.id, drugId: 'amlodipine', route: 'Oral', dose: '5 mg', frequency: 'Once daily', indication: '', source: 'Patient' };
  const draft = draftPrescription(entry, nora, { home: true });
  assert.deepEqual([draft.times, draft.indication, draft.source], [null, '', 'Patient'], 'The home list needs no times and may lack an indication');
  assert.throws(() => draftPrescription({ ...entry, source: 'Neighbour' }, nora, { home: true }), /comes from/);
  assert.throws(() => draftPrescription({ ...entry, drugId: 'saline', route: 'IV', dose: '1,000 mL', frequency: 'Continuous', infusion: { rate: 100 } }, nora, { home: true }), /hospital stay only/);
  assert.throws(() => draftPrescription({ ...entry, patientId: maya.patient.id }, maya, { home: true }), error => error.code === 'duplicate' && /home medication list/.test(error.message));
  const taking = maya.homeMedications.find(item => item.drugId === 'amlodipine');
  assert.throws(() => draftPrescription({ ...entry, source: taking.source, indication: taking.indication }, maya, { home: true, replacing: taking }), /Change at least one detail of the medicine/);
  assert.equal(draftPrescription({ ...entry, dose: '10 mg', source: taking.source }, maya, { home: true, replacing: taking }).dose, '10 mg');

  assert.deepEqual(importSources(maya, 'hospital').map(item => item.id), ['home', 'previous']);
  assert.deepEqual(importSources(maya, 'home').map(item => item.id), ['current', 'previous']);
  assert.deepEqual(importSources(nora, 'home'), [], 'An outpatient without hospital stays has nothing to import');
  const fromHome = importCandidates(maya, 'home', 'hospital');
  assert.deepEqual(fromHome.map(item => [item.id, item.code]), [['home-maya-amlodipine', 'duplicate'], ['home-maya-omeprazole', 'duplicate'], ['home-maya-ibuprofen', null]]);
  assert.deepEqual(fromHome[2].body, { patientId: maya.patient.id, drugId: 'ibuprofen', route: 'Oral', dose: '400 mg', frequency: 'Every 8 hours', indication: 'Back pain' });
  const fromStay = importCandidates(maya, 'previous', 'hospital');
  assert.deepEqual(fromStay.map(item => [item.id, item.code]), [['prev-paracetamol', null], ['prev-ondansetron', 'duplicate'], ['prev-omeprazole', 'duplicate'], ['prev-fluids', null]]);
  assert.deepEqual(fromStay[3].body.infusion, { rate: 83, additives: [{ id: 'kcl', amount: '20 mL' }] }, 'An infusion keeps its rate and additives');
  const atDischarge = importCandidates(maya, 'current', 'home');
  assert.ok(atDischarge.every(item => item.body.source === 'New prescription'));
  assert.deepEqual(atDischarge.filter(item => !item.error).map(item => item.id), ['med-ondansetron', 'med-enoxaparin'], 'Medicines already on the home list are duplicates');
  assert.ok(!importCandidates(maya, 'previous', 'home').some(item => item.id === 'prev-fluids'), 'Infusions never go on the home list');
  assert.throws(() => importCandidates(maya, 'visit-july', 'hospital'), /medication list to import from/);
});
