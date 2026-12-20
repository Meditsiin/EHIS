import test from 'node:test';
import assert from 'node:assert/strict';
import { orderLifecycle, reusedOrderSource } from '../ehr/order-context.js';
import { withWorkflowHistory } from '../ehr/staff.js';

test('lifecycle records actual transitions and links notification status to one exact order', () => {
  const order = { id: 'ORD-1', patientId: 'P1', status: 'cancelled', createdAt: '2026-12-04T08:00:00Z', scheduledAt: '2026-12-06T08:00:00Z', requester: 'Doctor A', repeatedBy: 'ORD-2' };
  const update = { status: 'Cancelled', by: 'Lab A', at: '2026-12-04T09:00:00Z', collectedAt: '2026-12-04T08:30:00Z', collectedBy: 'Nurse A', reason: 'Sample unsuitable' };
  const notices = [{ patientId: 'P1', orderId: 'ORD-1', orderKind: 'laboratory', status: 'Not sent (demo)' }, { patientId: 'P1', orderId: 'ORD-2', orderKind: 'laboratory' }, { patientId: 'P1', orderId: 'ORD-1', orderKind: 'imaging' }, { patientId: 'P2', orderId: 'ORD-1', orderKind: 'laboratory' }];
  const lifecycle = orderLifecycle('laboratory', order, { update, status: 'Cancelled', notifications: notices });
  assert.deepEqual(lifecycle.steps.map(item => [item.label, item.at]), [['Order placed', order.createdAt], ['Collected', update.collectedAt], ['Cancelled', update.at]]);
  assert.equal(lifecycle.reason, 'Sample unsuitable');
  assert.equal(lifecycle.nextActor, 'Ward nurse');
  assert.equal(lifecycle.nextAction, 'Collect the replacement specimen');
  assert.deepEqual(lifecycle.notifications, [notices[0]]);
  assert.deepEqual(orderLifecycle('imaging', { id: 'unknown', scheduledAt: order.scheduledAt }).steps, [], 'Planned time is not a recorded lifecycle transition');
});

test('service history and result release retain real authors and timestamps', () => {
  const service = { id: 'S1', patientId: 'P1', createdAt: '2026-12-04T08:00:00Z', filler: 'Physiotherapist', history: [{ status: 'Accepted', at: '2026-12-04T09:00:00Z', by: 'Therapist A' }], status: 'Accepted' };
  const lifecycle = orderLifecycle('service', service);
  assert.equal(lifecycle.steps[1].by, 'Therapist A');
  assert.equal(lifecycle.nextActor, 'Physiotherapist');
  assert.equal(orderLifecycle('laboratory', { id: 'L1', status: 'Released' }, { status: 'Released', result: { releasedAt: service.createdAt, releasedBy: 'Lab B' } }).steps[0].by, 'Lab B');
});

test('only an acknowledgement of the current result version completes its review stage', () => {
  const order = { id: 'L1', patientId: 'P1', status: 'Released' }, result = { id: 'result1', version: 2, releasedAt: '2026-12-04T08:00:00Z' };
  const old = { patientId: 'P1', sourceType: 'lab', sourceId: result.id, sourceVersion: 1, at: '2026-12-04T09:00:00Z', userName: 'Doctor A' };
  const before = orderLifecycle('laboratory', order, { result, reviewer: 'Follow-up doctor', acknowledgements: [old] });
  assert.equal(before.nextActor, 'Follow-up doctor');
  assert.equal(orderLifecycle('laboratory', order, { result, reviewer: 'Follow-up doctor', status: 'Amended' }).nextActor, 'Follow-up doctor');
  assert.equal(before.steps.some(item => item.label === 'Reviewed'), false);
  assert.equal(before.nextAction, 'Review results');
  const current = { ...old, sourceVersion: 2 };
  const after = orderLifecycle('laboratory', order, { result, reviewer: 'Follow-up doctor', acknowledgements: [old, current] });
  assert.deepEqual(after.steps.at(-1), { label: 'Reviewed', at: current.at, by: current.userName, reason: null });
  assert.equal(after.nextActor, null);
  assert.equal(after.nextAction, 'No further action recorded');
});

test('workflow history preserves legacy dated statuses and adds only actual new transitions', () => {
  const previous = { status: 'Collected', at: '2026-12-04T08:00:00Z', by: 'Nurse A' };
  const received = withWorkflowHistory(previous, { status: 'Specimen received', at: '2026-12-04T09:00:00Z', by: 'Lab A' });
  const released = withWorkflowHistory(received, { status: 'Released', at: '2026-12-04T10:00:00Z', by: 'Lab B' });
  assert.deepEqual(released.history.map(item => item.status), ['Collected', 'Specimen received', 'Released']);
  assert.deepEqual(withWorkflowHistory({ status: 'Collected' }, { status: 'Released', at: released.at }).history.map(item => item.status), ['Released']);
});

test('reuse lineage is derived from one source belonging to the current patient', () => {
  const source = { id: 'L1', patientId: 'P1', label: 'CRP', createdAt: '2026-12-04T08:00:00Z', requester: 'Doctor A' };
  assert.deepEqual(reusedOrderSource('laboratory', 'L1', 'P1', [source]), { kind: 'laboratory', id: 'L1', label: 'CRP', at: source.createdAt, by: 'Doctor A' });
  assert.throws(() => reusedOrderSource('laboratory', 'L1', 'P2', [source]), /previous order of this patient/);
  assert.throws(() => reusedOrderSource('laboratory', 'nope', 'P1', [source]), /previous order of this patient/);
});

test('procedure follow-up distinguishes acceptance, performance, reporting and review', () => {
  const procedure = { id: 'gastroscopy', patientId: 'P1', specialty: 'Endoscopy', filler: 'Doctor' };
  const next = (status, extra = {}) => {
    const { nextActor, nextAction } = orderLifecycle('service', { ...procedure, ...extra, status });
    return [nextActor, nextAction];
  };
  assert.deepEqual(next('Requested'), ['Endoscopy', 'Review and accept the request, then assign a time']);
  assert.deepEqual(next('Requested', { plannedAt: '2026-12-04T09:00:00Z' }), ['Endoscopy', 'Review and accept the request']);
  assert.deepEqual(next('Accepted'), ['Endoscopy', 'Assign a time for the service']);
  assert.deepEqual(next('Scheduled', { plannedAt: '2026-12-04T09:00:00Z' }), ['Endoscopy', 'Perform the scheduled service and record completion']);
  assert.deepEqual(next('In progress'), ['Endoscopy', 'Complete the service and record completion']);
  assert.deepEqual(next('Result pending'), ['Endoscopy', 'Record the procedure report']);
  assert.deepEqual(next('Performed'), ['Endoscopy', 'Record the procedure report']);
  assert.deepEqual(next('Done'), ['Requesting clinician', 'Review the completed service']);
  assert.deepEqual(next('Done', { result: { noteId: 'report1' } }), ['Requesting clinician', 'Review results']);
  assert.equal(orderLifecycle('procedure', { status: 'Result pending', filler: 'Doctor' }).nextAction, 'Record the procedure report', 'A performed procedure awaiting its report is not sent for performance again');
  assert.equal(orderLifecycle('service', { status: 'Requested', serviceId: 'services-weight-monitor', filler: 'Nurse', plannedAt: '2026-12-04T09:00:00Z' }).nextAction, 'Record the scheduled measurement when due');
});

test('laboratory and imaging next steps follow their recorded workflow state', () => {
  for (const [status, action] of [['Awaiting collection', 'Collect specimen'], ['Collected', 'Receive the specimen in the laboratory'], ['Specimen received', 'Start specimen processing'], ['In progress', 'Process the specimen and enter results']]) {
    assert.equal(orderLifecycle('laboratory', { status }).nextAction, action);
  }
  assert.equal(orderLifecycle('laboratory', { status: 'In progress' }, { result: { status: 'Entered' } }).nextAction, 'Validate and release the laboratory results');
  assert.equal(orderLifecycle('imaging', { status: 'Scheduled' }).nextAction, 'Assign an examination time');
  assert.equal(orderLifecycle('imaging', { status: 'Scheduled', scheduledAt: '2026-12-04T09:00:00Z' }).nextAction, 'Perform the examination and record its completion');
  assert.equal(orderLifecycle('imaging', { status: 'In progress' }).nextAction, 'Complete the examination and mark it performed');
  assert.equal(orderLifecycle('imaging', { status: 'Performed' }).nextAction, 'Write and sign the imaging report');
  assert.equal(orderLifecycle('imaging', { status: 'Performed' }, { result: { status: 'Entered' } }).nextAction, 'Finish and sign the imaging report');
  assert.equal(orderLifecycle('imaging', { status: 'Ordered at another hospital', destinationId: 'other' }).nextActor, 'Performing hospital');
  assert.equal(orderLifecycle('imaging', { status: 'Amended' }).nextAction, 'Review results');
});

test('an open bedside order prompts result entry instead of specimen collection', () => {
  const order = { id: 'L1', testIds: ['pocglucose'], status: 'ordered' };
  const next = orderLifecycle('laboratory', order);
  assert.equal(next.nextAction, 'Record result');
  assert.equal(next.nextActor, 'Ward nurse');
  assert.equal(orderLifecycle('laboratory', order, { status: 'Released' }).nextAction, 'Review results');
});

test('unknown statuses do not invent a next action or responsible actor', () => {
  for (const kind of ['service', 'procedure', 'laboratory', 'imaging', 'unknown']) {
    const next = orderLifecycle(kind, { status: 'Custom state', filler: 'Doctor' });
    assert.equal(next.nextActor, null);
    assert.equal(next.nextAction, 'No next action is recorded for this status.');
    assert.deepEqual(next.steps, [], 'Follow-up guidance never fabricates a recorded transition');
  }
});
