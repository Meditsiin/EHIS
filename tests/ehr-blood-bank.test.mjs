// Blood bank: crossmatch and issue, release to stock, cord blood group, emergency release and the massive transfusion protocol.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { draftResult, notifiable } from '../ehr/lab-results.js';
import { compatible } from '../ehr/medication-chart.js';
import { demoNow } from '../ehr/model.js';
import { demoPassword } from '../server/ehr-security.mjs';

const maya = 'DEMO-2048';
const minutesAgo = minutes => new Date(Date.parse(demoNow) - minutes * 60000).toISOString();
const recordOf = (response, id) => response.data.records.find(item => item.patient.id === id);
const bloodOrder = (urgency, neededInMinutes = 90) => ({ patientId: maya, encounterId: 'current', productId: 'rbc', units: 2, urgency, attributes: [], neededAt: minutesAgo(-neededInMinutes), operationId: null, indication: 'Haemorrhage' });

test('the cord blood group reports a DAT, and plasma follows the antibody rule', () => {
  assert.deepEqual(draftResult(['cordgroup'], { groupScreen: { bloodGroup: 'A+', dat: 'Positive' } }, true), { groupScreen: { bloodGroup: 'A+', dat: 'Positive' } });
  assert.throws(() => draftResult(['cordgroup'], { groupScreen: { bloodGroup: 'A+', antibodyScreen: 'Negative' } }, true), 'a DAT, not an antibody screen');
  assert.throws(() => draftResult(['groupscreen'], { groupScreen: { bloodGroup: 'A+', dat: 'Negative' } }, true));
  assert.equal(notifiable({ groupScreen: { bloodGroup: 'A+', dat: 'Positive' } }), true);
  assert.equal(compatible('plasma', 'O-', 'AB+'), true);
  assert.equal(compatible('plasma', 'A+', 'O+'), false);
  assert.equal(compatible('rbc', 'O-', 'AB+'), false);
});

test('API: the blood bank crossmatches with an explicit result, issues to a named receiver, releases unused units and releases the cord blood group', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli');
    let response = await doctor('/blood-orders', 'POST', bloodOrder('Urgent'));
    let order = recordOf(response, maya).bloodOrders.at(-1);
    const bank = (name, body) => lab(`/blood-orders/${order.id}/${name}`, 'POST', { ...body, expectedVersion: order.version || 1 }, 'laboratory');
    const ward = (name, body) => nurse(`/blood-orders/${order.id}/${name}`, 'POST', { ...body, expectedVersion: order.version || 1 });
    const refresh = result => { assert.equal(result.status, 200, JSON.stringify(result.data)); order = recordOf(result, maya).bloodOrders.find(item => item.id === order.id); };
    const unit = { group: 'O+', expiry: '2026-12-20' };
    assert.equal((await bank('crossmatch', { ...unit, unitNumber: 'EE26-0101-1', result: '' })).status, 400, 'no default crossmatch result');
    refresh(await bank('crossmatch', { ...unit, unitNumber: 'EE26-0101-1', result: 'Compatible' }));
    assert.equal(order.unitsIssued[0].status, 'Crossmatched', 'a crossmatch is not an issue');
    refresh(await bank('crossmatch', { ...unit, unitNumber: 'EE26-0101-2', result: 'Compatible' }));
    assert.equal(order.status, 'Ready');
    const bedside = { unitNumber: 'EE26-0101-1', wristband: maya, secondCheckerId: 'demo-andres', secondPassword: demoPassword };
    assert.equal((await ward('check', bedside)).status, 409, 'not issued yet');
    const issue = { unitNumbers: ['EE26-0101-1', 'EE26-0101-2'], time: minutesAgo(25), receivedById: 'demo-epp' };
    assert.equal((await ward('issue', issue)).status, 403, 'the ward does not issue');
    assert.equal((await bank('issue', { ...issue, time: minutesAgo(13 * 60) })).status, 400, 'back-dated at most 12 hours');
    assert.equal((await bank('issue', { ...issue, receivedById: 'demo-anneli' })).status, 400, 'only eligible receivers');
    const hold = { unitNumber: 'EE26-0101-2', reason: 'Awaiting investigation' };
    assert.equal((await ward('hold-unit', hold)).status, 403);
    assert.equal((await bank('hold-unit', { ...hold, reason: ' ' })).status, 400);
    const oldVersion = order.version;
    refresh(await bank('hold-unit', hold));
    assert.equal(order.unitsIssued[1].hold.reason, hold.reason);
    assert.equal(order.unitsIssued[1].status, 'Crossmatched');
    assert.equal((await bank('hold-unit', hold)).status, 409);
    assert.equal((await bank('issue', issue)).status, 409, 'a hold blocks the entire issue, including mixed batches');
    assert.equal((await bank('release', hold)).status, 409, 'no release to stock while held');
    assert.equal((await doctor(`/blood-orders/${order.id}/cancel`, 'POST', { reason: 'Cancel', expectedVersion: order.version })).status, 409);
    assert.equal((await ward('clear-hold', hold)).status, 403);
    assert.equal((await lab(`/blood-orders/${order.id}/clear-hold`, 'POST', { ...hold, expectedVersion: oldVersion }, 'laboratory')).status, 409);
    assert.equal((await bank('clear-hold', { ...hold, reason: '' })).status, 400);
    refresh(await bank('clear-hold', { ...hold, reason: 'Investigation completed' }));
    assert.equal(order.unitsIssued[1].hold, null);
    assert.equal(order.unitsIssued[1].holdHistory[0].reason, hold.reason);
    assert.equal(order.unitsIssued[1].holdHistory[0].cleared.reason, 'Investigation completed');
    assert.equal((await bank('clear-hold', hold)).status, 409);
    refresh(await bank('issue', issue));
    assert.equal((await bank('hold-unit', hold)).status, 409, 'already issued');
    assert.deepEqual(order.unitsIssued.map(item => [item.status, item.issue.at, item.issue.receivedBy]), [['Issued', issue.time, 'Epp Rand'], ['Issued', issue.time, 'Epp Rand']]);
    assert.equal((await bank('issue', issue)).status, 409, 'issued once');

    // A unit never transfused goes back to stock through the blood bank only.
    const vitals = { temperature: 36.8, heartRate: 80, systolic: 120 };
    refresh(await ward('check', bedside));
    refresh(await ward('start', { unitNumber: 'EE26-0101-1', time: minutesAgo(20), vitals }));
    const reaction = { unitNumber: bedside.unitNumber, type: 'Allergic reaction', severity: 'Moderate', note: 'Assessed by the ward team' };
    assert.equal((await ward('reaction', { ...reaction, time: minutesAgo(21) })).status, 400, 'reaction cannot predate transfusion');
    refresh(await ward('finish', { unitNumber: 'EE26-0101-1', time: minutesAgo(5), volume: 280, vitals, noReaction: true }));
    const recordedEnd = order.unitsIssued[0].end;
    assert.equal((await ward('reaction', { ...reaction, time: minutesAgo(2), volume: 45 })).status, 400, 'a delayed reaction cannot replace the end record');
    refresh(await ward('reaction', { ...reaction, time: minutesAgo(2) }));
    assert.equal(order.unitsIssued[0].reaction.at, minutesAgo(2), 'later symptoms are recorded');
    assert.deepEqual(order.unitsIssued[0].end, recordedEnd);
    assert.equal((await ward('reaction', { ...reaction, time: minutesAgo(1), note: 'Replacement' })).status, 409);
    refresh(await ward('return', { unitNumber: 'EE26-0101-2', reason: 'Bleeding settled' }));
    assert.equal((await ward('release', { unitNumber: 'EE26-0101-2', reason: 'Back in the fridge' })).status, 403);
    assert.equal((await bank('release', { unitNumber: 'EE26-0101-1', reason: 'Back in the fridge' })).status, 409, 'a transfused unit stays given');
    assert.equal((await bank('release', { unitNumber: 'EE26-0101-2', reason: ' ' })).status, 400);
    refresh(await bank('release', { unitNumber: 'EE26-0101-2', reason: 'Back in the fridge' }));
    assert.deepEqual([order.unitsIssued[1].status, order.unitsIssued[1].released.reason], ['Released to stock', 'Back in the fridge']);
    const audit = (await doctor(`/admin/audit?types=bloodOrder&patient=${maya}`)).data.entries;
    assert.ok(audit.some(row => row.action === 'bloodOrder.release' && row.entityId === order.id));

    // A nurse orders the cord blood group; only the laboratory releases it, and it becomes the patient's blood group.
    assert.equal((await doctor(`/patients/${maya}/details/bloodType`, 'PUT', { value: 'Unknown' })).status, 200);
    const cord = (await nurse('/orders', 'POST', { patientId: maya, testIds: ['cordgroup'], timing: 'now', priority: 'urgent' })).data.orders.at(-1);
    const id = `order:${maya}:${cord.id}`, release = `/lab-results/${encodeURIComponent(id)}/release`;
    assert.equal((await nurse('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status: 'Collected' })).status, 200);
    assert.equal((await lab('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status: 'Specimen received' }, 'laboratory')).status, 200);
    const groupScreen = { bloodGroup: 'A+', dat: 'Negative' };
    assert.equal((await nurse(release, 'POST', { patientId: maya, groupScreen, expectedVersion: 0 })).status, 403);
    assert.equal((await lab(release, 'POST', { patientId: maya, groupScreen, expectedVersion: 0 }, 'laboratory')).status, 200);
    assert.equal(recordOf(await doctor('/workspace'), maya).patient.bloodType, 'A+');
  } finally { await app.close(); }
});

test('API: emergency group O red cells are released by the blood bank, given without a crossmatch and crossmatched afterwards', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli');
    const place = async urgency => recordOf(await doctor('/blood-orders', 'POST', bloodOrder(urgency, 10)), maya).bloodOrders.at(-1);
    const routine = await place('Routine');
    let emergency = await place('Emergency');
    const call = (caller, item, name, body, role) => caller(`/blood-orders/${item.id}/${name}`, 'POST', { ...body, expectedVersion: item.version || 1 }, role);
    const refresh = response => { assert.equal(response.status, 200, JSON.stringify(response.data)); emergency = recordOf(response, maya).bloodOrders.find(item => item.id === emergency.id); };
    const unit = number => ({ unitNumber: number, group: 'O-', expiry: '2026-12-20', time: minutesAgo(5), receivedById: 'demo-jaana' });
    assert.equal((await call(lab, routine, 'emergency-release', unit('EE27-0090001'), 'laboratory')).status, 409, 'a routine order waits for the crossmatch');
    assert.equal((await call(nurse, emergency, 'emergency-release', unit('EE27-0090001'))).status, 403);
    assert.equal((await call(lab, emergency, 'emergency-release', { ...unit('EE27-0090001'), group: 'A+' }, 'laboratory')).status, 409, 'group O red cells only');
    refresh(await call(lab, emergency, 'emergency-release', unit('EE27-0090001'), 'laboratory'));
    assert.deepEqual(['status', 'crossmatch', 'incomplete'].map(key => emergency.unitsIssued[0][key]), ['Issued', 'Not done (emergency)', true]);
    refresh(await call(lab, emergency, 'emergency-release', unit('EE27-0090002'), 'laboratory'));
    assert.equal((await call(lab, emergency, 'emergency-release', unit('EE27-0090003'), 'laboratory')).status, 409, 'no more units than ordered');

    refresh(await call(nurse, emergency, 'emergency', { unitNumber: 'EE27-0090001', time: minutesAgo(3) }));
    const completion = { unitNumber: 'EE27-0090001', wristband: maya, secondCheckerId: 'demo-andres', secondPassword: demoPassword, time: minutesAgo(1), volume: 280 };
    assert.equal((await call(nurse, emergency, 'complete', { ...completion, result: 'Compatible' })).status, 400, 'the nurse records no crossmatch');
    refresh(await call(nurse, emergency, 'complete', completion));
    assert.deepEqual([emergency.unitsIssued[0].status, emergency.unitsIssued[0].incomplete], ['Transfused', false]);

    const retro = { unitNumber: 'EE27-0090002', result: 'Compatible' };
    assert.equal((await call(nurse, emergency, 'retro-crossmatch', retro)).status, 403);
    refresh(await call(lab, emergency, 'retro-crossmatch', retro, 'laboratory'));
    assert.deepEqual([emergency.unitsIssued[1].crossmatch, emergency.unitsIssued[1].crossmatchedBy], ['Compatible', 'Anneli Kõiv']);
    assert.equal((await call(lab, emergency, 'retro-crossmatch', retro, 'laboratory')).status, 409, 'once per unit');
    assert.equal((await doctor('/workspace')).data.teamwork.messages.filter(row => row.generated).length, 0, 'a compatible result sends no alert');
    // An incompatible result alerts the doctors, the nurse who gave the unit and the ward nurse at once.
    refresh(await call(lab, emergency, 'retro-crossmatch', { unitNumber: 'EE27-0090001', result: 'Incompatible' }, 'laboratory'));
    for (const caller of [doctor, nurse, await app.as('demo-nightnurse')]) {
      const alert = (await caller('/workspace')).data.teamwork.messages.find(row => row.generated && row.patientId === maya);
      assert.ok(alert?.urgent && alert.text.startsWith('EE27-0090001 · Retrospective crossmatch incompatible'), JSON.stringify(alert));
    }
    const runningUnit = retro.unitNumber;
    refresh(await call(nurse, emergency, 'emergency', { unitNumber: runningUnit, time: minutesAgo(3) }));
    const reaction = { unitNumber: runningUnit, time: minutesAgo(2), type: 'Allergic reaction', severity: 'Moderate', note: 'Stopped the unit and informed the ward team' };
    assert.equal((await call(lab, emergency, 'reaction', { ...reaction, volume: 45 }, 'laboratory')).status, 403);
    assert.equal((await call(nurse, emergency, 'reaction', { ...reaction, volume: -1 })).status, 400);
    assert.equal((await call(nurse, emergency, 'reaction', { ...reaction, vitals: { heartRate: 999 } })).status, 400);
    const reactionVitals = { temperature: 38.3, heartRate: 112 };
    refresh(await call(nurse, emergency, 'reaction', { ...reaction, volume: 45, vitals: reactionVitals }));
    assert.equal(emergency.unitsIssued[1].status, 'Stopped (reaction)');
    const stoppedEnd = emergency.unitsIssued[1].end;
    assert.deepEqual([stoppedEnd.at, stoppedEnd.volume, stoppedEnd.vitals], [reaction.time, 45, reactionVitals]);
    refresh(await call(nurse, emergency, 'complete', { ...completion, unitNumber: runningUnit, time: minutesAgo(2), volume: 35 }));
    assert.deepEqual([emergency.unitsIssued[1].status, emergency.unitsIssued[1].incomplete], ['Stopped (reaction)', false]);
    assert.deepEqual(emergency.unitsIssued[1].end, stoppedEnd);
    assert.doesNotMatch(emergency.messages.at(-1).text, /mL/);

    emergency = await place('Emergency');
    const unstarted = 'EE27-0090004';
    refresh(await call(lab, emergency, 'emergency-release', unit(unstarted), 'laboratory'));
    refresh(await call(lab, emergency, 'retro-crossmatch', { unitNumber: unstarted, result: 'Incompatible' }, 'laboratory'));
    assert.equal((await call(nurse, emergency, 'emergency', { unitNumber: unstarted, time: minutesAgo(1) })).status, 409, 'an incompatible unit cannot be started');
    refresh(await call(nurse, emergency, 'return', { unitNumber: unstarted, reason: 'Incompatible' }));
    assert.equal(emergency.status, 'Completed', 'returning the last open unit closes the order');
    const unknownVolume = 'EE27-0090005';
    assert.equal((await call(lab, emergency, 'emergency-release', unit(unknownVolume), 'laboratory')).status, 409);
    emergency = await place('Emergency');
    refresh(await call(lab, emergency, 'emergency-release', unit(unknownVolume), 'laboratory'));
    refresh(await call(nurse, emergency, 'emergency', { unitNumber: unknownVolume, time: minutesAgo(3) }));
    refresh(await call(nurse, emergency, 'reaction', { ...reaction, unitNumber: unknownVolume }));
    const stopped = emergency.unitsIssued.find(item => item.number === unknownVolume);
    assert.deepEqual([stopped.status, stopped.end.volume, stopped.end.vitals], ['Stopped (reaction)', null, null]);
  } finally { await app.close(); }
});

test('API: massive transfusion packs follow the admission, wait for the blood group before a retrospective crossmatch and close on stop', async () => {
  const app = await fixture();
  try {
    const erDoctor = await app.as('demo-mari'), doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli');
    let response = await erDoctor('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown man, about 40', sex: 'Male', age: 40 }, expected: false, time: minutesAgo(40), arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Polytrauma', flags: [] });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const record = response.data.records.find(item => item.patient.name === 'Unknown man, about 40'), id = record.patient.id, ed = record.encounters.find(item => item.status === 'Active');
    response = await erDoctor('/blood-orders/mtp', 'POST', { patientId: id, encounterId: ed.id, ratio: { rbc: 2, plasma: 2, platelets: 0 }, indication: 'Haemorrhagic shock' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const protocol = recordOf(response, id).bloodProtocols[0];
    let [rbc] = recordOf(response, id).bloodOrders;
    const call = (order, name, body) => lab(`/blood-orders/${order.id}/${name}`, 'POST', { ...body, expectedVersion: order.version || 1 }, 'laboratory');
    const refresh = result => { assert.equal(result.status, 200, JSON.stringify(result.data)); rbc = recordOf(result, id).bloodOrders.find(item => item.id === rbc.id); };
    for (const [number, group] of [['EE27-0095001', 'O+'], ['EE27-0095002', 'O-']]) refresh(await call(rbc, 'emergency-release', { unitNumber: number, group, expiry: '2026-12-20', time: minutesAgo(5), receivedById: 'demo-jaana' }));
    response = await call(rbc, 'retro-crossmatch', { unitNumber: 'EE27-0095001', result: 'Compatible' });
    assert.equal(response.status, 409);
    assert.match(response.data.error, /group and screen/);
    // Once the group is known as O-, every open order shows it and an O+ unit is refused.
    assert.equal((await erDoctor(`/patients/${id}/details/bloodType`, 'PUT', { value: 'O-' })).status, 200);
    assert.deepEqual(recordOf(await lab('/workspace', 'GET', undefined, 'laboratory'), id).bloodOrders.map(order => order.patient.bloodType), ['O-', 'O-']);
    response = await call(rbc, 'retro-crossmatch', { unitNumber: 'EE27-0095001', result: 'Compatible' });
    assert.deepEqual([response.status, response.data.code], [409, 'blood_mismatch']);
    refresh(await call(rbc, 'retro-crossmatch', { unitNumber: 'EE27-0095002', result: 'Compatible' }));

    // Admission closes the ED visit; the next pack goes on the admission.
    const visit = recordOf(await erDoctor('/workspace'), id).emergency.find(item => item.encounterId === ed.id);
    response = await erDoctor(`/emergency/${id}/${ed.id}/depart`, 'POST', { expectedVersion: visit.version, disposition: 'Admitted to ward', ward: 'Ward 4B', reason: 'Polytrauma', responsibleUserId: 'demo-andres', wristband: id });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const admission = recordOf(response, id).encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    assert.equal((await nurse(`/blood-orders/mtp/${protocol.id}/pack`, 'POST', {})).status, 403, 'only doctors order packs');
    response = await doctor(`/blood-orders/mtp/${protocol.id}/pack`, 'POST', {});
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.deepEqual(recordOf(response, id).bloodOrders.filter(order => order.mtpPack === 2).map(order => order.encounterId), [admission.id, admission.id]);
    // A second pack has one reserved unit. Stopping must leave it available for return only.
    const pack = recordOf(response, id).bloodOrders.find(order => order.mtpPack === 2 && order.productId === 'rbc');
    const reserve = { unitNumber: 'EE27-0095003', group: 'O-', expiry: '2026-12-20', result: 'Compatible' };
    const reserved = await call(pack, 'crossmatch', reserve);
    assert.equal(reserved.status, 200, reserved.data.error);
    // Stopping cancels every pack order holding no unit, tells the blood centre and is audited.
    response = await doctor(`/blood-orders/mtp/${protocol.id}/stop`, 'POST', { reason: 'Bleeding controlled' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const orders = recordOf(response, id).bloodOrders;
    assert.deepEqual(orders.map(order => [order.mtpPack, order.productId, order.status]), [[1, 'rbc', 'Ready'], [1, 'plasma', 'Cancelled'], [2, 'rbc', 'Ordered'], [2, 'plasma', 'Cancelled']]);
    assert.match(orders[1].messages.at(-1).text, /OMB\^O27[\s\S]*Order cancelled · MTP stopped/);
    const history = (await doctor(`/patients/${id}/history`)).data.history.map(item => item.action);
    assert.ok(history.includes('bloodProtocol.stopped') && history.includes('bloodOrder.cancel'));
    const partial = orders.find(item => item.id === pack.id);
    const issue = { time: minutesAgo(1), receivedById: 'demo-jaana' };
    for (const [action, payload] of [
      ['emergency-release', { ...issue, unitNumber: 'EE27-0095004', group: 'O-', expiry: reserve.expiry }],
      ['crossmatch', { ...reserve, unitNumber: 'EE27-0095005' }],
      ['issue', { ...issue, unitNumbers: [reserve.unitNumber] }],
    ]) {
      const blocked = await call(partial, action, payload);
      assert.equal(blocked.status, 409, action);
      assert.match(blocked.data.error, /protocol has been stopped/);
    }
    const returned = await call(partial, 'release', { unitNumber: reserve.unitNumber, reason: 'Protocol stopped' });
    assert.equal(returned.status, 200, returned.data.error);
    const closed = recordOf(returned, id).bloodOrders.find(item => item.id === pack.id);
    assert.equal(closed.unitsIssued[0].status, 'Released to stock');
    assert.equal(closed.status, 'Completed');
  } finally { await app.close(); }
});
