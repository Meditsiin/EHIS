const room = bed => bed.replace(/^bed\s*/i, '').split('-')[0];
const inpatient = place => place?.setting === 'Inpatient';
const sameBed = (a, b) => inpatient(a) && inpatient(b) && a.ward === b.ward && a.bed === b.bed;
const iso = time => new Date(time).toISOString();
const interval = ({ ward, bed, start, end }) => ({ ward, bed, from: iso(start), to: iso(end) });

// Review assigned beds only. A temporary trip away keeps the assignment.
// Include revisions after the review window: their before values describe earlier beds.
export function roomAssignmentReview(records, moves, patientId, from, to) {
  const lower = Date.parse(from), upper = Date.parse(to);
  const review = { segments: [], matches: [], incomplete: false };
  const index = records.find(record => record.patient.id === patientId);
  if (!index || !(lower < upper)) return { ...review, incomplete: true };

  const revisions = new Map();
  for (const move of moves.toSorted((a, b) => a.id - b.id)) {
    if (move.action === 'workspace.reset') revisions.delete(move.patientId);
    else if (move.entityType === 'location' && (inpatient(move.before) || inpatient(move.after)) && !sameBed(move.before, move.after)) {
      if (!revisions.has(move.patientId)) revisions.set(move.patientId, []);
      revisions.get(move.patientId).push({ ...move, effective: Date.parse(move.at ?? move.time) });
    }
  }

  function assignments({ patient, encounters }) {
    const result = [];
    const history = revisions.get(patient.id) || [];
    const stays = (encounters || []).filter(item => item.type === 'Inpatient' && ['Active', 'Completed'].includes(item.status)).map(item => ({
      start: Date.parse(item.typeChanges?.length ? item.typeChanges.at(-1).at : item.start),
      end: item.status === 'Active' ? Infinity : Date.parse(item.end),
      place: item.status === 'Active' ? patient.location : item.dischargeLocation,
      provider: item.providerId || 'central',
    }));
    if (inpatient(patient.location) && !stays.some(stay => stay.end === Infinity)) review.incomplete = true;
    if (history.some(move => !Number.isFinite(move.effective) ||
      (lower <= move.effective && move.effective < upper && !stays.some(stay => stay.start <= move.effective && move.effective <= stay.end)))) {
      review.incomplete = true;
      return result;
    }
    for (const stay of stays) {
      if (stay.end <= lower || stay.start >= upper) continue;
      if (!(stay.start <= stay.end) || stays.some(other => other !== stay && other.start < stay.end && other.end > stay.start)) {
        review.incomplete = true;
        continue;
      }
      const changes = history.filter(move => stay.start <= move.effective && move.effective <= stay.end);
      // When a revision coincides with discharge, the final bed must
      // corroborate it. Adjacent stays may share that exact timestamp.
      const last = changes.at(-1);
      if ((last?.effective === stay.end && !sameBed(last.after, stay.place)) ||
        changes.some((move, i) => i && move.effective < changes[i - 1].effective)) {
        review.incomplete = true;
        continue;
      }
      // Each revision closes the preceding assignment. In between two revisions
      // both ends must agree. Never carry the current bed across a discharge.
      let start = Math.max(lower, stay.start), previous;
      for (const change of [...changes, { effective: stay.end, before: stay.place }]) {
        const end = Math.min(upper, change.effective), place = change.before;
        if (start < end) {
          if (!inpatient(place) || !place.ward || typeof place.bed !== 'string' || !room(place.bed).trim() || (previous && !sameBed(previous.after, place))) {
            review.incomplete = true;
          } else {
            result.push({ provider: stay.provider, ward: place.ward, bed: place.bed, start, end });
          }
        }
        if (end === upper) break;
        previous = change;
        start = Math.max(lower, end);
      }
    }
    return result.sort((a, b) => a.start - b.start);
  }

  const source = assignments(index);
  review.segments = source.map(interval);
  if (!source.length) return { ...review, incomplete: true };
  for (const record of records) {
    if (record.patient.id === patientId) continue;
    for (const other of assignments(record)) {
      for (const segment of source) {
        if (segment.provider !== other.provider || segment.ward !== other.ward || room(segment.bed) !== room(other.bed)) continue;
        const start = Math.max(segment.start, other.start), end = Math.min(segment.end, other.end);
        if (start < end) review.matches.push({ patientId: record.patient.id, ...interval({ ...other, start, end }) });
      }
    }
  }
  review.matches.sort((a, b) => a.from.localeCompare(b.from));
  return review;
}

