// SIM12 fix phase B: laboratory, microbiology, radiology, order catalogues and procedure calendars.
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoNow, addDays, tallinnDate, tallinnTimeToISO, draftOrder, draftOrderSeries } from '../ehr/model.js';
import { seedSlotsAround, draftServiceOrders, defaultOrderConfig, orderCatalogue, searchCatalogue } from '../ehr/orders.js';
import { resultOwner, phonedContent, criticalFlag } from '../ehr/lab-results.js';
import { draftMicro } from '../ehr/infection-oncology.js';
import { imagingWarnings } from '../ehr/radiology.js';

test('procedure calendars open the seeded hours around a later demo date', () => {
  const later = tallinnDate(addDays(tallinnDate(demoNow), 40) + 'T10:00:00Z'), day = addDays(later, 14);
  assert.ok(seedSlotsAround(`${later}T08:00:00Z`).some(slot => slot.studyId === 'services-gastroscopy' && slot.date === day), 'Endoscopy has hours two weeks after the moved clock');
});

test('an urgent procedure keeps its agreed time outside the slots; a past time is refused', () => {
  const record = { patient: { id: 'P1' }, encounters: [{ id: 'current' }] }, book = { config: defaultOrderConfig, slots: [], serviceOrders: [], imagingOrders: [] };
  const at = tallinnTimeToISO(`${addDays(tallinnDate(demoNow), 1)}T06:30`), fields = { 'Anticoagulant or antiplatelet medicine in use': false };
  const [order] = draftServiceOrders({ serviceId: 'services-gastroscopy', encounterId: 'current', priority: 'Urgent', plannedAt: at, fields }, { record, book });
  assert.equal(order.plannedAt, new Date(at).toISOString());
  assert.throws(() => draftServiceOrders({ serviceId: 'services-gastroscopy', encounterId: 'current', priority: 'Urgent', plannedAt: '2020-01-01T06:30:00Z', fields }, { record, book }), /urgent order/);
});

test('a critical result goes to its orderer; the phone call keeps the values read out', () => {
  const context = { orders: [{ id: 'O1', requester: 'Rasmus Kuusk' }], records: [{ patient: { id: 'P1', clinician: 'Helen Vaher' }, encounters: [{ type: 'Inpatient', status: 'Active', responsible: 'Helen Vaher' }] }] };
  assert.equal(resultOwner({ patientId: 'P1', orderId: 'O1', values: { hb: 63 } }, context), 'Rasmus Kuusk');
  assert.equal(resultOwner({ patientId: 'P1', orderId: 'O1', values: { hb: 100 } }, context), 'Helen Vaher', 'a routine result stays with the responsible doctor');
  assert.equal(criticalFlag('neut', 0.2), 'low');
  assert.deepEqual(phonedContent({ values: { hb: 63, plt: 140 } }), { values: { hb: 63 } });
});

test('blood gas: sample type, analyser potassium and glucose, Estonian search; hourly glucose monitoring', () => {
  const order = draftOrder({ panelId: 'gas', material: 'Venous blood', timing: 'now', priority: 'urgent' }, 'DEMO-2048');
  assert.equal(order.specimen, 'Venous blood · blood gas syringe');
  assert.ok(order.testIds.includes('gask') && order.testIds.includes('gasglucose'));
  assert.throws(() => draftOrder({ testIds: ['crp'], material: 'Venous blood', timing: 'now', priority: 'routine' }, 'DEMO-2048'));
  const catalogue = orderCatalogue(defaultOrderConfig);
  assert.ok(searchCatalogue(catalogue, 'veregaas').some(entry => entry.id === 'lab:panel:gas'));
  assert.ok(searchCatalogue(catalogue, 'CEA').some(entry => entry.id === 'lab:test:cea'));
  assert.ok(searchCatalogue(catalogue, 'crossmatch').some(entry => entry.type === 'blood'));
  assert.equal(draftOrderSeries({ testIds: ['pocglucose'], timing: 'now', priority: 'routine', repeat: { every: 1, count: 24 } }, 'DEMO-2048').length, 24);
});

test('micro: ESBL step-down agents and time to positivity', () => {
  const { micro } = draftMicro({ micro: { material: 'Blood culture', growth: true, timeToPositivity: 9.5, organisms: [{ organismId: 'ecoli', mic: { etp: 0.12, amk: 4 }, sir: { fos: 'S' } }] } }, true);
  assert.equal(micro.timeToPositivity, 9.5);
  assert.deepEqual(Object.keys(micro.organisms[0].susceptibility).sort(), ['amk', 'etp', 'fos']);
  assert.throws(() => draftMicro({ micro: { material: 'Urine', growth: true, timeToPositivity: 9, organisms: [] } }), /time to positivity/);
});

test('contrast CT warns when the eGFR is below 45', () => {
  const record = { patient: { id: 'P1', allergies: [], conditions: [] }, medications: [], imaging: [], observations: [{ testId: 'egfr', value: 36, time: demoNow }] };
  assert.ok(imagingWarnings({ modality: 'ct', region: 'cap', contrast: true }, record, [], []).some(item => item.level === 'warn' && /below 45/.test(item.text)));
});

test('SIM12 0L6: typing creatinine shows the eGFR the release will calculate', async () => {
  const { labResultInput, egfrFrom } = await import('../ehr/lab-results.js');
  const patient = { sex: 'Male', age: 60 }, egfr = { dataset: { resultTest: 'egfr', egfrPatient: JSON.stringify(patient) }, placeholder: '' };
  const creatinine = { dataset: { resultTest: 'creatinine', refLow: '60', refHigh: '110' }, value: '80', closest: () => ({ querySelector: () => egfr }), parentElement: { querySelector: () => null } };
  labResultInput(creatinine);
  assert.equal(egfr.placeholder, `Calculated: ${egfrFrom(80, patient)}`);
  labResultInput({ ...creatinine, value: '' });
  assert.equal(egfr.placeholder, '');
});

test('SIM12 1D13 and 4X2: own-sample tests split into orders; the procedure protocol is checked', async () => {
  const { splitOrderCommand, draftOrderSeries } = await import('../ehr/model.js');
  const { draftProcedureProtocol } = await import('../ehr/orders.js');
  const groups = splitOrderCommand({ testIds: ['crp', 'culture', 'bloodculture'], material: 'Urine', sets: 2, urgentTestIds: ['crp'], timing: 'now', priority: 'routine' });
  assert.deepEqual(groups.map(group => [group.testIds.join(), group.material, group.sets, group.urgentTestIds?.join()]), [['crp', undefined, undefined, 'crp'], ['culture', 'Urine', undefined, ''], ['bloodculture', undefined, 2, '']]);
  assert.ok(groups.every(group => draftOrderSeries(group, 'DEMO-2048').length === 1));
  assert.deepEqual(splitOrderCommand({ testIds: ['crp', 'sodium'] }), [{ testIds: ['crp', 'sodium'] }], 'ordinary tests stay one order');
  const start = new Date(Date.parse(demoNow) - 3600000).toISOString();
  assert.deepEqual(draftProcedureProtocol({ operator: ' Dr A ', sedation: 'None', specimen: '', device: 'Port removed' }, start, demoNow), { operator: 'Dr A', sedation: 'None', device: 'Port removed' });
  assert.throws(() => draftProcedureProtocol({ operator: '', sedation: 'None' }, start, demoNow), /operator/);
  assert.throws(() => draftProcedureProtocol({ operator: 'A', sedation: 'None', endAt: new Date(Date.parse(start) - 60000).toISOString() }, start, demoNow), /previous step/);
});
