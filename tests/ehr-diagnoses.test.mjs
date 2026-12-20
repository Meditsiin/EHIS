import { sample } from '../ehr/catalogue-data.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { icd10, searchIcd10, icd10Name, suggestIcd10 } from '../ehr/icd10.js';
import { seedDiagnoses, mergeDiagnoses, mainDiagnosis, encounterDiagnoses, problemList, draftDiagnosis, defaultCertainty } from '../ehr/diagnoses.js';
import { patientResources } from '../server/ehr-fhir.mjs';
import { patientRecords } from '../ehr/model.js';
import { demoPassword } from '../server/ehr-security.mjs';
import { noteSuggestions } from '../ehr/note-suggestions.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051';
const recordOf = (snapshot, id) => snapshot.records.find(record => record.patient.id === id);
const dx = (code, kind = 'Secondary', extra = {}) => ({ patientId: maya, encounterId: 'current', code, kind, certainty: 'Confirmed', onset: null, status: 'Active', onProblemList: false, ...extra });

test('pancreatic malignancy can be found and saved from the demo diagnosis catalogue', async () => {
  const app = await fixture();
  try {
    const config = (await app.request('/workspace')).data.admin.config;
    assert.ok(searchIcd10('C25.9', 20, config.diagnosisCodes).some(row => row.code === 'C25.9'));
    assert.ok(searchIcd10('kõhunäärme', 20, config.diagnosisCodes).some(row => row.code === 'C25.9'));
    const response = await app.request('/diagnoses', 'POST', dx('C25.9'));
    assert.equal(response.status, 200, response.data.error);
    const saved = recordOf(response.data, maya).diagnoses.find(row => row.code === 'C25.9');
    assert.equal(saved.name.en, 'Malignant neoplasm of pancreas, unspecified');
    assert.match(saved.name.et, /Täpsustamata kõhunääre/);
  } finally { await app.close(); }
});

test('diagnoses outside the demo subset retain the RHK release on save', async () => {
  const app = await fixture();
  try {
    for (const code of ['A00-B99', 'A90']) assert.equal((await app.request('/diagnoses', 'POST', dx(code))).status, 400);
    const response = await app.request('/diagnoses', 'POST', dx('A00.9'));
    assert.equal(response.status, 200, response.data.error);
    const saved = recordOf(response.data, maya).diagnoses.find(row => row.code === 'A00.9');
    assert.equal(saved.classificationRelease, sample ? 'RHK-10 demo' : 'RHK-10 11.0.0');
    assert.equal(saved.name.et, 'Täpsustamata koolera');
  } finally { await app.close(); }
});

test('configured ICD releases apply by date while earlier diagnosis wording and release remain unchanged', async () => {
  const app = await fixture();
  try {
    const config = (await app.request('/workspace')).data.admin.config;
    const items = config.diagnosisCodes.map(item => ({ ...item, validTo: '2026-12-31' }));
    const source = items.find(item => item.code === 'J18.9');
    const future = { ...source, id: 'icd-pneumonia-2027', label: 'Pneumonia next release', release: 'Demo subset 2027', validFrom: '2027-01-01', validTo: '' };
    let response = await app.request('/admin/catalogues/diagnosisCodes', 'POST', { items: [...items, future], expectedVersion: config.versions.diagnosisCodes });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(searchIcd10('J18.9', 20, response.data.admin.config.diagnosisCodes, '2027-01-01')[0].name, future.label);
    response = await app.request('/diagnoses', 'POST', dx('J18.9'));
    const saved = recordOf(response.data, maya).diagnoses.find(item => item.code === 'J18.9');
    assert.equal(saved.classificationRelease, source.release);
    source.label = 'Changed current catalogue wording';
    response = await app.request('/admin/catalogues/diagnosisCodes', 'POST', { items: [...items, future], expectedVersion: 1 });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(recordOf(response.data, maya).diagnoses.find(item => item.id === saved.id).name.en, saved.name.en);
    assert.ok(response.data.admin.config.history.diagnosisCodes.length >= 2);
    assert.equal((await app.request('/admin/catalogues/diagnosisCodes', 'POST', { items: [...items, { ...future, validFrom: '2026-12-01' }], expectedVersion: 2 })).status, 400);
  } finally { await app.close(); }
});

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-diagnoses-'));
  const api = createEhrApi({ databasePath: path.join(directory, 'ehr') });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  function client() {
    let cookie;
    return async function request(route = '/workspace', method = 'GET', body, role = 'clinician') {
      if (!cookie && route !== '/session') await request('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': role, ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return { status: response.status, data: await response.json() };
    };
  }
  async function as(userId) { const request = client(); await request('/session', 'POST', { userId, password: demoPassword }); return request; }
  return {
    request: client(), as,
    async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); },
  };
}

test('note keyword suggestions match whole terms, omit negation and preserve human decisions', async () => {
  assert.equal(suggestIcd10('staff discussed a safe discharge').some(item => item.code.startsWith('I48')), false, 'AF is not matched inside a word');
  assert.equal(suggestIcd10('No pneumonia. Ei ole sepsis.').length, 0);
  assert.ok(suggestIcd10('No fever but pneumonia. KOK.').some(item => item.code === 'J18.9'));
  const app = await fixture();
  try {
    const body = 'AF and gallstones. Plan CRP and chest X-ray.';
    let response = await app.request('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'clinical', body });
    assert.equal(response.status, 200);
    let record = recordOf(response.data, maya), note = record.notes.find(item => item.body === body), config = response.data.orderConfig, catalogue = response.data.admin.config.diagnosisCodes;
    const entries = noteSuggestions(record, note.id, catalogue, config, 'demo-andres');
    assert.ok(entries.some(item => item.code === 'I48.9' && item.phrase === 'AF'));
    assert.ok(entries.some(item => item.code === 'lab:test:crp'));
    assert.ok(entries.some(item => item.type === 'order' && item.code.startsWith('imaging:')));
    const decide = { patientId: maya, noteId: note.id, type: 'diagnosis', code: 'I48.9', decision: 'accepted', reason: 'Reviewed source' };
    response = await app.request('/diagnoses/suggestion-feedback', 'POST', decide); assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await app.request('/diagnoses/suggestion-feedback', 'POST', { ...decide, code: 'K80.0', decision: 'rejected', reason: 'Not this diagnosis' }); assert.equal(response.status, 200);
    record = recordOf(response.data, maya);
    assert.equal(record.suggestionFeedback.length, 2);
    assert.equal(noteSuggestions(record, note.id, catalogue, config, 'demo-andres').some(item => item.code === 'K80.0'), false);
    assert.equal((await app.request('/diagnoses/suggestion-feedback', 'POST', { ...decide, code: 'I10' })).status, 400, 'Arbitrary suggestions are refused');
    const nurse = await app.as('demo-jaana');
    assert.equal((await nurse('/diagnoses/suggestion-feedback', 'POST', decide)).status, 403);
    response = await app.request('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'clinical', body: 'Private AF review', audience: 'author-and-named', allowedUserIds: [] });
    const privateNote = recordOf(response.data, maya).notes.find(item => item.body === 'Private AF review');
    response = await app.request('/diagnoses/suggestion-feedback', 'POST', { ...decide, noteId: privateNote.id }); assert.equal(response.status, 200);
    const colleague = await app.as('demo-siim');
    assert.equal((await colleague('/diagnoses/suggestion-feedback', 'POST', { ...decide, noteId: privateNote.id })).status, 404);
    assert.equal(recordOf((await colleague('/workspace')).data, maya).suggestionFeedback.some(item => item.noteId === privateNote.id), false, 'Private-source feedback is not disclosed');
  } finally { await app.close(); }
});

test('active RHK-10 codes have unique identifiers and searchable terms, with Estonian fallback', () => {
  assert.ok(icd10.length >= (sample ? 100 : 37000));
  assert.equal(new Set(icd10.map(item => item.code)).size, icd10.length);
  for (const item of icd10) assert.ok(item.name && item.et, item.code);
  assert.deepEqual(searchIcd10('K80').map(item => item.code), ['K80', 'K80.0', 'K80.1', 'K80.2', 'K80.3', 'K80.4', 'K80.5', 'K80.8']);
  assert.equal(searchIcd10('k802')[0].code, 'K80.2', 'The dot is optional');
  assert.equal(searchIcd10('gallbladder cholecystitis without')[0].code, 'K80.2', 'Every word must match, in any order');
  assert.equal(searchIcd10('sapipõiekivitõbi koletsüstiidita')[0].code, 'K80.2');
  assert.equal(searchIcd10('sapipoiekivitobi koletsustiidita')[0].code, 'K80.2', 'Diacritics are optional');
  assert.equal(searchIcd10('hupertensioon')[0].code, 'I10', 'Estonian names match without diacritics');
  assert.deepEqual(searchIcd10('no such diagnosis'), []);
  for (const [term, prefix] of [['heart attack', 'I21'], ['AF', 'I48'], ['kidney failure', 'N17'], ['insult', 'I63'], ['COPD', 'J44'], ['KOK', 'J44']]) assert.ok(searchIcd10(term)[0]?.code.startsWith(prefix), `Synonym ${term}`);
  assert.equal(icd10Name('I10', 'et'), 'Essentsiaalne (primaarne) hüpertensioon');
  assert.equal(icd10Name('XX', 'en'), 'XX');
});

test('detailed demo charts have one main diagnosis and sparse ward charts have no seeded diagnoses', () => {
  for (const record of patientRecords.slice(0, 3)) {
    const withDiagnoses = { ...record, diagnoses: mergeDiagnoses(record.patient.id) };
    const main = encounterDiagnoses(withDiagnoses, 'current').filter(item => item.kind === 'Main');
    assert.equal(main.length, 1, record.patient.name);
    assert.equal(mainDiagnosis(withDiagnoses, 'current'), main[0]);
    assert.equal(encounterDiagnoses(withDiagnoses, 'current')[0], main[0], 'The main diagnosis is listed first');
    assert.equal(mainDiagnosis(withDiagnoses, 'previous'), null);
  }
  for (const record of patientRecords.slice(3)) assert.deepEqual(mergeDiagnoses(record.patient.id), [], record.patient.name);
  for (const item of seedDiagnoses) assert.ok(icd10.some(entry => entry.code === item.code), item.code);
  const leo = { ...patientRecords[1], diagnoses: mergeDiagnoses('DEMO-2051') };
  assert.deepEqual(problemList(leo).map(item => item.code).toSorted(), ['E78.0', 'I10'], 'Resolved and non-list diagnoses stay off the problem list');
  // The same code in two encounters appears once on the problem list.
  const twice = { ...leo, diagnoses: [...leo.diagnoses, { ...leo.diagnoses.find(item => item.code === 'I10'), id: 'dx-older', encounterId: 'older', time: '2025-01-01T08:00:00+02:00' }] };
  assert.deepEqual(problemList(twice).filter(item => item.code === 'I10').map(item => item.id), ['dx-leo-hypertension']);
});

test('the shared draft check refuses a second main diagnosis, a repeated code, a future onset and unknown values', () => {
  const record = { ...patientRecords[0], diagnoses: mergeDiagnoses(maya) };
  const error = (input, current) => { try { draftDiagnosis(input, record, current); return null; } catch (failure) { return [failure.message, failure.code || null]; } };
  assert.deepEqual(error(dx('K81.0', 'Main')), ['This encounter already has a main diagnosis. Change that one to secondary first.', 'conflict']);
  assert.deepEqual(error(dx('I10')), ['This diagnosis is already recorded for this encounter.', 'conflict']);
  assert.equal(error(dx('I10', 'Secondary', { encounterId: 'previous' })), null, 'The rule applies per encounter');
  assert.equal(error(dx('K80.2', 'Main'), record.diagnoses.find(item => item.id === 'dx-maya-gallstones')), null, 'A diagnosis does not clash with itself');
  assert.equal(error(dx('K81.0', 'Main', { status: 'Entered in error' }), record.diagnoses[1]), null, 'Entered in error is not checked against the others');
  assert.equal(error(dx('X00.9999'))[0], 'Choose a diagnosis from the ICD-10 list.');
  assert.equal(error(dx('K81.0', 'Primary'))[0], 'Choose the diagnosis type.');
  assert.equal(error(dx('K81.0', 'Secondary', { certainty: 'Likely' }))[0], 'Choose whether the diagnosis is confirmed or suspected.');
  assert.equal(error(dx('K81.0', 'Secondary', { status: 'Entered in error' }))[0], 'Choose a diagnosis status.', 'A new diagnosis cannot start entered in error');
  assert.equal(error(dx('K81.0', 'Secondary', { onset: '2026-12-05' }))[0], 'Enter the onset as a date that is not in the future.');
  assert.equal(error(dx('K81.0', 'Secondary', { onset: '2026-02-30' }))[0], 'Enter the onset as a date that is not in the future.');
  assert.equal(error(dx('K81.0', 'Secondary', { onset: '2026-12-04' })), null);
  assert.equal(error(dx('K81.0', 'Secondary', { onProblemList: 'yes' }))[0], 'Choose whether the diagnosis is on the problem list.');
  assert.equal(error(dx('K81.0', 'Secondary', { encounterId: 'unknown' }))[0], 'Choose an encounter belonging to this patient.');
});

test('doctors and residents record and change diagnoses; other roles are refused', async () => {
  const app = await fixture();
  try {
    const initial = (await app.request()).data;
    assert.equal(mainDiagnosis(recordOf(initial, maya), 'current').code, 'K80.2', 'The workspace carries the seeded diagnoses');
    for (const userId of ['demo-kai', 'demo-jaana', 'demo-katrin']) {
      const response = await (await app.as(userId))('/diagnoses', 'POST', dx('K81.0'));
      assert.equal(response.status, 403, userId);
    }
    assert.equal((await app.request('/diagnoses', 'POST', dx('K81.0'), 'laboratory')).status, 403, 'Department workspaces cannot record diagnoses');
    assert.equal((await app.request('/diagnoses', 'POST', { ...dx('K81.0'), author: 'Someone' })).status, 400);
    assert.equal((await app.request('/diagnoses', 'POST', { ...dx('K81.0'), patientId: 'DEMO-0000' })).status, 400);
    assert.equal((await app.request('/diagnoses', 'POST', dx('K81.0', 'Main'))).status, 409);
    assert.equal((await app.request('/diagnoses', 'POST', dx('I10'))).status, 409);
    // Encounter ids repeat across patients: Leo's current encounter is a different encounter from Maya's.
    assert.equal((await app.request('/diagnoses', 'POST', { ...dx('K80.2'), patientId: leo })).status, 200);

    const resident = await app.as('demo-rasmus');
    let response = await resident('/diagnoses', 'POST', dx('K29.7', 'Secondary', { certainty: 'Suspected', onset: '2026-12-04', onProblemList: true }));
    assert.equal(response.status, 200);
    const added = recordOf(response.data, maya).diagnoses.find(item => item.code === 'K29.7');
    assert.match(added.id, /^DX-\d{6}$/);
    assert.equal(added.author, 'Rasmus Kuusk');
    assert.equal(added.version, 1);
    assert.ok(problemList(recordOf(response.data, maya)).some(item => item.id === added.id));

    const change = { patientId: maya, code: 'K29.7', kind: 'Secondary', certainty: 'Confirmed', onset: '2026-12-04', status: 'Active', onProblemList: true };
    assert.equal((await app.request(`/diagnoses/${added.id}`, 'PUT', change)).status, 400, 'The version is required');
    assert.equal((await app.request(`/diagnoses/${added.id}`, 'PUT', { ...change, encounterId: 'previous', expectedVersion: 1 })).status, 400, 'The encounter cannot be changed');
    assert.equal((await app.request(`/diagnoses/${added.id}`, 'PUT', { ...change, certainty: 'Suspected', expectedVersion: 1 })).status, 400, 'An unchanged save is refused');
    response = await app.request(`/diagnoses/${added.id}`, 'PUT', { ...change, expectedVersion: 1 });
    assert.equal(response.status, 200);
    const changed = recordOf(response.data, maya).diagnoses.find(item => item.id === added.id);
    assert.equal(changed.certainty, 'Confirmed');
    assert.equal(changed.version, 2);
    response = await resident(`/diagnoses/${added.id}`, 'PUT', { ...change, status: 'Resolved', expectedVersion: 1 });
    assert.equal(response.status, 409, 'An outdated version is refused');
    assert.equal(response.data.code, 'version_conflict');
    assert.equal((await app.request(`/diagnoses/${added.id}`, 'PUT', { ...change, kind: 'Main', expectedVersion: 2 })).status, 409, 'Still one main diagnosis');
    assert.equal((await app.request('/diagnoses/DX-999999', 'PUT', { ...change, expectedVersion: 1 })).status, 404);

    // Seeded diagnoses can be changed too: moving the main diagnosis frees the slot for another.
    response = await app.request('/diagnoses/dx-maya-gallstones', 'PUT', { patientId: maya, code: 'K80.2', kind: 'Secondary', certainty: 'Confirmed', onset: '2026-09-11', status: 'Active', onProblemList: true, expectedVersion: 1 });
    assert.equal(response.status, 200);
    assert.equal(mainDiagnosis(recordOf(response.data, maya), 'current'), null);
    assert.equal((await app.request('/diagnoses', 'POST', dx('K81.0', 'Main'))).status, 200);

    // Entered in error leaves the encounter but stays in the record; the code can then be recorded again.
    response = await app.request(`/diagnoses/${added.id}`, 'PUT', { ...change, status: 'Entered in error', expectedVersion: 2 });
    assert.equal(response.status, 200);
    assert.ok(!encounterDiagnoses(recordOf(response.data, maya), 'current').some(item => item.id === added.id));
    assert.equal((await app.request(`/diagnoses/${added.id}`, 'PUT', { ...change, expectedVersion: 3 })).status, 409, 'Entered in error is final for editing');
    assert.equal((await app.request('/diagnoses', 'POST', dx('K29.7'))).status, 200);
  } finally { await app.close(); }
});

test('diagnosis changes are reversible from the revision history and checked like new changes', async () => {
  const app = await fixture();
  try {
    let response = await app.request('/diagnoses', 'POST', dx('K81.0'));
    const added = recordOf(response.data, maya).diagnoses.find(item => item.code === 'K81.0');
    const history = async () => (await app.request(`/patients/${maya}/history`)).data.history.filter(item => item.entityType === 'diagnosis');
    const [created] = await history();
    assert.equal(created.action, 'diagnosis.recorded');
    assert.equal(created.canRevert, true);
    assert.equal((await (await app.as('demo-jaana'))(`/revisions/${created.id}/revert`, 'POST', {})).status, 403, 'Nurses cannot reverse diagnoses');

    response = await app.request(`/diagnoses/${added.id}`, 'PUT', { ...dx('K81.0', 'Main'), encounterId: undefined, expectedVersion: 1 });
    assert.equal(response.status, 409, 'Maya already has a main diagnosis');
    assert.equal((await app.request('/diagnoses/dx-maya-gallstones', 'PUT', { ...dx('K80.2'), encounterId: undefined, onset: '2026-09-11', onProblemList: true, expectedVersion: 1 })).status, 200);
    response = await app.request(`/diagnoses/${added.id}`, 'PUT', { ...dx('K81.0', 'Main'), encounterId: undefined, expectedVersion: 1 });
    assert.equal(response.status, 200);
    assert.equal(mainDiagnosis(recordOf(response.data, maya), 'current').id, added.id);

    // Restoring the gallstones as main would make two main diagnoses, so that reversal is refused.
    const gallstones = (await history()).find(item => item.entityId === 'dx-maya-gallstones');
    assert.equal(gallstones.canRevert, false);
    assert.equal((await app.request(`/revisions/${gallstones.id}/revert`, 'POST', {})).status, 409);
    assert.equal((await history()).find(item => item.entityId === added.id && item.action === 'diagnosis.recorded').canRevert, false, 'Only the latest revision is reversible');

    // Undo the change to main, then the gallstones change: the seeded state returns.
    const toMain = (await history()).find(item => item.entityId === added.id);
    response = await app.request(`/revisions/${toMain.id}/revert`, 'POST', {});
    assert.equal(response.status, 200);
    assert.equal(recordOf(response.data, maya).diagnoses.find(item => item.id === added.id).kind, 'Secondary');
    response = await app.request(`/revisions/${gallstones.id}/revert`, 'POST', {});
    assert.equal(response.status, 200);
    assert.equal(mainDiagnosis(recordOf(response.data, maya), 'current').id, 'dx-maya-gallstones');

    // Reversing the first reversal would make K81.0 main again beside the gallstones.
    const latest = (await history()).find(item => item.entityId === added.id);
    assert.equal(latest.action, 'diagnosis.reverted');
    assert.equal(latest.canRevert, false);
    assert.equal((await app.request(`/revisions/${latest.id}/revert`, 'POST', {})).status, 409);
  } finally { await app.close(); }
});

test('undoing a new diagnosis marks it entered in error, and reset removes saved diagnoses', async () => {
  const app = await fixture();
  try {
    await app.request('/diagnoses', 'POST', dx('K81.0'));
    let [created] = (await app.request(`/patients/${maya}/history`)).data.history.filter(item => item.entityType === 'diagnosis');
    let response = await app.request(`/revisions/${created.id}/revert`, 'POST', {});
    assert.equal(response.status, 200);
    const undone = recordOf(response.data, maya).diagnoses.find(item => item.code === 'K81.0');
    assert.equal(undone.status, 'Entered in error');
    assert.ok(!encounterDiagnoses(recordOf(response.data, maya), 'current').includes(undone));
    // Re-adding the same code, then reversing the earlier reversal, would duplicate it, so that is refused.
    await app.request('/diagnoses', 'POST', dx('K81.0'));
    const reversal = (await app.request(`/patients/${maya}/history`)).data.history.find(item => item.action === 'diagnosis.reverted');
    assert.equal(reversal.canRevert, false);
    assert.equal((await app.request(`/revisions/${reversal.id}/revert`, 'POST', {})).status, 409);

    await app.request('/diagnoses/dx-leo-aki', 'PUT', { patientId: leo, code: 'N17.9', kind: 'Main', certainty: 'Confirmed', onset: '2026-11-27', status: 'Resolved', onProblemList: false, expectedVersion: 1 });
    response = await app.request('/reset', 'POST', { reason: 'Test reset' });
    assert.equal(response.status, 200);
    assert.deepEqual(recordOf(response.data, maya).diagnoses, mergeDiagnoses(maya));
    assert.equal(recordOf(response.data, leo).diagnoses.find(item => item.id === 'dx-leo-aki').status, 'Active');
    created = (await app.request(`/patients/${leo}/history`)).data.history.find(item => item.entityType === 'diagnosis');
    assert.equal(created.canRevert, false, 'Revisions before the reset belong to the earlier workspace');
  } finally { await app.close(); }
});

test('resolving a problem resolves its copies carried over to other cases', async () => {
  const app = await fixture();
  try {
    const visit = recordOf((await app.request(`/patients/${maya}/encounters`, 'POST', { type: 'Outpatient', clinic: 'Cardiology', room: 'Echocardiography room', reason: 'Follow-up', responsibleUserId: 'demo-andres' })).data, maya).encounters.find(item => item.type === 'Outpatient' && item.status === 'Active');
    await app.request('/diagnoses/carry-over', 'POST', { patientId: maya, encounterId: visit.id });
    const response = await app.request('/diagnoses/dx-maya-hypertension', 'PUT', { patientId: maya, code: 'I10', kind: 'Secondary', certainty: 'Confirmed', onset: null, status: 'Resolved', onProblemList: true, expectedVersion: 1 });
    assert.equal(response.status, 200);
    const copy = recordOf(response.data, maya).diagnoses.find(item => item.code === 'I10' && item.encounterId === visit.id);
    assert.deepEqual([copy.status, copy.resolvedWith], ['Resolved', 'dx-maya-hypertension']);
    assert.ok(!problemList(recordOf(response.data, maya)).some(item => item.code === 'I10'));
  } finally { await app.close(); }
});

test('reviewed diagnosis reuse validates the source and preserves its recorded provenance', async () => {
  const app = await fixture();
  try {
    let response = await app.request('/diagnoses', 'POST', { ...dx('R42'), encounterId: 'previous', certainty: 'Suspected', status: 'Resolved' });
    assert.equal(response.status, 200);
    const source = recordOf(response.data, maya).diagnoses.find(item => item.encounterId === 'previous' && item.code === 'R42');
    const body = { ...dx('R42'), certainty: 'Suspected', occurrence: 'Repeated', sourceDiagnosisId: source.id };
    for (const invalid of [null, 12, 'missing', 'dx-leo-dizziness', 'dx-maya-hypertension']) {
      response = await app.request('/diagnoses', 'POST', { ...body, sourceDiagnosisId: invalid });
      assert.equal(response.status, 400, JSON.stringify(invalid));
    }
    response = await app.request('/diagnoses', 'POST', { ...body, encounterId: 'previous' });
    assert.equal(response.status, 400, 'The source must belong to a different encounter');
    response = await app.request('/diagnoses', 'POST', body);
    assert.equal(response.status, 200, response.data.error);
    const saved = recordOf(response.data, maya).diagnoses.find(item => item.encounterId === 'current' && item.code === 'R42');
    assert.deepEqual(saved.copiedFrom, { id: source.id, encounterId: 'previous', recordedAt: source.time, recordedBy: source.author });
    assert.equal(saved.certainty, 'Suspected');
    assert.equal(saved.authorId, 'demo-andres');
    assert.equal(recordOf(response.data, maya).diagnoses.find(item => item.id === source.id).status, 'Resolved');
    response = await app.request(`/diagnoses/${saved.id}`, 'PUT', { ...dx('R42'), encounterId: undefined, certainty: 'Suspected', status: 'Resolved', expectedVersion: 1 });
    assert.equal(response.status, 200);
    assert.deepEqual(recordOf(response.data, maya).diagnoses.find(item => item.id === saved.id).copiedFrom, saved.copiedFrom, 'An amendment keeps the original reuse attribution');
    response = await app.request(`/diagnoses/${saved.id}`, 'PUT', { ...dx('R42'), encounterId: undefined, expectedVersion: 2, sourceDiagnosisId: source.id });
    assert.equal(response.status, 400, 'A saved source cannot be replaced through an amendment');
    const history = (await app.request(`/patients/${maya}/history`)).data.history.find(item => item.entityId === saved.id && item.action === 'diagnosis.recorded');
    assert.deepEqual(history.after.copiedFrom, saved.copiedFrom);
    const nurse = await app.as('demo-jaana');
    assert.equal((await nurse('/diagnoses', 'POST', body)).status, 403);
  } finally { await app.close(); }
});

test('a diagnosis keeps an optional validated side and exports it; emergency diagnoses start as suspected', async () => {
  const record = { ...structuredClone(patientRecords.find(item => item.patient.id === maya)), diagnoses: mergeDiagnoses(maya) };
  const current = { ...draftDiagnosis(dx('S72.0', 'Secondary', { side: 'Right' }), record), id: 'dx-hip', version: 1 };
  assert.equal(draftDiagnosis(dx('S72.0', 'Secondary', { certainty: 'Suspected' }), record, current).side, 'Right', 'a change without the field keeps the side');
  record.diagnoses.push({ ...current, patientId: maya, author: 'Andres Mägi', time: '2026-12-04T08:00:00Z' });
  assert.equal(patientResources(record).find(item => item.resourceType === 'Condition' && item.code.coding[0].code === 'S72.0').bodySite[0].text, 'Right');
  assert.deepEqual([defaultCertainty({ type: 'Emergency' }), defaultCertainty({ type: 'Inpatient' })], ['Suspected', 'Confirmed']);
  const app = await fixture();
  try {
    assert.equal((await app.request('/diagnoses', 'POST', dx('S72.0', 'Secondary', { side: 'Middle' }))).status, 400);
    const response = await app.request('/diagnoses', 'POST', dx('S72.0', 'Secondary', { side: 'Left' }));
    assert.equal(response.status, 200, response.data.error);
    assert.equal(recordOf(response.data, maya).diagnoses.find(item => item.code === 'S72.0').side, 'Left');
  } finally { await app.close(); }
});
