import test from 'node:test';
import assert from 'node:assert/strict';
import { mayAcknowledge, resultOwner, resultDoctors, entryReference, resultDetail, routineReviewHandoffs } from '../ehr/lab-results.js';
import { alertOwnership } from '../ehr/deterioration.js';
import { referenceFor, seedConfig } from '../ehr/infection-oncology.js';

test('results are acknowledged by the orderer or an assigned ward doctor and alerts name their owner', () => {
  const context = { teams: [], assignments: [], orders: [{ id: 'ORD-1', requesterId: 'demo-mari' }] }, row = { patientId: 'P1', orderId: 'ORD-1' };
  assert.equal(mayAcknowledge({ id: 'demo-mari', role: 'doctor' }, 'P1', context, row), true, 'the orderer without care team membership');
  assert.equal(mayAcknowledge({ id: 'demo-eleri', role: 'doctor' }, 'P1', context, row), false);
  const ward = { teams: [], assignments: [], records: [{ patient: { id: 'P1', location: { ward: 'Ward 4B' } } }] }, critical = { patientId: 'P1', critical: true };
  assert.equal(mayAcknowledge({ id: 'x', role: 'doctor', wardId: '4b', wardAssigned: true }, 'P1', ward, critical), true);
  assert.equal(mayAcknowledge({ id: 'x', role: 'doctor', wardId: '4b', wardAssigned: false }, 'P1', ward, critical), false, 'the organisation default ward is not an assignment');
  const records = [{ patient: { id: 'P1', clinician: 'Eleri Raud' }, encounters: [{ type: 'Inpatient', status: 'Active', responsible: 'Rasmus Kuusk' }] }];
  const owners = { records, orders: [{ id: 'O1', requester: 'Mari Kask' }], imagingOrders: [] };
  assert.equal(resultOwner({ patientId: 'P1', orderId: 'O1' }, owners), 'Rasmus Kuusk', 'an admission’s responsible doctor before the orderer');
  assert.equal(resultOwner({ patientId: 'P1', orderId: 'O1', escalation: { dueAt: '2020-01-01T00:00:00Z', userName: 'Siim Pärn' } }, owners), 'Siim Pärn', 'the escalation doctor once due');
  const people = [{ id: 'nurse', name: 'Jaana Ilves', role: 'nurse' }, { id: 'doc', name: 'Siim Pärn', role: 'doctor' }];
  const task = (assignedTo, status) => ({ kind: 'deterioration', vitalsId: 'V1', assignedTo, status });
  assert.equal(alertOwnership(records[0], 'V1', { tasks: [task('nurse', 'done'), task('doc', 'open')], people }).acknowledgedBy, '', 'a nurse closing her item is not a medical acknowledgement');
  assert.equal(alertOwnership(records[0], 'V1', { tasks: [task('doc', 'done')], people }).acknowledgedBy, 'Siim Pärn');
});

test('result entry uses the reference range for the patient’s age at collection', () => {
  const female = { id: 'P-TEEN', sex: 'Female', dob: '2008-12-10' };
  const item = { patientId: female.id, collectedAt: '2026-12-09T08:00:00+02:00', time: '2026-12-09T07:00:00+02:00' };
  const ctx = { records: [{ patient: female }], infectionOncology: { config: seedConfig } };
  const release = referenceFor('hb', 'sysmex', female, seedConfig.referenceRanges, item.collectedAt);
  assert.deepEqual(entryReference(ctx, item, 'sysmex', 'hb'), release);
  assert.equal(release.basis, 'Catalogue default', 'aged 17 at collection');
  const adult = { ...item, collectedAt: '2026-12-10T08:00:00+02:00' };
  assert.deepEqual([entryReference(ctx, adult, 'sysmex', 'hb').low, entryReference(ctx, adult, 'cobas', 'hb').low], [117, 120]);
});

test('released reports offer one review action per eligible user and current version', () => {
  const row = { id: 'L1', orderId: 'O1', patientId: 'P1', status: 'Released', version: 1, amendments: [], values: {},
    phoneCalls: [{ recipient: 'Eleri Raud', at: '2026-01-01', by: 'Lab', readBack: true }] };
  const ctx = { currentUser: { id: 'demo-siim', role: 'doctor' }, h: String, stamp: String, teams: [], assignments: [],
    records: [], orders: [{ id: row.orderId, requester: 'Eleri Raud', requesterId: 'demo-eleri' }], acknowledgements: [] };
  const actions = html => (html.match(/data-acknowledge=/g) || []).length;

  const routine = resultDetail(row, ctx);
  assert.equal(actions(routine), 0);
  assert.match(routine, /Contact Eleri Raud/);
  const partial = { ...row, critical: true, pending: ['crp'] };
  assert.equal(actions(resultDetail(partial, ctx)), 1);
  assert.equal(actions(resultDetail({ ...partial, pending: [] }, ctx)), 1);
  assert.equal(actions(resultDetail(partial, { ...ctx, currentUser: { id: 'nurse', role: 'nurse' } })), 0);

  const reviewed = { ...ctx, acknowledgements: [{ sourceType: 'lab', sourceId: row.id, sourceVersion: 1, userName: 'Siim Pärn' }] };
  assert.equal(actions(resultDetail(partial, reviewed)), 0);
  assert.equal(actions(resultDetail({ ...partial, status: 'Amended', version: 2, pending: [] }, reviewed)), 1);
});

test('the patient lab table shows routine review handoffs once per visible report', () => {
  const first = { id: 'L1', patientId: 'P1', orderId: 'O1', status: 'Amended', version: 2, label: 'Blood count', time: '2026-12-10' };
  const second = { ...first, id: 'L2', orderId: 'O2', label: 'Chemistry' };
  const ctx = { patientId: 'P1', currentUser: { id: 'covering', role: 'doctor' }, h: String, stamp: String, teams: [], assignments: [],
    orders: [{ id: 'O1', requesterId: 'doctor-1', requester: 'Mari Kask' }, { id: 'O2', requesterId: 'doctor-2', requester: 'Eleri Raud' }],
    acknowledgements: [{ sourceType: 'lab', sourceId: 'L1', sourceVersion: 1 }] };
  const html = routineReviewHandoffs([first, first, second, undefined,
    { ...first, id: 'hidden', patientId: 'P2' }, { ...first, id: 'draft', status: 'Draft' }, { ...first, id: 'critical', critical: true }], ctx);
  assert.equal((html.match(/data-text-result=/g) || []).length, 2);
  assert.match(html, /data-text-result="L1">Blood count<\/button>.*Awaiting clinical acknowledgement by Mari Kask/);
  assert.match(html, /data-text-result="L2">Chemistry<\/button>.*Awaiting clinical acknowledgement by Eleri Raud/);
  assert.doesNotMatch(html, /data-acknowledge/);
  assert.equal(routineReviewHandoffs([first], { ...ctx, currentUser: { id: 'doctor-1', role: 'doctor' } }), '');
  assert.equal(routineReviewHandoffs([first], { ...ctx, acknowledgements: [{ ...ctx.acknowledgements[0], sourceVersion: 2 }] }), '');
});

test('the assigned doctor receives lab messages and owns the pending report after discharge', () => {
  const row = { patientId: 'P1', orderId: 'O1' };
  const pending = { ...row, kind: 'Pending result', status: 'Active', responsibleId: 'demo-siim', responsible: 'Follow-up doctor' };
  const stay = { type: 'Inpatient', status: 'Active', responsible: 'Ward doctor', responsibleUserId: 'demo-eleri' };
  const ctx = { teams: [], assignments: [], records: [{ patient: { id: 'P1' }, encounters: [stay] }], orders: [{ id: 'O1', requesterId: 'demo-mari', requester: 'Orderer' }], careTransitions: { rows: [pending] } };
  assert.equal(resultOwner(row, ctx), stay.responsible);
  assert.deepEqual(resultDoctors(row, ctx), ['demo-mari', 'demo-eleri', 'demo-siim']);
  stay.status = 'Completed';
  assert.equal(resultOwner(row, ctx), pending.responsible);
  assert.deepEqual(resultDoctors(row, ctx), ['demo-mari', 'demo-siim']);
  assert.equal(mayAcknowledge({ id: pending.responsibleId, role: 'doctor' }, 'P1', ctx, row), true);
  assert.equal(mayAcknowledge({ id: pending.responsibleId, role: 'nurse' }, 'P1', ctx, row), false);
  assert.deepEqual(resultDoctors({ ...row, patientId: 'P2' }, ctx).includes(pending.responsibleId), false);
  pending.status = 'Completed';
  assert.equal(resultOwner(row, ctx), 'Orderer');
  assert.deepEqual(resultDoctors(row, ctx), ['demo-mari']);
});
