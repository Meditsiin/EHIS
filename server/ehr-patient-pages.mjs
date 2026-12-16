import { patientRecords, validDate } from '../ehr/model.js';
import { hospitalStays } from '../ehr/patient-list.js';
import { allows } from '../ehr/permissions.js';
import { wardById, canReadWard, locatedIn } from '../ehr/wards.js';
import { noteAccessParameters, noteAudienceSql, noteReadable, scopeNoteValues } from '../ehr/note-access.js';

// Bound independent reads before decoding a chart. The same care and field
// restrictions apply to a page as to an opening of the full record.
export function createPatientPages(db, { fail, searchScope, canRead, presentNote, workspaceDelivery, prepareWards }) {
  db.exec(`CREATE INDEX IF NOT EXISTS patients_ward ON patients(lower(ehr_text(data,'$.location.ward')),id)
      WHERE ehr_text(data,'$.location.setting')='Inpatient';
    CREATE INDEX IF NOT EXISTS details_ward ON patient_details(lower(ehr_text(data,'$.ward')),patient_id)
      WHERE field='location' AND ehr_text(data,'$.setting')='Inpatient'`);
  const seeds = patientRecords.map(record => record.patient.id);
  const candidates = db.prepare(`SELECT id FROM (
    SELECT id FROM patients WHERE ehr_text(data,'$.location.setting')='Inpatient'
      AND lower(ehr_text(data,'$.location.ward'))=ANY($labels::text[])
    UNION ALL SELECT patient_id FROM patient_details WHERE field='location'
      AND ehr_text(data,'$.setting')='Inpatient' AND lower(ehr_text(data,'$.ward'))=ANY($labels::text[])
    UNION ALL SELECT unnest($seeds::text[])) eligible
    WHERE id COLLATE "C" > $after GROUP BY id ORDER BY id COLLATE "C" LIMIT 64`);
  function limitOf(url) {
    const n = Number(url.searchParams.get('limit') ?? 25);
    if (!Number.isInteger(n) || n < 1 || n > 100) fail(400, 'Invalid page size.');
    return n;
  }
  async function wardPage(url, user, sessionId, wardId, revalidate) {
    const limit = limitOf(url);
    let after = url.searchParams.get('after') ?? '';
    if (after.includes('\0') || after.length > 120) fail(400, 'Invalid patient cursor.');
    prepareWards();
    const ward = wardById(wardId);
    if (!ward || !canReadWard(user, wardId)) fail(403, 'You cannot read this ward.');
    const labels = [ward.label, ward.id, ward.label.replace(/^ward\s*/i, '')].map(label => label.toLowerCase());
    const rows = [];
    while (rows.length <= limit) {
      const ids = (await candidates.read({ labels, seeds, after })).map(row => row.id);
      if (!ids.length) break;
      await revalidate();
      const records = new Map(searchScope(user, ids).records.map(record => [record.patient.id, record]));
      if (!canReadWard(user, wardId)) fail(403, 'You cannot read this ward.');
      for (const id of ids) {
        const record = records.get(id), location = record?.patient.location;
        if (!record || record.restricted || record.wardRestricted || location?.setting !== 'Inpatient' || !locatedIn(location.ward, ward)) continue;
        rows.push(record);
      }
      if (ids.length < 64) break;
      after = ids.at(-1);
    }
    const selected = rows.slice(0, limit);
    workspaceDelivery(selected, user, sessionId);
    const patients = selected.map(({ patient: { id, name, initials, location } }) => ({ id, name, initials, bed: location.bed ?? null }));
    return { patients, nextAfter: rows.length > limit ? patients.at(-1).id : null };
  }

  // Stored notes follow the built-in demo notes. Negative cursors place
  // seeded entries before the first identity value without duplicating them.
  const page = db.prepare(`SELECT rowid, data FROM notes WHERE ehr_text(data,'$.patientId')=$id
    AND rowid < $before AND ${noteAudienceSql()} ORDER BY rowid DESC LIMIT $size`);
  // Documentation sorts by clinical time, including backdated and seeded
  // entries. Resolve the cursor only within the viewer's visible history.
  const chronological = db.prepare(`WITH visible AS (
    SELECT rowid, data, coalesce(nullif(ehr_text(data,'$.eventTime'),''),ehr_text(data,'$.time'))::timestamptz AS at
    FROM (
      SELECT rowid, data FROM notes WHERE ehr_text(data,'$.patientId')=$id
      UNION ALL SELECT n - json_array_length($seeds::json) - 1, value::text
        FROM json_array_elements($seeds::json) WITH ORDINALITY AS seed(value,n)
    ) history WHERE ${noteAudienceSql()}
  ) SELECT rowid, data FROM visible
    WHERE $before::bigint IS NULL OR (at,rowid) < (SELECT at,rowid FROM visible WHERE rowid=$before)
    ORDER BY at DESC, rowid DESC LIMIT $size`);
  async function notePage(url, user, sessionId, id, revalidate) {
    const limit = limitOf(url), before = Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isSafeInteger(before) || !before || id.includes('\0') || id.length > 120) fail(400, 'Invalid note cursor or patient.');
    const order = url.searchParams.get('order') ?? 'added';
    if (!['added', 'event'].includes(order)) fail(400, 'Invalid note order.');
    const seeded = patientRecords.find(r => r.patient.id === id)?.notes || [];
    const params = { id, before, size: limit + 1, ...noteAccessParameters(user) };
    const source = order === 'event'
      ? await chronological.read({ ...params, seeds: JSON.stringify(seeded), before: url.searchParams.has('before') ? before : null })
      : await page.read(params);
    // Check today's role and care relationship after the independent query,
    // before decoding, logging or disclosing any patient data.
    await revalidate();
    const scope = searchScope(user, [id]);
    const record = scope.records.find(row => row.patient.id === id);
    if (!record) fail(404, 'The patient was not found.');
    if (record.restricted) fail(403, 'Open this patient’s chart with a reason for access first.');
    const rows = source.map(row => ({ cursor: row.rowid, note: JSON.parse(row.data) }));
    if (order === 'added' && rows.length <= limit) {
      for (let i = seeded.length - 1; i >= 0; i--) {
        const cursor = i - seeded.length;
        if (cursor < before && noteReadable(seeded[i], user)) rows.push({ cursor, note: seeded[i] });
      }
    }
    workspaceDelivery([record], user, sessionId);
    const visible = scopeNoteValues(rows.slice(0, limit).map(row => presentNote(row.note, user, scope)), user);
    // Expanded charts can reuse existing text. Compact charts fetch the
    // authorized narrative with this page.
    const notes = url.searchParams.get('view') === 'references'
      ? visible.map(({ id, version, status, canEdit, canSign }) => ({ id, version, status, canEdit, canSign }))
      : visible;
    return { notes, nextBefore: rows.length > limit ? rows[limit - 1].cursor : null };
  }
  const summaries = db.prepare(`SELECT ehr_text(data,'$.encounterId') AS "encounterId",
      ehr_text(data,'$.status') AS status, 'epicrisis' AS kind FROM discharge_documents
    WHERE ehr_text(data,'$.patientId')=$id AND ehr_text(data,'$.kind')='epicrisis'
      AND ehr_text(data,'$.external') IS DISTINCT FROM 'true'`);
  async function stayPage(url, user, sessionId, id, revalidate) {
    const limit = limitOf(url), after = url.searchParams.get('after') || '';
    const status = url.searchParams.get('status') ?? 'discharged';
    if (![id, after].every(value => value.length <= 120 && !value.includes('\0')) ||
        !['discharged', 'unfinished'].includes(status)) fail(400, 'Invalid patient filter.');
    const dischargeDocuments = await summaries.read({ id });
    await revalidate();
    // The scoped record merges stored visits and seeded stays, including corrections.
    const scope = searchScope(user, [id]);
    const record = scope.records.find(row => row.patient.id === id);
    if (!record) fail(404, 'The patient was not found.');
    if (record.restricted || !canRead(user, id, scope)) fail(403, 'Open this patient’s chart with a reason for access first.');
    const visible = allows(user, 'writeSummary') ? dischargeDocuments : dischargeDocuments.filter(doc => doc.status !== 'Draft');
    const history = hospitalStays({ ...record, dischargeDocuments: visible }, status);
    const start = after ? history.findIndex(item => item.id === after) + 1 : 0;
    if (after && !start) fail(400, 'Invalid patient cursor.');
    workspaceDelivery([record], user, sessionId);
    const stays = history.slice(start, start + limit);
    return { stays, nextAfter: start + limit < history.length ? stays.at(-1).id : null };
  }
  return { wardPage, notePage, stayPage };
}

// Index character triples for literal name fragments without an extension.
// Recheck the ordered fragments after the GIN candidate lookup.
export function createDirectoryFilters(db, { fail, searchScope, seededDirectory }) {
  db.exec(`CREATE OR REPLACE FUNCTION ehr_name_parts(term text) RETURNS text[]
      LANGUAGE SQL IMMUTABLE STRICT PARALLEL SAFE AS $$
      SELECT ARRAY(SELECT substr(lower(term COLLATE "pg_c_utf8"), n, 3)
        FROM generate_series(1,length(term)-2) AS n)
      $$;
    CREATE INDEX IF NOT EXISTS patients_name_parts ON patients USING gin(ehr_name_parts(ehr_text(data,'$.name')))
      WHERE ehr_text(data,'$.mergedInto') IS NULL;
    CREATE INDEX IF NOT EXISTS patients_birth ON patients(ehr_text(data,'$.dob'),id COLLATE "C")
      WHERE ehr_text(data,'$.mergedInto') IS NULL;
    CREATE INDEX IF NOT EXISTS encounters_number ON encounters(id,patient_id);`);
  const fields = "id, ehr_text(data,'$.name') AS name, ehr_text(data,'$.initials') AS initials";
  const names = db.prepare(`SELECT ${fields} FROM patients WHERE ehr_text(data,'$.mergedInto') IS NULL
    AND ehr_name_parts(ehr_text(data,'$.name')) @> ehr_name_parts($term)
    AND strpos(lower(ehr_text(data,'$.name') COLLATE "pg_c_utf8"),lower($term COLLATE "pg_c_utf8"))>0
    AND id COLLATE "C" > $after ORDER BY id COLLATE "C" LIMIT 100`);
  const births = db.prepare(`SELECT ${fields} FROM patients WHERE ehr_text(data,'$.mergedInto') IS NULL
    AND ehr_text(data,'$.dob')=$term AND id COLLATE "C" > $after ORDER BY id COLLATE "C" LIMIT 100`);
  const visits = db.prepare(`SELECT ${fields} FROM patients WHERE ehr_text(data,'$.mergedInto') IS NULL
    AND id IN (SELECT patient_id FROM encounters WHERE id=$term)
    AND id COLLATE "C" > $after ORDER BY id COLLATE "C" LIMIT 100`);
  return async (user, field, query, offset, limit) => {
    const statement = { name: names, dob: births, encounter: visits };
    if (!Object.hasOwn(statement, field) || !query || (field === 'name' && [...query].length < 3)) fail(400, 'Invalid patient filter.');
    const term = field === 'dob' ? query.replace(/^(\d\d)[./](\d\d)[./](\d{4})$/, '$3-$2-$1') : query;
    if (field === 'dob' && !validDate(term)) fail(400, 'Enter a complete date of birth.');
    const found = [], seen = new Set();
    function include(rows) {
      const visible = field === 'name' || !rows.length ? null : new Set(searchScope(user, rows.map(row => row.id))
        .records.filter(record => !record.restricted).map(record => record.patient.id));
      for (const { id, name, initials } of rows) {
        if (seen.has(id) || (visible && !visible.has(id))) continue;
        seen.add(id);
        if (offset > 0) offset--;
        else found.push({ id, name, initials });
      }
    }
    const start = offset;
    include(seededDirectory.filter(row => field === 'name' ? row.name.toLowerCase().includes(term.toLowerCase())
      : field === 'dob' ? row.dob === term : row.visits.includes(term)));
    let after = '';
    while (found.length <= limit) {
      const rows = await statement[field].read({ term, after });
      include(rows);
      if (rows.length < 100) break;
      after = rows.at(-1).id;
    }
    return { patients: found.slice(0, limit), nextOffset: found.length > limit ? start + limit : null };
  };
}
