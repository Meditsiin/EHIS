import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createEhrApi} from '../server/ehr-api.mjs';
import {demoPassword} from '../server/ehr-security.mjs';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import {mayCompileNote, noteReadable, scopeNotes, scopeNoteValues, noteAudienceSql, noteAccessParameters} from '../ehr/note-access.js';

test('note-type policy combines with named audiences and SQL without hiding unrelated work items',()=>{
 const user={id:'reader',documentAccess:{clinical:'none',nursing:'read',consultation:'none'}};
 const clinical={id:'clinical-note',kind:'clinical',title:'Clinical entry',body:'Hidden',author:'Doctor'};
 const nursing={id:'nursing-note',kind:'nursing',title:'Nursing entry',body:'Visible',author:'Nurse',canEdit:true,canSign:true};
 const privateNote={...nursing,id:'private-note',audience:'author-and-named',authorId:'other',allowedUserIds:[]};
 assert.equal(noteReadable(clinical,user),false);
 assert.equal(noteReadable(nursing,user),true);
 assert.equal(noteReadable(privateNote,user),false);
 assert.equal(noteReadable({...privateNote,allowedUserIds:['reader']},user),true);
 assert.equal(noteReadable({...clinical,kind:'legacy-type'},user),false,'Legacy and absent kinds use clinical access');
 const task={id:'task',kind:'consultation',body:'Work item',authorId:'other',label:'Consultation work'};
 const value=scopeNoteValues({notes:[clinical,nursing,privateNote],tasks:[task]},user);
 assert.deepEqual(value.tasks,[task]);
 assert.equal(value.notes.length,1);
 assert.equal(value.notes[0].canEdit,false);
 assert.equal(value.notes[0].canSign,false);
 const message=scopeNoteValues({id:'message',system:'tis',exchange:'document',request:'Stored narrative',response:'Stored result',input:{text:'Stored narrative'},envelope:{id:'stored'},status:'Failed'},user);
 assert.deepEqual(message,{id:'message',system:'tis',exchange:'document',status:'Failed'},'Document-only restrictions also remove unstructured message payloads');
 const scoped=scopeNotes({records:[{patient:{id:'patient'},notes:[clinical,nursing,privateNote],events:[{id:'event',noteId:clinical.id},{id:'visible-event',noteId:nursing.id}]}]},user);
 assert.deepEqual(scoped.records[0].notes.map(item=>item.id),[nursing.id]);
 assert.deepEqual(scoped.records[0].events.map(item=>item.id),['visible-event']);
 const db=new PostgresDatabase(':memory:');
 try{
  db.exec('CREATE TABLE notes (data TEXT); CREATE TABLE referrals (data TEXT)');
  const insert=db.prepare('INSERT INTO notes VALUES (?)');
  for(const note of [clinical,nursing,privateNote,{...clinical,id:'legacy-note',kind:'legacy-type'},{...clinical,id:'kindless-note',kind:undefined}])insert.run(JSON.stringify(note));
  const rows=db.prepare(`SELECT ehr_text(data,'$.id') AS id FROM notes WHERE ${noteAudienceSql()}`).all(noteAccessParameters(user));
  assert.deepEqual(rows.map(item=>item.id),[nursing.id]);
  assert.equal(db.prepare(`SELECT count(*) AS n FROM notes WHERE ${noteAudienceSql()}`).get(noteAccessParameters({id:'reader'})).n,4,'Default roles keep legacy document visibility while named audiences remain private');
  const referral = { id: 'REF-1', targetType: 'colleague', targetId: 'reader', noteId: 'reply',
    forwards: [{ from: { targetType: 'specialty', targetId: 'psychiatry' } }] };
  db.prepare('INSERT INTO referrals VALUES (?)').run(JSON.stringify(referral));
  const privateRows = [
    { ...clinical, id: 'legacy-psychiatry', authorId: 'demo-psychiatrist' },
    ...['medical-history', 'admission', 'capacity', 'outpatient', 'emergency', 'day-care', 'telephone-advice', 'procedure'].map(kind =>
      ({ ...clinical, id: 'legacy-' + kind, kind, authorId: 'demo-psych-resident' })),
    { ...clinical, id: 'legacy-addendum', addendumTo: 'legacy-psychiatry' },
    { ...clinical, id: 'legacy-copy', copiedFrom: { id: 'legacy-addendum' } },
    { ...clinical, kind: 'consultation', id: 'legacy-resident', authorId: 'demo-psych-resident' },
    { ...clinical, kind: 'consultation', id: 'reply' },
    { ...clinical, kind: 'consultation', id: 'reply-extra', addendumTo: 'reply' },
    { ...clinical, id: 'copy', copiedFrom: { id: 'reply' } },
    { ...clinical, id: 'copy-again', copiedFrom: { id: 'copy' } },
    { ...clinical, kind: 'consultation', id: 'draft', pendingReferralId: referral.id },
    { ...clinical, kind: 'consultation', id: 'new', sourceServices: ['psychiatry'] },
  ];
  for (const note of privateRows) insert.run(JSON.stringify(note));
  const assistant = { id: 'observer', documentAccess: { psychiatry: 'none', consultation: 'read' } };
  assert.equal(mayCompileNote(privateRows.find(note => note.kind === 'medical-history')), false);
  assert.equal(noteReadable({ ...clinical, kind: 'patient-instructions', authorId: 'demo-psychiatrist' }, assistant), true);
  const visible = scopeNotes({ records: [{ notes: [...privateRows, nursing], events: [{ referralId: referral.id }, { noteId: 'reply-extra' }] }], referrals: [referral] }, assistant);
  assert.deepEqual(visible.records[0].notes.map(item => item.id), [nursing.id]);
  assert.deepEqual(visible.records[0].events, []);
  assert.deepEqual(visible.referrals, []);
  const ids = db.prepare(`SELECT ehr_text(data,'$.id') AS id FROM notes WHERE ${noteAudienceSql()}`).all(noteAccessParameters(assistant));
  assert.equal(ids.length, 4);
  assert.ok(privateRows.every(note => !ids.some(row => row.id === note.id)));
 }finally{db.close();}
});

test('raw interface details, downloads and retries require unrestricted field and note visibility',async()=>{
 const api=createEhrApi({databasePath:':memory:'}),server=http.createServer(async(req,res)=>{if(!await api.handle(req,res))res.writeHead(404).end();});
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin=`http://127.0.0.1:${server.address().port}/api/ehr`;
 const as=id=>{let cookie;return async(route,method='GET',body)=>{
  if(!cookie){const login=await fetch(origin+'/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:id,password:demoPassword})});assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];}
  const response=await fetch(origin+route,{method,headers:{Cookie:cookie,'Content-Type':'application/json','X-Demo-Role':'clinician'},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  return {status:response.status,data:response.headers.get('content-type').includes('json')?await response.json():await response.text()};
 };};
 const admin=as('demo-andres');
 try{
  assert.equal((await admin('/admin/interfaces/rr','PUT',{mode:'Simulated outage',vendor:null,launchUrl:''})).status,200);
  const sent=await admin('/interop/exchange','POST',{type:'rr-person',patientId:'DEMO-2051',input:{},clientRef:'policy-raw'});assert.equal(sent.status,200,JSON.stringify(sent.data));
  const message=sent.data.interop.messages.find(item=>item.clientRef==='policy-raw');assert.equal(message.status,'Failed');
  assert.equal((await admin(`/interface-messages/${message.id}`)).status,200);
  assert.equal((await admin(`/interface-messages/${message.id}?download=1`)).status,200);
  assert.equal((await admin(`/interface-messages/${message.id}/retry`,'POST',{})).status,200);
  const role={label:'Limited note reader',basedOn:'doctor',permissions:['exportRecord'],adGroup:'',idleMinutes:null,documentAccess:{clinical:'none'}};
  assert.equal((await admin('/admin/roles/limited-note-reader','PUT',role)).status,200);
  assert.equal((await admin('/admin/users/demo-siim','PUT',{roles:['limited-note-reader'],admin:false,headOf:null,grants:[],revokes:[],idleMinutes:null})).status,200);
  const reader=as('demo-siim');
  assert.equal((await reader(`/interface-messages/${message.id}`)).status,403);
  assert.equal((await reader(`/interface-messages/${message.id}?download=1`)).status,403);
  assert.equal((await reader(`/interface-messages/${message.id}/retry`,'POST',{})).status,403);
  const metadata=(await reader('/workspace')).data.interop.messages.find(item=>item.id===message.id);
  assert.equal(metadata.status,'Failed');assert.equal(metadata.request,undefined);assert.equal(metadata.response,undefined);assert.equal(metadata.input,undefined);
 }finally{await new Promise(resolve=>server.close(resolve));api.close();}
});

test('private note audiences protect narrative, old versions, addenda, searches, statistics and exports', async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'ehr-note-audience-')),api=createEhrApi({databasePath:path.join(dir,'ehr')});
 const server=http.createServer(async(req,res)=>{if(!await api.handle(req,res))res.writeHead(404).end();});server.listen(0,'127.0.0.1');await once(server,'listening');const origin=`http://127.0.0.1:${server.address().port}/api/ehr`;
 const as=id=>{let cookie;return async(route,method='GET',body)=>{if(!cookie){const r=await fetch(origin+'/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:id,password:demoPassword})});cookie=r.headers.get('set-cookie').split(';')[0];}const response=await fetch(origin+route,{method,headers:{Cookie:cookie,'Content-Type':'application/json','X-Demo-Role':'clinician'},...(body?{body:JSON.stringify(body)}:{})});const text=await response.text();return {status:response.status,data:JSON.parse(text),text};};};
 const author=as('demo-siim'),other=as('demo-andres'),reader=as('demo-jaana'),patientId='DEMO-2048',token='confidentialtherapyuniquetoken';
 try{
  await author(`/patients/${patientId}/access`,'POST',{reason:{kind:'treatment'}});
  const spec={dataset:'notes',from:'2026-12-04',to:'2026-12-04',measure:'count',groupBy:'none',filterField:null,filterValue:''};
  const count=async client=>{const x=await client('/reports/run','POST',{spec});assert.equal(x.status,200,x.text);return x.data.total;};
  const before=await count(other);
  let response=await author('/notes','POST',{patientId,encounterId:'current',kind:'clinical',body:token,audience:'author-and-named',allowedUserIds:['demo-jaana']});assert.equal(response.status,200,response.text);
  let note=response.data.records.find(r=>r.patient.id===patientId).notes.find(n=>n.body===token);assert.ok(note);
  assert.ok((await reader('/workspace')).text.includes(token),'The named nurse sees the body');
  assert.equal((await other('/workspace')).text.includes(token),false,'The administrator is not automatically in the selected audience');
  assert.equal((await other('/search?q='+token)).data.total,0);
  assert.equal((await author('/search?q='+token)).data.total,1);
  assert.equal(await count(other),before);assert.equal(await count(author),before+1);
  for(const route of [`/patients/${patientId}/history`,`/patients/${patientId}/extract`,'/ops/downtime',`/fhir/DocumentReference?patient=${patientId}`,`/patients/${patientId}/hl7`,'/admin/audit?format=json']){const result=await other(route);assert.equal(result.status,200,route+' '+result.text);assert.equal(result.text.includes(token),false,route+' must not expose the private narrative');}
  assert.equal((await other(`/notes/${note.id}/addendum`,'POST',{body:'Forbidden copy of '+token})).status,403);
  response=await reader(`/notes/${note.id}/addendum`,'POST',{body:'Reader addendum '+token});assert.equal(response.status,200,response.text);
  assert.ok((await author('/workspace')).text.includes('Reader addendum'),'The original author remains a reader of inherited addenda');
  response=await reader('/notes','POST',{patientId,encounterId:'current',kind:'nursing',body:'Copied '+token,copiedFrom:note.id,copyReviewed:true,audience:'all-clinical',allowedUserIds:[]});assert.equal(response.status,200,response.text);assert.equal((await other('/workspace')).text.includes(token),false,'Copy forward cannot silently widen the original audience');
  response=await author(`/notes/${note.id}`,'PUT',{body:token+' revised',audience:'author-and-named',allowedUserIds:[],expectedVersion:note.version});assert.equal(response.status,200,response.text);
  const remaining=(await reader('/workspace')).data.records.find(r=>r.patient.id===patientId);assert.ok(!remaining.notes.some(n=>n.id===note.id),'Removing a reader hides the original note');const history=(await reader(`/patients/${patientId}/history`)).data.history;assert.ok(!history.some(entry=>entry.entityType==='note'&&entry.entityId===note.id),'Original private revisions are hidden too');
 }finally{await new Promise(resolve=>server.close(resolve));api.close();await rm(dir,{recursive:true,force:true});}
});


test('automatic discharge and nursing handovers cannot widen private note audiences',async()=>{
 const {patientRecords}=await import('../ehr/model.js'),{caseItems}=await import('../ehr/discharge.js'),{handoverSections}=await import('../ehr/nursing.js');
 const record=structuredClone(patientRecords[0]),body='Private admission and nursing narrative';
 for(const kind of ['admission','nursing'])record.notes.push({id:'private-'+kind,kind,encounterId:'current',audience:'author-and-named',authorId:'demo-andres',allowedUserIds:['demo-jaana'],time:'2026-12-04T10:00:00+02:00',body,status:'Signed'});
 assert.ok(!JSON.stringify(caseItems(record,'current')).includes(body));
 assert.ok(!JSON.stringify(handoverSections(record,{entries:[],since:'2026-12-04T00:00:00+02:00'})).includes(body));
});

test('psychiatric notes are closed to care assistants, the records office and billing, and open to clinicians', async () => {
  const { resolveAccess, builtInRoles } = await import('../ehr/permissions.js');
  const note = { id: 'psy', kind: 'psychiatry', title: 'Psychiatric note', body: 'Mental state', author: 'Psychiatrist' };
  const reader = role => ({ id: role, ...resolveAccess([role], builtInRoles) });
  for (const role of ['care-assistant', 'records-office', 'billing']) assert.equal(noteReadable(note, reader(role)), false, role);
  for (const role of ['doctor', 'nurse', 'resident']) assert.equal(noteReadable(note, reader(role)), true, role);
  assert.equal(noteReadable({ ...note, kind: 'social-work' }, reader('care-assistant')), false, 'The sitter does not read the social work note');
  assert.equal(noteReadable({ ...note, kind: 'social-work' }, reader('records-office')), true);
  // A role saved before the note type existed keeps its saved levels and takes the seeded level for the new type.
  const { savedBuiltInRole } = await import('../ehr/permissions.js');
  const sitter = builtInRoles.find(role => role.id === 'care-assistant');
  const saved = savedBuiltInRole(sitter, { permissions: ['recordVitals'], rightsVersion: 2, documentAccess: { clinical: 'none' } });
  const savedReader = { id: 'sitter', ...resolveAccess([sitter.id], [saved]) };
  assert.equal(noteReadable(note, savedReader), false);
  assert.equal(noteReadable({ ...note, kind: 'clinical' }, savedReader), false);
  assert.equal(noteReadable({ ...note, kind: 'nursing' }, savedReader), true);
});
