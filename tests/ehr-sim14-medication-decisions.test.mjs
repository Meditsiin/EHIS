import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from './ehr-fixture.mjs';
import { demoNow, draftPrescription, infusionState, onceStatus, patientRecords, plannedDoses, tallinnDate, updateDose, updateInfusion } from '../ehr/model.js';
import { breastfeeding, decisionSupport, draftEPrescription, drugInfo, fhirMedicationBundle, queryPrescriptionCentre } from '../ehr/medication-chart.js';
import { fluidBalance, flowsheetBalances } from '../ehr/nursing.js';
import { translate } from '../ehr/i18n.js';

const patientId = 'DEMO-2048';
const hours = delta => new Date(Date.parse(demoNow) + delta * 3600000).toISOString();
const base = patientRecords.find(item => item.patient.id === patientId);
const chart = (medications, doseRecords = []) => ({ ...base, medications, doseRecords, infusionEvents: [], homeMedications: [] });

test('Once expires at 24 h from the moved time, honours repeat orders and retains a reasoned late dose', () => {
  const order = { id: 'TEST', drugId: 'paracetamol', dose: '500 mg', route: 'Oral', frequency: 'Once', status: 'Active', start: hours(-25) };
  const doseId = plannedDoses(order, tallinnDate(order.start), 1)[0].id;
  const moved = { medicationId: order.id, action: 'rescheduled', id: doseId, time: hours(-23) };
  assert.equal(onceStatus(order, [moved]), 'Active');
  assert.equal(onceStatus(order, [moved], hours(1)), 'Expired');
  const expired = { ...order, status: onceStatus(order, []) };
  assert.equal(expired.status, 'Expired');
  const record = chart([expired]);
  assert.equal(fhirMedicationBundle(record).entry[0].resource.status, 'cancelled');
  const input = { medicationId: order.id, doseId, action: 'given', time: order.start };
  assert.throws(() => updateDose(record, input), /late entry reason/);
  const given = updateDose(record, { ...input, reason: 'Delayed documentation' });
  assert.equal(onceStatus(order, [given]), 'Completed');
  assert.equal(onceStatus({ ...order, repeat: { count: 1 } }, [given]), 'Active');
  assert.throws(() => updateDose(record, { ...input, reason: 'Change', action: 'rescheduled', time: hours(1) }), /expired/);
});

test('A stopped infusion accepts one closed, reasoned run before the stop and does not restart the pump', () => {
  const order = { id: 'GLU', ...draftPrescription({ drugId: 'glucose', route: 'IV', dose: '1,000 mL', frequency: 'Continuous', infusion: { rate: 80, additives: [] } }, chart([])), status: 'Stopped', start: hours(-12), end: hours(-1) };
  const record = chart([order]), body = { medicationId: order.id, action: 'started', time: hours(-4), runUntil: hours(-2), reason: 'Theatre record' };
  for (const change of [{ reason: '' }, { time: hours(-13) }, { time: hours(-1) }, { runUntil: hours(0) }, { runUntil: undefined }, { runUntil: hours(-5) }]) assert.throws(() => updateInfusion(record, { ...body, ...change }));
  const entry = updateInfusion(record, body);
  assert.equal(entry.lateEntry, true);
  const saved = { ...record, infusionEvents: [entry] };
  const state = infusionState(saved, order, hours(-5), demoNow);
  assert.deepEqual([state.running, state.volume, state.last.time], [false, 160, hours(-2)]);
  assert.throws(() => updateInfusion(saved, body), /previous entry/);
  assert.equal(infusionState({ ...record, infusionEvents: [{ ...entry, status: 'Entered in error' }] }, order, hours(-5), demoNow).volume, 0);
});

test('The prescription centre keeps the home last day independent of dispensing validity', () => {
  const home = { id: 'HOME1', status: 'Taking', drugId: 'enoxaparin', name: 'Enoxaparin', route: 'Subcutaneous', dose: '40 mg', frequency: 'Once daily', until: '2027-01-15' };
  const record = { ...chart([]), homeMedications: [home] };
  const issued = draftEPrescription(home, record, { name: 'Demo' }, 'RX1', demoNow);
  assert.notEqual(issued.validUntil, home.until);
  assert.equal(queryPrescriptionCentre(record, [issued]).at(-1).until, home.until);
  assert.throws(() => draftEPrescription({ ...home, until: '2026-01-01' }, record, {}, 'RX2', demoNow), /past/);
});

test('Milk feeds use water content at administration time, once even if also entered by hand', () => {
  const feeds = [{ id: 'MILK', drugId: 'breast-milk', dose: '10 mL', route: 'Nasogastric' }, { id: 'FORMULA', drugId: 'infant-formula', dose: '5 mL', route: 'Oral' }];
  const doses = feeds.map(order => ({ medicationId: order.id, action: 'given', time: hours(-1) }));
  const record = chart(feeds, [...doses, { ...doses[0], action: 'skipped' }, { ...doses[0], time: hours(1) }]);
  const manual = { patientId, direction: 'in', route: 'Breast milk', kind: 'fluid', time: hours(-1), volume: 10 };
  const balance = fluidBalance(record, [manual], hours(-2), demoNow);
  assert.deepEqual(balance.byRoute, { 'Breast milk': 8.8, Enteral: 4.5 });
  assert.equal(balance.net, 13.3);
  assert.equal(flowsheetBalances(record, [], hours(-2), demoNow)[0].intake, 13.3);
  assert.equal(fluidBalance(record, [manual, manual], hours(-2), demoNow).intake, 23.3);
  assert.equal(fluidBalance(chart(feeds), [manual], hours(-2), demoNow).intake, 10);
});

test('A feeding plan activates demo lactation advice and a codeine warning, with translated notes', () => {
  const record = { ...chart([]), specialties: [{ kind: 'birth', status: 'Signed', values: { feedingPlan: 'Breastfeeding' } }] };
  const alertFor = drugId => decisionSupport({ drugId }, record).find(item => item.kind === 'breastfeeding');
  assert.equal(alertFor('codeine').severity, 'major');
  assert.equal(alertFor('ibuprofen').params.level, 'Compatible');
  assert.equal(alertFor('labetalol').params.level, 'Use with caution');
  assert.equal(translate('et', drugInfo('codeine').breastfeeding.level), 'Väldi');
  const plan = { kind: 'postnatal', status: 'Active', values: { feedingPlan: 'Expressing for the neonatal unit' } };
  record.specialties.push(plan);
  assert.equal(breastfeeding(record), true);
  plan.values.feedingPlan = 'Formula';
  assert.equal(alertFor('codeine'), undefined);
});

test('API checks each round time atomically and audits a bounded historical infusion', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const chartOf = data => data.records.find(item => item.patient.id === patientId);
    const items = ['med-amlodipine', 'med-omeprazole'].map(id => ({ medicationId: id, doseId: id + '@2026-12-04T08:00' }));
    const round = { patientId, action: 'given', time: hours(-2), items };
    items[1].time = hours(1);
    assert.equal((await nurse('/doses/batch', 'POST', round)).status, 400);
    items[1].time = hours(-1);
    const response = await nurse('/doses/batch', 'POST', round);
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(items.map(item => chartOf(response.data).doseRecords.find(dose => dose.id === item.doseId).time), [hours(-2), hours(-1)]);
    const prescribed = await doctor('/medications', 'POST', { patientId, drugId: 'glucose', route: 'IV', dose: '1,000 mL', frequency: 'Continuous', startAt: hours(-5), infusion: { rate: 80, additives: [] } });
    assert.equal(prescribed.status, 200, prescribed.data.error);
    const medicationId = chartOf(prescribed.data).medications.findLast(item => item.drugId === 'glucose').id;
    assert.equal((await doctor('/medications/' + medicationId + '/stop', 'POST', { reason: 'No longer needed' })).status, 200);
    const past = { patientId, medicationId, action: 'started', time: hours(-4), runUntil: hours(-3), reason: 'Theatre record' };
    assert.equal((await nurse('/infusions', 'POST', { ...past, reason: '' })).status, 400);
    const saved = await nurse('/infusions', 'POST', past);
    assert.equal(saved.status, 200, saved.data.error);
    const after = chartOf(saved.data);
    assert.equal(after.infusionEvents.find(item => item.medicationId === medicationId).runUntil, hours(-3));
    assert.equal(infusionState(after, after.medications.find(item => item.id === medicationId)).running, false);
  } finally { await app.close(); }
});
