// Simulation 10 open findings: diagnosis side (F44), hip radiograph (F206), echocardiography (F153),
// prior studies on the radiology report (F222) and the laboratory entry reference (F121).
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientResources } from '../server/ehr-fhir.mjs';
import { patientRecords, demoNow } from '../ehr/model.js';
import { draftDiagnosis, mergeDiagnoses, sideSuffix } from '../ehr/diagnoses.js';
import { draftImagingOrder, findImagingStudies, priorStudies, radiationHistory } from '../ehr/radiology.js';
import { orderCatalogue, searchCatalogue, defaultOrderConfig, draftEcho, machinesOf, studiesOf } from '../ehr/orders.js';
import { entryReference, labResultInput } from '../ehr/lab-results.js';
import { referenceFor, seedConfig } from '../ehr/infection-oncology.js';

const maya = 'DEMO-2048';
const minutesAgo = minutes => new Date(Date.parse(demoNow) - minutes * 60000).toISOString();
const mayaRecord = () => { const record = structuredClone(patientRecords.find(item => item.patient.id === maya)); record.diagnoses = mergeDiagnoses(maya); return record; };

test('F44: a diagnosis takes an optional side that is validated, kept on change and exported', () => {
  const record = mayaRecord(), input = { encounterId: 'current', code: 'S72.0', kind: 'Secondary', certainty: 'Confirmed', onset: null, status: 'Active', onProblemList: false };
  assert.equal(draftDiagnosis({ ...input, side: 'Left' }, record).side, 'Left');
  assert.equal(draftDiagnosis(input, record).side, null, 'no side is not applicable');
  assert.throws(() => draftDiagnosis({ ...input, side: 'Up' }, record), /left, right or bilateral/);
  const current = { ...draftDiagnosis({ ...input, side: 'Right' }, record), id: 'dx-hip', version: 1 };
  assert.equal(draftDiagnosis({ ...input, certainty: 'Suspected' }, record, current).side, 'Right', 'a change without the field keeps the side');
  assert.equal(draftDiagnosis({ ...input, side: null }, record, current).side, null, 'the side can be cleared');
  assert.equal(sideSuffix({ side: 'Bilateral' }), ' · Bilateral');
  assert.equal(sideSuffix({}), '');
  record.diagnoses.push({ ...current, patientId: maya, author: 'Andres Mägi', time: demoNow });
  const condition = patientResources(record).find(item => item.resourceType === 'Condition' && item.code.coding[0].code === 'S72.0');
  assert.deepEqual(condition.bodySite, [{ coding: [{ system: 'http://snomed.info/sct', code: '24028007', display: 'Right' }], text: 'Right' }]);
  assert.equal(patientResources(record).find(item => item.resourceType === 'Condition' && item.code.coding[0].code === 'I10').bodySite, undefined);
});

test('F44: the diagnosis API stores the side and refuses an unknown one', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const body = { patientId: maya, encounterId: 'current', code: 'S72.0', kind: 'Secondary', certainty: 'Confirmed', onset: null, status: 'Active', onProblemList: false };
    assert.equal((await doctor('/diagnoses', 'POST', { ...body, side: 'Middle' })).status, 400);
    const response = await doctor('/diagnoses', 'POST', { ...body, side: 'Left' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.records.find(item => item.patient.id === maya).diagnoses.find(item => item.code === 'S72.0').side, 'Left');
  } finally { await app.close(); }
});

test('F206: a hip radiograph is found by "hip", carries its side and maps to the radiograph machine', async () => {
  assert.ok(findImagingStudies(defaultOrderConfig, 'hip').some(item => item.id === 'imaging-xr-hip'));
  assert.ok(findImagingStudies(defaultOrderConfig, 'x-ray hip').some(item => item.id === 'imaging-xr-hip'));
  assert.ok(searchCatalogue(orderCatalogue(defaultOrderConfig), 'hip').some(item => item.label === 'Hip radiograph'));
  const record = mayaRecord(), order = { encounterId: 'current', modality: 'xr', region: 'hip', contrast: false, priority: 'Urgent', question: 'Fall, shortened rotated leg.', scheduledAt: null };
  const draft = draftImagingOrder({ ...order, side: 'Left' }, record);
  assert.deepEqual([draft.label, draft.procedureCode, draft.side], ['Radiograph · Hip · Left', 'XR-HIP', 'Left']);
  assert.throws(() => draftImagingOrder({ ...order, region: 'chest', side: 'Left' }, record), /hip or limb/);
  assert.throws(() => draftImagingOrder({ ...order, side: 'Up' }, record), /hip or limb/);
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const response = await doctor('/imaging-orders', 'POST', { patientId: maya, studyId: 'imaging-xr-hip', ...order, side: 'Right' });
    assert.equal(response.status, 200, response.data.error);
    const saved = response.data.imagingOrders.at(-1);
    assert.equal(saved.machineId, 'machine-xr');
    assert.deepEqual([saved.label, saved.procedureCode, saved.side], ['Hip radiograph · Right', 'XR-HIP', 'Right']);
    assert.deepEqual(machinesOf(defaultOrderConfig, studiesOf(defaultOrderConfig).find(item => item.id === saved.studyId)).map(item => item.id), ['machine-xr'], 'booked on the radiograph machine');
  } finally { await app.close(); }
});

test('F153: transthoracic echocardiography is orderable and completed with a structured report', async () => {
  for (const query of ['echo', 'TTE', 'echocardiogram']) assert.ok(searchCatalogue(orderCatalogue(defaultOrderConfig), query).some(item => item.label === 'Transthoracic echocardiography'), query);
  const report = { performedAt: minutesAgo(20), lvef: 35, findings: 'Dilated left ventricle with global hypokinesia.', conclusion: 'Moderately reduced systolic function.' };
  assert.deepEqual(draftEcho(report, demoNow), report);
  assert.equal(draftEcho({ ...report, findings: undefined }, demoNow).findings, null);
  assert.throws(() => draftEcho({ ...report, lvef: 120 }, demoNow), /ejection fraction/);
  assert.throws(() => draftEcho({ ...report, conclusion: ' ' }, demoNow), /conclusion/);
  assert.throws(() => draftEcho({ ...report, rhythm: 'Sinus rhythm' }, demoNow));
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), cardiologist = await app.as('demo-siim');
    let response = await doctor('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: 'services-echo', priority: 'Urgent', plannedAt: null });
    assert.equal(response.status, 200, response.data.error);
    const order = response.data.serviceOrders.at(-1);
    assert.equal((await cardiologist(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 1, ecg: { performedAt: minutesAgo(20), rhythm: 'Sinus rhythm', rate: 70, interpretation: 'x' } })).status, 400, 'an echo order takes no ECG');
    response = await cardiologist(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 1, echo: report });
    assert.equal(response.status, 200, response.data.error);
    const done = response.data.serviceOrders.find(item => item.id === order.id);
    assert.deepEqual([done.status, done.doneAt, done.echo.lvef, done.echo.by], ['Done', report.performedAt, 35, 'Siim Pärn']);
    const event = response.data.records.find(item => item.patient.id === maya).events.find(item => item.serviceOrderId === order.id);
    assert.deepEqual([event.status, event.detail, event.result], ['Done', 'LVEF 35 % · Siim Pärn', report.conclusion]);
  } finally { await app.close(); }
});

test('F222: the report screen lists earlier studies of the patient and radiation history links its reports', () => {
  const record = mayaRecord();
  record.imaging = [
    { id: 'old', title: 'Chest radiograph', modality: 'Radiograph', time: '2026-10-01T10:00:00+03:00', doseMsv: 0.1 },
    { id: 'older', title: 'CT · Abdomen', modality: 'CT', time: '2026-06-01T10:00:00+03:00', doseMsv: 7 },
    { id: 'same-order', imagingOrderId: 'IMG-1', title: 'Radiograph · Hip', modality: 'Radiograph', time: '2026-11-01T10:00:00+02:00' },
    { id: 'later', title: 'Ultrasound · Abdomen', modality: 'Ultrasound', time: '2026-12-09T10:00:00+02:00' },
  ];
  const item = { id: 'event:x', imagingOrderId: 'IMG-1', time: '2026-12-01T10:00:00+02:00' };
  assert.deepEqual(priorStudies(record, item).map(report => report.id), ['old', 'older'], 'newest first; this order and later studies left out');
  assert.deepEqual(priorStudies(record, { id: 'older', report: record.imaging[1], time: record.imaging[1].time }).map(report => report.id), [], 'a seeded report is not its own prior');
  assert.deepEqual(radiationHistory(record).rows.map(row => row.reportId), ['same-order', 'old', 'older'], 'ionising entries open their report');
});

test('F121: the entry form uses the release reference, also after another analyser is chosen', () => {
  const female = { id: 'P-TEEN', sex: 'Female', dob: '2008-12-10' };
  // She turned 18 on the demo day; the specimen was collected the day before, as the release takes it.
  const item = { patientId: female.id, collectedAt: '2026-12-09T08:00:00+02:00', time: '2026-12-09T07:00:00+02:00' };
  const ctx = { records: [{ patient: female }], infectionOncology: { config: seedConfig } };
  const release = referenceFor('hb', 'sysmex', female, seedConfig.referenceRanges, item.collectedAt);
  assert.deepEqual(entryReference(ctx, item, 'sysmex', 'hb'), release);
  assert.equal(release.basis, 'Catalogue default', 'aged 17 at collection');
  const adult = { ...item, collectedAt: '2026-12-10T08:00:00+02:00' };
  assert.deepEqual([entryReference(ctx, adult, 'sysmex', 'hb').low, entryReference(ctx, adult, 'cobas', 'hb').low], [117, 120]);
  // Choosing another analyser moves the shown range and flag to the one the release stores.
  const flag = { textContent: '', classList: { toggle() {} } }, range = { textContent: '120–160' };
  const input = { value: '118', dataset: { resultTest: 'hb', refLow: '120', refHigh: '160', refs: JSON.stringify({ cobas: [120, 160, '120–160'], sysmex: [117, 153, '117–153'] }) } };
  input.parentElement = { querySelector: selector => selector === '[data-result-range]' ? range : flag };
  labResultInput({ id: 'result-analyser', value: 'sysmex', closest: () => ({ querySelectorAll: () => [input] }) });
  assert.deepEqual([input.dataset.refLow, input.dataset.refHigh, range.textContent, flag.textContent], [117, 153, '117–153', '']);
  labResultInput({ id: 'result-analyser', value: 'cobas', closest: () => ({ querySelectorAll: () => [input] }) });
  assert.match(flag.textContent, /Low/);
});
