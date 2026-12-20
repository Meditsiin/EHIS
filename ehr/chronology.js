import { encounterRows } from './adt.js';

// Derived rows retain their source ids and recorded timestamps; they never create clinical records.
export const chronologyCategories = [['all', 'All'], ['notes', 'Notes'], ['orders', 'Orders'], ['results', 'Results'], ['procedures', 'Procedures'], ['medications', 'Medications'], ['encounters', 'Visits and transfers']];
// The time that matters for open work: the planned one, else the requested date, else when it was ordered. An order for "now" has
// no later plan. Only work nobody has started is overdue: a specimen already taken or a study under way is not.
export function pendingTime(event, now) {
  if (event.status !== 'Ordered') return { time: event.plannedAt || event.time, label: '', overdue: false };
  const ordered = event.orderedAt || event.time, planned = Date.parse(event.plannedAt);
  if (planned > Date.parse(ordered)) return { time: event.plannedAt, label: '', overdue: planned < now };
  return event.desiredAt ? { time: event.desiredAt, label: 'requested for {time}', overdue: false } : { time: ordered, label: 'ordered {time}', overdue: false };
}
const recorded = value => Boolean(value && Number.isFinite(Date.parse(value)));
function categoryOf(event) {
  if (event.category) return event.category;
  if (['laboratory', 'imaging'].includes(event.type)) {
    if (event.orderId || event.imagingOrderId) return 'orders';
    return event.resultId || event.reportId || event.observationIds?.length ? 'results' : 'orders';
  }
  return { note: 'notes', medication: 'medications', procedure: 'procedures', encounter: 'encounters', transfer: 'encounters' }[event.type] || 'other';
}
export function chronologySpecialty(record, event) {
  const encounter = record.encounters?.find(item => item.id === event.encounterId);
  return [event.specialty, encounter?.specialty, encounter?.location].find(value => typeof value === 'string' && value.trim()) || '';
}
export function chronologyEvents(record, events, labResults = []) {
  const rows = new Map(events.filter(event => !event.patientId || event.patientId === record.patient.id).map(event => [event.id, { ...event }]));
  const add = row => { if (!rows.has(row.id) && recorded(row.time)) rows.set(row.id, { patientId: record.patient.id, ...row }); };
  for (const note of record.notes || []) {
    if ([...rows.values()].some(event => event.noteId === note.id)) continue;
    add({ id: `note-${note.id}`, encounterId: note.encounterId, time: note.eventTime || note.time, type: 'note', noteId: note.id, noteKind: note.kind, label: note.title, detail: note.author, status: note.status || 'Recorded' });
  }
  const represented = new Set([...rows.values()].flatMap(event => event.observationIds || []));
  for (const result of labResults.filter(row => row.patientId === record.patient.id && ['Released', 'Amended'].includes(row.status))) {
    if ([...rows.values()].some(event => event.chronologyResultId === result.id)) continue;
    const observations = (record.observations || []).filter(item => item.resultId === result.id);
    for (const observation of observations) represented.add(observation.id);
    // SIM14 4N12: an ordered test shows its released result in its own entry, filed under results, instead of a second entry.
    const ordered = result.orderId && [...rows.values()].find(event => event.orderId === result.orderId);
    if (ordered) { ordered.category = 'results'; continue; }
    add({ id: `released-result-${result.id}`, encounterId: result.encounterId, time: result.amendments?.at(-1)?.at || result.releasedAt || result.time, type: 'laboratory', category: 'results', chronologyResultId: result.id, resultId: result.id, observationIds: observations.map(item => item.id), label: result.label || 'Laboratory results', detail: result.releasedBy || '', status: result.status });
  }
  const samples = Map.groupBy((record.observations || []).filter(item => !represented.has(item.id) && !['Entered', 'Draft', 'Cancelled', 'Entered in error'].includes(item.status)), item => `${item.encounterId}|${item.time}`);
  for (const [sample, observations] of samples) add({ id: `recorded-results-${sample}`, encounterId: observations[0].encounterId, time: observations[0].time, type: 'laboratory', category: 'results', observationIds: observations.map(item => item.id), label: 'Laboratory results', detail: 'Recorded laboratory values', status: 'Recorded' });
  for (const report of record.imaging || []) {
    if (!['Final', 'Released', 'Amended'].includes(report.status)) continue;
    // SIM17: like labs, an imaging order shows its signed report in its own entry, filed under results.
    const ordered = [...rows.values()].find(event => event.reportId === report.id);
    if (ordered) { if (ordered.imagingOrderId) ordered.category = 'results'; continue; }
    add({ id: `imaging-report-${report.id}`, encounterId: report.encounterId, time: report.time, type: 'imaging', category: 'results', reportId: report.id, label: report.title, detail: report.author || '', status: report.status });
  }
  for (const transition of record.careTransitions || []) {
    if (transition.patientId !== record.patient.id || !['Transfer', 'Level change', 'Aftercare'].includes(transition.kind)) continue;
    for (const [phase, status] of [['requested', 'Requested'], ['accepted', 'Accepted'], ['completed', 'Completed'], ['cancelled', 'Cancelled']]) {
      const source = transition[phase];
      if (!source?.at) continue;
      add({ id: `transition-${transition.id}-${phase}`, encounterId: transition.encounterId, time: source.at, type: 'transfer', transitionId: transition.id, transitionPhase: phase, label: transition.kind, detail: [transition.targetWard, source.by].filter(Boolean).join(' · '), status });
    }
  }
  return [...rows.values()].map(event => ({ ...event, category: categoryOf(event), specialty: chronologySpecialty(record, event) })).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time) || a.id.localeCompare(b.id));
}
export function filterChronology(events, { encounterId = 'all', category = 'all', oldestFirst = false } = {}) {
  return encounterRows(events, encounterId).filter(event => category === 'all' || event.category === category).toSorted((a, b) => (oldestFirst ? 1 : -1) * (Date.parse(a.time) - Date.parse(b.time)) || a.id.localeCompare(b.id));
}
