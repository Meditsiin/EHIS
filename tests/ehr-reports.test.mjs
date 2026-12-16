import test from 'node:test';
import { slow } from './slow.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { periodBounds, bedOccupancy } from '../server/ehr-reports.mjs';
import { reportSpecError, defaultEvaluation, patientQueryCsv } from '../ehr/reports.js';
import { patientRecords } from '../ehr/model.js';
import { generateData } from '../scripts/ehr-generate.mjs';

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-reports-'));
  const databasePath = path.join(directory, 'ehr');
  const api = createEhrApi({ databasePath });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function as(userId = 'demo-andres') {
    let cookie;
    const request = async (route = '/workspace', method = 'GET', body) => {
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return { status: response.status, data: await response.json() };
    };
    await request('/session', 'POST', { userId, password: demoPassword });
    return request;
  }
  return { as, databasePath, async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}
const spec = (overrides = {}) => ({ dataset: 'outpatient', from: '2026-01-01', to: '2026-12-31', groupBy: 'month', measure: 'count', ...overrides });

test('bed occupancy clips stays, follows ward transfers and subtracts recorded closed-bed time', () => {
  const from = Date.parse('2026-12-01T00:00Z'), middle = '2026-12-02T00:00Z', to = Date.parse('2026-12-03T00:00Z');
  const record = { patient: { id: 'TEST' }, encounters: [{ type: 'Inpatient', status: 'Completed', start: '2026-11-30T00:00Z', end: '2026-12-04T00:00Z', location: 'Ward 4B' }] };
  const snapshot = { records: [record], wardLayouts: { '4b': [{ number: '1', status: 'Available' }, { number: '2', status: 'Available' }] }, bedStatuses: {} };
  const changes = [{ action: 'bed.updated', patientId: 'ward:4b', time: middle, before: { status: 'Closed' }, after: { status: 'Available' } }];
  assert.deepEqual(bedOccupancy(snapshot, changes, from, to, 'Ward 4B'), { occupiedBedDays: 2, availableBedDays: 3, percent: 66.7 });
  changes.push({ entityType: 'location', patientId: 'TEST', time: middle, before: { setting: 'Inpatient', ward: 'Ward 4B' }, after: { setting: 'Inpatient', ward: 'Ward 3A' } });
  assert.deepEqual(bedOccupancy(snapshot, changes, from, to, 'Ward 4B'), { occupiedBedDays: 1, availableBedDays: 3, percent: 33.3 });
  assert.equal(bedOccupancy({ ...snapshot, records: [{ ...record, restricted: true }] }, changes, from, to, 'Ward 4B').occupiedBedDays, 0);
});

test('bed occupancy recognises encounter locations with department and bed details and counts active stays up to now', () => {
  const from = Date.parse('2026-12-01T00:00Z'), to = Date.parse('2026-12-04T12:00Z');
  const snapshot = {
    records: [{ patient: { id: 'TEST' }, encounters: [{ type: 'Inpatient', status: 'Active', start: '2026-11-30T00:00Z', end: '2026-12-01T00:00Z', location: 'Internal medicine · Ward 4B · Bed 12' }] }],
    wardLayouts: { '4b': [{ number: '12', status: 'Available' }, { number: '14', status: 'Available' }] }, bedStatuses: {}
  };
  assert.deepEqual(bedOccupancy(snapshot, [], from, to, 'Ward 4B'), { occupiedBedDays: 3.5, availableBedDays: 7, percent: 50 });
  snapshot.records[0].encounters[0].location = 'Ward 4B1';
  assert.equal(bedOccupancy(snapshot, [], from, to, 'Ward 4B').occupiedBedDays, 0, 'A partial ward name must not count as this ward');
});

test('aggregate management query includes readable active hospitalisations and contains no patient rows', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-siim');
    const response = await doctor('/reports/patients', 'POST', { from: '2026-12-01', to: '2026-12-31', diagnosis: '', mine: false, ward: 'Ward 4B', aggregateOnly: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.deepEqual(response.data.rows, []);
    assert.ok(response.data.summary.occupancy.occupiedBedDays > 3, 'The ongoing November admissions contribute December bed days');
    assert.ok(response.data.summary.occupancy.percent > 0);
    assert.ok(response.data.summary.occupancy.percent <= 100);
    assert.equal(response.data.summary.discharges, 0, 'Occupancy includes active stays even without a discharge in the period');
  } finally { await app.close(); }
});

test('Tallinn calendar periods include the daylight saving change', () => {
  const { previous, start, end } = periodBounds('day', '2026-03-29');
  assert.equal(new Date(start).toISOString(), '2026-03-28T22:00:00.000Z');
  assert.equal(new Date(end).toISOString(), '2026-03-29T21:00:00.000Z', 'The day the clocks change has 23 hours');
  assert.equal(new Date(previous).toISOString(), '2026-03-27T22:00:00.000Z');
  assert.equal(new Date(periodBounds('month', '2026-12').end).toISOString(), '2026-12-31T22:00:00.000Z');
  assert.equal(new Date(periodBounds('year', '2026').previous).toISOString(), '2024-12-31T22:00:00.000Z');
});

test('the report builder validates definitions and counts seeded and saved data', async () => {
  const app = await fixture();
  try {
    assert.equal(reportSpecError(spec()), null);
    assert.match(reportSpecError(spec({ dataset: 'x' })), /dataset/);
    assert.match(reportSpecError(spec({ from: '2026-12-31', to: '2026-01-01' })), /end before/);
    assert.match(reportSpecError(spec({ groupBy: 'author' })), /grouping/, 'A field of another dataset cannot be a grouping');
    assert.match(reportSpecError({ ...spec(), sql: 'DROP TABLE notes' }), /unsupported/);
    const doctor = await app.as('demo-siim');
    const byMonth = await doctor('/reports/run', 'POST', { spec: spec() });
    assert.equal(byMonth.status, 200, JSON.stringify(byMonth.data));
    assert.equal(byMonth.data.total, 6, 'Six seeded outpatient visits in 2026; Maya remains admitted throughout November');
    assert.deepEqual(byMonth.data.rows.find(row => row.key === '2026-11'), { key: '2026-11', value: 1 });
    const patients = await doctor('/reports/run', 'POST', { spec: spec({ measure: 'patients', groupBy: 'none' }) });
    assert.deepEqual(patients.data.rows, [{ key: null, value: 2 }]);
    const seeded = patientRecords.find(record => record.encounters.some(visit => visit.type === 'Outpatient' && visit.start.startsWith('2026')));
    const visit = seeded.encounters.find(row => row.type === 'Outpatient' && row.start.startsWith('2026'));
    const db = new PostgresDatabase(app.databasePath);
    try {
      db.prepare('INSERT INTO encounters (patient_id,id,data) VALUES (?,?,?)').run(seeded.patient.id, visit.id, JSON.stringify({ ...visit, location: 'Training clinic' }));
    } finally { db.close(); }
    const edited = await doctor('/reports/run', 'POST', { spec: spec() });
    assert.deepEqual(edited.data.rows, byMonth.data.rows, 'A saved encounter replaces its seed exactly once');
    const distinct = await doctor('/reports/run', 'POST', { spec: spec({ measure: 'patients' }) });
    assert.equal(distinct.data.total, 2, 'The same patient can occur in multiple monthly groups');
    await doctor('/notes', 'POST', { patientId: 'DEMO-2048', encounterId: 'current', kind: 'nursing', body: 'Report test.' });
    const notes = await doctor('/reports/run', 'POST', { spec: spec({ dataset: 'notes', from: '2026-12-04', to: '2026-12-04', groupBy: 'kind', filterField: 'author', filterValue: 'Siim Pärn' }) });
    assert.deepEqual(notes.data.rows, [{ key: 'nursing', value: 1 }]);
    assert.equal((await doctor('/reports/run', 'POST', { spec: spec({ to: '2025-01-01' }) })).status, 400);
    assert.match(reportSpecError(spec({ measure: 'days' })), /discharge delays/, 'Delay days exist only for discharge delays');
    const delay = await doctor('/care-transitions', 'POST', { patientId: 'DEMO-2048', kind: 'Discharge delay', delayReason: 'Awaiting care placement', delayedSince: '2026-12-03T10:30:00+02:00', reason: 'No nursing home bed', responsibleId: 'demo-siim', dueAt: '2026-12-05T10:00:00+02:00' });
    const row = delay.data.careTransitions.rows.at(-1);
    const delays = () => doctor('/reports/run', 'POST', { spec: spec({ dataset: 'dischargeDelays', from: '2026-12-01', to: '2026-12-31', groupBy: 'ward', measure: 'days' }) });
    assert.deepEqual((await delays()).data.rows, [{ key: 'Ward 4B', value: 1 }], 'An open delay counts its excess days up to now');
    assert.equal((await doctor(`/care-transitions/${row.id}/complete`, 'POST', { expectedVersion: row.version, followUp: 'Placement found' })).status, 200);
    assert.deepEqual((await delays()).data.rows, [{ key: 'Ward 4B', value: 1 }], 'The figures stay after the barrier is closed');
  } finally { await app.close(); }
});

test('clinical patient queries return confirmed discharge rows, aggregate without identities and enforce access', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    assert.equal((await doctor('/patients/DEMO-2048/encounters/current/discharge', 'POST', { destination: 'Home', confirmWarnings: true })).status, 200);
    const query = { from: '2026-12-01', to: '2026-12-31', diagnosis: 'K80', mine: true, ward: '', aggregateOnly: false };
    let response = await doctor('/reports/patients', 'POST', query);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.rows.length, 1);
    assert.equal(response.data.rows[0].patientId, 'DEMO-2048');
    assert.ok(response.data.rows[0].diagnoses.includes('K80.2'));
    assert.ok(response.data.summary.averageLengthDays > 25 && response.data.summary.averageLengthDays < 26);
    response = await doctor('/reports/patients', 'POST', { ...query, aggregateOnly: true });
    assert.equal(response.data.summary.discharges, 1);
    assert.deepEqual(response.data.rows, []);
    assert.equal((await nurse('/reports/patients', 'POST', query)).status, 403);
    assert.equal((await doctor('/reports/patients', 'POST', { ...query, from: '2026-02-31' })).status, 400);
    assert.equal((await doctor('/reports/patients', 'POST', { ...query, diagnosis: 'I50' })).data.rows.length, 0);
  } finally { await app.close(); }
});

test('My patients reports the signed-in clinician\'s discharges after care-team reassignment', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-siim'), colleague = await app.as('demo-andres');
    assert.equal((await doctor('/patients/DEMO-2048/encounters/current/discharge', 'POST', { destination: 'Home', confirmWarnings: true })).status, 200);
    assert.equal((await colleague('/patients/DEMO-2051/encounters/current/discharge', 'POST', { destination: 'Home', confirmWarnings: true })).status, 200);
    assert.equal((await colleague('/patients/DEMO-2048/care-team', 'PUT', { teamIds: [], staffIds: [] })).status, 200);
    assert.equal((await colleague('/patients/DEMO-2051/care-team', 'PUT', { teamIds: ['TEAM-MED-B'], staffIds: [] })).status, 200);
    const query = { from: '2026-12-01', to: '2026-12-31', diagnosis: '', mine: true, ward: '', aggregateOnly: false };
    const result = await doctor('/reports/patients', 'POST', query);
    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.deepEqual(result.data.rows.map(row => row.patientId), ['DEMO-2048'], 'Ownership follows the recorded discharging clinician, not today\'s team');
    assert.match(patientQueryCsv(result.data), /DEMO-2048.*K80\.2/);
    assert.equal((await doctor('/reports/patients', 'POST', { ...query, mine: false })).data.rows.length, 2);
    const db = new PostgresDatabase(app.databasePath);
    db.exec("UPDATE encounters SET data=(data::jsonb-'dischargedById')::text WHERE patient_id='DEMO-2048'");
    db.close();
    assert.deepEqual((await doctor('/reports/patients', 'POST', query)).data.rows.map(row => row.patientId), ['DEMO-2048'], 'Legacy attributed discharges retain the name fallback');
  } finally { await app.close(); }
});

test('study candidate search runs on the server for doctors only, checks its criteria and is audited', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const body = { studyId: 'LIVER-EE', criteria: { include: 'K80', ageMin: 40, ageMax: 80 } };
    const response = await doctor('/reports/candidates', 'POST', body);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.ok(response.data.rows.some(row => row.patientId === 'DEMO-2048'));
    assert.equal((await nurse('/reports/candidates', 'POST', body)).status, 403);
    for (const criteria of [{ ageMin: '40' }, { include: 'K80', drop: 'table' }]) assert.equal((await doctor('/reports/candidates', 'POST', { ...body, criteria })).status, 400);
    const audit = await doctor('/admin/audit');
    assert.ok(audit.data.entries.some(entry => entry.action === 'report.candidateSearch' && entry.after.studyId === 'LIVER-EE'));
  } finally { await app.close(); }
});

test('saved reports: doctors and administrators author them, shared ones are visible to all staff', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), doctor = await app.as('demo-siim'), admin = await app.as();
    assert.equal((await nurse('/reports/saved', 'POST', { name: 'Mine', shared: false, spec: spec() })).status, 403);
    assert.equal((await doctor('/reports/saved', 'POST', { name: 'Visits by month', shared: true, spec: spec() })).status, 200);
    assert.equal((await doctor('/reports/saved', 'POST', { name: 'Private', shared: false, spec: spec({ dataset: 'notes' }) })).status, 200);
    assert.equal((await doctor('/reports/saved', 'POST', { name: 'visits by month', shared: false, spec: spec() })).status, 409);
    // SIM12: a ward nurse's menu has no Reports, so the API refuses her saved reports too; another head sees the shared one.
    assert.equal((await nurse('/reports/saved')).status, 403);
    const head = await app.as('demo-mart'), seen = (await head('/reports/saved')).data.reports;
    assert.deepEqual(seen.map(item => [item.name, item.canDelete]), [['Visits by month', false]]);
    assert.equal((await head(`/reports/saved/${seen[0].id}/delete`, 'POST', {})).status, 403);
    assert.equal((await admin(`/reports/saved/${seen[0].id}/delete`, 'POST', {})).status, 200);
    assert.deepEqual((await doctor('/reports/saved')).data.reports.map(item => item.name), ['Private']);
  } finally { await app.close(); }
});

test('cross-patient free-text search is limited to department heads and administrators and is audited', async () => {
  const app = await fixture();
  try {
    // SIM12: residents and ward doctors no longer have Reports in their menu, so the API refuses them as well.
    assert.equal((await (await app.as('demo-rasmus'))('/search?q=sudamepuudulikkus')).status, 403);
    assert.equal((await (await app.as('demo-eleri'))('/reports/run', 'POST', { spec: spec() })).status, 403);
    const nurse = await app.as('demo-jaana'), head = await app.as('demo-siim'), admin = await app.as();
    await admin('/notes', 'POST', { patientId: 'DEMO-2051', encounterId: 'current', kind: 'clinical', body: 'Südamepuudulikkus, alustatud furosemiidiga.' });
    assert.equal((await nurse('/search?q=furosemiid')).status, 403);
    assert.equal((await head('/search?q=a')).status, 400);
    const found = await head('/search?q=sudamepuudulikkus');
    assert.equal(found.status, 200);
    assert.equal(found.data.total, 1, 'Accents are ignored');
    assert.equal(found.data.results[0].patientName, 'Leo Anders');
    assert.match(found.data.results[0].snippet, /\[\[Südamepuudulikkus\]\]/);
    assert.ok((await head('/search?q=nausea')).data.total >= 1, 'Seeded documentation is searched too');
    await admin('/notes', 'POST', { patientId: 'DEMO-2062', encounterId: 'current', kind: 'clinical', body: 'Privateconsulttoken.' });
    const hidden = await head('/search?q=privateconsulttoken');
    assert.equal(hidden.data.total, 0);
    assert.deepEqual(hidden.data.results, [], 'Outside-care chart text is withheld until access has been justified');
    const audit = await admin('/admin/audit?types=search');
    assert.ok(audit.data.entries.some(entry => entry.action === 'records.searched' && entry.userId === 'demo-siim'));
  } finally { await app.close(); }
});

// Requirements 11.1.6.5–11.1.6.8: daily < 1 min, monthly < 3 min, yearly < 10 min with up to 10 parameters, and
// free-text search in 100 000 records < 1 min, on a year of generated data.
test('evaluations and free-text search stay within their time limits on generated volume', { skip: slow }, async t => {
  const app = await fixture();
  try {
    // Signed in first: the workspace view itself is not built for this volume (see the load test).
    const admin = await app.as();
    const db = new PostgresDatabase(app.databasePath);
    const started = performance.now();
    const counts = generateData(db, { patients: 10000, encountersPerPatient: 2, notesPerEncounter: 2, full: true, extraNotes: 60000 });
    // The performance cohort belongs to this doctor's department; archived outside-care charts stay excluded.
    db.exec(`UPDATE patients SET data=jsonb_set(data::jsonb,'{location}','{"setting":"Inpatient","ward":"Ward 4B","bed":null}'::jsonb)::text WHERE ehr_text(data,'$.generated')='true'`);
    db.close();
    t.diagnostic(`generated ${JSON.stringify(counts)} in ${Math.round(performance.now() - started)} ms`);
    assert.equal(counts.notes, 100000);
    const limits = { day: 60e3, month: 180e3, year: 600e3 };
    for (const [period, date] of [['day', '2026-06-15'], ['month', '2026-06'], ['year', '2026']]) {
      const begin = performance.now();
      const result = await admin('/reports/evaluation', 'POST', { period, date, parameters: defaultEvaluation });
      const ms = performance.now() - begin;
      assert.equal(result.status, 200, JSON.stringify(result.data));
      assert.equal(result.data.parameters.length, 10);
      t.diagnostic(`${period} evaluation of 10 parameters: ${Math.round(ms)} ms`);
      assert.ok(ms < limits[period], `${period} evaluation took ${ms} ms`);
      if (period === 'year') assert.ok(result.data.parameters.find(item => item.id === 'notes').count > 99000, 'Generated notes of 2026 are counted (a few fall in early 2027)');
    }
    const begin = performance.now();
    const search = await admin('/search?q=pneumonia');
    const ms = performance.now() - begin;
    assert.equal(search.status, 200);
    assert.ok(search.data.total > 1000);
    t.diagnostic(`free-text search in 100 000 notes: ${Math.round(ms)} ms, ${search.data.total} matches`);
    assert.ok(ms < 60e3);
    const clinicalStart = performance.now();
    const clinical = await admin('/reports/patients', 'POST', { from: '2026-06-01', to: '2026-06-30', diagnosis: '', mine: false, ward: '', aggregateOnly: true });
    assert.equal(clinical.status, 200, JSON.stringify(clinical.data));
    assert.deepEqual(clinical.data.rows, []);
    assert.ok(clinical.data.summary.discharges > 0 && clinical.data.summary.occupancy.availableBedDays > 0);
    t.diagnostic(`clinical management query over 10 000 patients: ${Math.round(performance.now() - clinicalStart)} ms`);
    assert.ok(performance.now() - clinicalStart < 60e3);
  } finally { await app.close(); }
});

test('patient query CSV: one row per discharge, quoted cells, no formulas', () => {
  const csv = patientQueryCsv({ rows: [{ patientId: 'P1', name: '=Tamm, "Mari"', discharge: '2026-12-04T10:00:00Z', diagnoses: ['K80.2', 'I10'], lengthDays: 3, readmittedWithin30Days: false }] });
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[1], `P1,"'=Tamm, ""Mari""",2026-12-04T10:00:00Z,K80.2; I10,3,No`);
});

test('occupancy before a later transfer uses the original ward', () => {
  const stay = { id: 'stay', type: 'Inpatient', status: 'Active', start: '2026-12-01T00:00Z', location: 'Ward 3A' };
  const events = [{ encounterId: stay.id, time: '2026-12-03T08:00Z', wardFrom: 'Ward 4B', wardTo: 'Ward 3A' }];
  const snapshot = { records: [{ patient: { id: 'TEST' }, encounters: [stay], events }], wardLayouts: {}, bedStatuses: {} };
  const days = ward => bedOccupancy(snapshot, [], Date.parse(stay.start), Date.parse('2026-12-02T00:00Z'), ward).occupiedBedDays;
  assert.equal(days('Ward 4B'), 1);
  assert.equal(days('Ward 3A'), 0);
});

test('reports reject impossible dates and count each seeded prescription once after editing', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as();
    for (const [period, date] of [['day', '2026-02-29'], ['month', '2026-13']]) {
      assert.equal((await doctor('/reports/evaluation', 'POST', { period, date, parameters: defaultEvaluation })).status, 400);
    }
    assert.equal((await doctor('/reports/run', 'POST', { spec: spec({ from: '2026-02-31' }) })).status, 400);
    const count = async () => (await doctor('/reports/run', 'POST', { spec: spec({ dataset: 'prescriptions', groupBy: 'status' }) })).data;
    const before = await count();
    assert.equal(before.total, patientRecords.flatMap(record => record.medications).filter(item => item.start.startsWith('2026')).length);
    assert.equal((await doctor('/medications/med-ondansetron/stop', 'POST', { reason: 'No longer needed' })).status, 200);
    const after = await count();
    assert.equal(after.total, before.total);
    const active = result => result.rows.find(row => row.key === 'Active').value;
    assert.equal(active(after), active(before) - 1);
  } finally { await app.close(); }
});
