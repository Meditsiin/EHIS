import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import dgram from 'node:dgram';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword, trustedProxies, hashPassword, passwordMatches, needsRehash, totp, totpValid, ocspCheck, securityHeaders, tlsOptions, toCsv } from '../server/ehr-security.mjs';
import { allows, resolveAccess, builtInRoles } from '../ehr/permissions.js';
import { workingRoleFor, workingRolesFor, workspacesFor } from '../ehr/navigation.js';

const maya = 'DEMO-2048', nora = 'DEMO-2062';
const note = { patientId: maya, encounterId: 'current', kind: 'clinical', body: 'Security test note.' };

async function fixture(options = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-security-'));
  const databasePath = path.join(directory, 'ehr');
  const api = createEhrApi({ databasePath, ...options });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  // A browser: keeps its cookie; signIn() posts the password (and code) and returns the response.
  function browser() {
    let cookie;
    const request = async (route, method = 'GET', body, headers = {}) => {
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...headers, ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      const type = response.headers.get('content-type') || '';
      return { status: response.status, headers: response.headers, data: type.includes('json') ? await response.json() : await response.text() };
    };
    request.signIn = (userId, password = demoPassword, code) => request('/session', 'POST', { userId, password, ...(code ? { code } : {}) });
    return request;
  }
  async function as(userId = 'demo-andres') {
    const request = browser();
    assert.equal((await request.signIn(userId)).status, 200, `${userId} signs in`);
    return request;
  }
  const db = () => new PostgresDatabase(databasePath);
  return {
    browser, as, db, databasePath, origin,
    async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); },
  };
}

test('passwords, one-time codes, certificates and headers', () => {
  const stored = hashPassword('correct horse');
  assert.match(stored, /^scrypt\$\d+\$\d+\$\d+\$/);
  assert.ok(passwordMatches('correct horse', stored));
  assert.ok(!passwordMatches('wrong', stored));
  assert.ok(!needsRehash(stored));
  assert.ok(needsRehash('salt:hash'), 'The earlier format is upgraded at the next sign-in');
  // RFC 6238 test vector (SHA-1, 8 digits truncated to the last 6).
  assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59000), '287082');
  assert.ok(totpValid('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', '287082', 59000 + 30000), 'One step of clock drift is accepted');
  assert.ok(!totpValid('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', '287082', 59000 + 120000));
  assert.equal(ocspCheck('demo-andres').status, 'good');
  assert.equal(ocspCheck('demo-kai').status, 'revoked');
  const headers = securityHeaders();
  assert.equal(headers['Permissions-Policy'], 'camera=(), microphone=(self), geolocation=()', 'The EHR can request microphone access for dictation');
  assert.equal(securityHeaders(false)['Permissions-Policy'], 'camera=(), microphone=(), geolocation=()', 'Other static pages cannot request microphone access');
  assert.match(headers['Content-Security-Policy'], /default-src 'self'/);
  assert.doesNotMatch(headers['Content-Security-Policy'], /unsafe-inline/);
  assert.match(headers['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.ok(headers['Referrer-Policy']);
  assert.doesNotMatch(securityHeaders(false)['Content-Security-Policy'], /script-src 'self'(?!.*unsafe)/, 'Simulator pages keep their inline scripts');
  const tls = tlsOptions('cert', 'key');
  assert.equal(tls.minVersion, 'TLSv1.2');
  assert.doesNotMatch(tls.ciphers, /CBC|RC4|3DES|SHA:/, 'Only AEAD cipher suites');
  assert.match(tls.ecdhCurve, /^X25519MLKEM768:/, 'Hybrid post-quantum key exchange first');
  assert.equal(toCsv([{ id: 'A', action: '=HYPERLINK("x")', time: 't' }]).split('\r\n')[1].includes(`"'=HYPERLINK(""x"")"`), true, 'Spreadsheet formulas are neutralised in CSV exports');
});

test('permissions come from roles and add up across several roles', () => {
  const access = resolveAccess(['nurse', 'radiologist'], builtInRoles);
  assert.deepEqual(access.baseRoles, ['nurse', 'radiologist']);
  assert.ok(allows(access, 'administer'));
  assert.ok(!allows(access, 'prescribe'));
  assert.ok(!allows(resolveAccess(['nurse'], builtInRoles, [], ['administer']), 'administer'), 'A right can be removed from one person');
  assert.ok(allows(resolveAccess(['nurse'], builtInRoles, ['prescribe']), 'prescribe'), 'A right can be added to one person');
  assert.ok(allows({ role: 'doctor' }, 'prescribe'), 'Callers without resolved permissions keep the default role rights');
  const scoped = { id: 'monitor', basedOn: 'student', permissions: [], studyIds: ['HEART-EE'] };
  assert.deepEqual(resolveAccess(['monitor'], [...builtInRoles, scoped]).studyIds, ['HEART-EE']);
  assert.equal(resolveAccess(['monitor', 'nurse'], [...builtInRoles, scoped]).studyIds, null, 'An unrestricted clinical role retains its own access');
});

test('nothing is answered before sign-in, and sign-in failures lock the account', async () => {
  const app = await fixture();
  try {
    const anonymous = app.browser();
    const info = await anonymous('/session');
    assert.equal(info.status, 200);
    assert.equal(info.data.currentUser, null);
    assert.match(info.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(info.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await anonymous('/workspace')).status, 401, 'No session is created without signing in');
    assert.equal((await anonymous(`/patients/${maya}/history`)).status, 401, 'History needs a session');
    assert.equal((await anonymous('/reset', 'POST', { reason: 'x' })).status, 401);
    assert.equal((await anonymous.signIn('demo-siim', 'wrong')).status, 401);
    assert.equal((await anonymous.signIn('nobody', demoPassword)).data.error, (await anonymous.signIn('demo-siim', 'wrong')).data.error, 'Unknown users and wrong passwords get the same answer');
    for (let attempt = 0; attempt < 3; attempt++) await anonymous.signIn('demo-siim', 'wrong');
    assert.equal((await anonymous.signIn('demo-siim', demoPassword)).status, 429, 'Five failures lock sign-in for 15 minutes, even with the right password');
    const alex = await app.as();
    const events = (await alex('/admin/audit?types=security')).data.entries;
    const failed = events.filter(entry => entry.action === 'signin.failed');
    assert.ok(failed.length >= 6);
    assert.ok(failed.every(entry => entry.ip && entry.account && entry.time), 'Failures carry the address, account and time');
    assert.ok(events.some(entry => entry.action === 'signin.locked'));
    const success = events.find(entry => entry.action === 'signin.succeeded' && entry.userId === 'demo-andres');
    assert.match(success.sessionId, /^[a-f0-9]{16}$/, 'Sign-ins record a session id, never the token');
    assert.ok((await alex('/admin/alerts')).data.alerts.some(alert => alert.rule === 'failedSignIns' && alert.account === 'demo-siim'), 'Repeated failures are flagged');
  } finally { await app.close(); }
});

test('trusted TLS proxy sets secure cookies, account disabling ends existing staff sessions', async () => {
  const prior = process.env.EHR_TRUSTED_PROXIES;
  process.env.EHR_TRUSTED_PROXIES = '127.0.0.1';
  let app;
  try {
    app = await fixture();
    const admin = await app.as(), staff = app.browser();
    const headers = { 'X-Forwarded-For': '192.0.2.14', 'X-Forwarded-Proto': 'https' };
    const signedIn = await staff('/session', 'POST', { userId: 'demo-siim', password: demoPassword }, headers);
    assert.match(signedIn.headers.get('set-cookie'), /; Secure/);
    const entries = (await admin('/admin/audit?types=security')).data.entries;
    assert.ok(entries.some(item => item.userId === 'demo-siim' && item.ip === '192.0.2.14'));
    const portal = await app.browser()('/portal/session', 'POST', { personalCode: '99000002048' }, headers);
    assert.match(portal.headers.get('set-cookie'), /; Secure/);
    const disabled = await admin('/admin/users/demo-siim', 'PUT', { role: 'doctor', admin: false, headOf: null, disabled: true });
    assert.equal(disabled.status, 200);
    assert.equal((await staff('/workspace')).status, 401);
    assert.equal((await staff.signIn('demo-siim')).status, 403);
  } finally {
    if (prior === undefined) delete process.env.EHR_TRUSTED_PROXIES;
    else process.env.EHR_TRUSTED_PROXIES = prior;
    await app?.close();
  }
});

test('trusted proxies are addresses or ranges, and the visitor is the nearest forwarded address that is not a proxy', () => {
  const behind = trustedProxies('127.0.0.1, 10.0.0.0/8, 2001:db8::/32');
  assert.deepEqual(behind('192.0.2.1', '203.0.113.5'), { trusted: false, ip: '192.0.2.1' }, 'A stranger\'s header is ignored');
  assert.deepEqual(behind('10.20.30.40', '203.0.113.5'), { trusted: true, ip: '203.0.113.5' });
  assert.equal(behind('::ffff:10.20.30.40', '203.0.113.5').ip, '203.0.113.5', 'An IPv4 proxy seen on a dual-stack socket');
  assert.equal(behind('2001:db8::1', '2001:db9::7').ip, '2001:db9::7');
  assert.equal(behind('127.0.0.1', '1.2.3.4, 203.0.113.5').ip, '203.0.113.5', 'An address the visitor sent first is not believed');
  assert.equal(behind('127.0.0.1', '1.2.3.4, 203.0.113.5, 10.1.1.1').ip, '203.0.113.5', 'A second proxy in the chain is skipped');
  for (const header of [undefined, '', 'not-an-address', '10.1.1.1']) assert.equal(behind('127.0.0.1', header).ip, '127.0.0.1');
  assert.equal(trustedProxies('')('127.0.0.1', '203.0.113.5').trusted, false);
  for (const entry of ['10.0.0.0/33', '10.0.0.0/x', 'proxy.example', '10.0.0/8']) assert.throws(() => trustedProxies(entry), /EHR_TRUSTED_PROXIES/, entry);
});

test('two-factor sign-in and demo ID-card sign-in', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    assert.equal((await alex('/admin/settings/twoFactor', 'PUT', { value: 'all' })).status, 200);
    const jamie = app.browser();
    const first = await jamie.signIn('demo-jaana');
    assert.equal(first.status, 401);
    assert.equal(first.data.code, 'second_factor');
    assert.match(first.data.authenticator.secret, /^[A-Z2-7]{32}$/);
    assert.equal((await jamie.signIn('demo-jaana', 'wrong')).data.authenticator, undefined, 'The code is shown only after the right password');
    const wrongCode = totp(first.data.authenticator.secret) === '000000' ? '111111' : '000000';
    assert.equal((await jamie.signIn('demo-jaana', demoPassword, wrongCode)).status, 401, 'A wrong code is refused');
    const second = await jamie.signIn('demo-jaana', demoPassword, totp(first.data.authenticator.secret));
    assert.equal(second.status, 200);
    assert.equal(second.data.currentUser.id, 'demo-jaana');

    const card = app.browser();
    assert.equal((await card('/session/id-card', 'POST', { userId: 'demo-kai' })).status, 401, 'A revoked certificate is refused');
    const signedIn = await card('/session/id-card', 'POST', { userId: 'demo-piret' });
    assert.equal(signedIn.status, 200, 'ID-card sign-in counts as two factors');
    const events = (await alex('/admin/audit?types=security')).data.entries;
    assert.ok(events.some(entry => entry.action === 'signin.failed' && entry.account === 'demo-kai' && /revoked/.test(entry.reason)));
    assert.equal(events.find(entry => entry.action === 'signin.succeeded' && entry.userId === 'demo-piret').signInMethod, 'id-card');
  } finally { await app.close(); }
});

test('demo Smart-ID and Mobile-ID require a fresh single-use phone confirmation', async () => {
  const app = await fixture(), realNow = Date.now;
  let elapsed = 0;
  Date.now = () => realNow() + elapsed;
  try {
    const admin = await app.as();
    for (const [method, userId] of [['smart-id', 'demo-siim'], ['mobile-id', 'demo-piret']]) {
      const browser = app.browser(), route = '/session/' + method, input = { userId, ...(method === 'mobile-id' ? { phone: '+37255550000' } : {}) };
      if (method === 'mobile-id') assert.equal((await browser(route, 'POST', { userId })).status, 400);
      let challenge = await browser(route, 'POST', input);
      assert.equal(challenge.status, 200); assert.equal(challenge.data.demo, true);
      assert.match(challenge.data.verificationCode, /^[0-9]{4}$/);
      assert.equal((await browser('/workspace')).status, 401, 'Starting confirmation does not sign in');
      const wrong = { ...input, challengeId: challenge.data.challengeId, verificationCode: challenge.data.verificationCode, confirmed: false };
      assert.equal((await browser(route, 'POST', wrong)).status, 401);
      challenge = await browser(route, 'POST', input);
      const confirmation = { ...input, challengeId: challenge.data.challengeId, verificationCode: challenge.data.verificationCode, confirmed: true };
      assert.equal((await browser(route, 'POST', confirmation)).data.currentUser.id, userId);
      assert.equal((await app.browser()(route, 'POST', confirmation)).status, 401, 'A confirmation cannot be replayed');
      challenge = await browser(route, 'POST', input);
      elapsed += 121000;
      assert.equal((await browser(route, 'POST', { ...input, challengeId: challenge.data.challengeId, verificationCode: challenge.data.verificationCode, confirmed: true })).status, 401);
    }
    const events = (await admin('/admin/audit?types=security')).data.entries;
    assert.ok(events.some(entry => entry.action === 'signin.succeeded' && entry.signInMethod === 'smart-id'));
    assert.ok(events.some(entry => entry.action === 'signin.succeeded' && entry.signInMethod === 'mobile-id'));
  } finally { Date.now = realNow; await app.close(); }
});

test('phone sign-in resolves fictional personal codes without password credentials', async () => {
  const app = await fixture();
  try {
    const browser = app.browser(), info = (await browser('/session')).data;
    assert.ok(info.accounts.every(account => /^9[0-9]{10}$/.test(account.personalCode)), 'Demo codes cannot be mistaken for real Estonian personal codes');
    assert.equal(new Set(info.accounts.map(account => account.personalCode)).size, info.accounts.length);
    assert.deepEqual((await browser('/session')).data.accounts, info.accounts, 'The same accounts keep the same demo codes');
    const code = userId => info.accounts.find(account => account.id === userId).personalCode;
    for (const personalCode of ['', '123', '9000000000x', 90000000001, null]) {
      assert.equal((await browser('/session/smart-id', 'POST', { personalCode })).status, 400, 'A personal code must be an 11-digit string');
    }
    assert.equal((await browser('/session/smart-id', 'POST', { personalCode: '99999999999' })).status, 401, 'Unknown codes cannot authenticate');
    assert.equal((await browser('/session/smart-id', 'POST', { personalCode: code('demo-siim'), userId: 'demo-piret' })).status, 401, 'Conflicting identifiers cannot authenticate');
    for (const [method, userId] of [['smart-id', 'demo-siim'], ['mobile-id', 'demo-piret']]) {
      const request = app.browser(), route = '/session/' + method;
      const input = { personalCode: code(userId), ...(method === 'mobile-id' ? { phone: '+37255550000' } : {}) };
      let challenge = await request(route, 'POST', input);
      assert.equal(challenge.status, 200);
      const confirmation = data => ({ ...input, challengeId: data.challengeId, verificationCode: data.verificationCode, confirmed: true });
      if (method === 'mobile-id') {
        assert.equal((await request(route, 'POST', { ...confirmation(challenge.data), phone: '+37255550001' })).status, 401, 'Confirmation stays bound to the requested phone');
        assert.equal((await request(route, 'POST', confirmation(challenge.data))).status, 401, 'A refused confirmation consumes the challenge');
        challenge = await request(route, 'POST', input);
      }
      const signedIn = await request(route, 'POST', confirmation(challenge.data));
      assert.equal(signedIn.status, 200);
      assert.equal(signedIn.data.currentUser.id, userId);
    }
    for (let attempt = 0; attempt < 5; attempt++) {
      assert.equal((await browser('/session/smart-id', 'POST', { personalCode: code('demo-eleri'), userId: 'demo-piret' })).status, 401);
    }
    assert.equal((await browser('/session/smart-id', 'POST', { personalCode: code('demo-eleri') })).status, 429, 'Personal-code failures lock the resolved account');
    assert.equal((await browser.signIn('demo-eleri')).status, 429, 'The account lock also applies to password sign-in');
  } finally { await app.close(); }
});

test('sessions end after inactivity, per role or person', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    const jamie = await app.as('demo-jaana');
    assert.equal((await jamie('/workspace')).data.session.idleMinutes, 30, 'The organisation default');
    assert.equal((await alex('/admin/users/demo-jaana', 'PUT', { roles: ['nurse'], admin: false, headOf: null, grants: [], revokes: [], idleMinutes: 5 })).status, 200);
    assert.equal((await jamie('/workspace')).data.session.idleMinutes, 5, 'A person can have their own time');
    const db = app.db();
    try { db.prepare('UPDATE sessions SET last_seen = last_seen - ? WHERE user_id = ?').run(6 * 60000, 'demo-jaana'); } finally { db.close(); }
    const expired = await jamie('/workspace');
    assert.equal(expired.status, 401);
    assert.equal(expired.data.code, 'signed_out');
    assert.equal((await jamie('/workspace')).status, 401, 'The session is gone');
    assert.equal((await alex('/workspace')).status, 200, 'Other sessions continue');
    assert.ok((await alex('/admin/audit?types=security')).data.entries.some(entry => entry.action === 'session.idleExpired' && entry.userId === 'demo-jaana'));
    // Signing out ends the session on the server.
    assert.equal((await alex('/session/end', 'POST', {})).status, 200);
    assert.equal((await alex('/workspace')).status, 401);
  } finally { await app.close(); }
});

test('charts outside the care relationship are withheld until a logged reason', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    const workspace = (await alex('/workspace')).data;
    const restricted = workspace.records.find(record => record.patient.id === nora);
    assert.equal(restricted.restricted, true);
    assert.deepEqual([restricted.notes.length, restricted.medications.length], [0, 0], 'Clinical content is withheld');
    assert.equal(restricted.patient.weightKg, undefined, 'Clinical patient details are withheld along with chart arrays');
    assert.equal(restricted.patient.contact, undefined);
    assert.ok(restricted.encounters.every(encounter => !Object.hasOwn(encounter, 'reason')));
    assert.ok(restricted.patient.name, 'Identification stays visible to find the patient');
    assert.equal(workspace.records.find(record => record.patient.id === maya).restricted, undefined, 'Own care team');
    assert.equal((await alex(`/patients/${nora}/history`)).status, 403);
    assert.equal((await alex(`/patients/${nora}/extract`)).status, 403);
    assert.equal((await alex('/notes', 'POST', { ...note, patientId: nora, encounterId: 'visit-referral' })).status, 403, 'Writes need the same relationship');
    assert.equal((await alex(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    assert.equal((await alex('/workspace')).data.records.find(record => record.patient.id === nora).restricted, undefined, 'Break-glass opens the chart for the configured hours');
    const extract = await alex(`/patients/${nora}/extract?recipient=${encodeURIComponent('Patient (access request)')}`);
    assert.equal(extract.status, 200);
    assert.equal(extract.data.format, 'ehis-ehr-extract');
    assert.equal(extract.data.record.patient.id, nora);
    assert.equal((await alex(`/patients/${nora}/disclosure`, 'POST', { action: 'printed' })).status, 200);
    const log = (await alex(`/admin/audit?types=access&patient=${nora}`)).data.entries.map(entry => entry.action);
    assert.ok(log.includes('record.exported') && log.includes('record.printed'), 'Exports and prints are logged as disclosures');

    assert.equal((await alex('/notes', 'POST', note)).status, 200);
    assert.equal((await alex('/forms/values', 'POST', { patientId: maya, encounterId: 'current', form: 'Nursing admission assessment', values: { 'fld-fall-risk': 'High', 'fld-temperature': 37.2 }, versions: { 'fld-fall-risk': 0, 'fld-temperature': 0 } })).status, 200);
    // An IT administrator manages accounts but reads no charts and sees the audit trail without clinical values.
    assert.equal((await alex('/admin/users/demo-eleri', 'PUT', { roles: ['itadmin'], admin: true, headOf: null, grants: [], revokes: [], idleMinutes: null })).status, 200);
    const it = await app.as('demo-eleri');
    const itWorkspace = (await it('/workspace')).data;
    assert.ok(itWorkspace.records.every(record => record.restricted), 'No chart content');
    assert.equal(itWorkspace.admin.formValues.length, 0, 'Numeric form values cannot bypass chart access restrictions');
    assert.equal(itWorkspace.session.idleMinutes, 15, 'The IT administrator role signs out sooner');
    assert.equal((await it(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 403, 'No break-glass right');
    const audit = (await it('/admin/audit')).data.entries.filter(entry => entry.patientId === maya);
    assert.ok(audit.length && audit.every(entry => entry.valuesHidden && entry.after === null));
  } finally { await app.close(); }
});

test('writes by record id and interface exports follow the same care relationship', async () => {
  const app = await fixture();
  try {
    const elena = await app.as('demo-eleri'), alex = await app.as();
    const order = await elena('/specialties', 'POST', { patientId: nora, encounterId: 'visit-referral', kind: 'dietOrder', values: { restrictions: ['diabetic'], meals: ['lunch'], from: '2026-12-04', note: '' } });
    assert.equal(order.status, 200, JSON.stringify(order.data));
    const saved = order.data.records.find(record => record.patient.id === nora).specialties.find(item => item.kind === 'dietOrder');
    assert.equal((await alex(`/specialties/${saved.id}/status`, 'POST', { expectedVersion: 1, to: 'Stopped' })).status, 403, 'A record id does not bypass the chart check');
    assert.equal((await alex(`/patients/${nora}/hl7`)).status, 403);
    const search = `/fhir/Patient?identifier=${encodeURIComponent((await elena('/workspace')).data.records.find(record => record.patient.id === nora).patient.personalCode)}`;
    const found = async client => { const response = await client(search); assert.equal(response.status, 200); return response.data.entry?.length ?? 0; };
    assert.equal(await found(alex), 0, 'FHIR search leaves out charts the person may not read');
    assert.equal(await found(elena), 1);
    assert.equal((await alex(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 200);
    assert.equal(await found(alex), 1);
    assert.equal((await alex(`/specialties/${saved.id}/status`, 'POST', { expectedVersion: 1, to: 'Stopped' })).status, 200, 'After a logged reason the change goes through');
    assert.equal((await alex(`/patients/${nora}/hl7`)).status, 200);
  } finally { await app.close(); }
});

test('roles are data: custom roles, several roles per person, rights checked on the server', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    const role = { label: 'Ward pharmacist', basedOn: 'nurse', permissions: ['administer', 'recordHomeMedication'], adGroup: 'CN=EHR-Pharmacists,OU=Groups', idleMinutes: 20 };
    assert.equal((await alex('/admin/roles/Bad Code', 'PUT', role)).status, 400);
    const saved = await alex('/admin/roles/ward-pharmacist', 'PUT', role);
    assert.equal(saved.status, 200);
    assert.ok(saved.data.roles.some(item => item.id === 'ward-pharmacist' && !item.builtIn));
    assert.equal((await alex('/admin/users/demo-piret', 'PUT', { roles: ['ward-pharmacist'], admin: false, headOf: null, grants: [], revokes: [], idleMinutes: null })).status, 200);
    const priya = await app.as('demo-piret');
    const user = (await priya('/workspace')).data.currentUser;
    assert.deepEqual([user.role, user.roles, user.permissions.sort()], ['nurse', ['ward-pharmacist'], ['administer', 'recordHomeMedication']]);
    assert.equal((await priya('/workspace')).data.session.idleMinutes, 20);
    assert.equal((await priya('/admin/roles/ward-pharmacist', 'PUT', { ...role, permissions: ['prescribe'] })).status, 403, 'Only administrators change roles');
    // Two roles: a nurse who also works as a radiologist gets both work areas.
    assert.equal((await alex('/admin/users/demo-jaana', 'PUT', { roles: ['nurse', 'radiologist'], admin: false, headOf: null, grants: [], revokes: [], idleMinutes: null })).status, 200);
    const jamie = (await (await app.as('demo-jaana'))('/workspace')).data.currentUser;
    assert.deepEqual(jamie.baseRoles, ['nurse', 'radiologist']);
    assert.ok((await alex('/admin/audit?types=role')).data.entries.some(entry => entry.action === 'role.created'));
  } finally { await app.close(); }
});

test('working roles persist as a view preference and cannot change assigned access', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as(), initial = (await doctor('/workspace')).data.currentUser;
    const profile = { hospitalId: initial.hospitalId, avatar: initial.avatar };
    let response = await doctor('/profile', 'PUT', { ...profile, workingRole: 'nurse' });
    assert.equal(response.status, 200, response.data.error);
    let user = response.data.currentUser;
    assert.deepEqual([user.role, user.roles, user.baseRoles, user.permissions], [initial.role, initial.roles, initial.baseRoles, initial.permissions]);
    assert.equal(user.workingRole, 'nurse');
    assert.equal(response.data.demoUsers.find(person => person.id === user.id).role, 'doctor', 'The staff directory keeps the professional role');
    assert.equal((await (await app.as())('/workspace')).data.currentUser.workingRole, 'nurse', 'A new sign-in keeps the preference');
    response = await doctor('/profile', 'PUT', profile);
    assert.equal(response.data.currentUser.workingRole, 'nurse', 'Older profile saves preserve the preference');
    for (const workingRole of ['itadmin', 'radiologist', '', null, {}, ['nurse']]) assert.equal((await doctor('/profile', 'PUT', { ...profile, workingRole })).status, 400);
    assert.equal((await doctor('/profile', 'PUT', { ...profile, role: 'nurse' })).status, 400, 'The account role still cannot be set by profile');

    response = await doctor('/admin/users/demo-andres', 'PUT', { roles: ['doctor'], admin: true, headOf: null, grants: [], revokes: ['administer'], idleMinutes: null });
    assert.equal(response.status, 200, response.data.error);
    user = response.data.currentUser;
    assert.equal(user.workingRole, undefined, 'Revoking the administration right invalidates the derived nursing view');
    assert.equal(workingRoleFor(user), 'doctor');
    assert.ok(!allows(user, 'administer'));
    assert.equal((await doctor('/profile', 'PUT', { ...profile, workingRole: 'nurse' })).status, 400);
    response = await doctor('/admin/users/demo-andres', 'PUT', { roles: ['laboratory'], admin: true, headOf: null, grants: [], revokes: [], idleMinutes: null });
    assert.equal(response.status, 200, response.data.error);
    user = response.data.currentUser;
    assert.equal(user.role, 'laboratory');
    assert.equal(user.workingRole, undefined, 'Changing assigned roles also invalidates the earlier view');
    assert.equal(workingRoleFor(user), 'laboratory');
    assert.equal((await doctor('/profile', 'PUT', { ...profile, workingRole: 'doctor' })).status, 400);

    const nurse = await app.as('demo-jaana'), nursing = (await nurse('/workspace')).data.currentUser;
    assert.equal((await nurse('/profile', 'PUT', { hospitalId: nursing.hospitalId, avatar: nursing.avatar, workingRole: 'doctor' })).status, 400);
    assert.equal(allows((await nurse('/workspace')).data.currentUser, 'prescribe'), false, 'A view request cannot grant prescribing');
    const student = await app.as('demo-kai'), studentUser = (await student('/workspace')).data.currentUser;
    assert.deepEqual(workingRolesFor(studentUser), ['student']);
    assert.equal((await student('/profile', 'PUT', { hospitalId: studentUser.hospitalId, avatar: studentUser.avatar, workingRole: 'nurse' })).status, 400);

    response = await doctor('/admin/users/demo-jaana', 'PUT', { roles: ['nurse', 'radiologist'], admin: false, headOf: null, grants: [], revokes: [], idleMinutes: null });
    assert.equal(response.status, 200, response.data.error);
    response = await nurse('/profile', 'PUT', { hospitalId: nursing.hospitalId, avatar: nursing.avatar, workingRole: 'radiologist' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.currentUser.role, 'nurse', 'Assigned role order stays intact');
    assert.equal(response.data.currentUser.workingRole, 'radiologist');
    assert.deepEqual(workspacesFor(response.data.currentUser).map(item => item.id), ['radiology', 'clinician']);
  } finally { await app.close(); }
});

test('study monitor access follows enrolment and role changes in an active session', async () => {
  const app = await fixture();
  try {
    const admin = await app.as();
    let response = await admin('/specialties', 'POST', { patientId: maya, encounterId: 'current', kind: 'studyEnrolment', values: { studyId: 'LIVER-EE', arm: 'Observational', consentDate: '2026-12-03', subjectId: 'MON-001' } });
    const enrolment = response.data.records.find(record => record.patient.id === maya).specialties.find(item => item.values.subjectId === 'MON-001');
    await admin(`/specialties/${enrolment.id}/status`, 'POST', { expectedVersion: 1, to: 'Enrolled' });
    const role = { label: 'Study monitor', basedOn: 'student', permissions: [], adGroup: 'CN=LIVER-Monitors,OU=Groups', idleMinutes: 20, studyIds: ['LIVER-EE'] };
    assert.equal((await admin('/admin/roles/study-monitor', 'PUT', role)).status, 200);
    assert.equal((await admin('/admin/users/demo-piret', 'PUT', { roles: ['study-monitor'], admin: false, headOf: null, grants: ['diagnose'], revokes: [], idleMinutes: null })).status, 200);
    const monitor = await app.as('demo-piret');
    const data = (await monitor('/workspace')).data;
    assert.equal(data.records.find(record => record.patient.id === maya).restricted, undefined);
    assert.equal(data.records.find(record => record.patient.id === 'DEMO-2051').restricted, true, 'A ward relationship cannot bypass study scope');
    assert.ok(data.currentUser.permissions.includes('diagnose'), 'Single-user extra right is retained within the patient scope');
    assert.equal((await monitor(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } })).status, 403);
    assert.equal((await admin('/admin/roles/study-monitor', 'PUT', { ...role, studyIds: [] })).status, 200);
    assert.equal((await monitor('/workspace')).data.records.find(record => record.patient.id === maya).restricted, true, 'Revocation applies to the existing session');
  } finally { await app.close(); }
});

test('reset is for administrators with a reason; changes can require a reason', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    const jamie = await app.as('demo-jaana');
    assert.equal((await jamie('/reset', 'POST', { reason: 'Clean up' })).status, 403);
    assert.equal((await alex('/reset', 'POST', {})).status, 400, 'A reason is required');
    assert.equal((await alex('/reset', 'POST', { reason: 'Training session' })).status, 200);
    assert.equal((await alex('/admin/audit?types=workspace')).data.entries[0].changeReason, 'Training session', 'The reset reason is in the audit log');

    const created = await alex('/notes', 'POST', note);
    const id = created.data.records.find(record => record.patient.id === maya).notes.find(item => item.editable).id;
    assert.equal((await alex('/admin/settings/changeReason', 'PUT', { value: 'required' })).status, 200, 'Administration changes need no reason header');
    const missing = await alex('/notes/' + id, 'PUT', { body: 'Corrected.', expectedVersion: 1 });
    assert.equal(missing.status, 400);
    assert.equal(missing.data.code, 'reason_required');
    assert.equal((await alex('/notes/' + id, 'PUT', { body: 'Corrected.', expectedVersion: 1 }, { 'X-Change-Reason': encodeURIComponent('Wrong dose wording – corrected') })).status, 200);
    const entry = (await alex(`/patients/${maya}/history`)).data.history.find(item => item.entityId === id && item.changeReason);
    assert.equal(entry.changeReason, 'Wrong dose wording – corrected');
    assert.ok(entry.ip && entry.sessionId, 'Audit entries carry the address and session');
  } finally { await app.close(); }
});

test('logs are sealed, exportable and verifiable; unexpected errors stay generic', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    const payload = `<img src=x onerror=alert(1)>'); DROP TABLE notes; --`;
    const saved = await alex('/notes', 'POST', { ...note, body: payload });
    assert.equal(saved.status, 200);
    assert.ok(saved.data.records.find(record => record.patient.id === maya).notes.some(item => item.body === payload), 'Injection text is stored verbatim as data');
    const verify = (await alex('/admin/audit/verify')).data;
    for (const table of ['audit', 'chart_access', 'security_events']) assert.equal(verify[table].intact, true, table);
    const csv = await alex('/admin/audit?format=csv');
    assert.match(csv.headers.get('content-type'), /text\/csv/);
    assert.match(csv.data.split('\r\n')[0], /^id,time,/);
    const json = (await alex('/admin/audit?format=json')).data;
    assert.match(json.sha256, /^[a-f0-9]{64}$/);
    assert.equal(json.integrity.audit.intact, true);
    assert.ok((await alex('/admin/audit?types=security')).data.entries.some(entry => entry.action === 'log.exported'));
    assert.equal((await (await app.as('demo-jaana'))('/admin/audit')).status, 403);
    const db = app.db();
    try {
      assert.throws(() => db.exec('DELETE FROM audit'), /cannot be deleted/);
      db.exec('DROP TABLE notes');
    } finally { db.close(); }
    const failure = await alex('/notes', 'POST', note);
    assert.equal(failure.status, 500);
    assert.equal(failure.data.error, 'The demo request could not be saved.', 'Database errors are not shown');
    const logged = (await alex('/admin/audit?types=security')).data.entries.find(entry => entry.action === 'server.error');
    assert.match(logged.message, /notes/, 'The technical log keeps the cause');
  } finally { await app.close(); }
});

test('log entries are forwarded to syslog', async () => {
  const socket = dgram.createSocket('udp4');
  socket.bind(0, '127.0.0.1');
  await once(socket, 'listening');
  const messages = [];
  socket.on('message', message => messages.push(message.toString()));
  const app = await fixture({ syslog: `127.0.0.1:${socket.address().port}` });
  try {
    const anonymous = app.browser();
    await anonymous.signIn('demo-siim', 'wrong');
    await app.as();
    // Other events may arrive before the second sign-in message.
    const received = event => messages.some(message => message.includes(event));
    for (let wait = 0; wait < 50 && !(received('signin.failed') && received('signin.succeeded')); wait++) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.ok(messages.some(message => /^<\d+>1 \S+ \S+ ehis-ehr /.test(message) && message.includes('signin.failed')), 'RFC 5424 messages');
    assert.ok(received('signin.succeeded'));
  } finally { await app.close(); socket.close(); }
});

test('only local host names and same-origin requests reach the API', async () => {
  const app = await fixture();
  try {
    const status = headers => new Promise((resolve, reject) => {
      http.get(app.origin + '/api/ehr/session', { headers }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject);
    });
    assert.equal(await status({}), 200);
    assert.equal(await status({ Host: 'attacker.example' }), 403, 'DNS rebinding is refused');
    assert.equal(await status({ Origin: 'https://attacker.example' }), 403, 'Cross-origin requests are refused');
  } finally { await app.close(); }
});

test('production refuses the demo sign-in stand-ins; administrators issue one-time passwords', async () => {
  process.env.EHR_ENVIRONMENT = 'production';
  process.env.EHR_ADMIN_PASSWORD = 'first-admin-secret';
  let app;
  try { app = await fixture(); } finally { delete process.env.EHR_ENVIRONMENT; delete process.env.EHR_ADMIN_PASSWORD; }
  try {
    const anonymous = app.browser();
    const info = (await anonymous('/session')).data;
    assert.equal(info.demo, false);
    assert.equal(info.demoPassword, undefined, 'The shared password is not published');
    assert.deepEqual(info.accounts, [], 'No account list before sign-in');
    assert.equal((await anonymous.signIn('demo-jaana')).status, 401, 'The shared password does not work');
    assert.equal((await anonymous.signIn('demo-andres')).status, 401);
    for (const method of ['id-card', 'smart-id', 'mobile-id']) assert.equal((await anonymous('/session/' + method, 'POST', { userId: 'demo-andres' })).status, 404, method);
    for (const route of ['/portal/session', '/portal/session/id-card', '/portal/session/smart-id']) assert.equal((await anonymous(route, 'POST', { personalCode: '48001010008' })).status, 404, route);

    const alex = app.browser();
    assert.equal((await alex.signIn('demo-andres', 'first-admin-secret')).status, 200, 'The first administrator signs in with EHR_ADMIN_PASSWORD');
    assert.equal((await alex('/interfaces/monitor/messages', 'POST', { message: 'MSH|x' })).status, 404, 'The interface console is a stand-in');
    const issued = await alex('/admin/users/demo-jaana/clear-password', 'POST', {});
    assert.equal(issued.status, 200);
    assert.match(issued.data.oneTimePassword, /^[\w-]{16}$/);
    assert.ok(!JSON.stringify((await alex('/workspace')).data).includes(issued.data.oneTimePassword), 'Shown once, never again');
    const jamie = app.browser();
    assert.equal((await jamie.signIn('demo-jaana', issued.data.oneTimePassword)).status, 200);
    // A new one-time password ends the sessions the old one opened.
    assert.equal((await alex('/admin/users/demo-jaana/clear-password', 'POST', {})).status, 200);
    assert.equal((await jamie('/workspace')).status, 401);
    assert.equal((await jamie.signIn('demo-jaana', issued.data.oneTimePassword)).status, 401);
  } finally { await app.close(); }
});

test('two-factor secrets stay on the server, codes work once, and a password change ends other sessions', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    const other = await app.as();
    assert.equal((await alex('/admin/settings/twoFactor', 'PUT', { value: 'all' })).status, 200);
    const jamie = app.browser();
    const { secret, code } = (await jamie.signIn('demo-jaana')).data.authenticator;
    const db = app.db();
    try {
      const row = db.prepare('SELECT data FROM profiles WHERE user_id = ?').get('demo-jaana');
      assert.ok(JSON.parse(row.data).encryptedTotp);
      assert.equal(row.data.includes(secret), false);
    } finally { db.close(); }
    assert.equal((await jamie.signIn('demo-jaana', demoPassword, code)).status, 200);
    assert.equal((await app.browser().signIn('demo-jaana', demoPassword, code)).status, 401, 'A used code is refused');
    assert.ok(!JSON.stringify((await alex('/workspace')).data).includes(secret), 'Colleagues never receive the secret');
    assert.ok(!JSON.stringify((await jamie('/workspace')).data).includes(secret), 'Nor does the person’s own browser');
    assert.ok(!JSON.stringify((await jamie('/session')).data).includes(secret));
    assert.equal((await alex('/admin/settings/twoFactor', 'PUT', { value: 'off' })).status, 200);
    assert.equal((await alex('/profile', 'PUT', { hospitalId: (await alex('/workspace')).data.currentUser.hospitalId, avatar: null, newPassword: 'own-password-1' })).status, 200);
    assert.equal((await other('/workspace')).status, 401, 'The other session ends');
    assert.equal((await alex('/workspace')).status, 200, 'The session that changed the password stays');
  } finally { await app.close(); }
});

test('log tampering without the key is detected: cleared seals, a cut tail, a moved anchor', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    for (const body of ['First.', 'Second.', 'Third.']) assert.equal((await alex('/notes', 'POST', { ...note, body })).status, 200);
    const verify = async () => (await alex('/admin/audit/verify')).data;
    for (const [table, result] of Object.entries(await verify())) assert.equal(result.intact, true, table);
    const db = app.db();
    try {
      // Cleared seals: a restart used to seal them again with the real key.
      db.exec(`DROP TRIGGER protect_log ON audit; ALTER TABLE audit ALTER COLUMN hash DROP NOT NULL; UPDATE audit SET data=jsonb_set(data::jsonb,'{userName}',to_jsonb('Someone else'::text))::text, hash=NULL WHERE id=(SELECT max(id) FROM audit)`);
      // The newest rows removed.
      db.exec('DROP TRIGGER protect_log ON security_events; DELETE FROM security_events WHERE id > (SELECT max(id) - 3 FROM security_events)');
      // An anchor moved forward without the key, to make earlier rows deletable.
      db.exec(`INSERT INTO log_anchors(tbl,id,hash) VALUES ('chart_access', 1, 'forged')`);
    } finally { db.close(); }
    createEhrApi({ databasePath: app.databasePath }).close();
    const result = await verify();
    assert.equal(result.audit.intact, false, 'Cleared seals stay broken after a restart');
    assert.equal(result.security_events.intact, false, 'A cut tail no longer reaches the recorded head');
    assert.equal(result.security_events.truncated, true);
    assert.equal(result.chart_access.intact, false, 'An unsealed anchor is refused');
  } finally { await app.close(); }
});

test('the ward pharmacist reads the ward patients without a reason, other wards stay withheld', async () => {
  const app = await fixture();
  try {
    const records = (await (await app.as('demo-apteek'))('/workspace')).data.records;
    const ward = label => records.filter(record => record.patient.location?.ward === label);
    assert.ok(ward('Ward 4B').length && ward('Ward 4B').every(record => !record.restricted));
    assert.ok(records.some(record => record.restricted), 'Charts outside the ward still need a reason');
  } finally { await app.close(); }
});

test('the workspace leaves out theatre and appointment rows of charts the person may not read', async () => {
  const app = await fixture();
  try {
    const pharmacist = await app.as('demo-apteek');
    const workspace = (await pharmacist('/workspace')).data;
    const hidden = new Set(workspace.records.filter(record => record.restricted).map(record => record.patient.id));
    assert.ok(hidden.size > 0);
    const patientIds = value => Array.isArray(value) ? value.flatMap(patientIds) : value && typeof value === 'object' ? [value.patientId, ...Object.values(value).flatMap(patientIds)] : [];
    for (const section of ['orIcu', 'outpatient']) assert.deepEqual(patientIds(workspace[section]).filter(id => hidden.has(id)), [], section);
  } finally { await app.close(); }
});

test('whole-record export, discharge destination planning and per-person laboratory counts each need their own right', async () => {
  const app = await fixture();
  try {
    const admin = await app.as(), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli');
    const assign = (id, roles, change = {}) => admin(`/admin/users/${id}`, 'PUT', { roles, admin: false, headOf: null, grants: [], revokes: [], idleMinutes: null, ...change });
    const extract = `/patients/${maya}/extract?recipient=${encodeURIComponent('Patient (access request)')}`;
    assert.equal((await (await app.as('demo-rasmus'))(extract)).status, 200, 'A resident exports');
    assert.equal((await admin(`/patients/${maya}/extract?recipient=${'x'.repeat(121)}`)).status, 400);
    assert.equal((await nurse(extract)).status, 403);
    assert.equal((await assign('demo-jaana', ['nurse'], { grants: ['exportRecord'] })).status, 200);
    assert.equal((await nurse(extract)).status, 200, 'An administrator grants the right');
    // A right removed from a seeded role stays removed.
    const resident = builtInRoles.find(role => role.id === 'resident');
    const saved = await admin('/admin/roles/resident', 'PUT', { label: resident.label, basedOn: resident.basedOn, permissions: resident.permissions.filter(key => key !== 'exportRecord'), adGroup: '', idleMinutes: null });
    assert.equal(saved.status, 200, saved.data.error);
    assert.equal((await (await app.as('demo-rasmus'))(extract)).status, 403);

    const plan = body => nurse(`/patients/${maya}/bed-plan`, 'PUT', { encounterId: 'current', profile: null, plannedDischarge: null, ...body });
    const careHome = { destination: 'Care home', receiving: 'Fictional Pines Care Home' };
    assert.equal((await assign('demo-jaana', ['nurse'], { revokes: ['planPlacement'] })).status, 200);
    assert.equal((await plan(careHome)).status, 403);
    assert.equal((await plan({ plannedDischarge: '2026-12-06T08:00:00.000Z' })).status, 200, 'The rest of the plan still saves');
    assert.equal((await assign('demo-jaana', ['nurse'])).status, 200);
    assert.equal((await plan(careHome)).status, 200);

    const workload = async () => { const response = await lab('/workspace', 'GET', undefined, { 'X-Demo-Role': 'laboratory' }); assert.equal(response.status, 200); return response.data.labWorkload; };
    assert.equal(await workload(), undefined, 'Laboratory staff get no per-person counts');
    assert.equal((await assign('demo-anneli', ['laboratory'], { grants: ['manageLabCatalogues'] })).status, 200);
    assert.ok(Object.values(await workload()).every(row => Number.isInteger(row.steps) && Number.isInteger(row.released)), 'The laboratory lead does');
  } finally { await app.close(); }
});
