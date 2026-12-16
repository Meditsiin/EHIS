import assert from 'node:assert/strict';
import { statfs } from 'node:fs/promises';
import { openSecurity } from '../server/ehr-security.mjs';

const GiB = 1024 ** 3;
export const profiles = {
  smoke: { patients: 1000, users: 100, instances: 2, stages: [4, 8], seconds: 5, think: 20, accesses: 1000 },
  clinic: { patients: 20000, users: 5000, instances: 4, stages: [16, 32, 64], seconds: 20, think: 300, accesses: 10000 },
  rehearsal: { patients: 1000, users: 100, instances: 2, stages: [4, 8], seconds: 10, think: 150, accesses: 200000, expand: true },
  directory: { patients: 1000000, users: 5000, instances: 4, stages: [16, 32, 64, 128, 256], seconds: 60, think: 300, accesses: 100000 },
  hospital: { patients: 1000000, users: 5000, instances: 4, stages: [16, 32, 64, 128, 256], seconds: 120, think: 1000, accesses: 200000000, expand: true },
};

// These are planning estimates, with extra space for growth during setup.
// Check the PostgreSQL volume itself. A remote server needs its own monitoring.
export async function storageCheck(client, profile, remaining = false) {
  const { dir, local } = (await client.query(`SELECT current_setting('data_directory') AS dir,
    inet_server_addr() IN ('127.0.0.1'::inet,'::1'::inet) AS local`)).rows[0];
  const required = remaining ? 12 : { smoke: 1, clinic: 4, rehearsal: 14, directory: 20, hospital: 360 }[profile];
  if (!local) {
    if (profile === 'hospital') throw Error('Run the large fixture on the PostgreSQL host to monitor storage.');
    return;
  }
  const { bavail, bsize } = await statfs(dir);
  const available = Math.floor(bavail * bsize / GiB);
  assert(available >= required, 'Available ' + available + ' GiB. The ' + profile + ' profile requires ' + required + ' GiB free on the PostgreSQL volume.');
}

// Match the seven-digit registration numbers issued after the millionth
// registration. These additional cases receive the timed routine orders.
export async function orderCases(client, users) {
  assert.match((await client.query('SELECT current_database() AS name')).rows[0].name, /^ehis_test_[a-f0-9]{32}$/);
  await client.query(`INSERT INTO patients (id,data)
    SELECT id, json_build_object('id',id,'name','Training registration '||i,'initials','T','dob','1984-05-01',
      'sex','Unknown','location',json_build_object('setting','Not in care'),'allergies','[]'::json,
      'conditions','[]'::json,'generated',true)::text
    FROM (SELECT i, 'REG-'||(1000000+i) id FROM generate_series(1,$1::int) i) p`, [users]);
}

export async function seedHospital({ client, db, databasePath, log }, { patients, accesses, users, expand }) {
  assert.match((await client.query('SELECT current_database() AS name')).rows[0].name, /^ehis_test_[a-f0-9]{32}$/);
  // One busy ward. Preserve the active visit when extending the historical cohort.
  await client.query(`UPDATE patients SET data=jsonb_set(jsonb_set(data::jsonb,'{location}',
    '{"setting":"Inpatient","ward":"Ward 4B","bed":null}'),'{dob}','"1988-03-19"')::text
    WHERE id BETWEEN 'SYN-0000021' AND 'SYN-0000060';
    UPDATE encounters SET data=(data::jsonb || '{"status":"Active","type":"Inpatient","location":"Ward 4B","end":null}'::jsonb)::text
    WHERE patient_id BETWEEN 'SYN-0000021' AND 'SYN-0000060' AND id LIKE 'VIS-%'`);
  await orderCases(client, users);
  if (expand) await extendHistory(client, log, patients);
  const { seal } = openSecurity(db, databasePath);
  const head = await client.query('SELECT id,hash FROM chart_access ORDER BY id DESC LIMIT 1');
  let previous = head.rows[0]?.hash ?? null;
  let id = Number(head.rows[0]?.id || 0);
  const base = Date.parse('2024-01-01T00:00:00Z');
  for (let start = 0; start < accesses; start += 5000) {
    if (expand && start % 100000 === 0) await storageCheck(client, 'hospital', true);
    const rows = [];
    for (let i = start; i < Math.min(start + 5000, accesses); i++) {
      const n = i % patients + 1;
      const patientId = n <= 20 ? 'GEN-' + String(n).padStart(6, '0') : 'SYN-' + String(n).padStart(7, '0');
      const user = (i + Math.floor(i / patients)) % users;
      const seenAt = base + i * 100;
      const data = JSON.stringify({ action: 'chart.opened', entityType: 'access', entityId: patientId, patientId,
        userId: 'load-' + user, userName: 'Training staff ' + user, role: user % 10 === 8 ? 'laboratory' : [5,6,7].includes(user % 10) ? 'nurse' : 'doctor',
        time: new Date(seenAt).toISOString(), seenAt, encounterId: null, before: null, after: { reason: 'treatment' } });
      previous = seal(previous, ++id, patientId, data);
      rows.push({ id, patient_id: patientId, data, hash: previous });
    }
    await client.query(`INSERT INTO chart_access (id,patient_id,data,hash)
      SELECT id,patient_id,data,hash FROM jsonb_to_recordset($1::jsonb) AS a(id bigint,patient_id text,data text,hash text)`, [JSON.stringify(rows)]);
    if ((start + rows.length) % 1000000 === 0) log({ signed: start + rows.length });
  }
  await client.query("SELECT setval(pg_get_serial_sequence('chart_access','id'),$1)", [id]);
  await client.query('ANALYZE chart_access');
  await client.query('ANALYZE patients; ANALYZE encounters; ANALYZE notes; ANALYZE lab_results; ANALYZE imaging_reports');
  const sizes = (await client.query(`SELECT relname, pg_total_relation_size(oid) AS bytes, reltuples::bigint AS estimated
    FROM pg_class WHERE relnamespace=current_schema()::regnamespace
    AND relname IN ('notes','lab_results','imaging_reports','encounters','patients','chart_access')`)).rows;
  log({ accesses, sizes });
}

// Expand the directory using bounded transactions. The first 20 GEN charts
// retain their 100 visits. All new rows reference an existing visit.
async function extendHistory(client, log, patients) {
  for (const [table, perPatient, payload] of [
    ['encounters', 30, "'type','Outpatient','status','Completed','start','2025-11-05T07:00:00Z','end','2025-11-05T07:30:00Z'"],
    ['notes', 50, "'title','Training note','kind','clinical','status','Signed','body','Fictional progress entry'"],
    ['lab_results', 100, "'status','Released','label','Training panel','values',json_build_object('sodium',140)"],
    ['imaging_reports', 5, "'status','Released','accession',item,'modality','ct','report',json_build_object('impression','Training result')"],
  ]) {
    const target = perPatient * patients;
    let count = Number((await client.query('SELECT count(*) FROM ' + table)).rows[0].count);
    const keys = table === 'encounters' ? 'patient_id,id' : 'id';
    for (; count < target;) {
      await storageCheck(client, 'hospital', true);
      const end = Math.min(target, count + 100000);
      await client.query('BEGIN');
      try {
        await client.query('ALTER TABLE ' + table + ' DISABLE TRIGGER USER');
        await client.query(`INSERT INTO ${table} (${keys},data)
          SELECT ${table === 'encounters' ? 'pid,' : ''}item,
            json_build_object('id',item,'patientId',pid,'time','2026-03-02T08:30:00Z',
              'encounterId','H-'||pid||'-'||(1+(i/$3::bigint)%9),${payload})::text
          FROM (SELECT i, 'SYN-'||lpad((21+i%$3::bigint)::text,7,'0') pid,
            'BULK-${table}-'||i item FROM generate_series($1::bigint,$2::bigint) i) batch`, [count + 1, end, patients - 20]);
        await client.query('ALTER TABLE ' + table + ' ENABLE TRIGGER USER');
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK'); throw e; }
      count = end;
      if (count % 1000000 === 0) log({ table, count });
    }
    assert.equal(Number((await client.query('SELECT count(*) FROM ' + table)).rows[0].count), target);
  }
}
