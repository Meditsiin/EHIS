import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { specialtyBadges, study } from '../ehr/specialties.js';
import { serviceRows } from '../ehr/billing.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051';

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-research-'));
  const api = createEhrApi({ databasePath: path.join(directory, 'ehr') });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}/api/ehr`;
  async function as(userId) {
    let cookie;
    const call = async (route, method = 'GET', body) => {
      const response = await fetch(origin + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: response.headers.get('content-type')?.includes('json') ? await response.json() : await response.text() };
    };
    assert.equal((await call('/session', 'POST', { userId: 'demo-andres', password: demoPassword })).status, 200);
    if (userId !== 'demo-andres') assert.equal((await call('/session', 'POST', { userId, password: demoPassword })).status, 200);
    return call;
  }
  return { as, async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}

test('a newly enrolled study patient is visible to another treating staff member with the blinded arm intact', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-siim'), nurse = await app.as('demo-jaana'), admin = await app.as('demo-andres');
    const response = await doctor('/specialties', 'POST', { patientId: maya, encounterId: null, kind: 'studyEnrolment', values: { studyId: 'HEART-EE', arm: 'Blinded', consentDate: '2026-12-03', subjectId: 'HEE-STAFF-TEST' } });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const record = (await nurse('/workspace')).data.records.find(item => item.patient.id === maya);
    const enrolment = record.specialties.find(item => item.kind === 'studyEnrolment');
    assert.equal(enrolment.values.arm, 'Blinded');
    assert.equal(enrolment.values.subjectId, 'HEE-STAFF-TEST');
    assert.ok(specialtyBadges(record).some(badge => badge.id === enrolment.id && badge.params.study === 'HEART-EE'));
    assert.ok(study(enrolment.values.studyId).contact);
    assert.ok(study(enrolment.values.studyId).prohibitedDrugIds.includes('ibuprofen'));
    const extract = await admin('/interop/dataset?study=HEART-EE&fields=study_arm');
    assert.equal(extract.status, 200);
    assert.doesNotMatch(extract.data, /HEE-STAFF-TEST/, 'Screening subjects without research opt-in stay out of extracts');
    assert.doesNotMatch(extract.data, /Study drug|Placebo/);
    assert.equal((await nurse('/interop/dataset?study=HEART-EE&fields=study_arm')).status, 403);
  } finally { await app.close(); }
});

test('study funding is authorised, retained through order edits and separated in submitted sponsor and ordinary invoices', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres'), investigator = await app.as('demo-eleri'), outsideTeam = await app.as('demo-siim'), nurse = await app.as('demo-jaana');
    for (const call of [investigator, outsideTeam, nurse]) assert.equal((await call(`/patients/${leo}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    const command = { patientId: leo, encounterId: 'current', testIds: ['hb'], timing: 'now', priority: 'routine', studyId: 'HEART-EE' };
    assert.equal((await outsideTeam('/orders', 'POST', command)).status, 403);
    assert.equal((await nurse('/orders', 'POST', command)).status, 403);
    assert.equal((await investigator('/orders', 'POST', { ...command, patientId: maya })).status, 400, 'A study must have this patient’s consented enrolment');
    assert.equal((await investigator('/orders', 'POST', { ...command, sponsorPayerId: 'payer-hif' })).status, 400, 'The client cannot choose the sponsor payer');
    let response = await investigator('/orders', 'POST', command);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const order = response.data.orders.at(-1), protocol = study('HEART-EE');
    assert.deepEqual([order.studyId, order.studySponsor, order.sponsorPayerId], [protocol.id, protocol.sponsor, protocol.payerId]);
    const { encounterId, ...edit } = command;
    response = await investigator(`/orders/${order.id}`, 'PUT', { ...edit, priority: 'urgent', expectedVersion: 1 });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.deepEqual(response.data.orders.filter(item => item.id === order.id).map(item => [item.studyId, item.studySponsor, item.sponsorPayerId]), [[protocol.id, protocol.sponsor, protocol.payerId]]);
    const record = response.data.records.find(item => item.patient.id === leo);
    const billingRow = serviceRows(record, 'current', { config: response.data.admin.config, orders: response.data.orders }).find(row => row.studyId === protocol.id);
    assert.deepEqual([billingRow.orderedBy, billingRow.orderedRole, billingRow.orderedUnit], [order.requestedBy, order.requesterRole, order.requesterUnit], 'Editing retains the original ordering clinician, profession and unit in billing');
    assert.equal((await investigator(`/orders/${order.id}`, 'PUT', { ...edit, studyId: '', expectedVersion: 2 })).status, 400, 'Editing cannot move an order into ordinary funding');
    const issue = payerId => admin('/billing/invoices', 'POST', { patientId: leo, encounterId: 'current', kind: 'Invoice', payerId });
    response = await issue(protocol.payerId);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const sponsor = response.data.billing.invoices.at(-1);
    assert.equal(sponsor.status, 'Issued');
    assert.equal(sponsor.lines.length, 1);
    assert.ok(sponsor.lines.every(line => line.studyId === protocol.id && line.studySponsor === protocol.sponsor));
    assert.deepEqual(response.data.billing.messages.find(item => item.id === sponsor.messageId).message.lines, sponsor.lines);
    response = await issue('payer-hif');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const ordinary = response.data.billing.invoices.at(-1);
    assert.equal(ordinary.status, 'Issued');
    assert.ok(ordinary.lines.length > 0);
    assert.ok(ordinary.lines.every(line => !line.studyId && !sponsor.lines.some(sponsored => sponsored.id === line.id)));
    assert.equal((await issue(protocol.payerId)).status, 409, 'One sponsor invoice per encounter');
    assert.equal((await issue('payer-hif')).status, 409, 'One ordinary invoice per encounter');
  } finally { await app.close(); }
});
