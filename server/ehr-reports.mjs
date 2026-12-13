import { createHash } from 'node:crypto';
import { noteReadable, noteAudienceSql, noteAccessParameters } from '../ehr/note-access.js';
// r2 Reports: the report builder, daily/monthly/yearly evaluations and free-text search across every patient's documentation.
// Queries read the tables directly (not the workspace payload) so they stay fast on large generated data sets.
import { patientRecords, getDemoNow, validDate } from '../ehr/model.js';
import { reportDatasets, reportSpecError, evaluationParameters, canAuthorReports, canSearchRecords } from '../ehr/reports.js';
import { plainText } from '../ehr/rich-text.js';
import { departments, wardLayout, wardTimeline } from '../ehr/wards.js';
import { studies, studyCandidates, checkCandidateCriteria } from '../ehr/specialties.js';

export function bedOccupancy(snapshot, changes, from, to, wardFilter = '') {
  const wards = departments.flatMap(department => department.emergency ? [] : department.wards).filter(ward => !wardFilter || ward.label.toLowerCase().includes(wardFilter.toLowerCase()));
  const ids = new Set(wards.map(ward => ward.id)), wardOf = value => wards.find(ward => value?.split(' · ').includes(ward.label))?.id;
  const usableChange = entry => Number(entry.after?.status !== 'Closed') - Number(entry.before?.status !== 'Closed');
  const bedChanges = changes.filter(entry => entry.action === 'bed.updated' && ids.has(entry.patientId?.replace('ward:', ''))).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const currentCapacity = wards.reduce((sum, ward) => sum + wardLayout(ward.id, snapshot.wardLayouts).filter(bed => (snapshot.bedStatuses[`${ward.id}-${bed.number}`] || bed.status) !== 'Closed').length, 0);
  let capacity = currentCapacity - bedChanges.filter(entry => Date.parse(entry.time) >= from).reduce((sum, entry) => sum + usableChange(entry), 0), availableMs = 0, cursor = from;
  for (const entry of bedChanges.filter(entry => Date.parse(entry.time) >= from && Date.parse(entry.time) < to)) {
    const time = Date.parse(entry.time); availableMs += capacity * (time - cursor); capacity += usableChange(entry); cursor = time;
  }
  availableMs += capacity * Math.max(0, to - cursor);
  const locations = Map.groupBy(changes.filter(entry => entry.entityType === 'location'), entry => entry.patientId);
  let occupiedMs = 0;
  for (const record of snapshot.records.filter(record => !record.restricted)) {
    for (const stay of record.encounters.filter(stay => stay.type === 'Inpatient' && stay.status !== 'Cancelled')) {
      const start = Date.parse(stay.start), end = Math.min(to, stay.status === 'Active' ? to : Date.parse(stay.end));
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= from || start >= to) continue;
      const timeline = wardTimeline(record, stay, locations.get(record.patient.id));
      for (const [index, move] of timeline.entries()) {
        const since = Math.max(from, Date.parse(move.time));
        if (since >= end) break;
        const until = timeline[index + 1] ? Math.min(end, Date.parse(timeline[index + 1].time)) : end;
        if (ids.has(wardOf(move.ward))) occupiedMs += Math.max(0, until - since);
      }
    }
  }
  return { occupiedBedDays: Math.round(occupiedMs / 864e5 * 100) / 100, availableBedDays: Math.round(availableMs / 864e5 * 100) / 100, percent: availableMs > 0 ? Math.round(occupiedMs / availableMs * 1000) / 10 : null };
}

const hour = 3600e3;
const offsetCache = new Map();
const offsetFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Tallinn', timeZoneName: 'longOffset' });
// Tallinn's UTC offset in ms at an instant (cached per hour, so millions of rows stay cheap).
function tallinnOffset(ms) {
  const key = Math.floor(ms / hour);
  let offset = offsetCache.get(key);
  if (offset === undefined) {
    const [, sign, hours, minutes] = offsetFormat.format(new Date(key * hour)).match(/GMT([+-])(\d{2}):(\d{2})/) || [null, '+', '00', '00'];
    offset = (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60e3;
    offsetCache.set(key, offset);
  }
  return offset;
}
const localKey = (ms, length) => new Date(ms + tallinnOffset(ms)).toISOString().slice(0, length);
// The instant a Tallinn calendar date starts.
function tallinnStart(year, month = 1, day = 1) {
  const guess = Date.UTC(year, month - 1, day);
  const first = guess - tallinnOffset(guess);
  return guess - tallinnOffset(first);
}
// Start and end of a day, month or year, with the previous period of the same length.
export function periodBounds(period, value) {
  const [year, month = 1, day = 1] = String(value).split('-').map(Number);
  const next = period === 'day' ? [year, month, day + 1] : period === 'month' ? [year, month + 1, 1] : [year + 1, 1, 1];
  const previous = period === 'day' ? [year, month, day - 1] : period === 'month' ? [year, month - 1, 1] : [year - 1, 1, 1];
  const norm = ([y, m, d]) => { const date = new Date(Date.UTC(y, m - 1, d)); return tallinnStart(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()); };
  return { previous: norm(previous), start: tallinnStart(year, month, day), end: norm(next) };
}

export function createReports(db, { fail, fields, text, change, audit, currentTime, nextId }) {
  db.exec(`CREATE TABLE IF NOT EXISTS saved_reports (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE INDEX IF NOT EXISTS notes_full_text_v2 ON notes USING gin(ehr_note_vector(data));
    DROP INDEX IF EXISTS notes_full_text;`);
  const readSaved = db.prepare('SELECT data FROM saved_reports ORDER BY rowid');
  const saveSaved = db.prepare('INSERT INTO saved_reports (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  const deleteSaved = db.prepare('DELETE FROM saved_reports WHERE id=?');
  const searchFrom = `FROM notes n WHERE ehr_note_vector(n.data) @@ to_tsquery('simple',$query)
    AND ehr_text(n.data,'$.patientId') IN (SELECT value FROM jsonb_array_elements_text($scope::jsonb)) AND ${noteAudienceSql('n.data')}`;
  const searchRows = db.prepare(`SELECT ehr_text(data,'$.patientId') AS "patientId", id AS "noteId", ehr_text(data,'$.title') AS title,
    ehr_text(data,'$.time') AS time, ehr_text(data,'$.encounterId') AS "encounterId", ehr_text(data,'$.status') AS status,
    ehr_text(data,'$.body') AS body ${searchFrom} ORDER BY ts_rank(ehr_note_vector(data),to_tsquery('simple',$query)) DESC, rowid LIMIT $limit`);
  const searchCount = db.prepare(`SELECT count(*) AS n ${searchFrom}`);
  const statements = new Map();
  const readNames = db.prepare("SELECT id, ehr_text(data,'$.name') AS name FROM patients WHERE id IN (SELECT value FROM jsonb_array_elements_text(?::jsonb))");
  // Names of the found patients only: seeded ones from code, registered ones from their table.
  const patientNames = ids => new Map([...patientRecords.map(record => [record.patient.id, record.patient.name]), ...readNames.all(JSON.stringify(ids)).map(row => [row.id, row.name])]);

  // Seeded encounters, prescriptions and notes live in code, not in the tables, so they join the query as JSON rows.
  function seeds(dataset) {
    if (dataset.table === 'notes') return patientRecords.flatMap(record => record.notes.map(note => ({ ...note, patientId: record.patient.id })));
    if (dataset.table === 'medications') {
      // Only edited prescriptions have a saved copy. Use the primary key to check just the seeded IDs.
      const saved = db.prepare('SELECT 1 FROM medications WHERE id=?');
      return patientRecords.flatMap(record => record.medications.filter(item => !saved.get(item.id)).map(item => ({ ...item, patientId: record.patient.id })));
    }
    if (dataset.table !== 'encounters') return [];
    const saved = new Set(db.prepare('SELECT patient_id || \'|\' || id AS key FROM encounters').all().map(row => row.key));
    return patientRecords.flatMap(record => record.encounters.filter(item => !saved.has(`${record.patient.id}|${item.id}`)).map(item => ({ ...item, patientId: record.patient.id })));
  }
  function statement(dataset, groupField, filterField) {
    const key = [dataset.table, dataset.time, JSON.stringify(dataset.where || {}), groupField, filterField].join('|');
    if (!statements.has(key)) {
      const patient = dataset.table === 'encounters' ? 'patient_id' : "ehr_text(data,'$.patientId')";
      const conditions = Object.keys(dataset.where || {}).map(field => `ehr_text(data,'$.${field}') = $where_${field}`);
      if (dataset.table === 'notes') conditions.push(noteAudienceSql());
      if (filterField) conditions.push(`ehr_text(data,'$.${filterField}') = $filterValue`);
      statements.set(key, db.prepare(`WITH src(at, patient, data) AS (SELECT ehr_text(data,'${dataset.time}'), ${patient}, data FROM ${dataset.table}
          UNION ALL SELECT ehr_text(value,'${dataset.time}'), ehr_text(value,'$.patientId'), value FROM jsonb_array_elements_text($seeds::jsonb)),
        timed AS (SELECT ehr_epoch(at) * 1000 AS ms, patient, data FROM src WHERE at IS NOT NULL)
        SELECT ms, patient, ehr_text(data,'$.excessDays') AS days, ${groupField ? `ehr_text(data,'$.${groupField}')` : 'NULL'} AS grp FROM timed WHERE ms >= $from AND ms < $to ${conditions.map(item => 'AND ' + item).join(' ')}`));
    }
    return statements.get(key);
  }
  function rows(dataset, from, to, { groupField = null, filterField = null, filterValue = null, user = null } = {}) {
    const parameters = { seeds: JSON.stringify(seeds(dataset)), from, to, ...Object.fromEntries(Object.entries(dataset.where || {}).map(([field, value]) => [`where_${field}`, value])) };
    if (dataset.table === 'notes') Object.assign(parameters, noteAccessParameters(user));
    if (filterField) parameters.filterValue = filterValue ?? '';
    return statement(dataset, groupField, filterField).iterate(parameters);
  }

  // Builder report: one value per group (or a single total).
  function run(spec, user) {
    const error = reportSpecError(spec);
    if (error) fail(400, error);
    const started = performance.now(), dataset = reportDatasets[spec.dataset];
    const [fy, fm, fd] = spec.from.split('-').map(Number), [ty, tm, td] = spec.to.split('-').map(Number);
    const from = tallinnStart(fy, fm, fd), to = periodBounds('day', `${ty}-${tm}-${td}`).end;
    const length = { day: 10, month: 7, year: 4 }[spec.groupBy];
    const field = length || spec.groupBy === 'none' ? null : spec.groupBy;
    const groups = new Map(), everyone = new Set();
    let total = 0, totalDays = 0;
    for (const row of rows(dataset, from, to, { groupField: field, filterField: spec.filterField || null, filterValue: spec.filterValue, user })) {
      const key = length ? localKey(row.ms, length) : field ? String(row.grp ?? '—') : null;
      if (!groups.has(key)) groups.set(key, { count: 0, patients: new Set(), days: 0 });
      const group = groups.get(key);
      // An open delay counts up to now; a closed one keeps the excess days stored when it closed.
      const days = row.days ?? Math.max(0, (Date.parse(getDemoNow()) - row.ms) / 864e5);
      group.count++; group.patients.add(row.patient); group.days += days; everyone.add(row.patient); total++; totalDays += days;
    }
    const value = group => spec.measure === 'patients' ? group.patients.size : spec.measure === 'days' ? Math.round(group.days * 10) / 10 : group.count;
    const sorted = [...groups].sort(([a], [b]) => length ? String(a).localeCompare(String(b)) : value(groups.get(b)) - value(groups.get(a)));
    return { spec, rows: sorted.map(([key, group]) => ({ key, value: value(group) })), total: spec.measure === 'patients' ? everyone.size : spec.measure === 'days' ? Math.round(totalDays * 10) / 10 : total, ms: Math.round(performance.now() - started) };
  }

  // Daily, monthly or yearly evaluation of up to ten parameters, with the previous period and a breakdown.
  function evaluate(body, user) {
    fields(body, ['period', 'date', 'parameters']);
    if (!['day', 'month', 'year'].includes(body.period)) fail(400, 'Choose a daily, monthly or yearly evaluation.');
    const pattern = { day: /^\d{4}-\d{2}-\d{2}$/, month: /^\d{4}-\d{2}$/, year: /^\d{4}$/ }[body.period];
    if (typeof body.date !== 'string' || !pattern.test(body.date) || Number(body.date.slice(0, 4)) < 1900 || Number(body.date.slice(0, 4)) > 2200) fail(400, 'Choose the period to evaluate.');
    const first = body.date + ({ day: '', month: '-01', year: '-01-01' })[body.period];
    if (!validDate(first)) fail(400, 'Choose the period to evaluate.');
    if (!Array.isArray(body.parameters) || !body.parameters.length || body.parameters.length > 10 || new Set(body.parameters).size !== body.parameters.length || body.parameters.some(id => !evaluationParameters.includes(id))) fail(400, 'Choose 1 to 10 parameters.');
    const started = performance.now(), { previous, start, end } = periodBounds(body.period, body.date);
    const length = { day: 13, month: 10, year: 7 }[body.period];
    const keys = [];
    for (let ms = start; ms < end; ms += body.period === 'year' ? 28 * 864e5 : body.period === 'month' ? 864e5 / 2 : hour) { const key = localKey(ms, length); if (keys.at(-1) !== key) keys.push(key); }
    const parameters = body.parameters.map(id => {
      const buckets = new Map(keys.map(key => [key, 0])), patients = new Set();
      let count = 0, before = 0;
      for (const row of rows(reportDatasets[id], previous, end, { user })) {
        if (row.ms < start) { before++; continue; }
        count++; patients.add(row.patient);
        const key = localKey(row.ms, length);
        buckets.set(key, (buckets.get(key) || 0) + 1);
      }
      return { id, count, patients: patients.size, previous: before, buckets };
    });
    const series = keys.map(key => ({ key: body.period === 'day' ? key.slice(11) + ':00' : key, values: parameters.map(item => item.buckets.get(key) || 0) }));
    return { period: body.period, label: body.date, parameters: parameters.map(({ buckets, ...item }) => item), series, ms: Math.round(performance.now() - started) };
  }

  const savedReports = user => readSaved.all().map(row => JSON.parse(row.data)).filter(item => item.shared || item.ownerId === user.id)
    .map(item => ({ ...item, canDelete: item.ownerId === user.id || user.admin === true }));
  function save(body, user) {
    if (!canAuthorReports(user)) fail(403, 'Only doctors and administrators can save reports.');
    fields(body, ['name', 'shared', 'spec']);
    const name = text(body.name, 'Report name', 60);
    if (typeof body.shared !== 'boolean') fail(400, 'Choose whether the report is shared.');
    const error = reportSpecError(body.spec);
    if (error) fail(400, error);
    if (savedReports(user).some(item => item.ownerId === user.id && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) fail(409, 'You already have a report with this name.');
    const report = { id: `REP-${String(nextId('report')).padStart(5, '0')}`, name, shared: body.shared, spec: body.spec, ownerId: user.id, ownerName: user.name, createdAt: currentTime() };
    saveSaved.run(report.id, JSON.stringify(report));
    audit(change('report.saved', 'report', report.id, 'admin', null, report), user);
    return savedReports(user);
  }
  function remove(id, user) {
    const report = savedReports(user).find(item => item.id === id);
    if (!report) fail(404, 'The report was not found.');
    if (!report.canDelete) fail(403, 'Only the author or an administrator can delete this report.');
    deleteSaved.run(id);
    const { canDelete, ...before } = report;
    audit(change('report.deleted', 'report', id, 'admin', before, null), user);
    return savedReports(user);
  }

  // Free-text search: every word must occur (as a word or word start), accents ignored.
  const fold = value => String(value).normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('et');
  function search(query, user, snapshot, limit = 50) {
    if (!canSearchRecords(user)) fail(403, 'Only doctors, residents and administrators can search all records.');
    if (typeof query !== 'string' || query.length > 100) fail(400, 'Enter at most 100 characters.');
    const words = [...new Set((query.match(/[\p{L}\p{N}]+/gu) || []).filter(word => word.length >= 2))].slice(0, 8);
    if (!words.length) fail(400, 'Enter at least one word of two or more characters.');
    const started = performance.now(), match = words.map(word => fold(word) + ':*').join(' & ');
    const readable = new Set(snapshot.records.filter(record => !record.restricted).map(record => record.patient.id)), scope = JSON.stringify([...readable]);
    const params = { query: match, scope, ...noteAccessParameters(user) }, stored = searchRows.all({ ...params, limit }), total = searchCount.get(params).n;
    const folded = words.map(fold);
    const matches = text => { const tokens = fold(text).match(/[\p{L}\p{N}]+/gu) || []; return folded.every(word => tokens.some(token => token.startsWith(word))); };
    const snippet = body => { const at = Math.max(0, fold(body).indexOf(folded[0])), from = Math.max(0, at - 60); return `${from ? '…' : ''}${body.slice(from, at)}[[${body.slice(at, at + words[0].length)}]]${body.slice(at + words[0].length, at + 100)}…`; };
    const seeded = patientRecords.flatMap(record => record.notes.map(note => ({ ...note, patientId: record.patient.id })))
      .filter(note => readable.has(note.patientId) && noteReadable(note, user) && matches(`${note.title} ${plainText(note.body)}`))
      .map(note => ({ patientId: note.patientId, noteId: note.id, title: note.title, status: note.status, time: note.time, encounterId: note.encounterId, snippet: snippet(plainText(note.body)) }));
    // Attached documents: title, category, keywords and the text extracted from a PDF.
    const files = (db.prepare("SELECT to_regclass('attachments') AS tbl").get().tbl ? db.prepare('SELECT data FROM attachments').all() : []).map(row => JSON.parse(row.data)).filter(item => item.status === 'Current' && readable.has(item.patientId))
      .map(item => ({ item, body: [item.title, item.category, ...(item.keywords || []), item.extracted?.text || ''].join(' ') })).filter(({ body }) => matches(body))
      .map(({ item, body }) => ({ patientId: item.patientId, attachmentId: item.id, title: item.title, time: item.createdAt, encounterId: item.encounterId, snippet: snippet(body) }));
    const found = [...seeded, ...files, ...stored.map(({ body, ...item }) => ({ ...item, snippet: snippet(plainText(body)) }))].slice(0, limit), names = patientNames([...new Set(found.map(item => item.patientId))]);
    const results = found.map(item => ({ ...item, title: ['Draft', 'Awaiting signature'].includes(item.status) ? `${item.title} — ${item.status}` : item.title, patientName: names.get(item.patientId) || item.patientId }));
    const ms = Math.round(performance.now() - started);
    audit(change('records.searched', 'search', `search-${Date.now()}`, 'admin', null, { queryHash: createHash('sha256').update(words.join(' ')).digest('hex'), terms: words.length, results: total + seeded.length + files.length }), user);
    return { query: words.join(' '), total: total + seeded.length + files.length, results, ms };
  }

  function patients(body, user, snapshot) {
    if (!canSearchRecords(user)) fail(403, 'Only doctors, residents and administrators can query clinical patient lists.');
    fields(body, ['from', 'to', 'diagnosis', 'mine', 'ward', 'aggregateOnly']);
    const error = reportSpecError({ dataset: 'discharges', from: body.from, to: body.to, groupBy: 'none', measure: 'patients' });
    if (error) fail(400, error);
    if (typeof body.mine !== 'boolean' || typeof body.aggregateOnly !== 'boolean' || typeof body.ward !== 'string' || body.ward.length > 80 || typeof body.diagnosis !== 'string' || body.diagnosis.length > 12) fail(400, 'Choose the clinical query filters.');
    const diagnosis = body.diagnosis.trim().toUpperCase();
    const from = periodBounds('day', body.from).start, to = periodBounds('day', body.to).end, rows = [];
    let readmissions = 0, days = 0;
    for (const record of snapshot.records) {
      if (record.restricted) continue;
      const stays = record.encounters.filter(item => item.type === 'Inpatient' && item.status !== 'Cancelled').toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
      for (let index = 0; index < stays.length; index++) {
        const stay = stays[index], end = Date.parse(stay.end);
        if (stay.status !== 'Completed' || !Number.isFinite(end) || end < from || end >= to || (body.ward && !stay.location?.includes(body.ward))) continue;
        if (body.mine && (stay.dischargedById ? stay.dischargedById !== user.id : stay.dischargedBy !== user.name)) continue;
        const diagnoses = (record.diagnoses || []).filter(item => item.encounterId === stay.id && item.status === 'Active' && item.certainty === 'Confirmed');
        if (diagnosis && !diagnoses.some(item => item.code.startsWith(diagnosis))) continue;
        const length = Math.max(0, (end - Date.parse(stay.start)) / 864e5);
        const next = stays[index + 1], readmitted = Boolean(next && next.providerTransferIn?.encounterId !== stay.id && Date.parse(next.start) >= end && Date.parse(next.start) - end <= 30 * 864e5);
        days += length; if (readmitted) readmissions++;
        rows.push({ patientId: record.patient.id, name: record.patient.name, encounterId: stay.id, admission: stay.start, discharge: stay.end, diagnoses: diagnoses.map(item => item.code), lengthDays: Math.round(length * 100) / 100, readmittedWithin30Days: readmitted });
      }
    }
    const until = Math.min(to, Date.parse(currentTime()));
    const changes = db.prepare("SELECT data FROM audit WHERE id > (SELECT coalesce(max(id),0) FROM audit WHERE ehr_text(data,'$.action')='workspace.reset') AND ehr_text(data,'$.action')='bed.updated'").all().map(row => JSON.parse(row.data));
    const occupancy = !body.mine && !diagnosis && until > from ? bedOccupancy(snapshot, changes, from, until, body.ward) : null;
    const summary = { discharges: rows.length, patients: new Set(rows.map(row => row.patientId)).size, averageLengthDays: rows.length ? Math.round(days / rows.length * 100) / 100 : null, readmissionsWithin30Days: readmissions, occupancy };
    audit(change('report.patientQuery', 'report', 'patients', 'admin', null, { filters: body, summary, identified: !body.aggregateOnly }), user);
    return { filters: body, summary, rows: body.aggregateOnly ? [] : rows, calculatedAt: currentTime() };
  }
  // Study candidate search over the charts this user may read (restricted charts are skipped); who searched what is audited.
  function candidates(body, user, snapshot) {
    if (!canSearchRecords(user)) fail(403, 'Only doctors, residents and administrators can search for study candidates.');
    fields(body, ['studyId', 'criteria']);
    if (!studies.some(item => item.id === body.studyId)) fail(400, 'Choose a listed study.');
    const criteria = checkCandidateCriteria(body.criteria), rows = studyCandidates(snapshot.records, criteria, snapshot.admin?.formValues || []);
    audit(change('report.candidateSearch', 'report', 'candidates', 'admin', null, { studyId: body.studyId, criteria, count: rows.length }), user);
    return { studyId: body.studyId, criteria, rows, calculatedAt: currentTime() };
  }
  return { run, evaluate, patients, candidates, search, savedReports, save, remove };
}
