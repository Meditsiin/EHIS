import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { seedTemplates } from '../ehr/outpatient.js';

const patientId = 'DEMO-2062';
async function fixture(databasePath) {
  const directory = databasePath ? null : await mkdtemp(path.join(tmpdir(), 'ehr-resource-dialysis-'));
  const api = createEhrApi({ databasePath: databasePath || path.join(directory, 'ehr') });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}/api/ehr`;
  async function as(userId) {
    let cookie;
    const call = async (route, method = 'GET', body) => {
      const response = await fetch(origin + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    assert.equal((await call('/session', 'POST', { userId, password: demoPassword })).status, 200);
    assert.equal((await call(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    return call;
  }
  return { as, async close() { await new Promise(resolve => server.close(resolve)); api.close(); if (directory) await rm(directory, { recursive: true, force: true }); } };
}
const visit = (templateId = 'TPL-RILEY-HD2', start = '2026-12-04T10:00:00Z', extra = {}) => ({ patientId, templateId, start, visitType: 'Procedure', priority: 'Routine', reason: 'Haemodialysis session', confirmWarnings: true, ...extra });

test('ownerless dialysis keeps the booking author and can arrive, finish and cancel without assigning a doctor', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    let result = await doctor('/appointments', 'POST', visit());
    assert.equal(result.status, 200, result.data.error);
    let appointment = result.data.outpatient.appointments.at(-1);
    assert.equal(appointment.userId, null);
    assert.equal(appointment.createdBy, 'Andres Mägi');
    assert.equal(appointment.createdById, 'demo-andres');
    result = await nurse(`/appointments/${appointment.id}/arrive`, 'POST', { expectedVersion: appointment.version });
    assert.equal(result.status, 200, result.data.error);
    appointment = result.data.outpatient.appointments.find(item => item.id === appointment.id);
    const encounter = result.data.records.find(item => item.patient.id === patientId).encounters.find(item => item.id === appointment.encounterId);
    assert.equal(encounter.responsibleUserId, null);
    assert.equal(encounter.responsible, null);
    assert.equal(encounter.location, 'Dialysis · Dialysis station 2');
    result = await nurse(`/appointments/${appointment.id}/finish`, 'POST', { expectedVersion: appointment.version });
    assert.equal(result.status, 200, result.data.error);
    assert.equal(result.data.records.find(item => item.patient.id === patientId).encounters.find(item => item.id === encounter.id).status, 'Completed');
    result = await doctor('/appointments', 'POST', visit('TPL-RILEY-HD1', '2026-12-07T05:30:00Z'));
    assert.equal(result.status, 200, result.data.error);
    appointment = result.data.outpatient.appointments.at(-1);
    result = await nurse(`/appointments/${appointment.id}/cancel`, 'POST', { expectedVersion: appointment.version, reason: 'Patient request' });
    assert.equal(result.status, 200, result.data.error);
    assert.equal(result.data.outpatient.appointments.at(-1).status, 'Cancelled');
  } finally { await app.close(); }
});

test('explicit dialysis staff can supply the responsible clinician independently of calendar ownership', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    let result = await doctor('/appointments', 'POST', visit(undefined, undefined, { staffIds: ['demo-rasmus'] }));
    assert.equal(result.status, 200, result.data.error);
    const appointment = result.data.outpatient.appointments.at(-1);
    assert.equal(appointment.userId, null);
    result = await doctor(`/appointments/${appointment.id}/arrive`, 'POST', { expectedVersion: appointment.version });
    assert.equal(result.status, 200, result.data.error);
    const arrived = result.data.outpatient.appointments.find(item => item.id === appointment.id);
    const encounter = result.data.records.find(item => item.patient.id === patientId).encounters.find(item => item.id === arrived.encounterId);
    assert.equal(encounter.responsibleUserId, 'demo-rasmus');
    assert.equal(encounter.responsible, 'Rasmus Kuusk');
  } finally { await app.close(); }
});

test('independent external dialysis stations book simultaneously; resource-calendar changes require management rights', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const template = { userId: null, clinic: 'Dialysis', room: 'Keila station 1', deviceId: null, weekdays: [1, 5], from: '12:00', to: '16:00', slotMinutes: 240, validFrom: '2026-12-04', validTo: '2027-01-31', restriction: null, ruleMode: 'block' };
    assert.equal((await nurse('/calendar/templates', 'POST', template)).status, 403);
    let result = await doctor('/calendar/templates', 'POST', template);
    assert.equal(result.status, 200, result.data.error);
    const first = result.data.outpatient.templates.at(-1);
    result = await doctor('/calendar/templates', 'POST', { ...template, room: 'Keila station 2' });
    assert.equal(result.status, 200, result.data.error);
    const second = result.data.outpatient.templates.at(-1);
    assert.equal((await doctor(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    assert.equal((await doctor(`/patients/${patientId}/encounters`, 'POST', { type: 'Outpatient', clinic: 'Dialysis', room: template.room, reason: 'Untrusted direct request', responsibleUserId: null })).status, 400, 'Only arrival from a validated stored resource booking may omit the responsible doctor');
    assert.equal((await doctor('/appointments', 'POST', visit(first.id))).status, 200);
    result = await doctor('/appointments', 'POST', visit(second.id, undefined, { patientId: 'DEMO-2048' }));
    assert.equal(result.status, 200, result.data.error);
    const external = result.data.outpatient.appointments.find(item => item.templateId === first.id);
    result = await doctor(`/appointments/${external.id}/arrive`, 'POST', { expectedVersion: external.version });
    assert.equal(result.status, 200, result.data.error);
    const arrived = result.data.outpatient.appointments.find(item => item.id === external.id);
    assert.equal(result.data.records.find(item => item.patient.id === patientId).encounters.find(item => item.id === arrived.encounterId).location, 'Dialysis · Keila station 1');
    assert.equal((await nurse(`/calendar/templates/${second.id}/remove`, 'POST', {})).status, 403);
  } finally { await app.close(); }
});

test('legacy seed ownership migration is audited, versioned and preserves booking authors and historical care', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehr-resource-dialysis-migration-'));
  const databasePath = path.join(directory, 'ehr');
  let app;
  try {
    const setup = createEhrApi({ databasePath }); setup.close();
    const db = new PostgresDatabase(databasePath);
    const template = { ...seedTemplates.find(item => item.id === 'TPL-RILEY-HD1'), kind: 'template', userId: 'demo-rasmus', createdBy: 'Andres Mägi' };
    const appointment = { id: 'LEGACY-DIALYSIS', patientId, templateId: template.id, clinic: 'Dialysis', room: template.room, deviceId: template.deviceId, userId: 'demo-rasmus', start: '2026-12-07T05:30:00Z', end: '2026-12-07T09:30:00Z', visitType: 'Procedure', priority: 'Routine', status: 'Booked', version: 3, createdBy: 'Andres Mägi', createdById: 'demo-andres', staffIds: ['demo-eleri'] };
    db.prepare('INSERT INTO calendar_entries(id,data) VALUES (?,?)').run(template.id, JSON.stringify(template));
    const personalTemplate = { ...seedTemplates.find(item => item.id === 'TPL-RILEY-HD2'), kind: 'template', userId: 'demo-rasmus', restriction: 'own' };
    db.prepare('INSERT INTO calendar_entries(id,data) VALUES (?,?)').run(personalTemplate.id, JSON.stringify(personalTemplate));
    const insert = db.prepare('INSERT INTO appointments(id,data) VALUES (?,?)');
    insert.run(appointment.id, JSON.stringify(appointment));
    insert.run('HISTORICAL-DIALYSIS', JSON.stringify({ ...appointment, id: 'HISTORICAL-DIALYSIS', status: 'Finished', encounterId: 'old-care' }));
    insert.run('EXPLICIT-DIALYSIS', JSON.stringify({ ...appointment, id: 'EXPLICIT-DIALYSIS', userId: 'demo-eleri' }));
    insert.run('PERSONAL-DIALYSIS', JSON.stringify({ ...appointment, id: 'PERSONAL-DIALYSIS', templateId: personalTemplate.id }));
    db.close();
    app = await fixture(databasePath);
    const doctor = await app.as('demo-andres');
    let result = await doctor('/workspace');
    assert.equal(result.data.outpatient.templates.find(item => item.id === template.id).userId, null);
    assert.equal(result.data.outpatient.templates.find(item => item.id === personalTemplate.id).userId, 'demo-rasmus');
    const migrated = result.data.outpatient.appointments.find(item => item.id === appointment.id);
    assert.deepEqual({ ...migrated, userId: appointment.userId, version: appointment.version, updatedAt: undefined }, { ...appointment, updatedAt: undefined });
    assert.equal(migrated.userId, null); assert.equal(migrated.version, 4);
    assert.equal(result.data.outpatient.appointments.find(item => item.id === 'HISTORICAL-DIALYSIS').userId, 'demo-rasmus');
    assert.equal(result.data.outpatient.appointments.find(item => item.id === 'EXPLICIT-DIALYSIS').userId, 'demo-eleri');
    assert.equal(result.data.outpatient.appointments.find(item => item.id === 'PERSONAL-DIALYSIS').userId, 'demo-rasmus', 'Explicit owner-only booking rules retain their configured owner');
    assert.equal((await doctor(`/appointments/${appointment.id}/cancel`, 'POST', { expectedVersion: 3, reason: 'Stale page' })).status, 409);
    assert.equal((await doctor(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    result = await doctor(`/patients/${patientId}/history`);
    assert.equal(result.status, 200, result.data.error);
    const audit = result.data.history.find(item => item.action === 'appointment.calendar-corrected');
    assert.equal(audit.userId, 'system'); assert.equal(audit.before.userId, 'demo-rasmus'); assert.equal(audit.after.userId, null);
    await app.close(); app = null;
    app = await fixture(databasePath);
    const afterRestart = await app.as('demo-andres');
    assert.equal((await afterRestart(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    result = await afterRestart(`/patients/${patientId}/history`);
    assert.equal(result.data.history.filter(item => item.action === 'appointment.calendar-corrected').length, 1, 'Migration is idempotent on restart');
    result = await afterRestart('/workspace');
    assert.equal(result.data.outpatient.appointments.find(item => item.id === appointment.id).version, 4);
  } finally { await app?.close(); await rm(directory, { recursive: true, force: true }); }
});
