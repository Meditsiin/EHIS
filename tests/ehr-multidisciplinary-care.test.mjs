// Allied health roles, discharge placement, multidisciplinary meetings and the pharmacist's review. All data is fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { getDemoNow } from '../ehr/model.js';
import { anticholinergicBurden } from '../ehr/medication-chart.js';
import { canWrite } from '../ehr/specialties.js';

const maya = 'DEMO-2048';
const ok = response => { assert.equal(response.status, 200, JSON.stringify(response.data).slice(0, 300)); return response.data; };
const inHours = hours => new Date(Date.parse(getDemoNow()) + hours * 3600000).toISOString();
// [user, note kind, referral target]
const allied = [['demo-slt', 'speech-therapy', 'speech-therapy'], ['demo-ot', 'occupational-therapy', 'occupational-therapy'], ['demo-dietitian', 'dietetics', 'dietetics'], ['demo-social', 'social-work', 'social-work']];

let app;
test.before(async () => { app = await fixture(); });
test.after(() => app?.close());

test('allied health staff answer their own referrals with their own note type; the social worker plans placement but not the time', async () => {
  const doctor = await app.as('demo-andres');
  ok(await doctor(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } }));
  const note = (kind, extra) => ({ patientId: maya, encounterId: 'current', kind, body: `${kind} note.`, ...extra });
  for (const [index, [userId, noteKind, targetId]] of allied.entries()) {
    const me = await app.as(userId), [otherId, otherKind] = allied[(index + 1) % allied.length], other = await app.as(otherId);
    assert.equal((await me(`/patients/${maya}/history`)).status, 200, `${userId} reads Ward 4B`);
    let referral = ok(await doctor('/referrals', 'POST', { patientId: maya, encounterId: 'current', targetType: 'specialty', targetId, priority: 'Routine', question: `Please assess (${targetId}).` }))
      .referrals.find(item => item.targetId === targetId && item.status === 'Requested');
    assert.equal((await other('/notes', 'POST', note(otherKind, { referralId: referral.id }))).status, 403, 'Only the service answers its referral');
    if (referral.routing) referral = ok(await me(`/referrals/${referral.id}/accept`, 'POST', { expectedVersion: referral.version })).referrals.find(item => item.id === referral.id);
    assert.equal((await me('/notes', 'POST', note('clinical'))).status, 403, `${userId} writes no clinical note`);
    const data = ok(await me('/notes', 'POST', note(noteKind, { referralId: referral.id })));
    assert.equal(data.referrals.find(item => item.id === referral.id).status, 'Answered', userId);
  }
  assert.equal((await doctor('/notes', 'POST', note('social-work'))).status, 403, 'Doctors write no therapist notes');
  assert.equal((await doctor('/notes', 'POST', note('therapy'))).status, 400);

  const social = await app.as('demo-social'), dietitian = await app.as('demo-dietitian');
  const vitals = { patientId: maya, round: '2026-12-04T08:00:00.000Z', time: '2026-12-04T08:20:00.000Z', values: { heartRate: 88, systolic: 130, diastolic: 80, respiratoryRate: 18, spo2: 96, oxygen: false, consciousness: 'A', temperature: 37.4 } };
  assert.equal((await social('/vitals', 'POST', vitals)).status, 403);
  assert.equal((await social('/medications', 'POST', { patientId: maya, drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours' })).status, 403);
  ok(await dietitian('/scores', 'POST', { patientId: maya, encounterId: 'current', scoreId: 'nrs2002', values: { nutrition: 1, disease: 1, age: 1 }, correction: null }));

  // Placement: the social worker sets the destination; the planned time stays with ward staff.
  const route = `/patients/${maya}/bed-plan`, planOf = data => data.bedPlans.find(item => item.patientId === maya), tomorrow = inHours(24);
  ok(await doctor(route, 'PUT', { encounterId: 'current', profile: null, plannedDischarge: tomorrow }));
  ok(await social(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } }));
  const placement = { encounterId: 'current', destination: 'Care home', receiving: 'Kaasiku Care Home, ward 2' };
  assert.equal((await social(route, 'PUT', { ...placement, destination: 'Mars' })).status, 400);
  assert.equal((await social(route, 'PUT', { ...placement, plannedDischarge: tomorrow })).status, 403, 'The date stays with ward staff');
  const plan = planOf(ok(await social(route, 'PUT', placement)));
  assert.deepEqual([plan.destination, plan.receiving, plan.plannedDischarge], ['Care home', 'Kaasiku Care Home, ward 2', tomorrow]);
  const assistant = await app.as('demo-hooldaja');
  await assistant(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } });
  assert.equal((await assistant(route, 'PUT', placement)).status, 403, 'A care assistant does not plan placement');
});

test('the psychologist and the addiction counsellor answer referrals with their own note only; psychiatry clinic visits can be booked', async () => {
  const doctor = await app.as('demo-andres');
  ok(await doctor(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } }));
  const note = (kind, extra) => ({ patientId: maya, encounterId: 'current', kind, body: `${kind} note.`, ...extra });
  for (const [userId, kind, other] of [['demo-psychologist', 'psychology', 'addiction-counselling'], ['demo-addiction', 'addiction-counselling', 'psychology']]) {
    const me = await app.as(userId);
    ok(await me(`/patients/${maya}/access`, 'POST', { reason: { kind: 'consultation' } }));
    let referral = ok(await doctor('/referrals', 'POST', { patientId: maya, encounterId: 'current', targetType: 'specialty', targetId: kind, priority: 'Routine', question: 'Please see her.' }))
      .referrals.find(item => item.targetId === kind && item.status === 'Requested');
    if (referral.routing) referral = ok(await me(`/referrals/${referral.id}/accept`, 'POST', { expectedVersion: referral.version })).referrals.find(item => item.id === referral.id);
    for (const refused of ['clinical', other, 'social-work']) assert.equal((await me('/notes', 'POST', note(refused))).status, 403, `${userId} writes no ${refused} note`);
    assert.equal(ok(await me('/notes', 'POST', note(kind, { referralId: referral.id }))).referrals.find(item => item.id === referral.id).status, 'Answered', userId);
  }
  // The counsellor refers on to the outpatient addiction service; the psychologist writes the safety plan.
  const counsellor = await app.as('demo-addiction'), psychologist = await app.as('demo-psychologist');
  const onward = { patientId: maya, encounterId: 'current', targetType: 'external', targetId: 'addiction-service', priority: 'Routine', question: 'Outpatient follow-up after detoxification' };
  ok(await counsellor('/referrals', 'POST', onward));
  assert.equal((await psychologist('/referrals', 'POST', onward)).status, 403);
  assert.ok(canWrite('safetyPlan', { role: 'physiotherapist', roles: ['psychologist'] }) && !canWrite('safetyPlan', { role: 'physiotherapist', roles: ['addiction-counsellor'] }));
  const now = Date.parse(getDemoNow()), plan = { patientId: maya, encounterId: 'current', kind: 'safetyPlan', values: { time: new Date(now - 3600000).toISOString(), risks: ['Suicide'], riskLevel: 'Medium', concerns: 'Overdose after a breakup', warningSigns: 'Drinking alone', coping: 'A walk', support: 'Mother', contact: 'Ward, 112', meansSafety: '', responsibleId: 'demo-psychiatrist', reviewAt: new Date(now + 86400000).toISOString() } };
  assert.equal((await counsellor('/specialties', 'POST', plan)).status, 403);
  assert.ok(ok(await psychologist('/specialties', 'POST', plan)).records.find(item => item.patient.id === maya).specialties.some(item => item.kind === 'safetyPlan'));

  const booking = { patientId: maya, templateId: 'TPL-PSYCH-OP', start: '2026-12-07T10:00:00+02:00', priority: 'Routine', visitType: 'Follow-up visit', reason: 'Psychiatric follow-up', confirmWarnings: true };
  assert.equal((await doctor('/appointments', 'POST', { ...booking, start: '2026-12-08T10:00:00+02:00' })).status, 400, 'Not a clinic day');
  const appointment = ok(await doctor('/appointments', 'POST', booking)).outpatient.appointments.find(item => item.templateId === 'TPL-PSYCH-OP');
  assert.deepEqual([appointment.clinic, appointment.userId, appointment.room], ['Psychiatry', 'demo-psychiatrist', 'Psychiatric consultation']);
});

test('an MDT invites nurses and therapists but not the laboratory; only the convener records the plan and late answers are refused', async () => {
  const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), physio = await app.as('demo-katrin'), pharmacist = await app.as('demo-apteek');
  const meeting = { patientId: maya, encounterId: 'current', at: getDemoNow(), place: 'Ward 4B meeting room', question: 'Discharge plan and anticoagulation restart' };
  const fields = { 'Responsible clinical service': 'Internal medicine' };
  assert.equal((await doctor('/consilia', 'POST', { ...meeting, participantIds: ['demo-andres', 'demo-anneli'] })).status, 400, 'The laboratory is not an MDT participant');
  assert.equal((await nurse('/consilia', 'POST', { ...meeting, participantIds: ['demo-jaana', 'demo-katrin'] })).status, 403, 'A nurse does not convene');
  const later = ok(await doctor('/consilia', 'POST', { ...meeting, participantIds: ['demo-jaana', 'demo-katrin'], at: inHours(2) })).consilia.at(-1);
  assert.equal((await doctor(`/consilia/${later.id}/decision`, 'POST', { expectedVersion: 1, plan: 'Too early', fields })).status, 403, 'No plan before the meeting while answers are open');
  let row = ok(await doctor('/consilia', 'POST', { ...meeting, participantIds: ['demo-jaana', 'demo-katrin', 'demo-apteek'] })).consilia.at(-1);
  ok(await nurse(`/consilia/${row.id}/answer`, 'POST', { expectedVersion: 1, text: 'Braden 14, needs 2-hourly turning' }));
  ok(await physio(`/consilia/${row.id}/answer`, 'POST', { expectedVersion: 2, text: 'Needs help of one to transfer' }));
  assert.equal((await nurse(`/consilia/${row.id}/decision`, 'POST', { expectedVersion: 3, plan: 'Mine', fields })).status, 403, 'Only the convener records the plan');
  row = ok(await doctor(`/consilia/${row.id}/decision`, 'POST', { expectedVersion: 3, plan: 'Discharge to the care home on Monday', fields })).consilia.find(item => item.id === row.id);
  assert.equal(row.status, 'Completed');
  assert.equal(row.participants.find(item => item.id === 'demo-apteek').answer, null, 'Who did not answer stays visible');
  assert.equal((await pharmacist(`/consilia/${row.id}/answer`, 'POST', { expectedVersion: 4, text: 'Late' })).status, 409);
});

test('the pharmacist sees an anticholinergic burden of 3 or more and records a deprescribing recommendation', async () => {
  const burden = (homeMedications, medications = []) => anticholinergicBurden({ patient: { age: 84 }, medications, homeMedications });
  const taking = name => ({ name, status: 'Taking' });
  const alert = burden([taking('Oxybutynin'), taking('Amitriptyline')]);
  assert.deepEqual([alert.kind, alert.params.total], ['anticholinergic', 6]);
  assert.equal(burden([taking('Oxybutynin'), taking('Oksübutüniin 5 mg')]).params.total, 3, 'A substance counts once');
  assert.equal(burden([taking('Furosemide'), taking('Metoprolol')]), null, 'Below 3: no alert');
  assert.equal(burden([{ name: 'Oxybutynin', status: 'Stopped' }]), null, 'A stopped home medicine does not count');
  assert.equal(burden([], [{ id: 'RX-1', drugId: 'clemastine', name: 'Clemastine', status: 'Active' }]).params.total, 3, 'A current prescription counts by ATC');
  const pharmacist = await app.as('demo-apteek');
  const review = type => pharmacist('/medication/reviews', 'POST', { patientId: maya, message: 'Stop oxybutynin and amitriptyline: anticholinergic burden 6 with delirium', assignedTo: 'demo-andres', type });
  assert.equal((await review('Deprescribe everything')).status, 400);
  assert.ok(ok(await review('Deprescribing')).records.find(item => item.patient.id === maya).pharmacyInterventions.some(item => item.kind === 'Deprescribing'));
});
