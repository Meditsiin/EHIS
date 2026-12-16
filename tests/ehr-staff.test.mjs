import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords, draftOrder, confirmOrder, parseCommand } from '../ehr/model.js';
import { getStaffItems, patientLabWorkflow, specimenLinks } from '../ehr/staff.js';
test('the lab worklist and its dialog identify both sides of a recollection', () => {
  const patient = patientRecords[0], base = { patientId: patient.patient.id, tests: ['Hb'] };
  const orders = [{ ...base, status: 'cancelled', id: 'ORD-1', repeatedBy: 'ORD-2' },
    { ...base, status: 'ordered', id: 'ORD-2', repeatOf: 'ORD-1' }];
  const { byOrder } = patientLabWorkflow(patient, { orders, staffUpdates: [] });
  for (const id of ['ORD-1', 'ORD-2']) {
    const links = specimenLinks(byOrder.get(id), String);
    assert.match(links, /ORD-1/);
    assert.match(links, /ORD-2/);
  }
});

test('patient lab workflow indexes only this chart and keeps outstanding collections in time order', () => {
  const [maya, leo] = patientRecords, patientId = maya.patient.id;
  const order = { patientId, tests: ['Hb'], seriesId: 'series', status: 'ordered' };
  const orders = [3, 2, 1].map(day => ({ ...order, id: 'order-' + day, scheduledAt: `2026-12-0${day}T08:00:00Z` }));
  const staffUpdates = [{ role: 'laboratory', patientId, id: `order:${patientId}:order-1`, status: 'Collected' }];
  const other = { ...orders[0], id: 'other', patientId: leo.patient.id };
  const { selected, byOrder, remaining } = patientLabWorkflow(maya, { orders: [other, ...orders], staffUpdates });
  assert.deepEqual(selected, orders);
  assert.equal(byOrder.size, 3);
  assert.equal(byOrder.get('order-1').status, 'Collected');
  assert.deepEqual(remaining.get('series'), [orders[1], orders[0]]);
});

test('EHR staff updates stay attached to their patient and cannot revive cancelled orders', () => {
  const maya = patientRecords[0], leo = patientRecords[1];
  const order = confirmOrder(draftOrder(parseCommand('order renal panel tomorrow morning'), maya.patient.id));
  const args = { role: 'laboratory', records: patientRecords, orders: [order] };
  const item = getStaffItems(args).find(item => item.orderId === order.id);
  assert.equal(item.status, 'Awaiting collection');
  const update = { id: item.id, patientId: maya.patient.id, role: 'laboratory', status: 'Specimen received' };
  assert.equal(getStaffItems({ ...args, staffUpdates: [update] }).find(item => item.orderId === order.id).status, 'Specimen received');
  for (const invalid of [{ ...update, patientId: leo.patient.id }, { ...update, role: 'radiology' }, { ...update, status: 'Invented status' }]) {
    assert.equal(getStaffItems({ ...args, staffUpdates: [invalid] }).find(item => item.orderId === order.id).status, 'Awaiting collection');
  }
  const cancelled = getStaffItems({ ...args, orders: [{ ...order, status: 'cancelled' }], staffUpdates: [update] }).find(item => item.orderId === order.id);
  assert.equal(cancelled.status, 'Cancelled');
});

test('EHR staff workflow changes do not fabricate laboratory values or radiology reports', () => {
  const order = confirmOrder(draftOrder(parseCommand('order liver panel tomorrow morning')));
  const labArgs = { role: 'laboratory', records: patientRecords, orders: [order] };
  const lab = getStaffItems(labArgs).find(item => item.orderId === order.id);
  const released = getStaffItems({ ...labArgs, staffUpdates: [{ id: lab.id, patientId: lab.patientId, role: 'laboratory', status: 'Released', results: [{ value: 123 }] }] }).find(item => item.id === lab.id);
  assert.equal(released.status, 'Released');
  assert.deepEqual(released.results, []);
  const imagingArgs = { role: 'radiology', records: patientRecords };
  const queue = getStaffItems(imagingArgs);
  assert.equal(queue.filter(item => item.report?.id === 'image-ultrasound-current').length, 1, 'Linked reports are not duplicated in the queue');
  const pending = queue.find(item => item.sourceEventId === 'event-chest-order');
  assert.equal(pending.status, 'Scheduled');
  assert.equal(pending.report, undefined);
  const final = getStaffItems({ ...imagingArgs, staffUpdates: [{ id: pending.id, patientId: pending.patientId, role: 'radiology', status: 'Released', report: { impression: 'Invented finding' } }] }).find(item => item.id === pending.id);
  assert.equal(final.report, undefined);
});
