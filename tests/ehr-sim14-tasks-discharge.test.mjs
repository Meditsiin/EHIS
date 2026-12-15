// SIM14 fixes: high-priority tasks need an outcome, the discharge reviews prescriptions and tasks one by one,
// the discharge check links its open items, and the obstetric and newborn ICD-10 codes are searchable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { getDemoNow, patientRecords, isCurrentMedication } from '../ehr/model.js';
import { dischargeOpenItems } from '../ehr/adt.js';
import { searchIcd10 } from '../ehr/icd10.js';
import { searchCatalogues } from '../server/ehr-catalogue-search.mjs';
import { seedAdminConfig } from '../ehr/admin.js';
import { defaultOrderConfig } from '../ehr/orders.js';
import { translate } from '../ehr/i18n.js';

const maya = 'DEMO-2048';
const ok = async (call, ...args) => { const response = await call(...args); assert.equal(response.status, 200, JSON.stringify(response.data)); return response.data; };
const alert = { patientId: maya, assignedTo: 'demo-andres', label: 'Glucose 2.4 mmol/L at 06:00, needs assessment', body: 'Fictional test alert', priority: 'High' };

test('5N9: a high-priority request to a doctor is completed with its outcome; routine tasks stay one click', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), doctor = await app.as('demo-andres');
    const dueAt = new Date(Date.parse(getDemoNow()) - 3600000).toISOString();
    let data = await ok(nurse, '/tasks', 'POST', { ...alert, dueAt });
    const task = data.tasks.at(-1);
    assert.equal(task.kind, 'review');
    for (const body of [{ expectedVersion: 1 }, { expectedVersion: 1, outcome: '  ' }, { expectedVersion: 1, outcome: 'x'.repeat(301) }]) assert.equal((await doctor(`/tasks/${task.id}/complete`, 'POST', body)).status, 400);
    assert.equal((await doctor('/tasks/complete', 'POST', { items: [{ id: task.id, expectedVersion: 1 }] })).status, 400, 'Batch completion needs the outcome too');
    assert.equal((await nurse(`/tasks/${task.id}/complete`, 'POST', { expectedVersion: 1, outcome: 'Seen' })).status, 403, 'Only the assignee completes it');
    data = await ok(doctor, `/tasks/${task.id}/complete`, 'POST', { expectedVersion: 1, outcome: 'Glucose infusion increased; recheck 1 h later 5.1.' });
    assert.deepEqual([data.tasks.find(row => row.id === task.id).status, data.tasks.find(row => row.id === task.id).outcome], ['done', 'Glucose infusion increased; recheck 1 h later 5.1.']);
    data = await ok(doctor, `/tasks/${task.id}/reopen`, 'POST', { expectedVersion: 2 });
    assert.equal(data.tasks.find(row => row.id === task.id).outcome, undefined, 'A reopened task has no outcome');
    data = await ok(nurse, '/tasks', 'POST', { ...alert, priority: 'Normal', label: 'Routine review', dueAt });
    const routine = data.tasks.at(-1);
    await ok(doctor, `/tasks/${routine.id}/complete`, 'POST', { expectedVersion: 1 });
    assert.equal(translate('et', 'Record the outcome of this high-priority task.'), 'Kirjuta kõrge kiireloomulisusega ülesande tulemus.');
  } finally { await app.close(); }
});

test('4O14, 5N1: discharge ends the ticked prescriptions and tasks only, and "all" keeps a high-priority request open', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), doctor = await app.as('demo-andres');
    const dueAt = new Date(Date.parse(getDemoNow()) - 3600000).toISOString();
    await ok(nurse, '/tasks', 'POST', { ...alert, dueAt });
    let data = await ok(doctor, '/tasks', 'POST', { patientId: maya, assignedTo: 'demo-jaana', label: 'Old infusion check', dueAt, priority: 'Normal' });
    const [high, routine] = data.tasks.slice(-2);
    const medicines = data.records.find(item => item.patient.id === maya).medications.filter(isCurrentMedication);
    assert.ok(medicines.length > 1);
    const discharge = body => doctor(`/patients/${maya}/encounters/current/discharge`, 'POST', { destination: 'Home', confirmWarnings: true, ...body });
    for (const body of [{ closeTasks: [1] }, { stopMedications: 'all' }, { closeTasks: Array(201).fill('x') }]) assert.equal((await discharge(body)).status, 400);
    data = await ok(discharge, { stopMedications: [medicines[0].id], closeTasks: [routine.id] });
    const meds = data.records.find(item => item.patient.id === maya).medications;
    assert.equal(meds.find(item => item.id === medicines[0].id).status, 'Stopped');
    assert.ok(medicines.slice(1).every(med => isCurrentMedication(meds.find(item => item.id === med.id))), 'Unticked prescriptions stay');
    assert.equal(data.tasks.find(row => row.id === routine.id).status, 'Cancelled');
    assert.equal(data.tasks.find(row => row.id === high.id).status, 'open', 'An unticked high-priority request stays open');
  } finally { await app.close(); }
  const second = await fixture();
  try {
    const nurse = await second.as('demo-jaana'), doctor = await second.as('demo-andres');
    let data = await ok(nurse, '/tasks', 'POST', { ...alert, dueAt: getDemoNow() });
    const high = data.tasks.at(-1);
    data = await ok(doctor, `/patients/${maya}/encounters/current/discharge`, 'POST', { destination: 'Home', confirmWarnings: true, closeTasks: true });
    assert.equal(data.tasks.find(row => row.id === high.id).status, 'open', 'Closing all leaves the high-priority request to its owner');
  } finally { await second.close(); }
});

test('5N2, 4O18: the discharge check links each unacknowledged result and stale order, and says what a kept order does', () => {
  const record = structuredClone(patientRecords[0]);
  const state = {
    labResults: [{ id: 'R1', patientId: maya, status: 'Released', version: 1, label: 'External laboratory results', values: {} }], acknowledgements: [], imagingReports: [],
    tasks: [], orders: [{ id: 'LAB-OLD', patientId: maya, label: 'Bilirubin', status: 'ordered', scheduledAt: '2026-12-01T08:00:00+02:00', testIds: ['bilirubin'], tests: ['Bilirubin'], specimen: 'Serum' }], imagingOrders: [], staffUpdates: [], outpatient: { appointments: [] },
  };
  const items = dischargeOpenItems(record, state);
  assert.equal(items.find(item => item.acknowledge)?.acknowledge, 'lab|R1');
  const order = items.find(item => item.order);
  assert.equal(order?.order, 'laboratory|LAB-OLD');
  assert.match(order.text, /Cancel the order if it is no longer needed/);
  assert.equal(translate('et', 'Result not acknowledged: {name}'), 'Tulemusega tutvumata: {name}', 'Acknowledgement is "tutvumine", not "kinnitatud" (released)');
});

test('4O9: the obstetric and newborn codes are searchable in the sample diagnosis catalogue and the server search', () => {
  const context = { orderConfig: () => defaultOrderConfig, workspace: () => ({ admin: { config: seedAdminConfig }, orIcu: { config: { services: [] } } }), fail: (status, message) => { throw Object.assign(new Error(message), { status }); } };
  for (const [query, code] of [['preeklampsia', 'O14.1'], ['HELLP', 'O14.2'], ['O82', 'O82.1'], ['enneaegsed', 'P07.3'], ['Z38', 'Z38.0'], ['postpartum haemorrhage', 'O72.1']]) {
    assert.ok(searchIcd10(query, 50).some(item => item.code === code), `${query} → ${code}`);
    assert.ok(searchCatalogues({ kind: 'rhk10', query }, context).rows.some(item => item.code === code), `server ${query} → ${code}`);
  }
});
