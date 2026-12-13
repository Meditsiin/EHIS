import test from 'node:test';
import assert from 'node:assert/strict';
import { startEhr } from '../scripts/clinical-review/harness.mjs';
import { findAllergy } from '../ehr/model.js';
import { contrastAllergy } from '../ehr/radiology.js';
import { realAllergies } from '../ehr/patient-case.js';

const patientId = 'DEMO-2048';
const route = `/patients/${patientId}/details/allergies`;
const detailsRoute = `/patients/${patientId}/details/allergyDetails`;
const ok = response => { assert.equal(response.status, 200, JSON.stringify(response.data)); return response.data; };
const patientIn = data => data.records.find(record => record.patient.id === patientId).patient;
const stateOf = patient => ({ allergies: patient.allergies, allergyDetails: patient.allergyDetails ?? null });
const penicillin = { allergen: 'Penicillin', type: 'Allergy', reaction: 'Anaphylaxis', severity: 'Severe', timing: 'Immediate', reactionDetails: 'Wheeze and hypotension after the first dose', certainty: 'Confirmed', onset: '2024-01-03', naranjo: Object.fromEntries(Array.from({ length: 10 }, (_, index) => ['q' + (index + 1), 2])) };
const historyOf = async client => ok(await client(`/patients/${patientId}/history`)).history;

test('one allergy save persists substance and reaction details, maintains raw safety checks and reverses both fields', async () => {
  const app = await startEhr(), doctor = app.client();
  try {
    const original = stateOf(patientIn(ok(await doctor(route, 'PUT', { value: ['Penitsilliin · lööve', 'Ibuprofeen'] }))));
    const legacy = (await historyOf(doctor)).find(item => item.action === 'allergies.updated');
    assert.ok(Array.isArray(legacy.after), 'String-array saves without metadata keep their legacy revision format');
    const entries = [penicillin, { allergen: 'Iodinated contrast', reaction: 'Rash', severity: 'Mild', certainty: 'Suspected', onset: null }, { allergen: 'Ibuprofen', reaction: 'Rash', severity: 'Moderate', certainty: 'Refuted', onset: null }];
    const saved = stateOf(patientIn(ok(await doctor(route, 'PUT', { value: { entries } }))));
    assert.equal(saved.allergyDetails.length, 3);
    assert.equal(saved.allergyDetails[0].allergen, 'Penicillin');
    assert.equal(saved.allergyDetails[0].reaction, 'Anaphylaxis');
    assert.equal(saved.allergyDetails[0].severity, 'Severe');
    assert.equal(saved.allergyDetails[0].timing, 'Immediate');
    assert.equal(saved.allergyDetails[0].reactionDetails, penicillin.reactionDetails);
    assert.deepEqual(saved.allergyDetails[0].naranjo, penicillin.naranjo);
    assert.equal(saved.allergies.length, 2, 'Refuted reactions are excluded from the legacy projection');
    assert.match(saved.allergies[0], /Penicillin.*Anaphylaxis/);
    assert.ok(findAllergy('amoxicillin', { allergies: saved.allergies }), 'The raw projection still blocks prescribing without structured metadata');
    assert.ok(contrastAllergy('ct', { allergies: saved.allergies }), 'Raw-only contrast safety still sees the recorded reaction');
    const blocked = await doctor('/medications', 'POST', { patientId, drugId: 'amoxicillin', dose: '500 mg', route: 'Oral', frequency: 'Every 8 hours' });
    assert.deepEqual([blocked.status, blocked.data.code], [409, 'allergy']);
    assert.deepEqual(stateOf(patientIn(ok(await app.client()('/workspace')))), saved, 'A separate session reads the saved details');
    const history = await historyOf(doctor), revision = history.find(item => item.action === 'allergies.updated');
    assert.deepEqual(revision.before, original);
    assert.deepEqual(revision.after, saved);
    assert.equal(revision.canRevert, true);
    assert.equal((await doctor(route, 'PUT', { value: { entries } })).status, 400, 'A repeated save creates no revision');
    assert.equal((await historyOf(doctor)).length, history.length);
    const reversed = stateOf(patientIn(ok(await doctor(`/revisions/${revision.id}/revert`, 'POST', {}))));
    assert.deepEqual(reversed, original, 'One reversal restores raw entries and structured metadata together');
    assert.equal((await doctor(`/revisions/${revision.id}/revert`, 'POST', {})).status, 409);
  } finally { await app.close(); }
});

test('invalid structured saves change neither allergy field nor audit history', async () => {
  const app = await startEhr(), doctor = app.client();
  try {
    const original = stateOf(patientIn(ok(await doctor('/workspace'))));
    const history = await historyOf(doctor);
    for (const value of [{}, { entries: null }, { entries: [penicillin], extra: true }, { entries: [penicillin, { ...penicillin, allergen: '' }] }, ...[{ severity: 'Extreme' }, { type: 'Certain allergy' }, { timing: 'Soon' }, { reactionDetails: 'x'.repeat(301) }, { naranjo: { q1: 2 } }, { unsupported: true }].map(invalid => ({ entries: [{ ...penicillin, ...invalid }] }))]) {
      assert.equal((await doctor(route, 'PUT', { value })).status, 400, JSON.stringify(value));
      assert.deepEqual(stateOf(patientIn(ok(await doctor('/workspace')))), original);
      assert.equal((await historyOf(doctor)).length, history.length);
    }
  } finally { await app.close(); }
});

test('allergy revisions reject partial stale reversals across raw and structured field edits', async () => {
  const app = await startEhr(), doctor = app.client();
  try {
    ok(await doctor(route, 'PUT', { value: { entries: [penicillin] } }));
    const combined = (await historyOf(doctor)).find(item => item.action === 'allergies.updated');
    ok(await doctor(detailsRoute, 'PUT', { value: [{ ...penicillin, severity: 'Moderate' }] }));
    const metadata = (await historyOf(doctor)).find(item => item.action === 'allergyDetails.updated');
    assert.equal((await doctor(`/revisions/${combined.id}/revert`, 'POST', {})).status, 409, 'A later metadata edit prevents combined undo');
    ok(await doctor(route, 'PUT', { value: ['Latex'] }));
    assert.equal((await doctor(`/revisions/${metadata.id}/revert`, 'POST', {})).status, 409, 'A later raw edit prevents metadata-only undo');
    const raw = (await historyOf(doctor)).find(item => item.action === 'allergies.updated');
    assert.deepEqual(raw.after.allergies, ['Latex'], 'A raw save involving metadata keeps both fields in its revision');
    assert.deepEqual(raw.after.allergyDetails, [], 'Removing a raw substance also removes its structured metadata');
    ok(await doctor(`/revisions/${raw.id}/revert`, 'POST', {}));
    assert.equal((await doctor(`/revisions/${metadata.id}/revert`, 'POST', {})).status, 409, 'A newer allergy revision still supersedes older metadata after undo');
    assert.deepEqual(stateOf(patientIn(ok(await doctor('/workspace')))), metadata.after, 'Undo restores exactly the earlier combined state');
    assert.equal((await doctor(`/revisions/${metadata.id}/revert`, 'POST', {})).status, 409, 'Even matching current content cannot bypass a newer revision');
  } finally { await app.close(); }
});

test('structured allergy saves and their composite history respect allergy field permissions', async () => {
  const app = await startEhr(), doctor = app.client(), monitor = app.client('demo-piret');
  try {
    ok(await monitor(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } }));
    ok(await doctor(route, 'PUT', { value: { entries: [penicillin] } }));
    const revision = (await historyOf(doctor)).find(item => item.action === 'allergies.updated');
    const role = { label: 'No allergy access', basedOn: 'student', permissions: [], adGroup: '', idleMinutes: null, fieldAccess: { allergies: 'none' }, documentAccess: {} };
    ok(await doctor('/admin/roles/allergy-test', 'PUT', role));
    ok(await doctor('/admin/users/demo-piret', 'PUT', { roles: ['allergy-test'], admin: false, headOf: null, grants: [], revokes: [], idleMinutes: null }));
    assert.equal((await monitor(route, 'PUT', { value: { entries: [] } })).status, 403);
    assert.equal((await monitor(`/revisions/${revision.id}/revert`, 'POST', {})).status, 403);
    for (const endpoint of ['/workspace', `/patients/${patientId}/history`]) {
      const visible = JSON.stringify(ok(await monitor(endpoint)));
      assert.ok(!visible.includes(penicillin.reactionDetails), endpoint + ' must hide nested composite reaction details');
    }
    const laboratory = app.client('demo-anneli', 'laboratory');
    assert.equal((await laboratory(route, 'PUT', { value: { entries: [penicillin] } })).status, 403);
  } finally { await app.close(); }
});

test('legacy metadata saves preserve unrelated raw entries and remove superseded projections when edited or refuted', async () => {
  const app = await startEhr(), doctor = app.client();
  try {
    ok(await doctor(route, 'PUT', { value: ['Latex · itching'] }));
    const contrast = { allergen: 'Iodinated contrast', reaction: 'Rash', severity: 'Mild', certainty: 'Confirmed' };
    let patient = patientIn(ok(await doctor(detailsRoute, 'PUT', { value: [penicillin, contrast] })));
    assert.equal(patient.allergies.length, 3);
    assert.ok(patient.allergies.includes('Latex · itching'));
    assert.ok(contrastAllergy('ct', { allergies: patient.allergies }), 'Direct metadata clients also populate raw-only warnings');
    patient = patientIn(ok(await doctor(detailsRoute, 'PUT', { value: [penicillin] })));
    assert.equal(contrastAllergy('ct', patient), null, 'Removing structured contrast metadata removes its old raw projection');
    patient = patientIn(ok(await doctor(detailsRoute, 'PUT', { value: [{ ...penicillin, certainty: 'Refuted' }] })));
    assert.deepEqual(patient.allergies, ['Latex · itching']);
    assert.deepEqual(realAllergies(patient), ['Latex · itching']);
    assert.equal(findAllergy('amoxicillin', patient), null, 'A refuted reaction cannot remain in the prescribing projection');
    assert.equal((await doctor(detailsRoute, 'PUT', { value: [{ ...penicillin, certainty: 'Refuted' }] })).status, 400);
    const revision = (await historyOf(doctor)).find(item => item.action === 'allergyDetails.updated');
    patient = patientIn(ok(await doctor(`/revisions/${revision.id}/revert`, 'POST', {})));
    assert.ok(findAllergy('amoxicillin', patient));
    assert.deepEqual(patient.allergyDetails.map(entry => entry.certainty), ['Confirmed']);
  } finally { await app.close(); }
});

test('legacy raw saves preserve unchanged assessments but replace changed, reintroduced and removed substances', async () => {
  const app = await startEhr(), doctor = app.client();
  try {
    const contrast = { allergen: 'Iodinated contrast', reaction: 'Rash', severity: 'Mild', certainty: 'Confirmed' };
    let patient = patientIn(ok(await doctor(route, 'PUT', { value: { entries: [penicillin, contrast] } })));
    patient = patientIn(ok(await doctor(route, 'PUT', { value: [...patient.allergies, 'Latex'] })));
    assert.equal(patient.allergyDetails.length, 2);
    assert.deepEqual(patient.allergyDetails[0].naranjo, penicillin.naranjo, 'Adding an unrelated raw entry preserves the original assessment');
    patient = patientIn(ok(await doctor(route, 'PUT', { value: patient.allergies.map(text => text.startsWith('Penicillin') ? 'Penicillin · new urticaria' : text) })));
    assert.deepEqual(patient.allergyDetails.map(entry => entry.allergen), ['Iodinated contrast']);
    assert.ok(realAllergies(patient).includes('Penicillin · new urticaria'), 'New raw reaction details replace the older structured description');
    patient = patientIn(ok(await doctor(route, 'PUT', { value: patient.allergies.filter(text => !text.startsWith('Iodinated contrast')) })));
    assert.deepEqual(patient.allergyDetails, []);
    assert.equal(contrastAllergy('ct', patient), null, 'Removing a raw entry cannot leave metadata that resurrects its warning');
    patient = patientIn(ok(await doctor(route, 'PUT', { value: { entries: [{ ...penicillin, certainty: 'Refuted' }, contrast] } })));
    patient = patientIn(ok(await doctor(route, 'PUT', { value: [...patient.allergies, 'Penicillin · new urticaria'] })));
    assert.deepEqual(patient.allergyDetails.map(entry => entry.allergen), ['Iodinated contrast']);
    assert.ok(realAllergies(patient).includes('Penicillin · new urticaria'), 'A newly entered reaction supersedes the older refutation');
    const revision = (await historyOf(doctor)).find(item => item.action === 'allergies.updated');
    patient = patientIn(ok(await doctor(`/revisions/${revision.id}/revert`, 'POST', {})));
    assert.equal(patient.allergyDetails[0].certainty, 'Refuted');
    assert.equal(findAllergy('amoxicillin', patient), null);
  } finally { await app.close(); }
});

test('adverse-reaction additions reintroduce a refuted substance without hiding the new warning', async () => {
  const app = await startEhr(), doctor = app.client();
  try {
    ok(await doctor(route, 'PUT', { value: { entries: [{ ...penicillin, certainty: 'Refuted' }] } }));
    const patient = patientIn(ok(await doctor('/adverse-reactions', 'POST', { patientId, medicationId: null, drugId: null, medicine: 'Penicillin', reaction: 'Urticaria', severity: 'Moderate', action: 'Medicine stopped', onset: '2026-12-03T09:00:00+02:00', addAllergy: true, reported: false })));
    assert.deepEqual(patient.allergyDetails, []);
    assert.deepEqual(realAllergies(patient), ['Penicillin · Urticaria (moderate)']);
    assert.ok(findAllergy('amoxicillin', patient));
    const revision = (await historyOf(doctor)).find(item => item.action === 'allergies.updated');
    assert.equal(revision.before.allergyDetails[0].certainty, 'Refuted');
    const restored = patientIn(ok(await doctor(`/revisions/${revision.id}/revert`, 'POST', {})));
    assert.equal(restored.allergyDetails[0].certainty, 'Refuted');
    assert.deepEqual(realAllergies(restored), []);
  } finally { await app.close(); }
});
