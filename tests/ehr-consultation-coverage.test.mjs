import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { consultationRoute, initialCoverage, onDuty, effectiveHead, dutyWindow } from '../ehr/consultation-coverage.js';
import { staff } from '../ehr/care-teams.js';

const period = {start:'2026-12-01T00:00:00Z',end:'2026-12-21T10:00:00Z'};
const now = '2026-12-04T08:30:00Z';
const unitId = 'medicine', primary = 'demo-eleri', senior = 'demo-siim', resident = 'demo-rasmus', head = 'demo-helen';
const request = { patientId:'DEMO-2048',encounterId:'current',targetType:'specialty',targetId:'internal-medicine',priority:'Urgent',question:'Fictional ward consultation' };
const appointment = {kind:'leadership',unitId,wardId:'4b',userId:head,acting:false,...period};
const cover = {kind:'cover',unitId,dutyId:'IM-WARD-DUTY',userId:primary,replacementId:senior,...period};
const absence = {unitId,userId:primary,reason:'Fictional absence',...period};
const ok = response => { assert.equal(response.status,200,response.data.error); return response.data; };
const schedule = (who,body) => who('/teamwork/coverage','POST',body);
const item = row => ({id:row.id,expectedVersion:row.version});
const assign = (who,rows,userId,action='assign',reason) => who('/referrals/assign','POST',{items:rows.map(item),action,userId,reason});
const accept = (who,row) => who('/referrals/' + row.id + '/accept','POST',{expectedVersion:row.version});
const get = (data,row) => data.referrals.find(ref => ref.id === row.id);

test('a psychiatric consultation keeps its access policy when saved as a general answer', async t => {
  const app = await fixture();
  t.after(() => app.close());
  const ward = await app.as(), specialist = await app.as('demo-psychiatrist');
  const assistant = await app.as('demo-hooldaja'), office = await app.as('demo-records');
  const { patientId, encounterId } = request;
  const question = 'Privateconsultrequest', body = 'Privateconsultreply', extra = 'Privateconsultaddendum';
  const referral = ok(await ward('/referrals', 'POST', { ...request, targetId: 'psychiatry', question })).referrals.at(-1);
  ok(await accept(specialist, referral));
  const signed = ok(await specialist('/notes', 'POST', { patientId, encounterId, kind: 'consultation', referralId: referral.id, status: 'Signed', body }));
  const answer = get(signed, referral).noteId;
  const generic = 'Privategenericentry', ordinary = 'Ordinarywardentry', assessment = 'Privatepsychiatricadmission';
  ok(await specialist('/notes', 'POST', { patientId, encounterId, kind: 'admission', status: 'Signed', body: assessment }));
  for (const [author, text] of [[specialist, generic], [ward, ordinary]]) {
    ok(await author('/notes', 'POST', { patientId, encounterId, kind: 'clinical', status: 'Signed', body: text }));
  }
  ok(await specialist('/notes/' + answer + '/addendum', 'POST', { body: extra }));
  const copy = 'Privateconsultcopy';
  ok(await ward('/notes', 'POST', { patientId, encounterId, kind: 'clinical', status: 'Signed', body: copy, copiedFrom: answer, copyReviewed: true }));
  const receiving = ok(await ward('/workspace'));
  const record = data => data.records.find(row => row.patient.id === patientId);
  assert.ok(record(receiving).notes.some(note => note.id === answer && note.body === body));
  assert.ok(record(receiving).notes.some(note => note.body === assessment && note.sourceServices?.includes('psychiatry')));
  assert.ok(record(receiving).notes.some(note => note.body === generic && note.sourceServices?.includes('psychiatry')));
  assert.ok(record(receiving).notes.some(note => note.addendumTo === answer && note.body === extra));
  for (const [viewer, userId] of [[assistant, 'demo-hooldaja'], [office, 'demo-records']]) {
    if (record(ok(await viewer('/workspace')))?.restricted) {
      ok(await ward('/patients/' + patientId + '/access-grants', 'POST', { userId, durationHours: 1, reason: { kind: 'consultation' } }));
    }
    const workspace = ok(await viewer('/workspace'));
    assert.ok(record(workspace) && !record(workspace).restricted, 'use a patient the viewer may open');
    assert.equal(get(workspace, referral), undefined);
    assert.ok(record(workspace).notes.some(note => note.body === ordinary));
    assert.equal(record(workspace).notes.some(note => note.id === answer || note.addendumTo === answer), false);
    for (const data of [workspace, ok(await viewer('/patients/' + patientId + '/history')),
      ok(await viewer('/patients/' + patientId + '/notes?limit=25&order=event'))]) {
      for (const item of [question, body, extra, copy, generic, assessment]) assert.equal(JSON.stringify(data).includes(item), false, item);
    }
    const search = await viewer('/search?q=' + body);
    if (search.status !== 403) assert.equal(ok(search).total, 0);
  }
});

test('the requesting ward wins, night duties span Tallinn midnight, dated appointments and cover expire', () => {
  const overnight = {...initialCoverage[3],id:'night',source:'ward:3a',from:'21:00',until:'07:00',days:[4],userId:senior};
  assert.ok(onDuty(overnight,'2026-12-03T23:30:00Z'));
  assert.ok(!onDuty(overnight,'2026-12-04T05:00:00Z'));
  const route = (rows,at=now) => consultationRoute({...request,origin:{wardId:'3a',unitId:'surgery'}},[...initialCoverage,...rows],staff,at);
  assert.deepEqual(route([overnight],'2026-12-03T23:30:00Z').recipientIds,[senior]);
  assert.deepEqual(route([cover]).recipientIds,[senior]);
  assert.deepEqual(route([cover],cover.end).recipientIds,[primary]);
  const absent = {...absence,kind:'absence'};
  assert.deepEqual(route([absent,appointment]).allocatorIds,[head]);
  assert.deepEqual(route([absent,appointment,{...absent,userId:head}]).allocatorIds,[senior]);
  const acting = {...appointment,wardId:null,acting:true};
  assert.equal(effectiveHead({id:senior,headOf:unitId},[acting],now).headOf,null);
  assert.equal(effectiveHead({id:head},[acting],now).headOf,unitId);
  assert.equal(effectiveHead({id:senior,headOf:unitId},[acting],period.end).headOf,unitId);
});

test('ED uses the first line while the second line covers nights and weekends using the shift start date', () => {
  const line = {kind:'consultSlot', dutyId:'IM-CALL', date:'2026-12-04',userId:primary,phone:'4108'};
  const route = (time, emergency = false) => consultationRoute({...request,origin:{emergency}},[...initialCoverage,line],staff,time + '+02:00');
  assert.deepEqual(route('2026-12-05T05:30',true).phones,['4101']);
  assert.deepEqual(route('2026-12-05T05:30').phones,['4108']);
  assert.deepEqual(route('2026-12-05T05:30').recipientIds,[primary]);
  assert.equal(route('2026-12-05T08:00').dutyId,'IM-WARD-DUTY');
  assert.equal(route('2026-12-05T09:00').dutyId,'IM-WEEKEND');
  assert.equal(route('2026-12-06T16:59').dutyId,'IM-WEEKEND');
  assert.equal(route('2026-12-06T17:00').dutyId,'IM-WARD-DUTY');
  assert.equal(route('2026-12-07T20:00').dutyId,'IM-CALL');
});

test('psychiatry consultations reach the consultant on weekday days and the on-call resident at night and at weekends', () => {
  const route = (time, origin) => consultationRoute({ ...request, targetId: 'psychiatry', origin }, initialCoverage, staff, time);
  const ed = { emergency: true, wardId: 'ed', unitId: 'emergency' }, ward = { wardId: 'psych', unitId: 'psychiatry' };
  assert.deepEqual(route('2027-03-11T08:30:00+02:00', ed).recipientIds, ['demo-psychiatrist']);
  assert.deepEqual([route('2027-03-14T01:50:00+02:00', ward).recipientIds, route('2027-03-14T01:50:00+02:00', ward).phones], [['demo-psych-resident'], ['4401']]);
  assert.deepEqual(route('2027-03-13T11:00:00+02:00', ward).recipientIds, ['demo-psych-resident']);
});

test('parallel positions retain the claimed line, phone and substitute. Escalation avoids the owner', () => {
  const second = {...initialCoverage[3],id:'additional',userId:senior,phone:'4102',start:now};
  const slot = {kind:'consultSlot', dutyId:second.id, date:'2026-12-04',userId:senior,phone:'4444'};
  assert.equal(dutyWindow(second,slot.date).start,now);
  const rows = [...initialCoverage,second,slot];
  const open = {...request,origin:{},status:'Requested'};
  const routing = consultationRoute(open,rows,staff,now);
  const accepted = {...open,routing,status:'Accepted',handledById:senior,dueAt:period.start};
  const result = consultationRoute(accepted,[...rows,appointment,{...cover,dutyId:second.id,userId:senior,replacementId:primary}],staff,now);
  assert.equal(result.dutyId,second.id);
  assert.deepEqual(result.phones,['4444']);
  assert.equal(result.handoverTo,primary);
  assert.deepEqual(result.allocatorIds,[head]);
  const none = consultationRoute(open,[...initialCoverage,...[primary,senior].map(userId => ({kind:'absence',...period,userId}))],staff,now);
  assert.equal(none.unallocated,true);
  assert.deepEqual(none.recipientIds,[]);
  assert.deepEqual(none.allocatorIds,[]);
});

test('acting department head and standing access remain separate. Only admins establish specialty ownership', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), acting = await app.as(head), chief = await app.as(senior);
    const appointed = ok(await schedule(admin,{...appointment,wardId:null,acting:true}));
    const person = (data,id) => data.demoUsers.find(row => row.id === id);
    assert.equal(person(appointed,head).standingHeadOf,null);
    assert.equal(person(appointed,senior).standingHeadOf,unitId);
    assert.equal(ok(await chief('/workspace')).currentUser.headOf,null);
    const changed = ok(await admin('/admin/users/' + head,'PUT',{role:'doctor',admin:false,headOf:person(appointed,head).standingHeadOf,idleMinutes:45}));
    assert.equal(person(changed,head).standingHeadOf,null);
    assert.equal(person(changed,head).headOf,unitId);
    assert.equal((await schedule(acting,{kind:'consultTeam',unitId,wardId:null,specialtyId:'cardiology',memberIds:[head],supervisorId:head,name:'Fictional rota'})).status,403);
    assert.equal((await schedule(admin,{...appointment,wardId:null,userId:'demo-mart'})).status,409);
    assert.equal((await schedule(admin,{...appointment,wardId:null,unitId:'surgery',userId:senior})).status,409);
    const ref = ok(await admin('/referrals','POST',request)).referrals.at(-1);
    const advance = async now => ok(await admin('/admin/clock','PUT',{now,mode:'fixed',expectedVersion:ok(await admin('/clock')).version}));
    const night = await advance('2026-12-04T20:01');
    assert.equal(get(night,ref).routing.dutyId,'IM-CALL');
    const changes = ok(await admin('/patients/' + request.patientId + '/history')).history;
    assert.ok(changes.some(entry => entry.entityId === ref.id && entry.action === 'referral.rerouted' && entry.after.dutyId === 'IM-CALL'));
    const expired = await advance('2026-12-22T11:00');
    assert.equal(person(expired,head).headOf,null);
    assert.equal(person(expired,senior).headOf,unitId);
  } finally { await app.close(); }
});

test('a calendar assignment affects routing and can be restored. A coordinator allocates without accepting', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), coordinator = await app.as('demo-toomas');
    assert.ok(ok(await coordinator('/workspace')).records.find(row => row.patient.id === request.patientId).restricted);
    const slot = {kind:'consultSlot',unitId,dutyId:'IM-WARD-DUTY',date:'2026-12-04',userId:senior,phone:'4123'};
    assert.equal((await schedule(coordinator,slot)).status,403);
    assert.equal((await schedule(admin,{...slot,phone:'bad'})).status,400);
    const saved = ok(await schedule(admin,slot)).teamwork.coverage.find(row => row.kind === 'consultSlot');
    assert.equal((await schedule(admin,slot)).status,409);
    const ref = ok(await admin('/referrals','POST',request)).referrals.at(-1);
    assert.deepEqual(ref.routing.recipientIds,[senior]);
    assert.deepEqual(ref.routing.phones,['4123']);
    assert.deepEqual(get(ok(await schedule(admin,{...slot,...item(saved),restore:true})),ref).routing.recipientIds,[primary]);
    const duty = {kind:'consultDuty',unitId,teamId:'IM-WARD',source:'ward:4b',userId:null,coordinatorId:'demo-toomas',days:[0,1,2,3,4,5,6],from:'',until:'',...period};
    ok(await schedule(admin,duty));
    assert.equal((await accept(coordinator,ref)).status,403);
    assert.equal((await assign(coordinator,[ref],'demo-toomas','take')).status,403);
    assert.ok(get(ok(await coordinator('/workspace')),ref));
    const allocated = ok(await assign(coordinator,[ref],senior));
    assert.ok(allocated.records.find(row => row.patient.id === request.patientId).restricted);
    assert.equal(get(allocated,ref),undefined);
    assert.deepEqual(get(ok(await admin('/workspace')),ref).routing.recipientIds,[senior]);
  } finally { await app.close(); }
});

test('acting ward head allocates unclaimed work atomically, hands over accepted work and keeps deadlines and drafts', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), doctor = await app.as(primary), chief = await app.as(senior), acting = await app.as(head);
    assert.equal((await schedule(doctor,appointment)).status,403);
    assert.equal((await schedule(chief,{...appointment,wardId:null})).status,403);
    ok(await schedule(chief,{...appointment,userId:'demo-anu'}));
    assert.equal((await schedule(admin,appointment)).status,409);
    ok(await schedule(admin,{...appointment,acting:true}));
    const first = ok(await admin('/referrals','POST',request)).referrals.at(-1);
    assert.deepEqual(first.routing.recipientIds,[primary]);
    assert.equal((await accept(chief,first)).status,403);
    const accepted = get(ok(await accept(doctor,first)),first);
    ok(await doctor('/notes','POST',{patientId:request.patientId,encounterId:'current',kind:'consultation',referralId:first.id,status:'Draft',body:'Fictional unfinished review'}));
    const second = ok(await admin('/referrals','POST',request)).referrals.at(-1);
    ok(await doctor('/teamwork/absences','POST',absence));
    const third = ok(await admin('/referrals','POST',request)).referrals.at(-1);
    const data = ok(await acting('/workspace'));
    assert.ok(data.teamwork.notices.some(n => n.label === 'Review consultation coverage'));
    assert.deepEqual(get(data,second).routing.allocatorIds,[head]);
    assert.deepEqual(third.routing.allocatorIds,[head]);
    assert.equal(get(data,accepted).routing.reason,'Handover required');
    assert.equal((await assign(chief,[second],senior)).status,403);
    assert.equal((await assign(acting,[second],primary)).status,400);
    assert.equal((await assign(acting,[second,{...third,version:99}],senior)).status,409);
    const allocated = ok(await assign(acting,[second,third],senior));
    assert.equal(get(allocated,second).dueAt,second.dueAt);
    assert.deepEqual(get(allocated,third).routing.recipientIds,[senior]);
    assert.equal((await assign(acting,[accepted],senior,'override')).status,400);
    ok(await assign(acting,[accepted],senior,'offer'));
    const offered = get(ok(await chief('/workspace')),first);
    const taken = get(ok(await assign(chief,[offered],senior,'take')),first);
    assert.equal(taken.handledById,senior);
    assert.equal(taken.dueAt,first.dueAt);
    assert.equal(taken.allocations.length,2);
    const draft = ok(await doctor('/workspace')).records.find(r => r.patient.id === first.patientId).notes.find(n => n.pendingReferralId === first.id && n.authorId === primary);
    assert.equal(draft.canEdit,false);
    assert.equal((await doctor('/notes/' + draft.id,'PUT',{expectedVersion:draft.version,status:'Draft',body:'Stale revision'})).status,403);
    assert.equal((await schedule(acting,{...cover,replacementId:primary})).status,400);
    ok(await schedule(acting,cover));
    assert.equal((await schedule(acting,cover)).status,409);
    assert.equal(ok(await admin('/referrals','POST',request)).referrals.at(-1).routing.covering,true);
  } finally { await app.close(); }
});

test('rotation and shared duty support a single claim and the designated resident countersigner', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), junior = await app.as(resident), supervisor = await app.as(senior), other = await app.as(primary);
    const teamId = 'IM-WARD';
    ok(await schedule(admin,{kind:'rotation',unitId,teamId,userId:resident,...period}));
    const duty = {kind:'consultDuty',unitId,teamId,source:'ward:4b',userId:null,days:[0,1,2,3,4,5,6],from:'',until:'',...period};
    ok(await schedule(admin,duty));
    assert.equal((await schedule(admin,duty)).status,409);
    const first = ok(await admin('/referrals','POST',request)).referrals.at(-1);
    assert.ok(first.routing.shared,JSON.stringify(first.origin));
    assert.ok(first.routing.recipientIds.includes(resident));
    const accepted = get(ok(await accept(junior,first)),first);
    assert.deepEqual(accepted.routing.recipientIds,[resident]);
    assert.equal(accepted.routing.supervisorId,senior);
    assert.equal((await accept(other,first)).status,403);
    assert.equal((await junior('/notes','POST',{patientId:first.patientId,encounterId:'current',kind:'consultation',referralId:first.id,body:'Fictional private opinion',audience:'author-and-named',allowedUserIds:[]})).status,400);
    const response = ok(await junior('/notes','POST',{patientId:first.patientId,encounterId:'current',kind:'consultation',referralId:first.id,body:'Fictional resident opinion'}));
    const note = response.records.find(r => r.patient.id === first.patientId).notes.find(n => n.pendingReferralId === first.id);
    const sign = who => who('/notes/' + note.id + '/sign','POST',{expectedVersion:note.version});
    assert.equal((await sign(other)).status,403);
    assert.equal(get(ok(await sign(supervisor)),first).status,'Answered');
  } finally { await app.close(); }
});

test('out of hours, the substitute of an off-duty team supervisor allocates the request', () => {
  const team = {kind:'consultTeam',id:'CARD',unitId,specialtyId:'cardiology',wardId:'4a',memberIds:['demo-peeter','demo-anu'],supervisorId:'demo-peeter',version:1};
  const duty = {...initialCoverage[3],id:'CARD-DAY',teamId:'CARD',specialtyId:'cardiology',source:'all',userId:'demo-peeter',days:[1,2,3,4,5],from:'08:00',until:'16:00'};
  const away = {kind:'cover',unitId,dutyId:'CARD-DAY',userId:'demo-peeter',replacementId:'demo-anu',start:'2026-12-04T14:00:00Z',end:'2026-12-06T22:00:00Z'};
  const route = rows => consultationRoute({...request,targetId:'cardiology',origin:{wardId:'ed',unitId:'emergency',emergency:true}},[team,duty,...rows],staff,'2026-12-04T18:15:00Z');
  assert.ok(route([]).allocatorIds.includes('demo-peeter'));
  assert.deepEqual(route([away]).allocatorIds,['demo-anu']);
});

test('team members see their team\'s open requests and the accepted owner answers from the row', async () => {
  const { consultationPanel } = await import('../ehr/consultation-queue.js');
  const { referralHours } = await import('../ehr/referrals.js');
  const routing = {teamId:'IM-WARD',teamName:'IM – Inpatient',recipientIds:['demo-eleri'],allocatorIds:[],lines:[],phones:[],reason:''};
  const base = {patientId:'P1',origin:{wardId:'4b',unitId},priority:'Routine',dueAt:'2026-12-05T08:00:00Z',question:'Fictional question',version:1};
  const referrals = [{...base,id:'R1',status:'Requested',routing},{...base,id:'R2',status:'Accepted',handledById:senior,routing:{...routing,recipientIds:[senior]}}];
  const records = [{patient:{id:'P1',name:'Fictional Patient'},notes:[]}];
  const panel = user => consultationPanel({state:{currentUser:{id:user},referrals,demoUsers:staff,teamwork:{coverage:initialCoverage,absences:[]}},stamp:value => value},records);
  const html = panel(senior);
  assert.match(html, /data-consult-tab="Team requests"/);
  assert.match(html, /data-referral-answer="R2"/, 'the owner answers an accepted request from the worklist');
  assert.doesNotMatch(panel('demo-mart'), /Team requests/, 'other teams do not see the request');
  assert.equal(referralHours('Urgent'), 2);
  assert.equal(referralHours('Urgent', {referralHoursUrgent:4}), 4);
});

test('an orthopaedic consultation reaches the orthopaedic surgeon, who gains access and accepts it; the general surgeon cannot', async () => {
  const consult = { patientId:'DEMO-2048',encounterId:'current',targetType:'specialty',targetId:'orthopaedics',priority:'Urgent',question:'Fictional wrist fracture, please review.' };
  assert.deepEqual(consultationRoute({...consult,origin:{emergency:true}},initialCoverage,staff,'2026-12-04T10:00:00+02:00').recipientIds, ['demo-ortho'], 'From the ED too');
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), ortho = await app.as('demo-ortho'), surgeon = await app.as('demo-mart');
    assert.equal(ok(await ortho('/workspace?checkAccess=DEMO-2048')).restricted, true, 'No access before the consultation');
    const sent = ok(await doctor('/referrals','POST',consult)).referrals.find(item => item.targetId === 'orthopaedics');
    assert.deepEqual([sent.routing.intendedId, sent.routing.recipientIds], ['demo-ortho', ['demo-ortho']]);
    assert.notEqual(ok(await ortho('/workspace?checkAccess=DEMO-2048')).restricted, true, 'No access reason needed');
    assert.equal((await surgeon(`/referrals/${sent.id}/accept`,'POST',{expectedVersion:sent.version})).status, 403, 'Not a recipient');
    assert.equal(ok(await ortho(`/referrals/${sent.id}/accept`,'POST',{expectedVersion:sent.version})).referrals.find(item => item.id === sent.id).status, 'Accepted');
  } finally { await app.close(); }
});
