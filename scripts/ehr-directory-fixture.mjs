import assert from 'node:assert/strict';
import { generateData } from './ehr-generate.mjs';

// The caller owns a fresh test schema and connects before workers start.
export async function seedDirectory(client, db, sustained, log, patients = 1_000_000) {
  assert.match((await client.query('select current_database() as db')).rows[0].db, /^ehis_test_[a-f0-9]{32}$/);
  assert(Number.isInteger(patients) && patients >= 1000 && patients <= 1_000_000);
  log('started');
  // Fixture data only, before clients connect. Keep setup separate from runtime measurements.
  await client.query(`begin;
  alter table patients disable trigger user;
  alter table encounters disable trigger user;
  insert into patients (id,data)
  select id, json_build_object('id',id,'name','Training '||i,'initials','T','dob','1980-01-01','sex','Unknown','personalCode','98'||lpad(i::text,9,'0'),'location',json_build_object('setting','Not in care'),'allergies','[]'::json,'conditions','[]'::json,'generated',true)::text
  from (select i, 'SYN-'||lpad(i::text,7,'0') id from generate_series(21,${patients})i) p;
  alter table patients enable trigger user;
  insert into encounters (patient_id,id,data)
  select id,'VIS-'||i,json_build_object('id','VIS-'||i,'type','Outpatient','status','Completed','label','Training visit','start','2026-04-04T08:00:00Z','end','2026-04-04T08:30:00Z')::text
  from (select i, 'SYN-'||lpad(i::text,7,'0') id from generate_series(21,${patients})i) p;
  alter table encounters enable trigger user;
  commit; analyze patients; analyze encounters;`);
  log('directory generated');
  if (sustained) {
    // Bulk setup is separate from application timing. Keep all indexes and
    // restore user triggers in the same transaction before serving traffic.
    await client.query(`begin;
      alter table encounters disable trigger user;
      insert into encounters (patient_id,id,data)
      select id, visit, json_build_object('id',visit,'type','Outpatient','status','Completed',
        'label','Training visit','start',day||'T08:00:00Z','end',day||'T08:30:00Z')::text
      from (select id, 'H-'||id||'-'||n as visit, (date '2026-03-01'+n)::text as day
        from patients cross join generate_series(1,9) n) history;
      alter table encounters enable trigger user;
      commit; analyze encounters;`);
    log('visit history generated');
    await client.query(`begin;
      create temporary table historical as select id, 'H-'||id||'-'||n visit
        from (select id from patients order by rowid desc limit ${Math.min(12500,Math.floor(patients / 5))}) p cross join generate_series(1,8) n;
      alter table notes disable trigger user;
      alter table lab_results disable trigger user;
      alter table imaging_reports disable trigger user;
      insert into notes(id,data)
        select 'NOTE-'||visit,json_build_object('id','NOTE-'||visit,'patientId',id,'encounterId',visit,'kind','clinical',
          'title','Training note','time','2026-03-01T08:10:00Z','status','Signed','body','Fictional history')::text from historical;
      insert into lab_results(id,data)
        select 'LAB-'||visit,json_build_object('id','LAB-'||visit,'patientId',id,'encounterId',visit,
          'time','2026-03-01T08:20:00Z','status','Released','label','Training panel','values',json_build_object('sodium',140))::text from historical;
      insert into imaging_reports(id,data)
        select 'RAD-'||visit,json_build_object('id','RAD-'||visit,'patientId',id,'encounterId',visit,'modality','ct',
          'time','2026-03-01T08:30:00Z','status','Released','label','Training CT','accession','TEST-'||visit,
          'report',json_build_object('impression','Training result'))::text from historical;
      alter table notes enable trigger user;
      alter table lab_results enable trigger user;
      alter table imaging_reports enable trigger user;
      drop table historical;
      commit; analyze notes; analyze lab_results; analyze imaging_reports;`);
  }
  generateData(db, { patients: 20, encountersPerPatient: 100, notesPerEncounter: 2, full: false });
  await client.query(`insert into lab_results (id,data)
  select 'LAB-'||id, json_build_object('id','LAB-'||id,'patientId',patient_id,'encounterId',id,'time','2026-04-04T08:30:00Z','status','Released','label','Training panel','values',json_build_object('sodium',140))::text from encounters where patient_id like 'GEN-%';
  insert into imaging_reports (id,data)
  select 'RAD-'||id,json_build_object('id','RAD-'||id,'patientId',patient_id,'encounterId',id,'time','2026-04-04T08:30:00Z','status','Released','modality','ct','label','Training study','accession','TEST-'||id,'report',json_build_object('impression','Training result'))::text from encounters where patient_id like 'GEN-%'`);
  const totals = await client.query("select (select count(*) from patients) patients, (select count(*) from encounters) visits, (select count(*) from notes) notes, (select count(*) from lab_results) labs,(select count(*) from imaging_reports) imaging");
  assert.equal(Number(totals.rows[0].patients), patients);
  log(totals.rows[0]);
  return totals.rows[0];
}
