import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { limitsLabel, limitsDecision } from '../ehr/patient-case.js';
import { filterEncounters } from '../ehr/patient-case.js';
import { builtInScores, editableScore, recordedScore, scoreCatalogue, calculateScore, parseCustomScore, prefillScore, prefillSources, findScore } from '../ehr/scores.js';
import { caseDetailValue, ehifResponse, ageParts, patientMatches, bodyRegion, admissionKind, caseDuration, patientAlerts, defaultOverview, checkOverview, prescriptionNotices, nextOccurrences } from '../ehr/patient-case.js';
import { draftDiagnosis, diagnosisOccurrence } from '../ehr/diagnoses.js';
import { findIcd10 } from '../ehr/icd10.js';
import { emergencyPatients, wristbandMatches } from '../ehr/emergency.js';
import { isSevereAllergy } from '../ehr/patient-case.js';
import { kitchenDiet } from '../ehr/specialties.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';
const score = (id, values) => calculateScore(findScore({}, id), values);

const recordOf = (data, id) => data.records.find(item => item.patient.id === id);

test('care profiles are explicit, validated, persisted and reversible patient details', async () => {
  const { as, close } = await fixture();
  try {
    const doctor = await as('demo-andres'), nurse = await as('demo-jaana'), student = await as('demo-kai');
    const profilePath = `/patients/${maya}/details/careProfile`;
    const initial = await doctor('/workspace');
    for (const id of [maya, leo]) assert.equal(recordOf(initial.data, id).patient.careProfile, 'General care', 'Existing readable records default to general care');
    for (const value of ['Intensive', '', null, {}, 'General care ']) assert.equal((await doctor(profilePath, 'PUT', { value })).status, 400);
    assert.equal((await student(profilePath, 'PUT', { value: 'Intensive care' })).status, 403);
    let response = await nurse(profilePath, 'PUT', { value: 'Intensive care' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, maya).patient.careProfile, 'Intensive care');
    assert.equal(recordOf((await doctor('/workspace')).data, maya).patient.careProfile, 'Intensive care', 'The saved profile survives another request');
    const revision = (await doctor(`/patients/${maya}/history`)).data.history.find(item => item.entityType === 'careProfile');
    assert.deepEqual([revision.before, revision.after, revision.canRevert], ['General care', 'Intensive care', true], 'The first change records its default so it can be reversed');
    const studentHistory = (await student(`/patients/${maya}/history`)).data.history;
    assert.equal(studentHistory.find(item => item.id === revision.id).canRevert, false);
    assert.equal((await student(`/revisions/${revision.id}/revert`, 'POST', {})).status, 403);
    response = await nurse(`/revisions/${revision.id}/revert`, 'POST', {});
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, maya).patient.careProfile, 'General care');
    response = await doctor(`/patients/${maya}/details/location`, 'PUT', { value: { setting: 'Inpatient', ward: 'ICU', bed: '1' } });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, maya).patient.careProfile, 'General care', 'An ICU bed does not promote a general-care patient');
    await nurse(profilePath, 'PUT', { value: 'Intensive care' });
    const previous = recordOf(initial.data, maya).patient.location;
    const moveBack = () => doctor(`/patients/${maya}/details/location`, 'PUT', { value: previous });
    assert.equal((await moveBack()).status, 409, 'Wait for cleaning of the vacated ward bed');
    assert.equal((await doctor('/beds/4b-12', 'PUT', { status: 'Available' })).status, 200);
    response = await moveBack();
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, maya).patient.careProfile, 'Intensive care', 'A transfer to a normal ward does not end intensive care');
  } finally { await close(); }
});

test('a new inpatient admission resets the earlier profile and cancellation respects later decisions', async () => {
  const { as, close } = await fixture();
  try {
    const doctor = await as('demo-andres');
    const setProfile = value => doctor(`/patients/${leo}/details/careProfile`, 'PUT', { value });
    const history = async () => (await doctor(`/patients/${leo}/history`)).data.history;
    await setProfile('Intensive care');
    let response = await doctor(`/patients/${leo}/encounters/current/discharge`, 'POST', { destination: 'Home', confirmWarnings: true });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, leo).patient.careProfile, 'Intensive care', 'Discharge keeps the earlier profile without an active bed');
    const admit = () => doctor(`/patients/${leo}/encounters`, 'POST', { type: 'Inpatient', ward: 'Ward 4B', bed: '11', reason: 'Observation on a new admission', responsibleUserId: 'demo-andres' });
    response = await admit();
    assert.equal(response.status, 200, response.data.error);
    let encounter = recordOf(response.data, leo).encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    assert.equal(recordOf(response.data, leo).patient.careProfile, 'General care', 'A new admission to a general ward does not reactivate the previous intensive profile (an ICU bed sets it)');
    let revisions = await history();
    const reset = revisions.find(item => item.entityType === 'careProfile');
    assert.deepEqual([reset.action, reset.before, reset.after, reset.admissionId], ['careProfile.updated', 'Intensive care', 'General care', encounter.id]);
    let admission = revisions.find(item => item.action === 'encounter.admitted' && item.entityId === encounter.id);
    response = await doctor(`/revisions/${admission.id}/revert`, 'POST', {});
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, leo).patient.careProfile, 'Intensive care', 'Cancelling an untouched admission restores its automatic reset');
    assert.deepEqual(recordOf(response.data, leo).patient.location, { setting: 'Not in care' });
    const restoredProfile = (await history()).find(item => item.entityType === 'careProfile');
    assert.deepEqual([restoredProfile.action, restoredProfile.before, restoredProfile.after, restoredProfile.reverts], ['careProfile.reverted', 'General care', 'Intensive care', reset.id]);
    response = await admit();
    assert.equal(response.status, 200, response.data.error);
    encounter = recordOf(response.data, leo).encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    await setProfile('Intensive care');
    await setProfile('General care');
    revisions = await history();
    const explicit = revisions.find(item => item.entityType === 'careProfile');
    admission = revisions.find(item => item.action === 'encounter.admitted' && item.entityId === encounter.id);
    response = await doctor(`/revisions/${admission.id}/revert`, 'POST', {});
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, leo).patient.careProfile, 'General care', 'Cancellation preserves later decisions even when they return to the reset value');
    assert.equal((await history()).find(item => item.entityType === 'careProfile').id, explicit.id, 'Cancelling the admission does not add another profile change');
  } finally { await close(); }
});

test('changing an outpatient case to inpatient care starts with the general-care profile', async () => {
  const { as, close } = await fixture();
  try {
    const doctor = await as('demo-eleri');
    const opened = await doctor(`/patients/${nora}/encounters`, 'POST', { type: 'Outpatient', clinic: 'Internal medicine', room: 'Consultation 2', reason: 'Day care observation', responsibleUserId: 'demo-eleri' });
    assert.equal(opened.status, 200, opened.data.error);
    const encounter = recordOf(opened.data, nora).encounters.find(item => item.type === 'Outpatient' && item.status === 'Active');
    const saved = await doctor(`/patients/${nora}/details/careProfile`, 'PUT', { value: 'Intensive care' });
    assert.equal(saved.status, 200, saved.data.error);
    const response = await doctor(`/patients/${nora}/encounters/${encounter.id}/type`, 'POST', { type: 'Inpatient', ward: 'Ward 4B', bed: '11', reason: 'Needs overnight observation', responsibleUserId: 'demo-eleri' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, nora).patient.careProfile, 'General care');
    const reset = (await doctor(`/patients/${nora}/history`)).data.history.find(item => item.entityType === 'careProfile');
    assert.deepEqual([reset.before, reset.after, reset.admissionId], ['Intensive care', 'General care', encounter.id]);
  } finally { await close(); }
});

test('a treatment limitation shows its date and deciders in short form, with a council decision marked', () => {
  const directives = { resuscitation: 'Do not attempt resuscitation', limitations: [], organDonor: 'Not recorded', decidedAt: '2026-12-05T10:00:00.000Z', decidedBy: 'Andres Mägi' };
  assert.equal(limitsDecision({ directives }), '05.12 A. Mägi');
  assert.equal(limitsDecision({ directives: { ...directives, confirmedBy: 'Siim Pärn', consiliumId: 'CON-000001' } }), '05.12 A. Mägi / S. Pärn · Consilium');
  assert.equal(limitsDecision({ directives: { ...directives, decidedBy: 'Dr. Alex Morgan' } }), '05.12 A. Morgan');
  assert.equal(limitsDecision({ directives: { ...directives, resuscitation: 'Attempt resuscitation' } }), '');
});

test('published scores give their reference results', () => {
  assert.deepEqual(score('gcs', { eye: 0, verbal: 0, motor: 0 }), { total: 15, display: '15', band: 'Mild', tone: 'teal' });
  assert.equal(score('gcs', { eye: 3, verbal: 4, motor: 5 }).band, 'Severe');
  assert.equal(score('rass', { level: 6 }).display, '-2');
  assert.equal(score('rass', { level: 1 }).display, '+3');
  assert.deepEqual(score('braden', { sensory: 1, moisture: 1, activity: 1, mobility: 1, nutrition: 1, friction: 1 }).total, 12);
  assert.equal(score('morse', { history: 1, secondary: 1, aid: 1, iv: 1, gait: 1, mental: 0 }).total, 85);
  assert.equal(score('cha2ds2vasc', { age: 2, sex: 1, hypertension: true }).total, 4);
  // A woman with no other risk factor scores 1 but stays in the low band.
  assert.equal(score('cha2ds2vasc', { age: 0, sex: 1 }).band, 'Low risk');
  assert.equal(score('grace', { age: 5, hr: 2, sbp: 3, creatinine: 2, killip: 0, st: true }).total, 75 + 9 + 34 + 7 + 28);
  assert.equal(score('wells', { dvt: true, hr: true }).total, 4.5);
  assert.equal(score('bmi', { weight: 72, height: 165 }).total, 26.4);
  assert.equal(score('bsa', { weight: 72, height: 165 }).total, 1.82);
  assert.equal(score('eq5d', { mobility: 0, selfCare: 0, activities: 1, pain: 2, anxiety: 0, vas: 70 }).display, '11231 · VAS 70');
  assert.equal(score('tiss28', Object.fromEntries(findScore({}, 'tiss28').items.map(item => [item.id, true]))).total, 88);
  assert.throws(() => score('gcs', { eye: 0, verbal: 0 }), /Answer every item/);
  const phq = value => score('phq9', Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['q' + (i + 1), value])));
  assert.equal(phq(0).total, 0); assert.equal(phq(1).total, 9); assert.equal(phq(3).total, 27);
  assert.equal(phq(1).band, 'Mild symptoms'); assert.equal(phq(3).band, 'Severe symptoms');
  assert.throws(() => score('phq9', { q1: 1 }), /Answer every item/);
  assert.throws(() => score('bmi', { weight: 72, height: 10 }), /from 30 to 250/);
  assert.ok(builtInScores.length >= 25 && new Set(builtInScores.map(item => item.id)).size === builtInScores.length);
  assert.deepEqual(prefillScore(findScore({}, 'cha2ds2vasc'), { dob: '1959-06-22', sex: 'Male' }), { age: 1, sex: 0 });
  // Coded diagnoses, conditions and the latest measurements prefill too, each with its source.
  const chart = { patient: { dob: '1959-06-22', sex: 'Male', conditions: ['Hypertension'] }, diagnoses: [{ code: 'E11.9', status: 'Active' }], vitals: [{ time: '2026-12-04T08:00:00+02:00', values: { systolic: 96, heartRate: 112, respiratoryRate: 24, consciousness: 'C' } }], observations: [{ testId: 'creatinine', value: 268, time: '2026-12-04T09:00:00+02:00' }] };
  assert.deepEqual(prefillScore(findScore({}, 'cha2ds2vasc'), chart.patient, chart), { age: 1, sex: 0, hypertension: true, diabetes: true });
  assert.deepEqual(prefillSources(findScore({}, 'cha2ds2vasc'), chart.patient, chart).diabetes, { label: 'Diagnosis', detail: 'E11.9' });
  assert.deepEqual(prefillScore(findScore({}, 'grace'), chart.patient, chart), { age: 4, hr: 4, sbp: 1, creatinine: 5 });
  assert.deepEqual(prefillScore(findScore({}, 'qsofa'), chart.patient, chart), { rr: true, mentation: true, sbp: true });
  // Nursing scores: the previous answers, then the nursing history and a cannula in place.
  const ward = { ...chart, scores: [{ scoreId: 'braden', at: '2026-12-03T08:00:00+02:00', values: { sensory: 2, activity: 3 }, status: 'Recorded' }],
    nursing: [{ kind: 'assessment', time: '2026-12-04T08:00:00+02:00', answers: { mobility: 'bed', skin: 'red', continence: 'urine', falls: 'yes', orientation: 'oriented' } }, { kind: 'device', typeId: 'pvc', site: 'Left forearm', insertedAt: '2026-12-04T09:00:00+02:00' }] };
  assert.deepEqual(prefillScore(findScore({}, 'braden'), ward.patient, ward), { sensory: 2, activity: 0, mobility: 1, moisture: 1, friction: 0 });
  assert.deepEqual(prefillScore(findScore({}, 'morse'), ward.patient, ward), { history: 1, aid: 0, mental: 0, iv: 1 });
  assert.deepEqual(prefillSources(findScore({}, 'morse'), ward.patient, ward).iv, { label: 'Line in place', detail: 'Left forearm', time: '2026-12-04T09:00:00+02:00' });
  const custom = parseCustomScore({ label: 'Delirium screen', items: 'Inattention: No = 0; Yes = 2\nDisorganised thinking = 1', bands: '0 = Negative\n2 = Positive' });
  assert.equal(calculateScore(custom, { i1: 1, i2: true }).band, 'Positive');
  assert.throws(() => parseCustomScore({ label: 'X', items: 'Question without points', bands: '' }), /Finding = points/);
});

test('patient details, insurance, search, age, regions and durations are shared rules', () => {
  assert.deepEqual(caseDetailValue('isolation', [{ category: 'Contact', reason: 'MRSA colonisation', since: '2026-12-01' }]), [{ category: 'Contact', reason: 'MRSA colonisation', since: '2026-12-01' }]);
  assert.throws(() => caseDetailValue('isolation', [{ category: 'Strict', reason: 'x', since: '2026-12-01' }]), /listed precaution/);
  assert.throws(() => caseDetailValue('directives', { resuscitation: 'Full resuscitation', limitations: [], organDonor: 'Not recorded', advanceDirective: null, decidedAt: '2027-01-01T10:00:00+02:00', decidedBy: 'Dr' }), /future/);
  assert.throws(() => caseDetailValue('insurance', {}), /insurance query/);
  assert.equal(caseDetailValue('heightCm', 165.5), 165.5);
  assert.equal(ehifResponse({ personalCode: '99000002048' }).status, 'Insured');
  assert.equal(ehifResponse({ personalCode: '99000002051' }).basis, 'Old-age pension');
  assert.equal(ehifResponse({ personalCode: '99000002062' }).status, 'Not insured');
  assert.throws(() => ehifResponse({ personalCode: 'TEMP-0001' }), /valid Estonian personal identification code/);
  assert.deepEqual(ageParts('2026-02-10', '2026-12-04'), { years: 0, months: 9, days: 24 });
  assert.deepEqual(ageParts('1968-04-17', '2026-12-04'), { years: 58 });
  const record = { patient: { name: 'Maya Bennett', personalCode: '99000002048', id: maya, dob: '1968-04-17' }, encounters: [{ id: 'ENC-000007' }], legacyCases: [{ id: 'LEG-2024-01187' }] };
  for (const query of ['bennett maya', 'Ben*ett', '17.04.1968', '1968-04-17', 'ENC-000007', 'leg-2024', 'B?nnett 1968', '9900*']) assert.ok(patientMatches(record, query), query);
  for (const query of ['bennett leo', 'Ben*x', '18.04.1968']) assert.ok(!patientMatches(record, query), query);
  assert.equal(bodyRegion('Front', 60, 300), 'Right leg');
  assert.equal(bodyRegion('Back', 60, 300), 'Left leg');
  assert.equal(bodyRegion('Front', 100, 180), 'Abdomen');
  const admitted = { patient: { location: { ward: 'Ward 4B' } }, encounters: [{ id: 'e1', type: 'Emergency', start: '2026-12-01T08:00:00Z', end: '2026-12-01T12:00:00Z', status: 'Completed' }, { id: 'e2', type: 'Inpatient', status: 'Active', start: '2026-12-01T12:00:00Z' }] };
  assert.equal(admissionKind(admitted, admitted.encounters[1]), 'Emergency');
  assert.equal(admissionKind({ encounters: [] }, { type: 'Inpatient', start: '2026-12-01T12:00:00Z', reason: 'Planned hernia repair' }), 'Elective');
  assert.deepEqual(caseDuration(admitted, defaultOverview, '2026-12-04T08:30:00Z'), { unit: 'days', value: 4, bedDays: 3, encounterId: 'e2' });
  assert.equal(caseDuration(admitted, { hourUnits: ['4b'] }, '2026-12-04T08:30:00Z').value, 68);
  assert.throws(() => checkOverview({ ...defaultOverview, criticalCodes: ['XYZ'] }, findIcd10), /ICD-10/);
  const alerts = patientAlerts({ patient: { id: maya, allergies: ['Penicillin'], conditions: [], directives: { resuscitation: 'Do not attempt resuscitation', limitations: ['No intubation'], organDonor: 'Not recorded', advanceDirective: null } }, diagnoses: [{ code: 'N17.9', status: 'Active' }] }, defaultOverview, [{ patientId: maya, label: 'Hip prosthesis' }]);
  assert.deepEqual(alerts.map(item => item.kind), ['allergy', 'directives', 'implant']);
  const enabled = checkOverview({ ...defaultOverview, icons: [...defaultOverview.icons, 'critical'] }, findIcd10);
  assert.deepEqual(patientAlerts({ patient: { id: maya }, diagnoses: [{ code: 'N17.9', status: 'Active' }, { code: 'I21.9', status: 'Resolved' }] }, enabled),
    [{ kind: 'critical', entries: [{ code: 'N17.9' }] }]);
  assert.deepEqual(patientAlerts({ patient: { id: maya, allergies: ['Penicillin'] } }, { ...defaultOverview, icons: ['isolation'] }), []);
  const forms = [{ id: 'FRM-1', patientId: maya, label: 'Refusal of treatment', kind: 'Consent', status: 'Signed', signer: 'Maya', recordedAt: '2026-12-04T08:00:00Z' }, { id: 'FRM-2', patientId: maya, label: 'Leaflet', kind: 'Leaflet', status: 'Issued' }, { id: 'FRM-3', patientId: 'other', label: 'Refusal of treatment', kind: 'Consent', status: 'Signed' }];
  assert.deepEqual(patientAlerts({ patient: { id: maya } }, defaultOverview, [], forms), [{ kind: 'forms', entries: [{ text: 'Refusal of treatment', signedAt: '2026-12-04T08:00:00Z', by: 'Maya', formId: 'FRM-1' }] }], 'Signed consents and refusals of this patient only');
  assert.equal(prescriptionNotices([{ patient: { id: maya, name: 'Maya' }, events: [{ type: 'medication', time: '2026-12-04T07:00:00Z' }, { type: 'note', time: '2026-12-04T07:00:00Z' }] }], { id: 'demo-jaana' }, { teams: [], assignments: [{ patientId: maya, teamIds: [], staffIds: ['demo-jaana'] }] }, '2026-12-04T06:00:00Z').length, 1);
});

test('diagnoses are marked first or repeated from earlier cases and the legacy archive', () => {
  const record = { patient: { id: leo }, encounters: [{ id: 'current' }, { id: 'old' }], diagnoses: [{ id: 'a', encounterId: 'old', code: 'E11.9', status: 'Active' }], legacyCases: [{ diagnoses: ['I10'] }] };
  assert.equal(diagnosisOccurrence(record, 'E11.9', 'current'), 'Repeated');
  assert.equal(diagnosisOccurrence(record, 'I10', 'current'), 'Repeated');
  assert.equal(diagnosisOccurrence(record, 'J18.9', 'current'), 'First');
  const input = { encounterId: 'current', code: 'J18.9', kind: 'Secondary', certainty: 'Confirmed', status: 'Active', onset: null, onProblemList: false };
  assert.equal(draftDiagnosis(input, record).occurrence, 'First');
  assert.equal(draftDiagnosis({ ...input, occurrence: 'Repeated' }, record).occurrence, 'Repeated');
  assert.throws(() => draftDiagnosis({ ...input, occurrence: 'Often' }, record), /first or repeated/);
});

test('score drafts are admin-only, publication replaces one definition and historical results retain their meaning', async () => {
  const { as, close } = await fixture();
  try {
    const admin = await as('demo-andres'), nurse = await as('demo-jaana');
    const before = findScore({}, 'childpugh');
    const definition = { ...editableScore(before), label: 'Local Child-Pugh', short: 'Local CTP', formula: 'points' };
    const request = { patientId: maya, encounterId: 'current', scoreId: before.id, revision: 0, values: { bilirubin: 30, albumin: 36, inr: 1, ascites: 1, encephalopathy: 0 } };
    const save = { definition, action: 'draft', expectedVersion: 0 };
    const route = '/admin/scores/childpugh';
    assert.equal((await nurse(route, 'PUT', save)).status, 403);
    const draft = await admin(route, 'PUT', save);
    assert.equal(draft.status, 200);
    assert.equal(draft.data.patientCase.scores.drafts[0].definition.label, definition.label);
    assert.equal(findScore(draft.data.patientCase.scores, before.id).label, before.label);
    const original = await nurse('/scores', 'POST', request);
    assert.equal(original.data.patientCase.scores.drafts, undefined);
    const entry = recordOf(original.data, maya).scores.at(-1);
    assert.equal(entry.total, 6);
    assert.equal((await admin(route, 'PUT', save)).status, 409);
    assert.equal((await admin(route, 'PUT', { expectedVersion: 1, definition: { ...definition, formula: 'unknown' } })).status, 400);
    const publication = await admin(route, 'PUT', { expectedVersion: 1, definition, action: 'publish' });
    assert.equal(publication.status, 200);
    const config = publication.data.patientCase.scores;
    assert.deepEqual(config.drafts, []);
    assert.equal(scoreCatalogue(config).filter(item => item.id === before.id).length, 1);
    assert.equal(recordedScore(config, entry).short, before.short);
    assert.ok(recordOf(publication.data, maya).events.some(event => event.label === 'Child-Pugh 6'));
    assert.equal((await nurse('/scores', 'POST', request)).status, 409);
    const updated = await nurse('/scores', 'POST', { ...request, revision: 1 });
    assert.equal(recordOf(updated.data, maya).scores.at(-1).total, 3);
    const note = await nurse('/scores/' + entry.id + '/note', 'POST', { expectedVersion: 1 });
    assert.ok(recordOf(note.data, maya).notes.some(item => item.body.includes('Total bilirubin: 30 µmol/L') && item.body.includes('Ascites: Mild')));
    const newDraft = await admin('/admin/scores', 'POST', { expectedVersion: 2, action: 'draft', definition: { label: 'Unfinished', items: '', bands: '' } });
    const id = newDraft.data.patientCase.scores.drafts[0].id;
    assert.equal(findScore(newDraft.data.patientCase.scores, id), null);
    assert.equal((await nurse('/scores', 'POST', { ...request, scoreId: id })).status, 400);
    const discarded = await admin('/admin/scores/' + id, 'PUT', { expectedVersion: 3, action: 'discard' });
    assert.deepEqual(discarded.data.patientCase.scores.drafts, []);
  } finally { await close(); }
});

test('a clinical pharmacist records risk scores; laboratory staff do not', async () => {
  const { canScore } = await import('../server/ehr-patient-case.mjs');
  assert.deepEqual(['pharmacist', 'laboratory', 'nursing-student'].map(role => canScore({ role })), [true, false, false]);
});

test('scores, corrections, configuration, insurance, details, markers, notices and tasks through the API', async () => {
  const { as, close } = await fixture();
  try {
    const alex = await as('demo-andres');
    assert.equal((await alex('/scores', 'POST', { patientId: maya, encounterId: 'current', scoreId: 'asq', values: { wished: 1, better: 0, thoughts: 0, tried: 0, acute: 0 } })).status, 400, 'An unanswered acuity question cannot produce a non-acute result');
    let response = await alex('/scores', 'POST', { patientId: maya, encounterId: 'current', scoreId: 'gcs', values: { eye: 0, verbal: 1, motor: 0 }, correction: null });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    let saved = recordOf(response.data, maya).scores[0];
    assert.equal(saved.total, 14);
    assert.ok(recordOf(response.data, maya).events.some(event => event.scoreId === saved.id && event.label === 'GCS 14'));
    response = await alex('/scores', 'POST', { patientId: maya, encounterId: 'current', scoreId: 'morse', values: { history: 1, secondary: 1, aid: 0, iv: 1, gait: 0, mental: 0 }, correction: { total: 45, reason: 'Recent fall not yet in the record' } });
    assert.equal(recordOf(response.data, maya).scores[1].correction.total, 45);
    assert.equal((await alex('/scores', 'POST', { patientId: maya, encounterId: 'current', scoreId: 'morse', values: { history: 1 }, correction: null })).status, 400);
    response = await alex(`/scores/${saved.id}/error`, 'POST', { expectedVersion: 1, reason: 'Wrong patient' });
    assert.equal(recordOf(response.data, maya).scores[0].status, 'Entered in error');
    const student = await as('demo-kai');
    assert.equal((await student('/scores', 'POST', { patientId: maya, encounterId: 'current', scoreId: 'gcs', values: { eye: 0, verbal: 0, motor: 0 }, correction: null })).status, 403);

    // Configuration: only administrators disable scores, add a points-based score or change the overview.
    const config = (await alex('/workspace')).data.patientCase;
    assert.equal((await student('/admin/score-config', 'PUT', { disabled: ['apgar'], expectedVersion: config.scores.version })).status, 403);
    response = await alex('/admin/score-config', 'PUT', { disabled: ['apgar'], expectedVersion: 0 });
    assert.deepEqual(response.data.patientCase.scores.disabled, ['apgar']);
    assert.equal((await alex('/scores', 'POST', { patientId: maya, encounterId: 'current', scoreId: 'apgar', values: { appearance: 0, pulse: 0, grimace: 0, activity: 0, respiration: 0 }, correction: null })).status, 400);
    response = await alex('/admin/scores', 'POST', { label: 'Delirium screen', short: 'Delirium', items: 'Inattention: No = 0; Yes = 2\nDisorganised thinking = 1', bands: '0 = Negative\n2 = Positive', expectedVersion: 1 });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const custom = response.data.patientCase.scores.custom[0];
    response = await alex('/scores', 'POST', { patientId: maya, encounterId: 'current', scoreId: custom.id, values: { i1: 1, i2: false }, correction: null });
    assert.equal(recordOf(response.data, maya).scores.at(-1).band, 'Positive');
    assert.equal((await alex('/admin/scores', 'POST', { label: 'delirium SCREEN', items: 'A = 1', bands: '', expectedVersion: 2 })).status, 409);
    response = await alex('/admin/case-config', 'PUT', { ...defaultOverview, icons: ['allergy'], expectedVersion: 0 });
    assert.deepEqual(response.data.patientCase.overview.icons, ['allergy']);
    assert.equal((await alex('/admin/case-config', 'PUT', { ...defaultOverview, expectedVersion: 0 })).status, 409);

    // EHIF demo query, other details with revisions and reversal.
    response = await alex(`/patients/${maya}/insurance-query`, 'POST', {});
    assert.equal(recordOf(response.data, maya).patient.insurance.status, 'Insured');
    assert.equal((await alex(`/patients/${maya}/details/insurance`, 'PUT', { value: { status: 'Insured' } })).status, 400);
    response = await alex(`/patients/${maya}/details/isolation`, 'PUT', { value: [{ category: 'Contact', reason: 'MRSA colonisation', since: '2026-12-02' }] });
    assert.equal(recordOf(response.data, maya).patient.isolation[0].category, 'Contact');
    const limits = { resuscitation: 'Do not attempt resuscitation', limitations: ['No intubation'], organDonor: 'Consents to organ donation', advanceDirective: null, decidedAt: '2026-12-03T14:00:00+02:00', decidedBy: 'Andres Mägi' };
    response = await alex(`/patients/${maya}/details/directives`, 'PUT', { value: limits });
    assert.equal(recordOf(response.data, maya).patient.directives.resuscitation, 'Do not attempt resuscitation');
    // Treatment limitations: doctors and residents only; a second doctor confirms; the confirmation stays while the decision is unchanged.
    const nurse = await as('demo-jaana'), second = await as('demo-siim');
    assert.equal((await nurse(`/patients/${maya}/details/directives`, 'PUT', { value: { ...limits, limitations: ['Comfort care only'] } })).status, 403);
    assert.equal((await alex(`/patients/${maya}/details/directives/confirm`, 'POST', {})).status, 409, 'The decider does not confirm their own decision');
    response = await second(`/patients/${maya}/details/directives/confirm`, 'POST', {});
    assert.equal(recordOf(response.data, maya).patient.directives.confirmedBy, 'Siim Pärn');
    response = await alex(`/patients/${maya}/details/directives`, 'PUT', { value: { ...limits, advanceDirective: 'Living will on file' } });
    assert.equal(recordOf(response.data, maya).patient.directives.confirmedBy, 'Siim Pärn');
    response = await alex(`/patients/${maya}/details/directives`, 'PUT', { value: { ...limits, limitations: ['No intubation', 'No intensive care'] } });
    assert.equal(recordOf(response.data, maya).patient.directives.confirmedBy, undefined, 'A changed decision needs a new confirmation');
    assert.equal((await alex(`/patients/${maya}/details/directives`, 'PUT', { value: { ...limits, consiliumId: 'CONS-9999' } })).status, 400);
    assert.match(limitsLabel(recordOf(response.data, maya).patient), /^DNR · No intensive care · No intubation$/);
    assert.equal((await alex(`/patients/${maya}/details/belongings`, 'PUT', { value: [{ item: 'Wedding ring', place: 'Vault', status: 'Stored' }] })).status, 400);
    const property = { item: 'Phone', place: 'Held by unit', storageDetail: 'Emergency department, desk 2', status: 'Stored' };
    const inventory = value => alex(`/patients/${maya}/details/belongings`, 'PUT', { value: [value] });
    assert.equal((await inventory({ ...property, storageDetail: 'x'.repeat(121) })).status, 400);
    assert.equal((await inventory(property)).status, 200);
    assert.deepEqual(recordOf((await alex('/workspace')).data, maya).patient.belongings, [property]);
    response = await alex(`/patients/${maya}/details/heightCm`, 'PUT', { value: 165 });
    assert.equal(recordOf(response.data, maya).patient.heightCm, 165);
    const history = await alex(`/patients/${maya}/history`);
    assert.ok(JSON.stringify(history.data).includes('isolation.updated'));

    // Body diagram: add a marker, then remove it with a reason; the history keeps both.
    response = await alex('/body-marks', 'POST', { patientId: maya, encounterId: 'current', view: 'Front', x: 60, y: 300, kind: 'Wound', comment: 'Healing abrasion' });
    const mark = recordOf(response.data, maya).bodyMarks[0];
    assert.equal(mark.region, 'Right leg');
    assert.equal((await alex('/body-marks', 'POST', { patientId: maya, encounterId: 'current', view: 'Side', x: 60, y: 300, kind: 'Wound', comment: null })).status, 400);
    response = await alex(`/body-marks/${mark.id}/remove`, 'POST', { expectedVersion: 1, reason: 'Healed' });
    assert.equal(recordOf(response.data, maya).bodyMarks[0].status, 'Removed');
    assert.equal((await alex(`/body-marks/${mark.id}/remove`, 'POST', { expectedVersion: 2, reason: 'Again' })).status, 409);

    // Notices: a nurse marks prescription changes as seen and can switch them off.
    const jamie = await as('demo-jaana');
    response = await jamie('/prescription-notices', 'POST', {});
    assert.ok(response.data.patientCase.notices.seenAt);
    response = await jamie('/prescription-notices', 'PUT', { enabled: false });
    assert.equal(response.data.patientCase.notices.enabled, false);

    // Tasks: priority and batch completion, all or none.
    const workspace = (await alex('/workspace')).data, task = workspace.tasks.find(item => item.assignedTo === 'demo-andres');
    response = await alex(`/tasks/${task.id}/priority`, 'PUT', { priority: 'High', expectedVersion: task.version });
    const prioritised = response.data.tasks.find(item => item.id === task.id);
    assert.equal(prioritised.priority, 'High');
    assert.equal((await alex('/tasks/complete', 'POST', { items: [{ id: task.id, expectedVersion: prioritised.version }, { id: 'TASK-REVIEW-LEO', expectedVersion: 1 }] })).status, 403);
    assert.equal((await alex('/workspace')).data.tasks.find(item => item.id === task.id).status, 'open');
    response = await alex('/tasks/complete', 'POST', { items: [{ id: task.id, expectedVersion: prioritised.version }] });
    assert.equal(response.data.tasks.find(item => item.id === task.id).status, 'done');

    // Diagnoses: occurrence is set automatically; problem-list diagnoses carry over to a new case.
    response = await alex('/diagnoses', 'POST', { patientId: leo, encounterId: 'current', code: 'R55', kind: 'Secondary', certainty: 'Confirmed', onset: null, status: 'Active', onProblemList: false });
    assert.equal(recordOf(response.data, leo).diagnoses.find(item => item.code === 'R55').occurrence, 'Repeated');
    assert.ok(recordOf(response.data, leo).legacyCases.length >= 2);

    // Reset keeps the configuration and clears patient entries.
    response = await alex('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual(recordOf(response.data, maya).scores, []);
    assert.equal(recordOf(response.data, maya).patient.isolation, undefined);
    assert.deepEqual(response.data.patientCase.scores.disabled, ['apgar']);
    assert.equal(recordOf(response.data, nora).bodyMarks.length, 0);
  } finally { await close(); }
});

test('the visit list filters by clinic or ward, type and period, and sorts by date', () => {
  const visits = [
    { id: 'a', type: 'Outpatient', location: 'Cardiology · Echocardiography room', start: '2026-12-04T11:00:00.000Z' },
    { id: 'b', type: 'Outpatient', location: 'Cardiology · Echocardiography room', start: '2019-03-01T09:00:00.000Z' },
    { id: 'c', type: 'Inpatient', location: 'Ward 4B · Bed 12', start: '2026-11-30T09:00:00.000Z' },
  ];
  assert.deepEqual(filterEncounters(visits).map(item => item.id), ['a', 'c', 'b']);
  assert.deepEqual(filterEncounters(visits, { place: 'Cardiology', years: 5 }).map(item => item.id), ['a']);
  assert.deepEqual(filterEncounters(visits, { type: 'Outpatient', oldestFirst: true }).map(item => item.id), ['b', 'a']);
});

test('a monitoring interval gives planned observation rounds every N hours from 06:00', async () => {
  const { observationTimesEvery } = await import('../ehr/patient-case.js');
  assert.deepEqual(observationTimesEvery(8).map(slot => slot.time), ['06:00', '14:00', '22:00']);
  assert.deepEqual(observationTimesEvery(5).map(slot => slot.time), ['02:00', '06:00', '11:00', '16:00', '21:00'], 'Rounds wrap past midnight');
  assert.equal(observationTimesEvery(0.25).length, 96);
});

test('TUG and functional ambulation category are physiotherapy scores', () => {
  const tug = findScore({}, 'tug'), fac = findScore({}, 'fac');
  assert.deepEqual([tug.group, fac.group], ['Physiotherapy', 'Physiotherapy']);
  assert.deepEqual((({ display, band }) => ({ display, band }))(calculateScore(tug, { seconds: 18.5, aid: 2 })), { display: '18.5 s', band: 'Increased risk of falls' });
  assert.equal(calculateScore(tug, { seconds: 9, aid: 0 }).band, 'Normal mobility');
  assert.throws(() => calculateScore(tug, { seconds: 9 }), /Answer every item/);
  assert.equal(calculateScore(fac, { level: 2 }).band, 'Needs physical assistance');
  assert.equal(calculateScore(fac, { level: 5 }).band, 'Independent');
});
test('MRC muscle strength grades four limbs 0–5', () => {
  const mrc = findScore({}, 'mrc');
  assert.equal(mrc.group, 'Physiotherapy');
  assert.equal(calculateScore(mrc, { rightArm: 5, leftArm: 2, rightLeg: 5, leftLeg: 3 }).total, 15);
  assert.throws(() => calculateScore(mrc, { rightArm: 5 }), /Answer every item/);
});
test('active medicines prefill CHA2DS2-VASc and HAS-BLED; stopped ones do not', () => {
  const chart = { patient: { dob: '1959-06-22', sex: 'Male' }, medications: [{ drugId: 'ramipril', name: 'Ramipril', status: 'Active' }, { drugId: 'aspirin', name: 'Aspirin', status: 'Active' }, { drugId: 'insulin-glargine', name: 'Insulin glargine', status: 'Stopped' }], homeMedications: [{ drugId: 'metformin', name: 'Metformin', status: 'Taking' }] };
  assert.deepEqual(prefillScore(findScore({}, 'cha2ds2vasc'), chart.patient, chart), { age: 1, sex: 0, hypertension: true, diabetes: true });
  assert.deepEqual(prefillSources(findScore({}, 'cha2ds2vasc'), chart.patient, chart).diabetes, { label: 'Active medicine', detail: 'Metformin' });
  assert.equal(prefillScore(findScore({}, 'hasbled'), chart.patient, chart).drugs, true);
  assert.equal(prefillScore(findScore({}, 'hasbled'), chart.patient, { ...chart, medications: [] }).drugs, undefined);
});

test('a repeated task lists its next open occurrence and counts the later ones', () => {
  const task = (id, dueAt, extra = {}) => ({ id, patientId: 'P', assignedTo: 'U', label: 'Gait training', body: '', status: 'open', dueAt, ...extra });
  const shown = nextOccurrences([task('T2', '2026-12-05T08:00:00Z'), task('T1', '2026-12-04T08:00:00Z'), task('T3', '2026-12-06T08:00:00Z'), task('T4', '2026-12-04T09:00:00Z', { label: 'Other' }), task('T5', '2026-12-03T08:00:00Z', { status: 'done' })]);
  assert.equal(shown[0].nextDueAt, '2026-12-05T08:00:00Z');
  assert.equal(nextOccurrences(['ciwaar', 'audit'].map(scoreId => task(scoreId, '2026-12-05T08:00:00Z', { kind: 'score', scoreId }))).length, 2);
  assert.deepEqual(shown.map(item => [item.id, item.later]), [['T1', 2], ['T4', 0], ['T5', 0]]);
});

test('NIHSS adds 15 items to 0–42; the puncture check flags a missing pulse for the doctor', () => {
  const nihss = findScore({}, 'nihss'), worst = Object.fromEntries(nihss.items.map(item => [item.id, item.options.reduce((best, option, index) => option[0] > item.options[best][0] ? index : best, 0)]));
  assert.equal(nihss.items.length, 15);
  assert.equal(calculateScore(nihss, worst).total, 42);
  assert.equal(calculateScore(nihss, Object.fromEntries(nihss.items.map(item => [item.id, 0]))).band, 'No stroke symptoms');
  assert.equal(calculateScore(nihss, { ...Object.fromEntries(nihss.items.map(item => [item.id, 0])), armLeft: 5, language: 1 }).total, 1, 'An untestable limb scores 0');
  const puncture = findScore({}, 'puncture');
  assert.equal(calculateScore(puncture, { site: 0, bleeding: 0, haematoma: 0, pulse: 0, limb: 0, sensation: 0 }).band, 'No complications');
  assert.equal(calculateScore(puncture, { site: 1, bleeding: 0, haematoma: 0, pulse: 2, limb: 0, sensation: 0 }).band, 'Call the doctor');
});

test('staff alerts are patient details; nil by mouth and an active stroke pathway are header flags', async () => {
  const { specialtyBadges } = await import('../ehr/specialties.js');
  const { nilByMouth } = await import('../ehr/nursing.js');
  assert.deepEqual(caseDetailValue('staffAlerts', [{ text: ' Aphasia: use yes/no questions ' }]), [{ text: 'Aphasia: use yes/no questions' }]);
  assert.throws(() => caseDetailValue('staffAlerts', [{ text: 'x'.repeat(161) }]), /1 to 160/);
  const record = { patient: { id: 'P', age: 70, sex: 'Male' }, specialties: [{ id: 'S1', kind: 'stroke', status: 'Active', values: { onset: '2027-02-08T20:15:00Z' } }] };
  assert.deepEqual(specialtyBadges(record).filter(badge => badge.id === 'S1').map(badge => [badge.text, badge.params.time, badge.tone]), [['Stroke pathway · onset {time}', '08.02 22:15', 'red']]);
  assert.equal(specialtyBadges({ ...record, specialties: [{ ...record.specialties[0], status: 'Completed' }] }).some(badge => badge.id === 'S1'), false);
  const diet = (value, recordedAt) => ({ kind: 'diet', patientId: 'P', diet: value, recordedAt, status: 'Recorded' });
  assert.equal(nilByMouth(record, [diet('Normal diet', '2027-02-09T06:00:00Z'), diet('Nil by mouth', '2027-02-09T08:00:00Z')]), true);
  assert.equal(nilByMouth(record, [diet('Nil by mouth', '2027-02-09T06:00:00Z'), diet('Soft diet', '2027-02-09T08:00:00Z')]), false, 'The latest diet applies');
});

test('staff alerts, hourly check tasks and a procedure end time through the API', async () => {
  const { as, close } = await fixture();
  try {
    const doctor = await as('demo-andres'), nurse = await as('demo-jaana'), student = await as('demo-kai');
    const path = `/patients/${maya}/details/staffAlerts`;
    assert.equal((await student(path, 'PUT', { value: [{ text: 'Aphasia' }] })).status, 403);
    let response = await nurse(path, 'PUT', { value: [{ text: 'Aphasia: use yes/no questions' }] });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(recordOf(response.data, maya).patient.staffAlerts, [{ text: 'Aphasia: use yes/no questions' }]);
    const now = (await import('../ehr/model.js')).getDemoNow();
    response = await doctor('/tasks', 'POST', { patientId: maya, assignedTo: 'demo-jaana', label: 'Neurological checks', body: '', dueAt: now, priority: 'High', scoreId: 'nihss', repeat: { count: 3, everyHours: 1 } });
    assert.equal(response.status, 200, response.data.error);
    const checks = response.data.tasks.filter(task => task.label === 'Neurological checks');
    assert.deepEqual(checks.map(task => [task.kind, task.scoreId]), [['score', 'nihss'], ['score', 'nihss'], ['score', 'nihss']]);
    assert.equal(Date.parse(checks[1].dueAt) - Date.parse(checks[0].dueAt), 3600000);
    assert.equal((await doctor('/tasks', 'POST', { patientId: maya, assignedTo: 'demo-jaana', label: 'x', body: '', dueAt: now, priority: 'High', repeat: { count: 2, everyHours: 3 } })).status, 400);
    // Hourly assessments run for two days; longer intervals keep the 14-occurrence cap.
    const series = (count, everyHours) => doctor('/tasks', 'POST', { patientId: maya, assignedTo: 'demo-jaana', label: 'CIWA-Ar', body: '', dueAt: now, priority: 'High', scoreId: 'ciwaar', repeat: { count, everyHours } });
    assert.equal((await series(48, 1)).status, 200);
    assert.equal((await series(49, 1)).status, 400);
    assert.equal((await series(24, 4)).status, 200);
    assert.equal((await series(15, 6)).status, 400);
    // A score is timed when it was assessed, not in the future and at most 24 h back; the save time is kept.
    const encounter = recordOf(response.data, maya).encounters.find(item => item.status === 'Active').id;
    const gcs = time => nurse('/scores', 'POST', { patientId: maya, encounterId: encounter, scoreId: 'gcs', values: { eye: 0, verbal: 0, motor: 0 }, time });
    assert.equal((await gcs(new Date(Date.parse(now) + 3600000).toISOString())).status, 400, 'Not in the future');
    assert.equal((await gcs(new Date(Date.parse(now) - 25 * 3600000).toISOString())).status, 400, 'At most 24 h back');
    const assessedAt = new Date(Date.parse(now) - 10 * 60000).toISOString();
    response = await gcs(assessedAt);
    assert.equal(response.status, 200, response.data.error);
    const timed = recordOf(response.data, maya).scores.find(item => item.at === assessedAt);
    assert.ok(timed && Date.parse(timed.recordedAt) > Date.parse(assessedAt));
    const encounterId = recordOf(response.data, maya).encounters.find(item => item.status === 'Active').id;
    const start = new Date(Date.parse(now) - 2 * 3600000).toISOString(), end = new Date(Date.parse(now) - 3600000).toISOString();
    const note = { patientId: maya, encounterId, kind: 'procedure', body: 'Sedation for thrombectomy', eventTime: start, status: 'Signed' };
    assert.equal((await doctor('/notes', 'POST', { ...note, endTime: new Date(Date.parse(start) - 60000).toISOString() })).status, 400, 'The end is after the start');
    assert.equal((await doctor('/notes', 'POST', { ...note, endTime: new Date(Date.parse(now) + 3600000).toISOString() })).status, 400, 'The end is not in the future');
    response = await doctor('/notes', 'POST', { ...note, endTime: end });
    assert.equal(response.status, 200, response.data.error);
    const saved = recordOf(response.data, maya).notes.find(item => String(item.body).includes('Sedation for thrombectomy'));
    assert.equal(saved.endTime, end);
  } finally { await close(); }
});

test('adding an emergency case to the identified record carries details and lab work over, lists differences, notifies an allergy, and unmerge restores both records', async () => {
  const app = await fixture();
  try {
    const raivo = 'DEMO-2070', nurse = await app.as('demo-toomas'), doctor = await app.as('demo-mari'), lab = await app.as('demo-anneli');
    const ok = async (request, ...args) => { const response = await request(...args); assert.equal(response.status, 200, response.data.error); return response.data; };
    const arrival = { unknown: { name: 'Unknown man, about 40', sex: 'Male', age: 40 }, expected: false, time: '2026-12-04T07:50:00.000Z', arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Polytrauma after a bus crash' };
    const entry = emergencyPatients((await ok(nurse, '/emergency/arrivals', 'POST', arrival)).records).find(item => item.record.patient.unknown);
    const temp = entry.record.patient.id, caseId = entry.encounter.id;
    assert.equal(recordOf(await ok(nurse, `/emergency/${temp}/${caseId}/update`, 'POST', { expectedVersion: entry.visit.version, doctorId: 'demo-mari' }), raivo).restricted, true, 'The nurse cannot open the existing record');

    // Recorded on the temporary record before identification.
    const kin = { name: 'Triin Kangur', relation: 'Spouse', phone: '+372 5553 2290' };
    for (const [field, value] of [['careProfile', 'Intensive care'], ['belongings', [{ item: 'Wedding ring', place: 'With the patient', status: 'Stored' }]], ['contact', { nextOfKin: kin }]]) await ok(nurse, `/patients/${temp}/details/${field}`, 'PUT', { value });
    await ok(nurse, '/vitals', 'POST', { patientId: temp, time: '2026-12-04T08:10:00Z', values: { weight: 85 } });
    await ok(doctor, '/medications', 'POST', { patientId: temp, encounterId: caseId, drugId: 'co-amoxiclav', dose: '1.2 g', route: 'IV', frequency: 'Every 8 hours', indication: 'Surgical prophylaxis' });
    const bloodId = recordOf(await ok(doctor, '/blood-orders', 'POST', { patientId: temp, encounterId: caseId, productId: 'rbc', units: 2, urgency: 'Emergency', attributes: [], neededAt: '2026-12-04T08:30:00.000Z', operationId: null, indication: 'Haemorrhagic shock' }), temp).bloodOrders.at(-1).id;
    const gs = (await ok(doctor, '/orders', 'POST', { patientId: temp, testIds: ['groupscreen'], timing: 'now', priority: 'urgent' })).orders.at(-1);
    const tempId = `order:${temp}:${gs.id}`, newId = `order:${raivo}:${gs.id}`;
    await ok(doctor, '/staff', 'POST', { id: tempId, patientId: temp, role: 'laboratory', status: 'Collected' });
    await ok(lab, '/staff', 'POST', { id: tempId, patientId: temp, role: 'laboratory', status: 'Specimen received' }, 'laboratory');
    await ok(lab, `/lab-results/${encodeURIComponent(tempId)}/release`, 'POST', { patientId: temp, groupScreen: { bloodGroup: 'O+', antibodyScreen: 'Negative' }, expectedVersion: 0 }, 'laboratory');

    const identified = await nurse(`/patients/${temp}/identify`, 'POST', { name: 'Raivo Kangur', personalCode: '38607230279' });
    assert.deepEqual([identified.status, identified.data.code, identified.data.patientId], [409, 'duplicate_patient', raivo]);
    assert.equal((await nurse(`/patients/${temp}/merge`, 'POST', { targetId: raivo, by: 'spouse' })).status, 400, 'Unknown fields are refused');
    assert.equal((await lab(`/patients/${temp}/merge`, 'POST', { targetId: raivo, personalCode: '38607230279' }, 'laboratory')).status, 403, 'Laboratory staff do not merge records');
    const reason = 'Identified by the spouse from an ID card';
    const merged = await ok(nurse, `/patients/${temp}/merge`, 'POST', { targetId: raivo, reason, personalCode: '38607230279' });
    assert.deepEqual(merged.merge.checks.map(item => [item.field, item.case, item.kept, item.used]), [['weightKg', 85, 88, 85]], 'Only the differing weight is listed; the newer measurement is used');
    assert.deepEqual(merged.merge.allergyMatches.map(item => item.name), ['Co-amoxiclav']);
    const person = recordOf(merged, raivo);
    assert.ok(!person.restricted, 'The case makes the record readable to the nurse');
    assert.deepEqual([person.patient.careProfile, person.patient.weightKg, person.patient.belongings.map(item => item.item), person.patient.contact.nextOfKin, person.patient.allergies],
      ['Intensive care', 85, ['Wedding ring'], kin, ['Penicillin · anaphylaxis (2019)']]);
    assert.deepEqual(person.bloodOrders.map(order => [order.id, order.patient.name, order.patient.recordNumber]), [[bloodId, 'Raivo Kangur', raivo]]);
    assert.ok(!wristbandMatches(person.patient, temp) && wristbandMatches(person.patient, '38607230279'), 'The temporary wristband no longer identifies the patient');
    let labData = await ok(lab, '/workspace', 'GET', undefined, 'laboratory');
    assert.ok(![...labData.staffUpdates, ...labData.labResults].some(row => row.id.includes(`:${temp}:`)), 'No lab work keeps the temporary id');
    assert.deepEqual((({ id, patientId, groupScreen }) => [id, patientId, groupScreen.bloodGroup])(labData.labResults.find(row => row.orderId === gs.id)), [newId, raivo, 'O+']);
    const allergyNotices = data => data.teamwork.notices.filter(row => row.label === 'Allergy found after identification').map(row => row.sourceId);
    assert.deepEqual(allergyNotices(await ok(doctor, '/workspace')), [raivo], 'The responsible doctor is notified');
    assert.deepEqual(allergyNotices(await ok(nurse, '/workspace')), [], 'Not the person who merged');

    const mergeEntry = (await ok(nurse, `/patients/${raivo}/history`)).history.find(item => item.action === 'patient.merged');
    assert.equal(mergeEntry.changeReason, reason);
    const back = recordOf(await ok(nurse, `/revisions/${mergeEntry.id}/revert`, 'POST', {}), temp);
    assert.deepEqual([back.patient.careProfile, back.patient.belongings.map(item => item.item), back.bloodOrders[0].patient.name], ['Intensive care', ['Wedding ring'], 'Unknown man, about 40']);
    labData = await ok(lab, '/workspace', 'GET', undefined, 'laboratory');
    assert.deepEqual(labData.labResults.filter(row => row.orderId === gs.id).map(row => [row.id, row.patientId]), [[tempId, temp]]);
    assert.ok(!labData.staffUpdates.some(row => row.id === newId));
    const reviewer = await app.as();
    await ok(reviewer, `/patients/${raivo}/access`, 'POST', { reason: { kind: 'other', text: 'Verify the reversed training merge' } });
    const restored = recordOf(await ok(reviewer, '/workspace'), raivo).patient;
    assert.deepEqual([restored.careProfile, restored.belongings, restored.weightKg], ['General care', undefined, 88]);
  } finally { await app.close(); }
});

test('contact details have their own right: the social worker records them but not other details or a portal proxy', async () => {
  const app = await fixture();
  try {
    const social = await app.as('demo-social'), registrar = await app.as('demo-registrar');
    const details = field => `/patients/${maya}/details/${field}`;
    const proxy = { name: 'Kerli Sepp', relation: 'Parent', phone: '+372 5551 7420', portalProxy: true };
    assert.equal((await social(`/patients/${maya}/access`, 'POST', { reason: { kind: 'other', text: 'Family contact' } })).status, 200);
    const contact = relation => social(details('contacts'), 'PUT', { value: [{ name: 'Janek Sepp', role: 'Legal representative', relation, phone: '+372 5559 8812' }] });
    assert.equal((await contact('')).status, 400, 'A contact needs a relationship');
    assert.equal((await contact('Parent')).status, 200);
    assert.equal((await social(details('weightKg'), 'PUT', { value: 70 })).status, 403, 'Other details need editPatient');
    assert.equal((await social(details('contact'), 'PUT', { value: { nextOfKin: proxy } })).status, 403, 'Only editPatient grants a portal proxy');
    let response = await registrar(details('contact'), 'PUT', { value: { nextOfKin: proxy } });
    assert.equal(response.status, 200, response.data.error);
    assert.equal((await social(details('contact'), 'PUT', { value: { nextOfKin: { ...proxy, phone: '+372 5551 0000' } } })).status, 403, 'Nor moves the proxy to another phone');
    response = await social(details('contact'), 'PUT', { value: { phone: '+372 5551 1111', nextOfKin: proxy } });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, maya).patient.contact.nextOfKin.portalProxy, true, 'Other contact details save with the proxy unchanged');
    response = await social(details('contact'), 'PUT', { value: { nextOfKin: { ...proxy, information: 'No' } } });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, maya).patient.contact.nextOfKin.information, 'No');
    assert.equal(recordOf(response.data, maya).patient.contact.nextOfKin.portalProxy, true);
    assert.equal((await registrar(details('allergies'), 'PUT', { value: [] })).status, 403);
  } finally { await app.close(); }
});

test('nil by mouth stops the active diet order with a reason and audits it; the retired nutrition screening stays read-only', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), diet = (id, body) => nurse(`/nursing/patients/${id}/diet`, 'POST', body);
    const npo = { diet: 'Nil by mouth', from: '2026-12-04T07:00:00.000Z', note: 'GUSS failed' };
    const dietOrder = data => recordOf(data, maya).specialties.find(item => item.id === 'SPC-MAYA-DIET');
    assert.equal((await diet(maya, npo)).status, 400, 'The reason is required');
    assert.equal((await (await app.as('demo-hooldaja'))(`/nursing/patients/${maya}/diet`, 'POST', { ...npo, stopReason: 'Aspiration risk' })).status, 403, 'A care assistant does not set nil by mouth');
    assert.equal(dietOrder((await nurse('/workspace')).data).status, 'Active', 'Refused requests stop nothing');
    const response = await diet(maya, { ...npo, stopReason: 'Aspiration risk' });
    assert.equal(response.status, 200, response.data.error);
    const order = dietOrder(response.data);
    assert.deepEqual([order.status, order.statusReason, order.stoppedByNursingId], ['Stopped', 'Aspiration risk', response.data.nursing.entries.at(-1).id]);
    assert.equal(kitchenDiet(recordOf(response.data, maya)).ordered, false, 'The kitchen no longer gets the order');
    assert.ok((await nurse(`/patients/${maya}/history`)).data.history.some(item => item.action === 'specialty.stopped-by-nil-by-mouth' && item.userId === 'demo-jaana'));
    assert.equal((await diet(leo, npo)).status, 200, 'Without an active order no reason is asked');

    const values = { bmiLow: false, weightLoss: true, intakeLow: true, severelyIll: false, nutrition: '2', disease: '1' };
    assert.equal((await nurse('/specialties', 'POST', { patientId: maya, encounterId: 'current', kind: 'nutritionScreening', values })).status, 400);
    assert.equal((await nurse('/specialties/SPC-MAYA-NRS', 'PUT', { expectedVersion: 1, values })).status, 409);
  } finally { await app.close(); }
});

test('an anaphylaxis note with a year counts as a severe allergy unless refuted', () => {
  assert.deepEqual(['anaphylaxis (2019)', 'Anafülaksia 2019', 'anaphylaxisx'].map(reactionDetails => isSevereAllergy({ reactionDetails })), [true, true, false]);
  assert.equal(isSevereAllergy({ reactionDetails: 'anaphylaxis (2019)', certainty: 'Refuted' }), false);
});
