// Simulation 10 follow-ups: addressed national documents, referral questions in the chart, formulary search and register.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { cdaDocument } from '../server/ehr-fhir.mjs';
import { exchangeType } from '../ehr/interop.js';
import { referralEvents } from '../ehr/referrals.js';
import { formulary, searchFormulary, patientRecords } from '../ehr/model.js';
import { drugInfo } from '../ehr/medication-chart.js';

const maya = 'DEMO-2048';
async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-sim10-'));
  const api = createEhrApi({ databasePath: path.join(directory, 'ehr'), simulation: true });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}/api/ehr`;
  async function as(userId, role = 'clinician') {
    let cookie;
    const call = async (route, method = 'GET', body) => {
      const response = await fetch(origin + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': role, ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    assert.equal((await call('/session', 'POST', { userId, password: demoPassword })).status, 200);
    return call;
  }
  return { as, async close() { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}

test('a national document can name its addressee, which reaches the message, its log row and the CDA', async () => {
  assert.ok(exchangeType('tis-document').fields.some(field => field.id === 'addressee' && field.type === 'text' && field.max === 160));
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    const send = (input, clientRef) => nurse('/interop/exchange', 'POST', { patientId: maya, encounterId: 'current', type: 'tis-document', input, clientRef });
    const sent = await send({ documentType: 'nursing-epicrisis', addressee: '  Haapsalu Hospital, rehabilitation unit ' }, 'sim10-addressed');
    assert.equal(sent.status, 200, JSON.stringify(sent.data));
    const row = sent.data.interop.messages.find(item => item.clientRef === 'sim10-addressed');
    assert.equal(row.addressee, 'Haapsalu Hospital, rehabilitation unit');
    const detail = (await nurse(`/interface-messages/${row.id}`)).data;
    assert.equal(JSON.parse(detail.request).addressee, 'Haapsalu Hospital, rehabilitation unit');
    const plain = await send({ documentType: 'nursing-epicrisis', addressee: '' }, 'sim10-plain');
    assert.equal(plain.status, 200);
    assert.equal(plain.data.interop.messages.find(item => item.clientRef === 'sim10-plain').addressee, undefined, 'An empty addressee is left out');
    assert.equal((await send({ documentType: 'nursing-epicrisis', addressee: 'x'.repeat(161) })).status, 400);
    assert.equal((await send({ documentType: 'nursing-epicrisis', addressee: 42 })).status, 400);
  } finally { await app.close(); }
  const record = patientRecords[0];
  const doc = { id: 'EPI-SIM10', kind: 'epicrisis', encounterId: record.encounters[0].id, signedAt: '2026-12-04T10:00:00Z', author: 'Demo doctor', sections: {}, diagnoses: [], labs: [] };
  assert.match(cdaDocument(record, doc, { addressee: 'Rehab <unit>' }), /<informationRecipient><intendedRecipient><receivedOrganization><name>Rehab &lt;unit&gt;<\/name>/);
  assert.doesNotMatch(cdaDocument(record, doc), /informationRecipient/);
});

test('a referral event carries the question for the chart event detail', () => {
  const [event] = referralEvents([{ id: 'REF-1', patientId: maya, encounterId: 'current', createdAt: '2026-12-04T10:00:00Z', status: 'Requested', priority: 'Routine', requester: 'Demo', targetType: 'outpatient', targetId: 'cardiology', question: 'Is an echocardiogram needed?' }], maya);
  assert.equal(event.question, 'Is an echocardiogram needed?');
});

test('formulary search matches a strength and every formulary medicine has a register entry', () => {
  for (const query of ['ramipril', 'Ramipril 5 mg', 'ramipril 5mg']) assert.deepEqual(searchFormulary(query).map(item => item.drug.id), ['ramipril'], query);
  for (const drug of formulary) {
    const info = drugInfo(drug.id);
    assert.ok(info, `${drug.id} has no register entry, so the Formulary tab cannot draw it`);
    for (const product of drug.products) assert.ok(info.gtin[product.route], `${drug.id} ${product.route} has no GTIN`);
  }
});

test('laboratory staff can load Help documents; evaluation reports are for department heads (SIM12)', async () => {
  const app = await fixture();
  try {
    const lab = await app.as('demo-anneli', 'laboratory');
    const docs = await lab('/ops/docs');
    assert.equal(docs.status, 200);
    assert.ok(docs.data.documents.length);
    assert.equal((await lab(`/ops/docs/${docs.data.documents[0].id}`)).status, 200);
    const report = await lab('/reports/evaluation', 'POST', { period: 'day', date: '2026-12-04', parameters: ['labOrders', 'labResults'] });
    assert.equal(report.status, 403, JSON.stringify(report.data));
  } finally { await app.close(); }
});
