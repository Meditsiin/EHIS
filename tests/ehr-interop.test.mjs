import { accessActionLabel, accessReasonText } from '../ehr/access-log.js';
import { sample } from '../ehr/catalogue-data.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { createEhrApi } from '../server/ehr-api.mjs';
import { pdfText, pdfValues } from '../server/ehr-fhir.mjs';
import { validLaunchUrl, fileTypeMatches, parseHl7, keywordList, questionnaireScore, questionnaires, inboundSample, exchangeTypes, systemOf, tjtSubmissions, datasetRows } from '../ehr/interop.js';
import { demoNow, patientRecords, tests } from '../ehr/model.js';
import { demoPassword } from '../server/ehr-security.mjs';
import { epicrisisCandidates, defaultSelection } from '../ehr/discharge.js';

test('only local launch paths can carry an internal patient identifier', () => {
  assert.ok(validLaunchUrl('/api/ehr/fhir/Patient/{patientId}'));
  assert.ok(validLaunchUrl('https://example.test/'));
  assert.equal(validLaunchUrl('/patients/{personalCode}'), false);
  assert.equal(validLaunchUrl('https://example.test/{patientId}'), false);
  assert.equal(validLaunchUrl('//example.test/'), false);
});

const maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';
const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
const at = new Date(Date.parse(demoNow) - 30 * 60000).toISOString();
const patientOf = id => patientRecords.find(record => record.patient.id === id).patient;
// A one-page PDF whose content stream is Flate-compressed, as device reports usually are.
function devicePdf(lines) {
  const content = deflateSync(Buffer.from(`BT /F1 12 Tf 72 720 Td ${lines.map(line => `(${line}) Tj 0 -16 Td`).join(' ')} ET`, 'latin1'));
  return Buffer.concat([Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), content, Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1')]);
}

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-interop-'));
  const api = createEhrApi({ databasePath: path.join(directory, 'ehr') });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  // Match scripts/serve.mjs when a long workflow reuses an idle connection.
  server.keepAliveTimeout = 65000;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const request = async (route, { method = 'GET', body, role = 'clinician', cookie } = {}) => {
    const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': role, ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const type = response.headers.get('content-type') || '';
    return { status: response.status, headers: response.headers, cookie: response.headers.get('set-cookie')?.split(';')[0], data: type.includes('json') ? await response.json() : Buffer.from(await response.arrayBuffer()) };
  };
  async function as(userId) {
    let cookie;
    const call = async (route, method = 'GET', body, role = 'clinician') => { const result = await request(route, { method, body, role, cookie }); cookie = result.cookie || cookie; return result; };
    await call('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
    if (userId !== 'demo-andres') assert.equal((await call('/session', 'POST', { userId, password: demoPassword })).status, 200);
    return call;
  }
  return { as, request, async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}
const latest = (data, ref) => data.interop.messages.findLast(item => item.clientRef === ref);
const send = (call, type, patientId, encounterId, input, ref = type) => call('/interop/exchange', 'POST', { type, patientId, encounterId, input, clientRef: ref });

test('ward meal exports require ward access and include only readable charts, including retries', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres');
    const full = await send(admin, 'kitchen-meals', undefined, undefined, { ward: 'Ward 4B' }, 'full-meals');
    assert.equal(full.status, 200);
    const fullMessage = latest(full.data, 'full-meals');
    assert.equal(fullMessage.patientIds, undefined, 'Workspace summaries withhold the private disclosure scope');
    assert.equal((await admin(`/interface-messages/${fullMessage.id}?download=1`)).status, 200);
    assert.equal((await admin('/admin/roles/study-doctor', 'PUT', { label: 'Study doctor', basedOn: 'doctor', permissions: ['exchangeData'], adGroup: '', idleMinutes: null, studyIds: ['HEART-EE'] })).status, 200);
    const assignment = { roles: ['study-doctor'], admin: false, headOf: null, grants: [], revokes: [], idleMinutes: null, wardId: '4b' };
    assert.equal((await admin('/admin/users/demo-eleri', 'PUT', assignment)).status, 200);
    const doctor = await app.as('demo-eleri');
    assert.equal((await doctor(`/interface-messages/${fullMessage.id}`)).status, 403, 'A global message cannot bypass the chart restriction');
    assert.equal((await doctor(`/interface-messages/${fullMessage.id}?download=1`)).status, 403);
    assert.equal((await send(doctor, 'kitchen-meals', undefined, undefined, { ward: 'Ward 3A' })).status, 403, 'Individual chart or clinical rights cannot grant another ward');
    let response = await send(doctor, 'kitchen-meals', undefined, undefined, { ward: 'Ward 4B' }, 'scoped-meals');
    assert.equal(response.status, 200);
    let message = latest(response.data, 'scoped-meals');
    const request = JSON.parse((await doctor(`/interface-messages/${message.id}`)).data.request);
    assert.deepEqual(request.meals.map(meal => meal.initials), ['LA'], 'The study restriction excludes unrelated ward patients');
    assert.equal((await admin('/admin/interfaces/kitchen', 'PUT', { mode: 'Simulated outage' })).status, 200);
    response = await send(doctor, 'kitchen-meals', undefined, undefined, { ward: 'Ward 4B' }, 'failed-meals');
    message = latest(response.data, 'failed-meals');
    assert.equal(message.status, 'Failed');
    assert.equal((await admin('/admin/users/demo-eleri', 'PUT', { ...assignment, wardId: '3a' })).status, 200);
    assert.equal((await doctor(`/interface-messages/${message.id}`)).status, 403, 'The original sender loses raw-log access with the ward grant');
    assert.equal((await doctor(`/interface-messages/${message.id}/retry`, 'POST', {})).status, 403, 'Retries recheck the current ward grant');
  } finally { await app.close(); }
});

test('portal exposes just the reviewed version of the stool assay to its patient', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    const order = await doctor('/orders', 'POST', { patientId: maya, testIds: ['cdiff'], timing: 'now', priority: 'urgent' });
    assert.equal(order.status, 200, order.data.error);
    const id = `order:${maya}:${order.data.orders.filter(row => row.patientId === maya).at(-1).id}`;
    for (const status of ['Collected', 'Specimen received']) {
      const step = await (status === 'Collected' ? doctor : lab)('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status }, status === 'Collected' ? 'clinician' : 'laboratory');
      assert.equal(step.status, 200, step.data.error);
    }
    const session = await app.request('/portal/session', { method: 'POST', body: { personalCode: patientOf(maya).personalCode } });
    const panel = async () => (await app.request('/portal/me', { cookie: session.cookie })).data.results.filter(row => row.testId.startsWith('cdiff-'));
    const publish = async (cdiff, expectedVersion) => {
      const method = expectedVersion ? 'amend' : 'release';
      const response = await lab(`/lab-results/${encodeURIComponent(id)}/${method}`, 'POST', { patientId: maya, expectedVersion, ...(expectedVersion ? { reason: 'Corrected fictional assay' } : {}),
        micro: { material: 'Stool', cdiff, comment: 'Internal result note' } }, 'laboratory');
      assert.equal(response.status, 200, response.data.error);
    };
    const review = expectedVersion => doctor('/acknowledgements', 'POST', { sourceType: 'lab', sourceId: id, expectedVersion });
    await publish({ toxin: 'Negative', pcr: 'Negative' }, 0);
    assert.deepEqual(await panel(), []);
    assert.equal((await review(1)).status, 200);
    assert.deepEqual((await panel()).map(item => [item.testId, item.value]), [['cdiff-toxin', 'Negative'], ['cdiff-pcr', 'Negative']]);
    await publish({ pcr: 'Positive' }, 1);
    assert.deepEqual(await panel(), []);
    assert.equal((await review(2)).status, 200);
    const rows = await panel();
    assert.deepEqual(rows.map(item => [item.testId, item.value]), [['cdiff-pcr', 'Positive']]);
    assert.ok(!JSON.stringify(rows).includes('Internal result note'));
  } finally { await app.close(); }
});

test('portal and HL7 use the released range, and a critical amendment requires its own review', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    const order = await doctor('/orders', 'POST', { patientId: maya, testIds: ['hb'], timing: 'now', priority: 'routine' });
    const id = `order:${maya}:${order.data.orders.at(-1).id}`, route = `/lab-results/${encodeURIComponent(id)}`;
    for (const status of ['Collected', 'Specimen received', 'In progress']) {
      const step = await (status === 'Collected' ? doctor : lab)('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status }, status === 'Collected' ? 'clinician' : 'laboratory');
      assert.equal(step.status, 200, step.data.error);
    }
    const result = { patientId: maya, analyserId: 'sysmex', values: { hb: 155 }, notDone: order.data.orders.at(-1).testIds.filter(id => id !== 'hb'), expectedVersion: 0 };
    const released = await lab(route + '/release', 'POST', result, 'laboratory');
    assert.equal(released.status, 200, released.data.error);
    const session = await app.request('/portal/session', { method: 'POST', body: { personalCode: patientOf(maya).personalCode } });
    const hb = async () => (await app.request('/portal/me', { cookie: session.cookie })).data.results.find(row => row.testId === 'hb');
    assert.deepEqual((await hb()).reference, [117, 153]);
    const messages = (await doctor(`/patients/${maya}/hl7`)).data.messages;
    assert.ok(messages.some(message => message.type === 'ORU^R01' && message.text.includes('|155|g/L|117-153|')));
    const review = expectedVersion => doctor('/acknowledgements', 'POST', { sourceType: 'lab', sourceId: id, expectedVersion });
    assert.equal((await review(1)).status, 200);
    const amended = await lab(route + '/amend', 'POST', { ...result, values: { hb: 65 }, expectedVersion: 1, reason: 'Corrected result' }, 'laboratory');
    assert.equal(amended.status, 200, amended.data.error);
    assert.notEqual((await hb())?.value, 65);
    assert.equal((await review(2)).status, 200);
    assert.equal((await hb()).value, 65);
  } finally { await app.close(); }
});

test('configured laboratory registry automation sends versioned results and references, retaining failures for retry', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    let response = await doctor('/orders', 'POST', { patientId: maya, panelId: 'crp', timing: 'now', priority: 'routine' });
    const id = `order:${maya}:${response.data.orders.at(-1).id}`;
    for (const status of ['Collected', 'Specimen received', 'In progress']) {
      response = await (status === 'Collected' ? doctor : lab)('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status }, status === 'Collected' ? 'clinician' : 'laboratory');
      assert.equal(response.status, 200, JSON.stringify(response.data));
    }
    response = await lab(`/lab-results/${encodeURIComponent(id)}/release`, 'POST', { patientId: maya, values: { crp: 4 }, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.ok(!response.data.interop.messages.some(message => message.exchange === 'registry-lab'));
    const session = await app.request('/portal/session', { method: 'POST', body: { personalCode: patientOf(maya).personalCode } });
    await app.request('/portal/consents', { cookie: session.cookie, method: 'POST', body: { consents: { research: true } } });
    assert.equal((await doctor('/admin/interface-rules/lab-registry', 'PUT', { enabled: true })).status, 200);
    response = await lab(`/lab-results/${encodeURIComponent(id)}/amend`, 'POST', { patientId: maya, values: { crp: 8 }, expectedVersion: 1, reason: 'Corrected analytical value' }, 'laboratory');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    let message = response.data.interop.messages.findLast(message => message.exchange === 'registry-lab');
    assert.equal(message.status, 'Accepted'); const structured = JSON.parse((await doctor(`/interface-messages/${message.id}`)).data.request); assert.equal(structured.version, 2); assert.equal(structured.observations[0].value, 8); assert.ok(structured.observations[0].reference.method);
    assert.equal((await doctor('/admin/interfaces/research', 'PUT', { mode: 'Simulated outage' })).status, 200);
    response = await lab(`/lab-results/${encodeURIComponent(id)}/amend`, 'POST', { patientId: maya, values: { crp: 9 }, expectedVersion: 2, reason: 'Second analytical correction' }, 'laboratory');
    assert.equal(response.status, 200, 'Registry unavailability cannot lose a released clinical result');
    message = response.data.interop.messages.findLast(message => message.exchange === 'registry-lab'); assert.equal(message.status, 'Failed');
    await doctor('/admin/interfaces/research', 'PUT', { mode: 'Online' });
    response = await doctor(`/interface-messages/${message.id}/retry`, 'POST', {});
    assert.equal(response.status, 200, JSON.stringify(response.data)); assert.equal(response.data.interop.messages.at(-1).status, 'Accepted'); assert.equal(response.data.interop.messages.at(-1).retryOf, message.id);
  } finally { await app.close(); }
});

test('shared helpers: file signatures, HL7 parsing, keywords, questionnaire scores and PDF text', () => {
  const sent = tjtSubmissions({ patient: { id: 'P1' }, caseClosures: [{ submissions: [{ registry: 'Health information system', document: 'Discharge summary', messageId: 'TIS-DEMO-1', status: 'Sent (demo)', at: '2026-12-03T10:00:00Z' }, { registry: 'Cause of death register', document: 'Death notice', at: '2026-12-03T10:00:00Z' }] }], imaging: [{ status: 'Released', label: 'Chest X-ray', releasedAt: '2026-12-02T10:00:00Z' }, { status: 'Scheduled', label: 'CT' }] },
    [{ id: 'M1', patientId: 'P1', system: 'tis', exchange: 'tis-document', status: 'Accepted', documentLabel: 'Case opening notice', at: '2026-12-04T10:00:00Z' }, { id: 'M2', patientId: 'P1', system: 'tis', exchange: 'tis-document', status: 'Rejected', at: '2026-12-04T11:00:00Z' }]);
  assert.deepEqual(sent.map(item => item.label), ['Consolidated report · Chest X-ray', 'Discharge summary', 'Case opening notice'], 'TJT overview: released imaging, Close case summary, accepted documents only');
  assert.ok(fileTypeMatches('image/png', png));
  assert.ok(!fileTypeMatches('application/pdf', png), 'A PNG is not accepted as a PDF');
  assert.ok(fileTypeMatches('application/pdf', devicePdf(['x'])));
  assert.throws(() => parseHl7('PID|1'), /MSH/);
  assert.throws(() => parseHl7('MSH|^~\\&|A\nxx|1'), /segment/);
  const parsed = parseHl7('MSH|^~\\&|LIS|DEMO|EHR|H|20261204080000||ORU^R01|C1|P|2.5\r\nOBR|1||W1');
  assert.deepEqual([parsed.type, parsed.control, parsed.first('OBR')[3]], ['ORU^R01', 'C1', 'W1']);
  assert.deepEqual(keywordList(' Ultrasound, liver;ULTRASOUND ,, '), ['ultrasound', 'liver']);
  assert.deepEqual(questionnaireScore(questionnaires[0], [3, 3, 1, 0, 0]), { score: 7, band: 'Moderate burden' });
  const text = pdfText(devicePdf(['ECHOCARDIOGRAPHY REPORT (demo)', 'LVEF: 55 %', 'TAPSE: 2,1 cm']), inflateSync);
  assert.match(text, /LVEF: 55 %/);
  assert.deepEqual(pdfValues(text).map(item => [item.label, item.value, item.unit]), [['LVEF', 55, '%'], ['TAPSE', 2.1, 'cm']]);
  // Hostile files finish quickly: unmatched delimiters, and a stream that inflates far past the cap.
  const started = performance.now();
  assert.equal(pdfText(Buffer.from('%PDF' + '<'.repeat(2e6)), inflateSync), '');
  assert.ok(pdfText(Buffer.from(`1 0 obj\n<< /Length 1 >>\nstream\nBT ${'('.repeat(1e6)} ET\nendstream\n`), inflateSync).length <= 100000);
  assert.equal(pdfText(Buffer.concat([Buffer.from('1 0 obj\n<< /Filter /FlateDecode >>\nstream\n'), deflateSync(Buffer.alloc(2e7)), Buffer.from('\nendstream\n')]), inflateSync), '');
  assert.ok(performance.now() - started < 3000, 'PDF text extraction stays linear');
  // Every exchange names a known system; national systems carry an X-Road service id.
  for (const type of exchangeTypes) assert.ok(systemOf(type.system), type.id);
  assert.match(systemOf('rr').service, /^EE-DEMO\/GOV\//);
});

test('FHIR R4 facade and CDA export are read-only, need a staff session and map the chart', async () => {
  const app = await fixture();
  try {
    assert.equal((await app.request('/fhir/metadata')).status, 401, 'No session, no FHIR');
    const alex = await app.as('demo-andres');
    const capability = await alex('/fhir/metadata');
    assert.equal(capability.status, 200);
    assert.match(capability.headers.get('content-type'), /application\/fhir\+json/);
    assert.deepEqual(capability.data.rest[0].resource.map(item => item.type), ['Patient', 'Encounter', 'Condition', 'Observation', 'MedicationRequest', 'DiagnosticReport', 'DocumentReference']);
    const byCode = await alex(`/fhir/Patient?identifier=${patientOf(maya).personalCode}`);
    assert.deepEqual([byCode.data.resourceType, byCode.data.total, byCode.data.entry[0].resource.id, byCode.data.entry[0].resource.gender], ['Bundle', 1, maya, 'female']);
    assert.equal((await alex('/fhir/Encounter')).status, 400, 'Searches are by patient');
    assert.equal((await alex(`/fhir/Encounter?patient=${maya}&_sort=date`)).data.issue[0].code, 'not-supported');
    const encounters = await alex(`/fhir/Encounter?patient=Patient/${maya}`);
    assert.ok(encounters.data.entry.some(entry => entry.resource.id === `${maya}.current` && entry.resource.status === 'in-progress' && entry.resource.class.code === 'IMP'));
    const observations = (await alex(`/fhir/Observation?patient=${maya}`)).data.entry.map(entry => entry.resource);
    assert.ok(observations.some(item => item.category[0].coding[0].code === 'laboratory' && item.valueQuantity.unit));
    const hb = observations.find(item => item.code.coding.some(c => c.system === 'http://loinc.org' && c.code === '718-7'));
    assert.equal(hb.valueQuantity.system, 'http://unitsofmeasure.org');
    assert.equal(hb.valueQuantity.code, 'g/L');
    assert.ok(observations.some(item => item.category[0].coding[0].code === 'vital-signs' && item.code.coding[0].system === 'http://loinc.org'));
    const conditions = (await alex(`/fhir/Condition?patient=${maya}`)).data.entry.map(entry => entry.resource);
    assert.ok(conditions.some(item => item.code.coding[0].code === 'K80.2' && item.code.coding[0].system === 'http://hl7.org/fhir/sid/icd-10'));
    // The sample catalogue has no national entry for K80.2. The ICD-10 coding above is always required.
    const national = conditions.some(item => item.code.coding.some(c => c.system === 'https://fhir.ee/CodeSystem/rhk10' && c.code === 'K80.2'));
    assert.equal(national, !sample);
    assert.ok((await alex(`/fhir/MedicationRequest?patient=${maya}`)).data.total > 0);
    assert.ok((await alex(`/fhir/DiagnosticReport?patient=${maya}`)).data.entry.some(entry => entry.resource.category[0].coding[0].code === 'RAD'));
    const read = await alex(`/fhir/Encounter/${maya}.current`);
    assert.equal(read.data.subject.reference, `Patient/${maya}`);
    assert.equal((await alex('/fhir/Encounter/nope')).status, 404);
    assert.equal((await alex('/fhir/Basic?patient=x')).status, 404);

    // A signed discharge summary is exported as HL7 CDA R2 and listed as a DocumentReference.
    const sections = { course: 'Observed and treated.', recommendations: 'Surgical review.', anamnesis: 'Admitted with abdominal pain.', treatment: 'IV fluids.', condition: 'Stable, walking independently.', incapacity: 'None recorded.' };
    const signed = await alex('/discharge-documents', 'POST', { patientId: maya, encounterId: 'current', kind: 'epicrisis', sections, ...defaultSelection(epicrisisCandidates((await alex('/workspace')).data.records.find(record => record.patient.id === maya), 'current')), sign: true });
    assert.equal(signed.status, 200, JSON.stringify(signed.data));
    const doc = signed.data.records.find(record => record.patient.id === maya).dischargeDocuments.find(item => !item.external);
    const cda = await alex(`/discharge-documents/${doc.id}/cda`);
    assert.equal(cda.status, 200);
    const xml = cda.data.toString('utf8');
    assert.match(xml, /<ClinicalDocument xmlns="urn:hl7-org:v3">/);
    assert.match(xml, new RegExp(`extension="${patientOf(maya).personalCode}"`));
    assert.match(xml, /code="K80.2" codeSystem="2.16.840.1.113883.6.3"/);
    assert.match(xml, /<title>Laboratory results<\/title>[\s\S]*<title>Clinical chemistry<\/title><text>(?:<paragraph>[^<]*<\/paragraph>)*<paragraph>[^<]*Alanine aminotransferase 326 U\/L/, 'The signed laboratory rows are exported by discipline');
    assert.match(xml, /<organizer classCode="BATTERY" moodCode="EVN"><code code="Liver panel"/, 'Each analysis is an organizer with its parameters');
    assert.ok(xml.indexOf('<title>Diagnoses</title>') < xml.indexOf('<title>Anamnesis</title>'), 'TEHIK order: diagnoses first');
    assert.equal((await alex('/discharge-documents/ext-maya-2024/cda')).status, 404, 'Other providers\' summaries are not re-exported');
    const references = (await alex(`/fhir/DocumentReference?patient=${maya}`)).data.entry.map(entry => entry.resource);
    const actions = (await alex('/admin/audit?types=access&patient=' + maya)).data.entries.map(entry => entry.action);
    assert.ok(actions.includes('record.fhir') && actions.includes('record.cda'));
    assert.ok(references.some(item => item.content[0].attachment.url === `/api/ehr/discharge-documents/${doc.id}/cda`));
  } finally { await app.close(); }
});

test('chart attachments check type and size, are searchable by keyword and extract PDF values', async () => {
  const app = await fixture();
  try {
    const jamie = await app.as('demo-jaana'), kai = await app.as('demo-kai'), alex = await app.as('demo-andres');
    const base = { patientId: maya, encounterId: 'current', title: 'Wound photo', category: 'Clinical photo', keywords: 'wound, abdomen', fileName: 'wound.png', mime: 'image/png', data: png.toString('base64') };
    assert.equal((await kai('/attachments', 'POST', base)).status, 403, 'Students read only');
    assert.equal((await jamie('/attachments', 'POST', { ...base, mime: 'application/pdf' })).status, 415, 'Content must match the type');
    assert.equal((await jamie('/attachments', 'POST', { ...base, mime: 'image/svg+xml' })).status, 415, 'SVG is not accepted');
    assert.equal((await jamie('/attachments', 'POST', { ...base, data: Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]).toString('base64') })).status, 413);
    assert.equal((await jamie('/attachments', 'POST', { ...base, encounterId: 'nope' })).status, 400);
    const saved = await jamie('/attachments', 'POST', base);
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    const item = saved.data.interop.attachments.at(-1);
    assert.deepEqual([item.keywords, item.size, item.status], [['wound', 'abdomen'], png.length, 'Current']);
    assert.ok(saved.data.records.find(record => record.patient.id === maya).events.some(event => event.attachmentId === item.id), 'The attachment is a chart event');
    const found = async () => (await alex('/search?q=woun%20abdo')).data.results.some(hit => hit.attachmentId === item.id);
    assert(await found(), 'Match word prefixes across the title and keywords');
    const content = await alex(`/attachments/${item.id}/content`);
    assert.match(content.headers.get('content-disposition'), /^attachment/);
    assert.match(content.headers.get('content-security-policy'), /sandbox/);
    assert.equal((await alex('/admin/audit?types=access&patient=' + maya)).data.entries[0].action, 'record.attachment');
    assert.deepEqual([content.status, content.headers.get('content-type'), content.data.equals(png)], [200, 'image/png', true]);
    assert.equal((await alex(`/attachments/${item.id}/void`, 'POST', { reason: 'Wrong patient' })).status, 200, 'Administrators may mark entered in error');
    assert.equal((await jamie(`/attachments/${item.id}/void`, 'POST', { reason: 'Again' })).status, 409);
    assert.equal(await found(), false, 'A voided attachment leaves the search index');

    const pdf = await jamie('/attachments', 'POST', { ...base, title: 'Echo report', category: 'Device report', keywords: 'echo', fileName: 'echo.pdf', mime: 'application/pdf', data: devicePdf(['LVEF: 55 %', 'E/A: 1,2']).toString('base64') });
    const report = pdf.data.interop.attachments.at(-1);
    const extracted = await jamie(`/attachments/${report.id}/extract`, 'POST', {});
    assert.equal(extracted.status, 200, JSON.stringify(extracted.data));
    assert.deepEqual(extracted.data.interop.attachments.at(-1).extracted.values.map(value => [value.label, value.value]), [['LVEF', 55], ['E/A', 1.2]]);
    assert.equal((await jamie(`/attachments/${item.id}/extract`, 'POST', {})).status, 409);
    // Record search finds the document by its extracted text.
    const hits = (await alex('/search?q=LVEF')).data.results;
    assert.ok(hits.some(hit => hit.attachmentId === report.id && hit.snippet.includes('[[LVEF]]')), JSON.stringify(hits));
  } finally { await app.close(); }
});

test('outbound exchanges log request, response, X-Road envelope, rejections, outages and retries', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), kai = await app.as('demo-kai'), jamie = await app.as('demo-jaana');
    assert.equal((await send(kai, 'rr-person', leo)).status, 403, 'Students do not send');
    let result = await send(alex, 'rr-person', leo, undefined, {}, 'rr1');
    let message = latest(result.data, 'rr1');
    assert.deepEqual([message.status, message.warning], ['Accepted', 'The register address differs from the chart.']);
    const detail = (await alex(`/interface-messages/${message.id}`)).data;
    assert.equal(detail.envelope['X-Road-Protocol-Version'], '4.0');
    assert.match(detail.envelope['X-Road-Service'], /population-register/);
    assert.match(JSON.parse(detail.response).address, /Tartu/);

    // Registry validation: Maya's September admission has no main diagnosis; pregnancy notices are for women only.
    result = await send(alex, 'tis-document', maya, 'previous', { documentType: 'outpatient-epicrisis' }, 'tis1');
    assert.deepEqual([latest(result.data, 'tis1').status, latest(result.data, 'tis1').reason], ['Rejected', 'Validation failed: the main diagnosis (ICD-10) is missing.']);
    result = await send(alex, 'tis-document', leo, 'current', { documentType: 'pregnancy-registration' }, 'tis2');
    assert.equal(latest(result.data, 'tis2').status, 'Rejected');
    assert.equal((await send(alex, 'tis-document', leo, 'current', { documentType: 'nope' })).status, 400, 'Bad input is an API error, not a message');
    result = await send(alex, 'tis-document', maya, 'current', { documentType: 'case-open' }, 'tis3');
    assert.equal(latest(result.data, 'tis3').status, 'Accepted');
    // The declarations of intent answer is filed into Patient details with its source, date and message.
    result = await send(alex, 'tis-document', maya, 'current', { documentType: 'will-query' }, 'tis4');
    const declarations = result.data.records.find(item => item.patient.id === maya).patient.declarations;
    assert.deepEqual([declarations.organDonation, declarations.source, declarations.messageId], ['Not expressed', 'Health information system (TIS)', latest(result.data, 'tis4').id]);
    const diagnostics = `/patients/${maya}/exchange-diagnostics`;
    assert.equal((await jamie(diagnostics)).status, 403);
    const history = await alex(diagnostics);
    assert.equal(history.status, 200);
    assert.ok(history.data.messages.every(item => item.patientId === maya && !('request' in item) && !('response' in item)));
    assert.ok(history.data.systems.some(item => item.id === 'tis' && item.mode === 'Online'));
    const entry = history.data.messages.find(item => item.id === declarations.messageId);
    assert.ok(Number.isFinite(entry.processingMs));
    assert.equal(entry.records[0].kind, 'declarations');

    // A simulated outage fails the message; it is sent again once the interface is back online.
    assert.equal((await jamie('/admin/interfaces/imu', 'PUT', { mode: 'Simulated outage', vendor: null, launchUrl: '' })).status, 403);
    assert.equal((await alex('/admin/interfaces/imu', 'PUT', { mode: 'Simulated outage', vendor: null, launchUrl: '' })).status, 200);
    const immunisation = { vaccine: 'Influenza (inactivated)', doseNumber: 1, batch: 'FLU-2026', payer: 'Health Insurance Fund' };
    result = await send(alex, 'imu-notice', maya, 'current', immunisation, 'imu1');
    message = latest(result.data, 'imu1');
    assert.equal(message.status, 'Failed');
    assert.equal(result.data.interop.rows.filter(row => row.kind === 'immunisation').length, 0, 'Nothing is recorded without a reply');
    assert.equal((await alex(`/interface-messages/${message.id}/retry`, 'POST', { clientRef: 'imu2' })).data.interop.messages.at(-1).status, 'Failed');
    await alex('/admin/interfaces/imu', 'PUT', { mode: 'Online', vendor: null, launchUrl: '' });
    result = await alex(`/interface-messages/${message.id}/retry`, 'POST', { clientRef: 'imu3' });
    assert.deepEqual([latest(result.data, 'imu3').status, latest(result.data, 'imu3').retryOf], ['Accepted', message.id]);
    assert.equal(result.data.interop.rows.filter(row => row.kind === 'immunisation').length, 1);
    assert.equal((await alex(`/interface-messages/${message.id}/retry`, 'POST', {})).status, 200, 'The failed original can still be retried');
    result = await send(alex, 'imu-notice', maya, 'current', immunisation, 'imu4');
    assert.equal(latest(result.data, 'imu4').status, 'Rejected', 'The register refuses a duplicate dose');
    await alex('/admin/interfaces/kitchen', 'PUT', { mode: 'Off', vendor: null, launchUrl: '' });
    assert.equal((await send(alex, 'kitchen-diet', maya, 'current', {})).status, 409, 'A switched-off interface refuses to send');
    await alex('/admin/interfaces/kitchen', 'PUT', { mode: 'Online', vendor: null, launchUrl: '/portal/' });
    assert.equal((await alex('/specialties', 'POST', { patientId: maya, encounterId: 'current', kind: 'dietOrder', values: { restrictions: ['diabetic', 'gluten'], meals: ['lunch'], from: '2026-12-01', supplementId: 'ons-compact' } })).status, 200);
    assert.equal(latest((await send(alex, 'kitchen-diet', maya, 'current', {}, 'diet')).data, 'diet').status, 'Accepted');
    await alex(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    assert.equal(latest((await send(alex, 'kitchen-diet', nora, 'current', {}, 'diet2')).data, 'diet2').status, 'Rejected', 'Outpatients get no meals');
    result = await send(alex, 'kitchen-meals', undefined, undefined, { ward: 'Ward 4B' }, 'meals');
    const meal = JSON.parse((await alex(`/interface-messages/${latest(result.data, 'meals').id}`)).data.request).meals.find(item => item.initials === 'MB');
    assert.deepEqual([meal.menu, meal.restrictions, meal.meals, meal.supplement], ['Diabetic menu + Gluten-free menu', ['Diabetic', 'Gluten-free'], ['lunch'], 'Oral supplement drink 2.4 kcal/mL'], 'The kitchen gets the diet order');
    assert.equal(latest((await send(alex, 'uvis-request', maya, 'current', { product: 'Platelets', units: 3 }, 'uvis')).data, 'uvis').status, 'Rejected');
    assert.equal(latest((await send(alex, 'bc-request', maya, undefined, { drugId: 'paracetamol', quantity: 10 }, 'bc')).data, 'bc').status, 'Accepted');
    assert.equal(latest((await send(alex, 'reek-invoice', maya, 'previous', {}, 'reek')).data, 'reek').reason, 'Validation failed: the main diagnosis (ICD-10) is missing.');
    assert.equal(latest((await send(alex, 'reek-invoice', maya, 'current', {}, 'reek2')).data, 'reek2').reason, 'Treatment invoices are sent for finished cases only.');
    const research = JSON.parse((await alex(`/interface-messages/${latest((await send(alex, 'research-export', undefined, undefined, {}, 'res')).data, 'res').id}`)).data.request);
    assert.ok(research.cohort.every(row => row.patients === '<3' || row.patients >= 3), 'Small cells are suppressed');
    assert.ok(!JSON.stringify(research).includes(patientOf(maya).personalCode), 'The research export is de-identified');
    // The ambulance chart answer is filed in the chart as a received document.
    const arrival = (await alex('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown Ambulance', sex: 'Male', age: 60 }, expected: false, complaint: 'Chest pain', arrivalMode: 'Ambulance', time: '2026-12-04T07:00:00.000Z' })).data.records.find(item => item.patient.name === 'Unknown Ambulance');
    result = await send(alex, 'ekk-chart', arrival.patient.id, arrival.encounters[0].id, {}, 'ekk');
    const card = result.data.interop.rows.find(row => row.kind === 'received' && row.patientId === arrival.patient.id);
    assert.deepEqual([latest(result.data, 'ekk').status, card.title, card.messageId], ['Accepted', 'Ambulance chart (EKK)', latest(result.data, 'ekk').id]);
    assert.match(card.text, /At scene: HR 104\/min, BP 98\/62 mmHg/);
  } finally { await app.close(); }
});

test('radiotherapy and chemotherapy chain: tumour board → KIR → planning → record and verify, inbound fractions', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres');
    assert.equal(latest((await send(alex, 'tps-plan', maya, 'current', {}, 'tps0')).data, 'tps0').status, 'Rejected', 'No decision yet');
    const decision = { diagnosis: 'K80.2', tnm: 'T2N0M0', intent: 'Curative', technique: 'VMAT', fractions: 3, doseGy: 2 };
    assert.equal((await send(alex, 'kir-plan', maya, 'current', { ...decision, tnm: 'stage 2' })).status, 400);
    assert.equal(latest((await send(alex, 'kir-plan', maya, 'current', decision, 'kir')).data, 'kir').status, 'Accepted');
    await alex('/admin/interfaces/tps', 'PUT', { mode: 'Online', vendor: 'Varian Eclipse', launchUrl: '' });
    let result = await send(alex, 'tps-plan', maya, 'current', {}, 'tps');
    assert.equal(latest(result.data, 'tps').vendor, 'Varian Eclipse');
    result = await send(alex, 'rv-course', maya, 'current', {}, 'rv');
    let course = result.data.interop.rows.find(row => row.kind === 'course');
    assert.deepEqual([course.status, course.planVendor, course.rvVendor], ['Ready for treatment', 'Varian Eclipse', 'Elekta Mosaiq']);
    const patient = result.data.records.find(record => record.patient.id === maya).patient;
    result = await alex('/interfaces/rv/messages', 'POST', { message: inboundSample('rv', { patient, at, course }) });
    assert.equal(result.data.interop.messages.at(-1).status, 'Processed');
    course = result.data.interop.rows.find(row => row.kind === 'course');
    assert.equal(course.delivered, 1);
    // The same fraction again is detected as an error.
    result = await alex('/interfaces/rv/messages', 'POST', { message: inboundSample('rv', { patient, at, course: { ...course, delivered: 0 } }) });
    assert.match(result.data.interop.messages.at(-1).reason, /fraction 2 was expected/);
    result = await alex('/interfaces/kir/messages', 'POST', { message: inboundSample('kir', { patient, at, course }) });
    assert.equal(result.data.interop.rows.find(row => row.kind === 'course').firstFractionAt, new Date(Date.parse(course.firstFractionAt) + 86400000).toISOString());

    assert.equal(latest((await send(alex, 'cato-order', maya, 'current', { diagnosis: 'K80.2', regimen: 'FOLFOX', heightCm: 168, cycles: 2 }, 'cato')).data, 'cato').status, 'Accepted');
    const chemo = (await alex('/workspace')).data.interop.rows.find(row => row.kind === 'chemo');
    assert.equal(chemo.bsa, 1.83);
    result = await alex('/interfaces/cato/messages', 'POST', { message: inboundSample('cato', { patient, at, chemo }) });
    assert.equal(result.data.interop.rows.find(row => row.kind === 'chemo').administered, 1);
    assert.ok(result.data.records.find(record => record.patient.id === maya).events.some(event => event.label === 'Chemotherapy cycle 1 administered'));
  } finally { await app.close(); }
});

test('inbound device and system messages file data, raise alarms, change statuses and run follow-up rules', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jamie = await app.as('demo-jaana');
    const workspace = (await alex('/workspace')).data, patient = workspace.records.find(record => record.patient.id === maya).patient;
    assert.equal((await alex('/interfaces/nope/messages', 'POST', { message: 'MSH|x' })).status, 404);
    let result = await alex('/interfaces/monitor/messages', 'POST', { message: 'not hl7' });
    assert.match(result.data.interop.messages.at(-1).reason, /MSH/);
    result = await alex('/interfaces/monitor/messages', 'POST', { message: inboundSample('monitor', { patient: { ...patient, personalCode: '39001010008' }, at }) });
    assert.match(result.data.interop.messages.at(-1).reason, /Unknown patient/);

    // Monitor: LOINC codes are mapped, °F converted, low SpO₂ opens an alarm.
    result = await alex('/interfaces/monitor/messages', 'POST', { message: inboundSample('monitor', { patient, at }) });
    assert.equal(result.data.interop.messages.at(-1).status, 'Processed', result.data.interop.messages.at(-1).reason);
    const vitals = result.data.records.find(record => record.patient.id === maya).vitals.at(-1);
    assert.deepEqual(vitals.values, { heartRate: 88, systolic: 118, diastolic: 72, respiratoryRate: 18, spo2: 89, temperature: 37.1 });
    const alarm = result.data.interop.rows.find(row => row.kind === 'alarm');
    assert.match(alarm.text, /SpO₂ 89 %/);
    assert.equal((await jamie(`/interop/alarms/${alarm.id}/acknowledge`, 'POST', {})).data.interop.rows.find(row => row.id === alarm.id).status, 'Acknowledged');
    // A partial message for the same time is merged into the same set.
    const stamp = new Date(at).toISOString().replace(/\D/g, '').slice(0, 14);
    result = await alex('/interfaces/monitor/messages', 'POST', { message: `MSH|^~\\&|MON|DEMO|EHR|H|${stamp}||ORU^R01|P2|P|2.5\nPID|1||${patient.personalCode}^^^EE^NI\nOBR|1||M|||${stamp}\nOBX|1|NM|8867-4||86|/min|||||F` });
    assert.equal(result.data.records.find(record => record.patient.id === maya).vitals.filter(set => set.source?.includes('device interface')).length, 1);
    assert.equal(result.data.records.find(record => record.patient.id === maya).vitals.at(-1).values.heartRate, 86);

    // The administrator remaps the device in the interface catalogue: a new code is accepted afterwards.
    const device = result.data.interop.devices[0];
    assert.equal((await jamie('/admin/device-interfaces/monitor', 'PUT', { ...device })).status, 403);
    const { id, system, messageType, ...editable } = device;
    assert.equal((await alex('/admin/device-interfaces/monitor', 'PUT', { ...editable, mappings: [...device.mappings, { code: 'HR-X', field: 'nope', unit: '/min', factor: 1, offset: 0 }] })).status, 400);
    assert.equal((await alex('/admin/device-interfaces/monitor', 'PUT', { ...editable, alarms: false, mappings: [...device.mappings, { code: 'HR-X', field: 'heartRate', unit: '/min', factor: 1, offset: 0 }, { code: 'WT-X', field: 'weight', unit: 'kg', factor: 1, offset: 0 }] })).status, 200);
    result = await alex('/interfaces/monitor/messages', 'POST', { message: `MSH|^~\\&|MON|DEMO|EHR|H|${stamp}||ORU^R01|P3|P|2.5\nPID|1||${patient.personalCode}^^^EE^NI\nOBR|1||M|||${stamp.slice(0, 10)}1500\nOBX|1|NM|HR-X||140|/min|||||F\nOBX|2|NM|WT-X||75|kg|||||F` });
    assert.equal(result.data.records.find(record => record.patient.id === maya).patient.weightKg, 75);
    assert.equal(result.data.interop.messages.at(-1).status, 'Processed');
    assert.equal(result.data.interop.rows.filter(row => row.kind === 'alarm').length, 1, 'Alarms switched off for this device');

    // PACS: a completed status sets the seeded MRI to Performed through the radiology rules.
    const order = { id: 'IMG-EXT-0001', accession: 'RIS-EXT-0001' };
    await alex('/patients/DEMO-2062/access', 'POST', { reason: { kind: 'treatment' } });
    const nora = (await alex('/workspace')).data.records.find(record => record.patient.id === 'DEMO-2062').patient;
    result = await alex('/interfaces/pacs/messages', 'POST', { message: inboundSample('pacs', { patient: nora, at, order }) });
    assert.equal(result.data.interop.messages.at(-1).status, 'Processed', result.data.interop.messages.at(-1).reason);
    assert.equal(result.data.staffUpdates.find(item => item.id.includes('IMG-EXT-0001')).status, 'Performed');
    result = await alex('/interfaces/pacs/messages', 'POST', { message: inboundSample('pacs', { patient: nora, at, order }) });
    assert.equal(result.data.interop.messages.at(-1).status, 'Rejected', 'Going back to Performed is refused by the radiology rules');

    // A CT ordered here and completed by PACS triggers the dose register query (follow-up rule).
    const ct = await alex('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', modality: 'ct', region: 'abdomen', contrast: false, priority: 'Urgent', question: 'Gallbladder?', scheduledAt: '2026-12-04T12:00:00+02:00' });
    assert.equal(ct.status, 200, JSON.stringify(ct.data));
    const ctOrder = ct.data.imagingOrders.at(-1);
    result = await alex('/interfaces/pacs/messages', 'POST', { message: inboundSample('pacs', { patient, at, order: ctOrder }) });
    const log = result.data.interop.messages;
    assert.deepEqual(log.slice(-2).map(item => [item.direction, item.system, item.status]), [['out', 'dose', 'Accepted'], ['in', 'pacs', 'Processed']]);

    // E-Visiit: an inbound e-consultation becomes an outpatient referral.
    result = await alex('/interfaces/evisiit/messages', 'POST', { message: inboundSample('evisiit', { patient: nora, at }) });
    assert.equal(result.data.interop.messages.at(-1).status, 'Processed', result.data.interop.messages.at(-1).reason);
    assert.ok(result.data.referrals.some(item => item.patientId === 'DEMO-2062' && item.targetType === 'outpatient' && item.question.startsWith('E-Visiit')));
    // Answering it sends a "Referral reply" national document with the answer and the referral id in the same save.
    const eleri = await app.as('demo-eleri'), econsult = result.data.referrals.find(item => item.question.startsWith('E-Visiit'));
    const answered = (await eleri('/notes', 'POST', { patientId: 'DEMO-2062', encounterId: econsult.encounterId, kind: 'consultation', body: 'Reply: continue treatment.', referralId: econsult.id })).data.referrals.find(item => item.id === econsult.id);
    assert.deepEqual([answered.status, answered.reply.status], ['Answered', 'Accepted']);
    const reply = JSON.stringify((await eleri(`/interface-messages/${answered.reply.messageId}`)).data);
    assert.ok(reply.includes('Referral reply') && reply.includes('Reply: continue treatment.') && reply.includes(econsult.id));
    // A registered patient without any case here gets the referral without an encounter.
    const fresh = (await alex('/patients', 'POST', { name: 'Eva Uus', personalCode: '49001010001', contact: { address: null, phone: null, email: null, nextOfKin: null } })).data.records.at(-1).patient;
    result = await alex('/interfaces/evisiit/messages', 'POST', { message: inboundSample('evisiit', { patient: fresh, at }) });
    assert.equal(result.data.interop.messages.at(-1).status, 'Processed', result.data.interop.messages.at(-1).reason);
    assert.equal(result.data.referrals.find(item => item.patientId === fresh.id)?.encounterId, null);

    // CHA CC: the ICU summary is filed as a received document.
    result = await alex('/interfaces/chacc/messages', 'POST', { message: inboundSample('chacc', { patient, at }) });
    assert.ok(result.data.interop.rows.some(row => row.kind === 'received' && row.text.includes('vasopressors')));
    // Generated HL7 (not sent): ADT per encounter for PACS.
    const hl7 = await alex(`/patients/${maya}/hl7`);
    assert.ok(hl7.data.messages.some(item => item.type === 'ADT^A01' && item.text.includes(patient.personalCode)));
  } finally { await app.close(); }
});

test('laboratory results arrive from the LIS; a failed analysis opens a re-collection follow-up', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres');
    const ordered = await alex('/orders', 'POST', { patientId: maya, testIds: ['crp'], timing: 'now', priority: 'routine' });
    assert.equal(ordered.status, 200, JSON.stringify(ordered.data));
    const { getStaffItems } = await import('../ehr/staff.js');
    const item = getStaffItems({ role: 'laboratory', records: ordered.data.records, orders: ordered.data.orders, staffUpdates: ordered.data.staffUpdates }).find(entry => entry.orderId === ordered.data.orders.at(-1).id);
    const patient = ordered.data.records.find(record => record.patient.id === maya).patient;
    const failed = inboundSample('lis', { patient, at, labItem: { id: item.id, testIds: ['crp'] }, refTests: tests }).replace('|||||F', '|||||X');
    let result = await alex('/interfaces/lis/messages', 'POST', { message: failed });
    assert.match(result.data.interop.rows.find(row => row.kind === 'alarm').text, /re-collect/);
    result = await alex('/interfaces/lis/messages', 'POST', { message: inboundSample('lis', { patient, at, labItem: { id: item.id, testIds: ['alt'] }, refTests: tests }) });
    assert.match(result.data.interop.messages.at(-1).reason, /not ordered/);
    result = await alex('/interfaces/lis/messages', 'POST', { message: inboundSample('lis', { patient, at, labItem: { id: item.id, testIds: ['crp'] }, refTests: tests }) });
    assert.equal(result.data.interop.messages.at(-1).status, 'Processed', result.data.interop.messages.at(-1).reason);
    assert.equal(result.data.labResults.find(row => row.id === item.id).status, 'Released');
    const hl7 = (await alex(`/patients/${maya}/hl7`)).data.messages;
    assert.ok(hl7.some(entry => entry.type === 'ORM^O01' && entry.text.includes('crp')) && hl7.some(entry => entry.type === 'ORU^R01' && entry.system === 'lis'));
  } finally { await app.close(); }
});

test('LIS orders and results carry blood gas specimen codes and reject mismatched samples', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), patient = patientOf(maya);
    const orders = [];
    for (const [material, code, testId] of [['Arterial blood', 'BLDA', 'ph'], ['Venous blood', 'BLDV', 'pco2'], ['Capillary blood', 'BLDC', 'po2']]) {
      const placed = await doctor('/orders', 'POST', { patientId: maya, material, testIds: [testId], timing: 'now', priority: 'routine' });
      assert.equal(placed.status, 200, placed.data.error);
      orders.push({ orderId: placed.data.orders.at(-1).id, material, code, testId });
    }
    const messages = async () => (await doctor(`/patients/${maya}/hl7`)).data.messages;
    const orderMessages = (await messages()).filter(row => row.type === 'ORM^O01').map(row => parseHl7(row.text));
    for (const { orderId, material, code } of orders) {
      const orderMessage = orderMessages.find(parsed => parsed.first('ORC')[2] === orderId);
      assert.equal(orderMessage.first('OBR')[15], `${code}&${material}&HL70070`);
    }
    const { orderId, testId } = orders[1], id = `order:${maya}:${orderId}`;
    const incoming = inboundSample('lis', { patient, at, labItem: { id, testIds: [testId] }, refTests: tests });
    const submit = code => doctor('/interfaces/lis/messages', 'POST', { message: incoming + `\nSPM|1|||${code}^^HL70487` });
    const rejected = await submit('BLDA');
    assert.match(rejected.data.interop.messages.at(-1).reason, /specimen type does not match/);
    const accepted = await submit('BLDV');
    assert.equal(accepted.data.interop.messages.at(-1).status, 'Processed', accepted.data.interop.messages.at(-1).reason);
    assert.equal(accepted.data.labResults.find(row => row.id === id).material, 'Venous blood');
    const result = (await messages()).filter(row => row.type === 'ORU^R01').map(row => parseHl7(row.text)).find(parsed => parsed.first('OBR')[3] === id);
    assert.equal(result.first('OBR')[15], 'BLDV&Venous blood&HL70070');
  } finally { await app.close(); }
});

test('partial laboratory reports stay open on export and accept only pending LIS values', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    const patient = patientOf(maya);
    const ordered = await doctor('/orders', 'POST', { patientId: maya, testIds: ['creatinine', 'urea', 'potassium'], timing: 'now', priority: 'routine' });
    assert.equal(ordered.status, 200, ordered.data.error);
    const orderId = ordered.data.orders.at(-1).id, id = `order:${maya}:${orderId}`;
    const collected = await doctor('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status: 'Collected' }, 'clinician');
    assert.equal(collected.status, 200, collected.data.error);
    const received = await lab('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status: 'Specimen received' }, 'laboratory');
    assert.equal(received.status, 200, received.data.error);
    const partial = await lab(`/lab-results/${encodeURIComponent(id)}/release`, 'POST', {
      patientId: maya, values: { creatinine: 100 }, censored: { creatinine: '>' }, pending: ['urea', 'potassium'], expectedVersion: 0,
    }, 'laboratory');
    assert.equal(partial.status, 200, partial.data.error);
    const report = async () => (await doctor(`/fhir/DiagnosticReport?patient=${maya}`)).data.entry.map(entry => entry.resource)
      .find(row => row.result?.some(item => item.reference.includes(orderId)));
    const hl7 = async () => parseHl7((await doctor(`/patients/${maya}/hl7`)).data.messages.find(row => row.type === 'ORU^R01' && row.text.includes(id)).text);
    assert.equal((await report()).status, 'partial');
    assert.equal((await hl7()).first('OBR')[25], 'A');
    const session = await app.request('/portal/session', { method: 'POST', body: { personalCode: patient.personalCode } });
    await app.request('/portal/consents', { cookie: session.cookie, method: 'POST', body: { consents: { research: true } } });
    const transfer = await send(doctor, 'registry-lab', maya, undefined, { resultId: id });
    assert.equal(transfer.status, 200, transfer.data.error);
    const message = transfer.data.interop.messages.findLast(row => row.exchange === 'registry-lab');
    const exported = JSON.parse((await doctor(`/interface-messages/${message.id}`)).data.request);
    assert.equal(exported.status, 'Partially released');
    assert.deepEqual(exported.pending, ['urea', 'potassium']);

    const submit = (testIds, status) => {
      const sample = inboundSample('lis', { patient, at, labItem: { id, testIds }, refTests: tests });
      const message = status ? sample.replace(/^OBR\|.*$/m, obr => {
        const fields = obr.split('|');
        fields[25] = status;
        return fields.join('|');
      }) : sample;
      return doctor('/interfaces/lis/messages', 'POST', { message });
    };
    const rejected = await submit(['creatinine', 'urea']);
    assert.match(rejected.data.interop.messages.at(-1).reason, /only the remaining pending/);
    const incompleteFinal = await submit(['urea'], 'F');
    assert.match(incompleteFinal.data.interop.messages.at(-1).reason, /A final report must resolve all pending analyses/);
    const unchanged = incompleteFinal.data.labResults.find(row => row.id === id);
    assert.equal(unchanged.version, 1);
    assert.deepEqual(unchanged.pending, ['urea', 'potassium']);
    const completed = await submit(['urea', 'potassium'], 'F');
    assert.equal(completed.data.interop.messages.at(-1).status, 'Processed', completed.data.interop.messages.at(-1).reason);
    const result = completed.data.labResults.find(row => row.id === id);
    assert.equal(result.version, 2);
    assert.equal(result.pending, undefined);
    assert.equal(result.values.creatinine, 100);
    assert.equal(result.censored.creatinine, '>');
    assert.ok(Number.isFinite(result.values.urea));
    assert.equal((await report()).status, 'final');
    assert.equal((await hl7()).first('OBR')[25], 'F');
  } finally { await app.close(); }
});

// Signed patient instructions, everyday diagnosis names and a message to a named clinician.
test('portal discloses the prescribed PRN limits without disclosing internal instructions', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const order = { patientId: maya, drugId: 'diazepam', route: 'Oral', dose: '10 mg', frequency: 'Every 4 hours as needed', minimumIntervalHours: 1, maximumDailyMg: 40, maximumDoses: 6 };
    const inpatient = await doctor('/medications', 'POST', { ...order, encounterId: 'current', nursingInstructions: 'Internal bedside checks' });
    assert.equal(inpatient.status, 200, inpatient.data.error);
    const home = await doctor('/home-medications', 'POST', { ...order, source: 'Patient' });
    assert.equal(home.status, 200, home.data.error);
    const session = await app.request('/portal/session', { method: 'POST', body: { personalCode: patientOf(maya).personalCode } });
    const view = (await app.request('/portal/me', { cookie: session.cookie })).data;
    for (const list of [view.medications, view.homeMedications]) {
      const row = list.find(item => item.name === 'Diazepam');
      assert.deepEqual([row.minimumIntervalHours, row.maximumDailyMg, row.maximumDoses], [1, 40, 6]);
      assert.equal(Object.hasOwn(row, 'nursingInstructions'), false);
    }
  } finally { await app.close(); }
});

test('portal shows signed patient instructions and lay diagnosis names, and routes a message to a named clinician', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres');
    assert.equal((await admin('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'patient-instructions', body: 'Call the ward if your temperature is 38 °C or higher.' })).status, 200);
    assert.equal((await admin('/notes', 'POST', { patientId: maya, encounterId: 'current', kind: 'patient-instructions', body: 'Unfinished draft.', status: 'Draft' })).status, 200);
    const session = await app.request('/portal/session', { method: 'POST', body: { personalCode: patientOf(maya).personalCode } });
    const portal = (route, options = {}) => app.request(route, { ...options, cookie: session.cookie });
    let view = (await portal('/portal/me')).data;
    assert.deepEqual(view.instructions.map(item => item.body), ['Call the ward if your temperature is 38 °C or higher.'], 'Only signed instructions reach the patient');
    const gallstones = view.diagnoses.find(item => item.code.startsWith('K80'));
    assert.ok(gallstones && gallstones.lay === 'Gallstones' && gallstones.layEt === 'Sapikivid', JSON.stringify(view.diagnoses));
    assert.ok(view.careTeam.some(person => person.id === 'demo-andres') && !view.careTeam.some(person => person.id === 'demo-kai'), 'Care team without students');
    assert.equal((await portal('/portal/messages', { method: 'POST', body: { text: 'Hello', toId: 'demo-mart' } })).status, 400, 'Only own care team');
    view = (await portal('/portal/messages', { method: 'POST', body: { text: 'Question for my doctor', toId: 'demo-andres' } })).data;
    assert.equal(view.messages.at(-1).to, 'Andres Mägi');
    const notices = (await admin('/workspace')).data.teamwork.notices;
    assert.ok(notices.some(row => row.label === 'A patient sent you a message in the portal' && row.sourceId === view.messages.at(-1).id));
  } finally { await app.close(); }
});

test('patient portal Smart-ID and Mobile-ID require explicit single-use confirmation', async () => {
  const app = await fixture();
  try {
    for (const method of ['smart-id', 'mobile-id']) {
      const route = '/portal/session/' + method;
      const input = { personalCode: patientOf(nora).personalCode, ...(method === 'mobile-id' ? { phone: '+37255550000' } : {}) };
      const start = () => app.request(route, { method: 'POST', body: input });
      const confirm = (data, overrides = {}) => app.request(route, { method: 'POST', body: { ...input, challengeId: data.challengeId, verificationCode: data.verificationCode, confirmed: true, ...overrides } });
      let challenge = await start();
      assert.equal(challenge.status, 200);
      assert.equal(challenge.data.demo, true);
      assert.match(challenge.data.challengeId, /^[a-f0-9]{48}$/);
      assert.match(challenge.data.verificationCode, /^[0-9]{4}$/);
      assert.ok(Date.parse(challenge.data.expiresAt) > Date.now());
      assert.equal(challenge.cookie, undefined, 'A verification code alone grants no session');
      assert.equal(challenge.data.patient, undefined, 'No patient record is returned before confirmation');
      assert.equal((await app.request('/portal/me')).status, 401);
      assert.equal((await confirm(challenge.data, { confirmed: false })).status, 401);
      assert.equal((await confirm(challenge.data)).status, 401, 'A refused confirmation consumes the challenge');
      challenge = await start();
      const completed = await confirm(challenge.data);
      assert.equal(completed.status, 200);
      assert.equal(completed.data.patient.personalCode, input.personalCode);
      assert.match(completed.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
      assert.equal((await app.request('/portal/me', { cookie: completed.cookie })).status, 200);
      assert.equal((await app.request('/workspace', { cookie: completed.cookie })).status, 401, 'Patient identity grants no staff access');
      assert.equal((await confirm(challenge.data)).status, 401, 'A successful confirmation cannot be replayed');
    }
  } finally { await app.close(); }
});

test('patient portal phone challenges bind patient, method, phone and real-time expiry', async () => {
  const app = await fixture(), realNow = Date.now;
  let elapsed = 0;
  Date.now = () => realNow() + elapsed;
  try {
    const input = { personalCode: patientOf(nora).personalCode, phone: '+37255550000' };
    const start = async method => (await app.request('/portal/session/' + method, { method: 'POST', body: input })).data;
    const confirm = (method, challenge, overrides = {}) => app.request('/portal/session/' + method, { method: 'POST', body: { ...input, challengeId: challenge.challengeId, verificationCode: challenge.verificationCode, confirmed: true, ...overrides } });
    let challenge = await start('smart-id');
    assert.equal((await confirm('smart-id', challenge, { personalCode: patientOf(maya).personalCode })).status, 401, 'Another patient cannot complete the challenge');
    assert.equal((await confirm('smart-id', challenge)).status, 401);
    challenge = await start('smart-id');
    assert.equal((await confirm('mobile-id', challenge)).status, 401, 'A different method cannot complete the challenge');
    challenge = await start('mobile-id');
    assert.equal((await confirm('mobile-id', challenge, { phone: '+37255550001' })).status, 401, 'A different phone cannot complete the challenge');
    challenge = await start('mobile-id');
    assert.equal((await confirm('mobile-id', challenge, { verificationCode: 'wrong' })).status, 401);
    assert.equal((await confirm('mobile-id', challenge)).status, 401, 'Wrong verification codes consume the challenge');
    challenge = await start('smart-id');
    elapsed += 121000;
    assert.equal((await confirm('smart-id', challenge)).status, 401, 'Expiry uses real elapsed time while the clinical clock stays fixed');
    assert.equal((await app.request('/portal/me')).status, 401);
  } finally { Date.now = realNow; await app.close(); }
});

test('reset invalidates pending patient portal phone confirmations', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres');
    const input = { personalCode: patientOf(nora).personalCode, phone: '+37255550000' };
    const post = (method, body) => app.request('/portal/session/' + method, { method: 'POST', body });
    const challenges = [];
    for (const method of ['smart-id', 'mobile-id']) {
      const started = await post(method, input);
      assert.equal(started.status, 200);
      challenges.push([method, started.data]);
    }
    assert.equal((await admin('/reset', 'POST', { reason: 'Reset pending patient sign-ins' })).status, 200);
    for (const [method, challenge] of challenges) {
      const result = await post(method, { ...input, challengeId: challenge.challengeId, verificationCode: challenge.verificationCode, confirmed: true });
      assert.equal(result.status, 401, 'A pre-reset challenge cannot create a patient session');
      assert.equal(result.cookie, undefined);
    }
    const fresh = (await post('smart-id', input)).data;
    const signedIn = await post('smart-id', { ...input, challengeId: fresh.challengeId, verificationCode: fresh.verificationCode, confirmed: true });
    assert.equal(signedIn.status, 200, 'A fresh post-reset challenge still works');
  } finally { await app.close(); }
});

test('patient portal identity methods validate identifiers and Mobile-ID phone numbers', async () => {
  const app = await fixture();
  try {
    const personalCode = patientOf(maya).personalCode;
    const post = (method, body) => app.request('/portal/session/' + method, { method: 'POST', body });
    for (const method of ['smart-id', 'mobile-id', 'id-card']) {
      for (const code of ['', '123', '9000000000x', 90000000001, null]) assert.equal((await post(method, { personalCode: code })).status, 400);
      assert.equal((await post(method, { personalCode: '99999999999' })).status, 401);
      assert.equal((await post(method, { personalCode, userId: 'demo-andres' })).status, 400, 'Staff identifiers are not portal identities');
    }
    for (const phone of [undefined, '', '55550000', '+123', '+372letters', 37255550000]) assert.equal((await post('mobile-id', { personalCode, phone })).status, 400);
    const card = await post('id-card', { personalCode });
    assert.equal(card.status, 200);
    assert.equal(card.data.patient.personalCode, personalCode, 'Selecting a fictional certificate opens its patient record');
    assert.equal((await app.request('/portal/me', { cookie: card.cookie })).data.patient.personalCode, personalCode);
    assert.equal((await app.request('/workspace', { cookie: card.cookie })).status, 401);
    assert.equal((await app.request('/portal/logout', { method: 'POST', body: {}, cookie: card.cookie })).status, 200);
    assert.equal((await app.request('/portal/me', { cookie: card.cookie })).status, 401);
  } finally { await app.close(); }
});

test('patient portal clock follows administrator changes and agrees with appointment eligibility', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres');
    const login = await app.request('/portal/session', { method: 'POST', body: { personalCode: patientOf(nora).personalCode } });
    assert.equal(login.status, 200);
    assert.ok(login.data.reminders.some(item => item.id === 'APT-NORA'));
    const clock = (await admin('/clock')).data;
    assert.equal((await admin('/admin/clock', 'PUT', { mode: 'fixed', now: '2027-01-15T12:00', expectedVersion: clock.version })).status, 200);
    const view = (await app.request('/portal/me', { cookie: login.cookie })).data;
    assert.equal(view.now, '2027-01-15T12:00:00+02:00');
    assert.equal(view.reminders.some(item => item.id === 'APT-NORA'), false);
    const confirmation = await app.request('/portal/appointments/APT-NORA/confirm', { method: 'POST', body: {}, cookie: login.cookie });
    assert.equal(confirmation.status, 409, 'The same appointment becomes past on both sides of the API');
  } finally { await app.close(); }
});

test('patient portal: own data, access log, consents, messages, measurements, questionnaires and appointment changes', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), kai = await app.as('demo-kai');
    await alex(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    assert.equal((await app.request('/portal/me')).status, 401);
    assert.equal((await app.request('/portal/session', { method: 'POST', body: { personalCode: '39001010008' } })).status, 401);
    const login = await app.request('/portal/session', { method: 'POST', body: { personalCode: patientOf(nora).personalCode } });
    assert.equal(login.status, 200);
    const cookie = login.cookie, portal = (route, body) => app.request('/portal' + route, { method: body === undefined ? 'GET' : 'POST', body, cookie });
    const me = (await portal('/me')).data;
    assert.equal(me.patient.name, patientOf(nora).name);
    const requested = await portal('/privacy-requests', { kind: 'erasure' });
    assert.equal(requested.status, 200);
    const [request] = requested.data.privacyRequests;
    assert.equal(request.decision, null);
    assert.equal((await portal('/privacy-requests', { kind: 'erasure' })).status, 409);
    assert.equal((await kai('/ops/privacy-requests', 'POST', {})).status, 403);
    assert.ok((await alex('/ops/status')).data.privacyRequests.some(row => row.id === request.id && row.patientId === nora));
    const review = { id: request.id, decision: 'declined', reference: 'REV-01' };
    assert.equal((await alex('/ops/privacy-requests', 'POST', review)).status, 200);
    assert.equal((await alex('/ops/privacy-requests', 'POST', review)).status, 409);
    const outcome = (await portal('/me')).data.privacyRequests[0];
    assert.equal(outcome.decision, 'declined');
    assert.equal(outcome.reference, undefined);
    assert.equal(me.now, demoNow, 'Portal appointment actions use the same clock as the server');
    assert.deepEqual(me.homeMedications, [], 'An empty home list stays separate from hospital prescriptions');
    assert.ok(me.access.some(item => item.userName === 'Andres Mägi' && item.reason === 'treatment'), 'The patient sees who opened the chart');
    assert.ok(me.reminders.some(item => item.id === 'APT-NORA'));
    assert.equal((await app.request('/fhir/metadata', { cookie })).status, 401, 'A portal session is not a staff session');
    // Completed procedures reach the portal with their signed note and the documents attached to the operation.
    const file = { patientId: maya, encounterId: 'previous', title: 'ERCP report scan', category: 'Scanned document', keywords: 'ercp', fileName: 'ercp.pdf', mime: 'application/pdf', data: devicePdf(['ERCP']).toString('base64') };
    assert.equal((await alex('/attachments', 'POST', { ...file, operationId: 'OP-NOPE' })).status, 400);
    assert.equal((await alex('/attachments', 'POST', { ...file, operationId: 'OP-MAYA-ERCP' })).status, 200);
    const mayaLogin = await app.request('/portal/session', { method: 'POST', body: { personalCode: patientOf(maya).personalCode } });
    const mayaView = (await app.request('/portal/me', { cookie: mayaLogin.cookie })).data;
    assert.deepEqual(mayaView.privacyRequests, []);
    const procedure = mayaView.procedures.find(item => item.id === 'OP-MAYA-ERCP');
    assert.deepEqual(mayaView.homeMedications.map(item => item.name), ['Amlodipine', 'Omeprazole', 'Ibuprofen']);
    assert.ok(mayaView.homeMedications.every(item => item.status === 'Taking' && !Object.hasOwn(item, 'patientId')), 'Home medicines contain the patient-facing projection');
    assert.deepEqual([procedure.ncsp, procedure.signedBy, procedure.attachments], ['JKE18', 'Siim Pärn', ['ERCP report scan']]);
    assert.match(procedure.description, /two small stones/);
    // A home medicine stopped during the stay reaches the patient with its reason.
    assert.deepEqual(mayaView.stoppedMedications, []);
    assert.equal((await alex('/home-medications/home-maya-ibuprofen/stop', 'POST', { expectedVersion: 1, reason: 'Kidney function' })).status, 200);
    const afterStop = (await app.request('/portal/me', { cookie: mayaLogin.cookie })).data;
    assert.deepEqual(afterStop.stoppedMedications.map(item => [item.name, item.reason]), [['Ibuprofen', 'Kidney function']]);

    assert.equal((await portal('/consents', { consents: { restrictProcessing: true } })).status, 200);
    const restricted = await alex('/ai/format', 'POST', { patientId: nora, kind: 'clinical', text: 'Example', language: 'en' });
    assert.equal(restricted.status, 403);
    assert.equal(restricted.data.error, 'Optional processing is restricted.');
    let view = (await portal('/consents', { consents: { reminders: false, research: true, restrictProcessing: false } })).data;
    assert.deepEqual([view.consents.reminders, view.consents.research, view.reminders.length], [false, true, 0]);
    assert.equal((await portal('/consents', { consents: { tracking: true } })).status, 400);
    await portal('/messages', { text: 'Can I take paracetamol before the visit?' });
    assert.equal((await kai('/portal-messages', 'POST', { patientId: nora, text: 'Yes' })).status, 403);
    assert.equal((await alex('/portal-messages', 'POST', { patientId: nora, text: 'Yes, up to 1 g.' })).status, 200);
    view = (await portal('/measurements', { type: 'bloodPressure', values: { systolic: 152, diastolic: 96 } })).data;
    assert.deepEqual(view.messages.map(item => item.from), ['patient', 'staff']);
    assert.equal(view.measurements[0].flagged, true);
    assert.equal((await portal('/measurements', { type: 'bloodPressure', values: { systolic: 80, diastolic: 96 } })).status, 400);

    await alex('/questionnaires', 'POST', { patientId: nora, questionnaireId: 'wellbeing' });
    assert.equal((await alex('/questionnaires', 'POST', { patientId: nora, questionnaireId: 'wellbeing' })).status, 409);
    const assigned = (await portal('/me')).data.questionnaires[0];
    assert.equal((await portal(`/questionnaires/${assigned.id}`, { answers: [1, 1] })).status, 400);
    view = (await portal(`/questionnaires/${assigned.id}`, { answers: [2, 1, 2, 1, 0] })).data;
    assert.deepEqual([view.questionnaires[0].status, view.questionnaires[0].score], ['Completed', 6]);
    const chart = (await alex('/workspace')).data.records.find(record => record.patient.id === nora);
    assert.ok(chart.events.some(event => event.label === 'Questionnaire completed: Wellbeing check (demo)'));
    assert.ok(chart.events.some(event => event.label === 'Home measurement: Home blood pressure'));

    view = (await portal('/appointments/APT-NORA/confirm', { expectedVersion: 1 })).data;
    assert.equal(view.appointments.find(item => item.id === 'APT-NORA').confirmed, true);
    const moved = await alex('/appointments/APT-NORA/move', 'POST', { expectedVersion: 1, start: '2026-12-07T09:00:00+02:00', confirmWarnings: true });
    assert.equal(moved.status, 200, moved.data.error);
    const updated = (await portal('/me')).data;
    const rescheduled = updated.appointments.find(item => item.id === 'APT-NORA');
    const visit = updated.encounters.find(item => item.id === rescheduled.encounterId);
    assert.deepEqual([visit.start, visit.end, visit.location], [rescheduled.start, rescheduled.end, `${rescheduled.clinic} · ${rescheduled.room}`]);
    assert.equal(rescheduled.confirmed, false);
    assert.equal((await portal('/appointments/APT-NORA/confirm', { expectedVersion: 1 })).status, 409);
    assert.equal((await portal('/appointments/APT-NORA/cancel', { expectedVersion: 1, reason: 'Old time' })).status, 409);
    assert.equal((await portal('/appointments/APT-NORA/confirm', { expectedVersion: rescheduled.version })).status, 200);
    assert.equal((await portal('/appointments/APT-NORA/cancel', { expectedVersion: rescheduled.version, reason: '' })).status, 400);
    view = (await portal('/appointments/APT-NORA/cancel', { expectedVersion: rescheduled.version, reason: 'Feeling better' })).data;
    assert.equal(view.appointments.find(item => item.id === 'APT-NORA').status, 'Cancelled');
    assert.ok(!view.encounters.some(item => item.id === visit.id), 'The cancelled visit is no longer scheduled');
    const staffView = (await alex('/workspace')).data;
    assert.equal(staffView.outpatient.appointments.find(item => item.id === 'APT-NORA').status, 'Cancelled');
    const afterCancel = staffView.records.find(record => record.patient.id === nora);
    assert.equal(afterCancel.encounters.find(item => item.id === visit.id).status, 'Cancelled');
    assert.deepEqual(afterCancel.notes, chart.notes);
    assert.deepEqual(afterCancel.observations, chart.observations);
    assert.ok(staffView.interop.messages.some(item => item.system === 'vdr' && item.label === 'Appointment cancelled by the patient'));
    assert.equal((await portal('/appointments/APT-LEO-ECHO/confirm', {})).status, 404, 'Only the patient\'s own appointments');
    const history = (await alex(`/patients/${nora}/history`)).data.history;
    assert.ok(history.some(entry => entry.role === 'portal' && entry.action === 'consents.updated'), 'Portal changes are audited');

    assert.equal((await portal('/logout', {})).status, 200);
    assert.equal((await portal('/me')).status, 401);
    // Reset demo clears interface data but keeps the interface configuration.
    await alex('/admin/interfaces/rr', 'PUT', { mode: 'Simulated outage', vendor: null, launchUrl: '' });
    const reset = await alex('/reset', 'POST', { reason: 'Test reset' });
    assert.equal(reset.status, 200);
    assert.deepEqual([reset.data.interop.rows.length, reset.data.interop.messages.length, reset.data.interop.systems.find(item => item.id === 'rr').mode], [0, 0, 'Simulated outage']);
  } finally { await app.close(); }
});

test('patient portal: earlier readings keep their time, PD exchanges, appointment doctor, unanswered messages await a reply', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres');
    await alex(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    const login = await app.request('/portal/session', { method: 'POST', body: { personalCode: patientOf(nora).personalCode } });
    const portal = (route, body) => app.request('/portal' + route, { method: body === undefined ? 'GET' : 'POST', body, cookie: login.cookie });
    const earlier = new Date(Date.parse(demoNow) - 2 * 86400000).toISOString();
    let view = (await portal('/measurements', { type: 'weight', values: { weight: 81.5 }, at: earlier })).data;
    assert.equal(view.measurements[0].at, earlier);
    assert.equal((await portal('/measurements', { type: 'weight', values: { weight: 81.5 }, at: new Date(Date.parse(demoNow) + 3600000).toISOString() })).status, 400, 'Not in the future');
    assert.equal((await portal('/measurements', { type: 'weight', values: { weight: 81.5 }, at: new Date(Date.parse(demoNow) - 40 * 86400000).toISOString() })).status, 400, 'Not older than 30 days');
    const pd = { type: 'pdExchange', values: { bagStrength: 1.36, drainVolume: 2300, ultrafiltration: -150 } };
    const offersPD = view => view.selfMeasurements.some(type => type.id === 'pdExchange');
    assert.equal(offersPD(view), false);
    assert.equal((await portal('/measurements', pd)).status, 409);
    const therapy = await alex('/specialties', 'POST', { patientId: nora, encounterId: null, kind: 'kidneyReplacement',
      values: { plan: 'Peritoneal dialysis', responsibleId: 'demo-andres', dialysisStart: '2026-11-30', dialysisMethod: 'Peritoneal dialysis (CAPD)' } });
    assert.equal(therapy.status, 200, therapy.data.error);
    const item = therapy.data.records.find(record => record.patient.id === nora).specialties.find(row => row.kind === 'kidneyReplacement');
    assert.ok(offersPD((await portal('/me')).data));
    view = (await portal('/measurements', pd)).data;
    assert.equal(view.measurements.at(-1).summary, 'Bag strength 1.36 % · Drain volume 2300 mL · Ultrafiltration -150 mL');
    const pause = await alex('/specialties/' + item.id + '/entry', 'POST', { expectedVersion: item.version, entry: { event: 'Paused', time: at } });
    assert.equal(pause.status, 200, pause.data.error);
    view = (await portal('/me')).data;
    assert.equal(offersPD(view), false);
    assert.equal(view.measurements.at(-1).type, 'pdExchange', 'History survives a pause');
    assert.equal((await portal('/measurements', pd)).status, 409, 'An already-open portal must recheck the programme');
    const sync = '/measurements/demo-cgm';
    assert.equal((await app.request('/portal' + sync, { method: 'POST', body: {} })).status, 401);
    assert.equal((await portal(sync, { patientId: maya })).status, 400);
    assert.equal((await portal('/measurements', { type: 'glucose', values: { glucose: 3.8 }, source: 'demoCGM' })).status, 400);
    assert.equal((await portal('/measurements', { type: 'glucose', values: { glucose: 3.8 } })).status, 200);
    const synced = (await portal(sync, {})).data.measurements;
    assert.equal(synced.filter(row => row.source === 'demoCGM').length, 12);
    assert.equal(synced.filter(row => row.type === 'glucose' && row.source === 'manual').length, 1);
    assert.deepEqual((await portal(sync, {})).data.measurements, synced, 'Re-syncing the same hour is idempotent');
    const staffView = (await alex('/workspace')).data.records.find(record => record.patient.id === nora);
    assert.equal(staffView.events.filter(event => event.label === 'Sensor glucose (demo CGM)').length, 1);
    assert.ok(!staffView.vitals.some(row => synced.some(home => home.id === row.id)));
    assert.ok(view.appointments.find(item => item.id === 'APT-NORA').hasOwnProperty('doctor'));
    assert.ok(Array.isArray(view.holidays));
    await portal('/messages', { text: 'Is my next visit still on?' });
    const status = async () => (await alex('/workspace')).data.records.find(record => record.patient.id === nora).events.find(event => event.label === 'Message from the patient (portal)').status;
    assert.equal(await status(), 'Awaiting reply');
    await alex('/portal-messages', 'POST', { patientId: nora, text: 'Yes.' });
    assert.equal(await status(), 'Done');
  } finally { await app.close(); }
});

test('study dataset extract: administrators only, one pseudonymised row per enrolled subject, chosen variables', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jamie = await app.as('demo-jaana');
    const route = '/interop/dataset?study=HEART-EE&fields=age,consent_date,lab_creatinine';
    assert.equal((await jamie(route)).status, 403);
    assert.equal((await alex('/interop/dataset?study=HEART-EE&fields=name')).status, 400, 'Only listed variables');
    assert.equal((await alex(route)).data.toString().trim().split('\r\n').length, 1, 'No subjects without research opt-in');
    const session = await app.request('/portal/session', { method: 'POST', body: { personalCode: patientOf(leo).personalCode } });
    await app.request('/portal/consents', { cookie: session.cookie, method: 'POST', body: { consents: { research: true } } });
    const response = await alex(route);
    assert.equal(response.status, 200);
    await app.request('/portal/consents', { cookie: session.cookie, method: 'POST', body: { consents: { objectResearch: true } } });
    assert.equal((await alex(route)).data.toString().trim().split('\r\n').length, 1);
    await app.request('/portal/consents', { cookie: session.cookie, method: 'POST', body: { consents: { objectResearch: false } } });
    assert.equal((await app.request('/portal/consents', { cookie: session.cookie, method: 'POST', body: { consents: { relatives: true } } })).status, 400, 'Information for relatives is set per contact person, not portal-wide');
    const [header, ...rows] = response.data.toString('utf8').replace(/^﻿/, '').trim().split('\r\n');
    assert.equal(header, 'record_id,age,consent_date,lab_creatinine,lab_creatinine_unit,lab_creatinine_measured_at,lab_creatinine_source');
    assert.match(rows.join('|'), /^HEE-014,\d+,2026-11-20,\d+/);
    assert.match(rows.join('|'), /,µmol\/L,2026-12-04T08:00:00\+02:00,EHIS chart \(source not recorded\)/);
    assert.ok(!rows.join('').includes('DEMO-'), 'No patient id');
    const lab = await app.as('demo-anneli');
    const order = await alex('/orders', 'POST', { patientId: leo, panelId: 'crp', timing: 'now', priority: 'routine' });
    assert.equal(order.status, 200);
    const id = `order:${leo}:${order.data.orders.at(-1).id}`;
    for (const status of ['Collected', 'Specimen received', 'In progress']) {
      assert.equal((await (status === 'Collected' ? alex : lab)('/staff', 'POST', { id, patientId: leo, role: 'laboratory', status }, status === 'Collected' ? 'clinician' : 'laboratory')).status, 200);
    }
    const released = await lab(`/lab-results/${encodeURIComponent(id)}/release`, 'POST', { patientId: leo, values: { crp: 9 }, expectedVersion: 0, analyserId: 'cobas' }, 'laboratory');
    assert.equal(released.status, 200, JSON.stringify(released.data));
    const extract = await alex('/interop/dataset?study=HEART-EE&fields=lab_crp,main_diagnosis');
    const csv = extract.data.toString('utf8');
    assert.match(csv, /lab_crp_unit,lab_crp_measured_at,lab_crp_source,main_diagnosis,main_diagnosis_certainty/);
    assert.ok(csv.includes(released.data.labResults.find(row => row.id === id).references.crp.analyser), 'The HTTP extract receives stored result provenance');
    assert.match(csv, /,Confirmed/);
  } finally { await app.close(); }
});

test('study extracts keep value metadata from the same released observation and distinguish diagnosis certainty', () => {
  const record = {
    patient: { id: 'DEMO-PATIENT', name: 'Private name' },
    specialties: [{ kind: 'studyEnrolment', status: 'Enrolled', values: { studyId: 'HEART-EE', subjectId: 'SUBJECT-1' } }],
    observations: [
      { testId: 'creatinine', value: 70, time: '2026-12-01T08:00:00Z' },
      { testId: 'creatinine', value: 84, time: '2026-12-03T08:00:00Z', resultId: 'result-DEMO-PATIENT', status: 'Amended' },
      { testId: 'creatinine', value: 900, time: '2026-12-04T08:00:00Z', status: 'Entered in error' },
      { testId: 'creatinine', value: 950, time: '2026-12-04T09:00:00Z', status: 'Entered' },
      { testId: 'potassium', value: 4.2, unit: 'mmol/L', time: '2026-12-02T08:00:00Z', source: 'External laboratory' },
    ],
    diagnoses: [
      { code: 'I50.9', kind: 'Main', certainty: 'Suspected', status: 'Active', time: '2026-12-03T10:00:00Z' },
      { code: 'I10', kind: 'Secondary', certainty: 'Confirmed', status: 'Active', time: '2026-12-01T10:00:00Z' },
      { code: 'I10', kind: 'Secondary', certainty: 'Suspected', status: 'Active', time: '2026-12-02T10:00:00Z' },
      { code: 'N17.9', kind: 'Main', certainty: 'Confirmed', status: 'Entered in error', time: '2026-12-04T10:00:00Z' },
    ],
  };
  const variables = ['lab_creatinine', 'lab_potassium', 'lab_sodium', 'main_diagnosis', 'active_diagnoses'];
  const [header, row] = datasetRows([record], 'HEART-EE', variables, { labResults: [{ id: 'result-DEMO-PATIENT', patientId: record.patient.id, references: { creatinine: { analyser: 'Stored analyser', method: 'Stored method' } } }] });
  const values = Object.fromEntries(header.map((key, index) => [key, row[index]]));
  assert.deepEqual([values.lab_creatinine, values.lab_creatinine_unit, values.lab_creatinine_measured_at, values.lab_creatinine_source], [84, 'µmol/L', '2026-12-03T08:00:00Z', 'Stored analyser · Stored method']);
  assert.deepEqual([values.lab_potassium, values.lab_potassium_source], [4.2, 'External laboratory']);
  assert.deepEqual([values.lab_sodium, values.lab_sodium_unit, values.lab_sodium_measured_at, values.lab_sodium_source], ['', '', '', '']);
  assert.deepEqual([values.main_diagnosis, values.main_diagnosis_certainty], ['I50.9', 'Suspected']);
  assert.equal(values.active_diagnoses_certainty, 'I50.9: Suspected; I10: Confirmed; I10: Suspected');
  assert.ok(!row.join('').includes('DEMO-PATIENT') && !row.join('').includes('Private name'), 'Metadata cannot introduce chart identifiers');
});

test('portal hold on a diagnosis, information given by phone and the privacy officer resolving an access review', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), kai = await app.as('demo-kai'), billing = await app.as('demo-billing');
    const sitter = await app.as('demo-hooldaja');
    const dx = extra => alex('/diagnoses', 'POST', { patientId: maya, encounterId: 'current', code: 'J18.9', kind: 'Secondary', certainty: 'Confirmed', onset: null, status: 'Active', onProblemList: false, ...extra });
    assert.equal((await dx({ portalHoldUntil: '2026-12-04', portalHoldReason: 'Discuss first' })).status, 400, 'The hold date must be after today');
    assert.equal((await dx({ portalHoldUntil: '2026-12-06' })).status, 400, 'A hold needs a reason');
    const held = await dx({ portalHoldUntil: '2026-12-06', portalHoldReason: 'Discuss with the patient first' });
    assert.equal(held.status, 200);
    const audit = (await alex(`/admin/audit?patient=${maya}`)).data.entries.find(entry => entry.action === 'diagnosis.recorded' && entry.after.code === 'J18.9');
    assert.equal(audit.after.portalHoldReason, 'Discuss with the patient first', 'The hold is audited with the diagnosis');
    const record = (await alex('/workspace')).data.records.find(item => item.patient.id === maya);
    const sections = { course: 'Observed and treated.', recommendations: 'Outpatient review.', anamnesis: 'Admitted with cough.', treatment: 'Supportive care.', condition: 'Stable.', incapacity: 'None recorded.' };
    const signed = await alex('/discharge-documents', 'POST', { patientId: maya, encounterId: 'current', kind: 'epicrisis', sections, ...defaultSelection(epicrisisCandidates(record, 'current')), sign: true });
    assert.equal(signed.status, 200, JSON.stringify(signed.data));
    const summary = signed.data.records.find(item => item.patient.id === maya).dischargeDocuments.find(item => !item.external);
    assert.ok(summary.diagnoses.some(item => item.code === 'J18.9'));
    const login = await app.request('/portal/session', { method: 'POST', body: { personalCode: patientOf(maya).personalCode } });
    const portal = (route, body) => app.request('/portal' + route, { method: body === undefined ? 'GET' : 'POST', body, cookie: login.cookie });
    assert.equal((await portal('/me')).data.diagnoses.some(item => item.code === 'J18.9'), false, 'Held until the date');
    assert.equal((await portal('/me')).data.documents.some(item => item.id === summary.id), false, 'The signed summary is held with its diagnosis');
    const previousDiagnosis = await dx({ encounterId: 'previous' });
    assert.equal(previousDiagnosis.status, 200);
    assert.equal((await portal('/me')).data.diagnoses.filter(item => item.code === 'J18.9').length, 1, 'An unheld diagnosis with the same code in another encounter stays visible');
    const previousRecord = previousDiagnosis.data.records.find(item => item.patient.id === maya);
    const previousSummary = await alex('/discharge-documents', 'POST', { patientId: maya, encounterId: 'previous', kind: 'epicrisis', sections, ...defaultSelection(epicrisisCandidates(previousRecord, 'previous')), sign: true });
    assert.equal(previousSummary.status, 200, JSON.stringify(previousSummary.data));
    const previousDocument = previousSummary.data.records.find(item => item.patient.id === maya).dischargeDocuments.find(item => item.encounterId === 'previous' && !item.external);
    assert.ok(previousDocument.diagnoses.some(item => item.code === 'J18.9' && item.id !== summary.diagnoses.find(row => row.code === item.code).id));
    assert.ok((await portal('/me')).data.documents.some(item => item.id === previousDocument.id), 'A summary referencing the unheld diagnosis stays visible');
    const externalSummary = (await portal('/me')).data.documents.find(item => item.id === 'ext-maya-2024');
    assert.ok(externalSummary?.diagnoses.some(item => item.code === 'K29.7' && !item.id));
    assert.equal((await dx({ code: 'K29.7', portalHoldUntil: '2026-12-06', portalHoldReason: 'Discuss first' })).status, 200);
    assert.equal((await portal('/me')).data.documents.some(item => item.id === externalSummary.id), false, 'A code-only diagnosis in a legacy summary respects the hold');

    // Information given by phone, or a caller turned away, reaches the patient's access log.
    const told = body => alex(`/patients/${maya}/disclosure`, 'POST', { action: 'told', ...body });
    assert.equal((await told({ recipient: 'Mother (demo)', basis: 'Rumour' })).status, 400);
    assert.equal((await billing(`/patients/${maya}/disclosure`, 'POST', { action: 'told', recipient: 'Mother (demo)', basis: 'Patient consent' })).status, 403);
    assert.equal((await sitter(`/patients/${maya}/chart`)).status, 200, 'The sitter can read the ward chart');
    assert.equal((await sitter(`/patients/${maya}/disclosure`, 'POST', { action: 'told', recipient: 'Mother (demo)', basis: 'Patient consent' })).status, 403);
    for (const occurredAt of [null, '2026-02-30T09:00', '2026-03-29T03:30', '2026-10-25T03:30', '2026-12-05T18:30']) {
      assert.equal((await told({ recipient: 'Mother (demo)', basis: 'Patient consent', occurredAt })).status, 400, String(occurredAt));
    }
    assert.equal((await told({ recipient: 'Mother (demo)', basis: 'Patient consent', occurredAt: '2026-12-04T09:30', detail: 'Doing well, visiting 14-16' })).status, 200);
    assert.equal((await told({ recipient: 'Former partner (demo)', basis: 'Declined' })).status, 200);
    const police = body => alex(`/patients/${maya}/disclosure`, 'POST', { action: 'released', basis: 'Police request', recipient: 'Demo investigator', ...body });
    assert.equal((await police({ scope: [], decision: 'Internal decision note' })).status, 200);
    const access = (await portal('/me')).data.access;
    const refusal = access.find(item => item.recipient === 'Demo investigator');
    assert.equal(accessActionLabel(refusal.action, refusal.basis, refusal.declined), 'Document release declined');
    assert.equal(accessActionLabel(refusal.action, refusal.basis), 'Released (release of information)');
    assert.ok(!('decision' in refusal) && !('scope' in refusal));
    const given = access.find(item => item.action === 'record.told' && item.recipient === 'Mother (demo)' && item.basis === 'Patient consent');
    assert.equal(given?.occurredAt, '2026-12-04T07:30:00.000Z');
    assert.equal(given.unit, 'Ward 4B', 'The patient sees the ward of the staff member');
    assert.ok(Date.parse(given.time) > Date.parse(given.occurredAt));
    const refused = access.find(item => item.action === 'record.told' && item.recipient === 'Former partner (demo)' && item.basis === 'Declined');
    assert.ok(refused?.time);
    assert.equal(refused.occurredAt, undefined);

    // The privacy officer (auditor) sees and resolves the request by patient id and type, without chart access.
    assert.equal((await portal('/privacy-requests', { kind: 'accessReview', details: 'x'.repeat(501) })).status, 400);
    const request = (await portal('/privacy-requests', { kind: 'accessReview', details: 'The look at my record on 4 December' })).data.privacyRequests[0];
    assert.equal(request.details, 'The look at my record on 4 December');
    // Each fixed-clock event receives a sequence offset in milliseconds.
    const demoMinute = time => Math.floor(Date.parse(time) / 60000);
    assert.equal(demoMinute(request.requested), demoMinute(demoNow));
    assert.equal((await alex('/admin/users/demo-eleri', 'PUT', { roles: ['auditor'], admin: false, headOf: null, grants: [], revokes: [], idleMinutes: null })).status, 200);
    const auditor = await app.as('demo-eleri');
    assert.ok((await auditor('/workspace')).data.records.every(record => record.restricted), 'No chart content');
    assert.equal((await kai('/privacy-reviews')).status, 403);
    assert.deepEqual((await auditor('/privacy-reviews')).data.privacyRequests.map(({ patientId, kind, details }) => ({ patientId, kind, details })), [{ patientId: maya, kind: 'accessReview', details: request.details }]);
    const entries = (await auditor(`/admin/audit?types=access&patient=${maya}`)).data.entries;
    const directAudit = `/admin/audit?types=access&accessView=direct&patient=${maya}`;
    assert.equal((await kai(directAudit)).status, 403);
    assert.equal((await auditor('/admin/audit?types=access&accessView=wrong')).status, 400);
    assert.equal((await auditor('/admin/audit?types=note&accessView=direct')).status, 400);
    assert.ok(entries.some(row => row.action === 'record.workspace'));
    const direct = (await auditor(directAudit)).data.entries;
    assert.deepEqual(direct, entries.filter(row => row.action !== 'record.workspace'));
    const loggedGiven = entries.find(entry => entry.action === 'record.told' && entry.after?.basis === 'Patient consent');
    assert.equal(loggedGiven.after.occurredAt, given.occurredAt);
    assert.equal(loggedGiven.time, given.time);
    const log = entries.find(entry => entry.action === 'record.told' && entry.after?.basis === 'Declined');
    assert.equal(log.after.recipient, 'Former partner (demo)', 'The access log shows the caller who was refused');
    assert.equal(accessActionLabel(log.action, log.after.basis), 'Verbal disclosure declined');
    assert.equal(accessActionLabel(log.action, 'Patient consent'), 'Information given verbally');
    assert.equal(accessReasonText(log.after), 'Verbal disclosure declined · Former partner (demo)');
    const resolution = { id: request.id, decision: 'completed', reference: 'PRIV-2027-018' };
    assert.equal((await auditor('/privacy-reviews', 'POST', { ...resolution, outcome: 'x'.repeat(501) })).status, 400);
    for (const notifyId of ['demo-unknown', 'demo-eleri', 'demo-billing']) assert.equal((await auditor('/privacy-reviews', 'POST', { ...resolution, notifyId })).status, 400, notifyId);
    assert.equal((await auditor('/privacy-reviews', 'POST', { ...resolution, outcome: 'Checked: every view was part of your care.', notifyId: 'demo-siim' })).status, 200);
    // The colleague told of the decision gets the reference and decision only, with no chart link.
    const notified = (await (await app.as('demo-siim'))('/workspace')).data.teamwork.notices.find(row => row.sourceId === request.id);
    assert.deepEqual([notified.label, notified.reference, notified.patientId], ['Privacy request completed', 'PRIV-2027-018', undefined]);
    assert.ok(!JSON.stringify(notified).includes('The look at my record'));
    const reviewed = (await portal('/me')).data.privacyRequests[0];
    assert.equal(reviewed.decision, 'completed');
    assert.equal(reviewed.outcome, 'Checked: every view was part of your care.', 'The patient sees the outcome');
    assert.ok(!JSON.stringify((await portal('/me')).data).includes('PRIV-2027-018'), 'The internal reference stays internal');
    assert.equal((await alex(`/admin/audit?patient=${maya}`)).data.entries.find(entry => entry.action === 'privacy.reviewed')?.after?.outcome, reviewed.outcome, 'The decision is audited with its outcome');
    assert.equal((await alex(`/admin/audit?patient=${maya}`)).data.entries.find(entry => entry.action === 'privacy.reviewed')?.after?.notified?.id, 'demo-siim', 'The audit names who was told');
    assert.equal(demoMinute(reviewed.decided), demoMinute(demoNow));
    assert.ok(Date.parse(reviewed.decided) >= Date.parse(request.requested));
    assert.match(accessReasonText(entries.find(row => row.after?.recipient === 'Demo investigator').after), /^Document release declined/);

    const clock = (await alex('/clock')).data;
    assert.equal((await alex('/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-06T09:00', expectedVersion: clock.version })).status, 200);
    assert.equal((await portal('/me')).data.diagnoses.filter(item => item.code === 'J18.9').length, 2, 'The held diagnosis appears alongside the other entry on the hold date');
    assert.deepEqual((await portal('/me')).data.documents.find(item => item.id === summary.id)?.diagnoses, summary.diagnoses, 'The complete signed summary appears on the hold date');
    assert.ok((await portal('/me')).data.documents.some(item => item.id === externalSummary.id), 'The legacy summary appears on the hold date');
  } finally { await app.close(); }
});
