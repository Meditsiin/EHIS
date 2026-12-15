import test from 'node:test';
import assert from 'node:assert/strict';
import { monitoringReviews } from '../ehr/monitoring-review.js';
import { monitoringReview } from '../ehr/monitoring-review-view.js';
import { observationTimesEvery } from '../ehr/patient-case.js';
import { getDemoNow } from '../ehr/model.js';

const hour = 3600000;
const at = offset => new Date(Date.parse(getDemoNow()) + offset * hour).toISOString();
const scope = { encounterId: 'current', patientId: 'demo-review' };
const values = { systolic: 120, diastolic: 72, heartRate: 66, spo2: 98, respiratoryRate: 14, oxygen: false, consciousness: 'A', temperature: 36.6 };
const series = (length, every, make) => Array.from({ length }, (_, i) => ({ ...scope, time: at((i + 1 - length) * every), ...make(i) }));
function ward() {
  const record = {
    patient: { id: scope.patientId, age: 48, weightKg: 70, location: { setting: 'Inpatient' }, observationTimes: observationTimesEvery(4) },
    encounters: [{ id: 'current', type: 'Inpatient', status: 'Active', start: at(-72) }],
    events: [], vitals: series(13, 4, i => ({ values: { ...values, systolic: 120 + i % 4 } })),
  };
  const state = { ...scope, role: 'clinician', currentUser: { role: 'nurse' }, nursing: { entries: [] } };
  const rows = () => monitoringReviews(record, state);
  return { record, state, rows, kinds: () => rows().map(row => row.kind) };
}
const urine = () => series(9, 1, i => ({ kind: 'fluid', direction: 'out', route: 'Catheter urine', volume: 60 + i }));

test('stable complete ward rounds show the evidence and leave the plan untouched', () => {
  const { record, state, rows, kinds } = ward();
  const before = structuredClone(record);
  assert.deepEqual(kinds(), ['rounds']);
  assert.deepEqual(rows()[0].systolic, [120, 123]);
  assert.equal(rows()[0].interval, 6);
  assert.match(monitoringReview(record, { state }), /data-pc-observation-times/);
  assert.deepEqual(record, before);
  state.currentUser.fieldAccess = { observationTimes: 'read' };
  assert.doesNotMatch(monitoringReview(record, { state }), /data-pc-observation-times/);
  record.patient.observationTimes = observationTimesEvery(12);
  record.vitals = series(5, 12, () => ({ values }));
  assert.deepEqual(kinds(), [], 'twice-daily full rounds are retained');
  record.vitals.push(...series(4, 12, i => ({ time: at(i * 12 - 42), values: { systolic: 124, diastolic: 72 } })));
  assert.deepEqual(kinds(), ['bp']);
  assert.doesNotMatch(monitoringReview(record, { state }), /data-pc-observation-times/);
});

test('overnight gaps are compared with NEWS2, including a single parameter scoring three', () => {
  const { record, rows, kinds } = ward();
  record.patient.observationTimes = [{ time: '08:00' }, { time: '14:00' }, { time: '20:00' }];
  record.vitals.at(-1).values.heartRate = 99;
  assert.deepEqual(kinds(), ['gap']);
  assert.equal(rows()[0].gap, 12);
  assert.match(rows()[0].response, /4–6 hours/);
  record.vitals.at(-1).values.heartRate = 140;
  record.vitals.at(-1).id = 'urgent';
  assert.match(rows()[0].response, /hourly/);
  assert.equal(rows()[0].notify, 'urgent');
  record.observationPlans = [{ at: at(-1), frequency: 'Hourly' }];
  assert.deepEqual(kinds(), []);
  record.vitals.at(-1).values.spo2 = 82;
  record.vitals.at(-1).values.oxygen = true;
  assert.match(rows()[0].response, /continuous/);
  record.observationPlans[0].frequency = 'Continuous';
  assert.deepEqual(kinds(), []);
});

test('access, encounter, age and higher-risk contexts suppress reductions', () => {
  for (const change of [
    r => r.restricted = true, r => r.patient.age = 15, r => r.patient.age = null,
    r => r.patient.careProfile = 'Intensive care', r => r.encounters[0].status = 'Completed',
    r => r.specialties = [{ kind: 'pregnancy' }], r => r.specialties = [{ kind: 'respiratorySupport', status: 'Active' }],
    r => r.events.push({ type: 'encounter', label: 'Transferred', time: at(-8) }),
    r => r.observationPlans = [{ at: at(-6), times: r.patient.observationTimes }],
    r => r.observationPlans = [{ at: at(-60), frequency: 'Every 4 hours' }],
    r => r.patient.observationTargets = { diastolic: [75, 90] },
    r => r.vitals[5].values.systolic = 138, r => r.vitals[4].values.diastolic = 105,
    r => r.vitals[5].values.oxygen = true, r => r.vitals[5].values.heartRate = 130,
    r => r.vitals[3].status = 'Entered in error', r => r.vitals[4].encounterId = 'previous',
    r => r.vitals.splice(-2), r => r.vitals.forEach(row => delete row.values.respiratoryRate),
    r => r.observations = [{ testId: 'creatinine', value: 60, time: at(-30) }, { testId: 'creatinine', value: 140, time: at(-1) }],
    (_, s) => s.role = 'laboratory', (_, s) => s.currentUser.role = 'student', (_, s) => s.currentUser.permissions = [],
    (_, s) => s.currentUser.fieldAccess = { observationTimes: 'none' }, (_, s) => s.encounterId = 'all',
    (_, s) => s.nursing.entries = [{ ...scope, kind: 'escalation', calledAt: at(-10) }],
    (_, s) => s.labResults = [{ ...scope, status: 'Released', time: at(-3), critical: true }],
  ]) {
    const { record, state, kinds } = ward();
    change(record, state);
    assert.deepEqual(kinds(), [], String(change));
  }
});

test('hourly urine review uses measured intervals and the active hourly chart if present', () => {
  const { record, state, kinds, rows } = ward();
  const entries = state.nursing.entries = urine();
  entries.push({ ...entries[0], route: 'Drain', volume: 900 }, { ...entries[0], patientId: 'other', volume: 1 });
  record.vitals.push({ time: at(1), values: { heartRate: 200 } }, { status: 'Entered in error', time: at(-1), values: { heartRate: 220 } });
  assert.deepEqual(kinds(), ['rounds', 'urine']);
  assert.equal(rows()[1].hourly, false);
  state.serviceOrders = [{ ...scope, id: 'order', status: 'Requested', priority: 'Routine', plannedAt: at(1), serviceId: 'services-urine-monitor', repeat: { everyHours: 1 } }];
  assert.equal(rows()[1].orderId, 'order');
  state.serviceOrders[0].repeat.everyHours = 4;
  assert.deepEqual(kinds(), ['rounds']);
  state.serviceOrders = [];
  entries.push({ ...scope, kind: 'urineMonitoring', enabled: true, time: at(-9) });
  assert.equal(rows()[1].hourly, true);
  entries[3].volume = 20;
  assert.deepEqual(kinds(), []);
  entries[3].status = 'Entered in error';
  assert.deepEqual(kinds(), []);
  entries.push({ ...scope, kind: 'urineMonitoring', enabled: false, time: at(-1) });
  assert.deepEqual(kinds(), ['rounds']);
});

test('sparse, mixed, variable or low output and missing weight do not suggest spacing urine checks', () => {
  for (const change of [
    a => a.splice(4, 1), a => a[4].route = 'Urine', a => a[5].volume = 250, a => a[4].volume = 5,
    a => a[5].route = 'Not passed urine', a => a[2].time = a[1].time, (_, r) => delete r.patient.weightKg,
    (_, r) => r.diagnoses = [{ code: 'O14.0' }], (_, r, s) => s.currentUser.fieldAccess = { weightKg: 'none' },
  ]) {
    const { record, state, kinds } = ward();
    state.nursing.entries = urine();
    change(state.nursing.entries, record, state);
    assert.ok(!kinds().includes('urine'), String(change));
  }
});

test('adjunct reviews use their own targets, medicines and nursing interventions', () => {
  const { record, state, rows, kinds } = ward();
  for (const row of record.vitals) Object.assign(row.values, { pain: 1, capillaryGlucose: 5.3, weight: 70 });
  state.nursing.entries.push({ ...scope, id: 'care1', kind: 'problem', status: 'Active', startedAt: at(-60), interventions: [{ id: 'pain-check', everyHours: 4 }] });
  assert.deepEqual(kinds(), ['rounds', 'pain', 'capillaryGlucose', 'weight']);
  assert.equal(rows()[1].problemId, 'care1');
  record.patient.observationTargets = { pain: [0, 0] };
  assert.deepEqual(kinds(), [], 'an out-of-target value prevents unrelated reductions too');
  delete record.patient.observationTargets;
  record.medications = [{ status: 'Active', drugId: 'insulin' }];
  record.vitals[3].values.weight = 72;
  assert.deepEqual(kinds(), ['rounds', 'pain']);
});

test('a pending series requires a complete panel in range on three released collections', () => {
  const { record, state, kinds } = ward();
  state.orders = [-24, -16, -8, 2].map((h, i) => ({ ...scope, id: 'lab' + i, label: '<panel>', testIds: ['hb', 'sodium'], tests: ['Hb', 'Na'],
    seriesId: 'lab0', scheduledAt: at(h), status: i < 3 ? 'done' : 'ordered', priority: 'routine' }));
  state.labResults = state.orders.slice(0, 3).map(row => ({ ...scope, time: row.scheduledAt, orderId: row.id, values: { hb: 130, sodium: 140 }, status: 'Released' }));
  assert.deepEqual(kinds(), ['rounds', 'lab']);
  assert.match(monitoringReview(record, { state, stamp: String }), /&lt;panel&gt;/);
  state.labResults[1].references = { hb: { low: 140, high: 160 } };
  assert.deepEqual(kinds(), ['rounds']);
  delete state.labResults[1].references;
  state.orders.at(-1).status = 'cancelled';
  assert.deepEqual(kinds(), ['rounds']);
});
