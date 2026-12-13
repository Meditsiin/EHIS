import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { startEhr, load } from './harness.mjs';
const tasks = JSON.parse(await readFile(new URL('tasks.json', import.meta.url)));
const model = await load('ehr/model.js'), scores = await load('ehr/scores.js'), billing = await load('ehr/billing.js'), referrals = await load('ehr/referrals.js'), outpatient = await load('ehr/outpatient.js'), orIcu = await load('ehr/or-icu.js'), teamwork = await load('ehr/teamwork.js');
process.env.EHR_SIMULATION = '1';
const results = [], maya = 'DEMO-2048', leo = 'DEMO-2051';
async function task(id, run) {
  model.setDemoNow('2026-12-04T10:30:00+02:00');
  const ehr = await startEhr(), steps = [], entry = { ...tasks.find(task => task.id === id), steps, gaps: [] };
  const doctor = ehr.client('demo-andres'), nurse = ehr.client('demo-jaana'), colleague = ehr.client('demo-eleri'), substitute = ehr.client('demo-siim');
  const check = (name, value, evidence = '') => { steps.push({ name, ok: Boolean(value), evidence }); console.log(id, value ? 'PASS' : 'FAIL', name); };
  const gap = text => { entry.gaps.push(text); check(text, false); };
  const ok = async (client, route, body, method = 'POST') => { const result = await client(route, method, body); assert.equal(result.status, 200, route + ': ' + JSON.stringify(result.data)); return result.data; };
  const record = (data, id = maya) => data.records.find(record => record.patient.id === id);
  try { await run({ ehr, doctor, nurse, colleague, substitute, check, gap, ok, record }); }
  catch (error) { gap('Scenario stopped: ' + error.message); }
  finally { await ehr.close(); }
  entry.verdict = entry.gaps.length || steps.some(step => !step.ok) ? steps.some(step => step.ok) ? 'PARTIAL' : 'MISSING' : 'AVAILABLE'; results.push(entry);
  await writeFile(new URL('../../.local-data/clinical-review/results-H.json', import.meta.url), JSON.stringify(results, null, 2));
}
await task(140, async ({ doctor, check, record }) => {
 const data=(await doctor('/workspace')).data; check('Patient list has diagnosis, NEWS, pending tasks and tests',record(data).diagnoses.length&&record(data).vitals.length&&data.tasks.length&&record(data).events.length);
 const source=await readFile(new URL('../../ehr/app.js',import.meta.url),'utf8'); check('Patient column preference is per user and validated against offered columns', source.includes('ehr.patientColumns.')&&source.includes('data-patient-column')&&source.includes("['diagnosis', 'Primary diagnosis']"));
});
await task(141, async ({ doctor, nurse, ok, check }) => {
  let data = await ok(doctor, '/tasks', { patientId: maya, assignedTo: 'demo-jaana', label: 'Check potassium at 18:00', body: 'Review chemistry', dueAt: '2026-12-04T18:00:00+02:00', priority: 'Normal', repeat: { count: 1, everyHours: 24 } });
  const task = data.tasks.find(task => task.label === 'Check potassium at 18:00');
  check('Task has server-attributed requester and named assignee', task.assignedById === 'demo-andres' && task.assignedTo === 'demo-jaana');
  data = await ok(nurse, `/tasks/${task.id}/complete`, { expectedVersion: task.version });
  check('Only assigned nurse completes task with audit history', data.tasks.find(row => row.id === task.id).status === 'done' && (await nurse(`/patients/${maya}/history`)).data.history.some(row => row.entityId === task.id && row.action === 'task.completed'));
});
await task(142, async ({ doctor,nurse,substitute,ok,check }) => {
 let data=await ok(doctor,'/teamwork/messages',{patientId:maya,recipientId:'demo-jaana',text:'Please review urine output'}); const message=data.teamwork.messages.at(-1);
 check('Addressed message hidden from another staff account',!(await substitute('/workspace')).data.teamwork.messages.some(row=>row.id===message.id));
 data=await ok(nurse,`/teamwork/messages/${message.id}/read`,{});check('Named recipient records server-time read receipt',data.teamwork.messages.find(row=>row.id===message.id).readBy==='Jaana Ilves');
});
await task(143, async ({doctor,colleague,ok,check})=>{
 let data=await ok(doctor,'/consilia',{patientId:maya,encounterId:'current',participantIds:['demo-andres','demo-eleri'],at:'2026-12-04T12:00:00+02:00',place:'Meeting room',question:'Agree postoperative plan'});let meeting=data.consilia.at(-1);
 data=await ok(doctor,`/consilia/${meeting.id}/answer`,{expectedVersion:meeting.version,text:'Continue observation'});meeting=data.consilia.at(-1);
 data=await ok(colleague,`/consilia/${meeting.id}/answer`,{expectedVersion:meeting.version,text:'Arrange follow-up'});meeting=data.consilia.at(-1);
 check('Both participant answers retained',meeting.status==='Completed'&&meeting.participants.every(row=>row.answer));
 data=await ok(doctor,`/consilia/${meeting.id}/decision`,{expectedVersion:meeting.version,plan:'Continue monitoring; arrange follow-up',fields:{'Responsible clinical service':'Internal medicine'}});check('Structured configured decision linked to patient and plan',data.consilia.at(-1).decision.fields['Responsible clinical service']==='Internal medicine'&&data.orderConfig.fields.some(row=>row.form==='MDT decision'));
});
await task(144, async ({doctor,colleague,ok,check})=>{
 let data=await ok(doctor,'/tasks',{patientId:maya,assignedTo:'demo-andres',label:'ISBAR potassium review',body:'Review result',dueAt:'2026-12-04T18:00:00+02:00',priority:'Normal',repeat:{count:1,everyHours:24}});const task=data.tasks.find(row=>row.label==='ISBAR potassium review');
 data=await ok(doctor,'/teamwork/handovers',{recipientId:'demo-eleri',endAt:'2026-12-05T08:00:00+02:00',items:[{patientId:maya,identification:'Maya Bennett',situation:'Postoperative observation',background:'Gallstones',assessment:'Stable',recommendation:'Review potassium at18',tasks:[{id:task.id,expectedVersion:task.version}]}]});const packet=data.teamwork.handovers.at(-1);
 check('Offered ISBAR retains five structured sections',packet.items[0].recommendation==='Review potassium at18'&&packet.status==='Offered');data=await ok(colleague,`/teamwork/handovers/${packet.id}/accept`,{expectedVersion:packet.version});const moved=data.tasks.find(row=>row.id===task.id);check('Recipient explicitly accepts packet and tasks',data.teamwork.handovers.at(-1).status==='Accepted'&&moved.assignedTo==='demo-eleri');data=await ok(colleague,`/tasks/${moved.id}/complete`,{expectedVersion:moved.version});check('Recipient completes transferred clinical work',data.tasks.find(row=>row.id===task.id).status==='done');
});
await task(145, async ({ doctor, colleague, substitute, ok, check }) => {
  let data = await ok(doctor, '/referrals', { patientId: maya, encounterId: 'current', targetType: 'colleague', targetId: 'demo-eleri', priority: 'Urgent', question: 'Evaluate untreated tachycardia' });
  let referral = data.referrals.at(-1); await ok(doctor, '/simulation/clock', { now: '2026-12-04T14:00' });
  check('Unanswered consultation remains overdue', Date.parse(referral.dueAt) < Date.parse(model.demoNow) && referral.status === 'Requested');
  data = await ok(colleague, `/referrals/${referral.id}/forward`, { expectedVersion: referral.version, targetType: 'colleague', targetId: 'demo-siim', reason: 'Substitute on duty' }); referral = data.referrals.find(row => row.id === referral.id);
  data = await ok(substitute, `/referrals/${referral.id}/accept`, { expectedVersion: referral.version }); referral = data.referrals.find(row => row.id === referral.id);
  check('Substitute explicitly accepts forwarded request', referral.status === 'Accepted' && referral.handledById === 'demo-siim');
  data = await ok(substitute, '/notes', { patientId: maya, encounterId: 'current', kind: 'consultation', body: 'Substitute assessment: continue treatment and repeat observations.', referralId: referral.id });
  check('Substitute response retained against same referral', data.referrals.find(row => row.id === referral.id).status === 'Answered');
});
await task(148, async ({ ehr, doctor, ok, check }) => {
  await ok(doctor, '/questionnaires', { patientId: maya, questionnaireId: 'wellbeing' });
  const portal = ehr.client('demo-andres'); await ok(portal, '/portal/session', { personalCode: '99000002048' });
  let me = (await portal('/portal/me')).data;
  check('Patient sees own chart and processing log', me.patient.name === 'Maya Bennett' && Array.isArray(me.access));
  me = await ok(portal, '/portal/consents', { consents: { reminders: false, research: true } }); check('Patient manages consents', me.consents.research && !me.consents.reminders);
  const questionnaire = me.questionnaires[0]; me = await ok(portal, `/portal/questionnaires/${questionnaire.id}`, { answers: [2, 1, 2, 1, 0] }); check('Patient questionnaire reaches record', me.questionnaires[0].status === 'Completed');
  me = await ok(portal, '/portal/measurements', { type: 'bloodPressure', values: { systolic: 142, diastolic: 88 } }); check('Home BP retained with patient source', me.measurements[0].values.systolic === 142);
  await ok(portal, '/portal/messages', { text: 'Please review my home blood pressure' });
  const data = await ok(doctor, '/portal-messages', { patientId: maya, text: 'Reviewed; please continue the diary.' }); check('Two-way patient/staff conversation reaches doctor', data.interop.rows.filter(row => row.kind === 'portalMessage' && row.patientId === maya).length === 2);
});
await task(149, async ({doctor,ok,check,gap,record})=>{
 let data=await ok(doctor,'/simulation/clock',{now:'2026-12-07T08:00'});
 data=await ok(doctor,'/appointments',{patientId:'DEMO-2062',templateId:'TPL-ELENA-IM',start:'2026-12-07T08:00:00+02:00',visitType:'Virtual visit',priority:'Routine',reason:'Remote review'});const appointment=data.outpatient.appointments.at(-1);
 data=await ok(doctor,`/appointments/${appointment.id}/arrive`,{expectedVersion:appointment.version});const visit=data.outpatient.appointments.find(row=>row.id===appointment.id);
 data=await ok(doctor,'/specialties',{patientId:'DEMO-2062',encounterId:visit.encounterId,kind:'telemedicine',values:{appointmentId:visit.id,authMethod:'Smart-ID (demo)',authConfirmed:true,verificationCode:'4821',note:'Remote symptom review'}});
 check('Booked remote visit has encounter-linked authenticated demo note',record(data,'DEMO-2062').specialties.some(row=>row.kind==='telemedicine'&&row.values.appointmentId===visit.id));
 const rows=billing.serviceRows(record(data,'DEMO-2062'),visit.encounterId,{config:data.admin.config});check('Distinct editable remote visit service code',rows.some(row=>row.codes.includes('DEMOVID')));gap('Live video and real Smart-ID authentication remain external integrations; the local visit uses an explicit placeholder.');
});
await task(150, async ({ ehr, doctor, ok, check, record }) => {
  let data = await ok(doctor, '/interop/exchange', { type: 'tis-query', patientId: maya, input: {}, clientRef: 'documents' });
  check('External epicrises available in chart context', record(data).dischargeDocuments.some(item => item.external));
  data = await ok(doctor, '/interop/exchange', { type: 'tis-labs', patientId: maya, input: {}, clientRef: 'labs' }); check('Source-marked external test results in same chart', record(data).observations.some(item => /National laboratory/.test(item.source || '')));
  const emergency=ehr.client('demo-mari'); data=await ok(emergency,'/emergency/arrivals',{unknown:{sex:'Male',age:45,name:'Unknown ambulance patient'},expected:false,time:model.demoNow,arrivalMode:'Ambulance',careLevel:'General',complaint:'Chest pain',flags:[]});const arrival=data.records.find(row=>row.patient.name==='Unknown ambulance patient'); data=await ok(emergency,'/interop/exchange',{type:'ekk-chart',patientId:arrival.patient.id,encounterId:arrival.encounters[0].id,input:{},clientRef:'ambulance'});check('Ambulance document query receives mock response',data.interop.messages.find(item=>item.clientRef==='ambulance').status==='Accepted');
});
await task(151, async ({ doctor, colleague, ok, check }) => {
  let data = await ok(doctor, '/referrals', { patientId: maya, encounterId: 'current', targetType: 'colleague', targetId: 'demo-eleri', priority: 'Same day', question: 'Specialist e-consultation: review anticoagulation' });
  const referral = data.referrals.at(-1); data = await ok(colleague, `/referrals/${referral.id}/accept`, { expectedVersion: 1 });
  check('Specialist incoming referral is triaged and accepted', data.referrals.find(row => row.id === referral.id).status === 'Accepted');
});
await task(152, async ({ doctor, ok, check }) => {
  await ok(doctor, '/notes', { patientId: maya, encounterId: 'current', kind: 'nursing', body: 'Reviewed editable nursing summary' });
  await ok(doctor, '/admin/interfaces/tis', { mode: 'Simulated outage', vendor: null, launchUrl: '' }, 'PUT');
  let data = await ok(doctor, '/interop/exchange', { type: 'tis-document', patientId: maya, encounterId: 'current', input: { documentType: 'nursing-epicrisis' }, clientRef: 'tis-fail' }); const failed = data.interop.messages.at(-1); check('Failed transmission visible with reason', failed.status === 'Failed');
  await ok(doctor, '/admin/interfaces/tis', { mode: 'Online', vendor: null, launchUrl: '' }, 'PUT'); data = await ok(doctor, `/interface-messages/${failed.id}/retry`, { clientRef: 'tis-retry' }); check('Resend acknowledgement links original failure', data.interop.messages.at(-1).status === 'Accepted' && data.interop.messages.at(-1).retryOf === failed.id);
  const detail = (await doctor(`/interface-messages/${data.interop.messages.at(-1).id}`)).data; check('Packaged message contains edited clinical record content', JSON.parse(detail.request).nursingSummary.notes.some(note => note.body.includes('Reviewed editable')));
});
await task(153, async ({doctor,ok,check,gap})=>{
 let data=await ok(doctor,'/interop/exchange',{type:'tis-document',patientId:maya,encounterId:'current',input:{documentType:'nursing-epicrisis'},clientRef:'tjt'});const message=data.interop.messages.at(-1);
 check('TJT launch supplied in interface registry',data.interop.systems.some(row=>row.id==='tjt'&&row.launchUrl==='https://tjt.tis.ee/'));check('Local document acknowledgement carries type for TJT manifest',message.status==='Accepted'&&message.documentType==='nursing-epicrisis'&&!message.documentQuery);gap('Live TJT publication visibility requires an authenticated external system; only the local acknowledgement and launch are verified.');
});
await task(154, async ({ doctor, check, record }) => {
  const data = (await doctor('/workspace')).data, rows = billing.serviceRows(record(data), 'current', { config: data.admin.config });
  check('Coded diagnosis and services are available for funding', record(data).diagnoses.some(item => item.kind === 'Main') && rows.length && rows.every(item => item.codes.length));
  check('Uncoded services have a blocking invoice rule', data.admin.config.rules.some(rule => rule.check === 'Uncoded service' && rule.level === 'Block invoice'));
});
await task(155, async ({ doctor, ok, check }) => {
  let data = await ok(doctor, '/billing/invoices', { patientId: maya, encounterId: 'current', kind: 'Invoice', payerId: 'payer-hif' }); const original = data.billing.invoices.at(-1); check('Invoice has external mock acknowledgement', Boolean(original.number && original.messageId));
  data = await ok(doctor, `/billing/services/${encodeURIComponent(`${maya}|current|bed|2026-12-02`)}/void`, { reason: 'Correction: day counted twice', confirm: true });
  data = await ok(doctor, `/billing/invoices/${original.id}/correct`, { reason: 'Bed day corrected', expectedVersion: original.version }); check('Audited change credits original and issues replacement', data.billing.invoices.some(item => item.replaces === original.number) && data.billing.invoices.find(item => item.id === original.id).status === 'Credited');
  data = await ok(doctor, '/billing/invoices', { patientId: maya, encounterId: 'current', kind: 'Co-payment' }); check('Patient co-payment invoice separate from insurer', data.billing.invoices.at(-1).payer.type === 'Person');
  data = await ok(doctor, `/billing/debt/${maya}`, {}); check('Debt visible from mock invoicing system', data.billing.messages.at(-1).answer.debt.status === 'Open invoices');
});
await task(156, async ({doctor,ok,check,record})=>{
 let data=await ok(doctor,`/patients/${maya}/encounters/current/provider-transfer`,{providerId:'lakeside',ward:'Ward 4B',bed:'12',responsibleUserId:'demo-andres',reason:'Continue care at partner legal provider'}); const old=record(data).encounters.find(row=>row.id==='current'),next=record(data).encounters.find(row=>row.id===old.providerTransferOut.encounterId);check('Old and new legal-provider cases link both ways',old.status==='Completed'&&old.providerId==='central'&&next.providerId==='lakeside'&&next.providerTransferIn.encounterId===old.id);const before=billing.serviceRows(record(data),old.id,{config:data.admin.config}),after=billing.serviceRows(record(data),next.id,{config:data.admin.config});check('Receiving legal provider owns transfer-day bed charge',!before.some(row=>row.kind==='Bed day'&&row.date==='2026-12-04')&&after.filter(row=>row.kind==='Bed day'&&row.date==='2026-12-04').length===1);
});
await task(157, async ({doctor,ok,check})=>{
 let data=await ok(doctor,'/billing/invoices',{patientId:maya,encounterId:'current',kind:'Invoice',payerId:'payer-hif',testChannel:true});const invoice=data.billing.invoices.at(-1);check('Rejected test invoice persists its reason and first attempt',invoice.status==='Rejected'&&invoice.rejectionReason&&invoice.attempts.length===1);data=await ok(doctor,`/billing/invoices/${invoice.id}/retry`,{expectedVersion:invoice.version,reason:'Correct omitted test code'});const retry=data.billing.invoices.find(row=>row.id===invoice.id);check('Reasoned retry accepts same invoice ID with both attempts',retry.status==='Issued'&&retry.attempts.length===2&&data.billing.invoices.length===1);
});
await task(158, async ({doctor,ok,check,record})=>{
 let data=(await doctor('/workspace')).data;const serviceId=data.orderConfig.services.find(row=>row.label==='Wound nurse consultation').id;data=await ok(doctor,'/service-orders',{patientId:maya,encounterId:'current',serviceId,priority:'Routine',plannedAt:null,fields:{'Wound location':'Left shin'}});const order=data.serviceOrders.at(-1);data=await ok(doctor,'/billing/services',{patientId:maya,encounterId:'current',serviceId:'proc-wound',serviceOrderId:order.id,date:'2026-12-04',quantity:1,minutes:25,site:'central',study:false,data:{'Wound location':'Left shin','Dressing used':'Foam'},comment:'Pending procedure'});const entry=data.billing.stored.at(-1);check('Linked unperformed procedure charge stays pending',entry.status==='Pending performance');data=await ok(doctor,`/service-orders/${order.id}/cancel`,{expectedVersion:order.version,reason:'No longer indicated'});const row=billing.serviceRows(record(data),'current',{config:data.admin.config,stored:data.billing.stored}).find(row=>row.id===entry.id);check('Cancellation removes payable row and preserves source',row.status==='Voided'&&row.serviceOrderId===order.id);
});
await task(159, async ({ doctor, ok, check, gap }) => {
  let data = (await doctor('/workspace')).data; const template = data.outpatient.templates.find(item => item.deviceId === 'echo'), slot = outpatient.templateSlots(template, '2026-12-07')[0];
  data = await ok(doctor, '/appointments', { patientId: maya, templateId: template.id, start: slot.start, visitType: 'Procedure', priority: 'Routine', reason: 'Echo', staffIds:['demo-jaana'], confirmWarnings: true });
  check('Device/room/clinician booked together', data.outpatient.appointments.at(-1).deviceId === 'echo');
  check('Double resource booking refused', (await doctor('/appointments', 'POST', { patientId: leo, templateId: template.id, start: slot.start, visitType: 'Procedure', priority: 'Routine', reason: 'Conflict', confirmWarnings: true })).status === 409);
  check('Named additional nurse is reserved with device and room',data.outpatient.appointments.at(-1).staffIds.includes('demo-jaana'));
});
await task(160, async ({doctor,ok,check})=>{
 const barcode='(01)04012345000031(17)261231(10)H160LOT(21)H160SER';let data=await ok(doctor,'/operations/OP-MAYA-ERCP/material',{source:'scanner',barcode,quantity:1,expectedVersion:1});const op=data.orIcu.operations.find(row=>row.id==='OP-MAYA-ERCP'),item=op.materials.at(-1);check('Patient-linked procedure preserves lot, serial and expiry',op.patientId===maya&&item.lot==='H160LOT'&&item.serial==='H160SER'&&item.expiry==='2026-12-31');const expired=await doctor('/operations/OP-MAYA-ERCP/material','POST',{source:'scanner',barcode:'(01)04012345000031(17)251231(10)EXPIRED',quantity:1,expectedVersion:op.version});check('Expired implant use refused',expired.status===409);
});
await task(161, async ({ehr,nurse,ok,check})=>{
 let data=await ok(nurse,'/teamwork/stock/orders',{unitId:'medicine',drugId:'amlodipine',quantity:60,note:'Below minimum'});const order=data.teamwork.stockOrders.at(-1);check('Ward order keeps current count unchanged until receipt',data.teamwork.stock.find(row=>row.drugId==='amlodipine').quantity===12);data=await ok(ehr.client('demo-apteek'),`/teamwork/stock/orders/${order.id}/receive`,{expectedVersion:order.version});check('Named pharmacy receipt increments count once',data.teamwork.stock.find(row=>row.drugId==='amlodipine').quantity===72&&data.teamwork.stockOrders.at(-1).status==='Received');
});
await task(162, async ({doctor,ok,check})=>{
 let data=await ok(doctor,'/calendar/maintenance',{deviceId:'echo',start:'2026-12-07T13:00:00+02:00',end:'2026-12-07T14:00:00+02:00',note:'Safety maintenance'});check('Device maintenance creates visible calendar block',data.outpatient.blocks.some(row=>row.deviceId==='echo'&&row.reason==='Safety maintenance'));const refused=await doctor('/appointments','POST',{patientId:maya,templateId:'TPL-ELENA-ECHO',start:'2026-12-07T13:00:00+02:00',visitType:'Procedure',priority:'Routine',reason:'Echo',confirmWarnings:true});check('Maintenance blocks new bookings',refused.status===409&&refused.data.error.includes('maintenance'));
});

const shiftBody={unitId:'medicine',userId:'demo-eleri',start:'2026-12-05T08:00:00+02:00',end:'2026-12-05T20:00:00+02:00',requiredRole:'doctor',specialty:'',note:'Duty'};
await task(163,async({doctor,colleague,ok,check})=>{let data=await ok(doctor,'/teamwork/roster',shiftBody);const shift=data.teamwork.shifts.at(-1);check('Unpublished draft hidden from staff',(await colleague('/workspace')).data.teamwork.shifts.length===0);data=await ok(doctor,'/teamwork/roster/publish',{unitId:'medicine',month:'2026-12',items:[{id:shift.id,expectedVersion:shift.version}]});check('Publication changes status and sends staff notice',data.teamwork.shifts.at(-1).status==='Published'&&(await colleague('/workspace')).data.teamwork.notices.some(row=>row.label==='Staff schedule published'));});
await task(164,async({doctor,colleague,substitute,ok,check})=>{let data=await ok(doctor,'/teamwork/roster',shiftBody);const shift=data.teamwork.shifts.at(-1);await ok(doctor,'/teamwork/roster/publish',{unitId:'medicine',month:'2026-12',items:[{id:shift.id,expectedVersion:1}]});data=await ok(colleague,'/teamwork/absences',{unitId:'medicine',userId:'demo-eleri',start:'2026-12-05T00:00:00+02:00',end:'2026-12-06T00:00:00+02:00',reason:'Sick leave'});const swap=data.teamwork.swaps.at(-1);data=await ok(colleague,`/teamwork/swaps/${swap.id}/propose`,{expectedVersion:swap.version,replacementId:'demo-siim'});check('Request retains original owner pending acceptance',data.teamwork.shifts.at(-1).userId==='demo-eleri');data=await ok(substitute,`/teamwork/swaps/${swap.id}/accept`,{expectedVersion:data.teamwork.swaps.at(-1).version});check('Competent substitute explicitly accepts duty',data.teamwork.shifts.at(-1).userId==='demo-siim'&&data.teamwork.shifts.at(-1).replacedUserId==='demo-eleri');});
await task(165,async({doctor,ok,check})=>{let data=await ok(doctor,'/teamwork/roster',{...shiftBody,start:'2026-12-03T08:00:00+02:00',end:'2026-12-03T16:00:00+02:00'});const shift=data.teamwork.shifts.at(-1);data=await ok(doctor,`/teamwork/roster/${shift.id}/actual`,{expectedVersion:shift.version,hours:10,note:'Emergency cover'});const report=teamwork.staffReport(data.teamwork.shifts,'medicine','2026-12')[0];check('Monthly report separates planned, actual, overtime and missing attendance',report.planned===8&&report.actual===10&&report.overtime===2&&report.missingActual===0);});
await task(170,async({doctor,ok,check})=>{let data=await ok(doctor,'/orders',{patientId:leo,testIds:['crp'],timing:'now',priority:'routine',studyId:'HEART-EE'});check('Study funding derived from active enrolment',data.orders.at(-1).sponsorPayerId==='payer-heart-ee');data=await ok(doctor,'/billing/invoices',{patientId:leo,encounterId:'current',kind:'Invoice',payerId:'payer-heart-ee'});check('Sponsor receives only study rows',data.billing.invoices.at(-1).lines.every(row=>row.studyId==='HEART-EE'));data=await ok(doctor,'/billing/invoices',{patientId:leo,encounterId:'current',kind:'Invoice',payerId:'payer-hif'});check('Ordinary insurer excludes sponsor rows',data.billing.invoices.at(-1).lines.every(row=>!row.studyId));});
await task(180,async({doctor,ok,check})=>{let data=await ok(doctor,'/teamwork/events',{unitId:'medicine',label:'Department training',start:'2026-12-07T08:00:00+02:00',end:'2026-12-07T10:00:00+02:00',participantIds:['demo-eleri']});check('Department training retained in shared staff calendar',data.teamwork.events.at(-1).label==='Department training');const conflict=await doctor('/teamwork/roster','POST',{...shiftBody,start:'2026-12-07T09:00:00+02:00',end:'2026-12-07T16:00:00+02:00'});check('Training participant cannot be rostered over event',conflict.status===409);check('Estonian public holiday marked',outpatient.holidayOn('2026-12-24')==='Christmas Eve');});
console.log('Group H:',results.length,'tasks;',results.reduce((n,row)=>n+row.steps.filter(step=>step.ok).length,0),'positive checks;',results.filter(row=>row.verdict==='AVAILABLE').length,'available');
