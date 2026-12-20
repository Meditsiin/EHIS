// Access boundaries: identity checks at ED admission and chart merges, the trauma team list, the anaesthetist's access
// window, transports for ward assistants and nurse referrals to allied health. All data is fictional.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { emergencyPatients } from '../ehr/emergency.js';
import { needsAccessReason } from '../ehr/access-log.js';
import { staff } from '../ehr/care-teams.js';
import { getDemoNow } from '../ehr/model.js';

const maya = 'DEMO-2048', raivo = 'DEMO-2070', nora = 'DEMO-2062';
const ok = response => { assert.equal(response.status, 200, response.data?.error); return response.data; };

test('the anaesthetist keeps the chart while the anaesthesia case is open, at most 24 hours after the operation', () => {
  const user = { ...staff.find(person => person.id === 'demo-liis'), baseRoles: ['doctor'] };
  const record = { patient: { id: 'P-REVIEW', location: {} }, encounters: [], emergency: [] };
  const context = hours => ({ orIcu: { operations: [{ patientId: 'P-REVIEW', status: 'Completed', completedAt: new Date(Date.parse(getDemoNow()) - hours * 3600000).toISOString(), anaesthetistId: user.id, surgeonId: 'demo-mart', anaesthesia: { completedAt: null } }] }, teamwork: [], tasks: [], referrals: [], teams: [], assignments: [] });
  assert.equal(needsAccessReason(user, record, context(1)), false);
  assert.equal(needsAccessReason(user, record, context(30)), true);
});

test('API: identity checks, the trauma team list, transports and nurse referrals', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), doctor = await app.as('demo-andres'), edDoctor = await app.as('demo-mari'), edNurse = await app.as('demo-toomas');
    // An ED doctor admits with the personal code from the wristband; the nurse is refused.
    const registered = ok(await edDoctor('/patients', 'POST', { name: 'Elsa Kask', personalCode: '44203082714', contact: { address: null, phone: null, email: null, nextOfKin: null } }));
    const id = registered.records.at(-1).patient.id;
    const entry = emergencyPatients(ok(await edNurse('/emergency/arrivals', 'POST', { patientId: id, expected: false, arrivalMode: 'Ambulance', complaint: 'Shortness of breath', flags: [] })).records).find(item => item.record.patient.id === id);
    const depart = `/emergency/${id}/${entry.encounter.id}/depart`;
    const admit = { expectedVersion: entry.visit.version, disposition: 'Admitted to ward', ward: 'Ward 4B', bed: null, reason: 'Influenza pneumonia', responsibleUserId: 'demo-mari' };
    assert.equal((await edNurse(depart, 'POST', { ...admit, wristband: '44203082714' })).status, 403);
    assert.equal((await edDoctor(depart, 'POST', { ...admit, wristband: 'E-0001' })).status, 409, 'the ED visit number is not on the wristband');
    assert.equal(ok(await edDoctor(depart, 'POST', { ...admit, wristband: '44203082714' })).records.find(item => item.patient.id === id).patient.location.ward, 'Ward 4B');

    // A temporary case is merged into a chart the nurse cannot open only with that chart's personal code.
    const arrival = ok(await edNurse('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown man, about 40', sex: 'Male', age: 40 }, expected: false, time: getDemoNow(), arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Polytrauma after a bus crash' }));
    const temp = emergencyPatients(arrival.records).find(item => item.record.patient.unknown).record.patient.id;
    assert.equal(arrival.records.find(item => item.patient.id === raivo).restricted, true);
    assert.equal((await edNurse(`/patients/${temp}/merge`, 'POST', { targetId: raivo })).status, 403);
    assert.equal((await edNurse(`/patients/${temp}/merge`, 'POST', { targetId: raivo, personalCode: '38607230280' })).status, 400);
    ok(await edNurse(`/patients/${temp}/merge`, 'POST', { targetId: raivo, personalCode: '38607230279' }));

    // The trauma team holds only staff who receive patient messages.
    assert.equal((await admin('/admin/settings/traumaTeamIds', 'PUT', { value: ['demo-liis', 'demo-anneli'] })).status, 400);

    // An open transport lets the ward assistant see another unit's patient but not book appointments.
    const assistant = await app.as('demo-assistant');
    ok(await doctor(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } }));
    ok(await doctor('/transports', 'POST', { patientId: nora, mode: 'Stretcher', from: 'Emergency department', to: 'Radiology', time: new Date(Date.parse(getDemoNow()) + 3600000).toISOString() }));
    assert.ok(ok(await assistant(`/workspace?patient=${nora}`)).records.length);
    assert.equal((await assistant('/appointments', 'POST', { patientId: nora, templateId: 'TPL-ELENA-IM', start: '2026-12-07T08:00:00+02:00', priority: 'Routine', visitType: 'Follow-up visit', reason: 'Review', confirmWarnings: true })).status, 403);

    // A registered nurse asks allied health directly; other targets and care assistants are refused.
    const nurse = await app.as('demo-jaana'), careAssistant = await app.as('demo-hooldaja'), slt = await app.as('demo-slt');
    ok(await doctor(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } }));
    await nurse(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } });
    const referral = (targetType, targetId, extra = {}) => ({ patientId: maya, encounterId: 'current', targetType, targetId, priority: 'Same day', question: 'GUSS failed with water. Please assess swallowing.', ...extra });
    assert.equal((await nurse('/referrals', 'POST', referral('specialty', 'cardiology'))).status, 403);
    assert.equal((await careAssistant('/referrals', 'POST', referral('specialty', 'speech-therapy'))).status, 403);
    assert.equal((await nurse('/referrals', 'POST', referral('specialty', 'speech-therapy', { question: '' }))).status, 400);
    const created = ok(await nurse('/referrals', 'POST', referral('specialty', 'speech-therapy'))).referrals.find(item => item.targetId === 'speech-therapy' && item.requesterId === 'demo-jaana');
    assert.ok(ok(await slt('/workspace')).referrals.some(item => item.id === created.id), 'the speech therapist receives it');
  } finally { await app.close(); }
});
