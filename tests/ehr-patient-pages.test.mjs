import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { completed } from '../server/ehr-profile.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { generateData } from '../scripts/ehr-generate.mjs';
import { deniedNotes } from '../ehr/note-access.js';
import { builtInRoles, resolveAccess } from '../ehr/permissions.js';

test('paged search, scoped chart reads and incremental note delivery across workers', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehr-pages-'));
  const databasePath = path.join(directory, 'clinic');
  const workers = [];
  t.after(async () => {
    for (const { server, api } of workers) {
      await new Promise(resolve => server.close(resolve));
      api.close();
    }
    await rm(directory, { recursive: true, force: true, maxRetries: 5 });
  });
  for (let i = 0; i < 2; i++) {
    const api = createEhrApi({ databasePath, deferStartup: true, background: i === 0 });
    const server = createServer((req, res) => api.handle(req, res));
    // Match scripts/serve.mjs across synchronous database setup between requests.
    server.keepAliveTimeout = 65000;
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    workers.push({ api, server });
  }
  for (const { api } of workers) api.start();
  const db = new PostgresDatabase(databasePath);
  try { generateData(db, { patients: 5 }); } finally { db.close(); }
  const id = 'GEN-000001', route = '/patients/' + id, chart = route + '/chart';
  const base = workers[0].api.workspace().records.find(record => record.patient.id === id);
  const code = base.patient.personalCode;
  function client() {
    let cookie;
    return async (worker, url, body, status = 200, headers = {}, method = body ? 'POST' : 'GET') => {
      const port = workers[worker].server.address().port;
      const response = await fetch('http://127.0.0.1:' + port + '/api/ehr' + url, {
        method, body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...headers, ...(cookie ? { Cookie: cookie } : {}) },
      });
      const data = await response.json();
      if (Array.isArray(status)) {
        assert(status.includes(response.status), url + ' ' + (data.error || ''));
        return { status: response.status, data };
      }
      assert.equal(response.status, status, url + ' ' + (data.error || ''));
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      return data;
    };
  }
  const doctor = client(), colleague = client();
  const picker = { kind: 'lab-browse', labRoute: 'in-house', filter: 'coagulation' };
  await doctor(0, '/catalogues/search', picker, 401);
  await doctor(0, chart, undefined, 401);
  const anonymous = await doctor(0, '/session', undefined, 200, { 'X-EHR-Resume': 'current' });
  assert(!anonymous.currentUser);
  assert(Array.isArray(anonymous.accounts));
  for (const [request, userId] of [[doctor, 'demo-andres'], [colleague, 'demo-siim']]) {
    const session = await request(0, '/session/id-card', { userId }, 200, { 'X-EHR-Session-Only': '1' });
    assert.equal(session.userId, userId);
    assert(!session.records);
    for (const resume of ['current', session.session.sessionId]) {
      const restored = await request(1, '/session', undefined, 200, { 'X-EHR-Resume': resume });
      assert.equal(restored.currentUser.id, userId);
      assert.equal(restored.session.accessVersion, session.session.accessVersion);
      assert(!('accounts' in restored) && !('demoPassword' in restored));
    }
    const changed = await request(0, '/session', undefined, 200, { 'X-EHR-Resume': 'previous-login' });
    assert(Array.isArray(changed.accounts), 'A changed session must still be able to display the sign-in form');
  }
  await doctor(1, '/patients?limit=101', undefined, 400);
  await doctor(1, '/patients?offset=-1', undefined, 400);
  await doctor(0, route + '/notes', undefined, 403);
  await doctor(0, route + '/stays', undefined, 403);
  await doctor(1, route + '/stays?status=unknown', undefined, 400);
  await doctor(1, route + '/stays?limit=0', undefined, 400);
  await doctor(0, '/patients/DEMO-2048/stays?after=unknown', undefined, 400);
  const stayPage = await doctor(1, '/patients/DEMO-2048/stays');
  assert.deepEqual(stayPage.stays.map(row => row.id), ['previous']);
  assert(!('reason' in stayPage.stays[0]));
  assert.equal(stayPage.nextAfter, null);
  await doctor(0, route + '/notes?before=0', undefined, 400);
  await doctor(0, route + '/notes?order=unknown', undefined, 400);
  await doctor(0, '/patients?field=name&q=ab', undefined, 400);
  await doctor(0, '/patients?field=unknown&q=case', undefined, 400);
  await doctor(0, '/wards/unknown/patients', undefined, 403);
  await doctor(0, '/wards/4b/patients?limit=101', undefined, 400);
  await doctor(0, '/patients?field=dob&q=31.02.1980', undefined, 400);
  const number = encodeURIComponent(base.encounters[0].id);
  assert.deepEqual((await doctor(0, '/patients?field=encounter&q=' + number)).patients, []);
  const clinicalReads = [], chartBatches = [];
  let duringPrefetch, beforeOpeningCommit;
  const original = PostgresDatabase.prototype.query;
  const trace = t.mock.method(PostgresDatabase.prototype, 'query', function (sql, ...args) {
    if (args[1] === 'opening' && beforeOpeningCommit) {
      const concurrent = beforeOpeningCommit;
      beforeOpeningCommit = null;
      return concurrent().then(() => original.call(this, sql, ...args));
    }
    if (/^SELECT .+ FROM "?(patients|encounters|notes|imaging_reports|lab_results)"? ORDER BY rowid$/i.test(sql)) clinicalReads.push(sql);
    if (sql.includes("SELECT 'notes' AS source") && sql.includes("SELECT 'lab_results' AS source")) chartBatches.push(args[0]);
    if (args[1] === 'read' && duringPrefetch && (sql.includes('AS source') || sql.includes("name='charts'"))) {
      const concurrent = duringPrefetch;
      duringPrefetch = null;
      return original.call(this, sql, ...args).then(async result => {
        await concurrent();
        return result;
      });
    }
    return original.call(this, sql, ...args);
  });
  assert.equal((await doctor(1, '/patients?q=' + id)).patients[0].id, id);
  assert.equal((await doctor(1, '/patients?limit=2')).nextOffset, 2);
  assert.deepEqual((await doctor(1, '/patients?q=' + base.encounters[0].id)).patients, []);
  await doctor(1, '/patients/GEN-missing/chart', undefined, 404);
  await doctor(1, chart, undefined, 403);
  const brief = { 'X-EHR-Chart-Sections': 'summary' };
  const searchStart = trace.mock.callCount();
  const prices = await doctor(1, '/catalogues/search', picker);
  assert.ok(prices.rows.length);
  assert.ok(!trace.mock.calls.slice(searchStart).some(call =>
    /\b(patients|encounters|lab_results|notes|imaging_reports|icu_stays|operations)\b/i.test(call.arguments[0])),
  'Browsing lab prices should not assemble a clinical workspace');
  await doctor(1, chart, undefined, 403, brief);
  await doctor(1, chart, undefined, 400, { 'X-EHR-Chart-Sections': 'bad' });
  assert.deepEqual(clinicalReads, [], 'Cold directory and chart requests do not read entire clinical tables');
  const first = await doctor(0, '/patients?q=GEN-*&limit=3');
  assert.equal(first.nextOffset, 3);
  assert.deepEqual(Object.keys(first.patients[0]).sort(), ['id','initials','name']);
  const next = await doctor(1, '/patients?q=GEN-*&limit=3&offset=3');
  assert.equal(next.nextOffset, null);
  assert.equal(new Set([...first.patients, ...next.patients].map(item => item.id)).size, 5);
  const before = await doctor(1, '/workspace');
  assert.equal(before.labOverview, undefined);
  const { labOverview } = await doctor(1, '/workspace', undefined, 200, brief);
  assert.deepEqual({ ...labOverview.small.coagulation, groups: labOverview.groups }, prices);
  clinicalReads.length = 0;
  const poll = { 'X-EHR-Workspace-Version': before.workspaceTag };
  const checked = await doctor(0, '/workspace', undefined, 200, poll);
  // A minute boundary can legitimately expire the first validator.
  if (!checked.unchanged) {
    poll['X-EHR-Workspace-Version'] = checked.workspaceTag;
    assert((await doctor(1, '/workspace', undefined, 200, poll)).unchanged);
  }
  await doctor(1, chart, undefined, 403);
  // a whole personal code finds the directory row (name only, chart still 403); a partial code finds nothing.
  assert.deepEqual((await doctor(1, '/patients?q=' + code)).patients.map(item => item.id), [id]);
  assert.deepEqual((await doctor(1, '/patients?q=' + code.slice(0, 7))).patients, []);
  // A queued access log entry must not stall unrelated reads on this worker.
  const writer = new PostgresDatabase(databasePath);
  writer.exec('BEGIN');
  writer.prepare('SELECT pg_advisory_xact_lock(hashtext(?),hashtext(?))').get('demo-andres', id);
  const received = once(workers[1].server, 'request');
  const pending = doctor(1, route + '/access', { reason: { kind: 'treatment' } }, 200, { 'X-EHR-Chart-Only': '1' });
  try {
    await received;
    const search = await doctor(1, '/patients?q=' + code);
    assert.deepEqual(search.patients.map(item => Object.keys(item).sort()), [['id', 'initials', 'name']], 'An uncommitted opening grants no access beyond the directory row');
  } finally { writer.exec('ROLLBACK'); writer.close(); }
  assert.equal((await pending).repeat, false);
  assert.equal((await doctor(0, '/patients?q=' + code)).patients[0].id, id);
  const granted = await doctor(1, '/workspace', undefined, 200, poll);
  clinicalReads.length = 0;
  assert.deepEqual((await doctor(1, '/patients?q=' + base.encounters[0].id)).patients.map(row => row.id), [id]);
  assert.notEqual(granted.workspaceTag, before.workspaceTag);
  const opened = await doctor(1, chart);
  assert.equal(opened.record.patient.id, id);
  const assembled = trace.mock.calls.findLast(call => call.arguments[2] === 'read' && call.arguments[0].includes("'visits' AS source"));
  assert(assembled && ['visits', 'layouts', 'patient', 'medications', 'lab_results', 'teamwork_records']
    .every(key => assembled.arguments[0].includes(`'${key}' AS source`)), 'Chart inputs use one independent snapshot');
  assert(assembled.arguments[0].includes("'chart_incidents' AS source") && !assembled.arguments[0].includes("'incidents' AS source")
    && /FROM "incidents" WHERE ehr_text\(data,'\$\.patientId'\) = ANY\(ARRAY\[\$1::text\]/.test(assembled.arguments[0]), 'A chart reads only its patient’s incident reports');
  chartBatches.length = 0;
  let measured;
  const observe = row => { if (row.key === 'POST patients/access') measured = row; };
  completed.subscribe(observe);
  let reopened;
  try {
    reopened = await doctor(0, route + '/access', { reason: { kind: 'treatment' } }, 200, { 'X-EHR-Chart-Only': '1' });
  } finally { completed.unsubscribe(observe); }
  assert(measured.calls > 0 && measured.calls <= 10);
  assert.equal(measured.asyncCalls, measured.calls, 'No synchronous database call on a routine opening');
  assert.equal(reopened.repeat, true);
  assert(chartBatches.length <= 1 && chartBatches.every(ids => ids.length === 1 && ids[0] === id));
  assert.deepEqual(reopened.record, opened.record);
  assert(!opened.records);
  assert.deepEqual((await doctor(0, '/patients?field=encounter&q=' + number)).patients.map(row => row.id), [id]);
  const birth = await doctor(0, '/patients?field=dob&q=' + base.patient.dob);
  assert(birth.patients.some(row => row.id === id));
  const known = { 'X-EHR-Chart-Version': opened.version };
  const unchanged = await doctor(0, chart, undefined, 200, known);
  assert(unchanged.unchanged && !unchanged.record);
  chartBatches.length = 0;
  assert((await doctor(0, chart, undefined, 200, known)).unchanged);
  assert.deepEqual(chartBatches, [], 'An unchanged revision skips the clinical batch');
  const privateText = 'Fictional private note.';
  const note = { patientId: id, encounterId: base.encounters[0].id, kind: 'clinical', body: privateText, audience: 'author-and-named', allowedUserIds: [] };
  const intervening = 'Fictional entry saved during chart assembly.';
  duringPrefetch = () => doctor(1, '/notes', { ...note, body: intervening }, 200, { 'X-EHR-Chart-Only': '1' });
  const updated = await doctor(0, chart, undefined, 200, known);
  assert(updated.record.notes.some(item => item.body === intervening), 'A concurrent save invalidates prefetched history');
  // A concurrent save for another chart holds a shared gate. It must not
  // block this note, but a second save for the same chart must wait.
  const gate = new PostgresDatabase(databasePath);
  let saved;
  try {
    gate.exec('BEGIN');
    gate.prepare('SELECT pg_advisory_xact_lock_shared(hashtext(?),hashtext(?))').get(gate.schema, 'clinical');
    gate.prepare('SELECT pg_advisory_xact_lock(hashtext(?),hashtext(?))').get(gate.schema + ':patient', 'GEN-000002');
    const isolated = await doctor(1, '/orders', { patientId: 'DEMO-2048', testIds: ['crp'], priority: 'routine', timing: 'now' }, 200, { 'X-EHR-Chart-Only': '1' });
    assert(isolated.orders.some(row => row.patientId === 'DEMO-2048'));
    saved = await doctor(0, '/notes', note, 200, { 'X-EHR-Chart-Only': '1' });
    gate.prepare('SELECT pg_advisory_xact_lock(hashtext(?),hashtext(?))').get(gate.schema + ':patient', id);
    const received = once(workers[1].server, 'request');
    const waiting = doctor(1, '/notes', { ...note, body: 'Concurrent fictional note.' }, 200, { 'X-EHR-Chart-Only': '1' });
    await received;
    assert.equal((await doctor(0, chart)).record.notes.length, saved.record.notes.length);
    gate.exec('ROLLBACK');
    saved = await waiting;
  } finally { if (gate.isTransaction) gate.exec('ROLLBACK'); gate.close(); }
  assert(!saved.records);
  const fresh = await doctor(1, chart, undefined, 200, known);
  assert.notEqual(fresh.version, opened.version);
  assert.deepEqual(fresh.record, saved.record);
  const added = fresh.record.notes.find(item => item.body === privateText);
  assert(added && fresh.record.events.some(item => item.noteId === added.id));
  assert.deepEqual(clinicalReads, [], 'Chart-only note writes and refreshes stay patient scoped');

  const workspace = await doctor(1, '/workspace', undefined, 200, { 'X-EHR-Workspace-Version': granted.workspaceTag });
  assert.notEqual(workspace.workspaceTag, granted.workspaceTag);
  assert.deepEqual(fresh.record, workspace.records.find(record => record.patient.id === id));
  const validate = async request => {
    const data = await request(0, '/workspace?patient=' + encodeURIComponent(id), undefined, 200,
      { 'X-EHR-Workspace-Check': 'access', 'X-EHR-Chart-Sections': 'summary' });
    assert(!data.demoUsers && !data.orders);
    const row = data.records.find(record => record.patient.id === id);
    assert(!row.notes);
    return row;
  };
  assert((await validate(doctor)).noteIds.includes(added.id));
  assert.deepEqual(await validate(colleague), { patient: { id }, restricted: true });
  await colleague(1, chart, undefined, 403, known);
  await colleague(1, route + '/access', { reason: { kind: 'treatment' } });
  const scoped = await colleague(0, chart);
  assert(!JSON.stringify(scoped).includes(privateText));
  assert(!scoped.record.events.some(item => item.noteId === added.id));
  assert(!(await validate(colleague)).noteIds.includes(added.id), 'A chart grant does not grant access to a private note');
  const mine = await doctor(0, route + '/notes?limit=1');
  assert.equal(mine.notes.length, 1);
  assert(mine.nextBefore);
  const earlier = await doctor(1, route + '/notes?limit=1&before=' + mine.nextBefore);
  assert.equal(earlier.notes[0].id, added.id);
  assert(!JSON.stringify(await colleague(0, route + '/notes')).includes(privateText));
  const chronological = [];
  let cursor;
  do {
    const page = await doctor(0, route + '/notes?order=event&limit=2' + (cursor ? '&before=' + cursor : ''));
    chronological.push(...page.notes);
    cursor = page.nextBefore;
    assert(chronological.length <= fresh.record.notes.length);
  } while (cursor);
  const byTime = notes => notes.map(note => Date.parse(note.eventTime || note.time));
  assert.deepEqual(byTime(chronological), byTime(fresh.record.notes).sort((a, b) => b - a));
  assert.deepEqual(chronological.find(note => note.id === added.id), added);
  const references = await doctor(1, route + '/notes?order=event&view=references&limit=2');
  assert.deepEqual(references.notes.map(note => note.id), chronological.slice(0, 2).map(note => note.id));
  assert(references.notes.every(note => !('body' in note) && !('author' in note)));
  assert(!JSON.stringify(await colleague(0, route + '/notes?order=event')).includes(privateText));
  // A large historical directory must not become a browser-side chart cache.
  const history = new PostgresDatabase(databasePath);
  try {
    history.exec(`INSERT INTO patients (id,data)
      SELECT id,json_build_object('id',id,'name','Training registration '||id,'initials','T',
        'location',json_build_object('setting','Inpatient','ward','Ward 4B','bed',null),'allergies','[]'::json,'conditions','[]'::json)::text
      FROM (SELECT 'REG-'||i AS id FROM generate_series(1000000,1000004) i) p;
      INSERT INTO patients (id,data)
      SELECT id,json_build_object('id',id,'name','Fictional '||id,'initials','F','location',json_build_object('setting','Not in care'))::text
      FROM (SELECT 'ARCH-' || i AS id FROM generate_series(1,120) i) p ORDER BY id;
      UPDATE patients SET data=jsonb_set(data::jsonb,'{personalCode}','"38001085718"')::text WHERE id='ARCH-1';
      UPDATE patients SET data=jsonb_set(data::jsonb,'{dob}','"1980-03-04"')::text WHERE id LIKE 'ARCH-%';
      INSERT INTO referrals(id,data) VALUES ('REF-OLD','{"id":"REF-OLD","patientId":"ARCH-11","requesterId":"demo-andres","targetType":"colleague","targetId":"demo-siim","status":"Declined","version":2}');
      INSERT INTO transports(id,data) VALUES ('TR-OLD','{"id":"TR-OLD","patientId":"ARCH-12","status":"Booked","version":1,"timeline":[]}');
      INSERT INTO encounters(id,patient_id,data) VALUES ('STAY-OLD','ARCH-13','{"id":"STAY-OLD","type":"Inpatient","status":"Completed","start":"2025-01-01T10:00:00Z","end":"2025-01-02T10:00:00Z","dischargedBy":"Demo doctor"}');
      INSERT INTO encounters(id,patient_id,data)
        SELECT 'VISIT-'||i,'ARCH-14',json_build_object('id','VISIT-'||i,'type','Outpatient','status','Completed',
          'start','2026-11-30T22:30:00Z','end','2026-11-30T22:45:00Z')::text FROM generate_series(1,120) i`);
  } finally { history.close(); }
  clinicalReads.length = 0;
  assert(!workers[0].api.workspace().records.some(record => record.patient.id === 'ARCH-1'));
  const firstView = await doctor(0, '/workspace');
  assert(firstView.directoryPaged);
  assert(!firstView.records.some(record => record.patient.id === 'ARCH-1'));
  assert(firstView.referrals.some(row => row.id === 'REF-OLD'), 'A declined referral remains visible to its requester');
  assert(firstView.records.find(record => record.patient.id === 'ARCH-12')?.restricted, 'A pending trip does not grant access');
  assert(firstView.records.some(record => record.patient.id === 'ARCH-13'), 'An unfinished local discharge stays in the worklist');
  assert(!firstView.records.some(record => record.patient.id === 'ARCH-14'));
  const booking = await doctor(1, '/appointments', { patientId: 'DEMO-2048', templateId: 'TPL-ELENA-IM',
    start: '2026-12-07T08:00:00+02:00', priority: 'Routine', visitType: 'Follow-up visit', reason: 'Demo' }, 409);
  assert.equal(booking.code, 'volume_blocked', 'December includes completed visits outside the workspace after midnight in Tallinn');
  const service = await doctor(0, '/billing/services', { patientId: 'DEMO-2048', encounterId: 'current', serviceId: 'visit-outpatient',
    date: '2026-12-01', quantity: 1, minutes: 20, site: 'central', study: false, data: {} }, 409);
  assert.equal(service.code, 'volume_blocked');
  await doctor(1, '/referrals/REF-OLD/acknowledge', { expectedVersion: 2 });
  assert(!(await doctor(0, '/workspace')).records.some(record => record.patient.id === 'ARCH-11'));
  const selected = await doctor(1, '/workspace?patient=ARCH-1', undefined, 200, { 'X-EHR-Workspace-Version': firstView.workspaceTag });
  assert(selected.records.find(record => record.patient.id === 'ARCH-1')?.restricted);
  assert(!selected.records.some(record => record.patient.id === 'ARCH-10'));
  await doctor(1, '/notes/' + added.id + '/addendum', { body: 'Fictional additional information.' });
  const duplicate = await doctor(1, '/patients', { name: 'Fictional duplicate', personalCode: '38001085718' }, 409);
  assert.equal(duplicate.patientId, 'ARCH-1');
  await doctor(1, '/patients/ARCH-1/history', undefined, 403);
  await doctor(1, '/patients/ARCH-1/access', { reason: { kind: 'treatment' } });
  chartBatches.length = 0;
  assert.deepEqual((await doctor(0, '/patients?q=03.02.1901')).patients, []);
  assert.equal(chartBatches.length, 0, 'An unmatched local date must not load every chart with a birth date');
  const birthMatches = (await doctor(0, '/patients?q=04%2F03%2F1980')).patients;
  assert(birthMatches.some(row => row.id === 'ARCH-1'));
  assert(!birthMatches.some(row => row.id === 'ARCH-10' || row.dob));
  assert.equal(chartBatches.length, 0, 'Matching dates use batch access checks without chart bodies');
  await doctor(0, '/billing/debt/ARCH-1', {});
  await doctor(1, '/patients/ARCH-1/history');
  await doctor(1, '/patients/ARCH-1/hl7');
  const bundle = await doctor(1, '/fhir/Patient?identifier=38001085718');
  assert.equal(bundle.total, 1);
  assert.equal(bundle.entry[0].resource.id, 'ARCH-1');
  assert.deepEqual(clinicalReads, [], 'Browser requests leave historical charts in PostgreSQL');
  const names = await doctor(1, '/patients?field=name&q=aining%20regist');
  assert(names.patients.some(row => row.id === 'REG-1000000'));
  const page = await doctor(0, '/wards/4b/patients?limit=3');
  assert.equal(page.patients.length, 3);
  assert(page.nextAfter);
  const more = await doctor(1, '/wards/4b/patients?limit=3&after=' + page.nextAfter);
  assert(more.patients.length && more.patients.every(row => page.patients.every(first => first.id !== row.id)));
  assert(!JSON.stringify(page).includes(privateText));
  const order = await doctor(0, '/orders', { patientId: 'REG-1000000', testIds: ['crp'], priority: 'routine', timing: 'now' }, 200, { 'X-EHR-Chart-Only': '1' });
  assert.equal(order.record.patient.id, 'REG-1000000');
  assert(order.orders.length && order.orders.every(row => row.patientId === 'REG-1000000'));
  assert(!order.records);
  // Two staff submit against the same revision through different API instances.
  const race = async (path, changes) => {
    const replies = await Promise.all([doctor, colleague].map((request, worker) =>
      request(worker, path, changes[worker], [200, 409], {}, 'PUT')));
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
    const conflict = replies.find(r => r.status === 409).data;
    assert.equal(conflict.code, 'version_conflict');
    assert.equal(conflict.current.version, 2);
    return conflict.current;
  };
  const home = { patientId: id, drugId: 'amlodipine', dose: '5 mg', route: 'Oral', frequency: 'Once daily', source: 'Patient', indication: 'Fictional example' };
  const other = new PostgresDatabase(databasePath);
  other.exec('BEGIN');
  other.prepare('SELECT pg_advisory_xact_lock_shared(hashtext(?),hashtext(?))').get(other.schema, 'clinical');
  other.prepare('SELECT pg_advisory_xact_lock(hashtext(?),hashtext(?))').get(other.schema + ':patient', 'GEN-000002');
  try {
    await doctor(0, '/home-medications', home);
    const medicine = (await doctor(0, chart)).record.homeMedications.find(item => item.drugId === home.drugId);
    const homePath = '/home-medications/' + medicine.id;
    await doctor(0, homePath + '/stop', { reason: 'Missing version' }, 400);
    const winner = await race(homePath, ['First edit', 'Second edit'].map(indication =>
      ({ ...home, indication, expectedVersion: medicine.version, changeReason: 'Fictional review' })));
    assert.equal((await colleague(1, chart)).record.homeMedications.find(row => row.id === medicine.id).indication, winner.indication);
    await doctor(0, homePath + '/hold', { reason: 'Stale hold', expectedVersion: 1 }, 409);
    const draft = { sign: false, sections: { course: 'Original' }, diagnosisIds: [], labIds: [], imagingIds: [] };
    await doctor(0, '/discharge-documents', { ...draft, patientId: id, kind: 'epicrisis', encounterId: base.encounters[0].id });
    const summary = (await doctor(0, chart)).record.dischargeDocuments.find(doc => doc.kind === 'epicrisis');
    const latest = await race('/discharge-documents/' + summary.id,
      ['First course', 'Second course'].map(course => ({ ...draft, sections: { course }, expectedVersion: summary.version })));
    assert.equal((await doctor(0, chart)).record.dischargeDocuments.find(doc => doc.id === summary.id).sections.course, latest.sections.course);
  } finally { other.exec('ROLLBACK'); other.close(); }
  const lab = client();
  await lab(0, '/session/id-card', { userId: 'demo-anneli' }, 200, { 'X-EHR-Session-Only': '1' });
  await lab(0, '/wards/4b/patients', undefined, 403);
  assert(workers[0].api.integrity().chart_access.intact);
  const historyDb = new PostgresDatabase(databasePath);
  try {
    const seed = { ...base.notes[0], patientId: id, status: 'Signed', audience: 'all-clinical', allowedUserIds: [] };
    const insert = historyDb.prepare('INSERT INTO notes(id,data) VALUES (?,?)');
    for (let n = 0; n < 30; n++) {
      const key = 'OLD-FICTIONAL-' + n;
      insert.run(key, JSON.stringify({ ...seed, id: key, time: '2021-03-04T08:00:00Z', body: 'Older training entry ' + n }));
    }
    const restrictedNote = { ...seed, id: 'OLD-RESTRICTED', authorId: 'fictional-configured-psychiatrist', kind: 'clinical',
      time: '2020-03-04T08:00:00Z', eventTime: null, body: 'Fictional restricted narrative', sourceServices: ['psychiatry'] };
    const restrictedCopy = { ...restrictedNote, id: 'OLD-RESTRICTED-COPY', authorId: 'demo-andres', sourceServices: undefined,
      copiedFrom: { id: restrictedNote.id, author: 'Fictional author' } };
    insert.run(restrictedNote.id, JSON.stringify(restrictedNote));
    insert.run(restrictedCopy.id, JSON.stringify(restrictedCopy));
    historyDb.prepare(`INSERT INTO lab_results(id,data)
      SELECT 'L-'||n,json_build_object('id','L-'||n,'patientId',?::text,'status','Released',
        'time', '2022-01-01T10:00:00Z','label','Training panel '||n,'values',
        CASE WHEN n=1 THEN '{"sodium":110}'::json WHEN n=2 THEN '{"hb":145}'::json
          ELSE '{"sodium":139}'::json END)::text FROM generate_series(1,45) n`).run(id);
    historyDb.prepare(`INSERT INTO encounters(id,patient_id,data)
      SELECT 'OLD-'||n,?1,json_build_object('id','OLD-'||n,'patientId',?1::text,'status','Completed',
        'start','2022-01-01T10:00:00Z','end','2022-01-01T11:00:00Z','reason','Previous visit '||n)::text
        FROM generate_series(1,15) n`).run(id);
    const small = await doctor(1, chart, undefined, 200, brief);
    const batch = await trace.mock.calls.findLast(call => call.arguments[2] === 'read' && call.arguments[0].includes('ehr:"summary"')).result;
    const deferredRestricted = batch.rows.filter(row => row.source === 'notes').map(row => JSON.parse(row.data))
      .filter(note => [restrictedNote.id, restrictedCopy.id].includes(note.id));
    assert.equal(deferredRestricted.length, 2);
    assert(deferredRestricted.every(note => note.deferred && !note.body));
    const office = resolveAccess(['records-office'], builtInRoles);
    const denied = deniedNotes({ records: [{ notes: deferredRestricted }] }, office);
    assert.deepEqual(denied, new Set([restrictedNote.id, restrictedCopy.id]));
    const labs = batch.rows.filter(row => row.source === 'lab_results').map(row => JSON.parse(row.data));
    assert.equal(labs.length, 27, 'PostgreSQL sends the recent 25, older critical result and key comparison');
    assert(small.labResults.some(row => row.id === 'L-1') && small.labResults.some(row => row.id === 'L-2'));
    assert.equal(small.record.deferredHistory.labs, 45);
    assert(!JSON.stringify(small).includes('_summaryTotal'));
    assert(!batch.rows.some(row => row.source === 'visits' && JSON.parse(row.detail.data).reason === 'Previous visit 1'),
      'Earlier visit narratives stay in PostgreSQL');
    const expanded = await doctor(1, chart, undefined, 200, { 'X-EHR-Chart-Sections': 'labs,visits' });
    assert.equal(expanded.labResults.length, 45);
    assert(expanded.record.encounters.some(row => row.reason === 'Previous visit 1'));
    const part = await trace.mock.calls.findLast(call => call.arguments[2] === 'read' && call.arguments[0].includes('ehr:"sections"')).result;
    assert(!part.rows.some(row => row.source === 'notes' && JSON.parse(row.data).body === 'Older training entry 0'),
      'Laboratory and visit expansion still defers earlier notes');
    const full = await doctor(0, chart, undefined, 200, { 'X-EHR-Chart-Sections': 'notes', 'X-EHR-Chart-Version': small.version });
    await doctor(0, chart);
    chartBatches.length = 0;
    historyDb.prepare('UPDATE patients SET data=data WHERE id=?').run('ARCH-1');
    await doctor(0, chart);
    assert.equal(chartBatches.length, 0, 'Another patient update keeps this chart cached');
    historyDb.prepare('UPDATE patients SET data=data WHERE id=?').run(id);
    await doctor(0, chart);
    assert.equal(chartBatches.length, 1, 'The same patient update invalidates this chart');
    chartBatches.length = 0;
    historyDb.exec('UPDATE ward_layouts SET data=data');
    await doctor(0, chart);
    assert.equal(chartBatches.length, 1, 'A shared layout change invalidates every chart');
    assert(!full.unchanged);
    assert.equal(small.record.deferredHistory.notes, full.record.notes.length);
    assert(!JSON.stringify(small).includes('Older training entry 0"'));
    assert(full.record.notes.some(n => n.body === 'Older training entry 0'));
    assert(!JSON.stringify(await colleague(1, chart, undefined, 200, brief)).includes(privateText));
    const latest = full.record.notes.find(n => n.body === 'Older training entry 0');
    historyDb.prepare('UPDATE notes SET data=? WHERE id=?').run(JSON.stringify({ ...latest, body: 'Edited on another worker' }), latest.id);
    const updated = await doctor(0, chart, undefined, 200, { 'X-EHR-Chart-Sections': 'notes' });
    assert(updated.record.notes.some(n => n.body === 'Edited on another worker'));
    const changed = 'Fictional entry while the access transaction was queued.';
    beforeOpeningCommit = () => doctor(1, '/notes', { ...note, body: changed }, 200, { 'X-EHR-Chart-Only': '1' });
    const current = await doctor(0, route + '/access', { reason: { kind: 'treatment' } }, 200, { 'X-EHR-Chart-Only': '1' });
    assert(current.record.notes.some(row => row.body === changed), 'A queued opening cannot disclose its stale snapshot');
    assert.equal(current.repeat, true);
    assert(workers[0].api.integrity().chart_access.intact);
  } finally { historyDb.close(); }
  trace.mock.restore();
  await doctor(0, '/workspace?patient=', undefined, 400);
  await doctor(0, '/session/end', {});
  await doctor(1, chart, undefined, 401, known);
});
