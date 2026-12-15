import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { clinicalWorkItems } from '../ehr/clinical-worklist.js';
import { escalationFor } from '../server/ehr-escalation.mjs';

const patientId = 'DEMO-2048';
async function ok(request, ...args) {
  const { status, data } = await request(...args);
  assert.equal(status, 200, data.error);
  return data;
}

test('urgent work escalates to a different doctor, only while outstanding', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as(), nurse = await app.as('demo-jaana'), duty = await app.as('demo-siim');
    const path = '/teamwork/messages';
    // Change the treating service too, so escalation is the duty doctor's only access.
    const record = (await ok(doctor, '/workspace')).records.find(item => item.patient.id === patientId);
    const stay = record.encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    await ok(doctor, '/patients/' + patientId + '/encounters/' + stay.id + '/transfer', 'POST',
      { ward: 'ICU', bed: '1', departmentId: 'intensive-care', previousDepartmentId: 'medicine', reason: 'Transfer of care' });
    const send = urgent => ok(nurse, path, 'POST', { patientId, recipientId: 'demo-andres', text: 'Fictional alert', urgent });
    await ok(nurse, '/patients/' + patientId + '/access', 'POST', { reason: { kind: 'treatment' } });
    const normal = (await send(false)).teamwork.messages.at(-1);
    assert.ok(!normal.escalation);
    const urgent = (await send(true)).teamwork.messages.at(-1);
    assert.equal(urgent.escalation.userId, 'demo-siim');
    const task = (await ok(nurse, '/tasks', 'POST', { patientId, assignedTo: 'demo-andres', label: 'Review', dueAt: '2026-12-04T11:00:00+02:00', priority: 'High' })).tasks.at(-1);
    assert.equal(task.escalation.userId, 'demo-siim');
    const load = () => ok(duty, '/workspace');
    const items = data => clinicalWorkItems({ state: data, records: data.records, now: data.now }).filter(item => item.escalated).map(item => item.action.sourceId);
    const hidden = data => data.records.find(record => record.patient.id === patientId).restricted;
    const advance = (clock, expectedVersion) => ok(doctor, '/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-04T' + clock, expectedVersion });
    assert.ok(hidden(await load()));
    await advance('11:10', 0);
    const due = await load();
    assert.deepEqual(items(due), [urgent.id]);
    assert.ok(!hidden(due));
    const read = path + '/' + urgent.id + '/read';
    assert.equal((await duty(read, 'POST', {})).status, 403);
    await ok(doctor, read, 'POST', {});
    assert.ok(hidden(await load()));
    await advance('11:31', 1);
    assert.deepEqual(items(await load()), [task.id]);
    await ok(doctor, '/tasks/' + task.id + '/complete', 'POST', { expectedVersion: 1, outcome: 'Reviewed' });
    assert.ok(hidden(await load()));
  } finally { await app.close(); }
});

test('the responsible doctor precedes the configured duty doctor', () => {
  const record = { encounters: [{ type: 'Inpatient', status: 'Active', responsibleUserId: 'demo-mari' }] };
  const chain = id => escalationFor(record, id, '2026-12-04T10:00:00Z', { criticalResultMinutes: 15, criticalResultDoctor: 'demo-eleri' });
  assert.equal(chain('demo-jaana').userId, 'demo-mari');
  assert.equal(chain('demo-mari').userId, 'demo-eleri');
  assert.equal(chain('demo-mari').dueAt, '2026-12-04T10:15:00.000Z');
});
