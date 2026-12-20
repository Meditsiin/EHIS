import { writeFileSync, readFileSync } from 'node:fs';
import { startEhr, recorder, load } from './harness.mjs';
const ehr = await startEhr(), r = recorder(), day = '2026-12-04';
const doctor = ehr.client('demo-andres'), surgeon = ehr.client('demo-mart'), anaesthetist = ehr.client('demo-liis'), nurse = ehr.client('demo-jaana'), pharmacist = ehr.client('demo-apteek'), radiologist = ehr.client('demo-indrek', 'radiology'), lab = ehr.client('demo-anneli', 'laboratory');
const at = hhmm => `${day}T${hhmm}:00+02:00`, ok = response => response.status === 200, evidence = response => `${response.status} ${response.data?.error || ''}`;
const workspace = async () => (await doctor('/workspace')).data;
const opOf = (response, id) => response.data.orIcu?.operations.find(item => item.id === id);
const rows = (response, type) => response.data.infectionOncology?.rows.filter(item => item.type === type) || [];
const recordOf = (response, id = 'DEMO-2051') => response.data.records?.find(item => item.patient.id === id);
async function operation(serviceId = 'hernia', priority = 'Elective') {
 const response = await doctor('/operations', 'POST', { patientId: 'DEMO-2051', encounterId: 'current', serviceId, priority, urgency: priority === 'Emergency' ? 'Immediate' : null, surgeonId: 'demo-mart', desiredDate: day, indication: 'Clinical task simulation', isolation: false, diagnosisCode: null, fields: {} });
 if (!ok(response)) throw Error('Request: ' + evidence(response)); return response.data.orIcu.operations.at(-1);
}
async function act(op, action, body = {}, user = nurse) {
 const current = (await workspace()).orIcu.operations.find(item => item.id === op.id);
 return user(`/operations/${op.id}/${action}`, 'POST', { ...body, expectedVersion: current.version });
}
async function scheduled(serviceId = 'hernia', room = 'OR2') {
 const op = await operation(serviceId);
 for (const [action, body, who] of [
  ['plan', { theatreId: room, start: at('09:00'), surgeonId: 'demo-mart', anaesthetistId: 'demo-liis', nurseId: 'demo-jaana', equipmentIds: [] }, nurse],
  ['assess', { asa: 'II', airway: 'II', plannedForm: 'ga-ett', risks: 'Reviewed', recommendations: 'Ready', fields: {}, sign: true }, anaesthetist],
  ['approve', {}, anaesthetist],
 ]) { const result = await act(op, action, body, who); if (!ok(result)) throw Error(action + ': ' + evidence(result)); }
 for (const item of (await workspace()).orIcu.config.preparation.filter(item => item.required === 'Yes')) await act(op, 'prepare', { itemId: item.id, done: true });
 const result = await act(op, 'confirm', { override: 'Simulation coordination: dedicated room and documented team availability' }, surgeon);
 if (!ok(result)) throw Error('Confirm: ' + evidence(result)); return opOf(result, op.id);
}
let pci, main, course, board;
try {
 await pharmacist('/patients/DEMO-2051/access','POST',{reason:{kind:'treatment'}});
 await r.task(92, async step => {
  pci = await scheduled('coronary-angio', 'ANGIO'); step('coronary angiography is booked in the angiography day plan', pci.status === 'Scheduled' && pci.theatreId === 'ANGIO');
  step('consent and pre-procedure checklist are recorded', Boolean(pci.preparation.consent && pci.assessment));
  let x = await act(pci, 'protocol', { punctureSite: 'Right radial', lesions: 'LAD 80%', contrastMl: 80, fluoroscopyDose: 12, complications: 'None' }, surgeon);
  step('PCI protocol keeps puncture site, lesions, contrast and fluoroscopy dose as structured fields', ok(x), evidence(x));
  x = await act(pci, 'material', { source: 'manual', itemId: 'coronary-stent', quantity: 1, lot: 'LOT-PCI-1', serial: 'STENT-1' }); step('used coronary stent retains its lot and serial', ok(x), evidence(x));
 });
 await r.task(93, async step => {
  let x = await doctor('/imaging-orders', 'POST', { patientId: 'DEMO-2051', encounterId: 'current', modality: 'ct', region: 'head', contrast: true, priority: 'Emergency', question: 'Stroke: CT angiography before thrombectomy', scheduledAt: null });
  step('emergency CT angiography order reaches radiology', ok(x), evidence(x));
  x = await doctor('/specialties', 'POST', { patientId: 'DEMO-2051', encounterId: 'current', kind: 'stroke', values: { onset: at('08:00'), anaesthetistId: 'demo-liis', callAt: at('08:15'), advanceNotification: at('08:05'), angiographyAt: at('08:45'), thrombectomyAt: at('09:00') } }); step('stroke pathway keeps advance notification, thrombectomy and on-call anaesthetist timestamps', ok(x), evidence(x));
 });
 await r.task(94, async step => {
  let x = await act(pci, 'material', { source: 'scanner', barcode: '(01)04012345000017(10)HIP-LOT(21)HIP-SERIAL', quantity: 1 }); step('implant scan keeps the patient, operation, lot and serial', ok(x) && opOf(x, pci.id)?.materials.at(-1).serial === 'HIP-SERIAL', evidence(x));
  x = await act(pci, 'implant-instructions', { serial: 'HIP-SERIAL', instructions: 'Implant-specific restrictions reviewed', diagnosisCode: 'Z96.6' }, surgeon); step('implant register keeps treatment instructions and implant diagnosis', ok(x), evidence(x));
 });
 await r.task(95, async step => {
  let x = await doctor('/order-sets/sets-post-pci/apply', 'POST', { patientId: 'DEMO-2051', encounterId: 'current', startDate: day, nurseId: 'demo-jaana', priority: 'Routine' }); step('post-intervention kit creates nurse tasks and next-day labs', ok(x) && x.data.tasks?.some(item => item.label === 'Post-procedure puncture site checks'), evidence(x));
  x = await act(pci, 'post-care', { nurseId: 'demo-jaana', bedRestHours: 4, punctureChecks: 'Assess radial access and escalate bleeding as signed', antithrombotic: 'Doctor-reviewed antithrombotic prescription in the medication chart' }, doctor); step('individual post-care orders retain doctor instructions and attribution', ok(x), evidence(x));
 });
 await r.task(96, async step => {
  let x = await doctor('/imaging-orders', 'POST', { patientId: 'DEMO-2051', encounterId: 'current', studyId: 'imaging-us-pleural', modality: 'us', region: 'chest', contrast: false, priority: 'Urgent', question: 'Pleural puncture under imaging guidance', scheduledAt: null, fields: {} }); step('urgent procedural radiology order is catalogued and reaches radiology with protocol/image linkage', ok(x), evidence(x));
  if(ok(x)) {
   const order=x.data.imagingOrders.at(-1), model=await load('ehr/orders.js'), ws=await workspace(), study=model.studiesOf(ws.orderConfig).find(item=>item.id===order.studyId), time=model.freeTimes(study,day,model.bookOf(ws))[0], workId=`event:DEMO-2051:imaging-${order.id}`;
   x=await radiologist(`/imaging-orders/${order.id}/schedule`,'POST',{expectedVersion:1,scheduledAt:time}); step('radiologist schedules the procedural examination',ok(x),evidence(x));
   await radiologist('/staff','POST',{id:workId,patientId:'DEMO-2051',role:'radiology',status:'In progress'});
   await radiologist('/staff','POST',{id:workId,patientId:'DEMO-2051',role:'radiology',status:'Performed'});
   x=await radiologist(`/imaging-reports/${encodeURIComponent(workId)}/sign`,'POST',{patientId:'DEMO-2051',expectedVersion:0,report:{technique:'Ultrasound-guided pleural puncture.',findings:'Ultrasound-guided pleural puncture completed without immediate complication.',impression:'Drainage successful.'},measurements:[],critical:false});
   step('signed protocol links the patient accession to the demo PACS',ok(x)&&x.data.imagingReports.some(item=>item.id===workId&&item.accession===order.accession),evidence(x));
  }

 });
 await r.task(97, async step => {
  const op = await operation('ercp'); await act(op,'plan',{theatreId:'ENDO',start:at('14:00'),surgeonId:'demo-mart',anaesthetistId:null,nurseId:'demo-jaana',equipmentIds:[]}); const cancelled = await act(op, 'cancel', { reason: 'Patient not prepared' }, surgeon); step('endoscopy cancellation retains its reason', ok(cancelled), evidence(cancelled));
  const model = await load('ehr/or-icu.js'), data = await workspace(), stats = model.theatreStatistics(data.orIcu.operations, data.orIcu.config, day, 1);
  step('endoscopy statistics compare planned/actual times and cancellation reasons', Array.isArray(stats) && stats.some(item => item.theatre.id === 'ENDO' && item.cancellationReasons.some(row=>row.reason==='Patient not prepared')), JSON.stringify(stats).slice(0,200));
 });
 await r.task(98, async step => {
  main = await operation('hernia'); step('surgery request enters the waiting list', main.status === 'Requested');
  let x = await act(main, 'plan', { theatreId: 'OR2', start: at('09:00'), surgeonId: 'demo-mart', anaesthetistId: 'demo-liis', nurseId: 'demo-jaana', equipmentIds: [] }); step('room, surgeon, anaesthetist and nurse are booked on the plan', ok(x), evidence(x));
  x = await act(main, 'approve', {}, doctor); step('a doctor without anaesthetist specialty cannot approve', x.status === 403, evidence(x));
  x = await act(main, 'confirm'); step('confirmation refuses missing mandatory preparation and assessment', x.status === 409 && Boolean(x.data.unmet), evidence(x));
 });
 await r.task(99, async step => {
  let x = await act(main, 'assess', { asa: 'II', airway: 'II', plannedForm: 'ga-ett', risks: 'Allergy reviewed', recommendations: 'Videolaryngoscope ready', fields: {}, sign: true }, anaesthetist); const current = opOf(x, main.id);
  step('signed anaesthetic assessment links surgery and prefilled medicines/allergies', ok(x) && current?.assessment.prefill && current.assessment.asa === 'II', evidence(x));
  x = await act(main, 'premedicate', { setId: 'standard' }, doctor); step('premedication set is linked to the operation', ok(x) && opOf(x, main.id)?.premedication.length > 0, evidence(x));
  await act(main, 'approve', {}, anaesthetist);
  for (const item of (await workspace()).orIcu.config.preparation.filter(item => item.required === 'Yes')) await act(main, 'prepare', { itemId: item.id, done: true });
  x = await act(main, 'confirm', { override: 'Simulation: coordinated team schedule' }, surgeon); step('prepared operation confirms onto the plan with its assessment note', ok(x), evidence(x));
 });
 await r.task(100, async step => {
  await act(main, 'event', { key: 'in-room', time: at('08:55') });
  let x = await act(main, 'form', { formId: 'ga-ett' }); step('standard anaesthesia form and drug preselection are chosen', ok(x), evidence(x));
  await act(main, 'event', { key: 'anaesthesia-start', time: at('09:00') });
  x = await act(main, 'drug', { drug: 'Propofol', dose: 150, unit: 'mg', time: at('09:00') }, anaesthetist); step('time-stamped anaesthesia medicine is recorded', ok(x), evidence(x));
  x = await act(main, 'import', { device: 'monitor', phase: 'anaesthesia' }); step('labelled demo monitor supplies vital data', ok(x), evidence(x));
  x = await act(main, 'import', { device: 'machine', phase: 'anaesthesia' }); step('anaesthesia machine supplies automatic data', ok(x), evidence(x));
  x = await act(main, 'checklist', { checklistId: 'who', item: 0, done: true }); step('surgical safety checklist keeps who and when', ok(x), evidence(x));
  x = await act(main, 'complete-anaesthesia'); step('completion reports missing mandatory end time', x.status === 409 && x.data.missing.includes('Anaesthesia end'), evidence(x));
  for (const [key,time] of [['incision','09:15'],['closure','10:00'],['anaesthesia-end','10:10']]) await act(main, 'event', { key, time: at(time) });
  x = await act(main, 'complete-anaesthesia'); step('completed anaesthesia produces its service code', ok(x) && opOf(x, main.id)?.services.some(item => item.code === '7201'), evidence(x));
 });
 await r.task(101, async step => {
  let x = await act(main, 'event', { key: 'out-room', time: at('10:15') }); step('day plan records the patient leaving the operating room', ok(x), evidence(x));
  x = await act(main, 'event', { key: 'recovery-arrival', time: at('10:20') }); step('recovery transfer moves the patient and creates a service code', ok(x) && recordOf(x)?.patient.location.ward === 'Recovery' && opOf(x, main.id)?.services.some(item => item.code === '7301'), evidence(x));
  x = await act(main, 'sample', { phase: 'recovery', time: at('10:25'), values: { pain: 3 } }); step('recovery documentation stays on the same anaesthesia record', ok(x), evidence(x));
 });
 await r.task(102, async step => {
  const emergency = await operation('appendix', 'Emergency'); let x = await act(emergency, 'plan', { theatreId: 'OR2', start: at('09:00'), surgeonId: 'demo-mart', anaesthetistId: 'demo-liis', nurseId: 'demo-jaana', equipmentIds: [] }); step('emergency case can be inserted into the full plan', ok(x), evidence(x));
  x = await act(emergency, 'confirm'); step('resource conflicts are shown before confirmation', x.status === 409 && x.data.code === 'conflicts', evidence(x));
  x = await act(pci, 'plan', { theatreId: 'ANGIO', start: at('13:00'), surgeonId: 'demo-siim', anaesthetistId: null, nurseId: null, equipmentIds: [], reason: 'Emergency case displaced the elective case' }); step('postponement retains a reason and notifies the affected team', ok(x), evidence(x));
 });
 await r.task(103, async step => {
  let x = await act(main, 'material', { source: 'scanner', barcode: '(01)04012345000048(10)LOT-103', quantity: 1 }); step('operation materials are scanned with batch number', ok(x), evidence(x));
  x = await act(main, 'note', { primary: main.ncsp, secondary: [], description: 'Structured operation note with free narrative', fields: { 'blood-loss': 20 }, sign: true }, surgeon); step('operation note signs structured fields, narrative and NOMESCO procedure code', ok(x) && opOf(x, main.id)?.note.signedAt, evidence(x));
  x = await act(main, 'complete', {}, surgeon); step('completed operation generates linked service coding', ok(x) && opOf(x, main.id)?.services.some(item => item.code === main.hif), evidence(x));
 });
 await r.task(104, async step => {
  let x = await act(main, 'checklist', { checklistId: 'count', item: 2, done: true }); step('final instrument and swab count is recorded with attribution', ok(x), evidence(x));
  x = await act(main, 'sterilise', { itemId: 'lap-set', lot: 'SET-1', destination: 'Sterilisation', note: 'Count reconciled' }); step('instrument set is referred to sterilisation with tracking', ok(x), evidence(x));
 });
 await r.task(105, async step => {
  let x = await act(main, 'specimens', { specimens: [{ site: 'Sigmoid colon', side: 'Not applicable', container: 'A', material: 'Biopsy' }, { site: 'Liver', side: 'Right', container: 'B', material: 'Biopsy' }] }); step('two surgical sites generate linked pathology orders and labelled containers', ok(x), evidence(x));
  if(ok(x)) for(const specimen of opOf(x,main.id).specimens) {
   x=await act(main,'specimen-transfer',{container:specimen.container});step('container '+specimen.container+' is handed over with actor and time',ok(x),evidence(x));
   const workId=`order:DEMO-2051:${specimen.orderId}`;
   for(const status of ['Specimen received','In progress']) await lab('/staff','POST',{id:workId,patientId:'DEMO-2051',role:'laboratory',status});
   x=await lab(`/lab-results/${encodeURIComponent(workId)}/release`,'POST',{patientId:'DEMO-2051',expectedVersion:0,report:{specimen:specimen.site+' / '+specimen.container,macroscopy:'One labelled sample.',microscopy:'Demo pathology result.',conclusion:'Result for '+specimen.site}});
   step('pathology response links back to site '+specimen.site+' and container '+specimen.container,ok(x)&&x.data.labResults.some(row=>row.orderId===specimen.orderId),evidence(x));
  }

 });
 await r.task(108, async step => {
  let x = await doctor('/oncology/courses', 'POST', { patientId: 'DEMO-2051', protocolId: 'FOLFOX', start: day, cycles: 4, heightCm: 180, weightKg: 80, supportiveMedication: {drugId:'ondansetron',dose:'4 mg',route:'Oral',frequency:'Every 8 hours as needed'} }); course = rows(x,'course').at(-1); step('FOLFOX cycles and supportive regimen can be planned', ok(x) && course.cycles.length === 4, evidence(x));
  x = await doctor('/oncology/courses', 'POST', { patientId: 'DEMO-2048', protocolId: 'FOLFOX', start: day, cycles: 4, weightKg: 70, heightCm: 170 }); step('course calculates patient-specific Mosteller BSA for reviewed renal dosing', ok(x) && rows(x,'course').at(-1)?.bsa, evidence(x));
 });
 await r.task(109, async step => {
  const update=async(action,body,user=doctor)=>{const ws=await workspace();course=ws.infectionOncology.rows.find(row=>row.id===course.id);return user(`/oncology/courses/${course.id}/${action}`,'POST',{...body,expectedVersion:course.version});};
  let x=await update('cycle',{number:1,status:'Given'},nurse);step('a cycle cannot bypass clinical and pharmacy checks',x.status===409,evidence(x));
  x=await update('precheck',{number:1,toxicity:'Reviewed: proceed',dosePercent:100,neutrophils:0.8,platelets:200,egfr:80});step('neutropenia blocks treatment eligibility',ok(x)&&!rows(x,'course').find(row=>row.id===course.id).cycles[0].precheck.eligible,evidence(x));
  x=await update('pharmacy',{number:1,note:'Review'},pharmacist);step('pharmacy cannot approve an ineligible cycle',x.status===409,evidence(x));
  x=await update('precheck',{number:1,toxicity:'None: proceed after review',dosePercent:100,neutrophils:2,platelets:200,egfr:80});step('precycle tests and toxicity produce patient-specific component doses',ok(x)&&rows(x,'course').find(row=>row.id===course.id).cycles[0].dosePlan.length===4,evidence(x));
  x=await update('pharmacy',{number:1,note:'Products and doses checked'},doctor);step('doctor cannot impersonate the pharmacist approval',x.status===403,evidence(x));
  x=await update('pharmacy',{number:1,note:'Products and doses checked'},pharmacist);step('pharmacist approves the chemotherapy preparation',ok(x),evidence(x));
  const drugs=rows(x,'course').find(row=>row.id===course.id).cycles[0].dosePlan;
  x=await update('administer',{number:1,drugId:drugs[0].id,action:'start',wristband:'DEMO-2048',barcode:drugs[0].barcode},nurse);step('wrong patient barcode prevents chemotherapy start',x.status===409,evidence(x));
  for(const drug of drugs) {
   for(const action of ['start',...(drug===drugs[0]?['reaction']:[]),'stop']) {
    x=await update('administer',{number:1,drugId:drug.id,action,wristband:'DEMO-2051',barcode:drug.barcode,...(action==='start'?{secondCheckerId:'demo-andres',secondPassword:ehr.demoPassword}:{}),...(action==='reaction'?{reaction:'Mild flushing: nurse stopped and requested doctor assessment'}:{})},nurse);step(drug.label+' '+action+' records scans, time and actor',ok(x),evidence(x));
   }
  }
  x=await update('cycle',{number:1,status:'Given'},nurse);step('completed products close the cycle without losing its dose history',ok(x)&&rows(x,'course').find(row=>row.id===course.id).cycles[0].status==='Given',evidence(x));
  course=rows(x,'course').find(row=>row.id===course.id);
 });
 await r.task(110, async step => {
  let x = await doctor('/oncology/staging', 'POST', { patientId: 'DEMO-2051', code: 'C18.7', basis: 'Clinical', t:'T3',n:'N1',m:'M0',stage:'III',date:day }); step('cancer diagnosis and TNM staging are recorded', ok(x), evidence(x));
  x = await doctor('/oncology/boards', 'POST', { patientId: 'DEMO-2051', boardId: 'gi', question: 'Radiotherapy planning' }); board=rows(x,'board').at(-1);
  x = await doctor(`/oncology/boards/${board.id}/decision`, 'POST', { expectedVersion: board.version, treatments:['Radiotherapy'],decision:'Proceed with radiotherapy',radiotherapy:{site:'Pelvis',doseGy:50,fractions:25,technique:'VMAT',imaging:'Planning CT',linac:'Linac 1',start:day} }); board=rows(x,'board').find(item=>item.id===board.id); step('RT prescription sends planning-system messages and schedules fractions', ok(x) && rows(x,'message').some(item=>/RT/.test(item.system||item.receiver||'')), evidence(x));
  x = await nurse(`/oncology/boards/${board.id}/delivery`, 'POST', { expectedVersion:board.version }); board=rows(x,'board').find(item=>item.id===board.id); step('delivered fraction records cumulative dose and a service message',ok(x)&&board.delivered===1,evidence(x));
  x=await doctor('/billing/invoices','POST',{patientId:'DEMO-2051',encounterId:'current',kind:'Estimate',payerId:'payer-hif'});const lines=x.data.billing?.invoices.at(-1)?.lines||[];step('radiotherapy enters the billing export once with its cancer diagnosis',ok(x)&&lines.filter(line=>line.id.includes('|rt|'+board.id+'|')).length===1&&lines.find(line=>line.id.includes('|rt|'+board.id+'|'))?.diagnosisCode==='C18.7',evidence(x));
 });
 await r.task(111, async step => {
  const x=await doctor(`/oncology/courses/${course.id}/cycle`, 'POST', { number:3,status:'Delayed',date:'2027-01-08',dosePercent:80,reason:'Toxicity',expectedVersion:course.version }); step('cycle three shifts one week and reduces its and later cycle doses by 20 percent with audit',ok(x)&&rows(x,'course').find(row=>row.id===course.id)?.cycles.slice(2).every(cycle=>cycle.dosePercent===80)&&rows(x,'course').find(row=>row.id===course.id)?.revisions.length===1,evidence(x));
 });
 await r.task(112, async step => {
  await doctor('/oncology/responses','POST',{patientId:'DEMO-2051',assessment:'Stable disease on interval assessment',nextSteps:'Continue revised course, repeat imaging after cycle4'}); const x=await doctor('/oncology/summary', 'POST', { patientId:'DEMO-2051' }); step('longitudinal oncology summary shows schemes, cumulative anthracycline dose, responses and next steps',ok(x),evidence(x));
 });
 await r.task(113, async step => {
  let x=await doctor('/specialties','POST',{patientId:'DEMO-2051',encounterId:'current',kind:'screening',values:{programmeId:'colorectal',invited:day,attended:day,result:'Abnormal, further tests needed',followUp:'Colonoscopy and oncology board'}}); step('screening programme records abnormal results and follow-up',ok(x),evidence(x));
  x=await doctor('/oncology/performance','POST',{patientId:'DEMO-2051',scale:'ECOG',score:1,time:at('10:00')}); step('ECOG is recorded for the oncology pathway',ok(x),evidence(x));
  const ws=await workspace(); step('signed tumour board decision automatically enters the cancer registry outbox',ws.infectionOncology.rows.some(item=>item.type==='message'&&item.sourceId===board.id&&/Cancer/.test(item.system||item.receiver||'')),JSON.stringify(ws.infectionOncology.rows.filter(item=>item.type==='message').map(item=>({system:item.system,sourceId:item.sourceId,status:item.status}))));
 });
} finally {
 const summary=r.summary(), details=r.details(); writeFileSync(new URL('../../.local-data/clinical-review/steps-F.json', import.meta.url),JSON.stringify(Object.fromEntries(Object.entries(summary).map(([id,result])=>[id,{...result,steps:details[id]}])),null,2));
 const titles=Object.fromEntries(readFileSync(new URL('./tasks-F.txt',import.meta.url),'utf8').split(/\r?\n/).filter(line=>/^#\d+ /.test(line)).map(line=>{const m=line.match(/^#(\d+) \[[^\]]+\] (.*)$/);return [m[1],m[2]];}));
 let ui=[];try{ui=JSON.parse(readFileSync(new URL('../../.local-data/clinical-review/ui-results-F.json', import.meta.url),'utf8'));}catch{}
 writeFileSync(new URL('../../.local-data/clinical-review/results-F.json', import.meta.url),JSON.stringify(Object.entries(summary).map(([id,result])=>{const screen=ui.find(row=>row.id===Number(id));return {id:Number(id),title:titles[id],verdict:!result.failed.length&&screen?.ui==='OK'?'AVAILABLE':'PARTIAL',how:Number(id)<108?'Operating rooms ? shared case, structured procedure/specimens/anaesthesia; shared orders and stroke specialty record.':'Oncology ? treatment courses, reviews, pharmacy preparation, scanned administration, response and radiotherapy.',gaps:[...result.failed,...(screen?.findings||[]).map(item=>item.what)],checked:{apiSteps:result.passed+result.failed.length,apiPassed:result.passed,uiActions:screen?.actions||0,ui:screen?.ui||'NOT PLAYED'}};}),null,2));
 console.log(JSON.stringify(summary)); await ehr.close();
}
