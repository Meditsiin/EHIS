// Only patient inputs can be cached. A separate snapshot supplies the
// viewer's session, permissions, current stay access and delivery status.
export function chartReader(db, { chartRevision, readSession, authoredHere, chartCareHistory }) {
  const sessionSql = readSession.text.replaceAll('$1', '$3');
  const authored = authoredHere.text.replace(/\$([12])/g, (_, key) => key === '1' ? '$2' : '$1');
  const given = `(EXISTS (SELECT 1 FROM chart_access WHERE patient_id=$1 AND ehr_text(data,'$.action')='chart.opened'
      AND ehr_text(data,'$.userId')=$2 AND ehr_text(data,'$.after.reason') IS NOT NULL AND
      (ehr_text(data,'$.seenAt')::bigint > $5 OR ehr_text(data,'$.encounterId')=$4))
    OR EXISTS (SELECT 1 FROM chart_access WHERE patient_id=$1 AND ehr_text(data,'$.action')='chart.accessGranted'
      AND ehr_text(data,'$.after.recipientId')=$2 AND ehr_text(data,'$.after.expiresAt')::bigint > $6
      AND ehr_text(data,'$.after.stayId') IS NOT DISTINCT FROM $4))`;
  const read = `/* ehr:"viewer" */ SELECT marker.*, row_to_json(viewer) AS session,
    EXISTS (${authored}) AS wrote,
    ARRAY(SELECT json_build_object('id', member.id, 'profile', p.data, 'access', a.data)
      FROM unnest($8::text[]) member(id) LEFT JOIN profiles p ON p.user_id=member.id
      LEFT JOIN staff_access a ON a.user_id=member.id) AS members,
    ARRAY(${chartCareHistory.text.replace('$1', 'ARRAY[$1::text]')}) AS history,
    EXISTS (SELECT 1 FROM sync_subscriptions WHERE direction='out' AND patient_id=$1) AS outside,
    EXISTS (SELECT 1 FROM chart_access WHERE patient_id=$1 AND ehr_text(data,'$.action')='record.workspace'
      AND ehr_text(data,'$.after.sessionId')=$7) AS delivered,
    (SELECT row_to_json(last_open) FROM (SELECT id,data FROM chart_access WHERE patient_id=$1
      AND ehr_text(data,'$.action')='chart.opened' AND ehr_text(data,'$.userId')=$2 ORDER BY id DESC LIMIT 1) last_open) AS previous,
    ${given} AS given
    FROM (${chartRevision.text}) marker CROSS JOIN (${sessionSql}) viewer`;

  // The staging call may wait on another clinician or another tab. Check
  // the latest committed data, user and time-dependent grant *after* that
  // wait, in the same statement that appends the signed rows.
  const write = `/* ehr:"opening" */ WITH allowed AS MATERIALIZED (
    SELECT 1 FROM (${chartRevision.text}) marker CROSS JOIN (${sessionSql}) viewer
    WHERE marker.version=$8 AND marker.note=$9 AND $6::bigint < $10::bigint
      AND (to_jsonb(viewer)-'last_seen')=($11::jsonb-'last_seen')
      AND (NOT $7::boolean OR ${given})
    ), appended AS (
      INSERT INTO chart_access (id,patient_id,data,hash)
        SELECT x.id,x.patient_id,x.data,x.hash FROM allowed CROSS JOIN
          jsonb_to_recordset($12::jsonb) AS x(id bigint,patient_id text,data text,hash text)
        ORDER BY x.id RETURNING id
    ) SELECT EXISTS (SELECT 1 FROM allowed) AS valid, (SELECT count(*) FROM appended) AS inserted`;
  return {
    async viewer(id, user, hash, stay, since, sessionId, members) {
      const { rows } = await db.query(read, [id, user.id, hash, stay, since, Date.now(), sessionId, members], 'read');
      return rows[0];
    },
    async commit({ id, user, hash, hospital, sessionId, opening, delivery, repeat, viewer, clock, stay, hours, expiresAt }) {
      const fixed = clock.mode !== 'live';
      const entries = [!repeat && opening, delivery].filter(Boolean);
      const params = [id, user.id, hash, hospital || null, sessionId, Date.now(), Boolean(opening), Boolean(delivery),
        viewer.previous?.id ?? null, Boolean(repeat), fixed];
      const check = [viewer.given && !opening?.after.reason,
        viewer.version, viewer.note, expiresAt, JSON.stringify(viewer.session)];
      const result = await db.query(write, { params, check, entries, time: clock.now, fixed,
        viewerKeys: [id, user.id, hash, stay], accessMs: hours * 3600000 }, 'opening');
      if (result.retryHeads) db.dirtyLogs = true;
      return result;
    },
  };
}
