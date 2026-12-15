// SIM14 blood bank: crossmatch without a default result, issue as its own step, plasma rules and the newborn cord blood group with DAT.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { draftResult, notifiable } from '../ehr/lab-results.js';
import { compatible } from '../ehr/medication-chart.js';
import { orderCatalogue, searchCatalogue, defaultOrderConfig } from '../ehr/orders.js';
import { demoNow } from '../ehr/model.js';
import { demoPassword } from '../server/ehr-security.mjs';

const maya = 'DEMO-2048';
const at = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();
const minutesAgo = minutes => new Date(Date.parse(demoNow) - minutes * 60000).toISOString();
const recordOf = (response, id) => response.data.records.find(item => item.patient.id === id);

test('cord blood group and DAT, and plasma compatibility', () => {
  assert.deepEqual(draftResult(['cordgroup'], { groupScreen: { bloodGroup: 'A+', dat: 'Positive' } }, true), { groupScreen: { bloodGroup: 'A+', dat: 'Positive' } });
  assert.throws(() => draftResult(['cordgroup'], { groupScreen: { bloodGroup: 'A+' } }, true), /DAT/);
  assert.throws(() => draftResult(['cordgroup'], { groupScreen: { bloodGroup: 'A+', antibodyScreen: 'Negative' } }, true), 'the cord test reports a DAT, not an antibody screen');
  assert.throws(() => draftResult(['groupscreen'], { groupScreen: { bloodGroup: 'A+', dat: 'Negative' } }, true));
  assert.equal(notifiable({ groupScreen: { bloodGroup: 'A+', dat: 'Positive' } }), true);
  assert.equal(notifiable({ groupScreen: { bloodGroup: 'A+', dat: 'Negative' } }), false);
  for (const term of ['DAT', 'Coombs', 'nabaväädiveri']) assert.ok(searchCatalogue(orderCatalogue(defaultOrderConfig), term).some(entry => entry.id === 'lab:test:cordgroup'), term);
  // Plasma follows the antibody rule: AB plasma suits an O RhD-negative patient, AB red cells do not.
  assert.equal(compatible('plasma', 'O-', 'AB+'), true);
  assert.equal(compatible('plasma', 'A+', 'O+'), false);
  assert.equal(compatible('rbc', 'O-', 'AB+'), false);
});

test('API: crossmatch needs an explicit result and does not issue; the blood bank issues with time and recipient', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli');
    let response = await doctor('/blood-orders', 'POST', { patientId: maya, encounterId: 'current', productId: 'rbc', units: 2, urgency: 'Urgent', attributes: [], neededAt: at('12:00'), operationId: null, indication: 'Haemorrhage' });
    let order = recordOf(response, maya).bloodOrders.at(-1);
    const bank = (name, body) => lab(`/blood-orders/${order.id}/${name}`, 'POST', { ...body, expectedVersion: order.version || 1 }, 'laboratory');
    const ward = (name, body) => nurse(`/blood-orders/${order.id}/${name}`, 'POST', { ...body, expectedVersion: order.version || 1 });
    const refresh = result => { assert.equal(result.status, 200, JSON.stringify(result.data)); order = recordOf(result, maya).bloodOrders.find(item => item.id === order.id); return result; };
    const unit = { group: 'O+', expiry: '2026-12-20' };
    assert.equal((await bank('crossmatch', { ...unit, unitNumber: 'EE26-0101-1', result: '' })).status, 400, 'no default crossmatch result');
    refresh(await bank('crossmatch', { ...unit, unitNumber: 'EE26-0101-1', result: 'Compatible' }));
    assert.equal(order.unitsIssued[0].status, 'Crossmatched', 'a crossmatch is not an issue');
    refresh(await bank('crossmatch', { ...unit, unitNumber: 'EE26-0101-2', result: 'Compatible' }));
    assert.equal(order.status, 'Ready');
    assert.equal(recordOf(response = await doctor('/workspace'), maya).events.find(event => event.id === `blood-${order.id}`).status, 'Ready', 'the timeline follows the order');
    assert.equal((await ward('check', { unitNumber: 'EE26-0101-1', wristband: maya, secondCheckerId: 'demo-andres', secondPassword: demoPassword })).status, 409, 'not issued yet');
    const issue = { unitNumbers: ['EE26-0101-1', 'EE26-0101-2'], time: minutesAgo(25), receivedById: 'demo-epp' };
    assert.equal((await ward('issue', issue)).status, 403, 'the ward does not issue');
    assert.equal((await bank('issue', { ...issue, time: minutesAgo(13 * 60) })).status, 400, 'back-dated at most 12 hours');
    assert.equal((await bank('issue', { ...issue, time: minutesAgo(-10) })).status, 400, 'not in the future');
    assert.equal((await bank('issue', { ...issue, receivedById: ' ' })).status, 400, 'who received the units');
    assert.equal((await bank('issue', { ...issue, receivedById: 'demo-nobody' })).status, 400, 'a known member of staff');
    assert.equal((await bank('issue', { ...issue, receivedById: 'demo-anneli' })).status, 400, 'only eligible receivers');
    assert.equal((await bank('issue', { ...issue, receivedById: undefined, receivedBy: 'Epp Rand' })).status, 400, 'no free-text receiver');
    assert.equal((await bank('issue', { ...issue, unitNumbers: ['EE26-0101-9'] })).status, 409);
    assert.equal((await bank('issue', { ...issue, unitNumbers: [] })).status, 409);
    refresh(await bank('issue', issue));
    assert.deepEqual(order.unitsIssued.map(item => [item.status, item.issue.at, item.issue.receivedBy, item.issue.receivedById]), [['Issued', issue.time, 'Epp Rand', 'demo-epp'], ['Issued', issue.time, 'Epp Rand', 'demo-epp']]);
    assert.ok(order.unitsIssued[0].issue.by, 'the issuing blood bank user is kept');
    assert.equal(order.messages.at(-1).type, 'BPS^O29');
    assert.equal((await bank('issue', issue)).status, 409, 'issued once');
    refresh(await ward('check', { unitNumber: 'EE26-0101-1', wristband: maya, secondCheckerId: 'demo-andres', secondPassword: demoPassword }));

    // SIM14 decision 4: the blood bank releases a unit that was never transfused back to stock.
    const vitals = { temperature: 36.8, heartRate: 80, systolic: 120 };
    refresh(await ward('start', { unitNumber: 'EE26-0101-1', time: minutesAgo(20), vitals }));
    refresh(await ward('finish', { unitNumber: 'EE26-0101-1', time: minutesAgo(5), volume: 280, vitals }));
    refresh(await ward('return', { unitNumber: 'EE26-0101-2', reason: 'Bleeding settled' }));
    assert.equal((await ward('release', { unitNumber: 'EE26-0101-2', reason: 'Back in the fridge' })).status, 403, 'the ward does not release to stock');
    assert.equal((await bank('release', { unitNumber: 'EE26-0101-1', reason: 'Back in the fridge' })).status, 409, 'a transfused unit stays given');
    assert.equal((await bank('release', { unitNumber: 'EE26-0101-2', reason: ' ' })).status, 400, 'a reason is needed');
    assert.equal((await bank('release', { unitNumber: 'EE26-0101-9', reason: 'Back in the fridge' })).status, 409);
    refresh(await bank('release', { unitNumber: 'EE26-0101-2', reason: 'Back in the fridge' }));
    assert.deepEqual([order.unitsIssued[1].status, order.unitsIssued[1].released.reason], ['Released to stock', 'Back in the fridge']);
    assert.match(order.messages.at(-1).text, /released to stock/);

    // A reserved (crossmatched) unit: the ready order waits for a new crossmatch and the unit can go to another patient's order.
    response = await doctor('/blood-orders', 'POST', { patientId: maya, encounterId: 'current', productId: 'rbc', units: 1, urgency: 'Urgent', attributes: [], neededAt: at('12:00'), operationId: null, indication: 'Haemorrhage' });
    order = recordOf(response, maya).bloodOrders.at(-1);
    refresh(await bank('crossmatch', { ...unit, unitNumber: 'EE26-0102-1', result: 'Compatible' }));
    assert.equal(order.status, 'Ready');
    const first = order;
    refresh(await bank('release', { unitNumber: 'EE26-0102-1', reason: 'Order cancelled by phone' }));
    assert.deepEqual([order.status, order.unitsIssued[0].status], ['Ordered', 'Released to stock']);
    response = await doctor('/blood-orders', 'POST', { patientId: maya, encounterId: 'current', productId: 'rbc', units: 1, urgency: 'Urgent', attributes: [], neededAt: at('12:00'), operationId: null, indication: 'Haemorrhage' });
    order = recordOf(response, maya).bloodOrders.at(-1);
    assert.notEqual(order.id, first.id);
    refresh(await bank('crossmatch', { ...unit, unitNumber: 'EE26-0102-1', result: 'Compatible' }));
    const audit = (await doctor(`/admin/audit?types=bloodOrder&patient=${maya}`)).data.entries;
    assert.ok(audit.some(row => row.action === 'bloodOrder.release' && row.entityId === first.id), 'the release is audited');
  } finally { await app.close(); }
});

test('API: a nurse or midwife orders the cord blood group and DAT; the released group becomes the patient\'s blood group', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli');
    assert.equal((await doctor(`/patients/${maya}/details/bloodType`, 'PUT', { value: 'Unknown' })).status, 200);
    let response = await nurse('/orders', 'POST', { patientId: maya, testIds: ['cordgroup'], timing: 'now', priority: 'urgent' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const order = response.data.orders.at(-1), id = `order:${maya}:${order.id}`, route = `/lab-results/${encodeURIComponent(id)}/release`;
    assert.deepEqual(order.testIds, ['cordgroup']);
    assert.equal((await nurse('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status: 'Collected' })).status, 200);
    assert.equal((await lab('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status: 'Specimen received' }, 'laboratory')).status, 200);
    assert.equal((await nurse(route, 'POST', { patientId: maya, groupScreen: { bloodGroup: 'A+', dat: 'Negative' }, expectedVersion: 0 })).status, 403, 'only the laboratory releases');
    assert.equal((await lab(route, 'POST', { patientId: maya, groupScreen: { bloodGroup: 'A+', antibodyScreen: 'Negative' }, expectedVersion: 0 }, 'laboratory')).status, 400);
    response = await lab(route, 'POST', { patientId: maya, groupScreen: { bloodGroup: 'A+', dat: 'Negative' }, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.deepEqual(response.data.labResults.find(item => item.id === id).groupScreen, { bloodGroup: 'A+', dat: 'Negative' });
    assert.equal(recordOf(await doctor('/workspace'), maya).patient.bloodType, 'A+', 'the cord result gives the baby his RhD');
  } finally { await app.close(); }
});
