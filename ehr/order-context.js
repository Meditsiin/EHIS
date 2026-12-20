import { orderTestIds, tests } from './model.js';

export function reusedOrderSource(kind, id, patientId, orders) {
  const source = typeof id === 'string' && orders.find(item => item.id === id && item.patientId === patientId);
  if (!source) throw new Error('Choose a previous order of this patient.');
  return { kind, id: source.id, label: source.label, at: source.createdAt || null, by: source.requester || source.requestedBy || null };
}

// Only timestamps actually stored by the order, work item or result become lifecycle events.
export function orderLifecycle(kind, order, { workItem = {}, update = {}, result, reviewer, notifications = [], acknowledgements = [], status = order.status, inpatient = true } = {}) {
  const steps = [];
  const add = (label, at, by, reason) => {
    if (label && at && Number.isFinite(Date.parse(at)) && !steps.some(item => item.label === label && item.at === at)) steps.push({ label, at, by: by || null, reason: reason || null });
  };
  add('Order placed', order.createdAt || order.requestedAt, order.requester || order.requestedBy);
  for (const approval of order.approvals || []) add('Approved', approval.at, approval.by);
  for (const item of order.history || []) add(item.status, item.at, item.by, item.reason);
  for (const item of update.history || workItem.history || []) add(item.status, item.at, item.by, item.reason);
  add('Collected', update.collectedAt || workItem.collectedAt, update.collectedBy || workItem.collectedBy);
  add(update.status || workItem.status, update.at || workItem.statusAt, update.by || workItem.statusBy, update.reason || workItem.reason);
  add(result?.pending?.length ? 'Partially released' : 'Released', result?.releasedAt || result?.signedAt, result?.releasedBy || result?.signedBy);
  const reviewed = result && acknowledgements.find(item => item.patientId === order.patientId && item.sourceType === (kind === 'laboratory' ? 'lab' : 'imaging') && item.sourceId === result.id && item.sourceVersion === result.version);
  if (reviewed) add('Reviewed', reviewed.at, reviewed.userName);
  add('Cancelled', order.cancelledAt, order.cancelledBy, order.cancelReason || order.reason);
  if (order.doneAt) add('Done', order.doneAt, order.handledBy);
  const closed = ['Cancelled', 'Declined', 'cancelled'].includes(status);
  const scheduled = Number.isFinite(Date.parse(order.plannedAt || order.scheduledAt));
  const serviceActor = order.specialty || order.filler || 'Performing staff';
  let nextActor = null, nextAction = 'No next action is recorded for this status.';
  if (closed) {
    nextActor = order.repeatedBy ? 'Ward nurse' : 'Requesting clinician';
    nextAction = order.repeatedBy ? 'Collect the replacement specimen' : 'Review the rejection or cancellation';
  } else if (kind === 'laboratory' && result?.pending?.length) {
    nextActor = 'Laboratory staff'; nextAction = 'Complete pending analyses';
  } else if (reviewed) {
    nextAction = 'No further action recorded';
  } else if (['Released', 'Amended'].includes(status)) {
    nextActor = reviewer || 'Requesting clinician'; nextAction = 'Review results';
  } else if (['Done', 'Completed'].includes(status)) {
    nextActor = reviewer || 'Requesting clinician';
    nextAction = ['laboratory', 'imaging'].includes(kind) || result || order.result ? 'Review results' : 'Review the completed service';
  } else if (status === 'Awaiting approval') {
    nextActor = order.approvalChain?.[order.approvals?.length || 0] || 'Approver'; nextAction = 'Review the order';
  } else if (kind === 'laboratory') {
    if (['Awaiting collection', 'ordered', 'Collected'].includes(status) && orderTestIds(order).some(id => tests[id]?.poc)) {
      nextActor = inpatient ? 'Ward nurse' : 'Clinic or collection point'; nextAction = 'Record result';
    } else if (['Awaiting collection', 'ordered'].includes(status)) {
      // L4/LW3: outside a stay the sample is drawn in the clinic or at a collection point, not by a ward nurse.
      nextActor = inpatient ? 'Ward nurse' : 'Clinic or collection point'; nextAction = 'Collect specimen';
    } else {
      const actions = { Collected: 'Receive the specimen in the laboratory', 'Specimen received': 'Start specimen processing', 'In progress': result?.status === 'Entered' ? 'Validate and release the laboratory results' : 'Process the specimen and enter results', Entered: 'Validate and release the laboratory results', 'Result pending': 'Check the pending laboratory result status' };
      if (actions[status]) { nextActor = 'Laboratory staff'; nextAction = actions[status]; }
    }
  } else if (kind === 'imaging') {
    if (status === 'Ordered at another hospital' || status === 'ordered' && order.destinationId) {
      nextActor = 'Performing hospital'; nextAction = 'Confirm scheduling with the performing hospital';
    } else if (['Scheduled', 'ordered'].includes(status)) {
      nextActor = 'Radiology staff'; nextAction = scheduled ? 'Perform the examination and record its completion' : 'Assign an examination time';
    } else if (status === 'In progress') {
      nextActor = 'Radiology staff'; nextAction = 'Complete the examination and mark it performed';
    } else if (['Performed', 'Result pending', 'Entered'].includes(status)) {
      nextActor = 'Radiologist'; nextAction = result?.status === 'Entered' ? 'Finish and sign the imaging report' : 'Write and sign the imaging report';
    }
  } else if (['service', 'procedure'].includes(kind)) {
    if (['Performed', 'Result pending'].includes(status)) {
      nextActor = serviceActor; nextAction = 'Record the procedure report';
    } else if (['services-weight-monitor', 'services-urine-monitor'].includes(order.serviceId) && ['Requested', 'Accepted', 'Scheduled', 'In progress'].includes(status)) {
      nextActor = serviceActor; nextAction = scheduled ? 'Record the scheduled measurement when due' : 'Assign a time for the measurement';
    } else if (status === 'Requested') {
      nextActor = serviceActor; nextAction = scheduled ? 'Review and accept the request' : 'Review and accept the request, then assign a time';
    } else if (['Accepted', 'Scheduled'].includes(status)) {
      nextActor = serviceActor; nextAction = scheduled ? 'Perform the scheduled service and record completion' : 'Assign a time for the service';
    } else if (status === 'In progress') {
      nextActor = serviceActor; nextAction = 'Complete the service and record completion';
    } else if (status === 'Ordered') {
      nextActor = serviceActor; nextAction = scheduled ? 'Perform the scheduled procedure and record completion' : 'Review the request and arrange the procedure';
    }
  }
  return { steps: steps.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)), nextActor, nextAction, reason: update.reason || workItem.reason || order.cancelReason || order.reason || null,
    // SIM13 0L2: the laboratory's documented phone calls are notifications too.
    notifications: [...notifications.filter(item => item.patientId === order.patientId && item.orderId === order.id && item.orderKind === kind),
      ...(result?.phoneCalls || []).map(call => ({ status: 'Phoned', channel: 'Phone', event: call.readBack ? 'Read-back confirmed' : 'Read-back not confirmed', to: call.recipient, at: call.at }))] };
}
