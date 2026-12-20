// Infection alerts from the laboratory and the register: influenza A and B, and exposed contacts as work items.
// All data is fictional.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getDemoNow } from '../ehr/model.js';
import { isolatesFrom } from '../ehr/infection-oncology.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051', ward4a = 'DEMO-2201';

test('influenza B alone is an alert organism', () => {
  const row = { id: 'LAB-FLU', patientId: maya, encounterId: 'current', time: '2026-12-04T10:00:00+02:00', status: 'Released', version: 1, testIds: ['flupcr', 'flubpcr'], qualitative: { flupcr: 'Negative', flubpcr: 'Positive' } };
  assert.deepEqual(isolatesFrom([row]).map(item => [item.testId, item.alerts]), [['flubpcr', ['influenza']]]);
});

test('API: a positive influenza result tasks the ordering doctor; an exposed contact tasks their own team', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli'), signe = await app.as('demo-infection-nurse');
    // Influenza A and B are released together; a positive result tasks the ordering doctor and infection control.
    assert.equal((await doctor(`/patients/${ward4a}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    let response = await doctor('/orders', 'POST', { patientId: ward4a, testIds: ['flupcr'], timing: 'now', priority: 'urgent' });
    const fluOrder = response.data.orders.filter(item => item.patientId === ward4a).at(-1);
    assert.deepEqual(fluOrder.testIds, ['flupcr', 'flubpcr']);
    const flu = `order:${ward4a}:${fluOrder.id}`;
    await doctor('/staff', 'POST', { patientId: ward4a, role: 'laboratory', id: flu, status: 'Collected' });
    await lab('/staff', 'POST', { patientId: ward4a, role: 'laboratory', id: flu, status: 'Specimen received' }, 'laboratory');
    const release = qualitative => lab(`/lab-results/${encodeURIComponent(flu)}/release`, 'POST', { patientId: ward4a, qualitative, expectedVersion: 0 }, 'laboratory');
    assert.equal((await release({ flupcr: 'Positive' })).status, 400, 'both results are needed');
    response = await release({ flupcr: 'Positive', flubpcr: 'Negative' });
    assert.equal(response.status, 200, response.data.error);
    const owners = (await doctor('/workspace')).data.tasks.filter(task => task.patientId === ward4a && task.label.startsWith('Alert organism')).map(task => task.assignedTo);
    assert.ok(owners.includes('demo-andres') && owners.includes('demo-infection-nurse'), JSON.stringify(owners));

    // An exposed contact: refused registrations create no work item; the contact's own doctor or nurse gets one.
    const contact = { patientId: leo, agentId: 'influenza', kind: 'Exposed contact', isolation: 'Contact and droplet', from: getDemoNow(), note: 'Room contact of Maya' };
    assert.equal((await signe('/infection/register', 'POST', { ...contact, isolation: 'Sometimes' })).status, 400);
    assert.equal((await (await app.as('demo-kai'))('/infection/register', 'POST', contact)).status, 403);
    const exposed = data => data.tasks.filter(task => task.patientId === leo && task.label.startsWith('Exposed contact'));
    assert.deepEqual(exposed((await signe('/workspace')).data), []);
    response = await signe('/infection/register', 'POST', contact);
    assert.equal(response.status, 200, response.data.error);
    const tasks = exposed(response.data);
    assert.ok(tasks.length && tasks.every(task => task.assignedTo !== 'demo-infection-nurse' && task.body === 'Influenza · Room contact of Maya'));
  } finally { await app.close(); }
});
