import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { demoNow, addDays, tallinnDate } from '../ehr/model.js';
import { studiesOf, freeTimes, bookOf } from '../ehr/orders.js';

const maya = 'DEMO-2048';
const minutesAgo = minutes => new Date(Date.parse(demoNow) - minutes * 60000).toISOString();
let app;
test.before(async () => { app = await fixture(); });
test.after(() => app.close());

test('emergency imaging queues without a slot, a critical finding notifies the requester, and a hip radiograph keeps its side', async () => {
  const doctor = await app.as('demo-andres'), radiologist = await app.as('demo-indrek');
  const base = { patientId: maya, encounterId: 'current', modality: 'xr', region: 'chest', contrast: false, question: 'Chest pain. Pneumothorax?', scheduledAt: null };
  let response = await doctor('/imaging-orders', 'POST', { ...base, priority: 'Emergency' });
  assert.equal(response.status, 200);
  const order = response.data.imagingOrders.at(-1);
  assert.equal(order.asap, true);
  assert.ok(Math.abs(Date.parse(order.scheduledAt) - Date.parse(order.createdAt)) < 1000, 'queued at the time of ordering');
  assert.equal((await doctor('/imaging-orders', 'POST', { ...base, priority: 'Emergency' })).status, 200, 'a second emergency order is not refused for a taken slot');
  assert.equal((await doctor('/imaging-orders', 'POST', { ...base, priority: 'Routine' })).data.imagingOrders.at(-1).scheduledAt, null, 'a routine order waits for radiology to book it');
  const id = `event:${maya}:imaging-${order.id}`;
  assert.equal((await radiologist('/staff', 'POST', { id, patientId: maya, role: 'radiology', status: 'In progress' }, 'radiology')).status, 200, 'started without booking a slot');
  response = await radiologist(`/imaging-reports/${encodeURIComponent(id)}/sign`, 'POST', { patientId: maya, report: { technique: 'Standard protocol.', findings: 'Large left pneumothorax.', impression: 'Left tension pneumothorax.' }, critical: true, expectedVersion: 0 }, 'radiology');
  assert.equal(response.status, 200);
  assert.ok((await doctor('/workspace')).data.teamwork.notices.some(row => row.label === 'Critical imaging finding' && row.sourceId === id && !row.readAt), 'the requesting doctor is notified');
  const hip = { patientId: maya, encounterId: 'current', studyId: 'imaging-xr-hip', modality: 'xr', region: 'hip', contrast: false, priority: 'Urgent', question: 'Fall, shortened rotated leg.', scheduledAt: null };
  assert.equal((await doctor('/imaging-orders', 'POST', { ...hip, side: 'Up' })).status, 400);
  response = await doctor('/imaging-orders', 'POST', { ...hip, side: 'Right' });
  assert.equal(response.status, 200, response.data.error);
  const saved = response.data.imagingOrders.at(-1);
  assert.deepEqual([saved.label, saved.procedureCode, saved.side, saved.machineId], ['Hip radiograph · Right', 'XR-HIP', 'Right', 'machine-xr']);
});

test('echocardiography and procedures are completed with their structured results on the chart event', async () => {
  const doctor = await app.as('demo-andres'), cardiologist = await app.as('demo-siim');
  let response = await doctor('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: 'services-echo', priority: 'Urgent', plannedAt: null });
  assert.equal(response.status, 200, response.data.error);
  const echo = response.data.serviceOrders.at(-1);
  const report = { performedAt: minutesAgo(20), lvef: 35, findings: 'Dilated left ventricle with global hypokinesia.', conclusion: 'Moderately reduced systolic function.' };
  assert.equal((await cardiologist(`/service-orders/${echo.id}/done`, 'POST', { expectedVersion: 1, ecg: { performedAt: minutesAgo(20), rhythm: 'Sinus rhythm', rate: 70, interpretation: 'x' } })).status, 400, 'an echo order takes no ECG');
  assert.equal((await cardiologist(`/service-orders/${echo.id}/done`, 'POST', { expectedVersion: 1, echo: { ...report, lvef: 120 } })).status, 400);
  response = await cardiologist(`/service-orders/${echo.id}/done`, 'POST', { expectedVersion: 1, echo: report });
  assert.equal(response.status, 200, response.data.error);
  const event = id => response.data.records.find(item => item.patient.id === maya).events.find(item => item.serviceOrderId === id);
  assert.deepEqual([event(echo.id).status, event(echo.id).detail, event(echo.id).result], ['Done', 'LVEF 35 % · Siim Pärn', report.conclusion]);

  const data = (await doctor('/workspace')).data, study = studiesOf(data.orderConfig).find(item => item.label === 'Gastroscopy');
  const plannedAt = freeTimes(study, addDays(tallinnDate(demoNow), 1), bookOf(data))[0];
  const order = (await doctor('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: study.id, priority: 'Routine', plannedAt, fields: { 'Anticoagulant or antiplatelet medicine in use': false } })).data.serviceOrders.at(-1);
  assert.equal((await doctor(`/service-orders/${order.id}/accept`, 'POST', { expectedVersion: 1 })).status, 200);
  assert.equal((await doctor(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 2, findings: 'x'.repeat(2001) })).status, 400);
  response = await doctor(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 2, findings: 'Grade A oesophagitis. No bleeding source.' });
  assert.equal(response.status, 200);
  assert.equal(event(order.id).result, 'Grade A oesophagitis. No bleeding source.');
});
