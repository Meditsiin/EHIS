// SIM14 lab order composer: pre-eclampsia tests, one specimen per order, Estonian search names, blood product orders in the order list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { tests, draftOrder, splitOrderCommand, draftOrderSeries, today } from '../ehr/model.js';
import { orderCodes } from '../ehr/lab-mappings.js';
import { translate, recordText } from '../ehr/i18n.js';
import { defaultOrderConfig, orderSetPlan, patientOrders, orderKinds, orderKindLabels } from '../ehr/orders.js';
import { searchCatalogues } from '../server/ehr-catalogue-search.mjs';
import { seedAdminConfig } from '../ehr/admin.js';
import { labTestPrice } from '../ehr/billing.js';

const maya = 'DEMO-2048';
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const search = (query, kind = 'lab') => searchCatalogues({ kind, query, labRoute: 'in-house' }, { fail });

test('SIM14 decision 2: lab search and browsing show the same current unit price as billing', () => {
  const workspace = () => ({ admin: { config: seedAdminConfig } });
  const renal = searchCatalogues({ kind: 'lab-browse', filter: 'renal' }, { workspace, fail });
  for (const [test, id] of [['creatinine', 'panel:creagfr'], ['sodium', 'sodium']]) {
    const price = labTestPrice(test, seedAdminConfig, today());
    assert.ok(price > 0);
    assert.equal(searchCatalogues({ kind: 'lab', query: test }, { workspace, fail }).prices[id], price);
    assert.equal(renal.prices[id], price);
  }
  assert.equal(searchCatalogues({ kind: 'lab', query: 'naatrium' }, { workspace, fail }).prices.sodium, renal.prices.sodium);
});

test('SIM14 0O6: uric acid and urine protein/creatinine ratio are orderable, coded and named in Estonian', () => {
  assert.deepEqual([orderCodes.urate, orderCodes.upcr], ['3084-1', '2890-2']);
  assert.equal(tests.upcr.specimen, 'Urine · spot sample');
  assert.equal(recordText(tests.urate.label, 'et'), 'Kusihape');
  assert.notEqual(recordText(tests.upcr.label, 'et'), tests.upcr.label);
  assert.deepEqual(draftOrder({ testIds: ['urate'], timing: 'now', priority: 'routine' }, maya).specimen, 'Blood · serum');
});

test('SIM14 1O4: a urine test beside blood tests becomes its own order with its own specimen', () => {
  const groups = splitOrderCommand({ testIds: ['creatinine', 'egfr', 'urate', 'upcr'], timing: 'now', priority: 'routine', urgentTestIds: ['upcr'] });
  const drafts = groups.map(group => draftOrderSeries(group, maya)[0]);
  assert.deepEqual(drafts.map(item => [item.testIds.join(), item.specimen]), [['creatinine,urate,egfr', 'Blood · serum'], ['upcr', 'Urine · spot sample']]);
  assert.equal(drafts[1].priority, 'urgent', 'cito stays with its test');
  assert.equal(splitOrderCommand({ testIds: ['crp', 'sodium'] }).length, 1, 'tests of one specimen stay one order');
});

test('SIM14 0O7/2N2/3N6: Estonian names find blood culture and the transaminases; Microbiology lists its tests', () => {
  for (const query of ['verekultuur', 'hemokult', 'kultuur', 'Verekülv']) assert.ok(search(query).local.includes('bloodculture'), query);
  assert.ok(search('Aspartaat').local.includes('ast'));
  assert.ok(search('ASAT').local.includes('ast'));
  assert.ok(search('ALAT').local.includes('alt'));
  assert.ok(search('Kreatiniin').rows.includes('panel:creagfr'));
  assert.ok(searchCatalogues({ kind: 'lab-browse', system: 'all', filter: 'microbiology', labRoute: 'in-house' }, { fail }).rows.includes('bloodculture'));
  assert.throws(() => searchCatalogues({ kind: 'lab', query: 'x'.repeat(161) }, { fail }), /Invalid catalogue query/);
});

test('SIM14 2O7: the pre-eclampsia and HELLP order set resolves to laboratory orders', () => {
  const set = defaultOrderConfig.sets.find(item => item.id === 'sets-preeclampsia');
  const plan = orderSetPlan(set, defaultOrderConfig);
  assert.ok(plan.every(item => item.kind === 'laboratory'));
  assert.deepEqual(plan.flatMap(item => item.testIds || []).toSorted(), ['groupscreen', 'ldh', 'upcr', 'urate']);
  assert.equal(translate('et', 'Pre-eclampsia and HELLP'), 'Preeklampsia ja HELLP');
});

test('SIM14 2O6: a blood product order is listed with the other orders', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const neededAt = new Date(Date.parse('2026-12-04T10:30:00+02:00') + 30 * 60000).toISOString();
    const response = await doctor('/blood-orders', 'POST', { patientId: maya, encounterId: 'current', productId: 'rbc', units: 2, urgency: 'Emergency', attributes: [], neededAt, operationId: null, indication: 'Demo haemorrhage' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const { data } = response, blood = data.records.find(item => item.patient.id === maya).bloodOrders.at(-1);
    const listed = patientOrders(maya, { records: data.records, orders: data.orders, staffUpdates: data.staffUpdates }).find(item => item.kind === 'blood');
    assert.deepEqual([listed.id, listed.open, listed.priority, listed.requesterId], [blood.id, true, 'Emergency', 'demo-andres']);
    assert.ok(orderKinds.includes('blood'));
    assert.equal(translate('et', orderKindLabels.blood), 'Veretooted');
    assert.equal(patientOrders('DEMO-2051', { records: data.records, orders: data.orders, staffUpdates: data.staffUpdates }).some(item => item.id === blood.id), false, 'only the patient’s own orders');
    // Placer and filler comment on it like any other order.
    const comment = await doctor('/order-comments', 'POST', { patientId: maya, kind: 'blood', orderId: blood.id, text: 'Theatre 2' });
    assert.equal(comment.status, 200, JSON.stringify(comment.data));
  } finally { await app.close(); }
});
