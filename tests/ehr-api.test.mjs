import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { documentationTypes } from '../ehr/documents.js';
import { therapyNoteKinds } from '../ehr/permissions.js';
import { staff } from '../ehr/care-teams.js';
import { expandDirectory } from '../ehr/access-log.js';
import { defaultSettings } from '../ehr/settings.js';
import { demoPassword, openSecurity } from '../server/ehr-security.mjs';

const maya = 'DEMO-2048', leo = 'DEMO-2051';
const noteBody = { patientId: maya, encounterId: 'current', kind: 'clinical', body: 'Patient reviewed. This is a fictional note.' };
const orderBody = { patientId: maya, panelId: 'liver', timing: 'tomorrow', priority: 'routine' };

// Compare all records, audit history and rights. The cache tag includes the
// current minute, so it can change even when a rejected write saved nothing.
function workspaceContent({ workspaceTag, session: { serverNow, expiresAt, ...session }, ...workspace }) {
  assert.match(workspaceTag, /^[a-f0-9]{64}$/);
  assert.ok(Number.isFinite(serverNow) && expiresAt > serverNow);
  return { ...workspace, session };
}

// the server, not only the composer, refuses a new note of another role's documentation type.
test('each role writes only its own documentation types, enforced by the API', async () => {
  const app = await fixture();
  try {
    const as = async userId => { const client = app.client(); await client('/session', 'POST', { userId, password: demoPassword }); return client; };
    const nurse = await as('demo-jaana'), physio = await as('demo-katrin');
    const refused = await nurse('/notes', 'POST', { ...noteBody, kind: 'clinical' });
    assert.equal(refused.status, 403);
    assert.equal(refused.data.error, 'Your role does not write this document type.');
    for (const kind of ['nursing', 'patient-instructions']) assert.equal((await nurse('/notes', 'POST', { ...noteBody, kind })).status, 200, kind);
    assert.equal((await physio('/notes', 'POST', { ...noteBody, kind: 'admission' })).status, 403);
    assert.equal((await physio('/notes', 'POST', { ...noteBody, kind: 'physiotherapy' })).status, 200);
    assert.equal((await app.request('/notes', 'POST', { ...noteBody, kind: 'physiotherapy' })).status, 403, 'Doctors do not write physiotherapy notes');
    assert.equal((await app.request('/notes', 'POST', { ...noteBody, kind: 'patient-instructions' })).status, 200);
  } finally { await app.close(); }
});

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-api-'));
  const databasePath = path.join(directory, 'ehr');
  let api, server, origin;
  async function start() {
    api = createEhrApi({ databasePath });
    server = http.createServer(async (req, res) => {
      if (!await api.handle(req, res)) res.writeHead(404).end();
    });
    // Match scripts/serve.mjs across synchronous database setup between requests.
    server.keepAliveTimeout = 65000;
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = `http://127.0.0.1:${server.address().port}`;
  }
  async function stop() {
    await new Promise(resolve => server.close(resolve));
    api.close();
  }
  function client() {
    let cookie;
    async function request(route = '/workspace', method = 'GET', body, role = 'clinician', headers = {}) {
      if (!cookie && route !== '/session') await request('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': role, ...(cookie ? { Cookie: cookie } : {}), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return { status: response.status, data: await response.json(), cookie: setCookie };
    }
    return request;
  }
  await start();
  return {
    directory, databasePath,
    request: client(), client,
    async restart() { await stop(); await start(); },
    async close() {
      await stop();
      assert.equal(path.dirname(directory), path.resolve(tmpdir()));
      assert.ok(path.basename(directory).startsWith('ehis-ehr-api-'));
      await rm(directory, { recursive: true, force: true });
    },
  };
}
const findNote = (snapshot, id) => snapshot.records.flatMap(record => record.notes).find(note => note.id === id);
// Nora (DEMO-2062) is outside Andres's care team and ward: her chart opens after a logged reason (break-glass).
const breakGlass = (client, patientId) => client(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } });
const latestNote = snapshot => snapshot.records.flatMap(record => record.notes).filter(note => note.editable).at(-1);

test('work items persist completion, detect stale sessions and reopen with an audit trail', async () => {
  const app = await fixture();
  try {
    const initial = (await app.request()).data;
    const task = initial.tasks.find(item => item.assignedTo === initial.currentUser.id);
    assert.equal(task.status, 'open');
    assert.equal(task.version, 1);
    const endpoint = `/tasks/${task.id}`;
    for (const body of [{}, { expectedVersion: '1' }, { expectedVersion: 0 }, { expectedVersion: 1, assignedTo: 'demo-siim' }, { expectedVersion: 1, status: 'done' }]) {
      assert.equal((await app.request(`${endpoint}/complete`, 'POST', body)).status, 400);
    }
    assert.equal((await app.request('/tasks/unknown/complete', 'POST', { expectedVersion: 1 })).status, 404);
    const colleague = app.client();
    await colleague('/session', 'POST', { userId: 'demo-siim', password: demoPassword });
    assert.equal((await colleague(`${endpoint}/complete`, 'POST', { expectedVersion: 999 })).status, 403, 'Ownership is checked before version');
    let response = await app.request(`${endpoint}/complete`, 'POST', { expectedVersion: 1 });
    assert.equal(response.status, 200);
    assert.deepEqual(response.data.tasks.filter(item => item.id !== task.id), initial.tasks.filter(item => item.id !== task.id));
    assert.deepEqual(response.data.records, initial.records, 'Acknowledging a work item does not create notes or results');
    assert.deepEqual(response.data.tasks.find(item => item.id === task.id), { ...task, status: 'done', version: 2, updatedAt: response.data.tasks.find(item => item.id === task.id).updatedAt });
    assert.equal((await app.request(`${endpoint}/complete`, 'POST', { expectedVersion: 2 })).status, 409, 'Duplicate completion is rejected');
    response = await app.request(`${endpoint}/reopen`, 'POST', { expectedVersion: 1 });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'version_conflict');
    assert.equal(response.data.current.version, 2);
    await app.restart();
    assert.equal((await app.request()).data.tasks.find(item => item.id === task.id).status, 'done');
    response = await app.request(`${endpoint}/reopen`, 'POST', { expectedVersion: 2 });
    assert.equal(response.status, 200);
    assert.equal(response.data.tasks.find(item => item.id === task.id).version, 3);
    assert.equal(response.data.tasks.find(item => item.id === task.id).status, 'open');
    let history = (await app.request(`/patients/${task.patientId}/history`)).data.history;
    assert.deepEqual(history.map(item => [item.action, item.entityType, item.userId, item.canRevert]), [['task.reopened', 'task', 'demo-andres', false], ['task.completed', 'task', 'demo-andres', false]]);
    assert.equal(history[0].before.version, 2);
    assert.equal(history[0].after.version, 3);
    response = await app.request('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual(response.data.tasks, initial.tasks, 'Reset restores seeded task states');
    history = (await app.request(`/patients/${task.patientId}/history`)).data.history;
    assert.equal(history[0].action, 'workspace.reset');
    assert.ok(history.some(item => item.action === 'task.completed'), 'Reset retains the audit trail');
  } finally { await app.close(); }
});

test('workspace access follows the signed-in staff role, including after administrator and account changes', async () => {
  const app = await fixture();
  try {
    const before = (await app.request()).data;
    for (const workspace of ['laboratory', 'radiology']) {
      assert.equal((await app.request('/staff', 'POST', { id: 'event:DEMO-2048:event-renal-order', patientId: maya, role: workspace, status: 'Specimen received' }, workspace)).status, 403, 'Workspace headers cannot impersonate another profession');
    }
    assert.deepEqual(workspaceContent((await app.request()).data), workspaceContent(before));
    const lab = app.client();
    assert.equal((await lab('/session', 'POST', { userId: 'demo-anneli', password: demoPassword }, 'clinician')).status, 200, 'Account switching ignores a previous workspace');
    assert.equal((await lab()).data.currentUser.role, 'laboratory', 'Workspace bootstrap remains readable before client navigation is ready');
    for (const workspace of ['clinician', 'laboratory']) {
      assert.equal((await lab('/notes', 'POST', noteBody, workspace)).status, 403);
      assert.equal((await lab('/orders', 'POST', orderBody, workspace)).status, 403);
      assert.equal((await lab('/teams', 'POST', { name: 'Lab team', memberIds: ['demo-anneli'] }, workspace)).status, 403);
    }
    assert.equal((await lab('/reset', 'POST', { reason: 'Test reset' }, 'clinician')).status, 403, 'Only administrators reset the demo');
    const profile = { hospitalId: 'central', avatar: null };
    assert.equal((await lab('/profile', 'PUT', profile, 'laboratory')).status, 200);
    assert.equal((await lab('/profile', 'PUT', { ...profile, role: 'doctor' }, 'laboratory')).status, 400, 'A profile cannot grant a different profession');
    assert.equal((await app.request('/admin/users/demo-anneli', 'PUT', { role: 'doctor', admin: false, headOf: null })).status, 200);
    assert.equal((await lab('/notes', 'POST', noteBody, 'laboratory')).status, 403, 'The previous workspace no longer grants access');
    assert.equal((await lab('/notes', 'POST', noteBody, 'clinician')).status, 403, 'A doctor role alone does not grant the default ward');
    assert.equal((await breakGlass(lab, maya)).status, 200);
    assert.equal((await lab('/notes', 'POST', noteBody, 'clinician')).status, 200, 'The assigned profession controls permissions on an accessible chart');
    assert.equal((await app.request('/admin/users/demo-anneli', 'PUT', { role: 'laboratory', admin: false, headOf: null })).status, 200);
    assert.equal((await lab('/profile', 'PUT', profile, 'clinician')).status, 200, 'Profile changes ignore the previous workspace');
    assert.equal((await lab('/notes', 'POST', noteBody, 'clinician')).status, 403);
    assert.equal((await app.request('/reset', 'POST', {})).status, 400, 'A reset needs a reason');
    assert.equal((await app.request('/reset', 'POST', { reason: 'Test reset' }, 'laboratory')).status, 200, 'Administrators reset from any workspace header');

    const physio = app.client();
    await physio('/session', 'POST', { userId: 'demo-katrin', password: demoPassword });
    const referral = (await physio()).data.tasks.find(item => item.kind === 'physiotherapy');
    assert.equal((await physio(`/tasks/${referral.id}/complete`, 'POST', { expectedVersion: 1 })).status, 200);
    const review = before.tasks.find(item => item.assignedTo === 'demo-andres');
    assert.equal((await physio(`/tasks/${review.id}/complete`, 'POST', { expectedVersion: 1 })).status, 403);
    assert.equal((await app.request('/admin/users/demo-katrin', 'PUT', { role: 'nurse', admin: false, headOf: null })).status, 200);
    assert.equal((await physio(`/tasks/${referral.id}/reopen`, 'POST', { expectedVersion: 2 })).status, 403, 'A changed profession cannot acknowledge incompatible work items');
    const radiologist = app.client();
    await radiologist('/session', 'POST', { userId: 'demo-indrek', password: demoPassword });
    assert.equal((await radiologist('/notes', 'POST', { ...noteBody, kind: 'consultation' }, 'clinician')).status, 200);
    assert.equal((await radiologist('/medications', 'POST', { patientId: maya, drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours', indication: 'Pain' }, 'clinician')).status, 403);
    assert.equal((await radiologist('/teams', 'POST', { name: 'Imaging team', memberIds: ['demo-indrek'] }, 'clinician')).status, 403);
    assert.equal((await radiologist('/staff', 'POST', {}, 'laboratory')).status, 403);
  } finally { await app.close(); }
});

test('EHR API persists clinical/nursing notes, revisions and optimistic edit conflicts', async () => {
  const app = await fixture();
  try {
    const clinical = await app.request('/notes', 'POST', noteBody);
    assert.equal(clinical.status, 200);
    const first = latestNote(clinical.data);
    assert.equal(first.version, 1);
    assert.equal(first.kind, 'clinical');
    assert.equal(first.title, 'Clinical note \u00b7 04 Dec 2026');
    assert.equal(first.noteDate, '2026-12-04');
    assert.equal(first.authorId, 'demo-andres');
    assert.equal(first.author, 'Andres Mägi');
    assert.equal(first.canEdit, true);
    const nursing = await app.request('/notes', 'POST', { ...noteBody, patientId: leo, kind: 'nursing' });
    assert.equal(nursing.status, 200);
    assert.equal(nursing.data.records.find(record => record.patient.id === leo).notes.at(-1).kind, 'nursing');
    assert.equal(nursing.data.records.find(record => record.patient.id === leo).notes.at(-1).title, 'Nursing note \u00b7 04 Dec 2026');
    assert.equal(nursing.data.records.find(record => record.patient.id === maya).notes.filter(note => note.editable).length, 1);
    const event = nursing.data.records.find(record => record.patient.id === maya).events.find(event => event.noteId === first.id);
    assert.equal(event.encounterId, 'current');
    assert.equal(event.label, first.title);

    const edited = await app.request('/notes/' + first.id, 'PUT', { body: 'Updated fictional assessment.', expectedVersion: 1 });
    assert.equal(edited.status, 200);
    assert.equal(findNote(edited.data, first.id).version, 2);
    const stale = await app.request('/notes/' + first.id, 'PUT', { body: 'Do not overwrite the saved note.', expectedVersion: 1 });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.code, 'version_conflict');
    assert.equal(stale.data.current.version, 2);
    assert.equal(stale.data.current.body, 'Updated fictional assessment.');

    const history = await app.request(`/patients/${maya}/history`);
    assert.equal(history.status, 200);
    assert.equal(history.data.history.length, 2, 'Rejected edits do not create a revision');
    const revision = history.data.history[0];
    assert.equal(revision.before.body, first.body);
    assert.equal(revision.after.body, 'Updated fictional assessment.');
    assert.equal(revision.userId, 'demo-andres');
    assert.equal(revision.userName, 'Andres Mägi');
    assert.equal(revision.before.authorId, first.authorId);
    assert.equal(revision.after.author, first.author);
    assert.equal(revision.canRevert, true);
    assert.equal(history.data.history[1].canRevert, false, 'Only the latest entity revision is reversible');
    assert.equal((await app.request(`/patients/${leo}/history`)).data.history.length, 1);
    assert.equal((await app.request(`/patients/${maya}/history`, 'GET', undefined, 'laboratory')).data.history[0].canRevert, false);

    await app.restart();
    const reopened = await app.request();
    assert.equal(findNote(reopened.data, first.id).version, 2);
    assert.equal(findNote(reopened.data, first.id).title, first.title);
    assert.equal(reopened.data.currentUser.id, 'demo-andres', 'Session identity survives a server restart');
    assert.equal((await app.request(`/patients/${maya}/history`)).data.history.length, 2);

    const results = await Promise.all([
      app.request('/notes', 'POST', { ...noteBody, body: 'Independent note A' }),
      app.request('/notes', 'POST', { ...noteBody, body: 'Independent note B' }),
    ]);
    assert.ok(results.every(result => result.status === 200));
    const saved = (await app.request()).data.records.find(record => record.patient.id === maya).notes;
    assert.ok(saved.some(note => note.body === 'Independent note A'));
    assert.ok(saved.some(note => note.body === 'Independent note B'));
    const edits = await Promise.all([
      app.request('/notes/' + first.id, 'PUT', { body: 'Concurrent assessment A.', expectedVersion: 2 }),
      app.request('/notes/' + first.id, 'PUT', { body: 'Concurrent assessment B.', expectedVersion: 2 }),
    ]);
    assert.deepEqual(edits.map(result => result.status).sort(), [200, 409]);
    const winner = findNote(edits.find(result => result.status === 200).data, first.id);
    assert.equal(winner.version, 3);
    assert.deepEqual(edits.find(result => result.status === 409).data.current, winner, 'The losing editor receives the canonical saved version for manual merging');
  } finally { await app.close(); }
});

test('note editor aids: today\'s vitals and results, copy forward with review, personal quick phrases', async () => {
  const { todaysVitalsText, todaysResultsText, previousEntry } = await import('../ehr/documents.js');
  const app = await fixture();
  try {
    const record = (await app.request()).data.records.find(item => item.patient.id === maya);
    assert.match(todaysVitalsText(record), /^Observations 06:05: HR 78 · BP 128\/78 .* · NEWS2 0 \(Low\)$/);
    assert.match(todaysResultsText(record), /08:00 ALT 185 U\/L \(H\)\n/);
    const source = previousEntry(record, 'clinical');
    assert.equal((await app.request('/notes', 'POST', { ...noteBody, body: source.body, copiedFrom: source.id })).status, 400, 'Copied text needs the review confirmation');
    const saved = await app.request('/notes', 'POST', { ...noteBody, body: source.body, copiedFrom: source.id, copyReviewed: true });
    assert.deepEqual(latestNote(saved.data).copiedFrom, { id: source.id, time: source.time, author: source.author });
    const phrases = await app.request('/profile/phrases', 'PUT', { phrases: [{ code: 'nad', text: 'No acute distress.' }] });
    assert.deepEqual(phrases.data.currentUser.phrases, [{ code: 'nad', text: 'No acute distress.' }]);
    assert.equal((await app.request('/profile/phrases', 'PUT', { phrases: [{ code: 'nad', text: 'A' }, { code: 'NAD', text: 'B' }] })).status, 400);
  } finally { await app.close(); }
});

test('the workspace omits only a matching staff directory and refreshes it after profile changes', async () => {
  const app = await fixture(), realNow = Date.now;
  try {
    const now = realNow();
    Date.now = () => now; // Keep the minute-bound workspace stable for the cache hit.
    const first = (await app.request()).data;
    assert.ok(first.staffTag && first.demoUsers.length);
    const headers = { 'X-EHR-Staff-Directory': first.staffTag };
    const again = (await app.request('/workspace', 'GET', undefined, 'clinician', headers)).data;
    assert.equal(again.staffTag, first.staffTag);
    assert.equal(again.demoUsers, undefined);
    const compact = (await app.request('/workspace', 'GET', undefined, 'clinician', { ...headers, 'X-EHR-Compact-Directory': '1' })).data;
    assert.ok(compact.restrictedLists.includes('notes'));
    const hidden = compact.records.find(record => record.restricted);
    assert.equal(hidden.notes, undefined);
    assert.deepEqual(expandDirectory(compact).records, first.records, 'Compact delivery preserves visible charts and withholds the same data');
    const other = app.client();
    const switched = (await other('/session', 'POST', { userId: 'demo-siim', password: demoPassword }, 'clinician', headers)).data;
    assert.notEqual(switched.staffTag, first.staffTag);
    assert.equal(switched.demoUsers.length, first.demoUsers.length);
    const changed = (await app.request('/profile/preferences', 'PUT', { showHolidays: false }, 'clinician', headers)).data;
    assert.notEqual(changed.staffTag, first.staffTag);
    assert.equal(changed.demoUsers.find(person => person.id === first.currentUser.id).preferences.showHolidays, false);
    const refreshed = (await other('/workspace', 'GET', undefined, 'clinician', { 'X-EHR-Staff-Directory': switched.staffTag })).data;
    assert.equal(refreshed.demoUsers.find(person => person.id === first.currentUser.id).preferences, undefined);
  } finally { Date.now = realNow; await app.close(); }
});

test('personal sign-in and bed defaults persist without changing the assigned ward or access', async () => {
  const app = await fixture();
  try {
    const nurse = app.client();
    await nurse('/session', 'POST', { userId: 'demo-jaana', password: demoPassword });
    const before = (await nurse()).data;
    const profile = { hospitalId: before.currentUser.hospitalId, avatar: null };
    const defaults = { defaultWardId: '3a', wardMode: 'list', startArea: 'ward' };
    await nurse('/profile/preferences', 'PUT', { showHolidays: false });
    const saved = await nurse('/profile', 'PUT', { ...profile, ...defaults });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.currentUser.wardId, before.currentUser.wardId);
    assert.notEqual(saved.data.currentUser.wardId, defaults.defaultWardId);
    assert.deepEqual(saved.data.wardRecords, before.wardRecords);
    assert.deepEqual(saved.data.currentUser.preferences, { showHolidays: false, ...defaults });
    assert.ok((await app.request('/admin/audit?types=security')).data.entries.some(entry => entry.action === 'profile.defaultsChanged' && entry.userId === 'demo-jaana'));
    for (const bad of [{ wardId: '3a' }, { defaultWardId: '9z' }, { defaultWardId: ['4a'] }, { wardMode: 'all' }, { startArea: 'schedule' }, { startArea: null }]) {
      assert.equal((await nurse('/profile', 'PUT', { ...profile, ...bad })).status, 400, JSON.stringify(bad));
    }
    await nurse('/profile', 'PUT', profile);
    const again = app.client();
    await again('/session', 'POST', { userId: 'demo-jaana', password: demoPassword });
    assert.deepEqual((await again()).data.currentUser.preferences, saved.data.currentUser.preferences);
    const cleared = await again('/profile', 'PUT', { ...profile, defaultWardId: before.currentUser.wardId, startArea: '' });
    assert.deepEqual(cleared.data.currentUser.preferences, { showHolidays: false, wardMode: 'list' });
    const lab = app.client();
    await lab('/session', 'POST', { userId: 'demo-anneli', password: demoPassword });
    assert.equal((await lab('/profile', 'PUT', { ...profile, defaultWardId: '4a' }, 'laboratory')).status, 403);
  } finally { await app.close(); }
});

test('view preferences are kept in the profile: only the keys sent change, bad values are refused', async () => {
  const app = await fixture();
  try {
    await app.request('/profile/preferences', 'PUT', { patientColumns: ['location', 'news'], showHolidays: false });
    const saved = await app.request('/profile/preferences', 'PUT', { favourites: [{ kind: 'patient', id: maya }, { kind: 'view', id: 'reports' }] });
    assert.deepEqual(saved.data.currentUser.preferences, { patientColumns: ['location', 'news'], showHolidays: false, favourites: [{ kind: 'patient', id: maya }, { kind: 'view', id: 'reports' }] });
    const noted = await app.request('/profile/preferences', 'PUT', { favourites: [{ kind: 'patient', id: maya, note: '  Awaiting echo result ' }, { kind: 'view', id: 'reports', note: ' ' }] });
    assert.deepEqual(noted.data.currentUser.preferences.favourites, [{ kind: 'patient', id: maya, note: 'Awaiting echo result' }, { kind: 'view', id: 'reports' }], 'notes are trimmed and a blank note is dropped');
    for (const body of [{ showHolidays: 'no' }, { patientColumns: ['<b>'] }, { favourites: [{ kind: 'order', id: 'x' }] }, { favourites: [{ kind: 'patient', id: maya, note: 'x'.repeat(121) }] }, { favourites: [{ kind: 'patient', id: maya, note: 5 }] }, { colour: 'red' }]) assert.equal((await app.request('/profile/preferences', 'PUT', body)).status, 400, JSON.stringify(body));
    const other = app.client();
    await other('/session', 'POST', { userId: 'demo-jaana', password: demoPassword });
    const seen = (await other()).data.demoUsers.find(person => person.id === saved.data.currentUser.id);
    assert.equal(seen.preferences, undefined, "another user's favourite patients stay private");
  } finally { await app.close(); }
});

test('all documentation types share persistent ownership, revisions and encounter events', async () => {
  const app = await fixture();
  try {
    const saved = [];
    const otherAuthor = app.client();
    await otherAuthor('/session', 'POST', { userId: 'demo-siim', password: demoPassword });
    // Therapy notes (physiotherapy allied health) are written by their own roles only (server-side per-role types).
    for (const type of documentationTypes.filter(type => !Object.values(therapyNoteKinds).includes(type.id))) {
      const body = `${type.label}: fictional assessment.`;
      const response = await app.request('/notes', 'POST', { ...noteBody, kind: type.id, body });
      assert.equal(response.status, 200, type.id);
      const note = latestNote(response.data);
      assert.equal(note.kind, type.id);
      const title = type.id === 'medical-history' ? 'Ward history · Internal medicine' : type.title;
      assert.equal(note.title, `${title} \u00b7 04 Dec 2026`);
      assert.equal(note.authorId, 'demo-andres');
      const event = response.data.records.find(record => record.patient.id === maya).events.find(event => event.noteId === note.id);
      assert.equal(event.noteKind, type.id);
      assert.equal(event.detail, `${type.title} \u00b7 ${note.author}`);
      assert.equal(event.encounterId, 'current');
      const amended = await app.request('/notes/' + note.id, 'PUT', { body: body + ' Revised.', expectedVersion: 1 });
      assert.equal(amended.status, 200);
      const revised = findNote(amended.data, note.id);
      assert.equal(revised.version, 2);
      assert.equal(revised.kind, type.id);
      assert.equal(revised.title, note.title);
      assert.equal(revised.authorId, note.authorId);
      saved.push(revised);
    }
    // Ownership, classification and version checks are shared by every type: checked once, on a non-clinical one.
    const nursing = saved.find(note => note.kind === 'nursing');
    assert.equal((await otherAuthor('/notes/' + nursing.id, 'PUT', { body: 'Another author cannot revise this.', expectedVersion: 2 })).status, 403);
    assert.equal((await app.request('/notes/' + nursing.id, 'PUT', { body: nursing.body, expectedVersion: 2, kind: 'clinical' })).status, 400, 'Revisions cannot reclassify a saved document');
    assert.equal((await app.request('/notes/' + nursing.id, 'PUT', { body: nursing.body, expectedVersion: 1 })).status, 409, 'Optimistic version checks apply');
    for (const kind of ['unknown', '', null, ['clinical']]) {
      assert.equal((await app.request('/notes', 'POST', { ...noteBody, kind })).status, 400);
    }
    const history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.equal(history.length, saved.length * 2, 'Rejected type changes and unauthorized writes create no revisions');
    for (const note of saved) {
      const revisions = history.filter(entry => entry.entityId === note.id);
      assert.equal(revisions.length, 2);
      assert.equal(revisions[0].before.kind, note.kind);
      assert.equal(revisions[0].after.body, note.body);
      assert.equal(revisions[0].after.kind, note.kind);
      assert.equal(revisions[1].after.kind, note.kind);
    }
    await app.restart();
    const reopened = (await app.request()).data;
    for (const note of saved) assert.deepEqual(findNote(reopened, note.id), note, 'Every document type survives a server restart');
    assert.equal(reopened.records.find(record => record.patient.id === leo).notes.some(note => saved.some(savedNote => savedNote.id === note.id)), false, 'Documents stay scoped to the selected patient');
  } finally { await app.close(); }
});

test('EHR API reversals append history, preserve note content and reject stale reversals', async () => {
  const app = await fixture();
  try {
    const first = latestNote((await app.request('/notes', 'POST', noteBody)).data);
    await app.request('/notes/' + first.id, 'PUT', { body: 'Edited assessment.', expectedVersion: 1 });
    let history = (await app.request(`/patients/${maya}/history`)).data.history;
    const edit = history[0], creation = history[1];
    assert.equal((await app.request(`/revisions/${creation.id}/revert`, 'POST', {})).status, 409);
    assert.equal((await app.request(`/revisions/${edit.id}/revert`, 'POST', {}, 'laboratory')).status, 403);
    const reverted = await app.request(`/revisions/${edit.id}/revert`, 'POST', {});
    assert.equal(reverted.status, 200);
    assert.equal(findNote(reverted.data, first.id).body, first.body);
    assert.equal(findNote(reverted.data, first.id).version, 3);
    history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.equal(history[0].reverts, edit.id);
    assert.equal(history[0].before.body, 'Edited assessment.');
    assert.equal(history[0].after.body, first.body);
    assert.equal((await app.request(`/revisions/${edit.id}/revert`, 'POST', {})).status, 409);
    const reapply = await app.request(`/revisions/${history[0].id}/revert`, 'POST', {});
    assert.equal(reapply.status, 200);
    assert.equal(findNote(reapply.data, first.id).body, 'Edited assessment.');
    assert.equal(findNote(reapply.data, first.id).version, 4);

    const second = latestNote((await app.request('/notes', 'POST', { ...noteBody, body: 'Accidental entry' })).data);
    const revision = (await app.request(`/patients/${maya}/history`)).data.history[0];
    const voided = await app.request(`/revisions/${revision.id}/revert`, 'POST', {});
    const note = findNote(voided.data, second.id);
    assert.equal(note.status, 'Voided');
    assert.equal(note.body, second.body);
    assert.equal(note.editable, false);
    assert.equal(voided.data.records.find(record => record.patient.id === maya).events.find(event => event.noteId === note.id).status, 'Cancelled');
    assert.equal((await app.request('/notes/' + note.id, 'PUT', { body: 'Rejected.', expectedVersion: note.version })).status, 409);

    await app.request('/reset', 'POST', { reason: 'Test reset' });
    assert.equal((await app.request()).data.records.flatMap(record => record.notes).filter(note => note.id.startsWith('NOTE-')).length, 0);
    history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.equal(history[0].action, 'workspace.reset');
    assert.ok(history.some(revision => revision.entityId === first.id), 'Reset preserves earlier note revisions');
    assert.ok(history.every(revision => !revision.canRevert), 'Pre-reset revisions remain readable without mutating the new workspace');
    const afterReset = latestNote((await app.request('/notes', 'POST', noteBody)).data);
    assert.notEqual(afterReset.id, first.id, 'Reset never reuses historical note IDs');
  } finally { await app.close(); }
});

test('demo sessions fix note authorship and restrict revisions to the author', async () => {
  const app = await fixture();
  try {
    const initial = await app.request('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
    const { roles, baseRoles, permissions, grants, revokes, idleMinutes, roleIdle, studyIds, fieldAccess, documentAccess, ...account } = initial.data.currentUser;
    assert.deepEqual(account, { id: 'demo-andres', name: 'Andres Mägi', role: 'doctor', hospitalId: 'central', wardId: '4b', avatar: null, hasPassword: false, admin: true, headOf: null, wardAccess: true, wardAssigned: true, edBedManager: false });
    assert.deepEqual([roles, baseRoles, grants, revokes, idleMinutes, roleIdle], [['doctor'], ['doctor'], [], [], null, null], 'Roles and rights are resolved on the server');
    assert.ok(Object.values(fieldAccess).every(level => level === 'write') && Object.values(documentAccess).every(level => level === 'write'));
    assert.ok(permissions.includes('prescribe') && !permissions.includes('readLogs'));
    assert.equal(initial.data.demoUsers.length, staff.length);
    assert.match(initial.cookie, /^ehr_session=[a-f0-9]{64};/);
    assert.match(initial.cookie, /HttpOnly/);
    assert.match(initial.cookie, /SameSite=Strict/);
    const first = latestNote((await app.request('/notes', 'POST', noteBody, 'clinician', { 'X-Demo-User': 'demo-siim', 'X-Demo-Author': 'Siim Pärn' })).data);
    assert.equal(first.authorId, 'demo-andres', 'Identity headers cannot replace the server session');
    for (const extra of [{ author: 'Siim Pärn' }, { authorId: 'demo-siim' }, { title: 'Client title' }]) {
      assert.equal((await app.request('/notes', 'POST', { ...noteBody, ...extra })).status, 400);
      assert.equal((await app.request('/notes/' + first.id, 'PUT', { body: 'Forged change.', expectedVersion: 1, ...extra })).status, 400);
    }
    assert.equal((await app.request('/notes', 'POST', noteBody, 'clinician', { Cookie: '' })).status, 401);
    assert.equal((await app.request('/notes', 'POST', noteBody, 'clinician', { Cookie: `ehr_session=${'0'.repeat(64)}` })).status, 401);
    const sam = app.client();
    const previousCookie = (await sam('/session', 'POST', { userId: 'demo-andres', password: demoPassword })).cookie.split(';')[0];
    const switched = await sam('/session', 'POST', { userId: 'demo-siim', password: demoPassword });
    assert.equal(switched.status, 200);
    assert.equal(switched.data.currentUser.name, 'Siim Pärn');
    assert.notEqual(switched.cookie.split(';')[0], previousCookie, 'Changing accounts rotates the session token');
    assert.equal((await app.request('/notes', 'POST', noteBody, 'clinician', { Cookie: previousCookie })).status, 401, 'The rotated token cannot authorize writes');
    assert.equal(findNote(switched.data, first.id).canEdit, false);
    for (const expectedVersion of [1, 999]) assert.equal((await sam('/notes/' + first.id, 'PUT', { body: 'Someone else edited this.', expectedVersion })).status, 403, 'Ownership is checked before version conflicts');
    let history = (await sam(`/patients/${maya}/history`)).data.history;
    assert.equal(history[0].canRevert, false);
    assert.equal((await sam(`/revisions/${history[0].id}/revert`, 'POST', {})).status, 403);
    const samNote = latestNote((await sam('/notes', 'POST', { ...noteBody, body: 'A separate entry by another author.' })).data);
    assert.equal(samNote.authorId, 'demo-siim');
    assert.equal(samNote.author, 'Siim Pärn');
    assert.equal(samNote.canEdit, true);
    assert.equal(findNote((await app.request()).data, samNote.id).canEdit, false);
    assert.equal((await sam('/session', 'POST', { userId: 'unknown-user', password: demoPassword })).status, 401, 'An unknown user name gets the same answer as a wrong password');
    assert.equal((await sam()).data.currentUser.id, 'demo-siim');
    await app.restart();
    assert.equal((await sam()).data.currentUser.id, 'demo-siim', 'The chosen account survives a server restart');
    assert.equal((await app.request('/notes/' + first.id, 'PUT', { body: 'Author revision.', expectedVersion: 1 })).status, 200);
    history = (await sam(`/patients/${maya}/history`)).data.history;
    assert.equal(history[0].userId, 'demo-andres');
    assert.equal(history[0].before.authorId, 'demo-andres');
    assert.equal(history[0].after.author, first.author);
    assert.equal(history.find(entry => entry.entityId === samNote.id).userName, 'Siim Pärn');
    assert.equal(history[0].canRevert, false);
    assert.equal((await sam(`/revisions/${history[0].id}/revert`, 'POST', {})).status, 403);
    const ownHistory = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.equal(ownHistory[0].canRevert, true);
    assert.equal((await app.request(`/revisions/${ownHistory[0].id}/revert`, 'POST', {})).status, 200);
    // A note saved under the wrong patient moves with its author and time; the wrong chart keeps a text-free placeholder.
    assert.equal((await sam(`/notes/${first.id}/move`, 'POST', { patientId: leo, encounterId: 'current', reason: 'Wrong patient' })).status, 403, 'Only the author or an administrator moves a note');
    assert.equal((await sam(`/notes/${samNote.id}/move`, 'POST', { patientId: maya, encounterId: 'current', reason: 'Wrong patient' })).status, 400);
    const samAddendum = (await sam(`/notes/${samNote.id}/addendum`, 'POST', { body: 'Addendum that moves along.' })).data.records.flatMap(record => record.notes).find(note => note.addendumTo === samNote.id);
    assert.equal((await sam(`/notes/${samAddendum.id}/move`, 'POST', { patientId: leo, encounterId: 'current', reason: 'Wrong patient' })).status, 400, 'An addendum moves only with its note');
    const moved = await sam(`/notes/${samNote.id}/move`, 'POST', { patientId: leo, encounterId: 'current', reason: 'Wrong patient' });
    assert.equal(moved.status, 200);
    const movedNote = findNote(moved.data, samNote.id), placeholder = findNote(moved.data, `${samNote.id}-E`);
    assert.deepEqual([movedNote.patientId, movedNote.author, movedNote.time, movedNote.body], [leo, 'Siim Pärn', samNote.time, samNote.body]);
    assert.deepEqual([placeholder.patientId, placeholder.status, placeholder.body], [maya, 'Voided', '']);
    assert.deepEqual([findNote(moved.data, samAddendum.id).patientId, findNote(moved.data, `${samAddendum.id}-E`).addendumTo], [leo, `${samNote.id}-E`], 'Addenda move with their note');
    // A colleague's addendum is a separate dated entry linked to the signed note, which stays unchanged.
    const addendum = await sam(`/notes/${first.id}/addendum`, 'POST', { body: 'Seen on the evening round; agree.' });
    const added = addendum.data.records.flatMap(record => record.notes).find(note => note.addendumTo === first.id);
    assert.deepEqual([added.patientId, added.author, added.body, findNote(addendum.data, first.id).version], [maya, 'Siim Pärn', 'Seen on the evening round; agree.', 3], 'The signed note keeps its version');
    assert.equal((await sam(`/notes/${added.id}/addendum`, 'POST', { body: 'Nested.' })).status, 400);
    for (const patientId of [maya, leo]) assert.ok((await sam(`/patients/${patientId}/history`)).data.history.some(entry => entry.action === 'note.moved' && entry.entityId === samNote.id));
    const jamie =await sam('/session', 'POST', { userId: 'demo-jaana', password: demoPassword });
    assert.equal(jamie.data.currentUser.name, 'Jaana Ilves');
    const nursing = (await sam('/notes', 'POST', { ...noteBody, kind: 'nursing', body: 'Nursing review.' })).data.records.flatMap(record => record.notes).find(note => note.body === 'Nursing review.');
    assert.equal(nursing.authorId, 'demo-jaana');
    assert.equal(nursing.author, 'Jaana Ilves');
  } finally { await app.close(); }
});

test('a legacy specialist profile ward does not become an assigned ward permission', async () => {
  const app = await fixture();
  try {
    const db = new PostgresDatabase(app.databasePath);
    db.prepare('INSERT INTO profiles(user_id,data) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data').run('demo-indrek', JSON.stringify({ wardId: '4b' }));
    db.close();
    const request = app.client();
    const signedIn = await request('/session', 'POST', { userId: 'demo-indrek', password: demoPassword });
    assert.equal(signedIn.status, 200);
    // the assigned Radiology unit wins over the legacy profile ward, which grants nothing on 4B.
    assert.equal(signedIn.data.currentUser.wardId, 'radiology-unit');
    assert.ok(signedIn.data.wardRecords.every(record => record.patient.name === 'Occupied'));
  } finally { await app.close(); }
});

test('profiles save hospital, photo and a password checked on sign-in, while staff access and ward are assigned', async () => {
  const app = await fixture();
  try {
    const profile = { hospitalId: 'lakeside', avatar: 'data:image/png;base64,iVBORw0KGgo=' };
    for (const bad of [{ role: 'admin' }, { hospitalId: 'nowhere' }, { wardId: '3a' }, { avatar: 'data:image/svg+xml;base64,PHN2Zz4=' }, { avatar: 'javascript:alert(1)' }, { newPassword: 'short' }, { passwordHash: 'x' }]) {
      assert.equal((await app.request('/profile', 'PUT', { ...profile, ...bad })).status, 400, JSON.stringify(bad));
    }
    const saved = await app.request('/profile', 'PUT', { ...profile, newPassword: 'correct horse' });
    assert.equal(saved.status, 200);
    const { roles, baseRoles, permissions, grants, revokes, idleMinutes, roleIdle, studyIds, fieldAccess, documentAccess, ...account } = saved.data.currentUser;
    assert.deepEqual(account, { id: 'demo-andres', name: 'Andres Mägi', role: 'doctor', admin: true, headOf: null, wardId: '4b', ...profile, hasPassword: true, wardAccess: true, wardAssigned: true, edBedManager: false });
    assert.ok(!JSON.stringify(saved.data).includes('passwordHash'), 'The password hash never leaves the server');
    assert.equal(saved.data.demoUsers.find(user => user.id === 'demo-andres').role, 'doctor');
    assert.equal((await app.request('/profile', 'PUT', { ...profile, newPassword: 'another secret', currentPassword: 'wrong guess' })).status, 403);
    for (const currentPassword of [undefined, '']) assert.equal((await app.request('/profile', 'PUT', { ...profile, newPassword: 'another secret', currentPassword })).status, 403, 'Changing a password needs the current one');
    const other = app.client();
    assert.equal((await other('/session', 'POST', { userId: 'demo-andres', password: demoPassword })).status, 401, 'A protected account needs its password');
    assert.equal((await other('/session', 'POST', { userId: 'demo-andres', password: 'wrong guess' })).status, 401);
    assert.equal((await other('/session', 'POST', { userId: 'demo-andres', password: 'correct horse' })).data.currentUser.role, 'doctor');
    assert.equal((await other('/session', 'POST', { userId: 'demo-siim', password: demoPassword })).status, 200, 'Accounts without a password still switch freely');
    assert.equal((await app.request('/reset', 'POST', { reason: 'Test reset' })).data.currentUser.hasPassword, true, 'Reset demo keeps profiles');
  } finally { await app.close(); }
});

test('medical students can order labs on accessible charts without gaining imaging or prescribing rights', async () => {
  const app = await fixture();
  try {
    const student = app.client();
    const login = await student('/session', 'POST', { userId: 'demo-kai', password: demoPassword });
    assert.equal(login.status, 200);
    assert.ok(!login.data.currentUser.permissions.includes('prescribe'));
    assert.equal((await student('/orders', 'POST', { ...orderBody, patientId: 'DEMO-2062' })).status, 403);
    assert.equal((await student('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', modality: 'xr', region: 'chest' })).status, 403);
    const result = await student('/orders', 'POST', orderBody);
    assert.equal(result.status, 200, result.data.error);
    const order = result.data.orders.at(-1);
    assert.equal(order.patientId, maya);
    assert.equal(order.requesterId, 'demo-kai');
    assert.equal(order.requesterRole, 'student');
  } finally { await app.close(); }
});

test('lab orders accept any set of catalog tests and favourites are saved per account', async () => {
  const app = await fixture();
  try {
    const single = await app.request('/orders', 'POST', { patientId: maya, testIds: ['crp', 'inr'], timing: 'now', priority: 'routine' });
    assert.equal(single.status, 200);
    const order = single.data.orders.at(-1);
    assert.deepEqual(order.testIds, ['crp', 'inr']);
    assert.equal(order.specimen, 'Blood · serum · citrate', 'Each tube the tests need is listed');
    assert.equal((await app.request('/orders', 'POST', { patientId: maya, testIds: ['inr', 'aptt'], timing: 'now', priority: 'routine' })).status, 409, 'A test already ordered for that time is not repeated');
    assert.equal((await app.request('/orders', 'POST', { patientId: maya, panelId: 'liver', timing: 'now', priority: 'routine' })).status, 200, 'Panel orders still work');
    const later = await app.request('/orders', 'POST', { patientId: maya, testIds: ['potassium'], timing: 'scheduled', scheduledAt: '2026-12-06T06:00:00+02:00', priority: 'routine' });
    assert.equal(later.data.orders.at(-1).scheduledAt, '2026-12-06T04:00:00.000Z', 'A chosen collection time is stored');
    assert.equal((await app.request('/orders', 'POST', { patientId: maya, testIds: ['potassium'], timing: 'scheduled', scheduledAt: '2026-12-01T06:00:00+02:00', priority: 'routine' })).status, 400, 'Past collection times are refused');
    const before = (await app.request()).data.orders.length;
    const repeating = await app.request('/orders', 'POST', { patientId: maya, testIds: ['hb'], timing: 'tomorrow', priority: 'routine', repeat: { every: 24, count: 3 } });
    assert.equal(repeating.status, 200);
    const created = repeating.data.orders.slice(before);
    assert.deepEqual(created.map(item => [item.seriesId, item.seriesIndex, item.repeat.count]), [[created[0].id, 1, 3], [created[0].id, 2, 3], [created[0].id, 3, 3]], 'A repeat saves one linked order per collection');
    assert.equal((await app.request('/orders', 'POST', { patientId: maya, testIds: ['hb', 'mcv'], timing: 'tomorrow', priority: 'routine', repeat: { every: 24, count: 2 } })).status, 409);
    assert.equal((await app.request()).data.orders.length, before + 3, 'A repeat with a clash saves nothing');
    const edited = await app.request(`/orders/${created[1].id}`, 'PUT', { patientId: maya, testIds: ['hb', 'plt'], timing: 'scheduled', scheduledAt: '2026-12-06T10:00:00+02:00', priority: 'urgent', expectedVersion: 1 });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.orders.find(item => item.id === created[1].id).seriesIndex, 2, 'An edited collection stays in its series');
    assert.equal((await app.request(`/orders/${created[2].id}`, 'PUT', { patientId: maya, testIds: ['hb'], timing: 'tomorrow', priority: 'routine', repeat: { every: 24, count: 2 } })).status, 400, 'Editing one collection cannot add a repeat');
    // Cancel remaining: a collection already taken stays; the rest are cancelled, each reversibly.
    const daily = (await app.request('/orders', 'POST', { patientId: maya, testIds: ['crp'], timing: 'tomorrow', priority: 'routine', repeat: { every: 24, count: 3 } })).data.orders.slice(-3);
    assert.equal((await app.request('/staff', 'POST', { id: `order:${maya}:${daily[0].id}`, patientId: maya, role: 'laboratory', status: 'Collected' })).status, 200);
    assert.equal((await app.request(`/orders/${order.id}/cancel-remaining`, 'POST', {})).status, 400, 'A single order has no series');
    const cancelledSeries = await app.request(`/orders/${daily[1].id}/cancel-remaining`, 'POST', {});
    assert.equal(cancelledSeries.status, 200);
    assert.deepEqual(daily.map(item => cancelledSeries.data.orders.find(saved => saved.id === item.id).status), ['ordered', 'cancelled', 'cancelled']);
    assert.equal((await app.request(`/orders/${daily[0].id}/cancel-remaining`, 'POST', {})).status, 409, 'Nothing left to cancel');
    const revision = (await app.request(`/patients/${maya}/history`)).data.history.find(entry => entry.entityId === daily[2].id && entry.action === 'order.cancelled');
    assert.equal((await app.request(`/revisions/${revision.id}/revert`, 'POST', {})).status, 200, 'Each cancellation can be reversed on its own');
    for (const testIds of [[], ['invented'], 'crp']) assert.equal((await app.request('/orders', 'POST', { patientId: maya, testIds, timing: 'now', priority: 'routine' })).status, 400, JSON.stringify(testIds));
    const favorite = { id: 'fav-1', name: 'Morning bloods', testIds: ['sodium', 'hb', 'crp'] };
    for (const bad of [[{ ...favorite, testIds: ['invented'] }], [{ ...favorite, name: '' }], [favorite, { ...favorite, id: 'fav-2' }], [{ ...favorite, extra: 1 }]]) {
      assert.equal((await app.request('/profile/lab-favorites', 'PUT', { favorites: bad })).status, 400, JSON.stringify(bad));
    }
    const { bloodCountPanels } = await import('../ehr/model.js');
    const saved = await app.request('/profile/lab-favorites', 'PUT', { favorites: [favorite] });
    assert.deepEqual(saved.data.currentUser.labFavorites, [{ ...favorite, testIds: [...bloodCountPanels[0].testIds, 'sodium', 'crp'] }], 'Tests are kept in catalog order');
    const profile = { hospitalId: saved.data.currentUser.hospitalId, avatar: null };
    assert.equal((await app.request('/profile', 'PUT', profile)).data.currentUser.labFavorites.length, 1, 'Saving other profile settings keeps favourites');
    assert.equal((await app.request('/reset', 'POST', { reason: 'Test reset' })).data.currentUser.labFavorites.length, 1, 'Reset demo keeps favourites');
    const other = app.client();
    assert.equal((await other('/session', 'POST', { userId: 'demo-siim', password: demoPassword })).data.currentUser.labFavorites, undefined, 'Favourites belong to one account');
  } finally { await app.close(); }
});

test('patient contact details are validated, saved with history, reversible and cleared by reset', async () => {
  const app = await fixture();
  try {
    const route = `/patients/${maya}/details/contact`;
    const contact = { address: 'Uus tn 1, 10111 Tallinn', phone: '+000 5550 0999', email: 'maya@example.com', nextOfKin: { name: 'Ann Bennett', relation: 'Sibling', phone: '' } };
    for (const bad of [{ phone: 'call me' }, { email: 'not-an-email' }, { nextOfKin: { ...contact.nextOfKin, relation: 'Neighbour' } }, { nextOfKin: { ...contact.nextOfKin, name: '' } }, { address: 'x'.repeat(161) }, { personalCode: '1' }]) {
      assert.equal((await app.request(route, 'PUT', { value: { ...contact, ...bad } })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await app.request(route, 'PUT', contact)).status, 400, 'The value is wrapped');
    assert.equal((await app.request(route, 'PUT', { value: contact }, 'laboratory')).status, 403);
    for (const immutable of ['name', 'personalCode', 'dob', 'sex', 'age', 'id']) {
      assert.equal((await app.request(`/patients/${maya}/details/${immutable}`, 'PUT', { value: 'x' })).status, 404, immutable + ' is not editable');
    }
    const saved = await app.request(route, 'PUT', { value: contact });
    assert.equal(saved.status, 200);
    const patientOf = data => data.records.find(record => record.patient.id === maya).patient;
    assert.deepEqual(patientOf(saved.data).contact, { ...contact, nextOfKin: { ...contact.nextOfKin, phone: null } });
    assert.equal(patientOf(saved.data).personalCode, '99000002048');
    assert.equal((await app.request(route, 'PUT', { value: { ...contact, nextOfKin: { ...contact.nextOfKin, phone: null } } })).status, 400, 'An unchanged value saves nothing');
    let history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.deepEqual([history[0].entityId, history[0].before.address], [`${maya}-contact`, 'Näidise tn 12-4, 10115 Tallinn']);
    const cleared = await app.request(route, 'PUT', { value: { address: '', phone: '', email: '', nextOfKin: null } });
    assert.deepEqual(patientOf(cleared.data).contact, { address: null, phone: null, email: null, nextOfKin: null });
    history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.deepEqual(history.map(item => item.canRevert), [true, false], 'Only the latest contact revision can be reversed');
    const reverted = await app.request(`/revisions/${history[0].id}/revert`, 'POST', {});
    assert.equal(reverted.status, 200);
    assert.deepEqual(patientOf(reverted.data).contact, { ...contact, nextOfKin: { ...contact.nextOfKin, phone: null } }, 'Reversal restores the earlier contact details');
    history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.deepEqual([history[0].action, history[0].reverts], ['contact.reverted', history[1].id]);
    assert.equal(patientOf((await app.request('/reset', 'POST', { reason: 'Test reset' })).data).contact.address, 'Näidise tn 12-4, 10115 Tallinn', 'Reset restores the source contact details');
  } finally { await app.close(); }
});

test('allergies and conditions are validated, drive prescribing checks and can be reversed', async () => {
  const app = await fixture();
  try {
    const route = field => `/patients/${leo}/details/${field}`;
    const patientOf = data => data.records.find(record => record.patient.id === leo).patient;
    const amoxicillin = { patientId: leo, drugId: 'amoxicillin', route: 'Oral', dose: '500 mg', frequency: 'Every 8 hours', indication: 'Infection' };
    const source = patientOf((await app.request()).data);
    for (const bad of ['Penicillin', ['Latex', 'latex'], [''], ['x'.repeat(121)], Array(31).fill(0).map((_, index) => `A${index}`), ['No known drug allergies']]) {
      assert.equal((await app.request(route('allergies'), 'PUT', { value: bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await app.request(route('conditions'), 'PUT', { value: ['No active conditions recorded'] })).status, 400);
    assert.equal((await app.request(route('allergies'), 'PUT', { value: [] })).status, 400, 'An empty list equal to “No known drug allergies” saves nothing');
    assert.equal((await app.request(route('allergies'), 'PUT', { value: ['Amoxicillin · hives'] }, 'laboratory')).status, 403);
    assert.equal((await app.request('/medications', 'POST', amoxicillin)).status, 200, 'Before the edit Leo has no recorded allergy');
    const saved = await app.request(route('allergies'), 'PUT', { value: ['Amoksitsilliin · nõgestõbi'] });
    assert.deepEqual(patientOf(saved.data).allergies, ['Amoksitsilliin · nõgestõbi']);
    const blocked = await app.request('/medications', 'POST', { ...amoxicillin, drugId: 'co-amoxiclav', dose: '625 mg' });
    assert.deepEqual([blocked.status, blocked.data.code], [409, 'allergy'], 'An edited Estonian allergy entry blocks the whole penicillin class');
    const conditions = await app.request(route('conditions'), 'PUT', { value: [] });
    assert.deepEqual(patientOf(conditions.data).conditions, ['No active conditions recorded'], 'An empty list records the explicit statement');
    const history = (await app.request(`/patients/${leo}/history`)).data.history;
    const allergyRevision = history.find(item => item.action === 'allergies.updated');
    assert.deepEqual([history[0].action, allergyRevision.before, allergyRevision.after, allergyRevision.canRevert], ['conditions.updated', ['No known drug allergies'], ['Amoksitsilliin · nõgestõbi'], true], 'Each list has its own latest revision');
    const reverted = await app.request(`/revisions/${allergyRevision.id}/revert`, 'POST', {});
    assert.equal(reverted.status, 200);
    assert.deepEqual(patientOf(reverted.data).allergies, ['No known drug allergies']);
    assert.equal((await app.request('/medications', 'POST', { ...amoxicillin, drugId: 'co-amoxiclav', dose: '625 mg', supportOverride: 'Replacing amoxicillin after review of duplicate ingredient' })).status, 200, 'Reversal also lifts the prescribing stop');
    assert.equal((await app.request(`/revisions/${allergyRevision.id}/revert`, 'POST', {})).status, 409, 'A revision cannot be reversed twice');
    const reset = await app.request('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual([patientOf(reset.data).allergies, patientOf(reset.data).conditions], [source.allergies, source.conditions], 'Reset restores the source lists');
  } finally { await app.close(); }
});

test('blood type and weight are validated; weight changes new prescribing but not running infusions', async () => {
  const app = await fixture();
  try {
    const route = field => `/patients/${maya}/details/${field}`;
    const patientOf = data => data.records.find(record => record.patient.id === maya).patient;
    for (const bad of ['AB', 'o+', '', null]) assert.equal((await app.request(route('bloodType'), 'PUT', { value: bad })).status, 400, String(bad));
    assert.equal(patientOf((await app.request(route('bloodType'), 'PUT', { value: 'AB-' })).data).bloodType, 'AB-');
    for (const bad of ['72', 0, 0.4, 401, 72.25, Number.NaN, null]) assert.equal((await app.request(route('weightKg'), 'PUT', { value: bad })).status, 400, String(bad));
    const nor = { patientId: maya, drugId: 'noradrenaline', route: 'IV', dose: '4 mg in 50 mL', frequency: 'Continuous', indication: 'Septic shock', infusion: { rate: 0.1, min: 0.02, max: 0.5, target: 'MAP ≥ 65 mmHg' } };
    const prescribed = await app.request('/medications', 'POST', nor);
    assert.equal(prescribed.status, 200);
    const infusion = prescribed.data.records.find(record => record.patient.id === maya).medications.at(-1).infusion;
    assert.equal(infusion.weightKg, 72, 'The prescription keeps its dosing weight');
    const heavier = await app.request(route('weightKg'), 'PUT', { value: 80.5 });
    assert.equal(patientOf(heavier.data).weightKg, 80.5);
    assert.equal(heavier.data.records.find(record => record.patient.id === maya).medications.at(-1).infusion.weightKg, 72, 'A weight edit leaves running prescriptions unchanged');
    await breakGlass(app.request, 'DEMO-2062');
    const paracetamol = { patientId: 'DEMO-2062', drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours as needed', indication: 'Pain' };
    assert.equal((await app.request('/medications', 'POST', paracetamol)).data.code, 'dose', 'The 47 kg limit applies before the edit');
    await app.request('/patients/DEMO-2062/details/weightKg', 'PUT', { value: 70 });
    assert.equal((await app.request('/medications', 'POST', paracetamol)).status, 200, 'New prescriptions use the edited weight');
    const history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.deepEqual(history.slice(0, 2).map(item => [item.action, item.before, item.after]), [['weightKg.updated', 72, 80.5], ['medication.prescribed', null, history[1].after]]);
    assert.equal(patientOf((await app.request(`/revisions/${history[0].id}/revert`, 'POST', {})).data).weightKg, 72);
  } finally { await app.close(); }
});

test('correction restores the original bed only while the matching cleaning decision is current', async t => {
  const app = await fixture();
  t.after(() => app.close());
  const move = () => app.request(`/patients/${maya}/details/location`, 'PUT', {
    value: { setting: 'Inpatient', ward: 'Ward 4A', bed: '22' },
  });
  const revision = async () => (await app.request(`/patients/${maya}/history`)).data.history.find(row => row.action === 'location.updated');
  const correct = id => app.request(`/revisions/${id}/revert`, 'POST', {});
  assert.equal((await move()).status, 200);
  const first = await revision();
  assert.equal(first.canRevert, true);
  const restored = await correct(first.id);
  assert.equal(restored.status, 200, restored.data.error);
  assert.equal(restored.data.records.find(row => row.patient.id === maya).patient.location.bed, '12');
  assert.notEqual(restored.data.bedStatuses['4b-12'], 'Cleaning');
  assert.equal((await move()).status, 200);
  const second = await revision();
  for (const status of ['Available', 'Cleaning']) {
    assert.equal((await app.request('/beds/4b-12', 'PUT', { status })).status, 200);
  }
  assert.equal((await revision()).canRevert, false);
  assert.equal((await correct(second.id)).status, 409);
  const current = (await app.request('/workspace')).data;
  assert.equal(current.bedStatuses['4b-12'], 'Cleaning');
  assert.equal(current.records.find(row => row.patient.id === maya).patient.location.bed, '22');
});

test('location changes move patients to free beds or rooms, never across settings, and reverse safely', async () => {
  const app = await fixture();
  try {
    const move = (patientId, value) => app.request(`/patients/${patientId}/details/location`, 'PUT', { value });
    const locationOf = (data, patientId) => data.records.find(record => record.patient.id === patientId).patient.location;
    const inpatient = (ward, bed) => ({ setting: 'Inpatient', ward, bed });
    assert.equal((await move(maya, { setting: 'Outpatient', clinic: 'Internal medicine', room: 'Consultation 1' })).status, 400, 'Discharge is not a location edit');
    assert.equal((await move(maya, inpatient('Ward 9Z', '1'))).status, 400);
    assert.equal((await move(maya, inpatient('Ward 4B', '99'))).status, 400);
    assert.equal((await move(maya, { ...inpatient('Ward 4B', '11'), clinic: 'x' })).status, 400);
    assert.equal((await move(maya, inpatient('Ward 4B', '14'))).status, 409, "Leo's bed is occupied");
    for (const bed of ['13', '15', '16']) assert.equal((await move(maya, inpatient('Ward 4B', bed))).status, 409, `Bed ${bed} is cleaning, reserved or closed`);
    assert.equal((await move(maya, inpatient('Ward 4B', '12'))).status, 400, 'Staying in the same bed is no change');
    const moved = await move(maya, inpatient('Ward 4A', '22'));
    assert.equal(moved.status, 200);
    assert.deepEqual(locationOf(moved.data, maya), inpatient('Ward 4A', '22'));
    const { getWardBeds } = await import('../ehr/wards.js');
    assert.equal(getWardBeds('4a', moved.data.records).find(bed => bed.label === 'Bed 22').patient.id, maya, 'The ward map shows the move');
    assert.equal(getWardBeds('4b', moved.data.records, moved.data.bedStatuses).find(bed => bed.label === 'Bed 12').status, 'Cleaning');
    assert.equal((await move(leo, inpatient('Ward 4B', '12'))).status, 409, 'Wait for cleaning before reusing a bed');
    assert.equal((await app.request('/beds/4b-12', 'PUT', { status: 'Available' })).status, 200);
    const leoMoved = await move(leo, inpatient('Ward 4B', '12'));
    assert.equal(leoMoved.status, 200, 'Another patient can take the freed bed');
    const mayaRevision = (await app.request(`/patients/${maya}/history`)).data.history.find(item => item.action === 'location.updated');
    assert.equal(mayaRevision.canRevert, false, 'Moving back is blocked while the old bed is occupied');
    assert.equal((await app.request(`/revisions/${mayaRevision.id}/revert`, 'POST', {})).status, 409);
    assert.equal((await app.request('/beds/4b-14', 'PUT', { status: 'Available' })).status, 200);
    const leoRevision = (await app.request(`/patients/${leo}/history`)).data.history[0];
    assert.equal((await app.request(`/revisions/${leoRevision.id}/revert`, 'POST', {})).status, 200);
    const back = await app.request(`/revisions/${mayaRevision.id}/revert`, 'POST', {});
    assert.equal(back.status, 200, 'Once the bed is free again, the move can be reversed');
    assert.deepEqual(locationOf(back.data, maya), inpatient('Ward 4B', '12'));
    const nora = 'DEMO-2062';
    await breakGlass(app.request, nora);
    assert.equal((await move(nora, { setting: 'Outpatient', clinic: 'Internal medicine', room: 'Consultation 9' })).status, 400);
    assert.equal((await move(nora, inpatient('Ward 4B', '11'))).status, 400, 'Admission is not a location edit');
    assert.deepEqual(locationOf((await move(nora, { setting: 'Outpatient', clinic: 'Internal medicine', room: 'Consultation 3' })).data, nora), { setting: 'Outpatient', clinic: 'Internal medicine', room: 'Consultation 3' });
    await move(maya, inpatient('Ward 3A', '1'));
    const reset = await app.request('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual([locationOf(reset.data, maya), locationOf(reset.data, nora).room], [inpatient('Ward 4B', '12'), 'Consultation 2'], 'Reset restores the source locations');
  } finally { await app.close(); }
});

test('no organisation default leaves unassigned accounts without a ward and preserves assigned wards', async () => {
  const app = await fixture();
  try {
    const admin = app.request, resident = app.client();
    await resident('/session', 'POST', { userId: 'demo-rasmus', password: demoPassword });
    const wards = async () => {
      const { data } = await admin('/workspace');
      return [data.settings.defaultWardId, (await resident('/workspace')).data.currentUser.wardId, data.demoUsers.find(user => user.id === 'demo-assistant').wardId];
    };
    const set = value => admin('/admin/settings/defaultWardId', 'PUT', { value });
    assert.deepEqual(await wards(), ['', null, '4b']);
    assert.equal((await set('3a')).status, 200);
    assert.deepEqual(await wards(), ['3a', '3a', '4b']);
    assert.equal((await set('')).status, 200);
    assert.deepEqual(await wards(), ['', null, '4b']);
    for (const invalid of [null, [], false, 'unknown']) assert.equal((await set(invalid)).status, 400);
  } finally { await app.close(); }
});

test('administrators change organisation settings, staff access and passwords; department heads and administrators manage free beds', async () => {
  const app = await fixture();
  try {
    const settings = { defaultLanguage: 'et', defaultHospitalId: 'lakeside', defaultWardId: '3a', sessionDays: 2 };
    const setting = (key, value, client = app.request) => client(`/admin/settings/${key}`, 'PUT', { value });
    for (const [key, value] of [['defaultLanguage', 'fr'], ['defaultHospitalId', 'nowhere'], ['defaultWardId', '9z'], ['sessionDays', 0], ['sessionDays', 31], ['sessionDays', 1.5], ['sessionDays', '2']]) {
      assert.equal((await setting(key, value)).status, 400, `${key}: ${value}`);
    }
    assert.equal((await app.request('/admin/settings/sessionDays', 'PUT', { value: 2, extra: true })).status, 400);
    assert.equal((await setting('theme', 'dark')).status, 404);
    assert.equal((await setting('sessionDays', 1)).status, 400, 'The default value is no change');
    let saved;
    for (const [key, value] of Object.entries(settings)) saved = await setting(key, value);
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.data.settings, { ...defaultSettings, ...settings });
    const jamie = app.client();
    const signedIn = await jamie('/session', 'POST', { userId: 'demo-jaana', password: demoPassword });
    assert.match(signedIn.cookie, /Max-Age=172800;/, 'The session length setting applies to new sign-ins');
    assert.deepEqual([signedIn.data.currentUser.hospitalId, signedIn.data.currentUser.wardId], ['lakeside', '3a'], 'Defaults apply to accounts without their own choice');
    assert.equal((await setting('sessionDays', 3, jamie)).status, 403);
    assert.equal((await jamie('/admin/users/demo-jaana', 'PUT', { role: 'doctor', admin: true, headOf: null })).status, 403, 'Staff cannot raise their own access');
    assert.equal((await jamie('/admin/audit')).status, 403);

    for (const bad of [{ role: 'surgeon' }, { admin: 'yes' }, { headOf: 'cardiology' }, { headOf: undefined }, { wardId: '9z' }, { password: 'x' }]) {
      assert.equal((await app.request('/admin/users/demo-jaana', 'PUT', { role: 'nurse', admin: false, headOf: null, ...bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await app.request('/admin/users/nobody', 'PUT', { role: 'nurse', admin: false, headOf: null })).status, 404);
    assert.equal((await app.request('/admin/users/demo-andres', 'PUT', { role: 'doctor', admin: false, headOf: null })).status, 409, 'The last administrator keeps access');
    const promoted = await app.request('/admin/users/demo-jaana', 'PUT', { role: 'nurse', admin: false, headOf: 'surgery' });
    assert.equal(promoted.status, 200);
    assert.equal(promoted.data.demoUsers.find(user => user.id === 'demo-jaana').headOf, 'surgery');

    const bed = (client, id, status) => client(`/beds/${id}`, 'PUT', { status });
    const sam = app.client(), elena = app.client();
    await sam('/session', 'POST', { userId: 'demo-siim', password: demoPassword });
    await elena('/session', 'POST', { userId: 'demo-eleri', password: demoPassword });
    assert.equal((await bed(sam, '4b-16', 'Available')).status, 200, 'The head of internal medicine reopens a closed bed');
    assert.equal((await bed(sam, '3a-1', 'Closed')).status, 403, 'Heads manage beds only in their own department');
    assert.equal((await bed(jamie, '3a-1', 'Closed')).status, 200, 'A newly assigned head of surgery manages its beds');
    assert.equal((await bed(jamie, '4b-11', 'Closed')).status, 403);
    assert.equal((await bed(elena, '4b-11', 'Closed')).status, 403, 'Other clinicians cannot change bed status');
    assert.equal((await bed(app.request, '4b-12', 'Closed')).status, 409, "Maya's bed is occupied");
    assert.equal((await bed(app.request, '4b-11', 'Occupied')).status, 400);
    assert.equal((await bed(app.request, '9z-1', 'Closed')).status, 404);
    assert.equal((await bed(app.request, '3a-1', 'Closed')).status, 400, 'Unchanged status');
    const closed = await bed(app.request, '4b-11', 'Closed');
    assert.equal(closed.status, 200, 'Administrators manage beds in any department');
    assert.deepEqual(closed.data.bedStatuses, { '4b-16': 'Available', '3a-1': 'Closed', '4b-11': 'Closed' });
    const move = bedNumber => app.request(`/patients/${maya}/details/location`, 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 4B', bed: bedNumber } });
    assert.equal((await move('11')).status, 409, 'A closed bed takes no patient');
    assert.equal((await move('16')).status, 200, 'A reopened bed takes a patient');

    const audit = async query => (await app.request('/admin/audit' + query)).data;
    const administrative = await audit('?types=settings,user,bed');
    assert.deepEqual(administrative.entries.map(entry => entry.action), [...Array(4).fill('bed.updated'), 'user.accessUpdated', ...Array(4).fill('settings.updated')], 'Refused changes are not logged');
    assert.deepEqual([administrative.entries[0].entityId, administrative.entries[0].after], ['4b-12', { status: 'Cleaning' }]);
    assert.deepEqual([administrative.entries[1].userName, administrative.entries[1].before, administrative.entries[1].after], ['Andres Mägi', { status: 'Available' }, { status: 'Closed' }]);
    assert.deepEqual(administrative.entries.at(-1).after, { defaultLanguage: 'et' }, 'Each setting change is its own entry');
    assert.deepEqual((await audit(`?patient=${maya}`)).entries.map(entry => entry.action), ['location.updated']);
    const piret = app.client();
    await piret('/session', 'POST', { userId: 'demo-piret', password: demoPassword });
    assert.equal((await bed(piret, '4b-13', 'Closed')).status, 403, 'A ward nurse sets no other bed status');
    assert.equal((await bed(piret, '4b-13', 'Available')).status, 200, 'A ward nurse confirms that the cleaning is done');
    assert.equal((await bed(piret, '4b-13', 'Cleaning')).status, 403);
    assert.deepEqual((await audit('?user=demo-jaana')).entries.map(entry => entry.entityId), ['3a-1']);
    for (const query of ['?before=-1', '?before=x', '?types=bed;drop']) assert.equal((await app.request('/admin/audit' + query)).status, 400, query);
    for (let index = 0; index < 50; index++) await bed(app.request, '4b-13', index % 2 ? 'Cleaning' : 'Available');
    const first = await audit('?types=bed'), second = await audit(`?types=bed&before=${first.next}`);
    assert.deepEqual([first.entries.length, second.entries.length, second.next], [50, 4, null], 'Older entries load page by page');
    assert.equal(new Set([...first.entries, ...second.entries].map(entry => entry.id)).size, 54);

    assert.equal((await app.request('/admin/users/demo-jaana/clear-password', 'POST', {})).status, 409, 'No password to clear');
    assert.equal((await jamie('/profile', 'PUT', { hospitalId: 'central', avatar: null, newPassword: 'forgotten soon' })).status, 200);
    const other = app.client();
    assert.equal((await other('/session', 'POST', { userId: 'demo-jaana', password: demoPassword })).status, 401);
    assert.equal((await jamie('/admin/users/demo-jaana/clear-password', 'POST', {})).status, 403);
    assert.equal((await app.request('/admin/users/demo-jaana/clear-password', 'POST', {})).status, 200);
    assert.equal((await other('/session', 'POST', { userId: 'demo-jaana', password: demoPassword })).status, 200, 'A cleared account signs in without a password');

    const reset = await app.request('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual(reset.data.bedStatuses, {}, 'Reset demo restores the bed fixtures');
    assert.deepEqual(reset.data.settings, { ...defaultSettings, ...settings }, 'Reset demo keeps organisation settings');
    assert.equal(reset.data.demoUsers.find(user => user.id === 'demo-jaana').headOf, 'surgery', 'Reset demo keeps staff access');
  } finally { await app.close(); }
});

test('department heads and administrators rename and move beds on the ward plan', async () => {
  const app = await fixture();
  try {
    const { getWardBeds, useWardLayouts } = await import('../ehr/wards.js');
    const { today } = await import('../ehr/model.js');
    const place = (client, id, body) => client(`/beds/${id}/layout`, 'PUT', body);
    const sam = app.client(), elena = app.client();
    await sam('/session', 'POST', { userId: 'demo-siim', password: demoPassword });
    await elena('/session', 'POST', { userId: 'demo-eleri', password: demoPassword });
    const beds = data => { useWardLayouts(data.wardLayouts); return getWardBeds('4b', data.records, data.bedStatuses); };
    const bed13 = { number: '13', x: 25, y: 11.6 };
    assert.equal((await place(elena, '4b-13', { ...bed13, x: 30 })).status, 403, 'Other clinicians do not change the plan');
    assert.equal((await place(sam, '3a-1', { number: '1', x: 30, y: 21 })).status, 403, 'Heads change the plan of their own department');
    assert.equal((await place(sam, '4b-99', bed13)).status, 404);
    assert.equal((await place(sam, '4b-13', bed13)).status, 400, 'Nothing changed');
    for (const bad of [{ number: '' }, { number: '4 1' }, { number: '1-2-3' }, { number: 'x'.repeat(9) }, { number: 13 }, { x: 101 }, { y: -1 }, { x: '25' }, { status: 'Occupied' }, { room: '13' }]) {
      assert.equal((await place(sam, '4b-13', { ...bed13, ...bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await place(sam, '4b-13', { ...bed13, number: '11' })).status, 409, 'Bed names are unique in a ward');
    assert.equal((await place(sam, '4b-12', { number: '12A', x: 15, y: 21 })).status, 409, 'An occupied bed keeps its name');
    assert.equal((await app.request('/bed-bookings', 'POST', { patientId: 'DEMO-2062', ward: 'Ward 4B', bed: '11', from: today(), nights: 1, reason: 'Planned admission' })).status, 200);
    assert.equal((await place(sam, '4b-11', { number: '11A', x: 5, y: 21 })).status, 409, 'A booked bed keeps its name');
    assert.equal((await place(sam, '4b-12', { number: '12', x: 16.04, y: 24 })).status, 200, 'An occupied bed can be moved on the plan');

    // Bed 13 is an isolation room that is being cleaned; both follow the bed to its new name.
    let saved = await place(sam, '4b-13', { number: '39-1', x: 40, y: 50 });
    assert.equal(saved.status, 200);
    assert.deepEqual(beds(saved.data).filter(bed => ['12', '13', '39-1'].includes(bed.number)).map(bed => [bed.id, bed.status, bed.x, bed.y]), [['4b-12', 'Occupied', 16, 24], ['4b-39-1', 'Cleaning', 40, 50]]);
    assert.deepEqual(saved.data.orderConfig.beds.filter(item => item.profile === 'Isolation room' && item.label.startsWith('Ward 4B')).map(item => item.label), ['Ward 4B · Bed 39-1']);
    saved = await place(sam, '4b-39-1', { number: '39-1', x: 40, y: 50, status: 'Available' });
    assert.deepEqual(saved.data.bedStatuses, { '4b-39-1': 'Available' }, 'The bed dialog saves the status with the placement');
    saved = await place(sam, '4b-39-1', { number: 'ISO-1', x: 40, y: 50 });
    assert.deepEqual(saved.data.bedStatuses, { '4b-ISO-1': 'Available' }, 'A saved status follows the renamed bed');
    assert.equal((await app.request('/patients/DEMO-2051/details/location', 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 4B', bed: 'ISO-1' } })).status, 200, 'The renamed bed takes a patient');
    assert.equal((await place(sam, '4b-ISO-1', { number: '39-1', x: 40, y: 50 })).status, 409, 'Now occupied, it keeps its name');
    assert.equal((await app.request('/patients/DEMO-2051/details/location', 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 4B', bed: '17-2' } })).status, 200, 'Patients move to beds in shared rooms');
    assert.deepEqual((await app.request('/admin/audit?types=bed')).data.entries.map(entry => [entry.action, entry.entityId]), [['bed.updated', '4b-ISO-1'], ['bed.updated', '4b-14'], ['bed.placed', '4b-ISO-1'], ['bed.updated', '4b-39-1'], ['bed.placed', '4b-39-1'], ['bed.placed', '4b-12']]);

    const reset = await app.request('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual(reset.data.wardLayouts, {}, 'Reset demo restores the sample plans');
    assert.ok(beds(reset.data).some(bed => bed.number === '13'));
  } finally { await app.close(); }
});

test('department heads and administrators add, change and remove rooms and beds on the ward plan', async () => {
  const app = await fixture();
  const { getWardBeds, wardRooms, useWardLayouts } = await import('../ehr/wards.js');
  try {
    const { today } = await import('../ehr/model.js');
    const sam = app.client(), elena = app.client();
    await sam('/session', 'POST', { userId: 'demo-siim', password: demoPassword });
    await elena('/session', 'POST', { userId: 'demo-eleri', password: demoPassword });
    useWardLayouts({});
    const before = wardRooms('4b'), office = { label: 'Office', kind: 'service', x: 0, y: 0, w: 10, h: 5 };
    const rooms = (client, body, ward = '4b') => client(`/wards/${ward}/rooms`, 'PUT', body);
    assert.equal((await rooms(elena, { rooms: [...before, office], before })).status, 403, 'Other clinicians do not change the plan');
    assert.equal((await rooms(sam, { rooms: [...wardRooms('3a'), office], before: wardRooms('3a') }, '3a')).status, 403, 'Heads change the plan of their own department');
    assert.equal((await rooms(sam, { rooms: [], before }, 'nowhere')).status, 404);
    for (const bad of [{ kind: 'garage' }, { x: 95 }, { w: 0.5 }, { label: 'x'.repeat(41) }, { door: 'north' }, { y: '0' }]) {
      assert.equal((await rooms(sam, { rooms: [...before, { ...office, ...bad }], before })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await rooms(sam, { rooms: 'all', before })).status, 400);
    assert.equal((await rooms(sam, { rooms: [...before, office], before: before.slice(1) })).status, 409, 'A plan changed meanwhile is not overwritten');
    let saved = await rooms(sam, { rooms: [...before, office], before });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.data.wardLayouts['4b'].rooms.at(-1), office);
    assert.equal(saved.data.wardLayouts['4b'].beds.length, getWardBeds('4b', []).length, 'Changing rooms keeps the beds');

    // Moving a bed keeps the saved rooms.
    saved = await sam('/beds/4b-13/layout', 'PUT', { number: '13', x: 26, y: 11.6 });
    assert.deepEqual(saved.data.wardLayouts['4b'].rooms.at(-1), office);

    const add = body => sam('/wards/4b/beds', 'POST', body);
    assert.equal((await elena('/wards/4b/beds', 'POST', { number: '40', x: 5, y: 2 })).status, 403);
    for (const bad of [{ number: '4 0' }, { x: 101 }, { y: -1 }, { status: 'Closed' }]) assert.equal((await add({ number: '40', x: 5, y: 2, ...bad })).status, 400, JSON.stringify(bad));
    assert.equal((await add({ number: '13', x: 5, y: 2 })).status, 409, 'Bed names are unique in a ward');
    saved = await add({ number: '40', x: 5.04, y: 2 });
    assert.equal(saved.status, 200);
    useWardLayouts(saved.data.wardLayouts);
    assert.deepEqual(getWardBeds('4b', saved.data.records, saved.data.bedStatuses).filter(bed => bed.number === '40').map(bed => [bed.id, bed.status, bed.x, bed.y]), [['4b-40', 'Available', 5, 2]]);

    assert.equal((await sam('/beds/4b-12/remove', 'POST', {})).status, 409, 'An occupied bed stays on the plan');
    assert.equal((await app.request('/bed-bookings', 'POST', { patientId: 'DEMO-2062', ward: 'Ward 4B', bed: '40', from: today(), nights: 1, reason: 'Planned admission' })).status, 200);
    assert.equal((await sam('/beds/4b-40/remove', 'POST', {})).status, 409, 'A booked bed stays on the plan');
    saved = await sam('/beds/4b-13/remove', 'POST', {});
    assert.equal(saved.status, 200);
    useWardLayouts(saved.data.wardLayouts);
    assert.ok(!getWardBeds('4b', []).some(bed => bed.number === '13'));
    assert.ok(!saved.data.orderConfig.beds.some(item => item.label === 'Ward 4B · Bed 13'), 'The removed bed loses its bed profile');
    assert.deepEqual((await app.request('/admin/audit?types=bed')).data.entries.map(entry => [entry.action, entry.entityId]), [['bed.removed', '4b-13'], ['bed.added', '4b-40'], ['bed.placed', '4b-13'], ['ward.rooms', '4b']]);
  } finally { useWardLayouts({}); await app.close(); }
});

test('roles chosen in earlier profiles become assigned roles', async () => {
  const app = await fixture();
  try {
    const db = new PostgresDatabase(app.databasePath);
    db.prepare('INSERT INTO profiles (user_id,data) VALUES (?,?)').run('demo-piret', JSON.stringify({ role: 'resident', wardId: '4a' }));
    db.close();
    await app.restart();
    const priya = (await app.request()).data.demoUsers.find(user => user.id === 'demo-piret');
    assert.deepEqual([priya.role, priya.wardId], ['resident', '4a']);
    const check = new PostgresDatabase(app.databasePath);
    try { assert.deepEqual(JSON.parse(check.prepare("SELECT data FROM profiles WHERE user_id='demo-piret'").get().data), { wardId: '4a' }); }
    finally { check.close(); }
  } finally { await app.close(); }
});

test('patient details saved by the earlier separate tables are migrated', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-migrate-'));
  const databasePath = path.join(directory, 'ehr');
  const old = new PostgresDatabase(databasePath);
  old.exec(`CREATE TABLE patient_contacts (patient_id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE patient_lists (patient_id TEXT NOT NULL, field TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(patient_id, field));`);
  const contact = { address: 'Vana tn 2', phone: null, email: null, nextOfKin: null };
  old.prepare('INSERT INTO patient_contacts VALUES (?,?)').run(maya, JSON.stringify(contact));
  old.prepare('INSERT INTO patient_lists VALUES (?,?,?)').run(maya, 'allergies', JSON.stringify(['Latex']));
  old.close();
  const api = createEhrApi({ databasePath });
  try {
    const { patient: migrated } = api.workspace().records.find(record => record.patient.id === maya);
    assert.deepEqual([migrated.contact, migrated.allergies], [contact, ['Latex']]);
  } finally { api.close(); }
  const check = new PostgresDatabase(databasePath);
  try { assert.deepEqual(check.tables().filter(name => ['patient_contacts','patient_lists'].includes(name)), [], 'The old tables are removed'); }
  finally { check.close(); await rm(directory, { recursive: true, force: true }); }
});

test('legacy saved notes and their history remain readable without assigning an author identity', async () => {
  const app = await fixture();
  try {
    const legacy = { ...noteBody, id: 'NOTE-LEGACY', title: 'Previously saved note', author: 'Andres Mägi', time: '2026-12-04T08:30:00.000Z', status: 'Signed', editable: true, version: 1 };
    const db = new PostgresDatabase(app.databasePath);
    openSecurity(db, app.databasePath);
    try {
      db.prepare('INSERT INTO notes(id,data) VALUES (?,?)').run(legacy.id, JSON.stringify(legacy));
      db.appendLog('audit', maya, JSON.stringify({ action: 'note.created', entityType: 'note', entityId: legacy.id, patientId: maya, before: null, after: legacy, role: 'clinician', time: legacy.time }));
    } finally { db.close(); }
    const snapshot = (await app.request()).data;
    assert.equal(findNote(snapshot, legacy.id).body, legacy.body);
    assert.equal(findNote(snapshot, legacy.id).author, legacy.author);
    assert.equal(findNote(snapshot, legacy.id).authorId, undefined);
    assert.equal(findNote(snapshot, legacy.id).canEdit, false);
    assert.equal((await app.request('/notes/' + legacy.id, 'PUT', { body: 'Cannot claim this note.', expectedVersion: 1 })).status, 403);
    const history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.equal(history.length, 1);
    assert.deepEqual(history[0].after, legacy);
    assert.equal(history[0].canRevert, false);
    assert.equal((await app.request(`/revisions/${history[0].id}/revert`, 'POST', {})).status, 403);
    await app.restart();
    assert.equal(findNote((await app.request()).data, legacy.id).body, legacy.body);
    assert.equal((await app.request(`/patients/${maya}/history`)).data.history.length, 1);
  } finally { await app.close(); }
});

test('EHR API validates orders, staff lifecycle, cancellation and safe reversal guards', async () => {
  const app = await fixture();
  try {
    const lab = app.client();
    await lab('/session', 'POST', { userId: 'demo-anneli', password: demoPassword });
    let response = await app.request('/orders', 'POST', orderBody);
    assert.equal(response.status, 200);
    const order = response.data.orders[0];
    assert.equal(order.id, 'ORD-0001');
    assert.equal((await app.request('/orders', 'POST', orderBody)).status, 409);
    assert.equal((await app.request('/orders', 'POST', { ...orderBody, tests: ['Forged test'] })).status, 400);
    assert.equal((await app.request(`/orders/${order.id}`, 'PUT', { ...orderBody, priority: 'urgent' })).status, 400, 'An edit names the version it changes');
    response = await app.request(`/orders/${order.id}`, 'PUT', { ...orderBody, priority: 'urgent', expectedVersion: 1 });
    assert.equal(response.status, 200);
    assert.equal(response.data.orders[0].id, order.id);
    assert.equal(response.data.orders[0].priority, 'urgent');
    const stale = await app.request(`/orders/${order.id}`, 'PUT', { ...orderBody, expectedVersion: 1 });
    assert.equal(stale.status, 409, 'A stale order edit is refused');
    assert.equal(stale.data.code, 'version_conflict');
    assert.equal(stale.data.current.priority, 'urgent');
    assert.ok(stale.data.changedBy && stale.data.changedAt, 'The conflict names who changed the order and when');
    const editRevision = (await app.request(`/patients/${maya}/history`)).data.history[0];
    response = await app.request(`/revisions/${editRevision.id}/revert`, 'POST', {});
    assert.equal(response.status, 200);
    assert.equal(response.data.orders[0].priority, 'routine');

    const staff = { id: `order:${maya}:${order.id}`, patientId: maya, role: 'laboratory', status: 'Specimen received' };
    assert.equal((await app.request('/staff', 'POST', staff)).status, 403);
    assert.equal((await app.request('/staff', 'POST', staff, 'radiology')).status, 403);
    assert.equal((await lab('/staff', 'POST', staff, 'laboratory')).status, 200);
    assert.equal((await app.request(`/orders/${order.id}`, 'PUT', orderBody)).status, 409);
    assert.equal((await lab('/staff', 'POST', { ...staff, status: 'Released' }, 'laboratory')).status, 409, 'No values means no result release');
    const oldOrderRevision = (await app.request(`/patients/${maya}/history`)).data.history.find(revision => revision.entityId === order.id && revision.canRevert);
    assert.equal(oldOrderRevision, undefined, 'Orders being processed cannot be reversed');
    assert.equal((await lab('/staff', 'POST', { ...staff, status: 'Cancelled' }, 'laboratory')).status, 400, 'The laboratory rejects only with a catalogue reason');
    response = await lab('/staff', 'POST', { ...staff, status: 'Cancelled', reason: 'Duplicate order' }, 'laboratory');
    assert.equal(response.status, 200);
    assert.equal(response.data.orders[0].status, 'cancelled');
    assert.equal((await lab('/staff', 'POST', staff, 'laboratory')).status, 409);
    const cancelledWorkflow = (await app.request(`/patients/${maya}/history`, 'GET', undefined, 'laboratory')).data.history[0];
    assert.equal(cancelledWorkflow.canRevert, false, 'Cancellation after processing does not silently reopen specimen collection');

    response = await app.request('/orders', 'POST', orderBody);
    assert.equal(response.status, 200);
    const replacement = response.data.orders.find(item => item.status === 'ordered');
    assert.notEqual(replacement.id, order.id);
    const nurse = app.client();
    await nurse('/session', 'POST', { userId: 'demo-jaana', password: demoPassword });
    assert.equal((await nurse(`/orders/${replacement.id}/cancel`, 'POST', { reason: 'Not mine' })).status, 403, "A nurse does not cancel a doctor's order");
    assert.equal((await app.request(`/orders/${replacement.id}/cancel`, 'POST', {})).status, 400, 'A reason is required');
    response = await app.request(`/orders/${replacement.id}/cancel`, 'POST', { reason: 'Ordered twice' });
    assert.equal(response.status, 200);
    const cancellation = (await app.request(`/patients/${maya}/history`)).data.history[0];
    assert.equal(cancellation.canRevert, true);
    response = await app.request(`/revisions/${cancellation.id}/revert`, 'POST', {});
    assert.equal(response.status, 200);
    assert.equal(response.data.orders.find(item => item.id === replacement.id).status, 'ordered');
    await app.restart();
    const persistedOrders = (await app.request()).data.orders;
    assert.equal(persistedOrders.length, 3);
    const recollection = persistedOrders.find(item => item.repeatOf === order.id);
    assert.ok(recollection, 'Rejected specimens retain their linked replacement after restart');
    assert.equal(persistedOrders.find(item => item.id === order.id).repeatedBy, recollection.id);
  } finally { await app.close(); }
});

test('EHR API rejects malformed, cross-origin and unauthorized writes without changing records', async () => {
  const app = await fixture();
  try {
    const before = (await app.request()).data;
    for (const body of [
      { ...noteBody, patientId: 'UNKNOWN' }, { ...noteBody, encounterId: 'UNKNOWN' },
      { ...noteBody, kind: 'admin' }, { ...noteBody, title: '' },
      { ...noteBody, body: 'a'.repeat(20001) }, { ...noteBody, author: '\u0000' },
      { ...noteBody, editable: false }, { ...noteBody, id: 'Injected ID' },
    ]) assert.equal((await app.request('/notes', 'POST', body)).status, 400);
    assert.equal((await app.request('/notes', 'POST', noteBody, 'laboratory')).status, 403);
    assert.equal((await app.request('/notes', 'POST', noteBody, '')).status, 403);
    assert.equal((await app.request('/notes', 'POST', noteBody, 'clinician', { Origin: 'https://other.example' })).status, 403);
    assert.equal((await app.request('/notes', 'POST', noteBody, 'clinician', { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await app.request('/notes', 'POST', { ...noteBody, body: 'a'.repeat(70000) })).status, 413);
    assert.equal((await app.request('/notes/note-round', 'PUT', { body: 'Do not edit source.', expectedVersion: 1 })).status, 404);
    assert.deepEqual(workspaceContent((await app.request()).data), workspaceContent(before));
    assert.deepEqual((await app.request(`/patients/${maya}/history`)).data.history, []);
  } finally { await app.close(); }
});

test('standalone local server serves EHIS and protects the private data directory', async () => {
  const app = await fixture();
  const publicRoot = path.resolve('docs');
  await mkdir(publicRoot, { recursive: true });
  const publicDirectory = await mkdtemp(path.join(publicRoot, 'ehr-api-private-'));
  const child = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: process.cwd(), env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(publicDirectory, 'server') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  try {
    const origin = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Local server did not start')), 30000);
      child.stdout.on('data', chunk => {
        const match = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) { clearTimeout(timer); resolve(match[0]); }
      });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`Local server exited ${code}`)); });
    });
    for (const route of ['/', '/api/ehr/session']) assert.equal((await fetch(origin + route)).status, 200);
    assert.equal((await fetch(origin + '/api/ehr/workspace')).status, 401, 'Without signing in there is no workspace');
    for (const route of ['/', '/api/ehr/session']) {
      const headers = (await fetch(origin + route)).headers;
      assert.match(headers.get('content-security-policy'), /frame-ancestors 'none'/, route);
      assert.match(headers.get('content-security-policy'), /script-src 'self'/, route);
      assert.deepEqual([headers.get('x-frame-options'), headers.get('referrer-policy'), headers.get('x-content-type-options')], ['DENY', 'no-referrer', 'nosniff'], route);
    }
    assert.equal((await fetch(origin + '/.local-data/ehr')).status, 403);
    for (const suffix of ['', '.audit-key', '.backup-key', '.sync-key', '.locator-key', '.log-heads']) assert.equal((await fetch(origin + `/docs/${path.basename(publicDirectory)}/server${suffix}`)).status, 403, 'An explicitly configured database inside the static root remains private');
    assert.equal((await fetch(origin + '/api/ehr/workspace')).headers.get('cache-control'), 'no-store');
  } finally {
    if (child.exitCode === null) { child.kill(); await once(child, 'exit'); }
    assert.equal(path.dirname(publicDirectory), publicRoot);
    assert.ok(path.basename(publicDirectory).startsWith('ehr-api-private-'));
    await rm(publicDirectory, { recursive: true, force: true });
    await app.close();
  }
});

test('EHR API prescribes, changes, stops and reverses medications with server-side safety checks', async () => {
  const app = await fixture();
  try {
    const rx = { patientId: maya, drugId: 'paracetamol', route: 'IV', dose: '1 g', frequency: 'Every 6 hours', indication: 'Post-procedure pain' };
    const record = response => response.data.records.find(item => item.patient.id === maya);
    const medication = (response, id) => record(response).medications.find(item => item.id === id);
    const latestRevision = async () => (await app.request(`/patients/${maya}/history`)).data.history[0];
    assert.equal((await app.request('/medications', 'POST', { ...rx, dose: '2 g' })).status, 400, 'Dose must stay within the route product limit');
    const allergy = await app.request('/medications', 'POST', { ...rx, drugId: 'amoxicillin', route: 'Oral', dose: '500 mg', frequency: 'Every 8 hours' });
    assert.deepEqual([allergy.status, allergy.data.code], [409, 'allergy']);
    await breakGlass(app.request, 'DEMO-2062');
    assert.equal((await app.request('/medications', 'POST', { ...rx, frequency: 'Every 6 hours as needed', route: 'Oral', dose: '1 g', patientId: 'DEMO-2062' })).data.code, 'dose', 'Weight-based limit for the 47 kg patient');
    assert.equal((await app.request('/medications', 'POST', { ...rx, status: 'Stopped' })).status, 400, 'Unknown fields are rejected');
    assert.equal((await app.request('/medications', 'POST', rx, 'laboratory')).status, 403);

    let response = await app.request('/medications', 'POST', { ...rx, drugId: 'amoxicillin', route: 'Oral', dose: '500 mg', frequency: 'Every 8 hours', allergyOverride: 'Tolerated amoxicillin in 2024' });
    assert.equal(response.status, 200);
    const overridden = record(response).medications.at(-1);
    assert.deepEqual(overridden.allergyOverride, { allergy: 'Penicillin · rash', reason: 'Tolerated amoxicillin in 2024' });

    response = await app.request('/medications', 'POST', rx);
    const saved = record(response).medications.at(-1);
    assert.deepEqual([saved.status, saved.form, saved.author], ['Active', 'Infusion', response.data.currentUser.name]);
    assert.ok(record(response).events.some(event => event.medicationId === saved.id && event.label === 'Prescribed: Paracetamol'));
    assert.equal((await app.request('/medications', 'POST', { ...rx, route: 'Oral' })).data.code, 'duplicate');

    // Change: the old prescription is closed and linked to a new one.
    response = await app.request(`/medications/${saved.id}`, 'PUT', { ...rx, route: 'Oral', dose: '500 mg' });
    assert.equal(response.status, 200);
    const replaced = medication(response, saved.id), replacement = medication(response, replaced.replacedBy);
    assert.equal(replaced.status, 'Replaced');
    assert.deepEqual([replacement.status, replacement.route, replacement.dose, replacement.replaces], ['Active', 'Oral', '500 mg', saved.id]);
    assert.equal(replaced.end, replacement.start);
    assert.ok(record(response).events.some(event => event.medicationId === replacement.id && event.label === 'Changed: Paracetamol'));
    assert.equal((await app.request(`/medications/${saved.id}`, 'PUT', rx)).status, 409, 'A replaced prescription cannot be changed again');
    assert.equal((await app.request(`/medications/${replacement.id}`, 'PUT', { ...rx, route: 'Oral', dose: '500 mg', indication: replacement.indication })).status, 400, 'A change must change something');

    // Undoing the change marks the replacement entered in error and reactivates the original.
    let history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.deepEqual(history.slice(0, 2).map(item => item.action), ['medication.prescribed', 'medication.replaced']);
    assert.equal(history[1].canRevert, false, 'The replaced side is reversed through its replacement');
    response = await app.request(`/revisions/${history[0].id}/revert`, 'POST', {});
    assert.equal(response.status, 200);
    assert.equal(medication(response, replacement.id).status, 'Entered in error');
    assert.equal(medication(response, saved.id).status, 'Active');
    assert.equal(medication(response, saved.id).replacedBy, undefined);
    assert.equal(record(response).events.find(event => event.medicationId === replacement.id).status, 'Cancelled');
    history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.ok(history.slice(0, 2).every(item => item.action === 'medication.reverted' && !item.canRevert), 'Entered-in-error prescriptions stay closed');

    // Stop with reason, then undo the stop.
    assert.equal((await app.request(`/medications/${saved.id}/stop`, 'POST', { reason: '' })).status, 400);
    response = await app.request(`/medications/${saved.id}/stop`, 'POST', { reason: 'Pain resolved' });
    assert.deepEqual([medication(response, saved.id).status, medication(response, saved.id).stopReason], ['Stopped', 'Pain resolved']);
    assert.ok(record(response).events.some(event => event.id === `medication-${saved.id}-stop`));
    assert.equal((await app.request(`/medications/${saved.id}/stop`, 'POST', { reason: 'Again' })).status, 409);
    response = await app.request(`/revisions/${(await latestRevision()).id}/revert`, 'POST', {});
    assert.equal(medication(response, saved.id).status, 'Active');
    response = await app.request(`/medications/${saved.id}/stop`, 'POST', { reason: 'Pain resolved' });

    // Undo a new prescription: entered in error.
    response = await app.request('/medications', 'POST', rx);
    const mistaken = record(response).medications.at(-1);
    response = await app.request(`/revisions/${(await latestRevision()).id}/revert`, 'POST', {});
    assert.equal(medication(response, mistaken.id).status, 'Entered in error');

    // Source medications can be changed and stopped; reset restores them.
    const source = medication(response, 'med-amlodipine');
    response = await app.request('/medications/med-amlodipine', 'PUT', { patientId: maya, drugId: 'amlodipine', route: 'Oral', dose: '10 mg', frequency: 'Once daily', indication: 'Blood pressure above target',
      expectedStatus: source.status, expectedHoldCount: source.holds.length });
    assert.equal(response.status, 200);
    assert.equal(medication(response, 'med-amlodipine').status, 'Replaced');
    response = await app.request('/medications/med-enoxaparin/stop', 'POST', { reason: 'Mobilising independently' });
    assert.equal(medication(response, 'med-enoxaparin').status, 'Stopped');
    response = await app.request(`/revisions/${(await latestRevision()).id}/revert`, 'POST', {});
    assert.equal(medication(response, 'med-enoxaparin').status, 'Active', 'Undoing a source stop restores it');
    assert.equal((await app.request('/medications/med-saline/stop', 'POST', { reason: 'Test' })).status, 409, 'Completed administrations cannot be stopped');
    assert.equal((await app.request('/medications/med-amlodipine', 'PUT', { patientId: leo, drugId: 'amlodipine', route: 'Oral', dose: '10 mg', frequency: 'Once daily', indication: 'Test' })).status, 404, 'Another patient cannot change it');

    // Scheduled start.
    response = await app.request('/medications', 'POST', { patientId: leo, drugId: 'ceftriaxone', route: 'IV', dose: '1 g', frequency: 'Once daily', indication: 'Pneumonia', startAt: '2026-12-05T06:00:00.000Z', supportOverride: 'Separate line from Ringer; flush before and after administration' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const scheduled = response.data.records.find(item => item.patient.id === leo).medications.at(-1);
    assert.deepEqual([scheduled.status, scheduled.start], ['Scheduled', '2026-12-05T06:00:00.000Z']);
    assert.equal((await app.request('/medications', 'POST', { ...rx, startAt: '2026-12-03T06:00:00.000Z' })).status, 400);

    await app.restart();
    assert.equal(medication(await app.request(), 'med-amlodipine').status, 'Replaced', 'Changes persist');
    await app.request('/reset', 'POST', { reason: 'Test reset' });
    response = await app.request();
    assert.equal(record(response).medications.filter(item => item.id.startsWith('RX-')).length, 0);
    assert.equal(medication(response, 'med-amlodipine').status, 'Active', 'Reset restores source medications');
  } finally { await app.close(); }
});

test('EHR API saves care teams and assignments for doctors and nurses only', async () => {
  const app = await fixture();
  try {
    const initial = await app.request();
    assert.deepEqual(initial.data.assignments.find(item => item.patientId === maya).teamIds, ['TEAM-MED-A', 'TEAM-4B-NURSING']);
    const created = await app.request('/teams', 'POST', { name: 'Night cover', memberIds: ['demo-siim', 'demo-piret'] });
    assert.equal(created.status, 200);
    const team = created.data.teams.find(item => item.name === 'Night cover');
    assert.match(team.id, /^TEAM-\d{6}$/);
    for (const invalid of [{ name: 'Medicine team a', memberIds: ['demo-siim'] }, { name: 'Empty', memberIds: [] }, { name: 'Ghost', memberIds: ['demo-ghost'] }, { name: 'Twice', memberIds: ['demo-siim', 'demo-siim'] }, { name: 'Extra', memberIds: ['demo-siim'], id: 'TEAM-X' }]) {
      assert.ok([400, 409].includes((await app.request('/teams', 'POST', invalid)).status), JSON.stringify(invalid));
    }
    const moved = await app.request(`/patients/${maya}/care-team`, 'PUT', { teamIds: [team.id], staffIds: ['demo-jaana'] });
    assert.equal(moved.status, 200);
    assert.equal(moved.data.records.find(record => record.patient.id === maya).patient.clinician, 'Siim Pärn', 'The responsible clinician follows the assigned doctors');
    assert.equal((await app.request(`/patients/${maya}/care-team`, 'PUT', { teamIds: ['TEAM-NONE'], staffIds: [] })).status, 400);
    assert.equal((await app.request('/patients/DEMO-NONE/care-team', 'PUT', { teamIds: [], staffIds: [] })).status, 400);
    const edited = await app.request(`/teams/${team.id}`, 'PUT', { name: 'Night cover', memberIds: ['demo-eleri'] });
    assert.equal(edited.data.records.find(record => record.patient.id === maya).patient.clinician, 'Eleri Raud', 'Editing a team updates its patients');
    assert.equal((await app.request('/teams/TEAM-NONE', 'PUT', { name: 'X', memberIds: ['demo-siim'] })).status, 404);
    assert.equal((await app.request('/teams', 'POST', { name: 'Lab team', memberIds: ['demo-siim'] }, 'laboratory')).status, 403);
    const student = app.client();
    await student('/session', 'POST', { userId: 'demo-kai', password: demoPassword });
    assert.equal((await student(`/patients/${maya}/care-team`, 'PUT', { teamIds: [], staffIds: [] })).status, 403);
    assert.equal((await student('/teams', 'POST', { name: 'Student team', memberIds: ['demo-kai'] })).status, 403);
    assert.ok((await app.request(`/patients/${maya}/history`)).data.history.some(entry => entry.action === 'assignment.updated' && !entry.canRevert));
    const reset = await app.request('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual(reset.data.teams.map(item => item.id), initial.data.teams.map(item => item.id));
    assert.equal(reset.data.records.find(record => record.patient.id === maya).patient.clinician, 'Andres Mägi');
  } finally { await app.close(); }
});

test('historical patient lists survive team reassignment without granting chart access', async () => {
  const app = await fixture();
  try {
    const record = data => data.records.find(item => item.patient.id === maya);
    const departed = await app.request(`/patients/${maya}/encounters/current/discharge`, 'POST', {
      time: '2026-12-04T08:00:00+02:00', destination: 'Home', confirmWarnings: true,
    });
    assert.equal(departed.status, 200);
    const edited = await app.request('/teams/TEAM-MED-A', 'PUT', { name: 'Medicine team A', memberIds: ['demo-piret'] });
    assert.equal(edited.status, 200);
    assert.ok(record(edited.data).previousCareUserIds.includes('demo-kai'), 'The team present during care is retained');
    assert.ok(!record(edited.data).previousCareUserIds.includes('demo-piret'), 'Joining the team after discharge does not imply treating the stay');
    const removed = await app.request(`/patients/${maya}/care-team`, 'PUT', { teamIds: [], staffIds: [] });
    assert.equal(removed.status, 200);
    const student = app.client();
    await student('/session', 'POST', { userId: 'demo-kai', password: demoPassword });
    const previous = record((await student()).data);
    assert.ok(previous.previousCareUserIds.includes('demo-kai'));
    assert.equal(previous.restricted, true, 'Historical membership is directory metadata, not permission to read');
    assert.deepEqual(previous.notes, []);
    assert.deepEqual(previous.dischargeDocuments, []);
    assert.ok(previous.encounters.every(item => !Object.hasOwn(item, 'responsibleUserId')));
    await app.restart();
    const persisted = record((await app.request()).data);
    assert.ok(persisted.previousCareUserIds.includes('demo-kai'), 'Membership is reconstructed from persisted history');
    const reset = await app.request('/reset', 'POST', { reason: 'Clear historical care test' });
    assert.ok(!record(reset.data).previousCareUserIds.includes('demo-piret'));
  } finally { await app.close(); }
});

test('historical directory membership includes responsible clinicians, discharge actors and local document authors', async () => {
  const app = await fixture();
  try {
    const created = await app.request('/patients', 'POST', { unknown: true, name: 'Historical care test', sex: 'Female', age: 40 });
    assert.equal(created.status, 200);
    const patientId = created.data.records.find(item => item.patient.name === 'Historical care test').patient.id;
    const record = data => data.records.find(item => item.patient.id === patientId);
    const admitted = await app.request(`/patients/${patientId}/encounters`, 'POST', { type: 'Inpatient', ward: 'Ward 4B', bed: null, reason: 'Historical care test', responsibleUserId: 'demo-eleri' });
    assert.equal(admitted.status, 200);
    const encounterId = record(admitted.data).encounters[0].id;
    assert.deepEqual(record(admitted.data).previousCareUserIds, ['demo-eleri'], 'Registration and admission alone do not make the actor a treating clinician');
    const author = app.client();
    await author('/session', 'POST', { userId: 'demo-siim', password: demoPassword });
    assert.equal((await author('/notes', 'POST', { patientId, encounterId, kind: 'clinical', body: 'Reviewed for historical membership.' })).status, 200);
    const summaryAuthor = app.client();
    await summaryAuthor('/session', 'POST', { userId: 'demo-rasmus', password: demoPassword });
    assert.equal((await summaryAuthor('/discharge-documents', 'POST', { patientId, encounterId, kind: 'epicrisis', sections: { course: 'Summary draft for historical membership.' }, diagnosisIds: [], labIds: [], imagingIds: [], sign: false })).status, 200);
    const departed = await app.request(`/patients/${patientId}/encounters/${encounterId}/discharge`, 'POST', { destination: 'Home', confirmWarnings: true });
    assert.equal(departed.status, 200);
    assert.equal(record(departed.data).encounters[0].dischargedById, 'demo-andres');
    assert.deepEqual(record(departed.data).previousCareUserIds, ['demo-andres', 'demo-eleri', 'demo-rasmus', 'demo-siim'], 'Discharging another responsible clinician’s unassigned patient is past care');
    const responsible = app.client();
    await responsible('/session', 'POST', { userId: 'demo-eleri', password: demoPassword });
    const previous = record((await responsible()).data);
    assert.ok(previous.previousCareUserIds.includes('demo-eleri'));
    assert.equal(previous.restricted, true, 'Completed responsibility does not expand existing chart access');
    const database = new PostgresDatabase(app.databasePath);
    database.prepare("UPDATE encounters SET data=(data::jsonb-'dischargedById')::text WHERE patient_id=? AND id=?").run(patientId, encounterId);
    database.close();
    await app.restart();
    assert.ok(record((await app.request()).data).previousCareUserIds.includes('demo-andres'), 'Legacy discharge names resolve against the known staff directory');
  } finally { await app.close(); }
});

test('a saved skip supersedes a fixed demo administration for the same slot', async () => {
  const app = await fixture();
  try {
    const id = 'med-amlodipine@2026-12-03T08:00';
    const entries = async () => (await app.request()).data.records.find(item => item.patient.id === maya).doseRecords.filter(dose => dose.id === id);
    const [original] = await entries();
    assert.ok(original.source && original.action === 'given');
    // Simulate an existing workspace from before the fixed demo history was added.
    const skipped = { id, patientId: maya, medicationId: original.medicationId, plannedAt: original.plannedAt,
      action: 'skipped', time: null, reason: 'Fasting', by: 'Jaana Ilves' };
    const db = new PostgresDatabase(app.databasePath);
    try { db.prepare('INSERT INTO doses(id,data) VALUES (?,?)').run(id, JSON.stringify(skipped)); }
    finally { db.close(); }
    assert.deepEqual(await entries(), [skipped]);
  } finally { await app.close(); }
});

test('EHR API records, moves and resets single doses with an audit trail', async () => {
  const app = await fixture();
  try {
    const dose = (slot, action, extra = {}) => ({ patientId: maya, medicationId: 'med-omeprazole', doseId: `med-omeprazole@${slot}`, action, ...extra });
    // Count only changes made in this workspace, excluding the fixed demo history.
    const doses = response => response.data.records.find(item => item.patient.id === maya).doseRecords.filter(item => !item.source && !item.medicationId.startsWith('icu-'));
    assert.equal((await app.request('/doses', 'POST', dose('2026-12-04T08:00', 'skipped'))).status, 400);
    assert.equal((await app.request('/doses', 'POST', dose('2026-12-04T08:00', 'skipped', { reason: 'Fasting' }), 'laboratory')).status, 403);
    assert.equal((await app.request('/doses', 'POST', { ...dose('2026-12-04T08:00', 'skipped', { reason: 'Fasting' }), patientId: leo })).status, 400, 'Another patient cannot record it');
    let response = await app.request('/doses', 'POST', dose('2026-12-04T08:00', 'skipped', { reason: 'Fasting for gastroscopy' }));
    assert.equal(response.status, 200);
    assert.deepEqual([doses(response)[0].action, doses(response)[0].reason, doses(response)[0].by], ['skipped', 'Fasting for gastroscopy', response.data.currentUser.name]);
    response = await app.request('/doses', 'POST', dose('2026-12-05T08:00', 'rescheduled', { time: '2026-12-05T05:00:00.000Z', reason: 'Patient attending imaging' }));
    assert.equal(doses(response).length, 2);
    response = await app.request('/doses', 'POST', dose('2026-12-04T08:00', 'planned'));
    assert.deepEqual(doses(response).map(item => item.id), ['med-omeprazole@2026-12-05T08:00'], 'Reset to planned removes the dose record');
    const history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.deepEqual(history.slice(0, 3).map(item => item.action), ['dose.planned', 'dose.rescheduled', 'dose.skipped']);
    assert.equal(history[0].before.reason, 'Fasting for gastroscopy', 'History keeps the earlier dose record');
    await app.restart();
    assert.equal(doses(await app.request()).length, 1);
    await app.request('/reset', 'POST', { reason: 'Test reset' });
    assert.equal(doses(await app.request()).length, 0);
  } finally { await app.close(); }
});

test('EHR API pauses and resumes prescriptions, records as-needed doses and gives a round in one transaction', async () => {
  const app = await fixture();
  try {
    const record = response => response.data.records.find(item => item.patient.id === maya);
    const medication = (response, id) => record(response).medications.find(item => item.id === id);
    assert.equal((await app.request('/medications/med-omeprazole/pause', 'POST', {})).status, 400, 'A pause needs a reason');
    let response = await app.request('/medications/med-omeprazole/pause', 'POST', { reason: 'Nil by mouth', resumeAt: '2026-12-06T05:00:00.000Z' });
    assert.equal(response.status, 200);
    const paused = medication(response, 'med-omeprazole');
    assert.deepEqual([paused.status, paused.holds.at(-1).reason, paused.holds.at(-1).until, paused.holds.at(-1).previousStatus], ['Paused', 'Nil by mouth', '2026-12-06T05:00:00.000Z', 'Active']);
    assert.ok(record(response).events.some(event => event.label === 'Paused: Omeprazole'));
    const edit = { patientId: maya, drugId: 'omeprazole', dose: '40 mg', route: 'Oral', frequency: 'Once daily', expectedStatus: 'Active', expectedHoldCount: paused.holds.length - 1 };
    const stale = await app.request('/medications/med-omeprazole', 'PUT', edit);
    assert.equal(stale.status, 409);
    assert.equal(stale.data.current.status, 'Paused');
    assert.equal(stale.data.code, 'version_conflict');
    assert.equal((await app.request('/medications/med-omeprazole', 'PUT', { ...edit, expectedStatus: 'Paused', expectedHoldCount: paused.holds.length })).status, 409);
    assert.equal((await app.request('/medications/med-omeprazole', 'PUT', { ...edit, expectedHoldCount: -1 })).status, 400);
    assert.equal((await app.request('/medications/med-omeprazole/pause', 'POST', { reason: 'Again' })).status, 409);
    assert.equal((await app.request('/doses', 'POST', { patientId: maya, medicationId: 'med-omeprazole', doseId: 'med-omeprazole@2026-12-05T08:00', action: 'skipped', reason: 'x' })).status, 400, 'Held doses cannot be recorded');
    response = await app.request('/medications/med-omeprazole/resume', 'POST', {});
    const resumed = medication(response, 'med-omeprazole');
    assert.equal(resumed.status, 'Active');
    assert.equal((await app.request('/medications/med-omeprazole', 'PUT', edit)).status, 409, 'A complete pause/resume cycle also invalidates the old edit');
    assert.notEqual(resumed.holds.at(-1).until, '2026-12-06T05:00:00.000Z', 'Resuming early ends the hold now');
    assert.equal((await app.request('/medications/med-omeprazole/resume', 'POST', {})).status, 409);
    const history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.deepEqual(history.slice(0, 2).map(item => [item.action, item.canRevert]), [['medication.resumed', true], ['medication.paused', false]]);
    response = await app.request(`/revisions/${history[0].id}/revert`, 'POST', {});
    assert.equal(medication(response, 'med-omeprazole').status, 'Paused', 'Undoing a resume pauses again');
    await app.request('/medications/med-omeprazole/resume', 'POST', {});

    const prn = { patientId: maya, medicationId: 'med-ondansetron', action: 'given', time: '2026-12-04T07:00:00.000Z', reason: 'Nausea' };
    response = await app.request('/doses', 'POST', prn);
    assert.equal(response.status, 200);
    assert.equal(record(response).doseRecords.at(-1).id, 'med-ondansetron@prn@2026-12-04T09:00');
    assert.equal((await app.request('/doses', 'POST', { ...prn, time: '2026-12-04T08:00:00.000Z' })).status, 400, 'Minimum interval');

    const round = { patientId: maya, action: 'given', time: '2026-12-04T06:20:00.000Z', items: ['med-amlodipine', 'med-omeprazole'].map(id => ({ medicationId: id, doseId: `${id}@2026-12-04T08:00` })) };
    const before = (await app.request()).data;
    assert.equal((await app.request('/doses/batch', 'POST', { ...round, items: [...round.items, { medicationId: 'med-amlodipine', doseId: 'med-amlodipine@2026-12-03T08:00' }] })).status, 400);
    assert.deepEqual((await app.request()).data.records, before.records, 'A failing round records nothing');
    response = await app.request('/doses/batch', 'POST', round);
    assert.equal(response.status, 200);
    assert.deepEqual(record(response).doseRecords.filter(item => !item.prn && !item.source).map(item => [item.medicationId, item.action, item.time]), round.items.map(item => [item.medicationId, 'given', round.time]));
    assert.equal((await app.request('/doses/batch', 'POST', round)).status, 400, 'Given doses cannot be given again');
    assert.equal((await app.request('/doses/batch', 'POST', { ...round, action: 'rescheduled' })).status, 400);
  } finally { await app.close(); }
});

test('EHR API records nursing observations and lets ward staff mark specimens collected', async () => {
  const app = await fixture();
  try {
    const record = response => response.data.records.find(item => item.patient.id === maya);
    const set = { patientId: maya, round: '2026-12-04T08:00:00.000Z', time: '2026-12-04T08:20:00.000Z', values: { heartRate: 88, systolic: 130, diastolic: 80, respiratoryRate: 18, spo2: 96, oxygen: false, consciousness: 'A', temperature: 37.4 } };
    assert.equal((await app.request('/vitals', 'POST', { ...set, values: { heartRate: 400 } })).status, 400);
    assert.equal((await app.request('/vitals', 'POST', set, 'laboratory')).status, 403);
    let response = await app.request('/vitals', 'POST', set);
    assert.equal(response.status, 200);
    const saved = record(response).vitals.find(item => item.id.startsWith('OBS-'));
    assert.deepEqual([saved.round, saved.by, saved.status], [set.round, 'Andres Mägi', 'Recorded']);
    assert.ok(record(response).events.some(event => event.type === 'observation' && event.detail.startsWith('NEWS2 0 · HR 88 · BP 130/80')));
    assert.equal((await app.request('/vitals', 'POST', set)).status, 400, 'One set per round');
    let history = (await app.request(`/patients/${maya}/history`)).data.history;
    response = await app.request(`/revisions/${history[0].id}/revert`, 'POST', {});
    assert.equal(record(response).vitals.find(item => item.id === saved.id).status, 'Entered in error');
    assert.equal((await app.request('/vitals', 'POST', set)).status, 200, 'The round reopens after an entry in error');

    const specimen = { id: `event:${maya}:event-renal-order`, patientId: maya, role: 'laboratory' };
    assert.equal((await app.request('/staff', 'POST', { ...specimen, status: 'Specimen received' })).status, 403, 'Ward staff only record collection');
    response = await app.request('/staff', 'POST', { ...specimen, status: 'Collected' });
    assert.equal(response.status, 200);
    assert.deepEqual(response.data.staffUpdates.map(item => [item.id, item.role, item.status]), [[specimen.id, 'laboratory', 'Collected']]);
    assert.equal((await app.request('/staff', 'POST', { ...specimen, status: 'Collected' })).status, 409);
    history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.deepEqual([history[0].action, history[0].canRevert], ['specimen.collected', true]);
    response = await app.request(`/revisions/${history[0].id}/revert`, 'POST', {});
    assert.equal(response.data.staffUpdates[0].status, 'Awaiting collection', 'Undo returns the specimen to awaiting collection');
    assert.equal((await app.request('/staff', 'POST', { ...specimen, status: 'Collected' })).status, 200);
    const lab = app.client();
    await lab('/session', 'POST', { userId: 'demo-anneli', password: demoPassword });
    assert.equal((await lab('/staff', 'POST', { ...specimen, status: 'Specimen received' }, 'laboratory')).status, 200, 'The laboratory continues from collected');
    const recordedSet = (await app.request(`/patients/${maya}/history`)).data.history.find(entry => entry.action === 'vitals.recorded');
    await app.request(`/revisions/${recordedSet.id}/revert`, 'POST', {});
    response = await app.request('/vitals', 'POST', { ...set, values: { ...set.values, respiratoryRate: 30 } });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.ok(response.data.tasks.some(task => task.kind === 'deterioration' && task.priority === 'High'), 'A NEWS2 alert is a high-priority work item');
  } finally { await app.close(); }
});

test('hospital imports apply the end and justification only to the selected restricted medicine', async () => {
  const app = await fixture();
  try {
    const record = response => response.data.records.find(item => item.patient.id === maya);
    const home = await app.request('/home-medications', 'POST', { patientId: maya, drugId: 'ertapenem', route: 'IV', dose: '250mg', frequency: 'Every other day', indication: 'Test infection', source: 'Patient' });
    assert.equal(home.status, 200);
    const ids = [record(home).homeMedications.at(-1).id, 'home-maya-ibuprofen'];
    const batch = { patientId: maya, source: 'home', target: 'hospital', ids, approvalReason: 'Test course', supportOverride: 'Demo review' };
    const restrictedEndAt = '2026-12-09T08:00:00.000Z';
    assert.equal((await app.request('/medications/import', 'POST', { ...batch, restrictedEndAt: 'invalid' })).status, 400);
    const saved = await app.request('/medications/import', 'POST', { ...batch, restrictedEndAt });
    assert.equal(saved.status, 200, saved.data.error);
    const imported = record(saved).medications.filter(item => ids.includes(item.importedFrom?.id));
    assert.deepEqual(imported.map(item => [item.drugId, item.end, item.approvalReason]), [
      ['ertapenem', restrictedEndAt, 'Test course'], ['ibuprofen', undefined, undefined],
    ]);
  } finally { await app.close(); }
});

test('hospital imports record a shared override only on medicines with prescribing warnings', async () => {
  const app = await fixture();
  try {
    const record = response => response.data.records.find(item => item.patient.id === maya);
    const home = await app.request('/home-medications', 'POST', { patientId: maya, drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours', source: 'Patient' });
    assert.equal(home.status, 200);
    const ids = [record(home).homeMedications.at(-1).id, 'home-maya-ibuprofen'];
    const batch = { patientId: maya, source: 'home', target: 'hospital', ids };
    assert.equal((await app.request('/medications/import', 'POST', batch)).data.code, 'support_override');
    const saved = await app.request('/medications/import', 'POST', { ...batch, supportOverride: 'Demo interaction reviewed', approvalReason: 'Unrelated reason' });
    assert.equal(saved.status, 200);
    const imported = record(saved).medications.filter(item => ids.includes(item.importedFrom?.id));
    assert.deepEqual(imported.map(item => [item.drugId, item.supportOverride?.reason, item.approvalReason]), [
      ['paracetamol', undefined, undefined], ['ibuprofen', 'Demo interaction reviewed', undefined],
    ]);
  } finally { await app.close(); }
});

test('EHR API keeps a home medication list, imports between lists and limits prescribing to doctors', async () => {
  const app = await fixture();
  try {
    const nora = 'DEMO-2062';
    const record = (response, id = maya) => response.data.records.find(item => item.patient.id === id);
    const home = { patientId: nora, drugId: 'amlodipine', route: 'Oral', dose: '5 mg', frequency: 'Once daily', indication: '', source: 'Patient' };
    const nurse = app.client(), student = app.client();
    await nurse('/session', 'POST', { userId: 'demo-jaana', password: demoPassword });
    await student('/session', 'POST', { userId: 'demo-kai', password: demoPassword });
    for (const client of [app.request, nurse, student]) await breakGlass(client, nora);
    assert.equal((await nurse('/medications', 'POST', { patientId: maya, drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours', indication: 'Pain' })).status, 403, 'Nurses do not prescribe');
    assert.equal((await nurse('/medications/med-enoxaparin/stop', 'POST', { reason: 'x' })).status, 403);
    assert.equal((await nurse('/home-medications', 'POST', { ...home, source: 'New prescription' })).status, 403, 'A new prescription needs a prescriber');
    assert.equal((await student('/home-medications', 'POST', home)).status, 403, 'Students only read');
    assert.equal((await nurse('/home-medications', 'POST', { ...home, times: ['08:00'] })).status, 400, 'Home entries have no administration times');
    let response = await nurse('/home-medications', 'POST', home);
    assert.equal(response.status, 200, 'Nurses record the medication history');
    const entry = record(response, nora).homeMedications[0];
    assert.deepEqual([entry.id, entry.status, entry.source, entry.recordedBy], ['HOME-000001', 'Taking', 'Patient', 'Jaana Ilves']);
    assert.equal((await app.request('/home-medications', 'POST', home)).data.code, 'duplicate');

    response = await app.request(`/home-medications/${entry.id}`, 'PUT', { expectedVersion: 1, ...home, dose: '10 mg', indication: 'Hypertension', source: 'New prescription', changeReason: 'Dose increased after review' });
    assert.deepEqual([record(response, nora).homeMedications[0].dose, record(response, nora).homeMedications[0].updatedBy], ['10 mg', 'Andres Mägi']);
    assert.equal((await nurse(`/home-medications/${entry.id}/stop`, 'POST', { expectedVersion: 1, reason: 'x' })).status, 403, 'A prescribed home medicine is stopped by a doctor');
    response = await app.request(`/home-medications/${entry.id}/stop`, 'POST', { expectedVersion: 2, reason: 'Blood pressure low' });
    assert.deepEqual([record(response, nora).homeMedications[0].status, record(response, nora).homeMedications[0].stopReason], ['Stopped', 'Blood pressure low']);
    assert.equal((await app.request(`/home-medications/${entry.id}/stop`, 'POST', { expectedVersion: 3, reason: 'Again' })).status, 409);
    let history = (await app.request(`/patients/${nora}/history`)).data.history;
    assert.deepEqual(history.slice(0, 3).map(item => item.action), ['homeMedication.stopped', 'homeMedication.changed', 'homeMedication.recorded']);
    response = await app.request(`/revisions/${history[0].id}/revert`, 'POST', {});
    assert.equal(record(response, nora).homeMedications[0].status, 'Taking', 'Undoing a stop restores the entry');

    // Source entries change like saved ones.
    response = await app.request('/home-medications/home-maya-ibuprofen/stop', 'POST', { expectedVersion: 1, reason: 'Stopped on admission: abnormal liver results' });
    assert.equal(record(response).homeMedications.find(item => item.id === 'home-maya-ibuprofen').status, 'Stopped');

    // Import from the September stay: one transaction, validated item by item.
    const imports = { patientId: maya, source: 'previous', target: 'hospital' };
    assert.equal((await nurse('/medications/import', 'POST', { ...imports, ids: ['prev-paracetamol'] })).status, 403);
    const before = (await app.request()).data.records;
    assert.equal((await app.request('/medications/import', 'POST', { ...imports, ids: ['prev-paracetamol', 'prev-ondansetron'] })).data.code, 'duplicate');
    assert.deepEqual((await app.request()).data.records, before, 'A failing import records nothing');
    assert.equal((await app.request('/medications/import', 'POST', { ...imports, ids: ['med-amlodipine'] })).status, 400, 'Only listed candidates import');
    assert.equal((await app.request('/medications/import', 'POST', { ...imports, source: 'visit-july', ids: ['prev-paracetamol'] })).status, 400);
    response = await app.request('/medications/import', 'POST', { ...imports, ids: ['prev-paracetamol', 'prev-fluids'] });
    assert.equal(response.status, 200);
    const imported = record(response).medications.filter(item => item.importedFrom);
    assert.deepEqual(imported.map(item => [item.name, item.status, item.encounterId, item.importedFrom.id]), [['Paracetamol', 'Active', 'current', 'prev-paracetamol'], ['Sodium chloride 0.9%', 'Active', 'current', 'prev-fluids']]);
    assert.deepEqual(imported[1].infusion, { unit: 'mL/h', rate: 83, additives: [{ id: 'kcl', name: 'Potassium chloride 7.4%', amount: '20 mL', mmol: 20 }] });
    history = (await app.request(`/patients/${maya}/history`)).data.history;
    assert.deepEqual(history.slice(0, 2).map(item => [item.action, item.canRevert]), [['medication.imported', true], ['medication.imported', true]]);
    response = await app.request(`/revisions/${history[0].id}/revert`, 'POST', {});
    assert.equal(record(response).medications.find(item => item.id === imported[1].id).status, 'Entered in error');

    // At discharge, hospital prescriptions go onto the home list.
    response = await app.request('/medications/import', 'POST', { patientId: maya, source: 'current', target: 'home', ids: ['med-enoxaparin'] });
    const discharge = record(response).homeMedications.at(-1);
    assert.deepEqual([discharge.name, discharge.source, discharge.importedFrom], ['Enoxaparin', 'New prescription', { source: 'current', id: 'med-enoxaparin' }]);
    await app.request('/reset', 'POST', { reason: 'Test reset' });
    response = await app.request();
    assert.deepEqual(record(response).homeMedications.map(item => [item.id, item.status]), [['home-maya-amlodipine', 'Taking'], ['home-maya-omeprazole', 'Taking'], ['home-maya-ibuprofen', 'Taking']], 'Reset restores the source list');
    assert.deepEqual(record(response, nora).homeMedications, []);
  } finally { await app.close(); }
});

test('medication administration and infusion changes require an appropriate clinical profession', async () => {
  const app = await fixture();
  try {
    const infusion = { patientId: leo, medicationId: 'leo-fluids', action: 'started', time: '2026-12-04T08:00:00.000Z' };
    const dose = { patientId: maya, medicationId: 'med-amlodipine', doseId: 'med-amlodipine@2026-12-04T08:00', action: 'given', time: '2026-12-04T06:20:00.000Z' };
    const batch = { patientId: maya, action: 'given', time: dose.time, items: [{ medicationId: dose.medicationId, doseId: dose.doseId }] };
    assert.equal((await app.request('/infusions', 'POST', infusion)).status, 200);
    const revision = (await app.request(`/patients/${leo}/history`)).data.history[0];
    assert.equal(revision.canRevert, true);
    const before = (await app.request()).data;
    for (const userId of ['demo-kai', 'demo-katrin', 'demo-indrek', 'demo-anneli']) {
      const request = app.client();
      await request('/session', 'POST', { userId, password: demoPassword });
      assert.equal((await request(`/patients/${leo}/access`, 'POST', { reason: { kind: 'consultation' } })).status, 200, 'The permission check follows explicitly logged chart access');
      for (const [route, body] of [['/doses', dose], ['/doses/batch', batch], ['/infusions', infusion]]) {
        assert.equal((await request(route, 'POST', body)).status, 403, `${userId} ${route}`);
      }
      assert.equal((await request(`/patients/${leo}/history`)).data.history[0].canRevert, false, userId);
      assert.equal((await request(`/revisions/${revision.id}/revert`, 'POST', {})).status, 403, userId);
    }
    assert.deepEqual(workspaceContent((await app.request()).data), workspaceContent(before), 'Rejected attempts change neither data nor audit history');
    for (const userId of ['demo-andres', 'demo-rasmus', 'demo-jaana']) {
      await app.request('/reset', 'POST', { reason: 'Test reset' });
      const request = app.client();
      await request('/session', 'POST', { userId, password: demoPassword });
      assert.equal((await request('/doses', 'POST', dose)).status, 200, userId);
      assert.equal((await request('/infusions', 'POST', infusion)).status, 200, userId);
      const history = (await request(`/patients/${leo}/history`)).data.history;
      assert.equal(history[0].canRevert, true, userId);
      assert.equal((await request(`/revisions/${history[0].id}/revert`, 'POST', {})).status, 200, userId);
    }
  } finally { await app.close(); }
});

test('EHR API records infusion starts, titration, bag changes and stops with ordered undo', async () => {
  const app = await fixture();
  try {
    const record = (response, id = leo) => response.data.records.find(item => item.patient.id === id);
    const entry = (action, time, extra = {}) => ({ patientId: leo, medicationId: 'leo-fluids', action, time, ...extra });
    const nurse = app.client();
    await nurse('/session', 'POST', { userId: 'demo-jaana', password: demoPassword });
    assert.equal((await nurse('/infusions', 'POST', entry('started', '2026-12-04T08:00:00.000Z'), 'laboratory')).status, 403);
    assert.equal((await nurse('/infusions', 'POST', entry('bag', '2026-12-04T08:00:00.000Z'))).status, 400, 'Not running yet');
    let response = await nurse('/infusions', 'POST', entry('started', '2026-12-04T08:00:00.000Z'));
    assert.equal(response.status, 200, 'Nurses run infusions');
    assert.deepEqual(record(response).infusionEvents.map(item => [item.id, item.action, item.rate, item.by]), [['INF-000001', 'started', 80, 'Jaana Ilves']]);
    response = await nurse('/infusions', 'POST', entry('bag', '2026-12-04T08:20:00.000Z', { reason: 'Line flushed' }));
    let history = (await nurse(`/patients/${leo}/history`)).data.history;
    assert.deepEqual(history.slice(0, 2).map(item => [item.action, item.canRevert]), [['infusion.bag', true], ['infusion.started', false]], 'Later entries are undone first');
    response = await nurse(`/revisions/${history[0].id}/revert`, 'POST', {});
    assert.equal(record(response).infusionEvents[1].status, 'Entered in error');
    history = (await nurse(`/patients/${leo}/history`)).data.history;
    assert.ok(history.find(item => item.action === 'infusion.started').canRevert, 'The start becomes the latest valid entry');
    response = await nurse('/infusions', 'POST', entry('stopped', '2026-12-04T08:25:00.000Z'));
    assert.equal(response.status, 200);
    assert.equal((await nurse('/infusions', 'POST', { ...entry('started', '2026-12-04T08:26:00.000Z'), extra: 1 })).status, 400);
  } finally { await app.close(); }
});
