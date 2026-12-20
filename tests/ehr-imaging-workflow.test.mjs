// Imaging: safety warnings when ordering, moving and cancelling an order, signing a report and what radiographers see.
// All data is fictional.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords } from '../ehr/model.js';
import { imagingWarnings } from '../ehr/radiology.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051';

test('imaging warns of a current anticoagulant and of isolation from Patient details not already in the register', () => {
  const ct = { modality: 'ct', region: 'head', contrast: false };
  const onMedicine = medications => ({ patient: { id: 'P-TEST', sex: 'Female', age: 84, allergies: [], conditions: [] }, medications, observations: [], imaging: [] });
  const anticoagulant = medications => imagingWarnings(ct, onMedicine(medications), [], []).filter(item => item.text.startsWith('Anticoagulant'));
  assert.deepEqual(anticoagulant([{ name: 'Apixaban', status: 'Paused' }]).map(item => [item.params.medicine, item.level]), [['Apixaban', 'warn']]);
  assert.deepEqual(anticoagulant([{ name: 'Apixaban', status: 'Stopped' }]), []);
  const base = patientRecords.find(record => record.patient.id === leo);
  const record = { ...base, medications: [], patient: { ...base.patient, conditions: [], isolation: [{ category: 'Contact and droplet', reason: 'Suspected influenza', since: '2026-12-01' }, { category: 'Protective', reason: 'Neutropenia', since: '2026-12-01' }] } };
  const isolation = infections => imagingWarnings({ modality: 'us', region: 'abdomen', contrast: false }, record, [], infections).filter(item => item.text.includes('Plan precautions')).map(item => [item.params.isolation, item.params.agent]);
  assert.deepEqual(isolation([]), [['Contact and droplet isolation', 'Suspected influenza'], ['Protective isolation', 'Neutropenia']]);
  const flu = { id: 'IO-1', type: 'infection', kind: 'Infection', patientId: leo, agentId: 'influenza', isolation: 'Contact and droplet', from: '2026-12-01T00:00:00.000Z', to: null };
  assert.deepEqual(isolation([flu]), [['Contact and droplet isolation', 'Influenza'], ['Protective isolation', 'Neutropenia']], 'the register entry replaces the same precaution');
});

test('API: the orderer moves an urgent order or cancels with a reason; signing needs the technique; radiographers see no draft findings', async () => {
  const app = await fixture();
  try {
    const andres = await app.as('demo-andres'), indrek = await app.as('demo-indrek'), jaana = await app.as('demo-jaana'), toivo = await app.as('demo-radiographer');
    const later = '2026-12-04T12:00:00+02:00', night = '2026-12-05T04:00:00+02:00';
    const order = async priority => (await andres('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', modality: 'ct', region: 'head', contrast: false, priority, question: 'Fall with head injury on apixaban.', scheduledAt: later })).data.imagingOrders.at(-1);
    const urgent = await order('Urgent');
    const move = (caller, item, scheduledAt) => caller(`/imaging-orders/${item.id}/schedule`, 'POST', { expectedVersion: item.version, scheduledAt });
    assert.equal((await move(jaana, urgent, night)).status, 403, 'only the orderer or the performing staff move an order');
    assert.equal((await move(andres, urgent, '2020-01-01T04:00:00+02:00')).status, 400, 'not in the past');
    let response = await move(andres, urgent, night);
    assert.equal(response.status, 200, response.data.error);
    assert.equal(Date.parse(response.data.imagingOrders.find(item => item.id === urgent.id).scheduledAt), Date.parse(night), 'an urgent order may be agreed outside booking hours');
    const routine = await order('Routine');
    assert.equal((await move(andres, routine, night)).status, 400, 'a routine order needs a free calendar time');

    const cancel = (caller, reason) => caller(`/imaging-orders/${routine.id}/cancel`, 'POST', { expectedVersion: routine.version, reason });
    assert.equal((await cancel(andres, '  ')).status, 400, 'a cancellation needs a reason');
    assert.equal((await cancel(jaana, 'Wrong order')).status, 403);
    response = await cancel(andres, 'Duplicate of the urgent order');
    assert.equal(response.status, 200, response.data.error);
    const cancelled = response.data.imagingOrders.find(item => item.id === routine.id);
    assert.deepEqual([cancelled.status, cancelled.cancelReason, cancelled.cancelledBy], ['cancelled', 'Duplicate of the urgent order', 'Andres Mägi']);

    const id = `event:${maya}:imaging-${urgent.id}`, route = `/imaging-reports/${encodeURIComponent(id)}`;
    for (const status of ['In progress', 'Performed']) assert.equal((await indrek('/staff', 'POST', { id, patientId: maya, role: 'radiology', status }, 'radiology')).status, 200);
    const report = { findings: 'Thin right subdural haematoma, 4 mm.', impression: 'Acute subdural haematoma without mass effect.' };
    assert.equal((await indrek(`${route}/save`, 'POST', { patientId: maya, report, expectedVersion: 0 }, 'radiology')).status, 200, 'a draft without technique is saved');
    const stale = await toivo(`${route}/save`, 'POST', { patientId: maya, report: { technique: 'CT head, no contrast.' }, expectedVersion: 0 }, 'radiology');
    assert.deepEqual([stale.status, stale.data.code, stale.data.current?.version], [409, 'version_conflict', 1]);
    assert.ok(!JSON.stringify(stale.data).includes('haematoma'), 'a radiographer’s conflict does not return the draft findings');
    assert.equal((await indrek(`${route}/sign`, 'POST', { patientId: maya, report, expectedVersion: 1 }, 'radiology')).status, 400, 'signing needs the technique');
    assert.equal((await indrek(`${route}/sign`, 'POST', { patientId: maya, report: { ...report, technique: 'Non-contrast CT head.' }, expectedVersion: 1 }, 'radiology')).status, 200);

    // A radiographer's chart stays closed, even after a doctor's temporary grant.
    assert.equal((await toivo(`/patients/${leo}/chart`)).status, 403);
    assert.equal((await andres(`/patients/${leo}/access-grants`, 'POST', { userId: 'demo-radiographer', durationHours: 4, reason: { kind: 'treatment' } })).status, 200);
    assert.equal((await toivo(`/patients/${leo}/chart`)).status, 403);
  } finally { await app.close(); }
});
