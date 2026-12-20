import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

test('amending a result withdraws only its open organism alerts and preserves task history', async () => {
  const app = await fixture();
  try {
    const patientId = 'DEMO-2201';
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    const ok = async request => {
      const { status, data } = await request;
      assert.equal(status, 200, data.error);
      return data;
    };
    await ok(doctor(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } }));
    const positive = { flupcr: 'Positive', flubpcr: 'Negative' };
    const publish = (id, findings, expectedVersion = 0) => {
      const action = expectedVersion ? 'amend' : 'release';
      return ok(lab(`/lab-results/${encodeURIComponent(id)}/${action}`, 'POST', {
        patientId, ...findings, expectedVersion, ...(expectedVersion ? { reason: 'Corrected fictional result' } : {}),
      }, 'laboratory'));
    };
    const order = async (testId, findings) => {
      const data = await ok(doctor('/orders', 'POST', { patientId, testIds: [testId], timing: 'now', priority: 'urgent' }));
      const orderId = data.orders.filter(item => item.patientId === patientId).at(-1).id;
      const id = `order:${patientId}:${orderId}`;
      await ok(doctor('/staff', 'POST', { patientId, role: 'laboratory', id, status: 'Collected' }));
      await ok(lab('/staff', 'POST', { patientId, role: 'laboratory', id, status: 'Specimen received' }, 'laboratory'));
      await publish(id, findings);
      return id;
    };
    const alerts = async () => (await ok(doctor('/workspace'))).tasks.filter(task =>
      task.patientId === patientId && task.assignedTo === 'demo-andres' && task.alertAgents?.length);
    const first = await order('flupcr', { qualitative: positive });
    const independent = await order('cdiff', { micro: { material: 'Stool', cdiff: { pcr: 'Positive' } } });
    assert.deepEqual((await alerts()).filter(task => task.status === 'open').map(task => task.resultId).sort(), [first, independent].sort());

    await publish(first, { qualitative: { flupcr: 'Negative', flubpcr: 'Positive' } }, 1);
    assert.equal((await alerts()).filter(task => task.resultId === first).length, 1, 'Same alert remains a single work item');

    await publish(first, { qualitative: { flupcr: 'Negative', flubpcr: 'Negative' } }, 2);
    let tasks = await alerts();
    const withdrawn = tasks.find(task => task.resultId === first);
    assert.equal(withdrawn.status, 'cancelled');
    assert.equal(withdrawn.cancelReason, 'Laboratory result amended');
    assert.ok(withdrawn.cancelledAt && withdrawn.cancelledBy);
    assert.equal(withdrawn.version, 2);
    assert.equal(tasks.find(task => task.resultId === independent).status, 'open');
    const reopen = await doctor(`/tasks/${encodeURIComponent(withdrawn.id)}/reopen`, 'POST', { expectedVersion: withdrawn.version });
    assert.equal(reopen.status, 409);
    assert.match(reopen.data.error, /withdrawn/);
    const { history } = await ok(doctor(`/patients/${patientId}/history`));
    assert.ok(history.some(entry => entry.entityId === withdrawn.id && entry.action === 'task.alert-withdrawn'));

    await publish(first, { qualitative: positive }, 3);
    tasks = (await alerts()).filter(task => task.resultId === first);
    assert.equal(tasks.find(task => task.id === withdrawn.id).status, 'cancelled');
    assert.equal(tasks.filter(task => task.status === 'open').length, 1);
  } finally { await app.close(); }
});
