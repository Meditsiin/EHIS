import { activeEncounter, getDemoNow } from './model.js';
import { workWaitingText } from './clinical-worklist.js';
import { triageLevel } from './emergency.js';
import { planFor } from './beds.js';
import { t, recordText } from './i18n.js';

// Called only for a readable ward identity and chart. A transfer starts a new
// wait, including a return to the same ward after an earlier placement.
export function bedWait(record, plans, isolated, now = getDemoNow()) {
  if (!record || record.restricted || record.wardRestricted) return {};
  const { patient } = record, stay = activeEncounter(record, 'Inpatient');
  const profile = planFor(record, plans)?.profile;
  const requirements = [...new Set([profile && recordText(profile), isolated && t('Isolation room'),
    patient.careProfile === 'Intensive care' && t('Intensive care')].filter(Boolean))];
  // A numbered bed absent from a custom layout has no known waiting start.
  if (patient.location.bed) return { requirements };
  // The fixed demo clock adds sequence milliseconds to saves. Include those
  // events in this minute and start the elapsed wait at zero.
  const endOfMinute = (Math.floor(Date.parse(now) / 60000) + 1) * 60000;
  const moves = (record.events || []).filter(event => event.type === 'encounter' && event.label === 'Transferred' &&
    event.encounterId === stay?.id && event.wardTo === patient.location.ward && Date.parse(event.time) < endOfMinute);
  const latest = moves.toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
  const start = latest?.time || stay?.typeChanges?.at(-1)?.at || stay?.start || patient.admission;
  const visit = stay && (record.emergency || []).find(item => item.transfer?.admissionId === stay.id &&
    !item.transfer.cancelledAt && item.transfer.ward === patient.location.ward && Date.parse(item.departedAt) < endOfMinute &&
    (!latest || Date.parse(latest.time) <= Date.parse(item.departedAt)));
  const level = triageLevel(visit?.triage);
  // Only urgent ED handovers take precedence. Other patients share one
  // chronological queue, including those admitted without ED triage.
  const priority = level && level.level <= 3 ? level.level : null;
  const since = visit?.departedAt || start, timestamp = Date.parse(since);
  const displayStart = timestamp > Date.parse(now) && timestamp < endOfMinute ? now : since;
  return { requirements, priority, triage: priority ? t('ED triage · {level}', { level: recordText(level.label) }) : '',
    since: timestamp, wait: displayStart ? workWaitingText(displayStart, now) : '' };
}
