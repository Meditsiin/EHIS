// Deterioration rules: the NEWS2 trigger, the KDIGO creatinine rise (acute kidney injury) and the sepsis screen.
// The server applies them when observations or results are saved (work items, stored warnings); the chart banner reads
// them too. Thresholds are organisation settings (ehr/settings.js, group "Deterioration alerts").
import { earlyWarningScore, getDemoNow } from './model.js';
import { defaultSettings } from './settings.js';
import { activeEncounter } from './adt.js';

const hour = 36e5;
const byTime = (a, b) => Date.parse(a.time) - Date.parse(b.time);
const live = item => item.status !== 'Entered in error';

// A complete set at or above the trigger, or with any single parameter scoring 3; null otherwise.
export function news2Alert(values, settings = defaultSettings, patient = null, at) {
  const score = earlyWarningScore(values, patient, at);
  if (score?.name === 'Bedside PEWS') return score.risk === 'High' ? score : null;
  return score && (score.score >= settings.news2Trigger || Object.values(score.parts).includes(3)) ? score : null;
}

// KDIGO: a rise of at least akiRise µmol/L over a value of the previous 48 hours, or at least akiRatio times the lowest
// value of the previous 7 days. observations: the patient's earlier results ({ testId, value, time }).
export function akiAlert(observations, value, time, settings = defaultSettings) {
  const at = Date.parse(time);
  const earlier = observations.filter(item => item.testId === 'creatinine' && typeof item.value === 'number' && Date.parse(item.time) < at && at - Date.parse(item.time) <= 168 * hour);
  if (typeof value !== 'number' || !earlier.length) return null;
  const lowest = Math.min(...earlier.map(item => item.value));
  const recent = earlier.filter(item => at - Date.parse(item.time) <= 48 * hour).map(item => item.value);
  const rise = recent.length ? value - Math.min(...recent) : 0;
  if (rise < settings.akiRise && value < settings.akiRatio * lowest) return null;
  return { value, lowest, rise: Math.round(rise * 10) / 10, ratio: Math.round(value / lowest * 10) / 10 };
}

// Latest complete observation set of the last 24 hours with its NEWS2.
export function latestScoredVitals(record, now = getDemoNow()) {
  const set = (record.vitals || []).filter(item => live(item) && earlyWarningScore(item.values, record.patient, item.time) && Date.parse(now) - Date.parse(item.time) <= 24 * hour).toSorted(byTime).at(-1);
  return set ? { set, news: earlyWarningScore(set.values, record.patient, set.time) } : null;
}

// X19: alerting sets of the last 24 hours entered late, after a newer set was already charted: they never became the
// latest set, so the banner asks about them separately.
export function lateAlertSets(record, settings = defaultSettings, now = getDemoNow()) {
  const sets = (record.vitals || []).filter(item => live(item) && Date.parse(now) - Date.parse(item.time) <= 24 * hour);
  return sets.filter(set => set.recordedAt && news2Alert(set.values, settings, record.patient, set.time) && sets.some(other => Date.parse(other.time) > Date.parse(set.time) && Date.parse(other.recordedAt || other.time) < Date.parse(set.recordedAt)));
}

// qSOFA items answered from an observation set (the score definition in ehr/scores.js uses the same ids).
export const qsofaFromVitals = values => ({ rr: values.respiratoryRate >= 22, mentation: values.consciousness !== 'A', sbp: values.systolic <= 100 });

// F139: the owner of a deterioration alert (the responsible clinician of the stay) and who acknowledged it: the reviewer of the
// medical response after escalation, or a doctor who completed the alert's work item. entries: nursing entries; people: staff.
export function alertOwnership(record, vitalsId, { entries = [], tasks = [], people = [], alert = '' } = {}) {
  const encounter = activeEncounter({ encounters: record.encounters || [] });
  const review = entries.filter(item => item.kind === 'escalation' && item.vitalsId === vitalsId && live(item)).flatMap(item => item.responses || []).at(-1);
  // An explicit acknowledgement (alertAck, with an optional comment) is the latest word on who took the alert on.
  const ack = entries.filter(item => item.kind === 'alertAck' && item.vitalsId === vitalsId && (!alert || item.alert === alert) && live(item)).at(-1);
  const doctor = tasks.filter(task => task.kind === 'deterioration' && task.vitalsId === vitalsId && task.status === 'done').map(task => people.find(person => person.id === task.assignedTo)).find(person => ['doctor', 'resident'].includes(person?.role));
  // The current stay's responsible doctor; in the emergency department, the doctor who took the visit (R1, D12).
  const edDoctor = encounter?.type === 'Emergency' ? (record.emergency || []).find(visit => visit.encounterId === encounter.id)?.doctor : null;
  return { owner: edDoctor || encounter?.responsible || record.patient?.clinician || '', acknowledgedBy: ack?.by || review?.reviewer || doctor?.name || '', ...(ack?.comment ? { comment: ack.comment } : {}) };
}

// Infection codes that make a sepsis screen relevant (ICD-10 prefixes).
const infectionCodes = /^(A[0-9]|B[0-9]|J1[2-8]|J20|J22|J44\.0|K35|K57\.[2-9]|K65|K80\.[03]|K81|K83\.0|L0[0-8]|M00|N10|N30|N39\.0|T81\.4)/;

// Sepsis screen: NEWS2 alert or qSOFA ≥ 2 together with a suspected infection (coded diagnosis) or a raised CRP or
// lactate of the last 48 hours. Returns the proposed qSOFA answers and the findings, or null.
export function sepsisScreen(record, settings = defaultSettings, now = getDemoNow()) {
  const latest = latestScoredVitals(record, now);
  if (!latest || latest.news.name !== 'NEWS2') return null;
  const qsofa = qsofaFromVitals(latest.set.values), qsofaScore = Object.values(qsofa).filter(Boolean).length;
  if (!news2Alert(latest.set.values, settings) && qsofaScore < 2) return null;
  const result = testId => (record.observations || []).filter(item => item.testId === testId && Date.parse(now) - Date.parse(item.time) <= 48 * hour && Date.parse(item.time) <= Date.parse(now)).toSorted(byTime).at(-1);
  const crp = result('crp'), lactate = result('lactate');
  const infection = (record.diagnoses || []).find(item => item.status !== 'Resolved' && item.status !== 'Entered in error' && infectionCodes.test(item.code || ''));
  const findings = [
    infection && { kind: 'diagnosis', code: infection.code },
    crp?.value >= settings.sepsisCrp && { kind: 'crp', value: crp.value, ...(crp.decimals ? { decimals: crp.decimals } : {}) },
    lactate?.value >= settings.sepsisLactate && { kind: 'lactate', value: lactate.value, ...(lactate.decimals ? { decimals: lactate.decimals } : {}) },
  ].filter(Boolean);
  return findings.length ? { vitalsId: latest.set.id, time: latest.set.time, news2: latest.news.score, qsofa, qsofaScore, findings } : null;
}
