import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openSecurity } from '../server/ehr-security.mjs';
function logDatabase() {
  const db = new PostgresDatabase(':memory:');
  openSecurity(db, ':memory:');
  db.exec('CREATE TABLE log_anchors(tbl text PRIMARY KEY, hash text)');
  return db;
}
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { createAccessLog } from '../server/ehr-access-log.mjs';
import { needsAccessReason, stayIdOf } from '../ehr/access-log.js';
import { seedTeams, seedAssignments } from '../ehr/care-teams.js';
import { patientRecords } from '../ehr/model.js';
import { demoPassword } from '../server/ehr-security.mjs';

const maya = 'DEMO-2048', nora = 'DEMO-2062';

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-access-'));
  const databasePath = path.join(directory, 'ehr');
  const api = createEhrApi({ databasePath });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  // One signed-in browser per demo user.
  async function as(userId) {
    let cookie;
    const request = async (route, method = 'GET', body, headers = {}) => {
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    await request('/session', 'POST', { userId: userId || 'demo-andres', password: demoPassword });
    return request;
  }
  const open = (request, patientId, reason) => request(`/patients/${patientId}/access`, 'POST', reason === undefined ? {} : { reason });
  return {
    as, open, databasePath, origin,
    async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); },
  };
}

test('recent charts persist per account and selected hospital without sharing or granting access', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-piret'), admin = await app.as();
    const at = hospital => ({ 'X-EHR-Hospital': hospital });
    const read = async (request, hospital) => (await request('/workspace', 'GET', undefined, hospital ? at(hospital) : {})).data.recentChartIds;
    const before = (await nurse('/workspace')).data;
    assert.deepEqual(before.recentChartIds, []);
    assert.equal((await nurse(`/patients/${maya}/access`, 'POST', {}, at('unknown'))).status, 400);
    assert.equal((await app.open(nurse, nora)).status, 400);
    assert.deepEqual(await read(nurse), []);
    assert.equal((await app.open(nurse, maya)).status, 200);
    const conditional = await nurse('/workspace', 'GET', undefined, { 'X-EHR-Workspace-Version': before.workspaceTag });
    assert.deepEqual(conditional.data.recentChartIds, [maya]);
    assert.deepEqual(await read(nurse, 'lakeside'), []);
    assert.equal((await nurse(`/patients/${maya}/access`, 'POST', {}, at('lakeside'))).data.repeat, true);
    assert.equal((await nurse(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } }, at('lakeside'))).status, 200);
    assert.deepEqual(await read(nurse, 'lakeside'), [nora, maya]);
    assert.equal((await nurse(`/patients/${maya}/access`, 'POST', {}, at('lakeside'))).data.repeat, true);
    assert.equal((await nurse('/session/end', 'POST', {})).status, 200);
    const again = await app.as('demo-piret');
    assert.deepEqual(await read(again), [maya]);
    assert.deepEqual(await read(again, 'lakeside'), [maya, nora]);
    const changed = await again('/profile', 'PUT', { hospitalId: 'lakeside', avatar: null }, at('central'));
    assert.deepEqual(changed.data.recentChartIds, [maya, nora], 'Changing the profile hospital selects its saved list');
    assert.deepEqual(await read(again), [maya, nora]);
    assert.deepEqual(await read(again, 'central'), [maya]);
    assert.deepEqual(await read(admin), []);
    assert.deepEqual(await read(admin, 'lakeside'), []);
    assert.equal((await admin('/admin/users/demo-piret', 'PUT', { role: 'nurse', admin: false, headOf: null, wardId: '3a' })).status, 200);
    assert.deepEqual(await read(again, 'central'), [], 'A newly restricted chart is omitted');
    assert.deepEqual(await read(again), [nora], 'Loss of access applies in every hospital');
    assert.equal((await app.open(again, maya)).status, 400);
  } finally { await app.close(); }
});

test('removing a recent shortcut affects only this account and hospital and preserves logged access', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-piret'), doctor = await app.as(), lab = await app.as('demo-anneli');
    const other = { 'X-EHR-Hospital': 'lakeside' };
    const read = async (request, headers) => (await request('/workspace', 'GET', undefined, headers)).data.recentChartIds;
    const remove = (request, body) => request('/profile/recent-charts', 'PUT', body);
    await app.open(nurse, maya);
    await nurse(`/patients/${maya}/access`, 'POST', {}, other);
    await app.open(doctor, maya);
    assert.equal((await remove(lab, { remove: maya })).status, 403);
    for (const body of [{}, { remove: '' }, { remove: [maya] }, { remove: maya, userId: 'demo-andres' }]) {
      assert.equal((await remove(nurse, body)).status, 400);
    }
    assert.deepEqual(await read(nurse), [maya]);
    assert.equal((await remove(nurse, { remove: maya })).status, 200);
    assert.deepEqual(await read(nurse), []);
    assert.deepEqual(await read(nurse, other), [maya]);
    assert.deepEqual(await read(doctor), [maya]);
    assert.equal((await app.open(nurse, maya)).data.repeat, true, 'The previous opening is still logged');
    assert.deepEqual(await read(nurse), [maya]);
  } finally { await app.close(); }
});

test('the hospital list keeps the latest 100 distinct openings even with a fixed clock', () => {
  const db = logDatabase();
  try {
    const log = createAccessLog(db, () => '2026-01-01T00:00:00.000Z');
    const user = { id: 'demo-andres', role: 'doctor', hospitalId: 'central' };
    const records = Array.from({ length: 101 }, (_, i) => ({ patient: { id: `test-${i}`, location: {} }, encounters: [] }));
    for (const { patient } of records) log.record(patient.id, { reason: { kind: 'treatment' } }, user, { records });
    assert.deepEqual(log.recentCharts(user.id, user.hospitalId), records.map(item => item.patient.id).reverse().slice(0, 100));
  } finally { db.close(); }
});

test('the assigned surgeon can open a pending or ongoing case without a ward assignment', () => {
  const surgeon = { id: 'demo-mart', role: 'doctor', wardId: '3a' };
  const record = patientRecords.find(item => item.patient.id === maya);
  const requiresReason = (status, surgeonId = surgeon.id, patientId = maya) => needsAccessReason(surgeon, record, {
    teams: seedTeams, assignments: seedAssignments, orIcu: { operations: [{ patientId, surgeonId, status }] },
  });
  for (const status of ['Requested', 'Approved', 'Scheduled', 'In progress']) assert.equal(requiresReason(status), false);
  for (const status of ['Cancelled', 'Completed']) assert.equal(requiresReason(status), true);
  assert.equal(requiresReason('Scheduled', 'demo-siim'), true);
  assert.equal(requiresReason('In progress', surgeon.id, nora), true);
});

test('a reason is needed outside the care team and the current ward', () => {
  const context = { teams: seedTeams, assignments: seedAssignments };
  const record = id => patientRecords.find(item => item.patient.id === id);
  assert.equal(needsAccessReason({ id: 'demo-andres', wardId: '3a' }, record(maya), context), false, 'Care team member');
  assert.equal(needsAccessReason({ id: 'demo-piret', wardId: '4b' }, record(maya), context), false, 'Works on the patient’s ward');
  assert.equal(needsAccessReason({ id: 'demo-piret', wardId: '4a' }, record(maya), context), true);
  // The infection control nurse works hospital-wide without a ward, but only for patients now in hospital.
  const signe = { id: 'demo-infection-nurse', role: 'nurse', specialty: 'Infection control' };
  assert.equal(needsAccessReason(signe, record(maya), context), false, 'Any inpatient');
  const outpatient = patientRecords.find(item => item.patient.location?.setting === 'Outpatient');
  assert.equal(needsAccessReason(signe, outpatient, context), true, 'Not outpatients');
  assert.equal(needsAccessReason({ ...signe, specialty: 'Wound care' }, record(maya), context), true, 'Other specialist nurses need a consultation or reason');
  // Doctors cover their department. Nursing responsibility follows the physical ward.
  assert.equal(needsAccessReason({ id: 'demo-piret', role: 'nurse', wardId: '4a' }, record(maya), context), true);
  for (const role of ['doctor', 'resident']) assert.equal(needsAccessReason({ id: 'demo-piret', role, wardId: '4a' }, record(maya), context), false, role);
  assert.equal(needsAccessReason({ id: 'demo-anneli', role: 'laboratory', wardId: '4a' }, record(maya), context), false, 'The laboratory can read its specimen work outside its ward');
  assert.equal(needsAccessReason({ id: 'demo-anneli', role: 'laboratory', wardId: '4a' }, { ...record(maya), events: [], imaging: [] }, context), true, 'An unrelated chart still needs a reason');
  const bank = { id: 'demo-anneli', role: 'laboratory', wardId: '4a' };
  const returned = status => ({ ...record(maya), events: [], imaging: [], bloodOrders: [{ status: 'Completed', unitsIssued: [{ status }] }] });
  assert.equal(needsAccessReason(bank, returned('Returned'), context), false, 'The blood bank can process a return without a separate lab order');
  assert.equal(needsAccessReason(bank, returned('Released to stock'), context), true, 'Release ends the work relationship');
  assert.equal(needsAccessReason({ id: 'demo-piret', role: 'nurse', wardId: '3a' }, record(maya), context), true, 'Another department');
  assert.equal(needsAccessReason({ id: 'demo-andres', wardId: '4b' }, record(nora), context), true, 'An outpatient has no ward');
  assert.equal(needsAccessReason({ id: 'demo-eleri', wardId: '3a' }, record(nora), context), false);
});

test('chart openings are logged lightly and repeats within 15 minutes collapse', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    assert.equal((await alex('/workspace')).status, 200);
    let response = await app.open(alex, maya);
    assert.equal(response.status, 200);
    const first = response.data.id;
    assert.match(first, /^ACC-\d+$/);
    assert.deepEqual(response.data, { id: first, repeat: false }, 'No workspace is returned');
    assert.deepEqual((await app.open(alex, maya)).data, { id: first, repeat: true });
    const second = (await app.open(alex, maya, { kind: 'treatment' })).data;
    assert.notEqual(first, second.id);
    assert.equal(second.repeat, false, 'A different reason is its own entry');
    const sam = await app.as('demo-siim');
    const third = (await app.open(sam, maya, { kind: 'consultation' })).data;
    assert.equal(third.repeat, false, 'Another person is logged separately');

    // Move the earlier openings 16 minutes into the past. Log rows are sealed: the server refuses edits, and an edit made
    // around it (here by dropping the guard) shows up in the integrity check.
    const before = (await alex('/admin/audit/verify')).data.chart_access;
    assert.equal(before.intact, true);
    const db = new PostgresDatabase(app.databasePath);
    try {
      assert.throws(() => db.exec('UPDATE chart_access SET data = data'), /cannot be changed/);
      assert.throws(() => db.exec('DELETE FROM chart_access'), /cannot be deleted/);
      db.exec('DROP TRIGGER protect_log ON chart_access');
      db.exec(`UPDATE chart_access SET data = jsonb_set(data::jsonb, '{seenAt}', to_jsonb(ehr_text(data, '$.seenAt')::bigint - ${16 * 60 * 1000}))::text`);
    } finally { db.close(); }
    const check = (await alex('/admin/audit/verify')).data.chart_access;
    assert.deepEqual([check.rows, check.intact, check.brokenAt], [before.rows, false, 1], 'The edit breaks the seal of the first changed row');
    const fourth = (await app.open(alex, maya, { kind: 'treatment' })).data;
    assert.equal(fourth.repeat, false);

    response = await alex(`/admin/audit?types=access&patient=${maya}`);
    assert.equal(response.status, 200);
    const openings = entries => entries.filter(item => item.action === 'chart.opened');
    assert.equal(response.data.entries.filter(item => item.action === 'record.workspace').length, 2);
    assert.deepEqual(openings(response.data.entries).map(entry => [entry.id, entry.userId, entry.role, entry.after]), [
      [fourth.id, 'demo-andres', 'doctor', { reason: 'treatment' }],
      [third.id, 'demo-siim', 'doctor', { reason: 'consultation' }],
      [second.id, 'demo-andres', 'doctor', { reason: 'treatment' }],
      [first, 'demo-andres', 'doctor', { reason: null }],
    ]);
    assert.ok(openings(response.data.entries).every(entry => entry.action === 'chart.opened' && entry.patientId === maya && entry.userName && entry.time));
    assert.deepEqual(openings((await alex('/admin/audit?types=access&user=demo-siim')).data.entries).map(entry => entry.id), [third.id]);

    // A log, not demo data: Reset demo keeps it.
    assert.equal((await alex('/reset', 'POST', { reason: 'Test reset' })).status, 200);
    assert.equal(openings((await alex('/admin/audit?types=access&patient=' + maya)).data.entries).length, 4);
  } finally { await app.close(); }
});

test('opening a chart outside the care team and ward requires a valid reason', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    assert.equal((await app.open(alex, nora)).status, 400);
    for (const reason of [{ kind: 'curiosity' }, { kind: 'other' }, { kind: 'other', text: '   ' }, { kind: 'treatment', text: 'x'.repeat(201) }, { kind: 'treatment', extra: true }, 'treatment']) {
      assert.equal((await app.open(alex, nora, reason)).status, 400, JSON.stringify(reason));
    }
    assert.equal((await alex(`/patients/${nora}/access`, 'POST', { reason: null, patientId: nora })).status, 400);
    assert.equal((await app.open(alex, 'DEMO-UNKNOWN', { kind: 'emergency' })).status, 400);
    let response = await app.open(alex, nora, { kind: 'other', text: ' Covering clinic ' });
    assert.equal(response.status, 200);
    assert.deepEqual((await alex('/admin/audit?types=access')).data.entries[0].after, { reason: 'other', detail: 'Covering clinic' });

    // Piret, a nurse, is on no care team; her assigned ward decides, and only an administrator assigns it.
    const priya = await app.as('demo-piret');
    assert.equal((await app.open(priya, maya)).status, 200, 'Ward 4B is her ward');
    const profile = (await priya('/workspace')).data.currentUser;
    assert.equal((await priya('/profile', 'PUT', { hospitalId: profile.hospitalId, wardId: '3a', avatar: null })).status, 400, 'Nobody chooses their own ward');
    assert.equal((await priya('/admin/users/demo-piret', 'PUT', { role: 'nurse', admin: false, headOf: null, wardId: '3a' })).status, 403);
    const unit = wardId => alex('/admin/users/demo-piret', 'PUT', { role: 'nurse', admin: false, headOf: null, wardId });
    assert.equal((await unit('4a')).status, 200);
    assert.equal((await app.open(priya, maya)).status, 400, 'A different ward in the same department needs cover');
    assert.equal((await unit('3a')).status, 200);
    assert.equal((await app.open(priya, maya)).status, 400);
    assert.equal((await app.open(priya, maya, { kind: 'emergency' })).status, 200);
  } finally { await app.close(); }
});

test('a reason for opening a chart lasts for the hospital stay, and for the configured hours outside one', async () => {
  const app = await fixture();
  try {
    const alex = await app.as(), priya = await app.as('demo-piret');
    assert.equal((await alex('/admin/users/demo-piret', 'PUT', { role: 'nurse', admin: false, headOf: null, wardId: '3a' })).status, 200);
    const seen = async (request, id) => (await request('/workspace')).data.records.find(item => item.patient.id === id);
    const withheld = await seen(priya, maya);
    const check = () => priya('/workspace?checkAccess=' + maya);
    const decision = (await check()).data;
    assert.deepEqual(Object.keys(decision).sort(), ['restricted', 'session']);
    assert.equal(decision.restricted, true);
    assert.ok(decision.session.sessionId);
    assert.deepEqual([withheld.restricted, withheld.notes.length, withheld.patient.location.bed], [true, 0, undefined], 'A withheld identity cannot be joined to an occupied bed');
    assert.ok((await priya('/workspace')).data.wardRecords.some(record => record.patient.location.ward === 'Ward 4B' && record.patient.location.bed === '12' && record.patient.name === 'Occupied'), 'The separate ward projection still shows occupancy');
    await app.open(priya, maya, { kind: 'treatment' });
    assert.equal((await check()).data.records.find(item => item.patient.id === maya).accessGiven, true);
    await app.open(alex, nora, { kind: 'treatment' });
    assert.deepEqual([(await seen(priya, maya)).restricted, (await seen(priya, maya)).accessGiven], [undefined, true]);
    assert.equal((await app.open(priya, maya)).status, 200, 'No second reason while the access lasts');
    assert.deepEqual((await alex(`/admin/audit?types=access&patient=${maya}`)).data.entries[0].after, { reason: null, granted: true });
    assert.equal((await seen(alex, nora)).accessGiven, true, 'An outpatient’s chart stays open for the configured hours');
  } finally { await app.close(); }
});

test('bulk and individual decisions agree across users, stays, grant expiry and repeat openings', () => {
  const db = logDatabase(), realNow = Date.now;
  try {
    let now = realNow();
    Date.now = () => now;
    const log = createAccessLog(db, () => '2026-01-01T00:00:00.000Z');
    const snapshot = { records: patientRecords, teams: seedTeams, assignments: seedAssignments };
    const doctor = { id: 'demo-andres', name: 'Andres', role: 'doctor' };
    const people = Array.from({ length: 2000 }, (_, i) => ({ id: 'staff-' + i, name: 'Doctor ' + i, role: 'doctor' }));
    const reason = { kind: 'treatment' };
    for (const person of people) log.record(maya, { reason }, person, snapshot);
    const first = people[0], last = people.at(-1);
    log.grant(nora, { durationHours: 1, reason }, doctor, first, snapshot);
    log.disclose(nora, last, 'shared', null, reason);
    assert.equal(log.record(maya, { reason }, first, snapshot).repeat, true);
    const since = now;
    for (const offset of [0, 3600000]) {
      now = since + offset;
      for (const user of [first, last, doctor]) {
        const allowed = log.reasonsFor(user.id, since);
        for (const id of [maya, nora]) for (const stay of ['current', 'next', null]) {
          assert.equal(allowed(id, stay), log.reasonGivenSince(id, user.id, since, stay));
        }
        assert.equal(allowed(nora, null), user === first && offset === 0);
        assert.equal(allowed(maya, 'current'), user !== doctor);
      }
    }
    const filters = { patient: maya, user: '', before: 0, limit: 50 };
    const page = log.page(filters);
    assert.equal(page.length, 50);
    assert.equal(log.page({ ...filters, before: page.at(-1).id })[0].id, page.at(-1).id - 1);
    assert.deepEqual(log.page({ ...filters, user: first.id }).map(row => row.id), [1]);
  } finally { Date.now = realNow; db.close(); }
});

// The access log cannot be backdated, so the time past the configured hours is the `since` argument here.
test('a reason given during one hospital stay does not carry over to the next', t => {
  const db = logDatabase();
  t.after(() => db.close());
  const log = createAccessLog(db, () => '2026-01-01T00:00:00.000Z');
  const record = patientRecords.find(item => item.patient.id === maya), priya = { id: 'demo-piret', name: 'Piret Nõmm', role: 'nurse', wardId: '3a' };
  assert.equal(stayIdOf(record), 'current');
  assert.equal(stayIdOf(patientRecords.find(item => item.patient.id === nora)), null, 'An outpatient has no hospital stay');
  log.record(maya, { reason: { kind: 'treatment' } }, priya, { records: patientRecords, teams: seedTeams, assignments: seedAssignments });
  const later = Date.now() + 60000;
  assert.equal(log.reasonGivenSince(maya, priya.id, later, 'current'), true);
  assert.equal(log.reasonGivenSince(maya, priya.id, later, 'ENC-000009'), false, 'A later stay asks again');
  assert.equal(log.reasonGivenSince(maya, priya.id, later, null), false, 'After discharge only the configured hours count');
  assert.equal(log.reasonGivenSince(maya, 'demo-eleri', 0, 'current'), false, 'The access is the person’s own');
});

test('a clinician who treated the patient opens the chart after discharge without a reason', async () => {
  const app = await fixture();
  try {
    const alex = await app.as(), cardiologist = await app.as('demo-peeter'), colleague = await app.as('demo-merle');
    // Both work in the patient's department (Ward 4A) while the cardiologist documents the procedure.
    assert.equal((await cardiologist('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'clinical', body: 'PCI to the LAD, no complications.' })).status, 200);
    for (const id of ['demo-peeter', 'demo-merle']) assert.equal((await alex(`/admin/users/${id}`, 'PUT', { role: 'doctor', admin: false, headOf: null, wardId: '3a' })).status, 200);
    assert.equal((await alex(`/patients/${maya}/encounters/current/discharge`, 'POST', { destination: 'Home', confirmWarnings: true })).status, 200);
    const seen = async request => (await request('/workspace')).data.records.find(item => item.patient.id === maya);
    assert.deepEqual([(await seen(cardiologist)).restricted, (await seen(cardiologist)).accessGiven], [undefined, true], 'The browser opens the chart without asking');
    assert.equal((await app.open(cardiologist, maya)).status, 200);
    assert.equal((await cardiologist(`/patients/${maya}/chart`)).status, 200);
    assert.deepEqual((await alex(`/admin/audit?types=access&patient=${maya}`)).data.entries[0].after, { reason: null, treated: true }, 'The opening is still logged');
    // A doctor of the same role who never treated the patient still gives a reason.
    assert.equal((await seen(colleague)).restricted, true);
    assert.equal((await colleague(`/patients/${maya}/chart`)).status, 403);
    assert.equal((await app.open(colleague, maya)).status, 400);
    assert.equal((await app.open(colleague, maya, { kind: 'consultation' })).status, 200);
  } finally { await app.close(); }
});

test('a treating doctor grants bounded access which openings cannot extend', async () => {
  const app = await fixture(), realNow = Date.now;
  try {
    const doctor = await app.as(), colleague = await app.as('demo-piret');
    await doctor('/admin/settings/idleMinutes', 'PUT', { value: 120 });
    await doctor('/admin/users/demo-piret', 'PUT', { role: 'nurse', admin: false, headOf: null, wardId: '3a' });
    assert.equal((await colleague('/workspace')).data.records.find(record => record.patient.id === maya).restricted, true);
    assert.equal((await colleague(`/patients/${maya}/access-grants`, 'POST', { userId: 'demo-siim', durationHours: 1, reason: { kind: 'consultation' } })).status, 403);
    const body = { userId: 'demo-piret', durationHours: 0.5, reason: { kind: 'consultation', text: 'Review the current treatment' } };
    for (const durationHours of [0, -1, '48', null, Number.MAX_VALUE]) {
      assert.equal((await doctor(`/patients/${maya}/access-grants`, 'POST', { ...body, durationHours })).status, 400, String(durationHours));
    }
    assert.equal((await doctor(`/patients/${maya}/access-grants`, 'POST', { ...body, userId: 'demo-siim', durationHours: 48.5 })).status, 200, 'A custom duration is not capped at 24 hours');
    assert.equal((await doctor(`/patients/${maya}/access-grants`, 'POST', body)).status, 200);
    assert.equal((await colleague('/workspace')).data.records.find(record => record.patient.id === maya).restricted, undefined);
    assert.equal((await colleague(`/patients/${maya}/access`, 'POST', { reason: null })).status, 200);
    const future = realNow() + 31 * 60000;
    Date.now = () => future;
    assert.equal((await colleague('/workspace')).data.records.find(record => record.patient.id === maya).restricted, true, 'Opening a delegated chart does not convert it into stay-long access');
  } finally { Date.now = realNow; await app.close(); }
});

test('custom multi-day temporary access expires at its entered duration and stays within the hospital stay', () => {
  const db = logDatabase(), realNow = Date.now, start = realNow();
  try {
    Date.now = () => start;
    const log = createAccessLog(db, () => '2026-01-01T00:00:00.000Z');
    const doctor = { id: 'demo-andres', name: 'Andres Mägi', role: 'doctor' }, colleague = { id: 'demo-piret', name: 'Piret Nõmm' };
    const grant = log.grant(maya, { durationHours: 48.5, reason: { kind: 'consultation' } }, doctor, colleague, { records: patientRecords });
    assert.equal(grant.after.expiresAt, start + 48.5 * 3600000);
    Date.now = () => grant.after.expiresAt - 1;
    assert.equal(log.reasonGivenSince(maya, colleague.id, Infinity, 'current'), true);
    assert.equal(log.reasonGivenSince(maya, colleague.id, Infinity, null), false, 'Discharge ends the grant');
    assert.equal(log.reasonGivenSince(maya, colleague.id, Infinity, 'next-stay'), false, 'The grant does not carry into another stay');
    Date.now = () => grant.after.expiresAt;
    assert.equal(log.reasonGivenSince(maya, colleague.id, Infinity, 'current'), false, 'The entered expiry is exclusive');
  } finally { Date.now = realNow; db.close(); }
});

test('only administrators see the access log', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    await app.open(alex, maya);
    const sam = await app.as('demo-siim');
    assert.equal((await sam(`/admin/audit?types=access&patient=${maya}`)).status, 403);
    // Openings stay out of the patient's revision history and the change log.
    assert.ok((await sam(`/patients/${maya}/history`)).data.history.every(entry => entry.entityType !== 'access'));
    assert.ok((await alex('/admin/audit')).data.entries.every(entry => entry.entityType !== 'access'));
    assert.deepEqual((await alex('/admin/audit?types=access&patient=' + maya)).data.entries.filter(item => item.action !== 'record.workspace').map(entry => entry.action), ['record.history', 'chart.opened']);
    // Without a session nothing is logged.
    const response = await fetch(`${app.origin}/api/ehr/patients/${maya}/access`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 401);
  } finally { await app.close(); }
});

test('release of information needs the export right and logs recipient, legal basis and documents; the records office opens a chart for release', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), office = await app.as('demo-records');
    const record = (await doctor('/workspace')).data.records.find(item => item.patient.id === maya);
    const scope = record.notes.filter(note => note.status !== 'Voided').slice(0, 2).map(note => note.id);
    const recipient = 'Fictional County Police, officer J. Example';
    const release = (user, body) => user(`/patients/${maya}/disclosure`, 'POST', { action: 'released', recipient, basis: 'Police request', scope, ...body });
    assert.equal((await release(nurse, {})).status, 403, 'A nurse has no export right');
    for (const body of [{ basis: 'Curiosity' }, { scope: [scope[0], scope[0]] }]) assert.equal((await release(doctor, body)).status, 400, JSON.stringify(body));
    assert.equal((await release(doctor, {})).status, 200);
    assert.equal((await app.open(office, maya, { kind: 'unknown' })).status, 400);
    assert.equal((await app.open(office, maya, { kind: 'release', text: 'Police request 12/2027' })).status, 200);
    assert.equal((await office('/tasks', 'POST', { patientId: maya, assignedTo: 'demo-katrin', label: 'Check the record', priority: 'Normal' })).status, 403, 'The records office assigns no tasks');
    assert.equal((await office('/scores', 'POST', { patientId: maya, encounterId: 'current', scoreId: 'nrs2002', values: {} })).status, 403);
    const entries = (await doctor(`/admin/audit?types=access&patient=${maya}`)).data.entries;
    assert.deepEqual(entries.filter(entry => entry.action === 'record.released').map(entry => [entry.after.recipient, entry.after.basis, entry.after.scope, entry.userId]), [[recipient, 'Police request', scope, 'demo-andres']]);
    assert.ok(entries.some(entry => entry.userId === 'demo-records' && entry.after?.reason === 'release' && entry.after.detail === 'Police request 12/2027'));
  } finally { await app.close(); }
});

test('patient consent cannot release records to a contact the patient refused, and the release dialog lists earlier releases', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const saved = await doctor(`/patients/${maya}/details/contacts`, 'PUT', { value: [{ name: 'Kaido Example', role: 'Contact person', relation: 'Former partner', phone: '+000 5550 3302', information: 'No' }] });
    assert.equal(saved.status, 200, saved.data.error);
    const scope = [(await doctor('/workspace')).data.records.find(item => item.patient.id === maya).notes.find(note => note.status !== 'Voided').id];
    const release = (recipient, basis) => doctor(`/patients/${maya}/disclosure`, 'POST', { action: 'released', recipient, basis, scope });
    for (const recipient of ['Kaido Example', 'kaido example, former partner', 'Kaido']) assert.equal((await release(recipient, 'Patient consent')).status, 400, recipient);
    assert.equal((await release('Kaido Example', 'Court order')).status, 200, 'A court order still allows the release');
    assert.equal((await release('Fictional insurer', 'Patient consent')).status, 200);
    assert.equal((await nurse(`/patients/${maya}/disclosure`)).status, 403);
    const { releases } = (await doctor(`/patients/${maya}/disclosure`)).data;
    assert.deepEqual(releases.map(item => [item.after.recipient, item.after.basis]), [['Fictional insurer', 'Patient consent'], ['Kaido Example', 'Court order']]);
  } finally { await app.close(); }
});

test('release of information covers specialty records for a court application and logs a refused police request without documents', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), office = await app.as('demo-records');
    assert.equal((await app.open(office, maya, { kind: 'release', text: 'Court application' })).status, 200);
    const release = body => office(`/patients/${maya}/disclosure`, 'POST', { action: 'released', recipient: 'Fictional County Court (demo)', basis: 'Court application', scope: ['SPC-MAYA-DIET'], ...body });
    assert.equal((await release({})).status, 200, 'a specialty record is releasable');
    const refusal = { recipient: 'Fictional prefecture, investigator J. Example, case 0000', basis: 'Police request', scope: [], decision: 'Refused: no court order or patient consent' };
    for (const body of [{ ...refusal, decision: undefined }, { ...refusal, basis: 'Court order' }]) assert.equal((await release(body)).status, 400, JSON.stringify(body));
    assert.equal((await release(refusal)).status, 200);
    const entries = (await doctor(`/admin/audit?types=access&patient=${maya}`)).data.entries.filter(entry => entry.action === 'record.released');
    assert.ok(entries.every(entry => entry.role === 'records-office'), 'The access event must distinguish records staff from physiotherapists');
    assert.deepEqual(entries.map(entry => [entry.after.basis, entry.after.scope, entry.after.decision]), [['Police request', [], refusal.decision], ['Court application', ['SPC-MAYA-DIET'], undefined]]);
    // The records office cannot release a psychiatric note it may not read.
    const written = await doctor('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'psychiatry', body: 'Low mood, no psychotic symptoms.' });
    assert.equal(written.status, 200, written.data.error);
    const noteId = written.data.records.find(record => record.patient.id === maya).notes.find(note => note.kind === 'psychiatry').id;
    assert.equal((await release({ scope: [noteId] })).status, 400);
    const doctorRelease = basis => doctor(`/patients/${maya}/disclosure`, 'POST', { action: 'released', recipient: refusal.recipient, basis, scope: [noteId] });
    assert.equal((await doctorRelease('Police request')).status, 403, 'A request alone cannot release an identified psychiatric record');
    assert.equal((await doctorRelease('Court order')).status, 200);
    const released = (await doctor(`/admin/audit?types=access&patient=${maya}`)).data.entries.filter(row => row.after?.scope?.includes(noteId));
    assert.deepEqual(released.map(row => row.after.basis), ['Court order']);
  } finally { await app.close(); }
});

test('a verified patient can receive a dates-only stay certificate without wider document release', async () => {
  const app = await fixture();
  try {
    const office = await app.as('demo-records'), nurse = await app.as('demo-jaana');
    const path = '/patients/' + maya, preview = path + '/stay-certificate';
    assert.equal((await office(preview)).status, 403);
    assert.equal((await nurse(preview)).status, 403);
    assert.equal((await app.open(office, maya, { kind: 'release' })).status, 200);
    const response = await office(preview);
    assert.equal(response.status, 200, response.data.error);
    const name = patientRecords.find(record => record.patient.id === maya).patient.name, hospital = 'Taara Regional Hospital';
    const stay = { encounterId: 'previous', from: '2026-09-11', until: '2026-09-14' };
    assert.deepEqual(response.data, { name, hospital, stays: [stay] });
    const details = { action: 'stay-certificate', name, hospital, ...stay, verified: true };
    const issue = (change = {}, user = office, id = maya) => user('/patients/' + id + '/disclosure', 'POST', { ...details, ...change });
    assert.equal((await issue({}, nurse)).status, 403);
    assert.equal((await issue({}, office, nora)).status, 403);
    assert.equal((await office(preview, 'GET', undefined, { 'X-EHR-Hospital': 'lakeside' })).status, 403);
    for (const change of [{ verified: false }, { encounterId: 'current' }, { encounterId: 'unknown' }, { recipient: 'Relative' }, { scope: ['note'] }]) {
      assert.equal((await issue(change)).status, 400);
    }
    assert.equal((await issue({ until: '2026-09-15' })).status, 409);
    assert.equal((await issue({ name: 'Different person' })).status, 409);
    const printed = await issue();
    assert.equal(printed.status, 200, printed.data.error);
    assert.deepEqual(printed.data, { name, hospital, from: stay.from, until: stay.until, issued: '2026-12-04' });
    const { releases } = (await office(path + '/disclosure')).data;
    assert.equal(releases.length, 1);
    const { after } = releases[0];
    assert.deepEqual([after.recipient, after.basis, after.scope, after.verified], [name, 'Patient consent', ['stay-certificate/previous'], true]);
    const doctor = await app.as('demo-andres');
    const closed = await doctor(path + '/encounters/current/discharge', 'POST', { destination: 'Home', confirmWarnings: true });
    assert.equal(closed.status, 200, closed.data.error);
    assert.equal((await app.open(office, maya, { kind: 'release' })).status, 200);
    const latest = (await office(preview)).data.stays.find(row => row.encounterId === 'current');
    assert.equal(latest.until, '2026-12-04', 'Available immediately under a fixed demo clock');
  } finally { await app.close(); }
});
