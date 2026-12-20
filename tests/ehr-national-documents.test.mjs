import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { cdaDocument } from '../server/ehr-fhir.mjs';
import { patientRecords } from '../ehr/model.js';

const maya = 'DEMO-2048';
let app;
test.before(async () => { app = await fixture(); });
test.after(() => app.close());

test('a national document names its addressee in the message, its log row and the CDA', async () => {
  const nurse = await app.as('demo-jaana');
  const send = (input, clientRef) => nurse('/interop/exchange', 'POST', { patientId: maya, encounterId: 'current', type: 'tis-document', input, clientRef });
  const sent = await send({ documentType: 'nursing-epicrisis', addressee: '  Haapsalu Hospital, rehabilitation unit ' }, 'addressed');
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const row = sent.data.interop.messages.find(item => item.clientRef === 'addressed');
  assert.equal(row.addressee, 'Haapsalu Hospital, rehabilitation unit');
  assert.equal(JSON.parse((await nurse(`/interface-messages/${row.id}`)).data.request).addressee, 'Haapsalu Hospital, rehabilitation unit');
  assert.equal((await send({ documentType: 'nursing-epicrisis', addressee: 'x'.repeat(161) })).status, 400);
  const record = patientRecords[0];
  const doc = { id: 'EPI-1', kind: 'epicrisis', encounterId: record.encounters[0].id, signedAt: '2026-12-04T10:00:00Z', author: 'Demo doctor', sections: {}, diagnoses: [], labs: [] };
  assert.match(cdaDocument(record, doc, { addressee: 'Rehab <unit>' }), /<informationRecipient><intendedRecipient><receivedOrganization><name>Rehab &lt;unit&gt;<\/name>/);
  assert.doesNotMatch(cdaDocument(record, doc), /informationRecipient/);
});

test('laboratory staff read Help documents but not evaluation reports', async () => {
  const lab = await app.as('demo-anneli');
  assert.equal((await lab('/ops/docs/manual', 'GET', undefined, 'laboratory')).status, 200);
  assert.equal((await lab('/reports/evaluation', 'POST', { period: 'day', date: '2026-12-04', parameters: ['labOrders', 'labResults'] }, 'laboratory')).status, 403);
});
