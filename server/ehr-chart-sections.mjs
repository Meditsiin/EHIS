import { criticalLimits, isCritical, keyResultTests, releasedStatuses } from '../ehr/lab-results.js';
import { getDemoNow } from '../ehr/model.js';
import { stayPreview } from '../ehr/patient-list.js';

export const sections = ['notes', 'labs', 'imaging', 'visits'];
const notesOnOpen = 12;

// Keep the identity, clinical timing and responsibility of older encounters
// for access rules and history reconstruction, without their narratives.
export function summaryVisits(single) {
  return `SELECT patient_id, CASE WHEN NOT closed OR position <= 10 THEN data ELSE
    json_build_object('id',id,'patientId',patient_id,'deferred',true,'type',doc->'type',
      'status',doc->'status','start',doc->'start','end',doc->'end','providerId',doc->'providerId',
      'responsibleUserId',doc->'responsibleUserId','dischargedById',doc->'dischargedById',
      'dischargedBy',doc->'dischargedBy','location',doc->'location')::text END AS data
    FROM (SELECT *, row_number() OVER (PARTITION BY patient_id, closed
      ORDER BY coalesce(nullif(doc->>'end',''),doc->>'start')::timestamptz DESC NULLS LAST,rowid DESC) AS position
      FROM (SELECT id,patient_id,rowid,data,data::jsonb doc,
        ehr_text(data,'$.status') IN ('Completed','Cancelled') AS closed
        FROM encounters WHERE patient_id=${single ? '$1' : 'ANY($1::text[])'}) visits) ranked ORDER BY rowid`;
}

// The same limits drive the UI and the SQL exception list. Preserve
// individual reference ranges for the JS policy, including exchange limits.
const exceptions = Object.entries(criticalLimits).flatMap(([test, [lo, hi]]) => {
  const value = `doc->'values'->'${test}'`;
  const limits = [lo != null && `${value} < '${lo}'::jsonb`, hi != null && `${value} > '${hi}'::jsonb`].filter(Boolean);
  return `(${value} IS NOT NULL AND (jsonb_typeof(${value}) <> 'number' OR ${limits.join(' OR ')}))`;
});
const previous = keyResultTests.map(test =>
  `(jsonb_typeof(doc->'values'->'${test}')='number' AND taken <= $2::timestamptz AND
    count(*) FILTER (WHERE jsonb_typeof(doc->'values'->'${test}')='number' AND taken <= $2::timestamptz) OVER recent <= 2)`);
// Bound results before crossing the database connection. Preserve collection
// overrides, critical results, key comparisons and the full kidney trend.
export const summaryLabs = `WITH panels AS MATERIALIZED (
    SELECT l.rowid,l.data,l.data::jsonb AS doc,ehr_text(l.data,'$.patientId') AS patient,
      ehr_text(l.data,'$.status') IN ('Released','Amended') AS released,
      coalesce(CASE WHEN ehr_text(l.data,'$.pointOfCare') IS DISTINCT FROM 'true' THEN
        coalesce(nullif(ehr_text(l.data,'$.collectedAt'),''),nullif(ehr_text(s.data,'$.collectedAt'),'')) END,
        nullif(ehr_text(l.data,'$.time'),''))::timestamptz AS taken
    FROM lab_results l LEFT JOIN staff_updates s ON s.id=l.id AND ehr_text(s.data,'$.role')='laboratory'
      AND ehr_text(s.data,'$.patientId')=ehr_text(l.data,'$.patientId')
    WHERE ehr_text(l.data,'$.patientId')=ANY($1::text[])
  ), ranked AS (
    SELECT *, count(*) OVER (PARTITION BY patient,released) AS total,
      row_number() OVER recent AS position, (${previous.join(' OR ')}) AS comparison
    FROM panels WINDOW recent AS (PARTITION BY patient,released ORDER BY taken DESC NULLS LAST,rowid DESC)
  )
  SELECT CASE WHEN released AND total>25 THEN (doc || jsonb_build_object('_summaryTotal',total))::text ELSE data END AS data
  FROM ranked WHERE NOT released OR position <= 25 OR comparison OR taken > $2::timestamptz
    OR doc->>'critical'='true' OR doc->>'aki' IS NOT NULL OR doc->>'groupScreen' IS NOT NULL
    OR doc->'values'->>'creatinine' IS NOT NULL OR doc->>'perinatal' IS NOT NULL
    OR jsonb_path_exists(doc,'$.references.*.exchange') OR ${exceptions.join(' OR ')}
  ORDER BY rowid`;

// Keep identifiers and audience information until the normal policy pass has
// removed denied note references, including references in other collections.
// Keep background histories available to the access filter even on long charts.
export const summaryNotes = `SELECT CASE WHEN position <= ${notesOnOpen}
    OR data::jsonb->>'kind' = 'medical-history' OR data::jsonb->>'status' IN ('Draft','Awaiting signature') THEN data
    ELSE (SELECT jsonb_build_object('id',id,'patientId',patient_id,'deferred',true,
      'authorId',n."authorId",'kind',n.kind,'audience',n.audience,
      'allowedUserIds',n."allowedUserIds",'status',n.status,
      'movedOut',n."movedOut",'addendumTo',n."addendumTo",'sourceServices',n."sourceServices",
      'pendingReferralId',n."pendingReferralId",'copiedFrom',jsonb_build_object('id',data::jsonb#>>'{copiedFrom,id}'))::text
      FROM jsonb_to_record(data::jsonb) n("authorId" text, kind text, audience text,
        "allowedUserIds" jsonb, status text, "movedOut" jsonb, "addendumTo" text,
        "sourceServices" jsonb, "pendingReferralId" text)) END AS data
  FROM (SELECT id,data,rowid,ehr_text(data,'$.patientId') patient_id,
    row_number() OVER (PARTITION BY ehr_text(data,'$.patientId') ORDER BY
      coalesce(nullif(ehr_text(data,'$.eventTime'),''),ehr_text(data,'$.time'))::timestamptz DESC, rowid DESC) AS position
    FROM notes WHERE ehr_text(data,'$.patientId')=ANY($1::text[])) ranked ORDER BY rowid`;

// Keep critical reports regardless of age. Older report text, measurements
// and amendments stay in PostgreSQL until imaging history is requested.
export const summaryImaging = `SELECT CASE WHEN position <= 12 OR NOT released
    OR ehr_text(data,'$.critical')='true' THEN data
    ELSE json_build_object('id',id,'patientId',patient_id,'time',ehr_text(data,'$.time'),
      'sourceEventId',ehr_text(data,'$.sourceEventId'),
      'status',ehr_text(data,'$.status'),'report','{}'::json,'deferred',true)::text END AS data
  FROM (SELECT id,data,rowid,ehr_text(data,'$.patientId') patient_id,
    ehr_text(data,'$.status') IN ('Released','Amended') released,
    row_number() OVER (PARTITION BY ehr_text(data,'$.patientId'),ehr_text(data,'$.status') IN ('Released','Amended')
      ORDER BY nullif(ehr_text(data,'$.time'),'')::timestamptz DESC, rowid DESC) AS position
    FROM imaging_reports WHERE ehr_text(data,'$.patientId')=ANY($1::text[])) ranked ORDER BY rowid`;

const recent = (rows, count, time) => new Set(rows.toReversed().sort((a, b) => Date.parse(time(b)) - Date.parse(time(a))).slice(0, count));
const groups = rows => Map.groupBy(rows || [], row => row.patientId);

// Apply only to already authorized copies. Never use these projections to
// determine permissions, calculate an alert, validate a change or export data.
export function projectCharts(payload, requested, checkAccess = false) {
  const labs = groups(payload.labResults), imaging = groups(payload.imagingReports);
  const omittedLabs = new Set(), omittedImages = new Set();
  payload.records = payload.records.map(source => {
    if (source.restricted) return source;
    const record = { ...source }, history = {}, id = record.patient.id;
    const hiddenEvents = new Set();
    if (!requested.has('notes') && (record.notes.length > notesOnOpen || record.notes.some(n => n.deferred))) {
      const current = recent(record.notes.filter(n => !n.deferred), notesOnOpen, n => n.eventTime || n.time);
      record.notes = record.notes.filter(n => {
        if (!n.deferred && (current.has(n) || n.kind === 'medical-history' || ['Draft', 'Awaiting signature'].includes(n.status))) return true;
        hiddenEvents.add(n.id);
        return false;
      });
      if (hiddenEvents.size) {
        history.notes = source.notes.length;
        if (checkAccess) record.noteIds = source.notes.map(note => note.id);
        if (source.notes.some(n => n.addendumTo)) history.addenda = true;
      }
    }
    if (!requested.has('visits')) {
      const closed = record.encounters.filter(e => ['Completed', 'Cancelled'].includes(e.status));
      if (closed.length > 10) {
        const keep = recent(closed, 10, e => e.end || e.start);
        const older = new Set(closed.filter(e => e.deferred || !keep.has(e)).map(e => e.id));
        // An older unfinished stay may predate every visit in the initial chart.
        record.stayPreviews = { discharged: stayPreview(record), unfinished: stayPreview(record, 'unfinished') };
        record.encounters = record.encounters.filter(e => !older.has(e.id));
        record.events = record.events.filter(e => e.type !== 'encounter' || !older.has(e.encounterId));
        history.visits = closed.length;
      }
    }
    if (!requested.has('labs')) {
      const rows = (labs.get(id) || []).filter(r => releasedStatuses.includes(r.status));
      const total = rows[0]?._summaryTotal ?? rows.length;
      if (total > rows.length) history.labs = total;
      if (rows.length > 25) {
        const keep = recent(rows, 25, r => r.time);
        const now = Date.parse(getDemoNow());
        for (const test of keyResultTests) {
          const eligible = rows.filter(r => Number.isFinite(r.values?.[test]) && Date.parse(r.time) <= now);
          for (const result of recent(eligible, 2, r => r.time)) keep.add(result);
        }
        // Keep critical results, blood group data and the complete kidney
        // trend even when the remaining results are on an older page.
        for (const row of rows) {
          if (keep.has(row) || isCritical(row) || row.groupScreen || row.values?.creatinine != null) continue;
          omittedLabs.add(row.id);
        }
        record.observations = record.observations.filter(o => !omittedLabs.has(o.resultId));
        if (rows.some(r => omittedLabs.has(r.id))) history.labs = total;
      }
    }
    if (!requested.has('imaging')) {
      const rows = (imaging.get(id) || []).filter(r => releasedStatuses.includes(r.status));
      if (rows.length > 12) {
        const keep = recent(rows, 12, r => r.time);
        for (const row of rows) if (row.deferred || (!keep.has(row) && !row.critical)) omittedImages.add(row.id);
        record.imaging = record.imaging.filter(r => !omittedImages.has(r.id));
        if (rows.some(r => omittedImages.has(r.id))) history.imaging = rows.length;
      }
    }
    if (!Object.keys(history).length) return source;
    record.events = record.events.filter(e => !hiddenEvents.has(e.noteId) && !omittedImages.has(e.reportId));
    return { ...record, deferredHistory: history };
  });
  if (payload.labResults) payload.labResults = payload.labResults.filter(r => !omittedLabs.has(r.id)).map(row => {
    if (!Object.hasOwn(row, '_summaryTotal')) return row;
    const { _summaryTotal, ...result } = row;
    return result;
  });
  if (omittedImages.size) payload.imagingReports = payload.imagingReports.filter(r => !omittedImages.has(r.id));
  return payload;
}
