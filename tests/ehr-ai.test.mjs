import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import childProcess from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { sectionsOf, createAi } from '../server/ehr-ai.mjs';
import { createAiUsage } from '../server/ehr-ai-usage.mjs';
import { defaultOrderConfig } from '../ehr/orders.js';
import { createHmac } from 'node:crypto';
import { codex } from '../server/ehr-codex.mjs';
import { patientRecords } from '../ehr/model.js';
import { chatOptions, settingDefinitions, settingError } from '../ehr/settings.js';

const maya = 'DEMO-2048';
const fakeKey = 'sk-ant-test-' + 'x'.repeat(40);
const fakeOpenAiKey = 'sk-proj-test-' + 'y'.repeat(40);
// Never contact a real billing service in tests.
delete process.env.EHR_OPENAI_ADMIN_KEY;

test('AI models are priced in ascending order and filtered by provider', () => {
  for (const aiProvider of ['openai', 'codex', 'claude-code', 'anthropic']) {
    const models = settingDefinitions.aiModel.options({ aiProvider });
    const gpt = ['codex', 'openai'].includes(aiProvider);
    assert.deepEqual(models.map(([id]) => id), gpt
      ? ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6-sol', 'gpt-5.6-sol', 'gpt-6.2-astra']
      : ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-2']);
    for (const field of [2, 3]) assert.deepEqual(models, models.toSorted((a, b) => a[field] - b[field]));
  }
  assert.equal(settingError('aiModel', 'gpt-6.2-sol', { aiProvider: 'openai', aiModel: 'gpt-6.2-sol' }), null);
  for (const environment of ['production', 'preproduction', 'demo']) {
    for (const id of ['codex', 'claude-code']) assert.ok(settingError('aiProvider', id, { environment }));
  }
});

test('switching AI service keeps compatible choices and audits automatic model changes together', async () => {
  const ehr = await fixture();
  try {
    const admin = await ehr.as('demo-andres');
    const put = (key, value) => admin('/admin/settings/' + key, 'PUT', { value });
    assert.equal((await put('aiProvider', 'codex')).data.settings.aiModel, 'gpt-6-luna');
    assert.equal((await put('aiModel', 'claude-haiku-5-5')).status, 400);
    assert.equal((await put('aiModel', 'gpt-5.6-sol')).status, 200);
    assert.equal((await put('aiProvider', 'openai')).data.settings.aiModel, 'gpt-5.6-sol');
    assert.equal((await put('aiProvider', 'anthropic')).data.settings.aiModel, 'claude-haiku-5-5');
    assert.equal((await put('aiModel', 'gpt-6-luna')).status, 400);
    const [entry] = (await admin('/admin/audit?types=settings')).data.entries;
    assert.deepEqual(entry.before, { aiProvider: 'openai', aiModel: 'gpt-5.6-sol' });
    assert.deepEqual(entry.after, { aiProvider: 'anthropic', aiModel: 'claude-haiku-5-5' });
    assert.equal((await put('aiModel', 'claude-fable-5-2')).status, 200);
    assert.equal((await put('aiProvider', 'claude-code')).data.settings.aiModel, 'claude-fable-5-2');
  } finally { await ehr.close(); }
});

test('Codex runs ephemeral requests over stdin, reads structured replies and removes temporary files', async t => {
  const prompt = 'Näidistekst', model = 'gpt-6.1-terra', effort = 'low';
  const schema = { type: 'object', additionalProperties: false, properties: { text: { type: 'string' } }, required: ['text'] };
  const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
  let directory, reply = 'Õige vastus\n';
  t.mock.method(childProcess, 'execFile', (file, args, options, done) => {
    directory = options.cwd;
    assert.notEqual(directory, process.cwd());
    assert.equal(args[0], 'exec');
    assert.equal(args.at(-1), '-');
    assert.equal(args[args.indexOf('--model') + 1], model);
    assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
    assert.ok(args.includes('--ephemeral') && args.includes('--ignore-user-config'));
    assert.ok(!args.join(' ').includes(prompt));
    assert.equal(options.env.OPENAI_API_KEY, undefined);
    if (args.includes('--output-schema')) {
      const filename = args[args.indexOf('--output-schema') + 1];
      assert.deepEqual(JSON.parse(readFileSync(path.join(directory, filename), 'utf8')), schema);
    }
    const stdin = new PassThrough();
    stdin.on('finish', () => { assert.equal(stdin.read().toString(), prompt); done(null, reply); });
    return { stdin };
  });
  const request = { prompt, model, effort, system: 'Return the answer.' };
  assert.equal(await codex(request, fail), 'Õige vastus');
  assert.equal(existsSync(directory), false);
  reply = '{"text":"Õige vastus"}';
  assert.deepEqual(await codex({ ...request, schema }, fail), { text: 'Õige vastus' });
  assert.equal(existsSync(directory), false);
  reply = 'invalid';
  await assert.rejects(codex({ ...request, schema }, fail), { status: 502 });
  assert.equal(existsSync(directory), false);
});

test('Codex is restricted to testing, respects reasoning effort and logs the actual recipient', async () => {
  let allowed = false, config = { aiProvider: 'codex', aiModel: 'gpt-6-luna', codexEffort: 'high' };
  const calls = [], disclosures = [], db = new PostgresDatabase(':memory:');
  try {
    const ai = createAi(db, { localAllowed: () => allowed, settings: () => config, seal: () => 'ab'.repeat(32),
      fail(status, message) { throw Object.assign(new Error(message), { status }); },
      json: async req => req.body, text: value => value, fields() {}, send() {}, canRead: () => true,
      presentedWorkspace: () => ({ records: patientRecords }), disclose: (...args) => disclosures.push(args[3]),
      providers: { codex: async request => { calls.push(request); return 'Test answer'; } },
    });
    const ask = () => ai.handle({ method: 'POST', body: { patientId: maya, kind: 'clinical', text: 'Example', language: 'en' } },
      {}, '/ai/format', { id: 'reader', baseRoles: ['doctor'] }, {});
    await assert.rejects(ask(), { status: 503, message: /testing only/ });
    assert.equal(calls.length + disclosures.length, 0);
    allowed = true;
    await ask();
    config = { ...config, codexEffort: 'auto' };
    await ask();
    assert.deepEqual(calls.map(call => call.effort), ['high', 'low']);
    assert.deepEqual(disclosures, ['codex/gpt-6-luna', 'codex/gpt-6-luna']);
  } finally { db.close(); }
});

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-ai-'));
  const databasePath = path.join(directory, 'ehr');
  const api = createEhrApi({ databasePath });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function as(userId) {
    let cookie;
    const call = async (route, method = 'GET', body, headers = {}) => {
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...headers, ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    assert.equal((await call('/session', 'POST', { userId, password: demoPassword })).status, 200);
    return call;
  }
  return { as, databasePath, async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}

test('every document type formats under headings, structured forms under their own sections', () => {
  assert.deepEqual(sectionsOf('clinical'), ['Subjective', 'Objective', 'Assessment', 'Plan']);
  assert.equal(sectionsOf('medical-history')[0], 'Complaints');
  assert.ok(sectionsOf('unknown-kind').length > 0);
});

test('the API key is write-only, encrypted at rest and limited to administrators', async () => {
  const ehr = await fixture();
  try {
    const admin = await ehr.as('demo-andres'), doctor = await ehr.as('demo-siim');
    assert.equal((await doctor('/admin/ai-key', 'PUT', { apiKey: fakeKey })).status, 403);
    assert.equal((await admin('/admin/ai-key', 'PUT', { apiKey: 'short' })).status, 400);
    assert.equal((await admin('/admin/ai-key', 'PUT', { provider: 'other', apiKey: fakeKey })).status, 400);
    assert.deepEqual((await admin('/admin/ai-key', 'PUT', { apiKey: fakeKey })).data, { keySet: { anthropic: true, openai: false }, voiceModel: null });
    assert.deepEqual((await admin('/admin/ai-key', 'PUT', { provider: 'openai', apiKey: fakeOpenAiKey })).data, { keySet: { anthropic: true, openai: true }, voiceModel: null }, 'No dictation while the AI assistant is off');

    const adminView = (await admin('/workspace')).data, doctorView = (await doctor('/workspace')).data;
    assert.deepEqual(adminView.aiKeySet, { anthropic: true, openai: true });
    assert.equal(doctorView.aiKeySet, undefined);
    assert.equal((await doctor('/admin/ai-usage')).status, 403);
    const budget = budgetCents => ({ provider: 'openai', budgetCents });
    assert.equal((await doctor('/admin/ai-usage', 'PUT', budget(2000))).status, 403);
    assert.equal((await admin('/admin/ai-usage', 'PUT', budget(-1))).status, 400);
    assert.equal((await admin('/admin/ai-usage', 'PUT', budget(100.5))).status, 400);
    const usage = (await admin('/admin/ai-usage')).data;
    assert.deepEqual(usage.providers.openai, { spent: 0, missing: 0, budget: 20 });
    assert.deepEqual(usage.providers.anthropic, { spent: 0, missing: 0, budget: 0 });
    assert.equal((await admin('/admin/ai-usage', 'PUT', budget(1299))).data.providers.openai.budget, 12.99);
    assert.equal((await admin('/admin/ai-usage')).data.providers.openai.budget, 12.99);
    assert.equal(doctorView.voiceModel, null);
    for (const view of [adminView, doctorView]) assert.ok(!JSON.stringify(view).includes(fakeKey) && !JSON.stringify(view).includes(fakeOpenAiKey));
    const db = new PostgresDatabase(ehr.databasePath);
    try { assert.ok(!/sk-ant-test|sk-proj-test/.test(JSON.stringify(db.prepare('SELECT * FROM ai_secrets').all()))); } finally { db.close(); }

    // With the assistant on, every user learns the speech model, so the Dictate buttons show.
    assert.equal((await admin('/admin/settings/aiProvider', 'PUT', { value: 'openai' })).status, 200);
    assert.equal((await doctor('/workspace')).data.voiceModel, 'gpt-transcribe');
    assert.deepEqual((await admin('/admin/ai-key', 'PUT', { provider: 'openai', apiKey: null })).data, { keySet: { anthropic: true, openai: false }, voiceModel: null });
    assert.deepEqual((await admin('/admin/ai-key', 'PUT', { apiKey: null })).data.keySet, { anthropic: false, openai: false });
  } finally { await ehr.close(); }
});

test('AI usage separates keys, prices cache reads and writes, and rolls over only spend in UTC', async t => {
  const db = new PostgresDatabase(':memory:');
  t.after(() => db.close());
  const keys = { anthropic: fakeKey, openai: fakeOpenAiKey };
  const meter = () => createAiUsage(db, (prev, id, scope, data) => createHmac('sha256', 'test').update(scope + data).digest('hex'), provider => keys[provider]);
  const usage = meter();
  usage.record('anthropic', keys.anthropic, 'claude-sonnet-5-5', {
    input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 1000, cache_creation_input_tokens: 2000, cache_creation: { ephemeral_1h_input_tokens: 1000 },
  });
  usage.record('openai', keys.openai, 'gpt-6-sol', {
    input_tokens: 4000, output_tokens: 500, input_tokens_details: { cached_tokens: 1000, cache_write_tokens: 2000, cache_write_tokens_details: { ttl_12h_tokens: 1000 } },
  });
  usage.record('openai', keys.openai, 'gpt-transcribe', { seconds: 60 });
  usage.record('openai', keys.openai, 'gpt-transcribe', {});
  usage.setBudget('openai', keys.openai, 500);
  const report = await meter().report();
  assert.deepEqual(report.providers.anthropic, { spent: 0.0136, missing: 0, budget: 0 });
  assert.deepEqual(report.providers.openai, { spent: 0.0192, missing: 1, budget: 5 });
  assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM ai_usage').all()), /sk-ant-test|sk-proj-test/);
  keys.openai = 'other';
  assert.equal((await usage.report()).providers.openai.spent, 0);
  keys.openai = fakeOpenAiKey;
  assert.equal((await usage.report()).providers.openai.spent, 0.0192);
  db.exec("UPDATE ai_usage SET month='2001-01'");
  assert.deepEqual((await usage.report()).providers.openai, { spent: 0, missing: 0, budget: 5 });
  usage.record('openai', keys.openai, 'gpt-6-luna', { input_tokens: 1, output_tokens: 1 });
  assert.equal((await usage.report()).providers.openai.spent, 0.0000006);
});

test('OpenAI billing reports only the configured key and falls back on a mismatch or incomplete data', async t => {
  const db = new PostgresDatabase(':memory:');
  const config = { EHR_OPENAI_ADMIN_KEY: 'test-admin', EHR_OPENAI_PROJECT_ID: 'proj_test', EHR_OPENAI_KEY_ID: 'key_test' };
  const saved = { ...process.env };
  Object.assign(process.env, config);
  t.after(() => {
    db.close();
    for (const name in config) if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name];
  });
  const usage = createAiUsage(db, () => 'id', provider => provider === 'openai' && fakeOpenAiKey);
  const calls = [];
  const info = { id: 'key_test', redacted_value: 'sk-proj-...yyyy', spend_limit: { currency: 'USD', interval: 'month', threshold_amount: 2000 } };
  const costs = { has_more: false, data: [1.50, 3.25].map(value => ({ results: [{ api_key_id: 'key_test', amount: { currency: 'usd', value } }] })) };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: new URL(url), init });
    return Response.json(url.includes('/costs?') ? costs : info);
  });
  usage.setBudget('openai', fakeOpenAiKey, 5000);
  assert.equal((await usage.report(false)).providers.openai.budget, 50);
  assert.equal(calls.length, 0, 'Shared demos do not access organisation billing');
  const report = await usage.report();
  assert.deepEqual(report.providers.openai, { spent: 4.75, limit: 20, budget: 50, reported: true });
  assert.equal(calls[0].url.href, 'https://api.openai.com/v1/organization/projects/proj_test/api_keys/key_test');
  assert.equal(calls[1].url.searchParams.get('api_key_ids'), 'key_test');
  assert.equal(calls[1].url.searchParams.get('start_time'), String(Date.parse(report.month + '-01T00:00:00Z') / 1000));
  assert.ok(calls.every(({ init }) => init.redirect === 'error' && init.headers.Authorization === 'Bearer test-admin'));
  costs.has_more = true;
  assert.equal((await usage.report()).providers.openai.billingUnavailable, true);
  info.redacted_value = 'sk-proj-...xxxx';
  assert.deepEqual((await usage.report()).providers.openai, { spent: 0, budget: 50, missing: 0, billingUnavailable: true });
  assert.equal(calls.length, 5);
});

test('AI requests are refused while the service is off, and patient data needs chart access', async () => {
  const ehr = await fixture();
  try {
    const admin = await ehr.as('demo-andres');
    assert.equal((await admin('/ai/format', 'POST', { patientId: maya, kind: 'clinical', text: 'pt c/o pain', language: 'en' })).status, 503);
    assert.equal((await admin('/ai/summary', 'POST', { patientId: maya, encounterId: 'no-such-encounter' })).status, 400);
    assert.equal((await admin('/ai/format', 'POST', { kind: 'clinical', text: '' })).status, 400);
    assert.equal((await admin('/ai/format', 'POST', { patientId: maya, kind: 'epicrisis', section: 'anamnesis', text: 'History from ED.' })).status, 400);
    assert.equal((await admin('/ai/format', 'GET')).status, 405);
  } finally { await ehr.close(); }
});

// The summary module alone, with a fake AI service that records each prompt.
function summaryModule(record, respond, processingAllowed) {
  const prompts = [], sent = [];
  const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
  const ai = createAi(new PostgresDatabase(':memory:'), { localAllowed: () => true,
    fail, fields() {}, text: value => value, json: async req => req.body, send: (res, status, value) => sent.push(value),
    settings: () => ({ aiProvider: 'fake', aiModel: 'claude-haiku-5-5' }), seal: () => 'ab'.repeat(32), isAdmin: () => false, event() {},
    canRead: () => true, presentedWorkspace: () => ({ records: [record] }), disclose() {}, currentTime: () => new Date().toISOString(),
    processingAllowed, providers: { fake: async ({ prompt }) => { prompts.push(prompt); return respond ? respond(prompt) : `Summary ${prompts.length}`; } },
  });
  const ask = async (user, extra = {}) => { await ai.handle({ method: 'POST', body: { patientId: record.patient.id, encounterId: 'current', language: 'en', ...extra } }, {}, '/ai/summary', user, {}); return sent.at(-1); };
  const opening = user => ai.chartSummaries({ records: [record], currentUser: user, settings: { aiProvider: 'fake' } });
  return { ask, prompts, opening };
}

test('exhausted Anthropic credit gives the user a clear message, not "try again"', async () => {
  // A stand-in Anthropic API that answers as it does when prepaid credit has run out.
  const anthropic = http.createServer((req, res) => { req.resume(); res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.' } })); });
  anthropic.listen(0, '127.0.0.1');
  await once(anthropic, 'listening');
  const saved = [process.env.ANTHROPIC_BASE_URL, process.env.ANTHROPIC_API_KEY];
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${anthropic.address().port}`;
  process.env.ANTHROPIC_API_KEY = fakeKey;
  try {
    const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
    const ai = createAi(new PostgresDatabase(':memory:'), { localAllowed: () => true,
      fail, fields() {}, text: value => value, json: async req => req.body, send() {},
      settings: () => ({ aiProvider: 'anthropic', aiModel: 'claude-haiku-5-5' }), seal: () => 'ab'.repeat(32), isAdmin: () => false, event() {},
      canRead: () => true, presentedWorkspace: () => ({ records: patientRecords }), disclose() {}, currentTime: () => new Date().toISOString(),
    });
    await assert.rejects(ai.handle({ method: 'POST', body: { patientId: maya, kind: 'clinical', text: 'pt c/o pain', language: 'en' } }, {}, '/ai/format', { id: 'demo-siim', name: 'S', baseRoles: ['doctor'] }, {}),
      error => error.status === 503 && /used up its AI credit/.test(error.message) && !error.message.includes(fakeKey));
  } finally {
    [process.env.ANTHROPIC_BASE_URL, process.env.ANTHROPIC_API_KEY] = saved;
    for (const [index, name] of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_API_KEY'].entries()) if (saved[index] === undefined) delete process.env[name];
    anthropic.close();
  }
});

test('the OpenAI API formats text and transcribes dictation, with clear errors', async () => {
  const requests = [];
  let quotaGone = false;
  const openai = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({ url: req.url, auth: req.headers.authorization, type: req.headers['content-type'], body: Buffer.concat(chunks).toString('latin1') });
    if (quotaGone) return res.writeHead(429, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { code: 'insufficient_quota', message: 'You exceeded your current quota.' } }));
    const answer = req.url === '/audio/transcriptions' ? { text: ' Patsient kaebab peavalu. ', usage: { type: 'duration', seconds: 60 } } : { status: 'completed', usage: { input_tokens: 1000, output_tokens: 100 }, output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: 'Subjective:\n- headache' }] }] };
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
  });
  openai.listen(0, '127.0.0.1');
  await once(openai, 'listening');
  const saved = [process.env.OPENAI_BASE_URL, process.env.OPENAI_API_KEY];
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${openai.address().port}`;
  process.env.OPENAI_API_KEY = fakeOpenAiKey;
  try {
    const sent = [], fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
    const disclosures = [];
    let settings = { aiProvider: 'openai', aiModel: 'gpt-6-luna', dictation: 'gpt-transcribe' };
    const ai = createAi(new PostgresDatabase(':memory:'), { localAllowed: () => true,
      fail, fields() {}, text: value => value, json: async req => req.body, send: (res, status, value) => sent.push(value),
      settings: () => settings, seal: () => 'ab'.repeat(32), isAdmin: user => user.admin, event() {},
      canRead: () => true, presentedWorkspace: () => ({ records: patientRecords }), disclose(...args) { disclosures.push(args); }, currentTime: () => new Date().toISOString(),
    });
    const user = { id: 'demo-siim', name: 'S', baseRoles: ['doctor'] };
    const call = (route, body) => ai.handle({ method: 'POST', body: { patientId: maya, ...(route === '/ai/format' ? {} : { recordingConsent: true }), ...body } }, {}, route, user, {});

    await call('/ai/format', { kind: 'clinical', text: 'pt c/o headache', language: 'en' });
    assert.deepEqual(sent.at(-1), { text: 'Subjective:\n- headache' });
    const formatted = JSON.parse(requests[0].body);
    assert.equal(requests[0].url, '/responses');
    assert.equal(requests[0].auth, `Bearer ${fakeOpenAiKey}`);
    assert.equal(formatted.model, 'gpt-6-luna');
    assert.equal(formatted.store, false, 'Chart text is not stored by OpenAI');
    assert.match(formatted.instructions, /clinical documentation assistant/);
    assert.match(formatted.input, /pt c\/o headache/);

    assert.equal(ai.voiceModel(), 'gpt-transcribe');
    await assert.rejects(call('/ai/transcribe', { recordingConsent: false, audio: 'AAAA', type: 'audio/webm' }), { status: 400 });
    assert.equal(requests.length, 1);
    await call('/ai/transcribe', { audio: Buffer.from('fake audio').toString('base64'), type: 'audio/webm;codecs=opus', language: 'et' });
    assert.deepEqual(sent.at(-1), { text: 'Patsient kaebab peavalu.' });
    assert.deepEqual(disclosures.map(([id, , kind, recipient, , details]) => [id, kind, recipient, details]), [
      [maya, 'ai', 'openai/gpt-6-luna', { feature: 'format' }],
      [maya, 'ai', 'openai/gpt-transcribe', { feature: 'transcribe', recordingConsent: true }],
    ]);
    assert.equal(requests[1].url, '/audio/transcriptions');
    assert.match(requests[1].type, /^multipart\/form-data/);
    assert.match(requests[1].body, /name="model"\r\n\r\ngpt-transcribe/);
    assert.match(requests[1].body, /name="language"\r\n\r\net/);
    assert.match(requests[1].body, /filename="dictation\.webm"[\s\S]*fake audio/);
    await assert.rejects(call('/ai/transcribe', { audio: 'not base64!', type: 'audio/webm', language: 'et' }), { status: 400 });
    await assert.rejects(call('/ai/transcribe', { audio: 'AAAA', type: 'video/x-msvideo', language: 'et' }), { status: 400 });

    quotaGone = true;
    await assert.rejects(call('/ai/format', { patientId: maya, kind: 'clinical', text: 'pt c/o pain', language: 'en' }), error => error.status === 503 && /OpenAI dashboard/.test(error.message));
    await ai.handle({ method: 'GET' }, {}, '/admin/ai-usage', { admin: true }, {});
    assert.equal(sent.at(-1).providers.openai.spent, 0.00465);
    settings = { ...settings, aiModel: 'claude-haiku-5-5' };
    await assert.rejects(call('/ai/format', { patientId: maya, kind: 'clinical', text: 'pt c/o pain', language: 'en' }), error => error.status === 503 && /does not belong/.test(error.message));
    settings = { ...settings, dictation: 'off' };
    assert.equal(ai.voiceModel(), null);
    await assert.rejects(call('/ai/transcribe', { audio: 'AAAA', type: 'audio/webm', language: 'et' }), { status: 503 });
  } finally {
    [process.env.OPENAI_BASE_URL, process.env.OPENAI_API_KEY] = saved;
    for (const [index, name] of ['OPENAI_BASE_URL', 'OPENAI_API_KEY'].entries()) if (saved[index] === undefined) delete process.env[name];
    openai.close();
  }
});

test('a recorded visit comes back only as a draft, and live translation translates each utterance', async () => {
  const requests = [], transcripts = [], replies = [], disclosures = [];
  const openai = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString(req.url === '/responses' ? 'utf8' : 'latin1');
    requests.push({ url: req.url, body });
    if (req.url === '/responses' && JSON.parse(body).stream) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const event = delta => 'data: ' + JSON.stringify({ type: 'response.output_text.delta', delta }) + '\r\n\r\n';
      res.write(event('{"language":"uk","translation":"Ütlesin: \\'));
      res.end(event('"tere\\"'));
      return;
    }
    const answer = req.url === '/audio/transcriptions' ? { text: transcripts.shift() } : { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(replies.shift()) }] }] };
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
  });
  openai.listen(0, '127.0.0.1');
  await once(openai, 'listening');
  const saved = [process.env.OPENAI_BASE_URL, process.env.OPENAI_API_KEY];
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${openai.address().port}`;
  process.env.OPENAI_API_KEY = fakeOpenAiKey;
  try {
    const sent = [], fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
    const ai = createAi(new PostgresDatabase(':memory:'), { localAllowed: () => true,
      fail, fields() {}, text: value => value, json: async req => req.body, send: (res, status, value) => sent.push(value),
      settings: () => ({ aiProvider: 'openai', aiModel: 'gpt-6-luna', dictation: 'gpt-transcribe' }), seal: () => 'ab'.repeat(32), isAdmin: () => false, event() {},
      canRead: (_, id) => id !== 'denied', patientExists: id => id === maya, processingAllowed: id => id !== 'restricted',
      presentedWorkspace: () => assert.fail('A recording should not load the workspace'), disclose(...args) { disclosures.push(args); }, currentTime: () => new Date().toISOString(),
    });
    const user = { id: 'demo-siim', name: 'S', baseRoles: ['doctor'] };
    const call = (route, body) => ai.handle({ method: 'POST', body: { patientId: maya, ...(route === '/ai/format' ? {} : { recordingConsent: true }), ...body } }, {}, route, user, {});
    const audio = Buffer.from('fake audio').toString('base64');

    // A short dictation is taken as dictation without asking the text model.
    transcripts.push('Patsient kaebab peavalu.');
    await call('/ai/transcribe', { audio, type: 'audio/webm', language: 'et', kind: 'clinical' });
    assert.deepEqual(sent.at(-1), { text: 'Patsient kaebab peavalu.' });
    assert.equal(requests.filter(request => request.url === '/responses').length, 0);

    const conversation = 'Arst: Tere, mis teid täna toob? Patsient: Mul on kolm päeva pea valutanud, eriti hommikuti, ja iiveldab ka natuke. Arst: Kas palavikku on olnud? Patsient: Ei ole.';
    transcripts.push(conversation);
    replies.push({ conversation: true, draft: 'Subjective:\n- headache for 3 days ' });
    await call('/ai/transcribe', { audio, type: 'audio/webm', language: 'et', kind: 'clinical' });
    assert.deepEqual(sent.at(-1), { conversation: true, draft: 'Subjective:\n- headache for 3 days' }, 'A conversation returns no raw transcript to insert');
    assert.deepEqual(disclosures.map(row => row[3]), ['openai/gpt-transcribe', 'openai/gpt-transcribe', 'openai/gpt-6-luna']);
    const classified = JSON.parse(requests.at(-1).body);
    assert.match(classified.input, /Transcript:[\s\S]*kolm päeva/);
    assert.equal(classified.text.format.schema.required.includes('conversation'), true);

    transcripts.push(conversation);
    replies.push({ conversation: false, draft: '' });
    await call('/ai/transcribe', { audio, type: 'audio/webm', language: 'et', kind: 'clinical' });
    assert.deepEqual(sent.at(-1), { text: conversation }, 'Plain dictation is returned as spoken');

    transcripts.push('У меня болит голова.');
    replies.push({ language: 'ru', translation: 'Mul valutab pea.' });
    await call('/ai/interpret', { audio, type: 'audio/webm', language: 'et', patientLanguage: 'auto' });
    assert.deepEqual(sent.at(-1), { text: 'У меня болит голова.', language: 'ru', translation: 'Mul valutab pea.' });
    assert.equal(disclosures.length, requests.length);
    assert.ok(disclosures.slice(-2).every(([id, , kind, , , details]) => id === maya && kind === 'ai' && details.feature === 'interpret' && details.recordingConsent === true));
    assert.doesNotMatch(requests.at(-2).body, /name="language"/, 'Each utterance may be in either language');
    assert.match(JSON.parse(requests.at(-1).body).input, /Patient's language: unknown/);
    assert.equal(JSON.parse(requests.at(-1).body).reasoning.effort, 'none');

    transcripts.push('  ');
    const before = requests.length;
    await call('/ai/interpret', { audio, type: 'audio/webm', language: 'et', patientLanguage: 'ru' });
    assert.deepEqual(sent.at(-1), { text: '', language: null, translation: '' });
    assert.equal(requests.length, before + 1, 'Silence is not translated');
    await assert.rejects(call('/ai/interpret', { audio, type: 'audio/webm', language: 'et', patientLanguage: 'klingon' }), { status: 400 });

    const stream = (overrides = {}) => {
      const events = [];
      const collect = value => events.push(JSON.parse(value));
      const body = { patientId: maya, recordingConsent: true, audio, type: 'audio/webm', language: 'et', patientLanguage: 'auto', ...overrides };
      return ai.handle({ method: 'POST', headers: { accept: 'application/x-ndjson' }, body },
        { writeHead() {}, write: collect, end: collect }, '/ai/interpret', user, {}).then(() => events);
    };
    await assert.rejects(stream({ recordingConsent: false }), { status: 400 });
    await assert.rejects(stream({ patientId: 'denied' }), { status: 403 });
    await assert.rejects(stream({ patientId: 'restricted' }), { status: 403 });
    await assert.rejects(stream({ patientId: 'missing' }), { status: 404 });
    await assert.rejects(stream({ audio: 'bad clip' }), { status: 400 });
    assert.equal(requests.length, before + 1);
    transcripts.push('Я сказав привіт.', 'Я сказав привіт.');
    const first = stream();
    await assert.rejects(stream({ patientId: 'other' }), { status: 429 });
    await assert.rejects(call('/ai/format', { kind: 'clinical', text: 'Example.' }), { status: 429 });
    const second = stream();
    await assert.rejects(stream(), { status: 429 });
    for (const events of await Promise.all([first, second])) {
      assert.deepEqual(events, [
        { text: 'Я сказав привіт.' }, { translation: 'Ütlesin: "tere"' },
        { error: 'The AI service returned an error. Try again.' },
      ], 'A broken stream never commits a partial translation');
    }
    assert.equal(disclosures.length, requests.length);
  } finally {
    [process.env.OPENAI_BASE_URL, process.env.OPENAI_API_KEY] = saved;
    for (const [index, name] of ['OPENAI_BASE_URL', 'OPENAI_API_KEY'].entries()) if (saved[index] === undefined) delete process.env[name];
    openai.close();
  }
});

test('discharge section drafts use shareable evidence from the selected stay and require summary rights', async () => {
  const record = structuredClone(patientRecords[0]), prompts = [], disclosures = [], sent = [];
  const note = { ...record.notes[0], encounterId: 'current', status: 'Signed', authorId: 'doc', body: 'Excluded note' };
  record.emergency = [{ encounterId: 'ed', transfer: { admissionId: 'current' } }];
  record.notes = [{ ...note, audience: 'author-and-named' }, { ...note, status: 'Draft' }, { ...note, status: 'Voided' },
    { ...note, status: 'Awaiting signature' }, { ...note, encounterId: 'previous' }, { ...note, encounterId: 'ed', body: 'ED history' }];
  let allowed = true, statements = [{ text: 'Example course.', sources: [1], newParagraph: false }];
  const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
  const ai = createAi(new PostgresDatabase(':memory:'), {
    fail, fields() {}, json: async req => req.body, send: (res, status, value) => sent.push(value),
    settings: () => ({ aiProvider: 'fake', aiModel: 'demo' }), seal: () => 'ab'.repeat(32), localAllowed: () => true,
    canRead: () => allowed, presentedWorkspace: () => ({ records: [record] }), disclose: (...args) => disclosures.push(args),
    currentTime: () => '2026-12-04T08:30:00Z', providers: { fake: async request => { prompts.push(request); return { statements }; } },
  });
  const ask = (extra = {}, permissions = ['writeSummary']) => ai.handle({ method: 'POST', body: {
    patientId: record.patient.id, encounterId: 'current', kind: 'epicrisis', section: 'course', language: 'et', ...extra,
  } }, {}, '/ai/discharge-section', { id: 'doc', baseRoles: ['doctor'], permissions }, {});
  await assert.rejects(ask({}, []), { status: 403 });
  await assert.rejects(ask({ encounterId: null }), { status: 400 });
  await assert.rejects(ask({ kind: 'autopsy', section: 'clinical' }), { status: 400 });
  await assert.rejects(ask({ section: 'labs' }), { status: 400 });
  for (const kind of ['epicrisis', 'interim']) await assert.rejects(ask({ kind, section: 'anamnesis' }), { status: 400 });
  // Record-compiled lists are not drafted.
  for (const section of ['procedures', 'treatment', 'incapacity']) await assert.rejects(ask({ section }), { status: 400 });
  allowed = false;
  await assert.rejects(ask(), { status: 403 });
  assert.equal(disclosures.length, 0);
  allowed = true;
  await ask();
  assert.equal(prompts.length, 1);
  assert.match(prompts[0].system, /Hospital course.*Estonian/);
  assert.match(prompts[0].system, /hospital course.*treatment response and unresolved problems/);
  assert.match(prompts[0].prompt, /ED history/);
  assert.doesNotMatch(prompts[0].prompt, /Excluded note/);
  assert.equal(disclosures[0][3], 'fake/demo');
  assert.equal(disclosures[0][5].feature, 'discharge-section');
  assert.equal(sent[0].text, 'Example course.');
  assert.deepEqual(Object.keys(sent[0].sources), ['1']);
  statements = [];
  await assert.rejects(ask({ kind: 'interim' }), { status: 422 });
  statements = [{ text: 'Unlinked.', sources: [999999] }];
  await assert.rejects(ask(), { status: 502 });
});

test('a dated AI summary is updated on request and never reused for another reader', async () => {
  const base = patientRecords.find(item => item.patient.id === maya);
  const secret = { ...base.notes.find(note => note.encounterId === 'current' && note.body), id: 'note-private', audience: 'author-and-named', authorId: 'demo-andres', allowedUserIds: [], body: 'Private remark.' };
  const record = { ...base, notes: [...base.notes, secret] };
  const { ask, prompts } = summaryModule(record);
  const author = { id: 'demo-andres', name: 'A', baseRoles: ['doctor'] }, colleague = { id: 'demo-siim', name: 'S', baseRoles: ['doctor'] };

  assert.equal((await ask(author, { saved: true })).text, null, 'Reading the saved summary never writes one');
  assert.equal(prompts.length, 0);
  assert.equal((await ask(author)).cached, false);
  assert.equal((await ask(author, { saved: true })).text, 'Summary 1');
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /Private remark/);
  assert.deepEqual(await ask(author).then(({ cached, text }) => [cached, text]), [true, 'Summary 1'], 'Reused the same day');
  assert.equal(prompts.length, 1);

  assert.equal((await ask(author, { refresh: true })).text, 'Summary 2');
  assert.match(prompts[1], /Update the previous summary[\s\S]*Summary 1/, 'A refresh revises the previous summary');
  for (const prompt of prompts) assert.match(prompt, /one paragraph of 2–4 short sentences.*40–60 words.*unresolved problems/, 'New and refreshed chart overviews stay concise');

  // Same access profile, but the private note is not theirs: a new summary, without the author's as its basis.
  assert.equal((await ask(colleague)).cached, false);
  assert.doesNotMatch(prompts[2], /Private remark|Summary 2|Update the previous summary/);
  assert.equal((await ask(author, { saved: true })).text, 'Summary 2', 'A colleague cannot overwrite my draft');
  assert.equal((await ask({ ...colleague, id: 'another-reader' }, { saved: true })).text, null, 'Identical chart access does not share drafts');
});

test('the chart carries the dated draft and original citations until manual refresh or loss of access', async () => {
  const user = { id: 'demo-andres', baseRoles: ['doctor'] };
  const note = { id: 'fictional-note', encounterId: 'current', kind: 'clinical', time: '2026-12-01T10:00:00Z', body: 'Initial fictional assessment.' };
  const record = { patient: { id: maya }, encounters: [{ id: 'current', status: 'Active' }], notes: [note] };
  let allowed = true;
  const { ask, prompts, opening } = summaryModule(record, prompt => ({
    statements: [{ text: 'Assessment recorded.', sources: [+prompt.match(/\[(\d+)\] [^\n]*Initial fictional assessment/)[1]], newParagraph: false }],
  }), () => allowed);
  assert.equal(opening(user)[0].en, null);
  const original = await ask(user);
  record.notes.unshift({ ...note, id: 'earlier', time: '2026-11-30T10:00:00Z', body: 'Earlier fictional assessment.' });
  const saved = opening(user)[0];
  assert.deepEqual(saved.en.changes, { entries: 1 }, 'A new note counts even if backdated');
  assert.equal(saved.en.createdAt, original.createdAt);
  assert.deepEqual(saved.en.sources, original.sources);
  assert.equal(Object.values(saved.en.sources)[0].noteId, note.id);
  assert.equal(saved.et, null);
  assert.equal((await ask(user)).cached, true);
  assert.equal(prompts.length, 1);
  assert.equal((await ask(user, { refresh: true })).cached, false);
  assert.deepEqual(opening(user)[0].en.changes, {});
  assert.match(prompts[1], /Earlier fictional assessment/);
  assert.equal(opening({ ...user, id: 'another-reader' })[0].en, null);
  assert.equal(opening({ ...user, fieldAccess: { example: false } })[0].en, null);
  allowed = false;
  assert.equal(opening(user)[0].en, null);
  allowed = true;
  record.notes[0].audience = 'author-and-named';
  assert.equal(opening(user)[0].en, null, 'Losing access to an uncited note also invalidates the draft');
  assert.equal((await ask(user, { saved: true })).text, null);
  record.restricted = true;
  assert.deepEqual(opening(user), []);
});

test('summary counts clinical changes per visit and sample without sending the chart to AI again', async () => {
  const user = { id: 'demo-andres', baseRoles: ['doctor'] };
  const row = { encounterId: 'current', time: '2026-12-01T10:00:00Z' };
  const record = {
    patient: { id: maya }, encounters: [{ id: 'current', status: 'Active' }],
    observations: [{ ...row, id: 'a', testId: 'hb', value: 130 }],
    notes: [{ ...row, id: 'n', body: 'Fictional entry.', kind: 'clinical' }],
    imaging: [{ ...row, id: 'scan', status: 'Draft', title: 'Ultrasound' }],
    medications: [{ ...row, id: 'm', name: 'Fictional medicine', status: 'Active' }],
  };
  const { ask, prompts, opening } = summaryModule(record);
  await ask(user);
  record.patient.phone = '0000';
  const normal = { respiratoryRate: 16, spo2: 99, heartRate: 84, temperature: 37, systolic: 120, oxygen: false, consciousness: 'A' };
  record.vitals = [{ ...row, values: normal }];
  record.encounters[0].responsibleUserId = 'new';
  record.events = [{ ...row, type: 'laboratory', status: 'Ordered', label: 'Pending panel' }];
  record.observations.push({ ...row, id: 'b', testId: 'hb', value: 133, status: 'Draft' });
  record.notes.push({ ...row, id: 'other', encounterId: 'previous', body: 'Another visit.' },
    { ...row, id: 'hidden', audience: 'author-and-named', body: 'Different reader.' });
  assert.deepEqual(opening(user)[0].en.changes, {});
  record.notes[0].body = 'Corrected fictional entry.';
  record.observations[0].value = 132;
  record.observations[1].status = 'Released';
  record.imaging[0].status = 'Final';
  record.medications[0].status = 'Stopped';
  record.diagnoses = [{ ...row, code: 'R05', name: 'Cough' }];
  record.events.push({ ...row, type: 'procedure', status: 'Done', label: 'ECG' },
    { ...row, type: 'encounter', label: 'Transferred', wardFrom: 'A', wardTo: 'B', status: 'Done' });
  record.vitals.push({ ...row, values: { ...normal, respiratoryRate: 30 } });
  const expected = { entries: 1, labs: 2, imaging: 1, medicines: 1, diagnoses: 1, procedures: 1, transfers: 1, status: 1 };
  assert.deepEqual(opening(user)[0].en.changes, expected);
  assert.deepEqual((await ask(user, { saved: true })).changes, expected);
  assert.equal(prompts.length, 1);
  await ask(user, { refresh: true });
  record.observations.reverse();
  assert.deepEqual(opening(user)[0].en.changes, {});
  record.imaging[0].impression = 'Corrected report.';
  assert.deepEqual(opening(user)[0].en.changes, { imaging: 1 });
});

test('a panel amendment counts only changed readings and preserves the reporting limit', async () => {
  const user = { id: 'demo-andres', baseRoles: ['doctor'] };
  const row = { encounterId: 'current', time: '2026-12-01T10:00:00Z', resultId: 'panel', status: 'Released' };
  const observations = [
    { ...row, id: 'panel:hb', testId: 'hb', value: 130 },
    { ...row, id: 'panel:crp', testId: 'crp', value: 5 },
  ];
  const { ask, prompts, opening } = summaryModule({
    patient: { id: maya }, encounters: [{ id: 'current', status: 'Active' }], observations, notes: [],
  });
  await ask(user);
  for (const sample of observations) sample.status = 'Amended';
  observations[1].censored = '<';
  assert.deepEqual(opening(user)[0].en.changes, { labs: 1 });
  await ask(user, { refresh: true });
  assert.match(prompts.at(-1), /<5/);
  assert.deepEqual(opening(user)[0].en.changes, {});
});

test('chat scopes the record, grounds answers and only proposes validated draft fields', async () => {
  const sent = [], prompts = [], disclosures = [];
  let attachedAllowed = true, afterReply;
  const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
  const reply = { action: 'book-transport', message: 'Transport prepared.', sources: [1, 1, -1, 99999], values: [
    { field: 'transport-to', value: 'Keila Hooldekodu' }, { field: 'transport-mode', value: 'Helicopter' }, { field: 'transport-time', value: 'tomorrow' },
    { field: 'transport-oxygen', value: 'true' }, { field: 'password', value: 'x' },
  ] };
  const ai = createAi(new PostgresDatabase(':memory:'), { localAllowed: () => true,
    fail, fields() {}, text: value => value, json: async req => req.body, send: (res, status, value) => sent.push(value),
    roles: () => [{ id: 'doctor', basedOn: 'doctor' }], settings: () => ({ aiProvider: 'anthropic', aiModel: 'claude-haiku-5-5' }), seal: () => 'ab'.repeat(32), isAdmin: () => false, event() {},
    canRead: (_, id) => id === maya || id === 'restricted', processingAllowed: id => attachedAllowed && id !== 'restricted',
    orderConfig: () => defaultOrderConfig, presentedWorkspace: () => ({ records: patientRecords }), disclose(...args) { disclosures.push(args); }, currentTime: () => new Date().toISOString(),
    providers: { anthropic: async ({ prompt, schema, system }) => { prompts.push({ prompt, schema, system }); afterReply?.(); return reply; } },
  });
  const user = { id: 'demo-andres', name: 'A', role: 'doctor', roles: ['doctor'], baseRoles: ['doctor'], hospitalId: 'central' };
  const ask = extra => ai.handle({ method: 'POST', body: { text: 'telli transport Keila hooldekodusse', view: 'chart', patientId: maya, encounterId: 'current', model: 'claude-haiku-5-5', effort: 'medium', ...extra } }, {}, '/ai/chat', user, {});
  await ask({});
  assert.deepEqual(sent.at(-1).values, [{ field: 'transport-to', value: 'Keila Hooldekodu' }, { field: 'transport-oxygen', value: 'true' }]);
  assert.equal(sent.at(-1).action, 'book-transport');
  assert.deepEqual(sent.at(-1).sources.map(row => row.label), ['Background']);
  assert.ok(!prompts[0].schema.properties.action.enum.includes('open-patient'));
  const prompt = JSON.parse(prompts[0].prompt);
  assert.match(prompt.request, /telli transport Keila hooldekodusse/);
  assert.match(prompt.chart, /Encounter/);
  assert.match(prompt.guide, /Dokumenteerimine/);
  assert.equal(prompt.context.workingRole, 'doctor');
  assert.doesNotMatch(prompts[0].prompt, /Maya Bennett|99000002048/, 'No name or personal code');
  assert.equal(disclosures[0][3], 'anthropic/claude-haiku-5-5');
  for (const [extra, status] of [[{ patientId: 'another' }, 403], [{ patientId: 'restricted' }, 403], [{ encounterId: 'another' }, 400],
    [{ history: Array(5).fill({}) }, 400], [{ effort: 'high' }, 403], [{ model: 'claude-opus-5-5' }, 403]]) {
    await assert.rejects(ask(extra), { status });
  }
  assert.equal(prompts.length, 1);
  reply.action = 'open-patient';
  await ask({ patientId: null, encounterId: null, view: 'tasks', history: [{ question: 'Where?', answer: 'Tasks' }] });
  const general = JSON.parse(prompts[1].prompt);
  assert.equal(general.chart, '');
  assert.deepEqual(general.actions.map(item => item.id), ['open']);
  assert.ok(general.actions[0].fields.target.options.every(([id]) => id.startsWith('page:') || ['register', 'search', 'care-teams', 'new-team'].includes(id)));
  assert.equal(general.conversation[0].answer, 'Tasks');
  assert.equal(disclosures.length, 1);
  assert.deepEqual(sent.at(-1), { message: 'Transport prepared.', sources: [] });

  // A how-to answer needs the current setting, not a results review or an order proposal.
  reply.action = 'book-transport';
  const question = 'Eia, kuidas ma tellin patsiendile ambulatoorselt analyyse?';
  await ask({ text: question, language: 'et' });
  assert.match(prompts.at(-1).system, /You are Eia, the AI assistant.*EHIS Intelligent Assistant/);
  const labs = JSON.parse(prompts.at(-1).prompt);
  assert.equal(labs.workflow, true);
  assert.equal(labs.request, question);
  assert.equal(labs.ui.chat.headerButton, 'Vestluse seaded');
  assert.deepEqual(labs.context.selectedEncounter, { type: 'Inpatient', status: 'Active' });
  assert.match(labs.guide, /^## Ambulatoorsed/);
  assert.match(labs.guide, /Visiidita: seotakse proovi võtmisel/);
  assert.match(labs.guide, /Proovivõtu aeg → Muu aeg…/);
  assert.equal(labs.chart, '');
  assert.deepEqual(prompts.at(-1).schema.properties.action.enum, ['open', 'none']);
  assert.deepEqual(sent.at(-1), { message: 'Transport prepared.', sources: [] });
  await ask({ text: 'Eia, täpselt, ma tahan statsionaarsele patsiendile planeerida ambulatoorse telefonivisiidi (ilma ajata) ja vereanalüüsid',
    language: 'et', history: [{ question, answer: 'Kontrolli Abi → Kasutusjuhend. Kaalium 7,0.' }] });
  const followUp = JSON.parse(prompts.at(-1).prompt);
  assert.match(prompts.at(-1).system, /Never send the user to Help/);
  assert.equal(followUp.chart, '');
  assert.deepEqual(followUp.conversation, [{ question }]);
  assert.match(followUp.guide, /Kaugvisiit\*\* vajab broneerimisel vaba aega/);
  assert.match(followUp.guide, /Järelravi juhis/);
  assert.match(followUp.guide, /Broneerimata saatekirjad/);
  assert.match(followUp.guide, /Uus analüüsitellimus/);
  assert.ok(followUp.ui.dialogs.find(item => item.title === 'Uus saatekiri').controls.includes('Saaja'));
  assert.ok(followUp.ui.appointmentTypes.includes('Kaugvisiit'));
  assert.equal(disclosures.length, 3);
  await ask({ text: 'How do I interpret the latest lab results?', history: [{ question, answer: 'Example.' }] });
  assert.match(JSON.parse(prompts.at(-1).prompt).chart, /Encounter/);
  await ask({ text: 'How do I report an absence?', patientId: null, encounterId: null });
  const absence = JSON.parse(prompts.at(-1).prompt);
  assert.ok(absence.ui.dialogs.find(item => item.title === 'Report absence').controls.includes('Absence reason'));
  assert.doesNotMatch(prompts.at(-1).prompt, /tw-absence-form|openDialog\(/);
  await ask({ text: 'Kuidas lisada patsiendile Child-Pugh skoori?', language: 'et' });
  const scoreHelp = JSON.parse(prompts.at(-1).prompt);
  assert.equal(scoreHelp.chart, '');
  assert.equal(scoreHelp.ui.scores.canRecord, true);
  assert.equal(scoreHelp.ui.scores.canConfigure, false);
  assert.deepEqual(scoreHelp.ui.scores.settingsPath, ['Haldus', 'Seaded', 'Skoorid ja skaalad']);
  assert.ok(scoreHelp.ui.scores.catalogue.some(item => item.short === 'GCS' && item.enabled));
  assert.ok(scoreHelp.ui.scores.catalogue.some(item => item.short === 'Child-Pugh' && item.enabled && !item.custom));
  await ask({ text: 'What should I do when a patient dies?' });
  const death = JSON.parse(prompts.at(-1).prompt);
  assert.equal(death.workflow, true);
  assert.equal(death.chart, '');
  assert.deepEqual(death.actions.map(item => item.id), ['open']);
  assert.match(death.workflows[0].steps, /Sihtkoht → Surnud/);
  assert.equal(death.workflows[0].labels.Surnud, 'Deceased');
  assert.ok(death.workflows.some(article => article.steps.includes('Allkirjasta ja saada')));
  assert.deepEqual(prompts.at(-1).schema.properties.action.enum, ['open', 'none']);

  // The destination is on another chart tab. The last navigation request must not pull in lab procedures.
  await ask({ text: 'Näita kus kopsuröntgenit tellida', language: 'et', view: 'lab all admission',
    history: [{ question: 'Näita laboritulemusi', answer: 'Avan laboritulemuste vaate.' }] });
  const xray = JSON.parse(prompts.at(-1).prompt);
  assert.equal(xray.workflow, true);
  assert.equal(xray.ui.canOrderImaging, true);
  assert.deepEqual(xray.ui.orderSearch.imagingPath, ['Piltdiagnostika', 'Uus radioloogiatellimus', 'Uuring']);
  assert.deepEqual(xray.ui.orderSearch.matches, [{ type: 'imaging', name: 'Röntgenülesvõte' }]);
  assert.ok(xray.ui.orderSearch.bodyRegions.includes('Rindkere'));
  assert.equal(xray.context.view, 'lab all admission');
  assert.deepEqual(xray.workflows.map(item => item.heading), ['Kopsuröntgeni tellimine']);
  assert.match(xray.workflows[0].steps, /Piltdiagnostika → Uus radioloogiatellimus/);
  assert.match(xray.workflows[0].steps, /Uuring.*Röntgenülesvõte.*Piirkond.*Rindkere/);
  assert.equal(xray.chart, '');
  assert.deepEqual(xray.actions.map(item => item.id), ['open']);
  assert.deepEqual(prompts.at(-1).schema.properties.action.enum, ['open', 'none']);

  await ask({ text: 'How do I order a colonoscopy?', patientId: null, encounterId: null, view: 'patients' });
  const noChart = JSON.parse(prompts.at(-1).prompt);
  assert.equal(noChart.chart, '');
  assert.equal(noChart.ui.orderSearch.matches[0].name, 'Colonoscopy');
  assert.equal(noChart.ui.orderSearch.matches[0].type, 'service');
  const topic = noChart.handbookTopics.find(([, title]) => title === 'Kopsuröntgeni tellimine')[0];
  const before = prompts.length, logged = disclosures.length;
  reply.lookup = [topic, topic];
  await ask({ text: 'Where do I find the form for a chest film?' });
  assert.equal(prompts.length, before + 2, 'The same reply cannot trigger a loop');
  assert.equal(disclosures.length, logged + 2);
  const second = JSON.parse(prompts.at(-1).prompt);
  assert.equal(second.handbookTopics, undefined);
  assert.equal(prompts.at(-1).schema.properties.lookup, undefined);
  assert.equal(second.workflows[0].heading, 'Kopsuröntgeni tellimine');
  assert.equal(second.chart, '');
  assert.deepEqual(second.actions.map(item => item.id), ['open']);
  assert.doesNotMatch(prompts.at(-1).prompt, /Transport prepared|Keila Hooldekodu|Helicopter/);
  assert.deepEqual(sent.at(-1), { message: 'Transport prepared.', sources: [] });
  await ask({ text: 'Show lab results' });
  assert.equal(prompts.length, before + 3, 'Clinical and navigation turns cannot request extra calls');
  assert.equal(JSON.parse(prompts.at(-1).prompt).handbookTopics, undefined);
  afterReply = () => { attachedAllowed = false; };
  await assert.rejects(ask({ text: 'Where do I find the form for a chest film?' }), { status: 403 });
  assert.equal(prompts.length, before + 4, 'Processing permission is checked again before sending another prompt');

  attachedAllowed = true;
  afterReply = null;
  const original = { ...reply };
  delete reply.lookup;
  reply.action = 'open';
  reply.values = [{ field: 'target', value: 'duplicate' }];
  await ask({ text: 'How do I merge two patients?' });
  const merge = JSON.parse(prompts.at(-1).prompt);
  assert.equal(merge.workflow, true);
  assert.equal(merge.chart, '');
  assert.equal(merge.ui.administrator, false);
  assert.deepEqual(merge.actions.map(action => action.id), ['open']);
  assert.deepEqual(sent.at(-1).values, reply.values);
  assert.match(merge.workflows[0].steps, /Haldus → Patsiendiohutus\*\* jaotise \*\*Võimalikud topeltkirjed/);
  assert.doesNotMatch(prompts.at(-1).prompt, /Maya Bennett|99000002048|DEMO-2048/);
  for (const target of ['admin:duplicates', 'merge', 'clear-duplicate', '/patients/123/merge', 'confirm-order']) {
    reply.values = [{ field: 'target', value: target }];
    await ask({ text: 'How do I merge patients?' });
    assert.equal(sent.at(-1).action, undefined, target);
  }
  reply.values = [{ field: 'target', value: 'duplicate' }];
  await ask({ text: 'How do I merge patients?', patientId: null, encounterId: null });
  assert.equal(sent.at(-1).action, undefined);
  const accessQuestion = 'Soovin anda ligipääsu oma patsientidele ka residendile. Kuidas seda teha?';
  reply.values = [{ field: 'target', value: 'care-teams' }];
  reply.message = 'Ava **Patient list → Care teams**. Vali **Members** ja **Save team**.';
  await ask({ text: accessQuestion, language: 'et' });
  const access = JSON.parse(prompts.at(-1).prompt);
  assert.equal(access.workflow, true);
  assert.equal(access.chart, '');
  assert.ok(access.context.navigation.includes('Patsiendiloend'));
  assert.equal(access.actions[0].label, 'Ava EHIS-es');
  assert.equal(new Map(access.actions[0].fields.target.options).get('care-teams'), 'Patsiendiloend → Ravimeeskonnad');
  assert.doesNotMatch(JSON.stringify(access.actions), /Patient list|Care teams|Temporary access/);
  assert.equal(sent.at(-1).message, 'Ava **Patsiendiloend → Ravimeeskonnad**. Vali **Liikmed** ja **Salvesta meeskond**.');
  assert.deepEqual(sent.at(-1).values, reply.values);
  reply.message = '**Administration → Roles** ei ole siin vajalik. Ava **Patient list**.';
  await ask({ text: 'Kõigile patsientidele, kuna resident ei näe kõiki osakondi', language: 'et',
    history: [{ question: accessQuestion, answer: 'Patient list' }] });
  const followUpAccess = JSON.parse(prompts.at(-1).prompt);
  assert.equal(followUpAccess.chart, '');
  assert.deepEqual(followUpAccess.conversation, [{ question: accessQuestion }]);
  assert.match(followUpAccess.workflows[0].steps, /Salvesta ravimeeskond/);
  assert.equal(sent.at(-1).message, '**Haldus → Rollid** ei ole siin vajalik. Ava **Patsiendiloend**.');
  Object.assign(reply, original);
  const chatId = 'c0ffee00-1111-4444-8888-222222222222';
  const history = (body, reader = user) => ai.handle({ method: 'POST', body }, {}, '/profile/chat-history', reader, {});
  const open = { action: 'open', patientId: maya, encounterId: 'current', id: chatId };
  await ask({ chatId });
  await history(open);
  assert.equal(sent.at(-1).turns[0].result.sources[0].label, 'Background');
  assert.equal(sent.at(-1).turns[0].result.action, undefined, 'A saved answer cannot restore an old form action');
  await assert.rejects(history({ ...open, patientId: 'denied' }), { status: 403 });
  await assert.rejects(history({ ...open, encounterId: null }), { status: 404 });
  await assert.rejects(history(open, { ...user, documentAccess: { clinical: 'none' } }), { status: 404 });
  attachedAllowed = false;
  await assert.rejects(history(open), { status: 403 });
  attachedAllowed = true;
  let clearing;
  afterReply = () => { clearing = history({ action: 'clear' }); };
  await ask({ chatId });
  await clearing;
  await assert.rejects(history(open), { status: 404 }, 'A pending answer cannot undo a manual clear');
});

test('chat effort grants stay with their assigned model, including with multiple roles', () => {
  const roles = [
    { id: 'ward', basedOn: 'nurse', chatModels: ['default'], chatEffort: 'high' },
    { id: 'specialist', basedOn: 'doctor', chatModels: ['gpt-6-sol', 'claude-opus-5'], chatEffort: 'low' },
  ];
  const user = { roles: ['ward', 'specialist'], baseRoles: ['nurse', 'doctor'], workingRole: 'nurse' };
  const settings = { aiProvider: 'openai', aiModel: 'gpt-6-luna' };
  const options = config => chatOptions(user, roles, config).map(({ id, efforts }) => [id, efforts]);
  assert.deepEqual(options(settings), [['gpt-6-luna', ['low', 'medium', 'high']], ['gpt-6-sol', ['low']]]);
  assert.deepEqual(options({ ...settings, aiProvider: 'codex', codexEffort: 'medium' }), [['gpt-6-luna', ['low', 'medium']], ['gpt-6-sol', ['low']]]);
  assert.deepEqual(options({ ...settings, aiProvider: 'off' }), []);
});

test('only admins grant chat models, and the API checks fresh grants and the actual provider payload', async () => {
  const calls = [];
  const service = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push(JSON.parse(Buffer.concat(chunks).toString()));
    const text = JSON.stringify({ message: 'Review first.', action: 'open-patient', values: [], sources: [] });
    res.end(JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text }] }] }));
  });
  service.listen(0, '127.0.0.1');
  await once(service, 'listening');
  const previous = process.env.OPENAI_BASE_URL;
  process.env.OPENAI_BASE_URL = 'http://127.0.0.1:' + service.address().port;
  const ehr = await fixture();
  try {
    const admin = await ehr.as('demo-andres'), nurse = await ehr.as('demo-piret');
    const question = { model: 'gpt-6-sol', effort: 'high', text: 'Where can I see lab trends?', language: 'en', view: 'patients' };
    const ask = (as, extra) => as('/ai/chat', 'POST', { ...question, ...extra });
    assert.equal((await ask(admin)).status, 503);
    await admin('/admin/ai-key', 'PUT', { provider: 'openai', apiKey: fakeOpenAiKey });
    await admin('/admin/settings/aiProvider', 'PUT', { value: 'openai' });
    assert.equal((await ask(admin)).status, 403);
    const { label, basedOn, permissions, idleMinutes } = (await admin('/workspace')).data.roles.find(role => role.id === 'doctor');
    const grant = (as, extra) => as('/admin/roles/doctor', 'PUT', { label, basedOn, permissions, idleMinutes, chatModels: [question.model], chatEffort: 'high', ...extra });
    assert.equal((await grant(nurse)).status, 403);
    assert.equal((await grant(admin, { chatModels: ['unknown'] })).status, 400);
    assert.equal((await grant(admin, { chatEffort: 'unlimited' })).status, 400);
    assert.equal((await grant(admin)).status, 200);
    assert.equal((await ask(nurse)).status, 403);
    assert.equal((await ask(admin, { actions: [] })).status, 400);
    assert.equal((await ask(admin, { model: 'gpt-6-luna' })).status, 403);
    assert.deepEqual((await ask(admin)).data, { message: 'Review first.', sources: [] });
    assert.equal(calls[0].model, question.model);
    assert.equal(calls[0].reasoning.effort, 'high');
    assert.equal(calls[0].store, false);
    assert.equal(JSON.parse(calls[0].input).context.workingRole, 'doctor');
    const scores = async text => {
      assert.equal((await ask(admin, { text })).status, 200);
      const { workflow, guide, ui } = JSON.parse(calls.at(-1).input);
      assert.equal(workflow, true);
      assert.match(guide, /^## Skoorid ja skaalad/);
      assert.match(guide, /Haiguslugu → Veel → Skoorid/);
      assert.match(guide, /Haldus → Seaded → Skoorid ja skaalad/);
      assert.match(guide, /Küsimus: A = 0; B = 2/);
      assert.equal(ui.scores.canConfigure, true);
      return ui.scores.catalogue;
    };
    const catalogue = await scores('How to add a Child Pugh score to a patient?');
    const child = catalogue.find(item => item.short === 'Child-Pugh');
    assert.ok(child.enabled && !child.custom);
    assert.equal(child.fields.length, 5);
    assert.ok(child.fields.includes('Ascites'));
    assert.ok(!catalogue.some(item => item.short === 'DemoScale'));
    assert.equal((await admin('/admin/scores', 'POST', { label: 'Demo scale', short: 'DemoScale', items: 'Fixture only = 1', bands: '', expectedVersion: 0 })).status, 200);
    const added = await scores('How to create new scores in the system overall?');
    assert.deepEqual(added.find(item => item.short === 'DemoScale'), { name: 'Demo scale', short: 'DemoScale', custom: true, enabled: true });
    assert.equal((await admin('/admin/score-config', 'PUT', { disabled: ['childpugh'], expectedVersion: 1 })).status, 200);
    const disabled = await scores('Kuidas lisada patsiendile Child–Pugh skoori?');
    assert.equal(disabled.find(item => item.short === 'Child-Pugh').enabled, false);
    assert.doesNotMatch(calls.at(-1).input, /Fixture only/);
    const form = 'Teaching assessment';
    const items = (await admin('/workspace')).data.admin.config.fields;
    const definition = { label: 'Mobility index', form, type: 'Number', options: '', required: 'Yes', min: 0, max: 10, shownWhen: 'Always', code: 'LOCAL|demo-index' };
    const staged = await admin('/admin/catalogues/fields', 'POST', { items: [...items, definition], expectedVersion: 0, expectedDraftVersion: 0, label: 'Draft version' });
    assert.equal(staged.status, 200, staged.data.error);
    const formQuestion = { text: 'Which fields are required for Teaching assessment?' };
    assert.equal((await ask(admin, formQuestion)).status, 200);
    assert.doesNotMatch(calls.at(-1).input, /Mobility index|Draft version/);
    assert.equal((await admin('/admin/catalogues/fields/publish', 'POST', { expectedVersion: 0, expectedDraftVersion: 1 })).status, 200);
    assert.equal((await ask(admin, formQuestion)).status, 200);
    const published = JSON.parse(calls.at(-1).input).ui.forms.find(item => item.name === form);
    assert.deepEqual(published.fields, [{ name: 'Mobility index', type: 'Number', required: true }]);
    assert.doesNotMatch(calls.at(-1).input, /LOCAL\|demo-index|Draft version/);
    const id = '11111111-2222-4333-8444-555555555555';
    const history = (as, body, hospital = 'central') => as('/profile/chat-history', 'POST', body, { 'X-EHR-Hospital': hospital });
    const open = { action: 'open', id }, list = { action: 'list' }, clear = { action: 'clear' };
    const draft = { action: 'draft', id, draft: '  Next question?\n' };
    assert.equal((await history(admin, { ...draft, userId: 'demo-piret' })).status, 400);
    assert.equal((await history(admin, { ...draft, draft: 'x'.repeat(3001) })).status, 400);
    assert.equal((await history(admin, { ...draft, patientId: 'no-such-chart' })).status, 404);
    assert.equal((await history(admin, { ...list, encounterId: 'current' })).status, 400);
    assert.equal((await history(admin, list, 'unknown')).status, 400);
    assert.equal((await ask(admin, { chatId: 'bad' })).status, 400);
    const send = () => admin('/ai/chat', 'POST', { ...question, chatId: id }, { 'X-EHR-Hospital': 'central' });
    assert.equal((await send()).status, 200);
    assert.equal((await send()).status, 200);
    assert.equal((await history(admin, draft)).status, 200);
    const count = calls.length;
    assert.equal((await history(admin, open, 'lakeside')).status, 404);
    assert.equal((await history(nurse, open)).status, 404);
    assert.equal((await history(nurse, draft)).status, 200);
    assert.equal((await history(admin, draft, 'lakeside')).status, 200);
    const again = await ehr.as('demo-andres');
    assert.deepEqual((await history(again, list)).data.items, [{ id, title: question.text, preview: draft.draft }]);
    const stored = (await history(again, open)).data;
    assert.equal(stored.draft, draft.draft);
    assert.equal(stored.turns.length, 2);
    assert.deepEqual(stored.turns[0], { question: question.text, result: { message: 'Review first.', sources: [] } });
    assert.equal((await history(again, { ...clear, hospitalId: 'lakeside' })).status, 400);
    assert.equal((await history(again, clear)).status, 200);
    assert.deepEqual((await history(again, list)).data.items, []);
    assert.equal((await history(again, open)).status, 404);
    assert.equal((await history(again, open, 'lakeside')).data.draft, draft.draft);
    assert.equal((await history(nurse, open)).data.draft, draft.draft);
    assert.equal((await grant(again, { chatModels: [] })).status, 200);
    assert.equal((await history(again, list)).status, 403);
    assert.equal((await ask(again)).status, 403);
    assert.equal(calls.length, count);
  } finally {
    if (previous === undefined) delete process.env.OPENAI_BASE_URL;
    else process.env.OPENAI_BASE_URL = previous;
    service.close();
    await ehr.close();
  }
});
