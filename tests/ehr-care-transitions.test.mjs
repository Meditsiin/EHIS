import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { startEhr } from '../scripts/clinical-review/harness.mjs';
import { isCurrentMedication, getDemoNow } from '../ehr/model.js';
import { nursingSummarySent, openDischargeDelay } from '../ehr/care-transitions-view.js';
import { caseItems, draftSections, documentSections, epicrisisCandidates, defaultSelection } from '../ehr/discharge.js';
const maya='DEMO-2048',at='2026-12-04T10:30:00+02:00';
const good=response=>{assert.equal(response.status,200,response.data.error);return response.data;};

test('care transfers require acceptance and a complete current order review; normal stop and cancellation guards stay atomic',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres'),nurse=ehr.client('demo-jaana');
  let data=good(await doctor('/care-transitions','POST',{patientId:maya,kind:'Transfer',targetWard:'ICU',targetBed:null,careLevel:3,reason:'Reviewed escalation',handover:'Medical transfer summary',nursingHandover:'Nursing transfer summary',receivingUserId:'demo-siim',receivingNurseId:'demo-jaana'}));let row=data.careTransitions.rows.at(-1);
  assert.equal((await doctor(`/care-transitions/${row.id}/complete`,'POST',{expectedVersion:row.version})).status,409);
  assert.equal((await nurse(`/care-transitions/${row.id}/accept`,'POST',{expectedVersion:row.version})).status,403);
  data=good(await nurse(`/care-transitions/${row.id}/acknowledge-nursing`,'POST',{expectedVersion:row.version}));
  row=data.careTransitions.rows.find(r=>r.id===row.id);
  assert.equal(row.status,'Requested');
  assert.equal(data.tasks.find(t=>t.id===row.taskId).status,'open');
  assert.equal(data.tasks.find(t=>t.id===row.nursingTaskId).status,'done');
  data=good(await ehr.client('demo-siim')(`/care-transitions/${row.id}/accept`,'POST',{expectedVersion:row.version}));row=data.careTransitions.rows.find(r=>r.id===row.id);
  const before=data.records.find(r=>r.patient.id===maya),meds=before.medications.filter(isCurrentMedication).map(m=>m.id),tasks=data.tasks.filter(t=>t.patientId===maya&&t.status==='open').map(t=>t.id);
  const review={expectedVersion:row.version,reconciled:true,continueMedicationIds:meds,stopMedicationIds:[],continueTaskIds:tasks,stopTaskIds:[]};
  data=good(await doctor('/tasks','POST',{patientId:maya,assignedTo:'demo-jaana',label:'Review changed transfer chart',body:'Review this newly added task',dueAt:at,priority:'High'}));
  const added=data.tasks.at(-1);assert.equal((await doctor(`/care-transitions/${row.id}/complete`,'POST',review)).status,409,'An order added after the draft must be reconciled too');
  assert.equal((await doctor('/workspace')).data.records.find(r=>r.patient.id===maya).patient.location.ward,before.patient.location.ward);
  const stop=meds.find(id=>before.medications.find(m=>m.id===id).drugId==='omeprazole');
  Object.assign(review,{continueMedicationIds:meds.filter(id=>id!==stop),stopMedicationIds:[stop],stopTaskIds:[added.id]});
  assert.equal((await nurse(`/care-transitions/${row.id}/complete`,'POST',review)).status,403,'A nurse cannot discontinue prescriptions');
  data=good(await doctor(`/care-transitions/${row.id}/complete`,'POST',review));
  const patient=data.records.find(r=>r.patient.id===maya);assert.equal(patient.patient.location.ward,'ICU');assert.equal(patient.patient.careProfile,'Intensive care');
  assert.equal(patient.medications.find(m=>m.id===stop).status,'Stopped');assert.equal(data.tasks.find(t=>t.id===added.id).status,'Cancelled');
  const moved=data.careTransitions.rows.find(r=>r.id===row.id);assert.equal(moved.accepted.by,'Siim Pärn');assert.equal(moved.nursingAcknowledged.by,'Jaana Ilves');assert.equal(moved.completed.by,'Andres Mägi');assert.equal(moved.reconciliation.continueMedicationIds.length+1,meds.length);
  assert.equal((await doctor(`/care-transitions/${row.id}/complete`,'POST',review)).status,409,'Stale transfer cannot replay treatment changes');
  data=good(await doctor('/care-transitions','POST',{patientId:maya,kind:'Level change',targetWard:'ICU',targetBed:null,careLevel:2,reason:'Same-ward step-down',handover:'Level II medical and nursing plan',receivingUserId:'demo-siim'}));let level=data.careTransitions.rows.at(-1);
  data=good(await ehr.client('demo-siim')(`/care-transitions/${level.id}/accept`,'POST',{expectedVersion:level.version}));level=data.careTransitions.rows.find(row=>row.id===level.id);
  data=good(await doctor(`/care-transitions/${level.id}/complete`,'POST',{expectedVersion:level.version,reconciled:true,continueMedicationIds:data.records.find(r=>r.patient.id===maya).medications.filter(isCurrentMedication).map(m=>m.id),stopMedicationIds:[],continueTaskIds:data.tasks.filter(t=>t.patientId===maya&&t.status==='open').map(t=>t.id),stopTaskIds:[]}));
  assert.equal(data.careTransitions.rows.find(row=>row.id===level.id).status,'Completed','A change of level can keep the same physical ward and profile');
 }finally{await ehr.close();}
});

test('a named off-team doctor receives and acknowledges a result after discharge, with its owner retained in the signed summary',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres'),owner=ehr.client('demo-siim'),lab=ehr.client('demo-anneli','laboratory');
  let data=good(await doctor('/patients','POST',{unknown:true,sex:'Male',age:60,name:'Pending response test'}));const id=data.records.at(-1).patient.id;
  data=good(await doctor(`/patients/${id}/encounters`,'POST',{type:'Inpatient',ward:'Ward 3A',bed:null,reason:'Pending pathology',responsibleUserId:'demo-andres'}));const encounter=data.records.find(r=>r.patient.id===id).encounters.at(-1);
  // A discharge summary needs at least one diagnosis to be signed.
  data=good(await doctor('/diagnoses','POST',{patientId:id,encounterId:encounter.id,code:'K80.2',kind:'Main',certainty:'Confirmed',onset:null,status:'Active',onProblemList:false}));
  data=good(await doctor('/orders','POST',{patientId:id,encounterId:encounter.id,testIds:['histology'],timing:'now',priority:'routine'}));const order=data.orders.at(-1),workId=`order:${id}:${order.id}`;
  data=good(await doctor('/care-transitions','POST',{patientId:id,kind:'Pending result',orderId:order.id,responsibleId:'demo-siim',dueAt:'2026-12-11T10:00:00+02:00',reason:'Review pathology and contact patient'}));const row=data.careTransitions.rows.at(-1);
  const sections=draftSections(caseItems(data.records.find(r=>r.patient.id===id),encounter.id));for(const [key]of documentSections.epicrisis)sections[key]||='Reviewed.';
  assert.match(sections.recommendations,/Siim/);assert.match(sections.recommendations,new RegExp(order.id));
  good(await doctor('/discharge-documents','POST',{patientId:id,encounterId:encounter.id,kind:'epicrisis',sections,...defaultSelection(epicrisisCandidates(data.records.find(r=>r.patient.id===id),encounter.id)),sign:true}));
  good(await doctor(`/patients/${id}/encounters/${encounter.id}/discharge`,'POST',{destination:'Home',confirmWarnings:true}));
  data=good(await owner('/workspace'));assert.equal(data.records.find(r=>r.patient.id===id).restricted,undefined,'Server-attributed task assignment grants the treatment relationship');assert.ok(data.tasks.some(t=>t.id===row.taskId&&t.assignedById==='demo-andres'));
  assert.equal((await owner(`/care-transitions/${row.id}/complete`,'POST',{expectedVersion:row.version,followUp:'Reviewed'})).status,409,'A pending report cannot be acknowledged early');
  const task=data.tasks.find(t=>t.id===row.taskId);
  assert.equal((await owner(`/tasks/${row.taskId}/complete`,'POST',{expectedVersion:task.version,outcome:'Reviewed'})).status,409,'A generic task action cannot close an unseen pending result');
  assert.equal(task.careTransitionId,row.id,'The task opens the linked result, not a generic outcome box');
  for(const status of ['Collected','Specimen received','In progress'])good(await lab('/staff','POST',{id:workId,patientId:id,role:'laboratory',status}));
  good(await lab(`/lab-results/${encodeURIComponent(workId)}/release`,'POST',{patientId:id,expectedVersion:0,report:{specimen:'Biopsy',macroscopy:'One labelled sample.',microscopy:'Demo finding.',conclusion:'Demo pathology result.'}}));
  data=good(await owner('/workspace'));assert.equal(data.careTransitions.rows.find(r=>r.id===row.id).resultReady,true);
  data=good(await owner(`/care-transitions/${row.id}/complete`,'POST',{expectedVersion:row.version,expectedResultId:workId,expectedResultVersion:1,followUp:'Result reviewed; patient contacted and follow-up arranged.'}));
  assert.equal(data.careTransitions.rows.find(r=>r.id===row.id).status,'Completed');assert.equal(data.tasks.find(t=>t.id===row.taskId).status,'done');assert.ok(data.acknowledgements.some(ack=>ack.sourceId===workId&&ack.userId==='demo-siim'));
 }finally{await ehr.close();}
});

test('pending-result completion reuses an existing acknowledgement only for its exact version',async()=>{
 for(const amended of [false,true]){
  const ehr=await startEhr();try{
   const doctor=ehr.client('demo-andres'),owner=ehr.client('demo-siim'),lab=ehr.client('demo-anneli','laboratory');
   let data=good(await doctor('/orders','POST',{patientId:maya,encounterId:'current',testIds:['histology'],timing:'now',priority:'routine'}));
   const order=data.orders.at(-1),workId=`order:${maya}:${order.id}`;
   data=good(await doctor('/care-transitions','POST',{patientId:maya,kind:'Pending result',orderId:order.id,responsibleId:'demo-siim',dueAt:'2026-12-11T10:00:00+02:00',reason:'Review pathology'}));const row=data.careTransitions.rows.at(-1);
   for(const status of ['Collected','Specimen received','In progress'])good(await lab('/staff','POST',{id:workId,patientId:maya,role:'laboratory',status}));
   const report={specimen:'Biopsy',macroscopy:'One sample',microscopy:'Finding',conclusion:'Initial result'};
   data=good(await lab(`/lab-results/${encodeURIComponent(workId)}/release`,'POST',{patientId:maya,expectedVersion:0,report}));
   data=good(await doctor('/acknowledgements','POST',{sourceType:'lab',sourceId:workId,comment:'Original acknowledgement'}));
   const original=data.acknowledgements.find(ack=>ack.sourceId===workId);assert.equal(original.userId,'demo-andres');
   if(amended)good(await lab(`/lab-results/${encodeURIComponent(workId)}/amend`,'POST',{patientId:maya,expectedVersion:1,report:{...report,conclusion:'Amended result'},reason:'Correction'}));
   assert.equal((await owner(`/care-transitions/${row.id}/complete`,'POST',{expectedVersion:row.version+1,followUp:'Reviewed'})).status,409,'Stale version remains blocked');
   assert.equal((await doctor(`/care-transitions/${row.id}/complete`,'POST',{expectedVersion:row.version,followUp:'Reviewed'})).status,403,'Only assigned owner may complete');
   assert.equal((await owner(`/care-transitions/${row.id}/complete`,'POST',{expectedVersion:row.version,followUp:''})).status,400,'Follow-up remains required');
   const complete = review => owner(`/care-transitions/${row.id}/complete`,'POST',{expectedVersion:row.version,followUp:'Reviewed and follow-up arranged',...review});
   const displayed = good(await owner('/workspace')).careTransitions.rows.find(item=>item.id===row.id);
   assert.equal(displayed.resultId, workId);
   assert.equal(displayed.resultVersion, amended ? 2 : 1);
   const review = {expectedResultId:displayed.resultId,expectedResultVersion:displayed.resultVersion};
   assert.equal((await complete({})).status,409);
   assert.equal((await complete({...review,expectedResultId:'other'})).status,409);
   if(amended){
    assert.equal((await complete({...review,expectedResultVersion:1})).status,409,'An amendment arrived while the report was open');
    const unchanged=good(await owner('/workspace'));
    assert.equal(unchanged.tasks.find(item=>item.id===row.taskId).status,'open');
    assert.equal(unchanged.acknowledgements.filter(item=>item.sourceId===workId).length,1);
   }
   data=good(await complete(review));
   assert.equal(data.careTransitions.rows.find(item=>item.id===row.id).resultVersion,displayed.resultVersion);
   assert.equal(data.careTransitions.rows.find(item=>item.id===row.id).status,'Completed');
   assert.equal(data.tasks.find(item=>item.id===row.taskId).status,'done');
   const acks=data.acknowledgements.filter(ack=>ack.sourceId===workId);
   assert.deepEqual(acks.find(ack=>ack.id===original.id),original,'Original author and comment remain unchanged');
   assert.equal(acks.length,amended?2:1);
   if(amended)assert.ok(acks.some(ack=>ack.sourceVersion===2&&ack.userId==='demo-siim'));
  }finally{await ehr.close();}
 }
});

test('departure at the patient request requires explanations and a follow-up plan, and transport records every handover event',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres'),nurse=ehr.client('demo-jaana');
  assert.equal((await doctor(`/patients/${maya}/encounters/current/discharge`,'POST',{destination:'At own request',confirmWarnings:true})).status,400);
  let data=good(await doctor(`/patients/${maya}/encounters/current/discharge`,'POST',{destination:'At own request',confirmWarnings:true,explanations:'Alternatives and risks explained',followUp:'Return if symptoms worsen; family doctor follow-up.'}));
  const encounter=data.records.find(r=>r.patient.id===maya).encounters.find(e=>e.id==='current');assert.equal(encounter.dischargeDestination,'At own request');assert.match(encounter.followUp,/family doctor/);
  data=good(await nurse('/transports','POST',{patientId:maya,mode:'Stretcher',from:'Ward 4B',to:'Hiiu aftercare',time:'2026-12-04T11:00:00+02:00',oxygen:true,isolation:true,attendant:true}));let tr=data.records.find(r=>r.patient.id===maya).transports.at(-1);
  assert.equal((await nurse(`/transports/${tr.id}/status`,'POST',{expectedVersion:1,status:'Done'})).status,409);
  for(const status of ['Accepted','Departed','Done']){data=good(await nurse(`/transports/${tr.id}/status`,'POST',{status,expectedVersion:tr.version}));tr=data.records.find(r=>r.patient.id===maya).transports.find(t=>t.id===tr.id);}
  assert.deepEqual(tr.timeline.map(e=>e.status),['Booked','Accepted','Departed','Done']);assert.equal(tr.oxygen,true);assert.equal(tr.isolation,true);assert.equal(tr.attendant,true);assert.ok(tr.timeline.every(e=>e.by==='Jaana Ilves'&&e.at));
 }finally{await ehr.close();}
});


test('provider transfer retains source encounter on observations, their chart events and later error marking',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres');let data=good(await doctor('/patients','POST',{unknown:true,name:'Provider observation continuity',sex:'Male',age:60}));const id=data.records.at(-1).patient.id;
  data=good(await doctor(`/patients/${id}/encounters`,'POST',{type:'Inpatient',ward:'Ward 4B',bed:null,reason:'Observation provenance',responsibleUserId:'demo-andres'}));let encounter=data.records.find(row=>row.patient.id===id).encounters.at(-1);
  data=good(await doctor(`/patients/${id}/encounters/${encounter.id}/provider-transfer`,'POST',{providerId:'lakeside',ward:'Ward 4B',bed:null,reason:'Source provider admission',responsibleUserId:'demo-andres'}));encounter=data.records.find(row=>row.patient.id===id).encounters.find(row=>row.status==='Active');
  data=good(await doctor('/vitals','POST',{patientId:id,round:null,time:data.now,values:{heartRate:80}}));const vitals=data.records.find(row=>row.patient.id===id).vitals.at(-1);
  assert.equal(vitals.encounterId,encounter.id);assert.equal(vitals.providerId,'lakeside');
  data=good(await doctor(`/patients/${id}/encounters/${encounter.id}/provider-transfer`,'POST',{providerId:'central',ward:'Ward 4B',bed:null,reason:'Receiving provider',responsibleUserId:'demo-andres'}));
  const patient=data.records.find(row=>row.patient.id===id);assert.equal(patient.vitals.find(row=>row.id===vitals.id).encounterId,encounter.id);assert.equal(patient.events.find(row=>row.id===`vitals-${vitals.id}`).encounterId,encounter.id);
  const revision=(await doctor(`/patients/${id}/history`)).data.history.find(row=>row.entityId===vitals.id);data=good(await doctor(`/revisions/${revision.id}/revert`,'POST',{}));const corrected=data.records.find(row=>row.patient.id===id).vitals.find(row=>row.id===vitals.id);
  assert.equal(corrected.status,'Entered in error');assert.equal(corrected.encounterId,encounter.id);assert.equal(corrected.providerId,'lakeside');
 }finally{await ehr.close();}
});


test('a discharge barrier validates the missed departure and counts elapsed bed days without rounding a new delay to one day',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres'),body={patientId:maya,kind:'Discharge delay',delayReason:'Awaiting care placement',delayedSince:'2026-12-03T10:00:00+02:00',reason:'Aftercare placement delayed',responsibleId:'demo-andres',dueAt:'2026-12-05T10:00:00+02:00'};
  assert.equal((await doctor('/care-transitions','POST',{...body,delayReason:'Unknown'})).status,400);
  assert.equal((await doctor('/care-transitions','POST',{...body,delayedSince:'2026-12-05T10:00:00+02:00'})).status,400);
  assert.equal((await doctor('/care-transitions','POST',{...body,delayedSince:'2026-11-01T10:00:00+02:00'})).status,400);
  let data=good(await doctor('/care-transitions','POST',body));assert.equal(data.careTransitions.flow.barriers[0].delayReason,body.delayReason);assert.ok(data.careTransitions.flow.barriers[0].excessDays>1);
  data=good(await doctor('/care-transitions','POST',{...body,delayedSince:data.now}));assert.equal(data.careTransitions.flow.barriers.at(-1).excessDays,0);
 }finally{await ehr.close();}
});

test('administrator-configured Aftercare fields are checked and kept on the aftercare referral',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres');
  let data=(await doctor('/workspace')).data;
  data=good(await doctor('/order-config/fields','POST',{items:[...data.orderConfig.fields,{label:'Funding decision',form:'Aftercare',type:'Text',required:'Yes'}],expectedVersion:data.orderConfig.versions.fields}));
  const body={patientId:maya,kind:'Aftercare',targetWard:'Nursing home',reason:'Nursing care',handover:'Wound care'};
  assert.equal((await doctor('/care-transitions','POST',body)).status,400,'A required configured field must be filled');
  assert.equal((await doctor('/care-transitions','POST',{...body,kind:'Transfer',targetWard:'ICU',fields:{'Funding decision':'Yes'}})).status,400,'Only the aftercare referral takes these fields');
  data=good(await doctor('/care-transitions','POST',{...body,fields:{'Funding decision':'Approved by the health board'}}));
  assert.deepEqual(data.careTransitions.rows.at(-1).fields,{'Funding decision':'Approved by the health board'});
 }finally{await ehr.close();}
});

test('patient flow lists bed bookings arriving by tomorrow as scheduled admissions',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres');
  let data=good(await doctor('/patients','POST',{unknown:true,sex:'Female',age:50,name:'Elective flow test'}));const id=data.records.at(-1).patient.id;
  data=good(await doctor('/bed-bookings','POST',{patientId:id,ward:'Ward 4A',bed:'22',from:'2026-12-05',nights:2,reason:'Elective work-up'}));
  const scheduled=(await doctor('/workspace')).data.careTransitions.flow.scheduled;
  assert.deepEqual(scheduled.filter(row=>row.patientId===id).map(row=>[row.ward,row.bed,row.from]),[['Ward 4A','22','2026-12-05']]);
 }finally{await ehr.close();}
});

test('a level change reviews open monitoring orders and restrictions; unticked ones end, the rest continue',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres'),nurse=ehr.client('demo-jaana');
  let data=good(await doctor('/service-orders','POST',{patientId:maya,encounterId:'current',serviceId:'services-urine-monitor',priority:'Routine',plannedAt:null}));const monitor=data.serviceOrders.at(-1);
  data=good(await doctor('/care-transitions','POST',{patientId:maya,kind:'Level change',targetWard:'Ward 4B',targetBed:null,careLevel:0,monitoringHours:8,reason:'Step-down',handover:'Ward plan',receivingUserId:'demo-siim',receivingNurseId:'demo-jaana'}));let row=data.careTransitions.rows.at(-1);
  data=good(await nurse(`/care-transitions/${row.id}/acknowledge-nursing`,'POST',{expectedVersion:row.version}));row=data.careTransitions.rows.find(r=>r.id===row.id);
  data=good(await ehr.client('demo-siim')(`/care-transitions/${row.id}/accept`,'POST',{expectedVersion:row.version}));row=data.careTransitions.rows.find(r=>r.id===row.id);
  const record=data.records.find(r=>r.patient.id===maya),review=record.transitionReview;
  assert.ok(review.some(item=>item.id===monitor.id&&item.kind==='service'),'The open monitoring order is listed');assert.ok(review.some(item=>item.kind==='diet'),'The active diet order is listed');
  const base={expectedVersion:row.version,reconciled:true,continueMedicationIds:record.medications.filter(isCurrentMedication).map(m=>m.id),stopMedicationIds:[],continueTaskIds:data.tasks.filter(t=>t.patientId===maya&&t.status==='open').map(t=>t.id),stopTaskIds:[]};
  assert.equal((await doctor(`/care-transitions/${row.id}/complete`,'POST',{...base,continueOrderIds:[],stopOrderIds:[monitor.id]})).status,409,'A client that lists both sides must cover every item');
  data=good(await doctor(`/care-transitions/${row.id}/complete`,'POST',{...base,stopOrderIds:[monitor.id]}));
  assert.equal(data.tasks.find(t=>t.label==='Observations after transfer').assignedTo,'demo-jaana');
  assert.equal(data.serviceOrders.find(o=>o.id===monitor.id).status,'Cancelled');
  assert.deepEqual(data.records.find(r=>r.patient.id===maya).patient.observationTimes.map(slot=>slot.time),['06:00','14:00','22:00'],'The monitoring interval sets the planned observation rounds');
  const done=data.careTransitions.rows.find(r=>r.id===row.id).reconciliation;assert.deepEqual(done.stopOrderIds,[monitor.id]);assert.ok(done.continueOrderIds.some(id=>review.find(item=>item.id===id)?.kind==='diet'));
 }finally{await ehr.close();}
});

test('aftercare keeps medical acceptance and nursing acknowledgement separate, including direct task actions',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres'),receiver=ehr.client('demo-siim'),nurse=ehr.client('demo-jaana');
  const request={patientId:maya,kind:'Aftercare',targetWard:'Demo rehabilitation centre',reason:'Rehabilitation',handover:'Review therapy',receivingUserId:'demo-siim',receivingNurseId:'demo-jaana'};
  for(const invalid of [{receivingUserId:'demo-jaana'},{receivingNurseId:'demo-andres'},{receivingNurseId:'missing'},{receivingUserId:null}])
    assert.equal((await doctor('/care-transitions','POST',{...request,...invalid})).status,400);
  const created=good(await doctor('/care-transitions','POST',request)),row=created.careTransitions.rows.at(-1);
  const path='/care-transitions/'+row.id,version={expectedVersion:row.version};
  const medical=created.tasks.find(t=>t.id===row.taskId),nursing=created.tasks.find(t=>t.id===row.nursingTaskId);
  assert.equal(medical.assignedTo,'demo-siim');assert.equal(nursing.assignedTo,'demo-jaana');
  assert.equal(nursing.label,'Acknowledge nursing handover');assert.equal(nursing.careTransitionId,row.id);assert.equal(nursing.escalation,undefined,'Only the receiving nurse acknowledges it; it does not escalate to a doctor');
  assert.equal((await doctor(path+'/accept','POST',version)).status,403);
  assert.equal((await receiver(path+'/acknowledge-nursing','POST',version)).status,403);
  assert.equal((await nurse('/tasks/'+nursing.id+'/complete','POST',{expectedVersion:nursing.version,outcome:'Done'})).status,409);
  assert.equal((await receiver('/tasks/'+medical.id+'/assign','POST',{expectedVersion:medical.version,assignedTo:'demo-andres',reason:'Cover'})).status,409);
  const duty={recipientId:'demo-andres',endAt:new Date(Date.parse(created.now)+3600000).toISOString(),
    items:[{patientId:maya,identification:'Demo',situation:'Transfer',background:'Therapy',assessment:'Reviewed',recommendation:'Continue',tasks:[{id:medical.id,expectedVersion:medical.version}]}]};
  assert.equal((await receiver('/teamwork/handovers','POST',duty)).status,400);
  const accepted=good(await receiver(path+'/accept','POST',version));
  const next=accepted.careTransitions.rows.find(t=>t.id===row.id);
  assert.equal(next.status,'Accepted');assert.equal(next.accepted.byId,'demo-siim');
  assert.equal(accepted.tasks.find(t=>t.id===nursing.id).status,'open');
  assert.equal((await nurse(path+'/acknowledge-nursing','POST',version)).status,409);
  assert.equal((await doctor(path+'/complete','POST',{expectedVersion:next.version})).data.error,'Awaiting nursing acknowledgement.');
  const ack=good(await nurse(path+'/acknowledge-nursing','POST',{expectedVersion:next.version}));
  const acknowledged=ack.careTransitions.rows.find(t=>t.id===row.id);
  assert.equal(acknowledged.nursingAcknowledged.byId,'demo-jaana');
  assert.deepEqual(acknowledged.accepted,next.accepted);
  assert.equal((await nurse(path+'/acknowledge-nursing','POST',{expectedVersion:acknowledged.version})).status,409);
  assert.equal((await nurse(path+'/complete','POST',{expectedVersion:acknowledged.version})).status,403);
  const unnamed=good(await doctor('/care-transitions','POST',{...request,receivingUserId:null,receivingNurseId:null})).careTransitions.rows.at(-1);
  assert.equal((await nurse('/care-transitions/'+unnamed.id+'/accept','POST',{expectedVersion:unnamed.version})).status,403);
  good(await doctor('/care-transitions/'+unnamed.id+'/accept','POST',{expectedVersion:unnamed.version}));
 }finally{await ehr.close();}
});

test('an older nurse-only request stays actionable without attributing medical acceptance to a nurse',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres'),nurse=ehr.client('demo-jaana');
  const db=new PostgresDatabase(ehr.databasePath);
  const requested={by:'Siim Pärn',byId:'demo-siim',at};
  const legacy={id:'FLOW-OLD',patientId:maya,encounterId:'current',kind:'Aftercare',status:'Requested',requested,reason:'Rehabilitation',handover:'Plan',receivingUserId:'demo-jaana',taskId:'TASK-OLD',version:1};
  const task={id:legacy.taskId,patientId:maya,kind:'nursing',assignedTo:'demo-jaana',assignedById:requested.byId,assignedBy:requested.by,label:'Accept handover',priority:'High',status:'open',dueAt:at,version:1};
  try{
    db.prepare('INSERT INTO task_updates (id,data) VALUES (?,?)').run(task.id,JSON.stringify(task));
    const insert=db.prepare('INSERT INTO care_transitions (id,data) VALUES (?,?)');
    insert.run(legacy.id,JSON.stringify(legacy));
    insert.run('FLOW-SIGNED',JSON.stringify({...legacy,id:'FLOW-SIGNED',status:'Accepted',taskId:null,accepted:{by:'Jaana Ilves',byId:'demo-jaana',at}}));
  }finally{db.close();}
  const data=good(await doctor('/workspace')),row=data.careTransitions.rows.find(item=>item.id===legacy.id);
  assert.equal(row.receivingUserId,null);assert.equal(row.receivingNurseId,'demo-jaana');
  assert.equal(data.tasks.find(item=>item.id===task.id).label,'Acknowledge nursing handover');
  const signed=data.careTransitions.rows.find(item=>item.id==='FLOW-SIGNED');
  assert.equal(signed.status,'Requested');assert.equal(signed.nursingAcknowledged.byId,'demo-jaana');assert.ok(!signed.accepted);
  assert.equal((await nurse('/care-transitions/FLOW-OLD/accept','POST',{expectedVersion:1})).status,403);
  const accepted=good(await doctor('/care-transitions/FLOW-OLD/accept','POST',{expectedVersion:1}));
  assert.equal(accepted.tasks.find(item=>item.id===task.id).status,'open');
  const ack=good(await nurse('/care-transitions/FLOW-OLD/acknowledge-nursing','POST',{expectedVersion:2}));
  assert.equal(ack.tasks.find(item=>item.id===task.id).status,'done');
  assert.equal(ack.careTransitions.rows.find(item=>item.id===legacy.id).accepted.byId,'demo-andres');
 }finally{await ehr.close();}
});

test('a receiving off-team clinician gets a direct handover task and notice, then acceptance completes it',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres'),receiver=ehr.client('demo-liis');
  let data=good(await doctor('/care-transitions','POST',{patientId:maya,kind:'Transfer',targetWard:'ICU',reason:'Escalation handover',handover:'Continue infusions and observations',receivingUserId:'demo-liis'}));
  const row=data.careTransitions.rows.at(-1),task=data.tasks.find(task=>task.id===row.taskId);
  assert.equal(task.assignedTo,'demo-liis');assert.equal(task.label,'Accept medical handover');assert.equal(task.status,'open');assert.equal(task.priority,'High');
  data=good(await receiver('/workspace'));assert.ok(!data.records.find(record=>record.patient.id===maya).restricted);assert.ok(data.teamwork.notices.some(notice=>notice.linkId===task.id||notice.entityId===task.id||notice.sourceId===task.id));
  data=good(await receiver(`/care-transitions/${row.id}/accept`,'POST',{expectedVersion:row.version}));
  assert.equal(data.tasks.find(item=>item.id===task.id).status,'done');assert.ok(!data.records.find(record=>record.patient.id===maya).restricted,'Accepting the handover retains the documented treatment relationship');
 }finally{await ehr.close();}
});

test('the aftercare package lists the home (discharge) medication list, refreshed at discharge, never the hospital orders',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres');
  let data=good(await doctor('/care-transitions','POST',{patientId:maya,kind:'Aftercare',targetWard:'Rehabilitation centre (demo)',reason:'Rehabilitation',handover:'Stroke rehabilitation'}));
  let row=data.careTransitions.rows.at(-1),record=data.records.find(r=>r.patient.id===maya);
  const taking=record.homeMedications.filter(m=>m.status==='Taking');
  assert.ok(record.medications.some(isCurrentMedication),'The patient has hospital orders');
  assert.deepEqual(row.package.medications.map(m=>m.id),taking.map(m=>m.id),'Hospital orders stay out of the package');
  data=good(await doctor(`/home-medications/${taking[0].id}/stop`,'POST',{ expectedVersion: 1,reason:'Stopped before transfer'}));
  record=data.records.find(r=>r.patient.id===maya);
  data=good(await doctor(`/patients/${maya}/encounters/current/discharge`,'POST',{destination:'Inpatient rehabilitation',confirmWarnings:true}));
  row=data.careTransitions.rows.find(r=>r.id===row.id);
  assert.ok(!row.package.medications.some(m=>m.id===taking[0].id),'A medicine stopped before discharge leaves the package');
  assert.equal(row.package.medications.length,taking.length-1);
 }finally{await ehr.close();}
});

test('a discharge can close the stay\'s open tasks, keeping those a care transition needs after discharge',async()=>{
 const ehr=await startEhr();try{
  const doctor=ehr.client('demo-andres');
  let data=good(await doctor('/tasks','POST',{patientId:maya,assignedTo:'demo-jaana',label:'Assess the patient',body:'Old NEWS2 alert',dueAt:at,priority:'High'}));const stale=data.tasks.at(-1);
  data=good(await doctor('/care-transitions','POST',{patientId:maya,kind:'Discharge delay',delayReason:'Awaiting care placement',delayedSince:'2026-12-03T10:00:00+02:00',reason:'Placement delayed',responsibleId:'demo-andres',dueAt:'2026-12-05T10:00:00+02:00'}));const kept=data.careTransitions.rows.at(-1).taskId;
  assert.equal((await doctor(`/patients/${maya}/encounters/current/discharge`,'POST',{destination:'Home',confirmWarnings:true,closeTasks:'yes'})).status,400);
  data=good(await doctor(`/patients/${maya}/encounters/current/discharge`,'POST',{destination:'Home',confirmWarnings:true,closeTasks:true}));
  assert.equal(data.tasks.find(t=>t.id===stale.id).status,'Cancelled');
  assert.equal(data.tasks.find(t=>t.id===kept).status,'open','The barrier task stays with its owner');
 }finally{await ehr.close();}
});

test('discharge readiness counts only an accepted nursing summary of this stay and an active discharge delay',()=>{
 const message={exchange:'tis-document',documentType:'nursing-epicrisis',status:'Accepted',patientId:'P1',encounterId:'E1'};
 assert.ok(nursingSummarySent([message],'P1','E1'));
 for(const change of [{status:'Failed'},{encounterId:'E0'},{documentType:'inpatient-epicrisis'}])assert.ok(!nursingSummarySent([{...message,...change}],'P1','E1'),JSON.stringify(change));
 const delay={id:'FLOW-1',kind:'Discharge delay',status:'Active',encounterId:'E1'};
 assert.equal(openDischargeDelay([delay],'E1'),delay);
 assert.equal(openDischargeDelay([{...delay,status:'Completed'},{...delay,kind:'Pending result'}],'E1'),undefined);
});

test('the ward assistant list shows only the next open transport, as route and time; clinical staff get no transport rows',async()=>{
 const ehr=await startEhr();try{
  const nora='DEMO-2062',inHours=hours=>new Date(Date.parse(getDemoNow())+hours*3600000).toISOString();
  const doctor=ehr.client('demo-andres'),assistant=ehr.client('demo-assistant');
  const before=good(await assistant('/workspace')).support.directory;
  assert.ok(before.some(r=>r.id===maya)&&!before.some(r=>r.id===nora),'Another unit\'s patient without a transport is absent');
  good(await doctor(`/patients/${nora}/access`,'POST',{reason:{kind:'treatment'}}));
  good(await doctor('/transports','POST',{patientId:nora,mode:'Stretcher',from:'Emergency department',to:'Radiology',time:inHours(3),oxygen:true}));
  good(await doctor('/transports','POST',{patientId:nora,mode:'Stretcher',from:'Radiology',to:'Ward 3A',time:inHours(1)}));
  const rows=good(await assistant('/workspace')).support.directory;
  assert.deepEqual(rows.find(r=>r.id===nora).transport,{time:inHours(1),from:'Radiology',to:'Ward 3A',status:'Booked'});
  assert.equal(rows.find(r=>r.id===maya).transport,undefined);
  assert.ok(!good(await ehr.client('demo-jaana')('/workspace')).support?.directory?.some(r=>r.transport));
 }finally{await ehr.close();}
});
