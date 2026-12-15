// Advisory patterns for the teaching chart. The windows and spreads are demo
// heuristics, never orders, patient targets or replacements for safety alerts.
import { activeEncounter, activeObservationPlan, ageMonths, getDemoNow, hasVitalSigns, news2, observationIntervals, orderTestIds } from './model.js';
import { canNurse, obstetricChart, suggestUrineMonitoring, targetVitalSigns, urineHours, urinePlan, urineThreshold } from './nursing.js';
import { allows, fieldAccessLevel } from './permissions.js';
import { akiAlert } from './deterioration.js';
import { isCritical, releasedStatuses, resultReference } from './lab-results.js';
import { patientLabWorkflow } from './staff.js';
import { closedServiceStatuses, monitoringKind } from './orders.js';

const hour = 3600000;
const time = row => Date.parse(row.time);
const byTime = (a, b) => time(a) - time(b);
const span = rows => (time(rows.at(-1)) - time(rows[0])) / hour;
const range = values => [Math.min(...values), Math.max(...values)];
const spread = values => Math.max(...values) - Math.min(...values);
const inRange = (value, bounds) => Number.isFinite(value) && bounds && value >= bounds[0] && value <= bounds[1];

// Count actual measurements. A burst, stale chart or a missed stretch cannot
// establish a pattern. Include the overnight gap when comparing routine times.
function regular(rows, now, hours, maxGap) {
  return rows.length >= 4 && span(rows) >= hours && now - time(rows.at(-1)) <= maxGap * hour &&
    rows.every((row, i) => !i || time(row) > time(rows[i - 1]) && time(row) - time(rows[i - 1]) <= maxGap * hour);
}
function schedule(plan, patient) {
  if (plan?.frequency) return { gap: observationIntervals[plan.frequency] / 60 };
  const times = (plan?.times || patient.observationTimes || []).map(({ time }) => Number(time.slice(0, 2)) + Number(time.slice(3)) / 60).sort((a, b) => a - b);
  return { count: times.length, gap: times.length ? Math.max(...times.map((at, i) => (times[i + 1] ?? times[0] + 24) - at)) : null };
}

// NEWS2 alone has no diastolic component and a broad systolic zero band.
// Check every reading, including individual measurements between rounds.
function stableVitals(sets, targets) {
  const limits = {
    systolic: [111, 139, 15], diastolic: [60, 89, 10], heartRate: [51, 90, 15],
    respiratoryRate: [12, 20, 4], spo2: [96, 100, 3], temperature: [36.1, 37.5, 0.8],
  };
  if (sets.some(({ values: v }) => v.oxygen || v.oxygenFlow || v.consciousness && v.consciousness !== 'A' ||
      v.rhythm && v.rhythm !== 'regular' || v.bpSource === 'arterial' || (v.systolic === undefined) !== (v.diastolic === undefined))) return false;
  return Object.entries(limits).every(([id, bounds]) => {
    const values = sets.map(row => row.values[id]).filter(value => value !== undefined);
    return values.every(value => inRange(value, bounds) && (!targets[id] || inRange(value, targets[id]))) &&
      spread(values) <= bounds[2] + 1e-6;
  });
}

function adjunctReviews(rows, targets, meds, intervention, nextOrder, weight, now) {
  const reviews = [];
  const rules = [
    { kind: 'pain', id: 'pain-check', maxSpread: 1, intervalLimit: 4, minHours: 20 },
    { kind: 'capillaryGlucose', id: 'cbg', maxSpread: 1.5, intervalLimit: 4, minHours: 20 },
    { kind: 'weight', maxSpread: 0.5, intervalLimit: 12, minHours: 36 },
  ];
  for (const { kind, id, maxSpread, intervalLimit, minHours } of rules) {
    if (kind === 'weight' && !weight) continue;
    if (kind === 'capillaryGlucose' && meds.some(row => /insulin/i.test(row.drugId + ' ' + row.name))) continue;
    const problem = id && intervention(id), order = !id && nextOrder(kind);
    const planned = problem?.interventions.find(item => item.id === id);
    const interval = planned?.everyHours ?? order?.repeat?.everyHours;
    if (interval > intervalLimit || order && (!interval || order.priority !== 'Routine' || Date.parse(order.plannedAt) < now)) continue;
    const readings = rows.filter(row => row.values[kind] !== undefined);
    const values = readings.map(row => row.values[kind]);
    if (!regular(readings, now, minHours, (interval || intervalLimit) + 0.5) || spread(values) > maxSpread ||
        values.some(value => !inRange(value, id ? targets[kind] : [1, 400]))) continue;
    if (problem && Date.parse(planned.from || problem.startedAt) > time(readings[0])) continue;
    reviews.push({ kind, interval, count: readings.length, hours: Math.round(span(readings)), values: range(values), problemId: problem?.id, orderId: order?.id });
  }
  return reviews;
}

function repeatReviews(record, state, own, recent, results, now) {
  const orders = (state.orders || []).filter(own);
  if (!orders.some(order => order.seriesId)) return [];
  const { remaining } = patientLabWorkflow(record, { orders, staffUpdates: state.staffUpdates || [] });
  const reviews = [];
  for (const [seriesId, pending] of remaining) {
    const next = pending[0], ids = orderTestIds(next);
    if (!ids.length || pending.some(row => row.priority === 'urgent' || row.urgentTestIds?.length) || !(Date.parse(next.scheduledAt) > now)) continue;
    if (pending.some(row => orderTestIds(row).length !== ids.length || orderTestIds(row).some(id => !ids.includes(id)))) continue;
    const series = new Set(orders.filter(order => order.seriesId === seriesId && order.status !== 'cancelled').map(order => order.id));
    const samples = results.filter(row => series.has(row.orderId) && recent(row)).sort(byTime);
    if (new Set(samples.map(row => row.orderId)).size < 3 || new Set(samples.map(time)).size !== samples.length ||
        span(samples) < 12 || now - time(samples.at(-1)) > 24 * hour) continue;
    // Review a collection only when the entire panel qualifies, using the
    // reference interval saved with each result, including amendments.
    if (!ids.every(id => {
      const values = samples.map(row => row.values?.[id]);
      return samples.every((row, i) => !row.censored?.[id] && inRange(values[i], resultReference(id, row))) &&
        spread(values) <= Math.abs(values[0]) * 0.1;
    })) continue;
    reviews.push({ kind: 'lab', label: next.label, orderId: next.id, count: samples.length, pending: pending.length, next: next.scheduledAt });
  }
  return reviews;
}

export function monitoringReviews(record, state, at = getDemoNow()) {
  const { currentUser: user, encounterId } = state;
  if (!record || record.restricted || state.role !== 'clinician' || !canNurse(user) || !allows(user, 'recordVitals') ||
      fieldAccessLevel(user, 'observationTimes') === 'none' || record.patient.id !== state.patientId) return [];
  const patient = record.patient, stay = activeEncounter(record, 'Inpatient');
  const adult = ageMonths(patient, at) >= 18 * 12;
  if (!stay || stay.id !== encounterId || !adult || patient.location?.setting !== 'Inpatient' ||
      patient.careProfile === 'Intensive care' || patient.location.ward === 'ICU' || obstetricChart(record)) return [];
  const plan = activeObservationPlan(record, at);
  if (plan?.frequency === 'Continuous') return [];
  const now = Date.parse(at);
  const live = row => row.status !== 'Entered in error' && (row.encounterId ?? 'current') === encounterId &&
    (row.patientId === undefined || row.patientId === patient.id);
  const own = row => live(row) && row.patientId === patient.id;
  const transfers = (record.events || []).filter(row => live(row) && row.type === 'encounter' && row.label === 'Transferred' && time(row) <= now);
  const start = Math.max(Date.parse(stay.start), plan?.at ? Date.parse(plan.at) : -Infinity, ...transfers.map(time));
  const recent = row => time(row) >= Math.max(start, now - 48 * hour) && time(row) <= now;
  const rows = (record.vitals || []).filter(row => live(row) && recent(row) && row.values).sort(byTime);
  const sets = rows.filter(row => hasVitalSigns(row.values));
  const scored = sets.filter(row => news2(row.values, patient, row.time));
  const latest = scored.at(-1);
  if (!latest || now - time(latest) > 12 * hour) return [];
  const news = news2(latest.values, patient, latest.time), { gap, count } = schedule(plan, patient);
  const urgent = news.score >= 5 || Object.values(news.parts).includes(3);
  const maxHours = urgent ? 1 : news.score ? 6 : 12;
  if (gap && (gap > maxHours || news.score >= 7)) {
    return [{ kind: 'gap', gap, score: news.score, response: news.response, time: latest.time, notify: urgent && latest.id }];
  }

  const entries = (state.nursing?.entries || []).filter(own);
  const problems = entries.filter(row => row.kind === 'problem' && row.status === 'Active');
  const intervention = id => problems.find(row => row.interventions.some(item => item.id === id));
  const signs = targetVitalSigns(state.nursing?.config, patient.observationTargets, patient);
  const targets = Object.fromEntries(signs.map(sign => [sign.id, sign.normal]));
  const results = (state.labResults || []).filter(row => own(row) && releasedStatuses.includes(row.status) && time(row) <= now);
  const creatinine = (record.observations || []).filter(row => live(row) && row.testId === 'creatinine' && time(row) <= now);
  const fluids = entries.filter(row => row.kind === 'fluid' && row.direction === 'out' && recent(row));
  const meds = (record.medications || []).filter(row => row.status === 'Active');
  // Safety context takes precedence over a quiet trend in a single channel.
  if (plan?.frequency || !regular(scored, now, 12, Math.min(gap || 12, 12) + 0.5) ||
      scored.some(row => news2(row.values, patient, row.time).score !== 0) ||
      entries.some(row => row.kind === 'escalation' && recent({ time: row.calledAt })) ||
      intervention('neuro-obs') || suggestUrineMonitoring(record) || meds.some(row => row.drugId === 'magnesium-sulfate') ||
      (record.specialties || []).some(row => row.status === 'Active' && ['respiratorySupport', 'kidneyReplacement', 'dialysisPlan', 'postnatal'].includes(row.kind)) ||
      results.some(row => recent(row) && isCritical(row)) ||
      creatinine.some(row => recent(row) && akiAlert(creatinine, row.value, row.time, state.settings)) ||
      fluids.some(row => ['Not passed urine', 'Ultrafiltration (CRRT or haemodialysis)'].includes(row.route))) return [];

  if (!stableVitals(sets, targets) ||
      rows.some(({ values }) => ['pain', 'capillaryGlucose'].some(id => values[id] !== undefined && targets[id] && !inRange(values[id], targets[id])))) return [];
  const reviews = [];
  const bp = sets.filter(row => row.values.systolic !== undefined);
  const extras = bp.filter(row => !row.round && Object.keys(row.values).every(id => ['systolic', 'diastolic', 'bpSource'].includes(id)));
  const full = count > 2 && span(scored) >= 36;
  if (full || regular(extras, now, 36, 12.5)) {
    reviews.push({ kind: full ? 'rounds' : 'bp', count: full ? count : extras.length, sets: scored.length,
      systolic: range(bp.map(row => row.values.systolic)), diastolic: range(bp.map(row => row.values.diastolic)),
      hours: Math.round(span(full ? scored : extras)), interval: count >= 12 ? 4 : count >= 6 ? 6 : 12 });
  }

  const orders = (state.serviceOrders || []).filter(row => own(row) && !closedServiceStatuses.includes(row.status) && row.status !== 'Awaiting approval');
  const nextOrder = kind => orders.filter(row => monitoringKind(row.serviceId) === kind).sort((a, b) => Date.parse(a.plannedAt) - Date.parse(b.plannedAt))[0];
  const monitoring = entries.filter(row => row.kind === 'urineMonitoring' && time(row) <= now);
  const hourly = urinePlan(record, monitoring);
  const since = Math.max(start, now - 12 * hour, monitoring.length ? time(monitoring.at(-1)) : -Infinity);
  const urine = hourly ? urineHours(record, entries, new Date(since).toISOString(), at)
    : fluids.filter(row => ['Urine', 'Catheter urine'].includes(row.route) && time(row) >= since).sort(byTime);
  const weight = fieldAccessLevel(user, 'weightKg') !== 'none' && patient.weightKg;
  if (hourly && urine.some(row => row.warning || row.volume < row.threshold)) return [];
  if (Number.isFinite(weight) && weight > 0 && regular(urine, now, 7, 1.25) && urine.every(row => row.route === urine[0].route)) {
    // Without a formal plan, the first volume has no known start. Estimate
    // subsequent rates from elapsed time and label them as entries in the UI.
    const rates = hourly ? urine.map(row => row.volume) : urine.slice(1).map((row, i) => row.volume * hour / (time(row) - time(urine[i])));
    if (rates.some(rate => rate < urineThreshold(record, at))) return [];
    const order = nextOrder('urine');
    if (rates.every(rate => rate <= 2 * weight) && spread(rates) <= Math.min(...rates) * 0.3 &&
        urine.slice(1).every((row, i) => time(row) - time(urine[i]) >= 0.75 * hour) &&
        (!order || order.priority === 'Routine' && order.repeat?.everyHours === 1 && Date.parse(order.plannedAt) >= now)) {
      reviews.push({ kind: 'urine', hourly: Boolean(hourly), count: urine.length, values: range(urine.map(row => row.volume)), orderId: order?.id });
    }
  }

  return [...reviews, ...adjunctReviews(rows, targets, meds, intervention, nextOrder, weight, now),
    ...repeatReviews(record, state, own, recent, results, now)];
}
