import { t, recordText } from './i18n.js';
import { h, icon, decimalText, addButton } from './views.js';
import { allows, fieldAccessLevel } from './permissions.js';
import { monitoringReviews } from './monitoring-review.js';

const band = ([low, high]) => low === high ? decimalText(low) : [low, high].map(decimalText).join('–');
const labels = {
  gap: 'Observation schedule', rounds: 'Vital signs', bp: 'Blood pressure', urine: 'Urine output monitoring',
  pain: 'Pain', capillaryGlucose: 'Capillary glucose', weight: 'Weight',
};
const label = row => row.kind === 'lab' ? recordText(row.label) : t(labels[row.kind]);

function description(row, stamp) {
  const { kind, count, hours } = row;
  if (kind === 'gap') return [t('Longest planned gap {gap} h · NEWS2 {score} at {time}', { gap: decimalText(row.gap), score: row.score, time: stamp(row.time) }), t(row.response)];
  if (kind === 'rounds' || kind === 'bp') {
    const bp = t('BP {systolic}/{diastolic} mmHg', { systolic: band(row.systolic), diastolic: band(row.diastolic) });
    return kind === 'rounds' ? [
      t('{count} rounds per day · NEWS2 0 across {sets} sets in {hours} h', { count, sets: row.sets, hours }) + ' · ' + bp,
      t('Consider spacing routine rounds to every {hours} h after clinical review.', { hours: row.interval }),
    ] : [
      t('{count} extra BP readings in {hours} h', { count, hours }) + ' · ' + bp,
      t('Review whether one extra BP check a day would suffice. Keep scheduled vital signs.'),
    ];
  }
  if (kind === 'urine') return [
    row.hourly ? t('{count} complete hours · {range} mL/h', { count, range: band(row.values) }) :
      t('{count} roughly hourly entries · {range} mL per entry', { count, range: band(row.values) }),
    t('Confirm collection periods and kidney status. If hourly totals are no longer needed, consider 4–6 hourly recording.'),
  ];
  if (kind === 'lab') return [
    t('{count} collections in range · {pending} pending · next {time}', { count, pending: row.pending, time: stamp(row.next) }),
    t('Review whether the remaining collections are still needed.'),
  ];
  const unit = { pain: '/10', capillaryGlucose: ' mmol/L', weight: ' kg' }[kind];
  const evidence = t('{count} readings in {hours} h', { count, hours }) + ' · ' + band(row.values) + unit;
  return [row.interval ? t('Planned every {hours} h', { hours: row.interval }) + ' · ' + evidence : evidence,
    kind === 'pain' ? t('Review whether pain checks can coincide with rounds. Reassess after pain relief.')
      : kind === 'weight' ? t('Review whether daily weighing meets the fluid management plan.')
      : t('Check meals and glucose-lowering therapy before considering fewer checks.')];
}

function action(row, { currentUser, patientId }) {
  if (row.notify) return `<button class="text-button" data-nu-oncall="${h(row.notify)}">${h(t('Notify doctor'))}</button>`;
  if (row.orderId) return `<button class="text-button" data-order-detail="${row.kind === 'lab' ? 'laboratory' : 'service'}|${h(row.orderId)}">${h(t('View order'))}</button>`;
  if (row.problemId) return `<button class="text-button" data-nu-plan="${h(row.problemId)}">${icon('edit')}${h(t('Change plan'))}</button>`;
  if (['gap', 'rounds'].includes(row.kind) && allows(currentUser, 'editPatient') && fieldAccessLevel(currentUser, 'observationTimes') === 'write') {
    return `<button class="text-button" data-pc-observation-times="${h(patientId)}">${icon('edit')}${h(t('Change routine times'))}</button>`;
  }
  const task = t('Review monitoring frequency for {item}', { item: label(row) });
  return addButton('New task', `data-pc-task-new data-pc-task-patient="${h(patientId)}" data-pc-task-label="${h(task)}"`);
}

export function monitoringReview(record, app, fluidsOnly = false) {
  const rows = monitoringReviews(record, app.state).filter(row => !fluidsOnly || row.kind === 'urine');
  if (!rows.length) return '';
  const items = rows.map(row => {
    const [evidence, suggestion] = description(row, app.stamp);
    return `<li data-review-kind="${row.kind}"><div><strong>${h(label(row))}</strong> · ${h(evidence)}<div>${h(suggestion)}</div></div>${action(row, app.state)}</li>`;
  }).join('');
  return `<details class="monitoring-review"><summary>${icon('chevronDown')}<strong>${h(t('Monitoring review'))}</strong><span>${rows.map(row => h(label(row))).join(' · ')}</span></summary>
    <ul>${items}</ul><p class="muted">${h(t('Demo suggestions only. Check the indication and local protocol before changing a plan.'))}</p></details>`;
}
