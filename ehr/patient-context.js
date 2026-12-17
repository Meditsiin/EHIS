import { getDemoNow, vitalSummary, vitalSigns, latestMeasuredWeight, earlyWarningScore, hasVitalSigns } from './model.js';
import { encounterRows } from './adt.js';
import { careTeamFor } from './care-teams.js';
import { realAllergies, treatmentLimits, caseDetails } from './patient-case.js';
import { renalFunction } from './medication-chart.js';
import { predialysisHint } from './nephrology.js';
import { fieldAccessLevel } from './permissions.js';
import { h, r, icon } from './views.js';
import { t, localeTag, recordText } from './i18n.js';

// The header follows the selected encounter; patient-wide safety alerts remain current.
export function patientContext(record, { encounterId = 'all', teams = [], assignments = [], user, now = getDemoNow() } = {}) {
  if (!record || record.restricted) return null;
  const encounter = record.encounters.find(item => item.id === encounterId);
  const current = encounterId === 'all' || encounter?.status === 'Active' || encounter?.status === 'Scheduled';
  const team = current ? careTeamFor(record.patient.id, { teams, assignments }) : [];
  const clinicians = encounter?.responsible ? [encounter.responsible] : team.filter(person => ['doctor', 'resident'].includes(person.role)).map(person => person.name);
  const nurses = team.filter(person => person.role === 'nurse').map(person => person.name);
  const vital = encounterRows(record.vitals || [], encounterId).filter(item => item.status !== 'Entered in error' && hasVitalSigns(item.values) && Number.isFinite(Date.parse(item.time)) && Date.parse(item.time) <= Date.parse(now)).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
  const values = { ...vital?.values };
  if (user && fieldAccessLevel(user, 'weightKg') === 'none') delete values.weight;
  return {
    encounter, clinicians: [...new Set(clinicians)], nurses: [...new Set(nurses)], current,
    allergies: user && fieldAccessLevel(user, 'allergies') === 'none' ? [] : realAllergies(record.patient),
    limits: treatmentLimits(record.patient), vital: vital && Object.keys(values).length ? { ...vital, values } : null,
  };
}

export const newsClass = news => news.name === 'Bedside PEWS' ? (news.risk === 'High' ? 'amber news-high' : 'teal') : news.score >= 5 ? 'amber news-high' : news.risk === 'Low' ? 'teal' : 'amber';

export function renderHeaderVitals(record, options = {}) {
  const vital = patientContext(record, options)?.vital;
  const { weight, ...values } = vital?.values || {};
  const summary = vital && vitalSummary(values);
  if (!summary) return '';
  const news = earlyWarningScore(values, record.patient, vital.time);
  const measuredAt = new Intl.DateTimeFormat(localeTag(), { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(vital.time));
  return `<span class="header-patient-vitals" title="${h(t('Latest observations'))} · ${h(options.stamp ? options.stamp(vital.time) : vital.time)}">${news ? `<span class="badge ${newsClass(news)}" title="${h(t(news.risk))} · ${h(t(news.response))}">${news.name} ${news.score}</span>` : ''}<span>${h(summary)}</span><time datetime="${h(vital.time)}">${h(measuredAt)}</time></span>`;
}

// Without a measured weight, a dialysis patient's target (dry) weight from the kidney replacement record (D9).
const dryWeight = (record, range) => { const item = (record.specialties || []).findLast(entry => ['kidneyReplacement', 'dialysisPlan'].includes(entry.kind) && entry.status === 'Active' && Number.isFinite(entry.values?.dryWeight)); return item && item.values.dryWeight >= range.min && item.values.dryWeight <= range.max ? { value: item.values.dryWeight, time: null, source: 'Dry weight (kidney replacement therapy)' } : null; };
// A newborn without a later weighing shows the birth weight from the newborn record.
const birthMeasure = (record, key, divisor = 1) => { const birth = (record.specialties || []).find(item => item.kind === 'newborn')?.birth; return birth?.[key] ? { value: birth[key] / divisor, time: birth.birthTime || null, source: 'Newborn record' } : null; };
export function headerMeasurements(record, { user, now = getDemoNow() } = {}) {
  if (!record || record.restricted) return null;
  const past = item => item.status !== 'Entered in error' && Number.isFinite(Date.parse(item.time)) && Date.parse(item.time) <= Date.parse(now);
  const valid = (value, range) => Number.isFinite(value) && value >= range.min && value <= range.max;
  const weightRange = vitalSigns.find(sign => sign.id === 'weight');
  const latestWeight = latestMeasuredWeight(record, now);
  const weight = user && fieldAccessLevel(user, 'weightKg') === 'none' ? null : latestWeight
    ? { value: latestWeight.values.weight, time: latestWeight.time, source: 'Latest observations', by: latestWeight.by || '' }
    : valid(record.patient.weightKg, weightRange) ? { value: record.patient.weightKg, time: null, source: 'Patient details' } : dryWeight(record, weightRange) || birthMeasure(record, 'weightG', 1000);
  const height = valid(record.patient.heightCm, caseDetails.heightCm.number) ? { value: record.patient.heightCm, time: null, source: 'Patient details' } : birthMeasure(record, 'lengthCm');
  const canCalculate = Number.isFinite(record.patient.age) && record.patient.age >= 18 && ['Female', 'Male'].includes(record.patient.sex);
  const observations = (record.observations || []).filter(item => past(item) && Number.isFinite(item.value) && (item.testId === 'egfr' && item.value >= 0 || item.testId === 'creatinine' && item.value > 0 && canCalculate));
  const renal = renalFunction({ ...record, observations });
  if (renal && Number.isFinite(renal.egfr) && renal.egfr >= 0) {
    const observation = observations.findLast(item => item.time === renal.time && item.testId === (renal.calculated ? 'creatinine' : 'egfr'));
    renal.source = observation?.source || (renal.calculated ? 'CKD-EPI 2021' : 'eGFR');
    // Drug-dosing bands, not CKD staging: most renal dose cut-offs in SmPCs fall at 60, 30 and 15 mL/min.
    renal.tone = renal.egfr >= 60 ? 'green' : renal.egfr >= 30 ? 'yellow' : renal.egfr >= 15 ? 'orange' : 'red';
  }
  return { weight, height, renal: renal && Number.isFinite(renal.egfr) && renal.egfr >= 0 ? renal : null };
}

export function renderHeaderMeasurements(record, options = {}) {
  const facts = headerMeasurements(record, options);
  if (!facts) return '';
  const number = value => new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 2, useGrouping: false }).format(value);
  const stamp = options.stamp || (value => new Intl.DateTimeFormat(localeTag(), { timeZone: 'Europe/Tallinn', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)));
  const physical = (key, label, unit) => {
    const measurement = facts[key];
    if (key === 'weight' && record.patient.age < 1) unit = 'g'; // an infant's weight reads in grams
    // Doses depend on the weight, so only a missing weight is pointed out.
    if (!measurement) return key === 'height' || options.user && fieldAccessLevel(options.user, 'weightKg') === 'none' ? '' : `<span class="header-patient-measurement" aria-label="${h(t(label) + ': ' + t('Not recorded'))}" title="${h(t(label) + ': ' + t('Not recorded'))}">— ${unit}</span>`;
    const text = `${number(unit === 'g' ? Math.round(measurement.value * 1000) : measurement.value)} ${unit}`, title = `${t(label)}: ${text} · ${t(measurement.source)}${measurement.time ? ' · ' + stamp(measurement.time) : ''}${measurement.by ? ' · ' + measurement.by : ''}`;
    return `<span class="header-patient-measurement" title="${h(title)}" aria-label="${h(title)}">${h(text)}</span>`;
  };
  const renal = facts.renal;
  const title = renal ? t(renal.calculated ? 'eGFR {egfr} mL/min/1.73 m², calculated from creatinine {creatinine} µmol/L (CKD-EPI 2021) · {time}' : 'eGFR {egfr} mL/min/1.73 m² · {time}', { egfr: number(renal.egfr), creatinine: renal.creatinine === null ? '' : number(renal.creatinine), time: stamp(renal.time) }) + ' · ' + recordText(renal.source) : t('No eGFR or creatinine result recorded.');
  // The predialysis suggestion rides on the kidney pill (a dot, the title, and a link to Nephrology) instead of a separate badge.
  const hint = predialysisHint(record, options.now);
  const label = hint ? `${title} · ${t('Last laboratory eGFR {value} on {date}. Consider the predialysis programme.', { value: number(hint.value), date: stamp(hint.time) })}` : title;
  const [tag, attributes] = hint ? ['button', 'type="button" data-spc-hub="nephrology"'] : ['span', 'role="img"'];
  return `<span class="header-patient-measurements">${physical('weight', 'Weight', 'kg')}${physical('height', 'Height', 'cm')}<${tag} class="header-patient-renal renal-${renal?.tone || 'unknown'}" ${attributes} title="${h(label)}" aria-label="${h(label)}">${icon('kidney', 'header-renal-icon renal-' + (renal?.tone || 'unknown'))}<span class="header-renal-value">${renal ? h(number(renal.egfr)) : '—'}</span>${hint ? '<span class="header-renal-hint" aria-hidden="true"></span>' : ''}</${tag}></span>`;
}

export function renderPatientContext(record, options = {}) {
  const context = patientContext(record, options);
  if (!context) return '';
  const { encounter, clinicians, nurses, current, allergies, limits, vital } = context;
  const stamp = options.stamp || (value => value);
  const labels = [limits?.dnr ? 'DNR' : '', ...(limits?.limitations || []).map(item => item === 'No intubation' ? 'DNI · ' + t(item) : t(item))].filter(Boolean);
  return `<div class="clinical-patient-context" data-patient-context-details="${h(record.patient.id)}"><div class="clinical-context-team"><span><strong>${h(t('Encounter'))}:</strong> ${encounter ? r(encounter.label) : h(t('All encounters'))}</span>${clinicians.length ? `<span><strong>${h(t(current ? 'Care doctor' : 'Recorded doctor'))}:</strong> ${clinicians.map(h).join(', ')}</span>` : ''}${nurses.length ? `<span><strong>${h(t('Assigned nurses'))}:</strong> ${nurses.map(h).join(', ')}</span>` : ''}</div>${allergies.length || labels.length ? `<div class="clinical-context-safety">${allergies.length ? `<span class="clinical-safety-allergy"><strong>${h(t('Allergies'))}:</strong> ${allergies.map(r).join('; ')}</span>` : ''}${labels.length ? `<span class="clinical-safety-limits"><strong>${h(labels.join(' · '))}</strong>${limits.decidedAt ? ` <span class="small">${h(t('Decision'))}: ${h(stamp(limits.decidedAt))}${limits.decidedBy ? ` · ${h(limits.decidedBy)}` : ''}</span>` : ''}</span>` : ''}</div>` : ''}<div class="clinical-context-vitals"><strong>${h(t('Latest observations'))}:</strong> ${vital ? `<span>${h(vitalSummary(vital.values))}</span><time datetime="${h(vital.time)}">${h(stamp(vital.time))}</time>${vital.by ? `<span>${h(t('Measured by'))}: ${h(vital.by)}</span>` : ''}` : `<span class="muted">${h(t('No observations recorded for this encounter.'))}</span>`}</div></div>`;
}
