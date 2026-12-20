import test from 'node:test';
import assert from 'node:assert/strict';
import { clinicalWorkItems, renderClinicalWorklist, workWaitingText } from '../ehr/clinical-worklist.js';
import { setDemoNow } from '../ehr/model.js';

const now = '2026-12-04T10:30:00+02:00';
setDemoNow(now);
const doctor = { id: 'demo-andres', name: 'Andres Mägi', role: 'doctor' };
const nurse = { id: 'demo-jaana', name: 'Jaana Ilves', role: 'nurse' };
const makeRecord = (id, more = {}) => ({ patient: { id, name: id + ' patient', admission: '2026-12-04T06:00:00+02:00', location: { setting: 'Inpatient', ward: 'Ward 4B' }, observationTimes: [{ time: '08:00' }, { time: '12:00' }] },
  encounters: [{ id: 'current', status: 'Active', type: 'Inpatient', start: '2026-12-04T06:00:00+02:00' }], observations: [], events: [], imaging: [], notes: [], medications: [], ...more });
function context(user = doctor) {
  const records = [makeRecord('P1'), makeRecord('P2'), makeRecord('HIDDEN', { restricted: true })];
  return { records, user, now, state: { currentUser: user, teams: [{ id: 'T', memberIds: ['demo-andres', 'demo-jaana'] }], assignments: [{ patientId: 'P1', teamIds: ['T'], staffIds: [] }],
    orders: [], staffUpdates: [], acknowledgements: [], labResults: [], imagingReports: [], referrals: [], tasks: [], outpatient: { appointments: [] } } };
}
const result = (id, patientId, version = 1) => ({ id, patientId, encounterId: 'current', version, status: 'Released', label: 'Renal results', releasedAt: '2026-12-04T09:00:00+02:00', values: { potassium: 6.8 } });

test('an overdue nursing handover still names the nurse when escalated to a doctor', () => {
  const input = context();
  input.state.demoUsers = [doctor, nurse];
  const task = { id: 'T1', patientId: 'P2', assignedTo: nurse.id, assignedBy: 'Siim Pärn', kind: 'nursing', careTransitionId: 'FLOW-1',
    label: 'Acknowledge nursing handover', priority: 'High', status: 'open', dueAt: '2026-12-04T09:00:00+02:00',
    escalation: { userId: doctor.id, userName: doctor.name, dueAt: '2026-12-04T09:30:00+02:00' } };
  input.state.tasks = [task, { ...task, id: 'hidden', patientId: 'HIDDEN' }];
  const assigned = user => clinicalWorkItems({ ...input, user }).filter(item => item.kind === 'task');
  const [alert] = assigned(doctor);
  assert.equal(alert.owner, nurse.name);
  assert.equal(alert.escalated, doctor.name);
  assert.equal(alert.actionLabel, 'Review handover');
  assert.deepEqual(assigned(nurse).map(item => item.action.sourceId), ['T1']);
  task.status = 'done';
  assert.deepEqual(assigned(doctor), []);
});

test('work overview scopes released results and unfinished notes to real chart and note permissions', () => {
  const input = context();
  input.state.labResults = [result('L1', 'P1'), result('L2', 'P2'), result('LH', 'HIDDEN')];
  input.state.imagingReports = [{ ...result('I1', 'P1'), critical: false }, { ...result('draft-result', 'P1'), status: 'Draft' }];
  input.records[0].notes = [
    { id: 'mine', encounterId: 'current', title: 'Unfinished daily note', kind: 'clinical', status: 'Draft', authorId: doctor.id, author: doctor.name, canEdit: true, time: '2026-12-04T08:30:00+02:00' },
    { id: 'sign', encounterId: 'current', title: 'Resident note', kind: 'clinical', status: 'Awaiting signature', authorId: 'demo-rasmus', canSign: true, time: now },
    { id: 'private', encounterId: 'current', title: 'Private draft', kind: 'clinical', status: 'Awaiting signature', authorId: 'other', audience: 'author-and-named', allowedUserIds: [], canSign: true, time: now },
  ];
  const rows = clinicalWorkItems(input);
  assert.deepEqual(rows.filter(row => row.kind === 'result').map(row => row.action.sourceId), ['L1', 'I1']);
  assert.deepEqual(rows.filter(row => row.kind === 'note').map(row => row.action.sourceId).sort(), ['mine', 'sign']);
  assert.equal(rows[0].critical, true);
  assert.equal(rows.find(row => row.action.sourceId === 'sign').actionLabel, 'Review and sign');
  assert.ok(rows.every(row => row.action.patientId === row.patientId && row.action.encounterId === row.encounterId));
  input.state.acknowledgements = [{ sourceType: 'lab', sourceId: 'L1', sourceVersion: 1 }];
  assert.equal(clinicalWorkItems(input).some(row => row.action.sourceId === 'L1'), false);
  input.state.labResults[0].version = 2;
  assert.equal(clinicalWorkItems(input).some(row => row.action.sourceId === 'L1'), true, 'An amendment needs review again');
  input.user = { ...doctor, permissions: [], documentAccess: { clinical: 'none' } };
  assert.deepEqual(clinicalWorkItems(input), []);
});

test('consultations expose requester waiting, recipient action, answer review and the actual owner', () => {
  const input = context();
  input.state.referrals = [
    { id: 'sent', patientId: 'P1', encounterId: 'current', targetType: 'colleague', targetId: 'demo-eleri', requesterId: doctor.id, status: 'Accepted', createdAt: '2026-12-04T07:00:00+02:00', dueAt: '2026-12-04T09:00:00+02:00' },
    { id: 'received', patientId: 'P2', encounterId: 'current', targetType: 'colleague', targetId: doctor.id, requesterId: 'demo-eleri', status: 'Requested', createdAt: now, dueAt: '2026-12-04T12:00:00+02:00' },
    { id: 'answered', patientId: 'P1', encounterId: 'current', targetType: 'colleague', targetId: 'demo-eleri', requesterId: doctor.id, status: 'Answered', createdAt: now, answeredAt: now },
    { id: 'done', patientId: 'P1', encounterId: 'current', targetType: 'colleague', targetId: 'demo-eleri', requesterId: doctor.id, status: 'Answered', acknowledgedAt: now, createdAt: now },
    { id: 'unrelated', patientId: 'P1', encounterId: 'current', targetType: 'colleague', targetId: 'demo-eleri', requesterId: 'demo-siim', status: 'Requested', createdAt: now },
  ];
  const rows = clinicalWorkItems(input);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].action.sourceId, 'sent', 'Overdue work comes first');
  assert.equal(rows[0].owner, 'Eleri Raud');
  assert.equal(rows.find(row => row.action.sourceId === 'received').actionLabel, 'Review consultation');
  assert.equal(rows.find(row => row.action.sourceId === 'answered').actionLabel, 'Review answer');
});

test('patient-wide assigned tasks work with generated encounter IDs and do not select an old closed seed stay', () => {
  const input = context();
  input.records[0].encounters = [{ id: 'ENC-NEW', status: 'Active', type: 'Inpatient' }];
  input.records[1].encounters = [{ id: 'current', status: 'Completed', type: 'Inpatient' }, { id: 'ENC-READMISSION', status: 'Active', type: 'Inpatient' }];
  input.state.tasks = [
    { id: 'registered', patientId: 'P1', assignedTo: doctor.id, status: 'open', label: 'Review newly registered patient' },
    { id: 'readmitted', patientId: 'P2', assignedTo: doctor.id, status: 'open', label: 'Review readmission' },
    { id: 'explicit-old', patientId: 'P2', encounterId: 'current', assignedTo: doctor.id, status: 'open', label: 'Review previous stay' },
  ];
  const rows = clinicalWorkItems(input);
  assert.equal(rows.length, 3);
  assert.equal(rows.find(row => row.action.sourceId === 'registered').action.encounterId, null);
  assert.equal(rows.find(row => row.action.sourceId === 'readmitted').action.encounterId, null, 'Patient-wide tasks let chart navigation choose the active encounter');
  assert.equal(rows.find(row => row.action.sourceId === 'explicit-old').action.encounterId, 'current', 'An explicitly stored source encounter is retained');
});

test('nurse overview uses active encounter, current day, nursing scope and open medication state', () => {
  const input = context(nurse);
  input.records[0].medications = [
    { id: 'active', encounterId: 'current', name: 'Amlodipine', dose: '5 mg', frequency: 'Once daily', start: '2026-12-03T08:00:00+02:00', status: 'Active' },
    { id: 'paused', encounterId: 'current', name: 'Paused medicine', dose: '1 mg', frequency: 'Once daily', start: '2026-12-03T08:00:00+02:00', status: 'Paused' },
    { id: 'other-visit', encounterId: 'old', name: 'Old medicine', dose: '1 mg', frequency: 'Once daily', start: '2026-12-03T08:00:00+02:00', status: 'Active' },
  ];
  input.state.orders = [{ id: 'collect', patientId: 'P1', encounterId: 'current', status: 'ordered', label: 'Renal panel', tests: [], scheduledAt: '2026-12-04T09:00:00+02:00', specimen: 'Blood' },
    { id: 'future', patientId: 'P1', encounterId: 'current', status: 'ordered', label: 'Tomorrow', tests: [], scheduledAt: '2026-12-05T09:00:00+02:00', specimen: 'Blood' },
    { id: 'not-mine', patientId: 'P2', encounterId: 'current', status: 'ordered', label: 'Other patient', tests: [], scheduledAt: now, specimen: 'Blood' }];
  input.state.outpatient.appointments = [{ id: 'today', patientId: 'P1', status: 'Arrived', visitType: 'Outpatient visit', userId: 'demo-eleri', start: now },
    { id: 'tomorrow', patientId: 'P2', status: 'Booked', visitType: 'Tomorrow', start: '2026-12-05T09:00:00+02:00' }];
  const rows = clinicalWorkItems(input);
  assert.deepEqual(rows.filter(row => row.kind === 'dose').map(row => row.action.medicationId), ['active']);
  assert.deepEqual(rows.filter(row => row.kind === 'specimen').map(row => row.action.sourceId), ['order:P1:collect']);
  assert.equal(rows.find(row => row.kind === 'specimen').actionLabel, 'Collect specimen');
  input.state.orders[0].testIds = ['pocglucose'];
  assert.equal(clinicalWorkItems(input).find(row => row.kind === 'specimen').actionLabel, 'Record result');
  assert.equal(rows.filter(row => row.kind === 'observation').length, 2);
  assert.equal(rows.find(row => row.kind === 'arrival').owner, 'Eleri Raud');
  assert.equal(rows.some(row => row.kind === 'result'), false);
  input.state.staffUpdates = [{ id: 'order:P1:collect', patientId: 'P1', role: 'laboratory', status: 'Collected', at: now }];
  input.records[0].doseRecords = [{ id: rows.find(row => row.kind === 'dose').action.sourceId, action: 'given', time: now }];
  assert.equal(clinicalWorkItems(input).some(row => ['dose', 'specimen'].includes(row.kind)), false);
  assert.deepEqual(clinicalWorkItems({ ...input, ward: 'Other ward' }), []);
});

test('pending results start waiting at actual collection; cancelled and released sources leave the queue', () => {
  const input = context();
  input.state.orders = [{ id: 'lab', patientId: 'P1', encounterId: 'current', status: 'ordered', label: 'Blood tests', tests: [], scheduledAt: '2026-12-04T06:00:00+02:00', specimen: 'Blood' }];
  input.state.staffUpdates = [{ id: 'order:P1:lab', patientId: 'P1', role: 'laboratory', status: 'In progress', collectedBy: nurse.name, collectedAt: '2026-12-04T08:00:00+02:00', at: now }];
  const [row] = clinicalWorkItems(input);
  assert.equal(row.kind, 'pending-result');
  assert.equal(row.startedAt, '2026-12-04T08:00:00+02:00');
  assert.equal(row.dueAt, null, 'A planned sample time is not a result deadline');
  assert.equal(row.action.orderId, 'lab');
  input.state.staffUpdates[0].status = 'Released';
  assert.deepEqual(clinicalWorkItems(input), []);
});

test('ward arrivals use visible booked admissions even when the patient is not in that ward yet', () => {
  const input = context(nurse);
  input.records[0].patient.location = { setting: 'Not in care' };
  input.state.wardBookings = [
    { id: 'incoming', patientId: 'P1', ward: 'Ward 4B', bed: '12', status: 'Booked', from: '2026-12-04', to: '2026-12-06', createdAt: '2026-12-03T08:00:00+02:00' },
    { id: 'wrong-ward', patientId: 'P1', ward: 'Ward 4A', status: 'Booked', from: '2026-12-04', to: '2026-12-06' },
    { id: 'anonymous', patientId: 'P1', anonymous: true, ward: 'Ward 4B', status: 'Booked', from: '2026-12-04', to: '2026-12-06' },
    { id: 'closed', patientId: 'P1', ward: 'Ward 4B', status: 'Admitted', from: '2026-12-04', to: '2026-12-06' },
    { id: 'not-mine', patientId: 'P2', ward: 'Ward 4B', status: 'Booked', from: '2026-12-04', to: '2026-12-06' },
  ];
  const rows = clinicalWorkItems({ ...input, ward: 'Ward 4B' });
  assert.deepEqual(rows.map(row => row.action.bookingId), ['incoming']);
  assert.equal(rows[0].encounterId, null, 'A planned admission is not treated as an existing encounter');
  assert.equal(rows[0].dueAt, null, 'A date-only booking does not invent an arrival deadline');
  assert.equal(rows[0].dueDate, '2026-12-04');
  input.state.taskScope = 'all';
  assert.equal(clinicalWorkItems({ ...input, ward: 'Ward 4B' }).filter(row => row.kind === 'arrival').length, 2);
});

test('summary escapes patient content and exposes source actions, owner and waiting time', () => {
  const input = context();
  input.records[0].patient.name = '<script>patient</script>';
  input.state.tasks = [{ id: 'task', patientId: 'P1', assignedTo: doctor.id, status: 'open', label: '<b>Review</b>', createdAt: '2026-12-04T09:00:00+02:00', dueAt: '2026-12-04T11:00:00+02:00' }];
  const html = renderClinicalWorklist({ ...input, stamp: value => value });
  assert.ok(html.includes('data-clinical-work="task:P1:task"'));
  assert.ok(html.includes('&lt;script&gt;patient&lt;/script&gt;'));
  assert.ok(!html.includes('<b>Review</b>'));
  assert.ok(html.includes(doctor.name));
  assert.equal(workWaitingText('2026-12-04T10:00:00+02:00', now), 'Waiting 30 min');
  assert.equal(workWaitingText('2026-12-04T11:00:00+02:00', now), 'Scheduled');
  input.state.tasks = Array.from({ length: 12 }, (_, index) => ({ id: 'T' + index, patientId: 'P1', assignedTo: doctor.id, status: 'open', label: 'Review', createdAt: now }));
  const compact = renderClinicalWorklist({ ...input, stamp: value => value });
  assert.equal((compact.split('<details>')[0].match(/data-work-kind=/g) || []).length, 10);
  assert.equal((compact.match(/data-work-kind=/g) || []).length, 12, 'Remaining work stays reachable in native details');
});

test('a portal message awaiting a reply reaches the care team doctor’s work overview', () => {
  const input = context();
  const message = { id: 'interop-PM1', type: 'interface', label: 'Message from the patient (portal)', status: 'Awaiting reply', detail: 'Can I take ibuprofen?', time: '2026-12-04T09:00:00+02:00' };
  input.records[0].events = [message, { ...message, id: 'interop-PM2', status: 'Done' }];
  input.records[1].events = [{ ...message, id: 'interop-PM3' }];
  assert.deepEqual(clinicalWorkItems(input).filter(item => item.kind === 'portal').map(item => [item.patientId, item.action.sourceId]), [['P1', 'interop-PM1']], 'Only open messages of the doctor’s own patients');
  assert.equal(clinicalWorkItems(context(nurse)).filter(item => item.kind === 'portal').length, 0);
});

test('an amended culture keeps its critical flag, ordering clinician and new review time', () => {
  const input = context(), at = '2026-12-04T10:25:00+02:00';
  input.state.labResults = [{ ...result('L1', 'P1', 2), values: undefined, critical: true, status: 'Amended', amendments: [{ at }], requester: 'Ordering doctor' }];
  const item = clinicalWorkItems(input).find(row => row.kind === 'result');
  assert.equal(item.critical, true);
  assert.equal(item.owner, 'Ordering doctor');
  assert.equal(workWaitingText(item.startedAt, now), 'Waiting 5 min');
});

test('the worklist uses the same instant for escalation eligibility and ownership', () => {
  const input = context();
  const dueAt = '2026-12-04T11:00:00+02:00';
  input.state.labResults = [{ ...result('ESC', 'P2'), escalation: { dueAt, userId: doctor.id, userName: doctor.name } }];
  assert.equal(clinicalWorkItems(input).some(item => item.kind === 'result'), false);
  assert.equal(clinicalWorkItems({ ...input, now: dueAt }).find(item => item.kind === 'result').owner, doctor.name);
});

test('a high-priority task is marked urgent and listed first, like an urgent message', () => {
  const input = context();
  input.state.tasks = [
    { id: 'T-NORMAL', patientId: 'P1', assignedTo: doctor.id, kind: 'review', status: 'open', priority: 'Normal', label: 'Routine review', dueAt: '2026-12-04T06:00:00+02:00' },
    { id: 'T-HIGH', patientId: 'P1', assignedTo: doctor.id, kind: 'review', status: 'open', priority: 'High', label: 'Glucose 2.4, needs assessment', dueAt: '2026-12-04T08:00:00+02:00' },
  ];
  const rows = clinicalWorkItems(input).filter(row => row.kind === 'task');
  assert.deepEqual(rows.map(row => [row.action.sourceId, row.critical]), [['T-HIGH', true], ['T-NORMAL', false]]);
});
